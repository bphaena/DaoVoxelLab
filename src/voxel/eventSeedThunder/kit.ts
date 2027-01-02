/** What the three stages are drawn with: mountain rock, split shafts, round drums, and the final bake. Pure logic. */
import { BlockId as B } from '../blocks';
import { BlueprintBuilder, hash, measureCost, type Paint } from '../prefabs/builder';
import { CarveAir, socket, type LocalCell } from '../prefabs/schema';
import { LAND, MID, PATH, SEED_FOOTPRINT, SEED_HEIGHT, SEED_SIZE, type SeedAnchors, type SeedBlueprint, type SeedBox } from './schema';

/** Smooth 0..1 noise over the plan, one bump per `size` voxels. */
export function rolling(x: number, z: number, size: number, seed: number): number {
  const fx = Math.floor(x / size), fz = Math.floor(z / size);
  const ease = (t: number): number => t * t * (3 - 2 * t);
  const tx = ease(x / size - fx), tz = ease(z / size - fz);
  const at = (i: number, k: number): number => hash(fx + i, 0, fz + k, seed);
  return (at(0, 0) * (1 - tx) + at(1, 0) * tx) * (1 - tz) + (at(0, 1) * (1 - tx) + at(1, 1) * tx) * tz;
}

/** A 0..1 value shared by every column of one crag: rock breaks into blocks, not into noise. */
export function crag(x: number, z: number, size: number, seed: number): number {
  const fx = Math.floor(x / size), fz = Math.floor(z / size);
  let best = Infinity, value = 0;
  for (let k = -1; k <= 1; k++) for (let i = -1; i <= 1; i++) {
    const cx = fx + i, cz = fz + k;
    const d = Math.hypot((cx + hash(cx, 1, cz, seed)) * size - x, (cz + hash(cx, 2, cz, seed)) * size - z);
    if (d < best) { best = d; value = hash(cx, 3, cz, seed); }
  }
  return value;
}

/** Storm-beaten granite lying in beds: grey, a dark course, a pale one. */
export const GRANITE: Paint = (x, y, z) => {
  const bed = Math.floor(y + rolling(x, z, 8, 31) * 2.5) % 6, h = hash(x, y, z, 32);
  if (bed === 4) return h < 0.7 ? B.CaveStone : B.Stone;
  if (bed === 1) return h < 0.55 ? B.Cobble : B.Stone;
  return h < 0.1 ? B.Cobble : h < 0.17 ? B.CaveStone : B.Stone;
};
/** Burnt black, cracked to slate. */
export const CHAR: Paint = (x, y, z) => (hash(x, y, z, 33) < 0.3 ? B.RoofSlate : B.RoofRidge);

/** The ragged edge of the plot: a rounded square, always whole along the way in. */
export function onPlot(x: number, z: number): boolean {
  const dx = Math.abs(x - MID), dz = Math.abs(z - MID);
  if (z > MID && dx <= PATH + 1) return true;
  return (dx ** 6 + dz ** 6) ** (1 / 6) <= 20.9 - 1.9 * rolling(x, z, 4, 34);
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
    if (h > 0) b.fill(x, 0, z, x, h - 1, z, GRANITE);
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
export function limb(b: BlueprintBuilder, points: readonly LocalCell[], paint: Paint): void {
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i], c = points[i + 1];
    let { x, y, z } = a;
    const n = Math.max(1, Math.abs(c.x - a.x) + Math.abs(c.y - a.y) + Math.abs(c.z - a.z));
    put(b, x, y, z, paint);
    for (let s = 1; s <= n; s++) {
      const t = s / n;
      const ex = a.x + (c.x - a.x) * t - x, ey = a.y + (c.y - a.y) * t - y, ez = a.z + (c.z - a.z) * t - z;
      if (Math.abs(ey) >= Math.abs(ex) && Math.abs(ey) >= Math.abs(ez)) y += Math.sign(ey);
      else if (Math.abs(ex) >= Math.abs(ez)) x += Math.sign(ex);
      else z += Math.sign(ez);
      put(b, x, y, z, paint);
    }
  }
}

/** A drum seen from the south: pale hide, studded rim, lacquered barrel `deep` voxels long. */
export function drum(b: BlueprintBuilder, cx: number, cy: number, z: number, r: number, deep: number): void {
  const R = Math.ceil(r);
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
    const d = Math.hypot(dx, dy);
    if (d > r) continue;
    const rim = d > r - 0.9;
    for (let k = 0; k < deep; k++) {
      const face = k === 0 || k === deep - 1;
      put(b, cx + dx, cy + dy, z - k, rim ? (face && (dx === 0 || dy === 0) ? B.GoldTrim : B.Vermilion) : B.Plaster);
    }
  }
}

