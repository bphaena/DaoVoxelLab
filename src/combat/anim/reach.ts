/**
 * Two-bone reach: the shoulder and elbow angles that put a hand on a point. Pure; the point is
 * given in the shoulder's own space (the torso's axes, origin at the shoulder). Used at run time
 * for the off hand on a two-handed weapon, and once at load to bake authored hand positions into
 * joint angles.
 *
 * A bone is never stretched: a point too far away gets a straight arm pointing at it, and
 * `reached` says false.
 */
import { RIG, type Euler3 } from './pose';
import { clamp, qConj, qMul, qRot, qY, vLen, vNorm, vReject, vScale, vSub, type Quat, type Vec3 } from './math';

export interface Reach {
  shoulder: Euler3;
  elbow: number;
  /** False when the point lay beyond (or inside) what the arm can do; the arm then only points at it. */
  reached: boolean;
}

export interface ReachOptions {
  /** Where the elbow would rather be, as a direction in shoulder space. Default: down, a little out and back. */
  pole?: Vec3;
  /** The solution before this one (the previous keyframe or frame): used only where the answer is not unique. */
  near?: { shoulder: Euler3; elbow: number } | null;
}

const MAX = RIG.upperArm + RIG.foreArm;
/** Never quite locked out: a dead-straight arm has no elbow plane. */
const MAX_REACH = MAX * 0.995;
const MIN_REACH = 0.1;

/** A rotation by the rotation vector `(x, 0, z)`: about that horizontal axis, by its length. */
function swing(x: number, z: number): Quat {
  const angle = Math.hypot(x, z);
  if (angle < 1e-9) return [0, 0, 0, 1];
  const k = Math.sin(angle / 2) / angle;
  return [x * k, 0, z * k, Math.cos(angle / 2)];
}

/** A shoulder's rotation in the torso's space. `side` is +1 for the right arm, -1 for the left. */
export function shoulderQuat(side: 1 | -1, s: Euler3): Quat {
  return qMul(swing(s[0], side * s[1]), qY(side * s[2]));
}

/** `[forward, out]`: the one swing that takes a hanging upper arm to point along the unit vector `u`. */
function swingTo(side: 1 | -1, u: Vec3, near: Euler3 | null): [number, number] {
  const flat = Math.hypot(u[0], u[2]);
  const angle = Math.atan2(flat, -u[1]);
  if (flat > 1e-6) return [(angle * -u[2]) / flat, (side * angle * u[0]) / flat];
  // (Straight down needs no swing; straight up can go round any way: keep the way we were going.)
  if (angle < 1 || !near) return [angle, 0];
  const n = Math.hypot(near[0], near[1]);
  return n > 1e-6 ? [(angle * near[0]) / n, (angle * near[1]) / n] : [angle, 0];
}

export function reach(target: Vec3, side: 1 | -1, options: ReachOptions = {}): Reach {
  const U = RIG.upperArm, F = RIG.foreArm;
  const near = options.near ?? null;
  const far = vLen(target);
  const d = clamp(far, MIN_REACH, MAX_REACH);
  const reached = far <= MAX + 1e-6 && far >= MIN_REACH - 1e-6;
  const dir = vNorm(target, [0, -1, 0]);
  // Cosine rule: the angle at the shoulder between the upper arm and the line to the hand, and the bend.
  const atShoulder = Math.acos(clamp((U * U + d * d - F * F) / (2 * U * d), -1, 1));
  const elbow = Math.PI - Math.acos(clamp((U * U + F * F - d * d) / (2 * U * F), -1, 1));
  const pole = vReject(options.pole ?? [side * 0.35, -1, 0.45], dir, [side, 0, 0.3]);
  const u = vNorm([
    dir[0] * Math.cos(atShoulder) + pole[0] * Math.sin(atShoulder),
    dir[1] * Math.cos(atShoulder) + pole[1] * Math.sin(atShoulder),
    dir[2] * Math.cos(atShoulder) + pole[2] * Math.sin(atShoulder),
  ]);
  const [fwd, out] = swingTo(side, u, near ? near.shoulder : null);
  // Twist: turn the elbow's plane until the forearm points at the hand.
  let twist = near ? near.shoulder[2] : 0;
  if (Math.sin(elbow) > 0.04) {
    const fore = vNorm(vSub(vScale(dir, d), vScale(u, U)));
    const f0 = qRot(qConj(swing(fwd, side * out)), fore);
    if (Math.hypot(f0[0], f0[2]) > 1e-5) twist = side * Math.atan2(-f0[0], -f0[2]);
  }
  return { shoulder: [fwd, out, twist], elbow, reached };
}
