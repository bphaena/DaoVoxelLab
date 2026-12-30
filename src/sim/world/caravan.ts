/**
 * Caravans (plan §6.7): the only way goods and coin travel between towns.
 *
 * A chartered cart belongs to its town. Each morning it weighs a trip to each neighbour its
 * roads reach: it loads the town's own surplus (lots that are dearer there than here), draws a
 * float from the treasury, walks the road, sells at the destination's posted prices, buys what is
 * dearer at home, pays the tariff, walks back, unloads into the barn and hands its whole purse
 * back to the treasury (the float plus the trip's dividend).
 *
 *   idle -> loading -> outbound -> trading -> inbound -> unloading -> idle
 *
 * Every phase has a deadline. A leg that runs late is finished by force; a trip that is still
 * not home after `maxTripMin` limps home through the ledger: cargo into the home barn, purse into
 * the home treasury. Nothing a caravan does can strand a coin or a sack.
 *
 * The peddler is independent: it buys with its own purse, sells at the far end, stays there, and
 * moves on after a rest. A courier carries only news.
 *
 * RELIEF (the realm's safety valve). A town pays the far cart out of its treasury, but its
 * villagers pay the treasury for bread only while there is bread, and a wage less the head tax is
 * exactly two meals. So a town whose granary runs dry stops earning, its treasury drains into
 * wallets, it can buy still less food, and it starves beside a neighbour whose barn is full. Two
 * rules stop that spiral, and neither makes or destroys a coin:
 *
 *   - Relief price. A town's cart sells grain and bread to a HUNGRY town (in a Famine, or holding
 *     under `relief.needPct` of its food reserve) at no more than the price they fetch at home.
 *     The posted price still climbs, and the peddler and the player still sell at it.
 *   - Relief credit. What a hungry town cannot pay for that food it owes (`Relation.debt`, a
 *     promise, not a bucket): up to `relief.creditMax`, repaid out of spare coin once it is fed,
 *     written off after `relief.forgiveDays`, or at once when the limit is reached and the granary
 *     is all but empty (`relief.direPct`). A write-off costs the debtor regard.
 *
 * What relief cannot do is make grain. The default realm grows about a quarter more than it eats
 * (16 700 grain a hundred days against 13 250 baked and eaten), and a Famine takes 65 % of one
 * town's harvest: with Famine somewhere about three days in every five there is still bread for
 * everyone (soak run (a)); with Famine somewhere EVERY day there is not enough grain in the realm
 * and the gorge goes hungry whatever the carts do. Even then nothing halts: the books stay
 * honest, the wage reserve refills, and the town is fed again within days of the harvest's return
 * (`tests/worldRealm.test.ts`). The scheduler never does that by itself: `gapDays` keeps a town's
 * events 9 - 16 days apart, and a Famine never starts while another town is in one.
 */
import { dayOf, nextAt } from '../clock';
import { GOODS, cloneStock, emptyStock } from '../goods';
import type { Stock } from '../types';
import type { WorldCore } from './core';
import { famineAt, hungry, treasuryFloor } from './core';
import { cargoOf, moveGoods, purseOf, townOf, treasuryOf, worldTransfer } from './ledger';
import { deliverNews, pickUpNews } from './news';
import { TRADE_GOODS, priceFor, storeReserve, storeStock } from './prices';
import { endS, otherEnd, pointAt, roadBetween, roadsOf, travelMinutesOn } from './road';
import type { Caravan, CaravanKind, Prices, RealmRules, Relation, Road, SettlementId, Stance, TradeConfig, TradeGood, WorldState } from './types';

/** "No deadline" for a phase that only ends on an order (an idle courier). JSON-safe. */
export const NEVER = Number.MAX_SAFE_INTEGER;

// ---------------------------------------------------------------------------- relations

export function relationOf(state: WorldState, a: SettlementId, b: SettlementId): Relation | null {
  const lo = Math.min(a, b), hi = Math.max(a, b);
  for (let i = 0; i < state.relations.length; i++) {
    const r = state.relations[i];
    if (r.a === lo && r.b === hi) return r;
  }
  return null;
}

/** The stance a regard stands for (plan §6.9). */
export function stanceOf(rules: RealmRules, regard: number): Stance {
  const d = rules.diplomacy;
  if (regard >= d.allied) return 'allied';
  if (regard >= d.cordial) return 'cordial';
  if (regard >= d.feud) return 'tense';
  return 'feud';
}

/** Two towns that share a road have a relation; it starts cordial with the customary tariff. */
export function ensureRelation(core: WorldCore, a: SettlementId, b: SettlementId): Relation {
  const found = relationOf(core.state, a, b);
  if (found) return found;
  const rules = core.state.rules;
  const regard = rules.diplomacy.startRegard;
  const stance = stanceOf(rules, regard);
  const r: Relation = {
    a: Math.min(a, b), b: Math.max(a, b), regard, stance,
    tariff: rules.diplomacy.tariff[stance], embargoUntil: 0, incidents: [],
    embargoBy: -1, embargoRestDay: 0, decreeA: -1, decreeB: -1,
    debt: 0, debtDay: 0, tradedDay: 0, gougedDay: 0, reliefDay: 0,
  };
  core.state.relations.push(r);
  return r;
}

