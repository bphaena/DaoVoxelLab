/**
 * The boss pack: data, geometry, poses, phases, hit boxes and weak points. Headless: three.js is
 * only used for its matrices, never for a renderer.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  BOSSES, PoseBuffer, TREE_BOSS_FORMS, applyPose, buildBoss, defaultState, evaluate, getBoss,
  type BossBone, type BossPose, type BossPoseInput, type BossRig, type BossState, type CocoonStage,
} from '../src/voxel/bosses';
import { CELL, cachedMesh, createEntityMaterial, meshBone, sculptBone } from '../src/voxel/entities';

const ids = BOSSES.map((b) => b.id);
const DRAGON = 'sky_breaker_dragon', GRUB = 'silk_wurm_caterpillar', COCOON = 'spirit_cocoon', BUTTERFLY = 'monarch_spirit_butterfly', WASP = 'bomber_wasp', SPIDER = 'canopy_spider';
const AIRBORNE: Record<string, string[]> = { [DRAGON]: ['air_hover', 'air_dive', 'breath'], [BUTTERFLY]: ['air_hover', 'wing_gust', 'dive'], [WASP]: ['buzz', 'armed'] };
const TIMES = [0, 0.21, 0.47, 0.8, 1.13, 1.6, 2.05, 2.7];

/** Every look a boss can have: each state in each stage. */
const posesOf = (id: string): BossPose[] => {
  const def = getBoss(id), stages = def.stages.length ? def.stages : [undefined];
  return Object.keys(def.states).flatMap((state) => stages.map((stage) => ({ state: state as BossState, stage: stage as CocoonStage | undefined })));
};
const EVERY_POSE = ids.flatMap((id) => posesOf(id).map((pose): [string, string, BossPose] => [id, [pose.state, pose.stage].filter(Boolean).join(' '), pose]));
const MESHED = BOSSES.flatMap((d) => d.bones.filter((b) => b.sculpt).map((b): [string, BossBone] => [`${d.id}/${b.id}`, b]));

/** Exact world bounds of what is visible. */
function bounds(root: THREE.Object3D, every = 1): THREE.Box3 {
  root.updateWorldMatrix(true, true);
  const box = new THREE.Box3(), v = new THREE.Vector3();
  root.traverseVisible((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const pos = o.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i += every) box.expandByPoint(v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld));
  });
  return box;
}
const sizeOf = (box: THREE.Box3): THREE.Vector3 => box.getSize(new THREE.Vector3());
const worldPos = (o: THREE.Object3D): THREE.Vector3 => (o.updateWorldMatrix(true, false), o.getWorldPosition(new THREE.Vector3()));
const posed = (id: string, t: number, pose: BossPoseInput): BossRig => { const rig = buildBoss(id); applyPose(rig, t, pose); return rig; };
const wingspan = (rig: BossRig): number => worldPos(rig.sockets.get('wingtipR')!).distanceTo(worldPos(rig.sockets.get('wingtipL')!));
const firstBad = (list: ArrayLike<number>): number => Array.prototype.findIndex.call(list, (n: number) => !Number.isFinite(n));
function matrices(rig: BossRig): number[] {
  rig.root.updateWorldMatrix(true, true);
  const out: number[] = [rig.pulse.value];
  rig.root.traverse((o) => out.push(o.visible ? 1 : 0, ...o.matrixWorld.elements));
  return out;
}

// ============================================================================ data

