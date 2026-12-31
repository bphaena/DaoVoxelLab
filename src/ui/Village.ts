/**
 * Village HUD widgets — pure views over `ctx.village.hud` (VillageHudState):
 *   VillagePlate   top-left: day + clock + speed, coin purse, alarm, the Chief's top wants
 *   PromptPlate    under the crosshair: "[E] Talk to Chief Wen"
 *   JobTracker     left, under the plate: the job the player holds + what to do next
 *   JobBoard       centre panel opened with E at the Chief / Needs Board (keys 1-5); at the Notice
 *                  Board it has pages (Needs, Contracts, Sell) turned with ← →
 *   ContractTracker left, under the job: the contracts the player holds and the time left on each
 *   Ledger         the live Ledger (L): Books per town, Caravans & Region, Chronicle & Web
 *   PerfPlate      ?perf=1 readout
 * Every widget diffs its text before touching the DOM.
 */
import type { LedgerSnapshot } from '../sim/types';
import type { RealmSnapshot } from '../sim/world';
import type { VillageHudState, VillagePerf } from '../types';
import type { SocietyHud } from '../societyTypes';
import { ChroniclePane } from './Society';
import { el } from './dom';
import { alarmWord, skipHint } from './alarmText';
import { debtLine, embargoLine, gateLine, ledgerContract, macroLine } from '../npc/society/realmText';

function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

const SPEED_LABEL = (s: number): string => (s <= 0 ? 'PAUSED' : s === 1 ? '' : `×${s}`);

export class VillagePlate {
  private readonly root: HTMLElement;
  private readonly town: HTMLElement;
  private readonly day: HTMLElement;
  private readonly clock: HTMLElement;
  private readonly speed: HTMLElement;
  private readonly coin: HTMLElement;
  private readonly owed: HTMLElement;
  private readonly alarm: HTMLElement;
  private readonly wants: HTMLElement;
  private readonly gear: HTMLElement;
  private readonly xp: HTMLElement;
  private readonly xpBar: HTMLElement;
  private readonly keys: HTMLElement;
  private readonly keysIdle: HTMLElement;
  private readonly keysAlert: HTMLElement;
  private readonly skipNote: HTMLElement;
  private wantsKey = '\u0000';

  constructor(parent: HTMLElement) {
    const root = (this.root = el('div', 'dv-vil dv-plate', parent));
    this.town = el('div', 'dv-vil-town', root);
    const head = el('div', 'dv-vil-head', root);
    this.day = el('span', 'dv-vil-day', head);
    this.clock = el('span', 'dv-vil-clock', head);
    this.speed = el('span', 'dv-vil-speed', head);
    const purse = el('div', 'dv-vil-purse', root);
    el('i', 'dv-coin', purse);
    this.coin = el('b', '', purse, '0');
    el('span', 'dv-vil-unit', purse, 'coin');
    this.owed = el('span', 'dv-vil-owed', purse);
    this.alarm = el('span', 'dv-vil-alarm', purse);
    const xp = el('div', 'dv-vil-xp', root);
    this.xp = el('span', '', xp);
    this.xpBar = el('i', '', el('span', 'dv-vil-xpbar', xp));
    this.gear = el('div', 'dv-vil-gear', root);
    el('div', 'dv-vil-title', root, "CHIEF'S WANTS");
    this.wants = el('div', 'dv-vil-wants', root);
    // One line of keys; while an alarm is on it gives way to what N would do about it.
    const keys = (this.keys = el('div', 'dv-vil-keys', root));
    this.keysIdle = el('span', '', keys);
    this.keysIdle.innerHTML = '<span class="dv-key">L</span> Ledger &nbsp;<span class="dv-key">[ ]</span> Speed &nbsp;<span class="dv-key">N</span> Skip';
    const warn = (this.keysAlert = el('span', 'dv-vil-skipnote', keys));
    el('span', 'dv-key', warn, 'N');
    this.skipNote = el('span', '', warn);
  }

