/** Seeded RNG (mulberry32). The state lives inside VillageState, so runs replay exactly. */

export interface RngHolder {
  rng: number;
}

/** Next float in [0, 1). Advances `holder.rng`. */
export function rngNext(holder: RngHolder): number {
  let t = (holder.rng = (holder.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Integer in [0, n). */
export function rngInt(holder: RngHolder, n: number): number {
  return Math.floor(rngNext(holder) * n);
}

/** Independent stream derived from a seed and a name (does not touch the main stream). */
export function rngFork(seed: number, name: string): RngHolder {
  let h = seed | 0;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  return { rng: h | 0 };
}

/** Stable 64-bit-ish hash of a string, as 16 hex characters (two FNV-1a passes). */
export function hashString(s: string): string {
  let a = 0x811c9dc5 | 0, b = 0x01000193 | 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 16777619);
    b = Math.imul(b ^ (c + i), 0x5bd1e995);
    b ^= b >>> 13;
  }
  const hex = (n: number) => (n >>> 0).toString(16).padStart(8, '0');
  return hex(a) + hex(b);
}
