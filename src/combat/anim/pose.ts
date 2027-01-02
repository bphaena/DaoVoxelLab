/**
 * A body pose: the joint angles a martial move sets on the player's figure. Pure numbers; the
 * avatar applies them and does not know what a jian is.
 *
 * The figure faces -Z, +X is its right, +Y is up. Angles are radians.
 *
 * - `hipYaw`, `waistYaw`: a turn about the vertical, positive to the figure's LEFT (three.js +Y).
 * - `waistPitch`: positive bends the torso forward. `waistRoll`: positive tips it to the left.
 * - A shoulder is `[forward, out, twist]`: the upper arm hangs straight down at zero. `forward`
 *   (negative: behind) and `out` (away from the body's midline; negative: across the chest) are the
 *   two parts of ONE swing, straight from the hanging arm to where it points, so nothing is odd
 *   about an arm at rest. `twist` then turns the arm about its own length, which is what picks the
 *   plane the elbow bends in. An elbow bends one way only, 0 = straight.
 * - A wrist is the grip socket in the forearm's space, `[pitch, yaw, roll]`: at zero the held item
 *   points across the forearm (the way a blade points forward from a hanging fist), pitch -PI/2
 *   lays it in line with the arm. `spin` turns the item end over end in the fist, in whole TURNS:
 *   the one channel without a limit (a bo staff wheels).
 * - Left-side channels are written as the right side's mirror image, so `mirror()` is a swap.
 */
import { clamp } from './math';

export type Euler3 = [number, number, number];

export interface BodyPose {
  /** Pelvis turn: the stance the legs stand in. */
  hipYaw: number;
  /** Torso over pelvis. */
  waistYaw: number;
  waistPitch: number;
  waistRoll: number;
  shoulderR: Euler3;
  elbowR: number;
  /** The right grip socket. */
  wristR: Euler3;
  shoulderL: Euler3;
  elbowL: number;
  wristL: Euler3;
  /** 'grip': the left arm is solved to hold the weapon's off-hand socket (`reach.ts`). */
  offHand: 'free' | 'grip';
  /** Which leg `legLead` is. */
  lead: 'L' | 'R';
  /** Hip swing of the lead and the trailing leg, forward positive. */
  legLead: number;
  legTrail: number;
  /** 0..1: how far the move's legs replace the run cycle. */
  stride: number;
  /** The body rises (onto the toes, off the ground), in voxels. */
  lift: number;
  /** The body sinks into a wide stance, in voxels. */
  crouch: number;
  /** The whole figure tips forward from the hips. */
  leanFwd: number;
  /** Added to the head's own turn (it already stays on the target while the torso twists). */
  headYaw: number;
  /** Whole turns of the right-hand item about the fist. Unbounded. */
  spin: number;
  /** How far the off hand has slid along the shaft from its socket, toward the point positive (two-handed weapons). */
  slide: number;
}

/** The figure's measurements the poses are solved against (the avatar is built to the same ones). */
export const RIG = {
  /** The waist pivot, above the feet. */
  waistY: 0.93,
  /** A shoulder, from the waist pivot (x is the right one's). */
  shoulderX: 0.3,
  shoulderY: 0.45,
  upperArm: 0.29,
  foreArm: 0.29,
  hipY: 0.86,
  /** The height the whole body leans about. */
  leanY: 0.9,
} as const;

/** Numeric channels in a fixed order, so a pose can be interpolated as a vector. */
export const CHANNELS = [
  'hipYaw', 'waistYaw', 'waistPitch', 'waistRoll',
  'shoulderR.0', 'shoulderR.1', 'shoulderR.2', 'elbowR', 'wristR.0', 'wristR.1', 'wristR.2',
  'shoulderL.0', 'shoulderL.1', 'shoulderL.2', 'elbowL', 'wristL.0', 'wristL.1', 'wristL.2',
  'legLead', 'legTrail', 'stride', 'lift', 'crouch', 'leanFwd', 'headYaw', 'spin', 'slide',
] as const;
export type Channel = (typeof CHANNELS)[number];
export const CHANNEL_COUNT = CHANNELS.length;
export const SPIN = CHANNELS.indexOf('spin');

const SHOULDER: [number, number][] = [[-1.5, 3.15], [-1.7, 3.0], [-2.4, 2.4]];
const WRIST: [number, number][] = [[-2.7, 1.3], [-1.75, 1.75], [-2.0, 2.0]];
/** Anatomical limits per channel, `[low, high]`, in `CHANNELS` order. */
export const LIMITS: readonly (readonly [number, number])[] = [
  [-1.35, 1.35], [-1.3, 1.3], [-0.55, 1.0], [-0.55, 0.55],
  ...SHOULDER, [0, 2.65], ...WRIST,
  ...SHOULDER, [0, 2.65], ...WRIST,
  [-1.6, 1.7], [-1.6, 1.7], [0, 1], [0, 0.7], [0, 0.4], [-0.5, 0.9], [-1.2, 1.2], [-Infinity, Infinity], [-0.8, 0.8],
];

