/**
 * The beast packs on the trail to the mountain dojo. The realm keeps only the day each was last
 * cleared; the game puts a due pack on the ground when the player comes near. Packs carry no
 * coin and no goods, stop no cart and nothing waits on one, so there is nothing to resolve
 * while the player is away.
 */
import { addStanding } from './schools';
import type { SchoolsState } from './schools';

export type PackFoe = 'wolf' | 'boar';

export interface TrailPackDef {
  id: string;
  name: string;
  /** Where on the trail: a share of the way up from its foot, or a count of steps short of its top. */
  at: { k: 'along'; f: number } | { k: 'short'; steps: number };
  foes: readonly PackFoe[];
}

export const TRAIL_PACKS: readonly TrailPackDef[] = [
  { id: 'lower_wood', name: 'Lower wood', at: { k: 'along', f: 1 / 3 }, foes: ['wolf', 'wolf', 'wolf'] },
  { id: 'middle_bend', name: 'The middle bend', at: { k: 'along', f: 1 / 2 }, foes: ['boar'] },
  { id: 'below_gate', name: 'Below the gate', at: { k: 'short', steps: 20 }, foes: ['wolf', 'wolf', 'boar'] },
];

export const TRAIL_RULES = {
  /** Days from a clear until the pack is back. */
  respawnDays: 3,
  /** The player must be this close (voxels) for a due pack to appear. */
  range: 60,
  /** The school whose trail it is, and what a clear is worth to one of its disciples. */
  school: 'cloud_crane',
  standing: 2,
} as const;

export interface PackState {
  /** The sim day it was last cleared; -1 = never. */
  clearedDay: number;
}

export function freshPacks(): PackState[] {
  return TRAIL_PACKS.map(() => ({ clearedDay: -1 }));
}

/** Which step of a trail of `steps` cells a pack stands on. */
export function packStep(def: TrailPackDef, steps: number): number {
  if (steps <= 0) return 0;
  const i = def.at.k === 'along' ? Math.round((steps - 1) * def.at.f) : steps - 1 - def.at.steps;
  return Math.min(steps - 1, Math.max(0, i));
}

/** Is pack `i` on the trail today? */
export function packDue(packs: readonly PackState[], i: number, day: number): boolean {
  const p = packs[i];
  if (!p) return false;
  return p.clearedDay < 0 || day - p.clearedDay >= TRAIL_RULES.respawnDays;
}

export interface PackClear {
  /** False when the pack was not due (nothing is recorded twice). */
  cleared: boolean;
  /** Standing paid: only a disciple of the trail's school is paid, and nothing is kept for later. */
  standing: number;
}

/** The last member of pack `i` fell. */
export function packCleared(packs: PackState[], schools: SchoolsState, i: number, day: number): PackClear {
  if (!packDue(packs, i, day)) return { cleared: false, standing: 0 };
  packs[i].clearedDay = day;
  return { cleared: true, standing: addStanding(schools, TRAIL_RULES.school, `pack:${TRAIL_PACKS[i].id}`, TRAIL_RULES.standing, day) };
}

/** A file's pack records, made safe: one per pack in the table. */
export function cleanPacks(raw: unknown): PackState[] {
  const out = freshPacks();
  if (!Array.isArray(raw)) return out;
  for (let i = 0; i < out.length; i++) {
    const d = (raw[i] as PackState | undefined)?.clearedDay;
    if (typeof d === 'number' && Number.isFinite(d)) out[i].clearedDay = Math.max(-1, Math.floor(d));
  }
  return out;
}
