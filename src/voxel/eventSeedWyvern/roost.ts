/**
 * Stage 2, the waking seed: the clutch has hatched. A cliff has broken out of the north side with a nest on
 * its ledge, the ground below is trampled flat, and what is left of the villagers' barricade stands round it.
 */
import { BlockId as B } from '../blocks';
import { hash, type BlueprintBuilder } from '../prefabs/builder';
import {
  BASALT, BONE, CHARRED_WOOD, PERCHES, beastSkull, columnOf, crackLine, cragHeight, defineSeed, egg, eggshell, groundCrack, limb, nestRing, onPlot, put, ribcage, rolling, slabOf, snag, terrain, topOf,
} from './kit';
import { HEART_Z, LAND, MID, PATH, SEED_HEIGHT } from './schema';

/** The terrace lies one step above the land, the ledge six above the terrace. */
const TERRACE = LAND + 1, LEDGE = TERRACE + 6, HALF = 11;
const CRAGS = [LEDGE + 6, LEDGE + 4, TERRACE + 6, TERRACE + 7] as const;
const cheb = (x: number, z: number): number => Math.max(Math.abs(x - MID), Math.abs(z - HEART_Z));
/** The cliff stands back from the floor in broken columns. */
const cliffFront = (x: number): number => 7 + (columnOf(x, 7) > 0.62 ? 1 : 0);

function height(x: number, z: number): number {
  const dx = x - MID, d = cheb(x, z);
  if (d <= HALF + 1) return TERRACE;
  if (z > HEART_Z && Math.abs(dx) <= PATH) return LAND;
  let h = z > HEART_Z && Math.abs(dx) <= PATH + 3 ? LAND : z <= 10 ? TERRACE : LAND + Math.round(1.6 * rolling(x, z, 5, 61));
  PERCHES.forEach((p, i) => { h = Math.max(h, cragHeight(x, z, p, CRAGS[i], LAND, i < 2 ? 7.5 : 5.2)); });
  if (z <= cliffFront(x)) {
    if (Math.abs(dx) <= 8) h = z === 0 && Math.abs(dx) > 1 ? LEDGE + 1 + Math.round(3 * columnOf(x, z)) : LEDGE;
    else if (Math.abs(dx) <= 13) h = Math.max(h, LEDGE + Math.round((Math.abs(dx) - 8) * 0.5 + 3 * columnOf(x, z) - (z > 5 ? 2 : 0)));
  }
  return h;
}

/** Trampled rock: a burst of soot in the middle, claw marks, cinders swept to the edges. */
function ground(x: number, y: number, z: number): B {
  const dx = x - MID, dz = z - HEART_Z, r = Math.hypot(dx, dz), h = hash(x, y, z, 62), d = cheb(x, z);
  const q = slabOf(x, z, 2);
  if (y > TERRACE + 1) return y === LEDGE && z < 9 ? (q < 0.45 ? B.RoofSlate : B.CaveStone) : q < 0.55 ? B.Stone : B.CaveStone;
  if (d > HALF + 1) {
    if (z > HEART_Z && Math.abs(dx) <= PATH) return h < 0.5 ? B.Cobble : h < 0.75 ? B.Stone : B.Dirt;
    return rolling(x, z, 5, 63) > 0.66 ? B.Grass : q < 0.25 ? B.Dirt : q < 0.5 ? B.Cobble : q < 0.75 ? B.CaveStone : B.Stone;
  }
  const a = Math.atan2(dz, dx), burst = 4.2 + 3.4 * hash(Math.floor((a / Math.PI + 1) * 9), 0, 0, 64);
  if (r < burst) return r < 2.5 || q < 0.6 ? B.RoofRidge : B.RoofSlate;
  for (const [cx, cz, s] of [[12, 27, 1], [27, 27, -1], [26, 15, 1]]) {
    const u = (x - cx) * s + (z - cz), v = (x - cx) * s - (z - cz);
    if (Math.abs(u) <= 1 + (v & 1) && Math.abs(v) <= 4 && v % 3 === 0) return B.PlazaTile;
  }
  return h < 0.04 ? B.RoofSlate : q < 0.2 ? B.Cobble : q < 0.68 ? B.CaveStone : B.Stone;
}

