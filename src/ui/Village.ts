/**
 * Village HUD widgets — pure views over `ctx.village.hud` (VillageHudState):
 *   VillagePlate   top-left: day + clock + speed, coin purse, alarm, the Chief's top wants
 *   PromptPlate    under the crosshair: "[E] Talk to Chief Wen"
 *   JobTracker     left, under the plate: the job the player holds + what to do next
 *   JobBoard       centre panel opened with E at the Chief / Needs Board (keys 1-5)
 *   Ledger         the live Village Ledger (L)
 *   PerfPlate      ?perf=1 readout
 * Every widget diffs its text before touching the DOM.
 */
import type { LedgerSnapshot } from '../sim/types';
import type { VillageHudState, VillagePerf } from '../types';
import type { SocietyHud } from '../societyTypes';
import { ChroniclePane } from './Society';
import { el } from './dom';
import { alarmWord, skipHint } from './alarmText';

function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

const SPEED_LABEL = (s: number): string => (s <= 0 ? 'PAUSED' : s === 1 ? '' : `×${s}`);

export class VillagePlate {
  private readonly root: HTMLElement;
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
    const key = h.wants.map((w) => w.severity + w.text).join('|');
    if (key !== this.wantsKey) {
      this.wantsKey = key;
      this.wants.textContent = '';
      if (!h.wants.length) el('div', 'dv-vil-want is-none', this.wants, 'The village wants for nothing.');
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
  private key = '';

  constructor(parent: HTMLElement) {
    const root = (this.root = el('div', 'dv-board', parent));
    const panel = el('div', 'dv-board-panel dv-plate', root);
    this.title = el('div', 'dv-board-title', panel);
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
    const key = b.options.map((o) => `${o.key}${o.title}${o.detail}${o.pay}${o.wanted}${o.active}${o.tag ?? ''}`).join('|');
    if (key === this.key) return;
    this.key = key;
    this.list.textContent = '';
    for (const o of b.options) {
      const row = el('div', `dv-board-row${o.active ? ' is-active' : ''}${o.wanted ? ' is-wanted' : ''}`, this.list);
      el('span', 'dv-board-key', row, o.key);
      const mid = el('div', 'dv-board-mid', row);
      const t = el('div', 'dv-board-name', mid, o.title);
      if (o.tag) el('span', `dv-board-tag${o.active ? '' : ' is-locked'}`, t, o.tag);
      else if (o.active) el('span', 'dv-board-tag', t, 'YOUR JOB');
      if (o.wanted) el('span', 'dv-board-tag is-wanted', t, 'WANTED ×1.5');
      el('div', 'dv-board-detail', mid, o.detail);
      el('div', 'dv-board-pay', row, o.pay);
    }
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

/** The live Village Ledger. Rebuilds its tables only when the snapshot object changes. */
export class Ledger {
  private readonly root: HTMLElement;
  private readonly head: HTMLElement;
  private readonly goods: HTMLElement;
  private readonly money: HTMLElement;
  private readonly people: HTMLElement;
  private readonly jobs: HTMLElement;
  private readonly wants: HTMLElement;
  private last: LedgerSnapshot | null = null;
  private readonly cols: HTMLElement;
  private readonly chron: ChroniclePane;

  constructor(parent: HTMLElement) {
    const root = (this.root = el('div', 'dv-ledger', parent));
    const panel = el('div', 'dv-ledger-panel dv-plate', root);
    this.head = el('div', 'dv-ledger-head', panel);
    const tabs = el('div', 'dv-ledger-tabrow', panel);
    const cols = (this.cols = el('div', 'dv-ledger-cols', panel));
    this.chron = new ChroniclePane(tabs, panel);
    const left = el('div', 'dv-ledger-col', cols);
    const right = el('div', 'dv-ledger-col is-wide', cols);
    el('div', 'dv-ledger-cap', left, 'STOREHOUSE');
    this.goods = el('table', 'dv-ledger-table', left);
    el('div', 'dv-ledger-cap', left, 'COIN');
    this.money = el('div', 'dv-ledger-money', left);
    el('div', 'dv-ledger-cap', left, "CHIEF'S WANTS");
    this.wants = el('div', 'dv-ledger-wants', left);
    el('div', 'dv-ledger-cap', left, 'BUILD & REPAIR JOBS');
    this.jobs = el('div', 'dv-ledger-jobs', left);
    el('div', 'dv-ledger-cap', right, 'VILLAGERS');
    this.people = el('table', 'dv-ledger-table is-people', right);
  }

  update(h: VillageHudState, society?: SocietyHud | null): void {
    this.root.classList.toggle('is-on', h.ledgerOpen);
    if (society) this.chron.update(society, this.cols, h.ledgerOpen);
    if (!h.ledgerOpen || !h.ledger || h.ledger === this.last) return;
    const L = (this.last = h.ledger);

    this.head.textContent = '';
    el('span', 'dv-ledger-title', this.head, 'VILLAGE LEDGER');
    el('span', 'dv-ledger-when', this.head, `Day ${L.day} · ${L.clock}`);
    el('span', `dv-ledger-ok${L.goodsBalanced && L.coinTotal === L.coinExpected ? '' : ' is-bad'}`, this.head,
      L.goodsBalanced && L.coinTotal === L.coinExpected ? 'books balance ✓' : 'BOOKS DO NOT BALANCE');
    el('span', 'dv-ledger-close', this.head).innerHTML = '<span class="dv-key">L</span> close';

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

    // ---- coin
    this.money.textContent = '';
    const coin = (label: string, v: string, cls = '') => {
      const r = el('div', `dv-ledger-coin ${cls}`, this.money);
      el('span', '', r, label);
      el('b', '', r, v);
    };
    coin('Treasury', String(L.treasury));
    coin('Villager wallets', String(L.walletsTotal));
    coin('You', String(L.playerCoin), 'is-you');
    coin('Total', `${L.coinTotal} of ${L.coinExpected}`, L.coinTotal === L.coinExpected ? 'is-total' : 'is-total is-bad');
    coin('Head tax', `${L.taxRate} / day`);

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
