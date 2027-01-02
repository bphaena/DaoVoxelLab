/** What the three stages are drawn with: basalt columns, burnt ground, eggs, bones, charred timber, and the final bake. Pure logic. */
import { BlockId as B } from '../blocks';
import { BlueprintBuilder, hash, measureCost, type Paint } from '../prefabs/builder';
import { CarveAir, socket, type LocalCell } from '../prefabs/schema';
import { HEART_Z, LAND, MID, PATH, SEED_FOOTPRINT, SEED_HEIGHT, SEED_SIZE, type SeedAnchors, type SeedBlueprint } from './schema';

/** Smooth 0..1 noise over the plan, one bump per `size` voxels. */
export function rolling(x: number, z: number, size: number, seed: number): number {
  const fx = Math.floor(x / size), fz = Math.floor(z / size);
  const ease = (t: number): number => t * t * (3 - 2 * t);
  const tx = ease(x / size - fx), tz = ease(z / size - fz);
  const at = (i: number, k: number): number => hash(fx + i, 0, fz + k, seed);
  return (at(0, 0) * (1 - tx) + at(1, 0) * tx) * (1 - tz) + (at(0, 1) * (1 - tx) + at(1, 1) * tx) * tz;
}

/** A 0..1 value shared by every voxel of one basalt column: the cliffs break into prisms, not into noise. */
export function prism(x: number, z: number, size: number, seed: number): number {
  const fx = Math.floor(x / size), fz = Math.floor(z / size);
  let best = Infinity, value = 0;
  for (let k = -1; k <= 1; k++) for (let i = -1; i <= 1; i++) {
    const cx = fx + i, cz = fz + k;
    const d = Math.hypot((cx + 0.2 + 0.6 * hash(cx, 1, cz, seed)) * size - x, (cz + 0.2 + 0.6 * hash(cx, 2, cz, seed)) * size - z);
    if (d < best) { best = d; value = hash(cx, 3, cz, seed); }
  }
  return value;
}

/** Edge of a basalt column in voxels, shared by shape and colour so that each column keeps one tone. */
export const COLUMN_SIZE = 2.7;
const COLUMN_SEED = 21;
/** 0..1, one value per column: what tone a slab of ground takes. */
export const slabOf = (x: number, z: number, seed: number): number => hash(Math.round(columnOf(x, z) * 997), seed, 0, 20);
export const columnOf = (x: number, z: number): number => prism(x, z, COLUMN_SIZE, COLUMN_SEED);

/** Columnar basalt: one tone per column, a joint across it here and there, the crown paler where the weather got at it. */
export const BASALT: Paint = (x, y, z) => {
  const c = columnOf(x, z), h = hash(x, y, z, 22), joint = (y + Math.floor(c * 29)) % 7 === 0;
  if (joint) return h < 0.75 && c < 0.78 ? B.RoofRidge : B.RoofSlate;
  if (c < 0.36) return h < 0.05 ? B.CaveStone : B.RoofSlate;
  if (c < 0.82) return h < 0.05 ? B.RoofSlate : B.CaveStone;
  return h < 0.08 ? B.CaveStone : B.Stone;
};
/** Burnt through. */
export const CHAR: Paint = (x, y, z) => (hash(x, y, z, 23) < 0.35 ? B.RoofSlate : B.RoofRidge);
/** Timber that has been in the fire: still wood in places. */
export const CHARRED_WOOD: Paint = (x, y, z) => { const h = hash(x, y, z, 24); return h < 0.34 ? B.WoodDark : h < 0.9 ? B.RoofRidge : B.PineTrunk; };
/** Old bone. No theme repaints sand, so it stays bone in every region. */
export const BONE: Paint = (x, y, z) => (hash(x, y, z, 25) < 0.16 ? B.PlazaTile : B.Sand);

