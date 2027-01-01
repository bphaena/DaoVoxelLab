/**
 * The Forge's own work (M1 plan §11.3, §11.5): commissions, reforging and the shelf.
 *
 * A weapon is made of inputs that were consumed in the town's books, by a smith who was paid for
 * it. Every piece of work here is checked against the three identities recomputed from raw state
 * (`expectHonest`), and the last suite holds a realm nobody touches to the hashes it had before
 * any of this existed.
 */
import { describe, expect, it } from 'vitest';
import { DAY, PLAYER, TREASURY, defaultConfig, reserveOf } from '../src/sim';
import type { Good, Stock } from '../src/sim';
import { consume, produce } from '../src/sim/goods';
import {
  BAG_SLOTS, GREAT_FORGE, INPUT_VALUE, ITEM_KEYS, LAUNCHER, MATERIAL_TIERS, PRIMARY, RECIPES, RECIPE_INPUTS, REFORGE, TOWN_INPUTS, askOf, bagSlot,
  createWorldSim, defaultTradeConfig, defaultWorldSpec, itemName, meleeKey, referenceValue, restoreWorldSim, slotItem,
} from '../src/sim/world';
import type { ForgeQuote, ItemKey, TownInput, WorkLine, WorldCore, WorldSim, WorldSpec } from '../src/sim/world';
import { mintItem } from '../src/sim/world/loadout';
import { ask, spareCoin } from '../src/sim/world/market';
import { expectHonest } from './worldChecks';

const EMERALD = 0, REDSTONE = 1;
const QUIET: WorldSpec['rules'] = { macro: { auto: false }, threats: { ambushPct: { bandits: 0, cultists: 0, wolves: 0, boar: 0 } } };
const STALE = 'That offer has changed: ask again';
const SMITH_AWAY = 'The smith is not at the forge';
const MADE: ItemKey[] = ITEM_KEYS.filter((k) => !!RECIPES[k]);

function realm(seed: number, rules: WorldSpec['rules'] = QUIET): WorldSim {
  const spec = defaultWorldSpec();
  spec.rules = rules;
  return createWorldSim({ seed, spec });
}

function coreOf(w: WorldSim): WorldCore {
  return { state: w.state, sims: w.settlements.map((s) => s.sim), specs: w.settlements.map((s) => s.spec), emit: () => {} };
}

/** A realm on day `day` at 10:00: both smiths are at their anvils. */
function morning(seed: number, day = 3): WorldSim {
  const w = realm(seed);
  w.tick(day * DAY + 600 - w.state.minute);
  w.drainEvents();
  return w;
}

function standIn(w: WorldSim, s: number): void {
  const gate = w.settlement(s).sim.layout.gateRoad;
  expect(w.setPlayerPos(gate.x, gate.z)).toBe(s);
}

const here = (w: WorldSim) => w.settlement(w.state.player.settlement).sim;
const coin = (w: WorldSim): number => here(w).state.player.coin;
const treasury = (w: WorldSim): number => here(w).state.treasury;
const smithCoin = (w: WorldSim): number => here(w).state.villagers.find((v) => v.id === here(w).smithAtWork()!.id)!.coin;
const minted = (w: WorldSim, key: ItemKey): number => w.state.items.minted[key];

/** Coin for the player out of the townsfolk's purses (the chest only if they run dry): nothing is minted. */
function pay(w: WorldSim, amount: number): void {
  const sim = here(w);
  let due = amount;
  for (const v of sim.state.villagers) {
    if (due <= 0) break;
    due -= sim.transfer(v.id, PLAYER, Math.min(due, v.coin), 'test gift');
  }
  if (due > 0) expect(sim.transfer(TREASURY, PLAYER, due, 'test wage')).toBe(due);
}

/**
 * Set a store of the player's town to an exact level, honestly: what is added was produced in
 * the town's books and what is taken away was consumed (a good or a lean week at the smelter).
 */
function level(w: WorldSim, place: 'forge' | 'barn' | 'surplus', good: Good, to: number): void {
  const S = here(w).state;
  const have = place === 'surplus' ? S.surplus[good] : S.places[place].bin[good];
  if (place === 'surplus') S.surplus[good] = to;
  else S.places[place].bin[good] = to;
  if (to > have) produce(S, good, to - have);
  else consume(S, good, have - to);
}

/** Everything a piece of work can touch in a town's goods. */
function goodsView(w: WorldSim) {
  const S = here(w).state;
  const c = (s: Stock): Stock => ({ ...s });
  return {
    loot: { ...S.player.loot }, forge: c(S.places.forge.bin), barn: c(S.places.barn.bin), surplus: c(S.surplus),
    consumed: c(S.audit.consumed), imported: c(S.audit.imported), tradeIn: c(S.audit.tradeIn), tradeOut: c(S.audit.tradeOut),
    today: c(S.today.consumed),
  };
}

const isTownInput = (g: string): g is TownInput => (TOWN_INPUTS as readonly string[]).includes(g);

