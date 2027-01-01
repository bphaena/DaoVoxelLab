/**
 * Dojo compound schema: what the mountain school adds to an ordinary prefab blueprint.
 *
 * Pure data (no three.js, no DOM), safe in Vitest and workers. Local space is the prefab one: +X
 * east, +Z south, y = 0 the lowest floor layer (the gate plaza), so feet at the gate are at y = 1.
 */
import type { DoorSize, DoorStyle } from '../gear/doors';
import type { FootprintId, LocalCell, PrefabBlueprint, SocketSide } from '../prefabs/schema';
import type { PropRotation } from '../props/placement';

/** A standable feet cell and the way somebody standing on it looks. */
export interface DojoAnchor extends LocalCell {
  facing: SocketSide;
}

/**
 * The places gameplay asks for. Every one is a free feet cell that can be walked to from the gate;
 * the thing it looks at (a dummy, the workbench, the crystal) is the prop or block in front of it.
 */
export interface DojoAnchors {
  /** Under the gate, looking up the steps. */
  gateEntry: DojoAnchor;
  /** Master Shen's place on the dais. */
  masterSpot: DojoAnchor;
  /** On the four alcove mats. */
  discipleSpots: readonly [DojoAnchor, DojoAnchor, DojoAnchor, DojoAnchor];
  /** Arm's length in front of each wooden dummy; `dummySpots[i]` goes with the prop tagged `dojo_dummy_<i>`. */
  dummySpots: readonly [DojoAnchor, DojoAnchor, DojoAnchor];
  /** In front of the Technique Rune Workbench. */
  workbenchSpot: DojoAnchor;
  /** In front of the Technique Stele. */
  steleSpot: DojoAnchor;
  /** On the ledge, looking past the spirit crystal at the waterfall. */
  meditationSpot: DojoAnchor;
  /** The eye line of the Yin-Yang ring. */
  sparringCenter: DojoAnchor;
}

/** One piece of micro-prop furniture, in local space. Same meaning as `PlacedProp`. */
export interface DojoPropPlacement {
  propId: string;
  /** Minimum corner of the prop's ROTATED voxel footprint (quarter fractions allowed). */
  x: number;
  y: number;
  z: number;
  /** Quarter turns clockwise from above: 0 faces south, 1 west, 2 north, 3 east. */
  rot: PropRotation;
  variant?: string;
  tag: string;
}

/** A doorway and the swinging door made for it. `x, y, z` is the lowest corner of its voxels. */
export interface DojoDoorPlacement {
  id: string;
  style: DoorStyle;
  size: DoorSize;
  x: number;
  y: number;
  z: number;
  /** Quarter turns clockwise from above; the door's front (outdoors) faces south at 0. */
  rot: PropRotation;
}

/** An inclusive box of feet-and-up cells that holds no block. */
export interface DojoArea {
  id: 'gate' | 'courtyard' | 'hall' | 'terrace';
  name: string;
  min: LocalCell;
  max: LocalCell;
}

export interface DojoBlueprint extends PrefabBlueprint {
  anchors: DojoAnchors;
  /** The open volume of each of the four areas. */
  areas: readonly DojoArea[];
  doorPlacements: readonly DojoDoorPlacement[];
  propPlacements: readonly DojoPropPlacement[];
}

/**
 * Footprint id of the plot. The prefab schema's table is closed and has nothing this big; nothing
 * looks a placed blueprint up in it (`swapBlueprint` only compares ids), so this id is safe.
 */
export const DOJO_FOOTPRINT = 'XL_45x39' as unknown as FootprintId;

/** Most voxels with a light halo (lanterns, spirit lanterns, crystals, fires) the compound may hold. */
export const DOJO_GLOW_BUDGET = 48;
