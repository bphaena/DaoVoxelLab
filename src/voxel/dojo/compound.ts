/**
 * Cloud-Crane Mountain Dojo: a 45 x 39 hillside school in four tiers.
 *
 *        x 0          19 20                 40 41 44
 *   z 0  +--------------+---------------------+----+
 *        | Technique    p    training yard    |    |     feet: hall 9, yard 7
 *        | Hall 17 x 23 o      21 x 19        |pav.|
 *        | (east front) r    Yin-Yang ring    |    |
 *  z 22  |  south door  c---- balustrade -----+----+
 *        +----- || -----+   |  broad steps |  trees     feet 7 down to 1
 *        | Meditation   |pool|   11 wide   |
 *        | Terrace      |    |             |            feet 9
 *  z 38  +--------------+----+--- gate ----+-------+    feet 1, socket S30
 *
 * The way in: gate, steps, yard, hall, and through the hall's south door to the waterfall ledge.
 * Everything under a floor is solid ground, and everything above one is cleared to the sky, so the
 * plot can be cut into a slope: the land behind it (north and west) may rise, the south looks out.
 */
import { BlockId as B } from '../blocks';
import { BlueprintBuilder, DRESSED, RUBBLE, hash, measureCost, mix, rect, type Paint } from '../prefabs/builder';
import { CarveAir, Unchanged, socket } from '../prefabs/schema';
import { cherry, faceTerraces, ground, picture, pine, taiji, type NoGrow } from './kit';
import { DOJO_FOOTPRINT, type DojoArea, type DojoAnchors, type DojoBlueprint, type DojoDoorPlacement, type DojoPropPlacement } from './schema';

export const DOJO_DIMS = { x: 45, y: 32, z: 39 } as const;

/** Feet heights of the tiers. */
export const TIER = { gate: 1, yard: 7, hall: 9, terrace: 9 } as const;
/** The Yin-Yang ring: 21 x 19, flush with the yard, open to the sky. */
export const RING = { x0: 20, z0: 3, x1: 40, z1: 21, cx: 30, cz: 12 } as const;
/** Outer walls of the Technique Hall, 17 deep and 23 wide. */
export const HALL = { x0: 1, z0: 1, x1: 17, z1: 23, cx: 9, cz: 12 } as const;
/** The raised nave under the crown roof, inside its colonnade. */
export const NAVE = { x0: 6, z0: 6, x1: 12, z1: 18 } as const;

/** Floor layer of the steps, row by row from the yard's edge (z 23) down to the gate plaza. */
const STEPS: Readonly<Record<number, number>> = { 23: 6, 24: 5, 25: 4, 26: 4, 27: 4, 28: 3, 29: 2, 30: 2, 31: 2, 32: 2, 33: 1 };
/** Ground beside the steps: three planted terraces. */
const bedTop = (z: number): number => (z <= 26 ? 5 : z <= 31 ? 3 : z <= 33 ? 1 : 0);

const PAVING: Paint = mix(B.PlazaTile, B.Stone, 0.14, 4);
const ROCK: Paint = (x, y, z) => {
  const h = hash(x, y, z, 41);
  return h < 0.16 ? B.CobbleMossy : h < 0.4 ? B.Cobble : B.Stone;
};

/** Foliage keeps out of the ring's airspace, off the steps to above head height, and clear of doors and porches. */
const noGrow: NoGrow = (x, y, z) =>
  (x >= RING.x0 && x <= RING.x1 && z <= RING.z1 + 1 && z >= 1) ||
  (x >= 25 && x <= 35 && z >= 22 && y < 13) ||
  (x <= 20 && z <= 25) ||
  (x >= 7 && x <= 17 && z >= 24 && z <= 33 && y < 15);

// ============================================================================ tiers

