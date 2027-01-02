/**
 * Module 1 — voxel system entry point.
 *
 * Wires together: procedural town + prefab blueprints, greedy chunk meshes, the
 * day/night environment (lights, sky, fog, lanterns, bloom), pooled effects, the
 * ghost-voxel repair preview and the micro-prop furniture (drawn, shattered and reset here).
 */
import * as THREE from 'three';
import type { GameContext, IVoxelSystem, ResetArea, TownLandmarks, VoxelRecord } from '../types';
import { CHUNK_SIZE } from './VoxelWorld';
import { DEFAULT_BLAST_POWER, blast, chip as chipVoxel, type BlastStats, type ChipResult } from './blast';
import { BLOCKS } from './blocks';
import { createChunkMaterials } from './ChunkMaterial';
import { Durability } from './Durability';
import { StampLog, checkVoxelSave, loadVoxels, saveVoxels, worldFingerprint, type VoxelParts, type VoxelSaveData } from './VoxelSave';
import { castsVisibleShadow } from './ChunkCulling';
import { CrackOverlay } from './cracks/CrackOverlay';
import { MAX_CRACK_INSTANCES } from './cracks/pick';
import { ChunkRenderer, type CullView } from './ChunkRenderer';
import { VIEW_RADIUS, clampViewRadius, curtainStart } from './ChunkStreamer';
import { Effects } from './Effects';
import { bindEntityUniforms } from './entities/material';
import { Environment } from './Environment';
import { GhostVoxels } from './GhostVoxels';
import { PrefabRegistry } from './PrefabRegistry';
import type { FieldProp, PropField } from './props/field';
import type { ShatterOptions } from './props/shatter';
import { LooseProps } from './props/loose';
import { DynamicProps } from './props/DynamicProps';
import { DoorField } from './doors/field';
import { BUILTIN_DOORS } from './doors/model';
import { DoorRenderer } from './doors/DoorRenderer';
import { PACK } from '../packs/weaponDoorPack';
import { MicroDebrisPool, PropRenderer } from './props/renderer';
import type { RegionManifest } from './RegionGenerator';
import { generateWorld, type WorldManifest } from './WorldGenerator';

/** Extras beyond IVoxelSystem (debug / screenshots / tests). */
export interface VoxelSystem extends IVoxelSystem {
  readonly prefabs: PrefabRegistry;
  readonly fx: Effects;
  /** Override the camera at render time (pass null to release). */
  debugCamera(pos: THREE.Vector3 | null, target?: THREE.Vector3): void;
  /** Skip the remaining day/night blend. */
  finishDayNightTransition(): void;
  /** Draw calls / triangles of the last frame, chunk quad count, lanterns, ghosts, crack instances. */
  debugStats(): { calls: number; triangles: number; quads: number; lanterns: number; ghosts: number; prefabs: number; cracks: number };
  /** The mesh streamer: what is loaded around the view and how the last frames went. */
  streamStats(): StreamStats;
  /** Forget the worst-case stream figures (`streamMsMax`, `backlogMax`). */
  resetStreamStats(): void;
  /**
   * Probe switch. Off: every loaded column is drawn whole in both passes, with no frustum test
   * at all, and its lantern halos are drawn even behind the curtain. The picture must be the
   * same either way (`scripts/stream-check.cjs` compares the two).
   */
  setCulling(on: boolean): void;
}

export interface StreamStats {
  /** View radius in chunks, and the fog curtain's start distance in voxels. */
  viewRadius: number;
  curtainStart: number;
  /** Chunk columns that have a mesh, and columns inside the radius still waiting for one. */
  columns: number;
  backlog: number;
  /**
   * Of the loaded columns: those wholly behind the opaque part of the fog curtain, and those the
   * last frame drew in its main pass and into the shadow map.
   */
  veiledColumns: number;
  drawnColumns: number;
  shadowColumns: number;
  /** The most columns the streamer can ever hold at this radius (about pi r^2, whatever the world size). */
  maxColumns: number;
  /** Dirty chunks of loaded columns waiting for a remesh. */
  pendingEdits: number;
  /** Columns that are not loaded although part of them is nearer than the curtain's start. */
  unmeshedNear: number;
  /** Milliseconds and columns of the last frame's streaming, and the worst since the last reset. */
  streamMs: number;
  streamColumns: number;
  streamMsMax: number;
  backlogMax: number;
  /** Columns loaded / unloaded since boot. */
  loads: number;
  unloads: number;
  /** Lantern halos drawn, halos left out by the cap, light-window re-bakes. */
  halos: number;
  halosDropped: number;
  lightRebakes: number;
  /** Damaged blocks on record, crack instances drawn, their cap, and the overlay's rebuilds (count, last ms). */
  damagedBlocks: number;
  cracks: number;
  crackCap: number;
  crackRebuilds: number;
  crackRebuildMs: number;
}

