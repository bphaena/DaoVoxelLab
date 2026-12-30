/**
 * WorldSim: the headless realm (plan §6).
 *
 * N settlements (each a full `VillageSim`), the roads between them, the caravans on those
 * roads, and the realm's ledger. Pure and deterministic like the village sim: 1 tick = 1
 * sim-minute, RNG in state, plain JSON state, same seed -> same bytes.
 *
 * Tick order, once per sim-minute (plan §6.12):
 *   1. macro events            (commit 8: famine / feast modifiers)
 *   2. every settlement ticks  (id order)
 *   3. reactions               (a town took stock -> its prices are re-posted)
 *   4. caravans
 *   5. threats                 (commit 8)
 *   6. contracts               (commit 8)
 *   7. diplomacy, daily        (commit 8)
 *   8. events are queued for `drainEvents()`
 *
 * The realm never drains a settlement's own events (the 3D layer needs them): it polls state.
 */
import { createVillageSim, restoreVillageSimFromSave } from '../index';
import type { VillageSim } from '../index';
import { dayOf } from '../clock';
import { defaultConfig } from '../config';
import { emptyStock } from '../goods';
import { rngFork } from '../rng';
import type { Good, Purse } from '../types';
import { createCaravan, dispatchCourier, ensureRelation, limpHome, relationOf, reportBlocked, tickCaravans } from './caravan';
import type { WorldCore } from './core';
import { treasuryFloor, wageReserve } from './core';
import { moveGoods, movePlayer, worldAudit, worldTransfer } from './ledger';
import { newsKnownAt, postNews } from './news';
import type { NewsSpec } from './news';
import { computePrices, defaultTradeConfig, refreshPrices, zeroPrices } from './prices';
import { jurisdictionAt, makeRoad } from './road';
import { hashWorld, parseWorldSave } from './serialize';
import type { SavedSpec, WorldSave } from './serialize';
import { realmSnapshot } from './snapshot';
import { defaultWorldSpec } from './spec';
import type {
  Caravan, CaravanKind, CoinBucket, GoodsBucket, NewsItem, RealmSnapshot, Relation, Road, RoadSpec, Settlement, SettlementId,
  SettlementRecord, SettlementSpec, TradeConfig, TradeTally, WorldAudit, WorldEvent, WorldReport, WorldSpec, WorldState,
} from './types';

export * from './types';
export { WORLD_SIZE, EMERALD_DEPLETED_VEINS, defaultWorldSpec, emeraldHollowSpec, redstoneGorgeSpec, tradeRoadSpec } from './spec';
export {
  BORDER_HYSTERESIS, TRADE_ROAD_BORDER, TRADE_ROAD_WAYPOINTS, endS, jurisdictionAt, makeRoad, otherEnd, pointAt, polylineLength,
  projectOnto, roadBetween, roadsOf, travelMinutesOn, waypointS,
} from './road';
export type { RoadPoint } from './road';
export { TRADE_GOODS, defaultTradeConfig, isTradeGood, lotValue, priceFor, storeReserve, storeStock } from './prices';
export { NEVER, inTransitTo, lotsOf, pickLotList, pickLots, worthCarrying } from './caravan';
export type { LotPick } from './caravan';
export { NEWS_CAP, NEWS_PER_CARRIER } from './news';
export type { NewsSpec } from './news';
export type { SavedSpec, WorldSave } from './serialize';
export type { WorldCore } from './core';
export { REDSTONE_GORGE_CAST } from '../casts/redstoneGorge';
export * from '../layouts/redstoneGorge';

export interface WorldSimOptions {
  seed?: number;
  /** Default: `defaultWorldSpec()` (Emerald Hollow, Redstone Gorge, the Trade Road). */
  spec?: WorldSpec;
}

