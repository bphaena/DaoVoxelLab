/** Cloud-Splitter Monkey Staff: the White Ape's gold-shod pole, its own head carved under the cap. */
import { GOLD, GOLD_LIGHT, BRASS, INK, LEATHER_DARK } from '../entities/palette';
import type { BoneDef, Motion, Sculpt, Tone } from '../entities/schema';
import { part } from '../gear/schema';
import * as C from './palette';
import { mod, pole, profile, socket, type Inks, type LegendaryWeaponDef } from './schema';

const CLOUD_INKS: Inks = { w: [C.CLOUD, 0], s: [C.CLOUD_SHADE, 0], W: [C.CLOUD, 1], g: [GOLD, 1] };
/** Auspicious cloud scrolls curling up on both sides of a collar. */
const SCROLLS = [
  '.www.....www.',
  'wwsww...wwsww',
  'ws.sw...ws.sw',
  'wwwWWgggWWwww',
  '..ssWgggWss..',
];

/** Gold ferrule with a band of lit sky runes; `dir` is +1 for the head, -1 for the foot. */
const cap = (s: Sculpt, y: number, dir: 1 | -1): void => {
  const disc = (n: number, d: number, tone: Tone): void => { s.disc('y', y + dir * n, y + dir * n, d, tone); };
  disc(0, 5, GOLD_LIGHT); disc(1, 4.3, GOLD); disc(2, 4.3, BRASS); disc(3, 4.3, GOLD); disc(4, 5, GOLD_LIGHT); disc(5, 3, GOLD); disc(6, 2, GOLD_LIGHT);
  for (const [x, z] of [[0, -2], [0, 2], [2, 0], [-2, 0]]) s.set(x, y + dir * 2, z, C.SKY_RUNE);
};

const ring = (id: string, y: number, flip: boolean, motion: Motion): BoneDef => part(id, 'grip', (s) => {
  profile(s, flip ? [...SCROLLS].reverse() : SCROLLS, flip ? -2 : -1, -6, CLOUD_INKS);
}, { at: [0, y / 16, 0], scale: [0.9, 0.8, 0.8], motion });

export const cloudSplitter: LegendaryWeaponDef = {
  id: 'cloud_splitter_staff', name: 'Cloud-Splitter Monkey Staff', kind: 'legendary', weaponClass: 'staff', aim: 1.25, dangles: [], budget: 2400, glowBudget: 14,
  parts: [{
    hand: 'R',
    bones: [
      part('grip', undefined, (s) => {
        // A gold vine winds up the lacquered pole; cord where the two hands go.
        pole(s, -8, 15, (y, side) => {
          if ((y >= -2 && y <= 2) || (y >= 6 && y <= 10)) return mod(y, 2) === 0 ? GOLD : LEATHER_DARK;
          return mod(y + side, 6) === 0 ? GOLD : mod(y + side, 6) === 1 ? C.EBONY : C.EBONY_LIGHT;
        });
      }, { scale: [0.64, 1, 0.64] }),
      part('foot', 'grip', (s) => { s.box(0, 0, -7, -6, 0, 0, INK); cap(s, -7, -1); }, { scale: [0.7, 1, 0.7] }),
      // The lower scrolls only rock: a full turn would sweep them through the robe.
      ring('cloudFoot', -5, true, { sway: [0, 0.22, 0], freq: 0.25 }),
      ring('cloudHead', 12, false, { spin: [0, 0.5, 0] }),
      // The fur ruff stirs on its own under the chin.
      part('ruff', 'grip', (s) => {
        s.disc('y', 0, 0, 5, C.APE_FUR).disc('y', -1, -1, 6.5, (x, _y, z) => ((x + z) & 1 ? C.APE_FUR : C.APE_FUR_SHADE), 1.5);
        for (const [x, z] of [[0, 3], [0, -3], [2, 2], [-2, 2], [2, -2], [-2, -2]]) s.set(x, -2, z, C.APE_FUR_SHADE);
      }, { at: [0, 1, 0], scale: [0.75, 1, 0.8], motion: { sway: [0.07, 0, 0.05], freq: 0.5 } }),
      part('ape', 'grip', (s) => {
        // One face on each flat side, ears fore and aft, the golden circlet over the brow.
        s.round(-2, 2, 16, 21, -2, 2, 1, C.APE_FUR, 'y').box(-1, 1, 21, 21, -2, 2, C.APE_FUR);
        for (const k of [-1, 1]) {
          s.box(2 * k, 2 * k, 17, 19, -1, 1, C.APE_SKIN).set(2 * k, 20, 0, C.APE_BROW);
          s.set(2 * k, 19, -1, C.APE_EYE).set(2 * k, 19, 1, C.APE_EYE).set(2 * k, 19, 0, C.APE_BROW);
          s.box(3 * k, 3 * k, 17, 17, -1, 1, C.APE_SKIN).set(3 * k, 18, 0, C.APE_BROW).set(2 * k, 16, 0, C.APE_FUR_SHADE);
          s.box(0, 0, 18, 19, 3 * k, 3 * k, C.APE_SKIN).set(0, 17, 3 * k, C.APE_FUR);
          s.box(2 * k, 2 * k, 20, 20, -1, 1, GOLD_LIGHT).set(3 * k, 20, 0, GOLD).set(3 * k, 21, 0, GOLD_LIGHT);
        }
        s.tint(-2, 2, 20, 20, -2, 2, GOLD).tint(0, 0, 16, 16, 0, 0, INK);
      }, { scale: [0.9, 1, 0.95] }),
      part('head', 'grip', (s) => { s.box(0, 0, 19, 21, 0, 0, INK); cap(s, 22, 1); }, { scale: [0.8, 1, 0.8] }),
    ],
    sockets: [socket('base', 1.0), socket('tip', 29 / 16), socket('offhand', 0.53), socket('core', 24.5 / 16)],
  }],
  lights: [{ socket: 'core', color: 0x8fdcff, intensity: 1.2, distance: 4 }],
};
