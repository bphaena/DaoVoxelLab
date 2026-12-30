/**
 * The headless realm — shared types (Phase 2 Step 1, plan §6).
 *
 * Plain JSON-serialisable data only. Nothing here may assume a number of settlements: towns are
 * an array indexed by `SettlementId`, roads are a graph, relations are keyed by unordered pair and
 * a caravan carries the ids of its home and its destination.
 */
import type { DeepPartial, Good, LedgerSnapshot, Purse, SettlementFeatures, SimConfig, Stock } from '../types';
import type { VillageLayout } from '../layoutTypes';
import type { CastSpec } from '../villagers';
import type { VillageSim } from '../index';

export type SettlementId = number;
export type RoadId = number;
export type CaravanId = number;
export type CampId = number;

// ---------------------------------------------------------------------------- specs

export interface SettlementSpec {
  /** Assigned in founding order: 0, 1, 2 ... (`foundSettlement` overwrites it). */
  id: SettlementId;
  name: string;
  /** Absolute world coordinates. */
  layout: VillageLayout;
  /** Any size. */
  cast: readonly CastSpec[];
  /** Overrides on `defaultConfig()`. */
  config: DeepPartial<SimConfig>;
  features: SettlementFeatures;
  /** Name of the town's chartered cart ("Green Banner"). Omit for a town that charters none. */
  cart?: string;
}

export interface Waypoint {
  x: number;
  z: number;
  name?: string;
}

export interface RoadSpec {
  name: string;
  a: SettlementId;
  b: SettlementId;
  /** From `a`'s gate to `b`'s gate. */
  polyline: Waypoint[];
  /** Index of the waypoint that marks the jurisdiction line (the Border Stone). Default: the road's midpoint. */
  border?: number;
}

export interface WorldSpec {
  size: { x: number; y: number; z: number };
  settlements: SettlementSpec[];
  roads: RoadSpec[];
  /** The independent traveller. Omit for a realm without one. */
  peddler?: { name: string; home: SettlementId };
  trade?: DeepPartial<TradeConfig>;
}

// ---------------------------------------------------------------------------- roads

export interface Road {
  id: RoadId;
  name: string;
  a: SettlementId;
  b: SettlementId;
  polyline: Waypoint[];
  /** Total length in voxels. Distance `s` along a road is always measured from end `a`. */
  length: number;
  /** `s` of the jurisdiction line: before it the road is `a`'s, after it `b`'s. */
  borderS: number;
}

// ---------------------------------------------------------------------------- trade

/** The goods that are priced and traded (everything but shards). */
export type TradeGood = 'grain' | 'bread' | 'wood' | 'ore' | 'iron' | 'tools';
export type Prices = Record<TradeGood, number>;

export type CaravanKind = 'cart' | 'peddler' | 'courier';

export interface CaravanClass {
  /** Cargo slots: one lot each. */
  slots: number;
  /** Voxels per sim-minute. */
  speed: number;
  /** Working coin drawn from the home treasury at charter. */
  float: number;
}

/** Realm-wide trade rules. Lives in `WorldState`, so a save replays with the numbers it was made with. */
export interface TradeConfig {
  /** Base price per unit. */
  base: Prices;
  /** Units in one lot (one cargo slot). */
  lot: Prices;
  /** Price floor and cap per unit. */
  floor: Prices;
  cap: Prices;
  classes: Record<CaravanKind, CaravanClass>;
  /** Minute of day the yards open: each idle caravan decides whether to load. */
  loadAt: number;
  loadMin: number;
  tradeMin: number;
  unloadMin: number;
  /** A cart sets out with at least this many lots... */
  minLots: number;
  /** ...or with fewer when a town is short: a traded good dearer there than `shortFactor` x its base price. */
  shortFactor: number;
  /** A lot is worth the road only if it sells for this much more (%) at the far end, and at least a coin a unit. */
  minMarginPct: number;
  /** Trade never takes a treasury below `floorMult` x its wage bill (villagers x wage). */
  floorMult: number;
  /** A stopped caravan is forced through after this long on one leg ("the crew lay planks"). */
  maxBlockedMin: number;
  /** Slack on top of the walking time before a leg is force-finished. */
  legSlackMin: number;
  /** A trip that is still not home after this long limps home through the ledger. */
  maxTripMin: number;
  /** Tariff (% of the sale value) for a pair with no decree. */
  tariffPct: number;
  /** The peddler rests this many days between hops. */
  peddlerRestDays: number;
  /** Sim-minutes a courier rests at the far end before riding back. */
  courierRestMin: number;
}

export type CaravanPhase = 'idle' | 'loading' | 'outbound' | 'trading' | 'inbound' | 'unloading';

