/** The four fighting floors: shells, pillars and what each storey is for. Pure. */
import { BlockId as B } from '../blocks';
import { hash, mix, rect, type BlueprintBuilder, type Paint, type WallStyle } from '../prefabs/builder';
import { CarveAir, type Rotation } from '../prefabs/schema';
import { frame, ring, type Frame } from './kit';
import { DECK_HALF, FLOOR_Y, HALF, MID, PITCH, STAIR_TURN } from './layout';
import { buildStair, type StairStyle } from './stairs';

const centred = (h: number) => rect(MID - h, MID - h, MID + h, MID + h);
const EACH: readonly Rotation[] = [0, 1, 2, 3];

interface FloorStyle {
  wall: WallStyle;
  floor(u: number, v: number): B;
  stair: StairStyle;
  pillar: { at: number; shaft: Paint; base: B; cap: B; lamp: B };
  /** Roof skirt below the next storey: how far it stands out, and its tile. */
  eave: number;
}

const KEEP: Paint = mix(B.Stone, B.Cobble, 0.22, 231);
const STYLES: readonly FloorStyle[] = [
  // ---- 1 Gate Bastion: keep stone, arrow slits, iron
  {
    wall: { corner: B.FortressStone, post: B.FortressStone, bay: 7, fill: KEEP, base: B.Cobble, baseRows: 2, beam: B.FortressStone, windowRows: [4, 5, 6], windowHalf: 0 },
    floor: (u, v) => (Math.abs(u) <= 1 && v > 0 ? B.Vermilion : Math.abs(u) === 2 && v > 0 ? B.RoofRidge : (u + 40) % 5 === 0 || (v + 40) % 5 === 0 ? B.Cobble : hash(u + 60, 1, v + 60, 233) < 0.15 ? B.Cobble : B.Stone),
    stair: { tread: B.PlazaTile, mass: KEEP, rail: B.WoodDark, post: B.FortressStone, lamp: B.Lantern },
    pillar: { at: 9, shaft: mix(B.Stone, B.Cobble, 0.15, 235), base: B.FortressStone, cap: B.IronBlock, lamp: B.Lantern },
    eave: 5,
  },
  // ---- 2 Armory Cloister: brick and timber, plank floor, red pillars
  {
    wall: { corner: B.WoodDark, post: B.WoodDark, bay: 6, fill: B.PlasterWarm, base: B.Brick, baseRows: 2, beam: B.WoodDark, windowRows: [4, 5, 6], windowHalf: 1 },
    floor: (u, v) => (Math.max(Math.abs(u), Math.abs(v)) === 11 ? B.WoodDark : Math.max(Math.abs(u), Math.abs(v)) > 11 ? B.Brick : (v + 40) % 6 === 0 ? B.WoodDark : B.WoodPlank),
    stair: { tread: B.WoodPlank, mass: B.Brick, rail: B.Vermilion, post: B.WoodDark, lamp: B.Lantern },
    pillar: { at: 9, shaft: B.Vermilion, base: B.Brick, cap: B.WoodDark, lamp: B.Lantern },
    eave: 5,
  },
  // ---- 3 Jade Archive: white plaster, moss jade, paper windows
  {
    wall: { corner: B.RoofRidge, post: B.CobbleMossy, bay: 7, fill: B.Plaster, base: B.Stone, beam: B.RoofRidge, windowRows: [3, 4, 5, 6], windowHalf: 1 },
    floor: (u, v) => {
      const m = Math.max(Math.abs(u), Math.abs(v));
      return m === 7 || m === 12 ? B.CobbleMossy : m < 7 ? B.PlazaTile : (u + v + 80) % 4 === 0 ? B.CobbleMossy : B.PlazaTile;
    },
    stair: { tread: B.PlazaTile, mass: mix(B.Stone, B.CobbleMossy, 0.25, 237), rail: B.WoodDark, post: B.CobbleMossy, lamp: B.SpiritLantern },
    pillar: { at: 9, shaft: B.CobbleMossy, base: B.Stone, cap: B.GoldTrim, lamp: B.SpiritLantern },
    eave: 4,
  },
  // ---- 4 Sky-Guard Chamber: lacquer and gilt over slate, wide windows
  {
    wall: { corner: B.Vermilion, post: B.Vermilion, bay: 8, fill: B.PlasterWarm, base: B.RoofSlate, beam: B.GoldTrim, windowRows: [3, 4, 5, 6, 7], windowHalf: 2 },
    floor: (u, v) => {
      const m = Math.max(Math.abs(u), Math.abs(v));
      return m === 10 ? B.GoldTrim : Math.abs(u) === Math.abs(v) ? B.PlasterWarm : m > 10 ? B.RoofSlate : (u + v + 80) % 2 === 0 ? B.PlazaTile : B.Stone;
    },
    stair: { tread: B.PlazaTile, mass: B.RoofSlate, rail: B.Vermilion, post: B.Vermilion, lamp: B.Lantern },
    pillar: { at: 8, shaft: B.Vermilion, base: B.RoofRidge, cap: B.GoldTrim, lamp: B.Lantern },
    eave: 4,
  },
];

