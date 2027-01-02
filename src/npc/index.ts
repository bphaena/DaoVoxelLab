/**
 * Module 5 — the living realm.
 *
 * `createVillage(ctx)` builds the `Realm` (every settlement's sim and society, the roads and the
 * caravans, one path service, one clock) and a `SettlementView` for every settlement that has
 * streets to walk. It feeds the realm the player's position (which moves their purse across a
 * border), hydrates and dehydrates towns by distance, runs the clock keys, and fills the HUD from
 * the town the player is in: clock, coin, wants, prompts, the job board, the law, the Ledger.
 *
 * Keys: E interact / work · I inventory · T the smith's book / Y donate at a forge · L Ledger (← → tabs) ·
 *       [ ] sim speed · N skip to dusk / dawn (the whole realm) · G restore the town you are in
 *       (combat owns the key) · Shift+G a new realm
 */
import type { CompassMarker, GameContext, ISaveHost, IVillageSystem, LedgerTab, ResetArea, VillageHudState } from '../types';
import { compose, saveFileName, validate, type SaveFile } from '../save/SaveGame';
import { download, pickFile } from '../save/saveIO';
import pkg from '../../package.json';
import type { SocietyHud } from '../societyTypes';
import { DAY, dayOf, clockString, martialLevel, minuteOfDay, xpForNext } from '../sim';
import type { WorldEvent } from '../sim/world';
import { SPEEDS } from './VillageRuntime';
import { lanternLit } from '../voxel/entities/material';
import { setFigurePass, villagerHeldMaterial, villagerMaterial } from './avatarParts';
import { Pickups } from './Pickups';
import { FILTERS, buildChronicle } from './society/chronicle';
import { RealmPlayer } from './society/RealmPlayer';
import { Realm, rectDistance, type RealmTown } from './realm/Realm';
import { CaravanViews } from './realm/CaravanViews';
import { DoorHands } from './DoorHands';
import { NPC_HEIGHT, NPC_RADIUS } from './NpcBody';
import { RoadFoes } from './realm/RoadFoes';
import { TrailPacks } from './realm/TrailPacks';
import { SettlementView } from './realm/SettlementView';
import { School } from './dojo/School';
import { placeAt } from './dojo/roster';
import { GearHost } from './gear/GearHost';
import { TechniqueHost } from './gear/TechniqueHost';

const DAWN = 5 * 60 + 30;
const DUSK = 19 * 60 + 15;
/** Out in the wilds G restores the ground this far around the player. */
const WILD_RESET = 48;

