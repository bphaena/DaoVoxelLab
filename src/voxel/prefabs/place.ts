/**
 * Placement — snap sockets together, stamp blueprints into the world (on the ground or carved
 * into rock), and hand the result to the PrefabRegistry. Pure logic (no three.js, no DOM).
 *
 *   const hall = { blueprint: getPrefab('palace_hall_wing'), origin, rotation: 0 };
 *   const next = snapPlacement(hall, 'S11', teahouse, 'N7');
 *   registerStamp(registry, world, stampBlueprint(world, teahouse, next.origin, next.rotation));
 *
 * A stamp can be repainted in a region's materials as it is written: `{ remap: 'redstone_slate' }`
 * (see `palette.ts`).
 */
import type { IPrefabRegistry, PrefabInfo, PrefabKind, Vec3i } from '../../types';
import { BLOCKS, BlockId, SOLID } from '../blocks';
import type { VoxelWorld } from '../VoxelWorld';
import { resolveRemap, type PaletteSource } from './palette';
import {
  CarveAir,
  SIDES,
  Unchanged,
  oppositeSide,
  rotateSocket,
  rotateXZ,
  rotatedDims,
  socketColumn,
  type PrefabBlueprint,
  type PrefabSocket,
  type Rotation,
  type SocketSide,
} from './schema';

/** World step that leaves a footprint through each side. */
export const OUTWARD: Readonly<Record<SocketSide, { x: number; z: number }>> = {
  N: { x: 0, z: -1 },
  E: { x: 1, z: 0 },
  S: { x: 0, z: 1 },
  W: { x: -1, z: 0 },
};

/**
 * A blueprint with a position. `origin` is the world voxel at the minimum x / z corner of the
 * ROTATED footprint; origin.y is the floor layer (feet stand at origin.y + 1).
 */
export interface PlacedPrefab {
  blueprint: PrefabBlueprint;
  origin: Vec3i;
  rotation: Rotation;
}

/** World voxel of a local blueprint cell. */
export function localToWorld(p: PlacedPrefab, x: number, y: number, z: number): Vec3i {
  const { dims } = p.blueprint;
  const c = rotateXZ(x, z, dims.x, dims.z, p.rotation);
  return { x: p.origin.x + c.x, y: p.origin.y + y, z: p.origin.z + c.z };
}

// ============================================================================ sockets

export interface WorldSocket extends PrefabSocket {
  /** Middle voxel of the opening's bottom row (a feet cell), just inside the footprint. */
  center: Vec3i;
}

export function findSocket(blueprint: PrefabBlueprint, socket: PrefabSocket | string): PrefabSocket {
  const id = typeof socket === 'string' ? socket : socket.id;
  const found = blueprint.sockets.find((s) => s.id === id);
  if (!found) throw new Error(`${blueprint.id} has no socket '${id}' (it has ${blueprint.sockets.map((s) => s.id).join(', ')})`);
  return found;
}

/** `side` faces the way the opening points in the WORLD; `offset` is along the rotated footprint. */
export function worldSocket(p: PlacedPrefab, socket: PrefabSocket | string): WorldSocket {
  const s = findSocket(p.blueprint, socket);
  const { dims } = p.blueprint;
  const c = socketColumn(s, dims.x, dims.z);
  return { ...rotateSocket(s, dims, p.rotation), center: localToWorld(p, c.x, s.y, c.z) };
}

/**
 * The opening's 3 x 4 voxels in the world. `depth` 0 is the footprint's edge layer, 1 the layer
 * behind it (inward), -1 the layer just outside, where a snapped neighbour's opening begins.
 */
export function socketCells(p: PlacedPrefab, socket: PrefabSocket | string, depth = 0): Vec3i[] {
  const s = worldSocket(p, socket);
  const out = OUTWARD[s.side];
  const alongX = out.z !== 0;
  const cells: Vec3i[] = [];
  for (let h = 0; h < s.height; h++)
    for (let t = -1; t <= 1; t++)
      cells.push({
        x: s.center.x - out.x * depth + (alongX ? t : 0),
        y: s.center.y + h,
        z: s.center.z - out.z * depth + (alongX ? 0 : t),
      });
  return cells;
}

