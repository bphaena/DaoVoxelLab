/**
 * Realm — the whole world, alive (plan §9).
 *
 * Owns the `WorldSim` (every settlement's sim, the roads, the caravans), the `WorldBridge` (every
 * settlement's society and the news between them), ONE path service and ONE clock. Each settlement
 * that has voxels gets a `VillageRuntime` in realm mode: the realm ticks its sim, the runtime only
 * walks the bodies while the town is hydrated.
 *
 * The frame, exactly as the bridge expects it (plan §7):
 *     world.tick(1)                         every settlement and caravan, one sim minute
 *     runtime.pump()        (hydrated)      the runtime drains its sim -> wb.ingestTown(id, events)
 *     wb.sync(hydrated)                     every other town's queue is drained by the bridge
 *     wb.ingestWorld(world.drainEvents())   caravans, borders, news
 *
 * Streaming (plan §9.2): a settlement is hydrated while the player (or the lens) is within
 * `HYDRATE_AT` voxels of its bounds and dehydrated beyond `DEHYDRATE_AT`. Hydrate = bodies where
 * the sim has its villagers, nodes and build jobs brought to the sim's truth; dehydrate = a live
 * raid to the dice, bodies and claims dropped, `setEmbodied(false)`.
 *
 * Nothing here assumes how many settlements there are: towns are an array indexed by
 * `SettlementId`, and one founded at runtime is adopted on its `settlementFounded` event (it is
 * embodied if `manifestOf` has voxels for it and the bridge a society, and lives in the sim alone
 * if not).
 *
 * No three.js, no DOM: `tests/realm.test.ts` runs the whole realm in Node. The 3D side is
 * `SettlementView` (one per town) and `createVillage` in `../index.ts`.
 */
import type { IPrefabRegistry } from '../../types';
import type { VoxelWorld } from '../../voxel/VoxelWorld';
import type { PropField } from '../../voxel/props';
import type { SettlementManifest } from '../../voxel/RegionGenerator';
import { DAY, type RectXZ, type SimEvent, type VillageSim } from '../../sim';
import { createWorldSim, type Settlement, type SettlementId, type WorldEvent, type WorldSim, type WorldSpec } from '../../sim/world';
import { WorldBridge, type WorldBridgeOptions } from '../../bridge/WorldBridge';
import { loadRealm, saveRealm, type RealmSaveData } from '../../bridge/realmSave';
import { PathService } from '../Pathfinder';
import { MINUTES_PER_SECOND, SPEEDS, VillageRuntime, type RuntimeClock, type RuntimeOptions } from '../VillageRuntime';

/** Bodies appear when the player is this close to a settlement's bounds, and go beyond the second. */
export const HYDRATE_AT = 192;
export const DEHYDRATE_AT = 256;

export interface RealmOptions {
  seed?: number;
  /** The realm as authored data; called again for every reroll. Default: the two-town realm. */
  spec?: () => WorldSpec;
  /** Box the builders must not fill (the player). */
  avoid?: RuntimeOptions['avoid'];
  /** Block durability, so a finished repair also mends the prefab's cracks. */
  durability?: RuntimeOptions['durability'];
  /** Deterministic pathfinding (tests / headless runs). */
  expansionsPerUpdate?: number;
  /** The voxels of a settlement that is not in the generated list (one founded at runtime). */
  manifestOf?: (settlement: Settlement) => SettlementManifest | null;
  /** Which society a town gets (default: the one written for a town of that name). */
  society?: WorldBridgeOptions['society'];
}

/** One settlement that has voxels: its manifest and the runtime that walks its bodies. */
export interface RealmTown {
  readonly id: SettlementId;
  readonly manifest: SettlementManifest;
  readonly runtime: VillageRuntime;
}

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : 0);

/** Distance from a point to a rectangle (0 inside). */
export function rectDistance(r: RectXZ, x: number, z: number): number {
  const dx = x < r.x0 ? r.x0 - x : x > r.x1 ? x - r.x1 : 0;
  const dz = z < r.z0 ? r.z0 - z : z > r.z1 ? z - r.z1 : 0;
  return Math.hypot(dx, dz);
}