export interface Caravan {
  id: CaravanId;
  kind: CaravanKind;
  name: string;
  /** Town that chartered it (a peddler: the town it is based in right now). */
  home: SettlementId;
  /** Town it is trading with on this trip (idle: the last one, or `home`). */
  dest: SettlementId;
  /** Road of this trip, or -1. */
  road: RoadId;
  phase: CaravanPhase;
  phaseSince: number;
  /** Absolute minute by which this phase must be over (it is force-finished then). */
  phaseDeadline: number;
  /** Minute the trip left the yard (-1 while idle); with `maxTripMin`, the limp-home backstop. */
  tripStart: number;
  /** Distance along `road` from its end `a`. */
  s: number;
  /** World position (kept in step with `s`; a caravan in a yard sits at its town's gate road). */
  x: number;
  z: number;
  cargo: Stock;
  /** The part of `cargo` that is the home town's own goods (loaded there, not yet sold). */
  own: Stock;
  purse: number;
  /** The road ahead is impassable (set by the embodiment through `caravanBlocked`). */
  blocked: boolean;
  /** Minutes spent blocked on this leg. */
  blockedMin: number;
  /** News ids riding along. */
  news: number[];
  /** Guards riding with it (set by contracts / diplomacy; 0 = the driver alone). */
  escort: number;
  /** Coin drawn from the home treasury for this trip (the float). */
  floatOut: number;
  /** First day it may set out again. */
  restUntilDay: number;
  trips: number;
  limps: number;
  /** Lifetime figures for the Ledger. */
  sold: number;
  bought: number;
  tariffPaid: number;
  dividends: number;
}

// ---------------------------------------------------------------------------- diplomacy, threats, macro, contracts, news

export type Stance = 'allied' | 'cordial' | 'tense' | 'feud';

export interface Relation {
  /** Unordered pair, stored with `a < b`. */
  a: SettlementId;
  b: SettlementId;
  /** -100 .. 100. */
  regard: number;
  stance: Stance;
  /** % of the sale value the destination treasury takes. */
  tariff: number;
  /** Caravans between the two are turned back at the gate before this minute (0 = no embargo). */
  embargoUntil: number;
  incidents: { day: number; text: string; delta: number }[];
}

export type CampKind = 'bandits' | 'cultists' | 'wolves' | 'boar';

export interface Stash {
  coin: number;
  goods: Stock;
  /** Who the loot was taken from, so a cleared camp can give it back. */
  owners: { settlement: SettlementId; coin: number; goods: Stock }[];
}

export interface Camp {
  id: CampId;
  kind: CampKind;
  name: string;
  site: { x: number; z: number };
  road: RoadId;
  /** Where on the road its ambushes happen. */
  roadS: number;
  strength: number;
  cap: number;
  stash: Stash;
  regrowDay: number;
}

export type MacroKind = 'famine' | 'feast';

export interface MacroEvent {
  id: number;
  kind: MacroKind;
  settlement: SettlementId;
  startDay: number;
  endDay: number;
  active: boolean;
}

export type ContractKind = 'escort' | 'clear' | 'hunt' | 'deliver';

export interface Contract {
  id: number;
  kind: ContractKind;
  poster: SettlementId;
  title: string;
  /** Coin held in escrow for it. */
  reward: number;
  standing: number;
  postedDay: number;
  /** Absolute minute it lapses. */
  deadline: number;
  state: 'open' | 'accepted' | 'done' | 'failed';
  caravan?: CaravanId;
  camp?: CampId;
  to?: SettlementId;
  good?: Good;
  qty?: number;
}

export interface NewsItem {
  id: number;
  /** 'famine' | 'feast' | 'ambush' | 'tariff' | 'embargo' | 'deed' | ... (free vocabulary; the bridge maps it to a fact). */
  kind: string;
  /** Who or what it is about (a name, 'player', a settlement name). */
  about: string;
  origin: SettlementId;
  day: number;
  /** 1 mild .. 5 the talk of the town. */
  weight: number;
  detail: string;
  /** Settlements where it has been heard (the origin first). */
  known: SettlementId[];
}

// ---------------------------------------------------------------------------- per-settlement record

export interface TradeTally {
  imports: Stock;
  exports: Stock;
  /** Coin the treasury earned from sales / spent on purchases / took in tariffs. */
  earned: number;
  spent: number;
  tariffs: number;
}

