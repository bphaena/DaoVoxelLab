/** Shop fittings for the carpenter, the tailor and the curio dealer. Quarter-scale props, pure data. */
import { defineProp, type Paint } from '../props/schema';
import * as C from '../props/palette';

const INDIGO = 0x2f4a86;
const PLUM = 0x7c3f78;

// ============================================================================ carpenter

export const carpenterDraftingBench = defineProp({
  id: 'carpenter_drafting_bench',
  name: "Carpenter's Drafting Bench",
  category: 'craft',
  dims: { x: 15, y: 9, z: 7 },
  build(g) {
    // Trestle bench, waist high: paired legs, a stretcher, a tool shelf, a thick pale top.
    for (const x of [1, 12]) for (const z of [1, 5]) g.box(x, 0, z, x, 2, z, C.WALNUT).set(x, 0, z, C.TIMBER);
    g.box(1, 1, 2, 1, 1, 4, C.TIMBER).box(12, 1, 2, 12, 1, 4, C.TIMBER).box(2, 1, 2, 11, 1, 4, (x) => (x % 3 ? C.PLANK : C.WALNUT));
    g.box(0, 3, 0, 13, 3, 6, (_x, _y, z) => (z % 3 === 1 ? C.PALE_WOOD : C.OAK));
    for (let x = 0; x <= 13; x++) g.face(x, 3, 6, '+z', x % 4 === 1 ? C.WALNUT : C.PLANK);
    // Offcuts and a glue pot on the shelf.
    g.box(3, 2, 2, 6, 2, 3, C.END_GRAIN).set(8, 2, 3, C.BRONZE).set(9, 2, 3, C.OAK);
    // Sloped drawing board: three steps up to the back, a sheet pinned over them, a house in blue line.
    g.box(1, 4, 1, 8, 4, 4, C.TIMBER).box(1, 5, 1, 8, 5, 3, C.TIMBER).box(1, 6, 1, 8, 6, 2, C.TIMBER).box(1, 7, 1, 8, 7, 1, C.TIMBER);
    for (let x = 2; x <= 7; x++) {
      for (const [y, z] of [[7, 1], [6, 2], [5, 3], [4, 4]]) g.face(x, y, z, '+y', C.PARCHMENT).face(x, y, z, '+z', C.PARCHMENT);
    }
    const line = (x: number, y: number, z: number, dir: '+y' | '+z'): void => void g.face(x, y, z, dir, C.COBALT);
    for (const x of [4, 5]) line(x, 7, 1, '+z');
    for (const x of [3, 4, 5, 6]) line(x, 6, 2, '+y');
    for (const x of [3, 6]) { line(x, 6, 2, '+z'); line(x, 5, 3, '+y'); line(x, 5, 3, '+z'); }
    for (const x of [3, 4, 5, 6]) line(x, 4, 4, '+y');
    g.face(7, 4, 4, '+z', C.SILK_RED);
    // Set square propped on the board's top edge.
    g.set(2, 8, 1, C.STEEL).set(3, 8, 1, C.STEEL);
    // Smoothing plane mid-stroke on a board, one curl of shaving, a mallet.
    g.box(9, 4, 4, 13, 4, 5, C.END_GRAIN).box(10, 5, 4, 12, 5, 4, C.WALNUT).set(12, 6, 4, C.EBONY).set(11, 6, 4, C.STEEL).set(9, 5, 5, C.STRAW);
    g.box(10, 4, 1, 12, 4, 1, C.OAK).box(12, 4, 0, 12, 5, 2, C.TIMBER);
    // Vice on the right end: iron jaw, a tommy bar through the screw.
    g.box(14, 2, 2, 14, 3, 4, C.IRON).set(13, 2, 3, C.IRON_LIGHT).set(14, 2, 5, C.IRON_LIGHT).set(14, 2, 1, C.IRON_LIGHT);
    // Frame saw hung on the front: oak frame, bright blade.
    g.box(4, 2, 6, 8, 2, 6, C.OAK).set(4, 1, 6, C.WALNUT).set(8, 1, 6, C.WALNUT).box(4, 0, 6, 8, 0, 6, C.STEEL);
  },
});

// ============================================================================ tailor

