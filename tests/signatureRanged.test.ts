/**
 * The four signature ranged weapons: sculpts, element swatches, the mechanics of the string, and the
 * firing forms, both as Gate A tracks and on the real `PlayerAvatar`. Headless: three.js is only used
 * for its matrices.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BAKE_ISSUES, CHANNELS, CHANNEL_COUNT, arrayToPose, handFrame, outOfLimits, poseToArray, qRot, restPose, sampleArray, samplePose, strikeOpen, vLen, vSub } from '../src/combat/anim';
import { heavyTiming } from '../src/combat/strikeTiming';
import { PlayerAvatar } from '../src/player/PlayerAvatar';
import { PlayerState } from '../src/player/PlayerState';
import { createTuning } from '../src/tuning';
import type { GameContext } from '../src/types';
import { CELL, cachedMesh, sculptBone, trianglesOf, type BoneDef } from '../src/voxel/entities';
import { buildEntity } from '../src/voxel/entities';
import { GearRig, heldGroup, wieldGear } from '../src/voxel/gear';
import {
  CRANK, ELEMENTS, KNIVES_PER_HAND, OVERCHARGE, RANGED_FORMS, REST_RIG, SIGNATURE_RANGED, SIGNATURE_RANGED_IDS, applyRootMotion, bendFor, buildProjectile, buildSignatureRanged, footGap, formOf, gearPoint, getSignatureRanged, limbAt, stringLength,
  type RangedMove, type SignatureRangedDef, type SignatureRangedId,
} from '../src/voxel/signatureRanged';

const bonesOf = (d: { parts: SignatureRangedDef['parts'] }): BoneDef[] => d.parts.flatMap((p) => [...p.bones]);
const movesOf = (id: SignatureRangedId): RangedMove[] => [...formOf(id).light, formOf(id).heavy];
const MOVES = SIGNATURE_RANGED_IDS.flatMap((id) => movesOf(id).map((m) => [m.move.id, m, id] as const));
const BOWS = ['spirit_horn_bow', 'celestial_longbow'] as const;
const STRUNG = [...BOWS, 'zhuge_repeating_crossbow'] as const;
const at = (o: THREE.Object3D): THREE.Vector3 => (o.updateWorldMatrix(true, false), o.getWorldPosition(new THREE.Vector3()));
const cellsOf = (d: { parts: SignatureRangedDef['parts'] }, what: (color: number, glow: number) => string): string =>
  JSON.stringify(bonesOf(d).map((b) => { const out: string[] = []; sculptBone(b)?.forEach((x, y, z, c) => out.push(`${x},${y},${z}${what(c.color, c.glow)}`)); return out; }));
const raw = (m: RangedMove, t: number): Float64Array => { const a = new Float64Array(CHANNEL_COUNT); sampleArray(m.move, t, a); return a; };

describe('the weapons', () => {
  it('are the four asked for, and the lookup refuses others', () => {
    expect(SIGNATURE_RANGED.map((d) => d.id)).toEqual(['spirit_horn_bow', 'zhuge_repeating_crossbow', 'jade_throwing_knives', 'celestial_longbow']);
    expect(getSignatureRanged('spirit_horn_bow')).toBe(getSignatureRanged('spirit_horn_bow', { element: 'default' }));
    expect(() => getSignatureRanged('sling' as SignatureRangedId)).toThrow(/sling/);
    expect(() => getSignatureRanged('spirit_horn_bow', { element: 'mud' as 'jade' })).toThrow(/mud/);
  });

  it.each(SIGNATURE_RANGED)('$id: bones hang from bones, and every socket resolves', (def) => {
    for (const p of def.parts) {
      const seen = new Set<string>();
      p.bones.forEach((b, i) => {
        expect(b.parent === undefined, b.id).toBe(i === 0);
        if (b.parent !== undefined) expect(seen.has(b.parent), `${b.id} -> ${b.parent}`).toBe(true);
        expect(seen.has(b.id)).toBe(false);
        seen.add(b.id);
      });
      const ids = p.sockets.map((s) => s.id);
      expect(ids).toEqual(expect.arrayContaining(['muzzle', 'base', 'tip', 'core']));
      for (const s of p.sockets) if (s.bone !== undefined) expect(seen.has(s.bone), s.id).toBe(true);
    }
    const sockets = buildSignatureRanged(def.id).sockets;
    if (def.parts.length > 1) for (const s of ['L:tip', 'L:base', 'L:muzzle']) expect(sockets.has(s), s).toBe(true);
    else expect(sockets.has('offhand')).toBe(true);
  });

  it.each(SIGNATURE_RANGED)('$id and what it shoots are closed meshes inside their budgets', (def) => {
    for (const d of [def, def.projectile]) {
      const n = trianglesOf(bonesOf(d));
      expect(n).toBeGreaterThan(d === def ? 600 : 40);
      expect(n).toBeLessThanOrEqual(d.budget);
      expect(d.budget).toBeLessThanOrEqual(2400);
      const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
      for (const bone of bonesOf(d)) {
        const m = cachedMesh(bone);
        if (!m) continue;
        let volume = 0;
        for (let i = 0; i < m.indices.length; i += 3) {
          a.fromArray(m.positions, m.indices[i] * 3); b.fromArray(m.positions, m.indices[i + 1] * 3); c.fromArray(m.positions, m.indices[i + 2] * 3);
          volume += a.dot(b.cross(c)) / 6;
        }
        const [sx, sy, sz] = bone.scale ?? [1, 1, 1];
        expect(volume / (CELL ** 3 * sx * sy * sz) / sculptBone(bone)!.filled, `${d.id}/${bone.id}`).toBeCloseTo(1, 3);
      }
    }
    expect(buildSignatureRanged(def.id).triangles).toBe(trianglesOf(bonesOf(def)));
  });

  it('are gripped in something solid at the origin and sized for a 1.8 archer', () => {
    const size = (id: SignatureRangedId): THREE.Vector3 => new THREE.Box3().setFromObject(buildSignatureRanged(id).right, true).getSize(new THREE.Vector3());
    for (const d of SIGNATURE_RANGED) for (const p of d.parts) expect(sculptBone(p.bones[0])!.has(0, 0, 0), d.id).toBe(true);
    expect(size('spirit_horn_bow').z).toBeGreaterThan(1.2);
    expect(size('spirit_horn_bow').z).toBeLessThan(size('celestial_longbow').z - 0.2);
    expect(size('celestial_longbow').z).toBeGreaterThan(1.8);
    expect(size('celestial_longbow').z).toBeLessThan(2.6);
    expect(size('zhuge_repeating_crossbow').x).toBeLessThan(1.3);
  });

  it('pass through the gear pack unchanged: GearRig, heldGroup and wieldGear', () => {
    for (const def of SIGNATURE_RANGED) {
      const held = heldGroup(new GearRig(def));
      held.updateMatrixWorld(true);
      expect(held.rotation.x).toBe(def.aim);
      const body = buildEntity('cultivator', { gear: [] });
      wieldGear(body, def);
      expect(body.worn.get('hand')!.nodes).toHaveLength(bonesOf(def).length);
    }
  });

  it('keep the data modules free of three.js, the DOM, clocks and unseeded randomness', () => {
    const files = import.meta.glob(['../src/voxel/signatureRanged/*.ts', '!**/rig.ts', '!**/index.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(files).length).toBeGreaterThanOrEqual(10);
    for (const [file, src] of Object.entries(files)) expect(src, file).not.toMatch(/from\s+['"]three|from\s+['"][^'"]*\/(rig|index)['"]|\bdocument\b|\bwindow\.\w|Math\.random|Date\.now|performance\./);
  });
});

