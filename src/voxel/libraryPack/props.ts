/**
 * Scholarly props: ten quarter-scale pieces for the Imperial Archive. Pure data.
 *
 * | Prop                       | Size (cells) | Solid | Glows          | Notes                                 |
 * | historian_chronicle_desk   | 15 9 7       | yes   | oil lamp       | the chronicle roll runs over the front |
 * | royal_manual_pedestal      | 8 10 8       | yes   | seal           | variant `empty`: the manual is taken   |
 * | book_copying_press         | 12 12 7      | yes   |                | carved block, platen and screw         |
 * | tall_ladder_bookshelf      | 16 16 6      | yes   |                | backs onto a wall                      |
 * | celestial_armillary_sphere | 11 14 11     | yes   | pearl          |                                        |
 * | seal_stamp_cabinet         | 11 9 5       | yes   |                | six drawers, seals on top           |
 * | wax_sealed_tome_stack      | 4 4 4        | no    |                | loose: can be kicked and thrown        |
 * | reading_alcove_table       | 12 10 8      | yes   | candle         | bench, table and moon-window back      |
 * | hanging_scroll_rack        | 15 12 4      | yes   |                | three mounted scrolls                  |
 * | scholar_lantern_stand      | 5 11 5       | no    | paper lantern  | slim: nobody snags on it               |
 */
import { BLAST_CORE } from '../hardness';
import * as C from '../props/palette';
import { defineProp, glow, hash, type MicroGrid, type MicroPropDef, type Paint } from '../props/schema';

// Book cloth: the blue-wrapped cases of an imperial collection, with jade, russet and plain paper among them.
const INDIGO = 0x3d5f96;
const INDIGO_LIGHT = 0x5a80b8;
const RUSSET = 0xa84a30;
const OCHRE = 0xcf9a44;
/** Softer than a street lantern: these burn beside a reader, several to a room. */
const LAMP_FLAME = glow(0xffc04a, 1.3);
const LAMP_PAPER = glow(0xffb45a, 0.85);
const LAMP_PAPER_DIM = glow(0xf08c3c, 0.6);
const ROYAL_SEAL = glow(0xffc04a, 0.7);
const WARD_JADE = glow(0x58e0b0, 0.5);
const PEARL = glow(0x9cf0dc, 0.7);

export const historianChronicleDesk = defineProp({
  id: 'historian_chronicle_desk',
  name: "Historian's Chronicle Desk",
  category: 'civic',
  dims: { x: 15, y: 9, z: 7 },
  emissive: true,
  build(g) {
    // Two drawer pedestals, a modesty panel between them, a top with upturned gold-capped ends.
    for (const x of [1, 11]) {
      g.box(x, 0, 1, x + 2, 1, 5, C.WALNUT);
      for (const y of [0, 1]) g.face(x + 1, y, 5, '+z', C.BRASS);
    }
    g.box(4, 0, 2, 10, 1, 2, C.TIMBER);
    g.box(0, 2, 0, 14, 2, 6, C.WALNUT);
    for (let x = 0; x < 15; x++) g.face(x, 2, 6, '+z', C.TIMBER).face(x, 2, 0, '-z', C.TIMBER);
    for (const z of [0, 6]) g.pair(0, 2, z, C.GOLD);
    // The chronicle: a long roll opened across the top, its tail hanging to the floor in front.
    g.box(5, 3, 1, 9, 3, 1, C.PARCHMENT_SHADE).pair(4, 3, 1, C.SILK_DEEP);
    for (let z = 2; z <= 6; z++) for (let x = 5; x <= 9; x++) g.face(x, 2, z, '+y', x % 2 === 0 && z > 2 && !(x === 8 && z === 4) ? C.INK : C.PARCHMENT);
    for (let x = 5; x <= 9; x++) g.face(x, 2, 6, '+z', C.PARCHMENT);
    g.box(5, 0, 6, 9, 1, 6, C.PARCHMENT);
    for (const x of [6, 8]) g.face(x, 1, 6, '+z', C.INK);
    g.face(5, 0, 6, '+z', C.SILK_RED);
    // Finished annals on the left, wrapped in blue cloth with paper edges.
    for (const [y, x0, x1, tone] of [[3, 0, 3, INDIGO], [4, 0, 3, RUSSET], [5, 1, 3, INDIGO_LIGHT]] as const) {
      g.box(x0, y, 1, x1, y, 3, tone);
      for (let x = x0; x <= x1; x++) g.face(x, y, 3, '+z', x === x0 ? tone : C.PARCHMENT);
    }
    g.face(2, 5, 2, '+y', C.PARCHMENT);
    // Inkstone, then a celadon pot of brushes.
    g.box(10, 3, 4, 11, 3, 5, C.STONE_DARK).face(10, 3, 4, '+y', C.INK).face(11, 3, 4, '+y', C.INK);
    g.box(11, 3, 1, 12, 4, 2, C.CELADON);
    g.box(11, 5, 1, 11, 6, 1, C.OAK).set(11, 7, 1, C.INK).set(12, 5, 2, C.OAK).set(12, 6, 2, C.INK);
    // Brass oil lamp on a stem at the far corner.
    g.set(14, 3, 1, C.BRASS).box(14, 4, 1, 14, 6, 1, C.BRASS).set(14, 7, 1, C.GOLD_LIGHT).set(14, 8, 1, LAMP_FLAME);
  },
});

