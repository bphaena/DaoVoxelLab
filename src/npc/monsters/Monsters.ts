/**
 * Monsters — the living cave (plan §4.3) and the raid packs it sends at the village.
 *
 * The headless sim owns the census (`cave.chambers[].alive`), respawn timers, raids and loot rolls;
 * this file gives every counted monster a walking body, a pure brain (`brains.ts`), a voxel figure
 * and a place in the combat registry. Kills are reported back with `sim.monsterSlain`.
 *
 * Every tell carries the art's martial intent (`GOBLIN.art`, `SLINGER.art`, `GUARDIAN_ARTS`), and a
 * `Mob` keeps the art it has open (`openArt`): a technique that answers it cancels it (`cancelArt`).
 */
import * as THREE from 'three';
import type { CombatTarget, DamageInfo, GameContext } from '../../types';
import type { ChamberId, MonsterKind, PlaceId, SimEvent } from '../../sim';
import type { MartialIntent } from '../../sim/techniques/intents';
import { ArtWindow, type OpenArt } from '../../combat/counterMath';
import { NamePlate, TELL_HEAVY, TELL_NORMAL, clearTelegraph, telegraph } from '../../combat/gfx';
import { IMPACT, weightOf, type Outcome } from '../../combat/impact';
import { bareHit } from '../fightCraft';
import { GroundMarks } from '../GroundMarks';
import { BLOCK_POWER, leadTarget, solveBallisticArc } from '../../combat/combatMath';
import { NpcBody } from '../NpcBody';
import { isStandable, nearestStandable, type Cell } from '../Pathfinder';
import type { Actor, RaidHost, VillageRuntime } from '../VillageRuntime';
import { GUARD } from '../GuardBrain';
import type { Pickups } from '../Pickups';
import type { CaveManifest } from '../../voxel/CaveGenerator';
import {
  GOBLIN, GUARDIAN, GUARDIAN_ARTS, GoblinBrain, GuardianBrain, SLIME, SLINGER, SlimeBrain, SlingerBrain, createGuardianProgress, guardianEscape,
  guardianGoalY, guardianHide, guardianLanding, guardianLeapLift, guardianPounce, inSweep, stompHits, stompRadius, stompSpent,
  type GuardianEscapeInput, type GuardianIntent, type Sense,
} from './brains';
import { GoblinView, GuardianView, SlimeView, type MobView, type ViewState } from './MonsterViews';

const ACTIVE_RANGE = 80; // cave monsters beyond this from the player sleep (no AI, no draw)
const LEASH = 34; // a cave monster dragged this far from its post gives up and walks home
const RAID_FIGHT_RANGE = 9;
const RUNNER_FIGHT_RANGE = 1.7; // a runner only turns on what is right on top of it
const STONE_COLOR = 0xb8b0a0;
const ORB_COLOR = 0xa890ff;
const SLAM_COLOR = 0xff7a1a;
const SLAM_RING = TELL_HEAVY; // the danger edge: crimson, like every blow no shield stops
const SLAM_FILL = TELL_HEAVY; // the filling disc
const BOULDER = BLOCK_POWER.guardianBoulder;
const SLAM_HIT_STOP = 0.1;
const SHAKE_RANGE = 30; // a slam shakes the camera less the further off it lands

/** A boulder in the air, and where it comes down. */
interface Boulder {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  t: number;
  flight: number;
  gravity: number;
  radius: number;
  damage: number;
  to: THREE.Vector3;
  intent: MartialIntent;
}

/** One ring of a stomp ripple running along the floor. */
interface StompRing {
  x: number;
  y: number;
  z: number;
  age: number;
  damage: number;
  hit: boolean;
  intent: MartialIntent;
}

const NAMES: Record<MonsterKind, string> = {
  slime: 'Cave Slime', mini: 'Slimelet', goblin: 'Goblin Raider', slinger: 'Goblin Slinger', guardian: 'Stone Guardian',
};

type Foe = { kind: 'player' } | { kind: 'villager'; actor: Actor };

export class Mob implements CombatTarget {
  readonly position = new THREE.Vector3();
  readonly faction = 'monster' as const;
  hitRadius: number;
  alive = true;
  hp: number;
  readonly hpMax: number;
  readonly body: NpcBody;
  readonly view: MobView;
  readonly plate: NamePlate | null;
  readonly slime: SlimeBrain | null = null;
  readonly goblin: GoblinBrain | null = null;
  readonly slinger: SlingerBrain | null = null;
  readonly guardian: GuardianBrain | null = null;
  readonly vs: ViewState = {
    dt: 0, time: 0, speed: 0, squash: 0, telegraph: 0, telegraphKind: 'none', sinceStrike: 9, hitFlash: 0,
    exposed: false, stunned: false, phase: 1, charging: false, loot: false, orbs: 0,
  };
  /** Chamber it is counted in (null for raiders and split-off slimelets). */
  chamber: ChamberId | null = null;
  raid = false;
  /** Slingers on the camp ledge hold their perch. */
  perch = false;
  home: Cell;
  /** Raiders: 'advance' on the food, then 'flee' with (or without) a sack. */
  errand: 'none' | 'advance' | 'flee' = 'none';
  /** Raid role: a runner goes for the food and only fights what corners it. */
  runner = false;
  carry: { bread: number; grain: number } | null = null;
  escaped = false;
  aggro = 0;
  contactCd = 0;
  repath = 0;
  wander = 0;
  lastByPlayer = false;
  awake = false;
  // guardian charge
  chargeDir = new THREE.Vector3();
  charging = false;
  stall = 0;
  // guardian crater-leap: its own stall timer, and where the leap in progress comes down
  readonly escape = createGuardianProgress();
  leapTo: Cell | null = null;
  /** A crater-leap in flight: how far up and how far across it goes (`leapSpan` 0 = none to draw). */
  leapRise = 0;
  leapSpan = 0;
  /** The arm sweep's arc on the floor (a `GroundMarks` id; 0 = none). */
  sweepMark = 0;
  wasTelegraph = false;
  damageMult = 1;
  /** Has someone to fight, and it is the player (lock-on ranks these first). */
  hostile = false;
  /** Mid heavy attack (the Guardian always; a goblin through its wind-up): a light blow does not make it flinch. */
  committed = false;
  /** How the last blow was resolved (`resolveHit`): the reaction its weight earned. */
  outcome: Outcome | null = null;
  onDamaged: ((m: Mob, dealt: number, info?: DamageInfo) => void) | null = null;
  /** The art it is winding up or has just thrown (its step tracks it every frame; a slime never has one). */
  readonly art = new ArtWindow();
  /** How the art is knocked out of it (`Monsters.knockOut`). */
  onCancel: ((m: Mob, staggerSec: number) => void) | null = null;

  constructor(readonly id: number, readonly kind: MonsterKind, body: NpcBody, cell: Cell, phase: number) {
    this.body = body;
    this.home = cell;
    switch (kind) {
      case 'slime':
        this.hpMax = SLIME.hp;
        this.hitRadius = 0.75;
        this.slime = new SlimeBrain(phase);
        this.view = new SlimeView(false);
        break;
      case 'mini':
        this.hpMax = SLIME.miniHp;
        this.hitRadius = 0.5;
        this.slime = new SlimeBrain(phase);
        this.view = new SlimeView(true);
        break;
      case 'goblin':
        this.hpMax = GOBLIN.hp;
        this.hitRadius = 0.8;
        this.goblin = new GoblinBrain();
        this.view = new GoblinView(false);
        break;
      case 'slinger':
        this.hpMax = SLINGER.hp;
        this.hitRadius = 0.8;
        this.slinger = new SlingerBrain(phase);
        this.view = new GoblinView(true);
        break;
      default:
        this.hpMax = GUARDIAN.hp;
        this.hitRadius = 1.9;
        this.guardian = new GuardianBrain();
        this.view = new GuardianView();
        break;
    }
    this.hp = this.hpMax;
    this.plate = kind === 'mini' ? null : new NamePlate(NAMES[kind], kind === 'guardian' ? '#ff8a3a' : '#e05a4a');
    if (this.plate) {
      this.plate.sprite.position.y = this.view.plateY;
      this.view.root.add(this.plate.sprite);
    }
    body.placeAt(cell);
    this.syncPosition();
  }

  /** What a lock-on plate calls it, and its health as the plate shows it. */
  get label(): string {
    return NAMES[this.kind];
  }

  get maxHp(): number {
    return this.hpMax;
  }

  /** Which way a goblin faces (0 looks down -Z); a slime and the Guardian have no back to speak of. */
  get yaw(): number | undefined {
    return this.goblin || this.slinger ? this.body.yaw : undefined;
  }

