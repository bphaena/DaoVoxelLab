/**
 * SiteTools — the small voxel tools the realm's builders share (road, wilderness, Redstone
 * Gorge). Pure (no three.js / DOM).
 *
 *  - `Sculptor` writes voxels and registers EXACTLY what it wrote as one prefab, so a road
 *    segment on a hillside owns its cobbles and its embankment and not the hill beside it.
 *  - `stampSite` puts a catalog blueprint on a layout rect and registers it under the layout's name.
 *  - `levelPad` cuts and fills a flat pad into rolling ground with single-step skirts.
 */
import type { BuildingSite, RectXZ } from '../sim/layoutTypes';
import type { IPrefabRegistry, PrefabInfo, PrefabKind, Vec3i } from '../types';
import { BlockId as B, SOLID } from './blocks';
import { getAnyPrefab } from './prefabs';
import { OUTWARD, localToWorld, registerStamp, stampBlueprint, worldSocket, type PrefabStamp } from './prefabs/place';
import { rotateSide, rotatedDims, type Rotation, type SocketSide } from './prefabs/schema';
import type { VoxelWorld } from './VoxelWorld';

/** Blocks a builder may clear away without asking: they are never "the ground". */
const PLANTS: ReadonlySet<number> = new Set([B.Bamboo, B.BambooLeaves, B.PineTrunk, B.PineLeaves, B.BlossomLeaves, B.Sapling]);

/** y of the top solid voxel of the ground at a column (plants do not count). */
export function groundTop(world: VoxelWorld, x: number, z: number): number {
  let y = world.surfaceY(x, z) - 1;
  while (y > 1 && (SOLID[world.getBlock(x, y, z)] !== 1 || PLANTS.has(world.getBlock(x, y, z)))) y--;
  return y;
}

/**
 * Writes voxels and remembers them. `register` turns everything written since the last
 * `register` into one prefab that owns those voxels and nothing else in its box.
 */
export class Sculptor {
  private cells = new Map<number, B>();
  private min = { x: Infinity, y: Infinity, z: Infinity };
  private max = { x: -Infinity, y: -Infinity, z: -Infinity };

  constructor(
    readonly world: VoxelWorld,
    readonly prefabs: IPrefabRegistry,
  ) {}

  get(x: number, y: number, z: number): B {
    return this.world.getBlock(x, y, z);
  }

  /** Write a block. Air is written but not owned (a cut is not part of the blueprint). */
  set(x: number, y: number, z: number, id: B): void {
    if (!this.world.inBounds(x, y, z)) return;
    this.world.setBlock(x, y, z, id);
    const i = this.world.index(x, y, z);
    if (id === B.Air) {
      this.cells.delete(i);
      return;
    }
    this.claim(x, y, z);
  }

  /** Take an existing voxel into the prefab without changing it. */
  claim(x: number, y: number, z: number): void {
    if (!this.world.inBounds(x, y, z)) return;
    const id = this.world.getBlock(x, y, z);
    if (id === B.Air) return;
    this.cells.set(this.world.index(x, y, z), id);
    if (x < this.min.x) this.min.x = x;
    if (y < this.min.y) this.min.y = y;
    if (z < this.min.z) this.min.z = z;
    if (x > this.max.x) this.max.x = x;
    if (y > this.max.y) this.max.y = y;
    if (z > this.max.z) this.max.z = z;
  }

  fill(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, id: B): void {
    for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++)
      for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z++)
        for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) this.set(x, y, z, id);
  }

  /** Only where the cell is empty (never overwrites a neighbour's wall). */
  put(x: number, y: number, z: number, id: B): void {
    if (this.world.getBlock(x, y, z) === B.Air) this.set(x, y, z, id);
  }

  get pending(): number {
    return this.cells.size;
  }

  /** Columns written since the last `register` (x, z pairs). */
  columns(): { x: number; z: number }[] {
    const seen = new Set<number>(), out: { x: number; z: number }[] = [];
    const layer = this.world.sizeX * this.world.sizeZ;
    for (const i of this.cells.keys()) {
      const c = i % layer;
      if (seen.has(c)) continue;
      seen.add(c);
      out.push({ x: c % this.world.sizeX, z: Math.floor(c / this.world.sizeX) });
    }
    return out;
  }

  /** Register what was written as one prefab (null when nothing was). */
  register(name: string, kind: PrefabKind = 'structure'): PrefabInfo | null {
    if (this.cells.size === 0) return null;
    const { world, prefabs } = this;
    const cells = this.cells;
    // Voxels of ours that an earlier prefab already holds stay with it: first registered owns.
    const info = prefabs.register(name, this.min, this.max, kind);
    for (let y = info.min.y; y <= info.max.y; y++)
      for (let z = info.min.z; z <= info.max.z; z++)
        for (let x = info.min.x; x <= info.max.x; x++) {
          if (!cells.has(world.index(x, y, z)) && prefabs.prefabAt(x, y, z)?.id === info.id) prefabs.release(x, y, z);
        }
    this.cells = new Map();
    this.min = { x: Infinity, y: Infinity, z: Infinity };
    this.max = { x: -Infinity, y: -Infinity, z: -Infinity };
    return info;
  }
}