/** Three stakes lashed across a beam, points outwards, the near one burnt short. */
function barricade(b: BlueprintBuilder, x: number, z: number, along: 'x' | 'z', out: 1 | -1, n: number, seed: number): void {
  const p = (u: number, w: number, y: number): [number, number, number] => (along === 'x' ? [x + u, y, z + w * out] : [x + w * out, y, z + u]);
  const [bx, , bz] = p(0, 0, 0), y = topOf(b, bx, bz) + 1;
  for (let i = 0; i < n; i++) {
    const u = i * 2, burnt = hash(i, seed, 0, 66) < 0.3;
    const [gx, , gz] = p(u, -1, 0);
    limb(b, [[gx, Math.min(topOf(b, gx, gz) + 1, y), gz], p(u, -1, y), p(u, 0, y + 1), p(u, 1, y + 2), ...(burnt ? [] : [p(u, 2, y + 3), p(u, 2, y + 4)])], CHARRED_WOOD);
    // A prop under the beam.
    const [qx, , qz] = p(u, 0, 0);
    if (i % 2 === 0) for (let yy = topOf(b, qx, qz, y) + 1; yy <= y; yy++) put(b, qx, yy, qz, B.PineTrunk);
  }
  limb(b, [p(-1, 0, y + 1), p(n * 2 - 1, 0, y + 1)], B.PineTrunk);
}

/** Upright logs of a palisade, each burnt down to its own height. */
function palisade(b: BlueprintBuilder, cells: readonly (readonly [number, number])[], tall: number, seed: number): void {
  cells.forEach(([x, z], i) => {
    if (!onPlot(x, z)) return;
    const y = topOf(b, x, z) + 1, h = Math.max(1, Math.round(tall * (0.35 + 0.75 * hash(i, seed, 0, 67))));
    for (let k = 0; k < h; k++) b.set(x, y + k, z, k >= h - 2 ? B.RoofRidge : CHARRED_WOOD);
  });
}

/** Stolen goods: crates in a heap, one burst open. */
function loot(b: BlueprintBuilder, x: number, z: number, seed: number): void {
  for (const [dx, dz, n] of [[0, 0, 2], [1, 0, 1], [0, 1, 1], [-1, -1, 1], [2, -1, 1]]) {
    const y = topOf(b, x + dx, z + dz);
    for (let k = 1; k <= n; k++) put(b, x + dx, y + k, z + dz, B.Crate);
  }
  for (let i = 0; i < 5; i++) {
    const px = x + Math.round(hash(i, 1, seed, 68) * 6) - 3, pz = z + Math.round(hash(i, 2, seed, 68) * 6) - 3;
    if (cheb(px, pz) <= HALF || !onPlot(px, pz)) continue;
    const y = topOf(b, px, pz);
    if (y <= TERRACE) put(b, px, y + 1, pz, i % 3 === 0 ? B.GoldTrim : B.WoodPlank);
  }
}

/** What is left of a cart: a bed on its side, a wheel leaning on it. */
function wreck(b: BlueprintBuilder, x: number, z: number): void {
  const y = topOf(b, x, z) + 1;
  for (let u = 0; u < 5; u++) for (let v = 0; v < 3; v++) if (!(u === 4 && v > 0) && !(u === 1 && v === 2)) { for (let yy = topOf(b, x, z + u) + 1; yy < y; yy++) b.set(x, yy, z + u, B.WoodDark); b.set(x, y + v, z + u, v === 1 ? B.WoodDark : B.WoodPlank); }
  for (let dy = -2; dy <= 2; dy++) for (let dz = -2; dz <= 2; dz++) { const d = Math.hypot(dy, dz); if (d <= 2.3 && (d > 1.5 || dy * dz === 0)) put(b, x + 1, y + 2 + dy, z + 1 + dz, d < 0.5 ? B.IronBlock : B.WoodDark); }
}

