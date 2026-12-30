import { BlockId as B } from '../../blocks';
import { SIDES, rotateXZ, socket, type Rotation } from '../schema';
import { DRESSED, ROCK, defineBlueprint, mix, rect } from '../builder';

/** Four-pillared chamber over a spirit vein: crystal focus on a stepped dais, a door in every wall. */
export const undergroundCultivationVault = defineBlueprint({
  id: 'underground_cultivation_vault',
  name: 'Cultivation Vault',
  footprint: 'M_SQ',
  height: 11,
  placement: 'underground',
  category: 'underground',
  sockets: SIDES.map((s) => socket(s, 7, 'corridor')),
  build(b) {
    b.fill(0, 0, 0, 14, 10, 14, ROCK);
    b.carve(rect(1, 1, 13, 13), 1, 7);
    b.carve(rect(3, 3, 11, 11), 8, 8);
    b.carve(rect(5, 5, 9, 9), 9, 9);
    b.slab(rect(1, 1, 13, 13), 0, mix(B.PlazaTile, B.Stone, 0.12));
    for (let z = 1; z <= 13; z++)
      for (let x = 1; x <= 13; x++) {
        const r = Math.hypot(x - 7, z - 7);
        if (r >= 4.6 && r < 5.6) b.set(x, 0, z, B.Stone);
      }

    for (const r of [0, 1, 2, 3] as Rotation[]) {
      const put = (x: number, y: number, z: number, id: B) => {
        const c = rotateXZ(x, z, 15, 15, r);
        b.set(c.x, y, c.z, id);
      };
      // ---- doorway (north) with stone jambs and a gold keystone
      for (let y = 1; y <= 4; y++) {
        put(5, y, 0, B.Stone);
        put(9, y, 0, B.Stone);
        for (let x = 6; x <= 8; x++) put(x, y, 0, B.Air);
      }
      for (let x = 5; x <= 9; x++) put(x, 5, 0, x === 7 ? B.GoldTrim : B.Stone);
      for (let x = 6; x <= 8; x++) put(x, 0, 0, B.PlazaTile);
      // ---- smooth wall panels between rough pilasters
      for (let x = 1; x <= 13; x++)
        for (let y = 1; y <= 7; y++) {
          if (x >= 5 && x <= 9 && y <= 5) continue;
          put(x, y, 0, y === 1 || y === 6 ? B.RoofRidge : B.Stone);
        }
      // ---- the spirit vein running in under each door
      for (let z = 1; z <= 4; z++) put(7, 0, z, z % 2 === 0 ? B.SpiritCrystal : B.GoldTrim);
      // ---- carved pillar (north-west): footing, shaft with a crystal eye, gold capital
      for (const x of [3, 4]) {
        for (const z of [3, 4]) {
          put(x, 1, z, B.RoofRidge);
          for (let y = 2; y <= 6; y++) put(x, y, z, B.Stone);
          put(x, 7, z, B.GoldTrim);
          put(x, 8, z, B.Stone);
        }
      }
      put(4, 4, 4, B.SpiritCrystal);
      // ---- ceiling ribs from capital to capital and out to the walls
      for (let x = 5; x <= 9; x++) put(x, 8, 3, B.Stone);
      put(4, 7, 1, B.Stone); put(4, 7, 2, B.Stone);
      put(1, 7, 4, B.Stone); put(2, 7, 4, B.Stone);
      // ---- hanging lantern in the corner
      put(1, 7, 1, B.WoodDark);
      put(1, 6, 1, B.SpiritLantern);
      put(1, 1, 1, B.Stone);
    }

    // ---- stepped dais and the focus
    b.slab(rect(5, 5, 9, 9), 1, DRESSED);
    for (const x of [5, 9]) for (const z of [5, 9]) b.set(x, 1, z, B.GoldTrim);
    b.ring(rect(6, 6, 8, 8), 1, B.RoofRidge);
    b.set(7, 2, 7, B.GoldTrim);
    b.column(7, 7, 3, 4, B.SpiritCrystal);
    b.set(7, 5, 7, B.SpiritLantern);
    // Its twin hangs from the crown of the vault.
    b.set(7, 9, 7, B.GoldTrim);
    b.set(7, 8, 7, B.SpiritCrystal);

    b.spot('focus', 7, 2, 5);
    b.spot('north cushion', 6, 2, 6);
    b.spot('ambulatory', 2, 1, 7);
  },
});
