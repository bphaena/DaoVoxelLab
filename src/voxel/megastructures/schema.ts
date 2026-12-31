/**
 * Mega-structure schema: what a monumental building adds to an ordinary prefab blueprint.
 *
 * Pure data (no three.js, no DOM), safe in Vitest and workers. Local space is the prefab one:
 * +X east, +Z south, y = 0 the bottom layer of the grid, front doors face south.
 *
 * A `MegaStructure` IS a `PrefabBlueprint`, so `stampBlueprint`, `snapPlacement`, `registerStamp`
 * and `socketCells` take one as it is. Only its footprint id is not in the standard table: the
 * plots are far larger than S / M / L, so each size gets an id of its own (see `megaFootprint`).
 */
import type { FootprintId, LocalCell, PrefabBlueprint, SocketSide } from '../prefabs/schema';
import type { PropRotation } from '../props/placement';
import type { PaletteThemeId } from './palettes';

export type MegaStructureId =
  | 'imperial_throne_palace'
  | 'nine_tier_ascension_pagoda'
  | 'grand_sect_citadel'
  | 'grand_martial_amphitheater'
  | 'grand_trading_guildhall'
  | 'subterranean_dragon_vault';

/** A monumental way in: the box `width` x `height` around `center` is clear, `depth` voxels inward. */
export interface MegaEntrance {
  id: string;
  /** The way it faces, seen from inside. */
  side: SocketSide;
  /** Feet cell in the middle of the opening's outer layer. */
  center: LocalCell;
  width: number;
  height: number;
  /** Thickness of the wall it goes through. */
  depth: number;
}

/** An inclusive box of cells that holds no block at all: the room you look up in. */
export interface MegaHall {
  name: string;
  min: LocalCell;
  max: LocalCell;
}

/** One piece of micro-prop furniture, in local space. Same meaning as `PlacedProp`. */
export interface MegaPropAnchor {
  propId: string;
  /** Minimum corner of the prop's rotated voxel footprint (fractions allowed: props centre on odd halls). */
  x: number;
  y: number;
  z: number;
  /** Quarter turns clockwise from above: 0 faces south, 1 west, 2 north, 3 east. */
  rot: PropRotation;
  variant?: string;
  tag?: string;
}

export interface MegaStructure extends PrefabBlueprint {
  id: MegaStructureId;
  /** Local y of the layer level with the land around it: 0 on the surface, higher where it is dug in. */
  groundY: number;
  entrances: readonly MegaEntrance[];
  halls: readonly MegaHall[];
  /** Balconies, terraces and roof decks open to the sky: feet cells a flying sword can land on. */
  landings: readonly LocalCell[];
  props: readonly MegaPropAnchor[];
  theme: PaletteThemeId;
}

/**
 * Footprint id of a mega plot. The prefab schema's table is closed, so this is the one place that
 * widens it. Nothing looks a placed blueprint's footprint up in that table: `swapBlueprint` only
 * compares ids, and equal sizes give equal ids.
 */
export const megaFootprint = (w: number, d: number): FootprintId => `XL_${w}x${d}` as unknown as FootprintId;

/** Most voxels with a light halo (lanterns, crystals, fires) one mega-structure may hold, in any theme. */
export const MEGA_GLOW_BUDGET = 96;
