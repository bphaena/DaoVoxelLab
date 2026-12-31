/**
 * Effects — pooled debris cubes, particles, flashes and shock rings (IEffects).
 *
 * Everything is preallocated: an InstancedMesh for physical debris (gravity + bounce +
 * friction against the voxel world), two THREE.Points pools for particles (additive glow
 * and soft dust), and small fixed pools of lights / spheres / rings. No per-frame allocation.
 */
import * as THREE from 'three';
import type { BurstOptions, IEffects } from '../types';
import { BLOCKS } from './blocks';
import type { VoxelRecord, VoxelWorld } from './VoxelWorld';

const DEBRIS_POOL = 520;
const DEBRIS_PER_CALL = 150;
const DEBRIS_GRAVITY = 26;
const PARTICLE_POOL = 1600;
const PARTICLE_GRAVITY = 14;
const FLASH_LIGHTS = 3;
const FLASH_SPHERES = 6;
const RINGS = 6;

const tmpMat = new THREE.Matrix4();
const tmpQuat = new THREE.Quaternion();
const tmpEuler = new THREE.Euler();
const tmpPos = new THREE.Vector3();
const tmpScale = new THREE.Vector3();
const tmpColor = new THREE.Color();
const ZERO_MATRIX = new THREE.Matrix4().makeScale(0, 0, 0);

// ============================================================================ debris

class DebrisPool {
  readonly mesh: THREE.InstancedMesh;
  private readonly pos = new Float32Array(DEBRIS_POOL * 3);
  private readonly vel = new Float32Array(DEBRIS_POOL * 3);
  private readonly rot = new Float32Array(DEBRIS_POOL * 3);
  private readonly spin = new Float32Array(DEBRIS_POOL * 3);
  private readonly life = new Float32Array(DEBRIS_POOL);
  private readonly size = new Float32Array(DEBRIS_POOL);
  private readonly resting = new Uint8Array(DEBRIS_POOL);
  private cursor = 0;
  private alive = 0;
  /** Unlit fraction of the debris colour (dimmed at night by the environment). */
  readonly floor = { value: 0.3 };

