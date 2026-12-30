/**
 * Redstone Gorge — the mining town at the east end of the Trade Road, as plain 2D data.
 *
 * Pure (no three.js / DOM / voxel imports). Absolute world coordinates: +X east, +Z south.
 * The whole town stands on ONE dead-flat gorge floor at Emerald Hollow's ground level; the
 * generator flattens `REDSTONE_FLOOR` and stamps each building's catalog blueprint on its rect.
 * Every rect is exactly its blueprint's footprint under the given rotation, and `door` is the
 * side the blueprint's door faces after that rotation (`tests/redstoneLayout.test.ts` checks both
 * against the real catalog). Rotation is quarter turns clockwise seen from above.
 *
 *            x 520       540       560       580       600       620       640       660       680       700       720
 *   z 130                                                              ┌shrine┐
 *                                                                      └──╥───┘
 *   z 146                                                       ┌─bank─┐  ║ ┌mkt┐                        ░░ gorge
 *                                 ┌────── Red Anvil ──────┐     │      ╞══╣═╡   │               · · · ·  ▓▓ head
 *   z 160                         │         Hall          │     └──────┘  ║ └───┘     quarry floor       ▓▓ wall
 *                                 └───────────╥───────────┘      Forge    ║                      veins →▓▓ (x 716)
 *   z 170                      ┌lantern┐ ┌─── ║ ──────┐ ┌granary┐┌─Dou's─┐║┌forge┐┌forge┐ ┌row┐          ▓▓
 *                              └───╥───┘ │  Anvil     │ └───╥───┘│ Oven ╥│║│  A  ││  B  │ └─╥─┘          ▓▓┌────┐
 *   z 186  ══ Trade Road ═╡gate╞═══╩═════╪═ Square ═══╪═════╩════╧══════╩╧╩╧══╩══╧══╩══╧═══╩═════════════╡ adit│
 *   z 190  ═══════════════╡    ╞═══╦═════╪═ (568,188) ╪══╦═══════╦══════════╦═════╦══════════╦══════╦════╡     │
 *                               ┌──╨───┐ │            │┌─╨──┐ ┌──╨───┐  ┌───╨─┐ ║ ┌────╨────┐ ┌─╨──┐    ▓▓└────┘
 *   z 200                       │ yard │ └──────╥─────┘│tea │ │ jail │  │tower│ ║ │ sawpit  │ │cott│    ▓▓
 *                               └──────┘ ┌──────╨─────┐└────┘ └──────┘  └─────┘ ║ └─────────┘ └────┘    ▓▓ veins
 *   z 210                                │ Ember      │           ┌──────────┐  ║  ▒plot▒   ♣ ♣ ♣ ♣ ♣   ▓▓
 *                                        │ Kettle Inn │           │ bath     ╞══╣  ▒plot▒               ▓▓
 *   z 220                                └────────────┘           │ house    │  ║           ♣ ♣ ♣ ♣ ♣   ░░
 *                                                                 └──────────┘ Terrace Lane
 *
 * Streets: Main Street runs east from the West Gate (528,188) through Anvil Square (568,188) to
 * the mine adit in the gorge's east head wall. Forge Lane climbs north from it, Terrace Lane
 * runs south. Every door opens onto one of them or onto the square.
 */
import type { BuildingSite, PlaceLayout, PlotLayout, RectXZ, TreeLayout, VeinLayout, VillageLayout } from '../layoutTypes';

/** Everything that is Redstone Gorge (hydration range, `G` reset, jurisdiction). */
export const REDSTONE_BOUNDS: RectXZ = { x0: 512, z0: 96, x1: 735, z1: 288 };
/** The flat gorge floor the town stands on (the generator levels exactly this, west of the head wall). */
export const REDSTONE_FLOOR: RectXZ = { x0: 516, z0: 124, x1: 715, z1: 238 };
/** The Trade Road's last waypoint: the middle of the West Gate passage. */
export const REDSTONE_GATE_ROAD = { x: 528, z: 188 };
export const REDSTONE_PLAZA = { x: 568, z: 188 };

