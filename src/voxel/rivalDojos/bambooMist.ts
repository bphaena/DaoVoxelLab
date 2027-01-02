/**
 * Bamboo-Mist Sword Pavilion: a quiet sect on raised water. A square stage of pale stone and jade
 * stands in a lotus pond, four arched bridges reach it, a fall comes down a mossy crag beside the
 * meditation pier, and a three-roofed timber hall is open all the way up to its lantern.
 */
import { BlockId as B } from '../blocks';
import { hash, mix, rect, type BlueprintBuilder, type Paint } from '../prefabs/builder';
import { cane, cell, cushion, defineDojo, gateSteps, grow1, pad, picture, posts } from './kit';
import { AXIS as C, DOJO_D, DOJO_W, HALL, LAND, YARD } from './schema';

const HEIGHT = 35;
/** Middle of the stage and half its width. */
const SZ = 23, HALF = 7;
const Y = YARD + 1, H = HALL + 1;
/** Top layer of the water: one below the paths. */
const WATER = YARD - 1;

const EDGE: Paint = mix(B.Stone, B.CobbleMossy, 0.3, 91);
const PATH: Paint = mix(B.PlazaTile, B.Stone, 0.12, 92);
const CRAG: Paint = (x, y, z) => {
  const h = hash(x, y, z, 93);
  return h < 0.28 ? B.CobbleMossy : h < 0.45 ? B.Cobble : B.Stone;
};

/** Is this column open water? The banks wander a little; the south terrace and the hall's front are straight. */
function wet(x: number, z: number): boolean {
  if (z < 8 || z > 32) return false;
  const wave = Math.round(Math.sin(z * 0.55) * 0.9 + Math.sin(z * 0.23 + 1) * 0.7);
  const west = z < 20 ? 1 : 8 + wave, east = 36 + Math.round(Math.sin(z * 0.5 + 2) * 0.9);
  if (z < 14) return x >= 1 && x <= 8;
  return x >= west && x <= east;
}

/** Jade lotus in the middle of the stage, a jade line round it, dark corners. */
function stageBlock(x: number, z: number): B {
  const dx = x - C, dz = z - SZ, m = Math.max(Math.abs(dx), Math.abs(dz)), r = Math.hypot(dx, dz);
  if (m === HALF) return Math.abs(dx) === Math.abs(dz) ? B.GoldTrim : B.Stone;
  if (m === HALF - 1) return B.WardedWall;
  if (r < 1.2) return B.GoldTrim;
  // Eight petals: long ones on the axes, short ones between.
  const a = Math.atan2(dz, dx), petal = Math.abs(Math.cos(2 * a)) * 1.7 + 3.1;
  if (r < petal - 0.9) return r < 2.3 ? B.BlossomLeaves : B.WardedWall;
  if (r < petal) return B.CobbleMossy;
  return B.PlazaTile;
}

function ground(b: BlueprintBuilder): void {
  for (let z = 0; z < DOJO_D; z++)
    for (let x = 0; x < DOJO_W; x++) {
      if (z > 35) {
        b.set(x, 0, z, B.Dirt);
        b.set(x, LAND, z, B.Grass);
        b.fill(x, LAND + 1, z, x, 14, z, B.Air);
        continue;
      }
      b.fill(x, YARD, z, x, 14, z, B.Air);
      if (wet(x, z)) {
        b.set(x, 0, z, mix(B.Sand, B.CobbleMossy, 0.4, 95));
        b.fill(x, 1, z, x, WATER, z, B.Water);
        continue;
      }
      const rim = wet(x + 1, z) || wet(x - 1, z) || wet(x, z + 1) || wet(x, z - 1);
      b.fill(x, 0, z, x, WATER, z, EDGE);
      b.set(x, YARD, z, rim ? EDGE : z >= 33 ? PATH : B.Grass);
    }
  // Land out to the garden wall is carried on dressed stone.
  b.ring(rect(0, 0, DOJO_W - 1, 35), YARD, B.Stone);
}

