/**
 * Rival martial schools: what a school compound adds to an ordinary prefab blueprint.
 *
 * Pure data (no three.js, no DOM). Local space is the prefab one: +X east, +Z south, the gate
 * faces south. A `DojoBlueprint` IS a `PrefabBlueprint`, so `stampBlueprint`, `registerStamp` and
 * `PrefabRegistry` take it as it is.
 *
 * Both compounds share one plot (45 x 39) and one set of levels: the land lies level with y = 1,
 * the yard two steps above it at y = 3, the hall floor one more step up at y = 4.
 */
import type { PaletteThemeId } from '../prefabs/palette';
import type { FootprintId, LocalCell, PrefabBlueprint } from '../prefabs/schema';
import type { PropRotation } from '../props/placement';

export type DojoId = 'iron_fist_foundry_dojo' | 'bamboo_mist_sword_dojo';

/** One micro-prop, in local space: the minimum corner of its rotated footprint, as in `PlacedProp`. */
export interface DojoProp {
  propId: string;
  x: number;
  y: number;
  z: number;
  rot: PropRotation;
}

/** Feet cells, every one of them standable and reachable on foot from `gateEntry`. */
export interface DojoAnchors {
  /** The foot of the gate steps, on the outer edge of the plot. */
  gateEntry: LocalCell;
  /** The master's place on the hall dais. */
  masterSpot: LocalCell;
  /** Marked squares where four disciples drill. */
  discipleSpots: readonly [LocalCell, LocalCell, LocalCell, LocalCell];
  /** Where a striker stands, one step in front of each training dummy. */
  dummySpots: readonly [LocalCell, LocalCell, LocalCell];
  /** Middle of a clear 3 x 3 pad, left empty for the school workbench. */
  workbenchSpot: LocalCell;
  /** Middle of a clear 3 x 3 pad, left empty for the school stele. */
  steleSpot: LocalCell;
  /** On the meditation mat. */
  meditationSpot: LocalCell;
  /** Middle of the sparring floor. */
  sparringCenter: LocalCell;
}

/** An inclusive box of cells. */
export interface DojoBox {
  min: LocalCell;
  max: LocalCell;
}

export interface DojoBlueprint extends PrefabBlueprint {
  id: DojoId;
  /** The regional look this school is meant to wear; `stampDojo` uses it unless told otherwise. */
  palette: PaletteThemeId;
  /** Local y of the layer that lies level with the land around the plot. */
  groundY: number;
  /** Flat square inside the sparring floor with nothing in the air over it. */
  sparring: DojoBox;
  /** The great hall's open floor: clear from the boards up for at least `DOJO_MIN_CEILING`. */
  hall: DojoBox;
  anchors: DojoAnchors;
  /** Town catalog props only. */
  propPlacements: readonly DojoProp[];
}

export const DOJO_W = 45;
export const DOJO_D = 39;
/** Both gates, sparring floors and halls share this axis. */
export const AXIS = 22;
export const LAND = 1;
export const YARD = 3;
export const HALL = 4;

/** Footprint id of a dojo plot: the prefab table stops at 35 x 23, and nothing looks a placed blueprint's id up in it. */
export const DOJO_FOOTPRINT = `DOJO_${DOJO_W}x${DOJO_D}` as unknown as FootprintId;

/** Most light sources one compound may hold: haloed blocks and glowing props together. */
export const DOJO_GLOW_BUDGET = 48;
export const DOJO_MIN_CEILING = 6;
