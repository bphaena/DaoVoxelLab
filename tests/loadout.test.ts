/**
 * The loadout (M1 plan §7.1, §10.1): what the player owns and holds.
 *
 * Items are counted one by one: for every key, what the realm's books say was made is what the
 * player holds plus what lies on the forge shelves (`expectHonest` recomputes it from raw state
 * after every operation here). The sim keeps its own copy of the held-gear pack's id lists and
 * names, because `src/sim` may not import `src/voxel`; the first suite holds the two equal.
 */
import { describe, expect, it } from 'vitest';
import { defaultConfig } from '../src/sim';
import {
  BAG_SLOTS, CLASS_NAMES, INPUT_VALUE, ITEM_KEYS, LAUNCHER, LAUNCHER_IDS, LAUNCHER_NAMES, MATERIAL_TIERS, PRIMARY, RECIPES, REFORGE,
  RESERVED_ITEM_IDS, SECONDARY, STARTER_KIT, TIER_NAMES, WEAPON_CLASSES, bagSlot, classOf, createWorldSim, defaultTradeConfig, inHand,
  isItemKey, isLauncher, isMelee, itemName, launcherTier, meleeKey, referenceValue, reforgeValue, restoreWorldSim, slotItem, tierIndex,
  tierOf, upgradeKey, withTier,
} from '../src/sim/world';
import type { ItemKey, WorldSim } from '../src/sim/world';
import { mintItem, retierItem, shelveItem, unshelveItem } from '../src/sim/world/loadout';
import type { WorldCore } from '../src/sim/world';
import { GEAR, MELEE_GEAR, getGear } from '../src/voxel/gear/catalog';
import { LAUNCHERS } from '../src/voxel/gear/launchers';
import { LEGENDARIES } from '../src/voxel/gear/legendary';
import { MATERIALS } from '../src/voxel/gear/palette';
import * as PACK from '../src/voxel/gear/schema';
import { expectHonest, expectItems } from './worldChecks';

const EMERALD = 0, REDSTONE = 1;

/** The books' doors take the realm's core; a test reaches them through the pieces a `WorldSim` shows. */
function coreOf(w: WorldSim): WorldCore {
  return { state: w.state, sims: w.settlements.map((s) => s.sim), specs: w.settlements.map((s) => s.spec), emit: () => {} };
}

/** Put `key` in the bag as a forge would (counted), and say which slot it landed in. */
function give(w: WorldSim, key: ItemKey): number {
  const at = mintItem(coreOf(w), key);
  expect(at).toBeGreaterThanOrEqual(0);
  return at;
}

