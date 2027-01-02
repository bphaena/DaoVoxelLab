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
import type { ItemKey } from '../items';
import type { LoadoutState } from './loadout';
import type { SchoolsState } from './schools';
import type { TechniquesState } from './techniques';
import type { PackState } from './trailPacks';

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
  /** Outlaw camps and beasts' lairs beside the roads. Omit for quiet roads. */
  camps?: CampSpec[];
  /** Overrides on `defaultRealmRules()` (Famine, diplomacy, threats, contracts). */
  rules?: DeepPartial<RealmRules>;
}

/** A camp as authored data. */
export interface CampSpec {
  kind: CampKind;
  name: string;
  site: { x: number; z: number };
  /** Fighters it starts with, and the most it regroups to. */
  strength: number;
  cap: number;
  /** One of the fighters is an Elder (cultists): a live ambush brings one, and dusk is theirs. */
  elder?: boolean;
  /** The road it preys on. Default: the nearest one. */
  road?: RoadId;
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
  /** The hired road guard stays on until this day (a town hires one after its cart is robbed). */
  escortUntilDay: number;
  /** Id of the ambush holding it on the road (0 = none). */
  ambush: number;
  /** A beast's harrying holds it until this minute (0 = free). */
  heldUntil: number;
  /** Minutes of ambush and harrying already granted on this leg (the leg deadline grew by as much). */
  delayMin: number;
  /** Where the road watch last saw it, and on which leg (`phaseSince`): finds the camps it passes. */
  watchS: number;
  watchLeg: number;
  /** Turned back at an embargoed gate on this trip. */
  turned: boolean;
  /** Coin aboard that is a Chief's gift for `dest` (a courier), not a float. */
  gift: number;
  /** Lifetime: times robbed, and what it lost. */
  robbed: number;
  lostCoin: number;
  /** Day the outlaw player last set on it (one hue and cry a day), and the trip whose strongbox they broke. */
  outlawDay: number;
  boxTrip: number;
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
  /** Who declared the running embargo (-1 = none). */
  embargoBy: SettlementId;
  /** No Chief declares another embargo on this pair before this day. */
  embargoRestDay: number;
  /** A Chief's own tariff at `a`'s gate / `b`'s gate (% of the sale); -1 = the stance's customary rate. */
  decreeA: number;
  decreeB: number;
  /** Coin `a` owes `b` for food sent on credit (negative: `b` owes `a`). A promise, not coin: no ledger bucket. */
  debt: number;
  /** Day the oldest part of `debt` was run up (0 = none). */
  debtDay: number;
  /** Days on which a cart traded between the two (the last one), for the daily drift. */
  tradedDay: number;
  /** Day the pair last quarrelled over prices at the cap during a Famine / last sent relief (once a day each). */
  gougedDay: number;
  reliefDay: number;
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
  /** One of its fighters is an Elder. */
  elder: boolean;
  /** Voxels from its site to its stretch of road. */
  reach: number;
  /** The towns know where it is (it has shown itself on the road, or been assaulted). */
  known: boolean;
  /** Day it last robbed a cart (0 = never), last harried one, and was last cleared. */
  robbedDay: number;
  sightedDay: number;
  clearedDay: number;
  /** The player is fighting at the camp until this minute (0 = no). */
  assaultUntil: number;
  /** What the last clearing gave back, for the Ledger. */
  recovered: { day: number; by: 'player' | 'wardens'; coin: number; goods: Stock } | null;
  ambushes: number;
  robberies: number;
}

