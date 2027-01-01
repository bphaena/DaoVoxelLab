/** Architectural accents: the eaves bracket, the silk scroll banner and the carved railing. */
import type { BoneDef, Tone } from '../entities/schema';
import * as P from './palette';
import type { Swatch } from './palette';
import { backing, bone, glaze, relief, ring, type TrimSpec } from './schema';

// ============================================================================ dougong

/** Its top is the top of its voxel, so it meets the underside of a roof one voxel above its base. */
function dougong(c: Swatch): BoneDef[] {
  return [bone('dougong', (s) => {
    /** A bearing block: narrow foot, wide seat, a gilded lip between them. */
    const dou = (x0: number, x1: number, y: number, z0: number, z1: number): void => {
      s.box(x0, x1, y, y, Math.max(z0, 0), z1, c.trim).box(x0, x1, y + 1, y + 1, z0, z1, c.lacquerLight);
    };
    // Wall plate and the great block it grows from.
    s.box(-3, 2, 0, 13, 0, 0, c.lacquerDark);
    s.box(-2, 1, 0, 0, 1, 4, c.lacquerDark).box(-3, 2, 1, 1, 1, 5, c.trim).box(-4, 3, 2, 3, 0, 6, c.lacquer);
    // First tier: an arm along the wall and one out of it, their undersides rounded off.
    s.box(-5, 4, 4, 4, 1, 3, c.band).box(-7, 6, 5, 6, 1, 3, c.band);
    s.box(-1, 0, 4, 4, 4, 8, c.band).box(-1, 0, 5, 6, 4, 10, c.band);
    dou(-8, -5, 7, 0, 4); dou(4, 7, 7, 0, 4); dou(-2, 1, 7, 7, 10);
    // Second tier, one step further out, with a slanting gilded beak under it.
    s.box(-6, 5, 9, 9, 1, 3, c.band).box(-8, 7, 10, 11, 1, 3, c.band);
    s.box(-4, 3, 9, 9, 8, 9, c.band).box(-6, 5, 10, 11, 8, 9, c.band);
    s.box(-1, 0, 9, 11, 4, 14, c.band);
    s.box(-1, 0, 8, 9, 15, 16, c.trim).box(-1, 0, 7, 8, 17, 17, c.trim).box(-1, 0, 6, 7, 18, 18, c.trimLight);
    dou(-8, -5, 12, 0, 4); dou(4, 7, 12, 0, 4); dou(-7, -4, 12, 7, 10); dou(3, 6, 12, 7, 10); dou(-2, 1, 12, 12, 15);
    // Purlins the full width of the voxel: brackets side by side join into one painted beam.
    for (const [z0, z1] of [[0, 4], [7, 10], [12, 16]]) s.box(-8, 7, 14, 15, z0, z1, z0 === 12 ? c.lacquer : c.lacquerDark);
    s.box(-8, 7, 14, 14, 17, 17, c.trim);
    // White-lined arm ends, as painted beams have.
    const lined = (x: number): Tone => (x === -8 || x === 7 || x === -7 || x === 6 ? c.bandLight : c.band);
    s.tint(-8, 7, 5, 6, 1, 3, lined).tint(-8, 7, 10, 11, 1, 3, lined).tint(-6, 5, 10, 11, 8, 9, (x) => (x === -6 || x === 5 ? c.bandLight : c.band));
    s.tint(-1, 0, 5, 6, 10, 10, c.bandLight).tint(-1, 0, 9, 11, 14, 14, c.bandLight);
    backing(s, c.lacquerDark);
  })];
}

// ============================================================================ scroll banner

