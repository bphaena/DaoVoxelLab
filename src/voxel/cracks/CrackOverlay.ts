/**
 * CrackOverlay — draws the cracks of damaged blocks. One InstancedMesh, one draw call.
 *
 * The greedy mesher merges faces by block id and AO, so cracks cannot live in chunk geometry
 * without splitting quads and remeshing on every hit. Instead each cracked, exposed voxel near
 * the view gets one instance of a cube a hair larger than the voxel, textured from the crack
 * atlas by its stage and its own variant. The overlay multiplies what is already drawn, so it
 * can only darken: it carries no light of its own, by day or by night, and the fog (three's
 * and the curtain) fades it back to nothing rather than to a colour.
 *
 * The instance list is rebuilt from data (`pick.ts`) at most once per 100 ms, and only when
 * something asked for it: a durability change nearby, a voxel changing beside a cracked block,
 * a column loading or unloading, or the view having moved 8 units. A frame with nothing to do
 * costs a few comparisons.
 */
import * as THREE from 'three';
import type { Durability } from '../Durability';
import { fogCurtainUniform } from '../FogCurtain';
import type { VoxelWorld } from '../VoxelWorld';
import { CRACK_ATLAS_HEIGHT, CRACK_ATLAS_WIDTH, CRACK_TILE, buildCrackAtlas } from './atlas';
import { CRACK_RANGE, MAX_CRACK_INSTANCES, createCrackPicks, pickCracks } from './pick';

/** The cube is the voxel inflated by this much, so its faces sit just proud of the block's. */
const INFLATE = 1.002;
/** Seconds between two rebuilds at most. */
const REBUILD_INTERVAL = 0.1;
/** The view moving this far (voxels) asks for a rebuild: the nearest-first pick may have changed. */
const MOVE_REBUILD = 8;
/** Cracks thin out to nothing between these distances: a texel there is smaller than a pixel. */
const FADE_START = 22;
const FADE_END = 44;

const VERT = /* glsl */ `
attribute vec2 aCrack;
varying vec2 vTile;
varying vec2 vCrack;
varying float vDist;
#include <common>
#include <fog_pars_vertex>
void main() {
  // Each face turns the tile by its own index, so a block does not show one pattern six times.
  float face = normal.x > 0.5 ? 0.0 : normal.x < -0.5 ? 1.0 : normal.y > 0.5 ? 2.0 : normal.y < -0.5 ? 3.0 : normal.z > 0.5 ? 4.0 : 5.0;
  // ...and each voxel turns it again by its own cell, so four variants read as sixteen.
  vec3 cell = floor(instanceMatrix[3].xyz);
  float turn = mod(face + cell.x + 2.0 * cell.y + 3.0 * cell.z, 4.0);
  vec2 t = uv;
  if (turn > 2.5) t = vec2(1.0 - uv.y, uv.x);
  else if (turn > 1.5) t = vec2(1.0 - uv.x, 1.0 - uv.y);
  else if (turn > 0.5) t = vec2(uv.y, 1.0 - uv.x);
  vTile = t;
  vCrack = aCrack;
  vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  vDist = length(mvPosition.xyz);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const FRAG = /* glsl */ `