// ---------------------------------------------------------------------------- stamped buildings

export interface StampedSite {
  site: BuildingSite;
  stamp: PrefabStamp;
  info: PrefabInfo;
  /** Feet cell on the threshold of the door that faces `site.door`. */
  door: Vec3i;
  /** Feet cell one step outside that door. */
  outside: Vec3i;
  /** The blueprint's named spots as world feet cells. */
  spots: Record<string, Vec3i>;
  /** The blueprint's fixtures as world boxes. */
  fixtures: Record<string, { min: Vec3i; max: Vec3i }>;
}

/** World cell of a blueprint-local cell of a stamp. */
export function stampCell(stamp: PrefabStamp, x: number, y: number, z: number): Vec3i {
  return localToWorld(stamp, x, y, z);
}

/**
 * Stamp a layout's building: the catalog blueprint named by `site.prefab`, turned as the layout
 * says, with its floor layer at `floorY` (so feet inside stand at `floorY + 1`, level with the
 * street), registered under the layout's name. Throws when the blueprint does not fill the rect
 * or has no door on the side the layout names: a layout that cannot be built must be fixed.
 * `remap` repaints the blueprint's blocks in the town's own materials.
 */
export function stampSite(world: VoxelWorld, prefabs: IPrefabRegistry, site: BuildingSite, floorY: number, remap?: (id: B, x: number, y: number, z: number) => B): StampedSite {
  const bp = getAnyPrefab(site.prefab.id);
  const rot = site.prefab.rot as Rotation;
  const dims = rotatedDims(bp.dims, rot);
  const r = site.rect;
  if (dims.x !== r.x1 - r.x0 + 1 || dims.z !== r.z1 - r.z0 + 1) {
    throw new Error(`${site.name}: ${bp.id} turned ${rot} is ${dims.x} x ${dims.z}, the layout's rect is ${r.x1 - r.x0 + 1} x ${r.z1 - r.z0 + 1}`);
  }
  const mode = bp.placement === 'underground' ? 'underground' : 'surface';
  const stamp = stampBlueprint(world, bp, { x: r.x0, y: floorY, z: r.z0 }, rot, { mode });
  if (remap) {
    // The town's own materials: swapped before the registry snapshots the building, so the
    // hammer puts back what stands here, not what the catalog drew.
    const layer = world.sizeX * world.sizeZ;
    for (const [i, id] of stamp.voxels) {
      const c = i % layer;
      const x = c % world.sizeX, y = Math.floor(i / layer), z = Math.floor(c / world.sizeX);
      const to = remap(id, x, y, z);
      if (to === id) continue;
      world.setBlock(x, y, z, to);
      stamp.voxels.set(i, to);
    }
  }
  const info = registerStamp(prefabs, world, stamp, site.name, 'structure');
  const socket = bp.sockets.find((s) => rotateSide(s.side, rot) === (site.door as SocketSide));
  if (!socket) throw new Error(`${site.name}: ${bp.id} turned ${rot} has no door on its ${site.door} side`);
  const door = worldSocket(stamp, socket).center;
  const out = OUTWARD[site.door as SocketSide];
  const spots: Record<string, Vec3i> = {};
  for (const s of bp.spots) spots[s.name] = stampCell(stamp, s.x, s.y, s.z);
  const fixtures: Record<string, { min: Vec3i; max: Vec3i }> = {};
  for (const f of bp.fixtures) {
    const a = stampCell(stamp, f.min.x, f.min.y, f.min.z), b = stampCell(stamp, f.max.x, f.max.y, f.max.z);
    fixtures[f.name] = {
      min: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), z: Math.min(a.z, b.z) },
      max: { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y), z: Math.max(a.z, b.z) },
    };
  }
  return { site, stamp, info, door, outside: { x: door.x + out.x, y: door.y, z: door.z + out.z }, spots, fixtures };
}

// ---------------------------------------------------------------------------- earthworks

/** What a pad or a road shoulder is topped with where it had to move earth. */
export type TopBlock = (x: number, z: number, old: B) => B;

/**
 * Bring one column's ground to exactly `y`: cut what stands above (and clear `headroom` above
 * that), fill what is missing below. Returns true when the column changed.
 */
