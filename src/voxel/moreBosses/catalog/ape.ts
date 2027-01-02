/**
 * The Mountain White Ape: small, fast and never still. A silver-furred martial spirit ape with a
 * crimson war mask, a torn jade sash and a staff of spirit jade. It runs on its knuckles, vaults
 * over its prey and fights upright.
 */
import { CELL, hash, type Paint, type Sculpt, type Tone } from '../../entities/schema';
import { TAU, add, bump, clamp01, ease, lerp, loop, mix3, qAim, qBetween, qMul, timeline, unit, type Key } from '../maths';
import * as P from '../palette';
import { footTo, handTo, stride, type Frame, type PoseBuffer } from '../pose';
import { defineBoss, type BossBone, type PoseMoment } from '../schema';
import { blob, mod, pairs, stroke, tower } from '../shapes';

const FRAME: Frame = { arm: 0.5, fore: 0.47, grip: 0.1, thigh: 0.4, shin: 0.36, ankle: 2 * CELL, elbow: [0.8, -0.55, 0.2] };
const BODY_Y = 0.84, SHOULDER: readonly [number, number, number] = [0.5, 0.5, -0.02];

// ============================================================================ fur

/** Overlapping locks: each column of hair ends at its own height, light at the root, blue at the tip. */
const fur = (seed: number, length = 6, base: Tone = P.FUR): Paint => (x, y, z) => {
  const strand = Math.floor((x + 40) / 2) * 7 + Math.floor((z + 40) / 2) * 3, lock = mod(y + Math.floor(hash(strand, 0, 0, seed) * length), length);
  return lock === 0 ? P.FUR_SHADE : lock === 1 ? P.FUR_MID : lock === length - 1 ? P.FUR_LIGHT : base;
};

/** A ragged fringe of hair hanging from y0: one lock per column, longest near `mid`. */
const fringe = (s: Sculpt, x0: number, x1: number, z0: number, z1: number, y0: number, long: number, seed: number): void => {
  for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
    const n = Math.max(1, Math.round(long * (0.45 + 0.55 * hash(x >> 1, 1, z >> 1, seed))));
    for (let i = 0; i < n; i++) s.set(x, y0 - i, z, i === n - 1 ? P.FUR_SHADE : i >= n - 2 ? P.FUR_MID : i === 0 ? P.FUR_LIGHT : P.FUR);
  }
};

// ============================================================================ trunk

const hips = (s: Sculpt): void => {
  tower(s, -5, 4, (y) => ({ w: y < -2 ? 4.3 : 5.3, d: y < -2 ? 3.6 : 4.4, n: 3 }), fur(1));
  // The sash: two turns of jade silk between gold cords, knotted on the left hip.
  tower(s, 0, 4, () => ({ w: 6, d: 5, n: 3 }), (_x, y, z) => (y === 0 || y === 4 ? P.GOLD : mod(z + y * 2, 7) === 0 ? P.JADE_DARK : P.JADE));
  s.box(-8, -6, 0, 4, -3, 0, P.JADE).box(-9, -8, 1, 3, -2, -1, P.JADE_LIGHT).box(-8, -7, 2, 2, -4, 1, P.GOLD_LIGHT);
};

/** One torn strip of the sash, from the top down; the hem is eaten away. */
const strip = (w: number, long: number, seed: number, last: boolean) => (s: Sculpt): void => {
  for (let y = 0; y > -long; y--) for (let x = 0; x < w; x++) {
    const left = last ? long + y - 1 - Math.floor(hash(x, 0, 0, seed) * 5) : 9;
    if (left < 0) continue;
    const edge = x === 0 || x === w - 1;
    s.set(x - Math.floor(w / 2), y, 0, edge ? (mod(y, 5) === 0 ? P.GOLD_LIGHT : P.GOLD) : last && left < 2 ? P.JADE_DARK : mod(y, 9) < 2 ? P.JADE_DARK : mod(x * 3 + y, 8) === 0 ? P.JADE_LIGHT : P.JADE);
  }
};

const chest = (s: Sculpt): void => {
  const w = [4.8, 5, 5.2, 5.7, 6.4, 7.1, 7.6, 7.9, 8, 7.6, 6.4, 4.6], d = [4.2, 4.3, 4.5, 4.9, 5.3, 5.7, 6, 6.1, 5.9, 5.4, 4.6, 3.4];
  tower(s, -1, 10, (y) => ({ w: w[y + 1], d: d[y + 1], z: 0.06 * (y + 1), n: 2.7 }), fur(2));
  // A bare breast of dark hide: two slabs of muscle over a ridged belly.
  s.pair(0, 5, 5, 8, -6, -4, P.HIDE).pair(1, 4, 6, 8, -7, -6, P.HIDE).pair(1, 3, 7, 8, -7, -7, P.HIDE_LIGHT).pair(0, 0, 5, 8, -6, -5, P.HIDE_DARK).pair(1, 5, 4, 4, -6, -4, P.HIDE_DARK);
  s.pair(0, 2, -1, 4, -6, -4, (x, y) => (mod(y, 2) === 1 ? P.HIDE_DARK : mod(x, 4) === 0 ? P.HIDE_LIGHT : P.HIDE)).erase(-3, 2, -1, 3, -6, -6);
  // Hackles along the spine.
  for (const [y, l] of [[9, 4], [6, 4], [3, 3]] as const) for (let i = 0; i < l; i++) s.c(Math.max(2, 6 - i * 2), y - i, y + 1 - i, 5 + (i >> 1), 6 + (i >> 1), i === 0 ? P.FUR_LIGHT : i === l - 1 ? P.FUR_MID : P.FUR);
};

