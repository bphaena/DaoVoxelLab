/** Blood-Moon Eclipse Jian: the Crimson Eclipse Priest's sword. A crescent guard cradles a black sun whose corona turns. */
import { GOLD, GOLD_LIGHT, BRASS } from '../entities/palette';
import { part } from '../gear/schema';
import * as C from './palette';
import { mod, profile, socket, type Inks, type LegendaryWeaponDef } from './schema';

const INKS: Inks = { E: [C.MOON_STEEL, 0], e: [C.MOON_STEEL_DARK, 0], B: [C.ECLIPSE, 1], b: [C.ECLIPSE_LIGHT, 1], V: [C.BLOOD_VEIN, 1], R: [C.BLOOD, 0], D: [C.BLOOD, 1] };
/** The lit groove wanes towards the point: five cells, four, three, two, one. Thorns at the root. */
const BLADE = [
  '...E...',
  '...E...',
  '...E...',
  '..EBE..',
  '..EBE..',
  '..EVE..',
  '.EbBbE.',
  '.EbVbE.',
  '.EbVbE.',
  '.EbBbE.',
  '.EbVbE.',
  '.EbVbE.',
  '.EbVbE.',
  '.EbBbE.',
  '.EbVbE.',
  '.EbVbE.',
  'RebVbeR',
  'RebVbeR',
  '.RDBDR.',
  '.RDVDR.',
  '..DVD..',
];
/** Eclipse centre, cells above the fist. */
const SUN = 6.5;

export const bloodMoon: LegendaryWeaponDef = {
  id: 'blood_moon_jian', name: 'Blood-Moon Eclipse Jian', kind: 'legendary', weaponClass: 'jian', aim: 0.72, dangles: ['tassel'], budget: 1900, glowBudget: 70,
  parts: [{
    hand: 'R',
    bones: [
      part('grip', undefined, (s) => {
        s.box(0, 0, -4, 2, 0, 0, (_x, y) => (mod(y, 3) === 2 ? GOLD : C.BLOOD_DARK)).c(3, 2, 2, -1, 1, BRASS);
        // A second, smaller moon closes the hilt.
        s.c(3, -5, -5, -1, 1, GOLD).c(1, -6, -6, -2, 2, GOLD).c(1, -7, -7, -2, -1, BRASS).c(1, -7, -7, 1, 2, BRASS).c(3, -6, -6, 0, 0, C.CORONA).set(0, -7, 0, GOLD);
      }),
      part('moon', 'grip', (s) => {
        // Crescent: a disc with a smaller one bitten out from above.
        for (let y = -6; y <= 6; y++) for (let z = -6; z <= 6; z++) {
          const r = Math.hypot(y, z), bite = Math.hypot(y - 2.1, z);
          if (r > 5.6 || bite < 4.7) continue;
          const rim = r > 4.7;
          s.box(rim ? 0 : -1, rim ? 0 : 1, y, y, z, z, rim ? GOLD_LIGHT : GOLD);
        }
      }, { at: [0, SUN / 16, 0], odd: 'xyz', scale: [0.9, 0.8, 0.8] }),
      part('blade', 'grip', (s) => { profile(s, BLADE, 7, -3, INKS); }, { scale: [0.46, 1, 0.8] }),
      part('sun', 'grip', (s) => {
        s.disc('x', -1, 1, 5.2, C.ECLIPSE);
        for (const k of [-1, 1]) s.disc('x', k * 2, k * 2, 3, C.ECLIPSE).set(k * 2, 1, -1, C.ECLIPSE_LIGHT);
      }, { at: [0, SUN / 16, 0], odd: 'xyz', scale: [0.62, 0.8, 0.8] }),
      part('corona', 'grip', (s) => {
        s.disc('x', 0, 0, 7.3, C.CORONA, 4.2);
        for (const [y, z] of [[4, 0], [-4, 0], [0, 4], [0, -4]]) s.set(0, y, z, C.CORONA_FLARE);
      }, { at: [0, SUN / 16, 0], odd: 'xyz', scale: [1.25, 0.8, 0.8], motion: { spin: [0.35, 0, 0] } }),
      part('tassel', 'grip', (s) => {
        s.box(0, 0, -2, 0, 0, 0, C.BLOOD_DARK).c(3, -3, -3, 0, 0, GOLD).c(1, -3, -3, -1, 1, GOLD).c(3, -5, -4, -1, 1, C.ECLIPSE).c(1, -4, -4, -2, 2, C.BLOOD).c(1, -6, -6, 0, 0, GOLD_LIGHT);
        s.c(3, -10, -7, 0, 0, C.BLOOD).c(1, -10, -7, -1, 1, C.BLOOD).c(1, -11, -11, 0, 0, C.BLOOD_DARK).tint(-1, 1, -10, -9, -1, 1, C.BLOOD_DARK);
      }, { at: [0, -0.42, 0], scale: [0.66, 0.72, 0.66], motion: { sway: [0.16, 0, 0.1], freq: 0.5 } }),
    ],
    sockets: [socket('base', 10 / 16), socket('tip', 28 / 16), socket('core', SUN / 16)],
  }],
  lights: [{ socket: 'core', color: 0xff4038, intensity: 1.5, distance: 4.5 }],
};
