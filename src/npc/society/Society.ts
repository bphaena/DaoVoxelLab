/**
 * Society — the live social layer of the 3D village (Step 3).
 *
 * `src/bridge` keeps the economy sim and the social engine one village; this file gives that
 * village a body:
 *   world  -> social   real witnesses (sightlines, shared rooms, earshot) for blasts, smashed
 *                      furniture, repairs, honest work, raids, the Guardian, blows and breakouts
 *   social -> world    speech bubbles, emotes, staged duels, toasts, WANTED heat, court and cell
 *   the player         the Lego conversation, surrender / fine / bribe, the cell, the Chief's Desk
 *
 * It owns no rules: every coin moves through `sim.transfer`, every opinion through the bridge.
 */
import * as THREE from 'three';
import { SocialBridge, type BridgeEvent } from '../../bridge';
import type { RealmLink } from './RealmPlayer';
import { DAY, PLAYER, clockString, dayOf, minuteOfDay, type SimEvent } from '../../sim';
import type { GameContext, VillageHudState } from '../../types';
import type { Bubble, SocietyCmd, SocietyHud, Tone } from '../../societyTypes';
import { mousePanelsOf } from '../../ui/mousePanels';
import type { Guards } from '../Guards';
import type { PlayerJobs } from '../PlayerJobs';
import type { Actor, VillageRuntime } from '../VillageRuntime';
import type { VillagerAvatar } from '../VillagerAvatar';
import { FILTERS, buildChronicle } from './chronicle';
import { ChiefDesk } from './Desk';
import { Duels } from './Duels';
import { Talk } from './Talk';
import { EARSHOT, WITNESS, pickWitnesses, placeAt, type Onlooker, type PlaceRect, type WitnessRules } from './witness';

export interface SocietyDeps {
  ctx: GameContext;
  runtime: VillageRuntime;
  vhud: VillageHudState;
  avatars: () => VillagerAvatar[];
  jobs: PlayerJobs;
  guards: Guards;
  /** The forge desk, shared with the T / Y quick keys. Each returns the line to show. */
  forge: { temperLabel(): { label: string; detail: string; enabled: boolean }; temper(): string; donate(): string };
  /**
   * Realm mode: this town's bridge, kept by the `WorldBridge` (asked for again after a reroll).
   * Left out, the society makes its own (the standalone village).
   */
  bridge?: () => SocialBridge;
  /** Realm mode: the one set of view models every settlement's society writes while it is the player's town. */
  hud?: SocietyHud;
}

const TONE_COLOR: Record<Tone, string> = { good: '#9be7a8', bad: '#ff9d88', neutral: '#ffd36b' };
const BUBBLE_RANGE = 46;
/** Inside this, a speech bubble shows even through a wall. */
const BUBBLE_NEAR = 7;
const MAX_BUBBLES = 5;
/** A guard this close (or the pavilion's roof overhead) will take a surrender or a fine. */
const GUARD_REACH = 12;

export class Society {
  /** Set by the realm layer: the realm this town is part of (the Chief's Desk reads and acts on it). */
  realm: RealmLink | null = null;
  bridge: SocialBridge;
  readonly hud: SocietyHud;
  readonly talk: Talk;
  readonly desk: ChiefDesk;
  readonly duels: Duels;
  readonly ctx: GameContext;
  readonly runtime: VillageRuntime;
  readonly vhud: VillageHudState;
  readonly stats = { bubbles: 0, witnessed: 0, propsSmashed: 0, breakouts: 0 };

  private rects: PlaceRect[] = [];
  private lookers: Onlooker[] = [];
  private lookersAt = -1;
  private frame = 0;
  private bubbleId = 1;
  private queue: { vid: number; text: string; tone: Tone; delay: number; seconds: number }[] = [];
  private bubbleOf = new Map<number, number>();
  /** Seconds in which fresh breakage is the player's doing. */
  private blame = 0;
  private reactCooldown = 0;
  private smashed: { tag: string; place: string | null; kind: string; x: number; y: number; z: number }[] = [];
  private repaired = 0;
  private earned = 0;
  private placeTimer = 0;
  private chronicleTimer = 0;
  private filter = 0;
  private ballotTimer = 0;
  private wasJailed = false;
  private readonly unsubs: (() => void)[] = [];
  private readonly v1 = new THREE.Vector3();
  /**
   * False while this is not the town the player is in (or it has no bodies): it shows nothing,
   * reads no keys and owns none of the shared view models.
   */
  active = true;
  private readonly barTag: string;