/** Broad rock steps from the terrace up to the ledge. */
function stair(b: BlueprintBuilder): void {
  for (let x = 32; x >= 24; x--) {
    const top = Math.min(LEDGE, TERRACE + 1 + Math.max(0, 31 - x));
    for (let z = 8; z <= 10; z++) {
      b.fill(x, TERRACE, z, x, top - 1, z, BASALT);
      b.set(x, top, z, z === 10 && hash(x, 0, z, 69) < 0.5 ? B.Cobble : B.Stone);
      b.fill(x, top + 1, z, x, SEED_HEIGHT - 1, z, B.Air);
    }
  }
  b.fill(24, LEDGE, 6, 28, LEDGE, 8, B.CaveStone);
  b.fill(24, LEDGE + 1, 6, 28, SEED_HEIGHT - 1, 8, B.Air);
}

/** A crack down the cliff face, and how many of its cells still burn. */
function faceCrack(b: BlueprintBuilder, x0: number, offsets: readonly number[], lit: readonly number[]): void {
  offsets.forEach((o, i) => {
    const x = x0 + o, y = LEDGE - i;
    let z = 11;
    while (z > 0 && !b.grid.isBlock(x, y, z)) z--;
    b.set(x, y, z, lit.includes(i) ? B.OvenGlow : i % 2 ? B.RedRock : B.RedRockDark);
  });
}

export const wyvernSeedRoost = defineSeed({
  id: 'wyvern_seed_roost',
  name: 'Wyvern Crag: Ledge Roost',
  stage: 2,
  clear: { min: { x: MID - HALF, y: TERRACE + 1, z: HEART_Z - HALF }, max: { x: MID + HALF, y: SEED_HEIGHT - 1, z: HEART_Z + HALF } },
  build(b) {
    terrain(b, height, ground);
    stair(b);
    // The lip of the ledge juts out over the wall.
    for (let x = 12; x <= 23; x++) { const z = cliffFront(x) + 1; if (hash(x >> 1, 0, 0, 70) < 0.6) for (let y = LEDGE - 1; y <= LEDGE; y++) b.set(x, y, z, y === LEDGE ? B.CaveStone : B.RoofSlate); }
    nestRing(b, MID, 4, LEDGE, 4, [[62, 26]], 71, (x, z) => z >= 0 && z <= 8);
    eggshell(b, 17, LEDGE + 1, 4, 72);
    egg(b, 20, LEDGE + 1, 1, 'egg', [[2, 0], [1, 1]], 73);
    egg(b, 23, LEDGE + 1, 3, 'small', [[1, 0]], 74);

    groundCrack(b, crackLine(9, 20, 70, 6, 11), [1]); groundCrack(b, crackLine(31, 21, -100, 7, 12), [1]);
    groundCrack(b, crackLine(14, 11, 30, 6, 13), [0]); groundCrack(b, crackLine(24, 33, 170, 5, 14));
    groundCrack(b, crackLine(7, 20, -80, 5, 15), [2]); groundCrack(b, crackLine(33, 21, 90, 5, 16), [2]);
    faceCrack(b, 15, [0, 0, -1, -1, 0, 1], [2, 4]); faceCrack(b, 21, [0, 1, 1, 0, 0], [2]);

    barricade(b, 9, 36, 'x', 1, 4, 1); barricade(b, 26, 36, 'x', 1, 4, 2);
    palisade(b, [[1, 14], [1, 15], [2, 16], [2, 17], [2, 18], [2, 19], [2, 20], [2, 21]], 6, 3);
    palisade(b, [[39, 13], [39, 14], [39, 15], [38, 16], [38, 17], [38, 18], [38, 19], [38, 20], [38, 21]], 6, 4);
    palisade(b, [[10, 39], [11, 39], [12, 39], [13, 39], [27, 39], [28, 39], [29, 39], [30, 39]], 5, 5);
    loot(b, 5, 19, 1); loot(b, 35, 17, 2); loot(b, 13, 9, 3);
    wreck(b, 35, 20);
    ribcage(b, 5, 13, 'z', [3, 4]);
    beastSkull(b, 35, 12);
    limb(b, [[10, TERRACE + 1, 9], [10, TERRACE + 1, 10]], BONE);
    for (const [x, z, t, l] of [[6, 36, 9, 1], [34, 36, 7, -1], [32, 3, 8, 1]]) snag(b, x, z, t, l);
    return {};
  },
});
