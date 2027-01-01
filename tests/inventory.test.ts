/**
 * The Inventory (M1 plan §10): the mouse panels' arbiter, the panel's model over the realm sim's
 * loadout, the loadout pushed into combat, and the worn looks on the avatar's joints.
 *
 * The model owns nothing: every move is the sim's own `moveItem` / `setLook`, and the three
 * identities are recomputed from raw state (`expectHonest`) after every scripted command.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import * as COMBAT from '../src/combat/weapons/classes';
import { CLASS_STATS, DASH_ART_QI, HEAVY_QI, LAUNCHER_STATS, TIER_STATS, statsOf } from '../src/combat/weapons/classes';
import type { GearCmd, GearSlotId } from '../src/gearTypes';
import { GearHost, combatKey } from '../src/npc/gear/GearHost';
import { GearModel, LOOKS_NOTE, itemView, lookName, slotRef, statCard } from '../src/npc/gear/gearModel';
import { PlayerWardrobe, isOwnRobe } from '../src/npc/gear/PlayerWardrobe';
import {
  BAG_SLOTS, CLASS_NAMES, ITEM_KEYS, LAUNCHER_IDS, LAUNCHER_NAMES, LOOKS, LOOK_IDS, MATERIAL_TIERS, STARTER_KIT, TIER_NAMES, WEAPON_CLASSES,
  createWorldSim, defaultWorldSpec, itemName,
} from '../src/sim/world';
import type { ItemKey, WorldCore, WorldSim } from '../src/sim/world';
import { mintItem, unlock } from '../src/sim/world/loadout';
import { MousePanels, mousePanelsOf } from '../src/ui/mousePanels';
import { CONTROLS } from '../src/ui/controls';
import { expectHonest } from './worldChecks';

const SOURCES = import.meta.glob(['../src/ui/Inventory.ts', '../src/ui/gearStyles.ts', '../src/npc/gear/*.ts', '../src/gearTypes.ts', '../src/npc/index.ts', '../src/npc/society/Society.ts'], {
  query: '?raw', import: 'default', eager: true,
}) as Record<string, string>;
const README = (import.meta.glob('../README.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)['../README.md'];

function realm(seed = 7): WorldSim {
  const spec = defaultWorldSpec();
  spec.rules = { macro: { auto: false }, threats: { ambushPct: { bandits: 0, cultists: 0, wolves: 0, boar: 0 } } };
  return createWorldSim({ seed, spec });
}

/** The books' doors take the realm's core; a test reaches them through the pieces a `WorldSim` shows. */
function coreOf(w: WorldSim): WorldCore {
  return { state: w.state, sims: w.settlements.map((s) => s.sim), specs: w.settlements.map((s) => s.spec), emit: () => {} };
}

/** Put `key` in the bag as a forge would (counted as minted). */
function give(w: WorldSim, key: ItemKey): GearSlotId {
  const at = mintItem(coreOf(w), key);
  expect(at).toBeGreaterThanOrEqual(0);
  return `bag:${at}`;
}

// ---------------------------------------------------------------------------- the arbiter

function pointer() {
  const calls: string[] = [];
  const host = { game: { mousePanel: false }, input: { exitLock: () => void calls.push('exit'), requestLock: () => void calls.push('lock') } };
  return { host, calls };
}