describe('elements', () => {
  it.each(SIGNATURE_RANGED_IDS)('%s is one sculpt in five paints, projectile and all', (id) => {
    const defs = ELEMENTS.map((element) => getSignatureRanged(id, { element }));
    for (const pick of [(d: SignatureRangedDef) => d, (d: SignatureRangedDef) => d.projectile]) {
      expect(new Set(defs.map((d) => cellsOf(pick(d), () => ''))).size, 'same cells').toBe(1);
      expect(new Set(defs.map((d) => cellsOf(pick(d), (c, g) => `:${c}/${g}`))).size, 'five paints').toBe(5);
    }
    expect(new Set(defs.map((d) => trianglesOf(bonesOf(d)))).size).toBeLessThanOrEqual(2);
  });

  it('glow, but inside a budget and never brighter than a paper lantern', () => {
    for (const id of SIGNATURE_RANGED_IDS) for (const element of ELEMENTS) {
      const def = getSignatureRanged(id, { element });
      let sum = 0, max = 0;
      for (const b of bonesOf(def)) sculptBone(b)?.forEach((_x, _y, _z, c) => { sum += c.glow; max = Math.max(max, c.glow); });
      expect(sum, `${id}/${element}`).toBeGreaterThan(1);
      expect(sum, `${id}/${element}`).toBeLessThanOrEqual(def.glowBudget);
      expect(max, `${id}/${element}`).toBeLessThan(1);
    }
  });
});

