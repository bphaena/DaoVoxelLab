/**
 * The player's technique slots, from the realm sim to combat.
 *
 * `WorldState.player.techniques` is the single source of truth. Whenever a slot changes it is
 * compiled and pushed to `ctx.combat.setTechniques`; `GameState.skills.unlocked[i]` says whether
 * slot `i` holds something. A slot nothing has been set in shows the dojo skill that will be
 * taught there, locked, as it always has.
 */
import { DOJO_FORMS } from '../../combat/Skills';
import type { TechniqueSpec } from '../../sim/techniques';
import { slotSpec, slotsKey } from '../../sim/world';
import type { TechniquesState, WorldSim } from '../../sim/world';
import type { GameContext } from '../../types';

/** What each slot casts: its own technique, or the dojo skill waiting to be taught there. */
export function slotSpecs(t: TechniquesState, waiting: readonly (TechniqueSpec | null)[] = DOJO_FORMS): (TechniqueSpec | null)[] {
  return t.slots.map((slot, i) => slotSpec(slot) ?? waiting[i] ?? null);
}

export class TechniqueHost {
  private world: WorldSim | null = null;
  private pushed = '';

  constructor(private readonly ctx: Pick<GameContext, 'combat' | 'game'>, private readonly realm: { readonly world: WorldSim }) {}

  /** Push the sim's slots to combat, if they changed. */
  sync(): void {
    const ctx = this.ctx, world = this.realm.world;
    if (world !== this.world) {
      // A new realm (a loaded game): its slots are not the ones combat has.
      this.world = world;
      this.pushed = '';
    }
    // A skill Master Shen taught this frame is a form now, not a minute from now.
    world.learnSkillForms();
    const t = world.state.player.techniques;
    const key = slotsKey(t);
    if (key !== this.pushed && ctx.combat) {
      this.pushed = key;
      ctx.combat.setTechniques(slotSpecs(t));
    }
    for (let i = 0; i < t.slots.length; i++) ctx.game.skills.unlocked[i] = !!t.slots[i];
  }
}
