/** Zones 1 and 2: the roots, the cavern under them, and the two hollow chambers of the trunk. */
import { BlockId as B } from '../blocks';
import { hash } from '../prefabs/builder';
import { BARK, HEARTWOOD, LIMB, LIT_SILK, MOSS_FLOOR, RINGS, ROOTWALL, SILK, barkRidge, mossPatch } from './paint';
import { DEG, along, angle, knots, polar, radius, turn, type Spiral, type TreeBuilder } from './kit';
import { TREE_CENTER as C } from './schema';

/** Inner radius of the chambers: 23 voxels across. */
export const ROOM_R = 11.3;
/** Feet heights of the three floors inside. */
export const CAVERN = 1, LOWER = 17, UPPER = 33;
/** First solid layer over each room. */
const LOWER_SLAB = 15, UPPER_SLAB = 31, CAP = 55;

const ROOT_ANGLES = [23, 45, 67, 113, 135, 157, 180, 203, 225, 247, 293, 315, 337] as const;
const ARCHES = [0, 90, 270] as const;

/** Mean radius of the trunk by height: a flared foot, a straight bole, a swell under the crown. */
const BOLE = [[0, 15], [4, 14.4], [9, 13.8], [14, 13.5], [22, 13.3], [42, 13.3], [50, 14], [55, 15.2], [60, 17]] as const;

export function trunkRadius(deg: number, y: number): number {
  const foot = Math.max(0, 1 - y / 13), buttress = Math.max(0, ...ROOT_ANGLES.map((a) => 1 - turn(a, deg) / 7));
  return along(BOLE, y) + 0.75 * barkRidge(deg, y) + 3 * foot * buttress;
}

// ============================================================================ wood

export function growTrunk(t: TreeBuilder): void {
  for (let y = 0; y <= 58; y++)
    t.columns(C, C, 21, (x, z) => { if (radius(x, z) <= trunkRadius(angle(x, z), y)) t.set(x, y, z, BARK); });

  // ---- great roots: over the ground, and out to the corners of the plot
  ROOT_ANGLES.forEach((a, i) => {
    const corner = a % 90 === 45, lift = hash(i, 1, 0, 3) * 2.4, bend = (hash(i, 2, 0, 3) - 0.5) * 12;
    // The corner giants buckle on their way out; the lesser ones plunge straight into the ground.
    t.limb(knots(corner
      ? [[a, 11.5, 17 + lift, 2.4], [a + bend * 0.3, 14.8, 11 + lift, 2.9], [a + bend, 18.4, 5.4 + lift * 0.5, 2.6], [a + bend * 0.8, 21.6, 1.6, 2.3], [a - bend * 0.5, 24.6, 2.6, 1.9], [a - bend * 0.3, 28.4, 0, 1.5]]
      : [[a, 12, 12 + lift, 1.2], [a + bend * 0.4, 14.8, 7.5 + lift, 1.6], [a + bend * 0.9, 17, 3, 1.5], [a + bend * 0.5, 19.2, 0.9, 1.3], [a, 20.6, 0, 1]]), LIMB);
  });
  // Beside each giant a lesser root rears up and dives again: low gates nobody built.
  for (const [a, k] of [[45, -1], [135, 1], [225, -1], [315, 1]] as const)
    t.limb(knots([[a + 9 * k, 17, 6, 1.6], [a + 11 * k, 20.5, 7.6, 1.4], [a + 12 * k, 23.6, 6.4, 1.2], [a + 11 * k, 25.6, 2.6, 1.2], [a + 10 * k, 26.4, 0, 1.4]]), LIMB);

  // ---- entry arches: pairs of roots meeting over the way in, one behind the other
  for (const a of ARCHES) for (const [d, half, high, w] of [[15.2, 4.9, 9.6, 2], [18.6, 5, 8.6, 1.6]] as const) {
    const at = (side: number, y: number, r: number = w) => {
      const s = Math.sin(a * DEG), c = Math.cos(a * DEG);
      return [C + d * s + side * c, y, C + d * c - side * s, r] as const;
    };
    t.limb([at(-half - 0.8, 0), at(-half, 4, w * 0.9), at(-half * 0.55, high - 1.2, w * 0.85), at(0.6, high, w * 0.8), at(half * 0.65, high - 1.6, w * 0.85), at(half, 4, w * 0.9), at(half + 0.6, 0)], LIMB);
  }
}

// ============================================================================ hollows

