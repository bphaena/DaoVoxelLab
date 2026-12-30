/** Five outfits cut to the person rig, and the colour swatches behind them. */
import type { Sculpt, WearableDef, WearablePiece } from '../schema';
import { hash } from '../schema';
import * as P from '../palette';
import { armBone, robePanel, skirtBones, torsoBone } from './body';

/** Colours of a cloth, for recolouring crowds, banners or UI chips. */
export interface Swatch {
  main: number;
  shade: number;
  trim: number;
  lining: number;
  accent: number;
}
export const SWATCHES = {
  peasant_linen: { main: P.LINEN, shade: P.LINEN_DARK, trim: P.ROPE, lining: P.CREAM_SHADE, accent: P.LINEN_PATCH },
  jade_sect_robes: { main: P.JADE, shade: P.JADE_DARK, trim: P.CREAM, lining: P.CREAM, accent: P.JADE_LIGHT },
  blacksmith_apron: { main: P.LEATHER, shade: P.LEATHER_DARK, trim: P.LEATHER_LIGHT, lining: 0x8f8a80, accent: P.BRASS },
  magistrate_coat: { main: P.CRIMSON, shade: P.CRIMSON_DARK, trim: P.INK, lining: P.CREAM, accent: P.GOLD },
  royal_brocade: { main: P.BROCADE, shade: P.BROCADE_DARK, trim: P.CRIMSON, lining: P.CREAM, accent: P.BROCADE_LIGHT },
} as const satisfies Record<string, Swatch>;
export type SwatchId = keyof typeof SWATCHES;

/** Overlays are a cell deeper than the body and stretched a hair wider, so nothing underneath shows. */
const FIT = [1.06, 1.01, 1.02] as const;

const torso = (sculpt: (s: Sculpt) => void): WearablePiece => ({ socket: 'torso', bones: [torsoBone('coat', sculpt, { scale: FIT, fade: 0.86 })] });
const sleeves = (sculpt: (s: Sculpt) => void): WearablePiece[] => [
  { socket: 'armL', bones: [armBone('sleeveL', sculpt, { scale: [1.12, 1.02, 1.12], fade: 0.88 })] },
  { socket: 'armR', bones: [armBone('sleeveR', sculpt, { scale: [1.12, 1.02, 1.12], fade: 0.88 })] },
];
const skirt = (sculpt: (s: Sculpt, front: boolean) => void): WearablePiece => ({ socket: 'hips', bones: skirtBones(sculpt, { fade: 0.76, scale: [1.08, 1, 1.05] }) });
const COVERS = ['skirtF', 'skirtB'] as const;

/** Crossed collar, wearer's left over right. */
const LAPEL = ['##..##', 'a##.##', '.a###a', '..a##.', '...##.', '...##.'];

const peasant = ((w: Swatch): WearableDef => ({
  id: 'peasant_linen', name: 'Peasant Linen', slot: 'outfit', hides: COVERS, budget: 420,
  pieces: [
    torso((s) => {
      s.c(8, 0, 8, -3, 2, w.main).c(8, 0, 0, -3, 2, w.trim).decal('-z', 0, 3, ['##..##', '.####.', '..##..', '...##.', '....##'], { '#': w.lining });
      s.decal('-z', -3, 2, ['##', '##'], { '#': w.accent }).decal('+z', 1, 3, ['###', '###'], { '#': w.accent }).c(2, -1, -1, -4, -4, w.trim).c(2, 0, 0, -4, -4, w.trim);
    }),
    ...sleeves((s) => { s.c(3, 6, 10, -1, 1, w.main).c(3, 5, 5, -1, 1, w.shade); }),
    skirt((s, front) => {
      robePanel(s, front, 9, 14, [8, 6], [10, 6], (x, y, z) => (y === 9 ? w.shade : hash(x, 0, z >> 2, 5) < 0.12 ? w.shade : w.main));
      if (!front) s.erase(2, 2, 9, 9, -4, 4);
    }),
  ],
}))(SWATCHES.peasant_linen);

