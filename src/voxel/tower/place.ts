/** Snapping modules together, sealing arches, and stamping rooms and whole floors into a world. Pure logic. */
import type { IPrefabRegistry, PrefabInfo, Vec3i } from '../../types';
import { BlockId as B } from '../blocks';
import type { VoxelWorld } from '../VoxelWorld';
import { CarveAir, Unchanged, oppositeSide, rotateSide, rotatedDims, type GridCell, type LocalCell, type Rotation, type SocketSide } from '../prefabs/schema';
import { OUTWARD, registerStamp, removeStamp, type PrefabStamp } from '../prefabs/place';
import type { TowerFloor } from './assemble';
import { rotateCell, socketOpening, turnBetween, wallColumn, type TowerModule, type TowerSocket } from './schema';
import { getTowerTheme, themed, type TowerTheme, type TowerThemeId } from './themes';

// ============================================================================ snapping

/** A module with a position: `origin` is the minimum x / z corner of its ROTATED footprint and the y of its main floor layer. */
export interface PlacedTowerModule {
  module: TowerModule;
  origin: Vec3i;
  rotation: Rotation;
}

/** Local cell of a module -> cell in the space `origin` lives in. */
export function moduleToFloor(p: PlacedTowerModule, c: LocalCell): Vec3i {
  const r = rotateCell(c, p.module.dims, p.rotation);
  return { x: p.origin.x + r.x, y: p.origin.y + r.y - p.module.floorY, z: p.origin.z + r.z };
}

export function findTowerSocket(m: TowerModule, id: string): TowerSocket {
  const s = m.sockets.find((q) => q.id === id);
  if (!s) throw new Error(`${m.id} has no socket '${id}' (it has ${m.sockets.map((q) => q.id).join(', ')})`);
  return s;
}

/** Which way the opening faces once placed, and the feet cell in its middle. */
export function placedSocket(p: PlacedTowerModule, id: string): { side: SocketSide; center: Vec3i } {
  const s = findTowerSocket(p.module, id), { dims } = p.module;
  return { side: rotateSide(s.side, p.rotation), center: moduleToFloor(p, { ...wallColumn(s.side, s.offset, 0, 0, dims.x, dims.z), y: s.y }) };
}

/** The opening's cells (crown included) once placed. */
export const placedOpening = (p: PlacedTowerModule, id: string, depth = 0): Vec3i[] =>
  socketOpening(findTowerSocket(p.module, id), p.module.dims, depth).map((c) => moduleToFloor(p, c));

/** Where `next` goes so that its socket meets `anchor`'s: walls touching, openings aligned, sills level. */
export function snapModule(anchor: PlacedTowerModule, anchorSocket: string, next: TowerModule, nextSocket: string): PlacedTowerModule {
  const a = placedSocket(anchor, anchorSocket), n = findTowerSocket(next, nextSocket);
  const rotation = turnBetween(n.side, oppositeSide(a.side));
  const c = placedSocket({ module: next, origin: { x: 0, y: 0, z: 0 }, rotation }, nextSocket).center, out = OUTWARD[a.side];
  return { module: next, rotation, origin: { x: a.center.x + out.x - c.x, y: a.center.y - c.y, z: a.center.z + out.z - c.z } };
}

/** True when the two footprints share a column (height is ignored: floors never stack rooms). */
export function footprintsOverlap(a: PlacedTowerModule, b: PlacedTowerModule): boolean {
  const p = rotatedDims(a.module.dims, a.rotation), q = rotatedDims(b.module.dims, b.rotation);
  return a.origin.x < b.origin.x + q.x && b.origin.x < a.origin.x + p.x && a.origin.z < b.origin.z + q.z && b.origin.z < a.origin.z + p.z;
}

// ============================================================================ sealing

/** A walled-up arch, top row first: dressed blocks round a jade-hearted seal. */
const SEAL = ['.SRS.', 'SDDDS', 'DDGDD', 'DGJGD', 'DDGDD', 'SSSSS'] as const;
const SEAL_KEY: Readonly<Record<string, B>> = { S: B.Stone, R: B.RoofRidge, D: B.RoofSlate, G: B.GoldTrim, J: B.CobbleMossy };

/** The blocks that wall up a socket, in the module's local space and neutral palette. */
export function sealCells(m: TowerModule, socketId: string): (LocalCell & { block: B })[] {
  const s = findTowerSocket(m, socketId);
  return SEAL.flatMap((row, i) => [...row].flatMap((ch, k) => (ch === '.' ? [] : [{
    ...wallColumn(s.side, s.offset, k - 2, 0, m.dims.x, m.dims.z), y: s.y + SEAL.length - 1 - i, block: SEAL_KEY[ch],
  }])));
}

// ============================================================================ stamping

/** Everything one room's stamp did; the same record the prefab library keeps, so its registry tools apply. */
export type TowerStamp = Omit<PrefabStamp, 'blueprint'> & { name: string };

export interface TowerStampOptions {
  /** Layers of stone laid under each room's floor, so a broken paving stone shows a footing and not the void. Default 2. */
  footing?: number;
}

