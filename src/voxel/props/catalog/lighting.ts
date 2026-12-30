/** Lighting and street detail: lanterns, crates. */
import { defineProp, type Paint } from '../schema';
import * as C from '../palette';

export const hangingPaperLantern = defineProp({
  id: 'hanging_paper_lantern',
  name: 'Red Paper Lantern',
  category: 'lighting',
  dims: { x: 5, y: 10, z: 5 },
  emissive: true,
  solid: false,
  mount: 'ceiling',
  build(g) {
    // Cord, gold cap, ribbed paper globe, gold foot, tassel.
    g.set(2, 9, 2, C.EBONY);
    g.box(1, 8, 1, 3, 8, 3, C.GOLD);
    const ribs: Paint = (x, _y, z) => ((x + z) % 2 ? C.LANTERN_RIB : C.LANTERN_RED);
    g.box(1, 7, 1, 3, 7, 3, ribs).disc(0, 0, 4, 6, 5, ribs).box(1, 3, 1, 3, 3, 3, ribs);
    // The candle shows through the middle of the paper.
    for (const [x, z] of [[2, 0], [2, 4], [0, 2], [4, 2]]) g.set(x, 5, z, C.LANTERN_CORE);
    g.plan(2, 1, 1, ['.g.', 'ggg', '.g.'], { g: C.GOLD });
    g.set(2, 1, 2, C.SILK_RED).set(2, 0, 2, C.SILK_DEEP);
  },
});

export const stoneGardenLantern = defineProp({
  id: 'stone_garden_lantern',
  name: 'Stone Pagoda Lantern',
  category: 'lighting',
  dims: { x: 7, y: 11, z: 7 },
  emissive: true,
  build(g) {
    const stone: Paint = (x, y, z) => ((x * 5 + y * 7 + z * 3) % 9 === 0 ? C.STONE_LIGHT : C.STONE);
    g.box(1, 0, 1, 5, 0, 5, C.STONE_DARK).box(2, 1, 2, 4, 1, 4, stone);
    g.plan(2, 2, 2, ['.s.', 'sss', '.s.'], { s: stone }).plan(3, 2, 2, ['.s.', 'sss', '.s.'], { s: stone });
    // Firebox: corner posts around a warm core.
    g.box(1, 4, 1, 5, 4, 5, stone);
    for (const x of [1, 5]) for (const z of [1, 5]) g.box(x, 5, z, x, 6, z, stone);
    g.box(2, 5, 2, 4, 6, 4, C.LANTERN_CORE);
    // Pagoda roof: wide eave with raised corners, two steps, a finial. Moss on the shady side.
    const mossy: Paint = (x, y, z) => ((x * 3 + z * 5 + y) % 6 === 0 ? C.MOSS : C.STONE_DARK);
    g.box(0, 7, 0, 6, 7, 6, mossy);
    for (const x of [0, 6]) for (const z of [0, 6]) g.set(x, 8, z, C.STONE_LIGHT);
    g.box(1, 8, 1, 5, 8, 5, mossy).box(2, 9, 2, 4, 9, 4, C.STONE);
    g.set(3, 10, 3, C.STONE_LIGHT);
  },
});

export const crateAndBarrelStack = defineProp({
  id: 'crate_and_barrel_stack',
  name: 'Crates, Barrel & Sack',
  category: 'lighting',
  dims: { x: 11, y: 7, z: 8 },
  build(g) {
    /** Framed crate: dark edges, pale planks. */
    const crate = (x: number, y: number, z: number, s: number): void => {
      const e = s - 1;
      g.box(x, y, z, x + e, y + e, z + e, (cx, cy, cz) => {
        const edges = [cx - x, cy - y, cz - z].filter((v) => v === 0 || v === e).length;
        return edges >= 2 ? C.WALNUT : cy % 2 ? C.OAK : C.PALE_WOOD;
      });
    };
    crate(0, 0, 0, 4);
    crate(0, 4, 0, 3);
    // Barrel: staves swelling in the middle, two iron hoops, a lid.
    const staves: Paint = (x, _y, z) => ((x + z) % 2 ? C.PLANK : C.WALNUT);
    g.disc(6, 0, 0, 4, 5, staves);
    g.disc(6, 0, 1, 1, 5, C.IRON).disc(6, 0, 3, 3, 5, C.IRON);
    for (let x = 6; x <= 10; x++) for (let z = 0; z <= 4; z++) if (g.has(x, 4, z)) g.face(x, 4, z, '+y', x === 6 || x === 10 || z === 0 || z === 4 ? C.WALNUT : x % 2 ? C.OAK : C.PALE_WOOD);
    // Burlap grain sack slumped in front, neck tied with red cord.
    g.box(3, 0, 5, 6, 1, 7, (x, y, z) => ((x + y + z) % 2 ? C.BURLAP : 0xbe9a64));
    g.plan(2, 3, 5, ['.bb.', 'bbbb', '.bb.'], { b: C.BURLAP });
    g.box(4, 3, 6, 5, 3, 6, C.SILK_RED).set(4, 4, 6, C.BURLAP).set(5, 4, 6, C.BURLAP_DARK);
    for (const x of [4, 5]) g.face(x, 1, 7, '+z', C.JADE_DARK);
    // Spilled grain.
    g.set(7, 0, 7, C.STRAW);
  },
});

export const LIGHTING_PROPS = [hangingPaperLantern, stoneGardenLantern, crateAndBarrelStack];
