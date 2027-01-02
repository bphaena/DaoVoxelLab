/**
 * Six clips that are not attacks out of a combo: cultivation, flight, courtesy and triumph.
 * Fists are measured from the point between the shoulders (x right, y up, z back), feet are spots
 * on the ground, a positive yaw turns to the left.
 */
import { bakeClip, type Clip, type ClipSpec, type FootAt, type Key } from './clip';

export const CLIP_IDS = ['meditate_lotus', 'breakthrough_surge', 'grapple_slingshot', 'kinetic_slash_peak', 'martial_salute_fist_palm', 'victory_flourish'] as const;
export type ClipId = (typeof CLIP_IDS)[number];

const L0: FootAt = [-0.12, 0], R0: FootAt = [0.12, 0];
const EASY = { wristR: [0, 0, 0], wristL: [0, 0, 0] } satisfies Partial<Key>;
/** Standing easy, empty-handed. */
const STANDING = { ...EASY, R: [0.36, -0.53, -0.08], L: [-0.36, -0.53, -0.08], footL: L0, footR: R0 } satisfies Partial<Key>;
const SQUARE = { hipYaw: 0, waistYaw: 0, waistPitch: 0, waistRoll: 0, crouch: 0, lift: 0, leanFwd: 0, headYaw: 0, rise: 0, flip: 0, look: 0, poleR: null, poleL: null } satisfies Partial<Key>;
const HOME = { ...SQUARE, ...STANDING } satisfies Partial<Key>;
/** Standing with a blade: low before the right hip, the point up at the other's throat. */
const ARMED = { ...STANDING, R: [0.32, -0.4, -0.26], bladeR: [-0.1, 0.5, -0.86], edgeR: [0, -0.86, -0.5], wristR: undefined } satisfies Partial<Key>;

// ============================================================================ meditate_lotus

/** Ankles crossed, knees out level with the hips: the seat itself, once off the ground. */
const LOTUS = { crouch: 0.4, footL: [0.06, -0.3, 1.75, 0.3], footR: [-0.05, -0.36, -1.75, 0.34] } satisfies Partial<Key>;
const ON_KNEES = { R: [0.45, -0.37, -0.22], L: [-0.45, -0.37, -0.22], poleR: [1, -0.5, 0.3], poleL: [-1, -0.5, 0.3] } satisfies Partial<Key>;

const meditate: ClipSpec = {
  id: 'meditate_lotus', name: 'Lotus Breath', seconds: 7.2, contact: 0.5, loop: [0.2, 0.8], palm: [0.1, 0.9], from: STANDING,
  keys: [
    { t: 0.07, R: [0.72, 0.05, -0.12], L: [-0.72, 0.05, -0.12], crouch: 0.06, look: 0.15 },
    { t: 0.12, R: [0.34, 0.56, -0.12], L: [-0.34, 0.56, -0.12], crouch: 0.2, rise: 0.12, footL: [-0.06, -0.14, 0.9, 0.16, 0.4], footR: [0.06, -0.18, -0.9, 0.2, 0.4] },
    { t: 0.2, beat: 'hold', ...LOTUS, ...ON_KNEES, rise: 0.22, look: -0.12 },
    // In: the hands leave the knees, gather at the belly and carry the breath up to the heart.
    { t: 0.3, R: [0.1, -0.34, -0.34], L: [-0.1, -0.28, -0.3], poleR: [1, -0.3, 0.2], poleL: [-1, -0.3, 0.2], rise: 0.24, waistPitch: 0.1, look: -0.2 },
    { t: 0.5, beat: 'hold', R: [0.06, 0.06, -0.36], L: [-0.08, -0.2, -0.34], rise: 0.5, waistPitch: -0.14, look: 0.18 },
    // Out: pressed away to both sides, and back to the knees.
    { t: 0.62, R: [0.66, -0.06, -0.3], L: [-0.66, -0.06, -0.3], poleR: [1, -0.5, 0.3], poleL: [-1, -0.5, 0.3], rise: 0.4, waistPitch: -0.04, look: 0 },
    { t: 0.8, beat: 'hold', ...ON_KNEES, rise: 0.22, waistPitch: 0, look: -0.12 },
    { t: 0.89, crouch: 0.3, rise: 0.06, R: [0.5, -0.4, -0.1], L: [-0.5, -0.4, -0.1], footL: [-0.08, -0.16, 0.9, 0.1, 0.5], footR: [0.08, -0.16, -0.9, 0.1, 0.5] },
    { t: 1, ...HOME },
  ],
};

