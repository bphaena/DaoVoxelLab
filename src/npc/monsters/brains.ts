/**
 * Monster brains (plan §4.2) — small PURE state machines: `step(sense) -> intent`. No three.js,
 * no world, no randomness that is not seeded, so `tests/cave.test.ts` can check every telegraph
 * timing and flag without a renderer. `Monsters.ts` feeds them what the body perceives and turns
 * the intents into movement, strikes and projectiles.
 *
 * Every art that shows a tell IS one of the four martial intents (plan §7.6): `GOBLIN.art`,
 * `SLINGER.art` and `GUARDIAN_ARTS`. A slime shows none: it only bumps.
 */
import type { MartialIntent } from '../../sim/techniques/intents';

export const SLIME = {
  hp: 40, miniHp: 12, hopEvery: 0.9, crouch: 0.22, contactDamage: 6, miniContactDamage: 3,
  aggro: 18, hopSpeed: 5.2, hopLift: 8.2,
} as const;

export const GOBLIN = {
  hp: 70, speed: 6, telegraph: 0.4, damage: 10, reach: 2.1, recover: 0.65, fleeBelow: 0.25, aggro: 20,
  /** The cleaver: it runs in and cuts once. */
  art: 'rushing_lunge',
} as const;

export const SLINGER = {
  hp: 70, speed: 4.5, holdMin: 10, holdMax: 16, telegraph: 0.55, cooldown: 2.1, damage: 9, range: 26,
  fleeBelow: 0.25, reflectDamage: 60,
  /** The sling stone: thrown, and a GOLD parry sends it back. */
  art: 'qi_projectile',
} as const;

export const GUARDIAN = {
  hp: 1200, speed: 2.6, wakeRange: 24,
  // Stone hide: what a blow keeps of its damage by weight. Off while the core is exposed or it reels.
  hideLight: 0.5, hideMedium: 0.65,
  // Anti-poke: a hit from beyond its arm (`pokeFrom`) is a poke. `pokeLimit` of them with no gap
  // longer than `pokeMemory` seconds between two and it stops waiting: out of `idle` at once, with
  // a gap closer (a pounce onto its target, then a charge, turn about).
  pokeFrom: 5, pokeLimit: 3, pokeMemory: 3,
  pounceTelegraph: 0.8, pounceShort: 2, pounceFrom: 3.5,
  slamTelegraph: 1.1, slamFollowTelegraph: 0.8, slamRadius: 6, slamDamage: 30, slamRecover: 0.9, slamCrater: 2.2,
  orbTelegraph: 0.8, orbGap: 0.8, orbGapPhase2: 0.7, orbDamage: 14, orbReflectDamage: 80, orbSpeed: 15,
  volley: 3, volleyPhase2: 5, watch: 2.6,
  exposedSeconds: 4, exposedDamageMult: 2,
  chargeTelegraph: 0.7, chargeSpeed: 14, chargeMax: 2.4, chargeDamage: 22, chargeFrom: 15, selfStun: 2,
  phase2At: 0.5, idle: 1.0, idlePhase2: 0.65,
  // Arm sweep: the close-range blow a shield or a Perfect Parry answers (a parry staggers it).
  sweepTelegraph: 0.7, sweepArcDeg: 270, sweepReach: 5, sweepDamage: 18, sweepKnock: 9, sweepRecover: 0.8, sweepStagger: 1.0,
  // Boulder toss (phase 2): lobbed at where the target stands; the landing circle shows for the whole flight.
  boulderTelegraph: 0.9, boulderFlight: 1.1, boulderGravity: 18, boulderRadius: 3, boulderDamage: 20, boulderRecover: 0.9,
  // Stomp ripple (phase 2): rings run outward along the floor; jump one, or stand in the gap between two.
  stompTelegraph: 0.8, stompRings: 3, stompGap: 0.5, stompDamage: 12, stompSpeed: 8, stompWidth: 1.2,
  stompFrom: 1.5, stompReach: 16, stompClear: 0.9, stompRecover: 0.9,
  // Crater-leap (`guardianEscape`): how it gets itself out of a rocket crater in its arena.
  pitDepth: 1.5, stallSeconds: 2.5, stallMove: 1, stallCloser: 0.5,
  leapTelegraph: 0.9, leapSeconds: 0.7, leapRadius: 5, leapCooldown: 4, leapMin: 3, leapBias: 0.5,
  // Drawing a leap out of a pit deeper than `leapArcDepth` (`guardianLeapLift`).
  leapArcDepth: 3, leapClimb: 0.35,
} as const;

/**
 * What each of the Guardian's arts IS, by the tell it shows. The two-fisted slam (and the leap
 * and the pounce, which show the slam's tell and land as one) is a smash; the arm sweep a flurry;
 * the orb volley a Qi projectile; the charge a lunge. The boulder and the stomp ripple are
 * crimson areas no shield stops, so they read as smashes too, though one is thrown.
 */
export const GUARDIAN_ARTS: Readonly<Record<'slam' | 'sweep' | 'orbs' | 'charge' | 'boulder' | 'stomp', MartialIntent>> = {
  slam: 'heavy_smash', sweep: 'sweeping_flurry', orbs: 'qi_projectile', charge: 'rushing_lunge', boulder: 'heavy_smash', stomp: 'heavy_smash',
};

