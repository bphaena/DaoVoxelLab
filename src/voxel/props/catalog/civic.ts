/** Civic, court and jail: desk, cell bars, notice board, strongbox, throne. */
import { defineProp, type MicroGrid, type Paint } from '../schema';
import * as C from '../palette';

export const magistrateDesk = defineProp({
  id: 'magistrate_desk',
  name: "Magistrate's Desk",
  category: 'civic',
  dims: { x: 15, y: 8, z: 6 },
  build(g) {
    // Panelled pedestals under a long bare-wood top with gold corners.
    g.box(1, 0, 1, 3, 1, 4, C.WALNUT).box(11, 0, 1, 13, 1, 4, C.WALNUT);
    for (const x of [2, 12]) g.face(x, 1, 4, '+z', C.GOLD);
    g.box(4, 0, 3, 10, 1, 3, C.TIMBER);
    g.box(0, 2, 0, 14, 2, 5, C.WALNUT);
    for (let x = 0; x < 15; x++) g.face(x, 2, 5, '+z', C.TIMBER);
    for (const z of [0, 5]) g.pair(0, 2, z, C.GOLD);
    // Red cloth hanging down the front only: gold fringe, gold sun.
    g.box(4, 0, 4, 10, 1, 4, C.SILK_RED);
    for (let x = 4; x <= 10; x++) g.face(x, 2, 5, '+z', C.SILK_RED).face(x, 2, 5, '+y', C.SILK_RED).face(x, 0, 4, '+z', C.GOLD);
    for (const x of [6, 7, 8]) g.face(x, 1, 4, '+z', C.GOLD);
    g.face(7, 2, 5, '+z', C.GOLD);
    // Three scrolls in a pyramid, rod ends to the front.
    for (const [x, y] of [[1, 3], [3, 3], [2, 4]]) g.box(x, y, 1, x, y, 3, C.PARCHMENT).face(x, y, 3, '+z', C.SILK_DEEP).face(x, y, 1, '-z', C.SILK_DEEP);
    // Open case file, then an inkstone with its black pool.
    for (const x of [6, 7]) for (const z of [2, 3]) g.face(x, 2, z, '+y', x === 7 && z === 3 ? C.PARCHMENT_SHADE : C.PARCHMENT);
    g.box(9, 3, 3, 10, 3, 3, C.STONE_DARK).face(9, 3, 3, '+y', C.INK);
    // Gavel block near the judge's hand.
    g.box(4, 3, 4, 5, 3, 4, C.EBONY).face(4, 3, 4, '+y', C.GOLD);
    // Celadon brush stand: two brushes upright, bristles up, one taller than the other.
    g.box(11, 3, 1, 13, 3, 2, C.CELADON);
    for (const [x, z, top] of [[11, 1, 6], [13, 1, 7]]) g.box(x, 4, z, x, top, z, C.OAK).set(x, top, z, C.INK);
  },
});

/** Bars on every other cell, so panels tile side by side with even gaps across the seam. */
const cellBars = (g: MicroGrid): void => {
  for (const x of [0, 2]) g.box(x, 0, 0, x, 11, 0, C.IRON_LIGHT);
  for (const y of [1, 10]) g.box(0, y, 0, 3, y, 0, C.IRON);
};

export const ironJailBarsPanel = defineProp({
  id: 'iron_jail_bars_panel',
  name: 'Iron Cell Bars',
  category: 'civic',
  dims: { x: 4, y: 12, z: 1 },
  build(g) {
    cellBars(g);
    // Golden padlock: solid body with a keyhole, its steel shackle looped over two bars.
    g.box(0, 4, 0, 2, 5, 0, C.GOLD);
    for (const side of ['+z', '-z'] as const) g.face(1, 4, 0, side, C.BRONZE_DARK);
    g.set(0, 6, 0, C.STEEL).set(2, 6, 0, C.STEEL).box(0, 7, 0, 2, 7, 0, C.STEEL);
  },
  // The rest of the wall: one locked panel is the door, the others are plain.
  variants: { plain: { dims: { x: 4, y: 12, z: 1 }, build: cellBars } },
});

export const noticeBoardProp = defineProp({
  id: 'notice_board_prop',
  name: 'Village Notice Board',
  category: 'civic',
  dims: { x: 13, y: 10, z: 5 },
  build(g) {
    // Eye level for a 1.8-voxel reader: the paper spans 0.5 to 1.75, the ridge tops out at 2.5.
    for (const x of [1, 11]) g.box(x, 0, 2, x, 7, 2, C.WALNUT).set(x, 0, 1, C.STONE_DARK).set(x, 0, 3, C.STONE_DARK);
    // One dark board in a paler frame, so the paper pops.
    g.box(2, 1, 2, 10, 6, 2, C.TIMBER).box(2, 1, 2, 10, 1, 2, C.WALNUT).box(2, 7, 2, 10, 7, 2, C.TIMBER);
    // Three sheets of different sizes: t = a stroke of ink, s = red seal.
    g.mural(2, 2, 2, [
      'ppppp..qq',
      'ptptp..qs',
      'ptptp....',
      'ppspp.www',
      '......wtw',
    ], { p: C.PARCHMENT, w: C.RICE, q: C.PARCHMENT_SHADE, t: 0x6a5a48, s: C.SILK_RED });
    // Slate roof: two slopes and a ridge with upturned gold ends.
    const tile: Paint = (x) => (x % 2 ? C.SLATE : C.SLATE_DARK);
    g.box(0, 7, 0, 12, 7, 1, tile).box(0, 7, 3, 12, 7, 4, tile);
    g.box(0, 8, 1, 12, 8, 3, tile);
    g.box(1, 9, 2, 11, 9, 2, C.SLATE_DARK).pair(0, 9, 2, C.GOLD);
  },
});

