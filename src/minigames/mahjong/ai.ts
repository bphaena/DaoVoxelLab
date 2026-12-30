/**
 * How a villager plays. Decisions are made from a SeatView only (their own tiles plus what lies
 * open on the table), so nobody peeks, and from the same five sliders that drive src/social:
 *
 *   greed     chases expensive hands           boldness  calls Pong early, keeps pushing into danger
 *   cunning   reads discards, defends          honor     patient, prefers to keep the hand concealed
 *   warmth    a little slower to snatch tiles
 *
 * The idea: a hand is worth (its likely price) ^ ambition * (chance of getting there), looked at
 * once per plan (quick win, flush, all pongs, seven pairs). Discards add the danger of feeding
 * someone, weighed by how careful the player is and how threatening the table looks.
 */
import { rngInt, type HasRng } from '../../social/rng';
import type { Sliders } from '../../social/types';
import { MAX_FAN, pointsFor } from './fan';
import { shanten, shantenPairs, shantenSets, usefulKinds } from './hand';
import { nextSeat, seenCounts, type Meld, type Move, type Seat, type SeatView } from './engine';
import { COPIES, KINDS, canStartRun, countKinds, isDragon, isSimple, kindOf, suitIndex, type Counts, type Kind } from './tiles';

export interface PlayStyle {
  /** 0..1 each. */
  ambition: number;
  aggression: number;
  caution: number;
  reading: number;
  patience: number;
}

const unit = (v: number): number => Math.max(0, Math.min(1, v));

export function styleOf(s: Sliders): PlayStyle {
  const g = s.greed / 100, h = s.honor / 100, b = s.boldness / 100, w = s.warmth / 100, c = s.cunning / 100;
  return {
    ambition: unit(0.42 + g * 0.42 + b * 0.16),
    aggression: unit(0.45 + b * 0.45 + g * 0.12 - w * 0.08),
    caution: unit(0.5 - b * 0.4 + c * 0.15),
    reading: unit(0.45 + c * 0.55),
    patience: unit(0.45 + h * 0.35 - b * 0.2),
  };
}

/** A two-word read on a player, for name plates. */
export function styleName(s: Sliders): string {
  const p = styleOf(s);
  if (p.aggression > 0.62 && p.reading < 0.56) return 'Calls everything';
  if (p.ambition > 0.62 && p.aggression > 0.62) return 'High roller';
  if (p.aggression > 0.62) return 'Calls everything';
  if (p.caution > 0.6 && p.ambition > 0.6) return 'Patient miser';
  if (p.reading > 0.72) return 'Reads the table';
  if (p.caution > 0.62) return 'Plays it safe';
  if (p.patience > 0.6) return 'Keeps it closed';
  return 'Steady hand';
}

// ---------------------------------------------------------------- what a hand is worth

const meldSuits = (melds: readonly Meld[]): { suits: Set<number>; dragons: boolean } => {
  const suits = new Set<number>();
  let dragons = false;
  for (const d of melds) if (isDragon(d.kind)) dragons = true; else suits.add(suitIndex(d.kind));
  return { suits, dragons };
};

const onlySuit = (c: Counts, suit: number, dragons: boolean): Counts => c.map((n, k) => ((isDragon(k) ? dragons : suitIndex(k) === suit) ? n : 0));

function shantenPongs(c: Counts, melds: readonly Meld[]): number {
  if (melds.some((d) => d.type === 'chow')) return 99;
  let sets = melds.length, pairs = 0;
  for (const n of c) if (n >= 3) sets++; else if (n === 2) pairs++;
  return 8 - 2 * sets - Math.min(pairs, 5 - sets);
}

/** How much a wide-open hand is worth, and what each step of distance costs on top of the plan's own price. */
const OUTS_WEIGHT = 0.3, DISTANCE_COST = 0.15;

