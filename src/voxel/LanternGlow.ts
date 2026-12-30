/**
 * LanternGlow — makes Lantern / SpiritLantern voxels the heroes at night.
 *
 *  - tracks every lantern voxel (initial scan + `world.onChange`, so destroyed lanterns
 *    go dark and repaired ones light up again),
 *  - one instanced draw call of additive camera-facing halo sprites,
 *  - a baked light field (see LanternLightField) so every lantern lights the voxels around
 *    it at any distance,
 *  - a small fixed pool of shadow-less PointLights handed to the lanterns nearest the
 *    camera for the things the field cannot reach (avatars, props), cross-faded so
 *    reassignment never pops. The chunk shader ignores these lights.
 */
import * as THREE from 'three';
import { BlockId } from './blocks';
import { LANTERN_LIGHT_DECAY, LanternLightField } from './LanternLightField';
import type { VoxelWorld } from './VoxelWorld';

const MAX_LANTERNS = 1024;
const LIGHT_POOL = 10;
/** Candidates considered for a real light, and how far apart two lit ones must be (a crystal cluster gets one light, not ten). */
const LIGHT_CANDIDATES = 48;
const LIGHT_SPACING = 5;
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

export class LanternGlow {
  readonly group = new THREE.Group();
  /** Light every lantern throws on the voxels, sampled by the chunk shader. */
  readonly field: LanternLightField;
  /** world index -> block id */
  private readonly lanterns = new Map<number, BlockId>();
  private readonly halos: THREE.Mesh;
  private readonly haloGeo: THREE.InstancedBufferGeometry;
  private readonly haloMat: THREE.ShaderMaterial;
  private readonly iPos = new Float32Array(MAX_LANTERNS * 3);
  private readonly iColor = new Float32Array(MAX_LANTERNS * 3);
  private readonly iSize = new Float32Array(MAX_LANTERNS);
  private readonly slots: LightSlot[] = [];
  private dirty = true;
  private assignTimer = 0;
  private readonly unsubscribe: () => void;
  private readonly wanted: number[] = [];
  private readonly wantedDist: number[] = [];
  private readonly picked: number[] = [];

  constructor(private readonly world: VoxelWorld) {
    this.group.name = 'lantern-glow';
    this.field = new LanternLightField(world.sizeX, world.sizeY, world.sizeZ);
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
      uniforms: { uSize: { value: 4 }, uIntensity: { value: 0.2 }, uTime: { value: 0 }, uNight: { value: 0 } },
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
      if (wasL) this.light(idx, oldId, -1);
      if (isL) {
        this.lanterns.set(idx, newId);
        this.light(idx, newId, 1);
      } else this.lanterns.delete(idx);
      this.dirty = true;
    });
    this.rescan();
  }

  get count(): number {
    return this.lanterns.size;
  }

  /**
   * Full rescan (startup and after `world.restoreBox`, which bypasses change listeners). Walks
   * chunk by chunk and skips uniform ones (open sky and solid rock hold no lanterns).
   */
  rescan(): void {
    this.lanterns.clear();
    this.field.clear();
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
    // Ascending voxel key, exactly as a flat scan found them: the halo cap keeps the same
    // lanterns and the light field sums in the same order.
    found.sort((a, b) => a - b);
    for (let n = 0; n < found.length; n++) {
      const id = found[n] % 256, idx = (found[n] - id) / 256;
      this.lanterns.set(idx, id);
      this.light(idx, id, 1);
    }
    this.dirty = true;
  }

  /** Add or remove one glowing voxel's contribution to the light field. */
  private light(idx: number, id: number, sign: number): void {
    const p = this.decode(idx, scratch3);
    const c = glowColor(id);
    const gain = lightGain(id);
    this.field.add(p.x, p.y, p.z, c.r * gain, c.g * gain, c.b * gain, sign);
  }

  private decode(idx: number, out: THREE.Vector3): THREE.Vector3 {
    const w = this.world;
    const layer = w.sizeX * w.sizeZ;
    const y = Math.floor(idx / layer);
    const rem = idx - y * layer;
    const z = Math.floor(rem / w.sizeX);
    return out.set(rem - z * w.sizeX + 0.5, y + 0.5, z + 0.5);
  }

  private rebuildHalos(): void {
    const p = new THREE.Vector3();
    let n = 0;
    for (const [idx, id] of this.lanterns) {
      if (n >= MAX_LANTERNS) break;
      this.decode(idx, p);
      const c = glowColor(id);
      this.iPos[n * 3] = p.x; this.iPos[n * 3 + 1] = p.y; this.iPos[n * 3 + 2] = p.z;
      // Cave crystals and fires come in clusters: a small, soft halo each so they add up to a glow, not a white-out.
      const soft = id === BlockId.SpiritCrystal ? 0.16 : id === BlockId.OvenGlow ? 0.45 : id === BlockId.SpiritLantern ? 0.75 : 1;
      this.iColor[n * 3] = c.r * soft; this.iColor[n * 3 + 1] = c.g * soft; this.iColor[n * 3 + 2] = c.b * soft;
      this.iSize[n] = id === BlockId.SpiritCrystal ? 0.42 : id === BlockId.OvenGlow ? 0.6 : id === BlockId.SpiritLantern ? 0.9 : 1;
      n++;
    }
    this.haloGeo.instanceCount = n;
    this.haloGeo.attributes.iPos.needsUpdate = true;
    this.haloGeo.attributes.iColor.needsUpdate = true;
    this.haloGeo.attributes.iSize.needsUpdate = true;
    this.halos.visible = n > 0;
  }

  /**
   * @param night 0 (day) .. 1 (night) blend
   * @param focus point the light pool should favour (camera position)
   */
  update(dt: number, time: number, night: number, focus: THREE.Vector3): void {
    if (this.dirty) {
      this.dirty = false;
      this.rebuildHalos();
      this.assignTimer = 0;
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
      for (const idx of this.lanterns.keys()) {
        const d = this.decode(idx, p).distanceToSquared(focus);
        if (d > 70 * 70) continue;
        // insertion into a small sorted list of the nearest candidates
        let i = wanted.length;
        if (i >= LIGHT_CANDIDATES && d >= wd[i - 1]) continue;
        while (i > 0 && wd[i - 1] > d) i--;
        wanted.splice(i, 0, idx);
        wd.splice(i, 0, d);
        if (wanted.length > LIGHT_CANDIDATES) {
          wanted.length = LIGHT_CANDIDATES;
          wd.length = LIGHT_CANDIDATES;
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
    this.field.dispose();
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
