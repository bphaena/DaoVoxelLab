import { BlockId as B } from '../blocks';
import { DRESSED, mix, rect } from '../prefabs/builder';
import { gable, shelf } from '../prefabs/catalog/town/kit';
import { socket } from '../prefabs/schema';
import { carpet, defineSpacious, hollow, truss } from './kit';

/** Pillar lines along the promenade and the back walls; bays between them hold one booth each. */
const PILLARS = [0, 5, 10, 16, 21, 26] as const;

interface Booth {
  /** First and last column between its pillars. */
  x0: number;
  x1: number;
  north: boolean;
  cloth: B;
  goods: readonly B[];
}
const BOOTHS: readonly Booth[] = [
  { x0: 1, x1: 4, north: true, cloth: B.Vermilion, goods: [B.TrainingPost, B.Thatch, B.PlasterWarm] },
  { x0: 6, x1: 9, north: true, cloth: B.GoldTrim, goods: [B.IronOre, B.Vermilion, B.CaveStone] },
  { x0: 17, x1: 20, north: true, cloth: B.BambooLeaves, goods: [B.PineLeaves, B.BlossomLeaves, B.Bamboo] },
  { x0: 22, x1: 25, north: true, cloth: B.RoofSlate, goods: [B.IronBlock, B.GoldTrim, B.Stone] },
  { x0: 1, x1: 4, north: false, cloth: B.BlossomLeaves, goods: [B.BlossomLeaves, B.Plaster, B.Vermilion] },
  { x0: 6, x1: 9, north: false, cloth: B.RoofSlate, goods: [B.PaperScreen, B.PlasterWarm, B.WoodPlank] },
  { x0: 17, x1: 20, north: false, cloth: B.Vermilion, goods: [B.GoldTrim, B.Vermilion, B.PineLeaves] },
  { x0: 22, x1: 25, north: false, cloth: B.Bamboo, goods: [B.Crate, B.Thatch, B.IronOre] },
];

/**
 * Covered bazaar: one long vault open at both ends, a promenade five voxels wide down the middle,
 * eight booths along its sides and a cross-street between them. Merchants have a
 * three-wide lane of their own behind the counters.
 */
export const coveredMarketArcade = defineSpacious({
  id: 'covered_market_arcade',
  name: 'Covered Market Arcade',
  footprint: 'L_RECT',
  placement: 'surface',
  category: 'civic',
  sockets: [socket('W', 8, 'arch'), socket('E', 8, 'arch'), socket('S', 13, 'arch'), socket('N', 13, 'arch')],
  build(b, k) {
    b.slab(rect(0, 0, 26, 16), 0, DRESSED);
    b.slab(rect(0, 6, 26, 10), 0, mix(B.PlazaTile, B.Cobble, 0.08, 4));
    b.slab(rect(11, 0, 15, 16), 0, mix(B.PlazaTile, B.Cobble, 0.08, 4));
    carpet(b, rect(11, 6, 15, 10), 0, B.Vermilion);
    carpet(b, rect(12, 7, 14, 9), 0, B.PineLeaves);

    gable(b, rect(0, 0, 26, 16), 7, { along: 'x', rise: [0, 1, 1, 1, 1, 1, 1, 1], ends: [], horn: 3 });
    // Pillars: heavy along the promenade, lighter at the back.
    for (const x of PILLARS) for (const z of [0, 5, 11, 16]) {
      let top = 1;
      while (!b.grid.isBlock(x, top, z)) top++;
      b.set(x, 1, z, B.Stone);
      b.column(x, z, 2, top - 1, z === 5 || z === 11 ? B.Vermilion : B.WoodDark);
    }
    for (const z of [5, 11]) b.fill(0, 7, z, 26, 7, z, B.WoodDark);
    for (const x of PILLARS) truss(b, 'z', x, 5, 11, 9);

    for (const s of BOOTHS) {
      const out = s.north ? 1 : -1, counter = s.north ? 5 : 11, back = s.north ? 0 : 16;
      // Street wall with a paper light, shelves against it, the merchant's lane, then the counter.
      b.fill(s.x0, 1, back, s.x1, 6, back, (x, y) => (y === 1 ? B.Stone : y === 6 ? B.WoodDark : y >= 3 && y <= 4 && x > s.x0 && x < s.x1 ? B.PaperScreen : B.Plaster));
      shelf(b, s.x0, back + out, s.x1, back + out, 1, 4, s.goods, s.x0 + (s.north ? 3 : 90), B.WoodPlank);
      b.fill(s.x0, 1, counter, s.x1, 1, counter, B.WoodDark);
      for (let x = s.x0; x <= s.x1; x++) if ((x - s.x0) % 3 !== 2) b.set(x, 2, counter, s.goods[(x - s.x0) % s.goods.length]);
      // Striped valance over the counter, high enough to walk under.
      b.fill(s.x0, 6, counter, s.x1, 6, counter, (x) => ((x - s.x0) % 2 ? B.Plaster : s.cloth));
      b.fill(s.x0, 7, counter + out, s.x1, 7, counter + out, (x) => ((x - s.x0) % 2 ? B.Plaster : s.cloth));
    }
    // Lanterns down the promenade and at the cross-street.
    for (const x of [5, 10, 16, 21]) k.lamp(x, 8, 9);
    for (const x of [0, 26]) b.set(x, 8, 8, B.Lantern);
    for (const x of [10, 16]) for (const z of [5, 11]) b.set(x === 10 ? 11 : 15, 6, z, B.Lantern);
    for (const x of [3, 8, 18, 23]) for (const z of [3, 13]) {
      let top = 1;
      while (!b.grid.isBlock(x, top, z)) top++;
      b.set(x, top - 1, z, B.Lantern);
    }
    // Name boards over the two street ends of the cross-street.
    for (const z of [0, 16]) {
      b.fill(11, 6, z, 15, 6, z, B.WoodDark);
      b.fill(12, 6, z, 14, 6, z, B.GoldTrim);
    }
    hollow(b, rect(0, 0, 26, 16));

    k.room('promenade', 'vault', rect(0, 6, 26, 10));
    k.room('north booths', 'room', rect(0, 1, 26, 5));
    k.room('south booths', 'room', rect(0, 11, 26, 15));
    b.spot('crossing', 13, 1, 8);
    b.spot('west promenade', 4, 1, 8);
    b.spot('east promenade', 22, 1, 8);
    for (const s of BOOTHS) b.spot(`${s.north ? 'north' : 'south'} booth ${s.x0}`, s.x0 + 2, 1, s.north ? 3 : 13);
  },
});
