/** Zone 4: the boss floor, open to the sky, in a bowl of boughs; and the leaves that frame it. */
import { BlockId as B } from '../blocks';
import { hash, type Paint } from '../prefabs/builder';
import { BARK, BLOSSOM, BOUGH_TOP, EMERALD, HEARTWOOD, LIMB, ring } from './paint';
import { angle, knots, polar, radius, squircle, trace, turn, type Knot, type PolarKnot, type TreeBuilder } from './kit';
import { TREE_CENTER as C } from './schema';

/** Feet heights: the fighting floor, and the terrace one step above it. */
export const ARENA = 61, TERRACE = 62;
/** The flat floor reaches this far in the crown's norm: a full 25 x 25 square and a little more. */
export const ARENA_S = 15.2;
/** Nothing at all stands over this much of the crown. */
export const SKY_S = 15.6;
const RIM_S = 18.6;

/** Underside of the crown by height: layer y reaches out to this norm. */
const PLATE = [[55, 14.4], [56, 15.2], [57, 16.2], [58, 17.3], [59, 18.3], [60, RIM_S]] as const;

/** The boughs of the bowl: four giants in the corners, lesser ones between. Spiralling a little as they rise. */
const GIANTS: readonly (readonly PolarKnot[])[] = [45, 135, 225, 315].map((a, i) => {
  const k = i % 2 ? 1 : -1;
  return [[a, 9, 46, 3.6], [a, 15, 54, 3.4], [a, 21.5, 60, 3], [a + 2 * k, 24, 66, 2.4], [a + 4 * k, 24, 71, 1.9], [a + 8 * k, 22.4, 75, 1.4], [a + 12 * k, 20, 78, 1]];
});
const LESSER: readonly (readonly PolarKnot[])[] = ([[340, 1, 72], [22, -1, 75], [290, 1, 74], [248, -1, 71], [66, 1, 74], [114, -1, 72]] as const).map(([a, k, top]) => [
  [a, 12, 53, 2], [a, 16.5, 58.4, 1.9], [a, 19.6, 63, 1.7], [a + 2 * k, 20.3, (63 + top) / 2, 1.4], [a + 6 * k, 18.8, top, 1],
]);

export function growCrown(t: TreeBuilder): void {
  for (const [y, s] of PLATE) for (let z = 0; z < t.d; z++) for (let x = 0; x < t.w; x++)
    if (squircle(x, z) <= s - 0.5 * hash(Math.floor(angle(x, z) / 7), y, 0, 44)) t.set(x, y, z, y === 60 ? HEARTWOOD : LIMB);
  for (const k of [...GIANTS, ...LESSER]) t.limb(knots(k), LIMB);
}

/** The floor of the crown: a stump's growth rings, mossy toward the rim, one old gold inlay. */
const CROWN_FLOOR: Paint = (x, y, z) => {
  const q = ring(x, z, 1.2), k = Math.floor(q), r = radius(x, z), moss = (squircle(x, z) - 11.5) / 5 + (hash(x, y, z, 45) - 0.5) * 0.9;
  if (moss > 0.5) return hash(x, 0, z, 46) < 0.62 ? B.Grass : hash(x, 1, z, 46) < 0.3 ? B.BlossomLeaves : B.CobbleMossy;
  if (Math.floor(r + 0.5) === 6) return turn(angle(x, z) % 45, 0) < 4.5 ? B.WoodDark : B.GoldTrim;
  if (r > 7 && hash(Math.floor(angle(x, z) / 3), 0, 0, 47) < 0.07) return B.WoodDark; // drying cracks
  if (k % 4 === 3) return B.PineTrunk;
  return hash(k, 2, 0, 9) < 0.5 ? B.TrainingPost : B.WoodPlank;
};

export function buildCrown(t: TreeBuilder): void {
  for (let z = 0; z < t.d; z++) for (let x = 0; x < t.w; x++) {
    const s = squircle(x, z);
    if (s > RIM_S) continue;
    if (s <= ARENA_S) {
      for (let y = ARENA; y < t.h; y++) t.clear(x, y, z);
      t.set(x, ARENA - 1, z, CROWN_FLOOR);
      continue;
    }
    // Terrace: one step up, and room over it for whoever is knocked back there.
    for (let y = TERRACE; y < (s <= SKY_S ? t.h : TERRACE + 7); y++) if (s < 17.4) t.clear(x, y, z, s <= SKY_S);
    t.set(x, TERRACE - 1, z, BOUGH_TOP);
    if (s >= 17.4) {
      const a = angle(x, z), h = 1 + Math.round(0.9 + 0.9 * Math.sin(a * 0.21 + 1) + 0.5 * Math.sin(a * 0.5));
      for (let y = TERRACE; y < TERRACE + h; y++) if (!t.isBlock(x, y, z)) t.set(x, y, z, LIMB);
    }
  }
}

