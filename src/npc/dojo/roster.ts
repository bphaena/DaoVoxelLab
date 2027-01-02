/**
 * Who is at the Cloud-Crane Mountain Dojo and where each stands, as data.
 *
 * Four outer disciples and two seniors, one weapon class each, so the yard teaches the player to
 * read classes. The outer four sit the alcove mats in the hall and take turns drilling at the two
 * outer dummies (the centre dummy is the player's); one senior keeps the gate and gives the entry
 * bout, the other stands at the ring's edge. Master Shen sits the dais.
 *
 * Pure: no three.js, no DOM, no clock. `tests/dojoPeople.test.ts` reads it.
 */
import type { SparKind } from '../../sim/world';
import { SCHOOLS } from '../../sim/world';
import type { FacedCell, MountainDojoLandmark } from '../../types';
import type { DojoVenue } from './lines';

/** The school that sits at the Mountain Dojo (found by its seat, never by name). */
export const SEAT = 'mountain_dojo';
export const schoolAt = (seat: string): string | null => Object.keys(SCHOOLS).find((id) => SCHOOLS[id].seat === seat) ?? null;

/** What a bout against each kind is fought over (see `BoutRules`). */
export const BOUTS = {
  outer: { touches: 3, strain: 90, thrust: 4, heavy: 6, bolt: 3 },
  senior: { touches: 3, strain: 150, thrust: 5, heavy: 8, bolt: 4 },
  master: { touches: 4, strain: 220, thrust: 6, heavy: 9, bolt: 5 },
  /** The entry bout: first to one touch. */
  entry: { touches: 1, strain: 1, thrust: 5, heavy: 8, bolt: 4 },
} as const;

/**
 * Who reads how his arts are answered, and how soon (plan §7.7): the Master after the same
 * technique met the same art twice in its last three showings, the two seniors of the school
 * after three in four. The outer disciples and the town branch's senior never feint.
 */
export const READS = {
  master: { need: 2, of: 3 },
  senior: { need: 3, of: 4 },
} as const;

export type DiscipleDuty = 'mat' | 'gate' | 'ring';

export interface DiscipleDef {
  /** The source id the school's standing is keyed by (once a day each). */
  id: string;
  /** Avatar id and brain seed. */
  seed: number;
  name: string;
  kind: Exclude<SparKind, 'master'>;
  /** The gear pack's weapon, worn as a look. */
  weapon: string;
  duty: DiscipleDuty;
  /** For a mat disciple: the mat (`discipleSpots[mat]`) and the outer dummy they drill at (`dummySpots[dummy]`). */
  mat?: 0 | 1 | 2 | 3;
  dummy?: 0 | 2;
  /** The hours (sim clock, [from, to)) they are out drilling. */
  drill?: readonly [number, number];
}

export const DISCIPLES: readonly DiscipleDef[] = [
  { id: 'lin', seed: 211, name: 'Disciple Lin', kind: 'outer', weapon: 'staff:wood_bronze', duty: 'mat', mat: 0, dummy: 0, drill: [6, 12] },
  { id: 'bao', seed: 212, name: 'Disciple Bao', kind: 'outer', weapon: 'jian:wood_bronze', duty: 'mat', mat: 1, dummy: 0, drill: [12, 18] },
  { id: 'yue', seed: 213, name: 'Disciple Yue', kind: 'outer', weapon: 'spear:wood_bronze', duty: 'mat', mat: 2, dummy: 2, drill: [6, 12] },
  { id: 'tan', seed: 214, name: 'Disciple Tan', kind: 'outer', weapon: 'twin_daggers:wood_bronze', duty: 'mat', mat: 3, dummy: 2, drill: [12, 18] },
  { id: 'ru', seed: 215, name: 'Senior Disciple Ru', kind: 'senior', weapon: 'dao:iron', duty: 'gate' },
  { id: 'kang', seed: 216, name: 'Senior Disciple Kang', kind: 'senior', weapon: 'greatsword:iron', duty: 'ring' },
];

/** The senior who keeps the town branch in Emerald Hollow. */
export const TOWN_SENIOR = { id: 'mei', seed: 217, name: 'Senior Disciple Mei', weapon: 'jian:iron' } as const;

export interface Post {
  cell: FacedCell;
  idle: 'stand' | 'sit' | 'drill';
  /** Where a line spoken at this post is said. */
  venue: DojoVenue;
}

/** Where a disciple is at `hour` (0..23). */
export function postOf(def: DiscipleDef, lm: MountainDojoLandmark, hour: number): Post {
  const a = lm.anchors;
  if (def.duty === 'gate') return { cell: { ...a.gateEntry, facing: 'S' }, idle: 'stand', venue: 'dojo_gate' };
  if (def.duty === 'ring') {
    // The east edge of the ring, level with its middle, looking in.
    const c = a.sparringCenter;
    return { cell: { x: lm.ring.max.x - 1, y: c.y, z: c.z + 3, facing: 'W' }, idle: 'stand', venue: 'dojo_court' };
  }
  const out = def.drill && hour >= def.drill[0] && hour < def.drill[1];
  if (out) return { cell: a.dummySpots[def.dummy ?? 0], idle: 'drill', venue: 'dojo_court' };
  return { cell: a.discipleSpots[def.mat ?? 0], idle: 'sit', venue: 'dojo_hall' };
}

/** Is a point on the ring's floor (the Yin-Yang court)? */
export function inRing(lm: MountainDojoLandmark, x: number, z: number, pad = 0): boolean {
  const r = lm.ring;
  return x >= r.min.x - pad && x < r.max.x + 1 + pad && z >= r.min.z - pad && z < r.max.z + 1 + pad;
}

/** The name the HUD shows for where the player stands: the dojo inside its compound, else null (the town's). */
export function placeAt(x: number, z: number, dojo: { name: string; rect: { x0: number; z0: number; x1: number; z1: number } } | null | undefined): string | null {
  if (!dojo) return null;
  const r = dojo.rect;
  return x >= r.x0 && x < r.x1 + 1 && z >= r.z0 && z < r.z1 + 1 ? dojo.name : null;
}
