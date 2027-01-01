/**
 * SettlementView — one settlement of the realm, in 3D (plan §9.1).
 *
 * Owns everything that town shows and everything the player can do in it: an avatar per body,
 * its guards, its society view (talk, duels, the law, the Chief's Desk), the player's jobs at its
 * board, its forge desk, its alarm, and (only where the settlement has one) its dungeon and its
 * Dojo. The `VillageRuntime` it draws belongs to the `Realm`, which ticks its sim.
 *
 * Three states:
 *   dormant    no bodies. Nothing in the scene, nothing registered with combat. The alarm is
 *              still read (a raid on a town you left shows on the compass).
 *   arriving   the realm hydrated the runtime; avatars are built `AVATARS_PER_FRAME` at a time.
 *   ready      everything runs.
 * and one flag, `active`: this is the town the player is in. Only the active view writes the
 * shared HUD view models (prompt, board, job tracker, talk, desk, bubbles, the law) and reads keys.
 *
 * Nothing here is specific to a town: places, heights, the Chief, the tags of the jail bars and
 * the names in every line come from the settlement's manifest, sim and society.
 */
import { Vector3 } from 'three';
import type { GameContext, VillageAlert, VillageHudState } from '../../types';
import type { SocietyHud } from '../../societyTypes';
import { phaseOf, type Action, type Good, type SimEvent, type Villager } from '../../sim';
import type { SocialBridge } from '../../bridge/SocialBridge';
import { log } from '../../social';
import type { Actor, VillageRuntime } from '../VillageRuntime';
import { VillagerAvatar, type AvatarPose, type EmoteKind } from '../VillagerAvatar';
import { Society } from '../society/Society';
import { PlayerJobs } from '../PlayerJobs';
import { Monsters } from '../monsters/Monsters';
import type { Pickups } from '../Pickups';
import { Guards } from '../Guards';
import { DojoMaster } from '../DojoMaster';
import { RaidAlerts } from '../RaidAlerts';
import type { Realm, RealmTown } from './Realm';

const HEAR = 42;
const AVATARS_PER_FRAME = 2;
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

export interface SettlementViewDeps {
  ctx: GameContext;
  realm: Realm;
  town: RealmTown;
  /** The realm's HUD view models, shared by every settlement (the active one writes them). */
  hud: VillageHudState;
  society: SocietyHud;
  pickups: Pickups;
  /** The settlement the Dojo stands in also keeps its master. */
  dojo: boolean;
  /** Name of the town with the Dojo, for a line spoken elsewhere. */
  dojoTown: string;
}

const strikeAt = new Vector3();
const v3 = new Vector3();
const pose: AvatarPose = { x: 0, y: 0, z: 0, yaw: 0, walkSpeed: 0, onGround: true };

export class SettlementView {
  readonly id: number;
  readonly runtime: VillageRuntime;
  /** Indexed by villager id; shorter than the cast while the town is arriving. */
  readonly avatars: VillagerAvatar[] = [];
  readonly jobs: PlayerJobs;
  readonly guards: Guards;
  readonly society: Society;
  readonly alerts: RaidAlerts;
  /** This town's alarm (the realm shows the nearest one). */
  readonly alarm: { alert: VillageAlert | null; compass: VillageHudState['compass'] };
  readonly monsters: Monsters | null;
  readonly dojo: DojoMaster | null;
  /** Every avatar is built: guards, talk and duels can run. */
  ready = false;
  /** The player is in this town (and it has bodies). */
  active = false;
  /** Milliseconds the last frame spent on this town's avatars. */
  avatarMs = 0;

  private readonly ctx: GameContext;
  private readonly realm: Realm;
  private readonly hud: VillageHudState;
  private readonly dojoTown: string;
  private readonly shown: Action[] = [];
  private readonly emoteCooldown: number[] = [];
  private readonly avatarsRef = (): VillagerAvatar[] => this.avatars;

