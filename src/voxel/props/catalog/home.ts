/** Bedroom and home: bed, screen, wardrobe, meditation mat, bonsai. */
import { defineProp, glow, type Paint } from '../schema';
import * as C from '../palette';

export const carvedBed = defineProp({
  id: 'carved_bed',
  name: 'Carved Lacquer Bed',
  category: 'home',
  dims: { x: 8, y: 5, z: 5 },
  build(g) {
    // Legs under a lacquered rail; the gap below the rail is what makes it a bed.
    for (const x of [0, 7]) for (const z of [0, 4]) g.set(x, 0, z, C.TIMBER);
    g.box(0, 1, 0, 7, 1, 4, C.WALNUT);
    // Headboard: carved vermilion panel between gold-capped posts.
    g.box(0, 2, 0, 0, 4, 4, C.TIMBER).box(0, 2, 1, 0, 3, 3, C.LACQUER);
    g.set(0, 4, 0, C.GOLD).set(0, 4, 4, C.GOLD).set(0, 4, 2, C.GOLD);
    // Low footboard.
    g.box(7, 2, 0, 7, 2, 4, C.TIMBER).set(7, 2, 0, C.GOLD).set(7, 2, 4, C.GOLD);
    // Linen mattress and a wide flat pillow with jade-embroidered ends.
    g.box(1, 2, 0, 6, 2, 4, C.LINEN);
    g.box(1, 3, 1, 2, 3, 3, C.PORCELAIN);
    for (const x of [1, 2]) g.face(x, 3, 3, '+z', C.JADE).face(x, 3, 1, '-z', C.JADE);
    // Vermilion silk quilt: cream lining folded back at the chest, one gold band.
    g.box(4, 2, 0, 6, 2, 4, C.SILK_RED).box(4, 3, 0, 6, 3, 4, C.SILK_RED).box(3, 3, 0, 3, 3, 4, C.LINEN);
    for (let z = 0; z < 5; z++) g.face(5, 3, z, '+y', C.GOLD);
    for (const y of [2, 3]) g.face(5, y, 4, '+z', C.GOLD).face(5, y, 0, '-z', C.GOLD);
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
  dims: { x: 11, y: 10, z: 6 },
  build(g) {
    // Hollow case: back, sides, floor and top.
    for (const x of [1, 9]) for (const z of [0, 2]) g.set(x, 0, z, C.EBONY);
    g.box(1, 1, 0, 9, 8, 0, C.TIMBER).box(1, 1, 1, 9, 2, 2, C.WALNUT).box(1, 8, 1, 9, 8, 2, C.WALNUT);
    for (const x of [1, 9]) g.box(x, 3, 1, x, 7, 2, C.WALNUT);
    // Two lighter panels on the back.
    for (const x of [2, 3, 4, 6, 7, 8]) for (let y = 2; y <= 7; y++) g.face(x, y, 0, '-z', C.PLANK);
    // Drawer with brass pulls.
    for (let x = 2; x <= 8; x++) g.face(x, 1, 2, '+z', C.PLANK);
    for (const x of [3, 7]) g.face(x, 1, 2, '+z', C.GOLD);
    // Left door shut: red lacquer, brass handle beside the opening.
    g.box(2, 3, 2, 5, 7, 2, C.LACQUER);
    for (const y of [5, 6]) g.face(5, y, 2, '+z', C.GOLD_LIGHT);
    for (const x of [2, 3, 4, 5]) g.face(x, 7, 2, '+z', C.LACQUER_DEEP).face(x, 3, 2, '+z', C.LACQUER_DEEP);
    // Right door thrown open towards the room.
    g.box(9, 3, 3, 9, 7, 5, C.LACQUER);
    for (const y of [5, 6]) g.face(9, y, 5, '+x', C.GOLD_LIGHT).face(9, y, 5, '-x', C.GOLD_LIGHT).face(9, y, 5, '+z', C.GOLD);
    // One indigo robe on a brass rail: wide shoulders, sleeves, cream collar, red sash.
    for (let x = 6; x <= 8; x++) for (let y = 3; y <= 6; y++) g.face(x, y, 0, '+z', C.EBONY);
    g.box(6, 7, 1, 8, 7, 1, C.GOLD);
    g.box(6, 6, 1, 8, 6, 1, C.INDIGO).box(7, 3, 1, 7, 5, 1, C.INDIGO).set(6, 5, 1, C.INDIGO).set(8, 5, 1, C.INDIGO);
    g.face(7, 6, 1, '+z', C.LINEN).face(7, 4, 1, '+z', C.SILK_RED);
    // Cornice one cell proud of the case, gold at the corners.
    g.box(0, 9, 0, 10, 9, 3, C.TIMBER);
    for (const x of [0, 10]) g.set(x, 9, 3, C.GOLD);
  },
});

export const meditationMat = defineProp({
  id: 'meditation_mat',
  name: 'Meditation Mat & Incense',
  category: 'home',
  dims: { x: 11, y: 5, z: 7 },
  emissive: true,
  solid: false,
  build(g) {
    // Woven straw: a two-tone basket weave inside a dark red binding.
    g.box(0, 0, 0, 10, 0, 6, (x, _y, z) => ((x + z) % 2 ? C.STRAW : 0xcdaa58));
    for (const x of [0, 10]) g.box(x, 0, 0, x, 0, 6, C.SILK_DEEP);
    // Round crimson cushion, gold piping and a gold tuft.
    g.disc(1, 1, 1, 1, 5, C.SILK_RED);
    g.face(3, 1, 3, '+y', C.GOLD);
    for (const x of [2, 3, 4]) g.face(x, 1, 5, '+z', C.GOLD).face(x, 1, 1, '-z', C.GOLD);
    for (const z of [2, 3, 4]) g.face(1, 1, z, '-x', C.GOLD).face(5, 1, z, '+x', C.GOLD);
    // Bronze censer: three legs, a square bowl with two raised ears, a glowing ember and thin smoke.
    for (const [x, z] of [[7, 1], [9, 1], [8, 3]]) g.set(x, 1, z, C.BRONZE_DARK);
    g.box(7, 2, 1, 9, 2, 3, C.BRONZE).set(8, 2, 2, glow(0xff6a24, 1.5));
    for (const x of [7, 9]) g.set(x, 3, 2, C.BRONZE_LIGHT);
    g.set(8, 3, 1, C.STEAM_THIN).set(8, 4, 2, C.STEAM_THIN);
  },
});

export const bonsaiStand = defineProp({
  id: 'bonsai_stand',
  name: 'Cherry Blossom Bonsai',
  category: 'home',
  dims: { x: 8, y: 8, z: 5 },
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