export interface SnapPlacement {
  originX: number;
  originY: number;
  originZ: number;
  rotation: Rotation;
  /** Same three numbers as a vector, ready for `stampBlueprint`. */
  origin: Vec3i;
}

/**
 * Where `nextBlueprint` must go so that its `nextSocket` meets `anchorSocket` of an already
 * placed prefab: the footprints touch, the openings line up voxel for voxel, floors level.
 */
export function snapPlacement(
  anchor: PlacedPrefab,
  anchorSocket: PrefabSocket | string,
  nextBlueprint: PrefabBlueprint,
  nextSocket: PrefabSocket | string,
): SnapPlacement {
  const a = worldSocket(anchor, anchorSocket);
  const n = findSocket(nextBlueprint, nextSocket);
  const rotation = ((SIDES.indexOf(oppositeSide(a.side)) - SIDES.indexOf(n.side) + 4) % 4) as Rotation;
  const { dims } = nextBlueprint;
  const local = socketColumn(n, dims.x, dims.z);
  const c = rotateXZ(local.x, local.z, dims.x, dims.z, rotation);
  const out = OUTWARD[a.side];
  const origin = { x: a.center.x + out.x - c.x, y: a.center.y - n.y, z: a.center.z + out.z - c.z };
  return { originX: origin.x, originY: origin.y, originZ: origin.z, rotation, origin };
}

// ============================================================================ siting

/** Plants a new building may flatten; they never count as ground. */
const VEGETATION: ReadonlySet<number> = new Set([
  BlockId.Bamboo, BlockId.BambooLeaves, BlockId.PineTrunk, BlockId.PineLeaves, BlockId.BlossomLeaves,
]);

/** Floor height that puts the prefab on top of the highest ground under its footprint at (x, z). */
export function surfaceOriginY(world: VoxelWorld, blueprint: PrefabBlueprint, x: number, z: number, rotation: Rotation = 0): number {
  const r = rotatedDims(blueprint.dims, rotation);
  let top = 1;
  for (let dz = 0; dz < r.z; dz++)
    for (let dx = 0; dx < r.x; dx++) {
      let y = world.surfaceY(x + dx, z + dz);
      while (y > 1) {
        const id = world.getBlock(x + dx, y - 1, z + dz);
        if (SOLID[id] === 1 && !VEGETATION.has(id)) break;
        y--;
      }
      if (y > top) top = y;
    }
  return top;
}

export type StampMode = 'surface' | 'underground';

/** Why a prefab cannot go there, or null when it fits. */
export function placementProblem(world: VoxelWorld, p: PlacedPrefab, mode?: StampMode): string | null {
  const { blueprint: b, origin: o } = p;
  if (mode && b.placement !== 'both' && b.placement !== mode) return `${b.id} is a ${b.placement} prefab`;
  const r = rotatedDims(b.dims, p.rotation);
  if (![o.x, o.y, o.z].every(Number.isInteger)) return 'origin must be whole voxels';
  if (o.x < 0 || o.z < 0 || o.x + r.x > world.sizeX || o.z + r.z > world.sizeZ) return 'outside the world';
  if (o.y < 1) return 'below bedrock';
  if (o.y + b.dims.y > world.sizeY) return 'too tall for the world';
  return null;
}

// ============================================================================ stamping

export interface StampOptions {
  /** Defaults to the blueprint's own placement ('both' stamps on the surface). */
  mode?: StampMode;
  /** Surface mode: how far the foundation reaches down to find ground. Default 12. */
  skirtDepth?: number;
  /**
   * Repaint every block the stamp writes (foundation skirt included): a `PALETTE_THEMES` id, a
   * theme table, or a function of the block and its world voxel. Carved cells are never repainted.
   */
  remap?: PaletteSource;
}

