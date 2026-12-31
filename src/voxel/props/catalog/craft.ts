/** Craft, martial and magic: anvil, weapons, pill furnace, scrolls, wooden dummy, crystals. */
import { defineProp, type Tone } from '../schema';
import * as C from '../palette';

export const blacksmithAnvil = defineProp({
  id: 'blacksmith_anvil',
  name: 'Anvil on Stump',
  category: 'craft',
  dims: { x: 10, y: 6, z: 7 },
  emissive: true,
  build(g) {
    // Tree stump: striped bark, growth rings on the cut.
    g.disc(1, 0, 0, 1, 7, (x, _y, z) => ((x + z) % 2 ? C.BARK : 0x7d553c));
    for (let x = 1; x <= 7; x++) for (let z = 0; z <= 6; z++) if (g.has(x, 1, z)) g.face(x, 1, z, '+y', x === 1 || x === 7 || z === 0 || z === 6 ? C.PALE_WOOD : C.END_GRAIN);
    // Anvil: foot let into the stump, narrow waist, thick face block, horn tapering to the right.
    for (let x = 2; x <= 6; x++) for (let z = 2; z <= 4; z++) g.face(x, 1, z, '+y', C.IRON);
    g.box(3, 2, 3, 5, 2, 3, C.IRON_DARK).box(2, 3, 2, 6, 4, 4, C.IRON_DARK);
    g.set(7, 3, 3, C.IRON_DARK).box(7, 4, 2, 7, 4, 4, C.IRON_DARK).box(8, 4, 3, 9, 4, 3, C.IRON_DARK);
    for (let x = 2; x <= 9; x++) for (let z = 2; z <= 4; z++) if (g.has(x, 4, z)) g.face(x, 4, z, '+y', C.IRON_LIGHT);
    // Hot ingot on the face.
    g.box(3, 5, 3, 4, 5, 3, C.HOT_METAL);
    // Tongs propped at the stump's front corner: two handles, a pivot, short jaws.
    g.front(5, 0, 0, ['t.t', 't.t', '.t.', 't.t'], { t: C.IRON });
  },
});

export const weaponRack = defineProp({
  id: 'weapon_rack',
  name: 'Weapon Rack',
  category: 'craft',
  dims: { x: 14, y: 11, z: 3 },
  build(g) {
    // Chest-high posts (1.5 with their caps); the swords stand 1.75 and the spear 2.5.
    for (const x of [0, 13]) g.box(x, 0, 0, x, 0, 2, C.TIMBER).box(x, 1, 1, x, 4, 1, C.TIMBER).set(x, 5, 1, C.GOLD);
    g.box(1, 3, 1, 12, 3, 1, C.WALNUT).box(1, 0, 1, 12, 0, 2, C.WALNUT);
    /** A weapon standing in the rack, listed from the ground up. */
    const stand = (x: number, tones: readonly Tone[]): void => tones.forEach((t, i) => g.set(x, 1 + i, 2, t));
    // Two jian: long straight steel, winged guard, short grip, pommel.
    stand(2, [C.STEEL, C.STEEL, C.STEEL, C.STEEL, C.GOLD, C.SILK_RED, C.GOLD]);
    g.set(1, 5, 2, C.GOLD).set(3, 5, 2, C.GOLD);
    stand(8, [C.STEEL, C.STEEL, C.STEEL, C.STEEL, C.JADE, C.EBONY, C.JADE]);
    g.set(7, 5, 2, C.JADE).set(9, 5, 2, C.JADE);
    // Katana: straight black scabbard, small gold guard, pale grip.
    stand(5, [C.INK, C.INK, C.INK, C.INK, C.GOLD, C.LINEN, C.LINEN]);
    // Spear: long plain shaft, steel point, red tassel hanging down one side below it.
    stand(11, [C.OAK, C.OAK, C.OAK, C.OAK, C.OAK, C.OAK, C.SILK_RED, C.SILK_RED, C.STEEL, C.STEEL]);
    g.box(11, 6, 1, 11, 8, 1, C.SILK_RED);
  },
});

