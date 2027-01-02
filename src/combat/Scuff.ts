/**
 * Scorch marks an art leaves where it struck the ground: a dark, ragged patch lying on the
 * surface that fades away. Drawn, not carved: no block is touched (block power 0).
 */
import * as THREE from 'three';

export const SCUFF = {
  /** Marks alive at once; a new one takes the oldest. */
  pool: 6,
  /** Seconds a mark stays, the last `fade` of them spent fading. */
  life: 9,
  fade: 3,
  /** The scene is lit well past white and tone-mapped after, so soot has to be near opaque to read. */
  opacity: 0.9,
} as const;

/** How dark a mark `age` seconds old is (0..`SCUFF.opacity`). */
export function scuffOpacity(age: number): number {
  if (!(age >= 0) || age >= SCUFF.life) return 0;
  return SCUFF.opacity * Math.min(1, (SCUFF.life - age) / SCUFF.fade);
}

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv * 2.0 - 1.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAG = /* glsl */ `
uniform float uOpacity;
uniform float uSeed;
varying vec2 vUv;
void main() {
  float r = length(vUv);
  float a = atan(vUv.y, vUv.x);
  // A ragged rim: rays of soot thrown outward from the blow.
  float edge = 0.8 + 0.07 * sin(a * 7.0 + uSeed) + 0.05 * sin(a * 13.0 - uSeed * 2.3);
  // Sooty to three fifths of the way out, then thinning to nothing at the rim.
  float alpha = uOpacity * (1.0 - smoothstep(edge * 0.6, edge, r));
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(0.07, 0.06, 0.055, alpha);
}`;

interface Mark {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  age: number;
}

export class Scuffs {
  private readonly marks: Mark[] = [];
  private readonly geo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  private cursor = 0;

  constructor(scene: THREE.Object3D) {
    for (let i = 0; i < SCUFF.pool; i++) {
      const mesh = new THREE.Mesh(this.geo, new THREE.ShaderMaterial({
        vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
        uniforms: { uOpacity: { value: 0 }, uSeed: { value: i * 1.7 } },
      }));
      mesh.name = 'scuff';
      mesh.visible = false;
      mesh.renderOrder = 2;
      scene.add(mesh);
      this.marks.push({ mesh, age: SCUFF.life });
    }
  }

  /** A mark of this radius on the ground at `at` (a point on the surface). */
  add(at: THREE.Vector3, radius: number): void {
    if (!Number.isFinite(at.x + at.y + at.z + radius) || !(radius > 0)) return;
    const m = this.marks[this.cursor];
    this.cursor = (this.cursor + 1) % this.marks.length;
    m.age = 0;
    m.mesh.position.set(at.x, at.y + 0.025, at.z);
    m.mesh.scale.set(radius, 1, radius);
    m.mesh.rotation.y = (at.x * 12.9898 + at.z * 78.233) % (Math.PI * 2);
    m.mesh.material.uniforms.uOpacity.value = SCUFF.opacity;
    m.mesh.visible = true;
  }

  update(dt: number): void {
    for (const m of this.marks) {
      if (!m.mesh.visible) continue;
      m.age += dt;
      const o = scuffOpacity(m.age);
      m.mesh.material.uniforms.uOpacity.value = o;
      if (o <= 0) m.mesh.visible = false;
    }
  }

  /** Marks on the ground right now. */
  get live(): number {
    let n = 0;
    for (const m of this.marks) if (m.mesh.visible) n++;
    return n;
  }

  clear(): void {
    for (const m of this.marks) {
      m.mesh.visible = false;
      m.age = SCUFF.life;
    }
  }
}