/** Stepped plinth, jade-veined shaft and brocade cushion, up to y = 6. */
const manualPlinth = (g: MicroGrid): void => {
  g.box(0, 0, 0, 7, 0, 7, C.STONE_DARK).box(1, 1, 1, 6, 1, 6, C.STONE_LIGHT);
  for (const x of [1, 6]) for (const z of [1, 6]) g.set(x, 1, z, C.GOLD);
  g.box(2, 2, 2, 5, 4, 5, C.JADE_DARK);
  for (const x of [2, 5]) for (const z of [2, 5]) g.box(x, 2, z, x, 4, z, C.STONE_LIGHT);
  for (const t of [3, 4]) g.set(t, 3, 5, WARD_JADE).set(t, 3, 2, WARD_JADE);
  g.box(1, 5, 1, 6, 5, 6, C.STONE_LIGHT);
  for (let t = 1; t <= 6; t++) g.face(t, 5, 6, '+z', C.GOLD).face(t, 5, 1, '-z', C.GOLD).face(1, 5, t, '-x', C.GOLD).face(6, 5, t, '+x', C.GOLD);
  g.box(1, 6, 2, 6, 6, 5, C.SILK_RED);
  for (const x of [1, 6]) for (const z of [2, 5]) g.set(x, 6, z, C.GOLD);
};

export const royalManualPedestal = defineProp({
  id: 'royal_manual_pedestal',
  name: 'Royal Manual Pedestal',
  category: 'civic',
  dims: { x: 8, y: 10, z: 8 },
  emissive: true,
  build(g) {
    manualPlinth(g);
    // The manual leans back on an ebony rest: indigo boards, gold corners, a title slip under a glowing seal.
    g.box(2, 7, 3, 5, 9, 3, C.EBONY);
    g.box(1, 7, 4, 6, 9, 4, INDIGO);
    g.box(3, 8, 4, 4, 8, 4, ROYAL_SEAL);
    g.mural(4, 1, 7, ['gbppbg', 'bb..bb', 'gbppbg'], { g: C.GOLD, b: INDIGO, p: C.PARCHMENT });
    for (let x = 1; x <= 6; x++) g.face(x, 9, 4, '+y', C.PARCHMENT);
  },
  variants: {
    empty: {
      dims: { x: 8, y: 7, z: 8 },
      build(g) {
        manualPlinth(g);
        // A dent in the cushion where the book stood.
        for (const x of [3, 4]) for (const z of [3, 4]) g.face(x, 6, z, '+y', C.SILK_DEEP);
      },
    },
  },
});