describe('items: the sim and the held-gear pack name the same things', () => {
  it('keeps its own copy of the three id lists, equal to the pack\'s', () => {
    expect([...WEAPON_CLASSES]).toEqual([...PACK.WEAPON_CLASSES]);
    expect([...MATERIAL_TIERS]).toEqual([...PACK.MATERIAL_TIERS]);
    expect([...LAUNCHER_IDS]).toEqual([...PACK.LAUNCHER_IDS]);
    expect([...RESERVED_ITEM_IDS]).toEqual([...PACK.LEGENDARY_IDS]);
  });

  it('has one key for every weapon and launcher in the pack, and none for the reserved boss drops', () => {
    const packIds = [...MELEE_GEAR, ...LAUNCHERS].map((g) => g.id);
    expect([...ITEM_KEYS]).toEqual(packIds);
    expect(ITEM_KEYS.length).toBe(27);
    expect(new Set(ITEM_KEYS).size).toBe(27);
    for (const g of LEGENDARIES) {
      expect(isItemKey(g.id), g.id).toBe(false);
      expect(RECIPES[g.id as ItemKey], g.id).toBeUndefined();
    }
    expect(GEAR.length).toBe(ITEM_KEYS.length + RESERVED_ITEM_IDS.length);
    expect(isItemKey('jian')).toBe(false);
    expect(isItemKey('jian:bronze')).toBe(false);
    expect(isItemKey(null)).toBe(false);
  });

  it('names every item as the pack does', () => {
    for (const key of ITEM_KEYS) expect(itemName(key), key).toBe(getGear(key).name);
    for (const t of MATERIAL_TIERS) expect(TIER_NAMES[t]).toBe(MATERIALS[t].name);
    for (const l of LAUNCHERS) expect(LAUNCHER_NAMES[l.id as keyof typeof LAUNCHER_NAMES]).toBe(l.name);
    expect(itemName('dao:iron')).toBe('Forged Iron Ring-Guard Dao');
    expect(itemName('staff:jade_gold')).toBe('Jade & Gold Bo Staff');
    expect(itemName('qi_launcher_t3')).toBe('Dragon-Maw Siege Launcher');
    expect(Object.keys(CLASS_NAMES)).toEqual([...WEAPON_CLASSES]);
  });

  it('reads class, material and tier out of a key', () => {
    expect(classOf('greatsword:spirit_steel')).toBe('greatsword');
    expect(tierOf('greatsword:spirit_steel')).toBe('spirit_steel');
    expect(tierIndex('greatsword:spirit_steel')).toBe(2);
    expect(classOf('qi_launcher_t2')).toBeNull();
    expect(tierOf('qi_launcher_t2')).toBeNull();
    expect(tierIndex('qi_launcher_t2')).toBe(-1);
    expect(launcherTier('qi_launcher_t2')).toBe(2);
    expect(launcherTier('jian:iron')).toBe(0);
    for (const key of ITEM_KEYS) expect(isMelee(key)).toBe(!isLauncher(key));
    expect(meleeKey('spear', 'iron')).toBe('spear:iron');
  });

  it('upgrades one material at a time and stops at Jade & Gold', () => {
    expect(upgradeKey('jian:wood_bronze')).toBe('jian:iron');
    expect(upgradeKey('jian:iron')).toBe('jian:spirit_steel');
    expect(upgradeKey('jian:spirit_steel')).toBe('jian:jade_gold');
    expect(upgradeKey('jian:jade_gold')).toBeNull();
    expect(upgradeKey('qi_launcher_t1')).toBeNull();
    expect(withTier('dao:wood_bronze', 3)).toBe('dao:jade_gold');
    expect(withTier('dao:wood_bronze', 9)).toBe('dao:jade_gold');
    expect(withTier('dao:iron', -2)).toBe('dao:wood_bronze');
    expect(withTier('dao:iron', NaN)).toBe('dao:wood_bronze');
    expect(withTier('qi_launcher_t1', 2)).toBe('qi_launcher_t1');
  });
});

