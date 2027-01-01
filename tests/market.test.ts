/**
 * The counters (M1 plan §11.2, §11.3, §11.6): Inn, Forge and Market, in both towns.
 *
 * Every buy, sale and fee is a composition of the ledger's own primitives, so the three
 * identities (coin, goods, items) are recomputed from raw state after every operation here
 * (`expectHonest`). The last suite lets a scripted trader loose on the realm for 100 days on two
 * seeds and holds the books, the reserves and the treasury floors to their promises every day.
 */
import { describe, expect, it } from 'vitest';
import { DAY, PLAYER, TREASURY, inRect, rectsOverlap, reserveOf } from '../src/sim';
import type { Good, RectXZ } from '../src/sim';
import {
  ASK_MARKUP, COUNTERS, ITEM_KEYS, LOOKS, LOOK_IDS, MARKET_HOURS, MARKET_PREFAB, PRIMARY, RECIPES, SECONDARY, STARTER_KIT, TOWN_INPUTS, TRADE_GOODS, askOf,
  bagSlot, createWorldSim, defaultTradeConfig, defaultWorldSpec, freePack, isMelee, knownRobber, tierIndex, vendorOpen,
} from '../src/sim/world';
import type { Contract, CounterKind, GoodsQuote, ItemKey, SlotRef, TradeGood, WorldCore, WorldEvent, WorldSim, WorldSpec } from '../src/sim/world';
import {
  CRAFT_ROW, EMERALD_CARAVAN_YARD, EMERALD_MARKET, FARM_LANE, FIELD_TRACK, QUARRY, SOUTH_ROAD, WOODS, WOOD_LANE, emeraldHollowLayout,
} from '../src/sim/layouts/emeraldHollow';
import { redstoneGorgeLayout } from '../src/sim/layouts/redstoneGorge';
import { ask, bid, counterRefusal, nearestVendor, packCap, spareCoin, vendorOf, vendorsOf } from '../src/sim/world/market';
import { BlockId } from '../src/voxel/blocks';
import { WEARABLES } from '../src/voxel/entities/catalog';
import { GROUND_Y } from '../src/voxel/TownGenerator';
import { buildRealm } from './helpers/realmWorld';
import { expectBounded, expectHonest } from './worldChecks';

const EMERALD = 0, REDSTONE = 1;
const TOWNS = ['Emerald Hollow', 'Redstone Gorge'];
const QUIET: WorldSpec['rules'] = { macro: { auto: false }, threats: { ambushPct: { bandits: 0, cultists: 0, wolves: 0, boar: 0 } } };
const COUNTER_KINDS: CounterKind[] = ['inn', 'forge', 'market'];
/** Every piece a forge makes from raw stock. */
const MADE: ItemKey[] = ITEM_KEYS.filter((k) => !!RECIPES[k]);

function realm(seed: number, rules?: WorldSpec['rules']): WorldSim {
  const spec = defaultWorldSpec();
  if (rules) spec.rules = rules;
  return createWorldSim({ seed, spec });
}

function coreOf(w: WorldSim): WorldCore {
  return { state: w.state, sims: w.settlements.map((s) => s.sim), specs: w.settlements.map((s) => s.spec), emit: () => {} };
}

function standIn(w: WorldSim, s: number): void {
  const gate = w.settlement(s).sim.layout.gateRoad;
  expect(w.setPlayerPos(gate.x, gate.z)).toBe(s);
}

/** The town the player stands in. */
const here = (w: WorldSim) => w.settlement(w.state.player.settlement).sim;
const coin = (w: WorldSim): number => here(w).state.player.coin;
const treasury = (w: WorldSim, s = w.state.player.settlement): number => w.settlement(s).sim.state.treasury;
const barn = (w: WorldSim, g: Good, s = w.state.player.settlement): number => w.settlement(s).sim.state.places.barn.bin[g];
const reserve = (w: WorldSim, g: Good, s = w.state.player.settlement): number => {
  const sim = w.settlement(s).sim;
  return reserveOf(sim.state, sim.config, g);
};

/**
 * Coin for the player out of the townsfolk's own purses (the chest only if they run dry): nothing
 * is minted, and the treasury keeps its distance from its floor.
 */
function pay(w: WorldSim, amount: number): void {
  const sim = here(w);
  let due = amount;
  for (const v of sim.state.villagers) {
    if (due <= 0) break;
    due -= sim.transfer(v.id, PLAYER, Math.min(due, v.coin), 'test gift');
  }
  if (due > 0) expect(sim.transfer(TREASURY, PLAYER, due, 'test wage')).toBe(due);
}

/** A realm on day `day` at 10:00: the markets are open and the smiths are at their anvils. */
function morning(seed: number, day = 3, rules: WorldSpec['rules'] = QUIET): WorldSim {
  const w = realm(seed, rules);
  w.tick(day * DAY + 600 - w.state.minute);
  w.drainEvents();
  return w;
}

describe('market: the vendors table', () => {
  it('finds an Inn, a Forge and a Market in each town, from the town\'s own layout', () => {
    const w = realm(1);
    const rows = w.vendors();
    expect(rows.map((v) => `${v.settlement}:${v.kind}:${v.name}`)).toEqual([
      '0:inn:Drunken Crane Inn', '0:forge:Iron Crane Forge', '0:market:Hollow Market Stalls',
      '1:inn:Ember Kettle Inn', '1:forge:Great Redstone Forge', '1:market:Gorge Market Stalls',
    ]);
    const E = emeraldHollowLayout(), R = redstoneGorgeLayout();
    const at = (s: number, kind: CounterKind) => rows.find((v) => v.settlement === s && v.kind === kind)!.at;
    for (const [s, L] of [[EMERALD, E], [REDSTONE, R]] as const) {
      for (const kind of ['inn', 'forge'] as const) {
        const p = L.places.find((x) => x.id === kind)!;
        expect(at(s, kind)).toEqual({ x: p.x, z: p.z });
      }
      const stalls = L.extras!.find((x) => x.prefab.id === MARKET_PREFAB)!;
      expect(at(s, 'market')).toEqual({ x: stalls.x, z: stalls.z });
    }
    expect(at(EMERALD, 'market')).toEqual({ x: EMERALD_MARKET.x, z: EMERALD_MARKET.z });
    expect(at(REDSTONE, 'market')).toEqual({ x: 631, z: 155 });
    expect(vendorsOf(coreOf(w), 9)).toEqual([]);
  });

  it('each counter sells and buys what the plan says, and only traded goods', () => {
    expect(COUNTERS.inn).toEqual({ sells: ['bread'], buys: ['grain', 'bread'] });
    expect(COUNTERS.forge).toEqual({ sells: ['ore', 'iron', 'tools'], buys: ['ore', 'iron', 'wood'] });
    expect(COUNTERS.market.sells).toEqual(['grain', 'bread', 'wood', 'tools']);
    expect([...COUNTERS.market.buys]).toEqual([...TRADE_GOODS]);
    for (const v of realm(1).vendors()) {
      expect(v.sells).toEqual(COUNTERS[v.kind].sells);
      expect(v.buys).toEqual(COUNTERS[v.kind].buys);
      expect(v.meal).toBe(v.kind === 'inn');
      expect(v.smith).toBe(v.kind === 'forge');
      expect(v.looks).toBe(v.kind === 'market');
      expect(v.hours).toEqual(v.kind === 'market' ? { open: 360, close: 1200 } : null);
      for (const g of [...v.sells, ...v.buys]) expect(TRADE_GOODS).toContain(g);
    }
  });

  it('a town with no market stalls has no Market counter, and says so', () => {
    const spec = defaultWorldSpec();
    spec.settlements[EMERALD] = { ...spec.settlements[EMERALD], layout: { ...spec.settlements[EMERALD].layout, extras: [] } };
    const w = createWorldSim({ seed: 1, spec });
    w.tick(600 - w.state.minute);
    expect(vendorsOf(coreOf(w), EMERALD).map((v) => v.kind)).toEqual(['inn', 'forge']);
    expect(w.quoteBuy('market', 'grain', 1)).toMatchObject({ ok: false, reason: 'There is no market here', qty: 0, total: 0 });
    expect(w.quoteLook('bamboo_douli')).toMatchObject({ ok: false, reason: 'There is no market here' });
    expect(vendorOf(coreOf(w), REDSTONE, 'market')!.name).toBe('Gorge Market Stalls');
  });

  it('finds the counter the player is standing at', () => {
    const w = realm(1);
    const core = coreOf(w);
    expect(nearestVendor(core, 103, 107)!.name).toBe('Drunken Crane Inn');
    expect(nearestVendor(core, 101, 150, 6)!.name).toBe('Hollow Market Stalls');
    expect(nearestVendor(core, 128, 140, 6)).toBeNull();
    // Only the counters of the town the player is in.
    expect(nearestVendor(core, 642, 186)!.settlement).toBe(EMERALD);
    standIn(w, REDSTONE);
    expect(nearestVendor(core, 642, 186, 4)!.name).toBe('Great Redstone Forge');
  });

  it('the Market keeps hours, 06:00 to 20:00; the Inn and the Forge counter do not', () => {
    const w = realm(1);
    const core = coreOf(w);
    expect(MARKET_HOURS).toEqual({ open: 360, close: 1200 });
    expect(w.state.minute % DAY).toBe(330); // 05:30
    expect(counterRefusal(core, 'market')).toBe('The market is shut: it opens at 06:00');
    expect(counterRefusal(core, 'inn')).toBe('');
    expect(counterRefusal(core, 'forge')).toBe('');
    expect(w.quoteSell('market', 'grain', 1)).toMatchObject({ ok: false, reason: 'The market is shut: it opens at 06:00' });
    w.tick(29);
    expect(counterRefusal(core, 'market')).not.toBe('');
    w.tick(1);
    expect(counterRefusal(core, 'market')).toBe('');
    w.tick(1200 - 360 - 1);
    expect(counterRefusal(core, 'market')).toBe(''); // 19:59
    w.tick(1);
    expect(counterRefusal(core, 'market')).toBe('The market is shut: it opens at 06:00'); // 20:00
    const stalls = vendorOf(core, EMERALD, 'market')!, inn = vendorOf(core, EMERALD, 'inn')!;
    for (let m = 0; m < DAY; m += 30) {
      expect(vendorOpen(stalls, 5 * DAY + m), `market at ${m}`).toBe(m >= 360 && m < 1200);
      expect(vendorOpen(inn, 5 * DAY + m)).toBe(true);
    }
  });
});

