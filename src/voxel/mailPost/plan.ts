/**
 * The Post House's ground plan: extents, levels and the drawing helpers its three layers share.
 * Pure data and logic (no three.js, no DOM). Local space is the prefab one: +X east, +Z south.
 *
 *        z 0   +-----------------------+
 *              |  letter racks         |   the pigeon loft stands over x 4-18, z 3-11
 *              |  staff  |stairs| nook |
 *              |  counter|      |      |
 *              |  lobby                |
 *        z 12  |------[ door ]---------|
 *              |       veranda         |
 *        z 16  | rail   path    trough |
 *        z 18  +-------- street -------+
 */
import { BlockId as B } from '../blocks';
import type { BlueprintBuilder, Paint, Rect } from '../prefabs/builder';

export const POST_W = 23;
export const POST_D = 19;
export const POST_HEIGHT = 27;
/** Middle column: path, door and sign all stand on it. */
export const MID = 11;

/** Floor LAYERS (the block underfoot); feet stand one above. */
export const APRON = 0;
export const HALL = 1;
export const LOFT = 8;

/** Outer walls of the sorting hall and of the loft on top of it. */
export const HALL_WALLS: Rect = { x0: 2, z0: 2, x1: 20, z1: 12 };
export const LOFT_WALLS: Rect = { x0: 4, z0: 3, x1: 18, z1: 11 };
/** West and east column of the stairs, which climb north. */
export const STAIRS = { x0: 15, x1: 17, foot: 10 } as const;
/** The mail counter: its line, and where its flap leaves a way through. */
export const COUNTER_Z = 8;
export const COUNTER_X1 = 12;

/** How one run of wall is dressed. Rows are absolute layers. */
export interface RunStyle {
  y0: number;
  /** Top row, always the beam. */
  y1: number;
  post: B;
  fill: Paint;
  base: Paint;
  beam: B;
  /** Rows that windows and hatches fill. */
  win: readonly [number, number];
}

/**
 * One straight wall, drawn from a pattern with one letter per voxel:
 *   #  post      .  plaster on its footing      w  paper window      d  doorway 4 high, paper over its lintel
 *   s  a loft slat      o  open to the sky in the window rows (between slats, or a flight hatch)
 */
export function run(b: BlueprintBuilder, at: (t: number) => readonly [number, number], pattern: string, s: RunStyle): void {
  for (let t = 0; t < pattern.length; t++) {
    const ch = pattern[t], [x, z] = at(t), open = s.win[0] <= s.win[1];
    for (let y = s.y0; y <= s.y1; y++) {
      const inWindow = open && y >= s.win[0] && y <= s.win[1];
      let p: Paint = s.fill;
      if (ch === '#') p = s.post;
      else if (y === s.y1) p = s.beam;
      else if (ch === 'd') p = y < s.y0 + 4 ? B.Air : s.beam;
      else if (y === s.y0) p = s.base;
      else if (ch === 'w') p = inWindow ? B.PaperScreen : y === s.win[1] + 1 || y === s.win[0] - 1 ? s.beam : s.fill;
      else if (ch === 's') p = inWindow ? B.WoodPlank : s.beam;
      else if (ch === 'o') p = inWindow ? B.Air : s.beam;
      b.set(x, y, z, p);
    }
  }
}

/** Write only where nothing has been drawn yet. */
export function setFree(b: BlueprintBuilder, x: number, y: number, z: number, p: Paint): void {
  if (b.grid.inside(x, y, z) && !b.grid.isBlock(x, y, z)) b.set(x, y, z, p);
}
