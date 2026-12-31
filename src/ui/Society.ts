/**
 * HUD widgets for the social layer: speech bubbles over heads, the Lego conversation panel, the
 * law plate (WANTED / the cell / court), the Chronicle & Web tab of the Ledger, and the Chief's Desk.
 *
 * Everything here only reads `SocietyHud` view models; clicks go back through `hud.dispatch`.
 * All text is set with textContent (villager lines are generated, never trusted as HTML).
 */
import type { Vector3 } from 'three';
import * as THREE from 'three';
import type { Block, Composer, EscalateMove, FlatterTarget, FlatterTone, MockTarget, OfferWhat, Part, RequestWhat, Suggestion } from '../social';
import type { Bubble, ChronicleFilter, SocietyHud, TalkLine } from '../societyTypes';
import type { GameContext, LedgerTab } from '../types';
import { el } from './dom';
import { NEAR_DEPTH, projectPoint } from './project';

// ============================================================================ speech bubbles

interface BubbleNode {
  node: HTMLElement;
  name: HTMLElement;
  text: HTMLElement;
  id: number;
  /** The line as last drawn. */
  said: string;
  shown: boolean;
  /** Laid-out size of the text as last set (before the distance scale). */
  w: number;
  h: number;
}

export class Bubbles {
  private readonly root: HTMLElement;
  private readonly pool: BubbleNode[] = [];
  private readonly v: Vector3 = new THREE.Vector3();
  private readonly placed: { x: number; y: number; w: number; h: number }[] = [];
  private width = 1280;
  private height = 720;
  private k = 1;

  constructor(parent: HTMLElement, private readonly ctx: GameContext) {
    this.root = el('div', 'dv-bubbles', parent);
    for (let i = 0; i < 6; i++) {
      const node = el('div', 'dv-bubble', this.root);
      const name = el('b', '', node);
      const text = el('span', '', node);
      this.pool.push({ node, name, text, id: -1, said: '', shown: false, w: 0, h: 0 });
    }
  }

  setViewport(w: number, h: number, k: number): void {
    this.width = w;
    this.height = h;
    this.k = k;
  }