  constructor(readonly deps: SocietyDeps) {
    this.ctx = deps.ctx;
    this.runtime = deps.runtime;
    this.vhud = deps.vhud;
    this.barTag = deps.runtime.manifest.jail.barTag;
    this.hud = deps.hud ?? {
      talk: { open: false, serial: 0, vid: -1, name: '', role: '', doing: '', stance: 'neutral', earshot: [], private: false, quick: [], composer: null, log: [], followUps: [], actions: [], coin: 0 },
      bubbles: [],
      ledgerTab: 0,
      chronicle: null,
      law: null,
      desk: { open: false, serial: 0, title: '', subtitle: '', sections: [], footer: '' },
      mouse: false,
      dispatch: (cmd) => this.dispatch(cmd),
    };
    this.bridge = this.makeBridge();
    this.talk = new Talk(this);
    this.desk = new ChiefDesk(this);
    this.duels = new Duels(this);
    this.buildRects();

    const { ctx, runtime } = this;
    runtime.onSimEvents = (events, headless) => this.onSimEvents(events, headless);
    runtime.onBlamedDamage = (place, lost, x, y, z) => this.onBlamedDamage(place, lost, x, y, z);
    runtime.onAssault = (vid) => this.onAssault(vid);
    deps.guards.intercept = (vid, amount) => this.duels.playerStruck(vid, amount);
    this.unsubs.push(ctx.events.on('explosion', (e) => {
      if (e.source !== 'enemy') this.blame = 1.2;
    }));
    this.unsubs.push(ctx.events.on('repair', (e) => {
      if (this.active) this.repaired += e.voxels.length;
    }));
    this.unsubs.push(ctx.events.on('playerDamaged', () => {
      if (!this.active) return;
      if (this.talk.open) this.talk.close('You are under attack!');
      if (this.desk.open) this.desk.close();
    }));
    const bounds = runtime.manifest.layout.bounds;
    this.unsubs.push(ctx.voxel.props.onChange((prop, shattered) => {
      if (prop.tag === this.barTag) runtime.sim.report({ type: 'jailBars', intact: ctx.voxel.props.allIntact(this.barTag) });
      if (!shattered || !runtime.hydrated) return;
      const c = ctx.voxel.props.centerOf(prop.id);
      // Another town's furniture is another town's outrage.
      if (bounds && (c.x < bounds.x0 || c.x > bounds.x1 + 1 || c.z < bounds.z0 || c.z > bounds.z1 + 1)) return;
      this.smashed.push({ tag: prop.tag, place: prop.place, kind: prop.propId, x: c.x, y: c.y, z: c.z });
    }));
    this.earned = runtime.sim.state.player.earnedTotal;
  }

  /** Stop listening to the world (the realm is letting this settlement's view go). */
  dispose(): void {
    for (const off of this.unsubs) off();
    this.unsubs.length = 0;
  }

  /** The voxels of this town were restored to pristine (G): the bars stand again. */
  onWorldReset(): void {
    this.runtime.sim.report({ type: 'jailBars', intact: true });
  }

  /**
   * This town stops being where the player is (they crossed a border, or its bodies were taken
   * away): close its panels and let go of the shared view models.
   */
  sleep(): void {
    if (this.talk.open) this.talk.close();
    if (this.desk.open) this.desk.close();
    this.duels.reset();
    this.hud.bubbles.length = 0;
    this.queue.length = 0;
    this.bubbleOf.clear();
    this.smashed.length = 0;
    this.repaired = 0;
    this.hud.law = null;
    this.setMouse();
  }

  private makeBridge(): SocialBridge {
    if (this.deps.bridge) return this.deps.bridge();
    const b = new SocialBridge(this.runtime.sim);
    // The runtime's own witnesses already tell the watch about blasts, blows and breakouts.
    b.directHeat = false;
    return b;
  }

  /** A brand-new village (Shift+G): new people, new opinions. */
  rebuild(): void {
    this.talk.close();
    this.desk.close();
    this.duels.reset();
    this.bridge = this.makeBridge();
    this.hud.bubbles.length = 0;
    this.queue.length = 0;
    this.bubbleOf.clear();
    this.smashed.length = 0;
    this.earned = this.runtime.sim.state.player.earnedTotal;
    this.wasJailed = false;
    this.hud.chronicle = null;
    this.hud.law = null;
  }

  // ------------------------------------------------------------------ who is where, who can see

  private buildRects(): void {
    const M = this.runtime.manifest, prefabs = this.ctx.voxel.prefabs.prefabs;
    this.rects = [];
    for (const id of Object.keys(M.places)) {
      const name = M.places[id as keyof typeof M.places]?.prefab;
      if (!name) continue;
      const p = prefabs.find((q) => q.name === name);
      if (!p) continue;
      this.rects.push({ id, x0: p.min.x, z0: p.min.z, x1: p.max.x, z1: p.max.z, y0: p.min.y, y1: p.max.y });
    }
  }

  /** The building a point is inside, or null out of doors. */
  placeAt(x: number, y: number, z: number): string | null {
    return placeAt(this.rects, x, y, z);
  }

