/**
 * The Forge's own work (M1 plan §11.3, §11.5): commissions, reforging and the shelf.
 *
 * A weapon comes into the world one way (beside the one starter kit): a smith makes it out of
 * inputs that were consumed in the town's books. Nothing here is a new primitive:
 *
 *   forge an item
 *     the player's part   importLoot(ore, shards -> forge bin)        the pouch's ore and shards
 *                         moveGoods(pack -> town), then up to the forge bin
 *                         spendCores                                  cores are outside the books
 *     the town's part     transfer(player -> treasury, shortfall x ask)
 *                         forge bin first, then the town's stock above its reserve; nothing leaves the town
 *     the recipe          transfer(player -> smith, labour)
 *                         forgeUse: every input consumed from the forge bin; one item minted into the bag
 *   reforge one step      transfer(player -> smith, labour)
 *                         payTemper: the temper table's shards, cores and iron, as tempering consumes them
 *                         the item's material one step up (one fewer of the old key, one more of the new)
 *   sell an item          transfer(treasury -> player, half its reference value); bag -> the forge's shelf
 *   buy from the shelf    transfer(player -> treasury, its reference value); shelf -> bag
 *
 * The town supplies only what it holds above its reserve and pays only out of the coin above its
 * treasury floor. The smith must be at his anvil, as for tempering. Every action is a quote, then
 * an act on that quote; the act derives the quote again and refuses if anything in it changed.
 */
import { MATERIAL_TIERS, RECIPES, RECIPE_INPUTS, REFORGE, classOf, isItemKey, isLauncher, itemName, meleeKey, referenceValue, tierIndex } from '../items';
import type { ItemKey, RecipeInput } from '../items';
import { PLAYER, TREASURY } from '../types';
import type { Good } from '../types';
import type { WorldCore } from './core';
import { moveGoods, townOf } from './ledger';
import { freeBagSlot, mintItem, retierItem, shelveItem, slotItem, unshelveItem } from './loadout';
import type { SlotRef } from './loadout';
import { STALE_QUOTE, STORE_WORD, ask, counterRefusal, spareCoin, vendorOf } from './market';
import { freePack } from './threats';
import type { ActionResult, SettlementId } from './types';

/** The one forge that can make the Dragon-Maw Siege Launcher: the town whose forge bears this name. */
export const GREAT_FORGE = 'Great Redstone Forge';

const PACK = { k: 'pack' } as const;
const INPUT_WORD: Readonly<Record<RecipeInput, [string, string]>> = {
  ore: ['ore', 'ore'], iron: ['iron', 'iron'], wood: ['wood', 'wood'], shards: ['spirit shard', 'spirit shards'], cores: ['Guardian Core', 'Guardian Cores'],
};
const SMITH_AWAY = 'The smith is not at the forge';

/** One input of a piece of work: how much it takes, and who supplies it. */
export interface WorkLine {
  good: RecipeInput;
  need: number;
  /** From the player's own: the loot pouch first (ore, shards, cores), then the pack. */
  fromPlayer: number;
  /** From the town's stock, on commission (forge bin first, then what it holds above its reserve). */
  fromTown: number;
  /** What the town's part costs: `fromTown x ask`, to the treasury. (A reforge's iron is the smith's own, as tempering's is.) */
  coin: number;
}

export interface ForgeQuote extends ActionResult {
  key: ItemKey;
  settlement: SettlementId;
  lines: WorkLine[];
  /** Coin to the smith. */
  labour: number;
  /** Everything the player pays: every line's coin plus the labour. */
  total: number;
}

export interface ReforgeQuote extends ActionResult {
  slot: SlotRef;
  /** The item as it is, and what it becomes (null when there is nothing to reforge). */
  from: ItemKey | null;
  to: ItemKey | null;
  settlement: SettlementId;
  lines: WorkLine[];
  labour: number;
  total: number;
}

export interface ItemQuote extends ActionResult {
  side: 'sell' | 'buy';
  settlement: SettlementId;
  key: ItemKey | null;
  /** Selling: the loadout slot the item is in. */
  slot: SlotRef | null;
  /** Buying: its place on the shelf. */
  index: number;
  /** Coin that changes hands: half the reference value when selling, all of it when buying. */
  price: number;
}

