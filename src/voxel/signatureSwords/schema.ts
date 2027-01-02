/**
 * The four signature swords: ids, element variants and what a built sword is. Pure data, no
 * three.js: everything stands on the gear pack's `GearDef` (fist at the origin, point along +Y,
 * edge to -Z) and the martial pose layer's `Move`.
 */
import type { Move } from '../../combat/anim/sample';
import type { WeaponClass } from '../gear/schema';

export const SIGNATURE_SWORD_IDS = ['cloud_swallow_sabers', 'thunder_jade_jian', 'crimson_lotus_dao', 'obsidian_greatsword'] as const;
export type SignatureSwordId = (typeof SIGNATURE_SWORD_IDS)[number];

/** Looks only: an element repaints a sword's accents and does nothing else. */
export const ELEMENTS = ['default', 'flame', 'frost', 'lightning', 'jade'] as const;
export type Element = (typeof ELEMENTS)[number];

/** What a driver needs to know about a move besides its pose: how long, how many blows, where it goes. */
export interface MoveCue {
  /** How long the move is meant to take, in seconds (a Heavy: from its release). */
  seconds: number;
  /** Normalised times at which the blade meets what stands in front. */
  contact: readonly number[];
  /** The blow is a knock-up. */
  launch?: boolean;
  /** The blow comes down on the ground. */
  slam?: boolean;
  /** How far the art is meant to carry the fighter forward, in voxels. */
  travel?: number;
}

/**
 * A martial `Move` that may also turn the whole figure. `BodyPose` stops at what hips and waist can
 * twist, so a full spin is its own track: radians about the vertical, positive to the figure's left,
 * from 0 to a whole number of turns (the end faces where the start did). Anything that plays a
 * plain `Move` plays this one too; `turnAt` adds the spin.
 */
export interface SignatureMove extends Move {
  turn: { readonly yaw: readonly number[]; readonly slopes: readonly number[] };
  cue: MoveCue;
}

export interface SignatureForm {
  /** The class whose numbers (reach, cadence, damage) suit the sword best. */
  like: WeaponClass;
  /** Ids in `SWORD_MOVES`. */
  combo: readonly [string, string, string];
  heavy: string;
}

export const SWORD_FORMS: Readonly<Record<SignatureSwordId, SignatureForm>> = {
  cloud_swallow_sabers: { like: 'twin_daggers', combo: ['swallow_1', 'swallow_2', 'swallow_3'], heavy: 'swallow_heavy' },
  thunder_jade_jian: { like: 'jian', combo: ['thunder_1', 'thunder_2', 'thunder_3'], heavy: 'thunder_heavy' },
  crimson_lotus_dao: { like: 'dao', combo: ['lotus_1', 'lotus_2', 'lotus_3'], heavy: 'lotus_heavy' },
  obsidian_greatsword: { like: 'greatsword', combo: ['obsidian_1', 'obsidian_2', 'obsidian_3'], heavy: 'obsidian_heavy' },
};
