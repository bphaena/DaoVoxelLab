/**
 * Module 5 — the living village (Milestone 1, Piece 2).
 *
 * `createVillage(ctx)` owns the VillageRuntime (pure sim + walking bodies), draws one
 * VillagerAvatar per body, runs the clock (day / night, [ ] speed, N skip), feeds the HUD
 * (`hud`: clock, coin, wants, prompts, job board, Ledger) and lets the player step into any
 * village job (PlayerJobs).
 *
 * Keys: E interact / work · L Ledger · [ ] sim speed · N skip to dusk / dawn · Shift+G new village
 */
import { Vector3 } from 'three';
import type { GameContext, IVillageSystem, VillageHudState } from '../types';
import { DAY, clockString, dayOf, minuteOfDay, type Action, type Good, type Villager } from '../sim';
import { VillageRuntime, SPEEDS, type Actor } from './VillageRuntime';
import { VillagerAvatar, type AvatarPose, type EmoteKind } from './VillagerAvatar';
import { PlayerJobs } from './PlayerJobs';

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
  voxel.onReset(() => runtime.onWorldReset());

  const hud: VillageHudState = {
    day: 1, clock: '05:30', speed: 1, coin: 0, owed: 0, alarm: 'calm', wants: [], prompt: null,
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
      const avatar = new VillagerAvatar({ id: v.id, name: v.name, role: v.role });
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
      pose.onGround = body.onGround;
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
    }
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
    applyClock();
    ctx.hud?.toast('A NEW VILLAGE', '#6ff2e0');
  }

  const jobs = new PlayerJobs(ctx, runtime, hud);
  buildAvatars();
  applyClock(true);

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
    debug: {
      runtime,
      jobs,
      get sim() {
        return runtime.sim;
      },
      get avatars() {
        return avatars;
      },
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
      // --- keys (the job board is modal and reads its own)
      if (!hud.board.open) {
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
      applyClock();
      const t0 = performance.now();
      updateAvatars(dt);
      drainFx();
      avatarMs = performance.now() - t0;
      jobs.update(dt, avatars);
      refreshHud(dt);
      game.modal = hud.board.open;
      game.interactPrompt = !!hud.prompt || hud.board.open;
    },
  };
}
