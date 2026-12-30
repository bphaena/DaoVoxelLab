/**
 * Terrain — deterministic heightfield for Emerald Hollow's region (region A of the realm, and the
 * whole of the standalone 256 x 256 map). Pure (no three.js / DOM).
 *
 * The village basin (town, Craft Row, fields, quarry floor, lanes, stream) is dead flat at
 * GROUND_Y so the authored town and the villagers' routes need no special cases. Outside
 * it the meadow rolls gently (single-block steps), the Stone Guardian massif rises in the
 * north-east, a ridge runs down the east edge (the quarry is a notch cut into it) and low
 * foothills close the north.
 */
import {
  CRAFT_ROW,
  FARM_LANE,
  FIELD_TRACK,
  QUARRY,
  SOUTH_ROAD,
  TOWN_OX,
  TOWN_OZ,
  WOOD_LANE,
  defaultLayout,
  type RectXZ,
} from '../sim/layout';
import { BlockId as B } from './blocks';
import { GROUND_Y, hash, townSurfaceBlock } from './TownGenerator';
import type { VoxelWorld } from './VoxelWorld';

export const smooth = (t: number): number => {
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return t * t * (3 - 2 * t);
};

/** Smooth value noise, 0..1. */
export function vnoise(x: number, z: number, seed: number): number {
  const xi = Math.floor(x), zi = Math.floor(z);
  const fx = smooth(x - xi), fz = smooth(z - zi);
  const a = hash(xi, zi, seed), b = hash(xi + 1, zi, seed);
  const c = hash(xi, zi + 1, seed), d = hash(xi + 1, zi + 1, seed);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}

/**
 * Open battleground meadows outside the village: dead flat at GROUND_Y, kept free of trees,
 * boulders and bamboo (RegionGenerator), and — unlike the other flat rectangles — the hills
 * give way to them too, so the ridge foot bends around the East Meadow instead of cutting it.
 */
export const MEADOWS: (RectXZ & { name: string })[] = [
  { name: 'North Meadow', x0: 70, z0: 24, x1: 170, z1: 60 }, // beyond the north edge of town
  { name: "Pilgrim's Green", x0: 172, z0: 70, x1: 190, z1: 100 }, // foot of the path to the cave
  { name: 'East Meadow', x0: 186, z0: 100, x1: 208, z1: 144 }, // between the Dojo wall and the ridge
  { name: 'South Meadow', x0: 88, z0: 224, x1: 192, z1: 246 }, // past the fields, end of the South Road
];
/** How far (blocks) the hills take to rise back to full height outside a meadow. */
const MEADOW_FALLOFF = 12;

/** 1 inside a meadow, easing to 0 `MEADOW_FALLOFF` blocks outside it. */
function meadowMask(x: number, z: number): number {
  let best = 0;
  for (let i = 0; i < MEADOWS.length; i++) {
    const r = MEADOWS[i];
    const dx = x < r.x0 ? r.x0 - x : x > r.x1 ? x - r.x1 : 0;
    const dz = z < r.z0 ? r.z0 - z : z > r.z1 ? z - r.z1 : 0;
    if (dx >= MEADOW_FALLOFF || dz >= MEADOW_FALLOFF) continue;
    const d = Math.hypot(dx, dz);
    const f = d <= 0 ? 1 : 1 - smooth(d / MEADOW_FALLOFF);
    if (f > best) best = f;
  }
  return best;
}

/** Rectangles that must be perfectly flat at GROUND_Y. */
const FLAT: RectXZ[] = [
  { x0: TOWN_OX - 2, z0: TOWN_OZ - 2, x1: TOWN_OX + 129, z1: TOWN_OZ + 129 }, // legacy town
  { x0: 84, z0: 176, x1: 172, z1: 236 }, // Craft Row + fields + farmstead
  { x0: 172, z0: 150, x1: QUARRY.x1, z1: 202 }, // Mine Road + quarry floor
  { x0: 0, z0: WOOD_LANE.z0 - 6, x1: TOWN_OX, z1: WOOD_LANE.z1 + 6 }, // Woodcutters' Lane + lodge
  { x0: 38, z0: 102, x1: 62, z1: 126 }, // lodge yard
  { x0: 0, z0: 152, x1: TOWN_OX, z1: 172 }, // the stream's run through the woods
  { x0: 170, z0: 70, x1: 212, z1: 100 }, // Pilgrim's Path to the cave mouth
  ...MEADOWS,
];
const FALLOFF = 12;

export function flatness(x: number, z: number): number {
  let best = 0;
  for (let i = 0; i < FLAT.length; i++) {
    const r = FLAT[i];
    const dx = x < r.x0 ? r.x0 - x : x > r.x1 ? x - r.x1 : 0;
    const dz = z < r.z0 ? r.z0 - z : z > r.z1 ? z - r.z1 : 0;
    const d = Math.hypot(dx, dz);
    const f = d <= 0 ? 1 : 1 - smooth(d / FALLOFF);
    if (f > best) best = f;
    if (best >= 1) break;
  }
  return best;
}