/** A cart stopped on the road by a camp. Mirrors the cave raid: live with bodies, or dice. */
export interface Ambush {
  id: number;
  camp: CampId;
  caravan: CaravanId;
  x: number;
  z: number;
  startedAt: number;
  /** The 3D layer has put real foes on the road: no dice, only the backstop. */
  live: boolean;
  /** Minute the dice fall (headless) or the backstop ends it (live). */
  resolveAt: number;
  foes: number;
  slain: number;
  /** Lots a live foe has carried off and nobody has won back (already in the camp's stash). */
  grabbed: Stock;
  /** Wolves and the boar harry; they do not rob. */
  harass: boolean;
  /** The player stood by the cart when it began (escort contracts). */
  playerNear: boolean;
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
export type ContractState = 'open' | 'accepted' | 'done' | 'failed';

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
  state: ContractState;
  caravan?: CaravanId;
  camp?: CampId;
  to?: SettlementId;
  good?: Good;
  qty?: number;
  /** Whose treasury escrowed the reward (the receiving town for a delivery; else the poster). */
  payer: SettlementId;
  /** One line for the Notice Board. */
  detail: string;
  /** Standing earned in a second town as well (escort: the destination; delivery: the receiver); 0 = none. */
  standingOther: number;
  /** 'cave' for a Cave Threat hunt, 'boar' for the Spirit Boar. */
  target?: 'cave' | 'boar';
  /** Hunt (cave): the player's kills when it was accepted, and how many more it asks for. */
  baseline?: number;
  need?: number;
  /** Delivery: units handed to the player at acceptance. */
  carried?: number;
  /** Escort: the player missed an ambush on the way. */
  missed?: boolean;
  acceptedAt: number;
  /** Day it was settled (0 = still running); settled contracts leave the board at the next dawn. */
  closedDay: number;
  /** Why it failed ('' otherwise). */
  reason: string;
}

/** What a player-facing action answers. */
export interface ActionResult {
  ok: boolean;
  /** '' when ok; else a short reason fit for a toast. */
  reason: string;
}

/**
 * A piece of news, as the realm carries it. The vocabulary is free, but the realm's own producers
 * keep to this contract, which the bridge relies on when it re-tells an item in another town:
 *
 * - `famine`, `feast`, `tariff`, `embargo`: `about` is a settlement NAME (the town struck, the town
 *   feasting, the town whose carts the tariff or the closed gate is aimed at). The end of each is a
 *   kind of its own (`famine_over`, `feast_over`, `embargo_lifted`), so "has struck" is never said
 *   of something that is over.
 * - `ambush`: `about` is the NAME of the caravan that was robbed, harried or fought its way clear.
 * - `sweep`, `gift`, `contract`: `about` is a settlement name (whose wardens, who gave, whose notice).
 * - Player deeds: `about` is `'player'` and `kind` is one of `slew`, `robbery`, `robbed`, `theft`,
 *   `stole_from`, `exposed`, `rose_to_chief`. The realm itself mints `slew` (a camp cleared by the
 *   player) and `stole_from` (a cart robbed; a delivery kept).
 * - `detail` is spoken verbatim. For a player deed it is the object of the verb: it must read
 *   after "You robbed ..." / "You slew ..." ("the Green Banner caravan of Emerald Hollow, on the
 *   Trade Road"). For everything else it is a clause that must read after "The road brought word
 *   that ..." ("famine has struck Redstone Gorge"): no capital unless it opens with a name, no
 *   full stop.
 * - A kind the listener does not know is plain tidings.
 * - `cause`, when the realm knows one, is the incident, decree or standing condition that brought
 *   the item about, as a clause that reads after "because" ("the Green Banner was robbed on
 *   Emerald Hollow's stretch of road"). It is carried with the item and answers "Why?".
 */
export interface NewsItem {
  id: number;
  /** See the contract above. */
  kind: string;
  /** A settlement name, a caravan name, or 'player'. */
  about: string;
  origin: SettlementId;
  day: number;
  /** 1 mild .. 5 the talk of the town. */
  weight: number;
  detail: string;
  /** Why it happened, where the realm knows (see the contract above). Absent otherwise. */
  cause?: string;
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
  /** The next Famine or Feast the seasons hold for it (null = none planned). */
  nextMacro: { kind: MacroKind; startDay: number; days: number } | null;
  /** Day the Guard Captain last sent the wardens out. */
  sweepDay: number;
  /** Day its Chief last hired a road guard / sent a peace gift. */
  giftDay: number;
  /** Day a raid from its cave last got away with food (0 = never). */
  raidLossDay: number;
  /** Weapons the town's forge has bought from the player and offers for sale, oldest first. */
  shelf: ItemKey[];
}