/** The silver cape over his shoulders, long at the back. */
const mantle = (s: Sculpt): void => {
  tower(s, 0, 2, (y) => ({ w: 8.6 - y * 1.2, d: 6.6 - y * 0.8, z: 0.6, n: 2.6 }), fur(3, 4, P.FUR_LIGHT));
  for (let x = -9; x <= 8; x++) for (let z = -6; z <= 7; z++) {
    const e = Math.abs((x + 0.5) / 8.6) ** 2.6 + Math.abs((z - 0.1) / 6.6) ** 2.6;
    if (e > 1 || e < 0.62 || (z < -2 && Math.abs(x + 0.5) < 6)) continue;
    const n = 1 + Math.round((z > 2 ? 4 : 2) * hash(x, 4, z, 7));
    for (let i = 1; i <= n; i++) s.set(x, -i, z, i === n ? P.FUR_MID : P.FUR);
  }
};

/** Prayer beads with the spirit core hanging from them. */
const beads = (s: Sculpt): void => {
  for (let i = 0; i <= 8; i++) {
    const a = (i / 8 - 0.5) * 2, x = Math.round(a * 5.2), y = Math.round(-5.2 * (1 - a * a) ** 0.6), big = i === 4;
    if (!big) s.box(x - 1, x, y, y + 1, -1, 0, i % 2 ? P.CRIMSON_DARK : P.WARPAINT);
  }
  s.c(4, -8, -5, -2, 0, P.GOLD).c(2, -4, -4, -1, 0, P.GOLD_LIGHT);
};

// ============================================================================ head

const head = (s: Sculpt): void => {
  const coat = fur(5, 4, P.FUR_LIGHT);
  blob(s, 0, 4.5, 0, 5.4, 5, 5, coat, 2.6);
  s.pair(4, 5, -1, 3, -4, 0, coat).pair(5, 6, 0, 1, -3, 0, P.FUR_MID).pair(4, 5, -3, -2, -3, -1, P.FUR_MID).pair(6, 6, 2, 4, -3, 0, coat);
  // Dark face set into the hood of fur, a heavy brow over it.
  s.pair(0, 4, 0, 7, -6, -4, P.HIDE).pair(4, 4, 0, 1, -6, -6, coat).pair(0, 4, 6, 7, -7, -5, P.HIDE_LIGHT).pair(0, 3, 6, 6, -7, -7, P.HIDE);
  // War paint: a crimson blaze from crown to nose, wings over the temples, two slashes on each cheek.
  s.pair(0, 0, 6, 9, -7, -4, P.WARPAINT).pair(2, 4, 7, 7, -7, -5, P.WARPAINT).pair(4, 5, 8, 8, -6, -4, P.WARPAINT).pair(0, 0, 8, 8, -8, -7, P.GOLD_LIGHT);
  s.pair(3, 4, 3, 3, -6, -5, P.WARPAINT).pair(3, 4, 1, 1, -6, -4, P.WARPAINT).pair(5, 5, 2, 3, -5, -4, P.WARPAINT_DARK);
  // A ruff of white fur frames it.
  s.pair(5, 5, -2, 1, -6, -3, coat).pair(5, 6, 4, 7, -5, -2, coat).pair(4, 4, -3, -2, -5, -2, P.FUR_LIGHT).pair(6, 6, -1, 5, -4, -2, P.FUR_LIGHT).pair(1, 3, 9, 9, -6, -3, P.FUR_LIGHT);
  // Burning eyes in deep sockets.
  s.pair(1, 4, 4, 5, -6, -5, P.HIDE_DARK).pair(1, 3, 4, 5, -6, -6, P.EYE_GOLD).pair(3, 3, 4, 4, -6, -6, P.HIDE_DARK).pair(1, 1, 4, 5, -6, -6, P.INK);
  // Muzzle with flared nostrils.
  s.pair(0, 2, 0, 2, -9, -5, P.HIDE_LIGHT).pair(0, 1, 2, 4, -8, -6, P.HIDE_LIGHT).pair(0, 0, 3, 5, -8, -7, P.WARPAINT).pair(1, 1, 2, 2, -9, -9, P.INK).pair(2, 2, 1, 1, -9, -9, P.HIDE);
  s.pair(0, 2, -1, -1, -8, -4, P.MAW).pair(2, 2, -2, -1, -9, -8, P.IVORY).pair(0, 0, -1, -1, -9, -9, P.IVORY);
  // Ears, and the gold fillet with its jade.
  s.pair(5, 6, 3, 6, 0, 1, P.HIDE).pair(6, 6, 4, 5, 0, 0, P.HIDE_LIGHT).pair(6, 6, 2, 3, 1, 1, P.GOLD);
  s.tint(-6, 5, 7, 7, -3, 5, P.GOLD);
};

