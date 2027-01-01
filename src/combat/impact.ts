/**
 * One impact model for every hit in the game (pure: no three.js, no DOM, no clock).
 *
 * A hit has a WEIGHT (light / medium / heavy / finisher) that decides its hit-stop, its camera
 * shake and how an unguarded target reacts, and it carries STRAIN: the one defensive gauge every
 * humanoid has. Strain fills as hits land (faster when they are absorbed on a block), drains
 * again after a short quiet spell, and a full gauge is a Guard Break.
 *
 * The player, guards, Master Shen, bandits, cultists and duelists all resolve through
 * `resolveHit`; beasts, slimes and the Stone Guardian have no gauge (`maxStrain` 0) and use the
 * weight table alone.
 */

export type Weight = 'light' | 'medium' | 'heavy' | 'finisher';
export type React = 'none' | 'flinch' | 'reel' | 'stagger' | 'guardBreak';

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

/** Every number of the impact model, in one table. */
export const IMPACT = {
  hitStop: { light: 0.035, medium: 0.05, heavy: 0.08, finisher: 0.1, parry: 0.12, guardBreak: 0.14 },
  shake: { light: 0.05, medium: 0.1, heavy: 0.22, finisher: 0.28, parry: 0.25, guardBreak: 0.35 },
  /** Seconds an unguarded target is taken out of its action, by weight. */
  reactTime: { light: 0.18, medium: 0.3, heavy: 0.45, finisher: 0.45 },
  /** A Perfect Parry staggers the melee attacker this long and loads this much Strain onto them. */
  parryStagger: 1.6,
  parryStrain: 40,
  /** A Perfect Parry takes this much Strain off the one who parried. */
  parryRelief: 25,
  /** Guard Break: how long a foe is staggered, and how much more it is hurt meanwhile. */
  guardBreakStagger: 1.4,
  staggerDamage: 1.5,
  /** The gauge restarts from this fraction after a Guard Break. */
  breakReset: 0.5,
  /** Strain gained on an absorbed (blocked) hit, as a multiple of the hit's own Strain. */
  blockStrain: 1.5,
  /** Knock kept when a hit is absorbed on a block. */
  blockKnock: 0.35,
  /** Extra Strain for holding a guard into an unblockable attack. */
  unblockableStrain: 30,
  /** Strain drains this fast (per second) once this long has passed without a hit. */
  strainDecay: 18,
  strainDelay: 1.2,
  /** Two strikes going active this close together cancel each other. */
  clashWindow: 0.08,
  clashStrain: 10,
  clashPush: 2,
  /** A swing carries its victim sideways by up to this angle (radians). */
  swingTurn: (25 * Math.PI) / 180,
  /** A killing blow throws the body this much harder. */
  killKnock: 2,
} as const;

export interface Hit {
  damage: number;
  /** Strain the hit loads onto a gauge (before the block multiplier). */
  strain: number;
  /** Horizontal knock speed, and the upward part. */
  knock: number;
  lift: number;
  weight: Weight;
  /** Goes through a block (crimson heavies, kicks, class Heavies). */
  unblockable?: boolean;
  /** Where the blow came from. */
  from: Vec3Like;
  /** Which way the swing travels, -1 (to the attacker's left) .. +1: turns the knock sideways. */
  side?: number;
}

export interface Guard {
  strain: number;
  /** 0 = no gauge (beasts, slimes, the Guardian, villagers). */
  maxStrain: number;
  blocking: boolean;
  /** Body yaw (yaw 0 faces -Z, positive turns left), for a frontal block. */
  facing: number;
  /** Mid heavy attack: a light hit does not interrupt it. */
  committed: boolean;
  /** Seconds of stagger left. */
  staggered: number;
  /** Fraction of a blocked hit's damage that still lands (0 for the player's Qi Shield). */
  blockFrac?: number;
  /** Cosine of half the arc a block covers in front of `facing`; omit for an all-round guard. */
  blockArcCos?: number;
  /** Health left, so a killing blow can be told. */
  hp?: number;
  /** How long this one's Guard Break lasts (default `IMPACT.guardBreakStagger`). */
  breakTime?: number;
}