const jadeSect = ((w: Swatch): WearableDef => ({
  id: 'jade_sect_robes', name: 'Jade Sect Robes', slot: 'outfit', hides: COVERS, stride: 0.7, budget: 1200,
  pieces: [
    torso((s) => {
      s.c(8, 0, 8, -3, 2, w.main).c(8, 0, 1, -3, 2, w.lining).c(8, 8, 8, -3, 2, w.shade);
      s.decal('-z', 0, 2, LAPEL, { '#': w.lining, a: w.shade }).c(2, 0, 1, -4, -4, w.accent);
    }),
    ...sleeves((s) => { s.c(3, 7, 10, -1, 1, w.main).c(5, 3, 7, -2, 2, w.main).c(5, 2, 3, -2, 3, w.main).c(5, 1, 1, -2, 3, w.trim).erase(-1, 1, 1, 1, -1, 1).c(5, 4, 4, -2, 2, w.shade); }),
    skirt((s, front) => {
      // Cloud scrolls along a pale hem; the white under-robe shows down the middle.
      robePanel(s, front, 1, 14, [8, 6], [14, 8], (x, y) => (y <= 1 ? w.trim : y === 4 && (x & 3) !== 0 ? w.accent : y === 5 && (x & 3) === 2 ? w.accent : front && (x === 0 || x === -1) ? w.lining : front && (x === 1 || x === -2) ? w.shade : w.main));
    }),
    { socket: 'hips', bones: [{ id: 'sash', at: [-0.1, 0.02, -0.29], motion: { sway: [0.08, 0, 0.06], freq: 0.4, step: 0.62 }, sculpt: (s) => { s.box(-1, 0, -8, 0, 0, 0, w.accent).box(-1, 0, -9, -9, 0, 0, P.GOLD); } }] },
  ],
}))(SWATCHES.jade_sect_robes);

const smithApron = ((w: Swatch): WearableDef => ({
  id: 'blacksmith_apron', name: 'Blacksmith Apron', slot: 'outfit', hides: COVERS, budget: 650,
  pieces: [
    torso((s) => {
      // Rolled-up work shirt under a heavy bib.
      s.c(8, 0, 8, -3, 2, w.lining).c(6, 0, 7, -4, -4, w.main).c(6, 7, 7, -4, -4, w.trim).pair(2, 2, 8, 9, -4, 2, w.shade).pair(2, 2, 0, 8, 3, 3, w.shade).c(8, 0, 1, 3, 3, w.shade).pair(4, 4, 0, 1, -4, 3, w.shade);
      s.decal('-z', 0, 2, ['######', '#....#', '#....#', '######'], { '#': w.shade }).decal('-z', 0, 7, ['#....#'], { '#': w.accent });
    }),
    ...sleeves((s) => { s.c(3, 7, 10, -1, 1, w.lining).c(3, 6, 6, -1, 1, 0x6e6a62); }),
    skirt((s, front) => {
      robePanel(s, front, 9, 14, [8, 6], [8, 6], () => w.lining);
      if (!front) return;
      s.c(8, 4, 14, -4, -4, w.main).c(8, 4, 4, -4, -4, w.shade).pair(2, 3, 10, 13, -5, -5, w.trim).pair(2, 3, 13, 13, -5, -5, w.shade);
      s.decal('-z', 0, 6, ['.#..', '#.#.', '..#.'], { '#': w.shade });
    }),
    // Tongs and hammer hang from the belt.
    { socket: 'hips', bones: [{ id: 'tools', at: [0.3, -0.02, 0], motion: { sway: [0.08, 0, 0], freq: 0.6 }, odd: 'x', sculpt: (s) => { s.box(0, 0, -7, 0, -1, 0, P.OAK).box(-1, 1, -9, -7, -3, 1, P.IRON); } }] },
  ],
}))(SWATCHES.blacksmith_apron);

