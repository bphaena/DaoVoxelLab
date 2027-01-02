/** Tools the proving ground is drawn with: coordinates counted from the middle, stone mixes, banners. Pure logic. */
import { BlockId as B } from '../blocks';
import { hash, type BlueprintBuilder, type Paint } from '../prefabs/builder';
import { Unchanged } from '../prefabs/schema';
import { MID } from './schema';

/** Fortress ashlar with a worn block here and there. */
export const ASHLAR = (x: number, y: number, z: number): B => (hash(x, y, z, 91) < 0.1 ? B.Stone : B.FortressStone);
/** The same wall near the ground, where damp gets in. */
export const FOOTING = (x: number, y: number, z: number): B => (hash(x, y, z, 92) < 0.2 ? B.CobbleMossy : B.CaveStone);

/** Writes by distance from the middle column: `dx` east, `dz` south. */
export class Centred {
  constructor(readonly b: BlueprintBuilder) {}

  set(dx: number, y: number, dz: number, paint: Paint): void {
    this.b.set(MID + dx, y, MID + dz, paint);
  }

  box(dx0: number, y0: number, dz0: number, dx1: number, y1: number, dz1: number, paint: Paint): void {
    this.b.fill(MID + dx0, y0, MID + dz0, MID + dx1, y1, MID + dz1, paint);
  }

  /** The same box east and west of the axis; give it in eastern coordinates. */
  pair(dx0: number, y0: number, dz0: number, dx1: number, y1: number, dz1: number, paint: Paint): void {
    this.box(dx0, y0, dz0, dx1, y1, dz1, paint);
    this.box(-dx0, y0, dz0, -dx1, y1, dz1, paint);
  }
}

/** Crimson cloth, top row first: R cloth, F the shadow of a fold, G gold, J jade, `.` nothing. */
const CLOTH = ['GGGGG', 'RRRRR', 'RRGRR', 'FGRGR', 'GRJRG', 'RGRGF', 'RRGRR', 'RFRRR', 'GRRFG', 'GG.GG', 'G...G'];

/**
 * A war banner five wide hanging from a crossbar at `yTop`. It hangs in the plane `dz` (or `dx`
 * when it looks east or west); `mast` is the step from the cloth to the pole behind it, and
 * `foot` the lowest voxel of that pole. Leave `foot` out to hang it from a wall.
 */
export function banner(c: Centred, dx: number, dz: number, yTop: number, mast: { x: number; z: number }, foot?: number): void {
  const along = mast.x === 0;
  CLOTH.forEach((row, i) => [...row].forEach((ch, k) => {
    if (ch === '.') return;
    c.set(dx + (along ? k - 2 : 0), yTop - 1 - i, dz + (along ? 0 : k - 2), ch === 'G' ? B.GoldTrim : ch === 'J' ? B.WardedWall : ch === 'F' ? B.RedRockDark : B.Vermilion);
  }));
  for (let k = -3; k <= 3; k++) c.set(dx + (along ? k : 0), yTop, dz + (along ? 0 : k), Math.abs(k) === 3 ? B.GoldTrim : B.WoodDark);
  if (foot === undefined) return;
  const mx = dx + mast.x, mz = dz + mast.z;
  c.box(mx, foot, mz, mx, yTop + 1, mz, B.WoodDark);
  c.box(mx, yTop + 2, mz, mx, yTop + 3, mz, B.GoldTrim);
}

/** Take away every block that does not hang together, face to face, down to the floor layer. */
export function pruneFloating(b: BlueprintBuilder): number {
  const g = b.grid, seen = new Uint8Array(g.cells.length), stack: number[] = [];
  const visit = (x: number, y: number, z: number): void => {
    if (!g.isBlock(x, y, z) || seen[g.index(x, y, z)]) return;
    seen[g.index(x, y, z)] = 1;
    stack.push(x, y, z);
  };
  for (let z = 0; z < g.d; z++) for (let x = 0; x < g.w; x++) visit(x, 0, z);
  while (stack.length) {
    const z = stack.pop()!, y = stack.pop()!, x = stack.pop()!;
    visit(x + 1, y, z); visit(x - 1, y, z);
    visit(x, y + 1, z); visit(x, y - 1, z);
    visit(x, y, z + 1); visit(x, y, z - 1);
  }
  let n = 0;
  g.forEach((x, y, z) => {
    if (!g.isBlock(x, y, z) || seen[g.index(x, y, z)]) return;
    g.set(x, y, z, Unchanged);
    n++;
  });
  return n;
}
