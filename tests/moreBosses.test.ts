/**
 * The ape, the priest and the warlord: data, geometry, sizes, poses, grips, footing and hit boxes.
 * Headless: three.js is only used for its matrices, never for a renderer.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CELL, cachedMesh, createEntityMaterial, meshBone, sculptBone } from '../src/voxel/entities';
import { BOSSES, applyPose, buildBoss, getBoss, type BossBone, type BossPoseInput, type BossRig, type BossState } from '../src/voxel/moreBosses';
import { qAim, qBetween, qEuler, qMul, qTurn, solveLimb, timeline, type Key } from '../src/voxel/moreBosses/maths';

const APE = 'mountain_white_ape', PRIEST = 'crimson_eclipse_priest', WARLORD = 'jade_armored_warlord';
const ids = BOSSES.map((b) => b.id);
const TIMES = [0, 0.13, 0.31, 0.47, 0.68, 0.85, 1.02, 1.21, 1.45, 1.7, 2.05, 2.6, 3.1];
const statesOf = (id: string): BossState[] => Object.keys(getBoss(id).states) as BossState[];
const EVERY_POSE = ids.flatMap((id) => statesOf(id).map((state): [string, BossState] => [id, state]));
const MESHED = BOSSES.flatMap((d) => d.bones.filter((b) => b.sculpt).map((b): [string, BossBone] => [`${d.id}/${b.id}`, b]));

const posed = (id: string, t: number, pose: BossPoseInput, look?: string): BossRig => { const rig = buildBoss(id, { look }); applyPose(rig, t, pose); return rig; };
const worldPos = (o: THREE.Object3D): THREE.Vector3 => (o.updateWorldMatrix(true, false), o.getWorldPosition(new THREE.Vector3()));
const socket = (rig: BossRig, id: string): THREE.Vector3 => worldPos(rig.sockets.get(id)!);
const firstBad = (list: ArrayLike<number>): number => Array.prototype.findIndex.call(list, (n: number) => !Number.isFinite(n));
/** Exact world bounds of what is visible; of the body alone when `body` is set (no light effects, no weapons). */
const WEAPONS = new Set(['staff', 'boulder', 'halberd', 'tassel', 'relic', 'censer', 'smoke']);
function bounds(rig: BossRig, body = false, every = 1): THREE.Box3 {
  rig.root.updateWorldMatrix(true, true);
  const box = new THREE.Box3(), v = new THREE.Vector3();
  rig.def.bones.forEach((bone, i) => {
    const node = rig.nodes[i];
    if (!(node instanceof THREE.Mesh) || !node.visible || (body && (bone.effect || WEAPONS.has(bone.id)))) return;
    const pos = node.geometry.getAttribute('position');
    for (let k = 0; k < pos.count; k += every) box.expandByPoint(v.fromBufferAttribute(pos, k).applyMatrix4(node.matrixWorld));
  });
  return box;
}
const sizeOf = (box: THREE.Box3): THREE.Vector3 => box.getSize(new THREE.Vector3());
function matrices(rig: BossRig): number[] {
  rig.root.updateWorldMatrix(true, true);
  const out: number[] = [rig.pulse.value];
  rig.root.traverse((o) => out.push(o.visible ? 1 : 0, ...o.matrixWorld.elements));
  return out;
}

// ============================================================================ data

