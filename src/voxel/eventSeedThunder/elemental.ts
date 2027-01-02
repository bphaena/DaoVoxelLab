/** Storm-Spark Lightning Elemental: broken storm-stone held together by the charge running through it. */
import { hash, type BoneDef, type Sculpt, type Tone } from '../entities/schema';
import { arcRing, crackle, ramp, stroke, wave, type AddPose, type StormDef, type StormFrame } from './creature';
import { ARC, ARC_DEEP, ARC_WHITE, STONE, STONE_DARK, STONE_EDGE, STONE_LIGHT } from './tones';

const SIDES = [['L', -1], ['R', 1]] as const;

/** Broken stone: dark body, paler where an edge caught the light, struck planes in between. */
const rock = (seed: number) => (x: number, y: number, z: number): Tone => {
  const h = hash(x >> 31, Math.floor(y / 4), z >> 31, seed);
  return h < 0.26 ? STONE_DARK : h > 0.8 ? STONE_LIGHT : STONE;
};

/** The breast: a faceted boulder split down the front, with the heart burning in the split. */
function breast(s: Sculpt): void {
  const r = rock(1);
  s.round(-7, 6, -2, 5, -4, 3, 2, r, 'y').round(-6, 5, -5, -3, -3, 2, 1, r, 'y').round(-4, 3, -8, -6, -2, 1, 1, r, 'y').round(-5, 4, 6, 7, -3, 2, 2, r, 'y');
  // Shelves of rock that catch the light.
  s.box(-8, -5, 3, 5, -3, 1, STONE_LIGHT).box(4, 7, 2, 4, -3, 1, STONE).box(-8, -7, 5, 6, -2, 0, STONE_EDGE).box(6, 7, 5, 5, -2, 0, STONE_EDGE);
  // The wound: a jagged hole three cells deep.
  s.erase(-3, 2, -1, 3, -4, -3).erase(-2, 1, -3, -2, -4, -3).erase(-1, 0, 4, 5, -4, -3).erase(-2, 1, 0, 2, -2, -2);
  s.box(-3, 2, -1, 3, -2, -2, ARC_DEEP).box(-2, 1, -3, -2, -2, -2, ARC_DEEP).box(-2, 1, 0, 2, -3, -2, ARC).box(-1, 0, 0, 2, -4, -3, ARC_WHITE);
  // Cracks run out of it over the stone.
  const crack: [number, number][] = [[3, 3], [4, 4], [4, 5], [-4, -1], [-5, -2], [-1, 6], [-4, 4]];
  for (const [x, y] of crack) for (let z = -6; z <= 0; z++) if (s.has(x, y, z)) { s.set(x, y, z, ARC); break; }
  for (const [x, y] of [[-1, 3], [0, 2], [0, 1], [1, 0], [1, -1]]) for (let z = 6; z >= 0; z--) if (s.has(x, y, z)) { s.set(x, y, z, ARC_DEEP); break; }
}

/** A wedge of a face under a crest of forked horns. */
function head(s: Sculpt): void {
  const r = rock(2);
  s.round(-4, 3, 0, 5, -4, 3, 1, r, 'y').round(-3, 2, -2, -1, -4, 1, 1, r, 'y');
  // Brow shelf, sunk slanting eyes.
  s.box(-4, 3, 4, 5, -5, -4, STONE_LIGHT).box(-1, 0, 2, 4, -5, -5, STONE_LIGHT).pair(1, 3, 3, 3, -5, -4, STONE_EDGE);
  s.pair(1, 2, 2, 2, -4, -4, ARC_WHITE).pair(3, 3, 3, 3, -5, -5, ARC_WHITE);
  for (const k of [-1, 1]) {
    const X = (x: number): number => (k > 0 ? x : -1 - x);
    stroke(s, [[X(2), 6, 0], [X(5), 8, 1], [X(4), 10, 2], [X(6), 12, 3]], 2, 1, (q) => (q > 0.72 ? ARC_WHITE : q > 0.5 ? STONE_EDGE : STONE));
    s.box(Math.min(X(6), X(8)), Math.max(X(6), X(8)), 8, 8, 1, 1, ARC);
  }
  s.box(-1, 0, 6, 8, -3, 1, STONE).box(-1, 0, 9, 10, -1, 1, STONE_EDGE);
}

