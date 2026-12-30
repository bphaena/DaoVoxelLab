/**
 * What a hand could become. With three faan needed to win, the nearest complete shape is often
 * worthless, so every hand is looked at once per plan: any shape around chosen honor triplets, four
 * Chows, one suit with or without honors, all triplets, Thirteen Orphans. Each plan has a distance
 * and a faan estimate; the villagers and the hints share the result.
 */
import { MIN_FAAN, bonusLines, faanRule, priceOf, scoreWaits, valuedHonors, type FaanId } from './faan';
import { join, shanten, shantenOrphans, suitTable, tableShanten, waits, type SetMode, type SuitTable } from './hand';
import type { Meld, SeatView } from './engine';
import { COPIES, EAST, KINDS, RED, isDragon, isHonor, isOrphan, isTerminal, isWind, kindOf, suitIndex, type Counts, type Kind, type Wind } from './tiles';

export interface HandContext {
  seatWind: Wind;
  roundWind: Wind;
  bonus: Kind[];
  wallLeft: number;
}

export const handContext = (v: SeatView): HandContext => ({ seatWind: v.table[v.seat].wind, roundWind: v.roundWind, bonus: v.table[v.seat].bonus.map(kindOf), wallLeft: v.wallLeft });

export interface Plan {
  shape: 'any' | 'runs' | 'triplets' | 'orphans';
  /** Suits the hand may use: one index, or null for all. */
  suit: number | null;
  honors: boolean;
  /** Honor triplets it is built around, not counting those already on the table. */
  build: Kind[];
  /** The pair it needs, for Small Dragons and Small Winds. */
  pair: Kind | null;
  /** Tiles away from ready along this plan. */
  away: number;
  /** Faan if someone throws the last tile, and if the player draws it. */
  onDiscard: number;
  onDraw: number;
  /** The items it counts on, best first, without those that depend on the last tile. */
  ids: FaanId[];
}

export interface PlanChoice {
  value: number;
  plan: Plan;
}

const EMPTY: SuitTable = [[0, -1, -1, -1, -1], [-1, -1, -1, -1, -1]];

/** Distance along a plan. */
function awayOn(p: Pick<Plan, 'shape' | 'suit' | 'honors' | 'build' | 'pair'>, c: Counts, melds: number, seen: Counts): number {
  if (p.shape === 'orphans') return shantenOrphans(c, melds);
  if (p.shape === 'triplets') {
    let sets = melds, pairs = 0;
    for (let k = 0; k < KINDS; k++) {
      if (c[k] === 0 || (isHonor(k) ? !p.honors : p.suit !== null && suitIndex(k) !== p.suit)) continue;
      if (c[k] >= 3) sets++;
      // A pair whose other two copies are gone can only ever be the pair.
      else if (c[k] === 2) pairs += seen[k] >= COPIES ? 0.4 : 1;
    }
    return 8 - 2 * sets - Math.min(pairs, 5 - sets);
  }
  const mode: SetMode = p.shape === 'runs' ? 'runs' : 'any';
  let table = EMPTY, short = 0;
  for (let s = 0; s < 3; s++) if (p.suit === null || p.suit === s) table = join(table, suitTable(c, s * 9, 9, mode));
  if (p.honors) {
    const rest = c.slice();
    for (const k of p.build) { short += Math.max(0, 3 - c[k]); rest[k] = 0; }
    if (p.pair !== null) { short += Math.max(0, 2 - c[p.pair]); rest[p.pair] = 0; }
    table = join(table, suitTable(rest, EAST, 7, mode));
  }
  const done = melds + p.build.length;
  return p.pair === null ? short + tableShanten(table, done) : short - 1 + tableShanten([table[0], EMPTY[1]], done);
}

/** About a third of finished hands are won off the wall, the rest off a discard. */
const OFF_WALL = 0.34;
/** What reaching a plan's last tile is good for: the chance that it may be declared at all, and the price if so (1 = a three-faan discard win). */
function worth(onDiscard: number, onDraw: number): { chance: number; price: number } {
  // Under three faan either way, only a lucky last tile or replacement could still save it.
  if (onDraw < MIN_FAAN) return { chance: 0.01, price: 1 };
  const own = priceOf(onDraw, true).total / 4;
  return onDiscard < MIN_FAAN ? { chance: OFF_WALL, price: own } : { chance: 1, price: (1 - OFF_WALL) * (priceOf(onDiscard, false).total / 4) + OFF_WALL * own };
}