function terrain(b: BlueprintBuilder): void {
  const wild = (x: number, z: number): B => (hash(x, 0, z, 51) < 0.1 ? B.CobbleMossy : B.Grass);
  // Hall podium, porch, and the broad step down to the yard.
  for (let x = 0; x <= 19; x++) for (let z = 0; z <= 24; z++) ground(b, x, z, x === 19 && z >= 5 && z <= 19 ? 7 : 8, B.Stone);
  // Training yard.
  for (let x = 20; x <= 44; x++) for (let z = 0; z <= 22; z++) ground(b, x, z, 6, B.PlazaTile);
  // Meditation terrace.
  for (let x = 0; x <= 18; x++) for (let z = 25; z <= 38; z++) ground(b, x, z, 8, wild(x, z));
  // Steps and planted beds.
  for (let x = 19; x <= 44; x++) for (let z = 23; z <= 38; z++) {
    if (x === 19 && z <= 24) continue;
    const onSteps = x >= 24 && x <= 36;
    ground(b, x, z, onSteps ? (STEPS[z] ?? 0) : bedTop(z), onSteps ? B.PlazaTile : wild(x, z));
  }
}

function yard(b: BlueprintBuilder): void {
  const y = TIER.yard - 1;
  b.fill(20, y, 0, 44, y, 22, PAVING);
  // ---- the ring: dark kerb, pale field, a great taiji
  b.ring(rect(RING.x0, RING.z0, RING.x1, RING.z1), y, B.RoofSlate);
  b.ring(rect(RING.x0 + 1, RING.z0 + 1, RING.x1 - 1, RING.z1 - 1), y, B.Stone);
  b.slab(rect(RING.x0 + 2, RING.z0 + 2, RING.x1 - 2, RING.z1 - 2), y, B.PlazaTile);
  // Slate brackets in the corners, outside the great taiji; gilt studs on the kerb.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (let k = 0; k < 3; k++) {
    b.set(RING.cx + sx * 8, y, RING.cz + sz * (7 - k), B.RoofSlate);
    b.set(RING.cx + sx * (8 - k), y, RING.cz + sz * 7, B.RoofSlate);
  }
  for (const [x, z] of [[21, 4], [39, 4], [21, 20], [39, 20]]) b.set(x, y, z, B.GoldTrim);
  for (let x = RING.x0; x <= RING.x1; x++) for (let z = RING.z0; z <= RING.z1; z++) {
    const t = taiji(x, z, RING.cx, RING.cz, 8, B.Plaster, B.RoofRidge, B.Vermilion);
    if (t !== null) b.set(x, y, z, t);
  }

  // ---- north wall: plaster panels between lacquer posts under a slate cap
  for (let x = 20; x <= 44; x++) {
    const post = (x - 20) % 6 === 0;
    b.set(x, 7, 0, post ? B.Vermilion : B.Stone);
    for (let h = 8; h <= 9; h++) b.set(x, h, 0, post ? B.Vermilion : h === 9 && (x - 20) % 6 === 3 ? B.PaperScreen : B.Plaster);
    b.set(x, 10, 0, B.RoofSlate);
    if (post) b.set(x, 11, 0, B.RoofRidge);
  }
  // ---- balustrade over the steps, lanterns at the head of them
  for (let x = 20; x <= 44; x++) {
    if (x >= 25 && x <= 35) continue;
    b.set(x, 7, 22, x % 2 === 0 ? B.Stone : B.Cobble);
  }
  for (const x of [24, 36]) lampPost(b, x, 7, 22);

  // ---- two spectator pavilions on the east side
  for (const [z0, z1] of [[2, 9], [15, 22]]) {
    b.fill(41, 7, z0, 44, 7, z1, mix(B.WoodPlank, B.WoodDark, 0.12, 9));
    for (const z of [z0, z1]) for (const x of [41, 44]) {
      b.column(x, z, 7, 13, B.Vermilion);
      b.set(x, 8, z, B.GoldTrim);
    }
    // Back wall with a paper lattice, bench along it, side rails, hung lantern.
    b.fill(44, 8, z0 + 1, 44, 8, z1 - 1, B.WoodDark);
    for (let z = z0 + 1; z < z1; z++) for (let h = 9; h <= 12; h++) b.set(44, h, z, h === 12 || (z - z0) % 2 === 0 ? B.WoodDark : B.PaperScreen);
    b.fill(43, 8, z0 + 1, 43, 8, z1 - 1, B.WoodPlank);
    for (const x of [41, 44]) b.fill(x, 13, z0, x, 13, z1, B.WoodDark);
    for (const z of [z0, z1]) b.fill(41, 13, z, 44, 13, z, B.WoodDark);
    const mid = (z0 + z1) >> 1;
    b.fill(41, 13, mid, 44, 13, mid, B.WoodDark);
    b.set(42, 12, mid, B.Lantern);
    b.roof(rect(41, z0 - 1, 44, Math.min(z1 + 1, 23)), 14, { rise: [1], horn: 1, tip: B.RoofRidge });
  }
  // ---- the school's banner between them
  b.set(44, 7, 12, B.Stone);
  b.column(44, 12, 8, 17, B.WoodDark);
  b.set(44, 18, 12, B.GoldTrim);
  b.fill(44, 16, 11, 44, 16, 13, B.WoodDark);
  for (let h = 10; h <= 15; h++) for (let z = 11; z <= 13; z++) b.set(43, h, z, z === 12 && h % 3 === 0 ? B.GoldTrim : B.Vermilion);
  b.fill(43, 16, 11, 43, 16, 13, B.WoodDark);
}