/** Shells, stairs and pillars of all four floors, then the roof skirts between them. */
export function buildTower(b: BlueprintBuilder): void {
  const k = frame(b);
  // ---- terrace: the ground layer over the whole plinth
  k.box(-MID, FLOOR_Y[0], -MID, MID, FLOOR_Y[0], MID, (x, _y, z) => {
    const u = x - MID, v = z - MID, m = Math.max(Math.abs(u), Math.abs(v));
    return m === MID || m === 20 ? B.Stone : Math.abs(u) <= 1 && v > 0 ? B.PlazaTile : hash(x, 2, z, 239) < 0.22 ? B.CobbleMossy : hash(x, 3, z, 241) < 0.4 ? B.Cobble : B.Stone;
  });
  STYLES.forEach((s, f) => {
    const y = FLOOR_Y[f], h = HALF[f];
    b.walls(centred(h), y + 1, y + PITCH - 1, s.wall);
    for (let v = -h + 1; v < h; v++) for (let u = -h + 1; u < h; u++) k.put(u, y, v, s.floor(u, v));
    // The slab above, one voxel proud of the next storey: a string course outside, the ceiling within.
    const above = y + PITCH, half = f === 3 ? DECK_HALF : h;
    b.slab(centred(half), above, f === 3 ? deckPaint : s.wall.beam);
    if (f === 0) b.ring(centred(h), above, B.Stone);
  });
  STYLES.forEach((s, f) => {
    // Floor of each storey again: the slab below was laid after it.
    const y = FLOOR_Y[f], h = HALF[f];
    for (let v = -h + 1; v < h; v++) for (let u = -h + 1; u < h; u++) k.put(u, y, v, s.floor(u, v));
  });
  STYLES.forEach((s, f) => {
    buildStair(b, FLOOR_Y[f], HALF[f], STAIR_TURN[f], s.stair);
    pillars(b, FLOOR_Y[f], s);
    eave(b, f, s);
  });
}

function deckPaint(x: number, _y: number, z: number): B {
  const u = x - MID, v = z - MID, d = Math.hypot(u, v), n = hash(x, 5, z, 243);
  if (Math.max(Math.abs(u), Math.abs(v)) === DECK_HALF) return B.Stone;
  if (n < 0.1) return B.CobbleMossy;
  if (d > 9.6 && d < 10.7) return n < 0.3 ? B.Brick : B.GoldTrim;
  if (d > 15.4) return n < 0.5 ? B.Cobble : B.Stone;
  return n < 0.28 ? B.Cobble : B.PlazaTile;
}

/** Four shattering pillars at the corners of the shaft, joined under the ceiling. */
function pillars(b: BlueprintBuilder, y: number, s: FloorStyle): void {
  const k = frame(b), p = s.pillar, top = y + PITCH - 1;
  ring(k, p.at, top, p.cap === B.IronBlock ? B.FortressStone : p.cap);
  for (const r of EACH) {
    const t = frame(b, r), a = p.at;
    const plus = (y0: number, y1: number, paint: Paint) => {
      t.box(a - 1, y0, -a, a + 1, y1, -a, paint);
      t.box(a, y0, -a - 1, a, y1, -a + 1, paint);
    };
    t.box(a - 1, y + 1, -a - 1, a + 1, y + 1, -a + 1, p.base);
    plus(y + 2, top - 2, p.shaft);
    plus(y + 4, y + 4, p.cap);
    plus(top - 2, top - 2, p.cap);
    t.box(a - 1, top - 1, -a - 1, a + 1, top - 1, -a + 1, p.cap);
    // One lamp per pillar, on a bracket toward the room's middle.
    t.put(a - 2, y + 8, -a, p.base);
    t.put(a - 2, y + 7, -a, p.lamp);
  }
}