describe('catalog', () => {
  it('has the three rigs with the states their fights need', () => {
    expect(Object.fromEntries(BOSSES.map((b) => [b.id, Object.keys(b.states)]))).toEqual({
      [APE]: ['idle', 'knuckle_sprint', 'acrobatic_leap', 'slam_windup', 'flurry_strike', 'stagger'],
      [PRIEST]: ['hover_idle', 'cast_windup', 'eclipse_beam', 'summon_runes', 'blink_recoil', 'stagger'],
      [WARLORD]: ['idle', 'march', 'halberd_sweep', 'overhead_cleave', 'shield_brace', 'stagger'],
    });
    expect(() => getBoss('kraken')).toThrow(/kraken/);
  });

  it.each(ids)('%s: a clean hierarchy, and everything that names a bone or socket finds it', (id) => {
    const def = getBoss(id), seen = new Set<string>();
    for (const b of def.bones) {
      expect(seen.has(b.id), `duplicate ${b.id}`).toBe(false);
      if (b.parent !== undefined) expect(seen.has(b.parent), `${b.id} -> ${b.parent}`).toBe(true);
      for (const l of b.looks ?? []) expect(def.looks).toContain(l);
      seen.add(b.id);
    }
    const sockets = new Set(def.sockets.map((s) => s.id));
    expect(sockets.size).toBe(def.sockets.length);
    for (const s of ['core', 'head', 'handR', 'handL']) expect(sockets.has(s), s).toBe(true);
    for (const s of def.sockets) expect(seen.has(s.bone!), `socket ${s.id}`).toBe(true);
    for (const w of def.weakPoints) {
      expect(sockets.has(w.socket), `weak point ${w.socket}`).toBe(true);
      for (const s of w.states ?? []) expect(Object.keys(def.states)).toContain(s);
    }
    for (const l of def.lights ?? []) expect(sockets.has(l.socket)).toBe(true);
    expect(new Set(def.hitBoxes.map((h) => h.id)).size).toBe(def.hitBoxes.length);
    for (const h of def.hitBoxes) expect(seen.has(h.bone), `hit box ${h.id}`).toBe(true);
    for (const [name, s] of Object.entries(def.states)) for (const at of s.strikes ?? []) expect(at > 0 && at < s.period, name).toBe(true);
  });

  it('limbs match: every right-hand bone has a mirrored left twin', () => {
    for (const def of BOSSES) for (const b of def.bones.filter((x) => x.id.endsWith('R'))) {
      const twin = def.bones.find((x) => x.id === `${b.id.slice(0, -1)}L`)!;
      expect(twin, `${def.id}/${b.id}`).toBeDefined();
      expect(twin.at[0]).toBeCloseTo(-b.at[0], 9);
      if (b.sculpt) expect(sculptBone(twin)!.filled, b.id).toBe(sculptBone(b)!.filled);
    }
  });

  it('keeps the data modules free of three.js, the DOM, clocks and unseeded randomness', () => {
    const raw = import.meta.glob(['../src/voxel/moreBosses/**/*.ts', '!**/rig.ts', '!**/material.ts', '!../src/voxel/moreBosses/index.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(raw).length).toBe(9);
    for (const [file, src] of Object.entries(raw)) {
      const code = src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|\s)\/\/[^\n]*/g, '$1');
      expect(code, file).not.toMatch(/from\s+['"]three|from\s+['"][^'"]*\/(rig|material)['"]|from\s+['"][^'"]*\/entities['"]|\bdocument\b|\bwindow\s*\.|Math\.random|Date\.now|new Date|performance\./);
    }
  });
});

// ============================================================================ maths

describe('pose maths', () => {
  const close = (a: readonly number[], b: readonly number[]): void => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 9));

  it('agrees with three.js', () => {
    const q = qEuler(0.4, -1.1, 2.3), e = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.4, -1.1, 2.3));
    close(q, e.toArray());
    close(qTurn(q, [1, 2, 3]), new THREE.Vector3(1, 2, 3).applyQuaternion(e).toArray());
    close(qMul(q, qEuler(1, 0, 0)), e.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(1, 0, 0))).toArray());
    close(qTurn(qAim([1, 2, -2], [0, 1, 0]), [0, 0, -1]), [1 / 3, 2 / 3, -2 / 3]);
    close(qTurn(qBetween([0, 1, 0], [0, -1, 0]), [0, 1, 0]), [0, -1, 0]);
  });

  it('a limb ends where it is told, and points at what it cannot reach', () => {
    const end = (target: number[], bend: 1 | -1): number[] => {
      const { upper, lower } = solveLimb([0, 1, 0], target, [0, 0, -bend], 0.5, 0.4, bend), a = qTurn(upper, [0, -0.5, 0]), b = qTurn(lower, [0, -0.4, 0]);
      return [a[0] + b[0], 1 + a[1] + b[1], a[2] + b[2]];
    };
    for (const bend of [1, -1] as const) for (const target of [[0.2, 0.4, -0.3], [-0.5, 1.2, 0.2], [0, 0.3, 0]]) close(end(target, bend), target);
    const far = end([3, 1, 0], 1);
    expect(far[0]).toBeCloseTo(0.9, 3);
  });

  it('timelines pass through their keys without overshooting', () => {
    const frames: Key<{ a: number[] }>[] = [[0, { a: [0] }], [0.3, { a: [1] }], [0.5, {}], [1, { a: [0] }]];
    for (const [u, v] of [[0, 0], [0.3, 1], [0.4, 1], [0.5, 1], [1, 0]]) expect(timeline(u, frames).a[0]).toBeCloseTo(v, 9);
    for (let u = 0; u <= 1; u += 0.01) expect(timeline(u, frames).a[0]).toBeLessThanOrEqual(1 + 1e-9);
  });
});

