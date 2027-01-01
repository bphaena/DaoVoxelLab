/**
 * Held weapons, Qi launchers and swinging doors: the data model.
 *
 * Pure data, no three.js / DOM imports (safe in tests and workers). Everything is a tree of the
 * entity pack's `BoneDef` sculpts (CELL = 1/16 world unit), so it shares that pack's mesher, baked
 * occlusion, glow and material.
 *
 * HELD GEAR stands up in its own space: the fist's centre is the origin, the business end (blade tip,
 * spear head, muzzle) points along +Y and the cutting edge faces -Z. Laid forward by -90 degrees
 * about X, as the avatars' hand sockets expect, that is point forward, edge down.
 *
 * DOORS: see doors.ts.
 */
import type { BoneDef, LightDef, SocketDef } from '../entities/schema';

export const WEAPON_CLASSES = ['jian', 'twin_daggers', 'dao', 'greatsword', 'spear', 'staff'] as const;
export type WeaponClass = (typeof WEAPON_CLASSES)[number];

export const MATERIAL_TIERS = ['wood_bronze', 'iron', 'spirit_steel', 'jade_gold'] as const;
export type MaterialTier = (typeof MATERIAL_TIERS)[number];

export const LAUNCHER_IDS = ['qi_launcher_t1', 'qi_launcher_t2', 'qi_launcher_t3'] as const;
export type LauncherId = (typeof LAUNCHER_IDS)[number];

export const LEGENDARY_IDS = ['dragonfang_blade', 'monarch_wing_blades'] as const;
export type LegendaryId = (typeof LEGENDARY_IDS)[number];

/** What one hand holds. */
export interface GearPart {
  hand: 'R' | 'L';
  /** The first bone is the grip, pivoted at the origin; every other bone hangs from it. */
  bones: readonly BoneDef[];
  /**
   * Named points: 'tip' and 'base' span the blade (slash trails, hit tests), 'offhand' is where the
   * second hand goes, 'muzzle' is where rockets leave, 'core' is the brightest glow.
   */
  sockets: readonly SocketDef[];
}

export interface GearDef {
  /** 'jian:iron' for tiered melee, otherwise the launcher / legendary id. */
  id: string;
  name: string;
  kind: 'melee' | 'launcher' | 'legendary';
  weaponClass?: WeaponClass;
  material?: MaterialTier;
  /** Launchers: 1..3. */
  launcherTier?: 1 | 2 | 3;
  /** Right hand first; a pair has a second part for the left. */
  parts: readonly GearPart[];
  /** Resting pitch in the hand, radians: 0 = level and forward, PI / 2 = upright. */
  aim: number;
  /** Bones that hang by gravity (tassels), whatever angle the weapon is held at. */
  dangles: readonly string[];
  lights?: readonly LightDef[];
  /** Upper triangle limit for all parts together. */
  budget: number;
}

/** Shorthand for the sculpt bones of this pack: centred on x and z, pivot at the parent's origin. */
export const part = (id: string, parent: string | undefined, sculpt: BoneDef['sculpt'], extra: Partial<BoneDef> = {}): BoneDef => ({ id, parent, at: [0, 0, 0], odd: 'xz', sculpt, ...extra });
