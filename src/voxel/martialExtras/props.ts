/** Where the loot goes: the fountain it bursts out of, and the plinth a boss's relic ends up on. */
import { defineProp, hash, type MicroGrid, type MicroPropDef, type Paint } from '../props/schema';
import * as C from '../props/palette';

/** Weathered masonry: mostly one grey, a paler or darker block here and there, moss low down. */
const masonry = (seed: number, moss = 0): Paint => (x, y, z) => {
  const h = hash(x >> 1, y, z >> 1, seed);
  return h < moss && y < 3 ? C.MOSS : h > 0.84 ? C.STONE_LIGHT : h < 0.2 ? C.STONE_DARK : C.STONE;
};
const WATER = 0x3f9aa6, WATER_DEEP = 0x2b7486;
const PETAL = 0xe9dfd6, PETAL_TIP = 0xe59ab0, PETAL_SHADE = 0xbfa9a8;

/** The dragon's way up the column: angle in turns from the front, clockwise from above; radius; height. */
const COIL: readonly (readonly [number, number, number])[] = Array.from({ length: 46 }, (_, i) => {
  const k = i / 45;
  return [0.02 + k * 1.48, 5 - 1.6 * k, 3 + k * 6];
});

function fountain(g: MicroGrid, awake: boolean): void {
  // Two steps of octagon, and a basin with a broad rim.
  g.disc(0, 0, 0, 0, 16, masonry(3, 0.16)).disc(1, 1, 1, 2, 14, masonry(5, 0.12)).disc(0, 0, 3, 3, 16, C.STONE_LIGHT);
  for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) {
    const r = Math.hypot(x - 7.5, z - 7.5);
    if (r > 6.1) continue;
    g.clear(x, 3, z);
    const ring = Math.abs(r - 4.6) < 0.45 && (x + z) % 3 === 0;
    if (awake) g.set(x, 2, z, ring ? C.CRYSTAL_DEEP : hash(x, 2, z, 8) < 0.25 ? WATER_DEEP : WATER);
    else { g.clear(x, 2, z); g.set(x, 1, z, hash(x, 1, z, 9) < 0.2 ? C.MOSS : C.STONE_DARK); }
  }
  // Gold lotus studs at the eight points of the rim.
  for (const [x, z] of [[7, 0], [8, 0], [7, 15], [8, 15], [0, 7], [0, 8], [15, 7], [15, 8], [2, 2], [13, 2], [2, 13], [13, 13]]) if (g.has(x, 3, z)) g.set(x, 3, z, C.GOLD);
  // The column, and the dragon that climbs it out of the water.
  g.disc(5, 5, 1, 3, 6, C.STONE_DARK).disc(6, 6, 4, 8, 4, masonry(7));
  COIL.forEach(([turn, r, y], i) => {
    const a = turn * Math.PI * 2, x = Math.round(7.5 + Math.sin(a) * r), z = Math.round(7.5 + Math.cos(a) * r), h = Math.floor(y);
    g.set(x, h, z, i % 4 === 3 ? C.JADE_DARK : C.JADE);
    if (i > 5) g.set(x, h + 1, z, i % 3 === 0 ? C.GOLD : C.JADE_DARK);
  });
  // The lotus: a dish of stone petals, tips blushing, and its heart where the loot comes up.
  g.disc(4, 4, 9, 9, 8, PETAL_SHADE);
  for (let x = 1; x < 15; x++) for (let z = 1; z < 15; z++) {
    const dx = x - 7.5, dz = z - 7.5, r = Math.hypot(dx, dz), lobe = Math.cos(Math.atan2(dx, dz) * 8);
    if (r >= 3.8 && r < 5.5 && lobe > 0.3) g.set(x, 9, z, C.JADE_DARK);
    if (r < 5.6 + lobe * 0.9 && r >= 3.4) g.set(x, 10, z, r > 5 ? PETAL_TIP : PETAL);
    if (r >= 4.6 && r < 6.2 && lobe > 0.35) g.set(x, 11, z, PETAL_TIP);
    if (r < 3.4) g.set(x, 10, z, r < 1.5 ? (awake ? C.QI_GOLD : C.STONE_DARK) : C.BRASS);
    if (r >= 2.2 && r < 3.5 && lobe < 0) g.set(x, 11, z, PETAL);
  }
  if (awake) g.box(7, 11, 7, 8, 11, 8, C.QI_GOLD);
  // The head, out over the front petals with its jaws apart.
  g.box(6, 9, 13, 9, 10, 15, C.JADE).box(6, 11, 12, 9, 11, 14, C.JADE).box(6, 12, 12, 9, 12, 13, C.JADE_DARK);
  g.pair(6, 11, 15, C.JADE).pair(6, 9, 15, C.LINEN).clear(7, 9, 15).clear(8, 9, 15);
  g.pair(5, 10, 13, C.GOLD).pair(5, 11, 12, C.GOLD).pair(6, 13, 12, C.GOLD).pair(6, 14, 12, C.GOLD_LIGHT).pair(5, 9, 14, C.GOLD_LIGHT);
  for (const x of [6, 9]) g.face(x, 11, 15, '+z', awake ? C.GOLD_LIGHT : C.INK);
  g.box(7, 13, 11, 8, 13, 12, C.LACQUER).box(7, 12, 11, 8, 12, 11, C.LACQUER);
}

