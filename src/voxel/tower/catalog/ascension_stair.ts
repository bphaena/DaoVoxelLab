import { BlockId as B } from '../../blocks';
import { defineTowerModule } from '../builder';
import { MASONRY, arch, banner, inlay, runner, shell, steps } from '../kit';

/** The floor is won: a seven-wide stair with lit edges climbs to a moon gate full of light. */
export const towerAscensionStair = defineTowerModule({
  id: 'tower_ascension_stair',
  name: 'Ascension Stair',
  role: 'exit',
  size: [17, 17],
  height: 12,
  sockets: ['S'],
  build(b) {
    shell(b);
    runner(b, 'S', 6, B.PlasterWarm, B.GoldTrim);
    arch(b, 'S');

    // ---- the stair and the landing at its head (feet 5)
    b.fill(1, 1, 1, 15, 3, 4, MASONRY);
    b.slab({ x0: 1, z0: 1, x1: 15, z1: 4 }, 4, B.PlazaTile);
    for (let x = 1; x <= 15; x++) b.set(x, 4, 4, x > 4 && x < 12 ? B.RoofSlate : B.GoldTrim);
    steps(b, 4, 3, 1, (i, t) => [8 + t, 8 - i], 1);
    for (const x of [4, 12]) {
      for (let i = 0; i < 4; i++) {
        b.column(x, 8 - i, 1, 2 + i, B.RoofRidge);
        b.set(x, 2 + i, 8 - i, i === 3 ? B.SpiritCrystal : B.GoldTrim);
      }
      b.column(x, 9, 1, 2, B.RoofRidge);
      b.set(x, 3, 9, B.Lantern);
    }
    inlay(b, 8, 2, 0, 2.4, B.RoofSlate, 4);
    inlay(b, 8, 2, 0, 1.2, B.GoldTrim, 4);

    // ---- the moon gate, set in the north wall
    for (let x = 3; x <= 13; x++)
      for (let y = 5; y <= 10; y++) {
        const r = Math.hypot(x - 8, y - 6.6);
        if (r < 1.2) b.set(x, y, 0, B.PaperScreen);
        else if (r < 2.3) b.set(x, y, 0, B.SpiritCrystal);
        else if (r < 3.3) b.set(x, y, 0, B.GoldTrim);
        else if (r < 4.4) b.set(x, y, 0, B.RoofRidge);
      }
    for (const x of [2, 14]) {
      b.column(x, 2, 5, 9, B.Vermilion);
      b.set(x, 5, 2, B.RoofSlate);
      b.set(x, 8, 2, B.GoldTrim);
      b.set(x, 9, 2, B.RoofRidge);
      b.set(x, 10, 2, B.RoofRidge);
      b.grapple(x < 8 ? 'west gate column' : 'east gate column', x, 8, 2);
    }
    for (const s of ['E', 'W'] as const) for (const t of [-1, 4]) banner(b, s, t, 2, 6, 1);

    b.ascent = { name: 'moon gate', x: 8, y: 5, z: 2 };
    b.chest('left of the stair', 'rare', 3, 1, 11, 3);
    b.chest('right of the stair', 'rare', 13, 1, 11, 1);
    b.prop('stone_garden_lantern', 1, 1, 6);
    b.prop('stone_garden_lantern', 14, 1, 6);
  },
});
