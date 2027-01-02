/** Pass 3 of the manor: pond and bridge, garden beds, street front. */
import { BlockId as B } from '../blocks';
import { hash, type BlueprintBuilder } from '../prefabs/builder';
import { COURT, MID, mirror, setFree } from './plan';

const free = (b: BlueprintBuilder, x: number, y: number, z: number): boolean => b.grid.inside(x, y, z) && !b.grid.isBlock(x, y, z);

/** A round crown of leaves with a ragged edge, drawn only where there is open air. */
function crown(b: BlueprintBuilder, cx: number, cy: number, cz: number, r: number, leaf: B): void {
  const R = Math.ceil(r);
  for (let y = cy - R; y <= cy + R; y++) for (let z = cz - R; z <= cz + R; z++) for (let x = cx - R; x <= cx + R; x++) {
    if (Math.hypot(x - cx, (y - cy) * 1.35, z - cz) < r + 0.3 - hash(x, y, z, 31) * 0.5 && free(b, x, y, z)) b.set(x, y, z, leaf);
  }
}

/** Old plum: a trunk that leans once, a low bough, three clouds of blossom. */
function blossomTree(b: BlueprintBuilder, x: number, z: number, lean: 1 | -1): void {
  b.column(x, z, COURT + 1, 7, B.PineTrunk);
  b.set(x + lean, 7, z, B.PineTrunk);
  b.column(x + lean, z, 8, 9, B.PineTrunk);
  b.fill(x - lean, 6, z, x - 2 * lean, 6, z, B.PineTrunk);
  crown(b, x + lean, 10, z, 2.2, B.BlossomLeaves);
  crown(b, x - 2 * lean, 7, z, 1.5, B.BlossomLeaves);
}

/** One bamboo stalk with tufts of leaves near its top. */
function bamboo(b: BlueprintBuilder, x: number, z: number, y0: number, top: number): void {
  let y = y0;
  for (; y <= top && free(b, x, y, z); y++) b.set(x, y, z, B.Bamboo);
  const tip = y - 1;
  for (const [dx, dz, dy] of [[1, 0, 0], [-1, 0, -1], [0, 1, -1], [0, -1, -2], [1, 0, -3]] as const) {
    if (tip + dy > y0 + 1 && free(b, x + dx, tip + dy, z + dz)) b.set(x + dx, tip + dy, z + dz, B.BambooLeaves);
  }
  if (free(b, x, tip + 1, z)) b.set(x, tip + 1, z, B.BambooLeaves);
}

function pond(b: BlueprintBuilder): void {
  // ---- thirteen by seven, corners cut back for the lanterns, a dressed kerb all round
  for (let z = 27; z <= 33; z++) for (let x = 18; x <= 30; x++) {
    const corner = Math.min(x - 18, 30 - x) < 2 && Math.min(z - 27, 33 - z) < 2;
    if (corner) { b.set(x, COURT, z, B.Stone); continue; }
    b.set(x, COURT - 1, z, hash(x, 0, z, 9) < 0.3 ? B.CobbleMossy : B.Sand);
    b.set(x, COURT, z, B.Water);
  }
  for (let x = 17; x <= 31; x++) for (const z of [26, 34]) b.set(x, COURT, z, B.Stone);
  for (let z = 26; z <= 34; z++) for (const x of [17, 31]) b.set(x, COURT, z, B.Stone);

  // ---- arched bridge on the axis: three wide between its rails, water running under the crown
  const deck = [3, 3, 4, 4, 4, 4, 4, 3, 3];
  deck.forEach((y, i) => {
    const z = 26 + i;
    b.fill(MID - 2, y, z, MID + 2, y, z, B.PlazaTile);
    if (i === 2 || i === 6) b.fill(MID - 2, 3, z, MID + 2, 3, z, B.Stone);
    for (const x of [MID - 2, MID + 2]) {
      b.set(x, y, z, B.Stone);
      b.set(x, y + 1, z, i % 4 === 0 ? B.Stone : B.WardedWall);
      if (i % 8 === 0) b.set(x, y + 2, z, B.Stone);
    }
  });
}

function gardens(b: BlueprintBuilder): void {
  const bed = (x0: number, z0: number, x1: number, z1: number): void =>
    b.fill(x0, COURT, z0, x1, COURT, z1, (x, _y, z) => (hash(x, 1, z, 15) < 0.14 ? B.CobbleMossy : B.Grass));
  for (const x0 of [16, 28]) for (const z0 of [23, 35]) bed(x0, z0, x0 + 4, z0 + 2);
  // Blossom north-west and south-east, bamboo in the other two corners.
  blossomTree(b, 18, 24, -1);
  blossomTree(b, 30, 36, 1);
  for (const [x, z, h] of [[30, 23, 8], [32, 23, 9], [31, 25, 7]]) bamboo(b, x, z, COURT + 1, h);
  for (const [x, z, h] of [[16, 35, 7], [18, 36, 8], [16, 37, 9]]) bamboo(b, x, z, COURT + 1, h);
  for (const [x, z] of [[20, 23], [16, 25], [28, 37], [32, 35]]) b.set(x, COURT + 1, z, B.CobbleMossy);
  // Groves against the perimeter: beside the hall and behind the wings.
  for (const mx of [(x: number) => x, mirror]) {
    for (let z = 4; z <= 20; z++) b.set(mx(3), COURT, z, B.Grass);
    for (const [z, h] of [[5, 9], [8, 10], [10, 8], [13, 10], [16, 9]]) bamboo(b, mx(3), z, COURT + 1, h);
  }
}

function streetFront(b: BlueprintBuilder): void {
  for (const mx of [(x: number) => x, mirror]) {
    const fill = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, p: B) => b.fill(mx(x0), y0, z0, mx(x1), y1, z1, p);
    // Planting bed below the wall, clipped hedge along its edge.
    fill(2, 1, 45, 14, 1, 46, B.Grass);
    for (let x = 3; x <= 10; x++) if (x % 4 !== 2) setFree(b, mx(x), 2, 46, B.PineLeaves);
    for (const x of [4, 8]) setFree(b, mx(x), 2, 45, B.BlossomLeaves);
    // A pine at each corner.
    b.column(mx(5), 45, 2, 8, B.PineTrunk);
    crown(b, mx(5), 8, 45, 2.3, B.PineLeaves);
    crown(b, mx(5), 10, 45, 1.5, B.PineLeaves);
    b.column(mx(5), 45, 2, 9, B.PineTrunk);
    // Plinths for the guardian lions.
    fill(15, 1, 45, 16, 2, 47, B.Stone);
    fill(15, 3, 45, 16, 3, 47, B.PlazaTile);
  }
}

export function buildGrounds(b: BlueprintBuilder): void {
  pond(b);
  gardens(b);
  streetFront(b);
}
