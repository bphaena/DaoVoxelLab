/**
 * The track baker: moves are AUTHORED as where the hands are and where the blade points, in the
 * figure's own frame (feet at the origin, facing -Z), and baked once at load into joint angles
 * (`BodyPose` vectors) with the two-bone solver. Interpolation then runs on the joint angles, so
 * an arm swings in arcs and a weapon never slides through the fist.
 */
import { CHANNELS, CHANNEL_COUNT, LIMITS, RIG, arrayToPose, outOfLimits, restPose, type Euler3 } from './pose';
import { reach, shoulderQuat } from './reach';
import { shoulderAt, torsoQuat, weaponPoint } from './fk';
import { clamp, eulerOf, qBasis, qConj, qMul, qRot, qX, unwrap, vAdd, vCross, vDot, vNorm, vReject, vScale, vSub, type Quat, type Vec3 } from './math';

/** Everything a keyframe may say. What it leaves out stays as the keyframe before had it. */
export interface KeySpec {
  /** Normalised time, 0..1. */
  t: number;
  /** 'flow' (default): pass through this pose at speed. 'hold': arrive and stop (a coil, an impact). */
  ease?: 'flow' | 'hold';
  hipYaw?: number;
  waistYaw?: number;
  waistPitch?: number;
  waistRoll?: number;
  /** The right fist, and where what it holds points (`blade`) and cuts toward (`edge`). */
  handR?: Vec3;
  bladeR?: Vec3;
  edgeR?: Vec3;
  /** Where the right elbow would rather be (a direction from the shoulder, torso space); null: wherever is natural. */
  poleR?: Vec3 | null;
  /** The grip socket set directly instead of from `bladeR` (a launcher: a small turn on top of its aim). */
  wristR?: Euler3;
  /** Likewise the left (an empty hand has nothing to point). */
  wristL?: Euler3;
  handL?: Vec3;
  bladeL?: Vec3;
  edgeL?: Vec3;
  poleL?: Vec3 | null;
  legLead?: number;
  legTrail?: number;
  stride?: number;
  lift?: number;
  crouch?: number;
  leanFwd?: number;
  headYaw?: number;
  spin?: number;
}

/** A complete authored stance: every field of `KeySpec` filled in. */
export type Stance = Required<Omit<KeySpec, 't' | 'ease' | 'wristR' | 'wristL' | 'poleR' | 'poleL'>> & { wristR: Euler3 | null; wristL: Euler3 | null; poleR: Vec3 | null; poleL: Vec3 | null };

export interface BakeOptions {
  /** The off hand holds the weapon this far along it from the right fist (two-handed weapons), else it is free. */
  offAlong?: number | null;
  /** How far either way along the shaft the off hand may slide from there to stay in reach: `[back, ahead]`. */
  offSlide?: readonly [number, number];
}

/** A problem found while baking (a hand out of reach, a joint past its limit). Tests assert there are none. */
export interface BakeIssue {
  move: string;
  t: number;
  what: string;
}
export const BAKE_ISSUES: BakeIssue[] = [];

export const STAND: Stance = {
  hipYaw: 0, waistYaw: 0, waistPitch: 0, waistRoll: 0,
  handR: [0.34, 0.84, -0.06], bladeR: [0, 0, -1], edgeR: [0, -1, 0], wristR: null, poleR: null,
  handL: [-0.34, 0.84, -0.06], bladeL: [0, 0, -1], edgeL: [0, -1, 0], wristL: null, poleL: null,
  legLead: 0, legTrail: 0, stride: 0, lift: 0, crouch: 0, leanFwd: 0, headYaw: 0, spin: 0,
};

export function applyKey(s: Stance, k: Partial<KeySpec>): Stance {
  const out: Stance = { ...s };
  for (const key of Object.keys(k) as (keyof KeySpec)[]) {
    if (key === 't' || key === 'ease') continue;
    const v = k[key];
    if (v !== undefined) (out as unknown as Record<string, unknown>)[key] = v;
  }
  // (A blade given again takes back a wrist that was set directly.)
  if (k.bladeR !== undefined && k.wristR === undefined) out.wristR = null;
  if (k.bladeL !== undefined && k.wristL === undefined) out.wristL = null;
  return out;
}

const flipX = (v: Vec3): Vec3 => [-v[0], v[1], v[2]];

/** The stance as a mirror would show it. */
export function mirrorStance(s: Stance): Stance {
  return {
    ...s,
    hipYaw: -s.hipYaw, waistYaw: -s.waistYaw, waistRoll: -s.waistRoll, headYaw: -s.headYaw,
    handR: flipX(s.handL), bladeR: flipX(s.bladeL), edgeR: flipX(s.edgeL), poleR: s.poleL ? flipX(s.poleL) : null,
    handL: flipX(s.handR), bladeL: flipX(s.bladeR), edgeL: flipX(s.edgeR), poleL: s.poleR ? flipX(s.poleR) : null,
    wristR: s.wristL, wristL: s.wristR,
  };
}