export const lootFountainBasin: MicroPropDef = defineProp({
  id: 'loot_fountain_basin', name: 'Loot Fountain', category: 'civic', dims: { x: 16, y: 15, z: 16 }, emissive: true,
  build: (g) => fountain(g, true),
  // After the eruption: dry, mossed, and dark at the heart.
  variants: { spent: { dims: { x: 16, y: 15, z: 16 }, build: (g) => fountain(g, false) } },
});

/** The lotus heart, in cells from the prop's corner: spawn what erupts here. */
export const LOOT_SPOUT = { x: 8, y: 12, z: 8 } as const;

export const bossTrophyPlinth: MicroPropDef = defineProp({
  id: 'boss_trophy_plinth', name: 'Boss Trophy Plinth', category: 'home', dims: { x: 8, y: 6, z: 8 }, emissive: true,
  build(g) {
    g.box(0, 0, 0, 7, 0, 7, C.STONE_DARK).box(1, 1, 1, 6, 3, 6, C.WALNUT).box(0, 4, 0, 7, 4, 7, C.EBONY);
    for (const x of [1, 6]) for (const z of [1, 6]) g.box(x, 1, z, x, 3, z, C.LACQUER);
    for (const x of [0, 7]) for (const z of [0, 7]) g.set(x, 0, z, C.GOLD).set(x, 4, z, C.GOLD).set(x, 5, z, C.GOLD_LIGHT);
    // A jade panel on every side; the front one carries the brass name plate.
    for (let y = 1; y <= 3; y++) for (let i = 2; i <= 5; i++) {
      const tone = y === 2 && (i === 3 || i === 4) ? C.JADE : C.JADE_DARK;
      g.face(i, y, 1, '-z', tone).face(1, y, i, '-x', tone).face(6, y, i, '+x', tone).face(i, y, 6, '+z', y === 2 ? C.GOLD_LIGHT : C.BRASS);
    }
    g.face(3, 2, 6, '+z', C.INK).face(4, 2, 6, '+z', C.INK);
    for (let i = 1; i < 7; i++) g.face(i, 4, 7, '+z', i % 2 ? C.GOLD : C.LACQUER);
    // Red silk, with four points of light to hold the relic up.
    g.box(1, 5, 1, 6, 5, 6, C.SILK_DEEP).box(2, 5, 2, 5, 5, 5, C.SILK_RED);
    for (const x of [1, 6]) for (const z of [1, 6]) g.set(x, 5, z, C.QI_GOLD);
  },
});
/** The middle of the silk, in cells: stand a relic's root here. */
export const RELIC_REST = { x: 4, y: 6, z: 4 } as const;

export const MARTIAL_PROPS: readonly MicroPropDef[] = [lootFountainBasin, bossTrophyPlinth];