/** White garden wall on a stone foot, dark tiled coping, paper lattices. */
function wall(b: BlueprintBuilder): void {
  const run = (x: number, z: number, t: number): void => {
    const post = t % 6 === 0;
    b.set(x, Y, z, B.Stone);
    b.column(x, z, Y + 1, Y + 3, post ? B.WoodDark : B.Plaster);
    if (t % 6 === 3) b.set(x, Y + 2, z, B.PaperScreen);
    b.set(x, Y + 4, z, B.RoofSlate);
    if (post) b.set(x, Y + 5, z, B.RoofRidge);
  };
  for (let z = 0; z <= 35; z++) {
    if (z > 7) run(0, z, z - 5);
    run(DOJO_W - 1, z, z - 5);
  }
  for (let x = 1; x < 14; x++) {
    run(x, 35, x - 1);
    run(DOJO_W - 1 - x, 35, x - 1);
  }
  for (let x = 34; x < DOJO_W - 1; x++) run(x, 0, x);
}

/** Moon gate: a round opening in a white wall, under a low sweeping roof. */
function gate(b: BlueprintBuilder): void {
  gateSteps(b, 3, B.PlazaTile, EDGE);
  const cy = 8;
  b.fill(14, Y, 34, 30, 14, 35, (x, y, z) => {
    const r = Math.hypot(x - C, y - cy);
    if (r < 4.6) return B.Air;
    if (r < 5.5) return z === 35 || y > Y ? B.WoodDark : B.Stone;
    if (x === 14 || x === 30) return B.WoodDark;
    return y === Y ? B.Stone : y === 14 ? B.WoodDark : B.Plaster;
  });
  // Bamboo painted on the plaster either side.
  b.mirrorX((mx) => {
    for (const z of [34, 35]) {
      b.column(mx(16), z, Y + 1, 12, B.Bamboo);
      b.set(mx(15), 8, z, B.BambooLeaves);
      b.set(mx(15), 11, z, B.BambooLeaves);
    }
    b.column(mx(16), 36, LAND + 1, Y, EDGE);
    b.set(mx(16), Y + 1, 36, B.SpiritLantern);
    b.set(mx(16), Y + 2, 36, B.RoofRidge);
  });
  b.set(C, 14, 36, B.GoldTrim);
  b.roof(rect(12, 32, 32, 37), 15, { rise: [1, 1], horn: 1 });
}

/** The stage on its own footing, and a lamp on a pier off each corner. */
function stage(b: BlueprintBuilder): void {
  const r = rect(C - HALF, SZ - HALF, C + HALF, SZ + HALF);
  b.fill(r.x0, 0, r.z0, r.x1, HALL - 1, r.z1, EDGE);
  b.ring(r, HALL - 1, B.WardedWall);
  b.slab(r, HALL, (x, _y, z) => stageBlock(x, z));
  for (const x of [r.x0 - 1, r.x1 + 1]) for (const z of [r.z0 - 1, r.z1 + 1]) {
    b.column(x, z, 0, HALL, EDGE);
    b.set(x, HALL + 1, z, B.Stone);
    b.column(x, z, HALL + 2, HALL + 3, B.WoodDark);
    b.set(x, HALL + 4, z, B.SpiritLantern);
    b.set(x, HALL + 5, z, B.RoofRidge);
  }
}

/** One step of a bridge: two courses of stone at height `h`, rails on both edges. */
function span(b: BlueprintBuilder, alongX: boolean, t: number, h: number, mid: number, half: number): void {
  for (let s = -half; s <= half; s++) {
    const x = alongX ? t : mid + s, z = alongX ? mid + s : t, rail = Math.abs(s) === half;
    b.set(x, h - 1, z, B.Stone);
    b.set(x, h, z, rail ? B.Stone : B.PlazaTile);
    if (rail && (t + mid) % 2 === 0) b.set(x, h + 1, z, B.Stone); // a baluster on every other stone
  }
}

