/**
 * The entity & equipment pack: catalog, mesher, poses, sockets, cargo and the hitch. Headless:
 * three.js is only used for its matrices, never for a renderer.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  CARGO_BONES, CARGO_CAPACITY, CARGO_KINDS, CELL, ENTITIES, WEARABLES, WornItem, applyPose, buildEntity, cachedMesh, defaultLoad, getEntity,
  getWearable, hitch, meshBone, poseBones, poseFrame, sculptBone, socketsFromHinges, trianglesOf,
  type BoneDef, type EntityRig, type PoseInput, type WearableDef,
} from '../src/voxel/entities';

const ids = ENTITIES.map((e) => e.id), wearableIds = WEARABLES.map((w) => w.id);
const people = ENTITIES.filter((e) => e.family === 'humanoid').map((e) => e.id);
const quadrupeds = ENTITIES.filter((e) => e.family === 'quadruped').map((e) => e.id);
const PERSON_WEARABLES = WEARABLES.filter((w) => w.slot !== 'saddle').map((w) => w.id);
const CLIPS: PoseInput[] = ['idle', 'walk', 'sit', { clip: 'walk', speed: 4, distance: 123.4, steer: 0.4, seed: 3 }];

const bonesOf = (w: WearableDef): BoneDef[] => w.pieces.flatMap((p) => [...p.bones]);
const ALL_BONES: [string, BoneDef][] = [
  ...ENTITIES.flatMap((e) => e.bones.map((b): [string, BoneDef] => [`${e.id}/${b.id}`, b])),
  ...WEARABLES.flatMap((w) => bonesOf(w).map((b): [string, BoneDef] => [`${w.id}/${b.id}`, b])),
  ...CARGO_KINDS.map((k): [string, BoneDef] => [`cargo/${k}`, CARGO_BONES[k]]),
];
const MESHED = ALL_BONES.filter(([, b]) => b.sculpt);

/** Exact world bounds of what is visible (not the loose boxes of rotated boxes). */
function bounds(root: THREE.Object3D): THREE.Box3 {
  root.updateWorldMatrix(true, true);
  const box = new THREE.Box3(), v = new THREE.Vector3();
  root.traverseVisible((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const pos = mesh.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) box.expandByPoint(v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld));
  });
  return box;
}

const sizeOf = (box: THREE.Box3): THREE.Vector3 => box.getSize(new THREE.Vector3());
const worldPos = (o: THREE.Object3D): THREE.Vector3 => (o.updateWorldMatrix(true, false), o.getWorldPosition(new THREE.Vector3()));
const at = (rig: EntityRig, socket: string): THREE.Vector3 => worldPos(rig.sockets.get(socket)!);

function matrices(rig: EntityRig): number[] {
  rig.root.updateWorldMatrix(true, true);
  const out: number[] = [];
  rig.root.traverse((o) => out.push(...o.matrixWorld.elements));
  return out;
}

const firstBad = (list: ArrayLike<number>): number => Array.prototype.findIndex.call(list, (n: number) => !Number.isFinite(n));

// ============================================================================ catalog