/** What the gate of `at` charges a cart from `from` (% of its sales): the Chief's decree, else the stance's custom. */
export function gateTariff(state: WorldState, from: SettlementId, at: SettlementId): number {
  const r = relationOf(state, from, at);
  if (!r) return state.trade.tariffPct;
  const decree = at === r.a ? r.decreeA : r.decreeB;
  return decree >= 0 ? decree : r.tariff;
}

export function embargoed(core: WorldCore, a: SettlementId, b: SettlementId): boolean {
  const r = relationOf(core.state, a, b);
  return !!r && r.embargoUntil > core.state.minute;
}

/** Coin `debtor` owes `creditor` for food sent on credit. */
export function debtOf(r: Relation, debtor: SettlementId): number {
  return debtor === r.a ? Math.max(0, r.debt) : Math.max(0, -r.debt);
}

/** How much more a hungry town may run up with a neighbour (0 when it is not hungry). */
function creditRoom(core: WorldCore, debtor: SettlementId, creditor: SettlementId): number {
  const r = relationOf(core.state, debtor, creditor);
  if (!r || !hungry(core, debtor)) return 0;
  // A town that is owed does not borrow from its debtor: what it buys comes off the debt first.
  return Math.max(0, core.state.rules.relief.creditMax - debtOf(r, debtor) + debtOf(r, creditor));
}

// ---------------------------------------------------------------------------- creation

export function createCaravan(core: WorldCore, kind: CaravanKind, name: string, home: SettlementId): Caravan {
  const S = core.state;
  const gate = core.sims[home].layout.gateRoad;
  const c: Caravan = {
    id: S.nextCaravanId++, kind, name, home, dest: home, road: -1,
    phase: 'idle', phaseSince: S.minute,
    phaseDeadline: kind === 'courier' ? NEVER : nextAt(S.minute, S.trade.loadAt),
    tripStart: -1, s: 0, x: gate.x, z: gate.z,
    cargo: emptyStock(), own: emptyStock(), purse: 0,
    blocked: false, blockedMin: 0, news: [], escort: 0, floatOut: 0, restUntilDay: 0,
    trips: 0, limps: 0, sold: 0, bought: 0, tariffPaid: 0, dividends: 0,
    escortUntilDay: 0, ambush: 0, heldUntil: 0, delayMin: 0, watchS: 0, watchLeg: -1, turned: false, gift: 0,
    robbed: 0, lostCoin: 0, outlawDay: 0, boxTrip: -1,
  };
  S.caravans.push(c);
  if (kind === 'courier') S.stats.couriers++;
  // An independent trader starts with a working purse, staked by the town it sets out from.
  if (kind === 'peddler') {
    const spare = Math.max(0, core.sims[home].state.treasury - treasuryFloor(core, home));
    worldTransfer(core, treasuryOf(home), purseOf(c.id), Math.min(S.trade.classes.peddler.float, spare), 'peddler stake');
  }
  return c;
}

// ---------------------------------------------------------------------------- what is worth carrying

export function lotsOf(core: WorldCore, stock: Stock): number {
  const lot = core.state.trade.lot;
  let n = 0;
  for (let i = 0; i < TRADE_GOODS.length; i++) n += Math.ceil(stock[TRADE_GOODS[i]] / lot[TRADE_GOODS[i]]);
  return n;
}

/** Goods already on their way into a town aboard other caravans. */
export function inTransitTo(core: WorldCore, s: SettlementId, g: TradeGood, except: number): number {
  let n = 0;
  const list = core.state.caravans;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (c.id === except || c.phase === 'idle') continue;
    const outward = c.phase === 'loading' || c.phase === 'outbound';
    if (outward ? c.dest === s : c.home === s) n += c.cargo[g];
  }
  return n;
}

/** Lots of one good. */
export interface LotPick { good: TradeGood; lots: number }

/** The least a lot must gain at the far end to be worth the road: `minMarginPct`, and never under one coin a unit. */
export function worthCarrying(tc: TradeConfig, here: number, there: number): boolean {
  return there >= here + Math.max(1, Math.ceil((here * tc.minMarginPct) / 100));
}

/**
 * Which lots to carry from `from` to `to`, best first: greedily, one lot at a time, the lot with
 * the best margin, and only while the good is still worth carrying once everything already on its
 * way there (and everything picked so far) has landed. "Carry while it is still dearer there."
 * `coin` caps what the lots may cost at `from`'s prices (a peddler's purse; `NEVER` for a town's own cart).
 */
