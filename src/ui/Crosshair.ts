/**
 * Centre crosshair: dot + four ticks that spread with speed.
 *  - cyan + corner brackets when a grapple surface is in range
 *  - gold + diamond + hammer glyph when damaged voxels are in hammer reach (takes priority)
 *  - white/red X hit marker while game.crosshair.hitMarker > 0 (decayed here)
 */
import type { GameState } from '../types';
import type { PlayerState } from '../player/PlayerState';
import { el, finite } from './dom';
import { ICON_HAMMER } from './icons';

export class Crosshair {
  private readonly root: HTMLElement;
  private lastGap = -1;
  private lastState = 0; // 0 default, 1 grapple, 2 hammer
  private lastHit = false;

  constructor(parent: HTMLElement) {
    const root = (this.root = el('div', 'dv-xh', parent));
    for (const side of ['t', 'r', 'b', 'l']) el('i', `dv-xh-t ${side}`, root);
    for (const corner of ['tl', 'tr', 'bl', 'br']) el('i', `dv-xh-br ${corner}`, root);
    el('i', 'dv-xh-dia', root);
    el('span', 'dv-xh-ham', root).innerHTML = ICON_HAMMER;
    for (const d of ['a', 'b', 'c', 'd']) el('i', `dv-xh-hit ${d}`, root);
    el('i', 'dv-xh-dot', root);
  }

  update(dt: number, game: GameState, state: PlayerState): void {
    const xh = game.crosshair;

    // The HUD owns the hit-marker decay.
    const hit = finite(xh.hitMarker) > 0;
    if (hit) xh.hitMarker = Math.max(0, xh.hitMarker - dt);
    else if (xh.hitMarker !== 0) xh.hitMarker = 0;
    if (hit !== this.lastHit) {
      this.lastHit = hit;
      this.root.classList.toggle('is-hit', hit);
    }

    const s = xh.hammerInRange ? 2 : xh.grappleInRange ? 1 : 0;
    if (s !== this.lastState) {
      this.lastState = s;
      this.root.classList.toggle('is-grapple', s === 1);
      this.root.classList.toggle('is-hammer', s === 2);
    }

    // Tick spread: 5px at rest, opening up with horizontal speed (quantised to half pixels so
    // the CSS variable is only rewritten when it visibly changes).
    const speed = finite(state.horizontalSpeed());
    let gap = 5 + Math.min(8, speed * 0.24) + (state.onGround ? 0 : 1.5);
    if (s === 2) gap = Math.max(gap, 14); // clear the hammer diamond
    gap = Math.round(gap * 2) / 2;
    if (gap !== this.lastGap) {
      this.lastGap = gap;
      this.root.style.setProperty('--g', `${gap}px`);
    }
  }
}