/** Iron straps run up the box and over the lid at these columns. */
const strap = (x: number): boolean => x === 1 || x === 5;
const banded: Paint = (x) => (strap(x) ? C.IRON : C.PLANK);

/** Plank box with a flush gold lock plate, 7 x 2 x 5. */
const strongbox = (g: MicroGrid): void => {
  g.box(0, 0, 0, 6, 1, 4, banded);
  for (const x of [2, 3, 4]) g.face(x, 1, 4, '+z', C.GOLD);
};

export const treasuryChest = defineProp({
  id: 'treasury_chest',
  name: 'Treasury Strongbox',
  category: 'civic',
  dims: { x: 7, y: 5, z: 5 },
  build(g) {
    strongbox(g);
    // Dark iron seam, then the lid rounding off front and back with the straps running over it.
    g.box(0, 2, 0, 6, 2, 4, C.IRON_DARK).box(0, 3, 0, 6, 3, 4, banded).box(0, 4, 1, 6, 4, 3, banded);
    // Lock plate over the seam, with its keyhole.
    for (const x of [2, 3, 4]) g.face(x, 2, 4, '+z', C.GOLD_LIGHT);
    g.face(3, 1, 4, '+z', C.INK);
  },
  variants: {
    open: {
      dims: { x: 7, y: 6, z: 5 },
      build(g) {
        strongbox(g);
        g.box(0, 2, 0, 6, 2, 4, C.IRON_DARK);
        // Lid thrown back against its hinges, plain wood inside.
        g.box(0, 3, 0, 6, 5, 0, banded).box(0, 5, 0, 6, 5, 0, C.IRON_DARK);
        for (let x = 1; x <= 5; x++) for (const y of [3, 4]) g.face(x, y, 0, '+z', C.WALNUT);
        // Coins filling the box to the rim, with a few loose heaps.
        const coins: Paint = (x, y, z) => ((x + y + z) % 3 === 0 ? C.GOLD_LIGHT : (x * 2 + z) % 5 === 0 ? C.BRASS : C.GOLD);
        g.box(1, 2, 1, 5, 2, 3, coins);
        g.box(1, 3, 1, 3, 3, 1, coins).set(2, 3, 2, coins).set(3, 3, 2, coins).set(5, 3, 2, coins).set(4, 3, 3, coins);
      },
    },
  },
});

export const imperialThrone = defineProp({
  id: 'imperial_throne',
  name: 'Dragon Throne',
  category: 'civic',
  dims: { x: 13, y: 15, z: 10 },
  build(g) {
    // Two-step dais, gold-edged, with a red carpet up the middle.
    g.box(0, 0, 0, 12, 0, 9, C.STONE_LIGHT).box(1, 1, 0, 11, 1, 7, C.LACQUER_DEEP);
    for (let x = 1; x <= 11; x++) g.face(x, 1, 7, '+z', C.GOLD);
    for (let x = 5; x <= 7; x++) {
      for (const z of [8, 9]) g.face(x, 0, z, '+y', C.SILK_RED);
      for (const z of [5, 6, 7]) g.face(x, 1, z, '+y', C.SILK_RED);
      g.face(x, 0, 9, '+z', C.SILK_RED).face(x, 1, 7, '+z', C.SILK_RED);
    }
    // Seat with a crimson cushion.
    g.box(3, 2, 1, 9, 2, 4, C.LACQUER_DEEP).box(3, 3, 1, 9, 3, 4, C.GOLD);
    g.box(4, 3, 2, 8, 3, 4, C.SILK_RED);
    for (const x of [4, 6, 8]) g.face(x, 2, 4, '+z', C.GOLD);
    // Arms ending in dragon heads: raised brow, red eye, jaw.
    for (const x of [2, 10]) {
      g.box(x, 2, 1, x, 4, 4, C.GOLD).box(x, 2, 2, x, 3, 3, C.LACQUER);
      g.set(x, 4, 5, C.GOLD_LIGHT).set(x, 5, 4, C.GOLD_LIGHT).set(x, 5, 3, C.GOLD);
      g.face(x, 5, 4, '+z', C.SILK_RED);
    }
    // Tall back: crimson panel in a gold frame, a horned dragon's face on it.
    g.box(2, 4, 0, 10, 11, 0, C.GOLD).box(2, 2, 0, 10, 3, 0, C.LACQUER_DEEP);
    g.box(3, 4, 0, 9, 10, 0, C.LACQUER);
    g.mural(0, 3, 5, [
      'g.....g',
      'gg.g.gg',
      '.ggggg.',
      '.geGeg.',
      'g.GGG.g',
      '..g.g..',
    ], { g: C.GOLD, G: C.GOLD_LIGHT, e: C.JADE_DARK });
    // Crest: flying eaves, horned dragon crown and flaming pearl.
    g.pair(1, 11, 0, C.GOLD).pair(1, 12, 0, C.GOLD_LIGHT).pair(0, 12, 0, C.GOLD).pair(0, 13, 0, C.GOLD_LIGHT);
    g.box(3, 12, 0, 9, 12, 0, C.LACQUER_DEEP).box(4, 13, 0, 8, 13, 0, C.GOLD);
    g.pair(4, 14, 0, C.GOLD_LIGHT).set(6, 14, 0, C.SILK_RED).set(6, 12, 0, C.JADE);
    g.set(6, 13, 0, C.GOLD_LIGHT);
    g.face(6, 14, 0, '+z', 0xff7a50);
  },
});

export const CIVIC_PROPS = [magistrateDesk, ironJailBarsPanel, noticeBoardProp, treasuryChest, imperialThrone];
