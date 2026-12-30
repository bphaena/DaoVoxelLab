import { BlockId as B } from '../../blocks';
import { hash, rect } from '../../prefabs/builder';
import { defineSetPiece, entry } from '../builder';
import { KERB, PAVED, blob, boulder, oldStone, vine, withLanes } from '../kit';

const DECK = 10, CX = 13;
const OLD = oldStone(0, 9);
/** Underside of the vault at `dx` from the middle of the road. */
const VAULT = [8, 8, 7, 6];

/** A dynasty old and still collecting: road arch, toll room in its west pier, and a bridge of battlements overhead. */
export const ancientTollGateBridge = defineSetPiece({
  id: 'ancient_toll_gate_bridge',
  name: 'Ancient Toll Gate Bridge',
  family: 'roadside',
  category: 'defense',
  footprint: 'L_RECT',
  height: 27,
  biomes: ['roadside', 'mountain', 'highland'],
  entries: [entry('S', CX, { width: 7, height: 5, carts: true }), entry('N', CX, { width: 7, height: 5, carts: true })],
  build(b) {
    b.apron(withLanes(blob(CX, 8, 13.4, 7.6, 4, 0.04, 4), [9, 0, 17, 16], [23, 1, 26, 6]), PAVED, KERB);
    b.fill(CX - 3, 0, 0, CX + 3, 0, 16, (x, y, z) => (Math.abs(x - CX) === 2 ? B.Dirt : PAVED(x, y, z)));

    // ---- two battered piers and the vault between them
    for (const [x0, x1] of [[2, 9], [17, 24]] as const) {
      b.fill(x0 - 1, 1, 3, x1, 1, 13, OLD);
      b.fill(x0 - 1, 2, 4, x1, 2, 12, OLD);
      b.fill(x0, 1, 4, x1, DECK - 1, 12, OLD);
    }
    for (let dx = -3; dx <= 3; dx++) b.fill(CX + dx, VAULT[Math.abs(dx)], 4, CX + dx, DECK - 1, 12, OLD);
    b.carve(rect(10, 3, 16, 13), 1, 5);
    // Pale voussoirs on both faces, a carved keystone.
    for (const z of [4, 12]) {
      for (const x of [9, 17]) b.column(x, z, 1, 6, (_x, y) => (y % 2 ? B.PlazaTile : B.Stone));
      for (const [dx, y] of [[3, 6], [2, 7], [1, 8], [0, 8]]) for (const s of [-1, 1]) b.set(CX + s * dx, y, z, dx % 2 ? B.PlazaTile : B.Stone);
      for (const s of [-1, 1]) b.set(CX + s * 3, 7, z, B.PlazaTile);
      b.fill(CX - 1, 9, z, CX + 1, 9, z, B.RoofRidge);
      b.set(CX, 9, z, B.GoldTrim);
    }
    // Pilasters give the long faces some shadow.
    for (const x of [2, 24]) for (const z of [3, 13]) b.column(x, z, 1, DECK - 1, OLD);
    for (const x of [6, 20]) b.column(x, 13, 1, DECK - 1, OLD);

    // Stepped buttresses do the same for the ends.
    for (const z of [6, 10]) {
      b.column(1, z, 1, 7, OLD);
      b.column(25, z, 1, 7, OLD);
      b.column(26, z, 1, 3, OLD);
    }

    // ---- the bridge: deck, corbelled cornice, broken battlements
    b.fill(1, DECK, 3, 25, DECK, 13, (x, y, z) => (x === 1 || x === 25 || z === 3 || z === 13 ? B.Stone : PAVED(x, y, z)));
    const parapet = rect(1, 3, 25, 13);
    b.ring(parapet, DECK + 1, OLD);
    b.ring(parapet, DECK + 2, (x, y, z) => {
      const along = z === 3 || z === 13 ? x : z;
      return along % 4 < 2 && hash(x >> 2, y, z >> 2, 401) > 0.16 ? OLD(x, y, z) : B.Air;
    });

    // ---- stair climbing the back of the east pier
    for (let x = 26; x >= 17; x--) {
      const top = 27 - x;
      b.fill(x, 1, 1, x, top, 2, OLD);
      if (x < 25) b.set(x, top + 1, 0, OLD);
      b.set(x, 1, 0, OLD);
      if (x < 25) b.fill(x, 1, 0, x, top, 0, OLD);
    }
    b.fill(17, DECK + 1, 3, 18, DECK + 2, 3, B.Air);
    b.fill(17, DECK, 1, 17, DECK, 2, OLD);
    b.fill(16, 6, 1, 16, DECK + 1, 2, OLD); // end wall, corbelled off the vault
    b.fill(16, DECK, 3, 16, DECK, 3, B.Stone);

    // ---- gatehouse on the crown: open colonnade under a swept roof
    const hall = rect(8, 5, 18, 11), H0 = DECK + 1;
    for (const x of [8, 11, 15, 18]) for (const z of [5, 11]) b.column(x, z, H0, H0 + 4, (_x, y) => (y === H0 ? B.Stone : B.Vermilion));
    for (const x of [8, 18]) b.column(x, 8, H0, H0 + 4, (_x, y) => (y === H0 ? B.Stone : B.Vermilion));
    b.ring(hall, H0 + 4, B.WoodDark);
    for (const z of [5, 11]) b.set(CX, H0 + 4, z, B.GoldTrim);
    b.roof(rect(6, 3, 20, 13), H0 + 5, { rise: [0, 1, 0, 1, 1], horn: 2 });
    b.fill(9, H0 + 4, 8, 17, H0 + 4, 8, B.WoodDark);
    b.set(CX, H0 + 3, 8, B.Lantern);
    // Alarm drum and arms for the watch.
    b.prop('weapon_rack', 20, H0, 11);
    b.prop('crate_and_barrel_stack', 3, H0, 5);

    // ---- toll room in the west pier: one door on the road, one slit to the south
    b.carve(rect(3, 6, 8, 10), 1, 4);
    b.slab(rect(3, 6, 8, 10), 0, B.WoodPlank);
    b.carve(rect(9, 7, 9, 9), 1, 4);
    for (const z of [6, 10]) b.column(9, z, 1, 5, B.WoodDark);
    b.fill(9, 5, 7, 9, 5, 9, B.WoodDark);
    b.set(9, 5, 8, B.GoldTrim);
    b.fill(5, 3, 11, 5, 3, 12, B.Air);
    b.set(3, 4, 8, B.Lantern);
    b.prop('magistrate_desk', 5, 1, 7, 1);
    b.prop('treasury_chest', 3, 1, 6, 0);
    b.prop('scroll_bookshelf', 3, 1, 8, 1);

    // ---- the toll: a striped boom swung up against the pier, banners, lamps at the mouth
    b.column(9, 14, 1, 7, (_x, y) => (y === 1 ? B.IronBlock : y % 2 ? B.Plaster : B.Vermilion));
    b.set(8, 1, 14, B.Cobble);
    b.set(8, 2, 14, B.IronBlock);
    b.fixture('toll-boom', { x: 9, y: 1, z: 14 }, { x: 9, y: 7, z: 14 });
    for (const x of [4, 22]) {
      b.fill(x - 1, 9, 13, x + 1, 9, 13, B.WoodDark);
      b.fill(x - 1, 5, 13, x + 1, 8, 13, B.Vermilion);
      b.set(x, 7, 13, B.GoldTrim);
      b.set(x, 4, 13, B.Vermilion);
    }
    for (const [z, d] of [[4, -1], [12, 1]] as const) for (const x of [9, 17]) {
      b.set(x, 5, z + d, B.WoodDark);
      b.set(x, 4, z + d, B.Lantern);
    }
    b.prop('notice_board_prop', 18, 1, 14, 0);

    // ---- age: moss creeping down from the deck, a corner shaken loose
    for (let x = 1; x <= 25; x++) for (const z of [2, 14]) if (hash(x, 3, z, 403) < 0.3 && (x < 7 || x > 19)) vine(b, x, DECK, z, 2 + Math.floor(hash(x, 4, z, 405) * 5));
    for (let z = 3; z <= 13; z++) if (hash(0, 3, z, 403) < 0.45) vine(b, 0, DECK, z, 3 + Math.floor(hash(0, 4, z, 405) * 5));
    boulder(b, 1.5, 0.4, 14.5, 1.9, 1.5, 1.4, 407, OLD);
    b.dropLoose();

    b.enemy('toll keeper', 'bandit', 8, 1, 8);
    b.enemy('parapet south', 'bandit_archer', 10, H0, 12);
    b.enemy('parapet north', 'bandit_archer', 14, H0, 4);
    b.enemy('road guard', 'bandit', 15, 1, 14);
    b.boss('gatehouse', 'bandit_chief', CX, H0, 9);
    b.loot('toll chest', 'rare', 5, 1, 6);
    b.loot('watch stores', 'common', 4, H0, 8);
    b.hitch('checkpoint south', CX, 13, 'N');
    b.hitch('checkpoint north', CX, 3, 'S');
    b.spot('checkpoint', CX, 1, 8);
  },
});
