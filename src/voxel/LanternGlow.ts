/**
 * LanternGlow — makes Lantern / SpiritLantern voxels the heroes at night.
 *
 *  - tracks every lantern voxel, indexed per chunk column (initial scan + `world.onChange`, so
 *    destroyed lanterns go dark and repaired ones light up again),
 *  - one instanced draw call of additive camera-facing halo sprites, built only for the columns
 *    that currently have a mesh (`setColumnLoaded`, driven by the ChunkRenderer) and are not
 *    wholly behind the opaque part of the fog curtain (`setColumnVeiled`): a halo fades with the
 *    curtain, so out there it adds exactly nothing,
 *  - a baked light field (see LanternLightField) so every lantern lights the voxels around
 *    it at any distance. In a world larger than LIGHT_WINDOW the field is a window that follows
 *    the camera: when the camera has moved WINDOW_REBAKE voxels from the window's centre a second
 *    field is baked over a few frames, then cross-faded in,
 *  - a small fixed pool of shadow-less PointLights handed to the lanterns nearest the
 *    camera for the things the field cannot reach (avatars, props), cross-faded so
 *    reassignment never pops. The chunk shader ignores these lights.
 *
 * Nothing here scans the world or the whole lantern set per frame: halos follow the loaded
 * columns, the light pool looks at the columns around the camera, a re-bake walks the window.
 */
import * as THREE from 'three';
import { BlockId } from './blocks';
import { fogCurtainUniform } from './FogCurtain';
import {
  LANTERN_LIGHT_DECAY, LIGHT_RADIUS, LIGHT_WINDOW, LIGHT_WINDOW_FADE, LanternLightField, createLightVolumeUniforms, type LightVolumeUniforms,
} from './LanternLightField';
import { CHUNK_SIZE, type VoxelWorld } from './VoxelWorld';

/** Halos drawn at once. More glowing voxels than this in view: the nearest columns keep theirs. */
const MAX_HALOS = 1024;
const LIGHT_POOL = 10;
/** Candidates considered for a real light, and how far apart two lit ones must be (a crystal cluster gets one light, not ten). */
const LIGHT_CANDIDATES = 48;
const LIGHT_SPACING = 5;
/** Lanterns further than this from the camera never get a real light. */
const LIGHT_REACH = 70;
/** The light window is re-baked once its ideal position is this many voxels from where it is. */
const WINDOW_REBAKE = 48;
/** Window origins snap to this many voxels. */
const WINDOW_SNAP = 16;
/** Work per frame while a window bakes: lanterns added, and columns looked at. */
const BAKE_LANTERNS = 24;
const BAKE_COLUMNS = 160;
/** Seconds the re-baked window takes to fade in. */
const WINDOW_FADE_SECONDS = 0.6;
const WARM = new THREE.Color(0xffa348);
const SPIRIT = new THREE.Color(0x6ff2e0);
const EMBER = new THREE.Color(0xff7a2a);

