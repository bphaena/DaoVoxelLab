/** Sky-Guard Jade Lancer, floor 4: the emperor's honour guard in carved jade and gilt, a red plume and a dragon spear. */
import { type BoneDef, type Sculpt, type Tone, CELL } from '../entities/schema';
import { SIDES, bipedBones, clearLean, solveBiped, swingPanels, type BipedStance, type Build } from './biped';
import { along, defineMob, type Frame } from './creature';
import { wave } from './math';
import {
  BLADE, BLADE_DARK, CRACK, EYE_JADE, GILT, GILT_DARK, GILT_LIGHT, JADE, JADE_DARK, JADE_FIRE, JADE_LIGHT, JADE_PALE, PLUME, PLUME_DARK, PLUME_LIGHT, SILK, SILK_LIGHT,
} from './tones';

const BUILD: Build = { hipX: 2.9, thigh: 7.3, shin: 7.3, ankle: 2.4, toe: 5, heel: 2.4, waist: 2.2, neck: [11, -0.3], shoulder: [7.2, 8.6], upper: 6.6, fore: 7 };

/** Jade scales: lapped rows, pale at the lip and dark under the next. */
const scales = (_x: number, y: number, _z: number): Tone => [JADE_LIGHT, JADE, JADE_DARK][((y % 3) + 3) % 3];

function pelvis(s: Sculpt): void {
  s.rc(10, -3, -1, -3, 2, 1, SILK, 'y').rc(12, 0, 2, -4, 3, 1, GILT_DARK, 'y');
  // Belt mask, with a jade in its mouth.
  s.c(6, -1, 3, -5, -5, GILT).c(4, 2, 3, -6, -6, GILT_LIGHT).c(2, 0, 1, -6, -6, JADE_PALE);
  // Sash tails.
  s.c(4, -8, -3, -5, -5, PLUME).c(4, -9, -9, -5, -5, GILT);
}

function chest(s: Sculpt): void {
  s.rc(10, 0, 2, -3, 2, 1, scales, 'y').rc(12, 3, 5, -4, 3, 1, scales, 'y').rc(14, 6, 9, -4, 3, 2, JADE, 'y').rc(10, 10, 10, -3, 2, 1, JADE_DARK, 'y');
  s.rc(10, 0, 0, -4, 3, 1, GILT, 'y');
  // Breast: two carved plates meeting on a gilt keel, and a cloud-collar.
  s.pair(1, 5, 4, 8, -5, -5, JADE).pair(1, 5, 8, 8, -5, -5, JADE_LIGHT).pair(1, 5, 3, 3, -5, -5, GILT).c(2, 1, 9, -6, -5, GILT);
  s.pair(4, 6, 10, 10, -3, 2, GILT);
  s.c(8, 11, 13, 2, 3, GILT);
  // Between the shoulder blades, a spirit jade in a gilt ring: what keeps the armour standing.
  s.disc('z', 4, 4, 7, GILT, 0, 0, 6).disc('z', 5, 5, 4, JADE_FIRE, 0, 0, 6);
  s.c(2, 0, 2, 4, 4, GILT);
}

