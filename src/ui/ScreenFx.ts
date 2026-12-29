/**
 * Full-screen feedback layers (all pure CSS / opacity):
 * red hurt vignette, low-health pulse, gold parry edge flash, dash / Qi-boost speed streaks.
 */
import type { GameContext } from '../types';
import type { PlayerState } from '../player/PlayerState';
import { animate, el, finite } from './dom';

export class ScreenFx {
  private readonly hurt: HTMLElement;
  private readonly low: HTMLElement;
  private readonly parry: HTMLElement;
  private readonly speed: HTMLElement;
  private lastSpeed = 0; // 0 off, 1 dash, 2 boost
  private lastLow = false;

  constructor(parent: HTMLElement, ctx: GameContext) {
    this.speed = el('div', 'dv-fx dv-fx-speed', parent);
    this.low = el('div', 'dv-fx dv-fx-low', parent);
    this.hurt = el('div', 'dv-fx dv-fx-hurt', parent);
    this.parry = el('div', 'dv-fx dv-fx-parry', parent);

    ctx.events.on('playerDamaged', (e) => {
      const strength = Math.max(0.55, Math.min(1, finite(e?.amount, 10) / 25));
      animate(this.hurt, [{ opacity: strength }, { opacity: strength * 0.7, offset: 0.25 }, { opacity: 0 }], 520, 'ease-out');
    });
    ctx.events.on('parry', () => {
      animate(this.parry, [{ opacity: 1 }, { opacity: 0.55, offset: 0.3 }, { opacity: 0 }], 460, 'ease-out');
    });
    ctx.events.on('playerRespawn', () => {
      animate(this.hurt, [{ opacity: 1 }, { opacity: 0 }], 900, 'ease-out');
    });
  }

  update(state: PlayerState, lowHealth: boolean): void {
    const s = state.mode === 'dash' ? 1 : state.mode === 'flying' && state.flyBoosting ? 2 : 0;
    if (s !== this.lastSpeed) {
      this.lastSpeed = s;
      this.speed.classList.toggle('is-on', s !== 0);
      this.speed.classList.toggle('is-boost', s === 2);
    }
    if (lowHealth !== this.lastLow) {
      this.lastLow = lowHealth;
      this.low.classList.toggle('is-on', lowHealth);
    }
  }
}
