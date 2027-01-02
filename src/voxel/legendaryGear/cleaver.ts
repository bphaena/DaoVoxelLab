/** Redstone Mountain-Cleaver: a slab of volcanic basalt with three peaks for a back and a poured gold edge. */
import { GOLD, GOLD_LIGHT, BRASS, LEATHER_DARK } from '../entities/palette';
import type { BoneDef } from '../entities/schema';
import { part } from '../gear/schema';
import * as C from './palette';
import { mod, profile, socket, type Inks, type LegendaryWeaponDef } from './schema';

const INKS: Inks = {
  E: [C.FORGE_GOLD, 0], e: [C.FORGE_GOLD_DEEP, 0], B: [C.BASALT, 1], b: [C.BASALT_LIGHT, 1], D: [C.BASALT_DARK, 1], d: [C.BASALT_DARK, 0], M: [C.MAGMA, 1],
};
/** A magma seam forks up the flat; each peak steps down towards the guard like strata. */
const BLADE = [
  '.......E.....',
  '......EeD....',
  '.....EebD....',
  '....EebbDD...',
  '...EebbMBDd..',
  '..EebbBMBDDd.',
  '.EebbBMBBDDDd',
  'EebbBMBBBDDd.',
  'EebbBMBBBDd..',
  'EebbMBMBBD...',
  'EebbMBBMBDd..',
  'EebbBMBBBDDd.',
  'EebbBBMBBDDDd',
  'EebbBBMBBDDd.',
  '.EebbBMBBDd..',
  '.EebbMBBBD...',
  '.EebbMBMBDd..',
  '.EebbMBBMDDd.',
  '..EebbMBBDDDd',
  '..EebbMBBDDd.',
  '..EebbBMBDd..',
  '..EebbBMBD...',
  '...EebMBBD...',
  '...EebMBBD...',
  '...eebMMBD...',
  '....BBBBB....',
];

/** A redstone crystal rooted in a valley of the back. */
const shard = (id: string, y: number, z: number, lean: number, length: number): BoneDef => part(id, 'blade', (s) => {
  s.c(3, -1, length - 2, 0, 0, C.REDSTONE).c(1, -1, length - 2, -1, 1, C.REDSTONE).c(1, length - 1, length, 0, 0, C.REDSTONE_LIT);
  s.tint(-1, 1, 1, length - 2, 0, 0, C.REDSTONE_LIT);
}, { at: [0, y / 16, z / 16], rest: [lean, 0, 0], scale: [0.82, 0.9, 0.7] });

const link = (id: string, parent: string, at: BoneDef['at'], phase: number): BoneDef => part(id, parent, (s) => {
  s.box(-1, 1, -3, 0, 0, 0, GOLD).erase(0, 0, -2, -1, 0, 0);
}, { at, scale: [0.66, 0.8, 0.5], motion: { sway: [0.12, 0, 0.08], freq: 0.5, phase } });

export const mountainCleaver: LegendaryWeaponDef = {
  id: 'mountain_cleaver', name: 'Redstone Mountain-Cleaver', kind: 'legendary', weaponClass: 'greatsword', aim: 0.95, dangles: ['chain'], budget: 2600, glowBudget: 100,
  parts: [{
    hand: 'R',
    bones: [
      part('grip', undefined, (s) => {
        s.box(0, 0, -10, 4, 0, 0, (_x, y) => (mod(y, 3) === 2 ? C.REDSTONE : LEATHER_DARK)).c(3, -4, -4, 0, 0, GOLD).c(1, -4, -4, -1, 1, GOLD);
        s.c(3, -11, -11, -1, 1, GOLD).c(3, -13, -12, -1, 1, C.BASALT_DARK).c(1, -12, -12, -2, 2, C.BASALT).c(3, -12, -12, 0, 0, C.MAGMA).c(1, -14, -14, 0, 0, GOLD);
      }),
      part('guard', 'grip', (s) => {
        // A crater seen from the side: basalt slopes, gold rim, a lit throat under the blade.
        s.c(3, 3, 3, -3, 3, BRASS).c(3, 4, 4, -5, 5, C.BASALT_DARK).c(5, 4, 5, -3, 3, C.BASALT).c(3, 5, 5, -5, 5, C.BASALT).c(3, 6, 6, -5, -4, GOLD).c(3, 6, 6, 4, 5, GOLD).c(5, 6, 6, -3, 3, GOLD);
        s.c(3, 7, 7, -6, -5, GOLD_LIGHT).c(3, 7, 7, 5, 6, GOLD_LIGHT).c(1, 8, 8, -6, -6, GOLD_LIGHT).c(1, 8, 8, 6, 6, GOLD_LIGHT);
        for (const k of [-1, 1]) s.box(2 * k, 2 * k, 4, 5, 0, 0, C.MAGMA_CORE).set(2 * k, 4, -1, C.MAGMA).set(2 * k, 4, 1, C.MAGMA).set(2 * k, 5, -2, C.BASALT_LIGHT).set(2 * k, 5, 2, C.BASALT_LIGHT);
      }, { scale: [0.82, 1, 0.84] }),
      part('blade', 'grip', (s) => { profile(s, BLADE, 6, -6, INKS); }, { scale: [0.66, 1, 0.92] }),
      shard('shardLow', 10.5, 2.6, 0.75, 5), shard('shardMid', 16.5, 2.6, 0.7, 5), shard('shardHigh', 22.5, 2.6, 0.62, 6),
      // A charm swings from the front horn of the crater, clear of both hands.
      link('chain', 'grip', [0, 7.2 / 16, -5 / 16], 0), link('chainMid', 'chain', [0, -2.1 / 16, 0], -0.7),
      part('charm', 'chainMid', (s) => { s.c(3, -2, -1, 0, 0, C.REDSTONE).c(1, -2, -1, -1, 1, C.REDSTONE).c(1, -4, -3, 0, 0, C.REDSTONE_LIT).c(1, 0, 0, 0, 0, GOLD_LIGHT); }, { at: [0, -2.4 / 16, 0], scale: [0.8, 0.8, 0.8], motion: { sway: [0.1, 0, 0.1], freq: 0.5, phase: -1.4 } }),
    ],
    sockets: [socket('base', 9 / 16), socket('tip', 32 / 16, 0.06), socket('offhand', -0.44), socket('core', 5.2 / 16)],
  }],
  lights: [{ socket: 'core', color: 0xff8a34, intensity: 1.6, distance: 4.5 }],
};
