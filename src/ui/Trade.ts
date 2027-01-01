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
import type { CounterHudState, GearCmd, GearHud, ItemView, LookRow, RecipeCell, ServiceRow, ShelfRow, StockRow, TradeButton, WorkCard } from '../gearTypes';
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

// ---------------------------------------------------------------------------- the Forge's work tabs

const coin = (n: number): string => `${n} coin`;

/** A small tier-tinted tile beside a weapon's name. */
function glyph(parent: HTMLElement, item: ItemView): HTMLElement {
  return el('i', `dv-forge-glyph is-${item.kind} is-t${item.tier}`, parent, item.glyph);
}

/** A recipe in the commission grid: its price for the player right now. Click shows its quote. */
function recipeButton(parent: HTMLElement, c: RecipeCell, send: (cmd: GearCmd) => void): void {
  const btn = el('button', `dv-forge-cell${c.ok ? '' : ' is-off'}${c.selected ? ' is-sel' : ''}`, parent, coin(c.total));
  btn.type = 'button';
  btn.dataset.recipe = c.key;
  btn.title = c.ok ? `${c.name}: ${coin(c.total)} as you stand` : `${c.name}: ${c.why}`;
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    send({ type: 'recipe', key: c.key });
  });
}

function commissionList(parent: HTMLElement, c: CounterHudState, send: (cmd: GearCmd) => void): void {
  el('div', 'dv-ledger-cap', parent, 'MADE TO ORDER');
  const head = el('div', 'dv-forge-grid is-head', parent);
  el('span', '', head, 'Weapon');
  for (const t of c.tiers) el('span', '', head, t);
  for (const r of c.recipes) {
    const row = el('div', 'dv-forge-grid', parent);
    el('b', '', row, r.label);
    for (const cell of r.cells) {
      if (cell) recipeButton(row, cell, send);
      else el('span', '', row);
    }
  }
  el('div', 'dv-ledger-cap', parent, 'QI LAUNCHERS');
  for (const l of c.launchers) {
    const row = el('div', 'dv-forge-grid is-launcher', parent);
    el('b', '', row, l.name);
    recipeButton(row, l, send);
  }
}

function reforgeList(parent: HTMLElement, c: CounterHudState, send: (cmd: GearCmd) => void): void {
  el('div', 'dv-ledger-cap', parent, 'YOUR BLADES');
  const list = el('div', 'dv-forge-scroll', parent);
  if (!c.pieces.length) el('div', 'dv-inv-none', list, 'You hold no blade or staff to reforge.');
  for (const p of c.pieces) {
    const row = el('button', `dv-forge-piece${p.selected ? ' is-sel' : ''}${p.ok ? '' : ' is-off'}`, list) as HTMLButtonElement;
    row.type = 'button';
    row.dataset.piece = p.slot;
    row.title = p.ok ? `${coin(p.labour)} of labour` : p.why;
    glyph(row, p.item);
    const words = el('span', 'dv-forge-words', row);
    el('b', '', words, p.item.name);
    el('span', '', words, p.to ? `${p.where} · to ${p.to}` : `${p.where} · ${p.why}`);
    el('em', '', row, p.to ? coin(p.labour) : '–');
    row.addEventListener('click', (e) => {
      e.stopPropagation();
      send({ type: 'piece', slot: p.slot });
    });
  }
  el('div', 'dv-inv-note', parent, 'One material step at a time: Wood & Bronze, Forged Iron, Spirit Steel, Jade & Gold. A launcher cannot be reforged.');
}

/** The quote of the selected recipe or piece: every line, the labour, the total, and the verdict. */
function workCard(parent: HTMLElement, w: WorkCard | null, none: string, send: (cmd: GearCmd) => void): void {
  const card = el('div', 'dv-forge-card', parent);
  if (!w) {
    el('div', 'dv-inv-none', card, none);
    return;
  }
  card.dataset.work = w.id;
  el('div', 'dv-forge-title', card, w.title);
  el('div', 'dv-forge-sub', card, w.sub);
  const head = el('div', 'dv-forge-line is-head', card);
  el('span', '', head, 'Input');
  num(head, 'Needs');
  num(head, 'Yours');
  num(head, 'Town\'s');
  num(head, 'Coin');
  for (const l of w.lines) {
    const row = el('div', `dv-forge-line${l.short ? ' is-short' : ''}`, card);
    row.dataset.input = l.good;
    el('b', '', row, l.label);
    num(row, String(l.need));
    num(row, String(l.yours), l.short ? 'is-bad' : l.yours > 0 ? '' : 'is-zero');
    num(row, l.ownOnly ? '–' : String(l.town), l.ownOnly || l.town <= 0 ? 'is-zero' : '');
    num(row, l.coin > 0 ? String(l.coin) : '–', l.coin > 0 ? 'is-ask' : 'is-zero');
  }
  const labour = el('div', 'dv-forge-line is-sum', card);
  labour.dataset.input = 'labour';
  el('b', '', labour, 'Labour, to the smith');
  num(labour, String(w.labour), 'is-ask');
  const total = el('div', 'dv-forge-line is-sum is-total', card);
  total.dataset.input = 'total';
  el('b', '', total, 'You pay');
  num(total, coin(w.total));
  const foot = el('div', 'dv-forge-foot', card);
  el('div', `dv-forge-verdict${w.ok ? '' : ' is-bad'}`, foot, w.ok ? w.note : w.why);
  const btn = el('button', `dv-trade-btn is-buy is-work${w.ok ? '' : ' is-off'}`, foot, w.action);
  btn.type = 'button';
  btn.dataset.act = w.kind;
  btn.title = w.ok ? w.note : w.why;
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    send(w.kind === 'commission' ? { type: 'commission', key: w.id } : { type: 'reforge', slot: w.id as WorkCardSlot });
  });
}