/** Rough radius of the cavern: wider than the rooms above, and never quite round. */
const cavernR = (deg: number, y: number): number => 12.1 + 0.5 * Math.sin(deg * DEG * 5 + y * 0.5) + 0.4 * Math.sin(deg * DEG * 3 - y * 0.35) - 0.07 * y;

export function hollowTrunk(t: TreeBuilder): void {
  // Linings first: one skin of inner wood that the hollowing then uncovers.
  t.columns(C, C, 14, (x, z) => {
    const r = radius(x, z), a = angle(x, z);
    for (let y = 0; y < LOWER_SLAB; y++) if (r <= cavernR(a, y) + 1.3 && t.isBlock(x, y, z)) t.set(x, y, z, ROOTWALL);
    for (let y = LOWER_SLAB; y <= CAP; y++) if (r <= ROOM_R + 1.1 && t.isBlock(x, y, z)) t.set(x, y, z, HEARTWOOD);
  });
  t.columns(C, C, 14, (x, z) => {
    const r = radius(x, z), a = angle(x, z);
    if (r <= cavernR(a, 1)) t.set(x, 0, z, MOSS_FLOOR);
    for (let y = CAVERN; y < LOWER_SLAB; y++) if (r <= cavernR(a, y)) t.clear(x, y, z, false);
    if (r > ROOM_R) return;
    for (let y = LOWER; y < UPPER_SLAB; y++) t.clear(x, y, z, false);
    // The upper room closes in a low dome.
    for (let y = UPPER; y < CAP - (r > 10.4 ? 2 : r > 8.6 ? 1 : 0); y++) t.clear(x, y, z, false);
    for (const floor of [LOWER, UPPER]) {
      t.set(x, floor - 1, z, RINGS);
      t.set(x, floor - 2, z, B.PineTrunk);
    }
  });

  // ---- ways in, each 5 wide and 6 high, paved to the edge of the plot
  for (const a of ARCHES) {
    t.passage(a, 10, 22, 2, CAVERN, 6);
    t.spoke(a, 10, 22, 2, (x, z) => t.set(x, 0, z, MOSS_FLOOR));
  }
}

// ============================================================================ the climb inside

/** East of the south door, round by the north wall, over the west arch, and up by the south. */
export const CAVERN_STAIR: Spiral = {
  keys: [[112, CAVERN], [168, 5], [192, 5], [385, LOWER]], rIn: 7, rOut: 11.4, base: 0,
  gaps: [[170, 190]], lamps: [[196, B.Lantern], [262, B.Lantern], [330, B.Lantern]],
};
export const LOWER_STAIR: Spiral = {
  keys: [[50, LOWER], [168, 26], [192, 26], [322, UPPER]], rIn: 7, rOut: 11.4, base: LOWER - 1,
  gaps: [[168, 192]], lamps: [[110, B.Lantern], [200, B.Lantern], [262, B.Lantern]],
};
export const UPPER_STAIR: Spiral = {
  keys: [[346, UPPER], [438, 41], [462, 41], [608, 48], [645, 48]], rIn: 7, rOut: 11.4, base: UPPER - 1,
  gaps: [[438, 462]], lamps: [[410, B.Lantern], [470, B.Lantern], [540, B.Lantern], [600, B.Lantern]],
};

/** Hanging bridge through the middle of a room: 3 wide, rope rails, slung from the ceiling. */
function innerBridge(t: TreeBuilder, alongX: boolean, feet: number, ceiling: number): void {
  const at = (i: number, j: number): [number, number] => (alongX ? [C - i, C + j] : [C + j, C + i]);
  for (let i = -7; i <= 12; i++) {
    for (let j = -1; j <= 1; j++) { const [x, z] = at(i, j); t.deck(x, z, feet, hash(i, j, feet, 5) < 0.2 ? B.TrainingPost : i % 2 ? B.WoodPlank : B.WoodDark, null, 5); }
    if (i > 11) continue;
    for (const j of [-2, 2]) {
      const [x, z] = at(i, j), post = ((i + 7) % 9) === 0;
      if (t.isKept(x, feet, z)) continue;
      t.dress(x, feet - 1, z, B.WoodDark);
      if (post) for (let y = feet; y < ceiling; y++) t.dress(x, y, z, y <= feet + 1 ? B.WoodDark : B.Thatch);
      else t.dress(x, feet + 1, z, B.Thatch);
    }
  }
}