describe('catalog', () => {
  it('has everything Phase 2 asked for', () => {
    expect(ids).toEqual(expect.arrayContaining([
      'merchant_cart', 'draft_ox', 'pack_mule', 'courier_horse',
      'bandit_marauder', 'cultist_acolyte', 'cultist_elder', 'wilderness_wolf', 'spirit_boar', 'royal_soldier', 'guard_captain',
      'cultivator',
    ]));
    expect(wearableIds).toEqual(expect.arrayContaining([
      'bamboo_douli', 'scholar_cap', 'iron_guard_helm', 'princess_crown',
      'cloth_pack', 'explorer_backpack', 'sword_scabbard', 'sect_cloak',
      'peasant_linen', 'jade_sect_robes', 'blacksmith_apron', 'magistrate_coat', 'royal_brocade',
      'curved_saber', 'ritual_staff', 'elder_staff', 'halberd', 'courier_saddlebags',
    ]));
  });

  it.each(ids)('%s: parents precede children, ids are unique, sockets and lights resolve', (id) => {
    const def = getEntity(id), seen = new Set<string>();
    for (const b of def.bones) {
      if (b.parent !== undefined) expect(seen.has(b.parent), `${b.id} -> ${b.parent}`).toBe(true);
      expect(seen.has(b.id), `duplicate ${b.id}`).toBe(false);
      seen.add(b.id);
    }
    const sockets = new Set(def.sockets.map((s) => s.id));
    expect(sockets.size).toBe(def.sockets.length);
    for (const s of def.sockets) if (s.bone !== undefined) expect(seen.has(s.bone), `socket ${s.id}`).toBe(true);
    for (const l of def.lights ?? []) expect(sockets.has(l.socket), `light on ${l.socket}`).toBe(true);
    for (const g of def.gear ?? []) expect(() => getWearable(g)).not.toThrow();
  });

  it('gear only hides bones that the person rig has', () => {
    const body = new Set(getEntity('cultivator').bones.map((b) => b.id));
    for (const id of PERSON_WEARABLES) for (const h of getWearable(id).hides ?? []) expect(body.has(h), `${id} hides ${h}`).toBe(true);
  });

  it('rejects unknown ids', () => {
    expect(() => getEntity('dragon')).toThrow(/dragon/);
    expect(() => getWearable('jetpack')).toThrow(/jetpack/);
  });

  it('keeps the data modules free of three.js, the DOM, clocks and unseeded randomness', () => {
    const raw = import.meta.glob(['../src/voxel/entities/**/*.ts', '!**/rig.ts', '!**/material.ts', '!../src/voxel/entities/index.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(raw).length).toBeGreaterThanOrEqual(11);
    for (const [file, src] of Object.entries(raw)) {
      const code = src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|\s)\/\/[^\n]*/g, '$1');
      expect(code, file).not.toMatch(/from\s+['"]three|from\s+['"][^'"]*\/(rig|material)['"]|\bdocument\b|\bwindow\s*\.|Math\.random|Date\.now|new Date|performance\./);
    }
  });
});

// ============================================================================ geometry

describe('bone meshes', () => {
  it.each(MESHED)('%s is finite, closed and faces outwards', (_name, bone) => {
    const m = cachedMesh(bone)!;
    for (const key of ['positions', 'normals', 'colors', 'emissive', 'cell'] as const) expect(firstBad(m[key]), key).toBe(-1);
    const verts = m.positions.length / 3;
    expect(verts).toBe(m.quadCount * 4);
    expect(m.indices.length).toBe(m.quadCount * 6);
    expect(m.indices.reduce((a, b) => Math.max(a, b), 0)).toBeLessThan(verts);
    expect(m.colors.every((c) => c >= 0 && c <= 1)).toBe(true);

    // Volume by the divergence theorem equals the number of filled cells only if no face is
    // missing, doubled or wound inwards.
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), cross = new THREE.Vector3();
    let volume = 0, wrong = 0;
    for (let i = 0; i < m.indices.length; i += 3) {
      a.fromArray(m.positions, m.indices[i] * 3); b.fromArray(m.positions, m.indices[i + 1] * 3); c.fromArray(m.positions, m.indices[i + 2] * 3);
      volume += a.dot(cross.crossVectors(b, c)) / 6;
      n.fromArray(m.normals, m.indices[i] * 3);
      if (!(cross.crossVectors(b.sub(a), c.sub(a)).dot(n) > 1e-9)) wrong++;
    }
    const [sx, sy, sz] = bone.scale ?? [1, 1, 1], cells = volume / (CELL ** 3 * sx * sy * sz);
    expect(wrong, 'degenerate or flipped triangles').toBe(0);
    expect(cells / sculptBone(bone)!.filled).toBeCloseTo(1, 3);
  });

  it('are identical every time they are built', () => {
    for (const [name, bone] of MESHED) expect(meshBone(bone), name).toEqual(cachedMesh(bone));
  });

  it('share one geometry between copies of an entity', () => {
    const a = buildEntity('draft_ox'), b = buildEntity('draft_ox');
    expect((a.bones.get('body') as THREE.Mesh).geometry).toBe((b.bones.get('body') as THREE.Mesh).geometry);
    expect(a.bones.get('body')).not.toBe(b.bones.get('body'));
  });
});

describe('overlapping bones', () => {
  /**
   * Two bones that show differently coloured faces in the same plane flicker as the camera moves.
   * Returns the shared area in cells for every such pair, in the rest pose. Slanted faces
   * and those seen only from below are skipped, and slivers under four cells are let through.
   */
  function flicker(rig: EntityRig): string[] {
    const rest = (nodes: readonly THREE.Object3D[], bones: readonly BoneDef[]): void => bones.forEach((b, i) => nodes[i].rotation.set(...(b.rest ?? [0, 0, 0])));
    rest(rig.nodes, rig.def.bones);
    for (const item of rig.worn.values()) rest(item.nodes, bonesOf(item.def));
    rig.root.updateWorldMatrix(true, true);
    interface Quad { bone: string; axis: number; min: number[]; max: number[]; rgb: number[] }
    const planes = new Map<string, Quad[]>(), v = new THREE.Vector3(), n = new THREE.Vector3();
    rig.root.traverseVisible((o) => {
      if (!(o as THREE.Mesh).isMesh) return;
      const { position, normal, color } = (o as THREE.Mesh).geometry.attributes;
      for (let q = 0; q < position.count; q += 4) {
        n.fromBufferAttribute(normal, q).transformDirection(o.matrixWorld);
        const axis = n.toArray().findIndex((c) => Math.abs(c) > 0.9999);
        if (axis < 0 || n.y < -0.5) continue;
        const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < 4; i++) v.fromBufferAttribute(position, q + i).applyMatrix4(o.matrixWorld).toArray().forEach((c, k) => { min[k] = Math.min(min[k], c); max[k] = Math.max(max[k], c); });
        const key = `${axis}${Math.sign(n.getComponent(axis))}:${Math.round(min[axis] * 2000)}`, quad = { bone: o.name, axis, min, max, rgb: [color.getX(q), color.getY(q), color.getZ(q)] };
        planes.set(key, [...(planes.get(key) ?? []), quad]);
      }
    });
    const shared = new Map<string, number>();
    for (const list of planes.values()) list.forEach((a, i) => list.slice(i + 1).forEach((b) => {
      if (a.bone === b.bone || a.rgb.every((c, k) => Math.abs(c - b.rgb[k]) < 0.02)) return;
      let cells = 1;
      for (let k = 0; k < 3; k++) if (k !== a.axis) cells *= Math.max(0, Math.min(a.max[k], b.max[k]) - Math.max(a.min[k], b.min[k])) / CELL;
      const pair = [a.bone, b.bone].sort().join(' x ');
      shared.set(pair, (shared.get(pair) ?? 0) + cells);
    }));
    return [...shared].filter(([, cells]) => cells > 4).map(([pair, cells]) => `${pair}: ${cells.toFixed(1)}`);
  }

  it.each(ids)('%s does not flicker', (id) => expect(flicker(buildEntity(id))).toEqual([]));

  it.each(PERSON_WEARABLES)('%s does not flicker on the cultivator', (id) => {
    const rig = buildEntity('cultivator');
    rig.wear(id);
    expect(flicker(rig)).toEqual([]);
  });
});

