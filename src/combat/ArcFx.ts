/**
 * ArcFx — pooled glowing crescent arcs (sword slashes, hammer swooshes, the qi crescent
 * wave). Every crescent is one unit strip bent in the vertex shader through `uArc` radians
 * between the radii of `uBand`, so a spear's sliver and a staff's wide sweep share a geometry;
 * it tapers to points at both ends. A tiny additive shader sweeps a bright head along it and
 * fades the tail, so the whole thing reads as one fast stroke in ~0.18 s.
 *
 * Local space of an arc: it lies in the XZ plane, bulging toward -Z (the aim direction),
 * +X to the right, plus a thin upright ribbon along its outer rim. `roll` tilts it around
 * the aim axis.
 */
import * as THREE from 'three';
import { hdr } from './gfx';

/** The crescent every swing had before a class could shape its own: 132 degrees, inner edge at 0.54. */
export const ARC_DEFAULT = { arc: 2.3, inner: 0.54, outer: 1, ribbon: 0.15 } as const;

/** The crescent's arc for a hit cone of `degrees` (the whole angle): what is drawn is what is hit. */
export function coneArc(degrees: number): number {
  return Math.max(0.5, Math.min(3.0, (degrees * Math.PI) / 180));
}

/** How the stroke's width runs along its length: nothing at the tips, full in the middle. */
const taper = (u: number): number => Math.pow(Math.sin(Math.PI * u), 0.7);

/**
 * Where the point (`u` along, `v` across, `h` up the rim's ribbon: -1, 0 or 1) of the unit strip goes
 * once it is bent through `arc` radians between the radii `inner` and `outer`. The vertex shader
 * does exactly this; it is written out here so a test can hold the two together.
 */
export function arcPoint(u: number, v: number, h: number, arc: number, inner: number, outer: number, ribbon = ARC_DEFAULT.ribbon): [number, number, number] {
  const a = (u - 0.5) * arc, w = taper(u);
  const r = outer - (1 - v) * Math.max(0.001, w * (outer - inner));
  return [Math.sin(a) * r, h * w * ribbon, -Math.cos(a) * r];
}

/**
 * The unit strip every crescent is bent from: position = (u along, v across, h up the ribbon). A flat
 * band (v 0..1, h 0) plus an upright ribbon along the outer rim (v 1, h -1..1): the flat band is
 * nearly edge-on from the chase camera behind the player, and the ribbon is what makes the stroke
 * read from there.
 */
export function buildArcStrip(segments = 28): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    pos.push(u, 0, 0, u, 1, 0);
    uv.push(u, 0, u, 1);
    if (i < segments) {
      const k = i * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const base = pos.length / 3;
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    pos.push(u, 1, -1, u, 1, 0, u, 1, 1);
    uv.push(u, 0, u, 1, u, 0);
    if (i < segments) {
      const k = base + i * 3;
      idx.push(k, k + 1, k + 3, k + 1, k + 4, k + 3, k + 1, k + 2, k + 4, k + 2, k + 5, k + 4);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  // (The strip is bent in the shader: the sphere is the bent crescent's, not the strip's.)
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.05);
  return geo;
}

