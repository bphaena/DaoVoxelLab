import { BlockId as B } from '../../../blocks';
import { socket } from '../../schema';
import { RUBBLE, defineBlueprint, rect } from '../../builder';
import { beam, gable, shelf } from './kit';

/** Lantern maker's shop: street-facing gable with a giant lantern, striped awning, lights everywhere. */
export const lanternShop = defineBlueprint({
  id: 'lantern_shop',
  name: 'Lantern Maker’s Shop',
  footprint: 'S_SQ',
  height: 13,
  placement: 'surface',
  category: 'workshop',
  sockets: [socket('S', 4)],
  build(b) {
    b.slab(rect(0, 0, 8, 8), 0, RUBBLE);
    b.slab(rect(1, 1, 7, 6), 0, B.WoodPlank);
    b.slab(rect(3, 7, 5, 8), 0, B.PlazaTile);
    b.carve(rect(0, 7, 8, 8), 1, 4);
    b.walls(rect(1, 1, 7, 6), 1, 6, {
      corner: B.Vermilion, post: B.WoodDark, bay: 6, fill: B.PlasterWarm, base: B.WoodDark, beam: B.WoodDark, windowRows: [2, 3, 4], windowHalf: 1,
    });
    gable(b, rect(0, 0, 8, 7), 7, { along: 'z', rise: [0, 1, 1, 1], ends: [1, 6], fill: B.PlasterWarm });

    b.set(4, 7, 1, B.PaperScreen);

    b.doorway(4, 1, 6, 'S', { lantern: null });
    for (const x of [2, 6]) b.fill(x, 2, 6, x, 4, 6, B.PaperScreen);

    // ---- awning on two posts, wares hung under it
    for (let x = 0; x <= 8; x++) {
      const stripe = x % 2 === 0 ? B.Vermilion : B.Thatch;
      b.fill(x, 5, 7, x, 6, 7, stripe);
      b.set(x, 5, 8, stripe);
    }
    for (const x of [0, 8]) b.column(x, 8, 1, 4, B.WoodDark);
    // The shop sign rides on the awning: one great round lantern, red-capped, lit from its heart.
    b.set(4, 6, 8, B.Vermilion);
    b.fill(3, 7, 8, 5, 8, 8, B.PaperScreen);
    b.fill(4, 7, 8, 4, 8, 8, B.Lantern);
    b.set(4, 9, 8, B.Vermilion);
    b.set(4, 10, 8, B.GoldTrim);
    // More stock strung along both side walls, under the eaves.
    for (const x of [0, 8]) {
      for (const z of [1, 3, 5]) b.set(x, 6, z, z === 3 ? B.SpiritLantern : B.Lantern);
      b.set(x, 5, 3, B.WoodDark);
      b.set(x, 4, 3, B.Lantern);
    }
    b.fill(1, 3, 8, 1, 4, 8, B.Lantern);
    b.set(2, 4, 7, B.SpiritLantern);
    b.set(6, 4, 7, B.Lantern);
    b.set(7, 4, 8, B.Lantern);
    for (const x of [1, 7]) b.set(x, 1, 7, B.Crate);
    b.set(1, 2, 7, B.PaperScreen);
    b.set(7, 2, 7, B.SpiritLantern);

    // ---- workroom: bench under the back window, finished stock on the east wall
    b.fill(2, 1, 2, 4, 1, 2, B.WoodDark);
    b.set(2, 2, 2, B.PaperScreen);
    b.set(4, 2, 2, B.Bamboo); // a frame waiting for its paper
    shelf(b, 6, 2, 6, 4, 1, 4, [B.PaperScreen, B.Vermilion, B.PaperScreen, B.WoodPlank], 4, B.WoodDark);
    b.column(2, 5, 1, 3, B.Bamboo);
    b.set(2, 1, 4, B.Crate);

    // ---- stock hung from the rafters at every height
    beam(b, 2, 3, 6, 3, 7, [[2, 3]]);
    beam(b, 2, 5, 6, 5, 7, [[6, 5]], B.SpiritLantern);

    b.spot('workbench', 3, 1, 3);
    b.spot('stock shelf', 5, 1, 3);
  },
});
