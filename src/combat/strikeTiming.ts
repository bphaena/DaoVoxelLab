/**
 * When a move's blow lands, as the driver (Melee) times it: how long the move's animation runs,
 * where in it the driver starts, and the normalised times at which its hits resolve. Pure, so a
 * test can hold every move's strike window against the frame the damage actually lands on.
 */
import { KICK } from './weapons/classes';

/** A Heavy's wind-up once released, and the pause after any art before the next swing. */
export const HEAVY_WINDUP = 0.12;
export const ART_RECOVERY = 0.42;
/** How long a Dash art is carried before it strikes. */
export const DASH_ART_TIME = 0.2;
/** Between the hits of an art that lands more than once. */
export const MULTI_HIT_GAP = 0.13;

export interface StrikeTiming {
  /** Seconds the whole move takes. */
  duration: number;
  /** The normalised time the move starts from. */
  from: number;
  /** The normalised times its hits land at. */
  hits: number[];
}

const hitsAt = (first: number, count: number, duration: number, from: number): number[] =>
  Array.from({ length: count }, (_, i) => from + (first + MULTI_HIT_GAP * i) / duration);

/** One hit of the combo: it lands on the click, and the move is over a moment before the next may start. */
export const lightTiming = (cadence: number): StrikeTiming => ({ duration: Math.max(0.1, cadence * 0.92), from: 0, hits: [0] });

/** A Heavy is released from its held coil (`anticipate`), and lands `HEAVY_WINDUP` later. */
export function heavyTiming(anticipate: number, hits = 1): StrikeTiming {
  const duration = HEAVY_WINDUP + ART_RECOVERY + MULTI_HIT_GAP * (hits - 1);
  return { duration, from: anticipate, hits: hitsAt(HEAVY_WINDUP, hits, duration, anticipate) };
}

/** A Dash art strikes as the dash arrives. */
export function dashTiming(hits = 1): StrikeTiming {
  const duration = DASH_ART_TIME + ART_RECOVERY * 0.7 + MULTI_HIT_GAP * (hits - 1);
  return { duration, from: 0, hits: hitsAt(DASH_ART_TIME, hits, duration, 0) };
}

/** The kick on its own key. */
export function kickTiming(): StrikeTiming {
  const duration = KICK.windup + 0.22;
  return { duration, from: 0, hits: [KICK.windup / duration] };
}
