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
  | 'tidy'
  | 'patrol'
  | 'inspect'
  | 'write'
  | 'stocktake'
  | 'paywages'
  | 'investigate'
  | 'wait'
  | 'ko'
  | 'court'
  | 'jailed';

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

export type PlanKind = 'none' | 'work' | 'eat' | 'sleep' | 'routine' | 'repair' | 'investigate' | 'defend' | 'shelter' | 'court' | 'jailed';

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
  | { k: 'repair'; job: number; until: number }
  /** A keeper righting the loose props of their place: `left` minutes to the next one. */
  | { k: 'tidy'; place: PlaceId; left: number; until: number };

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
  /** Whole props knocked off their spots here, waiting for the keeper (`tidy.ts`). Absent when there are none. */
  untidy?: Untidy;
  /** Props a keeper has righted here, ever. Absent until the first. */
  tidied?: number;
}

/** A place's untidy props: how many, since when, and the repair job they become past the deadline. */
export interface Untidy {
  count: number;
  /** Sim minute the place stopped being tidy. */
  since: number;
  prefabId: number;
  name: string;
  x: number;
  z: number;
  /** Voxels of repair work one prop is worth once the builders have it. */
  cost: number;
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

// ---------------------------------------------------------------------------- justice + office

/** A party to a coin transfer or a court case: a villager id, the player, or the village treasury. */
export type Party = number;
export const PLAYER: Party = -1;
export const TREASURY: Party = -2;
export const NOBODY: Party = -3;

export type Verdict = 'none' | 'guilty' | 'acquitted' | 'dismissed' | 'pardoned';

export interface CourtCase {
  id: number;
  /** Villager id (never the player: the player answers to the guards directly). */
  suspect: number;
  /** Short machine key ('skimming', 'assault', 'vandalism', 'theft', ...). */
  charge: string;
  /** What the notice board says. */
  label: string;
  /** 0..100: how bad the deed is. */
  severity: number;
  /** 0..100: how well it can be proven (witnesses, ledgers, confessions). */
  evidence: number;
  /** Who brought it (villager id, PLAYER, or NOBODY). */
  reporter: Party;
  /** Extra coin the court takes back on top of the fine (stolen takings). */
  restitution: number;
  filedMinute: number;
  /** Everyone summoned starts walking at this minute. */
  summonsAt: number;
  hearingAt: number;
  endsAt: number;
  state: 'pending' | 'summoned' | 'hearing' | 'closed';
  verdict: Verdict;
  magistrate: number;
  bailiff: number;
  finePaid: number;
  jailMin: number;
}

export interface Inmate {
  vid: number;
  until: number;
  caseId: number;
  charge: string;
}

export interface JusticeState {
  cases: CourtCase[];
  nextCaseId: number;
  inmates: Inmate[];
  /** The Iron Cell Bars are blown out: nobody can be held until they are repaired. */
  barsBroken: boolean;
  player: {
    status: 'free' | 'jailed';
    until: number;
    /** Coin that buys the player out of the cell right now. */
    fineDue: number;
    /** Why the player is inside ('surrender' | 'caught'). */
    reason: string;
    escapes: number;
    served: number;
    finesPaid: number;
    bribesPaid: number;
  };
  convictions: number;
  acquittals: number;
  finesCollected: number;
}

export type ElectionReason = 'petition' | 'scandal' | 'ambition' | 'vacancy';

export interface Election {
  id: number;
  reason: ElectionReason;
  calledBy: Party;
  /** Villager ids and/or PLAYER. */
  candidates: Party[];
  calledAt: number;
  closesAt: number;
  /** One entry per villager (a candidate), or null until the bridge supplies real opinions. */
  ballots: Party[] | null;
}

export interface Commission {
  id: number;
  /** World prefab id (registry instance) the builders are raising. */
  prefabId: number;
  name: string;
  x: number;
  z: number;
  voxels: number;
  orderedDay: number;
  state: 'building' | 'done';
  doneDay: number;
}

export interface OfficeRecord {
  day: number;
  holder: Party;
  how: string;
}

export interface OfficeState {
  /** Sitting Village Chief: a villager id, or PLAYER. */
  holder: Party;
  since: number;
  /** -1 = the usual treasury-driven rate; 0..5 = set by decree. */
  taxOverride: number;
  /** Goods the Chief has posted a bounty on (paid at the wanted rate). */
  bounties: Good[];
  election: Election | null;
  nextElectionId: number;
  /** Day of the last vote the player pressed (cooldown). */
  petitionDay: number;
  /** Next day the ambitious steward tries for the seat (0 = never again). */
  rivalDay: number;
  /** True once a scandal has been proven in court under the sitting chief. */
  scandal: boolean;
  history: OfficeRecord[];
  commissions: Commission[];
  nextCommissionId: number;
  lastResult: { day: number; reason: ElectionReason; winner: Party; tally: { who: Party; votes: number }[] } | null;
}

// ---------------------------------------------------------------------------- whole state

export interface Audit {
  initial: Stock;
  produced: Stock;
  consumed: Stock;
  imported: Stock;
  /** Carried off by raiders (gone for good). */
  stolen: Stock;
  /** Coin that came in from outside minus coin that left (`coinIn - coinOut`, cumulative). 0 for a standalone village. */
  coinNet: number;
  /** Goods that arrived from outside the settlement (cumulative). */
  tradeIn: Stock;
  /** Goods that left the settlement (cumulative). */
  tradeOut: Stock;
}

/** Realm-level pressure on a settlement (Famine, Feast). 1 / 1 = none. */
export interface Modifiers {
  /** Multiplies the harvest recipe's yield. */
  harvestMult: number;
  /** Multiplies the grain and bread reserves (what the barn keeps back, and so what food is worth). */
  reserveMult: number;
}

/**
 * What the player carries from one settlement to the next. Everything else on `PlayerEconomy`
 * (job, carried goods, standing, heat, a cell) belongs to the town it was earned in.
 */
export interface Purse {
  coin: number;
  loot: Loot;
  xp: number;
  skills: boolean[];
  swordTier: number;
  kills: number;
}

/** Which optional systems a settlement runs. */
export interface SettlementFeatures {
  /** A monster cave that sends raids. False = the cave module is a no-op. */
  cave: boolean;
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
  justice: JusticeState;
  office: OfficeState;
  stats: VillageStats;
  modifiers: Modifiers;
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
  /** Sim minutes a keeper takes to right one loose prop. */
  tidyMinPerProp: number;
  /** Untidy for longer than this, a place's props become a build job. */
  tidyDeadlineMin: number;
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