/** What a body perceives this frame. */
export interface Sense {
  dt: number;
  /** An enemy it may fight is in range. */
  hasTarget: boolean;
  /** Horizontal distance to the target. */
  dist: number;
  /** Target feet height minus own feet height. */
  dy: number;
  /** Unobstructed line to the target. */
  visible: boolean;
  /** 0..1. */
  hpFrac: number;
  onGround: boolean;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

// ---------------------------------------------------------------------------- slime

export interface SlimeIntent {
  /** Launch a ballistic hop now. */
  hop: boolean;
  /** Hop at the target (else wander). */
  chase: boolean;
  /** Jelly deformation for the view: +1 flattened (crouch / landing) .. -1 stretched (in the air). */
  squash: number;
}

export class SlimeBrain {
  state: 'rest' | 'crouch' | 'air' = 'rest';
  private timer: number;
  private airTime = 0;
  private land = 0;
  private readonly out: SlimeIntent = { hop: false, chase: false, squash: 0 };

  /** `phase` 0..1 staggers a group so they do not hop in unison. */
  constructor(phase = 0) {
    this.timer = (SLIME.hopEvery - SLIME.crouch) * (0.3 + 0.7 * clamp01(phase));
  }

  step(s: Sense): SlimeIntent {
    const o = this.out;
    o.hop = false;
    o.chase = s.hasTarget && s.dist <= SLIME.aggro;
    this.land = Math.max(0, this.land - s.dt);
    switch (this.state) {
      case 'rest':
        this.timer -= s.dt;
        o.squash = this.land > 0 ? this.land / 0.18 : 0;
        if (this.timer <= 0 && s.onGround) {
          this.state = 'crouch';
          this.timer = SLIME.crouch;
        }
        break;
      case 'crouch':
        this.timer -= s.dt;
        o.squash = clamp01(1 - this.timer / SLIME.crouch);
        if (this.timer <= 0) {
          this.state = 'air';
          this.airTime = 0;
          o.hop = true;
          o.squash = -1;
        }
        break;
      case 'air':
        this.airTime += s.dt;
        o.squash = -Math.max(0.25, 1 - this.airTime * 1.4);
        if ((s.onGround && this.airTime > 0.15) || this.airTime > 2.5) {
          this.state = 'rest';
          this.timer = SLIME.hopEvery - SLIME.crouch;
          this.land = 0.18;
          o.squash = 1;
        }
        break;
    }
    return o;
  }
}

// ---------------------------------------------------------------------------- goblins

export interface GoblinIntent {
  move: 'none' | 'chase' | 'flee';
  /** 0 = no telegraph, else progress 0..1 of the cleaver wind-up. */
  telegraph: number;
  /** The cleaver lands this frame (the owner checks reach and the player's shield). */
  strike: boolean;
  fleeing: boolean;
}

export class GoblinBrain {
  state: 'idle' | 'chase' | 'windup' | 'recover' | 'flee' | 'stagger' = 'idle';
  private timer = 0;
  private readonly out: GoblinIntent = { move: 'none', telegraph: 0, strike: false, fleeing: false };

  /** A parried cleaver (or a blow that makes it reel) breaks whatever it was doing. */
  stagger(seconds: number): void {
    this.timer = this.state === 'stagger' ? Math.max(this.timer, seconds) : seconds;
    this.state = 'stagger';
  }

  /** Mid wind-up: a light blow does not stop the cleaver (`Guard.committed`). */
  get committed(): boolean {
    return this.state === 'windup';
  }

  step(s: Sense): GoblinIntent {
    const o = this.out;
    o.move = 'none';
    o.telegraph = 0;
    o.strike = false;
    o.fleeing = false;
    if (this.state === 'stagger') {
      this.timer -= s.dt;
      if (this.timer > 0) return o;
      this.state = 'idle';
    }
    if (s.hpFrac < GOBLIN.fleeBelow) {
      // Below a quarter health it runs for the dark.
      this.state = 'flee';
      o.move = 'flee';
      o.fleeing = true;
      return o;
    }
    if (!s.hasTarget) {
      this.state = 'idle';
      return o;
    }
    switch (this.state) {
      case 'windup':
        this.timer -= s.dt;
        o.telegraph = clamp01(1 - this.timer / GOBLIN.telegraph);
        if (this.timer <= 0) {
          o.strike = true;
          o.telegraph = 0;
          this.state = 'recover';
          this.timer = GOBLIN.recover;
        }
        break;
      case 'recover':
        this.timer -= s.dt;
        if (this.timer <= 0) this.state = 'chase';
        break;
      default:
        this.state = 'chase';
        if (s.dist <= GOBLIN.reach && Math.abs(s.dy) < 1.9) {
          this.state = 'windup';
          this.timer = GOBLIN.telegraph;
          o.telegraph = 0.001;
        } else {
          o.move = 'chase';
        }
        break;
    }
    return o;
  }
}

export interface SlingerIntent {
  move: 'none' | 'approach' | 'retreat' | 'flee';
  telegraph: number;
  /** Loose a stone now: a ballistic, PARRYABLE projectile. */
  throwStone: boolean;
  parryable: true;
}

export class SlingerBrain {
  state: 'idle' | 'hold' | 'windup' | 'stagger' = 'idle';
  private timer = 0;
  private cooldown: number;
  private readonly out: SlingerIntent = { move: 'none', telegraph: 0, throwStone: false, parryable: true };