/** Main Street, 5 wide, from just inside the gatehouse to the foot of the head wall. */
export const REDSTONE_MAIN_STREET: RectXZ = { x0: 535, z0: 186, x1: 715, z1: 190 };
/** Anvil Square. */
export const REDSTONE_SQUARE: RectXZ = { x0: 556, z0: 176, x1: 580, z1: 200 };
/** Forge Lane, 3 wide, north from Main Street to the Ancestor Shrine. */
export const REDSTONE_FORGE_LANE: RectXZ = { x0: 628, z0: 141, x1: 630, z1: 185 };
/** Terrace Lane, 3 wide, south from Main Street past the bathhouse to the terrace plots. */
export const REDSTONE_TERRACE_LANE: RectXZ = { x0: 648, z0: 191, x1: 650, z1: 234 };
/** Short paved link from the square to the Red Anvil Hall's door, and to the inn's. */
export const REDSTONE_HALL_WALK: RectXZ = { x0: 566, z0: 173, x1: 570, z1: 175 };
export const REDSTONE_INN_WALK: RectXZ = { x0: 573, z0: 201, x1: 577, z1: 202 };

/** The cliff column the ore sits in (the east head wall; its face looks west, normal -x). */
export const REDSTONE_FACE_X = 716;
/** Open quarry floor in front of the ore faces. */
export const REDSTONE_QUARRY: RectXZ = { x0: 704, z0: 148, x1: 715, z1: 228 };

// ---------------------------------------------------------------------------- buildings

// North side of Main Street: doors face south (rotation 0), walls end at z 183.
const lanternShop: RectXZ = { x0: 541, z0: 175, x1: 549, z1: 183 }; //  9 x  9  lantern_shop
const hall: RectXZ = { x0: 555, z0: 156, x1: 581, z1: 172 }; //       27 x 17  magistrate_courtroom_yamen
const barn: RectXZ = { x0: 586, z0: 169, x1: 600, z1: 183 }; //       15 x 15  village_granary_v2
const bakery: RectXZ = { x0: 605, z0: 171, x1: 623, z1: 183 }; //     19 x 13  bakery_oven_house
const forgeA: RectXZ = { x0: 635, z0: 169, x1: 649, z1: 183 }; //     15 x 15  smithy_workshop
const forgeB: RectXZ = { x0: 654, z0: 169, x1: 668, z1: 183 }; //     15 x 15  smithy_workshop
const bunkhouse: RectXZ = { x0: 673, z0: 175, x1: 681, z1: 183 }; //   9 x  9  woodland_cabin

// South side of Main Street: doors face north (rotation 2), walls start at z 193.
const caravanYard: RectXZ = { x0: 539, z0: 193, x1: 557, z1: 205 }; // 19 x 13  stable_cart_shed
const inn: RectXZ = { x0: 562, z0: 203, x1: 588, z1: 219 }; //         27 x 17  grand_two_story_inn
const teahouse: RectXZ = { x0: 593, z0: 193, x1: 607, z1: 207 }; //    15 x 15  courtyard_teahouse (rotation 0: it has a north door)
const jail: RectXZ = { x0: 612, z0: 193, x1: 630, z1: 205 }; //        19 x 13  jail_barracks
const watchtower: RectXZ = { x0: 635, z0: 193, x1: 643, z1: 201 }; //   9 x  9  bandit_watchtower
const lodge: RectXZ = { x0: 655, z0: 193, x1: 673, z1: 205 }; //       19 x 13  carpenter_lumber_mill
const farmstead: RectXZ = { x0: 678, z0: 193, x1: 688, z1: 199 }; //   11 x  7  peasant_cottage_rect

// Forge Lane.
const bank: RectXZ = { x0: 612, z0: 146, x1: 624, z1: 164 }; //        13 x 19  pawnshop_bank, rotation 3 (door east)
const market: RectXZ = { x0: 634, z0: 150, x1: 640, z1: 160 }; //       7 x 11  market_stall_row, rotation 1 (arches east and west)
const shrine: RectXZ = { x0: 625, z0: 130, x1: 633, z1: 138 }; //       9 x  9  village_shrine

