/** What the tree is made of: ridged bark, grained heartwood, growth rings, moss, leaves and silk. */
import { BlockId as B } from '../blocks';
import { hash, type Paint } from '../prefabs/builder';
import { DEG, angle, radius } from './kit';

/** Bark plates run up the trunk with a slow twist: -1 in the grooves, 1 on the ridges. */
export function barkRidge(deg: number, y: number): number {
  const a = deg * DEG, t = a + 0.012 * y + 0.06 * Math.sin(y * 0.16 + a * 2);
  return 0.62 * Math.sin(t * 15) + 0.38 * Math.sin(t * 8 + 1.3 + y * 0.03);
}

const mossy = (x: number, y: number, z: number): number => 0.5 * Math.sin(x * 0.31 + y * 0.17) + 0.5 * Math.sin(z * 0.27 - y * 0.21 + 2) + (hash(x, y, z, 21) - 0.5) * 0.7;

export const BARK: Paint = (x, y, z) => {
  const g = barkRidge(angle(x, z), y);
  if (mossy(x, y, z) > 1.0 - 0.75 * Math.exp(-y / 13)) return B.CobbleMossy;
  if (g < -0.42) return B.WoodDark;
  return g > 0.62 && hash(x, y, z, 4) < 0.16 ? B.WoodPlank : B.PineTrunk;
};

/** Where green settles on open wood: soft patches, thinning out with height. */
export const mossPatch = (x: number, y: number, z: number): boolean =>
  Math.sin(x * 0.42 + 1) + Math.sin(z * 0.47 + y * 0.2) + (hash(x, y, z, 29) - 0.5) * 0.7 > 0.1 + y * 0.09;

/** Roots and boughs: bark that runs along the limb, moss on the upper side near the ground. */
export const LIMB: Paint = (x, y, z) => {
  const h = hash(x, y, z, 31), m = mossy(x, y, z);
  if (m > 1.05 - 0.6 * Math.exp(-y / 9)) return B.CobbleMossy;
  return Math.sin(x * 1.3 + y * 0.5) + Math.sin(z * 1.3 - y * 0.4) < -0.7 || h < 0.06 ? B.WoodDark : B.PineTrunk;
};

/** Inside walls: upright grain, lighter than the bark. */
export const HEARTWOOD: Paint = (x, y, z) => {
  const k = Math.floor(angle(x, z) / 5 + 0.6 * Math.sin(y * 0.22)), h = hash(k, 0, 0, 17);
  if (hash(x, y, z, 18) < 0.05) return B.WoodDark;
  return h < 0.3 ? B.PineTrunk : h < 0.42 ? B.WoodDark : h < 0.58 ? B.TrainingPost : B.WoodPlank;
};

/** The cavern's walls: root mass packed with earth and stone. */
export const ROOTWALL: Paint = (x, y, z) => {
  const s = Math.sin(angle(x, z) * 0.19 + Math.sin(y * 0.4) * 1.4), h = hash(x, y, z, 23);
  if (s > 0.15) return h < 0.16 ? B.WoodDark : B.PineTrunk;
  if (s > -0.25) return B.WoodDark;
  return h < 0.4 ? B.CobbleMossy : h < 0.8 ? B.Dirt : B.CaveStone;
};

/** Growth rings, as on a stump cut level. Wobbles a little, so no ring is a perfect circle. */
export function ring(x: number, z: number, wobble = 1): number {
  const a = angle(x, z) * DEG, r = radius(x, z);
  return r * (1 + 0.035 * wobble * Math.sin(3 * a + 0.7) + 0.02 * wobble * Math.sin(7 * a + 2));
}
export const RINGS: Paint = (x, _y, z) => {
  const q = ring(x, z), k = Math.floor(q);
  if (k % 4 === 3) return B.PineTrunk;
  return k % 4 === 1 ? B.TrainingPost : B.WoodPlank;
};

export const MOSS_FLOOR: Paint = (x, _y, z) => {
  const m = Math.sin(x * 0.6 + 1) + Math.sin(z * 0.55) + (hash(x, 0, z, 41) - 0.5) * 1.8;
  return m > 0.35 ? B.Grass : m > -0.5 ? B.CobbleMossy : m > -1.2 ? B.Dirt : B.Cobble;
};

export const PLANKS: Paint = (x, y, z) => {
  const h = hash(x, y, z, 51);
  return h < 0.16 ? B.TrainingPost : h < 0.28 ? B.WoodDark : B.WoodPlank;
};
/** Walking surface of a living bough: worn bark with moss in it. */
export const BOUGH_TOP: Paint = (x, y, z) => {
  const m = Math.sin(x * 0.7 + 2) + Math.sin(z * 0.8) + (hash(x, y, z, 53) - 0.5) * 2;
  return m > 0.9 ? B.Grass : m > -0.2 ? B.CobbleMossy : m > -1 ? B.WoodPlank : B.PineTrunk;
};

/** Spider silk: threads, webs and curtains. */
export const SILK = B.Plaster;
/** Silk with something alive behind it: the belly of an egg sac, faintly lit. */
export const LIT_SILK = B.PaperScreen;

/** Emerald canopy, lighter towards the top of each bough's share of the crown. */
export const EMERALD: Paint = (x, y, z) => {
  const s = Math.sin(x * 0.5 + y * 0.35) + Math.sin(z * 0.46 - y * 0.3 + 1) + (hash(x, y, z, 71) - 0.5) * 1.6 + (y - 60) * 0.035;
  return s > 0.55 ? B.BambooLeaves : s > 0.3 && hash(x, y, z, 72) < 0.25 ? B.Bamboo : B.PineLeaves;
};
/** Cherry blossom with a little green showing through. */
export const BLOSSOM: Paint = (x, y, z) => (hash(x, y, z, 73) < 0.05 ? B.BambooLeaves : B.BlossomLeaves);