/** Log-value of a resting (13-tile) hand: which plan looks best, and how good it is. */
function handValue(c: Counts, melds: readonly Meld[], seen: Counts, style: PlayStyle, wallLeft: number, countOuts: boolean): number {
  const n = melds.length, taste = 0.3 + style.ambition * 0.95;
  // Each missing tile costs more as the wall runs down.
  const step = Math.log(0.24 + 0.24 * Math.min(1, wallLeft / 60));
  const closed = melds.every((d) => d.from === null);

  let extra = 0;
  for (let k = 27; k < KINDS; k++) {
    if (c[k] >= 3 || melds.some((d) => d.kind === k)) extra += 1;
    else if (c[k] === 2 && seen[k] <= 3) extra += 0.45;
  }
  for (const d of melds) if (d.type === 'kong') extra += 1;
  const simple = c.every((x, k) => x === 0 || isSimple(k)) && melds.every((d) => isSimple(d.kind) && (d.type !== 'chow' || isSimple(d.kind + 2)));

  const worth = (fan: number, away: number): number => Math.log(pointsFor(1) + (pointsFor(MAX_FAN) - 1) * ((2 ** Math.min(MAX_FAN - 1, fan - 1) - 1) / (2 ** (MAX_FAN - 1) - 1))) * taste + step * Math.max(0, away);
  const base = shanten(c, n);
  let best = worth(1 + extra + (closed ? 0.4 + style.patience * 0.8 : 0) + (simple ? 0.8 : 0), base);
  const { suits, dragons } = meldSuits(melds);
  if (suits.size <= 1) {
    for (let s = 0; s < 3; s++) {
      if (suits.size === 1 && !suits.has(s)) continue;
      best = Math.max(best, worth(2.4 + extra + (closed ? 0.8 : 0), shantenSets(onlySuit(c, s, true), n)));
      if (!dragons) best = Math.max(best, worth(4.2 + (closed ? 0.8 : 0), shantenSets(onlySuit(c, s, false), n)));
    }
  }
  best = Math.max(best, worth(2.2 + extra, shantenPongs(c, melds)));
  if (n === 0) best = Math.max(best, worth(3.2, shantenPairs(c, 0)));

  if (countOuts) {
    let outs = 0;
    for (const k of usefulKinds(c, n)) outs += COPIES - seen[k];
    // Hands further away always have more useful tiles, so that alone must never pay for a step back.
    best += base === 0 ? Math.log(1 + outs * 0.3) : Math.log(1 + outs * 0.05) * OUTS_WEIGHT - base * DISTANCE_COST;
  }
  return best;
}

// ---------------------------------------------------------------- reading the others

/** 0..1: how close to winning an opponent looks from the outside. */
export function threatOf(v: SeatView, seat: Seat): number {
  const p = v.table[seat], called = p.melds.filter((d) => d.from !== null).length;
  let t = [0.08, 0.2, 0.45, 0.8, 1][Math.min(4, called)] + Math.max(0, p.thrown.length - 7) * 0.05;
  const { suits } = meldSuits(p.melds);
  if (p.melds.length >= 2 && suits.size <= 1) t += 0.2;
  return Math.min(1, t);
}

/** 0..1: how likely throwing this kind is to feed that opponent. */
export function dangerTo(v: SeatView, seat: Seat, kind: Kind, seen: Counts): number {
  const p = v.table[seat];
  if (p.thrown.includes(kind)) return 0.06;
  const live = COPIES - seen[kind];
  let d = isDragon(kind) ? [0.12, 0.35, 0.8, 0.9][Math.min(3, live)] : isSimple(kind) ? (kind % 9 >= 2 && kind % 9 <= 6 ? 0.75 : 0.6) : 0.42;
  if (!isDragon(kind) && live === 0) d *= 0.6;
  // Anyone just threw this and nobody wanted it.
  for (let i = 0; i < 4; i++) if (v.table[i].thrown[v.table[i].thrown.length - 1] === kind) d *= 0.35;
  const { suits } = meldSuits(p.melds);
  if (p.melds.length >= 2 && suits.size === 1 && !isDragon(kind)) d *= suits.has(suitIndex(kind)) ? 1.35 : 0.35;
  return Math.min(1, d);
}

/** 0..1 danger of a discard against the whole table: the worst opponent counts most. */
export function dangerOf(v: SeatView, kind: Kind, seen: Counts = seenCounts(v)): number {
  let worst = 0, sum = 0;
  for (let i = 1; i < 4; i++) {
    const s = nextSeat(v.seat, i), d = threatOf(v, s) * dangerTo(v, s, kind, seen);
    worst = Math.max(worst, d);
    sum += d;
  }
  return Math.min(1, worst * 0.75 + sum * 0.15);
}

// ---------------------------------------------------------------- choosing

export interface DiscardChoice {
  kind: Kind;
  value: number;
  danger: number;
  /** Distance to a win after this discard. */
  away: number;
}

