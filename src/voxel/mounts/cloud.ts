/** Auspicious Spirit Cloud: a firm flat deck ringed by billows with golden curls and gold-edged wisps that lean into a turn. */
import type { BoneDef, Sculpt, Tone } from '../entities/schema';
import * as E from '../entities/palette';
import * as P from './palette';
import { FLYING, wave, type AddPose, type FlightFrame, type MountDef } from './schema';

/** Height of the deck the rider stands on. */
const DECK = 0.56;
const SIDES = [['L', -1], ['R', 1]] as const;

/** One course of a puff: lowest and highest cell, width, length, colour. */
type Course = readonly [y0: number, y1: number, width: number, length: number, tone: Tone];
const { CLOUD: LIT, CLOUD_ROSE: ROSE, CLOUD_BLUE: BLUE } = P;

/**
 * A puff of rounded courses stacked about (cx, cz): white crowns, rosy flanks, blue bellies. Corners come
 * off in one or two broad steps, which keeps the faces large and a billow cheap.
 */
function puff(s: Sculpt, courses: readonly Course[], cx = 0, cz = 0): void {
  for (const [y0, y1, w, d, tone] of courses) {
    const size = Math.min(w, d), cuts = size >= 20 ? [[0, 5], [2, 2], [5, 0]] : [[0, Math.round(size * 0.2)], [Math.round(size * 0.2), 0]];
    for (const [dx, dz] of cuts) {
      const x0 = cx - Math.floor(w / 2), z0 = cz - Math.floor(d / 2);
      s.box(x0 + dx, x0 + w - 1 - dx, y0, y1, z0 + dz, z0 + d - 1 - dz, tone);
    }
  }
  // The lowest cells of a white billow blush.
  const [y0, , w, d, tone] = courses[0];
  if (tone === LIT) s.tint(cx - w, cx + w, y0, y0 + 1, cz - d, cz + d, ROSE);
}

/** The ruyi curl drawn on a billow's cheek, tail to the right. */
const CURL = ['.###.', '#...#', '#.#.#', '#.##.', '.#...', '..###'];
const curl = (s: Sculpt, face: '+x' | '-x' | '-z', centre: number, base: number): void => {
  const rows = face === '-x' ? CURL.map((r) => [...r].reverse().join('')) : CURL;
  s.decal(face, centre, base, rows, { '#': E.GOLD_LIGHT });
};

function deck(s: Sculpt): void {
  puff(s, [[-6, -4, 14, 24, BLUE], [-3, -1, 20, 30, LIT]], 0, 1);
  // Qi pooled underneath.
  s.box(-4, 3, -7, -7, -7, 8, P.CLOUD_QI);
}

/** A wisp of mist: a tapering ribbon with a gold upper edge, curling up at the end. */
const ribbon = (s: Sculpt, width: number, length: number): void => {
  s.c(width, -1, 0, 0, length, P.CLOUD_SHADE).c(width - 2, 1, 1, 0, length - 1, E.GOLD_LIGHT);
  s.c(width - 2, 0, 1, length + 1, length + 3, P.CLOUD).c(2, 2, 3, length + 2, length + 4, E.GOLD_LIGHT);
};

const side = ([id, k]: (typeof SIDES)[number]): BoneDef[] => [
  {
    // The great flank billow beside the rider's feet, with its curl.
    id: `bank${id}`, parent: 'flight', at: [k * 0.88, -0.1, 0.12], motion: { bob: 0.018, freq: 0.33, phase: k },
    sculpt: (s) => { puff(s, [[-3, 3, 10, 14, LIT], [4, 5, 7, 10, LIT]]); curl(s, k > 0 ? '+x' : '-x', 0, -2); },
  },
  {
    id: `fore${id}`, parent: 'flight', at: [k * 0.62, -0.16, -0.66], motion: { bob: 0.022, freq: 0.29, phase: 1.5 + k },
    sculpt: (s) => puff(s, [[-3, 1, 11, 11, LIT], [2, 3, 7, 7, LIT]]),
  },
  {
    id: `wisp${id}`, parent: `bank${id}`, at: [k * 0.1, -0.06, 0.42], rest: [0.05, k * 0.2, 0], motion: { sway: [0.06, 0.1, 0], freq: 0.3, phase: k * 1.3 },
    sculpt: (s) => ribbon(s, 4, 10),
  },
];

