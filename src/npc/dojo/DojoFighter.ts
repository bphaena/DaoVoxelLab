/**
 * DojoFighter — one person of the Cloud-Crane school who can be sparred with: Master Shen, a
 * disciple, the senior who keeps the town branch.
 *
 * They all fight the same bout with the shared `GuardBrain` and `Stance`: thrusts that are
 * telegraphed and parryable, a qi bolt that can be reflected, a leap to wherever the player
 * stands, a block from the front between blows and the crimson overhead no shield stops. Nobody
 * is hurt for real. The player loses at `rules.touches` touches and wins by filling the fighter's
 * Strain gauge (`rules.strain`: every point of damage that gets through fills it by one).
 *
 * A bout is fought in an arena. When the fighter's post is outside it (the Master's dais, the
 * gate, a mat in the hall) both walk there first: the count starts when the player stands in it.
 *
 * What a bout is worth (XP, standing, a place in the school) is the owner's business: `onEnd`.
 */
import { ArtWindow, COUNTER, PatternMemory, planFeint, type Habit, type OpenArt, type OwnedArt } from '../../combat/counterMath';
import type { MartialIntent } from '../../sim/techniques/intents';
import * as THREE from 'three';
import type { CombatTarget, DamageInfo, FacedCell, GameContext } from '../../types';
import { NamePlate, TELL_HEAVY, TELL_MIN, TELL_NORMAL, clearTelegraph, telegraph } from '../../combat/gfx';
import { leadTarget } from '../../combat/combatMath';
import { IMPACT, Stance, hitOf } from '../../combat/impact';
import { DOOR } from '../../voxel/doors/field';
import { NpcBody } from '../NpcBody';
import { nearestStandable, type Cell, type PathService } from '../Pathfinder';
import { BLOCK_ARC_COS, CRAFT } from '../fightCraft';
import { showOutcome } from '../foeFx';
import { GroundMarks } from '../GroundMarks';
import { GUARD, GUARD_ARTS, GuardBrain, type GuardIntent, type GuardSense } from '../GuardBrain';
import { strafeCell } from '../guardPursuit';
import { VillagerAvatar, type AvatarPose } from '../VillagerAvatar';
import type { Outfit } from '../wardrobe';

/** How close the player must stand to talk. */
export const TALK_REACH = 3.6;
const BOLT_COLOR = 0xffe0a0;
/** Seconds the player has to walk to the arena before the bout is called off. */
const MUSTER = 30;

export interface BoutRules {
  /** Touches on the player that end the bout as lost. */
  touches: number;
  /** The fighter's Strain gauge: filled, the bout is won. */
  strain: number;
  /** Damage of the thrust, the crimson overhead and the bolt. */
  thrust: number;
  heavy: number;
  bolt: number;
}

/** Where bouts are fought. */
export interface Arena {
  /** Feet cell the fighter walks to before a bout. */
  center: Cell;
  /** Is a point on the arena's floor? Leaving it forfeits the bout. */
  holds(x: number, z: number): boolean;
  /** What the forfeit toast calls it ("THE COURT", "THE COURTYARD"). */
  name: string;
}

export type IdlePose = 'stand' | 'sit' | 'drill';

export interface FighterSpec {
  /** Avatar id (its face and build) and the seed of its brain. */
  id: number;
  name: string;
  title: string;
  outfit: Outfit;
  post: FacedCell;
  idle: IdlePose;
  rules: BoutRules;
  /** Walking speed. */
  speed?: number;
  /**
   * He reads how his arts are answered (plan §7.7): `need` of the last `of` times the same
   * technique met the same art, and he feints it. Omitted = he never feints.
   */
  reads?: { need: number; of: number };
}

type ArtId = 'thrust' | 'bolt' | 'heavy';
/** A feint under way: the art he will throw instead, and the technique he expects to be thrown at the bait. */
interface Feint {
  to: ArtId;
  key: string;
  swapped: boolean;
  /** Seconds to the second blink of the flare. */
  blink: number;
}

export type BoutEnd = 'won' | 'lost' | 'forfeit';