function shoulder(s: Sculpt, side: number): void {
  const X = (a: number, b: number): [number, number] => (side > 0 ? [a, b] : [-1 - b, -1 - a]), r = rock(3 + side);
  const box = (a: number, b: number, y0: number, y1: number, z0: number, z1: number, p: Tone): void => { const [x0, x1] = X(a, b); s.box(x0, x1, y0, y1, z0, z1, p); };
  const [x0, x1] = X(-3, 4);
  s.round(x0, x1, -3, 2, -4, 3, 1, r, 'y');
  box(0, 5, 3, 4, -3, 2, STONE_LIGHT); box(2, 6, 5, 6, -2, 1, STONE); box(4, 7, 7, 8, -1, 0, STONE_EDGE); box(6, 7, 9, 10, -1, 0, STONE_EDGE);
  box(0, 1, -5, -4, -2, 1, STONE_DARK);
  box(1, 1, -2, 1, -4, -4, ARC); box(2, 3, 1, 1, -4, -4, ARC);
}

/** Forearm and fist as one club of stone, three talons of hard light. */
function fist(s: Sculpt, side: number): void {
  const X = (a: number, b: number): [number, number] => (side > 0 ? [a, b] : [-1 - b, -1 - a]), r = rock(6 + side);
  const box = (a: number, b: number, y0: number, y1: number, z0: number, z1: number, p: Tone): void => { const [x0, x1] = X(a, b); s.box(x0, x1, y0, y1, z0, z1, p); };
  box(-2, 1, -3, 1, -2, 1, STONE_DARK);
  const [x0, x1] = X(-3, 3);
  s.round(x0, x1, -10, -3, -4, 3, 1, r, 'y');
  box(2, 4, -6, -2, -2, 1, STONE_LIGHT);
  box(-1, 0, -8, -4, -4, -4, ARC); box(1, 1, -5, -5, -4, -4, ARC);
  for (const [x, z] of [[-3, -3], [0, -4], [2, -3]] as const) { box(x, x + 1, -12, -11, z, z + 1, STONE_EDGE); box(x, x, -15, -13, z, z, ARC_WHITE); }
  box(-3, -2, -12, -10, 2, 3, STONE_EDGE);
}

/** One link of the tail: a stone thorn pointing down. */
const thorn = (w: number, h: number, seed: number, lit: boolean) => (s: Sculpt): void => {
  const r = rock(seed);
  for (let y = 0; y > -h; y--) {
    const k = -y / h, half = Math.max(1, Math.round(w * (k < 0.25 ? 0.75 + k : 1.1 - k)));
    s.round(-half, half - 1, y, y, -half, half - 1, 0, k > 0.8 ? STONE_EDGE : r, 'y');
  }
  if (lit) s.dye((x, y, z) => (Math.abs(x + z * 0.5 + y * 0.6 + 2) < 0.6 && z < 0 ? ARC : null));
};

/** Loose chips carried round on a ring. */
const chip = (s: Sculpt, a: number, r: number, n: number, seed: number): void => {
  const x = Math.round(Math.cos(a) * r), z = Math.round(Math.sin(a) * r);
  s.box(x - 1, x - 1 + n, -1, n - 1, z - 1, z, rock(seed)).box(x, x, n, n, z, z, STONE_EDGE);
};

