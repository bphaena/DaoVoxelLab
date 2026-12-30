import { BlockId as B } from '../../blocks';
import { SIDES, rotateXZ, socket, type Rotation } from '../schema';
import { DRESSED, ROCK, defineBlueprint, rect } from '../builder';

/** Four-way hub for underground labyrinths: ribbed vault, spirit lanterns on corner plinths. */
export const undergroundCrossroads = defineBlueprint({
  id: 'underground_crossroads',
  name: 'Underground Crossroads',
  footprint: 'S_SQ',
  height: 9,
  placement: 'underground',
  category: 'underground',
  sockets: SIDES.map((s) => socket(s, 4, 'corridor')),
  build(b) {
    b.fill(0, 0, 0, 8, 8, 8, ROCK);
    b.slab(rect(1, 1, 7, 7), 0, DRESSED);
    b.carve(rect(1, 1, 7, 7), 1, 5);
    b.carve(rect(2, 2, 6, 6), 6, 6);
    b.carve(rect(3, 3, 5, 5), 7, 7);

    for (const r of [0, 1, 2, 3] as Rotation[]) {
      // Authored once for the north side and its west corner, then turned.
      const put = (x: number, y: number, z: number, id: B) => {
        const c = rotateXZ(x, z, 9, 9, r);
        b.set(c.x, y, c.z, id);
      };
      // Doorway arch in the shell, seen from the room and from the rock face.
      for (let y = 1; y <= 4; y++) {
        put(2, y, 0, B.Stone);
        put(6, y, 0, B.Stone);
        for (let x = 3; x <= 5; x++) put(x, y, 0, B.Air);
      }
      for (let x = 2; x <= 6; x++) put(x, 5, 0, x === 4 ? B.GoldTrim : B.Stone);
      for (let x = 3; x <= 5; x++) put(x, 0, 0, B.PlazaTile);
      // Corner pier with a lantern plinth in front of it.
      for (let y = 1; y <= 5; y++) put(1, y, 1, B.Stone);
      put(2, 1, 1, B.Cobble);
      put(1, 1, 2, B.Cobble);
      put(2, 1, 2, B.Stone);
      put(2, 2, 2, B.SpiritLantern);
      // Stone ribs: spring from the piers at y = 5, step up over the crown.
      put(2, 5, 1, B.Stone);
      put(1, 5, 2, B.Stone);
      put(2, 5, 2, B.Stone);
      put(2, 6, 2, B.Stone);
      put(3, 6, 2, B.Stone);
      put(2, 6, 3, B.Stone);
      put(3, 6, 3, B.Stone);
      put(3, 7, 3, B.Stone);
    }
    b.ring(rect(2, 2, 6, 6), 0, B.PlazaTile);
    b.ring(rect(3, 3, 5, 5), 0, B.Stone);
    b.set(4, 0, 4, B.SpiritCrystal);
    b.set(4, 7, 4, B.Lantern);

    b.spot('hub', 4, 1, 4);
  },
});