describe('forge: every recipe', () => {
  for (const key of MADE) {
    it(`${itemName(key)}: the inputs are consumed from the forge bin, the coin goes to the town and its smith, and one is made`, () => {
      const r = RECIPES[key]!;
      const w = morning(1);
      if (r.forge === 'redstone') standIn(w, REDSTONE);
      const s = w.state.player.settlement, sim = here(w), S = sim.state, core = coreOf(w);
      // The forge bin holds what the work takes and two over; the pouch the shards and cores and one over.
      for (const g of TOWN_INPUTS) level(w, 'forge', g, (r[g] ?? 0) + 2);
      sim.playerLoot({ shards: (r.shards ?? 0) + 1, cores: (r.cores ?? 0) + 1 });
      let goodsCoin = 0;
      const lines: WorkLine[] = [];
      for (const g of RECIPE_INPUTS) {
        const need = r[g] ?? 0;
        if (need <= 0) continue;
        if (isTownInput(g)) {
          lines.push({ good: g, need, fromPlayer: 0, fromTown: need, coin: need * ask(core, s, g) });
          goodsCoin += need * ask(core, s, g);
        } else lines.push({ good: g, need, fromPlayer: need, fromTown: 0, coin: 0 });
      }
      pay(w, goodsCoin + r.labour + 5);
      const q = w.quoteForge(key);
      expect(q).toEqual({ ok: true, reason: '', key, settlement: s, lines, labour: r.labour, total: goodsCoin + r.labour });
      const before = goodsView(w), chest = treasury(w), smith = smithCoin(w), made = minted(w, key);
      // A quote changes nothing.
      expect(coin(w)).toBe(goodsCoin + r.labour + 5);

      expect(w.forgeItem(q)).toEqual({ ok: true, reason: '', key, bag: 0, coin: goodsCoin + r.labour });

      const after = goodsView(w);
      for (const g of TOWN_INPUTS) {
        const need = r[g] ?? 0;
        expect(after.consumed[g] - before.consumed[g], `${g} consumed`).toBe(need);
        expect(after.forge[g], `${g} left in the forge bin`).toBe(2);
        expect(after.barn[g]).toBe(before.barn[g]);
        expect(after.surplus[g]).toBe(before.surplus[g]);
      }
      // The shards came in through the imported door and were used up at the forge.
      const shards = r.shards ?? 0;
      expect(after.imported.shards - before.imported.shards).toBe(shards);
      expect(after.consumed.shards - before.consumed.shards).toBe(shards);
      expect(after.forge.shards).toBe(before.forge.shards);
      expect(after.loot).toEqual({ ore: 0, shards: 1, cores: 1 });
      expect(after.tradeIn).toEqual(before.tradeIn);
      expect(after.tradeOut).toEqual(before.tradeOut);
      // Coin: the goods to the treasury, the labour to the smith.
      expect(treasury(w)).toBe(chest + goodsCoin);
      expect(smithCoin(w)).toBe(smith + r.labour);
      expect(coin(w)).toBe(5);
      // One item, in the bag, counted.
      expect(minted(w, key)).toBe(made + 1);
      expect(slotItem(w.state.player.loadout, bagSlot(0))).toBe(key);
      expect(S.audit.consumed.iron).toBe(after.consumed.iron);
      expectHonest(w, `forged ${key}`);
      expect(w.snapshot().balanced).toBe(true);
    });
  }

  it('Spirit Steel and Jade & Gold have no recipe: they are reached by reforging', () => {
    const w = morning(1);
    expect(MADE.length).toBe(15);
    for (const key of ITEM_KEYS) {
      if (RECIPES[key]) continue;
      expect(w.quoteForge(key), key).toMatchObject({ ok: false, reason: 'That is made by reforging a lesser piece', lines: [], labour: 0, total: 0 });
    }
    expect(w.quoteForge('dragonfang_blade' as ItemKey)).toMatchObject({ ok: false, reason: 'The forge does not make that' });
    expect(w.forgeItem(w.quoteForge('jian:jade_gold'))).toEqual({ ok: false, reason: 'That is made by reforging a lesser piece', key: 'jian:jade_gold', bag: -1, coin: 0 });
    expectHonest(w, 'nothing made');
  });

  it('a piece made on commission and sold straight back loses coin at every price a town can post, unless a Guardian Core went into it', () => {
    const tc = defaultTradeConfig();
    for (const key of MADE) {
      const r = RECIPES[key]!;
      // The cheapest it can ever be made: every town input at the lowest ask (or cave ore of the player's own, for nothing).
      let cheapest = r.labour, noOre = r.labour;
      for (const g of TOWN_INPUTS) {
        cheapest += (r[g] ?? 0) * askOf(tc.floor[g]);
        if (g !== 'ore') noOre += (r[g] ?? 0) * askOf(tc.floor[g]);
      }
      const back = Math.floor(referenceValue(key) / 2);
      if (r.cores) expect(back, key).toBeGreaterThan(cheapest); // a core is worth more than the work around it
      else {
        expect(cheapest, key).toBeGreaterThan(back);
        expect(noOre, `${key} with the player's own ore`).toBeGreaterThan(back);
      }
    }
    expect(INPUT_VALUE).toEqual({ ore: tc.base.ore, iron: tc.base.iron, wood: tc.base.wood, shards: 1, cores: 30 });
  });
});

