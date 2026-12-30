/**
 * Click-to-play overlay, shown whenever the pointer is not locked (and the tuner is closed).
 * Never shown in screenshot mode (?shot=1).
 */
import { HOTBAR_SLOTS, type GameContext } from '../types';
import { el } from './dom';

const MOVES: [string, string][] = [
  ['WASD', 'Move'],
  ['Mouse', 'Look'],
  ['Space', 'Jump · double jump · wall-run & wall-kick'],
  ['Shift', 'Dash <em>(1 pip · jump out to dash-jump)</em>'],
  ['E', 'Talk to anyone / work when prompted · else Qi grapple <em>(Space to cancel-leap)</em>'],
  ['F', 'Flying sword <em>(Shift to Qi-boost)</em>'],
  ['RMB', 'Qi shield <em>(raise it late for a GOLD parry)</em>'],
];

const SYSTEM: [string, string][] = [
  ['R', 'Quick hammer repair'],
  ['Tab', 'Live Feel Tuner'],
  ['L', 'Ledger <em>(←/→ tabs: each town&rsquo;s books · Caravans &amp; Region · Chronicle &amp; Web)</em>'],
  ['1-4', 'Quick replies while talking <em>(or click to build a sentence)</em>'],
  ['P / K', 'When WANTED: pay the fine / surrender <em>(or blast the cell bars)</em>'],
  ['[ ]', 'Time slower / faster'],
  ['B', 'Building labels on / off'],
  ['N', 'Skip to dusk / dawn, realm-wide <em>(during a raid: settles it without you)</em>'],
  ['G', 'Restore the town you are in <em>(Shift+G: a new realm)</em>'],
];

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
    this.list(left, MOVES);

    const right = el('div', '', cols);
    el('h3', '', right, 'Hotbar & Tools');
    this.list(right, [
      ...HOTBAR_SLOTS.map((s): [string, string] => [s.key, `${s.name} <em>— ${s.hint}</em>`]),
      ...SYSTEM,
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