  /** Off the ground (air juggle). The Stone Guardian is never sent up, and says nothing. */
  get airborne(): boolean | undefined {
    return this.kind === 'guardian' ? undefined : this.body.inAir;
  }

  get centerY(): number {
    return this.kind === 'guardian' ? 2.3 : this.kind === 'mini' ? 0.3 : this.kind === 'slime' ? 0.45 : 0.95;
  }

  syncPosition(): void {
    const p = this.body.position;
    this.position.set(p.x, p.y + this.centerY, p.z);
  }

  openArt(): OpenArt | null {
    return this.alive ? this.art.read() : null;
  }

  cancelArt(staggerSec: number): void {
    if (this.alive) this.onCancel?.(this, staggerSec);
  }

  takeDamage(amount: number, info?: DamageInfo): void {
    if (!this.alive || !(amount > 0)) return;
    // No gauge and no block: the blow lands whole and the body answers its weight. A light blow
    // makes it flinch (unless it is committed to a blow of its own), anything heavier makes it reel.
    // The Guardian's stone hide turns part of a light or a medium blow, unless its core is open.
    const hide = this.guardian ? guardianHide(info?.weight ?? weightOf(amount), this.guardian.open) : 1;
    const out = bareHit(amount * this.damageMult * hide, info, this.position, this.committed || this.kind === 'guardian', this.hp);
    this.outcome = out;
    const dealt = Math.max(1, Math.round(out.damage));
    this.hp = Math.max(0, this.hp - dealt);
    this.vs.hitFlash = 1;
    this.plate?.set(this.hp / this.hpMax);
    this.lastByPlayer = info?.source !== 'guard' && info?.source !== 'monster' && info?.source !== 'world';
    if (this.lastByPlayer) this.aggro = 8;
    // Struck by the player from beyond its arm: the Guardian keeps count (see `GuardianBrain.onPoked`).
    if (this.guardian && this.lastByPlayer && info?.from) this.guardian.onPoked(Math.hypot(info.from.x - this.position.x, info.from.z - this.position.z));
    const imp = info?.impulse;
    if (imp && this.kind !== 'guardian') {
      const k = this.kind === 'mini' ? 1.25 : 1;
      // A launch or a re-lift takes over the vertical speed (already capped under the ceiling).
      if (info?.air) {
        this.body.impulse(imp.x * k, 0, imp.z * k);
        this.body.launch(imp.y, info.air.hang);
      } else this.body.impulse(imp.x * k, Math.min(9, imp.y * k), imp.z * k);
    }
    if (out.react !== 'none') {
      this.goblin?.stagger(out.reactTime);
      this.slinger?.stagger(out.reactTime);
      // A goblin's wind-up went with it: the art is no longer open. (Nothing a blow does stops the Guardian's.)
      if (this.goblin || this.slinger) this.art.abort();
    }
    this.onDamaged?.(this, dealt, info);
  }
}

export class Monsters implements RaidHost {
  readonly mobs: Mob[] = [];
  private nextId = 1;
  private time = 0;
  private raidId = 0;
  private raidPlace: PlaceId = 'barn';
  private raidGoal: Cell | null = null;
  private inCave = false;
  private slamHintShown = false;
  private readonly mouth: Cell;
  private readonly sense: Sense = { dt: 0, hasTarget: false, dist: 0, dy: 0, visible: false, hpFrac: 1, onGround: true };
  private readonly escapeIn: GuardianEscapeInput = {
    dt: 0, state: 'dormant', hopping: false, x: 0, y: 0, z: 0, arena: { x: 0, y: 0, z: 0, radius: 0 }, seeking: false, unreachable: false, dist: 0,
  };
  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();
  private readonly v3 = new THREE.Vector3();
  private readonly ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private readonly disc: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
  /** Warning circles that last as long as the danger does: the sweep's arc, a boulder's landing, stomp rings. */
  private readonly marks: GroundMarks;
  private readonly boulders: Boulder[] = [];
  private readonly rings: StompRing[] = [];
  private readonly rockGeo = new THREE.BoxGeometry(1.5, 1.3, 1.5);
  private readonly rockMat = new THREE.MeshLambertMaterial({ color: 0x8d8994, emissive: 0x2c2a31 });
  /** The rock held overhead through the boulder wind-up. */
  private readonly held: THREE.Mesh;

  private readonly cave: CaveManifest;

