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
import type { Vec3 } from './math';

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

/** A two-handed hold: where along the weapon the off hand grips, and how far it may slide either way. */
interface Off {
  offAlong: number;
  offSlide: readonly [number, number];
}

interface Built {
  move: Move;
  end: Stance;
  endPose: Float64Array;
}

function build(from: Stance, fromPose: Float64Array | null, spec: MoveSpec, off: Off | null): Built {
  const offAlong = off ? off.offAlong : null;
  const issue = (t: number) => (what: string): void => void BAKE_ISSUES.push({ move: spec.id, t, what });
  let stance = spec.mirror ? mirrorStance(from) : from;
  let pose: Float64Array;
  if (fromPose) {
    pose = new Float64Array(fromPose);
    if (spec.mirror) mirrorArray(pose, pose);
  } else pose = bakeStance(stance, null, off ?? {}, issue(0));
  const times = [0], keys = [pose], holds = [true];
  for (const k of spec.keys) {
    if (k.t <= times[times.length - 1]) throw new Error(`move '${spec.id}': keys must be in order, after t = 0`);
    stance = applyKey(stance, k);
    pose = bakeStance(stance, pose, off ?? {}, issue(k.t));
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
function chain(ready: Stance, specs: MoveSpec[], off: Off | null = null): void {
  let at = ready, pose: Float64Array | null = null;
  for (const spec of specs) {
    const b = add(build(at, pose, spec, off));
    at = b.end;
    pose = b.endPose;
  }
}

/** A move on its own, from the ready stance. */
function solo(ready: Stance, spec: MoveSpec, off: Off | null = null): void {
  add(build(ready, null, spec, off));
}

function carry(id: string, stance: Stance, left: boolean, off: Off | null = null): void {
  const pose = restPose();
  arrayToPose(bakeStance(stance, null, off ?? {}, (what) => void BAKE_ISSUES.push({ move: `carry:${id}`, t: 0, what })), pose);
  pose.offHand = off ? 'grip' : 'free';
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
  { t: 0.3, ease: 'hold', stride: 1, legLead: 0.9, legTrail: -0.5, leanFwd: -0.2, lift: 0.2, handR: [0.46, 1.3, 0.1], handL: [-0.36, 1.5, -0.12] },
  { t: 0.42, legLead: 1.55, legTrail: -0.95, leanFwd: -0.45, lift: 0.3, handR: [0.54, 1.3, 0.26], handL: [-0.42, 1.58, -0.05] },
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
    { t: 0.46, ease: 'hold', handR: [0.1, 1.3, -0.86], bladeR: [0, 0.02, -1], handL: [-0.42, 1.15, 0.25], waistYaw: 0.55, hipYaw: 0.2, leanFwd: 0.28, legLead: 0.7, legTrail: -0.45 },
    { t: 0.66, handR: [0.14, 1.26, -0.66], bladeR: [0.05, 0.42, -0.9], waistYaw: 0.35, hipYaw: 0.1, leanFwd: 0.15, legLead: 0.4, legTrail: -0.25 },
    back(JIAN),
  ] },
]);