describe('triangle budgets', () => {
  it.each(ids)('%s', (id) => {
    const rig = buildEntity(id);
    expect(rig.triangles).toBeGreaterThan(200);
    expect(rig.triangles).toBeLessThanOrEqual(rig.def.budget);
  });

  it.each(wearableIds)('%s', (id) => {
    const def = getWearable(id), n = trianglesOf(bonesOf(def));
    expect(n).toBeGreaterThan(50);
    expect(n).toBeLessThanOrEqual(def.budget);
  });

  it('a full load adds less than another cart', () => {
    const cart = buildEntity('merchant_cart'), empty = cart.triangles;
    cart.fillCargo(1);
    expect(cart.triangles).toBeGreaterThan(empty);
    expect(cart.triangles - empty).toBeLessThan(cart.def.budget);
  });
});

// ============================================================================ size

describe('bounding boxes', () => {
  /** Body only, standing, tails and scarves included: [min, max] of width, height and length in world units. */
  const SIZES: Record<string, [number, number][]> = {
    cultivator: [[0.6, 1.1], [1.7, 2.1], [0.3, 0.7]],
    bandit_marauder: [[0.7, 1.4], [1.8, 2.3], [0.4, 1.3]],
    cultist_acolyte: [[0.7, 1.5], [1.8, 2.5], [0.5, 1.1]],
    cultist_elder: [[1, 2], [2, 3], [0.6, 1.2]],
    royal_soldier: [[0.7, 1.3], [1.9, 2.4], [0.4, 1]],
    guard_captain: [[0.8, 1.5], [1.9, 2.5], [0.4, 1.2]],
    merchant_cart: [[1.5, 2], [1.7, 2.5], [3, 4.8]],
    draft_ox: [[0.8, 1.5], [1.4, 2.2], [2, 3.2]],
    pack_mule: [[0.5, 1.25], [1.5, 2.3], [1.7, 2.8]],
    courier_horse: [[0.5, 1.1], [1.7, 2.5], [1.8, 3]],
    wilderness_wolf: [[0.35, 0.9], [0.9, 1.6], [1.6, 2.9]],
    spirit_boar: [[0.8, 1.5], [1.2, 2.2], [1.7, 2.9]],
  };

  it('covers every entity', () => expect(Object.keys(SIZES).sort()).toEqual([...ids].sort()));

  it.each(ids)('%s stands on the ground, centred, at its proper size', (id) => {
    const rig = buildEntity(id, { gear: [] });
    applyPose(rig, 0, 'idle');
    const box = bounds(rig.root), size = sizeOf(box), centre = box.getCenter(new THREE.Vector3());
    [size.x, size.y, size.z].forEach((v, i) => {
      expect(v, 'xyz'[i]).toBeGreaterThanOrEqual(SIZES[id][i][0]);
      expect(v, 'xyz'[i]).toBeLessThanOrEqual(SIZES[id][i][1]);
    });
    expect(Math.abs(box.min.y)).toBeLessThan(0.02);
    expect(Math.abs(centre.x)).toBeLessThan(0.12);
  });

  it('faces -Z: heads lead, tails trail', () => {
    for (const id of quadrupeds) {
      const rig = buildEntity(id);
      applyPose(rig, 0);
      const body = worldPos(rig.bones.get('body')!).z;
      expect(worldPos(rig.bones.get('head')!).z, id).toBeLessThan(body - 0.4);
      expect(worldPos(rig.bones.get('tail')!).z, id).toBeGreaterThan(body + 0.4);
    }
  });
});

