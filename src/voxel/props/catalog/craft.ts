/** Craft, martial and magic: anvil, weapons, pill furnace, scrolls, wooden dummy, crystals. */
import { defineProp, type MicroGrid, type Paint, type Tone } from '../schema';
import * as C from '../palette';

export const blacksmithAnvil = defineProp({
  id: 'blacksmith_anvil',
  name: 'Anvil on Stump',
  category: 'craft',
  dims: { x: 10, y: 5, z: 6 },
  emissive: true,
  build(g) {
    // Tree stump: bark outside, growth rings on top.
    g.disc(2, 0, 0, 0, 6, (x, _y, z) => ((x + z) % 2 ? C.BARK : 0x59382a));
    for (let x = 2; x <= 7; x++) for (let z = 0; z <= 5; z++) if (g.has(x, 0, z)) g.face(x, 0, z, '+y', x === 2 || x === 7 || z === 0 || z === 5 ? C.END_GRAIN : C.PALE_WOOD);
    // Anvil: broad foot, narrow waist, long face, tapering horn to the right.
    g.box(3, 1, 1, 6, 1, 4, C.IRON_DARK);
    g.box(4, 2, 2, 5, 2, 3, C.IRON);
    g.box(1, 3, 1, 7, 3, 4, C.IRON);
    for (let x = 1; x <= 7; x++) for (let z = 1; z <= 4; z++) g.face(x, 3, z, '+y', C.IRON_LIGHT);
    g.box(8, 3, 2, 8, 3, 3, C.IRON).set(9, 3, 2, C.IRON_LIGHT);
    g.set(6, 2, 2, C.IRON_DARK).set(6, 2, 3, C.IRON_DARK);
    // Hot ingot, held by a pair of tongs hanging off the heel.
    g.set(4, 4, 2, C.HOT_METAL).set(5, 4, 2, C.HOT_METAL).set(6, 4, 2, C.EMBER);
    g.set(3, 4, 2, C.IRON_DARK).set(2, 4, 2, C.IRON_DARK).set(2, 4, 3, C.IRON_DARK).set(1, 4, 1, C.IRON_DARK).set(1, 4, 2, C.IRON_DARK).set(1, 4, 3, C.IRON_DARK).set(0, 4, 1, C.IRON_DARK).set(0, 4, 3, C.IRON_DARK);
  },
});

export const weaponRack = defineProp({
  id: 'weapon_rack',
  name: 'Weapon Rack',
  category: 'craft',
  dims: { x: 13, y: 12, z: 3 },
  build(g) {
    for (const x of [0, 12]) g.box(x, 0, 0, x, 0, 2, C.EBONY).box(x, 1, 1, x, 7, 1, C.TIMBER).set(x, 8, 1, C.GOLD);
    g.box(1, 1, 1, 11, 1, 1, C.WALNUT).box(1, 6, 1, 11, 6, 1, C.WALNUT);
    g.box(1, 0, 2, 11, 0, 2, C.TIMBER).box(1, 0, 1, 11, 0, 1, C.TIMBER);
    /** A weapon standing in the rack, listed from the ground up. */
    const stand = (x: number, tones: readonly Tone[]): void => tones.forEach((t, i) => g.set(x, 1 + i, 2, t));
    // Jian: straight steel blade, gold guard, red grip and pommel.
    stand(2, [C.STEEL, C.STEEL, C.STEEL, C.STEEL, C.STEEL, C.GOLD, C.SILK_RED, C.SILK_RED, C.GOLD]);
    g.set(1, 6, 2, C.GOLD).set(3, 6, 2, C.GOLD);
    // Katana in a black scabbard with a white-wrapped grip.
    stand(5, [C.INK, C.INK, C.INK, C.INK, C.INK, C.GOLD, C.LINEN, C.INDIGO, C.LINEN]);
    g.face(5, 2, 2, '+z', C.GOLD).face(5, 4, 2, '+z', C.SILK_RED);
    // Second jian, jade fittings.
    stand(8, [C.STEEL, C.STEEL, C.STEEL, C.STEEL, C.STEEL, C.JADE, C.EBONY, C.EBONY, C.JADE]);
    g.set(7, 6, 2, C.JADE).set(9, 6, 2, C.JADE);
    // Spear: pale shaft, red horsehair tassel, steel point.
    stand(11, [C.OAK, C.OAK, C.OAK, C.OAK, C.OAK, C.OAK, C.OAK, C.SILK_RED, C.SILK_RED, C.STEEL, C.STEEL]);
    g.set(10, 8, 2, C.SILK_RED).set(12, 8, 2, C.SILK_RED);
  },
});

