/** Nine-Tails Spirit Daggers: a pair of fox heads with foxfire blades. Five tails on the right one, four on the left. */
import { GOLD, GOLD_LIGHT } from '../entities/palette';
import { glow, type BoneDef, type Tone } from '../entities/schema';
import { part, type GearPart } from '../gear/schema';
import * as C from './palette';
import { mod, profile, socket, type Inks, type LegendaryWeaponDef } from './schema';

interface Coat { fire: Tone; tail: number; tip: Tone; back: number; cord: number; eye: Tone }
/** Day fox: ember fire. Night fox: moonlit blue. */
const EMBER: Coat = { fire: glow(0xff8a3a, 0.8), tail: 0xe8843c, tip: glow(0xffa24a, 0.5), back: 0xe8843c, cord: 0x8a2f20, eye: glow(0xfff0a8, 0.8) };
const MOON: Coat = { fire: glow(0x5aa8ff, 0.8), tail: 0x6a7fe0, tip: glow(0x7cc0ff, 0.5), back: 0x6a7fe0, cord: 0x2f3170, eye: glow(0xd8f4ff, 0.8) };

/** The edge ripples like a flame; the back throws two tongues. */
const BLADE = [
  '.....E..',
  '.....Eb.',
  '....EFb.',
  '...EPFb.',
  '..EPFPb.',
  '..EPFPbb',
  '..EPFPb.',
  '.EPFPPb.',
  '.EPFPbb.',
  '.EPFPb..',
  '..EPF...',
  '..EPF...',
];
const HEAD = [
  '...OOOOO.',
  '..oOOOOOO',
  'kooOOOOWW',
  '.wwWWWWW.',
  '...gGGg..',
];

const tail = (id: string, angle: number, lean: number, coat: Coat, phase: number): BoneDef => part(id, 'tails', (s) => {
  s.c(1, -1, 0, 0, 0, C.FOX_SHADE);
  for (let y = -6; y <= -2; y++) { const t = y < -4 ? coat.tail : C.FOX; s.c(3, y, y, 0, 0, t).c(1, y, y, -1, 1, t); }
  s.c(1, -7, -7, 0, 0, coat.tail).c(1, -8, -8, 0, 0, coat.tip);
}, { rest: [Math.cos(angle) * lean * 1.3, 0, Math.sin(angle) * lean * 0.7], scale: [0.62, 0.78, 0.62], motion: { sway: [0.1, 0, 0.05], freq: 0.5, phase } });

const dagger = (hand: 'R' | 'L', coat: Coat, tails: number): GearPart => {
  const inks: Inks = {
    E: [C.PEARL_EDGE, 0], P: [C.FOX, 1], F: [coat.fire, 1], b: [coat.back, 0],
    O: [coat.tail, 2], o: [coat.tail, 1], W: [C.FOX, 2], w: [C.FOX, 1], k: [C.FOX_NOSE, 1], G: [GOLD, 1], g: [GOLD_LIGHT, 1],
  };
  return {
    hand,
    bones: [
      part('grip', undefined, (s) => { s.box(0, 0, -3, 3, 0, 0, (_x, y) => (mod(y, 2) === 0 ? coat.cord : GOLD)).c(3, -4, -4, -1, 1, GOLD).c(1, -5, -5, 0, 0, GOLD_LIGHT); }),
      part('fox', 'grip', (s) => {
        // In profile, muzzle over the knuckles; eyes and swept ears on both cheeks.
        profile(s, HEAD, 3, -5, inks);
        for (const k of [-1, 1]) {
          s.set(2 * k, 6, -2, coat.eye).set(2 * k, 6, -1, C.FOX_NOSE);
          s.box(2 * k, 2 * k, 8, 8, 0, 3, coat.tail).box(2 * k, 2 * k, 9, 9, 1, 3, coat.tail).set(2 * k, 9, 2, C.FOX).box(2 * k, 2 * k, 10, 10, 2, 3, coat.tail).box(2 * k, 2 * k, 11, 11, 3, 3, C.FOX_NOSE);
        }
      }, { scale: [0.7, 0.86, 0.8] }),
      part('blade', 'grip', (s) => { profile(s, BLADE, 0, -4, inks); }, { at: [0, 6.2 / 16, 0], scale: [0.42, 0.9, 0.82] }),
      part('tails', 'grip', undefined, { at: [0, -4.6 / 16, 0] }),
      ...Array.from({ length: tails }, (_, i): BoneDef => {
        const middle = tails % 2 === 1 && i === tails - 1, ring = tails % 2 === 1 ? tails - 1 : tails;
        return tail(`tail${i}`, ((i + 0.5) / ring) * 2 * Math.PI, middle ? 0 : 0.38, coat, i * 1.3);
      }),
    ],
    sockets: [socket('base', 0.5), socket('tip', 12 * 0.9 / 16, 1.1 / 16, 'blade'), socket('core', 0.25, 0, 'blade')],
  };
};

export const nineTails: LegendaryWeaponDef = {
  id: 'nine_tails_daggers', name: 'Nine-Tails Spirit Daggers', kind: 'legendary', weaponClass: 'twin_daggers', aim: 0.5, dangles: ['tails'], budget: 2900, glowBudget: 64,
  parts: [dagger('R', EMBER, 5), dagger('L', MOON, 4)],
  lights: [{ socket: 'core', color: 0xff9a4c, intensity: 0.9, distance: 3.5 }, { socket: 'L:core', color: 0x6cb4ff, intensity: 0.9, distance: 3.5 }],
};