/** A shelf of bark outside the wall, 11 wide, with a broken parapet and a doorway behind it. */
function balcony(t: TreeBuilder, deg: number, feet: number, doorHeight: number): void {
  const p = polar(deg, 13);
  t.columns(p.x, p.z, 5.5, (x, z) => {
    const out = radius(x, z), d = Math.hypot(x - p.x, z - p.z);
    if (out < 12.4) return;
    for (let k = 1; k <= 4; k++) if (d <= 5.6 - (k - 1) * 1.25) t.put(x, feet - k, z, k === 1 ? RINGS : BARK);
    if (out > 15.5 || !t.isBlock(x, feet, z)) for (let y = feet; y < feet + 6; y++) t.clear(x, y, z);
    if (d > 4.5 && hash(x, feet, z, 8) < 0.72) { t.set(x, feet, z, BARK); if (hash(x, feet, z, 9) < 0.25) t.set(x, feet + 1, z, BARK); }
  });
  t.passage(deg, 11, 14.6, 2, feet, doorHeight);
}

/** A knothole: an oval window with a thick lip, and a clear view out of it. */
function knothole(t: TreeBuilder, deg: number, y0: number, half: number, high: number): void {
  for (const lip of [true, false]) t.spoke(deg, lip ? 12.2 : 11.4, lip ? 15.4 : 21, half + 1.4, (x, z, out, side) => {
    for (let y = Math.floor(y0 - high - 2); y <= y0 + high + 2; y++) {
      const q = Math.hypot(side / (half + 0.35), (y - y0) / (high + 0.35)), lipQ = Math.hypot(side / (half + 1.45), (y - y0) / (high + 1.45));
      if (lip) { if (lipQ <= 1 && out <= trunkRadius(deg, y) + 1.1) t.put(x, y, z, hash(x, y, z, 14) < 0.25 ? B.PineTrunk : B.WoodDark); }
      else if (q <= 1 && y < 53) t.clear(x, y, z);
    }
  });
}

export function furnishTrunk(t: TreeBuilder): void {
  // Knotholes are cut before the stairs, which close whatever a window took from under them.
  for (const [a, y, w, h] of [
    [90, 23.5, 2, 2.5], [138, 27, 1, 2], [225, 20.5, 2, 2.5], [312, 23, 3, 4], [30, 24, 2, 3], [262, 23, 2, 3],
    [45, 42, 2, 2.5], [0, 39, 2, 3], [90, 44.5, 3, 2.5], [225, 37, 3, 3], [318, 41, 3, 4], [135, 37, 1, 2], [150, 49.5, 2, 2.5], [25, 49, 1, 2],
  ] as const) knothole(t, a, y, w, h);

  t.spiral(CAVERN_STAIR);
  t.spiral(LOWER_STAIR);
  t.spiral(UPPER_STAIR);
  const room = (x: number, z: number) => radius(x, z) <= ROOM_R;
  t.curb(LOWER, room, B.PineTrunk);
  t.curb(UPPER, room, B.PineTrunk);

  innerBridge(t, false, 26, UPPER_SLAB);
  innerBridge(t, true, 41, CAP);
  balcony(t, 180, LOWER, 6);
  balcony(t, 0, 26, 5);
  balcony(t, 180, UPPER, 6);
  balcony(t, 270, 41, 5);

  // ---- strongbox alcoves of the cavern: one off the stair's landing, two at floor level
  t.niche(180, 11, 14, 2, 5, 4, B.WoodDark);
  t.niche(45, 11, 15, 2, CAVERN, 4, B.WoodDark);
  t.niche(315, 11, 15, 2, CAVERN, 4, B.WoodDark);
  for (const a of [45, 315]) t.spoke(a, 9, 15, 2, (x, z) => t.set(x, 0, z, MOSS_FLOOR));

  // ---- ribs under the two upper ceilings
  for (const y of [LOWER_SLAB - 1, UPPER_SLAB - 1]) for (let a = 22; a < 382; a += 45) t.spoke(a, 2.5, 12, 0.5, (x, z, out) => {
    t.dress(x, y, z, B.WoodDark);
    if (out > 9.5) t.dress(x, y - 1, z, B.WoodDark);
  });
}

// ============================================================================ dressing

const X = [1, 0, 0] as const, Y = [0, 1, 0] as const, Z = [0, 0, 1] as const;

