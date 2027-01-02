/**
 * Held models for the weapon in hand and the launcher: the art pack's sculpt when it has one, else
 * a plain box weapon per class tinted by material. Built once per item key and cached, so switching
 * weapons allocates nothing after the first use. Fists have no model.
 */
import * as THREE from 'three';
import { PACK, type HeldModel } from '../../packs/weaponDoorPack';
import { CLASS_STATS, MATERIAL_TIERS, isLauncher, parseWeapon, type WeaponClass } from './classes';

const cache = new Map<string, HeldModel | null>();

/** Blade tint per material, for the box fallback. */
const TINT = [0xb08a4a, 0xb9c2c8, 0x8fe6e0, 0x6fd8a0];
/** [blade length, blade width, grip length, resting pitch] per class, for the box fallback. */
const BOX: Record<WeaponClass, [number, number, number, number]> = {
  jian: [1.05, 0.1, 0.26, 0.5],
  twin_daggers: [0.5, 0.09, 0.2, 0.4],
  dao: [1.0, 0.16, 0.28, 0.7],
  greatsword: [1.5, 0.2, 0.5, 0.95],
  spear: [0.4, 0.1, 2.0, 1.25],
  staff: [0.02, 0.08, 2.1, 1.25],
};

function box(parent: THREE.Object3D, mat: THREE.Material, w: number, h: number, d: number, z: number): void {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.z = z;
  m.castShadow = true;
  parent.add(m);
}

/** A boxy stand-in: grip behind the fist, blade ahead of it. A pair is two of them, one per hand. */
function boxModel(key: string): HeldModel | null {
  const group = new THREE.Group();
  group.name = `held:${key}`;
  const wood = new THREE.MeshLambertMaterial({ color: 0x6b4226 });
  const w = parseWeapon(key);
  const ends = (): THREE.Object3D => new THREE.Object3D();
  let tip: THREE.Object3D | null = null, base: THREE.Object3D | null = null;
  let leftGroup: THREE.Group | null = null, leftTip: THREE.Object3D | null = null, leftBase: THREE.Object3D | null = null;
  let muzzle: THREE.Object3D | null = null;
  if (w) {
    const [blade, width, grip, aim] = BOX[w.cls];
    const tint = TINT[MATERIAL_TIERS.indexOf(w.tier)];
    const steel = new THREE.MeshLambertMaterial({ color: tint, emissive: tint, emissiveIntensity: 0.25 });
    const from = grip > 1 ? -grip * 0.75 : -0.05;
    const item = (hand: THREE.Group): [THREE.Object3D, THREE.Object3D] => {
      box(hand, wood, 0.07, 0.07, grip, grip > 1 ? -grip * 0.25 : 0.1);
      box(hand, steel, width, 0.03, blade, from - blade / 2);
      const t = ends(), b = ends();
      t.position.z = from - blade;
      b.position.z = from;
      hand.add(t, b);
      hand.rotation.x = aim;
      return [t, b];
    };
    [tip, base] = item(group);
    if (w.cls === 'twin_daggers') {
      leftGroup = new THREE.Group();
      leftGroup.name = `held:${key}:L`;
      [leftTip, leftBase] = item(leftGroup);
    }
  } else if (isLauncher(key)) {
    const dark = new THREE.MeshLambertMaterial({ color: 0x241c1c });
    const size = 0.24 + 0.05 * (Number(key.slice(-1)) - 1);
    box(group, dark, size, size, 0.95, -0.2);
    box(group, wood, 0.08, 0.2, 0.1, -0.05);
    muzzle = new THREE.Object3D();
    muzzle.position.set(0, 0, -0.7);
    group.add(muzzle);
    group.rotation.x = 0.14;
  } else return null;
  return { group, leftGroup, muzzle, tip, base, leftTip, leftBase, offhand: null, update: () => {} };
}

/** The held model for an item key, or null for fists / an unknown key. */
export function heldModel(key: string | null | undefined): HeldModel | null {
  if (!key || (!parseWeapon(key) && !isLauncher(key))) return null;
  let m = cache.get(key);
  if (m === undefined) {
    m = PACK.held(key) ?? boxModel(key);
    cache.set(key, m);
  }
  return m;
}

/** How long the weapon's class reaches (for trails when a model has no tip socket). */
export const classReach = (cls: WeaponClass): number => CLASS_STATS[cls].reach;
