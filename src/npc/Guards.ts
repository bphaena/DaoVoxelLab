/**
 * Guards — real-time village defence (plan §4.2).
 *
 * Every villager is a `CombatTarget` (slashes, skills and blasts land on them, with knockback;
 * the sim turns the hit into hp, a KO and - when the player did it in front of someone - crime
 * heat). The three guards additionally get a `GuardBrain`: while the alarm is up, or a raid pack
 * is in the valley, the brain takes their body from the sim's routine and fights.
 *   spear thrust   0.45 s tell, parryable (GOLD parry staggers the guard)
 *   qinggong leap  up to the roof the culprit thinks is safe
 *   led Qi bolt    crater radius 0: a guard never scars the village he protects
 */
import * as THREE from 'three';
import type { CombatTarget, DamageInfo, GameContext } from '../types';
import { leadTarget } from '../combat/combatMath';
import { makeGlowSprite } from '../combat/gfx';
import { nearestStandable } from './Pathfinder';
import { GUARD, GuardBrain, type GuardMode, type GuardSense } from './GuardBrain';
import type { Actor, VillageRuntime } from './VillageRuntime';
import type { VillagerAvatar } from './VillagerAvatar';
import type { Mob, Monsters } from './monsters/Monsters';

const BOLT_COLOR = 0x8fd8ff;
const RAID_SEEK = 32;
const CHASE_RANGE = 70;

class VillagerTarget implements CombatTarget {
  readonly position = new THREE.Vector3();
  readonly hitRadius = 0.75;
  readonly faction = 'villager' as const;

  constructor(private readonly owner: Guards, readonly actor: Actor) {}

  get alive(): boolean {
    return this.owner.runtime.sim.state.villagers[this.actor.vid].koMinutes === 0;
  }

  takeDamage(amount: number, info?: DamageInfo): void {
    this.owner.struck(this, amount, info);
  }
}

interface GuardRig {
  actor: Actor;
  target: VillagerTarget;
  brain: GuardBrain;
  glow: THREE.Sprite;
  repath: number;
  wasTelegraph: boolean;
  fighting: boolean;
}

export class Guards {
  private targets: VillagerTarget[] = [];
  private rigs: GuardRig[] = [];
  private holdTimer = 0;
  private readonly sense: GuardSense = { dt: 0, mode: 'calm', dist: 0, dy: 0, visible: false, airborne: false, onGround: true };
  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();
  private readonly v3 = new THREE.Vector3();

  constructor(
    private readonly ctx: GameContext,
    readonly runtime: VillageRuntime,
    private readonly monsters: Monsters,
    private readonly avatars: () => VillagerAvatar[],
  ) {
    this.rebuild();
  }

  /** (Re)register every villager with the combat registry (start, new village). */
  rebuild(): void {
    for (const t of this.targets) this.ctx.combat.unregisterTarget(t);
    for (const r of this.rigs) this.ctx.scene.remove(r.glow);
    this.targets = [];
    this.rigs = [];
    const S = this.runtime.sim.state;
    for (const actor of this.runtime.actors) {
      const t = new VillagerTarget(this, actor);
      this.targets.push(t);
      this.ctx.combat.registerTarget(t);
      if (S.villagers[actor.vid].role === 'guard') {
        const glow = makeGlowSprite(BOLT_COLOR, 0.8, 0);
        glow.visible = false;
        this.ctx.scene.add(glow);
        this.rigs.push({ actor, target: t, brain: new GuardBrain(), glow, repath: 0, wasTelegraph: false, fighting: false });
      }
    }
  }

  /** Guards currently fighting (debug / screenshots). */
  get engaged(): number {
    let n = 0;
    for (const r of this.rigs) if (r.fighting) n++;
    return n;
  }

  /** A slash / skill / blast landed on a villager. */
  struck(t: VillagerTarget, amount: number, info?: DamageInfo): void {
    if (!(amount > 0)) return;
    const sim = this.runtime.sim, S = sim.state, v = S.villagers[t.actor.vid];
    const byPlayer = info?.source !== 'guard' && info?.source !== 'monster' && info?.source !== 'world';
    if (!byPlayer) return; // a guard's bolt or a stray stone never hurts the neighbours
    // In the middle of a raid a wild swing at a goblin is forgiven (unless the player is already wanted).
    if (S.cave.raid && S.crime.level !== 'hostile') return;
    const guard = v.role === 'guard';
    const dealt = Math.round(amount);
    const imp = info?.impulse;
    this.runtime.hitVillager(t.actor.vid, dealt * (guard ? 100 / GUARD.hp : 1), 'player', imp ? { x: imp.x, y: Math.min(7, imp.y), z: imp.z } : undefined);
    const p = this.v3.copy(t.position);
    p.y += 0.9;
    this.ctx.hud.spawnDamageNumber(p, dealt, { crit: !!info?.crit });
    this.ctx.voxel.fx.burst({ position: t.position, color: 0xfff0c0, count: 6, speed: 4, life: 0.25, size: 0.14, gravity: 0.6 });
  }

