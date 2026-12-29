/**
 * Environment — the "Valheim-plus" atmosphere: golden-hour sun / moonlight with soft
 * shadows, hemisphere fill, gradient sky dome with sun, moon and stars, exponential fog,
 * drifting clouds, hazy karst peaks on the horizon, lantern glow, tone mapping and bloom.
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
import type { ChunkMaterials } from './ChunkMaterial';
import { LanternGlow } from './LanternGlow';
import { GROUND_Y } from './TownGenerator';

const TRANSITION_SECONDS = 1.5;
const SHADOW_HALF = 66;
const SHADOW_MAP = 2048;
const SHADOW_DISTANCE = 150;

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
  fogDensity: 0.0037,
  cloud: new THREE.Color(0xffe9d2),
  exposure: 0.94,
  bloomStrength: 0.22,
  bloomThreshold: 1.1,
  emissive: 0.55,
};

const NIGHT: Look = {
  sunColor: new THREE.Color(0x8fb0ff),
  sunIntensity: 1.15,
  hemiSky: new THREE.Color(0x4c66b8),
  hemiGround: new THREE.Color(0x231f33),
  hemiIntensity: 1.3,
  ambient: new THREE.Color(0x4a5a9a),
  ambientIntensity: 0.3,
  zenith: new THREE.Color(0x050a1f),
  horizon: new THREE.Color(0x1d2b55),
  fog: new THREE.Color(0x141d3b),
  fogDensity: 0.0062,
  cloud: new THREE.Color(0x26335c),
  exposure: 1.12,
  bloomStrength: 0.46,
  bloomThreshold: 1.05,
  emissive: 0.9,
};

/** Direction TO the golden-hour sun (low in the south-west) and TO the moon (north, higher). */
const SUN_DIR = new THREE.Vector3(-0.58, 0.5, 0.64).normalize();
const MOON_DIR = new THREE.Vector3(0.22, 0.62, -0.75).normalize();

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
  private readonly clouds: THREE.InstancedMesh;
  private readonly cloudMat: THREE.MeshBasicMaterial;
  private readonly cloudData: { x: number; y: number; z: number; sx: number; sy: number; sz: number }[] = [];
  private readonly mountainMat: THREE.MeshLambertMaterial;
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private readonly lightDir = new THREE.Vector3().copy(SUN_DIR);
  private readonly focus = new THREE.Vector3(64, 10, 64);
  private readonly tmpA = new THREE.Vector3();
  private readonly tmpB = new THREE.Vector3();
  private readonly tmpC = new THREE.Vector3();
  private readonly m4 = new THREE.Matrix4();
  /** Optional camera override applied at render time (debug / screenshots). */
  private debugCam: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;

  constructor(private readonly ctx: GameContext, private readonly materials: ChunkMaterials) {
    const { scene, renderer, world } = ctx;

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
    scene.add(this.hemi, this.ambient);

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

    // ---- clouds: flat voxel-ish slabs, unlit, tinted per time of day
    this.cloudMat = new THREE.MeshBasicMaterial({ color: DAY.cloud, transparent: true, opacity: 0.86, fog: false, depthWrite: false });
    const cloudParts: typeof this.cloudData = [];
    let seed = 7;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let c = 0; c < 11; c++) {
      const cx = (rnd() - 0.5) * 640 + 64, cy = 92 + rnd() * 46, cz = (rnd() - 0.5) * 640 + 64;
      const parts = 3 + Math.floor(rnd() * 3);
      for (let p = 0; p < parts; p++) {
        cloudParts.push({
          x: cx + (rnd() - 0.5) * 34, y: cy + (rnd() - 0.5) * 5, z: cz + (rnd() - 0.5) * 22,
          sx: 26 + rnd() * 34, sy: 3 + rnd() * 3.5, sz: 14 + rnd() * 20,
        });
      }
    }
    this.cloudData = cloudParts;
    this.clouds = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this.cloudMat, cloudParts.length);
    this.clouds.frustumCulled = false;
    this.clouds.renderOrder = -50;
    this.clouds.name = 'clouds';
    scene.add(this.clouds);
    this.placeClouds(0);

    // ---- horizon: stepped karst peaks dissolving into the fog
    this.mountainMat = new THREE.MeshLambertMaterial({ color: 0x6f8478 });
    scene.add(this.buildMountains(rnd));

    // ---- endless meadow around the 128 x 128 town (same voxel shader, so it matches the chunks)
    scene.add(this.buildOutskirts(world.sizeX, world.sizeZ));

    // ---- lantern glow
    this.lanterns = new LanternGlow(world);
    scene.add(this.lanterns.group);

    // Count draw calls across all post-processing passes (reset manually per frame).
    renderer.info.autoReset = false;
    this.setupComposer();
    this.apply(0);
  }

  // ------------------------------------------------------------------ construction helpers

  private placeClouds(time: number): void {
    const span = 760;
    for (let i = 0; i < this.cloudData.length; i++) {
      const c = this.cloudData[i];
      let x = c.x + time * 1.4;
      x = ((((x + span / 2 - 64) % span) + span) % span) - span / 2 + 64;
      this.m4.makeScale(c.sx, c.sy, c.sz).setPosition(x, c.y, c.z);
      this.clouds.setMatrixAt(i, this.m4);
    }
    this.clouds.instanceMatrix.needsUpdate = true;
  }

  private buildMountains(rnd: () => number): THREE.Mesh {
    const positions: number[] = [];
    const normals: number[] = [];
    const indices: number[] = [];
    const box = new THREE.BoxGeometry(1, 1, 1);
    const bp = box.attributes.position, bn = box.attributes.normal, bi = box.index!;
    const addBox = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number) => {
      const base = positions.length / 3;
      for (let i = 0; i < bp.count; i++) {
        positions.push(cx + bp.getX(i) * sx, cy + bp.getY(i) * sy, cz + bp.getZ(i) * sz);
        normals.push(bn.getX(i), bn.getY(i), bn.getZ(i));
      }
      for (let i = 0; i < bi.count; i++) indices.push(base + bi.getX(i));
    };
    const peaks = 22;
    for (let p = 0; p < peaks; p++) {
      const ang = (p / peaks) * Math.PI * 2 + rnd() * 0.2;
      const dist = 190 + rnd() * 150;
      const px = 64 + Math.cos(ang) * dist, pz = 64 + Math.sin(ang) * dist;
      const height = 55 + rnd() * 120;
      let w = 30 + rnd() * 34;
      let y = GROUND_Y;
      const steps = 4 + Math.floor(rnd() * 3);
      let ox = 0, oz = 0;
      for (let s = 0; s < steps; s++) {
        const hgt = (height / steps) * (0.8 + rnd() * 0.5);
        addBox(px + ox, y + hgt / 2, pz + oz, w, hgt, w * (0.7 + rnd() * 0.5));
        y += hgt;
        ox += (rnd() - 0.5) * w * 0.3;
        oz += (rnd() - 0.5) * w * 0.3;
        w *= 0.58 + rnd() * 0.2;
      }
    }
    box.dispose();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setIndex(indices);
    const mesh = new THREE.Mesh(geo, this.mountainMat);
    mesh.name = 'distant-peaks';
    mesh.frustumCulled = false;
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
    for (const [x0, z0, x1, z1] of rects) {
      const base = positions.length / 3;
      positions.push(x0, y, z0, x0, y, z1, x1, y, z1, x1, y, z0);
      for (let i = 0; i < 4; i++) {
        normals.push(0, 1, 0);
        colors.push(BLOCK_TOP_LINEAR[g], BLOCK_TOP_LINEAR[g + 1], BLOCK_TOP_LINEAR[g + 2]);
        data.push(0, 0.1, 1);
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
    this.apply(this.raw);
  }

  private apply(raw: number): void {
    const t = raw * raw * (3 - 2 * raw);
    this.night = t;
    const a = DAY, b = NIGHT;
    this.sun.color.copy(a.sunColor).lerp(b.sunColor, t);
    // Dip the key light mid-transition so the sun "sets" before the moon takes over.
    const dip = 1 - 0.55 * Math.sin(Math.PI * t);
    this.sun.intensity = lerpLook(a.sunIntensity, b.sunIntensity, t) * dip;
    this.hemi.color.copy(a.hemiSky).lerp(b.hemiSky, t);
    this.hemi.groundColor.copy(a.hemiGround).lerp(b.hemiGround, t);
    this.hemi.intensity = lerpLook(a.hemiIntensity, b.hemiIntensity, t);
    this.ambient.color.copy(a.ambient).lerp(b.ambient, t);
    this.ambient.intensity = lerpLook(a.ambientIntensity, b.ambientIntensity, t);
    this.fog.color.copy(a.fog).lerp(b.fog, t);
    this.fog.density = lerpLook(a.fogDensity, b.fogDensity, t);
    this.cloudMat.color.copy(a.cloud).lerp(b.cloud, t);
    this.mountainMat.color.set(0x6f8478).lerp(this.tmpColor.set(0x2a3558), t);
    const u = this.skyMat.uniforms;
    (u.uZenith.value as THREE.Color).copy(a.zenith).lerp(b.zenith, t);
    (u.uHorizon.value as THREE.Color).copy(a.horizon).lerp(b.horizon, t);
    u.uNight.value = t;
    this.ctx.renderer.toneMappingExposure = lerpLook(a.exposure, b.exposure, t);
    if (this.bloom) {
      this.bloom.strength = lerpLook(a.bloomStrength, b.bloomStrength, t);
      this.bloom.threshold = lerpLook(a.bloomThreshold, b.bloomThreshold, t);
    }
    this.materials.uniforms.uEmissive.value = lerpLook(a.emissive, b.emissive, t);
    this.materials.uniforms.uSkyTint.value.copy(a.horizon).lerp(b.horizon, t).multiplyScalar(lerpLook(1, 1.6, t));
    // Key light swings from the sun's bearing to the moon's.
    this.lightDir.copy(SUN_DIR).lerp(MOON_DIR, t).normalize();
  }

  private readonly tmpColor = new THREE.Color();

  // ------------------------------------------------------------------ per frame

  update(dt: number): void {
    if (this.raw !== this.target) {
      const step = dt / TRANSITION_SECONDS;
      this.raw = this.target > this.raw ? Math.min(this.target, this.raw + step) : Math.max(this.target, this.raw - step);
      this.apply(this.raw);
    }
    const time = this.ctx.game.time;
    this.skyMat.uniforms.uTime.value = time;
    this.materials.uniforms.uTime.value = time;
    this.placeClouds(time);
    this.lanterns.update(dt, time, this.night, this.ctx.camera.position);
  }

  /** Keep the shadow frustum centred ahead of the camera, snapped to shadow texels. */
  private updateShadowFrustum(): void {
    const camera = this.ctx.camera;
    const fwd = camera.getWorldDirection(this.tmpA);
    fwd.y = 0;
    if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1);
    fwd.normalize();
    const f = this.focus.copy(camera.position).addScaledVector(fwd, 30);
    f.x = Math.min(104, Math.max(24, f.x));
    f.z = Math.min(104, Math.max(24, f.z));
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

  setDebugCamera(pos: THREE.Vector3 | null, target?: THREE.Vector3): void {
    this.debugCam = pos && target ? { pos: pos.clone(), target: target.clone() } : null;
  }

  render(): void {
    const { renderer, scene, camera } = this.ctx;
    if (this.debugCam) {
      camera.position.copy(this.debugCam.pos);
      camera.lookAt(this.debugCam.target);
      camera.updateMatrixWorld();
    }
    this.sky.position.copy(camera.position);
    this.updateShadowFrustum();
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
