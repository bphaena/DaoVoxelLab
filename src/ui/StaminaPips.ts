/**
 * Deadlock-style stamina pips just under the crosshair, plus the tiny movement-mode tag below them.
 * Full pips are solid, the regenerating pip fills left-to-right, spent pips are dim outlines.
 */
import type { GameContext } from '../types';
import type { PlayerState } from '../player/PlayerState';
import { animate, clamp01, el, finite } from './dom';

const MODE_LABEL: Record<string, string> = {
  air: 'AIR',
  dash: 'DASH',
  wallrun: 'WALL-RUN',
  grapple: 'GRAPPLE',
  flying: 'FLYING',
};
const MODE_COLOR: Record<string, string> = {
  air: 'rgba(245,240,228,.8)',
  dash: '#ffffff',
  wallrun: '#ffd36b',
  grapple: '#6ff2e0',
  flying: '#6ff2e0',
};

interface Pip {
  root: HTMLElement;
  fill: HTMLElement;
  frac: number; // last written fill fraction (quantised)
  cls: number; // 0 empty, 1 partial, 2 full
}

export class StaminaPips {
  private readonly wrap: HTMLElement;
  private readonly row: HTMLElement;
  private pips: Pip[] = [];
  private prevStamina = -1;
  private idleTime = 0;
  private idle = false;

  private readonly mode: HTMLElement;
  private readonly modeTag: HTMLElement;
  private readonly modeBarFill: HTMLElement;
  private lastMode = '';
  private lastBoost = false;
  private lastBar = -1;

  constructor(parent: HTMLElement, private readonly ctx: GameContext) {
    this.wrap = el('div', 'dv-pips', parent);
    this.row = el('div', 'dv-pips-row', this.wrap);

    this.mode = el('div', 'dv-mode', parent);
    this.modeTag = el('div', 'dv-mode-tag', this.mode);
    this.modeBarFill = el('i', '', el('div', 'dv-mode-bar', this.mode));

    // Some player implementations may announce a failed dash explicitly.
    ctx.events.on('move', (e) => {
      if (e && (e.kind === 'dashFail' || e.kind === 'noStamina')) this.shake();
    });
  }

  /** Row shake: "you tried to dash with less than one pip". */
  shake(): void {
    animate(
      this.row,
      [
        { transform: 'translateX(0)' },
        { transform: 'translateX(-5px)' },
        { transform: 'translateX(5px)' },
        { transform: 'translateX(-3px)' },
        { transform: 'translateX(2px)' },
        { transform: 'translateX(0)' },
      ],
      260,
      'linear',
    );
    for (const p of this.pips) {
      if (p.cls !== 2) {
        animate(p.root, [{ borderColor: '#ff6a4d', backgroundColor: 'rgba(216,67,46,.55)' }, {}], 320, 'ease-out');
      }
    }
  }

  private rebuild(count: number): void {
    this.row.textContent = '';
    this.pips = [];
    for (let i = 0; i < count; i++) {
      const root = el('div', 'dv-pip is-empty', this.row);
      this.pips.push({ root, fill: el('i', '', root), frac: 0, cls: 0 });
    }
    this.prevStamina = -1;
  }

  update(dt: number, state: PlayerState): void {
    const tuning = this.ctx.tuning;
    const count = Math.max(1, Math.min(8, Math.round(finite(tuning.staminaPips, 3))));
    if (count !== this.pips.length) this.rebuild(count);

    const stamina = Math.max(0, Math.min(count, finite(state.stamina)));
    const prev = this.prevStamina;

    for (let i = 0; i < count; i++) {
      const pip = this.pips[i];
      const raw = clamp01(stamina - i);
      const cls = raw >= 0.999 ? 2 : raw > 0.02 ? 1 : 0;
      const frac = cls === 2 ? 1 : cls === 0 ? 0 : Math.round(raw * 50) / 50;
      if (frac !== pip.frac) {
        pip.frac = frac;
        pip.fill.style.transform = `scaleX(${frac})`;
      }
      if (cls !== pip.cls) {
        pip.cls = cls;
        pip.root.classList.toggle('is-full', cls === 2);
        pip.root.classList.toggle('is-empty', cls === 0);
      }
      if (prev >= 0) {
        const wasFull = prev >= i + 0.999;
        if (wasFull && cls !== 2) {
          // consumed: white flash collapsing into the outline
          animate(
            pip.root,
            [
              { backgroundColor: 'rgba(255,255,255,.95)', borderColor: '#fff', transform: 'skewX(-22deg) scale(1.3,1.7)' },
              { backgroundColor: 'rgba(216,67,46,.5)', offset: 0.45 },
              { transform: 'skewX(-22deg) scale(1)' },
            ],
            300,
          );
        } else if (!wasFull && cls === 2) {
          // refilled: pop
          animate(
            pip.root,
            [
              { transform: 'skewX(-22deg) scale(1.38,1.9)', boxShadow: '0 0 10px 2px rgba(111,242,224,.95)' },
              { transform: 'skewX(-22deg) scale(1)', boxShadow: '0 0 0 1px rgba(0,0,0,.5)' },
            ],
            280,
          );
        }
      }
    }
    this.prevStamina = stamina;

    // Dash attempted with less than one pip -> shake. (hud.update runs before input.endFrame.)
    const input = this.ctx.input;
    if (stamina < 1 && state.mode !== 'flying' && (input.pressed('ShiftLeft') || input.pressed('ShiftRight'))) {
      this.shake();
    }

    // Fade the row back a little once stamina has been full for a moment.
    if (stamina >= count - 0.001) this.idleTime += dt;
    else this.idleTime = 0;
    const idle = this.idleTime > 1.6;
    if (idle !== this.idle) {
      this.idle = idle;
      this.wrap.classList.toggle('is-idle', idle);
    }

    this.updateMode(state);
  }

  private updateMode(state: PlayerState): void {
    const mode = state.mode === 'ground' ? '' : String(state.mode);
    const boost = mode === 'flying' && !!state.flyBoosting;
    if (mode !== this.lastMode || boost !== this.lastBoost) {
      this.lastMode = mode;
      this.lastBoost = boost;
      this.mode.classList.toggle('is-on', mode !== '');
      this.mode.classList.toggle('has-bar', mode === 'wallrun');
      if (mode) {
        this.modeTag.textContent = boost ? 'QI BOOST' : (MODE_LABEL[mode] ?? mode.toUpperCase());
        this.mode.style.setProperty('--mc', boost ? '#ffd36b' : (MODE_COLOR[mode] ?? '#f5f0e4'));
      }
    }
    if (mode === 'wallrun') {
      // Remaining wall-run time as a shrinking bar — handy when tuning the duration.
      const dur = Math.max(0.05, finite(this.ctx.tuning.wallRunDuration, 1));
      const f = Math.round(clamp01(finite(state.wallRunTimer) / dur) * 40) / 40;
      if (f !== this.lastBar) {
        this.lastBar = f;
        this.modeBarFill.style.transform = `scaleX(${f})`;
      }
    }
  }
}
