/**
 * The model of a counter's Trade panel: fills `CounterHudState` from the vendor table and the
 * sim's own quotes, and turns a click into quote-then-act through the realm sim's doors.
 *
 * Pure (no three.js, no DOM). It never moves a coin or a good itself: every number on the panel
 * is a quote the sim gave, every action hands that quote back, and every refusal is the sim's own
 * sentence. The Inn's meal is the town sim's old `playerBuyBread`; the health it restores is the
 * host's to apply (`CounterOutcome.heal`). The Forge's work tabs (commission, reforge, the shelf)
 * are built in `forgeModel.ts` from the same kind of quote.
 */
import type { CounterHudState, CounterTabId, GearCmd, GearSlotId, LookRow, ServiceRow, StockRow, TradeButton } from '../../gearTypes';
import { LOOKS, LOOK_IDS, RECIPES, TRADE_GOODS, askOf, isItemKey, itemName, vendorOpen, type GoodsQuote, type TradeGood, type Vendor, type WorldSim } from '../../sim/world';
import { clockString } from '../../sim';
import { MARKET_OPENS, MARKET_SHUTS, greetingOf } from './counterLines';
import { RECIPE_KEYS, commissionCard, pieceRows, recipeGrid, reforgeCard, sellRows, shelfRows } from './forgeModel';
import { lookName, slotRef } from './gearModel';

export interface CounterOutcome {
  ok: boolean;
  /** '' = nothing to say. */
  text: string;
  /** Health the host restores (a meal eaten at the Inn). */
  heal: number;
  /** A piece came off the anvil (made or reforged): the host strikes the sparks. */
  forged?: boolean;
}

/** What a meal at the Inn restores (it always has: the old bread prompt said the same). */
export const MEAL_HEAL = 30;
/** The lot sizes a counter offers to buy in. */
export const BUY_LOTS = [1, 5] as const;

export const GOOD_NAME: Readonly<Record<string, string>> = {
  grain: 'Grain', bread: 'Bread', wood: 'Wood', ore: 'Ore', iron: 'Iron', tools: 'Tools',
};
const LOOK_SLOTS = ['head', 'back', 'outfit'] as const;

/** A quote as a button: what the sim would do now, and its own words when that is less than asked. */
function button(label: string, q: GoodsQuote): TradeButton {
  return { label, qty: q.asked, ok: q.ok, why: q.ok ? q.note : q.reason, total: q.total };
}

const blank = (): CounterHudState => ({
  open: false, serial: 0, kind: 'inn', name: '', town: '', hours: '', greeting: '', tab: 'counter', tabs: [], stock: [], services: [], looks: [], packCap: 0,
  smith: '', smithAtWork: false, tiers: [], recipes: [], launchers: [], pieces: [], work: null, shelf: [], sellable: [],
  note: '', noteTone: '',
});

const FORGE_GOODS = ['ore', 'iron', 'wood'] as const;

export class CounterModel {
  readonly hud: CounterHudState = blank();
  /** The counter the panel is open at. */
  vendor: Vendor | null = null;
  /** The host says whether the player is below full health: a meal is for the hurt. */
  hurt = true;
  /** The recipe whose quote the Commission tab shows, and the piece whose quote the Reforge tab shows. */
  private recipe: string = RECIPE_KEYS[0];
  private piece: GearSlotId | null = null;
  private sig = '';

  constructor(private world: WorldSim) {}

  /** A new realm: whatever was open belonged to the old one. */
  rebind(world: WorldSim): void {
    this.world = world;
    this.close();
  }

  private get town() {
    return this.world.settlements[this.world.state.player.settlement];
  }

  /** Open the panel at a counter of the town the player stands in. */
  openAt(vendor: Vendor, tab: CounterTabId = 'counter'): void {
    const H = this.hud;
    this.vendor = vendor;
    H.open = true;
    H.kind = vendor.kind;
    H.name = vendor.name;
    H.town = this.world.state.settlements[vendor.settlement]?.name ?? '';
    H.greeting = greetingOf(H.town, vendor.kind);
    H.tabs = [{ id: 'counter', label: 'Counter' }];
    if (vendor.looks) H.tabs.push({ id: 'looks', label: 'Looks' });
    if (vendor.smith) H.tabs.push({ id: 'commission', label: 'Commission' }, { id: 'reforge', label: 'Reforge' }, { id: 'shelf', label: 'Shelf' });
    this.recipe = RECIPE_KEYS[0];
    this.piece = null;
    H.tab = H.tabs.some((t) => t.id === tab) ? tab : 'counter';
    H.note = '';
    H.noteTone = '';
    this.refresh(true);
  }

