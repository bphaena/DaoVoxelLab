import { BlockId as B } from '../../blocks';
import { socket } from '../../prefabs/schema';
import { defineMega, grow, rect } from '../builder';
import { DRAGON_FACE, flags, guardian, mural } from './kit';

const W = 45, D = 31, MX = 22;
/** Top layer of the upper terrace and of the hall floor: feet stand at FLOOR + 1. */
const FLOOR = 4, F = FLOOR + 1;

/**
 * The Emperor's audience hall: a double-eaved golden roof on a two-tier marble terrace. The nave
 * is open from the floor to the rafters; galleries look down on it from both ends.
 */
export const imperialThronePalace = defineMega({
  id: 'imperial_throne_palace',
  name: 'Imperial Throne Palace',
  size: { x: W, y: 36, z: D },
  placement: 'surface',
  category: 'palace',
  sockets: [socket('S', MX, 'arch'), socket('W', 12, 'corridor', F), socket('E', 12, 'corridor', F)],
  build(b) {
    const outer = rect(5, 3, 39, 21), crown = rect(10, 5, 34, 19);

    // ---- plaza and two marble terraces
    b.slab(rect(0, 0, W - 1, D - 1), 0, flags(B.PlazaTile, B.Stone, 5, MX, 29));
    b.terrace(rect(0, 0, W - 1, 26), 1, 2, B.Plaster, B.PlazaTile);
    b.terrace(rect(2, 0, W - 3, 24), 3, FLOOR, B.Plaster, B.PlazaTile);
    for (const r of [rect(0, 0, W - 1, 26), rect(2, 0, W - 3, 24)]) b.ring(r, r.x0 ? 3 : 1, B.Stone);
    b.mirrorX((m) => {
      b.fill(m(0), 1, 10, m(1), FLOOR, 14, B.Plaster); // causeway to the side wing
      b.fill(m(0), FLOOR, 11, m(4), FLOOR, 13, B.PlazaTile);
    });
    const stairGap = (x: number) => Math.abs(x - MX) <= 7;
    b.balustrade(rect(2, 0, W - 3, 24), F, (x, z) => (z === 24 && stairGap(x)) || ((x === 2 || x === W - 3) && z >= 10 && z <= 14));
    b.balustrade(rect(0, 0, W - 1, 26), 3, (x, z) => (z === 26 && stairGap(x)) || ((x === 0 || x === W - 1) && z >= 10 && z <= 14));
    b.mirrorX((m) => { for (const z of [10, 14]) b.fill(m(0), F, z, m(1), F, z, B.Plaster); });

    // ---- grand stair with the carved spirit path up the middle
    b.stairsNorth(MX - 6, MX + 6, 28, 1, 4, B.Stone);
    for (let i = 0; i < 4; i++) {
      for (const s of [-2, 2]) b.set(MX + s, 1 + i, 28 - i, B.GoldTrim);
      for (let t = -1; t <= 1; t++) b.set(MX + t, 1 + i, 28 - i, (t + i) % 2 ? B.Plaster : B.Vermilion);
    }
    b.fill(MX - 1, 0, 29, MX + 1, 0, 30, B.Vermilion);
    b.mirrorX((m) => {
      guardian(b, m(11), 1, 28);
      b.lanternPost(m(3), 1, 29);
    });

    // ---- hall walls, then the clerestory standing on the inner colonnade
    b.facade(outer, F, 12, { bay: 5, dado: 2 });
    b.slab(grow(outer, -1), FLOOR, flags(B.PlazaTile, B.Stone, 4, MX, 12));
    b.facade(crown, 13, 21, { bay: 5, dado: 1 });
    for (const z of [crown.z0, crown.z1]) for (const x of [10, 15, 19, 25, 29, 34]) b.pillar(x, z, F, 12);
    for (const x of [crown.x0, crown.x1]) for (const z of [10, 14]) b.pillar(x, z, F, 12);

    // ---- portico
    b.mirrorX((m) => {
      for (const x of [4, 9, 13, 18]) {
        b.fill(m(x), F, 23, m(x), 12, 23, B.Vermilion);
        b.set(m(x), F, 23, B.Stone);
        b.set(m(x), 11, 23, B.GoldTrim);
      }
    });
    b.fill(3, 12, 23, W - 4, 12, 23, (x) => (Math.abs(x - MX) % 3 === 0 ? B.GoldTrim : B.WoodDark));

    // ---- roofs
    b.brackets(outer, 12);
    b.grandRoof(rect(1, 0, W - 2, 24), 13, { rise: [0, 1, 0, 1, 1], steps: 5, hole: crown, sweep: 3, lantern: B.Lantern });
    b.brackets(crown, 20);
    b.grandRoof(rect(6, 2, W - 7, 22), 22, { rise: [0, 1, 0, 1, 1, 1, 0, 1, 1, 1], gable: 5, sweep: 3, lantern: B.Lantern, lining: grow(crown, -1) });

    // ---- doors
    b.grandDoor('great door', 'S', MX, F, outer.z1, 5, 6);
    b.grandDoor('west wing door', 'W', outer.x0, F, 12, 3, 4, { light: null, plaque: false });
    b.grandDoor('east wing door', 'E', outer.x1, F, 12, 3, 4, { light: null, plaque: false });

    // ---- galleries at both ends, each with its own stair along the front wall
    b.mirrorX((m) => {
      b.fill(m(6), 10, 4, m(10), 10, 20, B.WoodPlank);
      b.fill(m(10), 10, 5, m(10), 10, 19, B.WoodDark);
      for (const z of [5, 10, 14, 19]) b.fill(m(10), F, z, m(10), 12, z, (_x, y) => (y === F ? B.Stone : y === 11 ? B.GoldTrim : B.Vermilion));
      b.fill(m(10), 13, 6, m(10), 14, 18, (_x, _y, z) => (z === 10 || z === 14 ? B.Vermilion : B.Air)); // look down over the rail
      b.fill(m(10), 15, 6, m(10), 15, 18, B.WoodDark);
      for (let z = 4; z <= 20; z++) if (!b.grid.isBlock(m(10), 11, z)) b.set(m(10), 11, z, z % 2 ? B.GoldTrim : B.WoodDark);
      b.stairsNorth(Math.min(m(6), m(7)), Math.max(m(6), m(7)), 20, F, 6, B.WoodPlank, null);
    });

    // ---- throne dais before the dragon screen
    b.fill(MX - 8, F, 6, MX + 8, F, 10, B.Plaster);
    b.fill(MX - 7, F + 1, 6, MX + 7, F + 1, 9, B.Plaster);
    b.fill(MX - 6, F + 2, 6, MX + 6, F + 2, 8, B.Plaster);
    for (const [x, y, z] of [[8, F, 10], [7, F + 1, 9], [6, F + 2, 8]]) b.fill(MX - x, y, z, MX + x, y, z, (q) => (Math.abs(q - MX) <= 2 ? B.Vermilion : Math.abs(q - MX) === 3 || Math.abs(q - MX) === x ? B.GoldTrim : B.Plaster));
    b.fill(MX - 2, F + 2, 6, MX + 2, F + 2, 8, B.Vermilion);
    b.fill(MX - 7, F, 5, MX + 7, 18, 5, B.Vermilion);
    for (const x of [MX - 7, MX + 7]) b.column(x, 5, F, 18, B.WoodDark);
    for (const y of [F + 3, 18]) b.fill(MX - 7, y, 5, MX + 7, y, 5, B.GoldTrim);
    mural(b, MX, F + 4, 5, DRAGON_FACE, { G: B.GoldTrim, E: B.SpiritLantern, T: B.Plaster });

    // ---- carpet, tie beams and chandeliers
    b.fill(MX - 1, FLOOR, 11, MX + 1, FLOOR, 23, B.Vermilion);
    for (const s of [-2, 2]) b.fill(MX + s, FLOOR, 11, MX + s, FLOOR, 23, B.GoldTrim);
    b.mirrorX((m) => {
      b.fill(m(15), 21, 6, m(15), 21, 18, B.WoodDark);
      b.fill(m(15), 20, 6, m(15), 20, 6, B.GoldTrim);
      for (const z of [9, 15]) b.hangLantern(m(15), 21, 20, z);
      b.set(m(8), 9, 12, B.Lantern); // under the gallery, over the wing door
      for (const z of [7, 13]) b.set(m(6), 12, z, B.Lantern); // on the outer wall
      b.set(m(12), F, 9, B.IronBlock);
      b.column(m(12), 9, F + 1, F + 2, B.WoodDark);
      b.set(m(12), F + 3, 9, B.Lantern);
    });
    b.fill(MX, 21, 6, MX, 21, 18, B.WoodDark);
    b.hangLantern(MX, 21, 20, 12);

    // ---- furniture
    b.place('imperial_throne', MX + 0.5, F + 3, 7.5, 0, { tag: 'dragon_throne' });
    b.placePair('spirit_crystal_cluster', MX - 5, F + 3, 7);
    b.placePair('bonsai_stand', MX - 9, F, 7);
    b.placePair('scroll_bookshelf', 8.5, 11, 4.5);
    b.placePair('tea_table_set', 8, 11, 10.5);
        b.placePair('weapon_rack', 12.5, F, 4.5);
    b.placePair('treasury_chest', 7, F, 5, 0);
    b.placePair('stone_garden_lantern', 4, F, 22);

    b.hall('audience nave', 11, F, 11, 33, 16, 18);
    b.spot('throne steps', MX, F + 2, 9);
    b.spot('audience', MX, F, 15);
    b.spot('west gallery', 9, 11, 14);
    b.spot('east gallery', W - 10, 11, 14);
    b.spot('west wing door', 3, F, 12);
    b.spot('east wing door', W - 4, F, 12);
    b.landing('grand terrace', MX, F, 22);
    b.fixture('dragon-throne-screen', { x: MX - 7, y: F, z: 5 }, { x: MX + 7, y: 18, z: 5 });
  },
});
