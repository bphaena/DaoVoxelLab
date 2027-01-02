/** Vectors, quaternions and curves for the poses. Pure, allocation-light, no three.js. */
export type V3 = [number, number, number];
export type Q4 = [number, number, number, number];
type In3 = readonly number[];

export const TAU = Math.PI * 2;
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const clamp01 = (v: number): number => clamp(v, 0, 1);
export const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
export const ease = (k: number): number => { const c = clamp01(k); return c * c * (3 - 2 * c); };
/** Position in a loop, 0..1. */
export const loop = (t: number, period: number): number => { const u = (t / period) % 1; return u < 0 ? u + 1 : u; };
/** A bump that rises from 0 at `a`, peaks at 1 in the middle and is back to 0 at `b`. */
export const bump = (u: number, a: number, b: number): number => (u <= a || u >= b ? 0 : Math.sin((Math.PI * (u - a)) / (b - a)) ** 2);

export const add = (a: In3, b: In3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: In3, b: In3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: In3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const mix3 = (a: In3, b: In3, k: number): V3 => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
export const dot = (a: In3, b: In3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: In3, b: In3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: In3): number => Math.hypot(a[0], a[1], a[2]);
/** Unit vector, or `fallback` when there is no direction to speak of. */
export const unit = (a: In3, fallback: V3 = [0, 1, 0]): V3 => { const l = len(a); return l < 1e-6 ? fallback : mul(a, 1 / l); };
/** The part of `a` at right angles to the unit vector `n`, normalised. */
const across = (a: In3, n: In3): V3 => {
  const v = sub(a, mul(n, dot(a, n)));
  return len(v) > 1e-5 ? unit(v) : unit(cross(n, Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1]));
};

export const IDENTITY: Readonly<Q4> = [0, 0, 0, 1];
export const qMul = (a: readonly number[], b: readonly number[]): Q4 => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const qInverse = (q: readonly number[]): Q4 => [-q[0], -q[1], -q[2], q[3]];
export const qTurn = (q: readonly number[], v: In3): V3 => {
  const t = mul(cross(q, v), 2);
  return add(add(v, mul(t, q[3])), cross(q, t));
};
/** Same convention as a three.js Euler in XYZ order. */
export function qEuler(x: number, y: number, z: number): Q4 {
  const a = Math.cos(x / 2), b = Math.cos(y / 2), c = Math.cos(z / 2), d = Math.sin(x / 2), e = Math.sin(y / 2), f = Math.sin(z / 2);
  return [d * b * c + a * e * f, a * e * c - d * b * f, a * b * f + d * e * c, a * b * c - d * e * f];
}
/** From the three axes of an orthonormal right-handed frame. */
export function qBasis(x: In3, y: In3, z: In3): Q4 {
  const trace = x[0] + y[1] + z[2];
  if (trace > 0) { const s = 0.5 / Math.sqrt(trace + 1); return [(y[2] - z[1]) * s, (z[0] - x[2]) * s, (x[1] - y[0]) * s, 0.25 / s]; }
  if (x[0] > y[1] && x[0] > z[2]) { const s = 2 * Math.sqrt(1 + x[0] - y[1] - z[2]); return [0.25 * s, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s]; }
  if (y[1] > z[2]) { const s = 2 * Math.sqrt(1 + y[1] - x[0] - z[2]); return [(y[0] + x[1]) / s, 0.25 * s, (z[1] + y[2]) / s, (z[0] - x[2]) / s]; }
  const s = 2 * Math.sqrt(1 + z[2] - x[0] - y[1]);
  return [(z[0] + x[2]) / s, (z[1] + y[2]) / s, 0.25 * s, (x[1] - y[0]) / s];
}
/** Points a thing's -Z along `dir` and its +Y as near `up` as that allows. */
export function qAim(dir: In3, up: In3): Q4 {
  const z = mul(unit(dir, [0, 0, -1]), -1), y = across(up, z);
  return qBasis(cross(y, z), y, z);
}
/** The smallest turn that takes unit vector `a` to unit vector `b`. */
export function qBetween(a: In3, b: In3): Q4 {
  const w = 1 + dot(a, b);
  const v = w < 1e-5 ? [...across([1, 0, 0], a), 0] : [...cross(a, b), w], l = Math.hypot(...v);
  return [v[0] / l, v[1] / l, v[2] / l, v[3] / l];
}
export function qMix(a: readonly number[], b: readonly number[], k: number): Q4 {
  if (k <= 0) return [a[0], a[1], a[2], a[3]];
  if (k >= 1) return [b[0], b[1], b[2], b[3]];
  const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], s = d < 0 ? -1 : 1, th = Math.acos(Math.min(1, Math.abs(d)));
  const wa = th < 1e-4 ? 1 - k : Math.sin((1 - k) * th) / Math.sin(th), wb = (th < 1e-4 ? k : Math.sin(k * th) / Math.sin(th)) * s;
  const q = [0, 1, 2, 3].map((i) => a[i] * wa + b[i] * wb), l = Math.hypot(...q);
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}

