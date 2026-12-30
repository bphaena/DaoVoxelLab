import { BlockId as B } from '../../../blocks';
import { CarveAir, socket } from '../../schema';
import { RUBBLE, defineBlueprint, rect } from '../../builder';
import { beam, gable } from './kit';

/** Feet height on the storehouse floor, clear of damp and rats. */
const T = 4;

/** Grain storehouse on stone pillars: broad steps, double loading doors, hoist, louvred ridge vent. */
export const villageGranaryV2 = defineBlueprint({
  id: 'village_granary_v2',
  name: 'Village Granary',
  footprint: 'M_SQ',
  height: 19,
  placement: 'surface',
  category: 'civic',
  sockets: [socket('S', 7, 'arch')],
  build(b) {
    b.slab(rect(0, 0, 14, 14), 0, RUBBLE);
    b.slab(rect(5, 11, 9, 14), 0, B.PlazaTile);
    b.carve(rect(0, 11, 14, 14), 1, 7);

    // ---- pillars, sill beams, deck, steps
    for (const x of [0, 3, 7, 11, 14]) for (const z of [0, 5, 10]) {
      if (x === 7 && z === 10) continue; // the steps stand here
      b.set(x, 1, z, B.Stone);
      b.set(x, 2, z, B.PlazaTile);
    }
    b.slab(rect(0, 0, 14, 10), 3, B.WoodPlank);
    b.ring(rect(0, 0, 14, 10), 3, B.WoodDark);
    b.fill(4, 1, 11, 10, 2, 11, B.Stone);
    b.fill(4, 1, 12, 10, 1, 12, B.Stone);
    for (const x of [4, 10]) {
      b.fill(x, 1, 12, x, 2, 12, B.Cobble);
      b.set(x, 3, 11, B.Cobble);
      b.set(x, 3, 12, B.Lantern);
    }

    // ---- plank store with vent slots under the eave
    b.walls(rect(1, 1, 13, 9), T, T + 4, {
      corner: B.PineTrunk, post: B.WoodDark, bay: 4, fill: B.WoodPlank, base: B.WoodDark, beam: B.WoodDark, windowRows: [4], window: B.Air, windowHalf: 0,
    });
    b.carve(rect(0, 10, 14, 10), T, T + 4);
    b.fill(4, T, 9, 10, T + 4, 9, B.WoodDark);
    b.fill(5, T, 9, 9, T + 3, 9, CarveAir);
    b.set(7, T + 4, 9, B.GoldTrim);
    // Door leaves folded back against the wall, iron-banded.
    for (const [x0, x1] of [[2, 3], [11, 12]]) b.fill(x0, T, 10, x1, T + 3, 10, (_x, y) => (y === T + 1 || y === T + 3 ? B.IronBlock : B.WoodPlank));
    for (const x of [4, 10]) b.set(x, T + 3, 10, B.Lantern);

    const Y = T + 5;
    gable(b, rect(0, 0, 14, 10), Y, { along: 'z', rise: [1, 0, 1, 0, 1, 1, 0], ends: [1, 9], fill: (x) => (x % 4 === 3 ? B.WoodDark : B.PlasterWarm) });

    // ---- ridge vent: the crest is cut open and a small louvred roof rides above it
    b.fill(7, Y + 4, 2, 7, Y + 5, 8, CarveAir);
    for (const z of [2, 4, 6, 8]) for (const x of [6, 8]) b.set(x, Y + 5, z, B.WoodDark);
    for (const z of [1, 9]) b.fill(6, Y + 5, z, 8, Y + 5, z, B.WoodDark);
    gable(b, rect(5, 1, 9, 9), Y + 6, { along: 'z', rise: [0, 1], tip: B.RoofRidge });

    // ---- hoist over the doors, a crate on its rope
    b.fill(6, Y + 1, 9, 8, Y + 3, 9, B.WoodDark);
    b.fill(7, Y + 1, 9, 7, Y + 2, 9, B.PaperScreen);
    b.set(7, Y + 3, 10, B.WoodDark);
    b.set(7, Y + 2, 10, B.WoodDark);
    b.set(7, Y + 1, 10, B.Crate);

    // ---- three grain bins along the back, heaped above the boards
    for (const x of [2, 6, 10]) {
      b.fill(x, T, 2, x + 2, T, 3, B.Thatch);
      b.fill(x, T, 4, x + 2, T, 4, B.WoodDark);
      b.fill(x, T + 1, 2, x + 2, T + 1, 2, B.Thatch);
      b.set(x + 1, T + 1, 3, B.Thatch);
      b.set(x + 1, T + 2, 2, B.Thatch);
    }
    // ---- sacks (west) and crates (east) stacked down the sides
    b.fill(2, T, 6, 3, T, 8, B.Plaster);
    b.fill(2, T + 1, 6, 2, T + 1, 8, B.PlasterWarm);
    b.set(2, T + 2, 7, B.Plaster);
    b.fill(11, T, 6, 12, T, 8, B.Crate);
    b.fill(12, T + 1, 6, 12, T + 1, 7, B.Crate);
    b.set(12, T + 2, 6, B.Crate);
    // Tally desk.
    b.set(4, T, 8, B.WoodDark);
    b.set(4, T + 1, 8, B.Lantern);
    beam(b, 2, 5, 12, 5, Y, [[4, 5], [7, 5], [10, 5]]);

    // ---- under-croft stores and yard
    b.fill(11, 1, 7, 12, 1, 8, B.Crate);
    b.fill(2, 1, 7, 3, 1, 8, B.Thatch);
    b.fill(1, 1, 13, 2, 1, 13, B.Thatch);
    b.set(1, 2, 13, B.Thatch);
    b.fill(12, 1, 12, 13, 1, 13, B.Crate);
    b.set(13, 2, 13, B.Crate);

    b.spot('bins', 7, T, 6);
    b.spot('loading deck', 7, T, 10);
    b.spot('tally desk', 5, T, 7);
  },
});