// ============================================================================ poses

describe('poses', () => {
  it.each(ids)('%s: every clip gives finite transforms and geometry', (id) => {
    const rig = buildEntity(id);
    for (const clip of CLIPS) for (const t of [0, 0.37, 12.5, 7 * 86400]) {
      applyPose(rig, t, clip);
      expect(firstBad(rig.pose)).toBe(-1);
      expect(firstBad(matrices(rig))).toBe(-1);
    }
    const box = bounds(rig.root);
    expect([...box.min.toArray(), ...box.max.toArray()].every(Number.isFinite)).toBe(true);
  });

  it.each(ids)('%s: depends only on the time and state, not on earlier calls', (id) => {
    const a = buildEntity(id), b = buildEntity(id);
    for (const t of [9, 0.2, 5, 1.1]) applyPose(a, t, 'walk');
    applyPose(a, 3.3, 'idle');
    applyPose(a, 2.25, { clip: 'walk', distance: 4 });
    applyPose(b, 2.25, { clip: 'walk', distance: 4 });
    expect(matrices(a)).toEqual(matrices(b));
  });

  it('never moves the root, which belongs to the caller', () => {
    const rig = buildEntity('royal_soldier');
    rig.root.position.set(4, 5, 6);
    rig.root.rotation.y = 1;
    for (const clip of CLIPS) applyPose(rig, 1.5, clip);
    expect(rig.root.position.toArray()).toEqual([4, 5, 6]);
    expect(rig.root.rotation.y).toBe(1);
  });

  it.each([...people, ...quadrupeds])('%s: keeps a foot on the ground through the whole stride', (id) => {
    const rig = buildEntity(id, { gear: [] });
    const feet = rig.def.bones.flatMap((b, i) => (/^(leg|knee)/.test(b.role ?? '') ? [rig.nodes[i]] : []));
    expect(feet.length).toBe(people.includes(id) ? 2 : 4);
    for (let i = 0; i < 24; i++) {
      applyPose(rig, 0, { clip: 'walk', distance: i * 0.13 });
      const low = Math.min(...feet.map((f) => bounds(f).min.y));
      // Rigid box feet dip a toe or heel below the line of the leg by a cell or two.
      expect(low, `step ${i}`).toBeGreaterThan(-0.14);
      expect(low, `step ${i}`).toBeLessThan(0.03);
    }
  });

  it('people swing opposite legs, and each arm against its own leg', () => {
    const rig = buildEntity('cultivator');
    applyPose(rig, 0, { clip: 'walk', distance: 0.25 });
    const x = (id: string): number => rig.bones.get(id)!.rotation.x;
    expect(Math.abs(x('legL'))).toBeGreaterThan(0.2);
    expect(x('legR')).toBeCloseTo(-x('legL'), 5);
    expect(Math.sign(x('armL') - x('armR'))).toBe(-Math.sign(x('legL') - x('legR')));
  });

  it('animals walk in four beats and bend each knee once per stride', () => {
    const def = getEntity('courier_horse'), knees = new Map<string, number>(), hips = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const f = poseFrame(def, 0, { clip: 'walk', distance: i * 0.06 }), out = poseBones(def.bones, f);
      def.bones.forEach((b, k) => { if (b.role?.startsWith('knee')) knees.set(b.role, Math.min(knees.get(b.role) ?? 0, out[k * 6])); });
      if (i === 5) def.bones.forEach((b, k) => { if (b.role?.startsWith('hip')) hips.add(out[k * 6].toFixed(3)); });
    }
    expect(hips.size).toBe(4);
    expect(knees.size).toBe(4);
    for (const bend of knees.values()) expect(bend).toBeLessThan(-0.7);
  });

  it('standing still is standing: legs straight, but breathing', () => {
    const def = getEntity('guard_captain');
    const legs = def.bones.findIndex((b) => b.role === 'legL'), waist = def.bones.findIndex((b) => b.role === 'waist');
    const waists = new Set<number>();
    for (const t of [0, 0.5, 1, 1.5]) {
      const out = poseBones(def.bones, poseFrame(def, t, 'idle'));
      expect(out[legs * 6]).toBe(0);
      waists.add(out[waist * 6]);
    }
    expect(waists.size).toBe(4);
  });

  it('cart wheels roll without slipping and the front axle steers', () => {
    const cart = buildEntity('merchant_cart'), wheels = cart.def.bones.filter((b) => b.role === 'wheel');
    expect(wheels).toHaveLength(4);
    applyPose(cart, 0, { clip: 'walk', distance: 2.5, steer: 0.3 });
    for (const w of wheels) {
      const node = cart.bones.get(w.id)!;
      // Rolling towards -Z turns the top of the wheel forward: negative about +X.
      expect(node.rotation.x).toBeCloseTo(-2.5 / w.radius!, 5);
      expect(worldPos(node).y).toBeCloseTo(w.radius!, 2);
      const r = sizeOf(new THREE.Box3().setFromBufferAttribute((node as THREE.Mesh).geometry.getAttribute('position') as THREE.BufferAttribute)).y / 2;
      expect(r).toBeCloseTo(w.radius!, 2);
    }
    expect(cart.bones.get('steer')!.rotation.y).toBeCloseTo(0.3, 5);
    // Standing keeps the wheels where they stopped.
    applyPose(cart, 9, { clip: 'idle', distance: 2.5 });
    expect(cart.bones.get(wheels[0].id)!.rotation.x).toBeCloseTo(-2.5 / wheels[0].radius!, 5);
  });

  it('the elder\'s halo keeps turning', () => {
    const rig = buildEntity('cultist_elder'), halo = rig.bones.get('halo')!;
    applyPose(rig, 0);
    const a = halo.quaternion.clone();
    applyPose(rig, 1);
    expect(a.angleTo(halo.quaternion)).toBeGreaterThan(0.05);
  });
});

