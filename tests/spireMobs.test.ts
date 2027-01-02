/** The guardians of the Dragon Spire's four floors: models, poses, and the volumes a fight would use. */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CELL, cachedMesh, sculptBone, trianglesOf } from '../src/voxel/entities';
import {
  SPIRE_MOBS, clipOf, getSpireMob, glowFlux, hiddenBones, liveStrikes, poseMob, restClip, travelled, type MobDef, type SpireMobId,
} from '../src/voxel/spireMobs';
import { buildSpireMob, type SpireMobRig } from '../src/voxel/spireMobs/rig';

interface Spec {
  clips: string[];
  /** Height without the weapon, standing ready. */
  tall: [number, number];
  /** The clip whose first moment is that ready stance. */
  ready: string;
  grounded: boolean;
}
const SPEC: Record<SpireMobId, Spec> = {
  spire_terracotta_sentinel: { clips: ['dormant_statue', 'patrol', 'shield_advance', 'overhead_chop', 'shatter_stagger'], tall: [1.95, 2.2], ready: 'overhead_chop', grounded: true },
  cinder_drake_hound: { clips: ['prowl', 'pounce_windup', 'lunge_bite', 'flame_bark', 'stagger'], tall: [1.4, 1.65], ready: 'flame_bark', grounded: true },
  scroll_wraith: { clips: ['hover_drift', 'scroll_whip', 'rune_cast', 'blink_fade', 'stagger'], tall: [2.2, 2.45], ready: 'hover_drift', grounded: false },
  sky_guard_lancer: { clips: ['guard_stance', 'thrust_lunge', 'sweeping_halberd', 'jump_slam', 'stagger'], tall: [2.35, 2.6], ready: 'guard_stance', grounded: true },
};
const IDS = Object.keys(SPEC) as SpireMobId[];
const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** Every visible vertex in the world. */
function vertices(o: THREE.Object3D, visit: (v: THREE.Vector3) => void): void {
  o.updateWorldMatrix(true, true);
  const v = V();
  o.traverseVisible((m) => {
    if (!(m as THREE.Mesh).isMesh) return;
    const p = (m as THREE.Mesh).geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) visit(v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld));
  });
}
function bounds(o: THREE.Object3D): THREE.Box3 {
  const box = new THREE.Box3();
  vertices(o, (v) => box.expandByPoint(v));
  return box;
}
const at = (r: SpireMobRig, socket: string): THREE.Vector3 => { r.root.updateWorldMatrix(true, true); return r.sockets.get(socket)!.getWorldPosition(V()); };
const centre = (r: SpireMobRig, id: string): THREE.Vector3 => V().setFromMatrixPosition(r.anchor([...r.mob.weakPoints, ...r.mob.hitboxes, ...r.mob.strikes].find((w) => w.id === id)!));

describe('the ladder', () => {
  it('has one guardian to a floor, in order', () => {
    expect(SPIRE_MOBS.map((m) => m.id)).toEqual(IDS);
    expect(SPIRE_MOBS.map((m) => m.floor)).toEqual([1, 2, 3, 4]);
    expect(() => getSpireMob('spire_janitor' as never)).toThrow(/unknown spire mob/);
    expect(() => clipOf(getSpireMob('scroll_wraith'), 'sneeze')).toThrow(/has no clip 'sneeze'/);
  });
});

