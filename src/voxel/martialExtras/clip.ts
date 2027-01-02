/**
 * How a clip is authored, baked and timed. Pure.
 *
 * A clip is a handful of poses baked into an ordinary `Move` of `src/combat/anim`, so the game's
 * `PlayerAvatar` can play it as it is. What a `BodyPose` has no channel for (feet, travel, leap,
 * turn, somersault, the tilt of the head) rides beside it in a `Ground` track, in the same channel
 * order as the hero rig pack's strikes, with the head's tilt added at the end.
 *
 * Three beats make the timing bold instead of even:
 *   'coil'  two thirds of the time gets 93% of the way; the rest sinks in while it is held
 *   'snap'  nothing until `WHIP` seconds before the mark, hips ahead of the hands; a hair past it, and back
 *   'hold'  arrive and stop
 * A pose with no beat is passed through at speed.
 */
import { BAKE_ISSUES, CHANNELS, CHANNEL_COUNT, LIMITS, RIG, arrayToPose, bodyPoint, clamp, qMul, qRot, qX, qY, restPose, vAdd, type Move, type Quat, type Vec3 } from '../../combat/anim';
import { STAND, applyKey, bakeStance, type KeySpec, type Stance } from '../../combat/anim/bake';
import { shoulderAt } from '../../combat/anim/fk';
import { vLen, vScale, vSub } from '../../combat/anim/math';
import { slopesOf } from '../../combat/anim/sample';
import type { Foot } from './legs';

/** Seconds a snap takes over its arc: three frames at 60 a second. */
export const WHIP = 0.05;
const THROUGH = 0.035, BACK = 0.12;

export type FootAt = readonly [x: number, z: number, yaw?: number, y?: number, heel?: number];

/** One authored pose. What it leaves out stays as the pose before had it. */
export interface Key extends Omit<KeySpec, 'ease' | 'handR' | 'handL' | 'legLead' | 'legTrail' | 'stride'> {
  beat?: 'coil' | 'snap' | 'hold';
  /** A snap's half way, for an arc that must not cut the corner. */
  via?: Omit<Key, 't' | 'beat' | 'via'>;
  /** The fists, from the point between the shoulders, in the figure's own directions (x right, y up, z back). */
  R?: Vec3;
  L?: Vec3;
  /** The soles, over the spot the clip began on. */
  footL?: FootAt;
  footR?: FootAt;
  /** How far the body has gone over that spot: [right, back]. Forward is negative. */
  go?: readonly [number, number];
  /** Off the ground, feet and all, in voxels. */
  rise?: number;
  /** Turns to the left, and of somersault forward. Unbounded. */
  turn?: number;
  flip?: number;
  /** The head tips back (positive) or bows, beyond what keeps its eyes level. */
  look?: number;
}

export interface ClipSpec {
  id: string;
  name: string;
  /** Seconds it takes, without the stop. */
  seconds: number;
  /** The moment it is all for (0..1), and how long the world stands still there. */
  contact: number;
  stop?: number;
  /** The part that repeats for as long as it lasts: a breath, a reel. Both ends are the same pose. */
  loop?: readonly [number, number];
  /** Flown, not stood: the body is wherever the grapple has it, and the feet touch nothing. */
  airborne?: boolean;
  /** Made to be done with a blade in the right hand, and when that blade goes home in the scabbard. */
  armed?: boolean;
  sheathe?: number;
  /** The left hand is open from here to there. */
  palm?: readonly [number, number];
  /** Where it begins, and ends unless the last key says otherwise. */
  from: Omit<Key, 't' | 'beat'>;
  keys: readonly Key[];
}

// ============================================================================ the ground track

export const GROUND_CHANNELS = ['goX', 'goZ', 'rise', 'turn', 'flip', 'grip', 'lx', 'ly', 'lz', 'lyaw', 'lheel', 'rx', 'ry', 'rz', 'ryaw', 'rheel', 'look'] as const;
const G = GROUND_CHANNELS.length, LOOK = G - 1, TAU = Math.PI * 2;

