/**
 * Planted feet: a thigh, a shin and a foot solved against the ground, so a low stance bends the knees
 * instead of sinking through the floor. Pure. Everything is in the figure's own frame (feet at the
 * origin, facing -Z), which is also the frame the feet are authored in.
 */
import { clamp, qBasis, qConj, qMul, qRot, qX, qY, vAdd, vCross, vLen, vNorm, vReject, vScale, vSub, type Quat, type Vec3 } from '../../combat/anim/math';
import { ANKLE, BALL, HIP_X, HIP_Y, PELVIS_Y, SHIN, THIGH } from './body';

/** One foot: where its sole is, which way the toes turn (positive: to the left), and how far the heel is off the ground (radians). */
export interface Foot {
  x: number;
  y: number;
  z: number;
  yaw: number;
  heel: number;
}

export interface LegPose {
  /** In the pelvis's space. */
  thigh: Quat;
  /** How far the knee is folded, radians; 0 is straight. */
  knee: number;
  /** In the shin's space. */
  foot: Quat;
  /** How far short of its mark the ankle falls (0: planted). */
  short: number;
}

const MAX = (THIGH + SHIN) * 0.998;

/** The ankle over a foot whose heel is raised by `heel`: it turns about the ball. */
export function ankleAt(f: Foot, heel = f.heel): Vec3 {
  const up = qRot(qX(-heel), [0, ANKLE, BALL]);
  return vAdd([f.x, f.y, f.z], qRot(qY(f.yaw), [0, up[1], up[2] - BALL]));
}

/** `pelvis` is the pelvis's rotation, `at` its place (the pivot at PELVIS_Y when standing). */
export function solveLeg(side: 1 | -1, pelvis: Quat, at: Vec3, foot: Foot): LegPose {
  const hip = vAdd(at, qRot(pelvis, [side * HIP_X, HIP_Y - PELVIS_Y, 0]));
  // A foot left far behind comes up onto its ball, as far as it takes to reach.
  let heel = foot.heel, ankle = ankleAt(foot, heel);
  for (let i = 0; i < 24 && vLen(vSub(ankle, hip)) > MAX && heel < 1.15; i++) ankle = ankleAt(foot, (heel += 0.05));
  const to = vSub(ankle, hip), far = vLen(to), d = clamp(far, 0.2, MAX), dir = vNorm(to, [0, -1, 0]);
  const atHip = Math.acos(clamp((THIGH * THIGH + d * d - SHIN * SHIN) / (2 * THIGH * d), -1, 1));
  const knee = Math.PI - Math.acos(clamp((THIGH * THIGH + SHIN * SHIN - d * d) / (2 * THIGH * SHIN), -1, 1));
  // The knee points where the toes do, half way back toward the pelvis's own front.
  const ahead = vAdd(qRot(qY(foot.yaw), [0, 0.15, -1]), qRot(pelvis, [side * 0.12, 0, -0.8]));
  const pole = vReject(ahead, dir, [0, 0, -1]);
  const along = vAdd(vScale(dir, Math.cos(atHip)), vScale(pole, Math.sin(atHip)));
  const y = vScale(along, -1), x = vNorm(vCross(y, vScale(pole, -1)), [1, 0, 0]), z = vCross(x, y);
  const world = qBasis(x, y, z);
  const shin = qMul(world, qX(-knee));
  return {
    thigh: qMul(qConj(pelvis), world), knee,
    foot: qMul(qConj(shin), qMul(qY(foot.yaw), qX(-heel))),
    short: Math.max(0, far - MAX),
  };
}

/** Where the joints of a solved leg end up (for tests): hip, knee, ankle. */
export function legJoints(side: 1 | -1, pelvis: Quat, at: Vec3, leg: LegPose): { hip: Vec3; knee: Vec3; ankle: Vec3 } {
  const hip = vAdd(at, qRot(pelvis, [side * HIP_X, HIP_Y - PELVIS_Y, 0]));
  const t = qMul(pelvis, leg.thigh), knee = vAdd(hip, qRot(t, [0, -THIGH, 0]));
  return { hip, knee, ankle: vAdd(knee, qRot(qMul(t, qX(-leg.knee)), [0, -SHIN, 0])) };
}