describe('mouse panels: one arbiter frees and re-captures the pointer', () => {
  it('frees the pointer when the first panel opens and takes it back when the last one closes', () => {
    const { host, calls } = pointer();
    const panels = new MousePanels(host);
    expect(panels.any).toBe(false);
    expect(panels.set('talk', true)).toBe(true);
    expect(host.game.mousePanel).toBe(true);
    expect(calls).toEqual(['exit']);
    // A second panel changes nothing for the pointer; closing one of two does not either.
    expect(panels.set('inventory', true)).toBe(false);
    expect(panels.set('talk', false)).toBe(false);
    expect(calls).toEqual(['exit']);
    expect(panels.names).toEqual(['inventory']);
    expect(host.game.mousePanel).toBe(true);
    expect(panels.set('inventory', false)).toBe(true);
    expect(host.game.mousePanel).toBe(false);
    expect(calls).toEqual(['exit', 'lock']);
  });

  it('saying the same thing twice does nothing, as Talk and the Desk say it every frame', () => {
    const { host, calls } = pointer();
    const panels = new MousePanels(host);
    for (let i = 0; i < 5; i++) {
      panels.set('talk', false);
      panels.set('desk', false);
    }
    expect(calls).toEqual([]);
    for (let i = 0; i < 5; i++) panels.set('desk', true);
    expect(calls).toEqual(['exit']);
    expect(panels.isOpen('desk')).toBe(true);
    expect(panels.isOpen('talk')).toBe(false);
  });

  it('there is one arbiter per game, and Talk, the Desk and the Inventory all go through it', () => {
    const { host } = pointer();
    expect(mousePanelsOf(host)).toBe(mousePanelsOf({ game: host.game, input: host.input }));
    expect(mousePanelsOf(pointer().host)).not.toBe(mousePanelsOf(host));
    const society = SOURCES['../src/npc/society/Society.ts'];
    expect(society).toContain("panels.set('talk', this.talk.open)");
    expect(society).toContain("panels.set('desk', this.desk.open)");
    // Nobody but the arbiter writes the flag or moves the lock for a panel.
    expect(society).not.toMatch(/game\.mousePanel\s*=/);
    expect(SOURCES['../src/npc/gear/GearHost.ts']).toContain("this.panels.set('inventory', on)");
    expect(SOURCES['../src/npc/gear/GearHost.ts']).not.toMatch(/game\.mousePanel\s*=|exitLock|requestLock/);
  });
});

// ---------------------------------------------------------------------------- ids and names