// ============================================================================ sockets and gear

describe('sockets and wearables', () => {
  it.each(people)('%s has the 1.8-voxel rig sockets in the right places', (id) => {
    const rig = buildEntity(id, { gear: [] }), k = rig.def.scale ?? 1;
    const want: Record<string, [number, number]> = { head: [0, 1.45], torso: [0, 0.9], hips: [0, 0.9], armL: [-0.3, 1.38], armR: [0.3, 1.38], legL: [-0.115, 0.86], legR: [0.115, 0.86] };
    for (const [name, [x, y]] of Object.entries(want)) {
      const p = at(rig, name);
      expect(p.x, name).toBeCloseTo(x * k, 2);
      expect(p.y, name).toBeCloseTo(y * k, 2);
    }
    expect(at(rig, 'back').z).toBeGreaterThan(0.1);
    expect(at(rig, 'handL').x).toBeLessThan(-0.25);
    expect(at(rig, 'handR').x).toBeGreaterThan(0.25);
    expect(at(rig, 'handR').y).toBeLessThan(at(rig, 'torso').y + 0.15);
  });

  it.each(PERSON_WEARABLES)('%s snaps on, follows its bone and comes off again', (id) => {
    const rig = buildEntity('cultivator'), before = rig.triangles, item = rig.wear(id);
    expect(rig.worn.get(getWearable(id).slot)).toBe(item);
    for (const h of getWearable(id).hides ?? []) expect(rig.bones.get(h)!.visible, h).toBe(false);
    applyPose(rig, 0.4, 'walk');
    expect(firstBad(matrices(rig))).toBe(-1);
    for (const n of item.nodes) {
      let root: THREE.Object3D | null = n;
      while (root && root !== rig.root) root = root.parent;
      expect(root).toBe(rig.root);
    }
    rig.takeOff(getWearable(id).slot);
    expect(rig.triangles).toBe(before);
    expect(rig.def.bones.every((b) => rig.bones.get(b.id)!.visible)).toBe(true);
  });

  /** Bounds of just the gear, worn by a standing cultivator. */
  const worn = (id: string): THREE.Box3 => {
    const rig = buildEntity('cultivator');
    const item = rig.wear(id);
    applyPose(rig, 0);
    const box = new THREE.Box3();
    rig.root.updateWorldMatrix(true, true);
    for (const n of item.nodes) box.union(bounds(n));
    return box;
  };

  it('hats sit on the head, packs behind the back, outfits around the trunk', () => {
    for (const w of WEARABLES) {
      if (w.slot === 'saddle' || w.slot === 'hand') continue;
      const box = worn(w.id), mid = box.getCenter(new THREE.Vector3());
      expect(Math.abs(mid.x), w.id).toBeLessThan(0.2);
      if (w.slot === 'head') { expect(box.max.y, w.id).toBeGreaterThan(1.8); expect(box.min.y, w.id).toBeGreaterThan(1.1); }
      if (w.slot === 'back') { expect(mid.z, w.id).toBeGreaterThan(0.05); expect(box.min.y, w.id).toBeGreaterThan(0.02); }
      if (w.slot === 'outfit') { expect(box.max.y, w.id).toBeGreaterThan(1.35); expect(box.min.y, w.id).toBeGreaterThan(0); expect(box.min.y, w.id).toBeLessThan(0.75); }
    }
  });

  it('one item per slot: a new hat replaces the old one', () => {
    const rig = buildEntity('cultivator'), hat = rig.wear('bamboo_douli');
    rig.wear('iron_guard_helm');
    expect(rig.worn.size).toBe(1);
    expect(hat.nodes[0].parent!.parent).toBeNull();
  });

  it('staffs and halberds stay upright whatever the arm does', () => {
    for (const id of ['cultist_acolyte', 'cultist_elder', 'royal_soldier', 'guard_captain']) {
      const rig = buildEntity(id), up = new THREE.Vector3();
      for (let i = 0; i < 12; i++) {
        applyPose(rig, i * 0.21, i % 2 ? 'walk' : 'idle');
        // Gear is built pointing forward (-Z) in the hand.
        up.set(0, 0, -1).transformDirection((rig.sockets.get('handR')!.updateWorldMatrix(true, false), rig.sockets.get('handR')!.matrixWorld));
        expect(up.y, `${id} ${i}`).toBeGreaterThan(0.99);
      }
      const staff = new THREE.Box3();
      applyPose(rig, 0);
      rig.root.updateWorldMatrix(true, true);
      for (const n of rig.worn.get('hand')!.nodes) staff.union(bounds(n));
      expect(staff.min.y, id).toBeGreaterThan(-0.06);
      expect(staff.min.y, id).toBeLessThan(0.25);
      expect(staff.max.y, id).toBeGreaterThan(1.9);
    }
  });

  it('long robes shorten the stride, and undressing restores it', () => {
    const rig = buildEntity('cultivator');
    const swing = (): number => applyPose(rig, 0, { clip: 'walk', distance: 0.2 }).swing;
    const free = swing();
    rig.wear('royal_brocade');
    expect(swing()).toBeLessThan(free * 0.8);
    rig.takeOff('outfit');
    expect(swing()).toBe(free);
  });

  it('dresses a foreign avatar through its hinges', () => {
    const joint = (parent: THREE.Object3D | null, x: number, y: number): THREE.Group => {
      const g = new THREE.Group();
      g.position.set(x, y, 0);
      parent?.add(g);
      return g;
    };
    const lift = joint(null, 0, 0), waist = joint(lift, 0, 0.9), toolPivot = new THREE.Group();
    const hinges = { lift, waist, head: joint(waist, 0, 0.55), armL: joint(waist, -0.3, 0.48), armR: joint(waist, 0.3, 0.48), legL: joint(lift, -0.115, 0.86), legR: joint(lift, 0.115, 0.86) };
    const sockets = socketsFromHinges(hinges), frame = poseFrame(getEntity('cultivator'), 1, 'walk');
    for (const id of PERSON_WEARABLES) {
      const item = new WornItem(getWearable(id), sockets);
      item.pose(frame);
      expect(bounds(lift).max.y, id).toBeGreaterThan(0.9);
      item.remove();
      expect(bounds(lift).isEmpty(), id).toBe(true);
    }
    expect(socketsFromHinges({ ...hinges, toolPivot }).handR).toBe(toolPivot);
    expect(() => new WornItem(getWearable('courier_saddlebags'), sockets)).toThrow(/saddle/);
  });

  it('pack animals carry bags at the saddle, one on each flank', () => {
    for (const [animal, bags] of [['courier_horse', 'courier_saddlebags'], ['pack_mule', 'mule_panniers']]) {
      const rig = buildEntity(animal);
      expect(rig.worn.get('saddle')!.def.id).toBe(bags);
      applyPose(rig, 0);
      const box = new THREE.Box3();
      rig.root.updateWorldMatrix(true, true);
      for (const n of rig.worn.get('saddle')!.nodes) box.union(bounds(n));
      expect(box.min.x).toBeLessThan(-0.3);
      expect(box.max.x).toBeGreaterThan(0.3);
      expect(box.min.y).toBeGreaterThan(0.4);
    }
  });
});

