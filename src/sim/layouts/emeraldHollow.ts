/**
 * Emerald Hollow — the first village (Milestone 1), as plain 2D data.
 *
 * Pure (no three.js / DOM / voxel imports). The headless sim uses it for travel times; the region
 * generator builds the voxels at exactly these coordinates, so the soak test and the live game
 * walk the same distances.
 *
 * World coordinates: +X east, +Z south. Emerald Hollow keeps the north-west 256 x 256 of the
 * realm map; the legacy town sits at an offset of (TOWN_OX, TOWN_OZ).
 */
import type { BuildingSite, PlaceId, PlaceLayout, PlotLayout, RectXZ, TreeLayout, VeinLayout, VillageLayout } from '../layoutTypes';
import { inRect, layoutHash } from '../layoutTypes';

export const REGION_SIZE = 256;
export const TOWN_OX = 64;
export const TOWN_OZ = 64;

// ---------------------------------------------------------------------------- constants

/** Craft Row lane (east-west) just outside the South Gate, continuing east as the Mine Road. */
export const CRAFT_ROW: RectXZ = { x0: 102, z0: 180, x1: 213, z1: 182 };
/** Woodcutters' Lane: west from the west street, between the Inn and the Teahouse. */
export const WOOD_LANE: RectXZ = { x0: 40, z0: 119, x1: 101, z1: 121 };
/** South Road: from the gate through the fields. */
export const SOUTH_ROAD: RectXZ = { x0: 125, z0: 183, x1: 131, z1: 232 };
/** Field track between the two rows of plots. */
export const FIELD_TRACK: RectXZ = { x0: 88, z0: 198, x1: 168, z1: 200 };
/** Farm lane to the farmstead door. */
export const FARM_LANE: RectXZ = { x0: 120, z0: 216, x1: 124, z1: 218 };

/** Flat quarry floor cut into the east ridge. */
export const QUARRY: RectXZ = { x0: 196, z0: 154, x1: 213, z1: 198 };
export const QUARRY_FACE_X = 214;

export const WOODS: RectXZ = { x0: 8, z0: 92, x1: 58, z1: 186 };

/**
 * Footprints (walls). The pavilions are the legacy town's, at (TOWN_OX, TOWN_OZ); every room keeps
 * the spacious interior standard: a ceiling 5 clear, a doorway 3 wide and 4 tall. A building grows
 * away from its door, so the arrival point in front of it (and every travel time) stays put.
 */
/** 25 x 21: the court at the north end, the floor of the hall open in front of it. */
export const HALL_RECT: RectXZ = { x0: 116, z0: 84, x1: 140, z1: 104 };
/** 29 x 17: the common room, with a west wing behind the stairs. */
export const INN_RECT: RectXZ = { x0: 72, z0: 98, x1: 100, z1: 114 };
/** 19 x 19: the guards' hall, with the jail cell in its north-east corner. */
export const BARRACKS_RECT: RectXZ = { x0: 90, z0: 70, x1: 108, z1: 88 };
const teahouse: RectXZ = { x0: 80, z0: 126, x1: 100, z1: 142 };
const scripture: RectXZ = { x0: 148, z0: 78, x1: 168, z1: 94 };

export const BARN_RECT: RectXZ = { x0: 109, z0: 167, x1: 121, z1: 175 };
/** 15 x 11; its door stays at x 144, in front of the arrival point. */
export const BAKERY_RECT: RectXZ = { x0: 138, z0: 167, x1: 152, z1: 177 };
/** 17 x 11, open to Craft Row along its whole south side. */
export const FORGE_RECT: RectXZ = { x0: 158, z0: 167, x1: 174, z1: 177 };
export const GUARDPOST_RECT: RectXZ = { x0: 115, z0: 185, x1: 121, z1: 191 };
/** 11 x 11; door east at z 217, on the Farm Lane. */
export const FARMSTEAD_RECT: RectXZ = { x0: 108, z0: 211, x1: 118, z1: 221 };
/** 13 x 11; door south at x 50. */
export const LODGE_RECT: RectXZ = { x0: 45, z0: 105, x1: 57, z1: 115 };
/** No tree is planted here: the lodge, its eaves, its log pile and the yard in front of it. */
const LODGE_CLEARING: RectXZ = { x0: 41, z0: 103, x1: 59, z1: 120 };
/** 13 x 11, on the quarry's west edge. */
export const BUNKHOUSE_RECT: RectXZ = { x0: 195, z0: 186, x1: 207, z1: 196 };

