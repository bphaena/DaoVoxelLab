/**
 * The keyframe tables: one track per move id. Keys say where the hands are and where the blade
 * points, in the figure's frame (feet at the origin, facing -Z, +X its right, a cultivator 1.8
 * tall with shoulders at y 1.38); `bake.ts` turns them into joint angles at load.
 *
 * A combo is a CHAIN: each move starts in the pose the one before it ended in, so a string of
 * clicks reads as one flowing form. A chain's last move, and every Heavy and Dash art, ends in the
 * class's ready stance.
 */
import { arrayToPose, mirrorArray, restPose, type BodyPose } from './pose';
import { BAKE_ISSUES, STAND, applyKey, bakeStance, mirrorStance, type KeySpec, type Stance } from './bake';
import { slopesOf, type Marks, type Move } from './sample';

export interface MoveSpec {
  id: string;
  marks: Marks;
  keys: KeySpec[];
  /** Authored right-handed, thrown from the left. */
  mirror?: boolean;
  lead?: 'L' | 'R';
  /** False: legs, hips and waist only. */
  arms?: boolean;
}

interface Built {
  move: Move;
  end: Stance;
  endPose: Float64Array;
}

function build(from: Stance, fromPose: Float64Array | null, spec: MoveSpec, offAlong: number | null): Built {
  const issue = (t: number) => (what: string): void => void BAKE_ISSUES.push({ move: spec.id, t, what });
  let stance = spec.mirror ? mirrorStance(from) : from;
  let pose: Float64Array;
  if (fromPose) {
    pose = new Float64Array(fromPose);
    if (spec.mirror) mirrorArray(pose, pose);
  } else pose = bakeStance(stance, null, { offAlong }, issue(0));
  const times = [0], keys = [pose], holds = [true];
  for (const k of spec.keys) {
    if (k.t <= times[times.length - 1]) throw new Error(`move '${spec.id}': keys must be in order, after t = 0`);
    stance = applyKey(stance, k);
    pose = bakeStance(stance, pose, { offAlong }, issue(k.t));
    times.push(k.t);
    keys.push(pose);
    holds.push(k.ease === 'hold');
  }
  if (times[times.length - 1] < 1) {
    times.push(1);
    keys.push(pose);
    holds.push(true);
  }
  const m = spec.marks;
  if (!(m.anticipate >= 0 && m.anticipate <= m.strikeOpen && m.strikeOpen < m.strikeClose && m.strikeClose <= m.recover && m.recover <= 1)) {
    throw new Error(`move '${spec.id}': marks out of order`);
  }
  const move: Move = {
    id: spec.id, times, keys, slopes: slopesOf(times, keys, holds), marks: m, mirrored: !!spec.mirror,
    offHand: offAlong != null ? 'grip' : 'free', offAlong, lead: spec.lead ?? 'L', arms: spec.arms ?? true,
  };
  const endPose = new Float64Array(pose);
  if (spec.mirror) mirrorArray(endPose, endPose);
  return { move, end: spec.mirror ? mirrorStance(stance) : stance, endPose };
}

export const MOVES: Record<string, Move> = {};
/** What each arm does between moves, per thing carried. */
export const CARRIES: Record<string, Carry> = {};

export interface Carry {
  pose: BodyPose;
  /** The carry holds the left arm too (else it swings free with the stride). */
  left: boolean;
}

function add(b: Built): Built {
  if (MOVES[b.move.id]) throw new Error(`duplicate move '${b.move.id}'`);
  MOVES[b.move.id] = b.move;
  return b;
}

/** A combo: each move starts where the one before it ended. */
function chain(ready: Stance, specs: MoveSpec[], offAlong: number | null = null): void {
  let at = ready, pose: Float64Array | null = null;
  for (const spec of specs) {
    const b = add(build(at, pose, spec, offAlong));
    at = b.end;
    pose = b.endPose;
  }
}

