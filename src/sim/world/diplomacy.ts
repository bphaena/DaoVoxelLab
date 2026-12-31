/**
 * Diplomacy (plan §6.9): what two towns that share a road think of each other.
 *
 * One `Relation` per unordered pair. `regard` runs -100 .. 100 and stands for a stance:
 *
 *   allied  >= 50   tariff  0 %   joint warden sweeps
 *   cordial >= 10   tariff  5 %
 *   tense   >= -30  tariff 15 %   contracts for the other town pay less Standing
 *   feud    <  -30  tariff 30 %   and at -60 a two-day embargo
 *
 * Every morning regard drifts a point or two toward where the pair "settles": the two Chiefs'
 * seeded temperaments, a bonus while carts trade, a penalty for tariffs above the customary 5 %
 * and for a running embargo. Incidents move it at once: a cart robbed on the other town's road,
 * food sold at the price cap in a Famine, relief sent on credit, a Feast, a warden sweep, a gift,
 * a decree. A sitting Chief who is not the player reacts on their own (matches a tariff, declares
 * and lifts embargoes, sends a peace gift); the player Chief does it by hand through
 * `setTariff`, `sendGift`, `declareEmbargo` and `liftEmbargo`.
 *
 * An embargo closes the two gates to each other's chartered carts: none loads for the other town,
 * and one already on the road is turned back at the gate and walks its load home. The peddler,
 * who is neither town's man, and the couriers still pass, so news and gifts get through.
 *
 * Nothing here can halt the realm: an embargo has an end, cannot be renewed at once, and is
 * suspended the morning either town goes hungry.
 */
import { DAY, dayOf, minuteOfDay } from '../clock';
import { rngFork, rngInt } from '../rng';
import { PLAYER } from '../types';
import { debtOf, dispatchCourier, gateTariff, relationOf, stanceOf } from './caravan';
import type { WorldCore } from './core';
import { famineAt, foodReserve, foodStock, hungry, playerIsChief, treasuryFloor } from './core';
import { caravanById, purseOf, treasuryOf, worldTransfer } from './ledger';
import { asWord, postNews } from './news';
import type { NewsSpec } from './news';
import { otherEnd, roadBetween, roadsOf } from './road';
import type { ActionResult, NewsItem, Relation, SettlementId, WorldEvent } from './types';

/** Minute of day the Chiefs take stock of their neighbours (before the boards and the yards). */
export const DIPLOMACY_AT = 240;

const nameOf = (core: WorldCore, s: SettlementId): string => core.state.settlements[s].name;
const ok = (): ActionResult => ({ ok: true, reason: '' });
const no = (reason: string): ActionResult => ({ ok: false, reason });

/** Towns joined to `s` by a road, each once, in road order. */
export function neighboursOf(core: WorldCore, s: SettlementId): SettlementId[] {
  const out: SettlementId[] = [];
  const roads = roadsOf(core.state.roads, s);
  for (let i = 0; i < roads.length; i++) {
    const o = otherEnd(roads[i], s);
    if (out.indexOf(o) < 0) out.push(o);
  }
  return out;
}

/**
 * Something the neighbours should hear soon: posted in `origin` and sent ahead by courier to
 * `to` (default: every neighbour), so it outruns the carts. A town keeps only so many riders;
 * when none can be spared the news waits for the next cart.
 */
export function urgentNews(core: WorldCore, origin: SettlementId, spec: NewsSpec, to?: SettlementId[]): NewsItem {
  const item = postNews(core, origin, spec);
  const list = to ?? neighboursOf(core, origin);
  for (let i = 0; i < list.length; i++) {
    if (list[i] !== origin) dispatchCourier(core, origin, list[i], core.state.rules.diplomacy.couriersPerTown);
  }
  return item;
}

// ---------------------------------------------------------------------------- regard

