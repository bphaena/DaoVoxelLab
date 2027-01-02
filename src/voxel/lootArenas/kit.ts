/** Tools the two arenas are drawn with: smooth noise, rock strata, gnarled trees, and the final bake. Pure logic. */
import { BlockId as B } from '../blocks';
import { BlueprintBuilder, hash, measureCost, type Paint } from '../prefabs/builder';
import { Unchanged, socket, type LocalCell } from '../prefabs/schema';
import { arenaFootprint, type ArenaBlueprint } from './schema';

/** Smooth 0..1 noise over the plan, one bump per `size` voxels. */
export function rolling(x: number, z: number, size: number, seed: number): number {
  const fx = Math.floor(x / size), fz = Math.floor(z / size);
  const ease = (t: number): number => t * t * (3 - 2 * t);
  const tx = ease(x / size - fx), tz = ease(z / size - fz);
  const at = (i: number, k: number): number => hash(fx + i, 0, fz + k, seed);
  return (at(0, 0) * (1 - tx) + at(1, 0) * tx) * (1 - tz) + (at(0, 1) * (1 - tx) + at(1, 1) * tx) * tz;
}

/** Which crag a column belongs to, and a 0..1 value they all share: rock splits into blocks, not into noise. */
export function crag(x: number, z: number, size: number, seed: number): number {
  const fx = Math.floor(x / size), fz = Math.floor(z / size);
  let best = Infinity, value = 0;
  for (let k = -1; k <= 1; k++) for (let i = -1; i <= 1; i++) {
    const cx = fx + i, cz = fz + k;
    const d = Math.hypot((cx + hash(cx, 1, cz, seed)) * size - x, (cz + hash(cx, 2, cz, seed)) * size - z);
    if (d < best) {
      best = d;
      value = hash(cx, 3, cz, seed);
    }
  }
  return value;
}

/** Mountain rock in lying beds: grey stone, a pale weathered course now and then, moss where water sits. */
export const STRATA: Paint = (x, y, z) => {
  const bed = Math.floor(y + rolling(x, z, 9, 71) * 2.5) % 5;
  const h = hash(x, y, z, 72);
  if (bed === 3) return h < 0.75 ? B.Cobble : B.Stone;
  return h < 0.1 ? B.Cobble : h < 0.16 ? B.CobbleMossy : B.Stone;
};

/** `set` that ignores cells outside the plot or refused by `allow`. */
export function put(b: BlueprintBuilder, x: number, y: number, z: number, paint: Paint, allow?: (x: number, z: number) => boolean): void {
  if (b.grid.inside(x, y, z) && (!allow || allow(x, z))) b.set(x, y, z, paint);
}

/** A limb through `points`, one voxel thick, always joined face to face. */
export function limb(b: BlueprintBuilder, points: readonly LocalCell[], paint: Paint = B.PineTrunk): void {
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i], c = points[i + 1];
    let { x, y, z } = a;
    const n = Math.max(1, Math.abs(c.x - a.x) + Math.abs(c.y - a.y) + Math.abs(c.z - a.z));
    put(b, x, y, z, paint);
    for (let s = 1; s <= n; s++) {
      // Step along whichever axis has fallen furthest behind the straight line.
      const t = s / n;
      const ex = a.x + (c.x - a.x) * t - x, ey = a.y + (c.y - a.y) * t - y, ez = a.z + (c.z - a.z) * t - z;
      if (Math.abs(ey) >= Math.abs(ex) && Math.abs(ey) >= Math.abs(ez)) y += Math.sign(ey);
      else if (Math.abs(ex) >= Math.abs(ez)) x += Math.sign(ex);
      else z += Math.sign(ez);
      put(b, x, y, z, paint);
    }
  }
}

/** One cloud-shaped pad of blossom: flat underneath, domed on top, ragged at the rim. */
export function blossomPad(b: BlueprintBuilder, c: LocalCell, r: number, h: number, allow: (x: number, z: number) => boolean): void {
  for (let dy = 0; dy < h; dy++)
    for (let dz = -Math.ceil(r); dz <= Math.ceil(r); dz++)
      for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
        const x = c.x + dx, y = c.y + dy, z = c.z + dz;
        // Widest one layer up, so the rim overhangs its own shadow.
        const reach = r * Math.sqrt(Math.max(0, 1 - ((dy - 0.8) / h) ** 2)) * (0.86 + 0.28 * rolling(x, z, 2.5, 81));
        if (Math.hypot(dx, dz) > reach || b.grid.isBlock(x, y, z)) continue;
        put(b, x, y, z, B.BlossomLeaves, allow);
      }
}

/** A lit spirit peach under the lowest leaf of a column, if there is one with air below it. */
export function hangPeach(b: BlueprintBuilder, x: number, z: number, fromY: number): void {
  for (let y = fromY; y < b.h; y++) {
    const cell = b.get(x, y, z);
    if (!b.grid.isBlock(x, y, z)) continue;
    if (cell === B.BlossomLeaves && b.grid.inside(x, y - 1, z) && !b.grid.isBlock(x, y - 1, z)) b.set(x, y - 1, z, B.Lantern);
    return;
  }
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

export type ArenaSpec = Pick<ArenaBlueprint, 'id' | 'name' | 'groundY' | 'clear' | 'anchors' | 'props' | 'category'> & {
  size: number;
  height: number;
  build(b: BlueprintBuilder): void;
};

/** Draw the arena and read its bill of materials off the finished voxels. */
export function defineArena(spec: ArenaSpec): ArenaBlueprint {
  const { size, height, build, ...rest } = spec;
  const b = new BlueprintBuilder(size, height, size);
  build(b);
  pruneFloating(b);
  const { entrance } = spec.anchors;
  return {
    ...rest,
    footprint: arenaFootprint(size, size),
    dims: { x: size, y: height, z: size },
    placement: 'surface',
    sockets: [socket('S', entrance.x, 'arch', entrance.y)],
    materialCost: measureCost(b.grid),
    spots: b.spots,
    fixtures: b.fixtures,
    swappableWith: [],
    grid: b.grid,
  };
}
