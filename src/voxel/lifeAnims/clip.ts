/**
 * How a piece of daily life is authored, baked and sampled. Pure.
 *
 * A clip is written as a dozen poses in seconds: where the fists are, which way the things in them
 * stand, and what hips, chest, head, feet and face do. The baker runs a smooth curve through those
 * poses in SPACE, so a plane runs straight along its board and a second hand never slides off a
 * tray, then solves the arms thirty times a second into an ordinary `Move` of `BodyPose` keys: any
 * figure that plays `src/combat/anim` moves can play it. What a `BodyPose` has no channel for
 * (planted feet, a weight shift, the nod of a head, a blink) rides beside it in the `Life` track.
 *
 * The frame of everything here is the SPOT the figure was put on: feet on y = 0, facing -Z.
 */
import { CHANNELS, CHANNEL_COUNT, LIMITS, arrayToPose, outOfLimits, restPose, type BodyPose } from '../../combat/anim/pose';
import { STAND, bakeStance, type BakeIssue, type Stance } from '../../combat/anim/bake';
import { bodyPoint, handFrame, waistQuat } from '../../combat/anim/fk';
import { clamp, qBasis, qConj, qMul, qRot, qX, qY, qZ, vAdd, vCross, vDot, vLen, vNorm, vReject, vScale, vSub, type Quat, type Vec3 } from '../../combat/anim/math';
import { samplePose, slopesOf, type Marks, type Move } from '../../combat/anim/sample';
import { RIG } from '../../combat/anim/pose';
import { getAccessory } from './accessories';
import { MOUTH, NECK_UP } from './body';
import type { Foot } from './legs';

// ============================================================================ authoring

/** `[x, z, toes out, heel up, y]`. */
export type FootAt = readonly [x: number, z: number, out?: number, heel?: number, y?: number];
export type Side = 'R' | 'L';

/** One authored pose. What it leaves out stays as the pose before had it. */
export interface Key {
  /** Seconds. */
  t: number;
  /** 'flow' (default) passes through at speed; 'hold' arrives and stops. */
  ease?: 'flow' | 'hold';
  hipYaw?: number;
  waistYaw?: number;
  waistPitch?: number;
  waistRoll?: number;
  lift?: number;
  crouch?: number;
  lean?: number;
  /** The head: turn to the left, nod (positive: down), tip to the left. */
  look?: readonly [yaw: number, nod: number, tip?: number];
  /** The weight shifts over the feet: [right, back]. */
  go?: readonly [number, number];
  /** A hand: where its fist is, which way what it holds stands up, and where the front of that faces. */
  R?: Vec3;
  Rup?: Vec3;
  Redge?: Vec3;
  L?: Vec3;
  Lup?: Vec3;
  Ledge?: Vec3;
  /** Where an elbow would rather be, as a direction from its shoulder. */
  Rpole?: Vec3;
  Lpole?: Vec3;
  /** 0..1: that hand is on the thing in the OTHER hand, at `Lat` / `Rat` in the thing's own space. */
  Lon?: number;
  Lat?: Vec3;
  Ron?: number;
  Rat?: Vec3;
  footL?: FootAt;
  footR?: FootAt;
  /** 0..1: eyes closed, mouth open, each hand laid flat. */
  eyes?: number;
  mouth?: number;
  flatR?: number;
  flatL?: number;
  /** Whatever the clip's own props do with it: tea pouring, food in the chopsticks, a flame. */
  fx?: number;
}

/** From `t` on, a prop is in a hand, on another prop, or standing where it was put. */
export interface Hold {
  t: number;
  on: Side | { prop: number; at: Vec3; yaw?: number } | { at: Vec3; yaw?: number };
  /** Where the fist has it, if not at its usual grip. */
  grip?: Vec3;
}
export interface PropUse {
  acc: string;
  holds: readonly Hold[];
}
export interface SetUse {
  id: string;
  at: Vec3;
  yaw?: number;
}
export type Cue = 'sip' | 'bite' | 'set_down' | 'pick_up' | 'pour' | 'cheer' | 'slap' | 'light' | 'blow_out' | 'sweep' | 'step' | 'bow' | 'strike' | 'tap' | 'shave' | 'dip' | 'write' | 'thump' | 'salute' | 'pat' | 'grunt';
/** Something to see or hear at a moment. `at` is where; `burst` throws that many chips of `kind`. */
export interface CueAt {
  t: number;
  cue: Cue;
  at?: Vec3;
  burst?: { kind: Chip; n: number };
}
export type Chip = 'spark' | 'dust' | 'shaving' | 'smoke' | 'drop';

