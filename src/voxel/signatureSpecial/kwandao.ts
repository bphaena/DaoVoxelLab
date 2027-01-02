/** Imperial Dragon-Tooth Kwan Dao: a broad crescent blade held in a gilded dragon's jaws. */
import { part, type GearPart } from '../gear/schema';
import * as C from './palette';
import { plate, socket } from './sculpt';
import type { ElementSwatch } from './schema';

const Y0 = 24, Y1 = 41;
/** The blade's outline: front (the edge, bellied) and back (the spine, hollowed toward the point). */
const front = (u: number): number => -2.5 - 4.6 * Math.sin(Math.PI * (u * 0.9 + 0.05)) + 6 * u ** 3;
const back = (u: number): number => 2.4 + 0.5 * u ** 2 - 1.2 * Math.sin(Math.PI * u);
const blade = (y: number, z: number): boolean => {
  if (y < Y0 || y > Y1) return false;
  const u = (y - Y0) / (Y1 - Y0);
  if (z >= Math.round(front(u)) && z <= Math.round(back(u))) return true;
  // The dragon's tooth: a spur off the spine, pointing up.
  return (y >= 29 && y <= 30 && z >= 2 && z <= 4) || (y >= 30 && y <= 32 && z === 5) || (y === 33 && z === 5) || (y === 31 && z === 4);
};

export const kwandao = (e: ElementSwatch): GearPart[] => [{
  hand: 'R',
  bones: [
    part('grip', undefined, (s) => {
      s.box(0, 0, -13, 19, 0, 0, C.LACQUER).box(0, 0, -3, 2, 0, 0, (_x, y) => (y & 1 ? e.accentDark : C.INK)).box(0, 0, 6, 12, 0, 0, (_x, y) => (y & 1 ? e.accentDark : C.INK));
      for (const y of [-8, 4, 14]) s.c(3, y, y, 0, 0, e.trim).c(1, y, y, -1, 1, e.trim);
      // Butt: a gilded collar and a blunt spike, the end that jabs.
      s.c(3, -14, -13, -1, 1, e.trim).c(3, -15, -15, 0, 0, C.STEEL).c(1, -15, -15, -1, 1, C.STEEL).c(1, -17, -16, 0, 0, C.EDGE);
    }, { scale: [1.1, 1, 1.1] }),
    part('dragon', 'grip', (s) => {
      // The head looks up the shaft; the jaws part around the root of the blade.
      s.c(3, 18, 18, -1, 1, e.trim).c(3, 19, 22, -2, 2, e.trim).c(5, 20, 21, -1, 1, e.trim);
      s.c(3, 23, 26, -4, -3, e.trim).c(3, 22, 23, -3, -2, e.trim).c(3, 23, 25, 3, 3, e.trim).c(3, 22, 23, 2, 2, e.trim);
      s.c(3, 27, 27, -4, -4, C.IVORY).c(3, 26, 26, 3, 3, C.IVORY);
      s.pair(2, 2, 22, 22, -2, -2, e.glow).pair(1, 1, 24, 25, -2, -2, e.accent).pair(1, 1, 24, 24, 2, 2, e.accent);
      // Horns and mane swept down the neck.
      s.pair(2, 2, 18, 20, 2, 2, C.IVORY).pair(2, 2, 16, 18, 3, 3, C.IVORY).c(1, 17, 21, 3, 3, e.accent).c(1, 16, 19, 4, 4, e.accentDark).c(1, 17, 19, -2, -2, e.accent);
    }, { scale: [0.8, 1, 1] }),
    part('blade', 'grip', (s) => {
      plate(s, [Y0, Y1, -8, 8], blade, (_y, z, rim) => (rim ? (z > 0 ? C.STEEL : C.EDGE) : z <= -3 ? C.EDGE : C.STEEL));
      // A flame let into the flat.
      for (const [y, z] of [[27, 0], [28, -1], [29, -1], [30, 0], [31, 0], [32, -1], [33, 0]]) s.tint(-1, 1, y, y, z, z, e.glow);
    }, { scale: [0.5, 1, 1] }),
    part('tassel', 'grip', (s) => {
      s.c(3, -1, 0, -1, 1, e.accent).c(3, -6, -2, -1, 1, (x, y, z) => ((x + z + y) & 1 ? e.accent : e.accentDark)).erase(0, 0, -6, 0, 0, 0);
      for (const [x, z] of [[-1, 1], [1, -1]]) s.set(x, -7, z, e.accentDark);
    }, { at: [0, 17 / 16, 0], motion: { sway: [0.07, 0, 0.07], freq: 0.6 } }),
  ],
  sockets: [socket('base', 1.5, -0.1), socket('tip', 2.58, 0.17), socket('offhand', 0.58), socket('core', 1.9), socket('butt', -1.06)],
}];
