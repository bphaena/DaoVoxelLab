/** Pass 1 of the manor: plinth, walls, floors, stairs and roofs. Nothing here is furniture. */
import { BlockId as B } from '../blocks';
import { DRESSED, mix, rect, type BlueprintBuilder, type Paint } from '../prefabs/builder';
import {
  ANNEX_X, COURT, DRESSING_X, FLAGS, HALL, HALL_WALLS, MANOR_SIZE, MID, STAIR_X, STREET_WALL, STUDY_X, SUITE, SUITE_WALLS, WING, WING_SPLIT, WING_WALLS,
  mirror, run, setFree, tiles, type RunStyle,
} from './plan';

const E = MANOR_SIZE - 1;
/** `half` runs up to the middle column, which `centre` fills. */
const symmetric = (half: string, centre: string): string => half + centre + [...half].reverse().join('');

function plinth(b: BlueprintBuilder): void {
  b.fill(0, 0, 0, E, 0, E, DRESSED);
  b.ring(rect(0, 0, E, E), 0, B.PlazaTile);
  b.fill(1, 1, 0, E - 1, 1, 46, DRESSED);
  b.fill(2, COURT, 1, E - 2, COURT, 44, FLAGS);
}

// ============================================================================ main hall

const HALL_RUN: RunStyle = { y0: HALL + 1, y1: SUITE - 1, post: B.Vermilion, fill: B.Plaster, base: B.Stone, beam: B.WoodDark, win: [8, 11] };
const SUITE_RUN: RunStyle = { y0: SUITE + 1, y1: 20, post: B.WoodDark, fill: B.PlasterWarm, base: B.WoodPlank, beam: B.WoodDark, win: [17, 19] };

function hall(b: BlueprintBuilder): void {
  const w = HALL_WALLS;
  // ---- terrace: one step above the wings, two above the court
  b.fill(4, WING, 2, E - 4, WING, 20, DRESSED);
  b.fill(4, HALL, 2, E - 4, HALL, 20, B.PlazaTile);
  b.ring(rect(4, 2, E - 4, 20), HALL, B.Stone);
  b.fill(MID - 6, WING, 21, MID + 6, WING, 21, B.Stone);

  b.carve(rect(w.x0 + 1, w.z0 + 1, w.x1 - 1, w.z1 - 1), HALL + 1, SUITE - 1);
  b.slab(rect(8, 4, 40, 16), HALL, B.WoodPlank);
  b.slab(rect(ANNEX_X + 1, 4, STAIR_X - 1, 16), HALL, tiles(4, 0, 2));

  run(b, (t) => [7 + t, 17], symmetric('##ddd#L#FFFF#L#', 'GGGGG'), HALL_RUN);
  run(b, (t) => [7 + t, 3], symmetric('#.ww.#.wmw.#..#..', '.'), HALL_RUN);
  for (const x of [7, 41]) run(b, (t) => [x, 4 + t], '.wmw.#.#.wmw.', HALL_RUN);

  // ---- service annex in the west: an open colonnade, lattice above head height
  for (let z = 4; z <= 16; z++) {
    const post = z % 4 === 0;
    for (let y = HALL + 1; y < SUITE; y++) {
      if (post) b.set(ANNEX_X, y, z, B.Vermilion);
      else if (y >= 11) b.set(ANNEX_X, y, z, y === 12 ? B.PaperScreen : B.WoodDark);
    }
  }
  // ---- stair hall in the east: screened, open at the foot of the stairs
  for (let z = 4; z <= 16; z++) {
    const post = z % 4 === 0 && z < 16;
    for (let y = HALL + 1; y < SUITE; y++) {
      if (post) b.set(STAIR_X, y, z, B.Vermilion);
      else if (z > 12) { if (y >= 11) b.set(STAIR_X, y, z, y === 12 ? B.PaperScreen : B.WoodDark); }
      else b.set(STAIR_X, y, z, y <= 6 || y === 9 || y === 13 ? B.WoodDark : B.PaperScreen);
    }
  }
  b.set(STAIR_X, 13, 16, B.WoodDark);

  // ---- four free columns carry the suite; the nave between them is eleven wide
  for (const x of [18, 30]) for (const z of [8, 13]) {
    b.set(x, HALL + 1, z, B.Stone);
    b.column(x, z, HALL + 2, SUITE - 1, B.Vermilion);
    b.set(x, SUITE - 3, z, B.GoldTrim);
  }

  // ---- upper floor; below it a coffered ceiling, lowered a step over the nave and the annex
  b.slab(rect(8, 4, 40, 17), SUITE, B.WoodPlank);
  for (let z = 4; z <= 16; z++) for (let x = 13; x <= 35; x++) if (Math.abs(x - MID) % 6 === 0 || z === 8 || z === 13) b.set(x, SUITE - 1, z, B.WoodDark);
  b.fill(19, SUITE - 1, 8, 29, SUITE - 1, 12, (x, _y, z) => (Math.abs(x - MID) % 3 === 2 || z === 8 || z === 12 ? B.WoodDark : B.PlasterWarm));
  b.fill(8, SUITE - 1, 4, 11, SUITE - 1, 16, (_x, _y, z) => (z % 4 === 0 ? B.WoodDark : B.WoodPlank));

  // ---- stairs: three wide, nine steps north, arriving on a landing
  for (let i = 1; i <= 9; i++) {
    b.fill(37, HALL + 1, 15 - i, 39, HALL + i, 15 - i, B.WoodPlank);
    b.set(38, HALL + i, 15 - i, B.Vermilion);
    b.set(37, HALL + i, 15 - i, B.WoodPlank);
  }
  b.fill(40, HALL + 1, 4, 40, SUITE - 1, 16, (_x, y) => (y === HALL + 1 || y === SUITE - 1 || y === 9 ? B.WoodDark : B.WoodPlank));
  b.fill(37, SUITE, 6, 39, SUITE, 13, B.Air);

  // ---- veranda posts under the skirt roof
  for (const x of [5, 12, 19]) for (const px of [x, mirror(x)]) {
    b.set(px, HALL + 1, 20, B.Stone);
    b.column(px, 20, HALL + 2, 11, B.Vermilion);
    b.set(px, 10, 20, B.GoldTrim);
  }
}

