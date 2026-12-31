/**
 * CaravanViews — the realm's caravans in 3D.
 *
 * THE SIM DRIVES, THE CART FOLLOWS. A caravan is a row in `WorldSim.state.caravans`: a phase and
 * a distance `s` along a road. This file gives the ones near the player a body and nothing else:
 * there is no cart physics and no pathfinding. Each frame a view reads its caravan and stands
 * the rig where `RoadTrack.pose` says (a pure function of the distance, see `caravanMath.ts`),
 * easing between the sim's one-minute steps with the clock's own fraction of the minute.
 *
 *   rigs     a `merchant_cart` and a `draft_ox` (the peddler: a `pack_mule`; a courier: a
 *            `courier_horse`), built from the entity pack on hydrate and thrown away on
 *            dehydrate. Each frame: `applyPose(cart)`, then `hitch(cart, ox)`.
 *   cargo    the real load, one piece per lot (`cargoKinds`); the bed fills while loading and
 *            empties at the far yard (`bedLoad`).
 *   crew     `VillagerAvatar`s dressed from the wardrobe: a driver on the cart's bench (on foot
 *            beside a mule or a horse), and a road guard walking beside a cart the sim has
 *            given an escort. Crews are bodies, not sim villagers.
 *   targets  cart, animal and crew are `CombatTarget`s of faction 'caravan': they can be hit
 *            and flinch, the sim owns their fate, and no guard or villager goes for them.
 *   road     a travelling cart looks a few cells ahead (`probeTrack`) and tells the sim when
 *            the road is broken (`caravanBlocked`); when the sim's patience runs out the crew
 *            lay planks: the road segment's prefab is repaired and the cart drives on.
 *   hail     "[E] Hail the carter" (peddler, courier) from the ground beside any part of a rig
 *            (`hailDistance`); the crew answer in a bubble over the driver, from the realm's real
 *            state. Hailing the same rig again moves on: where they are bound and what they carry
 *            (`crewLine`), the camps that have shown themselves on that road (`roadLine`), and the
 *            word in the caravan's own satchel (`wordLine`).
 *
 * Streaming: a caravan gets a body within `CARAVAN_HYDRATE` voxels of the player (or of the
 * lens) and loses it beyond `CARAVAN_DEHYDRATE`; at most `MAX_CARTS` carts and `MAX_BODIES`
 * caravans are embodied at once, and at most one is built per check.
 *
 * For the layer above (road foes, live ambushes): `view(id)` is a caravan's body while it has
 * one (`cart`, `animal`, `driver`, `escort`, `x/y/z`, `held`), and `onEmbodied`, `onReleased`
 * and `onStruck` say when one appears, goes, or is hit. While that layer fights around a cart it
 * sets `crewHeld` and stands the driver and the road guard itself.
 */
import { Vector3, type Mesh, type Object3D } from 'three';
import { clockString, dayOf } from '../../sim';
import { type Caravan, type SettlementId, type WorldEvent } from '../../sim/world';
import { log } from '../../social';
import type { Bubble, SocietyHud } from '../../societyTypes';
import type { CombatTarget, DamageInfo, GameContext, ICombat, VillageHudState } from '../../types';
import { createEntityMaterial, hitch, type PoseState } from '../../voxel/entities';
import type { CargoKind } from '../../voxel/entities/catalog/cargo';
import { MINUTES_PER_SECOND } from '../VillageRuntime';
import { VillagerAvatar, type AvatarLook, type AvatarPose } from '../VillagerAvatar';
import { wardrobeFor } from '../wardrobe';
import {
  HAIL_REACH, HAIL_TOPICS, RoadTrack, bedLoad, cargoKinds, cargoText, caravanStance, crewLine, hailDistance, phaseFraction, probeTrack, rigFootprint, roadLine, sameLoad, wordLine,
  type CaravanStance, type CartPose, type CrewFacts, type RigFootprint, type RoadProbe, type SolidFn, type TrackPoint, type TrackSlot,
} from './caravanMath';
import { EntityActor } from './EntityActor';
import type { Realm } from './Realm';

export const CARAVAN_HYDRATE = 208;
export const CARAVAN_DEHYDRATE = 240;
/** Carts (cart, ox, driver) embodied at once, and caravans of any kind. */
export const MAX_CARTS = 2;
export const MAX_BODIES = 4;

const STREAM_EVERY = 0.25;
/** A gap this wide between where a cart is shown and where the sim has it is a jump (a skipped night), not a drive. */
const SNAP = 40;
/** Turning round in a yard, radians a second. */
const TURN_RATE = 1.5;
/** Rigs further than this from the lens are placed but not re-posed. */
const POSE_DIST = 130;
const BUBBLE_ID = 1_000_000_000;
/** The driver's hips above the cart's `driver` socket. */
const SEAT_UP = 0.02;