export function pickLotList(
  core: WorldCore, from: SettlementId, to: SettlementId, slots: number, coin: number, except: number,
): TradeGood[] {
  const tc = core.state.trade;
  const pF = core.state.settlements[from].prices, pT = core.state.settlements[to].prices;
  const simF = core.sims[from], simT = core.sims[to];
  const taken: number[] = TRADE_GOODS.map(() => 0);
  const out: TradeGood[] = [];
  let spent = 0;
  // A town in a Famine is sent food before anything else (plan §6.8).
  const starving = famineAt(core.state, to);
  while (out.length < slots) {
    let best = -1, bestMargin = 0;
    for (let i = 0; i < TRADE_GOODS.length; i++) {
      const g = TRADE_GOODS[i];
      if (!worthCarrying(tc, pF[g], pT[g])) continue;
      if (simF.tradeAvailable(g) < (taken[i] + 1) * tc.lot[g]) continue;
      if (spent + tc.lot[g] * pF[g] > coin) continue;
      const landed = storeStock(simT, g) + inTransitTo(core, to, g, except) + taken[i] * tc.lot[g];
      const there = Math.min(pT[g], priceFor(tc, g, storeReserve(simT, g), landed));
      if (!worthCarrying(tc, pF[g], there)) continue;
      const margin = (there - pF[g]) * tc.lot[g] + (starving && (g === 'grain' || g === 'bread') ? 100000 : 0);
      if (margin > bestMargin) {
        bestMargin = margin;
        best = i;
      }
    }
    if (best < 0) break;
    taken[best]++;
    out.push(TRADE_GOODS[best]);
    spent += tc.lot[TRADE_GOODS[best]] * pF[TRADE_GOODS[best]];
  }
  return out;
}

/** `pickLotList`, totalled per good. */
export function pickLots(
  core: WorldCore, from: SettlementId, to: SettlementId, slots: number, coin: number, except: number,
): LotPick[] {
  return tallyLots(pickLotList(core, from, to, slots, coin, except));
}

function tallyLots(list: TradeGood[]): LotPick[] {
  const out: LotPick[] = [];
  for (let i = 0; i < TRADE_GOODS.length; i++) {
    let n = 0;
    for (let k = 0; k < list.length; k++) if (list[k] === TRADE_GOODS[i]) n++;
    if (n > 0) out.push({ good: TRADE_GOODS[i], lots: n });
  }
  return out;
}

function countLots(picks: LotPick[]): number {
  let n = 0;
  for (let i = 0; i < picks.length; i++) n += picks[i].lots;
  return n;
}

function valueAt(core: WorldCore, s: SettlementId, list: TradeGood[]): number {
  const tc = core.state.trade, p = core.state.settlements[s].prices;
  let v = 0;
  for (let i = 0; i < list.length; i++) v += tc.lot[list[i]] * p[list[i]];
  return v;
}

/**
 * What a cart from `from` is paid per unit of `g` at `at`: the posted price, except that food
 * goes to a hungry town at no more than it fetches at home (the relief price).
 */
export function salePrice(core: WorldCore, from: SettlementId, at: SettlementId, g: TradeGood): number {
  const S = core.state, p = S.settlements[at].prices[g];
  if ((g !== 'grain' && g !== 'bread') || !hungry(core, at) || !relationOf(S, from, at)) return p;
  return Math.min(p, S.settlements[from].prices[g]);
}

/** What `from`'s cart would be paid for these lots at `at`. */
function saleValueAt(core: WorldCore, from: SettlementId, at: SettlementId, list: TradeGood[]): number {
  const tc = core.state.trade;
  let v = 0;
  for (let i = 0; i < list.length; i++) v += tc.lot[list[i]] * salePrice(core, from, at, list[i]);
  return v;
}

/** A traded good is short in a town when its posted price has climbed to `shortFactor` x base. */
function shortOf(core: WorldCore, s: SettlementId, list: TradeGood[]): boolean {
  const tc = core.state.trade, p = core.state.settlements[s].prices;
  for (let i = 0; i < list.length; i++) if (p[list[i]] >= tc.base[list[i]] * tc.shortFactor) return true;
  return false;
}

// ---------------------------------------------------------------------------- phases

function setPhase(core: WorldCore, c: Caravan, phase: Caravan['phase'], minutes: number): void {
  c.phase = phase;
  c.phaseSince = core.state.minute;
  c.phaseDeadline = minutes >= NEVER ? NEVER : core.state.minute + minutes;
}

/** The carrier stands in `at` before a leg to `to`: the town's news can still be put aboard. */
function standing(core: WorldCore, c: Caravan, at: SettlementId, to: SettlementId): void {
  core.emit({ type: 'caravanLoading', id: c.id, kind: c.kind, name: c.name, at, to, leavesAt: c.phaseDeadline });
}

