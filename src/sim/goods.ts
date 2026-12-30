/** Stock arithmetic + the audit that proves no good and no coin is ever conjured. */
import type { Good, SimConfig, Stock, VillageState } from './types';

export const GOODS: readonly Good[] = ['grain', 'bread', 'wood', 'ore', 'iron', 'tools', 'shards'];

export function emptyStock(): Stock {
  return { grain: 0, bread: 0, wood: 0, ore: 0, iron: 0, tools: 0, shards: 0 };
}

export function cloneStock(s: Stock): Stock {
  return { grain: s.grain, bread: s.bread, wood: s.wood, ore: s.ore, iron: s.iron, tools: s.tools, shards: s.shards };
}

export function stockTotal(s: Stock): number {
  return s.grain + s.bread + s.wood + s.ore + s.iron + s.tools + s.shards;
}

/** A recipe made `qty` of `good`. */
export function produce(S: VillageState, good: Good, qty: number): void {
  S.audit.produced[good] += qty;
  S.today.produced[good] += qty;
}

/** `qty` of `good` was used up (eaten, burned, smelted, worn out). */
export function consume(S: VillageState, good: Good, qty: number): void {
  S.audit.consumed[good] += qty;
  S.today.consumed[good] += qty;
}

/** Everything that physically exists: bins, carried loads, pantries, banked surplus, the player's pack. */
export function totalGoods(S: VillageState): Stock {
  const t = cloneStock(S.surplus);
  for (const key in S.places) {
    const bin = S.places[key].bin;
    for (let i = 0; i < GOODS.length; i++) t[GOODS[i]] += bin[GOODS[i]];
  }
  for (let v = 0; v < S.villagers.length; v++) {
    const c = S.villagers[v].carry;
    for (let i = 0; i < GOODS.length; i++) t[GOODS[i]] += c[GOODS[i]];
    t.bread += S.villagers[v].pantryBread;
  }
  for (let i = 0; i < GOODS.length; i++) t[GOODS[i]] += S.player.carry[GOODS[i]];
  return t;
}

/** Goods in circulation (bins + carried + pantries + player), i.e. everything except banked surplus. */
export function circulatingGoods(S: VillageState): Stock {
  const t = totalGoods(S);
  for (let i = 0; i < GOODS.length; i++) t[GOODS[i]] -= S.surplus[GOODS[i]];
  return t;
}

/**
 * Per good: what exists minus what the books say should exist
 * (`initial + produced + imported - consumed - stolen + tradeIn - tradeOut`). All zeros when the
 * settlement is honest.
 */
export function auditGoods(S: VillageState): Stock {
  const t = totalGoods(S);
  const a = S.audit;
  for (let i = 0; i < GOODS.length; i++) {
    const g = GOODS[i];
    t[g] -= a.initial[g] + a.produced[g] + a.imported[g] - a.consumed[g] - a.stolen[g] + a.tradeIn[g] - a.tradeOut[g];
  }
  return t;
}

export function goodsBalanced(S: VillageState): boolean {
  const d = auditGoods(S);
  for (let i = 0; i < GOODS.length; i++) if (d[GOODS[i]] !== 0) return false;
  return true;
}

export function walletsTotal(S: VillageState): number {
  let n = 0;
  for (let i = 0; i < S.villagers.length; i++) n += S.villagers[i].coin;
  return n;
}

/**
 * treasury + every wallet + the player's purse. Equals `coinExpected + audit.coinNet`: constant for
 * a standalone village, and moved only by `coinIn` / `coinOut` for a settlement in a realm.
 */
export function coinTotal(S: VillageState): number {
  return S.treasury + walletsTotal(S) + S.player.coin;
}

/** True when any bin, load or purse has gone negative (must never happen). */
export function anyNegative(S: VillageState): boolean {
  if (S.treasury < 0 || S.player.coin < 0) return true;
  for (const key in S.places) {
    const bin = S.places[key].bin;
    for (let i = 0; i < GOODS.length; i++) if (bin[GOODS[i]] < 0) return true;
  }
  for (let v = 0; v < S.villagers.length; v++) {
    const p = S.villagers[v];
    if (p.coin < 0 || p.pantryBread < 0 || p.owedWages < 0) return true;
    for (let i = 0; i < GOODS.length; i++) if (p.carry[GOODS[i]] < 0) return true;
  }
  for (let i = 0; i < GOODS.length; i++) if (S.surplus[GOODS[i]] < 0 || S.player.carry[GOODS[i]] < 0) return true;
  return false;
}

/** Grain one harvested plot gives, under the realm's `harvestMult` (exactly `harvestYield` with none). */
export function harvestYieldOf(S: VillageState, cfg: SimConfig): number {
  const m = S.modifiers.harvestMult;
  return m === 1 ? cfg.harvestYield : Math.max(0, Math.round(cfg.harvestYield * m));
}

/**
 * What the barn keeps back of a good. The realm's `reserveMult` (Famine) raises the grain and
 * bread reserves; with no modifier this is exactly `config.reserve`.
 */
export function reserveOf(S: VillageState, cfg: SimConfig, good: Good): number {
  const base = cfg.reserve[good];
  const m = S.modifiers.reserveMult;
  if (m === 1 || (good !== 'grain' && good !== 'bread')) return base;
  return Math.max(0, Math.round(base * m));
}