/** A Chief's temperament toward neighbours: seeded by the town and by who sits in the seat. The player has none. */
export function temperOf(core: WorldCore, s: SettlementId): number {
  const holder = core.sims[s].state.office.holder;
  if (holder === PLAYER) return 0;
  const span = core.state.rules.diplomacy.temperSpan;
  const h = rngFork(core.state.seed, `temper:${s}:${holder}`);
  rngInt(h, 2);
  return rngInt(h, 2 * span + 1) - span;
}

/** Where a pair's regard settles if nothing else happens. */
export function settleRegard(core: WorldCore, r: Relation): number {
  const S = core.state, d = S.rules.diplomacy, day = dayOf(S.minute);
  const customary = d.tariff.cordial;
  let t = d.startRegard + temperOf(core, r.a) + temperOf(core, r.b);
  if (r.tradedDay >= day - 1) t += d.tradeBonus;
  t -= Math.round((Math.max(0, gateTariff(S, r.b, r.a) - customary) + Math.max(0, gateTariff(S, r.a, r.b) - customary)) / 2);
  if (r.embargoUntil > S.minute) t -= 20;
  return Math.max(-100, Math.min(100, t));
}

function announce(core: WorldCore, r: Relation, reason: string, blame: SettlementId = -1): void {
  const e: WorldEvent & { type: 'relationChanged' } = {
    type: 'relationChanged', a: r.a, b: r.b, regard: r.regard, stance: r.stance, tariff: r.tariff, embargoUntil: r.embargoUntil, reason,
  };
  if (blame === r.a || blame === r.b) e.blame = blame;
  core.emit(e);
}

/** How many days back an incident still counts as the reason a stance changed. */
const CAUSE_DAYS = 3;

/** The newest incident that moved regard the given way (`sign` < 0: for the worse), within `days` (0: however old). */
function incidentBehind(core: WorldCore, r: Relation, sign: number, days = 0): string {
  const day = dayOf(core.state.minute);
  for (let i = r.incidents.length - 1; i >= 0; i--) {
    const inc = r.incidents[i];
    if (days > 0 && day - inc.day > days) break;
    if (inc.delta !== 0 && (inc.delta < 0) === (sign < 0)) return inc.text;
  }
  return '';
}

/** Why regard is drifting the way it is: the heaviest term of `settleRegard` on that side. */
function driftCause(core: WorldCore, r: Relation, sign: number): string {
  const S = core.state, d = S.rules.diplomacy, day = dayOf(S.minute);
  const a = nameOf(core, r.a), b = nameOf(core, r.b);
  if (sign >= 0) return r.tradedDay >= day - 1 ? `carts are trading between ${a} and ${b} again` : `the quarrel between ${a} and ${b} has had time to cool`;
  if (r.embargoUntil > S.minute) return `a gate is still closed between ${a} and ${b}`;
  const customary = d.tariff.cordial;
  if (gateTariff(S, r.b, r.a) > customary) return `${a}'s gate takes ${gateTariff(S, r.b, r.a)}% from ${b}'s carts, above the customary ${customary}%`;
  if (gateTariff(S, r.a, r.b) > customary) return `${b}'s gate takes ${gateTariff(S, r.a, r.b)}% from ${a}'s carts, above the customary ${customary}%`;
  if (r.tradedDay < day - 1) return `no cart has traded between ${a} and ${b} of late`;
  return `the Chiefs of ${a} and ${b} do not get on`;
}

/**
 * Re-read the stance from the regard. Returns true when it changed (the customary tariff with it).
 * `sign`: which way regard has just moved; `why`: the incident that moved it, when one did.
 */
