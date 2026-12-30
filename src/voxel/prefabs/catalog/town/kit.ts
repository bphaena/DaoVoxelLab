/**
 * Town authoring kit: gable roofs, shelving, cloth and market furniture shared by the village
 * buildings. Pure logic on top of BlueprintBuilder.
 */
import { BlockId as B } from '../../../blocks';
import { hash, type BlueprintBuilder, type Paint, type Rect } from '../../builder';

export interface GableOptions {
  /** Direction the ridge runs. The slopes fall away to either side of it. */
  along: 'x' | 'z';
  /** Height gained at each step inward from the eave; the last value repeats. */
  rise: readonly number[];
  tile?: Paint;
  trim?: B;
  tip?: B;
  /** Coordinates along the ridge where a gable wall closes the end, from eave height to the tiles. */
  ends?: readonly number[];
  fill?: Paint;
  /** How far the corners sweep up. Default 1. */
  horn?: number;
  /** Hang a light under each corner tile. */
  lantern?: B | null;
}

/** Gable roof over `r` with its eave at height `y` and upswept, gold-tipped corners. Returns the highest tile's y. */
export function gable(b: BlueprintBuilder, r: Rect, y: number, o: GableOptions): number {
  const tile = o.tile ?? B.RoofSlate, trim = o.trim ?? B.RoofRidge, tip = o.tip ?? B.GoldTrim;
  const alongX = o.along === 'x';
  const [a0, a1, c0, c1] = alongX ? [r.x0, r.x1, r.z0, r.z1] : [r.z0, r.z1, r.x0, r.x1];
  const put = (a: number, h: number, c: number, p: Paint) => (alongX ? b.set(a, h, c, p) : b.set(c, h, a, p));
  const half = Math.floor((c1 - c0) / 2);
  const heights = [0];
  for (let i = 1; i <= half; i++) heights.push(heights[i - 1] + o.rise[Math.min(i - 1, o.rise.length - 1)]);
  const top = y + heights[half];
  for (let c = c0; c <= c1; c++) {
    const e = Math.min(c - c0, c1 - c), lo = e > 0 ? heights[e - 1] : 0;
    for (const a of o.ends ?? []) for (let h = 0; h < lo; h++) put(a, y + h, c, o.fill ?? B.WoodPlank);
    for (let a = a0; a <= a1; a++) {
      const id = e === 0 || a === a0 || a === a1 ? trim : tile;
      for (let h = lo; h <= heights[e]; h++) put(a, y + h, c, id);
      if (e === half) put(a, top + 1, c, trim);
    }
    if (e === half) for (const a of [a0, a1]) put(a, top + 2, c, tip);
  }
  for (const [a, da] of [[a0, 1], [a1, -1]]) {
    for (const [c, dc] of [[c0, 1], [c1, -1]]) {
      const horn = o.horn ?? 1;
      for (let d = 0; d < horn * 2; d++) for (let h = 1; h <= horn - Math.floor(d / 2); h++) put(a + da * d, y + h, c, trim);
      for (let h = 1; h <= horn + 1; h++) put(a, y + h, c + dc, trim);
      put(a, y + horn + 1, c, tip);
      if (o.lantern) put(a, y - 1, c, o.lantern);
    }
  }
  return top;
}

/** Shelving: a cabinet row at `y0`, then goods and boards turn about for `rows` rows in all. */
export function shelf(b: BlueprintBuilder, x0: number, z0: number, x1: number, z1: number, y0: number, rows: number, goods: readonly B[], seed = 1, board: Paint = B.WoodDark): void {
  b.fill(x0, y0, z0, x1, y0 + rows - 1, z1, (x, y, z) => {
    if ((y - y0) % 2 === 1) return goods[Math.floor(hash(x, y, z, seed) * goods.length)];
    return typeof board === 'function' ? board(x, y, z) : board;
  });
}

/** Beam from wall to wall with lights hung straight under it. */
export function beam(b: BlueprintBuilder, x0: number, z0: number, x1: number, z1: number, y: number, lamps: readonly (readonly [number, number])[], light: B = B.Lantern): void {
  b.fill(x0, y, z0, x1, y, z1, B.WoodDark);
  for (const [x, z] of lamps) b.set(x, y - 1, z, light);
}

/** Tall pole with a cloth hung from an arm on its `dx` side: gold bar on top, coloured field, contrasting hem. */
export function banner(b: BlueprintBuilder, x: number, z: number, dx: 1 | -1, height: number, cloth: B, hem: B = B.GoldTrim, length = 5): void {
  b.set(x, 1, z, B.Stone);
  b.column(x, z, 2, height, B.WoodDark);
  b.set(x, height + 1, z, B.GoldTrim);
  b.set(x + dx, height, z, B.WoodDark);
  b.column(x + dx, z, height - length, height - 1, cloth);
  b.set(x + dx, height - length, z, hem);
}

/** A trade robe on a stand: 3 tall. */
export function robe(b: BlueprintBuilder, x: number, y: number, z: number, cloth: B, sash: B = B.GoldTrim): void {
  b.set(x, y, z, cloth);
  b.set(x, y + 1, z, sash);
  b.set(x, y + 2, z, cloth);
}
