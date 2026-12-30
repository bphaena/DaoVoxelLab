/** Seeded integer RNG (mulberry32). The state lives inside SocialState so saves replay exactly. */

export interface HasRng {
  rng: number;
}

export function rngNext(s: HasRng): number {
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  let t = s.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (t ^ (t >>> 14)) >>> 0;
}

/** 0..n-1 */
export function rngInt(s: HasRng, n: number): number {
  return n <= 1 ? 0 : rngNext(s) % n;
}

/** lo..hi inclusive */
export function rngRange(s: HasRng, lo: number, hi: number): number {
  return lo + rngInt(s, hi - lo + 1);
}

export function rngPick<T>(s: HasRng, arr: readonly T[]): T {
  return arr[rngInt(s, arr.length)];
}

export function rngShuffle<T>(s: HasRng, arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = rngInt(s, i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/** Stateless integer hash: stable "chemistry" and line picks that do not consume the RNG. */
export function hash32(...xs: number[]): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < xs.length; i++) {
    h ^= xs[i] | 0;
    h = Math.imul(h, 0x01000193);
    h ^= h >>> 13;
    h = Math.imul(h, 0x5bd1e995);
    h ^= h >>> 15;
  }
  return h >>> 0;
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Integer division that rounds toward zero (keeps every stat an integer). */
export function div(a: number, b: number): number {
  return Math.trunc(a / b);
}
