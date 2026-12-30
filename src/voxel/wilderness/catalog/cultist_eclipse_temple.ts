import { BlockId as B } from '../../blocks';
import { hash, rect } from '../../prefabs/builder';
import { defineSetPiece, entry } from '../builder';
import { SPIRIT_GLOW, KERB, DARK_STONE, withLanes, brazier, obelisk } from '../kit';

/** Ground, first terrace, hall floor. The crypt floor is grid layer 0. */
const G = 7, T1 = G + 2, T2 = G + 5;
const CX = 11;
const COURSE = (x: number, y: number, z: number): B => {
  const h = hash(x, y, z, 361);
  return h < 0.62 ? B.RoofSlate : h < 0.9 ? B.CaveStone : B.Stone;
};

/** The clearing, one bad season later: a stepped black temple under an eclipse, and a crypt cut beneath its altar. */
export const cultistEclipseTemple = defineSetPiece({
  id: 'cultist_eclipse_temple',
  name: 'Cultist Eclipse Temple',
  family: 'outlaw',
  category: 'sect',
  footprint: 'L_SQ',
  groundY: G,
  height: G + 30,
  biomes: ['forest', 'mountain', 'highland'],
  entries: [entry('S', CX, { width: 5, height: 5 })],
  build(b) {
    const plot = (x: number, z: number) => Math.min(x, 22 - x) + Math.min(z, 22 - z) >= 1;
    b.apron(withLanes(plot, [8, 18, 14, 22]), COURSE, KERB);
    b.fill(9, G, 19, 13, G, 22, (x) => (x === CX ? B.Vermilion : B.CaveStone));

    // ---- two battered terraces with vermilion kerbs, corners cut back
    const terrace = (x0: number, z0: number, x1: number, z1: number, cut: number, y0: number, y1: number): void => {
      for (let y = y0; y <= y1; y++)
        for (let z = z0; z <= z1; z++)
          for (let x = x0; x <= x1; x++) {
            const ex = Math.min(x - x0, x1 - x), ez = Math.min(z - z0, z1 - z);
            if (ex + ez < cut) continue;
            const rim = ex === 0 || ez === 0 || ex + ez === cut;
            b.set(x, y, z, y === y1 && rim ? B.Vermilion : y === y1 ? DARK_STONE : COURSE);
          }
    };
    terrace(2, 1, 20, 18, 2, G + 1, T1);
    terrace(4, 1, 18, 14, 1, T1 + 1, T2);

    // ---- processional stair, 5 wide, black balustrades either side
    for (const [z, y] of [[19, G + 1], [18, T1], [16, T1 + 1], [15, T1 + 2]]) b.fill(9, G + 1, z, 13, y, z, (x) => (x === CX ? B.Vermilion : B.CaveStone));
    for (const x of [8, 14]) {
      b.fill(x, G + 1, 19, x, T1, 19, B.RoofRidge);
      b.fill(x, T1 + 1, 15, x, T2, 16, B.RoofRidge);
    }

    // ================================================================ the crypt
    // Hollowed first, so its rock lining never reaches into the hall above.
    const crypt = rect(5, 6, 17, 16);
    b.carve(crypt, 1, 5);
    // Cut corners and side niches break up the box.
    for (const [x, z] of [[5, 6], [17, 6], [5, 16], [17, 16], [17, 7], [5, 15], [17, 15]]) b.column(x, z, 1, 5, B.CaveStone);
    b.carve(rect(3, 9, 4, 13), 1, 3);
    b.carve(rect(18, 9, 19, 13), 1, 3);
    // Stair well behind the altar: eleven steps down, heading west, under a lintel.
    for (let x = 16; x >= 6; x--) {
      const top = x - 5;
      b.carve(rect(x, 3, x, 4), top + 1, Math.min(top + 5, x >= 12 ? T2 : T2 - 1));
    }
    b.carve(rect(5, 3, 5, 5), 1, 4);
    b.carve(rect(6, 5, 7, 5), 1, 4);
    b.lineVoids((x, y, z) => (y === 0 ? (hash(x, y, z, 363) < 0.3 ? B.RoofSlate : B.CaveStone) : COURSE(x, y, z)));
    for (let x = 16; x >= 6; x--) b.fill(x, x - 5, 3, x, x - 5, 4, B.CaveStone);
    b.fill(5, 0, 3, 7, 0, 5, B.CaveStone);

    // Vault ribs and columns.
    for (const x of [8, 14])
      for (const z of [8, 14]) {
        b.column(x, z, 1, 5, B.RoofRidge);
        b.set(x, 3, z, B.Vermilion);
        for (const d of [-1, 1]) b.set(x + d, 5, z, B.RoofRidge);
      }
    for (const z of [8, 14]) b.fill(6, 5, z, 16, 5, z, (x) => (b.get(x, 4, z) < 254 || Math.abs(x - CX) > 1 ? B.RoofRidge : B.Air));
    // Blood ring around the spirit pillar that feeds the altar overhead.
    for (let z = 7; z <= 15; z++)
      for (let x = 7; x <= 15; x++) {
        const d = Math.hypot(x - CX, z - 11);
        if (d >= 2.7 && d < 3.6) b.set(x, 0, z, B.Vermilion);
      }
    b.fill(10, 1, 10, 12, 1, 12, B.RoofRidge);
    b.column(CX, 11, 2, 5, (_x, y) => (y === 3 ? SPIRIT_GLOW : B.CaveStone));
    for (const [x, z] of [[10, 11], [12, 11], [CX, 10], [CX, 12]]) {
      b.set(x, 2, z, B.CaveStone);
      b.set(x, 5, z, B.CaveStone);
    }
    // Stone coffins in the niches, one of them not quite shut.
    for (const [x0, x1] of [[3, 4], [18, 19]]) {
      b.fill(x0, 1, 10, x1, 1, 12, B.Stone);
      b.fill(x0, 2, 10, x1, 2, 12, B.RoofRidge);
    }
    b.fill(18, 2, 12, 19, 2, 12, B.Air);
    b.set(18, 1, 13, B.RoofRidge);
    for (const [x, z] of [[6, 7], [16, 15], [6, 15]]) brazier(b, x, 1, z, B.SpiritLantern);
    b.set(6, 4, 3, B.Lantern);
    b.prop('treasury_chest', 15, 1, 6);
    b.prop('scroll_bookshelf', 9, 1, 16);
    b.prop('iron_jail_bars_panel', 4, 1, 9, 1);

    // ================================================================ the hall
    b.slab(rect(5, 2, 17, 13), T2, (x, y, z) => (b.get(x, y, z) >= 254 ? b.get(x, y, z) : (x + z) % 2 ? B.RoofSlate : B.CaveStone));
    b.fill(CX, T2, 10, CX, T2, 14, B.Vermilion);
    const F = T2 + 1, EAVE = F + 6;
    b.carve(rect(5, 2, 18, 13), F, EAVE - 1); // the crypt's lining stops at the hall floor
    for (const x of [5, 17]) for (const z of [2, 6, 10, 13]) b.column(x, z, F, EAVE - 1, (_x, y) => (y === F || y === EAVE - 1 ? B.RoofRidge : B.Vermilion));
    for (const x of [8, 14]) b.column(x, 13, F, EAVE - 1, (_x, y) => (y === F || y === EAVE - 1 ? B.RoofRidge : B.Vermilion));
    b.ring(rect(5, 2, 17, 13), EAVE - 1, B.RoofRidge);
    b.fill(6, F, 2, 16, EAVE - 2, 2, (x, y) => (y === F ? B.RoofRidge : (x - 5) % 4 === 0 ? B.Vermilion : COURSE(x, y, 2)));
    // Parapets; the north-east one steps out a voxel to make the landing for the crypt stair.
    for (const [x, z0, z1] of [[5, 3, 5], [5, 7, 9], [17, 7, 9], [18, 2, 6]]) b.fill(x, F, z0, x, F, z1, B.RoofRidge);
    // Rail around the stair well: a slip is a long fall.
    b.fill(12, F, 5, 15, F, 5, B.RoofRidge);
    b.fill(11, F, 3, 11, F, 4, B.RoofRidge);
    // Altar: cyan heart between two embers.
    b.fill(9, F, 7, 13, F, 8, B.CaveStone);
    b.fill(10, F + 1, 7, 12, F + 1, 7, B.RoofRidge);
    b.set(CX, F + 1, 7, B.GoldTrim);
    b.fill(CX, F + 2, 7, CX, F + 3, 7, SPIRIT_GLOW);
    for (const x of [9, 13]) {
      b.set(x, F + 1, 7, B.IronBlock);
      b.set(x, F + 2, 7, B.OvenGlow);
    }
    b.fire('altar embers', 9, F + 2, 7);
    b.prop('meditation_mat', 9.5, F, 10);

    // ---- skirt roof, clerestory, crown
    b.roof(rect(2, 0, 20, 16), EAVE, { rise: [0, 1, 1], hole: rect(6, 4, 16, 12), maxSteps: 4, horn: 2, tile: B.RoofSlate, trim: B.RoofRidge, tip: B.Vermilion });
    b.walls(rect(6, 4, 16, 12), EAVE, EAVE + 4, { corner: B.Vermilion, post: B.Vermilion, bay: 2, fill: COURSE, base: COURSE, baseRows: 3, beam: B.RoofRidge });
    b.roof(rect(4, 2, 18, 14), EAVE + 5, { rise: [1, 1, 1, 1, 1, 1], horn: 2, tile: B.RoofSlate, trim: B.Vermilion, tip: B.GoldTrim, ridge: false });
    for (let x = 8; x <= 14; x++) b.set(x, EAVE + 11, 8, B.RoofRidge);

    // ---- the eclipse: a black disc standing on the front eave, its corona only half alight
    const ey = EAVE + 6;
    for (let dy = -5; dy <= 5; dy++)
      for (let dx = -5; dx <= 5; dx++) {
        const d = Math.hypot(dx, dy);
        if (d >= 4.75) continue;
        const a = Math.atan2(dy, dx);
        const rim = d >= 3.6;
        const lit = a > 0.5 && a < 1.45 ? SPIRIT_GLOW : a > -2.75 && a < -2.1 ? B.OvenGlow : B.GoldTrim;
        b.set(CX + dx, ey + dy, 15, rim ? lit : B.RoofRidge);
      }
    for (const x of [8, 14]) b.fill(x, EAVE + 1, 14, x, ey, 14, B.Vermilion);

    // ---- outer obelisks at the four corners of the plot
    for (const x of [2, 20]) {
      obelisk(b, x, 20, G + 1, 10, COURSE, B.Vermilion, SPIRIT_GLOW);
    }
    for (const x of [1, 21]) obelisk(b, x, 2, G + 1, 9, COURSE, B.Vermilion, SPIRIT_GLOW);
    // Ember bowls light the climb.
    for (const x of [7, 15]) brazier(b, x, T1 + 1, 17, B.OvenGlow);

    b.enemy('stair guard west', 'cultist', 8, G + 1, 21);
    b.enemy('stair guard east', 'cultist', 14, G + 1, 21);
    b.enemy('west terrace', 'cultist', 3, T1 + 1, 9);
    b.enemy('east terrace', 'cultist', 19, T1 + 1, 9);
    b.enemy('altar keeper', 'cultist_adept', 14, F, 11);
    b.enemy('crypt warden', 'cultist_adept', 8, 1, 11);
    b.boss('crypt ring', 'cult_hierophant', CX, 1, 14);
    b.loot('altar offerings', 'rare', CX, F, 9);
    b.loot('crypt strongbox', 'treasure', 15, 1, 8);
    b.loot('open coffin', 'rare', 17, 1, 12);
  },
});
