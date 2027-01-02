/**
 * The aerial mounts: catalog, geometry, budgets, flight poses and the fit of the 1.8 cultivator.
 * Headless: three.js is only used for its matrices, never for a renderer.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CELL, cachedMesh, meshBone, sculptBone, type BoneDef, type EntityRig } from '../src/voxel/entities';
import { buildEntity } from '../src/voxel/entities';
import { MOUNTS, MOUNT_CLIPS, MountRig, buildMount, createAuraMaterial, getMount, glowFlux, poseMount, type MountState } from '../src/voxel/mounts';

const ids = MOUNTS.map((m) => m.id);
const of = (...kinds: string[]): string[] => MOUNTS.filter((m) => kinds.includes(m.kind)).map((m) => m.id);
const MESHED = MOUNTS.flatMap((m) => m.bones.filter((b) => b.sculpt).map((b): [string, BoneDef] => [`${m.id}/${b.id}`, b]));
const OUTFIT = (id: string): string[] => (getMount(id).kind === 'beast' ? [] : ['jade_sect_robes']);

/** Every clip, level and banked, over a few seconds. */
const STATES: MountState[] = MOUNT_CLIPS.flatMap((clip) => [-1, 0, 1].map((bank) => ({ clip, bank })));
const TIMES = [0, 0.21, 0.47, 0.83, 1.3, 2.9];

const worldPos = (o: THREE.Object3D): THREE.Vector3 => (o.updateWorldMatrix(true, false), o.getWorldPosition(new THREE.Vector3()));
const at = (rig: EntityRig, socket: string): THREE.Vector3 => worldPos(rig.sockets.get(socket)!);

function bounds(root: THREE.Object3D): THREE.Box3 {
  root.updateWorldMatrix(true, true);
  const box = new THREE.Box3(), v = new THREE.Vector3();
  root.traverse((o) => {
    const p = (o as THREE.Mesh).isMesh ? (o as THREE.Mesh).geometry.getAttribute('position') : null;
    if (p) for (let i = 0; i < p.count; i++) box.expandByPoint(v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld));
  });
  return box;
}
const firstBad = (list: ArrayLike<number>): number => Array.prototype.findIndex.call(list, (n: number) => !Number.isFinite(n));
const matrices = (rig: EntityRig): number[] => {
  const out: number[] = [];
  rig.root.updateWorldMatrix(true, true);
  rig.root.traverse((o) => out.push(...o.matrixWorld.elements));
  return out;
};

