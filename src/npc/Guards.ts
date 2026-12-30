/**
 * Guards — real-time village defence (plan §4.2).
 *
 * Every villager is a `CombatTarget` (slashes, skills and blasts land on them, with knockback;
 * the sim turns the hit into hp, a KO and - when the player did it in front of someone - crime
 * heat). The three guards additionally get a `GuardBrain`: while the alarm is up, or a raid pack
 * is in the valley, the brain takes their body from the sim's routine and fights.
 *   spear thrust   0.45 s tell, parryable (GOLD parry staggers the guard)
 *   qinggong leap  up to a roof, roof to roof and down off one: wherever his feet cannot follow
 *   blitz          a sprint burst across open ground that ends in a thrust
 *   led Qi bolt    crater radius 0: a guard never scars the village he protects
 * The chase itself (sensing, steering, leaping) lives in `guardPursuit.ts`, where it is unit-tested.
 */
import * as THREE from 'three';
import type { CombatTarget, DamageInfo, GameContext } from '../types';
import { leadTarget } from '../combat/combatMath';
import { makeGlowSprite } from '../combat/gfx';
import { GUARD, GuardBrain, type GuardMode, type GuardSense } from './GuardBrain';
import { chaseStep, createPursuit, type PursuitState } from './guardPursuit';
import type { Actor, VillageRuntime } from './VillageRuntime';
import type { VillagerAvatar } from './VillagerAvatar';
import type { Mob, Monsters } from './monsters/Monsters';

const BOLT_COLOR = 0x8fd8ff;
const NO_RAIDERS: Mob[] = [];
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
  pursuit: PursuitState;
  wasTelegraph: boolean;
  fighting: boolean;
}

export class Guards {
  private targets: VillagerTarget[] = [];
  private rigs: GuardRig[] = [];
  /** Scratch: where the other fighting guards stand (a leap never lands on a comrade). */
  private readonly comrades: { x: number; y: number; z: number }[] = [];
  /** A blow the player lands may belong to a duel: true = handled, not an assault. */
  intercept: ((vid: number, amount: number) => boolean) | null = null;
  /**
   * The player has asked the watch for words (fine, surrender, a coin in the sleeve): guards after
   * the player keep their spears up and hold their ground until it is said. Raiders are still fought.
   */
  parley = false;
  private holdTimer = 0;
  private readonly sense: GuardSense = { dt: 0, mode: 'calm', dist: 0, dy: 0, visible: false, airborne: false, onGround: true };
  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();
  private readonly v3 = new THREE.Vector3();

  constructor(
    private readonly ctx: GameContext,
    readonly runtime: VillageRuntime,
    /** The dungeon's host, in a settlement that has a dungeon. */
    private readonly monsters: Monsters | null,
    private readonly avatars: () => VillagerAvatar[],
  ) {
    this.rebuild();
  }

  /** The town lost its bodies: nothing of it stays registered or in the scene. */
  clear(): void {
    for (const t of this.targets) this.ctx.combat.unregisterTarget(t);
    for (const r of this.rigs) {
      this.ctx.scene.remove(r.glow);
      r.glow.material.dispose();
    }
    this.targets = [];
    this.rigs = [];
    this.parley = false;
  }

  /** (Re)register every villager with the combat registry (start, new village). */
  rebuild(): void {
    this.clear();
    const S = this.runtime.sim.state;
    for (const actor of this.runtime.actors) {
      const t = new VillagerTarget(this, actor);
      this.targets.push(t);
      this.ctx.combat.registerTarget(t);
      if (S.villagers[actor.vid].role === 'guard') {
        const glow = makeGlowSprite(BOLT_COLOR, 0.8, 0);
        glow.visible = false;
        this.ctx.scene.add(glow);
        this.rigs.push({ actor, target: t, brain: new GuardBrain(), glow, pursuit: createPursuit(), wasTelegraph: false, fighting: false });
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
    if (this.intercept?.(t.actor.vid, amount)) return;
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
    const raiders = S.cave.raid && this.monsters ? this.monsters.raiders() : NO_RAIDERS;
    let seesPlayer = false;
    this.holdTimer -= dt;
    this.claimed.clear();

    for (const rig of this.rigs) {
      const a = rig.actor, v = S.villagers[a.vid], body = a.body, avatar = avatars[a.vid];
      const p = body.position;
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
          body.agile = false;
          avatar?.setCombat('none');
          rig.glow.visible = false;
        }
        continue;
      }
      if (!rig.fighting) {
        rig.fighting = true;
        runtime.setOverride(a, true);
      }
      if (this.parley && !mob) {
        rig.brain.reset();
        body.setGoal(null);
        rig.wasTelegraph = false;
        rig.glow.visible = false;
        avatar?.setCombat('ready');
        continue;
      }
      // ---- sense, decide, chase (steering, blitz and the qinggong leap: see guardPursuit.ts)
      const t = mob ? mob.body.position : state.position;
      const s = this.sense;
      const from = this.v2.set(p.x, p.y, p.z);
      this.comrades.length = 0;
      for (const o of this.rigs) if (o !== rig && o.fighting) this.comrades.push(o.actor.body.position);
      const it = chaseStep(ctx.world, body, rig.brain, rig.pursuit, t, {
        mode, dt, slot: a.vid, speedDiv: runtime.speed, avoid: this.comrades,
        airborne: !mob && (state.flying || (!state.onGround && !ctx.world.isSolidAt(t.x, t.y - 2.5, t.z))),
        ground: (x, z) => runtime.ground(x, z),
      }, s);
      if (!mob && s.visible && s.dist < 40) seesPlayer = true;

      const leapt = rig.pursuit.leapTo;
      if (leapt) {
        ctx.voxel.fx.shockwave(this.v1.set(from.x, from.y + 0.2, from.z), BOLT_COLOR, 2.5, 0.3);
        ctx.audio.play('doubleJump', 0.6, 0.8);
        ctx.voxel.fx.burst({ position: this.v1.set(leapt.x + 0.5, leapt.y + 0.3, leapt.z + 0.5), color: BOLT_COLOR, count: 10, speed: 3, life: 0.4, size: 0.12, gravity: 0.2 });
      }
      if (it.blitz) {
        // A puff of dust and a streak of Qi where he kicks off.
        ctx.voxel.fx.burst({ position: this.v1.set(p.x, p.y + 0.15, p.z), color: 0xcdbf9a, count: 7, speed: 3.5, life: 0.5, size: 0.4, gravity: 0.2, glow: false });
        ctx.voxel.fx.shockwave(this.v1.set(p.x, p.y + 0.2, p.z), BOLT_COLOR, 1.6, 0.2);
        ctx.audio.play('dash', 0.35, 1.3);
      }
      if (it.sprint > 1 && body.walkSpeed > 4) {
        ctx.voxel.fx.burst({ position: this.v1.set(p.x, p.y + 0.9, p.z), color: BOLT_COLOR, count: 1, speed: 0.6, life: 0.3, size: 0.14, gravity: 0 });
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
    }

    // While a guard can see a wanted player, the alarm does not cool.
    if (seesPlayer && level === 'hostile' && this.holdTimer <= 0) {
      this.holdTimer = 1;
      sim.report({ type: 'crimeHold', minutes: 40 });
    }
  }
}
