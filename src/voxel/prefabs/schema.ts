/**
 * Prefab schema — standardized footprints, sockets and the pure voxel grid every
 * blueprint is authored into. Pure data (no three.js, no DOM), safe in Vitest and workers.
 *
 * LOCAL blueprint space: x in [0, dims.x), z in [0, dims.z), +X east, +Z south (same axes as
 * the world). y = 0 is the FLOOR layer (the block you stand on), so feet are at y = 1 and
 * a standard 3 x 4 doorway occupies y = 1..4.
 *
 * Rotation r is a number of quarter turns CLOCKWISE seen from above: r = 1 turns the north
 * side to face east.
 */
import { BLOCK_COUNT, BlockId } from '../blocks';

// ============================================================================ footprints

export type FootprintId = 'S_SQ' | 'S_RECT' | 'M_SQ' | 'M_RECT' | 'L_SQ' | 'L_RECT' | 'XL_SQ' | 'XL_RECT';

export interface Footprint {
  id: FootprintId;
  /** Extent along local X / Z at rotation 0. All extents are odd, so every side has a middle voxel. */
  w: number;
  d: number;
}

export const FOOTPRINTS: Readonly<Record<FootprintId, Footprint>> = {
  S_SQ: { id: 'S_SQ', w: 9, d: 9 },
  S_RECT: { id: 'S_RECT', w: 11, d: 7 },
  M_SQ: { id: 'M_SQ', w: 15, d: 15 },
  M_RECT: { id: 'M_RECT', w: 19, d: 13 },
  L_SQ: { id: 'L_SQ', w: 23, d: 23 },
  L_RECT: { id: 'L_RECT', w: 27, d: 17 },
  // Great halls: room for a 6-high ceiling over a floor wider than any L plot.
  XL_SQ: { id: 'XL_SQ', w: 31, d: 31 },
  XL_RECT: { id: 'XL_RECT', w: 35, d: 23 },
};

// ============================================================================ sockets

export type SocketSide = 'N' | 'E' | 'S' | 'W';
export type SocketKind = 'door' | 'corridor' | 'arch';
export type Rotation = 0 | 1 | 2 | 3;

export const ROTATIONS: readonly Rotation[] = [0, 1, 2, 3];
/** Clockwise from north, so `(index + rotation) % 4` is the rotated side. */
export const SIDES: readonly SocketSide[] = ['N', 'E', 'S', 'W'];
export const SOCKET_WIDTH = 3;
export const SOCKET_HEIGHT = 4;

/** A standard opening on the footprint's edge. Two sockets of facing prefabs meet flush. */
export interface PrefabSocket {
  id: string;
  side: SocketSide;
  /** Coordinate of the opening's CENTRE voxel along the side (local x for N/S, local z for E/W). */
  offset: number;
  /** Feet height: the opening is clear for y .. y + height - 1 and solid at y - 1. */
  y: number;
  width: 3;
  height: 4;
  kind: SocketKind;
}

export function socket(side: SocketSide, offset: number, kind: SocketKind = 'door', y = 1): PrefabSocket {
  return { id: `${side}${offset}`, side, offset, y, width: SOCKET_WIDTH, height: SOCKET_HEIGHT, kind };
}

// ============================================================================ grid

/** Grid codes beyond the block palette. */
export const Unchanged = 255;
export const CarveAir = 254;
/** What one grid cell can hold: a block to place, `CarveAir`, or `Unchanged`. */
export type GridCell = number;

/**
 * Voxels of one blueprint. Every cell is a solid block to place, `CarveAir` (must be empty:
 * rooms, doorways) or `Unchanged` (exterior: whatever the world already has stays).
 * Writes outside the declared footprint throw, so a blueprint cannot leave its plot.
 */
export class BlueprintGrid {
  readonly cells: Uint8Array;

  constructor(readonly w: number, readonly h: number, readonly d: number) {
    this.cells = new Uint8Array(w * h * d).fill(Unchanged);
  }

  inside(x: number, y: number, z: number): boolean {
    return x >= 0 && y >= 0 && z >= 0 && x < this.w && y < this.h && z < this.d;
  }

  index(x: number, y: number, z: number): number {
    return x + z * this.w + y * this.w * this.d;
  }

  /** Cells outside the grid read as `Unchanged`. */
  get(x: number, y: number, z: number): GridCell {
    return this.inside(x, y, z) ? this.cells[this.index(x, y, z)] : Unchanged;
  }

