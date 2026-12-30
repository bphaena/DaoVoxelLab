/**
 * Live "A-to-Z" Feel Tuner — a right-hand HTML drawer (Tab) with one slider row per entry in
 * TUNING_SLIDERS. Every `input` event writes straight into ctx.tuning, which all systems read each
 * frame, so the game visibly changes while it keeps running behind the drawer.
 */
import type { GameContext } from '../types';
import { DEFAULT_TUNING, TUNING_SLIDERS, type Tuning, type TuningSliderMeta } from '../tuning';
import { el, finite } from './dom';
import { ICON_CLOSE, ICON_RESET } from './icons';

interface Row {
  meta: TuningSliderMeta;
  root: HTMLElement;
  sliderWrap: HTMLElement;
  range: HTMLInputElement;
  num: HTMLInputElement;
  decimals: number;
  /** Last value mirrored into the DOM (to pick up external changes to ctx.tuning). */
  shown: number;
  changed: boolean;
  /** On / off pill for `meta.toggle` rows. */
  toggle?: HTMLButtonElement;
}

function decimalsOf(step: number): number {
  const s = String(step);
  const i = s.indexOf('.');
  return i < 0 ? 0 : s.length - i - 1;
}

export class Tuner {
  private readonly root: HTMLElement;
  private readonly rows: Row[] = [];
  private readonly json: HTMLTextAreaElement;
  private readonly copyBtn: HTMLButtonElement;
  private readonly changedLabel: HTMLElement;
  private readonly fps: HTMLElement;
  private copyTimer = 0;
  private jsonDirty = true;
  private lastFps = -1;
  private fpsTimer = 0;
  private lastChangedCount = -1;
  private isOpen = false;

