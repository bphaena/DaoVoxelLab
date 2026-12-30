import { BlockId as B } from '../../../blocks';
import { socket } from '../../schema';
import { DRESSED, defineBlueprint, mix, rect } from '../../builder';
import { beam, shelf } from './kit';

const HERBS = [B.BambooLeaves, B.PineLeaves, B.BlossomLeaves, B.SpiritCrystal, B.GoldTrim, B.Thatch, B.SpiritLantern] as const;

/** Herbalist's hall: bamboo-framed, two tiers with a drying loft open to the shop, physic garden in front. */
export const apothecaryHerbShop = defineBlueprint({
  id: 'apothecary_herb_shop',
  name: 'Apothecary Herb Shop',
  footprint: 'M_SQ',
  height: 16,
  placement: 'surface',
  category: 'workshop',
  sockets: [socket('S', 7)],
  build(b) {
    b.slab(rect(0, 0, 14, 14), 0, mix(B.CobbleMossy, B.Cobble, 0.4));
    b.slab(rect(6, 10, 8, 14), 0, B.PlazaTile);
    b.carve(rect(0, 10, 14, 14), 1, 5);
    b.walls(rect(1, 1, 13, 9), 1, 5, {
      corner: B.Bamboo, post: B.Bamboo, bay: 4, fill: B.Plaster, base: B.CobbleMossy, beam: B.WoodDark, windowRows: [2, 3, 4], windowHalf: 0,
    });
    b.slab(rect(2, 2, 12, 8), 0, B.WoodPlank);

    // ---- skirt roof, drying loft on four pillars, crown roof
    b.roof(rect(0, 0, 14, 10), 6, { rise: [0, 1], hole: rect(3, 3, 11, 7), maxSteps: 2, lantern: null });
    b.walls(rect(3, 3, 11, 7), 6, 9, {
      corner: B.Bamboo, post: B.Bamboo, bay: 2, fill: B.PaperScreen, base: B.WoodDark, beam: B.WoodDark,
    });
    b.roof(rect(1, 1, 13, 9), 10, { rise: [0, 1, 1, 1], lantern: B.Lantern });
    for (const x of [3, 11]) for (const z of [3, 7]) b.column(x, z, 1, 5, B.Bamboo);
    b.doorway(7, 1, 9, 'S');

    // ---- herb bundles drying from the loft beams, over the customers' heads
    for (const z of [4, 6]) {
      b.fill(4, 8, z, 10, 8, z, B.WoodDark);
      for (let x = 4; x <= 10; x += 2) {
        const herb = [B.BambooLeaves, B.BlossomLeaves, B.PineLeaves, B.Thatch][(x / 2 + z / 2) % 4];
        b.fill(x, z === 4 ? 6 : 7, z, x, 7, z, herb);
      }
      b.set(7, 7, z, B.SpiritLantern);
    }
    // Lanterns under the loft's sill, front and back.
    for (const x of [5, 9]) for (const z of [3, 7]) b.set(x, 5, z, B.Lantern);

    // ---- medicine cabinets round the back of the shop
    shelf(b, 4, 2, 10, 2, 1, 5, HERBS, 11);
    shelf(b, 2, 3, 2, 6, 1, 4, HERBS, 12);
    b.set(7, 2, 2, B.SpiritCrystal);
    b.set(5, 4, 2, B.SpiritCrystal);
    b.set(9, 4, 2, B.SpiritCrystal);

    // ---- mortar counter
    b.fill(5, 1, 5, 9, 1, 5, B.WoodDark);
    b.set(7, 2, 5, B.Stone);
    b.set(5, 2, 5, B.SpiritLantern);
    b.set(9, 2, 5, B.GoldTrim);

    // ---- decoction stove on the east wall
    b.fill(12, 1, 3, 12, 2, 6, B.Brick);
    b.fill(12, 1, 4, 12, 1, 5, B.OvenGlow);
    b.fill(12, 3, 4, 12, 3, 5, B.IronBlock);
    b.set(12, 3, 3, B.SpiritCrystal);
    b.set(2, 1, 8, B.Crate);
    b.set(12, 1, 8, B.Crate);
    b.set(12, 2, 8, B.PineLeaves);

    // ---- physic garden: beds, drying racks, bamboo fence
    b.mirrorX((mx) => {
      const west = mx(0) === 0;
      const box = (x0: number, x1: number, z0: number, z1: number) => rect(Math.min(mx(x0), mx(x1)), z0, Math.max(mx(x0), mx(x1)), z1);
      b.slab(box(1, 4, 13, 13), 0, B.TilledSoil);
      for (let x = 1; x <= 4; x++) {
        b.set(mx(x), 1, 13, west ? (x % 2 ? B.BlossomLeaves : B.Sapling) : x % 2 ? B.WheatSprout : B.BambooLeaves);
        b.set(mx(x), 1, 14, B.Bamboo);
      }
      b.fill(mx(0), 1, 11, mx(0), 1, 14, B.Bamboo);
      // Low drying rack along the fence, bunches hung from its bar.
      for (const z of [10, 12]) b.column(mx(1), z, 1, 2, B.WoodDark);
      b.fill(mx(1), 3, 10, mx(1), 3, 12, B.WoodDark);
      b.set(mx(1), 2, 11, west ? B.BlossomLeaves : B.BambooLeaves);
      b.set(mx(2), 3, 10, west ? B.PineLeaves : B.Thatch);
      b.set(mx(2), 3, 12, west ? B.BambooLeaves : B.BlossomLeaves);
      // Leaf-green shop signs under the eave.
      b.set(mx(4), 5, 10, B.WoodDark);
      b.set(mx(4), 4, 10, B.SpiritCrystal);
      b.set(mx(4), 3, 10, B.BambooLeaves);
      b.lanternPost(mx(5), 1, 14);
    });
    b.slab(rect(1, 10, 5, 10), 0, DRESSED);

    b.spot('mortar counter', 7, 1, 4);
    b.spot('customer', 7, 1, 7);
    b.spot('stove', 11, 1, 5);
  },
});
