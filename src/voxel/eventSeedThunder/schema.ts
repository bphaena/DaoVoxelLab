/**
 * Thunder Peak: one world event in three stages on ONE 41 x 41 mountain-top plot.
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
export type SeedStageId = 'thunder_seed_cairn' | 'thunder_seed_shrine' | 'thunder_seed_crucible';

/** Edge of the plot, its middle voxel, and the extent upwards that every stage keeps open to the sky. */
export const SEED_SIZE = 41;
export const MID = 20;
export const SEED_HEIGHT = 36;
/** Local y of the layer that lies level with the land around the plot. */
export const LAND = 3;
/** Half the width of the southern way in (five voxels, clear all the way up). */
export const PATH = 2;

/** An inclusive box of cells. */
export interface SeedBox {
  min: LocalCell;
  max: LocalCell;
}

/**
 * The anchor table. In every stage each ground anchor stands in the SAME column; only its height follows
 * the ground. `strikePoints` are the only ones that move, with the tips lightning would seek.
 */
export interface SeedAnchors {
  /** Feet cell at the southern edge, in the middle of the way in. */
  entrance: LocalCell;
  /** Where a challenger first stands. */
  playerStart: LocalCell;
  /** First free cell over the middle column: on the cairn's capstone, later on the arena floor. */
  heart: LocalCell;
  /** Where spoils appear: the northern side, reachable on foot. */
  lootSpot: LocalCell;
  /** Four feet cells where lightning elementals step out. */
  summonSpots: readonly LocalCell[];
  /** In the open air over the heart: where the Thunder God hangs before it comes down. */
  skySpot: LocalCell;
  /** Open air over the floor for hovering bodies. */
  hoverSpots: readonly LocalCell[];
  /** Highest blocks of pillars, rods and trunks: where a bolt would land. */
  strikePoints: readonly LocalCell[];
}

export interface SeedBlueprint extends PrefabBlueprint {
  id: SeedStageId;
  stage: SeedStage;
  groundY: typeof LAND;
  /** The fighting space: dead-flat floor under it and nothing in it up to the sky. Null while the seed sleeps. */
  clear: SeedBox | null;
  anchors: SeedAnchors;
  /** Boxes whose blocks hang in the air on purpose (the shrine's rune stones). Everything else is grounded. */
  floating: readonly SeedBox[];
}

/** Same id for all three stages: `swapBlueprint` compares ids and looks nothing up by them. */
export const SEED_FOOTPRINT = `SEED_${SEED_SIZE}x${SEED_SIZE}` as unknown as FootprintId;

/** Most blocks with a light halo (crystals, lanterns, fires) each stage may hold, in any palette. */
export const SEED_GLOW_BUDGET: Readonly<Record<SeedStage, number>> = { 1: 10, 2: 24, 3: 40 };
/** Shortest side of the clear fighting floor. */
export const SEED_CLEAR_SPAN: Readonly<Record<SeedStage, number>> = { 1: 0, 2: 23, 3: 27 };