const bones: BoneDef[] = [
  { id: 'lift', at: [0, 1.42, 0] },
  { id: 'breast', parent: 'lift', at: [0, 0, 0], sculpt: breast, fade: 0.85 },
  { id: 'head', parent: 'breast', at: [0, 0.54, -0.06], sculpt: head },
  ...SIDES.flatMap(([id, side]): BoneDef[] => [
    { id: `arm${id}`, parent: 'breast', at: [side * 0.62, 0.24, 0], rest: [0.1, 0, side * 0.1], sculpt: (s) => shoulder(s, side) },
    { id: `fist${id}`, parent: `arm${id}`, at: [side * 0.14, -0.38, -0.04], rest: [0.3, 0, side * 0.06], sculpt: (s) => fist(s, side), fade: 0.85 },
  ]),
  { id: 'tail1', parent: 'lift', at: [0.01, -0.49, 0.03], motion: { sway: [0.06, 0, 0.07], freq: 0.5 }, sculpt: thorn(4, 5, 11, false) },
  { id: 'tail2', parent: 'tail1', at: [0.02, -0.28, 0.03], rest: [-0.05, 0.6, 0.06], motion: { sway: [0.09, 0, 0.1], freq: 0.5, phase: -0.8 }, sculpt: thorn(3, 5, 12, true) },
  { id: 'tail3', parent: 'tail2', at: [-0.01, -0.28, 0.03], rest: [-0.05, 0.5, -0.05], motion: { sway: [0.12, 0, 0.12], freq: 0.5, phase: -1.6 }, sculpt: (s) => { thorn(2, 4, 13, false)(s); s.box(-1, 0, -5, -4, -1, 0, ARC_WHITE); } },
  // Three arcs at three tilts. The two great ones turn against each other.
  { id: 'tiltA', parent: 'lift', at: [0, -0.18, 0], rest: [0.2, 0, 0.28] },
  { id: 'arcA', parent: 'tiltA', at: [0, 0, 0], motion: { spin: [0, 2.3, 0] }, sculpt: (s) => { arcRing(s, 18, 11, 1.7, 3, [3, 8], (k) => (k < 0.5 ? ARC : ARC_WHITE)); } },
  { id: 'tiltB', parent: 'lift', at: [0, 0.08, 0], rest: [-0.14, 0, -0.42] },
  { id: 'arcB', parent: 'tiltB', at: [0, 0, 0], motion: { spin: [0, -1.7, 0] }, sculpt: (s) => { arcRing(s, 21, 12, 1.9, 8, [2, 3, 8, 9], (k) => (k > 0.6 ? ARC_WHITE : ARC)); chip(s, 1.3, 21, 3, 22); chip(s, 3.9, 21, 2, 23); } },
  { id: 'arcC', parent: 'tail2', at: [0, -0.02, 0], rest: [0.14, 0, -0.12], motion: { spin: [0, 3.6, 0] }, sculpt: (s) => { arcRing(s, 9, 6, 1.2, 15, [1, 4], () => ARC); } },
];

function animate({ t, clip, k }: StormFrame, add: AddPose): void {
  const jolt = (rate: number, seed: number, a: number): number => a * crackle(t, rate, seed);
  // Whatever it does, the arcs never turn smoothly.
  add('tiltA', jolt(11, 1, 0.07), 0, jolt(11, 2, 0.07));
  add('tiltB', jolt(9, 3, 0.07), 0, jolt(9, 4, 0.07));
  const breathe = wave(t, 0.45);
  if (clip === 'idle') {
    add('lift', 0, 0.1 * wave(t, 0.13), 0, 0, 0.06 * breathe);
    add('head', 0.04 * breathe, 0.25 * wave(t, 0.17), 0, 0, 0.012 * breathe);
    for (const [id, s] of SIDES) { add(`arm${id}`, 0.06 * wave(t, 0.45, 0.8), 0, s * 0.05 * breathe, 0, -0.02 * breathe); add(`fist${id}`, 0.08 * wave(t, 0.45, s), 0, 0, 0, -0.03 * wave(t, 0.45, 1)); }
  } else if (clip === 'dash') {
    // Laid out flat like a thrown spear, the arcs streaming behind.
    add('lift', -1.12 + jolt(20, 5, 0.03), 0, jolt(20, 6, 0.04), jolt(24, 7, 0.03), 0.28);
    add('head', 0.72);
    for (const [id, s] of SIDES) { add(`arm${id}`, -0.5, 0, s * -0.05, s * -0.05, -0.06); add(`fist${id}`, -0.5, 0, s * 0.1, 0, -0.04); }
    add('tail1', -0.08, 0, 0.1 * wave(t, 3)); add('tail2', -0.06, 0, 0.14 * wave(t, 3, -1), 0, -0.06); add('tail3', -0.06, 0, 0.18 * wave(t, 3, -2), 0, -0.1);
    // The great arcs stand up as hoops round the line of flight.
    add('tiltA', -0.2, 0, -0.28, 0, 0.4); add('tiltB', 0.14, 0, 0.42, 0, -0.42);
  } else if (clip === 'cast') {
    // Draws the charge up over its head, then flings the arm out straight.
    const up = ramp(k, 0, 0.45) * (1 - ramp(k, 0.5, 0.6)), out = ramp(k, 0.5, 0.6) * (1 - ramp(k, 0.75, 1));
    add('lift', 0.2 * up - 0.3 * out, -0.35 * up + 0.4 * out, 0, 0, 0.14 * up, -0.12 * out);
    add('head', -0.1 * up + 0.2 * out, 0.3 * up - 0.35 * out);
    add('armR', 2.5 * up + 1.5 * out, 0, 0.25 * up - 0.1 * out, 0, 0.12 * up, -0.14 * out);
    add('fistR', 0.25 * up - 0.3 * out + jolt(18, 9, 0.05 * up), 0, 0, 0, -0.05 * out);
    add('armL', -0.3 * up - 0.7 * out, 0, -0.35 * up - 0.3 * out); add('fistL', 0.25 * up, 0, 0);
    add('tiltA', -0.2 * up, 0, -0.28 * up, 0.2 * up, 0.95 * up); add('tiltB', 0.14 * up, 0, 0.42 * up, 0, -0.1 * up);
    add('tail1', -0.25 * up + 0.3 * out); add('tail2', -0.2 * up + 0.25 * out);
  } else if (clip === 'stagger') {
    // The charge lets go: every stone drifts off on its own and the heart lies open, then it pulls itself together.
    const open = ramp(k, 0, 0.12) * (1 - ramp(k, 0.75, 1)), shake = jolt(22, 10, 0.05 * open);
    add('lift', 0.42 * open + shake, 0, 0.12 * open, 0, -0.14 * open, 0.16 * open);
    add('head', 0.35 * open, -0.3 * open, -0.35 * open, -0.1 * open, 0.16 * open, 0.1 * open);
    for (const [id, s] of SIDES) { add(`arm${id}`, -0.35 * open, 0, s * 0.75 * open, s * 0.16 * open, (s > 0 ? 0.1 : -0.04) * open); add(`fist${id}`, 0.5 * open, s * 0.5 * open, s * 0.4 * open, s * 0.08 * open, -0.12 * open); }
    add('tail1', -0.5 * open, 0, 0.25 * open); add('tail2', 0.3 * open, 0, -0.5 * open, 0.06 * open, -0.04 * open); add('tail3', -0.3 * open, 0, 0.5 * open, 0, -0.02 * open);
    add('tiltA', -0.12 * open, 0, -0.2 * open, 0, -0.48 * open); add('tiltB', -0.5 * open, 0, 0.35 * open, 0, 0.14 * open);
  }
}

