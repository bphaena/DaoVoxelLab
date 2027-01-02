/** Jade-Ink Scroll Wraith, floor 3: the last archivist, nothing left of him but his hat, his sleeves and what he wrote, turning round a lantern. */
import { type BoneDef, type Sculpt, type Tone, CELL } from '../entities/schema';
import { along, defineMob, type Figure, type Frame, type Key } from './creature';
import { TAU, compose, heading, inverse, lerp, ramp, rotX, rotY, toEuler, twoBone, wave, type Heading, type V3 } from './math';
import {
  CINNABAR, INK_ROBE, INK_ROBE_DARK, INK_ROBE_LIGHT, JADE_BRIGHT, JADE_INK, LANTERN_PAPER, PAPER, PAPER_EDGE, PAPER_SHADE, GILT, GILT_DARK,
} from './tones';

const SIDES = [['L', -1], ['R', 1]] as const;
const c = (x: number, y: number, z: number): V3 => [x * CELL, y * CELL, z * CELL];
const ARM = { at: [6, 8.4] as const, upper: 6, fore: 6.5 };
/** Strips of the robe round the waist, and their three lengths. */
const STRIPS = 7, LENGTHS = [7, 6, 6] as const, RING = 4.6;
/** Loose slips that circle it. */
const SLIPS = 6, ORBIT = 12;
const WHIP = 7, WHIP_STEP = 6;

// ============================================================================ paper and ink

/** Columns of running hand, four cells wide. Every row is one cell. */
const GLYPHS: readonly (readonly string[])[] = [
  ['.ii.', '#...', '.#i.', '...i', 'i#..'],
  ['i...', '.i#.', '..#.', 'ii..', '.#..'],
  ['..i.', '.##.', '.i..', 'i.#.', '#...'],
  ['#..i', '.i..', '.#i.', '...#', '.ii.'],
];
/** Most strokes are plain ink; the ones it needs burn jade. */
const WRITTEN: Readonly<Record<string, Tone>> = { '#': JADE_INK, i: INK_ROBE_LIGHT };
const paper = (half: number) => (x: number): Tone => (x === -half || x === half - 1 ? PAPER_EDGE : PAPER);