/** What each of a sparring partner's three arts is (plan §7.6), and what it stops (for a feint's choice, §7.7). */
export const SPAR_ARTS: readonly OwnedArt<'thrust' | 'bolt' | 'heavy'>[] = [
  { id: 'thrust', intent: GUARD_ARTS.thrust, answers: ['heavy_smash'] },
  { id: 'bolt', intent: GUARD_ARTS.bolt, answers: ['sweeping_flurry'] },
  { id: 'heavy', intent: GUARD_ARTS.heavy, answers: ['rushing_lunge'] },
];


const YAW: Record<FacedCell['facing'], number> = { N: 0, E: -Math.PI / 2, S: Math.PI, W: Math.PI / 2 };

export class DojoFighter implements CombatTarget {
  readonly position = new THREE.Vector3();
  readonly hitRadius = 0.8;
  readonly faction = 'master' as const;
  readonly label: string;
  maxStrain: number;
  get hostile(): boolean {
    return this.fighting;
  }
  get yaw(): number {
    return this.body.yaw;
  }
  /** Only a sparring partner can be struck. */
  get alive(): boolean {
    return this.fighting;
  }

  /** A bout is on (walking to the arena, the count, or the fight itself). */
  sparring = false;
  strain = 0;
  /** False while the fighter is out of the scene. */
  present = true;
  /** The bout ended: `won` is the player's result. Not called for a bout that was called off. */
  onEnd: ((end: BoutEnd) => void) | null = null;
  /** Touches the player has taken this bout. */
  touches = 0;
  /** Counter Clashes the player has landed on this fighter's arts this bout. */
  clashes = 0;
  /** How the player has answered him this bout (null: he does not read it). Cleared when the bout ends. */
  readonly memory: PatternMemory | null;
  /** What each technique that met him stops, and what it is itself: what a feint is chosen from. */
  private readonly known = new Map<string, Habit>();
  private feint: Feint | null = null;
  /** Feints thrown this bout (for the audit). */
  feints = 0;
  /** The art being wound up, open to a Counter Clash until a moment after it is thrown. */
  readonly art = new ArtWindow();
  readonly openArt = (): OpenArt | null => (this.fighting ? this.art.read() : null);
  /** The art is answered: it is dropped (nothing lands, nothing is thrown) and the fighter staggers. */
  readonly cancelArt = (staggerSec: number): void => {
    if (!this.fighting) return;
    this.art.abort();
    this.brain.stagger(staggerSec);
    this.dropRing();
    clearTelegraph(this);
    this.avatar.emote('hurt', 1.2);
    this.clashes++;
  };

  readonly brain: GuardBrain;
  readonly body: NpcBody;
  readonly avatar: VillagerAvatar;
  private rules: BoutRules;
  /** The bout has begun (past the walk and the count): blows count. */
  private fighting = false;
  private muster = 0;
  private countdown = 0;
  private hpSeen = 100;
  private hpBefore = 100;
  private readonly plate: NamePlate;
  private readonly stance = new Stance(0, CRAFT.blockFrac, BLOCK_ARC_COS);
  private repath = 0;
  private wasTelegraph = false;
  private strafeFail = false;
  private facing = false;
  private drill = 0;
  private readonly pose: AvatarPose = { x: 0, y: 0, z: 0, yaw: 0, walkSpeed: 0, onGround: true };
  private readonly sense: GuardSense = { dt: 0, mode: 'calm', dist: 0, dy: 0, visible: true, airborne: false, onGround: true };
  private readonly marks: GroundMarks;
  private heavyMark = 0;
  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();
  private readonly v3 = new THREE.Vector3();

