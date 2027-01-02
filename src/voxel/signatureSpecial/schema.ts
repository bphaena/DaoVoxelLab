/**
 * Four special wuxia weapons and their forms: the data model. Pure data, no three.js.
 *
 * Every weapon is a `GearDef` of the gear pack (fist at the origin, business end along +Y, cutting
 * edge to -Z, CELL = 1/16), so `GearRig`, `heldGroup` and `wieldGear` take it as it is. Its moves
 * are baked by `src/combat/anim` and play on `PlayerAvatar` unchanged.
 */
import type { Tone } from '../entities/schema';
import type { GearDef } from '../gear/schema';

export const SPECIAL_IDS = ['iron_war_fan', 'twin_hook_swords', 'dragon_kwan_dao', 'wind_fire_wheels'] as const;
export type SpecialId = (typeof SPECIAL_IDS)[number];

export const ELEMENTS = ['default', 'flame', 'frost', 'lightning', 'jade'] as const;
export type Element = (typeof ELEMENTS)[number];

/** All an element changes: the cells are the same in all five, and so are the moves. */
export interface ElementSwatch {
  /** Silk, cord and tassels, and their shaded ends. */
  accent: Tone;
  accentDark: Tone;
  /** Fittings: collars, bands, inlaid pictures. */
  trim: Tone;
  /** The few self-lit cells. */
  glow: Tone;
}

export interface SpecialOptions {
  element?: Element;
}

export interface SpecialDef extends GearDef {
  weapon: SpecialId;
  element: Element;
}
