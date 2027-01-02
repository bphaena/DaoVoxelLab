/**
 * The sparring dummy's two small pieces of bookkeeping (plan §7.8), pure so they are tested
 * without a scene: the tally that turns a run of hits into "the last technique", and the loop
 * that decides what the centre dummy is showing at any moment.
 */
import { INTENT_NAMES, MARTIAL_INTENTS, type MartialIntent } from '../../sim/techniques';

/** Hits closer together than this belong to one technique (lingering ticks are 0.5 s apart). */
export const TALLY_GAP = 1.6;

export class DummyTally {
  damage = 0;
  strain = 0;
  hits = 0;
  private quiet = Infinity;

  /** A hit landed. */
  add(damage: number, strain: number): void {
    if (this.quiet > TALLY_GAP) {
      this.damage = 0;
      this.strain = 0;
      this.hits = 0;
    }
    this.quiet = 0;
    this.damage += damage;
    this.strain += strain;
    this.hits++;
  }

  step(dt: number): void {
    this.quiet += dt;
  }

  clear(): void {
    this.damage = this.strain = this.hits = 0;
    this.quiet = Infinity;
  }

  /** The plate's line. */
  text(): string {
    if (!this.hits) return 'Strike it: the plate reads the last technique';
    const r = (v: number): number => Math.round(v * 10) / 10;
    return `Last: ${r(this.damage)} damage · ${r(this.strain)} Strain${this.hits > 1 ? ` · ${this.hits} hits` : ''}`;
  }
}

/** The loop's length, and how much of it is the wind-up the art is shown for. */
export const SHOW_EVERY = 3;
export const SHOW_FOR = 1.2;

/** What the centre dummy shows: nothing, or one of the four intents, in this order. */
export const SHOW_ORDER: readonly (MartialIntent | null)[] = [null, ...MARTIAL_INTENTS];

export type ShowEvent = 'open' | 'release' | null;

/**
 * The 3 s loop. Each turn the dummy shows its art for `SHOW_FOR` seconds ('open'), then lets it
 * go ('release': nothing is thrown, the art deals no damage) and stands until the turn is up.
 */
export class ShowLoop {
  /** Index into `SHOW_ORDER`. */
  index = 0;
  /** Seconds into the turn. */
  t = 0;
  /** The art is being shown right now. */
  showing = false;

  get intent(): MartialIntent | null {
    return SHOW_ORDER[this.index];
  }

  /** [E]: the next thing to show, starting a fresh turn. */
  cycle(): MartialIntent | null {
    this.index = (this.index + 1) % SHOW_ORDER.length;
    this.t = SHOW_EVERY; // the new art is shown at once
    this.showing = false;
    return this.intent;
  }

  /** The art was answered: it is over for this turn. */
  cancel(): void {
    this.showing = false;
  }

  step(dt: number): ShowEvent {
    if (this.intent === null) {
      this.t = 0;
      this.showing = false;
      return null;
    }
    this.t += dt;
    if (this.t >= SHOW_EVERY) {
      this.t -= SHOW_EVERY;
      if (this.t > SHOW_FOR) this.t = 0;
      this.showing = true;
      return 'open';
    }
    if (this.showing && this.t >= SHOW_FOR) {
      this.showing = false;
      return 'release';
    }
    return null;
  }

  /** What the plate and the prompt call it. */
  label(): string {
    const i = this.intent;
    return i ? INTENT_NAMES[i] : 'Nothing';
  }
}