  constructor(
    protected readonly ctx: GameContext,
    paths: PathService,
    readonly spec: FighterSpec,
    readonly arena: Arena,
    /** A standable cell near a point, when the pathfinder's own search finds none. */
    private readonly ground: (x: number, z: number) => Cell,
  ) {
    this.label = spec.name;
    this.rules = spec.rules;
    this.maxStrain = spec.rules.strain;
    this.brain = new GuardBrain(spec.id);
    this.body = new NpcBody(ctx.world, paths, { speed: spec.speed ?? 4.6 });
    this.avatar = new VillagerAvatar({ id: spec.id, name: spec.name, role: 'scribe', title: spec.title, outfit: spec.outfit });
    this.marks = new GroundMarks(ctx.scene, 1);
    this.plate = new NamePlate('STRAIN', '#ffb24a');
    this.plate.sprite.visible = false;
    ctx.scene.add(this.plate.sprite);
    this.present = false;
    this.setPresent(true);
    ctx.events.on('playerRespawn', () => this.endSpar('lost', true));
    this.memory = spec.reads ? new PatternMemory(spec.reads.need, spec.reads.of) : null;
    // He remembers which technique met which of his arts (not one that was itself read and clashed).
    ctx.events.on('counterClash', (e) => {
      if (e.target !== this || !this.fighting || !this.memory) return;
      this.known.set(e.key, { answers: e.answers as readonly MartialIntent[], intent: e.own as MartialIntent | null });
      if (!e.punished) this.memory.note(e.intent as MartialIntent, e.key);
    });
  }

  get feet(): { x: number; y: number; z: number } {
    return this.body.position;
  }

  private home(): void {
    this.body.placeAt(this.spec.post);
    this.body.setGoal(null);
    this.body.yaw = YAW[this.spec.post.facing];
  }

  /** A new post (the mats and the dummies change hands through the day). `place`: be there at once. */
  assign(post: FacedCell, idle: IdlePose, place = false): void {
    this.spec.post = post;
    this.spec.idle = idle;
    if (this.sparring || !this.present) return;
    if (place) this.home();
    else this.body.setGoal(post, { arriveRadius: 0.5 });
  }

  /** The fighter comes and goes with the place they belong to. */
  setPresent(on: boolean): void {
    if (on === this.present) return;
    this.present = on;
    if (on) {
      this.home();
      this.ctx.scene.add(this.avatar.root);
      this.ctx.combat.registerTarget(this);
    } else {
      this.endSpar('lost', true);
      this.body.setGoal(null);
      this.avatar.root.removeFromParent();
      this.plate.sprite.visible = false;
      this.ctx.combat.unregisterTarget(this);
    }
  }

  /** In reach and free to talk? */
  inReach(): boolean {
    if (this.sparring || !this.present) return false;
    const p = this.ctx.player.state.position, b = this.body.position;
    return Math.hypot(p.x - b.x, p.z - b.z) < TALK_REACH && Math.abs(p.y - b.y) < 3;
  }

  /** How far the player is from the fighter, on the ground. */
  playerDistance(): number {
    const p = this.ctx.player.state.position, b = this.body.position;
    return Math.hypot(p.x - b.x, p.z - b.z);
  }

  // ------------------------------------------------------------------ the bout

  /** Begin a bout (under `rules`, or the fighter's own). */
  startSpar(rules: BoutRules = this.spec.rules): void {
    if (this.sparring) return;
    const ctx = this.ctx;
    this.rules = rules;
    this.maxStrain = rules.strain;
    this.sparring = true;
    this.fighting = false;
    this.strain = 0;
    this.touches = 0;
    this.clashes = 0;
    this.feints = 0;
    this.forget();
    this.art.abort();
    this.muster = MUSTER;
    this.countdown = 1.4;
    this.hpBefore = ctx.player.state.hp;
    this.brain.reset();
    this.stance.reset();
    this.plate.set(0);
    this.avatar.setSeated(false);
    ctx.combat.setMastersPassive(true);
    const p = this.body.position;
    if (!this.arena.holds(p.x, p.z)) {
      this.body.speedScale = 1.5;
      this.body.setGoal(this.arena.center, { arriveRadius: 1.2 });
    }
    ctx.audio.play('swordSummon', 0.7, 0.9);
  }

  /** End the bout. `silent`: it is called off (no result, nothing given back). */
  endSpar(end: BoutEnd, silent = false): void {
    if (!this.sparring) return;
    const ctx = this.ctx, began = this.fighting;
    this.sparring = false;
    this.fighting = false;
    this.art.abort();
    this.forget();
    clearTelegraph(this);
    this.facing = false;
    this.stance.reset();
    this.marks.clear();
    this.heavyMark = 0;
    this.wasTelegraph = false;
    this.plate.sprite.visible = false;
    this.avatar.setCombat('none');
    this.body.speedScale = 1;
    this.body.setGoal(this.spec.post, { arriveRadius: 0.5 });
    ctx.combat.setMastersPassive(false);
    if (silent) return;
    // A lesson, not a beating: whatever it cost is given back.
    const lost = this.hpBefore - ctx.player.state.hp;
    if (began && lost > 0) ctx.player.heal(lost);
    if (end === 'won') this.avatar.emote('happy', 3);
    this.onEnd?.(end);
  }

