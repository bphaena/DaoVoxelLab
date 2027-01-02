/**
 * Zhuge Repeating Crossbow: a box of bolts over the stock, and a crank that throws the box forward to
 * catch the string and hauls it back until the sear lets go.
 */
import { glow, type Sculpt } from '../entities/schema';
import * as P from '../entities/palette';
import { part } from '../gear/schema';
import { limbBones, stringBones } from './bones';
import { makeBow, type LimbGeometry } from './flex';
import { BOLT_SCALE, brassBolt, brassBoltOf } from './projectiles';
import { mod, socket, type Forge, type Swatch } from './schema';

export const ZHUGE_SWATCH: Swatch = { accent: 0x94602f, accentDark: 0x56351f, trim: 0xd6a03c, glow: glow(0xff9a3c, 0.55), core: glow(0xffc878, 0.7) };

const LEVEL = 4.5 / 16;
const limb = (side: 1 | -1, k: 'R' | 'L'): LimbGeometry => ({
  side, root: [11.5 / 16, 0.07],
  segments: [{ length: 0.25, rest: 0.3, flex: 0.6 }, { length: 0.2, rest: 0.2, flex: 0.5 }],
  tie: [-0.03, 0.17], bones: [`prod${k}1`, `prod${k}2`], string: `string${k}`,
});
const BOW = makeBow({ plane: 'x', limbs: [limb(1, 'R'), limb(-1, 'L')], nockW: 0, level: LEVEL, maxDraw: 0.2 });

/** The crank: where it turns, how long it is, and how far it swings, forward (negative) to back. */
export const CRANK = { at: [0, 0.03, 3 / 16] as const, arm: 0.4125, forward: -0.34, back: 0.24 } as const;
/** How far the magazine rides with it. */
export const MAGAZINE_TRAVEL = 0.1;

function prodSculpts(c: Swatch, side: 1 | -1): ((s: Sculpt) => void)[] {
  const x = (n: number): number => (side > 0 ? n : -1 - n);
  const slab = (s: Sculpt, a: number, b: number, y0: number, y1: number, z0: number, z1: number, paint: Parameters<Sculpt['box']>[6]): Sculpt => s.box(Math.min(x(a), x(b)), Math.max(x(a), x(b)), y0, y1, z0, z1, paint);
  return [
    (s) => { slab(s, 0, 3, -1, 0, -1, 1, (_x, y) => (y === 0 ? c.accent : P.OAK)); slab(s, 1, 1, -1, 0, -1, 1, P.ROPE); slab(s, 3, 3, -1, 0, -1, 1, c.trim); },
    (s) => { slab(s, 0, 2, -1, 0, 0, 0, (_x, y) => (y === 0 ? c.accentDark : P.OAK)); slab(s, 3, 3, -1, 1, 0, 0, c.trim); s.set(x(0), 0, 1, c.accentDark).set(x(0), 0, -1, c.accentDark); },
  ];
}

export const zhugeCrossbow: Forge = (c, element) => ({
  id: 'zhuge_repeating_crossbow', name: 'Zhuge Repeating Crossbow', kind: 'launcher', aim: 0.05, dangles: ['tassel'], budget: 2400, glowBudget: 14,
  element, projectile: brassBoltOf(c), bow: BOW,
  parts: [{
    hand: 'R',
    bones: [
      part('grip', undefined, (s) => {
        s.c(1, -1, 0, -2, 1, (_x, _y, z) => (mod(z, 2) === 0 ? P.LEATHER_DARK : P.LEATHER)).c(3, -1, 0, -3, -3, c.trim).c(1, 2, 2, 0, 1, c.trim).c(1, 1, 2, -1, -1, c.trim);
      }),
      part('stock', 'grip', (s) => {
        // Walnut tiller with a groove, a shouldered butt, brass at the wear points.
        const wood = (_x: number, y: number, z: number): number => (z === 3 ? P.OAK : mod(y, 5) === 0 ? 0x6b432a : P.WALNUT);
        s.c(3, -5, 13, 2, 3, wood).c(3, -5, -3, 1, 1, wood).c(3, -6, -6, 0, 3, c.trim);
        s.c(3, 6, 6, 2, 3, c.trim).c(3, 13, 13, 2, 3, c.trim).c(3, 7, 9, 1, 1, c.accentDark).c(1, 7, 13, 3, 3, P.TIMBER);
        s.c(3, 10, 12, 4, 4, c.trim).erase(0, 0, 10, 12, 4, 4).pair(1, 1, 11, 11, 5, 5, c.trim);
        for (const k of ['+x', '-x'] as const) s.decal(k, 2, 2, ['T'], { T: c.trim });
      }),
      part('magazine', 'grip', (s) => {
        // Lacquered box, a slot in each side with the bolts showing, a flared hopper and the top bolt.
        s.c(3, -3, 5, 4, 6, (x, y, z) => (y === -3 || y === 5 ? c.accentDark : z === 6 || z === 4 ? c.accentDark : x === 0 ? P.INK : c.accent));
        s.pair(1, 1, -1, 3, 5, 5, (_x, y) => (y === 3 ? c.glow : y === -1 ? c.trim : y % 2 === 0 ? P.PLANK : P.OAK));
        s.pair(2, 2, -3, 5, 7, 7, c.trim).c(5, -3, -3, 7, 7, c.trim).c(5, 5, 5, 7, 7, c.trim);
        s.c(3, -2, 4, 7, 7, (x, y) => (x === 0 ? (y >= 3 ? c.trim : P.PLANK) : y >= 3 ? c.core : P.OAK));
        s.c(1, 6, 6, 5, 5, c.trim);
      }, { scale: [0.86, 1, 1] }),
      part('crank', 'grip', (s) => {
        s.pair(2, 2, 0, 0, 0, 6, (_x, _y, z) => (z === 0 || z === 5 ? c.trim : P.TIMBER)).pair(3, 3, 0, 0, 0, 0, c.trim);
        s.c(5, 0, 0, 6, 6, (x) => (Math.abs(x) === 2 ? c.trim : P.LEATHER_DARK));
      }, { at: CRANK.at, scale: [1.06, 0.8, 1.1], odd: 'xyz' }),
      ...limbBones(BOW, BOW.limbs[0], 'grip', prodSculpts(c, 1), { scale: [1, 0.7, 0.7] }),
      ...limbBones(BOW, BOW.limbs[1], 'grip', prodSculpts(c, -1), { scale: [1, 0.7, 0.7] }),
      ...stringBones(BOW, 'grip', P.CREAM, 0.28),
      part('arrow', 'nock', brassBolt(c), { scale: BOLT_SCALE }),
      part('tassel', 'grip', (s) => {
        s.c(1, -2, 0, 0, 0, c.trim).c(3, -3, -3, -1, 1, c.trim).c(3, -7, -4, -1, 1, (x, _y, z) => (mod(x + z, 2) === 0 ? c.accent : c.accentDark));
      }, { at: [0, -0.33, 0.02], scale: [0.5, 0.62, 0.5], motion: { sway: [0.1, 0, 0.12], freq: 0.6 } }),
    ],
    sockets: [socket('muzzle', 14.5 / 16, LEVEL), socket('base', 6 / 16, LEVEL), socket('tip', 14 / 16, LEVEL), socket('offhand', 0, CRANK.arm, 'crank'), socket('core', 0.2, 0.5)],
  }],
});