/** The ragged edge of the plot: a rounded square, always whole along the way in and behind the hoard. */
export function onPlot(x: number, z: number): boolean {
  const dx = Math.abs(x - MID), dz = Math.abs(z - MID);
  if (z > MID && dx <= PATH + 1) return true;
  if (z < MID && dx <= 10) return true;
  return (dx ** 6 + dz ** 6) ** (1 / 6) <= 20.9 - 1.9 * rolling(x, z, 4, 26);
}

/** `set` that ignores cells outside the plot. */
export function put(b: BlueprintBuilder, x: number, y: number, z: number, paint: Paint): void {
  if (b.grid.inside(x, y, z)) b.set(x, y, z, paint);
}

/** Solid ground up to `height(x, z)` under open sky. Columns off the ragged plot are left to the world. */
export function terrain(b: BlueprintBuilder, height: (x: number, z: number) => number, top: (x: number, y: number, z: number) => B): void {
  for (let z = 0; z < SEED_SIZE; z++) for (let x = 0; x < SEED_SIZE; x++) {
    if (!onPlot(x, z)) continue;
    const h = height(x, z);
    if (h > 0) b.fill(x, 0, z, x, h - 1, z, BASALT);
    b.set(x, h, z, top(x, h, z));
    b.fill(x, h + 1, z, x, SEED_HEIGHT - 1, z, B.Air);
  }
}

/** Top of the drawn ground or of whatever stands in the column. */
export function topOf(b: BlueprintBuilder, x: number, z: number, from = SEED_HEIGHT - 1): number {
  let y = from;
  while (y >= 0 && !b.grid.isBlock(x, y, z)) y--;
  return y;
}

/** First free cell above the ground of a column. */
export const feet = (b: BlueprintBuilder, x: number, z: number, from?: number): LocalCell => ({ x, y: topOf(b, x, z, from) + 1, z });

/** A limb through `points`, one voxel thick, always joined face to face. */
export function limb(b: BlueprintBuilder, points: readonly (readonly [number, number, number])[], paint: Paint): void {
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i], c = points[i + 1];
    let [x, y, z] = a;
    const n = Math.max(1, Math.abs(c[0] - a[0]) + Math.abs(c[1] - a[1]) + Math.abs(c[2] - a[2]));
    put(b, x, y, z, paint);
    for (let s = 1; s <= n; s++) {
      const t = s / n;
      const ex = a[0] + (c[0] - a[0]) * t - x, ey = a[1] + (c[1] - a[1]) * t - y, ez = a[2] + (c[2] - a[2]) * t - z;
      if (Math.abs(ey) >= Math.abs(ex) && Math.abs(ey) >= Math.abs(ez)) y += Math.sign(ey);
      else if (Math.abs(ex) >= Math.abs(ez)) x += Math.sign(ex);
      else z += Math.sign(ez);
      put(b, x, y, z, paint);
    }
  }
}

// ============================================================================ crags

/** The four perches, the same columns in every stage: two crags flank the cliff, two stand over the way in. */
export const PERCHES = [[4, 7], [36, 7], [4, 27], [36, 27]] as const;

/**
 * Height a perch crag asks for at a column, or -Infinity outside it: a flat crown of `flat` voxels round the
 * middle, then broken columns falling away to `foot` at distance `reach`.
 */
export function cragHeight(x: number, z: number, [px, pz]: readonly [number, number], top: number, foot: number, reach: number): number {
  const d = Math.max(Math.abs(x - px), Math.abs(z - pz)), r = Math.hypot(x - px, z - pz);
  if (d <= 1) return top;
  if (r > reach) return -Infinity;
  const k = (r - 1) / (reach - 1);
  return Math.round(top - 1 - (top - foot) * k ** 0.75 * (0.55 + 0.75 * columnOf(x, z)));
}

// ============================================================================ dressing

/** Egg profiles: radius of every course, from the bottom up. */
const EGGS = { great: [1.5, 2.3, 2.3, 2.3, 1.5, 0.5], egg: [1.1, 1.5, 1.5, 1.1, 0.5], small: [1.1, 1.5, 1.1, 0.5] } as const;
/**
 * A wyvern egg standing on y, warm shell blotched with ember red. `lit` shell cells (course, dx), on the side
 * that faces south, have gone thin enough to show the light inside.
 */
