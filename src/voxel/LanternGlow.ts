/**
 * LanternGlow — makes Lantern / SpiritLantern voxels the heroes at night.
 *
 *  - tracks every lantern voxel (initial scan + `world.onChange`, so destroyed lanterns
 *    go dark and repaired ones light up again),
 *  - one instanced draw call of additive camera-facing halo sprites,
 *  - a small fixed pool of shadow-less PointLights handed to the lanterns nearest the
 *    camera, cross-faded so reassignment never pops.
 */
import * as THREE from 'three';
import { BlockId } from './blocks';
import type { VoxelWorld } from './VoxelWorld';

const MAX_LANTERNS = 512;
const LIGHT_POOL = 8;
const WARM = new THREE.Color(0xffa348);
const SPIRIT = new THREE.Color(0x6ff2e0);

const HALO_VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec3 iColor;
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
  vNear = 0.35 + 0.65 * nearFade;
  // far lanterns (rooftops seen from across town) keep a readable glow at night
  float farGrow = 1.0 + clamp(-mv.z - 14.0, 0.0, 130.0) * 0.011 * uNight;
  mv.xy += position.xy * uSize * vFlicker * (0.6 + 0.4 * nearFade) * farGrow;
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
  float glow = a * a * a * 0.85 + pow(a, 9.0) * 1.6;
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
  /** world index -> block id */
  private readonly lanterns = new Map<number, BlockId>();
  private readonly halos: THREE.Mesh;
  private readonly haloGeo: THREE.InstancedBufferGeometry;
  private readonly haloMat: THREE.ShaderMaterial;
  private readonly iPos = new Float32Array(MAX_LANTERNS * 3);
  private readonly iColor = new Float32Array(MAX_LANTERNS * 3);
  private readonly slots: LightSlot[] = [];
  private dirty = true;
  private assignTimer = 0;
  private readonly unsubscribe: () => void;
  private readonly wanted: number[] = [];
  private readonly wantedDist: number[] = [];

  constructor(private readonly world: VoxelWorld) {
    this.group.name = 'lantern-glow';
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
      const light = new THREE.PointLight(WARM, 0, 17, 1.5);
      light.position.set(64, -40, 64);
      this.group.add(light);
      this.slots.push({ light, key: -1, level: 0 });
    }

    this.unsubscribe = world.onChange((x, y, z, oldId, newId) => {
      const wasL = oldId === BlockId.Lantern || oldId === BlockId.SpiritLantern;
      const isL = newId === BlockId.Lantern || newId === BlockId.SpiritLantern;
      if (!wasL && !isL) return;
      const idx = world.index(x, y, z);
      if (isL) this.lanterns.set(idx, newId);
      else this.lanterns.delete(idx);
      this.dirty = true;
    });
    this.rescan();
  }

  get count(): number {
    return this.lanterns.size;
  }

  /** Full rescan (startup and after `world.restore`, which bypasses change listeners). */
  rescan(): void {
    this.lanterns.clear();
    const data = this.world.data;
    for (let i = 0; i < data.length; i++) {
      const id = data[i];
      if (id === BlockId.Lantern || id === BlockId.SpiritLantern) this.lanterns.set(i, id);
    }
    this.dirty = true;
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
      const c = id === BlockId.SpiritLantern ? SPIRIT : WARM;
      this.iPos[n * 3] = p.x; this.iPos[n * 3 + 1] = p.y; this.iPos[n * 3 + 2] = p.z;
      this.iColor[n * 3] = c.r; this.iColor[n * 3 + 1] = c.g; this.iColor[n * 3 + 2] = c.b;
      n++;
    }
    this.haloGeo.instanceCount = n;
    this.haloGeo.attributes.iPos.needsUpdate = true;
    this.haloGeo.attributes.iColor.needsUpdate = true;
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
    u.uSize.value = 2.4 + 2.2 * night;
    u.uIntensity.value = 0.08 + 0.4 * night;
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
        // insertion into a tiny sorted list
        let i = wanted.length;
        if (i >= LIGHT_POOL && d >= wd[i - 1]) continue;
        while (i > 0 && wd[i - 1] > d) i--;
        wanted.splice(i, 0, idx);
        wd.splice(i, 0, d);
        if (wanted.length > LIGHT_POOL) {
          wanted.length = LIGHT_POOL;
          wd.length = LIGHT_POOL;
        }
      }
      // Slots whose lantern fell out of the set fade out, then get reassigned below.
      for (const s of this.slots) if (s.key >= 0 && !wanted.includes(s.key)) s.key = -1;
      for (const idx of wanted) {
        if (this.slots.some((s) => s.key === idx)) continue;
        const free = this.slots.find((s) => s.key === -1 && s.level <= 0.02);
        if (!free) continue;
        free.key = idx;
        this.decode(idx, free.light.position);
        free.light.color.copy(this.lanterns.get(idx) === BlockId.SpiritLantern ? SPIRIT : WARM);
      }
    }

    const peak = 13 * night;
    for (const s of this.slots) {
      const target = s.key >= 0 ? 1 : 0;
      const rate = dt * (target > s.level ? 3.5 : 5);
      s.level += Math.max(-rate, Math.min(rate, target - s.level));
      s.light.intensity = peak * s.level;
    }
  }

  dispose(): void {
    this.unsubscribe();
    this.haloGeo.dispose();
    this.haloMat.dispose();
  }
}

const scratch = new THREE.Vector3();
