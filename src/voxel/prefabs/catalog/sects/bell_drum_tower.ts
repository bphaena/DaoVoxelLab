import { BlockId as B } from '../../../blocks';
import { CarveAir, socket } from '../../schema';
import { DRESSED, defineBlueprint, mix, rect } from '../../builder';

/** Floor of the bell loft; the stair winds up to it one block per step. */
const LOFT = 12;
/** The stair's footing, clockwise from the south-west corner. Step i tops out at y = i + 1. */
const STAIR: readonly [number, number][] = [
  [2, 6], [2, 5], [2, 4], [2, 3], [2, 2], [3, 2], [4, 2], [5, 2], [6, 2], [6, 3], [6, 4],
];

/** Crimson bell tower on a slate base: drum below, winding stair, golden bell in an open loft. */
export const bellDrumTower = defineBlueprint({
  id: 'bell_drum_tower',
  name: 'Bell & Drum Tower',
  footprint: 'S_SQ',
  height: 31,
  placement: 'surface',
  category: 'sect',
  sockets: [socket('S', 4)],
  build(b) {
    b.slab(rect(0, 0, 8, 8), 0, DRESSED);
    b.fill(3, 0, 7, 5, 0, 8, B.PlazaTile);

    // ---- shaft: slate courses below, crimson lacquer above
    b.walls(rect(1, 1, 7, 7), 1, LOFT - 1, {
      corner: B.WoodDark, post: B.WoodDark, bay: 6, fill: B.Vermilion, base: mix(B.RoofSlate, B.Stone, 0.25), baseRows: 5, beam: B.GoldTrim,
    });
    b.slab(rect(2, 2, 6, 6), 0, B.WoodPlank);
    b.ring(rect(1, 1, 7, 7), 6, B.WoodDark);
    for (const s of [1, 7]) {
      for (const y of [8, 9]) {
        b.fill(3, y, s, 5, y, s, B.PaperScreen);
        b.fill(s, y, 3, s, y, 5, B.PaperScreen);
      }
    }
    b.doorway(4, 1, 7, 'S');
    b.carve(rect(3, 8, 5, 8), 1, 4);
    // Skirt eaves: one at the waist, one under the loft.
    for (const y of [6, LOFT - 1]) b.roof(rect(0, 0, 8, 8), y, { rise: [0], hole: rect(1, 1, 7, 7), maxSteps: 1, horn: 1 });

    // ---- loft floor and stair
    b.slab(rect(1, 1, 7, 7), LOFT, B.WoodPlank);
    b.ring(rect(1, 1, 7, 7), LOFT, B.WoodDark);
    STAIR.forEach(([x, z], i) => {
      const top = i + 1;
      b.fill(x, Math.max(1, top - 1), z, x, top, z, B.WoodPlank);
      if (top + 3 >= LOFT) b.set(x, LOFT, z, CarveAir);
    });

    // ---- open bell loft
    b.carve(rect(1, 1, 7, 7), LOFT + 1, LOFT + 7);
    b.ring(rect(1, 1, 7, 7), LOFT + 1, B.Vermilion);
    for (const x of [1, 7]) for (const z of [1, 7]) b.column(x, z, LOFT + 1, LOFT + 7, B.Vermilion);
    b.ring(rect(1, 1, 7, 7), LOFT + 7, B.WoodDark);
    for (const s of [1, 7]) {
      b.set(4, LOFT + 7, s, B.GoldTrim);
      b.set(s, LOFT + 7, 4, B.GoldTrim);
      for (const a of [2, 6]) { // brackets
        b.set(a, LOFT + 6, s, B.WoodDark);
        b.set(s, LOFT + 6, a, B.WoodDark);
      }
    }
    for (const x of [0, 8]) for (const z of [0, 8]) b.set(x, LOFT + 7, z, B.Lantern);

    // ---- the bell: flared lip, waist, crown, iron clapper
    b.fill(1, LOFT + 7, 4, 7, LOFT + 7, 4, B.WoodDark);
    b.fill(4, LOFT + 7, 1, 4, LOFT + 7, 7, B.WoodDark);
    for (const s of [1, 7]) {
      b.set(4, LOFT + 7, s, B.GoldTrim);
      b.set(s, LOFT + 7, 4, B.GoldTrim);
    }
    for (let t = 3; t <= 5; t++) {
      b.fill(2, LOFT + 3, t, 6, LOFT + 3, t, B.GoldTrim);
      b.fill(t, LOFT + 3, 2, t, LOFT + 3, 6, B.GoldTrim);
    }
    b.set(4, LOFT + 3, 4, B.IronBlock);
    b.fill(3, LOFT + 4, 3, 5, LOFT + 5, 5, B.GoldTrim);
    b.set(4, LOFT + 6, 4, B.GoldTrim);

    // ---- crown roof
    b.roof(rect(0, 0, 8, 8), LOFT + 8, { rise: [1, 1, 2, 1], horn: 2 });

    // ---- ground floor: war drum on its stand, lantern in the shaft
    b.fill(3, 1, 3, 5, 1, 3, B.WoodDark);
    b.fill(3, 2, 3, 5, 3, 3, B.Vermilion);
    b.set(4, 2, 3, B.PlasterWarm);
    b.set(4, 3, 3, B.PlasterWarm);
    b.set(4, 4, 3, B.GoldTrim);
    b.fill(2, 8, 4, 6, 8, 4, B.WoodDark);
    b.set(4, 7, 4, B.Lantern);

    b.spot('drum', 4, 1, 5);
    b.spot('bell loft', 2, LOFT + 1, 5);
  },
});