export class Realm {
  world: WorldSim;
  wb: WorldBridge;
  seed: number;
  readonly paths: PathService;
  /** The one clock: every settlement and caravan runs at this speed. */
  readonly clock: RuntimeClock = { speedIndex: 1 };
  /** Indexed by `SettlementId`; null for a settlement that lives in the sim alone. */
  readonly towns: (RealmTown | null)[] = [];
  /** The hydrated towns (a stable array: no per-frame allocation). */
  readonly live: RealmTown[] = [];
  /** Realm events as they are drained (after the bridge has heard them). */
  onWorldEvents: ((events: WorldEvent[], headless: boolean) => void) | null = null;
  /** A town got / is about to lose its bodies; a town joined the realm. */
  onHydrate: ((town: RealmTown) => void) | null = null;
  onDehydrate: ((town: RealmTown) => void) | null = null;
  onAdopt: ((town: RealmTown) => void) | null = null;
  /** Milliseconds the last frame spent in the sims and in the bodies. */
  simMs = 0;
  npcMs = 0;

  private acc = 0;
  private readonly liveIds: SettlementId[] = [];
  private at: SettlementId;

  constructor(
    readonly voxels: VoxelWorld,
    readonly prefabs: IPrefabRegistry,
    /** One per generated settlement, in `SettlementId` order (`WorldManifest.settlements`). */
    readonly manifests: readonly SettlementManifest[],
    readonly field: PropField,
    private readonly opts: RealmOptions = {},
  ) {
    this.seed = opts.seed ?? 1;
    this.paths = new PathService(voxels, { expansionsPerUpdate: opts.expansionsPerUpdate ?? 0 });
    this.world = createWorldSim({ seed: this.seed, spec: opts.spec?.() });
    this.wb = new WorldBridge(this.world, { society: opts.society });
    this.at = this.world.state.player.settlement;
    this.adopt();
  }

  dispose(): void {
    for (const t of this.towns) {
      if (!t) continue;
      if (t.runtime.hydrated) this.dehydrate(t.id);
      t.runtime.dispose();
    }
    this.paths.dispose();
  }

  // ------------------------------------------------------------------ who is here

  get speed(): number {
    return SPEEDS[this.clock.speedIndex];
  }

  /** How far into the current sim minute the clock is, 0..1 (views ease between ticks with it). */
  get minuteFraction(): number {
    return this.acc;
  }

  /** The settlement whose law the player stands under (the sim has their purse). */
  get here(): SettlementId {
    return this.world.state.player.settlement;
  }

  /** The sim of the town the player is in: coin, pouch, sword, skills. */
  get hereSim(): VillageSim {
    return this.world.settlements[this.here].sim;
  }

  town(id: SettlementId): RealmTown | null {
    return this.towns[id] ?? null;
  }

  /** The hydrated town at a point, or null (a blast in the wilds is nobody's business). */
  townAt(x: number, z: number): RealmTown | null {
    for (let i = 0; i < this.live.length; i++) {
      const b = this.live[i].manifest.layout.bounds;
      if (x >= b.x0 && x <= b.x1 + 1 && z >= b.z0 && z <= b.z1 + 1) return this.live[i];
    }
    return null;
  }

  /** Give every settlement that has no entry yet its runtime (the generated ones, then any founded since). */
  private adopt(): void {
    const all = this.world.settlements;
    for (let id = this.towns.length; id < all.length; id++) {
      const manifest = this.manifests[id] ?? this.opts.manifestOf?.(all[id]) ?? null;
      // Bodies need streets to walk and a society to speak for them; a town with neither lives in the sim.
      if (!manifest || !this.wb.has(id)) {
        this.towns.push(null);
        continue;
      }
      const runtime = new VillageRuntime(this.voxels, this.prefabs, manifest, {
        seed: this.seed,
        sim: all[id].sim,
        paths: this.paths,
        field: this.field,
        clock: this.clock,
        avoid: this.opts.avoid,
        durability: this.opts.durability,
        dormant: true,
        embody: (on) => this.world.setEmbodied(id, on),
        ingest: (events: SimEvent[]) => this.wb.ingestTown(id, events),
      });
      const town: RealmTown = { id, manifest, runtime };
      this.towns.push(town);
      this.onAdopt?.(town);
    }
  }