const ANIMAL: Record<Caravan['kind'], { entity: string; gear?: readonly string[]; centreY: number; radius: number }> = {
  cart: { entity: 'draft_ox', centreY: 0.95, radius: 0.95 },
  peddler: { entity: 'pack_mule', gear: ['mule_panniers'], centreY: 0.9, radius: 0.85 },
  courier: { entity: 'courier_horse', gear: ['courier_saddlebags'], centreY: 1.05, radius: 0.9 },
};
const CREW_TITLE: Record<Caravan['kind'], string> = { cart: 'Driver', peddler: 'Peddler', courier: 'Courier' };
/** Who the "[E] Hail the ..." prompt names. */
const HAIL_AS: Record<Caravan['kind'], string> = { cart: 'carter', peddler: 'peddler', courier: 'courier' };

export type CaravanPart = 'cart' | 'animal' | 'driver' | 'escort';

/** A member of a caravan's crew: an avatar, where it stands, and something to hit. */
export class CrewMember implements CombatTarget {
  readonly position = new Vector3();
  readonly hitRadius = 0.5;
  readonly faction = 'caravan' as const;
  alive = true;
  readonly avatar: VillagerAvatar;
  readonly pose: AvatarPose = { x: 0, y: 0, z: 0, yaw: 0, walkSpeed: 0, onGround: true };
  onHit: ((amount: number, info?: DamageInfo) => void) | null = null;
  private combat: ICombat | null;

  constructor(look: AvatarLook, ctx: GameContext) {
    this.avatar = new VillagerAvatar(look);
    ctx.scene.add(this.avatar.root);
    this.combat = ctx.combat;
    ctx.combat.registerTarget(this);
  }

  takeDamage(amount: number, info?: DamageInfo): void {
    if (!this.alive) return;
    this.avatar.emote('hurt', 2);
    this.onHit?.(amount, info);
  }

  update(dt: number, ctx: GameContext): void {
    const p = this.pose, cam = ctx.voxel.viewPosition;
    this.position.set(p.x, p.y + 0.95, p.z);
    this.avatar.update(dt, p, ctx.camera, Math.hypot(p.x - cam.x, p.y - cam.y, p.z - cam.z));
  }

  dispose(): void {
    this.alive = false;
    this.onHit = null;
    this.combat?.unregisterTarget(this);
    this.combat = null;
    this.avatar.dispose();
  }
}

/** One embodied caravan. Built by `CaravanViews`; read by whoever needs to know where it is. */
export class CaravanView {
  readonly kind: Caravan['kind'];
  /** The cart (null for a peddler or a courier: they lead a pack animal). */
  cart: EntityActor | null = null;
  animal!: EntityActor;
  driver!: CrewMember;
  /** The road guard, while the sim has one riding along. */
  escort: CrewMember | null = null;
  track!: RoadTrack;
  /** Where the cart's origin stands, which way it faces, and how far its nose is up. */
  x = 0;
  y = 0;
  z = 0;
  yaw = 0;
  pitch = 0;
  /** Track distance shown, and the way it faces along the track (+1 toward the road's end `b`). */
  u = 0;
  dir: 1 | -1 = 1;
  /** Standing in a yard / stopped on the road by an ambush or beasts / stopped by a broken road. */
  standing = true;
  held = false;
  blocked = false;
  /** Signed speed along its facing, voxels a second. */
  speed = 0;
  /**
   * Someone else is standing the crew this frame (a live ambush: the driver is down behind the
   * cart, the road guard is fighting). The view still updates their avatars; it does not pose them.
   */
  crewHeld = false;

  // -- everything below is the view's own bookkeeping
  placed = false;
  turn = 0;
  rolled = 0;
  gait = 0;
  lead = 2.6;
  simS = 0;
  prevS = 0;
  minute = -1;
  phase: Caravan['phase'] = 'idle';
  leg = -1;
  reported = false;
  planked = false;
  readonly slot: TrackSlot = { u: 0, lat: 0 };
  readonly from: TrackSlot = { u: 0, lat: 0 };
  hasFrom = false;
  readonly load: CargoKind[] = [];
  readonly before: CargoKind[] = [];
  readonly cartState: PoseState = { clip: 'idle', speed: 0, distance: 0, steer: 0, seed: 0 };
  readonly animalState: PoseState = { clip: 'idle', speed: 0, distance: 0, seed: 0 };

  constructor(readonly id: number, public index: number, kind: Caravan['kind']) {
    this.kind = kind;
  }
}

/** Where a caravan stands when it stands: a town's yard on a road, and its place in the line there. */
interface Claim {
  road: number;
  town: SettlementId;
  k: number;
  /** In the pack animals' own line along the side of the street (`RoadTrack.packAside`). */
  aside: boolean;
  fromTown: SettlementId;
  fromK: number;
  fromAside: boolean;
}

export interface CaravanViewsDeps {
  ctx: GameContext;
  realm: Realm;
  hud: VillageHudState;
  society: SocietyHud;
}

export class CaravanViews {
  /** The caravans that have a body right now. */
  readonly views: CaravanView[] = [];
  /** A caravan was given a body / is about to lose it / one of its parts was hit. */
  onEmbodied: ((view: CaravanView) => void) | null = null;
  onReleased: ((view: CaravanView) => void) | null = null;
  onStruck: ((view: CaravanView, part: CaravanPart, amount: number, info?: DamageInfo) => void) | null = null;
  /**
   * The realm set a camp's party on a caravan (`ambushStarted`): `view` is its body, or null when
   * it has none. The cart is held where it stands; this is where a layer that puts foes on the
   * road begins.
   */
  onAmbush: ((event: Extract<WorldEvent, { type: 'ambushStarted' }>, view: CaravanView | null) => void) | null = null;
  onAmbushEnded: ((event: Extract<WorldEvent, { type: 'ambushEnded' }>, view: CaravanView | null) => void) | null = null;
  readonly stats = { hydrations: 0, dehydrations: 0, blockedReports: 0, planks: 0, hails: 0 };