function goIdle(core: WorldCore, c: Caravan): void {
  const S = core.state;
  const gate = core.sims[c.home].layout.gateRoad;
  c.phase = 'idle';
  c.phaseSince = S.minute;
  c.phaseDeadline = c.kind === 'courier' ? NEVER : nextAt(S.minute, S.trade.loadAt);
  c.tripStart = -1;
  c.blocked = false;
  c.blockedMin = 0;
  c.floatOut = 0;
  c.ambush = 0;
  c.heldUntil = 0;
  c.delayMin = 0;
  c.turned = false;
  c.gift = 0;
  c.escort = 0;
  c.x = gate.x;
  c.z = gate.z;
  const road = S.roads[c.road];
  if (road) c.s = endS(road, c.home);
}

function place(c: Caravan, road: Road): void {
  const p = pointAt(road, c.s);
  c.x = p.x;
  c.z = p.z;
}

function startLeg(core: WorldCore, c: Caravan, phase: 'outbound' | 'inbound'): void {
  const tc = core.state.trade, road = core.state.roads[c.road];
  c.blocked = false;
  c.blockedMin = 0;
  c.ambush = 0;
  c.heldUntil = 0;
  c.delayMin = 0;
  setPhase(core, c, phase, travelMinutesOn(road, tc.classes[c.kind].speed) + tc.maxBlockedMin + tc.legSlackMin);
}

/**
 * The trip a chartered cart would make from its yard right now: every neighbour weighed, the one
 * that moves the most lots. Null when no trip is worth making. Reads only (the Notice Board asks
 * it before dawn whether today's cart will need an escort).
 */
export function cartTrip(core: WorldCore, c: Caravan): { road: Road; pick: LotPick[] } | null {
  const S = core.state, tc = S.trade, cls = tc.classes[c.kind];
  const roads = roadsOf(S.roads, c.home);
  let bestRoad: Road | null = null, bestPick: LotPick[] = [], bestScore = 0;
  for (let i = 0; i < roads.length; i++) {
    const to = otherEnd(roads[i], c.home);
    if (embargoed(core, c.home, to)) continue;
    const out = pickLotList(core, c.home, to, cls.slots, NEVER, c.id);
    const back = pickLotList(core, to, c.home, cls.slots, NEVER, c.id);
    const urgent = (out.length > 0 && shortOf(core, to, out)) || (back.length > 0 && shortOf(core, c.home, back));
    // Do not haul what the far town cannot pay for: its spare coin plus whatever it can give in barter.
    // A hungry town is sent food it cannot pay for yet, on credit (`relief`).
    const budget = Math.max(0, core.sims[to].state.treasury - treasuryFloor(core, to)) + valueAt(core, to, back)
      + creditRoom(core, to, c.home);
    while (out.length > 0 && saleValueAt(core, c.home, to, out) > budget) out.pop();
    if (out.length < tc.minLots && !(urgent && out.length + back.length > 0)) continue;
    const score = out.length + back.length;
    if (score > bestScore) {
      bestScore = score;
      bestRoad = roads[i];
      bestPick = tallyLots(out);
    }
  }
  return bestRoad ? { road: bestRoad, pick: bestPick } : null;
}

/** Morning in the yard: is there a trip worth making, and to whom? */
function decide(core: WorldCore, c: Caravan): void {
  const S = core.state, tc = S.trade, now = S.minute;
  const wait = (): void => { c.phaseSince = now; c.phaseDeadline = nextAt(now, tc.loadAt); };
  if (dayOf(now) < c.restUntilDay) return wait();
  const roads = roadsOf(S.roads, c.home);
  if (roads.length === 0) return wait();
  const cls = tc.classes[c.kind];

  if (c.kind === 'peddler') {
    // Best margin wins; with nothing worth carrying the peddler walks on anyway, taking the roads in turn.
    const free = Math.max(0, cls.slots - lotsOf(core, c.cargo));
    let pick: LotPick[] = [], road = roads[c.trips % roads.length], best = 0;
    for (let i = 0; i < roads.length; i++) {
      const to = otherEnd(roads[i], c.home);
      const lots = pickLots(core, c.home, to, free, c.purse, c.id);
      if (countLots(lots) > best) {
        best = countLots(lots);
        pick = lots;
        road = roads[i];
      }
    }
    c.dest = otherEnd(road, c.home);
    c.road = road.id;
    c.s = endS(road, c.home);
    c.tripStart = now;
    const prices = S.settlements[c.home].prices;
    for (let i = 0; i < pick.length; i++) {
      const g = pick[i].good;
      for (let k = 0; k < pick[i].lots; k++) {
        const cost = tc.lot[g] * prices[g];
        if (c.purse < cost) break;
        const got = moveGoods(core, townOf(c.home), cargoOf(c.id), g, tc.lot[g], 'peddler buys');
        if (got <= 0) break;
        const paid = worldTransfer(core, purseOf(c.id), treasuryOf(c.home), got * prices[g], 'peddler buys');
        tally(core, c.home, 'exports', g, got);
        S.settlements[c.home].today.earned += paid;
        S.settlements[c.home].total.earned += paid;
        c.bought += paid;
      }
    }
    setPhase(core, c, 'loading', tc.loadMin);
    standing(core, c, c.home, c.dest);
    return;
  }

  // A chartered cart: weigh every neighbour, take the trip that moves the most.
  const trip = cartTrip(core, c);
  const bestRoad = trip ? trip.road : null, bestPick = trip ? trip.pick : [];
  if (!bestRoad) return wait();
  c.dest = otherEnd(bestRoad, c.home);
  c.road = bestRoad.id;
  c.s = endS(bestRoad, c.home);
  c.tripStart = now;
  // The float: working coin for the far end, never taken out of the wage money.
  const spare = Math.max(0, core.sims[c.home].state.treasury - treasuryFloor(core, c.home));
  c.floatOut = worldTransfer(core, treasuryOf(c.home), purseOf(c.id), Math.min(Math.max(0, cls.float - c.purse), spare), 'caravan float');
  // After a robbery the Guard Captain details a guard to ride along for a few days.
  c.escort = dayOf(now) <= c.escortUntilDay ? 1 : 0;
  // The town's own surplus goes aboard.
  for (let i = 0; i < bestPick.length; i++) {
    const g = bestPick[i].good;
    const got = moveGoods(core, townOf(c.home), cargoOf(c.id), g, bestPick[i].lots * tc.lot[g], 'caravan loads');
    c.own[g] += got;
  }
  setPhase(core, c, 'loading', tc.loadMin);
  standing(core, c, c.home, c.dest);
}

