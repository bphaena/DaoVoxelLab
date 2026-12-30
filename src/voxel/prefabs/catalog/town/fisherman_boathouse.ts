import { BlockId as B } from '../../../blocks';
import { socket } from '../../schema';
import { RUBBLE, defineBlueprint, rect } from '../../builder';
import { beam, gable } from './kit';

/** Fisherman's shed, open at its end to a plank pier, with a sampan moored in the slip in front. */
export const fishermanBoathouse = defineBlueprint({
  id: 'fisherman_boathouse',
  name: 'Fisherman’s Boathouse',
  footprint: 'S_RECT',
  height: 11,
  placement: 'surface',
  category: 'workshop',
  sockets: [socket('S', 3), socket('E', 2, 'arch')],
  build(b) {
    b.slab(rect(0, 0, 5, 6), 0, RUBBLE);
    b.slab(rect(1, 1, 6, 5), 0, B.WoodPlank);
    b.slab(rect(6, 0, 10, 3), 0, B.WoodPlank);
    b.slab(rect(6, 4, 10, 6), 0, B.Water);
    b.carve(rect(0, 6, 10, 6), 1, 4);
    b.carve(rect(6, 0, 10, 5), 1, 4);

    b.walls(rect(1, 1, 5, 5), 1, 5, {
      corner: B.PineTrunk, post: B.WoodDark, bay: 5, fill: B.WoodPlank, base: B.WoodDark, beam: B.WoodDark, windowRows: [3], windowHalf: 0,
    });
    b.carve(rect(5, 2, 5, 4), 1, 4); // dock front
    gable(b, rect(0, 0, 6, 6), 6, { along: 'x', rise: [0, 1, 1], ends: [1, 5], fill: B.WoodPlank });
    b.doorway(3, 1, 5, 'S', { lantern: null, plaque: false, jamb: B.PineTrunk });
    b.set(1, 5, 6, B.Lantern);
    // Fish drying from the eave by the door.
    b.set(5, 5, 6, B.WoodDark);
    b.set(5, 4, 6, B.IronBlock);

    // ---- sampan: plank bottom inside dark gunwales, a thwart, tapered stern and raised prow
    for (const z of [4, 6]) b.fill(7, 0, z, 9, 1, z, B.WoodDark);
    b.fill(6, 0, 5, 10, 0, 5, B.WoodPlank);
    b.set(6, 1, 5, B.WoodDark);
    b.fill(10, 1, 5, 10, 2, 5, B.WoodDark);
    b.set(8, 1, 5, B.TrainingPost);

    // ---- pier: net spread on a rack along the far side, catch, lantern post
    b.fill(7, 3, 0, 9, 3, 0, B.WoodDark);
    for (const x of [7, 9]) b.column(x, 0, 1, 2, B.WoodDark);
    b.fill(8, 1, 0, 8, 2, 0, B.Thatch);
    b.lanternPost(10, 1, 0);
    // Net hung to dry down the pier end of the shed's front, weights along its foot.
    b.fill(5, 2, 5, 5, 4, 5, (_x, y) => (y === 3 ? B.Thatch : B.PineTrunk));
    b.set(6, 1, 0, B.Crate);
    b.set(6, 2, 0, B.IronBlock); // today's catch

    // ---- workroom: bench with floats, crates, a rail of fish
    b.fill(3, 1, 2, 4, 1, 2, B.TrainingPost);
    b.set(3, 2, 2, B.Vermilion);
    b.set(2, 1, 2, B.Crate);
    b.set(2, 2, 2, B.Crate);
    b.set(2, 1, 4, B.Thatch); // coiled rope
    beam(b, 2, 3, 4, 3, 6, [[3, 3]]);
    b.set(2, 5, 3, B.IronBlock);

    b.spot('bench', 3, 1, 3);
    b.spot('pier', 8, 1, 2);
  },
});
