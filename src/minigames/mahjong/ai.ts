/**
 * How a villager plays. Decisions are made from a SeatView only (their own tiles plus what lies
 * open on the table), so nobody peeks, and from the same five sliders that drive src/social:
 *
 *   greed     chases expensive hands           boldness  calls Pong early, keeps pushing into danger
 *   cunning   reads discards, defends          honor     patient, prefers to keep the hand concealed
 *   warmth    a little slower to snatch tiles
 *
 * The idea: a hand is worth (what it would be paid) ^ ambition * (chance of getting there), looked at
 * once per plan (see plans.ts). A plan that cannot reach three faan is worth next to nothing, so
 * nobody races towards a hand they may not declare. Discards add the danger of feeding someone,
 * weighed by how careful the player is and how threatening the table looks.
 */
import { rngInt, type HasRng } from '../../social/rng';
import type { Sliders } from '../../social/types';
import { shanten } from './hand';
import { nextSeat, seenCounts, type Meld, type Move, type Seat, type SeatView } from './engine';
import { bestPlan, handContext, type HandContext } from './plans';
import { COPIES, KINDS, canStartRun, countKinds, isHonor, isSimple, kindOf, suitIndex, type Counts, type Kind } from './tiles';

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

/** How strongly a player leans towards expensive hands: the exponent on the price. */
export const tasteOf = (style: PlayStyle): number => 0.15 + style.ambition * 0.8;

function handValue(c: Counts, melds: readonly Meld[], seen: Counts, style: PlayStyle, ctx: HandContext): number {
  return bestPlan(c, melds, seen, ctx, tasteOf(style)).value;
}

// ---------------------------------------------------------------- reading the others

const meldSuits = (melds: readonly Meld[]): Set<number> => new Set(melds.filter((d) => !isHonor(d.kind)).map((d) => suitIndex(d.kind)));

/** 0..1: how close to winning an opponent looks from the outside. */
export function threatOf(v: SeatView, seat: Seat): number {
  const p = v.table[seat], called = p.melds.filter((d) => d.from !== null).length;
  let t = [0.08, 0.2, 0.45, 0.8, 1][Math.min(4, called)] + Math.max(0, p.thrown.length - 7) * 0.05;
  if (p.melds.length >= 2 && meldSuits(p.melds).size <= 1) t += 0.2;
  return Math.min(1, t);
}

/** 0..1: how likely throwing this kind is to feed that opponent. */
export function dangerTo(v: SeatView, seat: Seat, kind: Kind, seen: Counts): number {
  const p = v.table[seat];
  if (p.thrown.includes(kind)) return 0.06;
  const live = COPIES - seen[kind];
  let d = isHonor(kind) ? [0.12, 0.35, 0.8, 0.9][Math.min(3, live)] : isSimple(kind) ? (kind % 9 >= 2 && kind % 9 <= 6 ? 0.75 : 0.6) : 0.42;
  if (!isHonor(kind) && live === 0) d *= 0.6;
  // Anyone just threw this and nobody wanted it.
  for (let i = 0; i < 4; i++) if (v.table[i].thrown[v.table[i].thrown.length - 1] === kind) d *= 0.35;
  const suits = meldSuits(p.melds);
  if (p.melds.length >= 2 && suits.size === 1 && !isHonor(kind)) d *= suits.has(suitIndex(kind)) ? 1.35 : 0.35;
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
  const c = countKinds(v.hand), seen = seenCounts(v), melds = v.table[v.seat].melds, ctx = handContext(v);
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
    out.push({ kind: k, away, danger: real, value: handValue(c, melds, seen, style, ctx) - danger * afraid * nerve });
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
function afterClaim(c: Counts, melds: readonly Meld[], seen: Counts, style: PlayStyle, ctx: HandContext): number {
  let best = -Infinity;
  for (let k = 0; k < KINDS; k++) {
    if (c[k] === 0) continue;
    c[k]--;
    best = Math.max(best, handValue(c, melds, seen, style, ctx));
    c[k]++;
  }
  return best;
}

function chooseClaim(v: SeatView, style: PlayStyle, rng: HasRng): Move {
  const pass: Move = { type: 'pass' }, { tile, from } = v.offer!, kind = kindOf(tile);
  const c = countKinds(v.hand), seen = seenCounts(v), melds = v.table[v.seat].melds, ctx = handContext(v);
  const stay = handValue(c, melds, seen, style, ctx);
  let best: Move = pass, bestGain = 0;
  for (const m of v.legal) {
    let value: number, eager: number;
    if (m.type === 'pong') {
      c[kind] -= 2;
      value = afterClaim(c, [...melds, fakeMeld('pong', kind, from)], seen, style, ctx);
      c[kind] += 2;
      eager = -0.95 + style.aggression * 1.6 - style.patience * 0.25;
    } else if (m.type === 'chow') {
      for (let i = 0; i < 3; i++) if (m.low + i !== kind) c[m.low + i]--;
      value = afterClaim(c, [...melds, fakeMeld('chow', m.low, from)], seen, style, ctx);
      for (let i = 0; i < 3; i++) if (m.low + i !== kind) c[m.low + i]++;
      eager = -0.85 + style.aggression * 0.9 - style.patience * 0.35;
    } else if (m.type === 'kong') {
      c[kind] -= 3;
      value = handValue(c, [...melds, fakeMeld('kong', kind, from)], seen, style, ctx) + 0.25;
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
  const kongs = v.legal.filter((m) => m.type === 'kong');
  if (kongs.length > 0) {
    const c = countKinds(v.hand), seen = seenCounts(v), melds = v.table[v.seat].melds, ctx = handContext(v), keep = rankDiscards(v, style)[0];
    for (const m of kongs) {
      const n = c[m.kind], pong = melds.find((d) => d.type === 'pong' && d.kind === m.kind);
      c[m.kind] = 0;
      const after = pong ? melds.map((d) => (d === pong ? { ...d, type: 'kong' as const } : d)) : [...melds, fakeMeld('kong', m.kind, null)];
      const value = handValue(c, after, seen, style, ctx), away = shanten(c, after.length);
      c[m.kind] = n;
      // A Kong is a free draw, as long as the four tiles were not doing better work apart.
      if (away <= keep.away && value + 0.35 >= keep.value) return m;
    }
  }
  return chooseDiscard(v, style, rng);
}

/** Runs a claimed tile could complete, shown under the Chow button. */
export const chowKinds = (low: Kind): Kind[] => (canStartRun(low) ? [low, low + 1, low + 2] : []);