  constructor(
    parent: HTMLElement,
    private readonly ctx: GameContext,
    private readonly onOpenChange: (open: boolean) => void,
  ) {
    const root = (this.root = el('div', 'dv-tuner', parent));
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', 'Feel Tuner');

    // ---- header
    const head = el('div', 'dv-tn-head', root);
    const titles = el('div', 'dv-tn-titles', head);
    el('div', 'dv-tn-title', titles).innerHTML = 'Feel Tuner<small>live</small>';
    const sub = el('div', 'dv-tn-sub', titles);
    this.changedLabel = el('b', '', sub);
    sub.appendChild(document.createTextNode('Game keeps running · '));
    el('span', 'dv-key', sub, '[Tab]');
    sub.appendChild(document.createTextNode(' to resume'));
    this.fps = el('div', 'dv-tn-fps', head, '60 FPS');
    const close = el('button', 'dv-tn-x', head);
    close.type = 'button';
    close.title = 'Close (Tab)';
    close.innerHTML = ICON_CLOSE;
    close.addEventListener('click', () => this.setOpen(false));

    // ---- slider rows, grouped
    const body = el('div', 'dv-tn-body', root);
    let group = '';
    for (const meta of TUNING_SLIDERS) {
      if (meta.group !== group) {
        group = meta.group;
        el('div', 'dv-tn-group', body, group);
      }
      this.rows.push(this.buildRow(body, meta));
      if (meta.key === 'unlockAllSkills') {
        // Sandbox test button: do not wait two sim-days to see the guards defend the granary.
        const raid = el('button', 'dv-tn-btn dv-tn-raid', body, 'Summon Raid Now');
        raid.type = 'button';
        raid.title = 'Send a goblin and slime pack from the cave at the village food stores';
        raid.addEventListener('click', () => {
          ctx.audio.play('ui');
          ctx.events.emit('summonRaid', {});
        });
      }
    }

    // ---- sticky footer
    const foot = el('div', 'dv-tn-foot', root);
    const btns = el('div', 'dv-tn-btns', foot);
    this.copyBtn = el('button', 'dv-tn-btn dv-tn-copy', btns, 'Copy Tuned Numbers');
    this.copyBtn.type = 'button';
    this.copyBtn.addEventListener('click', () => this.copy());
    const resetAll = el('button', 'dv-tn-btn dv-tn-resetall', btns, 'Reset All');
    resetAll.type = 'button';
    resetAll.addEventListener('click', () => {
      ctx.audio.play('ui');
      Object.assign(ctx.tuning, DEFAULT_TUNING);
      this.syncAll(true);
    });
    this.json = el('textarea', 'dv-tn-json', foot);
    this.json.readOnly = true;
    this.json.spellcheck = false;
    this.json.setAttribute('aria-label', 'Tuned numbers as JSON');
    this.json.addEventListener('focus', () => this.json.select());

    // ---- keyboard: Tab toggles, Escape closes
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Tab') {
        e.preventDefault();
        if (!e.repeat) this.setOpen(!this.isOpen);
      } else if (e.code === 'Escape' && this.isOpen) {
        e.preventDefault();
        this.setOpen(false);
      }
    });

    this.syncAll(true);
  }

  get open(): boolean {
    return this.isOpen;
  }

  setOpen(open: boolean): void {
    open = !!open;
    const ctx = this.ctx;
    if (open === this.isOpen) {
      ctx.game.tunerOpen = open; // keep the shared flag honest even on redundant calls
      return;
    }
    this.isOpen = open;
    ctx.game.tunerOpen = open;
    this.root.classList.toggle('is-open', open);
    ctx.audio.play('ui');
    if (open) {
      this.syncAll(true);
      ctx.input.exitLock();
    } else {
      // A focused <input> would keep swallowing gameplay keys — drop focus before resuming.
      const active = document.activeElement as HTMLElement | null;
      if (active && this.root.contains(active)) active.blur();
      ctx.input.requestLock(); // Tab / click is a user gesture, so this is allowed
    }
    this.onOpenChange(open);
  }

  /** Called every frame; cheap no-op while closed. */
  update(dt: number): void {
    if (!this.isOpen) return;
    // Mirror external writes to ctx.tuning (other systems, console pokes) into the controls.
    const tuning = this.ctx.tuning;
    for (const row of this.rows) {
      if (tuning[row.meta.key] !== row.shown) this.refreshRow(row, document.activeElement !== row.num);
    }
    if (this.jsonDirty) this.refreshJson();

    if (this.ctx.game.screenshotMode && this.fps.style.display !== 'none') this.fps.style.display = 'none';
    this.fpsTimer -= dt;
    if (this.fpsTimer <= 0) {
      this.fpsTimer = 0.4;
      const fps = Math.round(finite(this.ctx.game.fps));
      if (fps !== this.lastFps) {
        this.lastFps = fps;
        this.fps.textContent = `${fps} FPS`;
      }
    }
    if (this.copyTimer > 0) {
      this.copyTimer -= dt;
      if (this.copyTimer <= 0) this.setCopyLabel(false);
    }
  }

  // ------------------------------------------------------------------ rows

  private buildRow(parent: HTMLElement, meta: TuningSliderMeta): Row {
    const root = el('div', 'dv-tr', parent);
    const head = el('div', 'dv-tr-head', root);
    const id = `dv-tune-${meta.key}`;
    const label = el('label', 'dv-tr-label', head, meta.label);
    label.htmlFor = id;

    const reset = el('button', 'dv-tr-reset', head);
    reset.type = 'button';
    reset.title = `Reset to default (${DEFAULT_TUNING[meta.key]})`;
    reset.innerHTML = ICON_RESET;

    const num = el('input', 'dv-tr-num', head);
    num.type = 'number';
    num.min = String(meta.min);
    num.max = String(meta.max);
    num.step = 'any';
    num.setAttribute('aria-label', meta.label);

    const sliderWrap = el('div', 'dv-tr-slider', root);
    const range = el('input', 'dv-tr-range', sliderWrap);
    range.type = 'range';
    range.id = id;
    range.min = String(meta.min);
    range.max = String(meta.max);
    range.step = String(meta.step);
    el('i', 'dv-tr-def', sliderWrap);
    const span = meta.max - meta.min || 1;
    sliderWrap.style.setProperty('--d', String((DEFAULT_TUNING[meta.key] - meta.min) / span));

    const row: Row = { meta, root, sliderWrap, range, num, decimals: decimalsOf(meta.step), shown: NaN, changed: false };
    if (meta.toggle) {
      // An on / off switch: the number field and track are replaced by one checkbox-style pill.
      root.classList.add('is-toggle');
      const sw = el('button', 'dv-tr-switch', head);
      sw.type = 'button';
      sw.setAttribute('role', 'switch');
      sw.setAttribute('aria-label', meta.label);
      head.insertBefore(sw, reset);
      sw.addEventListener('click', () => {
        this.ctx.audio.play('ui');
        this.apply(row, this.ctx.tuning[meta.key] >= 0.5 ? 0 : 1, true, true);
      });
      row.toggle = sw;
    }

    // Real-time: every drag tick writes straight into ctx.tuning.
    range.addEventListener('input', () => this.apply(row, parseFloat(range.value), true, true));
    // Typing: apply live while the text is a valid in-range number, normalise on commit.
    // Typed values are clamped to the slider range but NOT snapped to its step (exact numbers allowed).
    num.addEventListener('input', () => {
      const v = parseFloat(num.value);
      if (Number.isFinite(v) && v >= meta.min && v <= meta.max) this.apply(row, v, false, false);
    });
    num.addEventListener('change', () => {
      const v = parseFloat(num.value);
      this.apply(row, Number.isFinite(v) ? v : this.ctx.tuning[meta.key], true, false);
    });
    num.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') num.blur();
    });
    reset.addEventListener('click', () => {
      this.ctx.audio.play('ui');
      this.apply(row, DEFAULT_TUNING[meta.key], true, false);
    });
    return row;
  }

  /** Clamp (and optionally snap to the slider step), write to ctx.tuning, refresh the row. */
  private apply(row: Row, value: number, rewriteNumberField: boolean, snap: boolean): void {
    const { min, max, step } = row.meta;
    let v = finite(value, DEFAULT_TUNING[row.meta.key]);
    v = Math.min(max, Math.max(min, v));
    // Integer-stepped entries (e.g. stamina pip count) always snap.
    if (snap || row.decimals === 0) v = min + Math.round((v - min) / step) * step;
    v = Math.min(max, Math.max(min, parseFloat(v.toFixed(4))));
    (this.ctx.tuning as Tuning)[row.meta.key] = v;
    this.refreshRow(row, rewriteNumberField);
  }

  private refreshRow(row: Row, rewriteNumberField: boolean): void {
    const { key, min, max, step } = row.meta;
    const v = finite(this.ctx.tuning[key], DEFAULT_TUNING[key]);
    row.shown = this.ctx.tuning[key];
    // On-step values print with the step's precision; exact typed values keep up to 4 decimals.
    const stepText = v.toFixed(row.decimals);
    const text = Math.abs(parseFloat(stepText) - v) < 1e-9 ? stepText : String(parseFloat(v.toFixed(4)));
    row.range.value = stepText;
    if (rewriteNumberField && row.num.value !== text) row.num.value = text;
    const p = Math.min(1, Math.max(0, (v - min) / (max - min || 1)));
    row.sliderWrap.style.setProperty('--p', p.toFixed(4));
    if (row.toggle) {
      const on = v >= 0.5;
      row.toggle.textContent = on ? 'ON' : 'OFF';
      row.toggle.classList.toggle('is-on', on);
      row.toggle.setAttribute('aria-checked', String(on));
    }
    const changed = Math.abs(v - DEFAULT_TUNING[key]) > step * 1e-3;
    if (changed !== row.changed) {
      row.changed = changed;
      row.root.classList.toggle('is-changed', changed);
    }
    this.jsonDirty = true;
    if (!this.isOpen) return;
    this.refreshJson();
  }

  private syncAll(force: boolean): void {
    for (const row of this.rows) this.refreshRow(row, force);
    this.refreshJson();
  }

  private refreshJson(): void {
    this.jsonDirty = false;
    const text = this.tuningJson();
    if (this.json.value !== text) this.json.value = text;
    let n = 0;
    for (const row of this.rows) if (row.changed) n++;
    if (n !== this.lastChangedCount) {
      this.lastChangedCount = n;
      this.changedLabel.textContent = n > 0 ? `${n} changed · ` : '';
    }
  }

  private tuningJson(): string {
    return JSON.stringify(this.ctx.tuning, null, 2);
  }

  // ------------------------------------------------------------------ copy

  private copy(): void {
    this.ctx.audio.play('ui');
    const text = this.tuningJson();
    this.json.value = text;
    const done = () => this.setCopyLabel(true);
    const fallback = () => {
      // Hidden-textarea fallback for insecure contexts / denied clipboard permission.
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;pointer-events:none';
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }
      ta.remove();
      if (ok) done();
      else {
        // Last resort: select the visible JSON so Ctrl+C works.
        this.json.focus();
        this.json.select();
        this.setCopyLabel(true, 'Press Ctrl+C');
      }
    };
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(text).then(done, fallback);
      } else {
        fallback();
      }
    } catch {
      fallback();
    }
  }

  private setCopyLabel(done: boolean, text = 'Copied ✓'): void {
    this.copyBtn.textContent = done ? text : 'Copy Tuned Numbers';
    this.copyBtn.classList.toggle('is-done', done);
    this.copyTimer = done ? 1.4 : 0;
  }
}