/** An egg sac on its thread. */
function sac(t: TreeBuilder, x: number, y: number, z: number, r: number): void {
  if (!t.thread(x, y, z, SILK)) return;
  t.ball(x, y, z, r, (i, j, k) => t.dress(i, j, k, j < y ? LIT_SILK : SILK));
  t.dress(x, y - Math.floor(r) - 1, z, SILK);
}

/** A lamp on the wall: the last free cell looking outward from the middle of the room. */
function sconce(t: TreeBuilder, deg: number, y: number, light: B): void {
  for (let r = 8; r < 14; r += 0.25) {
    const a = polar(deg, r), b = polar(deg, r + 0.75), x = Math.round(a.x), z = Math.round(a.z);
    if (t.isBlock(x, y, z)) return;
    if (!t.isBlock(Math.round(b.x), y, Math.round(b.z)) || t.isKept(x, y, z)) continue;
    t.dress(x, y, z, light);
    return;
  }
}

/** A ragged curtain of silk hanging from the ceiling along a curved line. */
function drape(t: TreeBuilder, a0: number, a1: number, r: number, ceiling: number, drop: number): void {
  const seen = new Set<number>();
  for (let a = a0; a <= a1; a += 2) {
    const p = polar(a, r + 0.7 * Math.sin(a * 0.3)), x = Math.round(p.x), z = Math.round(p.z);
    if (seen.has(x * 64 + z)) continue;
    seen.add(x * 64 + z);
    const n = Math.round(drop * (0.35 + 0.65 * hash(x, ceiling, z, 62)) * Math.sin((Math.PI * (a - a0 + 3)) / (a1 - a0 + 6)) ** 0.5);
    for (let y = ceiling - 1; y >= ceiling - n; y--) if (!t.dress(x, y, z, SILK)) break;
  }
}

