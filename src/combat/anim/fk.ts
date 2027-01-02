/**
 * Forward kinematics of the figure, pure: where a pose puts the hands and what they hold. The
 * frame is the figure's own (feet at the origin, facing -Z). The whole body leans about a pivot
 * at the hips and rides up and down (`lift`, `crouch`) before the pelvis turns and the waist
 * twists over it, so a blade authored level stays level however far the body goes in behind it.
 */
import { RIG, type BodyPose, type Euler3 } from './pose';
import { shoulderQuat } from './reach';
import { qEuler, qMul, qRot, qX, qY, qZ, vAdd, type Quat, type Vec3 } from './math';

type Trunk = Pick<BodyPose, 'hipYaw' | 'waistYaw' | 'waistPitch' | 'waistRoll' | 'leanFwd' | 'lift' | 'crouch'>;

/** The pelvis: the lean, then the turn. */
const pelvisQuat = (p: Trunk): Quat => qMul(qX(-p.leanFwd), qY(p.hipYaw));

/** The torso's rotation (lean, pelvis turn, then the waist). */
export function torsoQuat(p: Trunk): Quat {
  return qMul(pelvisQuat(p), waistQuat(p));
}

/** The waist pivot's own rotation, over the pelvis. */
export function waistQuat(p: Pick<BodyPose, 'waistYaw' | 'waistPitch' | 'waistRoll'>): Quat {
  return qMul(qMul(qY(p.waistYaw), qX(-p.waistPitch)), qZ(p.waistRoll));
}

/** Where a point of the standing body (before any lean, lift or crouch) ends up. */
export function bodyPoint(p: Trunk, v: Vec3): Vec3 {
  const turned = qRot(qY(p.hipYaw), v);
  const leant = qRot(qX(-p.leanFwd), [turned[0], turned[1] - RIG.leanY, turned[2]]);
  return [leant[0], leant[1] + RIG.leanY + p.lift - p.crouch, leant[2]];
}

export function shoulderAt(p: Trunk, side: 1 | -1): Vec3 {
  const local = qRot(waistQuat(p), [side * RIG.shoulderX, RIG.shoulderY, 0]);
  return bodyPoint(p, [local[0], local[1] + RIG.waistY, local[2]]);
}

/** A grip socket's rotation in the forearm's space. `spin` is in turns. */
export function wristQuat(side: 1 | -1, w: Euler3, spin = 0): Quat {
  const q = qEuler(w[0], side * w[1], side * w[2]);
  return spin === 0 ? q : qMul(q, qX(spin * Math.PI * 2));
}

export interface HandFrame {
  /** The fist. */
  at: Vec3;
  elbow: Vec3;
  /** The forearm's rotation, and the grip socket's (what is held points along its -Z, edge to -Y). */
  forearm: Quat;
  grip: Quat;
}

export function handFrame(p: BodyPose, side: 1 | -1): HandFrame {
  const torso = torsoQuat(p);
  const sh = side > 0 ? p.shoulderR : p.shoulderL, bend = side > 0 ? p.elbowR : p.elbowL, wr = side > 0 ? p.wristR : p.wristL;
  const upper = qMul(torso, shoulderQuat(side, sh));
  const elbow = vAdd(shoulderAt(p, side), qRot(upper, [0, -RIG.upperArm, 0]));
  const forearm = qMul(upper, qX(bend));
  const at = vAdd(elbow, qRot(forearm, [0, -RIG.foreArm, 0]));
  return { at, elbow, forearm, grip: qMul(forearm, wristQuat(side, wr, side > 0 ? p.spin : 0)) };
}

/** A point `along` the held item's length from the fist (negative: behind it, toward the pommel). */
export function weaponPoint(p: BodyPose, side: 1 | -1, along: number): Vec3 {
  const h = handFrame(p, side);
  return vAdd(h.at, qRot(h.grip, [0, 0, -along]));
}