// Terrace Lane.
const bathhouse: RectXZ = { x0: 622, z0: 210, x1: 644, z1: 232 }; //   23 x 23  hot_spring_bathhouse, rotation 3 (arch east)

// The ends of Main Street.
const gatehouse: RectXZ = { x0: 522, z0: 179, x1: 534, z1: 197 }; //   13 x 19  village_gatehouse, rotation 1 (arches west and east)
const adit: RectXZ = { x0: 717, z0: 179, x1: 729, z1: 197 }; //        13 x 19  ascetic_mountain_cave, rotation 1 (mouth west), inside the head wall

const PLACES: PlaceLayout[] = [
  { id: 'hall', name: 'Red Anvil Hall', x: 568, z: 175, rect: hall, door: 'S', prefab: { id: 'magistrate_courtroom_yamen', rot: 0 } },
  { id: 'board', name: 'Gorge Notice Board', x: 575, z: 180 },
  { id: 'inn', name: 'Ember Kettle Inn', x: 575, z: 200, rect: inn, door: 'N', prefab: { id: 'grand_two_story_inn', rot: 2 } },
  { id: 'barracks', name: 'Gorge Watchtower & Jail', x: 621, z: 190, rect: jail, door: 'N', prefab: { id: 'jail_barracks', rot: 2 } },
  { id: 'scripture', name: 'Ancestor Shrine', x: 629, z: 141, rect: shrine, door: 'S', prefab: { id: 'village_shrine', rot: 0 } },
  { id: 'teahouse', name: 'Slag-Heap Teahouse', x: 600, z: 190, rect: teahouse, door: 'N', prefab: { id: 'courtyard_teahouse', rot: 0 } },
  { id: 'barn', name: 'Rock Granary', x: 593, z: 186, rect: barn, door: 'S', prefab: { id: 'village_granary_v2', rot: 0 } },
  { id: 'bakery', name: "Dou's Oven", x: 614, z: 186, rect: bakery, door: 'S', prefab: { id: 'bakery_oven_house', rot: 0 } },
  { id: 'forge', name: 'Great Redstone Forge', x: 642, z: 186, rect: forgeA, door: 'S', prefab: { id: 'smithy_workshop', rot: 0 } },
  { id: 'guardpost', name: 'West Gatehouse', x: 537, z: 186, rect: gatehouse, door: 'E', prefab: { id: 'village_gatehouse', rot: 1 } },
  { id: 'farmstead', name: 'Terrace Cottage', x: 683, z: 190, rect: farmstead, door: 'N', prefab: { id: 'peasant_cottage_rect', rot: 2 } },
  { id: 'lodge', name: 'Gorge Sawpit', x: 664, z: 190, rect: lodge, door: 'N', prefab: { id: 'carpenter_lumber_mill', rot: 2 } },
  { id: 'bunkhouse', name: "Miners' Row", x: 677, z: 186, rect: bunkhouse, door: 'S', prefab: { id: 'woodland_cabin', rot: 0 } },
  { id: 'farm', name: 'Terrace Plots', x: 653, z: 219 },
  { id: 'woods', name: 'Scrub Pine Stand', x: 672, z: 221 },
  { id: 'mine', name: 'Deep Vein Mine', x: 714, z: 188, rect: adit, door: 'W', prefab: { id: 'ascetic_mountain_cave', rot: 1 } },
  { id: 'plaza', name: 'Anvil Square', x: REDSTONE_PLAZA.x, z: REDSTONE_PLAZA.z },
  { id: 'gate', name: 'West Gate', x: 538, z: 189 },
];

/** The Red Anvil caravan yard, first door on the right inside the West Gate. */
export const REDSTONE_CARAVAN_YARD: BuildingSite = {
  name: 'Red Anvil Caravan Yard', prefab: { id: 'stable_cart_shed', rot: 2 }, rect: caravanYard, door: 'N', x: 548, z: 190,
};