// ============================================================================ geometry

describe('geometry', () => {
  it.each(ids)('%s: every bone mesh is finite, closed and faces outwards', (id) => {
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), cross = new THREE.Vector3();
    for (const [name, bone] of MESHED.filter(([m]) => m.startsWith(`${id}/`))) {
      const m = cachedMesh(bone)!;
      for (const key of ['positions', 'normals', 'colors', 'emissive', 'cell'] as const) expect(firstBad(m[key]), `${name} ${key}`).toBe(-1);
      expect(m.positions.length / 3, name).toBe(m.quadCount * 4);
      // The enclosed volume equals the filled cells only if no face is missing, doubled or flipped.
      let volume = 0, wrong = 0;
      for (let i = 0; i < m.indices.length; i += 3) {
        a.fromArray(m.positions, m.indices[i] * 3); b.fromArray(m.positions, m.indices[i + 1] * 3); c.fromArray(m.positions, m.indices[i + 2] * 3);
        volume += a.dot(cross.crossVectors(b, c)) / 6;
        n.fromArray(m.normals, m.indices[i] * 3);
        if (!(cross.crossVectors(b.sub(a), c.sub(a)).dot(n) > 1e-9)) wrong++;
      }
      const [sx, sy, sz] = bone.scale ?? [1, 1, 1];
      expect(wrong, `${name}: degenerate or flipped triangles`).toBe(0);
      expect(volume / (CELL ** 3 * sx * sy * sz) / sculptBone(bone)!.filled, name).toBeCloseTo(1, 2);
    }
  });

  it.each(ids)('%s: is identical every time it is built', (id) => {
    for (const bone of getBoss(id).bones) if (bone.sculpt) expect(meshBone(bone), bone.id).toEqual(cachedMesh(bone));
  });

  it.each(ids)('%s: stays within 18,000 triangles in every state and look', (id) => {
    const def = getBoss(id);
    expect(def.budget).toBeLessThanOrEqual(18000);
    for (const look of def.looks.length ? def.looks : [undefined]) for (const state of statesOf(id)) for (const t of [0, 0.5, 1.4]) {
      const { triangles } = posed(id, t, state, look);
      expect(triangles, `${state} ${look ?? ''}`).toBeGreaterThan(7000);
      expect(triangles, `${state} ${look ?? ''}`).toBeLessThanOrEqual(def.budget);
    }
  });

  it('copies share geometry, but each pulses on its own', () => {
    const a = buildBoss(PRIEST), b = buildBoss(PRIEST), mesh = (r: BossRig, id: string): THREE.Mesh => r.bones.get(id) as THREE.Mesh;
    expect(mesh(a, 'core').geometry).toBe(mesh(b, 'core').geometry);
    expect(mesh(a, 'core').material).not.toBe(mesh(b, 'core').material);
    expect(mesh(a, 'chest').material).toBe(mesh(b, 'chest').material);
  });

  it('bones do not flicker: no two show different colours in one plane at rest', () => {
    interface Quad { bone: string; axis: number; min: number[]; max: number[]; rgb: number[] }
    const v = new THREE.Vector3(), n = new THREE.Vector3(), found: string[] = [];
    for (const id of ids) {
      // The rest skeleton, limbs hanging straight: the worst case, with every lattice aligned.
      const rig = buildBoss(id), planes = new Map<string, Quad[]>(), shared = new Map<string, number>();
      rig.def.bones.forEach((b, i) => { rig.nodes[i].position.set(...b.at); rig.nodes[i].rotation.set(...(b.rest ?? [0, 0, 0])); rig.nodes[i].scale.set(...(b.scale ?? [1, 1, 1])); });
      rig.root.updateWorldMatrix(true, true);
      rig.def.bones.forEach((def, i) => {
        const o = rig.nodes[i];
        if (!(o instanceof THREE.Mesh) || !o.visible || def.effect) return;
        const { position, normal, color } = o.geometry.attributes;
        for (let q = 0; q < position.count; q += 4) {
          n.fromBufferAttribute(normal, q).transformDirection(o.matrixWorld);
          const axis = n.toArray().findIndex((c) => Math.abs(c) > 0.9999);
          if (axis < 0 || n.y < -0.5) continue;
          const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
          for (let k = 0; k < 4; k++) v.fromBufferAttribute(position, q + k).applyMatrix4(o.matrixWorld).toArray().forEach((c, a) => { min[a] = Math.min(min[a], c); max[a] = Math.max(max[a], c); });
          const key = `${axis}${Math.sign(n.getComponent(axis))}:${Math.round(min[axis] * 2000)}`, list = planes.get(key);
          const quad = { bone: o.name, axis, min, max, rgb: [color.getX(q), color.getY(q), color.getZ(q)] };
          if (list) list.push(quad); else planes.set(key, [quad]);
        }
      });
      for (const list of planes.values()) list.forEach((a, i) => {
        for (let j = i + 1; j < list.length; j++) {
          const b = list[j];
          if (a.bone === b.bone || a.rgb.every((c, k) => Math.abs(c - b.rgb[k]) < 0.02)) continue;
          let cells = 1;
          for (let k = 0; k < 3; k++) if (k !== a.axis) cells *= Math.max(0, Math.min(a.max[k], b.max[k]) - Math.max(a.min[k], b.min[k])) / CELL;
          const pair = `${id}: ${[a.bone, b.bone].sort().join(' x ')}`;
          shared.set(pair, (shared.get(pair) ?? 0) + cells);
        }
      });
      found.push(...[...shared].filter(([, cells]) => cells > 4).map(([pair, cells]) => `${pair}: ${cells.toFixed(1)}`));
    }
    expect(found).toEqual([]);
  });
});