/** What the realm keeps about a settlement (the settlement's own state lives in its `VillageSim`). */
export interface SettlementRecord {
  id: SettlementId;
  name: string;
  cart: string | null;
  foundedDay: number;
  /** True while the 3D layer has bodies there. */
  embodied: boolean;
  /** Posted prices, refreshed at each stock-take. */
  prices: Prices;
  pricedDay: number;
  /** Sum of the prices posted at every stock-take so far, and how many (for long-run averages). */
  priceSum: Prices;
  priceDays: number;
  today: TradeTally;
  todayDay: number;
  total: TradeTally;
  /** Settlement facts the realm has already reacted to (it polls; it never drains the sim's events). */
  seen: { bankedDay: number; raidId: number; chief: number };
}

// ---------------------------------------------------------------------------- whole state

export interface WorldStats {
  trips: number;
  limps: number;
  forcedLegs: number;
  lotsMoved: number;
  coinMoved: number;
  newsDelivered: number;
  playerCrossings: number;
}

export interface WorldState {
  version: 1;
  seed: number;
  rng: number;
  /** Absolute sim minutes; equal to every settlement's own clock. */
  minute: number;
  size: { x: number; y: number; z: number };
  trade: TradeConfig;
  settlements: SettlementRecord[];
  roads: Road[];
  caravans: Caravan[];
  nextCaravanId: number;
  relations: Relation[];
  camps: Camp[];
  macro: MacroEvent[];
  nextMacroId: number;
  contracts: Contract[];
  nextContractId: number;
  /** Contract rewards held between posting and payment. */
  escrow: number;
  news: NewsItem[];
  nextNewsId: number;
  player: {
    settlement: SettlementId;
    x: number;
    z: number;
    /** Goods the player is carrying between towns (taken from a cart, not yet sold). */
    pack: Stock;
  };
  stats: WorldStats;
}

// ---------------------------------------------------------------------------- ledger buckets

/** A place coin can be, outside any town's wallets. */
export type CoinBucket =
  | { k: 'treasury'; s: SettlementId }
  | { k: 'purse'; c: CaravanId }
  | { k: 'escrow' }
  | { k: 'stash'; camp: CampId };

/** A place traded goods can be. */
export type GoodsBucket =
  | { k: 'town'; s: SettlementId }
  | { k: 'cargo'; c: CaravanId }
  | { k: 'stash'; camp: CampId }
  | { k: 'pack' };

export interface WorldAudit {
  /** Founding coin of the whole realm: sum of every town's `coinExpected`. Constant between foundings. */
  w0: number;
  /** Every coin there is: towns + purses + escrow + stashes. */
  coinTotal: number;
  coin: { towns: number; net: number; purses: number; escrow: number; stashes: number };
  /** `net + purses + escrow + stashes`: 0 when the realm is honest. */
  coinDrift: number;
  /** Per good: `sum(tradeOut - tradeIn) - (cargo + stashes + pack)`: 0 when honest. */
  goodsDrift: Stock;
  goods: { out: Stock; cargo: Stock; stashes: Stock; pack: Stock };
  /** Per settlement: its two local identities. */
  local: { id: SettlementId; coinOk: boolean; goodsOk: boolean }[];
  negative: boolean;
  balanced: boolean;
}

// ---------------------------------------------------------------------------- events out / reports in

export type WorldEvent =
  | { type: 'caravanDeparted'; id: CaravanId; kind: CaravanKind; name: string; from: SettlementId; to: SettlementId; road: RoadId; cargo: Stock; lots: number; eta: number; deadline: number }
  | { type: 'caravanArrived'; id: CaravanId; at: SettlementId; forced: boolean; turnedBack: boolean }
  | { type: 'caravanTraded'; id: CaravanId; at: SettlementId; sold: Stock; bought: Stock; saleValue: number; buyValue: number; tariff: number; net: number }
  /** `returned`: coin handed back to the treasury (float included); `dividend`: `returned` minus the float drawn. */
  | { type: 'caravanReturned'; id: CaravanId; home: SettlementId; imports: Stock; returned: number; dividend: number; limped: boolean; reason: string }
  | { type: 'ambushStarted'; id: number; camp: CampId; caravan: CaravanId; x: number; z: number; foes: number; live: boolean }
  | { type: 'ambushEnded'; id: number; camp: CampId; caravan: CaravanId; robbed: boolean; coin: number; goods: Stock; live: boolean }
  | { type: 'campCleared'; camp: CampId; by: 'player' | 'wardens'; returnedCoin: number; returnedGoods: Stock }
  | { type: 'macroStarted'; id: number; kind: MacroKind; settlement: SettlementId; endDay: number }
  | { type: 'macroEnded'; id: number; kind: MacroKind; settlement: SettlementId }
  | { type: 'relationChanged'; a: SettlementId; b: SettlementId; regard: number; stance: Stance; tariff: number; embargoUntil: number; reason: string }
  | { type: 'contractPosted'; contract: Contract }
  | { type: 'contractDone'; id: number; paid: number; standing: number }
  | { type: 'contractFailed'; id: number; reason: string; refunded: number }
  | { type: 'newsArrived'; item: NewsItem; at: SettlementId; carrier: CaravanId; carrierKind: CaravanKind }
  | { type: 'playerJurisdiction'; from: SettlementId; to: SettlementId; purse: Purse }
  | { type: 'settlementFounded'; id: SettlementId; name: string };

