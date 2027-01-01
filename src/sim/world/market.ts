/**
 * The counters (M1 plan §11.2, §11.3, §11.6): where the player buys and sells goods for coin.
 *
 * Three kinds of counter, found from each town's own layout: its Inn, its Forge and its Market
 * stalls. Every counter trades on the town's books: the coin is the treasury's, the goods are the
 * town's stores. Nothing here is a new primitive. Each flow is a composition of the ledger's:
 *
 *   buy goods     moveGoods(town -> pack)            transfer(player -> treasury, qty x ask)
 *   sell goods    sellPack: moveGoods(pack -> town)  transfer(treasury -> player, qty x bid)
 *   sell spoils   importLoot(ore -> barn)            transfer(treasury -> player, qty x bid)
 *   unlock a look (a service)                        transfer(player -> treasury, fee)
 *
 * A town sells only what is above its reserve (`tradeAvailable`) and pays only out of the coin
 * above its floor (`treasuryFloor`), so no amount of player trade can starve it or empty the
 * wage chest. The bid is the posted price; the ask is a quarter above it and never less than a
 * coin above, so buying and selling back in one town always loses coin.
 *
 * Every action is a quote, then an act on that quote. The act derives the quote again and refuses
 * if anything in it has changed, so a panel can never charge a price it did not show.
 */
import { minuteOfDay } from '../clock';
import { PLAYER, TREASURY } from '../types';
import type { Good } from '../types';
import type { WorldCore } from './core';
import { treasuryFloor } from './core';
import { moveGoods, townOf } from './ledger';
import { LOOKS, unlock } from './loadout';
import type { LookSlot } from './loadout';
import { TRADE_GOODS, isTradeGood } from './prices';
import { freePack, knownRobber, sellPack } from './threats';
import type { ActionResult, SettlementId, TradeGood } from './types';

export type CounterKind = 'inn' | 'forge' | 'market';

/** The prefab that makes a layout's extra building a Market. */
export const MARKET_PREFAB = 'market_stall_row';
/** The Market keeps hours: 06:00 to 20:00, in minutes of the day. The Inn and the Forge counter do not. */
export const MARKET_HOURS = { open: 6 * 60, close: 20 * 60 } as const;
/** The ask is the posted price plus this share of it (rounded up, at least 1 coin). */
export const ASK_MARKUP = 0.25;

export interface Vendor {
  kind: CounterKind;
  settlement: SettlementId;
  /** Where to stand: the arrival point in front of the building's door. */
  at: { x: number; z: number };
  /** The building's name, from the layout. */
  name: string;
  /** Goods it sells for coin, at the ask. */
  sells: readonly TradeGood[];
  /** Goods it buys out of the pack, at the bid. */
  buys: readonly TradeGood[];
  /** The Inn also sells a meal, as it always has (`VillageSim.playerBuyBread`). */
  meal: boolean;
  /** The Forge also buys cave ore out of the loot pouch, takes commissions, reforges, and keeps the shelf. */
  smith: boolean;
  /** The Market also unlocks looks. */
  looks: boolean;
  /** Opening hours in minutes of the day; null = always open. */
  hours: { open: number; close: number } | null;
}

/** What each kind of counter sells and buys (plan §11.6). */
export const COUNTERS: Readonly<Record<CounterKind, { sells: readonly TradeGood[]; buys: readonly TradeGood[] }>> = {
  inn: { sells: ['bread'], buys: ['grain', 'bread'] },
  forge: { sells: ['ore', 'iron', 'tools'], buys: ['ore', 'iron', 'wood'] },
  market: { sells: ['grain', 'bread', 'wood', 'tools'], buys: TRADE_GOODS },
};

const PACK = { k: 'pack' } as const;

// ---------------------------------------------------------------------------- the vendors table