/** Curved roof skirt on stepped brackets, with a lamp under each horn. */
function eave(b: BlueprintBuilder, f: number, s: FloorStyle): void {
  const h = HALF[f], y = FLOOR_Y[f] + 9, half = h + s.eave;
  b.roof(centred(half), y, { rise: [0, 1, 1, 1], hole: centred(h), maxSteps: s.eave - 1, horn: 3, lantern: B.Lantern, ridge: false });
  for (const r of EACH) {
    const t = frame(b, r);
    for (let a = -h; a <= h; a++) {
      if (Math.abs(a) !== h && (h - Math.abs(a)) % s.wall.bay !== 0) continue;
      t.box(a, y - 3, -h - 1, a, y - 1, -h - 1, B.WoodDark);
      t.box(a, y - 2, -h - 2, a, y - 1, -h - 2, B.WoodDark);
      t.put(a, y - 1, -h - 3, B.GoldTrim);
      // Close the gap up to the tiles so every bracket carries something.
      for (let o = 1; o < s.eave; o++) for (let q = y; q < y + 3 && !t.isBlock(a, q, -h - o); q++) t.put(a, q, -h - o, B.WoodDark);
    }
  }
}

// ============================================================================ what each floor holds

/** Hanging cloth against a wall: `a` along it, `o` the cell just inside. */
function banner(t: Frame, a: number, y: number, o: number, cloth: B, mark: B): void {
  t.box(a - 1, y + 10, o, a + 1, y + 10, o, B.WoodDark);
  t.box(a - 1, y + 5, o, a + 1, y + 9, o, cloth);
  t.put(a, y + 4, o, cloth);
  t.box(a, y + 7, o, a, y + 8, o, mark);
}

/** Lamp on an iron arm, a little above head height. */
function sconce(t: Frame, a: number, y: number, o: number, lamp: B): void {
  t.put(a, y + 6, o, B.IronBlock);
  t.put(a, y + 5, o, lamp);
}