  /** Where the flare of a thrust or a bolt shows: the weapon hand, in front of him. */
  private hand(art: ArtId, out: THREE.Vector3): THREE.Vector3 {
    const p = this.body.position, yaw = this.body.yaw;
    return out.set(p.x - Math.sin(yaw) * 0.7, p.y + (art === 'bolt' ? 1.45 : 1.2), p.z - Math.cos(yaw) * 0.7);
  }

  /** Announce an art: its flare, its glyph and, for the overhead, the crimson ring it will fill. */
  private tell(art: ArtId, seconds?: number, feint = false): void {
    const ctx = this.ctx, p = this.body.position, intent = GUARD_ARTS[art];
    if (art === 'heavy') {
      const duration = seconds ?? CRAFT.heavyTelegraph;
      telegraph(ctx, this.v1.set(p.x, p.y + 0.15, p.z), 'heavy', { radius: GUARD.heavyReach + 0.7, duration, intent, by: this, feint });
      this.heavyMark = this.marks.add({ x: p.x, y: p.y, z: p.z, radius: GUARD.heavyReach + 0.7, seconds: duration, color: TELL_HEAVY, mode: 'grow' });
    } else telegraph(ctx, this.hand(art, this.v1), 'normal', { intent, by: this, feint, duration: seconds });
  }

  private forget(): void {
    this.memory?.clear();
    this.known.clear();
    this.feint = null;
  }

  /**
   * The counter-counter (plan §7.7). On the first frame of an art he asks his memory whether the
   * player answers it by habit; if so, and he owns an art that technique does not answer, this
   * wind-up is a bait. At 60 % of it the flare blinks twice, the glyph changes and the other art
   * is thrown after a short tell of its own. No dice: memory in, art out.
   */
  private feintStep(it: GuardIntent, dt: number): void {
    const mem = this.memory, art = it.telegraph;
    if (!mem || art === 'none') return;
    if (!this.wasTelegraph) {
      this.feint = null;
      const plan = planFeint(mem, this.known, SPAR_ARTS, art);
      if (plan) this.feint = { to: plan.to, key: plan.key, swapped: false, blink: 0 };
    }
    const f = this.feint;
    if (!f) return;
    if (f.swapped) {
      // The second blink, half a beat after the first.
      if (f.blink > 0 && (f.blink -= dt) <= 0) {
        if (f.to === 'heavy') this.ctx.voxel.fx.flash(this.v1.set(this.body.position.x, this.body.position.y + 0.15, this.body.position.z), TELL_HEAVY, 1.5, 0.12);
        else this.ctx.voxel.fx.flash(this.hand(f.to, this.v1), TELL_NORMAL, 0.7, 0.1);
      }
      return;
    }
    if (it.telegraphFrac < COUNTER.feintAt) return;
    const seconds = COUNTER.feintBlink + (f.to === 'heavy' ? TELL_MIN.heavy : TELL_MIN.normal);
    if (!this.brain.feintTo(f.to, seconds)) return;
    f.swapped = true;
    f.blink = COUNTER.feintBlink / 2;
    this.feints++;
    this.dropRing();
    clearTelegraph(this);
    this.tell(f.to, seconds, true);
    // The rest of this frame already belongs to the art he will throw.
    it.telegraph = f.to;
    it.telegraphFrac = 0;
  }

  private dropRing(): void {
    if (!this.heavyMark) return;
    this.marks.cancel(this.heavyMark);
    this.heavyMark = 0;
  }

  takeDamage(amount: number, info?: DamageInfo): void {
    if (!this.fighting || !(amount > 0)) return;
    const out = this.stance.take(hitOf(amount, info, this.position), this.position);
    if (out.react === 'stagger') this.brain.stagger(out.reactTime);
    else if (out.react !== 'none') this.brain.reel(out.reactTime);
    showOutcome(this.ctx, this.position, out, this.label);
    const k = out.knock;
    this.body.impulse(k.x * 0.6, Math.min(5, k.y * 0.6), k.z * 0.6);
    this.fill(Math.round(out.damage), !!info?.crit);
  }

