/**
 * The Jade-Armoured Warlord's proving ground: what it adds to an ordinary prefab blueprint.
 *
 * Pure data (no three.js, no DOM). Local space is the prefab one: +X east, +Z south, y = 0 the
 * fighting floor (feet at y = 1), the War-Gate faces south. A `WarlordArenaBlueprint` IS a
 * `PrefabBlueprint`, so `stampBlueprint`, `registerStamp` and `PrefabRegistry` take it as it is.
 *
 * The anchors are positions only: who fights there and what drops belongs to the encounter.
 */
import type { FootprintId, LocalCell, PrefabBlueprint } from '../prefabs/schema';

/** Side of the square plot, and its middle column. */
export const PLOT = 55;
export const MID = 27;
/** The proving floor is an octagon this far from side to side. */
export const FLOOR_SPAN = 31;
/** Octagon distances: the floor's edge, then the flush margin before the first step. */
export const FLOOR_EDGE = 15.5;
export const MARGIN_EDGE = 17.5;
/** Layer under the feet of someone on the command dais, and on the wall-walk behind the top tier. */
export const DAIS = 4;
/** Half the clear width of the War-Gate (7 wide), and its clear height. */
export const GATE_HALF = 3;
export const GATE_CLEAR = 7;
/** Most blocks with a light halo (lanterns, fires) the arena may hold, in any palette. */
export const WARLORD_GLOW_BUDGET = 28;

/** Distance from the middle measured in octagons: the straight sides face N, E, S and W. */
export const octagon = (dx: number, dz: number): number => Math.max(Math.abs(dx), Math.abs(dz), (Math.abs(dx) + Math.abs(dz)) / Math.SQRT2);

export interface WarlordArenaAnchors {
  /** Feet cell at the outer edge of the plot, in the middle of the War-Gate. */
  entrance: LocalCell;
  /** Where the challenger first stands on the proving floor, facing north. */
  playerStart: LocalCell;
  /** Feet cell in the very middle of the floor. */
  bossSpot: LocalCell;
  /** Before the war throne on the command dais: where the Warlord can wait for a challenger. */
  commandSpot: LocalCell;
  /** Where the spoils appear: the front of the dais, off the fighting floor. */
  lootSpot: LocalCell;
  /** A feet cell under each war banner. The banners themselves are part of the blueprint. */
  bannerSpots: readonly LocalCell[];
}

export interface WarlordArenaBlueprint extends PrefabBlueprint {
  id: 'warlord_proving_ground';
  /** Local y of the layer that lies level with the land around it (0 = the floor itself). */
  groundY: number;
  anchors: WarlordArenaAnchors;
}

/**
 * Footprint id of the plot. The prefab schema's table stops at 31 x 31; nothing looks a placed
 * blueprint's id up in it (`swapBlueprint` only compares ids).
 */
export const WARLORD_FOOTPRINT = `ARENA_${PLOT}x${PLOT}` as unknown as FootprintId;