export interface ItemResult extends ActionResult {
  key: ItemKey | null;
  /** The bag slot a made or bought item went into (-1 otherwise). */
  bag: number;
  /** Coin the player paid or was paid. */
  coin: number;
}

function sameLines(a: readonly WorkLine[], b: readonly WorkLine[]): boolean {
  if (!Array.isArray(a) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i];
    if (!x || x.good !== y.good || x.need !== y.need || x.fromPlayer !== y.fromPlayer || x.fromTown !== y.fromTown || x.coin !== y.coin) return false;
  }
  return true;
}

const failed = (reason: string, key: ItemKey | null = null): ItemResult => ({ ok: false, reason, key, bag: -1, coin: 0 });

/** What the player has of an input to hand in: the pouch, plus the pack's lots not promised to a delivery. */
function ownStock(core: WorldCore, good: RecipeInput): number {
  const loot = core.sims[core.state.player.settlement].state.player.loot;
  if (good === 'shards') return Math.max(0, loot.shards);
  if (good === 'cores') return Math.max(0, loot.cores);
  return (good === 'ore' ? Math.max(0, loot.ore) : 0) + freePack(core, good);
}

const needWords = (good: RecipeInput, need: number, have: number): string =>
  `You need ${need} ${INPUT_WORD[good][need === 1 ? 0 : 1]} (you have ${have})`;

/** Why the town cannot put `want` of a good into the work ('' = it can). */
function townRefusal(core: WorldCore, good: 'ore' | 'iron' | 'wood', want: number): string {
  const spare = core.sims[core.state.player.settlement].forgeSpare(good);
  if (spare >= want) return '';
  return spare <= 0 ? `The ${STORE_WORD[good]} is at its reserve` : `The ${STORE_WORD[good]} can spare ${spare} of the ${want} ${good} this takes`;
}

/** Why no work can be done at the forge of the player's town right now ('' = it can). */
function smithRefusal(core: WorldCore): string {
  const closed = counterRefusal(core, 'forge');
  if (closed) return closed;
  const smith = core.sims[core.state.player.settlement].smithAtWork();
  return smith && smith.working ? '' : SMITH_AWAY;
}

// ---------------------------------------------------------------------------- commissions

/**
 * What having `key` made at the forge of the player's town would take. Each input is the player's
 * own as far as it goes (the pouch, then the pack), and the town's for the rest, at its ask. The
 * lines are filled in even when the work is refused, so a panel can show what is missing.
 */
export function quoteForge(core: WorldCore, key: ItemKey): ForgeQuote {
  const S = core.state, s = S.player.settlement, sim = core.sims[s];
  const recipe = isItemKey(key) ? RECIPES[key] : undefined;
  const lines: WorkLine[] = [];
  let goodsCoin = 0, short = '';
  if (recipe) {
    for (const good of RECIPE_INPUTS) {
      const need = recipe[good] ?? 0;
      if (need <= 0) continue;
      const own = ownStock(core, good), fromPlayer = Math.min(need, own);
      let fromTown = 0, coin = 0;
      if (good === 'shards' || good === 'cores') {
        if (own < need && !short) short = needWords(good, need, own);
      } else {
        fromTown = need - fromPlayer;
        coin = fromTown * ask(core, s, good);
        if (fromTown > 0 && !short) short = townRefusal(core, good, fromTown);
      }
      goodsCoin += coin;
      lines.push({ good, need, fromPlayer, fromTown, coin });
    }
  }
  const labour = recipe ? recipe.labour : 0, total = goodsCoin + labour;
  const q = (reason: string): ForgeQuote => ({ ok: reason === '', reason, key, settlement: s, lines, labour, total });
  const closed = counterRefusal(core, 'forge');
  if (closed) return q(closed);
  if (!recipe) return q(isItemKey(key) && !isLauncher(key) ? 'That is made by reforging a lesser piece' : 'The forge does not make that');
  if (recipe.forge === 'redstone' && vendorOf(core, s, 'forge')!.name !== GREAT_FORGE) return q(`Only the ${GREAT_FORGE} can make that`);
  const away = smithRefusal(core);
  if (away) return q(away);
  if (short) return q(short);
  const coin = sim.state.player.coin;
  if (coin < total) return q(`You need ${total} coin (you have ${coin})`);
  if (freeBagSlot(S.player.loadout) < 0) return q('Your bag is full');
  return q('');
}