export const MASSIF_CX = 228, MASSIF_CZ = 28, MASSIF_R = 56;
const RIDGE_X0 = 198, RIDGE_W = 30;

/** Pilgrim's Path: from the Scripture Hall lane up a small valley to the cave mouth. */
export const PILGRIM: [number, number][] = [
  [170, 98],
  [188, 92],
  [203, 84],
  [206, 78],
  [206, 72],
];

export function polylineDistance(pts: readonly (readonly [number, number])[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const ax = pts[i][0], az = pts[i][1], bx = pts[i + 1][0], bz = pts[i + 1][1];
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    const d = Math.hypot(x - (ax + dx * t), z - (az + dz * t));
    if (d < best) best = d;
  }
  return best;
}

/**
 * How far the region's border tapers reach. The standalone map tapers at all four of its own
 * edges; in the realm the north, west and south edges are the WORLD's, and there is no east edge:
 * the ridge's back slope and the massif's flank run down into Jade Serpent Valley instead.
 */
export interface RegionEdges {
  maxX: number;
  maxZ: number;
  /** False in the realm: nothing tapers toward the region's old east edge. */
  east: boolean;
}
const STANDALONE: RegionEdges = { maxX: 255, maxZ: 255, east: true };
/** Where the East Ridge's back slope starts falling into the valley (realm only). */
const RIDGE_BACK_X = 246, RIDGE_BACK_W = 30;

function edgeDistance(x: number, z: number, e: RegionEdges): number {
  return e.east ? Math.min(x, z, e.maxX - x, e.maxZ - z) : Math.min(x, z, e.maxZ - z);
}

/** Height the mountains add on top of the basin, in blocks (0 on the plain). */
export function mountainHeight(x: number, z: number, e: RegionEdges = STANDALONE): number {
  if (!e.east && x > MASSIF_CX + MASSIF_R * 1.2 && x > RIDGE_BACK_X + RIDGE_BACK_W) return 0;
  if (x >= QUARRY.x0 && x <= QUARRY.x1 && z >= QUARRY.z0 && z <= QUARRY.z1) return 0;
  const open = 1 - meadowMask(x, z);
  if (open <= 0) return 0;
  // The valley the Pilgrim's Path climbs: flat floor, steep sides, a cliff at its head.
  const valley = x > 160 && z > 56 && z < 112 ? smooth((polylineDistance(PILGRIM, x, z) - 3) / 6) : 1;
  if (valley <= 0) return 0;
  const r = Math.hypot((x - MASSIF_CX) / MASSIF_R, (z - MASSIF_CZ) / MASSIF_R) + (vnoise(x / 22, z / 22, 71) - 0.5) * 0.2;
  // A broad shoulder (which roofs the cave) under a real peak, with craggy steps.
  let massif = r < 1 ? 26 * smooth((1 - r) / 0.42) + 21 * Math.pow(1 - r, 1.6) : 0;
  massif += (vnoise(x / 9, z / 9, 74) - 0.5) * 6 * smooth(massif / 18);
  const t = (x - RIDGE_X0) / RIDGE_W;
  const win = smooth((z - 40) / 30) * (1 - smooth((z - 205) / 30));
  let ridge = t > 0 ? 27 * smooth(t) * (1 - 0.4 * smooth((x - 234) / 18)) * win * (0.8 + 0.4 * vnoise(x / 18, z / 18, 72)) : 0;
  if (!e.east) ridge *= 1 - smooth((x - RIDGE_BACK_X) / RIDGE_BACK_W);
  ridge += (vnoise(x / 8, z / 8, 75) - 0.5) * 5 * smooth(ridge / 14);
  const north = z < 30 && x < 196 ? 9 * smooth((30 - z) / 30) * vnoise(x / 26, z / 26, 73) : 0;
  // Taper to the plain at the map border so no mountain is sliced by the edge of the world.
  const edge = smooth(edgeDistance(x, z, e) / 14);
  return (Math.max(massif, ridge) + north) * valley * edge * open;
}

/** The meadow's gentle roll around GROUND_Y (0 on the flat rectangles and at the border). */
export function meadowRoll(x: number, z: number, e: RegionEdges = STANDALONE): number {
  const f = flatness(x, z);
  const border = smooth(edgeDistance(x, z, e) / 10);
  return ((vnoise(x / 38, z / 38, 61) - 0.5) * 4.6 + (vnoise(x / 15, z / 15, 62) - 0.5) * 1.4) * (1 - f) * border;
}

/** y of the top solid block of the natural ground at a column. */
export function terrainHeight(x: number, z: number): number {
  // Mountains ignore the flat mask (they only ever touch empty corners of it) except on
  // the paths that must stay walkable and in the open meadows.
  const h = Math.round(GROUND_Y + meadowRoll(x, z) + mountainHeight(x, z));
  return h < 5 ? 5 : h > 59 ? 59 : h;
}

/**
 * What `generateTerrain` fills the world from. The default is Emerald Hollow's standalone
 * region; the realm (`RealmTerrain`) composes the same region with the valley, the gorge and the
 * downs, and paints the columns that are not Emerald Hollow's itself.
 */
