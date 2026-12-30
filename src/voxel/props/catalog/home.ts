/** Bedroom and home: bed, screen, wardrobe, meditation mat, bonsai. */
import { defineProp, glow, type Paint } from '../schema';
import * as C from '../palette';

export const carvedBed = defineProp({
  id: 'carved_bed',
  name: 'Carved Lacquer Bed',
  category: 'home',
  dims: { x: 8, y: 5, z: 5 },
  build(g) {
    // Legs and a lacquered rail with gold inlay; the gap under the rail is what makes it a bed.
    for (const x of [0, 7]) for (const z of [0, 4]) g.set(x, 0, z, C.EBONY);
    g.box(0, 1, 0, 7, 1, 4, C.LACQUER_DEEP);
    for (const x of [2, 5]) g.face(x, 1, 4, '+z', C.GOLD);
    // Headboard: carved panel between gold-capped posts.
    g.box(0, 2, 0, 0, 4, 4, C.LACQUER_DEEP);
    g.box(0, 2, 1, 0, 3, 3, C.LACQUER);
    g.set(0, 4, 2, C.GOLD).set(0, 4, 0, C.GOLD).set(0, 4, 4, C.GOLD);
    // Low footboard.
    g.box(7, 2, 0, 7, 2, 4, C.LACQUER_DEEP).set(7, 2, 0, C.GOLD).set(7, 2, 4, C.GOLD);
    // Linen mattress, pillow with jade ends, quilt with a folded-back cream lining.
    g.box(1, 2, 0, 6, 2, 4, C.LINEN);
    g.box(1, 3, 1, 1, 3, 3, C.PORCELAIN).set(1, 3, 1, C.JADE).set(1, 3, 3, C.JADE);
    g.box(3, 2, 0, 6, 2, 4, C.SILK_RED);
    g.box(3, 3, 0, 3, 3, 4, C.LINEN);
    g.box(4, 3, 0, 6, 3, 4, C.SILK_RED);
    // Gold thread along the quilt.
    for (const z of [0, 2, 4]) g.face(5, 3, z, '+y', C.GOLD);
    g.face(4, 3, 1, '+y', C.SILK_DEEP).face(4, 3, 3, '+y', C.SILK_DEEP).face(6, 3, 1, '+y', C.SILK_DEEP).face(6, 3, 3, '+y', C.SILK_DEEP);
    g.face(5, 3, 4, '+z', C.GOLD);
  },
});

export const privacyScreen = defineProp({
  id: 'privacy_screen',
  name: 'Painted Folding Screen',
  category: 'home',
  dims: { x: 14, y: 9, z: 3 },
  build(g) {
    const depth = (x: number): number => (x < 2 || x > 11 ? 2 : x < 4 || x > 9 ? 1 : 0);
    const paper: Paint = C.PARCHMENT;
    for (let x = 0; x < 14; x++) {
      const z = depth(x), post = x === 0 || x === 4 || x === 9 || x === 13;
      if (post) g.box(x, 0, z, x, 7, z, C.LACQUER_DEEP).set(x, 8, z, C.GOLD);
      else g.box(x, 1, z, x, 7, z, paper).set(x, 1, z, C.LACQUER).set(x, 7, z, C.GOLD);
    }
    // Centre panel: red sun over misty blue-green mountains.
    g.mural(0, 5, 2, [
      '..ss',
      '..ss',
      'm...',
      'Mm.m',
      'MMmM',
    ], { s: C.SILK_RED, m: 0x7fb3a4, M: 0x3f7f78 });
    // Wings: bamboo on the left, a blossom branch on the right.
    const wing = (x: number, rows: string): void => {
      [...rows].forEach((ch, i) => {
        const c = ({ b: C.JADE_DARK, l: C.JADE, w: C.BARK, p: C.BLOSSOM_DEEP, q: C.BLOSSOM } as Record<string, number>)[ch];
        if (c !== undefined) g.face(x, 6 - i, depth(x), '+z', c);
      });
    };
    wing(1, 'l.l..');
    wing(2, 'bbbbb');
    wing(3, '.l.l.');
    wing(10, '.wwp.');
    wing(11, 'pq.ww');
    wing(12, 'q.p.w');
    // Plain back with a lacquer cross-rail.
    for (let x = 0; x < 14; x++) g.face(x, 4, depth(x), '-z', C.LACQUER);
  },
});

