/**
 * How doors move, block and break. Pure: no three.js, no clock, no unseeded randomness.
 *
 * An opening is measured by one angle, 0 (shut) .. MAX_SWING; both leaves swing inwards, away from
 * the front, and mirror each other.
 */
import { CELL, hash, sculptBone } from '../entities/schema';
import type { MicroDebris } from '../props/shatter';
import { HINGE_Z, LEAF_SIDES, type DoorDef, type LeafSide } from './doors';

/** Kicked right round, and where a door opened by hand comes to rest. Radians. */
export const MAX_SWING = (110 * Math.PI) / 180;
export const OPEN_SWING = (95 * Math.PI) / 180;

const clamp01 = (v: number): number => (v > 0 ? Math.min(v, 1) : 0);

/** Angle of a door that is `amount` (0..1) open. Out-of-range and NaN amounts are clamped. */
export const openAngle = (amount: number): number => clamp01(amount) * MAX_SWING;

export type SwingStyle = 'open' | 'shut' | 'kick';
/** Seconds until the swing has settled. */
export const SWING_TIME: Readonly<Record<SwingStyle, number>> = { open: 0.7, shut: 0.6, kick: 1.1 };

/**
 * Angle `t` seconds after the door started to move from the angle `from`. 'open' (E) eases to
 * OPEN_SWING, 'shut' eases back to 0; 'kick' slams to MAX_SWING and rebounds off the stop a few times.
 * A door already wider than OPEN_SWING is not pulled in by 'open'.
 */
export function swingAngle(t: number, style: SwingStyle, from = style === 'shut' ? OPEN_SWING : 0): number {
  const k = clamp01(t / SWING_TIME[style]), to = style === 'shut' ? 0 : style === 'kick' ? MAX_SWING : Math.max(from, OPEN_SWING);
  if (k === 1) return to;
  const share = style === 'kick' ? 1 - Math.abs(Math.exp(-6 * k) * Math.cos(4.5 * Math.PI * k)) : k * k * (3 - 2 * k);
  return from + (to - from) * share;
}

/** The leaf object's `rotation.y` at an opening angle. */
export const leafYaw = (side: LeafSide, angle: number): number => (side === 'left' ? angle : -angle);

// ============================================================================ in the world

export interface Point {
  x: number;
  y: number;
  z: number;
}
export interface Box {
  min: Point;
  max: Point;
}

/**
 * Where a door stands: the lowest corner of its doorway's voxels (width x height x 1 thick at rot 0).
 * `rot` counts quarter turns CLOCKWISE seen from above, as for props and prefabs; at 0 the front
 * faces +Z.
 */
export interface DoorPlacement {
  x: number;
  y: number;
  z: number;
  rot?: 0 | 1 | 2 | 3;
}

const COS = [1, 0, -1, 0] as const, SIN = [0, 1, 0, -1] as const;

/** Middle of the doorway's sill: the door object's position. Its `rotation.y` is `doorYaw(at)`. */
export function doorOrigin(def: DoorDef, at: DoorPlacement): Point {
  const across = (at.rot ?? 0) % 2 === 1;
  return { x: at.x + (across ? 0.5 : def.width / 2), y: at.y, z: at.z + (across ? def.width / 2 : 0.5) };
}
export const doorYaw = (at: DoorPlacement): number => ((at.rot ?? 0) === 0 ? 0 : (-at.rot! * Math.PI) / 2);

/** A point of a leaf (world units from its hinge pivot) -> world, with the door open by `angle`. */
export function leafToWorld(def: DoorDef, at: DoorPlacement, side: LeafSide, angle: number, lx: number, ly: number, lz: number): Point {
  const yaw = leafYaw(side, angle), c = Math.cos(yaw), s = Math.sin(yaw), r = at.rot ?? 0, o = doorOrigin(def, at);
  const x = (side === 'left' ? -def.width / 2 : def.width / 2) + lx * c + lz * s, z = HINGE_Z - lx * s + lz * c;
  return { x: o.x + x * COS[r] - z * SIN[r], y: o.y + ly, z: o.z + x * SIN[r] + z * COS[r] };
}

/**
 * World-axis box around one leaf's slab. Half open, a whole leaf's box covers far more than the leaf:
 * pass a `slice` of the leaf (shares of its width, 0 = hinge, 1 = meeting edge) or use `collisionBoxes`.
 */
export function collisionBox(def: DoorDef, at: DoorPlacement, side: LeafSide, angle: number, slice: readonly [number, number] = [0, 1]): Box {
  const w = def.width / 2, dir = side === 'left' ? 1 : -1;
  const box: Box = { min: { x: Infinity, y: at.y, z: Infinity }, max: { x: -Infinity, y: at.y + def.height, z: -Infinity } };
  for (const u of slice) for (const lz of [0, def.thickness]) {
    const p = leafToWorld(def, at, side, angle, dir * u * w, 0, lz);
    box.min.x = Math.min(box.min.x, p.x); box.max.x = Math.max(box.max.x, p.x);
    box.min.z = Math.min(box.min.z, p.z); box.max.z = Math.max(box.max.z, p.z);
  }
  return box;
}