/** The realm's count of every weapon and launcher that exists (the third identity, `worldAudit`). */
export interface ItemsState {
  /** Per key, dense in `ITEM_KEYS` order: how many have been made and not unmade. */
  minted: Record<ItemKey, number>;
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
  famines: number;
  feasts: number;
  ambushes: number;
  ambushesLive: number;
  robberies: number;
  repelled: number;
  harried: number;
  sweeps: number;
  campsCleared: number;
  /** Coin and goods (units) that went into stashes, and came back out of them. */
  stashedCoin: number;
  stashedGoods: number;
  returnedCoin: number;
  returnedGoods: number;
  playerRobberies: number;
  contractsPosted: number;
  contractsDone: number;
  contractsFailed: number;
  contractsExpired: number;
  /** Coin escrowed at posting, paid out to the player, and refunded to the posters. */
  escrowed: number;
  escrowPaid: number;
  escrowRefunded: number;
  embargoes: number;
  gifts: number;
  giftCoin: number;
  /** Food sent on credit to a town that could not pay (coin value), repaid, and written off. */
  creditGiven: number;
  creditRepaid: number;
  creditForgiven: number;
  couriers: number;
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
  /** Carts stopped on the road right now. */
  ambushes: Ambush[];
  nextAmbushId: number;
  nextCampId: number;
  /** Famine, diplomacy, threat and contract rules: in the save, so it replays with the numbers it was made with. */
  rules: RealmRules;
  news: NewsItem[];
  nextNewsId: number;
  player: {
    settlement: SettlementId;
    x: number;
    z: number;
    /** Goods the player is carrying between towns (taken from a cart, not yet sold). */
    pack: Stock;
    /** Weapons, launcher and looks: they travel with the player. */
    loadout: LoadoutState;
    /** Runes and forms known, and what is set in the C / V / Q slots. */
    techniques: TechniquesState;
    /** The schools the player has joined, by school id. */
    schools: SchoolsState;
  };
  /** How many of each weapon and launcher exist. */
  items: ItemsState;
  /** The wilds between the towns: when each beast pack on the dojo trail was last cleared. */
  wilds: { packs: PackState[] };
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
  /**
   * Per item key that exists anywhere: `minted === held + shelved` when honest (`held` = the
   * player's bag and equipment slots, `shelved` = every forge shelf).
   */
  items: { key: ItemKey; minted: number; held: number; shelved: number; ok: boolean }[];
  itemsOk: boolean;
  negative: boolean;
  balanced: boolean;
}

// ---------------------------------------------------------------------------- events out / reports in