  constructor(phase = 0) {
    this.cooldown = 0.6 + clamp01(phase) * SLINGER.cooldown;
  }

  stagger(seconds: number): void {
    this.timer = this.state === 'stagger' ? Math.max(this.timer, seconds) : seconds;
    this.state = 'stagger';
  }

  /** Mid wind-up: a light blow does not stop the throw (`Guard.committed`). */
  get committed(): boolean {
    return this.state === 'windup';
  }

  step(s: Sense): SlingerIntent {
    const o = this.out;
    o.move = 'none';
    o.telegraph = 0;
    o.throwStone = false;
    this.cooldown = Math.max(0, this.cooldown - s.dt);
    if (this.state === 'stagger') {
      this.timer -= s.dt;
      if (this.timer > 0) return o;
      this.state = 'idle';
    }
    if (!s.hasTarget) {
      this.state = 'idle';
      return o;
    }
    if (s.hpFrac < SLINGER.fleeBelow) {
      this.state = 'hold';
      o.move = 'flee';
      return o;
    }
    if (this.state === 'windup') {
      this.timer -= s.dt;
      o.telegraph = clamp01(1 - this.timer / SLINGER.telegraph);
      if (this.timer <= 0) {
        o.throwStone = true;
        o.telegraph = 0;
        this.cooldown = SLINGER.cooldown;
        this.state = 'hold';
      }
      return o;
    }
    this.state = 'hold';
    // Keep the player in the 10-16 band: too close and the cleavers are needed, too far and it misses.
    if (s.dist < SLINGER.holdMin) o.move = 'retreat';
    else if (s.dist > SLINGER.holdMax) o.move = 'approach';
    if (this.cooldown <= 0 && s.visible && s.dist <= SLINGER.range && s.dist >= 3) {
      this.state = 'windup';
      this.timer = SLINGER.telegraph;
      o.telegraph = 0.001;
      o.move = 'none';
    }
    return o;
  }
}

// ---------------------------------------------------------------------------- Stone Guardian

export type GuardianState =
  | 'dormant' | 'idle' | 'slamWindup' | 'slamRecover' | 'orbWindup' | 'volley' | 'watch'
  | 'chargeWindup' | 'charging' | 'selfStun' | 'exposed' | 'leapWindup' | 'leaping'
  | 'sweepWindup' | 'sweepRecover' | 'boulderWindup' | 'stompWindup' | 'stomping';

// ---- pattern choice

/** Everything the Guardian can open with out of `idle`. */
export type GuardianPattern = 'slam' | 'sweep' | 'orbs' | 'charge' | 'boulder' | 'stomp';
export const GUARDIAN_PATTERNS: readonly GuardianPattern[] = ['slam', 'sweep', 'orbs', 'charge', 'boulder', 'stomp'];
/** close = inside the slam ring; far = a charge away, or out of sight; mid = between. */
export type GuardianBand = 'close' | 'mid' | 'far';

export function guardianBand(dist: number, visible: boolean): GuardianBand {
  if (dist <= GUARDIAN.slamRadius + 0.5) return 'close';
  return dist >= GUARDIAN.chargeFrom || !visible ? 'far' : 'mid';
}

const CANDIDATES: Record<GuardianBand, readonly [readonly GuardianPattern[], readonly GuardianPattern[]]> = {
  close: [['slam', 'sweep'], ['slam', 'sweep', 'stomp']],
  mid: [['orbs'], ['orbs', 'boulder', 'stomp']],
  far: [['charge'], ['charge', 'boulder']],
};
const BLIND: readonly GuardianPattern[] = ['charge'];

/**
 * What it may open with from a range band, in order of preference. Phase 2 adds the boulder and
 * the stomp. A target it cannot see (far band, behind a wall) is only ever charged.
 */
export function guardianCandidates(band: GuardianBand, phase: 1 | 2, visible = true): readonly GuardianPattern[] {
  if (band === 'far' && !visible) return BLIND;
  return CANDIDATES[band][phase - 1];
}

/** When each pattern was last used (a pick counter, not a clock). */
export interface PatternMemory {
  picks: number;
  last: GuardianPattern | null;
  used: Record<GuardianPattern, number>;
}

export function createPatternMemory(): PatternMemory {
  return { picks: 0, last: null, used: { slam: 0, sweep: 0, orbs: 0, charge: 0, boulder: 0, stomp: 0 } };
}

export function resetPatternMemory(m: PatternMemory): void {
  m.picks = 0;
  m.last = null;
  for (const k of GUARDIAN_PATTERNS) m.used[k] = 0;
}

/**
 * Pick the next pattern: the candidate used least recently (ties go to the earlier in the list),
 * and never the one it used last while the band offers another. No dice: the same fight plays
 * the same way. A band with a single candidate (phase 1 at mid range has only the orb volley)
 * can only repeat it.
 */
export function pickPattern(candidates: readonly GuardianPattern[], m: PatternMemory): GuardianPattern {
  let best = candidates[0], bestAt = Infinity;
  for (let i = 0; i < candidates.length; i++) {
    const k = candidates[i];
    if (k === m.last && candidates.length > 1) continue;
    if (m.used[k] < bestAt) {
      best = k;
      bestAt = m.used[k];
    }
  }
  m.picks++;
  m.used[best] = m.picks;
  m.last = best;
  return best;
}

// ---- shapes of the new attacks

/**
 * Is a point inside the arm sweep? The sweep covers `arcDeg` centred on where the Guardian faces
 * (`yaw` as `NpcBody.yaw`: 0 looks down -Z), out to `reach`: everything but a wedge behind it.
 */
export function inSweep(gx: number, gz: number, yaw: number, px: number, pz: number, reach: number = GUARDIAN.sweepReach, arcDeg: number = GUARDIAN.sweepArcDeg): boolean {
  const dx = px - gx, dz = pz - gz, d = Math.hypot(dx, dz);
  if (d > reach) return false;
  if (d < 1e-3) return true;
  const dot = (dx * -Math.sin(yaw) + dz * -Math.cos(yaw)) / d;
  return dot >= Math.cos((arcDeg * Math.PI) / 360) - 1e-9;
}

/** Inside the band between two circles round a centre (the annulus `combatMath.inRing` does not test). */
export function inAnnulus(px: number, pz: number, cx: number, cz: number, inner: number, outer: number): boolean {
  const d = Math.hypot(px - cx, pz - cz);
  return d >= inner && d <= outer;
}

/** Radius of a stomp ring `age` seconds after the foot came down. */
export function stompRadius(age: number): number {
  return GUARDIAN.stompFrom + GUARDIAN.stompSpeed * Math.max(0, age);
}

/** A stomp ring is spent once it has run `stompReach` from the foot. */
export function stompSpent(age: number): boolean {
  return stompRadius(age) > GUARDIAN.stompReach;
}

/**
 * Does the ring that came down `age` seconds ago, centred on (cx, cz), catch something standing
 * at (px, pz) whose feet are `up` above the floor the ring runs on? A jump of `stompClear`
 * clears it; so does standing in the gap between two rings.
 */
export function stompHits(age: number, px: number, pz: number, cx: number, cz: number, up: number): boolean {
  if (age < 0 || stompSpent(age)) return false;
  if (up > GUARDIAN.stompClear || up < -2) return false;
  const r = stompRadius(age), half = GUARDIAN.stompWidth / 2;
  return inAnnulus(px, pz, cx, cz, r - half, r + half);
}

/** Clear floor between one ring's back edge and the next ring's front edge. */
export function stompGapWidth(): number {
  return GUARDIAN.stompGap * GUARDIAN.stompSpeed - GUARDIAN.stompWidth;
}

export interface GuardianSlam {
  /** The shield does NOTHING against the slam: dash, jump or fly out of the ring. */
  unblockable: true;
  radius: number;
  damage: number;
  /** Seconds of red-gold ring the player was given. */
  telegraph: number;
  crater: number;
}

export interface GuardianOrb {
  /** A GOLD parry sends it back. */
  parryable: true;
  index: number;
  of: number;
  damage: number;
  reflectDamage: number;
  speed: number;
}

/** The arm sweep lands this frame: a NORMAL blow (block it, or Perfect Parry it to stagger the Guardian). */
export interface GuardianSweep {
  parryable: true;
  reach: number;
  arcDeg: number;
  damage: number;
  knock: number;
}

/** The boulder leaves its hands this frame (a HEAVY: the landing circle cannot be blocked). */
export interface GuardianBoulder {
  unblockable: true;
  flight: number;
  gravity: number;
  radius: number;
  damage: number;
}

/** One ring of the stomp ripple starts this frame (a HEAVY: jump it or stand in the gap). */
export interface GuardianStomp {
  unblockable: true;
  index: number;
  of: number;
  damage: number;
}

export interface GuardianIntent {
  move: 'none' | 'approach' | 'charge';
  telegraph: 'none' | 'slam' | 'orbs' | 'charge' | 'sweep' | 'boulder' | 'stomp';
  /** The wind-up showing is a HEAVY (crimson): slam, leap, boulder, stomp. Else white-gold. */
  heavy: boolean;
  /** 0..1 progress of the current telegraph. */
  telegraphFrac: number;
  sweep: GuardianSweep | null;
  boulder: GuardianBoulder | null;
  stomp: GuardianStomp | null;
  slam: GuardianSlam | null;
  orb: GuardianOrb | null;
  /** True on the single frame a pounce is chosen: the body picks where it lands (`guardianPounce`). */
  pounce: boolean;
  /** Crater-leap or pounce: true on the single frame the wind-up ends (the body hops now). */
  leap: boolean;
  /** Crater-leap: the shockwave on the frame it lands. Unblockable like the slam, but `crater` is 0. */
  landing: GuardianSlam | null;
  /** Core exposed: stunned, takes `damageMult`. */
  exposed: boolean;
  stunned: boolean;
  phase: 1 | 2;
  /** True on the single frame phase 2 begins. */
  enraged: boolean;
  damageMult: number;
}

export class GuardianBrain {
  state: GuardianState = 'dormant';
  phase: 1 | 2 = 1;
  private timer = 0;
  private telegraphTotal = 1;
  private slamsLeft = 0;
  private readonly memory = createPatternMemory();
  private volleySize = 0;
  private fired = 0;
  private reflected = 0;
  /** Pokes it is still angry about (see `GUARDIAN.pokeLimit`). */
  private pressure = 0;
  /** Seconds until those pokes are forgotten. */
  private pokeClock = 0;
  private lastCloser: 'pounce' | 'charge' | null = null;
  /** Wind-up of the leap in progress (a crater-leap's or a pounce's). */
  private leapTell: number = GUARDIAN.leapTelegraph;
  private readonly out: GuardianIntent = {
    move: 'none', telegraph: 'none', heavy: false, telegraphFrac: 0, sweep: null, boulder: null, stomp: null,
    slam: null, orb: null, pounce: false, leap: false, landing: null, exposed: false, stunned: false,
    phase: 1, enraged: false, damageMult: 1,
  };