const bones: readonly BoneDef[] = [
  { id: 'flight', at: [0, DECK, 0], sculpt: deck },
  ...SIDES.flatMap(side),
  // The prow swells ahead of the rider and rolls up into a crest.
  { id: 'prow', parent: 'flight', at: [0, -0.08, -1.02], motion: { sway: [0.03, 0, 0], freq: 0.3 }, sculpt: (s) => { puff(s, [[-3, 3, 14, 12, LIT]]); curl(s, '-z', 0, -2); } },
  { id: 'crest', parent: 'prow', at: [0, 0.22, -0.06], motion: { sway: [0.06, 0, 0], freq: 0.3, phase: -0.7 }, sculpt: (s) => { puff(s, [[-1, 4, 8, 8, LIT]]); } },
  // Behind, the cloud piles up and then thins out into a long tail.
  { id: 'stern', parent: 'flight', at: [0, -0.06, 0.98], motion: { bob: 0.02, freq: 0.33, phase: 2 }, sculpt: (s) => { puff(s, [[-4, 3, 16, 14, LIT], [4, 7, 10, 10, LIT]]); } },
  { id: 'tail', parent: 'stern', at: [0, 0, 0.36], rest: [0.06, 0, 0], scale: [0.97, 0.96, 1], motion: { sway: [0.06, 0.1, 0], freq: 0.3, phase: -0.8 }, sculpt: (s) => { puff(s, [[-3, 2, 9, 12, P.CLOUD_SHADE]], 0, 4); } },
  { id: 'tail2', parent: 'tail', at: [0, 0, 0.56], rest: [0.1, 0, 0], motion: { sway: [0.1, 0.16, 0], freq: 0.3, phase: -1.7 }, sculpt: (s) => ribbon(s, 4, 12) },
];

function animate({ t, clip, bank }: FlightFrame, add: AddPose): void {
  const dash = clip === 'sprint', run = clip === 'cruise', rear = clip === 'rear';
  add('flight', dash ? -0.1 : rear ? 0.24 : 0, 0.14 * bank, 0.32 * bank, 0, 0.045 * wave(t, 0.32));
  for (const [id, k] of SIDES) {
    // The billow on the inside of the turn folds under, the outer one rolls up over the rim.
    const outer = Math.max(0, -k * bank), inner = Math.max(0, k * bank);
    add(`bank${id}`, 0, dash ? k * 0.1 : 0, k * (0.3 * outer - 0.18 * inner), 0, 0.05 * outer, dash ? 0.05 : 0);
    add(`fore${id}`, 0, 0, k * (0.22 * outer - 0.14 * inner), 0, 0.04 * outer, dash ? 0.05 : 0);
    add(`wisp${id}`, rear ? -0.15 : 0, (dash ? -k * 0.18 : 0) - 0.3 * bank + (run || dash ? 0.05 * wave(t, 1.1, k) : 0));
  }
  add('prow', dash ? -0.1 : rear ? 0.1 : 0, 0.18 * bank);
  add('crest', dash ? -0.3 : rear ? 0.25 : 0);
  add('stern', 0, -0.1 * bank);
  add('tail', dash ? -0.05 : 0, -0.3 * bank + (dash ? 0.06 * wave(t, 1.6) : 0));
  add('tail2', dash ? -0.1 : 0, -0.4 * bank + (dash ? 0.1 * wave(t, 1.6, -1) : 0));
}

export const SPIRIT_CLOUD: MountDef = {
  ...FLYING,
  id: 'spirit_cloud_rig',
  name: 'Auspicious Spirit Cloud',
  kind: 'cloud',
  rider: { stance: 'stand' },
  bones,
  sockets: [
    { id: 'mountSeat', bone: 'flight', at: [0, 0, 0] },
    { id: 'footL', bone: 'flight', at: [-0.19, 0, -0.03] },
    { id: 'footR', bone: 'flight', at: [0.19, 0, -0.03] },
    { id: 'trailL', bone: 'wispL', at: [0, 0, 1] },
    { id: 'trailR', bone: 'wispR', at: [0, 0, 1] },
    { id: 'trailNose', bone: 'prow', at: [0, 0, -0.4] },
    { id: 'trailTail', bone: 'tail2', at: [0, 0, 0.9] },
    { id: 'core', bone: 'flight', at: [0, -0.45, 0] },
  ],
  lights: [{ socket: 'core', color: 0xa8ecff, intensity: 1.4, distance: 4 }],
  poses: { hover: { clip: 'hover' }, glide: { clip: 'cruise' }, 'bank left': { clip: 'cruise', bank: 1 }, 'bank right': { clip: 'cruise', bank: -1 }, dash: { clip: 'sprint' }, climb: { clip: 'rear' } },
  animate,
  budget: 2500,
  glowBudget: 1,
};
