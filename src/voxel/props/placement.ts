/**
 * Where a placed prop sits in the world. Pure: shared by the renderer, the shatter helper and
 * whoever needs collision boxes.
 */
import { MICRO, type Dims, type MicroPropDef } from './schema';

/** Quarter turns CLOCKWISE seen from above, the same convention as the town prefabs. */
export type PropRotation = 0 | 1 | 2 | 3;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/**
 * One prop in the world. x / z are the minimum corner of its (rotated) voxel footprint, which it
 * is centred in; y is the height of its lowest sub-voxel (the floor surface it stands on).
 */
export interface PlacedProp {
  propId: string;
  x: number;
  y: number;
  z: number;
  rot?: PropRotation;
  /** A key of the definition's `variants`, e.g. 'open' for the treasury chest. */
  variant?: string;
}

export interface Bounds {
  min: Vec3;
  max: Vec3;
}

/** cos / sin of a clockwise quarter turn: (x, z) -> (x*c - z*s, x*s + z*c). */
const COS = [1, 0, -1, 0] as const;
const SIN = [0, 1, 0, -1] as const;

export const propDims = (def: MicroPropDef, variant?: string): Dims => {
  const dims = variant === undefined ? def.dims : def.variants?.[variant]?.dims;
  if (!dims) throw new Error(`prop '${def.id}' has no variant '${variant}'`);
  return dims;
};

/** World voxels occupied on the floor once rotated. */
export function rotatedFootprint(def: MicroPropDef, rot: PropRotation = 0): { w: number; d: number } {
  const { w, d } = def.footprintVoxels;
  return rot % 2 === 0 ? { w, d } : { w: d, d: w };
}

/** World position of the prop's base centre, the point it rotates about. */
export function propPivot(def: MicroPropDef, p: PlacedProp): Vec3 {
  const { w, d } = rotatedFootprint(def, p.rot);
  return { x: p.x + w / 2, y: p.y, z: p.z + d / 2 };
}

/** Grid-space point (in sub-voxels) -> world. */
export function propToWorld(def: MicroPropDef, p: PlacedProp, gx: number, gy: number, gz: number): Vec3 {
  const dims = propDims(def, p.variant), pivot = propPivot(def, p), r = p.rot ?? 0;
  const lx = (gx - dims.x / 2) * MICRO, lz = (gz - dims.z / 2) * MICRO;
  return { x: pivot.x + lx * COS[r] - lz * SIN[r], y: pivot.y + gy * MICRO, z: pivot.z + lx * SIN[r] + lz * COS[r] };
}

/** World-space box around the prop, for collision and quick rejection. */
export function propBounds(def: MicroPropDef, p: PlacedProp): Bounds {
  const dims = propDims(def, p.variant), pivot = propPivot(def, p), flip = (p.rot ?? 0) % 2 === 1;
  const hx = ((flip ? dims.z : dims.x) * MICRO) / 2, hz = ((flip ? dims.x : dims.z) * MICRO) / 2;
  return {
    min: { x: pivot.x - hx, y: pivot.y, z: pivot.z - hz },
    max: { x: pivot.x + hx, y: pivot.y + dims.y * MICRO, z: pivot.z + hz },
  };
}

/** The y to place a ceiling-mounted prop at so its top meets the underside of the ceiling. */
export const hangingY = (def: MicroPropDef, ceilingY: number): number => ceilingY - def.dims.y * MICRO;
