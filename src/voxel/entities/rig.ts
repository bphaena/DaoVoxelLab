/**
 * three.js side of the entity pack: builds the hinged object tree, poses it, dresses it, hitches it
 * to a cart and loads the bed. One mesh per bone, all sharing cached geometry and one material.
 */
import * as THREE from 'three';
import { CARGO_BONES, CARGO_SLOTS, defaultLoad, type CargoKind } from './catalog/cargo';
import { getEntity, getWearable } from './catalog';
import { BACK_AT, HAND_AT, WAIST_Y } from './catalog/body';
import { createEntityMaterial } from './material';
import { cachedMesh } from './mesher';
import { POSE_STRIDE, poseBones, poseFrame, type PoseFrame, type PoseInput, type PoseModifiers } from './pose';
import type { BoneDef, EntityDef, SocketId, WearableDef } from './schema';

const geometryCache = new WeakMap<BoneDef, THREE.BufferGeometry>();

/** The bone's geometry, pivot at the origin. Built once, shared by every copy, never disposed. */
export function boneGeometry(bone: BoneDef): THREE.BufferGeometry | null {
  let geo = geometryCache.get(bone);
  if (geo) return geo;
  const m = cachedMesh(bone);
  if (!m) return null;
  geo = new THREE.BufferGeometry();
  geo.name = `bone-${bone.id}`;
  geo.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(m.normals, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(m.colors, 3));
  geo.setAttribute('aEmissive', new THREE.BufferAttribute(m.emissive, 1));
  geo.setAttribute('aCell', new THREE.BufferAttribute(m.cell, 3));
  geo.setIndex(new THREE.BufferAttribute(m.indices, 1));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  geometryCache.set(bone, geo);
  return geo;
}

let sharedMaterial: THREE.Material | null = null;
const fallbackMaterial = (): THREE.Material => (sharedMaterial ??= createEntityMaterial());

type Nodes = Map<string, THREE.Object3D>;

function buildBones(bones: readonly BoneDef[], root: THREE.Object3D, material: THREE.Material): THREE.Object3D[] {
  const byId: Nodes = new Map();
  return bones.map((bone) => {
    const geo = boneGeometry(bone);
    const node: THREE.Object3D = geo ? new THREE.Mesh(geo, material) : new THREE.Object3D();
    node.name = bone.id;
    node.castShadow = node.receiveShadow = geo !== null;
    const parent = bone.parent === undefined ? root : byId.get(bone.parent);
    if (!parent) throw new Error(`bone '${bone.id}' comes before its parent '${bone.parent}'`);
    if (byId.has(bone.id)) throw new Error(`duplicate bone '${bone.id}'`);
    parent.add(node);
    byId.set(bone.id, node);
    place(node, bone, ZERO, 0);
    return node;
  });
}

const ZERO = new Float32Array(POSE_STRIDE);
function place(node: THREE.Object3D, bone: BoneDef, offsets: Float32Array, o: number): void {
  const [x, y, z] = bone.at, [rx, ry, rz] = bone.rest ?? [0, 0, 0];
  node.rotation.set(rx + offsets[o], ry + offsets[o + 1], rz + offsets[o + 2]);
  node.position.set(x + offsets[o + 3], y + offsets[o + 4], z + offsets[o + 5]);
}

// ============================================================================ wearables

/** The anchors gear snaps to. Every piece needs only the sockets it names. */
export type SocketSet = Partial<Record<SocketId, THREE.Object3D>>;

/** A worn item: its bones live under the wearer's sockets. */
export class WornItem {
  private readonly parts: { bones: readonly BoneDef[]; nodes: THREE.Object3D[]; holder: THREE.Group; pose: Float32Array }[] = [];

  constructor(readonly def: WearableDef, sockets: SocketSet, material: THREE.Material = fallbackMaterial()) {
    const missing = def.pieces.find((p) => !sockets[p.socket]);
    if (missing) throw new Error(`'${def.id}' needs a '${missing.socket}' socket`);
    for (const piece of def.pieces) {
      const holder = new THREE.Group();
      holder.name = `gear:${def.id}`;
      const nodes = buildBones(piece.bones, holder, material);
      sockets[piece.socket]!.add(holder);
      this.parts.push({ bones: piece.bones, nodes, holder, pose: new Float32Array(piece.bones.length * POSE_STRIDE) });
    }
  }

  /** Cloth sway and streaming. Entities call this from applyPose; call it yourself on foreign rigs. */
  pose(frame: PoseFrame): void {
    for (const { bones, nodes, pose } of this.parts) {
      poseBones(bones, frame, undefined, pose);
      nodes.forEach((n, i) => place(n, bones[i], pose, i * POSE_STRIDE));
    }
  }

