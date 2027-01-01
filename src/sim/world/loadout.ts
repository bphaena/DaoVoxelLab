/**
 * The player's loadout (M1 plan §10.1): a 24-slot weapon bag, three equipment slots, which weapon
 * is in hand, and the looks they wear. It lives on `WorldState.player`, beside `pack`, because it
 * travels with the player: crossing a border changes nothing here.
 *
 * Items are counted. `state.items.minted[key]` is how many of a key exist in the realm, and the
 * ledger's third identity is `minted[key] === bag + equipped + shelves` for every key. The only
 * functions that change where an item is, or how many exist, are in this file:
 *
 *   mintItem     a new item enters the bag (a forge recipe that consumed its inputs; the starter kit)
 *   retierItem   one item becomes the same weapon in another material (a reforge)
 *   moveItem     bag <-> equipment slots
 *   shelveItem   a slot -> a town forge's shelf
 *   unshelveItem a shelf -> the bag
 *
 * Looks are not items: a look is a service paid for once (`unlocked`) and is cosmetic only.
 */
import { ITEM_KEYS, isItemKey, isLauncher, isMelee, withTier } from '../items';
import type { ItemKey, LauncherId, MeleeKey } from '../items';
import type { WorldCore } from './core';
import type { ActionResult, ItemsState, SettlementId } from './types';

export const BAG_SLOTS = 24;

export type Hand = 'primary' | 'secondary' | 'fists';
export type LookSlot = 'head' | 'back' | 'outfit';

export interface LoadoutState {
  /** 24 slots; position is state, so the grid is stable. */
  bag: (ItemKey | null)[];
  primary: MeleeKey | null;
  secondary: MeleeKey | null;
  launcher: LauncherId | null;
  /** Which of the two weapon slots is in hand, or bare fists. An empty weapon slot is never in hand. */
  hand: Hand;
  /** Wardrobe ids worn, per slot (null = nothing). */
  looks: { head: string | null; back: string | null; outfit: string | null };
  /** Wardrobe ids paid for, sorted. */
  unlocked: string[];
}

export type SlotRef =
  | { slot: 'bag'; index: number }
  | { slot: 'primary' }
  | { slot: 'secondary' }
  | { slot: 'launcher' };

export const bagSlot = (index: number): SlotRef => ({ slot: 'bag', index });
export const PRIMARY: SlotRef = { slot: 'primary' };
export const SECONDARY: SlotRef = { slot: 'secondary' };
export const LAUNCHER: SlotRef = { slot: 'launcher' };

/** What every cultivator starts with: today's sword, today's Qi Rocket tube, today's clothes. */
export const STARTER_KIT = {
  primary: 'jian:wood_bronze' as MeleeKey,
  launcher: 'qi_launcher_t1' as LauncherId,
  look: 'peasant_linen',
} as const;

/**
 * The looks a market tailor offers: which slot each is worn in and what unlocking it costs
 * (6 / 12 / 20 coin). The ids are the entity pack's wearables (`HEAD_GEAR`, `BACK_GEAR`, `OUTFITS`);
 * the sim cannot import them, so `tests/market.test.ts` checks every id here exists there with
 * the same slot. `peasant_linen` is the starter look and is unlocked from the first day.
 */
export const LOOKS: Readonly<Record<string, { slot: LookSlot; fee: number }>> = {
  bamboo_douli: { slot: 'head', fee: 6 },
  scholar_cap: { slot: 'head', fee: 12 },
  iron_guard_helm: { slot: 'head', fee: 12 },
  princess_crown: { slot: 'head', fee: 20 },
  cloth_pack: { slot: 'back', fee: 6 },
  explorer_backpack: { slot: 'back', fee: 12 },
  sword_scabbard: { slot: 'back', fee: 12 },
  sect_cloak: { slot: 'back', fee: 20 },
  peasant_linen: { slot: 'outfit', fee: 6 },
  blacksmith_apron: { slot: 'outfit', fee: 6 },
  jade_sect_robes: { slot: 'outfit', fee: 12 },
  magistrate_coat: { slot: 'outfit', fee: 20 },
  royal_brocade: { slot: 'outfit', fee: 20 },
};

/** Every look id in one stable order. */
export const LOOK_IDS: readonly string[] = Object.keys(LOOKS);

const LOOK_WORD: Readonly<Record<LookSlot, string>> = { head: 'hat', back: 'back piece', outfit: 'robe' };

const ok: ActionResult = { ok: true, reason: '' };
const no = (reason: string): ActionResult => ({ ok: false, reason });

// ---------------------------------------------------------------------------- creation

