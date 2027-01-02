/**
 * The seam to the weapon-and-door art pack (`src/voxel/gear`). This is the ONLY file in the game
 * that imports the pack: everything else asks `PACK`, and falls back to plain boxes where a method
 * answers null. Swapping the pack for another one is a change to this file alone.
 */
import * as THREE from 'three';
import { GearRig, MAX_SWING, OPEN_SWING, SWING_TIME, buildDoor, buildGear, collisionBoxes, getDoor, heldGroup, shatterDoor, swingAngle } from '../voxel/gear';
import type { DoorAt, DoorSize, DoorStyle } from '../voxel/doors/doorways';
import type { DoorModel } from '../voxel/doors/model';

/** A weapon (or pair) or a launcher as the player's hand holds it. */
export interface HeldModel {
  /** Right-hand item (`rig.right`): mounts to the right grip. Points along -Z, pitched up by `rotation.x` alone. */
  group: THREE.Group;
  /** Left-hand item of a pair (`rig.left`), aimed the same way, or null: mounts to the left grip. */
  leftGroup: THREE.Group | null;
  /** Where rockets leave (launchers only). */
  muzzle: THREE.Object3D | null;
  /** The ends of the right blade, for trails. */
  tip: THREE.Object3D | null;
  base: THREE.Object3D | null;
  /** The ends of the left blade (`L:tip`, `L:base`), or null. */
  leftTip: THREE.Object3D | null;
  leftBase: THREE.Object3D | null;
  /** Where the off hand holds a two-handed weapon (the authored `offhand` socket), or null. */
  offhand: THREE.Object3D | null;
  /** Secondary motion (tassels, spinning cores) at `time` seconds. */
  update(time: number): void;
}

/** One double door as drawn: two leaves under `root`. */
export interface DoorFigure {
  root: THREE.Group;
  /** Stand in a doorway (lowest corner of its voxels, quarter turns). */
  place(at: DoorAt): void;
  /** Radians open, 0 .. the model's `max`. */
  setAngle(angle: number): void;
}

export interface DoorPack {
  /** How the pack's doors swing, block and break (pure). */
  model: DoorModel;
  figure(style: DoorStyle, size: DoorSize): DoorFigure;
}

export interface WeaponDoorPack {
  /** `held('jian:iron')`, `held('qi_launcher_t2')`. Null = no model: the caller builds boxes. */
  held(key: string): HeldModel | null;
  /** The doors, or null: the game then swings plain plank leaves by its built-in model. */
  doors(): DoorPack | null;
}

function held(key: string): HeldModel | null {
  let rig: GearRig;
  try {
    rig = buildGear(key);
  } catch {
    return null;
  }
  const group = heldGroup(rig);
  // A pair comes back as two items, one per hand, each aimed as the single group is.
  let leftGroup: THREE.Group | null = null;
  if (rig.left) {
    leftGroup = new THREE.Group();
    leftGroup.name = `${group.name}:L`;
    rig.left.position.set(0, 0, 0);
    leftGroup.add(rig.left);
    leftGroup.rotation.x = group.rotation.x;
  }
  for (const node of rig.nodes) {
    const mesh = node as THREE.Mesh;
    if (mesh.isMesh) mesh.castShadow = true;
  }
  return {
    group,
    leftGroup,
    muzzle: rig.sockets.get('muzzle') ?? null,
    tip: rig.sockets.get('tip') ?? null,
    base: rig.sockets.get('base') ?? null,
    leftTip: rig.sockets.get('L:tip') ?? null,
    leftBase: rig.sockets.get('L:base') ?? null,
    offhand: rig.sockets.get('offhand') ?? null,
    update: (time) => rig.update(time),
  };
}

const DOOR_MODEL: DoorModel = {
  max: MAX_SWING,
  rest: OPEN_SWING,
  time: SWING_TIME,
  swing: (t, style, from) => swingAngle(t, style, from),
  boxes: (style, size, at, angle) => collisionBoxes(getDoor(style, size), at, angle),
  shatter: (style, size, at, angle, center, seed) => shatterDoor(getDoor(style, size), at, angle, { center, seed }),
};

function doors(): DoorPack | null {
  try {
    // The pavilion door is the only one made in both sizes; the others exist for 3 x 4 doorways.
    getDoor('village_timber_door', '3x4');
    getDoor('lacquer_pavilion_door', '4x5');
  } catch {
    return null;
  }
  return {
    model: DOOR_MODEL,
    figure(style, size) {
      const rig = buildDoor(style, size);
      return {
        root: rig.root,
        place: (at) => void rig.place(at),
        setAngle: (angle) => {
          rig.angle = angle;
        },
      };
    },
  };
}

export const PACK: WeaponDoorPack = { held, doors };
