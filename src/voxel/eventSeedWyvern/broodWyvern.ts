/** Broodmother Flame Wyvern: horned, obsidian-scaled, with the fire showing through wherever the plates part. */
import { hash, type BoneDef, type Sculpt, type Tone } from '../entities/schema';
import { EYE_AMBER, INK } from '../entities/palette';
import type { WyvernDef } from './creature';
import { skeleton, tube, type Frame, type HideTones, type Slice } from './frame';
import { wyvernMotion } from './motion';
import {
  CRIMSON_WEB, CRIMSON_WEB_DARK, CRIMSON_WEB_EDGE, EMBER, EMBER_DEEP, FIRE, FIRE_HOT, FIRE_RED, GUM, OBSIDIAN, OBSIDIAN_DARK, OBSIDIAN_LIGHT, PLATE, PLATE_SEAM, TALON, TALON_DARK,
} from './tones';

const T: HideTones = { base: OBSIDIAN, dark: OBSIDIAN_DARK, light: OBSIDIAN_LIGHT, belly: PLATE, seam: PLATE_SEAM, spine: TALON };
const LEGS = { thigh: 13, shin: 13, hock: 8, sole: 3, toe: 9 };
const TAIL: readonly (readonly [Slice, Slice])[] = [[[12, 11, 0], [12, 11, 0]], [[10, 9, 0], [10, 9, 0]], [[8, 7, 0], [8, 7, 0]], [[6, 5, 0], [6, 5, 0]], [[4, 4, 0], [4, 4, 0]]];
const TAIL_STEP = [11, 12, 12, 12, 11];

/** A horn on both sides of x = 0: one block per point, each `w` cells thick, paler towards the tip. */
function horn(s: Sculpt, blocks: readonly (readonly [x: number, y: number, z: number, w: number, long: number])[]): void {
  blocks.forEach(([x, y, z, w, long], i) => s.pair(x, x + w - 1, y, y + w - 1, z, z + long - 1, i === blocks.length - 1 ? TALON : i > 0 ? 0xc9b48c : 0x8d7658));
}

function head(s: Sculpt): void {
  const scale = (_x: number, y: number, _z: number): number => (y === 3 ? OBSIDIAN_LIGHT : OBSIDIAN);
  // Broad skull, a deep muzzle that steps down to the nose.
  s.rc(12, 0, 8, -7, 3, 2, scale, 'z').c(8, 9, 9, -6, 2, OBSIDIAN_DARK);
  s.rc(10, 0, 6, -13, -8, 1, scale, 'z').rc(8, 0, 5, -18, -14, 1, scale, 'z').c(6, 0, 4, -20, -19, OBSIDIAN).c(4, 0, 2, -21, -21, OBSIDIAN_DARK);
  s.c(4, 7, 7, -13, -8, OBSIDIAN_DARK).c(2, 6, 7, -18, -14, OBSIDIAN_DARK).c(2, 5, 7, -20, -19, TALON).c(2, 8, 8, -19, -19, TALON);
  s.pair(2, 2, 4, 4, -20, -19, INK);
  // Brow shelf with the eye burning under it.
  s.pair(4, 6, 7, 8, -11, -5, OBSIDIAN_DARK).pair(5, 5, 5, 6, -10, -8, EYE_AMBER);
  // Lit seams behind the jaw.
  s.pair(6, 6, 5, 5, -3, 1, EMBER_DEEP);
  // Teeth down the lip, two long ones in front.
  for (const [x, z, n] of [[2, -20, 1], [3, -18, 3], [4, -13, 2]]) s.pair(x, x, -n, -1, z, z, TALON);
  // The crown: two great horns back and up, two below, a row of spikes at the jaw hinge.
  horn(s, [[2, 8, -2, 4, 5], [4, 10, 3, 4, 5], [6, 13, 7, 3, 6], [6, 16, 10, 2, 5], [5, 18, 12, 2, 5]]);
  horn(s, [[5, 5, 2, 3, 5], [7, 6, 6, 2, 6]]);
  s.c(2, 10, 12, -3, -1, TALON).c(2, 10, 13, 1, 2, TALON);
}
function jaw(s: Sculpt): void {
  s.c(10, -3, -1, -12, -1, OBSIDIAN_DARK).c(8, -3, -1, -17, -13, OBSIDIAN_DARK).c(4, -3, -1, -19, -18, OBSIDIAN_DARK).c(12, -3, 1, -3, 2, OBSIDIAN);
  s.c(6, -4, -4, -15, -3, PLATE).c(6, -1, -1, -16, -4, GUM).c(4, 0, 0, -13, -3, EMBER_DEEP);
  for (const [x, z, n] of [[1, -19, 2], [3, -14, 2]]) s.pair(x, x, 0, n - 1, z, z, TALON);
  s.pair(1, 1, -6, -5, -15, -12, TALON);
}