// ============================================================================ master suite

function suite(b: BlueprintBuilder): void {
  const w = SUITE_WALLS;
  b.carve(rect(w.x0 + 1, w.z0 + 1, w.x1 - 1, w.z1 - 1), SUITE + 1, 20);
  run(b, (t) => [8 + t, 14], symmetric('#www#ww#www#ww#', 'ddd'), SUITE_RUN);
  run(b, (t) => [8 + t, 3], symmetric('#.www..#.ww#.ww.', '#'), SUITE_RUN);
  for (const x of [8, 40]) run(b, (t) => [x, 4 + t], '.ww.##.ww.', SUITE_RUN);
  for (const x of [DRESSING_X, STUDY_X]) run(b, (t) => [x, 4 + t], 'www#ddd#ww', SUITE_RUN);

  // ---- balustrade round the stairwell
  for (let z = 6; z <= 13; z++) b.set(36, SUITE + 1, z, z === 6 || z === 13 ? B.WoodDark : B.Vermilion);
  b.set(36, SUITE + 2, 6, B.GoldTrim);

  // ---- private balcony along the whole front
  b.carve(rect(8, 15, 40, 17), SUITE + 1, 20);
  b.fill(7, SUITE, 17, 41, SUITE, 17, B.WoodDark);
  for (let x = 8; x <= 40; x++) b.set(x, SUITE + 1, 17, B.Vermilion);
  for (const x of [8, 16, 32, 40]) {
    b.column(x, 17, SUITE + 1, 20, B.WoodDark);
  }
  for (const x of [12, 20, 28, 36]) b.set(x, SUITE + 2, 17, B.GoldTrim);
  for (const x of [8, 40]) for (const z of [15, 16]) b.set(x, SUITE + 1, z, B.Vermilion);

  // ---- ceiling
  b.slab(rect(9, 4, 39, 13), 21, B.PlasterWarm);
  for (let x = 9; x <= 39; x++) for (let z = 4; z <= 13; z++) if (x % 4 === 0 || z === 4 || z === 13) b.set(x, 21, z, B.WoodDark);

  // ---- skirt roof round the hall, crown roof over the suite
  b.roof(rect(4, 0, 44, 20), 12, { rise: [0, 1, 1], maxSteps: 3, hole: rect(8, 3, 40, 17), horn: 2, lantern: B.Lantern });
  b.roof(rect(6, 1, 42, 17), 21, { rise: [0, 1, 0, 1, 1, 1], horn: 3 });
  b.mirrorX((mx) => {
    // Ridge ends: a tail curling inward.
    b.fill(mx(14), 28, 9, mx(14), 29, 9, B.RoofRidge);
    b.set(mx(14), 30, 9, B.GoldTrim);
    b.set(mx(15), 29, 9, B.RoofRidge);
  });
}

