/**
 * Module 1 — voxel system entry point.
 *
 * Wires together: procedural town + prefab blueprints, greedy chunk meshes, the
 * day/night environment (lights, sky, fog, lanterns, bloom), pooled effects, the
 * ghost-voxel repair preview and the micro-prop furniture (drawn, shattered and reset here).
 */
import * as THREE from 'three';
import type { GameContext, IVoxelSystem, TownLandmarks, VoxelRecord } from '../types';
import { BLOCKS } from './blocks';
import { createChunkMaterials } from './ChunkMaterial';
import { ChunkRenderer } from './ChunkRenderer';
import { Effects } from './Effects';
import { Environment } from './Environment';
import { GhostVoxels } from './GhostVoxels';
import { PrefabRegistry } from './PrefabRegistry';
import type { PropField } from './props/field';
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
  /** Draw calls / triangles of the last frame, chunk quad count, lanterns, ghosts. */
  debugStats(): { calls: number; triangles: number; quads: number; lanterns: number; ghosts: number; prefabs: number };
}

/** Furniture further than this from the camera is not drawn. */
const PROP_DRAW_DISTANCE = 96;
/** Real point lights shared by the glowing props nearest the camera. */
const PROP_LIGHTS = 4;
/**
 * Voxel chunks within this many chunk columns of the view stay dense. Further out, a chunk
 * nobody has written for `world.freezeAfterSweeps` frames (about two minutes) is run-length
 * coded by the sweeper, one chunk per frame. Freezing is lossless and invisible to readers.
 */
const HOT_CHUNK_RADIUS = 14;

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
  const wholeWorld = { min: { x: 0, y: 0, z: 0 }, max: { x: world.sizeX - 1, y: world.sizeY - 1, z: world.sizeZ - 1 } };
  for (const s of realm.settlements) s.nodes.watch();
  const resetListeners: (() => void)[] = [];

  // ---- rendering
  const materials = createChunkMaterials();
  const chunks = new ChunkRenderer(world, materials);
  scene.add(chunks.group);
  const env = new Environment(ctx, materials);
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
  const showProps = (): void => propRenderer.setProps(props.props.filter((p) => !p.shattered));
  showProps();
  props.onChange(showProps);

  chunks.flush();
  ctx.game.isNight = false;

  const dustColor = new THREE.Color();
  const tmp = new THREE.Vector3();

  let hotX = 0, hotZ = 0;
  const keepHot = (cx: number, cz: number): boolean => {
    const dx = cx - hotX, dz = cz - hotZ;
    return dx * dx + dz * dz <= HOT_CHUNK_RADIUS * HOT_CHUNK_RADIUS;
  };

  function setNight(night: boolean): void {
    if (env.isNightTarget === night && ctx.game.isNight === night) return;
    env.setNight(night);
    ctx.game.isNight = night;
    ctx.events.emit('dayNight', { isNight: night });
    ctx.audio.play('ui', 0.6, night ? 0.8 : 1.2);
  }

  function explode(position: THREE.Vector3, radius: number, opts?: { color?: number; debrisForce?: number }): VoxelRecord[] {
    if (!(radius > 0) || !Number.isFinite(position.x + position.y + position.z + radius)) return [];
    const removed = world.carveSphere(position.x, position.y, position.z, radius);
    const color = opts?.color ?? 0xffa24a;
    const force = opts?.debrisForce ?? 7 + radius * 2;
    // Furniture the blast touches flies apart whole. This is the only place props shatter.
    const broken = props.shatterInSphere(position, radius);
    if (broken.debris.length > 0) propDebris.spawn(broken.debris);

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

  function resetTown(): void {
    world.restoreBox(wholeWorld.min, wholeWorld.max);
    props.reset();
    prefabs.resync();
    // The pristine world predates every commission, so stand those buildings back up from
    // their blueprints (the sim closes their jobs on `worldReset`, so each one is "done").
    prefabs.rebuildFrom(generatedPrefabs);
    for (const s of realm.settlements) s.nodes.reapplyAll();
    env.lanterns.rescan();
    fx.clear();
    ghosts.invalidate();
    ctx.game.nearestDamagedPrefab = null;
    for (const fn of resetListeners) fn();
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

    update(dt: number): void {
      // With a village the clock owns day and night (N skips ahead there).
      if (!ctx.village && ctx.input.pressed('KeyN')) setNight(!env.isNightTarget);
      env.setCave(caveAmount(env.viewPosition));
      env.update(dt);
      chunks.update(env.viewPosition);
      hotX = Math.floor(env.viewPosition.x) >> 4;
      hotZ = Math.floor(env.viewPosition.z) >> 4;
      world.sweep(keepHot, 1);
      fx.setDustBrightness(1 - 0.6 * env.darkness);
      fx.update(dt);
      ghosts.update(dt);
      propRenderer.update(dt, env.viewPosition);
      propDebris.update(dt);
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
    onReset(fn: () => void): void {
      resetListeners.push(fn);
    },
    setNight,
    toggleDayNight(): void {
      setNight(!env.isNightTarget);
    },
    explode,

    flushMeshes(): void {
      chunks.flush();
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
      };
    },
  };
}

const tmpGrey = new THREE.Color(0x9a9186);
