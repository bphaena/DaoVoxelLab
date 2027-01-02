/** Homing pigeon: a blue-bar bird, 0.9 across the wings, with a red message tube on its right leg. */
import { CELL, type BoneDef, type Sculpt } from '../entities/schema';
import { GOLD, GOLD_LIGHT } from '../entities/palette';
import { FLYING, wave, type AddPose, type CarrierDef, type Frame } from './carrier';

const GREY = 0xa3adba;
const GREY_LIGHT = 0xc6cdd6;
const GREY_DARK = 0x6c7686;
const BAR = 0x2f343e;
const HOOD = 0x525c6d;
const WHITE = 0xf5f5f1;
const GREEN = 0x3f8f78;
const PLUM = 0x8a5a94;
const FOOT = 0xd8553f;
const EYE = 0xf08a28;
const SCROLL = 0xd02a26;
const PAPER = 0xf3e6c4;

/** Height of the body's middle over the ground when it stands. */
const PIVOT = 4.5 * CELL;
const SIDES = [['L', -1], ['R', 1]] as const;
const c = (n: number): number => n * CELL;

/** Wing upside: pale coverts, two dark bars, dark ends to the flight feathers. */
const feather = (z: number, tip: boolean): number => (z === 0 ? GREY_DARK : z === 2 || z === 4 ? BAR : tip ? GREY_DARK : z === 5 ? GREY : GREY_LIGHT);

function inner(s: Sculpt, side: number): void {
  for (let i = 0; i < 3; i++) for (let z = 0; z <= 5; z++) s.set(side > 0 ? i : -1 - i, 0, z, feather(z, false));
}
/** The hand sweeps back to three parted fingers. */
function outer(s: Sculpt, side: number): void {
  const ends = [[0, 5], [1, 5], [1, 3]] as const;
  ends.forEach(([z0, z1], i) => { for (let z = z0; z <= z1; z++) s.set(side > 0 ? i : -1 - i, 0, z, i === 2 || z >= 4 ? BAR : z === z0 ? GREY_DARK : feather(z, true)); });
}

const bones: readonly BoneDef[] = [
  {
    id: 'flight', at: [0, PIVOT, 0],
    sculpt: (s) => {
      // Deep breast, tapering to the tail; white rump.
      s.rc(4, -2, 1, -4, 1, 1, GREY).c(2, -1, 1, 2, 3, GREY).pair(1, 1, 0, 1, 2, 2, GREY);
      s.dye((_x, y, z) => (z >= 2 && y >= 0 ? WHITE : z <= -3 ? (y >= 1 ? GREEN : PLUM) : y <= -2 ? GREY_LIGHT : null));
    },
  },
  {
    id: 'neck', parent: 'flight', at: [0, c(1), c(-3)], odd: 'x', scale: [0.96, 1, 1],
    sculpt: (s) => { s.c(3, -1, 1, -1, 1, GREEN); },
  },
  {
    id: 'head', parent: 'neck', at: [0, c(1.6), c(0.2)], odd: 'x', scale: [0.86, 0.86, 0.86],
    sculpt: (s) => {
      s.c(3, 0, 2, -2, 0, HOOD).c(1, 0, 0, -4, -3, (_x, _y, z) => (z === -3 ? WHITE : BAR));
      s.pair(1, 1, 1, 1, -1, -1, EYE);
    },
  },
  ...SIDES.flatMap(([id, side]): BoneDef[] => [
    { id: `arm${id}`, parent: 'flight', at: [c(side * 1.5), c(0.6), c(-3)], sculpt: (s) => inner(s, side) },
    { id: `hand${id}`, parent: `arm${id}`, at: [c(side * 3), 0, 0], scale: [1, 0.9, 1], sculpt: (s) => outer(s, side) },
  ]),
  {
    // Wings shut: shown instead of the open ones while it sits.
    id: 'folded', parent: 'flight', at: [0, 0, 0],
    sculpt: (s) => {
      s.pair(2, 2, -1, 1, -2, 2, GREY_LIGHT).pair(2, 2, 0, 1, 3, 4, GREY_DARK).pair(1, 1, 1, 1, 3, 5, BAR).pair(2, 2, 1, 1, -3, -3, GREY_DARK);
      for (const z of [0, 2]) s.pair(2, 2, -1, 1, z, z, BAR);
    },
  },
  { id: 'tail', parent: 'flight', at: [0, c(0.2), c(3)], sculpt: (s) => { s.c(2, 0, 0, 0, 5, (_x, _y, z) => (z === 4 ? BAR : z === 5 ? GREY_LIGHT : GREY_DARK)); } },
  ...SIDES.map(([id, side]): BoneDef => ({
    id: `fan${id}`, parent: 'tail', at: [c(side * 0.6), c(-0.3), 0],
    sculpt: (s) => { s.box(side > 0 ? 0 : -2, side > 0 ? 1 : -1, 0, 0, 0, 4, (_x, _y, z) => (z === 3 ? BAR : z === 4 ? GREY_LIGHT : GREY)); },
  })),
  ...SIDES.flatMap(([id, side]): BoneDef[] => [
    { id: `leg${id}`, parent: 'flight', at: [c(side * 1.1), c(-1.5), c(-0.5)], odd: 'xz', sculpt: (s) => { s.box(0, 0, -2, 0, 0, 0, FOOT); } },
    { id: `foot${id}`, parent: `leg${id}`, at: [0, c(-2), 0], odd: 'xz', scale: [1.02, 1, 1], sculpt: (s) => { s.box(0, 0, -1, -1, -2, 1, FOOT).pair(1, 1, -1, -1, -2, -2, FOOT); } },
  ]),
  {
    // A capped tube with the paper showing at its mouth.
    id: 'scroll', parent: 'legR', at: [c(1.4), c(-0.9), c(0.3)],
    sculpt: (s) => { s.c(2, -1, 0, -2, 1, SCROLL).c(2, -1, 0, 2, 2, GOLD).c(2, -1, 0, -3, -3, GOLD_LIGHT).decal('-z', 0, -1, ['pp', 'pp'], { p: PAPER }); },
  },
];

