/**
 * Tower masonry: shells, arches, pillars, inlaid floors, lamps. Pure logic.
 *
 * Modules are authored in one neutral palette in which every block has a job; the themes give the
 * jobs new materials. Keep to it, or a room will not follow its floor's theme:
 *
 *   Stone / Cobble   wall masonry            PlazaTile          paving
 *   CobbleMossy      jade inlay, pilasters   RoofSlate          plinths, treads, dark paving
 *   Vermilion        lacquered columns       RoofRidge          frames, ribs, caps
 *   PlasterWarm      light floor inlay       GoldTrim           bands, keystones
 *   CaveStone        raw rock in pits        WoodDark           beams
 *   Lantern / SpiritLantern / OvenGlow / SpiritCrystal   the four lights
 */
import { BlockId as B } from '../blocks';
import { hash, mix, type Paint } from '../prefabs/builder';
import { CarveAir, type SocketSide } from '../prefabs/schema';
import type { TowerBuilder } from './builder';
import { wallColumn } from './schema';

export type Inside = (x: number, z: number) => boolean;

export const MASONRY: Paint = mix(B.Stone, B.Cobble, 0.14, 401);
export const PAVING: Paint = mix(B.PlazaTile, B.Stone, 0.07, 403);
export const PIT_ROCK = (x: number, y: number, z: number): B => (hash(x, y, z, 405) < 0.22 ? B.RoofSlate : B.CaveStone);

/** Rectangular room one voxel in from the footprint's edge. */
export const box = (b: TowerBuilder): Inside => (x, z) => x > 0 && z > 0 && x < b.w - 1 && z < b.d - 1;
/** The same with its corners cut off where |dx| + |dz| passes `reach`. */
export const octagon = (b: TowerBuilder, reach: number): Inside => {
  const room = box(b);
  return (x, z) => room(x, z) && Math.abs(x - b.cx) + Math.abs(z - b.cz) <= reach;
};

// ============================================================================ shell

/**
 * Floor, walls and ceiling round a room. Walls carry a dark plinth, jade pilaster strips every four
 * voxels and a gold-studded string course above the arches, all flush: nothing snags a wall-run.
 */
export function shell(b: TowerBuilder, inside: Inside = box(b)): void {
  const wall: Paint = (x, y, z) => {
    const r = y - b.f;
    if (r < 1) return PIT_ROCK(x, y, z);
    const along = x === 0 || x === b.w - 1 ? Math.abs(z - b.cz) : z === 0 || z === b.d - 1 ? Math.abs(x - b.cx) : Math.abs(x - b.cx) + 1;
    if (r === 1) return B.RoofSlate;
    if (y === b.top - 1) return B.RoofRidge;
    if (r === 7) return along % 4 === 0 ? B.GoldTrim : B.RoofRidge;
    if (along % 4 === 0 && r % 7 !== 0) return r === 2 || r === 6 ? B.RoofSlate : B.CobbleMossy;
    return hash(x, y, z, 401) < 0.14 ? B.Cobble : B.Stone;
  };
  for (let y = 0; y <= b.top; y++)
    for (let z = 0; z < b.d; z++)
      for (let x = 0; x < b.w; x++) {
        if (y === b.f || y === b.top) continue;
        b.set(x, y, z, inside(x, z) && y > b.f ? CarveAir : wall);
      }
  pave(b, inside);
  coffers(b);
}

/** Paving with slate margins and joints that line up on the room's middle. */
function pave(b: TowerBuilder, inside: Inside): void {
  for (let z = 0; z < b.d; z++)
    for (let x = 0; x < b.w; x++) {
      const margin = !inside(x, z) || !inside(x - 1, z) || !inside(x + 1, z) || !inside(x, z - 1) || !inside(x, z + 1);
      const joint = Math.abs(x - b.cx) % 4 === 2 && Math.abs(z - b.cz) % 4 === 2;
      b.set(x, b.f, z, margin ? B.RoofSlate : joint ? B.CobbleMossy : PAVING);
    }
}

function coffers(b: TowerBuilder): void {
  for (let z = 0; z < b.d; z++)
    for (let x = 0; x < b.w; x++) {
      const rx = Math.abs(x - b.cx) % 4 === 0, rz = Math.abs(z - b.cz) % 4 === 0;
      b.set(x, b.top, z, rx && rz ? B.GoldTrim : rx || rz ? B.RoofRidge : B.RoofSlate);
    }
}

