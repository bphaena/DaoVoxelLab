/** Bottom-centre hotbar 1-5 with glyphs, active highlight, hint line and cooldown sweeps. */
import { HOTBAR_SLOTS, type GameState } from '../types';
import { clamp01, el, finite } from './dom';
import { SLOT_ICONS } from './icons';

interface Slot {
  root: HTMLElement;
  cd: HTMLElement;
  lastCd: number;
}

export class Hotbar {
  private readonly hintName: HTMLElement;
  private readonly hintText: Text;
  private readonly slots: Slot[] = [];
  private lastActive = -1;

  constructor(parent: HTMLElement) {
    const root = el('div', 'dv-hotbar', parent);
    const hint = el('div', 'dv-hot-hint', root);
    this.hintName = el('b', '', hint);
    this.hintText = document.createTextNode('');
    hint.appendChild(this.hintText);

    const row = el('div', 'dv-hot-row', root);
    HOTBAR_SLOTS.forEach((def, i) => {
      const slot = el('div', 'dv-slot', row);
      const cd = el('i', 'dv-slot-cd', slot);
      el('span', 'dv-slot-key', slot, def.key);
      el('span', 'dv-slot-ico', slot).innerHTML = SLOT_ICONS[i] ?? '';
      el('span', 'dv-slot-name', slot, def.short);
      this.slots.push({ root: slot, cd, lastCd: 0 });
    });
  }

  update(game: GameState): void {
    const n = this.slots.length;
    const active = Math.max(0, Math.min(n - 1, Math.round(finite(game.activeSlot))));
    if (active !== this.lastActive) {
      if (this.lastActive >= 0) this.slots[this.lastActive].root.classList.remove('is-active');
      this.slots[active].root.classList.add('is-active');
      this.lastActive = active;
      const def = HOTBAR_SLOTS[active];
      this.hintName.textContent = def.name;
      this.hintText.data = def.hint;
    }

    const cds = game.slotCooldown;
    for (let i = 0; i < n; i++) {
      const slot = this.slots[i];
      const cd = Math.round(clamp01(finite(cds ? (cds[i] ?? 0) : 0)) * 100) / 100;
      if (cd === slot.lastCd) continue;
      if (cd > 0 !== slot.lastCd > 0) slot.root.classList.toggle('is-cd', cd > 0);
      slot.lastCd = cd;
      slot.cd.style.setProperty('--cd', String(cd));
    }
  }
}
