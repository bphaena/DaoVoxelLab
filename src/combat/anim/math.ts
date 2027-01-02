/**
 * The little vector and quaternion arithmetic the pose layer needs, without three.js. Vectors are
 * `[x, y, z]`, quaternions `[x, y, z, w]`; conventions match three.js (right-handed, the figure
 * faces -Z, +Y is up) so the avatar can apply the numbers as they are.
 */
export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

export const vAdd = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const vSub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const vScale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
export const vDot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const vCross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const vLen = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export function vNorm(a: Vec3, fallback: Vec3 = [0, 0, -1]): Vec3 {
  const l = vLen(a);
  return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : [fallback[0], fallback[1], fallback[2]];
}
/** `a` with its component along the unit vector `n` removed, normalised (or `fallback`). */
export function vReject(a: Vec3, n: Vec3, fallback: Vec3): Vec3 {
  const k = vDot(a, n);
  const r: Vec3 = [a[0] - n[0] * k, a[1] - n[1] * k, a[2] - n[2] * k];
  if (vLen(r) > 1e-6) return vNorm(r);
  const k2 = vDot(fallback, n);
  return vNorm([fallback[0] - n[0] * k2, fallback[1] - n[1] * k2, fallback[2] - n[2] * k2], [1, 0, 0]);
}

export const Q_ID: Quat = [0, 0, 0, 1];
export const qX = (a: number): Quat => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)];
export const qY = (a: number): Quat => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
export const qZ = (a: number): Quat => [0, 0, Math.sin(a / 2), Math.cos(a / 2)];
export const qConj = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];
/** The rotation `b` applied first, then `a` (as three.js `a.multiply(b)`). */
export function qMul(a: Quat, b: Quat): Quat {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}
export function qRot(q: Quat, v: Vec3): Vec3 {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
}
/** Euler XYZ (three.js's default order: the matrix is Rx * Ry * Rz). */
export const qEuler = (x: number, y: number, z: number): Quat => qMul(qMul(qX(x), qY(y)), qZ(z));

/** The rotation whose columns (images of +X, +Y, +Z) are the orthonormal `x`, `y`, `z`. */
export function qBasis(x: Vec3, y: Vec3, z: Vec3): Quat {
  const m11 = x[0], m21 = x[1], m31 = x[2], m12 = y[0], m22 = y[1], m32 = y[2], m13 = z[0], m23 = z[1], m33 = z[2];
  const tr = m11 + m22 + m33;
  if (tr > 0) {
    const s = 0.5 / Math.sqrt(tr + 1);
    return [(m32 - m23) * s, (m13 - m31) * s, (m21 - m12) * s, 0.25 / s];
  }
  if (m11 > m22 && m11 > m33) {
    const s = 2 * Math.sqrt(1 + m11 - m22 - m33);
    return [0.25 * s, (m12 + m21) / s, (m13 + m31) / s, (m32 - m23) / s];
  }
  if (m22 > m33) {
    const s = 2 * Math.sqrt(1 + m22 - m11 - m33);
    return [(m12 + m21) / s, 0.25 * s, (m23 + m32) / s, (m13 - m31) / s];
  }
  const s = 2 * Math.sqrt(1 + m33 - m11 - m22);
  return [(m13 + m31) / s, (m23 + m32) / s, 0.25 * s, (m21 - m12) / s];
}

/** Euler XYZ angles of a rotation (the inverse of `qEuler`). */
export function eulerOf(q: Quat): Vec3 {
  const [x, y, z, w] = q;
  const m11 = 1 - 2 * (y * y + z * z), m12 = 2 * (x * y - z * w), m13 = 2 * (x * z + y * w);
  const m22 = 1 - 2 * (x * x + z * z), m23 = 2 * (y * z - x * w), m32 = 2 * (y * z + x * w), m33 = 1 - 2 * (x * x + y * y);
  const ey = Math.asin(clamp(m13, -1, 1));
  if (Math.abs(m13) < 0.9999999) return [Math.atan2(-m23, m33), ey, Math.atan2(-m12, m11)];
  return [Math.atan2(m32, m22), ey, 0];
}

/** `a` moved by whole turns to lie within half a turn of `near`. */
export function unwrap(a: number, near: number): number {
  const TAU = Math.PI * 2;
  let d = (a - near) % TAU;
  if (d > Math.PI) d -= TAU;
  else if (d < -Math.PI) d += TAU;
  return near + d;
}