export function dressBastion(b: BlueprintBuilder): void {
  const y = FLOOR_Y[0], h = HALF[0], k = frame(b), s = frame(b, 2);
  // ---- front gate: a doorway in the wall behind a five-wide porch
  b.doorway(MID, y + 1, MID + h, 'S', { jamb: B.FortressStone, lantern: null });
  k.box(-3, y + 1, h + 1, 3, y + 5, MID, CarveAir);
  for (const u of [-3, 3])
    for (const v of [h + 1, MID - 1]) {
      k.put(u, y + 1, v, B.FortressStone);
      k.box(u, y + 2, v, u, y + 6, v, B.Vermilion);
      k.put(u, y + 3, v, B.GoldTrim);
    }
  k.box(-5, y + 6, h + 1, 5, y + 6, MID - 1, B.WoodDark);
  k.box(-2, y + 6, h + 2, 2, y + 6, MID - 2, B.Vermilion);
  k.box(-1, y + 6, MID - 1, 1, y + 6, MID - 1, B.GoldTrim);
  for (const u of [-4, 4]) k.put(u, y + 5, MID - 1, B.Lantern);
  b.roof(rect(MID - 6, MID + h + 1, MID + 6, MID + MID), y + 7, { rise: [1, 1], horn: 1, ridge: false });
  k.box(-3, y + 9, h + 3, 3, y + 9, h + 3, B.RoofRidge);
  for (const u of [-4, 4]) k.put(u, y + 9, h + 3, B.GoldTrim);
  // ---- timber frame on the inner face of every wall the stairs leave free
  for (const r of EACH) {
    const t = frame(b, r), o = -h + 1;
    const free = (a: number): boolean => !t.isBlock(a, y + 1, o) && !t.isBlock(a, y + 9, o) && !t.isBlock(a, y + 5, o);
    for (let a = -h + 1; a < h; a++) {
      if (!free(a) || (r === 3 && a >= -12 && a <= -2)) continue;
      const post = (h - Math.abs(a)) % 7 === 0;
      t.box(a, y + (post ? 1 : 9), o, a, y + 9, o, B.WoodDark);
      if (post) t.put(a, y + 10, o, B.GoldTrim);
    }
  }
  // ---- raised portcullis inside, its teeth just clear of the lintel
  for (let u = -3; u <= 3; u++) s.box(u, y + (u % 2 === 0 ? 5 : 6), -h + 1, u, y + 10, -h + 1, u % 2 === 0 ? B.IronBlock : CarveAir);
  s.box(-3, y + 7, -h + 1, 3, y + 7, -h + 1, B.IronBlock);
  s.box(-4, y + 10, -h + 1, 4, y + 10, -h + 1, B.WoodDark);
  for (const u of [-4, 4]) s.box(u, y + 1, -h + 1, u, y + 9, -h + 1, B.FortressStone);

  // ---- Vault gatehouse over the great stair, against the west wall
  const gate = { u0: -18, u1: -14, v0: 3, v1: 11 }, lid = y + 7;
  k.box(gate.u1, y + 1, gate.v0, gate.u1, lid - 1, gate.v1, KEEP);
  k.box(gate.u0, y + 1, gate.v0, gate.u1, lid - 1, gate.v0, KEEP);
  k.box(gate.u0, y + 1, gate.v1, gate.u1 + 1, lid - 1, gate.v1, KEEP);
  k.box(gate.u0, y + 1, gate.v0 + 1, gate.u1 - 1, lid - 1, gate.v1 - 1, CarveAir);
  k.box(gate.u0, lid, gate.v0, gate.u1, lid, gate.v1, B.FortressStone);
  for (let v = gate.v0; v <= gate.v1; v += 2) k.put(gate.u1, lid + 1, v, B.FortressStone);
  for (const u of [-18, -16, -14]) for (const v of [gate.v0, gate.v1]) k.put(u, lid + 1, v, B.FortressStone);
  k.box(gate.u1, y + 1, gate.v1, gate.u1 + 1, lid, gate.v1, B.FortressStone);
  k.put(gate.u1 + 1, lid + 1, gate.v1, B.GoldTrim);
  k.box(-17, y + 1, gate.v1, -15, y + 4, gate.v1, CarveAir);
  k.box(-18, y + 5, gate.v1, -14, y + 5, gate.v1, B.IronBlock);
  k.put(-16, y + 5, gate.v1, B.GoldTrim);
  k.box(-17, y + 6, gate.v1, -15, y + 6, gate.v1, B.Vermilion);
  k.put(-14, y + 6, gate.v1 + 1, B.Lantern);
  // Dragon's-eye boss on the wall that faces the hall.
  k.box(-14, y + 3, 6, -14, y + 5, 8, B.Vermilion);
  k.put(-14, y + 4, 7, B.GoldTrim);
  k.put(-15, y + 6, 7, B.WoodDark);
  k.put(-15, y + 5, 7, B.Lantern);

  // ---- defenders' clutter, all of it against the walls
  const barricade = (u: number, v: number, along: number) => {
    k.box(u, y + 1, v, u + along, y + 1, v, B.WoodDark);
    for (let i = 0; i <= along; i += 2) k.box(u + i, y + 1, v, u + i, y + 2, v, i % 4 === 0 ? B.IronBlock : B.WoodDark);
  };
  barricade(6, h - 4, 4);
  barricade(-10, h - 4, 4);
  k.box(12, y + 1, h - 2, 15, y + 1, h - 1, B.Crate);
  k.box(13, y + 2, h - 1, 14, y + 2, h - 1, B.Crate);
  k.box(-17, y + 1, h - 2, -15, y + 1, h - 1, B.Crate);
  k.put(-17, y + 2, h - 1, B.Crate);
  banner(frame(b, 3), 8, y, -h + 1, B.Vermilion, B.GoldTrim);
  banner(s, -9, y, -h + 1, B.Vermilion, B.GoldTrim);
  banner(s, 9, y, -h + 1, B.Vermilion, B.GoldTrim);
  for (const a of [-12, 12]) sconce(s, a, y, -h + 1, B.Lantern);
  sconce(frame(b, 3), 13, y, -h + 1, B.Lantern);
  sconce(frame(b, 3), 3, y, -h + 1, B.Lantern);
}

