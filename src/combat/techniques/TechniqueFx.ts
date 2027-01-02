/**
 * What a technique looks like in the world: the light a ring leaves on the ground, the bolts a
 * narrow cone throws, and the crescent a travelling cut is drawn as. Pure visuals: nothing here
 * hits anything or touches a voxel, and everything takes its colour from the spec it is drawn for.
 */
import * as THREE from 'three';
import type { CombatKit } from '../kit';
import { aimQuaternion, makeArcMaterial } from '../ArcFx';
import type { Projectile } from '../Projectiles';
import { QI_CYAN, hdr } from '../gfx';

const CRACKS = 9;
const CRACK_SEGS = 6;
const BRANCH_SEGS = 3;
const CRACK_LIFE = 1.7;
/** A ring's ground wave: a bright band racing out to the edge of the blast along the floor. */
const WAVE_RING_LIFE = 0.42;
const FORKS = 6;
const FORK_SEGS = 7;
const FORK_LIFE = 0.22;
/** Travelling crescents drawn at once (a fan is three at most). */
const CRESCENTS = 3;

/** One flat quad (two triangles) from P to N, `w0`/`w1` half-wide along `ax`, written at vertex `k`. */
function ribbon(
  attr: THREE.BufferAttribute, k: number,
  px: number, py: number, pz: number, nx: number, ny: number, nz: number,
  ax: THREE.Vector3, w0: number, w1: number,
): void {
  const ax0 = ax.x * w0, ay0 = ax.y * w0, az0 = ax.z * w0, ax1 = ax.x * w1, ay1 = ax.y * w1, az1 = ax.z * w1;
  attr.setXYZ(k, px - ax0, py - ay0, pz - az0);
  attr.setXYZ(k + 1, px + ax0, py + ay0, pz + az0);
  attr.setXYZ(k + 2, nx + ax1, ny + ay1, nz + az1);
  attr.setXYZ(k + 3, px - ax0, py - ay0, pz - az0);
  attr.setXYZ(k + 4, nx + ax1, ny + ay1, nz + az1);
  attr.setXYZ(k + 5, nx - ax1, ny - ay1, nz - az1);
}

interface Crescent {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  p: Projectile | null;
  serial: number;
}

export class TechniqueFx {
  private readonly crescents: Crescent[] = [];
  private readonly v = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly forks: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly forkGlow: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly forkFrom = new THREE.Vector3();
  private readonly forkDir = new THREE.Vector3();
  private readonly forkSide = new THREE.Vector3();
  private readonly forkRise = new THREE.Vector3();
  private forkRange = 6;
  private forkLife = 0;
  /** Glowing cracks left on the ground by a ring (light only: no voxel is touched). */
  private readonly cracks: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly crackGlow: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly crackAxis = new THREE.Vector3();
  private crackLife = 0;
  /** Ground wave of a ring: flat rings on the floor, so the reach of the blast is plain to see. */
  private readonly slamRing: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private readonly slamRingGlow: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private slamRingLife = 0;
  private slamRingRadius = 1;

