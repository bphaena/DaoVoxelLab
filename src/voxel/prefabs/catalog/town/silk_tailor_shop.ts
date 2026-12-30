import { BlockId as B } from '../../../blocks';
import { socket } from '../../schema';
import { DRESSED, defineBlueprint, rect } from '../../builder';
import { banner, beam, gable, robe, shelf } from './kit';

const SILKS = [B.Vermilion, B.BlossomLeaves, B.GoldTrim, B.BambooLeaves, B.Plaster, B.IronOre, B.CaveStone] as const;

/** Silk house: steep timber-edged gable, a striped silk canopy over the door, banners taller than the eaves. */
export const silkTailorShop = defineBlueprint({
  id: 'silk_tailor_shop',
  name: 'Silk Tailor’s Shop',
  footprint: 'M_SQ',
  height: 15,
  placement: 'surface',
  category: 'workshop',
  sockets: [socket('S', 7)],
  build(b) {
    b.slab(rect(0, 0, 14, 14), 0, DRESSED);
    b.slab(rect(6, 11, 8, 14), 0, B.Vermilion);
    b.carve(rect(0, 11, 14, 14), 1, 5);
    b.walls(rect(1, 1, 13, 9), 1, 6, {
      corner: B.WoodDark, post: B.WoodDark, bay: 4, fill: B.Plaster, base: B.WoodPlank, beam: B.WoodDark, windowRows: [2, 3, 4], windowHalf: 1,
    });
    b.slab(rect(2, 2, 12, 8), 0, B.WoodPlank);
    gable(b, rect(0, 0, 14, 10), 7, {
      along: 'x', rise: [0, 1, 1, 1, 2], ends: [1, 13], fill: (_x, y, z) => (z === 5 || y === 8 ? B.WoodDark : B.Plaster), trim: B.WoodDark, horn: 2,
    });
    b.doorway(7, 1, 9, 'S');
    b.carve(rect(6, 10, 8, 10), 1, 4);

    // ---- silk canopy stretched out over the door on two gold-topped poles
    const stripe = [B.Vermilion, B.Plaster, B.BlossomLeaves, B.GoldTrim, B.BlossomLeaves, B.Plaster, B.Vermilion];
    for (let i = 0; i < 7; i++) {
      const x = 4 + i;
      b.fill(x, 6, 10, x, 6, 13, stripe[i]);
      if (i < 2 || i > 4) b.set(x, 5, 13, stripe[i]); // scalloped hem, high over the way in
    }
    for (const x of [4, 10]) {
      b.column(x, 13, 1, 5, B.WoodDark);
      b.set(x, 7, 13, B.GoldTrim);
      b.set(x, 5, 12, B.Lantern);
    }

    // ---- street banners and lengths of cloth airing against the walls
    banner(b, 2, 13, -1, 9, B.Vermilion, B.GoldTrim, 6);
    banner(b, 12, 13, 1, 9, B.BlossomLeaves, B.Vermilion, 6);
    for (const [x, c] of [[2, B.BambooLeaves], [3, B.GoldTrim], [11, B.CaveStone], [12, B.Vermilion]] as const) {
      b.fill(x, x % 2 === 0 ? 3 : 2, 10, x, 6, 10, c);
    }
    b.fill(3, 3, 0, 4, 6, 0, (x) => (x === 3 ? B.Vermilion : B.GoldTrim));
    b.fill(10, 2, 0, 11, 6, 0, (x) => (x === 10 ? B.BlossomLeaves : B.BambooLeaves));
    b.fill(1, 1, 11, 2, 1, 11, B.Crate);
    b.set(12, 1, 11, B.Crate);

    // ---- bolts of silk, floor to ceiling
    shelf(b, 2, 2, 12, 2, 1, 5, SILKS, 21, B.WoodPlank);
    shelf(b, 12, 3, 12, 6, 1, 4, SILKS, 23, B.WoodPlank);
    // ---- cutting tables with cloth rolled out across them
    b.fill(4, 1, 5, 6, 1, 6, B.WoodDark);
    b.fill(5, 1, 5, 5, 1, 6, B.BlossomLeaves);
    b.set(5, 0, 7, B.BlossomLeaves);
    b.fill(9, 1, 5, 10, 1, 6, B.WoodDark);
    b.fill(9, 1, 5, 9, 1, 6, B.GoldTrim);
    b.set(10, 2, 6, B.IronBlock);
    // ---- robes on stands by the window
    robe(b, 2, 1, 8, B.Vermilion);
    robe(b, 4, 1, 8, B.BlossomLeaves, B.Plaster);
    robe(b, 12, 1, 8, B.BambooLeaves);
    robe(b, 2, 1, 5, B.GoldTrim, B.Vermilion);

    // ---- drapes slung from the rafters
    beam(b, 2, 4, 12, 4, 7, [[4, 4], [10, 4]]);
    beam(b, 2, 7, 12, 7, 7, [[5, 7], [9, 7]]);
    for (const [x, c] of [[3, B.Vermilion], [7, B.GoldTrim], [11, B.BlossomLeaves]] as const) b.fill(x, 5, 7, x, 6, 7, c);
    b.fill(6, 0, 3, 8, 0, 8, B.Vermilion);

    b.spot('cutting table', 5, 1, 4);
    b.spot('bolt shelves', 8, 1, 3);
    b.spot('fitting', 7, 1, 7);
  },
});