  close(): void {
    if (!this.hud.open && !this.vendor) return;
    this.vendor = null;
    this.hud.open = false;
    this.hud.note = '';
    this.hud.noteTone = '';
    this.hud.serial++;
    this.sig = '';
  }

  /** Re-read the sim; bumps `serial` only if something the panel shows changed. */
  refresh(force = false): void {
    const H = this.hud, v = this.vendor, W = this.world;
    if (!H.open || !v) return;
    if (W.state.player.settlement !== v.settlement) {
      // The counter belongs to a town the player has left.
      this.close();
      return;
    }
    const sim = this.town.sim, P = sim.state.player, pack = W.state.player.pack;
    const rec = W.state.settlements[v.settlement];
    // The clock is read every time and is not part of the signature: a minute passing redraws nothing.
    H.hours = `${clockString(W.state.minute)} · ${v.hours ? `open ${MARKET_OPENS} to ${MARKET_SHUTS}` : 'open all hours'}`;
    const sig = JSON.stringify([
      v.kind, v.settlement, H.tab, H.note, this.hurt, vendorOpen(v, W.state.minute), P.coin, P.loot, pack, rec.prices, sim.state.treasury,
      TRADE_GOODS.map((g) => sim.tradeAvailable(g)), W.state.player.loadout.unlocked, W.state.player.loadout.looks, sim.state.places.inn.bin.bread,
      // What a forge quote reads beside the above: every weapon held, the shelf, the smith, the stock the work may draw on.
      v.smith ? [W.state.player.loadout, rec.shelf, sim.smithAtWork(), FORGE_GOODS.map((g) => sim.forgeSpare(g)), this.recipe, this.piece] : 0,
    ]);
    if (!force && sig === this.sig) return;
    this.sig = sig;
    H.packCap = sim.config.playerCarryCap;

    const stock: StockRow[] = [];
    for (const good of TRADE_GOODS) {
      const sells = v.sells.indexOf(good) >= 0, buys = v.buys.indexOf(good) >= 0;
      if (!sells && !buys) continue;
      const yours = pack[good];
      stock.push({
        good, name: GOOD_NAME[good] ?? good,
        onHand: sim.tradeAvailable(good),
        ask: sells ? askOf(rec.prices[good]) : 0,
        bid: buys ? rec.prices[good] : 0,
        yours,
        buy: sells ? BUY_LOTS.map((n) => button(`+${n}`, W.quoteBuy(v.kind, good, n))) : [],
        sell: buys ? [button('−1', W.quoteSell(v.kind, good, 1)), button('All', W.quoteSell(v.kind, good, Math.max(1, yours)))] : [],
      });
    }
    H.stock = stock;

    const services: ServiceRow[] = [];
    if (v.meal) {
      const why = this.mealRefusal();
      services.push({
        id: 'meal', name: 'A meal at the counter', detail: `Eaten on the spot: restores ${MEAL_HEAL} health`, price: sim.config.breadPrice, yours: 0,
        buttons: [{ label: 'Eat', qty: 1, ok: !why, why, total: sim.config.breadPrice }],
      });
    }
    if (v.smith) {
      const ore = Math.max(0, P.loot.ore);
      services.push({
        id: 'spoils', name: 'Cave ore from your pouch', detail: 'Ore only: no town buys spirit shards or Guardian Cores', price: rec.prices.ore, yours: ore,
        buttons: [button('−1', W.quoteSpoils(1)), button('All', W.quoteSpoils(Math.max(1, ore)))],
      });
    }
    H.services = services;

    const looks: LookRow[] = [];
    if (v.looks) {
      const L = W.state.player.loadout;
      for (const slot of LOOK_SLOTS) {
        for (const id of LOOK_IDS) {
          if (LOOKS[id].slot !== slot) continue;
          const owned = L.unlocked.indexOf(id) >= 0;
          const q = W.quoteLook(id);
          looks.push({ id, name: lookName(id), slot, fee: LOOKS[id].fee, owned, worn: L.looks[slot] === id, ok: q.ok, why: owned ? '' : q.reason });
        }
      }
    }
    H.looks = looks;
    this.forge(v);
    H.serial++;
  }