  update(h: VillageHudState): void {
    setText(this.town, h.settlement);
    setText(this.day, `DAY ${h.day}`);
    setText(this.clock, h.clock);
    setText(this.speed, SPEED_LABEL(h.speed));
    setText(this.coin, String(h.coin));
    setText(this.owed, h.owed > 0 ? `+${h.owed} owed` : '');
    const alert = h.alert;
    setText(this.alarm, alert ? `${alarmWord(alert.kind)}!` : h.alarm === 'calm' ? '' : h.alarm === 'warned' ? 'GUARDS WARY' : 'WANTED');
    this.alarm.classList.toggle('is-hostile', h.alarm === 'hostile' || !!alert);
    this.keys.classList.toggle('is-alert', !!alert);
    if (alert) setText(this.skipNote, `: ${skipHint(alert.kind)}`);
    const g = h.gear;
    setText(this.xp, g.xpNext > 0 ? `COMBAT LV ${g.level} · ${g.xp} / ${g.xpNext} XP` : `COMBAT LV ${g.level} · MASTER`);
    const frac = g.xpNext > 0 ? Math.min(1, g.xp / g.xpNext) : 1;
    const w = `${Math.round(frac * 100)}%`;
    if (this.xpBar.style.width !== w) this.xpBar.style.width = w;
    setText(
      this.gear,
      `Sword T${g.swordTier} · Ore ${g.ore} · Shards ${g.shards}${g.cores ? ` · Core ${g.cores}` : ''} · Standing ${g.standing}`,
    );
    const key = h.settlement + h.wants.map((w) => w.severity + w.text).join('|');
    if (key !== this.wantsKey) {
      this.wantsKey = key;
      this.wants.textContent = '';
      if (!h.wants.length) el('div', 'dv-vil-want is-none', this.wants, `${h.settlement} wants for nothing.`);
      for (const w of h.wants.slice(0, 4)) el('div', `dv-vil-want s${w.severity}`, this.wants, w.text);
    }
  }
}

export class PromptPlate {
  private readonly root: HTMLElement;
  private readonly key: HTMLElement;
  private readonly text: HTMLElement;
  private readonly detail: HTMLElement;

  constructor(parent: HTMLElement) {
    const root = (this.root = el('div', 'dv-prompt', parent));
    const line = el('div', 'dv-prompt-line dv-plate', root);
    this.key = el('span', 'dv-prompt-key', line);
    this.text = el('span', 'dv-prompt-text', line);
    this.detail = el('div', 'dv-prompt-detail', root);
  }

  update(h: VillageHudState): void {
    const p = h.board.open ? null : h.prompt;
    this.root.classList.toggle('is-on', !!p);
    if (!p) return;
    setText(this.key, p.key);
    setText(this.text, p.text);
    setText(this.detail, p.detail ?? '');
  }
}

export class JobTracker {
  private readonly root: HTMLElement;
  private readonly title: HTMLElement;
  private readonly lines: HTMLElement;
  private key = '';

  constructor(parent: HTMLElement) {
    const root = (this.root = el('div', 'dv-job dv-plate', parent));
    el('div', 'dv-job-cap', root, 'YOUR JOB');
    this.title = el('div', 'dv-job-title', root);
    this.lines = el('div', 'dv-job-lines', root);
  }

  update(h: VillageHudState): void {
    const j = h.job;
    this.root.classList.toggle('is-on', !!j);
    if (!j) return;
    setText(this.title, j.title);
    const key = j.lines.join('|');
    if (key === this.key) return;
    this.key = key;
    this.lines.textContent = '';
    for (const l of j.lines) el('div', '', this.lines, l);
  }
}

export class JobBoard {
  private readonly root: HTMLElement;
  private readonly title: HTMLElement;
  private readonly sub: HTMLElement;
  private readonly list: HTMLElement;
  private readonly footer: HTMLElement;
  private readonly tabs: HTMLElement;
  private readonly panel: HTMLElement;
  private key = '';
  private tabKey = '-';

  constructor(parent: HTMLElement) {
    const root = (this.root = el('div', 'dv-board', parent));
    const panel = (this.panel = el('div', 'dv-board-panel dv-plate', root));
    this.title = el('div', 'dv-board-title', panel);
    this.tabs = el('div', 'dv-board-tabs', panel);
    this.sub = el('div', 'dv-board-sub', panel);
    this.list = el('div', 'dv-board-list', panel);
    this.footer = el('div', 'dv-board-foot', panel);
  }

