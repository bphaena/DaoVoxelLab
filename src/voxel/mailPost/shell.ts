/** Pass 1 of the Post House: plinth, walls, floors, stairs and roofs. Nothing here is furniture. */
import { BlockId as B } from '../blocks';
import { DRESSED, hash, rect, type BlueprintBuilder, type Paint } from '../prefabs/builder';
import { APRON, HALL, HALL_WALLS, LOFT, LOFT_WALLS, MID, POST_D, POST_W, STAIRS, run, type RunStyle } from './plan';

const E = POST_W - 1;
/** Street cobble, a slab let in here and there. */
export const COBBLES: Paint = (x, y, z) => { const h = hash(x, y, z, 11); return h < 0.16 ? B.PlazaTile : h < 0.3 ? B.Stone : B.Cobble; };

const HALL_RUN: RunStyle = { y0: HALL + 1, y1: LOFT - 1, post: B.WoodDark, fill: B.Plaster, base: B.Stone, beam: B.WoodDark, win: [4, 5] };
const LOFT_RUN: RunStyle = { y0: LOFT + 1, y1: 14, post: B.WoodDark, fill: B.WoodPlank, base: B.WoodPlank, beam: B.WoodDark, win: [11, 13] };

function hall(b: BlueprintBuilder): void {
  const w = HALL_WALLS;
  b.fill(0, APRON, 0, E, APRON, POST_D - 1, COBBLES);
  // ---- plinth under hall and veranda, a dressed kerb round it
  b.fill(1, HALL, 1, E - 1, HALL, 15, B.PlazaTile);
  b.ring(rect(1, 1, E - 1, 15), HALL, B.Stone);
  b.slab(rect(w.x0 + 1, w.z0 + 1, w.x1 - 1, w.z1 - 1), HALL, B.WoodPlank);
  b.slab(rect(3, 9, 14, 11), HALL, B.PlazaTile);

  b.carve(rect(w.x0 + 1, w.z0 + 1, w.x1 - 1, w.z1 - 1), HALL + 1, LOFT - 1);
  run(b, (t) => [2 + t, 12], '#.www.##ddd##.www.#', HALL_RUN);
  run(b, (t) => [2 + t, 2], '#..w..#.....#..w..#', HALL_RUN);
  for (const x of [2, 20]) run(b, (t) => [x, 3 + t], '..ww#ww..', HALL_RUN);
  // Gilt plaque over the door.
  b.fill(MID - 1, 6, 12, MID + 1, 6, 12, B.GoldTrim);

  // ---- veranda: posts on stone feet, gilt brackets
  for (const x of [1, 5, 8]) for (const px of [x, E - x]) {
    b.set(px, HALL + 1, 15, B.Stone);
    b.column(px, 15, HALL + 2, 6, B.Vermilion);
    b.set(px, 6, 15, B.GoldTrim);
  }
}

function stairs(b: BlueprintBuilder): void {
  const { x0, x1, foot } = STAIRS;
  for (let i = 1; i <= 7; i++) b.fill(x0, HALL + 1, foot + 1 - i, x1, HALL + i, foot + 1 - i, (x, y) => (y === HALL + i && x !== x0 + 1 ? B.WoodDark : B.WoodPlank));
  b.fill(x0, LOFT, 5, x1, LOFT, 8, B.Air);
}

function loft(b: BlueprintBuilder): void {
  const w = LOFT_WALLS;
  b.carve(rect(w.x0 + 1, w.z0 + 1, w.x1 - 1, w.z1 - 1), LOFT + 1, 14);
  // Three-wide flight hatches with slats between them: two in front of the birds, one on every other side.
  run(b, (t) => [4 + t, 11], '#ooo#.....#ooo#', LOFT_RUN);
  run(b, (t) => [4 + t, 3], '#osos#ooo#soso#', LOFT_RUN);
  for (const x of [4, 18]) run(b, (t) => [x, 3 + t], '#s#ooo#s#', LOFT_RUN);
  for (const x of [4, 18]) for (const z of [3, 11]) b.column(x, z, LOFT + 1, 14, B.WoodDark);
  // ---- balustrade round the stairwell
  for (let z = 5; z <= 9; z++) b.set(14, LOFT + 1, z, z === 5 || z === 9 ? B.WoodDark : B.Vermilion);
  for (let x = 15; x <= 17; x++) b.set(x, LOFT + 1, 9, B.Vermilion);
  // ---- skirt roof over hall and veranda, crown roof over the loft
  b.roof(rect(0, 0, 22, 16), 7, { rise: [0, 1, 1], maxSteps: 3, hole: rect(4, 3, 18, 11), horn: 2, lantern: B.Lantern });
  b.roof(rect(2, 1, 20, 13), 15, { rise: [0, 1, 0, 1, 1, 1], horn: 2 });
  // ---- the wall plates run on under the tiles, and a tie beam crosses the loft
  b.ring(HALL_WALLS, LOFT - 1, B.WoodDark);
  b.ring(w, 15, B.WoodDark);
  b.fill(w.x0, 15, 7, w.x1, 15, 7, B.WoodDark);
  // ---- ceiling of the hall, floor of the loft; joists show from below
  const h = HALL_WALLS;
  b.slab(rect(h.x0 + 1, h.z0 + 1, h.x1 - 1, h.z1 - 1), LOFT, (x) => (x % 4 === 2 ? B.WoodDark : B.WoodPlank));
}

export function buildShell(b: BlueprintBuilder): void {
  hall(b);
  loft(b);
  stairs(b);
}