function restance(core: WorldCore, r: Relation, sign = 0, why = ''): boolean {
  const rules = core.state.rules;
  const stance = stanceOf(rules, r.regard), slack = rules.diplomacy.stanceSlack;
  if (stance === r.stance) return false;
  // Hold the old stance until regard is clear of the line, so a relation hovering there does not flap.
  if (stanceOf(rules, r.regard - slack) === r.stance || stanceOf(rules, r.regard + slack) === r.stance) return false;
  r.stance = stance;
  r.tariff = rules.diplomacy.tariff[stance];
  postNews(core, r.a, {
    kind: 'tariff', about: nameOf(core, r.b), weight: 3,
    detail: `${nameOf(core, r.a)} and ${nameOf(core, r.b)} are ${stance === 'feud' ? 'at feud' : stance}: the gates take ${r.tariff}% of a cart's sales`,
    cause: why !== '' ? why : incidentBehind(core, r, sign, CAUSE_DAYS) || driftCause(core, r, sign),
  });
  return true;
}

/**
 * An incident: regard moves at once and the Ledger remembers why. `blame` is the town at fault
 * when the incident costs regard (the other town's grievance); it rides on `relationChanged`.
 */
export function shiftRegard(core: WorldCore, a: SettlementId, b: SettlementId, delta: number, text: string, blame: SettlementId = -1): void {
  const r = relationOf(core.state, a, b);
  if (!r) return;
  const d = core.state.rules.diplomacy;
  const before = r.regard;
  r.regard = Math.max(-100, Math.min(100, Math.round(r.regard + delta)));
  r.incidents.push({ day: dayOf(core.state.minute), text, delta: r.regard - before });
  if (r.incidents.length > d.incidentsKept) r.incidents.splice(0, r.incidents.length - d.incidentsKept);
  restance(core, r, r.regard - before, r.regard !== before ? text : '');
  announce(core, r, text, delta < 0 ? blame : -1);
}

/** The public door on `shiftRegard` (the bridge: what a town hears of a neighbour's Chief). */
export function adjustRegard(core: WorldCore, a: SettlementId, b: SettlementId, delta: number, reason: string, blame: SettlementId = -1): number | null {
  const r = a === b ? null : relationOf(core.state, a, b);
  const n = Number.isFinite(delta) ? Math.round(delta) : 0;
  if (!r || n === 0) return null;
  shiftRegard(core, a, b, n, asWord(reason) === '' ? 'word from the road' : reason, blame);
  return r.regard;
}

// ---------------------------------------------------------------------------- embargo

function startEmbargo(core: WorldCore, r: Relation, by: SettlementId, regardCost: number): void {
  const S = core.state, d = S.rules.diplomacy;
  const other = by === r.a ? r.b : r.a;
  r.embargoUntil = S.minute + d.embargoDays * DAY;
  r.embargoBy = by;
  S.stats.embargoes++;
  const text = `${nameOf(core, by)} closed its gate to ${nameOf(core, other)}'s carts for ${d.embargoDays} days`;
  // What the two towns last fell out over, or simply that they are at feud.
  const cause = incidentBehind(core, r, -1) || `${nameOf(core, r.a)} and ${nameOf(core, r.b)} are at feud`;
  urgentNews(core, by, { kind: 'embargo', about: nameOf(core, other), weight: 5, detail: text, cause }, [other]);
  shiftRegard(core, r.a, r.b, -regardCost, text, by);
}

function endEmbargo(core: WorldCore, r: Relation, text: string): void {
  const S = core.state, d = S.rules.diplomacy;
  const by = r.embargoBy >= 0 ? r.embargoBy : r.a;
  const other = by === r.a ? r.b : r.a;
  r.embargoUntil = 0;
  r.embargoBy = -1;
  r.embargoRestDay = dayOf(S.minute) + d.embargoRestDays;
  r.incidents.push({ day: dayOf(S.minute), text, delta: 0 });
  if (r.incidents.length > d.incidentsKept) r.incidents.splice(0, r.incidents.length - d.incidentsKept);
  urgentNews(core, by, { kind: 'embargo_lifted', about: nameOf(core, other), weight: 4, detail: asWord(text) }, [other]);
  announce(core, r, text);
}