describe('catalog', () => {
  it('has the whole order', () => {
    expect(ids).toEqual(['spirit_crane_mount', 'jade_qilin_mount', 'spirit_cloud_rig', 'flying_sword_jade_leaf', 'flying_sword_thunder_forged', 'flying_sword_crimson_lotus', 'air_step_lotus']);
    expect(() => getMount('broomstick')).toThrow(/broomstick/);
  });

  it.each(ids)('%s: bones, sockets and lights resolve', (id) => {
    const def = getMount(id), seen = new Set<string>();
    expect(def.bones[0].id).toBe('flight');
    for (const b of def.bones) {
      if (b.parent !== undefined) expect(seen.has(b.parent), `${b.id} -> ${b.parent}`).toBe(true);
      expect(seen.has(b.id), `duplicate ${b.id}`).toBe(false);
      seen.add(b.id);
    }
    const sockets = new Set(def.sockets.map((s) => s.id));
    expect(sockets.size).toBe(def.sockets.length);
    for (const s of def.sockets) expect(seen.has(s.bone!), `socket ${s.id}`).toBe(true);
    for (const l of def.lights ?? []) expect(sockets.has(l.socket)).toBe(true);
    for (const s of ['mountSeat', 'footL', 'footR', 'core']) expect(sockets.has(s), s).toBe(true);
    for (const s of def.kind === 'sword' ? ['trailNose', 'trailTail'] : ['trailL', 'trailR']) expect(sockets.has(s), s).toBe(true);
  });

  it('keeps everything but rig.ts free of three.js, the DOM, clocks and unseeded randomness', () => {
    const raw = import.meta.glob(['../src/voxel/mounts/*.ts', '!**/rig.ts', '!**/index.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(raw).length).toBeGreaterThanOrEqual(9);
    for (const [file, src] of Object.entries(raw)) {
      const code = src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|\s)\/\/[^\n]*/g, '$1');
      expect(code, file).not.toMatch(/from\s+['"]three|from\s+['"][^'"]*\/(rig|material|entities)['"]|\bdocument\b|\bwindow\b|Math\.random|\bDate\b|performance\./);
    }
  });
});

describe('geometry', () => {
  it.each(MESHED)('%s is finite, closed and rebuilds identically', (_name, bone) => {
    const m = cachedMesh(bone)!;
    for (const key of ['positions', 'normals', 'colors', 'emissive'] as const) expect(firstBad(m[key]), key).toBe(-1);
    // Divergence theorem: the volume only matches the filled cells if no face is missing or flipped.
    const [a, b, c] = [0, 1, 2].map(() => new THREE.Vector3());
    let volume = 0;
    for (let i = 0; i < m.indices.length; i += 3) volume += a.fromArray(m.positions, m.indices[i] * 3).dot(b.fromArray(m.positions, m.indices[i + 1] * 3).cross(c.fromArray(m.positions, m.indices[i + 2] * 3))) / 6;
    const [sx, sy, sz] = bone.scale ?? [1, 1, 1];
    expect(volume / (CELL ** 3 * sx * sy * sz) / sculptBone(bone)!.filled).toBeCloseTo(1, 3);
    expect(meshBone(bone)).toEqual(m);
  });

  it.each(MESHED)('%s has no floating cells', (_name, bone) => {
    const s = sculptBone(bone)!, left = new Set<string>();
    s.forEach((x, y, z) => left.add(`${x},${y},${z}`));
    let islands = 0;
    while (left.size > 0) {
      islands++;
      const todo = [[...left][0]];
      left.delete(todo[0]);
      while (todo.length > 0) {
        const [x, y, z] = todo.pop()!.split(',').map(Number);
        // Edge and corner contact counts: a diagonal line of cells is one line.
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
          const key = `${x + i},${y + j},${z + k}`;
          if (left.delete(key)) todo.push(key);
        }
      }
    }
    expect(islands).toBe(1);
  });

  it.each(ids)('%s: all its bones hang together', (id) => {
    const rig = buildMount(id).fly(0.4), def = rig.mount, step = CELL * 1.75;
    rig.root.updateWorldMatrix(true, true);
    // Which bones have a cell in each block of space; cells in neighbouring blocks may touch.
    const grid = new Map<string, [string, THREE.Vector3][]>(), links = new Map<string, Set<string>>();
    for (const b of def.bones) {
      const cells: THREE.Vector3[] = [];
      collect(b, rig.bones.get(b.id)!, cells);
      if (cells.length > 0) links.set(b.id, new Set());
      for (const p of cells) {
        const g = p.toArray().map((c) => Math.floor(c / step));
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
          for (const [other, q] of grid.get(`${g[0] + i},${g[1] + j},${g[2] + k}`) ?? []) if (other !== b.id && p.distanceTo(q) < step) { links.get(other)!.add(b.id); links.get(b.id)!.add(other); }
        }
        const key = g.join();
        grid.set(key, [...(grid.get(key) ?? []), [b.id, p]]);
      }
    }
    const reached = new Set(['flight', 'body'].filter((n) => links.has(n)).slice(0, 1)), todo = [...reached];
    while (todo.length > 0) for (const n of links.get(todo.pop()!)!) if (!reached.has(n)) { reached.add(n); todo.push(n); }
    expect([...links.keys()].filter((n) => !reached.has(n))).toEqual([]);
  });
});

