/**
 * ArcFx — pooled glowing crescent arcs (sword slashes, hammer swooshes, the qi crescent
 * wave). The crescent is a custom ring-segment geometry that tapers to points at both
 * ends; a tiny additive shader sweeps a bright head along it and fades the tail, so the
 * whole thing reads as one fast stroke in ~0.18 s.
 *
 * Local space of an arc: it lies in the XZ plane, bulging toward -Z (the aim direction),
 * +X to the right, plus a thin upright ribbon along its outer rim. `roll` tilts it around
 * the aim axis.
 */
import * as THREE from 'three';
import { hdr } from './gfx';

/** Crescent ring segment with unit outer radius. uv.x runs along the arc, uv.y inner(0) -> outer(1). */
export function buildCrescentGeometry(
  arcRadians = 2.3,
  thickness = 0.46,
  segments = 28,
  bandHeight = 0.15,
): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const a = (u - 0.5) * arcRadians;
    // Width tapers to sharp tips; the inner edge also pulls outward slightly for a moon shape.
    const w = Math.pow(Math.sin(Math.PI * u), 0.7) * thickness;
    const outer = 1;
    const inner = 1 - Math.max(0.001, w);
    const sx = Math.sin(a), cz = -Math.cos(a);
    pos.push(sx * inner, 0, cz * inner, sx * outer, 0, cz * outer);
    uv.push(u, 0, u, 1);
    if (i < segments) {
      const k = i * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  // A second, upright ribbon along the outer rim (hot centre line, soft edges). The flat
  // crescent is nearly edge-on from the chase camera behind the player; the ribbon is what
  // makes the stroke read from there.
  if (bandHeight > 0) {
    const base = pos.length / 3;
    for (let i = 0; i <= segments; i++) {
      const u = i / segments;
      const a = (u - 0.5) * arcRadians;
      const h = Math.pow(Math.sin(Math.PI * u), 0.7) * bandHeight;
      const sx = Math.sin(a), cz = -Math.cos(a);
      pos.push(sx, -h, cz, sx, 0, cz, sx, h, cz);
      uv.push(u, 0, u, 1, u, 0);
      if (i < segments) {
        const k = base + i * 3;
        idx.push(k, k + 1, k + 3, k + 1, k + 4, k + 3, k + 1, k + 2, k + 4, k + 2, k + 5, k + 4);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  return geo;
}

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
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
}

export class ArcFx {
  private readonly arcs: Arc[] = [];
  private readonly geometry = buildCrescentGeometry();
  private next = 0;

  constructor(
    private readonly scene: THREE.Object3D,
    count = 5,
  ) {
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.geometry, makeArcMaterial(0xffffff));
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 7;
      scene.add(mesh);
      this.arcs.push({ mesh, life: 0, duration: 0.18, offset: new THREE.Vector3() });
    }
  }

  /** Shared crescent geometry (for the crescent-wave mesh). */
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
    u.uOpacity.value = 1;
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
      u.uOpacity.value = 1 - p * p * p;
    }
  }

  clear(): void {
    for (const arc of this.arcs) {
      arc.life = 0;
      arc.mesh.visible = false;
    }
  }
}
