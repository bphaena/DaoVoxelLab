/**
 * Snap, hold, hit-stop: how a strike is timed, authored and baked. Pure.
 *
 * Every strike has the same three beats, as shares of its length:
 *
 *   0    .. 0.35   COIL    down into a wound-up pose, and a moment held there
 *   0.35 .. 0.50   SNAP    the hips go first, then the weapon crosses its whole arc in `WHIP` seconds
 *   0.50 .. 1      HOLD    a hair past the mark, back onto it, and there it stays; then it settles
 *
 * A strike is authored as four poses (coil, hit, rest, and the next strike's start) and baked into
 * an ordinary `Move`, which the game's `PlayerAvatar` can throw as it is. What a `BodyPose` has no
 * channel for rides beside it in a `Ground` track: where each foot is planted, how far the body
 * travels, its leap, its spin and its somersault.
 */
import { CHANNELS, CHANNEL_COUNT, LIMITS, RIG, arrayToPose, restPose, type Channel } from '../../combat/anim/pose';
import { STAND, applyKey, bakeStance, type BakeIssue, type BakeOptions, type KeySpec, type Stance } from '../../combat/anim/bake';
import { bodyPoint, shoulderAt, weaponPoint } from '../../combat/anim/fk';
import { shoulderQuat } from '../../combat/anim/reach';
import { clamp, qMul, qRot, qX, qY, vAdd, vScale, vSub, type Quat, type Vec3 } from '../../combat/anim/math';
import { samplePose, slopesOf, type Move } from '../../combat/anim/sample';
import type { Foot } from './legs';

/** The beats, as normalised times. */
export const BEAT = { coil: 0.35, hit: 0.5, settle: 0.84 } as const;
/** Seconds the weapon takes over its arc: three frames at 60 a second. */
export const WHIP = 0.05;
/** Seconds past the hit at which the body is furthest through, and back on its mark. */
const THROUGH = 0.035, BACK = 0.12;

// ============================================================================ authoring

export type FootAt = readonly [x: number, z: number, yaw?: number, y?: number, heel?: number];

/** A pose as it is authored. What it leaves out stays as the pose before had it. */
export interface Key extends Omit<KeySpec, 't' | 'ease' | 'handR' | 'handL' | 'legLead' | 'legTrail' | 'stride'> {
  /** The fists, from the point between the shoulders, in the figure's own directions (x right, y up, z back). */
  R?: Vec3;
  L?: Vec3;
  /** The soles, over the spot the strike began on. */
  footL?: FootAt;
  footR?: FootAt;
  /** How far the body has gone over that spot: [right, back]. Forward is negative. */
  go?: readonly [number, number];
  /** Off the ground, in voxels (feet and all). */
  rise?: number;
  /** Whole-body turn about the vertical and somersault forward, in TURNS. Unbounded, unlike the hips. */
  turn?: number;
  flip?: number;
  /** 1: the off hand holds the weapon; 0: it is free, and goes where `L` says. */
  grip?: number;
}

export interface StrikeSpec {
  id: string;
  name: string;
  /** Seconds the whole strike takes, without hit-stop. */
  seconds: number;
  /** Seconds the world stands still when it lands. */
  stop: number;
  /** An extra pose on the way into the coil (a plant, a take-off), at its own time. */
  wind?: readonly (Key & { t: number })[];
  coil: Key;
  /** A pose half way through the snap, for an arc that must not cut the corner. */
  via?: Key;
  hit: Key;
  /** Where the hold comes to rest, if not simply on the hit. */
  rest?: Key;
  /** A pose on the way home, at its own time, to carry a long weapon clear of the floor. */
  mend?: Key & { t: number };
  /** Where it ends up: the next strike's start. Absent: the class's guard. */
  end?: Key;
  /** What the blow is for: which way it mostly goes. Tests hold the tip to it. */
  line: 'thrust' | 'down' | 'up' | 'cut';
  /** Thrusts: how far the fist swerves half way, to pass the shoulder and not go through it. */
  bow?: Vec3;
  /** Which end of the weapon strikes, if not its tip: how far along, and where the sweep behind it begins. */
  butt?: { tip: number; base: number };
}

