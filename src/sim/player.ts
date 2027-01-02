/**
 * Player step-in jobs (plan §3.11a). The player does real village work and is paid out of the
 * village treasury — coins are never minted: `treasury + wallets + player.coin` stays constant.
 */
import type { Good, Loot, PlayerEconomy, PlayerJob, PlayerWorkKind, SimConfig, SimCore, Stock } from './types';
import { dayOf, phaseOf } from './clock';
import { tradeAvailable } from './external';
import { consume, emptyStock, harvestYieldOf, produce, reserveOf } from './goods';
import { isWanted } from './needs';
import { woodYield } from './nodes';
import { LEGACY_FORM_IDS } from './techniques';

/** Pay is tracked in 1/120 coin so that 4 grain = 1 coin, 30 voxels = 1 coin and the x1.5 bounty stay exact. */
export const PAY_UNIT = 120;

export function createPlayer(): PlayerEconomy {
  return {
    coin: 0,
    job: null,
    carry: emptyStock(),
    repairCredit: 0,
    patrolCredit: 0,
    patrolNext: 0,
    patrolLoops: 0,
    payFrac: 0,
    owedToPlayer: 0,
    earnedTotal: 0,
    work: null,
    loot: { ore: 0, shards: 0, cores: 0 },
    swordTier: 0,
    standing: 0,
    xp: 0,
    skills: [false, false, false],
    sparLossDay: 0,
    sparWinDay: 0,
    kills: 0,
  };
}

export interface PlayerWorkResult {
  ok: boolean;
  done: boolean;
  progress: number;
  need: number;
  gained?: { good: Good; qty: number };
  reason?: string;
}

const JOB_FOR: Record<PlayerWorkKind, PlayerJob> = { harvest: 'farm', sow: 'farm', chop: 'chop', mine: 'mine' };

function fail(reason: string): PlayerWorkResult {
  return { ok: false, done: false, progress: 0, need: 0, reason };
}

export function playerTakeJob(sim: SimCore, job: PlayerJob | null): void {
  const P = sim.state.player;
  if (P.job === job) return;
  P.job = job;
  P.work = null;
  P.patrolNext = 0;
}

/** One swing of the player's tool at a village node. */
export function playerWork(sim: SimCore, kind: PlayerWorkKind, nodeId: number): PlayerWorkResult {
  const S = sim.state, cfg = sim.config, P = S.player;
  if (P.job !== JOB_FOR[kind]) return fail('not your job');
  let need = 0;
  let good: Good | null = null;
  let qty = 0;
  if (kind === 'harvest' || kind === 'sow') {
    const p = S.plots[nodeId];
    if (!p) return fail('no such plot');
    if (kind === 'harvest') {
      if (p.state !== 'ripe') return fail('not ripe');
      need = cfg.swingsHarvest;
      good = 'grain';
      qty = harvestYieldOf(S, cfg);
    } else {
      if (p.state !== 'fallow') return fail('not fallow');
      need = cfg.swingsSow;
    }
  } else if (kind === 'chop') {
    const t = S.trees[nodeId];
    if (!t) return fail('no such tree');
    if (t.state !== 'mature' && t.state !== 'chopping') return fail('not grown');
    need = t.species === 'pine' ? cfg.swingsChopPine : cfg.swingsChopBamboo;
    good = 'wood';
    qty = woodYield(t, cfg);
  } else {
    const vn = S.veins[nodeId];
    if (!vn) return fail('no such vein');
    if (vn.ore <= 0) return fail('vein exhausted');
    need = cfg.swingsMine;
    good = 'ore';
    qty = 1;
  }
  if (good && P.carry[good] + qty > cfg.playerCarryCap) return { ok: false, done: false, progress: 0, need, reason: 'pack full' };

  if (!P.work || P.work.kind !== kind || P.work.id !== nodeId) P.work = { kind, id: nodeId, progress: 0, lastMinute: S.minute };
  P.work.progress++;
  P.work.lastMinute = S.minute;
  const progress = P.work.progress;

  if (kind === 'chop') {
    const t = S.trees[nodeId];
    const chopMin = t.species === 'pine' ? cfg.chopPineMin : cfg.chopBambooMin;
    t.state = 'chopping';
    t.chopMin = Math.max(t.chopMin, Math.floor((progress * chopMin) / need));
    sim.emit({ type: 'nodeChanged', kind: 'tree', id: nodeId });
  }
  if (progress < need) return { ok: true, done: false, progress, need };

  P.work = null;
  if (kind === 'harvest') {
    const p = S.plots[nodeId];
    p.state = 'fallow';
    p.grown = 0;
    sim.emit({ type: 'nodeChanged', kind: 'plot', id: nodeId });
  } else if (kind === 'sow') {
    const p = S.plots[nodeId];
    p.state = 'growing';
    p.grown = 0;
    p.tendedUntil = S.minute + 1440;
    sim.emit({ type: 'nodeChanged', kind: 'plot', id: nodeId });
  } else if (kind === 'chop') {
    const t = S.trees[nodeId];
    t.state = 'stump';
    t.chopMin = 0;
    t.grownMin = 0;
    sim.emit({ type: 'nodeChanged', kind: 'tree', id: nodeId });
  } else {
    S.veins[nodeId].ore--;
    sim.emit({ type: 'nodeChanged', kind: 'vein', id: nodeId });
  }
  if (good) {
    P.carry[good] += qty;
    produce(S, good, qty); // real village output: counts toward today's quotas
    return { ok: true, done: true, progress: need, need, gained: { good, qty } };
  }
  return { ok: true, done: true, progress: need, need };
}