// ============================================================================ size

describe('bounding boxes', () => {
  /** [min, max] of the body's width, height over the floor and depth, without weapons and halos. */
  const SIZES: Record<string, [number, number][]> = {
    [APE]: [[1.3, 2.3], [2.1, 2.5], [1, 1.9]],
    [PRIEST]: [[1.3, 2.3], [3.05, 3.4], [0.8, 1.7]],
    [WARLORD]: [[2, 3.5], [3.6, 4], [1.2, 2.2]],
  };
  it.each(ids)('%s has its proper size and is centred', (id) => {
    const box = bounds(posed(id, 0, statesOf(id)[0]), true), size = sizeOf(box).toArray();
    size[1] = box.max.y;
    SIZES[id].forEach(([lo, hi], i) => {
      expect(size[i], 'xyz'[i]).toBeGreaterThanOrEqual(lo);
      expect(size[i], 'xyz'[i]).toBeLessThanOrEqual(hi);
    });
    expect(Math.abs(box.getCenter(new THREE.Vector3()).x)).toBeLessThan(0.3);
  });

  it('they step up in size: ape, priest, warlord', () => {
    const tall = ids.map((id) => bounds(posed(id, 0, statesOf(id)[0]), true).max.y);
    expect(tall[1]).toBeGreaterThan(tall[0] + 0.5);
    expect(tall[2]).toBeGreaterThan(tall[1] + 0.3);
  });

  it('face -Z', () => {
    for (const id of ids) { const rig = buildBoss(id); expect(socket(rig, 'core').z, id).toBeLessThan(worldPos(rig.bones.get('body')!).z - 0.15); }
  });

  it.each(EVERY_POSE)('%s, %s: nothing dips through the floor', (id, state) => {
    for (const look of getBoss(id).looks.length ? getBoss(id).looks : [undefined]) {
      const rig = buildBoss(id, { look });
      for (const t of TIMES) {
        applyPose(rig, t, state);
        const low = bounds(rig, false, 3).min.y;
        expect(low, `t = ${t} ${look ?? ''}`).toBeGreaterThan(-0.1);
        if (!getBoss(id).states[state].airborne && state !== 'knuckle_sprint') expect(low, `t = ${t} ${look ?? ''}`).toBeLessThan(0.07);
      }
    }
  });
});

// ============================================================================ poses

