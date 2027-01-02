/**
 * Legs with knees: a thigh, a shin and a foot solved to where the sole should be. Pure. Everything
 * is in the figure's own frame (feet at the origin, facing -Z). The game's avatar has straight legs;
 * a lotus seat or a tucked flight cannot be drawn without these.
 */
import { clamp, qBasis, qConj, qMul, qRot, qX, qY, vAdd, vCross, vLen, vNorm, vReject, vScale, vSub, type Quat, type Vec3 } from '../../combat/anim/math';
import { RIG } from '../../combat/anim/pose';

export const HIP_X = 0.115, THIGH = 0.41, SHIN = 0.37, ANKLE = RIG.hipY - THIGH - SHIN;
/** From the ankle forward to the ball of the foot, which a raised heel turns about. */
const BALL = 0.12;
const MAX = (THIGH + SHIN) * 0.998;

/** One foot: where its sole is, which way its toes turn (positive: to the left), how far its heel is raised (radians). */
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
  /** How far the knee is folded; 0 is straight. */
  knee: number;
  /** In the shin's space. */
  foot: Quat;
  /** How far short of its mark the ankle falls. */
  short: number;
}

function ankleOf(f: Foot, heel: number): Vec3 {
  const up = qRot(qX(-heel), [0, ANKLE, BALL]);
  return vAdd([f.x, f.y, f.z], qRot(qY(f.yaw), [0, up[1], up[2] - BALL]));
}

/** `pelvis` is the pelvis's rotation, `hip` the place of this leg's joint. */
export function solveLeg(side: 1 | -1, pelvis: Quat, hip: Vec3, foot: Foot): LegPose {
  // A foot left far behind comes up onto its ball, as far as it takes to reach.
  let heel = foot.heel, ankle = ankleOf(foot, heel);
  for (let i = 0; i < 24 && vLen(vSub(ankle, hip)) > MAX && heel < 1.15; i++) ankle = ankleOf(foot, (heel += 0.05));
  const to = vSub(ankle, hip), far = vLen(to), d = clamp(far, 0.2, MAX), dir = vNorm(to, [0, -1, 0]);
  const atHip = Math.acos(clamp((THIGH * THIGH + d * d - SHIN * SHIN) / (2 * THIGH * d), -1, 1));
  const knee = Math.PI - Math.acos(clamp((THIGH * THIGH + SHIN * SHIN - d * d) / (2 * THIGH * SHIN), -1, 1));
  // The knee points where the toes do, half way back toward the pelvis's own front.
  const ahead = vAdd(qRot(qY(foot.yaw), [0, 0.15, -1]), qRot(pelvis, [side * 0.12, 0, -0.8]));
  const pole = vReject(ahead, dir, [0, 0, -1]), along = vAdd(vScale(dir, Math.cos(atHip)), vScale(pole, Math.sin(atHip)));
  const y = vScale(along, -1), x = vNorm(vCross(y, vScale(pole, -1)), [1, 0, 0]), world = qBasis(x, y, vCross(x, y));
  return {
    thigh: qMul(qConj(pelvis), world), knee,
    foot: qMul(qConj(qMul(world, qX(-knee))), qMul(qY(foot.yaw), qX(-heel))),
    short: Math.max(0, far - MAX),
  };
}

/** Where a solved leg's joints end up: knee, then ankle. */
export function legJoints(pelvis: Quat, hip: Vec3, leg: LegPose): { knee: Vec3; ankle: Vec3 } {
  const t = qMul(pelvis, leg.thigh), knee = vAdd(hip, qRot(t, [0, -THIGH, 0]));
  return { knee, ankle: vAdd(knee, qRot(qMul(t, qX(-leg.knee)), [0, -SHIN, 0])) };
}
