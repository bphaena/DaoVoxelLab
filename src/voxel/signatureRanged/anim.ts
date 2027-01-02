/**
 * The ranged track baker: Gate A's `bake.ts` with a string on it. Right arm, trunk and legs go
 * through `bakeStance` unchanged. The drawing hand is then solved, many times a move, onto the
 * weapon's own off-hand point (the nock of a bow, the handle of a crank), so it never leaves the
 * string between keyframes. The result is an ordinary `Move` for `PlayerAvatar.play`, plus a small
 * track of what the WEAPON does: string, crank, arrow on the string.
 *
 * Pure: no three.js, no clock.
 */
import { BAKE_ISSUES, STAND, applyKey, bakeStance, type BakeIssue, type KeySpec, type Stance } from '../../combat/anim/bake';
import { handFrame, shoulderAt, torsoQuat } from '../../combat/anim/fk';
import { qConj, qRot, qX, vAdd, vCross, vDot, vLen, vNorm, vScale, vSub, type Vec3 } from '../../combat/anim/math';
import { CHANNEL_COUNT, LIMITS, RIG, arrayToPose, outOfLimits, restPose, type BodyPose } from '../../combat/anim/pose';
import { reach } from '../../combat/anim/reach';
import { sampleArray, samplePose, slopesOf, type Marks, type Move } from '../../combat/anim/sample';
import type { Carry } from '../../combat/anim/tracks';

export { STAND, type KeySpec, type Stance };

// ============================================================================ what the weapon does

/** The weapon's own channels. All but `on` are what `RangedRig.apply` takes. */
export interface RigState {
  /** The string, world units behind its brace. */
  draw: number;
  /** The crank: 0 thrown forward, 1 hauled back. */
  crank: number;
  /** How much of the arrow on the string is there (past 1: overcharged), or what share of the right hand's knives. */
  load: number;
  /** The share of the left hand's knives. */
  loadL: number;
  /** Where the drawing hand is on the arrow's line, behind the brace. Goes with `draw` until the loose. */
  pull: number;
  /** 1: the off hand is on the string or the crank. 0: it is where the keyframes put it. */
  on: number;
}
export type RigKey = { t: number } & Partial<RigState>;
export const REST_RIG: Readonly<RigState> = { draw: 0, crank: 0, load: 1, loadL: 1, pull: 0, on: 1 };

/**
 * A turn of the whole figure that joint limits cannot express. Optional: `applyRootMotion` adds it to
 * the avatar's root, and every move still reads without it. Turns and leaps end where they began.
 */
export interface RootState {
  /** Whole turns to the left, and whole turns backwards (a back flip), about the hips. */
  spin: number;
  flip: number;
  /** Extra height, voxels. Mostly a little below zero: it sets the feet of a wide stance on the ground. */
  rise: number;
  /** What the body already rises by itself, so that a turn goes about the hips where they are. */
  lifted: number;
}
export type RootKey = { t: number } & Partial<RootState>;
const REST_ROOT: Readonly<RootState> = { spin: 0, flip: 0, rise: 0, lifted: 0 };

const smooth = (k: number): number => k * k * (3 - 2 * k);

function sampleKeys<S extends object>(keys: readonly ({ t: number } & S)[], t: number, out: S): S {
  let i = 0;
  while (i < keys.length - 2 && t > keys[i + 1].t) i++;
  const a = keys[i], b = keys[Math.min(i + 1, keys.length - 1)], h = b.t - a.t;
  const k = h > 0 ? smooth(Math.min(1, Math.max(0, (t - a.t) / h))) : 1;
  for (const c of Object.keys(out) as (keyof S)[]) (out as Record<keyof S, number>)[c] = (a[c] as number) + ((b[c] as number) - (a[c] as number)) * k;
  return out;
}

/** Fill in what each key leaves out (as the key before had it), and hold the last to the end. */
function fillKeys<S extends object>(from: S, keys: readonly ({ t: number } & Partial<S>)[]): ({ t: number } & S)[] {
  const out: ({ t: number } & S)[] = [{ ...from, t: 0 }];
  for (const k of keys) {
    const last = out[out.length - 1];
    if (k.t <= last.t) throw new Error(`track keys must be in order, after t = 0 (${k.t})`);
    out.push({ ...last, ...k });
  }
  if (out[out.length - 1].t < 1) out.push({ ...out[out.length - 1], t: 1 });
  return out;
}

