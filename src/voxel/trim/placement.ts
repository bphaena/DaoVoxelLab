/**
 * Where a piece of trim hangs in the world. Pure: no three.js, no world access.
 *
 * Conventions are the prefabs' and doors': +x is east, +z is south, and turns count CLOCKWISE seen
 * from above, so a piece at rest faces south.
 */
import { CELL, sculptBone, type BoneDef } from '../entities/schema';
import type { TrimPiece } from './schema';

/** The side of the wall the piece hangs on, which is also where its front looks. */
export type Facing = 'N' | 'E' | 'S' | 'W';
export const FACINGS = ['S', 'W', 'N', 'E'] as const;

export interface Point {
  x: number;
  y: number;
  z: number;
}
export interface Box {
  min: Point;
  max: Point;
}

const COS = [1, 0, -1, 0] as const, SIN = [0, 1, 0, -1] as const;

/** A point, or a direction, of a piece turned to face `facing`. */
function turn(facing: Facing, x: number, z: number): { x: number; z: number } {
  const r = FACINGS.indexOf(facing);
  // `+ 0` turns -0 into 0.
  return { x: x * COS[r] - z * SIN[r] + 0, z: x * SIN[r] + z * COS[r] + 0 };
}

export interface WallMount {
  facing: Facing;
  /** Position of the piece's root: the bottom middle of its span, on the wall's surface. */
  position: Point;
  /** The root's `rotation.y`, radians. */
  yaw: number;
  /** Unit vector out of the wall. */
  normal: Point;
  /** World box around the piece at rest. */
  bounds: Box;
  /** Lowest corners of the wall voxels behind its span, for "is there still a wall here?". */
  voxels: Point[];
}

/** Every mesh corner of a bone tree at rest, in the piece's own space (wall surface = z 0). */
function corners(bones: readonly BoneDef[], visit: (x: number, y: number, z: number) => void): void {
  type Frame = { m: number[]; t: number[] };
  const frames = new Map<string, Frame>();
  for (const b of bones) {
    const [a, c, e] = b.rest ?? [0, 0, 0], ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(c), sb = Math.sin(c), cc = Math.cos(e), sc = Math.sin(e);
    // Rx * Ry * Rz, the matrix of three's default 'XYZ' Euler order.
    const own = [cb * cc, -cb * sc, sb, ca * sc + sa * cc * sb, ca * cc - sa * sb * sc, -sa * cb, sa * sc - ca * cc * sb, sa * cc + ca * sb * sc, ca * cb];
    const up = b.parent === undefined ? undefined : frames.get(b.parent);
    if (b.parent !== undefined && !up) throw new Error(`bone '${b.id}' comes before its parent '${b.parent}'`);
    const m = up ? own.map((_, i) => { const r = Math.floor(i / 3) * 3, k = i % 3; return up.m[r] * own[k] + up.m[r + 1] * own[k + 3] + up.m[r + 2] * own[k + 6]; }) : own;
    const at = (f: Frame, x: number, y: number, z: number): number[] => [0, 3, 6].map((r, i) => f.m[r] * x + f.m[r + 1] * y + f.m[r + 2] * z + f.t[i]);
    const frame: Frame = { m, t: up ? at(up, ...b.at) : [...b.at] };
    frames.set(b.id, frame);
    const s = sculptBone(b);
    if (!s) continue;
    const off = [s.oddX ? 0.5 : 0, s.oddY ? 0.5 : 0, s.oddZ ? 0.5 : 0], shift = b.shift ?? [0, 0, 0], scale = b.scale ?? [1, 1, 1];
    s.forEach((x, y, z) => {
      for (let n = 0; n < 8; n++) {
        const p = [x + (n & 1), y + ((n >> 1) & 1), z + (n >> 2)].map((v, i) => (v - off[i] + shift[i]) * CELL * scale[i]);
        const w = at(frame, p[0], p[1], p[2]);
        visit(w[0], w[1], w[2]);
      }
    });
  }
}

const boundsCache = new WeakMap<TrimPiece, Box>();
/** The piece's box at rest in its own space. `min.z` is 0: that is what sits on the wall. */
export function trimBounds(piece: TrimPiece): Box {
  let box = boundsCache.get(piece);
  if (!box) {
    const min = { x: Infinity, y: Infinity, z: Infinity }, max = { x: -Infinity, y: -Infinity, z: -Infinity };
    corners(piece.bones, (x, y, z) => {
      min.x = Math.min(min.x, x); min.y = Math.min(min.y, y); min.z = Math.min(min.z, z);
      max.x = Math.max(max.x, x); max.y = Math.max(max.y, y); max.z = Math.max(max.z, z);
    });
    boundsCache.set(piece, (box = { min, max }));
  }
  return box;
}

/**
 * Hang a piece on a wall.
 *
 * `wallPos` is the lowest corner of the WALL VOXELS behind the piece: the span runs from there along
 * +x on north and south faces, along +z on east and west ones, and upwards. Nothing has to be added
 * for the side: on a 'S' face the piece lands on the wall's z + 1 plane, on a 'N' face on its z plane.
 * Fractions are fine (y + 0.5 raises a sign by half a voxel).
 *
 * The railing stands on a floor instead: give the voxel it should stand IN FRONT of.
 */
export function attachToWall(piece: TrimPiece, wallPos: Point, facing: Facing): WallMount {
  const r = FACINGS.indexOf(facing);
  if (r < 0) throw new Error(`unknown facing '${facing}'`);
  if (![wallPos.x, wallPos.y, wallPos.z].every(Number.isFinite)) throw new Error(`bad wall position ${wallPos.x},${wallPos.y},${wallPos.z}`);
  const { w, h } = piece.span, across = r % 2 === 1, n = turn(facing, 0, 1);
  const position = {
    x: wallPos.x + (across ? 0.5 + n.x / 2 : w / 2),
    y: wallPos.y,
    z: wallPos.z + (across ? w / 2 : 0.5 + n.z / 2),
  };
  const b = trimBounds(piece), p = turn(facing, b.min.x, b.min.z), q = turn(facing, b.max.x, b.max.z);
  const voxels: Point[] = [];
  for (let y = 0; y < h; y++) for (let i = 0; i < w; i++) voxels.push({ x: wallPos.x + (across ? 0 : i), y: wallPos.y + y, z: wallPos.z + (across ? i : 0) });
  return {
    facing,
    position,
    yaw: r === 0 ? 0 : (-r * Math.PI) / 2,
    normal: { x: n.x, y: 0, z: n.z },
    bounds: {
      min: { x: position.x + Math.min(p.x, q.x), y: position.y + b.min.y, z: position.z + Math.min(p.z, q.z) },
      max: { x: position.x + Math.max(p.x, q.x), y: position.y + b.max.y, z: position.z + Math.max(p.z, q.z) },
    },
    voxels,
  };
}

/** A point of the piece's own space -> world. */
export function mountToWorld(mount: WallMount, x: number, y: number, z: number): Point {
  const p = turn(mount.facing, x, z);
  return { x: mount.position.x + p.x, y: mount.position.y + y, z: mount.position.z + p.z };
}
