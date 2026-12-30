/**
 * WorldSim (Phase 2 Step 1, plan §6.1 - §6.7, §6.12): several settlements, one ledger.
 *
 * The realm is Emerald Hollow (farms, little ore) and Redstone Gorge (a mine, three terrace
 * plots) joined by the Trade Road. These suites prove that coin and goods are conserved across
 * towns, carts and the player; that no caravan phase can outlive its deadline; that the two
 * towns are stable together and collapse apart; and that nothing in the realm assumes there are
 * exactly two of them.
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
import type { Caravan, RoadSpec, SettlementSpec, TradeGood, WorldEvent, WorldSim, WorldSpec } from '../src/sim/world';

const SOAK_DAYS = 100;
const EMERALD = 0, REDSTONE = 1;
const TOOL_ROLES = ['farmer', 'woodcutter', 'miner', 'builder'];

// ------------------------------------------------------------------ the two world identities, recomputed here

function sumStock(into: Stock, from: Stock, sign = 1): void {
  for (const g of GOODS) into[g] += sign * from[g];
}

/** Every identity the realm promises, computed from raw state (not from `world.audit()`). */
function expectHonest(w: WorldSim, label = ''): void {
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
    stashCoin += camp.stash.coin;
    sumStock(held, camp.stash.goods);
  }
  sumStock(held, S.player.pack);
  expect(S.escrow, `escrow ${label}`).toBeGreaterThanOrEqual(0);
  // World coin: what left the towns is in a purse, in escrow or in a stash. Nowhere else.
  expect(net + purses + S.escrow + stashCoin, `world coin identity ${label}`).toBe(0);
  // World goods: what left the towns and has not arrived is on a cart, in a stash or in the pack.
  for (const g of GOODS) expect(out[g] - held[g], `world goods identity: ${g} ${label}`).toBe(0);
  // ... and the realm's own audit agrees.
  const a = w.audit();
  expect(a.balanced, `world.audit() ${label}`).toBe(true);
  expect(a.coinDrift).toBe(0);
  expect(a.negative).toBe(false);
}

function w0(w: WorldSim): number {
  return w.settlements.reduce((n, s) => n + s.sim.coinExpected, 0);
}