/** Everything one stamp did. Keys are `world.index(x, y, z)`. */
export interface PrefabStamp extends PlacedPrefab {
  mode: StampMode;
  /** Inclusive world bounds of `voxels`. */
  min: Vec3i;
  max: Vec3i;
  /** Every block that belongs to the building (foundation skirt included). */
  voxels: Map<number, BlockId>;
  /** Cells the building keeps empty: rooms and doorways. */
  carved: number[];
  /** What the world held before, for every cell that changed. */
  previous: Map<number, BlockId>;
  /** The repaint the stamp was written with, as given: `swapBlueprint` keeps the plot in it. */
  remap?: PaletteSource;
}

function skirtBlock(x: number, y: number, z: number): BlockId {
  const h = (Math.imul(x, 374761393) ^ Math.imul(z, 668265263) ^ Math.imul(y, 1274126177)) >>> 0;
  const r = h % 10;
  return r < 5 ? BlockId.Stone : r < 8 ? BlockId.Cobble : BlockId.CobbleMossy;
}

/**
 * Write a blueprint into the world.
 *  - surface: rooms are cleared, blocks placed, and every floor voxel that hangs over a dip is
 *    carried down to the ground by a stone foundation.
 *  - underground: rooms are hollowed out of the rock and lined with the blueprint's own walls,
 *    floor and ceiling.
 * `Unchanged` cells are never touched. Throws when the prefab does not fit.
 *
 * With `opts.remap` each block is repainted before it is written, so the world, `voxels` and a
 * registry snapshot taken afterwards all hold the repainted block. A repaint may not change what
 * is solid: rooms, sockets and the foundation's reach are the same under every palette. A remap
 * that tries is refused with an error and the world is put back as it was.
 */
export function stampBlueprint(
  world: VoxelWorld,
  blueprint: PrefabBlueprint,
  origin: Vec3i,
  rotation: Rotation = 0,
  opts: StampOptions = {},
): PrefabStamp {
  const mode = opts.mode ?? (blueprint.placement === 'underground' ? 'underground' : 'surface');
  const placed: PlacedPrefab = { blueprint, origin: { x: origin.x, y: origin.y, z: origin.z }, rotation };
  const problem = placementProblem(world, placed, mode);
  if (problem) throw new RangeError(`cannot place ${blueprint.id}: ${problem}`);

  const voxels = new Map<number, BlockId>();
  const carved: number[] = [];
  const previous = new Map<number, BlockId>();
  const min = { x: Infinity, y: Infinity, z: Infinity }, max = { x: -Infinity, y: -Infinity, z: -Infinity };
  const remap = resolveRemap(opts.remap);
  const write = (x: number, y: number, z: number, block: BlockId): void => {
    let id = block;
    if (remap && block !== BlockId.Air) {
      id = remap(block, x, y, z);
      if (id === BlockId.Air || SOLID[id] !== SOLID[block]) {
        removeStamp(world, { ...placed, mode, min, max, voxels, carved, previous });
        throw new Error(`cannot place ${blueprint.id}: its palette turns ${BLOCKS[block].name} into ${BLOCKS[id]?.name ?? id} at ${x},${y},${z}, which changes collision`);
      }
    }
    const i = world.index(x, y, z);
    const old = world.getBlock(x, y, z);
    if (world.setBlock(x, y, z, id)) previous.set(i, old);
    if (id === BlockId.Air) {
      carved.push(i);
      return;
    }
    voxels.set(i, id);
    min.x = Math.min(min.x, x); min.y = Math.min(min.y, y); min.z = Math.min(min.z, z);
    max.x = Math.max(max.x, x); max.y = Math.max(max.y, y); max.z = Math.max(max.z, z);
  };

  const skirtDepth = mode === 'surface' ? (opts.skirtDepth ?? 12) : 0;
  blueprint.grid.forEach((lx, ly, lz, cell) => {
    if (cell === Unchanged) return;
    const p = localToWorld(placed, lx, ly, lz);
    write(p.x, p.y, p.z, cell === CarveAir ? BlockId.Air : (cell as BlockId));
    if (ly !== 0 || cell === CarveAir) return;
    for (let y = p.y - 1; y >= Math.max(1, p.y - skirtDepth) && !world.isSolid(p.x, y, p.z); y--) {
      write(p.x, y, p.z, skirtBlock(p.x, y, p.z));
    }
  });
  const stamp: PrefabStamp = { ...placed, mode, min, max, voxels, carved, previous };
  if (opts.remap !== undefined) stamp.remap = opts.remap;
  return stamp;
}