function foot(s: Sculpt): void {
  s.c(6, -3, 1, -3, 3, OBSIDIAN).c(4, 2, 2, -2, 2, OBSIDIAN_DARK);
  for (const [x, z] of [[-5, -6], [-1, -8], [3, -6]] as const) {
    s.box(x, x + 1, -3, -1, z, -3, OBSIDIAN_DARK);
    s.box(x, x + 1, -3, -2, z - 2, z - 1, TALON).box(x, x, -3, -3, z - 4, z - 3, TALON);
  }
  s.c(2, -3, -1, 4, 6, OBSIDIAN_DARK).c(2, -3, -2, 7, 8, TALON);
}

/** Flame: a core `half` cells across, wrapped in tongues of uneven length that lick out past it. */
const flame = (len: number, half: number, tongues: number, out: number, seed: number, core: Tone, rim: Tone) => (s: Sculpt): void => {
  s.box(-half, half - 1, -half, half - 1, -len, 0, core);
  for (let i = 0; i < tongues; i++) {
    const a = ((i + 0.6 * hash(i, 1, 0, seed)) / tongues) * Math.PI * 2, w = 2 + (i % 2), x = Math.round(Math.cos(a) * out), y = Math.round(Math.sin(a) * out);
    const from = Math.round(len * 0.45 * hash(i, 2, 0, seed)), to = Math.round(len * (0.75 + 0.75 * hash(i, 3, 0, seed)));
    s.box(x - w, x + w - 1, y - w, y + w - 1, -to, -from, rim);
  }
};
const FIRE_BONES: BoneDef[] = [
  { id: 'fire1', parent: 'head', at: [0, 0, -1], scale: [0.93, 0.93, 1], rest: [-0.16, 0, 0], motion: { sway: [0.02, 0.02, 0], freq: 5 }, sculpt: flame(16, 2, 3, 2, 61, FIRE_HOT, FIRE) },
  { id: 'fire2', parent: 'fire1', at: [0, 0, -0.8], rest: [0, 0, 0.5], motion: { sway: [0.03, 0.03, 0.2], freq: 4, phase: 1 }, sculpt: flame(18, 4, 6, 5, 62, FIRE_HOT, FIRE) },
  { id: 'fire3', parent: 'fire2', at: [0, 0, -0.85], rest: [0.05, 0, 0.6], motion: { sway: [0.04, 0.04, 0.3], freq: 3, phase: 2 }, sculpt: flame(15, 3, 7, 7, 65, FIRE, FIRE_RED) },
];