export function gradeColumn(world: VoxelWorld, x: number, z: number, y: number, top: B, headroom = 4, fill: B = B.Dirt): boolean {
  const old = groundTop(world, x, z);
  let changed = false;
  for (let yy = Math.max(old, y + headroom); yy > y; yy--)
    if (world.getBlock(x, yy, z) !== B.Air) {
      world.setBlock(x, yy, z, B.Air);
      changed = true;
    }
  for (let yy = old + 1; yy < y; yy++) {
    world.setBlock(x, yy, z, fill);
    changed = true;
  }
  if (world.getBlock(x, y, z) !== top) {
    world.setBlock(x, y, z, top);
    changed = true;
  }
  return changed;
}

/**
 * Keep a column's ground within `slack` of `y` (a shoulder: it steps down or up to the natural
 * ground one voxel per column). The surface block is kept. Returns true when the column changed.
 */
export function easeColumn(world: VoxelWorld, x: number, z: number, y: number, slack: number): boolean {
  const old = groundTop(world, x, z);
  const want = old > y + slack ? y + slack : old < y - slack ? y - slack : old;
  if (want === old) return false;
  const surface = world.getBlock(x, old, z);
  if (want < old) {
    for (let yy = old + 3; yy > want; yy--) if (world.getBlock(x, yy, z) !== B.Air) world.setBlock(x, yy, z, B.Air);
  } else {
    const under = surface === B.Grass ? B.Dirt : surface;
    for (let yy = old; yy < want; yy++) world.setBlock(x, yy, z, under);
  }
  world.setBlock(x, want, z, surface);
  return true;
}

/**
 * Cut and fill a flat pad at height `y` over a disc, with a skirt that steps to the natural
 * ground one voxel per column. `onColumn` is told every column that changed.
 */
export function levelPad(world: VoxelWorld, cx: number, cz: number, radius: number, y: number, topOf: TopBlock, onColumn?: (x: number, z: number) => void): void {
  const reach = radius + 8;
  for (let z = Math.floor(cz - reach); z <= Math.ceil(cz + reach); z++)
    for (let x = Math.floor(cx - reach); x <= Math.ceil(cx + reach); x++) {
      if (x < 1 || z < 1 || x >= world.sizeX - 1 || z >= world.sizeZ - 1) continue;
      const d = Math.hypot(x - cx, z - cz);
      if (d > reach) continue;
      let changed: boolean;
      if (d <= radius) {
        const old = groundTop(world, x, z);
        const cur = world.getBlock(x, old, z);
        changed = old !== y ? gradeColumn(world, x, z, y, topOf(x, z, cur)) : false;
      } else changed = easeColumn(world, x, z, y, Math.ceil(d - radius));
      if (changed) onColumn?.(x, z);
    }
}

export const rectOf = (x0: number, z0: number, x1: number, z1: number): RectXZ => ({ x0, z0, x1, z1 });

/** Blocks a lane or a road is paved with: a forecourt stops where it meets one. */
const PAVED = new Set<number>([B.Cobble, B.CobbleMossy, B.Stone, B.CaveStone, B.RedRockDark]);

/**
 * Pave a three-wide apron from a building's door straight out to the first paved column (a
 * lane, the road), at most `max` cells, and register it as `<name> Forecourt`. Returns the
 * rectangle it covers, or null when the door already opens onto paving.
 */
export function paveForecourt(world: VoxelWorld, prefabs: IPrefabRegistry, s: StampedSite, topOf: (x: number, z: number) => B, max = 8): RectXZ | null {
  const out = OUTWARD[s.site.door];
  const y = s.door.y - 1;
  let reach = 0;
  for (let k = 1; k <= max; k++) {
    const x = s.door.x + out.x * k, z = s.door.z + out.z * k;
    if (PAVED.has(world.getBlock(x, y, z)) && world.getBlock(x, y + 1, z) === B.Air) break;
    reach = k;
  }
  if (reach === 0) return null;
  const sc = new Sculptor(world, prefabs);
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let k = 1; k <= reach; k++)
    for (let t = -1; t <= 1; t++) {
      const x = s.door.x + out.x * k + out.z * t, z = s.door.z + out.z * k + out.x * t;
      if (prefabs.prefabAt(x, y, z)) continue;
      gradeColumn(world, x, z, y, topOf(x, z));
      sc.claim(x, y, z);
      sc.claim(x, y - 1, z);
      x0 = Math.min(x0, x);
      z0 = Math.min(z0, z);
      x1 = Math.max(x1, x);
      z1 = Math.max(z1, z);
    }
  if (!sc.register(`${s.site.name} Forecourt`, 'ground')) return null;
  return { x0, z0, x1, z1 };
}