describe('items: recipes and reference values', () => {
  it('has the recipe table of the plan, exactly', () => {
    const rows: [ItemKey, object][] = [
      ['jian:wood_bronze', { ore: 2, wood: 1, labour: 4 }],
      ['jian:iron', { iron: 3, wood: 1, shards: 6, labour: 8 }],
      ['twin_daggers:wood_bronze', { ore: 2, wood: 1, labour: 4 }],
      ['twin_daggers:iron', { iron: 3, wood: 1, shards: 6, labour: 8 }],
      ['dao:wood_bronze', { ore: 3, wood: 1, labour: 5 }],
      ['dao:iron', { iron: 4, wood: 1, shards: 6, labour: 10 }],
      ['greatsword:wood_bronze', { ore: 5, wood: 2, labour: 7 }],
      ['greatsword:iron', { iron: 7, wood: 2, shards: 6, labour: 14 }],
      ['spear:wood_bronze', { ore: 1, wood: 3, labour: 4 }],
      ['spear:iron', { iron: 2, wood: 3, shards: 6, labour: 8 }],
      ['staff:wood_bronze', { wood: 4, labour: 3 }],
      ['staff:iron', { iron: 1, wood: 4, shards: 6, labour: 7 }],
      ['qi_launcher_t1', { iron: 4, wood: 2, shards: 8, labour: 12 }],
      ['qi_launcher_t2', { iron: 8, wood: 2, shards: 20, cores: 1, labour: 24 }],
      ['qi_launcher_t3', { iron: 14, wood: 4, shards: 40, cores: 3, labour: 40, forge: 'redstone' }],
    ];
    expect(Object.keys(RECIPES).sort()).toEqual(rows.map((r) => r[0]).sort());
    for (const [key, recipe] of rows) expect(RECIPES[key], key).toEqual(recipe);
    // Spirit Steel and Jade & Gold are reached only by reforging.
    for (const c of WEAPON_CLASSES) {
      expect(RECIPES[meleeKey(c, 'spirit_steel')]).toBeUndefined();
      expect(RECIPES[meleeKey(c, 'jade_gold')]).toBeUndefined();
    }
  });

  it('reforges with the temper table a town uses, plus 6 / 12 / 20 coin of labour', () => {
    const temper = defaultConfig().temper;
    expect(REFORGE.length).toBe(temper.length);
    expect(REFORGE.length).toBe(MATERIAL_TIERS.length - 1);
    for (let i = 0; i < temper.length; i++) {
      expect({ shards: REFORGE[i].shards, iron: REFORGE[i].iron, cores: REFORGE[i].cores }).toEqual({
        shards: temper[i].shards, iron: temper[i].iron, cores: temper[i].cores,
      });
    }
    expect(REFORGE.map((r) => r.labour)).toEqual([6, 12, 20]);
  });

  it('values ore, iron and wood at the realm\'s base prices', () => {
    const base = defaultTradeConfig().base;
    expect(INPUT_VALUE.ore).toBe(base.ore);
    expect(INPUT_VALUE.iron).toBe(base.iron);
    expect(INPUT_VALUE.wood).toBe(base.wood);
    expect(INPUT_VALUE.shards).toBe(1);
    expect(INPUT_VALUE.cores).toBe(30);
  });

  it('prices an item as its inputs plus labour, and a reforged one as the piece beneath plus the step', () => {
    expect(referenceValue('jian:wood_bronze')).toBe(2 * 2 + 1 + 4);
    expect(referenceValue('jian:iron')).toBe(3 * 5 + 1 + 6 + 8);
    expect(referenceValue('staff:wood_bronze')).toBe(4 + 3);
    expect(referenceValue('qi_launcher_t1')).toBe(4 * 5 + 2 + 8 + 12);
    expect(referenceValue('qi_launcher_t2')).toBe(8 * 5 + 2 + 20 + 30 + 24);
    expect(referenceValue('qi_launcher_t3')).toBe(14 * 5 + 4 + 40 + 3 * 30 + 40);
    expect(reforgeValue(1)).toBe(6 + 3 * 5 + 6);
    expect(reforgeValue(2)).toBe(14 + 6 * 5 + 30 + 12);
    expect(reforgeValue(3)).toBe(30 + 10 * 5 + 2 * 30 + 20);
    expect(reforgeValue(0)).toBe(0);
    expect(reforgeValue(4)).toBe(0);
    expect(referenceValue('jian:spirit_steel')).toBe(referenceValue('jian:iron') + reforgeValue(2));
    expect(referenceValue('jian:jade_gold')).toBe(referenceValue('jian:spirit_steel') + reforgeValue(3));
    for (const key of ITEM_KEYS) {
      expect(Number.isInteger(referenceValue(key)), key).toBe(true);
      expect(referenceValue(key), key).toBeGreaterThan(0);
      const up = upgradeKey(key);
      if (up) expect(referenceValue(up), up).toBeGreaterThan(referenceValue(key));
    }
  });
});