const strip = (i: number, part: number) => (s: Sculpt): void => {
  const h = LENGTHS[part], tip = part === 2;
  s.c(4, -h, 0, 0, 0, (x, y) => (tip && y < -h + 2 ? PAPER_SHADE : paper(2)(x)));
  s.decal('+z', 0, -h + (tip ? 2 : 1), GLYPHS[(i + part) % 4].slice(0, tip ? 4 : 5), WRITTEN);
  // The last length ends in a tear.
  if (tip) { const a = i % 2 ? -2 : 0; s.erase(a, a + 1, -h, -h + (i % 3), 0, 0); }
};
/** The dark inside the robe, running out like a brush stroke. */
function shade(s: Sculpt): void {
  for (let y = 1; y >= -15; y--) { const h = y > -3 ? 4 : y > -7 ? 3 : y > -12 ? 2 : 1; s.round(-h, h - 1, y, y, -h, h - 1, h > 2 ? 1 : 0, y > -3 ? INK_ROBE : INK_ROBE_DARK, 'y'); }
}
function chest(s: Sculpt): void {
  // An open cage of a body: yoke above, sash below, the back closed, and the lantern hanging in between.
  s.rc(12, 8, 10, -4, 3, 1, INK_ROBE, 'y').rc(14, 7, 9, -3, 2, 1, INK_ROBE, 'y').rc(8, 11, 11, -3, 2, 1, INK_ROBE_LIGHT, 'y');
  s.c(10, 0, 7, 2, 3, INK_ROBE).pair(4, 5, 0, 6, 0, 1, INK_ROBE).rc(10, -1, 0, -4, 3, 1, INK_ROBE_LIGHT, 'y').rc(10, 1, 1, -4, 3, 1, CINNABAR, 'y');
  s.erase(-3, 2, 1, 1, -3, 1);
  // Crossed collar in white paper.
  s.pair(1, 2, 9, 10, -5, -5, PAPER).pair(2, 3, 7, 8, -5, -5, PAPER).pair(3, 4, 2, 6, -4, -4, PAPER).pair(4, 4, 2, 6, -3, -1, INK_ROBE_LIGHT);
  // The archive's round seal on the back.
  s.disc('z', 4, 4, 6, PAPER, 0, 0, 5.5).disc('z', 4, 4, 2.9, JADE_INK, 0, 0, 5.5);
}
/** Lantern heart: gilt caps and ribs over lit paper. */
function lantern(s: Sculpt): void {
  s.rc(6, 0, 4, -3, 2, 1, LANTERN_PAPER, 'y').c(2, 1, 3, -3, 2, JADE_BRIGHT).pair(2, 2, 0, 4, -2, -2, GILT_DARK).pair(2, 2, 0, 4, 1, 1, GILT_DARK).rc(6, 5, 5, -3, 2, 1, GILT, 'y').rc(6, -1, -1, -3, 2, 1, GILT, 'y');
  s.c(2, 6, 7, -1, 0, GILT_DARK).c(2, -3, -2, -1, 0, CINNABAR);
}
function head(s: Sculpt): void {
  s.rc(4, -1, 1, -2, 1, 0, INK_ROBE_DARK, 'y').rc(6, 1, 6, -3, 2, 1, INK_ROBE_DARK, 'y').rc(8, 0, 4, -2, 3, 1, INK_ROBE, 'y');
  // Official's cap: two steps of black gauze, and its long wings.
  s.rc(8, 5, 7, -4, 3, 1, INK_ROBE, 'y').rc(8, 5, 5, -4, 3, 1, INK_ROBE_LIGHT, 'y').rc(6, 8, 10, -1, 3, 1, INK_ROBE, 'y').c(2, 6, 7, -5, -5, JADE_INK);
}
const wing = (side: number) => (s: Sculpt): void => {
  const X = (a: number, b: number): [number, number] => (side > 0 ? [a, b] : [-1 - b, -1 - a]);
  const [a, b] = X(0, 11), [d, e] = X(7, 11);
  s.box(a, b, 0, 0, 0, 0, INK_ROBE).box(d, e, -1, 1, 0, 0, INK_ROBE).box(...X(11, 11), -1, 1, 0, 0, INK_ROBE_LIGHT);
};
/** The talisman that hangs where a face should be. */
function mask(s: Sculpt): void {
  s.c(4, -8, 0, 0, 0, (x, y) => (y === 0 ? CINNABAR : PAPER));
  s.decal('-z', 0, -7, ['#..#', '.##.', '####', '.#..', '.##.', '...#'], { '#': JADE_INK });
}
/** Sleeves: narrow at the shoulder, wide and hanging at the wrist. */
function arm(s: Sculpt): void { s.rc(5, -6, 1, -2, 2, 1, INK_ROBE, 'y').c(5, -3, -3, -2, 2, INK_ROBE_LIGHT); }
function fore(s: Sculpt, side: number): void {
  s.rc(5, -3, 1, -2, 2, 1, INK_ROBE, 'y').c(5, -5, -4, -2, 4, INK_ROBE).c(5, -5, -5, -2, 7, PAPER).c(5, -4, -2, 3, 5, INK_ROBE).c(5, -4, -4, 6, 7, INK_ROBE);
  // Ink talons.
  s.c(3, -7, -6, -1, 1, INK_ROBE_DARK);
  for (const [x, z] of [[-1, -1], [1, -1], [0, 1]]) s.box(x, x, -9, -8, z, z, INK_ROBE_DARK).box(x, x, -10, -10, z, z, JADE_INK);
  s.box(side * 2, side * 2, -7, -7, 0, 0, INK_ROBE_DARK);
}
/** A rolled scroll on a gilt rod; the whip is what it unrolls into. */
function roll(s: Sculpt): void { s.disc('x', -3, 2, 4, PAPER).disc('x', -3, -3, 4, PAPER_EDGE).disc('x', 2, 2, 4, PAPER_EDGE).box(-5, -4, -1, 0, -1, 0, GILT).box(3, 4, -1, 0, -1, 0, GILT); }
const whip = (i: number) => (s: Sculpt): void => {
  const end = i === WHIP - 1;
  s.c(4, 0, 0, -WHIP_STEP, 0, paper(2));
  const g = GLYPHS[i % 4];
  s.decal('+y', 0, 1, g.slice(0, 4), WRITTEN);
  if (end) s.c(6, 0, 0, -WHIP_STEP - 1, -WHIP_STEP - 1, GILT).c(2, 0, 0, -WHIP_STEP - 3, -WHIP_STEP - 2, JADE_BRIGHT);
};
const slip = (i: number) => (s: Sculpt): void => {
  s.c(4, -4, 4, 0, 0, (_x, y) => (y === 4 ? CINNABAR : PAPER));
  s.decal('-z', 0, -3, [...GLYPHS[i % 4], ...GLYPHS[(i + 1) % 4].slice(0, 1)], WRITTEN);
};
/** The rune it writes on the air: a broken ring round the fire trigram, two whole lines and a parted one between. */
function sigil(s: Sculpt): void {
  s.disc('z', 0, 0, 17, (x, y) => (Math.abs(x + 0.5) < 1.6 || Math.abs(y + 0.5) < 1.6 ? null : JADE_INK), 15);
  s.c(8, 2, 3, 0, 0, JADE_BRIGHT).pair(1, 3, -1, 0, 0, 0, JADE_BRIGHT).c(8, -4, -3, 0, 0, JADE_BRIGHT);
}
/** What is left in the air while it is away: flecks of ink and torn paper. */
const motes = (seed: number) => (s: Sculpt): void => {
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4 + seed, r = 2 + ((i * 7 + seed * 3) % 6), x = Math.round(Math.cos(a) * r), z = Math.round(Math.sin(a) * r), y = -9 + i * 2;
    if (i % 3) s.box(x, x + 1, y, y, z, z, i % 2 ? JADE_INK : INK_ROBE_LIGHT); else s.box(x, x + 1, y, y + 1, z, z, PAPER);
  }
};

