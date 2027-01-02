/**
 * three.js side of the mounts: the entity pack's `EntityRig`, flown by `poseMount` instead of the walk
 * cycle, and a helper that seats any person rig on one.
 */
import * as THREE from 'three';
import { createEntityMaterial, type EntityUniforms } from '../entities/material';
import { POSE_STRIDE } from '../entities/pose';
import { EntityRig, applyPose, type EntityOptions } from '../entities/rig';
import { getMount } from './catalog';
import { mountScale, poseMount, riderPose, type MountPoseInput } from './pose';
import type { MountDef } from './schema';

/** The entity material, see-through: for the foot aura. Share one per scene. */
export function createAuraMaterial(uniforms?: EntityUniforms): THREE.MeshLambertMaterial {
  const mat = createEntityMaterial(uniforms);
  mat.name = 'dao-aura';
  mat.transparent = true;
  // Depth is still written: petals hide what lies inside the flower, so it reads as ice and not as a tangle.
  mat.opacity = 0.68;
  return mat;
}
let sharedAura: THREE.Material | null = null;

export class MountRig extends EntityRig {
  private rider: EntityRig | null = null;

  constructor(readonly mount: MountDef, options: Omit<EntityOptions, 'gear'> = {}) {
    super(mount, { ...options, material: options.material ?? (mount.translucent ? (sharedAura ??= createAuraMaterial()) : undefined) });
    // Light does not stop at a see-through petal.
    if (mount.translucent) for (const n of this.nodes) n.castShadow = false;
  }

  /** Put a person rig on the mount (null takes the rider off). The next `fly` poses both. */
  seat(rider: EntityRig | null): this {
    this.rider?.root.removeFromParent();
    this.rider = rider;
    if (rider) this.sockets.get('mountSeat')!.add(rider.root);
    return this;
  }

  /** Pose mount and rider at time `t` (seconds). Absolute, not incremental; never moves `root`. */
  fly(t: number, state: MountPoseInput = 'hover'): this {
    poseMount(this.mount, t, state, this.pose);
    this.nodes.forEach((node, i) => {
      const { at, rest = [0, 0, 0] } = this.mount.bones[i], o = i * POSE_STRIDE, p = this.pose;
      node.rotation.set(rest[0] + p[o], rest[1] + p[o + 1], rest[2] + p[o + 2]);
      node.position.set(at[0] + p[o + 3], at[1] + p[o + 4], at[2] + p[o + 5]);
    });
    this.nodes[0].scale.setScalar(mountScale(this.mount, t, state));
    if (this.rider) poseRider(this.mount, this.rider, t, state);
    return this;
  }
}

export const buildMount = (id: string, options?: Omit<EntityOptions, 'gear'>): MountRig => new MountRig(getMount(id), options);

/** Put a person rig into the posture this mount asks for. Its root is placed relative to 'mountSeat'. */
export function poseRider(def: MountDef, rider: EntityRig, t: number, state: MountPoseInput = 'hover'): void {
  applyPose(rider, t, 'idle');
  const p = riderPose(def, t, state);
  rider.root.position.set(...p.at);
  rider.root.rotation.set(0, p.yaw, 0);
  for (const joint of ['head', 'waist', 'armL', 'armR', 'legL', 'legR'] as const) rider.bones.get(joint)?.rotation.set(...p[joint]);
  // Robe panels may belong to the body or to whatever is worn over it.
  const panels = [...rider.nodes, ...[...rider.worn.values()].flatMap((w) => w.nodes)];
  for (const n of panels) if (n.name === 'skirtF' || n.name === 'skirtB') n.rotation.set(...p[n.name]);
}
