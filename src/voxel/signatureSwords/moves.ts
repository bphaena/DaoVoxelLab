/**
 * The four sword forms: a carry, a three-hit combo whose last hit is the finisher, and a Heavy.
 * Keys are in the figure's frame (feet at the origin, facing -Z, +X its right, shoulders at y 1.38).
 *
 * Timing follows the driver's contract (`src/combat/strikeTiming.ts`): a combo hit is live from the
 * click, a Heavy is let go from its coil at t = 0.16 and lands 0.12 s later, 0.13 s between blows.
 */
import type { KeySpec } from '../../combat/anim/bake';
import type { Marks } from '../../combat/anim/sample';
import type { Carry } from '../../combat/anim/tracks';
import { SWORD_FORMS, type SignatureMove, type SignatureSwordId } from './schema';
import { STAND, back, carry, chain, leftAs, solo, wound, type Hold, type Stance } from './track';

const LIGHT = (strikeClose: number, recover: number): Marks => ({ anticipate: 0, strikeOpen: 0, strikeClose, recover });
const HEAVY = (strikeClose: number, recover: number): Marks => ({ anticipate: 0.16, strikeOpen: 0.2, strikeClose, recover });
/** Seconds a Heavy of `hits` blows lasts from its release, as the driver has it, and when they land. */
const heavyCue = (hits: number): { seconds: number; contact: number[] } => {
  const seconds = 0.54 + 0.13 * (hits - 1);
  return { seconds, contact: Array.from({ length: hits }, (_, i) => 0.16 + (0.12 + 0.13 * i) / seconds) };
};

// ============================================================================ Cloud-Swallow Twin Sabers

