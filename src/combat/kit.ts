/** Shared handles every weapon / toy in the combat module receives. */
import type { GameContext } from '../types';
import type { ProjectileSystem } from './Projectiles';
import type { MasterManager } from './Masters';
import type { ArcFx } from './ArcFx';
import type { HeldItems } from './HeldItems';

export interface CombatKit {
  readonly ctx: GameContext;
  readonly projectiles: ProjectileSystem;
  readonly masters: MasterManager;
  readonly arcs: ArcFx;
  readonly held: HeldItems;
  /** Sword tempering multiplier (1 / 1.25 / 1.5 / 1.8). */
  swordMult: number;
}