describe('the string', () => {
  it.each(STRUNG)('%s: does not stretch, and pulls its limbs back as it is drawn', (id) => {
    const bow = getSignatureRanged(id).bow!, rig = buildSignatureRanged(id);
    let last = -1;
    for (let i = 0; i <= 10; i++) {
      const draw = (bow.maxDraw * i) / 10;
      rig.apply({ ...REST_RIG, draw }).update(0.3);
      const nock = at(rig.nodes.find((n) => n.name === 'nock')!);
      expect(nock.y).toBeCloseTo(bow.braceY - draw, 9);
      for (const l of bow.limbs) {
        const bend = bendFor(bow, l, draw), [y, w] = limbAt(l, bend).tie;
        expect(Math.hypot(y - nock.y, w - bow.nockW)).toBeCloseTo(stringLength(bow, l), 3);
        // The drawn model agrees with the arithmetic: the last limb bone carries the tie, and the string points at it.
        const end = rig.nodes.find((n) => n.name === l.bones[l.bones.length - 1])!, out = l.side * l.tie[1];
        end.updateWorldMatrix(true, false);
        const tie = end.localToWorld(new THREE.Vector3(...(bow.plane === 'z' ? [0, l.tie[0], out] : [out, l.tie[0], 0]) as [number, number, number]));
        const string = rig.nodes.find((n) => n.name === l.string)!, along = new THREE.Vector3(0, 1, 0).applyQuaternion(string.getWorldQuaternion(new THREE.Quaternion()));
        expect(nock.clone().addScaledVector(along, stringLength(bow, l)).distanceTo(tie), l.string).toBeLessThan(5e-4);
        if (l.side > 0) { expect(bend).toBeGreaterThan(last); last = bend; }
      }
    }
    expect(last).toBeLessThan(1.2);
  });

  it('carries the arrow and the drawing hand with it', () => {
    for (const id of BOWS) {
      const rig = buildSignatureRanged(id), off = rig.sockets.get('offhand')!, before = at(off).y;
      rig.apply({ ...REST_RIG, draw: 0.4 }).update(0);
      expect(at(off).y).toBeCloseTo(before - 0.4, 9);
      const arrow = rig.nodes.find((n) => n.name === 'arrow')!;
      expect(arrow.visible).toBe(true);
      expect(at(arrow).distanceTo(at(off))).toBeLessThan(1e-9);
      rig.apply({ ...REST_RIG, load: 0 }).update(0);
      expect(arrow.visible).toBe(false);
      rig.play(null).update(0);
      expect(at(off).y).toBeCloseTo(before, 9);
    }
  });

  it('the crank swings its handle on a circle, and knives leave the hand one by one', () => {
    const rig = buildSignatureRanged('zhuge_repeating_crossbow'), handle = rig.sockets.get('offhand')!;
    rig.apply({ ...REST_RIG, crank: 0 }).update(0);
    const fwd = at(handle);
    rig.apply({ ...REST_RIG, crank: 1 }).update(0);
    expect(fwd.y - at(handle).y).toBeGreaterThan(0.2);
    expect(at(handle).distanceTo(new THREE.Vector3(...CRANK.at))).toBeCloseTo(CRANK.arm, 6);
    const knives = buildSignatureRanged('jade_throwing_knives');
    const count = (side: 'R' | 'L'): number => knives.nodes.filter((n, i) => n.name.startsWith('knife') && n.visible && (i >= knives.def.parts[0].bones.length) === (side === 'L')).length;
    for (let n = 0; n <= KNIVES_PER_HAND; n++) {
      knives.apply({ ...REST_RIG, load: n / KNIVES_PER_HAND, loadL: 1 }).update(0);
      expect([count('R'), count('L')]).toEqual([n, KNIVES_PER_HAND]);
    }
  });
});