  /** `cave`: the dungeon these monsters live in (the settlement's own; the home town's by default). */
  constructor(private readonly ctx: GameContext, private readonly runtime: VillageRuntime, private readonly pickups: Pickups, cave?: CaveManifest) {
    this.cave = cave ?? ctx.voxel.manifest.cave;
    const m = this.cave.mouth;
    this.mouth = nearestStandable(ctx.world, m.x, m.y, m.z + 2, 5) ?? { x: m.x, y: m.y, z: m.z + 2 };
    this.marks = new GroundMarks(ctx.scene, 8);
    this.held = new THREE.Mesh(this.rockGeo, this.rockMat);
    this.held.visible = false;
    ctx.scene.add(this.held);
    // The unblockable-slam warning: a crimson ring on the floor that fills as the fists come up.
    const mat = () => new THREE.MeshBasicMaterial({
      color: SLAM_COLOR, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
    });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 56), mat());
    this.disc = new THREE.Mesh(new THREE.CircleGeometry(1, 48), mat());
    this.ring.material.color.setHex(SLAM_RING);
    this.disc.material.color.setHex(SLAM_FILL);
    for (const o of [this.ring, this.disc]) {
      o.rotation.x = -Math.PI / 2;
      o.visible = false;
      o.renderOrder = 6;
      ctx.scene.add(o);
    }
    if (runtime.hydrated) this.syncChambers();
  }

  // ------------------------------------------------------------------ census

  /** Live raiders (for the guards). */
  raiders(): Mob[] {
    return this.mobs.filter((m) => m.raid && m.alive);
  }

  count(chamber: ChamberId): number {
    let n = 0;
    for (const m of this.mobs) if (m.alive && m.chamber === chamber) n++;
    return n;
  }

  /** Make the bodies in each chamber match the sim's census (start, respawn, new village). */
  syncChambers(): void {
    const cave = this.cave;
    for (const ch of this.runtime.sim.state.cave.chambers) {
      const def = cave.chambers.find((c) => c.id === ch.id);
      if (!def) continue;
      let have = this.count(ch.id);
      const ledge = ch.id === 'camp' ? this.ledgeCells(def.center, def.rx, def.rz) : [];
      for (let i = have; i < ch.alive; i++) {
        const slot = def.spawns[i % Math.max(1, def.spawns.length)] ?? def.center;
        let kind: MonsterKind = ch.id === 'grotto' ? 'slime' : ch.id === 'hall' ? 'guardian' : 'goblin';
        let cell: Cell = slot, perch = false;
        if (ch.id === 'camp' && i >= ch.total - 2) {
          kind = 'slinger';
          const l = ledge[i - (ch.total - 2)];
          if (l) (cell = l), (perch = true);
        }
        const m = this.spawn(kind, cell);
        m.chamber = ch.id;
        m.perch = perch;
        have++;
      }
    }
  }

  /** Two cells on the camp's raised north ledge (3 above the floor) with a view of the floor. */
  private ledgeCells(c: Cell, rx: number, rz: number): Cell[] {
    const out: Cell[] = [], world = this.ctx.world;
    const ok = (x: number, y: number, z: number) => world.isSolidAt(x + 0.5, y - 0.5, z + 0.5) && !world.isSolidAt(x + 0.5, y + 0.5, z + 0.5) && !world.isSolidAt(x + 0.5, y + 1.5, z + 0.5);
    for (let dz = -rz; dz <= 0 && out.length < 2; dz++) {
      for (const dx of [-4, 5, 0, -8, 8]) {
        if (out.length >= 2) break;
        const x = c.x + dx, z = c.z + dz;
        for (let y = c.y + 4; y >= c.y + 2; y--) {
          if (ok(x, y, z) && !out.some((o) => Math.abs(o.x - x) < 4)) {
            out.push({ x, y, z });
            break;
          }
        }
      }
    }
    return out;
  }

  private spawn(kind: MonsterKind, cell: Cell): Mob {
    const speed = kind === 'goblin' ? GOBLIN.speed : kind === 'slinger' ? SLINGER.speed : kind === 'guardian' ? GUARDIAN.speed : SLIME.hopSpeed;
    const body = new NpcBody(this.ctx.world, this.runtime.paths, { speed });
    body.airSteer = kind === 'slime' || kind === 'mini';
    // Raiders fight on torn-up ground: they hop out of craters and across gaps (NpcBody Rule C).
    body.agile = kind === 'goblin' || kind === 'slinger';
    const m = new Mob(this.nextId++, kind, body, cell, (this.nextId * 0.37) % 1);
    m.onDamaged = this.damaged;
    m.onCancel = this.knockOut;
    this.ctx.scene.add(m.view.root);
    m.view.root.visible = false;
    this.ctx.combat.registerTarget(m);
    this.mobs.push(m);
    return m;
  }

  private remove(m: Mob): void {
    m.alive = false;
    m.art.abort();
    m.onCancel = null;
    this.ctx.combat.unregisterTarget(m);
    this.ctx.scene.remove(m.view.root);
    m.view.dispose();
    m.body.setGoal(null);
    const i = this.mobs.indexOf(m);
    if (i >= 0) this.mobs.splice(i, 1);
  }

  /** The settlement lost its bodies (the player walked away): no monster stays in the scene. */
  clear(): void {
    for (const m of [...this.mobs]) this.remove(m);
    this.raidId = 0;
    this.ring.visible = this.disc.visible = false;
    this.clearHazards();
  }

  /** Boulders in the air, stomp rings and warning circles go with the fight they belonged to. */
  private clearHazards(): void {
    for (const b of this.boulders) b.mesh.removeFromParent();
    this.boulders.length = 0;
    this.rings.length = 0;
    this.marks.clear();
    this.held.visible = false;
  }

  /** New village / world reset: everything alive goes back to its post at full health. */
  reset(): void {
    for (const m of [...this.mobs]) this.remove(m);
    this.raidId = 0;
    this.ring.visible = this.disc.visible = false;
    this.clearHazards();
    this.syncChambers();
  }

  /** The player died: the cave forgets them (a fresh fight on the way back in). */
  playerDown(): void {
    for (const m of this.mobs) {
      if (m.raid) continue;
      m.aggro = 0;
      if (m.guardian) {
        m.guardian.reset();
        m.hp = m.hpMax;
        m.plate?.set(1);
        m.charging = false;
      }
      m.art.abort();
      m.body.setGoal(m.home, { arriveRadius: 1 });
    }
  }

  // ------------------------------------------------------------------ raids (RaidHost)

  start(e: Extract<SimEvent, { type: 'raidStarted' }>): boolean {
    this.clearRaid();
    this.raidId = e.id;
    this.raidPlace = e.target;
    const g = this.runtime.ground(e.x, e.z);
    this.raidGoal = nearestStandable(this.ctx.world, g.x, g.y, g.z, 6) ?? g;
    const total = e.goblins + e.slimes;
    for (let i = 0; i < total; i++) {
      const c = nearestStandable(this.ctx.world, this.mouth.x + (i % 3) - 1, this.mouth.y, this.mouth.z + Math.floor(i / 3) * 2, 4) ?? this.mouth;
      const m = this.spawn(i < e.goblins ? 'goblin' : 'slime', c);
      m.raid = true;
      m.errand = 'advance';
      m.awake = true;
      // Every other goblin is a runner: the pack's fighters tie the guards up while it grabs a sack.
      m.runner = i < e.goblins && i % 2 === 1;
    }
    return total > 0;
  }

  end(_e: Extract<SimEvent, { type: 'raidEnded' }>): void {
    this.clearRaid();
  }

  abandon(): number {
    const n = this.raiders().filter((m) => m.kind !== 'mini').length;
    this.clearRaid();
    return n;
  }

  private clearRaid(): void {
    for (const m of [...this.mobs]) if (m.raid) this.remove(m);
    this.raidId = 0;
    this.raidGoal = null;
  }

  // ------------------------------------------------------------------ damage / death

  private readonly damaged = (m: Mob, dealt: number, info?: DamageInfo): void => {
    const ctx = this.ctx;
    const p = this.v3.copy(m.position);
    p.x += (Math.random() - 0.5) * 0.7;
    p.y += m.hitRadius * 0.7 + Math.random() * 0.4;
    p.z += (Math.random() - 0.5) * 0.7;
    ctx.hud.spawnDamageNumber(p, dealt, { crit: !!info?.crit || m.damageMult > 1, color: m.damageMult > 1 ? '#ffd76a' : undefined });
    if (m.hp <= 0) this.die(m);
  };

  /**
   * A monster's art is answered (a Counter Clash): the wind-up is lost, so the cleaver never
   * lands, the stone never leaves the sling, and the Guardian's slam, sweep, volley, charge,
   * boulder, stomp or leap goes no further; its marks on the floor and its glyph go; and it
   * staggers (the Guardian reels, hide open, as after a parried sweep). A stone, an orb or a
   * boulder already in the air and a ring already running are no longer its to call back.
   */
  private readonly knockOut = (m: Mob, seconds: number): void => {
    m.art.abort();
    m.goblin?.stagger(seconds);
    m.slinger?.stagger(seconds);
    m.committed = m.wasTelegraph = false;
    m.vs.telegraph = 0;
    m.vs.telegraphKind = 'none';
    if (m.guardian) {
      m.guardian.interrupt(seconds);
      if (m.charging) {
        m.charging = false;
        m.body.impulse(-m.body.velocity.x, 0, -m.body.velocity.z);
      }
      this.marks.cancel(m.sweepMark);
      m.sweepMark = 0;
      this.ring.visible = this.disc.visible = this.held.visible = false;
    }
    clearTelegraph(m);
  };

  private die(m: Mob): void {
    const ctx = this.ctx, fx = ctx.voxel.fx, sim = this.runtime.sim;
    const at = m.position.clone();
    const byPlayer = m.lastByPlayer;
    const color = m.kind === 'guardian' ? 0x7fd8ff : m.slime ? 0x6fe8a0 : 0xa8c070;
    fx.flash(at, color, m.kind === 'guardian' ? 7 : 2.2, m.kind === 'guardian' ? 0.6 : 0.2);
    fx.burst({ position: at, color, count: m.kind === 'guardian' ? 60 : 16, speed: m.kind === 'guardian' ? 11 : 6, life: 0.6, size: 0.22, gravity: 1 });
    ctx.audio.play('hit', 0.7, m.kind === 'guardian' ? 0.5 : 0.8);
    if (m.carry) {
      sim.raidRecover(this.raidPlace, m.carry.bread, m.carry.grain);
      ctx.hud.toast(`STOLEN FOOD RECOVERED  +${m.carry.bread + m.carry.grain}`, '#9be29b');
      m.carry = null;
    }
    const loot = sim.monsterSlain({ kind: m.kind, chamber: m.chamber ?? undefined, raid: m.raid && m.kind !== 'mini', byPlayer });
    const feet = m.body.position;
    this.pickups.drop(feet, 'ore', loot.ore);
    this.pickups.drop(feet, 'shard', loot.shards);
    this.pickups.drop(feet, 'core', loot.cores);
    const kind = m.kind, raid = m.raid, cell = m.body.cell();
    if (kind === 'guardian') {
      fx.shockwave(at, 0x7fd8ff, 14, 0.8);
      ctx.player.addShake(0.8);
      ctx.game.hitStop = Math.max(ctx.game.hitStop, 0.25);
      ctx.audio.play('explosion', 0.9, 0.6);
      ctx.hud.toast('THE STONE GUARDIAN FALLS', '#ffd76a');
      this.ring.visible = this.disc.visible = false;
    }
    this.remove(m);
    if (kind === 'slime') {
      // It splits once: two slimelets tumble out of the puddle.
      for (let i = 0; i < 2; i++) {
        const s = this.spawn('mini', cell);
        s.raid = raid;
        s.errand = raid ? 'advance' : 'none';
        s.awake = true;
        s.aggro = 6;
        const a = Math.random() * Math.PI * 2;
        s.body.impulse(Math.cos(a) * 7, 6, Math.sin(a) * 7);
      }
    }
    this.runtime.pump();
  }

  // ------------------------------------------------------------------ update

  update(dt: number): void {
    const ctx = this.ctx, state = ctx.player.state, sim = this.runtime.sim;
    this.time += dt;

    // Tell the sim whether the player is underground (chambers never refill in front of them).
    const inside = this.playerInCave();
    if (inside !== this.inCave) {
      this.inCave = inside;
      sim.report({ type: 'playerInCave', inside });
    }

    let ringShown = false;
    const cam = ctx.camera.position;
    for (let i = this.mobs.length - 1; i >= 0; i--) {
      const m = this.mobs[i];
      if (!m || !m.alive) continue;
      const bp = m.body.position;
      const dPlayer = Math.hypot(bp.x - state.position.x, bp.z - state.position.z);
      const active = m.raid || dPlayer < ACTIVE_RANGE;
      if (!active) {
        if (m.awake) {
          m.awake = false;
          m.view.root.visible = false;
          m.body.setGoal(null);
          m.art.abort();
        }
        continue;
      }
      m.awake = true;
      m.aggro = Math.max(0, m.aggro - dt);
      m.contactCd = Math.max(0, m.contactCd - dt);
      m.repath -= dt;
      const vs = m.vs;
      vs.dt = dt;
      vs.time = this.time + m.id;
      vs.hitFlash = Math.max(0, vs.hitFlash - dt * 6);
      vs.sinceStrike += dt;
      vs.loot = !!m.carry;

      const foe = this.pickFoe(m, dPlayer);
      m.hostile = foe?.kind === 'player';
      if (m.slime) this.stepSlime(m, foe, dt);
      else if (m.goblin) this.stepGoblin(m, foe, dt);
      else if (m.slinger) this.stepSlinger(m, foe, dt);
      else if (m.guardian) ringShown = this.stepGuardian(m, foe, dt) || ringShown;
      if (!m.alive) continue;

      m.body.visible = dPlayer < 70;
      m.body.update(dt);
      m.body.drainEvents();
      if (m.body.position.y < 1.2) {
        // Fell out of the world (blasted floor over the void): back to its post.
        m.body.placeAt(m.raid ? this.mouth : m.home);
      }
      m.syncPosition();
      if (m.escaped) {
        this.remove(m);
        continue;
      }

      const rp = m.body.renderPosition;
      const root = m.view.root;
      root.visible = true;
      // A crater-leap out of a deep pit is drawn coming up out of the hole before it crosses the rim.
      let lift = 0;
      if (m.leapSpan > 0) {
        const to = m.body.position;
        if (m.body.hopping) lift = guardianLeapLift(m.leapRise, 1 - Math.hypot(rp.x - to.x, rp.z - to.z) / m.leapSpan);
        else m.leapSpan = 0;
      }
      root.position.set(rp.x, rp.y + lift, rp.z);
      root.rotation.y = m.body.yaw;
      vs.speed = m.body.walkSpeed;
      m.view.update(vs);
      if (m.plate) {
        const d = cam.distanceTo(m.position);
        m.plate.view(d);
        if (m.hp >= m.hpMax && d > 22 && m.kind !== 'guardian') m.plate.sprite.visible = false;
      }
    }
    if (!ringShown) this.ring.visible = this.disc.visible = false;
    if (this.boulders.length > 0) this.flyBoulders(dt);
    if (this.rings.length > 0) this.runRings(dt);
    this.marks.update(dt);
    this.separate();

    // The last raider is dead or gone: the raid is over.
    if (this.raidId > 0 && !this.mobs.some((m) => m.raid && m.alive)) {
      const id = this.raidId;
      this.raidId = 0;
      sim.report({ type: 'raidOver', id });
      this.runtime.pump();
    }
  }

  private playerInCave(): boolean {
    const p = this.ctx.player.state.position;
    for (const v of this.cave.darkVolumes) {
      const x = (p.x - v.cx) / v.rx, y = (p.y + 1 - v.cy) / v.ry, z = (p.z - v.cz) / v.rz;
      if (x * x + y * y + z * z <= 1) return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ perception

  private pickFoe(m: Mob, dPlayer: number): Foe | null {
    const state = this.ctx.player.state;
    const playerUp = state.hp > 0;
    if (!m.raid) {
      if (!playerUp) return null;
      // Leashed to its chamber: it will not be kited across the valley.
      const dh = Math.hypot(m.body.position.x - m.home.x, m.body.position.z - m.home.z);
      if (dh > LEASH && m.aggro <= 0) return null;
      const range = m.guardian ? GUARDIAN.wakeRange : m.slinger ? SLINGER.range : m.slime ? SLIME.aggro : GOBLIN.aggro;
      if (m.guardian && m.guardian.state !== 'dormant') return dPlayer < 46 ? { kind: 'player' } : null;
      if (dPlayer > range && m.aggro <= 0) return null;
      return { kind: 'player' };
    }
    // Raiders want the food; they only fight what gets in the way.
    if (m.errand === 'flee') return null;
    const reach = m.runner ? RUNNER_FIGHT_RANGE : RAID_FIGHT_RANGE;
    let best: Foe | null = null, bestD = reach;
    if (playerUp && (dPlayer < bestD || m.aggro > 0)) {
      best = { kind: 'player' };
      bestD = Math.min(dPlayer, bestD);
    }
    const S = this.runtime.sim.state;
    for (const a of this.runtime.actors) {
      const v = S.villagers[a.vid];
      if (v.role !== 'guard' || v.koMinutes > 0) continue;
      const d = Math.hypot(a.body.position.x - m.body.position.x, a.body.position.z - m.body.position.z);
      if (d < bestD) (bestD = d), (best = { kind: 'villager', actor: a });
    }
    return best;
  }

  private foeFeet(f: Foe): { x: number; y: number; z: number } {
    return f.kind === 'player' ? this.ctx.player.state.position : f.actor.body.position;
  }

  private fillSense(m: Mob, foe: Foe | null, dt: number, eye: number): Sense {
    const s = this.sense;
    s.dt = dt;
    s.hpFrac = m.hp / m.hpMax;
    s.onGround = m.body.onGround;
    s.hasTarget = !!foe;
    if (!foe) {
      s.dist = 999;
      s.dy = 0;
      s.visible = false;
      return s;
    }
    const t = this.foeFeet(foe), p = m.body.position;
    s.dist = Math.hypot(t.x - p.x, t.z - p.z);
    s.dy = t.y - p.y;
    s.visible = this.ctx.world.lineOfSight(p.x, p.y + eye, p.z, t.x, t.y + 1, t.z);
    return s;
  }

  /** Height of the first floor at or below `y` in this column (falls back to `y` over a void). */
  private floorUnder(x: number, y: number, z: number): number {
    const world = this.ctx.world;
    const top = Math.floor(y);
    for (let yy = top; yy > top - 8; yy--) if (world.isSolidAt(x, yy - 0.5, z) && !world.isSolidAt(x, yy + 0.5, z)) return yy;
    return y;
  }

  /** The floor height most of a circle of radius `r` runs over (median of eight rim samples). */
  private rimFloor(x: number, y: number, z: number, r: number): number {
    const hs = this.rimHeights;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      hs[i] = this.floorUnder(x + Math.cos(a) * r, y + 1.5, z + Math.sin(a) * r);
    }
    hs.sort();
    return hs[4];
  }
  private readonly rimHeights = new Float32Array(8);

  /** Walkers on the ground shoulder each other apart instead of standing inside one another. */
  private separate(): void {
    const mobs = this.mobs;
    for (let i = 0; i < mobs.length; i++) {
      const a = mobs[i];
      if (!a.alive || !a.awake || a.guardian || !a.body.onGround) continue;
      for (let j = i + 1; j < mobs.length; j++) {
        const b = mobs[j];
        if (!b.alive || !b.awake || b.guardian || !b.body.onGround) continue;
        const dx = b.body.position.x - a.body.position.x, dz = b.body.position.z - a.body.position.z;
        if (Math.abs(b.body.position.y - a.body.position.y) > 1.2) continue;
        const want = (a.hitRadius + b.hitRadius) * 0.95;
        const d2 = dx * dx + dz * dz;
        if (d2 >= want * want) continue;
        const d = Math.sqrt(d2);
        // Dead centre on each other: pick a side from the ids so it is stable.
        const nx = d > 1e-3 ? dx / d : Math.cos(a.id * 2.4), nz = d > 1e-3 ? dz / d : Math.sin(a.id * 2.4);
        const push = Math.min(1.2, (want - d) * 3);
        a.body.impulse(-nx * push, 0, -nz * push);
        b.body.impulse(nx * push, 0, nz * push);
      }
    }
  }

  private face(m: Mob, x: number, z: number): void {
    const dx = x - m.body.position.x, dz = z - m.body.position.z;
    if (dx * dx + dz * dz > 1e-4) m.body.yaw = Math.atan2(-dx, -dz);
  }

  /** Walk toward a point (re-pathing a few times a second, each mob on its own side of the target). */
  private goTo(m: Mob, x: number, y: number, z: number, arrive: number, spread = 0): void {
    if (m.repath > 0) return;
    m.repath = 0.45;
    const a = m.id * 2.4;
    const c = this.runtime.ground(x + Math.cos(a) * spread, z + Math.sin(a) * spread);
    // Prefer the level the target is actually on (a ledge, a roof) over the lowest ground.
    const near = nearestStandable(this.ctx.world, Math.round(x + Math.cos(a) * spread), Math.round(y), Math.round(z + Math.sin(a) * spread), 2) ?? c;
    m.body.setGoal(near, { arriveRadius: arrive });
  }

  /** A blow on whatever the mob is fighting. Returns true when it was GOLD-parried. */
  private hit(m: Mob, foe: Foe, damage: number, knock: number, weight: 'light' | 'medium' | 'heavy' = 'medium', intent?: MartialIntent): boolean {
    const from = m.position;
    if (foe.kind === 'player') {
      const r = this.ctx.combat.strikePlayer(damage, from, { knock, weight, intent });
      return r === 'parry';
    }
    const t = foe.actor.body.position;
    const dx = t.x - from.x, dz = t.z - from.z, d = Math.hypot(dx, dz) || 1;
    const isGuard = this.runtime.sim.state.villagers[foe.actor.vid].role === 'guard';
    this.runtime.hitVillager(foe.actor.vid, damage * (isGuard ? 100 / GUARD.hp : 1), 'monster', { x: (dx / d) * knock, y: 2.5, z: (dz / d) * knock });
    this.ctx.voxel.fx.burst({ position: this.v1.set(t.x, t.y + 1, t.z), color: 0xfff0c0, count: 5, speed: 4, life: 0.25, size: 0.14, gravity: 0.6 });
    return false;
  }

  /** Raid errand when nothing is in the way: reach the food, grab a sack, run for the cave. */
  private errand(m: Mob): void {
    const p = m.body.position;
    if (m.errand === 'advance' && this.raidGoal) {
      const g = this.raidGoal;
      if (Math.hypot(p.x - g.x - 0.5, p.z - g.z - 0.5) < 3.2) {
        if (m.kind !== 'mini') {
          const got = this.runtime.sim.raidSteal();
          if (got.bread + got.grain > 0) {
            m.carry = got;
            this.ctx.hud.toast(`RAIDERS STOLE ${got.bread + got.grain} FOOD — cut them down before the cave!`, '#ff9a5a');
          }
        }
        m.errand = 'flee';
        m.repath = 0;
        m.body.speedScale = m.carry ? 0.85 : 1;
      } else if (m.repath <= 0) {
        m.repath = 1.5;
        m.body.setGoal(g, { arriveRadius: 2.6 });
      }
    } else if (m.errand === 'flee') {
      if (Math.hypot(p.x - this.mouth.x - 0.5, p.z - this.mouth.z - 0.5) < 3) {
        m.escaped = true; // into the dark with whatever it carries
      } else if (m.repath <= 0) {
        m.repath = 1.5;
        m.body.setGoal(this.mouth, { arriveRadius: 2 });
      }
    }
  }

  private goHome(m: Mob): void {
    const p = m.body.position;
    if (Math.hypot(p.x - m.home.x - 0.5, p.z - m.home.z - 0.5) > 2.5) {
      if (m.repath <= 0) {
        m.repath = 2;
        m.body.setGoal(m.home, { arriveRadius: 1.2 });
      }
    }
  }

  // ------------------------------------------------------------------ slimes

  private stepSlime(m: Mob, foe: Foe | null, dt: number): void {
    const s = this.fillSense(m, foe, dt, 0.5);
    const it = m.slime!.step(s);
    m.vs.squash = it.squash;
    const body = m.body;
    // Jelly only travels while it is in the air.
    body.speedScale = body.onGround ? 0 : m.raid && !foe ? 1.7 : 1;
    if (foe) {
      const t = this.foeFeet(foe);
      this.face(m, t.x, t.z);
      if (it.hop) {
        body.setGoal(nearestStandable(this.ctx.world, Math.round(t.x), Math.round(t.y), Math.round(t.z), 3) ?? this.runtime.ground(t.x, t.z), { arriveRadius: 0.5 });
        const lunge = s.dist < 6 && s.visible;
        const dx = t.x - body.position.x, dz = t.z - body.position.z, d = Math.hypot(dx, dz) || 1;
        // A real leap at the target: up and (through knock) forward.
        body.impulse(lunge ? (dx / d) * 9 : 0, lunge ? SLIME.hopLift : SLIME.hopLift * 0.85, lunge ? (dz / d) * 9 : 0);
      }
      const mini = m.kind === 'mini';
      if (m.contactCd <= 0 && s.dist < (mini ? 0.9 : 1.2) && Math.abs(s.dy) < 1.4) {
        m.contactCd = 1;
        this.hit(m, foe, mini ? SLIME.miniContactDamage : SLIME.contactDamage, 4);
        m.vs.sinceStrike = 0;
      }
      return;
    }
    if (m.raid) this.errand(m);
    if (it.hop) {
      body.impulse(0, SLIME.hopLift * 0.8, 0);
      if (!m.raid) {
        // Idle: wander a few cells around its puddle.
        const a = Math.random() * Math.PI * 2, r = 1.5 + Math.random() * 3;
        const c = nearestStandable(this.ctx.world, Math.round(m.home.x + Math.cos(a) * r), m.home.y, Math.round(m.home.z + Math.sin(a) * r), 2);
        if (c) body.setGoal(c, { arriveRadius: 0.5 });
      }
    }
  }

  // ------------------------------------------------------------------ goblins

  private stepGoblin(m: Mob, foe: Foe | null, dt: number): void {
    const s = this.fillSense(m, foe, dt, 1.3);
    const it = m.goblin!.step(s);
    const body = m.body;
    m.vs.telegraph = it.telegraph;
    m.vs.telegraphKind = it.telegraph > 0 ? 'strike' : 'none';
    m.vs.stunned = m.goblin!.state === 'stagger';
    m.committed = m.goblin!.committed;
    // The cleaver is open from the first frame of its tell; a guard it is raised at cannot answer it.
    m.art.track(it.telegraph > 0 ? GOBLIN.art : null, dt, foe?.kind === 'player');
    // White-gold at the cleaver: it can be blocked and parried.
    if (it.telegraph > 0 && !m.wasTelegraph) {
      const bp = body.position;
      telegraph(this.ctx, this.v1.set(bp.x - Math.sin(body.yaw) * 0.5, bp.y + 1.7, bp.z - Math.cos(body.yaw) * 0.5), 'normal', { intent: GOBLIN.art, by: m });
    }
    m.wasTelegraph = it.telegraph > 0;
    // A runner that has not reached the food yet is committed: it does not break for the cave.
    const committed = m.runner && m.errand === 'advance';
    if (it.move === 'flee' && !committed) {
      body.speedScale = 1.1;
      if (m.raid) {
        m.errand = 'flee';
        this.errand(m);
      } else this.goHome(m);
      return;
    }
    if (!foe || (committed && it.move === 'flee')) {
      body.speedScale = m.carry ? 0.9 : m.runner ? 1.3 : 1;
      if (m.raid) this.errand(m);
      else this.goHome(m);
      return;
    }
    body.speedScale = 1;
    const t = this.foeFeet(foe);
    if (it.move === 'chase') this.goTo(m, t.x, t.y, t.z, 1.4, 0.9);
    else {
      body.setGoal(null);
      this.face(m, t.x, t.z);
    }
    if (it.strike) {
      m.vs.sinceStrike = 0;
      this.ctx.audio.play('slash', 0.4, 0.7);
      // The cleaver only bites if the target is still in front of it.
      if (s.dist <= GOBLIN.reach + 0.5 && Math.abs(s.dy) < 2.2) {
        if (this.hit(m, foe, GOBLIN.damage, 5, 'medium', GOBLIN.art)) {
          m.goblin!.stagger(IMPACT.parryStagger);
          m.art.abort();
          const dx = body.position.x - t.x, dz = body.position.z - t.z, d = Math.hypot(dx, dz) || 1;
          body.impulse((dx / d) * 7, 3, (dz / d) * 7);
        }
      }
    }
  }

  private stepSlinger(m: Mob, foe: Foe | null, dt: number): void {
    const s = this.fillSense(m, foe, dt, 1.4);
    const it = m.slinger!.step(s);
    const body = m.body;
    m.vs.telegraph = it.telegraph;
    m.vs.telegraphKind = it.telegraph > 0 ? 'strike' : 'none';
    m.vs.stunned = m.slinger!.state === 'stagger';
    m.committed = m.slinger!.committed;
    m.art.track(it.telegraph > 0 ? SLINGER.art : null, dt, foe?.kind === 'player');
    if (it.telegraph > 0 && !m.wasTelegraph) {
      const bp = body.position;
      telegraph(this.ctx, this.v1.set(bp.x - Math.sin(body.yaw) * 0.5, bp.y + 1.7, bp.z - Math.cos(body.yaw) * 0.5), 'normal', { intent: SLINGER.art, by: m });
    }
    m.wasTelegraph = it.telegraph > 0;
    if (!foe) {
      this.goHome(m);
      return;
    }
    const t = this.foeFeet(foe), p = body.position;
    if (it.move === 'flee') this.goHome(m);
    else if (m.perch || it.move === 'none') {
      body.setGoal(null);
      this.face(m, t.x, t.z);
    } else if (it.move === 'approach') this.goTo(m, t.x, t.y, t.z, 8);
    else if (m.repath <= 0) {
      // Back off, keeping the band.
      m.repath = 0.6;
      const d = Math.hypot(p.x - t.x, p.z - t.z) || 1;
      const c = this.runtime.ground(p.x + ((p.x - t.x) / d) * 5, p.z + ((p.z - t.z) / d) * 5);
      if (Math.abs(c.y - p.y) < 3) body.setGoal(c, { arriveRadius: 1 });
    }
    if (it.throwStone) {
      m.vs.sinceStrike = 0;
      const from = this.v1.set(p.x, p.y + 1.6, p.z);
      const vel = this.ctx.player.state.velocity;
      const flight = Math.max(0.45, Math.min(1.5, s.dist / 19));
      const to = this.v2.set(t.x + vel.x * flight * 0.6, t.y + 1, t.z + vel.z * flight * 0.6);
      const v = solveBallisticArc(from, to, 16, flight, this.v3);
      this.ctx.combat.spawnProjectile({
        kind: 'orb', team: 'enemy', source: m, position: from, velocity: v, gravity: 16, radius: 0.28,
        damage: SLINGER.damage, craterRadius: 0, color: STONE_COLOR, life: 4, reflectDamage: SLINGER.reflectDamage,
      });
      this.ctx.audio.play('rocketFire', 0.25, 1.7);
    }
  }

  // ------------------------------------------------------------------ Stone Guardian

  /** Returns true while the slam ring is on the floor. */
  private stepGuardian(m: Mob, foe: Foe | null, dt: number): boolean {
    const ctx = this.ctx, brain = m.guardian!, body = m.body, p = body.position;
    const s = this.fillSense(m, foe, dt, 3);
    if (!foe && brain.state !== 'dormant') {
      // Nobody left to fight: it settles back onto its dais and mends.
      brain.reset();
      m.art.abort();
      m.hp = m.hpMax;
      m.plate?.set(1);
      m.charging = false;
    }
    const it = brain.step(s);
    // Its art is open from the first frame of the tell, through a volley or a leap, and (the
    // charge) to the end of the run.
    m.art.track(it.telegraph !== 'none' ? GUARDIAN_ARTS[it.telegraph] : it.move === 'charge' ? GUARDIAN_ARTS.charge : null, dt, foe?.kind === 'player');
    const vs = m.vs;
    vs.telegraphKind = it.telegraph;
    vs.telegraph = it.telegraphFrac;
    vs.exposed = it.exposed;
    vs.charging = m.charging;
    vs.stunned = it.stunned;
    vs.phase = it.phase;
    vs.orbs = it.telegraph === 'orbs' ? brain.volley : brain.state === 'volley' ? Math.max(0, brain.volley - 1) : 0;
    m.damageMult = it.damageMult;
    if (it.telegraph !== 'none' && !m.wasTelegraph) {
      // One language for every wind-up: crimson for what no shield stops, white-gold for the rest.
      // (The slam and the leap paint their own crimson ring; the others get theirs in `guardianCraft`.)
      const intent = GUARDIAN_ARTS[it.telegraph];
      if (it.heavy) telegraph(ctx, this.v1.set(p.x, p.y + 0.3, p.z), 'heavy', { radius: it.telegraph === 'slam' ? GUARDIAN.slamRadius : 3, duration: 0.4, intent, by: m });
      else telegraph(ctx, this.v1.set(p.x - Math.sin(body.yaw) * 1.6, p.y + (it.telegraph === 'orbs' ? 4.6 : 2.6), p.z - Math.cos(body.yaw) * 1.6), 'normal', { intent, by: m });
      if (it.telegraph === 'slam' && !this.slamHintShown) {
        this.slamHintShown = true;
        ctx.hud.toast('CRIMSON RING: no shield stops it. Get out of it!', '#ff6a6a');
      }
    }
    const began = it.telegraph !== 'none' && !m.wasTelegraph;
    m.wasTelegraph = it.telegraph !== 'none';
    if (!foe) {
      this.goHome(m);
      return false;
    }
    const t = this.foeFeet(foe);

    // ---- movement
    if (it.move === 'charge') {
      if (!m.charging) {
        m.charging = true;
        m.stall = 0;
        m.chargeDir.set(t.x - p.x, 0, t.z - p.z);
        if (m.chargeDir.lengthSq() < 1e-4) m.chargeDir.set(0, 0, 1);
        m.chargeDir.normalize();
        body.setGoal(null);
        ctx.audio.play('dash', 0.8, 0.5);
      }
      const d = m.chargeDir;
      body.yaw = Math.atan2(-d.x, -d.z);
      // Rubble and embers kicked up behind it: the charge reads from across the hall.
      this.v1.set(p.x - d.x * 1.2, p.y + 0.3, p.z - d.z * 1.2);
      ctx.voxel.fx.burst({ position: this.v1, color: 0x8a8690, count: 3, speed: 3.5, life: 0.6, size: 0.34, gravity: 0.25, glow: false });
      this.v1.y = p.y + 1.6;
      ctx.voxel.fx.burst({ position: this.v1, color: brain.phase === 2 ? 0xff5a2a : 0x7fd8ff, count: 2, speed: 2, life: 0.45, size: 0.2, gravity: 0 });
      // Keep it at charge speed (the body's own friction bleeds knock-back away each frame).
      body.impulse(d.x * GUARDIAN.chargeSpeed - body.velocity.x, 0, d.z * GUARDIAN.chargeSpeed - body.velocity.z);
      let impact = false;
      // A wall in the way is carved open, and the Guardian is left reeling in the hole.
      for (const h of [1.5, 2.6, 3.6]) {
        if (ctx.world.isSolidAt(p.x + d.x * 1.7, p.y + h, p.z + d.z * 1.7)) {
          const at = this.v1.set(p.x + d.x * 2.2, p.y + 2, p.z + d.z * 2.2);
          const removed = ctx.voxel.explode(at, BLOCK_POWER.guardianCharge.radius, { color: 0x9a96a0, debrisForce: 13, power: BLOCK_POWER.guardianCharge.power }).length;
          ctx.events.emit('explosion', { position: at.clone(), radius: BLOCK_POWER.guardianCharge.radius, removed, source: 'enemy' });
          ctx.voxel.fx.shockwave(at, 0xd8d0c8, 6, 0.4);
          ctx.audio.play('explosion', 0.7, 0.7);
          ctx.player.addShake(0.45);
          impact = true;
          break;
        }
      }
      m.stall = body.walkSpeed < 3 ? m.stall + dt : 0;
      if (m.stall > 0.3) impact = true;
      if (s.dist < 2.4 && Math.abs(s.dy) < 3.5) {
        const r = ctx.combat.strikePlayer(GUARDIAN.chargeDamage, m.position, { knock: 13, intent: GUARDIAN_ARTS.charge });
        if (r !== 'miss') impact = true;
      }
      if (impact) {
        brain.onChargeImpact();
        m.charging = false;
        body.impulse(-body.velocity.x, 0, -body.velocity.z);
      }
    } else {
      if (m.charging) {
        m.charging = false;
        body.impulse(-body.velocity.x, 0, -body.velocity.z);
      }
      // Aim at the arena floor under the foe, not at its own level: from the bottom of a crater
      // its own level is the crater.
      if (it.move === 'approach') this.goTo(m, t.x, guardianGoalY(p.x, p.y, p.z, this.cave.arena), t.z, 3.2);
      else {
        body.setGoal(null);
        if (!it.stunned && !it.exposed && it.telegraph !== 'slam' && it.telegraph !== 'stomp' && brain.state !== 'sweepRecover') this.face(m, t.x, t.z);
      }
    }
    this.guardianCraft(m, s, it, foe, t, began);
    // A route answer only counts for the approach it was asked for.
    if (it.move !== 'approach') body.planState = 'none';
    const leapRing = this.stepGuardianLeap(m, s, it, t);

    // ---- crystal orb volley (parryable: reflect the whole volley to crack the core open)
    if (it.orb) {
      const a = (it.orb.index / Math.max(1, it.orb.of)) * Math.PI * 2 + this.time * 2.2;
      const from = this.v1.set(p.x + Math.cos(a) * 1.9, p.y + 4.6, p.z + Math.sin(a) * 1.9);
      const aim = leadTarget(from, this.v2.set(t.x, t.y + 1, t.z), ctx.player.state.velocity, it.orb.speed, 0.5, 0.9, this.v3);
      const vel = aim.sub(from).normalize().multiplyScalar(it.orb.speed);
      ctx.combat.spawnProjectile({
        kind: 'orb', team: 'enemy', source: m, position: from, velocity: vel, radius: 0.42, damage: it.orb.damage,
        craterRadius: 0, color: ORB_COLOR, life: 5, reflectDamage: it.orb.reflectDamage, onReflect: () => brain.onOrbReflected(),
      });
      ctx.audio.play('fireball', 0.45, 1.5);
    }

    // ---- the unblockable slam
    let ring = leapRing;
    if (it.telegraph === 'slam' && !leapRing) {
      ring = true;
      // Painted on the floor the ring actually crosses (the Guardian may be up on its dais, and a
      // ring at its own feet would hang in the air over everyone standing below).
      const y = this.rimFloor(p.x, p.y, p.z, GUARDIAN.slamRadius * 0.95) + 0.12;
      const pulse = 0.65 + 0.35 * Math.sin(this.time * 22);
      this.ring.visible = this.disc.visible = true;
      this.ring.position.set(p.x, y, p.z);
      this.ring.scale.setScalar(GUARDIAN.slamRadius);
      this.ring.material.opacity = 0.7 + 0.3 * pulse;
      this.disc.position.set(p.x, y - 0.03, p.z);
      this.disc.scale.setScalar(Math.max(0.05, GUARDIAN.slamRadius * it.telegraphFrac));
      this.disc.material.opacity = 0.1 + 0.2 * it.telegraphFrac;
    }
    if (it.slam) {
      vs.sinceStrike = 0;
      // Shallow craters where the two fists land, in front of it — never under its own feet (it
      // would dig itself into a pit). Each blast is centred above the floor: a voxel deep, no more.
      const fx0 = -Math.sin(body.yaw), fz0 = -Math.cos(body.yaw);
      const at = this.v1.set(p.x, p.y + 0.9, p.z);
      let removed = 0;
      for (const side of [-1, 1]) {
        at.set(p.x + fx0 * 2.5 - fz0 * 1.5 * side, 0, p.z + fz0 * 2.5 + fx0 * 1.5 * side);
        at.y = this.floorUnder(at.x, p.y + 1.5, at.z) + 1.05;
        removed += ctx.voxel.explode(at, it.slam.crater, { color: SLAM_COLOR, debrisForce: 10, power: BLOCK_POWER.guardianSlam.power }).length;
        ctx.voxel.fx.burst({ position: at, color: 0x8a8690, count: 16, speed: 6, life: 0.7, size: 0.3, gravity: 0.5, glow: false });
      }
      at.set(p.x + fx0 * 2.5, p.y + 0.9, p.z + fz0 * 2.5);
      ctx.events.emit('explosion', { position: at.clone(), radius: it.slam.crater, removed, source: 'enemy' });
      ctx.voxel.fx.shockwave(this.v2.set(p.x, p.y + 0.3, p.z), SLAM_COLOR, it.slam.radius + 1, 0.45);
      ctx.voxel.fx.shockwave(this.v2, 0xffd76a, it.slam.radius * 0.6, 0.3);
      ctx.voxel.fx.flash(at, SLAM_COLOR, 6, 0.3);
      ctx.audio.play('explosion', 0.9, 0.55);
      // The whole hall feels it: a beat of hit-stop, and a shake that fades with distance.
      ctx.game.hitStop = Math.max(ctx.game.hitStop, SLAM_HIT_STOP * ctx.tuning.hitStopScale);
      ctx.player.addShake(0.25 + 0.65 * Math.max(0, 1 - s.dist / SHAKE_RANGE));
      // Out of the ring or well above the floor = safe. A shield does nothing.
      if (s.dist <= it.slam.radius && s.dy < 3.2 && s.dy > -3) {
        ctx.combat.strikePlayer(it.slam.damage, m.position, { unblockable: true, knock: 11, intent: GUARDIAN_ARTS.slam });
      }
    }
    return ring;
  }

  /**
   * The Guardian's three newer attacks. The arm sweep is a normal blow (white-gold: block it, or
   * Perfect Parry it to stagger the Guardian); the boulder and the stomp ripple are heavies
   * (crimson: get out of the circle, jump the ring).
   */
  private guardianCraft(m: Mob, s: Sense, it: GuardianIntent, foe: Foe, t: { x: number; y: number; z: number }, starting: boolean): void {
    const ctx = this.ctx, brain = m.guardian!, body = m.body, p = body.position, vs = m.vs, fx = ctx.voxel.fx;
    // ---- arm sweep
    if (it.telegraph === 'sweep') {
      // The arc it will cover, painted white-gold on the floor for the whole wind-up; it turns with the Guardian.
      const y = this.floorUnder(p.x, p.y + 1.5, p.z);
      if (starting || m.sweepMark === 0) {
        m.sweepMark = this.marks.add({
          x: p.x, y, z: p.z, radius: GUARDIAN.sweepReach, seconds: GUARDIAN.sweepTelegraph * (1 - it.telegraphFrac), color: TELL_NORMAL, mode: 'fuse',
          arc: (GUARDIAN.sweepArcDeg * Math.PI) / 180, yaw: body.yaw,
        });
      } else this.marks.place(m.sweepMark, p.x, y, p.z, body.yaw);
    } else if (m.sweepMark !== 0) {
      this.marks.cancel(m.sweepMark);
      m.sweepMark = 0;
    }
    if (it.sweep) {
      vs.sinceStrike = 0;
      vs.struck = 'sweep';
      ctx.audio.play('slash', 0.8, 0.45);
      const fxx = -Math.sin(body.yaw), fzz = -Math.cos(body.yaw);
      fx.burst({ position: this.v1.set(p.x + fxx * 3, p.y + 0.4, p.z + fzz * 3), color: 0x8a8690, count: 14, speed: 6, life: 0.5, size: 0.3, gravity: 0.4, glow: false });
      if (inSweep(p.x, p.z, body.yaw, t.x, t.z, it.sweep.reach, it.sweep.arcDeg) && Math.abs(s.dy) < 3.2) {
        if (this.hit(m, foe, it.sweep.damage, it.sweep.knock, 'heavy', GUARDIAN_ARTS.sweep)) {
          // Perfect Parry: the arm is thrown back and the Guardian reels.
          brain.onSweepParried();
          fx.flash(this.v1.set(p.x + fxx * 1.8, p.y + 2.4, p.z + fzz * 1.8), TELL_NORMAL, 3, 0.2);
          ctx.player.addShake(0.3);
        }
      }
    }
    // ---- boulder toss
    this.held.visible = it.telegraph === 'boulder';
    if (this.held.visible) {
      if (starting) fx.burst({ position: this.v1.set(p.x - Math.sin(body.yaw) * 1.6, p.y + 0.3, p.z - Math.cos(body.yaw) * 1.6), color: 0x8a8690, count: 18, speed: 5, life: 0.7, size: 0.32, gravity: 0.5, glow: false });
      // Torn out of the floor and hauled up over its head.
      const k = Math.min(1, it.telegraphFrac * 1.4);
      this.held.position.set(p.x - Math.sin(body.yaw) * (1.6 - 1.2 * k), p.y + 0.6 + 4.9 * k, p.z - Math.cos(body.yaw) * (1.6 - 1.2 * k));
      this.held.rotation.set(this.time * 1.3, this.time * 0.9, 0);
    }
    if (it.boulder) {
      vs.sinceStrike = 0;
      vs.struck = 'boulder';
      const from = this.v1.set(p.x, p.y + 5.5, p.z);
      const to = new THREE.Vector3(t.x, this.floorUnder(t.x, t.y + 1.5, t.z), t.z);
      const vel = solveBallisticArc(from, to, it.boulder.gravity, it.boulder.flight, new THREE.Vector3());
      const mesh = new THREE.Mesh(this.rockGeo, this.rockMat);
      mesh.position.copy(from);
      ctx.scene.add(mesh);
      this.boulders.push({ mesh, vel, t: 0, flight: it.boulder.flight, gravity: it.boulder.gravity, radius: it.boulder.radius, damage: it.boulder.damage, to, intent: GUARDIAN_ARTS.boulder });
      // Where it comes down: a crimson circle that fills for exactly the time the boulder is in the air.
      this.marks.add({ x: to.x, y: to.y, z: to.z, radius: it.boulder.radius, seconds: it.boulder.flight, color: TELL_HEAVY, mode: 'fuse' });
      ctx.audio.play('rocketFire', 0.6, 0.5);
    }
    // ---- stomp ripple
    if (it.stomp) {
      vs.sinceStrike = 0;
      vs.struck = 'stomp';
      const y = this.rimFloor(p.x, p.y, p.z, 4);
      this.rings.push({ x: p.x, y, z: p.z, age: 0, damage: it.stomp.damage, hit: false, intent: GUARDIAN_ARTS.stomp });
      this.marks.add({
        x: p.x, y, z: p.z, from: GUARDIAN.stompFrom, radius: GUARDIAN.stompReach, width: GUARDIAN.stompWidth,
        seconds: (GUARDIAN.stompReach - GUARDIAN.stompFrom) / GUARDIAN.stompSpeed, color: TELL_HEAVY, mode: 'ripple',
      });
      fx.burst({ position: this.v1.set(p.x, y + 0.3, p.z), color: 0x8a8690, count: 16, speed: 7, life: 0.5, size: 0.3, gravity: 0.5, glow: false });
      ctx.audio.play('land', 0.9, 0.5);
      ctx.player.addShake(0.12 + 0.3 * Math.max(0, 1 - s.dist / SHAKE_RANGE));
    }
    if (it.slam) vs.struck = 'slam';
  }

  /** Boulders in the air: each lands where its circle was painted, when the circle is full. */
  private flyBoulders(dt: number): void {
    const ctx = this.ctx, state = ctx.player.state, pp = state.position;
    for (let i = this.boulders.length - 1; i >= 0; i--) {
      const b = this.boulders[i], pos = b.mesh.position;
      b.t += dt;
      b.vel.y -= b.gravity * dt;
      pos.addScaledVector(b.vel, dt);
      b.mesh.rotation.x += dt * 5;
      b.mesh.rotation.z += dt * 3;
      if (b.t < b.flight) continue;
      b.mesh.removeFromParent();
      this.boulders.splice(i, 1);
      // It breaks on the floor: a shallow scar, a voxel deep (the blast is centred above the floor).
      const at = this.v1.set(b.to.x, b.to.y + BOULDER.radius - 1.15, b.to.z);
      const removed = ctx.voxel.explode(at, BOULDER.radius, { power: BOULDER.power }).length;
      ctx.events.emit('explosion', { position: at.clone(), radius: BOULDER.radius, removed, source: 'enemy' });
      ctx.voxel.fx.shockwave(this.v2.set(b.to.x, b.to.y + 0.3, b.to.z), TELL_HEAVY, b.radius, 0.3);
      ctx.voxel.fx.burst({ position: at, color: 0x8a8690, count: 22, speed: 7, life: 0.7, size: 0.32, gravity: 0.5, glow: false });
      ctx.audio.play('explosion', 0.7, 0.8);
      const d = Math.hypot(pp.x - b.to.x, pp.z - b.to.z);
      ctx.player.addShake(0.15 + 0.45 * Math.max(0, 1 - d / SHAKE_RANGE));
      // Out of the circle = safe. A shield does nothing.
      if (state.hp > 0 && d <= b.radius && Math.abs(pp.y - b.to.y) < 3) {
        ctx.combat.strikePlayer(b.damage, at, { unblockable: true, knock: 8, weight: 'heavy', intent: b.intent });
      }
    }
  }

  /** Stomp rings run outward along the floor. Each catches the player once: jump it, or stand in the gap. */
  private runRings(dt: number): void {
    const ctx = this.ctx, state = ctx.player.state, pp = state.position;
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.age += dt;
      if (stompSpent(r.age)) {
        this.rings.splice(i, 1);
        continue;
      }
      if (r.hit || state.hp <= 0 || !stompHits(r.age, pp.x, pp.z, r.x, r.z, pp.y - r.y)) continue;
      r.hit = true;
      ctx.voxel.fx.flash(this.v1.set(pp.x, r.y + 0.4, pp.z), TELL_HEAVY, 1.6, 0.15);
      // The blow comes from the ring's centre, so it throws the player outward with the wave.
      this.v2.set(r.x, r.y + 0.5, r.z);
      if (stompRadius(r.age) < 0.5) this.v2.x += 0.01;
      ctx.combat.strikePlayer(r.damage, this.v2, { unblockable: true, knock: 5, lift: 4, weight: 'heavy', intent: r.intent });
    }
  }

  /** Is a point inside the Guardian's Hall: over its floor ellipse, between pit depth and the vault? */
  private inHall(x: number, y: number, z: number): boolean {
    const hall = this.cave.chambers.find((c) => c.id === 'hall');
    if (!hall) return false;
    const c = hall.center, ex = (x - c.x) / hall.rx, ez = (z - c.z) / hall.rz;
    return ex * ex + ez * ez <= 1 && y > c.y - 8 && y < c.y + hall.height;
  }

  /**
   * Crater-leap: how the Guardian gets out of a rocket crater in its own arena. It cannot climb,
   * so when `guardianEscape` finds it pitted, cut off or stalled it paints the slam ring where it
   * will come down, leaps there, and lands with an unblockable shockwave. The landing removes no
   * voxels (tests/cave.test.ts scans this method): it must not dig itself straight back in.
   * Returns true while that ring is on the floor.
   */
  private stepGuardianLeap(m: Mob, s: Sense, it: GuardianIntent, t: { x: number; y: number; z: number }): boolean {
    const ctx = this.ctx, brain = m.guardian!, body = m.body, p = body.position;
    const arena = this.cave.arena;
    const e = this.escapeIn;
    e.dt = s.dt;
    e.state = brain.state;
    e.hopping = body.hopping;
    e.x = p.x;
    e.y = p.y;
    e.z = p.z;
    e.arena = arena;
    // A leap back into the arena only helps while the fight is still in the hall.
    e.seeking = it.move === 'approach' && body.state !== 'idle' && this.inHall(t.x, t.y, t.z);
    e.unreachable = body.planState === 'unreachable';
    e.dist = s.dist;
    if (guardianEscape(e, m.escape) === 'leap' && brain.beginLeap()) {
      const world = ctx.world;
      m.leapTo = guardianLanding(arena, p, t, (x, y, z) => isStandable(world, x, y, z)) ?? m.home;
      body.setGoal(null);
      this.face(m, m.leapTo.x + 0.5, m.leapTo.z + 0.5);
    }
    // A pounce (poked from out of reach once too often): it comes down beside its target.
    if (it.pounce) {
      const world = ctx.world;
      m.leapTo = guardianPounce(p, t, (x, y, z) => isStandable(world, x, y, z)) ?? body.cell();
      body.setGoal(null);
      this.face(m, m.leapTo.x + 0.5, m.leapTo.z + 0.5);
    }
    const to = m.leapTo;
    if (!to) return false;
    if (it.leap) {
      const fromX = p.x, fromY = p.y, fromZ = p.z;
      body.planState = 'none';
      body.hopTo(to, GUARDIAN.leapSeconds);
      m.leapRise = p.y - fromY;
      m.leapSpan = Math.hypot(p.x - fromX, p.z - fromZ);
      ctx.audio.play('dash', 0.8, 0.5);
    }
    if (it.landing) {
      const fx = ctx.voxel.fx, at = this.v1.set(p.x, p.y + 0.3, p.z);
      m.leapTo = null;
      m.vs.sinceStrike = 0;
      fx.shockwave(at, SLAM_COLOR, it.landing.radius + 1, 0.45);
      fx.shockwave(at, 0xffd76a, it.landing.radius * 0.6, 0.3);
      fx.burst({ position: at, color: 0x8a8690, count: 24, speed: 6, life: 0.7, size: 0.3, gravity: 0.5, glow: false });
      fx.flash(this.v2.set(p.x, p.y + 0.9, p.z), SLAM_COLOR, 6, 0.3);
      ctx.audio.play('explosion', 0.9, 0.55);
      ctx.player.addShake(0.7);
      // Same rule as the slam: out of the ring or well above the floor = safe; a shield does nothing.
      if (s.dist <= it.landing.radius && s.dy < 3.2 && s.dy > -3) {
        ctx.combat.strikePlayer(it.landing.damage, m.position, { unblockable: true, knock: 11, intent: GUARDIAN_ARTS.slam });
      }
      return false;
    }
    if (brain.state !== 'leapWindup' && brain.state !== 'leaping') {
      m.leapTo = null; // the leap was called off (nobody left to fight)
      return false;
    }
    // The slam's ring and filling disc, painted where it will land.
    const x = to.x + 0.5, y = to.y + 0.12, z = to.z + 0.5;
    const pulse = 0.65 + 0.35 * Math.sin(this.time * 22);
    this.ring.visible = this.disc.visible = true;
    this.ring.position.set(x, y, z);
    this.ring.scale.setScalar(GUARDIAN.leapRadius);
    this.ring.material.opacity = 0.7 + 0.3 * pulse;
    this.disc.position.set(x, y - 0.03, z);
    this.disc.scale.setScalar(Math.max(0.05, GUARDIAN.leapRadius * it.telegraphFrac));
    this.disc.material.opacity = 0.1 + 0.2 * it.telegraphFrac;
    return true;
  }
}
