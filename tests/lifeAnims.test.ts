/** The living-world clips (`src/voxel/lifeAnims`): what they promise, and that nobody puts an elbow through a table. */
import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BAKE_ISSUES, CHANNELS, outOfLimits, restPose, samplePose } from '../src/combat/anim';
import { sculptBone, type BoneDef, type Sculpt } from '../src/voxel/entities/schema';
import { trianglesOf } from '../src/voxel/entities/mesher';
import type { EntityRig } from '../src/voxel/entities';
import { buildGrid, getProp, MICRO } from '../src/voxel/props';
import {
  ACCESSORIES, CHIPS, CLIP_IDS, CLIP_SPECS, FOLK, LOOKS, LifeRig, SETS, WICKS, chipAt, clipTime, fistAt, getSet, handOver, headPoint, lifeClip, propPlace, propPoint, sampleLife, type LifeClip,
} from '../src/voxel/lifeAnims';

const WANTED = [
  'tavern_drink_cup', 'tavern_eat_bowl', 'tavern_pour_tea', 'tavern_cheer_laugh',
  'steward_light_candle', 'steward_sweep_broom', 'steward_serve_tray', 'steward_tidy_lift',
  'craft_smith_hammer', 'craft_carpenter_plane', 'scholar_write_brush', 'guard_salute_watch',
];
type V = readonly [number, number, number];
const dist = (a: V, b: V): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const times = (c: LifeClip, rate: number): number[] => Array.from({ length: Math.round(c.seconds * rate) + 1 }, (_, i) => i / rate).filter((t) => t <= c.seconds);
const clips: LifeClip[] = [];
beforeAll(() => { for (const id of CLIP_IDS) clips.push(lifeClip(id)); });
const cue = (c: LifeClip, name: string): number[] => c.cues.filter((q) => q.cue === name).map((q) => q.t);

// ---------------------------------------------------------------------------- solid bodies

interface Solid {
  name: string;
  inverse: THREE.Matrix4;
  s: Sculpt;
  bone: BoneDef;
}
const sculpts = new WeakMap<BoneDef, Sculpt | null>();
const sculptOf = (b: BoneDef): Sculpt | null => { if (!sculpts.has(b)) sculpts.set(b, sculptBone(b)); return sculpts.get(b)!; };
const offset = (b: BoneDef, s: Sculpt): V => { const q = b.shift ?? [0, 0, 0]; return [q[0] + (s.oddX ? 0 : 0.5), q[1] + (s.oddY ? 0 : 0.5), q[2] + (s.oddZ ? 0 : 0.5)]; };
function solids(rig: EntityRig, ids?: readonly string[]): Solid[] {
  return rig.def.bones.filter((b) => (!ids || ids.includes(b.id)) && sculptOf(b) && rig.bones.get(b.id)!.visible)
    .map((bone) => ({ name: `${rig.def.id}.${bone.id}`, inverse: rig.bones.get(bone.id)!.matrixWorld.clone().invert(), s: sculptOf(bone)!, bone }));
}
function probes(rig: EntityRig, ids?: readonly string[]): { name: string; p: THREE.Vector3 }[] {
  const out: { name: string; p: THREE.Vector3 }[] = [];
  for (const b of rig.def.bones) {
    const s = sculptOf(b), node = rig.bones.get(b.id)!;
    if (!s || !node.visible || (ids && !ids.includes(b.id))) continue;
    const o = offset(b, s), k = b.scale ?? [1, 1, 1];
    s.forEach((x, y, z) => out.push({ name: b.id, p: new THREE.Vector3(((x + o[0]) * k[0]) / 16, ((y + o[1]) * k[1]) / 16, ((z + o[2]) * k[2]) / 16).applyMatrix4(node.matrixWorld) }));
  }
  return out;
}
const at = new THREE.Vector3();
/** How deep inside a body a point is, in units: 0 outside it or in its skin. */
function depth(p: THREE.Vector3, q: Solid): number {
  at.copy(p).applyMatrix4(q.inverse);
  const o = offset(q.bone, q.s), k = q.bone.scale ?? [1, 1, 1], c = [Math.round((at.x * 16) / k[0] - o[0]), Math.round((at.y * 16) / k[1] - o[1]), Math.round((at.z * 16) / k[2] - o[2])];
  let n = 0;
  for (; n < 5; n++) for (const [x, y, z] of [[n, 0, 0], [-n, 0, 0], [0, n, 0], [0, -n, 0], [0, 0, n], [0, 0, -n]]) if (!q.s.has(c[0] + x, c[1] + y, c[2] + z)) return Math.max(0, n - 0.5) * Math.min(...k) / 16;
  return (n * Math.min(...k)) / 16;
}
/** The worst of a lot of points in a lot of bodies. */
function worst(points: ReturnType<typeof probes>, bodies: readonly Solid[]): { d: number; what: string } {
  let d = 0, what = '';
  for (const { name, p } of points) for (const b of bodies) { const k = depth(p, b); if (k > d) { d = k; what = `${name} in ${b.name}`; } }
  return { d, what };
}
const BODY = ['waist', 'belt', 'head', 'hat', 'legL', 'legR', 'shinL', 'shinR'];