/** Nothing minted yet: every key at zero, in `ITEM_KEYS` order (dense, so the save is stable). */
export function emptyItems(): ItemsState {
  const minted = {} as Record<ItemKey, number>;
  for (let i = 0; i < ITEM_KEYS.length; i++) minted[ITEM_KEYS[i]] = 0;
  return { minted };
}

/**
 * The starter kit, as a loadout. `swordTier` (0..3) is the legacy temper tier of a save from
 * before loadouts: it picks the starter jian's material, so a tempered sword is not lost.
 */
export function starterLoadout(swordTier = 0): LoadoutState {
  const bag: (ItemKey | null)[] = [];
  for (let i = 0; i < BAG_SLOTS; i++) bag.push(null);
  return {
    bag,
    primary: withTier(STARTER_KIT.primary, swordTier) as MeleeKey,
    secondary: null,
    launcher: STARTER_KIT.launcher,
    hand: 'primary',
    looks: { head: null, back: null, outfit: STARTER_KIT.look },
    unlocked: [STARTER_KIT.look],
  };
}

/** Mint the starter kit into fresh books. Called once per realm (and once for a save that predates loadouts). */
export function mintStarter(items: ItemsState, swordTier = 0): LoadoutState {
  const L = starterLoadout(swordTier);
  items.minted[L.primary!] += 1;
  items.minted[L.launcher!] += 1;
  return L;
}

export function cloneLoadout(L: LoadoutState): LoadoutState {
  return {
    bag: L.bag.slice(), primary: L.primary, secondary: L.secondary, launcher: L.launcher, hand: L.hand,
    looks: { head: L.looks.head, back: L.looks.back, outfit: L.looks.outfit }, unlocked: L.unlocked.slice(),
  };
}

// ---------------------------------------------------------------------------- reading

function validRef(ref: SlotRef): boolean {
  if (!ref) return false;
  if (ref.slot === 'bag') return Number.isInteger(ref.index) && ref.index >= 0 && ref.index < BAG_SLOTS;
  return ref.slot === 'primary' || ref.slot === 'secondary' || ref.slot === 'launcher';
}

/** What a slot holds (null when empty or when there is no such slot). */
export function slotItem(L: LoadoutState, ref: SlotRef): ItemKey | null {
  if (!validRef(ref)) return null;
  if (ref.slot === 'bag') return L.bag[ref.index] ?? null;
  return L[ref.slot];
}

function put(L: LoadoutState, ref: SlotRef, key: ItemKey | null): void {
  if (ref.slot === 'bag') L.bag[ref.index] = key;
  else if (ref.slot === 'launcher') L.launcher = key as LauncherId | null;
  else L[ref.slot] = key as MeleeKey | null;
}

/** '' when `key` may sit in `ref`; else the plain reason it may not. The bag takes anything. */
export function slotRefusal(ref: SlotRef, key: ItemKey): string {
  if (ref.slot === 'bag') return '';
  if (ref.slot === 'launcher') return isLauncher(key) ? '' : 'Only a launcher goes in the launcher slot';
  return isMelee(key) ? '' : 'A launcher goes in the launcher slot';
}

/** The first empty bag slot, or -1 when the bag is full. */
export function freeBagSlot(L: LoadoutState): number {
  for (let i = 0; i < BAG_SLOTS; i++) if (!L.bag[i]) return i;
  return -1;
}

/** The weapon in hand, or null for bare fists. */
export function inHand(L: LoadoutState): MeleeKey | null {
  return L.hand === 'fists' ? null : L[L.hand];
}

/** Every item the player holds: the three equipment slots, then the bag in slot order. */
export function heldItems(L: LoadoutState): ItemKey[] {
  const out: ItemKey[] = [];
  if (L.primary) out.push(L.primary);
  if (L.secondary) out.push(L.secondary);
  if (L.launcher) out.push(L.launcher);
  for (let i = 0; i < L.bag.length; i++) if (L.bag[i]) out.push(L.bag[i]!);
  return out;
}

/** An empty weapon slot is never in hand; the first weapon picked up is. */
function settleHand(L: LoadoutState, hadWeapon: boolean): void {
  if (L.hand !== 'fists' && !L[L.hand]) L.hand = 'fists';
  if (!hadWeapon && L.hand === 'fists') {
    if (L.primary) L.hand = 'primary';
    else if (L.secondary) L.hand = 'secondary';
  }
}

// ---------------------------------------------------------------------------- the player's own moves

/**
 * Move an item to another slot, or swap the two when the target is taken. Each item must suit the
 * slot it lands in: weapons in Primary and Secondary, a launcher in the launcher slot, anything
 * in the bag. Nothing moves when it is refused.
 */
