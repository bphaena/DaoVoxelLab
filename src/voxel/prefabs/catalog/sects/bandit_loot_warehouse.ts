import { BlockId as B } from '../../../blocks';
import { socket } from '../../schema';
import { RUBBLE, defineBlueprint, hash, mix, rect } from '../../builder';

/** Iron lattice whose gaps are one voxel high: light gets in, thieves do not. */
const BARS = (x: number, y: number, z: number): number => ((x + y + z) % 2 === 0 ? B.Air : B.IronBlock);

/**
 * Outlaw storehouse. The iron-bound door (fixture `front-door`) is shut: everything inside is
 * `locked` until gameplay clears those voxels or someone brings a rocket.
 */
export const banditLootWarehouse = defineBlueprint({
  id: 'bandit_loot_warehouse',
  name: 'Bandit Loot Warehouse',
  footprint: 'S_RECT',
  height: 12,
  placement: 'surface',
  category: 'bandit',
  sockets: [socket('S', 5)],
  build(b) {
    b.slab(rect(0, 0, 10, 6), 0, RUBBLE);
    b.walls(rect(1, 0, 9, 5), 1, 5, {
      corner: B.PineTrunk, post: B.PineTrunk, bay: 2, fill: mix(B.WoodPlank, B.WoodDark, 0.25, 9), base: RUBBLE, baseRows: 2, beam: B.WoodDark,
    });
    b.slab(rect(2, 1, 8, 4), 0, mix(B.WoodPlank, B.Dirt, 0.2, 6));
    // ---- patched gable: planks and thatch between dark bargeboards, ridge pole poking out
    for (let z = 0; z <= 6; z++) {
      const e = Math.min(z, 6 - z);
      for (let x = 0; x <= 10; x++) {
        const edge = x === 0 || x === 10;
        b.fill(x, 6 + Math.max(0, e - 1), z, x, 6 + e, z, edge ? B.WoodDark : hash(x >> 1, 0, z >> 1, 21) < 0.45 ? B.Thatch : B.WoodPlank);
      }
    }
    b.fill(0, 10, 3, 10, 10, 3, B.PineTrunk);
    for (const x of [0, 10]) {
      b.set(x, 11, 3, B.PineTrunk);
      for (const z of [0, 6]) b.set(x, 7, z, B.WoodDark); // eaves kicked up at the ends
    }
    b.meetRoof(rect(1, 0, 9, 5), 5, B.WoodPlank);

    // ---- the door: planks, an iron bar and a brass lock
    b.doorway(5, 1, 5, 'S', { jamb: B.RoofRidge, plaque: false });
    b.fill(4, 1, 5, 6, 4, 5, B.TrainingPost);
    b.column(5, 5, 1, 4, B.WoodDark); // where the leaves meet
    b.fill(4, 2, 5, 6, 2, 5, B.IronBlock);
    b.set(5, 2, 5, B.GoldTrim);
    b.fixture('front-door', { x: 4, y: 1, z: 5 }, { x: 6, y: 4, z: 5 });
    b.carve(rect(4, 6, 6, 6), 1, 4);
    // ---- barred vents in the gable ends
    for (const x of [1, 9]) b.fill(x, 3, 2, x, 4, 3, BARS);
    for (const x of [4, 6]) b.set(x, 4, 0, B.IronBlock); // and iron shutters at the back
    b.fill(3, 5, 0, 7, 5, 0, B.Stone);

    // ---- overflow stacked against the front
    b.fill(0, 1, 6, 1, 1, 6, B.Crate);
    b.set(0, 2, 6, B.Crate);
    b.column(9, 6, 1, 3, B.TrainingPost); // hooped barrel
    b.set(9, 2, 6, B.IronBlock);

    // ---- loot: crates to the rafters, hooped barrels, a strongbox, stolen silk and spears
    b.fill(2, 1, 1, 2, 4, 1, B.Crate);
    b.fill(3, 1, 1, 3, 2, 1, B.Crate);
    b.fill(2, 1, 2, 2, 2, 2, B.Crate);
    b.set(2, 3, 2, B.Thatch);
    b.set(4, 1, 1, B.Thatch);
    b.set(5, 1, 1, B.IronBlock);
    b.set(5, 2, 1, B.GoldTrim);
    b.fixture('strongbox', { x: 5, y: 1, z: 1 }, { x: 5, y: 2, z: 1 });
    b.fill(6, 1, 1, 6, 2, 1, B.Vermilion);
    b.set(6, 3, 1, B.PlasterWarm);
    for (const [x, z] of [[7, 1], [8, 1], [8, 2]]) { // barrels
      b.set(x, 1, z, B.TrainingPost);
      b.set(x, 2, z, B.IronBlock);
      b.set(x, 3, z, B.TrainingPost);
    }
    b.set(8, 4, 1, B.Crate);
    b.set(8, 4, 2, B.Lantern);
    b.set(8, 1, 4, B.WoodDark);
    b.set(8, 2, 4, B.IronBlock);
    b.set(2, 1, 4, B.Crate);
    b.fill(5, 6, 1, 5, 6, 4, B.WoodDark);
    b.set(5, 5, 2, B.Lantern);

    b.spot('doorstep', 5, 1, 6);
    b.spot('loot aisle', 5, 1, 3, 'locked');
    b.spot('strongbox', 5, 1, 2, 'locked');
  },
});
