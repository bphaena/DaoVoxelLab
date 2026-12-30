/** What the realm Ledger shows: every town's books, the trade between them, and the world audit. */
import { clockString, dayOf, minuteOfDay } from '../clock';
import { GOODS, cloneStock } from '../goods';
import type { Stock } from '../types';
import type { WorldCore } from './core';
import { wageReserve } from './core';
import { lotsOf } from './caravan';
import { worldAudit } from './ledger';
import { endS, otherEnd, roadsOf } from './road';
import type { Caravan, RealmCaravanRow, RealmSettlementRow, RealmSnapshot } from './types';

function cargoText(cargo: Stock): string {
  const parts: string[] = [];
  for (let i = 0; i < GOODS.length; i++) if (cargo[GOODS[i]] > 0) parts.push(`${cargo[GOODS[i]]} ${GOODS[i]}`);
  return parts.length ? parts.join(', ') : 'empty';
}

function caravanRow(core: WorldCore, c: Caravan): RealmCaravanRow {
  const S = core.state, road = S.roads[c.road];
  const cls = S.trade.classes[c.kind];
  let eta = 0;
  if (road && (c.phase === 'outbound' || c.phase === 'inbound')) {
    const target = endS(road, c.phase === 'outbound' ? c.dest : c.home);
    eta = Math.ceil(Math.abs(target - c.s) / cls.speed);
  }
  return {
    id: c.id, kind: c.kind, name: c.name,
    home: c.home, homeName: S.settlements[c.home].name,
    dest: c.dest, destName: S.settlements[c.dest].name,
    phase: c.phase, cargo: cloneStock(c.cargo), cargoText: cargoText(c.cargo),
    lots: lotsOf(core, c.cargo), slots: cls.slots, purse: c.purse,
    s: c.s, roadLength: road ? road.length : 0, x: c.x, z: c.z,
    blocked: c.blocked, etaMin: eta, trips: c.trips,
  };
}

export function realmSnapshot(core: WorldCore): RealmSnapshot {
  const S = core.state;
  const audit = worldAudit(core);
  const settlements: RealmSettlementRow[] = [];
  for (let i = 0; i < core.sims.length; i++) {
    const sim = core.sims[i], rec = S.settlements[i];
    const tariffs: RealmSettlementRow['trade']['tariffs'] = [];
    const roads = roadsOf(S.roads, i);
    for (let r = 0; r < roads.length; r++) {
      const other = otherEnd(roads[r], i);
      if (tariffs.some((t) => t.with === other)) continue;
      const rel = S.relations.find((x) => x.a === Math.min(i, other) && x.b === Math.max(i, other));
      tariffs.push({
        with: other, name: S.settlements[other].name,
        pct: rel ? rel.tariff : S.trade.tariffPct, embargo: !!rel && rel.embargoUntil > S.minute,
      });
    }
    settlements.push({
      id: i, name: rec.name, embodied: rec.embodied,
      ledger: sim.snapshot(),
      balanced: audit.local[i].coinOk && audit.local[i].goodsOk,
      wageReserve: wageReserve(sim),
      trade: {
        prices: { ...rec.prices }, pricedDay: rec.pricedDay,
        importsToday: cloneStock(rec.today.imports), exportsToday: cloneStock(rec.today.exports),
        importsTotal: cloneStock(rec.total.imports), exportsTotal: cloneStock(rec.total.exports),
        earned: rec.total.earned, spent: rec.total.spent,
        tariffs, tariffIncome: rec.total.tariffs,
      },
    });
  }
  const goodsLines: RealmSnapshot['audit']['goodsLines'] = [];
  for (let i = 0; i < GOODS.length; i++) {
    const g = GOODS[i];
    const held = audit.goods.cargo[g] + audit.goods.stashes[g] + audit.goods.pack[g];
    if (audit.goods.out[g] !== 0 || held !== 0) goodsLines.push({ good: g, out: audit.goods.out[g], held, ok: audit.goodsDrift[g] === 0 });
  }
  const goodsOk = GOODS.every((g) => audit.goodsDrift[g] === 0);
  const coinOk = audit.coinDrift === 0 && audit.coinTotal === audit.w0;
  return {
    day: dayOf(S.minute),
    minuteOfDay: minuteOfDay(S.minute),
    clock: clockString(S.minute),
    settlements,
    caravans: S.caravans.map((c) => caravanRow(core, c)),
    relations: S.relations.map((r) => ({
      a: r.a, b: r.b, names: [S.settlements[r.a].name, S.settlements[r.b].name],
      regard: r.regard, stance: r.stance, tariff: r.tariff, embargo: r.embargoUntil > S.minute,
      incidents: r.incidents.map((x) => ({ ...x })),
    })),
    roads: S.roads.map((r) => ({ id: r.id, name: r.name, a: r.a, b: r.b, length: r.length, borderS: r.borderS })),
    camps: S.camps.map((c) => ({ id: c.id, kind: c.kind, name: c.name, strength: c.strength, cap: c.cap, stashCoin: c.stash.coin })),
    macro: S.macro.filter((m) => m.active).map((m) => ({ kind: m.kind, settlement: m.settlement, name: S.settlements[m.settlement].name, endDay: m.endDay })),
    contracts: S.contracts.map((c) => ({ ...c })),
    player: { settlement: S.player.settlement, name: S.settlements[S.player.settlement].name, pack: cloneStock(S.player.pack) },
    audit: {
      w0: audit.w0,
      coinTotal: audit.coinTotal,
      coinLine: `towns ${audit.coin.towns} + purses ${audit.coin.purses} + escrow ${audit.coin.escrow} + stashes ${audit.coin.stashes} = ${audit.coinTotal} of ${audit.w0}`,
      coinOk,
      goodsLines,
      goodsOk,
    },
    balanced: audit.balanced && coinOk,
  };
}