export function moveItem(core: WorldCore, from: SlotRef, to: SlotRef): ActionResult {
  const L = core.state.player.loadout;
  if (!validRef(from) || !validRef(to)) return no('No such slot');
  const a = slotItem(L, from), b = slotItem(L, to);
  if (!a) return no('Nothing there to move');
  if (from.slot === to.slot && (from.slot !== 'bag' || from.index === (to as { index: number }).index)) return ok;
  const why = slotRefusal(to, a) || (b ? slotRefusal(from, b) : '');
  if (why) return no(why);
  const hadWeapon = !!(L.primary || L.secondary);
  put(L, to, a);
  put(L, from, b);
  settleHand(L, hadWeapon);
  return ok;
}

/** Wear an unlocked look in its slot, or take the slot's look off (`id` null). Cosmetic only. */
export function setLook(core: WorldCore, slot: LookSlot, id: string | null): ActionResult {
  const L = core.state.player.loadout;
  if (slot !== 'head' && slot !== 'back' && slot !== 'outfit') return no('No such slot');
  if (id === null) {
    L.looks[slot] = null;
    return ok;
  }
  const look = LOOKS[id];
  if (!look) return no('No such look');
  if (L.unlocked.indexOf(id) < 0) return no('You have not unlocked that look');
  if (look.slot !== slot) return no(`A ${LOOK_WORD[look.slot]} goes in the ${LOOK_WORD[look.slot]} slot`);
  L.looks[slot] = id;
  return ok;
}

/** Primary -> Secondary -> Fists -> Primary, passing over an empty weapon slot. Returns what is now in hand. */
export function cycleHand(core: WorldCore): Hand {
  const L = core.state.player.loadout;
  const order: Hand[] = ['primary', 'secondary', 'fists'];
  let i = order.indexOf(L.hand);
  for (let n = 0; n < order.length; n++) {
    i = (i + 1) % order.length;
    const h = order[i];
    if (h === 'fists' || L[h]) {
      L.hand = h;
      break;
    }
  }
  return L.hand;
}

/** A look has been paid for: it joins `unlocked` (kept sorted). Returns false when it was already there. */
export function unlock(core: WorldCore, id: string): boolean {
  const L = core.state.player.loadout;
  if (!LOOKS[id] || L.unlocked.indexOf(id) >= 0) return false;
  L.unlocked.push(id);
  L.unlocked.sort();
  return true;
}

// ---------------------------------------------------------------------------- the books' doors

/**
 * A new item comes into being in the first free bag slot and is counted. The caller has already
 * consumed what it is made of. Returns the bag slot, or -1 (and mints nothing) when the bag is full.
 */
export function mintItem(core: WorldCore, key: ItemKey): number {
  const S = core.state, L = S.player.loadout;
  if (!isItemKey(key)) return -1;
  const at = freeBagSlot(L);
  if (at < 0) return -1;
  const hadWeapon = !!(L.primary || L.secondary);
  L.bag[at] = key;
  S.items.minted[key] += 1;
  settleHand(L, hadWeapon);
  return at;
}

/**
 * The item in `ref` becomes `to` where it lies (a reforge): one fewer of the old key exists, one
 * more of the new. Returns false, changing nothing, when the slot is empty or `to` does not suit it.
 */
export function retierItem(core: WorldCore, ref: SlotRef, to: ItemKey): boolean {
  const S = core.state, L = S.player.loadout;
  const old = slotItem(L, ref);
  if (!old || !isItemKey(to) || slotRefusal(ref, to)) return false;
  put(L, ref, to);
  S.items.minted[old] -= 1;
  S.items.minted[to] += 1;
  return true;
}

/** The item in `ref` goes onto the shelf of town `s`'s forge. Returns it, or null when the slot is empty. */
export function shelveItem(core: WorldCore, ref: SlotRef, s: SettlementId): ItemKey | null {
  const S = core.state, L = S.player.loadout, rec = S.settlements[s];
  const key = slotItem(L, ref);
  if (!key || !rec) return null;
  const hadWeapon = !!(L.primary || L.secondary);
  put(L, ref, null);
  rec.shelf.push(key);
  settleHand(L, hadWeapon);
  return key;
}

/** Shelf item `index` of town `s` goes into the first free bag slot. Returns the bag slot, or -1 when it cannot. */
export function unshelveItem(core: WorldCore, s: SettlementId, index: number): number {
  const S = core.state, L = S.player.loadout, rec = S.settlements[s];
  if (!rec || !Number.isInteger(index) || index < 0 || index >= rec.shelf.length) return -1;
  const at = freeBagSlot(L);
  if (at < 0) return -1;
  const hadWeapon = !!(L.primary || L.secondary);
  L.bag[at] = rec.shelf[index];
  rec.shelf.splice(index, 1);
  settleHand(L, hadWeapon);
  return at;
}