/** A move on its own, from the ready stance. */
function solo(ready: Stance, spec: MoveSpec, offAlong: number | null = null): void {
  add(build(ready, null, spec, offAlong));
}

function carry(id: string, stance: Stance, left: boolean, offAlong: number | null = null): void {
  const pose = restPose();
  arrayToPose(bakeStance(stance, null, { offAlong }, (what) => void BAKE_ISSUES.push({ move: `carry:${id}`, t: 0, what })), pose);
  pose.offHand = offAlong != null ? 'grip' : 'free';
  CARRIES[id] = { pose, left };
}

/** Back to `ready` at the end of a move: its arms, its waist, feet under the body. */
const back = (ready: Stance, t = 1): KeySpec => ({
  t, hipYaw: ready.hipYaw, waistYaw: ready.waistYaw, waistPitch: ready.waistPitch, waistRoll: ready.waistRoll,
  handR: ready.handR, bladeR: ready.bladeR, edgeR: ready.edgeR, ...(ready.wristR ? { wristR: ready.wristR } : {}),
  handL: ready.handL, bladeL: ready.bladeL, edgeL: ready.edgeL, ...(ready.wristL ? { wristL: ready.wristL } : {}),
  legLead: 0, legTrail: 0, stride: 0, lift: 0, crouch: 0, leanFwd: 0, headYaw: 0,
});

const LIGHT = (strikeClose: number, recover: number): Marks => ({ anticipate: 0, strikeOpen: 0, strikeClose, recover });
/** A Heavy is let go from its coil at t = 0.16 and lands 0.12 s of 0.54 s later (t = 0.38). */
const HEAVY: Marks = { anticipate: 0.16, strikeOpen: 0.2, strikeClose: 0.55, recover: 0.66 };
/** A Dash art lands 0.2 s into 0.49 s (t = 0.40). */
const DASH: Marks = { anticipate: 0.3, strikeOpen: 0.32, strikeClose: 0.62, recover: 0.72 };

// ============================================================================ fists

/** Hands up, elbows down. Empty hands point nowhere, so the wrists are left alone. */
const GUARD: Stance = { ...STAND, handR: [0.2, 1.26, -0.3], handL: [-0.18, 1.3, -0.36], wristR: [0, 0, 0], wristL: [0, 0, 0] };

chain(GUARD, [
  // Jab: the right hip and shoulder go in with the fist.
  { id: 'fist_1', marks: LIGHT(0.4, 0.55), keys: [
    { t: 0.32, ease: 'hold', handR: [0.1, 1.38, -0.66], handL: [-0.2, 1.28, -0.24], waistYaw: 0.35, hipYaw: 0.15, leanFwd: 0.08 },
    { t: 0.62, handR: [0.16, 1.32, -0.42], waistYaw: 0.15, hipYaw: 0.05, leanFwd: 0.03 },
    { t: 1, handR: GUARD.handR, handL: GUARD.handL, waistYaw: 0, hipYaw: 0, leanFwd: 0 },
  ] },
  // Cross: the rear hand, thrown across with the whole trunk turning over the front foot.
  { id: 'fist_2', mirror: true, marks: LIGHT(0.44, 0.6), keys: [
    { t: 0.36, ease: 'hold', handR: [0, 1.4, -0.76], handL: [-0.22, 1.25, -0.12], waistYaw: 0.7, hipYaw: 0.35, leanFwd: 0.14, stride: 0.6, legLead: 0.2, legTrail: -0.25 },
    { t: 0.66, handR: [0.12, 1.34, -0.45], waistYaw: 0.3, hipYaw: 0.12, leanFwd: 0.05, stride: 0.3, legLead: 0.1, legTrail: -0.1 },
    { t: 1, handR: GUARD.handR, handL: GUARD.handL, waistYaw: 0, hipYaw: 0, leanFwd: 0, stride: 0, legLead: 0, legTrail: 0 },
  ] },
  // Palm: drawn back to the ribs, then driven out flat.
  { id: 'fist_3', marks: LIGHT(0.5, 0.62), keys: [
    { t: 0.16, handR: [0.32, 1.16, 0.02], waistYaw: -0.4 },
    { t: 0.44, ease: 'hold', handR: [0.1, 1.3, -0.7], handL: [-0.24, 1.2, -0.16], waistYaw: 0.55, hipYaw: 0.25, leanFwd: 0.16 },
    { t: 0.7, handR: [0.16, 1.3, -0.44], waistYaw: 0.2, hipYaw: 0.08, leanFwd: 0.05 },
    { t: 1, handR: GUARD.handR, handL: GUARD.handL, waistYaw: 0, hipYaw: 0, leanFwd: 0 },
  ] },
  // The closer: a front kick off the right leg, arms thrown back for balance.
  { id: 'fist_4', lead: 'R', marks: LIGHT(0.5, 0.7), keys: [
    { t: 0.14, stride: 1, legLead: 0.8, legTrail: -0.1, leanFwd: -0.12, waistYaw: -0.2, handR: [0.42, 1.1, -0.04], handL: [-0.3, 1.22, -0.2] },
    { t: 0.4, ease: 'hold', legLead: 1.5, legTrail: -0.18, leanFwd: -0.28, waistYaw: -0.35, handR: [0.5, 1.02, 0.04], handL: [-0.44, 1.1, -0.06] },
    { t: 0.7, legLead: 0.5, legTrail: -0.05, leanFwd: -0.08, stride: 0.8, waistYaw: -0.1 },
    back(GUARD),
  ] },
]);

