/** three.js side of the wyverns: the entity pack's `EntityRig`, driven by `poseWyvern`. The only file here that needs three. */
import * as THREE from 'three';
import { POSE_STRIDE } from '../entities/pose';
import { EntityRig, type EntityOptions } from '../entities/rig';
import { getWyvern, type WyvernId } from './bestiary';
import { hiddenBones, poseWyvern, type HitBox, type WyvernDef, type WyvernInput, type WeakPoint } from './creature';

export class WyvernRig extends EntityRig {
  constructor(readonly wyvern: WyvernDef, options: Omit<EntityOptions, 'gear'> = {}) {
    super(wyvern, options);
    this.showEffects(new Set(wyvern.effects.flatMap((e) => e.bones)));
  }

  /** Pose at time `t` (seconds). Absolute, not incremental: any order of calls gives the same figure. Never moves `root`. */
  act(t: number, state: WyvernInput): this {
    const p = poseWyvern(this.wyvern, t, state, this.pose);
    this.nodes.forEach((node, i) => {
      const { at, rest = [0, 0, 0] } = this.wyvern.bones[i], o = i * POSE_STRIDE;
      node.rotation.set(rest[0] + p[o], rest[1] + p[o + 1], rest[2] + p[o + 2]);
      node.position.set(at[0] + p[o + 3], at[1] + p[o + 4], at[2] + p[o + 5]);
    });
    this.showEffects(hiddenBones(this.wyvern, t, state));
    return this;
  }

  /** Fire is only there while it is breathed. */
  private showEffects(hidden: ReadonlySet<string>): void {
    for (const e of this.wyvern.effects) for (const id of e.bones) this.bones.get(id)!.visible = !hidden.has(id);
  }

  /** World transform of a hit volume's or weak point's centre, as the figure stands now. */
  anchor(part: HitBox | WeakPoint, out = new THREE.Matrix4()): THREE.Matrix4 {
    const bone = this.bones.get(part.bone)!;
    bone.updateWorldMatrix(true, false);
    return out.makeTranslation(...part.at).premultiply(bone.matrixWorld);
  }

  /** The first hit volume a world point lies in, or null. */
  hitAt(point: THREE.Vector3): HitBox | null {
    const v = new THREE.Vector3(), m = new THREE.Matrix4();
    for (const h of this.wyvern.hitboxes) {
      v.copy(point).applyMatrix4(this.anchor(h, m).invert());
      if (Math.abs(v.x) <= h.half[0] && Math.abs(v.y) <= h.half[1] && Math.abs(v.z) <= h.half[2]) return h;
    }
    return null;
  }
}

export const buildWyvern = (id: WyvernId, options?: Omit<EntityOptions, 'gear'>): WyvernRig => new WyvernRig(getWyvern(id), options);