  /** The bone nodes, in definition order. */
  get nodes(): THREE.Object3D[] {
    return this.parts.flatMap((p) => p.nodes);
  }

  remove(): void {
    for (const p of this.parts) p.holder.removeFromParent();
  }
}

/** The hinges of a box-figure avatar: groups pivoted at the neck, waist, shoulders and hips. */
export interface AvatarHinges {
  /** Pivot at the neck (y = 1.45 above the feet). */
  head: THREE.Object3D;
  /** Pivot at the waist (y = 0.9). */
  waist: THREE.Object3D;
  /** Pivots at the shoulders (y = 1.38, x = -+0.3). */
  armL: THREE.Object3D;
  armR: THREE.Object3D;
  /** Pivots at the hip joints (y = 0.86). */
  legL?: THREE.Object3D;
  legR?: THREE.Object3D;
  /** The part of the body that carries the hips, origin at the feet. */
  lift: THREE.Object3D;
  /**
   * Hinge of the right-hand tool, if the avatar aims its tools: held gear then follows it. Hide the
   * avatar's own tool mesh meanwhile, not this hinge (VillagerAvatar.setTool(false) hides the hinge).
   */
  toolPivot?: THREE.Object3D;
}

/**
 * Sockets for a figure this pack did not build. The person rig here copies the pivots of
 * PlayerAvatar and VillagerAvatar, so anything wearable fits them as is.
 */
export function socketsFromHinges(h: AvatarHinges): SocketSet {
  const anchor = (parent: THREE.Object3D, at: readonly [number, number, number], name: string): THREE.Object3D => {
    const o = new THREE.Object3D();
    o.name = `socket:${name}`;
    o.position.set(...at);
    parent.add(o);
    return o;
  };
  return {
    head: h.head, torso: h.waist, armL: h.armL, armR: h.armR, legL: h.legL, legR: h.legR,
    back: anchor(h.waist, BACK_AT, 'back'),
    hips: anchor(h.lift, [0, WAIST_Y, 0], 'hips'),
    handL: anchor(h.armL, HAND_AT, 'handL'),
    handR: h.toolPivot ?? anchor(h.armR, HAND_AT, 'handR'),
  };
}

// ============================================================================ entities

export interface EntityOptions {
  material?: THREE.Material;
  /** Replaces the default gear. */
  gear?: readonly string[];
  /** Add the real point lights the definition asks for. Off by default: glowing parts glow anyway. */
  lights?: boolean;
}

export class EntityRig {
  /** Feet at the origin, facing -Z. Move and turn this; poses never touch it. */
  readonly root = new THREE.Group();
  readonly nodes: readonly THREE.Object3D[];
  readonly bones: ReadonlyMap<string, THREE.Object3D>;
  readonly sockets: ReadonlyMap<string, THREE.Object3D>;
  readonly worn = new Map<string, WornItem>();
  readonly pose: Float32Array;
  readonly mods: PoseModifiers = {};
  readonly material: THREE.Material;
  private cargo: { node: THREE.Object3D; kind: CargoKind }[] = [];

  constructor(readonly def: EntityDef, options: EntityOptions = {}) {
    this.material = options.material ?? fallbackMaterial();
    this.root.name = `entity:${def.id}`;
    const frame = new THREE.Group();
    frame.scale.setScalar(def.scale ?? 1);
    this.root.add(frame);
    this.nodes = buildBones(def.bones, frame, this.material);
    this.bones = new Map(def.bones.map((b, i) => [b.id, this.nodes[i]]));
    this.pose = new Float32Array(def.bones.length * POSE_STRIDE);
    this.sockets = new Map(def.sockets.map((s) => {
      const node = new THREE.Object3D(), parent = s.bone === undefined ? frame : this.bones.get(s.bone);
      if (!parent) throw new Error(`socket '${s.id}' hangs from unknown bone '${s.bone}'`);
      node.name = `socket:${s.id}`;
      node.position.set(...s.at);
      parent.add(node);
      return [s.id, node];
    }));
    for (const id of options.gear ?? def.gear ?? []) this.wear(id);
    if (options.lights) for (const l of def.lights ?? []) {
      const light = new THREE.PointLight(l.color, l.intensity, l.distance, 2);
      this.sockets.get(l.socket)!.add(light);
    }
  }

  /** Put on a wearable, replacing whatever was in its slot. */
  wear(id: string): WornItem {
    const def = getWearable(id);
    this.takeOff(def.slot);
    const item = new WornItem(def, Object.fromEntries(this.sockets) as SocketSet, this.material);
    this.worn.set(def.slot, item);
    this.refit();
    return item;
  }

