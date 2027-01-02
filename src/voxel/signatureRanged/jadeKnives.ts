/** Jade-Feather Throwing Knives: three feidao fanned between the fingers of each hand. */
import { glow } from '../entities/schema';
import * as P from '../entities/palette';
import { part, type GearPart } from '../gear/schema';
import { KNIFE_SCALE, featherKnife, featherKnifeOf } from './projectiles';
import { mod, socket, type Forge, type Swatch } from './schema';

export const JADE_KNIFE_SWATCH: Swatch = { accent: 0x3db890, accentDark: 0x23705e, trim: 0xf0dfa8, glow: glow(0x62ffd8, 0.45), core: glow(0xd6fff2, 0.6) };

export const KNIVES_PER_HAND = 3;
const SPREAD = 0.44;

const fan = (c: Swatch, hand: 'R' | 'L'): GearPart => ({
  hand,
  bones: [
    // A wrapped bar across the palm that the three grips cross.
    part('grip', undefined, (s) => { s.c(1, -1, 0, -1, 1, (_x, y) => (y === 0 ? P.INK : c.accentDark)); }, { scale: [0.8, 0.9, 0.9] }),
    ...[0, 1, 2].map((i) => part(`knife${i}`, 'grip', featherKnife(c), { at: [(i - 1) * 0.018, 0.06, (1 - i) * 0.03], rest: [(1 - i) * SPREAD, 0, 0], scale: KNIFE_SCALE })),
    part('silk', 'grip', (s) => {
      s.c(1, -1, 0, 0, 0, c.trim).c(1, -7, -2, 0, 0, (_x, y) => (mod(y, 4) === 1 ? c.trim : c.accent)).c(3, -9, -8, 0, 0, c.accentDark);
    }, { at: [0, -0.14, 0], scale: [0.45, 0.6, 0.45], motion: { sway: [0.14, 0, 0.16], freq: 0.7, phase: hand === 'R' ? 0 : 1.3 } }),
  ],
  sockets: [socket('muzzle', 0.72), socket('base', 0.16), socket('tip', 0.68), socket('core', 0.35)],
});

export const jadeKnives: Forge = (c, element) => ({
  id: 'jade_throwing_knives', name: 'Jade-Feather Throwing Knives', kind: 'launcher', aim: 0.35, dangles: ['silk'], budget: 2400, glowBudget: 40,
  element, projectile: featherKnifeOf(c), bow: null, parts: [fan(c, 'R'), fan(c, 'L')],
});
