/** Shop signs on wall brackets, and the lintel plaque. What hangs is a bone of its own, so it sways. */
import type { BoneDef, Sculpt } from '../entities/schema';
import * as P from './palette';
import type { Swatch } from './palette';
import { backing, bone, glaze, relief, ring, type TrimSpec } from './schema';

/** A silk tassel hanging from y = 0: bead, cap and a fringe of `len` cells. */
export const tassel = (c: Swatch, len: number): ((s: Sculpt) => void) => (s) => {
  s.rc(3, -1, -1, -1, 1, 1, c.trimLight, 'y').rc(3, -2, -2, -1, 1, 0, c.trim, 'y');
  s.rc(3, -2 - len, -3, -1, 1, 1, c.silk, 'y').rc(3, -2 - len, -2 - len, -1, 1, 1, c.silkDark, 'y');
};

// ============================================================================ inn

function gourdSign(c: Swatch): BoneDef[] {
  const round = (s: Sculpt, y: number, d: number, tone: number): void => { s.disc('y', y, y, d, tone); };
  return [
    bone('bracket', (s) => {
      // Wall plate with a pointed foot, a carved arm with an upturned tip, a stepped cloud brace.
      s.box(-2, 1, 15, 31, 0, 0, c.lacquerDark).box(-1, 0, 14, 14, 0, 0, c.lacquerDark).box(-2, 1, 16, 30, 1, 1, c.lacquer);
      s.box(-1, 0, 27, 29, 2, 15, c.lacquer).box(-1, 0, 28, 30, 16, 17, c.trim).box(-1, 0, 31, 31, 17, 17, c.trimLight);
      for (const [y, z] of [[18, 2], [20, 3], [22, 4], [24, 6]]) s.box(-1, 0, y, y + 2, z, z + 2, c.lacquerLight);
      s.box(-1, 0, 26, 26, 6, 10, c.lacquerLight);
      s.box(-2, 1, 26, 30, 2, 3, c.trim).box(-1, 0, 16, 17, 2, 2, c.trim).box(-1, 0, 31, 31, 1, 2, c.trim);
      backing(s, c.lacquerDark);
    }),
    bone('gourd', (s) => {
      s.box(0, 0, -3, -1, 0, 0, c.trim);
      // Stopper, neck, small bulb, gilded sash, big belly.
      round(s, -4, 3, c.trimLight);
      round(s, -5, 3, P.BARK);
      const body: [number, number, number][] = [
        [-6, 5, c.gourdLight], [-7, 7, c.gourdLight], [-8, 7, c.gourd], [-9, 7, c.gourd], [-10, 5, c.gourdDark],
        [-12, 7, c.gourdLight], [-13, 9, c.gourdLight], [-14, 11, c.gourd], [-15, 11, c.gourd], [-16, 11, c.gourd], [-17, 11, c.gourd], [-18, 9, c.gourdDark], [-19, 7, c.gourdDark],
      ];
      for (const [y, d, tone] of body) round(s, y, d, tone);
      round(s, -11, 3, c.trim);
      // A leaf left on the stalk.
      s.box(1, 3, -5, -5, 0, 1, P.LEAF);
      // One gilt coin on the belly.
      s.decal('+z', 0, -17, ['.yyy.', 'yy.yy', 'yy.yy', '.yyy.'], { y: c.trimLight });
    }, { at: [0, 27 / 16, 10 / 16], odd: 'xz', motion: { sway: [0.02, 0, 0.045], freq: 0.22 } }),
    bone('tassel', tassel(c, 5), { parent: 'gourd', at: [0, -19 / 16, 0], odd: 'xz', motion: { sway: [0.05, 0, 0.08], freq: 0.34, phase: 0.8 } }),
  ];
}

// ============================================================================ forge