/** Have the item made: the inputs go into the forge bin and are consumed there, and the piece lands in the bag. */
export function forgeItem(core: WorldCore, q: ForgeQuote): ItemResult {
  const now = quoteForge(core, q.key);
  if (!now.ok) return failed(now.reason, now.key);
  if (q.settlement !== now.settlement || q.labour !== now.labour || q.total !== now.total || !sameLines(q.lines, now.lines)) return failed(STALE_QUOTE, now.key);
  const s = now.settlement, sim = core.sims[s], smith = sim.smithAtWork()!;
  let paid = 0;
  for (const line of now.lines) {
    if (line.good === 'cores') {
      sim.spendCores(line.need);
      continue;
    }
    const good: Good = line.good;
    const inBin = Math.max(0, sim.state.places.forge.bin[good]);
    // The player's part: the pouch first, then the pack (handed in at the barn, carried up).
    let own = line.fromPlayer;
    if (good === 'ore' || good === 'shards') own -= sim.importLoot(good, own, 'forge');
    if (own > 0) sim.stockForge(good, moveGoods(core, PACK, townOf(s), good, own, 'handed in at the forge'), true);
    // The town's part: what already lies in the forge bin, then its stock above the reserve.
    if (line.fromTown > inBin) sim.stockForge(good, line.fromTown - inBin);
    paid += sim.transfer(PLAYER, TREASURY, line.coin, 'commission');
    sim.forgeUse(good, line.need);
  }
  paid += sim.transfer(PLAYER, smith.id, now.labour, 'forge labour');
  const bag = mintItem(core, now.key);
  return { ok: true, reason: '', key: now.key, bag, coin: paid };
}

// ---------------------------------------------------------------------------- reforging

/**
 * What reforging the item in a loadout slot one material step would take: the temper table of
 * the town (spirit shards and Guardian Cores of the player's, iron of the smith's) and the
 * labour. Melee only: a launcher's tiers are three different pieces.
 */
export function quoteReforge(core: WorldCore, slot: SlotRef): ReforgeQuote {
  const S = core.state, s = S.player.settlement, sim = core.sims[s];
  const from = slotItem(S.player.loadout, slot);
  const cls = from ? classOf(from) : null, step = from ? tierIndex(from) + 1 : 0;
  const cost = cls && step >= 1 ? sim.config.temper[step - 1] : undefined;
  const fee = cost ? REFORGE[step - 1] : undefined;
  const to = cls && cost && fee ? meleeKey(cls, MATERIAL_TIERS[step]) : null;
  const lines: WorkLine[] = [];
  let short = '';
  if (cost && to) {
    const own = (good: 'shards' | 'cores', need: number): void => {
      if (need <= 0) return;
      const have = ownStock(core, good);
      if (have < need && !short) short = needWords(good, need, have);
      lines.push({ good, need, fromPlayer: Math.min(need, have), fromTown: 0, coin: 0 });
    };
    own('shards', cost.shards);
    if (cost.iron > 0) {
      if (!short) short = townRefusal(core, 'iron', cost.iron);
      lines.push({ good: 'iron', need: cost.iron, fromPlayer: 0, fromTown: cost.iron, coin: 0 });
    }
    own('cores', cost.cores);
    // The lines read in the recipe's order: iron, shards, cores.
    lines.sort((a, b) => RECIPE_INPUTS.indexOf(a.good) - RECIPE_INPUTS.indexOf(b.good));
  }
  const labour = to && fee ? fee.labour : 0;
  const q = (reason: string): ReforgeQuote => ({ ok: reason === '', reason, slot, from, to, settlement: s, lines, labour, total: labour });
  const closed = counterRefusal(core, 'forge');
  if (closed) return q(closed);
  if (!from) return q('Nothing there to reforge');
  if (isLauncher(from)) return q('A launcher cannot be reforged');
  if (!to) return q(`${itemName(from)} can take no more`);
  const away = smithRefusal(core);
  if (away) return q(away);
  if (short) return q(short);
  const coin = sim.state.player.coin;
  if (coin < labour) return q(`You need ${labour} coin (you have ${coin})`);
  return q('');
}

