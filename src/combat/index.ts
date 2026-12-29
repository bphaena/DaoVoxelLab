// STUB — replaced by Module 3 (combat). Keeps the project compiling while modules are built in parallel.
import type { GameContext, ICombat } from '../types';

export function createCombat(ctx: GameContext): ICombat {
  return {
    masters: [],
    update() {},
    selectSlot(slot) { ctx.game.activeSlot = slot; },
    primaryFire() {},
    setShield(on) { ctx.player.state.shieldActive = on; },
    resetTown() { ctx.voxel.resetTown(); },
  };
}