export interface Outcome {
  damage: number;
  strainAfter: number;
  react: React;
  reactTime: number;
  hitStop: number;
  shake: number;
  knock: Vec3Like;
  blocked: boolean;
  /** The blow took the target's last health. */
  kill: boolean;
}

/** Does a block held at `facing` cover a blow arriving from `from`? */
export function blockCovers(guard: Guard, from: Vec3Like, at: Vec3Like): boolean {
  if (guard.blockArcCos === undefined) return true;
  const dx = from.x - at.x, dz = from.z - at.z;
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return true;
  // Facing direction at yaw: (-sin yaw, -cos yaw).
  const dot = (dx * -Math.sin(guard.facing) + dz * -Math.cos(guard.facing)) / len;
  return dot >= guard.blockArcCos;
}

/** What a hit does to a target standing at `targetPos` with this guard. Pure; mutates nothing. */
export function resolveHit(hit: Hit, guard: Guard, targetPos: Vec3Like): Outcome {
  const hasGauge = guard.maxStrain > 0;
  const blocked = guard.blocking && !hit.unblockable && blockCovers(guard, hit.from, targetPos);

  let damage: number;
  let gain: number;
  if (blocked) {
    damage = hit.damage * (guard.blockFrac ?? 0);
    gain = hit.strain * IMPACT.blockStrain;
  } else {
    damage = hit.damage * (guard.staggered > 0 ? IMPACT.staggerDamage : 1);
    gain = hit.strain + (hit.unblockable && guard.blocking ? IMPACT.unblockableStrain : 0);
  }
  const kill = guard.hp !== undefined && damage >= guard.hp && damage > 0;

  let strainAfter = hasGauge ? Math.min(guard.maxStrain, guard.strain + Math.max(0, gain)) : 0;
  let react: React = 'none';
  let reactTime = 0;
  let hitStop: number = blocked ? IMPACT.hitStop.light : IMPACT.hitStop[hit.weight];
  let shake: number = blocked ? IMPACT.shake.light : IMPACT.shake[hit.weight];

  if (hasGauge && strainAfter >= guard.maxStrain) {
    react = 'guardBreak';
    reactTime = guard.breakTime ?? IMPACT.guardBreakStagger;
    hitStop = IMPACT.hitStop.guardBreak;
    shake = IMPACT.shake.guardBreak;
    strainAfter = guard.maxStrain * IMPACT.breakReset;
  } else if (!blocked) {
    if (hit.weight === 'light') {
      if (!guard.committed) {
        react = 'flinch';
        reactTime = IMPACT.reactTime.light;
      }
    } else {
      react = 'reel';
      reactTime = IMPACT.reactTime[hit.weight];
    }
  }

  // Knock: along attacker -> target, turned toward the swing's travel side, plus the lift.
  let kx = targetPos.x - hit.from.x, kz = targetPos.z - hit.from.z;
  const len = Math.hypot(kx, kz);
  if (len < 1e-6) {
    kx = 0;
    kz = 0;
  } else {
    kx /= len;
    kz /= len;
  }
  const turn = Math.max(-1, Math.min(1, hit.side ?? 0)) * IMPACT.swingTurn;
  if (turn !== 0) {
    const c = Math.cos(turn), s = Math.sin(turn);
    const rx = kx * c + kz * s, rz = -kx * s + kz * c;
    kx = rx;
    kz = rz;
  }
  const scale = (blocked ? IMPACT.blockKnock : 1) * (kill ? IMPACT.killKnock : 1);
  const knock = { x: kx * hit.knock * scale, y: hit.lift * scale, z: kz * hit.knock * scale };

  return { damage, strainAfter, react, reactTime, hitStop, shake, knock, blocked, kill };
}

/** Strain after `dt` more seconds, `sinceHit` seconds after the last hit. */
export function stepStrain(strain: number, sinceHit: number, dt: number): number {
  if (strain <= 0 || sinceHit < IMPACT.strainDelay) return Math.max(0, strain);
  return Math.max(0, strain - IMPACT.strainDecay * dt);
}

/** Two strikes whose active moments are `tA` and `tB` (seconds) cancel each other. */
export function isClash(tA: number, tB: number, window: number = IMPACT.clashWindow): boolean {
  return Math.abs(tA - tB) <= window;
}

