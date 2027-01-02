/**
 * The manor's ground plan: extents, levels and the drawing helpers its three layers share.
 * Pure data and logic (no three.js, no DOM). Local space is the prefab one: +X east, +Z south.
 *
 *        z 0   +-----------------------------+
 *              |   main hall (reception)     |   master suite over it, its balcony facing south
 *        z 21  |------+---------------+------|
 *              | west |   courtyard   | east |   kitchen + pantry   |   stewards + armory
 *        z 40  |------+---[ gate ]----+------|
 *        z 48  +---------- steps ------------+
 */
import { BlockId as B } from '../blocks';
import { hash, type BlueprintBuilder, type Paint, type Rect } from '../prefabs/builder';

export const MANOR_SIZE = 49;
export const MANOR_HEIGHT = 32;
/** Middle column: gate, bridge, hall door and balcony door all stand on it. */
export const MID = 24;

/** Floor LAYERS (the block underfoot); feet stand one above. */
export const COURT = 2;
export const WING = 3;
export const HALL = 4;
export const SUITE = 14;

/** Outer walls. */
export const HALL_WALLS: Rect = { x0: 7, z0: 3, x1: 41, z1: 17 };
export const SUITE_WALLS: Rect = { x0: 8, z0: 3, x1: 40, z1: 14 };
export const WING_WALLS: Rect = { x0: 2, z0: 23, x1: 11, z1: 39 };
/** Partitions. */
export const ANNEX_X = 12;
export const STAIR_X = 36;
export const DRESSING_X = 15;
export const STUDY_X = 29;
export const WING_SPLIT = 31;
/** Line of the perimeter wall along the street. */
export const STREET_WALL = 43;

export const mirror = (x: number): number => MANOR_SIZE - 1 - x;

/** How one run of wall is dressed. Rows are absolute layers. */
export interface RunStyle {
  y0: number;
  /** Top row, always the beam. */
  y1: number;
  post: B;
  fill: Paint;
  base: Paint;
  beam: B;
  /** Rows that windows fill. */
  win: readonly [number, number];
}

/** Opening heights by pattern letter: plain door, tall pair, ceremonial. */
const OPEN: Readonly<Record<string, number>> = { d: 4, F: 5, G: 6 };

/**
 * One straight wall, drawn from a pattern with one letter per voxel:
 *   #  post      .  plaster on its footing      w  paper window      L  paper from sill to beam
 *   m  window with a timber mullion in it
 *   d / F / G  doorway 4 / 5 / 6 high with a lintel over it, paper above that
 */
export function run(b: BlueprintBuilder, at: (t: number) => readonly [number, number], pattern: string, s: RunStyle): void {
  for (let t = 0; t < pattern.length; t++) {
    const ch = pattern[t], [x, z] = at(t), h = OPEN[ch] ?? 0;
    for (let y = s.y0; y <= s.y1; y++) {
      let p: Paint = s.fill;
      if (ch === '#') p = s.post;
      else if (y === s.y1) p = s.beam;
      else if (h) p = y < s.y0 + h ? B.Air : y === s.y0 + h ? s.beam : B.PaperScreen;
      else if (y === s.y0) p = s.base;
      else if (ch === 'L') p = B.PaperScreen;
      else if (ch === 'm' && y >= s.win[0] && y <= s.win[1]) p = s.beam;
      else if (ch === 'w' || ch === 'm') p = y >= s.win[0] && y <= s.win[1] ? B.PaperScreen : y === s.win[1] + 1 ? s.beam : s.fill;
      b.set(x, y, z, p);
    }
  }
}

/** Write only where nothing has been drawn yet. */
export function setFree(b: BlueprintBuilder, x: number, y: number, z: number, p: Paint): void {
  if (!b.grid.isBlock(x, y, z)) b.set(x, y, z, p);
}

/** Polished floor: pale slabs with a darker joint on a square grid. */
export const tiles = (every: number, ox = 0, oz = 0): Paint => (x, _y, z) => ((x + ox) % every === 0 && (z + oz) % every === 0 ? B.Stone : B.PlazaTile);
/** Flagstones outdoors, a little worn. */
export const FLAGS: Paint = (x, y, z) => {
  const h = hash(x, y, z, 11);
  return h < 0.1 ? B.Cobble : h < 0.14 ? B.Stone : B.PlazaTile;
};
