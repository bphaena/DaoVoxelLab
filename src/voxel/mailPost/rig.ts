/** three.js side of the mail carriers: the entity pack's `EntityRig`, driven by `poseCarrier`. The only file here that needs three. */
import * as THREE from 'three';
import { POSE_STRIDE } from '../entities/pose';
import { EntityRig, WornItem, type EntityOptions } from '../entities/rig';
import { COURIER_BARDING } from './barding';
import { hiddenBones, poseCarrier, type CarrierDef, type CarrierInput, type HitBox } from './carrier';
import { getCarrier } from './carriers';

/** What an arrow, a hand or a hook has touched, and how far along its path (0..1). */
export interface CarrierHit {
  box: HitBox;
  at: number;
}

export class CarrierRig extends EntityRig {
  private hidden: ReadonlySet<string> = new Set();
  private empty = false;

  constructor(readonly carrier: CarrierDef, options: Omit<EntityOptions, 'gear'> = {}) {
    super(carrier, { ...options, gear: [] });
    this.act(0, Object.keys(carrier.clips)[0]);
  }

  /** False once the message has been delivered or taken: it is drawn and can be hit only while true. */
  get loaded(): boolean {
    return !this.empty;
  }
  set loaded(v: boolean) {
    this.empty = !v;
    this.bones.get(this.carrier.load)!.visible = v && !this.hidden.has(this.carrier.load);
  }

  /** Pose at time `t` (seconds). Absolute, not incremental: any order of calls gives the same figure. Never moves `root`. */
  act(t: number, state: CarrierInput): this {
    const p = poseCarrier(this.carrier, t, state, this.pose);
    this.hidden = hiddenBones(this.carrier, t, state);
    this.nodes.forEach((node, i) => {
      const { id, at, rest = [0, 0, 0] } = this.carrier.bones[i], o = i * POSE_STRIDE;
      node.rotation.set(rest[0] + p[o], rest[1] + p[o + 1], rest[2] + p[o + 2]);
      node.position.set(at[0] + p[o + 3], at[1] + p[o + 4], at[2] + p[o + 5]);
      node.visible = !this.hidden.has(id) && !(this.empty && id === this.carrier.load);
    });
    return this;
  }

  /** World transform of a volume's centre, as the figure stands now. */
  anchor(part: HitBox, out = new THREE.Matrix4()): THREE.Matrix4 {
    const bone = this.bones.get(part.bone)!;
    bone.updateWorldMatrix(true, false);
    return out.makeTranslation(...part.at).premultiply(bone.matrixWorld);
  }

  /** The volumes that can be hit now: those on bones that show. */
  get body(): readonly HitBox[] {
    return this.carrier.hitboxes.filter((h) => !this.hidden.has(h.bone) && !(this.empty && h.load));
  }

  /**
   * First volume a path from `a` to `b` enters (an arrow's flight this frame), or null. `reach` fattens every
   * box: a small bird in the air wants some forgiveness.
   */
  intercept(a: THREE.Vector3, b: THREE.Vector3, reach = 0): CarrierHit | null {
    const inverse = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Vector3();
    let best: CarrierHit | null = null;
    for (const box of this.body) {
      this.anchor(box, inverse).invert();
      p.copy(a).applyMatrix4(inverse);
      q.copy(b).applyMatrix4(inverse).sub(p);
      let enter = 0, leave = 1;
      for (let i = 0; i < 3; i++) {
        const from = p.getComponent(i), step = q.getComponent(i), h = box.half[i] + reach;
        if (Math.abs(step) < 1e-9) { if (Math.abs(from) > h) leave = -1; continue; }
        const u = (-h - from) / step, v = (h - from) / step;
        enter = Math.max(enter, Math.min(u, v));
        leave = Math.min(leave, Math.max(u, v));
      }
      if (enter <= leave && (!best || enter < best.at)) best = { box, at: enter };
    }
    return best;
  }
}

export const buildCarrier = (id: string, options?: Omit<EntityOptions, 'gear'>): CarrierRig => new CarrierRig(getCarrier(id), options);

/** Put the imperial barding on a 'courier_horse' rig in place of its saddlebags. Call `pose(frame)` on the result with what `applyPose` returns. */
export function fitBarding(horse: EntityRig): WornItem {
  const [torso, back, head] = ['body', 'neck', 'head'].map((id) => horse.bones.get(id));
  if (!torso || !back || !head) throw new Error(`'${horse.def.id}' has no back to put barding on`);
  horse.takeOff('saddle');
  return new WornItem(COURIER_BARDING, { torso, back, head }, horse.material);
}
