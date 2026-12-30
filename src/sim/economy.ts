/** Daily rhythm of the village economy: orders, tax, wages, stock-take, the inn hearth, tool wear. */
import type { Good, SimCore, Villager } from './types';
import { DAY, dayOf, minuteOfDay } from './clock';
import { GOODS, consume, emptyStock, reserveOf } from './goods';
import { usesTools } from './villagers';
import { refreshWants } from './needs';

const BANKED: readonly Good[] = ['grain', 'bread', 'wood', 'ore', 'iron', 'tools'];

function catchUp(stock: number, reserve: number, room: number, unit: number): number {
  // Deadband: only chase the reserve once stock has slipped below 80 % of it.
  if (stock * 5 >= reserve * 4 || room <= 0) return 0;
  const want = Math.ceil((reserve - stock) / 2 / unit) * unit;
  return Math.min(room, want);
}

/** The Chief's morning orders: base quota plus a catch-up when village stock is well under its reserve. */
export function issueOrders(sim: SimCore, byChief: boolean): void {
  const S = sim.state, cfg = sim.config;
  const barn = S.places.barn.bin, forge = S.places.forge.bin;
  if (byChief) {
    const q = cfg.quotas, m = cfg.quotaMax, r = cfg.reserve;
    S.quotas.bread = q.bread + catchUp(barn.bread, reserveOf(S, cfg, 'bread'), m.bread - q.bread, cfg.bakeBread);
    S.quotas.wood = q.wood + catchUp(barn.wood, r.wood, m.wood - q.wood, 1);
    S.quotas.ore = q.ore + catchUp(barn.ore + forge.ore, r.ore, m.ore - q.ore, 1);
    S.quotas.iron = q.iron + catchUp(barn.iron + Math.max(0, forge.iron - cfg.forgeIronKeep), r.iron, m.iron - q.iron, 1);
    S.quotas.tools = q.tools + catchUp(barn.tools + forge.tools, r.tools, m.tools - q.tools, 1);
    S.stats.ordersByChief++;
  } else {
    S.stats.ordersAuto++; // rule 2: yesterday's quotas stand
  }
  S.ordersDay = dayOf(S.minute);
  sim.emit({ type: 'ordersIssued', day: S.ordersDay, byChief });
}

/** Stock-take: everything in the barn above the 3-day reserve is banked as surplus. */
export function bankSurplus(sim: SimCore, byScribe: boolean): void {
  const S = sim.state, barn = S.places.barn.bin;
  for (let i = 0; i < BANKED.length; i++) {
    const g = BANKED[i];
    const extra = barn[g] - reserveOf(S, sim.config, g);
    if (extra > 0) {
      barn[g] -= extra;
      S.surplus[g] += extra;
    }
  }
  S.bankedDay = dayOf(S.minute);
  if (byScribe) S.stats.bankedByScribe++;
  else S.stats.bankedAuto++;
  sim.emit({ type: 'surplusBanked', day: S.bankedDay, byScribe });
  sim.emit({ type: 'stockChanged' });
}

/**
 * Head tax for the day (plan §3.5a): follows the treasury, and goes one step higher while the
 * treasury cannot cover the wages it already owes plus today's wage bill.
 */
export function setTax(sim: SimCore): void {
  const S = sim.state, cfg = sim.config;
  let idx = S.treasury < cfg.taxLowTreasury ? 0 : S.treasury <= cfg.taxHighTreasury ? 1 : 2;
  let owed = 0;
  for (let i = 0; i < S.villagers.length; i++) owed += S.villagers[i].owedWages;
  if (owed > 0 && S.treasury < owed + S.villagers.length * cfg.wage) idx = Math.max(0, idx - 1);
  S.taxRate = cfg.taxRates[idx];
  // A decree from the Chief's seat overrides the treasury rule.
  if (S.office.taxOverride >= 0) S.taxRate = Math.max(0, Math.min(cfg.taxDecreeMax, S.office.taxOverride));
}