// ============================================================================ the ground track

export const GROUND_CHANNELS = ['goX', 'goZ', 'rise', 'turn', 'flip', 'grip', 'lx', 'ly', 'lz', 'lyaw', 'lheel', 'rx', 'ry', 'rz', 'ryaw', 'rheel'] as const;
const G = GROUND_CHANNELS.length;

/** Everything of a strike that is not a joint angle, at one instant. */
export interface Ground {
  /** How far the body has travelled from where the strike began. */
  go: [number, number];
  rise: number;
  /** Radians, positive to the left. */
  turn: number;
  /** Radians, positive forward (heels over head). */
  flip: number;
  grip: number;
  /** The feet under the body: in its own frame, turned and lifted with it. */
  footL: Foot;
  footR: Foot;
}

const TAU = Math.PI * 2;
const foot = (): Foot => ({ x: 0, y: 0, z: 0, yaw: 0, heel: 0 });
export const standGround = (): Ground => ({ go: [0, 0], rise: 0, turn: 0, flip: 0, grip: 0, footL: foot(), footR: foot() });

export interface Strike {
  id: string;
  name: string;
  /** The joint track: plays on any figure with the pose layer's measurements. */
  move: Move;
  seconds: number;
  stop: number;
  line: StrikeSpec['line'];
  /** The normalised time the blow lands. */
  contact: number;
  ground: { times: readonly number[]; keys: readonly Float64Array[]; slopes: readonly Float64Array[] };
  /** How far along the weapon the business end is, and where its edge begins. */
  tip: number;
  base: number;
}

export function groundAt(s: Strike, t: number, out: Ground = standGround()): Ground {
  const { times, keys, slopes } = s.ground, n = times.length, x = clamp(t, 0, 1);
  let i = 0;
  while (i < n - 2 && x > times[i + 1]) i++;
  const h = times[i + 1] - times[i], k = (x - times[i]) / h, k2 = k * k, k3 = k2 * k;
  const a = keys[i], b = keys[i + 1], ma = slopes[i], mb = slopes[i + 1];
  const v = (c: number): number => (2 * k3 - 3 * k2 + 1) * a[c] + (k3 - 2 * k2 + k) * h * ma[c] + (3 * k2 - 2 * k3) * b[c] + (k3 - k2) * h * mb[c];
  out.go[0] = v(0); out.go[1] = v(1); out.rise = Math.max(0, v(2)); out.turn = v(3) * TAU; out.flip = v(4) * TAU; out.grip = clamp(v(5), 0, 1);
  for (const [f, o] of [[out.footL, 6], [out.footR, 11]] as const) {
    f.x = v(o) - out.go[0]; f.y = Math.max(0, v(o + 1)); f.z = v(o + 2) - out.go[1]; f.yaw = v(o + 3); f.heel = v(o + 4);
  }
  return out;
}

/** The hit-stop clock: where in the strike (0..1) `seconds` of real time lead, standing still for `stop` at the hit. */
export function strikeClock(s: Strike, seconds: number, stop = 0): { t: number; frozen: boolean } {
  const at = s.contact * s.seconds;
  if (seconds <= at) return { t: clamp(seconds / s.seconds, 0, 1), frozen: false };
  if (seconds < at + stop) return { t: s.contact, frozen: true };
  return { t: Math.min(1, (seconds - stop) / s.seconds), frozen: false };
}

const pose = restPose(), ground = standGround();
/** The figure's own frame into the one the strike began in: travel, leap, spin and somersault. */
export function groundFrame(g: Ground): { q: Quat; at: Vec3 } {
  const q = qMul(qY(g.turn), qX(-g.flip));
  // (The somersault turns about the middle of the body, a unit up.)
  const mid = qRot(q, [0, -1, 0]);
  return { q, at: [g.go[0] + mid[0], g.rise + 1 + mid[1], g.go[1] + mid[2]] };
}
/** Where a point `along` the weapon is at `t`, over the ground the strike began on. */
export function bladeAt(s: Strike, t: number, along: number): Vec3 {
  const f = groundFrame(groundAt(s, t, ground));
  return vAdd(f.at, qRot(f.q, weaponPoint(samplePose(s.move, t, pose), 1, along)));
}

