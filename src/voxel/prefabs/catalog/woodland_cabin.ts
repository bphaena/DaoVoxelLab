import { BlockId as B } from '../../blocks';
import { socket } from '../schema';
import { RUBBLE, defineBlueprint, rect } from '../builder';

/** Hermit's log cabin: steep slate gable, stone hearth and chimney, bed alcove, covered porch. */
export const woodlandCabin = defineBlueprint({
  id: 'woodland_cabin',
  name: 'Woodland Cabin',
  footprint: 'S_SQ',
  height: 13,
  placement: 'surface',
  category: 'home',
  sockets: [socket('S', 4)],
  build(b) {
    b.slab(rect(0, 0, 8, 8), 0, RUBBLE);
    b.slab(rect(1, 2, 7, 8), 0, B.WoodPlank);
    b.walls(rect(1, 1, 7, 6), 1, 5, {
      corner: B.PineTrunk, post: B.PineTrunk, bay: 6, fill: B.WoodPlank, base: RUBBLE, beam: B.WoodDark, windowRows: [2, 3], windowHalf: 0,
    });
    b.carve(rect(3, 7, 5, 8), 1, 4);

    // ---- gable roof, ridge along X, overhanging the porch
    const height = [5, 6, 6, 7, 8];
    for (let z = 0; z <= 8; z++) {
      const e = Math.min(z, 8 - z);
      for (let x = 0; x <= 8; x++) {
        const id = x === 0 || x === 8 || e === 0 ? B.RoofRidge : B.RoofSlate;
        for (let y = e ? height[e - 1] : height[0]; y <= height[e]; y++) b.set(x, y, z, id);
        if (e === 4) b.set(x, 9, z, B.RoofRidge);
        // Log gables close the ends under the slope.
        if ((x === 1 || x === 7) && z > 1 && z < 7) for (let y = 6; y < height[e]; y++) b.set(x, y, z, y === 6 && e === 4 ? B.PaperScreen : B.PineTrunk);
      }
    }
    for (const x of [0, 8]) {
      for (const [z, inward] of [[0, 1], [8, -1]]) {
        b.set(x, 6, z, B.RoofRidge);
        b.set(x === 0 ? 1 : 7, 6, z, B.RoofRidge);
        b.set(x, 7, z, B.GoldTrim);
        b.set(x, 7, z + inward, B.RoofRidge);
      }
      b.set(x, 10, 4, B.RoofRidge);
      b.set(x, 11, 4, B.GoldTrim);
    }

    b.doorway(4, 1, 6, 'S', { lantern: null, plaque: false, jamb: B.WoodPlank });
    for (const x of [2, 6]) b.fill(x, 2, 6, x, 3, 6, B.PaperScreen);

    // ---- hearth in the west wall, chimney outside
    b.fill(0, 1, 2, 0, 4, 4, B.Cobble);
    b.fill(0, 5, 2, 0, 11, 3, B.Stone);
    b.fill(0, 12, 2, 0, 12, 3, B.RoofRidge);
    b.fill(1, 1, 2, 1, 4, 4, B.Cobble);
    b.fill(1, 1, 2, 1, 1, 3, B.OvenGlow);
    b.fill(1, 2, 2, 1, 2, 4, B.WoodDark);
    b.fill(2, 0, 2, 2, 0, 3, B.Cobble);

    // ---- bed alcove, table, stores
    b.fill(5, 1, 2, 5, 1, 3, B.Vermilion);
    b.fill(6, 1, 2, 6, 1, 3, B.Plaster);
    b.fill(5, 5, 2, 6, 5, 2, B.WoodDark);
    b.set(6, 1, 5, B.WoodDark);
    b.set(2, 1, 5, B.Crate);
    b.set(4, 6, 4, B.Lantern);

    // ---- porch
    for (const x of [0, 8]) b.column(x, 8, 1, 4, B.PineTrunk);
    b.set(1, 4, 8, B.Lantern);
    b.set(7, 4, 8, B.Lantern);
    b.fill(0, 1, 6, 0, 2, 7, B.PineTrunk);
    b.set(1, 1, 7, B.PineTrunk);
    b.set(7, 1, 7, B.Crate);

    b.spot('hearth', 3, 1, 3);
    b.spot('bed', 4, 1, 3);
    b.spot('table', 5, 1, 5);
  },
});
