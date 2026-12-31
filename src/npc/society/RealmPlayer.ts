/**
 * The player's side of the realm, town by town.
 *
 *   - Two more pages on a town's Notice Board (`BoardPages`, turned to with ← →): **Contracts**,
 *     the board the realm posts there, where a contract is accepted, abandoned or (a delivery,
 *     at the town it is addressed to) handed over; and **Sell**, where goods in the pack that are
 *     the player's own are sold to the town's steward.
 *   - The contracts the player holds, on the HUD (three lines at most) and as compass markers:
 *     the camp or the destination town for a contract, the cart's live position for an escort.
 *   - One toast when a contract the player held is settled or lost, in the sim's own words.
 *
 * It owns no rule: every action is the `WorldSim`'s own call, and a refusal is the sim's `reason`.
 */
import { clockString, type Good } from '../../sim';
import type { RealmSnapshot, SettlementId, WorldEvent, WorldSim } from '../../sim/world';
import type { CompassMarker, GameContext, VillageHudState, VillageJobOption } from '../../types';
import {
  abandonCost, boardRows, closeToast, contractAct, contractLines, contractOption, freePack, namesFrom,
} from './realmText';
import type { BoardPages } from '../PlayerJobs';

/** What this needs of the realm: the sim (a new one after a reroll) and the town the player is in. */
export interface RealmLink {
  readonly world: WorldSim;
  readonly here: SettlementId;
}

type Board = VillageHudState['board'];

const PAGES = ['Needs', 'Contracts', 'Sell'] as const;
const MAX_ROWS = 6;
const GOOD_WORD: Record<string, string> = {
  grain: 'grain', bread: 'bread', wood: 'wood', ore: 'iron ore', iron: 'iron bars', tools: 'tools', shards: 'spirit shards',
};
const WARN = '#ff9d88';
const GOLD = '#ffd36b';

export class RealmPlayer implements BoardPages {
  /** 0 = Needs (the town's own page), 1 = Contracts, 2 = Sell. */
  private page = 0;
  private sel = 0;
  /** Contract id whose abandon has been asked for once (the next X does it), or -1. */
  private armed = -1;
  private message = '';
  private cached: RealmSnapshot | null = null;
  private cachedWorld: WorldSim | null = null;
  private cacheTimer = 0;
  private readonly markers: CompassMarker[] = [];
  /** Caravan id behind each escort marker, by marker id. */
  private readonly escorts = new Map<string, number>();

  constructor(
    private readonly ctx: GameContext,
    private readonly realm: RealmLink,
    private readonly hud: VillageHudState,
    /** What the town the player is in calls its board. */
    private readonly boardName: () => string,
  ) {}

  private get world(): WorldSim {
    return this.realm.world;
  }

  /** The realm as of a moment ago (a snapshot is rebuilt at most a few times a second). */
  private snap(): RealmSnapshot {
    if (!this.cached || this.cachedWorld !== this.world || this.cacheTimer <= 0) {
      this.cached = this.world.snapshot();
      this.cachedWorld = this.world;
      this.cacheTimer = this.hud.board.open ? 0.25 : 0.5;
    }
    return this.cached;
  }

  private stale(): void {
    this.cacheTimer = 0;
  }

  private toast(text: string, color: string): void {
    this.ctx.hud?.toast(text, color);
  }

  // ------------------------------------------------------------------ the Notice Board's pages

  open(): void {
    this.page = 0;
    this.sel = 0;
    this.armed = -1;
    this.message = '';
    this.stale();
  }

  private tabs(snap: RealmSnapshot): { label: string; active: boolean }[] {
    const sell = this.page === 2 || freePack(snap.player.pack, snap.contracts).length > 0;
    const out: { label: string; active: boolean }[] = [];
    for (let i = 0; i < (sell ? 3 : 2); i++) out.push({ label: PAGES[i], active: i === this.page });
    return out;
  }