function clipping(id: string | LifeClip, rate = 10): { t: number; d: number; what: string }[] {
  const rig = new LifeRig(id), out: { t: number; d: number; what: string }[] = [];
  for (const t of times(rig.clip, rate)) {
    rig.pose(t);
    rig.root.updateMatrixWorld(true);
    const body = solids(rig.figure, BODY), furniture = rig.sets.flatMap((s) => solids(s)).filter((s) => !/flame|wax/.test(s.name));
    const held = rig.props.flatMap((p) => probes(p)).filter((p) => !/flame|morsel|line/.test(p.name)), hands = probes(rig.figure, ['foreL', 'foreR', 'fistL', 'fistR', 'palmL', 'palmR']);
    const legs = probes(rig.figure, ['legL', 'legR', 'shinL', 'shinR', 'footL', 'footR', 'waist', 'head']);
    for (const w of [worst(held, body), worst(hands, body), worst(held, furniture), worst(hands, furniture), worst(legs, furniture), worst(held.filter((h) => h.name !== 'tassel'), solids(rig.figure, ['armL', 'armR']))]) if (w.d > 0) out.push({ t, ...w });
  }
  return out;
}

// ---------------------------------------------------------------------------- the clips

describe('the twelve clips', () => {
  it('are the twelve asked for, four to a group, each with a six-moment story', () => {
    expect(CLIP_IDS).toEqual(WANTED);
    for (const g of ['tavern', 'steward', 'craft']) expect(CLIP_SPECS.filter((c) => c.group === g)).toHaveLength(4);
    for (const c of clips) {
      expect(c.story, c.id).toHaveLength(6);
      const t = [...c.story.map((s) => s[0])];
      expect([...t].sort((a, b) => a - b), c.id).toEqual(t);
      for (const x of [...t, ...c.cues.map((q) => q.t)]) expect(x <= c.seconds && x >= 0, `${c.id} ${x}`).toBe(true);
      expect(c.seconds).toBeGreaterThanOrEqual(3);
    }
  });

  it('bake with every hand where it was put, no wrist past its limit and nothing held upside down', () => {
    for (const c of clips) expect(c.issues, c.id).toEqual([]);
    expect(BAKE_ISSUES).toEqual([]);
  });

  it('are ordinary moves of BodyPose: finite, inside the limits, and playable by samplePose alone', () => {
    for (const c of clips) {
      expect(c.move.times[0]).toBe(0);
      expect(c.move.times.at(-1)).toBeCloseTo(1, 9);
      for (const k of c.move.keys) {
        expect(k).toHaveLength(CHANNELS.length);
        expect([...k].every(Number.isFinite)).toBe(true);
        expect(outOfLimits(k, 1e-9), c.id).toEqual([]);
      }
      const a = restPose();
      samplePose(c.move, 0.37, a);
      const b = sampleLife(c, 0.37 * c.seconds).pose;
      for (const k of ['waistYaw', 'waistPitch', 'elbowR', 'elbowL'] as const) expect(a[k], `${c.id} ${k}`).toBeCloseTo(b[k], 9);
    }
  });

  it('come round to where they began, if they loop', () => {
    for (const c of clips) {
      const a = sampleLife(c, 0), b = sampleLife(c, c.seconds);
      if (!c.loop) { expect(['steward_serve_tray', 'steward_tidy_lift']).toContain(c.id); continue; }
      for (const side of ['R', 'L'] as const) expect(dist(fistAt(a, side), fistAt(b, side)), c.id).toBeLessThan(1e-6);
      expect(b.life, c.id).toEqual(a.life);
    }
    expect(clipTime(clips[0], clips[0].seconds + 0.5)).toBeCloseTo(0.5, 9);
    expect(clipTime(lifeClip('steward_serve_tray'), 99)).toBe(lifeClip('steward_serve_tray').seconds);
  });

  it('never jump: no fist covers more than 0.3 of a unit in a sixtieth of a second', () => {
    for (const c of clips) {
      let was = sampleLife(c, 0), from = { R: fistAt(was, 'R'), L: fistAt(was, 'L') };
      for (const t of times(c, 60)) {
        was = sampleLife(c, t);
        const now = { R: fistAt(was, 'R'), L: fistAt(was, 'L') };
        expect(Math.max(dist(now.R, from.R), dist(now.L, from.L)), `${c.id} at ${t}`).toBeLessThan(0.3);
        from = now;
      }
    }
  });

  it('snap and hold: each has a real burst of speed and spends a good part of its time dead still', () => {
    for (const c of clips) {
      const v = times(c, 60).slice(1).map((t) => { const a = sampleLife(c, t - 1 / 60), b = sampleLife(c, t); return 60 * Math.max(dist(fistAt(a, 'R'), fistAt(b, 'R')), dist(fistAt(a, 'L'), fistAt(b, 'L')), dist(headPoint(a), headPoint(b))); });
      expect(Math.max(...v), `${c.id} fastest`).toBeGreaterThan(1.8);
      expect(v.filter((x) => x < 0.12).length / v.length, `${c.id} held`).toBeGreaterThan(0.2);
    }
  });

  it('keep the soles on the floor, or step', () => {
    for (const c of clips) {
      let was = sampleLife(c, 0);
      for (const t of times(c, 60)) {
        const s = sampleLife(c, t);
        for (const f of ['footL', 'footR'] as const) {
          const a = was.life[f], b = s.life[f], slid = Math.hypot(a.x - b.x, a.z - b.z);
          if (Math.max(a.y, b.y) < 0.004 && Math.max(a.heel, b.heel) < 0.05 && !['guard_salute_watch', 'steward_tidy_lift', 'steward_serve_tray'].includes(c.id)) expect(slid, `${c.id} ${f} at ${t}`).toBeLessThan(0.004);
        }
        was = { ...s, life: structuredClone(s.life) };
      }
    }
  });
});

