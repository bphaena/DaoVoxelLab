/**
 * The Inventory panel's model: fills `InventoryHudState` from the realm sim's loadout and purse,
 * and turns the panel's commands into the sim's own moves (`moveItem`, `setLook`).
 *
 * Pure (no three.js, no DOM): the sim is the single source of truth; this reads it and calls its
 * doors, and never holds an item or a coin of its own. Numbers on a stat card are read from the
 * combat tables (`combat/weapons/classes.ts`), so the card cannot drift from what a hit does.
 */
import type { CarryRow, EquipSlotView, GearCmd, GearSlotId, InventoryHudState, ItemView, LookChip, StatCard, StatLine } from '../../gearTypes';
import {
  BAG_SLOTS, CLASS_NAMES, LAUNCHER, LAUNCHER_IDS, LOOKS, LOOK_IDS, PRIMARY, SECONDARY, TIER_NAMES, bagSlot, classOf, freeBagSlot, isItemKey, isLauncher,
  itemName, slotItem, slotRefusal, tierIndex, tierOf,
  type ItemKey, type LoadoutState, type LookSlot, type SlotRef, type WorldSim,
} from '../../sim/world';
import { DASH_ART_QI, HEAVY_QI, LAUNCHER_STATS, TIER_STATS, statsOf, type ArtStats } from '../../combat/weapons/classes';
import { getWearable } from '../../voxel/entities/catalog';

/** What a command did, for the host's toast and sound. */
export interface GearOutcome {
  ok: boolean;
  /** '' = nothing to say. */
  text: string;
}

export const LOOKS_NOTE = 'Looks change nothing but how you look.';

const LOOK_SLOTS: readonly LookSlot[] = ['head', 'back', 'outfit'];
const SLOT_LABEL: Readonly<Record<string, string>> = {
  primary: 'Primary', secondary: 'Secondary', launcher: 'Qi Launcher', head: 'Hat', back: 'Back', outfit: 'Robe',
};
const EMPTY_WORD: Readonly<Record<string, string>> = {
  primary: 'Fists', secondary: 'Empty', launcher: 'No launcher', head: 'No hat', back: 'Nothing', outfit: 'Travelling robe',
};
const GOOD_LABEL: Readonly<Record<string, string>> = {
  grain: 'Grain', bread: 'Bread', wood: 'Wood', ore: 'Ore', iron: 'Iron', tools: 'Tools',
};
const GLYPH: Readonly<Record<string, string>> = {
  jian: 'Ji', twin_daggers: 'Da', dao: 'Do', greatsword: 'Zh', spear: 'Sp', staff: 'Bo',
};

export const isLookSlot = (id: GearSlotId): id is LookSlot => id === 'head' || id === 'back' || id === 'outfit';

/** The sim's name for a weapon slot of the panel (null for a look slot or a bad id). */
export function slotRef(id: GearSlotId): SlotRef | null {
  if (id === 'primary') return PRIMARY;
  if (id === 'secondary') return SECONDARY;
  if (id === 'launcher') return LAUNCHER;
  if (id.startsWith('bag:')) {
    const n = Number(id.slice(4));
    return Number.isInteger(n) && n >= 0 && n < BAG_SLOTS ? bagSlot(n) : null;
  }
  return null;
}

/** The look's name as the entity pack writes it ("Bamboo Douli"). */
export function lookName(id: string): string {
  try {
    return getWearable(id).name;
  } catch {
    return id;
  }
}

export function itemView(key: ItemKey): ItemView {
  if (isLauncher(key)) {
    const t = LAUNCHER_IDS.indexOf(key);
    return { key, name: itemName(key), glyph: `T${t + 1}`, kind: 'launcher', tier: t };
  }
  return { key, name: itemName(key), glyph: GLYPH[classOf(key) ?? ''] ?? '?', kind: 'melee', tier: tierIndex(key) };
}

function lookView(id: string): ItemView {
  const name = lookName(id);
  return { key: id, name, glyph: name.split(' ').map((w) => w[0]).join('').slice(0, 2), kind: 'look', tier: -1 };
}

const num = (n: number): string => String(Math.round(n * 100) / 100);

function artLine(a: ArtStats, qi: number): string {
  const shape = a.shape === 'ring' ? `a ring ${num(a.reach)} around you` : `reach ${num(a.reach)}, ${a.cone}° arc`;
  const more = [a.hits && a.hits > 1 ? `${a.hits} strikes` : '', a.travel ? `carries you ${num(a.travel)}` : '', a.backstab ? `×${num(a.backstab)} from behind` : ''].filter(Boolean);
  return `${a.name} (${qi} Qi): ×${num(a.damage)} damage, ${shape}${more.length ? `, ${more.join(', ')}` : ''}`;
}