function head(s: Sculpt): void {
  s.c(4, -1, 0, -2, 1, SILK).c(6, 0, 4, -3, 2, SILK);
  // Gilt war mask: slanted eyes, hard cheeks, a moustache of wire.
  s.c(6, 1, 4, -4, -4, GILT).c(4, -1, 0, -4, -4, GILT).c(2, 1, 3, -5, -5, GILT_LIGHT).pair(1, 2, 3, 3, -4, -4, EYE_JADE).pair(1, 3, 4, 4, -5, -5, GILT_DARK).pair(1, 3, 1, 1, -5, -5, GILT_DARK).c(2, 0, 0, -5, -5, CRACK);
  // Helmet: jade bowl, gilt brow and ribs, neck guard flaring behind, cheek flaps.
  s.rc(8, 4, 6, -4, 3, 1, JADE, 'y').rc(6, 7, 8, -3, 2, 1, JADE, 'y').rc(8, 4, 4, -5, 4, 1, GILT, 'y');
  s.c(2, 9, 9, -4, 3, GILT).c(4, 5, 6, -5, -5, GILT_LIGHT).c(2, 7, 9, -5, -5, GILT_LIGHT);
  s.pair(4, 4, 0, 4, -3, 3, JADE_DARK).c(8, 1, 3, 3, 4, JADE_DARK).c(10, 0, 0, 4, 5, GILT);
  // Phoenix wings swept up from the temples.
  s.pair(5, 5, 4, 7, -1, 1, GILT).pair(5, 5, 6, 11, 2, 3, GILT_LIGHT);
  s.c(2, 10, 11, -1, 0, GILT_DARK);
}
/** Plume: a horse-tail from the finial, thrown back. */
function plumeA(s: Sculpt): void { s.c(4, 0, 2, -2, 1, PLUME).c(4, 2, 4, -1, 4, PLUME_LIGHT).c(4, 1, 3, 2, 6, PLUME).c(2, 4, 4, 0, 5, PLUME_LIGHT); }
function plumeB(s: Sculpt): void { s.c(4, -3, 1, 0, 3, PLUME).c(4, -7, -2, 2, 4, PLUME).c(2, -5, 1, 4, 5, PLUME_LIGHT); }
function plumeC(s: Sculpt): void { s.c(4, -4, 0, -1, 1, PLUME).c(2, -8, -4, -1, 1, PLUME_DARK).c(2, -10, -9, 0, 1, PLUME_DARK); }

function arm(s: Sculpt, side: number): void {
  s.c(5, -7, 0, -2, 2, SILK);
  const X = (a: number, b: number): [number, number] => (side > 0 ? [a, b] : [-b, -a]);
  const row = (a: number, b: number, y0: number, y1: number, d: number, p: Tone): void => { const [x0, x1] = X(a, b); s.round(x0, x1, y0, y1, -d, d, 1, p, 'y'); };
  // Three tiers, gilt-lipped, the top one rising to a point.
  row(-3, 4, 0, 3, 4, JADE); row(-3, 4, 3, 3, 4, JADE_LIGHT); row(-2, 5, -1, -1, 4, GILT); row(-1, 5, -4, -2, 3, JADE_DARK); row(-1, 5, -4, -4, 3, GILT);
  row(4, 6, 2, 4, 1, GILT); row(6, 7, 4, 6, 1, GILT_LIGHT);
}
function fore(s: Sculpt, side: number): void {
  s.rc(5, -5, 1, -2, 2, 1, JADE, 'y').rc(5, -5, -5, -2, 2, 0, GILT, 'y').box(side * 3, side * 3, -5, -1, -1, 1, JADE_LIGHT);
  s.c(5, -9, -6, -2, 2, SILK).c(3, -8, -6, -3, -3, GILT);
}
function thigh(s: Sculpt): void { s.c(5, -8, 1, -2, 2, SILK); }
function shin(s: Sculpt): void {
  s.rc(5, -7, 1, -2, 2, 1, JADE, 'y').rc(5, -7, -7, -2, 2, 0, GILT, 'y').c(3, -5, -1, -3, -3, JADE_LIGHT).c(5, 0, 2, -3, -3, GILT).c(3, 1, 3, -4, -4, GILT_LIGHT);
}
function foot(s: Sculpt): void {
  s.c(5, -2, 1, -2, 2, SILK).c(5, -2, -1, -5, -3, SILK).c(5, -3, -3, -6, 2, GILT_DARK).c(3, -2, -1, -6, -6, JADE).c(3, 0, 0, -5, -3, JADE).c(1, 0, 1, -7, -6, GILT_LIGHT);
}
const panel = (w: number, h: number) => (s: Sculpt): void => {
  s.c(w, -h, 0, -1, 0, scales).c(w, -h - 1, -h - 1, -1, 0, GILT).c(w - 2, -h - 3, -h - 2, 0, 0, SILK_LIGHT);
};
const cape = (w0: number, w1: number, h: number, hem: boolean) => (s: Sculpt): void => {
  for (let y = 0; y >= -h; y--) {
    const half = Math.round((w0 + ((w1 - w0) * -y) / h) / 2);
    s.box(-half, half - 1, y, y, 0, 0, (x) => (hem && y <= -h + 1 ? GILT : x === -half || x === half - 1 ? PLUME_DARK : PLUME));
  }
  if (hem) s.erase(-1, 0, -h, -h + 1, 0, 0);
};

