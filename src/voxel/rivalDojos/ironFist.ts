/**
 * Redstone Iron-Fist Foundry Dojo: a mountain school that forges its own weapons. An octagonal
 * brick pit sunk three steps into the yard, fire bowls round it, a smoking forge on the west, a
 * striking yard on the east, and a timber hall on the ridge with an iron fist behind the master.
 */
import { BlockId as B } from '../blocks';
import { hash, mix, rect, type BlueprintBuilder, type Paint } from '../prefabs/builder';
import { at, brazier, cell, cushion, defineDojo, gateSteps, pad, picture, posts } from './kit';
import { AXIS as C, DOJO_D, DOJO_W, HALL, LAND, YARD } from './schema';

const HEIGHT = 28;
/** Middle of the pit, and the octagon distance of its floor; then two treads of one; then the yard. */
const PZ = 23, PIT = 7.5, PIT_RIM = 9.5;
const Y = YARD + 1, H = HALL + 1;

const oct = (dx: number, dz: number): number => Math.max(Math.abs(dx), Math.abs(dz), (Math.abs(dx) + Math.abs(dz)) / Math.SQRT2);

/** Red sandstone in lying beds, with a dark iron-stained course every few layers. */
const STRATA: Paint = (x, y, z) => {
  const dip = Math.round(Math.sin(x * 0.21 + 1) * 0.8 + Math.sin(z * 0.17) * 0.8);
  return (y + dip + 8) % 4 === 0 ? B.RedRockDark : hash(x, y, z, 62) < 0.04 ? B.RedRockDark : B.RedRock;
};
const BASALT: Paint = mix(B.CaveStone, B.RoofSlate, 0.25, 63);
const SCREE: Paint = (x, y, z) => {
  const h = hash(x, y, z, 64);
  return h < 0.06 ? B.RedRockDark : h < 0.14 ? B.RedRock : B.RedSand;
};

/** The school's sign: steel knuckles, dark folds between the fingers, the thumb laid across. */
const FIST = [
  'SDSDSDS',
  'SDSDSDS',
  'SDSDSDS',
  'DDDDDDS',
  'SSSSSDS',
  'DDDDDSS',
  '.SSSSS.',
];
const STEEL = { S: B.Stone, D: B.RoofRidge };

/** Floor of the pit: a brick field for the school's sign, a red line round it, basalt at the edge. */
function pitBlock(x: number, z: number): B {
  const dx = x - C, dz = z - PZ, o = oct(dx, dz);
  if (o > 6.5) return B.RoofRidge;
  if (o > 5.6) return B.Vermilion;
  return hash(x, 0, z, 65) < 0.15 ? B.RedRockDark : B.Brick;
}

function ground(b: BlueprintBuilder): void {
  for (let z = 0; z < DOJO_D; z++)
    for (let x = 0; x < DOJO_W; x++) {
      if (z > 35) { // the apron outside the wall lies level with the land
        b.set(x, 0, z, B.RedRock);
        b.set(x, LAND, z, SCREE);
        b.fill(x, LAND + 1, z, x, 14, z, B.Air);
        continue;
      }
      const o = oct(x - C, z - PZ);
      const h = o <= PIT ? 0 : o <= PIT_RIM ? 1 + Math.floor(o - PIT) : YARD;
      b.fill(x, 0, z, x, h, z, STRATA);
      if (h === 0) b.set(x, 0, z, pitBlock(x, z));
      else if (h < YARD) b.set(x, h, z, h === 1 ? B.Stone : B.CaveStone);
      else if (o <= PIT_RIM + 1) b.set(x, h, z, B.RoofRidge);
      else if (o <= PIT_RIM + 2.4) b.set(x, h, z, mix(B.Brick, B.RedRockDark, 0.2, 66));
      else b.set(x, h, z, SCREE);
      b.fill(x, h + 1, z, x, 14, z, B.Air);
    }
  picture(FIST, STEEL, (c, r, p) => b.set(C - 3 + c, 0, PZ - 3 + r, p));
  // Lamps let into the lowest step at the four slants, so the floor is never dark.
  for (const dx of [-6, 6]) for (const dz of [-6, 6]) b.set(C + dx, 1, PZ + dz, B.Lantern);
  // Paved lanes: gate to pit, pit to hall, pit to forge and to the striking yard.
  const lane: Paint = mix(B.Cobble, B.Stone, 0.35, 67);
  b.fill(C - 3, YARD, 33, C + 3, YARD, 35, lane);
  b.fill(4, YARD, 13, 40, YARD, 13, lane);
}