describe('loadout: the starter kit', () => {
  it('starts every cultivator with a Wood & Bronze Jian, the Bamboo Fire-Tube and peasant linen', () => {
    const w = createWorldSim({ seed: 3 });
    const L = w.state.player.loadout;
    expect(L.primary).toBe('jian:wood_bronze');
    expect(L.primary).toBe(STARTER_KIT.primary);
    expect(L.secondary).toBeNull();
    expect(L.launcher).toBe('qi_launcher_t1');
    expect(L.hand).toBe('primary');
    expect(inHand(L)).toBe('jian:wood_bronze');
    expect(L.bag.length).toBe(BAG_SLOTS);
    expect(BAG_SLOTS).toBe(24);
    expect(L.bag.every((x) => x === null)).toBe(true);
    expect(L.looks).toEqual({ head: null, back: null, outfit: 'peasant_linen' });
    expect(L.unlocked).toEqual(['peasant_linen']);
    expectHonest(w, 'new realm');
  });

  it('mints the kit once: two items exist and the books say so', () => {
    const w = createWorldSim({ seed: 3 });
    const minted = w.state.items.minted;
    expect(Object.keys(minted)).toEqual([...ITEM_KEYS]);
    expect(minted['jian:wood_bronze']).toBe(1);
    expect(minted.qi_launcher_t1).toBe(1);
    expect(Object.values(minted).reduce((a, b) => a + b, 0)).toBe(2);
    for (const rec of w.state.settlements) expect(rec.shelf).toEqual([]);
    const a = w.audit();
    expect(a.itemsOk).toBe(true);
    expect(a.items).toEqual([
      { key: 'jian:wood_bronze', minted: 1, held: 1, shelved: 0, ok: true },
      { key: 'qi_launcher_t1', minted: 1, held: 1, shelved: 0, ok: true },
    ]);
    const R = w.snapshot();
    expect(R.balanced).toBe(true);
    expect(R.audit.itemsOk).toBe(true);
    expect(R.audit.itemLines.map((l) => l.name)).toEqual(['Wood & Bronze Jian', 'Bamboo Fire-Tube']);
    expect(R.loadout).toEqual(w.state.player.loadout);
    expect(R.loadout).not.toBe(w.state.player.loadout);
    expect(R.loadout.bag).not.toBe(w.state.player.loadout.bag);
    expect(R.settlements.map((s) => s.shelf)).toEqual([[], []]);
    // Ten days on, nothing in the sim has made or lost an item.
    w.tick(10 * 1440);
    expect(Object.values(w.state.items.minted).reduce((a2, b) => a2 + b, 0)).toBe(2);
    expectHonest(w, 'day 10');
  });

  it('the Ledger stops balancing when an item appears from nowhere or vanishes', () => {
    const w = createWorldSim({ seed: 3 });
    w.state.player.loadout.bag[5] = 'dao:iron';
    expect(w.audit().itemsOk).toBe(false);
    expect(w.audit().balanced).toBe(false);
    expect(w.snapshot().balanced).toBe(false);
    w.state.player.loadout.bag[5] = null;
    expect(w.snapshot().balanced).toBe(true);
    w.state.player.loadout.launcher = null;
    expect(w.audit().balanced).toBe(false);
    w.state.player.loadout.launcher = 'qi_launcher_t1';
    w.state.settlements[REDSTONE].shelf.push('staff:iron');
    expect(w.snapshot().balanced).toBe(false);
    w.state.settlements[REDSTONE].shelf.pop();
    w.state.player.loadout.bag[0] = 'moon_blade' as ItemKey;
    const a = w.audit();
    expect(a.itemsOk).toBe(false);
    expect(a.items.find((r) => (r.key as string) === 'moon_blade')).toEqual({ key: 'moon_blade', minted: 0, held: 1, shelved: 0, ok: false });
    w.state.player.loadout.bag[0] = null;
    expect(w.snapshot().balanced).toBe(true);
  });
});

