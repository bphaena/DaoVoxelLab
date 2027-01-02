/** Pass 2 of the Post House: what is built into the rooms. Counter, parcel shelf, runner, loft perch, lamps. */
import { BlockId as B } from '../blocks';
import { hash, rect, type BlueprintBuilder } from '../prefabs/builder';
import { COUNTER_X1, COUNTER_Z, HALL, LOFT, MID } from './plan';

function sortingHall(b: BlueprintBuilder): void {
  // ---- a red runner from the door to the counter
  b.fill(MID - 1, HALL, 9, MID + 1, HALL, 11, B.Vermilion);
  for (const x of [MID - 2, MID + 2]) b.fill(x, HALL, 9, x, HALL, 11, B.Stone);

  // ---- counter: panelled in red, left open above so that the racks greet whoever comes in
  const y = HALL + 1, z = COUNTER_Z;
  for (let x = 3; x <= COUNTER_X1; x++) b.set(x, y, z, x % 3 === 0 ? B.WoodDark : x % 3 === 1 ? B.Vermilion : B.WoodPlank);

  // ---- a shelf over the letter racks, heavy with parcels
  b.fill(3, 6, 3, 14, 6, 3, B.WoodPlank);
  for (const x of [3, 4, 6, 9, 10, 13]) b.set(x, 7, 3, B.Crate);
  for (const x of [8, 14]) b.set(x, 7, 3, B.WoodDark);

  // ---- courier nook: straw matting under the lamp
  b.slab(rect(18, 3, 19, 9), HALL, B.Thatch);

  // ---- lamps: two for the public, two for the sorters, one for the couriers
  for (const x of [6, 13]) b.hang(x, 7, 6, 10);
  for (const x of [5, 10]) b.hang(x, 7, 6, 5);
  b.hang(18, 7, 6, 7);
}

function pigeonLoft(b: BlueprintBuilder): void {
  // ---- straw over the boards where the birds walk
  b.slab(rect(5, 4, 13, 10), LOFT, (x, _y, z) => (hash(x, 3, z, 17) < 0.62 ? B.Thatch : B.WoodPlank));
  // ---- a long perch facing the hatches, from the west wall to its own post
  b.fill(5, LOFT + 4, 9, 13, LOFT + 4, 9, B.WoodDark);
  b.column(13, 9, LOFT + 1, 15, B.WoodDark);
  // ---- two lamps on the tie beam
  for (const x of [7, 12]) b.set(x, 14, 7, B.Lantern);
}

export function buildInterior(b: BlueprintBuilder): void {
  sortingHall(b);
  pigeonLoft(b);
}