export interface WorldSim {
  readonly state: WorldState;
  /** Every settlement, indexed by `SettlementId`. Grows when one is founded. */
  readonly settlements: readonly Settlement[];
  settlement(id: SettlementId): Settlement;
  /** Advance the whole realm. */
  tick(minutes?: number): void;
  /** Bodies report what happened to them. */
  report(r: WorldReport): void;
  drainEvents(): WorldEvent[];
  snapshot(): RealmSnapshot;
  serialize(): string;
  hash(): string;
  /** Both world identities and every town's own. */
  audit(): WorldAudit;
  /** Hydrate / dehydrate a whole settlement. */
  setEmbodied(id: SettlementId, on: boolean): void;
  /**
   * Tell the realm where the player stands. Crossing a border moves their purse from one town's
   * books to the other's and emits `playerJurisdiction`. Returns the settlement they are in.
   */
  setPlayerPos(x: number, z: number): SettlementId;
  /** Whose law applies at a point (without moving anyone). */
  jurisdictionAt(x: number, z: number): SettlementId;
  /** Found a settlement at runtime, optionally with a road to an existing one. Its id is the next free one. */
  foundSettlement(spec: SettlementSpec, road?: RoadSpec): Settlement;
  /** Add a road between two existing settlements. */
  addRoad(spec: RoadSpec): Road;
  /** The world ledger's coin primitive (see `ledger.ts`). */
  transfer(from: CoinBucket, to: CoinBucket, amount: number, reason: string): number;
  /** The world ledger's goods primitive. */
  moveGoods(from: GoodsBucket, to: GoodsBucket, good: Good, qty: number, reason: string): number;
  relation(a: SettlementId, b: SettlementId): Relation | null;
  caravan(id: number): Caravan | null;
  /** A town's daily wage bill, and the level trade never takes its treasury below. */
  wageReserve(id: SettlementId): number;
  treasuryFloor(id: SettlementId): number;
  /** Something happened in `origin`; it is known elsewhere once someone carries it there. */
  postNews(origin: SettlementId, spec: NewsSpec): NewsItem;
  newsKnownAt(id: SettlementId): NewsItem[];
  /** Send a rider with the news. Returns the courier's caravan id, or -1 when no road joins the two. */
  dispatchCourier(from: SettlementId, to: SettlementId): number;
  /** Put another caravan on the roads (a town's second cart, a second peddler). Returns its id. */
  addCaravan(kind: CaravanKind, name: string, home: SettlementId): number;
  /** Bring a caravan home through the ledger right now (debug / backstop). */
  recallCaravan(id: number, reason?: string): void;
}

function emptyTally(): TradeTally {
  return { imports: emptyStock(), exports: emptyStock(), earned: 0, spent: 0, tariffs: 0 };
}

function mergeTrade(base: TradeConfig, over: WorldSpec['trade']): TradeConfig {
  if (!over) return base;
  const out = base as unknown as Record<string, unknown>;
  const src = over as unknown as Record<string, unknown>;
  const merge = (into: Record<string, unknown>, from: Record<string, unknown>): void => {
    const keys = Object.keys(from);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i], v = from[k];
      if (v === undefined || !(k in into)) continue;
      if (v !== null && typeof v === 'object' && typeof into[k] === 'object') merge(into[k] as Record<string, unknown>, v as Record<string, unknown>);
      else into[k] = v;
    }
  };
  merge(out, src);
  return base;
}

function savedSpec(spec: SettlementSpec): SavedSpec {
  const { layout: _layout, ...rest } = spec;
  return JSON.parse(JSON.stringify(rest)) as SavedSpec;
}

