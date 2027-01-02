/**
 * VillageRuntime — binds the headless village sim to the voxel world. Pure logic (no three.js
 * scene, no DOM) so the whole living village runs in Vitest.
 *
 *   sim travel legs   -> NpcBody goals; the body's `arrived` is reported back (deadline = hop)
 *   sim activities    -> a concrete spot inside the place (oven, bed, plot row, tree, vein)
 *   sim node state    -> wheat / trees / ore voxels (ResourceNodes); rocket damage flows back
 *   prefab damage     -> build jobs; builders walk there and re-place voxels swing by swing
 *   shattered props   -> the same jobs (PROP_COST voxels each); a swing puts one prop back
 *   kicked props      -> untidy: the keeper of the place walks over and rights each one; only
 *                        past the sim's tidy deadline are they the builders' (as above)
 *   world reset (G)   -> jobs cleared, voxels re-synced, the economy keeps running
 *
 * The 3D view (avatars, name plates, sparks) reads `actors` and drains `drainFx()`.
 */
import type { IPrefabRegistry, PrefabInfo, Vec3i } from '../types';
import type { VoxelWorld } from '../voxel/VoxelWorld';
import { PROP_REPAIR_COST, type AABB, type FieldProp, type PropField } from '../voxel/props/field';
import type { RegionManifest, RegionPlace, SettlementManifest } from '../voxel/RegionGenerator';
import type { TreeStage as VoxelTreeStage } from '../voxel/ResourceNodes';
import { isSiegeWall } from '../voxel/SiegeYard';
import {
  createVillageSim, plotStage, repairRate, treeStage, untidyAt, villagerPosition, DAY,
  type Action, type BuildJob, type DeepPartial, type NodeRef, type PlaceId, type SimConfig, type SimEvent,
  type Villager, type VillageSim,
} from '../sim';
import { NPC_HEIGHT, NPC_RADIUS, NpcBody } from './NpcBody';
import { PathService, isStandable, nearestStandable, type Cell } from './Pathfinder';

export type FxKind = 'zzz' | 'alert' | 'blocked' | 'hungry' | 'bread' | 'coin' | 'hammer' | 'tool' | 'hurt' | 'happy' | 'question';

export type RuntimeFx =
  | { type: 'emote'; vid: number; kind: FxKind; seconds: number }
  | { type: 'strike'; vid: number; action: Action; x: number; y: number; z: number; placed: number }
  | { type: 'placed'; x: number; y: number; z: number }
  | { type: 'toast'; text: string; color?: string }
  | { type: 'day'; day: number }
  /** A sim event the 3D layer cares about (raids, alarm, XP, cave census). `headless` = it happened during a time skip. */
  | { type: 'sim'; event: SimEvent; headless: boolean };

/** The 3D layer that can put a live raid on the road (Monsters). */
export interface RaidHost {
  /** A raid set out. Return true to play it live (real raiders), false to let the sim roll the dice. */
  start(e: Extract<SimEvent, { type: 'raidStarted' }>): boolean;
  end(e: Extract<SimEvent, { type: 'raidEnded' }>): void;
  /** The clock is about to skip: remove the live raiders and say how many were still alive. */
  abandon(): number;
}

export interface Actor {
  vid: number;
  body: NpcBody;
  /** Action to show once the body stands still. */
  action: Action;
  /** Point the worker faces / reaches toward, or null. */
  focus: { x: number; y: number; z: number } | null;
  /** Sim travel leg the body is walking (null = none / already confirmed). */
  legKey: string | null;
  legDone: boolean;
  /** Key of the activity spot the body was last sent to. */
  spotKey: string;
  /** Cell key this actor has reserved. */
  claim: string | null;
  swing: number;
  repairBudget: number;
  /** Sim minutes a keeper has spent on the prop being righted. */
  tidy: number;
  /** World cell of the crater the builder is working on. */
  site: Vec3i | null;
  blocked: boolean;
  /** A real-time brain (GuardBrain) is steering this body: the sim's legs and spots are ignored. */
  override: boolean;
}

export interface RuntimeOptions {
  seed?: number;
  config?: DeepPartial<SimConfig>;
  /** PathService deterministic mode (tests): expansions per update. */
  expansionsPerUpdate?: number;
  /** Box the builders must not fill (the player). */
  avoid?: () => { minX: number; minY: number; minZ: number; maxX: number; maxY: number; maxZ: number } | null;
  /**
   * Realm mode: this settlement's own sim, which the realm ticks (`WorldSim.tick`). The runtime
   * then never ticks or re-creates it; the realm calls `pump()` after every sim minute.
   */
  sim?: VillageSim;
  /** Realm mode: hydrate / dehydrate the settlement in the realm (`WorldSim.setEmbodied`). */
  embody?: (on: boolean) => void;
  /** Realm mode: the path service every settlement and caravan shares (the realm updates it). */
  paths?: PathService;
  /** The world's furniture (defaults to the manifest's own field: the standalone region). */
  field?: PropField;
  /** The realm's clock (speed is shared by every settlement). */
  clock?: RuntimeClock;
  /** Start without bodies: `hydrate()` puts the town on its feet. */
  dormant?: boolean;
  /** Block durability: a finished repair also makes the prefab's cracked blocks whole (no repair credit). */
  durability?: { healBox(min: Vec3i, max: Vec3i): number };
  /**
   * Realm mode: every batch of this town's sim events, as the runtime drains them, for whoever
   * keeps its society (`WorldBridge.ingestTown`). Also handed the events found queued when the
   * town is hydrated, which fired while nobody embodied it.
   */
  ingest?: (events: SimEvent[]) => void;
}

/** The speed the clock runs at (an index into SPEEDS), shared by every runtime of a realm. */
export interface RuntimeClock {
  speedIndex: number;
}

/** Sim-minutes per real second at speed 1. */
export const MINUTES_PER_SECOND = 2;
export const SPEEDS = [0, 1, 2, 4, 8] as const;

const SWING_SECONDS = 0.9;
/** Where inmates stand, relative to the middle of the cell. */
const JAIL_SLOTS = [{ x: 0, z: 0 }, { x: -1, z: -1 }, { x: 1, z: -1 }, { x: -1, z: 1 }, { x: 1, z: 1 }];
/** Voxels of repair work a shattered prop adds to its building's job. */
const PROP_COST = PROP_REPAIR_COST;
/** Ground this near a Siege Yard wall is part of the range: the largest launcher's crater fits inside it. */
const RANGE_MARGIN = 8;
const WORK_AT_PLACE: ReadonlySet<Action> = new Set<Action>([
  'bake', 'smelt', 'forge', 'serve', 'write', 'stocktake', 'paywages', 'inspect',
]);
const cellKey = (c: Vec3i): string => `${c.x},${c.y},${c.z}`;

export class VillageRuntime {
  sim: VillageSim;
  readonly paths: PathService;
  /** One per villager while the town is hydrated; empty while it is not. */
  readonly actors: Actor[] = [];
  /** The clock this runtime follows (its own, or the realm's). */
  readonly clock: RuntimeClock;
  /** True when the realm owns the sim and its clock. */
  readonly external: boolean;
  /** Bodies exist and follow the sim. */
  hydrated = false;
  /** Street level of this settlement (the lowest standable cell nearest it wins a column). */
  readonly feetY: number;
  /** ms spent in the last update: sim ticks / body updates (perf HUD). */
  simMs = 0;
  npcMs = 0;
  readonly stats = { arrivals: 0, forcedArrivals: 0, blockedReports: 0, voxelsPlaced: 0, forcedRepairs: 0, damageReports: 0, propsRestored: 0, propsTidied: 0 };

  /** Every sim event, the moment it is drained (the social bridge listens here). */
  onSimEvents: ((events: SimEvent[], headless: boolean) => void) | null = null;
  /** The player's blast just cost a building `lost` voxels (place is undefined for walls and paths). */
  onBlamedDamage: ((place: PlaceId | undefined, lost: number, x: number, y: number, z: number) => void) | null = null;
  /** The player struck a villager. */
  onAssault: ((vid: number) => void) | null = null;