export const LIGHTNING_ELEMENTAL: StormDef = {
  id: 'lightning_elemental',
  name: 'Storm-Spark Lightning Elemental',
  category: 'faction',
  family: 'humanoid',
  gait: { leg: 0, thigh: 1, swing: 0, speed: 6 },
  bones,
  sockets: [
    { id: 'core', bone: 'breast', at: [0, 0.08, -0.16] },
    { id: 'head', bone: 'head', at: [0, 0.2, 0] },
    { id: 'castL', bone: 'fistL', at: [-0.03, -0.9, -0.2] },
    { id: 'castR', bone: 'fistR', at: [0.03, -0.9, -0.2] },
    { id: 'trail', bone: 'tail3', at: [0, -0.4, 0] },
  ],
  lights: [{ socket: 'core', color: 0x6fc4ff, intensity: 2.2, distance: 5 }],
  clips: { idle: { seconds: 4, loop: true }, dash: { seconds: 0.5, loop: true }, cast: { seconds: 1.3, loop: false, hitAt: 0.58 }, stagger: { seconds: 2.4, loop: false } },
  animate,
  hitboxes: [
    { id: 'breast', bone: 'breast', at: [0, 0, 0], half: [0.54, 0.56, 0.38] },
    { id: 'head', bone: 'head', at: [0, 0.3, 0], half: [0.44, 0.52, 0.36] },
    { id: 'armL', bone: 'armL', at: [-0.1, 0.15, 0], half: [0.38, 0.52, 0.3] },
    { id: 'armR', bone: 'armR', at: [0.1, 0.15, 0], half: [0.38, 0.52, 0.3] },
    { id: 'fistL', bone: 'fistL', at: [-0.02, -0.4, -0.02], half: [0.33, 0.56, 0.32] },
    { id: 'fistR', bone: 'fistR', at: [0.02, -0.4, -0.02], half: [0.33, 0.56, 0.32] },
    { id: 'tail', bone: 'tail1', at: [0, -0.34, 0.02], half: [0.3, 0.5, 0.3] },
  ],
  weakPoints: [{ id: 'heart', bone: 'breast', at: [0, 0.07, -0.2], radius: 0.2, openIn: ['stagger', 'cast'] }],
  scale: 0.94,
  budget: 5000,
  glowBudget: 8,
};