function settleWage(sim: SimCore, w: Villager, day: number): boolean {
  const S = sim.state, cfg = sim.config;
  const fresh = w.paidDay < day ? cfg.wage : 0;
  const due = fresh + w.owedWages;
  if (due <= 0) return false;
  const pay = Math.min(due, S.treasury);
  S.treasury -= pay;
  w.coin += pay;
  w.owedWages = due - pay;
  w.paidDay = day;
  if (pay <= 0) return false;
  S.stats.wagesPaid += pay;
  if (w.taxDay < day) {
    // Head tax is due once per wage-day actually paid (arrears included).
    // The Chief never taxes the bread out of a mouth: two loaves' worth of coin is left alone.
    const spare = Math.max(0, w.coin - 2 * cfg.breadPrice);
    const tax = Math.min(S.taxRate * Math.max(1, Math.floor(pay / cfg.wage)), spare);
    w.coin -= tax;
    S.treasury += tax;
    w.taxDay = day;
    S.stats.taxCollected += tax;
  }
  return true;
}

/** While the Scribe sits at the wage table, everyone present at the Inn is paid (and taxed). */
export function tickWages(sim: SimCore): void {
  const S = sim.state;
  let scribe: Villager | null = null;
  for (let i = 0; i < S.villagers.length; i++) {
    const v = S.villagers[i];
    if (v.role === 'scribe' && v.action === 'paywages' && v.at === 'inn' && v.koMinutes === 0) scribe = v;
  }
  if (!scribe) return;
  const day = dayOf(S.minute);
  let any = false;
  for (let i = 0; i < S.villagers.length; i++) {
    const w = S.villagers[i];
    if (w.at !== 'inn' || w.travel) continue;
    if (settleWage(sim, w, day)) any = true;
  }
  if (any && S.wagesDay !== day) {
    S.wagesDay = day;
    sim.emit({ type: 'wagesPaid', day });
  }
}

/** Rule 3: whoever missed the wage table has today's wage put on the tab. */
export function accrueWages(sim: SimCore): void {
  const S = sim.state, day = dayOf(S.minute);
  for (let i = 0; i < S.villagers.length; i++) {
    const w = S.villagers[i];
    if (w.paidDay < day) {
      w.owedWages += sim.config.wage;
      w.paidDay = day;
    }
  }
}

function burnHearth(sim: SimCore): void {
  const S = sim.state, inn = S.places.inn.bin;
  const n = Math.min(sim.config.hearthWood, inn.wood);
  if (n > 0) {
    inn.wood -= n;
    consume(S, 'wood', n);
  }
}

function startDay(sim: SimCore): void {
  const S = sim.state, cfg = sim.config;
  for (let i = 0; i < S.villagers.length; i++) {
    const v = S.villagers[i];
    if (usesTools(v.role) && v.hasTool && v.workedToday) {
      if (++v.toolWear >= cfg.toolLifeDays) {
        v.hasTool = false; // worn out (it was booked as consumed when issued)
        v.toolWear = 0;
      }
    }
    v.workedToday = false;
    v.productiveToday = 0;
    v.flags = 0;
    v.flagsDay = dayOf(S.minute);
  }
  S.today = { produced: emptyStock(), consumed: emptyStock() };
  sim.emit({ type: 'dayStarted', day: dayOf(S.minute) });
}

/** Clock-driven village events. Called once per sim-minute before the villagers move. */
export function tickEconomy(sim: SimCore): void {
  const S = sim.state, cfg = sim.config;
  const mod = minuteOfDay(S.minute), day = dayOf(S.minute);
  if (mod === 0) startDay(sim);
  if (mod === cfg.taxAt) setTax(sim);
  if (mod === cfg.ordersAutoAt && S.ordersDay !== day) issueOrders(sim, false);
  if (mod === cfg.bankFallbackAt && S.bankedDay !== day) bankSurplus(sim, false);
  if (mod === cfg.hearthAt) burnHearth(sim);
  if (mod === cfg.wageAccrueAt) accrueWages(sim);
  if (mod % 60 === 0) refreshWants(sim);
  tickWages(sim);
}

export const MINUTES_PER_DAY = DAY;
export const ALL_GOODS = GOODS;