function bridges(b: BlueprintBuilder): void {
  // North and south: short humps five wide. East and west: long arches.
  for (const [t, h] of [[12, 4], [13, 5], [14, 5], [15, 5], [31, 5], [32, 5], [33, 4]] as const) span(b, false, t, h, C, 3);
  const ARCH = [4, 5, 6, 6, 6, 5, 5];
  ARCH.forEach((h, i) => {
    span(b, true, 8 + i, h, SZ, 2);
    span(b, true, DOJO_W - 9 - i, h, SZ, 2);
  });
  b.fill(6, YARD, SZ - 2, 7, YARD, SZ + 2, PATH);
  b.fill(37, YARD, SZ - 2, 38, YARD, SZ + 2, PATH);
}

/** Lily pads lying in the surface, a few in flower, three lamps set adrift. */
function lotus(b: BlueprintBuilder): void {
  for (let z = 14; z <= 32; z++) for (let x = 8; x <= 36; x++) {
    if (b.get(x, WATER, z) !== B.Water || b.grid.isBlock(x, YARD, z) || b.grid.isBlock(x, HALL, z)) continue;
    const h = hash(x, 0, z, 96), colony = hash(x >> 2, 1, z >> 2, 97);
    if (h > (colony < 0.5 ? 0.42 : 0.1)) continue;
    b.set(x, WATER, z, B.BambooLeaves);
    if (h < 0.07) b.set(x, YARD, z, B.BlossomLeaves);
  }
  for (const [x, z] of [[11, 18], [33, 29], [12, 29], [32, 17]]) {
    b.set(x, WATER, z, B.BambooLeaves);
    b.set(x, YARD, z, B.SpiritLantern);
  }
}

/** Mossy crag in the north-west corner; water wells up on its shoulder and drops into the pond. */
function fall(b: BlueprintBuilder): void {
  for (let z = 0; z <= 8; z++) for (let x = 0; x <= 8; x++) {
    const ridge = 15 - Math.abs(x - 4) * 0.9 - z * 0.95;
    const top = Math.round(ridge + hash(x >> 1, 0, z >> 1, 98) * 3 - 1.5) - (x === 8 ? 3 : 0) - (z === 8 ? 5 : 0);
    if (top <= YARD && z === 8) continue;
    b.fill(x, 0, z, x, Math.max(Y, top), z, CRAG);
    if (top > Y && hash(x, 2, z, 99) < 0.45) b.set(x, top, z, B.CobbleMossy);
  }
  // The channel: a spring pool, a lip, two leaps.
  b.fill(3, Y, 4, 5, 20, 9, B.Air);
  b.fill(3, 0, 4, 5, 10, 6, CRAG);
  b.fill(3, 11, 4, 5, 11, 6, B.Water);
  b.fill(3, 7, 7, 5, 11, 7, B.Water);
  b.fill(3, 0, 7, 5, 6, 7, CRAG);
  b.fill(3, 1, 8, 5, 7, 8, B.Water);
  b.fill(3, 0, 8, 5, 0, 9, B.CobbleMossy);
  for (const x of [2, 6]) {
    b.fill(x, 0, 7, x, 9, 7, CRAG);
    b.fill(x, 0, 8, x, 5, 8, CRAG);
    b.fill(x, 11, 4, x, 12, 6, CRAG);
    b.fill(x, 3, 4, x, 10, 6, CRAG);
  }
  b.fill(2, 11, 3, 6, 13, 3, CRAG);
  for (const [x, z] of [[2, 10], [7, 9], [7, 11]]) b.column(x, z, 0, YARD, CRAG);
  b.fill(1, 9, 1, 2, 13, 2, CRAG);
  cushion(b, 7, 9, 3, 1.8, 2, B.PineLeaves);
}

