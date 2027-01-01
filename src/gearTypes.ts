/**
 * View models of the Inventory panel (and of the counters that reuse its bag): read-only state in,
 * commands out. The host (`src/npc/gear`) fills these from the realm sim's loadout and purse; the
 * panels (`src/ui/Inventory.ts`) only draw them and dispatch `GearCmd`s. No DOM, no three.js.
 */

/** A place an item or a look can be: an equipment slot or one of the bag's 24 cells. */
export type GearSlotId = 'primary' | 'secondary' | 'launcher' | 'head' | 'back' | 'outfit' | `bag:${number}`;

/** One number on a stat card. */
export interface StatLine {
  label: string;
  value: string;
}

/** Everything the panel says about one item: its name and every number its class table holds. */
export interface StatCard {
  title: string;
  /** "Forged Iron · ×1.25 damage", "Qi Launcher", "Look: hat". */
  sub: string;
  stats: StatLine[];
  /** Plain sentences under the numbers (the Heavy, the Dash art, what a look does). */
  notes: string[];
}

export interface ItemView {
  /** The sim's item key (`jian:iron`, `qi_launcher_t2`) or a look id. */
  key: string;
  name: string;
  /** Two or three letters for the cell ("Ji", "Za", "T2"). */
  glyph: string;
  kind: 'melee' | 'launcher' | 'look';
  /** Material tier 0..3 for a weapon, launcher tier 0..2, -1 for a look. */
  tier: number;
}

export interface EquipSlotView {
  id: GearSlotId;
  label: string;
  item: ItemView | null;
  /** The weapon that is out (Primary or Secondary). */
  inHand: boolean;
  /** What the empty slot says ("Fists", "No hat"). */
  empty: string;
}

/** A look the player owns, as a chip under the equipment slots. */
export interface LookChip {
  id: string;
  name: string;
  slot: 'head' | 'back' | 'outfit';
  worn: boolean;
}

/** A read-only row of what the player carries besides weapons. */
export interface CarryRow {
  label: string;
  qty: number;
}

export interface InventoryHudState {
  open: boolean;
  /** Bumped whenever anything below changed: the panel redraws only then. */
  serial: number;
  equip: EquipSlotView[];
  bag: (ItemView | null)[];
  looks: LookChip[];
  /** Ore, spirit shards and Guardian Cores from the cave. */
  spoils: CarryRow[];
  /** Trade goods bought or carried for a delivery. */
  pack: CarryRow[];
  /** What a town job has put in the satchel, to be turned in. */
  satchel: CarryRow[];
  coin: number;
  /** The selected slot and its card (null: nothing selected). */
  selected: GearSlotId | null;
  card: StatCard | null;
  /** "Fists", "Primary: Wood & Bronze Jian". */
  hand: string;
}

// ---------------------------------------------------------------------------- the counters

export type CounterKindId = 'inn' | 'forge' | 'market';
export type CounterTabId = 'counter' | 'looks' | 'commission' | 'reforge' | 'shelf';

/** One thing a click at a counter can do, already quoted by the sim. */
export interface TradeButton {
  label: string;
  /** Units asked for. */
  qty: number;
  /** The sim would do it (perhaps for fewer units than asked: then `why` says so). */
  ok: boolean;
  /** The sim's own words when it would refuse or do less. */
  why: string;
  /** Coin that would change hands. */
  total: number;
}

/** One good at a counter: what the town has to spare, its two prices, what the player carries. */
export interface StockRow {
  good: string;
  name: string;
  /** What the town will part with: its stock above the reserve. */
  onHand: number;
  /** Coin a unit to buy (0: this counter does not sell it). */
  ask: number;
  /** Coin a unit the town pays (0: this counter does not buy it). */
  bid: number;
  /** Units in the player's pack. */
  yours: number;
  buy: TradeButton[];
  sell: TradeButton[];
}

/** A counter's own service beside its goods: the Inn's meal, the Forge buying cave ore out of the pouch. */
export interface ServiceRow {
  id: 'meal' | 'spoils';
  name: string;
  detail: string;
  /** Coin: what a meal costs, what a unit of cave ore fetches. */
  price: number;
  yours: number;
  buttons: TradeButton[];
}

/** A look at the Market: a one-time fee, then it is in the wardrobe for good. */
export interface LookRow {
  id: string;
  name: string;
  slot: 'head' | 'back' | 'outfit';
  fee: number;
  owned: boolean;
  worn: boolean;
  /** Not owned: the sim would take the fee now. */
  ok: boolean;
  why: string;
}

// ---------------------------------------------------------------------------- the forge's work

/** One input of a piece of forge work, as the sim quoted it. */
export interface WorkLineView {
  good: string;
  label: string;
  need: number;
  /** Handed in by the player: the pouch first, then the pack. */
  yours: number;
  /** Supplied by the town (a commission) or by the smith (a reforge's iron). */
  town: number;
  /** What the town's part costs at its ask (0: a reforge's iron is the smith's own). */
  coin: number;
  /** Only the player can supply it (spirit shards, Guardian Cores). */
  ownOnly: boolean;
  /** The player is short of it and nobody else supplies it. */
  short: boolean;
}