  takeOff(slot: string): void {
    this.worn.get(slot)?.remove();
    this.worn.delete(slot);
    this.refit();
  }

  private refit(): void {
    const items = [...this.worn.values()], hidden = new Set(items.flatMap((w) => w.def.hides ?? []));
    this.def.bones.forEach((b, i) => { this.nodes[i].visible = !hidden.has(b.id); });
    this.mods.stride = items.reduce((k, w) => Math.min(k, w.def.stride ?? 1), 1);
    const grip = this.worn.get('hand')?.def.grip;
    this.mods.aimR = grip === undefined ? undefined : grip === 'upright' ? Math.PI / 2 : BLADE_AIM;
  }

  /** Load the bed of a cart. Pieces fill the slots in order; extra ones are left behind. */
  setCargo(load: readonly CargoKind[]): void {
    const bed = this.sockets.get('bed');
    if (!bed) throw new Error(`'${this.def.id}' has no cargo bed`);
    for (const c of this.cargo) c.node.removeFromParent();
    this.cargo = load.slice(0, CARGO_SLOTS.length).map((kind, i) => {
      const node = new THREE.Mesh(boneGeometry(CARGO_BONES[kind])!, this.material);
      node.name = `cargo:${kind}`;
      node.castShadow = node.receiveShadow = true;
      node.position.set(...CARGO_SLOTS[i].at);
      node.rotation.y = CARGO_SLOTS[i].yaw;
      bed.add(node);
      return { node, kind };
    });
  }

  /** Fill the bed to a share of its capacity with a mixed load. Returns what is on board. */
  fillCargo(share: number): CargoKind[] {
    const load = defaultLoad(share);
    this.setCargo(load);
    return load;
  }

  get cargoCount(): number {
    return this.cargo.length;
  }

  /** Triangles drawn right now (hidden bones excluded). */
  get triangles(): number {
    let n = 0;
    this.root.traverseVisible((o) => { if ((o as THREE.Mesh).isMesh) n += (o as THREE.Mesh).geometry.index!.count / 3; });
    return n;
  }
}

/** Resting pitch of a blade: point forward and up. */
const BLADE_AIM = 0.95;

export function buildEntity(id: string, options?: EntityOptions): EntityRig {
  return new EntityRig(getEntity(id), options);
}

/** Pose a rig at time `t` (seconds). Absolute, not incremental: any order of calls gives the same figure. */
export function applyPose(rig: EntityRig, t: number, state: PoseInput = 'idle'): PoseFrame {
  const frame = poseFrame(rig.def, t, state, rig.mods);
  poseBones(rig.def.bones, frame, rig.mods, rig.pose);
  rig.nodes.forEach((n, i) => place(n, rig.def.bones[i], rig.pose, i * POSE_STRIDE));
  for (const item of rig.worn.values()) item.pose(frame);
  return frame;
}

/**
 * Stand a draft animal between a cart's shafts: moves the animal so its harness meets the hitch and
 * turns it the way the front axle points. Call after posing the cart, every frame while driving.
 */
export function hitch(cart: EntityRig, animal: EntityRig): void {
  const at = cart.sockets.get('hitch'), harness = animal.sockets.get('harness');
  if (!at || !harness) throw new Error(`cannot hitch '${animal.def.id}' to '${cart.def.id}'`);
  cart.root.updateWorldMatrix(true, true);
  const target = at.getWorldPosition(new THREE.Vector3()), q = at.getWorldQuaternion(new THREE.Quaternion());
  const heading = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
  animal.root.rotation.set(0, Math.atan2(-heading.x, -heading.z), 0);
  // Measured from the rest height, so the animal's own bob does not drag the cart about.
  const local = restOffset(animal, 'harness').applyAxisAngle(new THREE.Vector3(0, 1, 0), animal.root.rotation.y);
  animal.root.position.set(target.x - local.x, cart.root.position.y, target.z - local.z);
}

function restOffset(rig: EntityRig, socket: string): THREE.Vector3 {
  const s = rig.def.sockets.find((d) => d.id === socket)!, out = new THREE.Vector3(...s.at);
  for (let bone = rig.def.bones.find((b) => b.id === s.bone); bone; bone = rig.def.bones.find((b) => b.id === bone!.parent)) {
    out.applyEuler(new THREE.Euler(...(bone.rest ?? [0, 0, 0]))).add(new THREE.Vector3(...bone.at));
  }
  return out.multiplyScalar(rig.def.scale ?? 1);
}
