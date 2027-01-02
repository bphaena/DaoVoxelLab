/** Pass 2 of the manor: what is built into the rooms. Hearth, dais, carpets, painted screen, lamps. */
import { BlockId as B } from '../blocks';
import { rect, type BlueprintBuilder } from '../prefabs/builder';
import { HALL, MID, SUITE } from './plan';
import { KILN } from './shell';

/** The painted screen behind the seat of honour: a red sun over misted jade peaks. */
const SCREEN = [
  '.......rr..',
  '......rrrr.',
  '..j...rrrr.',
  '.jjj...rr..',
  'jjgjj...j..',
  'jgggjj.jjj.',
  'gggggjjjggj',
];
const INKS: Readonly<Record<string, B>> = { '.': B.PlasterWarm, r: B.Vermilion, j: B.WardedWall, g: B.RoofSlate };

function grandHall(b: BlueprintBuilder): void {
  // ---- painted screen, framed in dark timber and gilt
  b.fill(18, HALL + 1, 4, 30, HALL + 8, 4, B.WoodDark);
  SCREEN.forEach((row, i) => [...row].forEach((ch, dx) => b.set(19 + dx, HALL + 7 - i, 4, INKS[ch])));
  for (const x of [18, 30]) for (const y of [HALL + 1, HALL + 8]) b.set(x, y, 4, B.GoldTrim);

  // ---- dais and the carpet that leads to it
  b.slab(rect(20, 5, 28, 8), HALL + 1, B.WoodPlank);
  b.fill(20, HALL + 1, 8, 28, HALL + 1, 8, B.WoodDark);
  b.fill(23, HALL + 1, 5, 25, HALL + 1, 8, B.Vermilion);
  for (const x of [22, 26]) b.fill(x, HALL, 9, x, HALL, 17, B.GoldTrim);
  b.fill(23, HALL, 9, 25, HALL, 17, B.Vermilion);

  // ---- lamps: four over the nave, one over the tables on either side
  for (const x of [21, 27]) for (const z of [8, 13]) b.hang(x, 12, 11, z);
  for (const x of [15, 33]) b.hang(x, 13, 11, 10);
  b.hang(10, 13, 11, 8);
  b.hang(38, 13, 12, 15);
  for (const x of [15, 33]) b.hang(x, 12, 10, 19);
}

function masterSuite(b: BlueprintBuilder): void {
  // ---- rugs let into the floor (each over a lowered ceiling, so they never show in the hall)
  b.ring(rect(19, 8, 25, 12), SUITE, B.GoldTrim);
  b.slab(rect(20, 9, 24, 11), SUITE, B.Vermilion);
  b.slab(rect(9, 7, 11, 11), SUITE, B.Vermilion);
  // ---- lamps
  for (const x of [18, 27]) b.hang(x, 20, 19, 8);
  b.hang(33, 20, 19, 8);
  b.hang(12, 20, 19, 8);
  for (const x of [18, 30]) b.hang(x, 20, 19, 16);
}

function wings(b: BlueprintBuilder): void {
  // ---- kitchen: a flagged floor and a brick hearth oven, its chimney rising through the roof
  b.slab(rect(3, 24, 10, 30), 3, (x, _y, z) => ((x + z) % 2 ? B.Stone : B.PlazaTile));
  b.fill(3, 4, 24, 5, 6, 25, KILN);
  b.fill(3, 7, 24, 5, 7, 24, KILN);
  b.fill(3, 7, 25, 5, 7, 25, B.Stone);
  b.set(4, 5, 25, B.OvenGlow);
  b.set(4, 6, 25, B.Stone);
  b.column(4, 24, 8, 15, KILN);
  b.set(4, 16, 24, B.Stone);
  // ---- stewards: a woven mat between the bunks and the table
  b.slab(rect(40, 26, 43, 28), 3, B.Thatch);
  // ---- armory: stone underfoot where iron is handled
  b.slab(rect(38, 32, 45, 38), 3, (x, _y, z) => ((x + z) % 2 ? B.Stone : B.PlazaTile));
  // ---- one lamp to a room, one to each half of the verandas
  for (const [x, z] of [[7, 28], [7, 35], [41, 27], [41, 35]]) b.hang(x, 9, 8, z);
  for (const x of [13, 35]) for (const z of [24, 32]) b.hang(x, 9, 8, z);
  for (const x of [20, 28]) b.hang(x, 10, 9, 45);
  b.hang(MID, 10, 9, 41);
}

export function buildInterior(b: BlueprintBuilder): void {
  grandHall(b);
  masterSuite(b);
  wings(b);
}