/**
 * Two-part limb from `root` towards `target`, upper part `a` long and lower part `b`, its joint
 * sticking out towards `pole`. Limbs hang along -Y; `bend` = 1 for knees (the joint leads, towards
 * -Z), -1 for elbows. Returns both orientations; a target out of reach is pointed at.
 */
export function solveLimb(root: In3, target: In3, pole: In3, a: number, b: number, bend: 1 | -1): { upper: Q4; lower: Q4 } {
  const d = sub(target, root), D = clamp(len(d), Math.abs(a - b) + 1e-4, a + b - 1e-4), n = unit(d, [0, -1, 0]), m = across(pole, n);
  const cos = clamp((a * a + D * D - b * b) / (2 * a * D), -1, 1), joint = add(mul(n, a * cos), mul(m, a * Math.sqrt(1 - cos * cos)));
  const x = mul(cross(n, m), bend), frame = (dir: V3): Q4 => { const y = mul(unit(dir), -1); return qBasis(x, y, cross(x, y)); };
  return { upper: frame(joint), lower: frame(sub(mul(n, D), joint)) };
}

// ============================================================================ keyframes

/** Named channels of numbers: where the hands, feet and hips are, which way a weapon points. */
export type Stance = Readonly<Record<string, readonly number[]>>;
/** A moment (0..1) and what has changed since the one before; channels left out carry over. */
export type Key<T extends Stance> = readonly [number, Partial<T>];

interface Track { at: number[]; value: number[]; slope: number[] }
const compiled = new WeakMap<object, [string, Track[]][]>();

function compile(frames: readonly Key<Stance>[]): [string, Track[]][] {
  const at = frames.map((f) => f[0]), full: Record<string, readonly number[]>[] = [];
  frames.forEach((f, i) => full.push({ ...(full[i - 1] ?? {}), ...(f[1] as Record<string, readonly number[]>) }));
  return Object.keys(full[0]).map((name) => [name, full[0][name].map((_, c): Track => {
    const value = full.map((k) => k[name][c]), last = value.length - 1;
    const rise = value.slice(1).map((v, i) => (v - value[i]) / (at[i + 1] - at[i]));
    // Monotone cubic: flows through the keys, never overshoots, rests at peaks and at both ends.
    const slope = value.map((_v, i) => (i === 0 || i === last || rise[i - 1] * rise[i] <= 0 ? 0 : (2 * rise[i - 1] * rise[i]) / (rise[i - 1] + rise[i])));
    return { at, value, slope };
  })]);
}

/** The stance at moment `u`. The first frame must name every channel. */
export function timeline<T extends Stance>(u: number, frames: readonly Key<T>[]): { -readonly [K in keyof T]: number[] } {
  let tracks = compiled.get(frames);
  if (!tracks) compiled.set(frames, (tracks = compile(frames)));
  return Object.fromEntries(tracks.map(([name, list]) => [name, list.map(({ at, value, slope }) => {
    if (u <= at[0]) return value[0];
    for (let i = 1; i < at.length; i++) if (u <= at[i]) {
      const h = at[i] - at[i - 1], k = (u - at[i - 1]) / h, k2 = k * k, k3 = k2 * k;
      return (2 * k3 - 3 * k2 + 1) * value[i - 1] + (k3 - 2 * k2 + k) * h * slope[i - 1] + (3 * k2 - 2 * k3) * value[i] + (k3 - k2) * h * slope[i];
    }
    return value[value.length - 1];
  })])) as { -readonly [K in keyof T]: number[] };
}