  /** The Forge's work tabs: every recipe, every blade held, the shelf, and the selected quote. */
  private forge(v: Vendor): void {
    const H = this.hud, W = this.world;
    if (!v.smith) {
      H.smith = '';
      H.smithAtWork = false;
      H.tiers = [];
      H.recipes = [];
      H.launchers = [];
      H.pieces = [];
      H.shelf = [];
      H.sellable = [];
      H.work = null;
      return;
    }
    const smith = this.town.sim.smithAtWork();
    H.smithAtWork = !!smith && smith.working;
    H.smith = !smith ? 'This forge has no smith: nothing can be made or reforged here.'
      : smith.working ? `${smith.name} is at the anvil.`
        : `${smith.name} is away from the anvil: commissions and reforging wait until the smith is back at work. The shelf still trades.`;
    const grid = recipeGrid(W, this.recipe);
    H.tiers = grid.tiers;
    H.recipes = grid.recipes;
    H.launchers = grid.launchers;
    let pieces = pieceRows(W, this.piece);
    if (!pieces.some((p) => p.selected)) {
      // Nothing (or a piece since moved or sold) was selected: the first blade is.
      this.piece = pieces.length ? pieces[0].slot : null;
      pieces = pieceRows(W, this.piece);
    }
    H.pieces = pieces;
    H.shelf = shelfRows(W);
    H.sellable = sellRows(W);
    H.work = H.tab === 'commission' ? commissionCard(W, this.recipe) : H.tab === 'reforge' ? reforgeCard(W, this.piece) : null;
  }

  /** Why the Inn will not serve a meal right now ('' = it will). */
  private mealRefusal(): string {
    const v = this.vendor, W = this.world;
    if (!v || !v.meal) return 'Only the Inn serves a meal';
    const sim = this.town.sim, S = sim.state, price = sim.config.breadPrice;
    // The counter's own refusals (word of a robbery): asked of the sim, which words them.
    const probe = W.quoteBuy(v.kind, v.sells[0], 0).reason;
    if (probe && probe !== 'Nothing to trade' && probe.indexOf('does not') < 0) return probe;
    if (!this.hurt) return 'You are not hurt: a meal would mend nothing';
    if (S.player.coin < price) return `You need ${price} coin (you have ${S.player.coin})`;
    if (S.places.inn.bin.bread + S.places.barn.bin.bread <= 0) return 'The kitchen is out of bread';
    return '';
  }

  /** Run a panel command against the sim. */
  dispatch(cmd: GearCmd): CounterOutcome {
    const out = this.act(cmd);
    if (this.hud.open && cmd.type !== 'tab' && cmd.type !== 'recipe' && cmd.type !== 'piece') {
      this.hud.note = out.text;
      this.hud.noteTone = out.text ? (out.ok ? 'good' : 'bad') : '';
    }
    this.refresh(true);
    return out;
  }

