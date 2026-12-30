/** Civic, court and jail: desk, cell bars, notice board, strongbox, throne. */
import { defineProp, type MicroGrid, type Paint } from '../schema';
import * as C from '../palette';

export const magistrateDesk = defineProp({
  id: 'magistrate_desk',
  name: "Magistrate's Desk",
  category: 'civic',
  dims: { x: 15, y: 8, z: 6 },
  build(g) {
    // Altar-style desk: panelled ends, overhanging top with upturned gold tips.
    g.box(1, 0, 1, 2, 2, 4, C.LACQUER_DEEP).box(12, 0, 1, 13, 2, 4, C.LACQUER_DEEP);
    g.box(3, 0, 3, 11, 2, 3, C.TIMBER);
    g.box(0, 3, 0, 14, 3, 5, C.EBONY);
    for (const z of [0, 5]) g.pair(0, 3, z, C.GOLD);
    // Red cloth over the front: gold hem and a gold sun disc.
    g.box(3, 0, 5, 11, 3, 5, C.SILK_RED).box(3, 3, 0, 11, 3, 4, C.SILK_RED);
    for (let x = 3; x <= 11; x++) g.face(x, 0, 5, '+z', C.GOLD);
    g.mural(5, 6, 1, ['gdg', 'gdg'], { g: C.GOLD, d: C.SILK_DEEP });
    // Open case file with lines of text, inkstone beside it.
    for (let x = 6; x <= 8; x++) for (const z of [2, 3]) g.face(x, 3, z, '+y', x === 7 ? C.PARCHMENT_SHADE : C.PARCHMENT);
    g.set(9, 4, 2, C.INK).set(10, 4, 2, C.IRON_DARK).face(10, 4, 2, '+y', 0x4a5a78);
    // Brush stand: little gallows with three hanging brushes.
    g.box(11, 4, 1, 11, 7, 1, C.LACQUER_DEEP).box(14, 4, 1, 14, 7, 1, C.LACQUER_DEEP).box(12, 7, 1, 13, 7, 1, C.LACQUER_DEEP);
    g.set(12, 6, 1, C.OAK).set(12, 5, 1, C.LINEN).set(13, 6, 1, C.OAK).set(13, 5, 1, C.INK);
    // Stacked scrolls.
    const roll = (x: number, y: number, z: number, rod: number): void => {
      g.box(x, y, z, x + 3, y, z, C.PARCHMENT).set(x, y, z, rod).set(x + 3, y, z, rod);
    };
    roll(1, 4, 1, C.SILK_DEEP); roll(1, 4, 2, C.JADE_DARK); roll(1, 5, 1, C.GOLD);
    // Gavel block (jingtang mu) near the judge's right hand.
    g.box(3, 4, 4, 4, 4, 4, C.LACQUER_DEEP).face(3, 4, 4, '+y', C.GOLD).face(4, 4, 4, '+y', C.GOLD);
  },
});

export const ironJailBarsPanel = defineProp({
  id: 'iron_jail_bars_panel',
  name: 'Iron Cell Bars',
  category: 'civic',
  dims: { x: 4, y: 12, z: 1 },
  build(g) {
    // Bars on every other cell, so panels tile side by side without a doubled bar.
    for (const x of [0, 2]) g.box(x, 0, 0, x, 11, 0, C.IRON).set(x, 11, 0, C.IRON_LIGHT);
    for (const y of [1, 6, 10]) g.box(0, y, 0, 3, y, 0, C.IRON_DARK);
    // Golden padlock hanging from the middle rail, keyhole on both sides.
    g.set(1, 5, 0, C.STEEL_SHADE).set(1, 4, 0, C.GOLD).set(2, 4, 0, C.GOLD).set(1, 3, 0, C.GOLD).set(2, 3, 0, C.GOLD).set(2, 5, 0, C.STEEL_SHADE);
    for (const side of ['+z', '-z'] as const) g.face(1, 4, 0, side, C.GOLD_LIGHT).face(2, 3, 0, side, C.INK);
  },
});

export const noticeBoardProp = defineProp({
  id: 'notice_board_prop',
  name: 'Village Notice Board',
  category: 'civic',
  dims: { x: 13, y: 12, z: 5 },
  build(g) {
    for (const x of [1, 11]) g.box(x, 0, 2, x, 9, 2, C.TIMBER).set(x, 0, 1, C.STONE_DARK).set(x, 0, 3, C.STONE_DARK);
    // Framed plank board.
    g.box(2, 3, 2, 10, 8, 2, (_x, y) => (y % 2 ? C.WALNUT : C.PLANK));
    g.box(2, 2, 2, 10, 2, 2, C.TIMBER);
    // Notices: decree, wanted poster, two small slips. s = seal, k = ink, h = portrait.
    g.mural(2, 2, 3, [
      'ppp.www..',
      'pkp.whw.y',
      'pkp.whw.y',
      'ppp.www..',
      '.s..wrw.p',
      'yy.......',
    ], { p: C.PARCHMENT, w: C.LINEN, k: C.INK, h: 0x5a4030, r: C.SILK_RED, s: C.SILK_RED, y: C.PARCHMENT_SHADE });
    // Slate roof: two slopes and a ridge with upturned gold ends.
    const tile: Paint = (x) => (x % 2 ? C.SLATE : C.SLATE_DARK);
    g.box(0, 9, 0, 12, 9, 1, tile).box(0, 9, 3, 12, 9, 4, tile);
    g.box(0, 10, 1, 12, 10, 3, tile);
    g.box(1, 11, 2, 11, 11, 2, C.SLATE_DARK).pair(0, 11, 2, C.GOLD);
    g.box(2, 9, 2, 10, 9, 2, C.TIMBER);
  },
});