/** Everything of a clip that is not a joint angle, at one instant. */
export interface Ground {
  go: [number, number];
  rise: number;
  /** Radians: to the left, and heels over head. */
  turn: number;
  flip: number;
  look: number;
  /** Under the body: in its own frame, turned and lifted with it. */
  footL: Foot;
  footR: Foot;
}
const foot = (): Foot => ({ x: 0, y: 0, z: 0, yaw: 0, heel: 0 });
export const standGround = (): Ground => ({ go: [0, 0], rise: 0, turn: 0, flip: 0, look: 0, footL: foot(), footR: foot() });

interface Track {
  times: readonly number[];
  keys: readonly Float64Array[];
  slopes: readonly Float64Array[];
}

export interface Clip extends Pick<ClipSpec, 'loop' | 'airborne' | 'armed' | 'sheathe' | 'palm'> {
  id: string;
  name: string;
  /** The joint track: plays on any figure with the pose layer's measurements. */
  move: Move;
  seconds: number;
  stop: number;
  contact: number;
  ground: Track;
}

export function groundAt(c: Pick<Clip, 'ground'>, t: number, out: Ground = standGround()): Ground {
  const { times, keys, slopes } = c.ground, n = times.length, x = clamp(t, 0, 1);
  let i = 0;
  while (i < n - 2 && x > times[i + 1]) i++;
  const h = times[i + 1] - times[i], k = (x - times[i]) / h, k2 = k * k, k3 = k2 * k;
  const a = keys[i], b = keys[i + 1], ma = slopes[i], mb = slopes[i + 1];
  const v = (j: number): number => (2 * k3 - 3 * k2 + 1) * a[j] + (k3 - 2 * k2 + k) * h * ma[j] + (3 * k2 - 2 * k3) * b[j] + (k3 - k2) * h * mb[j];
  out.go[0] = v(0); out.go[1] = v(1); out.rise = Math.max(0, v(2)); out.turn = v(3) * TAU; out.flip = v(4) * TAU; out.look = v(LOOK);
  for (const [f, o] of [[out.footL, 6], [out.footR, 11]] as const) {
    f.x = v(o) - out.go[0]; f.y = Math.max(0, v(o + 1)); f.z = v(o + 2) - out.go[1]; f.yaw = v(o + 3); f.heel = v(o + 4);
  }
  return out;
}

/** The figure's own frame into the one the clip began in. The somersault turns about the middle of the body, a unit up. */
export function groundFrame(g: Ground): { q: Quat; at: Vec3 } {
  const q = qMul(qY(g.turn), qX(-g.flip)), mid = qRot(q, [0, -1, 0]);
  return { q, at: [g.go[0] + mid[0], g.rise + 1 + mid[1], g.go[1] + mid[2]] };
}

/** Seconds of one time round the loop. */
export const loopSeconds = (c: Clip): number => (c.loop ? (c.loop[1] - c.loop[0]) * c.seconds : 0);
/** Seconds the whole clip lasts, going `rounds` times round its loop. */
export const clipLength = (c: Clip, rounds = 1): number => c.seconds + c.stop + Math.max(0, rounds - 1) * loopSeconds(c);

/** Where in the clip (0..1) `seconds` of real time lead: round the loop `rounds` times, standing still at the contact. */
export function clipClock(c: Clip, seconds: number, rounds = 1): { t: number; frozen: boolean } {
  let s = Math.max(0, seconds);
  if (c.loop) {
    const from = c.loop[0] * c.seconds, round = loopSeconds(c), over = s - from, end = round * rounds;
    if (over > 0) s = over < end ? from + (over % round) : over - end + from + round;
  }
  const at = c.contact * c.seconds;
  if (c.stop > 0 && s > at) {
    if (s < at + c.stop) return { t: c.contact, frozen: true };
    s -= c.stop;
  }
  return { t: Math.min(1, s / c.seconds), frozen: false };
}

// ============================================================================ baking

interface Full {
  stance: Stance;
  R: Vec3;
  L: Vec3;
  g: Float64Array;
}