/** A town's counters, from its own layout: the Inn, the Forge, and the Market stalls if it has any. */
export function vendorsOf(core: WorldCore, s: SettlementId): Vendor[] {
  const sim = core.sims[s];
  if (!sim) return [];
  const layout = sim.layout, out: Vendor[] = [];
  const make = (kind: CounterKind, name: string, x: number, z: number): Vendor => ({
    kind, settlement: s, at: { x, z }, name, sells: COUNTERS[kind].sells, buys: COUNTERS[kind].buys,
    meal: kind === 'inn', smith: kind === 'forge', looks: kind === 'market', hours: kind === 'market' ? { ...MARKET_HOURS } : null,
  });
  for (let i = 0; i < layout.places.length; i++) {
    const p = layout.places[i];
    if (p.id === 'inn' || p.id === 'forge') out.push(make(p.id, p.name, p.x, p.z));
  }
  const extras = layout.extras ?? [];
  for (let i = 0; i < extras.length; i++) {
    if (extras[i].prefab.id !== MARKET_PREFAB) continue;
    out.push(make('market', extras[i].name, extras[i].x, extras[i].z));
    break;
  }
  const order: CounterKind[] = ['inn', 'forge', 'market'];
  return out.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}

/** Every counter in the realm, town by town. */
export function vendors(core: WorldCore): Vendor[] {
  const out: Vendor[] = [];
  for (let s = 0; s < core.sims.length; s++) out.push(...vendorsOf(core, s));
  return out;
}

export function vendorOf(core: WorldCore, s: SettlementId, kind: CounterKind): Vendor | null {
  const list = vendorsOf(core, s);
  for (let i = 0; i < list.length; i++) if (list[i].kind === kind) return list[i];
  return null;
}

/** The counter of the player's town nearest to a point and within `reach` of it, if any. */
export function nearestVendor(core: WorldCore, x: number, z: number, reach = Infinity): Vendor | null {
  const list = vendorsOf(core, core.state.player.settlement);
  let best: Vendor | null = null, bestD = Infinity;
  for (let i = 0; i < list.length; i++) {
    const d = Math.hypot(list[i].at.x - x, list[i].at.z - z);
    if (d <= reach && d < bestD) {
      best = list[i];
      bestD = d;
    }
  }
  return best;
}

export function vendorOpen(v: Vendor, minute: number): boolean {
  if (!v.hours) return true;
  const m = minuteOfDay(minute);
  return m >= v.hours.open && m < v.hours.close;
}

const COUNTER_WORD: Readonly<Record<CounterKind, string>> = { inn: 'inn', forge: 'forge', market: 'market' };
const hhmm = (m: number): string => `${m < 600 ? '0' : ''}${Math.floor(m / 60)}:${m % 60 < 10 ? '0' : ''}${m % 60}`;

/**
 * Why the player cannot be served at a counter of the town they stand in right now ('' = they
 * can): the town has no such counter, the Market is shut, or word of a robbery has arrived.
 * `selling` picks the words a robber hears (the sale's, as `sellPack` has always said them).
 */
export function counterRefusal(core: WorldCore, kind: CounterKind, selling = false): string {
  const S = core.state, s = S.player.settlement;
  const v = vendorOf(core, s, kind);
  if (!v) return `There is no ${COUNTER_WORD[kind] ?? 'such counter'} here`;
  if (!vendorOpen(v, S.minute)) return `The market is shut: it opens at ${hhmm(v.hours!.open)}`;
  if (knownRobber(core, s)) {
    const town = S.settlements[s].name;
    return selling ? `${town} has heard whose goods these are` : `${town} has heard of the robbery: nobody here will serve you`;
  }
  return '';
}

// ---------------------------------------------------------------------------- prices

/** What a town asks for a good it posts at `posted`: a quarter more, and at least one coin more. */
export function askOf(posted: number): number {
  return posted > 0 ? posted + Math.max(1, Math.ceil(posted * ASK_MARKUP)) : 0;
}

/** The bid: what town `s` pays for one unit. Its posted price (0 for what it does not trade). */
export function bid(core: WorldCore, s: SettlementId, good: Good): number {
  const rec = core.state.settlements[s];
  return rec && isTradeGood(good) ? rec.prices[good] : 0;
}

