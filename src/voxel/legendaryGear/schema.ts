/**
 * Six boss weapons, one for every melee class: the data model and the sculpting shorthand.
 *
 * Pure data, no three.js / DOM imports. Every weapon is an ordinary `GearDef` of the gear pack, so
 * `GearRig`, `wieldGear`, `heldGroup` and `gearWearable` take it as is. Space is the gear pack's: the
 * fist's centre is the origin, the business end points along +Y, the cutting edge faces -Z.
 */
import type { Sculpt, SocketDef, Tone } from '../entities/schema';
import type { GearDef, WeaponClass } from '../gear/schema';

export const LEGENDARY_WEAPON_IDS = [
  'cloud_splitter_staff', 'blood_moon_jian', 'sky_piercing_halberd', 'nine_tails_daggers', 'mountain_cleaver', 'phoenix_ring_dao',
] as const;
export type LegendaryWeaponId = (typeof LEGENDARY_WEAPON_IDS)[number];

export interface LegendaryWeaponDef extends GearDef {
  id: LegendaryWeaponId;
  kind: 'legendary';
  /** Whose moves, reach and grip it takes. */
  weaponClass: WeaponClass;
  /** Upper limit on the summed emissive level of all its cells. */
  glowBudget: number;
}

export const socket = (id: string, y: number, z = 0, bone?: string): SocketDef => ({ id, bone, at: [0, y, z] });

/** A colour and how many cells it stands out on each side of the flat's middle plane (0 = one cell thick). */
export type Ink = readonly [tone: Tone, half: number];
export type Inks = Readonly<Record<string, Ink>>;

/**
 * Draw a flat shape as seen from its side. Rows run top to bottom, the last one at height `y0`; columns
 * run from the cutting edge to the back, the first one at `z0`. '.' is empty.
 */
export function profile(s: Sculpt, rows: readonly string[], y0: number, z0: number, inks: Inks): Sculpt {
  rows.forEach((row, r) => {
    for (let i = 0; i < row.length; i++) {
      if (row[i] === '.') continue;
      const ink = inks[row[i]];
      if (!ink) throw new Error(`no ink for '${row[i]}'`);
      s.box(-ink[1], ink[1], y0 + rows.length - 1 - r, y0 + rows.length - 1 - r, z0 + i, z0 + i, ink[0]);
    }
  });
  return s;
}

/** A 3 x 3 pole with its corners off. */
export const pole = (s: Sculpt, y0: number, y1: number, tone: (y: number, side: number) => Tone): Sculpt => {
  for (let y = y0; y <= y1; y++) {
    s.set(0, y, 0, tone(y, 0));
    // Sides are numbered around the pole, so a tone can wind up it. Left and right match.
    for (const [x, z, side] of [[0, -1, 0], [1, 0, 1], [0, 1, 2], [-1, 0, 1]]) s.set(x, y, z, tone(y, side));
  }
  return s;
};

/** Positive remainder. */
export const mod = (n: number, m: number): number => ((n % m) + m) % m;