type WorkCardSlot = Extract<GearCmd, { type: 'reforge' }>['slot'];

function shelfRow(parent: HTMLElement, r: ShelfRow, side: 'buy' | 'sell', send: (cmd: GearCmd) => void): void {
  const row = el('div', 'dv-forge-shelf', parent);
  if (side === 'buy') row.dataset.shelf = String(r.index);
  else row.dataset.sell = r.slot ?? '';
  glyph(row, r.item);
  const words = el('span', 'dv-forge-words', row);
  el('b', '', words, r.item.name);
  // A refused row says why where it can be read, not only on hover.
  if (side === 'sell') el('span', r.ok ? '' : 'is-why', words, r.ok ? r.where : `${r.where} · ${r.why}`);
  else if (!r.ok) el('span', 'is-why', words, r.why);
  const btn = el('button', `dv-trade-btn is-${side} is-shelf${r.ok ? '' : ' is-off'}`, row, `${side === 'buy' ? 'Buy' : 'Sell'} · ${coin(r.price)}`);
  btn.type = 'button';
  btn.title = r.ok ? (side === 'buy' ? `Buy it for ${coin(r.price)}: it goes into your weapon bag` : `Sell it for ${coin(r.price)}: it goes onto the shelf`) : r.why;
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (side === 'buy') send({ type: 'shelfBuy', index: r.index });
    else if (r.slot) send({ type: 'sellItem', slot: r.slot });
  });
}

function shelfLists(parent: HTMLElement, c: CounterHudState, send: (cmd: GearCmd) => void): void {
  const list = el('div', 'dv-forge-scroll is-tall', parent);
  el('div', 'dv-ledger-cap', list, 'ON THE SHELF');
  if (!c.shelf.length) el('div', 'dv-inv-none', list, 'The shelf is bare: what is sold to the forge is put here.');
  for (const r of c.shelf) shelfRow(list, r, 'buy', send);
  el('div', 'dv-ledger-cap', list, 'YOURS TO SELL');
  if (!c.sellable.length) el('div', 'dv-inv-none', list, 'You hold no weapon.');
  for (const r of c.sellable) shelfRow(list, r, 'sell', send);
  el('div', 'dv-inv-note', parent, 'The forge pays half a piece\'s worth and sells it from the shelf at its full worth.');
}

const FOOT_NOTE: Readonly<Record<string, string>> = {
  commission: 'Pick a piece to see what it takes. Every line is the forge\'s own quote.',
  reforge: 'Pick one of your blades to see what one more step takes.',
  shelf: 'The shelf trades whether or not the smith is in.',
};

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

    // A long list keeps its place when the rows are redrawn.
    const scrolled = (this.body.querySelector('.dv-forge-scroll') as HTMLElement | null)?.scrollTop ?? 0;
    const sameTab = this.root.dataset.tab === c.tab;
    this.root.dataset.tab = c.tab;
    this.body.textContent = '';
    if (c.tab === 'commission' || c.tab === 'reforge') {
      const left = el('div', 'dv-trade-left', this.body);
      if (c.tab === 'commission') commissionList(left, c, send);
      else reforgeList(left, c, send);
      el('div', `dv-forge-smith${c.smithAtWork ? '' : ' is-away'}`, left, c.smith);
      workCard(this.body, c.work, c.tab === 'commission' ? 'Pick a piece.' : 'Nothing to reforge.', send);
    } else if (c.tab === 'shelf') {
      const left = el('div', 'dv-trade-left', this.body);
      shelfLists(left, c, send);
      const mid = el('div', 'dv-inv-mid', this.body);
      el('div', 'dv-ledger-cap', mid, 'WEAPON BAG');
      bagGrid(mid, h);
    } else if (c.tab === 'looks') {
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
    const list = this.body.querySelector('.dv-forge-scroll') as HTMLElement | null;
    if (list && sameTab) list.scrollTop = scrolled;

    this.foot.textContent = '';
    const says = el('div', 'dv-trade-says', this.foot);
    el('div', 'dv-trade-greeting', says, c.greeting);
    el('div', `dv-trade-note${c.noteTone ? ` is-${c.noteTone}` : ''}`, says, c.note || FOOT_NOTE[c.tab] || 'Every price here is the town\'s own: the ask to buy, the bid when you sell.');
    const close = el('button', 'dv-chip is-close', this.foot, 'Leave  ·  E / Esc');
    close.type = 'button';
    close.addEventListener('click', (e) => {
      e.stopPropagation();
      send({ type: 'leave' });
    });
  }
}