// ============================================================================ skeleton

const sway = (a: number, phase: number): BoneDef['motion'] => ({ sway: [a, 0, a * 0.5], freq: 0.45, phase });
const bones: BoneDef[] = [
  { id: 'lift', at: [0, 0, 0] },
  { id: 'chest', parent: 'lift', at: [0, 0, 0], sculpt: chest },
  { id: 'lantern', parent: 'lift', at: c(0, 1.6, -0.9), sculpt: lantern },
  { id: 'head', parent: 'chest', at: c(0, 11.5, -0.5), sculpt: head },
  ...SIDES.map(([id, side]): BoneDef => ({ id: `wing${id}`, parent: 'head', at: c(side * 3.4, 7, 2.4), motion: { sway: [0, 0, 0.05], freq: 0.9, phase: side }, sculpt: wing(side) })),
  { id: 'mask', parent: 'head', at: c(0, 5.2, -4.6), motion: sway(0.05, 0.4), sculpt: mask },
  ...SIDES.flatMap(([id, side]): BoneDef[] => [
    { id: `arm${id}`, parent: 'chest', at: c(side * ARM.at[0], ARM.at[1], 0), odd: 'xz', sculpt: arm },
    { id: `fore${id}`, parent: `arm${id}`, at: c(0, -ARM.upper, 0), odd: 'xz', sculpt: (s) => fore(s, side), scale: [1.03, 1, 1.03] },
  ]),
  { id: 'roll', parent: 'foreR', at: c(0, -8, -1), sculpt: roll },
  ...Array.from({ length: WHIP }, (_, i): BoneDef => ({ id: `whip${i}`, parent: i ? `whip${i - 1}` : 'foreR', at: i ? c(0, 0, -WHIP_STEP) : c(0, -8, 0), sculpt: whip(i), scale: [1 - 0.01 * i, 1, 1] })),
  { id: 'shade', parent: 'lift', at: [0, 0, 0], sculpt: shade, motion: sway(0.04, 1) },
  { id: 'ring', parent: 'lift', at: c(0, 0.2, 0) },
  ...Array.from({ length: STRIPS }, (_, i) => [0, 1, 2].map((p): BoneDef => {
    const a = (i / STRIPS) * TAU;
    return { id: `strip${i}${p}`, parent: p ? `strip${i}${p - 1}` : 'ring', at: p ? c(0, -LENGTHS[p - 1], 0) : c(Math.sin(a) * RING, 0, Math.cos(a) * RING), sculpt: strip(i, p), motion: sway(0.05 + 0.04 * p, i * 1.7 - p), scale: [1 - 0.01 * p, 1, 1 - 0.1 * p] };
  })).flat(),
  ...Array.from({ length: SLIPS }, (_, i): BoneDef => ({ id: `slip${i}`, parent: 'lift', at: [0, 0, 0], sculpt: slip(i) })),
  { id: 'sigil', parent: 'lift', at: [0, 0, 0], sculpt: sigil },
  { id: 'motesA', parent: 'lift', at: c(0, 2, 0), sculpt: motes(1) },
  { id: 'motesB', parent: 'lift', at: c(0, 4, 0), sculpt: motes(4) },
];

