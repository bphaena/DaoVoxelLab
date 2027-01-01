/**
 * Wall trim: carved windows, shop signs, eaves brackets, banners, railings and festival decor.
 *
 * Pure data, no three.js / DOM imports (safe in tests and workers). Like the gear pack, every piece is
 * a small tree of the entity pack's `BoneDef` sculpts (CELL = 1/16 world unit), so it shares that
 * pack's mesher, baked occlusion, glow and material, and hangs beside the swinging doors as one set.
 *
 * ANCHOR. A piece is authored against a wall it stands in front of: x = 0 is the middle of its span,
 * y = 0 the bottom of its span and z = 0 the WALL SURFACE, with +z pointing out of the wall. No cell
 * lies behind z = 0, and every face on z = 0 looks into the wall (so it is culled, never drawn on top
 * of the wall's own face): a mounted piece cannot z-fight with the wall it hangs on.
 */
import { Sculpt, sculptBone, type BoneDef, type Paint, type Tone } from '../entities/schema';
import type { Swatch } from './palette';

export const TRIM_IDS = [
  'window_lacquer_lattice', 'window_timber_shutter', 'window_circular_moon', 'window_iron_barred',
  'sign_inn_gourd', 'sign_forge_anvil', 'sign_apothecary_leaf', 'sign_hall_plaque',
  'eaves_dougong_bracket', 'wall_scroll_banner', 'stone_balustrade_rail',
  'festival_lantern_garland', 'festival_arch_pennants', 'festival_flower_box',
] as const;
export type TrimId = (typeof TRIM_IDS)[number];

export type TrimCategory = 'window' | 'sign' | 'accent' | 'festival';

/** Wall voxels a piece covers, width x height. */
export interface Span {
  w: number;
  h: number;
}

/** What each piece is, before a size and a tint are chosen. */
export interface TrimSpec {
  id: TrimId;
  name: string;
  category: TrimCategory;
  /** The first is the default. Windows come as 2x2 and 3x2. */
  spans: readonly Span[];
  /** Upper limit of how far it stands out from the wall, world units. */
  reach: number;
  /** Upper limit for the brightest cell. Windows stay below the paper screen block by night (2 x 0.35). */
  maxGlow: number;
  bones(swatch: Swatch, span: Span): readonly BoneDef[];
}

/** One piece in one size and one colour scheme, ready to mesh. */
export interface TrimPiece {
  /** 'window_lacquer_lattice:3x2'. */
  key: string;
  id: TrimId;
  name: string;
  category: TrimCategory;
  span: Span;
  reach: number;
  maxGlow: number;
  tint: string;
  /** Set when the silk was dyed in a faction's own colour. */
  accent?: number;
  bones: readonly BoneDef[];
  /** Upper triangle limit for the whole piece. */
  budget: number;
}

/** Every piece fits in this many triangles. */
export const TRIM_BUDGET = 1500;

/** A bone of this pack: pivot at the anchor unless told otherwise. */
export const bone = (id: string, sculpt: BoneDef['sculpt'], extra: Partial<BoneDef> = {}): BoneDef => ({ id, at: [0, 0, 0], sculpt, ...extra });

/** ASCII picture as solid cells: rows run top to bottom, the LAST row sits at `y0`, columns start at `x0`. */
export function relief(s: Sculpt, x0: number, y0: number, z0: number, z1: number, rows: readonly string[], key: Readonly<Record<string, Paint>>): void {
  rows.forEach((row, r) => {
    for (let i = 0; i < row.length; i++) {
      const ch = row[i];
      if (ch === '.' || ch === ' ') continue;
      if (!(ch in key)) throw new Error(`no paint for '${ch}'`);
      s.box(x0 + i, x0 + i, y0 + rows.length - 1 - r, y0 + rows.length - 1 - r, z0, z1, key[ch]);
    }
  });
}

/** Flat paint on the front or back of an area, adding no thickness; null leaves a cell alone. */
export function glaze(s: Sculpt, dir: '+z' | '-z', x0: number, x1: number, y0: number, y1: number, tone: (x: number, y: number) => Tone | null): void {
  const tones: Tone[] = [], key: Record<string, Tone> = {}, rows: string[] = [];
  for (let y = y1; y >= y0; y--) {
    const row: string[] = [];
    for (let x = x0; x <= x1; x++) {
      const t = tone(x, y);
      if (t === null) { row.push('.'); continue; }
      if (!tones.includes(t)) key[String.fromCharCode(96 + tones.push(t))] = t;
      row.push(String.fromCharCode(97 + tones.indexOf(t)));
    }
    rows.push((dir === '-z' ? row.reverse() : row).join(''));
  }
  s.decal(dir, x0 + Math.floor((x1 - x0 + 1) / 2), y0, rows, key);
}

/**
 * One flat tone over every face that lies on the wall. They are never seen on a solid wall, and one
 * tone lets them merge into a handful of quads, which leaves the triangles for the front.
 */
export function backing(s: Sculpt, tone: Tone): void {
  const { min, max } = s.bounds();
  glaze(s, '-z', min[0], max[0], min[1], max[1], (x, y) => (s.has(x, y, 0) ? tone : null));
}

/** A rectangular ring of cells, `t` wide, inside the given outer edges. */
export function ring(s: Sculpt, x0: number, x1: number, y0: number, y1: number, t: number, z0: number, z1: number, paint: Paint): void {
  s.box(x0, x1, y0, y0 + t - 1, z0, z1, paint).box(x0, x1, y1 - t + 1, y1, z0, z1, paint);
  s.box(x0, x0 + t - 1, y0 + t, y1 - t, z0, z1, paint).box(x1 - t + 1, x1, y0 + t, y1 - t, z0, z1, paint);
}

/** Total emissive level of a piece's cells, and its brightest one. */
export function glowOf(bones: readonly BoneDef[]): { sum: number; max: number } {
  let sum = 0, max = 0;
  for (const b of bones) sculptBone(b)?.forEach((_x, _y, _z, c) => { sum += c.glow; max = Math.max(max, c.glow); });
  return { sum, max };
}
