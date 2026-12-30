/**
 * Draws placed props: one cached geometry and one InstancedMesh per kind of prop, so a town full
 * of furniture costs a couple of dozen draw calls.
 *
 * The material follows the chunk material (dark-albedo lift, night tint, faint seams, the baked
 * lantern light field) so props sit in the same light as the walls around them. Pass
 * `materials.uniforms` from createChunkMaterials() and day / night just follows along.
 */
import * as THREE from 'three';
import { POINT_LIGHT_MARKER, type ChunkMaterials } from '../ChunkMaterial';
import { FIELD_MAX, LANTERN_LIGHT_DECAY } from '../LanternLightField';
import { getProp } from './catalog';
import { meshMicroGrid } from './mesher';
import { propDims, propPivot, propToWorld, type PlacedProp, type Vec3 } from './placement';
import { MICRO, MICRO_PER_VOXEL, type MicroPropDef } from './schema';
import { cachedGrid, shatterPropsInRadius, stepDebris, type MicroDebris, type ShatterOptions, type ShatterResult } from './shatter';

export type PropUniforms = Pick<ChunkMaterials['uniforms'], 'uEmissive' | 'uSeam' | 'uNight' | 'uNightTint' | 'uLightVol' | 'uLightVolInv' | 'uLantern'>;

export interface PropRendererOptions {
  /** Share the chunk material's uniforms to follow day / night and lantern light. */
  uniforms?: PropUniforms;
  /** Props further than this from the camera are skipped. Default 90. */
  maxDistance?: number;
  /** Real point lights handed to the nearest glowing props. Fixed for the renderer's life. Default 6. */
  lights?: number;
}

const PARS_VERTEX = /* glsl */ `
attribute float aEmissive;
varying float vPropGlow;
varying vec3 vPropPos;
varying vec3 vPropNormal;
varying vec3 vPropWorld;
varying float vPropPhase;
`;

const MAIN_VERTEX = /* glsl */ `
{
  vPropGlow = aEmissive;
  vPropPos = position * ${MICRO_PER_VOXEL.toFixed(1)};
  mat4 propM = modelMatrix;
  #ifdef USE_INSTANCING
    propM = modelMatrix * instanceMatrix;
  #endif
  vPropWorld = (propM * vec4(position, 1.0)).xyz;
  vPropNormal = normal;
  vPropWorld += normalize(mat3(propM) * normal) * 0.4;
  vPropPhase = dot(propM[3].xyz, vec3(1.7, 2.3, 3.1));
}
`;

const PARS_FRAGMENT = /* glsl */ `
varying float vPropGlow;
varying vec3 vPropPos;
varying vec3 vPropNormal;
varying vec3 vPropWorld;
varying float vPropPhase;
uniform float uEmissive;
uniform float uSeam;
uniform float uNight;
uniform vec3 uNightTint;
uniform float uPropTime;
uniform highp sampler3D uLightVol;
uniform vec3 uLightVolInv;
uniform float uLantern;
`;

const COLOR_FRAGMENT = /* glsl */ `
{
  // Dark lacquer and iron are lifted further at night, or small props sink into the floor.
  diffuseColor.rgb = pow(diffuseColor.rgb, vec3(mix(0.86, 0.79, uNight)));
  float propLum = dot(diffuseColor.rgb, vec3(0.3, 0.5, 0.2));
  diffuseColor.rgb *= mix(vec3(1.0), uNightTint, uNight * 0.35 * smoothstep(0.22, 0.6, propLum) * (1.0 - step(0.2, vPropGlow)));
  // and lean them warm: furniture is lived beside lamps, not under open moonlight
  diffuseColor.rgb *= mix(vec3(1.0), vec3(1.14, 1.0, 0.8), uNight);
  vec3 propF = fract(vPropPos);
  vec3 propN = abs(vPropNormal);
  vec2 propUv = propN.x > 0.5 ? propF.yz : (propN.y > 0.5 ? propF.xz : propF.xy);
  float propEdge = min(min(propUv.x, 1.0 - propUv.x), min(propUv.y, 1.0 - propUv.y));
  float propDist = length(vViewPosition);
  float propLine = (1.0 - smoothstep(0.0, 0.05 + propDist * 0.005, propEdge)) * (1.0 - smoothstep(5.0, 18.0, propDist));
  diffuseColor.rgb *= 1.0 - propLine * uSeam * 0.13;
}
`;