  constructor(private readonly world: VoxelWorld) {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    // An ambient floor (a little of the chunk's own colour, unlit) so a tumbling chunk
    // still reads as plaster / stone / timber when it is in shadow or facing away.
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uFloor = this.floor;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uFloor;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * uFloor;');
    };
    mat.customProgramCacheKey = () => 'dao-debris';
    this.mesh = new THREE.InstancedMesh(geo, mat, DEBRIS_POOL);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    // Debris casts shadows but is not shadowed itself: a crater is mostly in shade, and
    // shadowed dark chunks read as black specks.
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = false;
    for (let i = 0; i < DEBRIS_POOL; i++) {
      this.mesh.setMatrixAt(i, ZERO_MATRIX);
      this.mesh.setColorAt(i, tmpColor.set(0xffffff));
    }
    this.mesh.name = 'fx-debris';
    // An idle pool is 1,024 zero-size boxes in the main pass and again in the shadow pass.
    this.mesh.visible = false;
  }

  spawn(voxels: readonly VoxelRecord[], origin: THREE.Vector3, force: number): void {
    const n = voxels.length;
    if (n === 0) return;
    const count = Math.min(n, DEBRIS_PER_CALL);
    const stride = n / count;
    const f = Number.isFinite(force) ? Math.max(0, force) : 0;
    for (let k = 0; k < count; k++) {
      const v = voxels[Math.min(n - 1, Math.floor(k * stride + Math.random() * stride))];
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % DEBRIS_POOL;
      if (this.life[i] <= 0) this.alive++;
      const o = i * 3;
      const px = v.x + 0.5, py = v.y + 0.5, pz = v.z + 0.5;
      let dx = px - origin.x, dy = py - origin.y, dz = pz - origin.z;
      const len = Math.hypot(dx, dy, dz);
      if (len > 1e-4) {
        dx /= len; dy /= len; dz /= len;
      } else {
        dx = 0; dy = 1; dz = 0;
      }
      const sp = f * (0.45 + Math.random() * 0.75);
      this.pos[o] = px; this.pos[o + 1] = py; this.pos[o + 2] = pz;
      this.vel[o] = dx * sp + (Math.random() - 0.5) * f * 0.35;
      this.vel[o + 1] = dy * sp * 0.8 + f * (0.35 + Math.random() * 0.45);
      this.vel[o + 2] = dz * sp + (Math.random() - 0.5) * f * 0.35;
      this.rot[o] = Math.random() * 6.28; this.rot[o + 1] = Math.random() * 6.28; this.rot[o + 2] = Math.random() * 6.28;
      this.spin[o] = (Math.random() - 0.5) * 14; this.spin[o + 1] = (Math.random() - 0.5) * 14; this.spin[o + 2] = (Math.random() - 0.5) * 14;
      this.life[i] = 2.6 + Math.random() * 1.4;
      this.size[i] = 0.32 + Math.random() * 0.42;
      this.resting[i] = 0;
      const def = BLOCKS[v.id] ?? BLOCKS[4];
      const shade = 0.9 + Math.random() * 0.3;
      // sRGB hex -> linear, then lift the darkest materials (slate, dark timber) a little.
      tmpColor.set(def.topColor !== undefined && Math.random() < 0.35 ? def.topColor : def.color);
      const lift = 0.035;
      tmpColor.r = (tmpColor.r + lift) * shade; tmpColor.g = (tmpColor.g + lift) * shade; tmpColor.b = (tmpColor.b + lift) * shade;
      this.mesh.setColorAt(i, tmpColor);
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.mesh.visible = true;
  }

  update(dt: number): void {
    if (this.alive === 0) return;
    const w = this.world;
    const pos = this.pos, vel = this.vel, rot = this.rot, spin = this.spin;
    for (let i = 0; i < DEBRIS_POOL; i++) {
      if (this.life[i] <= 0) continue;
      const o = i * 3;
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.life[i] = 0;
        this.alive--;
        this.mesh.setMatrixAt(i, ZERO_MATRIX);
        continue;
      }
      const half = this.size[i] * 0.5;
      if (this.resting[i]) {
        // Wake up if the ground underneath got blown away.
        if (!w.isSolidAt(pos[o], pos[o + 1] - half - 0.08, pos[o + 2])) this.resting[i] = 0;
      }
      if (!this.resting[i]) {
        vel[o + 1] -= DEBRIS_GRAVITY * dt;
        const maxV = Math.max(Math.abs(vel[o]), Math.abs(vel[o + 1]), Math.abs(vel[o + 2]));
        const steps = Math.min(5, Math.max(1, Math.ceil((maxV * dt) / 0.45)));
        const h = dt / steps;
        for (let s = 0; s < steps; s++) {
          const nx = pos[o] + vel[o] * h;
          if (w.isSolidAt(nx + Math.sign(vel[o]) * half, pos[o + 1], pos[o + 2])) vel[o] *= -0.42;
          else pos[o] = nx;
          const nz = pos[o + 2] + vel[o + 2] * h;
          if (w.isSolidAt(pos[o], pos[o + 1], nz + Math.sign(vel[o + 2]) * half)) vel[o + 2] *= -0.42;
          else pos[o + 2] = nz;
          const ny = pos[o + 1] + vel[o + 1] * h;
          if (w.isSolidAt(pos[o], ny + Math.sign(vel[o + 1]) * half, pos[o + 2])) {
            if (vel[o + 1] < 0) {
              vel[o + 1] *= -0.36;
              vel[o] *= 0.7;
              vel[o + 2] *= 0.7;
              spin[o] *= 0.55; spin[o + 1] *= 0.55; spin[o + 2] *= 0.55;
              if (vel[o + 1] < 1.6) {
                vel[o + 1] = 0;
                if (Math.abs(vel[o]) + Math.abs(vel[o + 2]) < 0.6) {
                  this.resting[i] = 1;
                  vel[o] = 0; vel[o + 2] = 0;
                  spin[o] = 0; spin[o + 1] = 0; spin[o + 2] = 0;
                  break;
                }
              }
            } else {
              vel[o + 1] *= -0.3;
            }
          } else {
            pos[o + 1] = ny;
          }
        }
        rot[o] += spin[o] * dt; rot[o + 1] += spin[o + 1] * dt; rot[o + 2] += spin[o + 2] * dt;
      }
      const sc = this.size[i] * Math.min(1, this.life[i] / 0.45);
      tmpEuler.set(rot[o], rot[o + 1], rot[o + 2]);
      tmpQuat.setFromEuler(tmpEuler);
      tmpMat.compose(tmpPos.set(pos[o], pos[o + 1], pos[o + 2]), tmpQuat, tmpScale.set(sc, sc, sc));
      this.mesh.setMatrixAt(i, tmpMat);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.visible = this.alive > 0;
  }

  clear(): void {
    for (let i = 0; i < DEBRIS_POOL; i++) {
      this.life[i] = 0;
      this.mesh.setMatrixAt(i, ZERO_MATRIX);
    }
    this.alive = 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.visible = false;
  }
}