const jaw = (s: Sculpt): void => {
  s.c(6, -3, -2, -6, 0, P.HIDE).c(6, -1, -1, -6, 0, P.MAW).c(2, 0, 0, -4, -1, P.BLOOD_LIGHT).pair(2, 2, -1, 1, -6, -6, P.IVORY).c(4, -4, -4, -5, -1, P.HIDE_DARK);
  // A short beard on the chin.
  for (let i = 0; i < 3; i++) s.c(i < 2 ? 4 : 2, -5 - i, -4 - i, -5 + i, -3 + i, i === 2 ? P.FUR_MID : P.FUR_LIGHT);
};

const crest = (s: Sculpt): void => {
  for (const [z, h, lean] of [[-4, 4, 0.9], [-1, 5, 1], [2, 5, 1.2]] as const) for (let i = 0; i < h; i++) {
    const back = Math.round(i * lean), w = i < 2 ? 4 : 2;
    s.c(w, i, i, z + back, z + back + (i < h - 1 ? 2 : 1), i === h - 1 ? P.FUR_SHADE : i === h - 2 ? P.FUR_MID : P.FUR_LIGHT);
  }
};

// ============================================================================ limbs

const limbs: BossBone[] = pairs([
  { id: 'arm', parent: 'chest', at: SHOULDER, sculpt: (s) => {
    blob(s, 0.6, 0, 0, 4.6, 4.4, 4.5, fur(11), 2.5);
    tower(s, -8, -1, (y) => ({ w: 3.5 - (y < -6 ? 0.5 : 0), d: 3.7 - (y < -6 ? 0.5 : 0), z: y > -6 ? -0.3 : 0, n: 2.8 }), fur(12));
    fringe(s, 3, 4, -2, 3, -2, 4, 13);
  } },
  { id: 'fore', parent: 'arm*', at: [0, -FRAME.arm, 0], sculpt: (s) => {
    tower(s, -7, 2, (y) => ({ w: [2.6, 2.9, 3.3, 3.8, 4.2, 4.3, 4.1, 3.8, 3.5, 2.8][y + 7], d: [2.6, 2.9, 3.4, 4, 4.4, 4.4, 4.2, 3.8, 3.5, 2.8][y + 7], n: 2.7 }), fur(14));
    // Long hair streaming off the back of the forearm.
    fringe(s, -2, 3, 3, 5, 1, 7, 15);
    fringe(s, 3, 4, -1, 2, 0, 5, 16);
    // Hand wraps.
    tower(s, -8, -5, () => ({ w: 3.5, d: 3.5, n: 3 }), (_x, y) => (y === -5 ? P.GOLD : mod(y, 2) ? P.CRIMSON_DARK : P.WARPAINT));
  } },
  { id: 'hand', parent: 'fore*', at: [0, -FRAME.fore, 0], sculpt: (s) => {
    s.round(-3, 2, -3, 0, -3, 2, 1, P.HIDE, 'y').box(-3, 2, -3, -2, -3, 2, (_x, y, z) => (mod(z, 2) ? P.HIDE_LIGHT : y === -3 ? P.HIDE_DARK : P.HIDE));
    s.box(-4, -4, -2, 0, -3, -1, P.HIDE_LIGHT).box(3, 3, -2, -1, -2, 1, P.HIDE_LIGHT).box(-2, 2, 0, 1, 1, 3, fur(17));
  } },
  { id: 'leg', parent: 'body', at: [0.24, -0.08, 0], sculpt: (s) => {
    blob(s, 0.2, -2, -0.3, 4.2, 5.2, 4.8, fur(21), 2.6);
    tower(s, -7, -3, () => ({ w: 3, d: 3.3, n: 2.8 }), fur(22));
  } },
  { id: 'shin', parent: 'leg*', at: [0, -FRAME.thigh!, 0], sculpt: (s) => {
    tower(s, -6, 2, (y) => ({ w: [2.5, 2.6, 2.9, 3.2, 3.3, 3.4, 3.4, 3.2, 2.6][y + 6], d: [2.6, 2.7, 3, 3.5, 3.7, 3.5, 3.4, 3.2, 2.6][y + 6], n: 2.7 }), fur(23));
    fringe(s, -2, 2, 2, 4, 0, 6, 24);
    tower(s, -5, -3, () => ({ w: 3.4, d: 3.5, n: 3 }), (_x, y) => (y === -4 ? P.JADE : P.JADE_DARK));
  } },
  { id: 'foot', parent: 'shin*', at: [0, -FRAME.shin!, 0], sculpt: (s) => {
    s.round(-3, 2, -2, 0, -4, 3, 1, P.HIDE, 'y').box(-2, 2, 0, 1, -2, 2, fur(25));
    for (const x of [-1, 1, 3]) s.box(x, x, -2, -1, -7, -4, P.HIDE_LIGHT).box(x - 1, x - 1, -2, -1, -6, -4, P.HIDE);
    s.box(-5, -4, -2, -1, -4, -1, P.HIDE_LIGHT).box(-3, 3, -1, -1, -7, -7, (x) => (mod(x, 2) ? P.HIDE_DARK : null));
  } },
]);

// ============================================================================ what he carries