export const tailorMannequinStand = defineProp({
  id: 'tailor_mannequin_stand',
  name: "Tailor's Mannequin",
  category: 'home',
  dims: { x: 9, y: 10, z: 5 },
  build(g) {
    // Turned foot and pole, showing under the hem.
    g.box(2, 0, 2, 6, 0, 2, C.EBONY).box(4, 0, 0, 4, 0, 4, C.EBONY).face(4, 0, 2, '+y', C.GOLD).set(4, 1, 2, C.WALNUT);
    // Long skirt of cobalt silk: pale hem, folds in indigo down the sides, gold edge at the front opening.
    g.box(2, 2, 1, 6, 4, 3, C.COBALT).box(2, 2, 1, 6, 2, 3, C.LINEN);
    for (const y of [3, 4]) {
      g.face(4, y, 3, '+z', C.GOLD);
      for (const x of [3, 5]) g.face(x, y, 1, '-z', INDIGO);
      for (const x of [2, 6]) g.face(x, y, 2, x === 2 ? '-x' : '+x', INDIGO);
    }
    // Red sash, its two ends hanging at the side of the opening.
    g.box(3, 5, 1, 5, 5, 3, C.SILK_RED).set(5, 5, 4, C.SILK_DEEP).set(5, 4, 4, C.SILK_RED).set(5, 3, 4, C.SILK_RED).face(5, 3, 4, '+z', C.GOLD);
    // Chest with a crossed white collar.
    g.box(3, 6, 1, 5, 7, 3, C.COBALT);
    g.mural(3, 3, 6, ['l.l', '.l.'], { l: C.LINEN });
    for (const x of [3, 5]) g.face(x, 7, 2, '+y', C.LINEN);
    // Wide sleeves. The left one is finished in silk and gold; the right is still tacked linen, chalked in red.
    g.box(1, 7, 1, 2, 7, 3, C.COBALT).box(0, 6, 1, 1, 6, 3, C.COBALT).box(0, 5, 1, 0, 5, 3, C.GOLD);
    g.box(6, 7, 1, 7, 7, 3, C.LINEN).box(7, 6, 1, 8, 6, 3, C.LINEN).box(8, 5, 1, 8, 5, 3, C.PARCHMENT_SHADE);
    g.face(7, 7, 3, '+z', C.SILK_RED).face(7, 6, 3, '+z', C.SILK_RED);
    // Turned wooden neck and cap, the tape measure looped round it and falling down the back.
    g.set(4, 8, 2, C.OAK).set(4, 9, 2, C.WALNUT).set(4, 8, 1, C.GOLD_LIGHT);
    for (const y of [6, 7]) g.face(4, y, 1, '-z', C.GOLD_LIGHT);
  },
});

export const silkBoltRack = defineProp({
  id: 'silk_bolt_rack',
  name: 'Silk Bolt Rack',
  category: 'home',
  dims: { x: 13, y: 10, z: 6 },
  build(g) {
    // Ladder-back frame with three sloping shelves, deepest at the bottom.
    for (const x of [0, 12]) {
      g.box(x, 0, 0, x, 8, 0, C.TIMBER).box(x, 0, 1, x, 0, 5, C.TIMBER).box(x, 3, 1, x, 3, 4, C.TIMBER).box(x, 6, 1, x, 6, 3, C.TIMBER);
      g.box(x, 1, 5, x, 1, 5, C.GOLD).set(x, 4, 4, C.GOLD).set(x, 7, 3, C.GOLD).set(x, 9, 0, C.GOLD);
    }
    g.box(1, 0, 0, 11, 0, 5, C.WALNUT).box(1, 3, 0, 11, 3, 4, C.WALNUT).box(1, 6, 0, 11, 6, 3, C.WALNUT).box(1, 9, 0, 11, 9, 0, C.TIMBER);
    g.box(1, 1, 0, 11, 8, 0, (_x, y) => (y % 3 === 0 ? C.WALNUT : C.PALE_WOOD));
    /** Two cells by two: a bolt lying front to back, its pale roll end to the customer. */
    const bolt = (x: number, y: number, z1: number, tone: number, shade: number): void => {
      g.box(x, y, 1, x + 1, y + 1, z1, tone);
      for (let z = 1; z <= z1; z++) g.face(x, y + 1, z, '+y', shade);
      g.face(x, y, z1, '+z', shade).face(x + 1, y + 1, z1, '+z', C.LINEN);
    };
    const row = (y: number, z1: number, tones: readonly (readonly [number, number])[]): void => tones.forEach(([t, s], i) => bolt(1 + i * 2 + (i > 2 ? 1 : 0), y, z1, t, s));
    row(1, 4, [[C.SILK_RED, C.SILK_DEEP], [C.JADE, C.JADE_DARK], [C.GOLD, C.BRASS], [C.COBALT, INDIGO], [C.BLOSSOM, C.BLOSSOM_DEEP]]);
    row(4, 3, [[C.COBALT, INDIGO], [C.LINEN, C.PARCHMENT_SHADE], [PLUM, 0x5b2d5c], [C.CELADON, C.JADE], [C.SILK_RED, C.SILK_DEEP]]);
    row(7, 2, [[C.GOLD, C.BRASS], [C.BLOSSOM, C.BLOSSOM_DEEP], [C.CELADON, C.JADE]]);
    // One bolt pulled out on the top shelf, its crimson length falling over the front to the floor shelf.
    g.box(8, 7, 1, 11, 7, 2, C.SILK_RED).box(8, 7, 3, 10, 7, 3, C.SILK_RED).box(8, 5, 4, 10, 6, 4, C.SILK_RED).box(8, 4, 4, 10, 4, 4, C.GOLD);
    for (const y of [5, 6]) g.face(9, y, 4, '+z', C.GOLD_LIGHT);
  },
});

