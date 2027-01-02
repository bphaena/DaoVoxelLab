/** Small vector and rotation maths for posing bones by where hands and feet should be. Pure; lengths in cells, angles in radians. */

export type V3 = [number, number, number];
/** Row-major rotation matrix. */
export type M3 = [number, number, number, number, number, number, number, number, number];

export const TAU = Math.PI * 2;
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
export const smooth = (v: number): number => { const k = clamp(v, 0, 1); return k * k * (3 - 2 * k); };
/** 0 before `a`, 1 after `b`, eased between. */
export const ramp = (k: number, a: number, b: number): number => smooth((k - a) / (b - a));
/** Sine of `freq` cycles per second, wrapped so that it is still exact after a week of uptime. */
export const wave = (t: number, freq: number, phase = 0): number => Math.sin(TAU * ((t * freq) % 1) + phase);

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const len = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: V3): V3 => mul(a, 1 / (len(a) || 1));
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export const UNTURNED: M3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
export function compose(...ms: M3[]): M3 {
  return ms.reduce((a, b) => {
    const o: number[] = [];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o.push(a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]);
    return o as M3;
  });
}
export const turn = (m: M3, v: V3): V3 => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
export const inverse = (m: M3): M3 => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
export const rotX = (a: number): M3 => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, c, -s, 0, s, c]; };
export const rotY = (a: number): M3 => { const c = Math.cos(a), s = Math.sin(a); return [c, 0, s, 0, 1, 0, -s, 0, c]; };
export const rotZ = (a: number): M3 => { const c = Math.cos(a), s = Math.sin(a); return [c, -s, 0, s, c, 0, 0, 0, 1]; };

/** Pitch (up / back positive), yaw (to its own left positive), roll (to its left positive). */
export type Heading = readonly [pitch: number, yaw: number, roll: number];
export const heading = ([p, y, r]: Heading): M3 => compose(rotY(y), rotX(p), rotZ(r));

/** Euler XYZ as three.js reads it: Rx * Ry * Rz. */
export function toEuler(m: M3): V3 {
  const y = Math.asin(clamp(m[2], -1, 1));
  return Math.abs(m[2]) < 0.9999999 ? [Math.atan2(-m[5], m[8]), y, Math.atan2(-m[1], m[0])] : [Math.atan2(m[7], m[4]), y, 0];
}

/** Rotation that lays a limb's -Y along `d` and turns its +Z as near to `back` as it goes. */
export function limb(d: V3, back: V3): M3 {
  const y = mul(d, -1), z = unit(sub(back, mul(d, dot(back, d)))), x = cross(y, z);
  return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
}

export interface Bend {
  upper: M3;
  lower: M3;
  /** Where the far end really is: `to`, or as near as the limb reaches. */
  end: V3;
}
/**
 * Two-part limb from `from` to `to`. `pole` is where the middle joint points; `side` says which face of the
 * limb that is: 1 = its back (elbows, hocks), -1 = its front (knees).
 */
export function twoBone(from: V3, to: V3, a: number, b: number, pole: V3, side: 1 | -1): Bend {
  const away = sub(to, from), far = clamp(len(away), Math.abs(a - b) + 0.05, a + b - 0.02), d = len(away) < 1e-6 ? [0, -1, 0] as V3 : unit(away);
  const p = unit(sub(pole, mul(d, dot(pole, d))));
  const along = (a * a + far * far - b * b) / (2 * far), out = Math.sqrt(Math.max(0, a * a - along * along));
  const joint = add(from, add(mul(d, along), mul(p, out))), end = add(from, mul(d, far));
  const back = mul(p, side);
  return { upper: limb(unit(sub(joint, from)), back), lower: limb(unit(sub(end, joint)), back), end };
}