/** Which of the three curling arms of the thunder whorl a point lies in, or -1 in the gaps between them. */
export function whorl(dx: number, dz: number, r: number): number {
  const d = Math.hypot(dx, dz);
  if (d > r) return -1;
  const turn = (Math.atan2(dz, dx) / (2 * Math.PI) + 1 + d / (r * 1.7)) * 3;
  const part = turn - Math.floor(turn);
  return part < 0.52 ? Math.floor(turn) % 3 : -1;
}

/** One 5 x 5 tile of the squared thunder spiral (leiwen). True on the raised line. */
const LEIWEN = ['#####', '#...#', '#.#.#', '#.###', '#....'];
export const leiwen = (u: number, v: number): boolean => LEIWEN[((v % 5) + 5) % 5][((u % 5) + 5) % 5] === '#';

// ============================================================================ bake

export const inBox = (q: SeedBox, x: number, y: number, z: number): boolean =>
  x >= q.min.x && x <= q.max.x && y >= q.min.y && y <= q.max.y && z >= q.min.z && z <= q.max.z;

/** Take away every block that does not hang together, face to face, down to the bottom layer. Declared floaters stay. */
function pruneFloating(b: BlueprintBuilder, floating: readonly SeedBox[]): void {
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
  g.forEach((x, y, z) => {
    if (g.isBlock(x, y, z) && !seen[g.index(x, y, z)] && !floating.some((q) => inBox(q, x, y, z))) g.set(x, y, z, CarveAir);
  });
}

/** Columns every stage agrees on. */
const COLUMN = { entrance: [MID, SEED_SIZE - 1], playerStart: [MID, 31], heart: [MID, MID], lootSpot: [MID, 4] } as const;
const SUMMON = [[12, 12], [28, 12], [28, 28], [12, 28]] as const;

export type SeedSpec = Pick<SeedBlueprint, 'id' | 'name' | 'stage' | 'clear'> & {
  /** Draws the stage; returns where bolts would land and what hangs in the air. */
  build(b: BlueprintBuilder): { strikePoints: LocalCell[]; floating?: SeedBox[] };
};

/** Draw a stage and read its anchors and its bill of materials off the finished voxels. */
export function defineSeed(spec: SeedSpec): SeedBlueprint {
  const { build, ...rest } = spec;
  const b = new BlueprintBuilder(SEED_SIZE, SEED_HEIGHT, SEED_SIZE);
  const { strikePoints, floating = [] } = build(b);
  pruneFloating(b, floating);
  const at = ([x, z]: readonly [number, number]): LocalCell => feet(b, x, z);
  const anchors: SeedAnchors = {
    entrance: at(COLUMN.entrance), playerStart: at(COLUMN.playerStart), heart: at(COLUMN.heart),
    // Under the open sky or under a hanging stone: the ground, not what floats over it.
    lootSpot: feet(b, COLUMN.lootSpot[0], COLUMN.lootSpot[1], LAND + 3),
    summonSpots: SUMMON.map(at),
    skySpot: { x: MID, y: 28, z: MID },
    hoverSpots: [[0, -8], [8, 0], [0, 8], [-8, 0]].map(([dx, dz]) => ({ x: MID + dx, y: 10, z: MID + dz })),
    strikePoints,
  };
  for (const k of ['entrance', 'playerStart', 'lootSpot'] as const) b.spot(k, anchors[k].x, anchors[k].y, anchors[k].z);
  anchors.summonSpots.forEach((p, i) => b.spot(`summon ${i}`, p.x, p.y, p.z));
  return {
    ...rest,
    footprint: SEED_FOOTPRINT,
    dims: { x: SEED_SIZE, y: SEED_HEIGHT, z: SEED_SIZE },
    placement: 'surface',
    category: 'sect',
    groundY: LAND,
    sockets: [socket('S', MID, 'arch', anchors.entrance.y)],
    materialCost: measureCost(b.grid),
    spots: b.spots,
    fixtures: b.fixtures,
    swappableWith: (['thunder_seed_cairn', 'thunder_seed_shrine', 'thunder_seed_crucible'] as const).filter((id) => id !== spec.id),
    grid: b.grid,
    anchors,
    floating,
  };
}
