/**
 * Village sim — shared types. Plain JSON-serialisable data only (no classes, no Maps).
 * Pure: nothing in src/sim may import three.js, the DOM, or anything outside src/sim.
 */
import type { PlaceId, VillageLayout } from './layout';

export type { PlaceId, VillageLayout };

// ---------------------------------------------------------------------------- goods

export type Good = 'grain' | 'bread' | 'wood' | 'ore' | 'iron' | 'tools' | 'shards';
export type Stock = Record<Good, number>;

// ---------------------------------------------------------------------------- people

export type Role =
  | 'chief'
  | 'scribe'
  | 'baker'
  | 'blacksmith'
  | 'innkeeper'
  | 'farmer'
  | 'woodcutter'
  | 'miner'
  | 'builder'
  | 'guard';

export type Shift = 'day' | 'late' | 'night';
export type Phase = 'sleep' | 'breakfast' | 'work' | 'supper' | 'leisure' | 'home';

/** What a villager is visibly doing (drives avatar animation). */
export type Action =
  | 'idle'
  | 'walk'
  | 'carry'
  | 'sow'
  | 'tend'
  | 'harvest'
  | 'chop'
  | 'plant'
  | 'mine'
  | 'bake'
  | 'smelt'
  | 'forge'
  | 'serve'
  | 'eat'
  | 'sleep'
  | 'repair'
  | 'patrol'
  | 'inspect'
  | 'write'
  | 'stocktake'
  | 'paywages'
  | 'investigate'
  | 'wait'
  | 'ko';

export type NodeKind = 'plot' | 'tree' | 'vein';
export interface NodeRef {
  kind: NodeKind;
  id: number;
}

/** One leg of movement toward a point. `eta`/`deadline` are absolute sim minutes. */
export interface Travel {
  fromX: number;
  fromZ: number;
  x: number;
  z: number;
  place?: PlaceId;
  node?: NodeRef;
  purpose: string;
  start: number;
  eta: number;
  deadline: number;
}

export type PlanKind = 'none' | 'work' | 'eat' | 'sleep' | 'routine' | 'repair' | 'investigate' | 'defend' | 'shelter';

export type Step =
  | { k: 'go'; x: number; z: number; place?: PlaceId; node?: NodeRef; purpose: string }
  | { k: 'work'; action: Action; total: number; left: number; node?: NodeRef; arg?: number }
  | { k: 'take'; place: PlaceId; good: Good; qty: number }
  | { k: 'put'; place: PlaceId; good?: Good }
  | { k: 'equip' }
  | { k: 'eat'; left: number; src: 'pantry' | 'bin'; place?: PlaceId; meal: 'breakfast' | 'supper' | 'snack'; got: boolean }
  | { k: 'buy'; place: PlaceId }
  | { k: 'sleep'; until: number }
  | { k: 'wait'; until: number; action: Action }
  | { k: 'repair'; job: number; until: number };

export interface Villager {
  id: number;
  name: string;
  role: Role;
  shift: Shift;
  home: PlaceId;
  work: PlaceId;
  /** Abstract 2D position (world x/z). While travelling this is the leg's origin. */
  pos: { x: number; z: number };
  /** Place the villager is at; null while travelling. */
  at: PlaceId | null;
  travel: Travel | null;
  plan: Step[];
  planKind: PlanKind;
  action: Action;
  actionNode: NodeRef | null;
  actionPlace: PlaceId | null;
  /** Build job being worked, or -1. */
  jobId: number;
  /** Resource node this villager has reserved, or null. */
  claim: NodeRef | null;
  /** 0 full .. hungerMax. */
  hunger: number;
  energy: number;
  hp: number;
  koMinutes: number;
  coin: number;
  owedWages: number;
  /** Last day index this villager's wage was settled (paid or put on the tab). */
  paidDay: number;
  taxDay: number;
  /** Bread carried for the next breakfast. */
  pantryBread: number;
  carry: Stock;
  hasTool: boolean;
  toolWear: number;
  workedToday: boolean;
  /** True while a 3D body exists: travel legs wait for an `arrived` report (until the deadline). */
  embodied: boolean;
  stuckCount: number;
  patrolIdx: number;
  /** Per-day bit flags (see DayFlag) + the day they belong to. */
  flags: number;
  flagsDay: number;
  breadShort: boolean;
  nextFoodCheck: number;
  /** Minute of the last plan change (liveness). */
  lastChange: number;
  productive: number;
  productiveToday: number;
  reliefMeals: number;
  mealsEaten: number;
}