const staff = (s: Sculpt): void => {
  s.box(-1, 0, -1, 0, -14, 16, (_x, _y, z) => (mod(z, 9) === 4 ? P.STAFF_GLOW : mod(z, 9) === 3 || mod(z, 9) === 5 ? P.GOLD : mod(z, 3) === 0 ? P.STAFF_DARK : P.STAFF_JADE));
  for (const [a, b, e] of [[-19, -13, -1], [13, 19, 1]] as const) {
    s.round(-2, 1, -2, 1, a, b, 1, P.GOLD).round(-2, 1, -2, 1, a + 2, b - 2, 0, P.STAFF_GLOW).box(-1, 0, -1, 0, e < 0 ? a - 1 : b + 1, e < 0 ? a - 1 : b + 1, P.STAFF_CORE);
    s.box(-2, 1, -2, 1, a + 3, a + 3, P.GOLD_LIGHT);
  }
  // Grip: crimson cord.
  s.box(-1, 0, -1, 0, -3, 2, (_x, _y, z) => (mod(z, 2) ? P.CRIMSON_DARK : P.WARPAINT));
};

const ROCK_R = 7;
const boulder = (s: Sculpt): void => {
  blob(s, 0, 0, 0, ROCK_R, ROCK_R - 0.6, ROCK_R - 0.2, (x, y, z) => {
    const vein = Math.abs(Math.sin(x * 0.5 + z * 0.33) * 3.2 - y * 0.8 + 0.6);
    if (vein < 0.55) return P.STAFF_GLOW;
    const chunk = hash(Math.floor((x + 20) / 3), Math.floor((y + 20) / 3), Math.floor((z + 20) / 3), 9);
    return y > 3 && chunk > 0.45 ? P.LICHEN : chunk < 0.3 ? P.ROCK_DARK : chunk > 0.75 ? P.ROCK_LIGHT : P.ROCK;
  }, 3);
  // Knocked-off corners.
  s.erase(4, 7, 3, 7, -7, -3).erase(-8, -5, -7, -4, 1, 7).erase(3, 7, -7, -4, 3, 7).erase(-8, -4, 4, 7, 2, 7);
};

const bones: BossBone[] = [
  { id: 'body', at: [0, BODY_Y, 0] },
  { id: 'hips', parent: 'body', at: [0, 0, 0], fade: 0.85, sculpt: hips },
  { id: 'chest', parent: 'body', at: [0, 0.22, 0], sculpt: chest },
  { id: 'mantle', parent: 'chest', at: [0, 0.56, 0], scale: [1.03, 1, 1.03], sculpt: mantle },
  { id: 'beads', parent: 'chest', at: [0, 0.6, -0.42], rest: [0.06, 0, 0], motion: { sway: [0.03, 0, 0.03], freq: 0.5 }, sculpt: beads },
  { id: 'core', parent: 'beads', at: [0, -0.37, -0.14], pulse: true, sculpt: (s) => { s.c(2, -1, 0, -1, 0, P.STAFF_CORE).pair(1, 1, -1, 0, -1, 0, P.STAFF_GLOW).c(2, 1, 1, -1, 0, P.STAFF_GLOW).c(2, -2, -2, -1, 0, P.STAFF_GLOW); } },
  { id: 'head', parent: 'chest', at: [0, 0.6, -0.24], sculpt: head },
  { id: 'jaw', parent: 'head', at: [0, 0, -0.2], sculpt: jaw },
  { id: 'crest', parent: 'head', at: [0, 0.54, -0.02], motion: { sway: [0.05, 0, 0.02], freq: 0.6, phase: 1 }, sculpt: crest },
  ...limbs,
  // Sash ends: two at the knot, a torn loincloth before and behind.
  { id: 'sashA', parent: 'body', at: [-0.5, 0.06, -0.1], rest: [0, 0.5, -0.16], motion: { sway: [0.07, 0, 0.05], freq: 0.45 }, sculpt: strip(4, 7, 1, false) },
  { id: 'sashA2', parent: 'sashA', at: [0, -0.41, 0], scale: [0.97, 1, 0.9], motion: { sway: [0.13, 0, 0.06], freq: 0.45, phase: -0.9 }, sculpt: strip(4, 6, 2, true) },
  { id: 'sashB', parent: 'body', at: [-0.48, 0.08, 0.06], rest: [0.1, 1.1, -0.2], motion: { sway: [0.08, 0, 0.04], freq: 0.5, phase: 2 }, sculpt: strip(3, 8, 3, true) },
  { id: 'clothF', parent: 'body', at: [0, 0, -0.33], rest: [0.08, 0, 0], motion: { sway: [0.04, 0, 0.02], freq: 0.4, phase: 1 }, sculpt: strip(7, 8, 4, true) },
  { id: 'clothB', parent: 'body', at: [0, 0, 0.33], rest: [-0.12, 0, 0], motion: { sway: [0.05, 0, 0.03], freq: 0.4, phase: 2.4 }, sculpt: strip(7, 10, 5, true) },
  { id: 'staff', parent: 'handR', at: [0, -FRAME.grip, 0], pulse: true, looks: ['staff'], sculpt: staff },
  { id: 'boulder', parent: 'handR', at: [0, -FRAME.grip - 0.4, 0], pulse: true, looks: ['boulder'], sculpt: boulder },
];

// ============================================================================ movement