function depart(core: WorldCore, c: Caravan): void {
  const S = core.state, road = S.roads[c.road];
  if (!road) return limpHome(core, c, 'no road');
  // An embargo declared while the cart was loading: it never leaves the yard.
  if (c.kind === 'cart' && embargoed(core, c.home, c.dest)) return limpHome(core, c, 'embargo');
  pickUpNews(core, c, c.home, c.dest);
  startLeg(core, c, 'outbound');
  c.restUntilDay = dayOf(S.minute) + (c.kind === 'peddler' ? S.trade.peddlerRestDays : 0);
  core.emit({
    type: 'caravanDeparted', id: c.id, kind: c.kind, name: c.name, from: c.home, to: c.dest, road: c.road,
    cargo: cloneStock(c.cargo), lots: lotsOf(core, c.cargo),
    eta: S.minute + travelMinutesOn(road, S.trade.classes[c.kind].speed), deadline: c.phaseDeadline,
  });
}

function travel(core: WorldCore, c: Caravan): void {
  const S = core.state, tc = S.trade, road = S.roads[c.road];
  if (!road) return limpHome(core, c, 'no road');
  const to = c.phase === 'outbound' ? c.dest : c.home;
  const target = endS(road, to);
  let forced = false;
  if (S.minute >= c.phaseDeadline) {
    forced = true;
  } else {
    // Stopped by an ambush, or still shaking off the beasts that harried it.
    if (c.ambush !== 0 || S.minute < c.heldUntil) return;
    if (c.blocked && c.blockedMin < tc.maxBlockedMin) {
      c.blockedMin++;
      // The crew lay planks: after `maxBlockedMin` on one leg nothing holds the cart any longer.
      if (c.blockedMin >= tc.maxBlockedMin) {
        c.blocked = false;
        S.stats.forcedLegs++;
      }
      return;
    }
    const speed = tc.classes[c.kind].speed;
    if (Math.abs(target - c.s) > speed) {
      c.s += target > c.s ? speed : -speed;
      place(c, road);
      return;
    }
  }
  if (forced) S.stats.forcedLegs++;
  c.s = target;
  place(c, road);
  c.blocked = false;
  c.ambush = 0;
  c.heldUntil = 0;
  if (c.phase === 'outbound') arriveOut(core, c, forced);
  else arriveHome(core, c, forced);
}

function arriveOut(core: WorldCore, c: Caravan, forced: boolean): void {
  const tc = core.state.trade;
  const turnedBack = c.kind === 'cart' && embargoed(core, c.home, c.dest);
  c.turned = turnedBack;
  core.emit({ type: 'caravanArrived', id: c.id, at: c.dest, forced, turnedBack });
  deliverNews(core, c, c.dest);
  if (c.kind === 'peddler') {
    peddle(core, c);
    return;
  }
  if (c.kind === 'courier' && c.gift > 0) {
    // A Chief's gift: real coin, from one treasury to the other, by way of the rider's purse.
    const d = core.state.rules.diplomacy;
    const amount = worldTransfer(core, purseOf(c.id), treasuryOf(c.dest), c.gift, 'gift');
    c.gift = 0;
    core.state.stats.gifts++;
    core.state.stats.giftCoin += amount;
    core.emit({
      type: 'giftDelivered', from: c.home, to: c.dest, amount,
      regard: Math.min(d.giftMaxRegard, Math.floor(amount / Math.max(1, d.giftCoinPerRegard))),
    });
  }
  if (c.kind === 'cart' && !turnedBack) trade(core, c);
  // A cart turned back at an embargoed gate does not wait: it walks its load home.
  setPhase(core, c, 'trading', c.kind === 'courier' ? tc.courierRestMin : turnedBack ? 0 : tc.tradeMin);
  standing(core, c, c.dest, c.home);
}