  get volley(): number {
    return this.phase === 2 ? GUARDIAN.volleyPhase2 : GUARDIAN.volley;
  }

  /** The player GOLD-parried one orb of the current volley back at the core. */
  onOrbReflected(): void {
    if (this.state !== 'volley' && this.state !== 'watch') return;
    this.reflected++;
    // The whole volley came back: the core cracks open.
    if (this.reflected >= this.volleySize && this.fired >= this.volleySize) this.expose();
  }

  private expose(): void {
    this.state = 'exposed';
    this.timer = GUARDIAN.exposedSeconds;
  }

  /** Core exposed or reeling: the stone hide is open and a blow lands whole. */
  get open(): boolean {
    return this.state === 'exposed' || this.state === 'selfStun';
  }

  /** How many pokes it is holding against its target (0 .. `pokeLimit`). */
  get poked(): number {
    return this.pressure;
  }

  /**
   * It was struck from `dist` away (horizontal). From beyond its arm that is a poke: enough of
   * them and it closes the gap instead of waiting its turn. Up close, or while it reels, it is not.
   */
  onPoked(dist: number): void {
    if (this.state === 'dormant' || this.open || !(dist > GUARDIAN.pokeFrom)) return;
    this.pressure = Math.min(GUARDIAN.pokeLimit, this.pressure + 1);
    this.pokeClock = GUARDIAN.pokeMemory;
  }