// Piercing Thrust: coiled at the hip behind the off hand's point, then the whole body goes down the line.
solo(JIAN, { id: 'jian_heavy', lead: 'R', marks: HEAVY, keys: [
  { t: 0.16, ease: 'hold', handR: [0.36, 1.04, 0.1], bladeR: [-0.08, 0.02, -1], edgeR: [0, -1, 0], handL: [-0.12, 1.3, -0.5], waistYaw: -0.8, hipYaw: -0.3, crouch: 0.12, stride: 1, legLead: -0.2, legTrail: 0.25 },
  { t: 0.34, handR: [0.08, 1.2, -1.0], bladeR: [0, 0, -1], handL: [-0.4, 1.12, 0.3], waistYaw: 0.8, hipYaw: 0.35, leanFwd: 0.42, crouch: 0.1, legLead: 0.9, legTrail: -0.6 },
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

// ============================================================================ the body as the engine

/** A vector of the figure's frame, turned `yaw` to the left about the vertical. */
const turnV = (yaw: number, v: Vec3): Vec3 => {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
};

/**
 * A key authored square-on and thrown with the whole body turned `yaw`: the pelvis takes 0.4 of the
 * turn and the waist the rest, and the arms ride it. Two such keys with the same arms are a sweep
 * the shoulders drive, not the wrists.
 */
function turned(yaw: number, k: KeySpec): KeySpec {
  const out: KeySpec = { ...k, hipYaw: yaw * 0.4, waistYaw: yaw * 0.6 };
  for (const f of ['handR', 'bladeR', 'edgeR', 'handL', 'bladeL', 'edgeL'] as const) {
    const v = k[f];
    if (v) out[f] = turnV(yaw, v);
  }
  return out;
}

// ============================================================================ twin daggers

const DAGGERS: Stance = {
  ...STAND,
  handR: [0.24, 1.2, -0.32], bladeR: [-0.1, 0.5, -0.86], edgeR: [0, -0.86, -0.5],
  handL: [-0.24, 1.2, -0.32], bladeL: [0.1, 0.5, -0.86], edgeL: [0, -0.86, -0.5],
};

/** One cut of the flurry: across from the shoulder to the far hip, the waist going with it; the other hand comes back to guard. */
const flurry = (id: string, mirror: boolean): MoveSpec => ({ id, mirror, marks: LIGHT(0.66, 0.74), keys: [
  { t: 0.34, handR: [0.04, 1.26, -0.56], bladeR: [-0.62, 0.2, -0.76], edgeR: [-1, 0, 0], waistYaw: 0.4, handL: [-0.26, 1.18, -0.2], bladeL: [0.1, 0.55, -0.83], edgeL: [0, -0.86, -0.5] },
  { t: 0.66, ease: 'hold', handR: [-0.1, 1.08, -0.42], bladeR: [-0.86, -0.2, -0.47], waistYaw: 0.6 },
] });

chain(DAGGERS, [
  flurry('dagger_1', false), flurry('dagger_2', true), flurry('dagger_3', false), flurry('dagger_4', true),
  // Double cross: both blades meet at the chest and are ripped apart.
  { id: 'dagger_5', marks: LIGHT(0.58, 0.7), keys: [
    { t: 0.24, handR: [-0.04, 1.32, -0.38], bladeR: [-0.6, 0.55, -0.58], edgeR: [1, 0, 0], handL: [0.04, 1.24, -0.38], bladeL: [0.6, 0.55, -0.58], edgeL: [-1, 0, 0], waistYaw: 0, crouch: 0.06 },
    { t: 0.52, ease: 'hold', handR: [0.44, 1.14, -0.34], bladeR: [0.78, -0.1, -0.62], handL: [-0.44, 1.14, -0.34], bladeL: [-0.78, -0.1, -0.62], leanFwd: 0.15 },
    back(DAGGERS),
  ] },
]);

// Cross Cut: arms thrown wide, scissored shut on the first hit and ripped open again on the second.
solo(DAGGERS, { id: 'dagger_heavy', lead: 'R', marks: HEAVY, keys: [
  { t: 0.16, ease: 'hold', handR: [0.5, 1.3, -0.04], bladeR: [0.75, 0.3, -0.59], edgeR: [-0.6, 0, -0.8], handL: [-0.5, 1.3, -0.04], bladeL: [-0.75, 0.3, -0.59], edgeL: [0.6, 0, -0.8], crouch: 0.1, stride: 1, legLead: -0.15, legTrail: 0.2 },
  { t: 0.31, ease: 'hold', handR: [-0.04, 1.3, -0.42], bladeR: [-0.72, 0.1, -0.69], handL: [0.04, 1.2, -0.42], bladeL: [0.72, 0.1, -0.69], leanFwd: 0.25, legLead: 0.6, legTrail: -0.4 },
  { t: 0.38, ease: 'hold' },
  { t: 0.5, ease: 'hold', handR: [0.46, 1.1, -0.32], bladeR: [0.8, -0.15, -0.58], edgeR: [0.6, 0, 0.8], handL: [-0.46, 1.1, -0.32], bladeL: [-0.8, -0.15, -0.58], edgeL: [-0.6, 0, 0.8], leanFwd: 0.3, crouch: 0.14 },
  { t: 0.56, ease: 'hold' },
  { t: 0.82, handR: [0.3, 1.16, -0.3], bladeR: [0.2, 0.3, -0.93], handL: [-0.3, 1.16, -0.3], bladeL: [-0.2, 0.3, -0.93], leanFwd: 0.1, crouch: 0.04, legLead: 0.2, legTrail: -0.15 },
  back(DAGGERS),
] });

// Shadow Step: run low with both blades trailing, and arrive with both points.
solo(DAGGERS, { id: 'dagger_dash', marks: DASH, keys: [
  { t: 0.3, ease: 'hold', handR: [0.46, 1.0, -0.06], bladeR: [0.25, -0.93, 0.25], edgeR: [0, -0.26, -0.97], handL: [-0.46, 1.0, -0.06], bladeL: [-0.25, -0.93, 0.25], edgeL: [0, -0.26, -0.97], leanFwd: 0.4, crouch: 0.12, stride: 1, legLead: 0.8, legTrail: -0.6 },
  { t: 0.42, handR: [0.12, 1.16, -0.66], bladeR: [-0.12, 0, -1], edgeR: [0, -1, 0], handL: [-0.12, 1.16, -0.66], bladeL: [0.12, 0, -1], edgeL: [0, -1, 0], leanFwd: 0.32, crouch: 0.06, legLead: 0.5, legTrail: -0.3 },
  { t: 0.62, ease: 'hold' },
  back(DAGGERS),
] });

carry('daggers', DAGGERS, true);

// ============================================================================ dao

const DAO: Stance = {
  ...STAND, handR: [0.3, 1.02, -0.28], bladeR: [-0.18, 0.55, -0.82], edgeR: [0, -0.83, -0.55],
  handL: [-0.28, 1.0, -0.12], wristL: [0, 0, 0],
};

chain(DAO, [
  // A wide flat sweep, right to left, through most of a half turn: the shoulders throw it.
  { id: 'dao_1', marks: LIGHT(0.6, 0.68), keys: [
    turned(-0.9, { t: 0.16, handR: [0.5, 1.5, 0.08], bladeR: [0.3, 0.7, 0.65], edgeR: [-0.9, 0, 0.44], handL: [-0.3, 1.05, -0.2] }),
    turned(0.1, { t: 0.38, handR: [0.2, 1.3, -0.5], bladeR: [-0.1, 0.05, -0.99], edgeR: [-1, 0, 0], handL: [-0.32, 1.05, -0.1] }),
    turned(1.1, { t: 0.58, ease: 'hold', handR: [0.14, 1.22, -0.45], bladeR: [-0.5, -0.1, -0.86], edgeR: [-0.86, 0, 0.5], handL: [-0.36, 1.05, 0] }),
  ] },
  // And back the way it came, backhand.
  { id: 'dao_2', marks: LIGHT(0.62, 0.7), keys: [
    turned(0, { t: 0.36, handR: [0.2, 1.28, -0.5], bladeR: [0.05, 0, -1], edgeR: [1, 0, 0], handL: [-0.32, 1.05, -0.1] }),
    turned(-1.0, { t: 0.6, ease: 'hold', handR: [0.42, 1.25, -0.3], bladeR: [0.5, 0.05, -0.86], edgeR: [0.86, 0, 0.5], handL: [-0.3, 1.1, -0.2] }),
  ] },
  // The finisher comes over the top with a step.
  { id: 'dao_3', lead: 'R', marks: LIGHT(0.58, 0.72), keys: [
    turned(-0.5, { t: 0.2, handR: [0.4, 1.68, -0.06], bladeR: [0.1, 0.9, 0.42], edgeR: [0, 0.42, -0.9], handL: [-0.3, 1.1, -0.2], stride: 1, legLead: 0.15, legTrail: -0.1 }),
    turned(0.5, { t: 0.46, ease: 'hold', handR: [0.16, 1.1, -0.5], bladeR: [-0.2, -0.5, -0.84], edgeR: [0, -0.86, 0.5], handL: [-0.34, 1.0, 0], leanFwd: 0.22, legLead: 0.65, legTrail: -0.4 }),
    turned(0.2, { t: 0.7, handR: [0.26, 1.06, -0.4], bladeR: [-0.18, 0.1, -0.98], edgeR: [0, -1, 0], leanFwd: 0.1, legLead: 0.3, legTrail: -0.2 }),
    back(DAO),
  ] },
]);

// Rising Cleave: sink, then rip the blade up the line and onto the toes.
solo(DAO, { id: 'dao_heavy', lead: 'R', marks: HEAVY, keys: [
  turned(-0.7, { t: 0.16, ease: 'hold', crouch: 0.3, leanFwd: 0.2, handR: [0.36, 0.9, -0.1], bladeR: [0.1, -0.42, -0.9], edgeR: [0, 0.9, -0.42], handL: [-0.32, 0.8, -0.18], stride: 1, legLead: 0.3, legTrail: -0.2 }),
  turned(0, { t: 0.25, crouch: 0.1, leanFwd: 0.1, handR: [0.3, 1.3, -0.5], bladeR: [0, 0.2, -0.98], edgeR: [0, 0.98, 0.2], handL: [-0.34, 1.0, -0.1], legLead: 0.5, legTrail: -0.3 }),
  turned(0.6, { t: 0.34, ease: 'hold', crouch: 0, lift: 0.14, leanFwd: -0.1, handR: [0.22, 1.92, -0.2], bladeR: [-0.05, 0.95, 0.3], edgeR: [0, -0.3, 0.95], handL: [-0.38, 1.25, 0.05], legLead: 0.35, legTrail: -0.2 }),
  { t: 0.52, ease: 'hold' },
  turned(0.2, { t: 0.8, lift: 0, leanFwd: 0, handR: [0.3, 1.2, -0.36], bladeR: [-0.1, 0.5, -0.86], edgeR: [0, -0.86, -0.5], handL: [-0.3, 1.02, -0.12], legLead: 0.15, legTrail: -0.1 }),
  back(DAO),
] });

// Dash-and-Slash: carried at the left hip through the dash, drawn across on arrival.
solo(DAO, { id: 'dao_dash', marks: DASH, keys: [
  { t: 0.3, ease: 'hold', handR: [-0.12, 1.02, -0.22], bladeR: [-0.55, 0.15, 0.82], edgeR: [-0.8, 0, -0.55], waistYaw: 0.75 },
  { t: 0.48, handR: [0.28, 1.2, -0.48], bladeR: [0.35, 0.1, -0.93], edgeR: [0.9, 0, 0.35], waistYaw: -0.15 },
  { t: 0.62, ease: 'hold', handR: [0.55, 1.28, 0.02], bladeR: [0.96, 0.2, 0.12], edgeR: [0.12, 0, 0.99], handL: [-0.36, 1.05, 0.1], waistYaw: -0.8 },
  back(DAO),
] });

carry('dao', DAO, false);

// ============================================================================ greatsword (zhanmadao)

/** Both hands on the long grip: the left below the right, toward the pommel. */
const GS_HOLD: Off = { offAlong: -0.44, offSlide: [-0.3, 0.26] };
const GREATSWORD: Stance = { ...STAND, handR: [0.08, 1.25, -0.42], bladeR: [0.35, 0.6, -0.72], edgeR: [0, -0.77, -0.64] };

chain(GREATSWORD, [
  // A slow arc the whole body swings, right to left.
  { id: 'greatsword_1', lead: 'R', marks: LIGHT(0.64, 0.72), keys: [
    turned(-1.0, { t: 0.22, handR: [0.2, 1.45, -0.2], bladeR: [0.3, 0.55, 0.78], edgeR: [-0.9, 0, 0.35], stride: 1, legLead: -0.1, legTrail: 0.1 }),
    turned(0, { t: 0.44, handR: [0.1, 1.22, -0.46], bladeR: [-0.1, 0.05, -0.99], edgeR: [-1, 0, 0.1], legLead: 0.35, legTrail: -0.25 }),
    turned(1.0, { t: 0.62, ease: 'hold', handR: [0.08, 1.14, -0.42], bladeR: [-0.45, -0.3, -0.84], edgeR: [-0.85, 0, 0.45], leanFwd: 0.15, legLead: 0.5, legTrail: -0.35 }),
  ] },
  // And hauled back across, rising, to the guard.
  { id: 'greatsword_2', lead: 'R', marks: LIGHT(0.6, 0.7), keys: [
    turned(0.2, { t: 0.3, handR: [0.1, 1.18, -0.46], bladeR: [0.1, -0.1, -0.99], edgeR: [1, 0, 0.1], leanFwd: 0.1, legLead: 0.4, legTrail: -0.3 }),
    turned(-0.9, { t: 0.58, ease: 'hold', handR: [0.2, 1.35, -0.4], bladeR: [0.45, 0.35, -0.82], edgeR: [0.85, 0, 0.5], leanFwd: 0, legLead: 0.2, legTrail: -0.15 }),
    back(GREATSWORD),
  ] },
], GS_HOLD);

// Overhead Cleave: the blade goes over and behind the head, and comes down with a step. It bounces.
solo(GREATSWORD, { id: 'greatsword_heavy', lead: 'R', marks: HEAVY, keys: [
  { t: 0.16, ease: 'hold', handR: [0.12, 1.72, -0.1], bladeR: [0, 0.8, 0.6], edgeR: [0, 0.6, -0.8], poleR: [0.5, -0.2, -0.85], lift: 0.06, leanFwd: -0.12, stride: 1, legLead: -0.15, legTrail: 0.15 },
  { t: 0.26, handR: [0.04, 1.6, -0.4], bladeR: [0, 0.55, -0.83], edgeR: [0, -0.83, -0.55], poleR: null, lift: 0, leanFwd: 0.1, legLead: 0.4, legTrail: -0.3 },
  { t: 0.35, ease: 'hold', handR: [0.06, 1.0, -0.52], bladeR: [0, -0.45, -0.89], edgeR: [0, -0.89, 0.45], leanFwd: 0.3, crouch: 0.12, legLead: 0.75, legTrail: -0.5 },
  { t: 0.43, handR: [0.06, 1.1, -0.5], bladeR: [0, -0.2, -0.98], edgeR: [0, -0.98, 0.2], leanFwd: 0.24, crouch: 0.08 },
  { t: 0.52, ease: 'hold', handR: [0.06, 1.02, -0.52], bladeR: [0, -0.42, -0.91], edgeR: [0, -0.91, 0.42], leanFwd: 0.28, crouch: 0.1 },
  { t: 0.8, handR: [0.08, 1.2, -0.44], bladeR: [0.3, 0.4, -0.87], edgeR: [0, -0.87, -0.4], leanFwd: 0.1, crouch: 0.03, legLead: 0.3, legTrail: -0.2 },
  back(GREATSWORD),
] }, GS_HOLD);

carry('greatsword', GREATSWORD, true, GS_HOLD);

// ============================================================================ spear

/** The right hand drives from the rear; the left guides ahead of it, and the shaft slides through it. */
const SPEAR_HOLD: Off = { offAlong: 0.62, offSlide: [-0.5, 0.25] };
const SPEAR: Stance = { ...STAND, handR: [0.22, 1.1, 0], bladeR: [-0.5, 0.1, -0.86], edgeR: [0, -1, 0] };

chain(SPEAR, [
  // Thrust: drawn back to the hip, then the rear hand runs the shaft out through the front one.
  { id: 'spear_1', marks: LIGHT(0.58, 0.68), keys: [
    { t: 0.14, waistYaw: -0.8, hipYaw: -0.2, handR: [0.3, 1.08, 0.2], bladeR: [-0.28, 0.04, -0.96] },
    { t: 0.38, ease: 'hold', waistYaw: -0.45, hipYaw: 0.1, leanFwd: 0.25, handR: [0.02, 1.24, -0.44], bladeR: [-0.02, 0, -1], stride: 1, legLead: 0.5, legTrail: -0.3 },
  ] },
  // A second, on the high line.
  { id: 'spear_2', marks: LIGHT(0.6, 0.7), keys: [
    { t: 0.18, waistYaw: -0.8, hipYaw: -0.2, leanFwd: 0.05, handR: [0.3, 1.3, 0.16], bladeR: [-0.25, -0.08, -0.96], legLead: 0.2, legTrail: -0.1 },
    { t: 0.42, ease: 'hold', waistYaw: -0.45, hipYaw: 0.1, leanFwd: 0.22, handR: [0.04, 1.4, -0.42], bladeR: [0, -0.14, -0.99], legLead: 0.55, legTrail: -0.35 },
  ] },
  // The butt end comes round low from the right while the point goes back over the left shoulder.
  { id: 'spear_3', marks: LIGHT(0.62, 0.74), keys: [
    { t: 0.22, waistYaw: -0.1, hipYaw: 0, leanFwd: 0.1, handR: [0.14, 1.2, -0.25], bladeR: [-0.75, 0.3, -0.59], legLead: 0.3, legTrail: -0.2 },
    { t: 0.46, ease: 'hold', waistYaw: 0.7, hipYaw: 0.3, leanFwd: 0.12, handR: [0.1, 1.2, -0.5], bladeR: [-0.6, 0.3, 0.74] },
    { t: 0.76, waistYaw: 0.1, hipYaw: 0, leanFwd: 0, handR: [0.22, 1.12, -0.12], bladeR: [-0.72, 0.3, -0.62], legLead: 0.1, legTrail: -0.05 },
    back(SPEAR),
  ] },
], SPEAR_HOLD);

/** The spear held level at the hip, as the body carries it round. */
const SPEAR_LEVEL: KeySpec = { t: 0, handR: [0.3, 1.08, 0], bladeR: [-0.6, -0.12, -0.79], edgeR: [-0.79, 0, 0.6] };

// Sweeping Arc: the arms hold the shaft still and the body turns through 160 degrees under it.
solo(SPEAR, { id: 'spear_heavy', marks: HEAVY, keys: [
  turned(-1.35, { ...SPEAR_LEVEL, t: 0.16, ease: 'hold', crouch: 0.1, stride: 1, legLead: -0.2, legTrail: 0.2 }),
  turned(1.45, { ...SPEAR_LEVEL, t: 0.36, ease: 'hold', crouch: 0.08, legLead: 0.4, legTrail: -0.3 }),
  { t: 0.52, ease: 'hold' },
  turned(0.5, { ...SPEAR_LEVEL, t: 0.8, crouch: 0.02, legLead: 0.15, legTrail: -0.1 }),
  back(SPEAR),
] }, SPEAR_HOLD);

// Lunge: couched through the dash, run out to the full length of both arms on arrival.
solo(SPEAR, { id: 'spear_dash', marks: DASH, keys: [
  { t: 0.3, ease: 'hold', waistYaw: -0.9, hipYaw: -0.2, crouch: 0.1, leanFwd: 0.3, handR: [0.3, 0.98, 0.14], bladeR: [-0.22, 0.03, -0.975], stride: 1, legLead: 0.8, legTrail: -0.6 },
  { t: 0.42, waistYaw: -0.45, hipYaw: 0, leanFwd: 0.45, crouch: 0.05, handR: [0.06, 1.12, -0.54], bladeR: [0, 0, -1], legLead: 0.9, legTrail: -0.7 },
  { t: 0.62, ease: 'hold' },
  back(SPEAR),
] }, SPEAR_HOLD);

carry('spear', SPEAR, true, SPEAR_HOLD);

// ============================================================================ bo staff

const STAFF_HOLD: Off = { offAlong: 0.56, offSlide: [-0.42, 0.24] };
const STAFF: Stance = { ...STAND, handR: [0.24, 0.98, -0.16], bladeR: [-0.6, 0.6, -0.53], edgeR: [0, -0.66, -0.75] };

chain(STAFF, [
  // The top end, down from the right.
  { id: 'staff_1', marks: LIGHT(0.6, 0.7), keys: [
    { t: 0.16, waistYaw: -0.5, handR: [0.3, 1.2, 0], bladeR: [-0.2, 0.85, -0.49] },
    { t: 0.42, ease: 'hold', waistYaw: -0.2, leanFwd: 0.12, handR: [0.16, 1.12, -0.14], bladeR: [-0.55, -0.2, -0.81] },
  ] },
  // End over end: the butt comes up and round from the left.
  { id: 'staff_2', marks: LIGHT(0.62, 0.72), keys: [
    { t: 0.2, waistYaw: 0, hipYaw: 0, handR: [0.16, 1.15, -0.22], bladeR: [-0.8, 0.25, -0.55] },
    { t: 0.44, ease: 'hold', waistYaw: 0.7, hipYaw: 0.2, leanFwd: 0.1, handR: [0.12, 1.18, -0.5], bladeR: [-0.62, 0.28, 0.73] },
  ] },
  // Let go with the left: one full turn about the right hand (half of a figure of eight), into a strike.
  { id: 'staff_3', marks: LIGHT(0.72, 0.8), keys: [
    { t: 0.16, waistYaw: -0.4, hipYaw: 0, leanFwd: 0, handR: [0.1, 1.46, -0.34], bladeR: [-0.3, 0.1, -0.95], edgeR: [0, -0.99, -0.1], spin: 0 },
    { t: 0.52, handR: [0.1, 1.46, -0.34], bladeR: [-0.3, 0, -0.95], edgeR: [0, -1, 0], spin: 1 },
    { t: 0.7, ease: 'hold', waistYaw: -0.2, leanFwd: 0.12, handR: [0.16, 1.12, -0.14], bladeR: [-0.55, -0.2, -0.81] },
  ] },
  // Both hands, over the top, with a step.
  { id: 'staff_4', lead: 'R', marks: LIGHT(0.6, 0.72), keys: [
    { t: 0.22, waistYaw: 0, leanFwd: -0.05, lift: 0.05, handR: [-0.04, 1.28, -0.12], bladeR: [0, 0.8, -0.6], edgeR: [0, -0.6, -0.8], stride: 1, legLead: 0.2, legTrail: -0.1 },
    { t: 0.46, ease: 'hold', leanFwd: 0.25, lift: 0, crouch: 0.08, handR: [0.1, 1.02, -0.28], bladeR: [-0.4, -0.4, -0.82], edgeR: [0, -0.9, 0.44], legLead: 0.65, legTrail: -0.4 },
    back(STAFF),
  ] },
], STAFF_HOLD);

// Ground Pound: plant the staff, go up over it, and bring it down with everything.
solo(STAFF, { id: 'staff_heavy', lead: 'R', marks: HEAVY, keys: [
  { t: 0.16, ease: 'hold', crouch: 0.3, leanFwd: 0.15, handR: [0.1, 0.98, -0.3], bladeR: [-0.15, 0.95, -0.27], edgeR: [0, -0.27, -0.95], stride: 1, legLead: 0.2, legTrail: -0.2 },
  { t: 0.27, crouch: 0, lift: 0.32, leanFwd: -0.05, handR: [-0.04, 1.6, -0.12], bladeR: [0, 0.8, -0.6], edgeR: [0, -0.6, -0.8], legLead: 0.7, legTrail: 0.3 },
  { t: 0.36, ease: 'hold', lift: 0, crouch: 0.2, leanFwd: 0.3, handR: [0.1, 0.92, -0.3], bladeR: [-0.25, -0.58, -0.78], edgeR: [0, -0.8, 0.6], legLead: 0.7, legTrail: -0.45 },
  { t: 0.52, ease: 'hold' },
  { t: 0.8, crouch: 0.05, leanFwd: 0.1, handR: [0.2, 1.0, -0.22], bladeR: [-0.55, 0.3, -0.78], edgeR: [0, -0.8, -0.6], legLead: 0.3, legTrail: -0.2 },
  back(STAFF),
] }, STAFF_HOLD);

// Vault Kick: the staff is stood on its butt ahead and both feet go past it.
solo(STAFF, { id: 'staff_dash', lead: 'R', marks: DASH, keys: [
  { t: 0.3, ease: 'hold', lift: 0.3, leanFwd: -0.2, handR: [0.16, 1.4, -0.25], bladeR: [-0.1, 0.97, 0.22], edgeR: [0, 0.22, -0.97], stride: 1, legLead: 1.2, legTrail: 0.6 },
  { t: 0.42, lift: 0.36, leanFwd: -0.32, handR: [0.16, 1.45, -0.2], bladeR: [-0.1, 0.95, 0.3], legLead: 1.55, legTrail: 1.1 },
  { t: 0.62, ease: 'hold' },
  { t: 0.84, lift: 0.05, leanFwd: -0.05, handR: [0.22, 1.02, -0.16], bladeR: [-0.6, 0.55, -0.58], edgeR: [0, -0.66, -0.75], legLead: 0.3, legTrail: -0.1 },
  back(STAFF),
] }, STAFF_HOLD);

carry('staff', STAFF, true, STAFF_HOLD);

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