export function playerRepaired(sim: SimCore, voxels: number): void {
  const P = sim.state.player;
  if (P.job !== 'repair' || !(voxels > 0)) return;
  P.repairCredit += Math.floor(voxels);
}

export function playerPatrolReached(sim: SimCore, index: number): { ok: boolean; loopDone: boolean; next: number } {
  const P = sim.state.player, n = sim.layout.patrol.length;
  if (P.job !== 'patrol' || n === 0 || index !== P.patrolNext) return { ok: false, loopDone: false, next: P.patrolNext };
  P.patrolNext++;
  let loopDone = false;
  if (P.patrolNext >= n) {
    P.patrolNext = 0;
    P.patrolLoops++;
    P.patrolCredit++;
    loopDone = true;
  }
  return { ok: true, loopDone, next: P.patrolNext };
}

/** Turn pay-units into whole coins and move them treasury -> player; any shortfall becomes an IOU. */
function settle(sim: SimCore, units: number): { paid: number; owed: number } {
  const S = sim.state, P = S.player;
  P.payFrac += units;
  const earned = Math.floor(P.payFrac / PAY_UNIT);
  P.payFrac -= earned * PAY_UNIT;
  P.earnedTotal += earned;
  const due = earned + P.owedToPlayer;
  // Villager wages come first: the treasury keeps one day's wage bill back, the rest is an IOU.
  const paid = Math.min(due, Math.max(0, S.treasury - sim.config.playerPayReserve));
  S.treasury -= paid;
  P.coin += paid;
  P.owedToPlayer = due - paid;
  return { paid, owed: P.owedToPlayer };
}

const SELLABLE: readonly Good[] = ['grain', 'wood', 'ore'];

function payRate(sim: SimCore, good: Good): number {
  const cfg = sim.config;
  const base = good === 'grain' ? cfg.payPerGrain : good === 'wood' ? cfg.payPerWood : good === 'ore' ? cfg.payPerOre : 0;
  return isWanted(sim, good) ? Math.floor((base * cfg.bountyNum) / cfg.bountyDen) : base;
}

/** At the barn: everything in the pack goes into the barn bin and is paid for. */
export function playerTurnInGoods(sim: SimCore): { paid: number; owed: number; goods: Partial<Stock> } {
  const S = sim.state, P = S.player, barn = S.places.barn.bin;
  const goods: Partial<Stock> = {};
  let units = 0;
  for (let i = 0; i < SELLABLE.length; i++) {
    const g = SELLABLE[i], n = P.carry[g];
    if (n <= 0) continue;
    units += n * payRate(sim, g);
    barn[g] += n;
    P.carry[g] = 0;
    goods[g] = n;
  }
  const r = settle(sim, units);
  if (units > 0) sim.emit({ type: 'stockChanged' });
  return { paid: r.paid, owed: r.owed, goods };
}

/** Collect pay for repair voxels and patrol loops, plus anything the treasury still owes. */
export function playerCollectPay(sim: SimCore): { paid: number; owed: number } {
  const P = sim.state.player, cfg = sim.config;
  const units = P.repairCredit * cfg.payPerVoxel + P.patrolCredit * cfg.payPerPatrolLoop;
  P.repairCredit = 0;
  P.patrolCredit = 0;
  return settle(sim, units);
}