// ============================================================================ baking

/** How a class holds its weapon. */
export interface Form {
  tip: number;
  base: number;
  /** Two-handed: where the off hand goes along the weapon, and how far it may slide. */
  off: { offAlong: number; offSlide: readonly [number, number] } | null;
  guard: Key;
}

/** Everything found wrong while baking; the tests assert there is nothing. */
export const STRIKE_ISSUES: BakeIssue[] = [];

interface Full {
  stance: Stance;
  R: Vec3;
  L: Vec3;
  g: Float64Array;
  /** Where the elbows were found to point. */
  elbows?: [Vec3 | null, Vec3 | null];
}

const chest = (s: Stance): Vec3 => bodyPoint(s, [0, RIG.waistY + RIG.shoulderY, 0]);

function applied(from: Full, k: Key): Full {
  const { R, L, footL, footR, go, rise, turn, flip, grip, ...rest } = k;
  const stance = applyKey(from.stance, rest as Partial<KeySpec>), g = new Float64Array(from.g);
  const r = R ?? from.R, l = L ?? from.L, c = chest(stance);
  stance.handR = vAdd(c, r);
  stance.handL = vAdd(c, l);
  if (go) { g[0] = go[0]; g[1] = go[1]; }
  if (rise !== undefined) g[2] = rise;
  if (turn !== undefined) g[3] = turn;
  if (flip !== undefined) g[4] = flip;
  if (grip !== undefined) g[5] = grip;
  for (const [f, o, k2] of [[footL, 6, -1], [footR, 11, 1]] as const) {
    if (!f) continue;
    g[o] = f[0]; g[o + 2] = f[1]; g[o + 3] = f[2] ?? -k2 * 0.15; g[o + 1] = f[3] ?? 0; g[o + 4] = f[4] ?? 0;
  }
  return { stance, R: r, L: l, g };
}

/** The pose `k` of the way from one to the other as the eye would draw it: fists and blades in straight lines. */
function between(a: Full, b: Full, k: number, body: number, bow: Vec3): Full {
  const s: Stance = { ...b.stance }, v3 = (p: Vec3, q: Vec3, m = k): Vec3 => vAdd(vScale(p, 1 - m), vScale(q, m));
  for (const c of ['hipYaw', 'waistYaw', 'waistPitch', 'waistRoll', 'lift', 'crouch', 'leanFwd', 'headYaw', 'spin'] as const) s[c] = a.stance[c] + (b.stance[c] - a.stance[c]) * body;
  for (const c of ['handR', 'bladeR', 'edgeR', 'handL', 'bladeL', 'edgeL'] as const) s[c] = v3(a.stance[c], b.stance[c]);
  // (Round the shoulder, not through it.)
  s.handR = vAdd(s.handR, vScale(bow, Math.sin(Math.PI * k)));
  const c = chest(s);
  return { stance: s, R: vSub(s.handR, c), L: vSub(s.handL, c), g: mix(a.g, b.g, () => k), elbows: [b.elbows?.[0] ?? null, null] };
}

const at = (c: Channel): number => CHANNELS.indexOf(c);
/** How much of the snap each part of the body has done when the weapon is let go: the hips lead, the hands come last. */
const LEAD = new Float64Array(CHANNEL_COUNT).fill(0.06);
for (const [c, k] of [['hipYaw', 0.6], ['waistYaw', 0.3], ['waistPitch', 0.3], ['waistRoll', 0.3], ['legLead', 0.5], ['legTrail', 0.5], ['stride', 1], ['lift', 0.5], ['crouch', 0.5], ['leanFwd', 0.45], ['headYaw', 0.6], ['spin', 0.1]] as const) LEAD[at(c)] = k;
/** The ground goes out from under first of all. */
const GROUND_LEAD = 0.55;

const mix = (a: ArrayLike<number>, b: ArrayLike<number>, k: (i: number) => number): Float64Array => Float64Array.from(a, (v, i) => v + (b[i] - v) * k(i));
const inLimits = (a: Float64Array): Float64Array => a.map((v, i) => clamp(v, LIMITS[i][0], LIMITS[i][1]));