function applied(from: Full, k: Partial<Key>): Full {
  const { beat, via, R, L, footL, footR, go, rise, turn, flip, look, t, ...rest } = k;
  const stance = applyKey(from.stance, rest), g = new Float64Array(from.g), r = R ?? from.R, l = L ?? from.L;
  const chest = bodyPoint(stance, [0, RIG.waistY + RIG.shoulderY, 0]);
  stance.handR = vAdd(chest, r);
  stance.handL = vAdd(chest, l);
  if (go) { g[0] = go[0]; g[1] = go[1]; }
  if (rise !== undefined) g[2] = rise;
  if (turn !== undefined) g[3] = turn;
  if (flip !== undefined) g[4] = flip;
  if (look !== undefined) g[LOOK] = look;
  for (const [f, o, out] of [[footL, 6, 1], [footR, 11, -1]] as const) {
    if (!f) continue;
    g[o] = f[0]; g[o + 1] = f[3] ?? 0; g[o + 2] = f[1]; g[o + 3] = f[2] ?? out * 0.15; g[o + 4] = f[4] ?? 0;
  }
  return { stance, R: r, L: l, g };
}

const at = (c: (typeof CHANNELS)[number]): number => CHANNELS.indexOf(c);
/** How much of a snap each part has done when the hands let go: the hips lead. */
const LEAD = new Float64Array(CHANNEL_COUNT).fill(0.06);
for (const [c, k] of [['hipYaw', 0.55], ['waistYaw', 0.3], ['waistPitch', 0.3], ['waistRoll', 0.3], ['lift', 0.4], ['crouch', 0.45], ['leanFwd', 0.45], ['headYaw', 0.6]] as const) LEAD[at(c)] = k;
const GROUND_LEAD = 0.4;
const mix = (a: Float64Array, b: Float64Array, k: (i: number) => number): Float64Array => a.map((v, i) => v + (b[i] - v) * k(i));
const inLimits = (a: Float64Array): Float64Array => a.map((v, i) => clamp(v, LIMITS[i][0], LIMITS[i][1]));

/** Ways an elbow can point, in the torso's space, for the right arm (the left's are the mirror image). */
const ELBOWS: readonly Vec3[] = [
  [0.35, -1, 0.45], [0.8, -0.6, 0.3], [1, 0, 0.2], [0.8, 0.6, 0.3], [0.3, 1, 0.4], [0.2, 0.2, 1], [0.8, -0.3, -0.5], [0.3, -0.9, -0.4], [0, -1, 0], [0.9, 0.4, -0.5], [0.5, -0.4, 0.9],
];
/** How badly a pose strains the arm whose channels start at `from`, and how far it has to go to get there. */
function strain(a: Float64Array, near: Float64Array | null, from: number): number {
  let cost = 0;
  for (let c = from; c < from + 7; c++) {
    const [lo, hi] = LIMITS[c], over = Math.max(0, lo + 0.05 - a[c], a[c] - hi + 0.05), d = near ? a[c] - near[c] : a[c] * 0.4;
    cost += over * 200 + (over > 0 ? 20 : 0) + d * d * (c - from === 6 ? 0.25 : 1);
  }
  return cost;
}

/**
 * A pose as joint angles. An arm flung out is authored by where it points: a fist a little beyond
 * its length comes in to it. An elbow goes where it was asked to, unless the arm cannot, or nobody
 * asked; then it goes wherever strains the arm least.
 */
function fit(f: Full, near: Float64Array | null, issue: (what: string) => void): Float64Array {
  const s: Stance = { ...f.stance }, quiet = (): void => undefined;
  for (const [hand, pole, side, from] of [['handR', 'poleR', 1, 4], ['handL', 'poleL', -1, 11]] as const) {
    const sh = shoulderAt(s, side), d = vSub(s[hand], sh), l = vLen(d), max = (RIG.upperArm + RIG.foreArm) * 0.985;
    if (l > max + 0.15) issue(`${hand} authored ${(l - max).toFixed(2)} out of reach`);
    if (l > max) s[hand] = vAdd(sh, vScale(d, max / l));
    const asked = s[pole];
    let least = Infinity, pick: Vec3 | null = null;
    for (const e of [asked, ...ELBOWS.map((v): Vec3 => [side * v[0], v[1], v[2]])]) {
      if (!e) continue;
      const cost = strain(bakeStance({ ...s, [pole]: e }, near, {}, quiet), near, from) + (e === asked ? 0 : asked ? 12 : 0);
      if (cost < least) { least = cost; pick = e; }
    }
    s[pole] = pick;
  }
  return bakeStance(s, near, {}, issue);
}