// ---------------------------------------------------------------------------- gifts

/** Put a gift on a courier: real coin out of `from`'s spare treasury. Returns the courier id, or -1. */
function dispatchGift(core: WorldCore, from: SettlementId, to: SettlementId, amount: number): number {
  const spare = Math.max(0, core.sims[from].state.treasury - treasuryFloor(core, from));
  const n = Math.min(Math.floor(amount), spare);
  if (n <= 0 || !roadBetween(core.state.roads, from, to)) return -1;
  const rider = dispatchCourier(core, from, to, core.state.rules.diplomacy.couriersPerTown);
  if (!rider) return -1;
  rider.gift = worldTransfer(core, treasuryOf(from), purseOf(rider.id), n, 'gift');
  return rider.id;
}

// ---------------------------------------------------------------------------- the daily round

function repayDebt(core: WorldCore, r: Relation): void {
  if (r.debt === 0) return;
  const S = core.state, day = dayOf(S.minute);
  const debtor = r.debt > 0 ? r.a : r.b, creditor = r.debt > 0 ? r.b : r.a;
  let owed = Math.abs(r.debt), repaid = 0, forgiven = 0;
  // A town pays what it owes out of its spare coin once it is no longer hungry.
  if (!hungry(core, debtor)) {
    const spare = Math.max(0, core.sims[debtor].state.treasury - treasuryFloor(core, debtor));
    repaid = worldTransfer(core, treasuryOf(debtor), treasuryOf(creditor), Math.min(owed, spare), 'relief repaid');
    owed -= repaid;
    S.stats.creditRepaid += repaid;
  }
  // An old debt is written off. So is one that has run to its limit while the debtor's granary
  // is all but empty: a creditor who held it to the day would starve its neighbour over a promise.
  const breadLot = S.trade.lot.bread * S.settlements[debtor].prices.bread;
  const dire = foodStock(core.sims[debtor]) * 100 < foodReserve(core.sims[debtor]) * S.rules.relief.direPct;
  const spent = dire && S.rules.relief.creditMax - owed < breadLot;
  if (owed > 0 && (spent || (r.debtDay > 0 && day - r.debtDay >= S.rules.relief.forgiveDays))) {
    forgiven = owed;
    owed = 0;
    S.stats.creditForgiven += forgiven;
  }
  r.debt = owed === 0 ? 0 : debtor === r.a ? owed : -owed; // never -0: the state must round-trip through JSON
  if (owed === 0) r.debtDay = 0;
  if (repaid > 0 || forgiven > 0) core.emit({ type: 'reliefCredit', debtor, creditor, credit: 0, repaid, forgiven, owed });
  if (forgiven > 0) {
    shiftRegard(core, r.a, r.b, -S.rules.relief.forgiveRegard, `${nameOf(core, creditor)} wrote off ${forgiven} coin of ${nameOf(core, debtor)}'s famine debt`);
  }
}

