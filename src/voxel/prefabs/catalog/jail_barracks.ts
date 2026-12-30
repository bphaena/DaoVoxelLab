import { BlockId as B } from '../../blocks';
import { socket } from '../schema';
import { DRESSED, defineBlueprint, rect } from '../builder';

/**
 * Bars: uprights every third voxel, joined by a sill and a middle rail. Every gap is one voxel
 * high, so you can see through but no body fits.
 */
const BARS = (x: number, y: number, z: number): number => (y % 2 === 0 && (x + z) % 3 !== 0 ? B.Air : B.IronBlock);

/** Guard barracks: bunks, officer's desk, weapon rack, and a barred cell in the east end. */
export const jailBarracks = defineBlueprint({
  id: 'jail_barracks',
  name: 'Guard Barracks & Jail',
  footprint: 'M_RECT',
  height: 14,
  placement: 'surface',
  category: 'defense',
  sockets: [socket('S', 9)],
  build(b) {
    b.slab(rect(0, 0, 18, 12), 0, DRESSED);
    b.walls(rect(2, 1, 16, 10), 1, 5, {
      corner: B.Vermilion, post: B.WoodDark, bay: 4, fill: B.PlasterWarm, base: DRESSED, baseRows: 2, beam: B.WoodDark, windowRows: [3, 4], windowHalf: 0,
    });
    b.slab(rect(3, 2, 10, 9), 0, B.WoodPlank);
    b.slab(rect(12, 2, 15, 6), 0, B.Cobble);
    b.carve(rect(8, 11, 10, 12), 1, 4);
    b.roof(rect(0, 0, 18, 12), 6, { rise: [0, 1, 0, 1, 1, 1], lantern: B.Lantern });
    b.doorway(9, 1, 10, 'S');
    // Tie beams carry the ceiling lanterns.
    for (const x of [5, 9, 13]) b.fill(x, 6, 2, x, 6, 9, B.WoodDark);
    b.set(5, 5, 6, B.Lantern);
    b.set(9, 5, 6, B.Lantern);

    // ---- porch
    for (const x of [2, 6, 12, 16]) {
      b.set(x, 1, 12, B.Stone);
      b.column(x, 12, 2, 5, B.Vermilion);
    }
    b.fill(4, 1, 11, 4, 2, 11, B.TrainingPost);
    b.fill(14, 1, 11, 14, 1, 11, B.Crate);

    // ---- jail cell: stone-floored, iron on two sides, plank ceiling
    b.slab(rect(11, 2, 15, 7), 5, B.WoodDark);
    b.fill(11, 1, 2, 11, 4, 7, BARS);
    b.fill(11, 1, 7, 15, 4, 7, BARS);
    b.column(11, 7, 1, 4, B.IronBlock);
    b.set(12, 2, 7, B.GoldTrim); // the lock
    b.set(12, 3, 7, B.IronBlock);
    b.fixture('cell-gate', { x: 13, y: 1, z: 7 }, { x: 14, y: 3, z: 7 });
    b.set(13, 4, 4, B.Lantern);
    b.fill(14, 1, 2, 15, 1, 2, B.Thatch);
    b.set(15, 1, 6, B.Crate);
    b.fill(16, 2, 2, 16, 4, 4, BARS); // barred window behind the cell
    b.fill(13, 2, 10, 15, 4, 10, BARS); // and one on the street front

    // ---- bunks on the west wall
    for (const z of [2, 5]) {
      for (const y of [1, 3]) {
        b.set(3, y, z, B.Plaster);
        b.set(4, y, z, B.Vermilion);
      }
      b.set(3, 2, z, B.WoodDark);
    }
    // ---- officer's desk under the clan banner
    b.fill(6, 1, 4, 8, 1, 4, B.WoodDark);
    b.set(6, 2, 4, B.Lantern);
    b.fill(7, 3, 2, 7, 5, 2, B.Vermilion);
    b.set(7, 4, 2, B.GoldTrim);
    // ---- weapon rack by the door
    b.fill(3, 1, 9, 6, 1, 9, B.WoodDark);
    b.set(3, 2, 9, B.IronBlock);
    b.set(4, 2, 9, B.GoldTrim);
    b.set(5, 2, 9, B.IronBlock);
    b.set(6, 2, 9, B.TrainingPost);
    b.set(3, 3, 9, B.IronBlock);
    b.set(5, 3, 9, B.IronBlock);

    b.spot('guard post', 9, 1, 7);
    b.spot('officer', 7, 1, 3);
    b.spot('bunk', 5, 1, 2);
    b.spot('interrogation', 12, 1, 8);
    b.spot('prisoner', 13, 1, 4, 'locked');
  },
});