/** Buy one bread at the Inn (or the barn if the Inn is out). The coin goes back to the treasury. */
export function playerBuyBread(sim: SimCore): boolean {
  const S = sim.state, P = S.player, price = sim.config.breadPrice;
  if (P.coin < price) return false;
  const bin = S.places.inn.bin.bread > 0 ? S.places.inn.bin : S.places.barn.bin;
  if (bin.bread <= 0) return false;
  bin.bread--;
  consume(S, 'bread', 1); // eaten on the spot
  P.coin -= price;
  S.treasury += price;
  sim.emit({ type: 'stockChanged' });
  return true;
}

export interface JobOffer {
  job: PlayerJob;
  label: string;
  pay: string;
  bounty: boolean;
}

export function jobOffers(sim: SimCore): JobOffer[] {
  const cfg = sim.config;
  const per = (units: number) => Math.round(PAY_UNIT / units);
  const g = isWanted(sim, 'grain'), w = isWanted(sim, 'wood'), o = isWanted(sim, 'ore');
  const tag = (b: boolean) => (b ? ` (wanted: x${cfg.bountyNum / cfg.bountyDen})` : '');
  return [
    { job: 'farm', label: 'Work the fields', pay: `${per(cfg.payPerGrain)} grain = 1 coin${tag(g)}`, bounty: g },
    { job: 'chop', label: 'Chop timber', pay: `${per(cfg.payPerWood)} wood = 1 coin${tag(w)}`, bounty: w },
    { job: 'mine', label: 'Mine ore', pay: `${per(cfg.payPerOre)} ore = 1 coin${tag(o)}`, bounty: o },
    { job: 'repair', label: 'Repair the village', pay: `${per(cfg.payPerVoxel)} blocks = 1 coin`, bounty: false },
    { job: 'patrol', label: 'Walk the patrol', pay: `${Math.round(cfg.payPerPatrolLoop / PAY_UNIT)} coin per loop`, bounty: false },
  ];
}

// ---------------------------------------------------------------------------- martial progress, loot, the forge

/** Martial level from XP: level 1 at 0 XP, then one level per threshold in `xpLevels`. */
export function martialLevel(cfg: SimConfig, xp: number): number {
  let level = 1;
  for (let i = 0; i < cfg.xpLevels.length; i++) if (xp >= cfg.xpLevels[i]) level++;
  return level;
}

/** XP needed for the next level (0 at the cap). */
export function xpForNext(cfg: SimConfig, xp: number): number {
  for (let i = 0; i < cfg.xpLevels.length; i++) if (xp < cfg.xpLevels[i]) return cfg.xpLevels[i];
  return 0;
}

export function addXp(sim: SimCore, amount: number, reason: string): void {
  const P = sim.state.player, cfg = sim.config;
  if (!(amount > 0)) return;
  const before = martialLevel(cfg, P.xp);
  P.xp += Math.floor(amount);
  const level = martialLevel(cfg, P.xp);
  sim.emit({ type: 'xpGained', amount: Math.floor(amount), reason, level, leveled: level > before });
}

/** Which skills Master Shen would teach right now (by martial level). */
export function skillsAvailable(sim: SimCore): boolean[] {
  const level = martialLevel(sim.config, sim.state.player.xp);
  return sim.config.skillLevels.map((need) => level >= need);
}

/**
 * The form each dojo skill is, in slot order. A skill taught here is granted to the player as its
 * form: the realm reads `skillForms` and keeps them with the player's techniques
 * (`world/techniques.ts`, `grantSkillForms`).
 */
export const SKILL_FORMS: readonly string[] = LEGACY_FORM_IDS;

/** The forms of the skills this town's record says the player has been taught. */
export function skillForms(sim: SimCore): string[] {
  const P = sim.state.player, out: string[] = [];
  for (let i = 0; i < SKILL_FORMS.length; i++) if (P.skills[i]) out.push(SKILL_FORMS[i]);
  return out;
}

/** Talk to the Dojo Master: learn every skill the player's level allows, each as its form. Returns the new ones. */
export function playerLearnSkills(sim: SimCore): number[] {
  const P = sim.state.player, ok = skillsAvailable(sim);
  const learned: number[] = [];
  for (let i = 0; i < ok.length; i++) {
    if (ok[i] && !P.skills[i]) {
      P.skills[i] = true;
      learned.push(i);
    }
  }
  return learned;
}