function arriveHome(core: WorldCore, c: Caravan, forced: boolean): void {
  core.emit({ type: 'caravanArrived', id: c.id, at: c.home, forced, turnedBack: false });
  deliverNews(core, c, c.home);
  setPhase(core, c, 'unloading', c.kind === 'courier' ? 0 : core.state.trade.unloadMin);
}

function tally(core: WorldCore, s: SettlementId, side: 'imports' | 'exports', g: TradeGood, qty: number): void {
  const rec = core.state.settlements[s];
  rec.today[side][g] += qty;
  rec.total[side][g] += qty;
}

/**
 * The cart at the far gate: sell what it brought, buy what is dearer at home, settle the
 * difference in one payment, pay the tariff. The host treasury is never taken below its floor
 * (lots it cannot pay for stay on the cart) and the cart never spends coin it does not have.
 */
function trade(core: WorldCore, c: Caravan): void {
  const S = core.state, tc = S.trade, at = c.dest;
  const prices = S.settlements[at].prices;
  const cls = tc.classes[c.kind];
  // One entry per lot, so lots can be dropped one at a time.
  const sells: TradeGood[] = [];
  for (let i = 0; i < TRADE_GOODS.length; i++) {
    const g = TRADE_GOODS[i];
    for (let k = Math.floor(c.cargo[g] / tc.lot[g]); k > 0; k--) sells.push(g);
  }
  const buys: TradeGood[] = [];
  const picks = pickLots(core, at, c.home, cls.slots, NEVER, c.id);
  for (let i = 0; i < picks.length; i++) for (let k = 0; k < picks[i].lots; k++) buys.push(picks[i].good);
  const carried = sells.length;
  // What the cart is paid per good (food goes to a hungry town at the relief price).
  const paid = emptyStock();
  let relief = false;
  for (let i = 0; i < TRADE_GOODS.length; i++) {
    paid[TRADE_GOODS[i]] = salePrice(core, c.home, at, TRADE_GOODS[i]);
    if (paid[TRADE_GOODS[i]] < prices[TRADE_GOODS[i]]) relief = true;
  }
  const value = (list: TradeGood[], p: Prices): number => {
    let v = 0;
    for (let i = 0; i < list.length; i++) v += tc.lot[list[i]] * p[list[i]];
    return v;
  };
  const pct = gateTariff(S, c.home, at);
  const cash = Math.max(0, core.sims[at].state.treasury - treasuryFloor(core, at));
  // Relief: a hungry host that cannot pay takes the food now and owes the rest (no coin is made).
  const credit = creditRoom(core, at, c.home);
  // Only food is sold on credit: the promise never covers more than the grain and bread in the sale.
  const foodValue = (list: TradeGood[]): number => {
    let v = 0;
    for (let i = 0; i < list.length; i++) if (list[i] === 'grain' || list[i] === 'bread') v += tc.lot[list[i]] * paid[list[i]];
    return v;
  };
  let sale = 0, buy = 0, tariff = 0;
  for (let guard = 0; guard < 64; guard++) {
    sale = value(sells, paid);
    buy = value(buys, prices);
    tariff = Math.round((sale * pct) / 100);
    const unsold = carried - sells.length;
    const payable = cash + Math.min(credit, foodValue(sells));
    if (unsold + buys.length > cls.slots && buys.length > 0) buys.pop();
    else if (sale - buy > payable && sells.length > 0) sells.pop(); // the host cannot pay for this lot
    else if (c.purse + sale - buy - tariff < 0 && buys.length > 0) buys.pop(); // the cart cannot pay for this one
    else break;
  }
  const sold = emptyStock(), bought = emptyStock();
  for (let i = 0; i < sells.length; i++) {
    const g = sells[i];
    const n = moveGoods(core, cargoOf(c.id), townOf(at), g, tc.lot[g], 'caravan sells');
    sold[g] += n;
    c.own[g] = Math.max(0, c.own[g] - n);
    tally(core, at, 'imports', g, n);
    tally(core, c.home, 'exports', g, n);
  }
  for (let i = 0; i < buys.length; i++) {
    const g = buys[i];
    const n = moveGoods(core, townOf(at), cargoOf(c.id), g, tc.lot[g], 'caravan buys');
    bought[g] += n;
    tally(core, at, 'exports', g, n);
  }
  // Settle on what actually changed hands.
  sale = 0;
  buy = 0;
  for (let i = 0; i < TRADE_GOODS.length; i++) {
    sale += sold[TRADE_GOODS[i]] * paid[TRADE_GOODS[i]];
    buy += bought[TRADE_GOODS[i]] * prices[TRADE_GOODS[i]];
  }
  let net = 0;
  if (sale >= buy) {
    const due = sale - buy;
    net = worldTransfer(core, treasuryOf(at), purseOf(c.id), credit > 0 ? Math.min(due, cash) : due, 'caravan settlement');
    if (credit > 0 && due > net) owe(core, at, c.home, due - net);
  } else {
    net = -worldTransfer(core, purseOf(c.id), treasuryOf(at), buy - sale, 'caravan settlement');
  }
  tariff = worldTransfer(core, purseOf(c.id), treasuryOf(at), Math.round((sale * pct) / 100), 'tariff');
  const host = S.settlements[at];
  host.today.spent += sale; host.total.spent += sale;
  host.today.earned += buy; host.total.earned += buy;
  host.today.tariffs += tariff; host.total.tariffs += tariff;
  const home = S.settlements[c.home];
  home.today.earned += sale; home.total.earned += sale;
  home.today.spent += buy + tariff; home.total.spent += buy + tariff;
  c.sold += sale;
  c.bought += buy;
  c.tariffPaid += tariff;
  S.stats.lotsMoved += sells.length + buys.length;
  core.emit({ type: 'caravanTraded', id: c.id, at, sold, bought, saleValue: sale, buyValue: buy, tariff, net, relief: relief && sold.grain + sold.bread > 0 });
}

