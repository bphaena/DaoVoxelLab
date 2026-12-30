/** Lighting and street detail: lanterns, crates. */
import { defineProp, mix, type Paint } from '../schema';
import * as C from '../palette';

const BURLAP = mix(0xa89a78, 0x988a6a, 0.35, 6);

export const hangingPaperLantern = defineProp({
  id: 'hanging_paper_lantern',
  name: 'Red Paper Lantern',
  category: 'lighting',
  dims: { x: 5, y: 9, z: 5 },
  emissive: true,
  solid: false,
  mount: 'ceiling',
  build(g) {
    // Thin cord, gold caps, a barrel of paper with full-height ribs, a silk tassel.
    g.set(2, 8, 2, C.EBONY).box(1, 7, 1, 3, 7, 3, C.GOLD).box(1, 2, 1, 3, 2, 3, C.GOLD);
    const ribs: Paint = (x, _y, z) => ((Math.abs(x - 2) >= Math.abs(z - 2) ? z : x) === 2 ? C.LANTERN_BRIGHT : C.LANTERN_RIB);
    g.disc(0, 0, 3, 6, 5, ribs);
    g.set(2, 1, 2, C.SILK_RED).set(2, 0, 2, C.SILK_RED);
  },
});

export const stoneGardenLantern = defineProp({
  id: 'stone_garden_lantern',
  name: 'Stone Pagoda Lantern',
  category: 'lighting',
  dims: { x: 7, y: 10, z: 7 },
  emissive: true,
  build(g) {
    const stone = mix(C.STONE, C.STONE_LIGHT, 0.2, 2), roof = mix(C.STONE_DARK, C.MOSS, 0.2, 9);
    g.box(1, 0, 1, 5, 0, 5, C.STONE_DARK).box(2, 1, 2, 4, 1, 4, stone);
    g.plan(2, 2, 2, ['.s.', 'sss', '.s.'], { s: stone });
    // Firebox: corner posts around a warm core.
    g.box(1, 3, 1, 5, 3, 5, stone);
    for (const x of [1, 5]) for (const z of [1, 5]) g.box(x, 4, z, x, 5, z, stone);
    g.box(2, 4, 2, 4, 5, 4, C.LANTERN_CORE);
    // Pagoda roof: wide eave with raised corners, two steps, a finial.
    g.box(0, 6, 0, 6, 6, 6, roof);
    for (const x of [0, 6]) for (const z of [0, 6]) g.set(x, 7, z, C.STONE_LIGHT);
    g.box(1, 7, 1, 5, 7, 5, roof).box(2, 8, 2, 4, 8, 4, C.STONE);
    g.set(3, 9, 3, C.STONE_LIGHT);
  },
});

export const crateAndBarrelStack = defineProp({
  id: 'crate_and_barrel_stack',
  name: 'Crates, Barrel & Sack',
  category: 'lighting',
  dims: { x: 11, y: 5, z: 8 },
  build(g) {
    // Big crate: planks in a pale frame with a diagonal brace on every side.
    g.box(0, 0, 0, 4, 4, 4, (x, y, z) => {
      const edges = [x, y, z].filter((v) => v === 0 || v === 4).length;
      const across = x === 0 || x === 4 ? z : x;
      return edges >= 2 || (y < 4 && across === y) ? C.END_GRAIN : C.PLANK;
    });
    // Barrel: staves, two iron hoops, a lid.
    const staves: Paint = (x, _y, z) => ((x + z) % 2 ? C.PLANK : C.WALNUT);
    g.disc(6, 0, 0, 4, 5, staves);
    g.disc(6, 0, 1, 1, 5, C.IRON).disc(6, 0, 3, 3, 5, C.IRON);
    for (let x = 6; x <= 10; x++) for (let z = 0; z <= 4; z++) if (g.has(x, 4, z)) g.face(x, 4, z, '+y', x === 6 || x === 10 || z === 0 || z === 4 ? C.WALNUT : x % 2 ? C.OAK : C.PALE_WOOD);
    // Plump grain sack in front: full bag, neck pinched to one rope-tied tuft, a red stamp.
    g.box(4, 0, 5, 6, 1, 7, BURLAP).plan(2, 4, 5, ['.b.', 'bbb', '.b.'], { b: BURLAP });
    g.set(5, 3, 6, BURLAP);
    for (const [x, z] of [[4, 6], [6, 6], [5, 5], [5, 7]]) g.face(x, 2, z, '+y', C.BARK);
    g.face(5, 1, 7, '+z', C.SILK_RED);
  },
});

export const LIGHTING_PROPS = [hangingPaperLantern, stoneGardenLantern, crateAndBarrelStack];
