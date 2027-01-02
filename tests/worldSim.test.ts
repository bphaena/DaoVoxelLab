/**
 * WorldSim (Phase 2 Step 1, plan §6.1 - §6.12, §13): several settlements, one ledger.
 *
 * The realm is Emerald Hollow (farms, little ore) and Redstone Gorge (a mine, three terrace
 * plots) joined by the Trade Road. These suites prove that coin and goods are conserved across
 * towns, carts, escrow, outlaw stashes and the player; that no caravan phase, ambush, contract,
 * Famine, Feast or embargo can outlive its deadline; that the two towns are stable together and
 * collapse apart; and that nothing in the realm assumes there are exactly two of them.
 *
 * The module-by-module edge cases of Famine and Feast, diplomacy, road threats and contracts are
 * in `worldRealm.test.ts`; this file holds the realm as a whole to its promises for 100 days.
 */
import { describe, expect, it } from 'vitest';
import {
  DAY, EMERALD_HOLLOW_CAST, GOODS, anyNegative, auditGoods, coinTotal, createVillageSim, dayOf, emeraldHollowLayout, emptyStock,
  minuteOfDay, reserveOf,
} from '../src/sim';
import type { Good, RectXZ, Stock, VillageLayout } from '../src/sim';
import {
  BORDER_HYSTERESIS, REDSTONE_GORGE_CAST, TRADE_GOODS, TRADE_ROAD_WAYPOINTS, WORLD_SIZE, createWorldSim, defaultTradeConfig, defaultWorldSpec,
  emeraldHollowSpec, polylineLength, priceFor, redstoneGorgeSpec, restoreWorldSim, worthCarrying,
} from '../src/sim/world';
import type { Caravan, Contract, ContractKind, Prices, RoadSpec, SettlementSpec, TradeGood, WorldEvent, WorldSim, WorldSpec } from '../src/sim/world';
import { expectBounded, expectHonest, w0 } from './worldChecks';

const SOAK_DAYS = 100;
const EMERALD = 0, REDSTONE = 1;
const TOOL_ROLES = ['farmer', 'woodcutter', 'miner', 'builder'];

/** Any layout, shrunk about its corner and set down somewhere else: a small synthetic town. */
function shrunk(src: VillageLayout, ox: number, oz: number, k: number): VillageLayout {
  const X = (x: number) => ox + Math.round((x - src.bounds.x0) * k);
  const Z = (z: number) => oz + Math.round((z - src.bounds.z0) * k);
  const R = (r: RectXZ): RectXZ => ({ x0: X(r.x0), z0: Z(r.z0), x1: X(r.x1), z1: Z(r.z1) });
  return {
    places: src.places.map((p) => ({ id: p.id, name: `Ford ${p.name}`, x: X(p.x), z: Z(p.z) })),
    plots: src.plots.map((p) => ({ id: p.id, rect: R(p.rect), x: X(p.x), z: Z(p.z) })),
    trees: src.trees.map((t) => ({ ...t, x: X(t.x), z: Z(t.z) })),
    veins: src.veins.map((v) => ({ id: v.id, x: X(v.x), z: Z(v.z), faceX: X(v.faceX), faceZ: Z(v.faceZ) })),
    patrol: src.patrol.map((p) => ({ name: p.name, x: X(p.x), z: Z(p.z) })),
    bounds: R(src.bounds),
    gateRoad: { x: X(src.gateRoad.x), z: Z(src.gateRoad.z) },
  };
}

const FORD_ORIGIN = { x: 296, z: 304 };

/** Willow Ford: Emerald Hollow's trades at a third of the size, south of the Border Stone. No cave. */
function willowFordSpec(): SettlementSpec {
  return {
    id: -1, // assigned by the realm
    name: 'Willow Ford',
    layout: shrunk(emeraldHollowLayout(), FORD_ORIGIN.x, FORD_ORIGIN.z, 0.3),
    cast: EMERALD_HOLLOW_CAST.map((c) => ({ ...c, name: `Ford ${c.name}` })),
    config: {},
    features: { cave: false },
    cart: 'Willow Wain',
  };
}

function fordRoadSpec(a: number, b: number, ford: SettlementSpec): RoadSpec {
  return {
    name: 'Ford Track',
    a,
    b,
    polyline: [
      { x: 128, z: 186, name: 'South Gate' },
      { x: 128, z: 238, name: "Field's End" },
      { x: 240, z: 290, name: 'Reed Marker' },
      { x: ford.layout.gateRoad.x, z: ford.layout.gateRoad.z, name: 'Ford Gate' },
    ],
    border: 2,
  };
}

// ------------------------------------------------------------------ the daily soak

interface Tally { exports: Stock; imports: Stock; earned: number }
interface SoakResult {
  w: WorldSim;
  half: Tally[];
  toolless: number[];
  minTreasury: number[];
  maxTreasury: number[];
  /** Mean posted price per town over the last 20 days. */
  late: Record<TradeGood, number>[];
  events: Record<string, number>;
  ms: number;
  /** Grain + bread each town imported, per soak day. */
  foodIn: number[][];
  /** Every Famine and Feast, with the soak day it began on and the prices posted before and after. */
  macros: { kind: 'famine' | 'feast'; settlement: number; day: number; days: number; was: Prices; now: Prices }[];
  maxStashCoin: number;
  maxEscrow: number;
  /** Coin and goods a warden sweep gave back to their owners. */
  wardenCoin: number;
  wardenGoods: number;
  regard: { min: number; max: number };
  log: WorldEvent[];
}
interface SoakHooks {
  /** Called at the start of each day (before it runs). */
  day?: (w: WorldSim, day: number) => void;
  /** Called with each day's events (after it ran). */
  events?: (w: WorldSim, day: number, events: WorldEvent[]) => void;
  /** Runs the day instead of `tick(DAY)` (a scripted player acting mid-day); must advance exactly one day. */
  run?: (w: WorldSim, day: number) => void;
  /** Keep these event types in `log`. */
  keep?: WorldEvent['type'][];
  /** Villagers may go hungry in these runs (a stress the plan allows): skip the two meal checks. */
  hungryOk?: boolean;
}

function tallyOf(w: WorldSim, s: number): Tally {
  const t = w.state.settlements[s].total;
  return { exports: { ...t.exports }, imports: { ...t.imports }, earned: t.earned };
}

/**
 * Run the realm for 100 days and hold it to every promise at the end of every day: both coin
 * identities, both goods identities, nothing negative, everyone fed and moving, no leg, job or
 * caravan phase past its deadline, every treasury above its wage bill and none hoarding the realm.
 */
function soak(w: WorldSim, hooks: SoakHooks = {}): SoakResult {
  const res: SoakResult = {
    w, half: [], toolless: [], minTreasury: [], maxTreasury: [], late: [], events: {}, ms: 0,
    foodIn: [], macros: [], maxStashCoin: 0, maxEscrow: 0, wardenCoin: 0, wardenGoods: 0, regard: { min: 100, max: -100 }, log: [],
  };
  const meals: number[][] = [];
  const lateSum: Record<TradeGood, number>[] = [];
  const foodBefore: number[] = [];
  const count = (key: string): void => {
    res.events[key] = (res.events[key] ?? 0) + 1;
  };
  const t0 = performance.now();
  for (let d = 1; d <= SOAK_DAYS; d++) {
    if (hooks.day) hooks.day(w, d);
    const dawn = w.state.minute;
    if (hooks.run) hooks.run(w, d);
    else w.tick(DAY);
    expect(w.state.minute - dawn, `day ${d} is one day long`).toBe(DAY);
    const today = w.drainEvents();
    for (const e of today) {
      count(e.type);
      if (hooks.keep && hooks.keep.includes(e.type)) res.log.push(e);
      if (e.type === 'caravanDeparted') count(`departed:${e.kind}`);
      else if (e.type === 'caravanReturned') count(`returned:${w.caravan(e.id)?.kind}`);
      else if (e.type === 'macroStarted') {
        const m = w.state.macro.find((x) => x.id === e.id);
        res.macros.push({ kind: e.kind, settlement: e.settlement, day: d, days: m ? m.endDay - m.startDay : 0, was: e.was!, now: e.now! });
      } else if (e.type === 'campCleared' && e.by === 'wardens') {
        res.wardenCoin += e.returnedCoin;
        res.wardenGoods += GOODS.reduce((n, g) => n + e.returnedGoods[g], 0);
      } else if (e.type === 'ambushEnded') {
        count(e.robbed ? 'ambush:robbed' : e.repelled ? 'ambush:repelled' : 'ambush:harried');
      } else if (e.type === 'contractFailed') count(`contract:${e.reason}`);
    }
    if (hooks.events) hooks.events(w, d, today);
    for (const s of w.settlements) s.sim.drainEvents();

    const S = w.state;
    expectHonest(w, `day ${d}`);
    expectBounded(w, `day ${d}`);
    const a = w.audit();
    res.maxStashCoin = Math.max(res.maxStashCoin, a.coin.stashes);
    res.maxEscrow = Math.max(res.maxEscrow, a.coin.escrow);
    for (const r of S.relations) {
      res.regard.min = Math.min(res.regard.min, r.regard);
      res.regard.max = Math.max(res.regard.max, r.regard);
    }
    for (const s of w.settlements) {
      const imp = S.settlements[s.id].total.imports, food = imp.grain + imp.bread;
      (res.foodIn[s.id] ??= []).push(food - (foodBefore[s.id] ?? 0));
      foodBefore[s.id] = food;
    }
    const cap = 0.8 * w0(w);
    for (const s of w.settlements) {
      const V = s.sim.state, cfg = s.sim.config, i = s.id, name = s.spec.name;
      if (meals[i] === undefined) {
        // Founded today (or on day 1): start counting from here.
        meals[i] = V.villagers.map((v) => v.mealsEaten);
        res.toolless[i] = 0;
        res.minTreasury[i] = V.treasury;
        res.maxTreasury[i] = V.treasury;
        lateSum[i] = { grain: 0, bread: 0, wood: 0, ore: 0, iron: 0, tools: 0 };
        if (d > 1) continue;
        meals[i] = V.villagers.map(() => 0);
      }
      for (let k = 0; k < V.villagers.length; k++) {
        const v = V.villagers[k];
        if (!hooks.hungryOk) {
          expect(v.mealsEaten, `${name}: ${v.name} ate on day ${d}`).toBeGreaterThan(meals[i][k]);
          expect(v.hunger, `${name}: ${v.name} is not starving on day ${d}`).toBeLessThan(cfg.hungerStarving);
        }
        expect(S.minute - v.lastChange, `${name}: ${v.name} changed activity on day ${d}`).toBeLessThan(DAY);
        if (v.travel) expect(S.minute, `${name}: ${v.name} past a travel deadline`).toBeLessThanOrEqual(v.travel.deadline);
        if (TOOL_ROLES.includes(v.role) && !v.hasTool) res.toolless[i]++;
        meals[i][k] = v.mealsEaten;
      }
      for (const j of V.jobs) expect(S.minute - j.openedAt, `${name}: job ${j.name} too old`).toBeLessThan(cfg.jobMaxAgeMin);
      // Trade never eats into wages, and no town ends up holding the realm's coin.
      expect(V.treasury, `${name} treasury covers its wage bill on day ${d}`).toBeGreaterThanOrEqual(w.wageReserve(i));
      expect(V.treasury, `${name} treasury is not hoarding on day ${d}`).toBeLessThanOrEqual(cap);
      res.minTreasury[i] = Math.min(res.minTreasury[i], V.treasury);
      res.maxTreasury[i] = Math.max(res.maxTreasury[i], V.treasury);
      if (d > SOAK_DAYS - 20) for (const g of TRADE_GOODS) lateSum[i][g] += S.settlements[i].prices[g];
    }
    for (const c of S.caravans) {
      expect(S.minute, `${c.name} is past its ${c.phase} deadline on day ${d}`).toBeLessThanOrEqual(c.phaseDeadline);
      if (c.phase !== 'idle' && c.tripStart >= 0) expect(S.minute - c.tripStart, `${c.name} trip too long`).toBeLessThanOrEqual(S.trade.maxTripMin);
    }
    if (d === SOAK_DAYS / 2) for (const s of w.settlements) res.half[s.id] = tallyOf(w, s.id);
  }
  res.ms = performance.now() - t0;
  for (let i = 0; i < lateSum.length; i++) {
    const m = { ...lateSum[i] };
    for (const g of TRADE_GOODS) m[g] /= 20;
    res.late[i] = m;
  }
  return res;
}

/**
 * Day-100 numbers of the untouched default realm (measured on seeds 1 - 8 with Famine, Feast,
 * camps, contracts and diplomacy all running; asserted with margin).
 */
