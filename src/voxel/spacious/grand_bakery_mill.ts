import { BlockId as B } from '../blocks';
import { DRESSED, mix, rect } from '../prefabs/builder';
import { socket } from '../prefabs/schema';
import { TIMBER, defineSpacious, portal, posts, rail, stairs, truss } from './kit';

/** Floor layer of the flour loft. */
const UP = 6, U = UP + 1;
const loaf = (x: number, _y: number, z: number): number => ((x * 5 + z) % 3 === 0 ? B.Thatch : (x + z) % 3 === 1 ? B.TrainingPost : B.PlasterWarm);

/**
 * Bakehouse the height of a barn. The long oven fills the west wall, bread climbs the display
 * steps along the stair, and flour comes down from the loft to the millstone under it.
 */
export const grandBakeryMill = defineSpacious({
  id: 'grand_bakery_mill',
  name: 'Grand Bakery & Mill',
  footprint: 'M_RECT',
  placement: 'surface',
  category: 'workshop',
  sockets: [socket('S', 9)],
  build(b, k) {
    b.slab(rect(0, 0, 18, 12), 0, DRESSED);
    b.fill(7, 0, 11, 11, 0, 12, B.PlazaTile);
    b.carve(rect(0, 11, 18, 12), 1, 5);
    const shell = rect(1, 1, 17, 10);
    b.walls(shell, 1, U + 4, { ...TIMBER, fill: B.PlasterWarm, base: B.Brick, windowRows: [3, 4, 8, 9], windowHalf: 1 });
    b.fill(2, UP, 10, 16, UP, 10, B.WoodDark);
    b.roof(rect(0, 0, 18, 11), U + 5, { rise: [0, 1, 1, 1, 1], horn: 2, lantern: null, tile: B.Brick });
    b.meetRoof(shell, U + 4);
    b.slab(rect(2, 2, 16, 9), 0, mix(B.PlazaTile, B.PlasterWarm, 0.2, 9));

    // ---- street front: striped cloth over the pavement, bread windows either side of the door
    b.fill(1, 6, 11, 17, 6, 11, (x) => (x % 2 ? B.Vermilion : B.Plaster));
    b.fill(1, 5, 12, 17, 5, 12, (x) => (x % 2 ? B.Vermilion : B.Plaster));
    b.fill(1, 6, 12, 17, 6, 12, (x) => (x % 2 ? B.Vermilion : B.Plaster));
    b.carve(rect(8, 12, 10, 12), 5, 5);
    posts(b, [[1, 12], [6, 12], [12, 12], [17, 12]], 5, B.WoodDark);
    portal(b, { x: 9, z: 10, out: 'S', plaque: true });
    for (const x of [6, 12]) b.set(x, 5, 11, B.Lantern);
    b.fill(3, 1, 11, 5, 1, 11, B.WoodDark);
    b.fill(3, 2, 11, 5, 2, 11, loaf);
    b.fill(13, 1, 11, 15, 1, 11, B.WoodDark);
    b.fill(13, 2, 11, 15, 2, 11, loaf);

    // ---- the oven: two mouths in a brick bank, chimney through the ridge
    b.fill(2, 1, 2, 3, 4, 8, B.Brick);
    b.fill(2, 5, 4, 2, 5, 7, B.Brick);
    b.fill(3, 4, 2, 3, 4, 8, B.Stone);
    for (const z of [4, 7]) {
      b.fill(2, 2, z, 3, 2, z, B.OvenGlow);
      b.set(3, 3, z, B.Stone);
      b.set(3, 1, z, B.Cobble);
    }
    b.fill(2, 6, 5, 2, U + 11, 6, B.Brick);
    b.fill(2, U + 12, 5, 2, U + 12, 6, B.Stone);

    // ---- stair to the loft; bread displayed in steps along its side
    stairs(b, 7, 3, 'E', 6);
    b.slab(rect(13, 2, 16, 9), UP, B.WoodPlank);
    b.fill(13, UP, 2, 13, UP, 9, B.WoodDark);
    rail(b, 13, 5, 13, 9, U, B.WoodDark);
    b.fill(8, 1, 5, 12, 1, 5, B.WoodDark);
    b.fill(8, 2, 5, 12, 2, 5, loaf);
    // Window counters inside.
    b.fill(4, 1, 9, 6, 1, 9, B.WoodDark);
    b.fill(4, 2, 9, 6, 2, 9, loaf);
    b.fill(12, 1, 9, 13, 1, 9, B.WoodDark);
    b.fill(12, 2, 9, 13, 2, 9, loaf);

    // ---- millstone under the loft
    b.fill(14, 1, 2, 16, 1, 4, B.Stone);
    b.set(15, 2, 3, B.Cobble);
    b.column(15, 3, 3, 5, B.WoodDark);
    for (const [x, z] of [[14, 3], [16, 3], [15, 2], [15, 4]]) b.set(x, 2, z, B.Cobble);
    b.set(16, 2, 2, B.PlasterWarm);
    b.fill(13, 1, 2, 13, 1, 4, B.Plaster); // flour sacks between the stone and the stair
    b.fill(13, 2, 2, 13, 2, 3, B.Plaster);

    // ---- sacks and crates in the loft
    b.fill(15, U, 2, 16, U, 3, B.Plaster);
    b.set(16, U + 1, 2, B.Plaster);
    b.fill(15, U, 8, 16, U, 9, B.Crate);
    b.set(16, U + 1, 9, B.Thatch);

    for (const x of [6, 10, 14]) truss(b, 'z', x, 3, 8, U + 6);
    for (const x of [6, 10]) k.lamp(x, 6, U + 6);
    b.set(14, U + 5, 7, B.Lantern);
    b.set(14, UP, 6, B.Lantern); // let into the loft floor: light for the mill, nothing to duck under

    k.flush('bakery_bread_rack', 'E', 16, 8.625);

    k.room('oven hall', 'vault', rect(2, 2, 12, 9));
    k.room('mill floor', 'room', rect(13, 2, 16, 9));
    k.room('flour loft', 'room', rect(13, 2, 16, 9), U);
    b.spot('oven', 5, 1, 7);
    b.spot('shop floor', 9, 1, 7);
    b.spot('millstone', 14, 1, 6);
    b.spot('flour loft', 14, U, 6);
  },
});