  /** Court sits between these minutes-of-day; a case filed outside waits for the morning. */
  courtFrom: number;
  courtUntil: number;
  /** Filing -> summons, summons -> gavel, and the length of the hearing itself. */
  courtDelayMin: number;
  courtLeadMin: number;
  courtMin: number;
  /** Evidence at/above this convicts outright; below `courtDoubt` acquits; between is the magistrate's call. */
  courtProof: number;
  courtDoubt: number;
  fineMin: number;
  fineMax: number;
  /** Severity at/above this means a cell as well as a fine. */
  jailSeverity: number;
  jailBaseMin: number;
  jailPerSeverity: number;
  jailMaxMin: number;
  /** The player's fine is heat x num / den coin (at least `fineMin`). */
  playerFineNum: number;
  playerFineDen: number;
  playerJailBaseMin: number;
  playerJailPerHeat: number;
  /** Heat a guard forgets per coin slipped into his sleeve. */
  bribeHeatPerCoin: number;
  breakoutHeat: number;
  electionMin: number;
  petitionStanding: number;
  petitionCooldownDays: number;
  taxDecreeMax: number;
  rivalFirstDay: number;
  rivalEveryDays: number;
  rivalTax: number;
  commissionMaxVoxels: number;

  /** Vein ids that are worked out: they start empty and never regrow. */
  depletedVeins: number[];
  /**
   * When the forge is out of iron the smith fetches bars from the barn (imported iron arrives
   * there). Off for a standalone village, whose iron is only ever smelted at the forge itself.
   */
  forgeDrawsBarnIron: boolean;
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
  | { type: 'tidied'; vid: number; place: PlaceId; left: number }
  /** Nobody righted them in time: `count` props of the place are repair work now. */
  | { type: 'tidyHandedOver'; place: PlaceId; prefabId: number; count: number }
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
  /** `stolen` = `stolenBread + stolenGrain`: what the pack got away with (already out of the books). */
  | { type: 'raidEnded'; id: number; target: PlaceId; size: number; slain: number; stolen: number; stolenBread: number; stolenGrain: number; repelled: boolean; live: boolean }
  | { type: 'chamberCleared'; chamber: ChamberId }
  | { type: 'caveRespawn'; chamber: ChamberId }
  | { type: 'xpGained'; amount: number; reason: string; level: number; leveled: boolean }
  | { type: 'caseFiled'; caseId: number; suspect: number; charge: string; label: string; hearingAt: number }
  | { type: 'courtSummons'; caseId: number; suspect: number; magistrate: number; bailiff: number; hearingAt: number }
  | { type: 'courtOpened'; caseId: number; suspect: number; magistrate: number }
  | { type: 'verdict'; caseId: number; suspect: number; charge: string; label: string; verdict: Verdict; fine: number; jailMin: number; reporter: Party }
  | { type: 'jailed'; who: Party; until: number; reason: string }
  | { type: 'released'; who: Party; reason: 'served' | 'pardon' | 'paid' | 'escape' }
  | { type: 'coinMoved'; from: Party; to: Party; amount: number; reason: string }
  | { type: 'electionCalled'; id: number; reason: ElectionReason; calledBy: Party; candidates: Party[]; closesAt: number }
  | { type: 'electionHeld'; id: number; reason: ElectionReason; winner: Party; previous: Party; tally: { who: Party; votes: number }[] }
  | { type: 'chiefChanged'; holder: Party; previous: Party; how: string }
  | { type: 'decree'; kind: 'tax' | 'bounty' | 'pardon' | 'sentence' | 'commission'; text: string }
  | { type: 'commissionOrdered'; id: number; prefabId: number; name: string }
  | { type: 'commissionDone'; id: number; prefabId: number; name: string };

export type SimReport =
  | { type: 'arrived'; vid: number }
  | { type: 'pathBlocked'; vid: number; prefabId?: number; name?: string; x: number; z: number }
  | { type: 'stuck'; vid: number }
  | { type: 'damage'; prefabId: number; name: string; kind: 'structure' | 'ground'; x: number; z: number; missing: number; place?: PlaceId }
  | { type: 'blueprint'; prefabId: number; name: string; x: number; z: number; missing: number; place?: PlaceId }
  | { type: 'repairProgress'; jobId: number; missing: number }
  /** Whole props of a place lying away from their spots, for its keeper; the rest says what job they become. */
  | { type: 'untidy'; place: PlaceId; count: number; prefabId: number; name: string; x: number; z: number; cost: number }
  /** A keeper's body put one back. */
  | { type: 'tidied'; place: PlaceId; vid: number }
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
  | { type: 'jailBars'; intact: boolean }
  | { type: 'playerCaught' }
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
  /** Founding coin (`treasuryStart + villagers x walletStart`). */
  coinExpected: number;
  /** Coin in from outside minus coin out (0 for a standalone village). */
  coinNet: number;
  /** `coinTotal === coinExpected + coinNet`. */
  coinBalanced: boolean;
  goodsBalanced: boolean;
  settlement: { id: number; name: string };
  tradeIn: Stock;
  tradeOut: Stock;
  taxRate: number;
  quotas: Quotas;
  villagers: LedgerVillagerRow[];
  jobs: LedgerJobRow[];
  wants: { text: string; severity: number; good?: Good }[];
  alarm: { level: AlarmLevel; heat: number };
  stolen: Stock;
  cave: {
    /** False for a settlement without a monster cave (then `chambers` is empty and `nextRaidInMin` is -1). */
    present: boolean;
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
  justice: {
    cases: { id: number; suspect: string; suspectId: number; label: string; state: CourtCase['state']; verdict: Verdict; hearingClock: string; hearingInMin: number; fine: number; jailMin: number }[];
    inmates: { vid: number; name: string; charge: string; leftMin: number }[];
    barsBroken: boolean;
    player: { status: 'free' | 'jailed'; leftMin: number; fineDue: number; wantedFine: number; wantedJailMin: number; escapes: number };
    convictions: number;
    finesCollected: number;
  };
  office: {
    holder: Party;
    holderName: string;
    playerIsChief: boolean;
    taxOverride: number;
    bounties: Good[];
    election: { reason: ElectionReason; candidates: string[]; closesInMin: number; playerStanding: boolean } | null;
    scandal: boolean;
    petition: { ok: boolean; reason: string };
    history: { day: number; holder: string; how: string }[];
    commissions: { id: number; name: string; state: 'building' | 'done'; voxels: number }[];
    lastResult: { day: number; reason: ElectionReason; winner: string; tally: { who: string; votes: number }[] } | null;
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
  /**
   * Settlement id, display name and optional systems. Optional so a bare `{ state, config, layout,
   * emit }` handle (the read-only helpers the 3D layer calls) is still a core: absent means
   * settlement 0, 'Emerald Hollow', with a cave.
   */
  id?: number;
  name?: string;
  features?: SettlementFeatures;
  emit(e: SimEvent): void;
}