export type Group = 'tavern' | 'steward' | 'craft';
export interface ClipSpec {
  id: string;
  name: string;
  group: Group;
  seconds: number;
  /** True: the last pose is the first. False: it plays once and stays as it ends. */
  loop: boolean;
  /** The seat's height; 0 stands. */
  seat: number;
  look: string;
  props: readonly PropUse[];
  sets: readonly SetUse[];
  keys: readonly Key[];
  cues: readonly CueAt[];
  /** Six moments that tell the story, for a strip. */
  story: readonly (readonly [t: number, what: string])[];
}

/** The fist that puts `point` of a held thing at `to`, standing along `up` with its front toward `edge`. */
export function aim(acc: string, point: string | Vec3, to: Vec3, up: Vec3, edge: Vec3): Vec3 {
  const a = getAccessory(acc), p = typeof point === 'string' ? a.points[point] : point;
  if (!p) throw new Error(`'${acc}' has no point '${String(point)}'`);
  return vAdd(to, qRot(heldQuat(up, edge), vSub(a.grip, p)));
}
/** A held thing's rotation from the two directions it is authored by. */
export function heldQuat(up: Vec3, edge: Vec3): Quat {
  const y = vNorm(up, [0, 1, 0]), z = vScale(vReject(edge, y, [0, 0, -1]), -1);
  return qBasis(vCross(y, z), y, z);
}

// ============================================================================ channels

const LAYOUT = {
  body: 0, look: 7, go: 10, R: 12, Rup: 15, Redge: 18, Rpole: 21, L: 24, Lup: 27, Ledge: 30, Lpole: 33, on: 36, Lat: 38, Rat: 41, footL: 44, footR: 49, face: 54, fx: 58, COUNT: 59,
} as const;
const BODY = ['hipYaw', 'waistYaw', 'waistPitch', 'waistRoll', 'lift', 'crouch', 'lean'] as const;
const VECTORS = ['R', 'Rup', 'Redge', 'Rpole', 'L', 'Lup', 'Ledge', 'Lpole', 'Lat', 'Rat'] as const;
const FEET = ['footL', 'footR'] as const;
const FACE = ['eyes', 'mouth', 'flatR', 'flatL'] as const;

const START: Omit<Required<Key>, 't' | 'ease'> = {
  hipYaw: 0, waistYaw: 0, waistPitch: 0, waistRoll: 0, lift: 0, crouch: 0, lean: 0, look: [0, 0, 0], go: [0, 0],
  R: [0.37, 0.86, -0.06], Rup: [0, 0, -1], Redge: [0, -1, 0], Rpole: [0.45, -1, 0.5],
  L: [-0.37, 0.86, -0.06], Lup: [0, 0, -1], Ledge: [0, -1, 0], Lpole: [-0.45, -1, 0.5],
  Lon: 0, Lat: [0, 0, 0], Ron: 0, Rat: [0, 0, 0], footL: [-0.13, 0], footR: [0.13, 0], eyes: 0, mouth: 0, flatR: 0, flatL: 0, fx: 0,
};

function write(k: Omit<Key, 't'>, out: Float64Array): void {
  BODY.forEach((c, i) => { if (k[c] !== undefined) out[LAYOUT.body + i] = k[c]; });
  if (k.look) { out[7] = k.look[0]; out[8] = k.look[1]; out[9] = k.look[2] ?? 0; }
  if (k.go) { out[10] = k.go[0]; out[11] = k.go[1]; }
  for (const c of VECTORS) {
    const v = k[c];
    if (v) for (let i = 0; i < 3; i++) out[LAYOUT[c] + i] = v[i];
  }
  if (k.Lon !== undefined) out[LAYOUT.on] = k.Lon;
  if (k.Ron !== undefined) out[LAYOUT.on + 1] = k.Ron;
  for (const c of FEET) {
    const f = k[c];
    if (f) { const o = LAYOUT[c]; out[o] = f[0]; out[o + 1] = f[4] ?? 0; out[o + 2] = f[1]; out[o + 3] = f[2] ?? 0.2; out[o + 4] = f[3] ?? 0; }
  }
  FACE.forEach((c, i) => { if (k[c] !== undefined) out[LAYOUT.face + i] = k[c]; });
  if (k.fx !== undefined) out[LAYOUT.fx] = k.fx;
}