function build(state: WorldState, sims: VillageSim[], specs: SettlementSpec[]): WorldSim {
  let events: WorldEvent[] = [];
  const core: WorldCore = { state, sims, specs, emit: (e) => { events.push(e); } };
  const handles: Settlement[] = [];

  const handle = (id: SettlementId): Settlement => ({
    id,
    get spec() { return specs[id]; },
    get sim() { return sims[id]; },
    get embodied() { return state.settlements[id].embodied; },
  });
  for (let i = 0; i < sims.length; i++) handles.push(handle(i));

  const addSettlement = (specIn: SettlementSpec): Settlement => {
    const id = sims.length;
    const spec: SettlementSpec = { ...specIn, id };
    const sim = createVillageSim({
      seed: rngFork(state.seed, 'settlement:' + id).rng >>> 0,
      layout: spec.layout,
      cast: spec.cast,
      // Every town runs on the realm's clock.
      config: { ...spec.config, startMinute: state.minute },
      id,
      name: spec.name,
      features: spec.features,
    });
    sims.push(sim);
    specs.push(spec);
    const rec: SettlementRecord = {
      id, name: spec.name, cart: spec.cart ?? null, foundedDay: dayOf(state.minute), embodied: false,
      prices: zeroPrices(), pricedDay: 0, priceSum: zeroPrices(), priceDays: 0,
      today: emptyTally(), todayDay: dayOf(state.minute), total: emptyTally(),
      seen: { bankedDay: sim.state.bankedDay, raidId: 0, chief: sim.state.office.holder },
    };
    state.settlements.push(rec);
    rec.prices = computePrices(core, id);
    rec.pricedDay = dayOf(state.minute);
    if (spec.cart) createCaravan(core, 'cart', spec.cart, id);
    handles.push(handle(id));
    return handles[id];
  };

  const addRoad = (spec: RoadSpec): Road => {
    if (!sims[spec.a] || !sims[spec.b]) throw new Error(`road ${spec.name}: unknown settlement`);
    const road = makeRoad(state.roads.length, spec);
    state.roads.push(road);
    ensureRelation(core, road.a, road.b);
    return road;
  };

  const layouts = () => sims.map((s) => s.layout);

  const setPlayerPos = (x: number, z: number): SettlementId => {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return state.player.settlement;
    state.player.x = x;
    state.player.z = z;
    const from = state.player.settlement;
    const to = jurisdictionAt(layouts(), state.roads, x, z, from);
    if (to !== from && sims[to]) {
      const purse: Purse = movePlayer(core, from, to);
      core.emit({ type: 'playerJurisdiction', from, to, purse });
    }
    return state.player.settlement;
  };

  const react = (): void => {
    const day = dayOf(state.minute);
    for (let i = 0; i < sims.length; i++) {
      const rec = state.settlements[i];
      if (rec.todayDay !== day) {
        rec.today = emptyTally();
        rec.todayDay = day;
      }
      // The evening stock-take: stores are counted, so prices are re-posted.
      if (sims[i].state.bankedDay !== rec.seen.bankedDay) {
        rec.seen.bankedDay = sims[i].state.bankedDay;
        // A town in a realm lives off what it banked before it buys from a neighbour.
        sims[i].releaseSurplus();
        refreshPrices(core, i, day);
      }
    }
  };

  return {
    state,
    settlements: handles,
    settlement: (id) => {
      if (!handles[id]) throw new Error(`no settlement ${id}`);
      return handles[id];
    },
    tick(minutes = 1) {
      for (let n = 0; n < minutes; n++) {
        // 1. macro events (commit 8)
        // 2. every settlement, in id order
        for (let i = 0; i < sims.length; i++) sims[i].tick(1);
        state.minute++;
        // 3. reactions to what the settlements did
        react();
        // 4. caravans
        tickCaravans(core);
        // 5. threats, 6. contracts, 7. diplomacy (commit 8)
      }
    },
    report(r) {
      switch (r.type) {
        case 'playerAt':
          setPlayerPos(r.x, r.z);
          break;
        case 'caravanBlocked':
          reportBlocked(core, r.id, r.blocked);
          break;
        default:
          // ambushLive, ambushOver, cargoGrabbed, cargoRecovered, foeSlain, campAssaulted,
          // caravanStruck: handled by threats / contracts (commit 8).
          break;
      }
    },
    drainEvents() {
      const out = events;
      events = [];
      return out;
    },
    snapshot: () => realmSnapshot(core),
    serialize() {
      const save: WorldSave = {
        format: 'dao-world-sim', version: 1, state, specs: specs.map(savedSpec), sims: sims.map((s) => s.toSave()),
      };
      return JSON.stringify(save);
    },
    hash: () => hashWorld(state, sims.map((s) => s.hash())),
    audit: () => worldAudit(core),
    setEmbodied(id, on) {
      if (!sims[id]) return;
      sims[id].setEmbodied(on);
      state.settlements[id].embodied = on;
    },
    setPlayerPos,
    jurisdictionAt: (x, z) => jurisdictionAt(layouts(), state.roads, x, z, state.player.settlement),
    foundSettlement(spec, road) {
      const s = addSettlement(spec);
      if (road) addRoad(road);
      core.emit({ type: 'settlementFounded', id: s.id, name: s.spec.name });
      return s;
    },
    addRoad,
    transfer: (from, to, amount, reason) => worldTransfer(core, from, to, amount, reason),
    moveGoods: (from, to, good, qty, reason) => moveGoods(core, from, to, good, qty, reason),
    relation: (a, b) => relationOf(state, a, b),
    caravan: (id) => state.caravans.find((c) => c.id === id) ?? null,
    wageReserve: (id) => wageReserve(sims[id]),
    treasuryFloor: (id) => treasuryFloor(core, id),
    postNews: (origin, spec) => postNews(core, origin, spec),
    newsKnownAt: (id) => newsKnownAt(core, id),
    dispatchCourier(from, to) {
      const c = dispatchCourier(core, from, to);
      return c ? c.id : -1;
    },
    addCaravan(kind, name, home) {
      if (!sims[home]) throw new Error(`no settlement ${home}`);
      return createCaravan(core, kind, name, home).id;
    },
    recallCaravan(id, reason = 'recalled') {
      const c = state.caravans.find((k) => k.id === id);
      if (c) limpHome(core, c, reason);
    },
  };
}

