/**
 * Readable counters (M2 plan §§7.6, 7.7). Pure: no three.js, no DOM, no clock, no dice.
 *
 * An enemy art IS one of four martial intents, and a technique ANSWERS some of them (the table
 * is `src/sim/techniques/intents.ts`). When a technique that answers the art connects while the
 * art is OPEN, that is a Counter Clash: the art is cancelled, the enemy staggers, and the
 * technique's damage is multiplied by the counter chain.
 *
 *   ArtWindow      a fighter's open art: from the start of its telegraph until `COUNTER.grace`
 *                  after it releases
 *   clash()        the one test, through `openArt` / `cancelArt` alone
 *   CounterChain   x1.5, +0.25 for each further clash within 6 s, capped at x2.5
 *   PatternMemory  the last six (intent, answer) pairs: a fighter who reads his own art feints
 *   feintChoice()  the art he throws instead
 */
import type { MartialIntent } from '../sim/techniques/intents';

export const COUNTER = {
  /** An art stays open this long after it releases. */
  grace: 0.15,
  /** The first Counter Clash multiplies the technique's damage by this. */
  base: 1.5,
  /** Each further clash inside `window` adds this. */
  step: 0.25,
  cap: 2.5,
  /** Seconds the chain lasts after a clash. */
  window: 6,
  /** A Step answers an art opened within this many voxels of where it began… */
  stepRange: 7,
  /** …and an art that lands this long after it. */
  stepWindow: 0.4,
  /** A feint: the first art is shown for this share of its wind-up. */
  feintAt: 0.6,
  /** The flare blinks twice over this long while the glyph changes. */
  feintBlink: 0.25,
  /** The habitual technique thrown into a feint: Strain onto the player, and a short stagger. */
  feintStrain: 25,
  feintStagger: 0.6,
  /** Answering the second art of a feint is this many steps on the chain at once. */
  chainedSteps: 2,
  /** How many (intent, answer) pairs a fighter remembers. */
  memory: 6,
} as const;

/** The art a target has open. */
export interface OpenArt {
  intent: MartialIntent;
  /** False when it is thrown at somebody else. */
  aimAtPlayer: boolean;
  /** The second art of a feint: answering it is a chained counter. */
  chained?: boolean;
  /** The key of the technique the fighter expects: thrown into this art, it is the player who is clashed. */
  reads?: string;
}

/** The two optional members of `CombatTarget` a Counter Clash goes through. */
export interface Clashable {
  openArt?: () => OpenArt | null;
  cancelArt?: (staggerSec: number) => void;
}

/** The chain's multiplier after `steps` clashes (0 = no chain: x1). */
export function chainMultiplier(steps: number): number {
  if (!(steps >= 1)) return 1;
  return Math.min(COUNTER.cap, COUNTER.base + COUNTER.step * (Math.floor(steps) - 1));
}

/** The counter chain: it grows with each clash, and ends on a timeout or when the player is hit. */
export class CounterChain {
  steps = 0;
  /** Seconds left before the chain ends. */
  left = 0;

  get multiplier(): number {
    return chainMultiplier(this.steps);
  }

  /** A Counter Clash landed (`steps` at once for a chained counter): the new multiplier. */
  land(steps = 1): number {
    this.steps += Math.max(1, Math.floor(steps));
    this.left = COUNTER.window;
    return this.multiplier;
  }

  step(dt: number): void {
    if (this.left <= 0) return;
    this.left -= dt;
    if (this.left <= 0) this.reset();
  }

  reset(): void {
    this.steps = 0;
    this.left = 0;
  }
}

/** The art `target` has open that a technique with these `answers` counters, or null. */
export function clashable(target: Clashable, answers: readonly MartialIntent[]): OpenArt | null {
  if (!target.cancelArt) return null;
  const open = target.openArt?.();
  return open && open.aimAtPlayer && answers.includes(open.intent) ? open : null;
}

/**
 * Resolve a Counter Clash against `target`: its art is cancelled, it staggers for `staggerSec`,
 * the chain grows. Returns the damage multiplier, or null when there is nothing to clash (no
 * open art, one aimed elsewhere, one this technique does not answer, or a target that cannot be
 * clashed at all).
 */
export function clash(target: Clashable, answers: readonly MartialIntent[], chain: CounterChain, staggerSec: number): { multiplier: number; art: OpenArt } | null {
  const art = clashable(target, answers);
  if (!art) return null;
  target.cancelArt!(staggerSec);
  return { multiplier: chain.land(art.chained ? COUNTER.chainedSteps : 1), art };
}

/** The readout by the reticle. */
export function counterLabel(multiplier: number): string {
  return `COUNTER ×${Number(multiplier.toFixed(2))}`;
}