function daily(core: WorldCore, r: Relation): void {
  const S = core.state, d = S.rules.diplomacy, day = dayOf(S.minute);
  const customary = d.tariff.cordial;
  const npcA = !playerIsChief(core, r.a), npcB = !playerIsChief(core, r.b);

  repayDebt(core, r);

  // Hunger ends a quarrel: no embargo is held against a town whose granary is failing.
  if (r.embargoUntil > S.minute && S.rules.relief.liftsEmbargo && (hungry(core, r.a) || hungry(core, r.b))) {
    const who = hungry(core, r.a) ? r.a : r.b;
    endEmbargo(core, r, `The gates reopened: ${nameOf(core, who)} is going hungry`);
  }

  // A Chief answers a tariff above custom with the same, and drops it when the other side relents.
  const sides: [SettlementId, SettlementId, boolean][] = [[r.a, r.b, npcA], [r.b, r.a, npcB]];
  for (let i = 0; i < sides.length; i++) {
    const [me, them, npc] = sides[i];
    if (!npc) continue;
    const theirs = them === r.a ? r.decreeA : r.decreeB;
    const mine = me === r.a ? r.decreeA : r.decreeB;
    const want = theirs > Math.max(customary, r.tariff) ? theirs : -1;
    if (want === mine) continue;
    if (me === r.a) r.decreeA = want; else r.decreeB = want;
    const text = want >= 0
      ? `${nameOf(core, me)} answered with a ${want}% tariff of its own`
      : `${nameOf(core, me)} let its tariff fall back to custom`;
    r.incidents.push({ day, text, delta: 0 });
    if (r.incidents.length > d.incidentsKept) r.incidents.splice(0, r.incidents.length - d.incidentsKept);
    const cause = want >= 0
      ? `${nameOf(core, them)}'s gate takes ${want}% from ${nameOf(core, me)}'s carts`
      : `${nameOf(core, them)} no longer takes more than custom from ${nameOf(core, me)}'s carts`;
    postNews(core, me, { kind: 'tariff', about: nameOf(core, them), weight: 3, detail: text, cause });
    announce(core, r, text);
  }

  // The drift.
  const target = settleRegard(core, r);
  const gap = target - r.regard;
  if (gap !== 0) {
    const step = Math.min(Math.abs(gap), Math.abs(gap) > 20 ? 2 * d.drift : d.drift);
    r.regard += gap > 0 ? step : -step;
    if (restance(core, r, gap)) announce(core, r, `${nameOf(core, r.a)} and ${nameOf(core, r.b)} are now ${r.stance === 'feud' ? 'at feud' : r.stance}`);
  }

  // The angrier Chief (never the player: they decide for themselves).
  const angry = temperOf(core, r.a) <= temperOf(core, r.b) ? (npcA ? r.a : npcB ? r.b : -1) : (npcB ? r.b : npcA ? r.a : -1);
  if (r.embargoUntil > S.minute) {
    if (r.embargoBy >= 0 && !playerIsChief(core, r.embargoBy) && r.regard >= d.embargoLiftAt) {
      endEmbargo(core, r, `${nameOf(core, r.embargoBy)} lifted its embargo`);
    }
  } else if (angry >= 0 && r.regard <= d.embargoAt && day >= r.embargoRestDay && !hungry(core, r.a) && !hungry(core, r.b)) {
    startEmbargo(core, r, angry, 0);
  } else if (r.stance === 'feud') {
    // A feud is bad for business: the better-off Chief sends a peace gift now and then.
    const spare = (s: SettlementId): number => core.sims[s].state.treasury - treasuryFloor(core, s);
    const giver = npcA && (!npcB || spare(r.a) >= spare(r.b)) ? r.a : npcB ? r.b : -1;
    if (giver >= 0 && spare(giver) >= 3 * d.peaceGift && day - S.settlements[giver].giftDay >= d.peaceGiftEveryDays) {
      if (dispatchGift(core, giver, giver === r.a ? r.b : r.a, d.peaceGift) >= 0) S.settlements[giver].giftDay = day;
    }
  }
}

/** One sim-minute of diplomacy: embargoes run out on the minute, the rest happens once a morning. */
export function tickDiplomacy(core: WorldCore): void {
  const S = core.state, list = S.relations;
  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    if (r.embargoUntil > 0 && S.minute >= r.embargoUntil) endEmbargo(core, r, `The embargo between ${nameOf(core, r.a)} and ${nameOf(core, r.b)} ran out`);
  }
  if (minuteOfDay(S.minute) !== DIPLOMACY_AT) return;
  for (let i = 0; i < list.length; i++) daily(core, list[i]);
}

// ---------------------------------------------------------------------------- what the realm's events mean to the Chiefs

