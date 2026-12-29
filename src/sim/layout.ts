/**
 * Village layout — the single source of truth for WHERE things are, as plain 2D data.
 *
 * Pure (no three.js / DOM / voxel imports). The headless sim uses it for travel times;
 * the region generator builds the voxels at exactly these coordinates, so the soak test
 * and the live game walk the same distances.
 *
 * World coordinates: +X east, +Z south, on the 256 x 256 region. The legacy town sits at
 * an offset of (TOWN_OX, TOWN_OZ).
 */

export const REGION_SIZE = 256;
export const TOWN_OX = 64;
export const TOWN_OZ = 64;

export type PlaceId =
  | 'hall'
  | 'board'
  | 'inn'
  | 'barracks'
  | 'scripture'
  | 'teahouse'
  | 'barn'
  | 'bakery'
  | 'forge'
  | 'guardpost'
  | 'farmstead'
  | 'lodge'
  | 'bunkhouse'
  | 'farm'
  | 'woods'
  | 'mine'
  | 'plaza'
  | 'gate';

export interface RectXZ {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export interface PlaceLayout {
  id: PlaceId;
  /** Display name (matches the prefab name where the place is a building). */
  name: string;
  /** Outdoor arrival point: the cell in front of the door, or the centre of an open place. */
  x: number;
  z: number;
  /** Building footprint (walls), when the place is a building. */
  rect?: RectXZ;
  /** Side the door is on. */
  door?: 'N' | 'S' | 'E' | 'W';
}

export interface PlotLayout {
  id: number;
  rect: RectXZ;
  /** Centre, used for travel distance. */
  x: number;
  z: number;
}

export interface TreeLayout {
  id: number;
  species: 'pine' | 'bamboo';
  x: number;
  z: number;
  /** Shape seed. */
  seed: number;
}

export interface VeinLayout {
  id: number;
  /** Cell the miner stands on (in front of the face). */
  x: number;
  z: number;
  /** x of the cliff face column the ore sits in; ore occupies z..z+3. */
  faceX: number;
  faceZ: number;
}

export interface VillageLayout {
  places: PlaceLayout[];
  plots: PlotLayout[];
  trees: TreeLayout[];
  veins: VeinLayout[];
  /** Guard patrol loop (also the player's Patrol job beacons). */
  patrol: { name: string; x: number; z: number }[];
}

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

const hall: RectXZ = { x0: 116, z0: 88, x1: 140, z1: 104 };
const inn: RectXZ = { x0: 76, z0: 98, x1: 100, z1: 114 };
const barracks: RectXZ = { x0: 92, z0: 74, x1: 106, z1: 88 };
const teahouse: RectXZ = { x0: 80, z0: 126, x1: 100, z1: 142 };
const scripture: RectXZ = { x0: 148, z0: 78, x1: 168, z1: 94 };

export const BARN_RECT: RectXZ = { x0: 109, z0: 167, x1: 121, z1: 175 };
export const BAKERY_RECT: RectXZ = { x0: 138, z0: 167, x1: 150, z1: 175 };
export const FORGE_RECT: RectXZ = { x0: 160, z0: 167, x1: 172, z1: 175 };
export const GUARDPOST_RECT: RectXZ = { x0: 115, z0: 185, x1: 121, z1: 191 };
export const FARMSTEAD_RECT: RectXZ = { x0: 110, z0: 213, x1: 118, z1: 220 };
export const LODGE_RECT: RectXZ = { x0: 46, z0: 108, x1: 54, z1: 115 };
export const BUNKHOUSE_RECT: RectXZ = { x0: 197, z0: 186, x1: 205, z1: 193 };

const PLACES: PlaceLayout[] = [
  { id: 'hall', name: 'Jade Cloud Pavilion', x: 128, z: 107, rect: hall, door: 'S' },
  { id: 'board', name: 'Needs Board', x: 134, z: 109 },
  { id: 'inn', name: 'Drunken Crane Inn', x: 103, z: 106, rect: inn, door: 'E' },
  { id: 'barracks', name: 'Crane Watchtower', x: 99, z: 91, rect: barracks, door: 'S' },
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
  { id: 'mine', name: 'Redstone Quarry', x: 208, z: 181 },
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

/** Deterministic 0..1 hash (same family as the generators use). */
export function layoutHash(x: number, z: number, seed = 0): number {
  let h = (Math.imul(x, 374761393) + Math.imul(z, 668265263) + Math.imul(seed, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

const inRect = (r: RectXZ, x: number, z: number, pad = 0): boolean =>
  x >= r.x0 - pad && x <= r.x1 + pad && z >= r.z0 - pad && z <= r.z1 + pad;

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
    inRect(WOOD_LANE, x, z, 3) || inRect(LODGE_RECT, x, z, 5) || (z >= 153 && z <= 171);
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

let cached: VillageLayout | null = null;

/** The one village of Milestone 1. Deterministic; safe to share (treat as read-only). */
export function defaultLayout(): VillageLayout {
  if (!cached) cached = { places: PLACES, plots: makePlots(), trees: makeTrees(), veins: makeVeins(), patrol: PATROL };
  return cached;
}

export function placeOf(layout: VillageLayout, id: PlaceId): PlaceLayout {
  for (const p of layout.places) if (p.id === id) return p;
  throw new Error(`unknown place ${id}`);
}