/**
 * A fighter's open art. `track` is called every frame with the intent being telegraphed (null
 * when none): the art is open from the first telegraphed frame until `COUNTER.grace` after the
 * last one, unless the wind-up was knocked out of him (`abort`).
 */
export class ArtWindow {
  private intent: MartialIntent | null = null;
  private winding = false;
  private grace = 0;
  aimAtPlayer = true;
  chained = false;
  reads: string | undefined = undefined;
  private readonly out: OpenArt = { intent: 'heavy_smash', aimAtPlayer: true };

  track(intent: MartialIntent | null, dt: number, aimAtPlayer = true): void {
    if (intent) {
      this.intent = intent;
      this.winding = true;
      this.grace = COUNTER.grace;
      this.aimAtPlayer = aimAtPlayer;
    } else if (this.winding) {
      // Released this frame: the grace begins.
      this.winding = false;
    } else if (this.intent) {
      this.grace -= dt;
      if (this.grace <= 0) this.abort();
    }
  }

  /** The art is over without a release: cancelled, staggered out of it, or the fight ended. */
  abort(): void {
    this.intent = null;
    this.winding = false;
    this.grace = 0;
    this.chained = false;
    this.reads = undefined;
  }

  get open(): boolean {
    return this.intent !== null;
  }

  /** What `openArt` returns (one object, rewritten: read it, do not keep it). */
  read(): OpenArt | null {
    if (!this.intent) return null;
    const o = this.out;
    o.intent = this.intent;
    o.aimAtPlayer = this.aimAtPlayer;
    o.chained = this.chained || undefined;
    o.reads = this.reads;
    return o;
  }
}

/**
 * What a fighter remembers of how the player answers him: the last `COUNTER.memory` pairs of
 * (his art's intent, the key of the technique that answered it). He READS an intent when the
 * same answer met it in at least `need` of its last `of` appearances.
 */
export class PatternMemory {
  private readonly ring: { intent: MartialIntent; key: string }[] = [];

  constructor(readonly need = 2, readonly of = 3) {}

  note(intent: MartialIntent, key: string): void {
    this.ring.push({ intent, key });
    if (this.ring.length > COUNTER.memory) this.ring.shift();
  }

  /** The answer the player habitually gives `intent`, or null. */
  habit(intent: MartialIntent): string | null {
    const last: string[] = [];
    for (let i = this.ring.length - 1; i >= 0 && last.length < this.of; i--) if (this.ring[i].intent === intent) last.push(this.ring[i].key);
    for (const key of last) {
      let n = 0;
      for (const k of last) if (k === key) n++;
      if (n >= this.need) return key;
    }
    return null;
  }

  reads(intent: MartialIntent): boolean {
    return this.habit(intent) !== null;
  }

  get size(): number {
    return this.ring.length;
  }

  clear(): void {
    this.ring.length = 0;
  }
}

/** An art a fighter owns, for the feint choice: what it is, and what it stops. */
export interface OwnedArt<Id extends string = string> {
  id: Id;
  intent: MartialIntent;
  answers: readonly MartialIntent[];
}

/**
 * The art thrown instead of `current` against a player whose habitual technique answers
 * `habit.answers` and is itself `habit.intent`: one whose intent that technique does NOT answer,
 * and, where there is a choice, one that answers the technique's own intent. The first such art
 * in the order the fighter owns them; null when every other art would be answered too (then he
 * does not feint). No dice.
 */
export function feintChoice<Id extends string>(
  arts: readonly OwnedArt<Id>[], current: Id, habit: { answers: readonly MartialIntent[]; intent: MartialIntent | null },
): Id | null {
  const free = arts.filter((a) => a.id !== current && !habit.answers.includes(a.intent));
  if (!free.length) return null;
  const best = habit.intent ? free.find((a) => a.answers.includes(habit.intent!)) : undefined;
  return (best ?? free[0]).id;
}

/** What a fighter knows of a technique that met him: what it stops, and what it is itself. */
export interface Habit {
  answers: readonly MartialIntent[];
  intent: MartialIntent | null;
}

/**
 * Is the art a fighter is beginning a bait? It is when his memory reads how the player answers
 * it, he knows that technique, and he owns an art it does not answer: `to` is the art he will
 * throw instead and `key` the technique he expects to be thrown at the bait.
 */
export function planFeint<Id extends string>(
  memory: PatternMemory, known: ReadonlyMap<string, Habit>, arts: readonly OwnedArt<Id>[], current: Id,
): { to: Id; key: string } | null {
  const own = arts.find((a) => a.id === current);
  if (!own) return null;
  const key = memory.habit(own.intent);
  const habit = key === null ? undefined : known.get(key);
  if (key === null || !habit) return null;
  const to = feintChoice(arts, current, habit);
  return to === null ? null : { to, key };
}
