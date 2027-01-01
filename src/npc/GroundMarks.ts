/**
 * GroundMarks — a small pool of flat circles drawn on the ground for as long as a warning lasts:
 * a caster's rune circle growing under its feet for the whole wind-up, the crimson circle of a
 * Ground Rune burning down its fuse, where a boulder is going to land, a stomp's ripple running
 * outward. (`fx.shockwave` is a quick pulse, capped at 0.4 s: it cannot hold a warning.)
 *
 * Nothing here decides anything: a mark is a picture of a timer its owner already runs.
 */
import * as THREE from 'three';

export interface MarkSpec {
  x: number;
  /** Height of the ground it lies on. */
  y: number;
  z: number;
  radius: number;
  /** How long the warning lasts. */
  seconds: number;
  color: number;
  /**
   * 'fuse'   the full circle is drawn at once and a disc fills it as the time runs out
   * 'grow'   the whole circle grows from nothing to `radius`
   * 'ripple' a bare ring runs outward from `from` to `radius`
   */
  mode: 'fuse' | 'grow' | 'ripple';
  /** Inner radius a ripple starts from. */
  from?: number;
  /** A ripple's ring keeps this width (world units) however far it has run. */
  width?: number;
  /**
   * Draw only a sector of the circle: `arc` radians wide, centred on the way a body with this
   * `yaw` faces (`NpcBody.yaw`: 0 looks down -Z). Omit for the whole circle.
   */
  arc?: number;
  yaw?: number;
  /** Draw the turning glyph inside (a rune circle). */
  glyph?: boolean;
}

interface Mark {
  group: THREE.Group;
  ring: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  disc: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  /** This mark's own ring, rewritten as a ripple runs (so its width holds). */
  ripple: THREE.RingGeometry;
  /** Sector geometry made for this mark alone (an `arc`), freed when the mark is reused. */
  own: THREE.BufferGeometry[];
  glyph: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  glyph2: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  id: number;
  t: number;
  spec: MarkSpec;
  live: boolean;
}

const FADE = 0.12;
const SEGMENTS = 56;

/** Rewrite a one-band RingGeometry's vertices to run from `inner` to `outer`. */
function setRing(geo: THREE.RingGeometry, inner: number, outer: number): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const n = SEGMENTS + 1;
  for (let i = 0; i < n; i++) {
    const a = (i / SEGMENTS) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    pos.setXYZ(i, c * inner, s * inner, 0);
    pos.setXYZ(n + i, c * outer, s * outer, 0);
  }
  pos.needsUpdate = true;
}

function material(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
  });
}

export class GroundMarks {
  private readonly marks: Mark[] = [];
  private nextId = 1;
  private cursor = 0;
  private readonly ringGeo = new THREE.RingGeometry(0.93, 1, SEGMENTS);
  private readonly discGeo = new THREE.CircleGeometry(1, 48);
  private readonly hexGeo = new THREE.RingGeometry(0.66, 0.71, 6);
  private readonly triGeo = new THREE.RingGeometry(0.4, 0.45, 3);

  constructor(private readonly scene: THREE.Object3D, count = 10) {
    for (let i = 0; i < count; i++) {
      const group = new THREE.Group();
      group.rotation.x = -Math.PI / 2;
      group.visible = false;
      const ring = new THREE.Mesh(this.ringGeo, material());
      const disc = new THREE.Mesh(this.discGeo, material());
      const glyph = new THREE.Mesh(this.hexGeo, material());
      const glyph2 = new THREE.Mesh(this.triGeo, material());
      for (const m of [disc, ring, glyph, glyph2]) {
        m.renderOrder = 6;
        group.add(m);
      }
      scene.add(group);
      ring.frustumCulled = false; // a ripple rewrites its vertices: the bounds are not kept
      this.marks.push({
        group, ring, disc, glyph, glyph2, ripple: new THREE.RingGeometry(0.9, 1, SEGMENTS, 1), own: [],
        id: 0, t: 0, spec: { x: 0, y: 0, z: 0, radius: 1, seconds: 1, color: 0, mode: 'fuse' }, live: false,
      });
    }
  }

