/**
 * The four signature swords: sculpts and sockets, the five element looks, and the martial forms
 * held to the same contract as Gate A's own moves (`martialAnim.test.ts`), plus the full-body spin.
 * Headless: three.js is only used for its matrices.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  BAKE_ISSUES, CHANNELS, CHANNEL_COUNT, MOVES, RIG, bodyPoint, handFrame, outOfLimits, poseToArray, qConj, qMul, qRot, qX, qY, restPose,
  sampleArray, samplePose, strikeOpen, tipPath, torsoQuat, vLen, vSub, weaponPoint, type BodyPose, type Vec3,
} from '../src/combat/anim';
import { heavyTiming, lightTiming } from '../src/combat/strikeTiming';
import { PlayerAvatar } from '../src/player/PlayerAvatar';
import { PlayerState } from '../src/player/PlayerState';
import { cachedMesh, sculptBone, trianglesOf, type BoneDef } from '../src/voxel/entities';
import { GEAR, heldGroup, type GearDef } from '../src/voxel/gear';
import {
  ELEMENTS, SIGNATURE_SWORD_IDS, SWORD_CARRIES, SWORD_FORMS, SWORD_MOVES, buildSignatureSword, movesOf, signatureSword, spinFigure, swatchOf, turnAt,
  type SignatureMove, type SignatureSwordId,
} from '../src/voxel/signatureSwords';
import type { GameContext } from '../src/types';

const IDS = SIGNATURE_SWORD_IDS, TAU = Math.PI * 2, SAMPLES = 200;
const bonesOf = (g: GearDef): BoneDef[] => g.parts.flatMap((p) => [...p.bones]);
const worldPos = (o: THREE.Object3D): THREE.Vector3 => (o.updateWorldMatrix(true, false), o.getWorldPosition(new THREE.Vector3()));
const ALL = Object.values(SWORD_MOVES);
const swordOf = (m: SignatureMove): SignatureSwordId => IDS.find((id) => movesOf(id).includes(m))!;
const sides = (id: SignatureSwordId): (1 | -1)[] => (signatureSword(id).parts.length > 1 ? [1, -1] : [1]);

/** Every solid vertex of what one hand holds (silk left out), in the sword's own space. */
function cloud(id: SignatureSwordId, side: 1 | -1): Vec3[] {
  const rig = buildSignatureSword(id), item = side > 0 ? rig.right : rig.left!, seen = new Map<string, Vec3>(), v = new THREE.Vector3();
  item.updateMatrixWorld(true);
  item.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || ['ribbon', 'tassel', 'silk', 'scarf'].includes(o.name)) return;
    const pos = mesh.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      seen.set(`${v.x.toFixed(2)},${v.y.toFixed(2)},${v.z.toFixed(2)}`, [v.x, v.y, v.z]);
    }
  });
  return [...seen.values()];
}
const CLOUDS = Object.fromEntries(IDS.map((id) => [id, sides(id).map((side) => ({ side, points: cloud(id, side) }))]));
/** Those vertices where `pose` holds them: [figure space, sword space]. */
function* held(id: SignatureSwordId, pose: BodyPose): Generator<[Vec3, Vec3]> {
  for (const { side, points } of CLOUDS[id]) {
    const h = handFrame(pose, side);
    for (const c of points) {
      const d = qRot(h.grip, [c[0], c[2], -c[1]]);
      yield [[h.at[0] + d[0], h.at[1] + d[1], h.at[2] + d[2]], c];
    }
  }
}
const lowest = (m: SignatureMove, t: number): number => {
  let low = Infinity;
  for (const [p] of held(swordOf(m), samplePose(m, t, restPose()))) low = Math.min(low, p[1]);
  return low;
};

// ============================================================================ sculpts

