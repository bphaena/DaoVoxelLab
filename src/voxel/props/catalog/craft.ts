/** Craft, martial and magic: anvil, weapons, pill furnace, scrolls, wooden dummy, crystals. */
import { defineProp, mix, type MicroGrid, type Tone } from '../schema';
import * as C from '../palette';

export const blacksmithAnvil = defineProp({
  id: 'blacksmith_anvil',
  name: 'Anvil on Stump',
  category: 'craft',
  dims: { x: 10, y: 6, z: 6 },
  emissive: true,
  build(g) {
    // Tree stump: striped bark, growth rings on the cut.
    g.disc(1, 0, 0, 1, 6, (x, _y, z) => ((x + z) % 2 ? C.BARK : 0x7d553c));
    for (let x = 1; x <= 6; x++) for (let z = 0; z <= 5; z++) if (g.has(x, 1, z)) g.face(x, 1, z, '+y', x === 1 || x === 6 || z === 0 || z === 5 ? C.PALE_WOOD : C.END_GRAIN);
    // Anvil: broad foot, narrow waist, long square-heeled face, horn tapering to the right.
    g.box(2, 2, 1, 5, 2, 4, C.IRON);
    g.box(3, 3, 2, 4, 3, 3, C.IRON_DARK);
    g.box(1, 4, 1, 6, 4, 4, C.IRON);
    for (let x = 1; x <= 6; x++) for (const z of [1, 4]) g.face(x, 4, z, '+y', C.IRON_LIGHT);
    g.box(7, 4, 2, 7, 4, 3, C.IRON).box(8, 4, 2, 9, 4, 2, C.IRON);
    for (const x of [8, 9]) g.face(x, 4, 2, '+y', C.IRON_LIGHT);
    // Hot ingot, gripped by steel tongs whose arms spread out past the heel.
    g.set(4, 5, 2, C.HOT_METAL).set(5, 5, 2, C.HOT_METAL).set(6, 5, 2, C.EMBER);
    g.set(3, 5, 2, C.STEEL).box(0, 5, 1, 2, 5, 1, C.STEEL).box(0, 5, 3, 2, 5, 3, C.STEEL);
  },
});

export const weaponRack = defineProp({
  id: 'weapon_rack',
  name: 'Weapon Rack',
  category: 'craft',
  dims: { x: 13, y: 12, z: 3 },
  build(g) {
    for (const x of [0, 12]) g.box(x, 0, 0, x, 0, 2, C.TIMBER).box(x, 1, 1, x, 5, 1, C.TIMBER).set(x, 6, 1, C.GOLD);
    g.box(1, 4, 1, 11, 4, 1, C.WALNUT).box(1, 0, 1, 11, 0, 2, C.WALNUT);
    /** A weapon standing in the rack, listed from the ground up. */
    const stand = (x: number, tones: readonly Tone[]): void => tones.forEach((t, i) => g.set(x, 1 + i, 2, t));
    // Two jian: long straight steel, winged guard, short grip, pommel.
    stand(2, [C.STEEL, C.STEEL, C.STEEL, C.STEEL, C.STEEL, C.GOLD, C.SILK_RED, C.GOLD]);
    g.set(1, 6, 2, C.GOLD).set(3, 6, 2, C.GOLD);
    stand(8, [C.STEEL, C.STEEL, C.STEEL, C.STEEL, C.STEEL, C.JADE, C.EBONY, C.JADE]);
    g.set(7, 6, 2, C.JADE).set(9, 6, 2, C.JADE);
    // Katana: black scabbard curving to one side, small gold guard, pale grip.
    stand(5, [C.INK, C.INK, C.INK, C.INK, C.INK, C.GOLD, C.LINEN, C.LINEN]);
    for (const y of [1, 2]) g.clear(5, y, 2);
    g.box(4, 1, 2, 4, 3, 2, C.INK);
    // Spear: half as long again, steel point, horsehair tassel drooping around the shaft.
    stand(11, [C.OAK, C.OAK, C.OAK, C.OAK, C.OAK, C.OAK, C.OAK, C.SILK_RED, C.SILK_RED, C.STEEL, C.STEEL]);
    for (const x of [10, 12]) g.set(x, 8, 2, C.SILK_RED).set(x, 7, 2, C.SILK_DEEP);
  },
});

export const alchemyCauldron = defineProp({
  id: 'alchemy_cauldron',
  name: 'Pill Furnace',
  category: 'craft',
  dims: { x: 7, y: 10, z: 7 },
  emissive: true,
  build(g) {
    // Three short splayed legs on gold claws, one in front and two behind.
    g.set(3, 0, 6, C.GOLD).set(1, 0, 1, C.GOLD).set(5, 0, 1, C.GOLD);
    g.set(3, 1, 5, C.BRONZE_DARK);
    for (const [x0, x1] of [[1, 2], [4, 5]]) g.box(x0, 1, 1, x1, 1, 1, C.BRONZE_DARK);
    // Great bronze belly, pinched at the neck by a gold band.
    g.disc(1, 1, 2, 2, 5, C.BRONZE_DARK).disc(0, 0, 3, 5, 7, C.BRONZE).disc(1, 1, 6, 6, 5, C.GOLD);
    // Recessed arched mouth: gold flames with tongues of cyan Qi, dark all round.
    for (let x = 2; x <= 4; x++) for (let y = 3; y <= 5; y++) g.clear(x, y, 6);
    g.front(5, 1, 3, ['dkckd', 'dcgcd', 'dgggd'], { d: C.BRONZE_DARK, k: C.INK, c: C.QI_CYAN, g: C.QI_GOLD });
    // Loop handles standing on the shoulders.
    for (const x of [0, 6]) g.box(x, 6, 2, x, 8, 4, C.BRONZE_LIGHT).clear(x, 6, 3).clear(x, 7, 3);
    // Lid stepping in to a gold gourd finial.
    g.disc(1, 1, 7, 7, 5, C.BRONZE).box(2, 8, 2, 4, 8, 4, C.BRONZE_LIGHT).set(3, 9, 3, C.GOLD_LIGHT);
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