// ============================================================================ breakthrough_surge

const breakthrough: ClipSpec = {
  id: 'breakthrough_surge', name: 'Breakthrough Surge', seconds: 2.5, contact: 0.48, stop: 0.12, from: STANDING,
  keys: [
    // Wide open to take hold of everything in reach...
    { t: 0.12, R: [0.84, 0.16, -0.02], L: [-0.84, 0.16, -0.02], waistPitch: -0.22, look: 0.25, crouch: 0.08, footL: [-0.34, 0.02, 0.4], footR: [0.34, 0.02, -0.4] },
    // ...and drag it in, down to a knot behind crossed arms.
    { t: 0.42, beat: 'coil', R: [-0.16, -0.24, -0.34], L: [0.16, -0.32, -0.28], poleR: [1, -0.4, -0.2], poleL: [-1, -0.4, -0.2], waistPitch: 0.72, leanFwd: 0.12, crouch: 0.4, look: -0.5 },
    // Then all of it at once: off the ground, chest to the sky, every limb thrown away from it.
    { t: 0.48, beat: 'snap', R: [0.68, 0.5, 0.1], L: [-0.68, 0.5, 0.1], poleR: [1, 0, 0.6], poleL: [-1, 0, 0.6], waistPitch: -0.38, leanFwd: -0.1, crouch: 0, look: 0.55, rise: 1.45, footL: [-0.2, 0.36, 0.2, 0, 1.1], footR: [0.2, 0.06, -0.2, 0.24, 1] },
    { t: 0.76, beat: 'hold', rise: 1.75, look: 0.42 },
    { t: 0.86, rise: 0.1, waistPitch: 0.2, leanFwd: 0.08, crouch: 0.16, look: 0, R: [0.7, -0.1, -0.2], L: [-0.7, -0.1, -0.2], footL: [-0.26, 0, 0.4], footR: [0.26, 0, -0.4] },
    { t: 0.9, beat: 'hold', rise: 0, crouch: 0.3, waistPitch: 0.34, R: [0.6, -0.4, -0.2], L: [-0.6, -0.4, -0.2] },
    { t: 1, ...HOME },
  ],
};

// ============================================================================ grapple_slingshot

/** Head first down the line: one arm up it, the other laid back along the ribs, knees folded in. */
const REEL = {
  flip: 0.14, leanFwd: 0.2, waistPitch: 0.4, look: 0.5, crouch: 0,
  R: [0.33, 0.26, -0.65], L: [-0.4, -0.46, 0.28], poleR: [1, 0, 0.3], poleL: [-1, 0, 0.3],
  footL: [-0.1, 0.06, 0.1, 0.52, 1], footR: [0.1, 0.5, -0.1, 0.34, 1.1],
} satisfies Partial<Key>;
const grapple: ClipSpec = {
  id: 'grapple_slingshot', name: 'Grapple Slingshot', seconds: 1.3, contact: 0.25, loop: [0.36, 0.72], airborne: true, from: { ...STANDING, footL: [-0.12, 0, 0.1, 0.06, 0.6], footR: [0.12, 0.1, -0.1, 0.02, 0.8] },
  keys: [
    // The line goes taut: dragged out long by one hand, legs left behind.
    { t: 0.14, beat: 'coil', R: [0.24, 0.5, -0.24], L: [-0.6, -0.3, 0.1], waistYaw: 0.3, waistPitch: -0.3, leanFwd: -0.2, look: 0.3, footL: [-0.14, -0.26, 0.1, 0.1, 0.3], footR: [0.12, -0.1, -0.1, 0.02, 0.5] },
    { t: 0.25, beat: 'snap', ...REEL, waistYaw: 0.15 },
    { t: 0.36, beat: 'hold', waistYaw: 0.12 },
    // The reel drums through the body, no more than that.
    { t: 0.48, waistYaw: 0.17, waistRoll: 0.05, footR: [0.1, 0.52, -0.1, 0.38, 1.1], L: [-0.43, -0.43, 0.29] },
    { t: 0.6, waistYaw: 0.08, waistRoll: -0.04, footR: [0.1, 0.48, -0.1, 0.31, 1.1], L: [-0.38, -0.48, 0.26] },
    { t: 0.72, beat: 'hold', waistYaw: 0.12, waistRoll: 0, footR: REEL.footR, L: REEL.L },
    // Let go at the top of it: thrown open, feet swinging through.
    { t: 0.84, beat: 'hold', flip: -0.04, leanFwd: -0.2, waistPitch: -0.35, waistYaw: 0, look: 0.1, R: [0.66, 0.36, 0], L: [-0.66, 0.3, 0], footL: [-0.16, -0.5, 0.1, 0.3, 0.2], footR: [0.14, -0.3, -0.1, 0.1, 0.4] },
    { t: 1, ...HOME, footL: [-0.12, 0, 0.1, 0.06, 0.6], footR: [0.12, 0.1, -0.1, 0.02, 0.8] },
  ],
};

