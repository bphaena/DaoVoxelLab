import { BlockId as B } from '../../blocks';
import { CarveAir, socket } from '../schema';
import { RUBBLE, defineBlueprint, mix, rect } from '../builder';

/** Open-fronted forge: brick hearth under a tall chimney, anvil, quench trough, stock yard. */
export const smithyWorkshop = defineBlueprint({
  id: 'smithy_workshop',
  name: 'Smithy Workshop',
  footprint: 'M_SQ',
  height: 18,
  placement: 'surface',
  category: 'workshop',
  sockets: [socket('S', 7, 'arch')],
  build(b) {
    b.slab(rect(0, 0, 14, 14), 0, RUBBLE);
    b.slab(rect(2, 2, 12, 9), 0, mix(B.Stone, B.Cobble, 0.35));
    b.slab(rect(6, 10, 8, 14), 0, B.PlazaTile);
    b.walls(rect(1, 1, 13, 10), 1, 5, {
      corner: B.WoodDark, post: B.WoodDark, bay: 4, fill: B.PlasterWarm, base: RUBBLE, baseRows: 2, beam: B.WoodDark, windowRows: [3, 4], windowHalf: 0,
    });
    // ---- open front: posts at the bays, low counters either side of the way in
    for (let x = 2; x <= 12; x++) {
      if (x === 5 || x === 9) b.column(x, 10, 1, 4, B.WoodDark);
      else b.column(x, 10, 1, 4, CarveAir);
    }
    b.fill(2, 1, 10, 4, 1, 10, B.WoodPlank);
    b.fill(10, 1, 10, 12, 1, 10, B.WoodPlank);
    b.set(7, 5, 10, B.GoldTrim);
    b.carve(rect(6, 11, 8, 14), 1, 4);
    b.roof(rect(0, 0, 14, 11), 6, { rise: [0, 1, 1, 0, 1], lantern: B.Lantern });
    b.set(5, 3, 11, B.Lantern);
    b.set(9, 3, 11, B.Lantern);

    // ---- forge and chimney
    b.fill(2, 1, 2, 4, 13, 4, B.Brick);
    b.fill(2, 1, 4, 4, 2, 4, B.OvenGlow);
    b.fill(2, 3, 4, 4, 3, 4, B.IronBlock); // hood
    b.slab(rect(1, 1, 5, 5), 14, B.RoofRidge);
    b.slab(rect(2, 2, 4, 4), 15, B.Brick);
    b.set(3, 15, 3, B.OvenGlow);
    b.fill(2, 0, 5, 4, 0, 5, B.Brick);

    // ---- anvil, horn to the east
    b.set(7, 1, 6, B.IronBlock);
    b.fill(7, 2, 6, 8, 2, 6, B.IronBlock);
    // ---- quench trough
    b.fill(10, 1, 2, 12, 1, 4, B.WoodDark);
    b.set(11, 1, 3, B.Water);
    // ---- finished work on the east wall, ore by the forge
    b.fill(12, 1, 6, 12, 1, 8, B.WoodDark);
    b.fill(12, 2, 6, 12, 3, 6, B.IronBlock);
    b.set(12, 2, 7, B.GoldTrim);
    b.fill(12, 2, 8, 12, 3, 8, B.IronBlock);
    b.fill(2, 1, 7, 2, 1, 9, B.IronOre);
    b.set(3, 1, 8, B.IronOre);
    b.set(2, 2, 8, B.IronOre);
    // ---- tie beam lanterns
    b.fill(2, 5, 7, 12, 5, 7, B.WoodDark);
    b.set(5, 4, 7, B.Lantern);
    b.set(10, 4, 7, B.Lantern);

    // ---- stock yard
    b.lanternPost(1, 1, 13);
    b.lanternPost(13, 1, 13);
    b.fill(2, 1, 12, 4, 1, 13, B.PineTrunk);
    b.fill(2, 2, 12, 4, 2, 12, B.PineTrunk);
    b.fill(11, 1, 12, 12, 1, 13, B.Crate);
    b.set(12, 2, 12, B.Crate);

    b.spot('forge', 3, 1, 6);
    b.spot('anvil', 7, 1, 5);
    b.spot('trough', 10, 1, 5);
  },
});
