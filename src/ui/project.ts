/**
 * World -> screen projection shared by everything the HUD pins to a world point (speech bubbles,
 * the alarm pointer, building labels). Call `ctx.voxel.aimView()` and `camera.updateMatrixWorld()`
 * once before a batch so the matrices describe the frame that is about to be drawn.
 */
import type { PerspectiveCamera, Vector3 } from 'three';

/** Nearer than this to the lens plane (or behind it) a point has no meaningful projection. */
export const NEAR_DEPTH = 0.3;

/** Camera-space position of a world point in `out` (x right, y up); returns its depth in front of the lens. */
export function toCameraSpace(camera: PerspectiveCamera, x: number, y: number, z: number, out: Vector3): number {
  return -out.set(x, y, z).applyMatrix4(camera.matrixWorldInverse).z;
}

/**
 * Project a world point. Returns its depth; when that is more than NEAR_DEPTH, `out` holds its
 * NDC position (x, y in -1..1 when in view), otherwise `out` is left in camera space.
 */
export function projectPoint(camera: PerspectiveCamera, x: number, y: number, z: number, out: Vector3): number {
  const depth = toCameraSpace(camera, x, y, z, out);
  if (depth > NEAR_DEPTH) out.applyMatrix4(camera.projectionMatrix);
  return depth;
}