describe('catalog', () => {
  it('has the six rigs with the states their fights need', () => {
    expect(Object.fromEntries(BOSSES.map((b) => [b.id, Object.keys(b.states)]))).toEqual({
      [DRAGON]: ['ground_idle', 'ground_lunge', 'air_hover', 'air_dive', 'breath'],
      [GRUB]: ['idle', 'crawl', 'rear'],
      [COCOON]: ['pulse'],
      [BUTTERFLY]: ['air_hover', 'wing_gust', 'dive'],
      [WASP]: ['buzz', 'armed'],
      [SPIDER]: ['idle', 'walk', 'lunge'],
    });
    expect(getBoss(COCOON).stages).toEqual(['intact', 'cracked', 'bursting']);
    expect(() => getBoss('kraken')).toThrow(/kraken/);
  });

  it.each(ids)('%s: a clean hierarchy, and everything that names a bone or socket finds it', (id) => {
    const def = getBoss(id), seen = new Set<string>();
    for (const b of def.bones) {
      expect(seen.has(b.id), `duplicate ${b.id}`).toBe(false);
      if (b.parent !== undefined) expect(seen.has(b.parent), `${b.id} -> ${b.parent}`).toBe(true);
      for (const s of b.stages ?? []) expect(def.stages).toContain(s);
      seen.add(b.id);
    }
    expect(def.bones.filter((b) => b.parent === undefined).map((b) => b.id)).toEqual(['body']);
    const sockets = new Set(def.sockets.map((s) => s.id));
    expect(sockets.size).toBe(def.sockets.length);
    for (const s of def.sockets) expect(seen.has(s.bone!), `socket ${s.id}`).toBe(true);
    for (const w of def.weakPoints) {
      expect(sockets.has(w.socket), `weak point ${w.socket}`).toBe(true);
      for (const s of w.states ?? []) expect(Object.keys(def.states)).toContain(s);
      for (const s of w.stages ?? []) expect(def.stages).toContain(s);
    }
    for (const l of def.lights ?? []) expect(sockets.has(l.socket)).toBe(true);
    expect(new Set(def.hitBoxes.map((h) => h.id)).size).toBe(def.hitBoxes.length);
    for (const h of def.hitBoxes) expect(seen.has(h.bone), `hit box ${h.id}`).toBe(true);
    for (const [name, s] of Object.entries(def.states)) if (s.strikeAt !== undefined) expect(s.strikeAt <= s.period && s.strikeAt > 0, name).toBe(true);
  });

  it('pairs match: every right-hand bone has a mirrored left twin', () => {
    for (const def of BOSSES) {
      const byId = new Map(def.bones.map((b) => [b.id, b]));
      for (const b of def.bones) {
        if (!b.id.endsWith('R') || b.id === 'petalR' || b.id === 'weaveR' || b.id === 'brokenR') continue;
        const twin = byId.get(`${b.id.slice(0, -1)}L`)!;
        expect(twin, `${def.id}/${b.id}`).toBeDefined();
        expect(twin.at[0]).toBeCloseTo(-b.at[0], 9);
        if (b.sculpt) expect(sculptBone(twin)!.filled, b.id).toBe(sculptBone(b)!.filled);
      }
    }
  });

  it('keeps the data modules free of three.js, the DOM, clocks and unseeded randomness', () => {
    const raw = import.meta.glob(['../src/voxel/bosses/**/*.ts', '!**/rig.ts', '!**/material.ts', '!../src/voxel/bosses/index.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(raw).length).toBe(11);
    for (const [file, src] of Object.entries(raw)) {
      const code = src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|\s)\/\/[^\n]*/g, '$1');
      expect(code, file).not.toMatch(/from\s+['"]three|from\s+['"][^'"]*\/(rig|material)['"]|from\s+['"][^'"]*\/entities['"]|\bdocument\b|\bwindow\s*\.|Math\.random|Date\.now|new Date|performance\./);
    }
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

  it('copies share geometry, but each pulses on its own', () => {
    const a = buildBoss(WASP), b = buildBoss(WASP), mesh = (r: BossRig, id: string): THREE.Mesh => r.bones.get(id) as THREE.Mesh;
    expect(mesh(a, 'abdomen').geometry).toBe(mesh(b, 'abdomen').geometry);
    expect(mesh(a, 'abdomen').material).not.toBe(mesh(b, 'abdomen').material);
    expect(mesh(a, 'thorax').material).toBe(mesh(b, 'thorax').material);
  });

  it('stays within its triangle budget in every stage', () => {
    for (const id of ids) {
      const rig = buildBoss(id), { budget, stages } = rig.def;
      expect(budget).toBeLessThanOrEqual(33000);
      for (const pose of posesOf(id)) {
        applyPose(rig, 0, pose);
        expect(rig.triangles, `${id} ${pose.stage ?? ''}`).toBeGreaterThan(1000);
        expect(rig.triangles, `${id} ${pose.stage ?? ''}`).toBeLessThanOrEqual(budget);
      }
      expect(rig.triangles).toBeGreaterThan(stages.length ? 0 : budget * 0.5);
    }
  });

  it('bones do not flicker: no two show different colours in one plane', () => {
    interface Quad { bone: string; axis: number; min: number[]; max: number[]; rgb: number[] }
    const v = new THREE.Vector3(), n = new THREE.Vector3(), found: string[] = [];
    for (const id of ids) for (const pose of posesOf(id).slice(0, id === COCOON ? 3 : 1)) {
      const rig = posed(id, 0, pose), planes = new Map<string, Quad[]>(), shared = new Map<string, number>();
      rig.root.updateWorldMatrix(true, true);
      rig.root.traverseVisible((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const { position, normal, color } = o.geometry.attributes;
        for (let q = 0; q < position.count; q += 4) {
          n.fromBufferAttribute(normal, q).transformDirection(o.matrixWorld);
          const axis = n.toArray().findIndex((c) => Math.abs(c) > 0.9999);
          if (axis < 0 || n.y < -0.5) continue;
          const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
          for (let i = 0; i < 4; i++) v.fromBufferAttribute(position, q + i).applyMatrix4(o.matrixWorld).toArray().forEach((c, k) => { min[k] = Math.min(min[k], c); max[k] = Math.max(max[k], c); });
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
          const pair = `${id} ${pose.stage ?? ''}: ${[a.bone, b.bone].sort().join(' x ')}`;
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
  /** [state, t, [min, max] of width, height and length in world units]. */
  const SIZES: Record<string, [BossState, number, [number, number][]]> = {
    [DRAGON]: ['ground_idle', 0, [[1.8, 4], [3.6, 5.2], [7.5, 9.2]]],
    [GRUB]: ['idle', 0, [[1.7, 2.3], [2, 3], [5, 6.2]]],
    [COCOON]: ['pulse', 0, [[2, 3], [3.4, 3.8], [2, 3]]],
    [BUTTERFLY]: ['air_hover', 0.9, [[6, 7.1], [2, 7], [3, 7]]],
    [WASP]: ['buzz', 0, [[1.2, 2], [0.8, 1.5], [1.2, 1.7]]],
    [SPIDER]: ['idle', 0, [[2, 2.5], [1.1, 1.7], [2, 2.8]]],
  };

  it.each(ids)('%s has its proper size and is centred', (id) => {
    const [state, t, limits] = SIZES[id], box = bounds(posed(id, t, state).root), size = sizeOf(box).toArray();
    limits.forEach(([lo, hi], i) => {
      expect(size[i], 'xyz'[i]).toBeGreaterThanOrEqual(lo);
      expect(size[i], 'xyz'[i]).toBeLessThanOrEqual(hi);
    });
    expect(Math.abs(box.getCenter(new THREE.Vector3()).x)).toBeLessThan(0.45);
  });

  it('the dragon spreads about ten voxels of wing', () => {
    const widest = Math.max(...TIMES.map((t) => sizeOf(bounds(posed(DRAGON, t, 'air_hover').root, 3)).x));
    expect(widest).toBeGreaterThan(9.5);
    expect(widest).toBeLessThan(10.8);
  });

  it('a wasp is about 1.3 voxels from brow to sting', () => {
    const rig = posed(WASP, 0, 'buzz');
    const brow = new THREE.Vector3(0, 0, -5 * CELL).applyMatrix4((worldPos(rig.bones.get('head')!), rig.bones.get('head')!.matrixWorld));
    const length = brow.distanceTo(worldPos(rig.sockets.get('stinger')!));
    expect(length).toBeGreaterThan(1.2);
    expect(length).toBeLessThan(1.6);
  });

  it.each(EVERY_POSE)('%s, %s: never dips through the floor, and grounded ones stand on it', (id, _name, pose) => {
    const rig = buildBoss(id);
    for (const t of TIMES) {
      applyPose(rig, t, pose);
      const low = bounds(rig.root, 3).min.y;
      expect(low, `t = ${t}`).toBeGreaterThan(-0.07);
      if (!AIRBORNE[id]?.includes(pose.state)) expect(low, `t = ${t}`).toBeLessThan(0.07);
    }
  });

  it('faces -Z', () => {
    for (const id of ids.filter((i) => i !== COCOON)) {
      const rig = buildBoss(id);
      expect(worldPos(rig.bones.get('head')!).z, id).toBeLessThan(worldPos(rig.bones.get('body')!).z - 0.15);
    }
  });
});

// ============================================================================ poses

describe('poses', () => {
  it.each(EVERY_POSE)('%s, %s: finite at any time', (id, _name, pose) => {
    const rig = buildBoss(id);
    for (const t of [...TIMES, 12.5, -3, 7 * 86400]) {
      applyPose(rig, t, { ...pose, seed: 3 });
      expect(firstBad(matrices(rig)), `t = ${t}`).toBe(-1);
      expect(rig.pulse.value).toBeGreaterThan(0);
      expect(rig.pulse.value).toBeLessThan(3);
      for (const s of rig.buffer.scales) expect(s).toBeGreaterThan(0);
    }
  });

  it.each(EVERY_POSE)('%s, %s: depends only on time and state, and moves', (id, _name, pose) => {
    const a = buildBoss(id), b = buildBoss(id);
    for (const other of posesOf(id)) applyPose(a, 1.7, other);
    applyPose(a, 0.83, pose);
    applyPose(b, 0.83, pose);
    expect(matrices(a)).toEqual(matrices(b));
    applyPose(b, 1.01, pose);
    expect(matrices(a)).not.toEqual(matrices(b));
  });

  it.each(EVERY_POSE)('%s, %s: has no jumps', (id, _name, pose) => {
    const def = getBoss(id), a = new PoseBuffer(def.bones), b = new PoseBuffer(def.bones), dt = 1 / 2000;
    // Everything but the wasp's wingbeat is slow; a loop must also close on itself.
    const period = def.states[pose.state].period || 3, limit = id === WASP ? 0.06 : 0.035;
    for (let i = 0; i < 240; i++) {
      const t = (i / 200) * period - dt / 2;
      evaluate(def, t, { ...pose, distance: t }, a);
      evaluate(def, t + dt, { ...pose, distance: t + dt }, b);
      def.bones.forEach((bone, k) => {
        for (let c = 0; c < 6; c++) {
          const d = Math.abs(a.offsets[k * 6 + c] - b.offsets[k * 6 + c]), wrapped = c < 3 ? Math.min(d, Math.abs(d - Math.PI * 2)) : d;
          // The armed wasp's loop ends in its detonation, so it alone may restart with a jolt.
          if (id === WASP && pose.state === 'armed' && Math.abs(t / period - Math.round(t / period)) < 0.001) continue;
          if (wrapped > limit) throw new Error(`${bone.id}[${c}] jumps ${wrapped.toFixed(3)} at t = ${t.toFixed(3)}`);
        }
      });
    }
  });

  it('never moves the root, which belongs to the caller', () => {
    for (const id of ids) {
      const rig = buildBoss(id);
      rig.root.position.set(4, 5, 6);
      rig.root.rotation.y = 1;
      for (const pose of posesOf(id)) applyPose(rig, 1.5, pose);
      expect(rig.root.position.toArray()).toEqual([4, 5, 6]);
      expect(rig.root.rotation.y).toBe(1);
    }
  });

  it('rejects states and stages a boss does not have', () => {
    expect(() => applyPose(buildBoss(SPIDER), 0, 'air_dive')).toThrow(/air_dive/);
    expect(() => applyPose(buildBoss(SPIDER), 0, { state: 'idle', stage: 'cracked' })).toThrow(/cracked/);
    expect(() => applyPose(buildBoss(SPIDER), 0, 'toString' as BossState)).toThrow(/toString/);
  });

  it('seeds put a swarm out of step', () => {
    expect(matrices(posed(WASP, 1, { state: 'buzz', seed: 1 }))).not.toEqual(matrices(posed(WASP, 1, { state: 'buzz', seed: 2 })));
  });

  it('a cross-fade starts at the old pose, ends at the new one and never jumps', () => {
    const fade = (blend: number): number[] => matrices(posed(DRAGON, 1, { state: 'air_hover', from: { state: 'ground_idle', t: 2 }, blend }));
    expect(fade(0)).toEqual(matrices(posed(DRAGON, 2, 'ground_idle')));
    expect(fade(1)).toEqual(matrices(posed(DRAGON, 1, 'air_hover')));
    let last = fade(0);
    for (let i = 1; i <= 40; i++) {
      const next = fade(i / 40);
      expect(next.every((v, k) => Number.isFinite(v) && Math.abs(v - last[k]) < 0.55), `step ${i}`).toBe(true);
      last = next;
    }
  });
});

// ============================================================================ the fights

describe('sky-breaker dragon', () => {
  const states = getBoss(DRAGON).states;

  it('phase 1 is on the floor with folded wings, phase 2 in the air with spread ones', () => {
    for (const [state, { phase }] of Object.entries(states)) for (const t of TIMES) {
      const rig = posed(DRAGON, t, state as BossState), feet = ['footFL', 'footFR', 'footBL', 'footBR'].map((f) => rig.hitBox(f).min.y);
      if (phase === 1) {
        expect(wingspan(rig), `${state} ${t}`).toBeLessThan(4);
        for (const y of feet) expect(Math.abs(y), `${state} ${t}`).toBeLessThan(0.1);
      } else {
        expect(wingspan(rig), `${state} ${t}`).toBeGreaterThan(5);
        for (const y of feet) expect(y, `${state} ${t}`).toBeGreaterThan(0.5);
      }
    }
  });

  it('opens its wings steadily as it leaves the floor', () => {
    const spans = [0, 0.25, 0.5, 0.75, 1].map((blend) => wingspan(posed(DRAGON, 0, { state: 'air_hover', from: { state: 'ground_idle' }, blend })));
    // A little of the reach is swept forward again at the very end.
    for (let i = 1; i < spans.length; i++) expect(spans[i]).toBeGreaterThan(spans[i - 1] - 0.5);
    expect(spans[4]).toBeGreaterThan(spans[0] * 3);
  });

  it('lunges forward with open jaws, biting at strikeAt', () => {
    const { strikeAt } = states.ground_lunge, mouth = (t: number): number => worldPos(posed(DRAGON, t, 'ground_lunge').sockets.get('mouth')!).z;
    expect(mouth(strikeAt!)).toBeLessThan(mouth(0) - 0.8);
    expect(mouth(0.6)).toBeGreaterThan(mouth(strikeAt!) + 1.5);
    expect(posed(DRAGON, 0.42 * 1.8, 'ground_lunge').bones.get('jaw')!.rotation.x).toBeLessThan(-0.7);
  });

  it('sways its tail in a travelling wave', () => {
    const yaw = (i: number, t: number): number => posed(DRAGON, t, 'ground_idle').bones.get(`tail${i}`)!.rotation.y;
    expect(Math.abs(yaw(7, 0.5) - yaw(7, 1.5))).toBeGreaterThan(0.05);
    expect(yaw(1, 1)).not.toBeCloseTo(yaw(5, 1), 2);
  });

  it('breathes fire: throat blazing, weak point open, ember out of the jaws', () => {
    const at = states.breath.strikeAt! + 0.3, rig = posed(DRAGON, at, 'breath'), calm = posed(DRAGON, at, 'air_hover');
    expect(rig.pulse.value).toBeGreaterThan(calm.pulse.value);
    expect(rig.weakPoints().map((w) => w.def.socket)).toEqual(['core', 'throat']);
    expect(calm.weakPoints().map((w) => w.def.socket)).toEqual(['core']);
    expect(rig.bones.get('ember')!.scale.x).toBeGreaterThan(0.8);
    expect(calm.bones.get('ember')!.scale.x).toBeLessThan(0.2);
  });
});

describe('the tree boss', () => {
  it('counts its phases across three bodies', () => {
    expect(TREE_BOSS_FORMS.map((id) => [...new Set(Object.values(getBoss(id).states).map((s) => s.phase))])).toEqual([[1], [2], [3]]);
    expect(getBoss(WASP).states[defaultState(getBoss(WASP))].phase).toBe(2);
  });

  it('the caterpillar undulates and rears', () => {
    const heights = (t: number): number[] => { const rig = posed(GRUB, t, 'crawl'); return [1, 2, 3, 4, 5].map((n) => worldPos(rig.bones.get(`sac${n}`)!).y); };
    const y = heights(0.5);
    expect(Math.max(...y) - Math.min(...y)).toBeGreaterThan(0.1);
    expect(heights(0.5)).not.toEqual(heights(0.9));
    const head = (t: number): number => worldPos(posed(GRUB, t, 'rear').bones.get('head')!).y;
    expect(head(1.1)).toBeGreaterThan(head(0) + 0.8);
  });

  it('the cocoon shows one skin per stage, and opens as it bursts', () => {
    const shown = (stage: CocoonStage): string[] => { const rig = posed(COCOON, 0.4, { state: 'pulse', stage }); return rig.def.bones.filter((b, i) => b.stages && rig.nodes[i].visible).map((b) => b.id); };
    expect(shown('intact')).toEqual(expect.arrayContaining(['weaveF', 'paneF']));
    expect(shown('intact').some((b) => /broken|shard/.test(b))).toBe(false);
    expect(shown('cracked')).toEqual(expect.arrayContaining(['brokenF', 'paneF']));
    expect(shown('cracked').some((b) => /weave|shard/.test(b))).toBe(false);
    expect(shown('bursting')).toEqual(expect.arrayContaining(['brokenF', 'shard0']));
    expect(shown('bursting').some((b) => /weave|pane/.test(b))).toBe(false);
    const width = (stage: CocoonStage): number => sizeOf(bounds(posed(COCOON, 0.4, { state: 'pulse', stage }).bones.get('petalR')!)).x;
    expect(width('bursting')).toBeGreaterThan(width('cracked') * 1.3);
  });

  it('the cocoon beats faster the worse it is hurt, and only then can its heart be hit', () => {
    const beats = (stage: CocoonStage): number => {
      const g = Array.from({ length: 1201 }, (_, i) => { const p = new PoseBuffer(getBoss(COCOON).bones); evaluate(getBoss(COCOON), i / 100, { state: 'pulse', stage }, p); return p.glow; });
      return g.filter((v, i) => i > 0 && i < g.length - 1 && v > g[i - 1] && v >= g[i + 1]).length;
    };
    expect(beats('cracked')).toBeGreaterThan(beats('intact'));
    expect(beats('bursting')).toBeGreaterThan(beats('cracked'));
    expect(posed(COCOON, 0, { state: 'pulse' }).weakPoints()).toHaveLength(0);
    expect(posed(COCOON, 0, { state: 'pulse', stage: 'cracked' }).weakPoints()).toHaveLength(1);
  });

  it('the butterfly beats both wing pairs, the hindwings following', () => {
    const roll = (id: string, t: number): number => posed(BUTTERFLY, t, 'air_hover').bones.get(id)!.rotation.z;
    for (const t of TIMES) {
      expect(roll('wingUpL', t)).toBeCloseTo(-roll('wingUpR', t), 6);
      expect(roll('wingLowL', t)).toBeCloseTo(-roll('wingLowR', t), 6);
    }
    const peak = (id: string): number => { let best = 0; for (let i = 0; i < 125; i++) if (roll(id, i / 100) > roll(id, best)) best = i / 100; return best; };
    expect(peak('wingLowR')).toBeGreaterThan(peak('wingUpR'));
  });

  it('the wasp pulses faster and faster until it goes off', () => {
    const def = getBoss(WASP), fuse = def.states.armed.period, p = new PoseBuffer(def.bones), peaks: number[] = [];
    expect(def.states.armed.strikeAt).toBe(fuse);
    const glow = (t: number): number => { evaluate(def, t, 'armed', p); return p.glow; };
    for (let t = 0.005; t < fuse - 0.01; t += 0.005) if (glow(t) > glow(t - 0.005) && glow(t) >= glow(t + 0.005)) peaks.push(t);
    const gaps = peaks.slice(1).map((t, i) => t - peaks[i]);
    expect(gaps.length).toBeGreaterThan(6);
    expect(gaps[gaps.length - 1]).toBeLessThan(gaps[0] * 0.5);
    expect(glow(peaks[peaks.length - 1])).toBeGreaterThan(glow(peaks[0]));
  });
});

describe('canopy spider', () => {
  const feet = (rig: BossRig): THREE.Vector3[] => [1, 2, 3, 4].flatMap((i) => ['R', 'L'].map((k) => {
    const tibia = rig.bones.get(`tibia${i}${k}`)!;
    tibia.updateWorldMatrix(true, false);
    return new THREE.Vector3(k === 'R' ? 0.86 : -0.86, 0, 0).applyMatrix4(tibia.matrixWorld);
  }));

  it('steps in alternating fours, and planted feet do not slide', () => {
    const rig = buildBoss(SPIDER);
    for (let i = 0; i < 20; i++) {
      const d = i * 0.047 + 0.01, e = 0.004;
      applyPose(rig, 0, { state: 'walk', distance: d });
      const a = feet(rig);
      applyPose(rig, 0, { state: 'walk', distance: d + e });
      const b = feet(rig), planted = a.map((f, k) => Math.abs(f.z - b[k].z + e) < e * 0.15 && f.y < 0.05);
      // Legs 1R 2L 3R 4L move as one group, the other four as the other.
      for (const group of [[0, 3, 4, 7], [1, 2, 5, 6]]) expect(new Set(group.map((k) => planted[k])).size, `step ${i}`).toBe(1);
      expect(planted.filter(Boolean).length, `step ${i}`).toBeGreaterThanOrEqual(4);
    }
  });

  it('raises its forelegs before the pounce', () => {
    const rig = posed(SPIDER, 0.6, 'lunge'), [r, l, ...rest] = feet(rig);
    expect(Math.min(r.y, l.y)).toBeGreaterThan(0.8);
    expect(Math.min(...rest.map((f) => f.y))).toBeLessThan(0.05);
  });
});

// ============================================================================ combat data

describe('hit boxes and weak points', () => {
  it.each(EVERY_POSE)('%s, %s: boxes follow the body and wrap the weak points', (id, _name, pose) => {
    const rig = buildBoss(id);
    rig.root.position.set(20, 0, -7);
    rig.root.rotation.y = 0.8;
    for (const t of [0, 0.8, 1.6]) {
      applyPose(rig, t, pose);
      const hit = rig.hitBounds(), seen = bounds(rig.root, 3);
      expect([...hit.min.toArray(), ...hit.max.toArray()].every(Number.isFinite)).toBe(true);
      for (const h of rig.hitBoxes) expect(sizeOf(rig.hitBox(h.id)).toArray().every((v) => v > 0.05 && v < 5), h.id).toBe(true);
      // They cover most of the figure without reaching far beyond it.
      const a = sizeOf(hit), b = sizeOf(seen);
      for (const k of ['x', 'y', 'z'] as const) {
        expect(a[k], k).toBeGreaterThan(b[k] * (id === WASP ? 0.3 : 0.5)); // a wasp's wings cannot be hit
        expect(a[k], k).toBeLessThan(b[k] * 1.35 + 0.1);
      }
      for (const { def, sphere } of rig.weakPoints()) expect(rig.hitBoxes.some((h) => rig.hitBox(h.id).intersectsSphere(sphere)), def.socket).toBe(true);
    }
  });

  it('every boss can be hurt somewhere, and keeps a core socket for effects', () => {
    for (const id of ids) {
      expect(buildBoss(id).sockets.has('core'), id).toBe(true);
      expect(posesOf(id).some((pose) => posed(id, 0, pose).weakPoints().length > 0), id).toBe(true);
    }
  });

  it('rejects unknown hit boxes', () => expect(() => buildBoss(WASP).hitBox('tail')).toThrow(/tail/));
});

// ============================================================================ surfaces

describe('materials', () => {
  it('pulsing bones multiply the entity glow; the rest keep the shared material', () => {
    const material = createEntityMaterial(), rig = buildBoss(DRAGON, { material });
    const core = (rig.bones.get('core') as THREE.Mesh).material as THREE.Material;
    expect((rig.bones.get('chest') as THREE.Mesh).material).toBe(material);
    expect(core).not.toBe(material);
    const { lambert } = THREE.ShaderLib, shader = { uniforms: {} as Record<string, { value: unknown }>, vertexShader: lambert.vertexShader, fragmentShader: lambert.fragmentShader };
    core.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, null as unknown as THREE.WebGLRenderer);
    expect(shader.fragmentShader).toMatch(/uEmissive \* uPulse/);
    applyPose(rig, 0.3, 'breath');
    expect(shader.uniforms.uPulse.value).toBe(rig.pulse.value);
  });

  it('wasp wings are see-through and cast no shadow', () => {
    const wing = buildBoss(WASP).bones.get('wingForeR') as THREE.Mesh, m = wing.material as THREE.Material;
    expect(m.transparent && m.opacity < 1 && !m.depthWrite).toBe(true);
    expect(wing.castShadow).toBe(false);
  });

  it('lights are optional and follow the pulse', () => {
    const lit = buildBoss(WASP, { lights: true }), lamps = (r: BossRig): THREE.PointLight[] => { const out: THREE.PointLight[] = []; r.root.traverse((o) => { if (o instanceof THREE.PointLight) out.push(o); }); return out; };
    expect(lamps(buildBoss(WASP))).toHaveLength(0);
    applyPose(lit, 1.1, 'armed');
    expect(lamps(lit)[0].intensity).toBeCloseTo(getBoss(WASP).lights![0].intensity * lit.pulse.value, 5);
  });
});
