/**
 * Items: the weapons and Qi launchers the player can own (M1 plan §7.1, §11.5).
 *
 * Pure data. An item key is the held-gear pack's own id (`'jian:iron'`, `'qi_launcher_t2'`), so no
 * mapping table exists between what the sim owns and what the hand holds. The sim may not import
 * `src/voxel`, so the three id lists are declared again here; `tests/loadout.test.ts` asserts they
 * equal the pack's, and that `itemName` gives the pack's names.
 *
 * Items are not goods: they are counted one by one, and the realm's third identity
 * (`world/ledger.ts`) is `minted[key] === bag + equipped + shelves` for every key. An item is
 * minted only by a forge recipe that consumed its inputs, or by the one-time starter kit.
 */

export const WEAPON_CLASSES = ['jian', 'twin_daggers', 'dao', 'greatsword', 'spear', 'staff'] as const;
export type WeaponClass = (typeof WEAPON_CLASSES)[number];

/** Index = the old `swordTier` 0..3. */
export const MATERIAL_TIERS = ['wood_bronze', 'iron', 'spirit_steel', 'jade_gold'] as const;
export type MaterialTier = (typeof MATERIAL_TIERS)[number];

export const LAUNCHER_IDS = ['qi_launcher_t1', 'qi_launcher_t2', 'qi_launcher_t3'] as const;
export type LauncherId = (typeof LAUNCHER_IDS)[number];

/** The pack's two boss drops. Their ids are reserved; nothing mints, forges, sells or equips them yet. */
export const RESERVED_ITEM_IDS = ['dragonfang_blade', 'monarch_wing_blades'] as const;
export type ReservedItemId = (typeof RESERVED_ITEM_IDS)[number];

export type MeleeKey = `${WeaponClass}:${MaterialTier}`;
export type ItemKey = MeleeKey | LauncherId;

/** Every obtainable key in one stable order: class by class, tier by tier, then the launchers (27). */
export const ITEM_KEYS: readonly ItemKey[] = (() => {
  const out: ItemKey[] = [];
  for (const c of WEAPON_CLASSES) for (const t of MATERIAL_TIERS) out.push(`${c}:${t}`);
  for (const l of LAUNCHER_IDS) out.push(l);
  return out;
})();

const KEY_SET: ReadonlySet<string> = new Set<string>(ITEM_KEYS);

export function isItemKey(x: unknown): x is ItemKey {
  return typeof x === 'string' && KEY_SET.has(x);
}

export function isLauncher(key: ItemKey): key is LauncherId {
  return key.indexOf(':') < 0;
}

export function isMelee(key: ItemKey): key is MeleeKey {
  return key.indexOf(':') >= 0;
}

export function meleeKey(cls: WeaponClass, tier: MaterialTier): MeleeKey {
  return `${cls}:${tier}`;
}

/** The weapon class of a melee key (null for a launcher). */
export function classOf(key: ItemKey): WeaponClass | null {
  return isMelee(key) ? (key.slice(0, key.indexOf(':')) as WeaponClass) : null;
}

/** The material of a melee key (null for a launcher). */
export function tierOf(key: ItemKey): MaterialTier | null {
  return isMelee(key) ? (key.slice(key.indexOf(':') + 1) as MaterialTier) : null;
}

/** 0..3 for a melee key (the old `swordTier`), -1 for a launcher. */
export function tierIndex(key: ItemKey): number {
  const t = tierOf(key);
  return t ? MATERIAL_TIERS.indexOf(t) : -1;
}

/** 1..3 for a launcher, 0 for a melee key. */
export function launcherTier(key: ItemKey): number {
  return isLauncher(key) ? LAUNCHER_IDS.indexOf(key) + 1 : 0;
}

/** The same weapon in another material; `index` is clamped to 0..3. A launcher comes back unchanged. */
export function withTier(key: ItemKey, index: number): ItemKey {
  const cls = classOf(key);
  if (!cls) return key;
  const i = Number.isFinite(index) ? Math.max(0, Math.min(MATERIAL_TIERS.length - 1, Math.floor(index))) : 0;
  return meleeKey(cls, MATERIAL_TIERS[i]);
}

/** What one reforging makes of it: the next material up. Null for a launcher and for Jade & Gold. */
export function upgradeKey(key: ItemKey): MeleeKey | null {
  const cls = classOf(key), i = tierIndex(key);
  if (!cls || i < 0 || i >= MATERIAL_TIERS.length - 1) return null;
  return meleeKey(cls, MATERIAL_TIERS[i + 1]);
}

// ---------------------------------------------------------------------------- names

/** As the pack's swatches and sculpts name them. */
export const TIER_NAMES: Readonly<Record<MaterialTier, string>> = {
  wood_bronze: 'Wood & Bronze',
  iron: 'Forged Iron',
  spirit_steel: 'Spirit Steel',
  jade_gold: 'Jade & Gold',
};

export const CLASS_NAMES: Readonly<Record<WeaponClass, string>> = {
  jian: 'Jian',
  twin_daggers: 'Twin Spirit Daggers',
  dao: 'Ring-Guard Dao',
  greatsword: 'Zhanmadao',
  spear: 'Red-Tassel Spear',
  staff: 'Bo Staff',
};

export const LAUNCHER_NAMES: Readonly<Record<LauncherId, string>> = {
  qi_launcher_t1: 'Bamboo Fire-Tube',
  qi_launcher_t2: 'Bronze Qi Cannon',
  qi_launcher_t3: 'Dragon-Maw Siege Launcher',
};

