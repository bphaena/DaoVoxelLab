/**
 * The realm's promises, recomputed from raw state (never from `world.audit()`), for every world
 * suite: both coin identities, both goods identities and the items identity (`expectHonest`), and
 * an end to everything that can begin (`expectBounded`).
 */
import { expect } from 'vitest';
import { DAY, GOODS, anyNegative, auditGoods, coinTotal, dayOf, emptyStock, minuteOfDay } from '../src/sim';
import type { Stock } from '../src/sim';
import { BAG_SLOTS, ITEM_KEYS, isLauncher, isMelee, stanceOf } from '../src/sim/world';
import type { WorldSim } from '../src/sim/world';

// ------------------------------------------------------------------ the two world identities, recomputed here

export function sumStock(into: Stock, from: Stock, sign = 1): void {
  for (const g of GOODS) into[g] += sign * from[g];
}

/** Every identity the realm promises, computed from raw state (not from `world.audit()`). */
export function expectHonest(w: WorldSim, label = ''): void {
  const S = w.state;
  let net = 0;
  const out = emptyStock();
  for (const s of w.settlements) {
    const V = s.sim.state;
    // Local coin: what the town holds is its founding coin plus its net inflow from the world.
    expect(coinTotal(V), `${s.spec.name} coin identity ${label}`).toBe(s.sim.coinExpected + V.audit.coinNet);
    // Local goods: recipes, trade in and trade out account for every unit.
    const drift = auditGoods(V);
    for (const g of GOODS) expect(drift[g], `${s.spec.name} goods audit: ${g} ${label}`).toBe(0);
    expect(anyNegative(V), `${s.spec.name} negative bin ${label}`).toBe(false);
    expect(V.treasury, `${s.spec.name} treasury ${label}`).toBeGreaterThanOrEqual(0);
    expect(V.minute, `${s.spec.name} clock ${label}`).toBe(S.minute);
    net += V.audit.coinNet;
    sumStock(out, V.audit.tradeOut);
    sumStock(out, V.audit.tradeIn, -1);
  }
  let purses = 0, stashCoin = 0;
  const held = emptyStock();
  for (const c of S.caravans) {
    expect(c.purse, `${c.name} purse ${label}`).toBeGreaterThanOrEqual(0);
    for (const g of GOODS) expect(c.cargo[g], `${c.name} cargo ${g} ${label}`).toBeGreaterThanOrEqual(0);
    purses += c.purse;
    sumStock(held, c.cargo);
  }
  for (const camp of S.camps) {
    expect(camp.stash.coin, `${camp.name} stash coin ${label}`).toBeGreaterThanOrEqual(0);
    for (const g of GOODS) expect(camp.stash.goods[g], `${camp.name} stash ${g} ${label}`).toBeGreaterThanOrEqual(0);
    stashCoin += camp.stash.coin;
    sumStock(held, camp.stash.goods);
  }
  sumStock(held, S.player.pack);
  for (const g of GOODS) expect(S.player.pack[g], `pack ${g} ${label}`).toBeGreaterThanOrEqual(0);
  expect(S.escrow, `escrow ${label}`).toBeGreaterThanOrEqual(0);
  // World coin: what left the towns is in a purse, in escrow or in a stash. Nowhere else.
  expect(net + purses + S.escrow + stashCoin, `world coin identity ${label}`).toBe(0);
  // World goods: what left the towns and has not arrived is on a cart, in a stash or in the pack.
  for (const g of GOODS) expect(out[g] - held[g], `world goods identity: ${g} ${label}`).toBe(0);
  expectItems(w, label);
  // ... and the realm's own audit agrees.
  const a = w.audit();
  expect(a.balanced, `world.audit() ${label}`).toBe(true);
  expect(a.itemsOk, `world.audit() items ${label}`).toBe(true);
  expect(a.coinDrift).toBe(0);
  expect(a.negative).toBe(false);
}

/**
 * The items identity, from raw state: for every key, what the books say was made is what the
 * player holds plus what lies on the forge shelves. Nothing holds an unknown key.
 */
