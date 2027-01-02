/** Loot and relics: what a boss leaves behind and what a shrine keeps. Quarter-scale props, pure data. */
import { defineProp, hash, type Glow, type MicroGrid, type Paint, type Tone } from '../props/schema';
import * as C from '../props/palette';

/** A heap of coins seen from any side: mostly gold, catching light here and there, brass in the folds. */
const coins: Paint = (x, y, z) => {
  const h = hash(x, y, z, 41);
  return h < 0.24 ? C.GOLD_LIGHT : h < 0.4 ? C.BRASS : C.GOLD;
};
const RUBY = 0xc8203a;
const SAPPHIRE = 0x3b6fd8;

// ============================================================================ hoard

export const dragonHoardPile = defineProp({
  id: 'dragon_hoard_pile',
  name: 'Dragon Hoard',
  category: 'civic',
  dims: { x: 15, y: 10, z: 13 },
  emissive: true,
  build(g) {
    // The heap: a skirt of loose coins, then an uneven cone with its peak behind the middle.
    for (let x = 0; x < 15; x++) for (let z = 0; z < 13; z++) {
      const r = Math.hypot((x - 7) / 7.4, (z - 6) / 6.4);
      if (r > 1) continue;
      const peak = Math.hypot((x - 7.5) / 7, (z - 5) / 6);
      const h = Math.max(1, Math.round(6.4 * (1 - peak) + (hash(x, 0, z, 9) - 0.5) * 0.9));
      g.box(x, 0, z, x, Math.min(h, 6) - 1, z, coins);
    }
    // A sword driven into the peak: bright blade, winged guard, red grip, jade pommel.
    g.box(8, 4, 4, 8, 6, 4, C.STEEL).box(7, 7, 4, 9, 7, 4, C.GOLD_LIGHT).set(8, 8, 4, C.SILK_RED).set(8, 9, 4, C.JADE);
    // Strongbox sunk in the left flank, its lid ajar on more gold.
    g.box(1, 0, 4, 4, 2, 7, (x) => (x === 1 || x === 4 ? C.IRON : C.LACQUER));
    g.box(1, 3, 4, 4, 3, 4, C.IRON_DARK).box(2, 3, 5, 3, 3, 6, C.GOLD_LIGHT).box(1, 4, 4, 4, 4, 4, C.LACQUER);
    g.face(2, 1, 7, '+z', C.GOLD).face(3, 1, 7, '+z', C.GOLD);
    // Jade vase standing in the right flank.
    g.box(11, 1, 4, 12, 1, 5, C.JADE_DARK).box(11, 2, 4, 12, 3, 5, C.JADE).box(10, 2, 4, 10, 2, 5, C.JADE).box(13, 2, 4, 13, 2, 5, C.JADE);
    g.set(11, 4, 4, C.JADE_DARK).set(12, 4, 5, C.JADE_DARK).set(11, 4, 5, C.JADE_DARK).set(12, 4, 4, C.JADE_DARK);
    g.box(11, 5, 4, 12, 5, 5, C.GOLD);
    // A prince's crown set down on the front slope, a red jewel over the brow.
    g.box(6, 2, 8, 8, 2, 10, C.GOLD_LIGHT).clear(7, 2, 9).box(6, 1, 8, 8, 1, 10, C.GOLD);
    for (const [x, z] of [[6, 8], [8, 8], [6, 10], [8, 10]]) g.set(x, 3, z, C.GOLD_LIGHT);
    g.face(7, 2, 10, '+z', RUBY);
    // Loose stones on the skirt, a porcelain dish on edge, one scroll somebody missed.
    g.set(3, 1, 10, RUBY).set(11, 1, 9, SAPPHIRE).set(10, 1, 10, C.JADE).set(4, 1, 2, RUBY);
    g.box(11, 1, 7, 13, 1, 7, C.PARCHMENT).set(12, 1, 7, C.SILK_RED);
    // Two spirit stones, the only things here with a light of their own.
    g.set(5, 4, 6, C.CRYSTAL).set(5, 5, 6, C.CRYSTAL_TIP).set(10, 3, 7, C.CRYSTAL);
  },
});

