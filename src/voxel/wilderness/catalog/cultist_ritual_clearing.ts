import { BlockId as B } from '../../blocks';
import { hash } from '../../prefabs/builder';
import { defineSetPiece, entry } from '../builder';
import { KERB, SPIRIT_GLOW, blob, ridgeTent, oldStone, brazier, pine, menhir, withLanes } from '../kit';

const CX = 11, CZ = 13;
/** Soot-black canvas with a crimson hem. */
const TENT_CLOTH = (_x: number, y: number): B => (y <= 2 ? B.Vermilion : B.RoofSlate);

/** Early days of a cult: someone has found an old stone ring, hung it with red cloth, and lit the wrong kind of lamp. */
export const cultistRitualClearing = defineSetPiece({
  id: 'cultist_ritual_clearing',
  name: 'Cultist Ritual Clearing',
  family: 'outlaw',
  category: 'sect',
  footprint: 'L_SQ',
  height: 16,
  biomes: ['forest', 'mountain', 'highland'],
  entries: [entry('S', 11)],
  upgradeTo: 'cultist_eclipse_temple',
  build(b) {
    const fill = (x: number, y: number, z: number): B => {
      const d = Math.hypot(x - CX, z - CZ);
      if (d < 4.6) return hash(x, y, z, 343) < 0.25 ? B.RoofSlate : B.CaveStone;
      return hash(x >> 1, 0, z >> 1, 345) < 0.25 ? B.CaveStone : hash(x, y, z, 346) < 0.14 ? B.CobbleMossy : B.Dirt;
    };
    b.apron(withLanes(blob(11, 11, 10.9, 10.9, 3.4, 0.05, 2), [9, 18, 13, 22]), fill, KERB);

    // ---- the circle: vermilion ring with four spokes let into dark stone
    for (let z = 7; z <= 19; z++)
      for (let x = 5; x <= 17; x++) {
        const d = Math.hypot(x - CX, z - CZ), axis = Math.abs(x - CX) === Math.abs(z - CZ);
        if ((d >= 3.6 && d < 4.5) || (axis && d > 1.8 && d < 3.6)) b.set(x, 0, z, B.Vermilion);
      }

    // ---- weathered rune pillars, heads snapped at different heights
    const old = oldStone(0, 5);
    const pillars = [[7, 7, 6], [14, 7, 6], [4, 11, 7], [17, 11, 5], [4, 15, 4], [17, 15, 7], [6, 18, 5], [15, 18, 4]] as const;
    for (const [x, z, h] of pillars) {
      menhir(b, x, z, h, old, 347);
      // Runes daubed on the two sides that face the circle.
      const ix = x < CX ? x + 1 : x, iz = z < CZ ? z + 1 : z;
      for (let y = 2; y < h - 1; y++) if (y !== 3) b.set(ix, y, iz, B.Vermilion);
      if (h > 6) b.set(ix, 3, iz, SPIRIT_GLOW);
    }

    // ---- the north pair carries a lintel and the first altar cloth
    for (const x of [7, 8, 14, 15]) b.fill(x, 1, 7, x, 8, 7, (cx, y, cz) => (b.get(cx, y, cz) === B.Vermilion || b.get(cx, y, cz) === SPIRIT_GLOW ? b.get(cx, y, cz) : old(cx, y, cz)));
    b.fill(6, 9, 7, 16, 9, 7, B.CaveStone);
    b.fill(7, 10, 7, 15, 10, 7, B.RoofRidge);
    for (const x of [6, 16]) b.set(x, 10, 7, B.RoofRidge);
    for (const [x, len] of [[9, 3], [10, 5], [11, 6], [12, 5], [13, 3]] as const) b.column(x, 7, 9 - len, 8, B.Vermilion);
    b.set(11, 7, 7, B.GoldTrim);
    b.set(11, 6, 7, B.RoofRidge);

    // ---- crimson banners on raking poles
    for (const [x, z, d, h] of [[2, 13, 1, 9], [20, 13, -1, 10]] as const) {
      b.set(x, 0, z, B.CaveStone);
      b.column(x, z, 1, h, B.WoodDark);
      b.set(x, h + 1, z, B.RoofRidge);
      b.fill(x, h, z, x + d * 2, h, z, B.WoodDark);
      b.column(x + d, z, h - 5, h - 1, B.Vermilion);
      b.column(x + d * 2, z, h - (hash(x, h, z, 349) < 0.5 ? 4 : 3), h - 1, B.Vermilion); // torn short
      b.set(x + d, h - 2, z, B.RoofRidge);
    }

    // ---- braziers of spirit light at the spokes
    for (const [x, z] of [[8, 10], [14, 10], [8, 16], [14, 16]]) brazier(b, x, 1, z, B.SpiritLantern);

    // ---- offering stone
    b.fill(10, 1, 12, 12, 1, 14, B.CaveStone);
    for (const [x, z] of [[10, 12], [12, 12], [10, 14], [12, 14]]) b.set(x, 1, z, B.RoofRidge);
    b.prop('spirit_crystal_cluster', 10.5, 2, 12.5);
    b.prop('meditation_mat', 9.5, 1, 16);
    b.prop('meditation_mat', 6, 1, 12, 1);

    // ---- tattered tents behind the ring: one to sleep in, one to work in
    ridgeTent(b, 4, 2, 5, TENT_CLOTH, 0.12, 1);
    ridgeTent(b, 18, 2, 5, TENT_CLOTH, 0.18, 2);
    b.fill(3, 1, 3, 3, 1, 4, B.Thatch);
    b.set(5, 1, 3, B.Thatch);
    b.prop('alchemy_cauldron', 10, 1, 3);
    b.prop('crate_and_barrel_stack', 17, 1, 2, 0);
    pine(b, 1, 9, 10, 351);
    pine(b, 21, 9, 8, 353);

    b.enemy('west mat', 'cultist', 6, 1, 14);
    b.enemy('south mat', 'cultist', 11, 1, 18);
    b.enemy('east ring', 'cultist', 15, 1, 13);
    b.enemy('tent sleeper', 'cultist', 4, 1, 6);
    b.enemy('brew keeper', 'cultist_adept', 11, 1, 5);
    b.boss('offering stone', 'cultist_adept', 11, 1, 10);
    b.loot('work tent', 'common', 18, 1, 5);
    b.loot('offerings', 'rare', 11, 1, 15);
    b.fire('west brazier', 8, 3, 10);
    b.fire('east brazier', 14, 3, 10);
  },
});