  // ------------------------------------------------------------------ the player

  /**
   * Where the player stands. Crossing a border moves their purse to the other town's sim at once
   * (`WorldSim.setPlayerPos`); the bridge and the HUD hear of it here, even with the clock stopped.
   */
  setPlayer(x: number, z: number): SettlementId {
    const to = this.world.setPlayerPos(x, z);
    if (to !== this.at) {
      this.at = to;
      this.flush(false);
    }
    return to;
  }

  private flush(headless: boolean): void {
    const events = this.world.drainEvents();
    if (events.length > 0) this.deliver(events, headless);
  }

  /**
   * Realm events, drained: the bridge writes them into every town's chronicle, then the 3D layer
   * hears them. The bridge is called every sim minute, events or none: that call is also when
   * each town is told the news the realm has posted there.
   */
  private deliver(events: WorldEvent[], headless: boolean): void {
    let founded = false;
    for (let i = 0; i < events.length; i++) if (events[i].type === 'settlementFounded') founded = true;
    if (founded) this.adopt();
    this.wb.ingestWorld(events);
    if (events.length > 0) this.onWorldEvents?.(events, headless);
  }

  // ------------------------------------------------------------------ streaming

  /**
   * Hydrate and dehydrate by distance. `(x, z)` is the player; `(lx, lz)` an optional second
   * point that keeps a town alive (the lens, when a camera looks at a town the player is not in).
   * At most one town changes per call, so two never build their bodies in the same frame.
   */
  stream(x: number, z: number, lx = x, lz = z): void {
    for (let i = 0; i < this.towns.length; i++) {
      const t = this.towns[i];
      if (!t) continue;
      const b = t.manifest.layout.bounds;
      const d = Math.min(rectDistance(b, x, z), rectDistance(b, lx, lz));
      if (!t.runtime.hydrated && d <= HYDRATE_AT) {
        this.hydrate(t.id);
        return;
      }
      if (t.runtime.hydrated && d > DEHYDRATE_AT) {
        this.dehydrate(t.id);
        return;
      }
    }
  }

  hydrate(id: SettlementId): boolean {
    const t = this.towns[id];
    if (!t || t.runtime.hydrated) return false;
    t.runtime.hydrate();
    this.live.push(t);
    this.liveIds.push(id);
    this.onHydrate?.(t);
    return true;
  }

  dehydrate(id: SettlementId): boolean {
    const t = this.towns[id];
    if (!t || !t.runtime.hydrated) return false;
    this.onDehydrate?.(t);
    t.runtime.dehydrate();
    const at = this.live.indexOf(t);
    this.live.splice(at, 1);
    this.liveIds.splice(at, 1);
    return true;
  }

  // ------------------------------------------------------------------ the clock

  /** One sim minute for the whole realm. */
  private minute(headless: boolean): void {
    const world = this.world;
    world.tick(1);
    // The order `WorldBridge.advance` keeps: the realm's events are taken before the societies
    // catch up, and acted on after.
    const events = world.drainEvents();
    for (let i = 0; i < this.live.length; i++) this.live[i].runtime.pump(headless);
    // A town without a society still has an event queue, and nobody else empties it.
    const all = world.settlements;
    for (let i = 0; i < all.length; i++) if (!this.wb.has(i)) all[i].sim.drainEvents();
    this.wb.sync(this.liveIds);
    this.deliver(events, headless);
  }