/** Right saber on guard, the left one cocked high behind it like a raised wing. */
const SWALLOW: Stance = {
  ...STAND,
  handR: [0.3, 1.12, -0.4], bladeR: [-0.16, 0.34, -0.93], edgeR: [0, -0.93, -0.34],
  handL: [-0.42, 1.5, -0.2], bladeL: [0.2, 0.78, -0.6], edgeL: [0, -0.6, -0.78],
};
const RAISED = { handR: [0.5, 1.56, 0], bladeR: [0.3, 0.85, 0.42], edgeR: [-0.2, 0.42, -0.88] } as const satisfies Partial<Stance>;
/** Both sabers doing the same, as in a mirror. */
const both = (k: Parameters<typeof leftAs>[0]): Partial<KeySpec> => ({ ...k, ...leftAs(k) });
const swallowCombo = chain(SWALLOW, [
  // Two cuts in one breath: the right falls across while the left goes up, then the left follows it.
  { id: 'swallow_1', lead: 'L', marks: LIGHT(0.72, 0.8), cue: { seconds: 0.34, contact: [0.3, 0.58] }, keys: [
    { t: 0.14, ...RAISED, handL: [-0.3, 1.3, -0.3], bladeL: [0.1, 0.7, -0.7], edgeL: [0, -0.7, -0.7], waistYaw: -0.4, hipYaw: -0.1 },
    { t: 0.3, handR: [0.04, 1.2, -0.54], bladeR: [-0.35, 0, -0.94], edgeR: [-0.6, -0.78, 0.2], handL: [-0.46, 1.52, -0.06], bladeL: [-0.3, 0.9, 0.3], edgeL: [0.2, 0.3, -0.9], waistYaw: 0.25, hipYaw: 0.1, stride: 0.8, legLead: 0.3, legTrail: -0.25 },
    { t: 0.44, handR: [-0.02, 0.98, -0.42], bladeR: [-0.7, -0.42, -0.57], edgeR: [-0.5, -0.75, 0.4], ...leftAs(RAISED), waistYaw: 0.35 },
    { t: 0.58, handR: [0.32, 1.1, -0.36], bladeR: [0.1, -0.15, -0.97], edgeR: [0.9, -0.3, 0.1], handL: [-0.02, 1.2, -0.54], bladeL: [0.35, 0, -0.94], edgeL: [0.6, -0.78, 0.2], waistYaw: -0.25, hipYaw: -0.1 },
    { t: 0.74, ease: 'hold', handR: [0.52, 1.14, -0.14], bladeR: [0.72, 0.1, -0.68], edgeR: [0.68, 0, 0.72], handL: [0.0, 1.04, -0.52], bladeL: [0.66, -0.36, -0.66], edgeL: [0.5, -0.75, 0.4], waistYaw: -0.5, hipYaw: -0.15 },
  ] },
  // Round to the right on the front foot with both wings out, and shut them like scissors on coming about.
  { id: 'swallow_2', lead: 'L', marks: LIGHT(0.72, 0.8), cue: { seconds: 0.46, contact: [0.3, 0.64] }, keys: [
    { t: 0.24, turn: -0.3, handR: [0.62, 1.34, -0.2], bladeR: [0.94, 0.08, -0.34], edgeR: [0.34, 0, 0.94], handL: [-0.62, 1.34, -0.14], bladeL: [-0.95, 0.08, -0.3], edgeL: [0.3, 0, -0.95], waistYaw: -0.15, hipYaw: 0, crouch: 0.06, stride: 1, legLead: 0.25, legTrail: -0.5 },
    { t: 0.48, turn: -0.84, handR: [0.6, 1.36, -0.16], bladeR: [0.92, 0.16, -0.36], edgeR: [-0.36, 0, -0.92], handL: [-0.6, 1.36, -0.16], bladeL: [-0.92, 0.16, -0.36], edgeL: [0.36, 0, -0.92], waistYaw: 0, legTrail: -0.35 },
    { t: 0.66, turn: -1, handR: [0.02, 1.32, -0.5], bladeR: [-0.62, 0.1, -0.78], edgeR: [-0.78, 0, 0.62], handL: [-0.02, 1.2, -0.5], bladeL: [0.62, 0.1, -0.78], edgeL: [0.78, 0, 0.62], leanFwd: 0.16, crouch: 0.1, legLead: 0.45, legTrail: -0.35 },
    { t: 0.78, ease: 'hold', handR: [-0.06, 1.26, -0.44], bladeR: [-0.84, 0.02, -0.54], edgeR: [-0.54, 0, 0.84], handL: [0.06, 1.14, -0.44], bladeL: [0.84, 0.02, -0.54], edgeL: [0.54, 0, 0.84], leanFwd: 0.18 },
  ] },
  // Rising Swallow: down between the heels, then both edges up the same line and the body off the ground after them.
  { id: 'swallow_3', lead: 'R', marks: LIGHT(0.58, 0.8), cue: { seconds: 0.6, contact: [0.39], launch: true }, keys: [
    { t: 0.1, ...both({ handR: [0.56, 1.12, -0.26], bladeR: [0.9, 0.1, -0.42], edgeR: [0.42, 0, 0.9] }), crouch: 0.2, leanFwd: 0.2, legLead: 0.45, legTrail: -0.4 },
    { t: 0.22, ease: 'hold', ...both({ handR: [0.56, 0.86, 0.06], bladeR: [0.55, -0.22, 0.8], edgeR: [0.5, -0.5, -0.6] }), crouch: 0.34, leanFwd: 0.32, stride: 1, legLead: 0.5, legTrail: -0.45 },
    { t: 0.31, ...both({ handR: [0.44, 0.86, -0.3], bladeR: [0.3, -0.4, -0.86], edgeR: [0, 0.86, -0.4] }), crouch: 0.2, leanFwd: 0.22 },
    { t: 0.39, handR: [0.22, 1.36, -0.52], bladeR: [0, 0.3, -0.95], edgeR: [0, 0.95, 0.3], ...leftAs({ handR: [0.26, 1.26, -0.5], bladeR: [0.06, 0.15, -0.99], edgeR: [0, 0.99, 0.15] }), crouch: 0, lift: 0.12, leanFwd: 0.05, legLead: 0.6, legTrail: -0.3 },
    { t: 0.54, ease: 'hold', handR: [0.26, 2.32, -0.18], bladeR: [0.12, 0.98, 0.1], edgeR: [0, -0.1, 0.99], ...leftAs({ handR: [0.34, 2.24, -0.16], bladeR: [0.3, 0.94, 0.1], edgeR: [0, -0.1, 0.99] }), lift: 0.5, leanFwd: -0.12, legLead: 1.15, legTrail: -0.25 },
    { t: 0.68, handR: [0.62, 2.02, -0.16], bladeR: [0.75, 0.64, 0.1], edgeR: [0.5, -0.6, 0], ...leftAs({ handR: [0.62, 2.02, -0.16], bladeR: [0.75, 0.64, 0.1], edgeR: [0.5, -0.6, 0] }), lift: 0.42, leanFwd: 0, legLead: 0.7, legTrail: -0.15 },
    { t: 0.86, handR: [0.42, 1.06, -0.34], bladeR: [0.2, 0.3, -0.93], edgeR: [0, -0.93, -0.3], handL: [-0.48, 1.22, -0.28], bladeL: [-0.1, 0.6, -0.79], edgeL: [0, -0.79, -0.6], lift: 0, crouch: 0.14, leanFwd: 0.1, legLead: 0.3, legTrail: -0.25 },
    back(SWALLOW),
  ] },
]);

