/** Festival decor: hung for the season, taken down after it. */
import type { BoneDef, Sculpt, Tone } from '../entities/schema';
import * as P from './palette';
import type { Swatch } from './palette';
import { backing, bone, glaze, relief, type TrimSpec } from './schema';

/** Height of a cord hung between x = -half and half, `sag` cells lower in the middle. */
const droop = (x: number, half: number, top: number, sag: number): number => Math.round(top - sag * (1 - ((x + 0.5) / half) ** 2));

/** A cord one cell thick, column by column, filling the steps so it never breaks. */
function cord(s: Sculpt, x0: number, x1: number, z: number, height: (x: number) => number, tone: Tone): void {
  for (let x = x0; x <= x1; x++) {
    const y = height(x), prev = x > x0 ? height(x - 1) : y;
    s.box(x, x, y > prev ? prev + 1 : y, y < prev ? prev - 1 : y, z, z, tone);
  }
}

// ============================================================================ lantern garland

const GARLAND = { half: 32, top: 28, sag: 9, z: 4 };

function lanternGarland(c: Swatch): BoneDef[] {
  const { half, top, sag, z } = GARLAND, height = (x: number): number => droop(x, half, top, sag);
  const lantern = (i: number, x: number): BoneDef => bone(`lantern${i}`, (s) => {
    // Gilt caps, silk between them: crimson panels on four sides, the light showing gold at the seams.
    s.box(0, 0, -2, -1, 0, 0, c.trim).disc('y', -3, -3, 5, c.trim);
    s.disc('y', -8, -4, 7, (a, _y, b) => (Math.abs(a) < 2 || Math.abs(b) < 2 ? c.lamp : c.lampCore));
    s.disc('y', -9, -9, 5, c.trim).box(0, 0, -13, -10, 0, 0, c.silk);
  }, { at: [x / 16, height(x) / 16, (z + 0.5) / 16], odd: 'xz', motion: { sway: [0.03, 0, 0.07], freq: 0.24, phase: i * 1.1 } });
  return [
    bone('cord', (s) => {
      cord(s, -half, half - 1, z, height, c.trim);
      // Half a silk rosette over the hook at either end: garlands hung end to end share whole ones.
      s.pair(29, 31, 26, 30, 0, 5, c.silk).pair(31, 31, 19, 25, 4, 5, c.silkDark);
      glaze(s, '+z', -32, 31, 27, 29, (x, y) => { const u = x < 0 ? -1 - x : x; return u === 30 || (u === 31 && y !== 28) ? c.trimLight : null; });
      // Little bows between the lanterns.
      for (const x of [5, 17]) {
        const y = height(x);
        s.pair(x - 1, x + 1, y - 1, y + 1, z, z, c.silk);
      }
    }),
    ...[-23, -11.5, 0, 11.5, 23].map((x, i) => lantern(i, x)),
  ];
}

// ============================================================================ pennants

/** A paper blossom, nine cells across: four folded petals round a gilded heart, leaves between them. */
const BLOSSOM = [
  '...lll...',
  '...ppp...',
  '...ppp...',
  'lppdddppl',
  'lppdgdppl',
  'lppdddppl',
  '...ppp...',
  '...ppp...',
  '...lll...',
];

function archPennants(c: Swatch): BoneDef[] {
  const half = 30, z = 2, height = (x: number): number => { const k = ((x + 0.5) / half) ** 2, m = Math.abs(x + 0.5) / half; return Math.round(27 - 6 * (1 - (2 * m - 1) ** 2) - k); };
  const flag = (i: number, x: number): BoneDef => {
    const main = i % 2 ? c.silk2 : c.silk, dark = i % 2 ? c.silk2Dark : c.silkDark, mark = i % 2 ? c.silk : c.trimLight;
    return bone(`pennant${i}`, (s) => {
      s.c(7, -5, 0, 0, 0, main).c(5, -8, -6, 0, 0, main).c(3, -10, -9, 0, 0, main).c(1, -12, -11, 0, 0, dark);
      s.decal('+z', 0, -5, ['.#.', '#.#', '.#.'], { '#': mark });
    }, { at: [x / 16, height(Math.round(x)) / 16, (z + 0.5) / 16], odd: 'xz', motion: { sway: [0.07, 0, 0.02], freq: 0.4, phase: i * 0.9 } });
  };
  const ribbon = (side: 1 | -1): BoneDef => bone(side < 0 ? 'ribbonL' : 'ribbonR', (s) => {
    s.box(-3, -1, -22, 0, 0, 0, c.silk).box(0, 1, -17, 0, 0, 0, c.silk2);
    s.erase(-2, -2, -22, -21, 0, 0).box(-3, 1, -15, -14, 0, 0, c.trim);
  }, { at: [(side * 27) / 16, 24 / 16, 2 / 16], scale: [side, 1, 1].map(Math.abs) as [number, number, number], motion: { sway: [0.03, 0, 0.035], freq: 0.27, phase: side } });
  return [
    bone('swag', (s) => {
      cord(s, -half, half - 1, z, height, c.trim);
      for (const x of [-27, 0, 27]) {
        s.box(x - 3, x + 3, 23, 29, 0, 2, P.LEAF);
        relief(s, x - 4, 22, 0, 3, BLOSSOM, { l: c.blossomLight, p: c.blossom, d: c.blossomDeep, g: c.trim });
      }
      backing(s, P.LEAF);
    }),
    ...[-20.5, -12.5, -5.5, 5.5, 12.5, 20.5].map((x, i) => flag(i < 3 ? i : 5 - i, x)).map((b, i) => ({ ...b, id: `pennant${i}` })),
    ribbon(-1), ribbon(1),
  ];
}