export function dressTrunk(t: TreeBuilder): void {
  // ---- cavern: a spring among the stones, crystals growing round it, rootlets and silk overhead
  t.ball(C + 1, 0, C - 2, 2.6, (x, y, z) => { if (y === 0) t.set(x, y, z, B.Water); });
  for (const [dx, dz, h] of [[-2, -4, 3], [-1, -5, 2], [-3, -3, 1], [4, -4, 2], [5, -3, 1], [4, 0, 1]] as const)
    for (let y = CAVERN; y < CAVERN + h; y++) t.dress(C + dx, y, C + dz, y === CAVERN && h > 1 ? B.CaveStone : B.SpiritCrystal);
  for (const [a, r, y, n] of [[60, 11.4, 6, 3], [148, 11.2, 11, 3], [232, 11.4, 3, 2], [300, 11.4, 6, 3], [20, 11, 11, 2]] as const)
    for (let k = 0; k < n; k++) { const p = polar(a + k * 4, r - (k === 1 ? 0.9 : 0)); t.dress(Math.round(p.x), y + (k === 1 ? 1 : 0), Math.round(p.z), B.SpiritCrystal); }
  for (let i = 0; i < 26; i++) {
    const p = polar(hash(i, 1, 1, 91) * 360, 2 + hash(i, 2, 1, 91) * 9), n = 1 + Math.floor(hash(i, 3, 1, 91) * 4);
    for (let y = LOWER_SLAB - 1; y >= LOWER_SLAB - n; y--) if (!t.dress(Math.round(p.x), y, Math.round(p.z), i % 3 ? B.PineTrunk : B.BambooLeaves)) break;
  }
  drape(t, 30, 80, 9, LOWER_SLAB, 7);
  drape(t, 205, 250, 5.4, LOWER_SLAB, 6);
  drape(t, 120, 170, 5.6, LOWER_SLAB, 5);
  sac(t, C + 6, 9, C + 5, 1.5);
  sac(t, C - 4, 10, C + 4, 1.2);

  // ---- lower chamber: the nursery
  t.web(C - 6.5, 24, C + 4, [0.5, 0, 0.87], Y, 5.4, SILK);
  drape(t, 205, 255, 5.5, UPPER_SLAB, 7);
  drape(t, 280, 330, 5.2, UPPER_SLAB, 5);
  sac(t, C - 4, 25, C - 3, 1.9);
  sac(t, C - 6, 27, C + 1, 1.3);
  sac(t, C + 4, 27, C - 4, 1.5);
  sac(t, C + 5, 23, C + 1, 1.2);

  // ---- upper chamber: one great web across the dome, sacs strung under it
  t.web(C, 52, C, X, Z, 7.6, SILK);
  t.web(C - 7, 46, C + 5, [0.6, 0, 0.8], Y, 4.6, SILK);
  sac(t, C + 4, 47, C + 4, 2);
  sac(t, C - 3, 48, C - 4, 1.6);
  sac(t, C - 5, 46, C + 3, 1.2);
  sac(t, C + 2, 47, C - 6, 1.3);
  drape(t, 20, 70, 6, CAP, 6);
  drape(t, 190, 235, 5.8, CAP, 6);

  // ---- lamps of the last party that got this far, hung over the floors
  for (const [x, y, z, id] of [
    [C - 5, 24, C + 5, B.Lantern], [C + 5, 25, C - 5, B.Lantern], [C, 24, C - 3, B.Lantern], [C, 24, C + 5, B.Lantern], [C, 27, C - 5, B.SpiritLantern],
    [C - 6, 44, C - 3, B.Lantern], [C + 6, 43, C + 3, B.Lantern], [C + 1, 47, C + 5, B.SpiritLantern], [C - 1, 47, C - 5, B.SpiritLantern],
    [C - 5, 10, C - 1, B.SpiritLantern], [C + 5, 10, C, B.SpiritLantern],
  ] as const) if (t.thread(x, y + 1, z, B.WoodDark)) t.dress(x, y, z, id);

  for (const [a, y, id] of [
    [26, 5, B.Lantern], [64, 7, B.Lantern], [100, 8, B.SpiritLantern], [150, 12, B.Lantern], [228, 2, B.SpiritLantern], [300, 5, B.Lantern],
    [70, 27, B.Lantern], [155, 20, B.Lantern], [210, 21, B.Lantern], [288, 24, B.Lantern], [340, 25, B.Lantern],
    [20, 44, B.Lantern], [70, 48, B.Lantern], [160, 36, B.Lantern], [205, 42, B.Lantern], [290, 37, B.Lantern], [335, 46, B.Lantern],
  ] as const) sconce(t, a, y, id);

  // ---- moss and grass on whatever lies open to the rain near the ground
  for (let z = 0; z < t.d; z++) for (let x = 0; x < t.w; x++) if (radius(x, z) > 12.5) for (let y = 15; y > 0; y--) {
    const id = t.get(x, y, z);
    if ((id === B.PineTrunk || id === B.WoodDark || id === B.CobbleMossy) && !t.isBlock(x, y + 1, z) && !t.isKept(x, y + 1, z) && mossPatch(x, y, z)) t.set(x, y, z, hash(x, y, z, 30) < 0.8 ? B.Grass : B.CobbleMossy);
  }

  // ---- outside: bracket fungi to land on, lamps by the arches
  for (const [a, y, r] of [[58, 19, 3.2], [62, 27, 2.6], [52, 34, 2.2], [302, 31, 3], [296, 36, 2.3], [122, 20, 3], [116, 31, 2.6], [240, 27, 2.8], [205, 42, 2.2], [338, 17, 2.4], [20, 38, 2.4], [150, 39, 2.6]] as const) {
    const p = polar(a, 13.4);
    t.columns(p.x, p.z, r, (x, z) => {
      const d = Math.hypot(x - p.x, z - p.z);
      if (d > r) return;
      t.grow(x, y, z, d > r - 1 ? B.PlasterWarm : hash(x, y, z, 15) < 0.35 ? B.TrainingPost : B.Thatch);
      if (d < r - 1.3) t.grow(x, y - 1, z, B.TrainingPost);
    });
  }
  for (const a of ARCHES) {
    const s = Math.sin(a * DEG), c = Math.cos(a * DEG);
    for (const side of [-1, 1]) {
      const x = Math.round(C + 20.6 * s + side * 3 * c), z = Math.round(C + 20.6 * c - side * 3 * s);
      if (t.isKept(x, 3, z)) continue;
      for (let y = 0; y <= 3; y++) if (!t.isBlock(x, y, z)) t.set(x, y, z, y === 0 ? B.Stone : B.WoodDark);
      t.set(x, 4, z, a === 0 ? B.Lantern : B.SpiritLantern);
      t.set(x, 5, z, B.RoofRidge);
    }
  }
  // Silk strung across the top corners of the arches: something lives here.
  for (const a of ARCHES) t.spoke(a, 12, 14, 2, (x, z, _o, side) => { if (Math.abs(side) > 1.5) t.dress(x, 6, z, SILK); });
}