  private readonly claimed = new Set<Mob>();

  update(dt: number): void {
    const ctx = this.ctx, runtime = this.runtime, sim = runtime.sim, S = sim.state;
    const state = ctx.player.state;
    for (const t of this.targets) {
      const p = t.actor.body.position;
      t.position.set(p.x, p.y + 0.95, p.z);
    }

    const avatars = this.avatars();
    const level = S.crime.level;
    const playerUp = state.hp > 0;
    const raiders = S.cave.raid ? this.monsters.raiders() : [];
    let seesPlayer = false;
    this.holdTimer -= dt;
    this.claimed.clear();

    for (const rig of this.rigs) {
      const a = rig.actor, v = S.villagers[a.vid], body = a.body, avatar = avatars[a.vid];
      const p = body.position;
      rig.repath -= dt;
      const able = v.koMinutes === 0 && v.action !== 'sleep';

      // ---- who to fight
      let mob: Mob | null = null, mode: GuardMode = 'calm';
      if (able && raiders.length > 0) {
        let best = RAID_SEEK;
        for (const m of raiders) {
          // Each guard picks his own raider (a foe already marked counts as further off), so the
          // pack is met man to man instead of being speared one at a time.
          const d = Math.hypot(m.body.position.x - p.x, m.body.position.z - p.z) + (this.claimed.has(m) ? 14 : 0);
          if (d < best) (best = d), (mob = m);
        }
        if (mob) {
          mode = 'raid';
          this.claimed.add(mob);
        }
      }
      const dPlayer = Math.hypot(state.position.x - p.x, state.position.z - p.z);
      if (able && !mob && level !== 'calm' && playerUp && dPlayer < CHASE_RANGE) mode = level;

      if (mode === 'calm') {
        if (rig.fighting) {
          rig.fighting = false;
          rig.brain.reset();
          runtime.setOverride(a, false);
          body.speedScale = 1;
          avatar?.setCombat('none');
          rig.glow.visible = false;
        }
        continue;
      }
      if (!rig.fighting) {
        rig.fighting = true;
        runtime.setOverride(a, true);
      }
      body.speedScale = GUARD.sprint / Math.max(1, runtime.speed);

      // ---- sense
      const t = mob ? mob.body.position : state.position;
      const s = this.sense;
      s.dt = dt;
      s.mode = mode;
      s.dist = Math.hypot(t.x - p.x, t.z - p.z);
      s.dy = t.y - p.y;
      s.visible = ctx.world.lineOfSight(p.x, p.y + 1.5, p.z, t.x, t.y + 1, t.z);
      s.onGround = body.onGround;
      s.airborne = !mob && (state.flying || (!state.onGround && !ctx.world.isSolidAt(t.x, t.y - 2.5, t.z)));
      if (!mob && s.visible && s.dist < 40) seesPlayer = true;
      const it = rig.brain.step(s);

      // ---- move
      if (it.move === 'approach') {
        if (rig.repath <= 0) {
          rig.repath = 0.5;
          const ang = a.vid * 2.1;
          const c = nearestStandable(ctx.world, Math.round(t.x + Math.cos(ang) * 1.1), Math.round(t.y), Math.round(t.z + Math.sin(ang) * 1.1), 2)
            ?? runtime.ground(t.x, t.z);
          body.setGoal(c, { arriveRadius: mode === 'warned' ? 3.5 : 1.3 });
        }
      } else {
        if (body.goal) body.setGoal(null);
        const dx = t.x - p.x, dz = t.z - p.z;
        if (dx * dx + dz * dz > 1e-3) body.yaw = Math.atan2(-dx, -dz);
      }

      // ---- voice
      if (it.halt) {
        avatar?.emote('alert', 3);
        ctx.hud.toast(`${v.name.toUpperCase()}: "HALT! Sheathe that blade!"`, '#ffb45a');
        ctx.audio.play('telegraph', 0.6, 1.2);
      }

      // ---- tells
      if (it.telegraph !== 'none' && !rig.wasTelegraph) ctx.audio.play('telegraph', 0.4, it.telegraph === 'thrust' ? 1.3 : 1.7);
      rig.wasTelegraph = it.telegraph !== 'none';
      avatar?.setCombat(it.telegraph === 'none' ? 'ready' : it.telegraph, it.telegraphFrac);
      const fx = Math.sin(body.yaw), fz = Math.cos(body.yaw);
      if (it.telegraph === 'bolt') {
        rig.glow.visible = true;
        rig.glow.position.set(p.x - fx * 0.55, p.y + 1.45, p.z - fz * 0.55);
        rig.glow.scale.setScalar(0.5 + it.telegraphFrac * 1.2);
        rig.glow.material.opacity = 0.4 + 0.6 * it.telegraphFrac;
      } else rig.glow.visible = false;

      // ---- spear thrust
      if (it.thrust) {
        avatar?.strike();
        ctx.audio.play('slash', 0.5, 0.85);
        const chest = this.v1.set(p.x, p.y + 1.2, p.z);
        if (s.dist <= GUARD.thrustReach + 0.7 && Math.abs(s.dy) <= 2) {
          if (mob) {
            const d = s.dist || 1;
            mob.takeDamage(GUARD.thrustVsMonster, { source: 'guard', from: chest, impulse: this.v2.set(((t.x - p.x) / d) * 5, 2.5, ((t.z - p.z) / d) * 5) });
          } else if (ctx.combat.strikePlayer(GUARD.thrustDamage, chest, { knock: 5 }) === 'parry') {
            rig.brain.stagger(GUARD.parryStagger);
            const d = s.dist || 1;
            body.impulse(((p.x - t.x) / d) * 7, 3, ((p.z - t.z) / d) * 7);
            avatar?.emote('hurt', 1.5);
          }
        }
      }

      // ---- led Qi bolt (never craters: craterRadius 0)
      if (it.bolt) {
        avatar?.strike();
        const from = this.v1.set(p.x - fx * 0.6, p.y + 1.45, p.z - fz * 0.6);
        const tv = mob ? mob.body.velocity : state.velocity;
        const aim = leadTarget(from, this.v2.set(t.x, t.y + (mob ? mob.centerY : 1), t.z), tv as THREE.Vector3, GUARD.boltSpeed, 0.75, 1, this.v3);
        const vel = aim.sub(from).normalize().multiplyScalar(GUARD.boltSpeed);
        ctx.combat.spawnProjectile({
          kind: 'orb', team: mob ? 'ally' : 'enemy', source: rig.target, position: from, velocity: vel, radius: 0.3,
          damage: mob ? GUARD.boltVsMonster : GUARD.boltDamage, craterRadius: GUARD.boltCrater, color: BOLT_COLOR, life: 1.8,
          reflectDamage: GUARD.boltReflectDamage,
        });
        ctx.audio.play('fireball', 0.35, 1.9);
      }

      if (body.hopping) {
        const rp = body.renderPosition;
        ctx.voxel.fx.burst({ position: this.v1.set(rp.x, rp.y + 0.9, rp.z), color: BOLT_COLOR, count: 3, speed: 1.2, life: 0.45, size: 0.16, gravity: 0 });
      }

      // ---- qinggong: up to where the target stands
      if (it.leap) {
        const c = nearestStandable(ctx.world, Math.round(t.x), Math.round(t.y), Math.round(t.z), 3);
        if (c && Math.abs(c.y - t.y) < 2.5) {
          ctx.voxel.fx.shockwave(this.v1.set(p.x, p.y + 0.2, p.z), BOLT_COLOR, 2.5, 0.3);
          ctx.audio.play('doubleJump', 0.6, 0.8);
          body.hopTo(c);
          ctx.voxel.fx.burst({ position: this.v1.set(c.x + 0.5, c.y + 0.3, c.z + 0.5), color: BOLT_COLOR, count: 10, speed: 3, life: 0.4, size: 0.12, gravity: 0.2 });
          rig.repath = 0;
        }
      }
    }

    // While a guard can see a wanted player, the alarm does not cool.
    if (seesPlayer && level === 'hostile' && this.holdTimer <= 0) {
      this.holdTimer = 1;
      sim.report({ type: 'crimeHold', minutes: 40 });
    }
  }
}
