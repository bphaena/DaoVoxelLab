import { BlockId as B } from '../../../blocks';
import { socket } from '../../schema';
import { DRESSED, ROCK, defineBlueprint, mix, rect } from '../../builder';

/** Hidden hallway between buried rooms: ribbed vault, a shrine alcove and a smuggler's cache. */
export const undergroundSecretPassage = defineBlueprint({
  id: 'underground_secret_passage',
  name: 'Secret Passage',
  footprint: 'S_RECT',
  height: 8,
  placement: 'underground',
  category: 'underground',
  sockets: [socket('W', 3, 'corridor'), socket('E', 3, 'corridor')],
  build(b) {
    b.fill(0, 0, 0, 10, 7, 6, ROCK);
    b.fill(0, 0, 1, 10, 5, 5, DRESSED);
    b.fill(0, 0, 2, 10, 0, 4, mix(B.Cobble, B.CobbleMossy, 0.3, 2));
    b.fill(0, 0, 3, 10, 0, 3, mix(B.PlazaTile, B.Cobble, 0.25, 4));
    b.carve(rect(0, 2, 10, 4), 1, 4);
    b.carve(rect(1, 2, 9, 4), 5, 5);
    b.carve(rect(1, 3, 9, 3), 6, 6);

    // ---- arched ribs: at the mouths, and framing the alcoves
    for (const x of [0, 3, 7, 10]) {
      for (const z of [1, 5]) {
        b.column(x, z, 1, 4, B.Stone);
        b.set(x, 1, z, B.RoofRidge);
      }
      b.fill(x, 5, 1, x, 5, 5, B.Stone);
      b.fill(x, 6, 2, x, 6, 4, B.Stone);
      b.set(x, 5, 3, x === 0 || x === 10 ? B.GoldTrim : B.Stone);
    }
    // ---- spirit lanterns sunk into the walls, staggered so the light stays dim
    b.set(2, 3, 1, B.SpiritLantern);
    b.set(8, 3, 5, B.SpiritLantern);
    b.set(2, 2, 1, B.RoofRidge);
    b.set(8, 2, 5, B.RoofRidge);
    b.set(9, 0, 3, B.SpiritCrystal);
    b.set(1, 0, 3, B.SpiritCrystal);

    // ---- north alcove: ancestral shrine
    b.carve(rect(4, 1, 6, 1), 1, 4);
    b.fill(4, 1, 0, 6, 4, 0, B.Stone);
    b.set(5, 1, 1, B.RoofRidge);
    b.set(5, 2, 1, B.SpiritLantern);
    b.set(5, 3, 0, B.GoldTrim);
    b.set(5, 4, 0, B.Vermilion);
    for (const x of [4, 6]) {
      b.set(x, 3, 0, B.Vermilion);
      b.set(x, 4, 0, B.GoldTrim);
    }
    b.set(6, 1, 1, B.Stone);
    // ---- south alcove: the smugglers' cache and a bedroll
    b.carve(rect(4, 5, 6, 5), 1, 3);
    b.fill(4, 1, 6, 6, 3, 6, DRESSED);
    b.set(4, 1, 5, B.Crate);
    b.set(4, 2, 5, B.Crate);
    b.set(6, 1, 5, B.Crate);
    b.set(6, 2, 5, B.GoldTrim);
    b.set(8, 1, 4, B.Thatch); // bedroll under the lamp
    b.fixture('cache', { x: 6, y: 1, z: 5 }, { x: 6, y: 2, z: 5 });
    // The one light in the middle of the vault.
    b.set(5, 6, 3, B.SpiritLantern);

    b.spot('passage', 5, 1, 3);
    b.spot('shrine alcove', 4, 1, 1);
    b.spot('cache alcove', 5, 1, 5);
  },
});
