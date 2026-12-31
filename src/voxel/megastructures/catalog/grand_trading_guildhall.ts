import { BlockId as B } from '../../blocks';
import { CarveAir, socket } from '../../prefabs/schema';
import { DRESSED } from '../../prefabs/builder';
import { defineMega, grow, rect } from '../builder';
import { flags, mural } from './kit';

const W = 39, D = 27, MX = 19;
/** Upper floor layer. */
const UP = 8, U = UP + 1;

/** A strung cash coin: round, with the square hole. */
const COIN = [
  '..GGG..',
  '.GGGGG.',
  'GGVVVGG',
  'GGVVVGG',
  'GGVVVGG',
  '.GGGGG.',
  '..GGG..',
];

/**
 * Merchants' exchange. Two caravan halls run right through the building from south to north, wide
 * and high enough for an ox-cart; between them the ledger hall rises to the roof. Tea rooms with
 * overhanging balconies sit over the caravans, joined by a bridge across the treasury vault.
 */
export const grandTradingGuildhall = defineMega({
  id: 'grand_trading_guildhall',
  name: 'Grand Trading Guildhall',
  size: { x: W, y: 32, z: D },
  placement: 'surface',
  category: 'civic',
  sockets: [socket('N', 6, 'arch'), socket('S', 6, 'arch'), socket('S', MX, 'arch'), socket('N', W - 7, 'arch'), socket('S', W - 7, 'arch')],
  build(b) {
    const hall = rect(10, 4, 28, 22);
    b.slab(rect(0, 0, W - 1, D - 1), 0, flags(B.PlazaTile, B.Stone, 6, MX, 13));

    // ---- ledger hall, floor to rafters
    b.facade(hall, 1, 16, { bay: 6, dado: 3 });
    b.slab(grow(hall, -1), 0, flags(B.WoodPlank, B.WoodDark, 4, MX, 13));

    // ---- caravan halls below, tea rooms above
    b.mirrorX((m) => {
      const x0 = Math.min(m(2), m(10)), x1 = Math.max(m(2), m(10));
      const low = rect(x0, 3, x1, 23);
      b.carve(grow(low, -1), 1, UP - 1);
      b.ring(low, 1, B.Stone);
      for (let y = 2; y <= 7; y++) b.ring(low, y, (x, _y, z) => (((x === x0 || x === x1) && (z - 3) % 5 === 0) || y === 7 ? B.Stone : B.Brick));
      b.fill(x0 + 1, 0, 0, x1 - 1, 0, D - 1, (x, _y, z) => (Math.abs(x - m(6)) === 2 ? B.Stone : z % 4 === 0 ? B.Stone : B.Cobble)); // wheel tracks
      for (const z of [3, 23]) {
        b.fill(x0 + 1, 1, z, x1 - 1, 5, z, CarveAir);
        b.fill(x0 + 2, 6, z, x1 - 2, 6, z, CarveAir);
        for (const x of [x0, x1]) b.column(x, z, 1, 7, B.Stone);
        b.fill(m(6) - 1, 7, z, m(6) + 1, 7, z, B.GoldTrim); // keystone
        const o = z === 3 ? -1 : 1;
        for (const x of [x0, x1]) b.set(x, 4, z + o, B.Lantern);
        for (const x of [x0, x1]) b.set(x, 5, z + o, B.WoodDark);
      }
      // Upper floor, jettied out over the street on brackets.
      const jetty = rect(Math.min(m(0), m(10)), 1, Math.max(m(0), m(10)), 25);
      b.slab(jetty, UP, B.WoodPlank);
      b.ring(jetty, UP, B.WoodDark);
      b.brackets(low, 6);
      const room = rect(x0, 3, x1, 23);
      b.facade(room, U, 13, { bay: 4, dado: 1 });
      b.balustrade(jetty, U, (x, z) => x === m(10) || false, B.Vermilion, B.GoldTrim, 3);
      // Open to the ledger hall between posts.
      b.fill(m(10), U, 5, m(10), 12, 21, CarveAir);
      for (const z of [5, 9, 13, 17, 21]) b.column(m(10), z, U, 12, B.Vermilion);
      b.fill(m(10), U, 11, m(10), U, 21, (_x, _y, z) => (z % 4 === 1 ? B.Vermilion : B.WoodDark));
      b.fill(m(10), 13, 4, m(10), 13, 22, B.GoldTrim);
      // Doors to the balcony, street side and both ends.
      for (let h = 0; h < 4; h++) for (let t = -1; t <= 1; t++) {
        for (const z of [3, 23]) b.set(m(6) + t, U + h, z, CarveAir);
        for (const z of [8, 18]) b.set(m(2), U + h, z + t, CarveAir);
      }
      b.grandRoof(rect(Math.min(m(0), m(12)), 0, Math.max(m(0), m(12)), D - 1), 14, { rise: [0, 1, 0, 1, 1, 1], gable: 3, sweep: 3, axis: 'z', lantern: B.Lantern, lining: rect(x0 + 1, 4, x1 - 1, 22), gablePaint: B.PlasterWarm, ridge: 'small' });
      // Way through from the carts to the ledgers.
      for (let h = 0; h < 4; h++) for (let t = -1; t <= 1; t++) b.set(m(10), 1 + h, 19 + t, CarveAir);
    });
    // The hall's own room again: the wings' roofs reach over its walls.
    b.carve(grow(hall, -1), 1, 16);
    for (const x of [hall.x0, hall.x1]) for (let z = 4; z <= 22; z++) for (let y = 14; y <= 16; y++) b.set(x, y, z, y === 16 ? B.WoodDark : z % 3 === 1 ? B.Vermilion : B.PlasterWarm);
    b.brackets(rect(hall.x0, hall.z0, hall.x1, hall.z1), 15);
    b.grandRoof(rect(7, 2, W - 8, 24), 17, { rise: [0, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1], gable: 5, sweep: 3, axis: 'x', lantern: B.Lantern, lining: grow(hall, -1) });

    // ---- treasury vault at the back, the bridge over it
    const vault = rect(13, 4, 25, 9);
    b.fill(vault.x0, 1, vault.z0, vault.x1, 7, vault.z1, DRESSED);
    b.carve(grow(vault, -1), 1, 7);
    b.slab(grow(vault, -1), 0, B.IronBlock);
    b.fill(11, UP, 5, 27, UP, 9, B.WoodPlank);
    b.fill(11, UP, 9, 27, UP, 9, B.WoodDark);
    for (const x of [vault.x0, MX - 3, MX + 3, vault.x1]) b.column(x, 9, 1, 7, B.IronBlock);
    b.fill(vault.x0, 7, 9, vault.x1, 7, 9, B.GoldTrim);
    b.fill(MX - 1, 1, 9, MX + 1, 4, 9, B.IronBlock);
    b.set(MX, 2, 9, B.GoldTrim);
    for (const s of [-2, 2]) b.column(MX + s, 9, 1, 5, B.GoldTrim);
    b.fill(MX - 2, 5, 9, MX + 2, 5, 9, B.GoldTrim);
    b.fixture('vault-door', { x: MX - 1, y: 1, z: 9 }, { x: MX + 1, y: 4, z: 9 });
    b.balustrade(rect(13, 5, 25, 9), U, (_x, z) => z !== 9, B.Vermilion, B.GoldTrim, 3);
    for (let y = 1; y <= 7; y++) for (const [x, z] of [[14, 5], [24, 5]]) if (y <= 2) b.set(x, y, z, B.GoldTrim);
    b.set(14, 5, 5, B.Lantern);
    b.set(24, 5, 5, B.Lantern);
    // Great coin on the back wall, over the bridge.
    b.fill(MX - 4, U, 4, MX + 4, 16, 4, B.Vermilion);
    mural(b, MX, 9, 4, COIN, { G: B.GoldTrim, V: B.WoodDark });
    // ---- stairs up both sides of the vault
    b.mirrorX((m) => {
      const x0 = Math.min(m(11), m(12)), x1 = Math.max(m(11), m(12));
      for (let i = 0; i < 8; i++) {
        b.fill(x0, 1, 17 - i, x1, 1 + i, 17 - i, B.WoodPlank);
        b.fill(x0, 2 + i, 17 - i, x1, 5 + i, 17 - i, CarveAir);
      }
    });

    // ---- front: great door under a balcony that joins the two wings
    b.fill(11, UP, 23, 27, UP, 25, B.WoodPlank);
    b.fill(11, UP, 25, 27, UP, 25, B.WoodDark);
    b.mirrorX((m) => {
      for (const x of [10, 14]) b.pillar(m(x), 25, 1, 7);
      for (const z of [23, 24]) b.set(m(10), U, z, CarveAir);
      b.set(m(10), U, 25, B.Vermilion);
    });
    for (let x = 10; x <= 28; x++) {
      b.set(x, U, 25, B.Vermilion);
      if ((x - MX) % 3 === 0) b.set(x, U + 1, 25, B.GoldTrim);
    }
    b.grandDoor('exchange door', 'S', MX, 1, hall.z1, 5, 6);
    for (const [id, x] of [['west caravan arch', 6], ['east caravan arch', W - 7]] as const) {
      b.entrance(`${id} south`, 'S', x, 1, 23, 7, 5);
      b.entrance(`${id} north`, 'N', x, 1, 3, 7, 5);
    }

    // ---- light
    b.fill(11, 16, 14, 27, 16, 14, B.WoodDark);
    for (const x of [15, MX, 23]) b.hangLantern(x, 16, 16, 14);
    b.mirrorX((m) => {
      b.set(m(13), 6, 10, B.Lantern); // either side of the vault door
      for (const z of [8, 18]) b.set(m(3), 6, z, B.Lantern);
      for (const z of [8, 18]) {
        let y = 14;
        while (!b.grid.isBlock(m(6), y, z)) y++;
        b.hangLantern(m(6), y, 13, z);
      }
    });

    // ---- furniture
    b.place('magistrate_desk', MX + 0.5, 1, 12, 0, { tag: 'ledger_desk' });
    b.placePair('scroll_bookshelf', 14.5, 1, 10.5);
    b.placePair('crate_and_barrel_stack', 13.5, 1, 20.5);
    b.place('notice_board_prop', 12.75, 1, 24, 0, { tag: 'price_board' });
    for (const x of [16, 23]) b.place('treasury_chest', x, 1, 6, 0, { variant: 'open' });
    b.place('treasury_chest', MX + 0.5, 1, 6);
    b.placePair('tea_table_set', 6.5, U, 13);
    b.placePair('tea_table_set', 6.5, U, 21);
    b.placePair('wine_jar_rack', 6.5, U, 5, 0);
    b.placePair('bonsai_stand', 14, U, 24);
    b.placePair('privacy_screen', 5.5, U, 16.5);

    b.hall('ledger hall', 13, 1, 13, 25, 13, 21);
    b.hall('west caravan hall', 3, 1, 3, 9, 5, 23);
    b.hall('east caravan hall', W - 10, 1, 3, W - 4, 5, 23);
    b.spot('ledger desk', MX, 1, 14);
    b.spot('west loading bay', 6, 1, 13);
    b.spot('east loading bay', W - 7, 1, 13);
    b.spot('bridge', MX, U, 7);
    b.spot('west tea room', 8, U, 10);
    b.spot('east tea room', W - 9, U, 10);
    b.spot('treasury', MX, 1, 7, 'locked');
    b.landing('front tea balcony', MX, U, 24);
    b.landing('west tea balcony', 1, U, 13);
    b.landing('east tea balcony', W - 2, U, 13);
  },
});