// Palm Strike: both hands drawn to the rear hip, feet set, then both palms driven out together.
solo(GUARD, { id: 'fist_heavy', marks: HEAVY, keys: [
  { t: 0.16, ease: 'hold', handR: [0.32, 1.06, 0.08], handL: [0.1, 1.1, -0.16], waistYaw: -0.7, crouch: 0.12, stride: 1, legLead: 0.12, legTrail: -0.12 },
  { t: 0.34, handR: [0.12, 1.3, -0.6], handL: [-0.14, 1.24, -0.42], waistYaw: 0.1, hipYaw: 0.15, leanFwd: 0.3, crouch: 0.08, legLead: 0.3, legTrail: -0.3 },
  { t: 0.52, ease: 'hold' },
  { t: 0.8, handR: [0.18, 1.28, -0.4], handL: [-0.18, 1.28, -0.38], waistYaw: 0, hipYaw: 0.05, leanFwd: 0.08, crouch: 0.02, legLead: 0.1, legTrail: -0.1 },
  back(GUARD),
] });

// Flying Kick: carried by the dash, the right leg goes out level and the body lies back behind it.
solo(GUARD, { id: 'fist_dash', lead: 'R', marks: DASH, keys: [
  { t: 0.3, ease: 'hold', stride: 1, legLead: 0.9, legTrail: -0.5, leanFwd: -0.2, lift: 0.2, handR: [0.46, 1.12, -0.02], handL: [-0.36, 1.3, -0.2] },
  { t: 0.42, legLead: 1.55, legTrail: -0.95, leanFwd: -0.45, lift: 0.3, handR: [0.54, 1.04, 0.06], handL: [-0.42, 1.35, -0.3] },
  { t: 0.62, ease: 'hold' },
  { t: 0.82, legLead: 0.5, legTrail: -0.3, leanFwd: -0.1, lift: 0.08 },
  back(GUARD),
] });

// The kick on its own key, whatever is in hand: legs, hips and waist only.
solo(GUARD, { id: 'kick', lead: 'R', arms: false, marks: { anticipate: 0.3, strikeOpen: 0.32, strikeClose: 0.62, recover: 0.75 }, keys: [
  { t: 0.3, ease: 'hold', stride: 1, legLead: 0.85, legTrail: -0.1, leanFwd: -0.14, waistYaw: -0.25 },
  { t: 0.46, ease: 'hold', legLead: 1.5, legTrail: -0.18, leanFwd: -0.3, waistYaw: -0.38 },
  { t: 0.75, legLead: 0.5, legTrail: -0.05, leanFwd: -0.08, waistYaw: -0.1 },
  back(GUARD),
] });