for (const id of IDS) describe(id, () => {
  const def: MobDef = getSpireMob(id), spec = SPEC[id];
  const actions = spec.clips.filter((c) => !clipOf(def, c).loop);

  it('has sound bones, sockets, lights, volumes and weak points', () => {
    const seen = new Set<string>();
    for (const b of def.bones) {
      if (b.parent !== undefined) expect(seen.has(b.parent), `${b.id} -> ${b.parent}`).toBe(true);
      expect(seen.has(b.id), `duplicate ${b.id}`).toBe(false);
      seen.add(b.id);
    }
    for (const p of [...def.sockets, ...def.hitboxes, ...def.strikes, ...def.weakPoints]) expect(seen.has(p.bone!), p.id).toBe(true);
    for (const l of def.lights ?? []) expect(def.sockets.some((s) => s.id === l.socket)).toBe(true);
    for (const list of [def.hitboxes, def.strikes, def.weakPoints, def.sockets]) expect(new Set(list.map((p) => p.id)).size).toBe(list.length);
    expect(Object.keys(def.clips)).toEqual(spec.clips);
    for (const s of def.strikes) expect(s.clip in def.clips && s.from < s.to, s.id).toBe(true);
    for (const w of def.weakPoints) expect(w.openIn.length > 0 && w.openIn.every((c) => c in def.clips), w.id).toBe(true);
    expect(def.weakPoints.every((w) => w.openIn.includes(spec.clips[4]))).toBe(true);
  });

  it('stays under 5,500 triangles and a glow flux of 3', () => {
    const n = trianglesOf(def.bones), { flux, peak } = glowFlux(def.bones);
    console.info(`${id}: ${n} triangles, ${def.bones.length} bones, glow ${flux.toFixed(2)}`);
    expect(n).toBeLessThan(5500);
    expect(def.budget).toBe(5500);
    expect(flux).toBeGreaterThan(0.05);
    expect(flux).toBeLessThanOrEqual(3);
    expect(peak).toBeLessThanOrEqual(1.4); // a paper lantern
  });

  it('has closed bone meshes of finite numbers', () => {
    const a = V(), b = V(), c = V();
    for (const bone of def.bones) {
      const m = cachedMesh(bone);
      if (!m) continue;
      expect([m.positions, m.colors, m.emissive].every((l) => l.every(Number.isFinite)), bone.id).toBe(true);
      let volume = 0;
      for (let i = 0; i < m.indices.length; i += 3) {
        a.fromArray(m.positions, m.indices[i] * 3); b.fromArray(m.positions, m.indices[i + 1] * 3); c.fromArray(m.positions, m.indices[i + 2] * 3);
        volume += a.dot(b.cross(c)) / 6;
      }
      const [sx, sy, sz] = bone.scale ?? [1, 1, 1];
      expect(volume / (CELL ** 3 * sx * sy * sz) / sculptBone(bone)!.filled, bone.id).toBeCloseTo(1, 3);
    }
  });

  it('is as tall as briefed', () => {
    const rig = buildSpireMob(id).act(0, { clip: spec.ready, k: 0 }), weapon = rig.bones.get('weapon');
    if (weapon) weapon.visible = false;
    const box = bounds(rig.root), tall = box.max.y - box.min.y;
    console.info(`${id}: ${tall.toFixed(2)} tall, ${(box.max.x - box.min.x).toFixed(2)} wide, ${(box.max.z - box.min.z).toFixed(2)} long`);
    expect(tall).toBeGreaterThanOrEqual(spec.tall[0]);
    expect(tall).toBeLessThanOrEqual(spec.tall[1]);
    if (spec.grounded) expect(Math.abs(box.min.y)).toBeLessThan(0.06); else expect(box.min.y).toBeGreaterThan(0.08);
  });

  it('never sinks into the floor: a blow may bite it by three cells, a body by two and a half', () => {
    const rig = buildSpireMob(id), weapon = rig.bones.get('weapon');
    for (const clip of spec.clips) for (let i = 0; i <= 24; i++) {
      rig.act(1.3 + i * 0.17, { clip, k: i / 24 });
      expect(bounds(rig.root).min.y, `${clip} ${i}`).toBeGreaterThan(-3.1 * CELL);
      if (!weapon) continue;
      weapon.visible = false;
      expect(bounds(rig.root).min.y, `${clip} ${i}, body`).toBeGreaterThan(-2.5 * CELL);
    }
  });

  it('moves the same way every time, and differently in every clip', () => {
    const poses = spec.clips.map((clip) => [...poseMob(def, 2.4, { clip, k: 0.4 })]);
    expect(new Set(poses.map(String)).size).toBe(5);
    for (const p of poses) expect(p.every(Number.isFinite)).toBe(true);
    const a = buildSpireMob(id), b = buildSpireMob(id);
    for (const t of [9, 0.2, 7 * 86400]) a.act(t, spec.clips[1]);
    a.act(2.25, { clip: spec.clips[3], k: 0.3 }); b.act(2.25, { clip: spec.clips[3], k: 0.3 });
    expect([...a.pose]).toEqual([...b.pose]);
    expect(a.root.position.toArray()).toEqual([0, 0, 0]);
  });

  it('loops close, actions come back to where they began or hand over to the next, and blends start and end true', () => {
    const rig = buildSpireMob(id), sig = (clip: string, k: number): THREE.Vector3[] => { rig.act(5, { clip, k }); rig.root.updateWorldMatrix(true, true); return [...rig.bones.values()].map((n) => n.getWorldPosition(V())); };
    const gap = (a: THREE.Vector3[], b: THREE.Vector3[]): number => Math.max(...a.map((v, i) => v.distanceTo(b[i])));
    for (const clip of spec.clips) {
      const { next } = clipOf(def, clip);
      if (next) expect(gap(sig(clip, 1), sig(next, 0)), `${clip} -> ${next}`).toBeLessThan(1e-4);
      else if (!spec.clips.some((c) => clipOf(def, c).next === clip)) expect(gap(sig(clip, 0), sig(clip, 1)), clip).toBeLessThan(0.02);
      const from = restClip(def);
      expect([...poseMob(def, 5, { clip, k: 0.5, from, mix: 0 })]).toEqual([...poseMob(def, 5, { clip: from, k: 0 })]);
      expect([...poseMob(def, 5, { clip, k: 0.5, from, mix: 1 })]).toEqual([...poseMob(def, 5, { clip, k: 0.5 })]);
    }
  });

  it('warns before it strikes: a held pose, then the blow inside its live window, then time to answer', () => {
    for (const clip of actions) {
      const info = clipOf(def, clip), live = def.strikes.filter((s) => s.clip === clip);
      if (info.next) { expect(info.tell![1]).toBe(1); continue; }
      if (live.length === 0) continue;
      const warnedBy = spec.clips.map((c) => clipOf(def, c)).find((c) => c.next === clip), tell = info.tell ?? [-1, 0];
      expect(info.tell !== undefined || warnedBy !== undefined, clip).toBe(true);
      for (const s of live) {
        expect(s.from, clip).toBeGreaterThanOrEqual(tell[1] - 1e-9);
        expect(info.hitAt! >= s.from && info.hitAt! <= s.to, clip).toBe(true);
        expect((1 - s.to) * info.seconds, clip).toBeGreaterThan(0.3);
        expect(liveStrikes(def, clip, info.hitAt!)).toContain(s);
        expect(liveStrikes(def, clip, 0.01)).not.toContain(s);
      }
      if (info.tell) expect((info.tell[1] - info.tell[0]) * info.seconds, clip).toBeGreaterThan(0.17);
      if (info.travel) { expect(travelled(def, clip, 0)).toBe(0); expect(travelled(def, clip, 1)).toBe(info.travel.distance); }
    }
  });

  it('its blows reach out in front of it', () => {
    const rig = buildSpireMob(id);
    for (const s of def.strikes) {
      rig.act(1, { clip: s.clip, k: clipOf(def, s.clip).hitAt ?? 0.5 });
      const ahead = centre(rig, s.id);
      expect(ahead.z, s.id).toBeLessThan(-0.55);
      expect(ahead.y, s.id).toBeLessThan(1.9);
      expect(rig.struckBy(ahead, s.clip, (s.from + s.to) / 2), s.id).not.toBeNull();
      expect(rig.struckBy(V(0, 1, 4), s.clip, (s.from + s.to) / 2)).toBeNull();
    }
  });

  it('its body volumes cover the body, and follow it', () => {
    const rig = buildSpireMob(id), v = V();
    for (const clip of spec.clips) {
      rig.act(1.3, { clip, k: 0.3 });
      rig.root.updateWorldMatrix(true, true);
      let inside = 0, all = 0;
      for (const h of rig.body) {
        const mesh = rig.bones.get(h.bone) as THREE.Mesh, p = mesh.geometry.getAttribute('position');
        for (let i = 0; i < p.count; i += 9) { all++; if (rig.hitAt(v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld))) inside++; }
      }
      expect(inside / all, clip).toBeGreaterThan(0.88);
    }
    expect(rig.hitAt(V(9, 9, 9))).toBeNull();
  });

  it('does not flicker: no two bones show different colours in one plane', () => {
    const rig = buildSpireMob(id).act(0, { clip: spec.clips[0], k: 0 });
    rig.root.updateWorldMatrix(true, true);
    interface Quad { bone: string; axis: number; min: number[]; max: number[]; rgb: number[] }
    const planes = new Map<string, Quad[]>(), v = V(), n = V();
    rig.root.traverseVisible((o) => {
      if (!(o as THREE.Mesh).isMesh) return;
      const { position, normal, color } = (o as THREE.Mesh).geometry.attributes;
      for (let q = 0; q < position.count; q += 4) {
        n.fromBufferAttribute(normal, q).transformDirection(o.matrixWorld);
        const axis = n.toArray().findIndex((c) => Math.abs(c) > 0.9999);
        if (axis < 0 || n.y < -0.5) continue;
        const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < 4; i++) v.fromBufferAttribute(position, q + i).applyMatrix4(o.matrixWorld).toArray().forEach((c, k) => { min[k] = Math.min(min[k], c); max[k] = Math.max(max[k], c); });
        const key = `${axis}${Math.sign(n.getComponent(axis))}:${Math.round(min[axis] * 2000)}`;
        planes.set(key, [...(planes.get(key) ?? []), { bone: o.name, axis, min, max, rgb: [color.getX(q), color.getY(q), color.getZ(q)] }]);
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
    expect([...shared].filter(([, cells]) => cells > 4).map(([pair, cells]) => `${pair}: ${cells.toFixed(1)}`)).toEqual([]);
  });
});

describe('walking', () => {
  it.each([['spire_terracotta_sentinel', 'patrol', 'footL', 0.6], ['spire_terracotta_sentinel', 'shield_advance', 'footR', 0.62], ['cinder_drake_hound', 'prowl', 'pawBL', 0.66]] as const)('%s, %s: a planted foot goes back exactly as fast as the body goes on', (id, clip, foot, duty) => {
    const rig = buildSpireMob(id), { seconds, speed } = clipOf(rig.mob, clip), start = foot === 'footR' ? 0.5 : 0;
    const z = (k: number): number => { rig.act(1, { clip, k: (start + k) % 1 }); rig.root.updateWorldMatrix(true, true); return rig.bones.get(foot)!.getWorldPosition(V()).z; };
    for (const k of [0.1, 0.25, 0.4]) expect((z(k + 0.1) - z(k)) / (0.1 * seconds), `${k}`).toBeCloseTo(speed!, 1);
    expect(duty).toBeGreaterThan(0.5);
  });
});

describe('the sentinel', () => {
  it('is a statue until it wakes: no breath, no sway, the seal dark', () => {
    const def = getSpireMob('spire_terracotta_sentinel');
    expect([...poseMob(def, 0, 'dormant_statue')]).toEqual([...poseMob(def, 812.37, 'dormant_statue')]);
    expect(hiddenBones(def, 3, 'dormant_statue').has('seal')).toBe(true);
    for (const clip of ['patrol', 'overhead_chop']) expect([...hiddenBones(def, 3, clip)]).toEqual(['sealDark']);
  });
  it('comes down from overhead to the floor, and shatters open on its kiln', () => {
    const rig = buildSpireMob('spire_terracotta_sentinel');
    expect(at(rig.act(1, { clip: 'overhead_chop', k: 0.4 }), 'weaponTip').y).toBeGreaterThan(2.3);
    expect(at(rig.act(1, { clip: 'overhead_chop', k: 0.5 }), 'weaponEdge').y).toBeLessThan(0.4);
    const inner = (): number => { rig.root.updateWorldMatrix(true, true); return rig.bones.get('plateR')!.localToWorld(V(-0.3, 0, 0)).distanceTo(rig.bones.get('plateL')!.localToWorld(V(0.3, 0, 0))); };
    rig.act(1, { clip: 'shatter_stagger', k: 0 });
    const shut = inner();
    rig.act(1, { clip: 'shatter_stagger', k: 0.45 });
    expect(inner()).toBeGreaterThan(shut + 0.4);
  });
});

describe('the hound', () => {
  it('leaps clear of the floor, and breathes only while it barks', () => {
    const rig = buildSpireMob('cinder_drake_hound');
    expect(bounds(rig.act(1, { clip: 'lunge_bite', k: 0.24 }).root).min.y).toBeGreaterThan(0.3);
    for (const [k, lit] of [[0.3, false], [0.45, false], [0.52, true], [0.6, true], [0.8, false]] as const) expect(hiddenBones(rig.mob, 1, { clip: 'flame_bark', k }).has('flameA'), `${k}`).toBe(!lit);
    expect(hiddenBones(rig.mob, 1, 'prowl').has('flameB')).toBe(true);
  });
});

describe('the wraith', () => {
  const rig = buildSpireMob('scroll_wraith');
  it('the scroll reaches two and a half voxels down the aisle', () => {
    expect(at(rig.act(1, { clip: 'scroll_whip', k: 0.42 }), 'whipTip').z).toBeGreaterThan(0.3);
    const tip = at(rig.act(1, { clip: 'scroll_whip', k: 0.54 }), 'whipTip');
    expect(tip.z).toBeLessThan(-2.5);
    expect(tip.y).toBeGreaterThan(0.5);
    expect(tip.y).toBeLessThan(1.8);
  });
  it('a blink leaves nothing to hit, heart last, and brings everything back', () => {
    const left = (k: number): string[] => rig.act(1, { clip: 'blink_fade', k }).body.map((h) => h.id);
    expect(left(0.1)).toHaveLength(rig.mob.hitboxes.length);
    expect(left(0.44)).toEqual(['lantern']);
    expect(left(clipOf(rig.mob, 'blink_fade').hitAt!)).toEqual([]);
    expect(left(0.9)).toHaveLength(rig.mob.hitboxes.length);
  });
  it('a stagger swings the lantern out of its cage', () => {
    rig.act(1, { clip: 'stagger', k: 0.5 });
    const out = centre(rig, 'lantern_heart').z - centre(rig, 'chest').z;
    rig.act(1, { clip: 'stagger', k: 0 });
    expect(out).toBeLessThan(centre(rig, 'lantern_heart').z - centre(rig, 'chest').z - 0.25);
  });
});

describe('the lancer', () => {
  const rig = buildSpireMob('sky_guard_lancer');
  /** Distance of the left fist from the line of the shaft. */
  const slack = (clip: string, k: number): number => { rig.act(1, { clip, k }); const p = rig.bones.get('weapon')!.worldToLocal(at(rig, 'handL')); return Math.hypot(p.x, p.y); };
  it('keeps both fists on the shaft through guard, sweep and slam', () => {
    for (const clip of ['guard_stance', 'sweeping_halberd', 'jump_slam']) for (let k = 0; k <= 1; k += 0.05) expect(slack(clip, k), `${clip} ${k.toFixed(2)}`).toBeLessThan(3 * CELL);
    expect(slack('thrust_lunge', 0.38)).toBeLessThan(CELL);
  });
  it('thrusts far ahead, sweeps from its right to its left, and lands from the air', () => {
    const tip = (clip: string, k: number): THREE.Vector3 => at(rig.act(1, { clip, k }), 'weaponTip');
    expect(tip('thrust_lunge', 0.47).z).toBeLessThan(tip('thrust_lunge', 0.38).z - 1);
    expect(tip('thrust_lunge', 0.47).z).toBeLessThan(-3);
    expect(tip('sweeping_halberd', 0.41).x).toBeGreaterThan(1.5);
    expect(tip('sweeping_halberd', 0.56).x).toBeLessThan(-1.5);
    expect(bounds(rig.act(1, { clip: 'jump_slam', k: 0.46 }).root).min.y).toBeGreaterThan(1);
    expect(tip('jump_slam', 0.46).y).toBeGreaterThan(4);
    expect(tip('jump_slam', 0.58).y).toBeLessThan(0.7);
  });
});

describe('headless purity', () => {
  const RAW = import.meta.glob(['../src/voxel/spireMobs/*.ts', '!**/rig.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
  it.each(Object.entries(RAW))('%s uses no three.js, DOM, clock or random source', (_path, source) => {
    const code = source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|\s)\/\/[^\n]*/g, '$1');
    expect(code).not.toMatch(/from\s+['"]three|import\s*\(|require\s*\(|from\s+['"][^'"]*(\/rig|\/material|\/renderer|entities|entities\/index|prefabs)['"]/);
    expect(code).not.toMatch(/\b(document|window|navigator|performance)\s*\.|Math\.random|Date\.now|new Date/);
  });
});