/** Planks on posts from the west garden out to the foot of the fall. */
function pier(b: BlueprintBuilder): void {
  const deck: Paint = (x, _y, z) => (z % 3 === 0 ? B.WoodDark : B.WoodPlank);
  b.fill(3, YARD, 16, 5, YARD, 20, deck);
  b.fill(2, YARD, 11, 6, YARD, 15, (x, _y, z) => (x === 2 || x === 6 || z === 11 || z === 15 ? B.WoodDark : B.WoodPlank));
  for (const [x, z] of [[2, 11], [6, 11], [2, 15], [6, 15], [3, 18], [5, 18]]) b.column(x, z, 0, WATER, B.WoodDark);
  for (const [x, z] of [[2, 15], [6, 15]]) b.column(x, z, Y, Y + 1, B.WoodDark);
  b.set(6, Y + 2, 15, B.SpiritLantern);
  b.set(2, Y + 2, 15, B.RoofRidge);
}

const SCREENS = { corner: B.WoodDark, post: B.WoodDark, bay: 3, fill: B.PaperScreen, base: B.WoodPlank, baseRows: 2, beam: B.WoodDark };

/** Three roofs, one room: open from the boards to the lantern storey. */
function hall(b: BlueprintBuilder): void {
  b.fill(10, HALL, 0, 34, HALL, 12, (x, _y, z) => (z === 12 || x === 10 || x === 34 ? B.Stone : B.WoodPlank));
  b.fill(10, YARD, 13, 34, YARD, 13, PATH);
  b.walls(rect(11, 1, 33, 10), H, 11, { ...SCREENS, bay: 4, fill: B.Plaster, baseRows: 1, windowRows: [3, 4, 5], window: B.PaperScreen, windowHalf: 0 });
  b.slab(rect(12, 2, 32, 9), HALL, (x, _y, z) => (x % 4 === 2 ? B.WoodDark : hash(x >> 2, 0, z, 100) < 0.3 ? B.TrainingPost : B.WoodPlank));

  // ---- the roofs, each with a longer sweep than the last
  b.roof(rect(9, 0, 35, 13), 12, { rise: [0, 1, 0, 1, 1], hole: rect(14, 3, 30, 10), horn: 3, lantern: B.Lantern });
  b.walls(rect(14, 3, 30, 10), 12, 17, { ...SCREENS, bay: 4 });
  b.meetRoof(rect(11, 1, 33, 10), 11);
  b.roof(rect(12, 1, 32, 12), 18, { rise: [0, 1, 0, 1, 1], hole: rect(18, 4, 26, 9), horn: 3 });
  b.walls(rect(18, 4, 26, 9), 18, 23, { ...SCREENS, bay: 4 });
  b.meetRoof(rect(14, 3, 30, 10), 17);
  const top = b.roof(rect(16, 2, 28, 11), 24, { rise: [0, 1, 1, 1], horn: 3, ridge: false });
  b.meetRoof(rect(18, 4, 26, 9), 23);
  b.fill(C - 3, top + 1, 6, C + 3, top + 1, 7, B.RoofRidge);
  b.finial(C, top + 2, 6);
  for (const x of [C - 3, C + 3]) b.fill(x, top + 2, 6, x, top + 2, 7, B.GoldTrim);

  // ---- front thrown open: three bays between slender posts
  b.fill(15, H, 10, 29, 10, 10, (x) => (x === 18 || x === 26 || x === 15 || x === 29 ? B.WoodDark : B.Air));
  b.fill(15, 9, 10, 29, 10, 10, (x, y) => (x === 18 || x === 26 || x === 15 || x === 29 || y === 10 ? B.WoodDark : Math.abs(x - C) <= 2 ? B.Air : B.PaperScreen));
  posts(b, [10, 14, 18, 26, 30, 34].map((x) => [x, 12] as const), H, 11, B.Bamboo, B.Stone);
  b.fill(10, 11, 12, 34, 11, 12, B.WoodDark);
  b.set(C, 11, 12, B.GoldTrim);
  for (const x of [16, 28]) b.set(x, 10, 12, B.Lantern);

  // ---- inside: four tall posts, tie beams at each storey, the dais and its bamboo screen
  posts(b, [[14, 3], [18, 3], [26, 3], [30, 3]], H, 17, B.WoodDark, B.Stone);
  b.fill(14, 12, 3, 30, 12, 3, B.WoodDark);
  for (const x of [18, 26]) b.fill(x, 18, 3, x, 18, 10, B.WoodDark);
  for (const z of [4, 9]) b.fill(14, 18, z, 30, 18, z, B.WoodDark);
  b.slab(rect(C - 3, 2, C + 3, 5), H, (x, _y, z) => (z === 5 || Math.abs(x - C) === 3 ? B.WoodDark : B.Thatch));
  b.fill(C - 3, H + 1, 2, C + 3, 11, 2, (x, y) => {
    if (Math.abs(x - C) === 3 || y === 11) return B.WoodDark;
    return B.Plaster;
  });
  // Ink-and-green bamboo on the plaster: one tall cane, one short.
  picture(['.LBL.', '..BL.', '.LB..', 'L.BLL', '.LB.B'], { B: B.Bamboo, L: B.BambooLeaves }, (c, r, p) => b.set(C - 2 + c, 10 - r, 2, p));
  for (const x of [C - 4, C + 4]) {
    b.set(x, H, 2, B.Stone);
    b.set(x, H + 1, 2, B.SpiritLantern);
  }
  // Straw mats let into the boards where the disciples sit.
  for (const [x, z] of MATS) b.fill(x - 1, HALL, z, x + 1, HALL, z, B.Thatch);
  for (const x of [18, 26]) b.hang(x, 17, 11, 7);
}