/** Outer wall: battered red rock, dark coping, a pier every seven voxels. */
function wall(b: BlueprintBuilder): void {
  const run = (x: number, z: number, t: number, out: readonly [number, number]): void => {
    const pier = t % 7 === 0;
    b.column(x, z, Y, pier ? 9 : 7, STRATA);
    b.set(x, pier ? 10 : 8, z, pier ? B.IronBlock : B.RoofSlate);
    if (pier) b.set(x, 6, z, B.IronBlock);
    // The batter: the foot of the wall spreads outwards, higher at the piers.
    const foot = pier ? 7 : 2 + Math.floor(hash(x + z, 0, 0, 68) * 3);
    b.column(x + out[0], z + out[1], 0, foot, STRATA);
  };
  for (let z = 0; z <= 35; z++) {
    run(1, z, z, [-1, 0]);
    run(DOJO_W - 2, z, z, [1, 0]);
  }
  for (let x = 2; x <= 14; x++) {
    run(x, 35, x + 6, [0, 1]);
    run(DOJO_W - 1 - x, 35, x + 6, [0, 1]);
  }
  for (let x = 2; x <= 4; x++) for (const mx of [x, DOJO_W - 1 - x]) {
    b.column(mx, 0, Y, 7, STRATA);
    b.set(mx, 8, 0, B.RoofSlate);
  }
  // Corner bastions.
  b.mirrorX((mx) => {
    b.fill(mx(0), 0, 33, mx(3), 9, 36, STRATA);
    b.fill(mx(0), 10, 33, mx(3), 10, 36, B.RoofSlate);
    b.fill(mx(0), 7, 33, mx(3), 7, 36, B.RedRockDark);
    for (const x of [0, 3]) for (const z of [33, 36]) b.column(mx(x), z, 10, 11, B.IronBlock);
  });
}

/** Two squat pylons, a beam as thick as a man between them, and the iron fist over the beam. */
function gate(b: BlueprintBuilder): void {
  gateSteps(b, 3, B.CaveStone, STRATA);
  b.mirrorX((mx) => {
    b.fill(mx(14), 0, 33, mx(18), 6, 36, STRATA);
    b.fill(mx(15), 7, 34, mx(18), 11, 36, STRATA);
    b.fill(mx(14), 6, 33, mx(18), 6, 36, B.RedRockDark);
    b.fill(mx(15), 10, 34, mx(18), 10, 36, B.IronBlock);
    // Timber jamb, and a red banner down the face of each pylon.
    b.fill(mx(19), Y, 34, mx(19), 9, 35, B.WoodDark);
    b.fill(mx(16), 4, 37, mx(17), 9, 37, (_x, y) => (y === 9 ? B.WoodDark : y === 4 ? B.GoldTrim : B.Vermilion));
    b.set(mx(18), 8, 33, B.IronBlock);
    b.set(mx(19), 8, 33, B.Lantern);
  });
  // Lintel: crossed heavy timbers with iron straps, ends run out past the pylons.
  b.fill(C - 9, 12, 34, C + 9, 12, 36, (x) => (Math.abs(x - C) % 4 === 2 ? B.IronBlock : B.WoodDark));
  b.fill(C - 3, 10, 34, C + 3, 11, 35, B.WoodDark);
  b.fill(C - 7, 13, 35, C + 7, 13, 35, B.WoodDark);
  for (const x of [C - 9, C + 9]) b.set(x, 13, 35, B.IronBlock);
  // The sign: a steel fist on a red board in a timber frame, under its own little roof.
  b.fill(C - 5, 14, 35, C + 5, 22, 35, (x, y) => (Math.abs(x - C) === 5 || y === 22 ? B.WoodDark : B.Vermilion));
  b.fill(C - 4, 14, 36, C + 4, 22, 36, B.Vermilion);
  picture(FIST, STEEL, (c, r, p) => b.set(C - 3 + c, 21 - r, 36, p));
  b.fill(C - 6, 23, 34, C + 6, 23, 37, B.RoofSlate);
  b.fill(C - 4, 24, 35, C + 4, 24, 36, B.RoofRidge);
  for (const x of [C - 6, C + 6]) b.fill(x, 24, 35, x, 24, 36, B.GoldTrim);
  for (const x of [C - 6, C + 6]) b.column(x, 35, 13, 16, B.WoodDark);
  // Fire bowls at the foot of the steps.
  for (const x of [C - 10, C + 10]) brazier(b, x, LAND + 1, DOJO_D - 2, 2, STRATA);
}