// ============================================================================ the baked clip

/** Everything about an instant that is not a joint of `BodyPose`. */
export interface Life {
  go: [number, number];
  nod: number;
  tip: number;
  footL: Foot;
  footR: Foot;
  eyes: number;
  mouth: number;
  flatR: number;
  flatL: number;
  fx: number;
}
const foot = (): Foot => ({ x: 0, y: 0, z: 0, out: 0, heel: 0 });
export const restLife = (): Life => ({ go: [0, 0], nod: 0, tip: 0, footL: foot(), footR: foot(), eyes: 0, mouth: 0, flatR: 0, flatL: 0, fx: 0 });

export interface LifeClip extends Omit<ClipSpec, 'keys'> {
  /** The joint track: an ordinary move, at `t / seconds`. */
  move: Move;
  /** The authored poses' times. */
  keyTimes: readonly number[];
  track: { times: readonly number[]; keys: readonly Float64Array[]; slopes: readonly Float64Array[] };
  /** What the baker could not do as written. Tests hold this empty. */
  issues: readonly BakeIssue[];
}

/** Monotone cubic slopes; a loop's first and last key share theirs. */
function slopes(times: readonly number[], keys: readonly Float64Array[], holds: readonly boolean[], loop: boolean): Float64Array[] {
  const n = times.length, count = keys[0].length;
  const slope = (i: number, c: number): number => {
    const first = i === 0, last = i === n - 1;
    if (holds[i] || ((first || last) && !loop)) return 0;
    const a = first || last ? n - 2 : i - 1, b = first || last ? 1 : i + 1;
    const h0 = first || last ? times[n - 1] - times[a] : times[i] - times[a], h1 = first || last ? times[1] - times[0] : times[b] - times[i];
    const d0 = ((first || last ? keys[n - 1] : keys[i])[c] - keys[a][c]) / h0, d1 = (keys[b][c] - (first || last ? keys[0] : keys[i])[c]) / h1;
    return d0 * d1 > 0 ? (3 * (h0 + h1)) / ((2 * h1 + h0) / d0 + (h1 + 2 * h0) / d1) : 0;
  };
  return keys.map((_, i) => Float64Array.from({ length: count }, (_x, c) => slope(i, c)));
}

function cubic(tr: LifeClip['track'], x: number, out: Float64Array): void {
  const { times, keys, slopes: m } = tr, n = times.length;
  let i = 0;
  while (i < n - 2 && x > times[i + 1]) i++;
  const h = times[i + 1] - times[i], s = clamp((x - times[i]) / h, 0, 1), s2 = s * s, s3 = s2 * s;
  const a = keys[i], b = keys[i + 1], ma = m[i], mb = m[i + 1];
  for (let c = 0; c < out.length; c++) out[c] = (2 * s3 - 3 * s2 + 1) * a[c] + (s3 - 2 * s2 + s) * h * ma[c] + (3 * s2 - 2 * s3) * b[c] + (s3 - s2) * h * mb[c];
}

/** Baked keys a second. */
export const BAKE_RATE = 30;
const v3 = (a: Float64Array, o: number): Vec3 => [a[o], a[o + 1], a[o + 2]];
const lerp = (a: Vec3, b: Vec3, k: number): Vec3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

/** What nobody will see: a wrist that stops three degrees early, a fist that stops five thousandths short. */
const SLACK = 0.05, NEAR = 0.005;