// ============================================================================ chest

/** Lacquered plank box, 8 wide, 3 high, 5 deep, standing at (x0, 0, z0): iron straps, gold corners. */
function chestBox(g: MicroGrid, x0: number, z0: number): void {
  const strap = (x: number): boolean => x === x0 + 2 || x === x0 + 5;
  g.box(x0, 0, z0, x0 + 7, 2, z0 + 4, (x) => (strap(x) ? C.IRON : C.LACQUER));
  for (const x of [x0, x0 + 7]) for (const z of [z0, z0 + 4]) g.box(x, 0, z, x, 2, z, C.BRASS).set(x, 0, z, C.GOLD);
  for (let x = x0 + 1; x <= x0 + 6; x++) if (!strap(x)) g.face(x, 1, z0 + 4, '+z', C.LACQUER_DEEP).face(x, 1, z0, '-z', C.LACQUER_DEEP);
}

export const overflowingTreasureChest = defineProp({
  id: 'overflowing_treasure_chest',
  name: 'Overflowing Treasure Chest',
  category: 'civic',
  dims: { x: 10, y: 8, z: 9 },
  build(g) {
    chestBox(g, 1, 1);
    const strap = (x: number): boolean => x === 3 || x === 6;
    // Lid thrown right back: a curved shell, gold lip on top, silk lining inside.
    g.box(1, 3, 1, 8, 6, 1, (x) => (strap(x) ? C.IRON : C.LACQUER)).box(1, 4, 0, 8, 6, 0, (x) => (strap(x) ? C.IRON : C.LACQUER_DEEP));
    g.box(1, 7, 0, 8, 7, 1, C.GOLD);
    for (let x = 2; x <= 7; x++) for (let y = 4; y <= 6; y++) g.face(x, y, 1, '+z', y === 5 && (x === 4 || x === 5) ? C.GOLD : C.SILK_DEEP);
    // Filled past the rim, highest at the back.
    g.box(2, 2, 2, 7, 3, 4, coins).box(3, 4, 2, 6, 4, 3, coins).set(4, 5, 2, coins).set(7, 4, 2, coins);
    // The spill: over the front edge, down the face and out across the floor.
    g.box(4, 3, 5, 6, 3, 5, coins).box(4, 1, 6, 6, 2, 6, coins).set(5, 3, 6, coins);
    g.box(3, 0, 6, 7, 0, 7, coins).set(2, 0, 6, coins).set(4, 1, 7, coins).set(5, 1, 7, coins).box(4, 0, 8, 6, 0, 8, coins);
    g.set(0, 0, 4, coins).set(0, 0, 5, C.GOLD_LIGHT).set(9, 0, 3, C.BRASS).set(9, 0, 5, coins).set(9, 0, 6, coins).set(8, 0, 6, coins);
    // What is worth more than the coin: pearls over the rim on a jade clasp, a jade cup, two stones, a tied scroll.
    g.set(2, 3, 5, C.PORCELAIN).set(3, 3, 5, C.PORCELAIN).set(2, 2, 6, C.JADE);
    g.set(7, 4, 3, C.JADE).set(7, 5, 3, C.JADE).set(3, 5, 2, RUBY).set(4, 5, 3, SAPPHIRE);
    g.set(3, 4, 4, RUBY).set(7, 1, 6, C.JADE_DARK);
    g.box(5, 5, 2, 6, 5, 2, C.PARCHMENT).set(6, 6, 2, C.SILK_RED);
  },
  variants: {
    closed: {
      dims: { x: 8, y: 6, z: 5 },
      build(g) {
        chestBox(g, 0, 0);
        const lid: Paint = (x) => (x === 2 || x === 5 ? C.IRON : x === 0 || x === 7 ? C.BRASS : C.LACQUER);
        g.box(0, 3, 0, 7, 3, 4, C.GOLD).box(0, 4, 0, 7, 4, 4, lid).box(0, 5, 1, 7, 5, 3, lid);
        // Cloud lock plate across the seam.
        g.mural(4, 3, 2, ['gg', 'kg', 'gg'], { g: C.GOLD_LIGHT, k: C.INK });
      },
    },
  },
});