describe('loadout: moveItem', () => {
  it('moves into an empty slot and swaps when the target is taken', () => {
    const w = createWorldSim({ seed: 5 });
    const L = w.state.player.loadout;
    const a = give(w, 'spear:iron'), b = give(w, 'dao:wood_bronze');
    expect([a, b]).toEqual([0, 1]);
    expectHonest(w, 'two forged');

    // Bag -> empty Secondary.
    expect(w.moveItem(bagSlot(0), SECONDARY)).toEqual({ ok: true, reason: '' });
    expect(L.secondary).toBe('spear:iron');
    expect(L.bag[0]).toBeNull();
    expectHonest(w, 'equipped secondary');

    // Bag -> taken Primary: the jian comes back to the bag slot.
    expect(w.moveItem(bagSlot(1), PRIMARY).ok).toBe(true);
    expect(L.primary).toBe('dao:wood_bronze');
    expect(L.bag[1]).toBe('jian:wood_bronze');
    expectHonest(w, 'swapped primary');

    // Primary <-> Secondary swap in one move.
    expect(w.moveItem(PRIMARY, SECONDARY).ok).toBe(true);
    expect(L.primary).toBe('spear:iron');
    expect(L.secondary).toBe('dao:wood_bronze');
    expectHonest(w, 'swapped hands');

    // Bag -> bag: a move, then a swap.
    expect(w.moveItem(bagSlot(1), bagSlot(23)).ok).toBe(true);
    expect(L.bag[1]).toBeNull();
    expect(L.bag[23]).toBe('jian:wood_bronze');
    give(w, 'staff:wood_bronze');
    expect(L.bag[0]).toBe('staff:wood_bronze');
    expect(w.moveItem(bagSlot(0), bagSlot(23)).ok).toBe(true);
    expect(L.bag[0]).toBe('jian:wood_bronze');
    expect(L.bag[23]).toBe('staff:wood_bronze');
    expectHonest(w, 'bag shuffled');

    // Unequip into the bag.
    expect(w.moveItem(LAUNCHER, bagSlot(7)).ok).toBe(true);
    expect(L.launcher).toBeNull();
    expect(L.bag[7]).toBe('qi_launcher_t1');
    expectHonest(w, 'launcher stowed');
    expect(slotItem(L, bagSlot(7))).toBe('qi_launcher_t1');
    expect(slotItem(L, LAUNCHER)).toBeNull();
  });

  it('refuses an item that does not suit the slot, in plain words, and moves nothing', () => {
    const w = createWorldSim({ seed: 5 });
    const L = w.state.player.loadout;
    give(w, 'qi_launcher_t2');
    give(w, 'greatsword:iron');
    const before = JSON.stringify(L);

    expect(w.moveItem(bagSlot(0), PRIMARY)).toEqual({ ok: false, reason: 'A launcher goes in the launcher slot' });
    expect(w.moveItem(bagSlot(0), SECONDARY)).toEqual({ ok: false, reason: 'A launcher goes in the launcher slot' });
    expect(w.moveItem(bagSlot(1), LAUNCHER)).toEqual({ ok: false, reason: 'Only a launcher goes in the launcher slot' });
    expect(w.moveItem(PRIMARY, LAUNCHER)).toEqual({ ok: false, reason: 'Only a launcher goes in the launcher slot' });
    // A swap is refused when the item coming back would not suit the slot it lands in.
    expect(w.moveItem(LAUNCHER, PRIMARY)).toEqual({ ok: false, reason: 'A launcher goes in the launcher slot' });
    expect(w.moveItem(bagSlot(5), PRIMARY)).toEqual({ ok: false, reason: 'Nothing there to move' });
    expect(w.moveItem(bagSlot(24), PRIMARY)).toEqual({ ok: false, reason: 'No such slot' });
    expect(w.moveItem(bagSlot(-1), PRIMARY).ok).toBe(false);
    expect(w.moveItem(bagSlot(1.5), PRIMARY).ok).toBe(false);
    expect(w.moveItem(PRIMARY, bagSlot(99)).ok).toBe(false);
    expect(w.moveItem({ slot: 'hat' } as never, PRIMARY).ok).toBe(false);
    expect(JSON.stringify(L)).toBe(before);
    expectHonest(w, 'after refusals');

    // The right slots take them; launcher for launcher swaps.
    expect(w.moveItem(bagSlot(0), LAUNCHER).ok).toBe(true);
    expect(L.launcher).toBe('qi_launcher_t2');
    expect(L.bag[0]).toBe('qi_launcher_t1');
    // Moving a slot onto itself is not an error and changes nothing.
    const mid = JSON.stringify(L);
    expect(w.moveItem(PRIMARY, PRIMARY).ok).toBe(true);
    expect(w.moveItem(bagSlot(1), bagSlot(1)).ok).toBe(true);
    expect(JSON.stringify(L)).toBe(mid);
    expectHonest(w, 'launcher swapped');
  });
});