  /** Nearest named place to the player (for the social engine's sense of "here"). */
  private playerPlace(): string | null {
    const p = this.ctx.player.state.position;
    const inside = this.placeAt(p.x, p.y, p.z);
    if (inside) return inside;
    let best: string | null = null, bestD = 16;
    for (const q of this.runtime.sim.layout.places) {
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d < bestD) (bestD = d), (best = q.id);
    }
    return best;
  }

  onlookers(): Onlooker[] {
    if (this.lookersAt === this.frame) return this.lookers;
    this.lookersAt = this.frame;
    const S = this.runtime.sim.state, out = this.lookers;
    out.length = 0;
    for (const a of this.runtime.actors) {
      const v = S.villagers[a.vid], b = a.body.position;
      out.push({ vid: a.vid, x: b.x, y: b.y, z: b.z, awake: v.koMinutes === 0 && v.action !== 'sleep' && v.action !== 'ko', place: this.placeAt(b.x, b.y, b.z) });
    }
    return out;
  }

  private readonly sight = (ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean =>
    this.ctx.world.lineOfSight(ax, ay, az, bx, by, bz);

  /** Villagers who saw something happen at a point. */
  witnesses(x: number, y: number, z: number, rules: WitnessRules = WITNESS, skip: readonly number[] = []): number[] {
    return pickWitnesses({ x, y, z, place: this.placeAt(x, y, z) }, this.onlookers(), this.sight, rules, skip);
  }

  /** Villagers who see the player right now. */
  watching(rules: WitnessRules = WITNESS, skip: readonly number[] = []): number[] {
    const p = this.ctx.player.state.position;
    return this.witnesses(p.x, p.y, p.z, rules, skip);
  }

  earshot(skip: readonly number[] = []): number[] {
    return this.watching(EARSHOT, skip);
  }

  /** Further than a room away from the eye, with solid voxels in between. */
  private muffled(x: number, y: number, z: number): boolean {
    const e = this.ctx.voxel.viewPosition;
    const dx = x - e.x, dy = y - e.y, dz = z - e.z, d = Math.hypot(dx, dy, dz);
    if (d < BUBBLE_NEAR) return false;
    return !!this.ctx.world.raycast(e.x, e.y, e.z, dx / d, dy / d, dz / d, d - 0.8);
  }

  /** How far a villager is from the eye the frame is drawn from (the player's, outside screenshots). */
  private viewDist(vid: number): number {
    const a = this.runtime.actors[vid], p = this.ctx.voxel.viewPosition;
    if (!a) return Infinity;
    return Math.hypot(a.body.position.x - p.x, a.body.position.y - p.y, a.body.position.z - p.z);
  }

  distTo(vid: number): number {
    const a = this.runtime.actors[vid], p = this.ctx.player.state.position;
    if (!a) return Infinity;
    return Math.hypot(a.body.position.x - p.x, a.body.position.y - p.y, a.body.position.z - p.z);
  }

  nameOf(party: number): string {
    return party === PLAYER ? 'you' : this.runtime.sim.state.villagers[party]?.name ?? 'someone';
  }

  toast(text: string, tone: Tone = 'neutral'): void {
    this.ctx.hud?.toast(text, TONE_COLOR[tone]);
  }

  // ------------------------------------------------------------------ bubbles

  /** Float a line over a villager's head (only if the player is near enough to hear it). */
  say(vid: number, text: string, tone: Tone = 'neutral', delay = 0, seconds = 0): void {
    if (!text || !this.active || this.viewDist(vid) > BUBBLE_RANGE) return;
    const life = seconds || Math.max(3.2, Math.min(7, 1.6 + text.length * 0.055));
    this.queue.push({ vid, text: text.length > 150 ? `${text.slice(0, 147)}...` : text, tone, delay, seconds: life });
  }

  private updateBubbles(dt: number): void {
    const B = this.hud.bubbles;
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const q = this.queue[i];
      q.delay -= dt;
      if (q.delay > 0) continue;
      this.queue.splice(i, 1);
      // One bubble a head: the new line replaces the old.
      const old = this.bubbleOf.get(q.vid);
      if (old !== undefined) {
        const k = B.findIndex((b) => b.id === old);
        if (k >= 0) B.splice(k, 1);
      }
      while (B.length >= MAX_BUBBLES) this.bubbleOf.delete(this.vidOfBubble(B.shift()!.id));
      const id = this.bubbleId++;
      B.push({ id, x: 0, y: 0, z: 0, name: this.nameOf(q.vid), text: q.text, tone: q.tone, left: q.seconds, life: q.seconds, hidden: false });
      this.bubbleOf.set(q.vid, id);
      this.stats.bubbles++;
    }
    for (let i = B.length - 1; i >= 0; i--) {
      const b = B[i], vid = this.vidOfBubble(b.id), a = this.runtime.actors[vid];
      b.left -= dt;
      if (b.left <= 0 || !a) {
        B.splice(i, 1);
        this.bubbleOf.delete(vid);
        continue;
      }
      const p = a.body.renderPosition;
      b.x = p.x;
      b.y = p.y + 2.75;
      b.z = p.z;
      // Close by, talk carries through a wall; further off you only catch what you can see.
      if ((this.frame + i) % 8 === 0) b.hidden = this.muffled(p.x, p.y + 1.6, p.z);
    }
  }

  private vidOfBubble(id: number): number {
    for (const [vid, bid] of this.bubbleOf) if (bid === id) return vid;
    return -1;
  }

  // ------------------------------------------------------------------ world -> social

  private onBlamedDamage(place: string | undefined, lost: number, x: number, y: number, z: number): void {
    if (!place) return;
    // A few bricks is vandalism; a wall gone is blowing the place up.
    const severity = Math.max(15, Math.min(95, 15 + Math.round(lost / 3)));
    const w = this.witnesses(x, y, z);
    if (this.bridge.placeDamaged(place, severity, w)) {
      this.stats.witnessed += w.length;
      this.react(w, severity >= 60 ? GASPS_GRAVE : GASPS, 'bad');
    }
  }

  /** The nearest witness says what everyone who saw it is thinking (at most one outburst every few seconds). */
  private react(witnesses: number[], lines: readonly string[], tone: Tone): void {
    if (witnesses.length === 0 || this.reactCooldown > 0) return;
    this.reactCooldown = 4;
    const vid = witnesses[0];
    this.say(vid, lines[(this.frame + vid) % lines.length], tone);
    this.deps.avatars()[vid]?.emote(tone === 'good' ? 'happy' : 'alert', 3);
    if (tone === 'bad') this.toast(`SEEN · ${this.nameOf(vid)}${witnesses.length > 1 ? ` and ${witnesses.length - 1} more` : ''} saw that`, 'bad');
  }

  private onAssault(vid: number): void {
    const a = this.runtime.actors[vid];
    if (!a) return;
    const b = a.body.position;
    const w = this.witnesses(b.x, b.y, b.z, WITNESS, [vid]);
    this.bridge.assault(vid, w);
    this.react(w, GASPS_ASSAULT, 'bad');
  }

  private worldDeeds(dt: number): void {
    const sim = this.runtime.sim, S = sim.state, bridge = this.bridge;
    // Furniture the player's blast sent flying.
    if (this.smashed.length > 0) {
      if (this.blame > 0) {
        // One blast, one outrage: the piece with a name of its own (the Magistrate's desk) speaks for the rest.
        this.smashed.sort((a, b) => (PROP_NAMES[b.tag] ? 1 : 0) - (PROP_NAMES[a.tag] ? 1 : 0));
        for (const s of this.smashed) {
          const what = PROP_NAMES[s.tag] ?? PROP_NAMES[s.kind];
          if (!what) continue; // a stool is a stool
          const w = this.witnesses(s.x, s.y, s.z);
          if (bridge.propSmashed(s.place ?? this.placeAt(s.x, s.y, s.z) ?? 'road', what, w)) {
            this.stats.propsSmashed++;
            this.react(w, [`Not ${what}!`, `${what[0].toUpperCase()}${what.slice(1)} - in splinters!`], 'bad');
          }
          break;
        }
      }
      this.smashed.length = 0;
    }
    if (this.blame > 0) this.blame -= dt;
    if (this.reactCooldown > 0) this.reactCooldown -= dt;

    // The Repair Hammer, seen at work.
    if (this.repaired >= 30) {
      this.repaired = 0;
      const place = this.playerPlace();
      if (place) {
        const w = this.watching();
        bridge.placeRepaired(place, w);
        this.react(w, THANKS, 'good');
      }
    }

    // Pay collected = a job done where people could see it.
    const earned = S.player.earnedTotal;
    if (earned > this.earned) {
      const job = S.player.job;
      if (earned - this.earned >= 3) bridge.jobDone(JOB_DEEDS[job ?? 'farm'] ?? 'honest work', this.watching());
      this.earned = earned;
    } else if (earned < this.earned) this.earned = earned;
  }

  private onSimEvents(events: SimEvent[], headless: boolean): void {
    // In a realm the runtime hands its events to the realm's bridge itself, and the realm syncs it.
    if (!this.deps.bridge) {
      this.bridge.ingest(events);
      // Hours skipped in one go (N): the society lives through each minute of them.
      if (headless) this.bridge.sync();
    }
    const S = this.runtime.sim.state;
    for (const e of events) {
      switch (e.type) {
        case 'raidEnded':
          if (e.repelled && e.live && !headless) this.bridge.raidRepelled(this.everyoneAwake());
          break;
        case 'chamberCleared':
          // Word of the Guardian's fall reaches the watch (its core is proof enough).
          if (e.chamber === 'hall') this.bridge.monsterSlain('the Stone Guardian', S.villagers.filter((v) => v.role === 'guard').map((v) => v.id));
          break;
        case 'jailed':
          if (e.who === PLAYER) this.playerJailed(e.reason);
          break;
        case 'released':
          if (e.who === PLAYER) this.playerReleased(e.reason);
          else if (!headless) this.say(e.who, e.reason === 'pardon' ? 'Pardoned... I will not forget it.' : e.reason === 'escape' ? 'The bars are down - run!' : 'Free. Never again.', e.reason === 'escape' ? 'bad' : 'neutral');
          break;
        case 'courtOpened':
          if (!headless) {
            this.say(e.magistrate, 'This court is in session.', 'neutral');
            this.ctx.audio.play('telegraph', 0.5, 0.7);
          }
          break;
        case 'verdict':
          if (headless || e.suspect < 0) break;
          if (e.verdict === 'guilty') this.say(e.suspect, e.jailMin > 0 ? 'The cell... have mercy!' : `${e.fine} coin?! ...I will pay.`, 'bad', 0.8);
          else if (e.verdict === 'acquitted') this.say(e.suspect, 'Cleared! I told you all.', 'good', 0.8);
          break;
        case 'chiefChanged':
          if (e.holder === PLAYER) {
            this.ctx.audio.play('repairComplete', 0.9, 0.8);
            this.toast(`YOU ARE CHIEF OF ${this.bridge.town.toUpperCase()} · the Chief's Desk is yours at the ${this.bridge.placeName('hall')} ([O] from the Ledger)`, 'good');
          }
          break;
        case 'commissionDone':
          this.toast(`RAISED BY DECREE · ${e.name} stands`, 'good');
          break;
        case 'decree':
          if (!headless && e.kind !== 'commission') this.toast(`DECREE · ${e.text}`, 'neutral');
          break;
        case 'dayStarted':
          this.buildRects();
          break;
      }
    }
  }

  private everyoneAwake(): number[] {
    return this.onlookers().filter((o) => o.awake).map((o) => o.vid);
  }

  // ------------------------------------------------------------------ social -> world

  private present(events: BridgeEvent[]): void {
    const avatars = this.deps.avatars();
    for (const e of events) {
      switch (e.type) {
        case 'talk': {
          if (e.from < 0 || e.to < 0) break;
          const tone: Tone = e.outcome === 'refused' || e.outcome === 'offended' || e.outcome === 'guarded' ? 'bad' : e.outcome === 'warm' || e.outcome === 'accepted' || e.outcome === 'believed' ? 'good' : 'neutral';
          this.say(e.from, e.said, 'neutral');
          this.say(e.to, e.reply, tone, 2.6);
          break;
        }
        case 'bark':
          if (e.from >= 0) this.say(e.from, e.text, 'neutral');
          break;
        case 'bond': {
          const good = e.change === 'friends' || e.change === 'lovers' || e.change === 'wed' || e.change === 'peace';
          for (const who of [e.a, e.b]) if (who >= 0) avatars[who]?.emote(good ? 'happy' : 'alert', 4);
          const line = BOND_LINES[e.change];
          if (e.a === PLAYER || e.b === PLAYER) {
            const other = e.a === PLAYER ? e.b : e.a;
            this.toast(`${this.nameOf(other).toUpperCase()} · ${line.you}`, good ? 'good' : 'bad');
          } else if (Math.min(this.distTo(e.a), this.distTo(e.b)) < 70) {
            this.toast(`${this.nameOf(e.a)} and ${this.nameOf(e.b)} ${line.them}`, good ? 'good' : 'bad');
          }
          break;
        }
        case 'duel':
          this.duels.stage(e.a, e.b, e.winner);
          break;
        case 'duelChallenge':
          this.duels.challenge(e.challenger === PLAYER ? e.target : e.challenger, e.challenger === PLAYER);
          break;
        case 'crimeReport':
          if (e.reporter >= 0 && e.guard >= 0 && e.reporter !== e.guard) {
            this.say(e.reporter, `${this.nameOf(e.guard)}! I must report a crime.`, 'bad');
            avatars[e.guard]?.emote('alert', 3);
          }
          if (e.suspect === PLAYER) this.toast('REPORTED · someone told the watch what you did', 'bad');
          else if (e.caseId >= 0) this.toast(`CHARGE FILED · ${e.text} — the court will hear it at the ${this.bridge.placeName('hall')}`, 'neutral');
          break;
        case 'heat':
          this.toast(`HEAT +${e.amount} · ${e.text}`, 'bad');
          break;
        case 'coins':
          if (e.from === PLAYER || e.to === PLAYER) {
            const other = e.from === PLAYER ? e.to : e.from;
            this.toast(e.from === PLAYER ? `−${e.amount} coin to ${this.nameOf(other)}` : `+${e.amount} coin from ${this.nameOf(other)}`, e.from === PLAYER ? 'neutral' : 'good');
            this.ctx.audio.play('slot', 0.5, 1.4);
          } else if (e.to >= 0) avatars[e.to]?.emote('coin', 2.5);
          break;
        case 'scandal':
          if (e.a >= 0) avatars[e.a]?.emote('alert', 4);
          if (e.b >= 0) avatars[e.b]?.emote('alert', 4);
          break;
        case 'stance':
          if (e.who >= 0) {
            avatars[e.who]?.emote(e.stance === 'hostile' || e.stance === 'wary' ? 'alert' : 'happy', 3);
            if (this.distTo(e.who) < 30) this.toast(`${this.nameOf(e.who)} is now ${e.stance} toward you`, e.stance === 'hostile' || e.stance === 'wary' ? 'bad' : 'good');
          }
          break;
        case 'notice':
          this.toast(e.text, e.tone);
          break;
      }
    }
  }

  // ------------------------------------------------------------------ the law: WANTED, the cell

  private cellPoint(out: THREE.Vector3): THREE.Vector3 {
    const c = this.runtime.manifest.jail.cell;
    return out.set(c.x + 0.5, c.y, c.z + 0.5);
  }

  playerInCell(): boolean {
    const c = this.runtime.manifest.jail.cell, p = this.ctx.player.state.position;
    return Math.abs(p.x - (c.x + 0.5)) <= 1.9 && Math.abs(p.z - (c.z + 0.5)) <= 1.9 && Math.abs(p.y - c.y) < 3;
  }

  private playerJailed(reason: string): void {
    this.talk.close();
    this.desk.close();
    this.duels.forfeit();
    this.ctx.player.teleport(this.cellPoint(this.v1), Math.PI, 0); // facing the bars
    this.wasJailed = true;
    const J = this.runtime.sim.state.justice.player;
    this.toast(`${reason === 'caught' ? 'DRAGGED TO THE CELL' : 'YOU SURRENDER'} · held until ${clockString(J.until)} — wait, pay ${J.fineDue} coin [P], or break the bars`, 'bad');
    this.ctx.audio.play('telegraph', 0.7, 0.5);
  }

  private playerReleased(reason: string): void {
    this.wasJailed = false;
    if (reason === 'escape') return;
    if (this.playerInCell() && this.ctx.voxel.props.allIntact(this.barTag)) {
      const f = this.runtime.manifest.jail.front;
      this.ctx.player.teleport(this.v1.set(f.x + 0.5, f.y, f.z + 0.5), Math.PI, 0);
    }
    this.toast(reason === 'paid' ? 'FINE PAID · the bailiff unlocks the door' : reason === 'pardon' ? 'PARDONED · you are free' : 'SENTENCE SERVED · you are free', 'good');
    this.ctx.audio.play('repairComplete', 0.6, 1.2);
  }

  /** A guard near enough to hand yourself (or a purse) to, or -1. Inside the pavilion the court clerk will do. */
  private lawAtHand(): number {
    const S = this.runtime.sim.state;
    let best = -1, bestD = GUARD_REACH;
    for (const a of this.runtime.actors) {
      const v = S.villagers[a.vid];
      if (v.role !== 'guard' || v.koMinutes > 0 || v.action === 'sleep') continue;
      const d = this.distTo(a.vid);
      if (d < bestD) (bestD = d), (best = a.vid);
    }
    return best;
  }

  /** Pay the fine: at the cell door, to a guard, or at the pavilion. Returns what happened. */
  payFine(): string {
    const sim = this.runtime.sim, q = sim.fineQuote();
    if (!q.wanted && !q.jailed) return 'You owe the watch nothing.';
    if (!q.canPay) return `The fine is ${q.fine} coin - you have ${sim.state.player.coin}.`;
    sim.playerPayFine();
    this.runtime.pump();
    this.ctx.audio.play('slot', 0.6, 1.1);
    if (!q.jailed) this.toast(`FINE PAID · ${q.fine} coin to the treasury of ${this.bridge.town} — the watch stands down`, 'good');
    return `You pay the fine: ${q.fine} coin to the treasury of ${this.bridge.town}.`;
  }

  surrender(): string {
    const sim = this.runtime.sim;
    if (!sim.playerSurrender()) return 'The watch has no quarrel with you.';
    this.runtime.pump();
    return 'You hold out your wrists.';
  }

  private law(): void {
    const sim = this.runtime.sim, S = sim.state, J = S.justice.player, input = this.ctx.input;
    const q = sim.fineQuote();
    if (J.status === 'jailed') {
      // Out of the cell with time left = a breakout (through bars you broke, or a hole in the wall).
      if (this.wasJailed && !this.playerInCell()) {
        const guards = this.watching().filter((vid) => S.villagers[vid].role === 'guard');
        const seen = this.watching();
        sim.playerBreakout(guards.length > 0);
        this.bridge.jailbreak(seen);
        this.runtime.pump();
        this.stats.breakouts++;
        this.wasJailed = false;
        this.toast(guards.length > 0 ? `JAILBREAK · ${this.nameOf(guards[0])} saw you — WANTED` : 'JAILBREAK · nobody saw you slip out', guards.length > 0 ? 'bad' : 'good');
        this.hud.law = null;
        return;
      }
      this.wasJailed = true;
      const left = Math.max(0, J.until - S.minute);
      this.hud.law = {
        tone: 'bad', title: 'IN THE CELL',
        lines: [
          `Sentence ends ${clockString(J.until)} (${left >= 60 ? `${Math.floor(left / 60)} h ${left % 60} min` : `${left} min`}) · [N] sleep it off`,
          q.canPay ? `[P] Pay the fine: ${q.fine} coin` : `The fine is ${q.fine} coin (you have ${S.player.coin})`,
          'Or break the cell bars and run - if a guard sees you, you are WANTED again',
        ],
      };
      if (!this.hud.mouse && input.rawPressed('KeyP')) this.payFine();
      return;
    }
    if (q.wanted) {
      const guard = this.lawAtHand();
      const inHall = this.placeAt(this.ctx.player.state.position.x, this.ctx.player.state.position.y, this.ctx.player.state.position.z) === 'hall';
      const hostile = S.crime.level === 'hostile';
      const lines: string[] = [];
      if (guard >= 0 || inHall) {
        lines.push(q.canPay ? `[P] Pay the fine: ${q.fine} coin to the treasury` : `The fine is ${q.fine} coin (you have ${S.player.coin})`);
        lines.push(`[K] Surrender: ${Math.round(q.jailMin / 60 * 10) / 10} h in the cell`);
        if (!this.hud.mouse && !this.vhud.board.open) {
          if (input.pressed('KeyP')) this.payFine();
          else if (input.pressed('KeyK')) this.surrender();
        }
      } else lines.push(`Find a guard or the ${this.bridge.placeName('hall')} to pay ${q.fine} coin or surrender`);
      if (hostile) lines.push('Beaten down while WANTED = dragged to the cell');
      this.hud.law = { tone: hostile ? 'bad' : 'neutral', title: hostile ? 'WANTED' : 'THE WATCH IS LOOKING AT YOU', lines };
      return;
    }
    // Court in session: tell the player where the drama is.
    const hearing = S.justice.cases.find((c) => c.state === 'hearing' || c.state === 'summoned');
    if (hearing) {
      this.hud.law = {
        tone: 'neutral', title: hearing.state === 'hearing' ? 'COURT IN SESSION' : `COURT AT ${clockString(hearing.hearingAt)}`,
        lines: [`${this.nameOf(hearing.suspect)}: ${hearing.label}`, this.bridge.placeName('hall')],
      };
      return;
    }
    const el = S.office.election;
    if (el) {
      this.hud.law = {
        tone: 'neutral', title: `VOTE FOR THE SEAT · closes ${clockString(el.closesAt)}`,
        lines: [el.candidates.map((c) => (c === PLAYER ? 'You' : this.nameOf(c))).join('  vs  '), el.candidates.indexOf(PLAYER) >= 0 ? 'Win them over before the count' : 'Talk to the Chief to stand'],
      };
      return;
    }
    this.hud.law = null;
  }

  /** The player went down. True = the watch dragged them to the cell. */
  playerDown(): void {
    const sim = this.runtime.sim;
    this.duels.playerFell();
    sim.report({ type: sim.state.crime.level === 'hostile' ? 'playerCaught' : 'playerDown' });
    this.runtime.pump();
  }

  // ------------------------------------------------------------------ commands from the mouse panels

  /** A command from the mouse panels (the realm routes them to the town the player is in). */
  dispatch(cmd: SocietyCmd): void {
    switch (cmd.type) {
      case 'say':
      case 'follow':
      case 'private':
      case 'action':
        this.talk.command(cmd);
        break;
      case 'closeTalk':
        this.talk.close();
        break;
      case 'desk':
        this.desk.command(cmd.cmd);
        break;
      case 'closeDesk':
        this.desk.close();
        break;
    }
  }

  /** A mouse panel opened or closed: free or re-capture the pointer. */
  setMouse(): void {
    // Through the shared arbiter: the Inventory, a counter or the Forge may hold the pointer too.
    const panels = mousePanelsOf(this.ctx);
    panels.set('talk', this.talk.open);
    panels.set('desk', this.desk.open);
    this.hud.mouse = panels.any;
  }

  // ------------------------------------------------------------------ frame

  /** After `runtime.update`: let the society catch up with the clock and show what it did. */
  update(dt: number): void {
    this.frame++;
    const sim = this.runtime.sim, S = sim.state, bridge = this.bridge;
    if (!this.active) {
      // Not the player's town: its society runs on (the realm's bridge syncs it), unseen.
      bridge.drain();
      this.smashed.length = 0;
      return;
    }
    this.placeTimer -= dt;
    if (this.placeTimer <= 0) {
      this.placeTimer = 0.5;
      bridge.setPlayerPlace(this.playerPlace());
    }
    bridge.sync();
    this.worldDeeds(dt);

    // While the village votes, the ballots follow today's opinions (campaigning counts to the last minute).
    const el = S.office.election;
    this.ballotTimer -= dt;
    if (el && this.ballotTimer <= 0) {
      this.ballotTimer = 1;
      sim.castBallots(bridge.ballots(el));
    }

    this.present(bridge.drain());
    this.duels.update(dt);
    this.updateBubbles(dt);
    this.law();
  }

  /** After the job / dojo prompts: the talk prompt, the desk, the Ledger's second tab. */
  interact(dt: number): void {
    this.talk.update(dt);
    this.desk.update(dt);
    this.setMouse();

    const input = this.ctx.input;
    if (this.vhud.ledgerOpen) {
      // The realm owns the Ledger's tabs when there is one; alone, the village has its two.
      if (!this.deps.hud) {
        if (input.pressed('ArrowRight') || input.pressed('ArrowLeft')) {
          this.hud.ledgerTab = 1 - this.hud.ledgerTab;
          this.chronicleTimer = 0;
          this.ctx.audio.play('ui', 0.5, 1.1);
        }
        if (this.hud.ledgerTab === 1) {
          if (input.pressed('ArrowDown') || input.pressed('ArrowUp')) {
            this.filter = (this.filter + (input.pressed('ArrowDown') ? 1 : FILTERS.length - 1)) % FILTERS.length;
            this.chronicleTimer = 0;
          }
          this.chronicleTimer -= dt;
          if (this.chronicleTimer <= 0) {
            this.chronicleTimer = 1;
            this.hud.chronicle = buildChronicle(this.bridge, FILTERS[this.filter]);
          }
        }
      }
      if (input.pressed('KeyO') && this.desk.canOpen()) {
        this.vhud.ledgerOpen = false;
        this.desk.openDesk();
      }
    }
  }

  /** Minutes until the next dawn-ish hour (the cell's "sleep it off"). */
  minutesToRelease(): number {
    const S = this.runtime.sim.state, J = S.justice.player;
    return J.status === 'jailed' ? Math.max(0, J.until - S.minute) : 0;
  }

  // ------------------------------------------------------------------ debug (screenshots, tests)

  get debug() {
    return {
      bridge: () => this.bridge,
      talkTo: (vid: number) => this.talk.openWith(vid),
      openDesk: () => this.desk.openDesk(true),
      setTab: (tab: number, filter = 0) => {
        this.hud.ledgerTab = tab;
        this.filter = filter;
        this.chronicleTimer = 0;
      },
      stats: this.stats,
      witnesses: () => this.watching(),
      day: () => dayOf(this.runtime.sim.state.minute),
      minute: () => minuteOfDay(this.runtime.sim.state.minute),
      DAY,
    };
  }
}

