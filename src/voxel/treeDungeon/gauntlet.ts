/**
 * Zone 3: out of the west knothole and once around the outside of the trunk, corner bough to
 * corner bough, over two hanging bridges and up the last stair through the crown's rim.
 *
 * The walk runs along the sides of the plot, where the trunk leaves room for it: south along the
 * west side, east, north, and back west up the north side.
 */
import { BlockId as B } from '../blocks';
import { hash } from '../prefabs/builder';
import { BARK, BOUGH_TOP, LIMB, PLANKS, SILK } from './paint';
import { HEADROOM, knots, type TreeBuilder } from './kit';
import { TREE_CENTER as C } from './schema';

/** Feet heights along the way. */
export const PORTAL = 48, BOUGH = 49, EAST = 50, LAST = 52, CROWN_RIM = 62;
/** Middles of the three corner boughs. */
const SW = { x: 5, z: 39 }, SE = { x: 39, z: 39 }, NE = { x: 39, z: 5 };
const PAD = 4.6;

/** Feet height of each bridge plank: both sag in the middle. */
const southFeet = (x: number): number => (Math.abs(x - C) <= 6 ? BOUGH - 1 : BOUGH);
const eastFeet = (z: number): number => (z >= 32 ? EAST : z >= 15 ? EAST - 1 : z >= 12 ? EAST : EAST + 1);
/** The last stair: ten steps, each two planks deep or more. */
const stairFeet = (x: number): number => Math.min(CROWN_RIM, LAST + Math.max(0, Math.floor((36 - x) / 2.2)));

export function growGauntlet(t: TreeBuilder): void {
  // Boughs that carry the walk, each rooted deep in the trunk.
  t.limb(knots([[270, 10, 41, 3.2], [270, 15, 44.6, 2.5], [272, 20, 45.6, 1.7]]), LIMB);
  t.limb([[9, 44, 24, 2.4], [4.5, 45.4, 28, 2.1], [4, 46, 36, 2.2], [4.6, 46, 41, 1.6]], LIMB);
  for (const a of [315, 45, 135]) t.limb(knots([[a, 9, 37, 3.4], [a, 15.5, 42, 2.9], [a, 21, 45.4, 2.5], [a, 27, 46.4, 1.7]]), LIMB);
  // A long bough curls up under the last stair.
  t.limb([[37, 47, 8, 2.4], [36, 48.6, 4.6, 2.2], [27, 52.4, 4, 2], [19, 56.2, 4, 2.2], [12, 58.4, 5, 2.6], [8, 59, 9, 2.4]], LIMB);
}

/** Rope rail on posts beside a deck. `at(i)` gives the rail's column and the deck's feet height. */
function rail(t: TreeBuilder, from: number, to: number, at: (i: number) => [number, number, number], lamps: readonly number[]): void {
  for (let i = from; i <= to; i++) {
    const [x, feet, z] = at(i);
    if (t.isBlock(x, feet, z)) continue;
    const post = (i - from) % 5 === 0 || i === to;
    t.dress(x, feet - 1, z, B.WoodDark);
    if (post) { t.dress(x, feet, z, B.WoodDark); t.dress(x, feet + 1, z, B.WoodDark); } else t.dress(x, feet + 1, z, B.Thatch);
    if (lamps.includes(i)) { t.dress(x, feet + 1, z, B.WoodDark); t.dress(x, feet, z, B.WoodDark); t.dress(x, feet + 2, z, B.SpiritLantern); }
  }
}

/** A level place on a corner bough: 9 across, mossy, with a knuckle of bark round its outer edge. */
function pad(t: TreeBuilder, p: { x: number; z: number }, feetAt: (x: number, z: number) => number): void {
  t.columns(p.x, p.z, PAD + 1.2, (x, z) => {
    const d = Math.hypot(x - p.x, z - p.z), feet = feetAt(x, z);
    if (d <= PAD) {
      t.deck(x, z, feet, BOUGH_TOP, BARK);
      if (d < PAD - 1.3) t.put(x, feet - 3, z, LIMB);
    } else if (d <= PAD + 1.2 && Math.hypot(x - C, z - C) > Math.hypot(p.x - C, p.z - C) + 1 && hash(x, 1, z, 33) < 0.8) {
      for (let y = feet - 2; y <= feet; y++) t.dress(x, y, z, LIMB);
    }
  });
}