export const bookCopyingPress = defineProp({
  id: 'book_copying_press',
  name: 'Book Copying Press',
  category: 'craft',
  dims: { x: 12, y: 12, z: 7 },
  build(g) {
    // Heavy bench on four legs with a lower shelf of blank paper.
    for (const x of [0, 11]) for (const z of [0, 5]) g.box(x, 0, z, x, 2, z, C.EBONY);
    g.box(1, 1, 1, 10, 1, 5, C.TIMBER).box(2, 2, 2, 5, 2, 5, C.RICE).box(7, 2, 2, 9, 2, 5, C.PARCHMENT);
    g.box(0, 3, 0, 11, 3, 6, C.WALNUT);
    for (let x = 0; x < 12; x++) g.face(x, 3, 6, '+z', C.TIMBER);
    // Press frame: two posts, a gold-capped head beam, an iron screw with its turning bar.
    for (const x of [1, 7]) g.box(x, 4, 2, x, 9, 2, C.LACQUER).box(x, 4, 1, x, 4, 3, C.TIMBER);
    g.box(0, 9, 2, 8, 10, 2, C.LACQUER).set(0, 10, 2, C.GOLD).set(8, 10, 2, C.GOLD);
    g.box(4, 7, 2, 4, 11, 2, C.IRON_LIGHT).box(3, 8, 2, 5, 8, 2, C.OAK).set(4, 8, 2, C.IRON_LIGHT).set(4, 8, 3, C.OAK);
    // Platen over an inked block, with a sheet half drawn out towards the copyist.
    g.box(2, 6, 1, 6, 6, 4, C.PALE_WOOD);
    g.box(3, 5, 1, 5, 5, 3, C.OAK);
    g.box(2, 4, 1, 6, 4, 5, C.EBONY);
    for (let x = 2; x <= 6; x++) g.face(x, 4, 5, '+y', x % 2 ? C.INK : C.PARCHMENT).face(x, 3, 6, '+y', C.PARCHMENT).face(x, 3, 6, '+z', C.PARCHMENT);
    // Finished books at the right, and the dabber in its dish of ink.
    g.box(9, 4, 1, 11, 4, 3, INDIGO).box(9, 5, 1, 11, 5, 3, C.JADE_DARK).box(9, 6, 1, 10, 6, 3, INDIGO_LIGHT);
    for (const [y, x1] of [[4, 11], [5, 11], [6, 10]]) for (let x = 10; x <= x1; x++) g.face(x, y, 3, '+z', C.PARCHMENT);
    g.box(9, 4, 5, 10, 4, 5, C.STONE_DARK).face(9, 4, 5, '+y', C.INK).set(10, 5, 5, C.SILK_RED);
  },
});

