/**
 * WorldSim: the headless realm (plan §6).
 *
 * N settlements (each a full `VillageSim`), the roads between them, the caravans on those
 * roads, and the realm's ledger. Pure and deterministic like the village sim: 1 tick = 1
 * sim-minute, RNG in state, plain JSON state, same seed -> same bytes.
 *
 * Tick order, once per sim-minute (plan §6.12):
 *   1. macro events            (Famine / Feast begin and end at midnight: `setModifiers`)
 *   2. every settlement ticks  (id order)
 *   3. reactions               (a town took stock -> its prices are re-posted)
 *   4. caravans
 *   5. threats                 (ambushes resolve, carts pass camps, camps regroup, wardens ride)
 *   6. contracts               (deadlines; the boards at dawn)
 *   7. diplomacy               (embargoes run out; the Chiefs' daily round)
 *   8. events are queued for `drainEvents()`
 *
 * The realm never drains a settlement's own events (the 3D layer needs them): it polls state.
 * Its own events are also read, as they are emitted, by diplomacy and the contract board
 * (`core.emit`), so a robbery sours a relation and fails an escort in the same minute.
 */
import { createVillageSim, restoreVillageSimFromSave } from '../index';
import type { VillageSim } from '../index';
import { dayOf } from '../clock';
import { defaultConfig } from '../config';
import { emptyStock } from '../goods';
import { rngFork } from '../rng';
import type { Good, Purse } from '../types';
import { createCaravan, dispatchCourier, ensureRelation, limpHome, relationOf, reportBlocked, tickCaravans } from './caravan';
import { abandonContract, acceptContract, contractById, contractsOnEvent, deliverContract, tickContracts } from './contracts';
import type { WorldCore } from './core';
import { playerIsChief, treasuryFloor, wageReserve } from './core';
import { adjustRegard, declareEmbargo, diplomacyOnEvent, liftEmbargo, sendGift, setTariff, tickDiplomacy } from './diplomacy';
import { planFirstMacros, planMacroFor, tickMacro, triggerMacro } from './macro';
import { defaultRealmRules } from './rules';
import { addCamp, relinkCamps, sellPack, threatsOnReport, tickThreats } from './threats';
import { buyShelf, forgeItem, quoteForge, quoteReforge, quoteSellItem, quoteShelf, reforgeItem, sellItem } from './forge';
import type { ForgeQuote, ItemQuote, ItemResult, ReforgeQuote } from './forge';
import { buyGoods, quoteBuy, quoteLook, quoteSell, quoteSpoils, sellGoods, sellSpoils, unlockLook, vendors } from './market';
import type { CounterKind, GoodsQuote, LookQuote, TradeResult, Vendor } from './market';
import { moveGoods, movePlayer, worldAudit, worldTransfer } from './ledger';
import { cycleHand, emptyItems, mintStarter, moveItem, setLook } from './loadout';
import type { ItemKey } from '../items';
import type { Hand, LookSlot, SlotRef } from './loadout';
import { newsKnownAt, postNews } from './news';
import type { NewsSpec } from './news';
import { computePrices, defaultTradeConfig, refreshPrices, zeroPrices } from './prices';
import { jurisdictionAt, makeRoad } from './road';
import { hashWorld, migrateWorldState, parseWorldSave } from './serialize';
import { joinSchool, readManual, runeCapacity, schoolSpar } from './schools';
import type { ManualResult, SparOpponent, SparResult } from './schools';
import { emptyTechniques, grantSkillForms, setSlot } from './techniques';
import type { TechniqueSlot } from './techniques';
import { freshPacks, packCleared } from './trailPacks';
import type { PackClear } from './trailPacks';
import type { SavedSpec, WorldSave } from './serialize';
import { realmSnapshot } from './snapshot';
import { defaultWorldSpec } from './spec';
import type {
  ActionResult, Camp, CampSpec, Caravan, CaravanKind, CoinBucket, Contract, GoodsBucket, MacroKind, NewsItem, RealmRules, RealmSnapshot,
  Relation, Road, RoadSpec, Settlement, SettlementId, SettlementRecord, SettlementSpec, TradeConfig, TradeTally, WorldAudit, WorldEvent,
  WorldReport, WorldSpec, WorldState,
} from './types';