export function egg(b: BlueprintBuilder, x: number, y: number, z: number, size: keyof typeof EGGS, lit: readonly (readonly [number, number])[], seed: number): void {
  EGGS[size].forEach((r, k) => {
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
      if (Math.hypot(dx, dz) > r) continue;
      const h = hash(x + dx, y + k, z + dz, seed);
      put(b, x + dx, y + k, z + dz, k === 0 ? B.RedRockDark : h < 0.13 ? B.RedRock : B.PlasterWarm);
    }
  });
  for (const [k, dx] of lit) {
    let dz = 3;
    while (dz > -3 && !(Math.hypot(dx, dz) <= EGGS[size][k])) dz--;
    put(b, x + dx, y + k, z + dz, B.Lantern);
  }
}

/** A hatched shell: the lower half, torn along the edge. */
export function eggshell(b: BlueprintBuilder, x: number, y: number, z: number, seed: number): void {
  for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
    const d = Math.hypot(dx, dz);
    if (d > 2.3) continue;
    put(b, x + dx, y, z + dz, d > 1.2 ? B.PlasterWarm : B.RedRockDark);
    if (d > 1.5) for (let k = 1; k <= 1 + Math.floor(hash(dx, 0, dz, seed) * 2.6); k++) put(b, x + dx, y + k, z + dz, hash(dx, k, dz, seed) < 0.3 ? B.RedRock : B.PlasterWarm);
  }
}

/** A nest wall: dragged trunks laid round `r`, the gaps listed in `open` (degrees from south, positive east) left free. */
export function nestRing(b: BlueprintBuilder, cx: number, cz: number, floorY: number, r: number, open: readonly (readonly [number, number])[], seed: number, ok: (x: number, z: number) => boolean = () => true): void {
  const shut = (x: number, z: number): boolean => {
    const a = (Math.atan2(x - cx, z - cz) * 180) / Math.PI;
    return ok(x, z) && !open.some(([m, w]) => Math.abs(((a - m + 540) % 360) - 180) < w);
  };
  for (let z = Math.floor(cz - r - 2); z <= cz + r + 2; z++) for (let x = Math.floor(cx - r - 2); x <= cx + r + 2; x++) {
    const d = Math.hypot(x - cx, z - cz);
    if (d < r - 0.8 || d > r + 1.1 || !shut(x, z) || !b.grid.inside(x, floorY, z)) continue;
    const g = topOf(b, x, z, floorY + 3);
    if (g < floorY) continue; // past the lip of the ledge
    const h = floorY + 1 + (hash(x, 1, z, seed) < 0.35 ? 1 : 0);
    for (let y = g + 1; y <= h; y++) put(b, x, y, z, CHARRED_WOOD);
  }
  // Broken ends stick out of it all round.
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + hash(i, 1, 0, seed) * 0.3, x = Math.round(cx + Math.sin(a) * r), z = Math.round(cz + Math.cos(a) * r);
    if (!shut(x, z) || !b.grid.inside(x, 0, z)) continue;
    const y = topOf(b, x, z, floorY + 4), out = 1.5 + hash(i, 2, 0, seed) * 1.6;
    const ex = Math.round(x + Math.sin(a) * out), ez = Math.round(z + Math.cos(a) * out);
    if (ok(ex, ez)) limb(b, [[x, y, z], [ex, y + 1 + (i % 3 === 0 ? 2 : 1), ez]], i % 2 ? B.PineTrunk : CHARRED_WOOD);
  }
}

