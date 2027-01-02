/**
 * Fast, floating and armoured bosses: the data model, an extension of the entity pack's.
 *
 * Pure data and logic, no three.js / DOM imports. Same space and lattice as `../entities/schema`:
 * world units, ground at y = 0, everything FACES -Z (+x is the creature's right), CELL = 1/16.
 */
import type { BoneDef, EntityDef, Vec3 } from '../entities/schema';
import type { PoseBuffer } from './pose';

export interface BossBone extends BoneDef {
  /** Its glowing cells brighten and dim with the pose's `glow`. */
  pulse?: boolean;
  /** Draw it as a see-through panel of this opacity. */
  veil?: number;
  /** An effect (beam, orb, rune), not part of the body: no shadow, ignored when measuring the boss. */
  effect?: boolean;
  /** Drawn only with these of `BossDef.looks`. Absent = always. */
  looks?: readonly string[];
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
  /** Open only in these states. Absent = always. */
  states?: readonly string[];
}

export interface StateDef {
  /** One loop, seconds: `t` = 0 is its start. 0 = an endless idle, guard or gait. */
  period: number;
  /** Seconds into the loop when blows land, a spell leaves or a blink jumps. */
  strikes?: readonly number[];
  /** True when the whole body leaves the floor at some point. */
  airborne?: boolean;
}

/** What an animation may depend on. */
export interface PoseMoment {
  t: number;
  state: string;
  look: string;
  /** World units travelled, for gaits. */
  distance: number;
}

export interface BossDef extends EntityDef {
  bones: readonly BossBone[];
  /** The first one is the default. */
  states: Readonly<Record<string, StateDef>>;
  /** What it carries, first one the default. Empty for bosses with a single look. */
  looks: readonly string[];
  hitBoxes: readonly HitBoxDef[];
  weakPoints: readonly WeakPointDef[];
  /** Writes the figure for one instant. Pure: reads nothing but its arguments. */
  animate(p: PoseBuffer, at: PoseMoment): void;
}

/** The entity fields that only matter to the town's walkers and carts. */
type Inherited = 'category' | 'family' | 'gait' | 'looks';
export function defineBoss(def: Omit<BossDef, Inherited> & { speed?: number; looks?: readonly string[] }): BossDef {
  const { speed = 2, looks = [], ...rest } = def;
  // Hair-thin differences in size, so plates over cloth over bodies never share a plane and flicker.
  const bones = def.bones.map((b, i): BossBone => { const k = 1 + (((i * 3) % 11) - 5) * 0.002, [x, y, z] = b.scale ?? [1, 1, 1]; return b.sculpt ? { ...b, scale: [x * k, y * k, z * k] } : b; });
  return { ...rest, bones, looks, category: 'beast', family: 'humanoid', gait: { leg: 0, thigh: 1, swing: 0, speed } };
}

export const defaultState = (def: BossDef): string => Object.keys(def.states)[0];