const EMISSIVE_FRAGMENT = /* glsl */ `
{
  float propFlicker = 0.95 + 0.05 * sin(uPropTime * 7.0 + vPropPhase) * sin(uPropTime * 3.1 + vPropPhase * 1.7);
  totalEmissiveRadiance += vColor.rgb * max(vPropGlow, 0.0) * uEmissive * propFlicker;
}
`;

const LANTERN_FRAGMENT = /* glsl */ `
{
  vec3 lvP = vPropWorld * uLightVolInv;
  vec3 lv = texture(uLightVol, lvP).rgb;
  float lvIn = step(0.0, min(min(lvP.x, lvP.y), lvP.z)) * step(max(max(lvP.x, lvP.y), lvP.z), 1.0);
  vec3 lvLit = lv * lv * (${FIELD_MAX.toFixed(1)} * uLantern * lvIn * (1.0 - smoothstep(0.5, 0.9, vPropGlow))) * diffuseColor.rgb;
  reflectedLight.indirectDiffuse += lvLit / (1.0 + 0.7 * max(lvLit.r, max(lvLit.g, lvLit.b)));
}
`;

function defaultUniforms(): PropUniforms {
  const vol = new THREE.Data3DTexture(new Uint8Array(4), 1, 1, 1);
  vol.needsUpdate = true;
  return {
    uEmissive: { value: 0.6 },
    uSeam: { value: 1 },
    uNight: { value: 0 },
    uNightTint: { value: new THREE.Color(0.5, 0.58, 0.78) },
    uLightVol: { value: vol },
    uLightVolInv: { value: new THREE.Vector3(1, 1, 1) },
    uLantern: { value: 0 },
  };
}