/** Reforge the item where it lies. The costs are paid exactly as a tempering pays them. */
export function reforgeItem(core: WorldCore, q: ReforgeQuote): ItemResult {
  const now = quoteReforge(core, q.slot);
  if (!now.ok) return failed(now.reason, now.from);
  if (q.settlement !== now.settlement || q.from !== now.from || q.to !== now.to || q.labour !== now.labour || q.total !== now.total
    || !sameLines(q.lines, now.lines)) return failed(STALE_QUOTE, now.from);
  const sim = core.sims[now.settlement], smith = sim.smithAtWork()!, step = tierIndex(now.to!);
  // The smith's iron: what his bin lacks comes up from the town's stock above its reserve first.
  const iron = sim.config.temper[step - 1].iron, inBin = Math.max(0, sim.state.places.forge.bin.iron);
  if (iron > inBin) sim.stockForge('iron', iron - inBin);
  const paid = sim.transfer(PLAYER, smith.id, now.labour, 'forge labour');
  sim.payTemper(step);
  retierItem(core, now.slot, now.to!);
  return { ok: true, reason: '', key: now.to, bag: -1, coin: paid };
}

// ---------------------------------------------------------------------------- the shelf

/**
 * What the forge would pay for the item in a loadout slot: half its reference value (rounded
 * down), out of the coin above the treasury floor. The piece goes onto the forge's shelf.
 */
export function quoteSellItem(core: WorldCore, slot: SlotRef): ItemQuote {
  const S = core.state, s = S.player.settlement;
  const key = slotItem(S.player.loadout, slot);
  const price = key ? Math.floor(referenceValue(key) / 2) : 0;
  const q = (reason: string): ItemQuote => ({ ok: reason === '', reason, side: 'sell', settlement: s, key, slot, index: -1, price });
  const closed = counterRefusal(core, 'forge', true);
  if (closed) return q(closed);
  if (!key) return q('Nothing there to sell');
  if (price <= 0) return q('The forge does not buy that');
  const spare = spareCoin(core, s);
  if (spare < price) return q(`The treasury is at its floor: it can pay ${spare} of ${price} coin today`);
  return q('');
}

/** Sell the item to the forge: it goes onto the shelf, and anyone with the coin can buy it back. */
export function sellItem(core: WorldCore, q: ItemQuote): ItemResult {
  if (!q.slot) return failed(STALE_QUOTE, q.key);
  const now = quoteSellItem(core, q.slot);
  if (!now.ok) return failed(now.reason, now.key);
  if (q.side !== 'sell' || q.settlement !== now.settlement || q.key !== now.key || q.price !== now.price) return failed(STALE_QUOTE, now.key);
  const s = now.settlement;
  const key = shelveItem(core, now.slot!, s);
  const paid = core.sims[s].transfer(TREASURY, PLAYER, now.price, 'trade');
  return { ok: true, reason: '', key, bag: -1, coin: paid };
}

/** What piece `index` on the shelf of the player's town costs: its reference value, to the treasury. */
export function quoteShelf(core: WorldCore, index: number): ItemQuote {
  const S = core.state, s = S.player.settlement, sim = core.sims[s];
  const shelf = S.settlements[s].shelf;
  const key = Number.isInteger(index) && index >= 0 && index < shelf.length ? shelf[index] : null;
  const price = key ? referenceValue(key) : 0;
  const q = (reason: string): ItemQuote => ({ ok: reason === '', reason, side: 'buy', settlement: s, key, slot: null, index, price });
  const closed = counterRefusal(core, 'forge');
  if (closed) return q(closed);
  if (!key) return q('The shelf has no such piece');
  const coin = sim.state.player.coin;
  if (coin < price) return q(`You need ${price} coin (you have ${coin})`);
  if (freeBagSlot(S.player.loadout) < 0) return q('Your bag is full');
  return q('');
}

/** Buy a piece off the shelf into the bag. */
export function buyShelf(core: WorldCore, q: ItemQuote): ItemResult {
  const now = quoteShelf(core, q.index);
  if (!now.ok) return failed(now.reason, now.key);
  if (q.side !== 'buy' || q.settlement !== now.settlement || q.key !== now.key || q.price !== now.price) return failed(STALE_QUOTE, now.key);
  const s = now.settlement;
  const bag = unshelveItem(core, s, now.index);
  const paid = core.sims[s].transfer(PLAYER, TREASURY, now.price, 'trade');
  return { ok: true, reason: '', key: now.key, bag, coin: paid };
}
