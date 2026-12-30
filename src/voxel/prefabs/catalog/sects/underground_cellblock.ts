import { BlockId as B } from '../../../blocks';
import { CarveAir, socket } from '../../schema';
import { DRESSED, ROCK, defineBlueprint, mix, rect } from '../../builder';

/** Open iron lattice: see-through, but every gap is one voxel high, so no body fits. */
const BARS = (x: number, y: number, z: number): number => ((x + y + z) % 2 === 0 ? B.Air : B.IronBlock);

/** Dungeon corridor through the rock: four barred cells, the warden's table and a guard bay. */
export const undergroundCellblock = defineBlueprint({
  id: 'underground_cellblock',
  name: 'Underground Cellblock',
  footprint: 'M_RECT',
  height: 9,
  placement: 'underground',
  category: 'underground',
  sockets: [socket('W', 6, 'corridor'), socket('E', 6, 'corridor')],
  build(b) {
    b.fill(0, 0, 0, 18, 8, 12, ROCK);
    b.fill(0, 0, 0, 18, 6, 12, DRESSED);

    // ---- corridor with a barrel vault, crossed in the middle by the warden's and guards' bays
    b.carve(rect(0, 5, 18, 7), 1, 4);
    b.carve(rect(1, 5, 17, 7), 5, 5);
    b.carve(rect(1, 6, 17, 6), 6, 6);
    b.carve(rect(8, 1, 10, 11), 1, 5);
    b.fill(0, 0, 5, 18, 0, 7, mix(B.Cobble, B.CobbleMossy, 0.2, 2));
    b.fill(0, 0, 6, 18, 0, 6, mix(B.PlazaTile, B.Cobble, 0.15, 4));
    b.slab(rect(8, 1, 10, 4), 0, B.WoodPlank);
    b.slab(rect(8, 8, 10, 11), 0, B.Cobble);
    for (const x of [0, 18]) {
      for (const z of [4, 8]) b.column(x, z, 1, 4, B.RoofRidge);
      b.fill(x, 5, 4, x, 5, 8, B.RoofRidge);
      b.set(x, 5, 6, B.IronBlock);
    }
    // Ribs over the corridor either side of the crossing.
    for (const x of [7, 11]) {
      b.set(x, 5, 5, B.Stone);
      b.set(x, 5, 7, B.Stone);
      b.fill(x, 6, 5, x, 6, 7, B.Stone);
      for (const z of [4, 8]) b.column(x, z, 1, 5, B.RoofRidge);
    }

    // ---- four cells: gate two wide, brass lock beside it
    const cell = (n: number, x0: number, north: boolean) => {
      const z0 = north ? 1 : 9, z1 = z0 + 2, front = north ? 4 : 8, back = north ? 1 : 11;
      b.carve(rect(x0, z0, x0 + 5, z1), 1, 4);
      b.slab(rect(x0, z0, x0 + 5, z1), 0, mix(B.CobbleMossy, B.Stone, 0.5, n));
      b.fill(x0, 1, front, x0 + 5, 4, front, BARS);
      // The gate stands in a stone frame; its lock sits in the leaf.
      for (const x of [x0 + 1, x0 + 4]) b.column(x, front, 1, 4, B.Stone);
      b.fill(x0 + 2, 4, front, x0 + 3, 4, front, B.Stone);
      b.set(x0 + 2, 2, front, B.GoldTrim);
      b.fixture(`cell-gate-${n}`, { x: x0 + 2, y: 1, z: front }, { x: x0 + 3, y: 3, z: front });
      // Straw pallet, shackles on the back wall, a grate of light high up.
      b.fill(x0, 1, z0 + 1, x0, 1, north ? z1 : z0, B.Thatch);
      b.set(x0, 1, back, B.Plaster);
      b.column(x0 + 4, back, 3, 4, B.IronBlock);
      b.set(x0 + 2, 4, back, B.SpiritLantern);
      b.spot(`prisoner ${n}`, x0 + 3, 1, z0 + 1, 'locked');
    };
    cell(1, 1, true);
    cell(2, 12, true);
    cell(3, 1, false);
    cell(4, 12, false);
    // No two cells alike: slops bucket, old bones, a half-dug tunnel, a prisoner's painting.
    b.set(6, 1, 1, B.WoodDark);
    b.set(17, 1, 1, B.Plaster);
    b.set(16, 1, 1, B.Plaster);
    b.set(6, 1, 11, B.Dirt);
    b.set(6, 2, 12, B.Dirt);
    b.set(5, 1, 11, B.Dirt);
    b.set(17, 2, 12, B.Vermilion);
    b.set(17, 1, 11, B.WoodDark);

    // ---- warden's bay: table with ledger and lamp, keys on the wall, strongbox
    b.fill(9, 1, 3, 10, 1, 3, B.WoodDark);
    b.set(10, 2, 3, B.Lantern);
    b.set(9, 2, 3, B.PlasterWarm);
    b.set(10, 1, 1, B.IronBlock);
    b.set(10, 2, 1, B.GoldTrim);
    b.fill(8, 3, 0, 10, 3, 0, B.WoodDark);
    b.set(9, 3, 0, B.GoldTrim);
    b.set(8, 1, 1, B.Crate);
    b.set(9, 5, 2, B.Lantern);
    // ---- guards' bay: brazier for the irons, weapon rack
    b.set(9, 1, 10, B.IronBlock);
    b.set(9, 2, 10, B.OvenGlow);
    b.fill(8, 1, 11, 10, 1, 11, B.WoodDark);
    b.set(8, 2, 11, B.IronBlock);
    b.set(8, 3, 11, B.IronBlock);
    b.set(10, 2, 11, B.TrainingPost);
    b.set(10, 3, 11, B.IronBlock);
    // ---- corridor lamps on short chains
    for (const x of [4, 14]) {
      b.set(x, 6, 6, B.IronBlock);
      b.set(x, 5, 6, B.Lantern);
    }
    b.set(9, 6, 6, CarveAir);

    b.spot('corridor', 5, 1, 6);
    b.spot('warden', 9, 1, 2);
    b.spot('guard bay', 9, 1, 9);
  },
});