interface ApeStance extends Record<string, readonly number[]> {
  /** Shift of the hips and lean of the trunk. */
  body: readonly number[];
  lean: readonly number[];
  chest: readonly number[];
  head: readonly number[];
  jaw: readonly number[];
  /** x, y, z, pitch, outward turn of each sole. */
  footR: readonly number[];
  footL: readonly number[];
  /** Middle of each fist. */
  handR: readonly number[];
  handL: readonly number[];
  /** Which way the staff's tip points. */
  aim: readonly number[];
  /** Left hand on the staff (or the boulder): how firmly, and how far down the shaft. */
  grab: readonly number[];
  /** How far the staff has slid through his right fist, towards its tip. */
  slide: readonly number[];
  /** 1 = hands and feet move with the chest and hips instead of staying put on the floor. */
  tuck: readonly number[];
  /** Left fist on its knuckles. */
  flat: readonly number[];
  glow: readonly number[];
}

const READY: ApeStance = {
  body: [0, -0.06, 0.04], lean: [-0.3, 0.16, 0], chest: [-0.12, 0.1, 0], head: [0.36, -0.2, 0], jaw: [0.06],
  footR: [0.36, 0, 0.16, 0, 0.45], footL: [-0.36, 0, -0.16, 0, 0.3],
  handR: [0.74, 1.27, -0.36], handL: [-0.56, 0.74, -0.52], aim: [0.03, 1, 0.02], grab: [0, 0.4], slide: [0], tuck: [0], flat: [0], glow: [1],
};

const LEAP: readonly Key<ApeStance>[] = [
  [0, READY],
  // Coil.
  [0.18, { body: [0, -0.3, 0.14], lean: [-0.7, 0, 0], chest: [-0.3, 0, 0], head: [0.85, 0, 0], jaw: [0.1], handR: [0.72, 0.62, 0.3], handL: [-0.66, 0.5, 0.3], aim: [0.15, 0.25, -1], slide: [0.25], glow: [1.2] }],
  [0.24, { handR: [1.3, 1.15, -0.8], handL: [-1.3, 1.05, -0.8] }],
  // Off the floor, stretched out.
  [0.3, { body: [0, 0.66, -0.1], lean: [-0.15, 0, 0], chest: [0.15, 0, 0], head: [0.3, 0, 0], jaw: [0.5], footR: [0.22, 0.42, 0.34, -0.9, 0.1], footL: [-0.24, 0.5, 0.2, -0.8, 0.1], handR: [0.6, 2.5, -1.1], handL: [-0.6, 2.4, -1.15], aim: [0.9, 0.2, -0.5], slide: [0], tuck: [0], glow: [1.5] }],
  // One forward somersault, curled up.
  [0.4, { body: [0, 1.25, -0.15], lean: [-1.4, 0, 0], chest: [-0.5, 0, 0], tuck: [1], aim: [1, 0.1, 0] }],
  [0.53, { body: [0, 1.45, -0.15], lean: [-3.7, 0, 0], chest: [-0.6, 0, 0], head: [-0.3, 0, 0], glow: [1.9] }],
  [0.65, { body: [0, 1.0, -0.15], lean: [-5.7, 0, 0], chest: [-0.2, 0, 0], head: [0.3, 0, 0], jaw: [0.6], handR: [1.05, 1.5, -0.3], handL: [-0.8, 1, -0.6], tuck: [0.5] }],
  // Down on both feet and one fist.
  [0.73, { body: [0, -0.24, 0.04], lean: [-TAU - 0.62, 0, 0], chest: [-0.35, -0.1, 0], head: [0.95, 0.1, 0], jaw: [0.45], footR: [0.5, 0, 0.24, 0, 0.5], footL: [-0.44, 0, -0.2, 0, 0.35], handR: [0.95, 0.95, 0.42], handL: [-0.42, 0.1, -0.66], aim: [0.75, 0.3, 0.6], tuck: [0], flat: [1], glow: [1.7] }],
  [0.8, { body: [0, -0.3, 0.04] }],
  [1, { ...READY, lean: [READY.lean[0] - TAU, READY.lean[1], 0] }],
];

const SLAM: readonly Key<ApeStance>[] = [
  [0, READY],
  [0.16, { body: [0, -0.16, 0.1], lean: [-0.35, 0, 0], chest: [-0.1, -0.35, 0], head: [0.3, 0.25, 0], handR: [0.5, 1.15, -0.2], handL: [-0.1, 1.05, -0.6], aim: [0.5, 0.7, -0.4], grab: [1, -0.26], slide: [0.5], footR: [0.42, 0, 0.3, 0, 0.5], footL: [-0.4, 0, -0.22, 0, 0.3] }],
  // Rears up to his full height and holds it, staff behind his head.
  [0.4, { body: [0, 0.03, 0.06], lean: [0.1, 0, 0], chest: [0.1, 0, 0], head: [0.12, 0, 0], jaw: [0.62], handR: [0.06, 2.46, -0.2], handL: [-0.14, 2.46, -0.1], aim: [-0.16, 0.5, 0.86], grab: [1, -0.24], slide: [0.98], glow: [1.9] }],
  [0.6, { body: [0, 0.04, 0.1], lean: [0.14, 0, 0], chest: [0.12, 0, 0], jaw: [0.7], handR: [0.06, 2.44, -0.14], aim: [-0.12, 0.2, 0.97], glow: [2.1] }],
  [0.657, { handR: [0.1, 1.86, -0.58], handL: [-0.2, 1.8, -0.75], aim: [-0.15, 0.8, -0.5], grab: [1, -0.2] }],
  // Down.
  [0.7, { body: [0, -0.17, -0.06], lean: [-0.75, 0, 0], chest: [-0.45, 0, 0], head: [0.9, 0, 0], jaw: [0.4], handR: [0.12, 0.66, -0.86], handL: [-0.12, 0.7, -0.5], aim: [0, -0.24, -0.97], glow: [2.2] }],
  [0.76, { body: [0, -0.21, -0.04], handR: [0.12, 0.56, -0.84], aim: [0, -0.2, -0.98], glow: [1.6] }],
  [0.86, {}],
  [1, READY],
];