/** The weight a hit has when nobody said: what the old 25-damage stagger threshold meant. */
export function weightOf(damage: number): Weight {
  return damage >= 50 ? 'heavy' : damage >= 25 ? 'medium' : 'light';
}

/** What a target's `takeDamage` is handed, as far as the impact model cares. */
export interface HitInfo {
  from?: Vec3Like;
  impulse?: Vec3Like;
  weight?: Weight;
  strain?: number;
  unblockable?: boolean;
  side?: number;
}

/**
 * Build a `Hit` from a `takeDamage(amount, info)` call. A hit that names no weight or Strain gets
 * them from its damage; its knock is read off the impulse it carries.
 */
export function hitOf(amount: number, info: HitInfo | undefined, at: Vec3Like): Hit {
  const imp = info?.impulse;
  return {
    damage: amount,
    strain: info?.strain ?? amount * 0.5,
    knock: imp ? Math.hypot(imp.x, imp.z) : 0,
    lift: imp ? imp.y : 0,
    weight: info?.weight ?? weightOf(amount),
    unblockable: info?.unblockable,
    // No origin given: along the impulse, else straight down on the spot (no knock direction).
    from: info?.from ?? (imp ? { x: at.x - imp.x, y: at.y, z: at.z - imp.z } : at),
    side: info?.side,
  };
}

/**
 * A fighter's guard with its own clock: Strain, stagger, block and commitment. Every humanoid foe
 * holds one; `take` resolves a hit against it and applies the result to the gauge.
 */
export class Stance implements Guard {
  strain = 0;
  staggered = 0;
  blocking = false;
  committed = false;
  facing = 0;
  /** Seconds since the last hit landed. */
  sinceHit = 99;
  /** Seconds the last reaction (flinch / reel) still has to run. */
  reacting = 0;

  constructor(
    public maxStrain: number,
    public blockFrac = 0.2,
    public blockArcCos: number | undefined = Math.cos((60 * Math.PI) / 180),
    public breakTime: number = IMPACT.guardBreakStagger,
  ) {}

  step(dt: number): void {
    this.staggered = Math.max(0, this.staggered - dt);
    this.reacting = Math.max(0, this.reacting - dt);
    this.sinceHit += dt;
    if (this.staggered <= 0) this.strain = stepStrain(this.strain, this.sinceHit, dt);
  }

  /** Resolve `hit` against this guard and take the consequences (Strain, stagger, reaction). */
  take(hit: Hit, at: Vec3Like, hp?: number): Outcome {
    const o = resolveHit(hit, { ...this.view(), hp }, at);
    this.strain = o.strainAfter;
    this.sinceHit = 0;
    if (o.react === 'guardBreak' || o.react === 'stagger') {
      this.staggered = Math.max(this.staggered, o.reactTime);
      this.blocking = false;
    } else if (o.react !== 'none') this.reacting = Math.max(this.reacting, o.reactTime);
    return o;
  }

  /** The player Perfect-Parried this one's blow: staggered, and loaded with Strain. */
  parried(): React {
    this.sinceHit = 0;
    this.blocking = false;
    this.strain = Math.min(this.maxStrain, this.strain + IMPACT.parryStrain);
    if (this.maxStrain > 0 && this.strain >= this.maxStrain) {
      this.strain = this.maxStrain * IMPACT.breakReset;
      this.staggered = Math.max(this.staggered, IMPACT.parryStagger, this.breakTime);
      return 'guardBreak';
    }
    this.staggered = Math.max(this.staggered, IMPACT.parryStagger);
    return 'stagger';
  }

  reset(): void {
    this.strain = 0;
    this.staggered = 0;
    this.reacting = 0;
    this.blocking = false;
    this.committed = false;
    this.sinceHit = 99;
  }

  private view(): Guard {
    return {
      strain: this.strain, maxStrain: this.maxStrain, blocking: this.blocking, facing: this.facing,
      committed: this.committed, staggered: this.staggered, blockFrac: this.blockFrac,
      blockArcCos: this.blockArcCos, breakTime: this.breakTime,
    };
  }
}