describe('overlapping bones', () => {
  // Differently coloured faces of two bones in one plane flicker as the camera moves. Checked in the
  // resting hover for upright faces and tops; slivers under four cells are let through.
  it.each(ids)('%s does not flicker', (id) => {
    const rig = buildMount(id).fly(0), v = new THREE.Vector3(), n = new THREE.Vector3();
    rig.root.updateWorldMatrix(true, true);
    interface Quad { bone: string; min: number[]; max: number[]; rgb: number[] }
    const planes = new Map<string, Quad[]>(), shared: Record<string, number> = {};
    for (const o of rig.nodes) {
      if (!(o as THREE.Mesh).isMesh) continue;
      const { position, normal, color } = (o as THREE.Mesh).geometry.attributes;
      for (let q = 0; q < position.count; q += 4) {
        n.fromBufferAttribute(normal, q).transformDirection(o.matrixWorld);
        const axis = n.toArray().findIndex((c) => Math.abs(c) > 0.9999);
        if (axis < 0 || n.y < -0.5) continue;
        const quad: Quad = { bone: o.name, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], rgb: [color.getX(q), color.getY(q), color.getZ(q)] };
        for (let i = 0; i < 4; i++) v.fromBufferAttribute(position, q + i).applyMatrix4(o.matrixWorld).toArray().forEach((c, k) => { quad.min[k] = Math.min(quad.min[k], c); quad.max[k] = Math.max(quad.max[k], c); });
        const key = `${axis}${Math.sign(n.getComponent(axis))}:${Math.round(quad.min[axis] * 2000)}`, list = planes.get(key) ?? [];
        for (const other of list) {
          if (other.bone === quad.bone || other.rgb.every((c, k) => Math.abs(c - quad.rgb[k]) < 0.02)) continue;
          let cells = 1;
          for (let k = 0; k < 3; k++) if (k !== axis) cells *= Math.max(0, Math.min(other.max[k], quad.max[k]) - Math.max(other.min[k], quad.min[k])) / CELL;
          const pair = [other.bone, quad.bone].sort().join(' x ');
          shared[pair] = (shared[pair] ?? 0) + cells;
        }
        planes.set(key, [...list, quad]);
      }
    }
    expect(Object.entries(shared).filter(([, cells]) => cells > 4)).toEqual([]);
  });
});

/** World centres of a bone's cells. */
function collect(bone: BoneDef, node: THREE.Object3D, out: THREE.Vector3[]): void {
  const s = sculptBone(bone);
  if (!s) return;
  const sh = bone.shift ?? [0, 0, 0], sc = bone.scale ?? [1, 1, 1], odd = [s.oddX, s.oddY, s.oddZ];
  s.forEach((x, y, z) => out.push(new THREE.Vector3(...([x, y, z].map((c, i) => (c + (odd[i] ? 0 : 0.5) + sh[i]) * CELL * sc[i]) as [number, number, number])).applyMatrix4(node.matrixWorld)));
}

describe('budgets', () => {
  it.each(ids)('%s stays within its triangles', (id) => {
    const rig = buildMount(id), cap = getMount(id).kind === 'beast' ? 8000 : 2500;
    expect(rig.mount.budget).toBeLessThanOrEqual(cap);
    expect(rig.triangles).toBeGreaterThan(600);
    expect(rig.triangles).toBeLessThan(rig.mount.budget);
  });

  it.each(ids)('%s stays within its glow', (id) => {
    const { cells, flux, peak } = glowFlux(getMount(id));
    expect(cells).toBeGreaterThan(8);
    expect(flux).toBeLessThanOrEqual(getMount(id).glowBudget);
    // No cell outshines a paper lantern.
    expect(peak).toBeLessThanOrEqual(1.4);
  });
});

describe('size', () => {
  const SIZES: Record<string, [number, number][]> = {
    spirit_crane_mount: [[4.6, 7], [2.2, 3.4], [3, 5.2]],
    jade_qilin_mount: [[0.7, 1.3], [2.3, 3.4], [2.8, 5]],
    spirit_cloud_rig: [[1.6, 2.7], [0.8, 1.5], [2.6, 4.6]],
    air_step_lotus: [[1.5, 2.2], [0.5, 1.1], [1.5, 2.2]],
  };
  it.each(Object.keys(SIZES))('%s', (id) => {
    const size = bounds(buildMount(id).fly(0).root).getSize(new THREE.Vector3());
    size.toArray().forEach((v, i) => { expect(v, 'xyz'[i]).toBeGreaterThan(SIZES[id][i][0]); expect(v, 'xyz'[i]).toBeLessThan(SIZES[id][i][1]); });
  });

  it.each(of('sword'))('%s is 2.2 to 2.6 long from point to pommel, tassels aside', (id) => {
    const rig = buildMount(id), p = (rig.nodes[0] as THREE.Mesh).geometry.getAttribute('position') as THREE.BufferAttribute;
    const length = new THREE.Box3().setFromBufferAttribute(p).getSize(new THREE.Vector3()).z;
    expect(length).toBeGreaterThanOrEqual(2.2);
    expect(length).toBeLessThanOrEqual(2.6);
  });

  it.each(ids)('%s hovers just above its own ground and faces -Z', (id) => {
    const rig = buildMount(id).fly(0), box = bounds(rig.root);
    expect(box.min.y).toBeGreaterThan(-0.08);
    expect(box.min.y).toBeLessThan(0.16);
    expect(Math.abs(box.min.x + box.max.x)).toBeLessThan(0.25);
    if (rig.sockets.has('trailTail')) expect(at(rig, 'trailTail').z).toBeGreaterThan(0.9);
    if (rig.sockets.has('trailNose')) expect(at(rig, 'trailNose').z).toBeLessThan(-0.9);
  });
});