/** Close the top of a room in steps: at `y` only cells with `keep` stay open, the rest is vault. */
export function vaultStep(b: TowerBuilder, y: number, keep: Inside): void {
  for (let z = 1; z < b.d - 1; z++)
    for (let x = 1; x < b.w - 1; x++) {
      if (keep(x, z) || b.grid.isBlock(x, y, z)) continue;
      const rib = Math.abs(x - b.cx) % 5 === 0 || Math.abs(z - b.cz) % 5 === 0;
      b.set(x, y, z, rib ? B.RoofRidge : B.RoofSlate);
    }
}

// ============================================================================ arches

/** Cut a standard socket: 5 x 5 with a 3-wide crown, dark voussoirs, a gold keystone, a lamp on either side. */
export function arch(b: TowerBuilder, side: SocketSide, up = 0, lamp: B | null = B.Lantern): void {
  const offset = side === 'N' || side === 'S' ? b.cx : b.cz, y = b.f + 1 + up;
  const put = (t: number, h: number, depth: number, p: Paint): void => {
    const c = wallColumn(side, offset, t, depth, b.w, b.d);
    b.set(c.x, y + h, c.z, p);
  };
  for (const t of [-3, 3]) for (let h = 0; h <= 5; h++) put(t, h, 0, h === 0 || h === 4 ? B.GoldTrim : B.RoofRidge);
  for (let t = -2; t <= 2; t++) {
    put(t, 6, 0, t === 0 ? B.GoldTrim : B.RoofRidge);
    put(t, -1, 0, Math.abs(t) === 2 ? B.GoldTrim : B.RoofSlate);
    for (let h = 0; h < 5; h++) put(t, h, 0, CarveAir);
    put(t, 5, 0, Math.abs(t) === 2 ? B.RoofRidge : CarveAir);
  }
  if (lamp === null) return;
  for (const t of [-4, 4]) {
    put(t, 3, 1, lamp);
    put(t, 4, 1, B.RoofRidge);
  }
}

// ============================================================================ pillars

/** Round-shouldered pillar on a 3 x 3 foot: lacquered cross shaft, gold bands, spreading capital. */
export function pillar(b: TowerBuilder, x: number, z: number, y0: number, y1: number, shaft: Paint = B.Vermilion): void {
  b.fill(x - 1, y0, z - 1, x + 1, y0, z + 1, B.RoofSlate);
  for (let y = y0 + 1; y < y1; y++)
    for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) b.set(x + dx, y, z + dz, y === y0 + 1 || y === y1 - 1 ? B.GoldTrim : shaft);
  b.fill(x - 1, y1, z - 1, x + 1, y1, z + 1, B.RoofRidge);
}

/** Single-voxel column with a dark foot and a gold collar. */
export function post(b: TowerBuilder, x: number, z: number, y0: number, y1: number, shaft: Paint = B.Vermilion): void {
  b.column(x, z, y0, y1, shaft);
  b.set(x, y0, z, B.RoofSlate);
  b.set(x, y1 - 1, z, B.GoldTrim);
  b.set(x, y1, z, B.RoofRidge);
}

/** Quarter-round corner piers: three voxels hugging each corner of a rectangular room, lacquered to the ceiling. */
export function cornerPiers(b: TowerBuilder): void {
  b.mirror4(1, 1, (x, z) => {
    const sx = x < b.cx ? 1 : -1, sz = z < b.cz ? 1 : -1;
    for (const [dx, dz] of [[0, 0], [sx, 0], [0, sz]] as const) post(b, x + dx, z + dz, b.f + 1, b.top - 1);
  });
}

/** Iron bowl on a slate foot with a flame in it. Two voxels of light at most. */
export function brazier(b: TowerBuilder, x: number, y: number, z: number, light: B = B.OvenGlow): void {
  b.set(x, y, z, B.RoofRidge);
  b.set(x, y + 1, z, B.IronBlock);
  b.set(x, y + 2, z, light);
}

/** Grapple ring: an iron block on a chain from the ceiling. Registers the anchor. */
export function ring(b: TowerBuilder, name: string, x: number, y: number, z: number, from = b.top - 1): void {
  for (let k = from; k > y; k--) b.set(x, k, z, B.RoofRidge);
  b.set(x, y, z, B.IronBlock);
  b.grapple(name, x, y, z);
}

