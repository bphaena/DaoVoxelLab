/** Bedroom and home: bed, screen, wardrobe, meditation mat, bonsai. */
import { defineProp, type Paint } from '../schema';
import * as C from '../palette';

export const carvedBed = defineProp({
  id: 'carved_bed',
  name: 'Carved Lacquer Bed',
  category: 'home',
  dims: { x: 8, y: 5, z: 5 },
  build(g) {
    // Gold-capped corner posts, taller at the head, joined by a dark rail.
    g.box(0, 1, 0, 7, 1, 4, C.WALNUT);
    for (const z of [0, 4]) {
      g.box(0, 0, z, 0, 3, z, C.EBONY).set(0, 4, z, C.GOLD);
      g.box(7, 0, z, 7, 2, z, C.EBONY).set(7, 3, z, C.GOLD);
    }
    // Headboard: vermilion panel with a gold flower carved on both sides.
    g.box(0, 2, 1, 0, 4, 3, C.LACQUER);
    for (const [y, z] of [[4, 2], [3, 1], [3, 3], [2, 2]]) g.face(0, y, z, '+x', C.GOLD).face(0, y, z, '-x', C.GOLD);
    g.face(0, 4, 2, '+y', C.GOLD);
    // Low footboard, open above.
    g.box(7, 2, 1, 7, 2, 3, C.LACQUER);
    g.face(7, 2, 2, '+x', C.GOLD);
    // White sheet, plump jade-ended pillow, and a red silk quilt with a gold band.
    for (let x = 1; x <= 6; x++) for (let z = 0; z <= 4; z++) g.face(x, 1, z, '+y', C.LINEN);
    g.box(1, 2, 1, 1, 2, 3, C.PORCELAIN);
    g.box(3, 2, 0, 6, 2, 4, C.SILK_RED);
    for (let z = 0; z < 5; z++) g.face(3, 2, z, '+y', C.LINEN).face(5, 2, z, '+y', C.GOLD);
    g.face(5, 2, 4, '+z', C.GOLD).face(5, 2, 0, '-z', C.GOLD).face(3, 2, 4, '+z', C.LINEN).face(3, 2, 0, '-z', C.LINEN);
  },
});

export const privacyScreen = defineProp({
  id: 'privacy_screen',
  name: 'Painted Folding Screen',
  category: 'home',
  dims: { x: 16, y: 9, z: 3 },
  build(g) {
    // The centre panel stands back; the wings fold forward, half a cell per column.
    const depth = (x: number): number => (x < 2 || x > 13 ? 2 : x < 4 || x > 11 ? 1 : 0);
    for (let x = 0; x < 16; x++) {
      const z = depth(x), post = x === 0 || x === 4 || x === 11 || x === 15;
      g.box(x, post ? 0 : 1, z, x, 7, z, post ? C.TIMBER : C.LINEN).set(x, 8, z, C.GOLD);
      if (!post) g.set(x, 1, z, C.LACQUER);
      for (let y = 2; y <= 7; y++) g.face(x, y, z, '-z', post ? C.TIMBER : C.PARCHMENT_SHADE);
    }
    // Centre: red sun over misty blue-green peaks.
    g.mural(0, 5, 2, [
      '......',
      '...ss.',
      '...ss.',
      'm.....',
      'Mm..m.',
      'MMmmMM',
    ], { s: C.SILK_RED, m: 0x8fbcae, M: 0x4a8a82 });
    // Wings, one motif each: a bamboo stalk and a plum branch. Columns listed top to bottom.
    const column = (x: number, tones: string): void => [...tones].forEach((ch, i) => {
      const c = ({ b: C.JADE_DARK, l: C.JADE, w: C.BARK, p: C.BLOSSOM_DEEP } as Record<string, number>)[ch];
      if (c !== undefined) g.face(x, 7 - i, depth(x), '+z', c);
    });
    column(1, '.l....');
    column(2, 'bbbbbb');
    column(3, '..l.l.');
    column(12, '.pw...');
    column(13, 'p.ww..');
    column(14, '..pwww');
  },
});

