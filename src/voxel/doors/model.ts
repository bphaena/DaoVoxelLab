/**
 * How a door moves and what it blocks, as the door field needs it. Pure.
 *
 * The weapon-and-door art pack supplies a model (`PACK.doors()`); `BUILTIN_DOORS` is the plain
 * stand-in used when there is no pack: the same three swings and a chain of boxes along each leaf.
 * Both follow one convention: an opening is ONE angle, 0 (shut) .. `max`; both leaves hinge on the
 * wall's inner face and swing inwards, away from the door's front.
 */
import type { MicroDebris } from '../props/shatter';
import type { DoorAt, DoorSize, DoorStyle } from './doorways';

export type SwingStyle = 'open' | 'shut' | 'kick';

export interface Point {
  x: number;
  y: number;
  z: number;
}
export interface Box {
  min: Point;
  max: Point;
}

export interface DoorModel {
  /** Kicked right round, and where a door opened by hand rests. Radians. */
  readonly max: number;
  readonly rest: number;
  /** Seconds until each swing has settled. */
  readonly time: Readonly<Record<SwingStyle, number>>;
  /** Angle `t` seconds after the door started moving from `from`. */
  swing(t: number, style: SwingStyle, from: number): number;
  /** World boxes hugging both leaves at an angle. */
  boxes(style: DoorStyle, size: DoorSize, at: DoorAt, angle: number): Box[];
  /** Coloured splinters of the door blown apart at an angle; [] = use the prop's own pieces. */
  shatter(style: DoorStyle, size: DoorSize, at: DoorAt, angle: number, center?: Point, seed?: number): MicroDebris[];
}

export const DOOR_DIMS: Readonly<Record<DoorSize, { width: number; height: number }>> = { '3x4': { width: 3, height: 4 }, '4x5': { width: 4, height: 5 } };

const COS = [1, 0, -1, 0] as const, SIN = [0, 1, 0, -1] as const;

/** Middle of the sill, world. */
export function doorCenter(size: DoorSize, at: DoorAt, out: Point = { x: 0, y: 0, z: 0 }): Point {
  const w = DOOR_DIMS[size].width, across = at.rot % 2 === 1;
  out.x = at.x + (across ? 0.5 : w / 2);
  out.y = at.y;
  out.z = at.z + (across ? w / 2 : 0.5);
  return out;
}

/** Unit vector out of the door's front (rot 0: +Z), world XZ. */
export const doorFront = (at: DoorAt): { x: number; z: number } => ({ x: -SIN[at.rot], z: COS[at.rot] });

const clamp01 = (v: number): number => (v > 0 ? Math.min(v, 1) : 0);
const MAX = (110 * Math.PI) / 180, REST = (95 * Math.PI) / 180;
const TIME: Readonly<Record<SwingStyle, number>> = { open: 0.7, shut: 0.6, kick: 1.1 };

/** A chain of `slices` boxes along each leaf of a `thickness` slab hinged at the inner face. */
export function leafBoxes(size: DoorSize, at: DoorAt, angle: number, thickness: number, slices = 6): Box[] {
  const { width, height } = DOOR_DIMS[size], o = doorCenter(size, at), r = at.rot, half = width / 2, out: Box[] = [];
  for (const dir of [1, -1]) {
    // Left leaf hinges at -half and reaches +x; the right leaf mirrors it.
    const yaw = dir * angle, c = Math.cos(yaw), s = Math.sin(yaw);
    for (let i = 0; i < slices; i++) {
      const box: Box = { min: { x: Infinity, y: at.y, z: Infinity }, max: { x: -Infinity, y: at.y + height, z: -Infinity } };
      for (const u of [i / slices, (i + 1) / slices]) for (const lz of [0, thickness]) {
        const lx = dir * u * half, x = -dir * half + lx * c + lz * s, z = -0.5 - lx * s + lz * c;
        const wx = o.x + x * COS[r] - z * SIN[r], wz = o.z + x * SIN[r] + z * COS[r];
        box.min.x = Math.min(box.min.x, wx); box.max.x = Math.max(box.max.x, wx);
        box.min.z = Math.min(box.min.z, wz); box.max.z = Math.max(box.max.z, wz);
      }
      out.push(box);
    }
  }
  return out;
}

export const BUILTIN_DOORS: DoorModel = {
  max: MAX,
  rest: REST,
  time: TIME,
  swing(t, style, from) {
    const k = clamp01(t / TIME[style]), to = style === 'shut' ? 0 : style === 'kick' ? MAX : Math.max(from, REST);
    if (k === 1) return to;
    const share = style === 'kick' ? 1 - Math.abs(Math.exp(-6 * k) * Math.cos(4.5 * Math.PI * k)) : k * k * (3 - 2 * k);
    return from + (to - from) * share;
  },
  boxes: (_style, size, at, angle) => leafBoxes(size, at, angle, 0.2),
  shatter: () => [],
};