// ---------------------------------------------------------------------------- what touches what

describe('hands, mouths and tools meet', () => {
  const at0 = (id: string, t: number) => sampleLife(lifeClip(id), t);
  it('the cup is at the lips while it is drunk from, and back on the table after', () => {
    for (const t of [0.74, 1.2, 1.66]) { const s = at0('tavern_drink_cup', t); expect(dist(propPoint(s, 0, 'rim'), headPoint(s)), `${t}`).toBeLessThan(0.14); }
    expect(propPoint(at0('tavern_drink_cup', 3.1), 0, 'base')[1]).toBeCloseTo(0.752, 2);
  });
  it('chopsticks reach the dish, then the mouth', () => {
    const c = lifeClip('tavern_eat_bowl'), dish = c.sets.find((s) => s.id === 'side_dish')!.at;
    expect(dist(propPoint(at0(c.id, 0.3), 1, 'tip'), dish)).toBeLessThan(0.12);
    for (const t of cue(c, 'bite')) { const s = at0(c.id, t); expect(dist(propPoint(s, 1, 'tip'), headPoint(s)), `${t}`).toBeLessThan(0.1); }
  });
  it('tea falls from straight above the cup for the whole pour', () => {
    for (const t of [0.72, 0.9, 1.25, 1.6, 1.85, 2.1]) { const s = at0('tavern_pour_tea', t), a = propPoint(s, 0, 'spout'), b = propPlace(s, 1).at; expect(Math.hypot(a[0] - b[0], a[2] - b[2]), `${t}`).toBeLessThan(0.05); expect(a[1]).toBeGreaterThan(b[1] + 0.12); }
  });
  it('the toast is over the head', () => {
    const s = at0('tavern_cheer_laugh', 0.9);
    expect(propPlace(s, 0).at[1]).toBeGreaterThan(headPoint(s)[1] + 0.2);
  });
  it('the taper touches each wick in turn', () => {
    const c = lifeClip('steward_light_candle'), stand = c.sets[0].at;
    cue(c, 'light').forEach((t, i) => { const p = propPoint(at0(c.id, t), 0, 'tip'); expect(dist(p, [stand[0] + WICKS[i][0], stand[1] + WICKS[i][1], stand[2] + WICKS[i][2]]), `${i}`).toBeLessThan(0.08); });
    expect(cue(c, 'light')).toHaveLength(3);
  });
  it('straw brushes the boards on every stroke, both fists on the shaft', () => {
    const c = lifeClip('steward_sweep_broom');
    for (const t of [0.24, 0.35, 0.46, 1.31, 1.42, 2.07]) { const s = at0(c.id, t); expect(propPoint(s, 0, 'tip')[1], `${t}`).toBeGreaterThan(-0.01); expect(propPoint(s, 0, 'tip')[1], `${t}`).toBeLessThan(0.06); expect(dist(fistAt(s, 'L'), propPoint(s, 0, 'top'))).toBeLessThan(0.02); }
  });
  it('a level tray: the tea stays in its cups', () => {
    for (const t of times(lifeClip('steward_serve_tray'), 20)) { const q = propPlace(at0('steward_serve_tray', t), 0).q; expect(1 - 2 * (q[0] ** 2 + q[2] ** 2), `${t}`).toBeGreaterThan(0.97); }
  });
  it('the hammer lands on the iron, the plane rides its board, the brush stays on the page', () => {
    const sm = lifeClip('craft_smith_hammer');
    for (const t of [...cue(sm, 'strike'), ...cue(sm, 'tap')]) expect(dist(propPoint(at0(sm.id, t), 0, 'face'), propPoint(at0(sm.id, t), 1, 'bar')), `${t}`).toBeLessThan(0.06);
    for (const t of [0.3, 0.36, 0.43, 0.5, 0.58, 0.8]) expect(propPoint(at0('craft_carpenter_plane', t), 0, 'sole')[1], `${t}`).toBeCloseTo(0.8135, 2);
    const w = lifeClip('scholar_write_brush');
    for (const t of cue(w, 'write')) for (const d of [0, 0.1, 0.2]) { const y = propPoint(at0(w.id, t + d), 0, 'tip')[1]; expect(y, `${t + d}`).toBeGreaterThan(0.775); expect(y).toBeLessThan(0.805); }
  });
  it('the halberd stands on the ground, except when it is lifted to be stamped', () => {
    for (const t of [0, 1, 2.44, 3, 3.6, 4.5]) expect(propPoint(at0('guard_salute_watch', t), 0, 'butt')[1], `${t}`).toBeCloseTo(0, 2);
    expect(propPoint(at0('guard_salute_watch', 2.34), 0, 'butt')[1]).toBeGreaterThan(0.15);
  });
  it('things change hands without jumping', () => {
    for (const c of clips) c.props.forEach((p, i) => p.holds.forEach((_, n) => { if (n) expect(Math.hypot(...handOver(c, i, n).shift), `${c.id} ${p.acc}`).toBeLessThan(0.05); }));
  });
});