describe('flight', () => {
  it.each(ids)('%s: finite in every pose, and a pure function of time', (id) => {
    const a = buildMount(id), b = buildMount(id);
    for (const s of STATES) for (const t of [0, 0.37, 7 * 86400]) { a.fly(t, s); expect(firstBad(matrices(a))).toBe(-1); }
    a.fly(2.25, { clip: 'cruise', bank: 0.4 });
    b.fly(2.25, { clip: 'cruise', bank: 0.4 });
    expect(matrices(a)).toEqual(matrices(b));
  });

  it.each(ids)('%s: named poses are distinct and never move the root', (id) => {
    const rig = buildMount(id);
    rig.root.position.set(3, 4, 5);
    const seen = new Set(Object.values(rig.mount.poses).map((s) => { rig.fly(0.3, s); return `${rig.pose.join()}|${rig.nodes[0].scale.x}`; }));
    expect(seen.size).toBe(Object.keys(rig.mount.poses).length);
    expect(rig.root.position.toArray()).toEqual([3, 4, 5]);
  });

  it('banks the right way: positive is left wing down', () => {
    const rig = buildMount('spirit_crane_mount');
    const tilt = (bank: number): number => { rig.fly(0, { clip: 'cruise', bank }); return at(rig, 'trailR').y - at(rig, 'trailL').y; };
    expect(tilt(1)).toBeGreaterThan(1);
    expect(tilt(-1)).toBeCloseTo(-tilt(1), 2);
    expect(Math.abs(tilt(0))).toBeLessThan(0.01);
  });

  it('the crane beats its wings, and folds them back to dive', () => {
    const rig = buildMount('spirit_crane_mount');
    const tips = Array.from({ length: 16 }, (_, i) => { rig.fly(i / 12, 'cruise'); return at(rig, 'trailR'); });
    expect(Math.max(...tips.map((p) => p.y)) - Math.min(...tips.map((p) => p.y))).toBeGreaterThan(1.5);
    rig.fly(0, 'sprint');
    expect(at(rig, 'trailR').x).toBeLessThan(Math.min(...tips.map((p) => p.x)));
    expect(worldPos(rig.bones.get('head')!).y).toBeLessThan(worldPos(rig.bones.get('flight')!).y + 0.35);
  });

  it('the qilin rears on planted hind hooves', () => {
    const rig = buildMount('jade_qilin_mount').fly(0), hoof = worldPos(rig.bones.get('kneeBL')!), fore = worldPos(rig.bones.get('kneeFR')!);
    rig.fly(0, 'rear');
    expect(worldPos(rig.bones.get('kneeBL')!).distanceTo(hoof)).toBeLessThan(0.12);
    expect(worldPos(rig.bones.get('kneeFR')!).y).toBeGreaterThan(fore.y + 0.5);
  });

  it('the lotus opens from nothing', () => {
    const rig = buildMount('air_step_lotus');
    const width = [0, 0.25, 0.5, 1].map((bloom) => bounds(rig.fly(1, { clip: 'hover', bloom }).root).getSize(new THREE.Vector3()).x);
    expect(width[0]).toBeLessThan(0.15);
    for (let i = 1; i < width.length; i++) expect(width[i]).toBeGreaterThan(width[i - 1]);
    expect(createAuraMaterial().transparent).toBe(true);
  });

  it('blends from one clip to the next without a jump', () => {
    for (const def of MOUNTS) {
      const from = poseMount(def, 1, 'hover'), to = poseMount(def, 1, 'sprint');
      expect(poseMount(def, 1, { clip: 'sprint', from: 'hover', mix: 0 })).toEqual(from);
      expect(poseMount(def, 1, { clip: 'sprint', from: 'hover', mix: 1 })).toEqual(to);
      const half = poseMount(def, 1, { clip: 'sprint', from: 'hover', mix: 0.5 });
      half.forEach((v, i) => expect(v).toBeCloseTo((from[i] + to[i]) / 2, 4));
    }
  });
});

