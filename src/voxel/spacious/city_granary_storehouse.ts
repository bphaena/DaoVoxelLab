import { BlockId as B } from '../blocks';
import { DRESSED, mix, rect } from '../prefabs/builder';
import { socket } from '../prefabs/schema';
import { TIMBER, defineSpacious, hollow, portal, truss } from './kit';

/** Feet height on the dry floor, one step above the street. */
const F = 2;

/**
 * City storehouse you can drive a cart straight through: loading doors seven wide on both fronts,
 * a clear lane between them, grain bins down one side and goods down the other. The floor is
 * raised off the damp on stone sleepers and the vault breathes through louvres.
 */
export const cityGranaryStorehouse = defineSpacious({
  id: 'city_granary_storehouse',
  name: 'City Granary & Storehouse',
  footprint: 'M_RECT',
  placement: 'surface',
  category: 'workshop',
  sockets: [socket('S', 9, 'arch'), socket('N', 9, 'arch')],
  build(b, k) {
    b.slab(rect(0, 0, 18, 12), 0, DRESSED);
    b.fill(5, 0, 11, 13, 0, 12, mix(B.Cobble, B.PlazaTile, 0.3, 2));
    b.carve(rect(0, 11, 18, 12), 1, 8);
    b.carve(rect(0, 0, 18, 1), 1, 8);
    const shell = rect(1, 2, 17, 10);
    // Stone sleepers with the dark gap between them, boards on top.
    b.slab(shell, 1, B.WoodPlank);
    b.ring(shell, 1, (x, _y, z) => ((x + z) % 2 ? B.Stone : B.WoodDark));
    b.walls(shell, F, 9, { ...TIMBER, fill: B.PlasterWarm, base: B.WoodDark, windowRows: [7], windowHalf: 1, window: B.PaperScreen });
    b.roof(rect(0, 0, 18, 12), 10, { rise: [0, 1, 1, 1, 1, 1], horn: 2, lantern: null });
    b.meetRoof(shell, 9);
    portal(b, { x: 9, z: 10, y: F, out: 'S', half: 3, tall: 5, plaque: true });
    portal(b, { x: 9, z: 2, y: F, out: 'N', half: 3, tall: 5 });
    b.fill(6, 1, 10, 12, 1, 10, B.Stone);
    b.fill(6, 1, 2, 12, 1, 2, B.Stone);
    // Doors folded back against the front wall.
    for (const x of [3, 4, 14, 15]) b.fill(x, 1, 11, x, F + 4, 11, (_x, y) => (y === F + 1 || y === F + 3 ? B.IronBlock : B.WoodDark));

    // ---- hoist beam over the street door
    b.fill(9, 8, 11, 9, 8, 12, B.WoodDark);
    b.set(9, 7, 12, B.IronBlock);
    for (const x of [5, 13]) b.set(x, 6, 11, B.Lantern);
    for (const x of [5, 13]) b.set(x, 6, 1, B.Lantern);

    // ---- grain bins (west): three deep-filled boxes with a tally post each
    b.fill(2, F, 3, 3, F, 9, B.WoodDark);
    for (const z0 of [3, 5, 8]) b.fill(2, F, z0, 2, F + 1, z0 + 1, B.Thatch);
    b.column(2, 3, F, F + 2, B.Thatch);
    for (const z of [4, 7]) b.column(3, z, F, F + 2, B.WoodDark);
    for (const z of [3, 6, 8]) b.set(3, F, z, B.Plaster);
    for (const z of [3, 5, 8]) b.set(2, F + 2, z, B.Thatch);
    // ---- goods (east): crates in stacks, bales on top
    b.set(16, F + 2, 4, B.Plaster);
    b.set(15, F + 1, 4, B.PlasterWarm);
    b.set(15, F, 4, B.Crate);
    for (const [x, y, z] of [[16, 0, 3], [16, 1, 3], [16, 2, 3], [15, 0, 3], [15, 1, 3], [16, 0, 4], [16, 1, 4]]) b.set(x, F + y, z, B.Crate);
    // ---- cart lane marked in the boards
    for (const x of [6, 12]) b.fill(x, 1, 2, x, 1, 10, B.WoodDark);

    for (const x of [5, 9, 13]) truss(b, 'z', x, 3, 9, 11);
    for (const z of [4, 7]) k.lamp(9, z, 11);
    for (const [x, z] of [[5, 4], [5, 8], [13, 4], [13, 8]]) b.set(x, 10, z, B.Lantern);
    hollow(b, rect(2, 3, 16, 9), F);

    k.flush('crate_and_barrel_stack', 'E', 16, 8.625, { y: F });

    k.room('warehouse', 'vault', rect(2, 3, 16, 9), F);
    b.spot('storekeeper', 10, F, 5);
    b.spot('grain bins', 5, F, 6);
    b.spot('goods', 13, F, 6);
    b.spot('loading step', 9, 1, 11);
  },
});