const MIN = {
  // Emerald Hollow -> Redstone Gorge. Measured: grain 1248 - 2160 (a Famine pulls grain: before
  // commit 8 it was 1428 - 1512), bread 852 - 1044, wood 180 - 252.
  grain: 1000, bread: 650, wood: 100,
  // Redstone Gorge -> Emerald Hollow. Measured: iron 196 - 232, tools 18 - 38 (was 26 - 38: a cart
  // robbed of its dearest lots, or a Redstone Famine that fills the cart home with grain money
  // instead, costs a few tool lots).
  iron: 150, tools: 12,
};

describe('world sim: creation', () => {
  it('the default realm is two towns, one road, two carts and a peddler in one closed loop', () => {
    const w = createWorldSim({ seed: 1 });
    expect(w.settlements.map((s) => s.spec.name)).toEqual(['Emerald Hollow', 'Redstone Gorge']);
    expect(w.settlements.map((s) => s.sim.state.villagers.length)).toEqual([17, 16]);
    expect(w.settlements.map((s) => s.sim.id)).toEqual([0, 1]);
    expect(w.settlement(REDSTONE).sim.features).toEqual({ cave: false });
    expect(w.state.size).toEqual(WORLD_SIZE);
    expect(WORLD_SIZE).toEqual({ x: 768, y: 64, z: 384 });
    expectHonest(w, 'at creation');
    const a = w.audit();
    expect(a.w0).toBe(w0(w));
    expect(a.coinTotal).toBe(a.w0);

    // One road, with the plan's nine waypoints and the Border Stone as the border.
    expect(w.state.roads.length).toBe(1);
    const road = w.state.roads[0];
    expect(road.polyline.map((p) => p.name)).toEqual([
      'South Gate', "Field's End", 'Meadow Turn', 'Ridge Foot Bend', 'Border Stone', 'Serpent Bridge', 'Milestone Wood', 'Gorge Mouth',
      'Redstone West Gate',
    ]);
    expect(road.polyline[0]).toMatchObject({ x: 128, z: 186 });
    expect(road.polyline[8]).toMatchObject({ x: 528, z: 188 });
    expect(road.length).toBeCloseTo(polylineLength(TRADE_ROAD_WAYPOINTS), 6);
    expect(road.length).toBeGreaterThan(440);
    expect(road.length).toBeLessThan(500);
    expect(road.borderS).toBeGreaterThan(0);
    expect(road.borderS).toBeLessThan(road.length);

    // Caravans carry a home and a destination; relations are keyed by the unordered pair.
    expect(w.state.caravans.map((c) => [c.kind, c.name, c.home])).toEqual([
      ['cart', 'Green Banner', 0], ['cart', 'Red Anvil', 1], ['peddler', 'Old Pan the Peddler', 0],
    ]);
    expect(w.relation(1, 0)).toBe(w.relation(0, 1));
    expect(w.relation(0, 1)).toMatchObject({ a: 0, b: 1, stance: 'cordial', tariff: 5 });
    expect(w.relation(0, 1)).toMatchObject({ regard: 25, embargoUntil: 0, embargoBy: -1, decreeA: -1, decreeB: -1, debt: 0, incidents: [] });
    // Four camps watch the Trade Road, and nobody in either town knows of them yet.
    expect(w.state.camps.map((c) => [c.kind, c.name, c.site.x, c.site.z, c.strength, c.cap, c.elder])).toEqual([
      ['bandits', 'Broken Axle Camp', 430, 300, 3, 4, false],
      ['cultists', 'Hollow Moon Shrine', 330, 110, 3, 4, true],
      ['wolves', 'Wolf Den', 300, 320, 3, 4, false],
      ['boar', 'Boar Thicket', 460, 130, 1, 1, false],
    ]);
    for (const camp of w.state.camps) {
      expect(camp.road).toBe(0);
      expect(camp.roadS).toBeGreaterThan(0);
      expect(camp.roadS).toBeLessThan(road.length);
      expect(camp.reach).toBeLessThanOrEqual(w.state.rules.threats.reachMax);
      expect(camp).toMatchObject({ known: false, stash: { coin: 0, owners: [] }, recovered: null });
      expect(GOODS.every((g) => camp.stash.goods[g] === 0)).toBe(true);
    }
    // Nothing has happened yet, but the seasons are already promised: the first Famine falls on
    // the town with the least land for its mouths, inside days 6 - 10; the first Feast on the other.
    expect(w.state.macro).toEqual([]);
    expect(w.state.ambushes).toEqual([]);
    expect(w.state.contracts).toEqual([]);
    expect(w.state.escrow).toBe(0);
    const famine = w.state.settlements[REDSTONE].nextMacro!, feast = w.state.settlements[EMERALD].nextMacro!;
    expect(famine.kind).toBe('famine');
    expect(famine.startDay).toBeGreaterThanOrEqual(6);
    expect(famine.startDay).toBeLessThanOrEqual(10);
    expect(feast.kind).toBe('feast');
    expect(feast.startDay).toBeGreaterThanOrEqual(13);
    expect(feast.startDay).toBeLessThanOrEqual(18);
    expectBounded(w, 'at creation');
  });

  it('every town gets its own seed from the world seed, and the realm keeps one clock', () => {
    const w = createWorldSim({ seed: 9 });
    expect(w.settlement(0).sim.state.seed).not.toBe(w.settlement(1).sim.state.seed);
    w.tick(77);
    for (const s of w.settlements) expect(s.sim.state.minute).toBe(w.state.minute);
  });

  it('state is plain JSON data', () => {
    const w = createWorldSim({ seed: 2 });
    w.tick(3 * DAY);
    expect(JSON.parse(JSON.stringify(w.state))).toEqual(w.state);
  });

  it('the realm profile leaves the standalone village alone', () => {
    const alone = createVillageSim({ seed: 1 });
    const inRealm = createWorldSim({ seed: 1 }).settlement(EMERALD).sim;
    expect(alone.state.veins.filter((v) => v.ore > 0).length).toBe(6);
    expect(inRealm.state.veins.filter((v) => v.ore > 0).length).toBe(2);
    expect(alone.config.reserve.ore).toBe(48);
    expect(inRealm.config.reserve.ore).toBe(0);
    expect(inRealm.state.villagers.map((v) => v.name)).toEqual(alone.state.villagers.map((v) => v.name));
  });

  it('Redstone Gorge is a mining town: 16 villagers, ten veins, three plots, no cave', () => {
    const spec = redstoneGorgeSpec();
    expect(spec.cast).toBe(REDSTONE_GORGE_CAST);
    expect(spec.cast.length).toBe(16);
    expect(spec.cast.filter((c) => c.role === 'miner').length).toBe(4);
    expect(spec.cast.filter((c) => c.role === 'blacksmith').length).toBe(2);
    expect(spec.cast.filter((c) => c.role === 'farmer').length).toBe(1);
    expect(spec.layout.veins.length).toBe(10);
    expect(spec.layout.plots.length).toBe(3);
    expect(emeraldHollowSpec().layout.plots.length).toBe(12);
  });
});

describe('world sim: prices follow stock (plan 6.6)', () => {
  const tc = defaultTradeConfig();

  it('price = clamp(round(base x reserve / max(1, stock)), floor, cap)', () => {
    expect(priceFor(tc, 'grain', 204, 204)).toBe(1);
    expect(priceFor(tc, 'grain', 204, 68)).toBe(3);
    expect(priceFor(tc, 'grain', 204, 1)).toBe(tc.cap.grain);
    expect(priceFor(tc, 'grain', 204, 0)).toBe(tc.cap.grain);
    expect(priceFor(tc, 'grain', 204, 5000)).toBe(tc.floor.grain);
    expect(priceFor(tc, 'tools', 6, 6)).toBe(12);
    expect(priceFor(tc, 'tools', 6, 3)).toBe(24);
    expect(priceFor(tc, 'tools', 6, 0)).toBe(tc.cap.tools);
    expect(priceFor(tc, 'tools', 6, 600)).toBe(tc.floor.tools);
    expect(priceFor(tc, 'iron', 18, 9)).toBe(10);
    for (const g of TRADE_GOODS) {
      expect(tc.floor[g]).toBeGreaterThanOrEqual(1);
      expect(tc.cap[g]).toBe(3 * tc.base[g]);
    }
    expect(tc.base).toEqual({ grain: 1, bread: 2, wood: 1, ore: 2, iron: 5, tools: 12 });
    expect(tc.lot).toEqual({ grain: 12, bread: 12, wood: 12, ore: 12, iron: 4, tools: 2 });
  });

  it('a lot is only worth the road when the far price beats the near one by the haulage margin', () => {
    expect(worthCarrying(tc, 1, 1)).toBe(false);
    expect(worthCarrying(tc, 1, 2)).toBe(true);
    expect(worthCarrying(tc, 3, 4)).toBe(false);
    expect(worthCarrying(tc, 3, 5)).toBe(true);
    expect(worthCarrying(tc, 10, 13)).toBe(false);
    expect(worthCarrying(tc, 10, 14)).toBe(true);
  });

  it('prices are posted at each stock-take and reflect the town, not the realm', () => {
    const w = createWorldSim({ seed: 1 });
    const before = w.state.settlements.map((r) => r.pricedDay);
    w.tick(2 * DAY);
    for (const r of w.state.settlements) {
      expect(r.pricedDay).toBeGreaterThan(before[r.id]);
      for (const g of TRADE_GOODS) {
        expect(r.prices[g]).toBeGreaterThanOrEqual(tc.floor[g]);
        expect(r.prices[g]).toBeLessThanOrEqual(tc.cap[g]);
      }
    }
    // Day 2: the farming town has no iron to speak of; the mining town has it at reserve.
    expect(w.state.settlements[EMERALD].prices.iron).toBeGreaterThan(w.state.settlements[REDSTONE].prices.iron);
  });
});

describe('world sim: the world ledger is the only door between towns', () => {
  it('worldTransfer moves coin between buckets, never more than is there, and both identities hold', () => {
    const w = createWorldSim({ seed: 1 });
    const cart = w.state.caravans[0];
    const t0 = w.settlement(0).sim.state.treasury, t1 = w.settlement(1).sim.state.treasury;
    // The peddler's stake already left Emerald Hollow's books when the realm was founded.
    const net0 = w.settlement(0).sim.state.audit.coinNet;
    expect(net0).toBe(-w.state.caravans[2].purse);
    expect(w.transfer({ k: 'treasury', s: 0 }, { k: 'purse', c: cart.id }, 40, 'test')).toBe(40);
    expect(cart.purse).toBe(40);
    expect(w.settlement(0).sim.state.audit.coinNet).toBe(net0 - 40);
    expectHonest(w, 'after a float');
    expect(w.transfer({ k: 'purse', c: cart.id }, { k: 'treasury', s: 1 }, 15, 'test')).toBe(15);
    expect(w.transfer({ k: 'purse', c: cart.id }, { k: 'escrow' }, 5, 'test')).toBe(5);
    expectHonest(w, 'three buckets');
    // An overdraft moves what is there and no more.
    expect(w.transfer({ k: 'purse', c: cart.id }, { k: 'treasury', s: 0 }, 999, 'test')).toBe(20);
    expect(w.transfer({ k: 'escrow' }, { k: 'treasury', s: 0 }, 999, 'test')).toBe(5);
    expect(w.transfer({ k: 'purse', c: cart.id }, { k: 'treasury', s: 0 }, 1, 'test')).toBe(0);
    expect(w.transfer({ k: 'treasury', s: 7 }, { k: 'escrow' }, 5, 'unknown town')).toBe(0);
    expect(w.transfer({ k: 'treasury', s: 0 }, { k: 'purse', c: 99 }, 5, 'unknown cart')).toBe(0);
    expect(w.transfer({ k: 'treasury', s: 0 }, { k: 'treasury', s: 1 }, -5, 'negative')).toBe(0);
    expect(w.settlement(0).sim.state.treasury).toBe(t0 - 15);
    expect(w.settlement(1).sim.state.treasury).toBe(t1 + 15);
    expectHonest(w, 'after overdrafts');
  });

  it('moveGoods moves surplus onto a cart and into another barn; nothing is made or lost', () => {
    const w = createWorldSim({ seed: 1 });
    const cart = w.state.caravans[0];
    const E = w.settlement(0).sim.state, R = w.settlement(1).sim.state;
    const grain0 = E.places.barn.bin.grain + E.surplus.grain;
    const spare = Math.max(0, E.places.barn.bin.grain - reserveOf(E, w.settlement(0).sim.config, 'grain')) + E.surplus.grain;
    const moved = w.moveGoods({ k: 'town', s: 0 }, { k: 'cargo', c: cart.id }, 'grain', spare + 500, 'test');
    expect(moved).toBe(spare);
    // Give the test something to carry whatever the opening stock was.
    const iron0 = R.places.barn.bin.iron;
    const got = w.moveGoods({ k: 'town', s: 1 }, { k: 'cargo', c: w.state.caravans[1].id }, 'iron', 4, 'test');
    expectHonest(w, 'loaded');
    expect(R.places.barn.bin.iron + R.surplus.iron).toBe(iron0 - got);
    const landed = w.moveGoods({ k: 'cargo', c: w.state.caravans[1].id }, { k: 'town', s: 0 }, 'iron', got, 'test');
    expect(landed).toBe(got);
    expect(w.moveGoods({ k: 'cargo', c: cart.id }, { k: 'town', s: 1 }, 'grain', moved, 'test')).toBe(moved);
    expect(E.places.barn.bin.grain + E.surplus.grain).toBe(grain0 - moved);
    expect(w.audit().goods.cargo.grain).toBe(0);
    expectHonest(w, 'unloaded');
  });

  it('a town in the realm draws its banked surplus back before it is short (releaseSurplus)', () => {
    const w = createWorldSim({ seed: 3 });
    let takes = 0;
    const seen = w.settlements.map((s) => s.sim.state.bankedDay);
    for (let m = 0; m < 6 * DAY; m++) {
      w.tick(1);
      for (const s of w.settlements) {
        const V = s.sim.state;
        if (V.bankedDay === seen[s.id]) continue;
        seen[s.id] = V.bankedDay;
        takes++;
        // Right after the stock-take nothing sits banked while the barn is under its reserve.
        for (const g of GOODS) {
          const short = reserveOf(V, s.sim.config, g) - V.places.barn.bin[g];
          if (short > 0) expect(V.surplus[g], `${s.spec.name} ${g} banked while the barn is ${short} short`).toBe(0);
        }
      }
    }
    expect(takes).toBe(12);
    expectHonest(w);

    // The primitive itself: banked stock goes back to the barn, the audit does not move.
    const sim = createVillageSim({ seed: 1 });
    sim.tick(3 * DAY);
    const V = sim.state;
    const banked = V.surplus.wood;
    expect(banked).toBeGreaterThan(10);
    const audit = JSON.stringify(V.audit);
    const lost = Math.min(10, V.places.barn.bin.wood);
    V.places.barn.bin.wood -= lost;
    V.surplus.wood += lost; // as if the scribe had banked it
    const want = Math.min(banked + lost, reserveOf(V, sim.config, 'wood') - V.places.barn.bin.wood);
    expect(want).toBe(lost);
    expect(sim.releaseSurplus()).toBe(want);
    expect(V.surplus.wood).toBe(banked);
    expect(JSON.stringify(V.audit)).toBe(audit);
    expect(coinTotal(V)).toBe(sim.coinExpected);
    for (const g of GOODS) expect(auditGoods(V)[g]).toBe(0);
    expect(sim.releaseSurplus()).toBe(0);
  });
});

