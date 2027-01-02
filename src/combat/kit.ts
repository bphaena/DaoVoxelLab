/** Shared handles every weapon / toy in the combat module receives. */
import type { GameContext } from '../types';
import type { ProjectileSystem } from './Projectiles';
import type { MasterManager } from './Masters';
import type { ArcFx } from './ArcFx';
import type { HeldItems } from './HeldItems';
import type { Counters } from './Counters';

export interface CombatKit {
  readonly ctx: GameContext;
  readonly projectiles: ProjectileSystem;
  readonly masters: MasterManager;
  readonly arcs: ArcFx;
  readonly held: HeldItems;
  /** Counter Clash: the chain, and the answers standing right now. */
  readonly counters: Counters;
  /** The material multiplier of the weapon in hand (1 / 1.25 / 1.5 / 1.8; fists 1): the dojo skills scale by it too. */
  swordMult: number;
  /** Item key of the weapon in hand ('dao:iron'), or null for fists. */
  hand: string | null;
  /** Item key of the equipped launcher, or null with none. */
  launcher: string | null;
}