describe('forge: who supplies what', () => {
  it('the player\'s own goods go in first (pouch, then pack) and the town sells the rest at its ask', () => {
    const w = morning(1);
    const sim = here(w), S = sim.state, core = coreOf(w);
    pay(w, 60);
    // One ore and one wood in the pack, bought at the counters; two cave ore in the pouch.
    expect(w.buyGoods(w.quoteBuy('forge', 'ore', 1))).toMatchObject({ ok: true, qty: 1 });
    expect(w.buyGoods(w.quoteBuy('market', 'wood', 1))).toMatchObject({ ok: true, qty: 1 });
    sim.playerLoot({ ore: 2 });
    level(w, 'forge', 'ore', 1);
    const spareOre = sim.tradeAvailable('ore');
    expect(spareOre).toBeGreaterThan(0);
    const oreAsk = ask(core, EMERALD, 'ore'), woodAsk = ask(core, EMERALD, 'wood');
    const key: ItemKey = 'greatsword:wood_bronze'; // 5 ore, 2 wood, 7 labour
    const q = w.quoteForge(key);
    expect(q).toEqual({
      ok: true, reason: '', key, settlement: EMERALD, labour: 7, total: 2 * oreAsk + woodAsk + 7,
      lines: [
        { good: 'ore', need: 5, fromPlayer: 3, fromTown: 2, coin: 2 * oreAsk },
        { good: 'wood', need: 2, fromPlayer: 1, fromTown: 1, coin: woodAsk },
      ],
    });
    const before = goodsView(w), chest = treasury(w), purse = coin(w);
    expect(w.forgeItem(q)).toMatchObject({ ok: true, key, coin: q.total });
    const after = goodsView(w);
    // The pouch's ore through the imported door; the pack's ore and wood through the town's gate.
    expect(after.loot.ore).toBe(0);
    expect(after.imported.ore - before.imported.ore).toBe(2);
    expect(after.tradeIn.ore - before.tradeIn.ore).toBe(1);
    expect(after.tradeIn.wood - before.tradeIn.wood).toBe(1);
    expect(w.state.player.pack).toMatchObject({ ore: 0, wood: 0 });
    // The town's part: the one ore in the forge bin, and one more from its stock above the reserve. Nothing left the town.
    expect(after.forge.ore).toBe(0);
    expect(sim.tradeAvailable('ore')).toBe(spareOre - 1);
    expect(after.barn.ore + after.surplus.ore).toBe(before.barn.ore + before.surplus.ore - 1);
    expect(after.forge.wood).toBe(before.forge.wood - 1);
    expect(after.tradeOut).toEqual(before.tradeOut);
    expect(after.consumed.ore - before.consumed.ore).toBe(5);
    expect(after.consumed.wood - before.consumed.wood).toBe(2);
    expect(treasury(w)).toBe(chest + 2 * oreAsk + woodAsk);
    expect(coin(w)).toBe(purse - q.total);
    expect(S.places.barn.bin.wood).toBe(before.barn.wood);
    expectHonest(w, 'mixed supply');
  });

  it('with everything of their own the player pays only the labour', () => {
    const w = morning(1);
    const sim = here(w);
    sim.playerLoot({ ore: 9 });
    pay(w, 8);
    expect(w.buyGoods(w.quoteBuy('market', 'wood', 1))).toMatchObject({ ok: true, qty: 1 });
    sim.transfer(PLAYER, TREASURY, coin(w) - 4, 'test gift');
    expect(coin(w)).toBe(4);
    const chest = treasury(w), ore = sim.state.places.forge.bin.ore + sim.tradeAvailable('ore');
    const q = w.quoteForge('jian:wood_bronze');
    expect(q).toMatchObject({
      ok: true, labour: 4, total: 4,
      lines: [{ good: 'ore', need: 2, fromPlayer: 2, fromTown: 0, coin: 0 }, { good: 'wood', need: 1, fromPlayer: 1, fromTown: 0, coin: 0 }],
    });
    expect(w.forgeItem(q)).toMatchObject({ ok: true, coin: 4 });
    expect(treasury(w)).toBe(chest);
    expect(coin(w)).toBe(0);
    expect(sim.state.player.loot.ore).toBe(7);
    expect(sim.state.places.forge.bin.ore + sim.tradeAvailable('ore')).toBe(ore);
    expectHonest(w, 'own materials');
  });

  it('shards and cores are always the player\'s own', () => {
    const w = morning(1);
    const sim = here(w);
    pay(w, 120);
    for (const g of TOWN_INPUTS) level(w, 'forge', g, 20);
    level(w, 'forge', 'shards', 50); // shards a donor gave the town are not the smith's to sell
    expect(w.quoteForge('jian:iron')).toMatchObject({ ok: false, reason: 'You need 6 spirit shards (you have 0)' });
    sim.playerLoot({ shards: 5 });
    expect(w.quoteForge('jian:iron')).toMatchObject({ ok: false, reason: 'You need 6 spirit shards (you have 5)' });
    sim.playerLoot({ shards: 15 });
    expect(w.quoteForge('jian:iron').ok).toBe(true);
    expect(w.quoteForge('qi_launcher_t2')).toMatchObject({ ok: false, reason: 'You need 1 Guardian Core (you have 0)' });
    standIn(w, REDSTONE);
    for (const g of TOWN_INPUTS) level(w, 'forge', g, 20);
    here(w).playerLoot({ shards: 20, cores: 2 });
    expect(w.quoteForge('qi_launcher_t3')).toMatchObject({ ok: false, reason: 'You need 3 Guardian Cores (you have 2)' });
    expect(w.forgeItem(w.quoteForge('qi_launcher_t3')).ok).toBe(false);
    expect(here(w).state.player.loot).toEqual({ ore: 0, shards: 40, cores: 2 });
    expectHonest(w, 'own shards and cores');
  });

  it('refuses when the store is at its reserve, and never takes it below', () => {
    const w = morning(1, 10);
    const sim = here(w), S = sim.state;
    const reserve = reserveOf(S, sim.config, 'iron');
    sim.playerLoot({ shards: 40 });
    pay(w, 250);
    level(w, 'surplus', 'iron', 0);
    level(w, 'barn', 'iron', reserve);
    level(w, 'forge', 'iron', 0);
    expect(sim.tradeAvailable('iron')).toBe(0);
    expect(sim.forgeSpare('iron')).toBe(0);
    const refused = w.quoteForge('spear:iron'); // 2 iron, 3 wood, 6 shards
    expect(refused).toMatchObject({ ok: false, reason: 'The iron store is at its reserve', lines: [{ good: 'iron', need: 2, fromPlayer: 0, fromTown: 2 }, { good: 'wood' }, { good: 'shards' }] });
    expect(w.forgeItem({ ...refused, ok: true, reason: '' })).toMatchObject({ ok: false, reason: 'The iron store is at its reserve' });
    expect(S.places.barn.bin.iron).toBe(reserve);
    // Three bars above the reserve: a piece that takes four is refused, one that takes two is made, and then one is left.
    level(w, 'barn', 'iron', reserve + 3);
    expect(w.quoteForge('dao:iron')).toMatchObject({ ok: false, reason: 'The iron store can spare 3 of the 4 iron this takes' });
    expect(w.forgeItem(w.quoteForge('spear:iron'))).toMatchObject({ ok: true, key: 'spear:iron' });
    expect(S.places.barn.bin.iron).toBe(reserve + 1);
    expect(S.places.forge.bin.iron).toBe(0);
    expect(w.quoteForge('spear:iron')).toMatchObject({ ok: false, reason: 'The iron store can spare 1 of the 2 iron this takes' });
    expect(w.forgeItem(w.quoteForge('staff:iron'))).toMatchObject({ ok: true, key: 'staff:iron' }); // 1 iron
    expect(S.places.barn.bin.iron).toBe(reserve);
    expect(w.quoteForge('staff:iron')).toMatchObject({ ok: false, reason: 'The iron store is at its reserve' });
    // The same for a reforge: tempering would have taken the reserve's iron, a reforge does not.
    expect(sim.temperQuote().ok).toBe(true);
    expect(w.quoteReforge(PRIMARY)).toMatchObject({ ok: false, reason: 'The iron store is at its reserve' });
    expect(w.reforgeItem({ ...w.quoteReforge(PRIMARY), ok: true, reason: '' }).ok).toBe(false);
    expect(S.places.barn.bin.iron).toBe(reserve);
    // Banked surplus is above the reserve too: it goes up to the forge before the barn is touched.
    level(w, 'surplus', 'iron', 2);
    expect(w.forgeItem(w.quoteForge('spear:iron'))).toMatchObject({ ok: true });
    expect(S.surplus.iron).toBe(0);
    expect(S.places.barn.bin.iron).toBe(reserve);
    expectHonest(w, 'reserve kept');
  });

  it('iron of the player\'s own is worked even when the store is at its reserve', () => {
    const w = morning(1, 10);
    standIn(w, REDSTONE);
    pay(w, 60);
    const got = w.buyGoods(w.quoteBuy('forge', 'iron', 2));
    expect(got).toMatchObject({ ok: true, qty: 2 });
    standIn(w, EMERALD);
    const sim = here(w), S = sim.state, reserve = reserveOf(S, sim.config, 'iron');
    sim.playerLoot({ shards: 6 });
    level(w, 'surplus', 'iron', 0);
    level(w, 'barn', 'iron', reserve - 4); // the store is short itself
    level(w, 'forge', 'iron', 0);
    const q = w.quoteForge('spear:iron');
    expect(q).toMatchObject({ ok: true, lines: [{ good: 'iron', need: 2, fromPlayer: 2, fromTown: 0, coin: 0 }, { good: 'wood' }, { good: 'shards' }] });
    expect(w.forgeItem(q).ok).toBe(true);
    expect(S.places.barn.bin.iron).toBe(reserve - 4);
    expect(w.state.player.pack.iron).toBe(0);
    expectHonest(w, 'own iron');
  });

  it('the player pays with coin they have, and needs room in the bag', () => {
    const w = morning(1);
    const q0 = w.quoteForge('staff:wood_bronze');
    expect(q0).toMatchObject({ ok: false, reason: `You need ${q0.total} coin (you have 0)`, labour: 3 });
    pay(w, q0.total - 1);
    expect(w.quoteForge('staff:wood_bronze').reason).toBe(`You need ${q0.total} coin (you have ${q0.total - 1})`);
    pay(w, 1);
    const core = coreOf(w);
    for (let i = 0; i < BAG_SLOTS; i++) expect(mintItem(core, 'staff:wood_bronze')).toBe(i);
    expect(w.quoteForge('staff:wood_bronze')).toMatchObject({ ok: false, reason: 'Your bag is full' });
    expect(w.forgeItem({ ...q0, ok: true, reason: '' })).toMatchObject({ ok: false, reason: 'Your bag is full' });
    expect(w.sellItem(w.quoteSellItem(bagSlot(3))).ok).toBe(true);
    expect(w.forgeItem(w.quoteForge('staff:wood_bronze'))).toMatchObject({ ok: true, bag: 3 });
    expectHonest(w, 'bag full');
  });

  it('refuses a stale quote', () => {
    const w = morning(1);
    pay(w, 80);
    const q = w.quoteForge('dao:wood_bronze');
    expect(q.ok).toBe(true);
    // The ask moved.
    w.state.settlements[EMERALD].prices.ore += 1;
    const purse = coin(w), view = goodsView(w);
    expect(w.forgeItem(q)).toEqual({ ok: false, reason: STALE, key: 'dao:wood_bronze', bag: -1, coin: 0 });
    // The player picked up ore since: the split changed.
    const q2 = w.quoteForge('dao:wood_bronze');
    here(w).playerLoot({ ore: 1 });
    expect(w.forgeItem(q2)).toMatchObject({ ok: false, reason: STALE });
    // A quote edited by hand.
    const q3 = w.quoteForge('dao:wood_bronze');
    expect(w.forgeItem({ ...q3, total: 1 })).toMatchObject({ ok: false, reason: STALE });
    expect(w.forgeItem({ ...q3, labour: 0 })).toMatchObject({ ok: false, reason: STALE });
    expect(w.forgeItem({ ...q3, lines: q3.lines.slice(1) })).toMatchObject({ ok: false, reason: STALE });
    expect(w.forgeItem({ ...q3, lines: q3.lines.map((l) => ({ ...l, coin: 0 })) })).toMatchObject({ ok: false, reason: STALE });
    expect(w.forgeItem({ ...q3, lines: undefined } as unknown as ForgeQuote)).toMatchObject({ ok: false, reason: STALE });
    expect(coin(w)).toBe(purse);
    expect(goodsView(w)).toEqual({ ...view, loot: { ore: 1, shards: 0, cores: 0 } });
    // In another town it is another town's quote.
    standIn(w, REDSTONE);
    expect(w.forgeItem(q3)).toMatchObject({ ok: false, reason: STALE });
    standIn(w, EMERALD);
    expect(w.forgeItem(w.quoteForge('dao:wood_bronze')).ok).toBe(true);
    expectHonest(w, 'stale forge quotes');
  });
});