/** Dragon spear: a gilt dragon's head bites the blade, and a crescent wing makes it cut as well as pierce. */
function spear(s: Sculpt): void {
  s.c(2, -1, 0, -17, 14, SILK_LIGHT).c(2, -1, 0, -10, -9, GILT_DARK).c(4, -2, 1, 14, 16, GILT);
  // Dragon: mane, skull, horns swept back, jaws.
  s.c(4, -2, 1, -20, -16, GILT_DARK).c(4, -2, 2, -23, -20, GILT).c(4, 1, 2, -25, -24, GILT).c(4, -3, -3, -25, -22, GILT).pair(1, 1, 3, 4, -20, -16, GILT_LIGHT).pair(2, 2, 0, 1, -22, -22, EYE_JADE).pair(2, 2, -2, 0, -20, -18, JADE);
  // Leaf blade with a bright edge.
  s.c(2, -2, 1, -27, -24, BLADE_DARK).c(2, -3, 2, -33, -28, BLADE).c(2, -1, 0, -33, -26, BLADE_DARK).c(2, -2, 1, -36, -34, BLADE).c(2, -1, 0, -39, -37, BLADE);
  // The crescent under the jaw.
  s.c(2, -5, -4, -24, -20, GILT_DARK).c(2, -7, -6, -27, -19, BLADE).c(2, -8, -8, -29, -21, BLADE);
}
function tassel(s: Sculpt): void { s.c(4, -2, 0, -2, 1, PLUME_LIGHT).c(4, -6, -3, -2, 1, PLUME).c(2, -8, -7, -1, 0, PLUME_DARK); }

// ============================================================================ skeleton

const c = (x: number, y: number, z: number): [number, number, number] => [x * CELL, y * CELL, z * CELL];
const bones: BoneDef[] = [
  ...bipedBones(BUILD, { pelvis, chest, head, arm, fore, thigh, shin, foot, weapon: spear }),
  { id: 'plumeA', parent: 'head', at: c(0, 10.6, 0), motion: { sway: [0.04, 0, 0.03], freq: 0.6 }, sculpt: plumeA },
  { id: 'plumeB', parent: 'plumeA', at: c(0, 1.4, 5.2), motion: { sway: [0.07, 0, 0.05], freq: 0.6, phase: -0.8 }, sculpt: plumeB, scale: [0.96, 1, 1] },
  { id: 'plumeC', parent: 'plumeB', at: c(0, -5.6, 3.2), motion: { sway: [0.1, 0, 0.07], freq: 0.6, phase: -1.6 }, sculpt: plumeC, scale: [0.92, 1, 1] },
  ...SIDES.map(([id, side]): BoneDef => ({ id: `panel${id}`, parent: 'lift', at: c(side * 3.55, -0.9, -3.2), sculpt: panel(6, 8) })),
  { id: 'panelB', parent: 'lift', at: c(0, -0.9, 3.1), sculpt: panel(10, 6) },
  { id: 'capeA', parent: 'lift', at: c(0, 2, 4.6), motion: { sway: [0.05, 0, 0.02], freq: 0.4 }, sculpt: cape(10, 12, 9, false) },
  { id: 'capeB', parent: 'capeA', at: c(0, -9, 0.1), motion: { sway: [0.09, 0, 0.03], freq: 0.4, phase: -0.9 }, sculpt: cape(12, 14, 5, true), scale: [0.99, 1, 0.9] },
  { id: 'tassel', parent: 'weapon', at: c(0, -1.6, -15), sculpt: tassel },
];

// ============================================================================ motion