// ============================================================================ particles

const PARTICLE_VERT = /* glsl */ `
attribute vec3 aColor;
attribute float aSize;
attribute float aAlpha;
uniform float uScale;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vColor = aColor;
  vAlpha = aAlpha;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uScale / max(0.2, -mv.z);
}
`;

const PARTICLE_FRAG_GLOW = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = clamp(1.0 - d, 0.0, 1.0);
  a = a * a * (0.6 + 0.4 * a);
  gl_FragColor = vec4(vColor * a * vAlpha * 2.2, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const PARTICLE_FRAG_DUST = /* glsl */ `
uniform float uDim;
varying vec3 vColor;
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = smoothstep(1.0, 0.35, d);
  gl_FragColor = vec4(vColor * uDim, a * vAlpha * 0.8);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

class ParticlePool {
  readonly points: THREE.Points;
  readonly material: THREE.ShaderMaterial;
  private readonly pos = new Float32Array(PARTICLE_POOL * 3);
  private readonly col = new Float32Array(PARTICLE_POOL * 3);
  private readonly sizeAttr = new Float32Array(PARTICLE_POOL);
  private readonly alphaAttr = new Float32Array(PARTICLE_POOL);
  private readonly vel = new Float32Array(PARTICLE_POOL * 3);
  private readonly life = new Float32Array(PARTICLE_POOL);
  private readonly maxLife = new Float32Array(PARTICLE_POOL);
  private readonly baseSize = new Float32Array(PARTICLE_POOL);
  private readonly grav = new Float32Array(PARTICLE_POOL);
  private readonly geo = new THREE.BufferGeometry();
  private cursor = 0;
  private alive = 0;

  constructor(private readonly glow: boolean) {
    const dyn = (a: Float32Array, n: number) => {
      const attr = new THREE.BufferAttribute(a, n);
      attr.setUsage(THREE.DynamicDrawUsage);
      return attr;
    };
    this.geo.setAttribute('position', dyn(this.pos, 3));
    this.geo.setAttribute('aColor', dyn(this.col, 3));
    this.geo.setAttribute('aSize', dyn(this.sizeAttr, 1));
    this.geo.setAttribute('aAlpha', dyn(this.alphaAttr, 1));
    this.geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(64, 32, 64), 400);
    this.material = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 }, uDim: { value: 1 } },
      vertexShader: PARTICLE_VERT,
      fragmentShader: glow ? PARTICLE_FRAG_GLOW : PARTICLE_FRAG_DUST,
      transparent: true,
      depthWrite: false,
      blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(this.geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = glow ? 6 : 5;
    this.points.name = glow ? 'fx-glow-particles' : 'fx-dust-particles';
    // Drawn only while a particle lives (a dead one has no size and no alpha).
    this.points.visible = false;
  }

  burst(o: BurstOptions): void {
    const count = Math.min(Math.max(0, Math.floor(o.count)), 400);
    if (count === 0 || !Number.isFinite(o.position.x + o.position.y + o.position.z)) return;
    tmpColor.set(o.color);
    const spread = o.spread ?? 1;
    const g = (o.gravity ?? 0.3) * PARTICLE_GRAVITY;
    const dir = o.direction;
    for (let k = 0; k < count; k++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % PARTICLE_POOL;
      if (this.life[i] <= 0) this.alive++;
      // Uniform random direction on the sphere.
      const u = Math.random() * 2 - 1, th = Math.random() * 6.2831853;
      const s = Math.sqrt(Math.max(0, 1 - u * u));
      let dx = s * Math.cos(th), dy = u, dz = s * Math.sin(th);
      if (dir) {
        dx = dir.x + dx * spread; dy = dir.y + dy * spread; dz = dir.z + dz * spread;
        const l = Math.hypot(dx, dy, dz);
        if (l > 1e-5) {
          dx /= l; dy /= l; dz /= l;
        } else {
          dx = 0; dy = 1; dz = 0;
        }
      }
      const sp = o.speed * (0.3 + Math.random() * 0.7);
      const b = i * 3;
      this.pos[b] = o.position.x + dx * 0.15; this.pos[b + 1] = o.position.y + dy * 0.15; this.pos[b + 2] = o.position.z + dz * 0.15;
      this.vel[b] = dx * sp; this.vel[b + 1] = dy * sp; this.vel[b + 2] = dz * sp;
      const shade = 0.8 + Math.random() * 0.4;
      this.col[b] = tmpColor.r * shade; this.col[b + 1] = tmpColor.g * shade; this.col[b + 2] = tmpColor.b * shade;
      this.life[i] = this.maxLife[i] = Math.max(0.05, o.life * (0.55 + Math.random() * 0.45));
      this.baseSize[i] = o.size * (0.6 + Math.random() * 0.7);
      this.grav[i] = g;
    }
    this.points.visible = true;
  }

  update(dt: number): void {
    if (this.alive === 0) return;
    const drag = Math.exp(-(this.glow ? 1.6 : 2.6) * dt);
    for (let i = 0; i < PARTICLE_POOL; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.life[i] = 0;
        this.alive--;
        this.alphaAttr[i] = 0;
        this.sizeAttr[i] = 0;
        continue;
      }
      const b = i * 3;
      this.vel[b] *= drag; this.vel[b + 2] *= drag;
      this.vel[b + 1] = this.vel[b + 1] * drag - this.grav[i] * dt;
      this.pos[b] += this.vel[b] * dt; this.pos[b + 1] += this.vel[b + 1] * dt; this.pos[b + 2] += this.vel[b + 2] * dt;
      const t = this.life[i] / this.maxLife[i]; // 1 -> 0
      if (this.glow) {
        this.alphaAttr[i] = Math.min(1, t * 1.6);
        this.sizeAttr[i] = this.baseSize[i] * (0.4 + 0.6 * t);
      } else {
        this.alphaAttr[i] = Math.min(1, t * 1.4) * Math.min(1, (1 - t) * 8 + 0.3);
        this.sizeAttr[i] = this.baseSize[i] * (1 + (1 - t) * 1.6);
      }
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aColor.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
    this.geo.attributes.aAlpha.needsUpdate = true;
    this.points.visible = this.alive > 0;
  }

  clear(): void {
    this.life.fill(0);
    this.alphaAttr.fill(0);
    this.sizeAttr.fill(0);
    this.alive = 0;
    this.geo.attributes.aSize.needsUpdate = true;
    this.geo.attributes.aAlpha.needsUpdate = true;
    this.points.visible = false;
  }
}

// ============================================================================ flashes + rings

const PULSE_VERT = /* glsl */ `
uniform float uPull;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  // Flash sprites are pulled toward the camera so they wrap the impact point instead of
  // being sliced by the wall / floor they sit on (never past the near plane).
  mv.z += min(uPull, max(0.0, -mv.z - 0.6));
  gl_Position = projectionMatrix * mv;
}
`;

/** Thin soft ring: gaussian band, fading to nothing on both its inner and outer edge. */
const RING_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vUv;
void main() {
  float r = length(vUv - 0.5) * 2.0;
  float d = (r - 0.84) / 0.055;
  float band = exp(-d * d);
  float wake = smoothstep(0.25, 0.84, r) * step(r, 0.84) * 0.12;
  gl_FragColor = vec4(uColor * (band + wake) * uOpacity, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** Soft radial glow: hot small core, wide feathered falloff, zero at the sprite edge. */
const FLASH_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vUv;
void main() {
  float r = length(vUv - 0.5) * 2.0;
  float a = clamp(1.0 - r, 0.0, 1.0);
  float glow = a * a * a * 0.6 + pow(a, 8.0) * 0.55;
  vec3 col = mix(uColor, vec3(1.0, 0.93, 0.8), pow(a, 6.0) * 0.6);
  gl_FragColor = vec4(col * glow * uOpacity, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function pulseMaterial(fragmentShader: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(0xffffff) }, uOpacity: { value: 0 }, uPull: { value: 0 } },
    vertexShader: PULSE_VERT,
    fragmentShader,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  });
}

const WARM_FLASH = new THREE.Color(0xffc27a);

interface Pulse {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  time: number;
  duration: number;
  radius: number;
}

interface FlashLight {
  light: THREE.PointLight;
  time: number;
  duration: number;
  peak: number;
}

export class Effects implements IEffects {
  readonly group = new THREE.Group();
  private readonly debris: DebrisPool;
  private readonly glow = new ParticlePool(true);
  private readonly dust = new ParticlePool(false);
  private readonly spheres: Pulse[] = [];
  private readonly rings: Pulse[] = [];
  private readonly lights: FlashLight[] = [];
  private sphereCursor = 0;
  private ringCursor = 0;
  private lightCursor = 0;
  private readonly size = new THREE.Vector2();

  constructor(
    world: VoxelWorld,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly renderer: THREE.WebGLRenderer | null,
  ) {
    this.group.name = 'fx';
    this.debris = new DebrisPool(world);
    this.group.add(this.debris.mesh, this.dust.points, this.glow.points);

    // Flashes are camera-facing soft glow sprites; rings are flat soft bands on the ground plane.
    const flashGeo = new THREE.PlaneGeometry(2, 2);
    for (let i = 0; i < FLASH_SPHERES; i++) {
      const material = pulseMaterial(FLASH_FRAG);
      const mesh = new THREE.Mesh(flashGeo, material);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 7;
      this.group.add(mesh);
      this.spheres.push({ mesh, material, time: 0, duration: 0, radius: 1 });
    }
    const ringGeo = new THREE.PlaneGeometry(2, 2);
    ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < RINGS; i++) {
      const material = pulseMaterial(RING_FRAG);
      const mesh = new THREE.Mesh(ringGeo, material);
      mesh.visible = false;
      mesh.renderOrder = 7;
      this.group.add(mesh);
      this.rings.push({ mesh, material, time: 0, duration: 0, radius: 1 });
    }
    // Lights stay in the scene permanently (intensity 0) so shaders never recompile.
    for (let i = 0; i < FLASH_LIGHTS; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 30, 2);
      light.position.set(64, -50, 64);
      this.group.add(light);
      this.lights.push({ light, time: 0, duration: 0, peak: 0 });
    }
  }

  /** Dust and the debris ambient floor are unlit, so the environment dims them at night. */
  setDustBrightness(v: number): void {
    this.dust.material.uniforms.uDim.value = v;
    this.debris.floor.value = 0.3 * v;
  }

  spawnDebris(voxels: readonly VoxelRecord[], origin: THREE.Vector3, force: number): void {
    this.debris.spawn(voxels, origin, force);
  }

  burst(opts: BurstOptions): void {
    if (opts.glow === false) this.dust.burst(opts);
    else this.glow.burst(opts);
  }

  flash(position: THREE.Vector3, color: number, radius: number, duration: number): void {
    if (!Number.isFinite(position.x + position.y + position.z + radius + duration)) return;
    const dur = Math.max(0.03, duration);
    const s = this.spheres[this.sphereCursor];
    this.sphereCursor = (this.sphereCursor + 1) % FLASH_SPHERES;
    s.mesh.position.copy(position);
    // Warm-tinted, never pure white.
    (s.material.uniforms.uColor.value as THREE.Color).set(color).lerp(WARM_FLASH, 0.4);
    s.time = 0;
    s.duration = Math.min(dur, 0.3);
    s.radius = Math.min(9, Math.max(0.1, radius));
    s.material.uniforms.uPull.value = s.radius * 0.5;
    s.material.uniforms.uOpacity.value = 0;
    s.mesh.visible = true;
    const l = this.lights[this.lightCursor];
    this.lightCursor = (this.lightCursor + 1) % FLASH_LIGHTS;
    l.light.position.copy(position);
    l.light.color.set(color);
    l.light.distance = Math.max(6, radius * 4.5);
    l.peak = 2.2 * s.radius * s.radius + 6;
    l.time = 0;
    l.duration = dur * 1.5;
  }

  shockwave(position: THREE.Vector3, color: number, radius: number, duration: number): void {
    if (!Number.isFinite(position.x + position.y + position.z + radius + duration)) return;
    const r = this.rings[this.ringCursor];
    this.ringCursor = (this.ringCursor + 1) % RINGS;
    r.mesh.position.copy(position);
    (r.material.uniforms.uColor.value as THREE.Color).set(color);
    r.time = 0;
    r.duration = Math.min(0.4, Math.max(0.05, duration * 0.75));
    r.radius = Math.min(11, Math.max(0.1, radius));
    r.material.uniforms.uOpacity.value = 0;
    r.mesh.visible = true;
  }

  update(dt: number): void {
    if (!(dt > 0)) return;
    if (this.renderer) {
      this.renderer.getDrawingBufferSize(this.size);
      const scale = this.size.y / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
      this.glow.material.uniforms.uScale.value = scale;
      this.dust.material.uniforms.uScale.value = scale;
    }
    this.debris.update(dt);
    this.glow.update(dt);
    this.dust.update(dt);

    for (let i = 0; i < FLASH_SPHERES; i++) {
      const s = this.spheres[i];
      if (!s.mesh.visible) continue;
      s.time += dt;
      const t = s.time / s.duration;
      if (t >= 1) {
        s.mesh.visible = false;
        continue;
      }
      const e = 1 - (1 - t) * (1 - t);
      // The sprite is ~2x the nominal radius, but most of that is feathered falloff.
      s.mesh.scale.setScalar(s.radius * (0.9 + 1.1 * e));
      s.mesh.quaternion.copy(this.camera.quaternion);
      s.material.uniforms.uOpacity.value = 1.05 * Math.pow(1 - t, 1.6);
    }
    for (let i = 0; i < RINGS; i++) {
      const r = this.rings[i];
      if (!r.mesh.visible) continue;
      r.time += dt;
      const t = r.time / r.duration;
      if (t >= 1) {
        r.mesh.visible = false;
        continue;
      }
      const e = 1 - (1 - t) * (1 - t) * (1 - t);
      r.mesh.scale.setScalar((r.radius / 0.84) * (0.15 + 0.85 * e));
      r.material.uniforms.uOpacity.value = 0.34 * (1 - t) * (1 - t);
    }
    for (let i = 0; i < FLASH_LIGHTS; i++) {
      const l = this.lights[i];
      if (l.peak <= 0) continue;
      l.time += dt;
      const t = l.time / l.duration;
      if (t >= 1) {
        l.peak = 0;
        l.light.intensity = 0;
        continue;
      }
      l.light.intensity = l.peak * (1 - t) * (1 - t);
    }
  }

  /** Drop every live effect (town reset). */
  clear(): void {
    this.debris.clear();
    this.glow.clear();
    this.dust.clear();
    for (const s of this.spheres) s.mesh.visible = false;
    for (const r of this.rings) r.mesh.visible = false;
    for (const l of this.lights) {
      l.peak = 0;
      l.light.intensity = 0;
    }
  }
}
