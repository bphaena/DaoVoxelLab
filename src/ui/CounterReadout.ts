/**
 * The Counter Clash readout by the reticle: "COUNTER ×1.75" for a moment after a technique
 * answers an enemy art (the number is the counter chain), and "READ" when a fighter who had read
 * the technique clashes the player instead. It listens for `counterClash` and draws nothing
 * otherwise.
 */
import { counterLabel } from '../combat/counterMath';
import type { GameContext } from '../types';
import { el } from './dom';

const SHOWN = 1.4;

export class CounterReadout {
  private readonly root: HTMLElement;
  private left = 0;
  private serial = 0;

  constructor(parent: HTMLElement, ctx: GameContext) {
    this.root = el('div', 'dv-counter', parent);
    ctx.events.on('counterClash', (e) => {
      this.root.textContent = e.punished ? 'READ' : counterLabel(e.multiplier);
      this.root.classList.toggle('is-read', e.punished);
      // Restart the pop.
      this.root.classList.remove('is-on');
      void this.root.offsetWidth;
      this.root.classList.add('is-on');
      this.left = SHOWN;
      this.serial++;
    });
  }

  /** The text on screen right now ('' when nothing is shown). */
  get text(): string {
    return this.left > 0 ? this.root.textContent ?? '' : '';
  }

  update(dt: number): void {
    if (this.left <= 0) return;
    this.left -= dt;
    if (this.left <= 0) this.root.classList.remove('is-on');
  }
}