// ---------------------------------------------------------------------------- places + nodes

export interface PlaceState {
  bin: Stock;
  /** 0..1000, reported by the world. Headless = 1000. */
  integrity: number;
  operational: boolean;
}

export interface FarmPlot {
  id: number;
  state: 'fallow' | 'growing' | 'ripe';
  /** Growth points: 2 per tended minute, 1 per untended minute. Ripe at 2 * growMin. */
  grown: number;
  tendedUntil: number;
  /** Villager id, -1 free, -2 the player. */
  claimedBy: number;
}

export interface Tree {
  id: number;
  species: 'pine' | 'bamboo';
  state: 'mature' | 'chopping' | 'stump' | 'sapling' | 'young';
  grownMin: number;
  chopMin: number;
  claimedBy: number;
}

export interface OreVein {
  id: number;
  ore: number;
  regenMin: number;
  claimedBy: number;
}

// ---------------------------------------------------------------------------- jobs, wants, crime, player

export interface BuildJob {
  id: number;
  /** 'repair' = a damaged prefab; 'construct' = a blueprint with nothing built yet. Same pipeline. */
  mode: 'repair' | 'construct';
  prefabId: number;
  name: string;
  kind: 'structure' | 'ground';
  place: PlaceId | null;
  x: number;
  z: number;
  missing: number;
  /** 0 path/workplace blocker · 1 workplace · 2 home/structure · 3 street/ground. */
  priority: 0 | 1 | 2 | 3;
  state: 'open' | 'claimed' | 'done';
  builders: number[];
  openedAt: number;
  /** Minute a builder first claimed the job (starts the 3-hour backstop), or -1. */
  claimedAt: number;
  /** Builder-minutes spent at the site. */
  workedMin: number;
  woodAcc: number;
}
export type RepairJob = BuildJob;

export type WantKind = 'tools' | 'bread' | 'input' | 'wages' | 'repair' | 'timber' | 'stock';
export interface Want {
  kind: WantKind;
  text: string;
  /** 1 mild .. 3 urgent. */
  severity: number;
  role?: Role;
  good?: Good;
  place?: PlaceId;
  since: number;
}

export type AlarmLevel = 'calm' | 'warned' | 'hostile';
export interface CrimeState {
  heat: number;
  level: AlarmLevel;
  lastCrimeMinute: number;
  x: number;
  z: number;
  incidents: number;
  /** Heat does not cool before this minute (the guards can still see the culprit). */
  holdUntil: number;
}

// ---------------------------------------------------------------------------- cave, raids, martial progress

export type ChamberId = 'grotto' | 'camp' | 'hall';
export type MonsterKind = 'slime' | 'mini' | 'goblin' | 'slinger' | 'guardian';

export interface ChamberState {
  id: ChamberId;
  /** Monsters a full chamber holds. */
  total: number;
  alive: number;
  /** Minute the last monster fell, or -1 while anything lives. */
  clearedAt: number;
  respawns: number;
}

export interface RaidState {
  id: number;
  startedAt: number;
  target: PlaceId;
  goblins: number;
  slimes: number;
  /** True once the 3D world has put real raiders on the road; false = resolved by a dice roll. */
  live: boolean;
  /** Headless: the minute the roll happens. Live: the backstop that ends a raid nobody finished. */
  resolveAt: number;
  slain: number;
  playerKills: number;
  stolenBread: number;
  stolenGrain: number;
}

export interface RaidSummary {
  id: number;
  day: number;
  target: PlaceId;
  size: number;
  slain: number;
  stolen: number;
  repelled: boolean;
  live: boolean;
}

export interface CaveState {
  chambers: ChamberState[];
  playerInside: boolean;
  /** Minute the next raid sets out (if the cave is still populated then). */
  nextRaidAt: number;
  raid: RaidState | null;
  nextRaidId: number;
  raids: number;
  raidsRepelled: number;
  kills: number;
  last: RaidSummary | null;
}

/** What a monster leaves behind / what the player carries that is NOT village stock (until donated). */
export interface Loot {
  ore: number;
  shards: number;
  cores: number;
}

export type PlayerJob = 'farm' | 'chop' | 'mine' | 'repair' | 'patrol';
export type PlayerWorkKind = 'harvest' | 'sow' | 'chop' | 'mine';