/** The avatar's own legs have no knees: the straight-legged swing that puts its soles nearest the feet of the ground track. */
function straightLegs(a: Float64Array, g: Float64Array): void {
  const swing = (o: number): number => clamp(Math.atan2(-(g[o + 2] - g[1]), Math.max(0.05, RIG.hipY + a[at('lift')] - a[at('crouch')] - g[o + 1])), -1.5, 1.6);
  a[at('legLead')] = swing(6); a[at('legTrail')] = swing(11); a[at('stride')] = 1;
}

/** Problems land in the pose layer's own `BAKE_ISSUES`. */
export function bakeClip(spec: ClipSpec): Clip {
  const bake = (f: Full, near: Float64Array | null, t: number): Float64Array => {
    const a = fit(f, near, (what) => void BAKE_ISSUES.push({ move: spec.id, t, what }));
    straightLegs(a, f.g);
    return a;
  };
  const blank: Full = { stance: STAND, R: [0.34, -0.54, -0.06], L: [-0.34, -0.54, -0.06], g: new Float64Array(G) };
  let full = applied(blank, { footL: [-0.12, 0], footR: [0.12, 0], ...spec.from }), pose = bake(full, null, 0);
  const times = [0], keys = [pose], grounds = [full.g], holds = [true];
  const add = (t: number, a: Float64Array, g: Float64Array, hold: boolean): void => {
    if (t <= times[times.length - 1] || t > 1) throw new Error(`clip '${spec.id}': keys out of order at ${t}`);
    times.push(t); keys.push(a); grounds.push(g); holds.push(hold);
  };
  for (const k of spec.keys) {
    const was = { full, pose, t: times[times.length - 1] };
    full = applied(full, k);
    if (!k.via) pose = bake(full, pose, k.t);
    if (k.beat === 'coil') add(was.t + (k.t - was.t) * 0.68, mix(was.pose, pose, () => 0.93), mix(was.full.g, full.g, () => 0.93), false);
    if (k.beat === 'snap') {
      const whip = Math.max(k.t - WHIP / spec.seconds, was.t + (k.t - was.t) * 0.2);
      const via = k.via ? bake(applied(was.full, k.via), was.pose, k.t) : null;
      if (via) pose = bake(full, via, k.t);
      add(whip, mix(was.pose, via ?? pose, (i) => LEAD[i]), mix(was.full.g, full.g, () => GROUND_LEAD), false);
      if (via) add(whip + (k.t - whip) * 0.5, via, mix(was.full.g, full.g, () => 0.75), false);
      add(k.t, pose, full.g, false);
      add(k.t + THROUGH / spec.seconds, inLimits(mix(pose, via ?? was.pose, (i) => (i === at('spin') ? 0 : -0.05))), full.g, true);
      add(k.t + BACK / spec.seconds, pose, full.g, true);
    } else add(k.t, pose, full.g, k.beat !== undefined);
  }
  if (times[times.length - 1] < 1) throw new Error(`clip '${spec.id}': the last key belongs at t = 1`);
  holds[holds.length - 1] = true;
  const live = Math.min(0.98, spec.contact + 0.12);
  const move: Move = {
    id: spec.id, times, keys, slopes: slopesOf(times, keys, holds), mirrored: false, lead: 'L', arms: true, offHand: 'free', offAlong: null,
    marks: { anticipate: Math.max(0, spec.contact - 0.1), strikeOpen: Math.max(0, spec.contact - 0.06), strikeClose: live, recover: Math.max(live, 0.84) },
  };
  // (`slopesOf` walks the pose layer's channel count; the ground track is padded to it.)
  const wide = grounds.map((g) => { const w = new Float64Array(CHANNEL_COUNT); w.set(g); return w; });
  return {
    id: spec.id, name: spec.name, move, seconds: spec.seconds, stop: spec.stop ?? 0, contact: spec.contact,
    loop: spec.loop, airborne: spec.airborne, armed: spec.armed, sheathe: spec.sheathe, palm: spec.palm,
    ground: { times, keys: wide, slopes: slopesOf(times, wide, holds) },
  };
}

/** The pose a clip starts from, as a resting stance. */
export function firstPose(c: Clip): ReturnType<typeof restPose> {
  const p = restPose();
  arrayToPose(c.move.keys[0], p);
  return p;
}