  /** The pattern it chose last (debug / screenshots). */
  get lastPattern(): GuardianPattern | null {
    return this.memory.last;
  }

  /** The arm sweep was Perfect-Parried: it reels for `sweepStagger`. */
  onSweepParried(): void {
    if (this.state !== 'sweepRecover') return;
    this.state = 'selfStun';
    this.timer = GUARDIAN.sweepStagger;
  }

  /**
   * Its art was answered (a Counter Clash): whatever it was winding up or throwing is abandoned,
   * so nothing of it lands and no further orb, boulder or ring leaves it, and it reels for
   * `seconds` the way a parried sweep leaves it. Asleep, or with its core already open, it is not moved.
   */
  interrupt(seconds: number): void {
    if (this.state === 'dormant' || this.state === 'exposed') return;
    this.timer = this.state === 'selfStun' ? Math.max(this.timer, seconds) : seconds;
    this.state = 'selfStun';
    this.slamsLeft = 0;
  }

  /** The charge ran into a wall, the player, or out of room. */
  onChargeImpact(): void {
    if (this.state !== 'charging') return;
    this.state = 'selfStun';
    this.timer = GUARDIAN.selfStun;
  }

  /**
   * Start a crater-leap (`guardianEscape` said so): 0.9 s of ring at the landing spot, the hop,
   * then a shockwave that carves nothing. Only out of `idle`; returns false when it is busy.
   */
  beginLeap(): boolean {
    if (this.state !== 'idle') return false;
    this.state = 'leapWindup';
    this.timer = this.telegraphTotal = this.leapTell = GUARDIAN.leapTelegraph;
    return true;
  }

  reset(): void {
    this.state = 'dormant';
    this.phase = 1;
    this.timer = 0;
    this.pressure = 0;
    this.lastCloser = null;
    resetPatternMemory(this.memory);
  }

  private begin(state: GuardianState, telegraph: number): void {
    this.state = state;
    this.timer = this.telegraphTotal = telegraph;
  }

  private toIdle(): void {
    this.state = 'idle';
    this.timer = this.phase === 2 ? GUARDIAN.idlePhase2 : GUARDIAN.idle;
  }

  private beginSlam(telegraph: number): void {
    this.state = 'slamWindup';
    this.timer = this.telegraphTotal = telegraph;
  }