describe('loadout: the hand', () => {
  it('cycles Primary -> Secondary -> Fists and passes over an empty slot', () => {
    const w = createWorldSim({ seed: 9 });
    const L = w.state.player.loadout;
    // Only a primary: primary <-> fists.
    expect(L.hand).toBe('primary');
    expect(w.cycleHand()).toBe('fists');
    expect(inHand(L)).toBeNull();
    expect(w.cycleHand()).toBe('primary');

    give(w, 'twin_daggers:wood_bronze');
    w.moveItem(bagSlot(0), SECONDARY);
    expect(w.cycleHand()).toBe('secondary');
    expect(inHand(L)).toBe('twin_daggers:wood_bronze');
    expect(w.cycleHand()).toBe('fists');
    expect(w.cycleHand()).toBe('primary');
    expect(inHand(L)).toBe('jian:wood_bronze');

    // Only a secondary: secondary <-> fists.
    w.moveItem(PRIMARY, bagSlot(3));
    expect(L.primary).toBeNull();
    expect(L.hand).toBe('fists'); // the weapon in hand was put away
    expect(w.cycleHand()).toBe('secondary');
    expect(w.cycleHand()).toBe('fists');
    expect(w.cycleHand()).toBe('secondary');

    // Nothing equipped: fists, whatever is pressed.
    w.moveItem(SECONDARY, bagSlot(4));
    expect(L.hand).toBe('fists');
    expect(w.cycleHand()).toBe('fists');
    expect(w.cycleHand()).toBe('fists');
    expectHonest(w, 'bare hands');

    // The first weapon picked up goes into the hand.
    w.moveItem(bagSlot(4), SECONDARY);
    expect(L.hand).toBe('secondary');
    // A second one does not take the hand away.
    w.moveItem(bagSlot(3), PRIMARY);
    expect(L.hand).toBe('secondary');
    expectHonest(w, 'rearmed');
  });

  it('follows the slot, not the weapon: a swap changes what is in hand', () => {
    const w = createWorldSim({ seed: 9 });
    const L = w.state.player.loadout;
    give(w, 'dao:iron');
    expect(w.moveItem(bagSlot(0), PRIMARY).ok).toBe(true);
    expect(L.hand).toBe('primary');
    expect(inHand(L)).toBe('dao:iron');
    // Choosing fists is kept while weapons are moved about.
    w.cycleHand();
    expect(L.hand).toBe('fists');
    w.moveItem(PRIMARY, SECONDARY);
    expect(L.hand).toBe('fists');
    expect(L.secondary).toBe('dao:iron');
  });
});

describe('loadout: looks', () => {
  it('wears only what is unlocked, in the slot it belongs to', () => {
    const w = createWorldSim({ seed: 2 });
    const L = w.state.player.loadout;
    expect(w.setLook('outfit', 'royal_brocade')).toEqual({ ok: false, reason: 'You have not unlocked that look' });
    expect(w.setLook('head', 'moon_hat')).toEqual({ ok: false, reason: 'No such look' });
    expect(w.setLook('head', 'peasant_linen')).toEqual({ ok: false, reason: 'A robe goes in the robe slot' });
    expect(w.setLook('shoes' as never, 'peasant_linen').ok).toBe(false);
    expect(L.looks).toEqual({ head: null, back: null, outfit: 'peasant_linen' });
    expect(w.setLook('outfit', null).ok).toBe(true);
    expect(L.looks.outfit).toBeNull();
    expect(w.setLook('outfit', 'peasant_linen').ok).toBe(true);
    expect(L.looks.outfit).toBe('peasant_linen');
    expect(L.unlocked).toEqual(['peasant_linen']);
    expectHonest(w, 'looks');
  });
});

