/**
 * The Inventory panel (`I`): six equipment slots, the 6 x 4 weapon bag, what else the player
 * carries, and the selected item's stat card. Plain DOM; a read-only view model in
 * (`InventoryHudState`), commands out (`GearCmd`).
 *
 * Drag and drop is pointer events with a ghost element (the HTML5 drag API misbehaves inside the
 * HUD's zoom); a second click on the same cell within `DOUBLE_MS` equips or unequips, so the panel
 * works without dragging. The pieces a counter's Trade panel reuses are exported.
 */
import type { CarryRow, GearCmd, GearHud, GearSlotId, InventoryHudState, ItemView, StatCard } from '../gearTypes';
import { el } from './dom';

/** Two clicks on one cell within this long are a double-click. */
export const DOUBLE_MS = 380;
/** The pointer must travel this far (screen px) before a press becomes a drag. */
const DRAG_START = 5;

export const stopPanelEvents = (root: HTMLElement): void => {
  for (const type of ['mousedown', 'mouseup', 'click', 'dblclick', 'wheel', 'contextmenu']) root.addEventListener(type, (e) => e.stopPropagation());
};

/** One item cell. `slot` makes it a drop target and (when filled and `drag`) a drag source. */
export function itemCell(parent: HTMLElement, slot: GearSlotId | null, item: ItemView | null, opts: { label?: string; empty?: string; selected?: boolean; inHand?: boolean } = {}): HTMLElement {
  const cell = el('div', `dv-inv-cell${item ? ` is-${item.kind} is-t${item.tier}` : ' is-empty'}${opts.selected ? ' is-sel' : ''}${opts.inHand ? ' is-hand' : ''}`, parent);
  if (slot) cell.dataset.slot = slot;
  if (item) {
    el('b', 'dv-inv-glyph', cell, item.glyph);
    el('span', 'dv-inv-name', cell, item.name);
    cell.title = item.name;
  } else if (opts.empty) el('span', 'dv-inv-none', cell, opts.empty);
  if (opts.label) el('i', 'dv-inv-slotcap', cell, opts.label);
  if (opts.inHand) el('i', 'dv-inv-handcap', cell, 'in hand');
  return cell;
}

export function carryBlock(parent: HTMLElement, cap: string, rows: readonly CarryRow[], none = ''): void {
  el('div', 'dv-ledger-cap', parent, cap);
  if (!rows.length && none) {
    el('div', 'dv-inv-carry is-none', parent, none);
    return;
  }
  for (const r of rows) {
    const row = el('div', `dv-inv-carry${r.qty > 0 ? '' : ' is-zero'}`, parent);
    el('span', '', row, r.label);
    el('b', '', row, String(r.qty));
  }
}

/** The read-only column: Spoils, Pack, Job satchel, coin. */
export function carryColumn(parent: HTMLElement, h: InventoryHudState): HTMLElement {
  const col = el('div', 'dv-inv-right', parent);
  const coin = el('div', 'dv-inv-coin', col);
  el('i', 'dv-coin', coin);
  el('b', '', coin, String(h.coin));
  el('span', '', coin, 'coin');
  carryBlock(col, 'SPOILS', h.spoils);
  carryBlock(col, 'PACK', h.pack);
  carryBlock(col, 'JOB SATCHEL', h.satchel, 'Empty: take a town job');
  return col;
}

export function statCardView(parent: HTMLElement, card: StatCard | null, none: string): HTMLElement {
  const box = el('div', 'dv-inv-card', parent);
  if (!card) {
    el('div', 'dv-inv-cardnone', box, none);
    return box;
  }
  const head = el('div', 'dv-inv-cardhead', box);
  el('b', '', head, card.title);
  el('span', '', head, card.sub);
  if (card.stats.length) {
    const grid = el('div', 'dv-inv-stats', box);
    for (const s of card.stats) {
      const line = el('div', 'dv-inv-stat', grid);
      el('span', '', line, s.label);
      el('b', '', line, s.value);
    }
  }
  for (const n of card.notes) el('div', 'dv-inv-note', box, n);
  return box;
}