// ============================================================================ jian

/** Sword low in front of the right hip, point up at the opponent's throat; off hand in sword-fingers at the left hip. */
const JIAN: Stance = {
  ...STAND, handR: [0.3, 1.0, -0.3], bladeR: [-0.12, 0.62, -0.78], edgeR: [0, -0.7, -0.7],
  handL: [-0.26, 0.98, -0.14], wristL: [0, 0, 0],
};

chain(JIAN, [
  // Diagonal cut: whipped up past the right ear, down across to the left hip. The wrist leads.
  { id: 'jian_1', marks: LIGHT(0.56, 0.62), keys: [
    { t: 0.14, handR: [0.46, 1.5, 0.02], bladeR: [0.25, 0.85, 0.45], edgeR: [-0.2, 0.2, -1], waistYaw: -0.4 },
    { t: 0.36, handR: [0.12, 1.22, -0.5], bladeR: [-0.25, 0.1, -0.96], edgeR: [-0.55, -0.8, -0.2], waistYaw: 0.1 },
    { t: 0.54, ease: 'hold', handR: [-0.05, 1.0, -0.38], bladeR: [-0.72, -0.45, -0.52], edgeR: [-0.5, -0.75, 0.4], handL: [-0.36, 1.0, 0.05], waistYaw: 0.5 },
  ] },
  // Backhand return: the same line ridden back up, left hip to right shoulder.
  { id: 'jian_2', marks: LIGHT(0.6, 0.66), keys: [
    { t: 0.38, handR: [0.18, 1.18, -0.5], bladeR: [0.25, 0.3, -0.92], edgeR: [-0.5, -0.8, -0.2], waistYaw: 0.05 },
    { t: 0.58, ease: 'hold', handR: [0.5, 1.36, -0.12], bladeR: [0.82, 0.5, -0.28], edgeR: [-0.4, -0.85, 0.2], handL: [-0.3, 1.05, -0.2], waistYaw: -0.45 },
  ] },
  // Thrust with a step in, and a flick of the point as it comes back.
  { id: 'jian_3', lead: 'R', marks: LIGHT(0.56, 0.7), keys: [
    { t: 0.2, handR: [0.32, 1.12, 0], bladeR: [-0.05, 0.03, -1], edgeR: [0, -1, 0], handL: [-0.15, 1.28, -0.42], waistYaw: -0.6, stride: 1, legLead: 0.15, legTrail: -0.1 },
    { t: 0.46, ease: 'hold', handR: [0.08, 1.3, -0.7], bladeR: [0, 0.02, -1], handL: [-0.42, 1.15, 0.25], waistYaw: 0.55, hipYaw: 0.2, leanFwd: 0.28, legLead: 0.7, legTrail: -0.45 },
    { t: 0.66, handR: [0.14, 1.26, -0.58], bladeR: [0.05, 0.42, -0.9], waistYaw: 0.35, hipYaw: 0.1, leanFwd: 0.15, legLead: 0.4, legTrail: -0.25 },
    back(JIAN),
  ] },
]);