/** The wrist angles that point the held item along `blade` with its edge toward `edge`. */
function solveWrist(side: 1 | -1, forearm: Quat, blade: Vec3, edge: Vec3, near: Euler3 | null): Euler3 {
  const b = vNorm(blade);
  const e = vReject(edge, b, [0, -1, 0]);
  const s = vCross(b, e);
  // The grip's -Z is the blade and its -Y the edge, so its axes are the opposites.
  const grip = qBasis(vScale(s, -1), vScale(e, -1), vScale(b, -1));
  const local = eulerOf(qMul(qConj(forearm), grip));
  const w: Euler3 = [local[0], side * local[1], side * local[2]];
  if (near) {
    w[0] = unwrap(w[0], near[0]);
    w[2] = unwrap(w[2], near[2]);
  } else w[0] = unwrap(w[0], -0.5);
  // The roll is about the blade's own length: where the wrist cannot turn the edge that far, the
  // hand leads with the back of the blade instead (half a turn less), and the blade lies the same.
  const [lo, hi] = LIMITS[CHANNELS.indexOf('wristR.2')];
  while (w[2] > hi) w[2] -= Math.PI;
  while (w[2] < lo) w[2] += Math.PI;
  return w;
}

/** One stance as joint angles. `near` is the pose vector before it, for continuity. */
export function bakeStance(s: Stance, near: ArrayLike<number> | null, options: BakeOptions, issue: (what: string) => void): Float64Array {
  const a = new Float64Array(CHANNEL_COUNT);
  a[0] = s.hipYaw; a[1] = s.waistYaw; a[2] = s.waistPitch; a[3] = s.waistRoll;
  a[18] = s.legLead; a[19] = s.legTrail; a[20] = s.stride; a[21] = s.lift; a[22] = s.crouch; a[23] = s.leanFwd; a[24] = s.headYaw; a[25] = s.spin; a[26] = 0;
  const torso = torsoQuat(s), inv = qConj(torso);
  const arm = (side: 1 | -1, hand: Vec3, blade: Vec3 | null, edge: Vec3, pole: Vec3 | null, at: number, label: string): void => {
    const target = qRot(inv, vSub(hand, shoulderAt(s, side)));
    const nearArm = near ? { shoulder: [near[at], near[at + 1], near[at + 2]] as Euler3, elbow: near[at + 3] } : null;
    const r = reach(target, side, { pole: pole ?? undefined, near: nearArm });
    if (!r.reached) issue(`${label} hand out of reach`);
    a[at] = r.shoulder[0]; a[at + 1] = r.shoulder[1]; a[at + 2] = r.shoulder[2]; a[at + 3] = r.elbow;
    if (blade) {
      const forearm = qMul(qMul(torso, shoulderQuat(side, r.shoulder)), qX(r.elbow));
      const w = solveWrist(side, forearm, blade, edge, near ? [near[at + 4], near[at + 5], near[at + 6]] : null);
      a[at + 4] = w[0]; a[at + 5] = w[1]; a[at + 6] = w[2];
    }
  };
  arm(1, s.handR, s.wristR ? null : s.bladeR, s.edgeR, s.poleR, 4, 'right');
  if (s.wristR) { a[8] = s.wristR[0]; a[9] = s.wristR[1]; a[10] = s.wristR[2]; }
  if (options.offAlong != null) {
    // Two hands on one weapon: the left goes where the shaft is (as it lies between spins), sliding
    // along it as far as it must, and no further, to stay within the arm's length.
    const pose = restPose();
    arrayToPose(a, pose);
    pose.spin = 0;
    const socket = weaponPoint(pose, 1, options.offAlong), dir = vSub(weaponPoint(pose, 1, options.offAlong + 1), socket);
    const from = vSub(socket, shoulderAt(s, -1)), [lo, hi] = options.offSlide ?? [0, 0];
    // |from + k dir| <= r: the k nearest 0 that satisfies it, inside [lo, hi].
    const r = (RIG.upperArm + RIG.foreArm) * 0.97, bq = vDot(from, dir), cq = vDot(from, from) - r * r;
    let k = 0;
    if (cq > 0) {
      const disc = bq * bq - cq;
      if (disc < 0) k = -bq;
      else { const k1 = -bq - Math.sqrt(disc), k2 = -bq + Math.sqrt(disc); k = Math.abs(k1) < Math.abs(k2) ? k1 : k2; }
      k = clamp(k, lo, hi);
    }
    a[26] = k;
    arm(-1, vAdd(socket, vScale(dir, k)), null, s.edgeL, s.poleL, 11, 'off');
  } else {
    arm(-1, s.handL, s.wristL ? null : s.bladeL, s.edgeL, s.poleL, 11, 'left');
    if (s.wristL) { a[15] = s.wristL[0]; a[16] = s.wristL[1]; a[17] = s.wristL[2]; }
  }
  for (const c of outOfLimits(a)) {
    const i = CHANNELS.indexOf(c);
    issue(`${c} = ${a[i].toFixed(2)} outside [${LIMITS[i][0]}, ${LIMITS[i][1]}]`);
  }
  return a;
}
