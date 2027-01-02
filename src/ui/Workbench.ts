/**
 * The Technique Rune Workbench's panel (`E` at the bench in the Technique Hall; plan §7.8).
 *
 * Left: the rune shelf, four columns by family, one colour each; a rune the player has not
 * learned is not there. Centre: the rail of five sockets, left to right in the order of the
 * prop's Rune Array. Right: what the rail casts. Top: the three slots, C / V / Q.
 *
 * Drag a rune from the shelf to a socket, or double-click it to append; drag a socket to another
 * to reorder, drag it back to the shelf or double-click it to take it out. A refused drop shows
 * the grammar's reason. Plain DOM; a view model in (`WorkbenchView`), commands out.
 */
import type { RuneId } from '../sim/techniques';
import { RUNE_FAMILY_COLOR, type RuneChip, type WorkbenchCmd, type WorkbenchHud, type WorkbenchView } from '../workbenchTypes';
import { el } from './dom';
import { SlotPointer, stopPanelEvents } from './Inventory';

type Slot = `rune:${string}` | `sock:${number}` | 'shelf';

export const WORKBENCH_CSS = /* css */ `
.dv-wb-panel{width:1120px}
.dv-wb-tabs{display:flex;gap:6px;margin-left:auto}
.dv-wb-tab{min-width:150px}
.dv-wb-tab b{color:var(--gold);margin-right:6px}
.dv-wb-shelf{width:400px;flex:none;display:flex;flex-direction:column;min-height:0}
.dv-wb-cols{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}
.dv-wb-col{display:flex;flex-direction:column;gap:4px;min-height:206px;padding:4px;border-radius:3px;background:rgba(0,0,0,.2);border-top:2px solid var(--fam)}
.dv-wb-colcap{font-size:9px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:var(--fam)}
.dv-wb-rune{position:relative;display:flex;align-items:center;justify-content:space-between;gap:4px;padding:6px 7px;font-size:12px;font-weight:700;border-radius:3px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);border-left:3px solid var(--fam);cursor:grab;user-select:none}
.dv-wb-rune:hover{background:rgba(255,255,255,.13)}
.dv-wb-rune.is-used{opacity:.45}
.dv-wb-rune.is-sel{border-color:var(--fam)}
.dv-wb-rune i{font-style:normal;font-size:9.5px;font-weight:800;color:var(--dim)}
.dv-wb-none{font-size:10.5px;font-style:italic;color:var(--dim);padding:4px 2px}
.dv-wb-mid{flex:none;width:330px;display:flex;flex-direction:column}
.dv-wb-rail{display:grid;grid-template-columns:repeat(5,1fr);gap:6px}
.dv-wb-sock{position:relative;height:84px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;padding:12px 2px 4px;border-radius:3px;background:rgba(0,0,0,.26);border:1px dashed rgba(255,255,255,.22);user-select:none}
.dv-wb-sock.is-full{border-style:solid;border-color:var(--fam);background:rgba(255,255,255,.06);box-shadow:inset 0 0 14px -4px var(--fam);cursor:grab}
.dv-wb-sock.is-over{border-color:var(--qi);background:rgba(111,242,224,.14)}
.dv-wb-sock b{font-size:12px;font-weight:800;text-align:center}
.dv-wb-sock span{font-size:8.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--fam)}
.dv-wb-sock i{position:absolute;left:4px;top:2px;font-style:normal;font-size:8px;font-weight:800;letter-spacing:.07em;color:var(--dim)}
.dv-wb-sock em{font-style:normal;font-size:9.5px;color:rgba(245,240,228,.42);text-align:center}
.dv-wb-weight{display:flex;justify-content:space-between;margin-top:8px;font-size:11.5px;color:var(--dim)}
.dv-wb-weight b{color:var(--txt)}
.dv-wb-weight.is-over b{color:#ff9d88}
.dv-wb-msg{min-height:32px;margin-top:6px;font-size:11.5px;line-height:1.35;color:var(--dim)}
.dv-wb-msg.is-bad{color:#ff9d88}
.dv-wb-forms{display:flex;flex-wrap:wrap;gap:4px}
.dv-wb-read{flex:1;min-width:0;padding-left:14px;border-left:1px solid var(--line)}
.dv-wb-name{font-size:16px;font-weight:800;color:#fff3d0}
.dv-wb-school{font-size:10.5px;color:var(--gold)}
.dv-wb-delivery{margin:5px 0 7px;font-size:11.5px;line-height:1.35}
.dv-wb-stats{display:grid;grid-template-columns:1fr 1fr;gap:1px 16px}
.dv-wb-is{margin-top:8px;font-size:12px}
.dv-wb-is span{display:inline-block;width:62px;color:var(--dim)}
.dv-wb-is b{color:var(--qi)}
.dv-wb-foot{display:flex;align-items:center;gap:10px;margin-top:10px;padding-top:9px;border-top:1px solid var(--line)}
.dv-wb-foot .dv-inv-note{flex:1;margin:0}
.dv-wb-set{font-weight:800}
.dv-root.is-bench .dv-top{top:8px;z-index:6}
.dv-root.is-bench .dv-vil{opacity:0}
`;

