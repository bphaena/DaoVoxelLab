import { BlockId as B } from '../../../blocks';
import { socket } from '../../schema';
import { DRESSED, RUBBLE, defineBlueprint, mix, rect } from '../../builder';

/** Feet height on the shrine terrace, two steps above the road. */
const T = 3;

/** Roadside ancestral shrine: open pavilion on a stone terrace, tablets, censer and a spirit light. */
export const villageShrine = defineBlueprint({
  id: 'village_shrine',
  name: 'Village Ancestral Shrine',
  footprint: 'S_SQ',
  height: 13,
  placement: 'surface',
  category: 'civic',
  sockets: [socket('S', 4, 'arch')],
  build(b) {
    b.slab(rect(0, 0, 8, 8), 0, RUBBLE);
    b.slab(rect(3, 7, 5, 8), 0, B.PlazaTile);
    b.carve(rect(0, 7, 8, 8), 1, 5);

    // ---- terrace with a flight of steps let into its front
    b.fill(0, 1, 0, 8, 1, 6, DRESSED);
    b.fill(0, 2, 0, 8, 2, 6, mix(B.PlazaTile, B.Stone, 0.15));
    b.carve(rect(2, 6, 6, 6), 2, 6);
    b.fill(2, 1, 6, 6, 1, 6, B.PlazaTile);
    b.carve(rect(1, 1, 7, 5), T, 6);

    // ---- four posts, tie beams, roof
    for (const x of [1, 7]) {
      for (const z of [1, 5]) {
        b.set(x, T, z, B.Stone);
        b.column(x, z, T + 1, 6, B.Vermilion);
      }
      b.fill(x, T, 2, x, T, 4, B.Vermilion); // low rail, sides stay open
    }
    b.ring(rect(1, 1, 7, 5), 7, B.WoodDark);
    b.set(4, 7, 5, B.GoldTrim);
    b.roof(rect(0, 0, 8, 6), 8, { rise: [0, 1, 1], horn: 1, lantern: null });
    b.fill(4, 7, 2, 4, 7, 4, B.WoodDark);
    b.set(4, 6, 4, B.SpiritLantern);
    for (const x of [2, 6]) b.set(x, 6, 5, B.Lantern);

    // ---- tablet wall, altar with offerings, censer
    b.fill(2, T, 1, 6, 6, 1, B.WoodDark);
    b.fill(3, T + 1, 1, 5, 6, 1, B.Vermilion);
    for (const x of [3, 4, 5]) b.set(x, T + 2, 1, B.GoldTrim);
    b.fill(3, T, 2, 5, T, 2, B.PlazaTile);
    b.set(3, T + 1, 2, B.BlossomLeaves);
    b.set(4, T + 1, 2, B.SpiritLantern);
    b.set(5, T + 1, 2, B.BlossomLeaves);
    // Bronze-footed censer, embers between two iron lips.
    b.fill(3, T, 3, 5, T, 3, B.IronBlock);
    b.set(4, T, 3, B.OvenGlow);

    // ---- forecourt
    for (const x of [1, 7]) b.lanternPost(x, 1, 7);
    for (const x of [0, 8]) {
      b.set(x, 0, 8, B.Grass);
    }

    b.spot('altar', 4, T, 4);
    b.spot('steps', 4, 1, 7);
  },
});