// ============================================================================ stance

type WraithStance = {
  /** Waist above the ground. */
  body: readonly [x: number, y: number, z: number];
  /** Against the ground. */
  turn: Heading;
  chest: Heading;
  head: Heading;
  /** Fists, in the chest's own space. */
  handL: V3;
  handR: V3;
  elbows: number;
  /** Lantern out of its cage, in cells forward, and how far it swings. */
  heart: readonly [out: number, swing: number];
  /** Strips: lean outwards at the waist, and more at each joint. Extra turn of the ring. */
  flare: number;
  curl: number;
  twist: number;
  /** Slips: 0 circling the body, 1 set round the rune before it; their distance, and their fall. */
  array: number;
  orbit: number;
  fall: number;
  /** Where the unrolled scroll points, and how much it bends up at every joint. */
  whip: Heading;
  bend: number;
};

function solve(s: WraithStance, t: number): Figure {
  const out: Figure = new Map(), body = heading(s.turn), chestL = heading(s.chest), C = compose(body, chestL);
  out.set('lift', { rot: toEuler(body), move: [...s.body] });
  out.set('chest', { rot: toEuler(chestL) });
  out.set('head', { rot: toEuler(compose(inverse(C), heading(s.head))) });
  // The talisman hangs plumb as the head tips.
  out.set('mask', { rot: [Math.max(0.04, -s.head[0] * 0.8), 0, 0] });
  out.set('lantern', { rot: [s.heart[1], 0, 0.4 * s.heart[1]], move: [0, 0, -s.heart[0]] });
  let foreR = C;
  for (const [id, side] of SIDES) {
    const a = twoBone([side * ARM.at[0], ARM.at[1], 0], s[`hand${id}`], ARM.upper, ARM.fore, [side * s.elbows, -0.7, 0.6], 1);
    out.set(`arm${id}`, { rot: toEuler(a.upper) });
    out.set(`fore${id}`, { rot: toEuler(compose(inverse(a.upper), a.lower)) });
    if (side > 0) foreR = a.lower;
  }
  out.set('whip0', { rot: toEuler(compose(inverse(foreR), inverse(C), heading(s.whip))) });
  for (let i = 1; i < WHIP; i++) out.set(`whip${i}`, { rot: [s.bend + 0.05 * wave(t, 2.2, -i), 0.03 * wave(t, 1.3, -i), 0] });

  out.set('ring', { rot: [0, ((t * 0.55) % TAU) + s.twist, 0] });
  for (let i = 0; i < STRIPS; i++) {
    const a = (i / STRIPS) * TAU, ripple = 0.05 * wave(t, 0.5, i * 2);
    out.set(`strip${i}0`, { rot: toEuler(compose(rotY(a), rotX(-s.flare - ripple))) });
    out.set(`strip${i}1`, { rot: [-s.curl, 0, 0] });
    out.set(`strip${i}2`, { rot: [-s.curl * 1.3, 0, 0] });
  }
  const un = inverse(body);
  for (let i = 0; i < SLIPS; i++) {
    const a = (i / SLIPS) * TAU - ((t * 0.9) % TAU), b = (i / SLIPS) * TAU + ((t * 0.7) % TAU), k = s.array;
    const height = 5 + 5 * Math.sin(i * 2.1) + 1.2 * wave(t, 0.4, i * 1.9);
    const move: V3 = [lerp(Math.sin(a) * s.orbit, Math.sin(b) * 9.5, k), lerp(height, 5 + Math.cos(b) * 9.5, k) - s.fall * (8 + 4 * Math.sin(i * 3.3) + height * 0.6), lerp(Math.cos(a) * s.orbit, -17, k)];
    // Written side outwards: away from the body, or towards whoever the rune is meant for.
    const nx = lerp(Math.sin(a), 0, k), nz = lerp(Math.cos(a), -1, k);
    out.set(`slip${i}`, { rot: toEuler(compose(un, heading([s.fall * 1.3, Math.atan2(-nx, -nz), 0.12 * wave(t, 0.5, i) * (1 - k)]))), move });
  }
  out.set('sigil', { rot: toEuler(compose(un, heading([0, 0, 0.18 * wave(t, 0.3)]))), move: [0, 5, -17] });
  out.set('motesA', { rot: [0, (t * 2.1) % TAU, 0], move: [0, wave(t, 0.7), 0] });
  out.set('motesB', { rot: [0, -((t * 1.6) % TAU), 0], move: [0, wave(t, 0.6, 2), 0] });
  return out;
}