// ------------------------------------------------------------------ one trip, minute by minute

function runUntil(w: WorldSim, pred: (events: WorldEvent[]) => boolean, limit: number, what: string): WorldEvent[] {
  const all: WorldEvent[] = [];
  for (let m = 0; m < limit; m++) {
    w.tick(1);
    const ev = w.drainEvents();
    for (const e of ev) all.push(e);
    if (pred(ev)) return all;
  }
  throw new Error(`never happened within ${limit} minutes: ${what}`);
}

type Departed = Extract<WorldEvent, { type: 'caravanDeparted' }>;

/** Run until a laden caravan of this kind takes the road. */
function firstDeparture(w: WorldSim, kind: Caravan['kind'] = 'cart'): Departed {
  const is = (e: WorldEvent): e is Departed => e.type === 'caravanDeparted' && e.kind === kind && e.lots > 0;
  const ev = runUntil(w, (es) => es.some(is), 6 * DAY, `a laden ${kind} departs`);
  return ev.filter(is)[0];
}

describe('world sim: a chartered cart (plan 6.7)', () => {
  it('loads at dawn, travels at 2 voxels a minute, trades, pays the tariff, comes home and pays the dividend', () => {
    const w = createWorldSim({ seed: 1 });
    const tc = w.state.trade;
    const dep = firstDeparture(w);
    const c = w.caravan(dep.id)!;
    const road = w.state.roads[dep.road];
    expect(c.phase).toBe('outbound');
    expect(c.home).toBe(dep.from);
    expect(c.dest).toBe(dep.to);
    expect(dep.lots).toBeGreaterThanOrEqual(1);
    expect(dep.lots).toBeLessThanOrEqual(tc.classes.cart.slots);
    expect(minuteOfDay(w.state.minute)).toBe(tc.loadAt + tc.loadMin);
    expect(dep.eta - w.state.minute).toBe(Math.ceil(road.length / tc.classes.cart.speed));
    expect(dep.deadline).toBe(c.phaseDeadline);
    expect(dep.deadline).toBeGreaterThan(dep.eta);
    // The float left the treasury for the purse, and never took the treasury under its floor.
    expect(c.purse).toBe(c.floatOut);
    expect(c.purse).toBeLessThanOrEqual(tc.classes.cart.float);
    expect(w.settlement(c.home).sim.state.treasury).toBeGreaterThanOrEqual(w.treasuryFloor(c.home));
    expectHonest(w, 'on the road');

    const hostBefore = w.settlement(c.dest).sim.state.treasury;
    const rest = runUntil(w, (es) => es.some((e) => e.type === 'caravanReturned' && e.id === c.id), 2 * DAY, 'the cart returns');
    const arrived = rest.find((e) => e.type === 'caravanArrived' && e.id === c.id) as Extract<WorldEvent, { type: 'caravanArrived' }>;
    const traded = rest.find((e) => e.type === 'caravanTraded' && e.id === c.id) as Extract<WorldEvent, { type: 'caravanTraded' }>;
    const back = rest.find((e) => e.type === 'caravanReturned' && e.id === c.id) as Extract<WorldEvent, { type: 'caravanReturned' }>;
    expect(arrived).toMatchObject({ at: dep.to, forced: false, turnedBack: false });
    // Net settlement: one payment for the difference, and the host's toll on what was sold.
    expect(traded.at).toBe(dep.to);
    expect(traded.net).toBe(traded.saleValue - traded.buyValue);
    expect(traded.tariff).toBe(Math.round((traded.saleValue * w.relation(dep.from, dep.to)!.tariff) / 100));
    expect(traded.saleValue).toBeGreaterThan(0);
    expect(w.settlement(dep.to).sim.state.treasury).toBeGreaterThanOrEqual(w.treasuryFloor(dep.to));
    expect(hostBefore).toBeGreaterThanOrEqual(w.treasuryFloor(dep.to));
    expect(back).toMatchObject({ home: dep.from, limped: false });
    expect(back.dividend).toBe(traded.net - traded.tariff);
    expect(c.phase).toBe('idle');
    expect(c.purse).toBe(0);
    expect(GOODS.every((g) => c.cargo[g] === 0)).toBe(true);
    expect(c.trips).toBeGreaterThanOrEqual(1);
    expect(w.state.stats.limps).toBe(0);
    expectHonest(w, 'home again');
  });

  it('a blocked road holds a cart for at most maxBlockedMin a leg, then it is forced through', () => {
    const w = createWorldSim({ seed: 1 });
    const tc = w.state.trade;
    const dep = firstDeparture(w);
    const c = w.caravan(dep.id)!;
    w.tick(20);
    const s0 = c.s;
    w.report({ type: 'caravanBlocked', id: c.id, blocked: true });
    expect(c.blocked).toBe(true);
    w.tick(30);
    expect(c.s).toBe(s0); // held
    w.report({ type: 'caravanBlocked', id: c.id, blocked: false });
    w.tick(10);
    expect(c.s).not.toBe(s0); // rolling again
    // Nobody ever clears it this time: the crew lay planks after maxBlockedMin in all.
    w.report({ type: 'caravanBlocked', id: c.id, blocked: true });
    const s1 = c.s;
    w.tick(tc.maxBlockedMin - 30 - 1);
    expect(c.s).toBe(s1);
    w.tick(3);
    expect(c.blocked).toBe(false);
    expect(c.s).not.toBe(s1);
    expect(w.state.stats.forcedLegs).toBe(1);
    // A second report on the same leg cannot hold it any longer.
    w.report({ type: 'caravanBlocked', id: c.id, blocked: true });
    expect(c.blocked).toBe(false);
    const ev = runUntil(w, (es) => es.some((e) => e.type === 'caravanArrived' && e.id === c.id), DAY, 'the cart arrives');
    expect(w.state.minute).toBeLessThanOrEqual(dep.deadline);
    expect(ev.some((e) => e.type === 'caravanTraded')).toBe(true);
    runUntil(w, (es) => es.some((e) => e.type === 'caravanReturned' && e.id === c.id), 2 * DAY, 'the cart returns');
    expectHonest(w, 'after a blocked leg');
  });

  it('limps home through the ledger: cargo and purse go back to their owners at any moment', () => {
    for (const after of [1, 60, 200, 260, 330]) {
      const w = createWorldSim({ seed: 2 });
      const dep = firstDeparture(w);
      const c = w.caravan(dep.id)!;
      const home = w.settlement(c.home).sim.state;
      w.tick(after);
      w.drainEvents();
      if (c.phase === 'idle') continue;
      const coinBefore = home.treasury + c.purse;
      const own = { ...c.own }, cargo = { ...c.cargo };
      const stock = (g: Good) => home.places.barn.bin[g] + home.surplus[g];
      const before = GOODS.map(stock);
      w.recallCaravan(c.id, 'test');
      const back = w.drainEvents().find((e) => e.type === 'caravanReturned') as Extract<WorldEvent, { type: 'caravanReturned' }>;
      expect(back).toMatchObject({ id: c.id, home: c.home, limped: true, reason: 'test' });
      expect(c.phase).toBe('idle');
      expect(c.purse).toBe(0);
      expect(home.treasury).toBe(coinBefore);
      GOODS.forEach((g, k) => {
        expect(c.cargo[g]).toBe(0);
        expect(stock(g), `${g} after limping home from minute ${after}`).toBe(before[k] + cargo[g]);
        // Its own unsold goods are not imports.
        expect(back.imports[g]).toBe(Math.max(0, cargo[g] - Math.min(own[g], cargo[g])));
      });
      expect(w.state.stats.limps).toBe(1);
      expectHonest(w, `limped home after ${after} minutes`);
    }
  });

  it('a trip that outlives maxTripMin ends itself; the next morning the cart tries again', () => {
    const spec = defaultWorldSpec();
    spec.trade = { maxTripMin: 150 };
    const w = createWorldSim({ seed: 1, spec });
    const dep = firstDeparture(w);
    const ev = runUntil(w, (es) => es.some((e) => e.type === 'caravanReturned' && e.id === dep.id), DAY, 'the overdue cart gives up');
    const back = ev.find((e) => e.type === 'caravanReturned' && e.id === dep.id) as Extract<WorldEvent, { type: 'caravanReturned' }>;
    expect(back).toMatchObject({ limped: true, reason: 'overdue' });
    expect(ev.some((e) => e.type === 'caravanTraded' && e.id === dep.id)).toBe(false);
    expectHonest(w, 'overdue');
    w.tick(3 * DAY);
    expect(w.state.stats.limps).toBeGreaterThanOrEqual(3);
    expectHonest(w, 'three more overdue days');
  });

  it('a leg can never outlive its deadline: whatever held the cart, it is force-arrived', () => {
    const w = createWorldSim({ seed: 1 });
    const tc = w.state.trade;
    const dep = firstDeparture(w);
    const c = w.caravan(dep.id)!;
    const road = w.state.roads[dep.road];
    // The deadline leaves room for the longest hold-up and some slack: by rule it is never reached.
    expect(dep.deadline - dep.eta).toBe(tc.maxBlockedMin + tc.legSlackMin);
    expect(dep.eta - w.state.minute).toBe(Math.ceil(road.length / tc.classes.cart.speed));
    // So break the rule: a cart frozen in place (as a bug in a body might leave it).
    w.tick(50);
    const frozen = c.s;
    while (w.state.minute < dep.deadline - 1) {
      c.s = frozen;
      w.tick(1);
    }
    expect(c.phase).toBe('outbound');
    const ev = runUntil(w, (es) => es.some((e) => e.type === 'caravanArrived' && e.id === dep.id), 5, 'forced arrival');
    const arrived = ev.find((e) => e.type === 'caravanArrived' && e.id === dep.id) as Extract<WorldEvent, { type: 'caravanArrived' }>;
    expect(arrived.forced).toBe(true);
    expect(w.state.minute).toBe(dep.deadline);
    expect(w.state.stats.forcedLegs).toBe(1);
    expect(ev.some((e) => e.type === 'caravanTraded' && e.id === dep.id)).toBe(true);
    runUntil(w, (es) => es.some((e) => e.type === 'caravanReturned' && e.id === c.id), 2 * DAY, 'the cart returns');
    expectHonest(w, 'forced leg');
  });

  it('the peddler walks the roads with three slots and his own purse', () => {
    const w = createWorldSim({ seed: 1 });
    const pan = w.state.caravans.find((c) => c.kind === 'peddler')!;
    expect(w.state.trade.classes.peddler).toMatchObject({ slots: 3, speed: 2.4 });
    let trips = 0, lots = 0;
    for (let d = 0; d < 12; d++) {
      w.tick(DAY);
      for (const e of w.drainEvents()) {
        if (e.type === 'caravanDeparted' && e.id === pan.id) {
          trips++;
          lots = Math.max(lots, e.lots);
          expect(e.lots).toBeLessThanOrEqual(3);
        }
      }
      expectHonest(w, `peddler day ${d}`);
    }
    expect(trips).toBeGreaterThanOrEqual(3);
    expect(lots).toBeGreaterThanOrEqual(1);
    expect(pan.trips).toBeGreaterThanOrEqual(3);
  });
});