  /** Damage that got through fills the gauge the bout is fought over. */
  private fill(dealt: number, crit: boolean): void {
    if (dealt <= 0) return;
    this.strain = Math.min(this.maxStrain, this.strain + dealt);
    this.plate.set(this.strain / this.maxStrain);
    const p = this.v3.copy(this.position);
    p.y += 1;
    this.ctx.hud.spawnDamageNumber(p, dealt, { crit });
    if (this.strain >= this.maxStrain) this.endSpar('won');
  }

  private touch(): void {
    this.touches++;
    const n = this.rules.touches;
    if (this.touches >= n || this.ctx.player.state.hp <= 20) this.endSpar('lost');
    else this.ctx.hud.toast(`TOUCH ${this.touches} / ${n}`, '#ffb45a');
  }

  /** Walking to the arena and the count. True once the bout is live. */
  private gather(dt: number): boolean {
    const ctx = this.ctx, body = this.body, p = body.position, t = ctx.player.state.position;
    const c = this.arena.center;
    // The fighter is there once well onto the floor, not on its threshold.
    const playerIn = this.arena.holds(t.x, t.z), selfIn = this.arena.holds(p.x, p.z) && Math.hypot(p.x - c.x - 0.5, p.z - c.z - 0.5) < 6.5;
    if (!playerIn || !selfIn) {
      this.muster -= dt;
      if (this.muster <= 0) {
        if (!playerIn) {
          ctx.hud.toast(`BOUT CALLED OFF · nobody came to ${this.arena.name}`, '#ffb45a');
          this.endSpar('lost', true);
          return false;
        }
        // The way was blocked: the fighter is simply there.
        body.placeAt(this.arena.center);
      }
      if (!selfIn && !body.goal) body.setGoal(this.arena.center, { arriveRadius: 1.2 });
      this.countdown = 1.4;
      return false;
    }
    if (body.goal) body.setGoal(null);
    this.countdown -= dt;
    this.avatar.setCombat('ready');
    body.yaw = Math.atan2(-(t.x - p.x), -(t.z - p.z));
    if (this.countdown > 0) return false;
    this.fighting = true;
    this.hpBefore = ctx.player.state.hp;
    this.hpSeen = this.hpBefore;
    this.plate.set(0);
    ctx.hud.toast('BEGIN', '#ffd76a');
    return true;
  }