// ============================================================================ motion

const DRIFT: WraithStance = {
  body: [0, 21.5, 0], turn: [-0.05, 0, 0], chest: [-0.04, 0, 0], head: [-0.12, 0, 0], handL: [-8.6, 0.6, -4.6], handR: [8.2, 1.6, -5.4], elbows: 0.8, heart: [0, 0], flare: 0.16, curl: 0.03, twist: 0,
  array: 0, orbit: ORBIT, fall: 0, whip: [-1.2, 0, 0], bend: 0,
};
const drift = (t: number): WraithStance => {
  const b = wave(t, 0.28), d = wave(t, 0.28, -1);
  return {
    ...DRIFT, body: [0.5 * wave(t, 0.14), 21.5 + 0.9 * b, 0], turn: [-0.05 + 0.02 * d, 0.06 * wave(t, 0.11), 0.03 * wave(t, 0.14)], head: [-0.12 + 0.04 * d, 0.12 * wave(t, 0.09), 0.05 * d],
    handL: [-8.6, 0.6 + 0.8 * d, -4.6], handR: [8.2, 1.6 - 0.7 * d, -5.4], heart: [0, 0.08 * b], flare: 0.16 - 0.04 * b, curl: 0.03 + 0.05 * d,
  };
};
const run = (keys: readonly Key<WraithStance>[], k: number): WraithStance => along(keys, k);

