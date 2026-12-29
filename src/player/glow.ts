/**
 * Soft glow primitives shared by the grapple tether and the flying sword.
 *
 *  - RibbonMesh: a camera-facing strip whose alpha falls off smoothly toward both edges (and, via
 *    per-vertex alpha, along its length) — no hard-edged quads anywhere.
 *  - StreakPool: a handful of thin soft lines (speed streaks).
 *  - makeGlowMaterial: radial falloff for glow quads / billboards.
 *
 * Colours are linear and may exceed 1 (the scene renders to an HDR target, so > ~1.1 blooms).
 * Runtime-only (WebGL); never imported by the unit tests.
 */
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Mesh, NormalBlending,
  ShaderMaterial, Vector3,
} from 'three';
import type { Camera } from 'three';

const RIBBON_VERT = /* glsl */ `
attribute vec4 tint;
attribute vec2 ruv;
varying vec4 vTint;
varying vec2 vUv;
void main() {
  vTint = tint;
  vUv = ruv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const RIBBON_FRAG = /* glsl */ `
uniform float uPower;    // edge falloff exponent (higher = thinner bright line)
uniform float uWhiten;   // how much the very centre burns toward white
uniform float uEndFade;  // 1 = also fade both ends along the length (streaks)
varying vec4 vTint;
varying vec2 vUv;
void main() {
  float e = clamp(1.0 - abs(vUv.x * 2.0 - 1.0), 0.0, 1.0);
  float shape = pow(e, uPower);
  shape *= mix(1.0, sin(3.14159265 * clamp(vUv.y, 0.0, 1.0)), uEndFade);
  float hot = pow(e, 5.0) * uWhiten;
  vec3 col = vTint.rgb * (1.0 + hot) + vec3(hot) * 0.35 * max(vTint.r, max(vTint.g, vTint.b));
  gl_FragColor = vec4(col, vTint.a * shape);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export interface RibbonMaterialOptions {
  additive?: boolean;
  power?: number;
  whiten?: number;
  endFade?: boolean;
  depthTest?: boolean;
}

export function makeRibbonMaterial(o: RibbonMaterialOptions = {}): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: RIBBON_VERT,
    fragmentShader: RIBBON_FRAG,
    uniforms: {
      uPower: { value: o.power ?? 1.6 },
      uWhiten: { value: o.whiten ?? 0.6 },
      uEndFade: { value: o.endFade ? 1 : 0 },
    },
    transparent: true,
    blending: o.additive === false ? NormalBlending : AdditiveBlending,
    depthWrite: false,
    depthTest: o.depthTest ?? true,
    side: DoubleSide,
  });
}

/** Radial soft glow for a quad with standard 0..1 uvs. `uColor` is linear HDR, `uOpacity` 0..1+. */
export function makeGlowMaterial(color: Color, opacity = 1, power = 2): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uPower;
varying vec2 vUv;
void main() {
  float d = length(vUv * 2.0 - 1.0);
  float a = pow(clamp(1.0 - d, 0.0, 1.0), uPower);
  gl_FragColor = vec4(uColor, a * uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    uniforms: { uColor: { value: color.clone() }, uOpacity: { value: opacity }, uPower: { value: power } },
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
  });
}

/** Linear HDR colour helper: hex (sRGB) scaled by `gain`. */
export function hdr(hex: number, gain: number): Color {
  return new Color(hex).multiplyScalar(gain);
}

const _toCam = new Vector3();

/**
 * Unit vector perpendicular to `tangent` and to the view direction at point p, i.e. the direction a
 * ribbon must be widened in so it faces the camera. Falls back to `fallback` when degenerate.
 */
export function ribbonSide(camera: Camera, px: number, py: number, pz: number, tangent: Vector3, fallback: Vector3, out: Vector3): number {
  _toCam.set(camera.position.x - px, camera.position.y - py, camera.position.z - pz);
  const dist = _toCam.length();
  out.copy(tangent).cross(_toCam);
  const l = out.length();
  if (l < 1e-5 * Math.max(1, dist)) out.copy(fallback);
  else out.multiplyScalar(1 / l);
  return dist;
}

export class RibbonMesh {
  readonly mesh: Mesh;
  readonly geometry = new BufferGeometry();
  private readonly positions: Float32Array;
  private readonly tints: Float32Array;