export const woodenWardrobe = defineProp({
  id: 'wooden_wardrobe',
  name: 'Lacquered Wardrobe',
  category: 'home',
  dims: { x: 9, y: 10, z: 4 },
  build(g) {
    g.box(0, 1, 0, 8, 8, 2, C.WALNUT);
    for (const x of [0, 8]) for (const z of [0, 3]) g.set(x, 0, z, C.EBONY);
    // Proud face frame around two inset lacquer doors and a drawer.
    g.front(3, 0, 1, [
      'ttttttttt',
      't...t...t',
      't...t...t',
      't..btb..t',
      't..btb..t',
      't...t...t',
      'ttttttttt',
      't.b...b.t',
    ], { t: C.TIMBER, b: C.GOLD });
    g.box(1, 3, 2, 3, 7, 2, C.LACQUER).box(5, 3, 2, 7, 7, 2, C.LACQUER);
    g.box(1, 1, 2, 7, 1, 2, C.PLANK);
    // Gold cloud inlay on the doors.
    for (const x of [2, 6]) g.face(x, 6, 2, '+z', C.GOLD).face(x, 4, 2, '+z', C.LACQUER_DEEP);
    for (const x of [1, 7]) g.face(x, 7, 2, '+z', C.LACQUER_DEEP).face(x, 3, 2, '+z', C.LACQUER_DEEP);
    // Cornice with upturned ends.
    g.box(0, 9, 0, 8, 9, 3, C.EBONY);
    for (const x of [0, 8]) g.set(x, 9, 3, C.GOLD);
    for (const x of [0, 8]) for (const z of [0, 2]) g.set(x, 1, z, C.TIMBER);
  },
});

export const meditationMat = defineProp({
  id: 'meditation_mat',
  name: 'Meditation Mat & Incense',
  category: 'home',
  dims: { x: 10, y: 6, z: 7 },
  emissive: true,
  solid: false,
  build(g) {
    // Woven straw: a two-tone basket weave inside a dark red binding.
    g.box(0, 0, 0, 9, 0, 6, (x, _y, z) => ((x + z) % 2 ? C.STRAW : C.STRAW_DARK));
    g.box(0, 0, 0, 0, 0, 6, C.SILK_DEEP).box(9, 0, 0, 9, 0, 6, C.SILK_DEEP);
    // Round indigo cushion with a gold lotus.
    g.disc(1, 1, 1, 1, 5, C.INDIGO);
    for (const [x, z] of [[3, 2], [2, 3], [4, 3], [3, 4]]) g.face(x, 1, z, '+y', C.GOLD);
    g.face(3, 1, 3, '+y', C.SILK_PINK);
    for (const x of [2, 3, 4]) g.face(x, 1, 5, '+z', C.GOLD);
    // Bronze burner: one glowing stick and a curl of smoke.
    g.box(7, 1, 2, 8, 1, 3, C.BRONZE_LIGHT);
    g.face(7, 1, 2, '+y', C.STONE_LIGHT).face(8, 1, 2, '+y', C.STONE_LIGHT).face(8, 1, 3, '+y', C.STONE_LIGHT);
    g.set(7, 2, 3, glow(0xff8a3a, 1.6));
    g.set(7, 3, 3, C.STEAM).set(8, 4, 3, C.STEAM).set(8, 5, 2, C.STEAM_THIN);
  },
});

export const bonsaiStand = defineProp({
  id: 'bonsai_stand',
  name: 'Cherry Blossom Bonsai',
  category: 'home',
  dims: { x: 8, y: 11, z: 5 },
  build(g) {
    // Pedestal: four legs, a stretcher, a gold-edged top.
    for (const x of [2, 6]) for (const z of [0, 4]) g.box(x, 0, z, x, 2, z, C.EBONY);
    g.box(3, 1, 1, 5, 1, 3, C.TIMBER);
    g.box(2, 3, 0, 6, 3, 4, C.TIMBER);
    for (const x of [3, 4, 5]) g.face(x, 3, 4, '+z', C.GOLD);
    // Shallow celadon dish with mossy soil.
    g.box(3, 4, 1, 5, 4, 3, C.CELADON);
    for (let x = 3; x <= 5; x++) for (let z = 1; z <= 3; z++) g.face(x, 4, z, '+y', C.MOSS);
    // The trunk leans right, doubles back left, and one limb reaches out low.
    g.set(4, 5, 2, C.BARK).set(5, 5, 2, C.BARK).set(5, 6, 2, C.BARK).set(4, 6, 2, C.BARK).set(4, 7, 2, C.BARK).set(3, 7, 2, C.BARK).set(3, 8, 2, C.BARK);
    g.set(6, 6, 2, C.BARK);
    const petals: Paint = (x, y, z) => ((x * 7 + y * 3 + z * 5) % 4 === 0 ? C.BLOSSOM_LIGHT : (x + y * 2 + z) % 5 === 0 ? C.BLOSSOM_DEEP : C.BLOSSOM);
    g.plan(7, 5, 1, ['pp.', 'ppp', 'pp.'], { p: petals });
    g.plan(9, 0, 0, ['.ppp..', 'pppppp', 'pppppp', '.pppp.'], { p: petals });
    g.plan(8, 0, 1, ['pp', 'pp'], { p: petals });
    g.plan(10, 1, 1, ['ppp', '.pp'], { p: petals });
    // A few fallen petals.
    g.face(3, 3, 4, '+y', C.BLOSSOM).face(6, 3, 1, '+y', C.BLOSSOM);
  },
});

export const HOME_PROPS = [carvedBed, privacyScreen, woodenWardrobe, meditationMat, bonsaiStand];
