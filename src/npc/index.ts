/**
 * Module 5 — the living village (Milestone 1, Piece 2).
 *
 * `createVillage(ctx)` owns the VillageRuntime (pure sim + walking bodies), draws one
 * VillagerAvatar per body, runs the clock (day / night, [ ] speed, N skip), feeds the HUD
 * (`hud`: clock, coin, wants, prompts, job board, Ledger) and lets the player step into any
 * village job (PlayerJobs).
 *
 * Piece 3 hangs the fighting off the same runtime: Guards (crime response + raid defence),
 * Monsters (the cave and its raid packs), Pickups (drops), the Dojo Master and the forge desk.
 *
 * Keys: E interact / work · T temper / Y donate at the forge · L Ledger · [ ] sim speed ·
 *       N skip to dusk / dawn · Shift+G new village
 */
import { Vector3 } from 'three';
import type { GameContext, IVillageSystem, VillageHudState } from '../types';
import { DAY, clockString, dayOf, martialLevel, minuteOfDay, phaseOf, swordMult, xpForNext, type Action, type Good, type SimEvent, type Villager } from '../sim';
import { VillageRuntime, SPEEDS, type Actor } from './VillageRuntime';
import { VillagerAvatar, type AvatarPose, type EmoteKind } from './VillagerAvatar';
import { Society } from './society/Society';
import { PlayerJobs } from './PlayerJobs';
import { Monsters } from './monsters/Monsters';
import { Pickups } from './Pickups';
import { Guards } from './Guards';
import { DojoMaster } from './DojoMaster';
import { RaidAlerts } from './RaidAlerts';
import { log } from '../social';

const DAWN = 5 * 60 + 30;
const DUSK = 19 * 60 + 15;
const HEAR = 42;
const CARRY_ORDER: readonly Good[] = ['grain', 'bread', 'wood', 'ore', 'iron', 'tools', 'shards'];
/** Roles whose tool comes from the smithy and can be missing (sim `usesTools`); everyone else always has theirs. */
const TOOL_ROLES = new Set(['farmer', 'woodcutter', 'miner', 'builder']);

const STRIKE_FX: Partial<Record<Action, { color: number; glow: boolean; sfx: 'hit' | 'hammerSwing' | 'repairPop' | 'slash'; pitch: number }>> = {
  chop: { color: 0xb98a55, glow: false, sfx: 'hit', pitch: 0.7 },
  mine: { color: 0xc9ccd6, glow: false, sfx: 'hit', pitch: 1.25 },
  forge: { color: 0xffa24a, glow: true, sfx: 'hit', pitch: 1.6 },
  smelt: { color: 0xff7a2a, glow: true, sfx: 'hammerSwing', pitch: 0.8 },
  harvest: { color: 0xe6c65a, glow: false, sfx: 'slash', pitch: 1.3 },
  sow: { color: 0x7a5a3a, glow: false, sfx: 'hammerSwing', pitch: 1.4 },
  plant: { color: 0x7a5a3a, glow: false, sfx: 'hammerSwing', pitch: 1.4 },
  tend: { color: 0x7a5a3a, glow: false, sfx: 'hammerSwing', pitch: 1.5 },
};