/** The scroll flies open behind its head, hangs there, and cracks down the length of the aisle. */
function scrollWhip(t: number, k: number): WraithStance {
  const coil: WraithStance = {
    ...DRIFT, body: [0, 22, 3], turn: [0.16, -0.3, 0], chest: [0.16, -0.35, 0], head: [-0.06, 0, 0], handL: [-9.6, 6, -7], handR: [8, 17.6, 2.4], elbows: 1, flare: 0.1, curl: -0.04, orbit: 13, whip: [1.75, 0, 0.35], bend: 0.3,
  };
  const over: WraithStance = { ...coil, body: [0, 20.6, -2], turn: [-0.1, 0.1, 0], chest: [-0.15, 0.1, 0], handR: [6, 15, -8], whip: [0.75, 0, 0.35], bend: 0.16 };
  const hit: WraithStance = {
    ...DRIFT, body: [0, 19.6, -4.4], turn: [-0.34, 0.18, 0], chest: [-0.3, 0.25, 0], head: [-0.08, 0, 0], handL: [-11, 5, 3], handR: [3.4, 7.2, -11.4], elbows: 1, heart: [0.6, 0.3], flare: 0.05, curl: 0.14, orbit: 13, whip: [0.02, 0.02, 0.35], bend: -0.015,
  };
  return run([[0, drift(t)], [0.3, coil, 'brake'], [0.44, { ...coil, bend: 0.36 }], [0.48, over, 'even'], [0.53, hit, 'brake'], [0.72, { ...hit, body: [0, 19.9, -3.8], bend: -0.05 }], [0.84, { ...hit, body: [0, 20.6, -2], handR: [7, 4, -7], whip: [-0.5, 0, 0.35], bend: 0.2 }], [1, drift(t)]], k);
}
/** Arms wide, every slip called in to stand round one rune; then both palms push it out. */
function runeCast(t: number, k: number): WraithStance {
  const call: WraithStance = {
    ...DRIFT, body: [0, 23.5, 2.4], turn: [0.1, 0, 0], chest: [0.14, 0, 0], head: [-0.1, 0, 0], handL: [-13.6, 13.4, -2.6], handR: [13.6, 13.4, -2.6], elbows: 1.2, heart: [1.5, 0], flare: 0.3, curl: 0.1, array: 1,
  };
  const push: WraithStance = { ...call, body: [0, 21.6, -2.6], turn: [-0.2, 0, 0], chest: [-0.22, 0, 0], head: [-0.04, 0, 0], handL: [-3.6, 7.4, -12], handR: [3.6, 7.4, -12], elbows: 1.3, heart: [2.2, 0.15], flare: 0.02, curl: 0.16 };
  return run([[0, drift(t)], [0.34, call, 'brake'], [0.5, { ...call, body: [0, 24, 2.8] }], [0.57, push, 'snap'], [0.74, { ...push, body: [0, 21.8, -2.2] }], [1, drift(t)]], k);
}
/** Wraps itself up in its own writing until there is nothing there, and unwraps again. */
const BLINK = { tips: 0.3, robe: 0.36, body: 0.41, heart: 0.46 };
function blink(t: number, k: number): WraithStance {
  const wrap: WraithStance = {
    ...DRIFT, body: [0, 20, 0], turn: [0, 0, 0], chest: [-0.2, 0, 0], head: [-0.5, 0, 0], handL: [3.4, 6.6, -6.4], handR: [-3.4, 7.4, -6.8], elbows: 0.9, flare: -0.2, curl: 0.06, twist: 3, orbit: 5, array: 0,
  };
  return k < 0.5 ? run([[0, drift(t)], [0.42, wrap, 'ease'], [0.5, { ...wrap, twist: 4.4 }, 'even'], [0.6, wrap]], k) : run([[0.5, { ...wrap, twist: -4.4 }], [0.58, { ...wrap, twist: -3 }, 'even'], [1, drift(t)]], k);
}
function stagger(t: number, k: number): WraithStance {
  const gasp = wave(t, 1.1);
  const torn: WraithStance = {
    ...DRIFT, body: [0.5, 20.4, 4.4], turn: [0.3, -0.12, 0.12], chest: [0.34 + 0.02 * gasp, 0, 0.06], head: [0.42, 0.2, 0.24], handL: [-15, 13, 1.5], handR: [14.6, 9, 3], elbows: 1, heart: [6.6, 0.5 + 0.12 * gasp], flare: 0.62, curl: 0.2, orbit: 15, fall: 0.15,
  };
  const sunk: WraithStance = { ...torn, body: [0.5, 17.6 + 0.3 * gasp, 3], turn: [0.1, -0.1, 0.16], chest: [0.1, 0, 0.08], head: [-0.3, 0.15, 0.3], handL: [-11.4, 0.6, -1], handR: [10.6, -0.6, -1.4], heart: [7.4, 0.2 + 0.15 * gasp], flare: 0.95, curl: -0.16, orbit: 13, fall: 1 };
  return run([[0, drift(t)], [0.1, torn, 'brake'], [0.3, sunk], [0.72, sunk], [1, drift(t)]], k);
}

const MOVES: Record<string, (t: number, k: number) => WraithStance> = { hover_drift: (t) => drift(t), scroll_whip: scrollWhip, rune_cast: runeCast, blink_fade: blink, stagger };
const WHIPPED = { from: 0.14, to: 0.88 }, RUNE = { from: 0.3, to: 0.7 };

