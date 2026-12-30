/**
 * The only doors in or out of a settlement (plan §6.2 - §6.4).
 *
 * A standalone village never calls these, so its books are exactly what they always were. In a
 * realm, the world ledger (`world/ledger.ts`) is the only caller: every coin that crosses a town
 * line is counted in `audit.coinNet`, every good in `audit.tradeIn` / `audit.tradeOut`, and the
 * two local identities keep holding:
 *
 *   coinTotal(state) === coinExpected + audit.coinNet
 *   auditGoods(state) is all zeros
 */
import type { Good, Modifiers, Purse, SimCore } from './types';
import { GOODS, reserveOf } from './goods';

function whole(n: number): number {
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
}

/** Treasury -> outside. Clamped to what the treasury holds; returns what actually left. */
export function coinOut(sim: SimCore, amount: number, _reason: string): number {
  const S = sim.state;
  const n = Math.min(whole(amount), Math.max(0, S.treasury));
  if (n <= 0) return 0;
  S.treasury -= n;
  S.audit.coinNet -= n;
  return n;
}

/** Outside -> treasury. */
export function coinIn(sim: SimCore, amount: number, _reason: string): number {
  const S = sim.state;
  const n = whole(amount);
  if (n <= 0) return 0;
  S.treasury += n;
  S.audit.coinNet += n;
  return n;
}

/**
 * How much of a good the settlement can sell: its banked surplus, plus whatever the barn holds
 * above its reserve right now (stock the next stock-take would bank anyway). The reserve itself
 * is never for sale.
 */
export function tradeAvailable(sim: SimCore, good: Good): number {
  const S = sim.state;
  return Math.max(0, S.surplus[good]) + Math.max(0, S.places.barn.bin[good] - reserveOf(S, sim.config, good));
}

/**
 * Goods -> outside. Drawn from the banked surplus first, then from barn stock above the reserve.
 * Returns what actually left (never more than `tradeAvailable`).
 */
export function tradeOut(sim: SimCore, good: Good, qty: number): number {
  const S = sim.state, barn = S.places.barn.bin;
  let want = whole(qty);
  const fromSurplus = Math.min(want, Math.max(0, S.surplus[good]));
  S.surplus[good] -= fromSurplus;
  want -= fromSurplus;
  const fromBarn = Math.min(want, Math.max(0, barn[good] - reserveOf(S, sim.config, good)));
  barn[good] -= fromBarn;
  const n = fromSurplus + fromBarn;
  if (n <= 0) return 0;
  S.audit.tradeOut[good] += n;
  sim.emit({ type: 'stockChanged' });
  return n;
}

/** Outside -> the barn. */
export function tradeIn(sim: SimCore, good: Good, qty: number): number {
  const S = sim.state;
  const n = whole(qty);
  if (n <= 0) return 0;
  S.places.barn.bin[good] += n;
  S.audit.tradeIn[good] += n;
  sim.emit({ type: 'stockChanged' });
  return n;
}

/**
 * Un-bank: any store that has slipped under its reserve is topped up from the banked surplus.
 * A standalone village banks for good; a town in a realm lives off what it banked before it
 * buys from a neighbour. Goods only change shelf, so the audit is untouched. Returns units moved.
 */
export function releaseSurplus(sim: SimCore): number {
  const S = sim.state, barn = S.places.barn.bin;
  let moved = 0;
  for (let i = 0; i < GOODS.length; i++) {
    const g = GOODS[i];
    const n = Math.min(Math.max(0, S.surplus[g]), Math.max(0, reserveOf(S, sim.config, g) - barn[g]));
    if (n <= 0) continue;
    S.surplus[g] -= n;
    barn[g] += n;
    moved += n;
  }
  if (moved > 0) sim.emit({ type: 'stockChanged' });
  return moved;
}

export function emptyPurse(): Purse {
  return { coin: 0, loot: { ore: 0, shards: 0, cores: 0 }, xp: 0, skills: [false, false, false], swordTier: 0, kills: 0 };
}

/**
 * The player walks out of the settlement: coin, monster drops, martial progress and the tempered
 * sword go with them. The coin is a `coinOut` in the books (`audit.coinNet` falls by it). The
 * job, anything carried for the village, standing, heat and a cell stay behind.
 */
export function playerLeave(sim: SimCore): Purse {
  const S = sim.state, P = S.player;
  const purse: Purse = {
    coin: P.coin,
    loot: { ore: P.loot.ore, shards: P.loot.shards, cores: P.loot.cores },
    xp: P.xp,
    skills: P.skills.slice(),
    swordTier: P.swordTier,
    kills: P.kills,
  };
  S.audit.coinNet -= P.coin;
  P.coin = 0;
  P.loot = { ore: 0, shards: 0, cores: 0 };
  P.xp = 0;
  P.skills = P.skills.map(() => false);
  P.swordTier = 0;
  P.kills = 0;
  // Nobody is on the job any more (the wage already earned stays owed).
  P.job = null;
  P.work = null;
  P.patrolNext = 0;
  return purse;
}

/** The player walks in: the purse is a `coinIn` in the books. */
export function playerEnter(sim: SimCore, purse: Purse): void {
  const S = sim.state, P = S.player;
  const coin = whole(purse.coin);
  P.coin += coin;
  S.audit.coinNet += coin;
  P.loot.ore += whole(purse.loot.ore);
  P.loot.shards += whole(purse.loot.shards);
  P.loot.cores += whole(purse.loot.cores);
  P.xp += whole(purse.xp);
  P.kills += whole(purse.kills);
  P.swordTier = Math.max(P.swordTier, whole(purse.swordTier));
  for (let i = 0; i < P.skills.length; i++) P.skills[i] = P.skills[i] || !!purse.skills[i];
}

/** Realm pressure (Famine, Feast). Missing fields keep their value; `{}` changes nothing. */
export function setModifiers(sim: SimCore, m: Partial<Modifiers>): void {
  const M = sim.state.modifiers;
  if (m.harvestMult !== undefined && Number.isFinite(m.harvestMult)) M.harvestMult = Math.max(0, m.harvestMult);
  if (m.reserveMult !== undefined && Number.isFinite(m.reserveMult)) M.reserveMult = Math.max(0, m.reserveMult);
}
