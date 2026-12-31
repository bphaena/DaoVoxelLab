import { BlockId as B } from '../blocks';
import { DRESSED, hash, mix, rect } from '../prefabs/builder';
import { gable } from '../prefabs/catalog/town/kit';
import { Unchanged, socket } from '../prefabs/schema';
import { LACQUER, carpet, defineSpacious, portal, posts, truss } from './kit';

/**
 * Walled residence on an L plan: a street gate opens into a plum garden, the reception hall lies
 * straight ahead, and the bedroom wing comes forward along the east side to shelter the court.
 */
export const nobleCourtyardResidence = defineSpacious({
  id: 'noble_courtyard_residence',
  name: 'Noble Courtyard Residence',
  footprint: 'L_SQ',
  placement: 'surface',
  category: 'home',
  sockets: [socket('S', 11, 'arch')],
  build(b, k) {
    b.slab(rect(0, 0, 22, 22), 0, DRESSED);
    b.slab(rect(1, 11, 12, 20), 0, B.Grass);
    b.fill(10, 0, 11, 12, 0, 22, B.PlazaTile);
    b.carve(rect(0, 11, 22, 22), 1, 5);

    // ---- bedroom wing first, then the hall across the back
    const wing = rect(13, 10, 21, 18), hall = rect(1, 1, 21, 10);
    b.walls(wing, 1, 6, { ...LACQUER, fill: B.PlasterWarm });
    b.walls(hall, 1, 7, { ...LACQUER, windowRows: [2, 3, 4, 5] });
    gable(b, rect(12, 11, 22, 19), 7, { along: 'z', rise: [0, 1, 1, 1, 1], ends: [18], fill: B.PlasterWarm, horn: 2 });
    b.roof(rect(0, 0, 22, 11), 8, { rise: [0, 1, 1, 1, 1], horn: 3, lantern: B.Lantern });
    b.slab(rect(2, 2, 20, 9), 0, B.WoodPlank);
    b.slab(rect(14, 11, 20, 17), 0, B.WoodPlank);

    portal(b, { x: 11, z: 10, out: 'S', tall: 5, jamb: B.Vermilion, plaque: true });
    portal(b, { x: 17, z: 10, out: 'S' });
    posts(b, [[1, 11], [5, 11]], 7);
    b.set(8, 7, 11, B.WoodDark);
    b.set(8, 6, 11, B.Lantern);

    // ---- garden wall with a roofed gate on the street
    const wall = (x: number, z: number, post: boolean): void => {
      b.set(x, 1, z, B.Stone);
      b.fill(x, 2, z, x, 3, z, post ? B.Vermilion : B.Plaster);
      b.set(x, 4, z, B.RoofRidge);
    };
    for (let x = 0; x <= 22; x++) if (x < 9 || x > 13) wall(x, 21, x % 4 === 0 || x === 22);
    for (let z = 12; z <= 20; z++) wall(0, z, z % 4 === 0);
    for (let z = 19; z <= 20; z++) wall(22, z, false);
    for (const x of [9, 13]) b.column(x, 21, 1, 6, B.Vermilion);
    b.fill(9, 6, 21, 13, 6, 21, B.WoodDark);
    b.fill(10, 6, 21, 12, 6, 21, B.GoldTrim);
    b.roof(rect(8, 20, 14, 22), 7, { rise: [1], horn: 0, ridge: false });
    b.set(9, 5, 22, B.Lantern);
    b.set(13, 5, 22, B.Lantern);

    // ---- garden: plum tree, lotus pond, stepping stones
    b.column(4, 14, 1, 5, B.WoodDark);
    for (let y = 4; y <= 9; y++) for (let z = 12; z <= 18; z++) for (let x = 1; x <= 8; x++) {
      const d = Math.hypot(x - 4, (y - 6) * 1.25, z - 14.6);
      if (d < 2.9 - hash(x, y, z, 4) * 0.7 && b.get(x, y, z) >= 254 && z > 11 && (b.get(x, y, z) === Unchanged || y >= 4)) b.set(x, y, z, B.BlossomLeaves);
    }
    b.slab(rect(2, 17, 7, 20), 0, B.Stone);
    b.slab(rect(3, 18, 6, 19), 0, B.Water);
    b.set(7, 0, 18, B.Water);
    b.set(2, 1, 17, B.CobbleMossy);
    b.set(2, 1, 20, B.Cobble);
    b.set(5, 0, 18, B.PineLeaves); // lily pads
    for (const [x, z] of [[8, 14], [9, 16], [8, 12]]) b.set(x, 0, z, B.Cobble);
    b.fill(14, 1, 20, 20, 1, 20, B.PineLeaves); // clipped hedge under the bedroom windows
    b.fill(14, 0, 20, 20, 0, 20, B.Grass);

    // ---- reception: carpet to the seat of honour, painted wall behind it
    carpet(b, rect(9, 4, 13, 9), 0, B.Vermilion);
    b.fill(9, 2, 1, 13, 5, 1, B.PaperScreen);
    b.fill(11, 2, 1, 11, 5, 1, B.GoldTrim);
    for (const x of [8, 14]) b.column(x, 1, 1, 7, B.Vermilion);
    for (const x of [6, 11, 16]) truss(b, 'z', x, 3, 8, 9);
    for (const x of [6, 16]) b.set(x, 8, 6, B.Lantern);
    k.lamp(11, 6, 9);
    truss(b, 'x', 14, 14, 20, 7);
    b.set(15, 6, 14, B.Lantern);
    b.set(19, 6, 14, B.Lantern);
    carpet(b, rect(16, 12, 19, 15), 0, B.BlossomLeaves, B.PlasterWarm);

    k.flush('imperial_throne', 'N', 2, 11.5);
    k.flush('scroll_bookshelf', 'N', 2, 3.375);
    k.flush('scroll_bookshelf', 'N', 2, 6.125);
    k.centre('tea_table_set', 6, 6.5, { rot: 1 });
    k.flush('bonsai_stand', 'W', 2, 7);
    k.flush('privacy_screen', 'N', 2, 19);
    k.flush('tea_table_set', 'E', 20, 6.5);
    k.flush('carved_bed', 'S', 17, 15);
    k.flush('wooden_wardrobe', 'E', 20, 16.875);
    k.flush('bonsai_stand', 'E', 20, 12);
    k.centre('stone_garden_lantern', 9, 18);

    k.room('reception hall', 'hall', rect(2, 2, 20, 9));
    k.room('bedroom wing', 'hall', rect(14, 11, 20, 17));
    b.spot('garden', 11, 1, 16);
    b.spot('host', 11, 1, 6);
    b.spot('tea corner', 17, 1, 7);
    b.spot('bedroom', 17, 1, 13);
    b.spot('plum tree', 6, 1, 13);
  },
});