export function bake(spec: ClipSpec): LifeClip {
  const { keys: authored, ...rest } = spec;
  if (authored[0]?.t !== 0) throw new Error(`'${spec.id}' must begin at 0`);
  let at = new Float64Array(LAYOUT.COUNT);
  write(START, at);
  const times: number[] = [], rows: Float64Array[] = [], holds: boolean[] = [];
  for (const k of authored) {
    if (times.length && k.t <= times[times.length - 1]) throw new Error(`'${spec.id}': keys out of order at ${k.t}`);
    at = Float64Array.from(at);
    write(k, at);
    times.push(k.t); rows.push(at); holds.push(k.ease === 'hold');
  }
  const last = times[times.length - 1];
  if (last > spec.seconds) throw new Error(`'${spec.id}' runs past its ${spec.seconds} s`);
  if (last < spec.seconds) { times.push(spec.seconds); rows.push(spec.loop ? rows[0] : at); holds.push(spec.loop ? holds[0] : true); }
  const track = { times, keys: rows, slopes: slopes(times, rows, holds, spec.loop) };

  // The arms, thirty times a second, and at every authored key.
  const issues: BakeIssue[] = [], grid = new Set<number>(times);
  for (let i = 1; i < spec.seconds * BAKE_RATE; i++) { const t = i / BAKE_RATE; if (!times.some((x) => Math.abs(x - t) < 0.4 / BAKE_RATE)) grid.add(t); }
  const when = [...grid].sort((a, b) => a - b), x = new Float64Array(LAYOUT.COUNT);
  let near: Float64Array | null = null;
  const turned = restPose(), poses = when.map((t) => {
    cubic(track, t, x);
    const s: Stance = { ...STAND, hipYaw: x[0], waistYaw: x[1], waistPitch: x[2], waistRoll: x[3], lift: x[4], crouch: x[5], leanFwd: x[6], headYaw: x[7] };
    const hands = wanted(spec, x, t);
    const go: Vec3 = [x[10], 0, x[11]];
    Object.assign(s, {
      handR: vSub(hands.R, go), bladeR: v3(x, LAYOUT.Rup), edgeR: v3(x, LAYOUT.Redge), poleR: v3(x, LAYOUT.Rpole),
      handL: vSub(hands.L, go), bladeL: v3(x, LAYOUT.Lup), edgeL: v3(x, LAYOUT.Ledge), poleL: v3(x, LAYOUT.Lpole),
    });
    const issue = (what: string): void => void issues.push({ move: spec.id, t, what });
    const a: Float64Array = bakeStance(s, near, {}, () => {});
    // An empty fist has nothing to point: its wrist goes slack.
    for (const [side, o, c, flat] of [['R', LAYOUT.on + 1, 8, 56], ['L', LAYOUT.on, 15, 57]] as const) {
      const firm = clamp(Math.max(x[o], x[flat], busy(spec, side, t)), 0, 1);
      for (let i = 0; i < 3; i++) a[c + i] *= firm;
    }
    for (const c of outOfLimits(a, SLACK)) issue(`${c} past its limit`);
    // (The solver turns a blade over when a wrist cannot follow. A full cup does not take that well.)
    arrayToPose(a, turned);
    for (const side of ['R', 'L'] as const) {
      if (!spec.props.some((p) => !getAccessory(p.acc).round && holdAt(p, t).on === side)) continue;
      const q = handFrame(turned, side === 'R' ? 1 : -1).grip, edge = vReject(v3(x, LAYOUT[`${side}edge`]), vNorm(v3(x, LAYOUT[`${side}up`])), [0, 0, -1]);
      if (vDot(qRot(q, [0, -1, 0]), edge) < 0.9) issue(`${side} turned over`);
    }
    for (let c = 0; c < CHANNEL_COUNT; c++) a[c] = clamp(a[c], LIMITS[c][0], LIMITS[c][1]);
    arrayToPose(a, turned);
    for (const side of ['R', 'L'] as const) {
      const miss = vLen(vSub(vAdd(handFrame(turned, side === 'R' ? 1 : -1).at, go), hands[side]));
      if (miss > NEAR) issue(`${side} ${Math.round(miss * 1000)} mm short`);
    }
    legs(a, x);
    return (near = a);
  });
  // (A loop's wrists may have gone round the other way to the same place: the last key is the first.)
  if (spec.loop) poses[poses.length - 1] = poses[0];
  const norm = when.map((t) => t / spec.seconds), flat = when.map((_, i) => i === 0 || i === when.length - 1);
  const marks: Marks = { anticipate: 0, strikeOpen: 0, strikeClose: 1, recover: 1 };
  return {
    ...rest, track, issues, keyTimes: authored.map((k) => k.t),
    move: { id: spec.id, times: norm, keys: poses, slopes: slopesOf(norm, poses, flat), marks, mirrored: false, offHand: 'free', offAlong: null, lead: 'L', arms: true },
  };
}

