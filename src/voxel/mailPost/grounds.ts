/** Pass 3 of the Post House: sign, flight ledges, weathervane, hitching rail, trough, lantern posts, planting. */
import { BlockId as B } from '../blocks';
import type { BlueprintBuilder } from '../prefabs/builder';
import { APRON, HALL, MID, POST_W, setFree } from './plan';

const E = POST_W - 1;

/** The service's badge, seven by four: a cream letter, its flap drawn in dark timber, a red seal. */
const LETTER = [
  'dpppppd',
  'pdpppdp',
  'ppdrdpp',
  'ppprppp',
];
const INKS: Readonly<Record<string, B>> = { p: B.Plaster, d: B.WoodDark, r: B.Vermilion };

function loftFront(b: BlueprintBuilder): void {
  LETTER.forEach((row, i) => [...row].forEach((ch, dx) => b.set(MID - 3 + dx, 13 - i, 12, INKS[ch])));
  // Landing ledges under the hatches, on every side.
  for (const x0 of [5, 15]) b.fill(x0, 10, 12, x0 + 2, 10, 12, B.WoodPlank);
  for (const x of [3, E - 3]) b.fill(x, 10, 6, x, 10, 8, B.WoodPlank);
  b.fill(MID - 1, 10, 2, MID + 1, 10, 2, B.WoodPlank);
}

/** An iron arrow pointing east, a gilt dove riding on it. */
function weathervane(b: BlueprintBuilder): void {
  b.column(MID, 7, 21, 23, B.IronBlock);
  b.fill(MID - 3, 24, 7, MID + 3, 24, 7, B.IronBlock);
  for (const x of [MID - 3, MID + 2]) for (const y of [23, 25]) b.set(x, y, 7, B.IronBlock);
  for (const [dx, y] of [[-1, 25], [0, 25], [0, 26]]) b.set(MID + dx, y, 7, B.GoldTrim);
}

function forecourt(b: BlueprintBuilder): void {
  const y = APRON + 1;
  // ---- a broad step up to the veranda, a lantern post either side of the path
  b.fill(MID - 2, y, 16, MID + 2, y, 16, B.PlazaTile);
  b.fill(MID - 1, APRON, 17, MID + 1, APRON, 18, B.PlazaTile);
  for (const x of [MID - 2, MID + 2]) b.lanternPost(x, y, 18);
  // ---- hitching rail for the couriers' horses
  for (const x of [2, 7]) b.column(x, 16, y, y + 1, B.WoodDark);
  b.fill(3, y + 1, 16, 6, y + 1, 16, B.WoodPlank);
  for (const x of [2, 7]) b.set(x, y + 2, 16, B.GoldTrim);
  // ---- water trough
  b.fill(16, y, 16, 20, y, 18, B.WoodPlank);
  for (const x of [16, 20]) b.fill(x, y, 16, x, y, 18, B.WoodDark);
  b.fill(17, y, 17, 19, y, 17, B.Water);
  // ---- lamps: under the veranda roof, and beside the door
  for (const x of [5, E - 5]) b.set(x, 6, 14, B.Lantern);
  for (const x of [MID - 2, MID + 2]) b.set(x, HALL + 4, 13, B.Lantern);
}

function planting(b: BlueprintBuilder): void {
  for (const x of [0, E]) {
    b.fill(x, APRON, 2, x, APRON, 13, B.Grass);
    for (let z = 2; z <= 13; z++) if (z % 4 !== 1) setFree(b, x, 1, z, z % 4 === 3 ? B.BlossomLeaves : B.PineLeaves);
  }
  // Bamboo against the back wall, kept low under the eaves.
  b.fill(3, APRON, 0, E - 3, APRON, 0, B.Grass);
  for (const [x, top] of [[4, 5], [6, 4], [16, 4], [18, 5]]) {
    b.column(x, 0, 1, top, B.Bamboo);
    setFree(b, x + 1, top, 0, B.BambooLeaves);
    setFree(b, x - 1, top - 1, 0, B.BambooLeaves);
  }
}

export function buildGrounds(b: BlueprintBuilder): void {
  loftFront(b);
  weathervane(b);
  forecourt(b);
  planting(b);
}
