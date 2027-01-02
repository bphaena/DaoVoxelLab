/** Phoenix-Feather Ring Dao: one long lacquer feather, gold at the edge and the quill, five rings through its back. */
import { GOLD, GOLD_LIGHT, BRASS } from '../entities/palette';
import type { BoneDef } from '../entities/schema';
import { part } from '../gear/schema';
import * as C from './palette';
import { mod, profile, socket, type Inks, type LegendaryWeaponDef } from './schema';

const INKS: Inks = {
  E: [GOLD_LIGHT, 0], o: [C.PHOENIX_ORANGE, 0], C: [C.PHOENIX_LACQUER, 1], c: [C.PHOENIX_LACQUER_DARK, 1], F: [GOLD, 1], Q: [C.PHOENIX_QUILL, 1], S: [BRASS, 1], s: [GOLD, 0],
  G: [GOLD, 2], g: [GOLD_LIGHT, 1], R: [C.PHOENIX_LACQUER, 1], B: [C.PHOENIX_ORANGE, 1],
};
// Barbs run down from the quill towards the edge; the back is scalloped like overlapping feathers.
const ROOT = [
  '.EoFcQS.',
  '.EoCFQS.',
  '.EoCcQSs',
  '.EoCcQSs',
  '.EoFcQS.',
  '.EoCFQS.',
  '.EoCcQSs',
  '.EoCcQSs',
  '.EoFcQS.',
  '.EoCFQS.',
];
const BELLY = [
  'EoCCFQS.',
  'EoCCcQSs',
  'EoCCcQSs',
  'EoFCcQS.',
  'EoCFcQS.',
  '.oCCFQSs',
  '.EoCcQSs',
  '.EoFcQS.',
  '.EoCFQS.',
];
const POINT = [
  '......E.',
  '.....EE.',
  '.....EFs',
  '....EoQs',
  '...EoCQS',
  '..EoFcQS',
  '.EoCCFQS',
  'EoCCCcQS',
  'EoFCCcQS',
  'EoCFCcQS',
];
const PHOENIX = [
  '.......R..R.',
  '......RgRRg.',
  '...GGGGgRRR.',
  '.BBGGGGGgR..',
  'BBBRRGGGGgRR',
  'BB..RGGGGRRg',
  '.....gGGg...',
];

/** A ring threaded through the back: it swings about its hole. */
const ringAt = (id: string, parent: string, y: number, z: number, phase: number): BoneDef => part(id, parent, (s) => {
  for (let y = -3; y <= 2; y++) for (let z = 0; z <= 5; z++) {
    const u = Math.abs(y + 0.5), v = Math.abs(z - 2.5);
    if (Math.max(u, v) > 2 ? u + v < 5 : u + v === 3) s.set(0, y, z, y < -1 ? GOLD : GOLD_LIGHT);
  }
}, { at: [0, y / 16, z / 16], scale: [0.7, 0.62, 0.62], motion: { sway: [0.24, 0, 0], freq: 0.7, phase } });

const plume = (id: string, lean: number, length: number, phase: number): BoneDef => part(id, 'tail', (s) => {
  s.box(0, 0, -length, 0, 0, 0, GOLD).box(-1, 1, -length + 1, -3, 0, 0, (x, y) => (x === 0 ? GOLD : mod(y, 3) === 0 ? C.PHOENIX_ORANGE : C.PHOENIX_LACQUER));
  // The eye of the feather.
  s.box(-1, 1, -length - 1, -length + 1, 0, 0, C.PHOENIX_TEAL).set(0, -length, 0, C.PHOENIX_EYE).set(0, -length - 2, 0, GOLD_LIGHT);
}, { rest: [0, 0, lean], scale: [0.7, 0.78, 0.55], motion: { sway: [0.1, 0, 0.05], freq: 0.45, phase } });

const FLAT = 0.44;
export const phoenixDao: LegendaryWeaponDef = {
  id: 'phoenix_ring_dao', name: 'Phoenix-Feather Ring Dao', kind: 'legendary', weaponClass: 'dao', aim: 0.8, dangles: ['tail'], budget: 2900, glowBudget: 55,
  parts: [{
    hand: 'R',
    bones: [
      part('grip', undefined, (s) => {
        s.box(0, 0, -4, 2, 0, 0, (_x, y) => (mod(y, 3) === 2 ? GOLD : C.PHOENIX_LACQUER_DARK)).c(3, -5, -5, -1, 1, GOLD).c(1, -6, -6, 0, 0, GOLD_LIGHT);
      }),
      // The bird's head is the guard: beak over the knuckles, crest swept back.
      part('phoenix', 'grip', (s) => {
        profile(s, PHOENIX, 3, -6, INKS);
        for (const k of [-1, 1]) s.set(2 * k, 6, -2, C.PHOENIX_EYE).set(2 * k, 6, -1, C.ECLIPSE).set(2 * k, 7, -2, GOLD_LIGHT);
      }, { scale: [0.72, 0.9, 0.82] }),
      part('blade', 'grip', (s) => { profile(s, ROOT, 0, -4, INKS); }, { at: [0, 6 / 16, 0], scale: [FLAT, 1, 0.84] }),
      part('belly', 'blade', (s) => { profile(s, BELLY, 0, -4, INKS); }, { at: [0, 9.6 / 16, 0], rest: [0.14, 0, 0], scale: [FLAT - 0.01, 1, 0.84] }),
      part('point', 'belly', (s) => { profile(s, POINT, 0, -4, INKS); }, { at: [0, 8.6 / 16, 0], rest: [0.18, 0, 0], scale: [FLAT - 0.02, 1, 0.84] }),
      ringAt('ring1', 'blade', 3.5, 1.9, 0), ringAt('ring2', 'blade', 8, 1.9, 0.9), ringAt('ring3', 'belly', 2.9, 1.9, 1.8), ringAt('ring4', 'belly', 7.4, 1.9, 2.7), ringAt('ring5', 'point', 3.2, 2.1, 3.6),
      part('tail', 'grip', (s) => { s.box(0, 0, -1, 0, 0, 0, GOLD).c(3, -2, -2, 0, 0, GOLD_LIGHT).c(1, -2, -2, -1, 1, GOLD_LIGHT); }, { at: [0, -5.6 / 16, 0], scale: [0.8, 0.8, 0.8], motion: { sway: [0.06, 0, 0.06], freq: 0.45 } }),
      plume('plumeL', -0.27, 7, 0), plume('plumeM', 0, 9, 0.8), plume('plumeR', 0.27, 7, 1.6),
    ],
    sockets: [socket('base', 9 / 16), socket('tip', 10 / 16, 2 * 0.84 / 16, 'point'), socket('core', 4 / 16, 0, 'belly')],
  }],
  lights: [{ socket: 'core', color: 0xffb048, intensity: 1.2, distance: 4 }],
};