/** Every different discard, best first. */
export function rankDiscards(v: SeatView, style: PlayStyle): DiscardChoice[] {
  const c = countKinds(v.hand), seen = seenCounts(v), melds = v.table[v.seat].melds;
  const afraid = (0.4 + style.caution * 3.4) * (0.5 + style.reading * 0.8);
  const out: DiscardChoice[] = [];
  for (let k = 0; k < KINDS; k++) {
    if (c[k] === 0) continue;
    c[k]--;
    const away = shanten(c, melds.length);
    // The closer to winning, the more a danger is worth.
    const nerve = away <= 0 ? 0.35 : away === 1 ? 0.7 : 1.15;
    const real = dangerOf(v, k, seen);
    // Poor readers only feel a vague unease.
    const danger = real * style.reading + 0.3 * (1 - style.reading);
    out.push({ kind: k, away, danger: real, value: handValue(c, melds, seen, style, v.wallLeft, true) - danger * afraid * nerve });
    c[k]++;
  }
  return out.sort((a, b) => b.value - a.value || a.kind - b.kind);
}

function chooseDiscard(v: SeatView, style: PlayStyle, rng: HasRng): Move {
  const ranked = rankDiscards(v, style);
  // Two close choices: a careless player does not always see which is better.
  let pick = ranked[0];
  if (ranked.length > 1 && ranked[0].value - ranked[1].value < 0.12 && rngInt(rng, 100) < 45 - style.reading * 40) pick = ranked[1];
  // Prefer the tile just drawn: it says the least about the hand.
  const same = v.hand.filter((t) => kindOf(t) === pick.kind);
  return { type: 'discard', tile: v.drawn !== null && same.includes(v.drawn) ? v.drawn : same[0] };
}

const fakeMeld = (type: Meld['type'], kind: Kind, from: Seat | null): Meld => ({ type, kind, tiles: [], from, claimed: null });

/** Best value after taking a claim and throwing the least useful tile. */
function afterClaim(c: Counts, melds: readonly Meld[], seen: Counts, style: PlayStyle, wallLeft: number): number {
  let best = -Infinity;
  for (let k = 0; k < KINDS; k++) {
    if (c[k] === 0) continue;
    c[k]--;
    best = Math.max(best, handValue(c, melds, seen, style, wallLeft, false));
    c[k]++;
  }
  return best;
}

function chooseClaim(v: SeatView, style: PlayStyle, rng: HasRng): Move {
  const pass: Move = { type: 'pass' }, { tile, from } = v.offer!, kind = kindOf(tile);
  const c = countKinds(v.hand), seen = seenCounts(v), melds = v.table[v.seat].melds;
  const stay = handValue(c, melds, seen, style, v.wallLeft, false);
  let best: Move = pass, bestGain = 0;
  for (const m of v.legal) {
    let value: number, eager: number;
    if (m.type === 'pong') {
      c[kind] -= 2;
      value = afterClaim(c, [...melds, fakeMeld('pong', kind, from)], seen, style, v.wallLeft);
      c[kind] += 2;
      eager = -0.95 + style.aggression * 1.6 - style.patience * 0.25;
    } else if (m.type === 'chow') {
      for (let i = 0; i < 3; i++) if (m.low + i !== kind) c[m.low + i]--;
      value = afterClaim(c, [...melds, fakeMeld('chow', m.low, from)], seen, style, v.wallLeft);
      for (let i = 0; i < 3; i++) if (m.low + i !== kind) c[m.low + i]++;
      eager = -1.05 + style.aggression * 0.9 - style.patience * 0.35;
    } else if (m.type === 'kong') {
      c[kind] -= 3;
      value = handValue(c, [...melds, fakeMeld('kong', kind, from)], seen, style, v.wallLeft, false) + 0.25;
      c[kind] += 3;
      eager = -0.5 + style.aggression;
    } else continue;
    const gain = value - stay + eager + (rngInt(rng, 21) - 10) / 100;
    if (gain > bestGain) { bestGain = gain; best = m; }
  }
  return best;
}

/** The move a villager makes. `v.legal` must not be empty. */
export function chooseMove(v: SeatView, style: PlayStyle, rng: HasRng): Move {
  const hu = v.legal.find((m) => m.type === 'hu');
  if (hu) return hu;
  if (v.phase === 'claim') return chooseClaim(v, style, rng);
  const c = countKinds(v.hand), melds = v.table[v.seat].melds, before = shanten(c, melds.length);
  for (const m of v.legal) {
    if (m.type !== 'kong') continue;
    const add = melds.some((d) => d.type === 'pong' && d.kind === m.kind), n = c[m.kind];
    c[m.kind] = 0;
    // `before` counts 14 tiles, so staying level means the four were never needed as runs.
    const after = shanten(c, melds.length + (add ? 0 : 1));
    c[m.kind] = n;
    if (after <= before) return m;
  }
  return chooseDiscard(v, style, rng);
}

/** Runs a claimed tile could complete, shown under the Chow button. */
export const chowKinds = (low: Kind): Kind[] => (canStartRun(low) ? [low, low + 1, low + 2] : []);