/** Buildings that are not sim places of their own. */
const EXTRAS: BuildingSite[] = [
  REDSTONE_CARAVAN_YARD,
  { name: 'Gorge Market Stalls', prefab: { id: 'market_stall_row', rot: 1 }, rect: market, door: 'W', x: 631, z: 155 },
  { name: 'Three Weights Pawnshop & Bank', prefab: { id: 'pawnshop_bank', rot: 3 }, rect: bank, door: 'E', x: 627, z: 155 },
  { name: 'Cinder Spring Bathhouse', prefab: { id: 'hot_spring_bathhouse', rot: 3 }, rect: bathhouse, door: 'E', x: 647, z: 221 },
  { name: 'Red Lantern Workshop', prefab: { id: 'lantern_shop', rot: 0 }, rect: lanternShop, door: 'S', x: 545, z: 186 },
  { name: 'Gorge Watchtower', prefab: { id: 'bandit_watchtower', rot: 2 }, rect: watchtower, door: 'N', x: 639, z: 190, place: 'barracks' },
  { name: 'Great Redstone Forge, East Hall', prefab: { id: 'smithy_workshop', rot: 0 }, rect: forgeB, door: 'S', x: 661, z: 186, place: 'forge' },
];

const PATROL = [
  { name: 'West Gate', x: 538, z: 188 },
  { name: 'Anvil Square', x: 568, z: 188 },
  { name: 'Forge Lane', x: 629, z: 166 },
  { name: 'Mine Head', x: 708, z: 188 },
  { name: 'Terrace Lane', x: 649, z: 208 },
  { name: 'Inn Yard', x: 575, z: 200 },
];

// ---------------------------------------------------------------------------- nodes

/** Three terrace plots (10 x 6, the same size as Emerald Hollow's) east of Terrace Lane. */
function makePlots(): PlotLayout[] {
  const zs = [212, 221, 230];
  return zs.map((z0, id) => {
    const rect: RectXZ = { x0: 655, z0, x1: 664, z1: z0 + 5 };
    return { id, rect, x: (rect.x0 + rect.x1) / 2, z: (rect.z0 + rect.z1) / 2 };
  });
}

/** Ten scrub pines in two rows on the south-east floor. */
function makeTrees(): TreeLayout[] {
  const xs = [668, 675, 682, 689, 696], zs = [212, 226];
  const trees: TreeLayout[] = [];
  for (let r = 0; r < zs.length; r++) {
    for (let i = 0; i < xs.length; i++) {
      const id = trees.length;
      // Staggered so the stand does not read as a grid.
      trees.push({ id, species: 'pine', x: xs[i] + (r === 1 ? 3 : 0), z: zs[r] + (i % 2 === 0 ? 0 : 2), seed: 700 + id });
    }
  }
  return trees;
}

/**
 * Ten ore veins in the head wall, five either side of the adit. Same convention as Emerald
 * Hollow's quarry: the ore sits in the cliff column `faceX` over z = faceZ .. faceZ + 3, and the
 * miner stands one cell west of it.
 */
function makeVeins(): VeinLayout[] {
  const zs = [152, 157, 162, 167, 172, 201, 206, 211, 216, 221];
  return zs.map((z, id) => ({ id, x: REDSTONE_FACE_X - 1, z: z + 1, faceX: REDSTONE_FACE_X, faceZ: z }));
}

let cached: VillageLayout | null = null;

/** Redstone Gorge. Deterministic; safe to share (treat as read-only). */
export function redstoneGorgeLayout(): VillageLayout {
  if (!cached) {
    cached = {
      places: PLACES,
      plots: makePlots(),
      trees: makeTrees(),
      veins: makeVeins(),
      patrol: PATROL,
      bounds: REDSTONE_BOUNDS,
      gateRoad: REDSTONE_GATE_ROAD,
      caravanYard: REDSTONE_CARAVAN_YARD,
      extras: EXTRAS,
    };
  }
  return cached;
}