// ---------------------------------------------------------------------------- fitting an arm to a pose

/** Ways an elbow can point, in the torso's space, for the right arm (the left's are the mirror image). */
const ELBOWS: readonly Vec3[] = [
  [0.35, -1, 0.45], [0.8, -0.6, 0.3], [1, 0, 0.2], [0.8, 0.6, 0.3], [0.3, 1, 0.4], [0.2, 0.2, 1], [0.8, -0.3, -0.5], [0.3, -0.9, -0.4], [0, -1, 0], [0.9, 0.4, -0.5], [0.5, -0.4, 0.9],
];
const PITCH_R = at('wristR.0'), PITCH_L = at('wristL.0');
const nothing = (): void => undefined;

/** A wrist cannot point what it holds back up its own forearm: keep its pitch on the near side of that. */
function unwind(a: Float64Array): Float64Array {
  for (const c of [PITCH_R, PITCH_L]) {
    while (a[c] > LIMITS[c][1] + 1e-9 && a[c] - TAU >= LIMITS[c][0] - 0.6) a[c] -= TAU;
    while (a[c] < LIMITS[c][0] - 1e-9 && a[c] + TAU <= LIMITS[c][1] + 0.6) a[c] += TAU;
  }
  return a;
}
/** How badly a pose strains the arm in channels `from..from+6`, and how far that arm has to go to get there. */
function strain(a: Float64Array, near: ArrayLike<number> | null, from: number): number {
  let cost = 0;
  for (let c = from; c < from + 7; c++) {
    const [lo, hi] = LIMITS[c], over = Math.max(0, lo + 0.05 - a[c], a[c] - hi + 0.05), d = near ? a[c] - near[c] : a[c] * 0.4;
    cost += over * 200 + (over > 0 ? 20 : 0) + d * d * (c - from === 6 ? 0.25 : 1);
  }
  return cost;
}

/**
 * One authored pose as joint angles: the elbows go wherever strains the arms least, and a fist set a
 * little too far out comes in until both arms reach. `near` is the pose before it.
 */
function fit(f: Full, near: ArrayLike<number> | null, off: Form['off'], issue: (what: string) => void, loose = false): Float64Array {
  const s = { ...f.stance }, flip = (v: Vec3): Vec3 => [-v[0], v[1], v[2]], o: BakeOptions = off ?? {};
  let moved = 0;
  const pull = (to: Vec3, by: number): void => {
    const d = vSub(to, s.handR), l = Math.hypot(...d);
    s.handR = vAdd(s.handR, vScale(d, by / l));
    moved += by;
  };
  for (const [hand, side] of [['handR', 1], ['handL', -1]] as const) {
    const sh = shoulderAt(s, side), d = vSub(s[hand], sh), l = Math.hypot(...d), max = (RIG.upperArm + RIG.foreArm) * 0.985;
    if (l > max) { s[hand] = vAdd(sh, vScale(d, max / l)); if (side > 0) moved += l - max; }
  }
  let best: Float64Array | null = null;
  const search = (hand: 'poleR' | 'poleL', from: number): void => {
    let least = Infinity, pick: Vec3 | null = null;
    const set = f.elbows?.[hand === 'poleR' ? 0 : 1];
    for (const e of set ? [set] : ELBOWS) {
      const pole = set ?? (hand === 'poleR' ? e : flip(e)), a = unwind(bakeStance({ ...s, [hand]: pole }, near, o, nothing)), c = strain(a, near, from);
      if (c < least) { least = c; pick = pole; best = a; }
    }
    s[hand] = pick;
  };
  for (let i = 0; ; i++) {
    search('poleR', 4);
    let short = false;
    bakeStance(s, near, o, (w) => { if (w.includes('off hand out')) short = true; });
    if (!short || i > 14) break;
    pull(vAdd(shoulderAt(s, -1), [0, 0, 0]), 0.025);
  }
  search('poleL', 11);
  // (Kept: the pose is authored from where the fist really got to.)
  f.R = vSub(s.handR, chest(s)); f.stance.handR = s.handR;
  if (moved > 0.2) issue(`right hand moved ${moved.toFixed(2)} to reach`);
  bakeStance(s, near, o, (w) => { if (w.includes('reach') && !(loose && w.startsWith('left'))) issue(w); });
  const a = best!;
  for (let c = 0; c < CHANNEL_COUNT; c++) if (a[c] < LIMITS[c][0] - 1e-9 || a[c] > LIMITS[c][1] + 1e-9) {
    if (!(loose && c >= 11)) issue(`${CHANNELS[c]} = ${a[c].toFixed(2)} outside [${LIMITS[c][0].toFixed(2)}, ${LIMITS[c][1].toFixed(2)}]`);
    a[c] = clamp(a[c], LIMITS[c][0], LIMITS[c][1]);
  }
  return a;
}