  constructor(deps: SettlementViewDeps) {
    const { ctx, realm, town, hud } = deps;
    this.ctx = ctx;
    this.realm = realm;
    this.hud = hud;
    this.dojoTown = deps.dojoTown;
    this.id = town.id;
    const runtime = (this.runtime = town.runtime);
    const cave = town.manifest.cave;

    this.jobs = new PlayerJobs(ctx, runtime, hud);
    this.jobs.active = false;
    this.monsters = cave ? new Monsters(ctx, runtime, deps.pickups, cave) : null;
    if (this.monsters) runtime.raidHost = this.monsters;
    this.guards = new Guards(ctx, runtime, this.monsters, this.avatarsRef);
    this.dojo = deps.dojo ? new DojoMaster(ctx, runtime, hud) : null;
    this.dojo?.setPresent(false);
    this.society = new Society({
      ctx, runtime, vhud: hud, hud: deps.society, avatars: this.avatarsRef, jobs: this.jobs, guards: this.guards,
      forge: { temperLabel: () => this.temperLabel(), temper: () => this.doTemper(), donate: () => this.doDonate() },
      bridge: () => this.bridge,
    });
    this.society.active = false;
    this.alarm = { alert: null, compass: hud.compass };
    this.alerts = new RaidAlerts(ctx, runtime, this.alarm, (text, lost) => {
      const soc = this.bridge.social;
      log(soc, soc.playerId, null, 'Raid', text, [], lost ? ['raid', 'loss'] : ['raid']);
    }, false);
  }

  /** This town's society, as the realm's bridge keeps it (a new one after a reroll). */
  get bridge(): SocialBridge {
    return this.realm.wb.bridge(this.id);
  }

  get name(): string {
    return this.runtime.sim.name;
  }

  get manifest(): RealmTown['manifest'] {
    return this.runtime.manifest;
  }

  get hydrated(): boolean {
    return this.runtime.hydrated;
  }

  // ------------------------------------------------------------------ hydrate / dehydrate

  /** The realm gave this town its bodies. Avatars follow over the next frames. */
  onHydrate(): void {
    // While bodies watch, the runtime's own witnesses tell the watch: the bridge must not as well.
    this.bridge.directHeat = false;
    this.monsters?.syncChambers();
    this.dojo?.setPresent(true);
    this.ready = false;
  }

  /** The realm is about to take the bodies away: nothing of this town stays in the scene. */
  onDehydrate(): void {
    this.setActive(false);
    for (const a of this.avatars) a.dispose();
    this.avatars.length = 0;
    this.shown.length = 0;
    this.emoteCooldown.length = 0;
    this.guards.clear();
    this.monsters?.clear();
    this.dojo?.setPresent(false);
    this.ready = false;
    this.bridge.directHeat = true;
  }

  /** The realm was rerolled (Shift+G): new people in the same streets. */
  onReroll(): void {
    this.jobs.reset();
    this.society.rebuild();
    this.alerts.reset();
    // Only a town with bodies has monsters in the scene; the other gets its own when it hydrates.
    if (this.runtime.hydrated) this.monsters?.reset();
    else this.monsters?.clear();
    this.dojo?.reset();
  }

  /** This town's voxels were restored to pristine (G). */
  onWorldReset(): void {
    const runtime = this.runtime, raid = runtime.sim.state.cave.raid;
    this.realm.resetTown(this.id);
    this.society.onWorldReset();
    if (raid && raid.live && this.monsters) {
      runtime.sim.report({ type: 'raidAbandon', id: raid.id, remaining: this.monsters.abandon() });
      runtime.pump();
    }
    if (runtime.hydrated) this.monsters?.reset();
    this.dojo?.reset();
  }

  setActive(on: boolean): void {
    if (on === this.active) return;
    this.active = on;
    this.jobs.active = on;
    this.society.active = on;
    if (!on) {
      this.jobs.sleep();
      this.society.sleep();
      if (this.hud.board.open && !this.dojo?.panelOpen) this.hud.board.open = false;
      this.hud.prompt = null;
      this.hud.job = null;
    }
  }

  dispose(): void {
    if (this.avatars.length > 0) this.onDehydrate();
    this.jobs.dispose();
    this.society.dispose();
  }

  // ------------------------------------------------------------------ avatars

  /**
   * Dress every villager once while the game loads. The dressed geometry is cached per look, so
   * a town that gets its bodies later builds them from the cache and costs no frame.
   */
  prewarm(): void {
    // From the sim's own list: a town without bodies has no actors yet.
    const sim = this.runtime.sim, V = sim.state.villagers;
    for (let i = 0; i < V.length; i++) {
      const v = V[i];
      new VillagerAvatar({ id: v.id + this.id * 101, name: v.name, role: v.role, town: sim.name }).dispose();
    }
  }