// ============================================================================ moves

/** One release. */
export interface Shot {
  /** Normalised time; always inside the move's strike window. */
  t: number;
  hand: 'R' | 'L';
  /** How many leave together, fanned over `spread` radians. */
  count: number;
  spread: number;
}

export interface RangedMove {
  /** For `PlayerAvatar.play` / `hold`. */
  move: Move;
  /** How long it takes at its own pace. */
  seconds: number;
  shots: readonly Shot[];
  rig(t: number, out?: RigState): RigState;
  root(t: number, out?: RootState): RootState;
}

export interface RangedSpec {
  id: string;
  seconds: number;
  marks: Marks;
  keys: KeySpec[];
  rig: RigKey[];
  root?: RootKey[];
  shots: Shot[];
  lead?: 'L' | 'R';
}

/** How the off hand holds the weapon. */
export interface Hold {
  /** The off-hand point in gear space (shot along +Y, up +Z) for a state of the weapon; null: each hand has its own. */
  at: ((s: RigState) => Vec3) | null;
  /**
   * 'grip': the avatar keeps solving the left hand onto the model's 'offhand' socket, which the rig
   * moves. 'free': the baked arm is played as it is (an archer's raised elbow needs its own pole).
   */
  offHand: 'free' | 'grip';
  /** How far along the weapon that point rests (`Move.offAlong`). */
  offAlong: number | null;
  /** Where the elbow rather goes at full pull (torso space); relaxed it hangs. */
  pole?: Vec3;
  fullPull?: number;
}

/**
 * How far the lower foot hangs above the ground in a pose, its leap aside. Legs are one piece and only
 * turn at the hip, so a stride shortens them, and nothing in a `BodyPose` lowers the hips to match.
 */
export function footGap(p: BodyPose): number {
  const open = 1 - p.crouch / RIG.hipY, hips: Vec3 = [0, RIG.hipY - RIG.leanY, 0];
  let low = Infinity;
  for (const swing of [p.legLead * p.stride, p.legTrail * p.stride]) for (const sole of [-0.175, 0.105]) {
    const y = -RIG.hipY * open, leg: Vec3 = [0, y * Math.cos(swing) - sole * Math.sin(swing), y * Math.sin(swing) + sole * Math.cos(swing)];
    low = Math.min(low, qRot(qX(-p.leanFwd), vAdd(hips, leg))[1]);
  }
  return low + RIG.leanY - p.crouch;
}

const HANGING: Vec3 = [-0.35, -1, 0.45];
const DENSE = 72;

interface Built {
  move: RangedMove;
  end: Stance;
  endPose: Float64Array;
  endRig: RigState;
}

/** A gear-space point of what the right hand holds, in the figure's frame. */
export function gearPoint(p: BodyPose, v: Vec3, side: 1 | -1 = 1): Vec3 {
  const h = handFrame(p, side);
  return vAdd(h.at, qRot(h.grip, [v[0], v[2], -v[1]]));
}

const ARM = (RIG.upperArm + RIG.foreArm) * 0.985;
/** The furthest an authored hand may overshoot the arm and simply be taken as "at full stretch". */
const OVERREACH = 0.12;
const SHOULDER_L = [LIMITS[11], LIMITS[12], LIMITS[13]];

/** `v` turned by `a` about the unit vector `n`. */
function about(v: Vec3, n: Vec3, a: number): Vec3 {
  const c = Math.cos(a), s = Math.sin(a), k = vDot(v, n) * (1 - c), x = vCross(n, v);
  return [v[0] * c + x[0] * s + n[0] * k, v[1] * c + x[1] * s + n[1] * k, v[2] * c + x[2] * s + n[2] * k];
}

/** Where the left hand has to be, in the shoulder's own space, and where its elbow would rather hang. */
interface Wanted { target: Vec3; pole: Vec3; extra: number }

/**
 * The left hand of pose vector `a` on the string or crank, as the rig state has it; null when it is on
 * neither. `extra` is how much further the string has to come back for the hand to be on it at all:
 * pushing the bow out opens it.
 */
