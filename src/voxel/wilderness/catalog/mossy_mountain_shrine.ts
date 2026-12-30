import { BlockId as B } from '../../blocks';
import { hash, rect } from '../../prefabs/builder';
import { defineSetPiece, entry } from '../builder';
import { GRASSY, KERB, blob, boulder, cherry, oldStone, pine, vine, withLanes } from '../kit';

const C = 7, T1 = 2, T2 = 4;
const OLD = oldStone(0, 21);
const FLAG = (x: number, y: number, z: number): B => (hash(x, y, z, 501) < 0.22 ? B.CobbleMossy : hash(x, y, z, 502) < 0.3 ? B.Stone : B.PlazaTile);

/** Two mossy terraces, a cherry and a pine, and a shrine no bigger than a cupboard that someone still sweeps. */
export const mossyMountainShrine = defineSetPiece({
  id: 'mossy_mountain_shrine',
  name: 'Mossy Mountain Shrine',
  family: 'mystic',
  category: 'sect',
  footprint: 'M_SQ',
  height: 20,
  biomes: ['forest', 'mountain', 'highland'],
  entries: [entry('S', C)],
  build(b) {
    b.apron(withLanes(blob(C, C, 7.5, 7.5, 3.4, 0.04, 8), [5, 11, 9, 14]), GRASSY, KERB);
    b.fill(6, 0, 11, 8, 0, 14, FLAG);

    // ---- terraces: drystone faces that bow out a little, flagged tops
    const terrace = (x0: number, z0: number, x1: number, z1: number, y0: number, y1: number): void => {
      for (let z = z0; z <= z1; z++)
        for (let x = x0; x <= x1; x++) {
          if (Math.min(x - x0, x1 - x) + Math.min(z - z0, z1 - z) < 1) continue;
          b.column(x, z, y0, y1, (cx, y, cz) => (y === y1 ? (hash(cx >> 1, 1, cz >> 1, 503) < 0.24 ? B.Grass : FLAG(cx, y, cz)) : OLD(cx, y, cz)));
        }
    };
    terrace(1, 1, 13, 10, 1, T1);
    terrace(3, 1, 11, 6, T1 + 1, T2);
    for (const [z, y] of [[11, 1], [10, 2], [7, 3], [6, 4]]) b.fill(6, 1, z, 8, y, z, FLAG);
    for (const x of [5, 9]) {
      b.fill(x, 1, 11, x, 2, 11, OLD);
      b.set(x, 3, 7, OLD);
      b.set(x, 4, 7, OLD);
    }

    // ---- the shrine: one bay, open to the south, under far too much roof
    const F = T2 + 1;
    b.fill(4, F, 1, 10, F, 4, B.Stone);
    b.fill(4, F + 1, 1, 10, F + 4, 1, (x, y) => (x === 4 || x === 10 ? B.WoodDark : y === F + 1 ? B.WoodDark : B.PlasterWarm));
    for (const x of [4, 10]) {
      b.fill(x, F + 1, 2, x, F + 4, 3, (_x, y) => (y === F + 1 || y === F + 4 ? B.WoodDark : B.PlasterWarm));
      b.column(x, 4, F + 1, F + 4, B.Vermilion);
    }
    b.fill(4, F + 4, 4, 10, F + 4, 4, B.WoodDark);
    b.set(C, F + 4, 4, B.GoldTrim);
    b.carve(rect(5, 2, 9, 4), F + 1, F + 3);
    b.roof(rect(2, 0, 12, 6), F + 5, { rise: [0, 1, 1], horn: 1 });
    // Spirit tablets, tallest in the middle, on a stepped shelf.
    b.fill(5, F + 1, 2, 9, F + 1, 2, B.Vermilion);
    for (const [x, h] of [[5, 1], [6, 1], [7, 2], [8, 1], [9, 1]]) b.fill(x, F + 2, 2, x, F + 1 + h, 2, x % 2 ? B.RoofRidge : B.WoodDark);
    b.set(C, F + 3, 2, B.GoldTrim);
    b.set(6, F + 1, 3, B.PlasterWarm); // offering bowls
    b.set(8, F + 1, 3, B.PlasterWarm);
    b.set(5, F + 3, 3, B.Lantern);
    b.set(9, F + 3, 3, B.Lantern);

    // ---- incense burner on the lower terrace: iron-footed, gold-capped, never quite out
    b.set(C, T1 + 1, 8, B.IronBlock);
    b.set(C, T1 + 2, 8, B.OvenGlow);
    b.set(C, T1 + 3, 8, B.RoofRidge);
    b.set(C, T1 + 4, 8, B.GoldTrim);
    b.fire('incense burner', C, T1 + 2, 8);

    b.prop('stone_garden_lantern', 3, T1 + 1, 8);
    b.prop('stone_garden_lantern', 10, T1 + 1, 8);
    b.prop('bonsai_stand', 4, F, 5);

    // ---- framing: cherry leaning over the stair, pine behind, boulders that were here first
    cherry(b, 2, 11, 6, [-1, 0], 505);
    pine(b, 13, 1, 11, 507);
    boulder(b, 12.4, 0.8, 12, 1.9, 2, 1.7, 509, OLD);
    boulder(b, 1.6, 0.6, 5, 1.4, 2.4, 1.9, 511, OLD);
    for (let x = 1; x <= 13; x++) if (hash(x, 1, 11, 513) < 0.4 && (x < 5 || x > 9)) vine(b, x, T1, 11, 2);
    for (let x = 3; x <= 11; x++) if (hash(x, 2, 7, 515) < 0.4 && (x < 5 || x > 9)) vine(b, x, T2, 7, 2);
    b.dropLoose();

    b.enemy('stair foot', 'wolf', 9, 1, 12);
    b.enemy('lower terrace', 'restless_spirit', 5, T1 + 1, 9);
    b.loot('offering shelf', 'rare', C, F, 5);
    b.loot('behind the burner', 'common', 8, T1 + 1, 8);
    b.spot('prayer', C, F, 5);
  },
});
