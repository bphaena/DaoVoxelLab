import { BlockId as B } from '../../../blocks';
import { socket } from '../../schema';
import { DRESSED, defineBlueprint, hash, rect } from '../../builder';

/** Floor layer of the upper reading room; feet up there are at UP + 1. */
const UP = 6;
const SCROLLS = [B.Plaster, B.PlasterWarm, B.TrainingPost, B.Vermilion, B.PlasterWarm, B.Bamboo];
/** Floor-to-ceiling rack: dark uprights and boards, a scroll case in every pigeonhole. */
const RACK = (x: number, y: number, z: number): number =>
  (x + z) % 3 === 0 || y % 2 === 0 ? B.WoodDark : SCROLLS[Math.floor(hash(x, y, z, 41) * SCROLLS.length)];

/** Two storeys of scripture: stack room below, elders' reading room above, lanterns throughout. */
export const sutraLibraryTower = defineBlueprint({
  id: 'sutra_library_tower',
  name: 'Sutra Library Tower',
  footprint: 'M_SQ',
  height: 26,
  placement: 'surface',
  category: 'sect',
  sockets: [socket('S', 7)],
  build(b) {
    b.slab(rect(0, 0, 14, 14), 0, DRESSED);
    b.walls(rect(2, 2, 12, 12), 1, 5, {
      corner: B.Vermilion, post: B.WoodDark, bay: 3, fill: B.Plaster, base: B.Stone, beam: B.WoodDark, windowRows: [2, 3, 4], windowHalf: 0,
    });
    b.slab(rect(3, 3, 11, 11), 0, B.WoodPlank);
    b.doorway(7, 1, 12, 'S');
    b.carve(rect(6, 13, 8, 14), 1, 4);
    b.fill(6, 0, 12, 8, 0, 14, B.PlazaTile);

    // ---- veranda posts
    for (const x of [1, 13]) {
      for (const z of [1, 13]) {
        b.set(x, 1, z, B.Stone);
        b.column(x, z, 2, 5, B.Vermilion);
      }
    }
    for (const x of [4, 10]) {
      b.set(x, 1, 13, B.Stone);
      b.column(x, 13, 2, 5, B.Vermilion);
    }
    b.fill(1, 5, 13, 13, 5, 13, B.WoodDark);
    b.set(7, 5, 13, B.GoldTrim);

    // ---- skirt roof, upper storey, crown
    b.slab(rect(3, 3, 11, 11), UP, B.WoodPlank);
    b.roof(rect(0, 0, 14, 14), UP, { rise: [0, 1], hole: rect(3, 3, 11, 11), maxSteps: 2, lantern: null });
    for (const x of [0, 14]) for (const z of [0, 14]) b.set(x, 5, z, B.Lantern);
    b.walls(rect(3, 3, 11, 11), UP + 1, UP + 6, {
      corner: B.Vermilion, post: B.Vermilion, bay: 4, fill: B.PlasterWarm, base: B.WoodDark, baseRows: 2, beam: B.GoldTrim, windowRows: [3, 4, 5], windowHalf: 1,
    });
    b.roof(rect(1, 1, 13, 13), UP + 7, { rise: [0, 1, 1, 1, 1, 2], horn: 3, lantern: B.Lantern });

    // ---- stair against the east stacks: two wide, landing at the north end
    for (let i = 1; i <= 5; i++) b.fill(9, 1, 10 - i, 10, i, 10 - i, B.WoodPlank);
    b.carve(rect(9, 5, 10, 7), UP, UP + 3);
    b.fill(8, UP + 1, 5, 8, UP + 1, 8, B.WoodDark);
    b.fill(9, UP + 1, 8, 10, UP + 1, 8, B.WoodDark);
    b.set(8, UP + 2, 8, B.Lantern);

    // ---- stack room: racks round the walls and one standing in the middle of the west side
    b.fill(3, 1, 3, 11, 5, 3, RACK);
    b.fill(3, 1, 4, 3, 5, 11, RACK);
    b.fill(11, 1, 4, 11, 5, 11, RACK);
    b.fill(5, 1, 5, 5, 4, 9, RACK);
    b.fill(9, 1, 11, 10, 5, 11, RACK);
    b.fill(4, 1, 11, 4, 5, 11, RACK);
    // ---- reading desk on a runner, cushions let into the floor
    b.fill(7, 0, 4, 7, 0, 11, B.Vermilion);
    b.fill(7, 1, 6, 7, 1, 7, B.WoodDark);
    b.set(7, 2, 6, B.Lantern);
    b.set(6, 0, 7, B.GoldTrim);
    b.set(8, 0, 7, B.GoldTrim);
    // Lanterns under the ceiling.
    b.set(7, 5, 4, B.Lantern);
    b.set(7, 5, 10, B.Lantern);
    b.set(4, 5, 7, B.Lantern);

    // ---- elders' reading room
    b.fill(4, UP + 1, 4, 4, UP + 5, 10, RACK);
    b.fill(5, UP + 1, 4, 7, UP + 5, 4, RACK);
    b.fill(9, UP + 1, 10, 10, UP + 3, 10, RACK);
    b.fill(6, UP + 1, 7, 6, UP + 1, 8, B.WoodDark);
    b.set(6, UP + 2, 7, B.PaperScreen);
    b.fill(5, UP, 6, 7, UP, 9, B.Vermilion);
    b.fill(4, UP + 7, 7, 10, UP + 7, 7, B.WoodDark);
    b.hang(7, UP + 6, UP + 5, 7);
    b.set(10, UP + 6, 7, B.Lantern);

    b.spot('stacks', 4, 1, 7);
    b.spot('reading desk', 6, 1, 7);
    b.spot('landing', 9, UP + 1, 4);
    b.spot('elder desk', 7, UP + 1, 8);
  },
});