export function restPose(): BodyPose {
  return {
    hipYaw: 0, waistYaw: 0, waistPitch: 0, waistRoll: 0,
    shoulderR: [0, 0, 0], elbowR: 0.15, wristR: [0, 0, 0],
    shoulderL: [0, 0, 0], elbowL: 0.15, wristL: [0, 0, 0],
    offHand: 'free', lead: 'L', legLead: 0, legTrail: 0, stride: 0, lift: 0, crouch: 0, leanFwd: 0, headYaw: 0, spin: 0, slide: 0,
  };
}

export function poseToArray(p: BodyPose, out: number[] | Float64Array): void {
  out[0] = p.hipYaw; out[1] = p.waistYaw; out[2] = p.waistPitch; out[3] = p.waistRoll;
  out[4] = p.shoulderR[0]; out[5] = p.shoulderR[1]; out[6] = p.shoulderR[2]; out[7] = p.elbowR;
  out[8] = p.wristR[0]; out[9] = p.wristR[1]; out[10] = p.wristR[2];
  out[11] = p.shoulderL[0]; out[12] = p.shoulderL[1]; out[13] = p.shoulderL[2]; out[14] = p.elbowL;
  out[15] = p.wristL[0]; out[16] = p.wristL[1]; out[17] = p.wristL[2];
  out[18] = p.legLead; out[19] = p.legTrail; out[20] = p.stride; out[21] = p.lift; out[22] = p.crouch; out[23] = p.leanFwd; out[24] = p.headYaw; out[25] = p.spin; out[26] = p.slide;
}

export function arrayToPose(a: ArrayLike<number>, out: BodyPose): void {
  out.hipYaw = a[0]; out.waistYaw = a[1]; out.waistPitch = a[2]; out.waistRoll = a[3];
  out.shoulderR[0] = a[4]; out.shoulderR[1] = a[5]; out.shoulderR[2] = a[6]; out.elbowR = a[7];
  out.wristR[0] = a[8]; out.wristR[1] = a[9]; out.wristR[2] = a[10];
  out.shoulderL[0] = a[11]; out.shoulderL[1] = a[12]; out.shoulderL[2] = a[13]; out.elbowL = a[14];
  out.wristL[0] = a[15]; out.wristL[1] = a[16]; out.wristL[2] = a[17];
  out.legLead = a[18]; out.legTrail = a[19]; out.stride = a[20]; out.lift = a[21]; out.crouch = a[22]; out.leanFwd = a[23]; out.headYaw = a[24]; out.spin = a[25]; out.slide = a[26];
}

export function copyPose(from: BodyPose, out: BodyPose): BodyPose {
  const a = SCRATCH;
  poseToArray(from, a);
  arrayToPose(a, out);
  out.offHand = from.offHand;
  out.lead = from.lead;
  return out;
}
const SCRATCH = new Float64Array(CHANNEL_COUNT);

/** Hold every channel inside its anatomical limit. */
export function clampPose(p: BodyPose): BodyPose {
  const a = SCRATCH;
  poseToArray(p, a);
  for (let i = 0; i < CHANNEL_COUNT; i++) a[i] = clamp(a[i], LIMITS[i][0], LIMITS[i][1]);
  arrayToPose(a, p);
  return p;
}

/** The channels of a pose vector that lie outside their limits (for tests and the track baker). */
export function outOfLimits(a: ArrayLike<number>, slack = 1e-9): Channel[] {
  const bad: Channel[] = [];
  for (let i = 0; i < CHANNEL_COUNT; i++) if (a[i] < LIMITS[i][0] - slack || a[i] > LIMITS[i][1] + slack) bad.push(CHANNELS[i]);
  return bad;
}

/** Channel indices that change sign in a mirror image (turns about the vertical and the forward axis). */
const FLIP = [0, 1, 3, 24];

/** A pose vector's mirror image: left and right arms swap, turns reverse. In place is fine. */
export function mirrorArray(a: ArrayLike<number>, out: number[] | Float64Array): void {
  for (let i = 0; i < 7; i++) {
    const r = a[4 + i], l = a[11 + i];
    out[4 + i] = l;
    out[11 + i] = r;
  }
  for (let i = 0; i < 4; i++) out[i] = a[i];
  for (let i = 18; i < CHANNEL_COUNT; i++) out[i] = a[i];
  for (const i of FLIP) out[i] = -out[i];
}

/** The same pose thrown from the other side. (A mirrored pose keeps `offHand`; the lead leg swaps.) */
export function mirror(p: BodyPose, out: BodyPose = restPose()): BodyPose {
  const a = new Float64Array(CHANNEL_COUNT);
  poseToArray(p, a);
  mirrorArray(a, a);
  arrayToPose(a, out);
  out.offHand = p.offHand;
  out.lead = p.lead === 'L' ? 'R' : 'L';
  return out;
}

/** `a` toward `b` by `k`, channel by channel; the discrete fields follow whichever side is nearer. */
export function blendPose(a: BodyPose, b: BodyPose, k: number, out: BodyPose): BodyPose {
  const x = new Float64Array(CHANNEL_COUNT), y = new Float64Array(CHANNEL_COUNT);
  poseToArray(a, x);
  poseToArray(b, y);
  for (let i = 0; i < CHANNEL_COUNT; i++) x[i] += (y[i] - x[i]) * k;
  arrayToPose(x, out);
  out.offHand = k < 0.5 ? a.offHand : b.offHand;
  out.lead = k < 0.5 ? a.lead : b.lead;
  return out;
}