/** The steps of a thrust down its line, as shares of the way and of the whip's time. */
const RAIL = [[0.1, 0.2], [0.24, 0.38], [0.4, 0.54], [0.58, 0.69], [0.76, 0.82], [0.9, 0.92]] as const;

/** Where the right elbow is in pose `a`, as a direction in the torso's space: the next pose keeps it there. */
const elbowOf = (a: ArrayLike<number>): Vec3 => qRot(shoulderQuat(1, [a[4], a[5], a[6]]), [0, -1, 0]);

/** A thrust's poses after its coil: the fist on the line at every step, the elbow carried along from the step before. */
function rails(coil: Full, hit: Full, from: Float64Array, form: Form, bow: Vec3, issue: (what: string) => void): { full: Full; pose: Float64Array }[] {
  const out: { full: Full; pose: Float64Array }[] = [], off = hit.g[5] > 0.5 ? form.off : null;
  let pose = from;
  for (const k of [0, ...RAIL.map((r) => r[0]), 1]) {
    const full: Full = { ...(k === 1 ? hit : between(coil, hit, k, 0.45 + 0.55 * k, bow)), elbows: [elbowOf(pose), null] };
    pose = fit(full, pose, off, issue, k < 1 && !off);
    out.push({ full, pose });
  }
  return out;
}

/** The way for the elbow to point in the coil that lets the whole thrust run with the least to-do. */
function onRails(coil: Full, hit: Full, near: ArrayLike<number>, form: Form, bow: Vec3): Vec3 {
  let least = Infinity, pick = ELBOWS[0];
  for (const e of ELBOWS) {
    const c: Full = { ...coil, stance: { ...coil.stance }, elbows: [e, null] };
    let pose = fit(c, near, c.g[5] > 0.5 ? form.off : null, nothing, true), cost = strain(pose, near, 4) * 0.2;
    for (const next of rails(c, { ...hit, stance: { ...hit.stance } }, pose, form, bow, nothing)) {
      cost += strain(next.pose, pose, 4) * 4;
      pose = next.pose;
    }
    if (cost < least) { least = cost; pick = e; }
  }
  return pick;
}