describe('forge: the smith must be at his anvil', () => {
  it('no work is done outside his hours, while he is knocked out, or in a town without a smith', () => {
    const w = morning(1);
    here(w).playerLoot({ shards: 20 });
    pay(w, 60);
    expect(here(w).smithAtWork()).toEqual({ id: 3, name: 'Tie Dachui', working: true });
    expect(w.quoteForge('staff:wood_bronze').ok).toBe(true);
    expect(w.quoteReforge(PRIMARY).ok).toBe(true);
    const smith = here(w).state.villagers.find((v) => v.role === 'blacksmith')!;
    // Knocked out.
    smith.koMinutes = 30;
    expect(here(w).smithAtWork()!.working).toBe(false);
    expect(w.quoteForge('staff:wood_bronze')).toMatchObject({ ok: false, reason: SMITH_AWAY });
    expect(w.quoteReforge(PRIMARY)).toMatchObject({ ok: false, reason: SMITH_AWAY });
    smith.koMinutes = 0;
    const q = w.quoteForge('staff:wood_bronze'), r = w.quoteReforge(PRIMARY);
    expect(q.ok && r.ok).toBe(true);
    // After hours (the day shift works 06:15 to 17:30).
    w.tick(17 * 60 + 30 - (w.state.minute % DAY));
    expect(here(w).smithAtWork()!.working).toBe(false);
    expect(w.forgeItem(q)).toMatchObject({ ok: false, reason: SMITH_AWAY });
    expect(w.reforgeItem(r)).toMatchObject({ ok: false, reason: SMITH_AWAY });
    // The counter still trades: goods, spoils and the shelf need no smith.
    expect(w.quoteBuy('forge', 'tools', 1).reason).not.toBe(SMITH_AWAY);
    expect(w.quoteSellItem(PRIMARY).reason).not.toBe(SMITH_AWAY);
    // Next morning he is back.
    w.tick(DAY + 6 * 60 + 15 - (w.state.minute % DAY));
    expect(here(w).smithAtWork()!.working).toBe(true);
    expect(w.quoteForge('staff:wood_bronze').ok).toBe(true);
    // A town whose smith has left the trade has a cold forge.
    smith.role = 'farmer';
    expect(here(w).smithAtWork()).toBeNull();
    expect(w.quoteForge('staff:wood_bronze')).toMatchObject({ ok: false, reason: SMITH_AWAY });
    expect(w.quoteReforge(PRIMARY)).toMatchObject({ ok: false, reason: SMITH_AWAY });
    smith.role = 'blacksmith';
    expectHonest(w, 'smith hours');
  });

  it('a known robber gets no work done and sells nothing to the forge', () => {
    const w = morning(1, 10);
    here(w).playerLoot({ shards: 20 });
    pay(w, 60);
    expect(w.sellItem(w.quoteSellItem(LAUNCHER)).ok).toBe(true);
    w.postNews(EMERALD, { kind: 'stole_from', about: 'player', weight: 4, detail: 'a cultivator robbed the Green Banner cart' });
    const served = 'Emerald Hollow has heard of the robbery: nobody here will serve you';
    expect(w.quoteForge('staff:wood_bronze')).toMatchObject({ ok: false, reason: served });
    expect(w.quoteReforge(PRIMARY)).toMatchObject({ ok: false, reason: served });
    expect(w.quoteShelf(0)).toMatchObject({ ok: false, reason: served });
    expect(w.quoteSellItem(PRIMARY)).toMatchObject({ ok: false, reason: 'Emerald Hollow has heard whose goods these are' });
    expect(w.sellItem(w.quoteSellItem(PRIMARY)).ok).toBe(false);
    expect(w.buyShelf(w.quoteShelf(0)).ok).toBe(false);
    expect(w.state.settlements[EMERALD].shelf).toEqual(['qi_launcher_t1']);
    expectHonest(w, 'robber at the forge');
  });
});