// ============================================================================ side wings

const WING_RUN: RunStyle = { y0: WING + 1, y1: 9, post: B.WoodDark, fill: B.Plaster, base: B.Stone, beam: B.WoodDark, win: [6, 8] };

function wing(b: BlueprintBuilder, mx: (x: number) => number): void {
  const w = WING_WALLS;
  const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, p: Paint) => b.fill(mx(x0), y0, z0, mx(x1), y1, z1, p);
  box(1, COURT, 22, 14, COURT, 41, DRESSED);
  box(2, WING, 22, 14, WING, 41, B.PlazaTile);
  box(2, WING, 22, 2, WING, 41, B.Stone);
  box(14, WING, 22, 14, WING, 41, B.Stone);
  box(w.x0 + 1, WING + 1, w.z0 + 1, w.x1 - 1, 9, w.z1 - 1, B.Air);
  box(w.x0 + 1, WING, w.z0 + 1, w.x1 - 1, WING, w.z1 - 1, B.WoodPlank);

  run(b, (t) => [mx(11), 23 + t], '#w#ddd#w#w#ddd#w#', WING_RUN);
  run(b, (t) => [mx(2), 23 + t], '#..wmw..#..wmw..#', WING_RUN);
  for (const z of [23, 39]) run(b, (t) => [mx(3 + t), z], 'wmw..wmw', WING_RUN);
  run(b, (t) => [mx(3 + t), WING_SPLIT], '..#ddd#.', { ...WING_RUN, fill: B.PlasterWarm });

  // ---- ceiling boards on tie beams
  box(3, 10, 24, 10, 10, 38, (_x, _y, z) => (z % 4 === 3 ? B.WoodDark : B.WoodPlank));
  // ---- veranda facing the court
  for (const z of [22, 25, 29, 33, 37]) {
    b.set(mx(14), WING + 1, z, B.Stone);
    b.column(mx(14), z, WING + 2, 9, B.WoodDark);
  }
  b.roof(mx(0) === 0 ? rect(0, 21, 14, 41) : rect(34, 21, 48, 41), 10, { rise: [0, 1, 0, 1, 1, 1], horn: 2, tip: B.RoofRidge });
}

// ============================================================================ gatehouse, galleries, perimeter

/** Column `t` of the carving that repeats along the perimeter: a timber stile, then a jade-hearted diamond. */
function carvedPanel(b: BlueprintBuilder, x: number, z: number, t: number): void {
  const k = t % 6;
  for (let y = 4; y <= 6; y++) {
    const ring = Math.abs(k - 3) + Math.abs(y - 5);
    b.set(x, y, z, k === 0 ? B.WoodDark : ring === 0 ? B.WardedWall : ring === 1 ? B.RoofSlate : B.Plaster);
  }
}

