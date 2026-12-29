// STUB — replaced by Module 4 (ui). Keeps the project compiling while modules are built in parallel.
import type { GameContext, IHud } from '../types';

export function createHud(ctx: GameContext): IHud {
  return {
    update() {},
    setTunerOpen(open) { ctx.game.tunerOpen = open; },
    spawnDamageNumber() {},
    toast() {},
  };
}