  update(bubbles: Bubble[]): void {
    const camera = this.ctx.camera, v = this.v, placed = this.placed;
    if (bubbles.length > 0) {
      this.ctx.voxel.aimView();
      camera.updateMatrixWorld();
    }
    placed.length = 0;
    for (let i = 0; i < this.pool.length; i++) {
      const slot = this.pool[i], b = bubbles[i];
      let show = false;
      if (b && !b.hidden) {
        const depth = projectPoint(camera, b.x, b.y, b.z, v);
        if (depth > NEAR_DEPTH) {
          if (Number.isFinite(v.x + v.y) && Math.abs(v.x) < 1 && Math.abs(v.y) < 1) {
            show = true;
            // A standing bubble can be given a new line (a carter hailed again): redraw on either change.
            if (slot.id !== b.id || slot.said !== b.text) {
              slot.id = b.id;
              slot.said = b.text;
              slot.name.textContent = b.name;
              slot.text.textContent = b.text;
              slot.node.className = `dv-bubble is-${b.tone}`;
              slot.w = slot.node.offsetWidth;
              slot.h = slot.node.offsetHeight;
            }
            const s = Math.max(0.62, Math.min(1.05, 11 / (depth + 5) + 0.42)) * this.k;
            const w = slot.w * s, h = slot.h * s + 8;
            const x = Math.max(w / 2 + 6, Math.min(this.width - w / 2 - 6, this.width * 0.5 * (1 + v.x)));
            let y = Math.max(h + 4, this.height * 0.5 * (1 - v.y));
            // Two heads close together on screen: the later line rides above the earlier one.
            for (let pass = 0; pass < placed.length; pass++) {
              for (const r of placed) {
                if (Math.abs(r.x - x) < (r.w + w) / 2 + 4 && y > r.y - r.h && y - h < r.y) y = r.y - r.h;
              }
            }
            placed.push({ x, y, w, h });
            const fade = Math.min(1, b.left / 0.4, (b.life - b.left) / 0.18);
            slot.node.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) translate(-50%,-100%) scale(${s.toFixed(3)})`;
            slot.node.style.opacity = Math.max(0, fade).toFixed(2);
          }
        }
      }
      if (show !== slot.shown) {
        slot.shown = show;
        slot.node.style.visibility = show ? 'visible' : 'hidden';
        if (!show) slot.id = -1;
      }
    }
  }
}

// ============================================================================ the law

export class LawPlateView {
  private readonly root: HTMLElement;
  private readonly title: HTMLElement;
  private readonly lines: HTMLElement;
  private key = '';

  constructor(parent: HTMLElement) {
    this.root = el('div', 'dv-law dv-plate', parent);
    this.title = el('div', 'dv-law-title', this.root);
    this.lines = el('div', 'dv-law-lines', this.root);
  }

  update(h: SocietyHud, hidden: boolean): void {
    const law = hidden ? null : h.law;
    const key = law ? `${law.tone}|${law.title}|${law.lines.join('|')}` : '';
    if (key === this.key) return;
    this.key = key;
    this.root.className = `dv-law dv-plate${law ? ` is-on is-${law.tone}` : ''}`;
    if (!law) return;
    this.title.textContent = law.title;
    this.lines.textContent = '';
    for (const l of law.lines) keyed(el('div', '', this.lines), l);
  }
}

/** "[P] Pay the fine" -> a gold key cap followed by text. */
function keyed(node: HTMLElement, text: string): void {
  const re = /\[([^\]]{1,6})\]/g;
  let last = 0, m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) node.appendChild(document.createTextNode(text.slice(last, m.index)));
    el('span', 'dv-keycap', node, m[1]);
    last = m.index + m[0].length;
  }
  if (last < text.length) node.appendChild(document.createTextNode(text.slice(last)));
}

// ============================================================================ the conversation

type Verb = Block['verb'];
const VERBS: { verb: Verb; label: string }[] = [
  { verb: 'ask_about', label: 'Ask about' }, { verb: 'tell_about', label: 'Tell about' }, { verb: 'flatter', label: 'Flatter' },
  { verb: 'escalate', label: 'Escalate' }, { verb: 'mock', label: 'Mock' }, { verb: 'request', label: 'Request' },
  { verb: 'offer', label: 'Offer' }, { verb: 'report', label: 'Report' },
];
const FLATTER: Record<FlatterTarget, string> = { skill: 'Their skill', looks: 'Their looks', wit: 'Their wit', honor: 'Their honor', craft: 'Their craft' };
const TONES: Record<FlatterTone, string> = { subtle: 'Subtle', poetic: 'Poetic', bold: 'Bold' };
const MOVES: Record<EscalateMove, string> = { touch: 'A touch on the arm', hug: 'Embrace', kiss: 'Kiss', confess: 'Confess your heart' };
const MOCKS: Record<MockTarget, string> = { weakness: 'Their weakness', defeat: 'A defeat', greed: 'Their greed', cowardice: 'Their cowardice', lineage: 'Their lineage' };
const REQUESTS: Record<RequestWhat, string> = { favor: 'A favor', coin: 'A loan of coin', duel: 'A duel - here and now', marriage: 'Their hand in marriage' };
const OFFERS: Record<OfferWhat, string> = { gift: 'A gift', coins: 'Coin', thanks: 'Thanks', apology: 'An apology' };
const ASPECTS: { id: 'general' | 'where' | 'like' | 'to_you'; label: string }[] = [
  { id: 'general', label: 'What about them?' }, { id: 'where', label: 'Where are they?' }, { id: 'like', label: 'What are they like?' }, { id: 'to_you', label: 'What are they to you?' },
];
const STANCE_TONE: Record<string, string> = { hostile: 'bad', wary: 'bad', neutral: 'neutral', friendly: 'good', devoted: 'good' };

export class TalkPanel {
  private readonly root: HTMLElement;
  private readonly head: HTMLElement;
  private readonly ear: HTMLElement;
  private readonly log: HTMLElement;
  private readonly chips: HTMLElement;
  private readonly quick: HTMLElement;
  private readonly verbs: HTMLElement;
  private readonly options: HTMLElement;
  private readonly actions: HTMLElement;
  private serial = -1;
  private wasOpen = false;
  private hud: SocietyHud | null = null;
  // local composer state
  private verb: Verb = 'ask_about';
  private aspect: 'general' | 'where' | 'like' | 'to_you' = 'general';
  private tone: FlatterTone = 'subtle';
  private amount = 5;
  private all = false;
  private leverage = -1;

  constructor(parent: HTMLElement) {
    const root = (this.root = el('div', 'dv-talk', parent));
    const panel = el('div', 'dv-talk-panel dv-plate', root);
    this.head = el('div', 'dv-talk-head', panel);
    this.ear = el('div', 'dv-talk-ear', panel);
    const body = el('div', 'dv-talk-body', panel);
    const left = el('div', 'dv-talk-left', body);
    this.log = el('div', 'dv-talk-log', left);
    this.chips = el('div', 'dv-talk-follow', left);
    el('div', 'dv-talk-cap', left, 'QUICK REPLIES');
    this.quick = el('div', 'dv-talk-quick', left);
    el('div', 'dv-talk-cap', left, 'COMPOSE');
    this.verbs = el('div', 'dv-talk-verbs', left);
    this.options = el('div', 'dv-talk-options', left);
    const right = el('div', 'dv-talk-right', body);
    this.actions = right;
    // Clicks inside the panel must never reach the game canvas (which would re-lock the pointer).
    for (const type of ['mousedown', 'mouseup', 'click', 'wheel', 'contextmenu']) root.addEventListener(type, (e) => e.stopPropagation());
  }

  private send(block: Block): void {
    this.hud?.dispatch({ type: 'say', block });
  }

  private chip(parent: HTMLElement, label: string, onClick: () => void, opts: { cls?: string; title?: string; disabled?: boolean } = {}): HTMLButtonElement {
    const b = el('button', `dv-chip${opts.cls ? ` ${opts.cls}` : ''}`, parent, label);
    b.type = 'button';
    if (opts.title) b.title = opts.title;
    if (opts.disabled) b.disabled = true;
    else b.addEventListener('click', (e) => {
      e.stopPropagation();
      onClick();
    });
    return b;
  }

  update(h: SocietyHud): void {
    this.hud = h;
    const T = h.talk;
    if (T.open !== this.wasOpen) {
      this.wasOpen = T.open;
      this.root.classList.toggle('is-on', T.open);
      // The clock is held while you talk: street bubbles would only show through the panel.
      document.body.classList.toggle('is-talking', T.open);
      if (T.open) {
        this.verb = 'ask_about';
        this.all = false;
        this.leverage = -1;
      }
      this.serial = -1;
    }
    if (!T.open || T.serial === this.serial) return;
    this.serial = T.serial;
    this.render();
  }

  private render(): void {
    const h = this.hud;
    if (!h) return;
    const T = h.talk;

    // ---- header
    this.head.textContent = '';
    el('span', 'dv-talk-name', this.head, T.name);
    el('span', 'dv-talk-role', this.head, T.role);
    el('span', `dv-talk-stance is-${STANCE_TONE[T.stance] ?? 'neutral'}`, this.head, T.stance.toUpperCase());
    el('span', 'dv-talk-doing', this.head, T.doing);
    this.chip(this.head, 'Close  ·  Esc', () => h.dispatch({ type: 'closeTalk' }), { cls: 'is-close' });

    // ---- earshot
    this.ear.textContent = '';
    const who = T.private ? 'Drawn aside - nobody else can hear.' : T.earshot.length ? `Within earshot: ${T.earshot.join(', ')}` : 'Within earshot: nobody. You are alone.';
    el('span', `dv-talk-earshot${T.private ? ' is-private' : T.earshot.length ? ' is-heard' : ''}`, this.ear, who);
    this.chip(this.ear, T.private ? '✓ Pull aside (private)' : 'Pull aside (private)', () => h.dispatch({ type: 'private', on: !T.private }),
      { cls: T.private ? 'is-on' : '', title: 'Speak where no one overhears: nothing you say here spreads by itself' });
    el('span', 'dv-talk-coin', this.ear, `Your purse: ${T.coin} coin`);

    // ---- log
    this.log.textContent = '';
    if (T.log.length === 0) el('div', 'dv-talk-line is-note', this.log, `${T.name} turns to you. Pick a quick reply, or build a sentence below.`);
    for (const line of T.log) this.line(line, T.name);
    this.log.scrollTop = this.log.scrollHeight;

    // ---- follow-ups
    this.chips.textContent = '';
    if (T.followUps.length) {
      el('span', 'dv-talk-fcap', this.chips, 'Follow up:');
      for (const s of T.followUps.slice(0, 6)) {
        // "Why?" asks for the reason on record behind what was just said: it stands out from the other follow-ups.
        const why = s.block.verb === 'ask_about' && s.block.topic.t === 'why';
        this.chip(this.chips, s.label, () => this.send(s.block), { cls: why ? 'is-follow is-why' : 'is-follow', title: s.hint });
      }
    }

    // ---- quick replies
    this.quick.textContent = '';
    T.quick.forEach((s: Suggestion, i: number) => {
      const b = this.chip(this.quick, '', () => this.send(s.block), { cls: 'is-quick', title: s.hint });
      el('span', 'dv-keycap', b, String(i + 1));
      el('span', '', b, s.label);
      if (s.hint) el('i', '', b, s.hint);
    });

    // ---- composer
    this.verbs.textContent = '';
    for (const v of VERBS) {
      this.chip(this.verbs, v.label, () => {
        this.verb = v.verb;
        this.render();
      }, { cls: `is-verb${this.verb === v.verb ? ' is-on' : ''}` });
    }
    this.options.textContent = '';
    if (T.composer) this.compose(T.composer, T.private);

    // ---- actions
    this.actions.textContent = '';
    if (T.actions.length) el('div', 'dv-talk-cap', this.actions, 'BUSINESS');
    for (const a of T.actions) {
      const b = this.chip(this.actions, '', () => h.dispatch({ type: 'action', id: a.id }), { cls: `is-action${a.tone ? ` is-${a.tone}` : ''}`, disabled: !a.enabled });
      el('b', '', b, a.label);
      el('i', '', b, a.detail);
    }
    if (!T.actions.length) el('div', 'dv-talk-none', this.actions, 'No business with them just now. Talk is free.');
  }

  private line(line: TalkLine, name: string): void {
    const row = el('div', `dv-talk-line is-${line.who}`, this.log);
    if (line.who !== 'note') el('b', '', row, line.who === 'you' ? 'You' : name.split(' ').slice(-1)[0]);
    const body = el('span', 'dv-talk-said', row);
    for (const p of line.parts) this.part(body, p, line.who === 'them');
    for (const b of line.badges) el('em', `dv-badge is-${b.tone}`, row, b.label);
  }

  private part(parent: HTMLElement, p: Part, clickable: boolean): void {
    if (p.t === 'text' || !clickable) {
      parent.appendChild(document.createTextNode(p.text));
      return;
    }
    const a = el('button', `dv-talk-part is-${p.t}`, parent, p.text);
    a.type = 'button';
    a.title = 'Ask more about this';
    a.addEventListener('click', (e) => {
      e.stopPropagation();
      this.hud?.dispatch({ type: 'follow', part: p });
    });
  }

  private row(label: string): HTMLElement {
    const r = el('div', 'dv-talk-row', this.options);
    el('span', 'dv-talk-rowcap', r, label);
    return el('div', 'dv-talk-rowchips', r);
  }

  private none(text: string): void {
    el('div', 'dv-talk-none', this.options, text);
  }

  private compose(C: Composer, priv: boolean): void {
    const rerender = () => this.render();
    switch (this.verb) {
      case 'ask_about': {
        const a = this.row('Topic');
        this.chip(a, 'Yourself', () => this.send({ verb: 'ask_about', topic: { t: 'self' } }));
        this.chip(a, 'What you need', () => this.send({ verb: 'ask_about', topic: { t: 'need' } }));
        this.chip(a, 'Any rumors?', () => this.send({ verb: 'ask_about', topic: { t: 'rumor' } }));
        const asp = this.row('About a person');
        for (const x of ASPECTS) this.chip(asp, x.label, () => { this.aspect = x.id; rerender(); }, { cls: `is-toggle${this.aspect === x.id ? ' is-on' : ''}` });
        const ppl = this.row('Who');
        const people = this.all ? C.askPeople.map((o) => ({ ...o, why: '' })) : C.relevantPeople;
        for (const o of people) this.chip(ppl, o.label, () => this.send({ verb: 'ask_about', topic: { t: 'person', id: o.value, aspect: this.aspect } }), { title: o.why });
        this.chip(ppl, this.all ? 'Fewer…' : 'All villagers…', () => { this.all = !this.all; rerender(); }, { cls: 'is-more' });
        const plc = this.row('Where');
        const places = this.all ? C.askPlaces.map((o) => ({ ...o, why: '' })) : C.relevantPlaces;
        for (const o of places) this.chip(plc, o.label, () => this.send({ verb: 'ask_about', topic: { t: 'place', id: o.value } }), { title: o.why });
        if (C.askFacts.length) {
          const f = this.row('What you heard');
          for (const o of C.askFacts.slice(0, this.all ? 14 : 5)) this.chip(f, o.label, () => this.send({ verb: 'ask_about', topic: { t: 'fact', id: o.value } }), { cls: 'is-fact' });
        }
        break;
      }
      case 'tell_about': {
        if (C.tellFacts.length) {
          const f = this.row('What you know');
          for (const o of C.tellFacts.slice(0, this.all ? 16 : 6)) this.chip(f, o.label, () => this.send({ verb: 'tell_about', factId: o.value }), { cls: 'is-fact' });
          if (C.tellFacts.length > 6) this.chip(f, this.all ? 'Fewer…' : `All ${C.tellFacts.length}…`, () => { this.all = !this.all; rerender(); }, { cls: 'is-more' });
        } else this.none('You know nothing worth telling yet. Ask around, or watch what people do.');
        if (C.claims.length) {
          const c = this.row('Invent (a lie)');
          for (const o of C.claims.slice(0, this.all ? 12 : 5)) this.chip(c, o.label, () => this.send({ verb: 'tell_about', claim: o.value }), { cls: 'is-lie', title: 'A lie: believed or caught on its merits' });
        }
        break;
      }
      case 'flatter': {
        const t = this.row('Tone');
        for (const tone of C.flatterTones) this.chip(t, TONES[tone], () => { this.tone = tone; rerender(); }, { cls: `is-toggle${this.tone === tone ? ' is-on' : ''}` });
        const a = this.row('Praise');
        for (const target of C.flatterTargets) this.chip(a, FLATTER[target], () => this.send({ verb: 'flatter', target, tone: this.tone }));
        break;
      }
      case 'escalate': {
        if (!C.moves.length) return this.none('Nothing to escalate.');
        const a = this.row('Move');
        for (const move of C.moves) this.chip(a, MOVES[move], () => this.send({ verb: 'escalate', move }), { cls: 'is-warm' });
        break;
      }
      case 'mock': {
        const a = this.row(priv ? 'Mock, in private' : 'Mock, in front of everyone');
        for (const target of C.mockTargets) this.chip(a, MOCKS[target], () => this.send({ verb: 'mock', target, publicly: !priv }), { cls: 'is-lie' });
        break;
      }
      case 'request': {
        const a = this.row('Ask for');
        for (const what of C.requests) {
          this.chip(a, REQUESTS[what], () => this.send(this.leverage >= 0 ? { verb: 'request', what, leverageFactId: this.leverage } : { verb: 'request', what }), { cls: what === 'duel' ? 'is-lie' : '' });
        }
        if (C.leverage.length) {
          const l = this.row('Leverage');
          this.chip(l, 'None', () => { this.leverage = -1; rerender(); }, { cls: `is-toggle${this.leverage < 0 ? ' is-on' : ''}` });
          for (const o of C.leverage.slice(0, 5)) this.chip(l, o.label, () => { this.leverage = o.value; rerender(); }, { cls: `is-toggle is-fact${this.leverage === o.value ? ' is-on' : ''}`, title: 'Hold this over them' });
        }
        break;
      }
      case 'offer': {
        const amt = this.row('Coin');
        for (const n of [2, 5, 10, 20]) this.chip(amt, `${n}`, () => { this.amount = n; rerender(); }, { cls: `is-toggle${this.amount === n ? ' is-on' : ''}` });
        const a = this.row('Offer');
        for (const what of C.offers) {
          const label = what === 'coins' ? `${this.amount} coin` : what === 'gift' ? `A gift (${this.amount} coin's worth)` : OFFERS[what];
          this.chip(a, label, () => this.send(what === 'coins' || what === 'gift' ? { verb: 'offer', what, amount: this.amount } : { verb: 'offer', what }), { cls: 'is-warm' });
        }
        break;
      }
      case 'report': {
        if (!C.reportFacts.length) return this.none('You have nothing to report. A report needs something you saw, or were told.');
        const a = this.row('Report a crime');
        for (const o of C.reportFacts.slice(0, 8)) this.chip(a, o.label, () => this.send({ verb: 'report', factId: o.value }), { cls: 'is-fact', title: 'Guards and the Chief act on reports; others carry them' });
        break;
      }
    }
  }
}

// ============================================================================ Chronicle & Web

const FILTER_NAMES: Record<ChronicleFilter, string> = { drama: 'Drama', you: 'Involving you', all: 'Everything' };

/** The Ledger's tab strip and its Chronicle & Web page. Key-driven (the pointer stays locked): ←/→ tab, ↑/↓ filter. */
export class ChroniclePane {
  readonly tabs: HTMLElement;
  readonly root: HTMLElement;
  private readonly filters: HTMLElement;
  private readonly lines: HTMLElement;
  private readonly bonds: HTMLElement;
  private readonly rumors: HTMLElement;
  private readonly regard: HTMLElement;
  private readonly seat: HTMLElement;
  private readonly court: HTMLElement;
  private last: unknown = null;
  private tab = -1;
  private list: readonly LedgerTab[] | null = null;
  /** What the open tab shows. */
  kind: LedgerTab['kind'] = 'books';

