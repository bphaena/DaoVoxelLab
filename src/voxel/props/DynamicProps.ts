/**
 * Draws the loose props that are away from home (`loose.ts`): in flight, or asleep where they
 * came to rest. One InstancedMesh per kind of loose prop, so four draw calls at most, and none
 * while everything stands where it belongs. The static PropRenderer draws a prop at home; the
 * voxel system takes a prop out of that list the moment it is lifted.
 *
 * Matrices are written only for bodies whose pose changed (`loose.moved`: the awake ones, and
 * one last time as each falls asleep); the instance lists are rebuilt only when a body appears
 * or goes (`loose.version`). A frame in which nothing moved costs two comparisons.
 */
import * as THREE from 'three';
import type { LooseBody, LooseProps } from './loose';
import { propGeometry } from './renderer';
import type { MicroPropDef } from './schema';

interface Batch {
  def: MicroPropDef;
  mesh: THREE.InstancedMesh | null;
  count: number;
  dirty: boolean;
}

const UP = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);

export class DynamicProps {
  readonly group = new THREE.Group();
  private readonly batches = new Map<string, Batch>();
  /** Where each body is drawn: its batch and its instance index. */
  private readonly slots = new Map<LooseBody, { batch: Batch; index: number }>();
  private version = -1;
  private readonly m4 = new THREE.Matrix4();
  private readonly pos = new THREE.Vector3();
  private readonly quat = new THREE.Quaternion();

  /** `material`: the PropRenderer's, so a flying crate sits in the same light as one at home. */
  constructor(
    private readonly loose: LooseProps,
    private readonly material: THREE.Material,
  ) {
    this.group.name = 'loose-props';
  }

  /** InstancedMeshes that are drawn this frame (one per kind of loose prop that is away). */
  get drawCalls(): number {
    let n = 0;
    for (const b of this.batches.values()) if (b.mesh?.visible) n++;
    return n;
  }

  update(): void {
    const loose = this.loose;
    if (loose.version !== this.version) {
      this.version = loose.version;
      this.rebuild();
    } else if (loose.moved.size > 0) {
      for (const body of loose.moved) {
        const slot = this.slots.get(body);
        if (!slot) continue;
        this.write(slot.batch, slot.index, body);
        slot.batch.dirty = true;
      }
    } else return;
    loose.moved.clear();
    for (const b of this.batches.values()) {
      if (!b.dirty || !b.mesh) continue;
      b.dirty = false;
      b.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const b of this.batches.values()) b.mesh?.dispose();
    this.batches.clear();
    this.slots.clear();
    this.group.removeFromParent();
    this.group.clear();
  }

  /** A body appeared or went: give every body away from home its instance again. */
  private rebuild(): void {
    this.slots.clear();
    for (const b of this.batches.values()) b.count = 0;
    const byKind = new Map<string, LooseBody[]>();
    for (const body of this.loose.bodies.values()) {
      const list = byKind.get(body.def.id);
      if (list) list.push(body);
      else byKind.set(body.def.id, [body]);
    }
    for (const [id, bodies] of byKind) {
      let batch = this.batches.get(id);
      if (!batch) this.batches.set(id, (batch = { def: bodies[0].def, mesh: null, count: 0, dirty: false }));
      if (!batch.mesh || batch.mesh.instanceMatrix.count < bodies.length) {
        if (batch.mesh) {
          this.group.remove(batch.mesh);
          batch.mesh.dispose();
        }
        batch.mesh = new THREE.InstancedMesh(propGeometry(batch.def), this.material, Math.max(16, Math.ceil(bodies.length * 1.5)));
        batch.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        batch.mesh.castShadow = true;
        batch.mesh.receiveShadow = true;
        // They lie wherever they were thrown: one bounding sphere for the lot would be the whole town.
        batch.mesh.frustumCulled = false;
        batch.mesh.name = `loose-${batch.def.id}`;
        this.group.add(batch.mesh);
      }
      bodies.forEach((body, index) => {
        this.slots.set(body, { batch: batch!, index });
        this.write(batch!, index, body);
      });
      batch.count = bodies.length;
    }
    for (const b of this.batches.values()) {
      if (!b.mesh) continue;
      b.mesh.count = b.count;
      // An empty batch would still be a draw call in each pass.
      b.mesh.visible = b.count > 0;
      b.dirty = b.count > 0;
    }
  }

  private write(batch: Batch, index: number, body: LooseBody): void {
    this.pos.set(body.pos.x, body.pos.y, body.pos.z);
    this.quat.setFromAxisAngle(UP, -body.yaw);
    batch.mesh!.setMatrixAt(index, this.m4.compose(this.pos, this.quat, ONE));
  }
}