  private acc = 0;
  private fx: RuntimeFx[] = [];
  private readonly claims = new Map<string, number>();
  private lastMissing: Int32Array;
  /**
   * Prefabs whose repair work may differ from `lastMissing`: the damage watcher looks at these
   * only (the registry and the prop field say which changed), so it does not poll every prefab
   * in the world. `watchAll` asks for one full pass (start, restart).
   */
  private readonly watch = new Set<number>();
  private watchAll = true;
  private watched = 0;
  private readonly watchIds: number[] = [];
  private readonly watchIncremental: boolean;
  private readonly unsubscribeMissing: () => void;
  /** The furniture: shattered props are repair work for the building that owns them. */
  private readonly field: PropField;
  /** Cells of the props that are in pieces right now: builders must not stand where one comes back. */
  private readonly propGaps = new Set<number>();
  private unsubscribeProps: (() => void) | null = null;
  private readonly lastDamageAt: (Vec3i | null)[] = [];
  private readonly placeByPrefab = new Map<number, PlaceId>();
  private unsubscribe: (() => void) | null = null;
  private frameAt = 0;
  private readonly ownPaths: boolean;
  private readonly barTag: string;
  /** Prefabs this settlement watches for damage (those inside its bounds), and how many the registry had when they were listed. */
  private mine: PrefabInfo[] = [];
  private mineOf = -1;
  /** Open build jobs when the town was dehydrated: prefab id -> repair work it still needed. */
  private readonly awayJobs = new Map<number, number>();
  /** Whole props lying away from home, per prefab, when last looked at: more than that is a fresh kick. */
  private readonly awaySeen = new Map<number, number>();
  /** Each place's count of props its keeper has righted, when the bodies left (dehydrate, time skip). */
  private readonly tidiedThen = new Map<PlaceId, number>();
  private watchTimer = 0;
  private nodeTimer = 0;
  private readonly plotCleared: number[] = [];
  private readonly plotLoss: number[] = [];
  private readonly treeShown: number[] = [];
  private readonly veinShown: number[] = [];
  private readonly plotShown: number[] = [];
  private seed: number;
  /** Seconds left in which fresh damage is the PLAYER's doing (a crime if witnessed). */
  private blameTimer = 0;
  private ranges: PrefabInfo[] | null = null;
  raidHost: RaidHost | null = null;

  constructor(
    readonly world: VoxelWorld,
    readonly prefabs: IPrefabRegistry,
    readonly manifest: SettlementManifest,
    private readonly opts: RuntimeOptions = {},
  ) {
    this.seed = opts.seed ?? 1;
    this.external = !!opts.sim;
    this.sim = opts.sim ?? createVillageSim({ seed: this.seed, layout: manifest.layout, config: opts.config });
    this.ownPaths = !opts.paths;
    this.paths = opts.paths ?? new PathService(world, { expansionsPerUpdate: opts.expansionsPerUpdate ?? 0 });
    this.clock = opts.clock ?? { speedIndex: 1 };
    this.lastMissing = new Int32Array(prefabs.prefabs.length);
    this.field = opts.field ?? (manifest as RegionManifest).props;
    // A registry that announces changes (PrefabRegistry does) lets the watcher follow them.
    const announcing = prefabs as IPrefabRegistry & { onMissingChanged?: (fn: (p: PrefabInfo) => void) => () => void };
    this.watchIncremental = typeof announcing.onMissingChanged === 'function';
    this.unsubscribeMissing = announcing.onMissingChanged?.((p) => this.watch.add(p.id)) ?? (() => {});
    this.barTag = manifest.jail.barTag;
    this.feetY = manifest.places.plaza?.arrive.y ?? manifest.board.stand.y;
    this.mapPlaces();
    if (!opts.dormant) this.hydrate();
  }

  /** Which prefab stands for which place (re-read when a place gains a building). */
  private mapPlaces(): void {
    const prefabs = this.prefabs.prefabs, manifest = this.manifest;
    for (const id of Object.keys(manifest.places) as PlaceId[]) {
      const name = manifest.places[id].prefab;
      if (!name) continue;
      const p = prefabs.find((q) => q.name === name);
      if (p && !this.placeByPrefab.has(p.id)) this.placeByPrefab.set(p.id, id);
    }
  }

  private inBounds(x: number, z: number, pad = 0): boolean {
    const b = this.manifest.layout.bounds;
    return !b || (x >= b.x0 - pad && x <= b.x1 + pad && z >= b.z0 - pad && z <= b.z1 + pad);
  }

  /** Does this prefab touch the settlement's bounds? */
  private owns(p: PrefabInfo): boolean {
    const b = this.manifest.layout.bounds;
    return !b || (p.max.x >= b.x0 && p.min.x <= b.x1 && p.max.z >= b.z0 && p.min.z <= b.z1);
  }

  /** The prefabs whose damage is this settlement's business: every non-wild one that touches its bounds. */
  private watchList(): PrefabInfo[] {
    const all = this.prefabs.prefabs;
    if (this.mineOf === all.length) return this.mine;
    const b = this.manifest.layout.bounds;
    for (let i = Math.max(0, this.mineOf); i < all.length; i++) {
      const p = all[i];
      if (p.kind === 'wild') continue;
      if (this.owns(p)) this.mine.push(p);
    }
    this.mineOf = all.length;
    if (this.lastMissing.length < all.length) {
      const grown = new Int32Array(all.length);
      grown.set(this.lastMissing);
      this.lastMissing = grown;
    }
    return this.mine;
  }

  /**
   * Put the town on its feet: a body for every villager where the sim says they are, the nodes
   * drawn as the sim has them, and every build job brought to the state the sim left it in
   * (jobs the builders finished while nobody watched are completed, open ones repaired down to
   * what they still need).
   */
  hydrate(): void {
    if (this.hydrated) return;
    this.hydrated = true;
    const world = this.world;
    this.unsubscribeProps = this.field.onChange((prop, shattered) => {
      this.watch.add(prop.prefabId);
      for (const c of prop.cells) {
        const k = world.index(c.x, c.y, c.z);
        // (A loose prop knocked off its spot leaves the same gap as one in pieces.)
        if (shattered || prop.away) this.propGaps.add(k);
        else this.propGaps.delete(k);
      }
    });
    // Remember where each prefab was last hit so the job points at the crater, not the centre.
    this.unsubscribe = world.onChange((x, y, z) => {
      if (!this.inBounds(x, z, 32)) return;
      const p = this.prefabs.prefabAt(x, y, z);
      if (p) this.lastDamageAt[p.id] = { x, y, z };
    });
    for (let i = 0; i < this.sim.state.villagers.length; i++) {
      this.actors.push({
        vid: i, body: new NpcBody(world, this.paths), action: 'idle', focus: null, legKey: null, legDone: false,
        spotKey: '', claim: null, swing: 0, repairBudget: 0, tidy: 0, site: null, blocked: false, override: false,
      });
    }
    this.catchUpTidy();
    this.catchUpBuilds();
    this.attach();
  }

  /**
   * Take the bodies away: the sim carries the town on headlessly. A live raid goes to the dice
   * (as a time skip does), claims and path requests are dropped, and nothing more is applied to
   * the voxels until `hydrate()`.
   */
  dehydrate(): void {
    if (!this.hydrated) return;
    const raid = this.sim.state.cave.raid;
    if (raid && raid.live) {
      this.sim.report({ type: 'raidAbandon', id: raid.id, remaining: this.raidHost?.abandon() ?? 0 });
      this.handleEvents(this.sim.drainEvents(), true);
    }
    // A prop kicked a moment ago is on the books before the bodies go.
    for (const p of this.watchList()) this.checkDamage(p);
    this.handleEvents(this.sim.drainEvents(), true);
    this.awayJobs.clear();
    const jobs = this.sim.state.jobs;
    for (let i = 0; i < jobs.length; i++) if (jobs[i].prefabId >= 0) this.awayJobs.set(jobs[i].prefabId, jobs[i].missing);
    // What waits on a keeper may be the builders' by the time the bodies are back.
    for (const [prefabId, place] of this.placeByPrefab) {
      const waiting = untidyAt(this.sim.state, place);
      if (waiting > 0) this.awayJobs.set(prefabId, (this.awayJobs.get(prefabId) ?? 0) + waiting * PROP_COST);
    }
    this.noteTidied();
    this.hydrated = false;
    for (const a of this.actors) a.body.setGoal(null);
    this.actors.length = 0;
    this.claims.clear();
    this.propGaps.clear();
    this.fx.length = 0;
    this.unsubscribe?.();
    this.unsubscribeProps?.();
    this.unsubscribe = this.unsubscribeProps = null;
    this.setSimEmbodied(false);
    const left = this.sim.drainEvents();
    if (left.length > 0) this.handleEvents(left, true);
  }

