/**
 * Bottom-left HP + Qi bars. The white "damage chip" trail is pure CSS: chip and fill get the same
 * scaleX, the chip just transitions later and slower, so no per-frame bookkeeping is needed.
 */
import type { PlayerState } from '../player/PlayerState';
import { clamp01, el, finite } from './dom';

export class Vitals {
  private readonly hpBar: HTMLElement;
  private readonly hpFill: HTMLElement;
  private readonly hpChip: HTMLElement;
  private readonly hpNum: HTMLElement;
  private readonly qiBar: HTMLElement;
  private readonly qiFill: HTMLElement;
  private readonly qiNum: HTMLElement;

  private lastHpFrac = -1;
  private lastHpText = '';
  private lastQiFrac = -1;
  private lastQiText = '';
  private lastLow = false;
  private lastShield = false;

  constructor(parent: HTMLElement) {
    const root = el('div', 'dv-vitals dv-plate', parent);
    el('label', '', root, 'HP');
    this.hpBar = el('div', 'dv-bar dv-hp', root);
    this.hpChip = el('i', 'dv-bar-chip', this.hpBar);
    this.hpFill = el('i', 'dv-bar-fill', this.hpBar);
    this.hpNum = el('div', 'dv-vital-num', root, '100');
    el('label', '', root, 'QI');
    this.qiBar = el('div', 'dv-bar dv-qi', root);
    this.qiFill = el('i', 'dv-bar-fill', this.qiBar);
    this.qiNum = el('div', 'dv-vital-num qi', root, '100');
  }

  update(state: PlayerState): void {
    const hp = Math.max(0, finite(state.hp));
    const hpFrac = Math.round(clamp01(hp / Math.max(1, finite(state.maxHp, 100))) * 500) / 500;
    if (hpFrac !== this.lastHpFrac) {
      this.lastHpFrac = hpFrac;
      const t = `scaleX(${hpFrac})`;
      this.hpFill.style.transform = t;
      this.hpChip.style.transform = t;
    }
    const hpText = String(Math.ceil(hp));
    if (hpText !== this.lastHpText) {
      this.lastHpText = hpText;
      this.hpNum.textContent = hpText;
    }
    const low = hpFrac > 0 && hpFrac < 0.3;
    if (low !== this.lastLow) {
      this.lastLow = low;
      this.hpBar.classList.toggle('is-low', low);
    }

    const qi = Math.max(0, finite(state.qi));
    const qiFrac = Math.round(clamp01(qi / Math.max(1, finite(state.maxQi, 100))) * 250) / 250;
    if (qiFrac !== this.lastQiFrac) {
      this.lastQiFrac = qiFrac;
      this.qiFill.style.transform = `scaleX(${qiFrac})`;
    }
    const qiText = String(Math.round(qi));
    if (qiText !== this.lastQiText) {
      this.lastQiText = qiText;
      this.qiNum.textContent = qiText;
    }
    const shield = !!state.shieldActive;
    if (shield !== this.lastShield) {
      this.lastShield = shield;
      this.qiBar.classList.toggle('is-shield', shield);
    }
  }

  /** True while HP is under 30% (drives the persistent low-health vignette). */
  get isLow(): boolean {
    return this.lastLow;
  }
}