// ============================================================================ flower box

/** One repeat of the carved front, 6 x 5 cells: linked lozenges. */
const FRET = ['......', '..##..', '##..##', '..##..', '......'];

function flowerBox(c: Swatch): BoneDef[] {
  return [bone('box', (s) => {
    // Planter on two cloud corbels.
    s.pair(8, 11, 0, 0, 0, 4, c.lacquerDark).pair(8, 11, 1, 1, 0, 6, c.lacquer);
    s.box(-14, 13, 2, 7, 0, 7, c.wood).box(-13, 12, 7, 7, 1, 6, P.SOIL);
    s.box(-15, 14, 8, 8, 7, 8, c.woodLight).pair(13, 14, 8, 8, 0, 6, c.woodLight).box(-13, 12, 8, 8, 0, 0, c.woodLight);
    // Carved front: a sunk field with a key-fret running through it, gilded corners.
    s.box(-14, 13, 2, 2, 8, 8, c.woodLight).pair(12, 13, 3, 7, 8, 8, c.lacquer).pair(12, 13, 4, 5, 9, 9, c.trim);
    glaze(s, '+z', -12, 11, 3, 7, (x, y) => {
      return FRET[7 - y][(x + 12) % 6] === '#' ? c.trim : c.woodDark;
    });
    // A dwarf cherry on the left, another in the middle: bark, then clouds of blossom.
    const cloud = (x: number, y: number, z: number, w: number, h: number, d: number): void => {
      s.round(x, x + w - 1, y, y, z, z + d - 1, 1, c.blossomDeep, 'y');
      s.round(x, x + w - 1, y + 1, y + h - 2, z, z + d - 1, 1, c.blossom, 'y');
      s.round(x + 1, x + w - 2, y + h - 1, y + h - 1, z + 1, z + d - 2, 0, c.blossomLight, 'y');
    };
    s.box(-9, -8, 8, 11, 3, 4, P.BARK).box(1, 2, 8, 10, 4, 5, P.BARK);
    cloud(-13, 11, 1, 7, 4, 6); cloud(-8, 12, 2, 6, 4, 5); cloud(-1, 10, 2, 6, 4, 6);
    // Spirit herbs: dark tufts with lit blades.
    for (const [x, z, h] of [[7, 3, 6], [10, 4, 4], [-4, 5, 3]]) {
      s.box(x, x + 1, 8, 9, z, z + 1, P.LEAF_DARK).box(x, x, 10, 7 + h, z, z, P.SPIRIT_LEAF).box(x + 2, x + 2, 9, 6 + h, z + 1, z + 1, P.SPIRIT_LEAF).box(x - 1, x - 1, 9, 5 + h, z + 1, z + 1, P.LEAF_LIGHT);
    }
    // Sprays trailing over the rim.
    for (const [x, y] of [[-11, 6], [-3, 7], [5, 6], [9, 7]]) {
      s.box(x, x + 1, y, 9, 9, 9, P.LEAF).box(x - 1, x, y - 1, y, 10, 10, c.blossom).set(x + 1, y + 1, 10, c.blossomLight);
    }
    backing(s, c.woodGroove);
  })];
}

export const FESTIVAL: readonly TrimSpec[] = [
  { id: 'festival_lantern_garland', name: 'Festival Lantern Garland', category: 'festival', spans: [{ w: 4, h: 2 }], reach: 0.6, maxGlow: 1.1, bones: lanternGarland },
  { id: 'festival_arch_pennants', name: 'Festival Arch Pennants', category: 'festival', spans: [{ w: 4, h: 2 }], reach: 0.45, maxGlow: 0, bones: archPennants },
  { id: 'festival_flower_box', name: 'Festival Flower Box', category: 'festival', spans: [{ w: 2, h: 1 }], reach: 0.75, maxGlow: 0.55, bones: flowerBox },
];