describe('the swords', () => {
  it('are four, apart from the gear the game already has', () => {
    expect(IDS).toEqual(['cloud_swallow_sabers', 'thunder_jade_jian', 'crimson_lotus_dao', 'obsidian_greatsword']);
    for (const id of IDS) expect(GEAR.some((g) => g.id.startsWith(id))).toBe(false);
    expect(() => signatureSword('banana' as SignatureSwordId)).toThrow(/banana/);
    expect(() => signatureSword('thunder_jade_jian', 'mud' as 'jade')).toThrow(/mud/);
  });

  it.each(IDS)('%s stays under 2.4k triangles in every element', (id) => {
    for (const element of ELEMENTS) {
      const n = buildSignatureSword(id, { element }).triangles;
      expect(n).toBe(trianglesOf(bonesOf(signatureSword(id, element))));
      expect(n).toBeGreaterThan(500);
      expect(n).toBeLessThan(2400);
    }
  });

  it.each(IDS)('%s has the sockets its class asks for, and they lie on the blade', (id) => {
    const rig = buildSignatureSword(id), pair = id === 'cloud_swallow_sabers', two = id === 'obsidian_greatsword';
    expect([...rig.sockets.keys()].sort()).toEqual(pair ? ['L:base', 'L:tip', 'base', 'tip'] : two ? ['base', 'offhand', 'tip'] : ['base', 'tip']);
    expect(rig.left !== null).toBe(pair);
    for (const [item, prefix] of [[rig.right, ''], [rig.left, 'L:']] as const) {
      if (!item) continue;
      const box = new THREE.Box3().setFromPoints(cloud(id, prefix ? -1 : 1).map((p) => new THREE.Vector3(...p)));
      const tip = worldPos(rig.sockets.get(`${prefix}tip`)!), base = worldPos(rig.sockets.get(`${prefix}base`)!);
      expect(Math.abs(tip.y - box.max.y)).toBeLessThan(0.1);
      expect(base.y).toBeGreaterThan(0.2);
      expect(base.y).toBeLessThan(0.5);
      expect(box.min.x).toBeCloseTo(-box.max.x, 5);
    }
    const grip = sculptBone(rig.def.parts[0].bones[0])!;
    expect(grip.has(0, 0, 0)).toBe(true);
    expect(grip.has(1, 0, 0) || grip.has(0, 0, 1)).toBe(false);
    if (two) {
      const y = Math.round(worldPos(rig.sockets.get('offhand')!).y * 16);
      expect(grip.has(0, y, 0)).toBe(true);
    }
  });

  it.each(IDS)('%s is closed, finite and faces outwards', (id) => {
    for (const bone of bonesOf(signatureSword(id))) {
      const m = cachedMesh(bone)!, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
      expect(m.positions.every(Number.isFinite)).toBe(true);
      let volume = 0;
      for (let i = 0; i < m.indices.length; i += 3) {
        a.fromArray(m.positions, m.indices[i] * 3); b.fromArray(m.positions, m.indices[i + 1] * 3); c.fromArray(m.positions, m.indices[i + 2] * 3);
        volume += a.dot(b.cross(c)) / 6;
      }
      const [sx, sy, sz] = bone.scale ?? [1, 1, 1];
      expect((volume * 4096) / (sx * sy * sz) / sculptBone(bone)!.filled, bone.id).toBeCloseTo(1, 3);
    }
  });
});

describe('element looks', () => {
  const cells = (g: GearDef): string => JSON.stringify(bonesOf(g).map((b) => { const out: string[] = []; sculptBone(b)!.forEach((x, y, z) => out.push(`${x},${y},${z}`)); return [b.id, out.sort()]; }));
  const colours = (g: GearDef): string => JSON.stringify(bonesOf(g).map((b) => [...cachedMesh(b)!.colors]));

  it.each(IDS)('%s: five repaints of one sculpt', (id) => {
    const defs = ELEMENTS.map((e) => signatureSword(id, e));
    expect(signatureSword(id)).toBe(defs[0]);
    for (const d of defs) {
      expect(cells(d)).toBe(cells(defs[0]));
      expect(d.parts.map((p) => p.sockets)).toEqual(defs[0].parts.map((p) => p.sockets));
    }
    expect(new Set(defs.map(colours)).size).toBe(5);
  });

  it('bones no element touches are the same object, and the same buffer, in all five', () => {
    for (const [id, bone] of [['cloud_swallow_sabers', 'point'], ['crimson_lotus_dao', 'blade'], ['crimson_lotus_dao', 'point']] as const) {
      const all = ELEMENTS.map((e) => signatureSword(id, e).parts[0].bones.find((b) => b.id === bone));
      expect(new Set(all).size, `${id}/${bone}`).toBe(1);
    }
  });

  it('glow is an accent: every lit cell stays under 1, and few cells are lit', () => {
    for (const id of IDS) for (const e of ELEMENTS) {
      expect(swatchOf(id, e).glow.glow).toBeGreaterThan(0);
      let lit = 0, filled = 0;
      for (const b of bonesOf(signatureSword(id, e))) sculptBone(b)!.forEach((_x, _y, _z, c) => { filled++; if (c.glow > 0) { lit++; expect(c.glow).toBeLessThan(0.8); } });
      expect(lit / filled, `${id} ${e}`).toBeLessThan(0.2);
    }
  });
});

