/**
 * The school's two quarter-scale props: the Technique Rune Workbench and the Technique Stele.
 *
 * Pure data, no three.js / DOM imports. Same rules as the prop catalog: front faces +Z, everything
 * is joined up (the "floating" tablets ride threads of Qi), the model touches all six sides of its box.
 *
 * To put them in the game, spread `DOJO_PROPS` into `PROPS` in `props/catalog/index.ts`: from then
 * on the renderer, the field and the shatter helper know them by id like any other prop. (This file
 * imports nothing from the catalog, so that import makes no cycle.)
 */
import * as C from '../props/palette';
import { defineProp, glow, hash, mix, type MicroPropDef, type Paint } from '../props/schema';

const OBSIDIAN = 0x211d2e;
const OBSIDIAN_SHEEN = 0x3a3452;
const OBSIDIAN_EDGE = 0x564d78;
const JADE_PALE = 0x7fcfa8;
const QI_LINE = glow(0x1f9fb8, 0.5);
const QI_SLOT = glow(0x35d3d8, 0.8);
const QI_HEART = glow(0xb4f7f4, 1.05);
const QI_THREAD = glow(0x2cb9cc, 0.55);

/** Centres of the five rune slots on the table top (cell x, z): the far one first, then clockwise. */
export const RUNE_SLOTS: readonly (readonly [number, number])[] = [[7, 2], [11, 3], [10, 6], [4, 6], [3, 3]];

export const techniqueWorkbench = defineProp({
  id: 'technique_workbench',
  name: 'Technique Rune Workbench',
  category: 'craft',
  dims: { x: 15, y: 13, z: 9 },
  emissive: true,
  build(g) {
    const stone: Paint = (x, y, z) => (hash(x, y, z, 21) < 0.14 ? OBSIDIAN_SHEEN : OBSIDIAN);
    // ---- two carved pedestals with jade panels, a low jade stretcher between them
    for (const x of [1, 10]) {
      g.box(x, 0, 1, x + 3, 0, 7, C.BRASS).box(x, 1, 1, x + 3, 2, 7, stone);
      g.box(x + 1, 1, 7, x + 2, 2, 7, C.JADE).face(x + 1, 2, 7, '+z', JADE_PALE).face(x + 2, 1, 7, '+z', C.JADE_DARK);
      for (const z of [3, 5]) for (const y of [1, 2]) g.face(x === 1 ? 1 : 13, y, z, x === 1 ? '-x' : '+x', y === 1 ? C.JADE : C.JADE_DARK);
    }
    g.box(5, 1, 4, 9, 1, 4, C.JADE_DARK);
    // ---- the top: one slab of obsidian in a jade rim, brass at the corners
    g.box(0, 3, 0, 14, 3, 8, stone);
    for (let x = 0; x <= 14; x++) for (const z of [0, 8]) g.set(x, 3, z, x === 0 || x === 14 ? C.GOLD : x === 1 || x === 13 ? C.BRASS : C.JADE_DARK);
    for (let z = 1; z <= 7; z++) for (const x of [0, 14]) g.set(x, 3, z, z === 1 || z === 7 ? C.BRASS : C.JADE_DARK);
    for (let x = 3; x <= 11; x += 2) g.face(x, 3, 8, '+z', JADE_PALE);
    // ---- the Rune Array: five slots round a gold seal, each tied to it by a line of Qi
    for (const [x, z] of [[7, 4], [9, 4], [8, 6], [6, 6], [5, 4]]) g.set(x, 3, z, QI_LINE);
    for (const [cx, cz] of RUNE_SLOTS) {
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) g.set(cx + dx, 3, cz + dz, QI_SLOT);
      g.set(cx, 3, cz, QI_HEART);
    }
    for (const [x, z] of [[6, 5], [8, 5], [7, 6], [6, 4], [8, 4]]) g.face(x, 3, z, '+y', C.BRASS);
    g.face(7, 3, 5, '+y', C.GOLD_LIGHT);
    // ---- three rune tablets riding threads of Qi above the back of the table, each with its own rune
    const tablet = (x: number, y: number, rune: readonly (readonly [number, number])[]): void => {
      g.box(x + 1, 4, 1, x + 1, y - 1, 1, QI_THREAD);
      g.box(x, y, 1, x + 2, y + 3, 1, C.JADE).box(x, y + 3, 1, x + 2, y + 3, 1, JADE_PALE).box(x, y, 1, x + 2, y, 1, C.JADE_DARK);
      for (const [dx, dy] of rune) g.set(x + dx, y + dy, 1, QI_HEART);
    };
    tablet(6, 9, [[1, 1], [1, 2]]);
    tablet(2, 7, [[0, 2], [1, 2], [1, 1]]);
    tablet(10, 7, [[1, 2], [1, 1], [2, 1]]);
    // ---- brush stand along the left end: a carved gallows with three brushes
    g.box(0, 4, 2, 0, 7, 2, C.EBONY).box(0, 4, 6, 0, 7, 6, C.EBONY).box(0, 8, 1, 0, 8, 7, C.WALNUT).set(0, 8, 1, C.GOLD).set(0, 8, 7, C.GOLD);
    for (const [z, tip] of [[3, C.INK], [5, C.SILK_RED]] as const) g.set(0, 7, z, C.GOLD).set(0, 6, z, C.PALE_WOOD).set(0, 5, z, tip);
    // ---- brass brazier on the right: a bowl on three feet, Qi fire in it
    for (const [x, z] of [[12, 5], [14, 5], [13, 7]]) g.set(x, 4, z, C.BRONZE_DARK);
    g.box(12, 5, 5, 14, 5, 7, C.BRASS);
    for (const [x, z] of [[12, 5], [14, 5], [12, 7], [14, 7]]) g.set(x, 6, z, C.GOLD);
    g.set(13, 6, 6, QI_HEART).box(13, 7, 6, 13, 8, 6, QI_SLOT).set(12, 6, 6, QI_LINE).set(14, 6, 6, QI_LINE).set(13, 6, 5, QI_LINE).set(13, 6, 7, QI_LINE).set(14, 7, 6, QI_LINE);
  },
});

