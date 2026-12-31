/**
 * The villager's body as one draw call: the limbs stitched into one geometry, the hinges as its
 * bones, and the sphere the whole figure is culled by.
 */
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { FIGURE_RADIUS, FIGURE_Y, VillagerAvatar, type AvatarPose } from '../src/npc/VillagerAvatar';
import { figureInPass, setFigurePass } from '../src/npc/avatarParts';
import { wardrobeFor } from '../src/npc/wardrobe';
import { BODY_LIMBS, dressedParts } from '../src/npc/wardrobeParts';
import { EMERALD_HOLLOW_CAST } from '../src/sim/casts/emeraldHollow';
import { REDSTONE_GORGE_CAST } from '../src/sim/casts/redstoneGorge';
import type { Action } from '../src/sim/types';

const PEOPLE = [
  ...EMERALD_HOLLOW_CAST.map((c) => ({ town: 'Emerald Hollow', name: c.name, role: c.role })),
  ...REDSTONE_GORGE_CAST.map((c) => ({ town: 'Redstone Gorge', name: c.name, role: c.role })),
];
const ACTIONS: Action[] = [
  'idle', 'walk', 'carry', 'sow', 'tend', 'harvest', 'chop', 'plant', 'mine', 'bake', 'smelt', 'forge', 'repair', 'serve', 'eat',
  'sleep', 'ko', 'inspect', 'write', 'stocktake', 'paywages', 'investigate', 'wait', 'patrol', 'court', 'jailed',
];
const camera = new THREE.PerspectiveCamera();
const pose = (walkSpeed = 0): AvatarPose => ({ x: 600.25, y: 9, z: 190.75, yaw: 0.7, walkSpeed, onGround: true });

const meshesOf = (root: THREE.Object3D): THREE.Mesh[] => {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
  });
  return out;
};
const bodyOf = (v: VillagerAvatar): THREE.SkinnedMesh => meshesOf(v.root).find((m) => (m as THREE.SkinnedMesh).isSkinnedMesh) as THREE.SkinnedMesh;

afterEach(() => setFigurePass(null));

describe('the merged body geometry', () => {
  it('is the seven limbs, vertex for vertex, each on its own hinge', () => {
    for (const p of [PEOPLE[0], PEOPLE[5], PEOPLE[PEOPLE.length - 1]]) {
      const parts = dressedParts(p.role, 1, 2, wardrobeFor(p.town, p.role, p.name));
      const body = parts.body;
      const pos = body.getAttribute('position'), bone = body.getAttribute('skinIndex'), weight = body.getAttribute('skinWeight');
      let v = 0, tri = 0;
      BODY_LIMBS.forEach((name, limb) => {
        const g = parts[name];
        const lp = g.getAttribute('position');
        for (const attr of ['position', 'normal', 'color'] as const) {
          const from = g.getAttribute(attr).array, to = body.getAttribute(attr).array;
          for (let i = 0; i < from.length; i++) expect(to[v * 3 + i], `${name}.${attr}`).toBe(from[i]);
        }
        for (let i = 0; i < lp.count; i++) {
          expect(bone.getX(v + i)).toBe(limb);
          // Normalised bytes: the one bone carries the whole vertex.
          expect([weight.getX(v + i), weight.getY(v + i), weight.getZ(v + i), weight.getW(v + i)]).toEqual([1, 0, 0, 0]);
        }
        const index = g.getIndex()!.array;
        for (let i = 0; i < index.length; i++) expect(body.getIndex()!.array[tri + i]).toBe(index[i] + v);
        v += lp.count;
        tri += index.length;
      });
      expect(pos.count).toBe(v);
      expect(body.getIndex()!.count).toBe(tri);
      for (const attr of ['aEmissive', 'aCell']) expect(body.getAttribute(attr).count, attr).toBe(v);
    }
  });

  it('is built once per look and shared', () => {
    const a = new VillagerAvatar({ id: 4, name: 'A', role: 'miner', town: 'Redstone Gorge' });
    const b = new VillagerAvatar({ id: 4, name: 'B', role: 'miner', town: 'Redstone Gorge' });
    expect(bodyOf(a).geometry).toBe(bodyOf(b).geometry);
    expect(bodyOf(a).skeleton).not.toBe(bodyOf(b).skeleton);
  });
});

describe('the hinges as bones', () => {
  it('hands the shader each hinge relative to the body mesh, in limb order', () => {
    const v = new VillagerAvatar({ id: 7, name: 'Luo Gang', role: 'guard', town: 'Emerald Hollow' });
    const m = new THREE.Matrix4(), expected = new THREE.Matrix4();
    for (const action of ['chop', 'sleep', 'plant', 'walk'] as Action[]) {
      v.setAction(action);
      for (let i = 0; i < 20; i++) v.update(1 / 30, pose(action === 'walk' ? 3 : 0), camera, 10);
      v.root.updateMatrixWorld(true);
      const body = bodyOf(v), bones = body.skeleton.bones;
      body.skeleton.update();
      const h = v.hinges;
      expect(bones).toEqual([h.legL, h.legR, h.lift, h.waist, h.armL, h.armR, h.head]);
      for (let i = 0; i < bones.length; i++) {
        // mesh world * bone matrix = the hinge's world matrix: the limb is drawn where it always was
        m.fromArray(body.skeleton.boneMatrices!, i * 16).premultiply(body.matrixWorld);
        expected.copy(bones[i].matrixWorld);
        for (let k = 0; k < 16; k++) expect(m.elements[k], `${action} bone ${i} [${k}]`).toBeCloseTo(expected.elements[k], 4);
      }
      // Detached: three adds no matrix of its own around the bones.
      expect(body.bindMatrix.equals(new THREE.Matrix4())).toBe(true);
      expect(body.bindMatrixInverse.equals(new THREE.Matrix4())).toBe(true);
    }
  });

  it('frees its bone texture with the avatar', () => {
    const v = new VillagerAvatar({ id: 2, name: 'Gone', role: 'farmer' });
    const skeleton = bodyOf(v).skeleton;
    skeleton.computeBoneTexture();
    let freed = 0;
    skeleton.boneTexture!.addEventListener('dispose', () => freed++);
    v.dispose();
    expect(freed).toBe(1);
    expect(skeleton.boneTexture).toBeNull();
  });
});

