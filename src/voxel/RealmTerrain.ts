/**
 * RealmTerrain — the heightfield of the whole realm, composed from region functions. Pure.
 *
 *   region A   Emerald Hollow: today's `Terrain` function, its border tapers taken from the
 *              WORLD's edges and no east edge, so the ridge's back slope runs down into
 *   the valley Jade Serpent Valley: rolling meadow, crossed north to south by the Jade Serpent
 *              River (the Trade Road bridges it at the Serpent Bridge);
 *   the gorge  Redstone Gorge: red rock mesas stepping down in terraces to the town's dead-flat
 *              floor, entered from the west through the canyon of the Gorge Mouth;
 *   the downs  the South Downs: higher, bolder grassland along the south of the map.
 *
 * Inside Emerald Hollow's core (x <= 236, z <= 240) this is exactly the standalone region's
 * terrain: every realm term is weighted to zero there (`tests/worldGolden.test.ts`).
 */
import { REDSTONE_FACE_X, REDSTONE_FLOOR, REDSTONE_GATE_ROAD } from '../sim/layouts/redstoneGorge';
import { BlockId as B } from './blocks';
import { GROUND_Y, hash } from './TownGenerator';
import { meadowRoll, mountainHeight, smooth, vnoise, type RegionEdges, type TerrainModel } from './Terrain';
import type { VoxelWorld } from './VoxelWorld';

// ---------------------------------------------------------------------------- the river

/** Where the Trade Road crosses the Jade Serpent River (the Serpent Bridge waypoint). */
export const RIVER_FORD = { x: 384, z: 216 } as const;
/** Half the channel's width in columns: water lies within this of the river's centre line. */
export const RIVER_HALF = 5.5;
/** The river's surface: one below the meadow, so it runs between real banks. */
export const RIVER_SURFACE_Y = GROUND_Y - 1;

/** x of the river's centre line at a given z. It runs straight under the bridge and meanders away from it. */
export function riverX(z: number): number {
  const t = z - RIVER_FORD.z;
  const free = smooth((Math.abs(t) - 10) / 30);
  return RIVER_FORD.x + free * (13 * Math.sin(t / 43) + 5 * Math.sin(t / 19 + 1.3));
}

/** Is the column part of the river's channel (water)? */
export function inRiver(x: number, z: number): boolean {
  return Math.abs(x - riverX(z)) <= RIVER_HALF;
}

// ---------------------------------------------------------------------------- the gorge

const FLOOR = REDSTONE_FLOOR;
/** The canyon the road comes in by: a straight cut from the valley to the floor's west edge. */
export const CANYON = { x0: 470, x1: FLOOR.x0, z: REDSTONE_GATE_ROAD.z, half: 7.5 } as const;
/** Where the mesa's outer slope starts rising from the valley. */
const RAMPART_X0 = 478, RAMPART_W = 12;
/** Where the valley's grass gives way to red ground. */
const RED_X0 = 452, RED_W = 22;
/** Height of one terrace step, and of the head wall the mine is set into. */
const TIER = 6;
export const HEAD_WALL = 14;

function rectDistance(x: number, z: number, x0: number, z0: number, x1: number, z1: number): number {
  const dx = x < x0 ? x0 - x : x > x1 ? x - x1 : 0;
  const dz = z < z0 ? z0 - z : z > z1 ? z - z1 : 0;
  return dx === 0 ? dz : dz === 0 ? dx : Math.hypot(dx, dz);
}

/** Distance (columns) from the open ground of the gorge: 0 on the town floor and in the canyon. */
export function gorgeDistance(x: number, z: number): number {
  const dFloor = rectDistance(x, z, FLOOR.x0, FLOOR.z0, FLOOR.x1, FLOOR.z1);
  if (dFloor === 0) return 0;
  const dCanyon = rectDistance(x, z, CANYON.x0, CANYON.z, CANYON.x1, CANYON.z) - CANYON.half;
  return dCanyon <= 0 ? 0 : Math.min(dFloor, dCanyon);
}

/** True where the east head wall stands: the straight cliff the veins and the adit are cut into. */
const behindHeadWall = (x: number, z: number): boolean => x >= REDSTONE_FACE_X && z >= FLOOR.z0 - 4 && z <= FLOOR.z1 + 4;

/** Height the mesas add at a column (0 on the floor, in the canyon and out in the valley). */
function mesaHeight(x: number, z: number, e: RegionEdges): number {
  if (x < RAMPART_X0) return 0;
  const d = gorgeDistance(x, z);
  if (d <= 0) return 0;
  let m: number;
  if (behindHeadWall(x, z)) {
    // One sheer face, then a second lift a few columns back.
    const back = x - REDSTONE_FACE_X;
    m = HEAD_WALL + (back >= 5 + Math.floor(vnoise(x / 9, z / 9, 111) * 4) ? TIER : 0);
  } else {
    // Three terraces. The first cliff foot only ever wanders AWAY from the floor.
    const d1 = d - vnoise(x / 8, z / 8, 112) * 3.4;
    if (d1 <= 0.5) return 0;
    const d2 = d + (vnoise(x / 11, z / 11, 113) - 0.5) * 5;
    m = TIER + (d2 > 6.5 ? TIER : 0) + (d2 > 13 ? TIER : 0);
    if (d2 <= 13) m += hash(x, z, 114) < 0.08 ? 1 : 0; // a ledge is never perfectly swept
  }
  if (m >= TIER * 3 - 1) {
    // The plateau: flat-topped with low relief and the odd butte.
    m += Math.round((vnoise(x / 19, z / 19, 115) - 0.5) * 4);
    if (vnoise(x / 31, z / 31, 116) > 0.7) m += 5;
    // Far from the town the tableland breaks up into separate mesas.
    if (d > 38) {
      const gap = smooth((d - 38) / 16) * (1 - smooth((vnoise(x / 47, z / 47, 117) - 0.4) / 0.1));
      m *= 1 - gap;
    }
  }
  const outer = smooth((x - RAMPART_X0) / RAMPART_W);
  const edge = smooth(Math.min(z, e.maxZ - z, e.maxX - x) / 12);
  return m * outer * edge;
}

