/**
 * Stage 3, the Wrathful Thunder Crucible: the peak has burst. A sunken arena with the thunder seal laid
 * in its floor, four obelisks of split granite at the corners, bronze rods along the rim, and in the
 * north a great hoop of drums with a bolt standing in it. Over the floor there is only sky.
 */
import { BlockId as B } from '../blocks';
import { hash, type BlueprintBuilder, type Paint } from '../prefabs/builder';
import type { LocalCell } from '../prefabs/schema';
import { GRANITE, crag, defineSeed, drum, leiwen, put, terrain, topOf, whorl } from './kit';
import { LAND, MID, PATH, SEED_HEIGHT } from './schema';

const HALF = 13;
const cheb = (dx: number, dz: number): number => Math.max(Math.abs(dx), Math.abs(dz));

/** Floor, three steps, then a torn rim. */
function height(x: number, z: number): number {
  const dx = x - MID, dz = z - MID, d = cheb(dx, dz);
  if (d <= HALF) return 0;
  const step = Math.min(LAND, d - HALF);
  if (d < 17 || (dz > 0 && Math.abs(dx) <= PATH + 1) || (dz < 0 && Math.abs(dx) <= 9)) return step;
  const north = (1 - dz / Math.hypot(dx, dz)) / 2, c = crag(x, z, 3.6, 91);
  return c < 0.35 ? step : step + Math.round((c - 0.3) * (4 + 5 * north)) - (d >= 20 ? 1 : 0);
}

/** Distance from the jagged line that runs out from the seal along one of the four directions; Infinity past its ends. */
function bolt(dx: number, dz: number): number {
  let best = Infinity;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2, u = dx * Math.cos(a) + dz * Math.sin(a), v = -dx * Math.sin(a) + dz * Math.cos(a);
    if (u < 6 || u > 11.2) continue;
    // Two strokes of a zigzag.
    const k = u < 8.4 ? (u - 6) / 2.4 : (u - 8.4) / 2.8;
    best = Math.min(best, Math.abs(v - (u < 8.4 ? 1.4 - 2.4 * k : 1.2 - 1.2 * k)));
  }
  return best;
}

/** The thunder seal. */
function seal(x: number, z: number): B {
  const dx = x - MID, dz = z - MID, r = Math.hypot(dx, dz), d = cheb(dx, dz), h = hash(x, 0, z, 92);
  if (r < 0.5) return B.SpiritCrystal;
  if (r < 1.5) return B.GoldTrim;
  if (r < 5.3) return whorl(dx, dz, 5.3) >= 0 ? (h < 0.1 ? B.Cobble : B.PlazaTile) : B.RoofRidge;
  if (r < 6.1) return B.GoldTrim;
  // Squared spirals round the square edge, inside a bronze line.
  if (d === HALF) return B.RoofSlate;
  if (d === HALF - 1 && Math.min(Math.abs(dx), Math.abs(dz)) > 2) return B.GoldTrim;
  const corner = Math.abs(dx) >= 7 && Math.abs(dz) >= 7 && d <= 11;
  if (corner) {
    if (Math.abs(dx) === 9 && Math.abs(dz) === 9) return B.SpiritCrystal;
    return leiwen(dx > 0 ? dx - 7 : -dx - 7, dz > 0 ? dz - 7 : -dz - 7) ? B.PlazaTile : B.RoofRidge;
  }
  if (bolt(dx, dz) < 0.85) return h < 0.12 ? B.Cobble : B.PlazaTile;
  return h < 0.07 ? B.RoofSlate : B.CaveStone;
}

function ground(x: number, y: number, z: number): B {
  const dx = x - MID, dz = z - MID, d = cheb(dx, dz), h = hash(x, y, z, 93);
  if (d <= HALF) return seal(x, z);
  if (dz > 0 && Math.abs(dx) <= PATH) return Math.abs(dx) === PATH ? B.RoofSlate : h < 0.25 ? B.Cobble : B.PlazaTile;
  if (d <= HALF + 3 && y <= LAND) return h < 0.16 ? B.Cobble : d % 2 ? B.Stone : B.RoofSlate;
  return h < 0.3 ? B.CaveStone : h < 0.42 ? B.Cobble : h < 0.5 ? B.RoofSlate : B.Stone;
}

/**
 * A granite obelisk split from crown to foot. Two slabs stand either side of a dark seam that runs the way
 * `alongX` says, lit where the storm still sits in it; above the collar they part, and one has lost its head.
 */
