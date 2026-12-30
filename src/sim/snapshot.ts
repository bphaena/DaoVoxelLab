/** Ledger snapshot: a read-only, human-readable view of the sim for the Tab panel and the tests. */
import type { Good, LedgerSnapshot, SimCore, Stock, Villager } from './types';
import { clockString, dayOf, minuteOfDay } from './clock';
import { GOODS, circulatingGoods, coinTotal, goodsBalanced, walletsTotal } from './goods';
import { nodeLabel } from './nodes';
import { placeName } from './places';
import { findJobIndex } from './villagers';
import { PAY_UNIT, martialLevel, swordMult, xpForNext } from './player';
import { respawnInMin } from './cave';

function carryText(c: Stock): string {
  const parts: string[] = [];
  for (let i = 0; i < GOODS.length; i++) if (c[GOODS[i]] > 0) parts.push(`${c[GOODS[i]]} ${GOODS[i]}`);
  return parts.join(', ');
}

const VERB: Record<string, string> = {
  idle: 'Resting', walk: 'Walking', carry: 'Hauling', sow: 'Sowing', tend: 'Tending', harvest: 'Harvesting',
  chop: 'Chopping', plant: 'Planting a sapling at', mine: 'Mining', bake: 'Baking bread', smelt: 'Smelting iron',
  forge: 'Forging tools', serve: 'Serving at the inn', eat: 'Eating', sleep: 'Sleeping', repair: 'Repairing',
  patrol: 'On patrol', inspect: 'Inspecting', write: 'Writing', stocktake: 'Taking stock', paywages: 'Paying wages',
  investigate: 'Investigating', wait: 'Waiting', ko: 'Knocked out',
};

export function describeAction(sim: SimCore, v: Villager): string {
  const L = sim.layout;
  if (v.koMinutes > 0) return 'Knocked out';
  if (v.planKind === 'defend') return v.travel ? 'Running to defend the stores' : 'Defending the stores';
  if (v.planKind === 'shelter') return v.travel ? 'Running home (raid!)' : 'Sheltering from the raid';
  if (v.travel) {
    const t = v.travel;
    const dest = t.place ? placeName(L, t.place) : t.node ? nodeLabel(t.node) : t.purpose;
    const load = carryText(v.carry);
    if (load) return `Hauling ${load} → ${dest}`;
    return !t.purpose || dest === t.purpose || (!t.place && !t.node) ? `Walking → ${dest}` : `Walking → ${dest} (${t.purpose})`;
  }
  const verb = VERB[v.action] ?? v.action;
  if (v.action === 'repair' && v.jobId >= 0) {
    const ji = findJobIndex(sim.state, v.jobId);
    if (ji >= 0) return `${sim.state.jobs[ji].mode === 'construct' ? 'Building' : 'Repairing'} ${sim.state.jobs[ji].name}`;
  }
  if (v.actionNode) return `${verb} ${nodeLabel(v.actionNode)}`;
  if (v.action === 'inspect' && v.at) return `Inspecting ${placeName(L, v.at)}`;
  return verb;
}

export function describeLocation(sim: SimCore, v: Villager): string {
  if (v.travel) return 'on the road';
  if (v.at) return placeName(sim.layout, v.at);
  if (v.actionNode) return nodeLabel(v.actionNode);
  return 'outdoors';
}

function villagerFlags(sim: SimCore, v: Villager): string[] {
  const cfg = sim.config, f: string[] = [];
  if (v.koMinutes > 0) f.push('ko');
  if (v.hunger >= cfg.hungerStarving) f.push('starving');
  else if (v.hunger >= cfg.hungerUrgent) f.push('hungry');
  if ((v.role === 'farmer' || v.role === 'woodcutter' || v.role === 'miner' || v.role === 'builder') && !v.hasTool) f.push('no tool');
  if (v.owedWages > 0) f.push('wages owed');
  if (v.embodied) f.push('embodied');
  if (v.breadShort) f.push('no bread');
  return f;
}

export function makeSnapshot(sim: SimCore, coinExpected: number): LedgerSnapshot {
  const S = sim.state, cfg = sim.config;
  const circ = circulatingGoods(S);
  const barn = S.places.barn.bin;
  const goods = GOODS.map((g: Good) => ({
    good: g,
    stock: circ[g],
    barn: barn[g],
    producedToday: S.today.produced[g],
    consumedToday: S.today.consumed[g],
    reserve: cfg.reserve[g],
    surplus: S.surplus[g],
  }));
  const P = S.player;
  return {
    day: dayOf(S.minute),
    minuteOfDay: minuteOfDay(S.minute),
    clock: clockString(S.minute),
    goods,
    treasury: S.treasury,
    walletsTotal: walletsTotal(S),
    playerCoin: P.coin,
    coinTotal: coinTotal(S),
    coinExpected,
    goodsBalanced: goodsBalanced(S),
    taxRate: S.taxRate,
    quotas: { ...S.quotas },
    villagers: S.villagers.map((v) => ({
      id: v.id,
      name: v.name,
      role: v.role,
      action: describeAction(sim, v),
      rawAction: v.action,
      location: describeLocation(sim, v),
      hunger: v.hunger,
      hungerMax: cfg.hungerMax,
      carry: carryText(v.carry),
      coin: v.coin,
      flags: villagerFlags(sim, v),
    })),
    jobs: S.jobs.map((j) => ({
      id: j.id,
      mode: j.mode,
      name: j.name,
      missing: j.missing,
      priority: j.priority,
      builders: j.builders.map((b) => S.villagers[b].name),
      ageMin: S.minute - j.openedAt,
    })),
    wants: S.wants.map((w) => ({ text: w.text, severity: w.severity, good: w.good })),
    alarm: { level: S.crime.level, heat: S.crime.heat },
    stolen: { ...S.audit.stolen },
    cave: {
      chambers: S.cave.chambers.map((c) => ({ id: c.id, alive: c.alive, total: c.total, respawnInMin: respawnInMin(sim, c.id) })),
      raid: S.cave.raid
        ? {
            target: S.cave.raid.target,
            targetName: placeName(sim.layout, S.cave.raid.target),
            size: S.cave.raid.goblins + S.cave.raid.slimes,
            slain: S.cave.raid.slain,
            stolen: S.cave.raid.stolenBread + S.cave.raid.stolenGrain,
            live: S.cave.raid.live,
          }
        : null,
      nextRaidInMin: Math.max(0, S.cave.nextRaidAt - S.minute),
      raids: S.cave.raids,
      raidsRepelled: S.cave.raidsRepelled,
      last: S.cave.last ? { ...S.cave.last } : null,
    },
    gear: {
      ore: P.loot.ore,
      shards: P.loot.shards,
      cores: P.loot.cores,
      swordTier: P.swordTier,
      swordMult: swordMult(cfg, P.swordTier),
      standing: P.standing,
      xp: P.xp,
      level: martialLevel(cfg, P.xp),
      xpNext: xpForNext(cfg, P.xp),
      skills: P.skills.slice(),
      kills: P.kills,
    },
    player: {
      job: P.job,
      carry: carryText(P.carry),
      carryStock: { ...P.carry },
      repairCredit: P.repairCredit,
      patrolNext: P.patrolNext,
      patrolLoops: P.patrolLoops,
      owed: P.owedToPlayer,
      payDue: Math.floor((P.payFrac + P.repairCredit * cfg.payPerVoxel + P.patrolCredit * cfg.payPerPatrolLoop) / PAY_UNIT),
      earnedTotal: P.earnedTotal,
    },
  };
}