describe('loadout: the books\' doors', () => {
  it('mints into the first free bag slot and refuses a full bag', () => {
    const w = createWorldSim({ seed: 4 });
    const core = coreOf(w), L = w.state.player.loadout;
    for (let i = 0; i < BAG_SLOTS; i++) expect(mintItem(core, 'staff:wood_bronze')).toBe(i);
    expect(w.state.items.minted['staff:wood_bronze']).toBe(24);
    expect(mintItem(core, 'staff:wood_bronze')).toBe(-1);
    expect(w.state.items.minted['staff:wood_bronze']).toBe(24);
    expect(mintItem(core, 'moon_blade' as ItemKey)).toBe(-1);
    expectHonest(w, 'full bag');
    // A freed slot in the middle is the next one filled.
    expect(shelveItem(core, bagSlot(11), EMERALD)).toBe('staff:wood_bronze');
    expect(L.bag[11]).toBeNull();
    expect(w.state.settlements[EMERALD].shelf).toEqual(['staff:wood_bronze']);
    expectHonest(w, 'one shelved');
    expect(mintItem(core, 'spear:iron')).toBe(11);
    expectHonest(w, 'refilled');
    // A full bag takes nothing off a shelf.
    expect(unshelveItem(core, EMERALD, 0)).toBe(-1);
    expect(w.state.settlements[EMERALD].shelf).toEqual(['staff:wood_bronze']);
  });

  it('reforges an item where it lies, shelves and unshelves, and the identity holds after each', () => {
    const w = createWorldSim({ seed: 4 });
    const core = coreOf(w), L = w.state.player.loadout, M = w.state.items.minted;
    expect(retierItem(core, PRIMARY, 'jian:iron')).toBe(true);
    expect(L.primary).toBe('jian:iron');
    expect(M['jian:wood_bronze']).toBe(0);
    expect(M['jian:iron']).toBe(1);
    expectHonest(w, 'reforged');
    expect(retierItem(core, PRIMARY, 'qi_launcher_t2')).toBe(false);
    expect(retierItem(core, SECONDARY, 'jian:iron')).toBe(false);
    expect(retierItem(core, bagSlot(0), 'jian:iron')).toBe(false);
    expectHonest(w, 'refused reforges');

    // Selling the weapon in hand leaves bare fists.
    expect(shelveItem(core, PRIMARY, REDSTONE)).toBe('jian:iron');
    expect(L.primary).toBeNull();
    expect(L.hand).toBe('fists');
    expect(w.state.settlements[REDSTONE].shelf).toEqual(['jian:iron']);
    expect(w.state.settlements[EMERALD].shelf).toEqual([]);
    expect(w.audit().items.find((r) => r.key === 'jian:iron')).toEqual({ key: 'jian:iron', minted: 1, held: 0, shelved: 1, ok: true });
    expectHonest(w, 'shelved');
    expect(shelveItem(core, PRIMARY, REDSTONE)).toBeNull();
    expect(shelveItem(core, LAUNCHER, 7)).toBeNull();
    expect(L.launcher).toBe('qi_launcher_t1');

    expect(unshelveItem(core, REDSTONE, 3)).toBe(-1);
    expect(unshelveItem(core, EMERALD, 0)).toBe(-1);
    expect(unshelveItem(core, REDSTONE, 0)).toBe(0);
    expect(L.bag[0]).toBe('jian:iron');
    expect(w.state.settlements[REDSTONE].shelf).toEqual([]);
    expectHonest(w, 'bought back');
  });
});

