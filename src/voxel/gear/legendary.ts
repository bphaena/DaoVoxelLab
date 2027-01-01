/** The two boss drops. One of a kind: no material tiers. */
import type { BoneDef, Sculpt, SocketDef, Tone } from '../entities/schema';
import { GOLD, GOLD_LIGHT, JADE_DARK, INK } from '../entities/palette';
import * as C from './palette';
import { part, type GearDef, type GearPart } from './schema';

const socket = (id: string, y: number, z = 0, bone?: string): SocketDef => ({ id, bone, at: [0, y, z] });

// ============================================================================ Sky-Breaker Dragonfang

/**
 * One length of horn: ivory along the back, crystal along the front, a Qi vein where they meet.
 * `front` and `back` give how far each side reaches at height y; single cells past that are the
 * serrations.
 */
function horn(s: Sculpt, length: number, front: (y: number) => number, back: (y: number) => number, start: number): void {
  for (let y = 0; y < length; y++) {
    const f = front(y), b = back(y), n = start + y;
    for (let z = -f; z <= b; z++) {
      const rim = z === -f || z === b;
      const tone: Tone = z < 0 ? (z === -f ? C.CRYSTAL_PALE : z === -1 ? C.CRYSTAL_DEEP : C.CRYSTAL_CYAN) : z === b ? C.HORN_SHADE : C.HORN_IVORY;
      s.set(0, y, z, tone);
      if (!rim) s.set(-1, y, z, tone).set(1, y, z, tone);
    }
    // The vein zigzags and throws a branch into the crystal every few cells.
    for (const x of [-1, 1]) {
      if (s.has(x, y, 0)) s.set(x, y, 0, C.VEIN);
      if (n % 5 === 2 && s.has(x, y, -1)) s.set(x, y, -1, C.VEIN);
      if (n % 5 === 3 && s.has(x, y, -2)) s.set(x, y, -2, C.VEIN);
      if (n % 7 === 4 && s.has(x, y, 1)) s.set(x, y, 1, C.VEIN);
    }
    // Saw teeth in front, blunt horn spurs behind.
    if (n % 4 === 0) s.set(0, y, -f - 1, C.CRYSTAL_PALE);
    if (n % 4 === 1) s.set(0, y, -f - 1, C.CRYSTAL_PALE).set(0, y, -f - 2, C.CRYSTAL_PALE);
    if (n % 6 === 3) s.set(0, y, b + 1, C.HORN_IVORY);
    if (n % 6 === 4) s.set(0, y, b + 1, C.HORN_IVORY).set(0, y, b + 2, C.HORN_IVORY);
  }
}

const dragonfang: GearDef = {
  id: 'dragonfang_blade', name: 'Sky-Breaker Dragonfang', kind: 'legendary', aim: 0.95, dangles: [], budget: 1500,
  parts: [{
    hand: 'R',
    bones: [
      part('grip', undefined, (s) => {
        s.box(0, 0, -9, 2, 0, 0, (_x, y) => (((y % 3) + 3) % 3 === 0 ? GOLD : INK)).c(3, -4, -4, 0, 0, GOLD).c(1, -4, -4, -1, 1, GOLD);
        // Talon pommel closed on a shard.
        s.c(3, -10, -10, -1, 1, GOLD).c(1, -12, -11, 0, 0, C.VEIN).pair(1, 1, -12, -11, 0, 0, C.HORN_IVORY).c(1, -12, -11, -1, -1, C.HORN_IVORY).c(1, -12, -11, 1, 1, C.HORN_IVORY).c(1, -13, -13, 0, 0, C.HORN_SHADE);
        // Dragon-brow guard.
        s.c(3, 3, 5, -2, 2, GOLD).c(3, 6, 6, -1, 1, GOLD_LIGHT).c(5, 4, 4, 0, 0, C.VEIN).c(5, 3, 3, -1, 1, GOLD).c(5, 5, 5, -1, 1, GOLD);
      }),
      ...([-1, 1] as const).map((k) => part(k < 0 ? 'clawF' : 'clawB', 'grip', (s) => {
        // Horns curling up past the root of the blade.
        const z = (n: number): number => k * n;
        const run = (a: number, b: number, y0: number, y1: number, t: Tone): void => { s.box(0, 0, y0, y1, Math.min(z(a), z(b)), Math.max(z(a), z(b)), t); };
        run(3, 4, 3, 4, C.HORN_SHADE); run(5, 5, 3, 6, C.HORN_IVORY); run(6, 6, 5, 8, C.HORN_IVORY); run(6, 6, 9, 9, C.CRYSTAL_PALE); run(5, 5, 10, 10, C.CRYSTAL_PALE); run(5, 5, 9, 9, C.HORN_IVORY);
      }, { scale: [1.5, 1, 1] })),
      part('blade', 'grip', (s) => horn(s, 11, () => 3, () => 2, 0), { at: [0, 6 / 16, 0], scale: [0.72, 1, 1] }),
      part('mid', 'blade', (s) => horn(s, 10, (y) => (y < 7 ? 3 : 2), () => 2, 11), { at: [0, 10.8 / 16, 0], rest: [0.11, 0, 0], scale: [0.7, 1, 1] }),
      part('fang', 'mid', (s) => {
        horn(s, 8, (y) => (y < 3 ? 2 : y < 6 ? 1 : 0), (y) => (y < 6 ? 2 : 1), 21);
        s.c(1, 8, 9, 0, 1, C.CRYSTAL_PALE).c(1, 10, 12, 1, 1, C.CRYSTAL_PALE);
      }, { at: [0, 9.8 / 16, 0], rest: [0.16, 0, 0], scale: [0.68, 1, 1] }),
    ],
    sockets: [socket('base', 0.5), socket('tip', 0.8, 0.07, 'fang'), socket('offhand', -0.42), socket('core', 0.4, 0, 'mid')],
  }],
  lights: [{ socket: 'core', color: 0x2ff0ff, intensity: 2, distance: 5 }],
};