function forgeSign(c: Swatch): BoneDef[] {
  return [
    bone('bracket', (s) => {
      // Riveted strap on the wall, a flat arm with a spear tip, two wrought curls in the corner.
      s.box(-2, 1, 11, 31, 0, 1, P.IRON_DARK).box(-1, 0, 10, 10, 0, 1, P.IRON_DARK).box(-1, 0, 9, 9, 0, 0, P.IRON_DARK);
      for (const y of [12, 23, 30]) s.box(-1, 0, y, y, 2, 2, P.IRON_LIGHT);
      s.box(-1, 0, 27, 28, 2, 20, P.IRON).box(-1, 0, 26, 29, 21, 21, P.IRON).box(-1, 0, 27, 28, 22, 23, P.IRON_LIGHT);
      for (const [y, z] of [[20, 2], [22, 3], [24, 5]]) s.box(-1, 0, y, y + 2, z, z + 1, P.IRON);
      s.box(-1, 0, 27, 28, 9, 11, c.silk).box(-2, 1, 27, 28, 2, 2, c.trim);
      backing(s, P.IRON_DARK);
    }),
    bone('crest', (s) => {
      // Chains, link by link, to an iron hoop seen side-on from the street.
      for (const z of [-5, 4]) s.box(0, 0, -4, -1, z, z, (_x, y) => (y % 2 ? P.IRON_LIGHT : P.IRON_DARK));
      s.disc('x', -1, 0, 20, P.IRON, 16.5, -14, 0);
      s.box(-2, 1, -5, -4, -6, -4, c.trim).box(-2, 1, -5, -4, 3, 5, c.trim);
      // The anvil stands on the hoop's foot: base, waist, face, horn to the street.
      s.box(-3, 2, -22, -21, -5, 4, P.IRON_DARK).box(-2, 1, -20, -19, -2, 1, P.IRON_DARK);
      s.box(-2, 1, -18, -18, -4, 3, P.IRON).box(-3, 2, -17, -16, -5, 4, P.IRON).box(-3, 2, -15, -15, -6, 4, P.IRON_LIGHT);
      s.box(-2, 1, -16, -15, 5, 6, P.IRON_LIGHT).box(-1, 0, -15, -15, 7, 7, P.IRON_LIGHT);
      // A billet still glowing on the face.
      s.box(-1, 0, -14, -14, -4, 1, P.EMBER);
    }, { at: [0, 27 / 16, 10.5 / 16], motion: { sway: [0, 0, 0.04], freq: 0.2 } }),
    bone('hammer', (s) => {
      s.box(-2, 1, -1, 2, -5, -3, P.IRON_LIGHT).box(-2, 1, -2, -2, -5, -3, P.IRON_DARK).box(-1, 0, 0, 1, -2, 7, c.woodLight).box(-1, 0, 0, 1, 5, 6, c.silk);
    }, { parent: 'crest', at: [0, -11 / 16, 0], rest: [-0.42, 0, 0] }),
  ];
}

// ============================================================================ apothecary

function apothecarySign(c: Swatch): BoneDef[] {
  return [
    bone('bracket', (s) => {
      s.box(-3, 2, 25, 31, 0, 1, c.woodDark).box(-2, 1, 26, 30, 2, 2, c.wood);
      s.box(-1, 0, 27, 28, 3, 6, c.wood).box(-1, 0, 25, 26, 2, 4, c.woodDark);
      // Yoke across the front, gilded at both ends.
      s.box(-7, 6, 27, 29, 7, 8, c.woodLight).pair(7, 7, 27, 29, 7, 8, c.trim).pair(5, 5, 27, 29, 9, 9, c.trim).box(-1, 0, 28, 30, 9, 9, c.trim);
      backing(s, c.woodDark);
    }),
    bone('board', (s) => {
      s.pair(5, 5, -3, -1, 0, 0, c.trim);
      // Timber frame with clipped corners round a jade slab.
      s.box(-7, 6, -22, -4, -1, 0, P.JADE_DARK);
      ring(s, -7, 6, -22, -4, 2, -1, 1, c.wood);
      s.pair(6, 6, -22, -22, -1, 1, c.woodDark).pair(6, 6, -4, -4, -1, 1, c.woodDark);
      s.pair(5, 6, -5, -4, 1, 2, c.trim).pair(5, 6, -22, -21, 1, 2, c.trim);
      s.box(-5, 4, -20, -6, 0, 0, P.JADE);
      // Mortar and pestle in white porcelain under a sprig of spirit herb.
      relief(s, -5, -19, 1, 2, [
        '....gg....',
        '.gg.gg.g..',
        '.ggg.g.gg.',
        '..gg.s.gg.',
        '....ssg.b.',
        '.....s.bb.',
        '.....sbb..',
        '.wwwwwwww.',
        '.pwwwwwwp.',
        '..wwwwww..',
        '...pwwp...',
        '..pppppp..',
      ], { g: P.SPIRIT_LEAF, s: P.LEAF_DARK, b: c.trim, w: P.PORCELAIN, p: P.PORCELAIN_SHADE });
      s.box(-3, 2, -14, -13, 3, 3, P.PORCELAIN);
    }, { at: [0, 27 / 16, 7.5 / 16], motion: { sway: [0.025, 0, 0.012], freq: 0.21 } }),
    bone('tassel', tassel(c, 3), { parent: 'board', at: [0, -22 / 16, 0], odd: 'xz', motion: { sway: [0.06, 0, 0.06], freq: 0.33, phase: 1 } }),
  ];
}