/** Both leaves as a chain of small boxes that hug them at any angle. */
export function collisionBoxes(def: DoorDef, at: DoorPlacement, angle: number, slices = 6): Box[] {
  return LEAF_SIDES.flatMap((side) => Array.from({ length: slices }, (_, i) => collisionBox(def, at, side, angle, [i / slices, (i + 1) / slices])));
}

/** Free width between the leaves in the plane of the wall, world units. */
export function clearWidth(def: DoorDef, angle: number): number {
  const a = Math.min(Math.max(angle, 0), Math.PI / 2);
  return Math.max(0, def.width - 2 * ((def.width / 2) * Math.cos(a) + def.thickness * Math.sin(a)));
}

// ============================================================================ breaking

export interface DoorShatterOptions {
  /** Heart of the blast, world. Default: a step in front of the middle of the door. */
  center?: Point;
  /** Speed of the pieces next to the blast, world units per second. Default 9. */
  force?: number;
  /** Pieces per leaf. Default 72. */
  pieces?: number;
  seed?: number;
}

/** Edge of a flying splinter: three cells, small beside a quarter-voxel prop piece but still readable. */
export const SPLINTER = 3 * CELL;

interface Chip { x: number; y: number; z: number; color: number; glow: number }
const chipCache = new WeakMap<DoorDef, Record<LeafSide, Chip[]>>();

/** The leaf's outer cells in hinge-pivot cell coordinates. Built once per door kind. */
function chips(def: DoorDef, side: LeafSide): Chip[] {
  let both = chipCache.get(def);
  if (!both) {
    const shell = (which: LeafSide): Chip[] => {
      const s = sculptBone(def.leaves[which])!, out: Chip[] = [];
      s.forEach((x, y, z, c) => { if (!s.has(x, y, z + 1) || !s.has(x, y, z - 1)) out.push({ x, y, z, ...c }); });
      // By height, then along the leaf: an even sample then covers the whole door.
      return out.sort((a, b) => a.y - b.y || a.x - b.x || a.z - b.z);
    };
    chipCache.set(def, (both = { left: shell('left'), right: shell('right') }));
  }
  return both[side];
}

/**
 * The coloured splinters of a door blown to pieces while open by `angle`. Same `MicroDebris` records
 * as broken furniture: hand them to `MicroDebrisPool.spawn` or move them with `stepDebris`. Only a
 * blast that carves voxels should call this; a kick just swings the door.
 */
export function shatterDoor(def: DoorDef, at: DoorPlacement, angle = 0, options: DoorShatterOptions = {}): MicroDebris[] {
  const { force = 9, pieces = 72, seed = 1 } = options, r = at.rot ?? 0, o = doorOrigin(def, at);
  const c = options.center ?? { x: o.x - SIN[r] * 1.2, y: o.y + def.height * 0.4, z: o.z + COS[r] * 1.2 };
  const out: MicroDebris[] = [];
  LEAF_SIDES.forEach((side, n) => {
    const all = chips(def, side), count = Math.min(all.length, Math.max(0, Math.floor(pieces)));
    for (let k = 0; k < count; k++) {
      const v = all[Math.floor(((k + hash(k, n, seed, 3)) * all.length) / count)];
      const rnd = (i: number): number => hash(v.x, v.y, v.z, seed * 31 + i);
      const position = leafToWorld(def, at, side, angle, (v.x + 0.5) * CELL, (v.y + 0.5) * CELL, (v.z + 0.5) * CELL);
      const dx = position.x - c.x, dy = position.y - c.y, dz = position.z - c.z, d = Math.max(0.2, Math.hypot(dx, dy, dz));
      const speed = (force * (0.7 + 0.6 * rnd(1))) / (1 + 0.25 * d);
      out.push({
        position,
        velocity: {
          x: (dx / d) * speed + (rnd(2) - 0.5) * force * 0.3,
          y: (dy / d) * speed * 0.6 + force * (0.15 + 0.25 * rnd(3)),
          z: (dz / d) * speed + (rnd(4) - 0.5) * force * 0.3,
        },
        rotation: { x: rnd(5) * Math.PI, y: rnd(6) * Math.PI, z: rnd(7) * Math.PI },
        spin: { x: (rnd(8) - 0.5) * 18, y: (rnd(9) - 0.5) * 18, z: (rnd(10) - 0.5) * 18 },
        size: SPLINTER * (0.7 + 0.6 * rnd(11)),
        color: v.color,
        glow: v.glow,
        life: 2.2 + rnd(12) * 1.6,
      });
    }
  });
  return out;
}