function createPropMaterial(uniforms: PropUniforms, time: { value: number }): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (shader) => {
    // Picked one by one: the chunk set carries uniforms this shader does not declare.
    const { uEmissive, uSeam, uNight, uNightTint, uLightVol, uLightVolInv, uLantern } = uniforms;
    Object.assign(shader.uniforms, { uEmissive, uSeam, uNight, uNightTint, uLightVol, uLightVolInv, uLantern, uPropTime: time });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${PARS_VERTEX}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${MAIN_VERTEX}`);
    // Pooled lantern lights are skipped, as on the chunks: the light field already covers them.
    // The rest are capped, or a prop's own light would bleach the housing right next to it.
    const lights = THREE.ShaderChunk.lights_fragment_begin.replace(
      POINT_LIGHT_MARKER,
      `${POINT_LIGHT_MARKER}\n\t\tif ( abs( pointLight.decay - ${LANTERN_LIGHT_DECAY.toFixed(2)} ) < 0.005 ) directLight.color = vec3( 0.0 );\n\t\tdirectLight.color = min( directLight.color, vec3( 2.6 ) );`,
    );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${PARS_FRAGMENT}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${COLOR_FRAGMENT}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${EMISSIVE_FRAGMENT}`)
      .replace('#include <lights_fragment_begin>', lights)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${LANTERN_FRAGMENT}`);
  };
  mat.customProgramCacheKey = () => 'dao-micro-prop';
  return mat;
}

const geometryCache = new Map<string, THREE.BufferGeometry>();

/** The prop's geometry with its base centre at the origin. Built once, shared, never disposed. */
export function propGeometry(def: MicroPropDef, variant?: string): THREE.BufferGeometry {
  const key = `${def.id}:${variant ?? ''}`;
  let geo = geometryCache.get(key);
  if (!geo) {
    const mesh = meshMicroGrid(cachedGrid(def, variant), { grounded: def.mount !== 'ceiling' });
    const dims = propDims(def, variant);
    geo = new THREE.BufferGeometry();
    geo.name = `prop-${key}`;
    geo.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(mesh.colors, 3));
    geo.setAttribute('aEmissive', new THREE.BufferAttribute(mesh.emissive, 1));
    geo.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
    geo.translate((-dims.x * MICRO) / 2, 0, (-dims.z * MICRO) / 2);
    geo.computeBoundingSphere();
    geometryCache.set(key, geo);
  }
  return geo;
}

/** Where a prop's light comes from: glow-weighted centre (grid space), colour and total strength. */
interface LightSource {
  at: Vec3;
  color: THREE.Color;
  power: number;
}
const AMBER = new THREE.Color(0xffa348);
const lightCache = new Map<string, LightSource | null>();
function lightSource(def: MicroPropDef, variant?: string): LightSource | null {
  const key = `${def.id}:${variant ?? ''}`;
  const known = lightCache.get(key);
  if (known !== undefined) return known;
  const at = { x: 0, y: 0, z: 0 }, color = new THREE.Color(0, 0, 0), c = new THREE.Color();
  let total = 0;
  cachedGrid(def, variant).forEach((x, y, z, hex, glow) => {
    if (glow <= 0) return;
    at.x += (x + 0.5) * glow; at.y += (y + 0.5) * glow; at.z += (z + 0.5) * glow;
    color.add(c.setHex(hex).multiplyScalar(glow));
    total += glow;
  });
  const source = total === 0 ? null : {
    at: { x: at.x / total, y: at.y / total, z: at.z / total },
    // Fire and red paper cast the same amber as the town's lanterns, not the red of the paper.
    color: color.multiplyScalar(1 / Math.max(color.r, color.g, color.b)).lerp(AMBER, color.r > color.b ? 0.7 : 0),
    // A single incense ember is a spark; a lantern or a firebox lights the room.
    power: Math.min(1, total / 18) * (color.r > color.b ? 1 : 0.5),
  };
  lightCache.set(key, source);
  return source;
}

interface Batch {
  def: MicroPropDef;
  variant: string | undefined;
  props: PlacedProp[];
  mesh: THREE.InstancedMesh | null;
}

const UP = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);
/** Camera travel that triggers a new distance check. */
const RECULL_STEP = 4;

export class PropRenderer {
  readonly group = new THREE.Group();
  private readonly material: THREE.MeshLambertMaterial;
  private readonly uniforms: PropUniforms;
  private readonly time = { value: 0 };
  private readonly batches = new Map<string, Batch>();
  private readonly lights: THREE.PointLight[] = [];
  private readonly maxDistance: number;
  private readonly culledAt = new THREE.Vector3(Infinity, 0, 0);
  private dirty = false;
  private placed: PlacedProp[] = [];
  private readonly m4 = new THREE.Matrix4();
  private readonly pos = new THREE.Vector3();
  private readonly quat = new THREE.Quaternion();

  constructor(options: PropRendererOptions = {}) {
    this.uniforms = options.uniforms ?? defaultUniforms();
    this.maxDistance = options.maxDistance ?? 90;
    this.material = createPropMaterial(this.uniforms, this.time);
    this.group.name = 'micro-props';
    for (let i = 0; i < (options.lights ?? 6); i++) {
      const light = new THREE.PointLight(0xffffff, 0, 14, 2);
      this.lights.push(light);
      this.group.add(light);
    }
  }

  get props(): readonly PlacedProp[] {
    return this.placed;
  }

  /** Replace every placed prop. Takes effect at the next update(). */
  setProps(props: readonly PlacedProp[]): void {
    this.placed = [...props];
    for (const b of this.batches.values()) b.props.length = 0;
    for (const p of this.placed) {
      const key = `${p.propId}:${p.variant ?? ''}`;
      let batch = this.batches.get(key);
      if (!batch) this.batches.set(key, (batch = { def: getProp(p.propId), variant: p.variant, props: [], mesh: null }));
      batch.props.push(p);
    }
    this.dirty = true;
  }

  add(...props: PlacedProp[]): void {
    this.setProps([...this.placed, ...props]);
  }

  remove(...props: PlacedProp[]): void {
    this.setProps(this.placed.filter((p) => !props.includes(p)));
  }

  /** Destroy the props a blast reaches. Hand `debris` to a MicroDebrisPool. */
  shatter(center: Vec3, radius: number, options?: ShatterOptions): ShatterResult<PlacedProp> {
    const result = shatterPropsInRadius(this.placed, center, radius, options);
    if (result.destroyed.length > 0) this.setProps(result.remaining);
    return result;
  }

  update(dt: number, camera: Vec3): void {
    this.time.value += dt;
    if (this.dirty || this.culledAt.distanceToSquared(camera) > RECULL_STEP * RECULL_STEP) {
      this.culledAt.set(camera.x, camera.y, camera.z);
      this.dirty = false;
      for (const batch of this.batches.values()) this.fill(batch);
      this.assignLights();
    }
    const strength = 1.5 + this.uniforms.uNight.value * 28;
    for (const light of this.lights) {
      const power = (light.userData.power as number | undefined) ?? 0;
      light.intensity = power * strength * (0.94 + 0.06 * Math.sin(this.time.value * 6.3 + light.position.x * 2.1 + light.position.z));
    }
  }

  dispose(): void {
    for (const b of this.batches.values()) b.mesh?.dispose();
    this.batches.clear();
    this.placed = [];
    this.group.removeFromParent();
    this.group.clear();
    this.material.dispose();
  }

  /** Write the matrices of the props in range. */
  private fill(batch: Batch): void {
    if (batch.props.length === 0) {
      if (batch.mesh) batch.mesh.visible = false;
      return;
    }
    if (!batch.mesh || batch.mesh.instanceMatrix.count < batch.props.length) {
      if (batch.mesh) {
        this.group.remove(batch.mesh);
        batch.mesh.dispose();
      }
      const capacity = Math.max(4, Math.ceil(batch.props.length * 1.5));
      batch.mesh = new THREE.InstancedMesh(propGeometry(batch.def, batch.variant), this.material, capacity);
      batch.mesh.castShadow = true;
      batch.mesh.receiveShadow = true;
      batch.mesh.name = `props-${batch.def.id}`;
      this.group.add(batch.mesh);
    }
    let n = 0;
    for (const p of batch.props) {
      const c = propPivot(batch.def, p);
      this.pos.set(c.x, c.y, c.z);
      if (this.pos.distanceToSquared(this.culledAt) > this.maxDistance * this.maxDistance) continue;
      this.quat.setFromAxisAngle(UP, (-(p.rot ?? 0) * Math.PI) / 2);
      batch.mesh.setMatrixAt(n++, this.m4.compose(this.pos, this.quat, ONE));
    }
    batch.mesh.count = n;
    batch.mesh.visible = n > 0;
    batch.mesh.instanceMatrix.needsUpdate = true;
    if (n > 0) batch.mesh.computeBoundingSphere();
  }

  /** Real lights go to the nearest glowing props, strong ones first: a lantern outranks an ember. */
  private assignLights(): void {
    if (this.lights.length === 0) return;
    const lit: { at: Vec3; source: LightSource; d: number }[] = [];
    for (const { def, variant, props } of this.batches.values()) {
      const source = def.emissive && props.length > 0 ? lightSource(def, variant) : null;
      if (!source) continue;
      for (const p of props) {
        const at = propToWorld(def, p, source.at.x, source.at.y, source.at.z);
        lit.push({ at, source, d: this.culledAt.distanceTo(at) / source.power });
      }
    }
    lit.sort((a, b) => a.d - b.d);
    this.lights.forEach((light, i) => {
      const l = lit[i];
      light.userData.power = l && l.d * l.source.power < this.maxDistance ? l.source.power : 0;
      if (!l) return;
      light.position.set(l.at.x, l.at.y, l.at.z);
      light.color.copy(l.source.color);
    });
  }
}

/** Flying quarter-size pieces: one instanced draw call, oldest pieces recycled first. */
export class MicroDebrisPool {
  readonly mesh: THREE.InstancedMesh;
  private pieces: MicroDebris[] = [];
  private readonly m4 = new THREE.Matrix4();
  private readonly pos = new THREE.Vector3();
  private readonly quat = new THREE.Quaternion();
  private readonly euler = new THREE.Euler();
  private readonly scale = new THREE.Vector3();
  private readonly color = new THREE.Color();

  constructor(private readonly solidAt: (x: number, y: number, z: number) => boolean, private readonly capacity = 768) {
    const mat = new THREE.MeshLambertMaterial();
    // A little unlit colour, so a tumbling piece still reads as silk or gold on its dark side.
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.12;');
    };
    mat.customProgramCacheKey = () => 'dao-micro-debris';
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, this.color);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.name = 'micro-debris';
  }

  get alive(): number {
    return this.pieces.length;
  }

  spawn(debris: readonly MicroDebris[]): void {
    this.pieces.push(...debris);
    if (this.pieces.length > this.capacity) this.pieces.splice(0, this.pieces.length - this.capacity);
  }

  update(dt: number): void {
    if (this.pieces.length === 0 && this.mesh.count === 0) return;
    const step = Math.min(dt, 0.05);
    this.pieces = this.pieces.filter((d) => stepDebris(d, step, this.solidAt));
    this.pieces.forEach((d, i) => {
      // Shrink away over the last half second.
      const s = d.size * Math.min(1, d.life * 2);
      this.quat.setFromEuler(this.euler.set(d.rotation.x, d.rotation.y, d.rotation.z));
      this.mesh.setMatrixAt(i, this.m4.compose(this.pos.set(d.position.x, d.position.y, d.position.z), this.quat, this.scale.setScalar(s)));
      this.mesh.setColorAt(i, this.color.setHex(d.color).multiplyScalar(1 + d.glow * 2));
    });
    this.mesh.count = this.pieces.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
