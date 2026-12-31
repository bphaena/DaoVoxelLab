import { BlockId as B } from '../../blocks';
import { defineTowerModule } from '../builder';
import { arch, banner, cornerPiers, inlay, shell } from '../kit';

/** Nobody fights here. A spirit crystal on a round dais between two still pools; mats to sit and mend on. */
export const towerMeditationShrine = defineTowerModule({
  id: 'tower_meditation_shrine',
  name: 'Meditation Shrine',
  role: 'rest',
  size: [17, 17],
  height: 10,
  sockets: ['S'],
  build(b) {
    shell(b);
    cornerPiers(b);
    arch(b, 'S');

    // ---- the dais and the crystal
    inlay(b, 8, 5, 0, 5.3, B.PlasterWarm);
    inlay(b, 8, 5, 4.4, 5.3, B.CobbleMossy);
    inlay(b, 8, 4, 0, 3.4, B.RoofSlate, 1);
    inlay(b, 8, 4, 2.5, 3.4, B.GoldTrim, 1);
    inlay(b, 8, 4, 0, 1.6, B.RoofRidge, 2);
    b.set(8, 3, 4, B.GoldTrim);
    b.column(8, 4, 4, 6, B.SpiritCrystal);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) b.set(8 + dx, 3, 4 + dz, B.SpiritCrystal);
    b.set(8, 7, 4, B.SpiritLantern);

    // ---- pools with stone kerbs, a stepping gap from the walls
    for (const x0 of [1, 12]) {
      b.fill(x0, 1, 7, x0 + 3, 1, 12, B.RoofRidge);
      b.fill(x0 === 1 ? 1 : 13, 1, 8, x0 === 1 ? 3 : 15, 1, 11, B.Water);
      b.set(x0 === 1 ? 4 : 12, 1, 7, B.GoldTrim);
      b.set(x0 === 1 ? 4 : 12, 1, 12, B.GoldTrim);
    }
    for (const s of ['E', 'W'] as const) banner(b, s, 1, 3, 6, 2, B.PaperScreen);
    banner(b, 'N', -4, 3, 6, 1, B.CobbleMossy);
    banner(b, 'N', 4, 3, 6, 1, B.CobbleMossy);

    for (const [x, z] of [[5, 9], [9, 9], [7, 12]] as const) b.prop('meditation_mat', x, 1, z);
    b.prop('bonsai_stand', 3, 1, 1);
    b.prop('bonsai_stand', 12, 1, 1);
    b.prop('stone_garden_lantern', 2, 1, 13);
    b.chest('offering box', 'common', 12, 1, 14, 2);
    b.grapple('north-west pier', 2, 8, 1);
    b.grapple('north-east pier', 14, 8, 1);
  },
});