const FLURRY: readonly Key<ApeStance>[] = [
  [0, READY],
  [0.1, { body: [0, -0.14, 0.02], lean: [-0.35, -0.5, 0], chest: [-0.1, -0.5, 0], head: [0.3, 0.9, 0], handR: [0.62, 1.15, 0.2], handL: [-0.06, 1.12, -1.12], aim: [0.1, 0.15, -1], grab: [0, 0.4], footR: [0.42, 0, 0.3, 0, 0.5], footL: [-0.34, 0, -0.3, 0, 0.2] }],
  // Thrust.
  [0.2, { body: [0, -0.1, -0.16], lean: [-0.45, 0.4, 0], chest: [-0.15, 0.45, 0], head: [0.5, -0.7, 0], jaw: [0.4], handR: [0.1, 1.36, -1.22], handL: [-0.72, 0.95, 0.1], aim: [-0.05, 0.05, -1], glow: [1.8] }],
  [0.27, { handR: [0.62, 0.68, -0.8], handL: [-0.75, 0.82, -0.75] }],
  // Left claw.
  [0.34, { body: [0, -0.16, -0.14], lean: [-0.45, -0.4, 0], chest: [-0.15, -0.5, 0.05], head: [0.5, 0.8, 0], jaw: [0.2], handR: [0.85, 1.2, 0.1], handL: [0.05, 1.4, -1.24], aim: [0.85, 0.4, 0.35], glow: [1.2] }],
  [0.42, { handL: [-0.4, 0.66, -0.98], handR: [0.62, 1.25, -0.75], aim: [0.5, 0.2, -0.85] }],
  // Backhand with the staff across the front.
  [0.48, { lean: [-0.35, 0.3, 0], chest: [-0.1, 0.55, 0], head: [0.4, -0.7, 0], jaw: [0.35], handR: [0.15, 1.3, -1.1], handL: [-0.75, 1.1, -0.1], aim: [-0.75, 0.1, -0.68], glow: [1.9] }],
  [0.54, { handR: [0.5, 1.6, -0.85], aim: [-0.1, 0.9, -0.42] }],
  [0.6, { body: [0, -0.12, -0.1], lean: [-0.3, -0.35, 0], chest: [0, -0.5, 0], head: [0.25, 0.75, 0], handR: [0.8, 1.75, -0.15], handL: [-0.3, 1.2, -0.75], aim: [0.55, 0.75, 0.35], glow: [1.4] }],
  // Overhead to finish.
  [0.67, { handL: [-0.72, 0.7, -0.6], handR: [0.45, 1.6, -0.85], aim: [0.2, 0.7, -0.7] }],
  [0.72, { body: [0, -0.145, -0.2], lean: [-0.62, 0.2, 0], chest: [-0.35, 0.3, 0], head: [0.8, -0.35, 0], jaw: [0.6], handR: [0.2, 0.97, -1.03], handL: [-0.72, 0.85, 0], aim: [0, -0.24, -0.97], glow: [2.2] }],
  [0.8, {}],
  [1, READY],
];

const STAGGER: readonly Key<ApeStance>[] = [
  [0, READY],
  [0.12, { body: [0, -0.05, 0.3], lean: [0.45, -0.3, 0.1], chest: [0.35, -0.25, 0], head: [0.5, 0.3, 0.2], jaw: [0.75], handR: [1.1, 1.75, 0.2], handL: [-1.05, 1.7, -0.1], aim: [0.85, 0.5, 0.1], footL: [-0.34, 0.12, -0.3, 0.5, 0.3], glow: [0.5] }],
  [0.3, { body: [0, -0.13, 0.34], lean: [-0.3, 0.25, -0.12], chest: [-0.35, 0.2, -0.1], head: [-0.25, 0.1, -0.2], jaw: [0.35], handR: [0.78, 0.9, -0.2], handL: [-0.2, 1.35, -0.62], aim: [0.25, 0.95, -0.1], slide: [0.42], footR: [0.4, 0, 0.5, 0, 0.5], footL: [-0.38, 0, 0.1, 0, 0.4], glow: [0.35] }],
  // Hangs on his staff, a hand to his chest, shaking it off.
  [0.55, { body: [0, -0.15, 0.3], lean: [-0.45, 0.1, 0.06], head: [-0.2, -0.35, 0.15], jaw: [0.5] }],
  [0.72, { head: [0, 0.3, -0.15], jaw: [0.25], glow: [0.6] }],
  [1, READY],
];

const TUCKED = { handR: [0.62, 0.1, -0.5], handL: [-0.55, 0.05, -0.5], footR: [0.24, -0.42, -0.42], footL: [-0.24, -0.38, -0.36] };

/** The staff on end, tip up. Every other way of holding it is the shortest turn from here. */
const UPRIGHT = qAim([0, 1, 0], [0, 0, -1]);

