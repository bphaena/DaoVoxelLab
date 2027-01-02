/** Jade Qilin: scaled steed with dragon's head, stag's antlers, and mane, tail and hooves of spirit fire. */
import type { BoneDef, Sculpt, Tone } from '../entities/schema';
import { quadrupedBones } from '../entities/catalog/quadruped';
import * as E from '../entities/palette';
import * as P from './palette';
import { FLYING, astrideSockets, wave, type AddPose, type FlightFrame, type MountDef, type RiderFit } from './schema';
import { flip, loft, stroke, type Point } from './shapes';

const LEG = 0.94;
/** Roll and pitch turn about the middle of the trunk. */
const PIVOT = 1.25;
const FEET = ['FL', 'FR', 'BL', 'BR'] as const;

/** Overlapping scales: a pale lip over a dark notch, staggered row by row. */
const scales = (_x: number, y: number, z: number): number => {
  const row = ((y % 6) + 6) % 6, n = ((z + (row >= 3 ? 2 : 0)) % 4 + 4) % 4;
  return row % 3 !== 1 ? P.SCALE : n === 0 ? P.SCALE_DARK : n === 2 ? P.SCALE_LIGHT : P.SCALE;
};

const SCROLL = ['.####.', '#....#', '#.##.#', '#.#..#', '#..##.', '.#....', '..####'];

function trunk(s: Sculpt): void {
  loft(s, [[-14, 3, 18, 26, 2], [-10, 5, 14, 27, 3], [-4, 5, 14, 25, 3], [2, 4, 16, 25, 3], [8, 5, 15, 26, 3], [12, 4, 17, 26, 3], [14, 3, 19, 25, 2]], scales);
  // Ribbed belly plates and a pale keel up the chest.
  s.dye((x, y, z) => (y <= 16 || (z <= -11 && Math.abs(x + 0.5) < 3) ? ((z <= -11 ? y : z) % 3 === 0 ? E.GOLD : P.PLATE) : null));
  // Spine ridge before and behind the saddle.
  for (const z of [-13, 10, 12]) s.c(2, 26, z < 0 ? 29 : 28, z, z, P.MANE_ROOT).c(2, 27, 27, z + 1, z + 1, P.MANE_ROOT);
  // Brocade saddle cloth, dyed in; then the seat, the cantle and the grab rail.
  s.dye((x, y, z) => {
    if (z < -8 || z > 4 || y < 18) return z >= -3 && z <= -2 && y >= 14 ? E.CRIMSON_DARK : null;
    if (z === -8 || z === 4 || y === 18) return E.GOLD;
    if (z === -7 || z === 3 || y === 19) return E.CRIMSON_DARK;
    return ((z + y) & 3) === 0 && y < 24 ? E.BROCADE : E.CRIMSON;
  });
  s.c(6, 26, 26, -5, 3, E.LEATHER).c(6, 26, 26, -5, -5, E.GOLD).c(6, 26, 26, 4, 4, E.GOLD).c(4, 27, 27, 4, 4, E.GOLD_LIGHT);
  s.c(6, 26, 27, -11, -10, E.GOLD).pair(3, 3, 26, 29, -11, -11, E.GOLD).c(8, 30, 30, -11, -11, E.CRIMSON).pair(4, 4, 30, 30, -11, -11, E.GOLD_LIGHT);
  for (const side of ['-x', '+x'] as const) s.decal(side, 9, 18, SCROLL, { '#': E.GOLD });
}

/** An arched, tapering neck in one piece, plates down the throat. Up is +y. */
function neck(s: Sculpt): void {
  for (let y = -6; y <= 13; y++) {
    const k = (y + 6) / 19, lean = Math.round(Math.sin(k * 2.2) * 2), half = Math.round(4 - k), front = -5 + Math.round(k * 1.6) - lean, back = 3 - Math.round(k * 1.2) - lean;
    s.round(-half, half - 1, y, y, front, back, 1, (x, yy, z) => (z <= front + 1 && Math.abs(x + 0.5) < half - 0.6 ? (yy % 3 === 0 ? E.GOLD : P.PLATE) : scales(x, yy, z)), 'y');
  }
  // Gold torque with a spirit-jade bead.
  s.tint(-5, 4, 1, 2, -9, 5, E.GOLD).c(2, 0, 2, -6, -6, E.GOLD).c(2, -1, 0, -7, -6, P.FLAME);
}