// ------------------------------------------------------------------ a third town, built for the tests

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
}
interface SoakHooks {
  /** Called at the start of each day (before it runs). */
  day?: (w: WorldSim, day: number) => void;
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
  const res: SoakResult = { w, half: [], toolless: [], minTreasury: [], maxTreasury: [], late: [], events: {}, ms: 0 };
  const meals: number[][] = [];
  const lateSum: Record<TradeGood, number>[] = [];
  const t0 = performance.now();
  for (let d = 1; d <= SOAK_DAYS; d++) {
    if (hooks.day) hooks.day(w, d);
    w.tick(DAY);
    for (const e of w.drainEvents()) {
      res.events[e.type] = (res.events[e.type] ?? 0) + 1;
      if (e.type === 'caravanDeparted') res.events[`departed:${e.kind}`] = (res.events[`departed:${e.kind}`] ?? 0) + 1;
    }
    for (const s of w.settlements) s.sim.drainEvents();

    const S = w.state;
    expectHonest(w, `day ${d}`);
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
        expect(v.mealsEaten, `${name}: ${v.name} ate on day ${d}`).toBeGreaterThan(meals[i][k]);
        expect(v.hunger, `${name}: ${v.name} is not starving on day ${d}`).toBeLessThan(cfg.hungerStarving);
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

/** Day-100 numbers of the untouched default realm (measured on seeds 1 - 10, asserted with margin). */
const MIN = {
  // Emerald Hollow -> Redstone Gorge. Measured: grain 1428 - 1512, bread 876 - 1008, wood 156 - 228.
  grain: 1100, bread: 650, wood: 100,
  // Redstone Gorge -> Emerald Hollow. Measured: iron 196 - 228, tools 26 - 38.
  iron: 150, tools: 18,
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
    // Commit 8's state already has its place: empty, neutral.
    expect(w.state.camps).toEqual([]);
    expect(w.state.macro).toEqual([]);
    expect(w.state.contracts).toEqual([]);
    expect(w.state.escrow).toBe(0);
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

describe('world sim: 100-day realm soak (untouched)', () => {
  for (const seed of [1, 2, 3]) {
    it(`seed ${seed}: both towns stable, books honest every day, each living off the other`, () => {
      const r = soak(createWorldSim({ seed }));
      soaked[seed] = r;
      const { w } = r;
      const E = w.state.settlements[EMERALD], R = w.state.settlements[REDSTONE];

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

      // Steady state: the second 50 days trade at least 80 % of what the first 50 did.
      const second = (a: number, b: number) => a - b;
      const value1 = r.half[EMERALD].earned + r.half[REDSTONE].earned;
      const value2 = second(E.total.earned + R.total.earned, value1);
      expect(value2, `trade value: second half ${value2} vs first ${value1}`).toBeGreaterThanOrEqual(0.8 * value1);
      const food1 = r.half[EMERALD].exports.grain + r.half[EMERALD].exports.bread;
      const food2 = second(E.total.exports.grain + E.total.exports.bread, food1);
      expect(food2, `food: second half ${food2} vs first ${food1}`).toBeGreaterThanOrEqual(0.8 * food1);
      const iron1 = r.half[REDSTONE].exports.iron;
      const iron2 = second(R.total.exports.iron, iron1);
      expect(iron2, `iron: second half ${iron2} vs first ${iron1}`).toBeGreaterThanOrEqual(0.8 * iron1);

      // Nobody went without. (Emerald's 154 tool-less worker-days are the pick-up lag the
      // standalone village has too; without the carts it is over 700.)
      expect(r.toolless[EMERALD]).toBeLessThanOrEqual(220);
      expect(r.toolless[REDSTONE]).toBeLessThanOrEqual(200);
      for (const s of w.settlements) {
        const st = s.sim.state.stats;
        expect(st.reliefMeals, `${s.spec.name} relief meals`).toBe(0);
        expect(st.starvingMinutes, `${s.spec.name} starving minutes`).toBe(0);
        expect(st.forcedArrivals).toBe(0);
        expect(s.sim.state.villagers.every((v) => v.owedWages === 0)).toBe(true);
        // Trade never took a treasury under its floor (1.75 wage bills); wages and tax move it a little either side.
        expect(r.minTreasury[s.id]).toBeGreaterThanOrEqual(w.treasuryFloor(s.id) - 6);
      }
      expect(Math.max(...r.maxTreasury)).toBeLessThanOrEqual(0.8 * w0(w));

      // The carts ran, nothing limped, nothing was forced.
      expect(w.state.stats.trips).toBeGreaterThanOrEqual(150);
      expect(w.state.stats.limps).toBe(0);
      expect(w.state.stats.forcedLegs).toBe(0);
      // Every cart that left came home (the peddler has no home to return to).
      expect(r.events['departed:cart']).toBe(r.events.caravanReturned + w.state.caravans.filter((c) => c.kind === 'cart' && c.phase !== 'idle').length);
      expect(r.events.caravanTraded).toBeGreaterThanOrEqual(120);
      const snap = w.snapshot();
      expect(snap.balanced).toBe(true);
      expect(snap.settlements.length).toBe(2);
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

describe('world sim: 100-day realm soak (stress)', () => {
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
  });

  it('(f) three towns: a third settlement and its road are founded on day 20', () => {
    const w = createWorldSim({ seed: 6 });
    let fordFounded = 0;
    const r = soak(w, {
      day(world, day) {
        if (day !== 20) return;
        const spec = willowFordSpec();
        world.foundSettlement(spec, fordRoadSpec(EMERALD, world.settlements.length, spec));
        fordFounded = w0(world);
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