/** A standing lamp three high on its own foot. */
function lampPost(b: BlueprintBuilder, x: number, y: number, z: number, light: B = B.Lantern): void {
  b.set(x, y, z, B.Stone);
  b.set(x, y + 1, z, B.WoodDark);
  b.set(x, y + 2, z, light);
  b.set(x, y + 3, z, B.RoofRidge);
}

// ============================================================================ gate and steps

function steps(b: BlueprintBuilder): void {
  // Pale treads with a stone nosing; landings paved like the yard, a dark runner up the middle.
  for (let z = 23; z <= 38; z++) {
    const top = STEPS[z] ?? 0, riser = z < 38 && (STEPS[z + 1] ?? 0) < top;
    for (let x = 25; x <= 35; x++) b.set(x, top, z, riser ? B.Stone : x === 25 || x === 35 ? B.Cobble : x >= 29 && x <= 31 ? B.RoofSlate : PAVING);
  }
  // Stone cheeks either side, a lamp at each landing.
  for (const x of [24, 36]) {
    for (let z = 23; z <= 33; z++) {
      const top = STEPS[z];
      b.fill(x, 0, z, x, top, z, RUBBLE);
      b.set(x, top + 1, z, B.Stone);
    }
    for (const z of [26, 31]) lampPost(b, x, STEPS[z] + 2, z);
  }
}

function gate(b: BlueprintBuilder): void {
  b.slab(rect(21, 34, 39, 38), 0, DRESSED);
  b.slab(rect(25, 34, 35, 38), 0, PAVING);
  b.fill(29, 0, 34, 31, 0, 38, B.RoofSlate);
  const z = 35;
  for (const s of [-1, 1]) {
    const X = (dx: number): number => 30 + s * dx;
    const span = (d0: number, d1: number, y0: number, y1: number, za: number, zb: number, p: Paint): void => b.fill(X(d0), y0, za, X(d1), y1, zb, p);
    // Great posts, two thick, held by drum stones.
    span(6, 7, 1, 11, z, z, B.Vermilion);
    span(6, 7, 1, 2, z - 1, z + 1, DRESSED);
    span(6, 7, 3, 3, z - 1, z - 1, B.Stone);
    span(6, 7, 3, 3, z + 1, z + 1, B.Stone);
    span(6, 7, 3, 3, z, z, B.GoldTrim);
    // Outer posts and the low bay between.
    span(10, 10, 1, 7, z, z, B.Vermilion);
    span(10, 10, 1, 1, z - 1, z + 1, B.Stone);
    span(8, 11, 6, 6, z, z, B.WoodDark);
    span(8, 9, 7, 7, z, z, B.PlasterWarm);
    // Lanterns on brackets, inside the great posts.
    span(5, 5, 8, 8, z, z, B.WoodDark);
    span(5, 5, 7, 7, z, z, B.Lantern);
  }
  // Two lintels with the name board between them; the upper one runs out past the posts and turns up.
  b.fill(23, 9, z, 37, 9, z, B.Vermilion);
  for (let x = 25; x <= 35; x++) b.set(x, 10, z, x % 2 === 0 ? B.WoodDark : B.PlasterWarm);
  b.fill(21, 11, z, 39, 11, z, B.Vermilion);
  for (const x of [20, 40]) b.fill(x, 11, z, x, 12, z, B.Vermilion);
  for (const x of [20, 40]) b.set(x, 13, z, B.GoldTrim);
  for (const zz of [z - 1, z + 1]) {
    b.fill(28, 9, zz, 32, 11, zz, B.WoodDark);
    b.fill(29, 10, zz, 31, 10, zz, B.GoldTrim);
    b.fill(21, 12, zz, 39, 12, zz, B.WoodDark);
  }
  b.fill(21, 12, z, 39, 12, z, B.WoodDark);
  // Side roofs low, the great roof over everything.
  for (const [x0, x1] of [[19, 22], [38, 41]]) b.roof(rect(x0, z - 1, x1, z + 1), 8, { rise: [1], horn: 0, ridge: false });
  b.roof(rect(21, z - 2, 39, z + 2), 13, { rise: [0, 1], horn: 2, lantern: null });
  for (const x of [23, 37]) b.set(x, 12, z + 2, B.WoodDark);
  for (const x of [23, 37]) b.set(x, 11, z + 2, B.Lantern);
}