export const alchemyCauldron = defineProp({
  id: 'alchemy_cauldron',
  name: 'Pill Furnace',
  category: 'craft',
  dims: { x: 9, y: 12, z: 7 },
  emissive: true,
  build(g) {
    const bronze: Paint = (x, y, z) => ((x * 5 + y * 3 + z * 7) % 11 === 0 ? C.VERDIGRIS : C.BRONZE);
    // Three clawed legs: two in front, one behind.
    for (const [x, z] of [[2, 5], [6, 5], [4, 0]]) g.box(x, 0, z, x, 1, z, C.BRONZE_DARK).set(x, 0, z, C.GOLD);
    g.set(2, 1, 4, C.BRONZE_DARK).set(6, 1, 4, C.BRONZE_DARK);
    // Bulging body, open mouth of fire in front.
    g.disc(2, 1, 1, 1, 5, C.BRONZE_DARK);
    g.disc(1, 0, 2, 4, 7, bronze);
    g.disc(1, 0, 5, 5, 7, C.GOLD);
    for (let y = 2; y <= 4; y++) for (let x = 3; x <= 5; x++) g.clear(x, y, 6);
    g.box(3, 2, 5, 5, 4, 5, (x, y) => (y === 2 ? C.QI_GOLD : x === 4 ? C.QI_GOLD : C.QI_CYAN)).set(4, 4, 5, C.QI_CYAN);
    // Studs around the belly.
    for (const z of [2, 4]) g.face(1, 3, z, '-x', C.GOLD).face(7, 3, z, '+x', C.GOLD);
    // Upright handles.
    for (const x of [0, 8]) g.box(x, 5, 3, x, 7, 3, C.BRONZE_LIGHT);
    // Vented lid: Qi light leaks from the gap, gold gourd finial.
    g.disc(2, 1, 6, 6, 5, C.QI_CYAN);
    g.disc(1, 0, 7, 7, 7, bronze);
    g.disc(2, 1, 8, 8, 5, C.BRONZE_LIGHT);
    g.box(3, 9, 2, 5, 9, 4, C.BRONZE);
    g.set(4, 10, 3, C.GOLD).set(4, 11, 3, C.GOLD_LIGHT);
  },
});

/** Scroll lying on its side: pale roll between dark red rod ends. */
const scroll = (g: MicroGrid, x: number, y: number, z: number, length: number, rod = C.SILK_DEEP, ribbon = C.SILK_RED): void => {
  g.box(x, y, z, x + length - 1, y, z, C.PARCHMENT).set(x, y, z, rod).set(x + length - 1, y, z, rod);
  g.face(x + (length >> 1), y, z, '+z', ribbon).face(x + (length >> 1), y, z, '+y', ribbon);
};

export const scrollBookshelf = defineProp({
  id: 'scroll_bookshelf',
  name: 'Scroll Library Shelf',
  category: 'craft',
  dims: { x: 11, y: 11, z: 3 },
  build(g) {
    g.box(0, 0, 0, 10, 10, 0, C.EBONY);
    for (const x of [0, 10]) g.box(x, 0, 0, x, 10, 2, C.TIMBER);
    for (const y of [0, 3, 6, 9]) g.box(1, y, 1, 9, y, 2, C.WALNUT);
    g.box(0, 9, 0, 10, 9, 2, C.TIMBER);
    for (const x of [0, 10]) g.set(x, 10, 2, C.GOLD).set(x, 10, 1, C.TIMBER);
    /** Upright manual, two cells tall, with a title band on the spine. */
    const book = (x: number, y: number, color: number, band: number): void => {
      g.box(x, y, 1, x, y + 1, 1, color).face(x, y + 1, 1, '+z', band);
    };
    // Top: jade-bound manuals, then a stack of scrolls.
    book(1, 7, C.JADE, C.GOLD); book(2, 7, C.JADE_DARK, C.PARCHMENT); book(3, 7, C.JADE, C.GOLD);
    scroll(g, 5, 7, 1, 5); scroll(g, 5, 8, 1, 4, C.JADE_DARK, C.JADE);
    // Middle: scrolls left, crimson and indigo manuals right.
    scroll(g, 1, 4, 1, 4, C.INDIGO, C.COBALT); scroll(g, 1, 5, 1, 4);
    book(6, 4, C.SILK_RED, C.GOLD); book(7, 4, C.INDIGO, C.PARCHMENT); book(8, 4, C.SILK_RED, C.GOLD); book(9, 4, C.JADE, C.GOLD);
    // Bottom: a pyramid of long scrolls and two tall ledgers.
    book(1, 1, C.INDIGO, C.GOLD); book(2, 1, C.JADE, C.PARCHMENT);
    scroll(g, 4, 1, 1, 6); scroll(g, 4, 2, 1, 5, C.JADE_DARK, C.JADE);
    // One scroll left on the shelf edge, partly pulled out.
    scroll(g, 6, 1, 2, 3, C.GOLD, C.SILK_RED);
  },
});