  private readonly ctx: GameContext;
  private readonly realm: Realm;
  private readonly hud: VillageHudState;
  private readonly society: SocietyHud;
  private readonly material = createEntityMaterial();
  private readonly solid: SolidFn;
  /** By road id; null where the road has no built manifest (its caravans stay in the sim). */
  private tracks: (RoadTrack | null)[] = [];
  /** By settlement id: the track a caravan that has not travelled yet stands on. */
  private homeTrack: (RoadTrack | null)[] = [];
  /** By index in `state.caravans`. */
  private claims: Claim[] = [];
  private streamTimer = 0;
  private time = 0;
  private hail: CaravanView | null = null;
  private readonly bubble: Bubble = { id: BUBBLE_ID, x: 0, y: 0, z: 0, name: '', text: '', tone: 'neutral', left: 0, life: 1, hidden: false };
  private bubbleOf: CaravanView | null = null;

  // scratch: nothing below is allocated per frame
  private readonly stance: CaravanStance = { standing: true, town: 0, dir: 1, held: false };
  private readonly cartPose: CartPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, steer: 0 };
  private readonly probe: RoadProbe = { blocked: false, u: 0, gap: false };
  private readonly point: TrackPoint = { x: 0, y: 0, z: 0 };
  private readonly slotScratch: TrackSlot = { u: 0, lat: 0 };
  private readonly cargo: CargoKind[] = [];
  private readonly shown: CargoKind[] = [];
  private readonly seat = new Vector3();
  private readonly facts: CrewFacts = { home: '', dest: '', town: '', yard: '', road: '', when: '' };
  private readonly footprint: RigFootprint = { ahead: 0, behind: 0, half: 0 };

  constructor(deps: CaravanViewsDeps) {
    this.ctx = deps.ctx;
    this.realm = deps.realm;
    this.hud = deps.hud;
    this.society = deps.society;
    const world = deps.ctx.world;
    this.solid = (x, y, z) => world.isSolid(x, y, z);
    this.reset();
  }

  /** A caravan's body, while it has one. */
  view(id: number): CaravanView | null {
    for (let i = 0; i < this.views.length; i++) if (this.views[i].id === id) return this.views[i];
    return null;
  }

  /** Drop every body and read the realm afresh (a new realm: new roads, new caravans). */
  reset(): void {
    while (this.views.length > 0) this.release(this.views[this.views.length - 1], false);
    this.tracks = [];
    this.homeTrack = [];
    this.claims = [];
    this.streamTimer = 0;
    this.hail = null;
    this.bubble.left = 0;
    const realm = this.realm, roads = realm.world.state.roads, built = this.ctx.voxel.realm.road;
    for (let i = 0; i < roads.length; i++) {
      const road = roads[i];
      let track: RoadTrack | null = null;
      if (built && built.road.id === road.id && built.centre.length > 0) {
        const centre = built.centre;
        const yard = (town: SettlementId): { x: number; z: number } | null => {
          const at = realm.town(town)?.manifest.caravanYard?.arrive;
          return at ? { x: at.x + 0.5, z: at.z + 0.5 } : null;
        };
        track = new RoadTrack(road, (k) => centre[Math.min(centre.length - 1, k)].y, { a: yard(road.a), b: yard(road.b) }, this.solid);
      }
      this.tracks[road.id] = track;
      if (track) {
        this.homeTrack[road.a] ??= track;
        this.homeTrack[road.b] ??= track;
      }
    }
  }

  /** The clock jumped (a skipped night): stand every body where the sim has it now. */
  snap(): void {
    for (let i = 0; i < this.views.length; i++) this.views[i].placed = false;
    this.streamTimer = 0;
  }

  dispose(): void {
    while (this.views.length > 0) this.release(this.views[this.views.length - 1], false);
    this.unbubble();
    this.material.dispose();
    this.onEmbodied = this.onReleased = this.onStruck = null;
    this.onAmbush = this.onAmbushEnded = null;
  }

  // ------------------------------------------------------------------ per frame

  update(dt: number): void {
    this.time += dt;
    this.streamTimer -= dt;
    if (this.streamTimer <= 0) {
      this.streamTimer = STREAM_EVERY;
      this.claim();
      this.stream();
    }
    const C = this.realm.world.state.caravans;
    for (let i = this.views.length - 1; i >= 0; i--) {
      const v = this.views[i];
      const c = C[v.index];
      if (!c || c.id !== v.id) {
        this.release(v, true);
        continue;
      }
      this.drive(v, c, dt);
    }
    this.speak(dt);
  }

  /**
   * The "[E] Hail the carter" prompt (peddler, courier) for a rig in reach, and the line its crew
   * give. Reach is `hailDistance`: from the player's feet to the whole rig's footprint on the
   * ground, so beside the ox, along the bed or behind the tailgate all count, moving or stopped.
   * The same test shows the prompt and takes the key. Call after the town the player is in has
   * had its say: a prompt already showing is left alone.
   */
  interact(): void {
    const hud = this.hud, p = this.ctx.player.state.position, fp = this.footprint;
    let best: CaravanView | null = null, bestD = HAIL_REACH;
    for (let i = 0; i < this.views.length; i++) {
      const v = this.views[i];
      if (!v.placed) continue;
      const d = hailDistance(p.x, p.y, p.z, v, rigFootprint(v.kind === 'cart', v.lead, fp));
      if (d < bestD) {
        bestD = d;
        best = v;
      }
    }
    // The prompt object is rebuilt only when the driver in reach changes.
    if (best !== this.hail) {
      if (this.hail && hud.prompt === this.prompt) hud.prompt = null;
      this.hail = best;
      this.prompt = best ? { key: 'E', text: `Hail the ${HAIL_AS[best.kind]}`, detail: `${this.nameOf(best)} · route · road · word they carry` } : null;
      this.topic = 0;
    }
    if (!best || !this.prompt) return;
    if (hud.prompt && hud.prompt !== this.prompt) return;
    if (hud.board.open || this.society.mouse) return;
    hud.prompt = this.prompt;
    if (this.ctx.input.pressed('KeyE')) this.say(best);
  }

  private prompt: { key: string; text: string; detail?: string } | null = null;
  /** How many times the rig in reach has been hailed: which of `HAIL_TOPICS` comes next. */
  private topic = 0;

  /** Is `p` this layer's own hail prompt? (A layer above may put its own in its place.) */
  ownsPrompt(p: unknown): boolean {
    return p !== null && p === this.prompt;
  }

  private nameOf(v: CaravanView): string {
    return this.realm.world.state.caravans[v.index]?.name ?? '';
  }

  // ------------------------------------------------------------------ who stands where

  private trackOf(c: Caravan): RoadTrack | null {
    return (c.road >= 0 ? this.tracks[c.road] : this.homeTrack[c.home]) ?? null;
  }

  /**
   * Yard places. Every caravan holds a place in the line at the yard it stands in, or is making
   * for (taken as it sets out, so nobody arrives to find it gone), and remembers the one it left.
   */
  private claim(): void {
    const W = this.realm.world.state, C = W.caravans, claims = this.claims, st = this.stance;
    for (let i = 0; i < C.length; i++) {
      const c = C[i], track = this.trackOf(c);
      let cl = claims[i];
      if (!cl) cl = claims[i] = { road: -1, town: -1, k: -1, aside: false, fromTown: -1, fromK: -1, fromAside: false };
      if (!track) {
        cl.road = -1;
        continue;
      }
      caravanStance(c, track.road, W.minute, st);
      const road = track.road.id;
      if (cl.road === road && cl.town === st.town) {
        // Still on its way: if the place ahead of its own has come free, it will pull up there instead.
        if (!st.standing && cl.k > 0 && this.free(i, road, st.town, cl.k - 1, cl.aside)) cl.k--;
        continue;
      }
      if (cl.road === road && !st.standing) {
        cl.fromTown = cl.town;
        cl.fromK = cl.k;
        cl.fromAside = cl.aside;
      } else {
        cl.fromTown = -1;
        cl.fromK = -1;
      }
      cl.road = road;
      cl.town = st.town;
      cl.aside = c.kind !== 'cart' && track.packAside(st.town);
      // The first place nobody else holds.
      let k = 0;
      while (!this.free(i, road, st.town, k, cl.aside)) k++;
      cl.k = k;
    }
    claims.length = C.length;
  }

  /** Does nobody but caravan `i` hold place `k` (of the carts' line, or the pack animals') at a town's yard on a road? */
  private free(i: number, road: number, town: SettlementId, k: number, aside: boolean): boolean {
    const claims = this.claims;
    for (let j = 0; j < claims.length; j++) {
      const o = claims[j];
      if (j !== i && o && o.road === road && o.town === town && o.k === k && o.aside === aside) return false;
    }
    return true;
  }

  /** Where the sim has a caravan, on its track (between ticks: eased by the view). */
  private targetOf(c: Caravan, i: number, track: RoadTrack, st: CaravanStance, s: number, slot: TrackSlot): number {
    const cl = this.claims[i];
    track.slot(st.town, cl && cl.k >= 0 ? cl.k : 0, slot, !!cl && cl.aside);
    if (st.standing) return slot.u;
    let u = track.u(s);
    // Not past the yard it is making for, and not out of the one it is leaving before the road has caught up.
    u = st.dir > 0 ? Math.min(u, slot.u) : Math.max(u, slot.u);
    if (cl && cl.fromK >= 0 && cl.fromTown >= 0) {
      const from = track.slot(cl.fromTown, cl.fromK, this.slotScratch);
      u = st.dir > 0 ? Math.max(u, from.u) : Math.min(u, from.u);
    }
    return u;
  }

  private stream(): void {
    const W = this.realm.world.state, C = W.caravans, st = this.stance, pt = this.point;
    const p = this.ctx.player.state.position, lens = this.ctx.voxel.viewPosition;
    let carts = 0;
    for (let i = 0; i < this.views.length; i++) if (this.views[i].kind === 'cart') carts++;
    let built = false;
    for (let i = 0; i < C.length; i++) {
      const c = C[i], track = this.trackOf(c);
      const v = this.view(c.id);
      if (v) v.index = i;
      if (!track) {
        if (v) this.release(v, true);
        continue;
      }
      let d: number;
      if (v && v.placed) {
        d = Math.min(Math.hypot(v.x - p.x, v.z - p.z), Math.hypot(v.x - lens.x, v.z - lens.z));
      } else {
        caravanStance(c, track.road, W.minute, st);
        track.point(this.targetOf(c, i, track, st, c.s, this.slotScratch), 0, pt);
        d = Math.min(Math.hypot(pt.x - p.x, pt.z - p.z), Math.hypot(pt.x - lens.x, pt.z - lens.z));
      }
      if (v) {
        if (d > CARAVAN_DEHYDRATE) {
          if (v.kind === 'cart') carts--;
          this.release(v, true);
        } else this.crew(v, c);
        continue;
      }
      if (built || d > CARAVAN_HYDRATE || this.views.length >= MAX_BODIES) continue;
      if (c.kind === 'cart' && carts >= MAX_CARTS) continue;
      this.embody(c, i, track);
      if (c.kind === 'cart') carts++;
      built = true;
    }
  }

  // ------------------------------------------------------------------ bodies

  /**
   * Build every rig and crew look once while the game loads. Their geometry is cached for the
   * life of the app, so the first cart to come into range costs no frame.
   */
  prewarm(): void {
    const mat = this.material;
    new EntityActor('merchant_cart', { material: mat, faction: 'caravan', centreY: 1.0, hitRadius: 1.25 });
    for (const kind of Object.keys(ANIMAL) as Caravan['kind'][]) {
      const spec = ANIMAL[kind];
      new EntityActor(spec.entity, { material: mat, gear: spec.gear, faction: 'caravan', centreY: spec.centreY, hitRadius: spec.radius });
    }
    const caravans = this.realm.world.state.caravans;
    for (let i = 0; i < caravans.length; i++) new VillagerAvatar(this.driverLook(caravans[i])).dispose();
  }

  private driverLook(c: Caravan): AvatarLook & { title: string } {
    return {
      id: 9000 + c.id * 4, name: c.name, role: 'farmer', title: CREW_TITLE[c.kind], town: this.townName(c.home),
      outfit: { wear: [{ id: 'bamboo_douli' }, { id: 'peasant_linen' }] },
    };
  }

  private embody(c: Caravan, index: number, track: RoadTrack): void {
    const ctx = this.ctx, v = new CaravanView(c.id, index, c.kind);
    v.track = track;
    const mat = this.material, spec = ANIMAL[c.kind];
    if (c.kind === 'cart') {
      v.cart = new EntityActor('merchant_cart', { material: mat, faction: 'caravan', centreY: 1.0, hitRadius: 1.25 });
      v.cart.onHit = (_a, amount, info) => this.struck(v, 'cart', amount, info);
      v.cart.spawn(ctx.scene, ctx.combat);
    }
    v.animal = new EntityActor(spec.entity, { material: mat, gear: spec.gear, faction: 'caravan', centreY: spec.centreY, hitRadius: spec.radius });
    v.animal.onHit = (_a, amount, info) => this.struck(v, 'animal', amount, info);
    v.animal.spawn(ctx.scene, ctx.combat);
    v.driver = new CrewMember(this.driverLook(c), ctx);
    v.driver.avatar.setTool(false);
    v.driver.avatar.setSeated(c.kind === 'cart');
    v.driver.onHit = (amount, info) => this.struck(v, 'driver', amount, info);
    v.cartState.seed = c.id;
    v.animalState.seed = c.id * 3 + 1;
    v.phase = c.phase;
    v.simS = v.prevS = c.s;
    v.minute = this.realm.world.state.minute;
    this.views.push(v);
    this.crew(v, c);
    this.drive(v, c, 0);
    this.stats.hydrations++;
    this.onEmbodied?.(v);
  }

  /** The road guard is there exactly while the sim says one rides along. */
  private crew(v: CaravanView, c: Caravan): void {
    const want = v.kind === 'cart' && c.escort > 0;
    if (want && !v.escort) {
      const town = this.townName(c.home);
      v.escort = new CrewMember({
        id: 9000 + c.id * 4 + 1, name: c.name, role: 'guard', title: 'Road Guard', town,
        outfit: { wear: [...wardrobeFor(town, 'guard').wear, { id: 'iron_guard_helm' }, { id: 'halberd' }] },
      }, this.ctx);
      const e = v.escort;
      e.onHit = (amount, info) => this.struck(v, 'escort', amount, info);
    } else if (!want && v.escort) {
      v.escort.dispose();
      v.escort = null;
    }
  }

  private release(v: CaravanView, tell: boolean): void {
    const at = this.views.indexOf(v);
    if (at < 0) return;
    if (tell) this.onReleased?.(v);
    // A body that goes takes its complaint with it: nothing unseen blocks a road.
    if (v.reported) {
      this.realm.world.report({ type: 'caravanBlocked', id: v.id, blocked: false });
      v.reported = false;
    }
    if (this.hail === v) {
      if (this.hud.prompt === this.prompt) this.hud.prompt = null;
      this.hail = null;
      this.prompt = null;
    }
    if (this.bubbleOf === v) this.unbubble();
    v.cart?.dispose();
    v.animal.dispose();
    v.driver.dispose();
    v.escort?.dispose();
    v.escort = null;
    this.views.splice(at, 1);
    this.stats.dehydrations++;
  }

  private struck(v: CaravanView, part: CaravanPart, amount: number, info?: DamageInfo): void {
    if (part !== 'driver') v.driver.avatar.emote('alert', 2);
    this.onStruck?.(v, part, amount, info);
  }

  /**
   * The realm's events, as `Realm.onWorldEvents` hands them on. A caravan starting to load in the
   * town the player is in is worth a word; an ambush is passed to whoever fights it.
   */
  hear(events: readonly WorldEvent[], headless: boolean): void {
    for (let i = 0; i < events.length; i++) {
      const e = events[i];
      if (e.type === 'caravanLoading') {
        if (headless || e.at !== this.realm.here || e.kind === 'courier') continue;
        const c = this.realm.world.state.caravans.find((x) => x.id === e.id);
        const when = e.leavesAt <= this.realm.world.state.minute ? 'leaving now' : `leaving at ${clockString(e.leavesAt)}`;
        // A cart with nothing to send still goes: it has coin to buy with at the far end.
        const doing = c && cargoText(c.cargo) === '' ? 'making ready' : e.kind === 'peddler' ? 'packing' : 'loading';
        this.ctx.hud?.toast(`${e.name}: ${doing} for ${this.townName(e.to)}, ${when}`, '#d8c9a3');
      } else if (e.type === 'ambushStarted') {
        const v = this.view(e.caravan);
        if (v && !headless) v.driver.avatar.emote('alert', 3);
        this.onAmbush?.(e, v);
      } else if (e.type === 'ambushEnded') {
        this.onAmbushEnded?.(e, this.view(e.caravan));
      }
    }
  }

  private townName(id: SettlementId): string {
    return this.realm.world.settlements[id]?.sim.name ?? '';
  }

  // ------------------------------------------------------------------ one caravan, one frame

  private drive(v: CaravanView, c: Caravan, dt: number): void {
    const realm = this.realm, W = realm.world.state, now = W.minute;
    const track = this.trackOf(c);
    if (!track) return;
    v.track = track;
    const cls = W.trade.classes[c.kind];
    const st = caravanStance(c, track.road, now, this.stance);

    // The sim moves once a minute; between ticks the cart is on its way from the last place to this one.
    if (now !== v.minute) {
      v.prevS = Math.abs(c.s - v.simS) <= cls.speed * 1.5 && now - v.minute === 1 ? v.simS : c.s;
      v.simS = c.s;
      v.minute = now;
    }
    const s = v.prevS + (v.simS - v.prevS) * Math.min(1, realm.minuteFraction);
    const target = this.targetOf(c, v.index, track, st, s, v.slot);
    const cl = this.claims[v.index];
    v.hasFrom = !st.standing && !!cl && cl.fromK >= 0 && cl.fromTown >= 0;
    if (v.hasFrom) track.slot(cl.fromTown, cl.fromK, v.from, cl.fromAside);

    // ---- along the track
    const gap = target - v.u;
    let moved = 0;
    if (!v.placed || Math.abs(gap) > SNAP) {
      v.u = target;
      v.dir = st.dir;
      v.turn = 0;
    } else if (gap !== 0 && realm.speed > 0) {
      const step = Math.min(Math.abs(gap), cls.speed * MINUTES_PER_SECOND * realm.speed * 1.5 * dt);
      moved = gap < 0 ? -step : step;
      v.u += moved;
    }
    // Far from where it should be it faces the way it is going; once there it faces the open road.
    const want: 1 | -1 = Math.abs(target - v.u) > 1 ? (target > v.u ? 1 : -1) : st.dir;
    if (want !== v.dir) {
      // Swing round away from the yard, through the road.
      const lat = v.slot.lat;
      v.turn = (want * (lat < 0 ? -1 : 1) > 0 ? 1 : -1) * Math.PI;
      v.dir = want;
    }
    if (v.turn !== 0 && realm.speed > 0) {
      const k = TURN_RATE * dt;
      v.turn = Math.abs(v.turn) <= k ? 0 : v.turn - Math.sign(v.turn) * k;
    }
    const forward = moved * v.dir;
    v.rolled += forward;
    v.speed = dt > 0 ? forward / dt : 0;
    v.standing = st.standing && Math.abs(target - v.u) < 0.05;
    v.held = st.held;
    v.blocked = c.blocked;

    // ---- the pose: a function of where it is on the track
    const slot = v.hasFrom && Math.abs(v.u - v.from.u) < Math.abs(v.u - v.slot.u) ? v.from : v.slot;
    const P = track.pose(v.u, v.dir, slot, this.cartPose);
    const yaw = P.yaw + v.turn;
    v.x = P.x;
    v.y = P.y;
    v.z = P.z;
    v.yaw = yaw;
    v.pitch = P.pitch;
    v.placed = true;

    const lens = this.ctx.voxel.viewPosition;
    const far = Math.hypot(P.x - lens.x, P.z - lens.z) > POSE_DIST;
    const moving = Math.abs(v.speed) > 0.05;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const animal = v.animal, as = v.animalState;
    // Legs keep a pace an animal can hold even when the clock is run fast.
    const gaitSpeed = animal.rig.def.gait.speed * 2.2;
    v.gait += Math.max(-gaitSpeed * dt, Math.min(gaitSpeed * dt, forward));
    as.clip = moving ? 'walk' : 'idle';
    as.speed = Math.min(gaitSpeed, Math.abs(v.speed));
    as.distance = v.gait;

    if (v.cart) {
      const cart = v.cart, cs = v.cartState;
      cart.place(P.x, P.y, P.z, yaw, P.pitch);
      cs.clip = moving ? 'walk' : 'idle';
      cs.speed = Math.abs(v.speed);
      cs.distance = v.rolled;
      cs.steer = P.steer;
      if (!far || dt === 0) {
        cart.pose(this.time, cs);
        animal.pose(this.time, as);
      }
      hitch(cart.rig, animal.rig);
      // The ox stands on the road under its own feet, not on the cart's.
      const a = animal.root.position;
      if (dt === 0) v.lead = Math.hypot(a.x - P.x, a.z - P.z);
      animal.follow(track.point(v.u + v.dir * v.lead * Math.cos(v.turn), 0, this.point).y);
      cart.update(dt);
      this.load(v, c, now);

      // The driver sits on the bench, wherever the cart is.
      const seat = cart.rig.sockets.get('driver');
      const dp = v.driver.pose;
      if (!v.crewHeld) {
        if (seat) {
          seat.getWorldPosition(this.seat);
          dp.x = this.seat.x;
          dp.y = this.seat.y + SEAT_UP;
          dp.z = this.seat.z;
        }
        dp.yaw = yaw;
        dp.walkSpeed = 0;
      }
      if (v.escort) {
        if (!v.crewHeld) {
          // Beside the bed, on the crown of the road.
          const ep = v.escort.pose;
          ep.x = P.x - rx * 1.45 - fx * 0.3;
          ep.z = P.z - rz * 1.45 - fz * 0.3;
          ep.y = P.y;
          ep.yaw = yaw;
          ep.walkSpeed = Math.min(4.5, Math.abs(v.speed));
          v.escort.avatar.setAction(moving ? 'walk' : 'idle');
        }
        v.escort.update(dt, this.ctx);
      }
    } else {
      animal.place(P.x, P.y, P.z, yaw, P.pitch * 0.6);
      if (!far || dt === 0) animal.pose(this.time, as);
      if (!v.crewHeld) {
        // On foot at the animal's head, lead rope in hand.
        const dp = v.driver.pose;
        dp.x = P.x - rx * 0.8 + fx * 0.75;
        dp.z = P.z - rz * 0.8 + fz * 0.75;
        dp.y = P.y;
        dp.yaw = yaw;
        dp.walkSpeed = Math.min(4.5, Math.abs(v.speed));
        v.driver.avatar.setAction(moving ? 'walk' : 'idle');
      }
    }
    animal.update(dt);
    v.driver.update(dt, this.ctx);

    this.watchRoad(v, c, track, st);
  }

  /** The bed: the real cargo, as much of it as the yard hands have got aboard. */
  private load(v: CaravanView, c: Caravan, now: number): void {
    if (!v.cart) return;
    if (c.phase !== v.phase) {
      // What came in on the bed goes off first at the far yard.
      v.before.length = 0;
      if (c.phase === 'trading') for (let i = 0; i < v.load.length; i++) v.before.push(v.load[i]);
      v.phase = c.phase;
    }
    const cargo = cargoKinds(c.cargo, this.realm.world.state.trade.lot, this.cargo);
    const shown = bedLoad(c.phase, phaseFraction(c, now), cargo, v.before, this.shown);
    if (sameLoad(shown, v.load) && v.cart.rig.cargoCount === shown.length) return;
    v.load.length = 0;
    for (let i = 0; i < shown.length; i++) v.load.push(shown[i]);
    v.cart.rig.setCargo(v.load);
  }

  // ------------------------------------------------------------------ the road ahead

  private watchRoad(v: CaravanView, c: Caravan, track: RoadTrack, st: CaravanStance): void {
    if (st.standing) {
      if (v.reported) this.report(v, false);
      return;
    }
    if (v.leg !== c.phaseSince) {
      v.leg = c.phaseSince;
      v.planked = false;
    }
    const probe = probeTrack(this.solid, track, v.u, v.dir, this.probe);
    if (!probe.blocked) {
      if (v.reported) this.report(v, false);
      return;
    }
    const W = this.realm.world.state;
    if (c.blockedMin >= W.trade.maxBlockedMin) {
      // The sim's patience is spent: the cart goes through, so the crew make the road good.
      if (!v.planked) this.planks(v, c, track);
      return;
    }
    if (!v.reported) {
      this.report(v, true);
      v.driver.avatar.emote('blocked', 4);
      this.ctx.hud?.toast(`${c.name}: the ${track.road.name} is broken ahead`, '#ffb86b');
    }
  }

  private report(v: CaravanView, blocked: boolean): void {
    this.realm.world.report({ type: 'caravanBlocked', id: v.id, blocked });
    v.reported = blocked;
    if (blocked) this.stats.blockedReports++;
  }

  /** "The crew lay planks": every road segment under the next stretch is repaired through the registry. */
  private planks(v: CaravanView, c: Caravan, track: RoadTrack): void {
    v.planked = true;
    const prefabs = this.ctx.voxel.prefabs, pt = this.point;
    let last = -1, restored = 0;
    for (let d = 0; d <= 18; d++) {
      const uu = v.u + v.dir * d;
      if (!track.onRoad(uu)) continue;
      const feet = track.feetAt(uu);
      for (let k = -2; k <= 2; k++) {
        track.point(uu, k, pt);
        const info = prefabs.prefabAt(Math.floor(pt.x), feet - 1, Math.floor(pt.z));
        if (!info || info.id === last || info.kind !== 'ground') continue;
        last = info.id;
        if (info.missingVoxels > 0) restored += prefabs.repairPrefab(info.id, Infinity).length;
      }
    }
    this.stats.planks++;
    v.driver.avatar.emote('hammer', 3);
    const road = track.road.name;
    // A cart has a crew; the peddler and a courier walk alone.
    const cart = c.kind === 'cart';
    this.ctx.hud?.toast(cart ? `${c.name}: the crew lay planks over the ${road}` : `${c.name}: planks laid over the ${road}`, '#ffd36b');
    if (this.realm.wb.has(c.home)) {
      const soc = this.realm.wb.bridge(c.home).social;
      log(soc, soc.playerId, null, 'Realm', `${cart ? `The crew of the ${c.name}` : c.kind === 'peddler' ? c.name : `The ${c.name}`} laid planks over the broken ${road}${restored > 0 ? '' : cart ? ' as best they could' : ' as best could be done'} and ${cart ? 'drove' : 'went'} on.`, [], ['realm', 'caravan', 'road']);
    }
  }

  // ------------------------------------------------------------------ a word with the driver

  private say(v: CaravanView): void {
    const W = this.realm.world.state, c = W.caravans[v.index];
    if (!c) return;
    const st = caravanStance(c, v.track.road, W.minute, this.stance), f = this.facts;
    f.home = this.townName(c.home);
    f.dest = this.townName(c.dest);
    f.town = this.townName(st.town);
    f.yard = st.standing ? this.realm.town(st.town)?.manifest.caravanYard?.name ?? '' : '';
    f.road = v.track.road.name;
    f.when = Number.isFinite(c.phaseDeadline) && c.phaseDeadline < W.minute + 100000 ? clockString(c.phaseDeadline) : '';
    const b = this.bubble;
    b.name = c.name;
    // Each hail of the same rig moves on to the next thing a crew can speak of.
    const topic = HAIL_TOPICS[this.topic % HAIL_TOPICS.length];
    this.topic++;
    b.text = topic === 'route' ? crewLine(c, W.minute, f)
      : topic === 'road' ? roadLine(W.camps, v.track.road.id, f.road, dayOf(W.minute))
        : wordLine(c, W.news, c.phase === 'outbound' || c.phase === 'loading' ? f.dest : c.phase === 'inbound' ? f.home : '');
    b.life = b.left = Math.max(3.6, Math.min(7, 1.6 + b.text.length * 0.055));
    b.hidden = false;
    this.bubbleOf = v;
    this.stats.hails++;
    this.ctx.audio.play('ui', 0.5, 1.05);
  }

  /** Keep the driver's line over the driver's head. The town's own bubbles come and go around it. */
  private speak(dt: number): void {
    const v = this.bubbleOf, b = this.bubble;
    if (!v) return;
    b.left -= dt;
    if (b.left <= 0) {
      this.unbubble();
      return;
    }
    const p = v.driver.avatar.root.position;
    b.x = p.x;
    b.y = p.y + (v.kind === 'cart' ? 2.1 : 2.75);
    b.z = p.z;
    const B = this.society.bubbles;
    if (B.indexOf(b) < 0) B.push(b);
  }

  private unbubble(): void {
    const B = this.society.bubbles, at = B.indexOf(this.bubble);
    if (at >= 0) B.splice(at, 1);
    this.bubble.left = 0;
    this.bubbleOf = null;
  }

  /** Meshes, triangles and bodies the caravans add to the scene right now (the perf readout). */
  measure(): { caravans: number; meshes: number; triangles: number; avatars: number } {
    let meshes = 0, triangles = 0, avatars = 0;
    const count = (o: Object3D): void => {
      const g = (o as Mesh).isMesh ? (o as Mesh).geometry : null;
      if (!g) return;
      meshes++;
      triangles += (g.index ? g.index.count : g.attributes.position.count) / 3;
    };
    for (const v of this.views) {
      v.cart?.root.traverseVisible(count);
      v.animal.root.traverseVisible(count);
      v.driver.avatar.root.traverseVisible(count);
      v.escort?.avatar.root.traverseVisible(count);
      avatars += v.escort ? 2 : 1;
    }
    return { caravans: this.views.length, meshes, triangles, avatars };
  }
}