  step(s: Sense): GuardianIntent {
    const o = this.out;
    o.move = 'none';
    o.telegraph = 'none';
    o.telegraphFrac = 0;
    o.slam = null;
    o.sweep = null;
    o.boulder = null;
    o.stomp = null;
    o.orb = null;
    o.pounce = false;
    o.leap = false;
    o.landing = null;
    o.enraged = false;
    if (this.pressure > 0 && (this.pokeClock -= s.dt) <= 0) this.pressure = 0;
    if (this.phase === 1 && s.hpFrac <= GUARDIAN.phase2At && this.state !== 'dormant') {
      this.phase = 2;
      o.enraged = true;
    }
    switch (this.state) {
      case 'dormant':
        if (s.hasTarget && s.dist <= GUARDIAN.wakeRange) this.toIdle();
        break;
      case 'idle':
        if (!s.hasTarget) {
          this.state = 'dormant';
          break;
        }
        this.timer -= s.dt;
        if (s.dist > 3.5) o.move = 'approach';
        // Poked from out of its reach once too often: no more waiting, and it closes the gap.
        if (this.pressure >= GUARDIAN.pokeLimit && s.dist > GUARDIAN.pounceFrom) {
          this.pressure = 0;
          o.move = 'none';
          if (s.visible && this.lastCloser !== 'pounce') {
            this.lastCloser = 'pounce';
            this.state = 'leapWindup';
            this.timer = this.telegraphTotal = this.leapTell = GUARDIAN.pounceTelegraph;
            o.pounce = true;
          } else {
            this.lastCloser = 'charge';
            this.begin('chargeWindup', GUARDIAN.chargeTelegraph);
          }
          break;
        }
        if (this.timer > 0) break;
        // Range band -> candidates -> the one used least recently, never the last one again.
        switch (pickPattern(guardianCandidates(guardianBand(s.dist, s.visible), this.phase, s.visible), this.memory)) {
          case 'slam':
            this.slamsLeft = this.phase === 2 ? 1 : 0;
            this.beginSlam(GUARDIAN.slamTelegraph);
            break;
          case 'sweep':
            this.begin('sweepWindup', GUARDIAN.sweepTelegraph);
            break;
          case 'charge':
            this.begin('chargeWindup', GUARDIAN.chargeTelegraph);
            break;
          case 'boulder':
            this.begin('boulderWindup', GUARDIAN.boulderTelegraph);
            break;
          case 'stomp':
            this.begin('stompWindup', GUARDIAN.stompTelegraph);
            break;
          default:
            this.begin('orbWindup', GUARDIAN.orbTelegraph);
            break;
        }
        break;
      case 'sweepWindup':
        // It steps in behind the arm: the sweep is thrown at whoever is close, not at the air.
        this.timer -= s.dt;
        o.telegraph = 'sweep';
        o.telegraphFrac = clamp01(1 - this.timer / this.telegraphTotal);
        if (s.dist > 3.5) o.move = 'approach';
        if (this.timer <= 0) {
          o.sweep = {
            parryable: true, reach: GUARDIAN.sweepReach, arcDeg: GUARDIAN.sweepArcDeg,
            damage: GUARDIAN.sweepDamage, knock: GUARDIAN.sweepKnock,
          };
          o.telegraph = 'none';
          o.move = 'none';
          this.state = 'sweepRecover';
          this.timer = GUARDIAN.sweepRecover;
        }
        break;
      case 'sweepRecover':
        this.timer -= s.dt;
        if (this.timer <= 0) this.toIdle();
        break;
      case 'boulderWindup':
        this.timer -= s.dt;
        o.telegraph = 'boulder';
        o.telegraphFrac = clamp01(1 - this.timer / this.telegraphTotal);
        if (this.timer <= 0) {
          o.boulder = {
            unblockable: true, flight: GUARDIAN.boulderFlight, gravity: GUARDIAN.boulderGravity,
            radius: GUARDIAN.boulderRadius, damage: GUARDIAN.boulderDamage,
          };
          o.telegraph = 'none';
          this.state = 'slamRecover';
          this.timer = GUARDIAN.boulderRecover;
        }
        break;
      case 'stompWindup':
      case 'stomping':
        this.timer -= s.dt;
        if (this.state === 'stompWindup') {
          o.telegraph = 'stomp';
          o.telegraphFrac = clamp01(1 - this.timer / this.telegraphTotal);
          if (this.timer > 0) break;
          // The foot comes down: the first ring starts this frame.
          o.telegraph = 'none';
          this.state = 'stomping';
          this.fired = 0;
        }
        if (this.timer <= 0) {
          o.stomp = { unblockable: true, index: this.fired, of: GUARDIAN.stompRings, damage: GUARDIAN.stompDamage };
          this.fired++;
          this.timer = GUARDIAN.stompGap;
          if (this.fired >= GUARDIAN.stompRings) {
            this.state = 'slamRecover';
            this.timer = GUARDIAN.stompRecover;
          }
        }
        break;
      case 'slamWindup':
        this.timer -= s.dt;
        o.telegraph = 'slam';
        o.telegraphFrac = clamp01(1 - this.timer / this.telegraphTotal);
        if (this.timer <= 0) {
          o.slam = {
            unblockable: true, radius: GUARDIAN.slamRadius, damage: GUARDIAN.slamDamage,
            telegraph: this.telegraphTotal, crater: GUARDIAN.slamCrater,
          };
          o.telegraph = 'none';
          if (this.slamsLeft > 0) {
            // Phase 2: a second ring straight after the first.
            this.slamsLeft--;
            this.beginSlam(GUARDIAN.slamFollowTelegraph);
          } else {
            this.state = 'slamRecover';
            this.timer = GUARDIAN.slamRecover;
          }
        }
        break;
      case 'slamRecover':
        this.timer -= s.dt;
        if (this.timer <= 0) this.toIdle();
        break;
      case 'orbWindup':
        this.timer -= s.dt;
        o.telegraph = 'orbs';
        o.telegraphFrac = clamp01(1 - this.timer / this.telegraphTotal);
        if (this.timer <= 0) {
          this.state = 'volley';
          this.volleySize = this.volley;
          this.fired = 0;
          this.reflected = 0;
          this.timer = 0;
        }
        break;
      case 'volley':
        this.timer -= s.dt;
        o.telegraph = 'orbs';
        o.telegraphFrac = 1;
        if (this.timer <= 0) {
          o.orb = {
            parryable: true, index: this.fired, of: this.volleySize, damage: GUARDIAN.orbDamage,
            reflectDamage: GUARDIAN.orbReflectDamage, speed: GUARDIAN.orbSpeed,
          };
          this.fired++;
          this.timer = this.phase === 2 ? GUARDIAN.orbGapPhase2 : GUARDIAN.orbGap;
          if (this.fired >= this.volleySize) {
            this.state = 'watch';
            this.timer = GUARDIAN.watch;
          }
        }
        break;
      case 'watch':
        this.timer -= s.dt;
        if (this.timer <= 0) this.toIdle();
        break;
      case 'chargeWindup':
        this.timer -= s.dt;
        o.telegraph = 'charge';
        o.telegraphFrac = clamp01(1 - this.timer / this.telegraphTotal);
        if (this.timer <= 0) {
          this.state = 'charging';
          this.timer = GUARDIAN.chargeMax;
        }
        break;
      case 'charging':
        this.timer -= s.dt;
        o.move = 'charge';
        if (this.timer <= 0) this.onChargeImpact();
        break;
      case 'selfStun':
      case 'exposed':
        this.timer -= s.dt;
        if (this.timer <= 0) this.toIdle();
        break;
      case 'leapWindup':
        this.timer -= s.dt;
        o.telegraph = 'slam';
        o.telegraphFrac = clamp01(1 - this.timer / this.telegraphTotal);
        if (this.timer <= 0) {
          o.leap = true;
          this.state = 'leaping';
          this.timer = GUARDIAN.leapSeconds;
        }
        break;
      case 'leaping':
        // Fists stay overhead through the arc; the ring stays on the floor where it comes down.
        this.timer -= s.dt;
        o.telegraph = 'slam';
        o.telegraphFrac = 1;
        if (this.timer <= 0) {
          o.telegraph = 'none';
          o.landing = {
            unblockable: true, radius: GUARDIAN.leapRadius, damage: GUARDIAN.slamDamage,
            telegraph: this.leapTell, crater: 0,
          };
          this.state = 'slamRecover';
          this.timer = GUARDIAN.slamRecover;
        }
        break;
    }
    o.heavy = o.telegraph === 'slam' || o.telegraph === 'boulder' || o.telegraph === 'stomp';
    o.exposed = this.state === 'exposed';
    o.stunned = this.state === 'exposed' || this.state === 'selfStun';
    o.phase = this.phase;
    o.damageMult = o.exposed ? GUARDIAN.exposedDamageMult : 1;
    return o;
  }
}

// ---------------------------------------------------------------------------- Stone Guardian: crater-leap

/** The hall's open fighting floor (`manifest.cave.arena`): centre, feet height of the floor, radius. */
export interface GuardianArena {
  x: number;
  y: number;
  z: number;
  radius: number;
}

/** The Guardian's own stall timer. The body's unstuck watchdog cannot serve: every re-aim resets it. */
export interface GuardianProgress {
  /** Seconds until it may leap again. */
  cooldown: number;
  /** Seconds it has wanted to close in without getting anywhere (held, not reset, through its attacks). */
  stalled: number;
  /** Closest it has been to its target since the timer last restarted. */
  best: number;
  /** Where it stood when the timer last restarted. */
  ax: number;
  az: number;
}

export function createGuardianProgress(): GuardianProgress {
  return { cooldown: 0, stalled: 0, best: Infinity, ax: 0, az: 0 };
}

export interface GuardianEscapeInput {
  dt: number;
  state: GuardianState;
  /** A hop arc is still playing on the body. */
  hopping: boolean;
  /** Feet position. */
  x: number;
  y: number;
  z: number;
  arena: GuardianArena;
  /** It is trying to close in on its target and has not arrived. */
  seeking: boolean;
  /** The latest route search for that approach found no way (`NpcBody.planState`). */
  unreachable: boolean;
  /** Horizontal distance to the target. */
  dist: number;
}

/** Standing in a hole in the arena floor: feet more than `pitDepth` below it, inside the ring. */
export function guardianPitted(x: number, y: number, z: number, arena: GuardianArena): boolean {
  return y < arena.y - GUARDIAN.pitDepth && Math.hypot(x - arena.x, z - arena.z) <= arena.radius;
}

/**
 * Feet height the approach aims for: the arena floor, never its own pit level. Only a Guardian
 * that has walked down out of the hall (low, and outside the ring) aims at its own level.
 */
export function guardianGoalY(x: number, y: number, z: number, arena: GuardianArena): number {
  return y >= arena.y - GUARDIAN.pitDepth || guardianPitted(x, y, z, arena) ? arena.y : y;
}

function restartProgress(p: GuardianProgress, i: GuardianEscapeInput): void {
  p.stalled = 0;
  p.best = i.dist;
  p.ax = i.x;
  p.az = i.z;
}

/**
 * Should the Guardian leap out? Call once a frame. It is stuck when it stands in a pit in the
 * arena floor, or (while closing in) when no route exists or it has got nowhere for
 * `stallSeconds`: neither `stallCloser` nearer its target nor `stallMove` from where it stood.
 * Only ever out of `idle`, so never during a wind-up, an attack, a charge, a stun or a leap, and
 * not within `leapCooldown` of the last landing.
 */
export function guardianEscape(i: GuardianEscapeInput, p: GuardianProgress): 'none' | 'leap' {
  const leaping = i.state === 'leapWindup' || i.state === 'leaping' || i.hopping;
  if (!leaping && p.cooldown > 0) p.cooldown = Math.max(0, p.cooldown - i.dt);
  if (i.state !== 'idle' || i.hopping) return 'none';
  let stuck = guardianPitted(i.x, i.y, i.z, i.arena);
  if (!i.seeking) restartProgress(p, i);
  else {
    if (i.dist <= p.best - GUARDIAN.stallCloser || Math.hypot(i.x - p.ax, i.z - p.az) >= GUARDIAN.stallMove) restartProgress(p, i);
    else p.stalled += i.dt;
    if (i.unreachable || p.stalled >= GUARDIAN.stallSeconds) stuck = true;
  }
  if (!stuck || p.cooldown > 0) return 'none';
  p.cooldown = GUARDIAN.leapCooldown;
  restartProgress(p, i);
  return 'leap';
}

/**
 * Where a crater-leap comes down: the arena-floor cell nearest the Guardian (at least `leapMin`
 * away, so the leap goes somewhere), leaning toward its target, whose whole 3 x 3 footing is
 * standable at the arena floor height — so never in a crater or on its crumbling lip. Null when
 * no such floor is left. `standable` is `Pathfinder.isStandable` on the live world.
 */
export function guardianLanding(
  arena: GuardianArena,
  from: { x: number; z: number },
  toward: { x: number; z: number },
  standable: (x: number, y: number, z: number) => boolean,
): { x: number; y: number; z: number } | null {
  const reach = arena.radius - 1.5; // the footing stays inside the ring
  const x0 = Math.floor(arena.x - reach), x1 = Math.ceil(arena.x + reach);
  const z0 = Math.floor(arena.z - reach), z1 = Math.ceil(arena.z + reach);
  let best: { x: number; y: number; z: number } | null = null;
  let bestScore = Infinity;
  for (let z = z0; z <= z1; z++)
    for (let x = x0; x <= x1; x++) {
      const cx = x + 0.5, cz = z + 0.5;
      if (Math.hypot(cx - arena.x, cz - arena.z) > reach) continue;
      const far = Math.hypot(cx - from.x, cz - from.z);
      if (far < GUARDIAN.leapMin) continue;
      const score = far + GUARDIAN.leapBias * Math.hypot(cx - toward.x, cz - toward.z);
      if (score >= bestScore) continue;
      let sound = true;
      for (let dz = -1; dz <= 1 && sound; dz++) for (let dx = -1; dx <= 1; dx++) if (!standable(x + dx, arena.y, z + dz)) {
        sound = false;
        break;
      }
      if (!sound) continue;
      bestScore = score;
      best = { x, y: arena.y, z };
    }
  return best;
}

/** What a blow keeps of its damage against the Guardian's stone hide. `open`: exposed or reeling. */
export function guardianHide(weight: 'light' | 'medium' | 'heavy' | 'finisher', open: boolean): number {
  if (open) return 1;
  return weight === 'light' ? GUARDIAN.hideLight : weight === 'medium' ? GUARDIAN.hideMedium : 1;
}

/**
 * Where a pounce comes down: the cell nearest the point `pounceShort` short of the target on the
 * line from the Guardian, whose whole 3 x 3 footing is standable at one height near the target's
 * feet. Null when there is no such floor within two cells of that point (the caller then slams
 * where it stands). `standable` is `Pathfinder.isStandable` on the live world.
 */
export function guardianPounce(
  from: { x: number; z: number },
  target: { x: number; y: number; z: number },
  standable: (x: number, y: number, z: number) => boolean,
): { x: number; y: number; z: number } | null {
  const dx = target.x - from.x, dz = target.z - from.z, d = Math.hypot(dx, dz);
  const k = d > 1e-3 ? Math.max(0, d - GUARDIAN.pounceShort) / d : 0;
  const ix = from.x + dx * k, iz = from.z + dz * k, ty = Math.floor(target.y + 0.01);
  let best: { x: number; y: number; z: number } | null = null;
  let bestAt = Infinity;
  for (let z = Math.floor(iz) - 2; z <= Math.floor(iz) + 2; z++)
    for (let x = Math.floor(ix) - 2; x <= Math.floor(ix) + 2; x++) {
      const far = Math.hypot(x + 0.5 - ix, z + 0.5 - iz);
      if (far >= bestAt) continue;
      for (let y = ty + 1; y >= ty - 3; y--) {
        let sound = true;
        for (let oz = -1; oz <= 1 && sound; oz++) for (let ox = -1; ox <= 1; ox++) if (!standable(x + ox, y, z + oz)) {
          sound = false;
          break;
        }
        if (!sound) continue;
        bestAt = far;
        best = { x, y, z };
        break;
      }
    }
  return best;
}

/**
 * Extra height to DRAW a crater-leap at, on top of the body's hop arc (`NpcBody.renderPosition`).
 * That arc ramps straight from take-off to landing, which is right for a rocket crater but, out
 * of a pit deeper than `leapArcDepth`, runs through the rock under the rim. The depth beyond
 * `leapArcDepth` is climbed in the first `leapClimb` of the way across instead, so the Guardian
 * comes up out of the hole before it travels. `rise` = landing height minus take-off height,
 * `across` = 0..1 of the horizontal way. Zero at both ends: take-off and landing do not move.
 */
export function guardianLeapLift(rise: number, across: number): number {
  const extra = rise - GUARDIAN.leapArcDepth;
  if (!(extra > 0)) return 0;
  const s = Math.min(1, Math.max(0, across));
  const left = 1 - Math.min(1, s / GUARDIAN.leapClimb);
  return extra * (1 - left * left - s);
}
