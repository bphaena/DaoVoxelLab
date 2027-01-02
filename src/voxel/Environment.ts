/**
 * Environment — the "Valheim-plus" atmosphere: golden-hour sun / moonlight with soft
 * shadows, hemisphere fill, gradient sky dome with sun, moon and stars, exponential fog,
 * drifting clouds, hazy karst peaks on the horizon, lantern glow, tone mapping and bloom.
 *
 * The backdrop belongs to the camera, not to the world: the sky dome, the clouds and the peaks
 * follow it on X / Z, and a fog curtain (see FogCurtain) hides where the meshed chunks end, so
 * nothing here depends on how large the world is. Only the meadow and its tree clumps are tied
 * to the world: they ring its bounding box.
 *
 * Day and night are two parameter sets blended by a single eased factor, so the `N`
 * toggle is a smooth ~1.5 s transition. Owns `render()` (post-processing with a plain
 * `renderer.render` fallback) and `resize()`.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { GameContext } from '../types';
import { BlockId } from './blocks';
import { BLOCK_TOP_LINEAR } from './ChunkMesher';
import { FACE_TOP, blockTileCode, packTile } from './textures/blockTiles';
import type { ChunkMaterials } from './ChunkMaterial';
import { RING_PLANES, SLIVER_PIXELS, addRingPlanes } from './ChunkCulling';
import type { CullView } from './ChunkRenderer';
import { VEIL_MARGIN, VIEW_RADIUS, clampViewRadius, curtainEnd } from './ChunkStreamer';
import { fogCurtainRange, installFogCurtain, setFogCurtainRadius } from './FogCurtain';
import { LanternGlow } from './LanternGlow';
import { GROUND_Y } from './TownGenerator';

const TRANSITION_SECONDS = 1.5;
const SHADOW_HALF = 66;
const SHADOW_MAP = 2048;
const SHADOW_DISTANCE = 150;
/** Clouds wrap around the camera inside a square of this edge. */
const CLOUD_SPAN = 880;
/** The peaks stand this far beyond their band distance from the camera. */
const PEAK_RING = 64;
/** The meadow scenery was laid out around a square world of this half-edge; larger worlds stretch the ring. */
const SCENERY_HALF = 128;
/** How far the haze floor reaches (beyond the camera's far plane). */
const HAZE_FLOOR_REACH = 900;

interface Look {
  sunColor: THREE.Color;
  sunIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  ambient: THREE.Color;
  ambientIntensity: number;
  zenith: THREE.Color;
  horizon: THREE.Color;
  fog: THREE.Color;
  fogDensity: number;
  cloud: THREE.Color;
  cloudWarm: THREE.Color;
  cloudOpacity: number;
  rimIntensity: number;
  peakNear: THREE.Color;
  peakFar: THREE.Color;
  peakHaze: THREE.Color;
  peakSnow: THREE.Color;
  waterSpecular: THREE.Color;
  exposure: number;
  bloomStrength: number;
  bloomThreshold: number;
  emissive: number;
}

const DAY: Look = {
  sunColor: new THREE.Color(0xffcf9c),
  sunIntensity: 3.2,
  hemiSky: new THREE.Color(0xb2c6f4),
  hemiGround: new THREE.Color(0x8f7256),
  hemiIntensity: 1.38,
  ambient: new THREE.Color(0xffe2c4),
  ambientIntensity: 0.34,
  zenith: new THREE.Color(0x2c5fc2),
  horizon: new THREE.Color(0xffc38f),
  fog: new THREE.Color(0xeac0a6),
  fogDensity: 0.003,
  cloud: new THREE.Color(0xfff1e2),
  cloudWarm: new THREE.Color(0xffb489),
  cloudOpacity: 0.62,
  rimIntensity: 0,
  peakNear: new THREE.Color(0x4d6f69),
  peakFar: new THREE.Color(0x8fa3d0),
  peakHaze: new THREE.Color(0xeebfa2),
  peakSnow: new THREE.Color(0xffe9d6),
  waterSpecular: new THREE.Color(0x5a4c38),
  exposure: 0.94,
  bloomStrength: 0.22,
  bloomThreshold: 1.1,
  emissive: 0.55,
};

const NIGHT: Look = {
  sunColor: new THREE.Color(0x8fb0ff),
  sunIntensity: 1.15,
  hemiSky: new THREE.Color(0x5c72b4),
  hemiGround: new THREE.Color(0x2a2740),
  hemiIntensity: 1.9,
  ambient: new THREE.Color(0x4a5a9a),
  ambientIntensity: 0.5,
  zenith: new THREE.Color(0x070d26),
  horizon: new THREE.Color(0x2c3e76),
  fog: new THREE.Color(0x1a2545),
  fogDensity: 0.0045,
  cloud: new THREE.Color(0x3a4a7c),
  cloudWarm: new THREE.Color(0x56679c),
  cloudOpacity: 0.4,
  rimIntensity: 0.95,
  peakNear: new THREE.Color(0x0c1330),
  peakFar: new THREE.Color(0x18244c),
  peakHaze: new THREE.Color(0x222f60),
  peakSnow: new THREE.Color(0x3f5290),
  waterSpecular: new THREE.Color(0x0a0d14),
  exposure: 1.12,
  // Lanterns should read as warm paper cubes with a soft aura, not white-hot bulbs.
  bloomStrength: 0.4,
  bloomThreshold: 1.05,
  emissive: 0.72,
};