/** A sparring bout ended. XP once per sim-day for a loss and once for a win. Returns the XP paid. */
export function playerSpar(sim: SimCore, won: boolean): number {
  const P = sim.state.player, cfg = sim.config, day = dayOf(sim.state.minute);
  if (won) {
    if (P.sparWinDay === day) return 0;
    P.sparWinDay = day;
    addXp(sim, cfg.xpSparWin, 'spar won');
    return cfg.xpSparWin;
  }
  if (P.sparLossDay === day) return 0;
  P.sparLossDay = day;
  addXp(sim, cfg.xpSparLoss, 'spar lesson');
  return cfg.xpSparLoss;
}

/** A pickup was collected. Loot is the player's own: not village stock until it is donated. */
export function playerLoot(sim: SimCore, loot: Partial<Loot>): void {
  const L = sim.state.player.loot;
  L.ore += Math.max(0, Math.floor(loot.ore ?? 0));
  L.shards += Math.max(0, Math.floor(loot.shards ?? 0));
  L.cores += Math.max(0, Math.floor(loot.cores ?? 0));
}

export function swordMult(cfg: SimConfig, tier: number): number {
  return tier > 0 && tier <= cfg.temper.length ? cfg.temper[tier - 1].mult : 1;
}

/** Iron the smith can lay hands on: his own bin first, then the barn. */
function villageIron(sim: SimCore): number {
  return sim.state.places.forge.bin.iron + sim.state.places.barn.bin.iron;
}

export interface TemperQuote {
  /** Tier the next tempering would reach (0 = already at the top). */
  tier: number;
  shards: number;
  iron: number;
  cores: number;
  mult: number;
  ok: boolean;
  reason: string;
}

export function temperQuote(sim: SimCore): TemperQuote {
  const P = sim.state.player, cfg = sim.config;
  const next = cfg.temper[P.swordTier];
  if (!next) return { tier: 0, shards: 0, iron: 0, cores: 0, mult: swordMult(cfg, P.swordTier), ok: false, reason: 'the blade can take no more' };
  let reason = '';
  if (P.loot.shards < next.shards) reason = `need ${next.shards} spirit shards (have ${P.loot.shards})`;
  else if (P.loot.cores < next.cores) reason = `need ${next.cores} Guardian Core${next.cores > 1 ? 's' : ''} (have ${P.loot.cores})`;
  else if (villageIron(sim) < next.iron) reason = `the village only has ${villageIron(sim)} of the ${next.iron} iron bars it takes`;
  return { tier: P.swordTier + 1, shards: next.shards, iron: next.iron, cores: next.cores, mult: next.mult, ok: reason === '', reason };
}

/**
 * Pay what reaching temper `tier` (1..3) costs, with no questions asked: the caller has checked
 * that the pouch holds the shards and cores and the village the iron (`temperQuote`, or the
 * realm's `quoteReforge`). The shards and cores are the player's; the iron is REAL village stock,
 * pulled from the forge and then the barn and consumed in the books. False for a tier that does
 * not exist (nothing is taken).
 */
export function payTemper(sim: SimCore, tier: number): boolean {
  const S = sim.state, P = S.player;
  const cost = sim.config.temper[tier - 1];
  if (!cost) return false;
  P.loot.shards -= cost.shards;
  P.loot.cores -= cost.cores;
  let need = cost.iron;
  const forge = S.places.forge.bin, barn = S.places.barn.bin;
  const a = Math.min(need, forge.iron);
  forge.iron -= a;
  need -= a;
  barn.iron -= need;
  consume(S, 'iron', cost.iron);
  return true;
}

/** Temper the sword one tier (`payTemper` for the next one). */
export function playerTemper(sim: SimCore): TemperQuote {
  const q = temperQuote(sim);
  if (!q.ok) return q;
  payTemper(sim, q.tier);
  sim.state.player.swordTier = q.tier;
  sim.emit({ type: 'stockChanged' });
  return q;
}

// ---------------------------------------------------------------------------- the forge's commissions

const wholeOf = (n: number): number => (Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0);

/** The town's smith and whether he is at his anvil: on shift, in his working hours, not knocked out. */
export function smithAtWork(sim: SimCore): { id: number; name: string; working: boolean } | null {
  const S = sim.state;
  for (let i = 0; i < S.villagers.length; i++) {
    const v = S.villagers[i];
    if (v.role !== 'blacksmith') continue;
    return { id: v.id, name: v.name, working: v.koMinutes === 0 && phaseOf(sim.config, v.shift, S.minute) === 'work' };
  }
  return null;
}