  update(h: VillageHudState): void {
    const b = h.board;
    this.root.classList.toggle('is-on', b.open);
    if (!b.open) return;
    setText(this.title, b.title);
    setText(this.sub, b.subtitle);
    setText(this.footer, b.footer);
    // The pages of a board that has more than one (the Notice Board), as a strip under the title.
    const tabKey = b.tabs ? b.tabs.map((t) => `${t.label}${t.active ? '*' : ''}`).join('|') : '';
    if (tabKey !== this.tabKey) {
      this.tabKey = tabKey;
      this.tabs.textContent = '';
      this.tabs.style.display = b.tabs ? '' : 'none';
      this.panel.classList.toggle('is-wide', !!b.tabs);
      for (const t of b.tabs ?? []) el('span', `dv-board-tab${t.active ? ' is-on' : ''}`, this.tabs, t.label);
    }
    const key = `${b.empty ?? ''}#${b.options.map((o) => `${o.key}${o.title}${o.detail}${o.pay}${o.wanted}${o.active}${o.tag ?? ''}${o.tone ?? ''}${o.due ?? ''}${o.selected ? '>' : ''}`).join('|')}`;
    if (key === this.key) return;
    this.key = key;
    this.list.textContent = '';
    if (!b.options.length && b.empty) el('div', 'dv-board-empty', this.list, b.empty);
    for (const o of b.options) {
      const row = el('div', `dv-board-row${o.active ? ' is-active' : ''}${o.wanted ? ' is-wanted' : ''}${o.selected ? ' is-sel' : ''}`, this.list);
      el('span', 'dv-board-key', row, o.key);
      const mid = el('div', 'dv-board-mid', row);
      const t = el('div', 'dv-board-name', mid, o.title);
      if (o.tag) el('span', `dv-board-tag${o.tone ? ` is-${o.tone}` : o.active ? '' : ' is-locked'}`, t, o.tag);
      else if (o.active) el('span', 'dv-board-tag', t, 'YOUR JOB');
      if (o.wanted) el('span', 'dv-board-tag is-wanted', t, 'WANTED ×1.5');
      el('div', 'dv-board-detail', mid, o.detail);
      const pay = el('div', 'dv-board-pay', row, o.pay);
      if (o.due) el('i', '', pay, o.due);
    }
  }
}

/** The contracts the player holds: a title and the time left each, under the job tracker. */
export class ContractTracker {
  private readonly root: HTMLElement;
  private readonly lines: HTMLElement;
  private key = '';
  private top = -1;

  constructor(parent: HTMLElement, private readonly job: HTMLElement) {
    const root = (this.root = el('div', 'dv-contracts dv-plate', parent));
    el('div', 'dv-job-cap', root, 'CONTRACTS');
    this.lines = el('div', 'dv-contracts-lines', root);
  }

  /** Bottom edge of the left column in HUD pixels (plate, job, contracts), for whatever must slide under it. */
  bottom = 190;

  update(h: VillageHudState): void {
    const list = h.contracts ?? [];
    const on = list.length > 0;
    this.root.classList.toggle('is-on', on);
    // It sits under the job tracker when there is a job, and in its place when there is none.
    const jobOn = !!h.job;
    const key = `${jobOn ? h.job!.lines.length : -1}#${list.map((c) => `${c.id}${c.title}${c.left}${c.urgent ? '!' : ''}`).join('|')}`;
    if (key === this.key) return;
    this.key = key;
    const top = jobOn ? this.job.offsetTop + this.job.offsetHeight + 8 : this.job.offsetTop;
    if (top !== this.top) {
      this.top = top;
      this.root.style.top = `${top}px`;
    }
    this.lines.textContent = '';
    for (const c of list) {
      const row = el('div', `dv-contracts-row${c.urgent ? ' is-urgent' : ''}`, this.lines);
      el('span', '', row, c.title);
      el('b', '', row, c.left);
    }
    this.bottom = on ? top + this.root.offsetHeight : jobOn ? top - 8 : this.job.offsetTop - 6;
  }
}

const GOOD_LABEL: Record<string, string> = {
  grain: 'Grain', bread: 'Bread', wood: 'Wood', ore: 'Iron ore', iron: 'Iron bars', tools: 'Tools', shards: 'Spirit shards',
};
const ROLE_LABEL: Record<string, string> = {
  chief: 'Chief', scribe: 'Scribe', baker: 'Baker', blacksmith: 'Blacksmith', innkeeper: 'Innkeeper', farmer: 'Farmer',
  woodcutter: 'Woodcutter', miner: 'Miner', builder: 'Builder', guard: 'Guard',
};