/** East rim: a hollow burl with its mouth to the floor, and the tree's oldest strongboxes in it. */
export function buildTreasury(t: TreeBuilder): void {
  const inside = (x: number, y: number, z: number): boolean => x >= 38 && x <= 42 && Math.abs(z - C) <= 3 && y >= TERRACE && y <= TERRACE + 4 && (Math.abs(z - C) < 3 || y < TERRACE + 4);
  for (let y = TERRACE - 3; y <= TERRACE + 7; y++) for (let z = C - 6; z <= C + 6; z++) for (let x = 38; x <= 44; x++) {
    const q = ((x - 40.5) / 4.1) ** 2 + ((z - C) / 5.9) ** 2 + ((y - (TERRACE + 1.4)) / 5.4) ** 2;
    if (q <= 1) t.put(x, y, z, y >= TERRACE + 5 && hash(x, y, z, 48) < 0.5 ? B.Grass : BARK);
  }
  for (let y = TERRACE; y <= TERRACE + 4; y++) for (let z = C - 3; z <= C + 3; z++) for (let x = 36; x <= 42; x++) if (x < 38 ? Math.abs(z - C) <= 3 : inside(x, y, z)) t.clear(x, y, z);
  for (let z = C - 3; z <= C + 3; z++) for (let x = 38; x <= 42; x++) t.set(x, TERRACE - 1, z, x === 38 ? B.WoodDark : (x + z) % 2 ? B.WoodPlank : B.TrainingPost);
  // Lintel and jambs: the only carpentry up here, gold on dark timber.
  for (const z of [C - 4, C + 4]) for (let y = TERRACE; y <= TERRACE + 4; y++) t.set(37, y, z, B.Vermilion);
  for (let z = C - 5; z <= C + 5; z++) t.set(37, TERRACE + 5, z, Math.abs(z - C) === 5 ? B.GoldTrim : B.Vermilion);
  for (let z = C - 4; z <= C + 4; z++) t.set(37, TERRACE + 6, z, z === C ? B.GoldTrim : B.RoofRidge);
  for (const z of [C - 3, C + 3]) t.set(37, TERRACE + 4, z, B.Lantern);
}

/** Where the last stair comes up: a vermilion gate between the terrace and the landing. */
export function buildGate(t: TreeBuilder): void {
  const z = 8, x0 = 8, x1 = 15;
  for (let x = x0 - 1; x <= x1 + 1; x++) for (let dz = -1; dz <= 1; dz++) if (!t.isBlock(x, TERRACE - 1, z + dz)) t.set(x, TERRACE - 1, z + dz, BOUGH_TOP);
  for (let x = x0 + 1; x < x1; x++) for (let dz = -1; dz <= 1; dz++) for (let y = TERRACE; y < TERRACE + 7; y++) t.clear(x, y, z + dz);
  for (const x of [x0, x1]) {
    for (let y = TERRACE; y <= TERRACE + 8; y++) t.set(x, y, z, y === TERRACE ? B.Stone : B.Vermilion);
    t.set(x, TERRACE + 9, z, B.RoofRidge);
  }
  for (let x = x0 - 1; x <= x1 + 1; x++) t.set(x, TERRACE + 7, z, B.Vermilion);
  for (let x = x0 - 2; x <= x1 + 2; x++) t.set(x, TERRACE + 9, z, x === x0 - 2 || x === x1 + 2 ? B.GoldTrim : B.RoofRidge);
  for (const x of [11, 12]) t.set(x, TERRACE + 8, z, B.GoldTrim);
  for (const x of [x0 + 1, x1 - 1]) t.set(x, TERRACE + 6, z, B.SpiritLantern);
}

