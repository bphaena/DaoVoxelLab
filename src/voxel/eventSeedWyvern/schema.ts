/**
 * Wyvern Crag: one world event in three stages on ONE 41 x 41 plot of scorched mountainside.
 *
 * Pure data (no three.js, no DOM). Local space is the prefab one: +X east, +Z south, the way in
 * faces south. Each stage IS a `PrefabBlueprint` of the same extents, so `stampBlueprint`,
 * `swapBlueprint`, `registerStamp` and `PrefabRegistry` take it as it is.
 *
 * Every stage is drawn around the same land level (`LAND`: that layer replaces the turf) and fills the
 * same anchor table, so a seed evolves where it stands: same origin, same rotation, same lookups.
 * Anchors are positions only: who fights there and what drops belongs to the encounter.
 */
import type { FootprintId, LocalCell, PrefabBlueprint } from '../prefabs/schema';

export type SeedStage = 1 | 2 | 3;
export type SeedStageId = 'wyvern_seed_clutch' | 'wyvern_seed_roost' | 'wyvern_seed_lair';

/** Edge of the plot and the extent upwards that every stage keeps open to the sky. */
export const SEED_SIZE = 41;
export const SEED_HEIGHT = 34;
/** Middle column of the plot, and the row the fighting ground is centred on: the cliff at the back needs the depth. */
export const MID = 20;
export const HEART_Z = 22;
/** Local y of the layer that lies level with the land around the plot. */
export const LAND = 3;
/** Half the width of the southern way in (five voxels, clear all the way up). */
export const PATH = 2;

/** An inclusive box of cells. */
export interface SeedBox {
  min: LocalCell;
  max: LocalCell;
}

/** The anchor table. In every stage each anchor stands in the SAME column; only its height follows the ground. */
export interface SeedAnchors {
  /** Feet cell at the southern edge, in the middle of the way in. */
  entrance: LocalCell;
  /** Where a challenger first stands. */
  playerStart: LocalCell;
  /** Middle of the fighting ground; among the eggs while the seed sleeps. */
  heart: LocalCell;
  /** Where spoils appear: at the foot of the cliff. */
  lootSpot: LocalCell;
  /** Where the treasure lies: behind the clutch, later in the ledge nest, at last in the Hoard Alcove. */
  hoardSpot: LocalCell;
  /** Four feet cells on the ground where young wyverns land. */
  broodSpots: readonly LocalCell[];
  /** Feet cells on four crags, each on a flat top at least 3 x 3: where a wyvern settles. */
  perchSpots: readonly LocalCell[];
  /** In the open air high over the heart: where the broodmother circles in. */
  skySpot: LocalCell;
  /** Open air over the floor for hovering bodies. */
  hoverSpots: readonly LocalCell[];
}

export interface SeedBlueprint extends PrefabBlueprint {
  id: SeedStageId;
  stage: SeedStage;
  groundY: typeof LAND;
  /** The fighting space: dead-flat floor under it and nothing in it up to the sky. Null while the seed sleeps. */
  clear: SeedBox | null;
  anchors: SeedAnchors;
}

/** Same id for all three stages: `swapBlueprint` compares ids and looks nothing up by them. */
export const SEED_FOOTPRINT = `SEED_${SEED_SIZE}x${SEED_SIZE}` as unknown as FootprintId;

/** Most blocks with a light halo (eggs, magma) each stage may hold, in any palette. */
export const SEED_GLOW_BUDGET: Readonly<Record<SeedStage, number>> = { 1: 10, 2: 20, 3: 34 };
/** Shortest side of the clear fighting floor. */
export const SEED_CLEAR_SPAN: Readonly<Record<SeedStage, number>> = { 1: 0, 2: 23, 3: 27 };