// ============================================================================ the hall

/** The school's crane, wings up, red crown: nine wide, five high, all of it under the aisle beam. */
const CRANE = [
  'w...r...w',
  'ww..w..ww',
  '.wwwwwww.',
  '...www...',
  '....g....',
];

function hall(b: BlueprintBuilder): void {
  const F = TIER.hall, shell = rect(HALL.x0, HALL.z0, HALL.x1, HALL.z1), crown = rect(5, 5, 13, 19);
  b.slab(rect(0, 0, 19, 24), F - 1, DRESSED);
  for (let z = 5; z <= 19; z++) b.set(19, F - 1, z, CarveAir);
  b.fill(19, F - 2, 5, 19, F - 2, 19, B.Stone);

  // ---- walls and the great lower roof
  b.walls(shell, F, F + 6, {
    corner: B.Vermilion, post: B.Vermilion, bay: 4, fill: B.Plaster, base: B.Stone, baseRows: 1, beam: B.WoodDark, windowRows: [3, 4, 5], windowHalf: 1,
  });
  b.roof(rect(0, 0, 19, 24), 16, { rise: [0, 1, 0, 1], hole: crown, maxSteps: 4, horn: 3, lantern: null });
  b.meetRoof(shell, F + 6);
  // ---- crown: a ring of paper windows carried on eight columns, and the high roof
  b.walls(crown, 16, 21, { corner: B.Vermilion, post: B.Vermilion, bay: 4, fill: B.PaperScreen, base: B.PlasterWarm, baseRows: 3, beam: B.WoodDark });
  b.roof(rect(3, 3, 15, 21), 22, { rise: [0, 1, 1, 1, 1, 1], horn: 3, lantern: B.Lantern });
  b.meetRoof(crown, 21);
  b.ring(crown, 15, B.WoodDark);
  // On the west side the middle pair stands wider apart, clear of the dais and the crane behind it.
  for (const [x, z] of [[5, 5], [5, 8], [5, 16], [5, 19], [13, 5], [13, 9], [13, 15], [13, 19]]) {
    b.column(x, z, F, 14, B.Vermilion);
    b.set(x, F, z, B.Stone);
    b.set(x, 13, z, B.GoldTrim);
  }
  for (const z of [5, 19]) for (const x of [2, 3, 4, 14, 15, 16]) b.set(x, 15, z, x === 3 || x === 15 ? B.Lantern : B.WoodDark);
  for (const z of [9, 15]) for (const x of [14, 15, 16]) b.set(x, 15, z, B.WoodDark);
  for (const x of [5, 13]) for (const z of [2, 3, 4, 20, 21, 22]) b.set(x, 15, z, B.WoodDark);
  // High trusses under the crown, a lamp on a cord from each.
  for (const z of [9, 15]) {
    b.fill(6, 20, z, 12, 20, z, B.WoodDark);
    for (const x of [7, 11]) b.hang(x, 19, 18, z);
  }

  // ---- floor: pale boards, dark border, a lacquer way from the door to the dais
  b.slab(rect(2, 2, 16, 22), F - 1, B.WoodDark);
  b.slab(rect(3, 3, 15, 21), F - 1, mix(B.WoodPlank, B.TrainingPost, 0.22, 8));
  b.fill(6, F - 1, 11, 16, F - 1, 13, B.Vermilion);
  for (const z of [10, 14]) for (let x = 6; x <= 16; x += 1) b.set(x, F - 1, z, x % 3 === 0 ? B.GoldTrim : B.WoodDark);
  // Stone hearth under the workbench, so Qi fire never meets a board.
  b.slab(rect(6, 4, 12, 8), F - 1, B.Stone);
  b.ring(rect(6, 4, 12, 8), F - 1, B.RoofSlate);

  // ---- the dais: one step up, the crane behind it
  b.fill(3, F, 9, 5, F, 15, B.WoodDark);
  b.fill(3, F, 8, 4, F, 16, B.WoodDark);
  b.fill(3, F, 10, 4, F, 14, B.Vermilion);
  b.fill(2, F, 7, 2, 15, 17, B.WoodDark);
  b.fill(2, F + 1, 8, 2, F + 6, 16, B.RoofSlate);
  picture(b, CRANE, { g: B.GoldTrim, r: B.Vermilion, w: B.Plaster }, (c, r) => [2, F + 5 - r, 16 - c]);
  for (const z of [7, 17]) b.set(2, 14, z, B.GoldTrim);
  // Partitions that make an alcove either side of it.
  for (const z of [7, 17]) for (let x = 3; x <= 4; x++) for (let h = F; h <= 14; h++) b.set(x, h, z, h === F || h === 14 ? B.WoodDark : B.PaperScreen);

  // ---- three front doors, one name board
  const cut = (z0: number, z1: number, tall: number): void => {
    b.fill(17, F, z0 - 1, 17, F + 5, z1 + 1, B.WoodDark);
    b.fill(17, F + tall, z0, 17, F + 5, z1, B.WoodDark);
    b.fill(17, F, z0, 17, F + tall - 1, z1, CarveAir);
  };
  cut(5, 8, 5);
  cut(16, 19, 5);
  cut(11, 13, 4);
  b.fill(17, F + 4, 11, 17, F + 4, 13, B.GoldTrim);
  // ---- south door to the terrace
  b.doorway(HALL.cx, F, HALL.z1, 'S', { jamb: B.WoodDark, lantern: null });

  // ---- porch: posts under the eave, lanterns between them
  for (const z of [1, 4, 10, 14, 20, 23]) {
    const foot = z >= 5 && z <= 19 ? F - 1 : F;
    b.column(19, z, foot, 15, B.Vermilion);
    b.set(19, foot, z, B.Stone);
    b.set(19, 14, z, B.GoldTrim);
  }
  b.fill(19, 15, 1, 19, 15, 23, B.WoodDark);
  for (const z of [7, 17]) b.set(19, 14, z, B.Lantern);
  // A screen closes the porch's south end: the terrace is reached through the hall.
  b.fill(18, F, 24, 18, F + 2, 24, B.WoodDark);
  b.set(18, F + 1, 24, B.PaperScreen);
  b.fill(19, F, 24, 19, F, 24, B.Stone);
}