  /** `BlockId.Air` is stored as `CarveAir`: an author who writes air means "keep this empty". */
  set(x: number, y: number, z: number, cell: GridCell): void {
    if (!this.inside(x, y, z)) {
      throw new RangeError(`blueprint write at ${x},${y},${z} leaves the ${this.w}x${this.h}x${this.d} grid`);
    }
    if (cell === BlockId.Air) cell = CarveAir;
    if (cell !== Unchanged && cell !== CarveAir && !(cell > 0 && cell < BLOCK_COUNT)) {
      throw new RangeError(`unknown block id ${cell} at ${x},${y},${z}`);
    }
    this.cells[this.index(x, y, z)] = cell;
  }

  /** True when the cell holds a block (water and foliage included). */
  isBlock(x: number, y: number, z: number): boolean {
    return this.get(x, y, z) < CarveAir;
  }

  forEach(fn: (x: number, y: number, z: number, cell: GridCell) => void): void {
    let i = 0;
    for (let y = 0; y < this.h; y++)
      for (let z = 0; z < this.d; z++) for (let x = 0; x < this.w; x++, i++) fn(x, y, z, this.cells[i]);
  }
}

// ============================================================================ blueprint

export type PrefabPlacement = 'surface' | 'underground' | 'both';
export type PrefabCategory = 'home' | 'workshop' | 'civic' | 'defense' | 'sect' | 'underground' | 'palace' | 'bandit';

export interface MaterialCost {
  wood: number;
  stone: number;
  iron: number;
}

export interface LocalCell {
  x: number;
  y: number;
  z: number;
}

/** A standable feet cell with a meaning: where an NPC works, sleeps, sits, or a prisoner waits. */
export interface PrefabSpot extends LocalCell {
  name: string;
  /**
   * `open` spots can be walked to from every socket. `locked` spots are shut in by the
   * building itself (a jail cell) until a fixture is opened or blown up.
   */
  access: 'open' | 'locked';
}

/** A named inclusive box of voxels gameplay may toggle or watch (cell gate, treasure chest). */
export interface PrefabFixture {
  name: string;
  min: LocalCell;
  max: LocalCell;
}

export interface PrefabBlueprint {
  id: string;
  name: string;
  footprint: FootprintId;
  /** Full extents in voxels; x and z always equal the footprint. */
  dims: { x: number; y: number; z: number };
  placement: PrefabPlacement;
  category: PrefabCategory;
  sockets: readonly PrefabSocket[];
  materialCost: MaterialCost;
  spots: readonly PrefabSpot[];
  fixtures: readonly PrefabFixture[];
  /** Ids of catalog prefabs that fit the same plot (same footprint, compatible placement). */
  swappableWith: readonly string[];
  grid: BlueprintGrid;
}

// ============================================================================ rotation

export function rotatedDims(dims: { x: number; z: number }, r: Rotation): { x: number; z: number } {
  return r % 2 === 0 ? { x: dims.x, z: dims.z } : { x: dims.z, z: dims.x };
}

/** Rotate a local column of a `w` x `d` footprint; the result is local to the rotated footprint. */
export function rotateXZ(x: number, z: number, w: number, d: number, r: Rotation): { x: number; z: number } {
  switch (r) {
    case 0: return { x, z };
    case 1: return { x: d - 1 - z, z: x };
    case 2: return { x: w - 1 - x, z: d - 1 - z };
    case 3: return { x: z, z: w - 1 - x };
  }
}

export function rotateSide(side: SocketSide, r: Rotation): SocketSide {
  return SIDES[(SIDES.indexOf(side) + r) % 4];
}

export function oppositeSide(side: SocketSide): SocketSide {
  return rotateSide(side, 2);
}

/** Centre column of a socket opening, on the footprint's edge. */
export function socketColumn(s: PrefabSocket, w: number, d: number): { x: number; z: number } {
  switch (s.side) {
    case 'N': return { x: s.offset, z: 0 };
    case 'S': return { x: s.offset, z: d - 1 };
    case 'W': return { x: 0, z: s.offset };
    case 'E': return { x: w - 1, z: s.offset };
  }
}

/** The socket as it sits on the rotated footprint (same id, kind and height). */
export function rotateSocket(s: PrefabSocket, dims: { x: number; z: number }, r: Rotation): PrefabSocket {
  const c = socketColumn(s, dims.x, dims.z);
  const p = rotateXZ(c.x, c.z, dims.x, dims.z, r);
  const side = rotateSide(s.side, r);
  return { ...s, side, offset: side === 'N' || side === 'S' ? p.x : p.z };
}