// ============================================================================ spirit crystal

/** Broken geode: a ring of dark rock with moss on its shoulders and crystal lining inside. */
function geode(g: MicroGrid, lining: Tone): void {
  const rock: Paint = (x, y, z) => (hash(x, y, z, 23) < 0.3 ? C.STONE : hash(x, y, z, 24) < 0.25 ? C.SLATE : C.STONE_DARK);
  g.disc(0, 0, 0, 0, 9, rock).disc(1, 1, 1, 1, 7, rock);
  // Shoulders of uneven height, low at the front so the heart shows.
  for (const [x, z, h] of [[1, 3, 3], [1, 4, 2], [2, 2, 3], [3, 1, 4], [4, 1, 4], [5, 1, 3], [6, 2, 4], [7, 3, 3], [7, 4, 3], [7, 5, 2], [1, 5, 2], [2, 6, 2], [6, 6, 2]]) g.box(x, 2, z, x, h - 1, z, rock);
  for (const [x, y, z] of [[3, 3, 1], [1, 2, 3], [7, 2, 4], [6, 3, 2]]) g.face(x, y, z, '+y', C.MOSS);
  for (const [x, z] of [[0, 4], [4, 8], [8, 3], [2, 7]]) g.face(x, 0, z, '+y', C.MOSS);
  for (const [x, z] of [[2, 3], [2, 4], [2, 5], [6, 3], [6, 4], [6, 5], [3, 2], [5, 2], [3, 6], [5, 6], [4, 6]]) g.set(x, 1, z, lining);
}

/** A shard rising from the geode floor: dark root, body, bright tip, stepping sideways by (dx, dz) halfway. */
function shard(g: MicroGrid, x: number, z: number, h: number, tones: readonly [Tone, Tone, Tone], dx = 0, dz = 0): void {
  for (let i = 0; i < h; i++) {
    const s = i * 2 >= h ? 1 : 0;
    g.set(x + dx * s, 2 + i, z + dz * s, i === h - 1 ? tones[2] : i * 3 < h ? tones[0] : tones[1]);
  }
}
const dim = (t: Glow, k: number): Glow => ({ color: t.color, glow: t.glow * k });
const CYAN = [C.CRYSTAL_DEEP, C.CRYSTAL, C.CRYSTAL_TIP] as const;
/** The ripe heart has turned from cyan to gold. */
const GOLDEN = [dim(C.QI_GOLD, 0.7), C.QI_GOLD, { color: 0xffe08a, glow: 0.95 }] as const;

export const ripeningSpiritCrystal = defineProp({
  id: 'ripening_spirit_crystal',
  name: 'Ripening Spirit Crystal',
  category: 'craft',
  dims: { x: 9, y: 12, z: 9 },
  emissive: true,
  build(g) {
    // Ripe: a golden heart two cells thick, grown clear of its ring of cyan.
    geode(g, C.CRYSTAL_DEEP);
    shard(g, 4, 4, 10, GOLDEN); shard(g, 4, 3, 8, GOLDEN); shard(g, 5, 4, 6, GOLDEN);
    shard(g, 3, 4, 6, CYAN, -1); shard(g, 5, 3, 7, CYAN, 1); shard(g, 3, 3, 5, CYAN, 0, -1);
    shard(g, 4, 5, 4, CYAN, 0, 1); shard(g, 5, 5, 3, CYAN, 1); shard(g, 3, 5, 3, CYAN);
  },
  variants: {
    budding: {
      dims: { x: 9, y: 4, z: 9 },
      build(g) {
        geode(g, 0x2a6f86);
        shard(g, 4, 4, 2, [C.CRYSTAL_DEEP, C.CRYSTAL_DEEP, C.CRYSTAL]);
        g.set(3, 2, 4, C.CRYSTAL_DEEP).set(5, 2, 4, C.CRYSTAL_DEEP).set(4, 2, 5, C.CRYSTAL_DEEP);
      },
    },
    ripening: {
      dims: { x: 9, y: 8, z: 9 },
      build(g) {
        geode(g, C.CRYSTAL_DEEP);
        shard(g, 4, 4, 6, CYAN); shard(g, 4, 3, 5, CYAN); shard(g, 3, 4, 4, CYAN, -1); shard(g, 5, 4, 3, CYAN, 1);
        shard(g, 4, 5, 2, CYAN); shard(g, 3, 3, 3, CYAN); shard(g, 5, 3, 3, CYAN);
      },
    },
  },
});