export * from './types';
export { WORLD_SIZE, EMERALD_DEPLETED_VEINS, defaultCamps, defaultWorldSpec, emeraldHollowSpec, redstoneGorgeSpec, tradeRoadSpec } from './spec';
export { defaultRealmRules } from './rules';
export { activeMacro, famineAt, foodReserve, foodStock, hungry, playerIsChief } from './core';
export { DIPLOMACY_AT, neighboursOf, settleRegard, temperOf } from './diplomacy';
export { campJurisdiction, freePack, harasses, knownRobber } from './threats';
export * from './market';
export * from './forge';
export { liveOnBoard } from './contracts';
export {
  BORDER_HYSTERESIS, TRADE_ROAD_BORDER, TRADE_ROAD_WAYPOINTS, endS, jurisdictionAt, makeRoad, otherEnd, pointAt, polylineLength,
  projectOnto, roadBetween, roadsOf, travelMinutesOn, waypointS,
} from './road';
export type { RoadPoint } from './road';
export { TRADE_GOODS, defaultTradeConfig, isTradeGood, lotValue, priceFor, storeReserve, storeStock } from './prices';
export { NEVER, debtOf, gateTariff, inTransitTo, lotsOf, pickLotList, pickLots, salePrice, stanceOf, worthCarrying } from './caravan';
export type { LotPick } from './caravan';
export { NEWS_CAP, NEWS_PER_CARRIER, asWord } from './news';
export type { NewsSpec } from './news';
export type { SavedSpec, WorldSave } from './serialize';
export type { WorldCore } from './core';
export * from '../items';
export {
  BAG_SLOTS, LAUNCHER, LOOKS, LOOK_IDS, PRIMARY, SECONDARY, STARTER_KIT, bagSlot, cloneLoadout, freeBagSlot, heldItems, inHand,
  slotItem, slotRefusal, starterLoadout,
} from './loadout';
export type { Hand, LoadoutState, LookSlot, SlotRef } from './loadout';
export { SCHOOLS, addStanding, isSchoolId, manualsOffered, rankFor } from './schools';
export type { ManualOffer, ManualResult, Membership, SchoolDef, SchoolRank, SchoolsState, SparKind, SparOpponent, SparResult } from './schools';
export { TECHNIQUE_SLOTS, checkSlot, emptyTechniques, learnForm, learnRune, slotSpec, slotsKey } from './techniques';
export type { LearnSource, TechniqueSlot, TechniquesState } from './techniques';
export { TRAIL_PACKS, TRAIL_RULES, freshPacks, packDue, packStep } from './trailPacks';
export type { PackClear, PackFoe, PackState, TrailPackDef } from './trailPacks';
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

  /**
   * Move the regard between two towns by `delta` for a reason the Ledger will remember (word of a
   * Chief's deeds, a slight, a kindness). Clamped to -100 .. 100; the stance and customary tariff
   * follow, and `relationChanged` is emitted as for every other incident. Returns the new regard,
   * or null when no road joins the two (or `delta` rounds to nothing).
   */
  adjustRegard(a: SettlementId, b: SettlementId, delta: number, reason: string, blame?: SettlementId): number | null;

  // ---- the Chief Desk: legal only while the player holds the Chief's seat of `s` ----
  /** True while the player is Chief of `s`. */
  playerIsChief(s: SettlementId): boolean;
  /** What `s`'s gate takes from `other`'s carts: 0 .. `rules.diplomacy.tariffMax` % of their sales; -1 = back to custom. */
  setTariff(s: SettlementId, other: SettlementId, pct: number): ActionResult;
  /** Real treasury coin to `other` by courier; regard rises when it arrives. */
  sendGift(s: SettlementId, other: SettlementId, amount: number): ActionResult & { courier: number };
  declareEmbargo(s: SettlementId, other: SettlementId): ActionResult;
  liftEmbargo(s: SettlementId, other: SettlementId): ActionResult;

  // ---- the Notice Board ----
  contract(id: number): Contract | null;
  /** Take a notice (the player must stand in the posting town). A delivery's lots go into the pack. */
  acceptContract(id: number): ActionResult;
  /** Walk away from accepted work: costs Standing; the notice goes back up. */
  abandonContract(id: number): ActionResult;
  /** Hand a delivery to the receiving town's steward (the player must stand in that town). */
  deliverContract(id: number): ActionResult & { delivered: number };

  // ---- the roads ----
  camp(id: number): Camp | null;
  /** Put another camp beside a road. */
  addCamp(spec: CampSpec): Camp;
  /** Sell goods from the player's pack to the town they stand in (refused where word of a robbery has arrived). */
  sellPack(good: Good, qty: number): ActionResult & { sold: number; paid: number };
  /** Start a Famine or Feast by hand (tests, the playtest console). */
  triggerMacro(kind: MacroKind, s: SettlementId, days?: number): ActionResult & { id: number };

  // ---- techniques and schools (`state.player.techniques`, `state.player.schools`) ----
  /**
   * The dojo skills the player's town has taught become forms, each in its own slot if that slot
   * is empty. Every tick does this; call it to have them the moment they are taught. Returns the new forms.
   */
  learnSkillForms(): string[];
  /** The heaviest recipe the player may set in a slot (their school rank's, or the base). */
  runeCapacity(): number;
  /** Put a known form or a recipe of known runes in slot 0..2 (C, V, Q). */
  setTechniqueSlot(i: number, slot: TechniqueSlot): ActionResult;
  joinSchool(id: string): ActionResult;
  /** A spar at a school ended: standing for a win and for counters, once a day per opponent, members only. */
  schoolSpar(id: string, opponent: SparOpponent, won: boolean, counters: number): SparResult;
  /** Read one of the manuals the player's rank has opened: it teaches exactly its runes. */
  readManual(id: string, manual: string): ManualResult;
  /** The last beast of trail pack `i` fell: it is gone for `TRAIL_RULES.respawnDays`, and a disciple gains standing. */
  packCleared(i: number): PackClear;

  // ---- the loadout (`state.player.loadout`) ----
  /** Move an item between the bag and the equipment slots, or swap two. Each must suit where it lands. */
  moveItem(from: SlotRef, to: SlotRef): ActionResult;
  /** Wear an unlocked look in its slot; `id` null takes it off. */
  setLook(slot: LookSlot, id: string | null): ActionResult;
  /** Primary -> Secondary -> Fists, passing over an empty slot. Returns what is now in hand. */
  cycleHand(): Hand;

  // ---- the counters of the town the player stands in (`world/market.ts`): quote, then act on the quote ----
  /** Every Inn, Forge and Market counter in the realm, with where it stands and what it trades. */
  vendors(): Vendor[];
  /** Goods for coin at the town's ask; only what it holds above its reserve, up to the pack's cap. */
  quoteBuy(counter: CounterKind, good: Good, qty: number): GoodsQuote;
  buyGoods(quote: GoodsQuote): TradeResult;
  /** Goods out of the pack at the town's posted price, out of its coin above the treasury floor. */
  quoteSell(counter: CounterKind, good: Good, qty: number): GoodsQuote;
  sellGoods(quote: GoodsQuote): TradeResult;
  /** Cave ore out of the loot pouch, to the Forge, at the posted price for ore. */
  quoteSpoils(qty: number): GoodsQuote;
  sellSpoils(quote: GoodsQuote): TradeResult;
  /** A look, unlocked once at the Market for its fee. */
  quoteLook(id: string): LookQuote;
  unlockLook(quote: LookQuote): ActionResult & { coin: number };

  // ---- the forge's own work (`world/forge.ts`): the smith must be at his anvil ----
  /** What having an item made would take: each input from the player as far as it goes, the rest from the town at its ask. */
  quoteForge(key: ItemKey): ForgeQuote;
  forgeItem(quote: ForgeQuote): ItemResult;
  /** What reforging the item in a loadout slot one material step would take (the temper table, plus labour). */
  quoteReforge(slot: SlotRef): ReforgeQuote;
  reforgeItem(quote: ReforgeQuote): ItemResult;
  /** What the forge would pay for the item in a loadout slot: half its reference value; it goes onto the shelf. */
  quoteSellItem(slot: SlotRef): ItemQuote;
  sellItem(quote: ItemQuote): ItemResult;
  /** What piece `index` on the forge's shelf costs: its reference value. */
  quoteShelf(index: number): ItemQuote;
  buyShelf(quote: ItemQuote): ItemResult;
}

