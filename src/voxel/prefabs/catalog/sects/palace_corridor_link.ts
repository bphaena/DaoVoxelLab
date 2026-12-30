import { BlockId as B } from '../../../blocks';
import { socket } from '../../schema';
import { DRESSED, defineBlueprint, rect } from '../../builder';

/** Open vermilion walkway under one low, long eave: the joint that turns single halls into a palace. */
export const palaceCorridorLink = defineBlueprint({
  id: 'palace_corridor_link',
  name: 'Palace Corridor Link',
  footprint: 'S_RECT',
  height: 11,
  placement: 'surface',
  category: 'palace',
  sockets: [socket('N', 5, 'corridor'), socket('E', 3, 'corridor'), socket('S', 5, 'corridor'), socket('W', 3, 'corridor')],
  build(b) {
    // ---- paving, with a carpet crossing that meets the palace wing's carpets
    b.slab(rect(0, 0, 10, 6), 0, DRESSED);
    b.fill(0, 0, 2, 10, 0, 4, B.PlazaTile);
    b.fill(4, 0, 0, 6, 0, 6, B.PlazaTile);
    b.fill(0, 0, 3, 10, 0, 3, B.Vermilion);
    b.fill(5, 0, 0, 5, 0, 6, B.Vermilion);
    b.set(5, 0, 3, B.GoldTrim);
    b.carve(rect(0, 0, 10, 6), 1, 5);

    // ---- colonnade: stone footings, gold collars, bench balustrades between the pillars
    b.ring(rect(1, 1, 9, 5), 5, B.WoodDark);
    for (const z of [1, 5]) {
      for (const x of [1, 3, 7, 9]) {
        b.set(x, 1, z, B.Stone);
        b.column(x, z, 2, 5, B.Vermilion);
        b.set(x, 4, z, B.GoldTrim);
      }
      for (const x of [2, 8]) {
        b.set(x, 1, z, B.WoodPlank);
        b.set(x, 4, z, B.PaperScreen); // fretwork under the beam
      }
      b.set(5, 5, z, B.GoldTrim);
      for (const x of [0, 10]) b.set(x, 1, z, B.Stone);
    }
    for (const x of [1, 9]) b.set(x, 5, 3, B.GoldTrim);
    // ---- lanterns either side of the garden openings, blossom pots in the corners
    for (const x of [3, 7]) for (const z of [0, 6]) b.set(x, 3, z, B.Lantern);
    for (const x of [0, 10]) {
      for (const z of [0, 6]) {
        b.set(x, 1, z, B.Brick);
        b.set(x, 2, z, B.BlossomLeaves);
        b.set(x, 5, z, B.Lantern);
      }
    }

    // ---- low curved roof, lanterns under the ridge
    b.roof(rect(0, 0, 10, 6), 6, { rise: [0, 1, 1], horn: 1 });
    for (const x of [3, 5, 7]) b.set(x, 6, 3, B.Lantern);

    b.spot('crossing', 5, 1, 3);
    b.spot('west bench', 2, 1, 2);
    b.spot('east bench', 8, 1, 4);
  },
});
