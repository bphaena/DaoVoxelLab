/** The command dais on the north side: a broad stair, a roofed stand of red columns, the war throne and the beast mask over it. */
import { BlockId as B } from '../blocks';
import { rect } from '../prefabs/builder';
import { ASHLAR, FOOTING, type Centred } from './kit';
import { DAIS, MID } from './schema';

/** Half the width of the dais, and of its stair. */
export const DAIS_HALF = 10;
const STAIR_HALF = 5;
/** Row (dz) of the lowest step; each further step is one row north. */
const FOOT = -18;
const FRONT = FOOT - DAIS + 1;
const DECK = DAIS + 1;
const EAVE = 17;

/** Right half of the beast mask, from its middle column out. Dots let the red wall through. */
const MASK = [
  '.....GGG.',
  'G......GG',
  'JG.G....G',
  'JG.GGG.GG',
  'J...GGGG.',
  'J..RRWG..',
  'JG..WWG.G',
  'JJG....GG',
  'GG.GGGGG.',
  '..GWKWKG.',
  '..G.W..G.',
];
const TONE: Readonly<Record<string, B>> = { G: B.GoldTrim, J: B.WardedWall, K: B.RoofRidge, R: B.Vermilion, W: B.Plaster };

export function dais(c: Centred): void {
  // ---- the mass of it, and the stair
  c.box(-DAIS_HALF, 0, -26, DAIS_HALF, DAIS - 1, FRONT, ASHLAR);
  c.box(-DAIS_HALF, DAIS, -26, DAIS_HALF, DAIS, FRONT, (x, _y, z) => {
    const dx = Math.abs(x - MID), dz = z - MID;
    if (dz === -26) return B.FortressStone;
    if (dz === FRONT || dx === DAIS_HALF) return B.PlazaTile;
    return dx <= 1 ? B.Vermilion : dx === 2 ? B.GoldTrim : (x + z) % 2 ? B.FortressStone : B.CaveStone;
  });
  for (let s = 1; s < DAIS; s++) {
    const dz = FOOT - s + 1;
    c.box(-STAIR_HALF, 1, dz, STAIR_HALF, s, dz, (x, y) => {
      const dx = Math.abs(x - MID);
      return y < s ? B.FortressStone : dx <= 1 ? B.Vermilion : dx === 2 ? B.GoldTrim : B.PlazaTile;
    });
  }
  // Stair cheeks with a bronze cap, and jade panels in the wall either side.
  c.pair(STAIR_HALF + 1, 1, FRONT, STAIR_HALF + 1, DAIS, FOOT, B.FortressStone);
  c.pair(STAIR_HALF + 1, DAIS + 1, FOOT, STAIR_HALF + 1, DAIS + 1, FOOT, B.GoldTrim);
  c.pair(STAIR_HALF + 1, 1, FOOT, STAIR_HALF + 1, 1, FRONT, FOOTING);
  c.pair(8, 1, FRONT, 10, 1, FRONT, FOOTING);
  c.pair(8, 2, FRONT, 9, 3, FRONT, B.WardedWall);

  // ---- fire bowls on the front corners
  c.pair(9, DECK, FRONT - 1, 9, DECK, FRONT - 1, B.IronBlock);
  c.pair(9, DECK + 1, FRONT - 1, 9, DECK + 1, FRONT - 1, B.OvenGlow);

  // ---- back wall: lacquer between dark posts, the mask over the throne
  c.box(-DAIS_HALF, DECK, -26, DAIS_HALF, EAVE - 1, -26, (x, y) => {
    const dx = Math.abs(x - MID);
    if (dx === DAIS_HALF || dx === 9 || y === EAVE - 1) return B.WoodDark;
    return y === DECK ? B.CaveStone : y === DECK + 1 || y === EAVE - 2 ? B.GoldTrim : dx === 7 ? B.WoodDark : dx === 8 ? B.Vermilion : B.RedRockDark;
  });
  MASK.forEach((row, i) => [...row].forEach((ch, k) => { if (ch !== '.') c.pair(k, EAVE - 1 - i, -25, k, EAVE - 1 - i, -25, TONE[ch]); }));
  // Outside, the same wall is stone to the height of the parapet and braced above it.
  for (const dx of [0, 5, 10]) c.pair(dx, 1, -27, dx, EAVE - 2, -27, (_x, y) => (y < 2 ? B.CaveStone : y < 8 ? B.FortressStone : B.WoodDark));

  // ---- columns and roof
  c.pair(8, DECK, -23, 8, DECK, -23, B.Stone);
  c.pair(8, DECK + 1, -23, 8, EAVE - 2, -23, B.Vermilion);
  c.pair(8, EAVE - 3, -23, 8, EAVE - 3, -23, B.GoldTrim);
  c.box(-9, EAVE - 1, -23, 9, EAVE - 1, -23, (x) => ((x - MID) % 4 === 0 ? B.GoldTrim : B.WoodDark));
  c.pair(8, EAVE - 1, -25, 8, EAVE - 1, -24, B.WoodDark);
  c.b.roof(rect(MID - 11, 0, MID + 11, 6), EAVE, { rise: [0, 1, 1], horn: 2 });
  // Two lanterns on cords under the front beam.
  for (const s of [-5, 5]) c.b.hang(MID + s, EAVE - 2, EAVE - 3, MID - 23, B.Lantern);

  // ---- the war throne, cut for someone over four voxels tall
  c.box(-2, DECK, -25, 2, DECK, -24, B.FortressStone);
  c.box(-1, DECK + 1, -24, 1, DECK + 1, -24, B.Vermilion);
  c.pair(2, DECK + 1, -25, 2, DECK + 2, -24, (_x, y) => (y === DECK + 2 ? B.GoldTrim : B.WardedWall));
  c.pair(3, DECK, -25, 3, DECK + 4, -25, (_x, y) => (y === DECK + 4 ? B.GoldTrim : B.WardedWall));
}