  constructor(readonly count: number, readonly material: ShaderMaterial, renderOrder = 4) {
    this.positions = new Float32Array(count * 2 * 3);
    this.tints = new Float32Array(count * 2 * 4);
    const ruv = new Float32Array(count * 2 * 2);
    const index: number[] = [];
    for (let i = 0; i < count; i++) {
      const v = i / (count - 1);
      ruv[i * 4] = 0; ruv[i * 4 + 1] = v;
      ruv[i * 4 + 2] = 1; ruv[i * 4 + 3] = v;
      if (i < count - 1) {
        const a = i * 2;
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const pos = new BufferAttribute(this.positions, 3);
    const tint = new BufferAttribute(this.tints, 4);
    pos.setUsage(DynamicDrawUsage);
    tint.setUsage(DynamicDrawUsage);
    this.geometry.setAttribute('position', pos);
    this.geometry.setAttribute('tint', tint);
    this.geometry.setAttribute('ruv', new BufferAttribute(ruv, 2));
    this.geometry.setIndex(index);
    this.mesh = new Mesh(this.geometry, material);
    this.mesh.frustumCulled = false; // vertices are rewritten in world space every frame
    this.mesh.renderOrder = renderOrder;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
  }

  /** Cross-section i: centre p, half-width vector w, colour + alpha. */
  set(i: number, px: number, py: number, pz: number, wx: number, wy: number, wz: number, r: number, g: number, b: number, a: number): void {
    const P = this.positions, T = this.tints;
    const k = i * 6;
    P[k] = px + wx; P[k + 1] = py + wy; P[k + 2] = pz + wz;
    P[k + 3] = px - wx; P[k + 4] = py - wy; P[k + 5] = pz - wz;
    const t = i * 8;
    T[t] = r; T[t + 1] = g; T[t + 2] = b; T[t + 3] = a;
    T[t + 4] = r; T[t + 5] = g; T[t + 6] = b; T[t + 7] = a;
  }

  commit(): void {
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.tint.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
  }
}

/** Thin soft additive lines that hang in the air for a moment (speed streaks). */
export class StreakPool {
  readonly mesh: Mesh;
  private readonly geometry = new BufferGeometry();
  private readonly material: ShaderMaterial;
  private readonly positions: Float32Array;
  private readonly tints: Float32Array;
  private readonly a: Float32Array; // start points
  private readonly b: Float32Array; // end points
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly width: Float32Array;
  private readonly rgb: Float32Array;
  private next = 0;
  private alive = 0;
  private readonly tan = new Vector3();
  private readonly side = new Vector3();
  private readonly fallback = new Vector3(0, 1, 0);

  constructor(readonly count: number) {
    this.positions = new Float32Array(count * 4 * 3);
    this.tints = new Float32Array(count * 4 * 4);
    this.a = new Float32Array(count * 3);
    this.b = new Float32Array(count * 3);
    this.life = new Float32Array(count);
    this.maxLife = new Float32Array(count).fill(1);
    this.width = new Float32Array(count);
    this.rgb = new Float32Array(count * 3);
    const ruv = new Float32Array(count * 4 * 2);
    const index: number[] = [];
    for (let i = 0; i < count; i++) {
      ruv.set([0, 0, 1, 0, 0, 1, 1, 1], i * 8);
      const v = i * 4;
      index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    }
    const pos = new BufferAttribute(this.positions, 3);
    const tint = new BufferAttribute(this.tints, 4);
    pos.setUsage(DynamicDrawUsage);
    tint.setUsage(DynamicDrawUsage);
    this.geometry.setAttribute('position', pos);
    this.geometry.setAttribute('tint', tint);
    this.geometry.setAttribute('ruv', new BufferAttribute(ruv, 2));
    this.geometry.setIndex(index);
    this.material = makeRibbonMaterial({ power: 1.4, whiten: 0.4, endFade: true });
    this.mesh = new Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.visible = false;
  }

  spawn(ax: number, ay: number, az: number, bx: number, by: number, bz: number, halfWidth: number, life: number, r: number, g: number, b: number): void {
    const i = this.next;
    this.next = (this.next + 1) % this.count;
    this.a[i * 3] = ax; this.a[i * 3 + 1] = ay; this.a[i * 3 + 2] = az;
    this.b[i * 3] = bx; this.b[i * 3 + 1] = by; this.b[i * 3 + 2] = bz;
    this.life[i] = life;
    this.maxLife[i] = Math.max(1e-3, life);
    this.width[i] = halfWidth;
    this.rgb[i * 3] = r; this.rgb[i * 3 + 1] = g; this.rgb[i * 3 + 2] = b;
  }

  clear(): void {
    this.life.fill(0);
    this.alive = 0;
    this.mesh.visible = false;
  }

  update(dt: number, camera: Camera): void {
    let alive = 0;
    const P = this.positions, T = this.tints;
    for (let i = 0; i < this.count; i++) {
      const k = i * 12, t = i * 16;
      if (this.life[i] > 0) this.life[i] -= dt;
      if (this.life[i] <= 0) {
        if (this.alive > 0) for (let j = 0; j < 4; j++) T[t + j * 4 + 3] = 0;
        continue;
      }
      alive++;
      const ax = this.a[i * 3], ay = this.a[i * 3 + 1], az = this.a[i * 3 + 2];
      const bx = this.b[i * 3], by = this.b[i * 3 + 1], bz = this.b[i * 3 + 2];
      this.tan.set(bx - ax, by - ay, bz - az);
      const dist = ribbonSide(camera, ax, ay, az, this.tan, this.fallback, this.side);
      const hw = this.width[i] * Math.max(1, dist * 0.06);
      const sx = this.side.x * hw, sy = this.side.y * hw, sz = this.side.z * hw;
      P[k] = ax + sx; P[k + 1] = ay + sy; P[k + 2] = az + sz;
      P[k + 3] = ax - sx; P[k + 4] = ay - sy; P[k + 5] = az - sz;
      P[k + 6] = bx + sx; P[k + 7] = by + sy; P[k + 8] = bz + sz;
      P[k + 9] = bx - sx; P[k + 10] = by - sy; P[k + 11] = bz - sz;
      const u = this.life[i] / this.maxLife[i];
      const alpha = Math.sin(Math.PI * Math.min(1, Math.max(0, u)));
      for (let j = 0; j < 4; j++) {
        T[t + j * 4] = this.rgb[i * 3]; T[t + j * 4 + 1] = this.rgb[i * 3 + 1]; T[t + j * 4 + 2] = this.rgb[i * 3 + 2];
        T[t + j * 4 + 3] = alpha;
      }
    }
    if (alive > 0 || this.alive > 0) {
      this.geometry.attributes.position.needsUpdate = true;
      this.geometry.attributes.tint.needsUpdate = true;
    }
    this.alive = alive;
    this.mesh.visible = alive > 0;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
