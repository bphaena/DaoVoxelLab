import { BlockId as B } from '../../blocks';
import { socket } from '../schema';
import { defineBlueprint, mix, rect } from '../builder';

/** Twin stalls under striped awnings, joined by a small tiled arch over the walk-through aisle. */
export const marketStallRow = defineBlueprint({
  id: 'market_stall_row',
  name: 'Market Stall Row',
  footprint: 'S_RECT',
  height: 13,
  placement: 'surface',
  category: 'civic',
  sockets: [socket('N', 5, 'arch'), socket('S', 5, 'arch')],
  build(b) {
    b.slab(rect(0, 0, 10, 6), 0, mix(B.Cobble, B.CobbleMossy, 0.15));
    b.slab(rect(4, 0, 6, 6), 0, mix(B.PlazaTile, B.Cobble, 0.1));
    b.carve(rect(4, 0, 6, 6), 1, 4);

    const awning = [4, 5, 5, 6, 5, 5, 4];
    b.mirrorX((mx) => {
      const left = mx(0) === 0;
      const stripe = left ? B.Vermilion : B.BambooLeaves;
      b.fill(mx(0), 0, 1, mx(3), 0, 4, B.WoodPlank);
      b.carve(rect(Math.min(mx(0), mx(3)), 2, Math.max(mx(0), mx(3)), 3), 1, 4);
      for (let i = 0; i <= 3; i++) {
        const x = mx(i);
        for (let z = 0; z <= 6; z++) {
          const lo = z === 0 || z === 6 ? awning[z] : Math.min(awning[z], awning[z < 3 ? z - 1 : z > 3 ? z + 1 : 2]);
          for (let y = lo; y <= awning[z]; y++) b.set(x, y, z, i % 2 === 0 ? stripe : B.Plaster);
        }
        b.fill(x, 1, 1, x, 3, 1, B.WoodPlank); // back panel
        b.set(x, 1, 4, B.WoodDark); // counter
      }
      // Four posts; the aisle pair runs on up to carry the arch roof.
      for (const z of [1, 5]) {
        b.column(mx(0), z, 1, 4, B.WoodDark);
        b.column(mx(3), z, 1, 6, B.WoodDark);
      }
      b.set(mx(0), 1, 2, B.Crate);
      b.set(mx(0), 1, 3, B.Crate);
      b.set(mx(0), 2, 2, B.Crate);
      b.set(mx(0), 3, 6, B.Lantern);
      b.set(mx(3), 3, 6, B.Lantern);
      b.set(mx(2), 4, 3, B.Lantern);
      b.set(mx(2), 5, 3, B.WoodDark);
      // ---- wares on the counter
      if (left) {
        b.set(mx(0), 2, 4, B.WheatRipe);
        b.set(mx(1), 2, 4, B.Crate);
        b.set(mx(2), 2, 4, B.WheatGreen);
        b.set(mx(1), 1, 5, B.Thatch);
      } else {
        b.set(mx(0), 2, 4, B.GoldTrim);
        b.set(mx(1), 2, 4, B.IronBlock);
        b.set(mx(2), 2, 4, B.BlossomLeaves);
        b.set(mx(1), 1, 5, B.Crate);
      }
    });

    // ---- arch over the aisle
    for (const z of [1, 5]) {
      b.fill(4, 6, z, 6, 6, z, B.Vermilion);
      b.set(5, 6, z, B.GoldTrim);
    }
    b.fill(4, 6, 3, 6, 6, 3, B.WoodDark);
    b.set(5, 5, 3, B.Lantern);
    b.roof(rect(2, 1, 8, 5), 7, { rise: [1], horn: 1, ridge: false });

    b.spot('west stall', 1, 1, 3);
    b.spot('east stall', 9, 1, 3);
    b.spot('aisle', 5, 1, 3);
  },
});