  /** The realm made a new sim for this settlement (a rerolled realm): follow it from now on. */
  rebind(sim: VillageSim): void {
    if (this.hydrated) {
      // The old sim is gone: drop the bodies without reporting anything to it.
      this.raidHost?.abandon();
      this.hydrated = false;
      for (const a of this.actors) a.body.setGoal(null);
      this.actors.length = 0;
      this.claims.clear();
      this.unsubscribe?.();
      this.unsubscribeProps?.();
      this.unsubscribe = this.unsubscribeProps = null;
    }
    this.awayJobs.clear();
    this.fx.length = 0;
    this.sim = sim;
  }

  /**
   * Draw every crop, tree and vein as the sim has it, whatever was drawn before (a loaded save:
   * the sim is new and the voxels were laid without telling anyone). Works without bodies.
   */
  resyncNodes(): void {
    this.plotShown.length = this.treeShown.length = this.veinShown.length = 0;
    const S = this.sim.state;
    for (let i = 0; i < S.plots.length; i++) this.syncNode('plot', i);
    for (let i = 0; i < S.trees.length; i++) this.syncNode('tree', i);
    for (let i = 0; i < S.veins.length; i++) this.syncNode('vein', i);
    this.manifest.nodes.drainDamage();
    // The registry may hold other commissions now: look at every prefab again, and take the
    // damage that stands as known (the loaded sim has its jobs for it already).
    this.mine.length = 0;
    this.mineOf = -1;
    const list = this.watchList();
    // Props that lie about in a loaded session were kicked before it was saved: the loaded sim
    // has its tallies (and its jobs) for them already.
    for (const id of this.placeByPrefab.keys()) this.awaySeen.set(id, this.field.awayCount(id));
    for (let i = 0; i < list.length; i++) this.lastMissing[list[i].id] = this.missingOf(list[i]);
  }

  /** Bring every build job that was open when the bodies left to where the sim has it now. */
  private catchUpBuilds(): void {
    if (this.awayJobs.size === 0) return;
    const avoid = this.opts.avoid?.() ?? undefined;
    for (const [prefabId, was] of this.awayJobs) {
      const p = this.prefabs.prefabs[prefabId];
      if (!p) continue;
      const job = this.jobFor(prefabId);
      const have = this.missingOf(p);
      const want = job ? Math.min(have, job.missing) : 0;
      if (have <= want || was <= want) continue;
      // Walls first, then the furniture (PROP_COST each), exactly as a builder works. (What still
      // waits on the keeper is not in `have`, and is left lying.)
      const placed = this.prefabs.repairPrefab(p.id, want === 0 ? Infinity : have - want, avoid).length;
      this.stats.voxelsPlaced += placed;
      const owed = have - want - placed;
      if (want === 0) this.field.restoreForPrefab(p.id, Infinity, avoid, this.keepersShare(p));
      if (want === 0) this.opts.durability?.healBox(p.min, p.max);
      else if (owed >= PROP_COST && p.missingVoxels === 0) this.field.restoreForPrefab(p.id, Math.floor(owed / PROP_COST), avoid, this.keepersShare(p));
    }
    this.awayJobs.clear();
  }

  /** Remember how many props each keeper has righted so far (the bodies are about to leave). */
  private noteTidied(): void {
    this.tidiedThen.clear();
    const places = this.sim.state.places;
    for (const place of this.placeByPrefab.values()) this.tidiedThen.set(place, places[place]?.tidied ?? 0);
  }

  /**
   * The sibling of `catchUpBuilds` for the keepers: every prop the sim says was righted while
   * nobody watched goes back on its spot, lowest id first. Then the world and the sim's tally
   * are squared (a tally never claims more props than lie about).
   */
  private catchUpTidy(): void {
    const S = this.sim.state, avoid = this.opts.avoid?.() ?? undefined;
    for (const [prefabId, place] of this.placeByPrefab) {
      const then = this.tidiedThen.get(place);
      const done = then === undefined ? 0 : (S.places[place]?.tidied ?? 0) - then;
      if (done > 0) this.stats.propsTidied += this.field.tidyForPrefab(prefabId, done, this.hydrated ? this.bodyBoxes(avoid) : avoid).length;
      const away = this.field.awayCount(prefabId);
      this.awaySeen.set(prefabId, away);
      if (untidyAt(S, place) > away) this.reportUntidy(prefabId, place, away);
    }
    this.tidiedThen.clear();
  }

  /** Whole props of a prefab that lie away and are its keeper's to right (the sim's tally, never more than lie there). */
  private keepersShare(p: PrefabInfo): number {
    const place = this.placeByPrefab.get(p.id);
    if (!place) return 0;
    const waiting = untidyAt(this.sim.state, place);
    return waiting > 0 ? Math.min(waiting, this.field.awayCount(p.id)) : 0;
  }

  private reportUntidy(prefabId: number, place: PlaceId, count: number): void {
    const p = this.prefabs.prefabs[prefabId];
    const prop = this.field.nearestShattered(prefabId, (p.min.x + p.max.x) / 2, (p.min.y + p.max.y) / 2, (p.min.z + p.max.z) / 2);
    const c = prop ? this.field.centerOf(prop.id) : { x: (p.min.x + p.max.x) / 2, z: (p.min.z + p.max.z) / 2 };
    this.sim.report({ type: 'untidy', place, count, prefabId, name: p.name, x: Math.floor(c.x), z: Math.floor(c.z), cost: PROP_COST });
  }

  /**
   * Square the sim's tally with the props of one prefab: a prop kicked since the last look joins
   * it (the sim refuses when nobody keeps the place, and the prop is damage at once); one that
   * the hammer, a builder or a blow took care of leaves it.
   */
  private syncUntidy(p: PrefabInfo): void {
    const place = this.placeByPrefab.get(p.id);
    if (!place) return;
    const away = this.field.awayCount(p.id), seen = this.awaySeen.get(p.id) ?? 0;
    if (away === seen && away === 0) return;
    const waiting = untidyAt(this.sim.state, place);
    const want = Math.min(away, waiting + Math.max(0, away - seen));
    this.awaySeen.set(p.id, away);
    if (want !== waiting) this.reportUntidy(p.id, place, want);
  }

  private jobFor(prefabId: number): BuildJob | null {
    const jobs = this.sim.state.jobs;
    for (let i = 0; i < jobs.length; i++) if (jobs[i].prefabId === prefabId) return jobs[i];
    return null;
  }

  private setSimEmbodied(on: boolean): void {
    if (this.opts.embody) this.opts.embody(on);
    else this.sim.setEmbodied(on);
  }

  dispose(): void {
    this.unsubscribe?.();
    this.unsubscribeProps?.();
    this.unsubscribe = this.unsubscribeProps = null;
    this.unsubscribeMissing();
    if (this.ownPaths) this.paths.dispose();
  }

  /** Index into SPEEDS. */
  get speedIndex(): number {
    return this.clock.speedIndex;
  }

  set speedIndex(i: number) {
    this.clock.speedIndex = i;
  }

  get speed(): number {
    return SPEEDS[this.speedIndex];
  }

  /** Start over with a brand-new village (Shift+G). The voxel world is left as it is. */
  restart(seed: number): void {
    if (this.external) throw new Error('VillageRuntime.restart: the realm owns this sim (use rebind)');
    this.seed = seed;
    this.raidHost?.abandon();
    this.sim = createVillageSim({ seed, layout: this.manifest.layout, config: this.opts.config });
    this.attach();
  }

  /** Embody every villager where the sim says they are and draw every node. */
  private attach(): void {
    this.setSimEmbodied(true);
    // Whatever fired before the bodies existed belongs to whoever keeps the town's society.
    const queued = this.sim.drainEvents();
    if (queued.length > 0) this.opts.ingest?.(queued);
    this.claims.clear();
    this.acc = 0;
    for (const a of this.actors) {
      a.claim = null;
      a.legKey = null;
      a.spotKey = '';
      a.site = null;
      a.blocked = false;
      a.override = false;
    }
    this.placeAll();
    this.plotShown.length = this.treeShown.length = this.veinShown.length = 0;
    const S = this.sim.state;
    for (let i = 0; i < S.plots.length; i++) this.syncNode('plot', i);
    for (let i = 0; i < S.trees.length; i++) this.syncNode('tree', i);
    for (let i = 0; i < S.veins.length; i++) this.syncNode('vein', i);
    for (const p of this.watchList()) this.lastMissing[p.id] = 0; // any standing damage is re-reported
    this.watchAll = true;
    this.reconcile();
  }

  /** Teleport every body to where the sim believes its villager is. */
  placeAll(): void {
    const S = this.sim.state;
    for (const a of this.actors) {
      const v = S.villagers[a.vid];
      a.body.setGoal(null);
      a.legKey = null;
      a.spotKey = '';
      let cell: Cell | null = null;
      if (!v.travel) cell = this.activitySpot(a, v);
      if (!cell) {
        const p = villagerPosition(v, S.minute);
        cell = this.groundNear(Math.round(p.x), Math.round(p.z));
      }
      a.body.placeAt(cell);
    }
  }