/** `loose` throws cape and plume back. */
const GUARD: BipedStance = {
  hips: [0, 14, 0.6], pelvis: [-0.04, -0.55, 0], chest: [-0.06, -0.22, 0], head: [-0.06, -0.04, 0], footL: [-2.6, 0, -6.6, 0, 0.05], footR: [3.8, 0, 6, 0, -0.95],
  hand: [6.4, 2.4, 1.6], aim: [0.12, 0.1, 0], slip: 0, off: [-6, 3, -8], hold: 1, reach: 10, shield: [0, 0, 0], elbowL: 0.55, elbowR: 1.1, loose: 0,
};
const guard = (t: number): BipedStance => {
  const b = wave(t, 0.32);
  return { ...GUARD, hips: [0, 14 + 0.22 * b, 0.6], chest: [-0.06 + 0.02 * b, -0.22, 0], aim: [0.12 + 0.015 * b, 0.1 + 0.03 * wave(t, 0.16), 0], head: [-0.06, -0.04 + 0.05 * wave(t, 0.11), 0] };
};

/** Sinks onto the back leg with the spear drawn past the hip, then the whole length of it goes out in a line. */
function thrust(t: number, k: number): BipedStance {
  const coil: BipedStance = {
    ...GUARD, hips: [0.8, 10.4, 5], pelvis: [-0.02, -0.95, 0], chest: [-0.1, -0.4, 0.06], head: [-0.12, 0, 0], footL: [-2.4, 0, -6.4, 0.4, 0], footR: [4, 0, 7.4, 0, -1.2],
    hand: [7.6, 4.4, 4.6], aim: [-0.02, 0.06, 0], reach: 10, elbowR: 1.5, loose: 0.1,
  };
  const hit: BipedStance = {
    ...GUARD, hips: [-0.4, 11.4, -4.4], pelvis: [-0.16, 0.35, 0], chest: [-0.2, 0.5, 0], head: [-0.05, 0.05, 0], footL: [-2.8, 0, -13, 0, 0.05], footR: [3.6, 0, 7.6, -0.6, -0.5],
    hand: [4, 9.6, -12.4], aim: [0, 0.02, 0], hold: 0, off: [-14.6, 8.4, 4.4], elbowL: 0.8, loose: 0.9,
  };
  return along([[0, guard(t)], [0.3, coil, 'brake'], [0.4, { ...coil, hips: [0.8, 10, 5.6] }], [0.47, hit, 'snap'], [0.66, { ...hit, hips: [-0.4, 11.6, -4.1], loose: 0.35 }], [1, guard(t)]], k);
}
/** Wound up until its back shows; then the crescent comes round at the height of a man's waist. */
function sweep(t: number, k: number): BipedStance {
  const coil: BipedStance = {
    ...GUARD, hips: [0.6, 11.6, 1.6], pelvis: [-0.05, -0.9, 0], chest: [-0.06, -0.75, 0.06], head: [-0.08, -0.25, 0], footL: [-3.4, 0, -5.6, 0, -0.1], footR: [4.6, 0, 5.4, 0, -1.2],
    hand: [8.4, 9.4, -5.4], aim: [0.36, -1.75, 0], reach: -7, elbowL: 0.7, elbowR: 1.3, loose: 0,
  };
  const mid: BipedStance = {
    ...GUARD, hips: [0, 10.2, -2], pelvis: [-0.12, -0.1, 0], chest: [-0.2, 0, 0], head: [-0.1, 0, 0], footL: [-4, 0, -8.6, 0, 0.3], footR: [4.6, 0, 6.4, 0, -0.9],
    hand: [1.6, 5.6, -10.6], aim: [-0.07, -0.2, 0], reach: -7, elbowL: 0.9, elbowR: 0.9, loose: 0.6,
  };
  const end: BipedStance = {
    ...mid, hips: [-0.6, 10.2, -2.4], pelvis: [-0.1, 0.55, 0], chest: [-0.16, 0.5, -0.05], head: [-0.08, 0.15, 0], footL: [-4, 0, -8.6, 0, 0.5], footR: [4.6, 0, 6.4, -0.3, -0.5],
    hand: [-1.2, 6, -10.4], aim: [0.02, 1.9, 0], loose: 0.9,
  };
  return along([[0, guard(t)], [0.32, coil, 'brake'], [0.42, { ...coil, aim: [0.42, -1.95, 0] }], [0.48, mid, 'snap'], [0.54, end, 'brake'], [0.7, { ...end, loose: 0.2 }], [1, guard(t)]], k);
}
/** Crouch, leap with the spear hoisted overhead, and down upon the point. */
function slam(t: number, k: number): BipedStance {
  const crouch: BipedStance = {
    ...GUARD, hips: [0, 8.8, 1], pelvis: [-0.3, -0.3, 0], chest: [-0.36, -0.2, 0], head: [0.1, 0, 0], footL: [-3.4, 0, -4, 0, 0.1], footR: [4, 0, 4, -0.2, -0.5],
    hand: [7.4, 3.4, 2], aim: [0.5, 0.1, 0], reach: 9, loose: 0,
  };
  const peak: BipedStance = {
    ...GUARD, hips: [0, 38, 0], pelvis: [0.15, -0.2, 0], chest: [0.3, -0.1, 0], head: [-0.4, 0, 0], footL: [-3, 27, -4.6, -0.5, 0.1], footR: [3.6, 22.5, 7, -1.1, -0.2],
    hand: [5, 15.4, -3.4], aim: [2.2, 0, 0], reach: -6, elbowL: 1.2, elbowR: 1.2, loose: 0.3,
  };
  const land: BipedStance = {
    ...GUARD, hips: [0, 8.2, -1.6], pelvis: [-0.35, 0.05, 0], chest: [-0.5, 0.1, 0], head: [0, 0, 0], footL: [-4.2, 0, -8, 0, 0.15], footR: [4.4, 0, 5.4, -0.7, -0.3],
    hand: [2.6, 5.4, -9.6], aim: [-0.06, 0.02, 0], reach: -6, elbowL: 1, elbowR: 1, loose: 1,
  };
  return along([[0, guard(t)], [0.16, crouch], [0.22, crouch], [0.38, peak, 'brake'], [0.48, { ...peak, hips: [0, 40, -0.5], footL: [-3, 29, -4.6, -0.5, 0.1], footR: [3.6, 24.5, 7, -1.1, -0.2], aim: [2.4, 0, 0] }], [0.58, land, 'snap'], [0.76, { ...land, loose: 0.1 }], [1, guard(t)]], k);
}
function stagger(t: number, k: number): BipedStance {
  const heave = wave(t, 0.8);
  const reel: BipedStance = {
    ...GUARD, hips: [0.6, 13.4, 4.6], pelvis: [0.26, -0.2, -0.05], chest: [0.36, 0.1, -0.1], head: [0.35, 0.2, 0.12], footL: [-3.2, 0, -3.4, 0.35, 0.1], footR: [4, 0, 8, 0, -0.6],
    hand: [12.6, 9.6, 0], aim: [1, -0.8, 0], hold: 0, off: [-13, 9, 1], loose: 0.2,
  };
  const down: BipedStance = {
    ...GUARD, hips: [0, 10, 1.4], pelvis: [-0.2, -0.05, 0], chest: [-0.42 + 0.03 * heave, 0.05, 0.05], head: [-0.62 - 0.03 * heave, 0.1, 0.06], footL: [-3.6, 0, -5.6, 0, 0.1], footR: [3.6, 0, 9, -1.15, -0.1],
    hand: [8, 7.4, -7.6], aim: [1.5, 0, 0], slip: -3, hold: 0, off: [-7.4, -1.4, -5.6], elbowL: 1, elbowR: 0.9, loose: 0,
  };
  return along([[0, guard(t)], [0.09, reel, 'brake'], [0.23, down, 'snap'], [0.72, down], [1, guard(t)]], k);
}