function obelisk(b: BlueprintBuilder, cx: number, cz: number, tall: number, alongX: boolean, lit: readonly number[]): LocalCell[] {
  const sx = Math.sign(cx - MID), sz = Math.sign(cz - MID);
  // (u across the seam, w along it)
  const at = (u: number, y: number, w: number, p: Paint): void => (alongX ? put(b, cx + w, y, cz + u, p) : put(b, cx + u, y, cz + w, p));
  const base = LAND + 1;
  for (let u = -3; u <= 3; u++) for (let w = -3; w <= 3; w++) {
    if (Math.abs(u) + Math.abs(w) > 5) continue;
    const x = alongX ? cx + w : cx + u, z = alongX ? cz + u : cz + w;
    if (cheb(x - MID, z - MID) <= HALF) continue;
    for (let y = 0; y <= base; y++) at(u, y, w, y === base ? (Math.abs(u) === 3 || Math.abs(w) === 3 ? B.RoofSlate : B.CaveStone) : GRANITE);
  }
  const stone: Paint = (x, y, z) => {
    const h = hash(x, y, z, 94);
    return h < 0.12 ? B.Cobble : h < 0.2 ? B.CaveStone : B.Stone;
  };
  const collar = base + Math.round(tall * 0.66), top = base + tall;
  const short = top - 5, tips: LocalCell[] = [];
  const shorter = (alongX ? sz : sx) > 0 ? 1 : -1;
  for (let y = base + 1; y <= top; y++) {
    const k = (y - base) / tall, w = k < 0.3 ? 2 : k < 0.86 ? (k < 0.66 ? 2 : 1) : k < 0.95 ? 1 : 0;
    const parted = y > collar + 1, thick = k < 0.45 ? 2 : k < 0.9 ? 2 : 1;
    for (const s of [-1, 1]) {
      if (s === shorter && y > short - 0) continue;
      for (let i = 1; i <= thick; i++) for (let j = -w; j <= w; j++) {
        // Chamfered corners; the torn head of the shorter half.
        if (i === 2 && Math.abs(j) === w && w > 1 && k > 0.12) continue;
        if (s === shorter && y > short - 3 && i * 2 + j > short - y + 1) continue;
        const u = s * (i + (parted && y < top - 1 ? 0 : 0));
        const edge = i === thick || Math.abs(j) === w;
        at(u, y, j, y === collar || y === base + 4 ? B.GoldTrim : y === collar - 1 || y === base + 3 ? B.RoofRidge : edge && y % 7 === 0 ? B.PlazaTile : stone);
      }
    }
    if (!parted) {
      for (let j = -w + 1; j <= w - 1; j++) at(0, y, j, lit.includes(y - base) && Math.abs(j) === w - 1 && (alongX ? j * sx : j * sz) < 0 ? B.SpiritLantern : B.RoofRidge);
      if (y === collar || y === base + 1 || y === base + 2) for (const j of [-w, w]) at(0, y, j, y === collar ? B.GoldTrim : stone);
    }
  }
  const tx = alongX ? cx : cx - shorter, tz = alongX ? cz - shorter : cz;
  tips.push({ x: tx, y: topOf(b, tx, tz), z: tz });
  return tips;
}

/** Bronze lightning rod: stone foot, copper-banded mast, three dished collars, a forked tip round a caught spark. */
function rod(b: BlueprintBuilder, x: number, z: number, tall: number): LocalCell {
  const out = (x - MID) ** 2 > (z - MID) ** 2, y0 = LAND + 1;
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    for (let y = 0; y <= y0 + 1; y++) if (y <= y0 || dx * dz === 0) b.set(x + dx, y, z + dz, y === y0 + 1 ? B.IronBlock : y === y0 ? B.RoofSlate : GRANITE);
  }
  const top = y0 + tall;
  b.column(x, z, y0 + 2, top, (_x, y) => (y % 5 === 0 ? B.GoldTrim : B.Brick));
  const plus = (y: number, n: number, p: B): void => { for (let i = 1; i <= n; i++) for (const [dx, dz] of [[i, 0], [-i, 0], [0, i], [0, -i]]) put(b, x + dx, y, z + dz, p); };
  plus(y0 + 3, 1, B.IronBlock);
  [0.5, 0.64, 0.78].forEach((k, i) => plus(y0 + Math.round(tall * k), i === 0 ? 2 : 1, i === 1 ? B.IronBlock : B.GoldTrim));
  // The fork stands along the rim, so it reads from the arena.
  const [fx, fz] = out ? [0, 1] : [1, 0];
  for (const s of [-1, 1]) {
    put(b, x + fx * s, top - 1, z + fz * s, B.GoldTrim);
    put(b, x + fx * 2 * s, top - 1, z + fz * 2 * s, B.GoldTrim);
    b.fill(x + fx * 2 * s, top, z + fz * 2 * s, x + fx * 2 * s, top + 2, z + fz * 2 * s, B.GoldTrim);
  }
  b.set(x, top + 1, z, B.SpiritLantern);
  b.set(x, top + 2, z, B.GoldTrim);
  b.set(x, top + 3, z, B.GoldTrim);
  return { x, y: top + 3, z };
}

