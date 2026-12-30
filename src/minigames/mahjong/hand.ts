/**
 * Hand mathematics: is this complete, how can it be read, what is it waiting for, how far away is it.
 *
 * `counts` is always the concealed part of a hand; `melds` is how many sets are already on the
 * table, so 3 * melds + concealed tiles is 13 (waiting) or 14 (complete).
 */
import { COPIES, KINDS, canStartRun, isOrphan, type Counts, type Kind } from './tiles';

export interface HandSet {
  type: 'chow' | 'pong' | 'kong';
  /** Lowest kind of a chow, the kind of a pong or kong. */
  kind: Kind;
}

/** One way to read a complete hand: four sets and a pair. For Thirteen Orphans `sets` is empty and `pair` is the doubled tile. */
export interface Reading {
  sets: HandSet[];
  pair: Kind;
  orphans: boolean;
}

const SETS = 4;
const total = (counts: Counts): number => counts.reduce((a, b) => a + b, 0);

/** Every way to cut the counts into `need` sets and nothing left over. */
function cutSets(c: Counts, from: Kind, need: number, sets: HandSet[], out: HandSet[][]): void {
  let k = from;
  while (k < KINDS && c[k] === 0) k++;
  if (k === KINDS) {
    if (need === 0) out.push(sets.slice());
    return;
  }
  if (need === 0) return;
  // The lowest tile left must be used now: in a pong, or at the bottom of a run.
  const last = sets[sets.length - 1];
  if (c[k] >= 3 && !(last && last.type === 'chow' && last.kind === k)) {
    c[k] -= 3;
    sets.push({ type: 'pong', kind: k });
    cutSets(c, k, need - 1, sets, out);
    sets.pop();
    c[k] += 3;
  }
  if (canStartRun(k) && c[k + 1] > 0 && c[k + 2] > 0) {
    c[k]--; c[k + 1]--; c[k + 2]--;
    sets.push({ type: 'chow', kind: k });
    cutSets(c, k, need - 1, sets, out);
    sets.pop();
    c[k]++; c[k + 1]++; c[k + 2]++;
  }
}

/** One of each 1, 9, wind and dragon, and a second copy of any of them. The only win that is not four sets and a pair. */
export function isThirteenOrphans(counts: Counts, melds: number): boolean {
  return melds === 0 && total(counts) === 14 && counts.every((n, k) => (isOrphan(k) ? n >= 1 : n === 0));
}

/** All readings of a complete hand; empty when it is not complete. Whether it may win is a matter of faan. */
export function readings(counts: Counts, melds: number): Reading[] {
  const need = SETS - melds;
  if (need < 0 || total(counts) !== need * 3 + 2) return [];
  const out: Reading[] = [];
  const c = counts.slice();
  for (let k = 0; k < KINDS; k++) {
    if (c[k] < 2) continue;
    c[k] -= 2;
    const cuts: HandSet[][] = [];
    cutSets(c, 0, need, [], cuts);
    for (const sets of cuts) out.push({ sets, pair: k, orphans: false });
    c[k] += 2;
  }
  if (isThirteenOrphans(counts, melds)) out.push({ sets: [], pair: counts.indexOf(2), orphans: true });
  return out;
}

/** Is the shape complete? This says nothing about the three-faan minimum. */
export function isComplete(counts: Counts, melds: number): boolean {
  return shanten(counts, melds) === -1;
}

/**
 * Kinds that complete a waiting hand. `held` counts every copy the player already owns including
 * their melds, so a wait on a fifth copy that does not exist is not a wait.
 */
export function waits(counts: Counts, melds: number, held: Counts = counts): Kind[] {
  const out: Kind[] = [];
  if (shanten(counts, melds) !== 0) return out;
  const c = counts.slice();
  for (let k = 0; k < KINDS; k++) {
    if (held[k] >= COPIES) continue;
    c[k]++;
    if (isComplete(c, melds)) out.push(k);
    c[k]--;
  }
  return out;
}

// ---------------------------------------------------------------- distance to a win

/** best[head][sets] = most part-sets (pairs, neighbours, gaps) alongside that many sets, -1 = impossible. */
export type SuitTable = readonly (readonly number[])[];
/** 'runs' leaves triplets out: what a hand of four chows can use. */
export type SetMode = 'any' | 'runs';
const memo = new Map<number, SuitTable>();