/** Flame locks along the nape. Each is a hooked stroke that pales towards its tip. */
function locks(s: Sculpt, roots: readonly (readonly [y: number, z: number, length: number])[], spread = 1.5): void {
  const tone = (k: number): Tone => (k < 0.4 ? P.MANE_ROOT : k < 0.72 ? P.MANE_MID : P.MANE_TIP);
  roots.forEach(([y, z, n], i) => {
    const x = ((i % 3) - 1) * spread;
    stroke(s, [[x * 0.4, y, z], [x, y + n * 0.1, z + n * 0.5], [x * 1.3, y + n * 0.5, z + n]], 2.4, 1, tone);
  });
}

const ANTLER: readonly Point[] = [[2, 4, 1], [3, 7, 3], [4.5, 9, 7], [4.5, 12, 10]];
const TINES: readonly (readonly Point[])[] = [[[3, 7, 3], [4.5, 10, 2]], [[4.5, 9, 7], [6.5, 11, 7]]];

function head(s: Sculpt): void {
  // Skull, cheeks, long dragon muzzle with flared nostrils.
  loft(s, [[-13, 3, -2, 1, 1], [-10, 3, -2, 1, 1], [-7, 3, -2, 2, 1], [-5, 4, -3, 4, 2], [0, 4, -4, 4, 2], [3, 3, -2, 3, 2]], (_x, y, z) => (z <= -11 ? P.SCALE_LIGHT : y <= -2 ? P.PLATE : z >= 1 ? P.SCALE_DARK : P.SCALE));
  s.pair(1, 2, 2, 2, -13, -11, P.SCALE_LIGHT).decal('-z', 0, 0, ['#..#'], { '#': E.INK });
  s.c(6, -3, -3, -12, -6, P.PLATE_SHADE).pair(2, 2, -3, -3, -12, -12, P.PLATE);
  // Gold blaze, heavy brows, ember eyes.
  s.c(2, 3, 3, -8, -5, E.GOLD).c(2, 2, 2, -12, -9, E.GOLD).c(2, 5, 5, -5, -3, E.GOLD);
  s.pair(3, 4, 3, 3, -6, -3, E.GOLD).pair(4, 4, 4, 4, -3, -1, E.GOLD).pair(3, 3, 1, 2, -6, -5, P.QILIN_EYE);
  // Ears, antlers, whiskers.
  for (const k of [1, -1]) {
    const at = (p: readonly Point[]): readonly Point[] => (k > 0 ? p : flip(p));
    stroke(s, at([[4, 3, 1], [6, 4, 3], [7, 4, 6]]), 2, 1, (q) => (q > 0.7 ? P.SCALE_LIGHT : P.SCALE));
    stroke(s, at(ANTLER), 2, 1, (q) => (q > 0.75 ? E.GOLD_LIGHT : E.GOLD));
    for (const tine of TINES) stroke(s, at(tine), 1, 1, () => E.GOLD_LIGHT);
    stroke(s, at([[3, 0, -12], [5.5, 0, -13], [7, -2, -11], [7.5, -5, -9]]), 1, 1, () => E.GOLD);
  }
}

const jaw = (s: Sculpt): void => {
  s.c(4, -2, -1, -9, 1, P.PLATE).c(4, -2, -1, -10, -9, P.SCALE_LIGHT);
  stroke(s, [[0, -2, -8], [0, -5, -7], [0, -8, -4]], 2, 1, (k) => (k < 0.45 ? P.MANE_ROOT : k < 0.75 ? P.MANE_MID : P.MANE_TIP));
};

/** Wisps that stream back off a fetlock. */
const hoofFire = (id: string, phase: number): BoneDef => ({
  id: `fire${id}`, parent: `knee${id}`, at: [0, -0.4, 0.06], motion: { sway: [0.18, 0.1, 0], freq: 1.3, phase },
  sculpt: (s) => {
    for (const k of [1, -1]) stroke(s, [[k * 1.5, 0, 0], [k * 2, 0.5, 3], [k * 2, 3, 6]], 1, 1, (q) => (q > 0.7 ? P.FLAME_PALE : P.FLAME));
    stroke(s, [[0, 0, -1], [0, 1, 5], [0, 4, 8]], 2, 1, (q) => (q < 0.5 ? P.MANE_MID : q > 0.8 ? P.FLAME_PALE : P.FLAME));
  },
});