/** Every subset of up to three, smallest first. */
function subsets(kinds: readonly Kind[]): Kind[][] {
  const out: Kind[][] = [[]];
  for (const k of kinds) for (const s of out.slice()) if (s.length < 3) out.push([...s, k]);
  return out;
}

/** The plans open to a resting (13-tile) hand, with their distance and faan. */
export function plansFor(c: Counts, melds: readonly Meld[], seen: Counts, ctx: HandContext): Plan[] {
  const n = melds.length, chows = melds.filter((d) => d.type === 'chow').length, closed = melds.every((d) => d.from === null);
  const suits = [...new Set(melds.filter((d) => !isHonor(d.kind)).map((d) => suitIndex(d.kind)))];
  const open = melds.filter((d) => isHonor(d.kind)).map((d) => d.kind), valued = valuedHonors(ctx.seatWind, ctx.roundWind);
  const side: FaanId[] = bonusLines(ctx.bonus, ctx.seatWind);
  if (closed) side.push('concealed');
  const out: Plan[] = [];

  const add = (shape: Plan['shape'], suit: number | null, honors: boolean, build: Kind[], pair: Kind | null, ids: FaanId[], cap = false): void => {
    if (build.length + n > 4) return;
    const all = cap ? ids : [...ids, ...side], faan = all.reduce((a, id) => a + faanRule(id).faan, 0);
    out.push({ shape, suit, honors, build, pair, away: awayOn({ shape, suit, honors, build, pair }, c, n, seen), onDiscard: faan, onDraw: cap ? faan : faan + 1, ids: all });
  };
  /** Faan items for a set of honor triplets and maybe an honor pair. */
  const honorIds = (kinds: readonly Kind[], pair: Kind | null): FaanId[] => {
    const ids: FaanId[] = [], dragons = kinds.filter(isDragon).length, winds = kinds.filter(isWind).length;
    if (dragons === 3) ids.push('great_dragons');
    else {
      if (dragons === 2 && pair !== null && isDragon(pair)) ids.push('small_dragons');
      for (let i = 0; i < dragons; i++) ids.push('dragon_triplet');
    }
    if (winds === 3 && pair !== null && isWind(pair)) ids.push('small_winds');
    else {
      if (kinds.includes(EAST + ctx.seatWind)) ids.push('seat_wind');
      if (kinds.includes(EAST + ctx.roundWind)) ids.push('round_wind');
    }
    return ids;
  };

  // Honor triplets worth building: a pair or better in hand, and enough copies left to finish it.
  const winds = [0, 1, 2, 3].filter((w) => c[EAST + w] >= 2 || open.includes(EAST + w)).length;
  const honorTiles = c.slice(EAST).reduce((a, b) => a + b, 0);
  const buildable: Kind[] = [];
  for (let k = EAST; k < KINDS; k++) if (c[k] >= 2 && (c[k] >= 3 || seen[k] < COPIES) && (valued.has(k) || winds >= 3)) buildable.push(k);

  for (const build of subsets(buildable)) {
    const kinds = [...open, ...build];
    const pairs: (Kind | null)[] = [null];
    if (kinds.filter(isDragon).length === 2) for (let k = RED; k < KINDS; k++) if (!kinds.includes(k) && c[k] > 0) pairs.push(k);
    if (kinds.filter(isWind).length === 3) for (let k = EAST; k < RED; k++) if (!kinds.includes(k) && c[k] > 0) pairs.push(k);
    for (const pair of pairs) {
      const ids = honorIds(kinds, pair);
      add('any', null, true, build, pair, ids);
      for (let s = 0; s < 3; s++) if (suits.every((x) => x === s) && honorTiles + open.length > 0) add('any', s, true, build, pair, ['mixed_one_suit', ...ids]);
    }
  }
  if (chows === n) add('runs', null, true, [], null, ['common']);
  if (open.length === 0) for (let s = 0; s < 3; s++) if (suits.every((x) => x === s)) {
    add('any', s, false, [], null, ['all_one_suit']);
    if (chows === n) add('runs', s, false, [], null, ['all_one_suit', 'common']);
  }
  if (chows === 0) {
    const made = (honors: boolean): FaanId[] => (honors ? honorIds([...open, ...buildable.filter((k) => c[k] >= 3)], null) : []);
    add('triplets', null, true, [], null, ['all_triplets', ...made(true)]);
    for (let s = 0; s < 3; s++) if (suits.every((x) => x === s)) {
      if (honorTiles + open.length > 0) add('triplets', s, true, [], null, ['mixed_one_suit', 'all_triplets', ...made(true)]);
      if (open.length === 0) add('triplets', s, false, [], null, ['all_one_suit', 'all_triplets']);
    }
    // Four hidden triplets pay the cap, but only for a hand that is nearly there on its own.
    if (closed && c.filter((x) => x >= 3).length + n >= 3) for (const p of out) if (p.shape === 'triplets') p.onDraw = 10;
    if (melds.every((d) => isOrphan(d.kind)) && c.every((x, k) => x < 2 || isOrphan(k)) && c.some((x, k) => x > 1 && isTerminal(k))) {
      const p = out.find((x) => x.shape === 'triplets')!;
      p.ids = [...p.ids, 'mixed_orphans'];
      p.onDiscard++;
      p.onDraw = Math.max(p.onDraw, p.onDiscard + 1);
    }
  }
  if (n === 0) add('orphans', null, true, [], null, ['thirteen_orphans'], true);
  return out;
}

