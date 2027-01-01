/**
 * Bosses and dungeon creatures: the data model, an extension of the entity pack's.
 *
 * Pure data and logic, no three.js / DOM imports. Same space and lattice as `../entities/schema`:
 * world units, ground at y = 0, everything FACES -Z (+x is the creature's right), CELL = 1/16.
 */
import type { BoneDef, EntityDef, Vec3 } from '../entities/schema';
import type { PoseBuffer } from './pose';

export interface BossBone extends BoneDef {
  /** Its glowing cells brighten and dim with the pose's `glow` (Qi cores, silk sacs, the wasp's abdomen). */
  pulse?: boolean;
  /** Draw it as a see-through membrane of this opacity. */
  veil?: number;
  /** Drawn only in these stages of `BossDef.stages`. Absent = always. */
  stages?: readonly string[];
}

/** A box that moves with a bone. Without `at` and `size` it hugs the bone's own voxels. */
export interface HitBoxDef {
  id: string;
  bone: string;
  /** Centre and full size in the bone's space, world units. */
  at?: Vec3;
  size?: Vec3;
}

/** Where a boss is vulnerable: a sphere around one of its sockets. */
export interface WeakPointDef {
  socket: string;
  radius: number;
  /** Open only in these states / stages. Absent = always. */
  states?: readonly string[];
  stages?: readonly string[];
}

export interface StateDef {
  /** Phase of the fight this state belongs to (the tree boss counts across its three bodies). */
  phase: number;
  /** One loop of an attack, seconds: `t` = 0 is its start. 0 = an endless idle or gait. */
  period: number;
  /** Seconds into the loop when the blow lands or the breath starts. */
  strikeAt?: number;
}

export interface BossDef extends EntityDef {
  bones: readonly BossBone[];
  /** The first one is the default. */
  states: Readonly<Record<string, StateDef>>;
  /** Damage looks, first one the default. Empty for bosses with a single look. */
  stages: readonly string[];
  hitBoxes: readonly HitBoxDef[];
  weakPoints: readonly WeakPointDef[];
  /** Writes the figure for one instant. Pure: reads nothing but its arguments. */
  animate(p: PoseBuffer, at: PoseMoment): void;
}

/** What an animation may depend on. */
export interface PoseMoment {
  t: number;
  state: string;
  stage: string;
  /** World units travelled, for gaits. */
  distance: number;
}

/** The entity fields that only matter to the town's walkers and carts. */
type Inherited = 'category' | 'family' | 'gait' | 'stages';
export function defineBoss(def: Omit<BossDef, Inherited> & { speed?: number; stages?: readonly string[] }): BossDef {
  const { speed = 2, stages = [], ...rest } = def;
  return { ...rest, stages, category: 'beast', family: 'quadruped', gait: { leg: 0, thigh: 1, swing: 0, speed } };
}

export const defaultState = (def: BossDef): string => Object.keys(def.states)[0];
