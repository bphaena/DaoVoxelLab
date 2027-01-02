/** three.js side of the spire guardians: the entity pack's `EntityRig`, driven by `poseMob`. The only file here that needs three. */
import * as THREE from 'three';
import { POSE_STRIDE } from '../entities/pose';
import { EntityRig, type EntityOptions } from '../entities/rig';
import { getSpireMob, type SpireMobId } from './bestiary';
import { hiddenBones, liveStrikes, poseMob, type HitBox, type MobDef, type MobInput, type Strike, type WeakPoint } from './creature';

export class SpireMobRig extends EntityRig {
  private hidden: ReadonlySet<string> = new Set();

  constructor(readonly mob: MobDef, options: Omit<EntityOptions, 'gear'> = {}) {
    super(mob, options);
    this.act(0, Object.keys(mob.clips)[0]);
  }

  /** Pose at time `t` (seconds). Absolute, not incremental: any order of calls gives the same figure. Never moves `root`. */
  act(t: number, state: MobInput): this {
    const p = poseMob(this.mob, t, state, this.pose);
    this.hidden = hiddenBones(this.mob, t, state);
    this.nodes.forEach((node, i) => {
      const { id, at, rest = [0, 0, 0] } = this.mob.bones[i], o = i * POSE_STRIDE;
      node.rotation.set(rest[0] + p[o], rest[1] + p[o + 1], rest[2] + p[o + 2]);
      node.position.set(at[0] + p[o + 3], at[1] + p[o + 4], at[2] + p[o + 5]);
      node.visible = !this.hidden.has(id);
    });
    return this;
  }

  /** World transform of a volume's or weak point's centre, as the figure stands now. */
  anchor(part: HitBox | WeakPoint, out = new THREE.Matrix4()): THREE.Matrix4 {
    const bone = this.bones.get(part.bone)!;
    bone.updateWorldMatrix(true, false);
    return out.makeTranslation(...part.at).premultiply(bone.matrixWorld);
  }

  /** The body volumes that can be struck now: those on bones that show. */
  get body(): readonly HitBox[] {
    return this.mob.hitboxes.filter((h) => !this.hidden.has(h.bone));
  }

  /** The first body volume a world point lies in, or null. */
  hitAt(point: THREE.Vector3): HitBox | null {
    return this.within(this.body, point);
  }

  /** The live striking volume a world point lies in at share `k` of `clip`, or null. */
  struckBy(point: THREE.Vector3, clip: string, k: number): Strike | null {
    return this.within(liveStrikes(this.mob, clip, k), point);
  }

  private within<B extends HitBox>(boxes: readonly B[], point: THREE.Vector3): B | null {
    const v = new THREE.Vector3(), m = new THREE.Matrix4();
    return boxes.find((h) => {
      v.copy(point).applyMatrix4(this.anchor(h, m).invert());
      return Math.abs(v.x) <= h.half[0] && Math.abs(v.y) <= h.half[1] && Math.abs(v.z) <= h.half[2];
    }) ?? null;
  }
}

export const buildSpireMob = (id: SpireMobId, options?: Omit<EntityOptions, 'gear'>): SpireMobRig => new SpireMobRig(getSpireMob(id), options);