export function expectItems(w: WorldSim, label = ''): void {
  const S = w.state, L = S.player.loadout;
  expect(L.bag.length, `bag size ${label}`).toBe(BAG_SLOTS);
  const count = new Map<string, number>();
  const add = (k: string | null): void => {
    if (k) count.set(k, (count.get(k) ?? 0) + 1);
  };
  for (const k of L.bag) add(k);
  add(L.primary);
  add(L.secondary);
  add(L.launcher);
  for (const rec of S.settlements) for (const k of rec.shelf) add(k);
  for (const k of count.keys()) expect(ITEM_KEYS as readonly string[], `a real item key ${label}`).toContain(k);
  expect(Object.keys(S.items.minted), `the books cover every key ${label}`).toEqual([...ITEM_KEYS]);
  for (const k of ITEM_KEYS) expect(S.items.minted[k], `items identity: ${k} ${label}`).toBe(count.get(k) ?? 0);
  // Slots hold what suits them, and an empty weapon slot is never in hand.
  if (L.primary) expect(isMelee(L.primary), `primary holds a weapon ${label}`).toBe(true);
  if (L.secondary) expect(isMelee(L.secondary), `secondary holds a weapon ${label}`).toBe(true);
  if (L.launcher) expect(isLauncher(L.launcher), `the launcher slot holds a launcher ${label}`).toBe(true);
  if (L.hand !== 'fists') expect(L[L.hand], `the hand holds a weapon ${label}`).not.toBeNull();
}

export function w0(w: WorldSim): number {
  return w.settlements.reduce((n, s) => n + s.sim.coinExpected, 0);
}

/**
 * Everything commit 8 added has an end: no ambush, contract, Famine, Feast or embargo is ever
 * found past its deadline, a board never holds more than its four notices, and regard, stance and
 * tariff always agree.
 */
/** Lots a live foe is carrying off right now (in a stash, not yet counted as robbed). */
function liveGrab(w: WorldSim): number {
  let n = 0;
  for (const a of w.state.ambushes) for (const g of GOODS) n += a.grabbed[g];
  return n;
}

