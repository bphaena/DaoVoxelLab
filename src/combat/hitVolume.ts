/**
 * Hit volumes: who a blow reaches. Pure geometry on plain x/y/z (no three.js, no game state), so
 * the sword (`Melee.strike`) and every technique (`techniques/deliveries.ts`) ask the same
 * questions of the same functions, and the tests can ask them without a scene.
 *
 * A target is a point with a `hitRadius`; reach is measured to its surface, angles to its centre.
 */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Cosine of half a cone `degrees` wide (the whole angle; 360 and over is everything). */
export const cosHalf = (degrees: number): number => Math.cos((Math.min(360, Math.max(0, degrees)) / 2) * (Math.PI / 180));

/** A ring strike (a sweep around the attacker) ignores whatever stands this far above or below. */
export const RING_RISE = 3;

const dist = (a: Vec3, b: Vec3): number => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);

/** True when the target's surface is within `reach` of `origin`. */
export function inReach(origin: Vec3, target: Vec3, hitRadius: number, reach: number): boolean {
  return dist(origin, target) - hitRadius <= reach;
}

/**
 * A cone from `origin` along the unit `dir`: within reach, and inside the half angle. A target
 * closer than `pointBlank` (its own radius plus a little) always counts: it is on the blade.
 */
export function coneHit(origin: Vec3, dir: Vec3, target: Vec3, hitRadius: number, reach: number, cosHalfAngle: number, pointBlank: number): boolean {
  const tx = target.x - origin.x, ty = target.y - origin.y, tz = target.z - origin.z;
  const len = Math.hypot(tx, ty, tz);
  if (len - hitRadius > reach) return false;
  if (len <= pointBlank) return true;
  return (dir.x * tx + dir.y * ty + dir.z * tz) / len >= cosHalfAngle;
}

/** A sweep all around `origin` at its own height: within reach and not more than `rise` above or below. */
export function ringHit(origin: Vec3, target: Vec3, hitRadius: number, reach: number, rise = RING_RISE): boolean {
  if (Math.abs(target.y - origin.y) > rise) return false;
  return dist(origin, target) - hitRadius <= reach;
}

/**
 * A burst from the point `at`: 0..1, 1 at the centre and 0 at `radius` from the target's surface
 * (and beyond). The slam's ring and every ring technique.
 */
export function burstHit(at: Vec3, target: Vec3, hitRadius: number, radius: number): number {
  if (!(radius > 1e-6)) return 0;
  const d = Math.max(0, dist(at, target) - hitRadius);
  if (!Number.isFinite(d)) return 0;
  return Math.min(1, Math.max(0, 1 - d / radius));
}

/** A dash from `a` to `b`: true when the target's surface is within `width` of the path. */
export function lineHit(a: Vec3, b: Vec3, target: Vec3, hitRadius: number, width: number): boolean {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const l2 = dx * dx + dy * dy + dz * dz;
  let t = l2 > 1e-9 ? ((target.x - a.x) * dx + (target.y - a.y) * dy + (target.z - a.z) * dz) / l2 : 0;
  t = Math.min(1, Math.max(0, t));
  return Math.hypot(target.x - (a.x + dx * t), target.y - (a.y + dy * t), target.z - (a.z + dz * t)) - hitRadius <= width;
}

/** The unit `dir` turned by `degrees` about the vertical (a fan's flank), written to `out`. */
export function fanDir<T extends Vec3>(dir: Vec3, degrees: number, out: T): T {
  const a = (degrees * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const x = dir.x * c - dir.z * s, z = dir.x * s + dir.z * c;
  out.x = x;
  out.y = dir.y;
  out.z = z;
  return out;
}

/** The flank angle of emission `i` of a fan `fanDeg` wide: 0 for the centre, then right, left, … */
export function fanAngle(i: number, count: number, fanDeg: number): number {
  if (i <= 0 || count <= 1) return 0;
  const pairs = Math.ceil((count - 1) / 2);
  const step = Math.ceil(i / 2);
  return (i % 2 === 1 ? 1 : -1) * (fanDeg / 2) * (step / pairs);
}
