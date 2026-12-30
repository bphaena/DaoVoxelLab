/**
 * Posted prices (plan §6.6).
 *
 *   price_s(g) = clamp(round(base_g x reserve_s(g) / max(1, stock_s(g))), floor_g, cap_g)
 *
 * `stock` is what the town's stores hold: the barn plus the banked surplus. Scarce goods are
 * dear, glut goods are cheap, so the same lot of grain is worth more in a town that cannot grow
 * it. Prices are whole coins per unit, trade is in lots (one cargo slot each), and each town
 * re-posts its prices at its evening stock-take.
 */
import type { VillageSim } from '../index';
import { reserveOf } from '../goods';
import type { Good } from '../types';
import type { WorldCore } from './core';
import type { Prices, SettlementId, TradeConfig, TradeGood } from './types';

export const TRADE_GOODS: readonly TradeGood[] = ['grain', 'bread', 'wood', 'ore', 'iron', 'tools'];

export function isTradeGood(g: Good): g is TradeGood {
  return g !== 'shards';
}

export function zeroPrices(): Prices {
  return { grain: 0, bread: 0, wood: 0, ore: 0, iron: 0, tools: 0 };
}

export function defaultTradeConfig(): TradeConfig {
  return {
    base: { grain: 1, bread: 2, wood: 1, ore: 2, iron: 5, tools: 12 },
    lot: { grain: 12, bread: 12, wood: 12, ore: 12, iron: 4, tools: 2 },
    // A glut sells at half the base price (never under 1 coin), metal at a fifth to a quarter: a
    // mining town piles it up. A dearth costs three times the base.
    floor: { grain: 1, bread: 1, wood: 1, ore: 1, iron: 1, tools: 3 },
    cap: { grain: 3, bread: 6, wood: 3, ore: 6, iron: 15, tools: 36 },
    classes: {
      cart: { slots: 8, speed: 2, float: 60 },
      peddler: { slots: 3, speed: 2.4, float: 24 },
      courier: { slots: 1, speed: 3.2, float: 0 },
    },
    loadAt: 345, // 05:45: loaded and through the gate at first light
    loadMin: 30,
    tradeMin: 45,
    unloadMin: 30,
    minLots: 3,
    shortFactor: 1.5,
    minMarginPct: 40,
    floorMult: 1.75,
    maxBlockedMin: 120,
    legSlackMin: 45,
    maxTripMin: 960,
    tariffPct: 5,
    peddlerRestDays: 1,
    courierRestMin: 20,
  };
}

/** What a town's stores hold of a good: the barn plus the banked surplus. */
export function storeStock(sim: VillageSim, g: TradeGood): number {
  return sim.state.places.barn.bin[g] + sim.state.surplus[g];
}

export function storeReserve(sim: VillageSim, g: TradeGood): number {
  return reserveOf(sim.state, sim.config, g);
}

/** The price formula for one good at a given stock level. */
export function priceFor(tc: TradeConfig, g: TradeGood, reserve: number, stock: number): number {
  const raw = Math.round((tc.base[g] * reserve) / Math.max(1, stock));
  return Math.max(tc.floor[g], Math.min(tc.cap[g], raw));
}

/** What the town would post right now (the posted price only moves at the stock-take). */
export function livePrice(core: WorldCore, s: SettlementId, g: TradeGood, stockDelta = 0): number {
  const sim = core.sims[s];
  return priceFor(core.state.trade, g, storeReserve(sim, g), storeStock(sim, g) + stockDelta);
}

export function computePrices(core: WorldCore, s: SettlementId): Prices {
  const out = zeroPrices();
  for (let i = 0; i < TRADE_GOODS.length; i++) out[TRADE_GOODS[i]] = livePrice(core, s, TRADE_GOODS[i]);
  return out;
}

/** Post today's prices (called when the town's stock-take has just happened). */
export function refreshPrices(core: WorldCore, s: SettlementId, day: number): void {
  const rec = core.state.settlements[s];
  rec.prices = computePrices(core, s);
  rec.pricedDay = day;
  for (let i = 0; i < TRADE_GOODS.length; i++) rec.priceSum[TRADE_GOODS[i]] += rec.prices[TRADE_GOODS[i]];
  rec.priceDays++;
}

/** Coin value of `lots` lots of a good at a per-unit price. */
export function lotValue(tc: TradeConfig, g: TradeGood, price: number, lots = 1): number {
  return tc.lot[g] * price * lots;
}
