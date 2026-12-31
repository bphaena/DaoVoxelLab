import { BlockId as B } from '../blocks';
import { DRESSED, RUBBLE, mix, rect } from '../prefabs/builder';
import { gable } from '../prefabs/catalog/town/kit';
import { socket } from '../prefabs/schema';
import { TIMBER, defineSpacious, hollow, portal, posts, truss } from './kit';

/**
 * Open-fronted forge: two furnaces breathe against the back wall with the quenching trough between
 * them, two anvils stand on a floor wide enough to swing at both, and the smoke has the whole roof
 * to rise into.
 */
export const masterSmithyHall = defineSpacious({
  id: 'master_smithy_hall',
  name: 'Master Smithy Hall',
  footprint: 'M_RECT',
  placement: 'surface',
  category: 'workshop',
  sockets: [socket('S', 9, 'arch')],
  build(b, k) {
    b.slab(rect(0, 0, 18, 12), 0, DRESSED);
    b.slab(rect(2, 2, 16, 11), 0, mix(B.CaveStone, B.Cobble, 0.25, 6));
    b.carve(rect(0, 10, 18, 12), 1, 6);
    b.walls(rect(1, 1, 17, 9), 1, 6, { ...TIMBER, fill: RUBBLE, base: B.Stone, baseRows: 2, windowRows: [4, 5], windowHalf: 0 });
    portal(b, { x: 9, z: 9, out: 'S', half: 4, tall: 5 });
    gable(b, rect(0, 0, 18, 12), 7, { along: 'x', rise: [1, 1, 1, 1, 1, 1], ends: [1, 17], fill: B.WoodPlank, horn: 2 });
    for (const x of [1, 17]) for (const z of [4, 5, 7, 8]) b.set(x, 9, z, B.PaperScreen);

    // ---- twin furnaces: brick breast, white-hot mouth, hood, and a stack through the tiles
    for (const c of [4, 14]) {
      b.fill(c - 1, 1, 2, c + 1, 4, 3, B.Brick);
      b.fill(c, 1, 2, c, 2, 3, B.OvenGlow);
      b.fill(c - 1, 3, 3, c + 1, 3, 3, B.Stone);
      b.set(c, 1, 3, B.IronBlock);
      b.fill(c - 1, 5, 2, c + 1, 5, 2, B.Stone);
      b.fill(c, 5, 2, c, 13, 2, B.Brick);
      b.set(c, 14, 2, B.Stone);
    }
    // ---- quenching trough between them
    b.fill(7, 1, 2, 11, 1, 3, B.Stone);
    b.fill(8, 1, 2, 10, 1, 2, B.Water);
    b.set(7, 2, 2, B.WoodDark);
    b.set(11, 2, 2, B.WoodDark);
    b.fill(7, 3, 2, 11, 3, 2, B.WoodDark); // tool rail over the trough
    b.set(8, 4, 2, B.IronBlock);
    b.set(10, 4, 2, B.IronBlock);
    // Coal bunkers in the corners.
    for (const x of [2, 16]) b.fill(x, 1, 2, x, 2, 4, (_x, y, z) => (y === 2 && z === 2 ? B.IronBlock : B.CaveStone));
    // Fire-stained floor in front of the mouths, iron plate under the anvils.
    for (const c of [4, 14]) b.fill(c - 1, 0, 4, c + 1, 0, 4, B.Brick);
    b.fill(5, 0, 6, 6, 0, 7, B.IronBlock);
    b.fill(12, 0, 6, 13, 0, 7, B.IronBlock);

    // ---- open rafters, lamps
    for (const x of [5, 9, 13]) truss(b, 'z', x, 3, 10, 9);
    k.lamp(9, 6, 9);
    for (const x of [5, 13]) b.set(x, 8, 5, B.Lantern);

    // ---- veranda: posts, ore bins, a rail to hitch the carts to
    posts(b, [[1, 12], [5, 12], [13, 12], [17, 12]], 6, B.WoodDark);
    b.fill(1, 6, 12, 17, 6, 12, B.WoodDark);
    b.set(7, 5, 12, B.Lantern);
    b.set(11, 5, 12, B.Lantern);
    b.fill(7, 6, 12, 11, 6, 12, B.GoldTrim);
    b.fill(1, 1, 10, 3, 1, 10, B.IronOre);
    b.set(2, 2, 10, B.IronOre);
    b.fill(15, 1, 10, 17, 1, 10, B.CaveStone);
    b.set(16, 2, 10, B.CaveStone);
    hollow(b, rect(0, 0, 18, 12));

    k.centre('blacksmith_anvil', 6, 6.875, { tag: 'anvil' });
    k.centre('blacksmith_anvil', 13, 6.875, { tag: 'anvil' });
    k.flush('weapon_rack', 'W', 2, 7.25);
    k.flush('weapon_rack', 'E', 16, 7.25);

    k.room('forge bay', 'vault', rect(2, 2, 16, 8));
    b.spot('anvil', 6, 1, 5);
    b.spot('second anvil', 12, 1, 5);
    b.spot('quenching trough', 9, 1, 4);
    b.spot('veranda', 9, 1, 11);
  },
});