// ============================================================================ caravan

describe('cargo', () => {
  it('visibly fills up, piece by piece', () => {
    const cart = buildEntity('merchant_cart'), counts: number[] = [];
    let drawn = cart.triangles;
    expect(cart.cargoCount).toBe(0);
    for (let i = 1; i <= CARGO_CAPACITY; i++) {
      cart.fillCargo(i / CARGO_CAPACITY);
      counts.push(cart.cargoCount);
      expect(cart.triangles).toBeGreaterThan(drawn);
      drawn = cart.triangles;
    }
    expect(counts).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(new Set(defaultLoad(1))).toEqual(new Set(CARGO_KINDS));
    cart.fillCargo(0);
    expect(cart.cargoCount).toBe(0);
  });

  it('clamps odd shares and leaves behind what does not fit', () => {
    expect(defaultLoad(-1)).toEqual([]);
    expect(defaultLoad(NaN)).toEqual([]);
    expect(defaultLoad(0.01)).toHaveLength(1);
    expect(defaultLoad(5)).toHaveLength(CARGO_CAPACITY);
    const cart = buildEntity('merchant_cart');
    cart.setCargo(new Array(20).fill('sack'));
    expect(cart.cargoCount).toBe(CARGO_CAPACITY);
    expect(() => buildEntity('draft_ox').fillCargo(1)).toThrow(/no cargo bed/);
  });

  it('stays inside the bed, and pieces do not sink into each other', () => {
    const cart = buildEntity('merchant_cart');
    cart.fillCargo(1);
    applyPose(cart, 0);
    cart.root.updateWorldMatrix(true, true);
    const bed = cart.sockets.get('bed')!, floor = worldPos(bed).y;
    const boxes = bed.children.map((c) => bounds(c));
    for (const b of boxes) {
      expect(b.min.y).toBeGreaterThan(floor - 0.01);
      expect(b.max.y).toBeLessThan(floor + 1.1);
      expect(Math.max(-b.min.x, b.max.x)).toBeLessThan(0.65);
      expect(b.max.z).toBeLessThan(1.4);
    }
    boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
      const o = sizeOf(a.clone().intersect(b));
      if (!a.clone().intersect(b).isEmpty()) expect(Math.min(o.x, o.y, o.z), `slot ${i}`).toBeLessThan(CELL * 1.5);
    }));
  });
});