export function diplomacyOnEvent(core: WorldCore, e: WorldEvent): void {
  const S = core.state, d = S.rules.diplomacy, day = dayOf(S.minute);
  switch (e.type) {
    case 'caravanTraded': {
      const c = caravanById(core, e.id);
      if (!c) return;
      const r = relationOf(S, c.home, e.at);
      if (!r) return;
      if (e.saleValue > 0 || e.buyValue > 0) r.tradedDay = day;
      const food = e.sold.grain + e.sold.bread;
      if (food <= 0 || !famineAt(S, e.at)) return;
      const p = S.settlements[e.at].prices, cap = S.trade.cap;
      const atCap = (e.sold.grain > 0 && p.grain >= cap.grain) || (e.sold.bread > 0 && p.bread >= cap.bread);
      if (atCap && !e.relief && r.gougedDay !== day) {
        r.gougedDay = day;
        shiftRegard(core, r.a, r.b, -d.gougeRegard, `${c.name} sold food at the price cap in ${nameOf(core, e.at)}'s Famine`, c.home);
      } else if ((e.relief || !atCap) && r.reliefDay !== day) {
        r.reliefDay = day;
        shiftRegard(core, r.a, r.b, 1, `${c.name} brought food through ${nameOf(core, e.at)}'s Famine`);
      }
      return;
    }
    case 'reliefCredit': {
      if (e.credit <= 0) return;
      const r = relationOf(S, e.debtor, e.creditor);
      if (!r || r.reliefDay === day) return;
      r.reliefDay = day;
      shiftRegard(core, r.a, r.b, d.reliefRegard, `${nameOf(core, e.creditor)} sent ${nameOf(core, e.debtor)} food on credit`);
      return;
    }
    case 'giftDelivered': {
      const text = `${nameOf(core, e.from)} sent ${nameOf(core, e.to)} a gift of ${e.amount} coin`;
      const rel = relationOf(S, e.from, e.to);
      // A gift between towns at feud is a peace offering: a feud is bad for business.
      const cause = rel && rel.stance === 'feud' ? `${nameOf(core, e.from)} and ${nameOf(core, e.to)} are at feud, and a feud is bad for trade` : undefined;
      postNews(core, e.to, { kind: 'gift', about: nameOf(core, e.from), weight: 3, detail: text, cause });
      shiftRegard(core, e.from, e.to, e.regard, text);
      return;
    }
    case 'macroStarted': {
      if (e.kind !== 'feast') return;
      const near = neighboursOf(core, e.settlement);
      for (let i = 0; i < near.length; i++) {
        shiftRegard(core, e.settlement, near[i], d.feastRegard, `${nameOf(core, e.settlement)} keeps a Feast and its neighbours are welcome`);
      }
      return;
    }
    case 'newsArrived': {
      // Word of what the player did reaches a town whose neighbour they rule (plan §6.9).
      const crime = e.item.kind === 'stole_from', service = e.item.kind === 'slew';
      if (e.item.about !== 'player' || (!crime && !service)) return;
      const near = neighboursOf(core, e.at);
      for (let i = 0; i < near.length; i++) {
        if (!playerIsChief(core, near[i])) continue;
        if (crime) shiftRegard(core, e.at, near[i], -5, `${nameOf(core, near[i])}'s Chief is named a cart robber`, near[i]);
        else shiftRegard(core, e.at, near[i], 3, `${nameOf(core, near[i])}'s Chief did the road a service`);
      }
      return;
    }
    default:
      return;
  }
}

// ---------------------------------------------------------------------------- the Chief Desk (player)

function seat(core: WorldCore, s: SettlementId, other: SettlementId): { r: Relation | null; why: string } {
  if (!core.sims[s] || !core.sims[other] || s === other) return { r: null, why: 'No such town' };
  if (!playerIsChief(core, s)) return { r: null, why: `You are not the Chief of ${nameOf(core, s)}` };
  const r = relationOf(core.state, s, other);
  if (!r) return { r: null, why: `No road joins ${nameOf(core, s)} and ${nameOf(core, other)}` };
  return { r, why: '' };
}