/** Sets and part-sets in one suit (`size` 9) or among the honors (`size` 7, which cannot form runs). */
export function suitTable(counts: Counts, from: Kind, size: 7 | 9, mode: SetMode = 'any'): SuitTable {
  let key = 0;
  for (let i = 0; i < size; i++) key = key * 5 + counts[from + i];
  key = key * 4 + (size === 9 ? 0 : 1) + (mode === 'any' ? 0 : 2);
  const known = memo.get(key);
  if (known) return known;
  const c = counts.slice(from, from + size);
  const best = [new Array<number>(SETS + 1).fill(-1), new Array<number>(SETS + 1).fill(-1)];
  const walk = (i: number, sets: number, parts: number, head: number): void => {
    while (i < size && c[i] === 0) i++;
    if (i === size) {
      if (parts > best[head][sets]) best[head][sets] = parts;
      return;
    }
    if (c[i] >= 3 && sets < SETS && mode === 'any') { c[i] -= 3; walk(i, sets + 1, parts, head); c[i] += 3; }
    if (c[i] >= 2) {
      c[i] -= 2;
      if (head === 0) walk(i, sets, parts, 1);
      if (mode === 'any') walk(i, sets, parts + 1, head);
      c[i] += 2;
    }
    if (size === 9) {
      if (i + 2 < 9 && c[i + 1] > 0 && c[i + 2] > 0 && sets < SETS) { c[i]--; c[i + 1]--; c[i + 2]--; walk(i, sets + 1, parts, head); c[i]++; c[i + 1]++; c[i + 2]++; }
      if (i + 1 < 9 && c[i + 1] > 0) { c[i]--; c[i + 1]--; walk(i, sets, parts + 1, head); c[i]++; c[i + 1]++; }
      if (i + 2 < 9 && c[i + 2] > 0) { c[i]--; c[i + 2]--; walk(i, sets, parts + 1, head); c[i]++; c[i + 2]++; }
    }
    c[i]--;
    walk(i, sets, parts, head);
    c[i]++;
  };
  walk(0, 0, 0, 0);
  if (memo.size > 60000) memo.clear();
  memo.set(key, best);
  return best;
}

export function join(a: SuitTable, b: SuitTable): SuitTable {
  const out = [new Array<number>(SETS + 1).fill(-1), new Array<number>(SETS + 1).fill(-1)];
  for (let h = 0; h < 2; h++) for (let ha = 0; ha <= h; ha++) for (let sa = 0; sa <= SETS; sa++) {
    if (a[ha][sa] < 0) continue;
    for (let sb = 0; sa + sb <= SETS; sb++) {
      const pb = b[h - ha][sb];
      if (pb >= 0) out[h][sa + sb] = Math.max(out[h][sa + sb], a[ha][sa] + pb);
    }
  }
  return out;
}

/** Tiles still to swap before four sets and a pair are one tile away. 0 = waiting, -1 = complete. */
export function shantenSets(counts: Counts, melds: number): number {
  return tableShanten(join(join(suitTable(counts, 0, 9), suitTable(counts, 9, 9)), join(suitTable(counts, 18, 9), suitTable(counts, 27, 7))), melds);
}

/** The same, from tables already joined. */
export function tableShanten(t: SuitTable, melds: number): number {
  let best = 8;
  for (let head = 0; head < 2; head++) for (let s = 0; s <= SETS - melds; s++) {
    if (t[head][s] < 0) continue;
    const done = melds + s;
    best = Math.min(best, 8 - 2 * done - Math.min(t[head][s], SETS - done) - head);
  }
  return best;
}

/** Distance to Thirteen Orphans. */
export function shantenOrphans(counts: Counts, melds: number): number {
  if (melds > 0) return 99;
  let kinds = 0, pair = 0;
  for (let k = 0; k < KINDS; k++) if (counts[k] > 0 && isOrphan(k)) {
    kinds++;
    if (counts[k] > 1) pair = 1;
  }
  return 13 - kinds - pair;
}

/** Distance to the nearest complete shape, whatever it would score. */
export function shanten(counts: Counts, melds: number): number {
  return Math.min(shantenSets(counts, melds), shantenOrphans(counts, melds));
}

/** Kinds that bring a 13-tile hand one step closer. */
export function usefulKinds(counts: Counts, melds: number): Kind[] {
  const now = shanten(counts, melds), out: Kind[] = [], c = counts.slice();
  for (let k = 0; k < KINDS; k++) {
    if (c[k] >= COPIES) continue;
    c[k]++;
    if (shanten(c, melds) < now) out.push(k);
    c[k]--;
  }
  return out;
}
