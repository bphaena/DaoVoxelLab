import { BlockId as B } from '../../blocks';
import { CarveAir, socket } from '../schema';
import { RUBBLE, defineBlueprint, hash, rect } from '../builder';

/** Top of the lookout deck; the stair winds up to it one block per step. */
const DECK = 12;
/** The stair's footing, clockwise from the south-west corner. Step i tops out at y = i + 1. */
const STAIR: readonly [number, number][] = [
  [2, 6], [2, 5], [2, 4], [2, 3], [2, 2], [3, 2], [4, 2], [5, 2], [6, 2], [6, 3], [6, 4],
];

/** Rough-timber lookout: palisaded base, winding stair, crenellated deck and a fire beacon. */
export const banditWatchtower = defineBlueprint({
  id: 'bandit_watchtower',
  name: 'Bandit Watchtower',
  footprint: 'S_SQ',
  height: 27,
  placement: 'surface',
  category: 'bandit',
  sockets: [socket('S', 4)],
  build(b) {
    b.slab(rect(0, 0, 8, 8), 0, RUBBLE);
    b.slab(rect(2, 2, 6, 6), 0, B.WoodPlank);
    b.carve(rect(2, 2, 6, 6), 1, DECK - 1);
    b.carve(rect(3, 7, 5, 8), 1, 4);

    // ---- legs, palisade, beams
    for (const x of [1, 7]) for (const z of [1, 7]) b.column(x, z, 1, 17, B.PineTrunk);
    for (let t = 2; t <= 6; t++) {
      for (const s of [1, 7]) {
        b.column(s, t, 1, hash(s, 0, t) < 0.5 ? 4 : 5, B.PineTrunk);
        if (s === 1 || t < 3 || t > 5) b.column(t, s, 1, 5, B.PineTrunk);
      }
    }
    b.ring(rect(1, 1, 7, 7), 5, B.WoodDark);
    b.set(4, 5, 7, B.Vermilion);
    // One raking brace per face between the palisade and the deck; the stair shows through.
    for (let t = 1; t <= 5; t++) {
      b.fill(1 + t, 5 + t, 1, 1 + t, 6 + t, 1, B.PineTrunk);
      b.fill(7 - t, 5 + t, 7, 7 - t, 6 + t, 7, B.PineTrunk);
      b.fill(1, 5 + t, 7 - t, 1, 6 + t, 7 - t, B.PineTrunk);
      b.fill(7, 5 + t, 1 + t, 7, 6 + t, 1 + t, B.PineTrunk);
    }
    b.set(2, 3, 8, B.Lantern);
    b.set(6, 3, 8, B.Lantern);

    // ---- deck with a stairwell in the east side
    b.slab(rect(0, 0, 8, 8), DECK, B.WoodPlank);
    b.ring(rect(0, 0, 8, 8), DECK, B.WoodDark);
    STAIR.forEach(([x, z], i) => {
      const top = i + 1;
      b.fill(x, Math.max(1, top - 1), z, x, top, z, B.WoodPlank);
      if (top + 3 >= DECK) b.set(x, DECK, z, CarveAir);
    });
    b.set(6, DECK - 1, 5, B.WoodPlank);
    b.carve(rect(1, 1, 7, 7), DECK + 1, 17);
    for (const x of [1, 7]) for (const z of [1, 7]) b.column(x, z, 1, 17, B.PineTrunk);

    // Stone footings under the legs.
    for (const x of [1, 7]) for (const z of [1, 7]) b.column(x, z, 1, 2, RUBBLE);

    // ---- battlement: a sharpened stake every other voxel
    b.ring(rect(0, 0, 8, 8), DECK + 1, B.PineTrunk);
    b.ring(rect(0, 0, 8, 8), DECK + 2, (x, _y, z) => ((x + z) % 2 === 0 ? B.PineTrunk : CarveAir));

    // ---- brazier beacon
    for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) b.set(4 + dx, DECK + 1, 4 + dz, dx || dz ? B.IronBlock : B.Cobble);
    b.set(4, DECK + 2, 4, B.OvenGlow);
    b.set(5, DECK + 2, 4, B.OvenGlow);
    b.set(4, DECK + 2, 5, B.OvenGlow);
    b.set(4, DECK + 3, 4, B.OvenGlow);

    // ---- ragged roof, mast and pennant
    b.roof(rect(0, 0, 8, 8), 18, { rise: [1, 0, 1, 1], horn: 2, trim: B.WoodDark, tip: B.Vermilion, lantern: B.Lantern, ridge: false });
    b.column(4, 4, 21, 25, B.WoodDark);
    b.fill(5, 24, 4, 6, 25, 4, B.Vermilion);
    b.set(7, 25, 4, B.Vermilion);

    // ---- war banner under the deck
    b.fill(3, 9, 8, 5, 11, 8, B.Vermilion);
    b.set(4, 10, 8, B.GoldTrim);
    b.set(4, 8, 8, B.Vermilion);

    // ---- loot and a bedroll below the stair
    b.set(3, 1, 3, B.Crate);
    b.set(4, 1, 3, B.Crate);
    b.set(4, 2, 3, B.Crate);
    b.set(5, 1, 3, B.Thatch);
    b.set(5, 1, 4, B.Thatch);
    b.set(6, 4, 6, B.Lantern);

    b.spot('camp', 4, 1, 5);
    b.spot('lookout', 2, DECK + 1, 5);
  },
});