/**
 * The player Chief of `s` sets what its gate takes from `other`'s carts: 0 .. `tariffMax` % of
 * their sales, or -1 to fall back to custom. Raising it above custom costs regard at once and
 * every day it stands; the other Chief answers in kind.
 */
export function setTariff(core: WorldCore, s: SettlementId, other: SettlementId, pct: number): ActionResult {
  const { r, why } = seat(core, s, other);
  if (!r) return no(why);
  const d = core.state.rules.diplomacy;
  if (!Number.isFinite(pct)) return no('Not a tariff');
  const want = pct < 0 ? -1 : Math.min(d.tariffMax, Math.round(pct));
  const before = gateTariff(core.state, other, s);
  if (s === r.a) r.decreeA = want; else r.decreeB = want;
  const after = gateTariff(core.state, other, s);
  const text = `${nameOf(core, s)} set its gate tariff on ${nameOf(core, other)}'s carts to ${after}%`;
  postNews(core, s, { kind: 'tariff', about: nameOf(core, other), weight: 3, detail: text });
  const delta = after > before ? -Math.ceil((after - before) / 5) : after < before ? 1 : 0;
  shiftRegard(core, r.a, r.b, delta, text, s);
  return ok();
}

/** The player Chief of `s` sends `other` a gift of real treasury coin by courier. */
export function sendGift(core: WorldCore, s: SettlementId, other: SettlementId, amount: number): ActionResult & { courier: number } {
  const { r, why } = seat(core, s, other);
  if (!r) return { ...no(why), courier: -1 };
  const d = core.state.rules.diplomacy;
  const n = Number.isFinite(amount) ? Math.floor(amount) : 0;
  if (n < d.giftMin) return { ...no(`A gift is at least ${d.giftMin} coin`), courier: -1 };
  const spare = Math.max(0, core.sims[s].state.treasury - treasuryFloor(core, s));
  if (spare < n) return { ...no(`The treasury can spare only ${spare} coin above its wage money`), courier: -1 };
  const courier = dispatchGift(core, s, other, n);
  if (courier < 0) return { ...no('No rider can be spared today'), courier: -1 };
  return { ...ok(), courier };
}

/** The player Chief of `s` closes the gate to `other`'s carts for `embargoDays`. */
export function declareEmbargo(core: WorldCore, s: SettlementId, other: SettlementId): ActionResult {
  const { r, why } = seat(core, s, other);
  if (!r) return no(why);
  const S = core.state;
  if (r.embargoUntil > S.minute) return no('The gates are already closed');
  if (dayOf(S.minute) < r.embargoRestDay) return no(`The council will not close the gates again before day ${r.embargoRestDay}`);
  if (S.rules.relief.liftsEmbargo && (hungry(core, s) || hungry(core, other))) {
    return no(`${nameOf(core, hungry(core, other) ? other : s)} is going hungry: the council will not close the gates`);
  }
  startEmbargo(core, r, s, S.rules.diplomacy.embargoRegard);
  return ok();
}

/** The player Chief of `s` reopens the gate (only the town that closed it can). */
export function liftEmbargo(core: WorldCore, s: SettlementId, other: SettlementId): ActionResult {
  const { r, why } = seat(core, s, other);
  if (!r) return no(why);
  if (r.embargoUntil <= core.state.minute) return no('No embargo is running');
  if (r.embargoBy !== s) return no(`It is ${nameOf(core, other)}'s embargo to lift`);
  endEmbargo(core, r, `${nameOf(core, s)} lifted its embargo`);
  return ok();
}

/** Coin one town owes another for food on credit (0 when none). */
export function debtBetween(core: WorldCore, debtor: SettlementId, creditor: SettlementId): number {
  const r = relationOf(core.state, debtor, creditor);
  return r ? debtOf(r, debtor) : 0;
}