  needs(board: Board): void {
    board.tabs = this.tabs(this.snap());
    board.footer = `← → turn the page · ${board.footer}`;
  }

  update(board: Board): boolean {
    const input = this.ctx.input;
    const snap = this.snap();
    const count = this.tabs(snap).length;
    const turn = (input.rawPressed('ArrowRight') ? 1 : 0) - (input.rawPressed('ArrowLeft') ? 1 : 0);
    if (turn !== 0) {
      this.page = (this.page + turn + count) % count;
      this.sel = 0;
      this.armed = -1;
      this.message = '';
      this.ctx.audio.play('ui', 0.5, 1.1);
    }
    if (this.page >= count) this.page = 0;
    if (this.page === 0) return false;
    if (this.page === 1) this.contractsPage(board);
    else this.sellPage(board);
    return true;
  }

  /** ↑ ↓ and the number keys move the row marker; returns the row it is on. */
  private pick(rows: number): number {
    const input = this.ctx.input;
    const before = this.sel;
    if (input.rawPressed('ArrowDown')) this.sel++;
    if (input.rawPressed('ArrowUp')) this.sel--;
    for (let i = 0; i < rows; i++) if (input.rawPressed(`Digit${i + 1}`) || input.rawPressed(`Numpad${i + 1}`)) this.sel = i;
    this.sel = rows > 0 ? (this.sel + rows) % rows : 0;
    if (this.sel !== before) {
      this.armed = -1;
      this.message = '';
      this.ctx.audio.play('ui', 0.35, 1.3);
    }
    return this.sel;
  }

  private enter(): boolean {
    const input = this.ctx.input;
    return input.rawPressed('Enter') || input.rawPressed('NumpadEnter');
  }

  private contractsPage(board: Board): void {
    const here = this.realm.here, world = this.world, input = this.ctx.input;
    let snap = this.snap();
    let rows = boardRows(snap, here).slice(0, MAX_ROWS);
    const sel = this.pick(rows.length);
    const row = rows[sel];
    if (row) {
      const act = contractAct(row, here);
      if (this.enter()) {
        this.armed = -1;
        if (act === 'accept') {
          const r = world.acceptContract(row.id);
          if (r.ok) {
            const lots = row.kind === 'deliver' ? ` · ${row.qty ?? 0} ${row.good ?? 'goods'} in your pack` : '';
            this.toast(`Contract taken · ${row.title}${lots}`, GOLD);
            this.message = `Taken: ${row.title}.`;
            this.ctx.audio.play('slot', 0.8, 1.2);
          } else this.refuse(r.reason);
        } else if (act === 'deliver') {
          const r = world.deliverContract(row.id);
          // Paid in full: the sim settles it, and the settling is what gets toasted.
          if (r.ok) this.message = `Handed over: ${r.delivered} ${row.good ?? 'goods'}.`;
          else this.refuse(r.reason);
        } else {
          this.message = row.state === 'accepted'
            ? (row.kind === 'deliver' ? `The lots are for ${snap.settlements[row.to ?? here]?.name ?? 'the next town'}: hand them over at its board.` : 'It is yours already: the work is out there.')
            : 'That notice is closed.';
        }
        this.stale();
      } else if (input.rawPressed('KeyX') && row.state === 'accepted') {
        if (this.armed === row.id) {
          this.armed = -1;
          const r = world.abandonContract(row.id);
          if (r.ok) {
            this.toast(`Contract abandoned · ${row.title}`, WARN);
            this.message = `Abandoned: ${row.title}.`;
          } else this.refuse(r.reason);
          this.stale();
        } else {
          this.armed = row.id;
          this.ctx.audio.play('ui', 0.5, 0.8);
        }
      }
    }
    // Draw from the realm as it is after whatever was just done.
    snap = this.snap();
    rows = boardRows(snap, here).slice(0, MAX_ROWS);
    if (this.sel >= rows.length) this.sel = Math.max(0, rows.length - 1);
    const names = namesFrom(snap), rules = world.state.rules;
    const held = snap.player.accepted?.length ?? 0;
    const options: VillageJobOption[] = [];
    for (let i = 0; i < rows.length; i++) options.push(contractOption(rows[i], i, names, here, i === this.sel));
    board.title = this.boardName();
    board.subtitle = `The reward is set aside when a notice goes up and paid when the work is done. You hold ${held} of ${rules.contracts.maxAccepted} contracts.`;
    board.options = options;
    board.tabs = this.tabs(snap);
    board.empty = rows.length ? undefined : `Nothing is pinned here today. ${snap.settlements[here]?.name ?? 'The town'} posts its notices at ${clockString(rules.contracts.postAt)}.`;
    const cur = rows[this.sel];
    if (cur && this.armed === cur.id) {
      board.footer = `${abandonCost(cur, names, here, rules)} X again to abandon.`;
    } else {
      const act = cur ? contractAct(cur, here) : '';
      const keys = `← → page · ↑ ↓ choose${act === 'accept' ? ' · Enter accept' : act === 'deliver' ? ' · Enter hand over' : ''}${cur && cur.state === 'accepted' ? ' · X abandon' : ''} · E close`;
      board.footer = this.message ? `${this.message}  ${keys}` : keys;
    }
  }

