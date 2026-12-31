/**
 * Small text readouts: speedometer (bottom-right), prefab repair plate (top-centre),
 * controls hint + day/night icon + FPS (top-right).
 */
import type { GameState } from '../types';
import type { PlayerState } from '../player/PlayerState';
import { clamp01, el, finite } from './dom';
import { ICON_HAMMER, ICON_MOON, ICON_SUN } from './icons';

/** Speed in u/s — throttled so the digits stay readable. */
export class Speedometer {
  private readonly num: Text;
  private readonly bar: HTMLElement;
  private timer = 0;
  private lastText = '';
  private lastBar = -1;

  constructor(parent: HTMLElement) {
    const root = el('div', 'dv-speed dv-plate', parent);
    const line = el('div', '', root);
    const num = el('span', 'dv-speed-num', line);
    this.num = document.createTextNode('0.0');
    num.appendChild(this.num);
    el('span', 'dv-speed-unit', line, 'U/S');
    this.bar = el('i', '', el('div', 'dv-speed-bar', root));
  }

  update(dt: number, state: PlayerState): void {
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = 0.07;
    const v = state.velocity;
    const speed = finite(Math.hypot(v.x, v.y, v.z));
    const text = speed.toFixed(1);
    if (text !== this.lastText) {
      this.lastText = text;
      this.num.data = text;
    }
    const f = Math.round(clamp01(speed / 45) * 100) / 100;
    if (f !== this.lastBar) {
      this.lastBar = f;
      this.bar.style.transform = `scaleX(${f})`;
    }
  }
}

/** "⚒ Jade Cloud Pavilion — 73%" + integrity bar; fades out when nothing nearby is damaged. */
export class RepairPlate {
  private readonly root: HTMLElement;
  private readonly name: HTMLElement;
  private readonly pct: HTMLElement;
  private readonly bar: HTMLElement;
  private lastOn = false;
  private lastName = '';
  private lastPct = -1;

  constructor(parent: HTMLElement) {
    const root = (this.root = el('div', 'dv-repair dv-plate', parent));
    const head = el('div', 'dv-repair-head', root);
    el('span', 'dv-repair-ico', head).innerHTML = ICON_HAMMER;
    this.name = el('span', 'dv-repair-name', head);
    this.pct = el('span', 'dv-repair-pct', head);
    this.bar = el('i', '', el('div', 'dv-repair-bar', root));
    const hint = el('div', 'dv-repair-hint', root);
    el('span', 'dv-key', hint, '[5]');
    hint.appendChild(document.createTextNode(' Hammer to repair'));
  }

  update(game: GameState): void {
    const p = game.nearestDamagedPrefab;
    const on = !!p;
    if (on !== this.lastOn) {
      this.lastOn = on;
      this.root.classList.toggle('is-on', on);
    }
    if (!p) return;
    const name = String(p.name ?? '');
    if (name !== this.lastName) {
      this.lastName = name;
      this.name.textContent = name;
    }
    const integrity = clamp01(finite(p.integrity));
    // Never claim 100% while the prefab is still reported as damaged.
    const pct = Math.min(99, Math.floor(integrity * 100));
    if (pct !== this.lastPct) {
      this.lastPct = pct;
      this.pct.textContent = `— ${pct}%`;
      this.bar.style.transform = `scaleX(${integrity.toFixed(3)})`;
    }
  }
}

/** Compact controls hint, day/night icon and FPS in the top-right corner. */
export class ControlsHint {
  private readonly dn: HTMLElement;
  private readonly fps: HTMLElement;
  private lastNight: boolean | null = null;
  private lastFps = -1;
  private timer = 0;

  constructor(parent: HTMLElement) {
    const root = el('div', 'dv-hint', parent);
    const row = el('div', 'dv-hint-row', root);
    const keys: [string, string][] = [
      // The strip is as wide as the move lines under it; "Tuner" and a 4px gap make room for Shift+G.
      ['[Tab]', 'Tuner'],
      ['[L]', 'Ledger'],
      ['[B]', 'Labels'],
      ['[N]', 'Skip to Dusk/Dawn'],
      ['[G]', 'Reset Town'],
      ['[Shift+G]', 'New Realm'],
    ];
    keys.forEach(([key, label], i) => {
      if (i > 0) el('span', 'dv-hint-sep', row, '·');
      el('span', 'dv-key', row, key);
      el('span', '', row, label);
    });
    this.dn = el('span', 'dv-hint-dn', row);
    this.fps = el('span', 'dv-hint-fps', row, '60 FPS');
    el(
      'div',
      'dv-hint-moves',
      root,
      'WASD move · Space jump/double/wall-run · Shift dash · E grapple / talk · F flying sword (Space up, Z down) · RMB shield',
    );
    el(
      'div',
      'dv-hint-moves',
      root,
      'Qi skills: C Shockwave Slam · V Crescent Wave · Q Thunder Palm (learn from Master Shen at the Dojo) · Forge: T temper, Y donate',
    );
  }

  update(dt: number, game: GameState): void {
    // Staged screenshots run on a software renderer; the frame counter there is meaningless noise.
    if (game.screenshotMode && this.fps.style.display !== 'none') this.fps.style.display = 'none';
    const night = !!game.isNight;
    if (night !== this.lastNight) {
      this.lastNight = night;
      this.dn.innerHTML = night ? ICON_MOON : ICON_SUN;
      this.dn.classList.toggle('is-night', night);
    }
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = 0.4;
    const fps = Math.round(finite(game.fps));
    if (fps !== this.lastFps) {
      if (fps < 40 !== (this.lastFps >= 0 && this.lastFps < 40)) this.fps.classList.toggle('is-bad', fps < 40);
      this.lastFps = fps;
      this.fps.textContent = `${fps} FPS`;
    }
  }
}