/**
 * What the town can put into a piece of work at its own forge: what lies in the forge bin, plus
 * what it could sell (`tradeAvailable`: banked surplus and barn stock above the reserve).
 */
export function forgeSpare(sim: SimCore, good: Good): number {
  return Math.max(0, sim.state.places.forge.bin[good]) + tradeAvailable(sim, good);
}

/**
 * Carry goods up to the forge bin for a commission. Goods only change shelf inside the town, so
 * the books are untouched. `own` = goods the customer has just handed in at the barn: they go up
 * whatever the reserve says. Otherwise the town's own stock, banked surplus first and then the
 * barn, and never below the reserve (`tradeAvailable`). Returns what went up.
 */
export function stockForge(sim: SimCore, good: Good, qty: number, own = false): number {
  const S = sim.state, barn = S.places.barn.bin, forge = S.places.forge.bin;
  let want = wholeOf(qty), moved = 0;
  if (own) {
    moved = Math.min(want, Math.max(0, barn[good]));
    barn[good] -= moved;
  } else {
    const fromSurplus = Math.min(want, Math.max(0, S.surplus[good]));
    S.surplus[good] -= fromSurplus;
    want -= fromSurplus;
    const fromBarn = Math.min(want, Math.max(0, barn[good] - reserveOf(S, sim.config, good)));
    barn[good] -= fromBarn;
    moved = fromSurplus + fromBarn;
  }
  if (moved <= 0) return 0;
  forge[good] += moved;
  sim.emit({ type: 'stockChanged' });
  return moved;
}

/** A recipe at the forge uses up goods from the forge bin: consumed in the books. Returns what was used. */
export function forgeUse(sim: SimCore, good: Good, qty: number): number {
  const S = sim.state, forge = S.places.forge.bin;
  const n = Math.min(wholeOf(qty), Math.max(0, forge[good]));
  if (n <= 0) return 0;
  forge[good] -= n;
  consume(S, good, n);
  sim.emit({ type: 'stockChanged' });
  return n;
}

/**
 * Guardian Cores leave the pouch for a piece of work. Cores are not a good (no town stocks them
 * and no book counts them): like the cores a tempering takes, they are simply spent.
 */
export function spendCores(sim: SimCore, qty: number): number {
  const L = sim.state.player.loot;
  const n = Math.min(wholeOf(qty), Math.max(0, L.cores));
  L.cores -= n;
  return n;
}

/**
 * The `imported` door. Loot is outside the books; this is the one way it comes in: up to `qty` of
 * the ore or shards in the pouch go into a bin of the town and are booked as imported. Returns
 * what came in. (Cores are not a good: no town stocks them, so they never pass through here.)
 */
function bookLoot(sim: SimCore, good: 'ore' | 'shards', qty: number, place: 'barn' | 'forge'): number {
  const S = sim.state, P = S.player;
  const n = Math.min(Number.isFinite(qty) ? Math.max(0, Math.floor(qty)) : 0, Math.max(0, P.loot[good]));
  if (n <= 0) return 0;
  P.loot[good] -= n;
  S.places[place].bin[good] += n;
  S.audit.imported[good] += n;
  return n;
}

/** Loot ore or shards from the pouch into the barn (a sale of spoils) or the forge bin (a commission). */
export function importLoot(sim: SimCore, good: 'ore' | 'shards', qty: number, place: 'barn' | 'forge' = 'barn'): number {
  const n = bookLoot(sim, good, qty, place);
  if (n > 0) sim.emit({ type: 'stockChanged' });
  return n;
}

/** Give the village every ore and shard in the pouch (cores are kept for the blade). */
export function playerDonate(sim: SimCore): { ore: number; shards: number; standing: number } {
  const S = sim.state, P = S.player;
  if (P.loot.ore + P.loot.shards <= 0) return { ore: 0, shards: 0, standing: 0 };
  const ore = bookLoot(sim, 'ore', P.loot.ore, 'barn'), shards = bookLoot(sim, 'shards', P.loot.shards, 'barn');
  const standing = ore + shards * 2;
  P.standing += standing;
  sim.emit({ type: 'stockChanged' });
  return { ore, shards, standing };
}