describe('combat and the sim name the same weapons', () => {
  it('the three id lists are equal, in order', () => {
    expect([...COMBAT.WEAPON_CLASSES]).toEqual([...WEAPON_CLASSES]);
    expect([...COMBAT.MATERIAL_TIERS]).toEqual([...MATERIAL_TIERS]);
    expect([...COMBAT.LAUNCHER_IDS]).toEqual([...LAUNCHER_IDS]);
  });

  it('and so are the names, so a card and a recipe never disagree', () => {
    for (const c of WEAPON_CLASSES) expect(CLASS_STATS[c].name).toBe(CLASS_NAMES[c]);
    for (const t of MATERIAL_TIERS) expect(TIER_STATS[t].name).toBe(TIER_NAMES[t]);
    for (const l of LAUNCHER_IDS) expect(LAUNCHER_STATS[l].name).toBe(LAUNCHER_NAMES[l]);
    for (const k of ITEM_KEYS) expect(COMBAT.gearName(k)).toBe(itemName(k));
  });

  it('the interim temper-to-material table is gone from the village host', () => {
    expect(SOURCES['../src/npc/index.ts']).not.toContain('SWORD_MATERIALS');
    expect(SOURCES['../src/npc/index.ts']).not.toMatch(/setLoadout\(/);
  });
});

// ---------------------------------------------------------------------------- the model

describe('inventory model: the sim\'s loadout, shown and moved', () => {
  it('opens on the starting kit: the Jian in hand, the Fire-Tube, the starter robe, an empty bag', () => {
    const w = realm();
    const m = new GearModel(w);
    const H = m.hud;
    expect(H.open).toBe(false);
    expect(H.equip.map((s) => [s.id, s.label, s.item?.key ?? null, s.inHand])).toEqual([
      ['primary', 'Primary', STARTER_KIT.primary, true], ['secondary', 'Secondary', null, false], ['launcher', 'Qi Launcher', STARTER_KIT.launcher, false],
      ['head', 'Hat', null, false], ['back', 'Back', null, false], ['outfit', 'Robe', STARTER_KIT.look, false],
    ]);
    expect(H.bag).toHaveLength(BAG_SLOTS);
    expect(H.bag.every((c) => c === null)).toBe(true);
    expect(H.looks).toEqual([{ id: STARTER_KIT.look, name: lookName(STARTER_KIT.look), slot: 'outfit', worn: true }]);
    expect(H.hand).toBe('Primary: Wood & Bronze Jian');
    expect(H.spoils.map((r) => r.label)).toEqual(['Ore', 'Spirit shards', 'Guardian Cores']);
    expect(H.pack.map((r) => r.label)).toEqual(['Grain', 'Bread', 'Wood', 'Ore', 'Iron', 'Tools']);
    expect(H.coin).toBe(w.settlement(w.state.player.settlement).sim.state.player.coin);
  });

  it('redraws only when something it shows changed', () => {
    const w = realm();
    const m = new GearModel(w);
    const at = m.hud.serial;
    m.refresh();
    m.refresh();
    expect(m.hud.serial).toBe(at);
    give(w, 'dao:iron');
    m.refresh();
    expect(m.hud.serial).toBe(at + 1);
    expect(m.hud.bag[0]).toEqual(itemView('dao:iron'));
    w.settlement(0).sim.state.player.loot.shards += 3;
    m.refresh();
    expect(m.hud.serial).toBe(at + 2);
    expect(m.hud.spoils[1].qty).toBe(3);
    w.settlement(0).sim.state.player.loot.shards -= 3;
  });

  it('double-click equips from the bag and puts an equipped weapon away; the books hold after each', () => {
    const w = realm();
    const m = new GearModel(w);
    const L = w.state.player.loadout;
    const dao = give(w, 'dao:iron'), cannon = give(w, 'qi_launcher_t2'), spear = give(w, 'spear:wood_bronze');
    const run = (cmd: GearCmd) => {
      const r = m.dispatch(cmd);
      expectHonest(w, JSON.stringify(cmd));
      expect(w.snapshot().audit.itemsOk).toBe(true);
      return r;
    };
    // A blade goes to the first empty weapon slot; a launcher swaps into the launcher slot.
    expect(run({ type: 'use', slot: dao })).toEqual({ ok: true, text: '' });
    expect(L.secondary).toBe('dao:iron');
    expect(m.hud.selected).toBe('secondary');
    expect(run({ type: 'use', slot: cannon }).ok).toBe(true);
    expect(L.launcher).toBe('qi_launcher_t2');
    expect(L.bag[1]).toBe('qi_launcher_t1');
    // Both weapon slots taken: the next one swaps with the Primary.
    expect(run({ type: 'use', slot: spear }).ok).toBe(true);
    expect(L.primary).toBe('spear:wood_bronze');
    expect(L.bag[2]).toBe('jian:wood_bronze');
    expect(L.hand).toBe('primary');
    // Putting the Primary away leaves the fists; the hand never points at an empty slot.
    expect(run({ type: 'use', slot: 'primary' }).ok).toBe(true);
    expect(L.primary).toBeNull();
    expect(L.bag[0]).toBe('spear:wood_bronze');
    expect(L.hand).toBe('fists');
    expect(m.hud.hand).toBe('Fists');
    expect(m.hud.equip[0].inHand).toBe(false);
    // An empty cell does nothing.
    expect(run({ type: 'use', slot: 'bag:20' })).toEqual({ ok: true, text: '' });
  });

  it('a drop on the wrong kind of slot bounces with the sim\'s own words, and nothing moves', () => {
    const w = realm();
    const m = new GearModel(w);
    const L = w.state.player.loadout;
    const dao = give(w, 'dao:iron'), cannon = give(w, 'qi_launcher_t2');
    const before = JSON.stringify(L);
    expect(m.dispatch({ type: 'move', from: cannon, to: 'primary' })).toEqual({ ok: false, text: 'A launcher goes in the launcher slot' });
    expect(m.dispatch({ type: 'move', from: dao, to: 'launcher' })).toEqual({ ok: false, text: 'Only a launcher goes in the launcher slot' });
    // A swap must suit both ends: the Jian cannot land in the launcher's place.
    expect(m.dispatch({ type: 'move', from: 'primary', to: 'launcher' }).ok).toBe(false);
    expect(m.dispatch({ type: 'move', from: dao, to: 'head' })).toEqual({ ok: false, text: 'The Hat slot takes a look, not a weapon' });
    expect(m.dispatch({ type: 'move', from: 'outfit', to: 'bag:5' }).ok).toBe(false);
    expect(JSON.stringify(L)).toBe(before);
    // The good drops: onto a slot, onto another cell (a swap), onto an empty cell.
    expect(m.dispatch({ type: 'move', from: dao, to: 'secondary' }).ok).toBe(true);
    expect(m.dispatch({ type: 'move', from: cannon, to: 'launcher' }).ok).toBe(true);
    expect(m.dispatch({ type: 'move', from: 'bag:1', to: 'bag:23' }).ok).toBe(true);
    expect(L.bag[23]).toBe('qi_launcher_t1');
    expect(m.dispatch({ type: 'move', from: 'bag:23', to: 'bag:23' }).ok).toBe(true);
    expectHonest(w);
  });

  it('a full bag refuses to take the weapon in hand', () => {
    const w = realm();
    const m = new GearModel(w);
    for (let i = 0; i < BAG_SLOTS; i++) give(w, 'staff:wood_bronze');
    expect(m.dispatch({ type: 'use', slot: 'primary' })).toEqual({ ok: false, text: 'Your bag is full' });
    expect(w.state.player.loadout.primary).toBe(STARTER_KIT.primary);
    expectHonest(w);
  });

  it('owned looks are chips: a click wears one, a click on the worn one takes it off', () => {
    const w = realm();
    const m = new GearModel(w);
    const core = coreOf(w), L = w.state.player.loadout;
    for (const id of ['bamboo_douli', 'sect_cloak', 'jade_sect_robes', 'princess_crown']) unlock(core, id);
    m.refresh();
    expect(m.hud.looks.map((l) => l.id)).toEqual(['bamboo_douli', 'princess_crown', 'sect_cloak', 'peasant_linen', 'jade_sect_robes']);
    expect(m.dispatch({ type: 'look', id: 'bamboo_douli' }).ok).toBe(true);
    expect(m.dispatch({ type: 'look', id: 'sect_cloak' }).ok).toBe(true);
    expect(m.dispatch({ type: 'look', id: 'jade_sect_robes' }).ok).toBe(true);
    expect(L.looks).toEqual({ head: 'bamboo_douli', back: 'sect_cloak', outfit: 'jade_sect_robes' });
    expect(m.hud.equip.slice(3).map((s) => s.item?.name)).toEqual([lookName('bamboo_douli'), lookName('sect_cloak'), lookName('jade_sect_robes')]);
    expect(m.hud.looks.filter((l) => l.worn).map((l) => l.id)).toEqual(['bamboo_douli', 'sect_cloak', 'jade_sect_robes']);
    // Another hat replaces the first; the worn one clicked again comes off; so does a double-click on the slot.
    expect(m.dispatch({ type: 'look', id: 'princess_crown' }).ok).toBe(true);
    expect(L.looks.head).toBe('princess_crown');
    expect(m.dispatch({ type: 'look', id: 'princess_crown' }).ok).toBe(true);
    expect(L.looks.head).toBeNull();
    expect(m.dispatch({ type: 'use', slot: 'back' }).ok).toBe(true);
    expect(L.looks.back).toBeNull();
    // A look that was never paid for is refused by the sim.
    expect(m.dispatch({ type: 'look', id: 'royal_brocade' }).ok).toBe(false);
    expect(L.looks.outfit).toBe('jade_sect_robes');
    expectHonest(w);
  });

  it('every look the market can unlock has a name in the entity pack', () => {
    for (const id of LOOK_IDS) {
      expect(lookName(id), id).not.toBe(id);
      expect(statCard(id)).toMatchObject({ title: lookName(id), stats: [], notes: [LOOKS_NOTE] });
    }
  });
});

// ---------------------------------------------------------------------------- the stat card

describe('stat card: every number is the combat table\'s', () => {
  it('a weapon\'s card is its class at its material', () => {
    for (const key of ITEM_KEYS.filter((k) => !LAUNCHER_STATS[k as keyof typeof LAUNCHER_STATS])) {
      const card = statCard(key)!, s = statsOf(key);
      const at = (label: string) => card.stats.find((x) => x.label === label)!.value;
      expect(card.title).toBe(itemName(key));
      expect(at('Combo')).toBe(`${s.hits} hits, ${s.cadence.toFixed(2)} s`);
      expect(Number(at('Reach'))).toBe(s.reach);
      expect(at('Arc')).toBe(`${s.cone}°`);
      expect(Number(at('Damage a hit'))).toBeCloseTo(s.damage, 2);
      expect(Number(at('Knockback'))).toBeCloseTo(s.knock, 2);
      expect(Number(at('Lift'))).toBe(s.lift);
      expect(Number(at('Strain a hit'))).toBeCloseTo(s.strain, 2);
      expect(Number(at('Block power'))).toBeCloseTo(s.blockPower, 2);
      expect(at('Weight')).toBe(s.weight);
      expect(Number(at('Step-in'))).toBe(s.lunge);
      expect(card.notes[0]).toContain(`${s.heavy.name} (${HEAVY_QI} Qi)`);
      expect(card.notes[1]).toContain(s.dashArt ? `${s.dashArt.name} (${DASH_ART_QI} Qi)` : 'none');
      expect(card.sub).toContain(`×${s.mult} damage`);
    }
  });

  it('a launcher\'s card is the launcher table', () => {
    for (const id of LAUNCHER_IDS) {
      const card = statCard(id)!, s = LAUNCHER_STATS[id];
      expect(card.title).toBe(s.name);
      expect(card.stats.map((x) => x.value)).toEqual([String(s.blastRadius), String(s.damage), String(s.blockPower), `${s.cooldown} s`, String(s.qi), String(s.speed), `×${s.recoil}`]);
    }
  });

  it('selecting a slot shows its card; an emptied slot lets go of the selection', () => {
    const w = realm();
    const m = new GearModel(w);
    m.dispatch({ type: 'select', slot: 'primary' });
    expect(m.hud.card?.title).toBe('Wood & Bronze Jian');
    m.dispatch({ type: 'select', slot: 'bag:3' });
    expect(m.hud.selected).toBeNull();
    expect(m.hud.card).toBeNull();
    m.dispatch({ type: 'select', slot: 'outfit' });
    expect(m.hud.card?.notes).toEqual([LOOKS_NOTE]);
    expect(slotRef('bag:24')).toBeNull();
    expect(slotRef('head')).toBeNull();
  });

  it('the panel text names no stat the game does not have', () => {
    for (const [path, src] of Object.entries(SOURCES)) expect(src, path).not.toMatch(/poise/i);
    expect(SOURCES['../src/ui/Inventory.ts']).toContain(LOOKS_NOTE);
    // The save buttons send commands like every other control; the panel does no file work itself.
    expect(SOURCES['../src/ui/Inventory.ts']).toMatch(/type: 'exportSave'/);
    expect(SOURCES['../src/ui/Inventory.ts']).toMatch(/type: 'importSave'/);
    expect(SOURCES['../src/ui/Inventory.ts']).not.toMatch(/saveIO|Blob|FileReader|localStorage/);
  });
});

// ---------------------------------------------------------------------------- the host

function hostRig(w: WorldSim) {
  const realmLike = { world: w };
  const pressed = new Set<string>();
  const handlers: Record<string, (() => void)[]> = {};
  const pushes: unknown[] = [];
  const combat = {
    loadout: { primary: null as string | null, secondary: null as string | null, launcher: null as string | null, hand: 'fists' as 'primary' | 'secondary' | 'fists' },
    onHandChange: null as ((hand: 'primary' | 'secondary' | 'fists') => void) | null,
    setLoadout(next: Record<string, unknown>) {
      pushes.push({ ...next });
      Object.assign(this.loadout, next);
    },
  };
  const lock: string[] = [];
  const toasts: string[] = [];
  const ctx = {
    game: { mousePanel: false, tunerOpen: false, time: 0 },
    input: {
      pressed: (c: string) => pressed.has(c), rawPressed: (c: string) => pressed.has(c),
      exitLock: () => void lock.push('exit'), requestLock: () => void lock.push('lock'),
    },
    events: { on: (name: string, fn: () => void) => void (handlers[name] ??= []).push(fn) },
    audio: { play: () => {} },
    hud: { toast: (t: string) => void toasts.push(t) },
    player: { state: { velocity: { x: 0, y: 0, z: 0 } } },
    combat,
  };
  const host = new GearHost(ctx as never, realmLike as never);
  const frame = (key?: string, busy = false) => {
    pressed.clear();
    if (key) pressed.add(key);
    host.update(1 / 60, busy);
  };
  return { host, ctx, combat, pushes, lock, toasts, frame, realmLike, emit: (name: string) => handlers[name]?.forEach((f) => f()) };
}

describe('gear host: the sim\'s loadout is what combat holds', () => {
  it('pushes the starting kit once, and again only when the loadout changes', () => {
    const w = realm();
    const R = hostRig(w);
    R.frame();
    expect(R.pushes).toEqual([{ primary: 'jian:wood_bronze', secondary: null, launcher: 'qi_launcher_t1', hand: 'primary' }]);
    for (let i = 0; i < 10; i++) R.frame();
    expect(R.pushes).toHaveLength(1);
    const dao = give(w, 'dao:iron');
    R.frame();
    expect(R.pushes).toHaveLength(1); // the bag is not combat's business
    R.host.dispatch({ type: 'use', slot: dao });
    expect(R.pushes).toHaveLength(2);
    expect(R.combat.loadout).toEqual({ primary: 'jian:wood_bronze', secondary: 'dao:iron', launcher: 'qi_launcher_t1', hand: 'primary' });
    expect(combatKey(w.state.player.loadout)).toBe('jian:wood_bronze|dao:iron|qi_launcher_t1|primary');
    expectHonest(w);
  });

  it('the `1` key\'s weapon change walks the sim\'s own hand to the same place', () => {
    const w = realm();
    const R = hostRig(w);
    R.host.dispatch({ type: 'use', slot: give(w, 'dao:iron') });
    R.frame();
    const L = w.state.player.loadout;
    const order = ['secondary', 'fists', 'primary', 'secondary'] as const;
    for (const hand of order) {
      // What combat does on the key: change its own hand, then tell whoever listens.
      R.combat.loadout.hand = hand;
      R.combat.onHandChange!(hand);
      expect(L.hand).toBe(hand);
      expect(R.combat.loadout.hand).toBe(hand);
    }
    const n = R.pushes.length;
    R.frame();
    expect(R.pushes).toHaveLength(n);
  });

  it('I opens the bag and frees the pointer; I, Esc or a blow closes it; another panel keeps it shut', () => {
    const w = realm();
    const R = hostRig(w);
    R.frame('KeyI', true);
    expect(R.host.open).toBe(false);
    R.frame('KeyI');
    expect(R.host.open).toBe(true);
    expect(R.ctx.game.mousePanel).toBe(true);
    expect(R.lock).toEqual(['exit']);
    R.frame();
    expect(R.host.open).toBe(true);
    R.frame('Escape');
    expect(R.host.open).toBe(false);
    expect(R.lock).toEqual(['exit', 'lock']);
    R.frame('KeyI');
    R.frame('KeyI');
    expect(R.host.open).toBe(false);
    R.host.dispatch({ type: 'open' });
    R.emit('playerDamaged');
    expect(R.host.open).toBe(false);
    expect(R.ctx.game.mousePanel).toBe(false);
    // The Feel Tuner has the mouse: the bag stays shut.
    R.ctx.game.tunerOpen = true;
    R.frame('KeyI');
    expect(R.host.open).toBe(false);
  });

  it('a wrong drop toasts the reason; a new realm is read and pushed afresh', () => {
    const w = realm();
    const R = hostRig(w);
    R.frame();
    R.host.dispatch({ type: 'move', from: 'primary', to: 'launcher' });
    expect(R.toasts).toHaveLength(1);
    R.host.dispatch({ type: 'use', slot: 'primary' });
    expect(R.combat.loadout.hand).toBe('fists');
    const next = realm(8);
    R.realmLike.world = next;
    R.frame();
    expect(R.combat.loadout).toEqual({ primary: 'jian:wood_bronze', secondary: null, launcher: 'qi_launcher_t1', hand: 'primary' });
    expect(R.host.model.loadout).toBe(next.state.player.loadout);
  });
});

// ---------------------------------------------------------------------------- the wardrobe on the avatar

function seam() {
  const mk = (name: string) => {
    const o = new THREE.Group();
    o.name = name;
    return o;
  };
  const hinges = { head: mk('head'), waist: mk('waist'), armL: mk('armL'), armR: mk('armR'), legL: mk('legL'), legR: mk('legR'), lift: mk('lift') };
  const dressed: { hat: boolean; back: boolean; robe: boolean }[] = [];
  return { hinges, worn: [] as THREE.Object3D[], dress: (on: { hat: boolean; back: boolean; robe: boolean }) => void dressed.push(on), dressed };
}

describe('wardrobe: looks hang on the avatar\'s joints', () => {
  const under = (o: THREE.Object3D, root: THREE.Object3D): boolean => {
    for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p === root) return true;
    return false;
  };

  it('a hat sits on the head, a back piece on the back, a robe over torso, arms and hips', () => {
    const S = seam();
    const wd = new PlayerWardrobe(S);
    expect(wd.apply({ head: null, back: null, outfit: STARTER_KIT.look })).toBe(false);
    expect(S.worn).toHaveLength(0);
    expect(wd.apply({ head: 'bamboo_douli', back: 'sword_scabbard', outfit: 'jade_sect_robes' })).toBe(true);
    expect(wd.on).toEqual({ head: 'bamboo_douli', back: 'sword_scabbard', outfit: 'jade_sect_robes' });
    expect(S.dressed.at(-1)).toEqual({ hat: true, back: true, robe: true });
    expect(S.worn.length).toBeGreaterThan(5);
    expect(S.worn.some((n) => under(n, S.hinges.head))).toBe(true);
    expect(S.worn.some((n) => under(n, S.hinges.waist))).toBe(true);
    expect(S.worn.some((n) => under(n, S.hinges.armL))).toBe(true);
    expect(S.worn.some((n) => under(n, S.hinges.lift))).toBe(true);
    wd.update(1 / 60, 1, 4);
    for (const n of S.worn) expect(Number.isFinite(n.position.x + n.rotation.x)).toBe(true);
    // Taking everything off leaves the avatar as it was built.
    expect(wd.apply({ head: null, back: null, outfit: null })).toBe(true);
    expect(S.worn).toHaveLength(0);
    expect(S.dressed.at(-1)).toEqual({ hat: false, back: false, robe: false });
    const left = (o: THREE.Object3D): number => o.children.filter((c) => c.name.startsWith('gear:')).length + o.children.reduce((n, c) => n + left(c), 0);
    expect(Object.values(S.hinges).reduce((n, h) => n + left(h), 0)).toBe(0);
  });

  it('every look on sale can be worn, and the starter robe is the avatar\'s own', () => {
    expect(isOwnRobe(null)).toBe(true);
    expect(isOwnRobe(STARTER_KIT.look)).toBe(true);
    const S = seam();
    const wd = new PlayerWardrobe(S);
    for (const id of LOOK_IDS) {
      const slot = LOOKS[id].slot;
      wd.apply({ head: null, back: null, outfit: null, [slot]: id });
      expect(wd.on[slot], id).toBe(isOwnRobe(id) && slot === 'outfit' ? null : id);
    }
  });
});

// ---------------------------------------------------------------------------- the docs

describe('the I key is documented', () => {
  it('in the controls table and the README', () => {
    const c = CONTROLS.find((x) => x.keys.includes('I'))!;
    expect(c.group).toBe('system');
    expect(README).toMatch(/\| `I` \| \*\*Inventory\*\*/);
    expect(README).toContain('Primary, Secondary, Qi Launcher, Hat, Back, Robe');
    expect(README).toContain(`${BAG_SLOTS}-slot weapon bag`);
  });
});