const hex = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;

export class WorkbenchPanel {
  private readonly root: HTMLElement;
  private readonly tabs: HTMLElement;
  private readonly body: HTMLElement;
  private readonly foot: HTMLElement;
  private readonly pointer: SlotPointer<Slot>;
  private serial = -1;
  private wasOpen = false;
  private view: WorkbenchView | null = null;
  private send: (cmd: WorkbenchCmd) => void = () => {};

  private readonly colors: Readonly<Record<string, number>> = RUNE_FAMILY_COLOR;

  constructor(parent: HTMLElement) {
    const root = (this.root = el('div', 'dv-inv dv-wb', parent));
    const panel = el('div', 'dv-inv-panel dv-wb-panel dv-plate', root);
    const head = el('div', 'dv-inv-head', panel);
    el('div', 'dv-board-title', head, 'Technique Rune Workbench');
    el('div', 'dv-inv-sub', head, 'Write a technique, set it in a slot, try it on the dummies in the yard');
    this.tabs = el('div', 'dv-wb-tabs', head);
    this.body = el('div', 'dv-inv-body', panel);
    this.foot = el('div', 'dv-wb-foot', panel);
    stopPanelEvents(root);
    const rune = (s: Slot): RuneId | null => (s.startsWith('rune:') ? (s.slice(5) as RuneId) : null);
    const sock = (s: Slot): number => (s.startsWith('sock:') ? Number(s.slice(5)) : -1);
    this.pointer = new SlotPointer<Slot>(root, {
      click: (s) => {
        const r = rune(s) ?? this.view?.rail[sock(s)]?.id;
        if (r) this.send({ type: 'select', rune: r });
      },
      double: (s) => {
        const r = rune(s);
        if (r) this.send({ type: 'place', rune: r });
        else if (sock(s) >= 0) this.send({ type: 'remove', socket: sock(s) });
      },
      drop: (from, to) => {
        const r = rune(from);
        if (r) {
          if (sock(to) >= 0) this.send({ type: 'place', rune: r, socket: sock(to) });
        } else if (sock(from) >= 0) {
          if (sock(to) >= 0) this.send({ type: 'move', from: sock(from), to: sock(to) });
          else this.send({ type: 'remove', socket: sock(from) });
        }
      },
      label: (s) => {
        const v = this.view;
        if (!v) return null;
        const r = rune(s);
        if (r) return v.shelf.flatMap((c) => c.runes).find((x) => x.id === r)?.name ?? null;
        return v.rail[sock(s)]?.name ?? null;
      },
    });
  }