// ============================================================================ moves

const raw = (m: SignatureMove, t: number): Float64Array => { const a = new Float64Array(CHANNEL_COUNT); sampleArray(m, t, a); return a; };
function expectSame(a: Float64Array, b: Float64Array, label: string): void {
  for (let c = 0; c < CHANNEL_COUNT; c++) expect(Math.abs(a[c] - b[c]), `${label}: ${CHANNELS[c]}`).toBeLessThan(1e-9);
}

describe('the bake', () => {
  it('found no hand out of reach and no joint past its limit', () => {
    expect(BAKE_ISSUES.map((i) => `${i.move} @${i.t}: ${i.what}`)).toEqual([]);
  });
  it('made sixteen moves of its own, and added none to the game\'s table', () => {
    expect(ALL).toHaveLength(16);
    for (const m of ALL) expect(MOVES[m.id]).toBeUndefined();
  });
});

describe.each(ALL.map((m) => [m.id, m] as const))('move %s', (_id, move) => {
  it('stays inside the anatomical limits, without a kink, at rest at both ends', () => {
    const eps = 1e-6;
    for (let i = 0; i <= SAMPLES; i++) expect(outOfLimits(raw(move, i / SAMPLES)), `t = ${i / SAMPLES}`).toEqual([]);
    for (const t of [...move.times.slice(1, -1), ...Array.from({ length: SAMPLES - 1 }, (_, i) => (i + 1) / SAMPLES)]) {
      const a = raw(move, t - eps), b = raw(move, t), c = raw(move, t + eps);
      for (let k = 0; k < CHANNEL_COUNT; k++) expect(Math.abs(c[k] - 2 * b[k] + a[k]) / eps, `${CHANNELS[k]} at t = ${t}`).toBeLessThan(0.02);
      expect(Math.abs(turnAt(move, t + eps) - 2 * turnAt(move, t) + turnAt(move, t - eps)) / eps, `turn at t = ${t}`).toBeLessThan(0.02);
    }
    for (const [x, y] of [[0, eps], [1 - eps, 1]]) {
      const a = raw(move, x), b = raw(move, y);
      for (let k = 0; k < CHANNEL_COUNT; k++) expect(Math.abs(b[k] - a[k]) / eps).toBeLessThan(0.02);
    }
  });

  it('turns only one way, and comes round to the front', () => {
    expect(turnAt(move, 0)).toBe(0);
    const end = turnAt(move, 1) / TAU;
    expect(Math.abs(end - Math.round(end))).toBeLessThan(1e-9);
    let last = 0;
    for (let i = 1; i <= SAMPLES; i++) {
      const now = turnAt(move, i / SAMPLES);
      expect((now - last) * Math.sign(end)).toBeGreaterThanOrEqual(-1e-9);
      last = now;
    }
  });

  it('meets its target inside its strike window', () => {
    expect(move.cue.contact.length).toBeGreaterThan(0);
    for (const t of move.cue.contact) expect(strikeOpen(move, t), `contact at ${t}`).toBe(true);
    expect(move.cue.seconds).toBeGreaterThan(0.2);
  });

  it('keeps the sword out of the ground, the head and the trunk', () => {
    const id = swordOf(move), pose = restPose();
    let low = Infinity, head = 0, trunk = 0;
    for (let i = 0; i <= 100; i++) {
      samplePose(move, i / 100, pose);
      const back = qConj(torsoQuat(pose)), waist = bodyPoint(pose, [0, RIG.waistY, 0]);
      const hips = qConj(qMul(qX(-pose.leanFwd), qY(pose.hipYaw))), pivot = bodyPoint(pose, [0, RIG.leanY, 0]);
      for (const [p, own] of held(id, pose)) {
        low = Math.min(low, p[1]);
        const q = qRot(back, vSub(p, waist));
        if (Math.abs(q[0]) < 0.13 && q[1] > 0.55 && q[1] < 0.84 && Math.abs(q[2]) < 0.13) head++;
        // (A pommel may press a tenth of a voxel into the robe; a blade may not touch it.)
        const give = own[1] < 0 ? 0.11 : 0, r = qRot(hips, vSub(p, pivot));
        if (Math.abs(q[0]) < 0.22 - give && q[1] > 0 && q[1] < 0.5 && q[2] > give - 0.13 && q[2] < 0.13) trunk++;
        if (Math.abs(r[0]) < 0.24 - give && r[1] > -0.5 && r[1] < 0 && r[2] > give - 0.17 && r[2] < 0.17) trunk++;
      }
    }
    expect(low, 'lowest point').toBeGreaterThan(0);
    expect(head, 'through the head').toBe(0);
    expect(trunk, 'through the body').toBe(0);
  });
});