/** Where the fists are meant to be, each on the other's burden where it is told to be. */
function wanted(spec: Pick<ClipSpec, 'props'>, x: Float64Array, t: number): Record<Side, Vec3> {
  const free: Record<Side, Vec3> = { R: v3(x, LAYOUT.R), L: v3(x, LAYOUT.L) }, hands = { ...free };
  for (const [mine, other, k] of [['L', 'R', x[LAYOUT.on]], ['R', 'L', x[LAYOUT.on + 1]]] as const) {
    const held = k > 1e-4 ? gripOf(spec, other, t) : null;
    if (!held) continue;
    const q = heldQuat(v3(x, LAYOUT[`${other}up`]), v3(x, LAYOUT[`${other}edge`]));
    hands[mine] = lerp(hands[mine], vAdd(free[other], qRot(q, vSub(v3(x, LAYOUT[`${mine}at`]), held))), k);
  }
  return hands;
}
/** As authored, before any arm had to reach it (for tests). */
export function wantedFists(clip: LifeClip, t: number): Record<Side, Vec3> {
  const x = new Float64Array(LAYOUT.COUNT);
  cubic(clip.track, t, x);
  return wanted(clip, x, t);
}

/** 1 while a hand has hold of something, easing in before it takes it and out after it lets go. */
function busy(spec: Pick<ClipSpec, 'props'>, side: Side, t: number): number {
  let k = 0;
  for (const p of spec.props) p.holds.forEach((h, i) => {
    if (h.on !== side) return;
    const end = p.holds[i + 1]?.t ?? Infinity;
    k = Math.max(k, 1 - (t < h.t ? h.t - t : t > end ? t - end : 0) / 0.18);
  });
  return k;
}

/** A figure without knees gets the straight swing that puts its soles nearest these. */
function legs(a: Float64Array, x: Float64Array): void {
  const swing = (o: number): number => clamp(Math.atan2(-(x[o + 2] - x[11]), RIG.hipY - x[5] - x[o + 1]), -1.5, 1.6);
  a[CHANNELS.indexOf('legLead')] = swing(LAYOUT.footL);
  a[CHANNELS.indexOf('legTrail')] = swing(LAYOUT.footR);
  a[CHANNELS.indexOf('stride')] = 1;
}

/** The grip of whatever that hand holds at a time. */
function gripOf(spec: Pick<ClipSpec, 'props'>, side: Side, t: number): Vec3 | null {
  for (const p of spec.props) {
    const h = holdAt(p, t);
    if (h.on === side) return h.grip ?? getAccessory(p.acc).grip;
  }
  return null;
}
function holdAt(p: PropUse, t: number): Hold {
  let h = p.holds[0];
  for (const n of p.holds) if (n.t <= t + 1e-9) h = n;
  return h;
}

// ============================================================================ sampling

export interface Sample {
  clip: LifeClip;
  /** Seconds into the clip. */
  t: number;
  pose: BodyPose;
  life: Life;
}
const scratch = new Float64Array(LAYOUT.COUNT);

/** Seconds of play to seconds of clip: a loop comes round, the others stay as they ended. */
export const clipTime = (c: LifeClip, seconds: number): number => (c.loop ? ((seconds % c.seconds) + c.seconds) % c.seconds : clamp(seconds, 0, c.seconds));

export function sampleLife(clip: LifeClip, t: number, out: Sample = { clip, t, pose: restPose(), life: restLife() }): Sample {
  const x = clamp(t, 0, clip.seconds), a = scratch, l = out.life;
  out.clip = clip; out.t = x;
  samplePose(clip.move, x / clip.seconds, out.pose);
  cubic(clip.track, x, a);
  l.go[0] = a[10]; l.go[1] = a[11]; l.nod = a[8]; l.tip = a[9];
  for (const [f, o] of [[l.footL, LAYOUT.footL], [l.footR, LAYOUT.footR]] as const) { f.x = a[o]; f.y = Math.max(0, a[o + 1]); f.z = a[o + 2]; f.out = a[o + 3]; f.heel = a[o + 4]; }
  l.eyes = a[54]; l.mouth = a[55]; l.flatR = a[56]; l.flatL = a[57]; l.fx = a[58];
  return out;
}