/**
 * Not every step is equally long: a one-suit hand can use only a quarter of the wall, and Thirteen
 * Orphans needs one exact tile after another with nothing to claim.
 */
const stride = (p: Plan): number => (p.shape === 'orphans' ? 1.7 : (p.suit === null ? 1 : p.honors ? 1.1 : 1.3) + (p.shape === 'triplets' ? 0.05 : 0));
/** How much a wide-open hand is worth, and what each step of distance costs on top of the plan's own price. */
const OUTS_WEIGHT = 0.45, DISTANCE_COST = 0.15;

/** Log-value of a resting (13-tile) hand: the most promising plan, and how good it is. `taste` is the exponent on the price. */
export function bestPlan(c: Counts, melds: readonly Meld[], seen: Counts, ctx: HandContext, taste: number): PlanChoice {
  // Each missing tile costs more as the wall runs down.
  const step = Math.log(0.18 + 0.2 * Math.min(1, ctx.wallLeft / 70)), n = melds.length;
  const plans = plansFor(c, melds, seen, ctx);
  let best: PlanChoice | null = null;
  for (const plan of plans) {
    // A plan that is ready is judged below by its real waits.
    if (plan.away <= 0) continue;
    const { chance, price } = worth(plan.onDiscard, plan.onDraw), value = Math.log(chance) + taste * Math.log(price) + (step - DISTANCE_COST) * plan.away * stride(plan);
    if (!best || value > best.value) best = { value, plan };
  }
  if (best) {
    let outs = 0;
    for (let k = 0; k < KINDS; k++) {
      if (seen[k] >= COPIES || c[k] >= COPIES) continue;
      c[k]++;
      if (awayOn(best.plan, c, n, seen) < best.plan.away) outs += COPIES - seen[k];
      c[k]--;
    }
    // Hands further away always have more useful tiles, so that alone must never pay for a step back.
    best.value += Math.log(1 + outs * 0.05) * OUTS_WEIGHT;
  }
  if (shanten(c, n) === 0) {
    const held = c.slice();
    for (const d of melds) for (const t of d.tiles) held[kindOf(t)]++;
    const sets = melds.map((d) => ({ type: d.type, kind: d.kind, concealed: d.from === null }));
    let outs = 0, sum = 0, onDiscard = 0, onDraw = 0;
    for (const w of scoreWaits(c, sets, waits(c, n, held), ctx, seen)) {
      if (w.onDraw < MIN_FAAN) continue;
      const { chance, price } = worth(w.onDiscard, w.onDraw);
      outs += w.left * chance;
      sum += w.left * chance * price;
      onDiscard = Math.max(onDiscard, w.onDiscard);
      onDraw = Math.max(onDraw, w.onDraw);
    }
    if (outs > 0) {
      const value = taste * Math.log(sum / outs) + Math.log(1 + outs * 0.3);
      if (!best || value > best.value) best = { value, plan: { shape: 'any', suit: null, honors: true, build: [], pair: null, away: 0, onDiscard, onDraw, ids: [] } };
    }
  }
  // Ready in shape, with nothing left that would make it worth declaring.
  return best ?? { value: Math.log(worth(0, 0).chance), plan: plans[0] };
}