describe.each(IDS)('the form of %s', (id) => {
  const [a, b, c, heavy] = movesOf(id), ready = raw(a, 0);

  it('flows 1, 2, 3 and back to ready; the Heavy starts and ends there too', () => {
    expectSame(raw(a, 1), raw(b, 0), '1 -> 2');
    expectSame(raw(b, 1), raw(c, 0), '2 -> 3');
    expectSame(raw(c, 1), ready, '3 -> ready');
    expectSame(raw(heavy, 0), ready, 'ready -> Heavy');
    expectSame(raw(heavy, 1), ready, 'Heavy -> ready');
    const carried = new Float64Array(CHANNEL_COUNT);
    poseToArray(SWORD_CARRIES[id].pose, carried);
    expectSame(carried, ready, 'carry');
  });

  it('is live on the frames the driver lands its blows', () => {
    for (const m of [a, b, c]) for (const t of lightTiming(0.4).hits) expect(strikeOpen(m, t), m.id).toBe(true);
    const timing = heavyTiming(heavy.marks.anticipate, heavy.cue.contact.length);
    expect(heavy.cue.seconds).toBeCloseTo(timing.duration, 9);
    timing.hits.forEach((t, i) => {
      expect(strikeOpen(heavy, t)).toBe(true);
      expect(heavy.cue.contact[i]).toBeCloseTo(t, 9);
    });
    expect(SWORD_FORMS[id].combo).toHaveLength(3);
  });

  it('puts the off hand on the weapon only where there is a socket for it', () => {
    const socket = buildSignatureSword(id).sockets.get('offhand'), pose = restPose();
    for (const m of [a, b, c, heavy]) {
      expect(m.offHand, m.id).toBe(socket ? 'grip' : 'free');
      if (!socket) continue;
      expect(m.offAlong).toBeCloseTo(worldPos(socket).y, 9);
      for (const t of m.times) {
        samplePose(m, t, pose);
        const along = m.offAlong! + pose.slide;
        expect(along, `${m.id} @${t}`).toBeLessThan(-0.12);
        expect(along, `${m.id} @${t}`).toBeGreaterThan(-0.44);
        expect(vLen(vSub(handFrame(pose, -1).at, weaponPoint(pose, 1, along))), `${m.id} @${t}`).toBeLessThan(1e-3);
      }
    }
  });
});

describe('what the arts are named for', () => {
  const M = SWORD_MOVES, at = (m: SignatureMove, t: number): BodyPose => samplePose(m, t, restPose());
  const turns = (m: SignatureMove): number => Math.round(turnAt(m, 1) / TAU);
  const peak = (m: SignatureMove): number => Math.max(...Array.from({ length: 101 }, (_, i) => at(m, i / 100).lift));
  const travel = (m: SignatureMove, side: 1 | -1, t0: number, t1: number): number => {
    const path = tipPath(m, 1.3, 200, side).slice(Math.round(t0 * 200), Math.round(t1 * 200) + 1);
    return path.slice(1).reduce((d, p, i) => d + vLen(vSub(p, path[i])), 0);
  };

  it('spins: once for the spinning cuts, twice for the cyclone, never for the rest', () => {
    expect(Object.fromEntries(ALL.filter((m) => turns(m) !== 0).map((m) => [m.id, turns(m)]))).toEqual({ swallow_2: -1, swallow_heavy: -2, lotus_2: -1, lotus_3: 1, lotus_heavy: 1, obsidian_3: 1 });
  });

  it('sabers: both hands cut in the first hit, scissor in the second, and the third leaves the ground', () => {
    expect(travel(M.swallow_1, 1, 0.14, 0.44)).toBeGreaterThan(2);
    expect(travel(M.swallow_1, -1, 0.44, 0.74)).toBeGreaterThan(2);
    const gap = (t: number): number => vLen(vSub(handFrame(at(M.swallow_2, t), 1).at, handFrame(at(M.swallow_2, t), -1).at));
    expect(gap(0.48)).toBeGreaterThan(1);
    expect(gap(0.66)).toBeLessThan(0.25);
  });

  it('knock-ups start low, leave the ground and end over the head', () => {
    for (const m of [M.swallow_3, M.lotus_heavy]) {
      expect(m.cue.launch).toBe(true);
      expect(peak(m)).toBeGreaterThan(0.45);
      const h = tipPath(m, 1.3, 100).map((p) => p[1]), top = h.indexOf(Math.max(...h));
      expect(Math.min(...h.slice(10, top))).toBeLessThan(0.75);
      expect(h[top]).toBeGreaterThan(3.2);
    }
  });

  it('slams leave the ground and bring the edge down to it', () => {
    for (const m of [M.lotus_3, M.obsidian_3, M.obsidian_heavy]) {
      const t = m.cue.contact[m.cue.contact.length - 1];
      expect(m.cue.slam).toBe(true);
      expect(peak(m)).toBeGreaterThan(0.25);
      expect(Math.min(lowest(m, t), lowest(m, t + 0.02)), m.id).toBeLessThan(0.35);
    }
    expect(lowest(M.obsidian_heavy, M.obsidian_heavy.cue.contact[0])).toBeLessThan(0.15);
  });

  it('thrusts: the lunge is at full stretch when it lands, and the flurry has three points, the last the deepest', () => {
    const out = (m: SignatureMove, t: number): number => -weaponPoint(at(m, t), 1, 1.66)[2];
    expect(out(M.thunder_3, 0.42)).toBeGreaterThan(out(M.thunder_1, 0.36) + 0.3);
    expect(out(M.thunder_3, 0.42)).toBeGreaterThan(2.5);
    const hits = M.thunder_heavy.cue.contact.map((t) => out(M.thunder_heavy, t)), between = [0.385, 0.55].map((t) => out(M.thunder_heavy, t));
    for (const pulled of between) for (const h of hits) expect(h).toBeGreaterThan(pulled + 0.25);
    expect(Math.max(...hits)).toBe(hits[2]);
  });
});