function cell(row: HTMLElement, text: string, cls = ''): HTMLElement {
  return el('td', cls, row, text);
}

const PHASE_LABEL: Record<string, string> = {
  idle: 'resting in the yard', loading: 'loading', outbound: 'on the road out', trading: 'trading', inbound: 'on the road home', unloading: 'unloading',
};
const KIND_LABEL: Record<string, string> = { cart: 'Cart', peddler: 'Peddler', courier: 'Courier' };

/** "6 grain, 2 tools" from a stock (only what is there), or a dot. */
function stockText(stock: Readonly<Record<string, number>> | undefined): string {
  if (!stock) return '·';
  let out = '';
  for (const k in stock) if (stock[k] > 0) out += `${out ? ', ' : ''}${stock[k]} ${(GOOD_LABEL[k] ?? k).toLowerCase()}`;
  return out || '·';
}

function hours(min: number): string {
  return min >= 60 ? `${Math.floor(min / 60)} h ${String(Math.round(min % 60)).padStart(2, '0')}` : `${Math.round(min)} min`;
}

/**
 * The live Ledger: one Books tab per settlement, Caravans & Region, and the Chronicle & Web of
 * the town the player is in. Rebuilds a page only when its snapshot object or the tab changes.
 */
export class Ledger {
  private readonly root: HTMLElement;
  private readonly head: HTMLElement;
  private readonly goods: HTMLElement;
  private readonly money: HTMLElement;
  private readonly trade: HTMLElement;
  private readonly people: HTMLElement;
  private readonly jobs: HTMLElement;
  private readonly wants: HTMLElement;
  private last: LedgerSnapshot | null = null;
  private lastRealm: RealmSnapshot | null = null;
  private readonly cols: HTMLElement;
  private readonly region: HTMLElement;
  private readonly caravans: HTMLElement;
  private readonly audit: HTMLElement;
  private readonly relations: HTMLElement;
  private readonly times: HTMLElement;
  private readonly camps: HTMLElement;
  private readonly contracts: HTMLElement;
  private readonly chron: ChroniclePane;

  constructor(parent: HTMLElement) {
    const root = (this.root = el('div', 'dv-ledger', parent));
    const panel = el('div', 'dv-ledger-panel dv-plate', root);
    this.head = el('div', 'dv-ledger-head', panel);
    const tabs = el('div', 'dv-ledger-tabrow', panel);
    const cols = (this.cols = el('div', 'dv-ledger-cols', panel));
    const region = (this.region = el('div', 'dv-ledger-cols', panel));
    region.style.display = 'none';
    this.chron = new ChroniclePane(tabs, panel);
    const left = el('div', 'dv-ledger-col', cols);
    const right = el('div', 'dv-ledger-col is-wide', cols);
    el('div', 'dv-ledger-cap', left, 'STOREHOUSE');
    this.goods = el('table', 'dv-ledger-table', left);
    el('div', 'dv-ledger-cap', left, 'COIN');
    this.money = el('div', 'dv-ledger-money', left);
    el('div', 'dv-ledger-cap', left, 'TRADE');
    this.trade = el('div', 'dv-ledger-money', left);
    el('div', 'dv-ledger-cap', left, "CHIEF'S WANTS");
    this.wants = el('div', 'dv-ledger-wants', left);
    el('div', 'dv-ledger-cap', left, 'BUILD & REPAIR JOBS');
    this.jobs = el('div', 'dv-ledger-jobs', left);
    el('div', 'dv-ledger-cap', right, 'VILLAGERS');
    this.people = el('table', 'dv-ledger-table is-people', right);

    const wide = el('div', 'dv-ledger-col is-wide', region);
    const side = el('div', 'dv-ledger-col is-side', region);
    el('div', 'dv-ledger-cap', wide, 'CARAVANS');
    this.caravans = el('table', 'dv-ledger-table is-people', wide);
    el('div', 'dv-ledger-cap', wide, "THE REALM'S BOOKS");
    this.audit = el('div', 'dv-ledger-money', wide);
    el('div', 'dv-ledger-cap', wide, 'CONTRACTS ON THE NOTICE BOARDS');
    this.contracts = el('table', 'dv-ledger-contracts', wide);
    el('div', 'dv-ledger-cap', side, 'BETWEEN THE TOWNS');
    this.relations = el('div', 'dv-ledger-jobs', side);
    el('div', 'dv-ledger-cap', side, 'THE TIMES');
    this.times = el('div', 'dv-ledger-jobs', side);
    el('div', 'dv-ledger-cap', side, 'CAMPS IN THE WILDS');
    this.camps = el('div', 'dv-ledger-jobs', side);
  }