// ============================================================================ the terrace

/** Row the upper falls run down the middle of. */
const FALLS = 29;
/** Rows of the channel that drains the pool over the terrace wall. */
const CHANNEL = [32, 33] as const;

const inPool = (x: number, z: number): boolean => x >= 4 && Math.hypot((x - 5.6) / 4.2, (z - 29.5) / 3.6) <= 1;

/** Top of the cliff at (x, z), 0 where there is none: highest at the falls, stepping down all round. */
function cliffTop(x: number, z: number): number {
  const reach = Math.max(0, Math.abs(z - FALLS) - 2), out = x + reach * 0.5 + 1.6 * (hash(x >> 1, 0, z >> 1, 61) - 0.5);
  return out > 5.4 ? 0 : Math.round(21 - out * 1.9 - reach * 0.5);
}

function terrace(b: BlueprintBuilder): void {
  const F = TIER.terrace, water = (x: number, z: number): void => {
    b.set(x, F - 2, z, ROCK);
    b.set(x, F - 1, z, B.Water);
  };
  // ---- the cliff in the west
  for (let x = 0; x <= 6; x++) for (let z = 26; z <= 38; z++) {
    const top = cliffTop(x, z);
    if (top <= F || inPool(x, z)) continue;
    b.fill(x, F - 1, z, x, top, z, ROCK);
    if (hash(x, top, z, 62) < 0.55) b.set(x, top, z, B.Grass);
  }
  // ---- the falls: a lip of water between two shoulders of rock, down the face into the pool
  b.fill(0, F - 1, FALLS - 2, 3, 20, FALLS + 2, ROCK);
  b.fill(0, 18, FALLS - 1, 3, 20, FALLS + 1, CarveAir);
  b.fill(0, 18, FALLS - 1, 3, 18, FALLS + 1, B.Water);
  for (const z of [FALLS - 2, FALLS + 2]) b.fill(4, F - 1, z, 4, 17, z, ROCK);
  // ---- pool, kerbed in cobble
  for (let x = 4; x <= 11; x++) for (let z = 25; z <= 34; z++) {
    if (b.grid.isBlock(x, F, z)) continue;
    if (inPool(x, z)) water(x, z);
    else if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => inPool(x + dx, z + dz))) b.set(x, F - 1, z, B.Cobble);
  }
  // Two leaps: down the face to a ledge, then one block further out into the pool. Pale rock behind
  // the water reads as white streaks through it, and one boulder on the ledge parts the fall.
  b.fill(4, F, FALLS - 1, 4, 18, FALLS + 1, B.Water);
  b.fill(5, F, FALLS - 1, 5, 13, FALLS + 1, B.Water);
  for (const z of [FALLS - 2, FALLS + 2]) b.fill(5, F - 1, z, 5, 12, z, ROCK);
  for (let z = FALLS - 1; z <= FALLS + 1; z++) for (let y = F; y <= 17; y++) if (hash(3, y >> 2, z, 63) < 0.45) b.set(3, y, z, B.PlazaTile);
  b.set(5, 14, FALLS + 1, B.CobbleMossy);
  b.set(5, 13, FALLS + 1, B.Stone);

  // ---- the spirit crystal on its rock in the pool
  for (const [x, z, tall] of [[7, 29, 4], [8, 29, 2], [7, 30, 2], [7, 28, 1], [6, 29, 1]]) {
    b.set(x, F - 1, z, B.CaveStone);
    b.column(x, z, F, F + tall - 1, B.SpiritCrystal);
  }
  for (const [x, z] of [[8, 30], [8, 28], [6, 30]]) b.set(x, F - 1, z, B.CaveStone);

  // ---- the ledge: a path from the hall door to a paved round
  b.fill(8, F - 1, 25, 17, F - 1, 25, PAVING);
  b.fill(10, F - 1, 26, 17, F - 1, 27, PAVING);
  for (let x = 10; x <= 17; x++) for (let z = 25; z <= 31; z++) {
    const d = Math.hypot(x - 13, z - FALLS);
    if (d <= 4.2) b.set(x, F - 1, z, d > 3.2 ? B.Stone : d < 1.2 ? B.RoofSlate : B.PlazaTile);
  }
  // ---- the outfall: a channel across the ledge, a plank bridge over it, a garden beyond
  for (let x = 7; x <= 18; x++) for (const z of CHANNEL) water(x, z);
  for (let x = 12; x <= 14; x++) for (const z of CHANNEL) b.set(x, F - 1, z, B.WoodPlank);
  b.fill(12, F - 1, 34, 14, F - 1, 36, PAVING);

  // ---- balustrade on the drop, open where the water goes over
  for (let z = 25; z <= 38; z++) if (z !== CHANNEL[0] && z !== CHANNEL[1]) b.set(18, F, z, z % 2 === 0 ? B.Stone : B.Cobble);
  for (let x = 3; x <= 17; x++) if (!b.grid.isBlock(x, F, 38)) b.set(x, F, 38, x % 2 === 0 ? B.Stone : B.Cobble);
  for (const z of [31, 34]) lampPost(b, 18, F, z, B.SpiritLantern);

  // ---- the lower falls, and the pool beside the steps that catches them
  for (let x = 19; x <= 23; x++) for (let z = 30; z <= 33; z++) {
    b.fill(x, 0, z, x, 4, z, CarveAir);
    b.set(x, 0, z, ROCK);
    b.set(x, 1, z, x === 23 ? ROCK : B.Water);
  }
  for (const z of CHANNEL) b.fill(19, 2, z, 19, F - 1, z, B.Water);
}