export type WorldEvent =
  /**
   * A carrier (cart, peddler or courier) has begun its stop in `at` and will leave for `to` at
   * `leavesAt`: it takes on `at`'s news as it goes, so anything posted before then rides with it.
   * A courier sent at once has `leavesAt === minute` (its saddlebag is already packed).
   */
  | { type: 'caravanLoading'; id: CaravanId; kind: CaravanKind; name: string; at: SettlementId; to: SettlementId; leavesAt: number }
  | { type: 'caravanDeparted'; id: CaravanId; kind: CaravanKind; name: string; from: SettlementId; to: SettlementId; road: RoadId; cargo: Stock; lots: number; eta: number; deadline: number }
  | { type: 'caravanArrived'; id: CaravanId; at: SettlementId; forced: boolean; turnedBack: boolean }
  /** `relief`: the food in this sale went to a hungry town at the seller's home price, not the posted one. */
  | { type: 'caravanTraded'; id: CaravanId; at: SettlementId; sold: Stock; bought: Stock; saleValue: number; buyValue: number; tariff: number; net: number; relief?: boolean }
  /** `returned`: coin handed back to the treasury (float included); `dividend`: `returned` minus the float drawn. */
  | { type: 'caravanReturned'; id: CaravanId; home: SettlementId; imports: Stock; returned: number; dividend: number; limped: boolean; reason: string }
  /** `harass`: wolves or the boar (they delay and strike, they do not rob). `resolveAt`: when the dice fall if nobody claims it. */
  | { type: 'ambushStarted'; id: number; camp: CampId; caravan: CaravanId; x: number; z: number; foes: number; live: boolean; kind?: CampKind; harass?: boolean; elder?: boolean; resolveAt?: number }
  /** `repelled`: the foes were driven off; `delayed`: minutes a harried cart loses on top. */
  | { type: 'ambushEnded'; id: number; camp: CampId; caravan: CaravanId; robbed: boolean; coin: number; goods: Stock; live: boolean; repelled?: boolean; slain?: number; delayed?: number }
  | { type: 'campCleared'; camp: CampId; by: 'player' | 'wardens'; returnedCoin: number; returnedGoods: Stock; town?: SettlementId }
  /** The wardens rode out (headless dice): `won` cost the camp `slain` fighters. */
  | { type: 'wardenSweep'; camp: CampId; town: SettlementId; won: boolean; slain: number; strength: number }
  /** The outlaw player took lots or the strongbox off a cart. */
  | { type: 'caravanRobbed'; id: CaravanId; by: 'player'; coin: number; goods: Stock; at: SettlementId }
  /** A Chief's gift reached the other town's treasury. */
  | { type: 'giftDelivered'; from: SettlementId; to: SettlementId; amount: number; regard: number }
  /** Food went over on credit (`credit` > 0), an old debt was paid (`repaid`) or written off (`forgiven`). */
  | { type: 'reliefCredit'; debtor: SettlementId; creditor: SettlementId; credit: number; repaid: number; forgiven: number; owed: number }
  | { type: 'contractAccepted'; id: number }
  | { type: 'contractAbandoned'; id: number }
  /** `was` / `now`: the town's posted prices just before and just after (a Famine re-posts them at once). */
  | { type: 'macroStarted'; id: number; kind: MacroKind; settlement: SettlementId; endDay: number; was?: Prices; now?: Prices }
  | { type: 'macroEnded'; id: number; kind: MacroKind; settlement: SettlementId }
  /** `blame`: the town whose doing cost the two regard (absent when nobody is at fault, or regard rose). */
  | { type: 'relationChanged'; a: SettlementId; b: SettlementId; regard: number; stance: Stance; tariff: number; embargoUntil: number; reason: string; blame?: SettlementId }
  | { type: 'contractPosted'; contract: Contract }
  | { type: 'contractDone'; id: number; paid: number; standing: number }
  | { type: 'contractFailed'; id: number; reason: string; refunded: number }
  /** `heat`: crime heat the realm has ALREADY added in `at` for this item (a `stole_from` about the player); do not add it again. */
  | { type: 'newsArrived'; item: NewsItem; at: SettlementId; carrier: CaravanId; carrierKind: CaravanKind; heat?: number }
  /** A later carrier brought `at` something it had already heard: the story is confirmed, not new. */
  | { type: 'newsRepeated'; item: NewsItem; at: SettlementId; carrier: CaravanId; carrierKind: CaravanKind }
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
  /** Grabbed lots were won back before they reached the camp. (When every foe of the party is reported slain, whatever is still grabbed goes back onto the cart by itself.) */
  | { type: 'cargoRecovered'; caravan: CaravanId; good: Good; qty: number; camp?: CampId }
  | { type: 'foeSlain'; camp: CampId; byPlayer: boolean; ambush?: number }
  /** The player is fighting at the camp itself. */
  | { type: 'campAssaulted'; camp: CampId }
  /** The player attacked a cart or its crew. */
  | { type: 'caravanStruck'; id: CaravanId; by: 'player' | 'foe' }
  /** The outlaw player broke open a cart's strongbox. */
  | { type: 'purseGrabbed'; caravan: CaravanId; by: 'player' }
  /** The bodies are gone (time skip, the player left): hand a live ambush back to the dice. */
  | { type: 'ambushAbandon'; id: number };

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
  /** What its forge has on the shelf, oldest first. */
  shelf: ItemKey[];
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
  escort: number;
  /** Id of the ambush holding it (0 = none). */
  ambush: number;
  robbed: number;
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
  /** Minutes of embargo left (0 = none) and who declared it (-1 = nobody). */
  embargoMin: number;
  embargoBy: SettlementId;
  /** What each gate actually charges the other town's carts (%), decrees included. */
  tariffAtA: number;
  tariffAtB: number;
  /** Coin `a` owes `b` for food on credit (negative: `b` owes `a`). */
  debt: number;
}

export interface RealmCampRow {
  id: CampId;
  kind: CampKind;
  name: string;
  x: number;
  z: number;
  /** Whose roads it troubles. */
  road: RoadId;
  jurisdiction: SettlementId;
  strength: number;
  cap: number;
  cleared: boolean;
  /** Days until it regroups (cleared camps). */
  regroupInDays: number;
  robbedDay: number;
  /** Known only once the camp has been cleared: what was found there, and when. */
  stashCoin: number;
  stashGoods: Stock;
  recovered: { day: number; by: 'player' | 'wardens'; coin: number; goods: Stock } | null;
}