uniform sampler2D uAtlas;
uniform float uStrength;
uniform float uAlphaTest;
varying vec2 vTile;
varying vec2 vCrack;
varying float vDist;
#include <common>
#include <fog_pars_fragment>
void main() {
  // Nearest texel of this voxel's tile; the clamp keeps a face's rim out of the next tile.
  vec2 cell = clamp(floor(vTile * ${CRACK_TILE}.0), 0.0, ${CRACK_TILE - 1}.0);
  vec2 tile = vec2(floor(vCrack.y + 0.5), floor(vCrack.x + 0.5) - 1.0);
  vec2 at = (tile * ${CRACK_TILE}.0 + cell + 0.5) / vec2(${CRACK_ATLAS_WIDTH}.0, ${CRACK_ATLAS_HEIGHT}.0);
  vec4 crack = texture2D(uAtlas, at);
  if (crack.a < uAlphaTest) discard;
  float k = uStrength * (1.0 - smoothstep(${FADE_START}.0, ${FADE_END}.0, vDist));
  // The colour is a multiplier (see the blend factors): white leaves the face as it is.
  gl_FragColor = vec4(mix(vec3(1.0), crack.rgb, k), 1.0);
  // Fog takes the multiplier back to white, so a far crack fades out instead of tinting.
  #define fogColor vec3(1.0)
  #include <fog_fragment>
}
`;

export class CrackOverlay {
  readonly mesh: THREE.InstancedMesh;
  /** Instances drawn after the last rebuild. */
  count = 0;
  /** Rebuilds since boot, and how long the last one took. */
  rebuilds = 0;
  lastRebuildMs = 0;

  private readonly picks = createCrackPicks(MAX_CRACK_INSTANCES);
  private readonly info: THREE.InstancedBufferAttribute;
  private readonly texture: THREE.DataTexture;
  private readonly m = new THREE.Matrix4();
  private readonly lastView = new THREE.Vector3(1e9, 0, 0);
  private readonly unsubs: (() => void)[] = [];
  private dirty = true;
  private cooldown = 0;

  constructor(
    private readonly world: VoxelWorld,
    private readonly durability: Durability,
    private readonly loaded: (cx: number, cz: number) => boolean,
  ) {
    const texture = new THREE.DataTexture(buildCrackAtlas(), CRACK_ATLAS_WIDTH, CRACK_ATLAS_HEIGHT, THREE.RGBAFormat, THREE.UnsignedByteType);
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    texture.generateMipmaps = false;
    texture.colorSpace = THREE.NoColorSpace;
    texture.needsUpdate = true;
    this.texture = texture;

    const material = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        { uAtlas: { value: null }, uStrength: { value: 1 }, uAlphaTest: { value: 0.5 } },
      ]),
      vertexShader: VERT,
      fragmentShader: FRAG,
      fog: true,
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
      // Multiply: framebuffer = framebuffer x fragment. It can only darken.
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.ZeroFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    material.uniforms.uAtlas.value = texture;
    // The curtain's two numbers are one shared array: every program reads the same ones.
    material.uniforms.fogCurtain = fogCurtainUniform();

    const geometry = new THREE.BoxGeometry(INFLATE, INFLATE, INFLATE);
    this.info = new THREE.InstancedBufferAttribute(new Float32Array(MAX_CRACK_INSTANCES * 2), 2);
    this.info.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aCrack', this.info);
    this.mesh = new THREE.InstancedMesh(geometry, material, MAX_CRACK_INSTANCES);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    // After the opaque chunks and before water (2), halos (3) and every effect.
    this.mesh.renderOrder = 1;
    this.mesh.name = 'crack-overlay';

    this.unsubs.push(
      durability.onChange((chunkKey) => {
        if (this.dirty) return;
        const cx = chunkKey % world.chunksX, cz = Math.floor(chunkKey / world.chunksX) % world.chunksZ;
        const vx = Math.floor(this.lastView.x / 16), vz = Math.floor(this.lastView.z / 16);
        if (Math.abs(cx - vx) <= CRACK_RANGE + 1 && Math.abs(cz - vz) <= CRACK_RANGE + 1) this.dirty = true;
      }),
      // A voxel that appears or goes beside a cracked block covers or bares its faces.
      world.onChange((x, y, z) => {
        if (this.dirty || durability.size === 0) return;
        if (
          durability.stage(x + 1, y, z) || durability.stage(x - 1, y, z) || durability.stage(x, y + 1, z) ||
          durability.stage(x, y - 1, z) || durability.stage(x, y, z + 1) || durability.stage(x, y, z - 1)
        ) this.dirty = true;
      }),
    );
  }

  /** Ask for a rebuild (a column loaded or unloaded, a reset). */
  invalidate(): void {
    this.dirty = true;
  }

  /** Rebuild now if anything asked for it, whatever the interval (screenshots, tests). */
  flush(view: THREE.Vector3): void {
    if (this.dirty || this.lastView.distanceToSquared(view) > 1e-6) this.rebuild(view);
  }

  update(dt: number, view: THREE.Vector3): void {
    this.cooldown -= dt;
    if (!this.dirty && this.lastView.distanceToSquared(view) > MOVE_REBUILD * MOVE_REBUILD) this.dirty = true;
    if (this.dirty && this.cooldown <= 0) this.rebuild(view);
  }

  private rebuild(view: THREE.Vector3): void {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    this.dirty = false;
    this.cooldown = REBUILD_INTERVAL;
    this.lastView.copy(view);
    const had = this.count;
    const n = pickCracks(this.world, this.durability, this.loaded, view, this.picks);
    this.count = n;
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n === 0 && had === 0) return;
    const { cells, info } = this.picks;
    const matrices = this.mesh.instanceMatrix.array as Float32Array, data = this.info.array as Float32Array;
    for (let i = 0; i < n; i++) {
      this.m.makeTranslation(cells[i * 3] + 0.5, cells[i * 3 + 1] + 0.5, cells[i * 3 + 2] + 0.5);
      this.m.toArray(matrices, i * 16);
      data[i * 2] = info[i * 2];
      data[i * 2 + 1] = info[i * 2 + 1];
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.info.needsUpdate = true;
    this.rebuilds++;
    if (typeof performance !== 'undefined') this.lastRebuildMs = performance.now() - t0;
  }

  dispose(): void {
    for (const off of this.unsubs) off();
    this.unsubs.length = 0;
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.texture.dispose();
  }
}
