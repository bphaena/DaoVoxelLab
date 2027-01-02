/**
 * three.js side of the pack. A `BossRig` is an `EntityRig` (same bones, sockets, lights and shared
 * geometry) with pulsing and see-through surfaces, a choice of looks, and hit boxes on top.
 */
import * as THREE from 'three';
import { cachedMesh } from '../entities/mesher';
import { EntityRig, type EntityOptions } from '../entities/rig';
import { getBoss } from './catalog';
import { createPulseSurface } from './material';
import { PoseBuffer, evaluate, type BossPoseInput } from './pose';
import { defaultState, type BossDef, type WeakPointDef } from './schema';

export interface HitBox {
  id: string;
  /** The bone the box moves with. */
  node: THREE.Object3D;
  /** In the bone's space. */
  local: THREE.Box3;
}

export interface BossOptions extends EntityOptions {
  /** What it carries; one of `def.looks`. */
  look?: string;
}

/** Bones shrunk below this are not drawn. */
const GONE = 0.02;

export class BossRig extends EntityRig {
  declare readonly def: BossDef;
  readonly buffer: PoseBuffer;
  readonly hitBoxes: readonly HitBox[];
  /** Multiplies the light of the pulsing bones. Poses set it. */
  readonly pulse = { value: 1 };
  state = '';
  private carried = '';
  private readonly surfaces = new Map<number, THREE.Material>();
  private readonly lamps: { light: THREE.PointLight; intensity: number }[] = [];
  private spare: PoseBuffer | null = null;

  constructor(def: BossDef, options: BossOptions = {}) {
    super(def, options);
    this.root.name = `boss:${def.id}`;
    this.buffer = new PoseBuffer(def.bones);
    def.bones.forEach((bone, i) => {
      const mesh = this.nodes[i] as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (bone.pulse || bone.veil !== undefined) mesh.material = this.surface(bone.veil ?? 1);
      if (bone.effect || bone.veil !== undefined) mesh.castShadow = false;
    });
    this.hitBoxes = def.hitBoxes.map((h) => {
      const node = this.bones.get(h.bone), bone = def.bones.find((b) => b.id === h.bone), local = new THREE.Box3();
      if (!node || !bone) throw new Error(`hit box '${h.id}' hangs from unknown bone '${h.bone}'`);
      if (h.at && h.size) local.setFromCenterAndSize(new THREE.Vector3(...h.at), new THREE.Vector3(...h.size));
      else local.setFromArray(cachedMesh(bone)!.positions);
      return { id: h.id, node, local };
    });
    this.root.traverse((o) => { if (o instanceof THREE.PointLight) this.lamps.push({ light: o, intensity: o.intensity }); });
    this.look = options.look ?? def.looks[0] ?? '';
    applyPose(this, 0);
  }

  /** What it carries. Takes effect with the next pose. */
  get look(): string {
    return this.carried;
  }
  set look(look: string) {
    if (look !== '' && !this.def.looks.includes(look)) throw new Error(`'${this.def.id}' has no look '${look}'`);
    this.carried = look;
  }

  private surface(opacity: number): THREE.Material {
    let m = this.surfaces.get(opacity);
    if (!m) this.surfaces.set(opacity, (m = createPulseSurface(this.material, { pulse: this.pulse, opacity })));
    return m;
  }

  /** @internal Move the nodes to what the buffer holds. */
  commit(): void {
    const { quats, moves, scales, glow } = this.buffer;
    this.def.bones.forEach((bone, i) => {
      const node = this.nodes[i], q = i * 4, o = i * 3, [x, y, z] = bone.at;
      node.quaternion.set(quats[q], quats[q + 1], quats[q + 2], quats[q + 3]);
      node.position.set(x + moves[o], y + moves[o + 1], z + moves[o + 2]);
      node.scale.set(Math.max(GONE, scales[o]), Math.max(GONE, scales[o + 1]), Math.max(GONE, scales[o + 2]));
      node.visible = Math.max(scales[o], scales[o + 1], scales[o + 2]) > GONE && (!bone.looks || bone.looks.includes(this.carried));
    });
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

  /** The weak points that are open in the current state, as world-space spheres. */
  weakPoints(): { def: WeakPointDef; sphere: THREE.Sphere }[] {
    return this.def.weakPoints.filter((w) => !w.states || w.states.includes(this.state)).map((def) => {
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

export function buildBoss(id: string, options?: BossOptions): BossRig {
  return new BossRig(getBoss(id), options);
}

/**
 * Pose a boss at time `t` (seconds since the state began, for the timed moves). Absolute, not
 * incremental: any order of calls gives the same figure. The root is never touched: leaps and hover
 * rise above it, and travelling over the ground is the caller's business.
 */
export function applyPose(rig: BossRig, t: number, input?: BossPoseInput): void {
  evaluate(rig.def, t, input, rig.look, rig.buffer, rig.scratch);
  rig.state = input === undefined ? defaultState(rig.def) : typeof input === 'string' ? input : input.state;
  rig.commit();
}