// ============================================================================ kinetic_slash_peak

const slash: ClipSpec = {
  id: 'kinetic_slash_peak', name: 'Kinetic Slash', seconds: 1.15, contact: 0.46, stop: 0.16, armed: true, from: ARMED,
  keys: [
    // Hand to the left hip, blade laid back along the scabbard side, the whole trunk wound over it.
    { t: 0.38, beat: 'coil', hipYaw: 0.4, waistYaw: 0.5, waistPitch: 0.3, leanFwd: 0.16, crouch: 0.37, headYaw: -0.1, look: 0.1, R: [-0.28, -0.4, -0.16], bladeR: [-0.42, -0.12, 0.9], edgeR: [-0.9, 0, -0.42], poleR: [0.6, -0.7, -0.4], L: [-0.4, -0.4, 0.06], poleL: [-0.8, 0, 0.8], footR: [0.16, -0.42, 0], footL: [-0.2, 0.42, 0.9, 0, 0.3] },
    // Gone: a body's length of ground, and the arm flung out flat behind the cut.
    { t: 0.46, beat: 'snap', via: { hipYaw: 0, waistYaw: 0, waistPitch: 0.2, leanFwd: 0.28, crouch: 0.38, R: [0.24, -0.12, -0.52], bladeR: [-0.1, 0.06, -1], edgeR: [1, 0, -0.1], poleR: null, L: [-0.56, -0.2, -0.16] }, hipYaw: -0.3, waistYaw: -0.6, waistPitch: 0.16, waistRoll: -0.1, leanFwd: 0.34, crouch: 0.4, headYaw: 0.1, look: 0.15, R: [0.84, 0.12, 0.37], bladeR: [0.95, 0.1, 0.28], edgeR: [0.28, 0, -0.95], poleR: [0.2, -1, 0.3], L: [-0.68, 0.02, -0.4], poleL: [-0.4, -1, 0], go: [0, -1.7], footR: [0.18, -2.26, -0.1], footL: [-0.16, -0.98, 0.7, 0, 0.8] },
    { t: 0.8, beat: 'hold', crouch: 0.385, leanFwd: 0.32 },
    { t: 1, ...SQUARE, ...ARMED, go: [0, -1.7], footL: [-0.12, -1.7], footR: [0.12, -1.7] },
  ],
};

// ============================================================================ martial_salute_fist_palm

const FIST_IN_PALM = { R: [0.07, -0.1, -0.46], L: [-0.06, -0.08, -0.49], poleR: [1, -0.25, 0.1], poleL: [-1, -0.25, 0.1], bladeL: [0.25, 0.95, -0.1], edgeL: [0, -0.1, -1], wristL: undefined } satisfies Partial<Key>;
const salute: ClipSpec = {
  id: 'martial_salute_fist_palm', name: 'Fist and Palm Salute', seconds: 2, contact: 0.33, stop: 0.06, palm: [0.12, 0.95], from: STANDING,
  keys: [
    // The heels come together and both arms draw a wide circle...
    { t: 0.13, R: [0.72, -0.3, -0.14], L: [-0.72, -0.3, -0.14], bladeL: [-0.8, -0.4, -0.4], edgeL: [0, -0.1, -1], look: 0.08, footL: [-0.07, 0, 0.3], footR: [0.07, 0, -0.3] },
    { t: 0.27, beat: 'coil', R: [0.62, 0.06, -0.36], L: [-0.62, 0.06, -0.36], bladeL: [-0.3, 0.9, -0.3], poleR: [1, -0.5, 0], poleL: [-1, -0.5, 0], waistPitch: -0.1 },
    // ...that shuts with a clap before the heart.
    { t: 0.33, beat: 'snap', ...FIST_IN_PALM, waistPitch: 0 },
    { t: 0.43, beat: 'hold' },
    // The bow is from the hips, and it is held.
    { t: 0.56, beat: 'hold', waistPitch: 0.6, leanFwd: 0.14, look: -0.5, R: [0.07, -0.24, -0.42], L: [-0.06, -0.22, -0.45] },
    { t: 0.72, beat: 'hold', waistPitch: 0.63 },
    { t: 0.86, beat: 'hold', ...FIST_IN_PALM, waistPitch: 0, leanFwd: 0, look: 0 },
    { t: 1, ...HOME },
  ],
};