describe('forge: reforging', () => {
  it('consumes exactly what tempering consumes, step for step, and pays the smith his fee', () => {
    // Twin realms: in one the sword is tempered as it always was, in the other the jian is reforged.
    const a = morning(4, 5), b = morning(4, 5);
    for (const w of [a, b]) {
      here(w).playerLoot({ shards: 60, cores: 4 });
      level(w, 'forge', 'iron', 25);
    }
    pay(b, 6 + 12 + 20);
    const cfg = defaultConfig();
    const fees = [6, 12, 20];
    expect(REFORGE.map((x) => x.labour)).toEqual(fees);
    for (let step = 1; step <= 3; step++) {
      const cost = cfg.temper[step - 1];
      expect({ shards: REFORGE[step - 1].shards, iron: REFORGE[step - 1].iron, cores: REFORGE[step - 1].cores }).toEqual({ shards: cost.shards, iron: cost.iron, cores: cost.cores });
      expect(here(a).playerTemper()).toMatchObject({ ok: true, tier: step });
      const from = meleeKey('jian', MATERIAL_TIERS[step - 1]), to = meleeKey('jian', MATERIAL_TIERS[step]);
      const lines: WorkLine[] = [
        { good: 'iron', need: cost.iron, fromPlayer: 0, fromTown: cost.iron, coin: 0 },
        { good: 'shards', need: cost.shards, fromPlayer: cost.shards, fromTown: 0, coin: 0 },
      ];
      if (cost.cores > 0) lines.push({ good: 'cores', need: cost.cores, fromPlayer: cost.cores, fromTown: 0, coin: 0 });
      const q = b.quoteReforge(PRIMARY);
      expect(q).toEqual({ ok: true, reason: '', slot: PRIMARY, from, to, settlement: EMERALD, lines, labour: fees[step - 1], total: fees[step - 1] });
      const smith = smithCoin(b), purse = coin(b), chest = treasury(b);
      expect(b.reforgeItem(q)).toEqual({ ok: true, reason: '', key: to, bag: -1, coin: fees[step - 1] });
      // Bin for bin, book for book, the two towns' goods are the same.
      expect(goodsView(b), `step ${step}`).toEqual(goodsView(a));
      expect(smithCoin(b)).toBe(smith + fees[step - 1]);
      expect(coin(b)).toBe(purse - fees[step - 1]);
      expect(treasury(b)).toBe(chest);
      // The item moved one material up where it lay; one fewer of the old key exists, one more of the new.
      expect(b.state.player.loadout.primary).toBe(to);
      expect(b.state.player.loadout.hand).toBe('primary');
      expect(minted(b, from)).toBe(0);
      expect(minted(b, to)).toBe(1);
      expect(here(a).state.player.swordTier).toBe(step);
      expect(here(b).state.player.swordTier).toBe(0);
      expectHonest(a, `tempered ${step}`);
      expectHonest(b, `reforged ${step}`);
    }
    expect(here(a).temperQuote()).toMatchObject({ ok: false, tier: 0 });
    expect(b.quoteReforge(PRIMARY)).toMatchObject({ ok: false, reason: 'Jade & Gold Jian can take no more', to: null, lines: [], labour: 0 });
    expect(here(b).state.player.loot).toEqual({ ore: 0, shards: 10, cores: 1 });
    expect(coin(b)).toBe(0);
  });

  it('when the smith\'s own bin is short the rest comes up from the stock above the reserve, as tempering takes it from the barn', () => {
    const a = morning(4, 5), b = morning(4, 5);
    for (const w of [a, b]) {
      const sim = here(w);
      sim.playerLoot({ shards: 6 });
      level(w, 'surplus', 'iron', 0);
      level(w, 'forge', 'iron', 1);
      level(w, 'barn', 'iron', reserveOf(sim.state, sim.config, 'iron') + 5);
    }
    pay(b, 6);
    expect(here(a).playerTemper().ok).toBe(true);
    expect(b.reforgeItem(b.quoteReforge(PRIMARY))).toMatchObject({ ok: true, key: 'jian:iron', coin: 6 });
    expect(goodsView(b)).toEqual(goodsView(a));
    expect(here(b).state.places.forge.bin.iron).toBe(0);
    expect(here(b).state.places.barn.bin.iron).toBe(reserveOf(here(b).state, here(b).config, 'iron') + 3);
    expectHonest(b, 'reforged from the barn');
  });

  it('works on any melee piece wherever it lies; launchers are not reforged', () => {
    const w = morning(1);
    const sim = here(w);
    sim.playerLoot({ shards: 30, cores: 2 });
    level(w, 'forge', 'iron', 30);
    pay(w, 40);
    const at = mintItem(coreOf(w), 'staff:iron');
    const q = w.quoteReforge(bagSlot(at));
    expect(q).toMatchObject({ ok: true, from: 'staff:iron', to: 'staff:spirit_steel', labour: 12, total: 12 });
    expect(q.lines.map((l) => [l.good, l.need])).toEqual([['iron', 6], ['shards', 14], ['cores', 1]]);
    expect(w.reforgeItem(q)).toMatchObject({ ok: true, key: 'staff:spirit_steel' });
    expect(w.state.player.loadout.bag[at]).toBe('staff:spirit_steel');
    expect(w.quoteReforge(LAUNCHER)).toMatchObject({ ok: false, reason: 'A launcher cannot be reforged', from: 'qi_launcher_t1', to: null });
    expect(w.quoteReforge(bagSlot(7))).toMatchObject({ ok: false, reason: 'Nothing there to reforge', from: null });
    expect(w.quoteReforge({ slot: 'secondary' })).toMatchObject({ ok: false, reason: 'Nothing there to reforge' });
    // What it lacks, in the order a tempering asks: shards, then cores; then the labour.
    expect(w.quoteReforge(bagSlot(at))).toMatchObject({ ok: false, reason: 'You need 30 spirit shards (you have 16)' });
    sim.playerLoot({ shards: 20 });
    expect(w.quoteReforge(bagSlot(at))).toMatchObject({ ok: false, reason: 'You need 2 Guardian Cores (you have 1)' });
    sim.playerLoot({ cores: 1 });
    expect(w.quoteReforge(bagSlot(at)).ok).toBe(true);
    here(w).transfer(PLAYER, TREASURY, coin(w) - 19, 'test gift');
    expect(w.quoteReforge(bagSlot(at))).toMatchObject({ ok: false, reason: 'You need 20 coin (you have 19)' });
    // A stale quote: the item moved, or it is not the piece that was quoted.
    pay(w, 1);
    const q2 = w.quoteReforge(bagSlot(at));
    expect(w.moveItem(bagSlot(at), { slot: 'secondary' }).ok).toBe(true);
    expect(w.reforgeItem(q2)).toMatchObject({ ok: false, reason: 'Nothing there to reforge' });
    expect(w.reforgeItem({ ...w.quoteReforge(PRIMARY), slot: { slot: 'secondary' } })).toMatchObject({ ok: false, reason: STALE });
    expect(w.reforgeItem({ ...w.quoteReforge({ slot: 'secondary' }), labour: 1 })).toMatchObject({ ok: false, reason: STALE });
    expect(w.reforgeItem(w.quoteReforge({ slot: 'secondary' }))).toMatchObject({ ok: true, key: 'staff:jade_gold' });
    expect(referenceValue('staff:jade_gold')).toBe(referenceValue('staff:iron') + (14 + 30 + 30 + 12) + (30 + 50 + 60 + 20));
    expectHonest(w, 'reforged in the bag');
  });
});