// ============================================================================ planting

function planting(b: BlueprintBuilder): void {
  // Cherries frame the steps, pines stand behind them and on the cliff.
  cherry(b, 22, 6, 24, 6, 0, 0, noGrow, 3.2);
  cherry(b, 39, 4, 29, 6, 0, 1, noGrow, 3.6);
  pine(b, 42, 6, 25, 10, noGrow);
  pine(b, 42, 4, 31, 8, noGrow, 3);
  cherry(b, 16, 9, 37, 5, -1, 0, noGrow, 3);
}

// ============================================================================ anchors and furniture

const ANCHORS: DojoAnchors = {
  gateEntry: { x: 30, y: TIER.gate, z: 37, facing: 'N' },
  masterSpot: { x: 4, y: TIER.hall + 1, z: 12, facing: 'E' },
  discipleSpots: [
    { x: 2, y: TIER.hall, z: 3, facing: 'E' }, { x: 2, y: TIER.hall, z: 5, facing: 'E' },
    { x: 2, y: TIER.hall, z: 19, facing: 'E' }, { x: 2, y: TIER.hall, z: 21, facing: 'E' },
  ],
  dummySpots: [
    { x: 23, y: TIER.yard, z: 4, facing: 'N' }, { x: 30, y: TIER.yard, z: 4, facing: 'N' }, { x: 37, y: TIER.yard, z: 4, facing: 'N' },
  ],
  workbenchSpot: { x: 9, y: TIER.hall, z: 8, facing: 'N' },
  steleSpot: { x: 15, y: TIER.terrace, z: 27, facing: 'N' },
  meditationSpot: { x: 13, y: TIER.terrace, z: 29, facing: 'W' },
  sparringCenter: { x: RING.cx, y: TIER.yard, z: RING.cz, facing: 'S' },
};

