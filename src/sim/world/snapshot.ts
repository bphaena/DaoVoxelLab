/** What the realm Ledger shows: every town's books, the trade between them, and the world audit. */
import { clockString, dayOf, minuteOfDay } from '../clock';
import { GOODS, cloneStock, emptyStock } from '../goods';
import { isItemKey, itemName } from '../items';
import type { Stock } from '../types';
import type { WorldCore } from './core';
import { playerIsChief, wageReserve } from './core';
import { gateTariff, lotsOf } from './caravan';
import { contractSite } from './contracts';
import { campById, caravanById, worldAudit } from './ledger';
import { cloneLoadout } from './loadout';
import { endS, otherEnd, roadsOf } from './road';
import { campJurisdiction } from './threats';
import type {
  Camp, Caravan, Contract, RealmBoard, RealmCampRow, RealmCaravanRow, RealmContractRow, RealmSettlementRow, RealmSnapshot,
} from './types';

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
    escort: c.escort, ambush: c.ambush, robbed: c.robbed,
  };
}

/** A camp as the towns know it: what is in its stash is only learned by clearing it. */
function campRow(core: WorldCore, c: Camp): RealmCampRow {
  const day = dayOf(core.state.minute);
  const cleared = c.strength <= 0;
  return {
    id: c.id, kind: c.kind, name: c.name, x: c.site.x, z: c.site.z, road: c.road, jurisdiction: campJurisdiction(core, c),
    strength: c.strength, cap: c.cap, cleared, regroupInDays: cleared ? Math.max(0, c.regrowDay - day) : 0, robbedDay: c.robbedDay,
    stashCoin: cleared ? c.stash.coin : 0, stashGoods: cleared ? cloneStock(c.stash.goods) : emptyStock(),
    recovered: c.recovered ? { ...c.recovered, goods: cloneStock(c.recovered.goods) } : null,
  };
}

function contractRow(core: WorldCore, k: Contract): RealmContractRow {
  const S = core.state, P = S.player;
  const site = contractSite(core, k);
  const running = k.state === 'open' || k.state === 'accepted';
  return {
    ...k,
    posterName: S.settlements[k.poster].name, payerName: S.settlements[k.payer].name, kindLabel: k.title,
    minutesLeft: running ? Math.max(0, k.deadline - S.minute) : 0, deadlineDay: dayOf(k.deadline),
    distance: Math.round(Math.sqrt((site.x - P.x) * (site.x - P.x) + (site.z - P.z) * (site.z - P.z))),
    x: site.x, z: site.z,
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
        pct: gateTariff(S, other, i), embargo: !!rel && rel.embargoUntil > S.minute,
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
      shelf: rec.shelf.slice(),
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
  const day = dayOf(S.minute);
  const rows = S.contracts.map((k) => contractRow(core, k));
  const rank = (k: Contract): number => (k.state === 'accepted' ? 0 : k.state === 'open' ? 1 : 2);
  const boards: RealmBoard[] = [];
  for (let i = 0; i < core.sims.length; i++) {
    boards.push({
      settlement: i, name: S.settlements[i].name,
      contracts: rows.filter((k) => k.poster === i).sort((a, b) => rank(a) - rank(b) || a.id - b.id),
    });
  }
  const chiefOf: number[] = [];
  for (let i = 0; i < core.sims.length; i++) if (playerIsChief(core, i)) chiefOf.push(i);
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
      embargoMin: Math.max(0, r.embargoUntil - S.minute), embargoBy: r.embargoUntil > S.minute ? r.embargoBy : -1,
      tariffAtA: gateTariff(S, r.b, r.a), tariffAtB: gateTariff(S, r.a, r.b), debt: r.debt,
    })),
    roads: S.roads.map((r) => ({ id: r.id, name: r.name, a: r.a, b: r.b, length: r.length, borderS: r.borderS })),
    camps: S.camps.filter((c) => c.known).map((c) => campRow(core, c)),
    macro: S.macro.filter((m) => m.active).map((m) => ({
      kind: m.kind, settlement: m.settlement, name: S.settlements[m.settlement].name, endDay: m.endDay,
      startDay: m.startDay, daysLeft: Math.max(0, m.endDay - day),
    })),
    contracts: S.contracts.map((c) => ({ ...c })),
    boards,
    ambushes: S.ambushes.map((a) => {
      const camp = campById(core, a.camp), c = caravanById(core, a.caravan);
      return {
        id: a.id, camp: a.camp, campName: camp ? camp.name : '', caravan: a.caravan, caravanName: c ? c.name : '',
        x: a.x, z: a.z, live: a.live, harass: a.harass, minutesLeft: Math.max(0, a.resolveAt - S.minute),
      };
    }),
    player: {
      settlement: S.player.settlement, name: S.settlements[S.player.settlement].name, pack: cloneStock(S.player.pack),
      chiefOf, accepted: S.contracts.filter((k) => k.state === 'accepted').map((k) => k.id),
    },
    loadout: cloneLoadout(S.player.loadout),
    audit: {
      w0: audit.w0,
      coinTotal: audit.coinTotal,
      coinLine: `towns ${audit.coin.towns} + purses ${audit.coin.purses} + escrow ${audit.coin.escrow} + stashes ${audit.coin.stashes} = ${audit.coinTotal} of ${audit.w0}`,
      coinOk,
      goodsLines,
      goodsOk,
      itemLines: audit.items.map((r) => ({ ...r, name: isItemKey(r.key) ? itemName(r.key) : String(r.key) })),
      itemsOk: audit.itemsOk,
    },
    balanced: audit.balanced && coinOk && audit.itemsOk,
  };
}
