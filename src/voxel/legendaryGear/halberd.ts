/** Sky-Piercing Jade Halberd: the Jade-Armoured Warlord's. A leaf point between a great moon blade and a small one. */
import { CREAM, CREAM_SHADE, GOLD, GOLD_LIGHT, BRASS, INK } from '../entities/palette';
import type { BoneDef } from '../entities/schema';
import { part } from '../gear/schema';
import * as C from './palette';
import { mod, pole, profile, socket, type Inks, type LegendaryWeaponDef } from './schema';

const INKS: Inks = {
  E: [C.JADE_PALE, 0], e: [C.JADE_MILK, 0], J: [C.JADE_MILK, 1], j: [C.JADE_BODY, 1], D: [C.JADE_DEEP, 1],
  M: [C.JADE_VEIN, 1], G: [GOLD, 1], g: [GOLD_LIGHT, 1], B: [BRASS, 1],
};
const HEAD = [
  '........E.....',
  '........E.....',
  '.......EJE....',
  '.......EJE....',
  '......EJjJE...',
  'E.....EJjJE...',
  'Ee....EJMJE...',
  '.Ee...EjMjE..E',
  '.EJe..EjMjE.eE',
  '..EJe..gMg.eJE',
  '..EJjGGGMGGGJE',
  '..EJDB.gMg.BDE',
  '..EJDB.gMg.BDE',
  '..EJjGGGMGGGJE',
  '..EJe..gMg.eJE',
  '.EJe...gMg..eE',
  '.Ee....GGG...E',
  'Ee.....GGG....',
  'E.............',
];

/** Silk streamer in two lengths, the lower one trailing the upper. */
const streamer = (id: string, z: number, phase: number): BoneDef[] => [
  part(id, 'grip', (s) => { s.box(0, 0, -6, 0, 0, 1, (_x, y) => (y === 0 ? GOLD : C.JADE_BODY)); }, { at: [0, 18.4 / 16, z / 16], rest: [z < 0 ? 0.16 : -0.16, 0, 0], scale: [0.5, 1, 0.8], motion: { sway: [0.1, 0, 0.08], freq: 0.4, phase } }),
  part(`${id}End`, id, (s) => { s.box(0, 0, -5, 0, 0, 1, (_x, y) => (y < -3 ? GOLD_LIGHT : C.JADE_DEEP)).erase(0, 0, -5, -5, z < 0 ? 1 : 0, z < 0 ? 1 : 0); }, { at: [0, -5.6 / 16, 0], scale: [0.42, 1, 0.78], motion: { sway: [0.16, 0, 0.1], freq: 0.4, phase: phase - 0.9 } }),
];

export const skyPiercer: LegendaryWeaponDef = {
  id: 'sky_piercing_halberd', name: 'Sky-Piercing Jade Halberd', kind: 'legendary', weaponClass: 'spear', aim: 1.25, dangles: [], budget: 2400, glowBudget: 32,
  parts: [{
    hand: 'R',
    bones: [
      part('grip', undefined, (s) => {
        pole(s, -10, 21, (y, side) => {
          if ((y >= -2 && y <= 2) || (y >= 8 && y <= 12)) return mod(y, 2) === 0 ? GOLD : INK;
          if (y === 5 || y === 15 || y === -6) return GOLD;
          return mod(y - side, 5) === 0 ? C.JADE_BODY : mod(y, 5) < 3 ? C.HALBERD_SHAFT : C.HALBERD_SHAFT_LIGHT;
        });
        // Jade-tipped butt spike.
        s.c(3, -10, -10, -1, 1, GOLD).c(3, -11, -11, 0, 0, GOLD).c(1, -11, -11, -1, 1, GOLD).c(1, -13, -12, 0, 0, C.JADE_MILK);
      }, { scale: [0.64, 1, 0.64] }),
      part('tuft', 'grip', (s) => {
        s.disc('y', -1, 0, 3, CREAM).disc('y', -4, -2, 4.5, (x, y, z) => ((x + y + z) & 1 ? CREAM : CREAM_SHADE), 1.2);
        for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1], [0, 2], [0, -2]]) s.set(x, -5, z, CREAM_SHADE);
      }, { at: [0, 20.5 / 16, 0], motion: { sway: [0.07, 0, 0.07], freq: 0.6 } }),
      ...streamer('silkF', -2.4, 0), ...streamer('silkB', 1.6, 1.7),
      part('head', 'grip', (s) => {
        profile(s, HEAD, 21, -8, INKS);
        // Dragon-jaw socket: brow studs and fangs on both cheeks.
        for (const k of [-1, 1]) s.box(2 * k, 2 * k, 22, 23, -1, 1, GOLD).set(2 * k, 24, 0, C.JADE_VEIN).set(2 * k, 24, -1, GOLD_LIGHT).set(2 * k, 24, 1, GOLD_LIGHT).set(2 * k, 21, -1, CREAM).set(2 * k, 21, 1, CREAM);
      }, { scale: [0.6, 1, 0.86] }),
    ],
    sockets: [socket('base', 24 / 16), socket('tip', 40 / 16), socket('offhand', 10.5 / 16), socket('core', 34 / 16)],
  }],
  lights: [{ socket: 'core', color: 0x6cffc4, intensity: 0.5, distance: 4.5 }],
};