// ============================================================================ walls and floors

/** Cloth woven into the wall face, `half` voxels either side of `t`: flush, so it costs a wall-runner nothing. */
export function banner(b: TowerBuilder, side: SocketSide, t: number, y0: number, y1: number, half = 0, cloth: B = B.Vermilion): void {
  const offset = side === 'N' || side === 'S' ? b.cx : b.cz;
  for (let k = -half; k <= half; k++) {
    const c = wallColumn(side, offset, t + k, 0, b.w, b.d);
    for (let y = y0; y <= y1; y++) b.set(c.x, y, c.z, y === y1 || (y === y0 + 1 && k === 0) ? B.GoldTrim : cloth);
  }
}

/** Smooth framed panel for wall-running, `t0`..`t1` along the side. Registers it. */
export function runPanel(b: TowerBuilder, side: SocketSide, t0: number, t1: number, y0: number, y1: number): void {
  const offset = side === 'N' || side === 'S' ? b.cx : b.cz;
  for (let t = t0; t <= t1; t++) {
    const c = wallColumn(side, offset, t, 0, b.w, b.d);
    for (let y = y0; y <= y1; y++) {
      const edge = y === y0 || y === y1, stripe = y - y0 === Math.floor((y1 - y0) / 2);
      b.set(c.x, y, c.z, edge ? B.GoldTrim : stripe && (t - t0) % 3 !== 2 ? B.CobbleMossy : B.RoofSlate);
    }
  }
  const p = wallColumn(side, offset, t0, 0, b.w, b.d), q = wallColumn(side, offset, t1, 0, b.w, b.d);
  b.wallRuns.push({ side, min: { x: Math.min(p.x, q.x), y: y0, z: Math.min(p.z, q.z) }, max: { x: Math.max(p.x, q.x), y: y1, z: Math.max(p.z, q.z) } });
}

/** Paint every floor cell whose distance from (cx, cz) is in [r0, r1). */
export function inlay(b: TowerBuilder, cx: number, cz: number, r0: number, r1: number, paint: Paint, y = b.f): void {
  const n = Math.ceil(r1);
  for (let z = cz - n; z <= cz + n; z++)
    for (let x = cx - n; x <= cx + n; x++) {
      const r = Math.hypot(x - cx, z - cz);
      if (r >= r0 && r < r1) b.set(x, y, z, paint);
    }
}

/** Runner of inlaid paving from a socket into the room: `length` voxels, dark edges, warm middle. */
export function runner(b: TowerBuilder, side: SocketSide, length: number, cloth: Paint = B.PlasterWarm, edge: Paint = B.RoofSlate): void {
  const offset = side === 'N' || side === 'S' ? b.cx : b.cz;
  for (let k = 1; k <= length; k++)
    for (let t = -2; t <= 2; t++) {
      const c = wallColumn(side, offset, t, k, b.w, b.d);
      b.set(c.x, b.f, c.z, Math.abs(t) === 2 ? edge : cloth);
    }
}

/** Solid steps climbing from the floor: tread `i` tops out at `y0 + i`. `cell(i, t)` maps tread and width to a column. */
export function steps(b: TowerBuilder, count: number, half: number, y0: number, cell: (i: number, t: number) => readonly [number, number], base = y0): void {
  for (let i = 0; i < count; i++)
    for (let t = -half; t <= half; t++) {
      const [x, z] = cell(i, t);
      b.column(x, z, base, y0 + i, MASONRY);
      b.set(x, y0 + i, z, Math.abs(t) === half ? B.GoldTrim : B.RoofSlate);
    }
}

/** Robed guardian with a grounded sword, 3 wide, 2 deep, 6 tall, looking along +z (or -z). */
export function guardian(b: TowerBuilder, x: number, y: number, z: number, look: 1 | -1 = 1): void {
  const stone = B.Stone, dark = B.RoofSlate;
  b.fill(x - 1, y, z, x + 1, y, z + look, dark);
  b.fill(x - 1, y + 1, z, x + 1, y + 2, z, stone);
  b.fill(x - 1, y + 3, z, x + 1, y + 3, z, B.CobbleMossy);
  b.set(x, y + 4, z, stone);
  b.set(x, y + 5, z, B.GoldTrim);
  b.column(x, z + look, y + 1, y + 2, B.IronBlock);
  b.set(x, y + 3, z + look, B.GoldTrim);
}
