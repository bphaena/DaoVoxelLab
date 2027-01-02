/** Celestial Dragon-Seal Longbow: taller than its archer, gilded jade, strung with light. */
import { glow, type Sculpt } from '../entities/schema';
import * as P from '../entities/palette';
import { part } from '../gear/schema';
import { limbBones, stringBones } from './bones';
import { makeBow, type LimbGeometry } from './flex';
import { SKY_ARROW_SCALE, skyArrow, skyArrowOf } from './projectiles';
import { mod, socket, type Forge, type Swatch } from './schema';

export const CELESTIAL_SWATCH: Swatch = { accent: 0x8fd6c0, accentDark: 0x2f8f80, trim: P.GOLD, glow: glow(0xffd060, 0.55), core: glow(0xfff0b8, 0.75) };

/** The grip sits below the middle, so the long limb is the upper one. */
const limb = (side: 1 | -1, k: 'U' | 'L', n: number): LimbGeometry => ({
  side, root: [0, side > 0 ? 0.36 : 0.33],
  segments: [{ length: 0.25 * n, rest: 0.66, flex: 0.5 }, { length: 0.25 * n, rest: -0.22, flex: 0.45 }, { length: 0.22 * n, rest: -0.32, flex: 0.35 }, { length: 0.2, rest: -0.66, flex: 0.1 }],
  tie: [-0.04, 0.12], bones: [`limb${k}1`, `limb${k}2`, `limb${k}3`, `cloud${k}`], string: `string${k}`,
});
const BOW = makeBow({ plane: 'z', limbs: [limb(1, 'U', 1), limb(-1, 'L', 0.78)], nockW: 0.125, level: 0, maxDraw: 0.54 });

function limbSculpts(c: Swatch, side: 1 | -1, n: number): ((s: Sculpt) => void)[] {
  const z = (k: number): number => (side > 0 ? k : -1 - k);
  const slab = (s: Sculpt, w: number, y0: number, y1: number, a: number, b: number, paint: Parameters<Sculpt['c']>[5]): Sculpt => s.c(w, y0, y1, Math.min(z(a), z(b)), Math.max(z(a), z(b)), paint);
  /** Jade with a gilded back and a scale of gold every third cell. */
  const jade = (s: Sculpt, cells: number, inlay: number): void => {
    slab(s, 3, 0, 0, -1, cells - 1, (x) => (x === 0 ? c.accent : c.accentDark));
    slab(s, 1, -1, -1, -1, cells - 1, c.trim);
    s.set(0, 0, z(inlay), c.glow);
  };
  return [
    (s) => { jade(s, Math.round(4 * n), 1); slab(s, 1, 1, 1, 0, 2, c.trim); },
    (s) => { jade(s, Math.round(4 * n), 1); slab(s, 3, -1, 0, 0, 0, c.trim); slab(s, 1, 1, 1, 1, 1, c.trim); },
    (s) => { jade(s, Math.round(3.5 * n), 1); slab(s, 3, -1, 0, 0, 0, c.trim); },
    (s) => {
      // A cloud-scroll finial rolled forward over one bead of light.
      slab(s, 3, -1, 0, 0, 0, c.trim);
      slab(s, 1, -1, 0, 1, 3, c.trim);
      slab(s, 1, 0, 3, 4, 4, P.GOLD_LIGHT);
      slab(s, 1, 3, 3, 2, 3, c.trim);
      slab(s, 1, 2, 2, 2, 2, c.core);
      slab(s, 1, -1, -1, 4, 5, c.trim);
      slab(s, 1, 1, 1, 5, 5, c.trim);
    },
  ];
}

/** A dragon's head at the root of a limb, which it holds in its jaws. */
const dragonHead = (c: Swatch, side: 1 | -1) => (s: Sculpt): void => {
  const z = (k: number): number => (side > 0 ? k : -1 - k);
  const slab = (w: number, y0: number, y1: number, a: number, b: number, paint: Parameters<Sculpt['c']>[5]): Sculpt => s.c(w, y0, y1, Math.min(z(a), z(b)), Math.max(z(a), z(b)), paint);
  // Skull, open jaws, a brow ridge over one lit eye a side, and horns swept back along the grip.
  slab(3, -1, 1, 0, 1, c.trim);
  slab(3, 1, 1, 2, 3, c.trim);
  slab(3, -2, -2, 1, 2, c.trim);
  slab(1, 2, 2, 0, 3, P.GOLD_LIGHT);
  for (const x of [-1, 1]) {
    s.set(x, 0, z(1), c.core).set(x, 2, z(0), P.GOLD_LIGHT).set(x, 2, z(-1), P.GOLD_LIGHT);
  }
};

export const celestialLongbow: Forge = (c, element) => ({
  id: 'celestial_longbow', name: 'Celestial Dragon-Seal Longbow', kind: 'launcher', aim: 0.08, dangles: ['ribbon'], budget: 2400, glowBudget: 52,
  element, projectile: skyArrowOf(c), bow: BOW,
  parts: [{
    hand: 'R',
    bones: [
      part('grip', undefined, (s) => {
        s.c(1, -1, 0, -3, 1, (_x, _y, z) => (mod(z, 2) === 0 ? c.trim : P.CREAM));
        s.pair(1, 1, -1, 0, 2, 2, c.trim).c(3, -1, 0, 3, 3, c.trim).c(3, -1, 0, -4, -4, c.trim);
      }, { scale: [0.85, 1, 1] }),
      // The seal: a jade disc in a gold rim, facing forward below the hand.
      part('seal', 'grip', (s) => {
        s.round(-2, 2, 0, 0, -2, 2, 1, c.trim, 'y').c(3, 1, 1, -1, 1, c.accentDark).set(0, 1, 0, c.core);
      }, { at: [0, 0.07, -0.235], scale: [0.8, 0.7, 0.8] }),
      part('headU', 'grip', dragonHead(c, 1), { at: [0, 0, 0.22], odd: 'x', scale: [0.78, 0.8, 0.9] }),
      part('headL', 'grip', dragonHead(c, -1), { at: [0, 0, -0.2], odd: 'x', scale: [0.78, 0.8, 0.9] }),
      ...limbBones(BOW, BOW.limbs[0], 'grip', limbSculpts(c, 1, 1), { scale: [0.7, 0.66, 1] }),
      ...limbBones(BOW, BOW.limbs[1], 'grip', limbSculpts(c, -1, 0.78), { scale: [0.7, 0.66, 1] }),
      ...stringBones(BOW, 'grip', { color: c.glow.color, glow: 0.9 }, 0.3),
      part('arrow', 'nock', skyArrow(c), { scale: SKY_ARROW_SCALE }),
      part('ribbon', 'grip', (s) => {
        s.c(1, -1, 0, 0, 0, c.trim).c(1, -3, -2, 0, 0, c.core).pair(1, 1, -5, -3, 0, 0, c.trim).c(1, -5, -4, 0, 0, c.trim);
        s.pair(1, 1, -14, -6, 0, 0, (_x, y) => (y < -11 ? c.accentDark : c.accent));
      }, { at: [0, 0.06, -0.31], scale: [0.5, 0.66, 0.4], motion: { sway: [0.12, 0, 0.16], freq: 0.42 } }),
    ],
    sockets: [socket('muzzle', 0.16, 0.125), socket('base', BOW.braceY, 0.125), socket('tip', 0.1, 0.22, 'cloudU'), socket('offhand', 0, 0, 'nock'), socket('core', 0.12, -0.235)],
  }],
});
