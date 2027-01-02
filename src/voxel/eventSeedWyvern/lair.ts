/**
 * Stage 3, the charred lair: the crag has burst into an amphitheatre of basalt with magma in its seams. In the
 * back wall, under the skull of an older dragon, a vault holds the hoard. Over the floor there is only sky.
 */
import { BlockId as B } from '../blocks';
import { hash, type BlueprintBuilder } from '../prefabs/builder';
import { BASALT, BONE, CHAR, PERCHES, columnOf, crackLine, cragHeight, defineSeed, egg, groundCrack, limb, onPlot, put, ribcage, rolling, slabOf, terrain, topOf } from './kit';
import { HEART_Z, LAND, MID, PATH, SEED_HEIGHT } from './schema';

const HALF = 13, FLOOR = 1;
const CRAGS = [22, 20, 13, 14] as const;
const cheb = (x: number, z: number): number => Math.max(Math.abs(x - MID), Math.abs(z - HEART_Z));

/** Floor, two steps in the south, and a horseshoe of cliffs that climbs towards the back. */
function height(x: number, z: number): number {
  const dx = x - MID, d = cheb(x, z), c = columnOf(x, z);
  if (d <= HALF) return FLOOR;
  const step = Math.min(LAND, FLOOR + d - HALF);
  if (z > HEART_Z && Math.abs(dx) <= PATH + 1) return step;
  // 0 at the mouth of the horseshoe, 1 at the back wall.
  const back = Math.min(1, Math.max(0, (38 - z) / 32)), rim = d - HALF;
  let h = LAND + 1 + 14.5 * back ** 1.15 + (c - 0.5) * (4 + 5 * back);
  if (rim === 1) h -= 1 + 5 * back * hash(Math.round(c * 997), 1, 0, 81); // columns broken off short along the floor
  if (z > HEART_Z + HALF) h = LAND + Math.round(3.4 * c) - (rim >= 5 ? 1 : 0);
  if (d >= 19 && z < 34) h -= 1 + 3 * hash(Math.round(c * 997), 2, 0, 81);
  if (Math.abs(dx) <= 10 && z <= 8) h = Math.max(h, 16) + (z < 5 ? 3 * (1 - Math.abs(dx) / 14) : 0);
  PERCHES.forEach((p, i) => { h = Math.max(h, cragHeight(x, z, p, CRAGS[i], i < 2 ? 12 : LAND + 1, i < 2 ? 5.5 : 5)); });
  PERCHES.forEach(([px, pz], i) => { if (Math.max(Math.abs(x - px), Math.abs(z - pz)) <= 1) h = CRAGS[i]; });
  return Math.round(h);
}

/** The floor: a great scorch thrown out from the middle in rays, slabs of clinker, talon furrows. */
function ground(x: number, y: number, z: number): B {
  const dx = x - MID, dz = z - HEART_Z, r = Math.hypot(dx, dz), d = cheb(x, z), h = hash(x, y, z, 82), q = slabOf(x, z, 3);
  if (d > HALF) {
    if (z > HEART_Z && Math.abs(dx) <= PATH) return h < 0.3 ? B.Cobble : h < 0.6 ? B.Stone : B.CaveStone;
    return y > LAND + 3 ? (q < 0.5 ? B.Stone : q < 0.62 ? B.Cobble : B.CaveStone) : q < 0.3 ? B.RoofSlate : q < 0.8 ? B.CaveStone : B.Stone;
  }
  const ray = Math.floor((Math.atan2(dz, dx) / Math.PI + 1) * 13), far = 4 + 8.5 * hash(ray, 1, 0, 83);
  if (r < far) return r > 3.2 && q < 0.3 ? B.RoofSlate : B.RoofRidge;
  for (const [cx, cz, s] of [[11, 31, 1], [28, 31, -1], [29, 13, 1], [11, 13, -1]]) {
    const u = (x - cx) * s + (z - cz), v = (x - cx) * s - (z - cz);
    if (Math.abs(u) <= 2 + (v & 1) && Math.abs(v) <= 4 && v % 3 === 0) return B.Stone;
  }
  if (rolling(x, z, 5, 85) > 0.74) return q < 0.7 ? B.RedRockDark : B.CaveStone;
  return h < 0.05 ? B.Cobble : q < 0.45 ? B.RoofSlate : q < 0.88 ? B.CaveStone : B.Stone;
}