  constructor(tabsParent: HTMLElement, parent: HTMLElement) {
    this.tabs = el('div', 'dv-ledger-tabs', tabsParent);
    const root = (this.root = el('div', 'dv-chron', parent));
    const left = el('div', 'dv-chron-main', root);
    this.filters = el('div', 'dv-chron-filters', left);
    this.lines = el('div', 'dv-chron-lines', left);
    const mid = el('div', 'dv-chron-col', root);
    el('div', 'dv-ledger-cap', mid, 'THE WEB · BONDS & FEUDS');
    this.bonds = el('div', 'dv-chron-list', mid);
    el('div', 'dv-ledger-cap', mid, 'WHAT YOU HAVE HEARD');
    this.rumors = el('div', 'dv-chron-list', mid);
    const right = el('div', 'dv-chron-col', root);
    el('div', 'dv-ledger-cap', right, "THE CHIEF'S SEAT");
    this.seat = el('div', 'dv-chron-list', right);
    el('div', 'dv-ledger-cap', right, 'COURT & CELL');
    this.court = el('div', 'dv-chron-list', right);
    el('div', 'dv-ledger-cap', right, 'HOW THEY SEE YOU');
    this.regard = el('div', 'dv-chron-regard', right);
  }

  /** Draws the tabs and shows the page of the open one. Returns true when the tab changed. */
  update(h: SocietyHud, tabList: readonly LedgerTab[], cols: HTMLElement, region: HTMLElement, open: boolean): boolean {
    if (!open) return false;
    let changed = false;
    if (h.ledgerTab !== this.tab || tabList !== this.list) {
      changed = true;
      this.tab = h.ledgerTab;
      this.list = tabList;
      this.kind = tabList[this.tab]?.kind ?? 'books';
      this.tabs.textContent = '';
      for (let i = 0; i < tabList.length; i++) el('span', `dv-ledger-tab${this.tab === i ? ' is-on' : ''}`, this.tabs, tabList[i].label);
      keyed(el('span', 'dv-ledger-tabhint', this.tabs), '[←][→] switch');
      cols.style.display = this.kind === 'books' ? '' : 'none';
      region.style.display = this.kind === 'region' ? '' : 'none';
      this.root.classList.toggle('is-on', this.kind === 'chronicle');
      this.last = null;
    }
    const C = h.chronicle;
    if (this.kind !== 'chronicle' || !C || C === this.last) return changed;
    this.last = C;

    this.filters.textContent = '';
    for (const f of ['drama', 'you', 'all'] as ChronicleFilter[]) el('span', `dv-chron-filter${C.filter === f ? ' is-on' : ''}`, this.filters, FILTER_NAMES[f]);
    keyed(el('span', 'dv-ledger-tabhint', this.filters), `[↑][↓] filter · ${C.lines.length} of ${C.total} entries`);

    this.lines.textContent = '';
    if (!C.lines.length) el('div', 'is-none', this.lines, 'Nothing yet. Give the town a day: someone will fall in love, or out.');
    for (const l of C.lines) {
      const row = el('div', `dv-chron-line is-${l.tone}`, this.lines);
      el('span', 'dv-chron-when', row, l.when);
      el('span', 'dv-chron-card', row, l.card);
      const t = el('span', 'dv-chron-text', row, l.text);
      for (const b of l.badges.slice(0, 3)) el('em', 'dv-badge is-neutral', t, b);
    }

    const list = (node: HTMLElement, rows: { text: string; cls?: string }[], empty: string) => {
      node.textContent = '';
      if (!rows.length) el('div', 'is-none', node, empty);
      for (const r of rows) el('div', r.cls ?? '', node, r.text);
    };
    list(this.bonds, C.bonds.map((b) => ({ text: b.text, cls: `is-${b.tone}` })), 'No strong bonds yet.');
    list(this.rumors, C.rumors.map((r) => ({ text: r.text, cls: r.doubted ? 'is-doubted' : '' })), 'You have heard nothing. Ask people about each other.');
    list(this.seat, C.seat.map((t) => ({ text: t })), '');
    list(this.court, C.court.map((t) => ({ text: t })), 'No cases. Nobody is held.');

    this.regard.textContent = '';
    for (const r of C.regard) {
      const row = el('div', 'dv-chron-reg', this.regard);
      el('span', 'is-name', row, r.name);
      el('span', `dv-talk-stance is-${STANCE_TONE[r.stance] ?? 'neutral'}`, row, r.stance);
      el('span', 'is-num', row, `trust ${r.trust} · respect ${r.respect}`);
      el('span', `is-vote${r.backsYou ? ' is-yes' : ''}`, row, r.backsYou ? 'backs you' : '');
    }
    return changed;
  }
}

// ============================================================================ the Chief's Desk

export class DeskPanel {
  private readonly root: HTMLElement;
  private readonly title: HTMLElement;
  private readonly sub: HTMLElement;
  private readonly tabs: HTMLElement;
  private readonly body: HTMLElement;
  private readonly foot: HTMLElement;
  private serial = -1;
  private wasOpen = false;
  private scroll = 0;

