/**
 * The seam to the weapon-and-door art pack (`src/voxel/gear`). This is the ONLY file in the game
 * that imports the pack: everything else asks `PACK`, and falls back to plain boxes where a method
 * answers null. Swapping the pack for another one is a change to this file alone.
 */
import * as THREE from 'three';
import { GearRig, buildGear, heldGroup } from '../voxel/gear';

/** A weapon (or pair) or a launcher as the player's hand holds it. */
export interface HeldModel {
  /** Hangs at the right hand, points along -Z, pitched up by `rotation.x` alone. */
  group: THREE.Group;
  /** Where rockets leave (launchers only). */
  muzzle: THREE.Object3D | null;
  /** The ends of the blade, for trails. */
  tip: THREE.Object3D | null;
  base: THREE.Object3D | null;
  /** Secondary motion (tassels, spinning cores) at `time` seconds. */
  update(time: number): void;
}

export interface WeaponDoorPack {
  /** `held('jian:iron')`, `held('qi_launcher_t2')`. Null = no model: the caller builds boxes. */
  held(key: string): HeldModel | null;
}

function held(key: string): HeldModel | null {
  let rig: GearRig;
  try {
    rig = buildGear(key);
  } catch {
    return null;
  }
  const group = heldGroup(rig);
  for (const node of rig.nodes) {
    const mesh = node as THREE.Mesh;
    if (mesh.isMesh) mesh.castShadow = true;
  }
  return {
    group,
    muzzle: rig.sockets.get('muzzle') ?? null,
    tip: rig.sockets.get('tip') ?? null,
    base: rig.sockets.get('base') ?? null,
    update: (time) => rig.update(time),
  };
}

export const PACK: WeaponDoorPack = { held };