/** "Forged Iron Ring-Guard Dao", "Bronze Qi Cannon": the pack's own names. */
export function itemName(key: ItemKey): string {
  if (isLauncher(key)) return LAUNCHER_NAMES[key];
  return `${TIER_NAMES[tierOf(key)!]} ${CLASS_NAMES[classOf(key)!]}`;
}

// ---------------------------------------------------------------------------- recipes

/** The goods a recipe can ask for that a town stocks (and will supply on commission at its ask price). */
export const TOWN_INPUTS = ['ore', 'iron', 'wood'] as const;
export type TownInput = (typeof TOWN_INPUTS)[number];
/** Every recipe input. Shards and cores are always the player's own: towns do not stock them. */
export const RECIPE_INPUTS = ['ore', 'iron', 'wood', 'shards', 'cores'] as const;
export type RecipeInput = (typeof RECIPE_INPUTS)[number];

export interface Recipe {
  ore?: number;
  iron?: number;
  wood?: number;
  shards?: number;
  cores?: number;
  /** Coin for the smith who does the work. */
  labour: number;
  /** Where it can be made. Default `'any'`; `'redstone'` = the Great Redstone Forge only. */
  forge?: 'any' | 'redstone';
}

const bronze = (ore: number, wood: number, labour: number): Recipe => (ore > 0 ? { ore, wood, labour } : { wood, labour });
const forged = (iron: number, wood: number, labour: number): Recipe => ({ iron, wood, shards: 6, labour });

/**
 * What a forge makes from raw inputs (plan §11.5). Wood & Bronze pieces are raw ore and wood;
 * Forged Iron is iron bars, wood and a shard quench. Spirit Steel and Jade & Gold have no recipe:
 * they are reached by reforging (`REFORGE`).
 */
export const RECIPES: Readonly<Partial<Record<ItemKey, Recipe>>> = {
  'jian:wood_bronze': bronze(2, 1, 4),
  'jian:iron': forged(3, 1, 8),
  'twin_daggers:wood_bronze': bronze(2, 1, 4),
  'twin_daggers:iron': forged(3, 1, 8),
  'dao:wood_bronze': bronze(3, 1, 5),
  'dao:iron': forged(4, 1, 10),
  'greatsword:wood_bronze': bronze(5, 2, 7),
  'greatsword:iron': forged(7, 2, 14),
  'spear:wood_bronze': bronze(1, 3, 4),
  'spear:iron': forged(2, 3, 8),
  'staff:wood_bronze': bronze(0, 4, 3),
  'staff:iron': forged(1, 4, 7),
  qi_launcher_t1: { iron: 4, wood: 2, shards: 8, labour: 12 },
  qi_launcher_t2: { iron: 8, wood: 2, shards: 20, cores: 1, labour: 24 },
  qi_launcher_t3: { iron: 14, wood: 4, shards: 40, cores: 3, labour: 40, forge: 'redstone' },
};

/**
 * Reforging one material step: index 0 = to Forged Iron, 1 = to Spirit Steel, 2 = to Jade & Gold.
 * The shards, iron and cores are the standard temper table (`defaultConfig().temper`; a test keeps
 * the two equal). What a reforge actually consumes is the temper table of the town it is done in;
 * this copy only prices an item. Labour is new in M1 and is paid to the smith.
 */
export const REFORGE: readonly { shards: number; iron: number; cores: number; labour: number }[] = [
  { shards: 6, iron: 3, cores: 0, labour: 6 },
  { shards: 14, iron: 6, cores: 1, labour: 12 },
  { shards: 30, iron: 10, cores: 2, labour: 20 },
];

// ---------------------------------------------------------------------------- values

/**
 * Coin value of one unit of each recipe input, for pricing an item (never for pricing the input).
 *
 * - `ore`, `iron`, `wood`: the realm's base prices (`defaultTradeConfig().base`; a test keeps them equal).
 * - `shards`: no town stocks, buys or sells spirit shards, so there is no price to take. They are
 *   counted at 1 coin, the lowest price any traded good can post. With that, a piece made from a
 *   recipe and sold straight back (at half its reference value) loses coin at every price a town
 *   can post, unless a Guardian Core went into it (`tests/forge.test.ts` checks every recipe).
 * - `cores`: a Guardian Core is counted at 30 coin, six iron bars at base price. The first step
 *   that asks for a core (Spirit Steel) asks for six iron bars beside it.
 */
export const INPUT_VALUE: Readonly<Record<RecipeInput, number>> = { ore: 2, iron: 5, wood: 1, shards: 1, cores: 30 };

function inputsValue(r: { ore?: number; iron?: number; wood?: number; shards?: number; cores?: number }): number {
  let v = 0;
  for (const k of RECIPE_INPUTS) v += (r[k] ?? 0) * INPUT_VALUE[k];
  return v;
}

/** Inputs at their values plus labour, for one reforge step (`step` 1..3 = the tier index it reaches). */
export function reforgeValue(step: number): number {
  const r = REFORGE[step - 1];
  return r ? inputsValue(r) + r.labour : 0;
}

/**
 * What an item is worth in coin: the sum of its inputs at `INPUT_VALUE` plus the labour. A key with
 * a recipe is its recipe; Spirit Steel and Jade & Gold are the Forged Iron piece plus the reforge
 * steps above it. A forge sells a shelf item at this and buys one at half of it (rounded down).
 */
export function referenceValue(key: ItemKey): number {
  const r = RECIPES[key];
  if (r) return inputsValue(r) + r.labour;
  const cls = classOf(key), i = tierIndex(key);
  if (!cls || i <= 0) return 0;
  return referenceValue(meleeKey(cls, MATERIAL_TIERS[i - 1])) + reforgeValue(i);
}