/** Run: hands strike together, the hind feet swing through between them. */
const CYCLE = 2.3;
function sprint(p: PoseBuffer, distance: number, look: string): void {
  const u = loop(distance, CYCLE), wave = (shift: number): number => Math.sin(TAU * (u + shift));
  p.shift('body', 0, -0.085 + 0.04 * wave(0.02) + 0.055 * Math.cos(2 * TAU * (u - 0.36)), 0.34);
  p.turn('body', -1.02 + 0.16 * wave(0.62));
  p.turn('chest', -0.12 - 0.16 * wave(0.62));
  p.turn('head', 1.02 - 0.06 * wave(0.5), 0.04 * wave(0.25));
  p.turn('jaw', -0.16 - 0.12 * wave(0.4));
  p.turn('clothB', -0.7 + 0.15 * wave(0.3)); p.turn('sashA', -0.9 + 0.2 * wave(0.1)); p.turn('sashA2', -0.3 + 0.25 * wave(0.85)); p.turn('sashB', -0.8 + 0.2 * wave(0.2)); p.turn('crest', -0.2);
  p.turn('clothF', 0.25);
  for (const side of ['R', 'L'] as const) {
    const s = side === 'R' ? 1 : -1, lag = side === 'R' ? 0.05 : 0;
    const f = stride(distance, CYCLE, 0.52 - lag, 0.225, 0.34);
    footTo(p, FRAME, side, [0.3 * s, f.y, 0.24 + f.z, f.down ? 0 : -0.9 * Math.sin(Math.PI * f.swing) ** 4, 0.15]);
    if (side === 'R' && look === 'boulder') continue;
    const h = stride(distance, CYCLE, lag, 0.225, 0.36), held = side === 'R' && look === 'staff', plant = 1 - ease(h.y / 0.18);
    handTo(p, FRAME, side, [0.4 * s, (held ? 0.17 : 3 * CELL - FRAME.grip) + h.y, -0.46 + h.z], [0.6, 0.2, 0.9], plant);
  }
  // The staff rides level in his fist, lifted a little so it clears the grass.
  p.orient('staff', qAim([0.16, 0.07 + 0.05 * wave(0.1), -1], [0, 1, 0]));
  p.glow = 1.15 + 0.15 * wave(0);
}

/** A boulder on the palm, over the shoulder. */
function shoulderRock(p: PoseBuffer): void {
  handTo(p, FRAME, 'R', p.point('chest', [0.78, 1.02, -0.02]), [0.9, -1, -0.3]);
}