const HALO_VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec3 iColor;
attribute float iSize;
uniform float uSize;
uniform float uTime;
uniform float uNight;
uniform vec2 fogCurtain;
varying vec2 vUv;
varying vec3 vColor;
varying float vFlicker;
varying float vNear;
void main() {
  vUv = uv;
  vColor = iColor;
  float ph = dot(iPos, vec3(1.7, 2.3, 3.1));
  vFlicker = 0.9 + 0.1 * sin(uTime * 5.0 + ph) * sin(uTime * 2.3 + ph * 1.7);
  vec4 mv = viewMatrix * vec4(iPos, 1.0);
  // shrink halos that are right in the player's face so they never white out the view
  float nearFade = smoothstep(1.5, 14.0, -mv.z);
  vNear = 0.7 + 0.3 * nearFade;
  // a halo sinks into the fog curtain with the lantern it belongs to
  float curtain = clamp((length(mv.xyz) - fogCurtain.x) * fogCurtain.y, 0.0, 1.0);
  vNear *= 1.0 - curtain * curtain * (3.0 - 2.0 * curtain);
  // far lanterns (rooftops seen from across town) keep a readable glow at night
  float farGrow = 1.0 + clamp(-mv.z - 14.0, 0.0, 130.0) * 0.011 * uNight;
  mv.xy += position.xy * uSize * iSize * vFlicker * (0.75 + 0.25 * nearFade) * farGrow;
  mv.z += 0.8; // pull toward the camera so the halo wraps the lantern cube
  gl_Position = projectionMatrix * mv;
}
`;

const HALO_FRAG = /* glsl */ `
uniform float uIntensity;
varying vec2 vUv;
varying vec3 vColor;
varying float vFlicker;
varying float vNear;
void main() {
  float d = length(vUv - 0.5) * 2.0;
  float a = clamp(1.0 - d, 0.0, 1.0);
  // a wide, gentle aura that is weakest over the lantern cube itself: the cube keeps its
  // own amber instead of being pushed to a white-hot core that bloom then smears
  float glow = a * a * mix(1.0, 0.45, a * a * a) * 0.9;
  // warm the outer glow slightly (deeper orange toward the rim)
  vec3 tint = mix(vec3(1.0, 0.82, 0.62), vec3(1.0), a);
  gl_FragColor = vec4(vColor * tint * glow * uIntensity * vFlicker * vNear, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

interface LightSlot {
  light: THREE.PointLight;
  /** World index of the lantern this slot lights, or -1. */
  key: number;
  /** 0..1 fade. */
  level: number;
}

export interface LanternGlowOptions {
  /** The light-volume uniforms the materials read (default: a private set). */
  uniforms?: LightVolumeUniforms;
  /** Where the light window starts out (the spawn point). Default: the world's origin corner. */
  center?: { x: number; y: number; z: number };
  /**
   * True when a ChunkRenderer reports its columns through `setColumnLoaded`: halos are then drawn
   * for those columns only. Default false: every column counts as loaded (galleries, tests).
   */
  streamed?: boolean;
}

export class LanternGlow {
  readonly group = new THREE.Group();
  /** Halos left out of the last rebuild because more than MAX_HALOS were in view. */
  halosDropped = 0;
  /** Light-window re-bakes finished since start (0 for ever in a world one window covers). */
  rebakes = 0;
  /** world index -> block id */
  private readonly lanterns = new Map<number, BlockId>();
  /** chunk column -> its glowing voxels, each `world index * 256 + block id`. */
  private readonly byColumn = new Map<number, number[]>();
  /** 1 for every column that has a mesh. */
  private readonly columnLoaded: Uint8Array;
  /** 1 for every column reported as wholly behind the opaque part of the fog curtain. */
  private readonly columnVeiled: Uint8Array;
  /** Halos have to be rebuilt, though no glowing voxel and no mesh came or went. */
  private halosStale = false;
  /**
   * Loaded columns that hold at least one glowing voxel (in the order they loaded: the order the
   * halos are drawn in), and how many glowing voxels those of them that are not veiled hold.
   */
  private readonly lit = new Set<number>();
  private litCount = 0;
  private readonly uniforms: LightVolumeUniforms;
  /** The field the shaders read; the one fading out; the one being baked; one kept for reuse. */
  private front: LanternLightField;
  private prev: LanternLightField | null = null;
  private back: LanternLightField | null = null;
  private spare: LanternLightField | null = null;
  private readonly window: readonly [number, number, number];
  private readonly follows: boolean;
  /** Column range of the bake in progress and how many of its columns are done. */
  private bakeX0 = 0;
  private bakeZ0 = 0;
  private bakeNX = 0;
  private bakeNZ = 0;
  private bakeCursor = 0;
  private readonly halos: THREE.Mesh;
  private readonly haloGeo: THREE.InstancedBufferGeometry;
  private readonly haloMat: THREE.ShaderMaterial;
  private readonly iPos = new Float32Array(MAX_HALOS * 3);
  private readonly iColor = new Float32Array(MAX_HALOS * 3);
  private readonly iSize = new Float32Array(MAX_HALOS);
  private readonly slots: LightSlot[] = [];
  private dirty = true;
  private assignTimer = 0;
  private readonly unsubscribe: () => void;
  private readonly wanted: number[] = [];
  private readonly wantedDist: number[] = [];
  private readonly picked: number[] = [];
  private readonly order: number[] = [];
  private readonly focus = new THREE.Vector3();

  constructor(private readonly world: VoxelWorld, options: LanternGlowOptions = {}) {
    this.group.name = 'lantern-glow';
    this.uniforms = options.uniforms ?? createLightVolumeUniforms();
    this.columnLoaded = new Uint8Array(world.chunksX * world.chunksZ);
    this.columnVeiled = new Uint8Array(world.chunksX * world.chunksZ);
    if (!options.streamed) this.columnLoaded.fill(1);
    this.window = [Math.min(world.sizeX, LIGHT_WINDOW[0]), Math.min(world.sizeY, LIGHT_WINDOW[1]), Math.min(world.sizeZ, LIGHT_WINDOW[2])];
    this.follows = this.window[0] < world.sizeX || this.window[1] < world.sizeY || this.window[2] < world.sizeZ;
    this.front = new LanternLightField(this.window[0], this.window[1], this.window[2]);
    if (options.center) this.focus.set(options.center.x, options.center.y, options.center.z);
    const u = this.uniforms;
    u.uLightVolInv.value.set(1 / this.front.sizeX, 1 / this.front.sizeY, 1 / this.front.sizeZ);
    // Hard edge where the window is the whole world (as it always was); a soft one where it is not.
    u.uLightVolEdge.value.set(
      this.window[0] < world.sizeX ? this.front.sizeX / LIGHT_WINDOW_FADE : 1e6,
      this.window[1] < world.sizeY ? this.front.sizeY / LIGHT_WINDOW_FADE : 1e6,
      this.window[2] < world.sizeZ ? this.front.sizeZ / LIGHT_WINDOW_FADE : 1e6,
    );

    const plane = new THREE.PlaneGeometry(1, 1);
    this.haloGeo = new THREE.InstancedBufferGeometry();
    this.haloGeo.index = plane.index;
    this.haloGeo.setAttribute('position', plane.attributes.position);
    this.haloGeo.setAttribute('uv', plane.attributes.uv);
    const posAttr = new THREE.InstancedBufferAttribute(this.iPos, 3);
    const colAttr = new THREE.InstancedBufferAttribute(this.iColor, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    colAttr.setUsage(THREE.DynamicDrawUsage);
    this.haloGeo.setAttribute('iPos', posAttr);
    this.haloGeo.setAttribute('iColor', colAttr);
    const sizeAttr = new THREE.InstancedBufferAttribute(this.iSize, 1);
    sizeAttr.setUsage(THREE.DynamicDrawUsage);
    this.haloGeo.setAttribute('iSize', sizeAttr);
    this.haloGeo.instanceCount = 0;
    this.haloMat = new THREE.ShaderMaterial({
      uniforms: { uSize: { value: 4 }, uIntensity: { value: 0.2 }, uTime: { value: 0 }, uNight: { value: 0 }, fogCurtain: fogCurtainUniform() },
      vertexShader: HALO_VERT,
      fragmentShader: HALO_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.halos = new THREE.Mesh(this.haloGeo, this.haloMat);
    this.halos.frustumCulled = false;
    this.halos.renderOrder = 3;
    this.group.add(this.halos);

    for (let i = 0; i < LIGHT_POOL; i++) {
      const light = new THREE.PointLight(WARM, 0, 17, LANTERN_LIGHT_DECAY);
      light.position.set(world.sizeX / 2, -40, world.sizeZ / 2);
      this.group.add(light);
      this.slots.push({ light, key: -1, level: 0 });
    }

    this.unsubscribe = world.onChange((x, y, z, oldId, newId) => {
      const wasL = glows(oldId);
      const isL = glows(newId);
      if (!wasL && !isL) return;
      const idx = world.index(x, y, z);
      const col = (x >> 4) + (z >> 4) * world.chunksX;
      if (wasL) {
        this.light(idx, oldId, -1, col);
        this.unindex(idx, oldId, col);
      }
      if (isL) {
        this.index(idx, newId, col);
        this.light(idx, newId, 1, col);
      }
    });
    this.rescan();
  }

  /** The light field the shaders currently read. */
  get field(): LanternLightField {
    return this.front;
  }

  /** Glowing voxels in the whole world. */
  get count(): number {
    return this.lanterns.size;
  }

  /** Halos drawn (glowing voxels in loaded columns, up to MAX_HALOS). */
  get haloCount(): number {
    return this.haloGeo.instanceCount;
  }

  /**
   * The ChunkRenderer reports every column that gained or lost its mesh: halos follow. A column
   * that loses its mesh is no longer veiled either.
   */
  setColumnLoaded(column: number, loaded: boolean): void {
    const flag = loaded ? 1 : 0;
    if (this.columnLoaded[column] === flag) return;
    this.columnLoaded[column] = flag;
    const veiled = this.columnVeiled[column] === 1;
    if (!loaded) this.columnVeiled[column] = 0;
    const list = this.byColumn.get(column);
    if (!list || list.length === 0) return;
    if (loaded) this.lit.add(column);
    else this.lit.delete(column);
    if (!veiled) this.litCount += loaded ? list.length : -list.length;
    this.dirty = true;
  }

  /**
   * The ChunkRenderer reports the columns that go wholly behind the opaque part of the fog
   * curtain and come out of it. Their halos are left out (they would add nothing to the frame).
   * Unlike a mesh coming or going this does not make the light pool choose again: the pool only
   * looks near the camera.
   */
  setColumnVeiled(column: number, veiled: boolean): void {
    const flag = veiled ? 1 : 0;
    if (this.columnVeiled[column] === flag) return;
    this.columnVeiled[column] = flag;
    if (this.columnLoaded[column] === 0) return;
    const list = this.byColumn.get(column);
    if (!list || list.length === 0) return;
    this.litCount += veiled ? -list.length : list.length;
    this.halosStale = true;
  }

  private index(idx: number, id: number, col: number): void {
    this.lanterns.set(idx, id);
    let list = this.byColumn.get(col);
    if (!list) this.byColumn.set(col, (list = []));
    list.push(idx * 256 + id);
    if (this.columnLoaded[col] === 1) {
      this.lit.add(col);
      if (this.columnVeiled[col] === 0) this.litCount++;
      this.dirty = true;
    }
  }

  private unindex(idx: number, id: number, col: number): void {
    this.lanterns.delete(idx);
    const list = this.byColumn.get(col);
    const at = list ? list.indexOf(idx * 256 + id) : -1;
    if (!list || at < 0) return;
    list[at] = list[list.length - 1];
    list.pop();
    if (list.length === 0) this.byColumn.delete(col);
    if (this.columnLoaded[col] === 1) {
      if (list.length === 0) this.lit.delete(col);
      if (this.columnVeiled[col] === 0) this.litCount--;
      this.dirty = true;
    }
  }

  /**
   * Full rescan (startup and after `world.restoreBox`, which bypasses change listeners). Walks
   * chunk by chunk and skips uniform ones (open sky and solid rock hold no lanterns).
   */
  rescan(): void {
    this.lanterns.clear();
    this.byColumn.clear();
    this.lit.clear();
    this.litCount = 0;
    // A window that was baking or fading in is dropped: the front field is rebuilt in place.
    this.spare = this.spare ?? this.back ?? this.prev;
    this.back = null;
    this.prev = null;
    const o = this.windowOrigin(this.focus, scratch);
    this.front.reset(o.x, o.y, o.z);
    this.showFront();
    const world = this.world;
    /** voxel key * 256 + block id, so one numeric sort orders by key. */
    const found: number[] = [];
    world.forEachChunk(null, (c) => {
      if (c.uniform >= 0 && !glows(c.uniform)) return;
      const d = c.data;
      for (let li = 0; li < d.length; li++) {
        const id = d[li];
        if (glows(id)) found.push(world.index(c.x0 + (li & 15), c.y0 + (li >> 8), c.z0 + ((li >> 4) & 15)) * 256 + id);
      }
    });
    // Ascending voxel key, exactly as a flat scan found them: the light field sums in the same order.
    found.sort((a, b) => a - b);
    const p = scratch3;
    for (let n = 0; n < found.length; n++) {
      const id = found[n] % 256, idx = (found[n] - id) / 256;
      this.decode(idx, p);
      const col = (p.x >> 4) + (p.z >> 4) * world.chunksX;
      this.index(idx, id, col);
      this.light(idx, id, 1, col);
    }
    this.dirty = true;
  }

  /** Add or remove one glowing voxel's contribution to every live light field. */
  private light(idx: number, id: number, sign: number, col: number): void {
    const p = this.decode(idx, scratch3);
    const c = glowColor(id);
    const gain = lightGain(id);
    const r = c.r * gain, g = c.g * gain, b = c.b * gain;
    this.front.add(p.x, p.y, p.z, r, g, b, sign);
    if (this.prev) this.prev.add(p.x, p.y, p.z, r, g, b, sign);
    // The window being baked takes the change now if it has passed this column; otherwise it
    // will find the lantern in the index (or not find it) when it gets there.
    if (this.back && this.bakedColumn(col)) this.back.add(p.x, p.y, p.z, r, g, b, sign);
  }

  private decode(idx: number, out: THREE.Vector3): THREE.Vector3 {
    const w = this.world;
    const layer = w.sizeX * w.sizeZ;
    const y = Math.floor(idx / layer);
    const rem = idx - y * layer;
    const z = Math.floor(rem / w.sizeX);
    return out.set(rem - z * w.sizeX + 0.5, y + 0.5, z + 0.5);
  }

  // ------------------------------------------------------------------ the light window

  /** Minimum corner of the window that best covers `focus`: centred, snapped, kept inside the world. */
  private windowOrigin(focus: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const w = this.world, win = this.window;
    return out.set(snapOrigin(focus.x, win[0], w.sizeX), snapOrigin(focus.y, win[1], w.sizeY), snapOrigin(focus.z, win[2], w.sizeZ));
  }

  /** Point the shaders at the front field alone. */
  private showFront(): void {
    const u = this.uniforms, f = this.front;
    u.uLightVol.value = f.texture;
    u.uLightVolOrigin.value.set(f.originX, f.originY, f.originZ);
    u.uLightVolPrev.value = f.texture;
    u.uLightVolPrevOrigin.value.set(f.originX, f.originY, f.originZ);
    u.uLightVolBlend.value = 1;
  }

  private bakedColumn(col: number): boolean {
    const cx = col % this.world.chunksX, cz = (col - cx) / this.world.chunksX;
    const i = cx - this.bakeX0, k = cz - this.bakeZ0;
    return i >= 0 && k >= 0 && i < this.bakeNX && k < this.bakeNZ && i + k * this.bakeNX < this.bakeCursor;
  }

  /** Follow the camera: start a bake when the window is off-centre, advance it, fade it in. */
  private updateWindow(dt: number): void {
    const u = this.uniforms;
    if (this.prev) {
      u.uLightVolBlend.value = Math.min(1, u.uLightVolBlend.value + dt / WINDOW_FADE_SECONDS);
      if (u.uLightVolBlend.value >= 1) {
        this.spare = this.prev;
        this.prev = null;
        this.showFront();
      }
      return;
    }
    const world = this.world;
    if (!this.back) {
      const o = this.windowOrigin(this.focus, scratch);
      const f = this.front;
      const dx = o.x - f.originX, dy = o.y - f.originY, dz = o.z - f.originZ;
      if (dx * dx + dy * dy + dz * dz < WINDOW_REBAKE * WINDOW_REBAKE) return;
      const fresh = this.spare ?? new LanternLightField(this.window[0], this.window[1], this.window[2]);
      this.spare = null;
      fresh.reset(o.x, o.y, o.z);
      this.back = fresh;
      // Every column a lantern could light the window from.
      this.bakeX0 = Math.max(0, Math.floor((o.x - LIGHT_RADIUS) / CHUNK_SIZE));
      this.bakeZ0 = Math.max(0, Math.floor((o.z - LIGHT_RADIUS) / CHUNK_SIZE));
      this.bakeNX = Math.min(world.chunksX - 1, Math.floor((o.x + fresh.sizeX + LIGHT_RADIUS) / CHUNK_SIZE)) - this.bakeX0 + 1;
      this.bakeNZ = Math.min(world.chunksZ - 1, Math.floor((o.z + fresh.sizeZ + LIGHT_RADIUS) / CHUNK_SIZE)) - this.bakeZ0 + 1;
      this.bakeCursor = 0;
    }
    const back = this.back;
    const total = this.bakeNX * this.bakeNZ;
    const p = scratch3;
    let lanterns = 0, columns = 0;
    while (this.bakeCursor < total && lanterns < BAKE_LANTERNS && columns < BAKE_COLUMNS) {
      const i = this.bakeCursor % this.bakeNX, k = (this.bakeCursor - i) / this.bakeNX;
      const list = this.byColumn.get(this.bakeX0 + i + (this.bakeZ0 + k) * world.chunksX);
      this.bakeCursor++;
      columns++;
      if (!list) continue;
      for (let n = 0; n < list.length; n++) {
        const id = list[n] % 256;
        this.decode((list[n] - id) / 256, p);
        if (!back.reaches(p.x, p.y, p.z)) continue;
        const c = glowColor(id), gain = lightGain(id);
        back.add(p.x, p.y, p.z, c.r * gain, c.g * gain, c.b * gain, 1);
        lanterns++;
      }
    }
    if (this.bakeCursor < total) return;
    // Baked: the new window fades in over the old one, so no pool of light switches on or off.
    this.prev = this.front;
    this.front = back;
    this.back = null;
    this.bakeNX = this.bakeNZ = 0;
    u.uLightVolPrev.value = this.prev.texture;
    u.uLightVolPrevOrigin.value.set(this.prev.originX, this.prev.originY, this.prev.originZ);
    u.uLightVol.value = this.front.texture;
    u.uLightVolOrigin.value.set(this.front.originX, this.front.originY, this.front.originZ);
    u.uLightVolBlend.value = 0;
    this.rebakes++;
  }

  // ------------------------------------------------------------------ halos

  private rebuildHalos(): void {
    const p = scratch3;
    const world = this.world;
    let columns: Iterable<number> = this.lit;
    if (this.litCount > MAX_HALOS) {
      // Too many to draw: nearest columns first, so the ones left out are the furthest.
      const order = this.order, f = this.focus;
      order.length = 0;
      for (const col of this.lit) if (this.columnVeiled[col] === 0) order.push(col);
      const d = (col: number): number => {
        const cx = col % world.chunksX, cz = (col - cx) / world.chunksX;
        const dx = (cx + 0.5) * CHUNK_SIZE - f.x, dz = (cz + 0.5) * CHUNK_SIZE - f.z;
        return dx * dx + dz * dz;
      };
      order.sort((a, b) => d(a) - d(b));
      columns = order;
    }
    let n = 0;
    fill: for (const col of columns) {
      if (this.columnVeiled[col] === 1) continue;
      const list = this.byColumn.get(col)!;
      for (let i = 0; i < list.length; i++) {
        if (n >= MAX_HALOS) break fill;
        const id = list[i] % 256;
        this.decode((list[i] - id) / 256, p);
        const c = glowColor(id);
        this.iPos[n * 3] = p.x; this.iPos[n * 3 + 1] = p.y; this.iPos[n * 3 + 2] = p.z;
        // Cave crystals and fires come in clusters: a small, soft halo each so they add up to a glow, not a white-out.
        const soft = id === BlockId.SpiritCrystal ? 0.16 : id === BlockId.OvenGlow ? 0.45 : id === BlockId.SpiritLantern ? 0.75 : 1;
        this.iColor[n * 3] = c.r * soft; this.iColor[n * 3 + 1] = c.g * soft; this.iColor[n * 3 + 2] = c.b * soft;
        this.iSize[n] = id === BlockId.SpiritCrystal ? 0.42 : id === BlockId.OvenGlow ? 0.6 : id === BlockId.SpiritLantern ? 0.9 : 1;
        n++;
      }
    }
    this.halosDropped = this.litCount - n;
    this.haloGeo.instanceCount = n;
    this.haloGeo.attributes.iPos.needsUpdate = true;
    this.haloGeo.attributes.iColor.needsUpdate = true;
    this.haloGeo.attributes.iSize.needsUpdate = true;
    this.halos.visible = n > 0;
  }

  /**
   * @param night 0 (day) .. 1 (night) blend
   * @param focus point the light pool and the light window favour (camera position)
   */
  update(dt: number, time: number, night: number, focus: THREE.Vector3): void {
    this.focus.copy(focus);
    if (this.follows) this.updateWindow(dt);
    if (this.dirty) {
      this.dirty = false;
      this.halosStale = false;
      this.rebuildHalos();
      this.assignTimer = 0;
    } else if (this.halosStale) {
      this.halosStale = false;
      this.rebuildHalos();
    }
    const u = this.haloMat.uniforms;
    u.uTime.value = time;
    u.uSize.value = 2.4 + 2.0 * night;
    u.uIntensity.value = 0.08 + 0.32 * night;
    u.uNight.value = night;

    // ---- choose the lanterns that deserve a real light
    this.assignTimer -= dt;
    if (this.assignTimer <= 0) {
      this.assignTimer = 0.3;
      const wanted = this.wanted, wd = this.wantedDist;
      wanted.length = 0;
      wd.length = 0;
      const p = scratch;
      const world = this.world;
      // Only the columns within reach of the camera are looked at, never the whole lantern set.
      const cx0 = Math.max(0, Math.floor((focus.x - LIGHT_REACH) / CHUNK_SIZE)), cx1 = Math.min(world.chunksX - 1, Math.floor((focus.x + LIGHT_REACH) / CHUNK_SIZE));
      const cz0 = Math.max(0, Math.floor((focus.z - LIGHT_REACH) / CHUNK_SIZE)), cz1 = Math.min(world.chunksZ - 1, Math.floor((focus.z + LIGHT_REACH) / CHUNK_SIZE));
      for (let cz = cz0; cz <= cz1; cz++) {
        for (let cx = cx0; cx <= cx1; cx++) {
          const list = this.byColumn.get(cx + cz * world.chunksX);
          if (!list) continue;
          for (let n = 0; n < list.length; n++) {
            const idx = Math.floor(list[n] / 256);
            const d = this.decode(idx, p).distanceToSquared(focus);
            if (d > LIGHT_REACH * LIGHT_REACH) continue;
            // insertion into a small sorted list of the nearest candidates (ties: lower voxel key first)
            let i = wanted.length;
            if (i >= LIGHT_CANDIDATES && d >= wd[i - 1]) continue;
            while (i > 0 && (wd[i - 1] > d || (wd[i - 1] === d && wanted[i - 1] > idx))) i--;
            wanted.splice(i, 0, idx);
            wd.splice(i, 0, d);
            if (wanted.length > LIGHT_CANDIDATES) {
              wanted.length = LIGHT_CANDIDATES;
              wd.length = LIGHT_CANDIDATES;
            }
          }
        }
      }
      // Nearest first, but never two lights within LIGHT_SPACING of each other.
      {
        const picked = this.picked;
        picked.length = 0;
        const q = scratch2;
        for (let i = 0; i < wanted.length && picked.length < LIGHT_POOL; i++) {
          this.decode(wanted[i], p);
          let ok = true;
          for (let k = 0; k < picked.length && ok; k++) if (this.decode(picked[k], q).distanceToSquared(p) < LIGHT_SPACING * LIGHT_SPACING) ok = false;
          if (ok) picked.push(wanted[i]);
        }
        wanted.length = 0;
        for (const idx of picked) wanted.push(idx);
      }
      // Slots whose lantern fell out of the set fade out, then get reassigned below.
      for (const s of this.slots) if (s.key >= 0 && !wanted.includes(s.key)) s.key = -1;
      for (const idx of wanted) {
        if (this.slots.some((s) => s.key === idx)) continue;
        const free = this.slots.find((s) => s.key === -1 && s.level <= 0.02);
        if (!free) continue;
        free.key = idx;
        this.decode(idx, free.light.position);
        const id = this.lanterns.get(idx)!;
        free.light.color.copy(glowColor(id));
        free.light.userData.gain = id === BlockId.SpiritCrystal ? 0.5 : id === BlockId.OvenGlow ? 0.6 : 1;
      }
    }

    const peak = 13 * night;
    for (const s of this.slots) {
      const target = s.key >= 0 ? 1 : 0;
      const rate = dt * (target > s.level ? 3.5 : 5);
      s.level += Math.max(-rate, Math.min(rate, target - s.level));
      s.light.intensity = peak * s.level * (s.light.userData.gain ?? 1);
    }
  }

  dispose(): void {
    this.unsubscribe();
    this.front.dispose();
    this.prev?.dispose();
    this.back?.dispose();
    this.spare?.dispose();
    this.haloGeo.dispose();
    this.haloMat.dispose();
  }
}

const scratch = new THREE.Vector3();
const scratch2 = new THREE.Vector3();
const scratch3 = new THREE.Vector3();

/** How much light a glowing voxel adds to the field. Crystals and fires come in clusters. */
function lightGain(id: number): number {
  return id === BlockId.SpiritCrystal ? 0.12 : id === BlockId.OvenGlow ? 0.5 : id === BlockId.SpiritLantern ? 0.6 : 1;
}

/** Blocks that carry a halo and may be given a real light: lanterns, cave crystals, fires. */
function glows(id: number): boolean {
  return id === BlockId.Lantern || id === BlockId.SpiritLantern || id === BlockId.SpiritCrystal || id === BlockId.OvenGlow;
}

function glowColor(id: number): THREE.Color {
  return id === BlockId.SpiritLantern || id === BlockId.SpiritCrystal ? SPIRIT : id === BlockId.OvenGlow ? EMBER : WARM;
}

/** One axis of a window origin: centred on `focus`, snapped, clamped into the world, on a field texel. */
function snapOrigin(focus: number, windowSize: number, worldSize: number): number {
  if (windowSize >= worldSize) return 0;
  const o = Math.max(0, Math.min(worldSize - windowSize, Math.round((focus - windowSize / 2) / WINDOW_SNAP) * WINDOW_SNAP));
  return o - (o % 2);
}