/** 0 in the green country, 1 on red ground; dithered in between. */
function redness(x: number, z: number): number {
  return smooth((x - RED_X0 + (vnoise(x / 13, z / 13, 118) - 0.5) * 14) / RED_W);
}

/** Is the natural ground at this column red (rock, scree) rather than grass? */
export function isRedGround(x: number, z: number): boolean {
  const r = redness(x, z);
  return r >= 1 || (r > 0 && hash(x, z, 119) < r);
}

// ---------------------------------------------------------------------------- the model

/** Where Jade Serpent Valley's own rolls are at full strength. */
const VALLEY_X0 = 246, VALLEY_X1 = 470, VALLEY_W = 30;
/** Where the South Downs start rising. */
const DOWNS_Z0 = 250, DOWNS_W = 36;

/** The realm's terrain for a world of the given size. */
export function realmTerrain(sizeX: number, sizeZ: number): TerrainModel {
  const edges: RegionEdges = { maxX: sizeX - 1, maxZ: sizeZ - 1, east: false };

  const height = (x: number, z: number): number => {
    const dRiver = Math.abs(x - riverX(z));
    if (dRiver <= RIVER_HALF) return dRiver <= 3.6 ? RIVER_SURFACE_Y - 2 : RIVER_SURFACE_Y - 1;
    const border = smooth(Math.min(x, z, edges.maxX - x, edges.maxZ - z) / 10);
    const red = smooth((x - VALLEY_X1) / 24);
    let roll = meadowRoll(x, z, edges) * (1 - red);
    const valley = smooth((x - VALLEY_X0) / VALLEY_W) * (1 - red);
    if (valley > 0) roll += valley * (vnoise(x / 57, z / 57, 91) - 0.5) * 3 * border;
    const downs = smooth((z - DOWNS_Z0) / DOWNS_W) * (1 - red);
    if (downs > 0) roll += downs * ((vnoise(x / 70, z / 52, 93) - 0.3) * 8 + (vnoise(x / 23, z / 23, 94) - 0.5) * 2) * border;
    // The banks ease down to the water.
    if (dRiver < 17) roll *= smooth((dRiver - 5) / 12);
    let h = roll + mountainHeight(x, z, edges);
    if (red > 0) {
      const d = gorgeDistance(x, z);
      if (d > 0) {
        // Dry ground between the mesas: barely rolling.
        h += red * (vnoise(x / 17, z / 17, 99) - 0.5) * 2.2 * smooth((d - 2) / 6) * border;
        h += mesaHeight(x, z, edges);
      } else h = 0;
    }
    const y = Math.round(GROUND_Y + h);
    return y < 5 ? 5 : y > 59 ? 59 : y;
  };

  const column = (world: VoxelWorld, x: number, z: number, h: number, slope: number): boolean => {
    const dRiver = Math.abs(x - riverX(z));
    if (dRiver <= RIVER_HALF + 2) {
      if (dRiver <= RIVER_HALF) {
        // Channel: gravel bed under one or two voxels of water.
        world.fillColumn(x, z, 1, h - 1, B.Stone);
        world.setBlockRaw(x, h, z, hash(x, z, 121) < 0.3 ? B.Cobble : B.Sand);
        world.fillColumn(x, z, h + 1, RIVER_SURFACE_Y, B.Water);
      } else {
        // Bank: sand and mossy stones.
        const r = hash(x, z, 122);
        world.fillColumn(x, z, 1, h - 4, B.Stone);
        world.fillColumn(x, z, h - 3, h - 1, B.Dirt);
        const shore = dRiver <= RIVER_HALF + 1;
        world.setBlockRaw(x, h, z, r < (shore ? 0.72 : 0.3) ? B.Sand : r < (shore ? 0.84 : 0.38) ? B.CobbleMossy : B.Grass);
      }
      return true;
    }
    if (!isRedGround(x, z)) return false;

    // ---- red country: sandstone with dark strata, scree where it lies flat
    world.fillColumn(x, z, 1, h, B.RedRock);
    const shift = Math.floor(vnoise(x / 40, z / 40, 123) * 3);
    for (let y = GROUND_Y + 3 - shift; y < h; y += TIER) {
      if (y < 2) continue;
      world.setBlockRaw(x, y, z, B.RedRockDark);
      if (hash(x, z + y, 124) < 0.35 && y + 1 < h) world.setBlockRaw(x, y + 1, z, B.RedRockDark);
    }
    const r = hash(x, z, 125);
    let top: B;
    if (slope >= 2) top = r < 0.14 ? B.RedRockDark : B.RedRock;
    else {
      // Broad sheets of sand, bare rock showing through in patches, a few pockets of dry earth.
      const patch = vnoise(x / 11, z / 11, 126) + (r - 0.5) * 0.14;
      if (h <= GROUND_Y + 1) top = patch > 0.68 ? B.RedRock : patch < 0.17 ? B.Dirt : r < 0.03 ? B.RedRock : B.RedSand;
      else top = patch > 0.56 ? B.RedRock : r < 0.05 ? B.RedRockDark : B.RedSand;
    }
    world.setBlockRaw(x, h, z, top);
    return true;
  };

  return { height, mountain: (x, z) => mountainHeight(x, z, edges), column };
}
