/**
 * three.js side of the boss pack. A `BossRig` is an `EntityRig` (same bones, sockets, gear and
 * shared geometry) with pulsing and see-through surfaces, damage stages and hit boxes on top.
 */
import * as THREE from 'three';
import { cachedMesh } from '../entities/mesher';
import { POSE_STRIDE } from '../entities/pose';
import { EntityRig, type EntityOptions } from '../entities/rig';
import { getBoss } from './catalog';
import { createBossSurface } from './material';
import { PoseBuffer, evaluate, type BossPoseInput } from './pose';
import type { BossDef, WeakPointDef } from './schema';

export interface HitBox {
  id: string;
  /** The bone the box moves with. */
  node: THREE.Object3D;
  /** In the bone's space. */
  local: THREE.Box3;
}

export class BossRig extends EntityRig {
  declare readonly def: BossDef;
  readonly buffer: PoseBuffer;
  readonly hitBoxes: readonly HitBox[];
  /** Multiplies the light of the pulsing bones. Poses set it. */
  readonly pulse = { value: 1 };
  state = '';
  stage = '';
  private readonly surfaces = new Map<number, THREE.Material>();
  private readonly lamps: { light: THREE.PointLight; intensity: number }[] = [];
  private spare: PoseBuffer | null = null;

  constructor(def: BossDef, options: EntityOptions = {}) {
    super(def, options);
    this.root.name = `boss:${def.id}`;
    this.buffer = new PoseBuffer(def.bones, this.pose);
    def.bones.forEach((bone, i) => {
      const mesh = this.nodes[i] as THREE.Mesh;
      if (!mesh.isMesh || (!bone.pulse && bone.veil === undefined)) return;
      mesh.material = this.surface(bone.veil ?? 1);
      if (bone.veil !== undefined) mesh.castShadow = false;
    });
    this.hitBoxes = def.hitBoxes.map((h) => {
      const node = this.bones.get(h.bone), bone = def.bones.find((b) => b.id === h.bone), local = new THREE.Box3();
      if (!node || !bone) throw new Error(`hit box '${h.id}' hangs from unknown bone '${h.bone}'`);
      if (h.at && h.size) local.setFromCenterAndSize(new THREE.Vector3(...h.at), new THREE.Vector3(...h.size));
      else local.setFromArray(cachedMesh(bone)!.positions);
      return { id: h.id, node, local };
    });
    this.root.traverse((o) => { if (o instanceof THREE.PointLight) this.lamps.push({ light: o, intensity: o.intensity }); });
    applyPose(this, 0);
  }

  private surface(opacity: number): THREE.Material {
    let m = this.surfaces.get(opacity);
    if (!m) this.surfaces.set(opacity, (m = createBossSurface(this.material, { pulse: this.pulse, opacity })));
    return m;
  }

  /** @internal Move the nodes to what the buffer holds. */
  commit(stage: string): void {
    const { offsets, scales, glow } = this.buffer;
    this.def.bones.forEach((bone, i) => {
      const node = this.nodes[i], o = i * POSE_STRIDE, [x, y, z] = bone.at, [rx, ry, rz] = bone.rest ?? [0, 0, 0];
      node.rotation.set(rx + offsets[o], ry + offsets[o + 1], rz + offsets[o + 2]);
      node.position.set(x + offsets[o + 3], y + offsets[o + 4], z + offsets[o + 5]);
      node.scale.set(scales[i * 3], scales[i * 3 + 1], scales[i * 3 + 2]);
      if (bone.stages) node.visible = bone.stages.includes(stage);
    });
    this.stage = stage;
    this.pulse.value = glow;
    for (const l of this.lamps) l.light.intensity = l.intensity * glow;
  }

  /** @internal A second buffer for cross-fades, made the first time one is needed. */
  readonly scratch = (): PoseBuffer => (this.spare ??= new PoseBuffer(this.def.bones));

  /** World-space box around one hit box, as posed now. */
  hitBox(id: string, out = new THREE.Box3()): THREE.Box3 {
    const h = this.hitBoxes.find((b) => b.id === id);
    if (!h) throw new Error(`'${this.def.id}' has no hit box '${id}'`);
    h.node.updateWorldMatrix(true, false);
    return out.copy(h.local).applyMatrix4(h.node.matrixWorld);
  }

  /** World-space box around everything that can be hit, as posed now. */
  hitBounds(out = new THREE.Box3()): THREE.Box3 {
    const one = new THREE.Box3();
    out.makeEmpty();
    for (const h of this.hitBoxes) out.union(this.hitBox(h.id, one));
    return out;
  }

  /** The weak points that are open in the current state and stage, as world-space spheres. */
  weakPoints(): { def: WeakPointDef; sphere: THREE.Sphere }[] {
    return this.def.weakPoints
      .filter((w) => (!w.states || w.states.includes(this.state)) && (!w.stages || w.stages.includes(this.stage)))
      .map((def) => {
        const node = this.sockets.get(def.socket)!;
        node.updateWorldMatrix(true, false);
        return { def, sphere: new THREE.Sphere(node.getWorldPosition(new THREE.Vector3()), def.radius) };
      });
  }

  /** Free the surfaces this rig made. Geometry and the shared material belong to everyone. */
  dispose(): void {
    for (const m of this.surfaces.values()) m.dispose();
    this.root.removeFromParent();
  }
}

export function buildBoss(id: string, options?: EntityOptions): BossRig {
  return new BossRig(getBoss(id), options);
}

/**
 * Pose a boss at time `t` (seconds since the state began, for the timed attacks). Absolute, not
 * incremental: any order of calls gives the same figure. Airborne states hover above the root, so
 * with the root on the floor nothing dips through it.
 */
export function applyPose(rig: BossRig, t: number, input?: BossPoseInput): void {
  const stage = evaluate(rig.def, t, input, rig.buffer, rig.scratch);
  rig.state = input === undefined ? Object.keys(rig.def.states)[0] : typeof input === 'string' ? input : input.state;
  rig.commit(stage);
}
