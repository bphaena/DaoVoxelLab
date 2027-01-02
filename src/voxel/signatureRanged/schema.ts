/**
 * Four signature ranged weapons: the data model and the element swatches.
 *
 * Pure data, no three.js / DOM imports. Every weapon is an ordinary `GearDef` of the gear pack
 * (kind 'launcher'), so `GearRig`, `heldGroup`, `wieldGear` and `gearWearable` take it as is. Space is
 * the gear pack's: the fist's centre is the origin, the shot leaves along +Y and +Z is up, which puts
 * a bow's limbs along +-Z. The right hand holds the weapon (that is the hand the engine mounts a
 * two-hander in); the left draws the string or works the crank at the 'offhand' socket.
 */
import { glow, type Glow, type SocketDef, type Tone } from '../entities/schema';
import type { GearDef } from '../gear/schema';
import type { BowGeometry } from './flex';

export const SIGNATURE_RANGED_IDS = ['spirit_horn_bow', 'zhuge_repeating_crossbow', 'jade_throwing_knives', 'celestial_longbow'] as const;
export type SignatureRangedId = (typeof SIGNATURE_RANGED_IDS)[number];

export const ELEMENTS = ['default', 'flame', 'frost', 'lightning', 'jade'] as const;
export type Element = (typeof ELEMENTS)[number];

/** All an element changes: five tones. No sculpt ever asks which element it is. */
export interface Swatch {
  /** Lacquer, silk and fletching, and its shaded side. */
  accent: number;
  accentDark: number;
  /** Fittings. */
  trim: number;
  /** Inlays, and the few brightest cells. */
  glow: Glow;
  core: Glow;
}

/** The four elements. 'default' is each weapon's own fifth row, in its own file. */
export const ELEMENT_SWATCHES: Readonly<Record<Exclude<Element, 'default'>, Swatch>> = {
  flame: { accent: 0xea6a28, accentDark: 0xa83c16, trim: 0xf7b64e, glow: glow(0xff6a20, 0.7), core: glow(0xffb45a, 0.85) },
  frost: { accent: 0x8ccbea, accentDark: 0x3d74a6, trim: 0xe2eff8, glow: glow(0x58c8ff, 0.55), core: glow(0xc4f0ff, 0.7) },
  lightning: { accent: 0x6b4fd2, accentDark: 0x35267e, trim: 0xd6d0f0, glow: glow(0x9a70ff, 0.7), core: glow(0xdccbff, 0.8) },
  jade: { accent: 0x22a070, accentDark: 0x0f5a42, trim: 0xe4c65a, glow: glow(0x2fe09a, 0.55), core: glow(0xa4ffd4, 0.7) },
};

/** What flies: an arrow, a bolt, a knife. Points along +Y from its tail at the origin. */
export interface ProjectileDef extends GearDef {
  /** From the tail to the point, world units. */
  length: number;
}

export interface SignatureRangedDef extends GearDef {
  id: SignatureRangedId;
  kind: 'launcher';
  element: Element;
  projectile: ProjectileDef;
  /** How its limbs bend and where its string runs (null: nothing to draw). */
  bow: BowGeometry | null;
  /** Upper limit on the summed emissive level of all its cells. */
  glowBudget: number;
}

export type Forge = (c: Swatch, element: Element) => SignatureRangedDef;

export const socket = (id: string, y: number, z = 0, bone?: string): SocketDef => ({ id, bone, at: [0, y, z] });
/** Positive remainder. */
export const mod = (n: number, m: number): number => ((n % m) + m) % m;
/** Alternating bands of `a` and `b`, `n` cells to the repeat, `a` on the first. */
export const bands = (n: number, a: Tone, b: Tone, axis: 'y' | 'z' = 'z') => (_x: number, y: number, z: number): Tone => (mod(axis === 'y' ? y : z, n) === 0 ? a : b);
