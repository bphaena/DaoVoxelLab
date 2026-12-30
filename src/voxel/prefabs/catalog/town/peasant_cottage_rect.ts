import { BlockId as B } from '../../../blocks';
import { socket } from '../../schema';
import { RUBBLE, defineBlueprint, mix, rect } from '../../builder';
import { beam, gable } from './kit';

/** Thatched one-room home: clay hearth, sleeping alcove, a fenced vegetable plot along the side. */
export const peasantCottageRect = defineBlueprint({
  id: 'peasant_cottage_rect',
  name: 'Peasant Cottage',
  footprint: 'S_RECT',
  height: 12,
  placement: 'surface',
  category: 'home',
  sockets: [socket('S', 4)],
  build(b) {
    b.slab(rect(0, 0, 10, 6), 0, mix(B.Dirt, B.Cobble, 0.25));
    b.slab(rect(3, 5, 5, 6), 0, B.Cobble);
    b.carve(rect(0, 6, 10, 6), 1, 4);
    b.walls(rect(1, 1, 7, 5), 1, 5, {
      corner: B.PineTrunk, post: B.PineTrunk, bay: 6, fill: B.PlasterWarm, base: RUBBLE, beam: B.WoodDark, windowRows: [3], windowHalf: 0,
    });
    b.slab(rect(2, 2, 6, 4), 0, B.WoodPlank);
    gable(b, rect(0, 0, 8, 6), 6, {
      along: 'x', rise: [1, 1, 1], ends: [1, 7], fill: B.PlasterWarm, tile: B.Thatch, trim: B.Thatch, tip: B.WoodDark,
    });
    b.fill(0, 10, 3, 8, 10, 3, B.WoodDark); // ridge pole lashed over the thatch
    b.doorway(4, 1, 5, 'S', { lantern: null, plaque: false });
    for (const x of [2, 6]) b.set(x, 5, 6, B.Lantern);
    b.set(7, 7, 3, B.PaperScreen);

    // ---- clay hearth and chimney in the west wall
    b.fill(1, 1, 2, 1, 5, 3, B.Brick);
    b.fill(1, 6, 2, 1, 10, 3, B.Cobble);
    b.fill(1, 11, 2, 1, 11, 3, B.RoofRidge);
    b.fill(2, 1, 2, 2, 1, 3, B.OvenGlow);
    b.fill(2, 2, 2, 2, 2, 3, B.Brick);
    b.set(2, 3, 2, B.IronBlock);
    b.set(2, 1, 4, B.PineTrunk);

    // ---- sleeping alcove in the north-east corner, under a shelf and a post
    b.set(6, 1, 2, B.Plaster);
    b.fill(4, 1, 2, 5, 1, 2, B.Vermilion);
    b.fill(4, 4, 2, 6, 4, 2, B.WoodDark);
    b.set(5, 5, 2, B.Thatch);
    b.set(6, 5, 2, B.Crate);
    // ---- table by the window
    b.set(6, 1, 4, B.WoodDark);
    b.set(6, 2, 4, B.WheatRipe);
    beam(b, 4, 2, 4, 4, 6, [[4, 3]]);

    // ---- vegetable plot inside a picket fence
    b.slab(rect(8, 1, 9, 5), 0, B.TilledSoil);
    b.carve(rect(8, 0, 10, 6), 1, 4);
    b.fill(9, 1, 1, 9, 1, 5, (_x, _y, z) => (z % 2 === 0 ? B.WheatGreen : B.WheatRipe));
    b.set(8, 1, 1, B.WheatSprout);
    b.set(8, 1, 2, B.Sapling);
    for (let z = 0; z <= 6; z++) b.fill(10, 1, z, 10, z % 2 === 0 ? 2 : 1, z, B.PineTrunk);
    b.set(8, 1, 0, B.PineTrunk);
    b.set(10, 3, 6, B.Lantern);
    b.set(0, 1, 6, B.Crate);
    b.fill(0, 1, 4, 0, 2, 5, B.PineTrunk);

    b.spot('hearth', 3, 1, 3);
    b.spot('bed', 5, 1, 3);
    b.spot('garden', 8, 1, 5);
  },
});