export function createVillage(ctx: GameContext): IVillageSystem {
  const { voxel, player, input, game } = ctx;
  const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');

  const playerBox = { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
  const realm = new Realm(ctx.world, voxel.prefabs, voxel.realm.settlements, voxel.props, {
    seed: Number(params.get('seed')) || 1,
    durability: voxel.durability,
    avoid: () => {
      const p = player.state.position;
      playerBox.minX = p.x - 0.45;
      playerBox.maxX = p.x + 0.45;
      playerBox.minZ = p.z - 0.45;
      playerBox.maxZ = p.z + 0.45;
      playerBox.minY = p.y - 0.1;
      playerBox.maxY = p.y + 1.95;
      return playerBox;
    },
  });

  const hud: VillageHudState = {
    settlement: realm.hereSim.name,
    day: 1, clock: '05:30', speed: 1, coin: 0, owed: 0, alarm: 'calm', alert: null, compass: [],
    gear: { ore: 0, shards: 0, cores: 0, swordTier: 0, standing: 0, level: 1, xp: 0, xpNext: 0 },
    wants: [], prompt: null,
    board: { open: false, title: '', subtitle: '', options: [], footer: '' },
    job: null, ledgerOpen: false, ledger: null, ledgerTabs: [], realm: null, perf: null,
  };
  /** One set of social view models: the town the player is in writes them. */
  const shud: SocietyHud = {
    talk: { open: false, serial: 0, vid: -1, name: '', role: '', doing: '', stance: 'neutral', earshot: [], private: false, quick: [], composer: null, log: [], followUps: [], actions: [], coin: 0 },
    bubbles: [],
    ledgerTab: 0,
    chronicle: null,
    law: null,
    desk: { open: false, serial: 0, title: '', subtitle: '', sections: [], footer: '' },
    mouse: false,
    dispatch: (cmd) => activeView()?.society.dispatch(cmd),
  };

  /** The player's gear: the Inventory panel, the sim loadout pushed into combat, the worn looks. */
  const gear = new GearHost(ctx, realm);
  /** The player's technique slots, pushed from the sim into combat. */
  const techniques = new TechniqueHost(ctx, realm);

  const pickups = new Pickups(ctx);
  // Before any body is built: villagers are culled as whole figures, by the frame the voxel system draws.
  setFigurePass((frustum, x, y, z, radius) => voxel.figureInPass(frustum, x, y, z, radius));
  // And they stand in the lantern light of the street they are in, as the caravans' rigs do.
  for (const material of [villagerMaterial(), villagerHeldMaterial()]) lanternLit(material, voxel.entityUniforms);

  // ------------------------------------------------------------------ one view per settlement with streets
  /** Indexed by settlement id; null for a settlement that lives in the sim alone. */
  const views: (SettlementView | null)[] = [];
  const dojoTown = voxel.manifest.name;
  /** The player's dealings with the realm: the Notice Board's Contracts and Sell pages, held contracts on the HUD. */
  const realmPlayer = new RealmPlayer(ctx, realm, hud, () => views[realm.here]?.runtime.manifest.places.board?.name ?? 'Notice Board');

  function adopt(town: RealmTown): void {
    while (views.length <= town.id) views.push(null);
    views[town.id] = new SettlementView({
      ctx, realm, town, hud, society: shud, pickups,
      dojo: town.manifest === voxel.realm.settlements[voxel.manifest.id], dojoTown,
    });
    views[town.id]!.jobs.pages = realmPlayer;
    views[town.id]!.society.realm = realm;
    const view = views[town.id]!;
    view.counters = () => gear.counter.prompt(view, hud);
    view.forgeBook = () => gear.counter.openForge(view);
  }
  for (const t of realm.towns) if (t) adopt(t);
  realm.onAdopt = adopt;
  realm.onHydrate = (t) => views[t.id]?.onHydrate();
  realm.onDehydrate = (t) => views[t.id]?.onDehydrate();

  // ------------------------------------------------------------------ the caravans on the roads between them
  const caravans = new CaravanViews({ ctx, realm, hud, society: shud });
  // ...and the camps beside them: garrisons, live ambushes, the player's own hand on a cart.
  const foes = new RoadFoes({ ctx, realm, caravans, hud, society: shud });
  // ...and the beast packs on the trail up to the mountain dojo: the same bodies, from the same budget.
  const trailPacks = new TrailPacks({
    world: () => realm.world,
    trail: ctx.voxel.realm.home.landmarks.mountainDojo?.trail ?? [],
    field: foes.packField,
    cleared: (pack) => realm.wb.packCleared(pack),
    toast: (text, color) => ctx.hud?.toast(text, color),
  });
  foes.onPackFoeDown = (pack, member) => trailPacks.fell(pack, member);
  foes.onStream = () => trailPacks.stream(player.state.position.x, player.state.position.z);
  // ...and the school at the Mountain Dojo: the Master, his disciples, the stele.
  const school = School.seated(ctx) ? new School(ctx, realm, hud) : null;
  const doorHands = new DoorHands(ctx, hud);
  // Every body the realm can show is built once now, so none of them is a slow frame on the road.
  for (const v of views) v?.prewarm();
  caravans.prewarm();
  foes.prewarm();

  function hereView(): SettlementView | null {
    return views[realm.here] ?? null;
  }

  function activeView(): SettlementView | null {
    const v = hereView();
    return v && v.active ? v : null;
  }

  // ------------------------------------------------------------------ the compass and the Ledger's tabs
  const townMarkers: CompassMarker[] = [];

  /** Every settlement of the realm, by its own name: on the compass and as a Books tab. */
  function listSettlements(): void {
    for (const m of townMarkers) {
      const at = hud.compass.indexOf(m);
      if (at >= 0) hud.compass.splice(at, 1);
    }
    townMarkers.length = 0;
    const tabs: LedgerTab[] = [];
    for (const s of realm.world.settlements) {
      const plaza = s.sim.layout.places.find((p) => p.id === 'plaza') ?? s.sim.layout.places[0];
      if (plaza) townMarkers.push({ id: `town:${s.id}`, kind: 'town', label: s.sim.name, x: plaza.x + 0.5, z: plaza.z + 0.5 });
      tabs.push({ kind: 'books', label: s.sim.name, settlement: s.id });
    }
    hud.compass.unshift(...townMarkers);
    tabs.push({ kind: 'region', label: 'Caravans & Region' }, { kind: 'chronicle', label: 'Chronicle & Web' });
    hud.ledgerTabs = tabs;
    if (shud.ledgerTab >= tabs.length) shud.ledgerTab = 0;
  }
  listSettlements();

  // ------------------------------------------------------------------ realm events
  realm.onWorldEvents = (events: WorldEvent[], headless: boolean) => {
    for (let i = 0; i < events.length; i++) {
      const e = events[i];
      // Kinds this layer has no use for (yet) pass through untouched.
      if (e.type === 'playerJurisdiction') {
        const name = realm.world.settlements[e.to]?.sim.name;
        if (name && !headless) ctx.hud?.toast(`Entering ${name}`, '#f5f0e4');
        ledgerTimer = 0;
        hudTimer = 0;
      } else if (e.type === 'settlementFounded') listSettlements();
    }
    caravans.hear(events, headless);
    foes.hear(events, headless);
    realmPlayer.hear(events);
  };

  // ------------------------------------------------------------------ G: one settlement, or the wilds around you
  let rerolling = false;
  voxel.onReset((area?: ResetArea) => {
    pickups.clear();
    if (rerolling) return; // the sims are about to be replaced: nothing to tell them
    for (const s of realm.world.settlements) {
      const b = s.sim.layout.bounds;
      if (area && (b.x1 < area.x0 || b.x0 > area.x1 || b.z1 < area.z0 || b.z0 > area.z1)) continue;
      const view = views[s.id];
      if (view) view.onWorldReset();
      else realm.resetTown(s.id);
    }
  });

  const resetArea: ResetArea = { x0: 0, z0: 0, x1: 0, z1: 0, label: '' };
  function resetBounds(): ResetArea {
    const p = player.state.position, s = realm.world.settlements[realm.here];
    const b = s.sim.layout.bounds;
    if (rectDistance(b, p.x, p.z) <= 0) {
      resetArea.x0 = b.x0;
      resetArea.z0 = b.z0;
      resetArea.x1 = b.x1;
      resetArea.z1 = b.z1;
      resetArea.label = s.sim.name;
    } else {
      resetArea.x0 = Math.floor(p.x) - WILD_RESET;
      resetArea.z0 = Math.floor(p.z) - WILD_RESET;
      resetArea.x1 = Math.floor(p.x) + WILD_RESET;
      resetArea.z1 = Math.floor(p.z) + WILD_RESET;
      resetArea.label = 'The ground around you';
    }
    return resetArea;
  }

  // ------------------------------------------------------------------ clock
  function applyClock(instant = false): void {
    const m = minuteOfDay(realm.world.state.minute);
    const night = m < DAWN || m >= DUSK;
    if (night !== game.isNight || instant) voxel.setNight(night);
  }

  let lastDay = dayOf(realm.world.state.minute);

  function skip(): void {
    const m = minuteOfDay(realm.world.state.minute);
    const toDusk = m >= DAWN && m < DUSK;
    foes.abandonAll();
    realm.skipTo(toDusk ? DUSK : 6 * 60);
    caravans.snap();
    applyClock();
    lastDay = dayOf(realm.world.state.minute);
    ctx.hud?.toast(toDusk ? 'DUSK' : `DAWN · DAY ${lastDay}`, '#ffd36b');
  }

  /** Shift+G: the generated world back as it was, and a new realm living in it. */
  function newRealm(seed?: number): void {
    rerolling = true;
    voxel.resetTown();
    rerolling = false;
    realm.reroll(seed);
    afterRealm();
    ctx.hud?.toast('A NEW REALM', '#6ff2e0');
  }

  /** The realm's sims were replaced (a new realm, a loaded save): everything that showed the old ones starts over. */
  function afterRealm(): void {
    foes.reset();
    trailPacks.reset();
    school?.reset();
    caravans.reset();
    realmPlayer.reset();
    for (let i = views.length - 1; i >= 0; i--) {
      const v = views[i];
      if (!v) continue;
      if (realm.towns[i]) v.onReroll();
      else {
        v.dispose();
        views[i] = null;
      }
    }
    shud.chronicle = null;
    shud.law = null;
    hud.ledger = null;
    hud.realm = null;
    hud.alert = null;
    listSettlements();
    applyClock();
    lastDay = dayOf(realm.world.state.minute);
  }

  // ------------------------------------------------------------------ save and load
  /** Why the game cannot be saved or loaded this moment, or null. A fight in the air is not in a save file. */
  function saveBlocked(): string | null {
    if (school?.sparring) return 'Finish the spar first';
    for (const v of views) {
      if (!v || !v.hydrated) continue;
      if (v.dojo?.sparring) return 'Finish the spar first';
      if (v.society.duels.inBout) return 'Finish the duel first';
      if (v.guards.engaged > 0) return 'Not while the watch has its blades out for you';
      const raid = v.runtime.sim.state.cave.raid;
      if (raid && raid.live) return 'Not while raiders from the cave are on the road';
    }
    return null;
  }

  function composeSave(): SaveFile {
    const P = player.state, generator = voxel.fingerprint();
    // A file only ever holds a player inside the world (`validate` refuses any other): the flying
    // sword climbs above the top voxel layer, so a save made up there sets the player just under it.
    const y = Math.min(P.position.y, generator.size[1] - 0.01);
    return compose({
      app: pkg.version,
      generator,
      realm: realm.save(),
      player: { pos: [P.position.x, y, P.position.z], yaw: P.yaw, pitch: P.pitch, hp: P.hp, qi: P.qi, strain: P.strain, activeSlot: game.activeSlot },
      voxel: voxel.exportSave(),
    });
  }

  const savePos = player.state.position.clone();
  /** Become what the file says. Throws if any part of it will not go in; `loadSave` puts the session back then. */
  function applySave(file: SaveFile): void {
    pickups.clear();
    realm.load(file.realm); // restores the sims in full before it lets go of the running ones
    voxel.importSave(file.voxel);
    realm.resyncNodes();
    afterRealm();
    const P = file.player, S = player.state;
    player.teleport(savePos.set(P.pos[0], P.pos[1], P.pos[2]), P.yaw, P.pitch);
    player.unstuck();
    S.hp = Math.max(1, Math.min(S.maxHp, P.hp));
    S.qi = Math.max(0, Math.min(S.maxQi, P.qi));
    S.strain = Math.max(0, Math.min(S.maxStrain - 1, P.strain));
    game.activeSlot = Math.max(0, Math.min(game.slotCooldown.length - 1, Math.floor(P.activeSlot)));
  }

  /** Read a save file's text and load it. A refused or failed file leaves the session as it was. */
  function loadSave(text: string): { ok: boolean; reason: string } {
    const blocked = saveBlocked();
    if (blocked) return { ok: false, reason: blocked };
    const S = player.state;
    const v = validate(text, voxel.fingerprint(), voxel.checkSave, { maxHp: S.maxHp, maxQi: S.maxQi, maxStrain: S.maxStrain, slots: game.slotCooldown.length });
    if (!v.ok) return v;
    const before = composeSave();
    try {
      applySave(v.file);
    } catch (err) {
      const why = err instanceof Error ? err.message : 'unknown error';
      try {
        applySave(before);
      } catch {
        return { ok: false, reason: `Load failed (${why}) and the session could not be put back: press Shift+G for a new realm` };
      }
      return { ok: false, reason: `Load failed: ${why}. Nothing was changed` };
    }
    const day = dayOf(realm.world.state.minute);
    return { ok: true, reason: `Loaded day ${day}` };
  }

  const save: ISaveHost = {
    blocked: saveBlocked,
    compose: composeSave,
    load: loadSave,
    exportFile(): { ok: boolean; reason: string } {
      const blocked = saveBlocked();
      if (blocked) return { ok: false, reason: blocked };
      const name = saveFileName(dayOf(realm.world.state.minute));
      download(JSON.stringify(composeSave()), name);
      return { ok: true, reason: `Saved ${name}` };
    },
    async importFile(): Promise<{ ok: boolean; reason: string }> {
      const blocked = saveBlocked();
      if (blocked) return { ok: false, reason: blocked };
      const text = await pickFile();
      if (text === null) return { ok: false, reason: '' };
      return loadSave(text);
    },
  };

  applyClock(true);

  // ------------------------------------------------------------------ the purse follows the player
  pickups.onCollect = (kind, count) => {
    if (kind === 'food') return;
    realm.hereSim.playerLoot(kind === 'ore' ? { ore: count } : kind === 'shard' ? { shards: count } : { cores: count });
    ctx.hud?.toast(kind === 'ore' ? `+${count} IRON ORE` : kind === 'shard' ? `+${count} SPIRIT SHARD${count > 1 ? 'S' : ''}` : 'GUARDIAN CORE', kind === 'core' ? '#ffb347' : '#c8bcff');
    ctx.audio.play('slot', 0.6, kind === 'core' ? 0.8 : 1.5);
  };
  // Only the player's own blasts are ever a crime, and only in the town they land in.
  ctx.events.on('explosion', (e) => {
    if (e.source !== 'enemy' && e.removed > 0) realm.townAt(e.position.x, e.position.z)?.runtime.blame();
  });
  // Beaten down while WANTED = dragged to the cell; otherwise the slate is wiped as before.
  ctx.events.on('playerRespawn', () => {
    const v = hereView();
    if (v && v.hydrated) v.playerDown();
  });
  function summonRaid(): boolean {
    const v = hereView();
    if (!v || !v.hydrated || !v.monsters) {
      ctx.hud?.toast(`${realm.hereSim.name} has no monster cave to be raided from`, '#ffb45a');
      return false;
    }
    const ok = v.summonRaid();
    if (!ok) ctx.hud?.toast('A raid is already under way', '#ffb45a');
    return ok;
  }
  ctx.events.on('summonRaid', () => summonRaid());

  // ------------------------------------------------------------------ frame
  let ledgerTimer = 0;
  let hudTimer = 0;
  let chronicleTimer = 0;
  let filter = 0;

  /** The Ledger's keys: ← → walk the tabs, ↑ ↓ filter the chronicle. */
  function ledgerKeys(dt: number): void {
    if (!hud.ledgerOpen) return;
    const tabs = hud.ledgerTabs;
    const step = (input.pressed('ArrowRight') ? 1 : 0) - (input.pressed('ArrowLeft') ? 1 : 0);
    if (step !== 0 && !shud.mouse) {
      shud.ledgerTab = (shud.ledgerTab + step + tabs.length) % tabs.length;
      ledgerTimer = 0;
      chronicleTimer = 0;
      ctx.audio.play('ui', 0.5, 1.1);
    }
    if (tabs[shud.ledgerTab]?.kind !== 'chronicle') return;
    if (input.pressed('ArrowDown') || input.pressed('ArrowUp')) {
      filter = (filter + (input.pressed('ArrowDown') ? 1 : FILTERS.length - 1)) % FILTERS.length;
      chronicleTimer = 0;
    }
    chronicleTimer -= dt;
    if (chronicleTimer <= 0) {
      chronicleTimer = 1;
      shud.chronicle = realm.wb.has(realm.here) ? buildChronicle(realm.wb.here, FILTERS[filter]) : null;
    }
  }

  function refreshHud(dt: number): void {
    const sim = realm.hereSim, S = sim.state;
    hud.settlement = sim.name;
    hud.place = placeAt(player.state.position.x, player.state.position.z, voxel.realm.mountainDojo);
    hud.day = dayOf(S.minute);
    hud.clock = clockString(S.minute - (S.minute % 5));
    hud.speed = realm.speed;
    hud.coin = S.player.coin;
    hud.owed = S.player.owedToPlayer;
    hud.alarm = S.crime.level;
    if (hud.day !== lastDay) {
      lastDay = hud.day;
      ctx.hud?.toast(`DAY ${hud.day}`, '#ffd36b');
    }
    // The alarm the HUD points at: this town's, else any other town's that is being raided.
    let alert = hereView()?.alarm.alert ?? null;
    for (let i = 0; i < views.length && !alert; i++) alert = views[i]?.alarm.alert ?? null;
    hud.alert = foes.alert(alert, alert !== null && alert === (hereView()?.alarm.alert ?? null));
    const P = S.player, cfg = sim.config, g = hud.gear;
    g.ore = P.loot.ore;
    g.shards = P.loot.shards;
    g.cores = P.loot.cores;
    g.swordTier = P.swordTier;
    g.standing = P.standing;
    g.level = martialLevel(cfg, P.xp);
    g.xp = P.xp;
    g.xpNext = xpForNext(cfg, P.xp);
    // The sim is the source of truth for what has been taught (and, through `gear`, for what is carried).
    techniques.sync();
    hudTimer -= dt;
    if (hudTimer <= 0) {
      hudTimer = 0.5;
      hud.wants = S.wants
        .slice()
        .sort((a, b) => b.severity - a.severity || a.since - b.since)
        .map((w) => ({ text: w.text, severity: w.severity }));
    }
    ledgerTimer -= dt;
    if (hud.ledgerOpen && (ledgerTimer <= 0 || !hud.realm)) {
      ledgerTimer = 0.5;
      const snap = (hud.realm = realm.world.snapshot());
      const tab = hud.ledgerTabs[shud.ledgerTab];
      const row = snap.settlements[tab && tab.kind === 'books' ? tab.settlement ?? realm.here : realm.here];
      hud.ledger = row ? row.ledger : null;
    }
    if (game.perfMode) {
      const info = ctx.renderer.info.render;
      let avatars = 0, avatarMs = 0;
      for (let i = 0; i < views.length; i++) {
        const v = views[i];
        if (!v) continue;
        avatars += v.avatars.length;
        avatarMs += v.avatarMs;
      }
      hud.perf = {
        fps: game.fps, frameMs: game.frameMs, drawCalls: info.calls, triangles: info.triangles,
        simMs: realm.simMs, pathMs: realm.paths.lastUpdateMs, npcMs: realm.npcMs + avatarMs,
        villagers: avatars, pathQueue: realm.paths.pending,
      };
    }
  }

  /** Open the Ledger on the books of the town the player is in. */
  function openLedger(on: boolean): void {
    hud.ledgerOpen = on;
    ledgerTimer = 0;
    if (on) {
      const at = hud.ledgerTabs.findIndex((t) => t.kind === 'books' && t.settlement === realm.here);
      shud.ledgerTab = Math.max(0, at);
    }
  }

  return {
    hud,
    society: shud,
    gear: gear.hud,
    workbench: school?.bench.hud,
    resetBounds,
    save,
    debug: {
      realm,
      gear,
      views,
      caravans,
      foes,
      view: (id: number) => views[id] ?? null,
      // The town the player is in, under the names the single-village game used.
      get runtime() {
        return hereView()?.runtime;
      },
      get society() {
        return hereView()?.society;
      },
      get jobs() {
        return hereView()?.jobs;
      },
      get sim() {
        return realm.hereSim;
      },
      get avatars() {
        return hereView()?.avatars ?? [];
      },
      get monsters() {
        return hereView()?.monsters ?? null;
      },
      get guards() {
        return hereView()?.guards;
      },
      /** The town branch's senior disciple (where Master Shen used to stand). */
      get dojo() {
        return views.find((v) => v?.dojo)?.dojo ?? null;
      },
      /** The Mountain Dojo: Master Shen, the disciples, the stele. */
      school,
      pickups,
      summonRaid,
      skip,
      skipTo(mod: number) {
        foes.abandonAll();
        realm.skipTo(((mod % DAY) + DAY) % DAY);
        caravans.snap();
        applyClock();
        lastDay = dayOf(realm.world.state.minute);
      },
      setSpeed(index: number) {
        realm.clock.speedIndex = Math.max(0, Math.min(SPEEDS.length - 1, index | 0));
      },
      /** Open the Ledger on a tab (screenshots). */
      ledger(tab: number, chronicleFilter = 0) {
        openLedger(true);
        shud.ledgerTab = Math.max(0, Math.min(hud.ledgerTabs.length - 1, tab | 0));
        filter = chronicleFilter;
        chronicleTimer = 0;
      },
      newRealm,
      newVillage: newRealm,
    },

    update(dt: number): void {
      // --- keys (the job board and the mouse panels are modal and read their own)
      if (!hud.board.open && !shud.mouse) {
        if (input.pressed('KeyL')) {
          openLedger(!hud.ledgerOpen);
          ctx.audio.play('ui', 0.6, hud.ledgerOpen ? 1.2 : 0.9);
        }
        if (input.pressed('BracketRight')) realm.clock.speedIndex = Math.min(SPEEDS.length - 1, realm.clock.speedIndex + 1);
        if (input.pressed('BracketLeft')) realm.clock.speedIndex = Math.max(0, realm.clock.speedIndex - 1);
        if (input.pressed('KeyN')) skip();
        if (input.pressed('KeyG') && (input.down('ShiftLeft') || input.down('ShiftRight'))) newRealm();
      }

      // --- where the player is: whose law, whose purse, which towns have bodies
      const p = player.state.position, lens = voxel.viewPosition;
      realm.setPlayer(p.x, p.z);
      realm.stream(p.x, p.z, lens.x, lens.z);
      realm.update(dt);

      // --- one town at most is the player's: the others let go of the HUD first
      const here = hereView();
      for (let i = 0; i < views.length; i++) {
        const v = views[i];
        if (v && v !== here) v.setActive(false);
      }
      if (here) here.setActive(here.hydrated);

      for (let i = 0; i < views.length; i++) views[i]?.update(dt);
      caravans.update(dt);
      foes.update(dt);
      pickups.update(dt);
      applyClock();
      school?.update(dt);
      // The school's board is the shared one: the town's job layer leaves it and the E key alone.
      for (let i = 0; i < views.length; i++) if (views[i]) views[i]!.boardHeld = !!school?.panelOpen;
      if (here && here.active) here.interact(dt);
      else if (!hud.board.open) hud.prompt = null;
      school?.interact();
      foes.interact();
      caravans.interact();
      // Doors: every villager body holds the ones it walks up to; the player's E comes last.
      for (let i = 0; i < views.length; i++) {
        const v = views[i];
        if (!v || !v.hydrated) continue;
        for (const a of v.runtime.actors) {
          doorHands.hold(a.body.position.x, a.body.position.y, a.body.position.z, a.body.moving);
          // A loose prop lying in a villager's way gets a small shove (bodies and paths know nothing of props).
          if (a.body.moving) voxel.loose.nudge(a.body.position.x, a.body.position.y, a.body.position.z, NPC_RADIUS, NPC_HEIGHT);
        }
      }
      doorHands.interact(dt, hud.board.open || shud.mouse);
      realmPlayer.frame(dt);
      // The Inventory opens anywhere, unless another panel has the keys.
      gear.update(dt, hud.board.open || gear.panels.isOpen('talk') || gear.panels.isOpen('desk') || gear.panels.isOpen('workbench') || !!here?.dojo?.panelOpen);
      shud.mouse = gear.panels.any;
      ledgerKeys(dt);
      refreshHud(dt);
      game.modal = hud.board.open || shud.mouse;
      game.interactPrompt = !!hud.prompt || hud.board.open || shud.mouse;
    },
  };
}
