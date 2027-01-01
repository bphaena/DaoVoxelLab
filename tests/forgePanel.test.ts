/**
 * The smith's book (M1 plan §11.3, §11.5): the Forge's Commission, Reforge and Shelf tabs over the
 * realm sim's forge quotes, the `T` key that opens them, and the README tables they are read from.
 *
 * The panel's model decides nothing: a cell is `quoteForge`, a card is the quote's own lines, a
 * click hands the same quote back. The realm's identities are recomputed from raw state
 * (`expectHonest`) after every scripted click, and no coin is made or lost by any of them.
 */
import { describe, expect, it } from 'vitest';
import type { CounterKindId, GearSlotId } from '../src/gearTypes';
import { COUNTER_REACH, CounterDesk, FORGE_BOOK_REACH, isCounterCmd } from '../src/npc/gear/CounterDesk';
import { CounterModel } from '../src/npc/gear/counterModel';
import { FORGE_TIERS, HELD_SLOTS, INPUT_LABEL, RECIPE_KEYS, commissionCard, pieceRows, recipeGrid, reforgeCard, sellRows, shelfRows, slotWhere } from '../src/npc/gear/forgeModel';
import { slotRef } from '../src/npc/gear/gearModel';
import { DAY, PLAYER, TREASURY, defaultConfig } from '../src/sim';
import type { Good } from '../src/sim';
import { consume, produce } from '../src/sim/goods';
import {
  BAG_SLOTS, CLASS_NAMES, GREAT_FORGE, INPUT_VALUE, ITEM_KEYS, LAUNCHER_IDS, MATERIAL_TIERS, PRIMARY, RECIPES, RECIPE_INPUTS, REFORGE, TIER_NAMES, TOWN_INPUTS, WEAPON_CLASSES,
  bagSlot, createWorldSim, defaultWorldSpec, isLauncher, itemName, meleeKey, referenceValue, reforgeValue, slotItem,
} from '../src/sim/world';
import type { ItemKey, Vendor, WorldSim } from '../src/sim/world';
import { CONTROLS } from '../src/ui/controls';
import { MousePanels } from '../src/ui/mousePanels';
import { expectHonest } from './worldChecks';

