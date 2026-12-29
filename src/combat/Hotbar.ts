/**
 * Hotbar — slot selection state (0..4), written to `ctx.game.activeSlot`, announced with
 * the `slotChanged` event + a tick sound.
 *
 *   0 Sword & Qi Shield · 1 Qi Grapple · 2 Flying Sword · 3 Qi Rocket · 4 Repair Hammer
 */
import type { GameContext } from '../types';
import { HOTBAR_SLOTS } from '../types';

export const SLOT_SWORD = 0;
export const SLOT_GRAPPLE = 1;
export const SLOT_FLY = 2;
export const SLOT_ROCKET = 3;
export const SLOT_HAMMER = 4;
export const SLOT_COUNT = HOTBAR_SLOTS.length;

const DIGIT_CODES = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'] as const;

export class Hotbar {
  constructor(private readonly ctx: GameContext) {}

  get slot(): number {
    return this.ctx.game.activeSlot;
  }

  /** Select a slot (wraps). Returns true if the active slot changed. */
  select(slot: number): boolean {
    if (!Number.isFinite(slot)) return false;
    const s = ((Math.round(slot) % SLOT_COUNT) + SLOT_COUNT) % SLOT_COUNT;
    const game = this.ctx.game;
    if (s === game.activeSlot) return false;
    game.activeSlot = s;
    this.ctx.events.emit('slotChanged', { slot: s });
    this.ctx.audio.play('slot', 1, 0.9 + s * 0.06);
    return true;
  }

  /** Digit key pressed this frame (0..4), or -1. */
  digitPressed(): number {
    const input = this.ctx.input;
    for (let i = 0; i < DIGIT_CODES.length; i++) if (input.pressed(DIGIT_CODES[i])) return i;
    return -1;
  }

  /** Apply scroll-wheel notches (+1 = next slot). */
  applyWheel(): void {
    const steps = this.ctx.input.wheelSteps;
    if (steps !== 0) this.select(this.slot + Math.sign(steps));
  }
}