// ============================================================================ scroll case

/** Ebony altar stand with upswept ends and a silk runner. Top surface at y = 4. */
function scrollStand(g: MicroGrid): void {
  for (const x of [1, 11]) g.box(x, 0, 1, x, 2, 4, C.EBONY).box(x, 1, 2, x, 1, 3, C.TIMBER).set(x, 0, 0, C.GOLD).set(x, 0, 5, C.GOLD);
  g.box(2, 1, 2, 10, 1, 3, C.TIMBER).box(0, 3, 0, 12, 3, 5, C.EBONY);
  for (let x = 1; x < 12; x++) g.face(x, 3, 5, '+z', x % 2 ? C.GOLD : C.TIMBER).face(x, 3, 0, '-z', C.TIMBER);
  for (const z of [0, 5]) g.pair(0, 4, z, C.EBONY);
  for (let z = 1; z < 5; z++) g.pair(0, 4, z, C.EBONY);
  // Runner hanging down the front, gold fringe.
  g.box(5, 1, 5, 7, 2, 5, C.SILK_RED);
  for (let x = 5; x <= 7; x++) for (let z = 0; z <= 5; z++) g.face(x, 3, z, '+y', C.SILK_RED);
  for (let x = 5; x <= 7; x++) g.face(x, 3, 5, '+z', C.SILK_RED).face(x, 1, 5, '+z', C.GOLD);
  g.face(6, 2, 5, '+z', C.GOLD);
}

export const bossScrollCase = defineProp({
  id: 'boss_scroll_case',
  name: 'Dragon-Sealed Scroll Case',
  category: 'craft',
  dims: { x: 13, y: 8, z: 6 },
  build(g) {
    scrollStand(g);
    // Cradle, then the round case lying along it: lacquer body, gold bands, jade caps.
    for (const x of [3, 9]) g.box(x, 4, 1, x, 4, 4, C.GOLD);
    const body: Paint = (x) => (x === 1 || x === 11 ? C.JADE : x === 2 || x === 10 || x === 6 ? C.GOLD : C.LACQUER);
    g.box(1, 5, 1, 11, 6, 4, body).box(1, 4, 2, 11, 4, 3, body).box(1, 7, 2, 11, 7, 3, body);
    // One gold-leaf scale on each panel; the seal over the middle band.
    for (const x of [4, 8]) g.face(x, 6, 4, '+z', C.GOLD_LIGHT).face(x, 5, 4, '+z', C.BRASS).face(x, 7, 3, '+y', C.GOLD_LIGHT);
    g.face(6, 6, 4, '+z', C.JADE).face(6, 5, 4, '+z', C.JADE_DARK);
    // End knobs.
    for (const [y, z] of [[5, 2], [5, 3], [6, 2], [6, 3]]) g.face(1, y, z, '-x', C.GOLD_LIGHT).face(11, y, z, '+x', C.GOLD_LIGHT);
  },
  variants: {
    open: {
      dims: { x: 13, y: 9, z: 6 },
      build(g) {
        scrollStand(g);
        for (const x of [3, 9]) g.box(x, 4, 1, x, 4, 4, C.GOLD);
        const body: Paint = (x) => (x === 1 || x === 11 ? C.JADE : x === 2 || x === 10 || x === 6 ? C.GOLD : C.LACQUER);
        // Lower half of the case with its silk bed, the lid swung up behind.
        g.box(1, 5, 1, 11, 5, 4, body).box(1, 4, 2, 11, 4, 3, body);
        g.box(1, 6, 0, 11, 8, 0, body).box(1, 5, 0, 11, 5, 0, C.BRASS);
        for (let x = 2; x <= 10; x++) for (const y of [6, 7]) g.face(x, y, 0, '+z', C.SILK_DEEP);
        for (let x = 2; x <= 10; x++) for (let z = 1; z <= 4; z++) g.face(x, 5, z, '+y', C.SILK_DEEP);
        // The manual: a fat scroll on ivory rods, tied in red, a jade slip on the cord.
        g.box(3, 6, 2, 9, 6, 3, C.PARCHMENT).box(3, 7, 2, 9, 7, 2, C.LINEN);
        for (const x of [2, 10]) g.box(x, 6, 2, x, 6, 3, C.GOLD_LIGHT);
        g.box(6, 6, 2, 6, 6, 3, C.SILK_RED).set(6, 7, 2, C.SILK_RED).set(6, 6, 4, C.JADE);
      },
    },
  },
});