const WALLS = { corner: B.WoodDark, post: B.WoodDark, bay: 4, fill: B.PlasterWarm, base: STRATA, baseRows: 2, beam: B.WoodDark, windowRows: [4, 5, 6], window: B.PaperScreen, windowHalf: 0.5 };

function hall(b: BlueprintBuilder): void {
  // Plinth, floor and porch.
  b.fill(4, HALL, 0, 40, HALL, 12, mix(B.CaveStone, B.Stone, 0.2, 69));
  b.walls(rect(5, 1, 39, 10), H, 11, WALLS);
  b.slab(rect(6, 2, 38, 9), HALL, (x, _y, z) => (z % 4 === 1 ? B.WoodDark : x % 7 === 3 && z % 4 === 3 ? B.WoodDark : B.WoodPlank));
  b.fill(C - 1, HALL, 5, C + 1, HALL, 12, B.RedRockDark);

  // ---- roofs: broad, steep, hardly any sweep at the corners
  b.roof(rect(3, 0, 41, 13), 12, { rise: [0, 1, 1, 1, 1, 1], hole: rect(13, 3, 31, 10), horn: 1, lantern: null });
  b.walls(rect(13, 3, 31, 10), 12, 18, { ...WALLS, base: B.WoodDark, baseRows: 2, bay: 3, fill: B.Brick, windowRows: [4, 5, 6], windowHalf: undefined });
  b.meetRoof(rect(5, 1, 39, 10), 11);
  const top = b.roof(rect(10, 1, 34, 12), 19, { rise: [0, 1, 1, 1, 1], horn: 2, lantern: B.Lantern });
  b.fill(C - 2, top + 1, 6, C + 2, top + 2, 6, (x, y) => (y === top + 2 && Math.abs(x - C) === 2 ? B.GoldTrim : B.RoofRidge));
  b.mirrorX((mx) => { // wing ridges
    b.fill(mx(8), 17, 6, mx(12), 18, 7, B.RoofRidge);
    b.fill(mx(8), 19, 6, mx(8), 19, 7, B.GoldTrim);
    // Braces carrying the front eave.
    for (const x of [5, 12, 17]) b.set(mx(x), 11, 11, B.WoodDark);
  });

  // ---- porch: squared posts on rock feet, iron collars, lamps between them
  posts(b, [4, 11, 18, 26, 33, 40].map((x) => [x, 12] as const), H, 11, (_x, y) => (y === 10 ? B.IronBlock : B.WoodDark), B.RedRockDark);
  b.fill(4, 11, 12, 40, 11, 12, B.WoodDark);
  for (const x of [8, 15, 29, 36]) b.set(x, 10, 12, B.Lantern);

  // ---- great doorway (5 x 5), side doors into the armoury and the bunk room
  b.fill(C - 3, H, 10, C + 3, 10, 10, (x, y) => (Math.abs(x - C) === 3 || y === 10 ? (y % 3 === 1 ? B.IronBlock : B.WoodDark) : B.Air));
  for (const x of [9, 35]) b.doorway(x, H, 10, 'S', { lantern: null, plaque: false });

  // ---- partitions
  for (const x of [13, 31]) {
    b.fill(x, H, 2, x, 11, 9, (_x, y, z) => (z >= 5 && z <= 7 && y < H + 4 ? B.Air : z === 4 || z === 8 || y === H + 4 || y === 11 ? B.WoodDark : y < H + 3 ? at(STRATA, x, y, z) : B.PlasterWarm));
    b.fill(x, 12, 2, x, 13, 2, B.WoodDark);
  }

  // ---- great hall: posts under the clerestory, tie beams, the fist behind the dais
  posts(b, [[17, 3], [27, 3]], H, 11, B.WoodDark, B.RedRockDark);
  for (const x of [17, C, 27]) b.fill(x, 12, 3, x, 13, 10, (_x, y, z) => (y === 12 ? (z === 4 || z === 9 ? B.IronBlock : B.WoodDark) : z === 4 || z === 9 ? B.WoodDark : B.Air));
  b.fill(14, 16, 6, 30, 16, 7, B.WoodPlank);
  for (const x of [17, C, 27]) b.fill(x, 14, 6, x, 15, 7, B.WoodDark);
  b.fill(C - 4, H, 2, C + 4, 13, 2, (x, y) => (Math.abs(x - C) === 4 || y === 13 ? B.WoodDark : B.Vermilion));
  picture(FIST, STEEL, (c, r, p) => b.set(C - 3 + c, 12 - r, 2, p));
  b.slab(rect(C - 4, 3, C + 4, 5), H, (x, _y, z) => (z === 5 || Math.abs(x - C) === 4 ? B.RedRockDark : B.WoodPlank));
  for (const x of [15, 29]) {
    b.set(x, H, 3, B.RedRockDark);
    b.set(x, H + 1, 3, B.IronBlock);
    b.set(x, H + 2, 3, B.OvenGlow);
  }
  for (const x of [17, 27]) b.hang(x, 11, 10, 7);
  for (const x of [19, 25]) b.hang(x, 15, 13, 6);

  // ---- bunk room hearth and its chimney; a lamp in either side room
  const stack = (x0: number, z0: number, y0: number, y1: number): void => {
    b.fill(x0, y0, z0, x0 + 2, y1, z0 + 2, (_x, y) => (y % 5 === 3 ? B.RedRockDark : B.Brick));
    b.fill(x0, y1 + 1, z0, x0 + 2, y1 + 1, z0 + 2, (x, _y, z) => (x === x0 + 1 && z === z0 + 1 ? B.Air : B.IronBlock));
    b.set(x0 + 1, y1, z0 + 1, B.RoofRidge);
  };
  stack(33, 1, H, 21);
  b.fill(34, H, 3, 34, H + 1, 3, B.Air);
  b.set(34, H, 2, B.OvenGlow);
  b.set(34, H + 1, 2, B.Air);
  for (const x of [9, 36]) {
    b.fill(x, 11, 2, x, 11, 9, B.WoodDark);
    b.set(x, 10, 6, B.Lantern);
  }
}