  // ------------------------------------------------------------------ frame

  update(dt: number): void {
    const steps = this.beginFrame(dt);
    if (steps === 0) return;
    for (let s = 0; s < steps; s++) {
      if (this.ownPaths) this.paths.update(steps > 1 ? 1 : 1.5);
      this.stepBodies(dt);
    }
    this.endFrame(dt);
  }

  /**
   * First third of a frame: the clock (when this runtime owns it) and the sim's instructions.
   * Returns how many body sub-steps the frame needs (0 = no bodies). The realm, which owns the
   * clock and the path service, calls the three parts itself for every hydrated town.
   */
  beginFrame(dt: number): number {
    const speed = this.speed;
    this.frameAt = now();
    if (this.blameTimer > 0) this.blameTimer -= dt;
    if (!this.hydrated) {
      this.simMs = this.npcMs = 0;
      return 0;
    }
    if (speed > 0 && !this.external) {
      this.acc += dt * MINUTES_PER_SECOND * speed;
      let ticks = Math.floor(this.acc);
      this.acc -= ticks;
      if (ticks > 40) ticks = 40;
      for (let i = 0; i < ticks; i++) {
        this.sim.tick(1);
        this.handleEvents(this.sim.drainEvents());
      }
    }
    this.reconcile();
    const t1 = now();
    this.simMs = t1 - this.frameAt;
    this.frameAt = t1;
    // Bodies walk in real time; at xN the frame is sub-stepped so they keep up with the clock.
    return Math.max(1, speed);
  }

  /** One body sub-step (after the path service has had its turn). */
  stepBodies(dt: number): void {
    for (const a of this.actors) {
      a.body.update(dt);
      this.handleBody(a);
    }
    if (this.speed > 0) {
      this.builders(dt);
      this.keepers(dt);
    }
  }

  /** Last third of a frame: damage, the nodes and what the player's work did to them. */
  endFrame(dt: number): void {
    this.watchTimer -= dt;
    if (this.watchTimer <= 0) {
      this.watchTimer = 0.35;
      this.watchDamage();
    }
    this.nodeTimer -= dt;
    this.nodeDamage();
    this.harvestProgress();
    if (this.nodeTimer <= 0) {
      this.nodeTimer = 1;
      this.manifest.nodes.tick();
    }
    this.npcMs = now() - this.frameAt;
  }

  drainFx(): RuntimeFx[] {
    const out = this.fx;
    this.fx = [];
    return out;
  }

  /** Jump the clock to the next occurrence of minute-of-day `mod` (N = skip to dawn / dusk). */
  skipTo(mod: number): void {
    if (this.external) throw new Error('VillageRuntime.skipTo: the realm owns this clock');
    const S = this.sim.state;
    let delta = mod - (((S.minute % DAY) + DAY) % DAY);
    if (delta <= 0) delta += DAY;
    this.beginSkip();
    for (let left = delta; left > 0; left -= 30) {
      this.sim.tick(Math.min(30, left));
      this.handleEvents(this.sim.drainEvents(), true);
    }
    this.endSkip();
  }

  /** The clock is about to jump: a live raid goes to the dice and the bodies let go of the sim. */
  beginSkip(): void {
    if (!this.hydrated) return;
    const raid = this.sim.state.cave.raid;
    if (raid && raid.live) {
      // Nobody will be watching: the surviving raiders are settled by the dice.
      this.sim.report({ type: 'raidAbandon', id: raid.id, remaining: this.raidHost?.abandon() ?? 0 });
      this.handleEvents(this.sim.drainEvents(), true);
    }
    // A prop kicked a moment ago is on the books before the clock jumps.
    for (const p of this.watchList()) this.checkDamage(p);
    this.handleEvents(this.sim.drainEvents(), true);
    this.noteTidied();
    this.setSimEmbodied(false);
  }

  /** The clock has landed: every body is put where the sim now has its villager. */
  endSkip(): void {
    if (!this.hydrated) return;
    this.catchUpTidy();
    this.setSimEmbodied(true);
    for (const a of this.actors) {
      this.release(a);
      a.site = null;
      a.blocked = false;
      a.override = false;
    }
    this.placeAll();
    this.reconcile();
  }

  /** The voxel world was restored to pristine (G): the economy carries on, the damage is gone. */
  onWorldReset(): void {
    this.sim.report({ type: 'worldReset' });
    this.awayJobs.clear();
    if (!this.hydrated) return; // the realm's bridge drains a headless town's events
    this.handleEvents(this.sim.drainEvents());
    if (!this.external) this.field.reset();
    for (const id of this.placeByPrefab.keys()) this.awaySeen.set(id, this.field.awayCount(id));
    for (const p of this.watchList()) this.lastMissing[p.id] = this.missingOf(p);
    this.plotShown.length = this.treeShown.length = this.veinShown.length = 0;
    const S = this.sim.state;
    for (let i = 0; i < S.plots.length; i++) this.syncNode('plot', i);
    for (let i = 0; i < S.trees.length; i++) this.syncNode('tree', i);
    for (let i = 0; i < S.veins.length; i++) this.syncNode('vein', i);
    this.manifest.nodes.drainDamage();
    for (const a of this.actors) {
      a.site = null;
      a.blocked = false;
    }
  }

  // ------------------------------------------------------------------ sim events

  private handleEvents(events: SimEvent[], headless = false): void {
    if (events.length > 0) {
      this.opts.ingest?.(events);
      this.onSimEvents?.(events, headless);
    }
    for (const e of events) {
      switch (e.type) {
        case 'forceArrive': {
          if (headless) break;
          const a = this.actors[e.vid];
          if (!a) break;
          const v = this.sim.state.villagers[e.vid];
          this.stats.forcedArrivals++;
          a.legKey = null;
          a.blocked = false;
          if (a.override) break; // mid-fight: the brain has the body, the sim catches up after
          const head = v.plan[0];
          const toSite = !!head && (head.k === 'repair' || (head.k === 'go' && (head.purpose === 'repair' || head.purpose === 'build')));
          const cell = this.travelCell(a, v, e.x, e.z, e.place, e.node, toSite ? 'repair' : '');
          a.body.setGoal(null);
          a.body.hopTo(cell);
          break;
        }
        case 'nodeChanged':
          this.syncNode(e.kind, e.id);
          break;
        case 'jobClosed': {
          // However the job ended (builders, backstop, or a headless skip), the world must match.
          const p = this.prefabs.prefabs[e.job.prefabId];
          if (p && p.missingVoxels > 0 && (e.forced || headless)) {
            const placed = this.prefabs.repairPrefab(p.id, Infinity, this.opts.avoid?.() ?? undefined).length;
            this.stats.voxelsPlaced += placed;
            if (e.forced) this.stats.forcedRepairs++;
          }
          // The furniture comes back with the walls. (Villagers caught inside are pushed out by
          // their own bodies; a prop the player stands in stays down and is reported again.)
          if (p && (e.forced || headless)) this.field.restoreForPrefab(p.id, Infinity, this.opts.avoid?.() ?? undefined, this.keepersShare(p));
          if (p) {
            this.opts.durability?.healBox(p.min, p.max); // the cracks go with the last of the holes
            this.lastMissing[p.id] = p.missingVoxels;
            this.watch.add(p.id); // shattered furniture left standing is reported again
          }
          for (const a of this.actors) if (this.sim.state.villagers[a.vid].jobId < 0) a.site = null;
          break;
        }
        case 'tidyHandedOver': {
          // The keeper never came: those props are the builders' now, and the sim has the job.
          const p = this.prefabs.prefabs[e.prefabId];
          if (p) this.lastMissing[p.id] = this.missingOf(p);
          break;
        }
        case 'shout':
          if (!headless) this.fx.push({ type: 'emote', vid: e.vid, kind: e.kind === 'hurt' ? 'hurt' : e.kind === 'alarm' ? 'alert' : 'blocked', seconds: 3 });
          break;
        case 'wagesPaid':
          if (!headless) for (const a of this.actors) this.fx.push({ type: 'emote', vid: a.vid, kind: 'coin', seconds: 4 });
          break;
        case 'dayStarted':
          this.fx.push({ type: 'day', day: e.day });
          break;
        case 'raidStarted':
          if (!headless && this.raidHost && this.raidHost.start(e)) this.sim.report({ type: 'raidLive', id: e.id });
          this.fx.push({ type: 'sim', event: e, headless });
          break;
        case 'raidEnded':
          this.raidHost?.end(e);
          this.fx.push({ type: 'sim', event: e, headless });
          break;
        case 'alarmChanged':
        case 'xpGained':
        case 'chamberCleared':
        case 'caveRespawn':
          this.fx.push({ type: 'sim', event: e, headless });
          break;
        default:
          break;
      }
    }
  }

