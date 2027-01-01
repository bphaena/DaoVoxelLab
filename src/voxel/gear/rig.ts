/**
 * three.js side of the gear pack. Geometry, material and sockets are the entity pack's own
 * (`boneGeometry`, `createEntityMaterial`, `WornItem`), so held gear and doors take the same daylight,
 * night tint, lantern light and glow as the people around them, and every copy shares its buffers.
 */
import * as THREE from 'three';
import { createEntityMaterial } from '../entities/material';
import { EntityRig, WornItem, boneGeometry } from '../entities/rig';
import type { PoseFrame } from '../entities/pose';
import type { WearableDef } from '../entities/schema';
import { gearWearable, getGear } from './catalog';
import { LEAF_SIDES, getDoor, type DoorDef, type DoorSize, type LeafSide } from './doors';
import type { GearDef, MaterialTier } from './schema';
import { MAX_SWING, SWING_TIME, doorOrigin, doorYaw, leafYaw, swingAngle, type DoorPlacement, type SwingStyle } from './swing';

let shared: THREE.Material | null = null;
const material = (own?: THREE.Material): THREE.Material => own ?? (shared ??= createEntityMaterial());

export interface GearOptions {
  /** Default: one material shared by all gear, which follows the world once the voxel system is up. */
  material?: THREE.Material;
  /** Add the real point light some glowing items ask for. Off by default: glowing cells glow anyway. */
  lights?: boolean;
}

/** An entity frame that is all clock: gear only sways, spins and bobs. */
const still = (time: number): PoseFrame => ({ time, clip: 'idle', pace: 0, phase: 0, swing: 0, bend: 0, distance: 0, steer: 0, drop: 0 });
const rawWearables = new WeakMap<GearDef, WearableDef>();
const upright = (def: GearDef): WearableDef => {
  let w = rawWearables.get(def);
  if (!w) rawWearables.set(def, (w = { id: def.id, name: def.name, slot: 'hand', budget: def.budget, pieces: def.parts.map((p) => ({ socket: `hand${p.hand}` as const, bones: p.bones })) }));
  return w;
};

const DOWN = new THREE.Quaternion(), SPIN = new THREE.Quaternion();

/** One weapon (or pair) in its own space: fist at the origin, business end along +Y, edge to -Z. */
export class GearRig {
  /** Right-hand item, and the left-hand one of a pair. Put each where you like; poses never move them. */
  readonly right = new THREE.Group();
  readonly left: THREE.Group | null;
  /** 'tip', 'base', 'muzzle', 'offhand', 'core' of the right-hand item; the left one's are prefixed 'L:'. */
  readonly sockets: ReadonlyMap<string, THREE.Object3D>;
  private readonly item: WornItem;
  private readonly dangles: THREE.Object3D[];

  constructor(readonly def: GearDef, options: GearOptions = {}) {
    this.right.name = `gear:${def.id}:R`;
    this.left = def.parts.length > 1 ? new THREE.Group() : null;
    if (this.left) this.left.name = `gear:${def.id}:L`;
    this.item = new WornItem(upright(def), { handR: this.right, handL: this.left ?? undefined }, material(options.material));
    const nodes = this.item.nodes, sockets = new Map<string, THREE.Object3D>();
    this.dangles = nodes.filter((n) => def.dangles.includes(n.name));
    let first = 0;
    for (const p of def.parts) {
      for (const s of p.sockets) {
        const index = s.bone === undefined ? 0 : p.bones.findIndex((b) => b.id === s.bone);
        if (index < 0) throw new Error(`socket '${s.id}' of '${def.id}' hangs from unknown bone '${s.bone}'`);
        const o = new THREE.Object3D();
        o.name = `socket:${s.id}`;
        o.position.set(...s.at);
        nodes[first + index].add(o);
        sockets.set(p.hand === 'L' ? `L:${s.id}` : s.id, o);
      }
      first += p.bones.length;
    }
    this.sockets = sockets;
    if (options.lights) for (const l of def.lights ?? []) sockets.get(l.socket)!.add(new THREE.PointLight(l.color, l.intensity, l.distance, 2));
  }

  get nodes(): THREE.Object3D[] {
    return this.item.nodes;
  }

  /** Secondary motion at `time` seconds (absolute). Tassels hang straight down however the weapon is held. */
  update(time: number): void {
    this.item.pose(still(time));
    for (const d of this.dangles) {
      SPIN.copy(d.quaternion);
      d.parent!.updateWorldMatrix(true, false);
      d.quaternion.copy(d.parent!.getWorldQuaternion(DOWN).invert()).multiply(SPIN);
    }
  }