describe('the 1.8 cultivator on board', () => {
  /** Rider cells whose centre lies inside a filled cell of the mount, as 'rider bone x mount bone'. */
  function clipping(rig: MountRig, rider: EntityRig): Record<string, number> {
    rig.root.updateWorldMatrix(true, true);
    const body: [string, THREE.Vector3[]][] = [];
    const add = (bones: readonly BoneDef[], nodes: readonly THREE.Object3D[]): void => bones.forEach((b, i) => {
      if (!nodes[i].visible) return;
      const list: THREE.Vector3[] = [];
      collect(b, nodes[i], list);
      body.push([b.id, list]);
    });
    add(rider.def.bones, rider.nodes);
    for (const w of rider.worn.values()) add(w.def.pieces.flatMap((p) => [...p.bones]), w.nodes);
    const hits: Record<string, number> = {}, inv = new THREE.Matrix4(), v = new THREE.Vector3();
    rig.mount.bones.forEach((b, i) => {
      const s = sculptBone(b);
      if (!s) return;
      const sh = b.shift ?? [0, 0, 0], sc = b.scale ?? [1, 1, 1], odd = [s.oddX, s.oddY, s.oddZ];
      inv.copy(rig.nodes[i].matrixWorld).invert();
      for (const [name, list] of body) for (const p of list) {
        v.copy(p).applyMatrix4(inv);
        const c = v.toArray().map((n, k) => Math.floor(n / CELL / sc[k] - sh[k] + (odd[k] ? 0.5 : 0)));
        if (s.has(c[0], c[1], c[2])) hits[`${name} x ${b.id}`] = (hits[`${name} x ${b.id}`] ?? 0) + 1;
      }
    });
    return hits;
  }

  it.each(ids)('%s: nothing of the rider is ever inside the mount', (id) => {
    const rider = buildEntity('cultivator', { gear: OUTFIT(id) }), rig = buildMount(id).seat(rider), worst: Record<string, number> = {};
    for (const s of STATES) for (const t of TIMES) {
      for (const [k, n] of Object.entries(clipping(rig.fly(t, s), rider))) worst[`${s.clip}: ${k}`] = Math.max(worst[`${s.clip}: ${k}`] ?? 0, n);
    }
    expect(worst).toEqual({});
  });

  it.each(ids)('%s: soles meet the foot sockets, hips or soles meet the seat', (id) => {
    const rider = buildEntity('cultivator'), rig = buildMount(id).seat(rider);
    for (const s of STATES) {
      rig.fly(0.6, s);
      for (const side of ['L', 'R']) {
        rig.root.updateWorldMatrix(true, true);
        const sole = rider.bones.get(`leg${side}`)!.localToWorld(new THREE.Vector3(0, -0.86, 0));
        expect(sole.distanceTo(at(rig, `foot${side}`)), `${s.clip} foot${side}`).toBeLessThan(0.08);
      }
      if (rig.mount.rider.stance === 'astride') {
        const hips = worldPos(rider.bones.get('legL')!).add(worldPos(rider.bones.get('legR')!)).multiplyScalar(0.5);
        expect(hips.distanceTo(at(rig, 'mountSeat'))).toBeLessThan(0.01);
      }
    }
  });

  it('steps off again', () => {
    const rider = buildEntity('cultivator'), rig = buildMount('spirit_cloud_rig').seat(rider).fly(0);
    expect(rider.root.parent).toBe(rig.sockets.get('mountSeat'));
    rig.seat(null);
    expect(rider.root.parent).toBeNull();
  });
});
