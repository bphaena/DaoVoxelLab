/**
 * Programs: what the caster's body does between the windup and the release. Four of them, each
 * written once; a technique names one and gives it a distance.
 *
 *   none        stand and release
 *   lunge       a short burst forward, then release
 *   rise-dive   a snap leap and a plunge; the release is the landing (from the air: the plunge alone)
 *   blink       be `distance` further along the aim, at once; the release covers the path
 *
 * This file also holds the cast's TIMELINE as plain numbers (`planCast`): the list of timed steps
 * the executor will run for a spec, worked out without a scene so the tests can walk it for every
 * valid recipe.
 */
import type { TechniqueSpec } from '../../sim/techniques';

/** The leap of a rise-dive: a short, sharp hop. The dive starts after `rise` seconds at the latest. */
export const RISE_DIVE = {
  leap: 12.5,
  rise: 0.24,
  dive: 50,
  /** A dive that never finds the ground lands anyway after this long. */
  cap: 3,
  /** Falling further than this makes the landing a meteor: wider, harder, and thrown further. */
  meteorFall: 7,
  meteorRadius: 1.25,
  meteorDamage: 1.35,
  meteorKnock: 1.2,
} as const;

export const LUNGE = {
  /** Seconds from the burst to the release. */
  time: 0.12,
  /** Burst speed per voxel of distance (ground friction eats the rest). */
  speedPerVoxel: 4,
} as const;

export const BLINK = {
  /** The path is walked in steps this long; the blink stops short of the first wall. */
  step: 0.5,
  /** Seconds the caster is held at the far end before the release. */
  time: 0.04,
} as const;

/** The longest a program may hold a cast before its release, by program. */
export const PROGRAM_TIME: Readonly<Record<TechniqueSpec['program'], number>> = {
  none: 0,
  lunge: LUNGE.time,
  'rise-dive': RISE_DIVE.rise + RISE_DIVE.cap,
  blink: BLINK.time,
};

export type CastPhase = 'windup' | 'program' | 'release' | 'pulse' | 'guard-down' | 'recover' | 'done';

export interface CastStep {
  /** Seconds after the key press (the latest it can happen). */
  at: number;
  phase: CastPhase;
}

export interface CastPlan {
  steps: CastStep[];
  /** When the release happens at the latest. */
  release: number;
  /** When the caster may cast again (release + recovery). */
  free: number;
  /** When the last thing this cast started is over: its pulses, its guard, its flight. */
  end: number;
}

/** How long an emission stays in the world once released (a flight, an orbit, a spreading ring). */
export function emissionLife(spec: TechniqueSpec): number {
  const e = spec.emit;
  if (spec.delivery === 'projectile') {
    const flight = e.speed > 0 ? e.range / e.speed : 0;
    const orbit = e.orbit && e.speed > 0 ? (e.orbit.turns * 2 * Math.PI * e.orbit.radius) / e.speed : 0;
    return Math.max(flight, orbit);
  }
  if (spec.delivery === 'ring' && e.speed > 0) return e.radius / e.speed;
  return 0;
}

/**
 * The timeline of one cast. Exactly one release; `emit.ticks` pulses after it, `emit.tickEvery`
 * apart; a guard comes down `emit.ward` seconds after it went up. Every time is finite.
 */
export function planCast(spec: TechniqueSpec): CastPlan {
  const steps: CastStep[] = [{ at: 0, phase: 'windup' }];
  const program = spec.windup;
  steps.push({ at: program, phase: 'program' });
  const release = program + PROGRAM_TIME[spec.program];
  steps.push({ at: release, phase: 'release' });
  let end = release + emissionLife(spec);
  for (let i = 1; i <= spec.emit.ticks; i++) {
    const at = release + i * spec.emit.tickEvery;
    steps.push({ at, phase: 'pulse' });
    end = Math.max(end, at);
  }
  if (spec.delivery === 'guard') {
    const down = release + spec.emit.ward;
    steps.push({ at: down, phase: 'guard-down' });
    end = Math.max(end, down);
  }
  const free = release + spec.recovery;
  steps.push({ at: free, phase: 'recover' });
  end = Math.max(end, free);
  steps.push({ at: end, phase: 'done' });
  steps.sort((a, b) => a.at - b.at);
  return { steps, release, free, end };
}

/** Minimal view of the world a blink needs. */
export type Solid = (x: number, y: number, z: number) => boolean;

/**
 * How far a blink of `distance` gets from (x, y, z) (feet) along the flat unit (dx, dz) before a
 * wall: the last step whose body cells are all free. 0 when the first step is blocked.
 */
export function blinkReach(solid: Solid, x: number, y: number, z: number, dx: number, dz: number, distance: number): number {
  let ok = 0;
  for (let d = BLINK.step; d <= distance + 1e-6; d += BLINK.step) {
    const px = x + dx * d, pz = z + dz * d;
    if (solid(px, y + 0.3, pz) || solid(px, y + 1, pz) || solid(px, y + 1.7, pz)) break;
    ok = d;
  }
  return ok;
}