/** Every number the class table holds for a weapon or a launcher, at its material. */
export function statCard(key: string): StatCard | null {
  if (LOOKS[key]) {
    const slot = LOOKS[key].slot;
    return { title: lookName(key), sub: `Look · ${SLOT_LABEL[slot]}`, stats: [], notes: [LOOKS_NOTE] };
  }
  if (!isItemKey(key)) return null;
  if (isLauncher(key)) {
    const s = LAUNCHER_STATS[key];
    return {
      title: s.name, sub: 'Qi Launcher · hotbar slot 4',
      stats: [
        { label: 'Blast radius', value: num(s.blastRadius) }, { label: 'Damage', value: num(s.damage) }, { label: 'Block power', value: num(s.blockPower) },
        { label: 'Cooldown', value: `${num(s.cooldown)} s` }, { label: 'Qi a shot', value: num(s.qi) }, { label: 'Rocket speed', value: num(s.speed) },
        { label: 'Recoil', value: `×${num(s.recoil)}` },
      ],
      notes: ['Its rocket carves a crater; fired at your feet it rocket-jumps you.'],
    };
  }
  const s = statsOf(key), tier = tierOf(key)!, T = TIER_STATS[tier];
  const stats: StatLine[] = [
    { label: 'Combo', value: `${s.hits} hits, ${s.cadence.toFixed(2)} s` }, { label: 'Reach', value: num(s.reach) }, { label: 'Arc', value: `${s.cone}°` },
    { label: 'Damage a hit', value: num(s.damage) }, { label: 'Knockback', value: num(s.knock) }, { label: 'Lift', value: num(s.lift) },
    { label: 'Strain a hit', value: num(s.strain) }, { label: 'Block power', value: num(s.blockPower) }, { label: 'Weight', value: s.weight },
    { label: 'Step-in', value: num(s.lunge) }, { label: 'Finisher', value: `×${num(s.finisher.damage)} damage` },
  ];
  return {
    title: itemName(key),
    sub: `${CLASS_NAMES[classOf(key)!]} · ${TIER_NAMES[tier]} ×${num(T.damage)} damage, ×${num(T.blockPower)} block power, ×${num(T.strain)} Strain, ×${num(T.knock)} knockback`,
    stats,
    notes: [`Heavy: ${artLine(s.heavy, HEAVY_QI)}`, s.dashArt ? `Dash art: ${artLine(s.dashArt, DASH_ART_QI)}` : 'Dash art: none, it is too heavy to dash with'],
  };
}

function rows(stock: Readonly<Record<string, number>>, keys: readonly string[], labels: Readonly<Record<string, string>>): CarryRow[] {
  return keys.map((k) => ({ label: labels[k] ?? k, qty: Math.max(0, stock[k] ?? 0) }));
}

const GOODS = ['grain', 'bread', 'wood', 'ore', 'iron', 'tools'] as const;

export class GearModel {
  readonly hud: InventoryHudState = {
    open: false, serial: 0, equip: [], bag: [], looks: [], spoils: [], pack: [], satchel: [], coin: 0, selected: null, card: null, hand: '',
  };
  private sig = '';

  constructor(private world: WorldSim) {
    this.refresh(true);
  }

  /** A new realm: the model reads the new sim from now on. */
  rebind(world: WorldSim): void {
    this.world = world;
    this.hud.selected = null;
    this.refresh(true);
  }

  get loadout(): LoadoutState {
    return this.world.state.player.loadout;
  }

  /** What the slot holds, as the sim has it: an item key, a look id, or null. */
  held(id: GearSlotId): string | null {
    const L = this.loadout;
    if (isLookSlot(id)) return L.looks[id];
    const ref = slotRef(id);
    return ref ? slotItem(L, ref) : null;
  }