  update(h: VillageHudState, society?: SocietyHud | null): void {
    this.root.classList.toggle('is-on', h.ledgerOpen);
    const turned = society ? this.chron.update(society, h.ledgerTabs, this.cols, this.region, h.ledgerOpen) : false;
    if (!h.ledgerOpen || !h.ledger) return;
    if (!turned && h.ledger === this.last && h.realm === this.lastRealm) return;
    const L = (this.last = h.ledger), R = (this.lastRealm = h.realm);
    const kind = society ? this.chron.kind : 'books';

    // ---- head: whose pages these are, and whether those books balance
    const realmPage = kind === 'region' && !!R;
    const ok = realmPage ? R.balanced : L.goodsBalanced && L.coinBalanced;
    this.head.textContent = '';
    el('span', 'dv-ledger-title', this.head, realmPage ? 'THE REALM' : `${L.settlement.name.toUpperCase()} LEDGER`);
    el('span', 'dv-ledger-when', this.head, `Day ${L.day} · ${L.clock}`);
    el('span', `dv-ledger-ok${ok ? '' : ' is-bad'}`, this.head,
      ok ? (realmPage ? 'realm books balance ✓' : 'books balance ✓') : realmPage ? 'REALM BOOKS DO NOT BALANCE' : 'BOOKS DO NOT BALANCE');
    el('span', 'dv-ledger-close', this.head).innerHTML = '<span class="dv-key">L</span> close';

    if (kind === 'books') this.books(L, R);
    else if (kind === 'region' && R) this.realm(R);
  }

  private coin(into: HTMLElement, label: string, v: string, cls = ''): void {
    const r = el('div', `dv-ledger-coin ${cls}`, into);
    el('span', '', r, label);
    el('b', '', r, v);
  }