const PLACES: PlaceLayout[] = [
  { id: 'hall', name: 'Jade Cloud Pavilion', x: 128, z: 107, rect: HALL_RECT, door: 'S' },
  { id: 'board', name: 'Needs Board', x: 134, z: 109 },
  { id: 'inn', name: 'Drunken Crane Inn', x: 103, z: 106, rect: INN_RECT, door: 'E' },
  { id: 'barracks', name: 'Crane Watchtower', x: 99, z: 91, rect: BARRACKS_RECT, door: 'S' },
  { id: 'scripture', name: 'Moonlit Scripture Hall', x: 158, z: 97, rect: scripture, door: 'S' },
  { id: 'teahouse', name: 'Plum Blossom Teahouse', x: 103, z: 134, rect: teahouse, door: 'E' },
  { id: 'barn', name: 'Harvest Barn', x: 115, z: 178, rect: BARN_RECT, door: 'S' },
  { id: 'bakery', name: 'Golden Wheat Bakery', x: 144, z: 178, rect: BAKERY_RECT, door: 'S' },
  { id: 'forge', name: 'Iron Crane Forge', x: 166, z: 178, rect: FORGE_RECT, door: 'S' },
  { id: 'guardpost', name: 'South Gate Guard Post', x: 118, z: 183, rect: GUARDPOST_RECT, door: 'N' },
  { id: 'farmstead', name: 'Farmstead', x: 121, z: 217, rect: FARMSTEAD_RECT, door: 'E' },
  { id: 'lodge', name: "Woodcutters' Lodge", x: 50, z: 118, rect: LODGE_RECT, door: 'S' },
  { id: 'bunkhouse', name: "Miners' Bunkhouse", x: 201, z: 184, rect: BUNKHOUSE_RECT, door: 'N' },
  { id: 'farm', name: 'Wheat Fields', x: 128, z: 199 },
  { id: 'woods', name: 'Whispering Pine Wood', x: 44, z: 120 },
  { id: 'mine', name: 'Hollow Quarry', x: 208, z: 181 },
  { id: 'plaza', name: 'Central Plaza', x: 128, z: 140 },
  { id: 'gate', name: 'South Gate', x: 128, z: 181 },
];

const PATROL = [
  { name: 'Plaza North Arch', x: 128, z: 110 },
  { name: 'West Gate', x: 72, z: 120 },
  { name: 'Granary Corner', x: 106, z: 181 },
  { name: 'South Gate', x: 128, z: 186 },
  { name: 'Forge Yard', x: 166, z: 181 },
  { name: 'East Paifang', x: 151, z: 150 },
];

function makePlots(): PlotLayout[] {
  const plots: PlotLayout[] = [];
  const xs = [90, 102, 114, 133, 145, 157];
  const zs = [192, 201];
  let id = 0;
  for (const z0 of zs)
    for (const x0 of xs) {
      const rect = { x0, z0, x1: x0 + 9, z1: z0 + 5 };
      plots.push({ id: id++, rect, x: x0 + 5, z: z0 + 3 });
    }
  return plots;
}

function makeTrees(): TreeLayout[] {
  const trees: TreeLayout[] = [];
  const blocked = (x: number, z: number): boolean =>
    inRect(WOOD_LANE, x, z, 3) || inRect(LODGE_CLEARING, x, z) || (z >= 153 && z <= 171);
  const far = (x: number, z: number, min: number): boolean => {
    for (const t of trees) if (Math.abs(t.x - x) < min && Math.abs(t.z - z) < min && Math.hypot(t.x - x, t.z - z) < min) return false;
    return true;
  };
  const w = WOODS.x1 - WOODS.x0 + 1, d = WOODS.z1 - WOODS.z0 + 1;
  let attempt = 0;
  const place = (species: 'pine' | 'bamboo', count: number, spacing: number, salt: number) => {
    let placed = 0;
    while (placed < count && attempt < 6000) {
      attempt++;
      const x = WOODS.x0 + Math.floor(layoutHash(attempt, salt, 101) * w);
      const z = WOODS.z0 + Math.floor(layoutHash(salt, attempt, 102) * d);
      if (blocked(x, z) || !far(x, z, spacing)) continue;
      trees.push({ id: trees.length, species, x, z, seed: 300 + trees.length });
      placed++;
    }
  };
  place('pine', 36, 7, 1);
  place('bamboo', 8, 6, 2);
  return trees;
}

