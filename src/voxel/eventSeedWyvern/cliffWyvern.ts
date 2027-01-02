/** Young Cliff Wyvern: lean, quick and sandy-bellied, with a barbed tail it uses like a flail. */
import type { Sculpt } from '../entities/schema';
import { EYE_AMBER, INK } from '../entities/palette';
import type { WyvernDef } from './creature';
import { skeleton, tube, type Frame, type HideTones, type Slice } from './frame';
import { wyvernMotion } from './motion';
import { AMBER_WEB, AMBER_WEB_DARK, AMBER_WEB_EDGE, BELLY, BELLY_SEAM, EMBER_DEEP, GUM, HIDE, HIDE_DARK, HIDE_LIGHT, TALON } from './tones';

const T: HideTones = { base: HIDE, dark: HIDE_DARK, light: HIDE_LIGHT, belly: BELLY, seam: BELLY_SEAM, spine: TALON };
const LEGS = { thigh: 8, shin: 8, hock: 5, sole: 2, toe: 5 };

const TAIL: readonly (readonly [Slice, Slice])[] = [[[6, 6, 0], [6, 6, 0]], [[6, 5, 0], [6, 5, 0]], [[4, 4, 0], [4, 4, 0]], [[4, 3, 0], [4, 3, 0]], [[2, 2, 0], [2, 2, 0]]];
const TAIL_STEP = [7, 8, 8, 8, 8];

function head(s: Sculpt): void {
  // Skull, then a long narrow muzzle with a hooked tip.
  s.rc(6, 0, 5, -5, 2, 1, (_x, y) => (y === 5 ? HIDE_DARK : HIDE), 'z');
  s.rc(4, 0, 3, -10, -6, 1, HIDE, 'x').c(4, 0, 0, -10, -6, HIDE_LIGHT).c(4, 0, 2, -11, -11, HIDE_DARK).c(2, -1, 0, -12, -12, TALON);
  s.pair(1, 1, 3, 3, -10, -10, INK);
  // Eye under a raised brow.
  s.pair(3, 3, 3, 3, -5, -4, EYE_AMBER).pair(3, 3, 4, 5, -6, -2, HIDE_DARK);
  // Teeth along the lip.
  s.pair(1, 1, -1, -1, -9, -9, TALON).pair(1, 1, -1, -1, -7, -7, TALON).pair(2, 2, -1, -1, -5, -5, TALON);
  // Swept horns, cheek frills, a small crest.
  s.pair(2, 2, 5, 6, 1, 3, TALON).pair(2, 2, 6, 7, 4, 6, TALON).pair(2, 2, 7, 7, 7, 8, TALON);
  s.pair(3, 3, 1, 2, 2, 4, HIDE_DARK).pair(4, 4, 1, 1, 4, 6, HIDE_LIGHT);
  s.c(2, 6, 7, -3, -2, AMBER_WEB).c(2, 6, 8, -1, 1, AMBER_WEB);
}
function jaw(s: Sculpt): void {
  s.c(4, -2, -1, -9, -1, BELLY).c(4, -1, -1, -8, -2, GUM).c(2, -2, -1, -10, -10, BELLY).c(6, -2, 0, -2, 1, HIDE).c(2, 0, 0, -7, -2, GUM).pair(1, 1, 0, 0, -9, -9, TALON).pair(0, 0, -3, -3, -7, -6, BELLY_SEAM);
}

function foot(s: Sculpt): void {
  s.c(4, -2, 1, -2, 2, HIDE);
  for (const [x, z] of [[-3, -4], [-1, -5], [2, -4]] as const) s.box(x, x + (x === -1 ? 1 : 0), -2, -1, z, -2, HIDE_DARK).box(x, x + (x === -1 ? 1 : 0), -2, -2, z - 2, z - 1, TALON);
  s.c(2, -2, -1, 3, 4, TALON);
}