function wings(add: AddPose, lift: number, tip: number, sweep = 0, tipSweep = 0, pitch = 0): void {
  for (const [id, side] of SIDES) {
    add(`arm${id}`, pitch, -side * sweep, side * lift);
    add(`hand${id}`, 0, -side * tipSweep, side * tip);
  }
}
/** Legs drawn up under the tail, toes trailing; the tube lies level below the belly. */
const tuck = (add: AddPose): void => { for (const [id] of SIDES) { add(`leg${id}`, -1.5, 0, 0, 0, 0.5); add(`foot${id}`, -1.1); } add('scroll', 1.5, 0, 0, -0.9, 0, -2); };
const fan = (add: AddPose, a: number): void => { for (const [id, side] of SIDES) add(`fan${id}`, 0, side * a); };

function animate({ t, clip, k }: Frame, add: AddPose): void {
  if (clip === 'perch') {
    // Sits up, looks about in quick turns, and every so often bobs.
    const look = Math.sign(wave(t, 0.23)) * Math.min(1, Math.abs(wave(t, 0.23)) * 4), bob = Math.max(0, wave(t, 0.5)) ** 6;
    add('flight', 0.3 - 0.05 * bob);
    for (const [id] of SIDES) add(`leg${id}`, -0.3 + 0.05 * bob);
    add('neck', -0.2 - 0.3 * bob, 0, 0, 0, 0, -0.5 * bob);
    add('head', -0.15 + 0.2 * bob, 0.55 * look);
    add('tail', -0.14 + 0.02 * wave(t, 0.5));
    return;
  }
  // In the air the head reaches forward.
  add('neck', -0.4, 0, 0, 0, -0.5, -0.5);
  add('head', 0.4, 0, 0, 0, -0.2, -0.5);
  if (clip === 'glide') {
    const sway = wave(t, 0.35);
    add('flight', -0.04 + 0.03 * sway, 0, 0.07 * sway, 0, 0.3 * wave(t, 0.35, 1));
    wings(add, 0.16 + 0.03 * sway, -0.1, -0.08, 0.16);
    tuck(add);
    fan(add, 0.2);
    return;
  }
  if (clip === 'wing_beat') {
    // Wings clap high, then drive down past the breast; the tips lag.
    const a = k * 2 * Math.PI, up = Math.cos(a), lag = Math.cos(a - 0.9);
    add('flight', 0.06 - 0.03 * up, 0, 0, 0, -0.7 * up);
    wings(add, 0.22 + 0.95 * up, 0.55 * lag - 0.1, 0.1 * up, 0.15 - 0.25 * up, 0.12 * Math.sin(a));
    tuck(add);
    fan(add, 0.14);
    add('tail', 0.05 * up);
    return;
  }
  // startled_flutter: reared up, tail spread as a brake, wings a blur, head jerking from side to side.
  const a = k * 4 * Math.PI, up = Math.cos(a), jerk = Math.sin(k * 2 * Math.PI);
  add('flight', 0.85 + 0.08 * up, 0.16 * jerk, 0.14 * jerk, 0, -0.6 * up);
  wings(add, 0.35 + 1.0 * up, 0.5 * Math.cos(a - 1), 0.2 + 0.25 * up, 0.1, 0.25 * Math.sin(a));
  add('neck', -0.2);
  add('head', -0.75, 0.5 * jerk);
  add('tail', -0.45);
  fan(add, 0.6);
  for (const [id, side] of SIDES) { add(`leg${id}`, -0.55 + 0.25 * side * jerk, 0, side * 0.2); add(`foot${id}`, -0.5); }
}

export const CARRIER_PIGEON: CarrierDef = {
  ...FLYING,
  id: 'carrier_pigeon',
  name: 'Homing Carrier Pigeon',
  bones,
  sockets: [{ id: 'scroll', bone: 'scroll', at: [0, 0, 0] }, { id: 'perch', at: [0, 0, 0] }],
  clips: {
    perch: { seconds: 4, loop: true },
    wing_beat: { seconds: 0.3, loop: true, speed: 9 },
    glide: { seconds: 2.8, loop: true, speed: 8 },
    startled_flutter: { seconds: 0.36, loop: true, speed: 2 },
  },
  animate,
  hides: ({ clip }) => (clip === 'perch' ? ['armL', 'armR'] : ['folded']),
  hitboxes: [
    { id: 'body', bone: 'flight', at: [0, 0, 0], half: [c(2.6), c(2.6), c(4.6)] },
    { id: 'head', bone: 'head', at: [0, c(1.5), c(-1)], half: [c(2), c(2), c(2.4)] },
    ...SIDES.map(([id, side]) => ({ id: `wing${id}`, bone: `arm${id}`, at: [c(side * 3), c(0.5), c(3)] as const, half: [c(3.2), c(1), c(3.2)] as const })),
    { id: 'scroll', bone: 'scroll', at: [0, 0, 0], half: [c(1.6), c(1.6), c(3)], load: true },
  ],
  load: 'scroll',
  budget: 5500,
  glowBudget: 0,
};