describe('market: prices', () => {
  it('the ask is above the bid for every good at every price a town can post', () => {
    const tc = defaultTradeConfig();
    expect(ASK_MARKUP).toBe(0.25);
    for (const g of TRADE_GOODS) {
      for (let p = tc.floor[g]; p <= tc.cap[g]; p++) {
        expect(askOf(p), `${g} at ${p}`).toBe(p + Math.max(1, Math.ceil(p * 0.25)));
        expect(askOf(p), `${g} at ${p}`).toBeGreaterThan(p);
        expect(Number.isInteger(askOf(p))).toBe(true);
      }
    }
    expect([1, 2, 3, 4, 5, 8, 12, 15, 36].map(askOf)).toEqual([2, 3, 4, 5, 7, 10, 15, 19, 45]);
    expect(askOf(0)).toBe(0);
  });

  it('the bid is the posted price, in every town, every day', () => {
    const w = realm(7);
    const core = coreOf(w);
    for (let d = 0; d < 12; d++) {
      w.tick(DAY);
      for (const s of [EMERALD, REDSTONE]) {
        for (const g of TRADE_GOODS) {
          expect(bid(core, s, g)).toBe(w.state.settlements[s].prices[g]);
          expect(ask(core, s, g)).toBe(askOf(w.state.settlements[s].prices[g]));
          expect(ask(core, s, g)).toBeGreaterThan(bid(core, s, g));
        }
        expect(bid(core, s, 'shards')).toBe(0);
        expect(ask(core, s, 'shards')).toBe(0);
      }
    }
  });
});