/** The Thunder God's own sign: seven drums on a bronze hoop, a bolt standing in the middle. */
function drumHoop(b: BlueprintBuilder): LocalCell {
  const cy = 18, z = 2, R = 9;
  // Stepped plinth, with the hoop's two haunches growing out of it.
  b.fill(MID - 9, 0, 0, MID + 9, LAND, 3, GRANITE);
  b.fill(MID - 8, LAND + 1, 1, MID + 8, LAND + 1, 3, (x) => (Math.abs(x - MID) === 8 ? B.RoofSlate : B.CaveStone));
  b.fill(MID - 6, LAND + 2, 1, MID + 6, LAND + 3, 2, (x, y) => (y === LAND + 3 && Math.abs(x - MID) % 3 === 0 ? B.GoldTrim : B.RoofSlate));
  for (const s of [-1, 1]) for (let y = LAND + 4; y <= cy - 4; y++) {
    const w = y < LAND + 7 ? 2 : 1;
    for (let i = 0; i < w; i++) b.fill(MID + s * (7 - i), y, 1, MID + s * (7 - i), y, 2, GRANITE);
  }
  for (let dy = -R - 1; dy <= R + 1; dy++) for (let dx = -R - 1; dx <= R + 1; dx++) {
    const d = Math.hypot(dx, dy);
    if (d >= R - 1 && d < R + 0.5) for (let k = 0; k < 2; k++) b.set(MID + dx, cy + dy, z - k, d < R - 0.2 ? B.RoofRidge : B.IronBlock);
  }
  // The bolt, thickest at the top, standing on the plinth.
  const spine: readonly (readonly [number, number])[] = [[4, 7], [-2, 1], [2, 1], [-3, -6], [-1, -8]];
  for (let i = 0; i + 1 < spine.length; i++) {
    const [x0, y0] = spine[i], [x1, y1] = spine[i + 1], n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2;
    for (let s = 0; s <= n; s++) {
      const px = Math.round(x0 + ((x1 - x0) * s) / n), py = Math.round(y0 + ((y1 - y0) * s) / n);
      for (let w = 0; w < (i < 2 ? 3 : 2); w++) b.set(MID + px + w - 1, cy + py, z, B.GoldTrim);
    }
  }
  for (const [dx, dy] of [[1, 4], [0, 1], [-1, -3]]) b.set(MID + dx, cy + dy, z, B.SpiritLantern);
  for (let i = -3; i <= 3; i++) {
    const a = (i * 45 * Math.PI) / 180, dx = Math.round(Math.sin(a) * R), dy = Math.round(Math.cos(a) * R);
    drum(b, MID + dx, cy + dy, z + 1, 3.3, 3);
    b.set(MID + dx, cy + dy, z + 1, B.RoofRidge);
  }
  return { x: MID, y: topOf(b, MID, z), z };
}

/** Two bronze-capped posts at the head of the steps. */
function gate(b: BlueprintBuilder): void {
  for (const s of [-1, 1]) {
    const x = MID + s * (PATH + 2);
    b.fill(x - 1, LAND + 1, 36, x + 1, LAND + 2, 38, GRANITE);
    b.fill(x, LAND + 3, 37, x, LAND + 7, 37, (_x, y) => (y === LAND + 5 ? B.GoldTrim : B.RoofSlate));
    b.set(x, LAND + 8, 37, B.SpiritLantern);
    b.set(x, LAND + 9, 37, B.GoldTrim);
  }
}

export const thunderSeedCrucible = defineSeed({
  id: 'thunder_seed_crucible',
  name: 'Thunder Peak: Wrathful Crucible',
  stage: 3,
  clear: { min: { x: MID - HALF, y: 1, z: MID - HALF }, max: { x: MID + HALF, y: SEED_HEIGHT - 1, z: MID + HALF } },
  build(b) {
    terrain(b, height, ground);
    gate(b);
    const strikePoints = [
      ...obelisk(b, 3, 3, 29, false, [6, 11, 16]), ...obelisk(b, 37, 3, 26, false, [7, 12, 15]),
      ...obelisk(b, 37, 37, 20, true, [6, 11]), ...obelisk(b, 3, 37, 23, true, [6, 12]),
      rod(b, 2, 14, 17), rod(b, 38, 14, 19), rod(b, 2, 27, 15), rod(b, 38, 27, 13), rod(b, 11, 38, 13), rod(b, 29, 38, 15),
      drumHoop(b),
    ];
    return { strikePoints };
  },
});