const tipsOf = Array.from({ length: STRIPS }, (_, i) => `strip${i}2`);
/** Goes from the hem upwards, heart last; comes back the other way round. */
function faded(k: number): string[] {
  const d = k < 0.5 ? k : 1 - k, out: string[] = [];
  if (d >= BLINK.tips) out.push(...tipsOf, 'wingL', 'wingR', 'slip1', 'slip3', 'slip5');
  if (d >= BLINK.robe) out.push('ring', 'foreL', 'foreR', 'slip0', 'slip2', 'slip4');
  if (d >= BLINK.body) out.push('shade', 'chest');
  if (d >= BLINK.heart) out.push('lantern');
  return out;
}

export const SCROLL_WRAITH = defineMob<WraithStance>({
  id: 'scroll_wraith',
  name: 'Jade-Ink Scroll Wraith',
  floor: 3,
  family: 'humanoid',
  bones,
  sockets: [
    { id: 'heart', bone: 'lantern', at: c(0, 2, 0) },
    { id: 'head', bone: 'head', at: c(0, 4, 0) },
    { id: 'handL', bone: 'foreL', at: c(0, -8, 0) },
    { id: 'handR', bone: 'foreR', at: c(0, -8, 0) },
    { id: 'whipTip', bone: `whip${WHIP - 1}`, at: c(0, 0, -WHIP_STEP) },
    { id: 'rune', bone: 'sigil', at: c(0, 0, 0) },
  ],
  lights: [{ socket: 'heart', color: 0x62efb6, intensity: 1.6, distance: 4 }],
  clips: {
    hover_drift: { seconds: 3.6, loop: true },
    scroll_whip: { seconds: 1.7, loop: false, tell: [0.28, 0.44], hitAt: 0.53 },
    rune_cast: { seconds: 2, loop: false, tell: [0.32, 0.5], hitAt: 0.57 },
    blink_fade: { seconds: 1.3, loop: false, hitAt: 0.5 },
    stagger: { seconds: 2.6, loop: false },
  },
  stance: ({ t, clip, k }: Frame) => MOVES[clip](t, k),
  solve,
  hides: ({ clip, k }) => {
    const out: string[] = [];
    if (clip === 'scroll_whip' && k > WHIPPED.from && k < WHIPPED.to) out.push('roll'); else out.push('whip0');
    if (clip !== 'rune_cast' || k < RUNE.from || k > RUNE.to) out.push('sigil'); else out.push('roll');
    if (clip === 'blink_fade') out.push(...faded(k));
    if (clip !== 'blink_fade' || ramp(k, 0.24, 0.26) < 0.5 || k > 0.75) out.push('motesA', 'motesB');
    return out;
  },
  hitboxes: [
    { id: 'head', bone: 'head', at: c(0, 5, -0.5), half: c(4.6, 6.4, 4.8) },
    { id: 'chest', bone: 'chest', at: c(0, 5.5, 0), half: c(7.2, 7, 5.2) },
    { id: 'robe', bone: 'shade', at: c(0, -7, 0), half: c(6, 8, 6) },
    { id: 'lantern', bone: 'lantern', at: c(0, 2, 0), half: c(3.4, 5, 3.4) },
    ...SIDES.flatMap(([id]) => [
      { id: `arm${id}`, bone: `arm${id}`, at: c(0, -2.6, 0), half: c(3.2, 4.6, 3.2) },
      { id: `fore${id}`, bone: `fore${id}`, at: c(0, -4, 1.4), half: c(3.2, 5.6, 6.2) },
    ]),
  ],
  strikes: [
    { id: 'scroll', bone: 'whip3', at: c(0, 0, -3), half: c(3.4, 4.5, 24), clip: 'scroll_whip', from: 0.5, to: 0.6 },
    { id: 'rune', bone: 'sigil', at: c(0, 0, 0), half: c(9, 9, 2.5), clip: 'rune_cast', from: 0.54, to: 0.66 },
  ],
  weakPoints: [{ id: 'lantern_heart', bone: 'lantern', at: c(0, 2, 0), radius: 0.24, openIn: ['rune_cast', 'stagger'] }],
  scale: 0.9,
  budget: 5500,
  glowBudget: 3,
});