export interface RealmContractRow extends Contract {
  posterName: string;
  payerName: string;
  /** 'Escort Caravan' | 'Clear Roadside Bandits' | ... */
  kindLabel: string;
  /** Minutes left before it lapses (0 once settled). */
  minutesLeft: number;
  deadlineDay: number;
  /** Voxels from the player to where the work is (the cart, the camp, the other town's gate). */
  distance: number;
  /** Where the work is. */
  x: number;
  z: number;
}

export interface RealmBoard {
  settlement: SettlementId;
  name: string;
  /** Open and accepted contracts first, then the ones settled today. At most four are live. */
  contracts: RealmContractRow[];
}

export interface RealmSnapshot {
  day: number;
  minuteOfDay: number;
  clock: string;
  settlements: RealmSettlementRow[];
  caravans: RealmCaravanRow[];
  relations: RealmRelationRow[];
  roads: { id: RoadId; name: string; a: SettlementId; b: SettlementId; length: number; borderS: number }[];
  /** Camps the towns know of. */
  camps: RealmCampRow[];
  /** Famines and Feasts running now. */
  macro: { kind: MacroKind; settlement: SettlementId; name: string; endDay: number; startDay?: number; daysLeft?: number }[];
  contracts: Contract[];
  /** The same contracts, per Notice Board. */
  boards: RealmBoard[];
  /** Carts stopped on the road right now. */
  ambushes: { id: number; camp: CampId; campName: string; caravan: CaravanId; caravanName: string; x: number; z: number; live: boolean; harass: boolean; minutesLeft: number }[];
  player: { settlement: SettlementId; name: string; pack: Stock; chiefOf?: SettlementId[]; accepted?: number[] };
  /** A copy of the player's loadout: bag, equipment slots, the hand and the looks. */
  loadout: LoadoutState;
  /** The realm's books, as the Ledger prints them. */
  audit: {
    w0: number;
    coinTotal: number;
    coinLine: string;
    coinOk: boolean;
    goodsLines: { good: Good; out: number; held: number; ok: boolean }[];
    goodsOk: boolean;
    /** Weapons and launchers: made, in the player's hands, on forge shelves. */
    itemLines: { key: ItemKey; name: string; minted: number; held: number; shelved: number; ok: boolean }[];
    itemsOk: boolean;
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

// ---------------------------------------------------------------------------- rules

/** Everything commit 8 tunes. Lives in `WorldState.rules`. */
export interface RealmRules {
  macro: {
    /** Seasons turn on their own (off: only `triggerMacro`). */
    auto: boolean;
    /** The first Famine falls on a day in [first, first + span). */
    firstFamineDay: number;
    firstFamineSpan: number;
    /** The first Feast (another town when there is one) falls in [first, first + span). */
    firstFeastDay: number;
    firstFeastSpan: number;
    famineDays: [number, number];
    feastDays: [number, number];
    /** Quiet days between one event's end and the next one's start, per town. */
    gapDays: [number, number];
    /** Chance (%) that a town's next event is a Famine rather than a Feast. */
    faminePct: number;
    famineHarvest: number;
    famineReserve: number;
    feastHarvest: number;
  };
  diplomacy: {
    startRegard: number;
    /** Regard at or above which a pair is allied / cordial; below `feud` it is a feud. */
    allied: number;
    cordial: number;
    feud: number;
    tariff: Record<Stance, number>;
    tariffMax: number;
    /** A Chief's own temperament shifts the regard a pair settles at by up to this much either way. */
    temperSpan: number;
    /** Regard a day of trade adds to where a pair settles. */
    tradeBonus: number;
    /** Points a day regard drifts toward where it settles (twice that when more than 20 away). */
    drift: number;
    /** Regard at which an unprovoked Chief declares an embargo, its length, and the rest before the next. */
    embargoAt: number;
    embargoDays: number;
    embargoRestDays: number;
    /** A Chief lifts their embargo early once regard has climbed back to this. */
    embargoLiftAt: number;
    embargoRegard: number;
    /** Regard lost when a cart is robbed on the other town's side of the border. */
    robBlame: number;
    sweepRegard: number;
    reliefRegard: number;
    gougeRegard: number;
    feastRegard: number;
    /** A gift buys one point of regard per this many coin, up to `giftMaxRegard`; it must be at least `giftMin`. */
    giftCoinPerRegard: number;
    giftMaxRegard: number;
    giftMin: number;
    /** A feuding Chief sends a peace gift of this much, at most once in `peaceGiftEveryDays`. */
    peaceGift: number;
    peaceGiftEveryDays: number;
    incidentsKept: number;
    /** Regard must pass a stance's threshold by this much before the stance changes (no flapping at the line). */
    stanceSlack: number;
    couriersPerTown: number;
  };
  threats: {
    /** The roads are quiet until this day. */
    quietDays: number;
    /** A camp further than this from every road troubles nobody. */
    reachMax: number;
    /** Chance (%) per pass, per fighter in the camp, that it comes down to the road. */
    ambushPct: Record<CampKind, number>;
    /** Cultists come down at dusk: the chance is scaled by these (%) by day and from `duskFrom` on. */
    duskFrom: number;
    cultDayPct: number;
    cultDuskPct: number;
    /** Each guard riding along scales the chance by this (%). */
    escortPct: number;
    /** The most fighters a camp sends to the road. */
    partyMax: number;
    ambushHeadlessMin: number;
    ambushLiveMaxMin: number;
    /** Extra minutes a cart loses when beasts get the better of it. */
    harassDelayMin: number;
    strikeDelayMin: number;
    /** The most minutes ambushes and beasts may hold a cart on one leg. */
    maxDelayMin: number;
    /** Share (%) of the lots and of the purse a robbery takes; the purse share is capped. */
    robLotsPct: number;
    robCoinPct: number;
    robCoinMax: number;
    /** A camp holding this much coin takes no more. */
    stashCoinMax: number;
    /** A camp grows one fighter every `regrowDays`; a cleared one is back after `respawnDays`, `respawnStrength` strong, and unknown again. */
    regrowDays: number;
    respawnDays: number;
    respawnStrength: number;
    /** Each town's wardens ride every `sweepEveryDays` at `sweepAt`; dice: guards + bonus + d6 vs strength + d6. */
    sweepEveryDays: number;
    sweepAt: number;
    sweepBonus: number;
    alliedSweepBonus: number;
    /** A town hires a road guard for this many days after its cart is robbed. */
    escortDays: number;
    /** The player counts as fighting at a camp for this long after `campAssaulted`. */
    assaultMin: number;
    /** Heat for robbing a cart, in the town whose law saw it and in the cart's home town when it hears. */
    robHeat: number;
    /** A town that has heard of the robbery buys nothing from the player's pack for this many days. */
    fenceDays: number;
    /** The player is "beside" a cart within this many voxels. */
    nearDist: number;
  };
  contracts: {
    perBoard: number;
    /** Minute of day the boards are refreshed. */
    postAt: number;
    /** A town posts only while its spare coin (above the treasury floor) is this many times the reward. */
    spareMult: number;
    maxAccepted: number;
    /** A treasury never has more than this much coin out in escrow at once. */
    escrowMax: number;
    reward: Record<ContractKind, number>;
    standing: Record<ContractKind, number>;
    /** Standing for work done for a town on tense or feuding terms is cut to this (%). */
    tenseStandingPct: number;
    /** Lifetime of a posted contract (escort: the trip). */
    deadlineMin: { clear: number; hunt: number; deliver: number };
    /** Posting thresholds. */
    escortMinStrength: number;
    clearMinStrength: number;
    clearRobbedDays: number;
    /** A delivery is posted when the other town holds less than this % of its reserve (or is in a Famine). */
    deliverShortPct: number;
    deliverLots: number;
    /** Cave Threat: posted when this % of the cave is alive, or a raid stole food within `caveRaidDays`. */
    caveCensusPct: number;
    caveRaidDays: number;
    caveKills: number;
    /** Standing lost for walking away from accepted work, and heat for goods never delivered. */
    abandonStanding: number;
    undeliveredHeat: number;
    /** The same job is not posted again for this many days after it lapses. */
    repostDays: number;
  };
  relief: {
    /** Food goes over on credit when the buyer cannot pay and holds less than this % of its food reserve, or is in a Famine. */
    needPct: number;
    /** The most one town may owe another. */
    creditMax: number;
    /** Below this % of its food reserve a town's granary is all but empty. */
    direPct: number;
    /** A debt still open after this many days is written off; so is one that leaves a town with an all-but-empty granary no room for another lot of bread. */
    forgiveDays: number;
    forgiveRegard: number;
    /** An embargo is suspended while either town is this hungry. */
    liftsEmbargo: boolean;
  };
}