// Twin Cyclone Dash: wound up low to the left, let go, and two turns with both blades out carry the body forward.
const swallowHeavy = solo(SWALLOW, { id: 'swallow_heavy', lead: 'L', marks: HEAVY(0.68, 0.78), cue: { ...heavyCue(2), travel: 4 }, keys: [
  { t: 0.16, ease: 'hold', handR: [0.0, 1.06, -0.44], bladeR: [-0.9, 0.04, -0.42], edgeR: [-0.42, 0, 0.9], handL: [-0.56, 1.14, 0.1], bladeL: [-0.84, 0.1, 0.5], edgeL: [-0.5, 0, -0.84], waistYaw: 0.75, hipYaw: 0.3, crouch: 0.22, leanFwd: 0.16, stride: 1, legLead: 0.5, legTrail: -0.45 },
  { t: 0.28, turn: -0.35, handR: [0.62, 1.16, -0.24], bladeR: [0.95, 0.02, -0.3], edgeR: [0.3, 0, 0.95], handL: [-0.62, 1.18, -0.06], bladeL: [-0.97, 0.06, 0.2], edgeL: [-0.2, 0, -0.97], waistYaw: -0.1, hipYaw: 0, crouch: 0.12, leanFwd: 0.1, legLead: 0.35, legTrail: -0.6 },
  { t: 0.62, turn: -1.85, handR: [0.62, 1.22, -0.2], bladeR: [0.96, 0.06, -0.26], edgeR: [0.26, 0, 0.96], handL: [-0.62, 1.26, -0.06], bladeL: [-0.97, 0.1, 0.2], edgeL: [-0.2, 0, -0.97], crouch: 0.08 },
  { t: 0.76, ease: 'hold', turn: -2, handR: [0.58, 1.2, 0.0], bladeR: [0.93, 0.12, 0.3], edgeR: [-0.3, 0, 0.93], handL: [-0.3, 1.2, -0.48], bladeL: [0.2, 0.1, -0.97], edgeL: [0.97, 0, 0.2], waistYaw: -0.5, hipYaw: -0.15, crouch: 0.16, leanFwd: 0.12, legLead: 0.55, legTrail: -0.45 },
  back(SWALLOW),
] });

// ============================================================================ Thunder-Jade Straight Jian