/**
 * Pointer-event drag and drop between cells that carry `data-slot`, with click and double-click
 * told apart on the way. One per panel root.
 */
export class SlotPointer {
  private from: GearSlotId | null = null;
  private startX = 0;
  private startY = 0;
  private ghost: HTMLElement | null = null;
  private lastSlot: GearSlotId | null = null;
  private lastAt = -1e9;
  /** True while a ghost is following the pointer. */
  dragging = false;

  constructor(
    private readonly root: HTMLElement,
    private readonly on: { click(slot: GearSlotId): void; double(slot: GearSlotId): void; drop(from: GearSlotId, to: GearSlotId): void; label(slot: GearSlotId): string | null },
  ) {
    root.addEventListener('pointerdown', (e) => this.down(e));
    window.addEventListener('pointermove', (e) => this.move(e));
    window.addEventListener('pointerup', (e) => this.up(e));
    window.addEventListener('pointercancel', () => this.cancel());
  }

  private slotAt(target: EventTarget | null): GearSlotId | null {
    const cell = target instanceof Element ? target.closest<HTMLElement>('[data-slot]') : null;
    return cell && this.root.contains(cell) ? (cell.dataset.slot as GearSlotId) : null;
  }

  private down(e: PointerEvent): void {
    if (e.button !== 0) return;
    const slot = this.slotAt(e.target);
    if (!slot) return;
    this.from = slot;
    this.startX = e.clientX;
    this.startY = e.clientY;
  }

  private move(e: PointerEvent): void {
    if (!this.from) return;
    if (!this.ghost) {
      if (Math.hypot(e.clientX - this.startX, e.clientY - this.startY) < DRAG_START) return;
      const label = this.on.label(this.from);
      // A slot that cannot be dragged (a look, an empty cell) still takes the click.
      if (label === null) return;
      this.ghost = el('div', 'dv-inv-ghost', this.root, label);
      this.dragging = true;
      this.root.classList.add('is-dragging');
    }
    // The root is inside the zoomed HUD: screen px to its own px.
    const box = this.root.getBoundingClientRect();
    const k = this.root.offsetWidth > 0 ? box.width / this.root.offsetWidth : 1;
    this.ghost.style.left = `${(e.clientX - box.left) / k}px`;
    this.ghost.style.top = `${(e.clientY - box.top) / k}px`;
    const over = this.slotAt(document.elementFromPoint(e.clientX, e.clientY));
    for (const c of this.root.querySelectorAll('.is-over')) c.classList.remove('is-over');
    if (over && over !== this.from) this.root.querySelector(`[data-slot="${over}"]`)?.classList.add('is-over');
  }

  private up(e: PointerEvent): void {
    const from = this.from;
    if (!from) return;
    const wasDrag = !!this.ghost;
    this.cancel();
    const to = this.slotAt(document.elementFromPoint(e.clientX, e.clientY));
    if (wasDrag) {
      if (to && to !== from) this.on.drop(from, to);
      return;
    }
    if (to !== from) return;
    const now = performance.now();
    if (this.lastSlot === from && now - this.lastAt < DOUBLE_MS) {
      this.lastAt = -1e9;
      this.on.double(from);
    } else {
      this.lastSlot = from;
      this.lastAt = now;
      this.on.click(from);
    }
  }

  cancel(): void {
    this.from = null;
    this.ghost?.remove();
    this.ghost = null;
    this.dragging = false;
    this.root.classList.remove('is-dragging');
    for (const c of this.root.querySelectorAll('.is-over')) c.classList.remove('is-over');
  }
}

/** The 6 x 4 bag. */
export function bagGrid(parent: HTMLElement, h: InventoryHudState): HTMLElement {
  const grid = el('div', 'dv-inv-bag', parent);
  h.bag.forEach((item, i) => itemCell(grid, `bag:${i}`, item, { selected: h.selected === `bag:${i}` }));
  return grid;
}

