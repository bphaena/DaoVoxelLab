/** Spirit-Horn Recurve Bow: lacquered wood, horn belly, two carved horns for tips. */
import { glow, type Sculpt } from '../entities/schema';
import * as P from '../entities/palette';
import { part } from '../gear/schema';
import { limbBones, stringBones } from './bones';
import { makeBow, type LimbGeometry } from './flex';
import { HORN_ARROW_SCALE, hornArrow, hornArrowOf } from './projectiles';
import { mod, socket, type Forge, type Swatch } from './schema';

export const SPIRIT_HORN_SWATCH: Swatch = { accent: 0xa8281f, accentDark: 0x641410, trim: P.GOLD, glow: glow(0xffb347, 0.5), core: glow(0xffdc96, 0.7) };

const limb = (side: 1 | -1, k: 'U' | 'L'): LimbGeometry => ({
  side, root: [-0.01, side > 0 ? 0.28 : 0.25],
  segments: [{ length: 0.235, rest: 0.9, flex: 0.55 }, { length: 0.175, rest: -0.52, flex: 0.45 }, { length: 0.2, rest: -0.78, flex: 0.1 }],
  tie: [-0.035, 0.17], bones: [`limb${k}1`, `limb${k}2`, `horn${k}`], string: `string${k}`,
});
const BOW = makeBow({ plane: 'z', limbs: [limb(1, 'U'), limb(-1, 'L')], nockW: 0.125, level: 0, maxDraw: 0.5 });

/** Sculpts of a limb running outward along `side`: cells are authored upward and mirrored. */
function limbSculpts(c: Swatch, side: 1 | -1): ((s: Sculpt) => void)[] {
  const z = (n: number): number => (side > 0 ? n : -1 - n);
  const slab = (s: Sculpt, w: number, y0: number, y1: number, n0: number, n1: number, paint: Parameters<Sculpt['c']>[5]): Sculpt => s.c(w, y0, y1, Math.min(z(n0), z(n1)), Math.max(z(n0), z(n1)), paint);
  return [
    (s) => {
      // Lacquer in front, horn behind, a gold binding at each end and a lit cloud-curl between.
      slab(s, 3, 0, 0, 0, 3, (x) => (x === 0 ? c.accent : c.accentDark));
      slab(s, 3, -1, -1, 0, 3, P.HORN);
      slab(s, 3, -1, 0, 0, 0, c.trim);
      slab(s, 1, 1, 1, 1, 2, c.trim);
      s.set(0, 0, z(2), c.glow).set(-1, 0, z(3), c.trim).set(1, 0, z(1), c.trim);
    },
    (s) => {
      slab(s, 3, 0, 0, -1, 2, (x) => (x === 0 ? c.accent : c.accentDark));
      slab(s, 3, -1, -1, -1, 2, P.HORN);
      slab(s, 3, -1, 0, 1, 1, P.ROPE);
      slab(s, 1, 0, 0, 0, 0, c.trim);
    },
    (s) => {
      // The horn: ringed at the root, darkening to a point that curls forward, a notch for the string.
      slab(s, 3, -1, 0, 0, 0, c.trim);
      slab(s, 1, -1, 0, 1, 2, (_x, y) => (y === 0 ? P.HORN : 0xd6c294));
      slab(s, 1, 0, 0, 3, 3, 0xb89a6c);
      slab(s, 1, 0, 1, 4, 4, 0x8a6a48);
      slab(s, 1, 1, 2, 5, 5, P.HORN_TIP);
      slab(s, 1, 2, 2, 6, 6, P.HORN_TIP);
      slab(s, 1, 1, 1, 1, 2, c.accentDark);
    },
  ];
}

export const spiritHornBow: Forge = (c, element) => ({
  id: 'spirit_horn_bow', name: 'Spirit-Horn Recurve Bow', kind: 'launcher', aim: 0.08, dangles: ['tassel'], budget: 2200, glowBudget: 16,
  element, projectile: hornArrowOf(c), bow: BOW,
  parts: [{
    hand: 'R',
    bones: [
      part('grip', undefined, (s) => {
        // Bound handle, a window the arrow passes through, and a lacquered riser above and below.
        s.c(1, -1, 0, -2, 1, (_x, _y, z) => (mod(z, 2) === 0 ? P.LEATHER_DARK : P.LEATHER));
        s.pair(1, 1, -1, 0, 2, 2, c.trim);
        s.c(3, -1, 0, 3, 4, (x, y) => (y === -1 ? P.HORN : x === 0 ? c.accent : c.accentDark)).c(3, -1, 0, -4, -3, (x, y) => (y === -1 ? P.HORN : x === 0 ? c.accent : c.accentDark));
        s.c(1, 1, 1, 3, 4, c.trim).c(1, 1, 1, -4, -3, c.trim).set(0, 1, 4, c.core).c(3, -1, 0, -3, -3, c.trim);
      }, { scale: [0.85, 1, 1] }),
      ...limbBones(BOW, BOW.limbs[0], 'grip', limbSculpts(c, 1), { scale: [0.74, 0.66, 1] }),
      ...limbBones(BOW, BOW.limbs[1], 'grip', limbSculpts(c, -1), { scale: [0.74, 0.66, 1] }),
      ...stringBones(BOW, 'grip', P.CREAM, 0.26),
      part('arrow', 'nock', hornArrow(c), { scale: HORN_ARROW_SCALE }),
      part('tassel', 'grip', (s) => {
        s.c(1, -2, 0, 0, 0, c.trim).c(1, -4, -3, 0, 0, c.core).c(3, -5, -5, -1, 1, c.trim).c(3, -9, -6, -1, 1, (x, _y, z) => (mod(x + z, 2) === 0 ? c.accent : c.accentDark)).c(1, -10, -10, 0, 0, c.accentDark);
      }, { at: [0, 0.05, -0.27], scale: [0.5, 0.62, 0.5], motion: { sway: [0.1, 0, 0.14], freq: 0.5 } }),
    ],
    sockets: [socket('muzzle', 0.16, 0.125), socket('base', BOW.braceY, 0.125), socket('tip', 0.1, 0.2, 'hornU'), socket('offhand', 0, 0, 'nock'), socket('core', 0.1, 0.28)],
  }],
});