const DOORS: readonly DojoDoorPlacement[] = [
  { id: 'hall_front_centre', style: 'lacquer_pavilion_door', size: '3x4', x: 17, y: TIER.hall, z: 11, rot: 3 },
  { id: 'hall_front_north', style: 'lacquer_pavilion_door', size: '4x5', x: 17, y: TIER.hall, z: 5, rot: 3 },
  { id: 'hall_front_south', style: 'lacquer_pavilion_door', size: '4x5', x: 17, y: TIER.hall, z: 16, rot: 3 },
  { id: 'hall_terrace', style: 'lacquer_pavilion_door', size: '3x4', x: 8, y: TIER.hall, z: 23, rot: 0 },
];

function furniture(): DojoPropPlacement[] {
  const out: DojoPropPlacement[] = [];
  const put = (propId: string, x: number, y: number, z: number, rot: 0 | 1 | 2 | 3 = 0, tag = ''): void => { out.push({ propId, x, y, z, rot, tag }); };
  const H = TIER.hall, Y = TIER.yard, T = TIER.terrace;
  // ---- hall: the workbench before its scroll wall
  put('technique_workbench', 7, H, 5, 0, 'technique_workbench');
  for (const x of [5.5, 8.5, 11.5]) put('scroll_bookshelf', x, H, 2, 0, 'scroll_wall');
  // (The west one stands just past the corner mat and just short of the terrace door.)
  for (const x of [4.875, 11.5]) put('scroll_bookshelf', x, H, 22, 2, 'scroll_wall');
  // Incense in front of the sitter: each mat is centred on its disciple's row.
  for (const z of [3, 5, 19, 21]) put('meditation_mat', 2, H, z - 0.5, 0, 'disciple_mat');
  put('bonsai_stand', 3, H + 1, 8, 3, 'dais');
  put('bonsai_stand', 3, H + 1, 15, 3, 'dais');
  put('tea_table_set', 9, H, 18, 0, 'tea');
  // ---- yard: dummies and racks along the north wall, lamps in the corners, racks by the banner
  [22.5, 29.5, 36.5].forEach((x, i) => put('training_dummy', x, Y, 1, 0, `dojo_dummy_${i}`));
  for (const x of [25, 32]) put('weapon_rack', x, Y, 1, 0, 'weapon_rack');
  for (const x of [20, 39]) put('stone_garden_lantern', x, Y, 1, 0, 'lamp');
  put('weapon_rack', 42, Y, 10.5, 1, 'weapon_rack');
  // ---- terrace: the stele on the ledge, a mat on the round
  put('technique_stele', 13.5, T, 25, 0, 'technique_stele');
  put('meditation_mat', 11.375, T, 28.5, 2, 'meditation_mat');
  return out;
}