const frame: Frame = {
  legs: LEGS,
  hip: 4,
  chest: [1, -4], neck: [2, -9], neckStep: 6,
  wing: [3.5, 3.5, -5],
  tail: [1, 5], tailStep: TAIL_STEP,
  jaw: [0, -1],
  wingShape: { arm: 8, fore: 9, fingers: [15, 17, 16, 14], scallop: 3, thick: 2, grain: 1, bone: HIDE_DARK, web: AMBER_WEB, root: AMBER_WEB_DARK, edge: AMBER_WEB_EDGE, claw: TALON },
  sculpt: {
    hips: (s) => tube(s, -6, 6, [[8, 9, 1], [8, 9, 1]], T, { seed: 32, spines: 1, bars: 0.5 }),
    chest: (s) => {
      tube(s, -10, 2, [[8, 9, 1], [10, 10, 1]], T, { seed: 33, spines: 2, bars: 0.4 });
      // The crop: thin skin over the fire it has not learnt to throw yet.
      s.dye((x, y, z, color) => (color === BELLY && z >= -8 && z <= -5 && x >= -2 && x <= 1 ? EMBER_DEEP : null));
    },
    neck: (i) => (s) => tube(s, -7, 2, i === 1 ? [[6, 7, 0], [6, 7, 0]] : i === 2 ? [[6, 6, 0], [6, 6, 0]] : [[4, 5, 0], [4, 5, 0]], T, { seed: 33 + i, bars: 0.4, spines: 1, belly: 0.5 }),
    head, jaw,
    tail: (i) => (s) => {
      tube(s, -1, TAIL_STEP[i - 1], TAIL[i - 1], T, { seed: 40 + i, spines: i < 5 ? 1 : 0, belly: 0.5 });
      if (i < 5) return;
      // The barb: a spade of bone with two back-swept hooks.
      s.c(2, -1, 0, 9, 14, TALON).c(4, -1, 0, 9, 11, TALON).pair(2, 3, -1, 0, 8, 9, TALON).pair(4, 4, -1, 0, 6, 8, TALON).c(2, 1, 2, 8, 10, TALON);
    },
    thigh: (s) => { s.rc(4, -8, 2, -3, 2, 1, HIDE, 'y').rc(6, -4, 2, -3, 3, 1, HIDE, 'y'); },
    shin: (s) => { s.rc(4, -3, 1, -2, 1, 1, HIDE, 'y').c(2, -8, -4, -1, 1, HIDE).c(2, 0, 1, -3, -3, HIDE_LIGHT); },
    hock: (s) => { s.c(2, -5, 1, -1, 0, HIDE_DARK).c(2, 0, 1, 1, 2, TALON); },
    foot,
  },
};

const dim = (...v: number[]): [number, number, number] => v.map((q) => q / 16) as [number, number, number];

export const CLIFF_WYVERN: WyvernDef = {
  id: 'cliff_wyvern',
  name: 'Young Cliff Wyvern',
  category: 'beast',
  family: 'quadruped',
  gait: { leg: 0, thigh: 1, swing: 0, speed: 6 },
  bones: skeleton(frame),
  sockets: [
    { id: 'core', bone: 'chest', at: dim(0, -3, -7) },
    { id: 'head', bone: 'head', at: dim(0, 3, -2) },
    { id: 'muzzle', bone: 'head', at: dim(0, 0, -12) },
    { id: 'tailTip', bone: 'tail5', at: dim(0, 0, 15) },
    { id: 'talonL', bone: 'footL', at: dim(0, -1, -6) }, { id: 'talonR', bone: 'footR', at: dim(0, -1, -6) },
    { id: 'wingTipL', bone: 'fingerL1', at: dim(-15, 0, 0) }, { id: 'wingTipR', bone: 'fingerR1', at: dim(15, 0, 0) },
  ],
  clips: {
    perch: { seconds: 4, loop: true, base: 'perch' }, hover: { seconds: 2, loop: true, base: 'hover' },
    dive_swoop: { seconds: 2, loop: false, base: 'hover', hitAt: 0.68 }, tail_whip: { seconds: 1.4, loop: false, base: 'perch', hitAt: 0.56 }, stagger: { seconds: 2.6, loop: false, base: 'perch' },
  },
  animate: wyvernMotion({ legs: LEGS, beat: 1.5, clearance: 6 }),
  hitboxes: [
    { id: 'chest', bone: 'chest', at: dim(0, 1, -4), half: dim(5.5, 6.5, 7.5) },
    { id: 'hips', bone: 'hips', at: dim(0, 1, 0), half: dim(4.5, 5.5, 7.5) },
    { id: 'neck', bone: 'neck2', at: dim(0, 0.5, -2.5), half: dim(3.5, 4.5, 8) },
    { id: 'head', bone: 'head', at: dim(0, 2.5, -2.5), half: dim(5, 6, 11.5) },
    { id: 'tailRoot', bone: 'tail2', at: dim(0, 0, 0), half: dim(3.5, 4, 9) },
    { id: 'tailTip', bone: 'tail4', at: dim(0, 0, 7), half: dim(4, 3.5, 11) },
    ...(['L', 'R'] as const).flatMap((id) => {
      const s = id === 'R' ? 1 : -1;
      return [
        { id: `thigh${id}`, bone: `thigh${id}`, at: dim(0, -3, 0), half: dim(3.5, 6, 4.5) },
        { id: `shin${id}`, bone: `shin${id}`, at: dim(0, -3.5, 0), half: dim(2.5, 5.5, 3.5) },
        { id: `foot${id}`, bone: `foot${id}`, at: dim(0, 1, -1), half: dim(3.5, 4, 6.5) },
        { id: `wingArm${id}`, bone: `fore${id}`, at: dim(s * 3, 0.5, 6), half: dim(11, 2, 11) },
        { id: `wingHand${id}`, bone: `finger${id}2`, at: dim(s * 9, 0, 2), half: dim(11, 2, 11) },
      ];
    }),
  ],
  weakPoints: [
    { id: 'crop', bone: 'chest', at: dim(0, -3.5, -7), radius: 0.2, openIn: ['hover', 'dive_swoop', 'stagger'] },
    { id: 'tail_root', bone: 'tail1', at: dim(0, 0, 3), radius: 0.19, openIn: ['tail_whip', 'stagger'] },
  ],
  effects: [],
  wingspan: 3.6,
  scale: 0.793,
  budget: 6000,
  glowBudget: { body: 1, effects: 1 },
};