/** A scholar's guard: the point at the opponent's eyes, the free hand folded behind the back. */
const THUNDER: Stance = {
  ...STAND, handR: [0.28, 1.14, -0.38], bladeR: [-0.14, 0.4, -0.9], edgeR: [0, -0.9, -0.4],
  handL: [-0.3, 1.02, 0.24], wristL: [0, 0, 0],
};
const thunderCombo = chain(THUNDER, [
  // Right ear to left hip, one clean line.
  { id: 'thunder_1', lead: 'R', marks: LIGHT(0.56, 0.64), cue: { seconds: 0.28, contact: [0.34] }, keys: [
    { t: 0.16, handR: [0.48, 1.58, 0], bladeR: [0.28, 0.82, 0.5], edgeR: [-0.2, 0.5, -0.84], handL: [-0.24, 1.24, -0.34], waistYaw: -0.45, hipYaw: -0.15 },
    { t: 0.36, handR: [0.1, 1.24, -0.56], bladeR: [-0.28, 0.08, -0.96], edgeR: [-0.55, -0.8, 0.1], handL: [-0.36, 1.14, -0.12], waistYaw: 0.15, hipYaw: 0.1, stride: 0.8, legLead: 0.35, legTrail: -0.25, leanFwd: 0.08 },
    { t: 0.56, ease: 'hold', handR: [-0.06, 1.0, -0.42], bladeR: [-0.74, -0.42, -0.52], edgeR: [-0.5, -0.75, 0.4], handL: [-0.48, 1.12, 0.1], waistYaw: 0.55, hipYaw: 0.15 },
  ] },
  // The wrist turns the point up and over (a parry), and flicks the blade out to the right.
  { id: 'thunder_2', lead: 'R', marks: LIGHT(0.66, 0.72), cue: { seconds: 0.32, contact: [0.5] }, keys: [
    { t: 0.24, handR: [-0.02, 1.3, -0.48], bladeR: [-0.3, 0.93, -0.2], edgeR: [0.5, 0, -0.86], handL: [-0.34, 1.2, -0.2], waistYaw: 0.3, leanFwd: 0, legLead: 0.2, legTrail: -0.15 },
    { t: 0.4, handR: [0.16, 1.44, -0.5], bladeR: [0.15, 0.8, -0.58], edgeR: [0.9, -0.2, -0.3], waistYaw: 0 },
    { t: 0.54, handR: [0.44, 1.36, -0.42], bladeR: [0.5, 0.02, -0.86], edgeR: [0.8, -0.35, 0.45], handL: [-0.44, 1.2, -0.02], waistYaw: -0.3, legLead: 0.35, legTrail: -0.3 },
    { t: 0.66, ease: 'hold', handR: [0.56, 1.24, -0.2], bladeR: [0.88, -0.22, -0.42], edgeR: [0.3, -0.6, 0.7], handL: [-0.42, 1.24, -0.16], waistYaw: -0.5, hipYaw: -0.15 },
  ] },
  // Sky-Piercing Lunge: the hilt drawn back to the ear behind two pointing fingers, then everything in one line.
  { id: 'thunder_3', lead: 'R', marks: LIGHT(0.64, 0.78), cue: { seconds: 0.5, contact: [0.42], travel: 2.5 }, keys: [
    { t: 0.24, ease: 'hold', handR: [0.5, 1.44, 0.1], bladeR: [-0.16, 0.05, -0.98], edgeR: [0, -1, 0], handL: [0.04, 1.36, -0.54], waistYaw: -0.75, hipYaw: -0.25, crouch: 0.12, leanFwd: -0.04, stride: 1, legLead: 0.6, legTrail: -0.2 },
    { t: 0.42, handR: [0.08, 1.24, -0.94], bladeR: [0, 0.16, -0.99], edgeR: [0, -0.99, -0.14], handL: [-0.42, 1.36, 0.36], waistYaw: 0.85, hipYaw: 0.4, leanFwd: 0.4, crouch: 0.16, legLead: 0.72, legTrail: -0.78 },
    { t: 0.62, ease: 'hold', handR: [0.08, 1.25, -0.95], leanFwd: 0.42 },
    { t: 0.82, handR: [0.24, 1.2, -0.56], bladeR: [-0.1, 0.46, -0.88], edgeR: [0, -0.88, -0.46], handL: [-0.4, 1.1, 0.24], waistYaw: 0.2, hipYaw: 0.1, leanFwd: 0.12, crouch: 0.07, legLead: 0.4, legTrail: -0.3 },
    back(THUNDER),
  ] },
]);