/** The ribs of something large, still standing: pairs of curved bones along a half-buried spine. */
export function ribcage(b: BlueprintBuilder, x: number, z: number, along: 'x' | 'z', ribs: readonly number[]): void {
  const at = (u: number, w: number): [number, number] => (along === 'x' ? [x + u, z + w] : [x + w, z + u]);
  const y = Math.min(...ribs.map((_, i) => { const [px, pz] = at(i * 2, 0); return topOf(b, px, pz); }));
  for (let u = -1; u < ribs.length * 2; u++) { const [px, pz] = at(u, 0); const g = topOf(b, px, pz); put(b, px, Math.max(g, y) + 1, pz, BONE); }
  ribs.forEach((tall, i) => {
    for (const s of [-1, 1]) {
      const w = tall > 4 ? 3 : 2;
      const p = (o: number, h: number): [number, number, number] => { const [px, pz] = at(i * 2, s * o); return [px, h, pz]; };
      const [gx, , gz] = p(w, 0), g = topOf(b, gx, gz);
      limb(b, [p(1, y + 1), p(w, y + 1)], BONE);
      limb(b, [p(w, Math.min(g, y) + 1), p(w, y + tall - 1), p(w - 1, y + tall)], BONE);
    }
  });
}

/** A horned beast's skull, looking south. */
export function beastSkull(b: BlueprintBuilder, x: number, z: number): void {
  const y = topOf(b, x, z) + 1;
  b.fill(x - 1, y, z - 1, x + 1, y + 2, z, BONE);
  b.fill(x - 1, y, z + 1, x + 1, y, z + 1, BONE);
  b.set(x, y + 1, z + 1, BONE);
  for (const s of [-1, 1]) {
    b.set(x + s, y + 1, z, B.RoofRidge);
    limb(b, [[x + s, y + 2, z - 1], [x + s * 3, y + 2, z - 1], [x + s * 3, y + 4, z - 1]], BONE);
  }
}

/** A dead pine burnt to a spike, with two stubs of bough. Leans by `lean` voxels over its height. */
export function snag(b: BlueprintBuilder, x: number, z: number, tall: number, lean: number): void {
  const y = topOf(b, x, z) + 1, mid = y + Math.round(tall * 0.5);
  limb(b, [[x, y, z], [x, mid, z], [x + lean, mid + 1, z], [x + lean, y + tall, z]], CHARRED_WOOD);
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (hash(x + dx, 0, z + dz, 27) < 0.6) { const g = topOf(b, x + dx, z + dz); if (g < y + 1) b.fill(x + dx, g + 1, z + dz, x + dx, y, z + dz, CHARRED_WOOD); }
  limb(b, [[x, mid - 1, z], [x - Math.sign(lean || 1) * 2, mid, z], [x - Math.sign(lean || 1) * 2, mid + 1, z]], CHARRED_WOOD);
  limb(b, [[x + lean, mid + 2, z], [x + lean, mid + 3, z + 2]], CHARRED_WOOD);
}

/** Cells of a crack that starts at (x, z) heading `deg` (0 = south, 90 = east) and wanders for `n` voxels. */
export function crackLine(x: number, z: number, deg: number, n: number, seed: number): [number, number][] {
  const out: [number, number][] = [];
  let a = (deg * Math.PI) / 180, px = x, pz = z;
  for (let i = 0; i < n; i++) {
    const q: [number, number] = [Math.round(px), Math.round(pz)], last = out[out.length - 1];
    if (!last || last[0] !== q[0] || last[1] !== q[1]) {
      if (last && last[0] !== q[0] && last[1] !== q[1]) out.push([q[0], last[1]]);
      out.push(q);
    }
    a += (hash(i >> 1, seed, 1, 28) - 0.5) * 0.9;
    px += Math.sin(a) * 0.9; pz += Math.cos(a) * 0.9;
  }
  return out;
}

/** Lay cracks into the top layer of the ground: cooling rock at the edges, molten in the cells numbered in `lit`. */
export function groundCrack(b: BlueprintBuilder, cells: readonly (readonly [number, number])[], lit: readonly number[] = []): void {
  cells.forEach(([x, z], i) => { if (b.grid.inside(x, 0, z) && onPlot(x, z)) b.set(x, topOf(b, x, z), z, lit.includes(i) ? B.OvenGlow : i % 3 === 2 ? B.RedRockDark : B.RedRock); });
}