// ---------------------------------------------------------------------------- nothing through anything

describe('clipping', () => {
  // A voxel of a figure is about 0.045 across: under that, two solids only share a skin.
  for (const id of WANTED) it(`${id}: no arm, tool or leg goes into a body, a table or a seat`, () => {
    const bad = clipping(id, 24).filter((c) => c.d > 0.045).map((c) => `${c.t.toFixed(2)} ${c.what} ${c.d.toFixed(3)}`);
    expect(bad).toEqual([]);
  }, 30000);
});

// ---------------------------------------------------------------------------- the art

describe('figures, things and furniture', () => {
  it('stay in their triangle budgets', () => {
    for (const f of FOLK) expect(trianglesOf(f.bones), f.id).toBeLessThanOrEqual(f.budget!);
    for (const a of [...ACCESSORIES, ...SETS]) { expect(trianglesOf(a.bones), a.id).toBeGreaterThan(0); expect(trianglesOf(a.bones), a.id).toBeLessThanOrEqual(a.budget); }
    for (const id of WANTED) { const r = new LifeRig(id), sum = [r.figure, ...r.props, ...r.sets].reduce((n, x) => n + trianglesOf(x.def.bones), 0); expect(sum, id).toBeLessThan(5000); }
  });
  it('glow only where there is fire', () => {
    const lit = new Map<string, number>();
    for (const e of [...FOLK, ...ACCESSORIES, ...SETS]) for (const b of e.bones) sculptOf(b)?.forEach((_x, _y, _z, c) => { if (c.glow > 0) lit.set(e.id, (lit.get(e.id) ?? 0) + 1); });
    expect([...lit.keys()].sort()).toEqual(['brass_candle_stand', 'candle_taper', 'smith_tongs']);
    for (const [id, n] of lit) expect(n, id).toBeLessThanOrEqual(60);
  });
  it('fit the furniture the game already has', () => {
    // (A banquet table's top is three quarters up, and a cup set down by a clip rests on it.)
    const g = buildGrid(getProp('tavern_banquet_table')!), mid = [Math.floor(g.dims.x / 2), Math.floor(g.dims.z / 2)];
    expect(g.has(mid[0], 2, mid[1]), 'the top').toBeTruthy();
    expect(getSet('inn_table').tops.top).toBe(3 * MICRO);
    expect(getSet('inn_table').tops.top % MICRO).toBe(0);
    expect(getSet('inn_stool').tops.seat % MICRO).toBe(0);
    for (const c of CLIP_SPECS) if (c.seat) expect(c.seat, c.id).toBe(getSet('inn_stool').tops.seat);
    for (const c of CLIP_SPECS) expect(LOOKS.some((l) => l.id === c.look), c.id).toBe(true);
  });
  it('the rig shows any instant in any order', () => {
    const snap = (r: LifeRig): number[] => { r.root.updateMatrixWorld(true); return [...r.figure.bones.values(), ...r.props.map((p) => p.root)].flatMap((n) => n.matrixWorld.elements.map((x) => Math.round(x * 1e6))); };
    const a = new LifeRig('steward_serve_tray'), b = new LifeRig('steward_serve_tray');
    for (const t of [0, 1.2, 4, 2.3]) a.pose(t);
    b.pose(2.3);
    expect(snap(a)).toEqual(snap(b));
  });
  it('chips fly out and come down', () => {
    for (const kind of Object.keys(CHIPS) as (keyof typeof CHIPS)[]) for (let i = 0; i < 6; i++) { const p = chipAt(kind, i, 6, 0.1, new THREE.Vector3()); expect(Number.isFinite(p.x + p.y + p.z)).toBe(true); expect(p.length()).toBeGreaterThan(0); }
  });
});

describe('purity', () => {
  const RAW = import.meta.glob('../src/voxel/lifeAnims/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
  it('only the rig knows three.js; nothing knows the clock, the page or dice', () => {
    expect(Object.keys(RAW)).toHaveLength(7);
    for (const [file, src] of Object.entries(RAW)) {
      const code = src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
      expect(code, file).not.toMatch(/Math\.random|Date\.now|performance\.|\bdocument\b|\bwindow\b/);
      if (!file.endsWith('/rig.ts')) expect(code, file).not.toMatch(/from 'three'/);
    }
  });
});
