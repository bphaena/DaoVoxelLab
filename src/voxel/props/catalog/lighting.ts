/** Lighting and street detail: lanterns, crates. */
import { defineProp, mix, type Paint } from '../schema';
import * as C from '../palette';

const BURLAP = mix(0xb59c72, 0xa58c64, 0.35, 6);

export const hangingPaperLantern = defineProp({
  id: 'hanging_paper_lantern',
  name: 'Red Paper Lantern',
  category: 'lighting',
  dims: { x: 5, y: 9, z: 5 },
  emissive: true,
  solid: false,
  mount: 'ceiling',
  build(g) {
    // Cord, gold cap, ribbed paper globe, gold knot, tassel.
    g.set(2, 8, 2, C.OAK);
    g.plan(7, 1, 1, ['.g.', 'ggg', '.g.'], { g: C.GOLD });
    const ribs: Paint = (x, _y, z) => ((x + z) % 2 ? C.LANTERN_RIB : C.LANTERN_RED);
    g.box(1, 6, 1, 3, 6, 3, ribs).disc(0, 0, 4, 5, 5, ribs).box(1, 3, 1, 3, 3, 3, ribs);
    // The candle shows through the middle of the paper.
    for (const [x, z] of [[2, 0], [2, 4], [0, 2], [4, 2]]) g.set(x, 4, z, C.LANTERN_CORE);
    g.set(2, 2, 2, C.GOLD).set(2, 1, 2, C.SILK_RED).set(2, 0, 2, C.SILK_RED);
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
  dims: { x: 11, y: 7, z: 9 },
  build(g) {
    // Big crate: pale planks in a dark frame with a diagonal brace on every side.
    g.box(0, 0, 0, 4, 4, 4, (x, y, z) => {
      const edges = [x, y, z].filter((v) => v === 0 || v === 4).length;
      const across = x === 0 || x === 4 ? z : x;
      return edges >= 2 || across === y ? C.WALNUT : C.END_GRAIN;
    });
    // On top of it, an open tray of peaches.
    g.box(0, 5, 0, 3, 5, 3, C.WALNUT);
    for (let x = 0; x <= 3; x++) g.face(x, 5, 3, '+z', C.OAK);
    for (let z = 0; z <= 3; z++) g.face(0, 5, z, '-x', C.OAK).face(3, 5, z, '+x', C.OAK);
    g.box(1, 6, 1, 2, 6, 2, (x, _y, z) => (x === z ? 0xf0a070 : C.BLOSSOM_DEEP)).set(2, 6, 1, C.JADE);
    // Barrel: staves, two iron hoops, a lid.
    const staves: Paint = (x, _y, z) => ((x + z) % 2 ? C.PLANK : C.WALNUT);
    g.disc(6, 0, 0, 4, 5, staves);
    g.disc(6, 0, 1, 1, 5, C.IRON).disc(6, 0, 3, 3, 5, C.IRON);
    for (let x = 6; x <= 10; x++) for (let z = 0; z <= 4; z++) if (g.has(x, 4, z)) g.face(x, 4, z, '+y', x === 6 || x === 10 || z === 0 || z === 4 ? C.WALNUT : x % 2 ? C.OAK : C.PALE_WOOD);
    // Plump grain sack in front: rounded belly, shoulders, neck tied with cord, flared mouth.
    g.disc(4, 5, 0, 1, 4, BURLAP);
    g.box(5, 2, 6, 6, 2, 7, BURLAP).box(5, 3, 6, 6, 3, 6, C.BARK).box(5, 4, 6, 6, 4, 6, BURLAP);
  },
});

export const LIGHTING_PROPS = [hangingPaperLantern, stoneGardenLantern, crateAndBarrelStack];