function wanted(a: Float64Array, s: RigState, hold: Hold, issue: (what: string) => void): Wanted | null {
  if (!hold.at || s.on <= 0) return null;
  const pose = restPose();
  arrayToPose(a, pose);
  const own = handFrame(pose, -1).at, sh = shoulderAt(pose, -1);
  const handAt = (pull: number): Vec3 => {
    const want = gearPoint(pose, hold.at!({ ...s, pull }));
    return vSub([0, 1, 2].map((i) => own[i] + (want[i] - own[i]) * s.on) as Vec3, sh);
  };
  let extra = 0, to = handAt(s.pull);
  if (hold.fullPull && s.on >= 1) while (vLen(to) > ARM && s.pull + extra < hold.fullPull) to = handAt(s.pull + (extra += 0.004));
  if (vLen(to) > ARM * 1.01 && s.on >= 1) issue(`drawing hand ${(vLen(to) - ARM).toFixed(2)} short of the string`);
  const k = hold.pole ? smooth(Math.min(1, Math.max(0, (s.pull + extra) / (hold.fullPull ?? 1)))) * s.on : 0;
  const pole = hold.pole ? vNorm([0, 1, 2].map((i) => HANGING[i] + (hold.pole![i] - HANGING[i]) * k) as Vec3) : HANGING;
  return { target: qRot(qConj(torsoQuat(pose)), to), pole, extra };
}

type ArmAngles = readonly [number, number, number, number];
const SWIVELS = 90;
/** Every way the arm can be with its hand there: the elbow swung round the line from shoulder to hand. */
function armsTo(w: Wanted): { arm: ArmAngles; cost: number }[] {
  const dir = vNorm(w.target), out: { arm: ArmAngles; cost: number }[] = [];
  for (let i = 0; i < SWIVELS; i++) {
    const turn = (i <= SWIVELS / 2 ? i : i - SWIVELS) * ((Math.PI * 2) / SWIVELS), r = reach(w.target, -1, { pole: about(w.pole, dir, turn) });
    const over = r.shoulder.reduce((sum, v, c) => sum + Math.max(0, SHOULDER_L[c][0] + 0.03 - v, v - SHOULDER_L[c][1] + 0.03), 0);
    out.push({ arm: [...r.shoulder, r.elbow] as unknown as ArmAngles, cost: turn * turn * 0.01 + (over > 0 ? 50 + over * 50 : 0) });
  }
  return out;
}

const setArm = (a: Float64Array, arm: ArmAngles): void => arm.forEach((v, c) => { a[11 + c] = v; });

/** One pose by itself: the elbow as near to where it would rather be as the shoulder turns. */
function solveOff(a: Float64Array, s: RigState, hold: Hold, issue: (what: string) => void): void {
  const w = wanted(a, s, hold, issue);
  if (w) setArm(a, armsTo(w).reduce((x, y) => (y.cost < x.cost ? y : x)).arm);
}

/**
 * The left arm through a whole move at once. Solved frame by frame, an elbow pressed against the
 * shoulder's limit snaps to the far side; here the whole path is chosen for the least joint travel, so
 * it is already on its way round. First and last poses are kept as they are.
 */
function solvePath(frames: readonly Float64Array[], wants: readonly (Wanted | null)[]): void {
  const last = frames.length - 1;
  const columns = frames.map((a, i) => (wants[i] && i > 0 && i < last ? armsTo(wants[i]!) : [{ arm: [a[11], a[12], a[13], a[14]] as ArmAngles, cost: 0 }]));
  let sum = [0];
  const from: number[][] = [[]];
  for (let i = 1; i <= last; i++) {
    const before = columns[i - 1], next: number[] = [], back: number[] = [];
    for (const c of columns[i]) {
      let best = Infinity, pick = 0;
      for (let j = 0; j < before.length; j++) {
        let d = 0;
        for (let k = 0; k < 4; k++) d += (c.arm[k] - before[j].arm[k]) ** 2;
        // (Squared twice over for a big step: spread the turn, do not save it up.)
        const total = sum[j] + d + d * d * 20;
        if (total < best) { best = total; pick = j; }
      }
      next.push(best + c.cost); back.push(pick);
    }
    sum = next; from.push(back);
  }
  for (let i = last, j = 0; i > 0; i--) {
    setArm(frames[i], columns[i][j].arm);
    j = from[i][j];
  }
}