  // ------------------------------------------------------------------ villagers -> bodies

  /** Make every body pursue what its villager is doing right now (state-driven, idempotent). */
  private reconcile(): void {
    const S = this.sim.state;
    for (const a of this.actors) {
      const v = S.villagers[a.vid];
      if (a.override) {
        a.action = v.action;
        continue;
      }
      // Freed: the bailiff unlocks the door (a body cannot path through intact bars).
      if (v.action !== 'jailed' && v.action !== 'ko' && !a.body.hopping && this.inCell(a) && this.field.allIntact(this.barTag)) {
        a.body.hopTo(this.manifest.jail.front, 0.5);
        a.legKey = null;
        a.spotKey = '';
        continue;
      }
      const t = v.travel;
      if (t) {
        const key = `${t.start}:${t.x}:${t.z}`;
        if (a.legKey !== key) {
          a.legKey = key;
          a.legDone = false;
          a.blocked = false;
          a.spotKey = '';
          const cell = this.travelCell(a, v, t.x, t.z, t.place, t.node, t.purpose);
          a.body.setGoal(cell, { fallback: [cell] });
        }
        a.action = v.action;
        a.focus = null;
        continue;
      }
      a.legKey = null;
      a.action = v.action;
      if (v.action === 'repair' && v.jobId >= 0) continue; // builders() drives the body
      if (v.action === 'tidy') continue; // keepers() does
      a.site = null;
      const spot = this.activitySpot(a, v);
      if (spot) {
        const key = cellKey(spot);
        if (a.spotKey !== key) {
          a.spotKey = key;
          const at = a.body.cell();
          if (at.x !== spot.x || at.z !== spot.z || at.y !== spot.y) a.body.setGoal(spot, { fallback: [spot] });
        }
      }
      a.focus = this.focusOf(v);
    }
  }

  private handleBody(a: Actor): void {
    const events = a.body.drainEvents();
    if (events.length === 0) return;
    const v = this.sim.state.villagers[a.vid];
    for (const e of events) {
      if (e.type === 'arrived') {
        if (a.legKey && !a.legDone && v.travel) {
          a.legDone = true;
          a.blocked = false;
          this.stats.arrivals++;
          this.sim.report({ type: 'arrived', vid: a.vid });
          // The sim moves the villager on at its next tick; reconcile() picks that up.
        }
      } else if (e.type === 'blocked') {
        if (!a.legKey || a.legDone || a.blocked) continue;
        a.blocked = true;
        this.stats.blockedReports++;
        // Whose missing blocks are in the way? Look around the body and around the goal.
        const p =
          this.prefabs.nearestDamaged(e.at.x + 0.5, e.at.y + 0.5, e.at.z + 0.5, 20) ??
          this.prefabs.nearestDamaged(e.goal.x + 0.5, e.goal.y + 0.5, e.goal.z + 0.5, 20);
        // (A prefab that is only cracked blocks nobody: it needs no job.)
        if (p && p.kind !== 'wild' && !e.trapped && p.missingVoxels > 0) {
          const m = this.prefabs.nearestMissing(p.id, e.at.x, e.at.y, e.at.z);
          this.sim.report({ type: 'pathBlocked', vid: a.vid, prefabId: p.id, name: p.name, x: m?.x ?? e.at.x, z: m?.z ?? e.at.z });
        } else {
          this.sim.report({ type: 'stuck', vid: a.vid }); // nothing to repair: the sim snaps the leg
        }
        this.handleEvents(this.sim.drainEvents());
      } else if (e.type === 'fell') {
        this.fx.push({ type: 'emote', vid: a.vid, kind: 'hurt', seconds: 2 });
      }
    }
  }

  // ------------------------------------------------------------------ where things are

  private place(id: PlaceId | string | null | undefined): RegionPlace | null {
    return id ? (this.manifest.places as Record<string, RegionPlace | undefined>)[id] ?? null : null;
  }

  private release(a: Actor): void {
    if (a.claim && this.claims.get(a.claim) === a.vid) this.claims.delete(a.claim);
    a.claim = null;
  }

  /** First free cell of `list` (starting at a per-villager offset); shares when all are taken. */
  private claimSpot(a: Actor, list: readonly Vec3i[]): Cell {
    const n = list.length;
    const start = a.vid % n;
    for (let i = 0; i < n; i++) {
      const c = list[(start + i) % n];
      const key = cellKey(c);
      const owner = this.claims.get(key);
      if (owner === undefined || owner === a.vid) {
        if (a.claim !== key) {
          this.release(a);
          this.claims.set(key, a.vid);
          a.claim = key;
        }
        return this.standable(c);
      }
    }
    this.release(a);
    return this.standable(list[start]);
  }

  /** The cell itself when a body can stand there right now, else the nearest one that works. */
  private standable(c: Vec3i): Cell {
    if (isStandable(this.world, c.x, c.y, c.z)) return { x: c.x, y: c.y, z: c.z };
    return nearestStandable(this.world, c.x, c.y, c.z, 6) ?? { x: c.x, y: c.y, z: c.z };
  }

