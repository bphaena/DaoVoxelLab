/**
 * The realm as authored data (plan §4, §6.1, §7).
 *
 * `defaultWorldSpec()` is the two-town realm: Emerald Hollow, the farming valley, and Redstone
 * Gorge, the mining town, joined by the Trade Road. A settlement is just a `SettlementSpec`:
 * a third town is one more spec and one more road.
 */
import { EMERALD_HOLLOW_CAST } from '../casts/emeraldHollow';
import { REDSTONE_GORGE_CAST } from '../casts/redstoneGorge';
import { emeraldHollowLayout } from '../layouts/emeraldHollow';
import { redstoneGorgeLayout } from '../layouts/redstoneGorge';
import { TRADE_ROAD_BORDER, TRADE_ROAD_WAYPOINTS } from './road';
import type { CampSpec, RoadSpec, SettlementSpec, WorldSpec } from './types';

/** The voxel world the realm is laid out in. */
export const WORLD_SIZE = { x: 768, y: 64, z: 384 } as const;

/** Emerald Hollow's quarry veins that are worked out in the realm (2 of 6 stay live). */
export const EMERALD_DEPLETED_VEINS: readonly number[] = [0, 1, 4, 5];

/**
 * Emerald Hollow in the realm: the same valley, layout and seventeen villagers as the standalone
 * village, but its old quarry is nearly worked out, so it cannot keep itself in tools. It grows
 * more than it eats and sells grain, bread and timber.
 */
export function emeraldHollowSpec(): SettlementSpec {
  return {
    id: 0,
    name: 'Emerald Hollow',
    layout: emeraldHollowLayout(),
    cast: EMERALD_HOLLOW_CAST,
    config: {
      depletedVeins: EMERALD_DEPLETED_VEINS.slice(),
      // The two live veins are thin: a trickle of ore, never enough for nine tool users.
      veinRegenMin: 4320,
      // Imported iron lands in the barn; Tie Dachui forges from it.
      forgeDrawsBarnIron: true,
      // The quarry no longer fills an ore store, so the steward stops budgeting for one.
      reserve: { ore: 0 },
      initialBarn: { ore: 0, iron: 6 },
    },
    features: { cave: true },
    cart: 'Green Banner',
  };
}

/**
 * Redstone Gorge: sixteen villagers on a mine. Ten rich veins and two smiths make far more iron
 * and tools than it needs; three terrace plots and a stand of scrub pine do not feed or warm it.
 */
export function redstoneGorgeSpec(): SettlementSpec {
  return {
    id: 1,
    name: 'Redstone Gorge',
    layout: redstoneGorgeLayout(),
    cast: REDSTONE_GORGE_CAST,
    config: {
      forgeDrawsBarnIron: true,
      // Sixteen mouths on three terrace plots: a small granary, topped up by the carts.
      reserve: { grain: 48, bread: 96 },
      initialBarn: { grain: 120, bread: 96 },
      // Granny Dou bakes what the terraces and the grain carts allow.
      quotas: { bread: 24 },
      quotaMax: { bread: 32, iron: 8 },
      // The Ember Kettle keeps three hearths against the gorge wind.
      hearthWood: 6,
    },
    features: { cave: false },
    cart: 'Red Anvil',
  };
}

export function tradeRoadSpec(): RoadSpec {
  return {
    name: 'Trade Road',
    a: 0,
    b: 1,
    polyline: TRADE_ROAD_WAYPOINTS.map((w) => ({ ...w })),
    border: TRADE_ROAD_BORDER,
  };
}

/**
 * What lives beside the Trade Road (plan §6.10): bandits in the pass south of the border, a
 * cult's shrine in the hills north of the road, wolves in the Emerald woods and the spirit boar
 * in a thicket on the Redstone side.
 */
export function defaultCamps(): CampSpec[] {
  return [
    { kind: 'bandits', name: 'Broken Axle Camp', site: { x: 430, z: 300 }, strength: 3, cap: 4 },
    { kind: 'cultists', name: 'Hollow Moon Shrine', site: { x: 330, z: 110 }, strength: 3, cap: 4, elder: true },
    { kind: 'wolves', name: 'Wolf Den', site: { x: 300, z: 320 }, strength: 3, cap: 4 },
    { kind: 'boar', name: 'Boar Thicket', site: { x: 460, z: 130 }, strength: 1, cap: 1 },
  ];
}

export function defaultWorldSpec(): WorldSpec {
  return {
    size: { ...WORLD_SIZE },
    settlements: [emeraldHollowSpec(), redstoneGorgeSpec()],
    roads: [tradeRoadSpec()],
    peddler: { name: 'Old Pan the Peddler', home: 0 },
    camps: defaultCamps(),
  };
}
