/** What the four weapons shoot. The same sculpts are the nocked arrow, the chambered bolt and the held knives. */
import type { Sculpt } from '../entities/schema';
import * as P from '../entities/palette';
import { part } from '../gear/schema';
import { socket, type ProjectileDef, type Swatch } from './schema';

type Draw = (c: Swatch) => (s: Sculpt) => void;

/** War arrow: bamboo shaft, three cells of fletching a side, a broadhead with one lit cell. */
export const hornArrow: Draw = (c) => (s) => {
  s.c(1, 0, 11, 0, 0, (_x, y) => (y === 0 ? P.HORN : y === 5 || y === 10 ? c.trim : 0xc8a768));
  for (const [y0, y1, r] of [[1, 4, 1], [1, 3, 2]] as const) {
    s.pair(r, r, y0, y1, 0, 0, r === 1 ? c.accent : c.accentDark).c(1, y0, y1, r, r, r === 1 ? c.accent : c.accentDark);
  }
  s.c(1, 11, 11, -1, 1, P.STEEL_DARK).c(1, 12, 12, -1, 1, P.STEEL).c(1, 12, 12, 0, 0, c.glow).c(1, 13, 14, 0, 0, P.STEEL_LIGHT);
};
export const HORN_ARROW_SCALE = [0.5, 0.94, 0.5] as const;

/** Stubby crossbow bolt with two wooden vanes. */
export const brassBolt: Draw = (c) => (s) => {
  s.c(1, 0, 6, 0, 0, P.OAK).c(3, 0, 1, 0, 0, c.accent).c(1, 2, 2, 0, 0, c.trim).c(3, 7, 7, 0, 0, c.trim).c(1, 7, 7, -1, 1, c.trim).c(1, 8, 8, 0, 0, c.glow).c(1, 9, 9, 0, 0, P.STEEL_LIGHT);
};
export const BOLT_SCALE = [0.6, 0.9, 0.6] as const;

/** Spirit arrow: a gilded shaft wound with light, feathered like a crane. */
export const skyArrow: Draw = (c) => (s) => {
  s.c(1, 0, 13, 0, 0, (_x, y) => (y % 4 === 2 ? c.trim : y % 2 === 0 ? c.glow : c.core));
  s.pair(1, 1, 1, 4, 0, 0, P.CREAM).pair(2, 2, 0, 2, 0, 0, c.accent).c(1, 1, 4, 1, 1, P.CREAM).c(1, 0, 2, 2, 2, c.accent);
  s.c(1, 12, 13, -1, 1, c.trim).pair(1, 1, 12, 13, 0, 0, c.trim).c(1, 11, 11, -2, 2, c.trim).c(1, 14, 14, -1, 1, c.accent).c(1, 15, 16, 0, 0, c.core);
};
export const SKY_ARROW_SCALE = [0.55, 0.88, 0.55] as const;

/**
 * Feidao shaped like a feather: ring pommel, bound grip, jade vane with a notch in each side and a
 * quill of light down the middle. Flat to +-x.
 */
export const featherKnife: Draw = (c) => (s) => {
  s.c(1, -6, -4, -1, 1, c.trim).erase(0, 0, -5, -5, 0, 0);
  s.c(1, -3, 1, 0, 0, (_x, y) => (y % 2 === 0 ? c.accentDark : P.INK));
  s.c(1, 2, 2, -1, 1, c.trim);
  const front = [1, 2, 2, 1, 2, 2, 1, 1, 0, 0], back = [1, 1, 2, 2, 1, 2, 2, 1, 1, 0];
  front.forEach((f, i) => {
    const y = 3 + i;
    for (let z = -f; z <= back[i]; z++) s.set(0, y, z, z === 0 && i < 8 ? (i % 3 === 0 ? c.core : c.glow) : z === -f || z === back[i] ? 0xe2ece4 : c.accent);
  });
};
export const KNIFE_SCALE = [0.5, 0.8, 0.72] as const;

const shaft = (id: string, name: string, c: Swatch, draw: Draw, scale: readonly [number, number, number], y0: number, y1: number, budget: number): ProjectileDef => ({
  id, name, kind: 'legendary', aim: 0, dangles: [], budget, length: ((y1 - y0) / 16) * scale[1],
  parts: [{
    hand: 'R',
    bones: [part('shaft', undefined, draw(c), { at: [0, (-y0 / 16) * scale[1], 0], scale })],
    sockets: [socket('base', (y0 / 16) * scale[1], 0), socket('tip', (y1 / 16) * scale[1], 0)],
  }],
});

export const hornArrowOf = (c: Swatch): ProjectileDef => shaft('spirit_horn_arrow', 'Spirit-Horn Arrow', c, hornArrow, HORN_ARROW_SCALE, 0, 15, 320);
export const brassBoltOf = (c: Swatch): ProjectileDef => shaft('zhuge_bolt', 'Zhuge Bolt', c, brassBolt, BOLT_SCALE, 0, 10, 200);
export const skyArrowOf = (c: Swatch): ProjectileDef => shaft('celestial_arrow', 'Celestial Arrow', c, skyArrow, SKY_ARROW_SCALE, 0, 17, 420);
export const featherKnifeOf = (c: Swatch): ProjectileDef => shaft('jade_feather_knife', 'Jade-Feather Knife', c, featherKnife, KNIFE_SCALE, -6, 13, 420);
