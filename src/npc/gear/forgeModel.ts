/**
 * The Forge's three work tabs as view models: the commission grid (every recipe the sim knows),
 * the player's blades as reforge candidates, the shelf, and the quote card of whatever is selected.
 *
 * Pure (no three.js, no DOM). Nothing here prices, checks or decides anything: every row is a
 * quote the realm sim gave (`quoteForge`, `quoteReforge`, `quoteShelf`, `quoteSellItem`), with its
 * lines, its total and, when the sim would refuse, the sim's own sentence.
 */
import type { GearSlotId, PieceRow, RecipeCell, RecipeRow, ShelfRow, WorkCard, WorkLineView } from '../../gearTypes';
import {
  BAG_SLOTS, CLASS_NAMES, ITEM_KEYS, LAUNCHER_IDS, MATERIAL_TIERS, RECIPES, TIER_NAMES, WEAPON_CLASSES, isItemKey, isLauncher, itemName, meleeKey, slotItem,
  type ItemKey, type MaterialTier, type WorkLine, type WorldSim,
} from '../../sim/world';
import { itemView, slotRef, statCard } from './gearModel';

export const INPUT_LABEL: Readonly<Record<string, string>> = {
  ore: 'Ore', iron: 'Iron', wood: 'Wood', shards: 'Spirit shards', cores: 'Guardian Cores',
};

/** Every item a forge makes from scratch, in the item table's order. */
export const RECIPE_KEYS: readonly ItemKey[] = ITEM_KEYS.filter((k) => !!RECIPES[k]);
/** The materials a melee weapon can be commissioned in (the rest are reached by reforging). */
export const FORGE_TIERS: readonly MaterialTier[] = MATERIAL_TIERS.filter((t) => WEAPON_CLASSES.some((c) => !!RECIPES[meleeKey(c, t)]));

/** Every slot a weapon can be in, equipment first. */
export const HELD_SLOTS: readonly GearSlotId[] = (() => {
  const out: GearSlotId[] = ['primary', 'secondary', 'launcher'];
  for (let i = 0; i < BAG_SLOTS; i++) out.push(`bag:${i}`);
  return out;
})();

/** Where a slot is, in the panel's words. */
export function slotWhere(id: GearSlotId): string {
  if (id === 'primary') return 'Primary';
  if (id === 'secondary') return 'Secondary';
  if (id === 'launcher') return 'Qi Launcher';
  return id.startsWith('bag:') ? `Bag ${Number(id.slice(4)) + 1}` : id;
}

function lineViews(lines: readonly WorkLine[]): WorkLineView[] {
  return lines.map((l) => {
    const ownOnly = l.good === 'shards' || l.good === 'cores';
    return {
      good: l.good, label: INPUT_LABEL[l.good] ?? l.good, need: l.need, yours: l.fromPlayer, town: l.fromTown, coin: l.coin,
      ownOnly, short: ownOnly && l.fromPlayer < l.need,
    };
  });
}

function recipeCell(W: WorldSim, key: ItemKey, selected: string): RecipeCell {
  const q = W.quoteForge(key);
  return { key, name: itemName(key), total: q.total, ok: q.ok, why: q.reason, selected: key === selected };
}

/** The commission grid: a row a weapon class, a column a material; the launchers beside it. */
export function recipeGrid(W: WorldSim, selected: string): { tiers: string[]; recipes: RecipeRow[]; launchers: RecipeCell[] } {
  const recipes: RecipeRow[] = [];
  for (const cls of WEAPON_CLASSES) {
    const cells = FORGE_TIERS.map((t) => (RECIPES[meleeKey(cls, t)] ? recipeCell(W, meleeKey(cls, t), selected) : null));
    if (cells.some((c) => c)) recipes.push({ label: CLASS_NAMES[cls], cells });
  }
  return {
    tiers: FORGE_TIERS.map((t) => TIER_NAMES[t]),
    recipes,
    launchers: LAUNCHER_IDS.filter((id) => !!RECIPES[id]).map((id) => recipeCell(W, id, selected)),
  };
}

/** The sim's quote for having `key` made, as a card. */
export function commissionCard(W: WorldSim, key: string): WorkCard | null {
  if (!isItemKey(key) || !RECIPES[key]) return null;
  const q = W.quoteForge(key);
  return {
    kind: 'commission', id: key, title: itemName(key), sub: statCard(key)?.sub ?? '',
    lines: lineViews(q.lines), labour: q.labour, total: q.total, ok: q.ok, why: q.reason,
    action: `Commission · ${q.total} coin`,
    note: 'What you carry goes in first (the pouch, then the pack); the town sells the rest at its ask. The piece lands in your weapon bag.',
  };
}

/** The player's melee weapons, each with what one more material step would make of it. */
export function pieceRows(W: WorldSim, selected: GearSlotId | null): PieceRow[] {
  const L = W.state.player.loadout, out: PieceRow[] = [];
  for (const id of HELD_SLOTS) {
    const ref = slotRef(id), key = ref ? slotItem(L, ref) : null;
    if (!ref || !key || isLauncher(key)) continue;
    const q = W.quoteReforge(ref);
    out.push({ slot: id, where: slotWhere(id), item: itemView(key), to: q.to ? itemName(q.to) : '', labour: q.labour, ok: q.ok, why: q.reason, selected: id === selected });
  }
  return out;
}

/** The sim's quote for reforging the piece in a slot one step, as a card. */
export function reforgeCard(W: WorldSim, slot: GearSlotId | null): WorkCard | null {
  const ref = slot ? slotRef(slot) : null;
  if (!slot || !ref) return null;
  const q = W.quoteReforge(ref);
  if (!q.from) return null;
  return {
    kind: 'reforge', id: slot,
    title: q.to ? `${itemName(q.from)} → ${itemName(q.to)}` : itemName(q.from),
    sub: statCard(q.to ?? q.from)?.sub ?? '',
    lines: lineViews(q.lines), labour: q.labour, total: q.total, ok: q.ok, why: q.reason,
    action: `Reforge · ${q.total} coin`,
    note: 'One material step, where the piece lies. The spirit shards and Guardian Cores are yours to bring; the iron is the town\'s and is not charged: the labour is all the coin it takes.',
  };
}

/** What is on the shelf of the player's town, each piece with the sim's price for it. */
export function shelfRows(W: WorldSim): ShelfRow[] {
  const shelf = W.state.settlements[W.state.player.settlement]?.shelf ?? [];
  return shelf.map((key, index) => {
    const q = W.quoteShelf(index);
    return { index, slot: null, where: 'Shelf', item: itemView(key), price: q.price, ok: q.ok, why: q.reason };
  });
}

/** Every weapon the player holds, each with what the forge would pay for it. */
export function sellRows(W: WorldSim): ShelfRow[] {
  const L = W.state.player.loadout, out: ShelfRow[] = [];
  for (const id of HELD_SLOTS) {
    const ref = slotRef(id), key = ref ? slotItem(L, ref) : null;
    if (!ref || !key) continue;
    const q = W.quoteSellItem(ref);
    out.push({ index: -1, slot: id, where: slotWhere(id), item: itemView(key), price: q.price, ok: q.ok, why: q.reason });
  }
  return out;
}