const SOURCES = import.meta.glob(
  ['../src/ui/Trade.ts', '../src/ui/Village.ts', '../src/ui/gearStyles.ts', '../src/npc/gear/*.ts', '../src/gearTypes.ts', '../src/npc/realm/SettlementView.ts', '../src/npc/society/Talk.ts', '../src/npc/society/Society.ts', '../src/npc/index.ts'],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>;
const README = (import.meta.glob('../README.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)['../README.md'];
const src = (name: string): string => {
  const hit = Object.keys(SOURCES).find((k) => k.endsWith(name));
  expect(hit, name).toBeTruthy();
  return SOURCES[hit!];
};

const EMERALD = 0, REDSTONE = 1;
const SMITH_AWAY = 'The smith is not at the forge';

/** A realm on day `day` at 10:00: both smiths are at their anvils. */
function morning(seed = 7, day = 3): WorldSim {
  const spec = defaultWorldSpec();
  spec.rules = { macro: { auto: false }, threats: { ambushPct: { bandits: 0, cultists: 0, wolves: 0, boar: 0 } } };
  const w = createWorldSim({ seed, spec });
  w.tick(day * DAY + 600 - w.state.minute);
  w.drainEvents();
  return w;
}

const vendorOf = (w: WorldSim, town: number, kind: CounterKindId): Vendor => w.vendors().find((v) => v.settlement === town && v.kind === kind)!;
const here = (w: WorldSim) => w.settlements[w.state.player.settlement].sim;
const purse = (w: WorldSim) => here(w).state.player;
const realmCoin = (w: WorldSim): number => w.audit().coinTotal;
const minted = (w: WorldSim, key: ItemKey): number => w.state.items.minted[key];

/** Walk the player to a town the way a body reports it: the purse travels with them. */
function go(w: WorldSim, town: number): void {
  const v = vendorOf(w, town, 'forge');
  w.report({ type: 'playerAt', x: v.at.x, z: v.at.z });
  expect(w.state.player.settlement).toBe(town);
}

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

/** Set the forge bin of the player's town to an exact level, honestly (produced or consumed in its books). */
function level(w: WorldSim, good: Good, to: number): void {
  const S = here(w).state, have = S.places.forge.bin[good];
  S.places.forge.bin[good] = to;
  if (to > have) produce(S, good, to - have);
  else consume(S, good, have - to);
}

function books(w: WorldSim, label: string): void {
  expectHonest(w, label);
  const snap = w.snapshot();
  expect(snap.balanced, `books balance ${label}`).toBe(true);
  expect(snap.audit.itemsOk, `items ${label}`).toBe(true);
}

/** The smith's book of a town, open at a tab. */
function book(w: WorldSim, town: number, tab: 'commission' | 'reforge' | 'shelf' = 'commission'): CounterModel {
  if (w.state.player.settlement !== town) go(w, town);
  const m = new CounterModel(w);
  m.openAt(vendorOf(w, town, 'forge'), tab);
  return m;
}

// ---------------------------------------------------------------------------- the commission grid

describe('forge panel: the Commission tab is every recipe, each with the sim\'s own quote', () => {
  it('lists every recipe once: a row a weapon class, a column a material, and the three launchers', () => {
    expect(RECIPE_KEYS).toEqual(ITEM_KEYS.filter((k) => !!RECIPES[k]));
    expect(RECIPE_KEYS).toHaveLength(15);
    expect(FORGE_TIERS).toEqual(['wood_bronze', 'iron']);
    const w = morning();
    for (const town of [EMERALD, REDSTONE]) {
      const H = book(w, town).hud;
      expect(H.tabs.map((t) => t.id)).toEqual(['counter', 'commission', 'reforge', 'shelf']);
      expect(H.tab).toBe('commission');
      expect(H.tiers).toEqual(FORGE_TIERS.map((t) => TIER_NAMES[t]));
      expect(H.recipes.map((r) => r.label)).toEqual(WEAPON_CLASSES.map((c) => CLASS_NAMES[c]));
      const shown: string[] = [];
      for (const row of H.recipes) for (const c of row.cells) if (c) shown.push(c.key);
      for (const c of H.launchers) shown.push(c.key);
      expect(shown.sort()).toEqual([...RECIPE_KEYS].sort());
      expect(H.launchers.map((c) => c.key)).toEqual([...LAUNCHER_IDS]);
      for (const row of H.recipes) {
        for (const c of row.cells) {
          if (!c) continue;
          const q = w.quoteForge(c.key as ItemKey);
          expect([c.name, c.total, c.ok, c.why], c.key).toEqual([itemName(c.key as ItemKey), q.total, q.ok, q.reason]);
        }
      }
      for (const c of H.launchers) {
        const q = w.quoteForge(c.key as ItemKey);
        expect([c.total, c.ok, c.why], c.key).toEqual([q.total, q.ok, q.reason]);
      }
    }
  });

  it('the card of every recipe is the quote, line for line: what it needs, yours, the town\'s, the coin, the labour, the total', () => {
    const w = morning();
    for (const town of [EMERALD, REDSTONE]) {
      const m = book(w, town);
      here(w).playerLoot({ shards: 7 }); // enough for a quench, not for a launcher
      // A stick of the player's own, bought at the stalls: it goes in before the town's.
      pay(w, 10);
      expect(w.buyGoods(w.quoteBuy('market', 'wood', 1)).ok).toBe(true);
      expect(w.state.player.pack.wood).toBeGreaterThanOrEqual(1);
      m.refresh();
      for (const key of RECIPE_KEYS) {
        m.dispatch({ type: 'recipe', key });
        const card = m.hud.work!, q = w.quoteForge(key), r = RECIPES[key]!;
        expect(card.kind).toBe('commission');
        expect(card.id).toBe(key);
        expect(card.title).toBe(itemName(key));
        expect(card.lines.map((l) => [l.good, l.need, l.yours, l.town, l.coin]), key).toEqual(q.lines.map((l) => [l.good, l.need, l.fromPlayer, l.fromTown, l.coin]));
        expect(card.lines.map((l) => l.good)).toEqual(RECIPE_INPUTS.filter((g) => (r[g] ?? 0) > 0));
        for (const l of card.lines) {
          expect(l.label).toBe(INPUT_LABEL[l.good]);
          expect(l.ownOnly).toBe(l.good === 'shards' || l.good === 'cores');
          if (l.ownOnly) expect(l.town).toBe(0); // no town stocks shards or cores
          expect(l.short).toBe(l.ownOnly && l.yours < l.need);
        }
        expect([card.labour, card.total, card.ok, card.why]).toEqual([r.labour, q.total, q.ok, q.reason]);
        expect(card.total).toBe(card.labour + card.lines.reduce((n, l) => n + l.coin, 0));
        expect(card.action).toBe(`Commission · ${q.total} coin`);
        // The selected cell is the one the card is of.
        const cells = [...m.hud.recipes.flatMap((row) => row.cells), ...m.hud.launchers].filter((c) => c && c.selected);
        expect(cells.map((c) => c!.key)).toEqual([key]);
      }
      books(w, `quotes in town ${town}`);
    }
  });

  it('a refused recipe says why in the sim\'s words: no shards, no coin, the wrong forge', () => {
    const w = morning();
    const m = book(w, EMERALD);
    const cell = (key: string) => [...m.hud.recipes.flatMap((r) => r.cells), ...m.hud.launchers].find((c) => c && c.key === key)!;
    for (const g of TOWN_INPUTS) level(w, g, 20);
    m.refresh();
    // An empty pouch: the quench of a Forged Iron blade is the player's own to bring.
    m.dispatch({ type: 'recipe', key: 'jian:iron' });
    expect(m.hud.work).toMatchObject({ ok: false, why: 'You need 6 spirit shards (you have 0)' });
    expect(m.hud.work!.lines.find((l) => l.good === 'shards')).toMatchObject({ need: 6, yours: 0, town: 0, short: true });
    expect(cell('jian:iron')).toMatchObject({ ok: false, why: 'You need 6 spirit shards (you have 0)' });
    // No coin: the labour alone is more than an empty purse.
    m.dispatch({ type: 'recipe', key: 'staff:wood_bronze' });
    const q = w.quoteForge('staff:wood_bronze');
    expect(purse(w).coin).toBe(0);
    expect(m.hud.work).toMatchObject({ ok: false, why: `You need ${q.total} coin (you have 0)` });
    // The Dragon-Maw is made at one forge only.
    m.dispatch({ type: 'recipe', key: 'qi_launcher_t3' });
    expect(m.hud.work).toMatchObject({ ok: false, why: `Only the ${GREAT_FORGE} can make that`, labour: RECIPES.qi_launcher_t3!.labour });
    expect(m.hud.work!.lines.map((l) => [l.good, l.need])).toEqual([['iron', 14], ['wood', 4], ['shards', 40], ['cores', 3]]);
    // A click on a refused quote changes nothing and answers with the same words.
    const coin0 = realmCoin(w), made = minted(w, 'qi_launcher_t3');
    const out = m.dispatch({ type: 'commission', key: 'qi_launcher_t3' });
    expect(out).toMatchObject({ ok: false, text: `Only the ${GREAT_FORGE} can make that` });
    expect(m.hud.note).toBe(out.text);
    expect(m.hud.noteTone).toBe('bad');
    expect(minted(w, 'qi_launcher_t3')).toBe(made);
    expect(realmCoin(w)).toBe(coin0);
    books(w, 'refused commissions');
    // In Redstone the same recipe is only short of what it takes.
    const r = book(w, REDSTONE);
    for (const g of TOWN_INPUTS) level(w, g, 20);
    r.dispatch({ type: 'recipe', key: 'qi_launcher_t3' });
    expect(r.hud.name).toBe(GREAT_FORGE);
    expect(r.hud.work!.why).not.toMatch(/Great Redstone Forge/);
    expect(r.hud.work!.why).toBe('You need 40 spirit shards (you have 0)');
  });

  it('a commission is the sim\'s forge door: inputs consumed, the coin to the town and its smith, one item minted into the bag', () => {
    const w = morning();
    const m = book(w, EMERALD);
    here(w).playerLoot({ shards: 10 });
    for (const g of TOWN_INPUTS) level(w, g, 12);
    pay(w, 120);
    const coin0 = realmCoin(w);
    let bagged = 0;
    for (const key of ['jian:iron', 'staff:wood_bronze'] as ItemKey[]) {
      m.dispatch({ type: 'recipe', key });
      const q = w.quoteForge(key), c0 = purse(w).coin, t0 = here(w).state.treasury, made = minted(w, key);
      expect(q.ok, q.reason).toBe(true);
      expect(m.hud.work!.ok).toBe(true);
      const out = m.dispatch({ type: 'commission', key });
      expect(out).toEqual({ ok: true, text: `${itemName(key)} made for ${q.total} coin: it is in your weapon bag`, heal: 0, forged: true });
      expect(m.hud.note).toBe(out.text);
      expect(m.hud.noteTone).toBe('good');
      expect(purse(w).coin).toBe(c0 - q.total);
      expect(here(w).state.treasury).toBe(t0 + q.total - q.labour);
      expect(minted(w, key)).toBe(made + 1);
      expect(slotItem(w.state.player.loadout, bagSlot(bagged))).toBe(key);
      expect(m.hud.sellable.some((r) => r.slot === `bag:${bagged}` && r.item.key === key)).toBe(true);
      bagged++;
      expect(realmCoin(w)).toBe(coin0);
      books(w, `commissioned ${key}`);
    }
    // The shards went into the first blade: the card of another now reads short.
    m.dispatch({ type: 'recipe', key: 'dao:iron' });
    expect(purse(w).loot.shards).toBe(4);
    expect(m.hud.work).toMatchObject({ ok: false, why: 'You need 6 spirit shards (you have 4)' });
  });

  it('a full bag and an absent smith refuse every recipe, in the panel as in the sim', () => {
    const w = morning();
    const m = book(w, EMERALD);
    pay(w, 40);
    const L = w.state.player.loadout;
    // Staging: a bag full of staves, counted as the forge's mint counts them.
    for (let i = 0; i < BAG_SLOTS; i++) {
      L.bag[i] = 'staff:wood_bronze';
      w.state.items.minted['staff:wood_bronze'] += 1;
    }
    m.refresh(true);
    m.dispatch({ type: 'recipe', key: 'staff:wood_bronze' });
    expect(m.hud.work).toMatchObject({ ok: false, why: 'Your bag is full' });
    expect(m.dispatch({ type: 'commission', key: 'staff:wood_bronze' })).toMatchObject({ ok: false, text: 'Your bag is full' });
    L.bag[5] = null;
    w.state.items.minted['staff:wood_bronze'] -= 1;
    m.refresh();
    expect(m.hud.work!.ok).toBe(true); // the panel follows the bag without being told
    expect(m.hud.smithAtWork).toBe(true);
    expect(m.hud.smith).toBe('Tie Dachui is at the anvil.');
    // After hours the forge is cold: the recipes are still listed, every one refused.
    w.tick(19 * 60 - (w.state.minute % DAY));
    m.refresh();
    expect(m.hud.smithAtWork).toBe(false);
    expect(m.hud.smith).toMatch(/^Tie Dachui is away from the anvil/);
    for (const row of m.hud.recipes) for (const c of row.cells) expect(c).toMatchObject({ ok: false, why: SMITH_AWAY });
    expect(m.hud.work).toMatchObject({ ok: false, why: SMITH_AWAY });
    expect(m.dispatch({ type: 'commission', key: 'staff:wood_bronze' })).toMatchObject({ ok: false, text: SMITH_AWAY });
    // The shelf needs no smith.
    m.dispatch({ type: 'tab', tab: 'shelf' });
    expect(m.hud.sellable.find((r) => r.slot === 'primary')!.ok).toBe(true);
    books(w, 'after hours');
  });
});

// ---------------------------------------------------------------------------- reforging

describe('forge panel: the Reforge tab', () => {
  it('lists every melee piece held, wherever it lies, with the step the sim would take it', () => {
    const w = morning();
    const L = w.state.player.loadout;
    L.bag[0] = 'spear:iron';
    w.state.items.minted['spear:iron'] += 1;
    L.bag[3] = 'dao:jade_gold';
    w.state.items.minted['dao:jade_gold'] += 1;
    const m = book(w, EMERALD, 'reforge');
    const rows = m.hud.pieces;
    expect(rows.map((r) => r.slot)).toEqual(['primary', 'bag:0', 'bag:3']); // the launcher is not a blade
    expect(rows.map((r) => r.where)).toEqual(['Primary', 'Bag 1', 'Bag 4']);
    for (const r of rows) {
      const q = w.quoteReforge(slotRef(r.slot)!);
      expect([r.item.key, r.to, r.labour, r.ok, r.why], r.slot).toEqual([q.from, q.to ? itemName(q.to) : '', q.labour, q.ok, q.reason]);
    }
    expect(rows[0]).toMatchObject({ to: 'Forged Iron Jian', labour: REFORGE[0].labour, selected: true });
    expect(rows[1]).toMatchObject({ to: 'Spirit Steel Red-Tassel Spear', labour: REFORGE[1].labour });
    expect(rows[2]).toMatchObject({ to: '', ok: false, why: `${itemName('dao:jade_gold')} can take no more` });
    expect(pieceRows(w, null).every((r) => !r.selected)).toBe(true);
    expect(HELD_SLOTS).toHaveLength(3 + BAG_SLOTS);
    expect(slotWhere('launcher')).toBe('Qi Launcher');
    // The card is the selected piece's quote.
    const card = m.hud.work!, q = w.quoteReforge(PRIMARY);
    expect(card).toMatchObject({ kind: 'reforge', id: 'primary', title: 'Wood & Bronze Jian → Forged Iron Jian', labour: q.labour, total: q.total, ok: false, why: 'You need 6 spirit shards (you have 0)' });
    expect(card.lines.map((l) => [l.good, l.need, l.yours, l.town, l.coin])).toEqual(q.lines.map((l) => [l.good, l.need, l.fromPlayer, l.fromTown, l.coin]));
    expect(card.total).toBe(card.labour); // the town's iron is not charged
    expect(card.action).toBe(`Reforge · ${q.total} coin`);
    m.dispatch({ type: 'piece', slot: 'bag:3' });
    expect(m.hud.work).toMatchObject({ id: 'bag:3', title: itemName('dao:jade_gold'), ok: false });
    expect(m.hud.pieces.map((r) => r.selected)).toEqual([false, false, true]);
    // A launcher has no card of its own in the list, and the sim says why if asked.
    expect(m.dispatch({ type: 'reforge', slot: 'launcher' })).toMatchObject({ ok: false, text: 'A launcher cannot be reforged' });
    expect(reforgeCard(w, 'bag:9')).toBeNull();
    books(w, 'reforge rows');
  });

  it('reforging takes the piece one step where it lies, all the way to Jade & Gold, with the books balanced at each', () => {
    const w = morning();
    const m = book(w, EMERALD, 'reforge');
    here(w).playerLoot({ shards: REFORGE.reduce((n, s) => n + s.shards, 0), cores: REFORGE.reduce((n, s) => n + s.cores, 0) });
    level(w, 'iron', REFORGE.reduce((n, s) => n + s.iron, 0) + 2);
    pay(w, REFORGE.reduce((n, s) => n + s.labour, 0));
    const coin0 = realmCoin(w), smith = here(w).state.villagers.find((v) => v.role === 'blacksmith')!;
    for (let step = 0; step < REFORGE.length; step++) {
      const from = meleeKey('jian', MATERIAL_TIERS[step]), to = meleeKey('jian', MATERIAL_TIERS[step + 1]);
      m.refresh();
      const card = m.hud.work!;
      expect(card).toMatchObject({ title: `${itemName(from)} → ${itemName(to)}`, ok: true, labour: REFORGE[step].labour, total: REFORGE[step].labour });
      const c0 = purse(w).coin, s0 = smith.coin, n0 = minted(w, to), f0 = minted(w, from);
      const out = m.dispatch({ type: 'reforge', slot: 'primary' });
      expect(out).toEqual({ ok: true, text: `Reforged for ${REFORGE[step].labour} coin: ${itemName(to)}`, heal: 0, forged: true });
      expect(w.state.player.loadout.primary).toBe(to);
      expect(purse(w).coin).toBe(c0 - REFORGE[step].labour);
      expect(smith.coin).toBe(s0 + REFORGE[step].labour);
      expect([minted(w, to) - n0, minted(w, from) - f0]).toEqual([1, -1]); // the same piece, one step on
      expect(realmCoin(w)).toBe(coin0);
      books(w, `reforged to ${to}`);
    }
    expect(purse(w).loot).toEqual({ ore: 0, shards: 0, cores: 0 });
    m.refresh();
    expect(m.hud.work).toMatchObject({ ok: false, why: `${itemName('jian:jade_gold')} can take no more` });
    expect(m.dispatch({ type: 'reforge', slot: 'primary' })).toMatchObject({ ok: false });
  });
});

// ---------------------------------------------------------------------------- the shelf

describe('forge panel: the Shelf tab', () => {
  it('buys a weapon at half its worth, shelves it, and sells it back at the whole', () => {
    const w = morning(7, 1);
    const m = book(w, EMERALD, 'shelf');
    const L = w.state.player.loadout;
    L.bag[2] = 'greatsword:iron';
    w.state.items.minted['greatsword:iron'] += 1;
    m.refresh(true);
    expect(m.hud.shelf).toEqual([]);
    expect(m.hud.sellable.map((r) => r.slot)).toEqual(['primary', 'launcher', 'bag:2']);
    for (const r of m.hud.sellable) {
      const q = w.quoteSellItem(slotRef(r.slot as GearSlotId)!);
      expect([r.item.key, r.price, r.ok, r.why], String(r.slot)).toEqual([q.key, q.price, q.ok, q.reason]);
      expect(r.price).toBe(Math.floor(referenceValue(r.item.key as ItemKey) / 2));
    }
    expect(sellRows(w)).toEqual(m.hud.sellable);
    const coin0 = realmCoin(w), c0 = purse(w).coin, t0 = here(w).state.treasury, worth = referenceValue('greatsword:iron');
    const sold = m.dispatch({ type: 'sellItem', slot: 'bag:2' });
    expect(sold).toEqual({ ok: true, text: `Sold Forged Iron Zhanmadao for ${Math.floor(worth / 2)} coin: it is on the shelf`, heal: 0 });
    expect(L.bag[2]).toBeNull();
    expect(w.state.settlements[EMERALD].shelf).toEqual(['greatsword:iron']);
    expect(purse(w).coin).toBe(c0 + Math.floor(worth / 2));
    expect(here(w).state.treasury).toBe(t0 - Math.floor(worth / 2));
    expect(realmCoin(w)).toBe(coin0);
    books(w, 'sold to the shelf');
    // It is on the shelf at its full worth: more than the player was just paid.
    expect(m.hud.shelf).toHaveLength(1);
    expect(m.hud.shelf[0]).toMatchObject({ index: 0, price: worth, ok: false, why: `You need ${worth} coin (you have ${purse(w).coin})` });
    expect(shelfRows(w)).toEqual(m.hud.shelf);
    expect(m.dispatch({ type: 'shelfBuy', index: 0 })).toMatchObject({ ok: false, text: `You need ${worth} coin (you have ${purse(w).coin})` });
    pay(w, worth);
    const back = m.dispatch({ type: 'shelfBuy', index: 0 });
    expect(back).toEqual({ ok: true, text: `Bought Forged Iron Zhanmadao off the shelf for ${worth} coin`, heal: 0 });
    expect(w.state.settlements[EMERALD].shelf).toEqual([]);
    expect(L.bag[0]).toBe('greatsword:iron'); // the first free cell
    expect(m.hud.shelf).toEqual([]);
    expect(realmCoin(w)).toBe(coin0);
    expect(minted(w, 'greatsword:iron')).toBe(1); // sold and bought back: never made twice
    books(w, 'bought back');
    // Nothing on an empty shelf, nothing in an empty cell.
    expect(m.dispatch({ type: 'shelfBuy', index: 0 }).ok).toBe(false);
    expect(m.dispatch({ type: 'sellItem', slot: 'bag:7' })).toMatchObject({ ok: false, text: 'Nothing there to sell' });
    books(w, 'refused shelf trades');
  });

  it('each town keeps its own shelf', () => {
    const w = morning(7, 1);
    const m = book(w, EMERALD, 'shelf');
    expect(m.dispatch({ type: 'sellItem', slot: 'launcher' }).ok).toBe(true);
    expect(m.hud.shelf.map((r) => r.item.key)).toEqual(['qi_launcher_t1']);
    m.close();
    const r = book(w, REDSTONE, 'shelf');
    expect(r.hud.name).toBe(GREAT_FORGE);
    expect(r.hud.shelf).toEqual([]);
    expect(r.hud.sellable.map((x) => x.slot)).toEqual(['primary']);
    books(w, 'two shelves');
  });
});

// ---------------------------------------------------------------------------- a long run at the anvil

describe('forge panel: a hundred days of commissions, reforging and the shelf', () => {
  it('never makes or loses a coin, never mints an item the forge did not make, and the books balance every day', () => {
    const w = morning(11, 1);
    const coin0 = realmCoin(w);
    let made = 0, reforged = 0, sold = 0, bought = 0, refused = 0;
    const tally = (ok: boolean): boolean => {
      if (!ok) refused++;
      return ok;
    };
    for (let day = 1; day <= 100; day++) {
      const town = day % 9 < 6 ? EMERALD : REDSTONE;
      const m = book(w, town);
      if (day % 3 === 0) here(w).playerLoot({ shards: 5 });           // what the cave dropped
      if (purse(w).coin < 30) pay(w, 12);                               // a day's odd jobs, out of the townsfolk's purses
      if (day % 25 === 0) here(w).playerLoot({ cores: 1 });
      const key = RECIPE_KEYS[day % RECIPE_KEYS.length];
      if (tally(m.dispatch({ type: 'commission', key }).ok)) made++;
      m.dispatch({ type: 'tab', tab: 'reforge' });
      const piece = m.hud.pieces[day % Math.max(1, m.hud.pieces.length)];
      if (piece && tally(m.dispatch({ type: 'reforge', slot: piece.slot }).ok)) reforged++;
      m.dispatch({ type: 'tab', tab: 'shelf' });
      if (day % 2 === 0) {
        const row = m.hud.sellable.find((r) => r.slot && r.slot.startsWith('bag:'));
        if (row && tally(m.dispatch({ type: 'sellItem', slot: row.slot! }).ok)) sold++;
      }
      if (day % 5 === 0 && m.hud.shelf.length && tally(m.dispatch({ type: 'shelfBuy', index: 0 }).ok)) bought++;
      m.close();
      expect(realmCoin(w), `coin on day ${day}`).toBe(coin0);
      books(w, `day ${day}`);
      w.tick(DAY);
    }
    // The run did real work of every kind, and was also told no.
    expect(made).toBeGreaterThan(5);
    expect(sold).toBeGreaterThan(5);
    expect(bought).toBeGreaterThan(0);
    expect(reforged).toBeGreaterThan(0);
    expect(refused).toBeGreaterThan(0);
    // Every weapon that exists is held or shelved, and was made by a forge (or is the starter kit).
    const L = w.state.player.loadout;
    const held = [L.primary, L.secondary, L.launcher, ...L.bag].filter((k): k is ItemKey => !!k);
    const shelved = w.state.settlements.flatMap((s) => s.shelf);
    const total = Object.values(w.state.items.minted).reduce((n, k) => n + k, 0);
    expect(held.length + shelved.length).toBe(total);
    expect(total).toBe(2 + made);
  }, 20_000);
});

// ---------------------------------------------------------------------------- the T key

function deskRig(w: WorldSim) {
  const pressed = new Set<string>();
  const toasts: string[] = [];
  const sounds: string[] = [];
  const player = { state: { position: { x: 0, y: 9, z: 0 }, flying: false, hp: 100, maxHp: 100 }, heal: () => {} };
  const ctx = {
    game: { mousePanel: false },
    input: { pressed: (c: string) => pressed.has(c), rawPressed: (c: string) => pressed.has(c), exitLock: () => {}, requestLock: () => {} },
    events: { on: () => {} },
    audio: { play: (name: string) => void sounds.push(name) },
    hud: { toast: (t: string) => void toasts.push(t) },
    player,
  };
  const realmLike = { world: w, get here() { return w.state.player.settlement; } };
  const panels = new MousePanels(ctx);
  const desk = new CounterDesk(ctx as never, realmLike as never, panels);
  const site = (id: number) => ({ id, runtime: { actors: [], pump: () => {}, manifest: { places: {} } } });
  const stand = (v: Vendor, dx = 0) => Object.assign(player.state.position, { x: v.at.x + 0.5 + dx, y: 9, z: v.at.z + 0.5 });
  const frame = (key?: string) => {
    pressed.clear();
    if (key) pressed.add(key);
    desk.update();
  };
  return { desk, panels, toasts, sounds, stand, frame, site };
}

describe('forge panel: T opens the smith\'s book', () => {
  it('opens at the Commission tab within the forge desk\'s reach, in the town the player is in', () => {
    const w = morning();
    go(w, EMERALD);
    const R = deskRig(w), v = vendorOf(w, EMERALD, 'forge');
    expect(FORGE_BOOK_REACH).toBeGreaterThan(COUNTER_REACH.forge);
    R.stand(v, FORGE_BOOK_REACH + 4);
    R.desk.openForge(R.site(EMERALD));
    expect(R.desk.open).toBe(false);
    R.stand(v, FORGE_BOOK_REACH - 0.5);
    R.desk.openForge(R.site(REDSTONE)); // the other town's view is not where the player is
    expect(R.desk.open).toBe(false);
    R.desk.openForge(R.site(EMERALD));
    expect(R.desk.open).toBe(true);
    expect(R.panels.any).toBe(true);
    expect(R.desk.model.hud).toMatchObject({ kind: 'forge', name: 'Iron Crane Forge', tab: 'commission' });
    expect(R.desk.model.hud.work!.kind).toBe('commission');
    // The book stays open where T opened it, and shuts a few steps further on.
    R.frame();
    R.frame();
    expect(R.desk.open).toBe(true);
    R.stand(v, FORGE_BOOK_REACH + 3);
    R.frame();
    expect(R.desk.open).toBe(false);
  });

  it('on the forge\'s doorstep the counter\'s E prompt carries the book\'s T, and the donate key with it', () => {
    const w = morning();
    go(w, EMERALD);
    const R = deskRig(w), v = vendorOf(w, EMERALD, 'forge');
    R.stand(v);
    const hud = { prompt: null as { key: string; text: string; detail?: string } | null, board: { open: false } };
    hud.prompt = { key: 'T', text: 'Commission or reforge a weapon', detail: 'Tie Dachui is at the anvil' };
    R.desk.prompt(R.site(EMERALD), hud as never);
    expect(hud.prompt).toMatchObject({ key: 'E', text: 'Trade at the Iron Crane Forge', detail: '[T] Commission or reforge a weapon' });
    hud.prompt = { key: 'T', text: 'Commission or reforge a weapon', detail: '[Y] Donate 3 ore + 2 shards to Emerald Hollow' };
    R.desk.prompt(R.site(EMERALD), hud as never);
    expect(hud.prompt!.detail).toBe('[T] Commission or reforge a weapon · [Y] Donate 3 ore + 2 shards to Emerald Hollow');
    hud.prompt = { key: 'T', text: 'The forge is cold: see the shelf', detail: 'Tie Dachui makes and reforges weapons during working hours' };
    R.desk.prompt(R.site(EMERALD), hud as never);
    expect(hud.prompt!.detail).toBe('[T] The forge is cold: see the shelf');
    // The town view's own words for the two states of the forge.
    const view = src('SettlementView.ts');
    expect(view).toContain("text: 'Commission or reforge a weapon'");
    expect(view).toContain("text: 'The forge is cold: see the shelf'");
  });

  it('the desk carries every forge command to the model and rings the anvil when a piece is made', () => {
    for (const type of ['recipe', 'commission', 'piece', 'reforge', 'shelfBuy', 'sellItem'] as const) expect(isCounterCmd({ type } as never), type).toBe(true);
    const w = morning();
    go(w, EMERALD);
    pay(w, 30);
    const R = deskRig(w), v = vendorOf(w, EMERALD, 'forge');
    R.stand(v);
    R.desk.openForge(R.site(EMERALD));
    R.desk.dispatch({ type: 'recipe', key: 'staff:wood_bronze' });
    expect(R.desk.model.hud.work!.id).toBe('staff:wood_bronze');
    const made = minted(w, 'staff:wood_bronze');
    R.sounds.length = 0;
    const out = R.desk.dispatch({ type: 'commission', key: 'staff:wood_bronze' });
    expect(out).toMatchObject({ ok: true, forged: true });
    expect(minted(w, 'staff:wood_bronze')).toBe(made + 1);
    expect(R.sounds).toContain('hit');
    expect(R.toasts[R.toasts.length - 1]).toBe(out!.text);
    R.sounds.length = 0;
    const no = R.desk.dispatch({ type: 'commission', key: 'jian:iron' });
    expect(no).toMatchObject({ ok: false });
    expect(R.sounds).not.toContain('hit');
    books(w, 'desk commission');
  });
});

// ---------------------------------------------------------------------------- the temper key is retired

describe('forge panel: the old temper key and desk entry are gone; Y still donates', () => {
  it('the forge desk\'s T opens the book, and nothing in the host tempers a sword', () => {
    const view = src('SettlementView.ts');
    expect(view).not.toMatch(/doTemper|temperLabel|temperCost|playerTemper|temperQuote/);
    expect(view).toMatch(/pressed\('KeyT'\)\) this\.forgeBook\?\.\(\)/);
    expect(view).toMatch(/pressed\('KeyY'\)\) this\.doDonate\(\)/);
    expect(src('npc/index.ts')).toMatch(/view\.forgeBook = \(\) => gear\.counter\.openForge\(view\)/);
    const talk = src('Talk.ts');
    expect(talk).not.toMatch(/temper/i);
    expect(talk).toMatch(/id: 'donate', label: 'Donate your pouch'/);
    expect(src('Society.ts')).not.toMatch(/temper\(\)|temperLabel/);
    // The plate no longer shows a sword tier that changes nothing.
    expect(src('Village.ts')).not.toMatch(/Sword T|swordTier/);
  });

  it('the controls table says what T and Y do at a forge', () => {
    const row = CONTROLS.find((c) => c.keys.includes('T') && c.keys.includes('Y'))!;
    expect(row.action).toBe('At a forge: commission, reforge or the shelf / donate ore and shards');
    expect(row.hint).toBe('Forge: T commission / reforge, Y donate');
    expect(CONTROLS.some((c) => /temper/i.test(c.action + (c.hint ?? '')))).toBe(false);
  });

  it('names no mechanic that is not in the code', () => {
    for (const [file, text] of Object.entries(SOURCES)) {
      if (!/Trade\.ts|forgeModel\.ts|counterModel\.ts|CounterDesk\.ts|gearStyles\.ts/.test(file)) continue;
      expect(text, file).not.toMatch(/poise/i);
      expect(text, file).not.toMatch(/temper/i);
    }
    // The panel draws what the model gives it: no price, recipe or reserve is worked out in the DOM.
    const trade = src('Trade.ts');
    expect(trade).not.toMatch(/quoteForge|quoteReforge|RECIPES|REFORGE|referenceValue|askOf|sim\/world/);
    for (const cmd of ['recipe', 'commission', 'piece', 'reforge', 'shelfBuy', 'sellItem']) expect(trade, cmd).toContain(`type: '${cmd}'`);
  });
});

// ---------------------------------------------------------------------------- README

function forgeSection(): string {
  const from = README.indexOf('**The Forge** (`T` at a forge');
  expect(from).toBeGreaterThan(0);
  return README.slice(from, README.indexOf('### Training masters', from));
}

/** The body rows of the table whose header starts with `| head |`, as trimmed cells. */
function tableRows(text: string, head: string): string[][] {
  const lines = text.split('\n');
  const at = lines.findIndex((l) => l.startsWith(`| ${head} |`));
  expect(at, head).toBeGreaterThanOrEqual(0);
  const rows: string[][] = [];
  for (let i = at + 2; i < lines.length && lines[i].startsWith('|'); i++) rows.push(lines[i].split('|').slice(1, -1).map((c) => c.trim()));
  return rows;
}

const cell = (n: number | undefined): string => (n ? String(n) : '–');

describe('README: the Forge tables are the sim\'s', () => {
  it('the recipe table is RECIPES, with each piece\'s worth', () => {
    const rows = tableRows(forgeSection(), 'Piece');
    expect(rows).toHaveLength(RECIPE_KEYS.length);
    RECIPE_KEYS.forEach((key, i) => {
      const r = RECIPES[key]!;
      expect(rows[i], key).toEqual([
        itemName(key), cell(r.ore), cell(r.iron), cell(r.wood), cell(r.shards), cell(r.cores), String(r.labour), String(referenceValue(key)),
        r.forge === 'redstone' ? `${GREAT_FORGE} only` : 'either forge',
      ]);
      // A piece's worth is its inputs at the table's values plus the labour.
      expect(referenceValue(key)).toBe(RECIPE_INPUTS.reduce((n, g) => n + (r[g] ?? 0) * INPUT_VALUE[g], 0) + r.labour);
    });
  });

  it('the reforge table is REFORGE, which is the temper table a town uses', () => {
    const rows = tableRows(forgeSection(), 'Reforge to');
    const temper = defaultConfig().temper;
    expect(rows).toHaveLength(REFORGE.length);
    REFORGE.forEach((s, i) => {
      expect(rows[i]).toEqual([TIER_NAMES[MATERIAL_TIERS[i + 1]], String(s.shards), String(s.iron), cell(s.cores), String(s.labour)]);
      expect([s.shards, s.iron, s.cores]).toEqual([temper[i].shards, temper[i].iron, temper[i].cores]);
    });
  });

  it('the shelf rules and the worth of a reforged piece are the sim\'s numbers', () => {
    const text = forgeSection().replace(/\s+/g, ' ');
    expect(text).toContain(`(ore ${INPUT_VALUE.ore}, iron ${INPUT_VALUE.iron}, wood ${INPUT_VALUE.wood}, a spirit shard ${INPUT_VALUE.shards}, a Guardian Core ${INPUT_VALUE.cores}) plus the labour`);
    expect(text).toContain(`a Spirit Steel piece is worth its Forged Iron worth plus ${reforgeValue(2)}, and a Jade & Gold piece ${reforgeValue(3)} more than that`);
    for (const cls of WEAPON_CLASSES) {
      expect(referenceValue(meleeKey(cls, 'spirit_steel'))).toBe(referenceValue(meleeKey(cls, 'iron')) + reforgeValue(2));
      expect(referenceValue(meleeKey(cls, 'jade_gold'))).toBe(referenceValue(meleeKey(cls, 'spirit_steel')) + reforgeValue(3));
    }
    expect(text).toContain('**half its worth** (rounded down, out of the treasury coin above its floor)');
    expect(text).toContain('**full worth**');
    expect(text).toContain('A launcher cannot be reforged');
    expect(text).toContain('Spirit Steel and Jade & Gold are reached only this way');
    for (const key of ITEM_KEYS) if (!RECIPES[key]) expect(isLauncher(key)).toBe(false);
    // The shelf's two prices, for every piece there is.
    const w = morning(7, 1);
    go(w, EMERALD);
    const L = w.state.player.loadout;
    for (const key of ITEM_KEYS) {
      L.bag[0] = key;
      expect(w.quoteSellItem(bagSlot(0)).price, key).toBe(Math.floor(referenceValue(key) / 2));
    }
    L.bag[0] = null;
  });

  it('the Controls row and the Talk paragraph name the book, not a temper', () => {
    expect(README).toContain('| `T` / `Y` | At a town\'s forge: open the smith\'s book to **commission** a weapon, **reforge** one or trade at the **shelf** / while the smith is working, **donate** ore and shards |');
    expect(README).toContain('the blacksmith\'s **Donate your pouch**');
    expect(README).not.toMatch(/Temper (your )?sword/i);
    expect(forgeSection()).not.toMatch(/poise/i);
  });
});
