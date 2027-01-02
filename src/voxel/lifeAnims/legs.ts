/** Planted feet: thigh, shin and foot solved against the floor, standing, kneeling or on a stool. Pure. */
import { clamp, qBasis, qConj, qMul, qRot, qX, qY, vAdd, vCross, vLen, vNorm, vReject, vScale, vSub, type Quat, type Vec3 } from '../../combat/anim/math';
import { ANKLE, BALL, HIP_X, HIP_Y, PELVIS_Y, SHIN, THIGH } from './body';

/** One foot: where its sole is, how far the toes turn out, and how far the heel is raised (radians). */
export interface Foot {
  x: number;
  y: number;
  z: number;
  out: number;
  heel: number;
}
export interface LegPose {
  /** In the pelvis's space. */
  thigh: Quat;
  /** How far the knee is folded; 0 is straight. */
  knee: number;
  /** In the shin's space. */
  foot: Quat;
  /** How far short of its mark the ankle falls (0: planted). */
  short: number;
}
const MAX = (THIGH + SHIN) * 0.998;

/** `pelvis` is the pelvis's rotation, `at` its place; the foot is in the same frame as `at`. */
export function solveLeg(side: 1 | -1, pelvis: Quat, at: Vec3, foot: Foot): LegPose {
  const hip = vAdd(at, qRot(pelvis, [side * HIP_X, HIP_Y - PELVIS_Y, 0])), yaw = -side * foot.out;
  const ankleAt = (heel: number): Vec3 => {
    const up = qRot(qX(-heel), [0, ANKLE, BALL]);
    return vAdd([foot.x, foot.y, foot.z], qRot(qY(yaw), [0, up[1], up[2] - BALL]));
  };
  // A foot left far behind comes up onto its ball, as far as it takes to reach.
  let heel = foot.heel, ankle = ankleAt(heel);
  for (let i = 0; i < 60 && vLen(vSub(ankle, hip)) > MAX && heel < 1.15; i++) ankle = ankleAt((heel += 0.02));
  const to = vSub(ankle, hip), far = vLen(to), d = clamp(far, 0.2, MAX), dir = vNorm(to, [0, -1, 0]);
  const atHip = Math.acos(clamp((THIGH * THIGH + d * d - SHIN * SHIN) / (2 * THIGH * d), -1, 1));
  const knee = Math.PI - Math.acos(clamp((THIGH * THIGH + SHIN * SHIN - d * d) / (2 * THIGH * SHIN), -1, 1));
  const ahead = vAdd(qRot(qY(yaw), [0, 0.15, -1]), qRot(pelvis, [side * 0.12, 0, -0.8]));
  const pole = vReject(ahead, dir, [0, 0, -1]);
  const along = vAdd(vScale(dir, Math.cos(atHip)), vScale(pole, Math.sin(atHip)));
  const y = vScale(along, -1), x = vNorm(vCross(y, vScale(pole, -1)), [1, 0, 0]), z = vCross(x, y);
  const world = qBasis(x, y, z), shin = qMul(world, qX(-knee));
  return { thigh: qMul(qConj(pelvis), world), knee, foot: qMul(qConj(shin), qMul(qY(yaw), qX(-heel))), short: Math.max(0, far - MAX) };
}