  private buildAvatars(): void {
    const runtime = this.runtime, V = runtime.sim.state.villagers;
    for (let n = 0; n < AVATARS_PER_FRAME && this.avatars.length < runtime.actors.length; n++) {
      const actor = runtime.actors[this.avatars.length], v = V[actor.vid];
      // The look is drawn from the id: offset per settlement, so villager 3 of two towns are not twins.
      const avatar = new VillagerAvatar({ id: v.id + this.id * 101, name: v.name, role: v.role, town: runtime.sim.name });
      avatar.onStrike = () => this.onStrike(actor, avatar);
      this.ctx.scene.add(avatar.root);
      this.avatars.push(avatar);
    }
    if (this.avatars.length === runtime.actors.length) {
      this.ready = true;
      this.guards.rebuild();
    }
  }

  private hearing(x: number, y: number, z: number): number {
    const p = this.ctx.player.state.position;
    const d = Math.hypot(p.x - x, p.y - y, p.z - z);
    return d >= HEAR ? 0 : 1 - d / HEAR;
  }

  /** A worker's tool lands: chips, sparks and a knock you can hear from the street. */
  private onStrike(actor: Actor, avatar: VillagerAvatar): void {
    const fx = STRIKE_FX[this.shown[actor.vid]];
    if (!fx) return;
    const at = actor.focus ? strikeAt.set(actor.focus.x, actor.focus.y, actor.focus.z) : strikeAt.copy(avatar.handWorld);
    const vol = this.hearing(at.x, at.y, at.z);
    if (vol <= 0) return;
    this.ctx.voxel.fx.burst({ position: at, color: fx.color, count: fx.glow ? 7 : 5, speed: fx.glow ? 3.2 : 2, life: 0.45, size: fx.glow ? 0.09 : 0.12, gravity: fx.glow ? 0.5 : 1, glow: fx.glow });
    this.ctx.audio.play(fx.sfx, 0.5 * vol * vol, fx.pitch * (0.94 + Math.random() * 0.12));
  }

