import { BlockId as B } from '../blocks';
import { DRESSED, hash, mix, rect } from '../prefabs/builder';
import { shelf } from '../prefabs/catalog/town/kit';
import { socket } from '../prefabs/schema';
import { TIMBER, defineSpacious, portal, posts, truss } from './kit';

/** Medicinal planting for the raised beds: something different in every hole. */
const herb = (x: number, y: number, z: number): number => {
  const h = hash(x, y, z, 31);
  return h < 0.3 ? B.WheatGreen : h < 0.55 ? B.WheatSprout : h < 0.8 ? B.Sapling : B.WheatRipe;
};

/**
 * Herb hall with its own physic garden. The pill furnace glows in a brick alcove, drawers of
 * simples cover the back wall behind the counter, and a side door leads out to the planter beds.
 */
export const grandApothecaryHall = defineSpacious({
  id: 'grand_apothecary_hall',
  name: 'Grand Apothecary Hall',
  footprint: 'M_RECT',
  placement: 'surface',
  category: 'workshop',
  sockets: [socket('S', 6), socket('S', 15, 'arch')],
  build(b, k) {
    b.slab(rect(0, 0, 18, 12), 0, DRESSED);
    b.slab(rect(14, 1, 16, 12), 0, mix(B.PlazaTile, B.Cobble, 0.2, 5));
    b.carve(rect(0, 11, 18, 12), 1, 5);
    b.carve(rect(13, 1, 18, 12), 1, 5);
    const shell = rect(1, 1, 12, 10);
    b.walls(shell, 1, 6, { ...TIMBER, corner: B.Bamboo, bay: 4 });
    b.roof(rect(0, 0, 13, 12), 7, { rise: [1, 1, 0, 1, 1, 0], horn: 2, lantern: null, ridge: false });
    b.slab(rect(2, 2, 11, 9), 0, mix(B.WoodPlank, B.TrainingPost, 0.15, 7));
    portal(b, { x: 6, z: 10, out: 'S', plaque: true, lantern: B.Lantern, tall: 5 });
    portal(b, { x: 12, z: 6, out: 'E' });
    posts(b, [[1, 12], [4, 12], [9, 12], [12, 12]], 6, B.Bamboo);

    // ---- furnace alcove: brick back and floor, hood, stack
    b.fill(2, 0, 2, 4, 0, 4, B.Brick);
    b.fill(1, 1, 1, 5, 6, 1, B.Brick);
    b.fill(5, 1, 2, 5, 6, 3, B.Brick);
    b.fill(1, 1, 2, 1, 6, 4, B.Brick);
    b.fill(2, 6, 2, 4, 6, 3, B.Stone);
    b.fill(3, 7, 2, 3, 14, 2, B.Brick);
    b.set(3, 15, 2, B.Stone);

    // ---- wall of drawers, counter with scales
    shelf(b, 6, 2, 11, 2, 1, 6, [B.TrainingPost, B.PineLeaves, B.PlasterWarm, B.BlossomLeaves, B.IronOre, B.Thatch], 17, B.WoodPlank);
    b.fill(6, 1, 5, 9, 1, 5, B.WoodDark);
    b.set(9, 2, 5, B.Sapling);

    for (const x of [4, 8]) truss(b, 'z', x, 3, 9, 9);
    truss(b, 'x', 7, 5, 7, 9);
    k.lamp(6, 7, 9);
    for (const [x, z] of [[4, 8], [8, 4], [8, 8]]) b.set(x, 8, z, B.Lantern);
    // Herbs drying from the beam.
    for (const z of [3, 6]) b.set(8, 8, z, B.PineLeaves);
    b.set(4, 8, 6, B.Thatch);

    // ---- physic garden: raised beds behind a bamboo fence, moon gate on the street
    for (const [x0, z0, x1, z1] of [[17, 1, 18, 4], [17, 7, 18, 10], [13, 1, 15, 2]]) {
      b.fill(x0, 1, z0, x1, 1, z1, B.TilledSoil);
      b.fill(x0, 2, z0, x1, 2, z1, herb);
    }
    b.fill(13, 0, 0, 18, 0, 0, B.Cobble);
    for (let x = 13; x <= 18; x++) b.column(x, 0, 1, x % 2 ? 4 : 3, B.Bamboo);
    b.set(18, 1, 5, B.CobbleMossy);
    b.set(18, 1, 6, B.Stone);
    b.set(18, 2, 6, B.Lantern);
    for (const x of [13, 17]) b.column(x, 12, 1, 5, B.WoodDark);
    b.fill(13, 5, 12, 17, 5, 12, B.WoodDark);
    b.fill(12, 6, 12, 18, 6, 12, B.RoofRidge);
    b.fill(14, 5, 12, 16, 5, 12, B.Bamboo);
    b.column(18, 12, 1, 3, B.Bamboo);
    b.column(18, 11, 1, 2, B.Bamboo);

    k.flush('alchemy_cauldron', 'N', 2, 3.5, { tag: 'pill_furnace' });
    k.flush('scroll_bookshelf', 'W', 2, 8.625);
    k.flush('tea_table_set', 'S', 9, 10.5);

    k.room('herb hall', 'vault', rect(2, 2, 11, 9));
    b.spot('counter', 7, 1, 4);
    b.spot('pill furnace', 3, 1, 5);
    b.spot('customer', 6, 1, 7);
    b.spot('herb garden', 15, 1, 6);
  },
});