// ============================================================================ hall plaque

/** "Upright and bright" (zheng da guang ming), 9 x 9 cells a character. */
const ZHENG = ['#########', '....#....', '....#....', '.#..#....', '.#..####.', '.#..#....', '.#..#....', '.#..#....', '#########'];
const DA = ['....#....', '....#....', '#########', '....#....', '....#....', '...#.#...', '..#...#..', '.#.....#.', '#.......#'];
const GUANG = ['....#....', '.#..#..#.', '..#.#.#..', '#########', '...#.#...', '...#.#...', '..#..#...', '.#...#..#', '#....####'];
const MING = ['.....####', '####.#..#', '#..#.#..#', '#..#.####', '####.#..#', '#..#.####', '#..#.#..#', '####.#..#', '....#..##'];

function hallPlaque(c: Swatch): BoneDef[] {
  return [
    bone('cleats', (s) => {
      // Two carved feet carry the board, two blocks tip it towards the reader.
      s.pair(14, 18, 0, 1, 0, 5, c.lacquer).pair(15, 17, 2, 3, 0, 0, c.lacquer).pair(14, 18, 0, 1, 6, 6, c.trim).pair(13, 18, 11, 14, 0, 1, c.lacquerDark);
      backing(s, c.lacquerDark);
    }),
    bone('plaque', (s) => {
      s.box(-24, 23, 0, 13, 0, 1, c.board);
      ring(s, -24, 23, 0, 13, 1, 0, 2, c.lacquer);
      ring(s, -23, 22, 1, 12, 1, 1, 3, c.trim);
      // Stepped gilt corners.
      for (const [y, d] of [[0, 1], [13, -1]]) {
        s.pair(20, 23, Math.min(y, y + d), Math.max(y, y + d), 3, 3, c.trim).pair(22, 23, Math.min(y, y + 3 * d), Math.max(y, y + 3 * d), 3, 3, c.trim).pair(23, 23, y, y, 4, 4, c.trimLight);
      }
      // Written from the right, as a hall's name is.
      [MING, GUANG, DA, ZHENG].forEach((glyph, i) => relief(s, -21 + i * 11, 2, 2, 2, glyph, { '#': P.GILT }));
      glaze(s, '-z', -24, 23, 0, 13, () => c.lacquerDark);
    }, { at: [0, 1.6 / 16, 1 / 16], rest: [0.14, 0, 0] }),
  ];
}

export const SIGNS: readonly TrimSpec[] = [
  { id: 'sign_inn_gourd', name: 'Inn Gourd Sign', category: 'sign', spans: [{ w: 1, h: 2 }], reach: 1.2, maxGlow: 0, bones: gourdSign },
  { id: 'sign_forge_anvil', name: 'Forge Anvil Sign', category: 'sign', spans: [{ w: 1, h: 2 }], reach: 1.55, maxGlow: 0.9, bones: forgeSign },
  { id: 'sign_apothecary_leaf', name: 'Apothecary Herb Sign', category: 'sign', spans: [{ w: 1, h: 2 }], reach: 0.85, maxGlow: 0.55, bones: apothecarySign },
  { id: 'sign_hall_plaque', name: 'Gilded Hall Plaque', category: 'sign', spans: [{ w: 3, h: 1 }], reach: 0.55, maxGlow: 0.3, bones: hallPlaque },
];
