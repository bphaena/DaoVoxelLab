/**
 * Module 4 — minimal HUD + live "A-to-Z" Feel Tuner.
 * Plain DOM + CSS under ctx.uiRoot; see Hud.ts for the layer layout.
 */
import type { GameContext, IHud } from '../types';
import { Hud } from './Hud';

export function createHud(ctx: GameContext): IHud {
  return new Hud(ctx);
}

export { Hud } from './Hud';