// ============================================================================ bake

/** Take away every block that does not hang together, face to face, down to the bottom layer. */
function pruneFloating(b: BlueprintBuilder): void {
  const g = b.grid, seen = new Uint8Array(g.cells.length), stack: number[] = [];
  const visit = (x: number, y: number, z: number): void => {
    if (!g.isBlock(x, y, z) || seen[g.index(x, y, z)]) return;
    seen[g.index(x, y, z)] = 1;
    stack.push(x, y, z);
  };
  for (let z = 0; z < g.d; z++) for (let x = 0; x < g.w; x++) visit(x, 0, z);
  while (stack.length) {
    const z = stack.pop()!, y = stack.pop()!, x = stack.pop()!;
    visit(x + 1, y, z); visit(x - 1, y, z);
    visit(x, y + 1, z); visit(x, y - 1, z);
    visit(x, y, z + 1); visit(x, y, z - 1);
  }
  g.forEach((x, y, z) => { if (g.isBlock(x, y, z) && !seen[g.index(x, y, z)]) g.set(x, y, z, CarveAir); });
}

/** Columns every stage agrees on. */
const COLUMN = { entrance: [MID, SEED_SIZE - 1], playerStart: [MID, 33], heart: [MID, HEART_Z], lootSpot: [MID, 9] } as const;
export const HOARD = [MID, 4] as const;
const BROOD = [[13, 15], [27, 15], [27, 29], [13, 29]] as const;

export type SeedSpec = Pick<SeedBlueprint, 'id' | 'name' | 'stage' | 'clear'> & {
  /** Draws the stage; returns the height to look down from for the hoard (it may lie under a vault). */
  build(b: BlueprintBuilder): { hoardUnder?: number };
};

/** Draw a stage and read its anchors and its bill of materials off the finished voxels. */
export function defineSeed(spec: SeedSpec): SeedBlueprint {
  const { build, ...rest } = spec;
  const b = new BlueprintBuilder(SEED_SIZE, SEED_HEIGHT, SEED_SIZE);
  const { hoardUnder } = build(b);
  pruneFloating(b);
  const at = ([x, z]: readonly [number, number]): LocalCell => feet(b, x, z);
  const anchors: SeedAnchors = {
    entrance: at(COLUMN.entrance), playerStart: at(COLUMN.playerStart), heart: at(COLUMN.heart), lootSpot: at(COLUMN.lootSpot),
    hoardSpot: feet(b, HOARD[0], HOARD[1], hoardUnder),
    broodSpots: BROOD.map(at),
    perchSpots: PERCHES.map(at),
    skySpot: { x: MID, y: 27, z: HEART_Z },
    hoverSpots: [[0, -7], [8, 0], [0, 7], [-8, 0]].map(([dx, dz]) => ({ x: MID + dx, y: 12, z: HEART_Z + dz })),
  };
  for (const k of ['entrance', 'playerStart', 'lootSpot', 'hoardSpot'] as const) b.spot(k, anchors[k].x, anchors[k].y, anchors[k].z);
  anchors.broodSpots.forEach((p, i) => b.spot(`brood ${i}`, p.x, p.y, p.z));
  return {
    ...rest,
    footprint: SEED_FOOTPRINT,
    dims: { x: SEED_SIZE, y: SEED_HEIGHT, z: SEED_SIZE },
    placement: 'surface',
    category: 'bandit',
    groundY: LAND,
    sockets: [socket('S', MID, 'arch', anchors.entrance.y)],
    materialCost: measureCost(b.grid),
    spots: b.spots,
    fixtures: b.fixtures,
    swappableWith: (['wyvern_seed_clutch', 'wyvern_seed_roost', 'wyvern_seed_lair'] as const).filter((id) => id !== spec.id),
    grid: b.grid,
    anchors,
  };
}