const frame: Frame = {
  legs: LEGS,
  hip: 7,
  chest: [1, -7], neck: [3, -15], neckStep: 10,
  wing: [6, 6, -8],
  tail: [1, 9], tailStep: TAIL_STEP,
  jaw: [0, -2],
  wingShape: { arm: 13, fore: 17, fingers: [28, 30, 28, 25], scallop: 5, thick: 3, grain: 2, bone: OBSIDIAN_DARK, web: CRIMSON_WEB, root: CRIMSON_WEB_DARK, edge: CRIMSON_WEB_EDGE, claw: TALON, vein: EMBER_DEEP },
  sculpt: {
    hips: (s) => tube(s, -10, 10, [[14, 14, 1], [14, 14, 1]], T, { seed: 32, spines: 3, lap: 5 }),
    chest: (s) => {
      tube(s, -17, 3, [[14, 15, 2], [18, 18, 1], [16, 17, 1]], T, { seed: 33, spines: 4, lap: 5 });
      // The furnace: the breast plates have burnt thin, and cracks run up from them between the scales.
      s.dye((x, y, z, color) => (color === PLATE && z >= -14 && z <= -6 && x >= -3 && x <= 2 ? (z >= -12 && z <= -8 && x >= -2 && x <= 1 ? EMBER : EMBER_DEEP) : null));
      const { min, max } = s.bounds();
      for (const [y, z] of [[-2, -10], [-1, -10], [0, -10], [0, -9], [1, -9], [-2, -5], [-1, -5]]) for (const from of [min[0], max[0]]) {
        for (let x = from; x !== 0; x -= Math.sign(from)) if (s.has(x, y, z)) { s.set(x, y, z, EMBER_DEEP); break; }
      }
      // Shoulder plates.
      s.pair(7, 9, 5, 9, -12, -4, OBSIDIAN_DARK);
    },
    neck: (i) => (s) => {
      tube(s, -11, 3, i === 1 ? [[12, 12, 0], [12, 12, 0]] : i === 2 ? [[10, 10, 0], [10, 10, 0]] : [[8, 9, 0], [8, 9, 0]], T, { seed: 33 + i, spines: 3, lap: 5, belly: 0.5 });
      // The throat glows where the fire goes up.
      s.dye((x, _y, z, color) => (i < 3 && color === PLATE && x >= -1 && x <= 0 ? EMBER_DEEP : null));
    },
    head, jaw,
    tail: (i) => (s) => {
      tube(s, -2, TAIL_STEP[i - 1], TAIL[i - 1], T, { seed: 40 + i, spines: i < 3 ? 3 : 2, lap: 5, belly: 0.5 });
      if (i < 5) return;
      // A mace of horn with a coal in it.
      s.rc(6, -3, 2, 11, 16, 1, TALON_DARK, 'z').c(2, -1, 0, 17, 21, TALON).pair(3, 4, -1, 0, 12, 13, TALON).c(2, 3, 4, 12, 13, TALON).c(2, -5, -4, 12, 13, TALON).pair(2, 2, 1, 1, 13, 14, EMBER);
    },
    thigh: (s) => {
      s.rc(8, -13, 3, -5, 4, 2, OBSIDIAN, 'y').rc(10, -7, 4, -6, 5, 2, OBSIDIAN, 'y');
      s.c(4, -3, -2, -7, -7, TALON);
    },
    shin: (s) => { s.rc(6, -5, 2, -4, 3, 1, OBSIDIAN, 'y').c(4, -13, -6, -2, 1, OBSIDIAN).c(4, -3, 2, -5, -5, OBSIDIAN_DARK).c(2, 1, 4, -6, -6, TALON); },
    hock: (s) => { s.c(4, -8, 2, -2, 1, OBSIDIAN_DARK).c(2, 0, 2, 2, 4, TALON); },
    foot,
  },
  extra: FIRE_BONES,
};

const dim = (...v: number[]): [number, number, number] => v.map((q) => q / 16) as [number, number, number];