describe('the bake', () => {
  it('found no hand out of reach and no joint past its limit', () => {
    expect(Object.keys(RANGED_FORMS)).toHaveLength(4);
    expect(BAKE_ISSUES.map((i) => `${i.move} @${i.t}: ${i.what}`)).toEqual([]);
  });
});

describe.each(MOVES)('move %s', (_id, m, weapon) => {
  it('stays inside the anatomical limits, and moves without a kink', () => {
    const eps = 1e-7, a = new Float64Array(CHANNEL_COUNT), b = new Float64Array(CHANNEL_COUNT), c = new Float64Array(CHANNEL_COUNT);
    for (let i = 0; i <= 200; i++) expect(outOfLimits(raw(m, i / 200)), `t = ${i / 200}`).toEqual([]);
    for (const t of m.move.times.slice(1, -1)) {
      sampleArray(m.move, t - eps, a); sampleArray(m.move, t, b); sampleArray(m.move, t + eps, c);
      for (let k = 0; k < CHANNEL_COUNT; k++) expect(Math.abs((c[k] - b[k]) - (b[k] - a[k])) / eps, `${CHANNELS[k]} at ${t}`).toBeLessThan(0.05);
    }
  });

  it('no joint snaps: nothing turns faster than an arm can', () => {
    const frames = Math.ceil(m.seconds * 60);
    let before = raw(m, 0);
    for (let i = 1; i <= frames; i++) {
      const now = raw(m, i / frames), pa = restPose(), pb = restPose();
      arrayToPose(before, pa); arrayToPose(now, pb);
      for (const side of [1, -1] as const) expect(vLen(vSub(handFrame(pa, side).at, handFrame(pb, side).at)), `hand ${side} at ${i / frames}`).toBeLessThan(0.34);
      before = now;
    }
  });

  it('looses inside its strike window, with marks in order', () => {
    const k = m.move.marks;
    expect(k.anticipate).toBeLessThanOrEqual(k.strikeOpen);
    expect(k.strikeOpen).toBeLessThan(k.strikeClose);
    expect(k.strikeClose).toBeLessThanOrEqual(k.recover);
    expect(k.recover).toBeLessThanOrEqual(1);
    expect(m.shots.length).toBeGreaterThan(0);
    for (const s of m.shots) expect(strikeOpen(m.move, s.t), `shot at ${s.t}`).toBe(true);
    // Something is there to loose, and has left a moment after.
    for (const s of m.shots) {
      const key = s.hand === 'L' ? 'loadL' : 'load';
      expect(m.rig(s.t)[key], `loaded at ${s.t}`).toBeGreaterThan(0.3);
      expect(m.rig(s.t + 0.03)[key]).toBeLessThan(m.rig(s.t)[key] - 0.3);
      if (getSignatureRanged(weapon).bow) {
        expect(m.rig(s.t).draw).toBeGreaterThan(getSignatureRanged(weapon).bow!.maxDraw * 0.7);
        expect(m.rig(s.t + 0.03).draw).toBeLessThan(0.001);
      }
    }
  });

  it('the off hand is on the string or the crank whenever it is said to be', () => {
    const def = getSignatureRanged(weapon);
    if (!def.bow) { expect(m.move.offHand).toBe('free'); return; }
    const rig = buildSignatureRanged(weapon), pose = restPose();
    for (let i = 0; i <= 120; i++) {
      const s = m.rig(i / 120);
      if (s.on < 1 || Math.abs(s.pull - s.draw) > 1e-6 && weapon !== 'zhuge_repeating_crossbow') continue;
      rig.apply(s).update(0);
      const p = at(rig.sockets.get('offhand')!);
      samplePose(m.move, i / 120, pose);
      expect(vLen(vSub(handFrame(pose, -1).at, gearPoint(pose, [p.x, p.y, p.z]))), `t = ${i / 120}`).toBeLessThan(0.03);
    }
    expect(m.move.offHand).toBe(weapon === 'zhuge_repeating_crossbow' ? 'grip' : 'free');
  });

  it('keeps the weapon the right way up, off the floor and off the face', () => {
    const pose = restPose(), def = getSignatureRanged(weapon), reachDown = def.bow?.plane === 'z' ? -new THREE.Box3().setFromObject(buildSignatureRanged(weapon).right).min.z : 0.2;
    for (let i = 0; i <= 100; i++) {
      const t = i / 100;
      samplePose(m.move, t, pose);
      const up = qRot(handFrame(pose, 1).grip, [0, 1, 0]);
      if (def.bow) expect(up[1], `up at ${t}`).toBeGreaterThan(0.25);
      const ground = m.root(t).flip % 1 === 0 ? gearPoint(pose, [0, 0, -reachDown])[1] + m.root(t).rise : 1;
      if (def.bow) expect(ground, `lowest point at ${t}`).toBeGreaterThan(-0.02);
    }
  });
});