export interface PlayerEconomy {
  coin: number;
  job: PlayerJob | null;
  carry: Stock;
  /** Voxels repaired and not yet collected. */
  repairCredit: number;
  /** Patrol loops completed and not yet collected. */
  patrolCredit: number;
  patrolNext: number;
  patrolLoops: number;
  /** Pay earned but not yet turned into whole coins, in 1/120 coin. */
  payFrac: number;
  /** Coins the treasury could not cover (IOU). */
  owedToPlayer: number;
  earnedTotal: number;
  work: { kind: PlayerWorkKind; id: number; progress: number; lastMinute: number } | null;
  /** Monster drops in the player's pouch. Outside the village books until donated. */
  loot: Loot;
  /** 0 untempered .. 3. */
  swordTier: number;
  /** Goodwill from donations and raid defence: speeds the cooling of crime heat. */
  standing: number;
  /** Martial XP (cave kills, raid defence, sparring). */
  xp: number;
  /** Skills Master Shen has taught: [C Slam, V Crescent Wave, Q Thunder Palm]. */
  skills: boolean[];
  /** Last day a spar loss / win paid XP (once per sim-day each). */
  sparLossDay: number;
  sparWinDay: number;
  kills: number;
}

/** Milestone 2 hook: nothing writes here yet. */
export interface SocialState {
  memory: { minute: number; kind: string; a: number; b: number; note: string }[];
  relations: { a: number; b: number; affinity: number }[];
}

// ---------------------------------------------------------------------------- whole state

export interface Audit {
  initial: Stock;
  produced: Stock;
  consumed: Stock;
  imported: Stock;
  /** Carried off by raiders (gone for good). */
  stolen: Stock;
}

export interface Quotas {
  bread: number;
  wood: number;
  ore: number;
  iron: number;
  tools: number;
}

export interface VillageStats {
  reliefMeals: number;
  meals: number;
  forcedArrivals: number;
  forcedRepairs: number;
  jobsOpened: number;
  jobsClosed: number;
  maxJobAgeMin: number;
  wagesPaid: number;
  taxCollected: number;
  ordersByChief: number;
  ordersAuto: number;
  bankedByScribe: number;
  bankedAuto: number;
  maxHunger: number;
  starvingMinutes: number;
  stolenFood: number;
  shelterMinutes: number;
}

export interface VillageState {
  version: 1;
  seed: number;
  rng: number;
  /** Absolute sim minutes; day 1 starts at minute 0. */
  minute: number;
  places: Record<string, PlaceState>;
  villagers: Villager[];
  plots: FarmPlot[];
  trees: Tree[];
  veins: OreVein[];
  treasury: number;
  taxRate: number;
  surplus: Stock;
  audit: Audit;
  today: { produced: Stock; consumed: Stock };
  quotas: Quotas;
  ordersDay: number;
  bankedDay: number;
  wagesDay: number;
  jobs: BuildJob[];
  nextJobId: number;
  wants: Want[];
  crime: CrimeState;
  cave: CaveState;
  player: PlayerEconomy;
  social: SocialState;
  stats: VillageStats;
}

// ---------------------------------------------------------------------------- config

export interface ShiftSchedule {
  /** [start minute-of-day, phase], sorted by start. The last entry wraps past midnight. */
  phases: [number, Phase][];
}

export interface SimConfig {
  startMinute: number;
  walkVoxelsPerMin: number;
  detour: number;
  travelScale: number;
  minDeadlineSlack: number;

  hungerEvery: number;
  hungerMax: number;
  breadRestores: number;
  hungerUrgent: number;
  hungerWake: number;
  hungerStarving: number;
  mealMin: number;
  hpMax: number;

  wage: number;
  breadPrice: number;
  taxLowTreasury: number;
  taxHighTreasury: number;
  taxRates: [number, number, number];
  treasuryStart: number;
  walletStart: number;

  carryCap: Record<Role, number>;

  sowMin: number;
  tendMin: number;
  growMin: number;
  tendLeadMin: number;
  harvestMin: number;
  harvestYield: number;
  bakeMin: number;
  bakeGrain: number;
  bakeWood: number;
  bakeBread: number;
  chopPineMin: number;
  chopBambooMin: number;
  pineWood: number;
  bambooWood: number;
  plantMin: number;
  pineRegrowMin: number;
  bambooRegrowMin: number;
  mineMin: number;
  veinCap: number;
  veinRegenMin: number;
  minerHaulAt: number;
  smeltMin: number;
  smeltOre: number;
  smeltWood: number;
  forgeMin: number;
  forgeIron: number;
  forgeWood: number;
  forgeIronKeep: number;
  hearthWood: number;
  innBreadLow: number;
  innBreadTarget: number;