export function dressArmory(b: BlueprintBuilder): void {
  // Stairs stand on the south and east walls; the well from below opens along the north.
  const y = FLOOR_Y[1], h = HALF[1], k = frame(b), w = frame(b, 3), n = frame(b);
  // ---- cloister arcade: slim posts and timber arches between the corner pillars
  for (const r of EACH) {
    const t = frame(b, r);
    for (const a of [-3, 3]) {
      t.put(a, y + 1, -9, B.Brick);
      t.box(a, y + 2, -9, a, y + 11, -9, B.WoodDark);
      for (const d of [-1, 1]) t.box(a + d, y + 10, -9, a + d, y + 11, -9, B.WoodDark);
      t.put(a, y + 9, -9, B.GoldTrim);
    }
    t.box(-7, y + 11, -9, 7, y + 11, -9, B.WoodDark);
  }
  // ---- armourer's hearth in the west wall
  w.box(-3, y + 1, -h + 1, 3, y + 6, -h + 2, B.Brick);
  w.box(-2, y + 7, -h + 1, 2, y + 8, -h + 2, B.Brick);
  w.box(-1, y + 9, -h + 1, 1, y + PITCH - 1, -h + 1, B.Brick);
  w.box(-1, y + 2, -h + 2, 1, y + 3, -h + 2, CarveAir);
  w.box(-1, y + 2, -h + 1, 1, y + 2, -h + 1, B.OvenGlow);
  w.box(-2, y + 4, -h + 2, 2, y + 4, -h + 2, B.IronBlock);
  w.box(-3, y + 6, -h + 2, 3, y + 6, -h + 2, B.Stone);
  // Quenching trough and a stack of ingots.
  w.box(5, y + 1, -h + 1, 7, y + 1, -h + 2, B.WoodDark);
  w.box(5, y + 2, -h + 1, 7, y + 2, -h + 1, B.IronBlock);
  // ---- weapon wall: blades upright in dark racks on the west and north-west
  const rack = (t: Frame, a0: number, a1: number) => {
    t.box(a0, y + 1, -h + 1, a1, y + 1, -h + 1, B.WoodDark);
    for (let a = a0; a <= a1; a++) {
      const tall = (a - a0) % 2 === 0;
      t.box(a, y + 2, -h + 1, a, y + 6, -h + 1, tall ? B.IronBlock : B.WoodPlank);
      if (tall) t.put(a, y + 3, -h + 1, B.GoldTrim);
    }
    t.box(a0, y + 7, -h + 1, a1, y + 7, -h + 1, B.WoodDark);
  };
  rack(w, -14, -8);
  rack(w, 9, 15);
  rack(n, -15, -9);
  for (const a of [-12, -5, 5, 12]) banner(w, a, y + (Math.abs(a) === 12 ? 3 : 0), -h + 1, B.Vermilion, B.GoldTrim);
  sconce(n, -7, y, -h + 1, B.Lantern);
  // ---- drill yard corner: posts to strike at
  for (const [u, v] of [[-14, 13], [-14, 9]]) {
    k.put(u, y + 1, v, B.Stone);
    k.box(u, y + 2, v, u, y + 3, v, B.TrainingPost);
  }
}

const SPINES: readonly B[] = [B.Vermilion, B.PlasterWarm, B.Brick, B.CobbleMossy, B.RoofSlate, B.WoodPlank];
/** Shelved books: dark boards every third row and every fifth column. */
const books = (a0: number, y0: number, salt: number): ((a: number, y: number) => B) => (a, y) =>
  (y - y0) % 3 === 0 || (a - a0) % 5 === 0 ? B.WoodDark : SPINES[Math.floor(hash(a + 30, y, salt, 251) * SPINES.length)];