describe('hitch', () => {
  it.each(['draft_ox', 'pack_mule', 'courier_horse'])('%s stands between the shafts wherever the cart goes', (id) => {
    const cart = buildEntity('merchant_cart'), animal = buildEntity(id);
    for (const [x, y, z, yaw, steer] of [[0, 0, 0, 0, 0], [5, 2, -3, 1.2, 0.35], [-8, 0, 4, 3.6, -0.5]]) {
      cart.root.position.set(x, y, z);
      cart.root.rotation.y = yaw;
      applyPose(cart, 0, { clip: 'idle', steer });
      hitch(cart, animal);
      applyPose(animal, 0, 'idle');
      expect(at(animal, 'harness').distanceTo(at(cart, 'hitch'))).toBeLessThan(0.05);
      expect(bounds(animal.root).min.y).toBeCloseTo(y, 1);
      const turn = animal.root.rotation.y - (yaw + steer);
      expect(Math.cos(turn)).toBeCloseTo(1, 4);
    }
  });

  it('refuses what has no harness', () => {
    expect(() => hitch(buildEntity('merchant_cart'), buildEntity('wilderness_wolf'))).toThrow(/wilderness_wolf/);
    expect(() => hitch(buildEntity('draft_ox'), buildEntity('pack_mule'))).toThrow(/cannot hitch/);
  });
});