describe('forge: the Dragon-Maw Siege Launcher', () => {
  it('is made only at the Great Redstone Forge', () => {
    const w = morning(1);
    expect(GREAT_FORGE).toBe('Great Redstone Forge');
    expect(w.vendors().filter((v) => v.kind === 'forge').map((v) => v.name)).toEqual(['Iron Crane Forge', GREAT_FORGE]);
    expect(MADE.filter((k) => RECIPES[k]!.forge === 'redstone')).toEqual(['qi_launcher_t3']);
    const ready = (): void => {
      for (const g of TOWN_INPUTS) level(w, 'forge', g, 20);
      here(w).playerLoot({ shards: 40, cores: 3 });
      pay(w, 160);
    };
    ready();
    const q = w.quoteForge('qi_launcher_t3');
    expect(q).toMatchObject({ ok: false, reason: 'Only the Great Redstone Forge can make that', labour: 40 });
    expect(q.lines.map((l) => [l.good, l.need])).toEqual([['iron', 14], ['wood', 4], ['shards', 40], ['cores', 3]]);
    expect(w.forgeItem({ ...q, ok: true, reason: '' })).toMatchObject({ ok: false, reason: 'Only the Great Redstone Forge can make that' });
    // Every other piece, the Bronze Qi Cannon included, is made here.
    for (const key of MADE) if (key !== 'qi_launcher_t3') expect(w.quoteForge(key).reason, key).not.toMatch(/Redstone/);
    expect(w.quoteForge('qi_launcher_t2').ok).toBe(true);
    expect(here(w).state.player.loot.cores).toBe(3);
    standIn(w, REDSTONE);
    for (const g of TOWN_INPUTS) level(w, 'forge', g, 20);
    const made = w.forgeItem(w.quoteForge('qi_launcher_t3'));
    expect(made).toMatchObject({ ok: true, key: 'qi_launcher_t3' });
    expect(here(w).state.player.loot).toEqual({ ore: 0, shards: 0, cores: 0 });
    expect(w.moveItem(bagSlot(made.bag), LAUNCHER).ok).toBe(true);
    expect(w.state.player.loadout.launcher).toBe('qi_launcher_t3');
    expectHonest(w, 'siege launcher');
  });
});

