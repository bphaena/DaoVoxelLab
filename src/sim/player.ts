/**
 * Player step-in jobs (plan §3.11a). The player does real village work and is paid out of the
 * village treasury — coins are never minted: `treasury + wallets + player.coin` stays constant.
 */
import type { Good, PlayerEconomy, PlayerJob, PlayerWorkKind, SimCore, Stock } from './types';
import { consume, emptyStock, produce } from './goods';
import { isWanted } from './needs';
import { woodYield } from './nodes';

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
      qty = cfg.harvestYield;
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