function scrollBanner(c: Swatch): BoneDef[] {
  const end = (side: 1 | -1): BoneDef => bone(side < 0 ? 'tasselL' : 'tasselR', (s) => {
    s.box(0, 0, -1, -1, 0, 0, c.trim).rc(3, -2, -2, -1, 1, 1, c.trimLight, 'y').rc(3, -6, -3, -1, 1, 1, c.silk2, 'y');
  }, { at: [side * 0.375, 7 / 16, 2 / 16], odd: 'xz', motion: { sway: [0, 0, 0.09], freq: 0.3, phase: side } });
  return [
    bone('scroll', (s) => {
      // Gilt hook, cord, and a roller with turned knobs at either end.
      s.box(-2, 1, 46, 47, 0, 1, c.trim).box(-1, 0, 45, 45, 0, 2, c.trimLight);
      for (let i = 0; i < 5; i++) s.pair(1 + i, 1 + i, 45 - Math.ceil(i / 2), 45 - Math.floor(i / 2), 1, 1, c.trimDark);
      for (const y of [41, 8]) s.box(-7, 6, y, y + 1, 1, 3, c.woodDark).pair(7, 7, y - 1, y + 2, 0, 3, c.trim).pair(6, 6, y, y + 1, 1, 3, c.trimDark);
      // Silk: dyed ground, light selvedge, a gold line round the painting.
      s.box(-6, 5, 10, 40, 1, 1, c.silk);
      s.pair(5, 5, 10, 40, 1, 1, c.silkDark);
      ring(s, -5, 4, 15, 30, 1, 1, 1, c.trim);
      // The painting: two ranges in the mist under a sun in the clan's colour.
      const far = [20, 21, 23, 24, 23, 21, 20, 19], near = [18, 19, 18, 17, 16, 17, 19, 20];
      s.box(-4, 3, 16, 29, 1, 1, (x, y) => {
        const i = x + 4;
        if (y <= near[i]) return y === near[i] ? 0x54706a : 0x35504c;
        if (y <= far[i]) return y <= near[i] + 1 ? P.CREAM : 0x9db3a8;
        return Math.hypot(x - 1, y - 26) < 2.5 ? c.silk : P.CREAM;
      });
      // Crest above: a gilded cloud wheel; two hanging ribbons beside it as on a mounted scroll.
      s.pair(4, 4, 32, 40, 2, 2, c.silk2);
      relief(s, -3, 33, 2, 2, ['.####.', '#....#', '#.##.#', '#.##.#', '#....#', '.####.'], { '#': c.trimLight });
      // Below: a wave border.
      relief(s, -4, 11, 2, 2, ['.##..##.', '#..##..#'], { '#': c.trim });
    }),
    end(-1), end(1),
  ];
}

// ============================================================================ balustrade

/** Finished on both sides; half a post at either end, so sections set side by side share whole posts. */
function balustrade(c: Swatch): BoneDef[] {
  return [bone('rail', (s) => {
    s.box(-16, 15, 0, 1, 0, 6, c.stoneDark);
    // Posts with a sunk panel and a lotus-bud cap.
    s.pair(12, 15, 2, 11, 0, 6, c.stone).pair(12, 15, 12, 12, 1, 5, c.stoneDark).pair(12, 15, 13, 14, 0, 6, c.stoneLight).pair(13, 15, 15, 15, 1, 5, c.stoneLight);
    s.pair(14, 15, 15, 15, 2, 4, c.trim);
    // Carved slab between them.
    s.box(-12, 11, 2, 8, 2, 4, c.stoneDark);
    const cloud = ['..##......##..', '.#..#....#..#.', '.#.##.##.##.#.', '..#...##...#..', '...########...'];
    for (const z of [1, 5]) {
      ring(s, -12, 11, 2, 8, 1, z, z, c.stoneLight);
      relief(s, -7, 3, z, z, cloud, { '#': c.stoneLight });
      s.box(-1, 0, 5, 6, z, z, c.gem);
    }
    // Vase balusters carry a lacquered handrail shod in gold.
    for (const x of [1, 9]) s.pair(x, x + 1, 9, 10, 2, 4, c.stoneLight);
    s.box(-12, 11, 11, 12, 1, 5, c.lacquer).box(-12, 11, 13, 13, 2, 4, c.lacquerLight);
    s.pair(10, 11, 11, 13, 1, 5, c.trim).box(-2, 1, 11, 13, 1, 5, c.trim);
    const sunk = (x: number, y: number): Tone | null => ((x === 13 || x === 14 || x === -14 || x === -15) && y > 3 && y < 10 ? c.stoneDark : null);
    glaze(s, '+z', -16, 15, 2, 11, sunk);
    glaze(s, '-z', -16, 15, 2, 11, sunk);
  })];
}

export const ACCENTS: readonly TrimSpec[] = [
  { id: 'eaves_dougong_bracket', name: 'Dougong Eaves Bracket', category: 'accent', spans: [{ w: 1, h: 1 }], reach: 1.2, maxGlow: 0, bones: dougong },
  { id: 'wall_scroll_banner', name: 'Painted Silk Scroll Banner', category: 'accent', spans: [{ w: 1, h: 3 }], reach: 0.3, maxGlow: 0, bones: scrollBanner },
  { id: 'stone_balustrade_rail', name: 'Carved Balustrade', category: 'accent', spans: [{ w: 2, h: 1 }], reach: 0.45, maxGlow: 0.45, bones: balustrade },
];