const GASPS = ['Hey! Stop that!', 'What are you doing?!', 'That is not yours to break!', 'Guards! Vandal!'];
const GASPS_GRAVE = ['Heavens - the whole wall!', 'You will bring the roof down on us!', 'Guards! GUARDS!', 'Monster! That was our home!'];
const GASPS_ASSAULT = ['Leave them be!', 'Guards! A beating, here!', 'Have you lost your mind?!'];
const THANKS = ['Good as new. Thank you.', 'Now that is a neighbour.', 'You mend as well as you fight.'];

/** Furniture worth gossiping about, by tag or by prop kind. */
const PROP_NAMES: Record<string, string> = {
  magistrate_desk: "the Magistrate's desk",
  jail_bars: 'the Iron Cell Bars',
  notice_board: 'the Village Notice Board',
  'magistrate_desk@redstone': "the Magistrate's desk",
  'jail_bars@redstone': 'the cell bars',
  'notice_board@redstone': 'the notice board',
  spirit_crystal: 'the Spirit Crystal',
  imperial_throne: "the Elder's dragon seat",
  treasury_chest: 'the treasury chest',
  tavern_banquet_table: 'the banquet table',
  wine_jar_rack: 'the wine rack',
  bakery_bread_rack: 'the bread rack',
  steaming_hearth_pot: 'the hearth pot',
  blacksmith_anvil: 'the anvil',
  weapon_rack: 'the weapon rack',
  carved_bed: 'a bed',
  scroll_bookshelf: 'a shelf of scrolls',
};

const JOB_DEEDS: Record<string, string> = {
  farm: 'bringing in the harvest', chop: 'hauling timber', mine: 'hauling ore', repair: 'mending what was broken', patrol: 'walking the watch',
};

const BOND_LINES: Record<string, { you: string; them: string }> = {
  friends: { you: 'counts you a friend', them: 'are friends now' },
  rivals: { you: 'is your sworn rival', them: 'are sworn rivals' },
  lovers: { you: 'has given you their heart', them: 'are lovers' },
  wed: { you: 'is your spouse', them: 'are wed!' },
  peace: { you: 'has made peace with you', them: 'have made peace' },
  parted: { you: 'has parted from you', them: 'have parted' },
};

export type { Actor };
