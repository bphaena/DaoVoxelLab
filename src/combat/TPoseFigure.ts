/**
 * TPoseFigure — a stylised blocky training master frozen in a rigid T-pose. No skeleton,
 * no animation rig: just a handful of scaled boxes (robes, hanging sleeves, sash, topknot,
 * glowing eyes). The figure stands on y = 0 and FACES LOCAL +Z, so `rotation.y =
 * atan2(dx, dz)` turns it toward a target.
 */
import * as THREE from 'three';
import { mergeParts, tintedBox, vertexGlowMaterial, vertexLitMaterial } from './gfx';

export interface FigurePalette {
  robe: number;
  robeDark: number;
  trim: number;
  skin: number;
  hair: number;
  eye: number;
  /** Long beard colour, or null for none. */
  beard: number | null;
}

export interface TPoseFigure {
  group: THREE.Group;
  /** Hand positions in the figure's local space (left = -X, right = +X). */
  handL: THREE.Vector3;
  handR: THREE.Vector3;
  /** Chest-front point in local space (charge orb anchor). */
  chest: THREE.Vector3;
  /** Head centre in local space (halo anchor). */
  head: THREE.Vector3;
  height: number;
}

/**
 * The whole figure is two draw calls: one merged, vertex-coloured, lit body (the only
 * shadow caster) and one merged unlit mesh for the glowing eyes + sash gem.
 */
export function buildTPoseFigure(pal: FigurePalette): TPoseFigure {
  const group = new THREE.Group();
  const lit: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  // Trim is painted a little brighter: it used to carry a stronger emissive than the cloth.
  const mRobe = { hex: pal.robe, mult: 1, glow: false };
  const mDark = { hex: pal.robeDark, mult: 1, glow: false };
  const mTrim = { hex: pal.trim, mult: 1.3, glow: false };
  const mSkin = { hex: pal.skin, mult: 1, glow: false };
  const mHair = { hex: pal.hair, mult: 1, glow: false };
  const mEye = { hex: pal.eye, mult: 1.56, glow: true };
  type Paint = typeof mRobe;

  const box = (mat: Paint, w: number, h: number, d: number, x: number, y: number, z: number) => {
    (mat.glow ? glow : lit).push(tintedBox(mat.hex, w, h, d, x, y, z, mat.mult));
  };

  for (const s of [-1, 1]) {
    // boots + trouser legs
    box(mHair, 0.34, 0.2, 0.44, s * 0.21, 0.1, 0.03);
    box(mDark, 0.3, 0.75, 0.32, s * 0.21, 0.55, 0);
    // shoulder mantle
    box(mDark, 0.46, 0.2, 0.6, s * 0.6, 2.2, 0);
    box(mTrim, 0.06, 0.22, 0.62, s * 0.84, 2.2, 0);
    // rigid straight-out arm, hanging xianxia sleeve cuff, hand
    box(mRobe, 0.95, 0.3, 0.36, s * 1.0, 2.02, 0);
    box(mDark, 0.36, 0.72, 0.5, s * 1.38, 1.82, 0);
    box(mTrim, 0.38, 0.08, 0.52, s * 1.38, 1.46, 0);
    box(mSkin, 0.2, 0.2, 0.22, s * 1.68, 2.02, 0);
    // eyes
    box(mEye, 0.11, 0.06, 0.04, s * 0.12, 2.66, 0.255);
  }
  // robe skirt + hem + front tabard
  box(mRobe, 0.98, 0.8, 0.58, 0, 1.0, 0);
  box(mTrim, 1.0, 0.07, 0.6, 0, 0.62, 0);
  box(mDark, 0.36, 0.95, 0.05, 0, 1.05, 0.3);
  box(mTrim, 0.4, 0.06, 0.06, 0, 0.6, 0.3);
  // torso, crossed collar, sash
  box(mRobe, 0.92, 0.85, 0.52, 0, 1.8, 0);
  box(mDark, 0.22, 0.7, 0.05, 0, 1.86, 0.27);
  box(mTrim, 0.07, 0.7, 0.06, -0.13, 1.86, 0.275);
  box(mTrim, 0.07, 0.7, 0.06, 0.13, 1.86, 0.275);
  box(mTrim, 0.98, 0.14, 0.6, 0, 1.4, 0);
  box(mEye, 0.14, 0.14, 0.04, 0, 1.4, 0.31);
  // neck, head, hair, topknot + pin
  box(mSkin, 0.22, 0.14, 0.22, 0, 2.3, 0);
  box(mSkin, 0.5, 0.52, 0.5, 0, 2.62, 0);
  box(mHair, 0.56, 0.16, 0.56, 0, 2.92, -0.01);
  box(mHair, 0.56, 0.5, 0.14, 0, 2.66, -0.25);
  box(mHair, 0.08, 0.36, 0.4, -0.27, 2.72, -0.06);
  box(mHair, 0.08, 0.36, 0.4, 0.27, 2.72, -0.06);
  box(mHair, 0.2, 0.22, 0.2, 0, 3.1, -0.04);
  box(mTrim, 0.52, 0.05, 0.05, 0, 3.1, -0.04);
  if (pal.beard !== null) {
    const mBeard = { hex: pal.beard, mult: 1.1, glow: false };
    box(mBeard, 0.22, 0.46, 0.07, 0, 2.2, 0.27);
    box(mBeard, 0.4, 0.07, 0.05, 0, 2.52, 0.27);
  }

  const body = new THREE.Mesh(mergeParts(lit), vertexLitMaterial(0.14));
  body.castShadow = true;
  const lights = new THREE.Mesh(mergeParts(glow), vertexGlowMaterial());
  group.add(body, lights);

  return {
    group,
    handL: new THREE.Vector3(-1.68, 2.02, 0),
    handR: new THREE.Vector3(1.68, 2.02, 0),
    chest: new THREE.Vector3(0, 1.85, 0.85),
    head: new THREE.Vector3(0, 2.62, 0),
    height: 3.2,
  };
}