// ============================================================================ curios

/** One landscape across four leaves: the sun, two ranges falling to a lake, a crane on it, an old pine. */
const LANDSCAPE: readonly (readonly string[])[] = [
  ['...', 'ss.', 'ss.', '...', '..m', 'mmM', 'vvv'],
  ['...', '.m.', 'mmm', 'mmM', 'mMM', 'MMM', 'vvv'],
  ['...', '...', '...', 'm..', 'mm.', 'MMm', 'vwv'],
  ['.jj', 'jjj', '.bj', 'jb.', '.b.', '.bb', 'vvv'],
];

export const ornamentalFoldingScreen = defineProp({
  id: 'ornamental_folding_screen',
  name: 'Gilded Folding Screen',
  category: 'home',
  dims: { x: 16, y: 10, z: 3 },
  build(g) {
    const ink = { '.': C.GOLD, s: C.SILK_RED, w: C.PORCELAIN, m: C.JADE, M: C.JADE_DARK, j: C.JADE_DARK, b: C.BARK, v: C.COBALT };
    for (let p = 0; p < 4; p++) {
      const x0 = p * 4, z = p % 2 ? 0 : 1;
      // One leaf: lacquer stiles and rails, gold-leaf field, brocade foot.
      g.box(x0, 0, z, x0 + 3, 9, z, C.LACQUER_DEEP);
      g.box(x0, 0, z, x0, 9, z, C.EBONY);
      for (let x = x0 + 1; x <= x0 + 3; x++) {
        g.face(x, 1, z, '+z', C.BRASS);
        for (let y = 2; y <= 8; y++) {
          const ch = LANDSCAPE[p][8 - y][x - x0 - 1];
          g.face(x, y, z, '+z', ink[ch as keyof typeof ink]).face(x, y, z, '-z', y === 5 && x === x0 + 2 ? C.GOLD : C.LACQUER);
        }
      }
      // Gold caps on the top rail and at the foot.
      g.face(x0 + 2, 9, z, '+z', C.GOLD).face(x0 + 2, 0, z, '+z', C.GOLD);
    }
    // Feet that keep it from tipping.
    for (const x of [1, 9]) g.set(x, 0, 2, C.EBONY).set(x, 0, 0, C.EBONY);
    for (const x of [5, 14]) g.set(x, 0, 1, C.EBONY).set(x, 0, 2, C.EBONY);
  },
});

export const porcelainVaseStand = defineProp({
  id: 'porcelain_vase_stand',
  name: 'Porcelain Vase on Stand',
  category: 'loose',
  dims: { x: 4, y: 10, z: 4 },
  // Light and brittle: a kick carries it off, any cut or blast that reaches it breaks it.
  movable: { mass: 1.5, breaks: { blast: 1, heavy: true, bladeHits: 1 } },
  build(g) {
    // Carved stool with an open middle.
    for (const x of [0, 3]) for (const z of [0, 3]) g.box(x, 0, z, x, 1, z, C.EBONY).face(x, 0, z, z ? '+z' : '-z', C.GOLD);
    g.box(1, 1, 1, 2, 1, 2, C.TIMBER).box(0, 2, 0, 3, 2, 3, C.TIMBER);
    for (const x of [1, 2]) g.face(x, 2, 3, '+z', C.GOLD).face(x, 2, 0, '-z', C.GOLD);
    // Vase: narrow foot, full belly in blue and white, slim neck, blue lip.
    g.box(1, 3, 1, 2, 3, 2, C.COBALT).disc(0, 0, 4, 5, 4, C.PORCELAIN).box(1, 6, 1, 2, 6, 2, C.PORCELAIN).box(1, 7, 1, 2, 7, 2, C.COBALT);
    for (const [x, z, dir] of [[1, 3, '+z'], [2, 0, '-z'], [3, 1, '+x'], [0, 2, '-x']] as const) g.face(x, 5, z, dir, C.COBALT);
    for (const [x, z, dir] of [[2, 3, '+z'], [1, 0, '-z'], [3, 2, '+x'], [0, 1, '-x']] as const) g.face(x, 4, z, dir, C.COBALT);
    // A spray of peach blossom.
    g.set(1, 8, 1, C.BARK).set(0, 8, 1, C.BLOSSOM).set(1, 9, 1, C.BLOSSOM_LIGHT).set(2, 8, 2, C.BARK).set(3, 8, 2, C.BLOSSOM_DEEP).set(2, 9, 2, C.BLOSSOM).set(2, 9, 3, C.BLOSSOM_LIGHT);
  },
});

export const SHOPWARE_PROPS = [carpenterDraftingBench, tailorMannequinStand, silkBoltRack, ornamentalFoldingScreen, porcelainVaseStand];
