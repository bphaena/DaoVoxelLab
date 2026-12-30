import { BlockId as B } from '../../../blocks';
import { CarveAir, socket } from '../../schema';
import { DRESSED, defineBlueprint, mix, rect } from '../../builder';
import { banner, shelf } from './kit';

/** Floor layer of the upper storey; feet up there are at UP + 1. */
const UP = 6;

/** Tavern and inn: dining hall with bar and stage below, three guest rooms and a lantern balcony above. */
export const grandTwoStoryInn = defineBlueprint({
  id: 'grand_two_story_inn',
  name: 'Grand Two-Storey Inn',
  footprint: 'L_RECT',
  height: 26,
  placement: 'surface',
  category: 'civic',
  sockets: [socket('S', 13, 'arch'), socket('N', 5)],
  build(b) {
    b.slab(rect(0, 0, 26, 16), 0, DRESSED);
    b.slab(rect(12, 12, 14, 16), 0, mix(B.PlazaTile, B.Cobble, 0.1));
    b.carve(rect(0, 12, 26, 16), 1, 5);

    // ---- ground floor
    b.walls(rect(2, 1, 24, 11), 1, 5, {
      corner: B.WoodDark, post: B.WoodDark, bay: 4, fill: B.PlasterWarm, base: B.Stone, beam: B.WoodDark, windowRows: [2, 3, 4], windowHalf: 1,
    });
    b.slab(rect(3, 2, 23, 10), 0, B.WoodPlank);
    // ---- upper floor, full-width balcony on posts, one great roof over both
    b.slab(rect(2, 1, 24, 13), UP, B.WoodPlank);
    b.ring(rect(2, 1, 24, 13), UP, B.WoodDark);
    b.walls(rect(2, 1, 24, 11), UP + 1, UP + 5, {
      corner: B.Vermilion, post: B.Vermilion, bay: 4, fill: B.Plaster, base: B.WoodDark, beam: B.WoodDark, windowRows: [2, 3, 4], windowHalf: 1,
    });
    b.carve(rect(2, 12, 24, 13), UP + 1, UP + 5);
    b.roof(rect(0, 0, 26, 14), UP + 6, { rise: [0, 1, 1, 0, 1, 1, 1], horn: 3, lantern: null });
    b.meetRoof(rect(2, 1, 24, 11), UP + 5);
    b.fill(2, UP + 5, 13, 24, UP + 5, 13, B.WoodDark);
    for (const x of [2, 6, 10, 16, 20, 24]) {
      b.set(x, 1, 13, B.Stone);
      b.column(x, 13, 2, UP - 1, B.WoodDark);
      b.column(x, 13, UP + 1, UP + 5, B.Vermilion);
    }
    for (let x = 3; x <= 23; x++) if (b.get(x, UP + 1, 13) !== B.Vermilion) b.set(x, UP + 1, 13, B.WoodDark);
    for (const x of [2, 24]) b.set(x, UP + 1, 12, B.WoodDark);
    for (const x of [4, 8, 18, 22]) b.set(x, UP + 4, 13, B.Lantern);
    for (const x of [8, 11, 15, 18]) b.set(x, UP - 1, 13, B.Lantern);
    // ---- name board on the rail
    b.fill(11, UP, 14, 15, UP + 1, 14, B.WoodDark);
    b.fill(12, UP, 14, 14, UP, 14, B.GoldTrim);

    // ---- lantern tower riding on the ridge, open to the landing below
    b.walls(rect(10, 5, 16, 9), UP + 8, UP + 13, {
      corner: B.Vermilion, post: B.WoodDark, bay: 4, fill: B.PaperScreen, base: B.WoodDark, beam: B.GoldTrim,
    });
    b.roof(rect(8, 3, 18, 11), UP + 14, { rise: [0, 1, 1, 1], horn: 2, lantern: B.Lantern });
    for (const z of [5, 9]) b.column(13, z, UP + 9, UP + 12, B.WoodDark);
    b.fill(11, UP + 12, 7, 15, UP + 12, 7, B.WoodDark);
    b.hang(13, UP + 11, UP + 8, 8);
    b.set(13, UP + 11, 7, B.WoodDark);
    b.set(13, UP + 12, 8, B.WoodDark);
    b.hang(11, UP + 11, UP + 9, 7);
    b.hang(15, UP + 11, UP + 9, 7);

    b.doorway(13, 1, 11, 'S');
    b.doorway(5, 1, 1, 'N', { lantern: null, plaque: false });
    b.doorway(13, UP + 1, 11, 'S', { jamb: B.Vermilion });

    // ---- bar (west): counter, jars on the wall, stove by the kitchen door
    b.fill(8, 1, 3, 8, 1, 8, B.WoodDark);
    b.fill(8, 5, 2, 8, 5, 8, B.WoodDark);
    for (const z of [3, 5, 8]) b.set(8, 2, z, z === 5 ? B.GoldTrim : B.Vermilion);
    b.column(8, 2, 1, 5, B.WoodDark);
    for (const z of [4, 7]) b.set(8, 4, z, B.Lantern);
    shelf(b, 3, 4, 3, 9, 1, 5, [B.Vermilion, B.IronOre, B.Brick, B.GoldTrim, B.CaveStone], 61);
    b.fill(3, 1, 2, 3, 3, 3, B.Brick);
    b.set(3, 1, 3, B.OvenGlow);
    b.set(3, 2, 3, B.IronBlock);
    b.fill(4, 1, 10, 5, 1, 10, B.Crate);
    b.set(4, 2, 10, B.Crate);
    for (const z of [4, 6]) b.set(9, 1, z, B.TrainingPost); // bar stools

    // ---- dining hall: long tables with benches, storyteller's stage under a painted screen
    b.fill(12, 0, 5, 14, 0, 10, B.Vermilion);
    b.fill(11, 1, 2, 15, 1, 3, B.WoodPlank);
    b.fill(11, 2, 2, 15, 4, 2, B.PaperScreen);
    b.fill(12, 2, 2, 14, 4, 2, B.Vermilion);
    b.set(13, 3, 2, B.GoldTrim);
    for (const x of [11, 15]) b.column(x, 2, 2, 5, B.WoodDark);
    b.set(11, 2, 3, B.Lantern);
    b.set(15, 2, 3, B.Lantern);
    for (const [x0, x1, z] of [[10, 11, 8], [16, 19, 4], [16, 19, 8]]) {
      b.fill(x0, 1, z, x1, 1, z, B.WoodDark);
      b.set(x0, 2, z, B.Vermilion); // wine
      if (x1 - x0 > 1) b.set(x1 - 1, 2, z, B.PlasterWarm); // steamed buns
      for (let x = x0; x <= x1; x += x1 - x0 > 1 ? 3 : 2) for (const s of [z - 1, z + 1]) b.set(x, 1, s, B.TrainingPost);
    }
    for (const [x, z] of [[11, 6], [16, 7], [20, 4], [20, 9]]) b.set(x, 5, z, B.Lantern);

    // ---- stair up the east wall, two wide, landing on the hall upstairs
    for (let i = 1; i < UP; i++) b.fill(22, 1, 3 + i, 23, i, 3 + i, B.WoodPlank);
    b.carve(rect(22, 5, 23, 8), UP, UP + 4);
    b.set(23, 1, 2, B.Crate);
    b.set(23, 5, 3, B.Lantern);

    // ---- upstairs: guest rooms along the back, corridor in front of them
    const U = UP + 1;
    const partition = (x: number, y: number, z: number): number => (y === U || y === U + 4 ? B.WoodDark : (x + z) % 3 === 0 ? B.WoodDark : B.PaperScreen);
    b.fill(3, U, 7, 21, U + 4, 7, partition);
    for (const x of [9, 15, 21]) b.fill(x, U, 2, x, U + 4, 7, (_x, y, z) => (y === U || y === U + 4 || z === 7 ? B.WoodDark : B.Plaster));
    // Painted scrolls on the party walls, one face to each room.
    for (const x of [9, 15]) b.fill(x, U + 2, 4, x, U + 3, 4, x === 9 ? B.GoldTrim : B.Vermilion);
    b.set(21, U, 8, B.WoodDark); // rail at the stairhead
    b.fill(3, UP + 6, 4, 23, UP + 6, 4, B.WoodDark); // tie beam the room lamps hang from
    const quilts = [B.Vermilion, B.BlossomLeaves, B.BambooLeaves] as const;
    [[3, 8], [10, 14], [16, 20]].forEach(([x0, x1], i) => {
      const door = x0 + 2 + (i === 0 ? 1 : 0);
      b.fill(door - 1, U, 7, door + 1, U + 3, 7, CarveAir);
      b.set(door, U + 4, 7, B.GoldTrim);
      // Bed under the window, wash stand, chest, lamp, rug.
      b.fill(x0, U, 2, x0 + 1, U, 4, quilts[i]);
      b.fill(x0, U, 2, x0 + 1, U, 2, B.Plaster);
      b.fill(x1 - 1, U, 2, x1, U, 2, B.WoodDark);
      b.set(x1, U + 1, 2, B.Lantern);
      b.set(x1, U, 4, B.Crate);
      if (i === 1) b.set(x1, U + 1, 4, B.BlossomLeaves);
      b.fill(x0 + 3, UP, 4, x1 - 1, UP, 5, quilts[i]);
      b.set(x0 + 2, U + 4, 4, B.Lantern);
      b.spot(`guest room ${i + 1}`, x0 + 2, U, 5);
    });
    b.fill(22, U, 2, 23, U + 1, 2, B.Crate);
    b.fill(22, U, 4, 23, U, 4, B.WoodDark);
    for (const x of [5, 20]) {
      b.fill(x, UP + 6, 8, x, UP + 6, 10, B.WoodDark);
      b.set(x, UP + 5, 9, B.Lantern);
    }
    b.fill(3, U, 10, 4, U, 10, B.WoodDark);
    b.set(3, U + 1, 10, B.BlossomLeaves);
    // Balcony table.
    b.set(5, U, 12, B.WoodDark);
    b.set(21, U, 12, B.WoodDark);

    // ---- forecourt: banners, wine jars, hitching rail
    banner(b, 1, 15, -1, 9, B.Vermilion, B.GoldTrim, 6);
    banner(b, 25, 15, 1, 9, B.Vermilion, B.GoldTrim, 6);
    for (const [x, z] of [[7, 15], [8, 15], [7, 14]]) b.set(x, 1, z, B.IronOre);
    for (const x of [17, 20]) b.fill(x, 1, 15, x, 2, 15, B.WoodDark);
    b.fill(17, 2, 15, 20, 2, 15, B.WoodDark);
    b.lanternPost(10, 1, 16);
    b.lanternPost(16, 1, 16);

    b.spot('dining hall', 13, 1, 7);
    b.spot('bar', 7, 1, 6);
    b.spot('stage', 13, 2, 3);
    b.spot('landing', 22, U, 9);
    b.spot('balcony', 13, U, 12);
  },
});
