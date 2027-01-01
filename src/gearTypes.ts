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

export type GearCmd =
  | { type: 'open' }
  | { type: 'close' }
  | { type: 'select'; slot: GearSlotId | null }
  /** Drag and drop: move or swap. */
  | { type: 'move'; from: GearSlotId; to: GearSlotId }
  /** Double-click: equip from the bag, or put an equipped item back in it. */
  | { type: 'use'; slot: GearSlotId }
  /** Wear a look the player owns (or take it off if it is on). */
  | { type: 'look'; id: string };

/** What the host hands the HUD. */
export interface GearHud {
  inventory: InventoryHudState;
  dispatch(cmd: GearCmd): void;
}