export const BROOD_WYVERN: WyvernDef = {
  id: 'brood_wyvern',
  name: 'Broodmother Flame Wyvern',
  category: 'beast',
  family: 'quadruped',
  gait: { leg: 0, thigh: 1, swing: 0, speed: 5 },
  bones: skeleton(frame),
  sockets: [
    { id: 'core', bone: 'chest', at: dim(0, -7, -10) },
    { id: 'head', bone: 'head', at: dim(0, 4, -3) },
    { id: 'muzzle', bone: 'head', at: dim(0, 0, -20) },
    { id: 'tailTip', bone: 'tail5', at: dim(0, 0, 20) },
    { id: 'talonL', bone: 'footL', at: dim(0, -2, -10) }, { id: 'talonR', bone: 'footR', at: dim(0, -2, -10) },
    { id: 'wingTipL', bone: 'fingerL1', at: dim(-28, 0, 0) }, { id: 'wingTipR', bone: 'fingerR1', at: dim(28, 0, 0) },
  ],
  lights: [{ socket: 'core', color: 0xff7a34, intensity: 2, distance: 6 }],
  clips: {
    perch: { seconds: 5, loop: true, base: 'perch' }, hover: { seconds: 2.5, loop: true, base: 'hover' },
    wing_gust: { seconds: 2.2, loop: false, base: 'hover', hitAt: 0.5 }, fire_breath: { seconds: 3.6, loop: false, base: 'perch', hitAt: 0.42 },
    claw_rake: { seconds: 2, loop: false, base: 'hover', hitAt: 0.36 }, stagger: { seconds: 3.6, loop: false, base: 'perch' },
  },
  animate: wyvernMotion({ legs: LEGS, beat: 0.8, clearance: 10, hover: { air: 20 } }),
  hitboxes: [
    { id: 'chest', bone: 'chest', at: dim(0, 2, -7), half: dim(10.5, 11.5, 12) },
    { id: 'hips', bone: 'hips', at: dim(0, 1.5, 0), half: dim(8, 9.5, 11.5) },
    { id: 'neckLow', bone: 'neck1', at: dim(0, 1, -4), half: dim(6.5, 8, 8) },
    { id: 'neckHigh', bone: 'neck3', at: dim(0, 1, -4), half: dim(5, 7, 12) },
    { id: 'head', bone: 'head', at: dim(0, 5, -4), half: dim(10.5, 10, 18) },
    { id: 'tailRoot', bone: 'tail2', at: dim(0, 0.5, 0), half: dim(6, 6.5, 14) },
    { id: 'tailTip', bone: 'tail4', at: dim(0, 0.5, 11), half: dim(6.5, 6.5, 18) },
    ...(['L', 'R'] as const).flatMap((id) => {
      const s = id === 'R' ? 1 : -1;
      return [
        { id: `thigh${id}`, bone: `thigh${id}`, at: dim(0, -4.5, -1), half: dim(5.5, 9, 7) },
        { id: `shin${id}`, bone: `shin${id}`, at: dim(0, -5, -1), half: dim(3.5, 9, 5) },
        { id: `foot${id}`, bone: `foot${id}`, at: dim(0, 2, -1.5), half: dim(5.5, 5.5, 10.5) },
        { id: `wingArm${id}`, bone: `fore${id}`, at: dim(s * 4, 1, 9), half: dim(17, 3, 17) },
        { id: `wingHand${id}`, bone: `finger${id}2`, at: dim(s * 14, 0, 3), half: dim(17, 3, 17) },
      ];
    }),
  ],
  weakPoints: [
    { id: 'furnace', bone: 'chest', at: dim(0, -7, -10), radius: 0.34, openIn: ['wing_gust', 'claw_rake', 'stagger'] },
    { id: 'gullet', bone: 'head', at: dim(0, -1, -9), radius: 0.3, openIn: ['fire_breath', 'stagger'] },
  ],
  effects: [{ bones: FIRE_BONES.map((b) => b.id), clip: 'fire_breath', from: 0.42, to: 0.8 }],
  wingspan: 6.4,
  scale: 0.802,
  budget: 11000,
  glowBudget: { body: 5, effects: 26 },
};