/** Open forge shed against the west wall: furnace, tall chimney, room to work. */
function forge(b: BlueprintBuilder): void {
  b.slab(rect(2, 15, 10, 29), YARD, mix(B.Brick, B.Cobble, 0.3, 70));
  b.roof(rect(0, 14, 11, 30), 11, { rise: [0, 1, 1, 0, 1], horn: 1 });
  posts(b, [[10, 15], [10, 20], [10, 24], [10, 29], [2, 15], [2, 29], [6, 15], [6, 29]], Y, 11, B.WoodDark, B.RedRockDark);
  b.ring(rect(2, 15, 10, 29), 11, B.WoodDark);
  for (const z of [20, 24]) b.fill(2, 11, z, 10, 11, z, B.WoodDark);
  // Furnace: brick body, iron lip, coals set back in its mouth.
  b.fill(2, Y, 19, 4, 8, 25, (x, y, z) => (x === 4 && (z === 19 || z === 25) ? B.RedRockDark : y === 8 ? B.IronBlock : B.Brick));
  b.fill(4, Y + 1, 21, 4, Y + 2, 23, B.Air);
  b.fill(3, Y + 1, 21, 3, Y + 1, 23, B.OvenGlow);
  b.fill(3, Y + 2, 21, 3, Y + 2, 23, B.RoofRidge);
  b.fill(4, Y + 3, 20, 4, Y + 3, 24, B.IronBlock);
  b.fill(2, 9, 21, 4, 21, 23, (x, y, z) => (y % 5 === 3 ? B.RedRockDark : hash(x, y, z, 71) < 0.12 ? B.Cobble : B.Brick));
  b.fill(2, 22, 21, 4, 22, 23, (x, _y, z) => (x === 3 && z === 22 ? B.Air : B.IronBlock));
  // Iron stock and a heap of coal.
  b.fill(2, Y, 26, 3, Y, 28, B.IronBlock);
  b.fill(2, Y + 1, 27, 3, Y + 1, 27, B.IronBlock);
  b.fill(2, Y, 16, 3, Y, 18, B.RoofRidge);
  b.set(2, Y + 1, 17, B.RoofRidge);
  b.set(8, 10, 20, B.Lantern);
  b.set(8, 10, 24, B.Lantern);
}

const DUMMY_Z = [17, 22, 27] as const;
const DRILL: readonly (readonly [number, number])[] = [[34, 16], [34, 19], [34, 25], [34, 28]];