const MATS: readonly (readonly [number, number])[] = [[18, 7], [26, 7], [18, 9], [26, 9]];
const DUMMY_Z = [16, 20, 28] as const;

/** Open four-post kiosk in the north-east corner, left clear for the workbench. */
function kiosk(b: BlueprintBuilder): void {
  b.slab(rect(36, 3, 42, 9), YARD, (x, _y, z) => (x === 36 || x === 42 || z === 3 || z === 9 ? B.Stone : B.WoodPlank));
  posts(b, [[37, 4], [41, 4], [37, 8], [41, 8]], Y, 10, B.WoodDark, B.Stone);
  b.ring(rect(37, 4, 41, 8), 10, B.WoodDark);
  const top = b.roof(rect(35, 2, 43, 10), 11, { rise: [0, 1, 1, 1], horn: 2, ridge: false });
  b.set(39, top + 1, 6, B.RoofRidge);
  b.set(39, top + 2, 6, B.GoldTrim);
  b.hang(39, top - 1, 10, 6);
}

/** Groves, blossom, paths and stones. Leaves only ever fill air well over head height. */
function gardens(b: BlueprintBuilder): void {
  const path = (x0: number, z0: number, x1: number, z1: number): void => b.fill(x0, YARD, z0, x1, YARD, z1, PATH);
  path(3, 21, 5, 34);
  path(38, 10, 39, 34);
  path(35, 13, 39, 13);
  path(37, 12, 41, 12);
  for (const z of DUMMY_Z) b.slab(rect(39, z - 1, 42, z + 1), YARD, B.Stone);
  const canes: readonly (readonly [number, number, number])[] = [
    // behind the west garden
    [1, 22, 12], [1, 25, 14], [2, 27, 11], [1, 29, 13], [1, 32, 12], [2, 34, 10], [7, 32, 12],
    // along the east wall
    [43, 13, 12], [43, 15, 11], [43, 18, 13], [42, 22, 11], [43, 24, 14], [43, 26, 12], [43, 30, 13], [42, 32, 11], [43, 34, 12], [36, 33, 11],
    // round the kiosk and behind the hall
    [36, 1, 15], [39, 1, 16], [42, 1, 15], [43, 4, 15], [43, 8, 14],
    // outside the wall, either side of the steps
    [2, 37, 11], [5, 37, 13], [10, 37, 10], [34, 37, 11], [39, 37, 13], [42, 37, 10],
  ];
  for (const [x, z, tall] of canes) cane(b, x, z > 35 ? LAND + 1 : Y, z, tall);
  // A blossom tree over the stele garden.
  b.column(8, 33, Y, 9, B.PineTrunk);
  b.fill(7, 9, 33, 9, 9, 33, B.PineTrunk);
  cushion(b, 8, 10, 32, 2.8, 3, B.BlossomLeaves);
  // Stones and low green at the water's edge.
  for (const [x, z] of [[7, 30], [37, 16], [37, 27], [37, 31], [1, 20]]) grow1(b, x, Y, z, CRAG);
  for (const [x, z] of [[13, 36], [31, 36], [9, 36], [35, 36], [3, 36], [41, 36]]) grow1(b, x, LAND + 1, z, CRAG);
}