// Three-Point Thrust Flurry: brow, heart, throat; each thrust a little deeper than the last.
const thunderHeavy = solo(THUNDER, { id: 'thunder_heavy', lead: 'R', marks: HEAVY(0.74, 0.82), cue: { ...heavyCue(3), travel: 2 }, keys: [
  { t: 0.16, ease: 'hold', handR: [0.44, 1.3, 0.06], bladeR: [-0.14, 0.04, -0.99], edgeR: [0, -1, 0], handL: [-0.04, 1.34, -0.54], waistYaw: -0.75, hipYaw: -0.25, crouch: 0.14, stride: 1, legLead: 0.35, legTrail: -0.3 },
  { t: 0.3, handR: [0.12, 1.5, -0.78], bladeR: [0, 0.2, -0.98], edgeR: [0, -0.98, -0.2], handL: [-0.38, 1.3, 0.1], waistYaw: 0.5, hipYaw: 0.2, leanFwd: 0.2, crouch: 0.1, legLead: 0.6, legTrail: -0.45 },
  { t: 0.385, handR: [0.34, 1.26, -0.32], bladeR: [-0.05, 0.02, -1], edgeR: [0, -1, 0], handL: [-0.3, 1.3, -0.28], waistYaw: -0.15, hipYaw: 0, leanFwd: 0.16 },
  { t: 0.465, handR: [0.14, 1.12, -0.84], bladeR: [0.02, -0.1, -0.99], edgeR: [0, -0.99, 0.1], handL: [-0.4, 1.24, 0.14], waistYaw: 0.55, hipYaw: 0.2, leanFwd: 0.28, crouch: 0.14, legLead: 0.55, legTrail: -0.6 },
  { t: 0.55, handR: [0.34, 1.24, -0.4], bladeR: [-0.05, 0.04, -1], edgeR: [0, -1, 0], handL: [-0.28, 1.28, -0.34], waistYaw: -0.15, hipYaw: 0, leanFwd: 0.22 },
  { t: 0.64, handR: [0.08, 1.22, -0.94], bladeR: [0, 0.06, -1], edgeR: [0, -1, 0], handL: [-0.42, 1.28, 0.34], waistYaw: 0.85, hipYaw: 0.4, leanFwd: 0.42, crouch: 0.16, legLead: 0.7, legTrail: -0.76 },
  { t: 0.75, ease: 'hold' },
  { t: 0.88, handR: [0.24, 1.2, -0.54], bladeR: [-0.1, 0.42, -0.9], edgeR: [0, -0.9, -0.42], handL: [-0.38, 1.1, 0.2], waistYaw: 0.2, hipYaw: 0.1, leanFwd: 0.12, crouch: 0.05, legLead: 0.35, legTrail: -0.25 },
  back(THUNDER),
] });

// ============================================================================ Crimson-Lotus Broad Dao

/** The broad blade stood upright by the right shoulder, an open palm in front. */
const LOTUS: Stance = {
  ...STAND, handR: [0.38, 1.1, -0.34], bladeR: [0.16, 0.93, -0.32], edgeR: [0, -0.32, -0.93],
  handL: [-0.16, 1.24, -0.44], wristL: [0.5, 0, 0],
};
const lotusCombo = chain(LOTUS, [
  // A level sweep through most of a half turn, thrown by the shoulders.
  { id: 'lotus_1', lead: 'R', marks: LIGHT(0.64, 0.72), cue: { seconds: 0.36, contact: [0.4] }, keys: [
    wound(-1.0, { t: 0.18, handR: [0.5, 1.42, 0], bladeR: [0.66, 0.5, 0.55], edgeR: [-0.6, 0, 0.7], handL: [-0.28, 1.24, -0.34], stride: 1, legLead: 0.05, legTrail: -0.1 }),
    wound(0.1, { t: 0.4, handR: [0.2, 1.3, -0.52], bladeR: [-0.1, 0.02, -0.99], edgeR: [-1, 0, 0.1], handL: [-0.38, 1.16, -0.16], legLead: 0.45, legTrail: -0.3, leanFwd: 0.06 }),
    wound(1.15, { t: 0.62, ease: 'hold', handR: [0.12, 1.2, -0.46], bladeR: [-0.5, -0.12, -0.86], edgeR: [-0.86, 0, 0.5], handL: [-0.48, 1.16, 0], leanFwd: 0.1 }),
  ] },
  // The body unwinds the other way and keeps going: a full turn to the right, the blade drawn round backhand.
  { id: 'lotus_2', lead: 'L', marks: LIGHT(0.76, 0.82), cue: { seconds: 0.5, contact: [0.6] }, keys: [
    wound(0.7, { t: 0.2, turn: -0.25, handR: [0.06, 1.24, -0.48], bladeR: [-0.5, -0.02, -0.86], edgeR: [0.86, 0, -0.5], handL: [-0.5, 1.26, -0.06], leanFwd: 0.02, crouch: 0.08, legLead: 0.2, legTrail: -0.45 }),
    wound(0.1, { t: 0.46, turn: -0.78, handR: [0.22, 1.28, -0.54], bladeR: [0.1, 0.04, -0.99], edgeR: [0.99, 0, 0.1], handL: [-0.52, 1.3, 0.06], crouch: 0.06, legTrail: -0.5 }),
    wound(-0.9, { t: 0.74, ease: 'hold', turn: -1, handR: [0.48, 1.26, -0.36], bladeR: [0.6, 0.06, -0.8], edgeR: [0.8, 0, 0.6], handL: [-0.36, 1.26, -0.26], crouch: 0.08, legLead: 0.4, legTrail: -0.35 }),
  ] },
  // Round to the left with the blade climbing overhead, off the ground, and straight down.
  { id: 'lotus_3', lead: 'R', marks: LIGHT(0.74, 0.82), cue: { seconds: 0.68, contact: [0.62], slam: true }, keys: [
    wound(-0.5, { t: 0.2, turn: 0.16, handR: [0.56, 1.34, -0.12], bladeR: [0.9, 0.44, 0], edgeR: [0, 0, 1], handL: [-0.4, 1.3, -0.24], crouch: 0.14, legLead: 0.3, legTrail: -0.4 }),
    { t: 0.38, turn: 0.66, hipYaw: 0, waistYaw: -0.1, handR: [0.42, 2.0, -0.12], bladeR: [0.5, 0.78, 0.38], edgeR: [-0.3, 0.45, -0.7], handL: [-0.54, 1.72, -0.14], crouch: 0, lift: 0.3, leanFwd: -0.06, legLead: 0.9, legTrail: -0.2 },
    { t: 0.5, turn: 0.97, waistYaw: 0, handR: [0.24, 2.14, -0.18], bladeR: [0.06, 0.72, 0.69], edgeR: [0, 0.69, -0.72], handL: [-0.48, 1.8, -0.16], lift: 0.36, leanFwd: -0.08, legLead: 0.95, legTrail: -0.3 },
    { t: 0.64, ease: 'hold', turn: 1, waistYaw: 0.05, hipYaw: 0.05, handR: [0.28, 0.82, -0.58], bladeR: [-0.16, -0.26, -0.95], edgeR: [0, -0.96, 0.26], handL: [-0.52, 1.1, 0.06], lift: 0, crouch: 0.28, leanFwd: 0.34, legLead: 0.55, legTrail: -0.6 },
    { t: 0.74, ease: 'hold' },
    { t: 0.88, waistYaw: 0.05, hipYaw: 0, handR: [0.34, 1.06, -0.46], bladeR: [0.05, 0.5, -0.86], edgeR: [0, -0.86, -0.5], handL: [-0.3, 1.2, -0.3], crouch: 0.07, leanFwd: 0.1, legLead: 0.35, legTrail: -0.25 },
    back(LOTUS),
  ] },
]);

