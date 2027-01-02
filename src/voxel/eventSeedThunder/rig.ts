/** three.js side of the storm creatures: the entity pack's `EntityRig`, driven by `poseStorm`. The only file here that needs three. */
import * as THREE from 'three';
import { POSE_STRIDE } from '../entities/pose';
import { EntityRig, type EntityOptions } from '../entities/rig';
import { getStormCreature, type StormCreatureId } from './bestiary';
import { poseStorm, type HitBox, type StormDef, type StormInput, type WeakPoint } from './creature';

export class StormRig extends EntityRig {
  constructor(readonly storm: StormDef, options: Omit<EntityOptions, 'gear'> = {}) {
    super(storm, options);
  }

  /** Pose at time `t` (seconds). Absolute, not incremental: any order of calls gives the same figure. Never moves `root`. */
  act(t: number, state: StormInput): this {
    const p = poseStorm(this.storm, t, state, this.pose);
    this.nodes.forEach((node, i) => {
      const { at, rest = [0, 0, 0] } = this.storm.bones[i], o = i * POSE_STRIDE;
      node.rotation.set(rest[0] + p[o], rest[1] + p[o + 1], rest[2] + p[o + 2]);
      node.position.set(at[0] + p[o + 3], at[1] + p[o + 4], at[2] + p[o + 5]);
    });
    return this;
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
    for (const h of this.storm.hitboxes) {
      v.copy(point).applyMatrix4(this.anchor(h, m).invert());
      if (Math.abs(v.x) <= h.half[0] && Math.abs(v.y) <= h.half[1] && Math.abs(v.z) <= h.half[2]) return h;
    }
    return null;
  }
}

export const buildStormCreature = (id: StormCreatureId, options?: Omit<EntityOptions, 'gear'>): StormRig => new StormRig(getStormCreature(id), options);