/**
 * Register a stamp as one repairable prefab. The registry snapshots whole boxes, so ownership
 * is trimmed to exactly the stamp's voxels: the hammer never "repairs" a hillside caught in the
 * box, and never fills a carved room back in with the mountain it was cut from.
 */
export function registerStamp(
  registry: IPrefabRegistry,
  world: VoxelWorld,
  stamp: PrefabStamp,
  name = stamp.blueprint.name,
  kind: PrefabKind = 'structure',
): PrefabInfo {
  releaseStamp(registry, world, stamp);
  const info = registry.register(name, stamp.min, stamp.max, kind);
  for (let y = info.min.y; y <= info.max.y; y++)
    for (let z = info.min.z; z <= info.max.z; z++)
      for (let x = info.min.x; x <= info.max.x; x++) {
        if (!stamp.voxels.has(world.index(x, y, z)) && registry.prefabAt(x, y, z)?.id === info.id) registry.release(x, y, z);
      }
  // Built after generation (a commission): the pristine world still has the ground this stamp
  // dug out, so the registry keeps the carved cells to stand the building up again after a reset.
  if (world.sealed && remembersCarving(registry)) registry.setCarved(info.id, stamp.carved);
  return info;
}

/** A registry that can re-apply a stamp's carved cells (`PrefabRegistry` does). */
function remembersCarving(r: IPrefabRegistry): r is IPrefabRegistry & { setCarved(prefabId: number, cells: readonly number[]): void } {
  return typeof (r as { setCarved?: unknown }).setCarved === 'function';
}

/** Give up registry ownership of every cell a stamp uses (built or carved). */
export function releaseStamp(registry: IPrefabRegistry, world: VoxelWorld, stamp: PrefabStamp): void {
  const release = (i: number): void => {
    const layer = world.sizeX * world.sizeZ;
    const y = Math.floor(i / layer), rem = i - y * layer, z = Math.floor(rem / world.sizeX);
    registry.release(rem - z * world.sizeX, y, z);
  };
  for (const i of stamp.voxels.keys()) release(i);
  for (const i of stamp.carved) release(i);
}

/** Take a building away again: every cell it changed goes back to what was there before it. */
export function removeStamp(world: VoxelWorld, stamp: PrefabStamp, registry?: IPrefabRegistry): void {
  if (registry) releaseStamp(registry, world, stamp);
  const layer = world.sizeX * world.sizeZ;
  for (const [i, id] of stamp.previous) {
    const y = Math.floor(i / layer), rem = i - y * layer, z = Math.floor(rem / world.sizeX);
    world.setBlock(rem - z * world.sizeX, y, z, id);
  }
}

/**
 * Replace a standing building with another of the same footprint, on the same plot and facing,
 * in the same palette the old one was stamped with.
 */
export function swapBlueprint(world: VoxelWorld, stamp: PrefabStamp, next: PrefabBlueprint, registry?: IPrefabRegistry): PrefabStamp {
  if (next.footprint !== stamp.blueprint.footprint) {
    throw new Error(`${next.id} (${next.footprint}) does not fit the plot of ${stamp.blueprint.id} (${stamp.blueprint.footprint})`);
  }
  const problem = placementProblem(world, { ...stamp, blueprint: next }, stamp.mode);
  if (problem) throw new RangeError(`cannot place ${next.id}: ${problem}`);
  removeStamp(world, stamp, registry);
  return stampBlueprint(world, next, stamp.origin, stamp.rotation, { mode: stamp.mode, remap: stamp.remap });
}