export function createWorldSim(opts: WorldSimOptions = {}): WorldSim {
  const seed = (opts.seed ?? 1) >>> 0;
  const spec = opts.spec ?? defaultWorldSpec();
  if (spec.settlements.length === 0) throw new Error('a realm needs at least one settlement');
  const state: WorldState = {
    version: 1,
    seed,
    rng: rngFork(seed, 'world').rng,
    minute: defaultConfig().startMinute,
    size: { ...spec.size },
    trade: mergeTrade(defaultTradeConfig(), spec.trade),
    settlements: [],
    roads: [],
    caravans: [],
    nextCaravanId: 0,
    relations: [],
    camps: [],
    macro: [],
    nextMacroId: 1,
    contracts: [],
    nextContractId: 1,
    escrow: 0,
    news: [],
    nextNewsId: 1,
    player: { settlement: 0, x: 0, z: 0, pack: emptyStock() },
    stats: { trips: 0, limps: 0, forcedLegs: 0, lotsMoved: 0, coinMoved: 0, newsDelivered: 0, playerCrossings: 0 },
  };
  const world = build(state, [], []);
  for (let i = 0; i < spec.settlements.length; i++) world.foundSettlement(spec.settlements[i]);
  for (let i = 0; i < spec.roads.length; i++) world.addRoad(spec.roads[i]);
  const plaza = world.settlements[0].sim.layout.gateRoad;
  state.player.x = plaza.x;
  state.player.z = plaza.z;
  if (spec.peddler && world.settlements[spec.peddler.home]) world.addCaravan('peddler', spec.peddler.name, spec.peddler.home);
  world.drainEvents(); // founding is not news
  return world;
}

export function restoreWorldSim(json: string): WorldSim {
  const save = parseWorldSave(json);
  const sims = save.sims.map((f) => restoreVillageSimFromSave(f));
  const specs: SettlementSpec[] = save.specs.map((s, i) => ({ ...s, layout: sims[i].layout }));
  return build(save.state, sims, specs);
}