  get triangles(): number {
    return this.nodes.reduce((n, o) => n + ((o as THREE.Mesh).isMesh ? (o as THREE.Mesh).geometry.index!.count / 3 : 0), 0);
  }
}

/** `buildGear('dao', 'spirit_steel')`, `buildGear('qi_launcher_t3')`. */
export const buildGear = (id: string, tier?: MaterialTier, options?: GearOptions): GearRig => new GearRig(getGear(id, tier), options);

/**
 * The item as one group for a figure without hand sockets, such as `HeldItems`: it hangs at the right
 * hand, points along -Z and is pitched up by `rotation.x` alone, so the swing and recoil code works on
 * it unchanged. The left item of a pair sits `handSpan` to the left.
 */
export function heldGroup(rig: GearRig, handSpan = 0.76): THREE.Group {
  const g = new THREE.Group();
  g.name = `held:${rig.def.id}`;
  for (const [item, x] of [[rig.right, 0], [rig.left, -handSpan]] as const) {
    if (!item) continue;
    item.position.set(x, 0, 0);
    item.rotation.set(-Math.PI / 2, 0, 0);
    g.add(item);
  }
  g.rotation.x = rig.def.aim;
  return g;
}

/** Arm an EntityRig through its 'hand' slot; `applyPose` then moves the weapon, `takeOff('hand')` removes it. */
export function wieldGear(rig: EntityRig, def: GearDef): WornItem {
  rig.takeOff('hand');
  delete rig.mods.aimL;
  const item = new WornItem(gearWearable(def), Object.fromEntries(rig.sockets), rig.material);
  rig.worn.set('hand', item);
  rig.mods.aimR = def.aim;
  if (def.parts.length > 1) rig.mods.aimL = def.aim;
  return item;
}

// ============================================================================ doors

/** A double door. `root` is the middle of the sill; the front faces +Z. */
export class DoorRig {
  readonly root = new THREE.Group();
  /** Hinge pivots: rotate these about Y, or let `angle` do it. */
  readonly leaves: Readonly<Record<LeafSide, THREE.Mesh>>;
  private current = 0;
  private motion: { style: SwingStyle; t: number; from: number } | null = null;

  constructor(readonly def: DoorDef, options: Pick<GearOptions, 'material'> = {}) {
    this.root.name = `door:${def.id}`;
    const leaf = (side: LeafSide): THREE.Mesh => {
      const bone = def.leaves[side], mesh = new THREE.Mesh(boneGeometry(bone)!, material(options.material));
      mesh.name = `leaf:${side}`;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.position.set(...bone.at);
      this.root.add(mesh);
      return mesh;
    };
    this.leaves = { left: leaf('left'), right: leaf('right') };
  }

  /** Stand in a doorway. */
  place(at: DoorPlacement): this {
    const o = doorOrigin(this.def, at);
    this.root.position.set(o.x, o.y, o.z);
    this.root.rotation.y = doorYaw(at);
    return this;
  }

  /** How far it is open, radians 0..MAX_SWING. Setting it stops any swing under way. */
  get angle(): number {
    return this.current;
  }
  set angle(a: number) {
    this.motion = null;
    this.turn(a);
  }

  /** Start moving from wherever it stands: `swing('open')` or `swing('shut')` for E, `swing('kick')` for a boot. */
  swing(style: SwingStyle): void {
    this.motion = { style, t: 0, from: this.current };
  }

  /** Advance the swing. Returns true while the door is moving. */
  update(dt: number): boolean {
    const m = this.motion;
    if (!m) return false;
    m.t += dt;
    this.turn(swingAngle(m.t, m.style, m.from));
    if (m.t >= SWING_TIME[m.style]) this.motion = null;
    return this.motion !== null;
  }

  private turn(a: number): void {
    this.current = Number.isFinite(a) ? Math.min(Math.max(a, 0), MAX_SWING) : 0;
    for (const side of LEAF_SIDES) this.leaves[side].rotation.y = leafYaw(side, this.current);
  }

  get triangles(): number {
    return LEAF_SIDES.reduce((n, s) => n + this.leaves[s].geometry.index!.count / 3, 0);
  }
}

export const buildDoor = (id: string, size?: DoorSize, options?: Pick<GearOptions, 'material'>): DoorRig => new DoorRig(getDoor(id, size), options);