describe.each(SIGNATURE_RANGED_IDS)('the %s form', (id) => {
  const form = formOf(id);

  it('chains 1 to 2 to 3 to ready without a jump, in the body and in the weapon', () => {
    for (let i = 0; i < 3; i++) {
      const a = raw(form.light[i], 1), b = raw(form.light[(i + 1) % 3], 0);
      for (let c = 0; c < CHANNEL_COUNT; c++) expect(Math.abs(a[c] - b[c]), `${i + 1}: ${CHANNELS[c]}`).toBeLessThan(1e-9);
      expect(form.light[i].rig(1)).toEqual({ ...REST_RIG });
      expect(form.light[i].rig(0)).toEqual({ ...REST_RIG });
    }
  });

  it('the charged shot and the carry share the ready stance', () => {
    const ready = raw(form.light[0], 0), carry = new Float64Array(CHANNEL_COUNT);
    poseToArray(form.carry.pose, carry);
    for (const other of [raw(form.heavy, 0), raw(form.heavy, 1), carry]) for (let c = 0; c < CHANNEL_COUNT; c++) expect(Math.abs(other[c] - ready[c]), CHANNELS[c]).toBeLessThan(1e-9);
  });

  it('the charged shot leaves on the frame the driver lands a Heavy', () => {
    const { marks } = form.heavy.move, hit = heavyTiming(marks.anticipate).hits[0];
    for (const s of form.heavy.shots) expect(s.t).toBeCloseTo(hit, 9);
    // At the coil it is fully charged and waiting.
    const coil = form.heavy.rig(marks.anticipate), bow = getSignatureRanged(id).bow;
    if (bow) expect(coil.draw).toBeGreaterThan(bow.maxDraw * 0.9);
    expect(coil.load).toBeGreaterThanOrEqual(1);
  });

  it('whole-body turns end where they began, and the feet stay on the ground', () => {
    for (const m of movesOf(id)) {
      for (const t of [0, 1]) for (const turn of [m.root(t).spin, m.root(t).flip]) expect(Math.abs(turn - Math.round(turn))).toBeLessThan(1e-9);
      const pose = restPose();
      for (const t of [0, 1]) {
        samplePose(m.move, t, pose);
        expect(footGap(pose) + m.root(t).rise).toBeCloseTo(0, 9);
      }
    }
  });
});