/** Bake a class's combo: each strike starts in the pose the one before it ended in, the last ends in the guard. */
export function forge(form: Form, specs: readonly StrikeSpec[]): Strike[] {
  const blank: Full = { stance: STAND, R: [0.3, -0.5, -0.1], L: [-0.3, -0.5, -0.1], g: new Float64Array(G) };
  blank.g[5] = form.off ? 1 : 0;
  const guard = applied(blank, form.guard);
  const bake = (f: Full, near: ArrayLike<number> | null, id: string, t: number): Float64Array =>
    fit(f, near, form.off && f.g[5] > 0.5 ? form.off : null, (what) => void STRIKE_ISSUES.push({ move: id, t, what }));
  const guardPose = bake(guard, null, `${specs[0].id}:guard`, 0);
  let from = guard, fromPose = guardPose;
  return specs.map((spec, n) => {
    const times: number[] = [0], full: Full[] = [from], keys: Float64Array[] = [fromPose], holds = [true];
    const add = (t: number, f: Full, a: Float64Array, hold: boolean): void => {
      if (t <= times[times.length - 1]) throw new Error(`'${spec.id}': keys out of order at ${t}`);
      times.push(t); full.push(f); keys.push(a); holds.push(hold);
    };
    let f = from, a = fromPose;
    const go = (t: number, k: Key, hold: boolean): void => { f = applied(f, k); a = bake(f, a, spec.id, t); add(t, f, a, hold); };
    for (const { t, ...k } of spec.wind ?? []) go(t, k, false);
    // The coil is all but reached early, and deepens by a last few per cent while it is held.
    const start = { f, a, t: times[times.length - 1] };
    const coil = applied(f, spec.coil), bow = spec.bow ?? [0.08, -0.12, 0];
    if (spec.line === 'thrust') coil.elbows = [onRails(coil, applied(coil, spec.hit), a, form, bow), null];
    const coilPose = bake(coil, a, spec.id, BEAT.coil);
    const early = start.t + (BEAT.coil - start.t) * 0.68;
    add(early, { ...coil, g: mix(start.f.g, coil.g, () => 0.93) }, mix(start.a, coilPose, () => 0.93), false);
    add(BEAT.coil, coil, coilPose, true);
    f = coil; a = coilPose;
    // The snap: hips, then the whip.
    const hit = applied(coil, spec.hit);
    const rail = spec.line === 'thrust' ? rails(coil, hit, coilPose, form, bow, (what) => void STRIKE_ISSUES.push({ move: spec.id, t: 0.45, what })) : null;
    const via = spec.via ? applied(coil, spec.via) : null, viaPose = via ? bake(via, coilPose, spec.id, 0.45) : null;
    const hitPose = rail ? rail[rail.length - 1].pose : bake(hit, viaPose ?? coilPose, spec.id, BEAT.hit);
    const whip = BEAT.hit - Math.min(WHIP / spec.seconds, (BEAT.hit - BEAT.coil) * 0.8);
    const first = viaPose ? mix(coilPose, viaPose, (i) => Math.min(1, LEAD[i] * 1.6)) : mix(coilPose, hitPose, (i) => LEAD[i]);
    add(whip, { ...hit, g: mix(coil.g, hit.g, () => GROUND_LEAD) }, first, false);
    // A thrust goes down its line: the fist and the point are set on it at every step, not left to the joints.
    if (rail) {
      // (An empty hand swings from its shoulder; only the one that thrusts runs on rails.)
      const arms = (p: Float64Array, k: number): Float64Array => (hit.g[5] > 0.5 ? p : p.map((v, c) => (c >= 11 && c <= 17 ? coilPose[c] + (hitPose[c] - coilPose[c]) * k : v)));
      keys.pop(); times.pop(); full.pop(); holds.pop();
      // (The hips are half way there before the fist has left.)
      [[0, 0], ...RAIL].forEach(([k, when], i) => add(whip + (BEAT.hit - whip) * when, { ...rail[i].full, g: mix(coil.g, hit.g, () => GROUND_LEAD + (1 - GROUND_LEAD) * k) }, arms(rail[i].pose, k), false));
    }
    if (via && viaPose) add(whip + (BEAT.hit - whip) * 0.52, { ...via, g: mix(coil.g, hit.g, () => 0.8) }, viaPose, false);
    add(BEAT.hit, hit, hitPose, false);
    // A hair through the mark, then back onto it: the weight arrives after the blade does.
    const last = viaPose ?? coilPose;
    const through = inLimits(mix(hitPose, last, (i) => (i >= 4 && i <= 17 ? -0.045 : -0.07)));
    through[at('crouch')] = Math.min(0.4, hitPose[at('crouch')] + 0.025);
    through[at('spin')] = hitPose[at('spin')]; through[at('slide')] = hitPose[at('slide')];
    add(BEAT.hit + THROUGH / spec.seconds, hit, through, true);
    const rest = applied(hit, spec.rest ?? {});
    if (rail) rest.elbows = [elbowOf(hitPose), null];
    const restPose_ = bake(rest, hitPose, spec.id, 0.6);
    const back = Math.min(BEAT.hit + BACK / spec.seconds, 0.72);
    add(back, rest, restPose_, true);
    // It breathes there: one slow sink of the chest, not a freeze-frame.
    const breath = Float64Array.from(restPose_);
    breath[at('crouch')] = Math.min(0.4, breath[at('crouch')] + 0.01 * spec.seconds); breath[at('waistPitch')] += 0.02 * spec.seconds;
    add(BEAT.settle, rest, inLimits(breath), true);
    const lastOne = n === specs.length - 1 && !spec.end;
    // (Where a strike ends is where the next begins: its own spot, its own count of turns.)
    const endFull = lastOne ? home(guard, rest) : applied(rest, spec.end ?? {});
    let homeward = restPose_;
    if (spec.mend) {
      const { t, ...k } = spec.mend, mend = applied(rest, k);
      homeward = bake(mend, restPose_, spec.id, t);
      add(t, mend, homeward, false);
    }
    // (Back in the guard the combo began in, to the joint: thrown again, it does not twitch.)
    const endPose = lastOne ? guardPose : bake(endFull, homeward, spec.id, 1);
    add(1, endFull, endPose, true);
    from = rebase(endFull); fromPose = endPose;
    legsFor(keys, full);
    const two = form.off !== null && full.every((x) => x.g[5] > 0.5);
    const move: Move = {
      id: spec.id, times, keys, slopes: slopesOf(times, keys, holds), mirrored: false, lead: 'L', arms: true,
      offHand: two ? 'grip' : 'free', offAlong: two ? form.off!.offAlong : null,
      marks: { anticipate: BEAT.coil, strikeOpen: whip, strikeClose: back, recover: BEAT.settle },
    };
    const gk = full.map((x) => x.g);
    return {
      id: spec.id, name: spec.name, move, seconds: spec.seconds, stop: spec.stop, line: spec.line, contact: BEAT.hit, tip: spec.butt?.tip ?? form.tip, base: spec.butt?.base ?? form.base,
      ground: { times, keys: gk, slopes: groundSlopes(times, gk, holds) },
    };
  });
}