describe('world sim: news travels at the speed of a cart', () => {
  it('a courier carries what happened to the next town; until then nobody there knows', () => {
    const w = createWorldSim({ seed: 1 });
    w.tick(12 * 60); // early evening: no cart is on the road
    w.drainEvents();
    const item = w.postNews(EMERALD, { kind: 'raid', about: 'Emerald Hollow', weight: 3, detail: 'bandits at the barn' });
    expect(w.newsKnownAt(EMERALD).map((n) => n.id)).toContain(item.id);
    expect(w.newsKnownAt(REDSTONE).map((n) => n.id)).not.toContain(item.id);
    const id = w.dispatchCourier(EMERALD, REDSTONE);
    expect(id).toBeGreaterThanOrEqual(0);
    const rider = w.caravan(id)!;
    expect(rider.kind).toBe('courier');
    expect(w.state.trade.classes.courier).toMatchObject({ slots: 1, speed: 3.2 });
    const ev = runUntil(w, (es) => es.some((e) => e.type === 'newsArrived'), DAY, 'the news arrives');
    const arrived = ev.find((e) => e.type === 'newsArrived') as Extract<WorldEvent, { type: 'newsArrived' }>;
    expect(arrived).toMatchObject({ at: REDSTONE, carrier: id, carrierKind: 'courier' });
    expect(arrived.item.id).toBe(item.id);
    expect(w.newsKnownAt(REDSTONE).map((n) => n.id)).toContain(item.id);
    // 469 voxels at 3.2 a minute.
    const departed = ev.find((e) => e.type === 'caravanDeparted' && e.id === id) as Departed;
    expect(departed).toMatchObject({ kind: 'courier', from: EMERALD, to: REDSTONE, lots: 0 });
    expect(w.state.minute).toBe(departed.eta);
    expect(departed.eta - 12 * 60 - w.settlement(0).sim.config.startMinute).toBe(Math.ceil(w.state.roads[0].length / 3.2));
    expect(w.state.stats.newsDelivered).toBe(1);
    // The rider goes home and can be sent again.
    runUntil(w, () => rider.phase === 'idle', DAY, 'the courier is home');
    expect(rider.home).toBe(EMERALD);
    expect(w.dispatchCourier(EMERALD, REDSTONE)).toBe(id);
    expect(w.dispatchCourier(EMERALD, 5)).toBe(-1);
    expectHonest(w, 'courier');
  });

  it('the morning cart carries the news too', () => {
    const w = createWorldSim({ seed: 1 });
    const item = w.postNews(EMERALD, { kind: 'election', about: 'Emerald Hollow', weight: 2, detail: 'a new chief' });
    const ev = runUntil(w, (es) => es.some((e) => e.type === 'newsArrived'), 4 * DAY, 'a cart brings the news');
    const arrived = ev.find((e) => e.type === 'newsArrived') as Extract<WorldEvent, { type: 'newsArrived' }>;
    expect(arrived.item.id).toBe(item.id);
    expect(arrived.at).toBe(REDSTONE);
    expect(['cart', 'peddler']).toContain(arrived.carrierKind);
  });
});

describe('world sim: the player crosses the border with their purse', () => {
  it('jurisdiction follows the Border Stone, with a little hysteresis, and the coin changes books', () => {
    const w = createWorldSim({ seed: 1 });
    const E = w.settlement(EMERALD).sim.state, R = w.settlement(REDSTONE).sim.state;
    // Pay the player from the treasury, as any job would.
    E.treasury -= 25;
    E.player.coin += 25;
    expectHonest(w, 'paid');
    const net0 = E.audit.coinNet;
    const road = w.state.roads[0];
    const border = road.polyline[4];
    expect(border.name).toBe('Border Stone');

    expect(w.setPlayerPos(128, 150)).toBe(EMERALD); // in the village
    expect(w.setPlayerPos(280, 254)).toBe(EMERALD); // out of its bounds, short of the stone
    expect(w.jurisdictionAt(340, 233)).toBe(REDSTONE);
    expect(w.jurisdictionAt(600, 180)).toBe(REDSTONE);
    expect(w.drainEvents().filter((e) => e.type === 'playerJurisdiction')).toEqual([]);

    // A step past the stone is not yet a crossing.
    expect(w.setPlayerPos(border.x + BORDER_HYSTERESIS / 2, border.z)).toBe(EMERALD);
    expect(w.setPlayerPos(340, 233)).toBe(REDSTONE);
    const ev = w.drainEvents().filter((e) => e.type === 'playerJurisdiction') as Extract<WorldEvent, { type: 'playerJurisdiction' }>[];
    expect(ev.length).toBe(1);
    expect(ev[0]).toMatchObject({ from: EMERALD, to: REDSTONE });
    expect(ev[0].purse.coin).toBe(25);
    expect(E.player.coin).toBe(0);
    expect(R.player.coin).toBe(25);
    expect(E.audit.coinNet).toBe(net0 - 25);
    expect(R.audit.coinNet).toBe(25);
    expect(w.state.player.settlement).toBe(REDSTONE);
    expectHonest(w, 'crossed');

    // ... and a step back is not a crossing either; walking home is.
    expect(w.setPlayerPos(border.x - BORDER_HYSTERESIS / 2, border.z)).toBe(REDSTONE);
    w.report({ type: 'playerAt', x: 200, z: 240 });
    expect(w.state.player.settlement).toBe(EMERALD);
    expect(E.player.coin).toBe(25);
    expect(R.player.coin).toBe(0);
    expect(w.state.stats.playerCrossings).toBe(2);
    expect(w.setPlayerPos(Number.NaN, 3)).toBe(EMERALD);
    expectHonest(w, 'home');
    w.tick(DAY);
    expectHonest(w, 'a day later');
  });
});

describe('world sim: nothing assumes two towns', () => {
  it('a realm of one town runs with no road, no trade and honest books', () => {
    const spec: WorldSpec = { size: { ...WORLD_SIZE }, settlements: [redstoneGorgeSpec()], roads: [] };
    const w = createWorldSim({ seed: 4, spec });
    expect(w.settlements.length).toBe(1);
    expect(w.settlement(0).spec.name).toBe('Redstone Gorge');
    expect(w.settlement(0).sim.id).toBe(0);
    w.tick(5 * DAY);
    expect(w.state.stats.trips).toBe(0);
    expect(w.setPlayerPos(10, 10)).toBe(0);
    expectHonest(w, 'one town');
  });

  it('foundSettlement appends a town, its road, its cart and its relation at runtime', () => {
    const w = createWorldSim({ seed: 1 });
    w.tick(2 * DAY);
    w.drainEvents();
    const before = w0(w);
    const spec = willowFordSpec();
    const ford = w.foundSettlement(spec, fordRoadSpec(EMERALD, 2, spec));
    expect(ford.id).toBe(2);
    expect(w.settlements.length).toBe(3);
    expect(w.state.settlements[2]).toMatchObject({ id: 2, name: 'Willow Ford', foundedDay: dayOf(w.state.minute) });
    expect(ford.sim.state.minute).toBe(w.state.minute);
    expect(w.drainEvents()).toEqual([{ type: 'settlementFounded', id: 2, name: 'Willow Ford' }]);
    expect(w0(w)).toBe(before + ford.sim.coinExpected);
    expect(w.state.roads.map((r) => [r.a, r.b])).toEqual([[0, 1], [0, 2]]);
    expect(w.relation(2, 0)).toMatchObject({ a: 0, b: 2, stance: 'cordial' });
    expect(w.relation(1, 2)).toBeNull(); // no road, no dealings
    expect(w.state.caravans.filter((c) => c.kind === 'cart').map((c) => c.home)).toEqual([0, 1, 2]);
    expect(w.jurisdictionAt(spec.layout.gateRoad.x, spec.layout.gateRoad.z)).toBe(2);
    expect(w.dispatchCourier(1, 2)).toBe(-1);
    expect(() => w.addRoad({ name: 'Nowhere', a: 0, b: 9, polyline: [{ x: 0, z: 0 }, { x: 1, z: 1 }] })).toThrow();
    expectHonest(w, 'founded');
  });
});

// ------------------------------------------------------------------ the 100-day realm soaks

const soaked: Record<number, SoakResult> = {};

/** Mean food (grain + bread) a town took in per day over its Famine days, and over every other day. */
function famineHaul(r: SoakResult, town: number): { famine: number; other: number; days: number } {
  const inFamine = new Set<number>();
  for (const m of r.macros) if (m.kind === 'famine' && m.settlement === town) for (let d = m.day; d < m.day + m.days && d <= SOAK_DAYS; d++) inFamine.add(d);
  let a = 0, b = 0;
  const days = r.foodIn[town] ?? [];
  for (let d = 1; d <= days.length; d++) {
    if (inFamine.has(d)) a += days[d - 1];
    else b += days[d - 1];
  }
  const n = inFamine.size, rest = days.length - n;
  return { famine: n > 0 ? a / n : 0, other: rest > 0 ? b / rest : 0, days: n };
}