const body = quadrupedBones({
  leg: LEG, thigh: 0.52, foreAt: [0.2, -0.56], hindAt: [0.19, 0.6],
  body: trunk,
  neckAt: [0, 1.5, -0.72], neckRest: [-0.62, 0, 0], neck,
  headAt: [0, 0.84, -0.12], headRest: [0.38, 0, 0], head,
  tailAt: [0, 1.52, 0.86], tailRest: [0.42, 0, 0], tailMotion: { sway: [0.05, 0.14, 0], freq: 0.4 },
  tail: (s) => { stroke(s, [[0, 0, -1], [0, 0, 9]], 3, 3, (k) => (k > 0.85 ? E.GOLD : P.SCALE)); },
  foreUpper: (s) => { s.c(4, -8, 3, -2, 2, scales).c(4, -2, 3, -3, 3, scales).pair(2, 2, -3, 2, -2, 2, P.SCALE).c(4, -8, -8, -2, 2, E.GOLD); },
  hindUpper: (s) => { s.c(4, -8, 4, -2, 3, scales).c(4, -4, 4, -3, 4, scales).pair(2, 2, -3, 3, -3, 3, P.SCALE).c(4, -8, -8, -2, 3, E.GOLD); },
  foreLower: (s) => { s.pair(0, 0, -5, 0, -1, 1, P.SCALE_DARK).c(4, -6, -5, -2, 1, E.GOLD).c(4, -7, -7, -2, 1, E.HORN_TIP); },
  extra: [
    { id: 'jaw', parent: 'head', at: [0, -0.2, -0.06], scale: [0.95, 1, 1], sculpt: jaw },
    { id: 'maneLow', parent: 'neck', at: [0, 0, 0.12], scale: [0.93, 1, 1], motion: { sway: [0.06, 0.07, 0], freq: 0.5 }, sculpt: (s) => locks(s, [[7, 0, 3], [8, 0, 4]], 1) },
    { id: 'maneHigh', parent: 'neck', at: [0, 0.38, 0.02], scale: [0.97, 1, 1], motion: { sway: [0.07, 0.09, 0], freq: 0.5, phase: -0.9 }, sculpt: (s) => locks(s, [[1, 0, 6], [3, -1, 7], [5, -1, 7], [7, -1, 8]], 2) },
    { id: 'crest', parent: 'head', at: [0, 0.18, 0.08], scale: [1.04, 1, 1], motion: { sway: [0.06, 0.05, 0], freq: 0.5, phase: -1.6 }, sculpt: (s) => locks(s, [[0, 0, 7], [1, -2, 9]], 1.5) },
    { id: 'tail2', parent: 'tail', at: [0, 0.02, 0.5], rest: [0.3, 0, 0], scale: [0.96, 1, 1], motion: { sway: [0.1, 0.16, 0], freq: 0.4, phase: -0.8 }, sculpt: (s) => locks(s, [[1, 0, 12], [0, 0, 15], [-1, 1, 13]], 2) },
    { id: 'tail3', parent: 'tail2', at: [0, 0.16, 0.5], rest: [0.35, 0, 0], scale: [0.91, 1, 1], motion: { sway: [0.14, 0.2, 0], freq: 0.4, phase: -1.6 }, sculpt: (s) => locks(s, [[0, 0, 10], [1, 0, 13]], 2) },
    ...FEET.map((f, i) => hoofFire(f, i * 1.7)),
  ],
});

const bones: readonly BoneDef[] = [
  { id: 'flight', at: [0, PIVOT, 0] },
  ...body.map((b) => (b.id === 'body' ? { ...b, parent: 'flight', at: [0, -PIVOT, 0] as const } : b.id === 'tail' ? { ...b, scale: [1.03, 1, 1] as const } : b)),
];

/** Hoof order of the gallop, as a share of the stride. */
const FALL = { BL: 0, BR: 0.12, FL: 0.48, FR: 0.62 } as const;