/** An authored hand a little past the arm's length is a straight arm. */
function within(s: Stance, side: 1 | -1, issue: (what: string) => void): Vec3 {
  const hand = side > 0 ? s.handR : s.handL, sh = shoulderAt(s, side), d = vSub(hand, sh), l = vLen(d);
  if (l <= ARM) return hand;
  if (l > ARM + OVERREACH) issue(`${side > 0 ? 'right' : 'left'} hand ${(l - ARM).toFixed(2)} out of reach`);
  return vAdd(sh, vScale(d, ARM / l));
}

/** One authored stance as a finished pose vector. */
function bakeKey(stance: Stance, rig: RigState, near: Float64Array | null, hold: Hold, issue: (what: string) => void): Float64Array {
  // (With the off hand on the string, where the keyframe last left it does not matter.)
  const onString = hold.at && rig.on >= 1;
  const a = bakeStance({ ...stance, handR: within(stance, 1, issue), handL: onString ? vAdd(shoulderAt(stance, -1), [0, -0.4, -0.1]) : within(stance, -1, issue) }, near, {}, issue);
  solveOff(a, rig, hold, issue);
  for (const c of outOfLimits(a)) if (c.startsWith('shoulderL') || c === 'elbowL') issue(`${c} past its limit on the string`);
  return a;
}

function build(from: Stance, fromPose: Float64Array | null, fromRig: RigState, spec: RangedSpec, hold: Hold): Built {
  const issue = (t: number) => (what: string): void => void BAKE_ISSUES.push({ move: spec.id, t, what });
  const rigKeys = fillKeys<RigState>(fromRig, spec.rig), rootKeys = fillKeys<RootState>(REST_ROOT, spec.root ?? []);
  // What the hand, held back by the arm's length, adds to the pull (filled in by the dense pass below).
  let extraAt: number[] = [], extra: number[] = [];
  const rig = (t: number, out: RigState = { ...REST_RIG }): RigState => {
    sampleKeys(rigKeys, t, out);
    if (extraAt.length > 1) {
      let i = 0;
      while (i < extraAt.length - 2 && t > extraAt[i + 1]) i++;
      const k = Math.min(1, Math.max(0, (t - extraAt[i]) / (extraAt[i + 1] - extraAt[i]))), more = extra[i] + (extra[i + 1] - extra[i]) * k;
      if (out.on >= 1 && Math.abs(out.draw - out.pull) < 1e-9) out.draw += more;
      out.pull += more;
    }
    return out;
  };

  // -- the authored keys
  let stance = from, pose = fromPose ?? bakeKey(from, fromRig, null, hold, issue(0));
  const times = [0], keys = [pose], holds = [true];
  for (const k of spec.keys) {
    if (k.t <= times[times.length - 1]) throw new Error(`move '${spec.id}': keys must be in order, after t = 0`);
    stance = applyKey(stance, k);
    pose = bakeKey(stance, rig(k.t), pose, hold, issue(k.t));
    times.push(k.t); keys.push(pose); holds.push(k.ease === 'hold');
  }
  if (times[times.length - 1] < 1) { times.push(1); keys.push(pose); holds.push(true); }

  const m = spec.marks;
  if (!(m.anticipate >= 0 && m.anticipate <= m.strikeOpen && m.strikeOpen < m.strikeClose && m.strikeClose <= m.recover && m.recover <= 1)) throw new Error(`move '${spec.id}': marks out of order`);
  const move: Move = {
    id: spec.id, times, keys, slopes: slopesOf(times, keys, holds), marks: m, mirrored: false,
    offHand: hold.offHand, offAlong: hold.offAlong, lead: spec.lead ?? 'L', arms: true,
  };

  // -- and, with a string to hold, the same motion again with the off hand solved all the way through
  if (hold.at) {
    const own = [...new Set([...times, ...rigKeys.map((k) => k.t)])].sort((a, b) => a - b).filter((t, i, all) => i === 0 || t - all[i - 1] > 1e-6);
    // (Even steps between the keys, none of them a sliver.)
    const grid = Array.from({ length: DENSE }, (_, i) => i / DENSE).filter((t) => own.every((o) => Math.abs(o - t) > 0.3 / DENSE));
    const at = [...own, ...grid].sort((a, b) => a - b);
    const dense = at.map((t) => {
      const a = new Float64Array(CHANNEL_COUNT);
      sampleArray(move, t, a);
      return a;
    });
    const wants = at.map((t, i) => wanted(dense[i], rig(t), hold, issue(t))), more = wants.map((w) => w?.extra ?? 0);
    for (const i of [0, at.length - 1]) if (more[i] > 0.015) issue(at[i])(`the string would have to be drawn ${more[i].toFixed(2)} for the hand to rest on it`);
    // (The ends are the authored poses to the last bit, so that one move begins where another ended.)
    more[0] = more[at.length - 1] = 0;
    solvePath(dense, wants);
    dense.forEach((a, i) => { for (const c of outOfLimits(a)) issue(at[i])(`${c} past its limit`); });
    move.times = at;
    move.keys = dense;
    move.slopes = slopesOf(at, dense, at.map((t) => t === 0 || t === 1));
    if (more.some((m) => m > 0)) { extraAt = at; extra = more; }
  }
  const body = restPose();
  const root = (t: number, out: RootState = { ...REST_ROOT }): RootState => {
    sampleKeys(rootKeys, t, out);
    samplePose(move, t, body);
    out.rise -= footGap(body);
    out.lifted = body.lift - body.crouch;
    return out;
  };
  const last = rigKeys[rigKeys.length - 1];
  return {
    move: { move, seconds: spec.seconds, shots: spec.shots, rig, root }, end: stance, endPose: pose,
    endRig: { draw: last.draw, crank: last.crank, load: last.load, loadL: last.loadL, pull: last.pull, on: last.on },
  };
}