export function dressArchive(b: BlueprintBuilder): void {
  // Stairs on the west and south walls; the well from below opens along the east.
  const y = FLOOR_Y[2], h = HALF[2], n = frame(b), e = frame(b, 1), k = frame(b);
  const shelf = (t: Frame, a0: number, a1: number, o: number, top: number, salt: number) => {
    const pick = books(a0, y + 1, salt);
    for (let a = a0; a <= a1; a++) for (let q = y + 1; q <= y + top; q++) t.put(a, q, o, pick(a, q));
    t.box(a0, y + top + 1, o, a1, y + top + 1, o, B.WoodDark);
  };
  // ---- the great north wall of books, two voxels deep round a scholar's niche
  for (const o of [-h + 1, -h + 2]) {
    shelf(n, -14, -4, o, 9, 1);
    shelf(n, 4, 14, o, 9, 2);
  }
  n.box(-3, y + 1, -h + 1, 3, y + 1, -h + 2, B.Stone);
  n.box(-3, y + 2, -h + 1, 3, y + 9, -h + 1, B.CobbleMossy);
  n.box(-2, y + 2, -h + 1, 2, y + 8, -h + 1, B.PaperScreen);
  n.box(0, y + 2, -h + 1, 0, y + 8, -h + 1, B.CobbleMossy);
  n.box(-2, y + 5, -h + 1, 2, y + 5, -h + 1, B.CobbleMossy);
  n.box(-4, y + 10, -h + 1, 4, y + 10, -h + 2, B.GoldTrim);
  for (const a of [-3, 3]) {
    n.put(a, y + 2, -h + 2, B.GoldTrim);
    n.put(a, y + 3, -h + 2, B.SpiritCrystal);
  }
  // ---- east wall beyond the stairwell, and two free-standing stacks beside the north pillars
  shelf(e, -15, -5, -h + 1, 7, 3);
  for (const s of [-1, 1]) {
    for (let v = -12; v <= -12; v++) for (let u = 3; u <= 7; u++) for (let q = y + 1; q <= y + 4; q++) k.put(s * u, q, v, books(3, y + 1, 4 + s)(u, q));
    k.box(s * 3, y + 5, -12, s * 7, y + 5, -12, B.CobbleMossy);
  }
  // ---- jade stelae down the two stair walls
  for (const r of [3, 2] as Rotation[]) {
    const t = frame(b, r);
    for (const a of [5, 11]) {
      if (t.isBlock(a, y + 2, -h + 2)) continue;
      t.put(a, y + 1, -h + 1, B.Stone);
      t.box(a, y + 2, -h + 1, a, y + 4, -h + 1, B.CobbleMossy);
      t.put(a, y + 5, -h + 1, B.GoldTrim);
    }
  }
  sconce(e, -10, y + 4, -h + 2, B.SpiritLantern);
  e.put(-10, y + 10, -h + 1, B.WoodDark);
}