describe('culling a villager as one figure', () => {
  it('every mesh of the figure asks the same question', () => {
    const v = new VillagerAvatar({ id: 9, name: 'Mason Tu', role: 'builder', town: 'Redstone Gorge' });
    v.update(1 / 60, pose(), camera, 10);
    const asked: number[][] = [];
    setFigurePass((_f, x, y, z, r) => {
      asked.push([x, y, z, r]);
      return false;
    });
    const frustum = new THREE.Frustum();
    const meshes = meshesOf(v.root);
    expect(meshes.length).toBeGreaterThanOrEqual(3);
    for (const m of meshes) expect(m.intersectsFrustum(frustum)).toBe(false);
    for (const a of asked) expect(a).toEqual([600.25, 9 + FIGURE_Y, 190.75, FIGURE_RADIUS]);
    expect(asked.length).toBe(meshes.length);
  });

  it('falls back to a plain sphere test without a voxel system', () => {
    const cam = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
    cam.position.set(0, 0, 10);
    cam.updateMatrixWorld(true);
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    expect(figureInPass(frustum, 0, 0, 0, 1)).toBe(true);
    expect(figureInPass(frustum, 0, 0, 30, 1)).toBe(false);
    expect(figureInPass(frustum, 0, 0, 11.5, 2)).toBe(true);
  });

  it('holds every villager, in every clip, with whatever they hold, inside the figure sphere', () => {
    const corner = new THREE.Vector3(), centre = new THREE.Vector3(), box = new THREE.Box3();
    let worst = 0, worstAt = '';
    const measure = (v: VillagerAvatar, what: string): void => {
      v.root.updateMatrixWorld(true);
      centre.copy(v.root.position);
      centre.y += FIGURE_Y;
      const check = (geo: THREE.BufferGeometry, matrix: THREE.Matrix4, first: number, count: number): void => {
        const pos = geo.getAttribute('position');
        box.makeEmpty();
        for (let i = first; i < first + count; i++) box.expandByPoint(corner.fromBufferAttribute(pos, i));
        if (box.isEmpty()) return;
        for (let k = 0; k < 8; k++) {
          corner.set(k & 1 ? box.max.x : box.min.x, k & 2 ? box.max.y : box.min.y, k & 4 ? box.max.z : box.min.z).applyMatrix4(matrix);
          const d = corner.distanceTo(centre);
          if (d > worst) {
            worst = d;
            worstAt = what;
          }
        }
      };
      const shown = (o: THREE.Object3D | null): boolean => !o || (o.visible && shown(o.parent));
      for (const m of meshesOf(v.root)) {
        if (!shown(m)) continue;
        if ((m as THREE.SkinnedMesh).isSkinnedMesh) {
          const bones = (m as THREE.SkinnedMesh).skeleton.bones, hinge = m.geometry.getAttribute('skinIndex');
          // The limbs lie one after the other in the merged geometry.
          let first = 0;
          for (let i = 1; i <= hinge.count; i++) {
            if (i < hinge.count && hinge.getX(i) === hinge.getX(first)) continue;
            check(m.geometry, bones[hinge.getX(first)].matrixWorld, first, i - first);
            first = i;
          }
        } else check(m.geometry, m.matrixWorld, 0, m.geometry.getAttribute('position').count);
      }
    };
    PEOPLE.forEach((p, id) => {
      const v = new VillagerAvatar({ id, name: p.name, role: p.role, town: p.town });
      v.setCarry('grain');
      for (const action of ACTIONS) {
        v.setAction(action);
        // Two swings of the slowest clip, sampled through wind-up, strike and follow-through.
        for (let i = 0; i < 24; i++) {
          v.update(1 / 8, pose(action === 'walk' || action === 'carry' || action === 'patrol' ? 3.4 : 0), camera, 10);
          measure(v, `${p.town}/${p.name} ${action}`);
        }
      }
      v.setAction('patrol');
      for (const kind of ['ready', 'thrust', 'bolt'] as const) {
        for (let i = 0; i <= 4; i++) {
          v.setCombat(kind, i / 4);
          if (i === 4) v.strike();
          v.update(1 / 8, pose(), camera, 10);
          measure(v, `${p.town}/${p.name} ${kind}`);
        }
      }
      v.setCombat('none');
      v.setSeated(true);
      v.update(1 / 8, pose(), camera, 10);
      measure(v, `${p.town}/${p.name} seated`);
    });
    expect(worst, worstAt).toBeLessThan(FIGURE_RADIUS);
    // Not so loose that a figure well outside the view is still drawn (the worst is a halberd at full thrust).
    expect(worst).toBeGreaterThan(FIGURE_RADIUS * 0.85);
  }, 20_000);
});