// Lotus Rising Cleave: sunk low with the blade behind, ripped up the line, and one slow turn at the top like a flower opening.
const lotusHeavy = solo(LOTUS, { id: 'lotus_heavy', lead: 'R', marks: HEAVY(0.6, 0.84), cue: { ...heavyCue(1), launch: true }, keys: [
  wound(-0.75, { t: 0.16, ease: 'hold', crouch: 0.32, leanFwd: 0.2, handR: [0.42, 0.86, -0.06], bladeR: [0.2, -0.24, -0.95], edgeR: [0, 0.95, -0.24], handL: [-0.34, 1.0, -0.3], stride: 1, legLead: 0.5, legTrail: -0.35 }),
  wound(-0.05, { t: 0.27, crouch: 0.1, leanFwd: 0.14, handR: [0.3, 1.1, -0.54], bladeR: [0.02, 0, -1], edgeR: [0, 1, 0], handL: [-0.46, 1.1, -0.1], legLead: 0.6, legTrail: -0.35 }),
  wound(0.5, { t: 0.382, crouch: 0, lift: 0.28, leanFwd: -0.06, handR: [0.24, 1.92, -0.44], bladeR: [0, 0.8, -0.6], edgeR: [0, 0.6, 0.8], handL: [-0.58, 1.5, 0.02], legLead: 0.9, legTrail: -0.3 }),
  { t: 0.56, turn: 0.55, hipYaw: 0, waistYaw: 0, lift: 0.56, leanFwd: -0.04, handR: [0.34, 2.44, -0.06], bladeR: [0.1, 0.99, 0.08], edgeR: [0, -0.1, 0.99], handL: [-0.72, 2.12, -0.06], legLead: 0.7, legTrail: -0.3 },
  { t: 0.74, turn: 1, lift: 0.26, leanFwd: 0, handR: [0.56, 1.8, -0.2], bladeR: [0.35, 0.92, -0.05], edgeR: [0.2, 0, -0.98], handL: [-0.56, 1.7, -0.26], legLead: 0.4, legTrail: -0.1 },
  { t: 0.88, lift: 0, crouch: 0.14, leanFwd: 0.08, handR: [0.42, 1.06, -0.36], bladeR: [0.16, 0.86, -0.45], edgeR: [0, -0.45, -0.86], handL: [-0.24, 1.16, -0.42], legLead: 0.35, legTrail: -0.3 },
  back(LOTUS),
] });