export function expectBounded(w: WorldSim, label = ''): void {
  const S = w.state, R = S.rules, now = S.minute;
  for (const r of S.relations) {
    expect(r.regard, `regard ${label}`).toBeGreaterThanOrEqual(-100);
    expect(r.regard, `regard ${label}`).toBeLessThanOrEqual(100);
    expect(Number.isInteger(r.regard), `regard is whole ${label}`).toBe(true);
    // A stance holds until regard is `stanceSlack` clear of its line, so it may lag by that much.
    const slack = R.diplomacy.stanceSlack;
    expect([stanceOf(R, r.regard - slack), stanceOf(R, r.regard), stanceOf(R, r.regard + slack)], `stance follows regard ${label}`).toContain(r.stance);
    expect(r.tariff, `tariff follows stance ${label}`).toBe(R.diplomacy.tariff[r.stance]);
    for (const decree of [r.decreeA, r.decreeB]) {
      expect(decree).toBeGreaterThanOrEqual(-1);
      expect(decree).toBeLessThanOrEqual(R.diplomacy.tariffMax);
    }
    if (r.embargoUntil > 0) {
      expect(r.embargoUntil, `an embargo past its end ${label}`).toBeGreaterThan(now);
      expect(r.embargoUntil - now, `an embargo longer than its term ${label}`).toBeLessThanOrEqual(R.diplomacy.embargoDays * DAY);
    }
    expect(Math.abs(r.debt), `relief debt within its limit ${label}`).toBeLessThanOrEqual(R.relief.creditMax);
    expect(Object.is(r.debt, -0)).toBe(false);
    expect(r.incidents.length).toBeLessThanOrEqual(R.diplomacy.incidentsKept);
  }
  const boards = new Map<number, number>();
  for (const k of S.contracts) {
    if (k.state !== 'open' && k.state !== 'accepted') {
      expect(dayOf(now) - k.closedDay, `a settled notice still pinned up ${label}`).toBeLessThanOrEqual(2);
      continue;
    }
    expect(k.deadline, `contract ${k.id} (${k.title}) outlived its deadline ${label}`).toBeGreaterThan(now);
    expect(k.reward).toBeGreaterThan(0);
    boards.set(k.poster, (boards.get(k.poster) ?? 0) + 1);
  }
  for (const [poster, n] of boards) expect(n, `${S.settlements[poster].name}'s board ${label}`).toBeLessThanOrEqual(R.contracts.perBoard);
  for (const a of S.ambushes) {
    expect(a.resolveAt, `ambush ${a.id} past its end ${label}`).toBeGreaterThan(now);
    expect(a.resolveAt - a.startedAt, `ambush ${a.id} too long ${label}`).toBeLessThanOrEqual(R.threats.ambushLiveMaxMin);
    expect(w.caravan(a.caravan)?.ambush, `ambush ${a.id} holds its cart ${label}`).toBe(a.id);
  }
  for (const c of S.caravans) {
    if (c.ambush !== 0) expect(S.ambushes.some((a) => a.id === c.ambush), `${c.name} held by a finished ambush ${label}`).toBe(true);
    expect(c.delayMin, `${c.name} held up too long ${label}`).toBeLessThanOrEqual(R.threats.maxDelayMin);
  }
  const busy = new Set<number>();
  for (const e of S.macro) {
    if (!e.active) continue;
    // An event that ends "on day N" is taken down in the first minute of day N.
    expect(e.endDay, `${e.kind} past its end ${label}`).toBeGreaterThanOrEqual(dayOf(now));
    if (minuteOfDay(now) > 0) expect(e.endDay, `${e.kind} past its end ${label}`).toBeGreaterThan(dayOf(now));
    expect(e.endDay - e.startDay, `${e.kind} too long ${label}`).toBeLessThanOrEqual(10);
    expect(busy.has(e.settlement), `two events in one town ${label}`).toBe(false);
    busy.add(e.settlement);
  }
  let stashed = 0, stashedGoods = 0;
  for (const camp of S.camps) {
    expect(camp.strength).toBeGreaterThanOrEqual(0);
    expect(camp.strength).toBeLessThanOrEqual(camp.cap);
    // A stash remembers whose every coin and sack was, and never grows past what a camp can hide.
    const owned = emptyStock();
    for (const o of camp.stash.owners) sumStock(owned, o.goods);
    expect(camp.stash.owners.reduce((n, o) => n + o.coin, 0), `${camp.name} stash owners ${label}`).toBe(camp.stash.coin);
    for (const g of GOODS) expect(owned[g], `${camp.name} stash owners: ${g} ${label}`).toBe(camp.stash.goods[g]);
    expect(camp.stash.coin, `${camp.name} stash ${label}`).toBeLessThanOrEqual(R.threats.stashCoinMax);
    stashed += camp.stash.coin;
    for (const g of GOODS) stashedGoods += camp.stash.goods[g];
  }
  // Loot is never lost: what went into the stashes is what came back out plus what lies there now.
  expect(S.stats.stashedCoin, `stashed coin = returned + lying ${label}`).toBe(S.stats.returnedCoin + stashed);
  expect(S.stats.stashedGoods, `stashed goods = returned + lying ${label}`).toBe(S.stats.returnedGoods + stashedGoods - liveGrab(w));
  // Escrow is exactly the rewards of the notices still up, and every coin that ever went in is accounted for.
  const liveRewards = S.contracts.filter((k) => k.state === 'open' || k.state === 'accepted').reduce((n, k) => n + k.reward, 0);
  expect(S.escrow, `escrow is the live rewards ${label}`).toBe(liveRewards);
  expect(S.stats.escrowed, `escrow in = out + held ${label}`).toBe(S.stats.escrowPaid + S.stats.escrowRefunded + S.escrow);
  // A promise of relief is a debt, not coin: what was lent is what was repaid, written off, or still owed.
  const owed = S.relations.reduce((n, r) => n + Math.abs(r.debt), 0);
  expect(S.stats.creditGiven, `relief credit ${label}`).toBe(S.stats.creditRepaid + S.stats.creditForgiven + owed);
}

// ------------------------------------------------------------------ a third town, built for the tests