// ============================================================================ victory_flourish

const victory: ClipSpec = {
  id: 'victory_flourish', name: 'Victory Flourish', seconds: 3.2, contact: 0.36, stop: 0.08, armed: true, sheathe: 0.62, from: ARMED,
  keys: [
    // Two wheels of the blade at the right side, one across the front.
    { t: 0.06, R: [0.48, -0.2, -0.34], bladeR: [0, 0.1, -1], edgeR: [0, -1, -0.1], poleR: [1, -0.6, 0.3], spin: 0, waistYaw: -0.2, footL: [-0.16, -0.16, 0.1], footR: [0.2, 0.14, -0.5] },
    { t: 0.18, R: [0.5, 0.02, -0.34], spin: -2, waistYaw: -0.35, crouch: 0.08 },
    { t: 0.27, R: [0.14, -0.06, -0.48], spin: -3, waistYaw: 0.3, crouch: 0.16, L: [-0.5, -0.3, 0.14] },
    { t: 0.33, beat: 'hold', R: [0.34, -0.3, -0.36], bladeR: [0.2, -0.3, -0.93], edgeR: [0, -0.93, 0.3], waistYaw: -0.25, crouch: 0.26, waistPitch: 0.25, look: -0.1 },
    // Straight up, the whole body under it.
    { t: 0.36, beat: 'snap', R: [0.3, 0.56, -0.06], bladeR: [0.1, 0.99, -0.05], edgeR: [0, -0.05, -1], poleR: [1, 0, 0.2], waistYaw: -0.1, waistPitch: -0.3, crouch: 0, lift: 0.04, look: 0.45, L: [-0.5, -0.36, 0.12], poleL: [-1, 0, 0.3], footL: [-0.2, -0.24, 0.1], footR: [0.2, 0.2, -0.6, 0, 0.5] },
    { t: 0.5, beat: 'hold', look: 0.4 },
    // Over the shoulder and home.
    { t: 0.58, beat: 'hold', R: [0.42, 0.48, 0.0], bladeR: [-0.55, -0.78, 0.2], edgeR: [0.78, -0.55, 0], poleR: null, waistPitch: 0.05, lift: 0, waistYaw: 0.15, look: -0.05, L: [-0.34, -0.5, -0.1], poleL: null },
    { t: 0.62, beat: 'hold', R: [0.44, 0.42, 0.05], bladeR: [-0.58, -0.81, 0.02], waistPitch: 0.12, crouch: 0.06 },
    { t: 0.69, beat: 'coil', wristR: [0, 0, 0], R: [0.4, -0.3, 0.02], L: [-0.3, -0.34, -0.16], poleR: null, waistYaw: -0.4, waistPitch: 0.16, crouch: 0.24, look: 0 },
    // A fist for the crowd.
    { t: 0.73, beat: 'snap', R: [0.34, 0.54, -0.14], poleR: [1, 0, 0], L: [-0.32, -0.38, 0.02], poleL: [-1, 0, 0.5], waistYaw: 0.15, waistPitch: -0.24, crouch: 0, look: 0.3 },
    { t: 0.9, beat: 'hold', look: 0.26 },
    { t: 1, ...HOME },
  ],
};

export const CLIPS: Readonly<Record<ClipId, Clip>> = {
  meditate_lotus: bakeClip(meditate), breakthrough_surge: bakeClip(breakthrough), grapple_slingshot: bakeClip(grapple),
  kinetic_slash_peak: bakeClip(slash), martial_salute_fist_palm: bakeClip(salute), victory_flourish: bakeClip(victory),
};