export const tallLadderBookshelf = defineProp({
  id: 'tall_ladder_bookshelf',
  name: 'Tall Ladder Bookshelf',
  category: 'craft',
  dims: { x: 16, y: 16, z: 6 },
  build(g) {
    // Case: three bays of five shelves under a gold-tipped cornice.
    g.box(0, 0, 0, 15, 15, 0, C.TIMBER);
    for (const x of [0, 5, 10, 15]) g.box(x, 0, 0, x, 15, 2, C.TIMBER);
    for (const y of [0, 3, 6, 9, 12]) g.box(1, y, 1, 14, y, 2, C.WALNUT);
    g.box(0, 15, 0, 15, 15, 2, C.LACQUER);
    for (const x of [0, 15]) g.set(x, 15, 2, C.GOLD);
    for (const x of [5, 10]) g.face(x, 15, 2, '+z', C.GOLD);
    for (let x = 0; x < 16; x++) for (let y = 0; y < 15; y++) g.face(x, y, 0, '-z', x % 5 === 0 ? C.TIMBER : C.WALNUT);
    // Each pigeonhole is four wide, two high: spines upright, cases lying flat, or rolled scrolls.
    const SPINES = [INDIGO, C.JADE, RUSSET, INDIGO_LIGHT, OCHRE, C.JADE_DARK];
    for (let row = 0; row < 5; row++) for (let bay = 0; bay < 3; bay++) {
      const y = row * 3 + 1, x0 = bay * 5 + 1, kind = (row * 2 + bay) % 4;
      for (let i = 0; i < 4; i++) {
        const x = x0 + i, pick = Math.floor(hash(x, y, 0, 23) * SPINES.length);
        if (kind === 0 || kind === 2) {
          const tall = hash(x, y, 1, 5) < 0.72;
          g.box(x, y, 1, x, y + (tall ? 1 : 0), 1, SPINES[pick]);
          g.face(x, y + (tall ? 1 : 0), 1, '+z', i % 2 ? C.PARCHMENT : SPINES[pick]);
        } else if (kind === 1) {
          // Cloth cases lying flat, paper edges out, a title slip on each.
          const low = SPINES[(row + bay * 2) % SPINES.length], high = SPINES[(row + bay * 2 + 3) % SPINES.length];
          g.box(x, y, 1, x, y, 2, low).face(x, y, 2, '+z', i === 0 ? low : C.PARCHMENT);
          if (i < 3) g.set(x, y + 1, 1, high).face(x, y + 1, 1, '+z', i === 2 ? high : C.PARCHMENT_SHADE);
        } else {
          // Scroll ends: pale paper round a dark rod.
          g.box(x, y, 1, x, y, 2, C.PARCHMENT).face(x, y, 2, '+z', i % 2 ? C.PARCHMENT : C.SILK_DEEP);
          if (i === 1 || i === 2) g.set(x, y + 1, 1, C.LINEN).face(x, y + 1, 1, '+z', i === 1 ? C.SILK_DEEP : C.LINEN);
        }
      }
    }
    // Ladder leaning on the cornice, one cell nearer the shelf every five rungs' height.
    for (const x of [11, 14]) g.box(x, 0, 5, x, 5, 5, C.OAK).box(x, 5, 4, x, 10, 4, C.OAK).box(x, 10, 3, x, 15, 3, C.OAK);
    for (const [y, z] of [[1, 5], [3, 5], [6, 4], [8, 4], [11, 3], [13, 3]]) g.box(12, y, z, 13, y, z, C.END_GRAIN);
    for (const x of [11, 14]) g.face(x, 15, 3, '+y', C.BRASS);
  },
});