describe('forge: the shelf', () => {
  it('buys a piece at half its reference value and sells it back at the whole', () => {
    const w = morning(1, 10);
    const key: ItemKey = 'jian:wood_bronze';
    expect(referenceValue(key)).toBe(9);
    const chest = treasury(w);
    const q = w.quoteSellItem(PRIMARY);
    expect(q).toEqual({ ok: true, reason: '', side: 'sell', settlement: EMERALD, key, slot: PRIMARY, index: -1, price: 4 });
    expect(w.sellItem(q)).toEqual({ ok: true, reason: '', key, bag: -1, coin: 4 });
    expect(coin(w)).toBe(4);
    expect(treasury(w)).toBe(chest - 4);
    expect(w.state.player.loadout.primary).toBeNull();
    expect(w.state.player.loadout.hand).toBe('fists');
    expect(w.state.settlements[EMERALD].shelf).toEqual([key]);
    expect(w.snapshot().settlements[EMERALD].shelf).toEqual([key]);
    expect(w.audit().items.find((x) => x.key === key)).toMatchObject({ minted: 1, held: 0, shelved: 1, ok: true });
    expectHonest(w, 'sold to the shelf');
    // The same quote again: there is nothing in the slot now.
    expect(w.sellItem(q)).toMatchObject({ ok: false, reason: 'Nothing there to sell' });
    // Buying it back costs the whole value.
    expect(w.quoteShelf(0)).toEqual({ ok: false, reason: 'You need 9 coin (you have 4)', side: 'buy', settlement: EMERALD, key, slot: null, index: 0, price: 9 });
    pay(w, 5);
    const back = w.quoteShelf(0);
    expect(back.ok).toBe(true);
    expect(w.buyShelf(back)).toEqual({ ok: true, reason: '', key, bag: 0, coin: 9 });
    expect(coin(w)).toBe(0);
    expect(treasury(w)).toBe(chest + 5);
    expect(w.state.settlements[EMERALD].shelf).toEqual([]);
    expect(w.state.player.loadout.bag[0]).toBe(key);
    expect(w.state.player.loadout.hand).toBe('fists'); // it is in the bag, not yet in a hand
    expect(w.moveItem(bagSlot(0), PRIMARY).ok).toBe(true);
    expect(w.state.player.loadout.hand).toBe('primary');
    expect(w.buyShelf(back)).toMatchObject({ ok: false, reason: 'The shelf has no such piece' });
    expect(w.quoteShelf(-1).ok).toBe(false);
    expect(w.quoteShelf(0.5).ok).toBe(false);
    expectHonest(w, 'bought back');
  });

  it('every piece sells for less than it costs to buy back', () => {
    for (const key of ITEM_KEYS) {
      const v = referenceValue(key);
      expect(v, key).toBeGreaterThan(0);
      expect(Math.floor(v / 2), key).toBeLessThan(v);
    }
  });

  it('pays only out of the coin above the treasury floor', () => {
    const w = morning(1, 10);
    const sim = here(w), floor = w.treasuryFloor(EMERALD);
    sim.transfer(TREASURY, 0, treasury(w) - floor - 3, 'test wage');
    expect(spareCoin(coreOf(w), EMERALD)).toBe(3);
    const q = w.quoteSellItem(PRIMARY);
    expect(q).toMatchObject({ ok: false, reason: 'The treasury is at its floor: it can pay 3 of 4 coin today', price: 4 });
    expect(w.sellItem({ ...q, ok: true, reason: '' })).toMatchObject({ ok: false, reason: 'The treasury is at its floor: it can pay 3 of 4 coin today' });
    expect(w.state.player.loadout.primary).toBe('jian:wood_bronze');
    expect(treasury(w)).toBe(floor + 3);
    sim.transfer(0, TREASURY, 1, 'test gift');
    expect(w.sellItem(w.quoteSellItem(PRIMARY))).toMatchObject({ ok: true, coin: 4 });
    expect(treasury(w)).toBe(floor);
    expect(w.quoteSellItem(LAUNCHER)).toMatchObject({ ok: false, reason: `The treasury is at its floor: it can pay 0 of ${Math.floor(referenceValue('qi_launcher_t1') / 2)} coin today` });
    expectHonest(w, 'shelf at the floor');
  });

  it('each town keeps its own shelf, in order, and a stale quote is refused', () => {
    const w = morning(1, 10);
    const core = coreOf(w);
    const a = mintItem(core, 'spear:wood_bronze'), b = mintItem(core, 'staff:wood_bronze');
    expect(w.sellItem(w.quoteSellItem(bagSlot(a))).ok).toBe(true);
    expect(w.sellItem(w.quoteSellItem(bagSlot(b))).ok).toBe(true);
    expect(w.state.settlements[EMERALD].shelf).toEqual(['spear:wood_bronze', 'staff:wood_bronze']);
    pay(w, 40);
    const first = w.quoteShelf(0), second = w.quoteShelf(1);
    expect([first.key, second.key]).toEqual(['spear:wood_bronze', 'staff:wood_bronze']);
    expect(w.buyShelf(first).ok).toBe(true);
    // The shelf closed up: place 0 is now the staff, place 1 is empty.
    expect(w.buyShelf(first)).toMatchObject({ ok: false, reason: STALE });
    expect(w.buyShelf(second)).toMatchObject({ ok: false, reason: 'The shelf has no such piece' });
    expect(w.buyShelf({ ...w.quoteShelf(0), price: 1 })).toMatchObject({ ok: false, reason: STALE });
    expect(w.sellItem({ ...w.quoteSellItem(PRIMARY), price: 40 })).toMatchObject({ ok: false, reason: STALE });
    expect(w.sellItem({ ...w.quoteSellItem(PRIMARY), slot: null })).toMatchObject({ ok: false, reason: STALE });
    expect(w.sellItem({ ...w.quoteSellItem(PRIMARY), side: 'buy' })).toMatchObject({ ok: false, reason: STALE });
    // Redstone Gorge's shelf is its own.
    standIn(w, REDSTONE);
    expect(w.quoteShelf(0)).toMatchObject({ ok: false, reason: 'The shelf has no such piece', key: null });
    expect(w.buyShelf(w.quoteShelf(0)).ok).toBe(false);
    if (spareCoin(core, REDSTONE) >= 4) {
      expect(w.sellItem(w.quoteSellItem(PRIMARY)).ok).toBe(true);
      expect(w.state.settlements[REDSTONE].shelf).toEqual(['jian:wood_bronze']);
    }
    expect(w.state.settlements[EMERALD].shelf).toEqual(['staff:wood_bronze']);
    expectHonest(w, 'two shelves');
    // The shelves and the count of what was made survive a save.
    const again = restoreWorldSim(w.serialize());
    expect(again.state.settlements.map((s) => s.shelf)).toEqual(w.state.settlements.map((s) => s.shelf));
    expect(again.state.items).toEqual(w.state.items);
    expect(again.hash()).toBe(w.hash());
    expectHonest(again, 'restored shelves');
    standIn(again, EMERALD);
    const q = again.quoteShelf(0);
    expect(q).toMatchObject({ ok: true, key: 'staff:wood_bronze', price: referenceValue('staff:wood_bronze') });
    expect(again.buyShelf(q).ok).toBe(true);
    expectHonest(again, 'bought from a restored shelf');
  });

  it('a piece commissioned and sold straight back loses coin in the realm as on paper', () => {
    const w = morning(1);
    here(w).playerLoot({ shards: 6 });
    pay(w, 60);
    const start = coin(w);
    const made = w.forgeItem(w.quoteForge('jian:iron'));
    expect(made.ok).toBe(true);
    const sale = w.sellItem(w.quoteSellItem(bagSlot(made.bag)));
    if (sale.ok) expect(sale.coin).toBe(Math.floor(referenceValue('jian:iron') / 2));
    expect(coin(w)).toBeLessThan(start);
    expectHonest(w, 'made and sold back');
  });
});

