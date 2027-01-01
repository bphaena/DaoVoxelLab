/**
 * Click-to-play overlay, shown whenever the pointer is not locked (and the tuner is closed).
 * Never shown in screenshot mode (?shot=1).
 */
import { HOTBAR_SLOTS, type GameContext } from '../types';
import { overlayRows } from './controls';
import { el } from './dom';

export class Overlay {
  private readonly root: HTMLElement;
  private shown = false;

  constructor(parent: HTMLElement, private readonly ctx: GameContext) {
    const root = (this.root = el('div', 'dv-overlay', parent));
    const card = el('div', 'dv-ov-card', root);
    el('div', 'dv-ov-kicker', card, 'Xianxia Sandbox');
    el('div', 'dv-ov-title', card).innerHTML = 'Dao<span>Voxel</span>Lab';
    el('div', 'dv-ov-sub', card, 'Voxel Kinetic Playground');
    el('div', 'dv-ov-rule', card);

    const cols = el('div', 'dv-ov-cols', card);
    const left = el('div', '', cols);
    el('h3', '', left, 'Movement');
    this.list(left, overlayRows('move'));
    el('h3', '', left, 'Fighting');
    this.list(left, overlayRows('fight'));

    const right = el('div', '', cols);
    el('h3', '', right, 'Hotbar & Tools');
    this.list(right, [
      ...HOTBAR_SLOTS.map((s): [string, string] => [s.key, `${s.name} <em>— ${s.hint}</em>`]),
      ...overlayRows('system'),
    ]);

    el('div', 'dv-ov-go', card, 'Click to enter');
    el('div', 'dv-ov-foot', card, 'Esc releases the mouse · everything in town is destructible — and repairable');

    root.addEventListener('click', () => {
      ctx.audio.play('ui');
      ctx.input.requestLock();
    });
    // The page title in the tab already reads "DaoVoxelLab — Voxel Kinetic Playground".
    root.setAttribute('aria-label', 'DaoVoxelLab — Voxel Kinetic Playground. Click to enter.');
  }

  private list(parent: HTMLElement, rows: [string, string][]): void {
    const dl = el('dl', '', parent);
    for (const [key, text] of rows) {
      el('dt', '', dl, key);
      el('dd', '', dl).innerHTML = text; // static, trusted strings only
    }
  }

  update(): void {
    const g = this.ctx.game;
    const show = !this.ctx.input.pointerLocked && !g.tunerOpen && !g.screenshotMode && !g.mousePanel;
    if (show !== this.shown) {
      this.shown = show;
      this.root.classList.toggle('is-on', show);
    }
  }
}
