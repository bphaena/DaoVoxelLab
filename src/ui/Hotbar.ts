/** Bottom-centre hotbar 1-5 with glyphs, active highlight, hint line and cooldown sweeps. */
import { HOTBAR_SLOTS, type GameState } from '../types';
import { clamp01, el, finite } from './dom';
import { SLOT_ICONS } from './icons';

/** Keys of the three technique slots (see combat/Skills.ts; names and 0..1 cooldowns arrive in `GameState.skills`). */
const SKILL_KEYS = ['C', 'V', 'Q'];

/** What fits under a slot: the last word of a technique's name ("Crescent Sword Wave" → "Wave"). */
export function slotLabel(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return words.length ? words[words.length - 1] : '';
}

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
  private lastHint = '';
  private readonly skills: { root: HTMLElement; cd: HTMLElement; glyph: HTMLElement; label: HTMLElement; name: string | null; locked: boolean | null; lastCd: number }[] = [];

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

    // Qi skills sit to the right of the tools: locked until the Dojo Master teaches them.
    el('i', 'dv-hot-gap', row);
    SKILL_KEYS.forEach((key) => {
      const slot = el('div', 'dv-slot dv-skill', row);
      const cd = el('i', 'dv-slot-cd', slot);
      el('span', 'dv-slot-key', slot, key);
      const glyph = el('span', 'dv-skill-glyph', slot, '');
      const label = el('span', 'dv-slot-name', slot, '');
      this.skills.push({ root: slot, cd, glyph, label, name: null, locked: null, lastCd: 0 });
    });
  }

  update(game: GameState, all = false): void {
    const n = this.slots.length;
    const active = Math.max(0, Math.min(n - 1, Math.round(finite(game.activeSlot))));
    if (active !== this.lastActive) {
      if (this.lastActive >= 0) this.slots[this.lastActive].root.classList.remove('is-active');
      this.slots[active].root.classList.add('is-active');
      this.lastActive = active;
      this.lastHint = '';
    }
    // Slots 1 and 4 name what is actually in the hand: the weapon out, the launcher equipped.
    const def = HOTBAR_SLOTS[active];
    const name = active === 0 ? game.handWeapon || def.name : active === 3 ? game.handLauncher || 'No launcher' : def.name;
    if (name !== this.lastHint) {
      this.lastHint = name;
      this.hintName.textContent = name;
      this.hintText.data = active === 3 && !game.handLauncher ? 'equip one in the Inventory (I)' : def.hint;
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

    for (let i = 0; i < this.skills.length; i++) {
      const s = this.skills[i];
      // The slot is named for the technique in it.
      const name = game.skills.names?.[i] ?? '';
      if (name !== s.name) {
        s.name = name;
        const short = slotLabel(name);
        s.label.textContent = short || '—';
        s.glyph.textContent = short ? short[0] : '·';
        s.root.title = name;
      }
      const locked = !name || !(all || game.skills.unlocked[i]);
      if (locked !== s.locked) {
        s.locked = locked;
        s.root.classList.toggle('is-locked', locked);
      }
      const cd = locked ? 0 : Math.round(clamp01(finite(game.skills.cooldown[i] ?? 0)) * 100) / 100;
      if (cd === s.lastCd) continue;
      if (cd > 0 !== s.lastCd > 0) s.root.classList.toggle('is-cd', cd > 0);
      s.lastCd = cd;
      s.cd.style.setProperty('--cd', String(cd));
    }
  }
}