describe('world sim: 100-day realm soak (untouched)', () => {
  for (const seed of [1, 2, 3]) {
    it(`seed ${seed}: both towns stable, books honest every day, each living off the other`, () => {
      const r = soak(createWorldSim({ seed }));
      soaked[seed] = r;
      const { w } = r;
      const E = w.state.settlements[EMERALD], R = w.state.settlements[REDSTONE];

      // A hundred days with nobody at the dojo: no rune, no form, no school, and every trail pack still waiting.
      expect(w.state.player.techniques).toEqual({ runes: [], forms: [], slots: [null, null, null] });
      expect(w.state.player.schools).toEqual({});
      expect(w.state.wilds.packs.every((p) => p.clearedDay === -1)).toBe(true);

      // What crossed the border, both ways (units).
      for (const g of ['grain', 'bread', 'wood'] as const) {
        expect(E.total.exports[g], `Emerald Hollow exported ${g}`).toBeGreaterThanOrEqual(MIN[g]);
        expect(R.total.imports[g], `Redstone Gorge imported ${g}`).toBeGreaterThanOrEqual(MIN[g]);
      }
      for (const g of ['iron', 'tools'] as const) {
        expect(R.total.exports[g], `Redstone Gorge exported ${g}`).toBeGreaterThanOrEqual(MIN[g]);
        expect(E.total.imports[g], `Emerald Hollow imported ${g}`).toBeGreaterThanOrEqual(MIN[g]);
      }
      // The trade is one-way by nature: nobody hauls coals to Newcastle.
      expect(E.total.exports.iron + E.total.exports.tools).toBeLessThanOrEqual(24);
      expect(R.total.exports.grain + R.total.exports.wood).toBeLessThanOrEqual(24);

      // Trade did not level the towns: food is still dearer in the gorge, metal in the hollow.
      const avg = (rec: typeof E, g: TradeGood) => rec.priceSum[g] / rec.priceDays;
      expect(E.priceDays).toBe(SOAK_DAYS);
      expect(avg(R, 'grain')).toBeGreaterThanOrEqual(1.5 * avg(E, 'grain'));
      expect(r.late[REDSTONE].grain).toBeGreaterThanOrEqual(1.4 * r.late[EMERALD].grain);
      expect(avg(E, 'tools')).toBeGreaterThanOrEqual(avg(R, 'tools') + 0.5);
      expect(r.late[EMERALD].tools).toBeGreaterThanOrEqual(r.late[REDSTONE].tools + 0.5);
      expect(E.prices.tools).toBeGreaterThan(R.prices.tools);
      expect(E.prices.iron).toBeGreaterThanOrEqual(2 * R.prices.iron);

      // Steady state: the second 50 days trade most of what the first 50 did. Before commit 8 the
      // bar was 80 %; the seasons now move it (measured 0.79 - 1.04 by value, 0.72 - 0.97 by food,
      // 0.81 - 0.93 by iron): the promised first Famine always falls in the first half and pulls
      // two or three times the usual food down the road, and a seed whose later seasons are all
      // Feasts ships less afterwards. Trade that was dying would fall far below this.
      const second = (a: number, b: number) => a - b;
      const value1 = r.half[EMERALD].earned + r.half[REDSTONE].earned;
      const value2 = second(E.total.earned + R.total.earned, value1);
      expect(value2, `trade value: second half ${value2} vs first ${value1}`).toBeGreaterThanOrEqual(0.65 * value1);
      const food1 = r.half[EMERALD].exports.grain + r.half[EMERALD].exports.bread;
      const food2 = second(E.total.exports.grain + E.total.exports.bread, food1);
      expect(food2, `food: second half ${food2} vs first ${food1}`).toBeGreaterThanOrEqual(0.6 * food1);
      const iron1 = r.half[REDSTONE].exports.iron;
      const iron2 = second(R.total.exports.iron, iron1);
      expect(iron2, `iron: second half ${iron2} vs first ${iron1}`).toBeGreaterThanOrEqual(0.7 * iron1);

      // Nobody went without. (Emerald's 154 tool-less worker-days are the pick-up lag the
      // standalone village has too; without the carts it is over 700.)
      expect(r.toolless[EMERALD]).toBeLessThanOrEqual(220);
      expect(r.toolless[REDSTONE]).toBeLessThanOrEqual(200);
      for (const s of w.settlements) {
        const st = s.sim.state.stats;
        expect(st.reliefMeals, `${s.spec.name} relief meals`).toBe(0);
        expect(st.starvingMinutes, `${s.spec.name} starving minutes`).toBe(0);
        expect(st.forcedArrivals).toBe(0);
        // A villager who missed the wage table on the last morning is owed that one wage (it happens
        // without the realm too); nobody is owed more, and the treasury can pay it.
        expect(Math.max(...s.sim.state.villagers.map((v) => v.owedWages)), `${s.spec.name} wages owed`).toBeLessThanOrEqual(s.sim.config.wage);
        // Trade never took a treasury under its floor (1.75 wage bills); wages and tax move it a little either side.
        expect(r.minTreasury[s.id]).toBeGreaterThanOrEqual(w.treasuryFloor(s.id) - 6);
      }
      expect(Math.max(...r.maxTreasury)).toBeLessThanOrEqual(0.8 * w0(w));

      // The carts ran, nothing limped, nothing was forced.
      expect(w.state.stats.trips).toBeGreaterThanOrEqual(150);
      expect(w.state.stats.limps).toBe(0);
      expect(w.state.stats.forcedLegs).toBe(0);
      // Every cart and courier that left came home (the peddler has no home to return to).
      for (const kind of ['cart', 'courier'] as const) {
        expect(r.events[`departed:${kind}`], `${kind}s out and home`).toBe(r.events[`returned:${kind}`] + w.state.caravans.filter((c) => c.kind === kind && c.phase !== 'idle').length);
      }
      expect(r.events.caravanTraded).toBeGreaterThanOrEqual(120);
      const snap = w.snapshot();
      expect(snap.balanced).toBe(true);
      expect(snap.settlements.length).toBe(2);

      // ---- commit 8: the seasons, the road, the boards and the two Chiefs, with nobody playing ----
      const st = w.state.stats;
      // Famine and Feast both came, the promised Famine first: Redstone Gorge, on day 6 - 10.
      expect(st.famines).toBeGreaterThanOrEqual(1);
      expect(st.feasts).toBeGreaterThanOrEqual(1);
      expect(r.events.macroStarted).toBe(st.famines + st.feasts);
      expect(r.events.macroStarted - r.events.macroEnded).toBe(w.state.macro.filter((m) => m.active).length);
      // (Soak day d runs from 05:30 of calendar day d, so an event that began at midnight of day 6 shows on soak day 5.)
      expect(r.macros[0]).toMatchObject({ kind: 'famine', settlement: REDSTONE });
      expect(r.macros[0].day).toBeGreaterThanOrEqual(5);
      expect(r.macros[0].day).toBeLessThanOrEqual(9);
      // Prices answered: the Famine town re-posted at once, dearer food and never cheaper...
      const first = r.macros[0];
      expect(first.now.grain + first.now.bread, 'food is dearer the day the Famine is cried').toBeGreaterThan(first.was.grain + first.was.bread);
      for (const m of r.macros) {
        const sign = m.kind === 'famine' ? 1 : -1;
        expect(sign * (m.now.grain - m.was.grain), `${m.kind} grain price`).toBeGreaterThanOrEqual(0);
        expect(sign * (m.now.bread - m.was.bread), `${m.kind} bread price`).toBeGreaterThanOrEqual(0);
      }
      // ...and the carts answered the prices: on its Famine days Redstone Gorge took in at least
      // 1.5 times the food of an ordinary day (measured 2.5 - 3.2 times).
      const haul = famineHaul(r, REDSTONE);
      expect(haul.days).toBeGreaterThanOrEqual(3);
      expect(haul.famine, `food into Redstone Gorge: ${haul.famine.toFixed(1)} a Famine day vs ${haul.other.toFixed(1)}`).toBeGreaterThanOrEqual(1.5 * haul.other);
      // What a hungry town could not pay for was sent on credit, and the promise was kept or written off.
      expect(st.creditGiven).toBeGreaterThan(0);
      expect(st.creditRepaid).toBeGreaterThanOrEqual(st.creditForgiven);

      // The road: carts were stopped, some robbed, some fought clear, beasts only harried; every
      // ambush ended; loot lay in the stashes (never 10 % of the realm's coin) until wardens brought it home.
      expect(st.ambushes).toBeGreaterThanOrEqual(15);
      expect(r.events.ambushStarted).toBe(st.ambushes);
      expect(r.events.ambushEnded).toBe(st.ambushes - w.state.ambushes.length);
      expect(st.robberies).toBeGreaterThanOrEqual(3);
      expect(st.repelled).toBeGreaterThanOrEqual(5);
      expect(st.harried).toBeGreaterThanOrEqual(1);
      expect(st.robberies + st.repelled + st.harried).toBe(r.events.ambushEnded);
      expect(st.ambushesLive).toBe(0);
      expect(r.maxStashCoin).toBeGreaterThan(0);
      expect(r.maxStashCoin, 'stashes against the realm').toBeLessThan(0.1 * w0(w));
      expect(st.sweeps).toBeGreaterThanOrEqual(20);
      expect(st.campsCleared).toBeGreaterThanOrEqual(1);
      expect(r.wardenCoin + r.wardenGoods, 'a warden sweep brought loot home').toBeGreaterThan(0);
      expect(r.wardenCoin).toBe(st.returnedCoin);

      // The boards: notices went up (never more than four a board, checked daily), nobody took
      // them, and every lapsed reward went back to the coin it came from.
      expect(st.contractsPosted).toBeGreaterThanOrEqual(40);
      expect(st.contractsDone + st.contractsFailed).toBe(0);
      expect(st.escrowPaid).toBe(0);
      expect(st.contractsExpired).toBe(r.events.contractFailed);
      expect(st.escrowRefunded).toBe(st.escrowed - w.state.escrow);
      expect(r.maxEscrow).toBeLessThanOrEqual(2 * w.state.rules.contracts.escrowMax);

      // The Chiefs: two towns that feed each other stay on terms (regard 24 - 50 measured), with
      // no embargo, and news of all of it travelled.
      expect(r.regard.min).toBeGreaterThanOrEqual(10);
      expect(['cordial', 'allied']).toContain(w.relation(EMERALD, REDSTONE)!.stance);
      expect(st.embargoes).toBe(0);
      expect(r.events.newsArrived).toBeGreaterThanOrEqual(20);
      expect(r.events['departed:courier']).toBeGreaterThanOrEqual(5);
      expect(r.events.caravanLoading).toBeGreaterThanOrEqual(r.events.caravanDeparted);
    });
  }

  it('apart, each town fails at what the other provides', () => {
    const spec = defaultWorldSpec();
    spec.roads = [];
    const w = createWorldSim({ seed: 1, spec });
    const toolless = [0, 0];
    for (let d = 1; d <= SOAK_DAYS; d++) {
      w.tick(DAY);
      for (const s of w.settlements) for (const v of s.sim.state.villagers) if (TOOL_ROLES.includes(v.role) && !v.hasTool) toolless[s.id]++;
    }
    expectHonest(w, 'no road');
    expect(w.state.stats.trips).toBe(0);
    const E = w.settlement(EMERALD).sim.state, R = w.settlement(REDSTONE).sim.state;
    // Emerald Hollow slows: its workers stand tool-less three times as often, and its forge is all but cold.
    expect(toolless[EMERALD]).toBeGreaterThanOrEqual(3 * Math.max(1, soaked[1]?.toolless[EMERALD] ?? 154));
    expect(E.audit.produced.tools).toBeLessThan(60);
    expect(w.state.settlements[EMERALD].prices.tools).toBe(w.state.trade.cap.tools);
    // Redstone Gorge goes hungry: relief bread, starving days, an empty treasury.
    expect(R.stats.reliefMeals).toBeGreaterThan(20);
    expect(R.stats.starvingMinutes).toBeGreaterThan(100_000);
    expect(R.treasury).toBeLessThan(w.wageReserve(REDSTONE));
    expect(w.state.settlements[REDSTONE].prices.bread).toBe(w.state.trade.cap.bread);
  });
});

// ------------------------------------------------------------------ scripted players

const PLAYER_PARTY = -1;

/** Put the player at a town's gate (inside its jurisdiction). */
function standIn(w: WorldSim, s: number): void {
  const gate = w.settlement(s).sim.layout.gateRoad;
  expect(w.setPlayerPos(gate.x, gate.z)).toBe(s);
}

/** The player's coin in the town they stand in. */
function playerCoin(w: WorldSim): number {
  return w.settlement(w.state.player.settlement).sim.state.player.coin;
}

/** The player spends everything they hold in the town they stand in (lodging, the smith, the tea house). */
function spendAll(w: WorldSim): number {
  const sim = w.settlement(w.state.player.settlement).sim;
  return sim.transfer(PLAYER_PARTY, -2, sim.state.player.coin, 'spent in town');
}

function units(stock: Stock): number {
  return GOODS.reduce((n, g) => n + stock[g], 0);
}