  /** One settlement's books. */
  private books(L: LedgerSnapshot, R: RealmSnapshot | null): void {
    // ---- goods
    this.goods.textContent = '';
    const gh = el('tr', '', this.goods);
    for (const t of ['', 'Stock', 'Made', 'Used', 'Banked']) el('th', '', gh, t);
    for (const g of L.goods) {
      const tr = el('tr', '', this.goods);
      cell(tr, GOOD_LABEL[g.good] ?? g.good, 'is-name');
      cell(tr, String(g.stock), g.stock <= g.reserve && g.reserve > 0 ? 'is-low' : '');
      cell(tr, g.producedToday ? `+${g.producedToday}` : '·', 'is-plus');
      cell(tr, g.consumedToday ? `−${g.consumedToday}` : '·', 'is-minus');
      cell(tr, g.surplus ? String(g.surplus) : '·', 'is-gold');
    }

    // ---- coin: what the town holds against what it was founded with and has traded since
    this.money.textContent = '';
    this.coin(this.money, 'Treasury', String(L.treasury));
    this.coin(this.money, 'Villager wallets', String(L.walletsTotal));
    this.coin(this.money, 'You', String(L.playerCoin), 'is-you');
    const net = L.coinNet === 0 ? '' : L.coinNet > 0 ? ` + ${L.coinNet}` : ` − ${-L.coinNet}`;
    this.coin(this.money, 'Total', `${L.coinTotal} of ${L.coinExpected}${net}`, L.coinBalanced ? 'is-total' : 'is-total is-bad');
    this.coin(this.money, 'Head tax', `${L.taxRate} / day`);

    // ---- trade: what the caravans carried in and out
    this.trade.textContent = '';
    const T = R ? R.settlements.find((s) => s.id === L.settlement.id)?.trade : undefined;
    if (!T) el('div', 'dv-ledger-coin is-none', this.trade, 'No caravan has called yet.');
    else {
      this.coin(this.trade, 'In today', stockText(T.importsToday));
      this.coin(this.trade, 'Out today', stockText(T.exportsToday));
      this.coin(this.trade, 'In, all told', stockText(T.importsTotal));
      this.coin(this.trade, 'Out, all told', stockText(T.exportsTotal));
      this.coin(this.trade, 'Earned · spent', `${T.earned} · ${T.spent}`);
      for (const t of T.tariffs) this.coin(this.trade, `Gate tariff on ${t.name}`, t.embargo ? 'embargo' : `${t.pct}%`);
      if (T.tariffIncome) this.coin(this.trade, 'Tariffs taken', String(T.tariffIncome));
    }

    // ---- wants
    this.wants.textContent = '';
    if (!L.wants.length) el('div', 'is-none', this.wants, 'Nothing wanted.');
    for (const w of L.wants.slice(0, 6)) el('div', `s${w.severity}`, this.wants, w.text);

    // ---- jobs
    this.jobs.textContent = '';
    if (!L.jobs.length) el('div', 'is-none', this.jobs, 'Every building is whole.');
    for (const j of L.jobs.slice(0, 6)) {
      const who = j.builders.length ? j.builders.join(', ') : 'waiting for a builder';
      el('div', '', this.jobs, `${j.mode === 'construct' ? 'Build' : 'Repair'} ${j.name} — ${j.missing} blocks · ${who}`);
    }

    // ---- villagers
    this.people.textContent = '';
    const ph = el('tr', '', this.people);
    for (const t of ['Name', 'Role', 'Doing', 'Where', 'Fed', 'Carrying', 'Coin']) el('th', '', ph, t);
    for (const v of L.villagers) {
      const tr = el('tr', '', this.people);
      cell(tr, v.name, 'is-name');
      cell(tr, ROLE_LABEL[v.role] ?? v.role, `is-role r-${v.role}`);
      const doing = cell(tr, v.action, 'is-doing');
      for (const f of v.flags) if (f !== 'embodied') el('span', 'dv-ledger-flag', doing, f);
      cell(tr, v.location, 'is-where');
      const fed = Math.max(0, Math.min(1, 1 - v.hunger / Math.max(1, v.hungerMax)));
      const bar = el('i', 'dv-ledger-fed', cell(tr, '', 'is-fed'));
      bar.style.setProperty('--f', fed.toFixed(2));
      if (fed < 0.34) bar.classList.add('is-low');
      cell(tr, v.carry || '·', 'is-carry');
      cell(tr, String(v.coin), 'is-gold');
    }
  }