// ============================================================================ Monarch Silk-Wing Fans

/** Half a fore wing and half a hind wing, from the body outwards. Rows run top to bottom. */
const FORE = [
  '.......EEE.',
  '.....EEGGGE',
  '...EEGGVSGE',
  '..EGGGVGGSE',
  '.ELLLVLLGGE',
  '.RLLVLLVLSR',
  'RTTVLLVLLR.',
  'RTVTTVTTSR.',
  'RVTTVTTTR..',
  'RVTVTTRR...',
  'RVVTRR.....',
];
const HIND = [
  'RVVJRRRR..',
  'RVJVTTTTR.',
  'RJJTVTSTR.',
  '.RJJTVTGR.',
  '..RJTTVGE.',
  '...RRGGE..',
  '.....EE...',
  '......EE..',
];
const WING_KEY: Readonly<Record<string, Tone>> = {
  E: GOLD_LIGHT, R: C.WING_RIM, V: C.WING_VEIN, S: C.WING_SPOT, G: C.WING_GOLD, L: C.WING_LIME, T: C.WING_TEAL, J: C.WING_JADE,
};

/** One wing, hinged along the fan's spine so the pair can beat. `k` is -1 for the edge side; both fold towards `out`. */
const wing = (id: string, rows: readonly string[], k: -1 | 1, y: number, fold: number, phase: number, out: number): BoneDef => part(id, 'grip', (s) => {
  rows.forEach((row, r) => {
    for (let i = 0; i < row.length; i++) if (row[i] !== '.') s.set(0, rows.length - 1 - r, k * (i + 1), WING_KEY[row[i]]);
  });
}, { at: [0, y / 16, 0], rest: [0, k * out * fold, 0], scale: [0.55, 0.92, 0.92], motion: { sway: [0, k * out * 0.1, 0], freq: 0.45, phase } });

const fan = (hand: 'R' | 'L'): GearPart => ({
  hand,
  bones: [
    part('grip', undefined, (s) => {
      s.box(0, 0, -3, 2, 0, 0, (_x, y) => (y % 2 === 0 ? GOLD : JADE_DARK)).c(3, -4, -4, -1, 1, GOLD).c(1, -5, -5, 0, 0, C.WING_SPOT);
      // Body of the moth, antennae curling off the head.
      s.c(3, 3, 3, -1, 1, GOLD).c(3, 4, 11, 0, 0, (_x, y) => (y % 3 === 0 ? GOLD_LIGHT : JADE_DARK)).c(1, 4, 11, -1, 1, JADE_DARK).c(3, 12, 13, 0, 0, GOLD).c(1, 12, 13, -1, 1, GOLD).pair(1, 1, 13, 13, 0, 0, C.WING_SPOT);
      for (const k of [-1, 1]) s.set(0, 14, k, GOLD).set(0, 15, k, GOLD).set(0, 16, k * 2, GOLD).set(0, 17, k * 2, GOLD).set(0, 18, k * 3, C.WING_SPOT);
    }),
    ...([-1, 1] as const).flatMap((k) => { const s = k < 0 ? 'F' : 'B', out = hand === 'R' ? 1 : -1; return [wing(`fore${s}`, FORE, k, 9, 0.24, 0, out), wing(`hind${s}`, HIND, k, 2.6, 0.4, -0.7, out)]; }),
  ],
  sockets: [socket('base', 0.25), socket('tip', 1.12), socket('core', 0.75)],
});

const monarchWings: GearDef = {
  id: 'monarch_wing_blades', name: 'Monarch Silk-Wing Fans', kind: 'legendary', aim: 0.85, dangles: [], budget: 2700,
  parts: [fan('R'), fan('L')],
  lights: [{ socket: 'core', color: 0x8affc8, intensity: 1.4, distance: 4 }],
};

export const LEGENDARIES: readonly GearDef[] = [dragonfang, monarchWings];