  constructor(parent: HTMLElement) {
    const root = (this.root = el('div', 'dv-desk', parent));
    const panel = el('div', 'dv-desk-panel dv-plate', root);
    this.title = el('div', 'dv-board-title', panel);
    this.sub = el('div', 'dv-board-sub', panel);
    this.tabs = el('div', 'dv-desk-tabs', panel);
    this.body = el('div', 'dv-desk-body', panel);
    this.foot = el('div', 'dv-desk-foot', panel);
    for (const type of ['mousedown', 'mouseup', 'click', 'wheel', 'contextmenu']) root.addEventListener(type, (e) => e.stopPropagation());
  }

  update(h: SocietyHud): void {
    const D = h.desk;
    if (D.open !== this.wasOpen) {
      this.wasOpen = D.open;
      this.root.classList.toggle('is-on', D.open);
      this.serial = -1;
      this.scroll = 0;
    }
    if (!D.open || D.serial === this.serial) return;
    this.serial = D.serial;
    const old = this.body.querySelector('.dv-desk-rows.is-scroll');
    if (old) this.scroll = old.scrollTop;
    this.title.textContent = D.title;
    this.sub.textContent = D.subtitle;
    this.tabs.textContent = '';
    this.tabs.style.display = D.tabs ? '' : 'none';
    for (const t of D.tabs ?? []) {
      const tab = el('button', `dv-chip is-verb${t.active ? ' is-on' : ''}`, this.tabs, t.label);
      tab.type = 'button';
      tab.addEventListener('click', (e) => {
        e.stopPropagation();
        h.dispatch({ type: 'desk', cmd: t.cmd });
      });
    }
    this.body.textContent = '';
    for (const s of D.sections) {
      const sec = el('div', 'dv-desk-sec', this.body);
      el('div', 'dv-ledger-cap', sec, s.cap);
      if (s.note) el('div', 'dv-desk-note', sec, s.note);
      const rows = el('div', `dv-desk-rows${s.scroll ? ' is-scroll' : ''}`, sec);
      for (const r of s.rows) {
        const row = el('div', `dv-desk-row${r.selected ? ' is-sel' : ''}`, rows);
        const mid = el('div', 'dv-desk-mid', row);
        el('b', '', mid, r.label);
        if (r.detail) el('i', '', mid, r.detail);
        const btns = el('div', 'dv-desk-btns', row);
        for (const b of r.buttons) {
          const btn = el('button', `dv-chip${b.active ? ' is-on' : ''}`, btns, b.label);
          btn.type = 'button';
          if (b.title) btn.title = b.title;
          if (!b.enabled) btn.disabled = true;
          else btn.addEventListener('click', (e) => {
            e.stopPropagation();
            h.dispatch({ type: 'desk', cmd: b.cmd });
          });
        }
      }
      if (s.scroll) rows.scrollTop = this.scroll;
    }
    this.foot.textContent = '';
    el('span', '', this.foot, D.footer);
    if (D.keys) el('span', 'dv-desk-keys', this.foot, D.keys);
    const close = el('button', 'dv-chip is-close', this.foot, 'Close  ·  Esc');
    close.type = 'button';
    close.addEventListener('click', (e) => {
      e.stopPropagation();
      h.dispatch({ type: 'closeDesk' });
    });
  }
}