describe('forge: a realm nobody touches is what it was before the counters existed', () => {
  /** `WorldSim.hash()` at 05:30 on days 10, 40 and 100, recorded before M1's economy work began. */
  const BASELINE: Record<number, [string, string, string]> = {
    1: ['1092e5cbc2f1ace8', 'd695ac5d407b5cb0', '17510a0a4aa320dd'],
    7: ['380429cbd0dfddfe', '5441780716f8bbec', '7fa5d7b2aea12807'],
    42: ['03ea5c7b591f8ec7', 'c7b1946e5ad0f437', '4bcef04759414496'],
  };

  for (const seed of [1, 7, 42]) {
    it(`seed ${seed}: a headless 100-day run with no player actions is hash-identical to the baseline`, () => {
      const w = createWorldSim({ seed });
      const got: string[] = [];
      for (const day of [10, 40, 100]) {
        w.tick(330 + day * DAY - w.state.minute);
        got.push(w.hash());
      }
      expect(got).toEqual(BASELINE[seed]);
      // Nothing was made, sold or shelved, and the books balance.
      expect(Object.values(w.state.items.minted).reduce((a, b) => a + b, 0)).toBe(2);
      expect(w.state.settlements.every((s) => s.shelf.length === 0)).toBe(true);
      expect(w.snapshot().balanced).toBe(true);
      expectHonest(w, `seed ${seed} day 100`);
    }, 20_000);
  }
});