function animate(p: PoseBuffer, { t, state, look, distance }: PoseMoment): void {
  if (state === 'knuckle_sprint') {
    sprint(p, distance, look);
    if (look === 'boulder') shoulderRock(p);
    return;
  }
  const period = STATES[state].period, u = period ? loop(t, period) : 0, breath = Math.sin(t * 2.3);
  const st = timeline(u, state === 'acrobatic_leap' ? LEAP : state === 'slam_windup' ? SLAM : state === 'flurry_strike' ? FLURRY : state === 'stagger' ? STAGGER : IDLE);
  const calm = state === 'idle' ? 1 : 0, [tuck] = st.tuck;
  if (calm) {
    // Never still: rocks from foot to foot, glances about, rolls his free fist.
    const sway = Math.sin(t * 1.15);
    st.body[0] += 0.05 * sway; st.body[1] += 0.022 * breath - 0.02 * sway * sway;
    st.lean[2] -= 0.05 * sway; st.chest[0] += 0.03 * breath; st.chest[2] += 0.06 * sway;
    st.head[0] += 0.04 * Math.sin(t * 1.9 + 1); st.head[1] += 0.34 * Math.sin(t * 0.7) * ease(0.5 + Math.sin(t * 0.31)); st.head[2] += 0.07 * Math.sin(t * 0.9 + 2);
    st.handL = add(st.handL, [0.05 * Math.sin(t * 2.6), 0.05 * Math.cos(t * 2.6), 0.03 * sway]);
    st.jaw[0] += 0.05 * (breath + 1);
    st.glow[0] += 0.12 * breath;
  }
  if (state === 'slam_windup') { const k = bump(u, 0.36, 0.68) * 0.014; st.handR[0] += k * Math.sin(t * 61); st.body[0] += k * Math.sin(t * 53); }
  p.shift('body', st.body[0], st.body[1], st.body[2]);
  p.turn('body', st.lean[0], st.lean[1], st.lean[2]);
  p.turn('chest', st.chest[0], st.chest[1], st.chest[2]);
  p.turn('head', st.head[0], st.head[1], st.head[2]);
  p.turn('jaw', -st.jaw[0]);
  p.glow = st.glow[0];
  for (const side of ['R', 'L'] as const) {
    const foot = side === 'R' ? st.footR : st.footL;
    if (tuck > 0) { const curled = p.point('body', TUCKED[side === 'R' ? 'footR' : 'footL']); foot.splice(0, 3, ...mix3([foot[0], foot[1] + FRAME.ankle!, foot[2]], curled, tuck)); foot[1] -= FRAME.ankle!; }
    footTo(p, FRAME, side, foot, tuck);
    if (tuck > 0) {
      const q = p.point(`shin${side}`), ankle = p.point(`foot${side}`), shin = [ankle[0] - q[0], ankle[1] - q[1], ankle[2] - q[2]];
      p.orient(`foot${side}`, qAim(p.dir('body', [0, -0.3, -1]), shin.map((v) => -v)), tuck);
    }
  }
  const handR = tuck > 0 ? mix3(st.handR, p.point('chest', TUCKED.handR), tuck) : st.handR;
  if (look === 'boulder') {
    const both = clamp01(st.grab[0]);
    shoulderRock(p);
    if (both > 0) handTo(p, FRAME, 'R', mix3(p.point('chest', [0.78, 1.02, -0.02]), add(handR, [0.24, u > 0.62 ? 0.25 * ease((u - 0.62) / 0.08) : 0, 0]), both), mix3([0.9, -1, -0.3], FRAME.elbow, both));
  } else handTo(p, FRAME, 'R', handR);
  p.orient('staff', qMul(qBetween([0, 1, 0], unit(st.aim)), UPRIGHT));
  p.place('staff', p.point('staff', [0, 0, -st.slide[0]]));
  let handL: readonly number[] = tuck > 0 ? mix3(st.handL, p.point('chest', TUCKED.handL), tuck) : st.handL;
  if (st.grab[0] > 0) handL = mix3(handL, look === 'boulder' ? add(p.point('boulder'), [-0.36, -0.2, 0.05]) : p.point('staff', [0, 0, st.slide[0] + st.grab[1]]), look === 'bare' ? 0 : st.grab[0]);
  handTo(p, FRAME, 'L', handL, undefined, st.flat[0]);
  // Cloth drags behind the hips.
  const spin = state === 'acrobatic_leap' ? bump(u, 0.18, 0.8) : 0, jolt = state === 'stagger' ? bump(u, 0.02, 0.4) : state === 'slam_windup' ? -bump(u, 0.6, 0.85) : state === 'flurry_strike' ? 0.35 * Math.sin(u * TAU * 3) * bump(u, 0, 0.95) : 0;
  const plumb = spin * 0.2 + jolt;
  p.turn('sashA', -0.5 * spin + 0.5 * jolt, 0, 0.1 * plumb); p.turn('sashA2', -0.4 * spin + 0.5 * jolt); p.turn('sashB', -0.5 * spin + 0.5 * jolt);
  p.turn('clothF', -0.7 * Math.sin(st.lean[0]) * (1 - clamp01(spin * 3)) + 0.25); p.turn('clothB', -0.3 * spin - 0.2);
  p.turn('crest', -0.3 * spin + 0.25 * jolt);
  // Squatting, he spreads his skirts rather than treading on them.
  const sink = clamp01((-st.body[1] - 0.08) / 0.24);
  p.turn('clothF', 0.8 * sink); p.turn('clothB', -0.5 * sink); p.turn('sashA', -0.35 * sink); p.turn('sashA2', -0.9 * sink); p.turn('sashB', -0.5 * sink);
}
const IDLE: readonly Key<ApeStance>[] = [[0, READY], [1, READY]];

const STATES: Readonly<Record<string, { period: number; strikes?: readonly number[]; airborne?: boolean }>> = {
  idle: { period: 0 },
  knuckle_sprint: { period: 0 },
  acrobatic_leap: { period: 1.5, strikes: [1.095], airborne: true },
  slam_windup: { period: 1.9, strikes: [1.33] },
  flurry_strike: { period: 1.5, strikes: [0.3, 0.51, 0.72, 1.08] },
  stagger: { period: 1.5 },
};

export const MOUNTAIN_WHITE_APE = defineBoss({
  id: 'mountain_white_ape',
  name: 'Mountain White Ape',
  bones,
  sockets: [
    { id: 'core', bone: 'core', at: [0, 0, -0.06] },
    { id: 'head', bone: 'head', at: [0, 0.3, 0] },
    { id: 'mouth', bone: 'head', at: [0, 0, -0.55] },
    { id: 'handR', bone: 'handR', at: [0, -FRAME.grip, 0] },
    { id: 'handL', bone: 'handL', at: [0, -FRAME.grip, 0] },
    { id: 'grip', bone: 'handR', at: [0, -FRAME.grip, 0] },
    { id: 'staffTip', bone: 'staff', at: [0, 0, -20 * CELL] },
    { id: 'staffButt', bone: 'staff', at: [0, 0, 21 * CELL] },
    { id: 'boulder', bone: 'boulder', at: [0, 0, 0] },
    { id: 'footR', bone: 'footR', at: [0, -2 * CELL, 0] },
    { id: 'footL', bone: 'footL', at: [0, -2 * CELL, 0] },
  ],
  lights: [{ socket: 'core', color: 0x3dffb4, intensity: 1.6, distance: 4 }],
  budget: 18000,
  speed: 7,
  looks: ['staff', 'boulder', 'bare'],
  states: STATES,
  hitBoxes: [
    { id: 'head', bone: 'head' }, { id: 'chest', bone: 'chest' }, { id: 'hips', bone: 'hips' },
    ...['R', 'L'].flatMap((k) => ['arm', 'fore', 'hand', 'leg', 'shin', 'foot'].map((b) => ({ id: b + k, bone: b + k }))),
  ],
  weakPoints: [{ socket: 'core', radius: 0.24 }, { socket: 'head', radius: 0.42, states: ['stagger'] }],
  animate,
});