/** Strongbox body shared by the shut and open chest: 7 wide, 3 tall, z 1..4. */
const strongbox = (g: MicroGrid): void => {
  g.box(0, 0, 1, 6, 2, 4, (x) => (x % 2 ? C.PLANK : C.OAK));
  for (const x of [0, 3, 6]) g.box(x, 0, 1, x, 2, 4, C.IRON);
  g.box(0, 0, 1, 6, 0, 4, C.IRON_DARK);
  for (const x of [0, 6]) for (const y of [1, 2]) g.face(x, y, 4, '+z', C.IRON_LIGHT);
};

export const treasuryChest = defineProp({
  id: 'treasury_chest',
  name: 'Treasury Strongbox',
  category: 'civic',
  dims: { x: 7, y: 5, z: 6 },
  build(g) {
    strongbox(g);
    // Domed lid, iron straps, big gold clasp.
    g.box(0, 3, 1, 6, 3, 4, (x) => (x % 2 ? C.PLANK : C.OAK)).box(0, 4, 2, 6, 4, 3, (x) => (x % 2 ? C.OAK : C.PLANK));
    for (const x of [0, 3, 6]) g.box(x, 3, 1, x, 3, 4, C.IRON).box(x, 4, 2, x, 4, 3, C.IRON);
    g.box(3, 2, 5, 3, 3, 5, C.GOLD).face(3, 2, 5, '+z', C.INK);
    for (const x of [2, 4]) g.face(x, 2, 4, '+z', C.GOLD).face(x, 3, 4, '+z', C.GOLD);
    g.set(3, 0, 0, C.IRON_DARK).set(3, 3, 0, C.IRON_DARK);
  },
  variants: {
    open: {
      dims: { x: 7, y: 7, z: 6 },
      build(g) {
        strongbox(g);
        g.box(3, 2, 5, 3, 2, 5, C.GOLD);
        // Lid thrown back: planks with iron straps, dark lining inside.
        g.box(0, 3, 0, 6, 6, 0, (x) => (x % 2 ? C.PLANK : C.OAK));
        for (const x of [0, 3, 6]) g.box(x, 3, 0, x, 6, 0, C.IRON);
        for (let x = 1; x <= 5; x++) for (let y = 3; y <= 5; y++) g.face(x, y, 0, '+z', C.SILK_DEEP);
        g.set(3, 6, 1, C.GOLD);
        // Heaped coins with a jade and a ruby on top.
        const coins: Paint = (x, y, z) => ((x + y + z) % 3 === 0 ? C.GOLD_LIGHT : (x * 2 + z) % 5 === 0 ? C.BRASS : C.GOLD);
        g.box(1, 2, 2, 5, 2, 3, coins);
        g.box(1, 3, 2, 5, 3, 3, coins).box(2, 4, 2, 4, 4, 2, coins).set(3, 4, 3, coins);
        g.set(4, 4, 3, C.JADE).set(3, 5, 2, C.SILK_RED);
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
    // Tall back: crimson panel in a gold frame, a coiled gold dragon across it.
    g.box(2, 4, 0, 10, 11, 0, C.GOLD).box(2, 2, 0, 10, 3, 0, C.LACQUER_DEEP);
    g.box(3, 4, 0, 9, 10, 0, C.LACQUER);
    g.mural(0, 3, 5, [
      '..gGgg.',
      '.g...g.',
      '.g.r...',
      '..gGg..',
      '.....g.',
      '.gGgg..',
    ], { g: C.GOLD, G: C.GOLD_LIGHT, r: C.SILK_PINK });
    // Crest: flying eaves, horned dragon crown and flaming pearl.
    g.pair(1, 11, 0, C.GOLD).pair(1, 12, 0, C.GOLD_LIGHT).pair(0, 12, 0, C.GOLD).pair(0, 13, 0, C.GOLD_LIGHT);
    g.box(3, 12, 0, 9, 12, 0, C.LACQUER_DEEP).box(4, 13, 0, 8, 13, 0, C.GOLD);
    g.pair(4, 14, 0, C.GOLD_LIGHT).set(6, 14, 0, C.SILK_RED).set(6, 12, 0, C.JADE);
    g.set(6, 13, 0, C.GOLD_LIGHT);
    g.face(6, 14, 0, '+z', 0xff7a50);
  },
});

export const CIVIC_PROPS = [magistrateDesk, ironJailBarsPanel, noticeBoardProp, treasuryChest, imperialThrone];