function emptyTally(): TradeTally {
  return { imports: emptyStock(), exports: emptyStock(), earned: 0, spent: 0, tariffs: 0 };
}

/** Overrides onto defaults: known keys only, objects and tuples merged key by key. */
function mergeOver<T>(base: T, over: unknown): T {
  if (!over) return base;
  const merge = (into: Record<string, unknown>, from: Record<string, unknown>): void => {
    const keys = Object.keys(from);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i], v = from[k];
      if (v === undefined || !(k in into)) continue;
      if (v !== null && typeof v === 'object' && typeof into[k] === 'object') merge(into[k] as Record<string, unknown>, v as Record<string, unknown>);
      else into[k] = v;
    }
  };
  merge(base as unknown as Record<string, unknown>, over as Record<string, unknown>);
  return base;
}

function mergeTrade(base: TradeConfig, over: WorldSpec['trade']): TradeConfig {
  return mergeOver(base, over);
}

function mergeRules(base: RealmRules, over: WorldSpec['rules']): RealmRules {
  return mergeOver(base, over);
}

function savedSpec(spec: SettlementSpec): SavedSpec {
  const { layout: _layout, ...rest } = spec;
  return JSON.parse(JSON.stringify(rest)) as SavedSpec;
}

interface Built {
  world: WorldSim;
  core: WorldCore;
  addSettlement(spec: SettlementSpec): Settlement;
}