describe('loadout: saves and crossings', () => {
  it('round-trips through a save', () => {
    const w = createWorldSim({ seed: 11 });
    w.tick(300);
    give(w, 'spear:iron');
    give(w, 'qi_launcher_t2');
    w.moveItem(bagSlot(0), SECONDARY);
    w.moveItem(bagSlot(1), LAUNCHER);
    w.cycleHand();
    shelveItem(coreOf(w), bagSlot(1), REDSTONE);
    const r = restoreWorldSim(w.serialize());
    expect(r.state.player.loadout).toEqual(w.state.player.loadout);
    expect(r.state.items).toEqual(w.state.items);
    expect(r.state.settlements.map((s) => s.shelf)).toEqual([[], ['qi_launcher_t1']]);
    expect(r.hash()).toBe(w.hash());
    expect(r.serialize()).toBe(w.serialize());
    expectHonest(r, 'restored');
    w.tick(1440);
    r.tick(1440);
    expect(r.hash()).toBe(w.hash());
  });

  it('hashes gear: an untouched kit leaves the fingerprint alone, any change moves it', () => {
    const a = createWorldSim({ seed: 11 }), b = createWorldSim({ seed: 11 });
    expect(a.hash()).toBe(b.hash());
    const h0 = a.hash();
    b.cycleHand();
    expect(b.hash()).not.toBe(h0);
    b.cycleHand();
    expect(b.hash()).toBe(h0);
    give(b, 'staff:wood_bronze');
    const h1 = b.hash();
    expect(h1).not.toBe(h0);
    b.moveItem(bagSlot(0), bagSlot(1));
    expect(b.hash()).not.toBe(h1);
    shelveItem(coreOf(b), bagSlot(1), EMERALD);
    const h2 = b.hash();
    expect(h2).not.toBe(h0);
    const c = createWorldSim({ seed: 11 });
    give(c, 'staff:wood_bronze');
    shelveItem(coreOf(c), bagSlot(0), REDSTONE);
    expect(c.hash()).not.toBe(h2); // the same item on another town's shelf
  });

  /** A save as it was written before loadouts existed. */
  function legacySave(w: WorldSim): string {
    const save = JSON.parse(w.serialize());
    delete save.state.player.loadout;
    delete save.state.items;
    for (const rec of save.state.settlements) delete rec.shelf;
    return JSON.stringify(save);
  }

  it('restores an old save with the starter kit', () => {
    const w = createWorldSim({ seed: 13 });
    w.tick(2000);
    const r = restoreWorldSim(legacySave(w));
    expect(r.state.player.loadout).toEqual(w.state.player.loadout);
    expect(r.state.items).toEqual(w.state.items);
    expect(r.state.settlements.every((s) => Array.isArray(s.shelf) && s.shelf.length === 0)).toBe(true);
    expect(r.hash()).toBe(w.hash());
    expectHonest(r, 'old save');
    w.tick(1440);
    r.tick(1440);
    expect(r.hash()).toBe(w.hash());
    // Saved again, it is a save of today.
    expect(restoreWorldSim(r.serialize()).state.player.loadout).toEqual(r.state.player.loadout);
  });

  it('a legacy swordTier seeds the starter jian\'s material', () => {
    for (const tier of [0, 1, 2, 3]) {
      const w = createWorldSim({ seed: 13 });
      w.settlements[EMERALD].sim.state.player.swordTier = tier;
      const r = restoreWorldSim(legacySave(w));
      const want = withTier('jian:wood_bronze', tier);
      expect(want).toBe(`jian:${MATERIAL_TIERS[tier]}`);
      expect(r.state.player.loadout.primary, `tier ${tier}`).toBe(want);
      expect(r.state.items.minted[want]).toBe(1);
      expect(r.state.items.minted.qi_launcher_t1).toBe(1);
      expect(Object.values(r.state.items.minted).reduce((a, b) => a + b, 0)).toBe(2);
      expectHonest(r, `legacy tier ${tier}`);
    }
    // The purse follows the player, so the tier is found whichever town they stand in.
    const w = createWorldSim({ seed: 13 });
    w.settlements[EMERALD].sim.state.player.swordTier = 2;
    w.setPlayerPos(w.settlements[REDSTONE].sim.layout.gateRoad.x, w.settlements[REDSTONE].sim.layout.gateRoad.z);
    expect(w.state.player.settlement).toBe(REDSTONE);
    expect(restoreWorldSim(legacySave(w)).state.player.loadout.primary).toBe('jian:spirit_steel');
    // A save that already has a loadout is left as it is, whatever the old field says.
    const kept = createWorldSim({ seed: 13 });
    kept.settlements[EMERALD].sim.state.player.swordTier = 3;
    expect(restoreWorldSim(kept.serialize()).state.player.loadout.primary).toBe('jian:wood_bronze');
  });

  it('gear survives a town crossing, there and back', () => {
    const w = createWorldSim({ seed: 17 });
    give(w, 'greatsword:iron');
    give(w, 'qi_launcher_t2');
    w.moveItem(bagSlot(0), SECONDARY);
    w.cycleHand();
    const before = JSON.stringify(w.state.player.loadout);
    const items = JSON.stringify(w.state.items);
    const gate = (s: number) => w.settlements[s].sim.layout.gateRoad;
    expect(w.state.player.settlement).toBe(EMERALD);
    w.setPlayerPos(gate(REDSTONE).x, gate(REDSTONE).z);
    expect(w.state.player.settlement).toBe(REDSTONE);
    expect(JSON.stringify(w.state.player.loadout)).toBe(before);
    expect(JSON.stringify(w.state.items)).toBe(items);
    expectHonest(w, 'in Redstone');
    w.tick(600);
    w.setPlayerPos(gate(EMERALD).x, gate(EMERALD).z);
    expect(w.state.player.settlement).toBe(EMERALD);
    expect(JSON.stringify(w.state.player.loadout)).toBe(before);
    expectHonest(w, 'home again');
    expect(w.state.stats.playerCrossings).toBe(2);
    expectItems(w, 'after two crossings');
  });
});
