/**
 * The realm's books (plan §6.4).
 *
 * `worldTransfer` is the only function that moves coin between a town's treasury, a caravan's
 * purse, the contract escrow and a camp's stash; `moveGoods` is the only one that moves traded
 * goods between a town's stores, a caravan's cargo, a stash and the player's pack; `movePlayer`
 * is the only one that carries the player's purse across a border. Whole units, clamped to what
 * the source holds, and each returns what actually moved. So two identities always hold:
 *
 *   coin:   sum over towns of audit.coinNet + caravan purses + escrow + stashes === 0
 *   goods:  per good, sum over towns of (tradeOut - tradeIn) === cargo + stashes + player pack
 *
 * together with every town's own two (`coinTotal === coinExpected + coinNet`, `auditGoods` zero).
 */
import { GOODS, anyNegative, auditGoods, coinTotal, emptyStock } from '../goods';
import type { Good, Purse, Stock } from '../types';
import type { WorldCore } from './core';
import type { Camp, Caravan, CoinBucket, GoodsBucket, SettlementId, WorldAudit } from './types';

function whole(n: number): number {
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
}

export function caravanById(core: WorldCore, id: number): Caravan | null {
  const list = core.state.caravans;
  for (let i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
  return null;
}

export function campById(core: WorldCore, id: number): Camp | null {
  const list = core.state.camps;
  for (let i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
  return null;
}

export const treasuryOf = (s: SettlementId): CoinBucket => ({ k: 'treasury', s });
export const purseOf = (c: number): CoinBucket => ({ k: 'purse', c });
export const townOf = (s: SettlementId): GoodsBucket => ({ k: 'town', s });
export const cargoOf = (c: number): GoodsBucket => ({ k: 'cargo', c });

/** Coin a bucket holds (0 for a bucket that does not exist). */
export function coinIn(core: WorldCore, b: CoinBucket): number {
  switch (b.k) {
    case 'treasury': return core.sims[b.s] ? Math.max(0, core.sims[b.s].state.treasury) : 0;
    case 'purse': { const c = caravanById(core, b.c); return c ? c.purse : 0; }
    case 'escrow': return core.state.escrow;
    case 'stash': { const camp = campById(core, b.camp); return camp ? camp.stash.coin : 0; }
  }
}

function coinExists(core: WorldCore, b: CoinBucket): boolean {
  switch (b.k) {
    case 'treasury': return !!core.sims[b.s];
    case 'purse': return !!caravanById(core, b.c);
    case 'escrow': return true;
    case 'stash': return !!campById(core, b.camp);
  }
}

/**
 * Move coin between two world buckets. Integer, clamped to what `from` holds; returns the amount
 * that moved. THE ONLY function that changes `audit.coinNet` through a treasury, a caravan
 * purse, the escrow or a stash.
 */
export function worldTransfer(core: WorldCore, from: CoinBucket, to: CoinBucket, amount: number, reason: string): number {
  if (!coinExists(core, from) || !coinExists(core, to)) return 0;
  const n = Math.min(whole(amount), coinIn(core, from));
  if (n <= 0) return 0;
  switch (from.k) {
    case 'treasury': core.sims[from.s].coinOut(n, reason); break;
    case 'purse': caravanById(core, from.c)!.purse -= n; break;
    case 'escrow': core.state.escrow -= n; break;
    case 'stash': campById(core, from.camp)!.stash.coin -= n; break;
  }
  switch (to.k) {
    case 'treasury': core.sims[to.s].coinIn(n, reason); break;
    case 'purse': caravanById(core, to.c)!.purse += n; break;
    case 'escrow': core.state.escrow += n; break;
    case 'stash': campById(core, to.camp)!.stash.coin += n; break;
  }
  core.state.stats.coinMoved += n;
  return n;
}

/** How much of a good a bucket can give up (a town: only what is above its reserve). */
export function goodsIn(core: WorldCore, b: GoodsBucket, good: Good): number {
  switch (b.k) {
    case 'town': return core.sims[b.s] ? core.sims[b.s].tradeAvailable(good) : 0;
    case 'cargo': { const c = caravanById(core, b.c); return c ? c.cargo[good] : 0; }
    case 'stash': { const camp = campById(core, b.camp); return camp ? camp.stash.goods[good] : 0; }
    case 'pack': return core.state.player.pack[good];
  }
}

function goodsExists(core: WorldCore, b: GoodsBucket): boolean {
  switch (b.k) {
    case 'town': return !!core.sims[b.s];
    case 'cargo': return !!caravanById(core, b.c);
    case 'stash': return !!campById(core, b.camp);
    case 'pack': return true;
  }
}

/**
 * Move goods between two world buckets: a town's stores (out through `tradeOut`, in through
 * `tradeIn`), a caravan's cargo, a camp's stash, the player's pack. Clamped; returns what moved.
 */
export function moveGoods(core: WorldCore, from: GoodsBucket, to: GoodsBucket, good: Good, qty: number, _reason: string): number {
  if (!goodsExists(core, from) || !goodsExists(core, to)) return 0;
  let n = Math.min(whole(qty), goodsIn(core, from, good));
  if (n <= 0) return 0;
  switch (from.k) {
    case 'town': n = core.sims[from.s].tradeOut(good, n); break;
    case 'cargo': caravanById(core, from.c)!.cargo[good] -= n; break;
    case 'stash': campById(core, from.camp)!.stash.goods[good] -= n; break;
    case 'pack': core.state.player.pack[good] -= n; break;
  }
  if (n <= 0) return 0;
  switch (to.k) {
    case 'town': core.sims[to.s].tradeIn(good, n); break;
    case 'cargo': caravanById(core, to.c)!.cargo[good] += n; break;
    case 'stash': campById(core, to.camp)!.stash.goods[good] += n; break;
    case 'pack': core.state.player.pack[good] += n; break;
  }
  return n;
}

/**
 * The player crosses a border: coin, loot and martial progress leave one town's books and enter
 * the other's. Returns the purse that moved.
 */
export function movePlayer(core: WorldCore, from: SettlementId, to: SettlementId): Purse {
  const purse = core.sims[from].playerLeave();
  core.sims[to].playerEnter(purse);
  core.state.player.settlement = to;
  core.state.stats.playerCrossings++;
  return purse;
}

/** Both world identities, and every town's own two. */
export function worldAudit(core: WorldCore): WorldAudit {
  const S = core.state;
  let w0 = 0, towns = 0, net = 0, purses = 0, stashes = 0;
  let negative = S.escrow < 0;
  const out = emptyStock(), cargo = emptyStock(), stash = emptyStock(), pack = emptyStock(), drift = emptyStock();
  const local: WorldAudit['local'] = [];
  let localOk = true;
  for (let i = 0; i < core.sims.length; i++) {
    const sim = core.sims[i], st = sim.state;
    const total = coinTotal(st);
    w0 += sim.coinExpected;
    towns += total;
    net += st.audit.coinNet;
    const coinOk = total === sim.coinExpected + st.audit.coinNet;
    const ag = auditGoods(st);
    let goodsOk = true;
    for (let g = 0; g < GOODS.length; g++) {
      if (ag[GOODS[g]] !== 0) goodsOk = false;
      out[GOODS[g]] += st.audit.tradeOut[GOODS[g]] - st.audit.tradeIn[GOODS[g]];
    }
    if (anyNegative(st)) negative = true;
    if (!coinOk || !goodsOk) localOk = false;
    local.push({ id: i, coinOk, goodsOk });
  }
  for (let i = 0; i < S.caravans.length; i++) {
    const c = S.caravans[i];
    purses += c.purse;
    if (c.purse < 0) negative = true;
    addInto(cargo, c.cargo);
    if (hasNegative(c.cargo)) negative = true;
  }
  for (let i = 0; i < S.camps.length; i++) {
    stashes += S.camps[i].stash.coin;
    if (S.camps[i].stash.coin < 0 || hasNegative(S.camps[i].stash.goods)) negative = true;
    addInto(stash, S.camps[i].stash.goods);
  }
  addInto(pack, S.player.pack);
  if (hasNegative(S.player.pack)) negative = true;
  let goodsOk = true;
  for (let g = 0; g < GOODS.length; g++) {
    const k = GOODS[g];
    drift[k] = out[k] - (cargo[k] + stash[k] + pack[k]);
    if (drift[k] !== 0) goodsOk = false;
  }
  const coinDrift = net + purses + S.escrow + stashes;
  return {
    w0,
    coinTotal: towns + purses + S.escrow + stashes,
    coin: { towns, net, purses, escrow: S.escrow, stashes },
    coinDrift,
    goodsDrift: drift,
    goods: { out, cargo, stashes: stash, pack },
    local,
    negative,
    balanced: coinDrift === 0 && goodsOk && localOk && !negative,
  };
}

function addInto(into: Stock, from: Stock): void {
  for (let g = 0; g < GOODS.length; g++) into[GOODS[g]] += from[GOODS[g]];
}

function hasNegative(s: Stock): boolean {
  for (let g = 0; g < GOODS.length; g++) if (s[GOODS[g]] < 0) return true;
  return false;
}