function build(state: WorldState, sims: VillageSim[], specs: SettlementSpec[]): Built {
  let events: WorldEvent[] = [];
  const core: WorldCore = {
    state, sims, specs,
    emit: (e) => {
      events.push(e);
      // The Chiefs and the Notice Boards hear of it in the same minute.
      diplomacyOnEvent(core, e);
      contractsOnEvent(core, e);
    },
  };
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
      nextMacro: null, sweepDay: 0, giftDay: 0, raidLossDay: 0,
      shelf: [],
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
    relinkCamps(core);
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

  const learnSkillForms = (): string[] => {
    const home = sims[state.player.settlement];
    return home ? grantSkillForms(state.player.techniques, home.state.player.skills) : [];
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

  const world: WorldSim = {
    state,
    settlements: handles,
    settlement: (id) => {
      if (!handles[id]) throw new Error(`no settlement ${id}`);
      return handles[id];
    },
    tick(minutes = 1) {
      for (let n = 0; n < minutes; n++) {
        // 1. macro events
        tickMacro(core);
        // 2. every settlement, in id order
        for (let i = 0; i < sims.length; i++) sims[i].tick(1);
        state.minute++;
        // 3. reactions to what the settlements did
        react();
        // 4. caravans
        tickCaravans(core);
        // 5. threats
        tickThreats(core);
        // 6. contracts
        tickContracts(core);
        // 7. diplomacy
        tickDiplomacy(core);
        // 8. a dojo skill taught this minute is a form the player keeps
        learnSkillForms();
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
          // ambushLive, ambushOver, ambushAbandon, cargoGrabbed, cargoRecovered, foeSlain,
          // campAssaulted, caravanStruck, purseGrabbed
          threatsOnReport(core, r);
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
      planMacroFor(core, s.id);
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
    playerIsChief: (s) => playerIsChief(core, s),
    adjustRegard: (a, b, delta, reason, blame) => adjustRegard(core, a, b, delta, reason, blame),
    setTariff: (s, other, pct) => setTariff(core, s, other, pct),
    sendGift: (s, other, amount) => sendGift(core, s, other, amount),
    declareEmbargo: (s, other) => declareEmbargo(core, s, other),
    liftEmbargo: (s, other) => liftEmbargo(core, s, other),
    contract: (id) => contractById(core, id),
    acceptContract: (id) => acceptContract(core, id),
    abandonContract: (id) => abandonContract(core, id),
    deliverContract: (id) => deliverContract(core, id),
    camp: (id) => state.camps.find((c) => c.id === id) ?? null,
    addCamp: (spec) => addCamp(core, spec),
    sellPack: (good, qty) => sellPack(core, good, qty),
    triggerMacro: (kind, s, days) => triggerMacro(core, kind, s, days),
    learnSkillForms,
    runeCapacity: () => runeCapacity(state.player.schools),
    setTechniqueSlot: (i, slot) => setSlot(state.player.techniques, i, slot, runeCapacity(state.player.schools)),
    joinSchool: (id) => joinSchool(state.player.schools, id, dayOf(state.minute)),
    schoolSpar: (id, opponent, won, counters) => schoolSpar(state.player.schools, id, opponent, won, counters, dayOf(state.minute)),
    readManual: (id, manual) => readManual(state.player.schools, state.player.techniques, id, manual),
    packCleared: (i) => packCleared(state.wilds.packs, state.player.schools, i, dayOf(state.minute)),
    moveItem: (from, to) => moveItem(core, from, to),
    setLook: (slot, id) => setLook(core, slot, id),
    cycleHand: () => cycleHand(core),
    vendors: () => vendors(core),
    quoteBuy: (counter, good, qty) => quoteBuy(core, counter, good, qty),
    buyGoods: (q) => buyGoods(core, q),
    quoteSell: (counter, good, qty) => quoteSell(core, counter, good, qty),
    sellGoods: (q) => sellGoods(core, q),
    quoteSpoils: (qty) => quoteSpoils(core, qty),
    sellSpoils: (q) => sellSpoils(core, q),
    quoteLook: (id) => quoteLook(core, id),
    unlockLook: (q) => unlockLook(core, q),
    quoteForge: (key) => quoteForge(core, key),
    forgeItem: (q) => forgeItem(core, q),
    quoteReforge: (slot) => quoteReforge(core, slot),
    reforgeItem: (q) => reforgeItem(core, q),
    quoteSellItem: (slot) => quoteSellItem(core, slot),
    sellItem: (q) => sellItem(core, q),
    quoteShelf: (index) => quoteShelf(core, index),
    buyShelf: (q) => buyShelf(core, q),
  };
  return { world, core, addSettlement };
}

export function createWorldSim(opts: WorldSimOptions = {}): WorldSim {
  const seed = (opts.seed ?? 1) >>> 0;
  const spec = opts.spec ?? defaultWorldSpec();
  if (spec.settlements.length === 0) throw new Error('a realm needs at least one settlement');
  const items = emptyItems();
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
    ambushes: [],
    nextAmbushId: 1,
    nextCampId: 0,
    rules: mergeRules(defaultRealmRules(), spec.rules),
    news: [],
    nextNewsId: 1,
    // The starter kit: the one time items come from nothing.
    player: { settlement: 0, x: 0, z: 0, pack: emptyStock(), loadout: mintStarter(items), techniques: emptyTechniques(), schools: {} },
    items,
    wilds: { packs: freshPacks() },
    stats: {
      trips: 0, limps: 0, forcedLegs: 0, lotsMoved: 0, coinMoved: 0, newsDelivered: 0, playerCrossings: 0,
      famines: 0, feasts: 0, ambushes: 0, ambushesLive: 0, robberies: 0, repelled: 0, harried: 0, sweeps: 0, campsCleared: 0,
      stashedCoin: 0, stashedGoods: 0, returnedCoin: 0, returnedGoods: 0, playerRobberies: 0,
      contractsPosted: 0, contractsDone: 0, contractsFailed: 0, contractsExpired: 0, escrowed: 0, escrowPaid: 0, escrowRefunded: 0,
      embargoes: 0, gifts: 0, giftCoin: 0, creditGiven: 0, creditRepaid: 0, creditForgiven: 0, couriers: 0,
    },
  };
  const { world, core, addSettlement } = build(state, [], []);
  for (let i = 0; i < spec.settlements.length; i++) addSettlement(spec.settlements[i]);
  for (let i = 0; i < spec.roads.length; i++) world.addRoad(spec.roads[i]);
  const camps = spec.camps ?? [];
  for (let i = 0; i < camps.length; i++) addCamp(core, camps[i]);
  planFirstMacros(core);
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
  // A save from before loadouts: the sword it had tempered becomes the starter jian's material.
  let swordTier = 0;
  for (let i = 0; i < sims.length; i++) swordTier = Math.max(swordTier, sims[i].state.player.swordTier | 0);
  migrateWorldState(save.state, swordTier);
  return build(save.state, sims, specs).world;
}