// ============================================================================ on the player

describe('on the player', () => {
  it.each(IDS)('%s: the avatar holds it where the pose layer says, through a spin', (id) => {
    const scene = new THREE.Group(), state = new PlayerState();
    state.mode = 'ground';
    state.onGround = true;
    const ctx = { scene, tuning: { runSpeed: 9, flySpeed: 20 }, voxel: { fx: { burst: () => undefined } } } as unknown as GameContext;
    const avatar = new PlayerAvatar(ctx, state), rig = buildSignatureSword(id), group = heldGroup(rig);
    group.rotation.x = 0;
    avatar.gripR.add(group);
    avatar.carry(SWORD_CARRIES[id].pose, { left: true, offhand: rig.sockets.get('offhand') ?? null });
    const step = (dt: number): void => avatar.update({ dt, time: 1, visualYOffset: 0, fade: 1, facingLook: true, steering: false, cameraRoll: 0 });
    const m = movesOf(id)[2], t = m.times[Math.floor(m.times.length / 2)];
    avatar.hold(m, t);
    spinFigure(avatar, m, t);
    for (let i = 0; i < 60; i++) step(1 / 60);
    const pose = samplePose(m, t, restPose()), fist = qRot(qY(turnAt(m, t)), handFrame(pose, 1).at);
    const got = avatar.gripR.getWorldPosition(new THREE.Vector3());
    expect(got.distanceTo(new THREE.Vector3(...fist))).toBeLessThan(0.02);
    expect(avatar.root.rotation.y).toBe(0);
    if (m.offHand === 'grip') {
      const hand = avatar.gripL.getWorldPosition(new THREE.Vector3()), want = qRot(qY(turnAt(m, t)), weaponPoint(pose, 1, m.offAlong! + pose.slide));
      expect(hand.distanceTo(new THREE.Vector3(...want))).toBeLessThan(0.03);
    }
    spinFigure(avatar, null);
    expect(avatar.root.children[0].rotation.y).toBe(0);
  });
});

describe('purity', () => {
  it('only the rig touches three.js; no DOM, clock or chance anywhere', () => {
    const files = import.meta.glob('../src/voxel/signatureSwords/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(files).length).toBeGreaterThanOrEqual(7);
    for (const [file, src] of Object.entries(files)) {
      const code = src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|\s)\/\/[^\n]*/g, '$1');
      expect(code, file).not.toMatch(/\bdocument\b|\bwindow\s*\.|Math\.random|Date\.now|new Date|performance\./);
      if (!/\/(rig|index)\.ts$/.test(file)) expect(code, file).not.toMatch(/from\s+['"]three|from\s+['"][^'"]*\/(rig|index|material)['"]|from\s+['"]\.\.\/(gear|entities)['"]/);
    }
  });
});
