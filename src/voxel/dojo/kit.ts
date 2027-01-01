/**
 * Pieces the compound is built from: hillside ground, trees that know where not to grow, the
 * Yin-Yang ring. Pure logic over the prefab `BlueprintBuilder`.
 */
import { BlockId as B } from '../blocks';
import { RUBBLE, hash, type BlueprintBuilder } from '../prefabs/builder';
import { CarveAir, Unchanged } from '../prefabs/schema';

const SIDES4 = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

/** Raise a column of ground to floor layer `top`: earth inside, `cap` on the surface. */
export function ground(b: BlueprintBuilder, x: number, z: number, top: number, cap: B): void {
  if (top > 0) b.fill(x, 0, z, x, top - 1, z, B.Dirt);
  b.set(x, top, z, cap);
}

/** Wherever a terrace shows its side, the earth is held back by a rubble wall. Call before planting. */
export function faceTerraces(b: BlueprintBuilder): void {
  const g = b.grid, faces: [number, number, number][] = [];
  g.forEach((x, y, z, c) => {
    if (c !== B.Dirt) return;
    for (const [dx, dz] of SIDES4) {
      const inside = g.inside(x + dx, y, z + dz), side = g.get(x + dx, y, z + dz);
      if (!inside || side === Unchanged || side === CarveAir || side === B.Water) {
        faces.push([x, y, z]);
        return;
      }
    }
  });
  for (const [x, y, z] of faces) b.set(x, y, z, RUBBLE);
}

/** True where foliage may not grow: the ring's airspace, the steps, the ways in. */
export type NoGrow = (x: number, y: number, z: number) => boolean;

/** Plants a trunk and its leaves, then drops every leaf that does not hang on to the trunk. */
function plant(b: BlueprintBuilder, trunk: readonly (readonly [number, number, number])[], leaves: readonly (readonly [number, number, number])[], wood: B, leaf: B, noGrow: NoGrow): void {
  const g = b.grid, key = (x: number, y: number, z: number): string => `${x},${y},${z}`;
  const free = (x: number, y: number, z: number): boolean => g.inside(x, y, z) && !g.isBlock(x, y, z) && !noGrow(x, y, z);
  for (const [x, y, z] of trunk) b.set(x, y, z, wood);
  const want = new Set(leaves.filter(([x, y, z]) => free(x, y, z)).map(([x, y, z]) => key(x, y, z)));
  const stack = [...trunk];
  while (stack.length) {
    const [x, y, z] = stack.pop()!;
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const) {
      const n = [x + dx, y + dy, z + dz] as const;
      if (!want.delete(key(...n))) continue;
      b.set(...n, leaf);
      stack.push(n);
    }
  }
}

/** Mountain pine: flat pads of needles stepping out towards the bottom. `y` is the first trunk cell. */
export function pine(b: BlueprintBuilder, x: number, y: number, z: number, height: number, noGrow: NoGrow, pads = 4): void {
  const trunk = Array.from({ length: height }, (_, k) => [x, y + k, z] as const);
  const leaves: [number, number, number][] = [[x, y + height, z]];
  for (let p = 0; p < pads; p++) {
    const py = y + height - 1 - p * 2, r = 1.3 + p * 0.62, ri = Math.ceil(r);
    for (let dz = -ri; dz <= ri; dz++) for (let dx = -ri; dx <= ri; dx++) {
      const d = Math.hypot(dx, dz) + 0.35 * (hash(x + dx, p, z + dz, 17) - 0.5);
      if (d > r) continue;
      leaves.push([x + dx, py, z + dz]);
      if (d < r - 0.9) leaves.push([x + dx, py + 1, z + dz]);
    }
  }
  plant(b, trunk, leaves, B.PineTrunk, B.PineLeaves, noGrow);
}

/** Cherry: a trunk that leans by (lx, lz) halfway up under a wide, ragged cloud of blossom. */
export function cherry(b: BlueprintBuilder, x: number, y: number, z: number, height: number, lx: number, lz: number, noGrow: NoGrow, r = 3.3): void {
  const bend = Math.ceil(height / 2), trunk: [number, number, number][] = [];
  for (let k = 0; k < bend; k++) trunk.push([x, y + k, z]);
  let cx = x, cz = z;
  // One axis at a time, so the trunk stays joined face to face.
  for (; cx !== x + lx; ) trunk.push([(cx += Math.sign(lx)), y + bend - 1, z]);
  for (; cz !== z + lz; ) trunk.push([cx, y + bend - 1, (cz += Math.sign(lz))]);
  for (let k = bend; k < height; k++) trunk.push([cx, y + k, cz]);
  const cy = y + height + r * 0.25, ri = Math.ceil(r), leaves: [number, number, number][] = [];
  for (let dy = -ri; dy <= ri; dy++) for (let dz = -ri; dz <= ri; dz++) for (let dx = -ri; dx <= ri; dx++) {
    const yy = Math.round(cy + dy), d = Math.hypot(dx, dy * 1.55, dz);
    if (d <= r - 1.2 * hash(cx + dx, yy, cz + dz, 23) && yy > y + 2) leaves.push([cx + dx, yy, cz + dz]);
  }
  plant(b, trunk.filter(([tx, ty, tz]) => !b.grid.isBlock(tx, ty, tz)), leaves, B.PineTrunk, B.BlossomLeaves, noGrow);
}

/** Taiji of radius `r` round (cx, cz) with a dark rim; null outside it. */
export function taiji(x: number, z: number, cx: number, cz: number, r: number, light: B, dark: B, rim: B): B | null {
  const dx = x - cx, dz = z - cz, d = Math.hypot(dx, dz);
  if (d > r + 0.3) return null;
  if (d > r - 0.75) return rim;
  // Two heads, each with an eye of the other's colour; lobes a little short of half, so the tails taper.
  const half = r / 2, lobe = half - 0.6, north = Math.hypot(dx, dz + half), south = Math.hypot(dx, dz - half);
  if (north < 1.1) return dark;
  if (south < 1.1) return light;
  if (north < lobe) return light;
  if (south < lobe) return dark;
  return dx < 0 || (dx === 0 && dz < 0) ? light : dark;
}

/** Paint a picture of blocks: `at(col, row)` gives the cell of each character, rows top to bottom. */
export function picture(b: BlueprintBuilder, rows: readonly string[], key: Readonly<Record<string, B>>, at: (col: number, row: number) => readonly [number, number, number]): void {
  rows.forEach((row, r) => [...row].forEach((ch, c) => {
    if (ch in key) b.set(...at(c, r), key[ch]);
  }));
}