export type WorldReport =
  /** Where the player is (same as `setPlayerPos`). */
  | { type: 'playerAt'; x: number; z: number }
  /** The 3D cart found the road ahead cratered or walled (`blocked: false` = it is clear again). */
  | { type: 'caravanBlocked'; id: CaravanId; blocked: boolean }
  /** The 3D layer has put real foes on the road for this ambush: no dice roll, only the backstop. */
  | { type: 'ambushLive'; id: number }
  | { type: 'ambushOver'; id: number; repelled: boolean }
  /** A live foe (or the outlaw player, `by: 'player'`) took lots off a cart. */
  | { type: 'cargoGrabbed'; caravan: CaravanId; good: Good; qty: number; by: 'foe' | 'player'; camp?: CampId }
  /** Grabbed lots were won back before they reached the camp. */
  | { type: 'cargoRecovered'; caravan: CaravanId; good: Good; qty: number; camp?: CampId }
  | { type: 'foeSlain'; camp: CampId; byPlayer: boolean; ambush?: number }
  /** The player is fighting at the camp itself. */
  | { type: 'campAssaulted'; camp: CampId }
  /** The player attacked a cart or its crew. */
  | { type: 'caravanStruck'; id: CaravanId; by: 'player' | 'foe' };

// ---------------------------------------------------------------------------- snapshot

export interface RealmSettlementRow {
  id: SettlementId;
  name: string;
  embodied: boolean;
  /** The town's own Ledger. */
  ledger: LedgerSnapshot;
  /** `coinTotal === coinExpected + coinNet` and the goods audit at zero. */
  balanced: boolean;
  wageReserve: number;
  trade: {
    prices: Prices;
    pricedDay: number;
    importsToday: Stock;
    exportsToday: Stock;
    importsTotal: Stock;
    exportsTotal: Stock;
    earned: number;
    spent: number;
    /** Tariff % charged at this town's gate, per trading partner. */
    tariffs: { with: SettlementId; name: string; pct: number; embargo: boolean }[];
    tariffIncome: number;
  };
}

export interface RealmCaravanRow {
  id: CaravanId;
  kind: CaravanKind;
  name: string;
  home: SettlementId;
  homeName: string;
  dest: SettlementId;
  destName: string;
  phase: CaravanPhase;
  cargo: Stock;
  cargoText: string;
  lots: number;
  slots: number;
  purse: number;
  /** Distance along its road from end `a`, the road's length, and the world position. */
  s: number;
  roadLength: number;
  x: number;
  z: number;
  blocked: boolean;
  /** Minutes until it reaches the end of this leg (0 when not on the road). */
  etaMin: number;
  trips: number;
}

export interface RealmRelationRow {
  a: SettlementId;
  b: SettlementId;
  names: [string, string];
  regard: number;
  stance: Stance;
  tariff: number;
  embargo: boolean;
  incidents: { day: number; text: string; delta: number }[];
}

export interface RealmSnapshot {
  day: number;
  minuteOfDay: number;
  clock: string;
  settlements: RealmSettlementRow[];
  caravans: RealmCaravanRow[];
  relations: RealmRelationRow[];
  roads: { id: RoadId; name: string; a: SettlementId; b: SettlementId; length: number; borderS: number }[];
  camps: { id: CampId; kind: CampKind; name: string; strength: number; cap: number; stashCoin: number }[];
  macro: { kind: MacroKind; settlement: SettlementId; name: string; endDay: number }[];
  contracts: Contract[];
  player: { settlement: SettlementId; name: string; pack: Stock };
  /** The realm's books, as the Ledger prints them. */
  audit: {
    w0: number;
    coinTotal: number;
    coinLine: string;
    coinOk: boolean;
    goodsLines: { good: Good; out: number; held: number; ok: boolean }[];
    goodsOk: boolean;
  };
  balanced: boolean;
}

/** A settlement in the realm: its founding spec, its sim, and whether it has bodies. */
export interface Settlement {
  readonly id: SettlementId;
  readonly spec: SettlementSpec;
  readonly sim: VillageSim;
  readonly embodied: boolean;
}