/** A fissure in the side wall, tall enough to step into, with the magma showing at its back; the seam runs on up the cliff. */
function fissure(b: BlueprintBuilder, side: 1 | -1, z: number, tall: number, lit: readonly number[]): void {
  const X = (i: number): number => MID + side * (HALF + i);
  for (let w = -2; w <= 2; w++) {
    const t = Math.abs(w) === 2 ? 0 : w === 0 ? tall : tall - 2;
    for (let i = 1; i <= (w === 0 ? 3 : 2); i++) for (let y = FLOOR; y <= FLOOR + t; y++) put(b, X(i), y, z + w, y === FLOOR ? B.RedRockDark : B.Air);
    // Baked red where the heat has been at it.
    for (let y = FLOOR + 1; y <= FLOOR + tall + 1; y++) for (let i = 1; i <= 4; i++) if (b.grid.isBlock(X(i), y, z + w)) { if (Math.abs(w) < 2 && hash(i, y, z + w, 86) < 0.5) b.set(X(i), y, z + w, B.RedRockDark); break; }
  }
  // The seam: behind the gap first, then on the face above it.
  for (let y = FLOOR + 1; y <= FLOOR + tall + 7; y++) {
    const k = y - FLOOR, o = k > tall ? Math.round(Math.sin(k * 1.3)) : 0;
    let i = 1;
    while (i < 6 && !b.grid.isBlock(X(i), y, z + o)) i++;
    if (i >= 6) break;
    b.set(X(i), y, z + o, lit.includes(k) ? B.OvenGlow : B.RedRock);
    if (k <= tall) for (const w of [-1, 1]) for (let q = 1; q <= 4; q++) if (b.grid.isBlock(X(q), y, z + w)) { b.set(X(q), y, z + w, B.RedRockDark); break; }
  }
}

/** Ceiling of the vault over a column, highest in the middle. */
const vault = (dx: number): number => Math.floor(FLOOR + 9.4 - dx * dx * 0.085);
const VAULT_HALF = 7;

/** The Hoard Alcove: fifteen wide, eight deep, its ceiling ribbed like the inside of a chest. */
function alcove(b: BlueprintBuilder): void {
  for (let z = 1; z <= 8; z++) for (let dx = -VAULT_HALF; dx <= VAULT_HALF; dx++) {
    const x = MID + dx, top = vault(dx);
    b.set(x, FLOOR, z, hash(x, 0, z, 87) < 0.3 ? B.RoofSlate : B.CaveStone);
    b.fill(x, FLOOR + 1, z, x, top, z, B.Air);
    if (z === 3 || z === 6) b.set(x, top, z, BONE);
  }
  for (const z of [3, 6]) for (const s of [-1, 1]) {
    b.fill(MID + s * (VAULT_HALF + 1), FLOOR + 1, z, MID + s * (VAULT_HALF + 1), vault(VAULT_HALF), z, BONE);
  }
  // Gold lies in drifts against the walls; a lane is trodden through it to where the hoard is counted.
  for (let z = 1; z <= 7; z++) for (let dx = -VAULT_HALF; dx <= VAULT_HALF; dx++) {
    const x = MID + dx, lane = Math.abs(dx) <= 1 && z >= 3, ax = Math.abs(dx);
    if (lane) continue;
    const drift = Math.max(ax - 2.2, 0) * 0.62 + Math.max(0, 3.4 - z) * 1.05 - Math.max(0, z - 4) * 0.75 + 1.1 * (rolling(x, z, 2.5, 88) - 0.5);
    for (let y = 1; y <= Math.min(4, Math.round(drift)); y++) {
      const h = hash(x, y, z, 89);
      b.set(x, FLOOR + y, z, h < 0.84 ? B.GoldTrim : h < 0.9 ? B.Crate : h < 0.95 ? B.Vermilion : B.WoodPlank);
    }
  }
  // Coffers half sunk in it, a fallen standard, and the last of the clutch.
  for (const [dx, z] of [[-5, 4], [-4, 4], [5, 5], [4, 2]]) { const x = MID + dx, y = topOf(b, x, z, FLOOR + 5); b.set(x, y + 1, z, B.Crate); }
  const px = MID + 6, py = topOf(b, px, 3, FLOOR + 5);
  limb(b, [[px, py, 3], [px, py + 2, 3]], B.WoodDark);
  b.set(px, py + 2, 4, B.Vermilion); b.set(px, py + 1, 4, B.Vermilion);
  egg(b, MID - 4, topOf(b, MID - 4, 2, FLOOR + 5), 2, 'egg', [[3, 0], [2, 1]], 90);
  // Magma behind the back wall.
  for (const [dx, y, hot] of [[0, 3, 0], [0, 4, 1], [0, 5, 0], [1, 5, 0], [1, 6, 1], [1, 7, 0], [0, 7, 0], [0, 8, 1], [0, 9, 0], [2, 6, 0], [3, 6, 0], [3, 7, 0], [-1, 5, 0], [-2, 5, 0]]) b.set(MID + dx, FLOOR + y, 0, hot ? B.OvenGlow : B.RedRock);
}

/**
 * The skull over the mouth of the vault. It looks south, its upper teeth hang across the top of the opening,
 * and its horns stand up against the sky.
 */
