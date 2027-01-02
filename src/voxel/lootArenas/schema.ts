/**
 * Wilderness boss arenas: what an open fighting ground adds to an ordinary prefab blueprint.
 *
 * Pure data (no three.js, no DOM). Local space is the prefab one: +X east, +Z south, y = 0 the
 * fighting floor (feet at y = 1), the way in faces south. An `ArenaBlueprint` IS a
 * `PrefabBlueprint`, so `stampBlueprint`, `registerStamp` and `PrefabRegistry` take it as it is.
 *
 * The anchors are positions only: who fights there and what drops belongs to the encounter.
 */
import type { FootprintId, LocalCell, PrefabBlueprint } from '../prefabs/schema';
import type { PropRotation } from '../props/placement';

export type ArenaId = 'spirit_peach_ridge_clearing' | 'sunken_eclipse_sanctum';

/** An inclusive box of cells. */
export interface ArenaBox {
  min: LocalCell;
  max: LocalCell;
}

/** One micro-prop, in local space: the minimum corner of its rotated footprint, as in `PlacedProp`. */
export interface ArenaProp {
  propId: string;
  x: number;
  y: number;
  z: number;
  rot: PropRotation;
  variant?: string;
}

export interface ArenaAnchors {
  /** Feet cell at the outer edge of the plot, in the middle of the way in. */
  entrance: LocalCell;
  /** Where a challenger first stands on the fighting floor. */
  playerStart: LocalCell;
  /** Feet cell in the middle of the floor. */
  bossSpot: LocalCell;
  /** Where the spoils appear: off the fighting floor, reachable on foot. */
  lootSpot: LocalCell;
  /** High feet cells around the edge with room to land on: for leapers and flying swords. */
  perches: readonly LocalCell[];
  /** Points in the open air over the floor for a hovering body. */
  hoverSpots: readonly LocalCell[];
}

export interface ArenaBlueprint extends PrefabBlueprint {
  id: ArenaId;
  /** Local y of the layer that lies level with the land around it (0 = the floor itself). */
  groundY: number;
  /** The fight's own space: dead-flat floor under it, and not one block in it, edge to edge. */
  clear: ArenaBox;
  anchors: ArenaAnchors;
  props: readonly ArenaProp[];
}

/**
 * Footprint id of an arena plot. The prefab schema's table stops at 31 x 31; nothing looks a
 * placed blueprint's id up in it (`swapBlueprint` only compares ids), so equal sizes share an id.
 */
export const arenaFootprint = (w: number, d: number): FootprintId => `ARENA_${w}x${d}` as unknown as FootprintId;

/** Most blocks with a light halo (lanterns, crystals, fires) one arena may hold, in any palette. */
export const ARENA_GLOW_BUDGET = 32;
/** Shortest side of the clear fighting floor, and the open height over it. */
export const ARENA_MIN_SPAN = 25;
export const ARENA_MIN_AIR = 14;