describe('poses', () => {
  it.each(EVERY_POSE)('%s, %s: finite at any time', (id, state) => {
    const rig = buildBoss(id);
    for (const t of [...TIMES, 12.5, -3, 7 * 86400]) {
      applyPose(rig, t, { state, seed: 3 });
      expect(firstBad(matrices(rig)), `t = ${t}`).toBe(-1);
      expect(rig.pulse.value).toBeGreaterThan(0);
      expect(rig.pulse.value).toBeLessThan(3);
    }
  });

  it.each(EVERY_POSE)('%s, %s: depends only on time and state, and moves', (id, state) => {
    const a = buildBoss(id), b = buildBoss(id);
    for (const other of statesOf(id)) applyPose(a, 1.7, other);
    applyPose(a, 0.83, state);
    applyPose(b, 0.83, state);
    expect(matrices(a)).toEqual(matrices(b));
    applyPose(b, 1.01, state);
    expect(matrices(a)).not.toEqual(matrices(b));
  });

  it.each(EVERY_POSE)('%s, %s: has no jumps, and its loop closes', (id, state) => {
    const rig = buildBoss(id), { period } = getBoss(id).states[state], span = period || 3, dt = 1 / 2000;
    const skip = new Set(rig.def.bones.filter((b) => b.effect).map((b) => b.id));
    for (let i = 0; i < 200; i++) {
      const t = (i / 180) * span - dt / 2, at = (time: number): Map<string, number[]> => {
        applyPose(rig, time, state);
        rig.root.updateWorldMatrix(true, true);
        return new Map([...rig.bones].map(([bone, o]) => [bone, [...o.matrixWorld.elements]]));
      };
      // Nothing moves faster than 60 units or radians a second, even at the height of a blow.
      const a = at(t), b = at(t + dt);
      for (const [bone, m] of a) if (!skip.has(bone)) m.forEach((v, k) => { const d = Math.abs(v - b.get(bone)![k]); if (d > 0.03) throw new Error(`${bone}[${k}] jumps ${d.toFixed(3)} at t = ${t.toFixed(3)}`); });
    }
  });

  it('never move the root, which belongs to the caller', () => {
    for (const id of ids) {
      const rig = buildBoss(id);
      rig.root.position.set(4, 5, 6);
      rig.root.rotation.y = 1;
      for (const state of statesOf(id)) applyPose(rig, 1.5, state);
      expect(rig.root.position.toArray()).toEqual([4, 5, 6]);
      expect(rig.root.rotation.y).toBe(1);
    }
  });

  it('reject states and looks a boss does not have', () => {
    expect(() => applyPose(buildBoss(APE), 0, 'march')).toThrow(/march/);
    expect(() => applyPose(buildBoss(APE), 0, 'toString' as BossState)).toThrow(/toString/);
    expect(() => buildBoss(APE, { look: 'spoon' })).toThrow(/spoon/);
  });

  it.each(EVERY_POSE)('%s, %s: fades in from the idle pose without a jump', (id, state) => {
    const idle = statesOf(id)[0], fade = (blend: number): number[] => matrices(posed(id, 0.4, { state, from: { state: idle, t: 2 }, blend }));
    const near = (a: number[], b: number[]): boolean => a.every((v, i) => Math.abs(v - b[i]) < 1e-9);
    expect(near(fade(1), matrices(posed(id, 0.4, state)))).toBe(true);
    const from = posed(id, 2, idle), start = posed(id, 0.4, { state, from: { state: idle, t: 2 }, blend: 0 });
    for (const [bone, o] of from.bones) expect(worldPos(o).distanceTo(worldPos(start.bones.get(bone)!)), bone).toBeLessThan(1e-9);
    let last = fade(0);
    for (let i = 1; i <= 25; i++) {
      const next = fade(i / 25);
      expect(next.every((v, k) => Number.isFinite(v) && Math.abs(v - last[k]) <= 1), `step ${i}`).toBe(true);
      last = next;
    }
  });
});

// ============================================================================ the fights