  toolLifeDays: number;
  noToolFactor: number;

  /** A builder's top rate on a big wound (voxels per minute)... */
  repairVoxelsPerMin: number;
  /** ...easing down to this for the last careful blocks, so a small crater is still seen being mended. */
  repairFinishVoxelsPerMin: number;
  /** Rate = missing / this, clamped between the two rates above. */
  repairRampVoxels: number;
  repairVoxelsPerWood: number;
  repairBackstopMin: number;
  jobMaxAgeMin: number;
  maxBuildersPerJob: number;
  operationalIntegrity: number;
  koMinutes: number;
  timberLow: number;
  /** +/- fraction of random variation on action times (keeps seeds distinct). */
  workJitter: number;

  quotas: Quotas;
  quotaMax: Quotas;
  reserve: Stock;
  initialBarn: Stock;
  initialInn: Stock;
  initialBakery: Stock;
  initialForge: Stock;
  initialPantry: number;

  schedule: Record<Shift, ShiftSchedule>;
  supperAt: number;
  wageTableAt: number;
  wageTableUntil: number;
  wageAccrueAt: number;
  taxAt: number;
  patrolPauseMin: number;
  ordersFrom: number;
  ordersAutoAt: number;
  stocktakeMorningAt: number;
  stocktakeEveningAt: number;
  bankFallbackAt: number;
  hearthAt: number;

  crimeVandalism: number;
  crimeAssault: number;
  crimeKo: number;
  crimeWarned: number;
  crimeHostile: number;
  /** Heat cools by one point every this many sim-minutes (once the culprit is out of sight). */
  crimeCoolEvery: number;
  investigateMin: number;
  /** Sim-minutes civilians stay indoors after a street fight breaks out. */
  shelterMin: number;
  /** Extra heat cooled per minute for every this-much standing (0 = off). */
  standingPerCool: number;

  raidsEnabled: boolean;
  /** Day of the first raid, then one every raidEveryMin..raidEveryMax days. */
  raidFirstDay: number;
  raidEveryMin: number;
  raidEveryMax: number;
  raidDawnAt: number;
  raidDuskAt: number;
  raidSizeMin: number;
  raidSizeMax: number;
  raidStealPer: number;
  /** Sim-minutes from setting out to the dice roll when nobody is watching. */
  raidHeadlessMin: number;
  /** Backstop: a live raid is called off after this long. */
  raidLiveMaxMin: number;
  raidShelterRadius: number;
  chamberRespawnDays: number;
  bossRespawnDays: number;
  chamberSize: Record<ChamberId, number>;
  xpLevels: number[];
  /** Martial level each skill is taught at. */
  skillLevels: number[];
  xpKill: Record<MonsterKind, number>;
  xpRaidKillBonus: number;
  xpRaidRepelled: number;
  xpSparLoss: number;
  xpSparWin: number;
  temper: { shards: number; iron: number; cores: number; mult: number }[];

  /** Player pay in 1/120 coin per unit. */
  payPerGrain: number;
  payPerWood: number;
  payPerOre: number;
  payPerVoxel: number;
  payPerPatrolLoop: number;
  bountyNum: number;
  bountyDen: number;
  playerCarryCap: number;
  /** Coin the treasury holds back for villager wages before it pays the player (the rest is an IOU). */
  playerPayReserve: number;
  swingsHarvest: number;
  swingsSow: number;
  swingsChopPine: number;
  swingsChopBamboo: number;
  swingsMine: number;

  eventCap: number;
}

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

// ---------------------------------------------------------------------------- events out / reports in