/** The ask: what town `s` charges for one unit. Always above its bid. */
export function ask(core: WorldCore, s: SettlementId, good: Good): number {
  return askOf(bid(core, s, good));
}

/** The most of any one good the pack holds: the carry cap of the town the player stands in. */
export function packCap(core: WorldCore): number {
  const sim = core.sims[core.state.player.settlement];
  return sim ? sim.config.playerCarryCap : 0;
}

/** Coin the town can pay out today: its treasury above the floor trade never takes it below. */
export function spareCoin(core: WorldCore, s: SettlementId): number {
  const sim = core.sims[s];
  return sim ? Math.max(0, sim.state.treasury - treasuryFloor(core, s)) : 0;
}

/** What a refusal calls the store a good is kept in. */
export const STORE_WORD: Readonly<Record<TradeGood, string>> = {
  grain: 'granary', bread: 'granary', wood: 'woodpile', ore: 'ore store', iron: 'iron store', tools: 'tool store',
};

// ---------------------------------------------------------------------------- goods

export interface GoodsQuote extends ActionResult {
  side: 'buy' | 'sell' | 'spoils';
  counter: CounterKind;
  settlement: SettlementId;
  good: Good;
  /** What was asked for. */
  asked: number;
  /** What can change hands right now (0 when `ok` is false, never more than `asked`). */
  qty: number;
  /** Coin per unit: the ask when buying, the bid when selling. */
  price: number;
  /** `qty x price`. */
  total: number;
  /** When less than was asked for can be done: why, in plain words ('' otherwise). */
  note: string;
}

export interface TradeResult extends ActionResult {
  /** Units that changed hands. */
  qty: number;
  /** Coin that changed hands. */
  coin: number;
}

const wholeQty = (n: number): number => (Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0);
/** What an act says to a quote that no longer holds. */
export const STALE_QUOTE = 'That offer has changed: ask again';

function goodsQuote(
  core: WorldCore, side: GoodsQuote['side'], counter: CounterKind, good: Good, asked: number, price: number, qty: number, why: string,
): GoodsQuote {
  const s = core.state.player.settlement;
  const n = Math.max(0, qty);
  const ok = n > 0;
  return {
    ok, reason: ok ? '' : why || 'Nothing to trade', side, counter, settlement: s, good, asked, qty: n, price, total: n * price,
    note: ok && n < asked ? why : '',
  };
}

function sameQuote(a: GoodsQuote, b: GoodsQuote): boolean {
  return a.side === b.side && a.counter === b.counter && a.settlement === b.settlement && a.good === b.good && a.asked === b.asked
    && a.qty === b.qty && a.price === b.price && a.total === b.total;
}

function tally(core: WorldCore, s: SettlementId, flow: 'imports' | 'exports', good: Good, qty: number, coin: number): void {
  const rec = core.state.settlements[s];
  rec.today[flow][good] += qty;
  rec.total[flow][good] += qty;
  if (flow === 'imports') {
    rec.today.spent += coin;
    rec.total.spent += coin;
  } else {
    rec.today.earned += coin;
    rec.total.earned += coin;
  }
}

/**
 * What buying `qty` of a good at a counter of the player's town would come to. The town sells only
 * what it holds above its reserve; the pack holds at most `packCap` of one good; the player pays
 * the ask in coin they have. When less than `qty` can be bought the quote is for that and says why.
 */