/** The peddler at a new town: sell what the town can pay for, pay the gate, settle in. */
function peddle(core: WorldCore, c: Caravan): void {
  const S = core.state, tc = S.trade, at = c.dest, from = c.home;
  const prices = S.settlements[at].prices;
  const pct = gateTariff(S, from, at);
  const sold = emptyStock();
  let sale = 0;
  for (let i = 0; i < TRADE_GOODS.length; i++) {
    const g = TRADE_GOODS[i];
    while (c.cargo[g] > 0) {
      const qty = Math.min(tc.lot[g], c.cargo[g]);
      const cost = qty * prices[g];
      if (core.sims[at].state.treasury - treasuryFloor(core, at) < cost) break;
      const n = moveGoods(core, cargoOf(c.id), townOf(at), g, qty, 'peddler sells');
      if (n <= 0) break;
      sale += worldTransfer(core, treasuryOf(at), purseOf(c.id), n * prices[g], 'peddler sells');
      sold[g] += n;
      tally(core, at, 'imports', g, n);
      S.stats.lotsMoved++;
    }
  }
  const tariff = worldTransfer(core, purseOf(c.id), treasuryOf(at), Math.round((sale * pct) / 100), 'tariff');
  // Lodging, fodder and a stall fee: whatever the peddler made above a working purse stays in town.
  const fees = worldTransfer(core, purseOf(c.id), treasuryOf(at), Math.max(0, c.purse - tc.classes.peddler.float), 'peddler lodging');
  const host = S.settlements[at];
  host.today.spent += sale; host.total.spent += sale;
  host.today.tariffs += tariff; host.total.tariffs += tariff;
  host.today.earned += fees; host.total.earned += fees;
  c.sold += sale;
  c.tariffPaid += tariff;
  c.trips++;
  S.stats.trips++;
  core.emit({ type: 'caravanTraded', id: c.id, at, sold, bought: emptyStock(), saleValue: sale, buyValue: 0, tariff, net: sale });
  // This town is home now.
  c.home = at;
  setPhase(core, c, 'trading', tc.tradeMin);
}

function unload(core: WorldCore, c: Caravan): void {
  const S = core.state;
  const imports = emptyStock();
  for (let i = 0; i < GOODS.length; i++) {
    const g = GOODS[i];
    if (c.cargo[g] <= 0) continue;
    const own = Math.min(c.own[g], c.cargo[g]);
    const n = moveGoods(core, cargoOf(c.id), townOf(c.home), g, c.cargo[g], 'caravan unloads');
    imports[g] = Math.max(0, n - own);
    if (g !== 'shards' && imports[g] > 0) tally(core, c.home, 'imports', g, imports[g]);
  }
  c.own = emptyStock();
  const floatOut = c.floatOut;
  const returned = worldTransfer(core, purseOf(c.id), treasuryOf(c.home), c.purse, 'caravan dividend');
  c.dividends += returned - floatOut;
  c.trips++;
  S.stats.trips++;
  core.emit({
    type: 'caravanReturned', id: c.id, home: c.home, imports, returned, dividend: returned - floatOut, limped: false,
    reason: c.turned ? 'turned back' : 'home',
  });
  goIdle(core, c);
}

/**
 * The backstop. A cart or courier that cannot finish its trip is brought home through the ledger:
 * every sack aboard goes into the home barn, every coin into the home treasury. A peddler, who
 * owns what it carries, is simply set down at the town it was walking to.
 */