describe('world sim: 100-day realm soak (stress)', () => {
  it('(a) Famine-heavy: Famines back to back in alternating towns, and nobody starves', () => {
    // The realm's fields feed its mouths with about a quarter to spare (16 700 grain a hundred days
    // against 13 250 baked and eaten), and a Famine takes 65 % of a town's harvest. So no rule of
    // trade or relief can carry both towns through Famine every day: past about three days in
    // five there is not enough grain in the realm (`worldRealm.test.ts` runs that case and shows
    // the realm recovering). This run sits just inside the bound - four days in Redstone Gorge,
    // the next four in Emerald Hollow, six days to recover, again and again: fourteen Famines
    // where an ordinary hundred days sees three to seven.
    const spec = defaultWorldSpec();
    spec.rules = { macro: { auto: false } };
    const w = createWorldSim({ seed: 11, spec });
    let cried = 0;
    const r = soak(w, {
      day(world, day) {
        const k = (day - 3) % 14;
        if (day < 3 || (k !== 0 && k !== 4)) return;
        const town = k === 0 ? REDSTONE : EMERALD;
        expect(world.triggerMacro('famine', town, 4)).toMatchObject({ ok: true });
        // One event at a time in a town.
        expect(world.triggerMacro('feast', town, 2).ok).toBe(false);
        cried++;
      },
    });
    const st = w.state.stats;
    expect(cried).toBe(14);
    expect(st.famines).toBe(14);
    expect(st.feasts).toBe(0);
    expect(r.events.macroEnded).toBe(14);
    expect(r.macros.every((m) => m.days === 4)).toBe(true);
    for (const m of r.macros) {
      expect(m.now.grain, 'a Famine never cheapens grain').toBeGreaterThanOrEqual(m.was.grain);
      expect(m.now.bread, 'a Famine never cheapens bread').toBeGreaterThanOrEqual(m.was.bread);
    }
    // The carts answered both ways: each town took in far more food in its own Famines than
    // otherwise (measured: the gorge 45 a day against 17, the hollow 13 against 1.5).
    for (const town of [EMERALD, REDSTONE]) {
      const haul = famineHaul(r, town);
      expect(haul.days).toBe(28);
      expect(haul.famine, `food into ${w.settlement(town).spec.name}`).toBeGreaterThanOrEqual(1.5 * haul.other);
    }
    expect(famineHaul(r, EMERALD).famine).toBeGreaterThan(4);
    // Relief credit carried the gorge, and inside the bound every promise was kept (measured 674 given, 674 repaid).
    expect(st.creditGiven).toBeGreaterThanOrEqual(200);
    expect(st.creditRepaid).toBeGreaterThanOrEqual(0.8 * (st.creditGiven - Math.abs(w.relation(EMERALD, REDSTONE)!.debt)));
    // Nobody starved (every villager ate every day: the daily check), nobody needed relief meals,
    // and the ordinary trade went on underneath.
    for (const s of w.settlements) {
      expect(s.sim.state.stats.starvingMinutes, `${s.spec.name} starving`).toBe(0);
      expect(s.sim.state.stats.reliefMeals, `${s.spec.name} relief meals`).toBe(0);
    }
    expect(st.trips).toBeGreaterThanOrEqual(150);
    expect(w.state.settlements[REDSTONE].total.exports.iron).toBeGreaterThanOrEqual(MIN.iron);
    expect(r.regard.min).toBeGreaterThanOrEqual(10);
    expect(st.embargoes).toBe(0);
  });

  it('(b) bandit-heavy: every camp at its cap, the wardens weakened, and nobody embodies a single ambush', () => {
    const spec = defaultWorldSpec();
    spec.camps = spec.camps!.map((c) => ({ ...c, strength: c.cap }));
    spec.rules = {
      threats: { ambushPct: { bandits: 5, cultists: 6, wolves: 3, boar: 9 }, regrowDays: 1, respawnDays: 2, sweepEveryDays: 6, sweepBonus: -2 },
    };
    const w = createWorldSim({ seed: 12, spec });
    const r = soak(w, { keep: ['ambushStarted', 'ambushEnded', 'wardenSweep'] });
    const st = w.state.stats, t = w.state.rules.threats;
    // Four times the usual trouble (measured 128 ambushes, 28 robberies, 63 driven off, 37 harried)...
    expect(st.ambushes).toBeGreaterThanOrEqual(80);
    expect(st.robberies).toBeGreaterThanOrEqual(15);
    expect(st.repelled).toBeGreaterThanOrEqual(30);
    expect(st.harried).toBeGreaterThanOrEqual(15);
    // ...all of it settled by the dice, every one inside its window, the beasts never robbing.
    expect(st.ambushesLive).toBe(0);
    const started = new Map<number, Extract<WorldEvent, { type: 'ambushStarted' }>>();
    let ended = 0;
    for (const e of r.log) {
      if (e.type === 'ambushStarted') started.set(e.id, e);
      else if (e.type === 'ambushEnded') {
        ended++;
        const s = started.get(e.id)!;
        expect(e.live).toBe(false);
        if (s.harass) expect(e.robbed, 'wolves and the boar only harry').toBe(false);
        if (e.robbed) expect(e.coin + units(e.goods)).toBeGreaterThan(0);
        else expect(e.coin + units(e.goods)).toBe(0);
      }
    }
    expect(ended).toBe(st.ambushes - w.state.ambushes.length);
    // The wardens rode and mostly lost (measured 32 sweeps, no camp cleared).
    const sweeps = r.log.filter((e) => e.type === 'wardenSweep');
    expect(sweeps.length).toBe(st.sweeps);
    expect(sweeps.length).toBeGreaterThanOrEqual(15);
    expect(sweeps.filter((e) => e.type === 'wardenSweep' && !e.won).length).toBeGreaterThan(sweeps.length / 2);
    // A camp's strongbox is capped, so even an unchecked camp cannot bleed the realm of coin:
    // two robber camps, `stashCoinMax` each, and all of it still in the books (the daily check).
    const robberCamps = w.state.camps.filter((c) => c.kind === 'bandits' || c.kind === 'cultists').length;
    expect(r.maxStashCoin).toBeGreaterThan(0);
    expect(r.maxStashCoin).toBeLessThanOrEqual(robberCamps * t.stashCoinMax);
    expect(r.maxStashCoin).toBeLessThan(0.1 * w0(w));
    expect(w.audit().coin.stashes).toBe(st.stashedCoin - st.returnedCoin);
    // The towns still live off each other (measured grain 1644, bread 1140, iron 196), and nobody starved.
    expect(st.trips).toBeGreaterThanOrEqual(150);
    expect(w.state.settlements[EMERALD].total.exports.grain).toBeGreaterThanOrEqual(MIN.grain / 2);
    expect(w.state.settlements[REDSTONE].total.exports.iron).toBeGreaterThanOrEqual(MIN.iron / 2);
    for (const s of w.settlements) expect(s.sim.state.stats.starvingMinutes, `${s.spec.name} starving`).toBe(0);
    // A robbed cart gets a guard for a few days.
    expect(w.state.caravans.filter((c) => c.kind === 'cart').every((c) => c.robbed > 0 && c.escortUntilDay > 0)).toBe(true);
  });

  it('(c) feud: provocations until the gates close, then gifts buy the peace back', () => {
    const w = createWorldSim({ seed: 13 });
    const D = w.state.rules.diplomacy;
    const shut = new Set<number>();
    const refused: string[] = [];
    let declared = 0, sent = 0, sentCoin = 0;
    const r = soak(w, {
      keep: ['relationChanged', 'giftDelivered'],
      day(world, day) {
        // The player holds Emerald Hollow's seat for the whole run.
        world.settlement(EMERALD).sim.state.office.holder = PLAYER_PARTY;
        const rel = world.relation(EMERALD, REDSTONE)!;
        if (day >= 10 && day < 40) {
          // The quarrel. Every morning a brawl at the Border Stone (the door the society layer
          // uses for what people say and do), the highest toll the law allows, and the gate shut
          // whenever the council will stand for it. Redstone's Chief answers by himself.
          expect(world.adjustRegard(EMERALD, REDSTONE, -6, 'A brawl at the Border Stone')).not.toBeNull();
          if (rel.decreeA !== D.tariffMax) expect(world.setTariff(EMERALD, REDSTONE, 99)).toMatchObject({ ok: true });
          const e = world.declareEmbargo(EMERALD, REDSTONE);
          if (e.ok) declared++;
          else refused.push(e.reason);
        } else if (day >= 40) {
          // The peace: custom at the gate again, the gate open, and coin sent with a rider.
          if (rel.decreeA !== -1) expect(world.setTariff(EMERALD, REDSTONE, -1)).toMatchObject({ ok: true });
          if (rel.embargoUntil > world.state.minute && rel.embargoBy === EMERALD) expect(world.liftEmbargo(EMERALD, REDSTONE).ok).toBe(true);
          if (rel.regard < D.allied && day % 2 === 0) {
            const g = world.sendGift(EMERALD, REDSTONE, 24);
            if (g.ok) {
              sent++;
              sentCoin += 24;
            }
          }
        }
        // A gate that is shut now is shut when the yards load (05:45) and when the carts would leave.
        if (rel.embargoUntil > world.state.minute + 60) shut.add(day);
      },
      events(_world, day, events) {
        if (!shut.has(day)) return;
        // No chartered cart leaves either yard (the peddler and the couriers still pass).
        for (const e of events) if (e.type === 'caravanDeparted') expect(e.kind, `a ${e.kind} left on day ${day} with the gate shut`).not.toBe('cart');
      },
    });
    const st = w.state.stats, rel = w.relation(EMERALD, REDSTONE)!;
    const changes = r.log.filter((e): e is Extract<WorldEvent, { type: 'relationChanged' }> => e.type === 'relationChanged');
    // The quarrel went all the way down: tense, feud, the floor of the scale (measured -98 at a
    // day's end, -100 within the day), and regard never left the scale.
    expect(changes.some((e) => e.stance === 'tense')).toBe(true);
    expect(changes.some((e) => e.stance === 'feud' && e.tariff === D.tariff.feud)).toBe(true);
    expect(Math.min(...changes.map((e) => e.regard))).toBe(-100);
    expect(r.regard.min).toBeLessThanOrEqual(D.embargoAt);
    // The gates closed five times: twice by the player's decree, and three times Redstone Gorge's
    // own Chief closed them unasked once regard fell to -60. Between embargoes the council made
    // both of them wait, and it would not starve a neighbour.
    expect(declared).toBe(2);
    expect(st.embargoes).toBe(5);
    expect(shut.size).toBe(2 * st.embargoes);
    expect(refused).toContain('The gates are already closed');
    expect(refused.some((x) => /will not close the gates again before day/.test(x))).toBe(true);
    // Every embargo ended on time (checked daily) and the carts ran again in between.
    expect(rel.embargoUntil).toBe(0);
    expect(st.trips).toBeGreaterThanOrEqual(200);
    // The peace was bought with real coin: every gift left Emerald Hollow's treasury on a courier
    // and arrived whole in Redstone Gorge's (measured 20 gifts, 480 coin).
    const gifts = r.log.filter((e): e is Extract<WorldEvent, { type: 'giftDelivered' }> => e.type === 'giftDelivered');
    expect(sent).toBeGreaterThanOrEqual(8);
    expect(gifts.filter((g) => g.from === EMERALD).reduce((n, g) => n + g.amount, 0)).toBe(sentCoin);
    expect(st.giftCoin).toBe(gifts.reduce((n, g) => n + g.amount, 0));
    expect(gifts.every((g) => g.regard > 0 && g.regard <= D.giftMaxRegard)).toBe(true);
    // ...and it worked: the towns ended allied (or a point short of it), custom at the gate.
    expect(rel.regard).toBeGreaterThanOrEqual(D.allied - 5);
    expect(['cordial', 'allied']).toContain(rel.stance);
    expect(rel.decreeA).toBe(-1);
    expect(rel.decreeB).toBe(-1);
    expect(r.regard.max).toBeGreaterThanOrEqual(D.allied);
    // A quarrel between Chiefs starved nobody.
    for (const s of w.settlements) expect(s.sim.state.stats.starvingMinutes, `${s.spec.name} starving`).toBe(0);
  });

  it('(d) outlaw: the player robs a cart every third day and sells the loot across the border', () => {
    const w = createWorldSim({ seed: 14 });
    let raids = 0, coin = 0, sold = 0, soldClean = 0, refusedKnown = 0, spent = 0;
    const heat = [0, 0];
    const sell = (world: WorldSim): void => {
      const S = world.state;
      for (const g of TRADE_GOODS) {
        if (S.player.pack[g] <= 0) continue;
        const sale = world.sellPack(g, S.player.pack[g]);
        if (sale.ok) {
          expect(sale.paid).toBe(sale.sold * S.settlements[S.player.settlement].prices[g]);
          sold += sale.sold;
        } else if (/has heard/.test(sale.reason)) refusedKnown++;
      }
    };
    const r = soak(w, {
      keep: ['caravanRobbed', 'newsArrived'],
      run(world, day) {
        const S = world.state;
        let used = 0;
        if (day % 3 === 0) {
          // Wait by the road for a laden cart that is well clear of its own gate.
          let cart: Caravan | undefined;
          while (used < 12 * 60 && !cart) {
            world.tick(1);
            used++;
            cart = S.caravans.find((c) => c.kind === 'cart' && c.phase === 'outbound' && c.ambush === 0 && S.minute - c.phaseSince >= 60 && units(c.cargo) > 0);
          }
          if (cart) {
            const victim = cart.home, far = cart.dest;
            world.setPlayerPos(cart.x, cart.z);
            const at = S.player.settlement;
            const purse0 = playerCoin(world), cartPurse = cart.purse;
            world.report({ type: 'caravanStruck', id: cart.id, by: 'player' });
            let took = 0;
            for (const g of TRADE_GOODS) {
              if (cart.cargo[g] <= 0 || took >= 2) continue;
              world.report({ type: 'cargoGrabbed', caravan: cart.id, good: g, qty: Math.min(S.trade.lot[g], cart.cargo[g]), by: 'player' });
              took++;
            }
            world.report({ type: 'purseGrabbed', caravan: cart.id, by: 'player' });
            const box = playerCoin(world) - purse0;
            // The strongbox opens once a trip, and what came out of it came out of the cart's purse.
            world.report({ type: 'purseGrabbed', caravan: cart.id, by: 'player' });
            expect(playerCoin(world) - purse0).toBe(box);
            expect(cart.purse).toBe(cartPurse - box);
            coin += box;
            raids++;
            heat[at] = Math.max(heat[at], world.settlement(at).sim.state.crime.heat);
            // Over the border before the hue and cry: the town that has not heard yet still buys.
            const market = at === victim ? far : victim;
            standIn(world, market);
            const before = sold;
            sell(world);
            soldClean += sold - before;
          }
        } else {
          // A quiet day: try the market again (where the word has arrived, nobody buys) and spend
          // the takings. (Heat cools within hours, so by morning no fine is owed.)
          sell(world);
          const sim = world.settlement(S.player.settlement).sim;
          heat[S.player.settlement] = Math.max(heat[S.player.settlement], sim.state.crime.heat);
          spent += spendAll(world);
        }
        world.tick(DAY - used);
      },
    });
    const st = w.state.stats, S = w.state, t = S.rules.threats;
    // A raid every third day (measured 22 of a possible 33: some mornings no laden cart came by).
    expect(raids).toBeGreaterThanOrEqual(15);
    expect(st.playerRobberies).toBe(raids);
    // What was taken is exactly what the carts lost: lots into the pack, the strongbox into the purse.
    const robbed = r.log.filter((e): e is Extract<WorldEvent, { type: 'caravanRobbed' }> => e.type === 'caravanRobbed');
    expect(robbed.reduce((n, e) => n + e.coin, 0)).toBe(coin);
    expect(coin).toBeGreaterThan(0);
    expect(coin).toBeLessThanOrEqual(raids * t.robCoinMax);
    const lots = robbed.reduce((n, e) => n + units(e.goods), 0);
    expect(lots).toBeGreaterThan(0);
    expect(sold + units(S.player.pack), 'loot is sold or still in the pack').toBe(lots);
    // Across the border the loot sold while nobody knew (measured 131 units on the day of the
    // raid, 210 in all); where the word had arrived the steward would not touch it.
    expect(soldClean).toBeGreaterThan(0);
    expect(refusedKnown).toBeGreaterThan(0);
    // The hue and cry: heat at once where the law saw it, and in the other town when the news
    // came in (the realm adds it, and says so on the event).
    expect(heat[EMERALD]).toBeGreaterThanOrEqual(t.robHeat);
    expect(heat[REDSTONE]).toBeGreaterThanOrEqual(t.robHeat);
    const word = r.log.filter((e): e is Extract<WorldEvent, { type: 'newsArrived' }> => e.type === 'newsArrived' && e.item.kind === 'stole_from');
    expect(word.length).toBeGreaterThanOrEqual(raids - 3);
    for (const e of word) {
      expect(e.item.about).toBe('player');
      expect(e.heat).toBe(t.robHeat);
      // "You stole from ...".
      expect(e.item.detail).toMatch(/^the (Green Banner|Red Anvil) caravan of (Emerald Hollow|Redstone Gorge), on the Trade Road$/);
    }
    // The outlaw's coin went back into the towns, the carts kept running and nobody starved.
    expect(spent).toBeGreaterThanOrEqual(coin);
    expect(st.playerCrossings).toBeGreaterThanOrEqual(raids);
    expect(st.trips).toBeGreaterThanOrEqual(150);
    for (const s of w.settlements) expect(s.sim.state.stats.starvingMinutes, `${s.spec.name} starving`).toBe(0);
  });

  it('(e) churn: towns hydrate and dehydrate at random and no body ever reports', () => {
    const w = createWorldSim({ seed: 5 });
    let lcg = 12345;
    const roll = () => {
      lcg = (Math.imul(lcg, 1664525) + 1013904223) >>> 0;
      return lcg / 4294967296;
    };
    let flips = 0;
    const r = soak(w, {
      day(world) {
        for (const s of world.settlements) {
          if (roll() < 0.35) {
            world.setEmbodied(s.id, !s.embodied);
            flips++;
          }
        }
      },
    });
    expect(flips).toBeGreaterThan(40);
    // Bodies that never report are walked by their deadlines; the realm still trades.
    const forced = w.settlements.reduce((n, s) => n + s.sim.state.stats.forcedArrivals, 0);
    expect(forced).toBeGreaterThan(500);
    expect(w.state.stats.trips).toBeGreaterThanOrEqual(100);
    expect(w.state.settlements[EMERALD].total.exports.grain).toBeGreaterThanOrEqual(MIN.grain / 2);
    expect(w.state.settlements[REDSTONE].total.exports.iron).toBeGreaterThanOrEqual(MIN.iron / 2);
    for (const s of w.settlements) expect(s.sim.state.stats.starvingMinutes).toBe(0);
    expect(r.events.caravanDeparted).toBeGreaterThan(0);
    // Nobody embodied an ambush either: the dice settled every one, and the seasons still turned.
    expect(w.state.stats.ambushes).toBeGreaterThan(0);
    expect(w.state.stats.ambushesLive).toBe(0);
    expect(r.events.ambushEnded).toBe(w.state.stats.ambushes - w.state.ambushes.length);
    expect(w.state.stats.famines).toBeGreaterThanOrEqual(1);
    expect(w.state.stats.contractsPosted).toBeGreaterThan(0);
  });

  it('(f) three towns: a third settlement and its road are founded on day 20, with a camp beside the new road', () => {
    const w = createWorldSim({ seed: 6 });
    let fordFounded = 0, reedCamp = -1, reedDen = -1;
    const r = soak(w, {
      keep: ['ambushStarted', 'contractPosted', 'wardenSweep', 'newsArrived'],
      day(world, day) {
        if (day !== 20) return;
        const spec = willowFordSpec();
        world.foundSettlement(spec, fordRoadSpec(EMERALD, world.settlements.length, spec));
        fordFounded = w0(world);
        // Robbers move in beside the new road (nothing in the camp code knows which road is which).
        const camp = world.addCamp({ kind: 'bandits', name: 'Reed Marker Camp', site: { x: 236, z: 300 }, strength: 3, cap: 4 });
        reedCamp = camp.id;
        const den = world.addCamp({ kind: 'wolves', name: 'Reedbank Den', site: { x: 200, z: 262 }, strength: 4, cap: 4 });
        reedDen = den.id;
        expect(world.state.roads[den.road].name).toBe('Ford Track');
        expect(world.state.roads[camp.road].name).toBe('Ford Track');
        expect(w0(world)).toBe(fordFounded);
      },
    });
    expect(w.settlements.length).toBe(3);
    expect(fordFounded).toBe(w0(w));
    expect(w.audit().w0).toBe(436 + w.settlement(REDSTONE).sim.coinExpected + w.settlement(2).sim.coinExpected);
    expect(r.events.settlementFounded).toBe(1);
    const F = w.state.settlements[2];
    // The newcomer's cart found work, and the old trade went on.
    const fordCart = w.state.caravans.find((c) => c.kind === 'cart' && c.home === 2)!;
    const fordTrade = TRADE_GOODS.reduce((n, g) => n + F.total.exports[g] + F.total.imports[g], 0);
    expect(fordTrade).toBeGreaterThan(0);
    expect(fordCart.trips + w.state.caravans.filter((c) => c.dest === 2).reduce((n, c) => n + c.trips, 0)).toBeGreaterThan(0);
    expect(w.state.settlements[EMERALD].total.exports.grain).toBeGreaterThanOrEqual(MIN.grain / 2);
    expect(w.state.settlements[REDSTONE].total.exports.iron).toBeGreaterThanOrEqual(MIN.iron / 2);
    for (const s of w.settlements) expect(s.sim.state.stats.starvingMinutes, `${s.spec.name} starving`).toBe(0);
    expect(w.snapshot().settlements.length).toBe(3);
    // Everything new is per town and per pair: a second relation, a third board, seasons for the
    // newcomer, news in its street, and the new camp on the new road.
    expect(w.state.relations.map((x) => [x.a, x.b])).toEqual([[EMERALD, REDSTONE], [EMERALD, 2]]);
    expect(w.relation(REDSTONE, 2)).toBeNull();
    const reed = w.camp(reedCamp)!, den = w.camp(reedDen)!;
    expect(w.state.rules.contracts.perBoard).toBe(4); // per board, checked daily for all three
    const onFord = r.log.filter((e) => e.type === 'ambushStarted' && (e.camp === reedCamp || e.camp === reedDen));
    expect(onFord.length).toBeGreaterThanOrEqual(2);
    expect(reed.ambushes).toBeGreaterThanOrEqual(1);
    expect(den.ambushes).toBeGreaterThanOrEqual(1);
    // The wardens whose stretch of the Ford Track it is rode against them.
    const rides = r.log.filter((e): e is Extract<WorldEvent, { type: 'wardenSweep' }> => e.type === 'wardenSweep' && (e.camp === reedCamp || e.camp === reedDen));
    expect(rides.some((e) => e.town === 2), "Willow Ford's wardens rode").toBe(true);
    expect(rides.some((e) => e.won)).toBe(true);
    expect(rides.length).toBeGreaterThanOrEqual(1);
    const posted = r.log.filter((e): e is Extract<WorldEvent, { type: 'contractPosted' }> => e.type === 'contractPosted' && e.contract.poster === 2);
    // The newcomer's own board carried work for its neighbour in need.
    expect(posted.some((e) => e.contract.kind === 'deliver' && e.contract.to === EMERALD && e.contract.payer === EMERALD)).toBe(true);
    expect(r.macros.filter((m) => m.settlement === 2).length).toBeGreaterThanOrEqual(1);
    expect(r.log.filter((e) => e.type === 'newsArrived' && e.at === 2).length).toBeGreaterThanOrEqual(10);
    expect(w.state.caravans.filter((c) => c.kind === 'courier' && (c.home === 2 || c.dest === 2)).length).toBeGreaterThanOrEqual(1);
  });

  it('(g) hired sword: a scripted player works the Notice Boards for a hundred days', () => {
    // A rougher road than usual, so that an escort is worth posting most mornings and sees a fight.
    const spec = defaultWorldSpec();
    spec.rules = { threats: { ambushPct: { bandits: 4, cultists: 5, wolves: 2, boar: 6 } } };
    const w = createWorldSim({ seed: 15, spec });
    const S = w.state;
    const reward = new Map<number, Contract>();
    const earned: Record<ContractKind, number> = { escort: 0, clear: 0, hunt: 0, deliver: 0 };
    let accepted = 0, abandoned = 0, fought = 0, spent = 0, refusedFar = 0;
    const standing0 = w.settlements.map((s) => s.sim.state.player.standing);
    const open = (at: number, kind: ContractKind): Contract | undefined =>
      S.contracts.find((k) => k.state === 'open' && k.poster === at && k.kind === kind && k.deadline > S.minute + 30);
    /** Fight whatever is on the road with the cart: claim it, fell the party one a minute. */
    const fight = (cart: Caravan): void => {
      const a = S.ambushes.find((x) => x.caravan === cart.id);
      if (!a) return;
      if (!a.live) {
        w.report({ type: 'ambushLive', id: a.id });
        fought++;
      } else w.report({ type: 'foeSlain', camp: a.camp, byPlayer: true, ambush: a.id });
    };
    const r = soak(w, {
      keep: ['contractPosted', 'contractDone', 'contractFailed', 'contractAccepted', 'contractAbandoned', 'campCleared', 'ambushEnded', 'newsArrived'],
      run(world, day) {
        let used = 0;
        const step = (): void => {
          world.tick(1);
          used++;
        };
        const here = S.player.settlement;
        // A notice is taken at the board it hangs on.
        const far = S.contracts.find((k) => k.state === 'open' && k.poster !== here);
        if (far && day % 10 === 0) {
          expect(world.acceptContract(far.id)).toMatchObject({ ok: false });
          refusedFar++;
        }
        const escort = open(here, 'escort'), deliver = open(here, 'deliver'), clear = open(here, 'clear'), hunt = open(here, 'hunt');
        if (day % 7 === 0 && (clear ?? hunt)) {
          // Second thoughts: take a notice and hand it back. A point of Standing, and it is up again.
          const k = (clear ?? hunt)!;
          const before = world.settlement(here).sim.state.player.standing;
          expect(world.acceptContract(k.id).ok).toBe(true);
          expect(world.abandonContract(k.id).ok).toBe(true);
          expect(k.state).toBe('open');
          expect(world.settlement(here).sim.state.player.standing).toBe(Math.max(0, before - S.rules.contracts.abandonStanding));
          accepted++;
          abandoned++;
        } else if (escort && day % 2 === 0) {
          // Ride with the morning cart, all the way to the far gate.
          const cart = world.caravan(escort.caravan!)!;
          expect(world.acceptContract(escort.id).ok).toBe(true);
          accepted++;
          // (A morning the yard has nothing to send, the cart stays in and the notice lapses at ten at night.)
          while (escort.state === 'accepted' && used < 17 * 60) {
            step();
            world.setPlayerPos(cart.x, cart.z);
            fight(cart);
          }
          expect(escort.state, `escort of day ${day}: ${escort.reason}`).not.toBe('accepted');
        } else if (deliver) {
          // Shoulder the lots here, hand them to the steward over there.
          const coin0 = playerCoin(world);
          expect(world.acceptContract(deliver.id).ok).toBe(true);
          accepted++;
          expect(S.player.pack[deliver.good!]).toBe(deliver.carried);
          expect(world.deliverContract(deliver.id), 'not at this gate').toMatchObject({ ok: false, delivered: 0 });
          expect(playerCoin(world)).toBe(coin0);
          standIn(world, deliver.to!);
          const carried = deliver.carried!;
          expect(world.deliverContract(deliver.id)).toMatchObject({ ok: true, delivered: carried });
          expect(S.player.pack[deliver.good!]).toBe(0);
        } else if (clear ?? hunt) {
          const k = (clear ?? hunt)!;
          expect(world.acceptContract(k.id).ok).toBe(true);
          accepted++;
          if (k.target === 'cave') {
            // Down the town's cave: fell what the notice asks for.
            const sim = world.settlement(k.poster).sim;
            for (let n = 0; n < k.need! && k.state === 'accepted'; n++) {
              const ch = sim.state.cave.chambers.find((c) => c.alive > 0)!;
              sim.monsterSlain({ kind: 'slime', chamber: ch.id, byPlayer: true });
              step();
            }
          } else {
            // Out to the camp: the 3D layer reports the assault and every foe that falls.
            const camp = world.camp(k.camp!)!;
            world.setPlayerPos(camp.site.x, camp.site.z);
            world.report({ type: 'campAssaulted', camp: camp.id });
            for (let n = camp.strength; n > 0; n--) {
              step();
              world.report({ type: 'foeSlain', camp: camp.id, byPlayer: true });
            }
            expect(camp.strength).toBe(0);
          }
          expect(k.state, `${k.title}: ${k.reason}`).toBe('done');
        }
        // Earnings are spent where they were paid (lodging, the smith, the tea house).
        spent += spendAll(world);
        world.tick(DAY - used);
      },
      events(_world, _day, events) {
        for (const e of events) {
          if (e.type === 'contractPosted') reward.set(e.contract.id, e.contract);
          else if (e.type === 'contractDone') {
            const k = reward.get(e.id)!;
            // Paid in full, out of the escrow that was put up for exactly this notice.
            expect(e.paid, `${k.title} paid`).toBe(k.reward);
            expect(e.standing).toBeGreaterThanOrEqual(k.standing);
            earned[k.kind] += e.paid;
          } else if (e.type === 'contractFailed') {
            expect(e.refunded, `${reward.get(e.id)!.title} refunded`).toBe(reward.get(e.id)!.reward);
          }
        }
      },
    });
    const st = S.stats;
    // Work of every kind was done and paid (measured 16 jobs, 228 coin: 6 escorts, 2 camps, 6
    // hunts, 2 deliveries), each exactly its escrowed reward (checked as it happened)...
    expect(st.contractsDone).toBeGreaterThanOrEqual(10);
    for (const kind of ['escort', 'clear', 'hunt', 'deliver'] as const) expect(earned[kind], `${kind} work paid`).toBeGreaterThan(0);
    const paid = earned.escort + earned.clear + earned.hunt + earned.deliver;
    expect(st.escrowPaid).toBe(paid);
    // ...into the player's hand in the town they stood in, and spent there again.
    expect(spent).toBe(paid);
    // Everything else lapsed and was refunded to the coin it came from; nothing is left over.
    expect(st.escrowed).toBe(st.escrowPaid + st.escrowRefunded + S.escrow);
    expect(r.events.contractAbandoned).toBe(abandoned);
    expect(abandoned).toBeGreaterThanOrEqual(1);
    expect(r.events.contractAccepted).toBe(accepted);
    expect(refusedFar).toBeGreaterThanOrEqual(1);
    // Standing was earned in both towns (escorts and deliveries pay it at both ends).
    w.settlements.forEach((s, i) => expect(s.sim.state.player.standing, `Standing in ${s.spec.name}`).toBeGreaterThan(standing0[i] + 5));
    // Riding with the cart, the player met its ambushes in person: claimed live, the party felled,
    // the cart never robbed while they stood by it.
    expect(fought).toBeGreaterThanOrEqual(1);
    expect(st.ambushesLive).toBe(fought);
    const liveEnds = r.log.filter((e): e is Extract<WorldEvent, { type: 'ambushEnded' }> => e.type === 'ambushEnded' && e.live);
    expect(liveEnds.length).toBe(fought);
    for (const e of liveEnds) expect(e).toMatchObject({ robbed: false, repelled: true, coin: 0 });
    // Camps fell to the player as well as to the wardens, and the road said who did it.
    const cleared = r.log.filter((e): e is Extract<WorldEvent, { type: 'campCleared' }> => e.type === 'campCleared');
    expect(cleared.filter((e) => e.by === 'player').length).toBeGreaterThanOrEqual(2);
    expect(cleared.filter((e) => e.by === 'wardens').length).toBeGreaterThanOrEqual(1);
    const word = r.log.filter((e): e is Extract<WorldEvent, { type: 'newsArrived' }> => e.type === 'newsArrived');
    const slew = word.filter((e) => e.item.kind === 'slew');
    expect(slew.length).toBeGreaterThanOrEqual(1);
    for (const e of slew) {
      expect(e.item.about).toBe('player');
      // "You slew ...".
      expect(e.item.detail).toMatch(/^the (bandits|cultists|spirit boar) of [A-Z]/);
    }
    expect(word.some((e) => e.item.kind === 'contract' && /^a cultivator answered (Emerald Hollow|Redstone Gorge)'s notice/.test(e.item.detail))).toBe(true);
    for (const s of w.settlements) expect(s.sim.state.stats.starvingMinutes, `${s.spec.name} starving`).toBe(0);
  });
});

describe('world sim: determinism and save / load', () => {
  it('same seed -> identical hash; different seed -> different run; 100 days in under 4 s', () => {
    const t0 = performance.now();
    const a = createWorldSim({ seed: 1 });
    a.tick(SOAK_DAYS * DAY);
    const ms = performance.now() - t0;
    expect(ms, `100 realm days took ${ms.toFixed(0)} ms`).toBeLessThan(4000);
    // The soak above ran the same seed day by day, draining events: same bytes.
    if (soaked[1]) expect(a.hash()).toBe(soaked[1].w.hash());
    const b = createWorldSim({ seed: 1 });
    b.tick(SOAK_DAYS * DAY);
    expect(b.hash()).toBe(a.hash());
    const c = createWorldSim({ seed: 2 });
    c.tick(10 * DAY);
    const d = createWorldSim({ seed: 1 });
    d.tick(10 * DAY);
    expect(c.hash()).not.toBe(d.hash());
  });

  it('save on day 37 with a cart mid-road -> load -> identical day-100 hash', () => {
    const a = createWorldSim({ seed: 3 });
    a.tick(36 * DAY);
    let guard = 0;
    while (!a.state.caravans.some((c) => c.kind === 'cart' && c.phase === 'outbound' && c.s > 40 && c.purse > 0)) {
      a.tick(1);
      if (++guard > 3 * DAY) throw new Error('no cart took the road');
    }
    expect(dayOf(a.state.minute)).toBe(37);
    const cart = a.state.caravans.find((c) => c.kind === 'cart' && c.phase === 'outbound')!;
    expect(GOODS.some((g) => cart.cargo[g] > 0)).toBe(true);
    a.drainEvents();
    const json = a.serialize();
    const b = restoreWorldSim(json);
    expect(b.hash()).toBe(a.hash());
    expect(b.state).toEqual(a.state);
    expect(b.settlements.map((s) => s.spec.name)).toEqual(['Emerald Hollow', 'Redstone Gorge']);
    expect(b.caravan(cart.id)).toMatchObject({ phase: 'outbound', s: cart.s, purse: cart.purse });
    expectHonest(b, 'restored');
    const left = SOAK_DAYS * DAY + a.settlement(0).sim.config.startMinute - a.state.minute;
    a.tick(left);
    b.tick(left);
    expect(b.hash()).toBe(a.hash());
    expect(b.serialize()).toBe(a.serialize());
    expectHonest(b, 'day 100 after a load');
    // The restored realm is a live one: it can still be founded into.
    const spec = willowFordSpec();
    expect(b.foundSettlement(spec, fordRoadSpec(EMERALD, 2, spec)).id).toBe(2);
    expectHonest(b, 'founded after a load');
  });

  it('save in the middle of an ambush, with a contract accepted and a Famine on -> load -> identical day-100 hash', () => {
    const spec = defaultWorldSpec();
    spec.rules = { threats: { ambushPct: { bandits: 4, cultists: 5, wolves: 2, boar: 6 } } };
    const a = createWorldSim({ seed: 4, spec });
    a.tick(6 * DAY);
    // Take a notice with days to run, wait for a Famine, a notice still held and robbers on the road at once.
    let guard = 0;
    const held = (): Contract | undefined => a.state.contracts.find((k) => k.state === 'accepted');
    const ready = (): boolean => !!held() && a.state.macro.some((m) => m.active) && a.state.ambushes.some((x) => !x.harass && x.resolveAt - a.state.minute >= 5);
    while (!ready()) {
      if (!held()) {
        const k = a.state.contracts.find((c) => c.state === 'open' && (c.kind === 'clear' || c.kind === 'hunt') && c.deadline - a.state.minute > 2 * DAY);
        if (k) {
          standIn(a, k.poster);
          expect(a.acceptContract(k.id).ok).toBe(true);
        }
      }
      a.tick(1);
      if (++guard > 60 * DAY) throw new Error('no ambush met an accepted contract in a Famine');
    }
    a.drainEvents();
    const contract = held()!, ambush = a.state.ambushes.find((x) => !x.harass)!;
    const cart = a.caravan(ambush.caravan)!;
    expect(cart.ambush).toBe(ambush.id);
    expect(a.state.escrow).toBeGreaterThanOrEqual(contract.reward);
    const b = restoreWorldSim(a.serialize());
    expect(b.hash()).toBe(a.hash());
    expect(b.state).toEqual(a.state);
    expect(b.contract(contract.id)).toEqual(contract);
    expect(b.state.ambushes).toEqual(a.state.ambushes);
    expect(b.state.macro).toEqual(a.state.macro);
    expect(b.state.rules).toEqual(a.state.rules);
    expectHonest(b, 'restored mid-ambush');
    expectBounded(b, 'restored mid-ambush');
    // The same dice fall in both: the ambush ends in the same minute with the same loot.
    const until = ambush.resolveAt - a.state.minute + 1;
    a.tick(until);
    b.tick(until);
    const endA = a.drainEvents().filter((e) => e.type === 'ambushEnded'), endB = b.drainEvents().filter((e) => e.type === 'ambushEnded');
    expect(endA.length).toBeGreaterThanOrEqual(1);
    expect(endB).toEqual(endA);
    const left = SOAK_DAYS * DAY + a.settlement(0).sim.config.startMinute - a.state.minute;
    a.tick(left);
    b.tick(left);
    expect(b.hash()).toBe(a.hash());
    expect(b.serialize()).toBe(a.serialize());
    // The contract the save was holding was settled the same way in both, and its escrow with it.
    expect(a.state.stats.escrowed).toBe(a.state.stats.escrowPaid + a.state.stats.escrowRefunded + a.state.escrow);
    expect(b.state.stats).toEqual(a.state.stats);
    expectHonest(b, 'day 100 after a mid-ambush load');
    expectBounded(b, 'day 100 after a mid-ambush load');
  });

  it('a three-town realm saves and loads too', () => {
    const a = createWorldSim({ seed: 8 });
    a.tick(2 * DAY);
    const spec = willowFordSpec();
    a.foundSettlement(spec, fordRoadSpec(EMERALD, 2, spec));
    a.tick(3 * DAY + 400);
    const b = restoreWorldSim(a.serialize());
    expect(b.settlements.length).toBe(3);
    expect(b.settlement(2).sim.layout).toEqual(spec.layout);
    a.tick(4 * DAY);
    b.tick(4 * DAY);
    expect(b.hash()).toBe(a.hash());
    expectHonest(b, 'three towns restored');
  });

  it('rejects a save that is not a realm', () => {
    expect(() => restoreWorldSim('{"format":"something-else"}')).toThrow();
    expect(() => restoreWorldSim(createVillageSim({ seed: 1 }).serialize())).toThrow();
  });

  it('the snapshot gives the realm ledger everything it needs', () => {
    const w = createWorldSim({ seed: 1 });
    w.tick(4 * DAY + 300);
    const s = w.snapshot();
    expect(s.balanced).toBe(true);
    expect(s.settlements.map((r) => r.name)).toEqual(['Emerald Hollow', 'Redstone Gorge']);
    expect(s.caravans.length).toBe(w.state.caravans.length);
    expect(s.roads.length).toBe(1);
    expect(s.relations.length).toBe(1);
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });
});