// ============================================================================ Obsidian Mountain Greatsword

/** Both hands on the long grip, the left below the right toward the pommel. */
export const GREAT_HOLD: Hold = { offAlong: -0.32, offSlide: [-0.06, 0.16] };
const MOUNTAIN: Stance = { ...STAND, handR: [0.06, 1.27, -0.45], bladeR: [0.26, 0.82, -0.5], edgeR: [0, -0.5, -0.86] };
/**
 * The pommel has to pass the body somewhere: in every key the blade lies to the right of where the
 * chest faces, so the long grip runs past the left ribs and it is the trunk that aims the cut.
 */
const GROUNDED = wound(0.9, { t: 0, handR: [0.08, 0.84, -0.49], bladeR: [0.72, -0.27, -0.64], edgeR: [0.02, -0.96, 0.29] });
const BOUNCED = wound(0.85, { t: 0, handR: [0.08, 0.94, -0.49], bladeR: [0.73, -0.13, -0.67], edgeR: [0.01, -0.98, 0.14] });
/** The slab lifted back out, on its way to the guard. */
const LIFTED = wound(0.6, { t: 0, handR: [0.07, 1.14, -0.48], bladeR: [0.63, 0.44, -0.63], edgeR: [0.14, -0.88, -0.44] });
const obsidianCombo = chain(MOUNTAIN, [
  // Off the right shoulder and down across to the left foot.
  { id: 'obsidian_1', lead: 'R', marks: LIGHT(0.66, 0.74), cue: { seconds: 0.62, contact: [0.46] }, keys: [
    wound(-0.8, { t: 0.24, ease: 'hold', handR: [0.3, 1.52, -0.18], bladeR: [0.56, 0.72, 0.4], edgeR: [-0.3, 0.4, -0.85], stride: 1, legLead: -0.1, legTrail: 0.15, leanFwd: -0.08 }),
    wound(0.65, { t: 0.45, handR: [0.07, 1.28, -0.5], bladeR: [0.69, 0.12, -0.71], edgeR: [-0.42, -0.8, -0.34], legLead: 0.45, legTrail: -0.3, leanFwd: 0.12 }),
    wound(1.6, { t: 0.64, ease: 'hold', handR: [0.07, 1.13, -0.46], bladeR: [0.66, -0.3, -0.7], edgeR: [-0.64, -0.6, -0.3], leanFwd: 0.18, crouch: 0.1, legLead: 0.5, legTrail: -0.45 }),
  ] },
  // Hauled back at shin height, the whole body sunk behind it.
  { id: 'obsidian_2', lead: 'R', marks: LIGHT(0.68, 0.76), cue: { seconds: 0.62, contact: [0.42] }, keys: [
    wound(1.55, { t: 0.18, handR: [0.07, 1.0, -0.48], bladeR: [0.69, -0.2, -0.7], edgeR: [0.7, 0, 0.69], leanFwd: 0.14, crouch: 0.24 }),
    wound(0.7, { t: 0.42, handR: [0.07, 0.96, -0.48], bladeR: [0.72, -0.22, -0.65], edgeR: [0.67, 0, 0.73], leanFwd: 0.14, crouch: 0.3, legLead: 0.5, legTrail: -0.55 }),
    wound(-0.6, { t: 0.66, ease: 'hold', handR: [0.08, 1.1, -0.49], bladeR: [0.77, -0.06, -0.63], edgeR: [0.63, 0, 0.77], leanFwd: 0.08, crouch: 0.18, legLead: 0.45, legTrail: -0.4 }),
  ] },
  // Whirlwind Slam: once round with the blade level behind the turn, then up, over and into the ground.
  { id: 'obsidian_3', lead: 'R', marks: LIGHT(0.76, 0.86), cue: { seconds: 1.05, contact: [0.34, 0.66], slam: true }, keys: [
    wound(-0.7, { t: 0.14, handR: [0.08, 1.16, -0.49], bladeR: [0.77, 0.02, -0.63], edgeR: [-0.63, 0, -0.77], crouch: 0.16, leanFwd: 0.04, legLead: 0.35, legTrail: -0.35 }),
    wound(-0.4, { t: 0.32, turn: 0.42, handR: [0.08, 1.22, -0.49], bladeR: [0.77, 0.06, -0.63], edgeR: [-0.63, 0, -0.77], crouch: 0.1, legLead: 0.25, legTrail: -0.5 }),
    wound(-0.5, { t: 0.46, turn: 0.84, handR: [0.28, 1.52, -0.26], bladeR: [0.62, 0.72, 0], edgeR: [-0.5, 0.2, -0.8], crouch: 0, lift: 0.16, legLead: 0.5, legTrail: -0.25 }),
    { t: 0.55, turn: 0.99, hipYaw: 0, waistYaw: 0, handR: [0.14, 2.1, -0.14], bladeR: [0.16, 0.84, 0.52], edgeR: [0, 0.52, -0.84], poleR: [0.5, -0.2, -0.85], lift: 0.28, leanFwd: -0.06, legLead: 0.8, legTrail: -0.3 },
    { ...GROUNDED, t: 0.67, ease: 'hold', turn: 1, poleR: null, lift: 0, crouch: 0.26, leanFwd: 0.34, legLead: 0.55, legTrail: -0.6 },
    { ...BOUNCED, t: 0.72, crouch: 0.22, leanFwd: 0.3 },
    { ...GROUNDED, t: 0.79, ease: 'hold', crouch: 0.26, leanFwd: 0.33 },
    { ...LIFTED, t: 0.91, crouch: 0.07, leanFwd: 0.1, legLead: 0.35, legTrail: -0.25 },
    back(MOUNTAIN),
  ] },
], GREAT_HOLD);

