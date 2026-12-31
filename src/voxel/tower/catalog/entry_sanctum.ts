import { BlockId as B } from '../../blocks';
import { defineTowerModule } from '../builder';
import { arch, banner, cornerPiers, inlay, shell } from '../kit';

/** Where a floor begins: a glowing seal to arrive on, the floor's spirit stele behind it, three ways on. */
export const towerEntrySanctum = defineTowerModule({
  id: 'tower_entry_sanctum',
  name: 'Entry Sanctum',
  role: 'entry',
  size: [17, 17],
  height: 10,
  sockets: ['N', 'E', 'W'],
  build(b) {
    shell(b);
    cornerPiers(b);
    for (const s of ['N', 'E', 'W'] as const) arch(b, s, 0, B.SpiritLantern);

    // ---- the seal: a slate disc, a gold ring, eight lit marks and a lit heart
    inlay(b, 8, 8, 0, 5.4, B.RoofSlate);
    inlay(b, 8, 8, 4.5, 5.4, B.GoldTrim);
    inlay(b, 8, 8, 0, 2.3, B.PlasterWarm);
    inlay(b, 8, 8, 1.6, 2.3, B.GoldTrim);
    b.set(8, 0, 8, B.SpiritLantern);
    for (const [dx, dz] of [[0, 3], [3, 0], [0, -3], [-3, 0], [2, 3], [-2, 3], [2, -3], [-2, -3]] as const) b.set(8 + dx, 0, 8 + dz, B.SpiritLantern);

    // ---- the spirit stele, against the south wall
    b.fill(5, 1, 14, 11, 1, 15, B.RoofSlate);
    b.fill(6, 2, 15, 10, 2, 15, B.RoofRidge);
    b.fill(6, 3, 15, 10, 7, 15, B.CobbleMossy);
    for (const x of [6, 10]) b.column(x, 15, 3, 7, B.GoldTrim);
    b.fill(7, 3, 15, 9, 7, 15, B.RoofRidge);
    for (const y of [4, 6]) b.set(8, y, 15, B.SpiritLantern);
    b.fill(6, 8, 15, 10, 8, 15, B.RoofRidge);
    for (const x of [5, 11]) {
      b.set(x, 2, 14, B.IronBlock);
      b.set(x, 3, 14, B.Lantern);
    }
    for (const t of [-6, 6]) banner(b, 'S', t, 2, 6);

    b.arrival = { name: 'floor seal', x: 8, y: 1, z: 8 };
    b.chest('stele offering', 'common', 13, 1, 13, 2);
    b.grapple('north-west pier', 2, 8, 1);
    b.grapple('north-east pier', 14, 8, 1);
    b.prop('stone_garden_lantern', 2, 1, 13);
  },
});