const VERT = /* glsl */ `
uniform float uArc;    // radians the stroke covers
uniform vec2 uBand;    // inner and outer radius
uniform float uRibbon; // half height of the rim's upright ribbon
varying vec2 vUv;
void main() {
  vUv = uv;
  float a = (position.x - 0.5) * uArc;
  float w = pow(sin(3.14159265 * position.x), 0.7);
  float r = uBand.y - (1.0 - position.y) * max(0.001, w * (uBand.y - uBand.x));
  vec3 p = vec3(sin(a) * r, position.z * w * uRibbon, -cos(a) * r);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uProgress; // 0..1 over the stroke
uniform float uDir;      // +1 / -1 sweep direction
uniform float uOpacity;
varying vec2 vUv;
void main() {
  float u = uDir > 0.0 ? vUv.x : 1.0 - vUv.x;
  float v = vUv.y;
  // Bright head racing along the arc with a fading tail behind it.
  float head = uProgress * 1.7;
  float sweep = (1.0 - smoothstep(head - 0.03, head + 0.03, u)) * smoothstep(head - 1.0, head, u);
  // Soft inner edge, hot line near the outer rim.
  float body = smoothstep(0.0, 0.3, v) * (0.5 + 0.5 * v * v);
  float rim = smoothstep(0.62, 0.95, v);
  float alpha = sweep * body * uOpacity;
  vec3 col = mix(uColor, vec3(1.0, 0.98, 0.92), rim * 0.75) * (1.0 + rim * 0.7);
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function makeArcMaterial(color: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: hdr(color, 1) },
      uProgress: { value: 0 },
      uDir: { value: 1 },
      uOpacity: { value: 1 },
      uArc: { value: ARC_DEFAULT.arc },
      uBand: { value: new THREE.Vector2(ARC_DEFAULT.inner, ARC_DEFAULT.outer) },
      uRibbon: { value: ARC_DEFAULT.ribbon },
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
}

const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _back = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _zAxis = new THREE.Vector3(0, 0, 1);

/** Orientation whose local -Z is `dir`, rolled around that axis. */
export function aimQuaternion(dir: THREE.Vector3, roll: number, out: THREE.Quaternion): THREE.Quaternion {
  _right.set(-dir.z, 0, dir.x); // dir x worldUp
  if (_right.lengthSq() < 1e-8) _right.set(1, 0, 0);
  _right.normalize();
  _up.crossVectors(_right, dir).normalize();
  _back.copy(dir).negate();
  _m.makeBasis(_right, _up, _back);
  out.setFromRotationMatrix(_m);
  if (roll !== 0) out.multiply(_q.setFromAxisAngle(_zAxis, roll));
  return out;
}

interface Arc {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  life: number;
  duration: number;
  opacity: number;
  /** Offset from the followed anchor (the player) so the stroke travels with them. */
  offset: THREE.Vector3;
}

export interface ArcSpawn {
  /** World-space centre of the arc's circle. */
  origin: THREE.Vector3;
  /** Unit aim direction. */
  dir: THREE.Vector3;
  roll: number;
  /** Outer radius in world units. */
  radius: number;
  color: number;
  duration: number;
  sweep: 1 | -1;
  /** Radians the stroke covers (from the class's hit cone: `coneArc`). Default: the old 132 degree crescent. */
  arc?: number;
  /** Inner and outer edge of the stroke, as fractions of `radius`. Default [0.54, 1]. */
  band?: readonly [number, number];
  /** 0..1: how strongly it is drawn (a blade that leaves its own ribbon draws a quieter crescent). */
  opacity?: number;
}

export class ArcFx {
  private readonly arcs: Arc[] = [];
  private readonly geometry = buildArcStrip();
  private next = 0;

  constructor(
    private readonly scene: THREE.Object3D,
    count = 8,
  ) {
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.geometry, makeArcMaterial(0xffffff));
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 7;
      scene.add(mesh);
      this.arcs.push({ mesh, life: 0, duration: 0.18, opacity: 1, offset: new THREE.Vector3() });
    }
  }

  /** The shared strip (for the crescent-wave mesh: its material bends it to the default crescent). */
  get crescent(): THREE.BufferGeometry {
    return this.geometry;
  }

  spawn(o: ArcSpawn, anchor: THREE.Vector3): void {
    const arc = this.arcs[this.next];
    this.next = (this.next + 1) % this.arcs.length;
    arc.life = arc.duration = Math.max(0.03, o.duration);
    arc.offset.subVectors(o.origin, anchor);
    arc.mesh.position.copy(o.origin);
    aimQuaternion(o.dir, o.roll, arc.mesh.quaternion);
    arc.mesh.scale.setScalar(o.radius);
    const u = arc.mesh.material.uniforms;
    (u.uColor.value as THREE.Color).setHex(o.color);
    u.uDir.value = o.sweep;
    u.uProgress.value = 0.12;
    arc.opacity = o.opacity ?? 1;
    u.uOpacity.value = arc.opacity;
    u.uArc.value = o.arc ?? ARC_DEFAULT.arc;
    (u.uBand.value as THREE.Vector2).set(o.band ? o.band[0] : ARC_DEFAULT.inner, o.band ? o.band[1] : ARC_DEFAULT.outer);
    arc.mesh.visible = true;
  }

  /** `anchor` = current player feet position; live arcs ride along with it. */
  update(dt: number, anchor: THREE.Vector3): void {
    for (let i = 0; i < this.arcs.length; i++) {
      const arc = this.arcs[i];
      if (arc.life <= 0) continue;
      arc.life -= dt;
      if (arc.life <= 0) {
        arc.mesh.visible = false;
        continue;
      }
      const p = 1 - arc.life / arc.duration;
      arc.mesh.position.copy(anchor).add(arc.offset);
      const u = arc.mesh.material.uniforms;
      // Start slightly into the stroke so the very first frame already shows a blade of light.
      u.uProgress.value = 0.12 + p * 0.88;
      u.uOpacity.value = (1 - p * p * p) * arc.opacity;
    }
  }

  /** How many arcs the pool holds. */
  get size(): number {
    return this.arcs.length;
  }

  clear(): void {
    for (const arc of this.arcs) {
      arc.life = 0;
      arc.mesh.visible = false;
    }
  }
}