export const alchemyCauldron = defineProp({
  id: 'alchemy_cauldron',
  name: 'Pill Furnace',
  category: 'craft',
  dims: { x: 9, y: 11, z: 7 },
  emissive: true,
  build(g) {
    // Three tall splayed legs, one in front and two behind, with gold feet.
    for (const [x, z] of [[1, 1], [7, 1], [4, 6]]) g.box(x, 0, z, x, 3, z, C.BRONZE_DARK).set(x, 0, z, C.GOLD);
    // Round bronze belly with a verdigris band and a gold rim.
    g.disc(2, 1, 2, 2, 5, C.BRONZE_DARK);
    g.disc(1, 0, 3, 5, 7, C.BRONZE);
    g.disc(1, 0, 4, 4, 7, C.VERDIGRIS);
    g.disc(1, 0, 6, 6, 7, C.GOLD);
    // Molten Qi filling the open mouth.
    g.disc(2, 1, 6, 6, 5, C.QI_GOLD);
    // Upright loop handles outside the rim.
    for (const [x, y] of [[0, 6], [0, 7], [0, 8]]) g.pair(x, y, 2, C.BRONZE_LIGHT).pair(x, y, 4, C.BRONZE_LIGHT);
    g.pair(0, 8, 3, C.BRONZE_LIGHT);
    // Flame: gold heart, cyan tongues of uneven height.
    g.box(3, 7, 2, 5, 7, 4, C.QI_CYAN).set(4, 7, 4, C.QI_GOLD).box(4, 8, 3, 4, 10, 3, C.QI_CYAN).set(3, 8, 3, C.QI_CYAN).set(5, 8, 2, C.QI_CYAN).set(4, 8, 4, C.QI_GOLD);
  },
});

export const scrollBookshelf = defineProp({
  id: 'scroll_bookshelf',
  name: 'Scroll Library Shelf',
  category: 'craft',
  dims: { x: 11, y: 11, z: 3 },
  build(g) {
    g.box(0, 0, 0, 10, 10, 0, C.TIMBER);
    for (let x = 1; x <= 9; x++) for (let y = 1; y <= 9; y++) g.face(x, y, 0, '-z', x % 3 === 0 ? C.TIMBER : C.WALNUT);
    for (const x of [0, 10]) g.box(x, 0, 0, x, 10, 2, C.TIMBER).set(x, 10, 2, C.GOLD);
    for (const y of [0, 3, 6, 9]) g.box(1, y, 1, 9, y, 2, C.WALNUT);
    /** Upright manuals side by side; heights in cells, a gold band low on the tall spines. */
    const manuals = (x0: number, y: number, heights: readonly number[]): void => heights.forEach((h, i) => {
      if (h > 0) g.box(x0 + i, y, 1, x0 + i, y + h - 1, 1, i % 2 ? C.JADE_DARK : C.JADE);
      if (h > 1) g.face(x0 + i, y, 1, '+z', C.GOLD);
    });
    /** Two long scrolls with a third on top, each tied with a red ribbon. */
    const scrolls = (x: number, y: number): void => {
      for (const [dy, z, tie] of [[0, 1, 1], [0, 2, 2], [1, 1, 1]]) {
        g.box(x, y + dy, z, x + 3, y + dy, z, C.PARCHMENT).set(x + tie, y + dy, z, C.SILK_RED);
        g.face(x, y + dy, z, '-x', C.WALNUT).face(x + 3, y + dy, z, '+x', C.WALNUT);
      }
    };
    manuals(1, 7, [2, 2, 1, 2, 0, 2, 1, 2, 2]);
    scrolls(1, 4); scrolls(6, 4);
    scrolls(1, 1); manuals(6, 1, [2, 1, 2, 2]);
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
    // Post with a dark collar and a straw-padded chest.
    g.box(2, 0, 1, 4, 8, 3, C.PALE_WOOD);
    g.box(2, 0, 1, 4, 0, 3, C.EBONY);
    for (let x = 2; x <= 4; x++) for (let z = 1; z <= 3; z++) g.set(x, 7, z, C.WALNUT).face(x, 8, z, '+y', x === 3 && z === 2 ? C.PLANK : C.END_GRAIN);
    g.box(2, 3, 1, 4, 3, 3, C.STRAW_DARK);
    // Two straight upper arms at different heights, one low centre arm, one bent leg.
    const peg = (cells: readonly (readonly [number, number, number])[]): void => cells.forEach(([x, y, z], i) => g.set(x, y, z, i === cells.length - 1 ? C.OAK : C.WALNUT));
    peg([[2, 6, 4], [2, 6, 5], [2, 6, 6], [2, 6, 7]]);
    peg([[4, 5, 4], [4, 5, 5], [4, 5, 6], [4, 5, 7]]);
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