/** The guard, standing where `f` has got to. */
function home(guard: Full, f: Full): Full {
  const g = new Float64Array(guard.g), turn = Math.round(f.g[3]), flip = Math.round(f.g[4]);
  for (const o of [6, 11]) { g[o] += f.g[0]; g[o + 2] += f.g[1]; }
  g[0] = f.g[0]; g[1] = f.g[1]; g[3] = turn; g[4] = flip;
  return { ...guard, g };
}
function rebase(f: Full): Full {
  const g = new Float64Array(f.g);
  for (const o of [6, 11]) { g[o] -= g[0]; g[o + 2] -= g[1]; }
  g[0] = g[1] = 0; g[3] -= Math.round(g[3]); g[4] -= Math.round(g[4]);
  return { ...f, g };
}

/** The old figure has no knees: give it the straight-legged swing that puts its soles nearest these. */
function legsFor(keys: Float64Array[], full: readonly Full[]): void {
  keys.forEach((a, i) => {
    const g = full[i].g, lead = at('legLead'), trail = at('legTrail');
    const swing = (o: number): number => clamp(Math.atan2(-(g[o + 2] - g[1]), RIG.hipY - a[at('crouch')] - g[o + 1]), -1.5, 1.6);
    a[lead] = swing(6); a[trail] = swing(11); a[at('stride')] = 1;
  });
}

function groundSlopes(times: readonly number[], keys: readonly Float64Array[], holds: readonly boolean[]): Float64Array[] {
  return keys.map((_, i) => Float64Array.from({ length: G }, (_x, c) => {
    if (i === 0 || i === keys.length - 1 || holds[i]) return 0;
    const h0 = times[i] - times[i - 1], h1 = times[i + 1] - times[i];
    const d0 = (keys[i][c] - keys[i - 1][c]) / h0, d1 = (keys[i + 1][c] - keys[i][c]) / h1;
    return d0 * d1 > 0 ? (3 * (h0 + h1)) / ((2 * h1 + h0) / d0 + (h1 + 2 * h0) / d1) : 0;
  }));
}

/** The pose a strike starts from, as joint angles. */
export function startPose(s: Strike): ReturnType<typeof restPose> {
  const p = restPose();
  arrayToPose(s.move.keys[0], p);
  p.offHand = s.move.offHand;
  return p;
}
