import { BlockId as B } from '../../../blocks';
import { socket } from '../../schema';
import { DRESSED, defineBlueprint, rect } from '../../builder';
import { beam, shelf } from './kit';

/** Moneyhouse built like a strongbox: buttressed stone, barred windows, teller grille, iron vault at the back. */
export const pawnshopBank = defineBlueprint({
  id: 'pawnshop_bank',
  name: 'Pawnshop & Moneyhouse',
  footprint: 'M_RECT',
  height: 17,
  placement: 'surface',
  category: 'civic',
  sockets: [socket('S', 9)],
  build(b) {
    b.slab(rect(0, 0, 18, 12), 0, DRESSED);
    b.slab(rect(7, 11, 11, 12), 0, B.PlazaTile);
    b.carve(rect(0, 11, 18, 12), 1, 5);
    b.walls(rect(1, 1, 17, 10), 1, 6, {
      corner: B.Stone, post: B.Stone, bay: 4, fill: B.PlasterWarm, base: DRESSED, baseRows: 3, beam: B.WoodDark, windowRows: [4, 5], window: B.IronBlock, windowHalf: 0,
    });
    b.slab(rect(2, 2, 16, 9), 0, B.PlazaTile);
    b.slab(rect(2, 5, 16, 6), 0, B.WoodPlank);

    // ---- skirt roof, barred clerestory, crown roof
    b.roof(rect(0, 0, 18, 11), 7, { rise: [0, 1], hole: rect(3, 3, 15, 8), maxSteps: 2 });
    b.walls(rect(3, 3, 15, 8), 7, 10, {
      corner: B.Stone, post: B.Stone, bay: 3, fill: B.PaperScreen, base: B.Stone, baseRows: 2, beam: B.GoldTrim,
    });
    b.roof(rect(1, 1, 17, 10), 11, { rise: [0, 1, 1, 1], horn: 2, lantern: B.Lantern });
    for (const x of [3, 15]) b.column(x, 8, 1, 6, B.Vermilion);

    // ---- battered plinth and corner buttresses
    b.mirrorX((mx) => {
      b.fill(mx(1), 1, 11, mx(5), 2, 11, DRESSED);
      b.fill(mx(0), 1, 1, mx(0), 2, 10, DRESSED);
      b.fill(mx(1), 3, 11, mx(1), 5, 11, B.Stone);
      for (const z of [1, 10]) b.fill(mx(0), 3, z, mx(0), 5, z, B.Stone);
    });

    b.doorway(9, 1, 10, 'S', { jamb: B.IronBlock });
    // ---- name board, thick with gold
    b.fill(6, 5, 11, 12, 6, 11, B.WoodDark);
    b.fill(7, 5, 11, 11, 5, 11, B.GoldTrim);
    // ---- guardian lions
    for (const x of [6, 12]) {
      b.fill(x, 1, 12, x, 2, 12, B.Stone);
      b.set(x, 3, 12, B.GoldTrim);
    }

    // ---- vault: stone box in the back wall with a wheel-locked iron door
    b.fill(5, 1, 2, 13, 5, 4, DRESSED);
    b.carve(rect(6, 2, 12, 3), 1, 4);
    b.fill(7, 4, 4, 11, 4, 4, B.GoldTrim);
    b.fill(7, 1, 4, 11, 3, 4, B.PlazaTile);
    b.fill(8, 1, 4, 10, 3, 4, B.IronBlock);
    b.set(9, 2, 4, B.GoldTrim);
    b.fixture('vault-door', { x: 8, y: 1, z: 4 }, { x: 10, y: 3, z: 4 });
    b.fill(6, 1, 2, 7, 1, 2, B.GoldTrim);
    b.set(6, 2, 2, B.GoldTrim);
    b.set(6, 1, 3, B.Crate);
    b.fill(11, 1, 2, 12, 1, 2, B.GoldTrim);
    b.set(12, 2, 2, B.SpiritCrystal);
    b.set(12, 1, 3, B.Crate);
    b.set(9, 4, 2, B.Lantern);

    // ---- teller counter: hardwood below, iron grille above, a gap at the east end for the staff
    b.fill(2, 1, 7, 14, 1, 7, B.WoodDark);
    for (let x = 2; x <= 14; x++) {
      if (x % 2 === 0 && x !== 8 && x !== 10) b.fill(x, 2, 7, x, 3, 7, B.IronBlock); // teller window at the middle
      b.set(x, 4, 7, B.IronBlock);
    }
    b.set(5, 2, 7, B.GoldTrim);
    b.column(14, 7, 1, 6, B.WoodDark);

    // ---- pledges on shelves (west), clerk's desk and strongboxes (east)
    shelf(b, 2, 2, 4, 2, 1, 5, [B.GoldTrim, B.Vermilion, B.Crate, B.IronBlock, B.SpiritCrystal, B.PaperScreen], 31);
    shelf(b, 2, 3, 2, 4, 1, 4, [B.Crate, B.GoldTrim, B.IronBlock, B.BlossomLeaves], 32);
    b.fill(15, 1, 2, 16, 1, 2, B.IronBlock);
    b.set(16, 2, 2, B.IronBlock);
    b.set(15, 2, 2, B.GoldTrim);
    b.fill(16, 1, 4, 16, 1, 5, B.WoodDark);
    b.set(16, 2, 5, B.Lantern);

    beam(b, 4, 5, 14, 5, 8, [[5, 5], [9, 5], [13, 5]]);
    for (const x of [6, 12]) b.set(x, 6, 8, B.Lantern);
    b.fill(2, 1, 9, 5, 1, 9, B.WoodPlank); // waiting bench
    b.set(16, 1, 9, B.WoodDark);
    b.set(16, 2, 9, B.BlossomLeaves);

    b.spot('customer', 9, 1, 8);
    b.spot('teller', 9, 1, 6);
    b.spot('clerk', 15, 1, 5);
    b.spot('vault', 9, 1, 3, 'locked');
  },
});
