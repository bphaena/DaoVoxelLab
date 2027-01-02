/**
 * Coat panels, sash and ribbons: each hinged piece is a damped pendulum that would like to hang the
 * way it was cut, is pulled down by its weight, and is left behind by whatever it hangs from. Small,
 * deterministic and never baked into a move, so it follows through on its own after every snap.
 */
import * as THREE from 'three';
import type { ClothChain } from './body';

interface Link {
  node: THREE.Object3D;
  /** Where it hangs by its cut, in its parent's space. */
  cut: THREE.Vector3;
  /** Which way it hangs now and how fast that turns, in the scene's own space. */
  dir: THREE.Vector3;
  vel: THREE.Vector3;
  last: THREE.Vector3;
  stiff: number;
  face: THREE.Quaternion;
  over: { leg: THREE.Object3D; face: 1 | -1 } | null;
}

const DOWN = new THREE.Vector3(0, -1, 0);
const STEP = 1 / 120;
/** How hard a piece is pulled to where it should hang, and how soon it stops swinging. */
const SPRING = 150, DAMP = 13;
/** How much of its hinge's speed it is left behind by. */
const DRAG = 0.13;

export class HeroCloth {
  private readonly links: Link[] = [];
  private readonly want = new THREE.Vector3();
  private readonly at = new THREE.Vector3();
  private readonly speed = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Quaternion();
  private fresh = true;

  constructor(chains: readonly ClothChain[], bones: ReadonlyMap<string, THREE.Object3D>) {
    for (const c of chains) c.bones.forEach((id, i) => {
      const over = c.over && c.from === 'pelvis' ? { leg: bones.get(`leg${c.over.leg}`)!, face: c.over.face } : null;
      this.links.push({
        node: bones.get(id)!, cut: i === 0 ? new THREE.Vector3(...c.rest).normalize() : DOWN.clone(), dir: DOWN.clone(), vel: new THREE.Vector3(), last: new THREE.Vector3(),
        stiff: c.stiff, face: new THREE.Quaternion().setFromAxisAngle(DOWN, i === 0 ? -c.yaw : 0), over: i === 0 ? over : null,
      });
    });
  }

  /** The next update hangs everything where it belongs at once (a figure just placed or turned about). */
  reset(): void {
    this.fresh = true;
  }

  /** Advance by `dt` seconds. The skeleton above must already be posed, its world matrices up to date. */
  update(dt: number, wind: THREE.Vector3 | null = null): void {
    const settle = this.fresh, n = settle ? 1 : Math.max(1, Math.min(12, Math.round(dt / STEP))), h = Math.min(dt, 0.1) / n;
    this.fresh = false;
    for (const l of this.links) {
      const parent = l.node.parent!;
      parent.updateWorldMatrix(false, false);
      parent.getWorldQuaternion(this.p);
      this.at.copy(l.node.position).applyMatrix4(parent.matrixWorld);
      if (settle || dt <= 0) this.speed.set(0, 0, 0);
      else this.speed.copy(this.at).sub(l.last).divideScalar(dt).clampLength(0, 14);
      l.last.copy(this.at);
      this.want.copy(l.cut).applyQuaternion(this.p).multiplyScalar(0.25 + l.stiff).addScaledVector(DOWN, 1 - l.stiff).addScaledVector(this.speed, -DRAG * (1.3 - l.stiff));
      if (wind) this.want.addScaledVector(wind, 1 - l.stiff * 0.7);
      if (this.want.lengthSq() < 1e-6) this.want.copy(DOWN);
      this.want.normalize();
      if (settle) { l.dir.copy(this.want); l.vel.set(0, 0, 0); }
      else for (let i = 0; i < n; i++) {
        l.vel.addScaledVector(this.v.copy(this.want).sub(l.dir), SPRING * h).multiplyScalar(Math.exp(-DAMP * h));
        l.dir.addScaledVector(l.vel, h).normalize();
      }
      // Into the parent's space, and out of the thigh it lies on.
      this.v.copy(l.dir).applyQuaternion(this.q.copy(this.p).invert());
      if (l.over) {
        const leg = this.at.copy(DOWN).applyQuaternion(l.over.leg.quaternion), f = l.over.face;
        const reach = f * (leg.z / Math.max(0.2, -leg.y)) * 0.94 + 0.1;
        const now = (f * this.v.z) / Math.max(0.2, -this.v.y);
        if (now < reach) { this.v.y = -Math.max(0.2, -this.v.y); this.v.z = f * reach * -this.v.y; this.v.normalize(); }
      } else if (this.v.y > 0.55) { this.v.y = 0.55; this.v.normalize(); }
      l.node.quaternion.setFromUnitVectors(DOWN, this.v).multiply(l.face);
      l.node.updateMatrix();
      l.node.matrixWorld.multiplyMatrices(parent.matrixWorld, l.node.matrix);
    }
  }
}