export const trainingDummy = defineProp({
  id: 'training_dummy',
  name: 'Mu Ren Zhuang',
  category: 'craft',
  dims: { x: 7, y: 9, z: 8 },
  build(g) {
    // Cross-shaped footing.
    g.box(0, 0, 2, 6, 0, 2, C.TIMBER).box(3, 0, 0, 3, 0, 5, C.TIMBER);
    // Post with a banded head and a straw-padded chest.
    g.box(2, 0, 1, 4, 8, 3, C.PALE_WOOD);
    g.box(2, 0, 1, 4, 0, 3, C.EBONY);
    for (let x = 2; x <= 4; x++) for (let z = 1; z <= 3; z++) g.set(x, 7, z, C.SILK_RED).face(x, 8, z, '+y', x === 3 && z === 2 ? C.PLANK : C.END_GRAIN);
    g.box(2, 3, 1, 4, 3, 3, C.STRAW_DARK);
    // Two raised arms splayed apart, one low centre arm, one bent leg.
    const peg = (cells: readonly (readonly [number, number, number])[]): void => cells.forEach(([x, y, z], i) => g.set(x, y, z, i === cells.length - 1 ? C.END_GRAIN : C.WALNUT));
    peg([[1, 6, 3], [1, 6, 4], [0, 6, 4], [0, 6, 5], [0, 6, 6]]);
    peg([[5, 5, 3], [5, 5, 4], [6, 5, 4], [6, 5, 5], [6, 5, 6]]);
    peg([[3, 4, 4], [3, 4, 5], [3, 4, 6], [3, 4, 7]]);
    peg([[3, 2, 4], [3, 2, 5], [3, 1, 5], [3, 1, 6], [3, 0, 6]]);
  },
});

export const spiritCrystalCluster = defineProp({
  id: 'spirit_crystal_cluster',
  name: 'Spirit Crystal',
  category: 'craft',
  dims: { x: 8, y: 11, z: 7 },
  emissive: true,
  build(g) {
    // Carved plinth with glowing runes.
    g.box(0, 0, 0, 7, 0, 6, C.STONE_DARK).box(1, 1, 1, 6, 1, 5, C.STONE_LIGHT);
    for (const x of [2, 5]) g.set(x, 1, 5, C.CRYSTAL_DEEP);
    /** One shard: dark root, bright tip, drifting sideways by (dx, dz) halfway up. */
    const shard = (x: number, z: number, h: number, dx = 0, dz = 0): void => {
      for (let i = 0; i < h; i++) {
        const up = i >= h / 2 ? 1 : 0;
        const tone = i === h - 1 ? C.CRYSTAL_TIP : i < h / 3 ? C.CRYSTAL_DEEP : C.CRYSTAL;
        g.set(x + dx * up, 2 + i, z + dz * up, tone);
      }
    };
    // Tall split spire in the middle, smaller shards leaning away from it.
    shard(3, 2, 7); shard(4, 3, 9); shard(3, 3, 8); shard(4, 2, 6);
    shard(2, 3, 5, -1); shard(5, 3, 6, 1); shard(5, 2, 3, 0, -1);
    shard(3, 4, 4, 0, 1); shard(4, 4, 3); shard(2, 1, 3, -1); shard(1, 4, 2); shard(6, 4, 2); shard(2, 4, 3);
  },
});

export const CRAFT_PROPS = [blacksmithAnvil, weaponRack, alchemyCauldron, scrollBookshelf, trainingDummy, spiritCrystalCluster];