/** The quote for the selected recipe or piece: every line, the labour, the total and the sim's verdict. */
export interface WorkCard {
  kind: 'commission' | 'reforge';
  /** What the button sends back: the recipe's item key, or the loadout slot. */
  id: string;
  title: string;
  sub: string;
  lines: WorkLineView[];
  /** Coin to the smith. */
  labour: number;
  /** Everything the player pays. */
  total: number;
  ok: boolean;
  /** The sim's own refusal ('' when it would do the work). */
  why: string;
  /** The button's words. */
  action: string;
  /** A plain sentence under the total. */
  note: string;
}

/** A recipe in the commission grid: its name and what it would cost the player right now. */
export interface RecipeCell {
  key: string;
  name: string;
  total: number;
  ok: boolean;
  why: string;
  selected: boolean;
}

/** One weapon class across the materials a forge makes from scratch. */
export interface RecipeRow {
  label: string;
  cells: (RecipeCell | null)[];
}

/** A melee weapon the player holds, as a candidate for reforging. */
export interface PieceRow {
  slot: GearSlotId;
  /** "Primary", "Bag 3". */
  where: string;
  item: ItemView;
  /** What it becomes ('' when it can take no more). */
  to: string;
  labour: number;
  ok: boolean;
  why: string;
  selected: boolean;
}

/** A piece on the forge's shelf, or one of the player's the forge would buy. */
export interface ShelfRow {
  /** Its place on the shelf (buying), or -1. */
  index: number;
  /** The loadout slot it is in (selling), or null. */
  slot: GearSlotId | null;
  where: string;
  item: ItemView;
  price: number;
  ok: boolean;
  why: string;
}

export interface CounterHudState {
  open: boolean;
  serial: number;
  kind: CounterKindId;
  /** "Drunken Crane Inn". */
  name: string;
  town: string;
  /** "09:00 · open 06:00 to 20:00", "09:00 · always open". */
  hours: string;
  /** What the keeper says, fit to this venue in this town. */
  greeting: string;
  tab: CounterTabId;
  tabs: { id: CounterTabId; label: string }[];
  stock: StockRow[];
  services: ServiceRow[];
  looks: LookRow[];
  /** The most of one good the pack holds. */
  packCap: number;
  // --- the Forge only
  /** "Tie Dachui is at the anvil", or why no work can be done now. */
  smith: string;
  smithAtWork: boolean;
  /** The materials a forge makes from scratch, as the grid's column heads. */
  tiers: string[];
  recipes: RecipeRow[];
  launchers: RecipeCell[];
  /** The player's melee weapons, for the Reforge tab. */
  pieces: PieceRow[];
  /** The quote of the selected recipe (Commission) or piece (Reforge); null when nothing is selected. */
  work: WorkCard | null;
  /** What is on the shelf, and what of the player's the forge would buy. */
  shelf: ShelfRow[];
  sellable: ShelfRow[];
  /** The last thing that happened here ("Bought 5 bread for 15 coin", a refusal). */
  note: string;
  noteTone: 'good' | 'bad' | '';
}

export type GearCmd =
  | { type: 'open' }
  | { type: 'close' }
  | { type: 'select'; slot: GearSlotId | null }
  /** Drag and drop: move or swap. */
  | { type: 'move'; from: GearSlotId; to: GearSlotId }
  /** Double-click: equip from the bag, or put an equipped item back in it. */
  | { type: 'use'; slot: GearSlotId }
  /** Wear a look the player owns (or take it off if it is on). */
  | { type: 'look'; id: string }
  /** Write the session to a JSON file / read one back (the Inventory's footer). */
  | { type: 'exportSave' }
  | { type: 'importSave' }
  // --- at a counter
  | { type: 'leave' }
  | { type: 'tab'; tab: CounterTabId }
  | { type: 'buy'; good: string; qty: number }
  | { type: 'sell'; good: string; qty: number }
  | { type: 'meal' }
  | { type: 'spoils'; qty: number }
  /** Pay a look's one-time fee at the Market. */
  | { type: 'unlock'; id: string }
  // --- at the Forge
  /** Show a recipe's quote / have it made. */
  | { type: 'recipe'; key: string }
  | { type: 'commission'; key: string }
  /** Show a piece's reforge quote / have it reforged one material step. */
  | { type: 'piece'; slot: GearSlotId }
  | { type: 'reforge'; slot: GearSlotId }
  /** Buy a piece off the shelf / sell one of the player's onto it. */
  | { type: 'shelfBuy'; index: number }
  | { type: 'sellItem'; slot: GearSlotId };

/** What the host hands the HUD. */
export interface GearHud {
  inventory: InventoryHudState;
  counter: CounterHudState;
  dispatch(cmd: GearCmd): void;
}