/** Striking yard on the east: three dummies on brick, drill squares facing them, a ledge to sit on. */
function strikingYard(b: BlueprintBuilder): void {
  for (const z of DUMMY_Z) b.slab(rect(38, z - 1, 42, z + 1), YARD, (x, _y, pz) => (pz === z && x === 38 ? B.Vermilion : B.Brick));
  for (const [x, z] of DRILL) b.set(x, YARD, z, B.RoofRidge);
  // Plum-blossom stakes for footwork in the south-west corner.
  for (const [x, z, h] of [[4, 31, 2], [5, 33, 3], [3, 32, 1], [6, 31, 1], [6, 34, 2]] as const) b.column(x, z, Y, Y + h - 1, B.TrainingPost);

  // The ledge: red rock two steps up, a wind-bent pine at the back of it.
  b.fill(36, Y, 30, 42, Y, 34, STRATA);
  b.fill(37, Y + 1, 30, 42, Y + 1, 34, (x, y, z) => (z === 30 || x === 37 ? at(STRATA, x, y, z) : hash(x, y, z, 72) < 0.3 ? B.RedRock : B.RedSand));
  b.fill(41, Y + 2, 34, 42, Y + 3, 34, STRATA);
  b.column(42, 33, Y + 2, 9, B.PineTrunk);
  b.fill(41, 9, 33, 42, 9, 33, B.PineTrunk);
  b.column(41, 33, 9, 12, B.PineTrunk);
  b.fill(39, 12, 33, 41, 12, 33, B.PineTrunk);
  cushion(b, 41, 13, 33, 2.3, 2, B.PineLeaves);
  cushion(b, 38, 11, 32, 1.9, 2, B.PineLeaves);
  cushion(b, 42, 10, 31, 1.5, 1, B.PineLeaves);
}

export const ironFistFoundryDojo = defineDojo({
  id: 'iron_fist_foundry_dojo',
  name: 'Redstone Iron-Fist Foundry Dojo',
  palette: 'redstone_slate',
  height: HEIGHT,
  sparring: { min: cell(C - 4, 1, PZ - 4), max: cell(C + 4, HEIGHT - 1, PZ + 4) },
  hall: { min: cell(14, H, 6), max: cell(30, 11, 9) },
  anchors: {
    gateEntry: cell(C, LAND + 1, DOJO_D - 1),
    masterSpot: cell(C, H + 1, 4),
    discipleSpots: [cell(34, Y, 16), cell(34, Y, 19), cell(34, Y, 25), cell(34, Y, 28)],
    dummySpots: [cell(38, Y, 17), cell(38, Y, 22), cell(38, Y, 27)],
    workbenchSpot: cell(7, Y, 27),
    steleSpot: cell(9, Y, 32),
    meditationSpot: cell(39, Y + 2, 32),
    sparringCenter: cell(C, 1, PZ),
  },
  propPlacements: [
    ...DUMMY_Z.map((z) => ({ propId: 'training_dummy', x: 40, y: Y, z: z - 0.5, rot: 1 as const })),
    // Forge.
    { propId: 'blacksmith_anvil', x: 6, y: Y, z: 20.5, rot: 1 },
    { propId: 'storage_barrel', x: 9, y: Y, z: 16, rot: 0 },
    { propId: 'wooden_crate', x: 8, y: Y, z: 16, rot: 0 },
    // Porch and great hall.
    { propId: 'weapon_rack', x: 13, y: H, z: 11, rot: 0 },
    { propId: 'weapon_rack', x: 28, y: H, z: 11, rot: 0 },
    { propId: 'tea_table_set', x: 28, y: H, z: 7, rot: 0 },
    { propId: 'scroll_bookshelf', x: 14, y: H, z: 9, rot: 2 },
    // Armoury.
    { propId: 'weapon_rack', x: 6, y: H, z: 3, rot: 3 },
    { propId: 'weapon_rack', x: 8, y: H, z: 2, rot: 0 },
    { propId: 'treasury_chest', x: 6, y: H, z: 7.5, rot: 3 },
    // Bunk room.
    { propId: 'carved_bed', x: 37, y: H, z: 2, rot: 0 },
    { propId: 'carved_bed', x: 37, y: H, z: 5, rot: 0 },
    { propId: 'wooden_wardrobe', x: 37, y: H, z: 7, rot: 1 },
    // Ledge.
    { propId: 'meditation_mat', x: 38, y: Y + 2, z: 31.5, rot: 0 },
    { propId: 'stone_garden_lantern', x: 11, y: Y, z: 18, rot: 0 },
  ],
  build(b) {
    ground(b);
    wall(b);
    gate(b);
    hall(b);
    forge(b);
    strikingYard(b);
    for (const [dx, dz] of [[-9, -8], [9, -8], [-9, 8], [9, 8]]) brazier(b, C + dx, Y, PZ + dz, 2, STRATA);
    pad(b, cell(7, Y, 27), B.RoofRidge, B.PlazaTile, B.IronBlock);
    pad(b, cell(9, Y, 32), B.RoofRidge, B.PlazaTile, B.IronBlock);
  },
});