/** The head's rotation over the chest: it keeps itself mostly level, then looks where it is told. */
export function headQuat(p: BodyPose, l: Life): Quat {
  const level = qMul(qX(p.waistPitch * 0.7 + p.leanFwd * 0.7), qZ(-p.waistRoll * 0.6));
  return qMul(qMul(qY(p.headYaw - (p.hipYaw + p.waistYaw) * 0.75), level), qMul(qX(-l.nod), qZ(l.tip)));
}
const trunk = (p: BodyPose): Quat => qMul(qMul(qX(-p.leanFwd), qY(p.hipYaw)), waistQuat(p));
/** A point of the head (from the neck's pivot), on the spot. */
export function headPoint(s: Sample, v: Vec3 = MOUTH): Vec3 {
  const p = s.pose, local = qRot(waistQuat(p), vAdd([0, NECK_UP, 0], qRot(headQuat(p, s.life), v)));
  return vAdd(bodyPoint(p, [local[0], local[1] + RIG.waistY, local[2]]), [s.life.go[0], 0, s.life.go[1]]);
}
/** Which way the head faces. */
export const gaze = (s: Sample): Vec3 => qRot(qMul(trunk(s.pose), headQuat(s.pose, s.life)), [0, 0, -1]);

export interface Place {
  at: Vec3;
  q: Quat;
}
const LAY = qX(-Math.PI / 2);
/** Seconds a thing takes to settle into the hand (or onto the table) that has just taken it. */
export const SETTLE = 0.1;

function placed(s: Sample, i: number, h: Hold): Place {
  const use = s.clip.props[i];
  if (typeof h.on === 'string') {
    const f = handFrame(s.pose, h.on === 'R' ? 1 : -1), q = qMul(f.grip, LAY), grip = h.grip ?? getAccessory(use.acc).grip;
    return { at: vSub(vAdd(f.at, [s.life.go[0], 0, s.life.go[1]]), qRot(q, grip)), q };
  }
  if ('prop' in h.on) {
    const base = propPlace(s, h.on.prop);
    return { at: vAdd(base.at, qRot(base.q, h.on.at)), q: qMul(base.q, qY(h.on.yaw ?? 0)) };
  }
  return { at: h.on.at, q: qY(h.on.yaw ?? 0) };
}
/** How far apart two holds of a prop have it at the moment it changes hands. */
export function handOver(clip: LifeClip, i: number, n: number): { shift: Vec3; turn: Quat } {
  const holds = clip.props[i].holds, h = holds[n], s = sampleLife(clip, h.t), now = placed(s, i, h), was = placed(s, i, holds[n - 1]);
  return { shift: vSub(was.at, now.at), turn: qMul(was.q, qConj(now.q)) };
}
/** Where prop `i` of the clip is. */
export function propPlace(s: Sample, i: number): Place {
  const use = s.clip.props[i], h = holdAt(use, s.t), n = use.holds.indexOf(h), p = placed(s, i, h), age = s.t - h.t;
  if (n === 0 || age >= SETTLE) return p;
  const { shift, turn } = handOver(s.clip, i, n), k = 1 - age / SETTLE, e = k * k * (3 - 2 * k);
  const w = turn[3] < 0 ? -1 : 1, part: Quat = [turn[0] * w * e, turn[1] * w * e, turn[2] * w * e, 1 + (Math.abs(turn[3]) - 1) * e], l = Math.hypot(...part);
  return { at: vAdd(p.at, vScale(shift, e)), q: qMul([part[0] / l, part[1] / l, part[2] / l, part[3] / l], p.q) };
}
/** A named point of prop `i`. */
export function propPoint(s: Sample, i: number, point: string | Vec3): Vec3 {
  const p = propPlace(s, i), a = getAccessory(s.clip.props[i].acc), v = typeof point === 'string' ? a.points[point] : point;
  return vAdd(p.at, qRot(p.q, v));
}
/** Where a fist is. */
export function fistAt(s: Sample, side: Side): Vec3 {
  return vAdd(handFrame(s.pose, side === 'R' ? 1 : -1).at, [s.life.go[0], 0, s.life.go[1]]);
}
