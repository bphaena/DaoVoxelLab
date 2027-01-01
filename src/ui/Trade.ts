/**
 * The Trade panel of a counter (`E` at the Inn, the Forge or the Market stalls): the Inventory
 * panel with its equipment column swapped for the counter's stock.
 *
 * Left, what the counter trades: every good with what the town has to spare, its ask, its bid and
 * what the pack holds, and a button per lot. Middle, the weapon bag; right, what else is carried.
 * Plain DOM: a read-only view model in (`CounterHudState` beside the Inventory's own), commands
 * out. Every number was quoted by the sim; a button the sim would refuse stays clickable and says
 * the sim's own reason (as a tooltip, in the footer and as a toast).
 */
import type { CounterHudState, GearCmd, GearHud, LookRow, ServiceRow, StockRow, TradeButton } from '../gearTypes';
import { el } from './dom';
import { bagGrid, carryColumn, stopPanelEvents } from './Inventory';

const SLOT_CAP: Readonly<Record<string, string>> = { head: 'HATS', back: 'ON THE BACK', outfit: 'ROBES' };

/** A lot button. Off = the sim would refuse: the click still asks, and is told why. */
function lotButton(parent: HTMLElement, b: TradeButton, side: 'buy' | 'sell', click: () => void): HTMLButtonElement {
  const btn = el('button', `dv-trade-btn is-${side}${b.ok ? '' : ' is-off'}`, parent, b.label);
  btn.type = 'button';
  btn.title = b.ok ? `${side === 'buy' ? 'Costs' : 'Pays'} ${b.total} coin${b.why ? ` · ${b.why}` : ''}` : b.why;
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    click();
  });
  return btn;
}

const num = (parent: HTMLElement, text: string, cls = ''): HTMLElement => el('span', `dv-trade-num${cls ? ` ${cls}` : ''}`, parent, text);

function stockTable(parent: HTMLElement, c: CounterHudState, send: (cmd: GearCmd) => void): void {
  const head = el('div', 'dv-trade-row is-head', parent);
  el('span', '', head, 'Good');
  num(head, 'To spare');
  num(head, 'Ask');
  num(head, 'Bid');
  num(head, 'Yours');
  const caps = el('span', 'dv-trade-btns', head);
  el('i', '', caps, 'Buy');
  el('i', '', caps, 'Sell');
  for (const r of c.stock) stockRow(parent, r, send);
}

function stockRow(parent: HTMLElement, r: StockRow, send: (cmd: GearCmd) => void): void {
  const row = el('div', 'dv-trade-row', parent);
  row.dataset.good = r.good;
  el('b', '', row, r.name);
  num(row, r.ask > 0 ? String(r.onHand) : '–', r.ask > 0 && r.onHand <= 0 ? 'is-zero' : '');
  num(row, r.ask > 0 ? String(r.ask) : '–', 'is-ask');
  num(row, r.bid > 0 ? String(r.bid) : '–', 'is-bid');
  num(row, String(r.yours), r.yours > 0 ? '' : 'is-zero');
  const btns = el('span', 'dv-trade-btns', row);
  const buy = el('span', 'dv-trade-pair', btns), sell = el('span', 'dv-trade-pair', btns);
  for (const b of r.buy) lotButton(buy, b, 'buy', () => send({ type: 'buy', good: r.good, qty: b.qty }));
  for (const b of r.sell) lotButton(sell, b, 'sell', () => send({ type: 'sell', good: r.good, qty: b.qty }));
}

function serviceRow(parent: HTMLElement, s: ServiceRow, send: (cmd: GearCmd) => void): void {
  const row = el('div', 'dv-trade-service', parent);
  row.dataset.service = s.id;
  const words = el('div', 'dv-trade-words', row);
  el('b', '', words, s.name);
  el('span', '', words, s.detail);
  const price = el('div', 'dv-trade-price', row);
  el('b', '', price, String(s.price));
  el('span', '', price, s.id === 'meal' ? 'coin' : `coin each · you have ${s.yours}`);
  const btns = el('span', 'dv-trade-pair', row);
  for (const b of s.buttons) lotButton(btns, b, s.id === 'meal' ? 'buy' : 'sell', () => send(s.id === 'meal' ? { type: 'meal' } : { type: 'spoils', qty: b.qty }));
}