// Earth-Splitter Vault Slam: a deep coil, a leap with the slab behind the head, and all of it into the ground.
const obsidianHeavy = solo(MOUNTAIN, { id: 'obsidian_heavy', lead: 'R', marks: HEAVY(0.58, 0.72), cue: { ...heavyCue(1), slam: true, travel: 2 }, keys: [
  { t: 0.16, ease: 'hold', waistYaw: -0.55, hipYaw: -0.25, handR: [0.4, 1.12, -0.24], bladeR: [0.5, 0.74, 0.42], edgeR: [0, 0.5, -0.86], crouch: 0.32, leanFwd: 0.14, stride: 1, legLead: 0.5, legTrail: -0.4 },
  { t: 0.28, waistYaw: 0, hipYaw: 0, handR: [0.14, 2.44, -0.14], bladeR: [0.12, 0.8, 0.58], edgeR: [0, 0.58, -0.8], poleR: [0.5, -0.2, -0.85], crouch: 0, lift: 0.64, leanFwd: -0.06, legLead: 1.15, legTrail: -0.5 },
  { ...GROUNDED, t: 0.375, ease: 'hold', poleR: null, lift: 0, crouch: 0.3, leanFwd: 0.36, legLead: 0.55, legTrail: -0.6 },
  { ...BOUNCED, t: 0.44, crouch: 0.25, leanFwd: 0.31 },
  { ...GROUNDED, t: 0.54, ease: 'hold', crouch: 0.28, leanFwd: 0.34 },
  { ...LIFTED, t: 0.82, crouch: 0.07, leanFwd: 0.1, legLead: 0.35, legTrail: -0.25 },
  back(MOUNTAIN),
] }, GREAT_HOLD);

// ============================================================================ tables

export const SWORD_MOVES: Readonly<Record<string, SignatureMove>> = Object.fromEntries(
  [...swallowCombo, swallowHeavy, ...thunderCombo, thunderHeavy, ...lotusCombo, lotusHeavy, ...obsidianCombo, obsidianHeavy].map((m) => [m.id, m]),
);

/** How each sword rides in the hands between moves. */
export const SWORD_CARRIES: Readonly<Record<SignatureSwordId, Carry>> = {
  cloud_swallow_sabers: carry('swallow', SWALLOW, true),
  thunder_jade_jian: carry('thunder', THUNDER, true),
  crimson_lotus_dao: carry('lotus', LOTUS, true),
  obsidian_greatsword: carry('obsidian', MOUNTAIN, true, GREAT_HOLD),
};

/** The moves of one sword: three combo hits, then the Heavy. */
export const movesOf = (id: SignatureSwordId): SignatureMove[] => [...SWORD_FORMS[id].combo, SWORD_FORMS[id].heavy].map((m) => SWORD_MOVES[m]);
