import { BlockId as B } from '../../../blocks';
import { CarveAir, Unchanged, socket } from '../../schema';
import { RUBBLE, defineBlueprint, mix, rect } from '../../builder';
import { beam, shelf } from './kit';

const BREAD = [B.Thatch, B.TrainingPost, B.PlasterWarm, B.Crate] as const;

/** Village bakery: a stone dome oven as big as a room bulges out of the west wall, bread hatch on the street. */
export const bakeryOvenHouse = defineBlueprint({
  id: 'bakery_oven_house',
  name: 'Bakery & Oven House',
  footprint: 'M_RECT',
  height: 15,
  placement: 'surface',
  category: 'workshop',
  sockets: [socket('S', 9)],
  build(b) {
    b.slab(rect(0, 0, 18, 12), 0, RUBBLE);
    b.slab(rect(8, 10, 10, 12), 0, B.PlazaTile);
    b.carve(rect(5, 10, 18, 12), 1, 4);
    b.walls(rect(6, 1, 17, 9), 1, 5, {
      corner: B.WoodDark, post: B.WoodDark, bay: 4, fill: B.PlasterWarm, base: B.Brick, beam: B.WoodDark, windowRows: [3, 4], windowHalf: 0,
    });
    b.slab(rect(7, 2, 16, 8), 0, mix(B.Cobble, B.PlazaTile, 0.5));
    b.roof(rect(5, 0, 18, 10), 6, { rise: [0, 1, 1, 0, 1], lantern: null });
    b.doorway(9, 1, 9, 'S');

    // ---- dome oven: fieldstone shell, brick throat, fire you can see from the street door
    for (let y = 1; y <= 5; y++)
      for (let z = 1; z <= 9; z++)
        for (let x = 0; x <= 6; x++) {
          const d = Math.hypot((x - 3.4) / 3.7, (y - 1) / 4.9, (z - 5) / 3.9);
          if (d < 1) b.set(x, y, z, mix(B.PlazaTile, B.Stone, 0.15, 9));
        }
    b.fill(6, 1, 3, 7, 4, 7, B.Brick);
    b.fill(7, 5, 3, 7, 5, 7, B.WoodDark);
    b.fill(7, 2, 4, 7, 3, 6, CarveAir);
    b.fill(6, 2, 4, 6, 3, 6, B.OvenGlow);
    b.set(6, 3, 4, B.Brick);
    b.set(6, 3, 6, B.Brick);
    b.set(7, 3, 4, B.Brick);
    b.set(7, 3, 6, B.Brick);
    b.fill(7, 4, 4, 7, 4, 6, B.IronBlock);
    // Fire door for the stoker on the south flank of the dome.
    // A brick arch frames the blaze.
    b.fill(1, 1, 8, 5, 4, 9, (x, y, z) => (Math.abs(x - 3) + Math.max(0, y - 2) < 2 && y < 4 ? (z === 8 ? B.OvenGlow : B.Air) : y === 4 && Math.abs(x - 3) === 2 ? Unchanged : B.Brick));
    b.set(3, 4, 9, B.PlazaTile); // keystone
    b.slab(rect(2, 9, 4, 10), 0, B.Brick);
    // ---- chimney
    b.fill(2, 5, 4, 4, 12, 6, B.Brick);
    b.fill(1, 13, 3, 5, 13, 7, B.RoofRidge);
    b.fill(2, 14, 4, 4, 14, 6, B.Brick);
    b.set(3, 14, 5, B.OvenGlow);

    // ---- bread hatch with a striped awning
    b.fill(13, 2, 9, 16, 4, 9, CarveAir);
    b.fill(13, 1, 9, 16, 1, 9, B.WoodPlank);
    for (const [x, id] of [[13, B.Thatch], [14, B.TrainingPost], [16, B.PlasterWarm]] as const) b.set(x, 2, 9, id);
    for (let x = 12; x <= 17; x++) {
      const stripe = x % 2 === 0 ? B.Vermilion : B.Plaster;
      b.fill(x, 5, 10, x, 5, 11, stripe);
    }
    for (const x of [12, 17]) b.column(x, 11, 1, 4, B.WoodDark);
    b.set(13, 4, 11, B.Lantern);
    b.set(16, 4, 11, B.Lantern);
    // Bread table on the street side.
    b.fill(14, 1, 11, 15, 1, 11, B.Crate);
    b.set(14, 2, 11, B.Thatch);

    // ---- kneading table, bread racks, flour
    b.fill(10, 1, 5, 12, 1, 5, B.WoodPlank);
    b.set(10, 2, 5, B.Plaster);
    b.set(12, 2, 5, B.Thatch);
    shelf(b, 9, 2, 13, 2, 1, 5, BREAD, 41);
    for (const y of [2, 4]) for (const x of y === 2 ? [10, 12] : [9, 11, 13]) b.set(x, y, 2, CarveAir); // room round each loaf
    b.fill(15, 1, 2, 16, 1, 4, B.Plaster);
    b.fill(15, 2, 2, 16, 2, 2, B.Plaster);
    b.set(16, 2, 3, B.PlasterWarm);
    b.set(15, 1, 4, B.PlasterWarm);
    b.set(16, 3, 2, B.TrainingPost);
    b.set(7, 1, 2, B.PineTrunk);
    b.set(7, 2, 2, B.PineTrunk);
    b.set(7, 1, 8, B.Crate);
    beam(b, 9, 2, 9, 8, 6, [[9, 5]]);
    beam(b, 14, 2, 14, 8, 6, [[14, 5]]);

    // ---- cordwood for the oven, clear of the fire door
    b.fill(0, 1, 9, 0, 1, 12, B.PineTrunk);
    b.fill(0, 2, 9, 0, 2, 11, B.PineTrunk);
    for (const y of [1, 2]) b.set(0, y, y === 1 ? 12 : 11, B.TrainingPost);
    b.fill(1, 1, 12, 4, 1, 12, B.PineTrunk);
    b.set(4, 1, 12, B.TrainingPost);
    b.lanternPost(6, 1, 12);

    b.spot('oven', 8, 1, 5);
    b.spot('kneading table', 11, 1, 4);
    b.spot('bread counter', 14, 1, 8);
  },
});