/** Two columns of seal script on the jade, three signs each. '#' bright, '+' faded where the stone has worn. */
const SCRIPT = [
  '.#.#..###.',
  '..#....#..',
  '.#.#..#.#.',
  '..........',
  '.###..#...',
  '...#..###.',
  '.##...+.#.',
  '..........',
  '.#+#...#..',
  '.#.#..#+#.',
  '..#....#..',
];

export const techniqueStele = defineProp({
  id: 'technique_stele',
  name: 'Technique Stele',
  category: 'craft',
  dims: { x: 14, y: 16, z: 7 },
  emissive: true,
  build(g) {
    const rough = mix(C.STONE_DARK, C.STONE, 0.3, 5), slab = mix(C.STONE, C.STONE_LIGHT, 0.25, 6);
    // ---- plinth: two worn steps, moss in the joints, a jade lotus band
    g.box(0, 0, 0, 13, 0, 6, (x, y, z) => (hash(x, y, z, 31) < 0.22 ? C.MOSS : C.STONE_DARK));
    g.box(1, 1, 1, 12, 1, 5, rough);
    for (let x = 1; x <= 12; x++) g.face(x, 1, 5, '+z', x % 2 ? C.JADE_DARK : C.JADE);
    // ---- the monolith: a stone slab with a jade face let into it
    g.box(1, 2, 2, 12, 13, 4, slab);
    g.box(2, 2, 4, 11, 12, 4, (x, y, z) => (hash(x, y, z, 33) < 0.14 ? C.JADE : C.JADE_DARK));
    SCRIPT.forEach((row, r) => [...row].forEach((ch, i) => {
      if (ch !== '.') g.set(2 + i, 12 - r, 4, ch === '#' ? QI_SLOT : QI_LINE);
    }));
    // The back carries the school's crane in plain cut stone.
    for (const [x, y] of [[3, 9], [4, 8], [5, 7], [6, 6], [6, 7], [6, 8], [6, 9], [6, 10], [7, 6], [8, 7], [9, 8], [10, 9], [6, 4], [7, 5]]) g.face(x, y, 2, '-z', C.JADE);
    // ---- cap: curling shoulders round a jade pearl
    g.box(1, 14, 2, 12, 14, 4, rough).box(3, 15, 2, 10, 15, 4, C.STONE_DARK);
    for (const x of [0, 13]) g.box(x, 13, 2, x, 14, 4, C.STONE_LIGHT);
    g.box(6, 14, 4, 7, 15, 4, C.JADE).face(6, 15, 4, '+z', JADE_PALE);
    // ---- the years: a broken corner, a crack, moss creeping up from the foot
    g.clear(10, 15, 2).clear(10, 15, 3).clear(10, 15, 4).clear(13, 14, 2).clear(13, 14, 3).clear(12, 14, 2);
    for (const [x, y] of [[12, 11], [11, 10], [1, 7], [2, 6], [12, 5]]) g.face(x, y, 4, '+z', C.SLATE_DARK);
    g.clear(1, 10, 4).clear(1, 9, 4).clear(12, 6, 4).clear(12, 13, 4);
    for (const [x, y] of [[1, 2], [1, 3], [12, 2], [1, 4]]) g.set(x, y, 4, C.MOSS);
    g.set(2, 2, 5, C.MOSS).set(3, 2, 5, C.MOSS).set(11, 2, 5, C.MOSS);
  },
});

export const DOJO_PROPS: readonly MicroPropDef[] = [techniqueWorkbench, techniqueStele];