  /** Re-read the sim; bumps `serial` only if something the panel shows changed. */
  refresh(force = false): void {
    const W = this.world, L = this.loadout, H = this.hud;
    const P = W.settlements[W.state.player.settlement].sim.state.player, pack = W.state.player.pack;
    const sig = JSON.stringify([L, P.coin, P.loot, P.carry, pack, H.selected, H.open]);
    if (!force && sig === this.sig) return;
    this.sig = sig;
    const weapon = (id: 'primary' | 'secondary' | 'launcher'): EquipSlotView => ({
      id, label: SLOT_LABEL[id], item: L[id] ? itemView(L[id]!) : null, inHand: id !== 'launcher' && L.hand === id && !!L[id], empty: EMPTY_WORD[id],
    });
    const look = (id: LookSlot): EquipSlotView => ({ id, label: SLOT_LABEL[id], item: L.looks[id] ? lookView(L.looks[id]!) : null, inHand: false, empty: EMPTY_WORD[id] });
    H.equip = [weapon('primary'), weapon('secondary'), weapon('launcher'), look('head'), look('back'), look('outfit')];
    H.bag = L.bag.map((k) => (k ? itemView(k) : null));
    const owned = new Set(L.unlocked);
    const chips: LookChip[] = [];
    for (const slot of LOOK_SLOTS) for (const id of LOOK_IDS) if (LOOKS[id].slot === slot && owned.has(id)) chips.push({ id, name: lookName(id), slot, worn: L.looks[slot] === id });
    H.looks = chips;
    H.spoils = [{ label: 'Ore', qty: P.loot.ore }, { label: 'Spirit shards', qty: P.loot.shards }, { label: 'Guardian Cores', qty: P.loot.cores }];
    H.pack = rows(pack as unknown as Record<string, number>, GOODS, GOOD_LABEL);
    H.satchel = rows(P.carry as unknown as Record<string, number>, GOODS, GOOD_LABEL).filter((r) => r.qty > 0);
    H.coin = P.coin;
    const inHandKey = L.hand === 'fists' ? null : L[L.hand];
    H.hand = inHandKey ? `${SLOT_LABEL[L.hand]}: ${itemName(inHandKey)}` : 'Fists';
    if (H.selected && !this.held(H.selected)) H.selected = null;
    const sel = H.selected ? this.held(H.selected) : null;
    H.card = sel ? statCard(sel) : null;
    H.serial++;
  }

  setOpen(on: boolean): void {
    if (this.hud.open === on) return;
    this.hud.open = on;
    if (!on) this.hud.selected = null;
    this.refresh(true);
  }

  /** Run a panel command against the sim. */
  dispatch(cmd: GearCmd): GearOutcome {
    const out = this.act(cmd);
    this.refresh(true);
    return out;
  }

  private act(cmd: GearCmd): GearOutcome {
    const W = this.world, L = this.loadout;
    const done = (text = ''): GearOutcome => ({ ok: true, text });
    const refused = (text: string): GearOutcome => ({ ok: false, text });
    switch (cmd.type) {
      case 'open':
        this.hud.open = true;
        return done();
      case 'close':
        this.hud.open = false;
        this.hud.selected = null;
        return done();
      case 'select':
        this.hud.selected = cmd.slot && this.held(cmd.slot) ? cmd.slot : null;
        return done();
      case 'move': {
        if (cmd.from === cmd.to) return done();
        const from = slotRef(cmd.from), to = slotRef(cmd.to);
        if (!from) return refused('Looks are worn from the wardrobe row');
        if (!to) return refused(`The ${SLOT_LABEL[cmd.to] ?? 'look'} slot takes a look, not a weapon`);
        const r = W.moveItem(from, to);
        if (!r.ok) return refused(r.reason);
        this.hud.selected = cmd.to;
        return done();
      }
      case 'use': {
        if (isLookSlot(cmd.slot)) {
          if (!L.looks[cmd.slot]) return done();
          const r = W.setLook(cmd.slot, null);
          return r.ok ? done() : refused(r.reason);
        }
        const from = slotRef(cmd.slot);
        const key = from ? slotItem(L, from) : null;
        if (!from || !key) return done();
        let to: SlotRef, toId: GearSlotId;
        if (from.slot === 'bag') {
          if (isLauncher(key)) [to, toId] = [LAUNCHER, 'launcher'];
          else if (!L.primary) [to, toId] = [PRIMARY, 'primary'];
          else if (!L.secondary) [to, toId] = [SECONDARY, 'secondary'];
          else [to, toId] = [PRIMARY, 'primary'];
        } else {
          const free = freeBagSlot(L);
          if (free < 0) return refused('Your bag is full');
          [to, toId] = [bagSlot(free), `bag:${free}`];
        }
        const why = slotRefusal(to, key);
        if (why) return refused(why);
        const r = W.moveItem(from, to);
        if (!r.ok) return refused(r.reason);
        this.hud.selected = toId;
        return done();
      }
      case 'look': {
        const look = LOOKS[cmd.id];
        if (!look) return refused('No such look');
        const r = W.setLook(look.slot, L.looks[look.slot] === cmd.id ? null : cmd.id);
        return r.ok ? done() : refused(r.reason);
      }
      default:
        // A counter's command: not this model's.
        return done();
    }
  }
}