  /** One frame: the clock, then every hydrated town's bodies on the shared path service. */
  update(dt: number): void {
    const speed = this.speed, t0 = now();
    if (speed > 0) {
      this.acc += dt * MINUTES_PER_SECOND * speed;
      let ticks = Math.floor(this.acc);
      this.acc -= ticks;
      if (ticks > 40) ticks = 40;
      for (let i = 0; i < ticks; i++) this.minute(false);
    }
    const live = this.live;
    let steps = 0;
    for (let i = 0; i < live.length; i++) steps = Math.max(steps, live[i].runtime.beginFrame(dt));
    const t1 = now();
    this.simMs = t1 - t0;
    // With nobody embodied the path service still gets its turn (a caravan crew may be waiting on it).
    for (let s = 0; s < Math.max(1, steps); s++) {
      this.paths.update(steps > 1 ? 1 : 1.5);
      for (let i = 0; i < live.length; i++) live[i].runtime.stepBodies(dt);
    }
    for (let i = 0; i < live.length; i++) live[i].runtime.endFrame(dt);
    this.npcMs = now() - t1;
  }

  /** Minutes until the next occurrence of minute-of-day `mod`. */
  minutesTo(mod: number): number {
    const m = ((this.world.state.minute % DAY) + DAY) % DAY;
    let delta = (((mod % DAY) + DAY) % DAY) - m;
    if (delta <= 0) delta += DAY;
    return delta;
  }

  /**
   * Jump the clock (N): live raids go to the dice first, every settlement and caravan ticks
   * headlessly minute by minute (the bridge hears each one), then hydrated towns put their bodies
   * where the sim now has them.
   */
  skip(minutes: number): void {
    const live = this.live;
    for (let i = 0; i < live.length; i++) live[i].runtime.beginSkip();
    for (let left = minutes; left > 0; left--) this.minute(true);
    for (let i = 0; i < live.length; i++) live[i].runtime.endSkip();
    this.acc = 0;
  }

  skipTo(mod: number): void {
    this.skip(this.minutesTo(mod));
  }

  // ------------------------------------------------------------------ G and Shift+G

  /**
   * The voxels of one settlement were restored to pristine (G): its sim closes its build jobs,
   * clears its damage and heals its people. No other settlement hears of it.
   */
  resetTown(id: SettlementId): void {
    const t = this.towns[id];
    if (t) t.runtime.onWorldReset();
    else this.world.settlements[id]?.sim.report({ type: 'worldReset' });
  }

  /**
   * A new realm (Shift+G): a new seed, a new `WorldSim` and `WorldBridge`. Every town loses its
   * bodies (the next `stream` gives them back); the caller restores the voxels.
   */
  reroll(seed: number = this.seed + 1): void {
    const world = createWorldSim({ seed, spec: this.opts.spec?.() });
    this.replace(world, new WorldBridge(world, { society: this.opts.society }), seed, 0);
  }

  // ------------------------------------------------------------------ save and load

  /** The realm as plain data (see `src/bridge/realmSave.ts`). Call it between frames: the event queues are empty then. */
  save(): RealmSaveData {
    return saveRealm(this.world, this.wb, { seed: this.seed, acc: this.acc });
  }

  /**
   * Become a saved realm. The save is restored in full before anything here is let go, so one
   * that cannot be restored throws and leaves this realm as it was. Every town loses its bodies
   * (the next `stream` gives them back where the sims say they are). The caller lays the saved
   * voxels next and then calls `resyncNodes()`.
   */
  load(data: RealmSaveData): void {
    const next = loadRealm(data, { society: this.opts.society });
    this.replace(next.world, next.wb, data.host.seed, data.host.acc);
  }

  /** After a load, once the saved voxels lie: every town draws its crops, trees and veins as its sim has them. */
  resyncNodes(): void {
    for (const t of this.towns) t?.runtime.resyncNodes();
  }

  private replace(world: WorldSim, wb: WorldBridge, seed: number, acc: number): void {
    for (let i = this.live.length - 1; i >= 0; i--) this.onDehydrate?.(this.live[i]);
    this.live.length = 0;
    this.liveIds.length = 0;
    this.seed = seed;
    this.world = world;
    this.wb = wb;
    this.at = this.world.state.player.settlement;
    this.acc = acc;
    const all = this.world.settlements;
    // A settlement founded in the old realm is not in the new one: its runtime goes with it.
    for (let i = this.towns.length - 1; i >= all.length; i--) this.towns.pop()?.runtime.dispose();
    for (let i = 0; i < this.towns.length; i++) this.towns[i]?.runtime.rebind(all[i].sim);
    this.adopt();
  }
}