const magistrate = ((w: Swatch): WearableDef => ({
  id: 'magistrate_coat', name: 'Magistrate Crimson Coat', slot: 'outfit', hides: COVERS, stride: 0.7, budget: 1100,
  pieces: [
    torso((s) => {
      s.c(8, 0, 8, -3, 2, w.main).c(10, 1, 1, -4, 3, w.trim).c(8, 8, 8, -3, 2, w.lining);
      // Rank badge: a gold crane on black.
      const badge = ['kkkkkk', 'kk##kk', 'k#k##k', 'k####k', 'kk#k#k', 'kkkkkk'];
      s.decal('-z', 0, 2, badge, { '#': w.accent, k: w.trim }).decal('+z', 0, 2, badge, { '#': w.accent, k: w.trim }).decal('-z', 0, 1, ['#.##.#'], { '#': P.JADE_LIGHT });
    }),
    ...sleeves((s) => { s.c(3, 7, 10, -1, 1, w.main).c(5, 4, 7, -2, 2, w.main).c(5, 2, 3, -2, 3, w.lining).c(5, 4, 4, -2, 3, w.trim).erase(-1, 1, 2, 2, -1, 1); }),
    skirt((s, front) => robePanel(s, front, 1, 14, [8, 6], [12, 8], (x, y) => (y <= 2 ? w.trim : y === 3 ? w.accent : front && (x === 0 || x === -1) ? w.trim : w.main))),
  ],
}))(SWATCHES.magistrate_coat);

const brocade = ((w: Swatch): WearableDef => {
  /** Scattered diamond medallions woven into the gold. */
  const weave = (x: number, y: number): number => {
    const u = ((x % 4) + 4) % 4, v = ((y % 4) + 4) % 4;
    return (u === 1 && v === 1) || (u === 2 && v === 2) || (u === 1 && v === 2) || (u === 2 && v === 1) ? w.accent : w.main;
  };
  return {
    id: 'royal_brocade', name: 'Royal Gold Brocade', slot: 'outfit', hides: COVERS, stride: 0.65, budget: 1400,
    pieces: [
      torso((s) => {
        s.c(8, 0, 8, -3, 2, w.main).c(10, 0, 1, -4, 3, w.trim).c(10, 7, 8, -4, 3, w.trim).c(10, 6, 6, -4, 3, w.shade);
        s.decal('-z', 0, 2, ['.##.', '#aa#', '#aa#', '.##.'], { '#': w.trim, a: w.accent }).decal('+z', 0, 2, ['.##.', '#aa#', '#aa#', '.##.'], { '#': w.trim, a: w.accent }).decal('-z', 0, 0, ['.##.', '.##.'], { '#': P.JADE_LIGHT });
      }),
      ...sleeves((s) => { s.c(3, 7, 10, -1, 1, w.main).c(5, 8, 10, -2, 2, w.trim).c(5, 3, 7, -2, 2, w.main).c(7, 1, 4, -2, 3, w.main).c(7, 1, 1, -2, 3, w.trim).c(7, 2, 2, -2, 3, w.accent).erase(-2, 2, 1, 1, -1, 2); }),
      skirt((s, front) => {
        robePanel(s, front, 0, 14, [8, 6], [16, 8], (x, y) => (y <= 1 ? w.trim : y === 2 ? w.accent : front && x >= -2 && x <= 1 ? (x === -2 || x === 1 ? w.shade : w.trim) : weave(x, y)));
      }),
      { socket: 'hips', bones: [{ id: 'pendant', at: [0, 0.02, -0.31], motion: { sway: [0.05, 0, 0.05], freq: 0.4, step: 0.62 }, sculpt: (s) => { s.c(2, -2, 0, 0, 0, P.GOLD_LIGHT).c(2, -4, -3, 0, 0, P.JADE_LIGHT).c(2, -8, -5, 0, 0, w.trim); } }] },
    ],
  };
})(SWATCHES.royal_brocade);

export const OUTFITS = [peasant, jadeSect, smithApron, magistrate, brocade] as const;
