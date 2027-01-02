/**
 * Air-step lotus: the flower of frost that opens under a cultivator's foot in mid-air. One rig is one
 * step; `bloom` runs 0 -> 1 as the foot lands and back to 0 as it leaves. Soles rest on y = 0.
 */
import type { BoneDef, Sculpt } from '../entities/schema';
import * as P from './palette';
import { FLYING, TAU, smooth, wave, type AddPose, type FlightFrame, type MountDef } from './schema';

/** Height of the walking surface above the lowest icicle. */
const DECK = 0.5;
const INNER = 8, OUTER = 8, SPOKES = 6;

/** The pad: a seed pod of frost with a glowing heart, flush on top. */
function pad(s: Sculpt): void {
  s.disc('y', -1, -1, 11, (x, _y, z) => { const r = Math.hypot(x, z); return r < 1.5 ? P.STEP_CORE : Math.round(r) === 4 ? P.FROST_PALE : (x === 0 || z === 0 || Math.abs(x) === Math.abs(z)) ? P.FROST_PALE : P.FROST; });
  s.disc('y', -2, -2, 7, P.FROST_DEEP);
  // Icicles, longest in the middle.
  for (const [x, z, n] of [[0, 0, 6], [2, 1, 4], [-2, -1, 4], [1, -2, 3], [-1, 2, 3]]) s.box(x, x, -2 - n, -3, z, z, (_x, y) => (y < -n ? P.FROST_PALE : P.FROST_DEEP));
}

/** The ring of frost: a thin hoop with six snowflake arms. */
const hoop = (s: Sculpt): void => { s.disc('y', 0, 0, 25, P.FROST_PALE, 22.4); };
const spoke = (i: number): BoneDef => ({
  id: `spoke${i}`, parent: 'ring', at: [0, 0, 0], rest: [0, (i * TAU) / SPOKES, 0], odd: 'xyz', scale: [1, 0.8, 1],
  sculpt: (s) => {
    s.box(0, 0, 0, 0, -16, -3, P.FROST_PALE);
    for (const k of [-1, 1]) s.set(k, 0, -14, P.FROST_PALE).set(k * 2, 0, -15, P.FROST_PALE);
    // An icicle under the rim.
    s.box(0, 0, -3, -1, -12, -12, (_x, y) => (y === -3 ? P.PETAL_TIP : P.FROST));
  },
});

const petal = (ring: string, i: number, count: number, radius: number, long: number, half: number, turn: number): BoneDef[] => [
  { id: `${ring}Hub${i}`, parent: 'flight', at: [0, 0, 0], rest: [0, turn + (i * TAU) / count, 0] },
  {
    id: `${ring}${i}`, parent: `${ring}Hub${i}`, at: [0, -0.06, -radius], odd: 'xy',
    sculpt: (s) => {
      for (let n = 0; n < long; n++) {
        const w = n === long - 1 ? 0 : n === 0 || n === long - 2 ? Math.max(0, half - 1) : half;
        s.box(-w, w, 0, 0, -n, -n, n >= long - 2 ? P.PETAL_TIP : n >= long - 4 ? P.PETAL_MID : P.PETAL_ICE);
      }
    },
  },
];

const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);

function animate({ t, clip, bank, bloom }: FlightFrame, add: AddPose): void {
  const open = smooth(bloom);
  add('flight', clip === 'sprint' ? -0.08 : 0, 0, 0.12 * bank, 0, 0.012 * wave(t, 0.5));
  add('ring', 0, 0, 0, 0, 0.02 * wave(t, 0.4, 1) - 0.12 * (1 - open));
  // A bud's petals lean in over the heart; open, the inner row cups the feet and the outer row lies back.
  for (const i of range(INNER)) add(`inner${i}`, 1.95 - 1.17 * open + 0.03 * wave(t, 0.5, i * 1.9));
  for (const i of range(OUTER)) add(`outer${i}`, 1.85 - 1.52 * open + 0.03 * wave(t, 0.5, i * 1.3 + 2));
}

export const AIR_STEP: MountDef = {
  ...FLYING,
  id: 'air_step_lotus',
  name: 'Air-Step Frost Lotus',
  kind: 'aura',
  rider: { stance: 'stand' },
  bones: [
    { id: 'flight', at: [0, DECK, 0], odd: 'xz', sculpt: pad },
    { id: 'ring', parent: 'flight', at: [0, -0.16, 0], odd: 'xyz', motion: { spin: [0, 0.35, 0] }, sculpt: hoop },
    ...range(SPOKES).map(spoke),
    ...range(INNER).flatMap((i) => petal('inner', i, INNER, 0.36, 6, 1, 0)),
    ...range(OUTER).flatMap((i) => petal('outer', i, OUTER, 0.4, 8, 2, TAU / OUTER / 2)),
  ],
  sockets: [
    { id: 'mountSeat', bone: 'flight', at: [0, 0, 0] },
    { id: 'footL', bone: 'flight', at: [-0.19, 0, -0.03] },
    { id: 'footR', bone: 'flight', at: [0.19, 0, -0.03] },
    { id: 'trailL', bone: 'flight', at: [-0.8, -0.1, 0] },
    { id: 'trailR', bone: 'flight', at: [0.8, -0.1, 0] },
    { id: 'core', bone: 'flight', at: [0, 0, 0] },
  ],
  lights: [{ socket: 'core', color: 0xa8f4ff, intensity: 1.2, distance: 3.5 }],
  poses: { bud: { clip: 'hover', bloom: 0.3 }, opening: { clip: 'hover', bloom: 0.55 }, 'full bloom': { clip: 'hover', bloom: 1 }, sprint: { clip: 'sprint', bloom: 1 } },
  animate,
  grow: ({ bloom }) => 0.05 + 0.95 * smooth(bloom * 1.25),
  translucent: true,
  budget: 2500,
  glowBudget: 4,
};