  /** Lay a mark. Returns its id (for `cancel`). The oldest mark is reused when the pool is full. */
  add(spec: MarkSpec): number {
    let m = this.marks.find((k) => !k.live);
    if (!m) {
      m = this.marks[this.cursor];
      this.cursor = (this.cursor + 1) % this.marks.length;
    }
    m.spec = { ...spec };
    m.id = this.nextId++;
    m.t = 0;
    m.live = true;
    m.group.position.set(spec.x, spec.y + 0.07, spec.z);
    for (const g of m.own) g.dispose();
    m.own.length = 0;
    if (spec.mode === 'ripple') {
      m.ring.geometry = m.ripple;
      m.disc.geometry = this.discGeo;
    } else if (spec.arc !== undefined && spec.arc < Math.PI * 2 - 1e-3) {
      // Flat on the ground a local angle `a` points along world (cos a, -sin a): a body's forward
      // is yaw + 90 degrees. The sector is built facing yaw 0 and the group is turned to `yaw`.
      const start = Math.PI / 2 - spec.arc / 2;
      m.ring.geometry = new THREE.RingGeometry(0.93, 1, SEGMENTS, 1, start, spec.arc);
      m.disc.geometry = new THREE.CircleGeometry(1, 48, start, spec.arc);
      m.own.push(m.ring.geometry, m.disc.geometry);
    } else {
      m.ring.geometry = this.ringGeo;
      m.disc.geometry = this.discGeo;
    }
    for (const k of [m.ring, m.disc, m.glyph, m.glyph2]) k.material.color.setHex(spec.color);
    m.group.rotation.z = spec.arc !== undefined ? spec.yaw ?? 0 : 0;
    m.disc.visible = spec.mode === 'fuse';
    m.glyph.visible = m.glyph2.visible = !!spec.glyph;
    m.group.visible = true;
    this.draw(m);
    return m.id;
  }

  /** Move a live mark with its owner (a sector follows the body that will swing through it). */
  place(id: number, x: number, y: number, z: number, yaw = 0): void {
    for (const m of this.marks) {
      if (!m.live || m.id !== id) continue;
      m.group.position.set(x, y + 0.07, z);
      if (m.spec.arc !== undefined) m.group.rotation.z = yaw;
    }
  }

  /** Take a mark away before its time (the cast was broken). */
  cancel(id: number): void {
    if (id <= 0) return;
    for (const m of this.marks) {
      if (m.live && m.id === id) {
        m.live = false;
        m.group.visible = false;
      }
    }
  }

  /** Marks showing right now (debug / tests / screenshots). */
  get live(): number {
    let n = 0;
    for (const m of this.marks) if (m.live) n++;
    return n;
  }

  update(dt: number): void {
    for (const m of this.marks) {
      if (!m.live) continue;
      m.t += dt;
      if (m.t >= m.spec.seconds + FADE) {
        m.live = false;
        m.group.visible = false;
        continue;
      }
      this.draw(m);
    }
  }

  private draw(m: Mark): void {
    const s = m.spec;
    const f = Math.min(1, m.t / Math.max(1e-3, s.seconds));
    const fade = m.t > s.seconds ? Math.max(0, 1 - (m.t - s.seconds) / FADE) : 1;
    const pulse = 0.85 + 0.15 * Math.sin(m.t * 22);
    let r = s.radius;
    if (s.mode === 'grow') r = s.radius * (0.15 + 0.85 * f);
    else if (s.mode === 'ripple') r = (s.from ?? 0) + (s.radius - (s.from ?? 0)) * f;
    if (s.mode === 'ripple') {
      const half = (s.width ?? Math.max(0.2, r * 0.07)) / 2;
      m.group.scale.setScalar(1);
      setRing(m.ripple, Math.max(0.01, r - half), r + half);
    } else m.group.scale.setScalar(Math.max(0.05, r));
    m.ring.material.opacity = (s.mode === 'ripple' ? 0.95 * (1 - 0.5 * f) : 0.9) * fade * pulse;
    if (m.disc.visible) {
      m.disc.scale.setScalar(Math.max(0.02, f));
      m.disc.material.opacity = (0.16 + 0.3 * f) * fade;
    }
    if (m.glyph.visible) {
      m.glyph.rotation.z = m.t * 1.6;
      m.glyph2.rotation.z = -m.t * 2.3;
      m.glyph.material.opacity = m.glyph2.material.opacity = 0.75 * fade;
    }
  }

  clear(): void {
    for (const m of this.marks) {
      m.live = false;
      m.group.visible = false;
    }
  }

  dispose(): void {
    for (const m of this.marks) {
      m.group.removeFromParent();
      for (const k of [m.ring, m.disc, m.glyph, m.glyph2]) k.material.dispose();
      for (const g of m.own) g.dispose();
      m.ripple.dispose();
    }
    this.marks.length = 0;
    this.ringGeo.dispose();
    this.discGeo.dispose();
    this.hexGeo.dispose();
    this.triGeo.dispose();
  }
}