// ============================================================================ forms

export interface RangedForm {
  /** How the weapon is carried between moves: `avatar.carry(carry.pose, { left: true, offhand })`. */
  carry: Carry;
  /** The combo in order; the last is the finisher and comes back to the carry. */
  light: readonly [RangedMove, RangedMove, RangedMove];
  /** Charged at `marks.anticipate`, let go to loose. Starts and ends in the carry. */
  heavy: RangedMove;
}

export function makeForm(id: string, ready: Stance, hold: Hold, light: readonly RangedSpec[], heavy: RangedSpec): RangedForm {
  let at = ready, pose: Float64Array | null = null, rig: RigState = { ...REST_RIG };
  const moves = light.map((spec) => {
    const b = build(at, pose, rig, spec, hold);
    at = b.end; pose = b.endPose; rig = b.endRig;
    return b.move;
  });
  const carryPose = restPose();
  arrayToPose(bakeKey(ready, { ...REST_RIG }, null, hold, (what) => void BAKE_ISSUES.push({ move: `carry:${id}`, t: 0, what })), carryPose);
  carryPose.offHand = hold.offHand;
  return { carry: { pose: carryPose, left: true }, light: moves as unknown as RangedForm['light'], heavy: build(ready, null, { ...REST_RIG }, heavy, hold).move };
}

/** Back to `ready` at the end of a move: its arms, its waist, feet under the body. */
export const back = (ready: Stance, t = 1): KeySpec => ({
  t, hipYaw: ready.hipYaw, waistYaw: ready.waistYaw, waistPitch: ready.waistPitch, waistRoll: ready.waistRoll,
  handR: ready.handR, bladeR: ready.bladeR, edgeR: ready.edgeR, poleR: ready.poleR,
  handL: ready.handL, bladeL: ready.bladeL, edgeL: ready.edgeL, poleL: ready.poleL, ...(ready.wristL ? { wristL: ready.wristL } : {}),
  legLead: ready.legLead, legTrail: ready.legTrail, stride: ready.stride, lift: 0, crouch: ready.crouch, leanFwd: ready.leanFwd, headYaw: ready.headYaw,
});

/** What the baker found wrong with this pack's moves (the tests assert: nothing). */
export const issuesOf = (ids: readonly string[]): BakeIssue[] => BAKE_ISSUES.filter((i) => ids.some((id) => i.move.includes(id)));