describe('what each finisher is', () => {
  /** Where the shot is pointed, radians above level. */
  const pitch = (m: RangedMove, k = 0): number => {
    const p = samplePose(m.move, m.shots[k].t, restPose()), d = qRot(handFrame(p, m.shots[k].hand === 'R' ? 1 : -1).grip, [0, 0, -1]);
    return Math.atan2(d[1], Math.hypot(d[0], d[2]));
  };
  /** And how far off straight ahead. */
  const yaw = (m: RangedMove, k = 0): number => {
    const p = samplePose(m.move, m.shots[k].t, restPose()), d = qRot(handFrame(p, m.shots[k].hand === 'R' ? 1 : -1).grip, [0, 0, -1]);
    return Math.atan2(-d[0], -d[2]);
  };

  it('ordinary shots go where the archer faces', () => {
    for (const id of SIGNATURE_RANGED_IDS) for (const m of [formOf(id).light[0], formOf(id).light[1], formOf(id).heavy]) m.shots.forEach((_s, k) => expect(Math.abs(yaw(m, k)), `${m.move.id} shot ${k}`).toBeLessThan(0.16));
    for (const id of STRUNG) for (const m of [formOf(id).light[0], formOf(id).heavy]) expect(Math.abs(pitch(m)), m.move.id).toBeLessThan(0.16);
  });

  it('Vaulting Volley: one whole back flip, three arrows from the air', () => {
    const m = formOf('spirit_horn_bow').light[2], [s] = m.shots;
    expect(m.root(1).flip).toBe(1);
    expect(m.root(s.t).flip).toBeCloseTo(1, 6);
    expect(s.count).toBe(3);
    expect(samplePose(m.move, s.t, restPose()).lift + m.root(s.t).rise).toBeGreaterThan(0.8);
  });

  it('Arrow Rain: five arrows at the sky', () => {
    const m = formOf('celestial_longbow').light[2];
    expect(pitch(m)).toBeGreaterThan(0.9);
    expect(m.shots[0].count).toBe(5);
    expect(formOf('celestial_longbow').heavy.rig(m.move.marks.anticipate + 0.5).load).toBeGreaterThan(1.2);
    expect(OVERCHARGE).toBeGreaterThan(1.2);
  });

  it('the crossbow fires one bolt to a turn of the crank: two, two, then a sweep of four', () => {
    const f = formOf('zhuge_repeating_crossbow');
    expect(f.light.map((m) => m.shots.length)).toEqual([2, 2, 4]);
    for (const m of f.light) for (const s of m.shots) expect(m.rig(s.t).crank).toBeCloseTo(1, 6);
    expect(yaw(f.light[2], 0) - yaw(f.light[2], 3)).toBeGreaterThan(0.25);
    expect(samplePose(f.heavy.move, f.heavy.shots[0].t, restPose()).crouch).toBeGreaterThan(0.25);
  });

  it('Fan of Knives: six knives from one whole spin, out all round; the leap throws both hands down', () => {
    const f = formOf('jade_throwing_knives'), fan = f.light[2];
    expect(Math.abs(fan.root(1).spin)).toBe(1);
    expect(fan.shots.map((s) => s.hand).join('')).toBe('RLRLRL');
    const ways = fan.shots.map((s, k) => (((yaw(fan, k) + fan.root(s.t).spin * Math.PI * 2) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)).sort((a, b) => a - b);
    const gaps = ways.map((w, i) => (i ? w - ways[i - 1] : w + Math.PI * 2 - ways[ways.length - 1]));
    expect(Math.max(...gaps), 'no quarter left open').toBeLessThan(Math.PI * 0.62);
    expect(f.heavy.shots.map((s) => s.hand).sort()).toEqual(['L', 'R']);
    for (const k of [0, 1]) expect(pitch(f.heavy, k)).toBeLessThan(-0.35);
  });
});

describe('on the real player avatar', () => {
  const stage = (id: SignatureRangedId): { avatar: PlayerAvatar; rig: ReturnType<typeof buildSignatureRanged>; tick: (m: RangedMove | null, dt: number) => void } => {
    const scene = new THREE.Scene(), state = new PlayerState();
    state.onGround = true; state.mode = 'ground';
    const avatar = new PlayerAvatar({ scene, tuning: createTuning(), voxel: { fx: { burst() {} } } } as unknown as GameContext, state);
    scene.add(avatar.root);
    const rig = buildSignatureRanged(id);
    for (const [item, grip] of [[rig.right, avatar.gripR], [rig.left, avatar.gripL]] as const) if (item) { item.rotation.x = -Math.PI / 2; grip.add(item); }
    avatar.carry(formOf(id).carry.pose, { left: true, offhand: rig.sockets.get('offhand') ?? null });
    let time = 0;
    const tick = (m: RangedMove | null, dt: number): void => {
      time += dt;
      const t = m ? avatar.playing()?.t ?? 1 : 0;
      rig.play(m, Math.min(1, t + (m ? dt / m.seconds : 0))).update(time);
      avatar.update({ dt, time, visualYOffset: 0, fade: 1, facingLook: true, steering: false, cameraRoll: 0 });
      if (m) applyRootMotion(avatar.root, m.root(avatar.playing()?.t ?? 1));
    };
    for (let i = 0; i < 90; i++) tick(null, 1 / 60);
    return { avatar, rig, tick };
  };

  it.each(STRUNG)('%s: the left fist is on the string or the crank, carried and through the whole chain', (id) => {
    const { avatar, rig, tick } = stage(id), off = rig.sockets.get('offhand')!;
    expect(at(avatar.gripL).distanceTo(at(off)), 'carried').toBeLessThan(0.03);
    for (const m of formOf(id).light) {
      avatar.play(m.move, m.seconds);
      const n = Math.round(m.seconds * 60);
      for (let i = 0; i < n; i++) {
        tick(m, m.seconds / n);
        const t = avatar.playing()?.t ?? 1, s = m.rig(t);
        // (For its first tenth of a second the avatar is still easing in from the pose before.)
        if (i < 8 || s.on < 1 || (id !== 'zhuge_repeating_crossbow' && Math.abs(s.pull - s.draw) > 1e-6)) continue;
        expect(at(avatar.gripL).distanceTo(at(off)), `${m.move.id} at ${t.toFixed(2)}`).toBeLessThan(0.05);
      }
    }
  });

  it('a back flip turns about the hips and leaves the root as it found it', () => {
    const { avatar, tick } = stage('spirit_horn_bow'), m = formOf('spirit_horn_bow').light[2];
    avatar.play(m.move, m.seconds);
    let upside = false;
    for (let i = 0; i < 90; i++) {
      tick(m, 1 / 60);
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(avatar.root.quaternion);
      if (up.y < -0.9) upside = true;
      expect(at(avatar.gripR).y, 'bow hand above the ground').toBeGreaterThan(0.3);
    }
    expect(upside).toBe(true);
    tick(null, 1 / 60);
    expect(Math.abs(avatar.root.rotation.x)).toBe(0);
  });

  it('what flies points down -Z from its tail', () => {
    for (const d of SIGNATURE_RANGED) {
      const box = new THREE.Box3().setFromObject(buildProjectile(d.projectile));
      expect(box.min.z).toBeCloseTo(-d.projectile.length, 1);
      expect(box.max.z).toBeLessThan(0.07);
    }
  });
});
