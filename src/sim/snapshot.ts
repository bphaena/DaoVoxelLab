/** Ledger snapshot: a read-only, human-readable view of the sim for the Tab panel and the tests. */
import type { Good, LedgerSnapshot, SimCore, Stock, Villager } from './types';
import { clockString, dayOf, minuteOfDay } from './clock';
import { GOODS, circulatingGoods, coinTotal, goodsBalanced, reserveOf, walletsTotal } from './goods';
import { nodeLabel } from './nodes';
import { placeName } from './places';
import { findJobIndex } from './villagers';
import { PAY_UNIT, martialLevel, swordMult, xpForNext } from './player';
import { NO_RAID, hasCave, respawnInMin } from './cave';
import { fineQuote } from './justice';
import { partyName, petitionCheck } from './chief';
import { PLAYER } from './types';

function carryText(c: Stock): string {
  const parts: string[] = [];
  for (let i = 0; i < GOODS.length; i++) if (c[GOODS[i]] > 0) parts.push(`${c[GOODS[i]]} ${GOODS[i]}`);
  return parts.join(', ');
}

const VERB: Record<string, string> = {
  idle: 'Resting', walk: 'Walking', carry: 'Hauling', sow: 'Sowing', tend: 'Tending', harvest: 'Harvesting',
  chop: 'Chopping', plant: 'Planting a sapling at', mine: 'Mining', bake: 'Baking bread', smelt: 'Smelting iron',
  forge: 'Forging tools', serve: 'Serving at the inn', eat: 'Eating', sleep: 'Sleeping', repair: 'Repairing', tidy: 'Tidying',
  patrol: 'On patrol', inspect: 'Inspecting', write: 'Writing', stocktake: 'Taking stock', paywages: 'Paying wages',
  investigate: 'Investigating', wait: 'Waiting', ko: 'Knocked out', court: 'In court', jailed: 'In the cell',
};

export function describeAction(sim: SimCore, v: Villager): string {
  const L = sim.layout;
  if (v.koMinutes > 0) return 'Knocked out';
  if (v.planKind === 'defend') return v.travel ? 'Running to defend the stores' : 'Defending the stores';
  if (v.planKind === 'shelter') return v.travel ? 'Running home (raid!)' : 'Sheltering from the raid';
  if (v.planKind === 'jailed') return v.travel ? 'Marched to the cell' : 'Locked in the cell';
  if (v.planKind === 'court') return v.travel ? 'Summoned to court' : 'At the hearing';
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

function justiceView(sim: SimCore): LedgerSnapshot['justice'] {
  const S = sim.state, J = S.justice, q = fineQuote(sim);
  return {
    cases: J.cases.map((c) => ({
      id: c.id, suspect: partyName(sim, c.suspect), suspectId: c.suspect, label: c.label, state: c.state, verdict: c.verdict,
      hearingClock: clockString(c.hearingAt), hearingInMin: Math.max(0, c.hearingAt - S.minute), fine: c.finePaid, jailMin: c.jailMin,
    })),
    inmates: J.inmates.map((m) => ({ vid: m.vid, name: partyName(sim, m.vid), charge: m.charge, leftMin: Math.max(0, m.until - S.minute) })),
    barsBroken: J.barsBroken,
    player: {
      status: J.player.status,
      leftMin: J.player.status === 'jailed' ? Math.max(0, J.player.until - S.minute) : 0,
      fineDue: J.player.fineDue,
      wantedFine: q.jailed ? 0 : q.fine,
      wantedJailMin: q.jailed ? 0 : q.jailMin,
      escapes: J.player.escapes,
    },
    convictions: J.convictions,
    finesCollected: J.finesCollected,
  };
}

function officeView(sim: SimCore): LedgerSnapshot['office'] {
  const S = sim.state, O = S.office, e = O.election;
  return {
    holder: O.holder,
    holderName: O.holder === PLAYER ? 'You' : partyName(sim, O.holder),
    playerIsChief: O.holder === PLAYER,
    taxOverride: O.taxOverride,
    bounties: O.bounties.slice(),
    election: e
      ? {
          reason: e.reason, candidates: e.candidates.map((c) => partyName(sim, c)),
          closesInMin: Math.max(0, e.closesAt - S.minute), playerStanding: e.candidates.indexOf(PLAYER) >= 0,
        }
      : null,
    scandal: O.scandal,
    petition: petitionCheck(sim),
    history: O.history.map((h) => ({ day: h.day, holder: partyName(sim, h.holder), how: h.how })),
    commissions: O.commissions.map((c) => ({ id: c.id, name: c.name, state: c.state, voxels: c.voxels })),
    lastResult: O.lastResult
      ? {
          day: O.lastResult.day, reason: O.lastResult.reason, winner: partyName(sim, O.lastResult.winner),
          tally: O.lastResult.tally.map((t) => ({ who: partyName(sim, t.who), votes: t.votes })),
        }
      : null,
  };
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
    reserve: reserveOf(S, cfg, g),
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
    coinNet: S.audit.coinNet,
    coinBalanced: coinTotal(S) === coinExpected + S.audit.coinNet,
    goodsBalanced: goodsBalanced(S),
    settlement: { id: sim.id ?? 0, name: sim.name ?? 'Emerald Hollow' },
    tradeIn: { ...S.audit.tradeIn },
    tradeOut: { ...S.audit.tradeOut },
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
      present: hasCave(sim),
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
      nextRaidInMin: hasCave(sim) && S.cave.nextRaidAt < NO_RAID ? Math.max(0, S.cave.nextRaidAt - S.minute) : -1,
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
    justice: justiceView(sim),
    office: officeView(sim),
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