describe('mountain white ape', () => {
  it('sprints on its knuckles without sliding', () => {
    const rig = buildBoss(APE, { look: 'bare' }), low = { handL: 0, handR: 0, footL: 0, footR: 0 };
    for (let i = 0; i < 60; i++) {
      const d = (i / 60) * 2.3 + 0.011, e = 0.002, at = (distance: number, k: string): THREE.Vector3 => { applyPose(rig, 0, { state: 'knuckle_sprint', distance }); return socket(rig, k); };
      for (const k of Object.keys(low) as (keyof typeof low)[]) {
        const a = at(d, k), b = at(d + e, k), floor = k.startsWith('hand') ? 3 * CELL - 0.1 : 0;
        if (Math.abs(a.y - floor) > 0.004 || Math.abs(a.y - b.y) > 1e-5) continue;
        low[k]++;
        expect(Math.abs(b.z - a.z - e), `${k} at ${d.toFixed(2)}`).toBeLessThan(e * 0.1);
      }
    }
    for (const n of Object.values(low)) expect(n).toBeGreaterThan(8);
  });

  it('bounds: there are moments with everything off the floor', () => {
    const heights = Array.from({ length: 40 }, (_, i) => bounds(posed(APE, 0, { state: 'knuckle_sprint', distance: (i / 40) * 2.3 }, 'bare'), true, 3).min.y);
    expect(Math.max(...heights)).toBeGreaterThan(0.05);
  });

  it('leaps clear of the floor, turns right over once and lands on his feet', () => {
    const { period, strikes } = getBoss(APE).states.acrobatic_leap, head: number[] = [];
    let high = 0, turned = 0, before: THREE.Vector3 | null = null;
    for (let i = 0; i <= 90; i++) {
      const rig = posed(APE, (i / 90.01) * period, 'acrobatic_leap'), up = new THREE.Vector3(0, 1, 0).transformDirection((worldPos(rig.bones.get('body')!), rig.bones.get('body')!.matrixWorld));
      high = Math.max(high, bounds(rig, true, 5).min.y);
      head.push(up.y);
      if (before) turned += Math.atan2(before.y * up.z - before.z * up.y, before.y * up.y + before.z * up.z);
      before = up;
    }
    expect(high).toBeGreaterThan(0.8);
    expect(Math.min(...head)).toBeLessThan(-0.9);
    expect(Math.abs(turned)).toBeCloseTo(Math.PI * 2, 1);
    const landed = posed(APE, strikes![0], 'acrobatic_leap');
    for (const k of ['footR', 'footL']) expect(socket(landed, k).y, k).toBeLessThan(0.03);
  });

  it('winds up with both hands on the staff over his head, then brings it down', () => {
    const { period, strikes } = getBoss(APE).states.slam_windup;
    const up = posed(APE, period * 0.55, 'slam_windup'), down = posed(APE, strikes![0], 'slam_windup');
    for (const hand of ['handR', 'handL']) {
      expect(socket(up, hand).y, hand).toBeGreaterThan(socket(up, 'head').y + 0.1);
      for (const rig of [up, down]) expect(offShaft(rig, hand, 'staffButt', 'staffTip'), hand).toBeLessThan(0.05);
    }
    expect(socket(down, 'staffTip').y).toBeLessThan(0.45);
    expect(socket(up, 'staffTip').y).toBeGreaterThan(2);
  });

  it('strikes forward on every beat of the flurry', () => {
    const { strikes } = getBoss(APE).states.flurry_strike;
    expect(strikes!.length).toBeGreaterThanOrEqual(3);
    for (const t of strikes!) { const rig = posed(APE, t, 'flurry_strike'); expect(Math.min(socket(rig, 'handR').z, socket(rig, 'handL').z), `t = ${t}`).toBeLessThan(-0.95); }
  });

  it('carries the staff, a boulder, or nothing', () => {
    const shown = (look: string): string[] => { const rig = posed(APE, 0, 'idle', look); return ['staff', 'boulder'].filter((b) => rig.bones.get(b)!.visible); };
    expect([shown('staff'), shown('boulder'), shown('bare')]).toEqual([['staff'], ['boulder'], []]);
  });
});

/** How far a hand is from the line between two sockets. */
function offShaft(rig: BossRig, hand: string, a: string, b: string): number {
  const line = new THREE.Line3(socket(rig, a), socket(rig, b)), h = socket(rig, hand);
  return line.closestPointToPoint(h, true, new THREE.Vector3()).distanceTo(h);
}

describe('crimson eclipse priest', () => {
  it('always hovers clear of the floor', () => {
    for (const state of statesOf(PRIEST)) for (const t of TIMES) expect(bounds(posed(PRIEST, t, state), true, 3).min.y, `${state} ${t}`).toBeGreaterThan(0.02);
    expect(bounds(posed(PRIEST, 0, 'hover_idle'), true).min.y).toBeGreaterThan(0.2);
  });

  it('turns his two halos against each other, behind his shoulders', () => {
    const turn = (id: string, t: number): number => { const x = new THREE.Vector3(1, 0, 0).applyQuaternion(posed(PRIEST, t, 'hover_idle').bones.get(id)!.quaternion); return Math.atan2(x.y, x.x); };
    expect(turn('haloRed', 0.5) - turn('haloRed', 0.3)).toBeGreaterThan(0.05);
    expect(turn('haloCyan', 0.5) - turn('haloCyan', 0.3)).toBeLessThan(-0.05);
    const rig = buildBoss(PRIEST);
    for (const id of ['haloRed', 'haloCyan']) { expect(worldPos(rig.bones.get(id)!).z).toBeGreaterThan(0.3); expect(rig.bones.get(id)).toBeInstanceOf(THREE.Mesh); }
  });

  it('fires the beam forward from between his hands at the strike, and only then', () => {
    const [strike] = getBoss(PRIEST).states.eclipse_beam.strikes!, before = posed(PRIEST, strike - 0.25, 'eclipse_beam'), firing = posed(PRIEST, strike + 0.3, 'eclipse_beam');
    expect(before.bones.get('beam')!.visible).toBe(false);
    expect(firing.bones.get('beam')!.visible).toBe(true);
    const from = socket(firing, 'cast'), to = socket(firing, 'beamEnd'), mid = socket(firing, 'handR').add(socket(firing, 'handL')).multiplyScalar(0.5);
    expect(from.distanceTo(mid)).toBeLessThan(0.6);
    expect(to.z).toBeLessThan(from.z - 2.5);
    expect(Math.abs(to.y - from.y)).toBeLessThan(0.1);
  });

  it('rings himself with six tablets', () => {
    const out = (t: number): string[] => { const rig = posed(PRIEST, t, 'summon_runes'); return [...rig.bones.keys()].filter((b) => /^rune\d$/.test(b) && rig.bones.get(b)!.visible); };
    expect(out(0)).toHaveLength(0);
    expect(out(1.8)).toHaveLength(6);
  });

  it('blinks: drawn to a thread at the strike, whole again after', () => {
    const { strikes, period } = getBoss(PRIEST).states.blink_recoil, width = (t: number): number => sizeOf(bounds(posed(PRIEST, t, 'blink_recoil'), true)).x;
    expect(width(strikes![0])).toBeLessThan(0.45);
    expect(width(period * 0.6)).toBeGreaterThan(1.3);
  });
});