export const celestialArmillarySphere = defineProp({
  id: 'celestial_armillary_sphere',
  name: 'Celestial Armillary Sphere',
  category: 'civic',
  dims: { x: 11, y: 14, z: 11 },
  emissive: true,
  build(g) {
    const mid = 5, cy = 8;
    // Square bronze footing with a water-level channel, and a stem up to the rings.
    g.box(0, 0, 0, 10, 0, 10, (x, _y, z) => (Math.max(Math.abs(x - mid), Math.abs(z - mid)) >= 4 ? C.BRONZE_DARK : null));
    g.box(mid, 0, 1, mid, 0, 9, C.BRONZE_DARK).box(1, 0, mid, 9, 0, mid, C.BRONZE_DARK);
    g.box(4, 0, 4, 6, 1, 6, C.BRONZE).box(mid, 2, mid, mid, 3, mid, C.BRONZE_LIGHT);
    // Four dragon posts: verdigris bodies, gold heads holding up the horizon ring.
    for (const x of [1, 9]) for (const z of [1, 9]) g.box(x, 1, z, x, 7, z, C.VERDIGRIS).set(x, 4, z, C.BRONZE_LIGHT).set(x, 8, z, C.GOLD).set(x, 9, z, C.GOLD_LIGHT);
    /** Cells of the shell `r - 0.5 .. r + 0.5` that `keep` accepts, relative to the middle. */
    const ring = (r: number, keep: (dx: number, dy: number, dz: number) => boolean, tone: Paint): void => {
      for (let dy = -5; dy <= 5; dy++) for (let dz = -5; dz <= 5; dz++) for (let dx = -5; dx <= 5; dx++) {
        const d = Math.hypot(dx, dy, dz);
        if (d >= r - 0.5 && d < r + 0.5 && keep(dx, dy, dz)) g.set(mid + dx, cy + dy, mid + dz, tone);
      }
    };
    ring(5, (_x, _y, z) => z === 0, C.BRONZE_LIGHT); // meridian
    ring(5, (_x, y) => y === 0, C.BRASS); // horizon
    ring(4, (x, y) => Math.abs(y - x * 0.55) < 0.56, C.GOLD); // ecliptic, tilted inside the others
    // Polar axis and the pearl of the sky in the middle.
    g.box(mid, 4, mid, mid, 12, mid, C.BRONZE_LIGHT);
    for (const [dx, dy, dz] of [[0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) g.set(mid + dx, cy + dy, mid + dz, PEARL);
    g.face(mid, 13, mid, '+y', C.GOLD_LIGHT);
  },
});

export const sealStampCabinet = defineProp({
  id: 'seal_stamp_cabinet',
  name: 'Seal Stamp Cabinet',
  category: 'civic',
  dims: { x: 11, y: 9, z: 5 },
  build(g) {
    // Case on bracket feet: three rows of two drawers, each with a long brass pull.
    for (const x of [0, 10]) for (const z of [0, 3]) g.set(x, 0, z, C.EBONY);
    g.box(0, 1, 0, 10, 6, 3, C.WALNUT).box(0, 6, 0, 10, 6, 4, C.TIMBER).box(0, 0, 3, 10, 0, 3, C.EBONY);
    for (const x of [0, 10]) for (let y = 1; y <= 5; y++) g.face(x, y, 3, '+z', C.TIMBER);
    for (let y = 1; y <= 5; y++) for (let x = 1; x <= 9; x++) {
      const seam = y % 2 === 0 || x === 5;
      g.face(x, y, 3, '+z', seam ? C.EBONY : C.LACQUER);
    }
    for (const y of [1, 3, 5]) for (const x of [2, 3, 7, 8]) g.face(x, y, 3, '+z', C.GOLD);
    for (const x of [0, 10]) g.set(x, 6, 4, C.GOLD);
    for (let x = 1; x <= 9; x++) for (let y = 1; y <= 5; y++) g.face(x, y, 0, '-z', C.TIMBER);
    // On top: the great jade seal with its gold knob, two lesser seals, the vermilion paste dish.
    g.box(1, 7, 1, 2, 7, 2, C.JADE).set(1, 8, 1, C.GOLD).set(2, 8, 2, C.GOLD);
    g.set(4, 7, 2, C.PORCELAIN).set(4, 8, 2, C.LACQUER).set(5, 7, 1, C.STONE_DARK);
    g.box(7, 7, 1, 9, 7, 2, C.PORCELAIN);
    for (const x of [7, 8, 9]) for (const z of [1, 2]) g.face(x, 7, z, '+y', C.SILK_RED);
  },
});

export const waxSealedTomeStack = defineProp({
  id: 'wax_sealed_tome_stack',
  name: 'Wax-Sealed Tomes',
  category: 'loose',
  dims: { x: 4, y: 4, z: 4 },
  solid: false,
  // Cloth and paper: light, hard to hurt with a blade, and only a close blast scatters the pages.
  movable: { mass: 1.5, breaks: { blast: BLAST_CORE, heavy: false, bladeHits: 0 } },
  build(g) {
    // Three tomes laid crosswise; paper shows on the open edges, cloth on the spines.
    const tome = (y: number, x0: number, z0: number, x1: number, z1: number, cloth: number, spine: '-x' | '-z'): void => {
      g.box(x0, y, z0, x1, y, z1, cloth);
      if (spine === '-x') {
        for (let x = x0 + 1; x <= x1; x++) g.face(x, y, z1, '+z', C.PARCHMENT).face(x, y, z0, '-z', C.PARCHMENT);
        for (let z = z0; z <= z1; z++) g.face(x1, y, z, '+x', C.PARCHMENT_SHADE);
      } else {
        for (let z = z0 + 1; z <= z1; z++) g.face(x0, y, z, '-x', C.PARCHMENT).face(x1, y, z, '+x', C.PARCHMENT);
        for (let x = x0; x <= x1; x++) g.face(x, y, z1, '+z', C.PARCHMENT_SHADE);
      }
    };
    tome(0, 0, 0, 3, 3, INDIGO, '-x');
    tome(1, 0, 0, 2, 3, RUSSET, '-z');
    tome(2, 0, 1, 3, 3, C.JADE_DARK, '-x');
    // A cord over the top tome, tied under a blob of red wax.
    for (let z = 1; z <= 3; z++) g.face(1, 2, z, '+y', C.GOLD);
    g.face(1, 2, 3, '+z', C.GOLD);
    g.set(1, 3, 2, C.SILK_RED);
  },
});

export const readingAlcoveTable = defineProp({
  id: 'reading_alcove_table',
  name: 'Reading Alcove',
  category: 'home',
  dims: { x: 12, y: 10, z: 8 },
  emissive: true,
  build(g) {
    // Back panel: lacquer frame around a round moon window of oiled paper, latticed in dark wood.
    g.box(0, 0, 0, 11, 9, 0, C.TIMBER);
    g.box(0, 9, 0, 11, 9, 0, C.LACQUER).pair(0, 9, 0, C.GOLD);
    for (let y = 3; y <= 8; y++) for (let x = 2; x <= 9; x++) {
      const r = Math.hypot(x - 5.5, y - 5.5);
      if (r < 3.3) g.face(x, y, 0, '+z', C.RICE).face(x, y, 0, '-z', C.RICE);
    }
    // A plum branch painted across the moon.
    for (const [x, y] of [[3, 4], [4, 5], [5, 5], [6, 6], [7, 7]]) g.face(x, y, 0, '+z', C.BARK);
    for (const [x, y] of [[4, 6], [7, 6], [6, 7], [8, 6]]) g.face(x, y, 0, '+z', C.BLOSSOM_DEEP);
    // Cushioned bench with low arms.
    g.box(0, 0, 1, 11, 1, 3, C.WALNUT).box(1, 2, 1, 10, 2, 2, C.JADE);
    for (const x of [3, 8]) for (const z of [1, 2]) g.face(x, 2, z, '+y', C.GOLD);
    for (const x of [0, 11]) g.box(x, 2, 1, x, 3, 2, C.TIMBER).set(x, 3, 2, C.GOLD);
    // Table: two trestles, a pale top with a dark rim.
    for (const x of [2, 9]) g.box(x, 0, 5, x, 2, 6, C.EBONY);
    g.box(1, 3, 4, 10, 3, 7, C.OAK);
    for (let x = 1; x <= 10; x++) g.face(x, 3, 7, '+z', C.WALNUT).face(x, 3, 4, '-z', C.WALNUT);
    // An open book, a cup of tea, a candle in a brass dish.
    for (const z of [5, 6]) g.set(4, 4, z, C.RICE).set(6, 4, z, C.RICE).face(5, 3, z, '+y', C.SILK_DEEP);
    g.face(4, 4, 5, '+y', C.INK).face(6, 4, 6, '+y', C.INK);
    g.set(2, 4, 6, C.CELADON).face(2, 4, 6, '+y', C.TEA);
    g.set(9, 4, 5, C.BRASS).set(9, 5, 5, C.LINEN).set(9, 6, 5, LAMP_FLAME);
  },
});

export const hangingScrollRack = defineProp({
  id: 'hanging_scroll_rack',
  name: 'Hanging Scroll Rack',
  category: 'home',
  dims: { x: 15, y: 12, z: 4 },
  build(g) {
    // Frame on splayed feet, its top rail curling up at gold ends.
    for (const x of [1, 13]) g.box(x, 0, 1, x, 10, 1, C.TIMBER).box(x, 0, 0, x, 0, 3, C.EBONY);
    g.box(0, 10, 1, 14, 10, 1, C.LACQUER).pair(0, 11, 1, C.GOLD).box(1, 1, 1, 13, 1, 1, C.TIMBER);
    /** A mounted scroll: rod, brocade border, painted paper, weighted roller. Both sides are finished. */
    const scroll = (x0: number, width: number, bottom: number, cloth: number, rows: readonly string[]): void => {
      const x1 = x0 + width - 1;
      g.box(x0, bottom, 1, x1, 9, 1, cloth);
      g.box(x0, bottom, 1, x1, bottom, 2, C.WALNUT);
      g.face(x0, bottom, 2, '+z', C.GOLD).face(x1, bottom, 2, '+z', C.GOLD);
      g.mural(1, x0, 9 - rows.length, rows, { p: C.RICE, b: cloth, k: C.INK, m: 0x4a8a82, l: 0x9cc4b4, s: C.SILK_RED, r: C.BLOSSOM_DEEP, w: C.BARK });
    };
    scroll(2, 3, 3, INDIGO, ['pkp', 'ppp', 'pkp', 'pkp', 'pps']); // calligraphy
    scroll(6, 3, 2, C.SILK_DEEP, ['pps', 'pmp', 'mml', 'lpp', 'pmm', 'mmm']); // mountains over mist
    scroll(10, 3, 3, C.JADE_DARK, ['rpp', 'wrp', 'pwp', 'prw', 'ppw']); // plum branch
    // A few rolled scrolls resting along the foot rail.
    g.box(3, 2, 1, 4, 2, 1, C.PARCHMENT).face(3, 2, 1, '+z', C.SILK_DEEP);
  },
});

export const scholarLanternStand = defineProp({
  id: 'scholar_lantern_stand',
  name: "Scholar's Lantern Stand",
  category: 'lighting',
  dims: { x: 5, y: 11, z: 5 },
  emissive: true,
  solid: false,
  build(g) {
    // Cross foot and a slim post with a jade knop.
    g.box(0, 0, 2, 4, 0, 2, C.EBONY).box(2, 0, 0, 2, 0, 4, C.EBONY);
    for (const [x, z] of [[0, 2], [4, 2], [2, 0], [2, 4]]) g.set(x, 0, z, C.GOLD);
    g.box(2, 1, 2, 2, 4, 2, C.TIMBER).set(2, 3, 2, C.JADE);
    // Square paper lantern in an ebony frame; two panes carry a stroke of calligraphy.
    g.box(1, 5, 1, 3, 5, 3, C.EBONY);
    g.box(1, 6, 1, 3, 8, 3, (x, y, z) => (x !== 2 && z !== 2 ? C.EBONY : y === 7 ? LAMP_PAPER : LAMP_PAPER_DIM));
    // Pagoda cap with lifted gold corners.
    g.box(0, 9, 0, 4, 9, 4, C.LACQUER_DEEP);
    for (const x of [0, 4]) for (const z of [0, 4]) g.set(x, 10, z, C.GOLD);
    g.box(1, 10, 1, 3, 10, 3, C.LACQUER).set(2, 10, 2, C.GOLD);
  },
});

/** The pack's props, ready to spread into the catalog. */
export const LIBRARY_PROPS: readonly MicroPropDef[] = [
  historianChronicleDesk, royalManualPedestal, bookCopyingPress, tallLadderBookshelf, celestialArmillarySphere,
  sealStampCabinet, waxSealedTomeStack, readingAlcoveTable, hangingScrollRack, scholarLanternStand,
];
