/**
 * TipTrail — the ribbon a blade leaves in the air. While a move's strike window is open, each frame
 * reads where the held model's `base` and `tip` sockets are and joins them to where they were: so a
 * dagger's ribbon is a hand's width, a zhanmadao's is the length of the blade, and it bends exactly
 * where the wrist turned. Two pooled strips, one per hand (the left reads the pair's own sockets):
 * at most 2 draw calls, none when nothing swings. Fists and kicks have no sockets and keep the
 * crescent.
 */
import * as THREE from 'three';
import { strikeOpen, type Move } from './anim';
import { hdr, QI_CYAN } from './gfx';
import { TRAIL_QUADS, TrailRing } from './trailRing';

/** What the trail reads each frame (`HeldItems` is one). */
export interface BladeSource {
  playing(): { move: Move; t: number } | null;
  blade(hand: 'R' | 'L', base: THREE.Vector3, tip: THREE.Vector3): boolean;
}

const VERT = /* glsl */ `
attribute float aFade;
varying float vFade;
varying float vAcross;
void main() {
  vFade = aFade;
  vAcross = uv.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
varying float vFade;
varying float vAcross;
void main() {
  // A veil near the guard, a hot line along the cutting end: the body behind it stays readable.
  float edge = vAcross * vAcross;
  float rim = smoothstep(0.8, 1.0, vAcross);
  float alpha = vFade * (0.04 + 0.5 * edge * edge + 0.4 * rim);
  vec3 col = mix(uColor, vec3(1.0, 0.98, 0.92), rim * 0.7) * (1.0 + rim * 0.8);
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

interface Strip {
  hand: 'R' | 'L';
  ring: TrailRing;
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  positions: THREE.BufferAttribute;
  fades: THREE.BufferAttribute;
}

export class TipTrail {
  private readonly strips: Strip[] = [];
  private readonly base = new THREE.Vector3();
  private readonly tip = new THREE.Vector3();
  private now = 0;

  constructor(scene: THREE.Object3D, color = QI_CYAN) {
    const material = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: hdr(color, 1) } },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const uv = new Float32Array(TRAIL_QUADS * 8), index: number[] = [];
    for (let q = 0; q < TRAIL_QUADS; q++) {
      // Corners: older base, older tip, newer base, newer tip.
      uv.set([0, 0, 0, 1, 1, 0, 1, 1], q * 8);
      const k = q * 4;
      index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
    for (const hand of ['R', 'L'] as const) {
      const geometry = new THREE.BufferGeometry();
      const positions = new THREE.BufferAttribute(new Float32Array(TRAIL_QUADS * 12), 3);
      const fades = new THREE.BufferAttribute(new Float32Array(TRAIL_QUADS * 4), 1);
      positions.setUsage(THREE.DynamicDrawUsage);
      fades.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute('position', positions);
      geometry.setAttribute('aFade', fades);
      geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geometry.setIndex(index);
      geometry.setDrawRange(0, 0);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = `tipTrail${hand}`;
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 7;
      scene.add(mesh);
      this.strips.push({ hand, ring: new TrailRing(), mesh, positions, fades });
    }
  }

  /** Once a frame, after the body has been posed. */
  update(dt: number, source: BladeSource): void {
    this.now += dt;
    const playing = source.playing();
    const open = dt > 0 && !!playing && playing.move.arms && strikeOpen(playing.move, playing.t);
    for (const s of this.strips) {
      if (open && source.blade(s.hand, this.base, this.tip)) {
        s.ring.push(this.base.x, this.base.y, this.base.z, this.tip.x, this.tip.y, this.tip.z, this.now);
      } else if (!open) s.ring.lift();
      const quads = s.ring.write(this.now, s.positions.array as Float32Array, s.fades.array as Float32Array);
      s.mesh.visible = quads > 0;
      if (quads > 0) {
        s.mesh.geometry.setDrawRange(0, quads * 6);
        s.positions.needsUpdate = true;
        s.fades.needsUpdate = true;
      }
    }
  }

  /** How many strips are being drawn this frame (0 to 2). */
  get drawn(): number {
    return this.strips.reduce((n, s) => n + (s.mesh.visible ? 1 : 0), 0);
  }

  clear(): void {
    for (const s of this.strips) {
      s.ring.clear();
      s.mesh.visible = false;
    }
  }
}