// ============================================================================ incense cauldron

export const bronzeIncenseCauldron = defineProp({
  id: 'bronze_incense_cauldron',
  name: 'Bronze Incense Cauldron',
  category: 'civic',
  dims: { x: 11, y: 12, z: 9 },
  emissive: true,
  build(g) {
    // Stepped stone plinth.
    g.box(1, 0, 0, 9, 0, 8, C.STONE_DARK).box(2, 0, 1, 8, 0, 7, C.STONE_LIGHT);
    for (let x = 1; x <= 9; x += 2) g.face(x, 0, 8, '+z', C.STONE);
    // Three cabriole legs on lion feet: two in front, one behind.
    for (const [x, z] of [[3, 7], [7, 7], [5, 1]]) g.box(x, 1, z, x, 3, z, C.BRONZE_DARK).face(x, 1, z, '+z', C.GOLD).set(x, 3, z, C.BRONZE);
    // Belly: dark bowl, bright shoulder, a green band cast with a beast mask, gold lip.
    g.disc(3, 2, 2, 2, 5, C.BRONZE_DARK).disc(2, 1, 3, 3, 7, C.BRONZE).disc(2, 1, 4, 5, 7, (x, y, z) => (hash(x, y, z, 3) < 0.22 ? C.VERDIGRIS : C.BRONZE));
    g.disc(2, 1, 6, 6, 7, C.GOLD);
    g.mural(7, 4, 4, ['gbg', 'vgv'], { g: C.GOLD_LIGHT, b: C.BRONZE_LIGHT, v: C.BRONZE_DARK });
    for (const y of [4, 5]) for (const z of [3, 5]) g.face(2, y, z, '-x', C.VERDIGRIS).face(8, y, z, '+x', C.VERDIGRIS);
    // Ash bed, still warm in the middle.
    for (let x = 3; x <= 7; x++) for (let z = 2; z <= 6; z++) g.face(x, 6, z, '+y', hash(x, 0, z, 5) < 0.4 ? C.STONE : C.STONE_LIGHT);
    // Loop handles standing off the rim.
    for (const z of [3, 5]) g.pair(1, 6, z, C.BRONZE_LIGHT).pair(0, 7, z, C.BRONZE_LIGHT).pair(0, 8, z, C.BRONZE_LIGHT);
    g.pair(1, 6, 4, C.BRONZE).pair(0, 8, 4, C.GOLD);
    // Three joss sticks burning down at different speeds, one curl of smoke.
    for (const [x, z, top] of [[4, 4, 8], [5, 3, 9], [6, 4, 7]]) g.box(x, 7, z, x, top - 1, z, C.SILK_RED).set(x, top, z, C.EMBER);
    g.set(5, 10, 3, C.STEAM).set(6, 11, 3, C.STEAM_THIN);
  },
});

export const TREASURE_PROPS = [dragonHoardPile, overflowingTreasureChest, ripeningSpiritCrystal, bossScrollCase, bronzeIncenseCauldron];