  /** Caravans & Region: everything between the towns. Every section stands empty until the realm fills it. */
  private realm(R: RealmSnapshot): void {
    // ---- caravans
    this.caravans.textContent = '';
    const ch = el('tr', '', this.caravans);
    for (const t of ['Caravan', 'Of', 'Doing', 'Cargo', 'Load', 'Arrives', 'Trips', 'Purse']) el('th', '', ch, t);
    for (const c of R.caravans) {
      const tr = el('tr', '', this.caravans);
      cell(tr, c.name, 'is-name');
      cell(tr, `${KIND_LABEL[c.kind] ?? c.kind} · ${c.homeName}`, 'is-role');
      const away = c.phase === 'outbound' || c.phase === 'trading';
      const doing = cell(tr, `${PHASE_LABEL[c.phase] ?? c.phase}${c.phase === 'idle' ? '' : away ? ` · ${c.destName}` : ` · ${c.homeName}`}`, 'is-doing');
      if (c.blocked) el('span', 'dv-ledger-flag', doing, 'road blocked');
      const held = c.ambush ? R.ambushes.find((x) => x.id === c.ambush) : undefined;
      if (held) el('span', 'dv-ledger-flag', doing, `held up · ${held.campName}`);
      cell(tr, c.cargoText || '·', 'is-where is-cargo');
      cell(tr, `${c.lots} / ${c.slots}`, 'is-carry');
      cell(tr, c.etaMin > 0 ? hours(c.etaMin) : '·', 'is-carry');
      cell(tr, String(c.trips), 'is-carry');
      cell(tr, String(c.purse), 'is-gold');
    }
    if (!R.caravans.length) cell(el('tr', '', this.caravans), 'No caravan is chartered.', 'is-where');

    // ---- the realm's books: every coin, wherever it sits
    this.audit.textContent = '';
    for (const s of R.settlements) this.coin(this.audit, s.name, `${s.ledger.coinTotal}${s.balanced ? ' ✓' : ' ✗'}`, s.balanced ? '' : 'is-bad');
    const A = R.audit;
    this.coin(this.audit, A.coinLine, A.coinOk && A.goodsOk ? 'realm books balance ✓' : 'DO NOT BALANCE', A.coinOk && A.goodsOk ? 'is-total' : 'is-total is-bad');
    for (const g of A.goodsLines) if (!g.ok) this.coin(this.audit, `${GOOD_LABEL[g.good] ?? g.good} on the road`, `${g.held} held of ${g.out} sent`, 'is-bad');
    this.coin(this.audit, 'You are in', R.player.name, 'is-you');

    // ---- contracts: what is pinned to each town's board, and what the player has taken
    this.contracts.textContent = '';
    let listed = 0;
    for (const board of R.boards) {
      for (const k of board.contracts) {
        if (k.state !== 'open' && k.state !== 'accepted') continue;
        if (listed++ >= 6) break;
        const c = ledgerContract(k), tr = el('tr', '', this.contracts);
        cell(tr, c.title);
        cell(tr, `${c.board}'s board`, 'is-dim');
        cell(tr, c.reward, 'is-num');
        cell(tr, `${c.left} left`, 'is-num is-dim');
        cell(tr, c.mark, 'is-mark');
      }
    }
    if (!listed) cell(el('tr', '', this.contracts), 'No contract is posted.', 'is-dim');

    // ---- relations: the stance, what each gate charges the other town's carts, any embargo or debt
    this.relations.textContent = '';
    for (const r of R.relations) {
      el('div', `is-${r.stance}`, this.relations, `${r.names[0]} & ${r.names[1]} — ${r.stance} (${r.regard > 0 ? '+' : ''}${r.regard})`);
      el('div', '', this.relations, `Tariffs: ${gateLine(r)}`);
      const shut = embargoLine(r), debt = debtLine(r);
      if (shut) el('div', 'is-tense', this.relations, shut);
      if (debt) el('div', '', this.relations, debt);
      const last = r.incidents[r.incidents.length - 1];
      if (last) el('div', 'is-none', this.relations, `Day ${last.day}: ${last.text}`);
    }
    if (!R.relations.length) el('div', 'is-none', this.relations, 'No town has dealings with another yet.');

    // ---- the times: a Famine or a Feast, and how long it has to run
    this.times.textContent = '';
    for (const m of R.macro) el('div', m.kind === 'famine' ? 'is-famine' : 'is-feast', this.times, macroLine(m));
    if (!R.macro.length) el('div', 'is-none', this.times, 'Quiet times.');

    // ---- camps
    this.camps.textContent = '';
    for (const c of R.camps) {
      el('div', c.cleared ? 'is-none' : '', this.camps, c.cleared
        ? `${c.name} — cleared${c.regroupInDays > 0 ? ` · regroups in ${c.regroupInDays} day${c.regroupInDays === 1 ? '' : 's'}` : ''}`
        : `${c.name} — strength ${c.strength} of ${c.cap}${c.stashCoin ? ` · ${c.stashCoin} coin in its stash` : ''}`);
    }
    if (!R.camps.length) el('div', 'is-none', this.camps, 'No camp is known.');
    for (const r of R.roads) el('div', 'is-none', this.camps, `${r.name}: ${Math.round(r.length)} voxels`);
  }
}

export class PerfPlate {
  private readonly root: HTMLElement;
  private timer = 0;

  constructor(parent: HTMLElement) {
    this.root = el('div', 'dv-perf dv-plate', parent);
  }

  update(dt: number, perf: VillagePerf | null, on: boolean): void {
    this.root.classList.toggle('is-on', on && !!perf);
    if (!on || !perf) return;
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = 0.25;
    this.root.textContent =
      `${perf.fps.toFixed(0)} fps · ${perf.frameMs.toFixed(1)} ms\n` +
      `draws ${perf.drawCalls} · tris ${(perf.triangles / 1000).toFixed(0)}k\n` +
      `sim ${perf.simMs.toFixed(2)} · path ${perf.pathMs.toFixed(2)} · npc ${perf.npcMs.toFixed(2)} ms\n` +
      `villagers ${perf.villagers} · path queue ${perf.pathQueue}`;
  }
}