  /** Lowest standable cell in / near a column (street level, not the roof above it). */
  private groundNear(x: number, z: number, avoidBlueprint = false): Cell {
    const w = this.world;
    for (let r = 0; r <= 8; r++) {
      let best: Cell | null = null, bestD = Infinity;
      for (let dz = -r; dz <= r; dz++)
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const cx = x + dx, cz = z + dz;
          if (cx < 1 || cz < 1 || cx >= w.sizeX - 1 || cz >= w.sizeZ - 1) continue;
          for (let y = 2; y < w.sizeY - 3; y++) {
            if (!isStandable(w, cx, y, cz)) continue;
            // Never stand where the blueprint wants a block back (the builder would be entombed).
            if (avoidBlueprint && (this.prefabs.blueprintAt(cx, y, cz) !== 0 || this.prefabs.blueprintAt(cx, y + 1, cz) !== 0)) break;
            // ... nor where a shattered prop is about to be put back.
            if (avoidBlueprint && this.propGaps.size > 0 && (this.propGaps.has(w.index(cx, y, cz)) || this.propGaps.has(w.index(cx, y + 1, cz)))) break;
            const d = dx * dx + dz * dz + Math.abs(y - this.feetY) * 3;
            if (d < bestD) (bestD = d), (best = { x: cx, y, z: cz });
            break;
          }
        }
      if (best) return best;
    }
    return nearestStandable(w, x, w.surfaceY(x, z) + 1, z, 8) ?? { x, y: w.surfaceY(x, z) + 1, z };
  }

  private nodeCell(a: Actor, node: NodeRef, k = 0): Cell {
    const N = this.manifest.nodes;
    if (node.kind === 'plot') return this.standable(N.plotCell(node.id, k));
    if (node.kind === 'tree') {
      const b = N.treeBase(node.id);
      const sides = a.vid % 2 === 0 ? [[1, 0], [0, 1], [-1, 0], [0, -1]] : [[-1, 0], [0, -1], [1, 0], [0, 1]];
      for (const [dx, dz] of sides) if (isStandable(this.world, b.x + dx, b.y, b.z + dz)) return { x: b.x + dx, y: b.y, z: b.z + dz };
      return this.groundNear(b.x + 1, b.z);
    }
    const v = this.manifest.layout.veins[node.id];
    return this.groundNear(Math.round(v.x), Math.round(v.z));
  }

  private placeSpot(a: Actor, v: Villager, id: PlaceId | string, workish: boolean): Cell | null {
    const p = this.place(id);
    if (!p) return null;
    // A bed to sleep in and a seat to eat at, where the building has them; else its free floor.
    const rest = v.action === 'sleep' ? p.beds : v.action === 'eat' ? p.seats : undefined;
    const list = workish && p.work.length ? p.work : rest && rest.length ? rest : p.inside.length ? p.inside : [p.arrive];
    return this.claimSpot(a, list);
  }

  /** Where a travel leg should physically end. */
  private travelCell(a: Actor, v: Villager, x: number, z: number, place?: PlaceId, node?: NodeRef, purpose = ''): Cell {
    if (node) return this.nodeCell(a, node);
    if (purpose === 'repair' || purpose === 'build') {
      const site = v.jobId >= 0 ? this.job(v.jobId) : null;
      if (site && site.prefabId >= 0) {
        this.release(a);
        return this.siteCell(a, site);
      }
    }
    if (place) {
      const workish = place === v.work && v.planKind === 'work';
      const spot = this.placeSpot(a, v, place, workish);
      if (spot) return spot;
    }
    this.release(a);
    // A point in the open: a build site or a patrol post.
    const job = v.jobId >= 0 ? this.job(v.jobId) : null;
    if (job) return this.siteCell(a, job);
    return this.groundNear(Math.round(x), Math.round(z));
  }

  /** Where the villager should stand for what it is doing now (null = stay put). */
  private activitySpot(a: Actor, v: Villager): Cell | null {
    const node = v.actionNode;
    if (node) {
      let k = 0;
      if (node.kind === 'plot') {
        const head = v.plan[0];
        const frac = head && head.k === 'work' && head.total > 0 ? 1 - head.left / head.total : 0;
        const n = this.manifest.nodes.plots[node.id]?.cells.length ?? 1;
        k = v.action === 'tend' ? (this.sim.state.minute >> 2) * 7 + a.vid * 13 : Math.floor(frac * (n - 1));
      }
      this.release(a);
      return this.nodeCell(a, node, k);
    }
    if (v.action === 'patrol' || v.action === 'investigate' || v.action === 'ko') return null;
    if (v.action === 'jailed') return this.jailSpot(a);
    if (v.action === 'court') {
      const c = this.courtSpot(a);
      if (c) return this.claimSpot(a, [c]);
    }
    const place = v.actionPlace ?? v.at;
    if (!place) return null;
    const station = place === v.work ? this.place(place)?.stations?.[v.action] : undefined;
    if (station) return this.claimSpot(a, [station.stand]);
    return this.placeSpot(a, v, place, WORK_AT_PLACE.has(v.action) && place === v.work);
  }

  private inCell(a: Actor): boolean {
    const c = this.manifest.jail.cell, b = a.body.position;
    return Math.abs(b.x - (c.x + 0.5)) <= 1.6 && Math.abs(b.z - (c.z + 0.5)) <= 1.6 && Math.abs(b.y - c.y) < 2;
  }

  /** An inmate walks to the barred door, is put inside, and keeps to his own corner of the cell. */
  private jailSpot(a: Actor): Cell {
    const J = this.manifest.jail, inmates = this.sim.state.justice.inmates;
    let k = 0;
    for (let i = 0; i < inmates.length; i++) if (inmates[i].vid === a.vid) k = i;
    const off = JAIL_SLOTS[k % JAIL_SLOTS.length];
    const cell = { x: J.cell.x + off.x, y: J.cell.y, z: J.cell.z + off.z };
    if (this.inCell(a) || !this.field.allIntact(this.barTag)) return cell;
    const b = a.body.position;
    if (Math.hypot(b.x - (J.front.x + 0.5), b.z - (J.front.z + 0.5)) < 1.8 && Math.abs(b.y - J.front.y) < 1.5) {
      this.release(a);
      a.body.hopTo(cell, 0.5);
      a.spotKey = cellKey(cell);
      return cell;
    }
    return J.front;
  }

  /** Court is in session: the magistrate behind the desk, the accused before it, the bailiff at his elbow. */
  private courtSpot(a: Actor): Cell | null {
    const cases = this.sim.state.justice.cases, C = this.manifest.court;
    for (let i = cases.length - 1; i >= 0; i--) {
      const c = cases[i];
      if (c.state !== 'summoned' && c.state !== 'hearing') continue;
      if (c.magistrate === a.vid) return C.bench;
      if (c.suspect === a.vid) return C.dock;
      if (c.bailiff === a.vid) return { x: C.dock.x + 2, y: C.dock.y, z: C.dock.z + 1 };
      return null;
    }
    return null;
  }

  private focusOf(v: Villager): { x: number; y: number; z: number } | null {
    if (v.action === 'court') {
      const C = this.manifest.court, cases = this.sim.state.justice.cases;
      for (let i = cases.length - 1; i >= 0; i--) {
        const c = cases[i];
        if (c.state !== 'summoned' && c.state !== 'hearing') continue;
        const at = c.magistrate === v.id ? C.dock : C.bench;
        return { x: at.x + 0.5, y: at.y + 1.4, z: at.z + 0.5 };
      }
    }
    const N = this.manifest.nodes, node = v.actionNode;
    if (node) {
      if (node.kind === 'tree') {
        const b = N.treeBase(node.id);
        return { x: b.x + 0.5, y: b.y + 1.2, z: b.z + 0.5 };
      }
      if (node.kind === 'vein') {
        const f = N.veinFace(node.id);
        return { x: f.x + 0.5, y: f.y + 0.3, z: f.z + 0.5 };
      }
      return null;
    }
    const p = this.place(v.actionPlace ?? v.at);
    const station = p && p.id === v.work ? p.stations?.[v.action] : undefined;
    if (station) return { x: station.look.x + 0.5, y: station.look.y + 0.5, z: station.look.z + 0.5 };
    if (p && p.look && WORK_AT_PLACE.has(v.action) && p.id === v.work) return { x: p.look.x + 0.5, y: p.look.y + 0.5, z: p.look.z + 0.5 };
    return null;
  }

  // ------------------------------------------------------------------ builders

  private job(id: number): BuildJob | null {
    const jobs = this.sim.state.jobs;
    for (let i = 0; i < jobs.length; i++) if (jobs[i].id === id) return jobs[i];
    return null;
  }

  /** A safe cell beside the job's nearest missing block. */
  private siteCell(a: Actor, job: BuildJob): Cell {
    const b = a.body.position;
    const m = job.prefabId >= 0 ? this.prefabs.nearestMissing(job.prefabId, b.x, b.y, b.z) : null;
    a.site = m;
    // Nothing missing but furniture: head for the nearest broken prop (the job's x / z may be stale).
    const prop = !m && job.prefabId >= 0 ? this.field.nearestShattered(job.prefabId, b.x, b.y, b.z) : null;
    if (prop) {
      const c = this.field.centerOf(prop.id);
      return this.groundNear(Math.floor(c.x) + (a.vid % 2 === 0 ? 2 : -2), Math.floor(c.z) + (a.vid % 2 === 0 ? 1 : -1), true);
    }
    const x = m ? m.x : Math.round(job.x), z = m ? m.z : Math.round(job.z);
    // Two builders take opposite sides of the hole.
    const side = a.vid % 2 === 0 ? 2 : -2;
    return this.groundNear(x + side, z + (a.vid % 2 === 0 ? 1 : -1), true);
  }

  private builders(dt: number): void {
    const S = this.sim.state, cfg = this.sim.config;
    for (const a of this.actors) {
      const v = S.villagers[a.vid];
      if (v.action !== 'repair' || v.jobId < 0 || v.travel || a.override) {
        a.swing = 0;
        continue;
      }
      const job = this.job(v.jobId);
      if (!job || job.prefabId < 0) continue;
      const prefab = this.prefabs.prefabs[job.prefabId];
      if (!prefab) continue;
      const b = a.body.position;
      const spare = this.keepersShare(prefab);
      const propsDown = this.field.shatteredCount(prefab.id) - spare;
      if (prefab.missingVoxels <= 0 && propsDown === 0) {
        this.sim.report({ type: 'repairProgress', jobId: job.id, missing: 0 });
        this.handleEvents(this.sim.drainEvents());
        continue;
      }
      // Walk to the next hole when the nearest missing block is out of reach.
      let m: Vec3i | null = null;
      if (prefab.missingVoxels > 0) {
        if (!a.site || this.world.getBlock(a.site.x, a.site.y, a.site.z) === this.prefabs.blueprintAt(a.site.x, a.site.y, a.site.z)) {
          a.site = this.prefabs.nearestMissing(prefab.id, b.x, b.y, b.z);
        }
        m = a.site;
      } else a.site = null;
      // The walls are whole (or no hole can be found): the nearest broken prop is the site.
      let prop: FieldProp | null = null;
      if (!m && propsDown > 0) {
        prop = this.field.nearestShattered(prefab.id, b.x, b.y, b.z);
        if (prop) {
          const c = this.field.centerOf(prop.id);
          m = { x: Math.floor(c.x), y: Math.floor(c.y), z: Math.floor(c.z) };
        }
      }
      if (!m) continue;
      a.focus = { x: m.x + 0.5, y: m.y + 0.5, z: m.z + 0.5 };
      const far = Math.hypot(m.x + 0.5 - b.x, m.z + 0.5 - b.z);
      if (far > 9 && !a.body.moving) {
        const cell = this.groundNear(m.x + (a.vid % 2 === 0 ? 2 : -2), m.z, true);
        const key = cellKey(cell);
        if (a.spotKey !== key) {
          a.spotKey = key;
          a.body.setGoal(cell, { fallback: [cell] });
        }
      }
      if (a.body.moving && far > 9) continue;

      let rate = repairRate(cfg, prefab.missingVoxels); // per sim-minute
      if (v.carry.wood <= 0) rate /= 2;
      if (!v.hasTool) rate /= cfg.noToolFactor;
      if (v.hunger >= cfg.hungerStarving) rate /= 2;
      a.repairBudget += rate * MINUTES_PER_SECOND * dt;
      a.swing += dt;
      if (a.swing < SWING_SECONDS) continue;
      a.swing -= SWING_SECONDS;
      const n = Math.floor(a.repairBudget);
      if (n <= 0) continue;
      const avoid = this.opts.avoid?.() ?? undefined;
      let placed = prop ? [] : this.prefabs.repairNear(m.x + 0.5, m.y + 0.5, m.z + 0.5, 3, n, avoid);
      if (!prop && placed.length === 0) placed = this.prefabs.repairPrefab(prefab.id, n, avoid);
      // No voxel to place this swing: put one piece of furniture back instead.
      const mended = placed.length === 0 && propsDown > 0 ? this.field.restoreForPrefab(prefab.id, 1, this.bodyBoxes(avoid), spare)[0] : undefined;
      a.repairBudget -= placed.length || n; // nothing placeable (player in the way): do not bank it
      if (placed.length > 0) {
        this.stats.voxelsPlaced += placed.length;
        const first = placed[0];
        this.fx.push({ type: 'strike', vid: a.vid, action: 'repair', x: first.x + 0.5, y: first.y + 0.5, z: first.z + 0.5, placed: placed.length });
        for (let i = 0; i < placed.length; i += 2) this.fx.push({ type: 'placed', x: placed[i].x + 0.5, y: placed[i].y + 0.5, z: placed[i].z + 0.5 });
      } else if (mended) {
        this.stats.propsRestored++;
        const c = this.field.centerOf(mended.id);
        this.fx.push({ type: 'strike', vid: a.vid, action: 'repair', x: c.x, y: c.y, z: c.z, placed: PROP_COST });
        this.fx.push({ type: 'placed', x: c.x, y: c.y, z: c.z });
      }
      const left = this.missingOf(prefab);
      this.lastMissing[prefab.id] = left;
      this.sim.report({ type: 'repairProgress', jobId: job.id, missing: left });
      this.reportIntegrity(prefab);
      this.handleEvents(this.sim.drainEvents());
    }
  }

  // ------------------------------------------------------------------ keepers

  /**
   * A keeper whose place is untidy walks to where each knocked-over prop lies, spends
   * `tidyMinPerProp` sim minutes over it and puts it back on its spot (never onto a body: then
   * the keeper waits). A prop the keeper cannot get to is righted all the same after three times
   * as long, so a stool kicked onto a roof does not hold up the day.
   */
  private keepers(dt: number): void {
    const S = this.sim.state, need = this.sim.config.tidyMinPerProp;
    for (const a of this.actors) {
      const v = S.villagers[a.vid];
      if (v.action !== 'tidy' || v.travel || a.override || !v.actionPlace) {
        a.tidy = 0;
        continue;
      }
      const place = v.actionPlace;
      let prefabId = -1;
      for (const [id, at] of this.placeByPrefab) if (at === place) prefabId = id;
      const b = a.body.position;
      const prop = prefabId >= 0 ? this.field.nearestAway(prefabId, b.x, b.y, b.z) : null;
      if (!prop || !prop.away) {
        // Nothing lies about any more (the hammer, a blow): the tally is wrong, not the room.
        if (prefabId >= 0) this.reportUntidy(prefabId, place, 0);
        else this.sim.report({ type: 'untidy', place, count: 0, prefabId: -1, name: '', x: 0, z: 0, cost: PROP_COST });
        a.tidy = 0;
        continue;
      }
      const lies = prop.away.pos;
      a.focus = { x: lies.x, y: lies.y + 0.4, z: lies.z };
      const near = Math.hypot(lies.x - b.x, lies.z - b.z) <= 1.9 && Math.abs(lies.y - b.y) < 2.5;
      if (!near) {
        const cell = this.groundNear(Math.floor(lies.x), Math.floor(lies.z), true);
        const key = `tidy:${cellKey(cell)}`;
        if (a.spotKey !== key) {
          a.spotKey = key;
          this.release(a);
          a.body.setGoal(cell, { fallback: [cell] });
        }
      }
      if (!near && a.body.moving) continue;
      a.tidy += MINUTES_PER_SECOND * dt;
      if (a.tidy < (near ? need : need * 3)) continue;
      const avoid = this.opts.avoid?.() ?? undefined;
      if (!this.field.restore(prop.id, this.bodyBoxes(avoid))) {
        a.tidy = Math.max(0, need - 1); // somebody stands on its spot: look again in a moment
        continue;
      }
      a.tidy = 0;
      a.spotKey = '';
      this.stats.propsTidied++;
      this.awaySeen.set(prefabId, this.field.awayCount(prefabId));
      const c = this.field.centerOf(prop.id);
      this.fx.push({ type: 'strike', vid: a.vid, action: 'tidy', x: c.x, y: c.y, z: c.z, placed: 0 });
      this.sim.report({ type: 'tidied', place, vid: a.vid });
      this.handleEvents(this.sim.drainEvents());
    }
  }

  // ------------------------------------------------------------------ damage watcher

  /**
   * Repair work a prefab needs: its missing voxels plus PROP_COST for each of its props that is
   * in pieces, or away from home and not waiting on its keeper.
   */
  private missingOf(p: PrefabInfo): number {
    return p.missingVoxels + PROP_COST * (this.field.shatteredCount(p.id) - this.keepersShare(p));
  }

  /** Boxes a restored prop must not close around: the player and every villager's body. */
  private bodyBoxes(player?: AABB): AABB[] {
    const out: AABB[] = player ? [player] : [];
    for (const a of this.actors) {
      const p = a.body.position;
      out.push({ minX: p.x - NPC_RADIUS, minY: p.y, minZ: p.z - NPC_RADIUS, maxX: p.x + NPC_RADIUS, maxY: p.y + NPC_HEIGHT, maxZ: p.z + NPC_RADIUS });
    }
    return out;
  }

  private reportIntegrity(p: PrefabInfo): void {
    const place = this.placeByPrefab.get(p.id);
    if (place) this.sim.report({ type: 'placeIntegrity', place, integrity: Math.round(this.prefabs.integrity(p.id) * 1000) });
  }

  private watchDamage(): void {
    const list = this.watchList();
    let reported = false;
    if (this.watchAll || !this.watchIncremental) {
      this.watch.clear();
      this.watchAll = false;
      this.watched = this.prefabs.prefabs.length;
      for (let i = 0; i < list.length; i++) if (this.checkDamage(list[i])) reported = true;
    } else if (this.watch.size > 0 || this.watched < this.prefabs.prefabs.length) {
      // Only what changed, plus anything registered since the last pass, in id order (the order
      // a full pass reports in). `checkDamage` drops what is not this settlement's.
      const all = this.prefabs.prefabs;
      for (let i = this.watched; i < all.length; i++) this.watch.add(i);
      this.watched = all.length;
      const ids = this.watchIds;
      ids.length = 0;
      for (const id of this.watch) ids.push(id);
      this.watch.clear();
      ids.sort((a, b) => a - b);
      for (let i = 0; i < ids.length; i++) {
        const p = all[ids[i]];
        if (p && this.checkDamage(p)) reported = true;
      }
    }
    if (reported) this.handleEvents(this.sim.drainEvents());
  }

  /**
   * The Siege Yard is there to be shot at: damage to its target walls, and to the ground a blast
   * digs around them, is nobody's crime (the builders still mend it).
   */
  private onRange(p: PrefabInfo, x: number, z: number): boolean {
    if (isSiegeWall(p.name)) return true;
    if (p.kind !== 'ground') return false;
    this.ranges ??= this.prefabs.prefabs.filter((q) => isSiegeWall(q.name) && this.owns(q));
    for (const q of this.ranges) if (x >= q.min.x - RANGE_MARGIN && x <= q.max.x + RANGE_MARGIN && z >= q.min.z - RANGE_MARGIN && z <= q.max.z + RANGE_MARGIN) return true;
    return false;
  }

  /** Report a prefab whose repair work changed since it was last looked at. True when it had. */
  private checkDamage(p: PrefabInfo): boolean {
    if (p.kind === 'wild' || !this.owns(p)) return false;
    this.syncUntidy(p);
    const was = this.lastMissing[p.id], is = this.missingOf(p);
    if (was === is) return false;
    this.lastMissing[p.id] = is;
    const hint = this.lastDamageAt[p.id] ?? { x: (p.min.x + p.max.x) >> 1, y: (p.min.y + p.max.y) >> 1, z: (p.min.z + p.max.z) >> 1 };
    let m = is > 0 ? this.prefabs.nearestMissing(p.id, hint.x, hint.y, hint.z) ?? hint : hint;
    // Only furniture is broken: the job points at the nearest shattered prop.
    if (p.missingVoxels === 0 && is > 0) {
      const prop = this.field.nearestShattered(p.id, hint.x, hint.y, hint.z);
      if (prop) {
        const c = this.field.centerOf(prop.id);
        m = { x: Math.floor(c.x), y: Math.floor(c.y), z: Math.floor(c.z) };
      }
    }
    this.stats.damageReports++;
    this.sim.report({
      type: 'damage', prefabId: p.id, name: p.name, kind: p.kind === 'ground' ? 'ground' : 'structure',
      x: m.x, z: m.z, missing: is, place: this.placeByPrefab.get(p.id),
    });
    this.reportIntegrity(p);
    if (is > was + 3 && this.blameTimer > 0 && !this.onRange(p, m.x, m.z)) {
      this.witness(m.x, m.z);
      this.onBlamedDamage?.(this.placeByPrefab.get(p.id), is - was, m.x, m.y, m.z);
    }
    return true;
  }

  /** Deliver whatever the sim has queued (after a report made from outside `update`). */
  pump(headless = false): void {
    const events = this.sim.drainEvents();
    if (this.hydrated) this.handleEvents(events, headless);
    else if (events.length > 0) this.opts.ingest?.(events);
  }

  /** The player just blew something up: damage seen in the next moments is theirs to answer for. */
  blame(seconds = 1.2): void {
    this.blameTimer = Math.max(this.blameTimer, seconds);
  }

  /** Hand a body to a real-time brain (true) or back to the sim's routine (false). */
  setOverride(a: Actor, on: boolean): void {
    if (a.override === on) return;
    a.override = on;
    a.legKey = null;
    a.spotKey = '';
    a.blocked = false;
    if (on) this.release(a);
    else a.body.setGoal(null);
  }

  /**
   * A blow landed on a villager. The body is knocked back, the sim takes the damage (0 hp = out
   * cold for an hour), and when it was the PLAYER's blow anyone awake nearby cries assault.
   */
  hitVillager(vid: number, dmg: number, by: 'player' | 'monster', impulse?: { x: number; y: number; z: number }): void {
    const a = this.actors[vid], v = this.sim.state.villagers[vid];
    if (!a || !v || v.koMinutes > 0) return;
    if (impulse) a.body.impulse(impulse.x, impulse.y, impulse.z);
    this.sim.report({ type: 'villagerHit', vid, dmg: Math.max(0, dmg), by });
    if (by === 'player') {
      this.onAssault?.(vid);
      const p = a.body.position;
      let seen = v.role === 'guard' ? vid : -1, bestD = 34;
      if (seen < 0) {
        for (const o of this.actors) {
          const ov = this.sim.state.villagers[o.vid];
          if (o.vid === vid || ov.action === 'sleep' || ov.action === 'ko') continue;
          const d = Math.hypot(o.body.position.x - p.x, o.body.position.z - p.z);
          if (d < bestD) (bestD = d), (seen = o.vid);
        }
        // Nobody else in earshot: the victim raises the alarm themselves (unless they are out cold).
        if (seen < 0 && v.koMinutes === 0) seen = vid;
      }
      if (seen >= 0) this.sim.report({ type: 'witness', crime: 'assault', x: p.x, z: p.z, vid: seen });
    }
    this.handleEvents(this.sim.drainEvents());
  }

  /** Lowest standable cell near a column (public for the combat layer). */
  ground(x: number, z: number): Cell {
    return this.groundNear(Math.round(x), Math.round(z));
  }

  /** Someone awake within earshot of fresh damage reports it. */
  private witness(x: number, z: number): void {
    const S = this.sim.state;
    let best = -1, bestD = 34;
    for (const a of this.actors) {
      const v = S.villagers[a.vid];
      if (v.action === 'sleep' || v.action === 'ko') continue;
      const d = Math.hypot(a.body.position.x - x, a.body.position.z - z);
      if (d < bestD) (bestD = d), (best = a.vid);
    }
    if (best < 0) return;
    this.sim.report({ type: 'witness', crime: 'vandalism', x, z, vid: best });
    this.fx.push({ type: 'emote', vid: best, kind: 'alert', seconds: 3 });
  }

  // ------------------------------------------------------------------ resource nodes

  private syncNode(kind: 'plot' | 'tree' | 'vein', id: number): void {
    const S = this.sim.state, cfg = this.sim.config, N = this.manifest.nodes;
    if (kind === 'plot') {
      const p = S.plots[id];
      if (!p) return;
      const stage = plotStage(p, cfg);
      this.plotCleared[id] = 0;
      this.plotLoss[id] = 0;
      this.plotShown[id] = stage;
      N.setPlot(id, stage, 0);
    } else if (kind === 'tree') {
      const t = S.trees[id];
      if (!t) return;
      const st = treeStage(t, cfg);
      const stage: VoxelTreeStage = st.form === 'stump' ? 0 : st.form === 'sapling' ? 1 : st.form === 'young' ? 2 : 3;
      if (this.treeShown[id] === stage) return;
      this.treeShown[id] = stage;
      N.setTree(id, stage);
    } else {
      const v = S.veins[id];
      if (!v) return;
      if (this.veinShown[id] === v.ore) return;
      this.veinShown[id] = v.ore;
      N.setVein(id, v.ore / cfg.veinCap);
    }
  }

  /** The row a farmer (or the player) has scythed so far falls as they walk it. */
  private harvestProgress(): void {
    const S = this.sim.state, N = this.manifest.nodes;
    const show = (id: number, frac: number): void => {
      const q = Math.round(Math.max(0, Math.min(1, frac)) * 20);
      if (this.plotCleared[id] === q || S.plots[id].state !== 'ripe') return;
      this.plotCleared[id] = q;
      N.setPlot(id, 3, q / 20);
    };
    for (const a of this.actors) {
      const v = S.villagers[a.vid];
      if (v.action !== 'harvest' || !v.actionNode || v.actionNode.kind !== 'plot' || v.travel) continue;
      const head = v.plan[0];
      if (head && head.k === 'work' && head.total > 0) show(v.actionNode.id, 1 - head.left / head.total);
    }
    const w = S.player.work;
    if (w && w.kind === 'harvest') show(w.id, w.progress / Math.max(1, this.sim.config.swingsHarvest));
  }

  /** Rockets in the wheat, a felled pine, a blasted ore face: tell the sim what was really lost. */
  private nodeDamage(): void {
    const dmg = this.manifest.nodes.drainDamage();
    if (dmg.length === 0) return;
    const S = this.sim.state;
    for (const d of dmg) {
      if (d.kind === 'plot') {
        this.plotLoss[d.id] = (this.plotLoss[d.id] ?? 0) + d.lost / Math.max(1, d.total);
        if (this.plotLoss[d.id] >= 0.35 && S.plots[d.id].state !== 'fallow') this.sim.report({ type: 'nodeDamaged', kind: 'plot', id: d.id });
      } else if (d.kind === 'tree') {
        if (d.felled && S.trees[d.id].state !== 'stump') this.sim.report({ type: 'nodeDamaged', kind: 'tree', id: d.id });
      } else {
        const left = Math.floor(S.veins[d.id].ore * (1 - d.lost / Math.max(1, d.total)));
        this.veinShown[d.id] = -1;
        this.sim.report({ type: 'nodeDamaged', kind: 'vein', id: d.id, remaining: left });
      }
    }
    this.handleEvents(this.sim.drainEvents());
    const d0 = dmg[0], L = this.manifest.layout;
    const at = d0.kind === 'plot' ? L.plots[d0.id] : d0.kind === 'tree' ? L.trees[d0.id] : L.veins[d0.id];
    if (at && this.blameTimer > 0) this.witness(at.x, at.z);
  }
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : 0;
}