const MOVES: Record<string, (t: number, k: number) => BipedStance> = { guard_stance: (t) => guard(t), thrust_lunge: thrust, sweeping_halberd: sweep, jump_slam: slam, stagger };

export const SKY_GUARD_LANCER = defineMob<BipedStance>({
  id: 'sky_guard_lancer',
  name: 'Sky-Guard Jade Lancer',
  floor: 4,
  family: 'humanoid',
  bones,
  sockets: [
    { id: 'head', bone: 'head', at: c(0, 4, 0) },
    { id: 'handL', bone: 'foreL', at: c(0, -7, 0) },
    { id: 'handR', bone: 'foreR', at: c(0, -7, 0) },
    { id: 'weaponTip', bone: 'weapon', at: c(0, 0, -39) },
    { id: 'weaponEdge', bone: 'weapon', at: c(0, -8, -25) },
    { id: 'spirit_jade', bone: 'chest', at: c(0, 6, 6.5) },
  ],
  lights: [{ socket: 'spirit_jade', color: 0x5cf0b8, intensity: 1, distance: 3 }],
  clips: {
    guard_stance: { seconds: 3.2, loop: true },
    thrust_lunge: { seconds: 1.5, loop: false, tell: [0.28, 0.4], hitAt: 0.47 },
    sweeping_halberd: { seconds: 1.8, loop: false, tell: [0.3, 0.42], hitAt: 0.49 },
    jump_slam: { seconds: 2, loop: false, tell: [0.36, 0.49], hitAt: 0.58, travel: { distance: 3, from: 0.22, to: 0.56 } },
    stagger: { seconds: 2.6, loop: false },
  },
  stance: ({ t, clip, k }: Frame) => MOVES[clip](t, k),
  solve: (s, t) => solveBiped(BUILD, s, (x) => {
    swingPanels(x, s, 13, 0.08, 0.1);
    const wind = s.loose, flap = wind * 0.1 * wave(t, 3);
    const low = clearLean(s.hips[1] + 0.8, 15);
    x.set('capeA', [Math.min(-0.16 - 0.75 * wind - s.pelvis[0] * 0.5, -low - s.pelvis[0]), 0, 0]);
    x.set('capeB', [Math.min(0, -0.06 - 0.35 * wind + flap), 0, 0]);
    x.set('plumeA', [-0.2 * wind, 0, 0]);
    x.set('plumeB', [-0.1 - 0.5 * wind + flap, 0, 0]);
    x.set('plumeC', [0.05 - 0.4 * wind + flap, 0, 0]);
    // The tassel hangs straight down whatever the spear does.
    x.set('tassel', [-s.aim[0] * 0.8 - 0.5 * wind - 0.9 * clearLean(s.hips[1] - 1, 11), 0, 0]);
  }),
  hitboxes: [
    { id: 'head', bone: 'head', at: c(0, 4.8, 0), half: c(5.6, 6.2, 5.6) },
    { id: 'chest', bone: 'chest', at: c(0, 5.6, 0), half: c(7.4, 6.4, 5.4) },
    { id: 'hips', bone: 'lift', at: c(0, -3.5, 0), half: c(6.8, 6.6, 5.2) },
    ...SIDES.flatMap(([id, side]) => [
      { id: `arm${id}`, bone: `arm${id}`, at: c(side * 1.4, -1, 0), half: c(5, 6.2, 4.8) },
      { id: `fore${id}`, bone: `fore${id}`, at: c(0, -4, 0), half: c(3.2, 5.4, 3.4) },
      { id: `thigh${id}`, bone: `thigh${id}`, at: c(0, -3.6, 0), half: c(3, 5, 3) },
      { id: `shin${id}`, bone: `shin${id}`, at: c(0, -4, -0.8), half: c(3, 6, 4) },
    ]),
  ],
  strikes: [
    { id: 'spear_point', bone: 'weapon', at: c(0, 0, -31), half: c(2.4, 3.6, 9), clip: 'thrust_lunge', from: 0.41, to: 0.52 },
    { id: 'crescent', bone: 'weapon', at: c(0, -2, -26), half: c(2.4, 7, 14), clip: 'sweeping_halberd', from: 0.43, to: 0.55 },
    { id: 'slam', bone: 'weapon', at: c(0, -2, -26), half: c(3, 7, 14), clip: 'jump_slam', from: 0.49, to: 0.62 },
  ],
  weakPoints: [
    { id: 'spirit_jade', bone: 'chest', at: c(0, 6, 5.5), radius: 0.2, openIn: ['thrust_lunge', 'sweeping_halberd', 'jump_slam', 'stagger'] },
    { id: 'visor', bone: 'head', at: c(0, 3, -4.5), radius: 0.17, openIn: ['stagger'] },
  ],
  scale: 0.93,
  budget: 5500,
  glowBudget: 3,
});