  private act(cmd: GearCmd): CounterOutcome {
    const W = this.world, v = this.vendor;
    const done = (text = '', heal = 0): CounterOutcome => ({ ok: true, text, heal });
    const refused = (text: string): CounterOutcome => ({ ok: false, text, heal: 0 });
    if (cmd.type === 'leave') {
      this.close();
      return done();
    }
    if (!v || !this.hud.open) return refused('You are not at a counter');
    if (W.state.player.settlement !== v.settlement) return refused('You are not at a counter');
    switch (cmd.type) {
      case 'tab':
        if (this.hud.tabs.some((t) => t.id === cmd.tab)) this.hud.tab = cmd.tab;
        return done();
      case 'buy': {
        const q = W.quoteBuy(v.kind, cmd.good as TradeGood, cmd.qty);
        if (!q.ok) return refused(q.reason);
        const r = W.buyGoods(q);
        if (!r.ok) return refused(r.reason);
        return done(`Bought ${r.qty} ${cmd.good} for ${r.coin} coin${q.note ? ` · ${q.note}` : ''}`);
      }
      case 'sell': {
        const q = W.quoteSell(v.kind, cmd.good as TradeGood, cmd.qty);
        if (!q.ok) return refused(q.reason);
        const r = W.sellGoods(q);
        if (!r.ok) return refused(r.reason);
        return done(`Sold ${r.qty} ${cmd.good} for ${r.coin} coin${q.note ? ` · ${q.note}` : ''}`);
      }
      case 'spoils': {
        if (!v.smith) return refused('Only the Forge buys cave ore');
        const q = W.quoteSpoils(cmd.qty);
        if (!q.ok) return refused(q.reason);
        const r = W.sellSpoils(q);
        if (!r.ok) return refused(r.reason);
        return done(`Sold ${r.qty} cave ore for ${r.coin} coin${q.note ? ` · ${q.note}` : ''}`);
      }
      case 'meal': {
        const why = this.mealRefusal();
        if (why) return refused(why);
        const sim = this.town.sim, price = sim.config.breadPrice;
        if (!sim.playerBuyBread()) return refused('The kitchen is out of bread');
        return done(`A meal for ${price} coin · +${MEAL_HEAL} health`, MEAL_HEAL);
      }
      case 'unlock': {
        if (!v.looks) return refused('Looks are sold at the Market');
        const q = W.quoteLook(cmd.id);
        if (!q.ok) return refused(q.reason);
        const r = W.unlockLook(q);
        if (!r.ok) return refused(r.reason);
        return done(`${lookName(cmd.id)} is yours for ${r.coin} coin: wear it from the Inventory`);
      }
      case 'recipe':
        if (isItemKey(cmd.key) && RECIPES[cmd.key]) this.recipe = cmd.key;
        return done();
      case 'commission': {
        if (!v.smith) return refused('Only a forge makes weapons');
        if (!isItemKey(cmd.key)) return refused('The forge does not make that');
        this.recipe = RECIPES[cmd.key] ? cmd.key : this.recipe;
        const q = W.quoteForge(cmd.key);
        if (!q.ok) return refused(q.reason);
        const r = W.forgeItem(q);
        if (!r.ok) return refused(r.reason);
        return { ok: true, text: `${itemName(cmd.key)} made for ${r.coin} coin: it is in your weapon bag`, heal: 0, forged: true };
      }
      case 'piece':
        if (slotRef(cmd.slot)) this.piece = cmd.slot;
        return done();
      case 'reforge': {
        if (!v.smith) return refused('Only a forge reforges weapons');
        const ref = slotRef(cmd.slot);
        if (!ref) return refused('Nothing there to reforge');
        this.piece = cmd.slot;
        const q = W.quoteReforge(ref);
        if (!q.ok) return refused(q.reason);
        const r = W.reforgeItem(q);
        if (!r.ok) return refused(r.reason);
        return { ok: true, text: `Reforged for ${r.coin} coin: ${r.key ? itemName(r.key) : 'the piece'}`, heal: 0, forged: true };
      }
      case 'shelfBuy': {
        if (!v.smith) return refused('Only a forge keeps a shelf');
        const q = W.quoteShelf(cmd.index);
        if (!q.ok) return refused(q.reason);
        const r = W.buyShelf(q);
        if (!r.ok) return refused(r.reason);
        return done(`Bought ${r.key ? itemName(r.key) : 'the piece'} off the shelf for ${r.coin} coin`);
      }
      case 'sellItem': {
        if (!v.smith) return refused('Only a forge buys weapons');
        const ref = slotRef(cmd.slot);
        if (!ref) return refused('Nothing there to sell');
        const q = W.quoteSellItem(ref);
        if (!q.ok) return refused(q.reason);
        const r = W.sellItem(q);
        if (!r.ok) return refused(r.reason);
        return done(`Sold ${r.key ? itemName(r.key) : 'the piece'} for ${r.coin} coin: it is on the shelf`);
      }
      default:
        return refused('');
    }
  }
}