export function buildGauntlet(t: TreeBuilder): void {
  // ---- the portal: a split in the west wall, 5 wide and 6 high
  t.passage(270, 11.3, 16, 2, PORTAL, HEADROOM);
  for (let z = 18; z <= 26; z++) for (let x = 2; x <= 9; x++) {
    const inTrunk = x === 9 && Math.abs(z - C) > 2;
    if (!inTrunk && Math.hypot(x - 8, z - C) <= 6.3) t.deck(x, z, PORTAL, BOUGH_TOP, BARK);
  }
  for (const z of [C - 3, C + 3]) for (let y = PORTAL - 1; y <= PORTAL + 6; y++) for (const x of [8, 9, 10]) if (!t.isKept(x, y, z)) t.put(x, y, z, B.WoodDark);
  for (let z = C - 3; z <= C + 3; z++) t.put(8, PORTAL + 6, z, B.WoodDark);
  for (let z = C - 2; z <= C + 2; z++) t.deck(10, z, PORTAL, B.WoodPlank, B.PineTrunk);

  // ---- west bough, straight and broad, to the south-west pad
  for (let z = 25; z <= 36; z++) for (let x = 2; x <= 6; x++) t.deck(x, z, z >= 30 ? BOUGH : PORTAL, BOUGH_TOP, BARK);

  // ---- hanging bridges, 5 wide where they are whole: the outer planks have rotted through here and there
  for (let x = 9; x <= 35; x++) for (let z = 38; z <= 42; z++) {
    const edge = z === 38 || z === 42, feet = southFeet(x);
    if (edge && x > 11 && x < 33 && hash(x >> 1, 1, z, 37) < 0.3) { for (let y = feet; y < feet + HEADROOM; y++) t.clear(x, y, z); continue; }
    t.deck(x, z, feet, x % 3 === 0 ? B.WoodDark : PLANKS, null);
  }
  for (let z = 9; z <= 35; z++) for (let x = 38; x <= 42; x++) {
    const edge = x === 38 || x === 42, feet = eastFeet(z);
    if (edge && z > 13 && z < 32 && hash(x, 2, z >> 1, 37) < 0.3) { for (let y = feet; y < feet + HEADROOM; y++) t.clear(x, y, z); continue; }
    t.deck(x, z, feet, z % 3 === 0 ? B.WoodDark : PLANKS, null);
  }
  pad(t, SW, () => BOUGH);
  pad(t, SE, (x, z) => (z <= 38 && x >= 36 ? EAST : BOUGH));
  pad(t, NE, (x, z) => (x <= 38 || z <= 6 ? LAST : EAST + 1));

  // ---- the last stair, up through the rim of the crown
  for (let x = 36; x >= 9; x--) for (let z = 2; z <= 6; z++) {
    const feet = stairFeet(x), nose = x < 36 && stairFeet(x + 1) < feet;
    t.deck(x, z, feet, nose ? B.WoodDark : PLANKS, B.PineTrunk, HEADROOM + 1);
  }

  for (const z of [37, 43]) rail(t, 10, 34, (x) => [x, southFeet(x), z], z === 43 ? [15, 30] : [20]);
  for (const x of [37, 43]) rail(t, 10, 34, (z) => [x, eastFeet(z), z], x === 43 ? [15, 30] : [20]);
  rail(t, 27, 33, (z) => [7, z >= 30 ? BOUGH : PORTAL, z], [32]);
  rail(t, 9, 35, (x) => [x, stairFeet(x), 1], [14, 24, 34]);
  rail(t, 17, 35, (x) => [x, stairFeet(x), 7], []);
}

export function dressGauntlet(t: TreeBuilder): void {
  // Webs between bough and trunk, beside the walk and never across it.
  t.web(12, 47, 33.5, [0.7, 0, 0.7], [0, 1, 0], 4.4, SILK);
  t.web(33, 45, 34, [0.7, 0, -0.7], [0, 1, 0], 4.6, SILK);
  t.web(33.5, 48, 11, [0.7, 0, 0.7], [0, 1, 0], 4.2, SILK);
  // Silk left hanging from the bridges.
  for (let i = 0; i < 34; i++) {
    const south = i % 2 === 0, k = 10 + Math.floor(hash(i, 1, 2, 63) * 24), side = hash(i, 2, 2, 63) < 0.5 ? 0 : 6;
    const [x, z, feet] = south ? [k, 37 + side, southFeet(k)] : [37 + side, k, eastFeet(k)];
    if (!t.isBlock(x, feet - 1, z)) continue;
    for (let y = feet - 2; y >= feet - 2 - Math.floor(hash(i, 3, 2, 63) * 5); y--) if (!t.dress(x, y, z, i % 3 ? B.BambooLeaves : SILK)) break;
  }
  for (const [p, sx, sz] of [[SW, -1, 1], [SE, 1, 1], [NE, 1, -1]] as const) {
    const x = p.x + sx * 3, z = p.z + sz * 2, feet = p === SW ? BOUGH : p === SE ? BOUGH : LAST;
    for (let y = feet; y <= feet + 2; y++) t.set(x, y, z, y === feet ? B.Stone : B.WoodDark);
    t.set(x, feet + 3, z, B.SpiritLantern);
    t.set(x, feet + 4, z, B.RoofRidge);
  }
}