  private updateAvatars(dt: number): void {
    const runtime = this.runtime, S = runtime.sim.state, cfg = runtime.sim.config, cam = this.ctx.voxel.viewPosition;
    const avatars = this.avatars, shown = this.shown, cooldown = this.emoteCooldown;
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
      avatar.update(dt, pose, this.ctx.camera, dist);

      // Ambient emotes: what the Ledger says about them, floating over their head.
      cooldown[i] = (cooldown[i] ?? i * 0.7) - dt;
      if (cooldown[i] <= 0 && dist < 60) {
        cooldown[i] = 6 + (i % 5);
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

  private drainFx(): void {
    const ctx = this.ctx, avatars = this.avatars;
    for (const e of this.runtime.drainFx()) {
      if (e.type === 'emote') avatars[e.vid]?.emote(e.kind as EmoteKind, e.seconds);
      else if (e.type === 'strike') {
        const vol = this.hearing(e.x, e.y, e.z);
        if (vol > 0) ctx.audio.play('repairPop', 0.45 * vol * vol, 0.9 + Math.random() * 0.25);
        avatars[e.vid]?.emote('hammer', 1.2);
      } else if (e.type === 'placed') {
        if (this.hearing(e.x, e.y, e.z) > 0) {
          ctx.voxel.fx.burst({ position: v3.set(e.x, e.y, e.z), color: 0xffd36b, count: 3, speed: 1.6, life: 0.4, size: 0.1, gravity: 0.1, glow: true });
        }
      } else if (e.type === 'toast') {
        if (this.active) ctx.hud?.toast(e.text, e.color);
      } else if (e.type === 'sim') this.onSimEvent(e.event, e.headless);
    }
  }

  private placeLabel(id: string): string {
    return this.runtime.sim.layout.places.find((p) => p.id === id)?.name ?? 'granary';
  }

  /** Raids, the alarm, XP and the cave census: tell the player, and keep the cave's bodies in step. */
  private onSimEvent(e: SimEvent, headless: boolean): void {
    const ctx = this.ctx, here = this.realm.here === this.id;
    const toast = (text: string, color: string) => ctx.hud?.toast(text, color);
    // A raid on the town down the road is news too; the rest is only this town's business.
    const where = here ? '' : ` in ${this.name}`;
    switch (e.type) {
      case 'raidStarted':
        if (headless) break;
        toast(`RAID!  ${e.goblins + e.slimes} monsters are making for the ${this.placeLabel(e.target)}${where}`, '#ff7a5a'); // the alarm bell: RaidAlerts
        break;
      case 'raidEnded':
        if (headless && this.alerts.settled(e)) break; // N skipped past a raid in progress: its own banner + Chronicle line
        if (e.repelled) toast(`RAID REPELLED · ${e.slain} of ${e.size} raiders cut down, the ${this.placeLabel(e.target)}${where} is safe`, '#9be7a8');
        else toast(`RAID OVER · ${e.stolen} food carried off from the ${this.placeLabel(e.target)}${where}`, '#ff9d88');
        break;
      case 'alarmChanged':
        if (headless || !here) break;
        if (e.level === 'hostile') {
          toast('WANTED · the guards are coming for you', '#ff6a5a');
          ctx.audio.play('telegraph', 0.8, 0.8);
        } else if (e.level === 'warned') toast('WITNESSED · the guards have their eye on you', '#ffb45a');
        else toast(`${this.name} is calm again`, '#9be7a8');
        break;
      case 'xpGained':
        if (e.leveled) {
          toast(`COMBAT LEVEL ${e.level}`, '#6ff2e0');
          ctx.audio.play('repairComplete', 0.8, 1.4);
          const cfg = this.runtime.sim.config, P = this.runtime.sim.state.player;
          if (cfg.skillLevels.some((lv, i) => lv <= e.level && !P.skills[i])) {
            toast(this.dojo ? 'Master Shen has a new skill to teach you' : `Master Shen in ${this.dojoTown} has a new skill to teach you`, '#6ff2e0');
          }
        } else if (e.amount >= 10) toast(`+${e.amount} XP · ${e.reason}`, '#bfe9ff');
        break;
      case 'chamberCleared': {
        const name = this.manifest.cave?.chambers.find((c) => c.id === e.chamber)?.name ?? 'Chamber';
        toast(`${name.toUpperCase()} CLEARED`, '#ffd36b');
        break;
      }
      case 'caveRespawn':
        this.monsters?.syncChambers();
        break;
    }
  }

  // ------------------------------------------------------------------ the forge desk

  /** The forge desk: T tempers the sword with the town's own iron, Y donates the pouch. */
  private forgeDesk(): void {
    const { ctx, hud } = this, sim = this.runtime.sim, S = sim.state, P = S.player;
    const f = this.manifest.places.forge?.arrive;
    const p = ctx.player.state.position;
    if (!f || Math.hypot(f.x + 0.5 - p.x, f.z + 0.5 - p.z) > 7.5 || Math.abs(p.y - f.y) > 5) return;
    const smith = S.villagers.find((v) => v.role === 'blacksmith');
    if (!smith) return;
    const working = smith.koMinutes === 0 && phaseOf(sim.config, smith.shift, S.minute) === 'work';
    if (!working) {
      hud.prompt = { key: '·', text: 'The forge is cold', detail: `${smith.name} tempers blades during working hours` };
      return;
    }
    const q = sim.temperQuote();
    const pouch = P.loot.ore + P.loot.shards > 0 ? `[Y] Donate ${P.loot.ore} ore + ${P.loot.shards} shards to ${this.name}` : 'Bring ore and spirit shards from the cave';
    if (q.tier === 0) hud.prompt = { key: 'Y', text: 'Your sword is fully tempered', detail: pouch };
    else {
      hud.prompt = {
        key: 'T', text: `Temper sword → Tier ${q.tier}  (×${q.mult} damage)`,
        detail: `${q.ok ? `Costs ${this.temperCost(q)}` : `Costs ${this.temperCost(q)} — ${q.reason}`} · ${pouch}`,
      };
    }
    if (ctx.input.pressed('KeyT') && q.tier > 0) this.doTemper();
    if (ctx.input.pressed('KeyY')) this.doDonate();
  }

  private temperCost(q: { shards: number; iron: number; cores: number }): string {
    return `${q.shards} shards + ${q.iron} of the town's iron${q.cores ? ` + ${q.cores} Guardian Core` : ''}`;
  }

  private doTemper(): string {
    const ctx = this.ctx, sim = this.runtime.sim, p = ctx.player.state.position;
    const r = sim.playerTemper();
    this.runtime.pump();
    if (r.ok) {
      ctx.hud?.toast(`SWORD TEMPERED · TIER ${r.tier} · ×${r.mult} DAMAGE`, '#ffd36b');
      ctx.audio.play('repairComplete', 0.9, 0.9);
      ctx.audio.play('hit', 0.7, 1.6);
      ctx.voxel.fx.flash(v3.set(p.x, p.y + 1.2, p.z), 0xffa24a, 3, 0.4);
      ctx.voxel.fx.burst({ position: v3, color: 0xffa24a, count: 24, speed: 5, life: 0.6, size: 0.1, gravity: 0.6, glow: true });
      return `The blade comes off the anvil: Tier ${r.tier}, ×${r.mult} damage.`;
    }
    ctx.hud?.toast(`CANNOT TEMPER — ${r.reason}`, '#ff9d88');
    return `Cannot temper: ${r.reason}.`;
  }

  private doDonate(): string {
    const ctx = this.ctx;
    const d = this.runtime.sim.playerDonate();
    this.runtime.pump();
    if (d.ore + d.shards > 0) {
      ctx.hud?.toast(`DONATED ${d.ore} ORE + ${d.shards} SHARDS · STANDING +${d.standing}`, '#9be7a8');
      ctx.audio.play('repairPop', 0.7, 1.2);
      return `You hand over ${d.ore} ore and ${d.shards} shards. Standing +${d.standing}.`;
    }
    ctx.hud?.toast('NOTHING TO DONATE', '#f5f0e4');
    return 'Your pouch is empty.';
  }

  private temperLabel(): { label: string; detail: string; enabled: boolean } {
    const q = this.runtime.sim.temperQuote();
    if (q.tier === 0) return { label: 'Temper sword', detail: 'Your sword is fully tempered', enabled: false };
    const cost = this.temperCost(q);
    return { label: `Temper sword → Tier ${q.tier}`, detail: q.ok ? `×${q.mult} damage · costs ${cost}` : `Costs ${cost} — ${q.reason}`, enabled: q.ok };
  }

  /** The counters' prompt pass (Inn, Forge, Market), set by the gear host: after the forge desk, before Talk. */
  counters: (() => void) | null = null;

  /** Dojo Master and forge prompts, when the job layer has nothing nearer. */
  private mentors(): void {
    const { hud, ctx, dojo } = this;
    if (hud.board.open || hud.prompt || ctx.player.state.flying) return;
    if (dojo && dojo.inReach()) {
      hud.prompt = dojo.prompt();
      if (ctx.input.pressed('KeyE')) dojo.open();
      return;
    }
    this.forgeDesk();
    this.counters?.();
  }

  // ------------------------------------------------------------------ frame

  /** Bodies in the world: guards, the dungeon, avatars. Runs for every hydrated town. */
  update(dt: number): void {
    this.alerts.update(dt);
    if (!this.runtime.hydrated) return;
    if (!this.ready) this.buildAvatars();
    this.society.update(dt);
    this.monsters?.update(dt);
    if (this.ready) this.guards.update(dt);
    this.dojo?.update(dt);
    const t0 = performance.now();
    this.updateAvatars(dt);
    this.drainFx();
    this.avatarMs = performance.now() - t0;
  }

  /** What the player can do here: jobs, mentors, talk. Runs for the active town only. */
  interact(dt: number): void {
    if (!this.active || !this.ready) return;
    const shud = this.society.hud;
    this.jobs.external = !!this.dojo?.panelOpen || shud.mouse;
    this.jobs.update(dt, this.avatars);
    this.mentors();
    this.society.interact(dt);
  }

  /** The player was beaten down here. */
  playerDown(): void {
    this.society.playerDown();
    this.monsters?.playerDown();
  }

  summonRaid(): boolean {
    const ok = this.runtime.sim.triggerRaid();
    this.runtime.pump();
    return ok;
  }
}

function carried(v: Villager): Good | null {
  let best: Good | null = null, n = 0;
  for (const g of CARRY_ORDER) if (v.carry[g] > n) (n = v.carry[g]), (best = g);
  return best;
}
