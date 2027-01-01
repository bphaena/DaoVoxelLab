/**
 * three.js side of the trim pack. Geometry and material are the entity pack's own, as for the doors,
 * so trim takes the same daylight, night tint, lantern light and glow, and copies share their buffers.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createEntityMaterial } from '../entities/material';
import { WornItem, boneGeometry } from '../entities/rig';
import type { PoseFrame } from '../entities/pose';
import { getTrim, type TrimChoice } from './catalog';
import { attachToWall, type Facing, type Point, type WallMount } from './placement';
import type { TrimPiece } from './schema';

let shared: THREE.Material | null = null;

export interface TrimOptions {
  /** Default: one material shared by all trim, which follows the world once the voxel system is up. */
  material?: THREE.Material;
  /** One mesh, one draw call, no sway: for trim far from the view or on a street full of it. */
  still?: boolean;
}

const stillCache = new WeakMap<TrimPiece, THREE.BufferGeometry>();
/** The whole piece at rest as one geometry, shared by every still copy: do not dispose it. */
export function trimGeometry(piece: TrimPiece): THREE.BufferGeometry {
  let geo = stillCache.get(piece);
  if (!geo) {
    const nodes = new Map<string, THREE.Object3D>(), parts: THREE.BufferGeometry[] = [];
    for (const b of piece.bones) {
      const node = new THREE.Object3D();
      node.position.set(...b.at);
      node.rotation.set(...(b.rest ?? [0, 0, 0]));
      if (b.parent !== undefined) nodes.get(b.parent)!.add(node);
      nodes.set(b.id, node);
      node.updateWorldMatrix(true, false);
      const own = boneGeometry(b);
      if (own) parts.push(own.clone().applyMatrix4(node.matrixWorld));
    }
    geo = mergeGeometries(parts);
    geo.name = `trim-${piece.key}`;
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    stillCache.set(piece, geo);
  }
  return geo;
}

/** One mounted piece. `root` is the bottom middle of its span on the wall's surface; the front faces +Z. */
export class TrimRig {
  readonly root = new THREE.Group();
  readonly nodes: readonly THREE.Object3D[];
  /** Where it was last mounted. */
  mount: WallMount | null = null;
  private readonly item: WornItem | null;

  constructor(readonly piece: TrimPiece, options: TrimOptions = {}) {
    const material = options.material ?? (shared ??= createEntityMaterial());
    this.root.name = `trim:${piece.key}`;
    if (options.still) {
      const mesh = new THREE.Mesh(trimGeometry(piece), material);
      mesh.castShadow = mesh.receiveShadow = true;
      this.root.add(mesh);
      this.item = null;
      this.nodes = [mesh];
    } else {
      this.item = new WornItem({ id: piece.key, name: piece.name, slot: 'hand', budget: piece.budget, pieces: [{ socket: 'handR', bones: piece.bones }] }, { handR: this.root }, material);
      this.nodes = this.item.nodes;
    }
  }

  /** Hang it on a wall: see `attachToWall`. */
  attach(wallPos: Point, facing: Facing): this {
    const m = (this.mount = attachToWall(this.piece, wallPos, facing));
    this.root.position.set(m.position.x, m.position.y, m.position.z);
    this.root.rotation.y = m.yaw;
    return this;
  }

  /** Signs, lanterns and pennants in the breeze at `time` seconds (absolute, so any order of calls agrees). */
  update(time: number): void {
    this.item?.pose(breeze(time));
  }

  get triangles(): number {
    return this.nodes.reduce((n, o) => n + ((o as THREE.Mesh).isMesh ? (o as THREE.Mesh).geometry.index!.count / 3 : 0), 0);
  }
}

/** An entity frame that is all clock. */
const breeze = (time: number): PoseFrame => ({ time, clip: 'idle', pace: 0, phase: 0, swing: 0, bend: 0, distance: 0, steer: 0, drop: 0 });

/** `buildTrim('sign_inn_gourd')`, `buildTrim('wall_scroll_banner', { tint: 'imperial_gold', accent: 0x35307e })`. */
export const buildTrim = (id: string, choice?: TrimChoice, options?: TrimOptions): TrimRig => new TrimRig(getTrim(id, choice), options);