describe('market: buying', () => {
  it('moves goods from the town to the pack and coin from the player to the treasury, at the ask', () => {
    const w = morning(1);
    pay(w, 60);
    const price = ask(coreOf(w), EMERALD, 'grain'), have = here(w).tradeAvailable('grain');
    expect(have).toBeGreaterThanOrEqual(10);
    const chest = treasury(w), purse = coin(w), out = here(w).state.audit.tradeOut.grain;
    const q = w.quoteBuy('market', 'grain', 10);
    expect(q).toEqual({
      ok: true, reason: '', note: '', side: 'buy', counter: 'market', settlement: EMERALD, good: 'grain', asked: 10, qty: 10, price, total: 10 * price,
    });
    // A quote changes nothing.
    expect(coin(w)).toBe(purse);
    expect(w.state.player.pack.grain).toBe(0);
    expect(w.buyGoods(q)).toEqual({ ok: true, reason: '', qty: 10, coin: 10 * price });
    expect(w.state.player.pack.grain).toBe(10);
    expect(coin(w)).toBe(purse - 10 * price);
    expect(treasury(w)).toBe(chest + 10 * price);
    expect(here(w).tradeAvailable('grain')).toBe(have - 10);
    expect(here(w).state.audit.tradeOut.grain).toBe(out + 10);
    expect(w.state.settlements[EMERALD].today.exports.grain).toBe(10);
    expect(w.state.settlements[EMERALD].total.earned).toBeGreaterThanOrEqual(10 * price);
    expectHonest(w, 'bought grain');
    expect(w.snapshot().balanced).toBe(true);
  });

  it('a counter sells only its own goods', () => {
    const w = morning(1);
    pay(w, 60);
    expect(w.quoteBuy('inn', 'grain', 1)).toMatchObject({ ok: false, reason: 'The inn does not sell that' });
    expect(w.quoteBuy('market', 'iron', 1)).toMatchObject({ ok: false, reason: 'The market does not sell that' });
    expect(w.quoteBuy('forge', 'bread', 1)).toMatchObject({ ok: false, reason: 'The forge does not sell that' });
    expect(w.quoteBuy('forge', 'shards', 1)).toMatchObject({ ok: false, reason: 'The forge does not sell that' });
    expect(w.quoteBuy('market', 'grain', 0)).toMatchObject({ ok: false, reason: 'Nothing to trade' });
    expect(w.quoteBuy('market', 'grain', -4)).toMatchObject({ ok: false, asked: 0 });
    expect(w.quoteBuy('market', 'grain', NaN)).toMatchObject({ ok: false, asked: 0 });
    expect(w.quoteBuy('bank' as CounterKind, 'grain', 1).ok).toBe(false);
    expect(w.quoteBuy('market', 'grain', 2.9)).toMatchObject({ ok: true, asked: 2, qty: 2 });
    expectHonest(w, 'refusals');
  });

  it('never takes a store below its reserve', () => {
    const w = morning(1, 10);
    pay(w, 50);
    for (const [counter, g] of [['market', 'grain'], ['market', 'wood'], ['forge', 'tools'], ['inn', 'bread']] as [CounterKind, TradeGood][]) {
      const have = here(w).tradeAvailable(g), price = ask(coreOf(w), EMERALD, g);
      const banked = here(w).state.surplus[g], shelf = barn(w, g);
      const q = w.quoteBuy(counter, g, 100000);
      // The carry cap, the purse or the reserve binds: never more than the town can spare.
      expect(q.qty).toBe(Math.min(have, packCap(coreOf(w)) - w.state.player.pack[g], Math.floor(coin(w) / price)));
      expect(q.qty).toBeLessThanOrEqual(have);
      if (q.ok) expect(w.buyGoods(q)).toMatchObject({ ok: true, qty: q.qty });
      expect(barn(w, g), `${g} barn`).toBeGreaterThanOrEqual(Math.min(shelf, reserve(w, g)));
      expect(here(w).state.surplus[g] + barn(w, g)).toBe(banked + shelf - q.qty);
      expectHonest(w, `bought ${g}`);
    }
    // A store at its reserve sells nothing, whatever is offered.
    expect(here(w).tradeAvailable('iron')).toBe(0);
    pay(w, 40);
    expect(w.quoteBuy('forge', 'iron', 1)).toMatchObject({ ok: false, reason: 'The iron store is at its reserve', qty: 0, total: 0 });
    standIn(w, REDSTONE);
    expect(here(w).tradeAvailable('grain')).toBe(0);
    pay(w, 20);
    expect(w.quoteBuy('market', 'grain', 5)).toMatchObject({ ok: false, reason: 'The granary is at its reserve' });
    const before = barn(w, 'grain');
    expect(w.buyGoods({ ...w.quoteBuy('market', 'grain', 5), ok: true, qty: 5 })).toMatchObject({ ok: false, reason: 'The granary is at its reserve' });
    expect(barn(w, 'grain')).toBe(before);
    expectHonest(w, 'reserve refusals');
  });

  it('sells what is above the reserve and says how much that is', () => {
    const w = morning(1, 10);
    standIn(w, REDSTONE);
    pay(w, 100);
    const have = here(w).tradeAvailable('iron');
    expect(have).toBeGreaterThan(0);
    expect(have).toBeLessThan(20);
    const q = w.quoteBuy('forge', 'iron', 20);
    expect(q).toMatchObject({ ok: true, asked: 20, qty: have, note: `The iron store can spare ${have} iron above its reserve` });
    expect(w.buyGoods(q)).toMatchObject({ ok: true, qty: have });
    expect(here(w).tradeAvailable('iron')).toBe(0);
    expect(barn(w, 'iron')).toBeGreaterThanOrEqual(Math.min(reserve(w, 'iron'), barn(w, 'iron')));
    expectHonest(w, 'the last spare iron');
  });

  it('the pack holds at most the carry cap of any one good', () => {
    const w = morning(1, 30);
    const cap = packCap(coreOf(w));
    expect(cap).toBe(40);
    expect(cap).toBe(here(w).config.playerCarryCap);
    pay(w, 150);
    expect(here(w).tradeAvailable('wood')).toBeGreaterThan(2 * cap);
    const q = w.quoteBuy('market', 'wood', cap + 15);
    expect(q).toMatchObject({ ok: true, asked: cap + 15, qty: cap, note: `Your pack has room for ${cap} more wood` });
    expect(w.buyGoods(q).qty).toBe(cap);
    expect(w.state.player.pack.wood).toBe(cap);
    expect(w.quoteBuy('market', 'wood', 1)).toMatchObject({ ok: false, reason: `Your pack holds no more wood (${cap})` });
    // Another good still fits.
    expect(w.quoteBuy('market', 'grain', 5)).toMatchObject({ ok: true, qty: 5 });
    expectHonest(w, 'pack full of wood');
  });

  it('the player pays with coin they have', () => {
    const w = morning(1);
    expect(coin(w)).toBe(0);
    const price = ask(coreOf(w), EMERALD, 'grain');
    expect(w.quoteBuy('market', 'grain', 3)).toMatchObject({ ok: false, reason: `You need ${price} coin (you have 0)` });
    pay(w, 2 * price + 1);
    const q = w.quoteBuy('market', 'grain', 3);
    expect(q).toMatchObject({ ok: true, qty: 2, total: 2 * price, note: `You have coin for 2 grain at ${price} each` });
    expect(w.buyGoods(q)).toMatchObject({ ok: true, qty: 2, coin: 2 * price });
    expect(coin(w)).toBe(1);
    expectHonest(w, 'spent to the last coin');
  });

  it('buying and selling back in one town always loses coin', () => {
    for (const s of [EMERALD, REDSTONE]) {
      const w = morning(3, 20);
      standIn(w, s);
      pay(w, 60);
      let tried = 0;
      for (const counter of COUNTER_KINDS) {
        for (const g of COUNTERS[counter].sells) {
          const start = coin(w);
          const q = w.quoteBuy(counter, g, 4);
          if (!q.ok) continue;
          const got = w.buyGoods(q);
          expect(got.ok).toBe(true);
          // Sold straight back, at whichever counter buys it.
          const back = COUNTER_KINDS.find((k) => COUNTERS[k].buys.includes(g))!;
          const sale = w.sellGoods(w.quoteSell(back, g, got.qty));
          if (sale.ok) {
            expect(sale.qty).toBeLessThanOrEqual(got.qty);
            expect(sale.coin, `${TOWNS[s]} ${g}`).toBeLessThan(got.coin * (sale.qty / got.qty));
          }
          expect(coin(w), `${TOWNS[s]} ${g}`).toBeLessThan(start);
          tried++;
          expectHonest(w, `round trip ${g}`);
        }
      }
      expect(tried, TOWNS[s]).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('market: selling', () => {
  /** Goods in the pack the honest way: bought in Emerald Hollow. */
  function laden(seed = 1, day = 10): WorldSim {
    const w = morning(seed, day);
    pay(w, 120);
    for (const [counter, g, n] of [['market', 'grain', 30], ['market', 'wood', 20], ['inn', 'bread', 6]] as [CounterKind, TradeGood, number][]) {
      expect(w.buyGoods(w.quoteBuy(counter, g, n)), g).toMatchObject({ ok: true, qty: n });
    }
    return w;
  }

  it('pays the posted price out of the treasury and puts the goods in the town\'s stores', () => {
    const w = laden();
    standIn(w, REDSTONE);
    // Give Redstone Gorge's chest room above its floor (it buys tools back with the same coin).
    const price = bid(coreOf(w), REDSTONE, 'grain'), chest = treasury(w), purse = coin(w), stock = barn(w, 'grain');
    const spare = spareCoin(coreOf(w), REDSTONE);
    const n = Math.min(30, Math.floor(spare / price));
    const q = w.quoteSell('market', 'grain', 30);
    if (n === 0) {
      expect(q).toMatchObject({ ok: false, reason: `The treasury is at its floor: it can pay 0 of ${30 * price} coin today` });
      return;
    }
    expect(q).toMatchObject({ ok: true, side: 'sell', asked: 30, qty: n, price, total: n * price });
    expect(w.sellGoods(q)).toEqual({ ok: true, reason: '', qty: n, coin: n * price });
    expect(w.state.player.pack.grain).toBe(30 - n);
    expect(coin(w)).toBe(purse + n * price);
    expect(treasury(w)).toBe(chest - n * price);
    expect(barn(w, 'grain')).toBe(stock + n);
    expect(w.state.settlements[REDSTONE].today.imports.grain).toBeGreaterThanOrEqual(n);
    expectHonest(w, 'sold grain');
  });

  it('never takes a treasury below its floor, and says what it can pay', () => {
    const w = laden();
    standIn(w, REDSTONE);
    const core = coreOf(w), sim = here(w), floor = w.treasuryFloor(REDSTONE);
    // Leave the chest exactly 7 coin above its floor (the rest goes out as a wage).
    const over = treasury(w) - floor;
    if (over > 7) expect(sim.transfer(TREASURY, 0, over - 7, 'test wage')).toBe(over - 7);
    else if (over < 7) {
      pay(w, 0);
      expect(sim.transfer(PLAYER, TREASURY, 7 - over, 'test gift')).toBe(7 - over);
    }
    expect(spareCoin(core, REDSTONE)).toBe(7);
    const price = bid(core, REDSTONE, 'wood');
    const can = Math.floor(7 / price);
    const q = w.quoteSell('market', 'wood', 20);
    expect(q).toMatchObject({
      ok: can > 0, qty: can, total: can * price,
      [can > 0 ? 'note' : 'reason']: `The treasury is at its floor: it can pay ${can * price} of ${20 * price} coin today`,
    });
    if (can > 0) expect(w.sellGoods(q)).toMatchObject({ ok: true, qty: can, coin: can * price });
    expect(treasury(w)).toBeGreaterThanOrEqual(floor);
    expect(treasury(w)).toBe(floor + 7 - can * price);
    // Drain the last of it: at the floor the town buys nothing more.
    sim.transfer(TREASURY, 0, treasury(w) - floor, 'test wage');
    expect(spareCoin(core, REDSTONE)).toBe(0);
    for (const [counter, g] of [['market', 'wood'], ['inn', 'bread'], ['inn', 'grain'], ['forge', 'wood']] as [CounterKind, TradeGood][]) {
      const have = w.state.player.pack[g], p = bid(core, REDSTONE, g);
      const r = w.quoteSell(counter, g, have);
      expect(r, g).toMatchObject({ ok: false, qty: 0, reason: `The treasury is at its floor: it can pay 0 of ${have * p} coin today` });
      expect(w.sellGoods(r).ok).toBe(false);
    }
    expect(treasury(w)).toBe(floor);
    expectHonest(w, 'at the floor');
  });

  it('a counter buys only its own goods, and only what is in the pack', () => {
    const w = laden();
    expect(w.quoteSell('inn', 'wood', 1)).toMatchObject({ ok: false, reason: 'The inn does not buy that' });
    expect(w.quoteSell('forge', 'grain', 1)).toMatchObject({ ok: false, reason: 'The forge does not buy that' });
    expect(w.quoteSell('forge', 'tools', 1)).toMatchObject({ ok: false, reason: 'The forge does not buy that' });
    expect(w.quoteSell('market', 'shards', 1)).toMatchObject({ ok: false, reason: 'The market does not buy that' });
    expect(w.quoteSell('market', 'tools', 1)).toMatchObject({ ok: false, reason: 'No tools in your pack' });
    expect(w.quoteSell('market', 'grain', 0)).toMatchObject({ ok: false, reason: 'Nothing to trade' });
    const q = w.quoteSell('market', 'bread', 50);
    expect(q).toMatchObject({ ok: true, asked: 50, qty: 6, note: 'You have 6 bread to sell' });
    expectHonest(w, 'sell refusals');
  });

  it('refuses a known robber at every counter, buying or selling', () => {
    const w = laden();
    pay(w, 30);
    w.settlement(EMERALD).sim.playerLoot({ ore: 5 });
    expect(knownRobber(coreOf(w), EMERALD)).toBe(false);
    w.postNews(EMERALD, { kind: 'stole_from', about: 'player', weight: 4, detail: 'a cultivator robbed the Green Banner cart' });
    expect(knownRobber(coreOf(w), EMERALD)).toBe(true);
    const sellWords = 'Emerald Hollow has heard whose goods these are';
    const buyWords = 'Emerald Hollow has heard of the robbery: nobody here will serve you';
    const purse = coin(w), pack = { ...w.state.player.pack };
    for (const counter of COUNTER_KINDS) {
      for (const g of COUNTERS[counter].sells) {
        const q = w.quoteBuy(counter, g, 1);
        expect(q, `${counter} sells ${g}`).toMatchObject({ ok: false, reason: buyWords });
        expect(w.buyGoods(q)).toMatchObject({ ok: false, reason: buyWords });
      }
      for (const g of COUNTERS[counter].buys) {
        const q = w.quoteSell(counter, g, 1);
        expect(q, `${counter} buys ${g}`).toMatchObject({ ok: false, reason: sellWords });
        expect(w.sellGoods(q)).toMatchObject({ ok: false, reason: sellWords });
      }
    }
    expect(w.quoteSpoils(5)).toMatchObject({ ok: false, reason: sellWords });
    expect(w.sellSpoils(w.quoteSpoils(5)).ok).toBe(false);
    expect(w.quoteLook('bamboo_douli')).toMatchObject({ ok: false, reason: buyWords });
    expect(w.unlockLook(w.quoteLook('bamboo_douli')).ok).toBe(false);
    expect(coin(w)).toBe(purse);
    expect(w.state.player.pack).toEqual(pack);
    // Over the border nobody has heard yet.
    standIn(w, REDSTONE);
    expect(knownRobber(coreOf(w), REDSTONE)).toBe(false);
    expect(w.quoteSell('market', 'bread', 1).reason).not.toMatch(/heard/);
    expect(w.quoteBuy('forge', 'tools', 1).reason).not.toMatch(/heard/);
    expectHonest(w, 'robber refused');
  });

  it('lots carried for a delivery are not for sale (the rule the Sell page had, now in the sim)', () => {
    // Day 4, a Famine in Redstone Gorge: Emerald Hollow's board asks for grain to be carried over.
    const w = realm(2, QUIET);
    w.tick(3 * DAY + 600 - w.state.minute);
    w.drainEvents();
    expect(w.triggerMacro('famine', REDSTONE, 4).ok).toBe(true);
    for (const camp of w.state.camps) w.report({ type: 'campAssaulted', camp: camp.id });
    let k: Contract | null = null;
    for (let i = 0; i < 3 * DAY && !k; i++) {
      w.tick(1);
      for (const e of w.drainEvents() as WorldEvent[]) if (e.type === 'contractPosted' && e.contract.kind === 'deliver' && e.contract.good === 'grain') k = w.contract(e.contract.id);
    }
    expect(k).not.toBeNull();
    standIn(w, EMERALD);
    w.tick((600 - (w.state.minute % DAY) + DAY) % DAY); // the market is open
    expect(w.acceptContract(k!.id).ok).toBe(true);
    const lots = k!.carried!;
    expect(lots).toBeGreaterThan(0);
    expect(w.state.player.pack.grain).toBe(lots);
    const core = coreOf(w);
    expect(freePack(core, 'grain')).toBe(0);
    // Nothing of the player's own: every counter that buys grain refuses, and so does the old door.
    for (const counter of ['market', 'inn'] as const) {
      expect(w.quoteSell(counter, 'grain', lots)).toMatchObject({ ok: false, reason: 'That grain is promised to a delivery', qty: 0 });
    }
    expect(w.sellPack('grain', lots)).toEqual({ ok: false, reason: 'That grain is promised to a delivery', sold: 0, paid: 0 });
    // With 5 of their own on top, exactly those 5 are for sale.
    pay(w, 20);
    const own = Math.min(5, packCap(core) - lots);
    if (own > 0) {
      expect(w.buyGoods(w.quoteBuy('market', 'grain', own))).toMatchObject({ ok: true, qty: own });
      expect(freePack(core, 'grain')).toBe(own);
      const q = w.quoteSell('market', 'grain', lots + own);
      expect(q).toMatchObject({ ok: true, qty: own, note: `You have ${own} grain to sell` });
      expect(w.sellGoods(q)).toMatchObject({ ok: true, qty: own });
      expect(w.sellPack('grain', 99).ok).toBe(false);
    }
    expect(w.state.player.pack.grain).toBe(lots);
    expectHonest(w, 'delivery lots kept');
    // Across the border they are still not for sale, and the delivery is still whole.
    standIn(w, REDSTONE);
    expect(w.quoteSell('market', 'grain', lots).ok).toBe(false);
    expect(w.deliverContract(k!.id)).toMatchObject({ ok: true, delivered: lots });
    expect(freePack(core, 'grain')).toBe(0);
    expectHonest(w, 'delivered');
  });

  it('refuses a stale quote: the price, the stock or the purse changed since it was shown', () => {
    const w = laden();
    const stale = 'That offer has changed: ask again';
    // The pack changed.
    const q1 = w.quoteSell('market', 'bread', 6);
    expect(w.sellGoods(w.quoteSell('market', 'bread', 2)).ok).toBe(true);
    expect(w.sellGoods(q1)).toEqual({ ok: false, reason: stale, qty: 0, coin: 0 });
    // The posted price changed (the evening stock-take re-posts it).
    pay(w, 40);
    const q2 = w.quoteBuy('market', 'grain', 4), q3 = w.quoteSell('market', 'wood', 4);
    w.state.settlements[EMERALD].prices.grain += 1;
    w.state.settlements[EMERALD].prices.wood += 1;
    const purse = coin(w), pack = { ...w.state.player.pack };
    expect(w.buyGoods(q2)).toEqual({ ok: false, reason: stale, qty: 0, coin: 0 });
    expect(w.sellGoods(q3)).toEqual({ ok: false, reason: stale, qty: 0, coin: 0 });
    expect(coin(w)).toBe(purse);
    expect(w.state.player.pack).toEqual(pack);
    // Asked again, it goes through at the new price.
    const q4 = w.quoteBuy('market', 'grain', 4);
    expect(q4.price).toBe(ask(coreOf(w), EMERALD, 'grain'));
    expect(q4.price).toBeGreaterThan(q2.price);
    expect(w.buyGoods(q4)).toMatchObject({ ok: true, qty: 4, coin: 4 * q4.price });
    // A quote edited by hand is stale, and a quote for the other side is not a quote for this one.
    const q5 = w.quoteBuy('market', 'grain', 2);
    expect(w.buyGoods({ ...q5, price: 1, total: 2 })).toMatchObject({ ok: false, reason: stale });
    expect(w.buyGoods({ ...q5, qty: 1 })).toMatchObject({ ok: false, reason: stale });
    expect(w.sellGoods({ ...w.quoteSell('market', 'grain', 2), side: 'buy' })).toMatchObject({ ok: false, reason: stale });
    // In another town the quote is for another town.
    const q6 = w.quoteSell('market', 'wood', 3);
    standIn(w, REDSTONE);
    const r = w.sellGoods(q6);
    expect(r.ok).toBe(false);
    // The market shut while the panel was open.
    standIn(w, EMERALD);
    const q7 = w.quoteSell('market', 'wood', 3);
    expect(q7.ok).toBe(true);
    w.tick(11 * 60);
    expect(w.sellGoods(q7)).toMatchObject({ ok: false, reason: 'The market is shut: it opens at 06:00' });
    expectHonest(w, 'stale quotes');
  });
});

describe('market: spoils', () => {
  it('the Forge buys cave ore for coin and books it as imported; shards and cores are not for sale', () => {
    const w = morning(1, 10);
    const sim = here(w), S = sim.state;
    sim.playerLoot({ ore: 9, shards: 4, cores: 1 });
    const price = bid(coreOf(w), EMERALD, 'ore');
    const imported = S.audit.imported.ore, stock = barn(w, 'ore'), chest = treasury(w), purse = coin(w);
    const q = w.quoteSpoils(6);
    expect(q).toEqual({
      ok: true, reason: '', note: '', side: 'spoils', counter: 'forge', settlement: EMERALD, good: 'ore', asked: 6, qty: 6, price, total: 6 * price,
    });
    expect(w.sellSpoils(q)).toEqual({ ok: true, reason: '', qty: 6, coin: 6 * price });
    expect(S.player.loot).toEqual({ ore: 3, shards: 4, cores: 1 });
    expect(S.audit.imported.ore).toBe(imported + 6);
    expect(barn(w, 'ore')).toBe(stock + 6);
    expect(treasury(w)).toBe(chest - 6 * price);
    expect(coin(w)).toBe(purse + 6 * price);
    // It came in through the town's own door, not through the realm's trade: the pack and the carts never held it.
    expect(S.audit.tradeIn.ore).toBe(0);
    expectHonest(w, 'spoils sold');
    expect(w.quoteSpoils(10)).toMatchObject({ ok: true, qty: 3, note: 'You have 3 ore to sell' });
    expect(w.sellSpoils(w.quoteSpoils(10))).toMatchObject({ ok: true, qty: 3 });
    expect(w.quoteSpoils(1)).toMatchObject({ ok: false, reason: 'No ore in your pouch' });
    expect(w.sellSpoils(q)).toMatchObject({ ok: false, reason: 'No ore in your pouch' });
    expect(S.player.loot).toEqual({ ore: 0, shards: 4, cores: 1 });
    expect(S.audit.imported.shards).toBe(0);
    expectHonest(w, 'pouch empty of ore');
  });

  it('is paid out of the coin above the floor, like any sale', () => {
    const w = morning(1, 10);
    const sim = here(w), floor = w.treasuryFloor(EMERALD);
    sim.playerLoot({ ore: 30 });
    sim.transfer(TREASURY, 0, treasury(w) - floor - 4, 'test wage');
    const price = bid(coreOf(w), EMERALD, 'ore'), can = Math.floor(4 / price);
    const q = w.quoteSpoils(30);
    expect(q).toMatchObject({ ok: can > 0, qty: can });
    if (can > 0) {
      expect(q.note).toBe(`The treasury is at its floor: it can pay ${can * price} of ${30 * price} coin today`);
      expect(w.sellSpoils(q)).toMatchObject({ ok: true, qty: can, coin: can * price });
    }
    expect(treasury(w)).toBeGreaterThanOrEqual(floor);
    expect(sim.state.player.loot.ore).toBe(30 - can);
    expectHonest(w, 'spoils at the floor');
  });

  it('the same door takes donations as before', () => {
    const a = morning(5, 2), b = morning(5, 2);
    for (const w of [a, b]) here(w).playerLoot({ ore: 7, shards: 3, cores: 2 });
    const S = here(a).state, stock = { ore: barn(a, 'ore'), shards: barn(a, 'shards') }, standing = S.player.standing;
    expect(here(a).playerDonate()).toEqual({ ore: 7, shards: 3, standing: 13 });
    expect(S.player.loot).toEqual({ ore: 0, shards: 0, cores: 2 });
    expect(barn(a, 'ore')).toBe(stock.ore + 7);
    expect(barn(a, 'shards')).toBe(stock.shards + 3);
    expect(S.audit.imported).toMatchObject({ ore: 7, shards: 3 });
    expect(S.player.standing).toBe(standing + 13);
    expect(here(a).playerDonate()).toEqual({ ore: 0, shards: 0, standing: 0 });
    expectHonest(a, 'donated');
    // importLoot takes a part of the pouch, to the barn or the forge bin, and never more than is there.
    const sim = here(b);
    expect(sim.importLoot('ore', 3)).toBe(3);
    expect(sim.importLoot('shards', 99, 'forge')).toBe(3);
    expect(sim.importLoot('ore', -2)).toBe(0);
    expect(sim.importLoot('ore', NaN)).toBe(0);
    expect(sim.state.player.loot).toEqual({ ore: 4, shards: 0, cores: 2 });
    expect(sim.state.places.forge.bin.shards).toBe(3);
    expect(sim.state.audit.imported).toMatchObject({ ore: 3, shards: 3 });
    expectHonest(b, 'imported in parts');
  });
});

describe('market: looks', () => {
  it('every look the market offers is a wearable of the pack, worn in the same slot', () => {
    const wearable = new Map(WEARABLES.map((x) => [x.id, x]));
    expect(LOOK_IDS.length).toBe(13);
    expect(Object.keys(LOOKS)).toEqual([...LOOK_IDS]);
    for (const id of LOOK_IDS) {
      const def = wearable.get(id);
      expect(def, id).toBeDefined();
      expect(LOOKS[id].slot, id).toBe(def!.slot);
      expect([6, 12, 20], id).toContain(LOOKS[id].fee);
    }
    // Every head, back and outfit wearable of the pack is on offer; hand and saddle gear are not looks.
    const offered = WEARABLES.filter((x) => x.slot === 'head' || x.slot === 'back' || x.slot === 'outfit').map((x) => x.id).sort();
    expect([...LOOK_IDS].sort()).toEqual(offered);
    expect(LOOKS[STARTER_KIT.look]).toEqual({ slot: 'outfit', fee: 6 });
  });

  it('unlocks a look once for its fee, paid to the treasury; wearing it is free', () => {
    const w = morning(1);
    pay(w, 30);
    const chest = treasury(w), purse = coin(w);
    const q = w.quoteLook('scholar_cap');
    expect(q).toEqual({ ok: true, reason: '', id: 'scholar_cap', settlement: EMERALD, slot: 'head', fee: 12 });
    expect(w.setLook('head', 'scholar_cap')).toMatchObject({ ok: false, reason: 'You have not unlocked that look' });
    expect(w.unlockLook(q)).toEqual({ ok: true, reason: '', coin: 12 });
    expect(coin(w)).toBe(purse - 12);
    expect(treasury(w)).toBe(chest + 12);
    expect(w.state.player.loadout.unlocked).toEqual(['peasant_linen', 'scholar_cap']);
    expect(w.state.player.loadout.looks.head).toBeNull();
    expect(w.setLook('head', 'scholar_cap').ok).toBe(true);
    expect(w.state.player.loadout.looks.head).toBe('scholar_cap');
    expectHonest(w, 'look unlocked');
    // Once is enough, here and in every town.
    expect(w.quoteLook('scholar_cap')).toMatchObject({ ok: false, reason: 'You already own that look' });
    expect(w.unlockLook(q)).toMatchObject({ ok: false, reason: 'You already own that look', coin: 0 });
    expect(w.quoteLook('peasant_linen')).toMatchObject({ ok: false, reason: 'You already own that look' });
    expect(w.quoteLook('moon_hat')).toMatchObject({ ok: false, reason: 'The market has no such look', fee: 0, slot: null });
    expect(w.quoteLook('royal_brocade')).toMatchObject({ ok: false, reason: `You need 20 coin (you have ${coin(w)})`, fee: 20 });
    standIn(w, REDSTONE);
    pay(w, 10);
    expect(w.unlockLook(w.quoteLook('bamboo_douli'))).toMatchObject({ ok: true, coin: 6 });
    expect(w.state.player.loadout.unlocked).toEqual(['bamboo_douli', 'peasant_linen', 'scholar_cap']);
    expect(coin(w)).toBe(purse - 12 + 10 - 6);
    expectHonest(w, 'looks in two towns');
    // The looks survive a save.
    expect(JSON.parse(w.serialize()).state.player.loadout.unlocked).toEqual(['bamboo_douli', 'peasant_linen', 'scholar_cap']);
  });

  it('the market sells looks only while it is open', () => {
    const w = realm(1);
    pay(w, 30);
    expect(w.quoteLook('cloth_pack')).toMatchObject({ ok: false, reason: 'The market is shut: it opens at 06:00' });
    const q = { ...w.quoteLook('cloth_pack'), ok: true, reason: '' };
    expect(w.unlockLook(q).ok).toBe(false);
    w.tick(30);
    expect(w.unlockLook(w.quoteLook('cloth_pack'))).toMatchObject({ ok: true, coin: 6 });
  });
});

describe('market: where Emerald Hollow\'s stalls will stand', () => {
  const site = EMERALD_MARKET.rect;
  const PAD = 1;

  it('is a 7 x 11 market_stall_row beside the Central Plaza, clear of everything in the layout', () => {
    expect(EMERALD_MARKET).toEqual({
      name: 'Hollow Market Stalls', prefab: { id: 'market_stall_row', rot: 3 }, rect: { x0: 93, z0: 146, x1: 99, z1: 156 }, door: 'E', x: 102, z: 151,
    });
    // The same footprint as Redstone Gorge's row, which stands turned the other way.
    const gorge = redstoneGorgeLayout().extras!.find((e) => e.prefab.id === MARKET_PREFAB)!;
    expect([site.x1 - site.x0, site.z1 - site.z0]).toEqual([gorge.rect.x1 - gorge.rect.x0, gorge.rect.z1 - gorge.rect.z0]);
    expect((gorge.prefab.rot + 2) % 4).toBe(EMERALD_MARKET.prefab.rot);
    const L = emeraldHollowLayout();
    expect(L.extras).toEqual([EMERALD_MARKET]);
    expect(inRect(L.bounds, site.x0, site.z0) && inRect(L.bounds, site.x1, site.z1)).toBe(true);
    // Beside the plaza: its arrival point is 26 cells west and 11 south of the plaza's centre.
    const plaza = L.places.find((p) => p.id === 'plaza')!;
    expect(Math.hypot(EMERALD_MARKET.x - plaza.x, EMERALD_MARKET.z - plaza.z)).toBeLessThan(30);
    const named: [string, RectXZ][] = [
      ['CRAFT_ROW', CRAFT_ROW], ['WOOD_LANE', WOOD_LANE], ['SOUTH_ROAD', SOUTH_ROAD], ['FIELD_TRACK', FIELD_TRACK], ['FARM_LANE', FARM_LANE],
      ['QUARRY', QUARRY], ['WOODS', WOODS], ['caravan yard', EMERALD_CARAVAN_YARD.rect],
    ];
    for (const p of L.places) if (p.rect) named.push([p.name, p.rect]);
    for (const p of L.plots) named.push([`plot ${p.id}`, p.rect]);
    for (const [name, r] of named) expect(rectsOverlap(site, r, PAD + 1), name).toBe(false);
    for (const t of L.trees) expect(inRect(site, t.x, t.z, PAD + 3), `tree ${t.id}`).toBe(false);
    for (const v of L.veins) expect(inRect(site, v.x, v.z, PAD + 3)).toBe(false);
    for (const p of L.patrol) expect(inRect(site, p.x, p.z, PAD)).toBe(false);
    for (const p of L.places) expect(inRect(site, p.x, p.z, PAD), `${p.name}'s doorstep`).toBe(false);
  });

  it('is open, level grass in the generated realm: no voxel, prefab or prop stands on it', () => {
    const r = buildRealm();
    const top = r.world.sizeY - 1;
    for (let x = site.x0 - PAD; x <= site.x1 + PAD; x++) {
      for (let z = site.z0 - PAD; z <= site.z1 + PAD; z++) {
        expect(r.world.getBlock(x, GROUND_Y, z), `ground at ${x},${z}`).toBe(BlockId.Grass);
        for (let y = GROUND_Y + 1; y <= top; y++) expect(r.world.getBlock(x, y, z), `air at ${x},${y},${z}`).toBe(BlockId.Air);
      }
    }
    // Nothing registered (building, tree, lantern post, stream) owns a voxel of it but the ground itself.
    for (let x = site.x0 - PAD; x <= site.x1 + PAD; x++) {
      for (let z = site.z0 - PAD; z <= site.z1 + PAD; z++) {
        for (let y = 0; y <= top; y++) {
          const owner = r.prefabs.prefabAt(x, y, z);
          if (!owner) continue;
          expect(owner.kind, `${owner.name} at ${x},${y},${z}`).toBe('ground');
          expect(y).toBeLessThanOrEqual(GROUND_Y);
        }
      }
    }
    // The teahouse wall is three cells north of the row (its eave, six cells up, two); the stream bank two cells south.
    const teahouse = r.prefabs.prefabs.filter((p) => /Teahouse/.test(p.name) && p.kind !== 'ground' && p.max.x < emeraldHollowLayout().bounds.x1);
    expect(teahouse.length).toBeGreaterThan(0);
    for (const p of teahouse) expect(p.max.z, p.name).toBeLessThan(site.z0 - PAD);
    const stream = r.prefabs.findByName('Spirit Stream')!;
    expect(stream.min.z).toBeGreaterThan(site.z1 + PAD);
    for (const p of r.m.props.props) {
      expect(inRect(site, p.x, p.z, PAD + 1), `prop ${p.propId} at ${p.x},${p.z}`).toBe(false);
      for (const c of p.cells) expect(inRect(site, c.x, c.z, PAD), `prop cell ${p.propId}`).toBe(false);
    }
    // The way in from the West Plaza Road is clear: two cells of grass, then the road's own paving.
    for (let x = site.x1 + 1; x <= EMERALD_MARKET.x; x++) {
      expect(r.world.getBlock(x, GROUND_Y, EMERALD_MARKET.z), `walkable at ${x}`).not.toBe(BlockId.Air);
      for (let y = GROUND_Y + 1; y <= GROUND_Y + 4; y++) expect(r.world.getBlock(x, y, EMERALD_MARKET.z), `headroom at ${x},${y}`).toBe(BlockId.Air);
    }
    expect(r.world.getBlock(EMERALD_MARKET.x, GROUND_Y, EMERALD_MARKET.z)).not.toBe(BlockId.Grass);
  }, 20_000);
});

// ---------------------------------------------------------------------------- the trader

/** A small seeded generator for the bot's choices (the realm's own RNG is never touched). */
function dice(seed: number): (n: number) => number {
  let a = (seed * 2654435761) >>> 0;
  return (n) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
  };
}

interface BotTally {
  bought: number; sold: number; spoils: number; looks: number; crossings: number; refusedFloor: number; refusedReserve: number;
  spent: number; earned: number;
  forged: number; reforged: number; shelved: number; unshelved: number; refusedWork: number;
}

/** Coin the trader holds back from a day's buying. */
const KEEP = 20;

interface TownTally { starving: number; unpaidDays: number; hungryDays: number }

/**
 * One trader-day. Mornings at the counters of the town they woke in: sell what the pack holds,
 * sell cave ore, buy whatever the other town pays more for (and now and then something it does
 * not), buy a look when flush. At the forge they commission a piece, reforge one, sell one to
 * the shelf or buy one back. Every second day they carry the pack across the border. Each action
 * is checked against the three promises: reserve, carry cap and treasury floor.
 */
function traderDay(w: WorldSim, d: number, roll: (n: number) => number, t: BotTally): void {
  const core = coreOf(w);
  const S = w.state;
  w.tick(10 * 60 - (S.minute % DAY)); // dawn is 00:00 here: wait for 10:00
  const at = S.player.settlement, other = at === EMERALD ? REDSTONE : EMERALD, sim = here(w);
  // A cave run on the first morning in a town with a cave: loot from outside the books.
  if (w.settlement(at).spec.features.cave && d % 2 === 1) sim.playerLoot({ ore: 6 + roll(14), shards: 3 + roll(9), cores: roll(8) === 0 ? 1 : 0 });

  const sell = (counter: CounterKind, g: TradeGood): void => {
    const have = S.player.pack[g];
    if (have <= 0) return;
    const floor = w.treasuryFloor(at), chest = treasury(w), purse = coin(w);
    const q = w.quoteSell(counter, g, have);
    if (!q.ok) {
      if (/at its floor/.test(q.reason)) t.refusedFloor++;
      return;
    }
    const r = w.sellGoods(q);
    expect(r, `day ${d}: sell ${g}`).toMatchObject({ ok: true, qty: q.qty, coin: q.total });
    expect(r.coin).toBe(r.qty * bid(core, at, g));
    expect(treasury(w), `day ${d}: ${TOWNS[at]} treasury above its floor after buying ${g}`).toBeGreaterThanOrEqual(Math.min(chest, floor));
    expect(treasury(w)).toBe(chest - r.coin);
    expect(coin(w)).toBe(purse + r.coin);
    t.sold += r.qty;
    t.earned += r.coin;
  };
  const buy = (counter: CounterKind, g: TradeGood, n: number): void => {
    const have = sim.tradeAvailable(g), shelf = barn(w, g), purse = coin(w), chest = treasury(w);
    const q = w.quoteBuy(counter, g, n);
    if (!q.ok) {
      if (/at its reserve/.test(q.reason)) t.refusedReserve++;
      return;
    }
    const r = w.buyGoods(q);
    expect(r, `day ${d}: buy ${g}`).toMatchObject({ ok: true, qty: q.qty, coin: q.total });
    expect(r.qty).toBeLessThanOrEqual(have);
    expect(r.coin).toBe(r.qty * ask(core, at, g));
    expect(barn(w, g), `day ${d}: ${TOWNS[at]} ${g} above its reserve`).toBeGreaterThanOrEqual(Math.min(shelf, reserve(w, g)));
    expect(S.player.pack[g], `day ${d}: pack cap ${g}`).toBeLessThanOrEqual(packCap(core));
    expect(coin(w)).toBe(purse - r.coin);
    expect(treasury(w)).toBe(chest + r.coin);
    t.bought += r.qty;
    t.spent += r.coin;
  };

  // Sell: the market takes everything; when its chest is at the floor nothing sells anywhere.
  for (const g of TRADE_GOODS) sell('market', g);
  sell('inn', 'grain');
  sell('forge', 'wood');
  const ore = sim.state.player.loot.ore;
  if (ore > 0) {
    const q = w.quoteSpoils(ore);
    if (q.ok) {
      const floor = w.treasuryFloor(at), chest = treasury(w);
      const r = w.sellSpoils(q);
      expect(r.ok).toBe(true);
      expect(treasury(w)).toBeGreaterThanOrEqual(Math.min(chest, floor));
      t.spoils += r.qty;
      t.earned += r.coin;
    }
  }
  // A look, now and then, when the purse runs to it.
  for (let tries = roll(3) === 0 ? 4 : 0; tries > 0; tries--) {
    const id = LOOK_IDS[roll(LOOK_IDS.length)];
    const q = w.quoteLook(id);
    if (q.ok) {
      const purse = coin(w);
      expect(w.unlockLook(q)).toMatchObject({ ok: true, coin: q.fee });
      expect(coin(w)).toBe(purse - q.fee);
      expect(w.setLook(q.slot!, id).ok).toBe(true);
      t.looks++;
      break;
    }
  }
  // At the forge (the smith is at his anvil at ten).
  const L = S.player.loadout;
  const stores = (): number[] => TOWN_INPUTS.map((g) => barn(w, g));
  const reservesHeld = (was: number[], what: string): void => {
    TOWN_INPUTS.forEach((g, i) => expect(barn(w, g), `day ${d}: ${TOWN_INPUTS[i]} above its reserve after ${what}`).toBeGreaterThanOrEqual(Math.min(was[i], reserve(w, g))));
  };
  // A reforge of whatever melee piece they hold, when the pouch runs to it.
  const melee: SlotRef[] = [];
  if (L.primary) melee.push(PRIMARY);
  if (L.secondary) melee.push(SECONDARY);
  L.bag.forEach((k, i) => { if (k && isMelee(k)) melee.push(bagSlot(i)); });
  if (melee.length > 0) {
    const q = w.quoteReforge(melee[roll(melee.length)]);
    if (q.ok) {
      const was = stores(), loot = { ...sim.state.player.loot }, cost = sim.config.temper[tierIndex(q.to!) - 1];
      expect(w.reforgeItem(q), `day ${d}: reforge ${q.from}`).toMatchObject({ ok: true, key: q.to, coin: q.labour });
      expect(sim.state.player.loot).toEqual({ ore: loot.ore, shards: loot.shards - cost.shards, cores: loot.cores - cost.cores });
      reservesHeld(was, `reforging ${q.from}`);
      t.reforged++;
      t.spent += q.labour;
    } else if (/at its reserve|can spare/.test(q.reason)) t.refusedWork++;
  }
  // A commission: the first of three pieces the forge will take on.
  for (let tries = 0; tries < 3; tries++) {
    const key = MADE[roll(MADE.length)];
    const q = w.quoteForge(key);
    if (q.ok) {
      const purse = coin(w), made = S.items.minted[key], was = stores();
      const r = w.forgeItem(q);
      expect(r, `day ${d}: forge ${key}`).toMatchObject({ ok: true, key, coin: q.total });
      expect(coin(w)).toBe(purse - q.total);
      expect(S.items.minted[key]).toBe(made + 1);
      expect(L.bag[r.bag]).toBe(key);
      reservesHeld(was, `forging ${key}`);
      t.forged++;
      t.spent += r.coin;
      break;
    } else if (/at its reserve|can spare/.test(q.reason)) t.refusedWork++;
  }
  // With three pieces in the bag, one goes to the shelf; now and then one comes back off it.
  const spare = L.bag.map((k, i) => (k ? i : -1)).filter((i) => i >= 0);
  if (spare.length >= 3) {
    const q = w.quoteSellItem(bagSlot(spare[roll(spare.length)]));
    if (q.ok) {
      const floor = w.treasuryFloor(at), chest = treasury(w), shelf = S.settlements[at].shelf.length;
      expect(w.sellItem(q)).toMatchObject({ ok: true, key: q.key, coin: q.price });
      expect(treasury(w), `day ${d}: ${TOWNS[at]} treasury above its floor after buying ${q.key}`).toBeGreaterThanOrEqual(floor);
      expect(treasury(w)).toBe(chest - q.price);
      expect(S.settlements[at].shelf.length).toBe(shelf + 1);
      t.shelved++;
      t.earned += q.price;
    } else if (/at its floor/.test(q.reason)) t.refusedFloor++;
  }
  if (S.settlements[at].shelf.length > 0 && roll(3) === 0) {
    const q = w.quoteShelf(roll(S.settlements[at].shelf.length));
    if (q.ok) {
      expect(w.buyShelf(q)).toMatchObject({ ok: true, key: q.key, coin: q.price });
      t.unshelved++;
      t.spent += q.price;
    }
  }
  const thrifty = roll(2) === 0;
  // Buy low: whatever the other town bids more for than this one asks; one time in four, anything.
  for (const counter of COUNTER_KINDS) {
    for (const g of COUNTERS[counter].sells) {
      const spread = bid(core, other, g) - ask(core, at, g);
      if (spread <= 0 && roll(4) !== 0) continue;
      // One day in two they keep the smith's fee for tomorrow in the purse.
      const want = 1 + roll(60), within = Math.floor((coin(w) - KEEP) / ask(core, at, g));
      if (!thrifty) buy(counter, g, want);
      else if (within > 0) buy(counter, g, Math.min(want, within));
    }
  }
  expect(coin(w), `day ${d}: the purse`).toBeGreaterThanOrEqual(0);
  // Every second day: four hours on the road, then the other town's gate.
  if (d % 2 === 0) {
    w.tick(240);
    standIn(w, other);
    t.crossings++;
  }
  w.tick(DAY - (S.minute % DAY));
}

function townTallies(w: WorldSim, into: TownTally[]): void {
  for (const s of w.settlements) {
    const V = s.sim.state, row = (into[s.id] ??= { starving: 0, unpaidDays: 0, hungryDays: 0 });
    row.starving = V.stats.starvingMinutes;
    if (V.treasury < w.wageReserve(s.id)) row.unpaidDays++;
    if (V.villagers.some((v) => v.hunger >= s.sim.config.hungerStarving)) row.hungryDays++;
  }
}

describe('market soak: a trader works both towns for 100 days', () => {
  const DAYS = 100;
  /** Fixed margins over the same seed with nobody trading. */
  const MARGIN = { starvingMinutes: 0, hungryDays: 0, unpaidDays: 0 };

  for (const seed of [1, 7]) {
    it(`seed ${seed}: the books, the reserves and the treasury floors hold every day`, () => {
      const t0 = performance.now();
      // The same realm with nobody at the counters.
      const quiet = realm(seed);
      const base: TownTally[] = [];
      quiet.tick(DAY - (quiet.state.minute % DAY));
      for (let d = 1; d <= DAYS; d++) {
        quiet.tick(DAY);
        townTallies(quiet, base);
      }
      const w = realm(seed);
      w.tick(DAY - (w.state.minute % DAY));
      const roll = dice(seed);
      const t: BotTally = {
        bought: 0, sold: 0, spoils: 0, looks: 0, crossings: 0, refusedFloor: 0, refusedReserve: 0, spent: 0, earned: 0,
        forged: 0, reforged: 0, shelved: 0, unshelved: 0, refusedWork: 0,
      };
      const towns: TownTally[] = [];
      for (let d = 1; d <= DAYS; d++) {
        const dawn = w.state.minute;
        traderDay(w, d, roll, t);
        expect(w.state.minute - dawn, `day ${d} is one day long`).toBe(DAY);
        w.drainEvents();
        for (const s of w.settlements) s.sim.drainEvents();
        expectHonest(w, `day ${d}`);
        expectBounded(w, `day ${d}`);
        const R = w.snapshot();
        expect(R.balanced, `books balance on day ${d}`).toBe(true);
        expect(R.audit.itemsOk).toBe(true);
        for (const row of R.settlements) {
          expect(row.ledger.coinBalanced, `${row.name} coin on day ${d}`).toBe(true);
          expect(row.ledger.goodsBalanced, `${row.name} goods on day ${d}`).toBe(true);
        }
        for (const s of w.settlements) {
          // Trade never eats into wages.
          expect(s.sim.state.treasury, `${s.spec.name} covers its wage bill on day ${d}`).toBeGreaterThanOrEqual(w.wageReserve(s.id));
        }
        for (const g of TRADE_GOODS) expect(w.state.player.pack[g]).toBeLessThanOrEqual(packCap(coreOf(w)));
        townTallies(w, towns);
      }
      // The trader really traded, in both directions and at both ends.
      expect(t.crossings).toBe(DAYS / 2);
      expect(t.bought).toBeGreaterThan(40);
      expect(t.sold).toBeGreaterThan(40);
      expect(t.spoils).toBeGreaterThan(60);
      expect(t.looks).toBeGreaterThanOrEqual(3);
      // The forge worked too: pieces commissioned, reforged, sold to the shelf and bought back off it.
      expect(t.forged).toBeGreaterThanOrEqual(8);
      expect(t.reforged).toBeGreaterThanOrEqual(2);
      expect(t.shelved).toBeGreaterThanOrEqual(8);
      expect(t.unshelved).toBeGreaterThanOrEqual(2);
      expect(t.refusedWork).toBeGreaterThan(20);
      // Both limits really bound it: stores at their reserve and a chest at its floor turned it away.
      expect(t.refusedReserve).toBeGreaterThan(10);
      expect(t.refusedFloor).toBeGreaterThan(10);
      expect(w.state.stats.playerCrossings).toBe(t.crossings);
      // Every piece in the realm is the starter kit or something the trader had made.
      expect(Object.values(w.state.items.minted).reduce((a, b) => a + b, 0)).toBe(2 + t.forged);
      const shelves = w.state.settlements.reduce((n, rec) => n + rec.shelf.length, 0);
      expect(shelves).toBe(t.shelved - t.unshelved);
      // No town is worse off for it than the same seed with nobody trading, beyond a fixed margin.
      for (const s of w.settlements) {
        const name = s.spec.name;
        expect(towns[s.id].starving, `${name} starving minutes`).toBeLessThanOrEqual(base[s.id].starving + MARGIN.starvingMinutes);
        expect(towns[s.id].hungryDays, `${name} days with someone starving`).toBeLessThanOrEqual(base[s.id].hungryDays + MARGIN.hungryDays);
        expect(towns[s.id].unpaidDays, `${name} days the chest could not cover wages`).toBeLessThanOrEqual(base[s.id].unpaidDays + MARGIN.unpaidDays);
      }
      expect(performance.now() - t0, 'soak wall time (ms)').toBeLessThan(15_000);
    }, 20_000);
  }
});