  private refuse(reason: string): void {
    this.message = `${reason}.`;
    this.toast(reason, WARN);
    this.ctx.audio.play('ui', 0.5, 0.7);
  }

  private sellPage(board: Board): void {
    const here = this.realm.here, world = this.world;
    let snap = this.snap();
    let goods = freePack(snap.player.pack, snap.contracts).slice(0, MAX_ROWS);
    const sel = this.pick(goods.length);
    const pickd = goods[sel];
    if (pickd && this.enter()) {
      const r = world.sellPack(pickd.good as Good, pickd.qty);
      if (r.ok) {
        this.toast(`Sold ${r.sold} ${GOOD_WORD[pickd.good] ?? pickd.good} · +${r.paid} coin`, GOLD);
        this.message = `Sold ${r.sold} ${GOOD_WORD[pickd.good] ?? pickd.good} for ${r.paid} coin.`;
        this.ctx.audio.play('repairComplete', 0.7, 1.25);
      } else this.refuse(r.reason);
      this.stale();
    }
    snap = this.snap();
    goods = freePack(snap.player.pack, snap.contracts).slice(0, MAX_ROWS);
    if (this.sel >= goods.length) this.sel = Math.max(0, goods.length - 1);
    const town = snap.settlements[here], name = town?.name ?? 'The town';
    const spare = town ? Math.max(0, town.ledger.treasury - world.treasuryFloor(here)) : 0;
    const options: VillageJobOption[] = [];
    let sellable = false;
    for (let i = 0; i < goods.length; i++) {
      const g = goods[i], word = GOOD_WORD[g.good] ?? g.good;
      const price = (town?.trade.prices as Record<string, number> | undefined)?.[g.good] ?? 0;
      // Asking to sell none moves nothing, and still says why this town would not buy.
      const probe = world.sellPack(g.good as Good, 0);
      const refused = probe.reason !== 'The steward has no coin to spare';
      const can = price > 0 ? Math.min(g.qty, Math.floor(spare / price)) : 0;
      if (i === this.sel) sellable = !refused && can > 0;
      options.push({
        key: String(i + 1), id: g.good, title: `Sell ${g.qty} ${word}`,
        detail: refused ? `${probe.reason}.` : can <= 0 ? 'The steward has no coin to spare.' : `The steward pays ${name}'s posted price, ${price} coin each${can < g.qty ? `, and has coin for ${can}` : ''}.`,
        pay: refused || can <= 0 ? '' : `${can * price} coin`,
        wanted: false, active: false, selected: i === this.sel,
        tag: refused ? 'REFUSED' : undefined, tone: refused ? 'bad' : undefined,
      });
    }
    board.title = this.boardName();
    board.subtitle = `Goods in your pack that are yours to sell. ${name}'s steward buys with the treasury's spare coin: ${spare} today.`;
    board.options = options;
    board.tabs = this.tabs(snap);
    board.empty = goods.length ? undefined : 'Nothing in your pack is yours to sell.';
    const keys = `← → page · ↑ ↓ choose${sellable ? ' · Enter sell' : ''} · E close`;
    board.footer = this.message ? `${this.message}  ${keys}` : keys;
  }