  private spar(dt: number): void {
    const ctx = this.ctx, state = ctx.player.state, body = this.body, p = body.position, t = state.position, R = this.rules;
    if (!this.arena.holds(t.x, t.z)) {
      ctx.hud.toast(`YOU LEFT ${this.arena.name} · bout forfeit`, '#ffb45a');
      this.endSpar('forfeit');
      return;
    }
    this.repath -= dt;
    body.speedScale = 1.5;
    const s = this.sense;
    s.dt = dt;
    s.mode = 'hostile';
    s.dist = Math.hypot(t.x - p.x, t.z - p.z);
    s.dy = t.y - p.y;
    s.visible = ctx.world.lineOfSight(p.x, p.y + 1.5, p.z, t.x, t.y + 1, t.z);
    s.onGround = body.onGround;
    s.airborne = state.flying || (!state.onGround && !ctx.world.isSolidAt(t.x, t.y - 2.5, t.z));
    s.swingAge = ctx.game.swingAge;
    s.shielding = state.shieldActive;
    s.strafeBlocked = this.strafeFail;
    this.strafeFail = false;
    this.stance.step(dt);
    const it = this.brain.step(s);
    // The art is open from the first frame of its tell until a moment after it is thrown; a
    // wind-up knocked out of the fighter is no art at all.
    if (this.brain.state === 'stagger') {
      this.art.abort();
      this.feint = null;
    } else {
      this.feintStep(it, dt);
      this.art.track(it.telegraph === 'none' ? null : GUARD_ARTS[it.telegraph], dt);
      if (!this.art.open) this.feint = null;
      else {
        // A bait reads the technique he expects from its first frame; the art thrown in its place
        // is the second of a chain.
        this.art.reads = this.feint?.key;
        this.art.chained = !!this.feint?.swapped;
      }
    }
    this.stance.blocking = it.block;
    this.stance.committed = this.brain.committed;

    this.facing = it.move !== 'approach';
    if (it.move === 'approach') {
      if (this.repath <= 0) {
        this.repath = 0.4;
        body.setGoal(nearestStandable(ctx.world, Math.round(t.x), Math.round(t.y), Math.round(t.z), 2) ?? this.ground(t.x, t.z), { arriveRadius: 1.3 });
      }
    } else if (it.move === 'strafe') {
      // Between blows the fighter circles, weapon between them.
      body.speedScale = 1;
      if (this.repath <= 0 || !body.goal) {
        this.repath = 0.3;
        const cell = strafeCell(ctx.world, p, t, it.strafeSide, it.radial);
        if (cell && this.arena.holds(cell.x + 0.5, cell.z + 0.5)) body.setGoal(cell, { arriveRadius: 0.45 });
        else {
          this.strafeFail = true;
          if (body.goal) body.setGoal(null);
        }
      }
    } else if (body.goal) body.setGoal(null);
    if (this.facing) body.yaw = Math.atan2(-(t.x - p.x), -(t.z - p.z));
    this.stance.facing = body.yaw;
    if (it.telegraph !== 'none' && !this.wasTelegraph) this.tell(it.telegraph);
    // The crimson ring stays under the fighter for the whole wind-up.
    if (it.telegraph === 'heavy') this.marks.place(this.heavyMark, p.x, p.y, p.z);
    else if (!it.heavy) this.dropRing();
    this.wasTelegraph = it.telegraph !== 'none';
    this.avatar.setCombat(it.block ? 'block' : it.telegraph === 'none' ? 'ready' : it.telegraph, it.telegraphFrac);

    if (it.thrust) {
      this.avatar.strike();
      ctx.audio.play('slash', 0.5, 0.9);
      if (s.dist <= GUARD.thrustReach + 0.7 && Math.abs(s.dy) <= 2) {
        const r = ctx.combat.strikePlayer(R.thrust, this.v1.set(p.x, p.y + 1.2, p.z), { knock: 6, intent: GUARD_ARTS.thrust });
        if (r === 'parry') {
          this.stance.parried();
          this.brain.stagger(IMPACT.parryStagger);
          const d = s.dist || 1;
          body.impulse(((p.x - t.x) / d) * 7, 3, ((p.z - t.z) / d) * 7);
          this.fill(25, true);
        } else if (r === 'hit') this.touch();
      }
    }
    if (it.heavy) {
      // The overhead: no shield stops it. Step out of its reach.
      this.avatar.strike(true);
      ctx.audio.play('slash', 0.6, 0.6);
      const fx = Math.sin(body.yaw), fz = Math.cos(body.yaw);
      const at = this.v1.set(p.x - fx * 1.4, p.y + 0.15, p.z - fz * 1.4);
      ctx.voxel.fx.burst({ position: at, color: 0xcdbf9a, count: 8, speed: 3.5, life: 0.45, size: 0.35, gravity: 0.3, glow: false });
      ctx.voxel.fx.shockwave(at, TELL_HEAVY, 1.6, 0.18);
      if (s.dist <= GUARD.heavyReach + 0.7 && Math.abs(s.dy) <= 2
        && ctx.combat.strikePlayer(R.heavy, this.v2.set(p.x, p.y + 1.2, p.z), { unblockable: true, knock: CRAFT.heavyKnock, weight: 'heavy', intent: GUARD_ARTS.heavy }) === 'hit') this.touch();
    }
    if (it.bolt) {
      this.avatar.strike();
      const fx = Math.sin(body.yaw), fz = Math.cos(body.yaw);
      const from = this.v1.set(p.x - fx * 0.6, p.y + 1.45, p.z - fz * 0.6);
      const aim = leadTarget(from, this.v2.set(t.x, t.y + 1, t.z), state.velocity, 24, 0.6, 1, this.v3);
      ctx.combat.spawnProjectile({
        kind: 'orb', team: 'enemy', source: this, position: from, velocity: aim.sub(from).normalize().multiplyScalar(24), radius: 0.32,
        damage: R.bolt, craterRadius: 0, color: BOLT_COLOR, life: 2, reflectDamage: 40,
      });
      ctx.audio.play('fireball', 0.35, 1.8);
    }
    if (it.leap) {
      const cell = nearestStandable(ctx.world, Math.round(t.x), Math.round(t.y), Math.round(t.z), 3);
      if (cell && Math.abs(cell.y - t.y) < 2.5 && this.arena.holds(cell.x + 0.5, cell.z + 0.5)) {
        ctx.voxel.fx.shockwave(this.v1.set(p.x, p.y + 0.2, p.z), BOLT_COLOR, 2.5, 0.3);
        ctx.audio.play('doubleJump', 0.6, 0.8);
        body.hopTo(cell);
      }
    }
  }