/** One voxel of the perimeter wall with its little tiled roof; (dx, dz) points across the wall. */
function wallCell(b: BlueprintBuilder, x: number, z: number, dx: number, dz: number): void {
  b.set(x, 3, z, B.Stone);
  carvedPanel(b, x, z, dx ? z - 3 : Math.min(x, E - x) - 2);
  b.set(x, 7, z, B.WoodDark);
  b.set(x, 8, z, B.RoofRidge);
  for (const s of [-1, 1]) if (b.grid.inside(x + s * dx, 7, z + s * dz)) setFree(b, x + s * dx, 7, z + s * dz, B.RoofSlate);
}

function gate(b: BlueprintBuilder): void {
  // ---- perimeter
  b.mirrorX((mx) => {
    for (let z = 3; z <= 22; z++) wallCell(b, mx(2), z, 1, 0);
    for (let z = 40; z <= STREET_WALL; z++) wallCell(b, mx(2), z, 1, 0);
    for (let x = 2; x <= 6; x++) wallCell(b, mx(x), 3, 0, 1);
    for (let x = 2; x <= 17; x++) wallCell(b, mx(x), STREET_WALL, 0, 1);
    // ---- covered gallery from the wing to the gate
    b.fill(mx(12), WING, 39, mx(17), WING, 42, B.PlazaTile);
    b.fill(mx(14), WING, 39, mx(17), WING, 39, B.Stone);
    for (let x = 12; x <= 17; x++) {
      b.fill(mx(x), 7, STREET_WALL, mx(x), 8, STREET_WALL, B.Plaster);
      b.set(mx(x), 9, STREET_WALL, B.WoodDark);
      b.fill(mx(x), 4, 39, mx(x), 8, 42, B.Air);
      for (const [z, y] of [[38, 9], [39, 9], [40, 10], [41, 11], [42, 11], [43, 10], [44, 9]]) {
        setFree(b, mx(x), y, z, z === 41 || z === 42 || z === 38 || z === 44 ? B.RoofRidge : B.RoofSlate);
      }
      for (const [z, y] of [[40, 9], [41, 10], [42, 10]]) setFree(b, mx(x), y, z, B.RoofSlate);
    }
    b.set(mx(14), 4, 39, B.Stone);
    b.column(mx(14), 39, 5, 9, B.WoodDark);
  });

  // ---- gatehouse: open porches either side of one gated wall
  const p = rect(17, 39, 31, 45);
  b.slab(p, COURT, DRESSED);
  b.slab(p, WING, B.PlazaTile);
  b.ring(p, WING, B.Stone);
  b.carve(p, WING + 1, 10);
  for (const x of [18, 21, 27, 30]) for (const z of [39, 45]) {
    b.set(x, 4, z, B.Stone);
    b.column(x, z, 5, 10, B.Vermilion);
    b.set(x, 9, z, B.GoldTrim);
  }
  run(b, (t) => [17 + t, STREET_WALL], symmetric('#...#', 'GGGGG'), { y0: 4, y1: 10, post: B.Vermilion, fill: B.Plaster, base: B.Stone, beam: B.WoodDark, win: [6, 8] });
  for (const z of [39, 45]) b.fill(18, 10, z, 30, 10, z, B.WoodDark);
  b.slab(rect(18, 40, 30, 44), 11, B.WoodPlank);
  b.fill(22, 10, 46, 26, 10, 46, B.WoodDark);
  b.fill(23, 10, 46, 25, 10, 46, B.GoldTrim);
  b.roof(rect(15, 38, 33, 48), 11, { rise: [0, 1, 1, 1], horn: 2 });

  // ---- three broad steps up from the street
  b.fill(17, 1, 47, 31, 1, 47, B.PlazaTile);
  b.fill(17, COURT, 46, 31, COURT, 46, B.PlazaTile);
  b.fill(17, 1, 46, 31, 1, 46, B.Stone);
}

export function buildShell(b: BlueprintBuilder): void {
  plinth(b);
  hall(b);
  suite(b);
  b.mirrorX((mx) => wing(b, mx));
  gate(b);
}

/** Kept for the kitchen's masonry. */
export const KILN: Paint = mix(B.Brick, B.Cobble, 0.15, 23);