// ============================================================================ assembly

const AREAS: readonly DojoArea[] = [
  { id: 'gate', name: 'Mountain Entry Arch', min: { x: 25, y: TIER.gate, z: 34 }, max: { x: 35, y: TIER.gate + 5, z: 38 } },
  { id: 'courtyard', name: 'Sparring Courtyard', min: { x: RING.x0, y: TIER.yard, z: RING.z0 }, max: { x: RING.x1, y: TIER.yard + 9, z: RING.z1 } },
  { id: 'hall', name: 'Cloud-Crane Technique Hall', min: { x: NAVE.x0, y: TIER.hall, z: NAVE.z0 }, max: { x: NAVE.x1, y: TIER.hall + 8, z: NAVE.z1 } },
  { id: 'terrace', name: 'Waterfall Meditation Terrace', min: { x: 11, y: TIER.terrace, z: 26 }, max: { x: 16, y: TIER.terrace + 5, z: 32 } },
];

export function buildDojo(): DojoBlueprint {
  const b = new BlueprintBuilder(DOJO_DIMS.x, DOJO_DIMS.y, DOJO_DIMS.z);
  terrain(b);
  yard(b);
  steps(b);
  gate(b);
  hall(b);
  terrace(b);
  faceTerraces(b);
  planting(b);
  for (const [name, a] of Object.entries(ANCHORS)) {
    const list = (Array.isArray(a) ? a : [a]) as { x: number; y: number; z: number }[];
    list.forEach((c, i) => b.spot(list.length > 1 ? `${name} ${i + 1}` : name, c.x, c.y, c.z));
  }
  b.fixture('sparring ring', { x: RING.x0, y: TIER.yard, z: RING.z0 }, { x: RING.x1, y: TIER.yard + 9, z: RING.z1 });
  b.fixture('spirit crystal', { x: 6, y: TIER.terrace, z: 28 }, { x: 8, y: TIER.terrace + 3, z: 30 });
  // The plot is cleared to the sky: a slope it is cut into must not hang over the yard.
  for (let i = 0; i < b.grid.cells.length; i++) if (b.grid.cells[i] === Unchanged) b.grid.cells[i] = CarveAir;
  return {
    id: 'cloud_crane_mountain_dojo',
    name: 'Cloud-Crane Mountain Dojo',
    footprint: DOJO_FOOTPRINT,
    dims: { ...DOJO_DIMS },
    placement: 'surface',
    category: 'sect',
    sockets: [socket('S', 30, 'arch')],
    materialCost: measureCost(b.grid),
    spots: b.spots,
    fixtures: b.fixtures,
    swappableWith: [],
    grid: b.grid,
    anchors: ANCHORS,
    areas: AREAS,
    doorPlacements: DOORS,
    propPlacements: furniture(),
  };
}