/** What the drag ghost says for a slot: the item's name, or null when the slot cannot be dragged. */
export function dragLabel(h: InventoryHudState, slot: GearSlotId): string | null {
  if (slot.startsWith('bag:')) return h.bag[Number(slot.slice(4))]?.name ?? null;
  const e = h.equip.find((s) => s.id === slot);
  return e && e.item && e.item.kind !== 'look' ? e.item.name : null;
}

export class InventoryPanel {
  private readonly root: HTMLElement;
  private readonly body: HTMLElement;
  private readonly foot: HTMLElement;
  private readonly sub: HTMLElement;
  private readonly pointer: SlotPointer;
  private serial = -1;
  private wasOpen = false;
  private state: InventoryHudState | null = null;
  private send: (cmd: GearCmd) => void = () => {};

  constructor(parent: HTMLElement) {
    const root = (this.root = el('div', 'dv-inv', parent));
    const panel = el('div', 'dv-inv-panel dv-plate', root);
    const head = el('div', 'dv-inv-head', panel);
    el('div', 'dv-board-title', head, 'Inventory');
    this.sub = el('div', 'dv-inv-sub', head);
    this.body = el('div', 'dv-inv-body', panel);
    this.foot = el('div', 'dv-inv-foot', panel);
    stopPanelEvents(root);
    this.pointer = new SlotPointer(root, {
      click: (slot) => this.send({ type: 'select', slot }),
      double: (slot) => this.send({ type: 'use', slot }),
      drop: (from, to) => this.send({ type: 'move', from, to }),
      label: (slot) => (this.state ? dragLabel(this.state, slot) : null),
    });
  }

  update(g: GearHud): void {
    const h = g.inventory;
    this.state = h;
    this.send = g.dispatch;
    if (h.open !== this.wasOpen) {
      this.wasOpen = h.open;
      this.root.classList.toggle('is-on', h.open);
      this.serial = -1;
      if (!h.open) this.pointer.cancel();
    }
    if (!h.open || h.serial === this.serial) return;
    this.serial = h.serial;
    this.sub.textContent = `In hand · ${h.hand}`;

    this.body.textContent = '';
    const left = el('div', 'dv-inv-left', this.body);
    el('div', 'dv-ledger-cap', left, 'EQUIPPED');
    const slots = el('div', 'dv-inv-equip', left);
    for (const s of h.equip) itemCell(slots, s.id, s.item, { label: s.label, empty: s.empty, selected: h.selected === s.id, inHand: s.inHand });
    el('div', 'dv-ledger-cap', left, 'WARDROBE');
    const looks = el('div', 'dv-inv-looks', left);
    for (const l of h.looks) {
      const chip = el('button', `dv-chip${l.worn ? ' is-on' : ''}`, looks, l.name);
      chip.type = 'button';
      chip.title = l.worn ? 'Worn: click to take it off' : 'Click to wear it';
      chip.addEventListener('click', (e) => {
        e.stopPropagation();
        g.dispatch({ type: 'look', id: l.id });
      });
    }
    el('div', 'dv-inv-note', left, 'Looks change nothing but how you look.');

    const mid = el('div', 'dv-inv-mid', this.body);
    el('div', 'dv-ledger-cap', mid, 'WEAPON BAG');
    bagGrid(mid, h);
    el('div', 'dv-inv-note', mid, 'Drag a weapon to a slot, or double-click it to equip or put it away.');
    carryColumn(this.body, h);

    this.foot.textContent = '';
    statCardView(this.foot, h.card, 'Click an item to read its numbers.');
    // The whole session as one JSON file, and back again. A refusal is a toast that says why.
    const chip = (text: string, title: string, cmd: GearCmd, cls = ''): void => {
      const b = el('button', `dv-chip${cls}`, this.foot, text);
      b.type = 'button';
      b.title = title;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        g.dispatch(cmd);
      });
    };
    chip('Export save', 'Download this session as a JSON file', { type: 'exportSave' }, ' is-save');
    chip('Import save…', 'Load a session from a JSON file you exported', { type: 'importSave' }, ' is-save');
    chip('Close  ·  I / Esc', '', { type: 'close' }, ' is-close');
  }
}