export const bambooMistSwordDojo = defineDojo({
  id: 'bamboo_mist_sword_dojo',
  name: 'Bamboo-Mist Sword Pavilion',
  palette: 'emerald_jade',
  height: HEIGHT,
  sparring: { min: cell(C - HALF, H, SZ - HALF), max: cell(C + HALF, HEIGHT - 1, SZ + HALF) },
  hall: { min: cell(15, H, 6), max: cell(29, 10, 9) },
  anchors: {
    gateEntry: cell(C, LAND + 1, DOJO_D - 1),
    masterSpot: cell(C, H + 1, 4),
    discipleSpots: [cell(18, H, 7), cell(26, H, 7), cell(18, H, 9), cell(26, H, 9)],
    dummySpots: [cell(39, Y, 16), cell(39, Y, 20), cell(39, Y, 28)],
    workbenchSpot: cell(39, Y, 6),
    steleSpot: cell(4, Y, 31),
    meditationSpot: cell(4, Y, 13),
    sparringCenter: cell(C, H, SZ),
  },
  propPlacements: [
    ...DUMMY_Z.map((z) => ({ propId: 'training_dummy', x: 41, y: Y, z: z - 0.5, rot: 1 as const })),
    // Hall: blades on the west, books and tea on the east.
    { propId: 'weapon_rack', x: 12, y: H, z: 3, rot: 3 },
    { propId: 'weapon_rack', x: 13, y: H, z: 2, rot: 0 },
    { propId: 'weapon_rack', x: 11.5, y: H, z: 11, rot: 0 },
    { propId: 'scroll_bookshelf', x: 32, y: H, z: 2, rot: 1 },
    { propId: 'scroll_bookshelf', x: 32, y: H, z: 5, rot: 1 },
    { propId: 'scroll_bookshelf', x: 28, y: H, z: 2, rot: 0 },
    { propId: 'tea_table_set', x: 28, y: H, z: 6, rot: 1 },
    { propId: 'bonsai_stand', x: 31, y: H, z: 11, rot: 0 },
    // Pier and gardens.
    { propId: 'meditation_mat', x: 3, y: Y, z: 12.5, rot: 0 },
    { propId: 'stone_garden_lantern', x: 6, y: Y, z: 27, rot: 0 },
    { propId: 'stone_garden_lantern', x: 12, y: Y, z: 33, rot: 0 },
    { propId: 'stone_garden_lantern', x: 31, y: Y, z: 33, rot: 0 },
    { propId: 'stone_garden_lantern', x: 40, y: Y, z: 24, rot: 0 },
  ],
  build(b) {
    ground(b);
    stage(b);
    fall(b);
    hall(b);
    bridges(b);
    lotus(b);
    wall(b);
    gate(b);
    pier(b);
    kiosk(b);
    gardens(b);
    pad(b, cell(39, Y, 6), B.WoodDark, B.PlazaTile, B.WardedWall);
    pad(b, cell(4, Y, 31), B.Stone, B.PlazaTile, B.WardedWall);
  },
});