function animate({ t, clip, bank }: FlightFrame, add: AddPose): void {
  const stride = 1.55, s = (phase: number): number => wave(t, clip === 'cruise' ? stride : 0.45, phase);
  const turn = 0.16 * bank;
  if (clip === 'rear') {
    // Up on the hind legs: the trunk swings about the hips, which stay over the hooves.
    const pitch = 0.62 + 0.03 * s(0), hip = [LEG - PIVOT, 0.6];
    const y = hip[0] - (hip[0] * Math.cos(pitch) - hip[1] * Math.sin(pitch)), z = hip[1] - (hip[0] * Math.sin(pitch) + hip[1] * Math.cos(pitch));
    add('flight', pitch, turn, 0.3 * bank, 0, y, z);
    for (const k of ['BL', 'BR'] as const) add(`hip${k}`, -pitch);
    add('hipFL', 0.75 + 0.18 * s(0)); add('kneeFL', -1.75 - 0.15 * s(0.6));
    add('hipFR', 0.3 + 0.18 * s(1.5)); add('kneeFR', -1.3 - 0.15 * s(2.1));
    add('neck', -0.1); add('head', -0.3); add('jaw', -0.34);
    add('tail', -0.5); add('tail2', -0.1);
    return;
  }
  const dash = clip === 'sprint', run = clip === 'cruise';
  add('flight', dash ? -0.1 : run ? 0.09 * s(0.6) : 0, turn, 0.42 * bank, 0, dash ? 0 : (run ? 0.08 : 0.04) * s(0));
  for (const k of FEET) {
    const fore = k[0] === 'F', phase = Math.PI * 2 * FALL[k];
    if (run) {
      const a = s(phase);
      add(`hip${k}`, (fore ? 0.25 : -0.12) + 0.78 * a);
      add(`knee${k}`, -0.15 - (fore ? 1.15 : 1) * Math.max(0, s(phase + Math.PI / 2)));
    } else if (dash) {
      const flutter = 0.05 * wave(t, 2.2, phase);
      add(`hip${k}`, (fore ? (k === 'FL' ? 1.25 : 0.95) : k === 'BL' ? -1.15 : -0.9) + flutter);
      add(`knee${k}`, fore ? -0.3 : -0.25);
    } else {
      // Treading air: one forehoof lifted.
      add(`hip${k}`, (k === 'FL' ? 0.5 : 0) + (k === 'BR' ? -0.08 : 0) + 0.05 * s(phase));
      add(`knee${k}`, (k === 'FL' ? -1 : 0) - 0.06 * (1 + s(phase + 1)));
    }
    add(`fire${k}`, dash ? 0.1 : 0);
  }
  add('neck', (dash ? -0.42 : run ? -0.12 : 0) + 0.06 * s(1.2), 0.2 * bank);
  add('head', (dash ? 0.22 : 0.04) - 0.05 * s(1.2), 0.18 * bank);
  add('jaw', dash ? -0.16 : 0);
  add('maneLow', dash ? 0.1 : 0, -0.12 * bank); add('maneHigh', dash ? 0.16 : 0, -0.16 * bank);
  add('tail', dash ? -0.35 : run ? -0.15 : 0, -0.25 * bank); add('tail2', (dash ? -0.25 : 0) + 0.08 * s(2), -0.25 * bank); add('tail3', (dash ? -0.2 : 0) + 0.1 * s(2.8), -0.2 * bank);
}

const RIDER: RiderFit = { stance: 'astride', pitch: 0.72, splay: 0.77 };

export const QILIN: MountDef = {
  ...FLYING,
  id: 'jade_qilin_mount',
  name: 'Jade Qilin Sky-Steed',
  kind: 'beast',
  rider: RIDER,
  bones,
  sockets: [
    ...astrideSockets('body', [0, 1.85, -0.06], RIDER),
    { id: 'rail', bone: 'body', at: [0, 1.91, -0.66] },
    { id: 'trailL', bone: 'kneeBL', at: [0, -0.42, 0.3] },
    { id: 'trailR', bone: 'kneeBR', at: [0, -0.42, 0.3] },
    { id: 'trailTail', bone: 'tail3', at: [0, 0.35, 0.8] },
    { id: 'core', bone: 'neck', at: [0, 0, -0.55] },
  ],
  lights: [{ socket: 'core', color: 0x46e8b4, intensity: 1.8, distance: 4.5 }],
  poses: {
    hover: { clip: 'hover' }, 'sky-gallop': { clip: 'cruise' }, rear: { clip: 'rear' }, 'bank left': { clip: 'cruise', bank: 1 }, 'bank right': { clip: 'cruise', bank: -1 }, dash: { clip: 'sprint' },
  },
  animate,
  budget: 8000,
  glowBudget: 4,
};