describe('jade-armoured warlord', () => {
  it('marches without sliding, one foot always down', () => {
    const rig = buildBoss(WARLORD);
    for (let i = 0; i < 48; i++) {
      const d = (i / 48) * 2.4 + 0.007, e = 0.002, feet = (distance: number): THREE.Vector3[] => { applyPose(rig, 0, { state: 'march', distance }); return [socket(rig, 'footR'), socket(rig, 'footL')]; };
      const a = feet(d), b = feet(d + e), planted = a.filter((f, k) => f.y < 0.004 && Math.abs(b[k].y - f.y) < 1e-5 && Math.abs(b[k].z - f.z - e) < e * 0.1);
      expect(planted.length, `distance ${d.toFixed(2)}`).toBeGreaterThanOrEqual(1);
    }
  });

  it('keeps both hands on the halberd through the blow', () => {
    for (const [state, from, to] of [['halberd_sweep', 0.2, 0.47], ['overhead_cleave', 0.16, 0.74]] as const) {
      const { period } = getBoss(WARLORD).states[state];
      for (let u = from; u <= to; u += 0.02) { const rig = posed(WARLORD, u * period, state); for (const hand of ['handR', 'handL']) expect(offShaft(rig, hand, 'halberdButt', 'halberdTip'), `${state} ${hand} ${u.toFixed(2)}`).toBeLessThan(0.06); }
    }
  });

  it('sweeps from his right, past the front, to his left', () => {
    const { period, strikes } = getBoss(WARLORD).states.halberd_sweep, tip = (t: number): THREE.Vector3 => socket(posed(WARLORD, t, 'halberd_sweep'), 'blade');
    expect(tip(period * 0.38).x).toBeGreaterThan(1.5);
    expect(tip(strikes![0]).z).toBeLessThan(-1.8);
    expect(tip(period * 0.6).x).toBeLessThan(-1);
  });

  it('cleaves from over his head to the floor', () => {
    const { period, strikes } = getBoss(WARLORD).states.overhead_cleave, blade = (t: number): THREE.Vector3 => socket(posed(WARLORD, t, 'overhead_cleave'), 'blade');
    expect(blade(period * 0.38).y).toBeGreaterThan(3.8);
    expect(blade(strikes![0] + 0.06).y).toBeLessThan(0.6);
    expect(blade(strikes![0]).z).toBeLessThan(-1.8);
  });

  it('opens the spirit shield in front of him, and folds it away otherwise', () => {
    const panes = ['paneC', 'paneU', 'paneD', 'paneR', 'paneL'], open = (rig: BossRig): number => panes.filter((p) => rig.bones.get(p)!.visible).length;
    for (const state of statesOf(WARLORD)) expect(open(posed(WARLORD, 0.5, state)), state).toBe(state === 'shield_brace' ? 5 : 0);
    const rig = posed(WARLORD, 0.5, 'shield_brace'), box = new THREE.Box3();
    rig.root.updateWorldMatrix(true, true);
    for (const p of panes) box.expandByObject(rig.bones.get(p)!, true);
    const size = sizeOf(box);
    expect(size.x).toBeGreaterThan(1.7);
    expect(size.y).toBeGreaterThan(2.4);
    // It stands between the foe and every part of his trunk and arms.
    for (const part of ['chest', 'head', 'foreL', 'handL', 'coreRing']) expect(box.min.z, part).toBeLessThan(worldPos(rig.bones.get(part)!).z - 0.1);
    const core = socket(rig, 'core');
    expect(core.x > box.min.x && core.x < box.max.x && core.y > box.min.y && core.y < box.max.y).toBe(true);
    expect(rig.weakPoints()).toHaveLength(0);
  });

  it('unfolds the shield as the pose fades in', () => {
    const width = (blend: number): number => posed(WARLORD, 0, { state: 'shield_brace', from: { state: 'idle' }, blend }).bones.get('paneC')!.scale.x;
    expect(width(0.1)).toBeLessThan(width(0.5));
    expect(width(0.5)).toBeLessThan(width(0.9));
  });
});