export interface TerrainModel {
  /** y of the top solid block of the natural ground. */
  height(x: number, z: number): number;
  /** Height Emerald Hollow's mountains add at the column (0 on the plain and outside region A). */
  mountain(x: number, z: number): number;
  /**
   * Fill a column that is not Emerald Hollow's (river, red rock ...). Return false to leave
   * it to the region's own painter.
   */
  column?(world: VoxelWorld, x: number, z: number, h: number, slope: number): boolean;
}

const REGION_MODEL: TerrainModel = { height: (x, z) => terrainHeight(x, z), mountain: (x, z) => mountainHeight(x, z) };

export const inRect = (r: RectXZ, x: number, z: number): boolean => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

export function laneBlock(x: number, z: number, edge: boolean): B {
  const h = hash(x, z, 5);
  if (h < (edge ? 0.3 : 0.12)) return B.CobbleMossy;
  return h > 0.93 ? B.Stone : B.Cobble;
}

export interface TerrainInfo {
  /** Top solid y per column (index x + z * sizeX), before caves and buildings. */
  height: Uint8Array;
}

/**
 * Fill the whole world with terrain. Uses the raw bulk API (no listeners, no per-voxel
 * dirty marking) — call before anything subscribes; it ends with `markAllDirty()`.
 */
export function generateTerrain(world: VoxelWorld, model: TerrainModel = REGION_MODEL): TerrainInfo {
  const sx = world.sizeX, sz = world.sizeZ;
  const height = new Uint8Array(sx * sz);
  const mount = new Float32Array(sx * sz);
  for (let z = 0; z < sz; z++)
    for (let x = 0; x < sx; x++) {
      height[x + z * sx] = model.height(x, z);
      mount[x + z * sx] = model.mountain(x, z);
    }
  const layout = defaultLayout();
  const hAt = (x: number, z: number): number => height[Math.max(0, Math.min(sx - 1, x)) + Math.max(0, Math.min(sz - 1, z)) * sx];

  for (let z = 0; z < sz; z++)
    for (let x = 0; x < sx; x++) {
      const c = x + z * sx;
      const h = height[c];
      const m = mount[c];
      const slope = Math.max(Math.abs(h - hAt(x + 1, z)), Math.abs(h - hAt(x - 1, z)), Math.abs(h - hAt(x, z + 1)), Math.abs(h - hAt(x, z - 1)));
      if (model.column?.(world, x, z, h, slope)) continue;
      const rocky = m > 1.5 && (slope >= 2 || h >= 46 || (h >= 30 && hash(x, z, 81) < 0.35));

      // ---- surface block
      let top: B = rocky ? (hash(x, z, 82) < 0.12 ? B.CobbleMossy : B.Stone) : B.Grass;
      const lx = x - TOWN_OX, lz = z - TOWN_OZ;
      if (m < 0.5) {
        if (lx >= 0 && lx < 128 && lz >= 0 && lz < 128) top = townSurfaceBlock(lx, lz);
        if (inRect(CRAFT_ROW, x, z)) top = laneBlock(x, z, z === CRAFT_ROW.z0 || z === CRAFT_ROW.z1);
        else if (inRect(WOOD_LANE, x, z)) top = laneBlock(x, z, z === WOOD_LANE.z0 || z === WOOD_LANE.z1);
        else if (x >= 102 && x <= 107 && z >= 175 && z <= 179) top = laneBlock(x, z, x === 102 || x === 107);
        else if (inRect(SOUTH_ROAD, x, z)) top = laneBlock(x, z, x === SOUTH_ROAD.x0 || x === SOUTH_ROAD.x1);
        else if (inRect(FIELD_TRACK, x, z) || inRect(FARM_LANE, x, z)) top = hash(x, z, 6) < 0.15 ? B.Grass : B.Sand;
        else if (inRect(QUARRY, x, z)) {
          const q = hash(x, z, 83);
          top = q < 0.55 ? B.Stone : q < 0.8 ? B.Cobble : q < 0.92 ? B.Dirt : B.CobbleMossy;
        } else if (top === B.Grass && polylineDistance(PILGRIM, x, z) <= 1.3) top = hash(x, z, 6) < 0.12 ? B.Grass : B.Sand;
      }
      for (const p of layout.plots) if (inRect(p.rect, x, z)) top = B.TilledSoil;

      // ---- column
      // Bottom to top the column is at most three runs under its surface block: deep rock
      // (cave stone inside a mountain), plain stone, then a few voxels of dirt.
      let y = 1;
      if (m > 6 && h - 5 >= y) {
        world.fillColumn(x, z, y, h - 5, B.CaveStone);
        y = h - 4;
      }
      const stoneTop = rocky ? h - 1 : Math.max(4, h - 4);
      if (stoneTop >= y && y <= h - 1) {
        world.fillColumn(x, z, y, Math.min(stoneTop, h - 1), B.Stone);
        y = Math.min(stoneTop, h - 1) + 1;
      }
      if (y <= h - 1) world.fillColumn(x, z, y, h - 1, B.Dirt);
      if (h >= 1) world.setBlockRaw(x, h, z, top);
    }
  world.revision++;
  world.markAllDirty();
  return { height };
}