export type SimEvent =
  | { type: 'travel'; vid: number; x: number; z: number; place?: PlaceId; node?: NodeRef; purpose: string; eta: number; deadline: number }
  | { type: 'forceArrive'; vid: number; x: number; z: number; place?: PlaceId; node?: NodeRef }
  | { type: 'activity'; vid: number; action: Action; node?: NodeRef; place?: PlaceId; job?: number }
  | { type: 'nodeChanged'; kind: NodeKind; id: number }
  | { type: 'jobOpened'; job: BuildJob }
  | { type: 'jobClosed'; job: BuildJob; forced: boolean }
  | { type: 'forceRepair'; jobId: number; prefabId: number }
  | { type: 'shout'; vid: number; kind: 'blocked' | 'alarm' | 'hurt'; x: number; z: number }
  | { type: 'alarmChanged'; level: AlarmLevel; heat: number }
  | { type: 'wagesPaid'; day: number }
  | { type: 'wantsChanged' }
  | { type: 'dayStarted'; day: number }
  | { type: 'stockChanged' }
  | { type: 'ordersIssued'; day: number; byChief: boolean }
  | { type: 'surplusBanked'; day: number; byScribe: boolean }
  | { type: 'raidStarted'; id: number; target: PlaceId; goblins: number; slimes: number; x: number; z: number }
  | { type: 'raidEnded'; id: number; target: PlaceId; size: number; slain: number; stolen: number; repelled: boolean; live: boolean }
  | { type: 'chamberCleared'; chamber: ChamberId }
  | { type: 'caveRespawn'; chamber: ChamberId }
  | { type: 'xpGained'; amount: number; reason: string; level: number; leveled: boolean };

export type SimReport =
  | { type: 'arrived'; vid: number }
  | { type: 'pathBlocked'; vid: number; prefabId?: number; name?: string; x: number; z: number }
  | { type: 'stuck'; vid: number }
  | { type: 'damage'; prefabId: number; name: string; kind: 'structure' | 'ground'; x: number; z: number; missing: number; place?: PlaceId }
  | { type: 'blueprint'; prefabId: number; name: string; x: number; z: number; missing: number; place?: PlaceId }
  | { type: 'repairProgress'; jobId: number; missing: number }
  | { type: 'placeIntegrity'; place: PlaceId; integrity: number }
  | { type: 'nodeDamaged'; kind: NodeKind; id: number; remaining?: number }
  | { type: 'witness'; crime: 'vandalism' | 'assault'; x: number; z: number; vid?: number }
  | { type: 'villagerHit'; vid: number; dmg: number; by?: 'player' | 'monster' }
  | { type: 'crimeHold'; minutes: number }
  | { type: 'playerDown' }
  | { type: 'playerInCave'; inside: boolean }
  | { type: 'raidLive'; id: number }
  | { type: 'raidOver'; id: number }
  | { type: 'raidAbandon'; id: number; remaining: number }
  | { type: 'worldReset' };

// ---------------------------------------------------------------------------- ledger snapshot

export interface LedgerGoodRow {
  good: Good;
  /** All bins + everything being carried (not banked surplus). */
  stock: number;
  barn: number;
  producedToday: number;
  consumedToday: number;
  reserve: number;
  surplus: number;
}

export interface LedgerVillagerRow {
  id: number;
  name: string;
  role: Role;
  action: string;
  rawAction: Action;
  location: string;
  hunger: number;
  hungerMax: number;
  carry: string;
  coin: number;
  flags: string[];
}

export interface LedgerJobRow {
  id: number;
  mode: 'repair' | 'construct';
  name: string;
  missing: number;
  priority: number;
  builders: string[];
  ageMin: number;
}

export interface LedgerSnapshot {
  day: number;
  minuteOfDay: number;
  clock: string;
  goods: LedgerGoodRow[];
  treasury: number;
  walletsTotal: number;
  playerCoin: number;
  coinTotal: number;
  coinExpected: number;
  goodsBalanced: boolean;
  taxRate: number;
  quotas: Quotas;
  villagers: LedgerVillagerRow[];
  jobs: LedgerJobRow[];
  wants: { text: string; severity: number; good?: Good }[];
  alarm: { level: AlarmLevel; heat: number };
  stolen: Stock;
  cave: {
    chambers: { id: ChamberId; alive: number; total: number; respawnInMin: number }[];
    raid: { target: PlaceId; targetName: string; size: number; slain: number; stolen: number; live: boolean } | null;
    nextRaidInMin: number;
    raids: number;
    raidsRepelled: number;
    last: RaidSummary | null;
  };
  gear: {
    ore: number; shards: number; cores: number; swordTier: number; swordMult: number; standing: number;
    xp: number; level: number; xpNext: number; skills: boolean[]; kills: number;
  };
  player: {
    job: PlayerJob | null;
    carry: string;
    carryStock: Stock;
    repairCredit: number;
    patrolNext: number;
    patrolLoops: number;
    owed: number;
    payDue: number;
    earnedTotal: number;
  };
}

// ---------------------------------------------------------------------------- core handle

/** Internal handle passed between sim modules. */
export interface SimCore {
  state: VillageState;
  config: SimConfig;
  layout: VillageLayout;
  emit(e: SimEvent): void;
}
