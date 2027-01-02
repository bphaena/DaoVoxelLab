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
 *   strafe, block  he circles between blows and raises the shaft against a swing (frontal only)
 *   overhead       the HEAVY: crimson, 0.80 s tell, cannot be blocked or parried
 * A guard holds a `Stance`: the player's hits go through `resolveHit`, so they are blocked, make
 * him flinch or reel by weight, and fill his Strain to a Guard Break like anyone else's.
 * Each art IS a martial intent (`GUARD_ARTS`): the tell shows it, and while it is open a technique
 * that answers it cancels it (`openArt` / `cancelArt`, through the target's art port).
 * The chase itself (sensing, steering, leaping) lives in `guardPursuit.ts`, where it is unit-tested.
 */
import * as THREE from 'three';
import type { CombatTarget, DamageInfo, GameContext } from '../types';
import { leadTarget } from '../combat/combatMath';
import { ArtWindow, type OpenArt } from '../combat/counterMath';
import { NamePlate, TELL_HEAVY, clearTelegraph, makeGlowSprite, telegraph } from '../combat/gfx';
import { IMPACT, Stance, hitOf } from '../combat/impact';
import { BLOCK_ARC_COS, CRAFT } from './fightCraft';
import { showOutcome, showParried } from './foeFx';
import { GroundMarks } from './GroundMarks';
import { GUARD, GUARD_ARTS, GuardBrain, type GuardMode, type GuardSense } from './GuardBrain';
import { chaseStep, createPursuit, type PursuitState } from './guardPursuit';
import type { Actor, VillageRuntime } from './VillageRuntime';
import type { VillagerAvatar } from './VillagerAvatar';
import type { Mob, Monsters } from './monsters/Monsters';

const BOLT_COLOR = 0x8fd8ff;
const NO_RAIDERS: Mob[] = [];
const RAID_SEEK = 32;
const CHASE_RANGE = 70;

/**
 * How a fighting villager's art is read and knocked out of him: a guard's rig lends one to his
 * target for good, a street bout lends its own while it lasts. Everyone else has none.
 */
export interface ArtPort {
  /** The art he has open right now, or null. */
  read(): OpenArt | null;
  /** The art is answered: nothing of it lands, and he staggers for `staggerSec`. */
  cancel(staggerSec: number): void;
}

class VillagerTarget implements CombatTarget {
  readonly position = new THREE.Vector3();
  readonly hitRadius = 0.75;
  readonly faction = 'villager' as const;
  /** A guard's guard (null for everyone else: a villager has no Strain gauge). */
  stance: Stance | null = null;
  /** In a bout with the player: the duel's own health and guard stand in for the villager's. */
  bout: DuelView | null = null;
  /** Whoever fights with this body right now (a guard's rig, a bout): null for a villager who throws no art. */
  art: ArtPort | null = null;
  /** After the player right now (a guard in a fight with them). */
  hostile = false;
  /** Health and Strain over the name plate while the fight lasts (made the first time it is needed). */
  bars: NamePlate | null = null;

  constructor(private readonly owner: Guards, readonly actor: Actor) {}

  get alive(): boolean {
    return this.owner.runtime.sim.state.villagers[this.actor.vid].koMinutes === 0;
  }

  /** Which way the villager faces (0 looks down -Z). */
  get yaw(): number {
    return this.actor.body.yaw;
  }

  get label(): string {
    return this.owner.runtime.sim.state.villagers[this.actor.vid].name;
  }

  get hp(): number {
    return this.bout ? Math.max(0, this.bout.hp) : this.owner.runtime.sim.state.villagers[this.actor.vid].hp;
  }

  get maxHp(): number {
    return this.bout ? this.bout.maxHp : 100;
  }

  get strain(): number | undefined {
    return (this.bout?.stance ?? this.stance)?.strain;
  }

  get maxStrain(): number | undefined {
    return (this.bout?.stance ?? this.stance)?.maxStrain;
  }

  /** The art he has open (a guard's, a duelist's); a villager who only walks the street has none. */
  openArt(): OpenArt | null {
    return this.art && this.alive ? this.art.read() : null;
  }

  cancelArt(staggerSec: number): void {
    this.art?.cancel(staggerSec);
  }

  takeDamage(amount: number, info?: DamageInfo): void {
    this.owner.struck(this, amount, info);
  }
}

/** What a street bout lends a villager's target while it lasts (see `Guards.duelist`). */
export interface DuelView {
  hp: number;
  maxHp: number;
  stance: Stance;
  /** The bout's own arts, for as long as it lasts (omit = he cannot be Counter-Clashed in it). */
  art?: ArtPort;
}

interface GuardRig {
  actor: Actor;
  target: VillagerTarget;
  brain: GuardBrain;
  stance: Stance;
  /** The art he is winding up or has just thrown, and the port his target reads it through. */
  art: ArtWindow;
  port: ArtPort;
  glow: THREE.Sprite;
  pursuit: PursuitState;
  wasTelegraph: boolean;
  fighting: boolean;
  /** The crimson ring of his overhead, on the ground for the whole wind-up. */
  heavyMark: number;
}

export class Guards {
  private targets: VillagerTarget[] = [];
  private rigs: GuardRig[] = [];
  /** Scratch: where the other fighting guards stand (a leap never lands on a comrade). */
  private readonly comrades: { x: number; y: number; z: number }[] = [];
  /** A blow the player lands may belong to a duel: true = handled, not an assault. */
  intercept: ((vid: number, amount: number) => boolean) | null = null;
  /** The blow `intercept` is being asked about (its weight, side and Strain), for the duel to resolve. */
  struckInfo: DamageInfo | undefined = undefined;
  /**
   * The player has asked the watch for words (fine, surrender, a coin in the sleeve): guards after
   * the player keep their spears up and hold their ground until it is said. Raiders are still fought.
   */
  parley = false;
  private holdTimer = 0;
  private readonly marks: GroundMarks;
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
    this.marks = new GroundMarks(ctx.scene, 5);
    this.rebuild();
  }

  /** The town lost its bodies: nothing of it stays registered or in the scene. */
  clear(): void {
    for (const t of this.targets) {
      this.ctx.combat.unregisterTarget(t);
      if (t.bars) {
        this.ctx.scene.remove(t.bars.sprite);
        t.bars.sprite.material.map?.dispose();
        t.bars.sprite.material.dispose();
        t.bars = null;
      }
    }
    this.marks.clear();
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
        t.stance = new Stance(GUARD.maxStrain, CRAFT.blockFrac, BLOCK_ARC_COS);
        const art = new ArtWindow();
        const rig: GuardRig = {
          actor, target: t, brain: new GuardBrain(actor.vid), stance: t.stance, art, glow, pursuit: createPursuit(), wasTelegraph: false, fighting: false, heavyMark: 0,
          port: { read: () => art.read(), cancel: (sec) => this.knockOut(rig, sec) },
        };
        t.art = rig.port;
        this.rigs.push(rig);
      }
    }
  }

  /** Guards currently fighting (debug / screenshots). */
  get engaged(): number {
    let n = 0;
    for (const r of this.rigs) if (r.fighting) n++;
    return n;
  }

  /**
   * A villager starts (or, with null, ends) a bout with the player: the target shows the bout's
   * health and Strain, and reads the bout's arts (a guard gets his own back afterwards). Returns
   * the villager's target, for the tells of the bout to ride on.
   */
  duelist(vid: number, bout: DuelView | null): CombatTarget | null {
    let found: CombatTarget | null = null;
    for (const t of this.targets) {
      if (t.actor.vid !== vid) continue;
      t.bout = bout;
      t.hostile = bout !== null;
      t.art = bout?.art ?? this.rigs.find((r) => r.target === t)?.port ?? null;
      found = t;
    }
    return found;
  }

  /**
   * A guard's art is answered (a Counter Clash): the wind-up is lost, so the thrust or the
   * overhead never lands and the bolt never leaves his hand; the crimson ring and the glyph go;
   * and he staggers like one whose spear was parried, with no Strain loaded.
   */
  private knockOut(rig: GuardRig, seconds: number): void {
    rig.art.abort();
    rig.brain.stagger(seconds);
    rig.stance.staggered = Math.max(rig.stance.staggered, seconds);
    rig.stance.blocking = rig.stance.committed = false;
    this.marks.cancel(rig.heavyMark);
    rig.heavyMark = 0;
    rig.glow.visible = false;
    clearTelegraph(rig.target);
  }

  /** The crimson ring of a bout's overhead, on the ground for the wind-up. Returns its id for `moveRing` / `dropRing`. */
  heavyRing(x: number, y: number, z: number, radius: number, seconds: number): number {
    return this.marks.add({ x, y, z, radius, seconds, color: TELL_HEAVY, mode: 'grow' });
  }

  moveRing(id: number, x: number, y: number, z: number): void {
    this.marks.place(id, x, y, z);
  }

  dropRing(id: number): void {
    this.marks.cancel(id);
  }

  /** A slash / skill / blast landed on a villager. */
  struck(t: VillagerTarget, amount: number, info?: DamageInfo): void {
    if (!(amount > 0)) return;
    const sim = this.runtime.sim, S = sim.state, v = S.villagers[t.actor.vid];
    const byPlayer = info?.source !== 'guard' && info?.source !== 'monster' && info?.source !== 'world';
    if (!byPlayer) return; // a guard's bolt or a stray stone never hurts the neighbours
    this.struckInfo = info;
    if (this.intercept?.(t.actor.vid, amount)) return;
    // In the middle of a raid a wild swing at a goblin is forgiven (unless the player is already wanted).
    if (S.cave.raid && S.crime.level !== 'hostile') return;
    const guard = v.role === 'guard';
    let dealt = Math.round(amount);
    let imp: { x: number; y: number; z: number } | undefined = info?.impulse;
    const rig = t.stance ? this.rigs.find((r) => r.target === t) : undefined;
    if (rig) {
      // A guard answers the blow with his guard: blocked in front, a flinch or a reel by weight,
      // and a Guard Break when his Strain fills.
      const out = rig.stance.take(hitOf(amount, info, t.position), t.position, (v.hp * GUARD.hp) / 100);
      dealt = Math.round(out.damage);
      imp = out.knock;
      if (out.react === 'guardBreak' || out.react === 'stagger') rig.brain.stagger(out.reactTime);
      else if (out.react !== 'none') rig.brain.reel(out.reactTime);
      // The wind-up went with it: the art is no longer open.
      if (rig.brain.state === 'stagger') rig.art.abort();
      showOutcome(this.ctx, t.position, out, v.name);
    }
    this.runtime.hitVillager(t.actor.vid, dealt * (guard ? 100 / GUARD.hp : 1), 'player', imp ? { x: imp.x, y: Math.min(7, imp.y), z: imp.z } : undefined);
    const p = this.v3.copy(t.position);
    p.y += 0.9;
    if (dealt > 0) this.ctx.hud.spawnDamageNumber(p, dealt, { crit: !!info?.crit });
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
      rig.stance.step(dt);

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

      rig.target.hostile = rig.target.bout !== null || (!mob && mode === 'hostile');
      if (mode === 'calm') {
        rig.stance.blocking = rig.stance.committed = false;
        rig.art.abort();
        if (rig.fighting) {
          rig.fighting = false;
          rig.brain.reset();
          runtime.setOverride(a, false);
          body.speedScale = 1;
          body.agile = false;
          avatar?.setCombat('none');
          rig.glow.visible = false;
          this.marks.cancel(rig.heavyMark);
        }
        continue;
      }
      if (!rig.fighting) {
        rig.fighting = true;
        runtime.setOverride(a, true);
      }
      if (this.parley && !mob) {
        rig.brain.reset();
        rig.art.abort();
        rig.stance.blocking = rig.stance.committed = false;
        body.setGoal(null);
        rig.wasTelegraph = false;
        rig.glow.visible = false;
        this.marks.cancel(rig.heavyMark);
        avatar?.setCombat('ready');
        continue;
      }
      // ---- sense, decide, chase (steering, blitz and the qinggong leap: see guardPursuit.ts)
      const t = mob ? mob.body.position : state.position;
      const s = this.sense;
      const from = this.v2.set(p.x, p.y, p.z);
      this.comrades.length = 0;
      for (const o of this.rigs) if (o !== rig && o.fighting) this.comrades.push(o.actor.body.position);
      // What the culprit's blade and shield are doing (a raider has neither).
      s.swingAge = mob ? 99 : ctx.game.swingAge;
      s.shielding = !mob && state.shieldActive;
      const it = chaseStep(ctx.world, body, rig.brain, rig.pursuit, t, {
        mode, dt, slot: a.vid, speedDiv: runtime.speed, avoid: this.comrades,
        airborne: !mob && (state.flying || (!state.onGround && !ctx.world.isSolidAt(t.x, t.y - 2.5, t.z))),
        ground: (x, z) => runtime.ground(x, z),
      }, s);
      if (!mob && s.visible && s.dist < 40) seesPlayer = true;
      rig.stance.blocking = it.block;
      rig.stance.committed = rig.brain.committed;
      rig.stance.facing = body.yaw;
      // The art is open from the first frame of its tell, and only the culprit can answer one thrown at them.
      rig.art.track(it.telegraph === 'none' ? null : GUARD_ARTS[it.telegraph], dt, !mob);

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
      const fx = Math.sin(body.yaw), fz = Math.cos(body.yaw);
      if (it.telegraph !== 'none' && !rig.wasTelegraph) {
        // White-gold at the weapon for what can be parried; crimson on the ground for the heavy.
        const intent = GUARD_ARTS[it.telegraph], by = rig.target;
        if (it.telegraph === 'heavy') {
          telegraph(ctx, this.v1.set(p.x, p.y + 0.15, p.z), 'heavy', { radius: GUARD.heavyReach + 0.7, duration: CRAFT.heavyTelegraph, intent, by });
          rig.heavyMark = this.marks.add({ x: p.x, y: p.y, z: p.z, radius: GUARD.heavyReach + 0.7, seconds: CRAFT.heavyTelegraph, color: TELL_HEAVY, mode: 'grow' });
        } else telegraph(ctx, this.v1.set(p.x - fx * 0.7, p.y + (it.telegraph === 'bolt' ? 1.45 : 1.2), p.z - fz * 0.7), 'normal', { intent, by });
      }
      // The ring stays under him while the spear is up, and goes if the blow is knocked out of him.
      if (it.telegraph === 'heavy') this.marks.place(rig.heavyMark, p.x, p.y, p.z);
      else if (rig.heavyMark && !it.heavy) {
        this.marks.cancel(rig.heavyMark);
        rig.heavyMark = 0;
      }
      rig.wasTelegraph = it.telegraph !== 'none';
      avatar?.setCombat(it.block ? 'block' : it.telegraph === 'none' ? 'ready' : it.telegraph, it.telegraphFrac);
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
          } else if (ctx.combat.strikePlayer(GUARD.thrustDamage, chest, { knock: 5, weight: 'medium', intent: GUARD_ARTS.thrust }) === 'parry') {
            // A Perfect Parry: staggered, and the Strain it loads may break his guard outright.
            const broke = rig.stance.parried() === 'guardBreak';
            rig.brain.stagger(Math.max(IMPACT.parryStagger, rig.stance.staggered));
            rig.art.abort();
            const d = s.dist || 1;
            body.impulse(((p.x - t.x) / d) * 7, 3, ((p.z - t.z) / d) * 7);
            avatar?.emote('hurt', 1.5);
            showParried(ctx, rig.target.position, broke, v.name);
          }
        }
      }

      // ---- the overhead: crimson, no shield stops it; step out of its reach or take it
      if (it.heavy) {
        avatar?.strike(true);
        ctx.audio.play('slash', 0.6, 0.6);
        const at = this.v1.set(p.x - fx * 1.4, p.y + 0.15, p.z - fz * 1.4);
        ctx.voxel.fx.burst({ position: at, color: 0xcdbf9a, count: 8, speed: 3.5, life: 0.45, size: 0.35, gravity: 0.3, glow: false });
        ctx.voxel.fx.shockwave(at, TELL_HEAVY, 1.6, 0.18);
        if (!mob && s.dist <= GUARD.heavyReach + 0.7 && Math.abs(s.dy) <= 2) {
          ctx.combat.strikePlayer(GUARD.heavyDamage, this.v2.set(p.x, p.y + 1.2, p.z), { unblockable: true, knock: CRAFT.heavyKnock, weight: 'heavy', intent: GUARD_ARTS.heavy });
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
    this.marks.update(dt);
    for (const t of this.targets) this.showBars(t, avatars[t.actor.vid]);
  }

  /**
   * Health and Strain over the head of whoever is fighting the player (a guard after them, a
   * villager in a bout): two thin bars that sit on top of the name plate and its emote bubble.
   */
  private showBars(t: VillagerTarget, avatar: VillagerAvatar | undefined): void {
    const on = !!avatar && (t.bout !== null || t.hostile) && t.alive;
    if (!on) {
      if (t.bars) t.bars.sprite.visible = false;
      return;
    }
    if (!t.bars) {
      t.bars = new NamePlate('', '#e05a4a');
      this.ctx.scene.add(t.bars.sprite);
    }
    const root = avatar.root, rp = root.position;
    let top = 2.1;
    for (const c of root.children) {
      if ((c as THREE.Sprite).isSprite && c.visible) top = Math.max(top, c.position.y + c.scale.y * 0.5);
    }
    const bars = t.bars;
    const max = t.maxStrain ?? 0;
    bars.set(t.hp / Math.max(1, t.maxHp), max > 0 ? (t.strain ?? 0) / max : -1);
    bars.sprite.position.set(rp.x, rp.y + top - 0.04, rp.z);
    bars.view(this.ctx.voxel.viewPosition.distanceTo(bars.sprite.position));
  }
}
