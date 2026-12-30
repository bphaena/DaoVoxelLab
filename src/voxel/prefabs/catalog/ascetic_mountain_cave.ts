import { BlockId as B } from '../../blocks';
import { CarveAir, socket } from '../schema';
import { DRESSED, ROCK, defineBlueprint, hash, rect } from '../builder';

/** A hermit's grotto behind a carved arch: spring pool, meditation dais, crystal niche, sleeping alcove. */
export const asceticMountainCave = defineBlueprint({
  id: 'ascetic_mountain_cave',
  name: "Ascetic's Mountain Cave",
  footprint: 'M_RECT',
  height: 11,
  placement: 'underground',
  category: 'underground',
  sockets: [socket('S', 9, 'arch')],
  build(b) {
    /** Rough dome standing on the floor; stays one voxel clear of the grid's faces for its lining. */
    const dome = (cx: number, cz: number, rx: number, rz: number, ry: number): void => {
      for (let y = 1; y <= 9; y++)
        for (let z = 1; z <= 10; z++)
          for (let x = 1; x <= 17; x++) {
            const d = ((x - cx) / rx) ** 2 + ((z - cz) / rz) ** 2 + ((y - 1) / ry) ** 2;
            if (d < 1 + (hash(x, y, z, 11) - 0.5) * 0.16) b.set(x, y, z, CarveAir);
          }
    };
    dome(8.5, 5.4, 7, 4.8, 7);
    dome(15, 5, 2.9, 3, 4.6);
    b.carve(rect(8, 9, 10, 12), 1, 4);
    b.lineVoids(ROCK);
    // Ceilings of rock two thick where the dome came close to the arch passage.
    b.fill(7, 5, 10, 11, 5, 11, ROCK);

    // ---- carved archway, flush with the cliff face
    b.fill(5, 0, 12, 13, 0, 12, DRESSED);
    b.fill(8, 0, 8, 10, 0, 12, B.PlazaTile);
    for (const x of [6, 7, 11, 12]) b.column(x, 12, 1, 5, x === 7 || x === 11 ? B.Vermilion : B.Stone);
    b.fill(6, 6, 12, 12, 6, 12, B.Stone);
    b.fill(7, 5, 12, 11, 5, 12, B.Stone);
    b.fill(8, 6, 12, 10, 6, 12, B.GoldTrim);
    b.fill(5, 7, 11, 13, 7, 12, B.RoofSlate);
    b.fill(5, 7, 12, 13, 7, 12, B.RoofRidge);
    b.fill(5, 6, 11, 13, 6, 11, ROCK);
    for (const x of [5, 13]) {
      b.set(x, 6, 12, B.Cobble);
      b.fill(x, 8, 12, x, 9, 12, B.RoofRidge);
      const tip = x === 5 ? 4 : 14;
      b.set(tip, 9, 12, B.RoofRidge);
      b.set(tip, 10, 12, B.GoldTrim);
    }
    b.fill(6, 8, 12, 12, 8, 12, B.RoofSlate);
    b.set(7, 3, 12, B.SpiritLantern);
    b.set(11, 3, 12, B.SpiritLantern);
    // Inner rib of the passage.
    for (const x of [7, 11]) b.column(x, 10, 1, 4, B.Stone);

    // ---- meditation dais and the lantern niche behind it
    b.fill(6, 1, 2, 12, 1, 4, DRESSED);
    b.fill(7, 2, 2, 11, 2, 3, B.Stone);
    b.set(9, 2, 3, B.Vermilion);
    b.set(9, 1, 5, B.Stone);
    b.set(8, 1, 5, B.Stone);
    b.set(10, 1, 5, B.Stone);
    b.carve(rect(8, 2, 10, 3), 3, 6);
    b.carve(rect(8, 1, 10, 1), 3, 5);
    b.fill(7, 2, 0, 11, 6, 0, ROCK);
    b.fill(8, 2, 1, 10, 2, 1, B.Stone);
    b.set(9, 3, 1, B.GoldTrim);
    b.set(9, 4, 1, B.SpiritLantern);
    b.set(8, 3, 1, B.SpiritCrystal);
    b.set(10, 3, 1, B.SpiritCrystal);

    // ---- spring pool in the west
    for (let z = 4; z <= 8; z++)
      for (let x = 3; x <= 6; x++) {
        const d = ((x - 4.4) / 2) ** 2 + ((z - 6) / 2.3) ** 2;
        if (d < 1.05) b.set(x, 0, z, d < 0.62 ? B.Water : B.CobbleMossy);
      }
    b.set(3, 1, 4, B.CobbleMossy);
    b.set(3, 2, 4, B.SpiritCrystal);
    b.set(3, 1, 8, B.SpiritCrystal);

    // ---- sleeping alcove
    b.fill(15, 1, 3, 16, 1, 3, B.Thatch);
    b.set(16, 1, 4, B.Plaster);
    b.set(16, 2, 3, CarveAir);
    b.set(16, 1, 6, B.Crate);
    b.set(16, 2, 6, B.Lantern);
    b.fill(13, 1, 2, 13, 2, 2, B.WoodDark); // scroll shelf

    b.spot('meditation', 9, 3, 3);
    b.spot('spring', 7, 1, 6);
    b.spot('bed', 15, 1, 5);
  },
});
