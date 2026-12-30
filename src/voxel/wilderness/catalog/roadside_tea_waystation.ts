import { BlockId as B } from '../../blocks';
import { rect } from '../../prefabs/builder';
import { banner } from '../../prefabs/catalog/town/kit';
import { getProp } from '../../props/catalog';
import { hangingY } from '../../props/placement';
import { defineSetPiece, entry } from '../builder';
import { KERB, PAVED, bamboo, blob, cherry, withLanes } from '../kit';

/** A day's walk from anywhere: tea under a curved roof, water and a rail for the oxen, and a lit milepost to find it by. */
export const roadsideTeaWaystation = defineSetPiece({
  id: 'roadside_tea_waystation',
  name: 'Roadside Tea Waystation',
  family: 'roadside',
  category: 'civic',
  footprint: 'L_RECT',
  height: 18,
  biomes: ['roadside'],
  // Carts pull through from either end; walkers step in from the road.
  entries: [entry('W', 14, { width: 5, height: 5, carts: true }), entry('E', 14, { width: 5, height: 5, carts: true }), entry('S', 8)],
  build(b) {
    b.apron(withLanes(blob(13, 8, 13.4, 8.4, 5, 0.04, 3), [0, 12, 26, 16]), PAVED, KERB);
    // Wheel-worn road shoulder along the front.
    b.fill(0, 0, 12, 26, 0, 16, (x, y, z) => (z === 13 || z === 15 ? B.Dirt : PAVED(x, y, z)));

    // ================================================================ pavilion
    const floor = rect(2, 1, 14, 10), TOP = 7;
    b.slab(floor, 1, B.WoodPlank);
    b.ring(floor, 1, B.Stone);
    for (const x of [3, 8, 13]) for (const z of [2, 9]) {
      if (x === 8 && z === 9) continue; // a clear 9-wide front
      b.column(x, z, 1, TOP - 1, (_x, y) => (y === 1 ? B.Stone : B.Vermilion));
    }
    for (const x of [3, 13]) b.column(x, 5, 1, TOP - 1, (_x, y) => (y === 1 ? B.Stone : B.Vermilion));
    b.ring(rect(3, 2, 13, 9), TOP - 1, B.WoodDark);
    // Brackets under the front beam.
    for (const [x, d] of [[3, 1], [13, -1]]) b.set(x + d, TOP - 2, 9, B.WoodDark);
    b.set(8, TOP - 1, 9, B.GoldTrim);
    // Waist-high rails, screens at the back against the wind.
    for (const x of [3, 13]) for (const z of [3, 4, 6, 7, 8]) b.set(x, 2, z, B.WoodDark);
    b.fill(4, 2, 2, 12, 2, 2, B.WoodDark);
    for (const [x0, x1] of [[4, 7], [9, 12]]) b.fill(x0, 3, 2, x1, 5, 2, (x, y) => (y === 4 && (x === x0 + 1 || x === x1 - 1) ? B.PaperScreen : B.WoodPlank));
    b.roof(rect(1, 0, 15, 11), TOP, { rise: [0, 1, 0, 1, 1], horn: 2, tile: B.RoofSlate });
    // Tea, stove, wine.
    b.prop('tea_table_set', 4, 2, 6);
    b.prop('tea_table_set', 10, 2, 6);
    b.prop('steaming_hearth_pot', 4, 2, 3);
    b.prop('wine_jar_rack', 9, 2, 3);
    const hung = getProp('hanging_paper_lantern');
    for (const x of [4, 11]) b.prop('hanging_paper_lantern', x, hangingY(hung, TOP), 10);
    b.fire('tea stove', 5, 2, 3);
    // Tea flag at the corner post.
    banner(b, 1, 11, -1, 7, B.PlasterWarm, B.Vermilion, 4);

    // ================================================================ wagon yard
    // Trough with the rail over it: the oxen drink where they are tied.
    b.fill(17, 1, 4, 24, 1, 5, B.Stone);
    b.fill(18, 1, 5, 23, 1, 5, B.Water);
    b.fill(18, 1, 4, 23, 1, 4, B.CobbleMossy);
    for (const x of [17, 24]) b.column(x, 5, 1, 3, B.PineTrunk);
    b.fill(17, 3, 5, 24, 3, 5, B.WoodDark);
    for (const x of [17, 24]) b.set(x, 4, 5, B.TrainingPost);
    for (const x of [19, 22]) b.set(x, 2, 4, B.PineTrunk);
    b.fill(19, 3, 4, 22, 3, 4, B.WoodDark);
    // Hay and freight by the back fence.
    b.fill(22, 1, 2, 24, 1, 3, B.Thatch);
    b.fill(23, 2, 2, 24, 2, 2, B.Thatch);
    b.prop('crate_and_barrel_stack', 18, 1, 2);
    b.prop('notice_board_prop', 16, 1, 10);

    // ---- lantern milepost: the one light on this stretch of road
    b.fill(24, 1, 10, 26, 1, 11, KERB);
    b.fill(25, 1, 10, 25, 6, 10, B.Stone);
    for (const y of [3, 5]) b.set(25, y, 10, B.PlazaTile);
    b.set(25, 4, 11, B.WoodPlank); // distance board
    b.fill(24, 7, 9, 26, 7, 11, B.RoofRidge);
    b.set(25, 7, 10, B.WoodDark);
    b.column(25, 10, 8, 9, B.Lantern);
    for (const [x, z] of [[24, 9], [26, 9], [24, 11], [26, 11]]) b.column(x, z, 8, 9, B.WoodDark);
    b.fill(24, 10, 9, 26, 10, 11, B.RoofSlate);
    b.set(25, 11, 10, B.GoldTrim);

    cherry(b, 20, 1, 6, [1, 0], 383);
    bamboo(b, [[16, 1], [17, 0], [0, 3], [0, 5], [1, 2], [16, 3]], 7, 385);

    b.enemy('road west', 'bandit', 3, 1, 14);
    b.enemy('road east', 'bandit', 23, 1, 14);
    b.enemy('behind the hay', 'bandit', 21, 1, 3);
    b.loot('traveller\'s freight', 'common', 19, 1, 1);
    b.loot('tea counter', 'common', 8, 2, 4);
    b.hitch('west hitch', 19, 8, 'N');
    b.hitch('east hitch', 23, 8, 'N');
    b.spot('tea house', 8, 2, 7);
    b.spot('keeper', 7, 2, 3);
  },
});