/** Direction TO the golden-hour sun (low in the south-west) and TO the moon (north, higher). */
const SUN_DIR = new THREE.Vector3(-0.58, 0.5, 0.64).normalize();
const CAVE_FOG = new THREE.Color(0x05080e);
/** Underground the crystals sit close to the lens: less bloom than a lantern-lit night street. */
const CAVE_BLOOM = 0.3;
/** Strength of the baked lantern light on the voxels at full darkness. */
const LANTERN_FIELD_GAIN = 2.7;
const MOON_DIR = new THREE.Vector3(0.22, 0.62, -0.75).normalize();
/** Direction TO the cool night rim light: low, on the far side from the moon. */
const RIM_DIR = new THREE.Vector3(-0.42, 0.34, 0.84).normalize();

const CLOUD_VERT = /* glsl */ `
varying vec2 vUv;
varying float vSeed;
varying float vDist;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vec4 origin = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  vSeed = origin.z * 0.071 + origin.y * 0.37;
  vec4 mv = viewMatrix * wp;
  vDist = length(mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`;

/** Soft lobed wisp: feathered to nothing at the rim, warm under-lit edge. */
const CLOUD_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uWarm;
uniform float uOpacity;
varying vec2 vUv;
varying float vSeed;
varying float vDist;
void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float ang = atan(p.y, p.x);
  float r = length(p) * (1.0 + 0.17 * sin(ang * 3.0 + vSeed) + 0.09 * sin(ang * 7.0 + vSeed * 2.3) + 0.05 * sin(ang * 13.0 - vSeed));
  float a = smoothstep(1.0, 0.18, r);
  a *= a;
  vec3 col = mix(uColor, uWarm, smoothstep(0.1, 0.95, r) * 0.75);
  a *= uOpacity * (1.0 - smoothstep(300.0, 470.0, vDist));
  if (a < 0.003) discard;
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const PEAK_VERT = /* glsl */ `
attribute float aLayer;
varying float vLayer;
varying float vY;
varying vec3 vN;
void main() {
  vLayer = aLayer;
  vY = position.y;
  vN = normal;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/**
 * Ink-wash peaks: each depth layer is paler / bluer than the one in front, every peak
 * dissolves into mist at its foot, and the tall ones carry a pale cap.
 */
const PEAK_FRAG = /* glsl */ `
uniform vec3 uNear;
uniform vec3 uFar;
uniform vec3 uHaze;
uniform vec3 uSnow;
uniform vec3 uLightDir;
varying float vLayer;
varying float vY;
varying vec3 vN;
void main() {
  vec3 col = mix(uNear, uFar, vLayer);
  float lit = 0.66 + 0.34 * clamp(dot(vN, uLightDir), 0.0, 1.0) + 0.1 * vN.y;
  col *= lit;
  col = mix(col, uSnow, smoothstep(95.0, 150.0, vY) * (0.25 + 0.4 * max(vN.y, 0.0)));
  float mist = 1.0 - smoothstep(6.0, 30.0 + 34.0 * vLayer, vY);
  col = mix(col, uHaze, clamp(mist * 0.85 + 0.08 + 0.22 * vLayer, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SKY_FRAG = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunDir;
uniform vec3 uMoonDir;
uniform vec3 uSunColor;
uniform float uNight;
uniform float uTime;
varying vec3 vDir;
float h13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.42));
  col = mix(col, uHorizon * 0.92, smoothstep(0.0, -0.3, h));
  float day = 1.0 - uNight;
  // sun: wide warm scatter, tight halo, disc
  float sd = max(dot(d, uSunDir), 0.0);
  col += uSunColor * (pow(sd, 5.0) * 0.28 + pow(sd, 40.0) * 0.5 + pow(sd, 400.0) * 1.4) * day;
  col += uSunColor * smoothstep(0.99925, 0.99965, sd) * 5.0 * day;
  // moon: disc with a soft halo
  float md = max(dot(d, uMoonDir), 0.0);
  vec3 moonCol = vec3(0.82, 0.9, 1.0);
  col += moonCol * (smoothstep(0.9987, 0.9991, md) * 1.2 + pow(md, 420.0) * 0.22 + pow(md, 24.0) * 0.045) * uNight;
  // stars
  vec3 sp = d * 240.0;
  vec3 cell = floor(sp);
  float s = h13(cell);
  float star = step(0.9935, s) * smoothstep(0.42, 0.08, length(fract(sp) - 0.5));
  star *= 0.6 + 0.4 * sin(uTime * 1.7 + s * 90.0);
  col += vec3(0.9, 0.95, 1.0) * star * 1.15 * uNight * smoothstep(0.02, 0.3, h);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function lerpLook(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** A frustum's six planes as four numbers each (normal, constant), the form ChunkCulling takes. */
function packPlanes(frustum: THREE.Frustum, out: Float64Array): void {
  for (let i = 0; i < 6; i++) {
    const p = frustum.planes[i];
    out[i * 4] = p.normal.x;
    out[i * 4 + 1] = p.normal.y;
    out[i * 4 + 2] = p.normal.z;
    out[i * 4 + 3] = p.constant;
  }
}

export class Environment {
  /** 0 = day, 1 = night (eased blend currently displayed). */
  night = 0;
  readonly lanterns: LanternGlow;

  private target = 0;
  private raw = 0;
  private readonly sun: THREE.DirectionalLight;
  private readonly hemi: THREE.HemisphereLight;
  private readonly ambient: THREE.AmbientLight;
  private readonly fog: THREE.FogExp2;
  private readonly sky: THREE.Mesh;
  private readonly skyMat: THREE.ShaderMaterial;
  private readonly rim: THREE.DirectionalLight;
  private readonly clouds: THREE.InstancedMesh;
  private readonly cloudMat: THREE.ShaderMaterial;
  private readonly cloudData: { x: number; y: number; z: number; sx: number; sy: number; sz: number }[] = [];
  private readonly mountainMat: THREE.ShaderMaterial;
  private readonly sceneryMat: THREE.MeshLambertMaterial;
  private readonly peaks: THREE.Mesh;
  private readonly hazeFloor: THREE.Mesh;
  private viewRadius = VIEW_RADIUS;
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private readonly lightDir = new THREE.Vector3().copy(SUN_DIR);
  private readonly focus = new THREE.Vector3(64, 10, 64);
  private readonly centerX: number;
  private readonly centerZ: number;
  /** 0 outdoors .. 1 deep underground: dims sun / sky fill and thickens the fog. */
  private cave = 0;
  private caveTarget = 0;
  private readonly base = { sun: 0, hemi: 0, ambient: 0, rim: 0, fogDensity: 0, exposure: 1, emissive: 1, bloom: 0, bloomThreshold: 1 };
  private readonly baseFog = new THREE.Color();
  private readonly tmpA = new THREE.Vector3();
  private readonly tmpB = new THREE.Vector3();
  private readonly tmpC = new THREE.Vector3();
  private readonly m4 = new THREE.Matrix4();
  /** False when this three.js build's fog chunks could not be patched: nothing hides in the fog then. */
  private readonly curtain: boolean;
  private readonly frustum = new THREE.Frustum();
  private readonly cullView: CullView = {
    x: 0, y: 0, z: 0,
    sliver: 0,
    frustum: new Float64Array(6 * 4),
    shadowView: new Float64Array((6 + RING_PLANES) * 4), shadowViewCount: 6,
    light: new Float64Array(6 * 4), lx: 0, ly: 1, lz: 0,
    shadowCamera: null, shadowFrustum: null,
  };
  /**
   * Called from `render()` once the camera and the shadow frustum are final, before anything is
   * drawn: whoever owns meshes decides there what this frame needs (ChunkRenderer.cull).
   */
  onCull: ((view: CullView) => void) | null = null;
  /** Optional camera override applied at render time (debug / screenshots). */
  private debugCam: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;

  /**
   * @param options.home where play starts (the spawn point): the lantern light window opens there.
   * @param options.streamed a ChunkRenderer reports loaded columns to `lanterns.setColumnLoaded`.
   */
  constructor(
    private readonly ctx: GameContext,
    private readonly materials: ChunkMaterials,
    options: { home?: { x: number; y: number; z: number }; streamed?: boolean } = {},
  ) {
    this.centerX = ctx.world.sizeX / 2;
    this.centerZ = ctx.world.sizeZ / 2;
    const { scene, renderer, world } = ctx;
    // Before any program compiles: every fogged material gets the curtain.
    this.curtain = installFogCurtain();
    setFogCurtainRadius(this.viewRadius);

    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.fog = new THREE.FogExp2(DAY.fog.getHex(), DAY.fogDensity);
    scene.fog = this.fog;
    scene.background = null;

    // ---- lights
    this.sun = new THREE.DirectionalLight(DAY.sunColor, DAY.sunIntensity);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
    const cam = this.sun.shadow.camera;
    cam.left = -SHADOW_HALF;
    cam.right = SHADOW_HALF;
    cam.top = SHADOW_HALF;
    cam.bottom = -SHADOW_HALF;
    cam.near = 1;
    cam.far = SHADOW_DISTANCE * 2;
    cam.updateProjectionMatrix();
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.06;
    this.sun.shadow.radius = 2.5;
    scene.add(this.sun, this.sun.target);

    this.hemi = new THREE.HemisphereLight(DAY.hemiSky, DAY.hemiGround, DAY.hemiIntensity);
    this.ambient = new THREE.AmbientLight(DAY.ambient, DAY.ambientIntensity);
    // Cool back light for the night: lifts the faces the moon cannot reach so roofs and
    // trees separate from the sky and the ground. Always present (intensity 0 by day).
    this.rim = new THREE.DirectionalLight(0x86a4ee, 0);
    this.rim.position.copy(RIM_DIR).multiplyScalar(100).add(this.focus);
    this.rim.target.position.copy(this.focus);
    scene.add(this.hemi, this.ambient, this.rim, this.rim.target);

    // ---- sky dome
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: {
        uZenith: { value: DAY.zenith.clone() },
        uHorizon: { value: DAY.horizon.clone() },
        uSunDir: { value: SUN_DIR.clone() },
        uMoonDir: { value: MOON_DIR.clone() },
        uSunColor: { value: new THREE.Color(0xffb56b) },
        uNight: { value: 0 },
        uTime: { value: 0 },
      },
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(480, 32, 20), this.skyMat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -100;
    this.sky.name = 'sky-dome';
    scene.add(this.sky);

    // ---- clouds: a few soft translucent wisps (layered feathered ellipses), under-lit warm
    this.cloudMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: DAY.cloud.clone() },
        uWarm: { value: DAY.cloudWarm.clone() },
        uOpacity: { value: DAY.cloudOpacity },
      },
      vertexShader: CLOUD_VERT,
      fragmentShader: CLOUD_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });
    const cloudParts: typeof this.cloudData = [];
    let seed = 7;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let c = 0; c < 9; c++) {
      const cx = (rnd() - 0.5) * 760 + this.centerX, cy = 104 + rnd() * 44, cz = (rnd() - 0.5) * 760 + this.centerZ;
      const parts = 3 + Math.floor(rnd() * 2);
      for (let p = 0; p < parts; p++) {
        cloudParts.push({
          x: cx + (rnd() - 0.5) * 46, y: cy + p * 1.6, z: cz + (rnd() - 0.5) * 26,
          sx: 54 + rnd() * 56, sy: 1, sz: 26 + rnd() * 30,
        });
      }
    }
    this.cloudData = cloudParts;
    const cloudGeo = new THREE.PlaneGeometry(1, 1);
    cloudGeo.rotateX(-Math.PI / 2);
    this.clouds = new THREE.InstancedMesh(cloudGeo, this.cloudMat, cloudParts.length);
    this.clouds.frustumCulled = false;
    this.clouds.renderOrder = -50;
    this.clouds.name = 'clouds';
    scene.add(this.clouds);
    this.placeClouds(0, this.centerX, this.centerZ);

    // ---- horizon: three layers of stepped ink-wash peaks, each hazier and bluer
    this.mountainMat = new THREE.ShaderMaterial({
      uniforms: {
        uNear: { value: DAY.peakNear.clone() },
        uFar: { value: DAY.peakFar.clone() },
        uHaze: { value: DAY.peakHaze.clone() },
        uSnow: { value: DAY.peakSnow.clone() },
        uLightDir: { value: SUN_DIR.clone() },
      },
      vertexShader: PEAK_VERT,
      fragmentShader: PEAK_FRAG,
      fog: false,
    });
    this.peaks = this.buildMountains(rnd);
    this.peaks.position.set(this.centerX, 0, this.centerZ);
    scene.add(this.peaks);

    // ---- endless meadow around the 128 x 128 town (same voxel shader, so it matches the
    // chunks) with scattered tree clumps and low terraces so it never reads as a bare plane
    scene.add(this.buildOutskirts(world.sizeX, world.sizeZ));
    this.sceneryMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    scene.add(this.buildScenery(rnd, world.sizeX, world.sizeZ));

    // ---- haze floor: past the fog curtain there is no mesh to carry the fog colour (inside a
    // world wider than the view), so a flat ring from the curtain's far edge outward does. It
    // lies wholly in the opaque part of the curtain, so it is exactly the colour of the haze.
    this.hazeFloor = new THREE.Mesh(this.hazeFloorGeometry(), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
    this.hazeFloor.name = 'haze-floor';
    this.hazeFloor.frustumCulled = false;
    this.hazeFloor.position.set(this.centerX, GROUND_Y + 0.5, this.centerZ);
    scene.add(this.hazeFloor);

    // ---- lantern glow
    this.lanterns = new LanternGlow(world, { uniforms: materials.uniforms, center: options.home, streamed: options.streamed });
    scene.add(this.lanterns.group);

    // Count draw calls across all post-processing passes (reset manually per frame).
    renderer.info.autoReset = false;
    this.setupComposer();
    this.apply(0);
  }

  // ------------------------------------------------------------------ construction helpers

  /** Clouds drift along X and wrap on both axes around the view, so the sky is never empty. */
  private placeClouds(time: number, viewX: number, viewZ: number): void {
    const span = CLOUD_SPAN;
    for (let i = 0; i < this.cloudData.length; i++) {
      const c = this.cloudData[i];
      const x = ((((c.x + time * 1.1 + span / 2 - viewX) % span) + span) % span) - span / 2 + viewX;
      const z = ((((c.z + span / 2 - viewZ) % span) + span) % span) - span / 2 + viewZ;
      this.m4.makeScale(c.sx, c.sy, c.sz).setPosition(x, c.y, z);
      this.clouds.setMatrixAt(i, this.m4);
    }
    this.clouds.instanceMatrix.needsUpdate = true;
  }

  private hazeFloorGeometry(): THREE.BufferGeometry {
    const geo = new THREE.RingGeometry(curtainEnd(this.viewRadius), HAZE_FLOOR_REACH, 64, 1);
    geo.rotateX(-Math.PI / 2);
    return geo;
  }

  /** View radius in chunks: moves the fog curtain (and the haze floor behind it). */
  setViewRadius(radius: number): void {
    const r = clampViewRadius(radius);
    if (r === this.viewRadius) return;
    this.viewRadius = r;
    setFogCurtainRadius(r);
    this.hazeFloor.geometry.dispose();
    this.hazeFloor.geometry = this.hazeFloorGeometry();
  }

  private buildMountains(rnd: () => number): THREE.Mesh {
    const positions: number[] = [];
    const normals: number[] = [];
    const layers: number[] = [];
    const indices: number[] = [];
    const box = new THREE.BoxGeometry(1, 1, 1);
    const bp = box.attributes.position, bn = box.attributes.normal, bi = box.index!;
    /** Box rotated by `rot` around Y. */
    const addBox = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, rot: number, layer: number) => {
      const base = positions.length / 3;
      const c = Math.cos(rot), s = Math.sin(rot);
      for (let i = 0; i < bp.count; i++) {
        const lx = bp.getX(i) * sx, lz = bp.getZ(i) * sz;
        positions.push(cx + lx * c - lz * s, cy + bp.getY(i) * sy, cz + lx * s + lz * c);
        const nx = bn.getX(i), nz = bn.getZ(i);
        normals.push(nx * c - nz * s, bn.getY(i), nx * s + nz * c);
        layers.push(layer);
      }
      for (let i = 0; i < bi.count; i++) indices.push(base + bi.getX(i));
    };
    /** One stepped peak: a stack of shrinking, drifting, slightly twisted blocks. */
    const addPeak = (px: number, pz: number, height: number, width: number, layer: number, spire: boolean) => {
      let w = width;
      let y = GROUND_Y - 2;
      const steps = (spire ? 6 : 4) + Math.floor(rnd() * 3);
      let ox = 0, oz = 0;
      let rot = rnd() * Math.PI;
      const aspect = 0.65 + rnd() * 0.6;
      for (let st = 0; st < steps; st++) {
        const hgt = (height / steps) * (0.75 + rnd() * 0.6);
        addBox(px + ox, y + hgt / 2, pz + oz, w, hgt, w * aspect, rot, layer);
        y += hgt;
        ox += (rnd() - 0.5) * w * 0.28;
        oz += (rnd() - 0.5) * w * 0.28;
        rot += (rnd() - 0.5) * 0.16;
        w *= spire ? 0.72 + rnd() * 0.14 : 0.56 + rnd() * 0.2;
      }
    };
    // [count, min distance, distance spread, min height, height spread, min width, width spread, layer]
    const bands = [
      [10, 185, 50, 22, 34, 50, 44, 0],
      [11, 270, 60, 46, 62, 44, 40, 0.5],
      [12, 370, 60, 80, 85, 64, 60, 1],
    ];
    for (const [count, d0, dd, h0, dh, w0, dw, layer] of bands) {
      for (let p = 0; p < count; p++) {
        const ang = ((p + rnd() * 0.7) / count) * Math.PI * 2 + layer * 1.3;
        const dist = d0 + rnd() * dd;
        // Around the origin: the mesh is moved to the camera every frame.
        const px = Math.cos(ang) * (dist + PEAK_RING), pz = Math.sin(ang) * (dist + PEAK_RING);
        const spire = layer > 0 && rnd() < 0.35;
        const height = h0 + rnd() * dh;
        const width = (w0 + rnd() * dw) * (spire ? 0.6 : 1);
        addPeak(px, pz, height * (spire ? 1.3 : 1), width, layer, spire);
        // a lower shoulder beside most peaks, so no silhouette is a lone tower
        if (rnd() < 0.75) {
          const sa = rnd() * Math.PI * 2;
          addPeak(px + Math.cos(sa) * width * 0.7, pz + Math.sin(sa) * width * 0.7, height * (0.4 + rnd() * 0.3), width * (0.7 + rnd() * 0.4), layer, false);
        }
      }
    }
    box.dispose();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('aLayer', new THREE.Float32BufferAttribute(layers, 1));
    geo.setIndex(indices);
    const mesh = new THREE.Mesh(geo, this.mountainMat);
    mesh.name = 'distant-peaks';
    mesh.frustumCulled = false;
    return mesh;
  }

  /** Tree clumps and low grassy terraces scattered over the outer meadow (one draw call). */
  private buildScenery(rnd: () => number, sizeX: number, sizeZ: number): THREE.InstancedMesh {
    const items: { x: number; y: number; z: number; sx: number; sy: number; sz: number; color: number; shade: number }[] = [];
    const outside = (x: number, z: number, m: number) => x < -m || x > sizeX + m || z < -m || z > sizeZ + m;
    const groundY = GROUND_Y + 1;
    const halfX = sizeX / 2, halfZ = sizeZ / 2;
    /**
     * A point `dist` along the bearing `ang`, measured as on the square world the scenery was
     * laid out around: where the ray leaves that square is mapped onto this world's bounding box
     * and the rest of the way is walked outward. On a world of that size this is plain polar
     * placement; on a larger one the same ring wraps the larger box.
     */
    const ringPoint = (ang: number, dist: number): { x: number; z: number } => {
      const c = Math.cos(ang), s = Math.sin(ang);
      const exit = SCENERY_HALF / Math.max(Math.abs(c), Math.abs(s), 1e-6);
      const u = (c * exit) / SCENERY_HALF, v = (s * exit) / SCENERY_HALF;
      return { x: halfX + u * halfX + c * (dist - exit), z: halfZ + v * halfZ + s * (dist - exit) };
    };
    // The same density along a longer edge: counts grow with the perimeter.
    const scale = (sizeX + sizeZ) / (4 * SCENERY_HALF);
    // terraces: wide, very low grass steps
    for (let i = 0, n = Math.round(26 * scale); i < n; i++) {
      const ang = rnd() * Math.PI * 2, dist = 100 + rnd() * 190;
      const { x, z } = ringPoint(ang, dist);
      const w = 26 + rnd() * 44, d = 20 + rnd() * 36;
      if (!outside(x, z, Math.max(w, d) * 0.5 + 6)) continue;
      const h = 1 + Math.floor(rnd() * 3);
      items.push({ x, y: groundY + h / 2, z, sx: w, sy: h, sz: d, color: 0x7da84a, shade: 0.9 + rnd() * 0.14 });
      if (rnd() < 0.6) items.push({ x: x + (rnd() - 0.5) * 8, y: groundY + h + 0.5, z: z + (rnd() - 0.5) * 8, sx: w * 0.55, sy: 1, sz: d * 0.55, color: 0x7da84a, shade: 0.96 + rnd() * 0.12 });
    }
    // tree clumps: pines (two stacked canopies) and bamboo / broadleaf tufts
    for (let c = 0, n = Math.round(46 * scale); c < n; c++) {
      const ang = rnd() * Math.PI * 2, dist = 78 + rnd() * 215;
      const { x: cx, z: cz } = ringPoint(ang, dist);
      const bamboo = rnd() < 0.3;
      const trees = 3 + Math.floor(rnd() * 6);
      for (let t = 0; t < trees; t++) {
        const x = Math.round(cx + (rnd() - 0.5) * 22), z = Math.round(cz + (rnd() - 0.5) * 22);
        if (!outside(x, z, 5)) continue;
        const shade = 0.8 + rnd() * 0.35;
        if (bamboo) {
          const h = 6 + Math.floor(rnd() * 5);
          items.push({ x, y: groundY + h / 2, z, sx: 2, sy: h, sz: 2, color: 0x7fa046, shade });
          items.push({ x, y: groundY + h + 0.5, z, sx: 4, sy: 3, sz: 4, color: 0x6f9d3a, shade });
        } else {
          const h = 7 + Math.floor(rnd() * 6);
          items.push({ x, y: groundY + 1, z, sx: 1, sy: 2, sz: 1, color: 0x4a3426, shade });
          items.push({ x, y: groundY + 2 + h * 0.3, z, sx: 5, sy: h * 0.6, sz: 5, color: 0x356443, shade });
          items.push({ x, y: groundY + 2 + h * 0.8, z, sx: 3, sy: h * 0.5, sz: 3, color: 0x3d7049, shade: shade * 1.08 });
        }
      }
    }
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this.sceneryMat, items.length);
    const col = new THREE.Color();
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      this.m4.makeScale(it.sx, it.sy, it.sz).setPosition(it.x, it.y, it.z);
      mesh.setMatrixAt(i, this.m4);
      mesh.setColorAt(i, col.set(it.color).multiplyScalar(it.shade));
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    mesh.name = 'outskirts-scenery';
    return mesh;
  }

  private buildOutskirts(sizeX: number, sizeZ: number): THREE.Mesh {
    const y = GROUND_Y + 1;
    const far = 720;
    const rects = [
      [-far, -far, sizeX + far, 0],
      [-far, sizeZ, sizeX + far, sizeZ + far],
      [-far, 0, 0, sizeZ],
      [sizeX, 0, sizeX + far, sizeZ],
    ];
    const positions: number[] = [], normals: number[] = [], colors: number[] = [], data: number[] = [], indices: number[] = [];
    const g = BlockId.Grass * 3;
    // The same packed tile + variance the mesher writes for a grass top, so the meadow runs on unbroken.
    const tile = packTile(blockTileCode(BlockId.Grass, FACE_TOP), 0.1);
    for (const [x0, z0, x1, z1] of rects) {
      const base = positions.length / 3;
      positions.push(x0, y, z0, x0, y, z1, x1, y, z1, x1, y, z0);
      for (let i = 0; i < 4; i++) {
        normals.push(0, 1, 0);
        colors.push(BLOCK_TOP_LINEAR[g], BLOCK_TOP_LINEAR[g + 1], BLOCK_TOP_LINEAR[g + 2]);
        data.push(0, tile, 1);
      }
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setAttribute('aData', new THREE.Float32BufferAttribute(data, 3));
    geo.setIndex(indices);
    const mesh = new THREE.Mesh(geo, this.materials.opaque);
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.name = 'outskirts';
    return mesh;
  }

  private setupComposer(): void {
    const { renderer, scene, camera } = this.ctx;
    try {
      const size = renderer.getDrawingBufferSize(new THREE.Vector2());
      const target = new THREE.WebGLRenderTarget(Math.max(1, size.x), Math.max(1, size.y), {
        type: THREE.HalfFloatType,
        samples: 4,
      });
      const composer = new EffectComposer(renderer, target);
      composer.addPass(new RenderPass(scene, camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), DAY.bloomStrength, 0.55, DAY.bloomThreshold);
      composer.addPass(this.bloom);
      composer.addPass(new OutputPass());
      this.composer = composer;
    } catch (err) {
      console.warn('[voxel] post-processing unavailable, falling back to direct rendering', err);
      this.composer = null;
      this.bloom = null;
    }
  }

  // ------------------------------------------------------------------ day / night

  get isNightTarget(): boolean {
    return this.target > 0.5;
  }

  setNight(night: boolean, instant = false): void {
    this.target = night ? 1 : 0;
    if (instant) {
      this.raw = this.target;
      this.apply(this.raw);
    }
  }

  /** Jump the blend straight to its target (screenshots). */
  finishTransition(): void {
    this.raw = this.target;
    this.cave = this.caveTarget;
    this.apply(this.raw);
  }

  private apply(raw: number): void {
    const t = raw * raw * (3 - 2 * raw);
    this.night = t;
    const a = DAY, b = NIGHT;
    this.sun.color.copy(a.sunColor).lerp(b.sunColor, t);
    // Dip the key light mid-transition so the sun "sets" before the moon takes over.
    const dip = 1 - 0.55 * Math.sin(Math.PI * t);
    this.base.sun = lerpLook(a.sunIntensity, b.sunIntensity, t) * dip;
    this.hemi.color.copy(a.hemiSky).lerp(b.hemiSky, t);
    this.hemi.groundColor.copy(a.hemiGround).lerp(b.hemiGround, t);
    this.base.hemi = lerpLook(a.hemiIntensity, b.hemiIntensity, t);
    this.ambient.color.copy(a.ambient).lerp(b.ambient, t);
    this.base.ambient = lerpLook(a.ambientIntensity, b.ambientIntensity, t);
    this.baseFog.copy(a.fog).lerp(b.fog, t);
    this.base.fogDensity = lerpLook(a.fogDensity, b.fogDensity, t);
    const cu = this.cloudMat.uniforms;
    (cu.uColor.value as THREE.Color).copy(a.cloud).lerp(b.cloud, t);
    (cu.uWarm.value as THREE.Color).copy(a.cloudWarm).lerp(b.cloudWarm, t);
    cu.uOpacity.value = lerpLook(a.cloudOpacity, b.cloudOpacity, t);
    const mu = this.mountainMat.uniforms;
    (mu.uNear.value as THREE.Color).copy(a.peakNear).lerp(b.peakNear, t);
    (mu.uFar.value as THREE.Color).copy(a.peakFar).lerp(b.peakFar, t);
    (mu.uHaze.value as THREE.Color).copy(a.peakHaze).lerp(b.peakHaze, t);
    (mu.uSnow.value as THREE.Color).copy(a.peakSnow).lerp(b.peakSnow, t);
    this.base.rim = lerpLook(a.rimIntensity, b.rimIntensity, t);
    this.materials.water.specular.copy(a.waterSpecular).lerp(b.waterSpecular, t);
    this.materials.uniforms.uNight.value = t;
    const u = this.skyMat.uniforms;
    (u.uZenith.value as THREE.Color).copy(a.zenith).lerp(b.zenith, t);
    (u.uHorizon.value as THREE.Color).copy(a.horizon).lerp(b.horizon, t);
    u.uNight.value = t;
    this.base.exposure = lerpLook(a.exposure, b.exposure, t);
    this.base.bloom = lerpLook(a.bloomStrength, b.bloomStrength, t);
    this.base.bloomThreshold = lerpLook(a.bloomThreshold, b.bloomThreshold, t);
    this.base.emissive = lerpLook(a.emissive, b.emissive, t);
    this.materials.uniforms.uSkyTint.value.copy(a.horizon).lerp(b.horizon, t).multiplyScalar(lerpLook(1, 0.85, t));
    // Key light swings from the sun's bearing to the moon's.
    this.lightDir.copy(SUN_DIR).lerp(MOON_DIR, t).normalize();
    (mu.uLightDir.value as THREE.Vector3).copy(this.lightDir);
    this.applyCave();
  }

  /** Camera is underground (0..1). Blends in over about a second. */
  setCave(amount: number): void {
    this.caveTarget = amount < 0 ? 0 : amount > 1 ? 1 : amount;
  }

  /** How dark the surroundings are for glow purposes: night outdoors, always in the cave. */
  get darkness(): number {
    return Math.max(this.night, this.cave);
  }

  private applyCave(): void {
    const c = this.cave * this.cave * (3 - 2 * this.cave);
    const b = this.base;
    this.sun.intensity = b.sun * (1 - 0.94 * c);
    this.hemi.intensity = b.hemi * (1 - 0.72 * c);
    this.ambient.intensity = b.ambient * (1 + 0.5 * c); // no sky down here: the fill is what keeps the rock readable
    this.rim.intensity = b.rim * (1 - c);
    this.fog.color.copy(this.baseFog).lerp(CAVE_FOG, c);
    this.fog.density = b.fogDensity + (0.019 - b.fogDensity) * c;
    this.ctx.renderer.toneMappingExposure = b.exposure + (NIGHT.exposure * 1.05 - b.exposure) * c;
    if (this.bloom) {
      this.bloom.strength = b.bloom + (CAVE_BLOOM - b.bloom) * c;
      this.bloom.threshold = b.bloomThreshold + (NIGHT.bloomThreshold - b.bloomThreshold) * c;
    }
    this.materials.uniforms.uEmissive.value = b.emissive + (NIGHT.emissive - b.emissive) * c;
  }


  // ------------------------------------------------------------------ per frame

  update(dt: number): void {
    if (this.raw !== this.target) {
      const step = dt / TRANSITION_SECONDS;
      this.raw = this.target > this.raw ? Math.min(this.target, this.raw + step) : Math.max(this.target, this.raw - step);
      this.apply(this.raw);
    }
    if (this.cave !== this.caveTarget) {
      const step = dt * 1.4;
      this.cave = this.caveTarget > this.cave ? Math.min(this.caveTarget, this.cave + step) : Math.max(this.caveTarget, this.cave - step);
      this.applyCave();
    }
    const time = this.ctx.game.time;
    this.skyMat.uniforms.uTime.value = time;
    this.materials.uniforms.uTime.value = time;
    const view = this.viewPosition;
    this.placeClouds(time, view.x, view.z);
    this.lanterns.update(dt, time, this.darkness, this.viewPosition);
    this.materials.uniforms.uLantern.value = LANTERN_FIELD_GAIN * this.darkness;
  }

  /** Keep the shadow frustum centred ahead of the camera, snapped to shadow texels. */
  private updateShadowFrustum(): void {
    const camera = this.ctx.camera;
    const fwd = camera.getWorldDirection(this.tmpA);
    fwd.y = 0;
    if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1);
    fwd.normalize();
    const f = this.focus.copy(camera.position).addScaledVector(fwd, 30);
    f.x = Math.min(this.centerX * 2 - 24, Math.max(24, f.x));
    f.z = Math.min(this.centerZ * 2 - 24, Math.max(24, f.z));
    f.y = 14;

    const dir = this.lightDir;
    const right = this.tmpB.set(0, 1, 0).cross(dir);
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
    right.normalize();
    const up = this.tmpC.copy(dir).cross(right).normalize();
    const texel = (SHADOW_HALF * 2) / SHADOW_MAP;
    const sx = Math.round(f.dot(right) / texel) * texel;
    const sy = Math.round(f.dot(up) / texel) * texel;
    const sd = f.dot(dir);
    f.set(0, 0, 0).addScaledVector(right, sx).addScaledVector(up, sy).addScaledVector(dir, sd);
    this.sun.target.position.copy(f);
    this.sun.position.copy(f).addScaledVector(dir, SHADOW_DISTANCE);
    this.sun.target.updateMatrixWorld();
    this.sun.updateMatrixWorld();
  }

  /** Describe the frame about to be drawn to `onCull`: camera frustum, shadow frustum, light. */
  private describeView(): CullView {
    const camera = this.ctx.camera, v = this.cullView;
    camera.updateMatrixWorld();
    this.m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    packPlanes(this.frustum.setFromProjectionMatrix(this.m4, camera.coordinateSystem, camera.reversedDepth), v.frustum);
    v.x = camera.position.x;
    v.y = camera.position.y;
    v.z = camera.position.z;
    // Focal length in pixels: half the picture's height over tan(half the field of view).
    v.sliver = SLIVER_PIXELS / Math.max(1, 0.5 * this.ctx.renderer.domElement.height * camera.projectionMatrix.elements[5]);
    // A shadow is seen only inside the camera's frustum and in front of the opaque fog.
    v.shadowView.set(v.frustum);
    v.shadowViewCount = this.curtain ? addRingPlanes(v.shadowView, 6, v.x, v.z, fogCurtainRange().end + VEIL_MARGIN) : 6;
    const shadow = this.sun.shadow;
    shadow.updateMatrices(this.sun);
    packPlanes(shadow.getFrustum(), v.light);
    v.lx = this.lightDir.x;
    v.ly = this.lightDir.y;
    v.lz = this.lightDir.z;
    const casting = this.sun.castShadow && this.ctx.renderer.shadowMap.enabled;
    v.shadowCamera = casting ? shadow.camera : null;
    v.shadowFrustum = casting ? shadow.getFrustum() : null;
    return v;
  }

  /** Where the frame is drawn from: the game camera, or the debug camera while one is set. */
  get viewPosition(): THREE.Vector3 {
    return this.debugCam ? this.debugCam.pos : this.ctx.camera.position;
  }

  setDebugCamera(pos: THREE.Vector3 | null, target?: THREE.Vector3): void {
    this.debugCam = pos && target ? { pos: pos.clone(), target: target.clone() } : null;
  }

  /** Point the game camera where the frame is drawn from (a no-op unless a debug camera is set). */
  aimView(): void {
    if (!this.debugCam) return;
    const camera = this.ctx.camera;
    camera.position.copy(this.debugCam.pos);
    camera.lookAt(this.debugCam.target);
    camera.updateMatrixWorld();
  }

  render(): void {
    const { renderer, scene, camera } = this.ctx;
    this.aimView();
    this.sky.position.copy(camera.position);
    // The backdrop follows the camera on X / Z: peaks on the horizon, haze floor under them.
    this.peaks.position.set(camera.position.x, 0, camera.position.z);
    this.peaks.updateMatrixWorld();
    this.hazeFloor.position.set(camera.position.x, GROUND_Y + 0.5, camera.position.z);
    this.hazeFloor.updateMatrixWorld();
    this.updateShadowFrustum();
    if (this.onCull) this.onCull(this.describeView());
    renderer.info.reset();
    if (this.composer) {
      try {
        this.composer.render();
        return;
      } catch (err) {
        console.warn('[voxel] composer failed, falling back to direct rendering', err);
        this.composer = null;
        this.bloom = null;
      }
    }
    renderer.render(scene, camera);
  }

  resize(width: number, height: number): void {
    if (!this.composer) return;
    const { renderer } = this.ctx;
    this.composer.setPixelRatio(renderer.getPixelRatio());
    this.composer.setSize(Math.max(1, width), Math.max(1, height));
    if (this.bloom) {
      const pr = renderer.getPixelRatio();
      this.bloom.resolution.set((width * pr) / 2, (height * pr) / 2);
    }
  }

  info(): { calls: number; triangles: number } {
    const i = this.ctx.renderer.info.render;
    return { calls: i.calls, triangles: i.triangles };
  }
}