  constructor(private readonly kit: CombatKit) {
    for (let i = 0; i < CRESCENTS; i++) {
      const mesh = new THREE.Mesh(kit.arcs.crescent, makeArcMaterial(QI_CYAN));
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 7;
      mesh.material.uniforms.uProgress.value = 0.6;
      kit.ctx.scene.add(mesh);
      this.crescents.push({ mesh, p: null, serial: -1 });
    }

    // Each bolt segment is two crossed ribbons (a + in cross-section), so it has real thickness
    // from any angle: a white-hot core inside a wider sheath of the technique's colour.
    const forkMesh = (hex: number) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(FORKS * FORK_SEGS * 12 * 3), 3));
      return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
        color: hex, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
      }));
    };
    this.forks = forkMesh(0xffffff);
    this.forkGlow = forkMesh(QI_CYAN);
    const crackMesh = (hex: number) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(CRACKS * (CRACK_SEGS + BRANCH_SEGS) * 6 * 3), 3));
      return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
        color: hex, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      }));
    };
    this.cracks = crackMesh(0xffffff);
    this.crackGlow = crackMesh(QI_CYAN);
    const ringMesh = (hex: number, inner: number, opacity: number) => {
      const m = new THREE.Mesh(new THREE.RingGeometry(inner, 1, 72), new THREE.MeshBasicMaterial({
        color: hex, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      }));
      m.rotation.x = -Math.PI / 2;
      return m;
    };
    this.slamRing = ringMesh(0xffffff, 0.93, 1);
    this.slamRingGlow = ringMesh(QI_CYAN, 0.72, 0.6);
    for (const o of [this.forks, this.forkGlow, this.cracks, this.crackGlow, this.slamRing, this.slamRingGlow]) {
      o.visible = false;
      o.frustumCulled = false;
      o.renderOrder = 7;
      kit.ctx.scene.add(o);
    }
  }

  /** Top of the ground in a column near height `y` (the surface the cracks are drawn on). */
  private groundY(x: number, y: number, z: number): number {
    const world = this.kit.ctx.world;
    const y0 = Math.floor(y) + 2;
    for (let k = y0; k >= y0 - 5; k--) if (world.isSolidAt(x, k + 0.5, z) && !world.isSolidAt(x, k + 1.5, z)) return k + 1;
    return y;
  }


  /** Jagged cracks of light radiating over the ground from a slam. They follow steps and slopes. */
  private rollCracks(at: THREE.Vector3, radius: number): void {
    const core = this.cracks.geometry.getAttribute('position') as THREE.BufferAttribute;
    const glow = this.crackGlow.geometry.getAttribute('position') as THREE.BufferAttribute;
    const ax = this.crackAxis;
    const lift = 0.05;
    let k = 0;
    const seg = (px: number, py: number, pz: number, nx: number, ny: number, nz: number, w0: number, w1: number) => {
      // The ribbon lies flat: its width runs across the crack, in the ground plane.
      ax.set(-(nz - pz), 0, nx - px);
      if (ax.lengthSq() < 1e-8) ax.set(1, 0, 0);
      ax.normalize();
      ribbon(core, k, px, py, pz, nx, ny, nz, ax, 0.06 * w0, 0.06 * w1);
      ribbon(glow, k, px, py, pz, nx, ny, nz, ax, 0.26 * w0, 0.26 * w1);
      k += 6;
    };
    for (let c = 0; c < CRACKS; c++) {
      let ang = (c / CRACKS) * Math.PI * 2 + Math.random() * 0.5;
      const len = radius * (0.62 + Math.random() * 0.36);
      const step = len / CRACK_SEGS;
      let px = at.x + Math.cos(ang) * 0.5, pz = at.z + Math.sin(ang) * 0.5;
      let py = this.groundY(px, at.y, pz) + lift;
      const branchAt = 2 + Math.floor(Math.random() * 2);
      for (let s = 1; s <= CRACK_SEGS; s++) {
        ang += (Math.random() - 0.5) * 0.7;
        const nx = px + Math.cos(ang) * step, nz = pz + Math.sin(ang) * step;
        const ny = this.groundY(nx, py, nz) + lift;
        seg(px, py, pz, nx, ny, nz, 1 - 0.85 * ((s - 1) / CRACK_SEGS), 1 - 0.85 * (s / CRACK_SEGS));
        if (s === branchAt) {
          // One thinner side crack forking off.
          let ba = ang + (Math.random() < 0.5 ? -1 : 1) * (0.6 + Math.random() * 0.5);
          let bx = nx, by = ny, bz = nz;
          for (let b = 1; b <= BRANCH_SEGS; b++) {
            ba += (Math.random() - 0.5) * 0.6;
            const ex = bx + Math.cos(ba) * step * 0.8, ez = bz + Math.sin(ba) * step * 0.8;
            const ey = this.groundY(ex, by, ez) + lift;
            seg(bx, by, bz, ex, ey, ez, 0.55 * (1 - (b - 1) / BRANCH_SEGS), 0.55 * (1 - b / BRANCH_SEGS));
            bx = ex; by = ey; bz = ez;
          }
        }
        px = nx; py = ny; pz = nz;
      }
    }
    core.needsUpdate = true;
    glow.needsUpdate = true;
    this.crackLife = CRACK_LIFE;
    this.cracks.visible = this.crackGlow.visible = true;
    this.cracks.material.opacity = 1;
    this.crackGlow.material.opacity = 0.85;
  }

  /** Jagged bolts from the palm out through the cone; re-rolled every frame while they live. */
  private rollForks(): void {
    const core = this.forks.geometry.getAttribute('position') as THREE.BufferAttribute;
    const glow = this.forkGlow.geometry.getAttribute('position') as THREE.BufferAttribute;
    const a = this.forkFrom, d = this.forkDir;
    const side = this.forkSide.crossVectors(d, this.up);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    side.normalize();
    const rise = this.forkRise.crossVectors(side, d).normalize();
    let k = 0;
    for (let f = 0; f < FORKS; f++) {
      // Each fork fans out to its own point on the far rim of the cone.
      const ang = (f / FORKS) * Math.PI * 2 + Math.random() * 0.8;
      const spread = f === 0 ? 0 : 0.42 + Math.random() * 0.25;
      const len = this.forkRange * (f === 0 ? 1 : 0.6 + Math.random() * 0.4);
      const ex = Math.cos(ang) * spread * len, ey = Math.sin(ang) * spread * len * 0.6;
      let px = a.x, py = a.y, pz = a.z;
      for (let s = 1; s <= FORK_SEGS; s++) {
        const t = s / FORK_SEGS;
        const jx = s === FORK_SEGS ? 0 : (Math.random() - 0.5) * 0.9, jy = s === FORK_SEGS ? 0 : (Math.random() - 0.5) * 0.7;
        const ox = ex * t + jx, oy = ey * t + jy;
        const nx = a.x + d.x * len * t + side.x * ox + rise.x * oy;
        const ny = a.y + d.y * len * t + side.y * ox + rise.y * oy;
        const nz = a.z + d.z * len * t + side.z * ox + rise.z * oy;
        // Tapering: fat at the palm, a needle at the tip; side forks thinner than the main bolt.
        const thick = f === 0 ? 1 : 0.6;
        const w0 = thick * (1 - 0.75 * ((s - 1) / FORK_SEGS)), w1 = thick * (1 - 0.75 * t);
        for (const ax of [side, rise]) {
          ribbon(core, k, px, py, pz, nx, ny, nz, ax, 0.05 * w0, 0.05 * w1);
          ribbon(glow, k, px, py, pz, nx, ny, nz, ax, 0.17 * w0, 0.17 * w1);
          k += 6;
        }
        px = nx; py = ny; pz = nz;
      }
    }
    core.needsUpdate = true;
    glow.needsUpdate = true;
  }

  /** The light a ring leaves on the ground: cracks, and a band racing out to its rim. */
  ground(at: THREE.Vector3, radius: number, color: number): void {
    this.crackGlow.material.color.setHex(color);
    this.slamRingGlow.material.color.setHex(color);
    this.rollCracks(at, radius);
    this.slamRingRadius = radius;
    this.slamRingLife = WAVE_RING_LIFE;
    for (const o of [this.slamRing, this.slamRingGlow]) {
      o.position.set(at.x, this.groundY(at.x, at.y, at.z) + 0.06, at.z);
      o.scale.setScalar(0.6);
      o.visible = true;
    }
  }

  /** Bolts from the hand out through a narrow cone `range` long. */
  bolts(from: THREE.Vector3, dir: THREE.Vector3, range: number, color: number): void {
    this.forkGlow.material.color.setHex(color);
    this.forkFrom.copy(from);
    this.forkDir.copy(dir);
    this.forkRange = range;
    this.forkLife = FORK_LIFE;
    this.rollForks();
    this.forks.visible = this.forkGlow.visible = true;
  }

  /** Draw a travelling cut as a crescent that follows its projectile until it dies. */
  crescent(p: Projectile, dir: THREE.Vector3, scale: number, color: number): void {
    const c = this.crescents.find((k) => !k.p) ?? this.crescents[0];
    c.p = p;
    c.serial = p.serial;
    hdr(color, 1, c.mesh.material.uniforms.uColor.value as THREE.Color);
    aimQuaternion(dir, 0.12, c.mesh.quaternion);
    c.mesh.scale.setScalar(4.4 * scale);
    c.mesh.position.copy(p.position).addScaledVector(dir, -3.4 * scale);
    c.mesh.visible = true;
  }

  update(dt: number): void {
    if (this.forkLife > 0) {
      this.forkLife -= dt;
      if (this.forkLife <= 0) this.forks.visible = this.forkGlow.visible = false;
      else {
        if (dt > 0) this.rollForks();
        const k = this.forkLife / FORK_LIFE;
        this.forks.material.opacity = Math.min(1, k * 1.6);
        this.forkGlow.material.opacity = Math.min(0.75, k * 1.1);
      }
    }

    if (this.crackLife > 0) {
      this.crackLife -= dt;
      if (this.crackLife <= 0) this.cracks.visible = this.crackGlow.visible = false;
      else {
        // White-hot for a moment, then the glow lingers and dies.
        const k = this.crackLife / CRACK_LIFE;
        this.cracks.material.opacity = Math.min(1, k * k * 2.2);
        this.crackGlow.material.opacity = Math.min(0.85, Math.pow(k, 0.8) * 1.1);
      }
    }

    if (this.slamRingLife > 0) {
      this.slamRingLife -= dt;
      if (this.slamRingLife <= 0) this.slamRing.visible = this.slamRingGlow.visible = false;
      else {
        // Out fast, easing to a stop at the edge of the blast; bright until the last third.
        const t = 1 - this.slamRingLife / WAVE_RING_LIFE;
        const e = 1 - (1 - t) * (1 - t) * (1 - t);
        const r = 0.6 + (this.slamRingRadius - 0.6) * e;
        this.slamRing.scale.setScalar(r);
        this.slamRingGlow.scale.setScalar(r);
        const fade = Math.min(1, (1 - t) * 3);
        this.slamRing.material.opacity = fade;
        this.slamRingGlow.material.opacity = 0.6 * fade;
      }
    }

    for (const c of this.crescents) {
      const w = c.p;
      if (w && w.active && w.serial === c.serial) {
        this.v.copy(w.velocity);
        if (this.v.lengthSq() > 1e-6) this.v.normalize();
        c.mesh.position.copy(w.position).addScaledVector(this.v, (-3.4 * c.mesh.scale.x) / 4.4);
        c.mesh.material.uniforms.uOpacity.value = Math.min(1, w.life / 0.15 + 0.3);
      } else if (c.mesh.visible || c.p) {
        c.mesh.visible = false;
        c.p = null;
      }
    }
  }

  reset(): void {
    for (const c of this.crescents) {
      c.mesh.visible = false;
      c.p = null;
    }
    this.forkLife = 0;
    this.forks.visible = this.forkGlow.visible = false;
    this.crackLife = 0;
    this.cracks.visible = this.crackGlow.visible = false;
    this.slamRingLife = 0;
    this.slamRing.visible = this.slamRingGlow.visible = false;
  }
}