export const woodenWardrobe = defineProp({
  id: 'wooden_wardrobe',
  name: 'Lacquered Wardrobe',
  category: 'home',
  dims: { x: 9, y: 10, z: 5 },
  build(g) {
    // Dark case on four feet, framing the doors: 2.5 tall, a head above a 1.8-voxel cultivator.
    for (const x of [0, 8]) for (const z of [0, 3]) g.set(x, 0, z, C.EBONY);
    g.box(0, 1, 0, 8, 9, 3, C.TIMBER);
    for (const x of [1, 2, 3, 5, 6, 7]) for (let y = 2; y <= 8; y++) g.face(x, y, 0, '-z', C.WALNUT);
    // Two red door leaves with a dark gap between them, each with sunken panels above and below the handle.
    for (const x of [1, 5]) {
      g.box(x, 3, 3, x + 2, 8, 3, C.LACQUER);
      for (const y of [4, 7]) g.face(x + 1, y, 3, '+z', C.LACQUER_DEEP);
    }
    g.box(4, 3, 3, 4, 8, 3, C.INK);
    // Long brass handles either side of the gap.
    for (const x of [3, 5]) g.box(x, 5, 4, x, 6, 4, C.GOLD);
    // Drawer below with brass pulls.
    for (let x = 1; x <= 7; x++) g.face(x, 1, 3, '+z', C.WALNUT);
    for (const x of [2, 6]) g.face(x, 1, 3, '+z', C.GOLD);
  },
});

export const meditationMat = defineProp({
  id: 'meditation_mat',
  name: 'Meditation Mat & Incense',
  category: 'home',
  dims: { x: 11, y: 7, z: 7 },
  emissive: true,
  solid: false,
  build(g) {
    // Woven straw: a two-tone basket weave inside a dark red binding.
    g.box(0, 0, 0, 10, 0, 6, (x, _y, z) => ((x + z) % 2 ? C.STRAW : 0xcdaa58));
    for (const x of [0, 10]) g.box(x, 0, 0, x, 0, 6, C.SILK_DEEP);
    // Round crimson cushion with a gold flower stitched on top and gold piping.
    g.disc(1, 1, 1, 1, 5, C.SILK_RED);
    for (const [x, z] of [[3, 2], [2, 3], [4, 3], [3, 4]]) g.face(x, 1, z, '+y', C.GOLD);
    for (const x of [2, 3, 4]) g.face(x, 1, 5, '+z', C.GOLD).face(x, 1, 1, '-z', C.GOLD);
    for (const z of [2, 3, 4]) g.face(1, 1, z, '-x', C.GOLD).face(5, 1, z, '+x', C.GOLD);
    // Small bronze bowl of ash holding one brown incense stick, its red tip trailing smoke.
    g.box(7, 1, 2, 9, 1, 4, C.BRONZE);
    for (let x = 7; x <= 9; x++) for (let z = 2; z <= 4; z++) g.face(x, 1, z, '+y', C.STONE_LIGHT);
    g.face(8, 1, 4, '+z', C.GOLD).face(8, 1, 2, '-z', C.GOLD).face(7, 1, 3, '-x', C.GOLD).face(9, 1, 3, '+x', C.GOLD);
    g.box(8, 2, 3, 8, 3, 3, C.TIMBER).set(8, 4, 3, C.EMBER_DEEP);
    g.set(8, 5, 2, C.STEAM_THIN).set(9, 6, 2, C.STEAM_THIN);
  },
});

export const bonsaiStand = defineProp({
  id: 'bonsai_stand',
  name: 'Cherry Blossom Bonsai',
  category: 'home',
  dims: { x: 8, y: 8, z: 5 },
  // Light enough to kick over; two cuts, a Heavy or a rocket break it (`../loose.ts`).
  movable: { mass: 1.5, breaks: { blast: 1, heavy: true, bladeHits: 2 } },
  build(g) {
    // Low carved stand on four legs.
    for (const x of [2, 6]) for (const z of [0, 4]) g.set(x, 0, z, C.TIMBER);
    g.box(2, 1, 0, 6, 1, 4, C.WALNUT);
    // Shallow celadon dish with mossy soil.
    g.box(3, 2, 1, 5, 2, 3, C.CELADON);
    for (let x = 3; x <= 5; x++) for (let z = 1; z <= 3; z++) g.face(x, 2, z, '+y', C.MOSS);
    // The trunk leans right, doubles back left, and one limb reaches out low.
    for (const [x, y] of [[4, 3], [5, 3], [5, 4], [4, 4], [4, 5], [3, 5], [6, 4]]) g.set(x, y, 2, C.BARK);
    const petals: Paint = (x, y, z) => ((x * 7 + y * 3 + z * 5) % 4 === 0 ? C.BLOSSOM_LIGHT : (x + y * 2 + z) % 5 === 0 ? C.BLOSSOM_DEEP : C.BLOSSOM);
    g.plan(5, 5, 1, ['pp.', 'ppp', 'pp.'], { p: petals });
    g.plan(5, 0, 1, ['pp', 'pp'], { p: petals });
    g.plan(6, 0, 0, ['.ppp.', 'ppppp', 'ppppp', '.ppp.'], { p: petals });
    g.plan(7, 1, 1, ['ppp', '.pp'], { p: petals });
  },
});

export const HOME_PROPS = [carvedBed, privacyScreen, woodenWardrobe, meditationMat, bonsaiStand];
