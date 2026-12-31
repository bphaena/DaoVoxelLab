import { BlockId as B } from '../../blocks';
import { defineTowerModule } from '../builder';
import { arch, cornerPiers, runner, shell } from '../kit';

/** One way in. Three strongbox places on a gilded dais, racks of arms either side, crystals behind. */
export const towerTreasureVault = defineTowerModule({
  id: 'tower_treasure_vault',
  name: 'Treasure Vault',
  role: 'reward',
  size: [17, 17],
  height: 10,
  sockets: ['S'],
  build(b) {
    shell(b);
    cornerPiers(b);
    runner(b, 'S', 7, B.Vermilion, B.GoldTrim);
    arch(b, 'S');

    // ---- the dais: two steps, gilded edges
    b.fill(3, 1, 1, 13, 1, 7, (x, _y, z) => (x === 3 || x === 13 || z === 7 ? B.GoldTrim : B.RoofSlate));
    b.fill(4, 2, 1, 12, 2, 5, (x, _y, z) => (x === 4 || x === 12 || z === 5 ? B.GoldTrim : (x + z) % 2 ? B.CobbleMossy : B.PlasterWarm));

    // ---- the back wall: a gold sun between crystal clusters
    for (let x = 5; x <= 11; x++) for (let y = 3; y <= 8; y++) {
      const r = Math.hypot(x - 8, y - 5.5);
      b.set(x, y, 0, r < 1.4 ? B.GoldTrim : r < 2.4 ? B.RoofRidge : r < 3.2 ? B.GoldTrim : B.Vermilion);
    }
    for (const [x, tall] of [[4, 3], [5, 1], [12, 3], [11, 1]] as const) {
      b.column(x, 1, 3, 2 + tall, B.SpiritCrystal);
      if (tall > 1) b.set(x, 3, 1, B.RoofRidge);
    }

    // ---- heaps of coin at the dais ends
    for (const [x, s] of [[2, -1], [14, 1]] as const) {
      b.fill(x, 1, 4, x, 1, 6, B.GoldTrim);
      b.set(x, 2, 5, B.GoldTrim);
      b.set(x + s, 1, 5, B.GoldTrim);
    }

    b.chest('left strongbox', 'rare', 5, 3, 3);
    b.chest('grand strongbox', 'treasure', 8, 3, 3);
    b.chest('right strongbox', 'rare', 11, 3, 3);
    b.prop('weapon_rack', 1, 1, 10, 3);
    b.prop('weapon_rack', 15, 1, 10, 1);
    b.prop('spirit_crystal_cluster', 3, 1, 13);
    b.prop('spirit_crystal_cluster', 12, 1, 13);
    b.enemy('left warden', 'elite', 4, 1, 9);
    b.enemy('right warden', 'elite', 12, 1, 9);
    b.grapple('north-west pier', 2, 8, 1);
    b.grapple('north-east pier', 14, 8, 1);
  },
});