function makeVeins(): VeinLayout[] {
  const zs = [158, 163, 168, 173, 187, 192];
  return zs.map((z, id) => ({ id, x: QUARRY_FACE_X - 1, z: z + 1, faceX: QUARRY_FACE_X, faceZ: z }));
}

/** Everything that is Emerald Hollow: the old 256 x 256 region (town, fields, woods, quarry, cave). */
export const EMERALD_BOUNDS: RectXZ = { x0: 0, z0: 0, x1: REGION_SIZE - 1, z1: REGION_SIZE - 1 };
/**
 * The Cloud-Crane Mountain Dojo's seat on the east ridge and the trail up to its gate: Emerald
 * Hollow's law, although both lie outside the town's box (the Border Stone is further down the
 * road, at x = 300, z = 250). `tests/mountainDojo.test.ts` holds the compound and its trail inside.
 */
export const EMERALD_DOJO_GROUNDS: readonly RectXZ[] = [
  { x0: 236, z0: 133, x1: 304, z1: 200 },
  { x0: 258, z0: 200, x1: 290, z1: 240 },
];
/** Where the Trade Road meets the South Gate (its first waypoint). */
export const EMERALD_GATE_ROAD = { x: 128, z: 186 };
/** Where a raid pack leaves the cliff (matches the generated cave mouth). */
export const EMERALD_CAVE_MOUTH = { x: 206, z: 76 };
export const EMERALD_RAID_TARGETS: readonly PlaceId[] = ['barn', 'bakery'];

/**
 * The Green Banner caravan yard: a `stable_cart_shed` (19 x 13, turned so its arch faces west) on
 * the east side of the South Road, just south of the wheat plots and opposite the Farm Lane.
 * Clear of every layout rect, plot, lane and road.
 */
export const EMERALD_CARAVAN_YARD: BuildingSite = {
  name: 'Green Banner Caravan Yard',
  prefab: { id: 'stable_cart_shed', rot: 1 },
  rect: { x0: 135, z0: 209, x1: 147, z1: 227 },
  door: 'W',
  x: 133,
  z: 218,
};

/**
 * Where Emerald Hollow's market stands: a `market_stall_row` (7 x 11, turned so its counters face
 * east, as Redstone Gorge's face west) on the open grass beside the Central Plaza's south-west
 * corner, between the Plum Blossom Teahouse and the Spirit Stream, fronting the West Plaza Road.
 * Clear of every layout rect, plot, lane and tree; `tests/market.test.ts` checks the generated
 * ground (level grass, nothing standing on it, the teahouse wall 3 cells north, the stream 2 south).
 * It is in the layout's `extras` so the sim has a Market counter there; the voxel layer does not
 * stamp Emerald Hollow's extras yet.
 */
export const EMERALD_MARKET: BuildingSite = {
  name: 'Hollow Market Stalls',
  prefab: { id: 'market_stall_row', rot: 3 },
  rect: { x0: 93, z0: 146, x1: 99, z1: 156 },
  door: 'E',
  x: 102,
  z: 151,
};

let cached: VillageLayout | null = null;

/** Emerald Hollow. Deterministic; safe to share (treat as read-only). */
export function emeraldHollowLayout(): VillageLayout {
  if (!cached) {
    cached = {
      places: PLACES,
      plots: makePlots(),
      trees: makeTrees(),
      veins: makeVeins(),
      patrol: PATROL,
      bounds: EMERALD_BOUNDS,
      grounds: EMERALD_DOJO_GROUNDS.slice(),
      gateRoad: EMERALD_GATE_ROAD,
      caveMouth: EMERALD_CAVE_MOUTH,
      raidTargets: EMERALD_RAID_TARGETS.slice(),
      caravanYard: EMERALD_CARAVAN_YARD,
      extras: [EMERALD_MARKET],
    };
  }
  return cached;
}

/** The village a standalone sim runs when no layout is given. */
export const defaultLayout = emeraldHollowLayout;