export function dressSkyGuard(b: BlueprintBuilder): void {
  // Stairs on the north and west walls; the well from below opens along the south.
  const y = FLOOR_Y[3], h = HALF[3], k = frame(b);
  // ---- balconies south and east, each on the roof skirt below it
  for (const r of [1, 2] as Rotation[]) {
    const t = frame(b, r), o = -h;
    b.doorway(t.at(0, o).x, y + 1, t.at(0, o).z, r === 1 ? 'E' : 'S', { jamb: B.Vermilion, lantern: null });
    t.box(-3, y + 5, o, 3, y + 5, o, B.Vermilion);
    t.box(-3, y + 1, o, -3, y + 5, o, B.Vermilion);
    t.box(3, y + 1, o, 3, y + 5, o, B.Vermilion);
    t.put(0, y + 5, o, B.GoldTrim);
    t.box(-5, y, o - 4, 5, y, o - 1, B.WoodPlank);
    t.box(-5, y, o - 4, 5, y, o - 4, B.Vermilion);
    t.box(-5, y - 1, o - 3, 5, y - 1, o - 1, B.WoodDark);
    for (const a of [-4, 0, 4]) t.box(a, y - 2, o - 2, a, y - 2, o - 1, B.WoodDark);
    t.box(-5, y + 1, o - 4, 5, y + 4, o - 1, CarveAir);
    t.box(-5, y + 1, o - 4, 5, y + 1, o - 4, B.Vermilion);
    for (const a of [-5, 5]) {
      t.box(a, y + 1, o - 4, a, y + 1, o - 1, B.Vermilion);
      t.box(a, y + 1, o - 4, a, y + 2, o - 4, B.Vermilion);
      t.put(a, y + 3, o - 4, B.GoldTrim);
    }
  }
  // ---- four sky-guard statues, one in each corner of the floor that has no stair in it
  const guard = (u: number, v: number, du: number, dv: number) => {
    k.box(u - 1, y + 1, v - 1, u + 1, y + 1, v + 1, B.RoofRidge);
    k.box(u, y + 2, v, u, y + 3, v, B.Stone);
    k.box(u - Math.abs(dv), y + 3, v - Math.abs(du), u + Math.abs(dv), y + 5, v + Math.abs(du), B.Stone);
    k.put(u, y + 4, v, B.GoldTrim);
    k.put(u, y + 6, v, B.Plaster);
    k.put(u, y + 7, v, B.GoldTrim);
    // Halberd grounded at the right hand.
    const a = u + (dv !== 0 ? 1 : 0), c = v + (du !== 0 ? 1 : 0);
    k.box(a + du, y + 2, c + dv, a + du, y + 7, c + dv, B.WoodDark);
    k.put(a + du, y + 8, c + dv, B.IronBlock);
    k.put(a + du, y + 9, c + dv, B.IronBlock);
  };
  guard(h - 3, -6, -1, 0);
  guard(h - 3, 6, -1, 0);
  // ---- war drum and standards on the south-west, clear of the stairwell
  const s = frame(b, 2), e = frame(b, 1);
  for (const a of [-7, 7]) banner(e, a === -7 ? -11 : 11, y, -h + 1, B.Vermilion, B.GoldTrim);
  for (const a of [-12, 12]) if (!s.isBlock(a, y + 5, -h + 1)) banner(s, a, y, -h + 1, B.Vermilion, B.GoldTrim);
  for (const a of [-4, 4]) sconce(e, a, y, -h + 1, B.Lantern);
}

/** Lamp plinths, balustrade and two guardian beasts on the terrace outside. */
export function dressTerrace(b: BlueprintBuilder): void {
  const y = FLOOR_Y[0], k = frame(b);
  for (const r of EACH) {
    const t = frame(b, r), gap = r === 2 ? 9 : 0;
    for (let a = -MID; a <= MID; a++) {
      if (Math.abs(a) < gap) continue;
      const post = (a + MID) % 6 === 0;
      t.put(a, y + 1, -MID, post ? B.Stone : B.Cobble);
      if (post) t.put(a, y + 2, -MID, Math.abs(a) === MID ? B.Stone : B.RoofRidge);
    }
    t.put(MID, y + 3, -MID, B.Lantern);
    t.put(MID, y + 4, -MID, B.RoofRidge);
  }
  // ---- guardian beasts either side of the way in: seated on plinths, chests out, looking down the path
  for (const s of [-1, 1]) {
    const c = s * 9;
    const box = (u0: number, y0: number, v0: number, u1: number, y1: number, v1: number, paint: Paint) => k.box(c + u0, y + y0, v0, c + u1, y + y1, v1, paint);
    box(-2, 1, 20, 2, 1, 24, B.FortressStone);
    box(-1, 2, 20, 1, 3, 22, B.Stone); // haunches
    box(-1, 4, 21, 1, 5, 22, B.Stone); // back and chest
    for (const e of [-1, 1]) box(e, 2, 23, e, 4, 23, B.Stone); // forelegs
    for (const e of [-1, 1]) box(e, 2, 24, e, 2, 24, B.Cobble); // paws
    box(0, 3, 23, 0, 4, 23, B.Vermilion); // collar ribbon
    box(-2, 4, 22, 2, 7, 22, B.RoofSlate); // curled mane, framing the face
    box(-1, 8, 22, 1, 8, 22, B.RoofSlate);
    box(-1, 5, 23, 1, 7, 23, B.Stone); // face
    box(-1, 5, 24, 1, 5, 24, B.Cobble); // broad muzzle
    box(0, 6, 24, 0, 6, 24, B.RoofRidge); // nose
    for (const e of [-1, 1]) box(e, 7, 23, e, 7, 23, B.GoldTrim); // eyes
    for (const e of [-2, 2]) box(e, 8, 22, e, 8, 22, B.Stone); // ears
    box(0, 4, 20, 0, 6, 20, B.RoofSlate); // tail
  }
}