// ============================================================================ combat data

describe('hit boxes and weak points', () => {
  it.each(EVERY_POSE)('%s, %s: boxes follow the body and wrap the weak points', (id, state) => {
    const rig = buildBoss(id);
    rig.root.position.set(20, 0, -7);
    rig.root.rotation.y = 0.8;
    for (const t of [0, 0.8, 1.6]) {
      applyPose(rig, t, state);
      const hit = rig.hitBounds(), seen = bounds(rig, true, 3);
      expect([...hit.min.toArray(), ...hit.max.toArray()].every(Number.isFinite)).toBe(true);
      const a = sizeOf(hit), b = sizeOf(seen);
      for (const k of ['x', 'y', 'z'] as const) {
        expect(a[k], k).toBeGreaterThan(b[k] * 0.5);
        expect(a[k], k).toBeLessThan(b[k] * 1.3 + 0.15);
      }
      for (const { def, sphere } of rig.weakPoints()) expect(rig.hitBoxes.some((h) => rig.hitBox(h.id).distanceToPoint(sphere.center) < (def.socket === 'cast' ? 0.9 : sphere.radius)), def.socket).toBe(true);
    }
  });

  it('a staggered boss opens up its head', () => {
    for (const id of ids) {
      expect(posed(id, 0.4, 'stagger').weakPoints().map((w) => w.def.socket), id).toContain('head');
      expect(posed(id, 0.4, statesOf(id)[0]).weakPoints().map((w) => w.def.socket), id).toEqual(['core']);
    }
  });

  it('rejects unknown hit boxes', () => expect(() => buildBoss(APE).hitBox('tail')).toThrow(/tail/));
});

// ============================================================================ surfaces

describe('materials', () => {
  it('pulsing bones multiply the entity glow; the rest keep the shared material', () => {
    const material = createEntityMaterial(), rig = buildBoss(WARLORD, { material });
    const core = (rig.bones.get('core') as THREE.Mesh).material as THREE.Material;
    expect((rig.bones.get('chest') as THREE.Mesh).material).toBe(material);
    expect(core).not.toBe(material);
    const { lambert } = THREE.ShaderLib, shader = { uniforms: {} as Record<string, { value: unknown }>, vertexShader: lambert.vertexShader, fragmentShader: lambert.fragmentShader };
    core.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, null as unknown as THREE.WebGLRenderer);
    expect(shader.fragmentShader).toMatch(/uEmissive \* uPulse/);
    applyPose(rig, 1.2, 'overhead_cleave');
    expect(shader.uniforms.uPulse.value).toBe(rig.pulse.value);
  });

  it('shield panes are see-through and cast no shadow', () => {
    const pane = buildBoss(WARLORD).bones.get('paneC') as THREE.Mesh, m = pane.material as THREE.Material;
    expect(m.transparent && m.opacity < 1 && !m.depthWrite).toBe(true);
    expect(pane.castShadow).toBe(false);
  });

  it('every boss glows somewhere; lights are optional and follow the pulse', () => {
    const lamps = (r: BossRig): THREE.PointLight[] => { const out: THREE.PointLight[] = []; r.root.traverse((o) => { if (o instanceof THREE.PointLight) out.push(o); }); return out; };
    for (const id of ids) {
      expect(getBoss(id).bones.some((b) => b.pulse && cachedMesh(b)!.emissive.some((e) => e > 0.5)), id).toBe(true);
      const lit = buildBoss(id, { lights: true });
      expect(lamps(buildBoss(id))).toHaveLength(0);
      applyPose(lit, 0.9, statesOf(id)[2]);
      const want = getBoss(id).lights!.reduce((n, l) => n + l.intensity * lit.pulse.value, 0);
      expect(lamps(lit).reduce((n, l) => n + l.intensity, 0)).toBeCloseTo(want, 5);
    }
  });
});