function dragonSkull(b: BlueprintBuilder): void {
  const M = (dx: number, y: number, z: number, p: Parameters<typeof put>[4]): void => { put(b, MID + dx, y, z, p); if (dx !== 0) put(b, MID - dx, y, z, p); };
  const face = (dx: number, y0: number, y1: number, z: number): void => { for (let y = y0; y <= y1; y++) M(dx, y, z, BONE); };
  // Hollow it out of the cliff first, so that the dome stands free of the rock.
  for (let dx = 0; dx <= 9; dx++) for (let y = 12; y < SEED_HEIGHT; y++) for (let z = 5; z <= 8; z++) M(dx, y, z, B.Air);
  // Brow, dome and cheeks, half-width by height.
  const rows: readonly (readonly [number, number])[] = [[11, 6], [12, 7], [13, 7], [14, 7], [15, 7], [16, 6], [17, 6], [18, 5], [19, 3]];
  for (const [y, half] of rows) for (let dx = 0; dx <= half; dx++) for (let z = 4; z <= (y >= 18 ? 6 : dx >= half - 1 ? 6 : 7); z++) M(dx, y, z, BONE);
  // The muzzle comes forward between the eyes and carries the teeth.
  for (let dx = 0; dx <= 3; dx++) face(dx, 11, 15 - (dx > 2 ? 1 : 0), 8);
  for (let dx = 4; dx <= 6; dx++) face(dx, 11, 12, 8);
  // Nostrils, eye pits with a coal in each, a seam down the forehead.
  for (let y = 12; y <= 13; y++) M(1, y, 8, B.RoofRidge);
  for (let dx = 3; dx <= 6; dx++) for (let y = 14; y <= 16; y++) if (!(dx === 6 && y === 16) && !(dx === 3 && y === 14)) { M(dx, y, 7, B.Air); M(dx, y, 8, B.Air); M(dx, y, 6, B.Air); M(dx, y, 5, B.RoofRidge); }
  M(4, 15, 5, B.OvenGlow);
  for (let dx = 2; dx <= 7; dx++) M(dx, 17, 7 + (dx < 6 ? 1 : 0), BONE);
  for (const y of [18, 17, 16]) put(b, MID, y, y === 18 ? 6 : 7, B.RoofRidge);
  // Upper teeth: long at the corners, short in the middle, never below head-and-a-half.
  for (const [dx, n] of [[0, 1], [2, 2], [4, 2], [6, 4]]) for (let i = 1; i <= n; i++) M(dx, 11 - i, 8, B.Sand);
  // Lower tusks rise from the floor at either side of the mouth.
  for (const s of [-1, 1]) limb(b, [[MID + s * 8, FLOOR, 8], [MID + s * 8, 4, 8], [MID + s * 7, 5, 8], [MID + s * 7, 7, 8]], B.Sand);
  // Horns, two thick at the root, sweeping out and up.
  for (const s of [-1, 1]) for (const [oz, oy] of [[6, 0], [5, 0], [6, 1], [5, 1]]) {
    limb(b, [[MID + s * 5, 17 + oy, oz], [MID + s * 9, 19 + oy, oz], [MID + s * 11, 23 + oy, oz], ...(oy === 0 && oz === 6 ? [[MID + s * 11, 27, oz], [MID + s * 9, 30, oz]] as [number, number, number][] : [[MID + s * 11, 27, oz], ...(oy === 0 ? [[MID + s * 10, 29, oz]] as [number, number, number][] : [])] as [number, number, number][])], B.Sand);
  }
}

/** A basalt fang leaning in over the way, clear of the path itself. */
function fang(b: BlueprintBuilder, s: 1 | -1, tall: number): void {
  const x = MID + s * 6, z = 38;
  for (let y = 0; y <= tall; y++) {
    const k = y / tall, half = k < 0.45 ? 1 : 0, lean = -s * Math.round(2 * k * k);
    for (let dz = -half; dz <= half; dz++) for (let dx = -half; dx <= (k < 0.75 ? Math.max(half, s > 0 ? 1 : 0) : half); dx++) {
      const px = x + dx + lean;
      if (Math.abs(px - MID) > PATH + 1 && b.grid.inside(px, LAND + y, z + dz)) b.set(px, LAND + y, z + dz, k > 0.8 ? B.Stone : BASALT);
    }
  }
}

export const wyvernSeedLair = defineSeed({
  id: 'wyvern_seed_lair',
  name: 'Wyvern Crag: Charred Dragon Roost',
  stage: 3,
  clear: { min: { x: MID - HALF, y: FLOOR + 1, z: HEART_Z - HALF }, max: { x: MID + HALF, y: SEED_HEIGHT - 1, z: HEART_Z + HALF } },
  build(b) {
    terrain(b, height, ground);
    alcove(b);
    dragonSkull(b);
    fissure(b, -1, 14, 6, [1, 2, 4, 5, 9]); fissure(b, 1, 15, 6, [1, 2, 4, 5, 9]);
    fissure(b, -1, 22, 5, [1, 2, 4, 7]); fissure(b, 1, 23, 5, [1, 2, 4, 7]);
    // Seams run from the fissures out under the floor.
    groundCrack(b, crackLine(7, 14, 70, 7, 21), [2]); groundCrack(b, crackLine(33, 15, -70, 7, 22), [2]);
    groundCrack(b, crackLine(7, 22, 110, 6, 23), [3]); groundCrack(b, crackLine(33, 23, -110, 6, 24), [3]);
    fang(b, -1, 9); fang(b, 1, 8);
    // Old meals on the southern rim.
    ribcage(b, 28, 38, 'x', [3, 4, 3]);
    return { hoardUnder: FLOOR + 5 };
  },
});