  // ------------------------------------------------------------------ the HUD and the compass

  /** Once a frame, whatever town the player is in. */
  frame(dt: number): void {
    const hud = this.hud, world = this.world;
    this.cacheTimer -= dt;
    if (!hud.board.open && (hud.board.tabs || hud.board.empty)) {
      // The panel is shared (the Dojo Master's lessons use it too): leave no pages behind.
      hud.board.tabs = undefined;
      hud.board.empty = undefined;
    }
    let held = false;
    const K = world.state.contracts;
    for (let i = 0; i < K.length && !held; i++) held = K[i].state === 'accepted';
    if (!held) {
      if (!hud.contracts || hud.contracts.length) hud.contracts = [];
      this.setMarkers(null);
      return;
    }
    const before = this.cached;
    const snap = this.snap();
    if (snap !== before || !hud.contracts) {
      hud.contracts = contractLines(snap, world.state.rules.contracts.maxAccepted);
      this.setMarkers(snap);
    }
    // An escorted cart moves every frame; the rest of the realm is read a few times a second.
    for (let i = 0; i < this.markers.length; i++) {
      const m = this.markers[i], id = this.escorts.get(m.id);
      const c = id !== undefined ? world.caravan(id) : null;
      if (c) {
        m.x = c.x;
        m.z = c.z;
      }
    }
  }

  private setMarkers(snap: RealmSnapshot | null): void {
    const compass = this.hud.compass;
    for (let i = 0; i < this.markers.length; i++) {
      const at = compass.indexOf(this.markers[i]);
      if (at >= 0) compass.splice(at, 1);
    }
    this.markers.length = 0;
    this.escorts.clear();
    if (!snap) return;
    const names = namesFrom(snap);
    for (let b = 0; b < snap.boards.length; b++) {
      const rows = snap.boards[b].contracts;
      for (let i = 0; i < rows.length; i++) {
        const k = rows[i];
        if (k.state !== 'accepted') continue;
        const escort = k.kind === 'escort';
        const m: CompassMarker = {
          id: `contract:${k.id}`, kind: escort ? 'escort' : 'contract',
          label: escort && k.caravan !== undefined ? names.cart(k.caravan) || k.title : k.title, x: k.x, z: k.z,
        };
        if (escort && k.caravan !== undefined) this.escorts.set(m.id, k.caravan);
        this.markers.push(m);
        compass.push(m);
      }
    }
  }

  /** The realm's events, as they are drained: a contract the player held is settled or lost. */
  hear(events: readonly WorldEvent[]): void {
    for (let i = 0; i < events.length; i++) {
      const e = events[i];
      if (e.type === 'contractDone' || e.type === 'contractFailed') {
        const k = this.world.contract(e.id);
        // Only what the player had taken: a notice that lapses on the board is nobody's news.
        if (k && k.acceptedAt > 0) this.toast(closeToast(k, e), e.type === 'contractDone' ? GOLD : WARN);
        this.stale();
      } else if (e.type === 'contractAccepted' || e.type === 'contractAbandoned' || e.type === 'contractPosted') this.stale();
    }
  }

  /** A new realm: nothing of the old one is held. */
  reset(): void {
    this.cached = null;
    this.cachedWorld = null;
    this.setMarkers(null);
    this.hud.contracts = [];
    this.open();
  }
}