export function createVillage(ctx: GameContext): IVillageSystem {
  const { voxel, player, input, game } = ctx;
  const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
  let seed = Number(params.get('seed')) || 1;

  const playerBox = { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
  const runtime = new VillageRuntime(ctx.world, voxel.prefabs, voxel.manifest, {
    seed,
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
  voxel.onReset(() => {
    runtime.onWorldReset();
    const raid = runtime.sim.state.cave.raid;
    if (raid && raid.live) {
      runtime.sim.report({ type: 'raidAbandon', id: raid.id, remaining: monsters.abandon() });
      runtime.pump();
    }
    monsters.reset();
    pickups.clear();
    dojo.reset();
  });

  const hud: VillageHudState = {
    day: 1, clock: '05:30', speed: 1, coin: 0, owed: 0, alarm: 'calm', alert: null, compass: [],
    gear: { ore: 0, shards: 0, cores: 0, swordTier: 0, standing: 0, level: 1, xp: 0, xpNext: 0 },
    wants: [], prompt: null,
    board: { open: false, title: '', subtitle: '', options: [], footer: '' },
    job: null, ledgerOpen: false, ledger: null, perf: null,
  };

  // ------------------------------------------------------------------ avatars
  let avatars: VillagerAvatar[] = [];
  const strikeAt = new Vector3();
  const v3 = new Vector3();

  function hearing(x: number, y: number, z: number): number {
    const p = player.state.position;
    const d = Math.hypot(p.x - x, p.y - y, p.z - z);
    return d >= HEAR ? 0 : 1 - d / HEAR;
  }

  function buildAvatars(): void {
    for (const a of avatars) {
      ctx.scene.remove(a.root);
      a.dispose();
    }
    avatars = runtime.actors.map((actor) => {
      const v = runtime.sim.state.villagers[actor.vid];
      const avatar = new VillagerAvatar({ id: v.id, name: v.name, role: v.role, town: runtime.sim.name });
      avatar.onStrike = () => onStrike(actor, avatar);
      ctx.scene.add(avatar.root);
      return avatar;
    });
  }

  /** A worker's tool lands: chips, sparks and a knock you can hear from the street. */
  function onStrike(actor: Actor, avatar: VillagerAvatar): void {
    const fx = STRIKE_FX[shown[actor.vid]];
    if (!fx) return;
    const at = actor.focus ? strikeAt.set(actor.focus.x, actor.focus.y, actor.focus.z) : strikeAt.copy(avatar.handWorld);
    const vol = hearing(at.x, at.y, at.z);
    if (vol <= 0) return;
    voxel.fx.burst({ position: at, color: fx.color, count: fx.glow ? 7 : 5, speed: fx.glow ? 3.2 : 2, life: 0.45, size: fx.glow ? 0.09 : 0.12, gravity: fx.glow ? 0.5 : 1, glow: fx.glow });
    ctx.audio.play(fx.sfx, 0.5 * vol * vol, fx.pitch * (0.94 + Math.random() * 0.12));
  }

  const shown: Action[] = [];
  const emoteCooldown: number[] = [];
  const pose: AvatarPose = { x: 0, y: 0, z: 0, yaw: 0, walkSpeed: 0, onGround: true };

  function carried(v: Villager): Good | null {
    let best: Good | null = null, n = 0;
    for (const g of CARRY_ORDER) if (v.carry[g] > n) (n = v.carry[g]), (best = g);
    return best;
  }

  function updateAvatars(dt: number): void {
    const S = runtime.sim.state, cfg = runtime.sim.config, cam = voxel.viewPosition;
    for (let i = 0; i < avatars.length; i++) {
      const actor = runtime.actors[i], avatar = avatars[i], v = S.villagers[i], body = actor.body;
      const rp = body.renderPosition;
      const dist = Math.hypot(rp.x - cam.x, rp.y - cam.y, rp.z - cam.z);
      body.visible = dist < 110;
      const moving = body.moving && body.walkSpeed > 0.25;
      const load = carried(v);
      let action: Action = actor.action;
      if (moving) action = load ? 'carry' : v.role === 'guard' && v.planKind === 'work' ? 'patrol' : 'walk';
      else if (action === 'walk' || action === 'carry' || body.state !== 'idle') action = 'idle'; // still, or waiting on a path
      shown[i] = action;
      avatar.setAction(action);
      avatar.setFocus(moving ? null : actor.focus);
      avatar.setTool(v.hasTool || !TOOL_ROLES.has(v.role));
      avatar.setCarry(moving || action === 'idle' || action === 'wait' ? load : null);
      pose.x = rp.x;
      pose.y = rp.y;
      pose.z = rp.z;
      pose.yaw = body.yaw;
      pose.walkSpeed = body.walkSpeed / Math.max(1, runtime.speed);
      pose.onGround = body.onGround && !body.hopping;
      avatar.update(dt, pose, ctx.camera, dist);

      // Ambient emotes: what the Ledger says about them, floating over their head.
      emoteCooldown[i] = (emoteCooldown[i] ?? i * 0.7) - dt;
      if (emoteCooldown[i] <= 0 && dist < 60) {
        emoteCooldown[i] = 6 + (i % 5);
        let kind: EmoteKind | null = null;
        if (action === 'sleep') kind = 'zzz';
        else if (action === 'ko') kind = 'hurt';
        else if (v.hunger >= cfg.hungerUrgent) kind = 'hungry';
        else if (action === 'eat') kind = 'bread';
        else if (TOOL_ROLES.has(v.role) && !v.hasTool && v.planKind === 'work') kind = 'tool';
        else if (v.owedWages > 0) kind = 'coin';
        if (kind) avatar.emote(kind, kind === 'zzz' ? 5 : 3);
      }
    }
  }

  function drainFx(): void {
    for (const e of runtime.drainFx()) {
      if (e.type === 'emote') avatars[e.vid]?.emote(e.kind as EmoteKind, e.seconds);
      else if (e.type === 'strike') {
        const vol = hearing(e.x, e.y, e.z);
        if (vol > 0) ctx.audio.play('repairPop', 0.45 * vol * vol, 0.9 + Math.random() * 0.25);
        avatars[e.vid]?.emote('hammer', 1.2);
      } else if (e.type === 'placed') {
        if (hearing(e.x, e.y, e.z) > 0) {
          voxel.fx.burst({ position: v3.set(e.x, e.y, e.z), color: 0xffd36b, count: 3, speed: 1.6, life: 0.4, size: 0.1, gravity: 0.1, glow: true });
        }
      } else if (e.type === 'toast') ctx.hud?.toast(e.text, e.color);
      else if (e.type === 'day') ctx.hud?.toast(`DAY ${e.day}`, '#ffd36b');
      else if (e.type === 'sim') onSimEvent(e.event, e.headless);
    }
  }

  /** Raids, the alarm, XP and the cave census: tell the player, and keep the cave's bodies in step. */
  function onSimEvent(e: SimEvent, headless: boolean): void {
    const toast = (text: string, color: string) => ctx.hud?.toast(text, color);
    switch (e.type) {
      case 'raidStarted':
        if (headless) break;
        toast(`RAID!  ${e.goblins + e.slimes} monsters are making for the ${placeLabel(e.target)}`, '#ff7a5a'); // the alarm bell: RaidAlerts
        break;
      case 'raidEnded':
        if (headless && alerts.settled(e)) break; // N skipped past a raid in progress: its own banner + Chronicle line
        if (e.repelled) toast(`RAID REPELLED · ${e.slain} of ${e.size} raiders cut down, the ${placeLabel(e.target)} is safe`, '#9be7a8');
        else toast(`RAID OVER · ${e.stolen} food carried off from the ${placeLabel(e.target)}`, '#ff9d88');
        break;
      case 'alarmChanged':
        if (headless) break;
        if (e.level === 'hostile') {
          toast('WANTED · the guards are coming for you', '#ff6a5a');
          ctx.audio.play('telegraph', 0.8, 0.8);
        } else if (e.level === 'warned') toast('WITNESSED · the guards have their eye on you', '#ffb45a');
        else toast('The village is calm again', '#9be7a8');
        break;
      case 'xpGained':
        if (e.leveled) {
          toast(`COMBAT LEVEL ${e.level}`, '#6ff2e0');
          ctx.audio.play('repairComplete', 0.8, 1.4);
          const cfg = runtime.sim.config, P = runtime.sim.state.player;
          if (cfg.skillLevels.some((lv, i) => lv <= e.level && !P.skills[i])) toast('Master Shen has a new skill to teach you', '#6ff2e0');
        } else if (e.amount >= 10) toast(`+${e.amount} XP · ${e.reason}`, '#bfe9ff');
        break;
      case 'chamberCleared': {
        const name = voxel.manifest.cave.chambers.find((c) => c.id === e.chamber)?.name ?? 'Chamber';
        toast(`${name.toUpperCase()} CLEARED`, '#ffd36b');
        break;
      }
      case 'caveRespawn':
        monsters.syncChambers();
        break;
    }
  }

  function placeLabel(id: string): string {
    return runtime.sim.layout.places.find((p) => p.id === id)?.name ?? 'granary';
  }

  // ------------------------------------------------------------------ clock
  function applyClock(instant = false): void {
    const m = minuteOfDay(runtime.sim.state.minute);
    const night = m < DAWN || m >= DUSK;
    if (night !== game.isNight || instant) voxel.setNight(night);
  }

  function skip(): void {
    const m = minuteOfDay(runtime.sim.state.minute);
    const toDusk = m >= DAWN && m < DUSK;
    runtime.skipTo(toDusk ? DUSK : 6 * 60);
    applyClock();
    ctx.hud?.toast(toDusk ? 'DUSK' : `DAWN · DAY ${dayOf(runtime.sim.state.minute)}`, '#ffd36b');
  }

  function newVillage(): void {
    seed++;
    runtime.restart(seed);
    jobs.reset();
    buildAvatars();
    monsters.reset();
    guards.rebuild();
    pickups.clear();
    dojo.reset();
    society.rebuild();
    applyClock();
    ctx.hud?.toast('A NEW VILLAGE', '#6ff2e0');
  }

  const jobs = new PlayerJobs(ctx, runtime, hud);
  buildAvatars();
  applyClock(true);

  // ------------------------------------------------------------------ Piece 3: combat, cave, raids, mentors
  const pickups = new Pickups(ctx);
  const monsters = new Monsters(ctx, runtime, pickups);
  runtime.raidHost = monsters;
  const guards = new Guards(ctx, runtime, monsters, () => avatars);
  const dojo = new DojoMaster(ctx, runtime, hud);

  pickups.onCollect = (kind, count) => {
    if (kind === 'food') return;
    runtime.sim.playerLoot(kind === 'ore' ? { ore: count } : kind === 'shard' ? { shards: count } : { cores: count });
    ctx.hud?.toast(kind === 'ore' ? `+${count} IRON ORE` : kind === 'shard' ? `+${count} SPIRIT SHARD${count > 1 ? 'S' : ''}` : 'GUARDIAN CORE', kind === 'core' ? '#ffb347' : '#c8bcff');
    ctx.audio.play('slot', 0.6, kind === 'core' ? 0.8 : 1.5);
  };
  // Only the player's own blasts are ever a crime; a monster's or a master's are not.
  ctx.events.on('explosion', (e) => {
    if (e.source !== 'enemy' && e.removed > 0) runtime.blame();
  });
  const society = new Society({ ctx, runtime, vhud: hud, avatars: () => avatars, jobs, guards, forge: { temperLabel, temper: doTemper, donate: doDonate } });
  // The alarm: structured alert + compass markers for the HUD, the bell, and the note a time skip leaves.
  const alerts = new RaidAlerts(ctx, runtime, hud, (text, lost) => {
    const soc = society.bridge.social;
    log(soc, soc.playerId, null, 'Raid', text, [], lost ? ['raid', 'loss'] : ['raid']);
  });
  // Beaten down while WANTED = dragged to the cell; otherwise the slate is wiped as before.
  ctx.events.on('playerRespawn', () => {
    society.playerDown();
    monsters.playerDown();
  });
  function summonRaid(): boolean {
    const ok = runtime.sim.triggerRaid();
    runtime.pump();
    if (!ok) ctx.hud?.toast('A raid is already under way', '#ffb45a');
    return ok;
  }
  ctx.events.on('summonRaid', () => summonRaid());

  /** The forge desk: T tempers the sword with real village iron, Y donates the pouch. */
  function forgeDesk(): void {
    const sim = runtime.sim, S = sim.state, P = S.player;
    const f = sim.layout.places.find((q) => q.id === 'forge');
    const p = player.state.position;
    if (!f || Math.hypot(f.x - p.x, f.z - p.z) > 7.5 || Math.abs(p.y - 9) > 5) return;
    const smith = S.villagers.find((v) => v.role === 'blacksmith');
    if (!smith) return;
    const working = smith.koMinutes === 0 && phaseOf(sim.config, smith.shift, S.minute) === 'work';
    if (!working) {
      hud.prompt = { key: '·', text: 'The forge is cold', detail: `${smith.name} tempers blades during his working hours` };
      return;
    }
    const q = sim.temperQuote();
    const pouch = P.loot.ore + P.loot.shards > 0 ? `[Y] Donate ${P.loot.ore} ore + ${P.loot.shards} shards to the village` : 'Bring ore and spirit shards from the cave';
    if (q.tier === 0) hud.prompt = { key: 'Y', text: 'Your sword is fully tempered', detail: pouch };
    else {
      const cost = `${q.shards} shards + ${q.iron} village iron${q.cores ? ` + ${q.cores} Guardian Core` : ''}`;
      hud.prompt = {
        key: 'T', text: `Temper sword → Tier ${q.tier}  (×${q.mult} damage)`,
        detail: `${q.ok ? `Costs ${cost}` : `Costs ${cost} — ${q.reason}`} · ${pouch}`,
      };
    }
    if (input.pressed('KeyT') && q.tier > 0) doTemper();
    if (input.pressed('KeyY')) doDonate();
  }

  function doTemper(): string {
    const sim = runtime.sim, p = player.state.position;
    const r = sim.playerTemper();
    runtime.pump();
    if (r.ok) {
      ctx.hud?.toast(`SWORD TEMPERED · TIER ${r.tier} · ×${r.mult} DAMAGE`, '#ffd36b');
      ctx.audio.play('repairComplete', 0.9, 0.9);
      ctx.audio.play('hit', 0.7, 1.6);
      voxel.fx.flash(v3.set(p.x, p.y + 1.2, p.z), 0xffa24a, 3, 0.4);
      voxel.fx.burst({ position: v3, color: 0xffa24a, count: 24, speed: 5, life: 0.6, size: 0.1, gravity: 0.6, glow: true });
      return `The blade comes off the anvil: Tier ${r.tier}, ×${r.mult} damage.`;
    }
    ctx.hud?.toast(`CANNOT TEMPER — ${r.reason}`, '#ff9d88');
    return `Cannot temper: ${r.reason}.`;
  }

  function doDonate(): string {
    const d = runtime.sim.playerDonate();
    runtime.pump();
    if (d.ore + d.shards > 0) {
      ctx.hud?.toast(`DONATED ${d.ore} ORE + ${d.shards} SHARDS · STANDING +${d.standing}`, '#9be7a8');
      ctx.audio.play('repairPop', 0.7, 1.2);
      return `You hand over ${d.ore} ore and ${d.shards} shards. Standing +${d.standing}.`;
    }
    ctx.hud?.toast('NOTHING TO DONATE', '#f5f0e4');
    return 'Your pouch is empty.';
  }

  function temperLabel(): { label: string; detail: string; enabled: boolean } {
    const q = runtime.sim.temperQuote();
    if (q.tier === 0) return { label: 'Temper sword', detail: 'Your sword is fully tempered', enabled: false };
    const cost = `${q.shards} shards + ${q.iron} village iron${q.cores ? ` + ${q.cores} Guardian Core` : ''}`;
    return { label: `Temper sword → Tier ${q.tier}`, detail: q.ok ? `×${q.mult} damage · costs ${cost}` : `Costs ${cost} — ${q.reason}`, enabled: q.ok };
  }

  /** Dojo Master and forge prompts, when the job layer has nothing nearer. */
  function mentors(): void {
    if (hud.board.open || hud.prompt || player.state.flying) return;
    if (dojo.inReach()) {
      hud.prompt = dojo.prompt();
      if (input.pressed('KeyE')) dojo.open();
      return;
    }
    forgeDesk();
  }

  // ------------------------------------------------------------------ frame
  let ledgerTimer = 0;
  let hudTimer = 0;
  let avatarMs = 0;

  function refreshHud(dt: number): void {
    const S = runtime.sim.state;
    hud.day = dayOf(S.minute);
    hud.clock = clockString(S.minute - (S.minute % 5));
    hud.speed = runtime.speed;
    hud.coin = S.player.coin;
    hud.owed = S.player.owedToPlayer;
    hud.alarm = S.crime.level;
    alerts.update(dt);
    const P = S.player, cfg = runtime.sim.config, g = hud.gear;
    g.ore = P.loot.ore;
    g.shards = P.loot.shards;
    g.cores = P.loot.cores;
    g.swordTier = P.swordTier;
    g.standing = P.standing;
    g.level = martialLevel(cfg, P.xp);
    g.xp = P.xp;
    g.xpNext = xpForNext(cfg, P.xp);
    // The sim is the source of truth for what has been taught and how the blade is tempered.
    for (let i = 0; i < 3; i++) game.skills.unlocked[i] = !!P.skills[i];
    ctx.combat.swordMult = swordMult(cfg, P.swordTier);
    hudTimer -= dt;
    if (hudTimer <= 0) {
      hudTimer = 0.5;
      hud.wants = S.wants
        .slice()
        .sort((a, b) => b.severity - a.severity || a.since - b.since)
        .map((w) => ({ text: w.text, severity: w.severity }));
    }
    ledgerTimer -= dt;
    if (hud.ledgerOpen && (ledgerTimer <= 0 || !hud.ledger)) {
      ledgerTimer = 0.5;
      hud.ledger = runtime.sim.snapshot();
    }
    if (game.perfMode) {
      const info = ctx.renderer.info.render;
      hud.perf = {
        fps: game.fps, frameMs: game.frameMs, drawCalls: info.calls, triangles: info.triangles,
        simMs: runtime.simMs, pathMs: runtime.paths.lastUpdateMs, npcMs: runtime.npcMs + avatarMs,
        villagers: avatars.length, pathQueue: runtime.paths.pending,
      };
    }
  }

  return {
    hud,
    society: society.hud,
    debug: {
      runtime,
      society,
      jobs,
      get sim() {
        return runtime.sim;
      },
      get avatars() {
        return avatars;
      },
      monsters,
      guards,
      dojo,
      pickups,
      summonRaid,
      skip,
      skipTo(mod: number) {
        runtime.skipTo(((mod % DAY) + DAY) % DAY);
        applyClock();
      },
      setSpeed(index: number) {
        runtime.speedIndex = Math.max(0, Math.min(SPEEDS.length - 1, index | 0));
      },
      newVillage,
    },

    update(dt: number): void {
      // --- keys (the job board and the mouse panels are modal and read their own)
      if (!hud.board.open && !society.hud.mouse) {
        if (input.pressed('KeyL')) {
          hud.ledgerOpen = !hud.ledgerOpen;
          ledgerTimer = 0;
          ctx.audio.play('ui', 0.6, hud.ledgerOpen ? 1.2 : 0.9);
        }
        if (input.pressed('BracketRight')) runtime.speedIndex = Math.min(SPEEDS.length - 1, runtime.speedIndex + 1);
        if (input.pressed('BracketLeft')) runtime.speedIndex = Math.max(0, runtime.speedIndex - 1);
        if (input.pressed('KeyN')) skip();
        if (input.pressed('KeyG') && (input.down('ShiftLeft') || input.down('ShiftRight'))) newVillage();
      }

      runtime.update(dt);
      society.update(dt);
      monsters.update(dt);
      guards.update(dt);
      pickups.update(dt);
      dojo.update(dt);
      applyClock();
      const t0 = performance.now();
      updateAvatars(dt);
      drainFx();
      avatarMs = performance.now() - t0;
      jobs.external = dojo.panelOpen || society.hud.mouse;
      jobs.update(dt, avatars);
      mentors();
      society.interact(dt);
      refreshHud(dt);
      game.modal = hud.board.open || society.hud.mouse;
      game.interactPrompt = !!hud.prompt || hud.board.open || society.hud.mouse;
    },
  };
}