export function dressCrown(t: TreeBuilder): void {
  // ---- lamps around the terrace, far enough apart that the floor stays moonlit
  for (const a of [18, 62, 118, 152, 242, 298, 342]) {
    for (let r = 20; r > 14; r -= 0.25) {
      const p = polar(a, r), x = Math.round(p.x), z = Math.round(p.z);
      if (squircle(x, z) > 17 || squircle(x, z) < 16 || !t.isBlock(x, TERRACE - 1, z) || t.isBlock(x, TERRACE, z) || t.isKept(x, TERRACE, z)) continue;
      t.set(x, TERRACE, z, B.Stone);
      t.set(x, TERRACE + 1, z, B.WoodDark);
      t.set(x, TERRACE + 2, z, B.SpiritLantern);
      t.set(x, TERRACE + 3, z, B.RoofRidge);
      break;
    }
  }

  // ---- leaves: every cloud sits on wood, inside the plot, and never over the floor
  // The edge towards the sky is scalloped, or the boughs would look sheared off along the floor.
  const clearOfSky = (x: number, y: number, z: number): boolean =>
    y < ARENA || squircle(x, z) > SKY_S + 1.1 + Math.sin(y * 0.85 + x * 0.6) * Math.cos(z * 0.55 - y * 0.3) + 0.9 * hash(x, y, z, 56);
  const leaf = (x: number, y: number, z: number, r: number, ry: number, paint: Paint, seed: number): void => {
    const m = r + 0.4, cx = Math.min(t.w - 1 - m, Math.max(m, x)), cz = Math.min(t.d - 1 - m, Math.max(m, z));
    t.cloud(cx, Math.min(t.h - 1.2 - ry, y), cz, r, ry, paint, seed, clearOfSky);
  };
  const bough = (k: readonly Knot[], from: number, step: number, r: number, spread: number, paint: Paint, seed: number): void => {
    let n = 0;
    trace(k, (x, y, z, _r, s) => {
      if (s < from || s < from + n * step) return;
      const j = (q: number): number => (hash(n, q, seed, 49) - 0.5) * spread, size = r * (0.8 + 0.4 * hash(n, 4, seed, 49));
      leaf(x + j(1), y + j(2) * 0.4 + 1, z + j(3), size, size * 0.66, paint, seed * 31 + n);
      n++;
    });
  };
  GIANTS.forEach((k, i) => bough(knots(k), 0.56, 0.03, 5.4, 7, i % 2 ? BLOSSOM : EMERALD, i + 1));
  LESSER.forEach((k, i) => bough(knots(k), 0.6, 0.06, 4, 5, i % 3 === 0 ? BLOSSOM : EMERALD, i + 11));

  // The skirt: leaves spilling over the rim all the way round, thickest in the corners.
  for (let a = 0; a < 360; a += 11) {
    const h = hash(a, 1, 0, 50), corner = Math.min(...[45, 135, 225, 315].map((q) => turn(a, q)));
    let r = 15;
    for (let p = polar(a, r); squircle(p.x, p.z) < 19.4; p = polar(a, r)) r += 0.2;
    const p = polar(a, r);
    leaf(p.x, 58.4 + h * 2.4, p.z, 2.9 + h, 2.3 + h * 0.6, hash(a, 2, 0, 50) < 0.3 ? BLOSSOM : EMERALD, a + 60);
    if (corner < 24) { const q = polar(a, r + 2.6); leaf(q.x, 55 + h * 3, q.z, 4, 3, EMERALD, a + 90); }
  }
  // Leaf walls beside the gauntlet and under its pads.
  for (const [x, y, z, r, k] of [
    [3, 43, 41, 4.2, 0], [7, 41.5, 37, 3.2, 1], [1, 47, 32, 2.4, 0], [41, 43, 41, 4.2, 1], [36, 41, 37, 3.2, 0], [41, 45, 4, 4.2, 0], [37, 43, 9, 3.2, 1],
    [3, 43.5, 20, 2.8, 0], [2, 50, 16, 2.6, 1], [44, 51, 34, 2.2, 0], [43, 48, 24, 1.8, 1], [22, 48, 44, 1.8, 0], [13, 50, 44, 2, 1], [31, 50, 44, 2.2, 0], [22, 52, 1, 2.6, 0], [30, 49, 2, 2.8, 1],
    [6, 44, 6, 3.4, 0], [3, 54, 4, 4, 1], [10, 47, 9, 3, 0],
  ] as const) leaf(x, y, z, r, r * 0.78, k ? BLOSSOM : EMERALD, x * 7 + z);

  // ---- vines under every eave of leaves
  for (let z = 0; z < t.d; z++) for (let x = 0; x < t.w; x++) {
    // They hang in bunches: a slow wave says where, the hash how long.
    const bunch = Math.sin(x * 0.9 + z * 0.35) + Math.sin(z * 0.8 - x * 0.3);
    if (radius(x, z) < 15 || hash(x, 3, z, 52) > (bunch > 0.7 ? 0.42 : 0.04)) continue;
    for (let y = 62; y > 36; y--) {
      const id = t.get(x, y, z);
      if ((id !== B.PineLeaves && id !== B.BambooLeaves && id !== B.BlossomLeaves) || t.isBlock(x, y - 1, z)) continue;
      const n = 1 + Math.floor(hash(x, y, z, 54) ** 2 * 7), vine = id === B.BambooLeaves ? B.BambooLeaves : B.PineLeaves;
      for (let k = 1; k <= n; k++) if (!t.grow(x, y - k, z, id === B.BlossomLeaves && k < 2 ? id : k === n && n > 3 ? B.BambooLeaves : vine)) break;
      break;
    }
  }
}