export function quoteBuy(core: WorldCore, counter: CounterKind, good: Good, qty: number): GoodsQuote {
  const S = core.state, s = S.player.settlement, sim = core.sims[s];
  const asked = wholeQty(qty);
  const refuse = (why: string, price = 0): GoodsQuote => goodsQuote(core, 'buy', counter, good, asked, price, 0, why);
  const closed = counterRefusal(core, counter);
  if (closed) return refuse(closed);
  const v = vendorOf(core, s, counter)!;
  if (!isTradeGood(good) || v.sells.indexOf(good) < 0) return refuse(`The ${COUNTER_WORD[counter]} does not sell that`);
  const price = ask(core, s, good);
  if (price <= 0) return refuse(`The ${COUNTER_WORD[counter]} does not sell that`);
  if (asked <= 0) return refuse('Nothing to trade', price);
  const have = sim.tradeAvailable(good), room = Math.max(0, packCap(core) - S.player.pack[good]);
  const coin = sim.state.player.coin, afford = Math.floor(coin / price);
  const n = Math.min(asked, have, room, afford);
  let why = '';
  if (n < asked) {
    if (have <= n) why = have <= 0 ? `The ${STORE_WORD[good]} is at its reserve` : `The ${STORE_WORD[good]} can spare ${have} ${good} above its reserve`;
    else if (room <= n) why = room <= 0 ? `Your pack holds no more ${good} (${packCap(core)})` : `Your pack has room for ${room} more ${good}`;
    else why = afford <= 0 ? `You need ${price} coin (you have ${coin})` : `You have coin for ${afford} ${good} at ${price} each`;
  }
  return goodsQuote(core, 'buy', counter, good, asked, price, n, why);
}

/** Buy what a quote offered. Refused if the quote no longer holds. */
export function buyGoods(core: WorldCore, q: GoodsQuote): TradeResult {
  const now = quoteBuy(core, q.counter, q.good, q.asked);
  if (!now.ok) return { ok: false, reason: now.reason, qty: 0, coin: 0 };
  if (q.side !== 'buy' || !sameQuote(q, now)) return { ok: false, reason: STALE_QUOTE, qty: 0, coin: 0 };
  const s = now.settlement, sim = core.sims[s];
  const got = moveGoods(core, townOf(s), PACK, now.good, now.qty, 'sold at the counter');
  const paid = sim.transfer(PLAYER, TREASURY, got * now.price, 'trade');
  tally(core, s, 'exports', now.good, got, paid);
  return { ok: true, reason: '', qty: got, coin: paid };
}

/**
 * What selling `qty` of a good out of the pack at a counter would fetch. The town pays its posted
 * price out of the coin above its treasury floor; lots carried for a delivery are not for sale.
 */
export function quoteSell(core: WorldCore, counter: CounterKind, good: Good, qty: number): GoodsQuote {
  const S = core.state, s = S.player.settlement;
  const asked = wholeQty(qty);
  const refuse = (why: string, price = 0): GoodsQuote => goodsQuote(core, 'sell', counter, good, asked, price, 0, why);
  const closed = counterRefusal(core, counter, true);
  if (closed) return refuse(closed);
  const v = vendorOf(core, s, counter)!;
  if (!isTradeGood(good) || v.buys.indexOf(good) < 0) return refuse(`The ${COUNTER_WORD[counter]} does not buy that`);
  const price = bid(core, s, good);
  if (price <= 0) return refuse(`The ${COUNTER_WORD[counter]} does not buy that`);
  if (asked <= 0) return refuse('Nothing to trade', price);
  const free = freePack(core, good);
  if (free <= 0) return refuse(S.player.pack[good] > 0 ? `That ${good} is promised to a delivery` : `No ${good} in your pack`, price);
  return payOut(core, 'sell', counter, good, asked, Math.min(asked, free), price,
    free < asked ? `You have ${free} ${good} to sell` : '');
}

/** The rest of a sale's quote: the town pays `price` each for up to `have` units out of its spare coin. */
function payOut(
  core: WorldCore, side: 'sell' | 'spoils', counter: CounterKind, good: Good, asked: number, have: number, price: number, why: string,
): GoodsQuote {
  const spare = spareCoin(core, core.state.player.settlement);
  const n = Math.min(have, Math.floor(spare / price));
  if (n < have) why = `The treasury is at its floor: it can pay ${n * price} of ${have * price} coin today`;
  return goodsQuote(core, side, counter, good, asked, price, n, why);
}