/** The Market's looks: a column a slot, each look with its one-time fee or that it is already yours. */
function lookColumns(parent: HTMLElement, looks: readonly LookRow[], send: (cmd: GearCmd) => void): void {
  const cols = el('div', 'dv-trade-lookcols', parent);
  let slot = '', col: HTMLElement | null = null;
  for (const l of looks) {
    if (l.slot !== slot || !col) {
      slot = l.slot;
      col = el('div', 'dv-trade-lookcol', cols);
      el('div', 'dv-ledger-cap', col, SLOT_CAP[slot] ?? slot.toUpperCase());
    }
    const row = el('div', `dv-trade-look${l.owned ? ' is-owned' : ''}`, col);
    row.dataset.look = l.id;
    el('b', '', row, l.name);
    if (l.owned) el('span', 'dv-trade-tag', row, l.worn ? 'Worn' : 'Owned');
    else {
      const btn = el('button', `dv-trade-btn is-buy is-fee${l.ok ? '' : ' is-off'}`, row, `${l.fee} coin`);
      btn.type = 'button';
      btn.title = l.ok ? `Pay ${l.fee} coin once: it is yours for good` : l.why;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        send({ type: 'unlock', id: l.id });
      });
    }
  }
}

export class TradePanel {
  private readonly root: HTMLElement;
  private readonly title: HTMLElement;
  private readonly sub: HTMLElement;
  private readonly tabs: HTMLElement;
  private readonly body: HTMLElement;
  private readonly foot: HTMLElement;
  private serial = -1;
  private bagSerial = -1;
  private wasOpen = false;
  /** A button is being pressed: the rows are not rebuilt under the pointer until it is let go. */
  private held = false;

  constructor(parent: HTMLElement) {
    const root = (this.root = el('div', 'dv-inv dv-trade', parent));
    const panel = el('div', 'dv-inv-panel dv-trade-panel dv-plate', root);
    const head = el('div', 'dv-inv-head', panel);
    this.title = el('div', 'dv-board-title', head);
    this.sub = el('div', 'dv-inv-sub', head);
    this.tabs = el('div', 'dv-trade-tabs', head);
    this.body = el('div', 'dv-inv-body', panel);
    this.foot = el('div', 'dv-inv-foot dv-trade-foot', panel);
    stopPanelEvents(root);
    root.addEventListener('pointerdown', () => (this.held = true));
    window.addEventListener('pointerup', () => (this.held = false));
    window.addEventListener('pointercancel', () => (this.held = false));
  }

  update(g: GearHud): void {
    const c = g.counter, h = g.inventory;
    if (c.open !== this.wasOpen) {
      this.wasOpen = c.open;
      this.root.classList.toggle('is-on', c.open);
      this.serial = -1;
      this.held = false;
    }
    if (!c.open) return;
    // The clock ticks without a redraw.
    const sub = `${c.town} · ${c.hours}`;
    if (this.sub.textContent !== sub) this.sub.textContent = sub;
    if (this.held || (c.serial === this.serial && h.serial === this.bagSerial)) return;
    this.serial = c.serial;
    this.bagSerial = h.serial;
    const send = g.dispatch;
    this.root.dataset.kind = c.kind;

    this.title.textContent = c.name;
    this.tabs.textContent = '';
    if (c.tabs.length > 1) {
      for (const t of c.tabs) {
        const chip = el('button', `dv-chip${t.id === c.tab ? ' is-on' : ''}`, this.tabs, t.label);
        chip.type = 'button';
        chip.dataset.tab = t.id;
        chip.addEventListener('click', (e) => {
          e.stopPropagation();
          send({ type: 'tab', tab: t.id });
        });
      }
    }

    this.body.textContent = '';
    if (c.tab === 'looks') {
      // Looks are not weapons: the bag makes way for the three racks.
      const wide = el('div', 'dv-trade-wide', this.body);
      lookColumns(wide, c.looks, send);
      el('div', 'dv-inv-note', wide, 'A look is paid for once and kept for good; wear it from the Inventory (I). Looks change nothing but how you look.');
    } else {
      const left = el('div', 'dv-trade-left', this.body);
      el('div', 'dv-ledger-cap', left, 'OVER THE COUNTER');
      stockTable(left, c, send);
      el('div', 'dv-inv-note', left, `To spare is the town's stock above its reserve. Your pack holds ${c.packCap} of each good.`);
      if (c.services.length) el('div', 'dv-ledger-cap', left, c.kind === 'inn' ? 'THE KITCHEN' : 'THE SCALE');
      for (const s of c.services) serviceRow(left, s, send);
      const mid = el('div', 'dv-inv-mid', this.body);
      el('div', 'dv-ledger-cap', mid, 'WEAPON BAG');
      bagGrid(mid, h);
    }
    carryColumn(this.body, h);

    this.foot.textContent = '';
    const says = el('div', 'dv-trade-says', this.foot);
    el('div', 'dv-trade-greeting', says, c.greeting);
    el('div', `dv-trade-note${c.noteTone ? ` is-${c.noteTone}` : ''}`, says, c.note || 'Every price here is the town\'s own: the ask to buy, the bid when you sell.');
    const close = el('button', 'dv-chip is-close', this.foot, 'Leave  ·  E / Esc');
    close.type = 'button';
    close.addEventListener('click', (e) => {
      e.stopPropagation();
      send({ type: 'leave' });
    });
  }
}