// Piercing Thrust: coiled at the hip behind the off hand's point, then the whole body goes down the line.
solo(JIAN, { id: 'jian_heavy', lead: 'R', marks: HEAVY, keys: [
  { t: 0.16, ease: 'hold', handR: [0.36, 1.04, 0.1], bladeR: [-0.08, 0.02, -1], edgeR: [0, -1, 0], handL: [-0.12, 1.3, -0.5], waistYaw: -0.8, hipYaw: -0.3, crouch: 0.12, stride: 1, legLead: -0.2, legTrail: 0.25 },
  { t: 0.34, handR: [0.04, 1.27, -0.82], bladeR: [0, 0, -1], handL: [-0.4, 1.12, 0.3], waistYaw: 0.8, hipYaw: 0.35, leanFwd: 0.42, crouch: 0.1, legLead: 0.9, legTrail: -0.6 },
  { t: 0.52, ease: 'hold' },
  { t: 0.8, handR: [0.26, 1.1, -0.4], bladeR: [-0.08, 0.3, -0.95], handL: [-0.3, 1.02, -0.05], waistYaw: 0.2, hipYaw: 0.1, leanFwd: 0.1, crouch: 0.04, legLead: 0.3, legTrail: -0.2 },
  back(JIAN),
] });

// Dash-and-Slash: the blade rides at the left hip through the dash and is drawn across on arrival.
solo(JIAN, { id: 'jian_dash', marks: DASH, keys: [
  { t: 0.3, ease: 'hold', handR: [-0.12, 1.02, -0.22], bladeR: [-0.55, 0.15, 0.82], edgeR: [-0.8, 0, -0.55], waistYaw: 0.75 },
  { t: 0.48, handR: [0.28, 1.2, -0.48], bladeR: [0.35, 0.1, -0.93], edgeR: [0.9, 0, 0.35], waistYaw: -0.15 },
  { t: 0.62, ease: 'hold', handR: [0.55, 1.28, 0.02], bladeR: [0.96, 0.2, 0.12], edgeR: [0.12, 0, 0.99], handL: [-0.36, 1.05, 0.1], waistYaw: -0.8 },
  back(JIAN),
] });

carry('jian', JIAN, false);

// ============================================================================ tools

/** The repair hammer stands up out of the fist (its haft is the grip's +Y, so `edge` is haft-down). */
const HAMMER: Stance = { ...STAND, handR: [0.32, 1.0, -0.3], bladeR: [0, -0.34, -0.94], edgeR: [0, -0.94, 0.34], wristL: [0, 0, 0] };
solo(HAMMER, { id: 'hammer', marks: { anticipate: 0.3, strikeOpen: 0.32, strikeClose: 0.66, recover: 0.72 }, keys: [
  { t: 0.3, handR: [0.42, 1.5, 0], bladeR: [0, 0.87, -0.5], edgeR: [0, -0.5, -0.87], waistYaw: -0.2 },
  { t: 0.6, ease: 'hold', handR: [0.26, 1.04, -0.48], bladeR: [0, -0.64, -0.77], edgeR: [0, -0.77, 0.64], waistYaw: 0.2, leanFwd: 0.1 },
  back(HAMMER),
] });
carry('hammer', HAMMER, false);

/** A launcher sits at the right of the chest; its grip is aimed by the avatar, so the wrist here is only a turn on top. */
const LAUNCHER: Stance = { ...STAND, handR: [0.32, 1.22, -0.26], wristR: [0, 0, 0], handL: [0.02, 1.14, -0.34], wristL: [0, 0, 0] };
solo(LAUNCHER, { id: 'recoil', marks: { anticipate: 0, strikeOpen: 0, strikeClose: 0.3, recover: 0.4 }, keys: [
  { t: 0.22, ease: 'hold', handR: [0.33, 1.26, -0.12], wristR: [0.3, 0, 0], handL: [0.04, 1.18, -0.22], waistYaw: -0.12, leanFwd: -0.08 },
  back(LAUNCHER),
] });
carry('launcher', LAUNCHER, true);

/** The grapple bracer: forearm level, so the hook looks down the arm. */
carry('bracer', { ...STAND, handR: [0.3, 1.1, -0.27], wristR: [-Math.PI / 2, 0, 0], poleR: [0, -1, 0.05] }, false);
/** The flying-sword talisman floats over an open hand. */
carry('talisman', { ...STAND, handR: [0.3, 1.12, -0.3], bladeR: [0, 0, -1], edgeR: [0, -1, 0] }, false);
