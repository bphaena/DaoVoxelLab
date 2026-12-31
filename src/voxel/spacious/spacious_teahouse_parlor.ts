import { BlockId as B } from '../blocks';
import { DRESSED, mix, rect } from '../prefabs/builder';
import { socket } from '../prefabs/schema';
import { LACQUER, carpet, defineSpacious, hollow, portal, posts, truss } from './kit';

/**
 * Garden pavilion for tea and tiles: open windows on three sides, a lantern crown over the middle
 * of the floor, where a Mahjong table fits with two voxels to spare all round. Tea is taken in the
 * two screened alcoves along the west wall.
 */
export const spaciousTeahouseParlor = defineSpacious({
  id: 'spacious_teahouse_parlor',
  name: 'Tea & Tiles Parlor',
  footprint: 'M_SQ',
  placement: 'surface',
  category: 'civic',
  sockets: [socket('S', 7)],
  build(b, k) {
    b.slab(rect(0, 0, 14, 14), 0, DRESSED);
    b.fill(5, 0, 13, 9, 0, 14, B.PlazaTile);
    b.carve(rect(0, 13, 14, 14), 1, 6);
    // The windows are holes: a waist-high sill and three voxels of open air.
    const shell = rect(1, 1, 13, 12);
    b.walls(shell, 1, 6, { ...LACQUER, base: B.WoodDark, window: B.Air, windowRows: [2, 3, 4], windowHalf: 1 });
    const crown = rect(4, 4, 10, 10);
    b.roof(rect(0, 0, 14, 14), 7, { rise: [0, 1, 1], hole: crown, maxSteps: 3, horn: 3, lantern: null });
    b.walls(crown, 7, 12, { ...LACQUER, bay: 3, fill: B.PaperScreen, base: B.WoodDark, baseRows: 2, beam: B.GoldTrim });
    b.roof(rect(2, 2, 12, 12), 13, { rise: [0, 1, 1, 1], horn: 2, lantern: B.Lantern });
    b.slab(rect(2, 2, 12, 11), 0, mix(B.WoodPlank, B.TrainingPost, 0.2, 3));
    portal(b, { x: 7, z: 12, out: 'S', jamb: B.Vermilion, plaque: true, tall: 5, lantern: B.Lantern });
    posts(b, [[1, 14], [4, 14], [10, 14], [13, 14]], 6);
    for (const x of [1, 11]) {
      b.fill(x, 1, 14, x + 2, 1, 14, B.WoodDark);
      b.set(x === 1 ? 1 : 13, 1, 14, B.Stone);
    }

    // ---- north wall: painted panel between the windows
    b.fill(6, 1, 1, 8, 5, 1, B.PaperScreen);
    b.fill(7, 2, 1, 7, 4, 1, B.BlossomLeaves);
    b.set(7, 1, 1, B.WoodDark);
    // ---- screened alcoves
    for (const z of [5, 8]) b.fill(2, 1, z, 3, 2, z, (x, y) => (y === 1 ? B.WoodDark : x === 3 ? B.Vermilion : B.PaperScreen));
    carpet(b, rect(2, 2, 3, 4), 0, B.Thatch, B.Thatch);
    carpet(b, rect(2, 9, 3, 11), 0, B.Thatch, B.Thatch);
    // ---- the tile floor
    carpet(b, rect(6, 4, 11, 9), 0, B.PineLeaves);
    b.fixture('mahjong corner', { x: 7, y: 1, z: 5 }, { x: 10, y: 3, z: 8 });

    truss(b, 'x', 7, 5, 9, 12);
    k.lamp(7, 7, 12);
    for (const [x, z] of [[3, 3], [3, 10], [11, 3], [11, 10]]) {
      b.set(x, 7, z, B.WoodDark);
      b.set(x, 6, z, B.Lantern);
    }
    hollow(b, shell);

    k.flush('tea_table_set', 'W', 2, 3.5);
    k.flush('tea_table_set', 'W', 2, 10.5);
    k.flush('bonsai_stand', 'N', 2, 12);

    k.room('parlor', 'vault', rect(2, 2, 12, 11));
    b.spot('host', 7, 1, 3);
    b.spot('north alcove', 4, 1, 3);
    b.spot('south alcove', 4, 1, 10);
    b.spot('mahjong table', 6, 1, 7);
    b.spot('porch', 7, 1, 13);
  },
});