  /** At the post: sitting a mat, drilling at a dummy, or watching whoever comes near. */
  private rest(dt: number): void {
    const ctx = this.ctx, body = this.body, post = this.spec.post, p = body.position;
    const atPost = !body.goal && Math.hypot(p.x - (post.x + 0.5), p.z - (post.z + 0.5)) < 0.9;
    const idle = this.spec.idle;
    this.avatar.setSeated(idle === 'sit' && atPost);
    if (!atPost) {
      this.avatar.setCombat('none');
      return;
    }
    const t = ctx.player.state.position, near = Math.hypot(t.x - p.x, t.z - p.z);
    if (idle === 'drill' && near > TALK_REACH + 1.5) {
      // Forms against the dummy: a blow every couple of breaths.
      body.yaw = YAW[post.facing];
      this.avatar.setCombat('ready');
      this.drill -= dt;
      if (this.drill <= 0) {
        this.drill = 1.6 + ((this.spec.id * 7) % 5) * 0.2;
        this.avatar.strike();
      }
      return;
    }
    this.avatar.setCombat('none');
    if (idle !== 'sit' && near < 10) body.yaw = Math.atan2(-(t.x - p.x), -(t.z - p.z));
    else body.yaw = YAW[post.facing];
  }

  // ------------------------------------------------------------------ frame

  update(dt: number): void {
    if (!this.present) return;
    const ctx = this.ctx, body = this.body;
    // A bolt that got through since last frame counts as a touch too.
    if (this.fighting && ctx.player.state.hp < this.hpSeen - 0.5) this.touch();
    if (this.fighting) this.spar(dt);
    else if (this.sparring) this.gather(dt);
    else this.rest(dt);
    body.update(dt);
    body.drainEvents();
    // Doors open for a fighter exactly as they do for a villager.
    if (body.moving) ctx.voxel.doors.holdNear(body.position.x, body.position.y, body.position.z, DOOR.npcReach);
    if (this.fighting && this.facing && !body.hopping) {
      const t = ctx.player.state.position, p = body.position;
      body.yaw = Math.atan2(-(t.x - p.x), -(t.z - p.z));
    }
    this.hpSeen = ctx.player.state.hp;
    this.position.set(body.position.x, body.position.y + 0.95, body.position.z);

    const rp = body.renderPosition, cam = ctx.voxel.viewPosition;
    const dist = Math.hypot(rp.x - cam.x, rp.y - cam.y, rp.z - cam.z);
    body.visible = dist < 110;
    const pose = this.pose;
    pose.x = rp.x;
    pose.y = rp.y;
    pose.z = rp.z;
    pose.yaw = body.yaw;
    pose.walkSpeed = body.walkSpeed;
    pose.onGround = body.onGround;
    this.avatar.setAction(body.moving && body.walkSpeed > 0.25 ? 'walk' : 'idle');
    this.avatar.update(dt, pose, ctx.camera, dist);
    this.marks.update(dt);
    if (this.fighting) {
      this.plate.sprite.position.set(rp.x, rp.y + 2.45, rp.z);
      this.plate.view(dist);
    }
  }

  /** A new realm, or the world restored: back to the post, no bout. */
  reset(): void {
    this.endSpar('lost', true);
    this.home();
  }

  dispose(): void {
    this.setPresent(false);
    this.avatar.dispose();
    this.plate.sprite.removeFromParent();
  }
}