export function limpHome(core: WorldCore, c: Caravan, reason: string): void {
  const S = core.state;
  if (c.phase === 'idle') return;
  c.limps++;
  S.stats.limps++;
  if (c.kind === 'peddler') {
    const road = S.roads[c.road];
    if (road && c.phase !== 'trading') {
      c.home = c.dest;
      c.s = endS(road, c.home);
    }
    core.emit({ type: 'caravanReturned', id: c.id, home: c.home, imports: emptyStock(), returned: 0, dividend: 0, limped: true, reason });
    goIdle(core, c);
    return;
  }
  const imports = emptyStock();
  for (let i = 0; i < GOODS.length; i++) {
    const g = GOODS[i];
    if (c.cargo[g] <= 0) continue;
    const own = Math.min(c.own[g], c.cargo[g]);
    const n = moveGoods(core, cargoOf(c.id), townOf(c.home), g, c.cargo[g], 'caravan limps home');
    imports[g] = Math.max(0, n - own);
    if (g !== 'shards' && imports[g] > 0) tally(core, c.home, 'imports', g, imports[g]);
  }
  c.own = emptyStock();
  c.news = [];
  const floatOut = c.floatOut;
  const returned = worldTransfer(core, purseOf(c.id), treasuryOf(c.home), c.purse, 'caravan limps home');
  c.dividends += returned - floatOut;
  core.emit({ type: 'caravanReturned', id: c.id, home: c.home, imports, returned, dividend: returned - floatOut, limped: true, reason });
  goIdle(core, c);
}

function tickCaravan(core: WorldCore, c: Caravan): void {
  const S = core.state, now = S.minute;
  if (c.phase !== 'idle' && c.tripStart >= 0 && now - c.tripStart > S.trade.maxTripMin) return limpHome(core, c, 'overdue');
  switch (c.phase) {
    case 'idle':
      if (c.kind !== 'courier' && now >= c.phaseDeadline) decide(core, c);
      break;
    case 'loading':
      if (now >= c.phaseDeadline) depart(core, c);
      break;
    case 'outbound':
    case 'inbound':
      travel(core, c);
      break;
    case 'trading':
      if (now < c.phaseDeadline) break;
      if (c.kind === 'peddler') {
        goIdle(core, c);
      } else if (!S.roads[c.road]) {
        limpHome(core, c, 'no road');
      } else {
        pickUpNews(core, c, c.dest, c.home);
        startLeg(core, c, 'inbound');
      }
      break;
    case 'unloading':
      if (now >= c.phaseDeadline) unload(core, c);
      break;
  }
}

/** Record that `debtor` owes `creditor` `amount` more for food it could not pay for. */
function owe(core: WorldCore, debtor: SettlementId, creditor: SettlementId, amount: number): void {
  const r = relationOf(core.state, debtor, creditor);
  if (!r || amount <= 0) return;
  r.debt += debtor === r.a ? amount : -amount;
  if (r.debtDay === 0) r.debtDay = dayOf(core.state.minute);
  core.state.stats.creditGiven += amount;
  core.emit({ type: 'reliefCredit', debtor, creditor, credit: amount, repaid: 0, forgiven: 0, owed: debtOf(r, debtor) });
}

/** One sim-minute for every caravan, in id order. */
export function tickCaravans(core: WorldCore): void {
  const list = core.state.caravans;
  for (let i = 0; i < list.length; i++) tickCaravan(core, list[i]);
}

/**
 * Send a rider with the news from one town to a neighbour. Reuses an idle courier stabled at
 * `from`, or hires one (with `cap` > 0: only while the town keeps fewer riders than that).
 * Returns null when no road joins the two or no rider can be spared.
 */
export function dispatchCourier(core: WorldCore, from: SettlementId, to: SettlementId, cap = 0): Caravan | null {
  const S = core.state;
  if (!core.sims[from] || !core.sims[to]) return null;
  const road = roadBetween(S.roads, from, to);
  if (!road) return null;
  let c: Caravan | null = null;
  for (let i = 0; i < S.caravans.length; i++) {
    const k = S.caravans[i];
    if (k.kind === 'courier' && k.home === from && k.phase === 'idle') {
      c = k;
      break;
    }
  }
  if (!c) {
    if (cap > 0 && S.caravans.filter((k) => k.kind === 'courier' && k.home === from).length >= cap) return null;
    c = createCaravan(core, 'courier', `${S.settlements[from].name} Courier`, from);
  }
  c.dest = to;
  c.road = road.id;
  c.s = endS(road, from);
  c.tripStart = S.minute;
  // A rider is gone the minute he is sent: his saddlebag holds what the town knows right now.
  core.emit({ type: 'caravanLoading', id: c.id, kind: c.kind, name: c.name, at: from, to, leavesAt: S.minute });
  depart(core, c);
  return c;
}

/** The embodiment says the road ahead of a caravan is (or is no longer) impassable. */
export function reportBlocked(core: WorldCore, id: number, blocked: boolean): void {
  const list = core.state.caravans;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (c.id !== id) continue;
    if (c.phase !== 'outbound' && c.phase !== 'inbound') return;
    c.blocked = blocked && c.blockedMin < core.state.trade.maxBlockedMin;
  }
}