/** Sell what a quote offered (the existing `sellPack`, behind the counter's rules). */
export function sellGoods(core: WorldCore, q: GoodsQuote): TradeResult {
  const now = quoteSell(core, q.counter, q.good, q.asked);
  if (!now.ok) return { ok: false, reason: now.reason, qty: 0, coin: 0 };
  if (q.side !== 'sell' || !sameQuote(q, now)) return { ok: false, reason: STALE_QUOTE, qty: 0, coin: 0 };
  const r = sellPack(core, now.good, now.qty);
  return { ok: r.ok, reason: r.reason, qty: r.sold, coin: r.paid };
}

/**
 * What the Forge would pay for cave ore out of the loot pouch: its posted price for ore, out of
 * the coin above the treasury floor. Ore only: no town buys spirit shards or Guardian Cores.
 */
export function quoteSpoils(core: WorldCore, qty: number): GoodsQuote {
  const S = core.state, s = S.player.settlement, sim = core.sims[s];
  const asked = wholeQty(qty);
  const refuse = (why: string, price = 0): GoodsQuote => goodsQuote(core, 'spoils', 'forge', 'ore', asked, price, 0, why);
  const closed = counterRefusal(core, 'forge', true);
  if (closed) return refuse(closed);
  const price = bid(core, s, 'ore');
  if (price <= 0) return refuse('The forge does not buy that');
  if (asked <= 0) return refuse('Nothing to trade', price);
  const have = Math.max(0, sim.state.player.loot.ore);
  if (have <= 0) return refuse('No ore in your pouch', price);
  return payOut(core, 'spoils', 'forge', 'ore', asked, Math.min(asked, have), price, have < asked ? `You have ${have} ore to sell` : '');
}

/** Sell cave ore to the Forge: it enters the town's stores through the `imported` door, for treasury coin. */
export function sellSpoils(core: WorldCore, q: GoodsQuote): TradeResult {
  const now = quoteSpoils(core, q.asked);
  if (!now.ok) return { ok: false, reason: now.reason, qty: 0, coin: 0 };
  if (q.side !== 'spoils' || !sameQuote(q, now)) return { ok: false, reason: STALE_QUOTE, qty: 0, coin: 0 };
  const s = now.settlement, sim = core.sims[s];
  const got = sim.importLoot('ore', now.qty, 'barn');
  const paid = sim.transfer(TREASURY, PLAYER, got * now.price, 'trade');
  tally(core, s, 'imports', 'ore', got, paid);
  return { ok: true, reason: '', qty: got, coin: paid };
}

// ---------------------------------------------------------------------------- looks

export interface LookQuote extends ActionResult {
  id: string;
  settlement: SettlementId;
  slot: LookSlot | null;
  /** Coin to the town's treasury, once. */
  fee: number;
}

/** What unlocking a look at the Market of the player's town costs. */
export function quoteLook(core: WorldCore, id: string): LookQuote {
  const S = core.state, s = S.player.settlement, sim = core.sims[s];
  const look = LOOKS[id];
  const q = (reason: string): LookQuote => ({ ok: reason === '', reason, id, settlement: s, slot: look ? look.slot : null, fee: look ? look.fee : 0 });
  const closed = counterRefusal(core, 'market');
  if (closed) return q(closed);
  if (!look) return q('The market has no such look');
  if (S.player.loadout.unlocked.indexOf(id) >= 0) return q('You already own that look');
  const coin = sim.state.player.coin;
  if (coin < look.fee) return q(`You need ${look.fee} coin (you have ${coin})`);
  return q('');
}

/** Pay the fee and own the look for good. It is not worn until `setLook`. */
export function unlockLook(core: WorldCore, q: LookQuote): ActionResult & { coin: number } {
  const now = quoteLook(core, q.id);
  if (!now.ok) return { ok: false, reason: now.reason, coin: 0 };
  if (now.fee !== q.fee || now.settlement !== q.settlement) return { ok: false, reason: STALE_QUOTE, coin: 0 };
  const paid = core.sims[now.settlement].transfer(PLAYER, TREASURY, now.fee, 'look');
  unlock(core, now.id);
  return { ok: true, reason: '', coin: paid };
}