/** Furniture further than this from the camera is not drawn. */
const PROP_DRAW_DISTANCE = 96;
/** Real point lights shared by the glowing props nearest the camera. */
const PROP_LIGHTS = 4;

/** `?view=N`: the view radius in chunks (for tests and screenshots; the tuner has the slider). */
function viewRadiusParam(): number | null {
  if (typeof location === 'undefined') return null;
  const raw = new URLSearchParams(location.search).get('view');
  const n = raw === null ? NaN : Number(raw);
  return Number.isFinite(n) ? clampViewRadius(n) : null;
}

export function createVoxelSystem(ctx: GameContext): VoxelSystem {
  const { world, scene } = ctx;

  // ---- town + blueprints
  const prefabs = new PrefabRegistry(world);
  // The whole realm is generated; the running game embodies its home settlement (`manifest`).
  const realm: WorldManifest = generateWorld(world, prefabs);
  const manifest: RegionManifest = realm.home;
  const landmarks: TownLandmarks = manifest.landmarks;
  // `generateWorld` sealed the world: that is the pristine state `resetTown` restores. Any
  // prefab registered after this point was built during play (a Chief's commission).
  const generatedPrefabs = prefabs.prefabs.length;
  prefabs.mark();
  const stamps = new StampLog();
  const wholeWorld = { min: { x: 0, y: 0, z: 0 }, max: { x: world.sizeX - 1, y: world.sizeY - 1, z: world.sizeZ - 1 } };
  for (const s of realm.settlements) s.nodes.watch();
  // Created after generation: the world it watches is the sealed one, every block pristine.
  const durability = new Durability(world);
  const resetListeners: ((area?: ResetArea) => void)[] = [];

  // ---- rendering
  const materials = createChunkMaterials({ renderer: ctx.renderer });
  // Entity materials made from here on (the caravans' rigs) follow this world's night and lantern light.
  bindEntityUniforms(materials.uniforms);
  // Only meshes stream: the chunk columns around the view have one, the rest of the world is
  // data. The radius comes from the tuner (`tuning.viewRadius`) or `?view=N`.
  const viewParam = viewRadiusParam();
  if (viewParam !== null) ctx.tuning.viewRadius = viewParam;
  const chunks = new ChunkRenderer(world, materials, { radius: ctx.tuning.viewRadius ?? VIEW_RADIUS });
  scene.add(chunks.group);
  const env = new Environment(ctx, materials, { home: landmarks.spawn, streamed: true });
  env.setViewRadius(chunks.viewRadius);
  // A prefab that is whole but cracked still reads as damaged to whoever asks for the nearest one.
  const wearMin = { x: 0, y: 0, z: 0 }, wearMax = { x: 0, y: 0, z: 0 };
  prefabs.setWear((x, y, z, maxDist, visit) => {
    wearMin.x = x - maxDist, wearMin.y = y - maxDist, wearMin.z = z - maxDist;
    wearMax.x = x + maxDist, wearMax.y = y + maxDist, wearMax.z = z + maxDist;
    durability.eachInBox(wearMin, wearMax, visit);
  });
  // Cracks are drawn for loaded columns only; the overlay re-picks when the set changes.
  const cracks = new CrackOverlay(world, durability, (cx, cz) => chunks.isColumnLoaded(cx, cz));
  scene.add(cracks.mesh);
  chunks.onColumnLoad = (column) => {
    env.lanterns.setColumnLoaded(column, true);
    cracks.invalidate();
  };
  chunks.onColumnUnload = (column) => {
    env.lanterns.setColumnLoaded(column, false);
    cracks.invalidate();
    // A loose prop in flight over a column that loses its mesh lands and sleeps there.
    const cx = column % world.chunksX;
    loose.settleColumn(cx, (column - cx) / world.chunksX);
  };
  // Behind the fog curtain's opaque edge a halo adds nothing to the frame.
  chunks.onColumnVeil = (column, veiled) => env.lanterns.setColumnVeiled(column, veiled);
  /** The frame about to be drawn, as the last `onCull` described it (figures cull by it too). */
  let cullView: CullView | null = null;
  env.onCull = (view) => {
    cullView = view;
    chunks.cull(view);
  };
  const figureSphere = new THREE.Sphere();
  const fx = new Effects(world, ctx.camera, ctx.renderer);
  scene.add(fx.group);
  const ghosts = new GhostVoxels(ctx, prefabs);
  scene.add(ghosts.mesh);

  // ---- furniture: the field is the truth, the renderer follows it.
  const props: PropField = manifest.props;
  const propRenderer = new PropRenderer({ uniforms: materials.uniforms, maxDistance: PROP_DRAW_DISTANCE, lights: PROP_LIGHTS });
  scene.add(propRenderer.group);
  const propDebris = new MicroDebrisPool((x, y, z) => world.isSolidAt(x, y, z));
  scene.add(propDebris.mesh);
  // (A door's prop only keeps its books: the leaves are drawn by the door renderer.)
  // (Nor does it draw a loose prop that is away from home: `looseRenderer` has that one.)
  const showProps = (): void => propRenderer.setProps(props.props.filter((p) => !p.shattered && !p.away && p.tag !== 'door'));
  showProps();
  props.onChange(showProps);
  // ---- loose props: at home they are furniture like the rest; knocked off it they are bodies.
  const loose = new LooseProps(world, props);
  const looseRenderer = new DynamicProps(loose, propRenderer.material);
  scene.add(looseRenderer.group);
  loose.onDebris = (pieces) => {
    propDebris.spawn(pieces);
    ctx.audio.play('hit', 0.7, 0.8);
  };

  // ---- doors: the field is the truth here too. No voxel and no Barrier cell stands for a door.
  const doorPack = PACK.doors();
  const doors = new DoorField(doorPack?.model ?? BUILTIN_DOORS, realm.doors);
  const doorRenderer = new DoorRenderer(doors, doorPack ? doorPack.figure : null, { distance: PROP_DRAW_DISTANCE });
  scene.add(doorRenderer.group);
  props.onChange((prop, shattered) => {
    const door = prop.tag === 'door' ? doors.byProp(prop.id) : null;
    if (!door) return;
    doors.setBroken(door.id, shattered);
    doorRenderer.invalidate();
  });
  /** A door in a blast breaks into the pack's own splinters, from wherever its leaves stand. */
  let blastAt: { x: number; y: number; z: number } | undefined;
  const doorPieces: ShatterOptions = {
    pieces(prop) {
      const door = doors.byProp((prop as FieldProp).id);
      return door ? doors.model.shatter(door.seed.style, door.seed.size, door.seed.at, door.angle, blastAt, door.id + 1) : null;
    },
  };
  const doorEar = new THREE.Vector3();
  doors.onEvent = (door, event) => {
    // Heard only from nearby: villagers open doors all over town.
    const d = doorEar.set(door.center.x, door.center.y + 1.5, door.center.z).distanceTo(ctx.player.state.position);
    if (d > 26) return;
    const near = 1 - d / 26;
    if (event === 'kick') ctx.audio.play('dash', 0.9 * near, 0.55);
    else if (event === 'rattle') ctx.audio.play('hit', 0.6 * near, 0.7);
    else if (event === 'open') ctx.audio.play('dash', 0.3 * near, 0.45);
    else ctx.audio.play('hit', 0.3 * near, 0.55);
  };

  // The view radius around the spawn point is meshed before the first frame.
  chunks.flush(landmarks.spawn);
  ctx.game.isNight = false;

  const dustColor = new THREE.Color();
  const tmp = new THREE.Vector3();

  /**
   * Voxel chunks under a loaded mesh, and a margin beyond, stay dense. Further out, a chunk
   * nobody has written for `world.freezeAfterSweeps` frames (about two minutes) is run-length
   * coded by the sweeper, one chunk per frame. Freezing is lossless and invisible to readers.
   */
  const keepHot = (cx: number, cz: number): boolean => chunks.streamer.keepHot(cx, cz);

  function setNight(night: boolean): void {
    if (env.isNightTarget === night && ctx.game.isNight === night) return;
    env.setNight(night);
    ctx.game.isNight = night;
    ctx.events.emit('dayNight', { isNight: night });
    ctx.audio.play('ui', 0.6, night ? 0.8 : 1.2);
  }

  const blastStats: BlastStats = { cracked: 0, resisted: 0, warded: 0 };
  const chipOrigin = new THREE.Vector3();

  function explode(position: THREE.Vector3, radius: number, opts?: { color?: number; debrisForce?: number; power?: number }): VoxelRecord[] {
    if (!(radius > 0) || !Number.isFinite(position.x + position.y + position.z + radius)) return [];
    const removed = blast(world, durability, position, radius, opts?.power ?? DEFAULT_BLAST_POWER, blastStats);
    // A ward that turned the blast away answers with a pale ripple (a pooled ring, no glow voxel).
    if (blastStats.warded > 0) fx.shockwave(tmp.copy(position), WARD_RIPPLE, radius * 1.2, 0.35);
    const color = opts?.color ?? 0xffa24a;
    const force = opts?.debrisForce ?? 7 + radius * 2;
    // A door just outside the blast is thrown open if it came from the door's front. (One inside
    // it goes to splinters with the furniture, below.)
    for (const d of doors.near(position.x, position.z, radius * 1.6 + 2).slice()) {
      if (d.broken || d.prop < 0) continue;
      const b = props.boundsOf(d.prop);
      const dx = Math.max(b.min.x - position.x, 0, position.x - b.max.x), dy = Math.max(b.min.y - position.y, 0, position.y - b.max.y), dz = Math.max(b.min.z - position.z, 0, position.z - b.max.z);
      const gap = Math.hypot(dx, dy, dz);
      if (gap > radius && gap <= radius * 1.6) doors.kick(d.id, doors.inFront(d.id, position.x, position.z));
    }
    // Furniture the blast touches flies apart whole. This is the only place props shatter.
    blastAt = position;
    const broken = props.shatterInSphere(position, radius, doorPieces);
    if (broken.debris.length > 0) propDebris.spawn(broken.debris);
    // The loose props it did not break are thrown.
    loose.blast(position, radius);

    if (removed.length > 0) {
      fx.spawnDebris(removed, position, force);
      // Dust takes the average colour of what was destroyed (stone dust, plaster dust, leaves...).
      let r = 0, g = 0, b = 0;
      const step = Math.max(1, Math.floor(removed.length / 24));
      let n = 0;
      for (let i = 0; i < removed.length; i += step, n++) {
        const c = BLOCKS[removed[i].id].color;
        r += (c >> 16) & 255;
        g += (c >> 8) & 255;
        b += c & 255;
      }
      dustColor.setRGB(r / n / 255, g / n / 255, b / n / 255, THREE.SRGBColorSpace).lerp(tmpGrey, 0.35);
      fx.burst({
        position,
        color: dustColor.getHex(),
        count: Math.min(90, 22 + Math.floor(radius * 9)),
        speed: 2.5 + radius * 2.2,
        life: 1.5,
        size: 0.9 + radius * 0.32,
        gravity: 0.12,
        glow: false,
      });
    }
    fx.burst({
      position,
      color,
      count: Math.min(110, 26 + Math.floor(radius * 10)),
      speed: 5 + radius * 3.8,
      life: 0.95,
      size: 0.42,
      gravity: 0.55,
      glow: true,
    });
    fx.flash(position, color, radius * 1.5, 0.26);
    fx.shockwave(tmp.copy(position), color, radius * 1.9, 0.4);
    return removed;
  }

  /** One melee blow on one voxel. A block that breaks drops three to five cubes of itself. */
  function chip(x: number, y: number, z: number, power: number): ChipResult {
    const hit = chipVoxel(world, durability, x, y, z, power);
    if (hit.result === 'broken') {
      const vx = Math.floor(x), vy = Math.floor(y), vz = Math.floor(z);
      const record: VoxelRecord = { x: vx, y: vy, z: vz, id: hit.id };
      const cubes = 3 + ((vx * 7 + vy * 13 + vz * 5) % 3 + 3) % 3;
      fx.spawnDebris(Array<VoxelRecord>(cubes).fill(record), chipOrigin.set(vx + 0.5, vy + 0.2, vz + 0.5), 3.2);
    }
    return hit;
  }

  /**
   * Put the generated world back. With `area` (voxel columns, inclusive) only the chunks that
   * area touches are restored: one settlement, while the rest of the realm keeps its scars.
   */
  function resetTown(area?: ResetArea): void {
    if (!area) {
      world.restoreBox(wholeWorld.min, wholeWorld.max);
      durability.clear();
      props.reset();
      doors.reset();
      loose.forgetCuts();
    } else {
      // Whole chunks are restored, so everything below works on the chunk-aligned box.
      area = {
        x0: Math.max(0, Math.floor(area.x0 / CHUNK_SIZE) * CHUNK_SIZE), z0: Math.max(0, Math.floor(area.z0 / CHUNK_SIZE) * CHUNK_SIZE),
        x1: Math.min(world.sizeX, (Math.floor(area.x1 / CHUNK_SIZE) + 1) * CHUNK_SIZE) - 1, z1: Math.min(world.sizeZ, (Math.floor(area.z1 / CHUNK_SIZE) + 1) * CHUNK_SIZE) - 1,
      };
      world.restoreBox({ x: area.x0, y: 0, z: area.z0 }, { x: area.x1, y: world.sizeY - 1, z: area.z1 });
      // `restoreBox` bypasses change events, so the store is cleared over the same box by hand.
      durability.clearBox({ x: area.x0, y: 0, z: area.z0 }, { x: area.x1, y: world.sizeY - 1, z: area.z1 });
      props.resetIn(area.x0, area.z0, area.x1, area.z1);
      doors.resetIn(area.x0, area.z0, area.x1, area.z1);
      loose.forgetCuts();
    }
    prefabs.resync();
    // The pristine world predates every commission, so stand those buildings back up from
    // their blueprints (the sim closes their jobs on `worldReset`, so each one is "done").
    const a = area;
    if (!a) prefabs.rebuildFrom(generatedPrefabs);
    else {
      for (let id = generatedPrefabs; id < prefabs.prefabs.length; id++) {
        const p = prefabs.prefabs[id];
        if (p.max.x >= a.x0 && p.min.x <= a.x1 && p.max.z >= a.z0 && p.min.z <= a.z1) prefabs.rebuild(id);
      }
    }
    for (const s of realm.settlements) {
      const b = s.layout.bounds;
      if (!a || (b.x1 >= a.x0 && b.x0 <= a.x1 && b.z1 >= a.z0 && b.z0 <= a.z1)) s.nodes.reapplyAll();
    }
    env.lanterns.rescan();
    fx.clear();
    doorRenderer.invalidate();
    ghosts.invalidate();
    ctx.game.nearestDamagedPrefab = null;
    for (const fn of resetListeners) fn(area);
  }

  const saveParts = (): VoxelParts => ({ world, prefabs, durability, props, doors, stamps, loose });

  /**
   * Make the world what a save file says (see `VoxelSave`). Listeners of `resetTown` are not
   * told: the caller is replacing the sims as well and re-syncs its own bodies and nodes.
   */
  function importSave(data: VoxelSaveData): void {
    loadVoxels(saveParts(), data);
    env.lanterns.rescan();
    fx.clear();
    doorRenderer.invalidate();
    ghosts.invalidate();
    ctx.game.nearestDamagedPrefab = null;
  }

  /** 0 outdoors .. 1 when the camera is inside the cave. */
  function caveAmount(p: THREE.Vector3): number {
    let best = 0;
    for (const v of manifest.cave.darkVolumes) {
      const d = Math.hypot((p.x - v.cx) / v.rx, (p.y - v.cy) / v.ry, (p.z - v.cz) / v.rz);
      const f = d >= 1 ? 0 : Math.min(1, (1 - d) / 0.3);
      if (f > best) best = f;
    }
    return best;
  }

  return {
    prefabs,
    fx,
    landmarks,
    manifest,
    realm,
    props,
    durability,
    chip,
    doors,
    stamps,
    exportSave: () => saveVoxels(saveParts()),
    checkSave: (data: unknown) => checkVoxelSave(data, world),
    importSave,
    fingerprint: () => worldFingerprint(saveParts()),
    loose,

    update(dt: number): void {
      // With a village the clock owns day and night (N skips ahead there).
      if (!ctx.village && ctx.input.pressed('KeyN')) setNight(!env.isNightTarget);
      const radius = clampViewRadius(ctx.tuning.viewRadius ?? VIEW_RADIUS);
      if (radius !== chunks.viewRadius) {
        chunks.setViewRadius(radius);
        env.setViewRadius(radius);
      }
      // The Tuner's "Block texture": the strength of the 16x16 tiles (held at 0 where the array is missing).
      materials.uniforms.uTexel.value = materials.tiles ? Math.min(1, Math.max(0, ctx.tuning.blockTexture ?? 1)) : 0;
      env.setCave(caveAmount(env.viewPosition));
      // Chunks first: columns that load or unload this frame tell the lantern halos at once.
      chunks.update(env.viewPosition, dt);
      env.update(dt);
      world.sweep(keepHot, 1);
      fx.setDustBrightness(1 - 0.6 * env.darkness);
      fx.update(dt);
      ghosts.update(dt);
      cracks.update(dt, env.viewPosition);
      propRenderer.update(dt, env.viewPosition);
      propDebris.update(dt);
      loose.step(dt);
      looseRenderer.update();
      doors.step(dt);
      doorRenderer.update(dt, env.viewPosition);
    },

    render(): void {
      env.render();
    },

    resize(width: number, height: number): void {
      env.resize(width, height);
    },

    get viewPosition(): THREE.Vector3 {
      return env.viewPosition;
    },
    aimView(): void {
      env.aimView();
    },

    resetTown,
    onReset(fn: (area?: ResetArea) => void): void {
      resetListeners.push(fn);
    },
    setNight,
    toggleDayNight(): void {
      setNight(!env.isNightTarget);
    },
    explode,

    flushMeshes(): void {
      chunks.flush(env.viewPosition);
      cracks.flush(env.viewPosition);
    },

    entityUniforms: materials.uniforms,

    figureInPass(frustum: THREE.Frustum, x: number, y: number, z: number, radius: number): boolean {
      const v = cullView;
      if (v && frustum === v.shadowFrustum && chunks.culling) {
        return castsVisibleShadow(
          v.light, v.shadowView, v.shadowViewCount, x - radius, y - radius, z - radius, x + radius, y + radius, z + radius,
          v.lx, v.ly, v.lz, 0,
        );
      }
      figureSphere.center.set(x, y, z);
      figureSphere.radius = radius;
      return frustum.intersectsSphere(figureSphere);
    },

    debugCamera(pos, target): void {
      env.setDebugCamera(pos, target);
    },
    finishDayNightTransition(): void {
      env.setCave(caveAmount(env.viewPosition));
      env.finishTransition();
    },
    debugStats() {
      const i = env.info();
      return {
        calls: i.calls,
        triangles: i.triangles,
        quads: chunks.quadCount,
        lanterns: env.lanterns.count,
        ghosts: ghosts.count,
        prefabs: prefabs.prefabs.length,
        cracks: cracks.count,
      };
    },
    streamStats() {
      const view = env.viewPosition, near = curtainStart(chunks.viewRadius);
      return {
        viewRadius: chunks.viewRadius,
        curtainStart: near,
        columns: chunks.loadedColumns,
        maxColumns: chunks.streamer.maxLoaded,
        backlog: chunks.backlog,
        veiledColumns: chunks.streamer.veiledCount,
        drawnColumns: chunks.drawnColumns,
        shadowColumns: chunks.shadowColumns,
        pendingEdits: chunks.pendingCount,
        unmeshedNear: chunks.streamer.unloadedWithin(view.x, view.z, near),
        streamMs: chunks.streamMs,
        streamColumns: chunks.streamColumns,
        streamMsMax: chunks.streamMsMax,
        backlogMax: chunks.backlogMax,
        loads: chunks.loads,
        unloads: chunks.unloads,
        halos: env.lanterns.haloCount,
        halosDropped: env.lanterns.halosDropped,
        lightRebakes: env.lanterns.rebakes,
        damagedBlocks: durability.size,
        cracks: cracks.count,
        crackCap: MAX_CRACK_INSTANCES,
        crackRebuilds: cracks.rebuilds,
        crackRebuildMs: cracks.lastRebuildMs,
      };
    },
    resetStreamStats(): void {
      chunks.resetStreamStats();
    },
    setCulling(on: boolean): void {
      chunks.culling = on;
    },
  };
}

const tmpGrey = new THREE.Color(0x9a9186);
/** The pale jade of a ward turning a blow. */
const WARD_RIPPLE = 0xd6f2e4;