/** Write one box of a grid into the world. `cellAt` answers in box coordinates; y 0 is the box's lowest layer. */
function stampBox(world: VoxelWorld, name: string, min: Vec3i, size: { x: number; y: number; z: number }, cellAt: (x: number, y: number, z: number) => GridCell, footing: number, base: B, rotation: Rotation): TowerStamp {
  if (![min.x, min.y, min.z].every(Number.isInteger)) throw new RangeError(`cannot place ${name}: origin must be whole voxels`);
  if (min.x < 0 || min.z < 0 || min.x + size.x > world.sizeX || min.z + size.z > world.sizeZ || min.y < 1 || min.y + size.y > world.sizeY) {
    throw new RangeError(`cannot place ${name}: ${size.x}x${size.y}x${size.z} at ${min.x},${min.y},${min.z} leaves the world`);
  }
  const voxels = new Map<number, B>(), carved: number[] = [], previous = new Map<number, B>();
  let low = min.y;
  const write = (x: number, y: number, z: number, id: B): void => {
    const i = world.index(x, y, z), old = world.getBlock(x, y, z);
    if (world.setBlock(x, y, z, id)) previous.set(i, old);
    if (id === B.Air) carved.push(i);
    else voxels.set(i, id);
  };
  for (let y = 0; y < size.y; y++)
    for (let z = 0; z < size.z; z++)
      for (let x = 0; x < size.x; x++) {
        const cell = cellAt(x, y, z);
        if (cell === Unchanged) continue;
        write(min.x + x, min.y + y, min.z + z, cell === CarveAir ? B.Air : cell);
        if (y > 0 || cell === CarveAir) continue;
        for (let k = 1; k <= footing && min.y - k >= 1 && !world.isSolid(min.x + x, min.y - k, min.z + z); k++) {
          write(min.x + x, min.y - k, min.z + z, base);
          low = Math.min(low, min.y - k);
        }
      }
  return {
    name, origin: { ...min }, rotation, mode: 'underground',
    min: { x: min.x, y: low, z: min.z }, max: { x: min.x + size.x - 1, y: min.y + size.y - 1, z: min.z + size.z - 1 },
    voxels, carved, previous,
  };
}

/** Stamp a single module. Sockets listed in `open` stay open; every other one is walled up (default: all open). */
export function stampTowerModule(
  world: VoxelWorld, placed: PlacedTowerModule, theme: TowerThemeId | TowerTheme, open: readonly string[] = placed.module.sockets.map((s) => s.id), opts: TowerStampOptions = {},
): TowerStamp {
  const t = typeof theme === 'string' ? getTowerTheme(theme) : theme, { module: m, origin, rotation } = placed;
  const size = rotatedDims(m.dims, rotation), layers = m.floorY + m.dims.y;
  const cells = new Uint8Array(size.x * size.z * layers);
  const put = (c: LocalCell, id: GridCell): void => {
    const p = rotateCell(c, m.dims, rotation);
    cells[p.x + size.x * (p.z + size.z * p.y)] = themed(id, t);
  };
  m.grid.forEach((x, y, z, c) => put({ x, y, z }, c));
  for (const s of m.sockets) if (!open.includes(s.id)) for (const c of sealCells(m, s.id)) put(c, c.block);
  return stampBox(world, m.name, { x: origin.x, y: origin.y - m.floorY, z: origin.z }, { x: size.x, y: layers, z: size.z },
    (x, y, z) => cells[x + size.x * (z + size.z * y)], opts.footing ?? 2, themed(B.Stone, t) as B, rotation);
}

export interface TowerFloorStamp {
  floor: TowerFloor;
  /** World position of the floor's (0, 0, 0). Add it to any of the floor's anchors. */
  origin: Vec3i;
  /** One stamp per room, in `floor.rooms` order. */
  rooms: readonly TowerStamp[];
}

/** Stamp an assembled floor. `origin` is where the floor grid's (0, 0, 0) goes; leave room below it for the footing. */
export function stampTowerFloor(world: VoxelWorld, floor: TowerFloor, origin: Vec3i, opts: TowerStampOptions = {}): TowerFloorStamp {
  const base = themed(B.Stone, getTowerTheme(floor.theme)) as B, g = floor.grid;
  if (origin.x < 0 || origin.z < 0 || origin.y < 1 || origin.x + g.w > world.sizeX || origin.z + g.d > world.sizeZ || origin.y + g.h > world.sizeY) {
    throw new RangeError(`cannot place tower floor ${floor.floorNum}: ${g.w}x${g.h}x${g.d} at ${origin.x},${origin.y},${origin.z} leaves the world`);
  }
  const rooms = floor.rooms.map((r) => {
    const size = rotatedDims(r.module.dims, r.rotation), y0 = r.origin.y - r.module.floorY;
    return stampBox(world, `Tower Floor ${floor.floorNum} - ${r.index + 1} ${r.module.name}`, { x: origin.x + r.origin.x, y: origin.y + y0, z: origin.z + r.origin.z },
      { x: size.x, y: r.module.floorY + r.module.dims.y, z: size.z }, (x, y, z) => g.get(r.origin.x + x, y0 + y, r.origin.z + z), opts.footing ?? 2, base, r.rotation);
  });
  return { floor, origin: { ...origin }, rooms };
}

// The registry helpers read a stamp's name, bounds and voxel tables, never its blueprint's footprint.
const asPrefabStamp = (s: TowerStamp): PrefabStamp => s as unknown as PrefabStamp;

/** Register every room as a repairable prefab of its own. */
export function registerTowerStamps(registry: IPrefabRegistry, world: VoxelWorld, stamps: readonly TowerStamp[]): PrefabInfo[] {
  return stamps.map((s) => registerStamp(registry, world, asPrefabStamp(s), s.name));
}

/** Put back everything the stamps changed, last one first. */
export function removeTowerStamps(world: VoxelWorld, stamps: readonly TowerStamp[], registry?: IPrefabRegistry): void {
  for (let i = stamps.length - 1; i >= 0; i--) removeStamp(world, asPrefabStamp(stamps[i]), registry);
}