  private chip(parent: HTMLElement, text: string, title: string, cmd: WorkbenchCmd, cls = '', off = false): HTMLButtonElement {
    const b = el('button', `dv-chip${cls}`, parent, text);
    b.type = 'button';
    b.title = title;
    b.disabled = off;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      this.send(cmd);
    });
    return b;
  }

  private fam(node: HTMLElement, r: RuneChip): void {
    node.style.setProperty('--fam', hex(this.colors[r.family] ?? 0xffffff));
  }

  update(h: WorkbenchHud | undefined): void {
    const v = h?.view;
    if (!h || !v) return;
    this.view = v;
    this.send = h.dispatch;
    if (v.open !== this.wasOpen) {
      this.wasOpen = v.open;
      this.root.classList.toggle('is-on', v.open);
      this.serial = -1;
      if (!v.open) this.pointer.cancel();
    }
    if (!v.open || v.serial === this.serial || this.pointer.dragging) return;
    this.serial = v.serial;

    this.tabs.textContent = '';
    v.tabs.forEach((t, i) => {
      const b = this.chip(this.tabs, '', t.holds ? `Slot ${t.key} casts ${t.holds}` : `Nothing is set in slot ${t.key}`, { type: 'tab', i }, ` dv-wb-tab${t.active ? ' is-on' : ''}`);
      el('b', '', b, t.key);
      b.append(t.holds || 'nothing set');
    });

    this.body.textContent = '';
    // ---- the shelf
    const shelf = el('div', 'dv-wb-shelf', this.body);
    shelf.dataset.slot = 'shelf';
    el('div', 'dv-ledger-cap', shelf, 'RUNES YOU KNOW');
    const cols = el('div', 'dv-wb-cols', shelf);
    for (const c of v.shelf) {
      const col = el('div', 'dv-wb-col', cols);
      col.style.setProperty('--fam', hex(this.colors[c.family] ?? 0xffffff));
      el('div', 'dv-wb-colcap', col, c.title);
      if (!c.runes.length) el('div', 'dv-wb-none', col, 'None learned');
      for (const r of c.runes) {
        const cell = el('div', `dv-wb-rune${r.used ? ' is-used' : ''}${v.selected?.id === r.id ? ' is-sel' : ''}`, col);
        cell.dataset.slot = `rune:${r.id}`;
        cell.title = r.blurb;
        el('span', '', cell, r.name);
        el('i', '', cell, String(r.weight));
      }
    }
    const sel = v.selected;
    el('div', 'dv-inv-note', shelf, sel
      ? `${sel.name} · weight ${sel.weight} · ${sel.blurb}${sel.answers ? ` Answers: ${sel.answers}.` : ''}`
      : v.shelf.some((c) => c.runes.length) ? 'Click a rune to read it. The number is its weight.' : 'You know no runes yet. The Technique Stele on the terrace teaches them to disciples of the school.');
    if (v.forms.length) {
      el('div', 'dv-ledger-cap', shelf, 'FORMS YOU KNOW');
      const forms = el('div', 'dv-wb-forms', shelf);
      for (const f of v.forms) this.chip(forms, f.name, 'Put this form on the rail', { type: 'form', id: f.id }, f.on ? ' is-on' : '');
    }

    // ---- the rail
    const mid = el('div', 'dv-wb-mid', this.body);
    el('div', 'dv-ledger-cap', mid, 'THE RAIL');
    const rail = el('div', 'dv-wb-rail', mid);
    v.rail.forEach((r, i) => {
      const s = el('div', `dv-wb-sock${r ? ' is-full' : ''}`, rail);
      s.dataset.slot = `sock:${i}`;
      el('i', '', s, String(i + 1));
      if (r) {
        this.fam(s, r);
        el('b', '', s, r.name);
        el('span', '', s, r.family);
      } else el('em', '', s, i === 0 ? 'Shape' : 'empty');
    });
    const w = el('div', `dv-wb-weight${v.weight > v.capacity ? ' is-over' : ''}`, mid);
    el('span', '', w, 'Weight / capacity');
    el('b', '', w, `${v.weight} / ${v.capacity}`);
    const bad = v.refusal || v.problem;
    el('div', `dv-wb-msg${bad ? ' is-bad' : ''}`, mid, v.refusal || v.problem || (v.isSet ? `This is what slot ${v.tabs.find((t) => t.active)?.key ?? ''} casts.` : 'A technique. Set it to cast it.'));
    el('div', 'dv-inv-note', mid, 'Drag a rune to a socket, or double-click it to add it. Drag a socket to reorder; double-click it to take the rune out. The first socket takes only a Shape.');

    // ---- the readout
    const read = el('div', 'dv-wb-read', this.body);
    el('div', 'dv-ledger-cap', read, 'WHAT IT CASTS');
    const o = v.readout;
    if (!o) el('div', 'dv-inv-cardnone', read, 'At least two runes, a Shape first.');
    else {
      el('div', 'dv-wb-name', read, o.name);
      if (o.school) el('div', 'dv-wb-school', read, `A form of the ${o.school}`);
      el('div', 'dv-wb-delivery', read, o.delivery);
      const stats = el('div', 'dv-wb-stats', read);
      const stat = (label: string, value: string): void => {
        const line = el('div', 'dv-inv-stat', stats);
        el('span', '', line, label);
        el('b', '', line, value);
      };
      stat('Qi', String(o.qi));
      stat('Damage', String(o.damage));
      stat('Strain on you', String(o.strain));
      stat('Cooldown', `${o.cooldown} s`);
      const is = el('div', 'dv-wb-is', read);
      el('span', '', is, 'Is:');
      el('b', '', is, o.is || 'a brace, not an attack');
      const ans = el('div', 'dv-wb-is', read);
      el('span', '', ans, 'Answers:');
      el('b', '', ans, o.answers || 'nothing');
      for (const n of o.notes) el('div', 'dv-inv-note', read, n);
    }

    // ---- the foot
    this.foot.textContent = '';
    const key = v.tabs.find((t) => t.active)?.key ?? '';
    el('div', 'dv-inv-note', this.foot, 'A slot keeps what is set in it: walk out to the yard and try it on the dummies.');
    this.chip(this.foot, 'Clear the rail', '', { type: 'clear' }, '', !v.rail[0]);
    this.chip(this.foot, v.isSet ? `Set in ${key}` : `Set in slot ${key}`, v.canSet ? `Slot ${key} will cast this` : v.problem, { type: 'set' }, ` dv-wb-set${v.isSet ? ' is-on' : ''}`, !v.canSet);
    this.chip(this.foot, 'Close  ·  E / Esc', '', { type: 'close' }, ' is-close');
  }
}
