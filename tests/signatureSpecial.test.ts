/**
 * The four special weapons: sculpts, sockets, element variants, and their forms held to the same
 * contracts `martialAnim.test.ts` holds the game's own moves to. Headless.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  BAKE_ISSUES, CHANNELS, CHANNEL_COUNT, MOVES, SPIN, handFrame, mirrorArray, outOfLimits, poseToArray, qRot, restPose, sampleArray, samplePose, strikeOpen,
  vAdd, vLen, vSub, weaponPoint, type Move, type Vec3,
} from '../src/combat/anim';
import { heavyTiming, lightTiming } from '../src/combat/strikeTiming';
import { meshBone, sculptBone, type BoneDef } from '../src/voxel/entities';
import { heldGroup } from '../src/voxel/gear';
import { ELEMENTS, SPECIAL_FORMS, SPECIAL_IDS, allSpecials, buildSpecial, getSpecial, swatchOf, turnAt, type SpecialDef, type SpecialId } from '../src/voxel/signatureSpecial';

const PAIRS: readonly SpecialId[] = ['twin_hook_swords', 'wind_fire_wheels'];
const bonesOf = (d: SpecialDef): BoneDef[] => d.parts.flatMap((p) => [...p.bones]);
const movesOf = (id: SpecialId): Move[] => [...SPECIAL_FORMS[id].light, SPECIAL_FORMS[id].heavy];
const ALL = SPECIAL_IDS.flatMap(movesOf);
const byId = Object.fromEntries(ALL.map((m) => [m.id, m]));

function raw(move: Move, t: number): Float64Array {
  const a = new Float64Array(CHANNEL_COUNT);
  sampleArray(move, t, a);
  if (move.mirrored) mirrorArray(a, a);
  return a;
}
function expectSamePose(a: Float64Array, b: Float64Array, label: string): void {
  for (let c = 0; c < CHANNEL_COUNT; c++) {
    let d = Math.abs(a[c] - b[c]);
    if (c === SPIN) d = Math.abs(d - Math.round(d));
    expect(d, `${label}: ${CHANNELS[c]}`).toBeLessThan(1e-9);
  }
}
/** Where a named socket of the weapon is at `t`, in the figure's frame (before any whole-body turn). */
function socketAt(id: SpecialId, move: Move, t: number, socket: string, hand: 'R' | 'L' = 'R'): Vec3 {
  const part = getSpecial(id).parts.find((p) => p.hand === hand)!, s = part.sockets.find((x) => x.id === socket)!;
  const h = handFrame(samplePose(move, t, restPose()), hand === 'R' ? 1 : -1);
  return vAdd(h.at, qRot(h.grip, [s.at[0], s.at[2], -s.at[1]]));
}

describe('catalog', () => {
  it('is four weapons in five elements, each made once', () => {
    expect(allSpecials()).toHaveLength(SPECIAL_IDS.length * ELEMENTS.length);
    expect(new Set(allSpecials().map((d) => d.id)).size).toBe(20);
    for (const id of SPECIAL_IDS) {
      expect(getSpecial(id)).toBe(getSpecial(id, { element: 'default' }));
      expect(getSpecial(id).parts.map((p) => p.hand)).toEqual(PAIRS.includes(id) ? ['R', 'L'] : ['R']);
    }
    expect(() => getSpecial('nope' as SpecialId)).toThrow();
    expect(() => getSpecial('iron_war_fan', { element: 'mud' as 'jade' })).toThrow();
  });

  it.each(allSpecials().map((d) => [d.id, d] as const))('%s meshes cleanly, under 2,400 triangles', (_id, def) => {
    const rig = buildSpecial(def.weapon, { element: def.element });
    expect(rig.triangles).toBeGreaterThan(300);
    expect(rig.triangles).toBeLessThan(2400);
    for (const b of bonesOf(def)) {
      const m = meshBone(b);
      if (m) for (const list of [m.positions, m.colors, m.emissive]) expect(list.every(Number.isFinite), b.id).toBe(true);
    }
  });
});

describe('elements', () => {
  it.each(SPECIAL_IDS)('%s: a swatch recolours the same cells and nothing else', (id) => {
    const base = bonesOf(getSpecial(id)).map((b) => ({ ...b, cells: sculptBone(b) }));
    const looks = new Set<string>();
    for (const element of ELEMENTS) {
      const colours = new Set<string>();
      bonesOf(getSpecial(id, { element })).forEach((b, i) => {
        expect([b.id, b.parent, b.at, b.rest, b.scale]).toEqual([base[i].id, base[i].parent, base[i].at, base[i].rest, base[i].scale]);
        const s = sculptBone(b), was = base[i].cells;
        expect(s?.filled).toBe(was?.filled);
        s?.forEach((x, y, z, c) => {
          if (!was!.has(x, y, z) || was!.get(x, y, z)!.glow > 0 !== c.glow > 0) throw new Error(`${id}:${element} ${b.id} differs at ${x},${y},${z}`);
          colours.add(`${c.color}/${c.glow}`);
        });
      });
      looks.add([...colours].sort().join());
    }
    expect(looks.size).toBe(ELEMENTS.length);
  });

  it('glow is an accent: dim, and on few cells', () => {
    for (const def of allSpecials()) {
      const g = swatchOf(def.weapon, def.element).glow;
      expect(typeof g === 'number' ? 1 : g.glow, def.id).toBeLessThanOrEqual(0.7);
      let lit = 0, all = 0;
      for (const b of bonesOf(def)) sculptBone(b)?.forEach((_x, _y, _z, c) => { all++; if (c.glow > 0) lit++; });
      expect(lit, def.id).toBeGreaterThan(0);
      expect(lit / all, def.id).toBeLessThan(0.1);
    }
  });
});

describe('sockets', () => {
  it.each(SPECIAL_IDS)('%s has the GearRig sockets its kind needs', (id) => {
    const rig = buildSpecial(id), has = (s: string): boolean => rig.sockets.has(s);
    expect(has('tip') && has('base')).toBe(true);
    expect(has('L:tip') && has('L:base')).toBe(PAIRS.includes(id));
    expect(rig.left !== null).toBe(PAIRS.includes(id));
    expect(has('offhand')).toBe(id === 'dragon_kwan_dao');
    // The tip is at the metal: on the model, within a cell or two.
    const group = heldGroup(rig, 0);
    group.updateMatrixWorld(true);
    const tip = rig.sockets.get('tip')!.getWorldPosition(new THREE.Vector3()), v = new THREE.Vector3();
    let near = Infinity;
    rig.right.traverse((o) => {
      const p = (o as THREE.Mesh).isMesh ? (o as THREE.Mesh).geometry.getAttribute('position') : null;
      for (let i = 0; p && i < p.count; i++) near = Math.min(near, v.fromBufferAttribute(p as THREE.BufferAttribute, i).applyMatrix4(o.matrixWorld).distanceTo(tip));
    });
    expect(near).toBeLessThan(0.15);
  });

  it('the off hand of the kwan dao is where its moves were baked to hold', () => {
    const s = getSpecial('dragon_kwan_dao').parts[0].sockets.find((x) => x.id === 'offhand')!;
    for (const m of movesOf('dragon_kwan_dao')) expect(m.offAlong).toBe(s.at[1]);
  });
});

describe('the bake', () => {
  it('found no hand out of reach and no joint past its limit', () => {
    expect(BAKE_ISSUES.map((i) => `${i.move} @${i.t}: ${i.what}`)).toEqual([]);
  });

  it('adds nothing to the game\'s own move table', () => {
    for (const m of ALL) expect(MOVES[m.id], m.id).toBeUndefined();
    expect(new Set(ALL.map((m) => m.id)).size).toBe(16);
  });
});

describe.each(ALL.map((m) => [m.id, m] as const))('move %s', (_id, move) => {
  it('stays inside the anatomical limits, C1, and at rest at both ends', () => {
    const eps = 1e-6, a = new Float64Array(CHANNEL_COUNT), b = new Float64Array(CHANNEL_COUNT), c = new Float64Array(CHANNEL_COUNT);
    for (let i = 0; i <= 200; i++) expect(outOfLimits(raw(move, i / 200)), `t = ${i / 200}`).toEqual([]);
    for (const t of move.times.slice(1, -1)) {
      sampleArray(move, t - eps, a); sampleArray(move, t, b); sampleArray(move, t + eps, c);
      for (let k = 0; k < CHANNEL_COUNT; k++) expect(Math.abs(c[k] - 2 * b[k] + a[k]) / eps, `${CHANNELS[k]} @${t}`).toBeLessThan(0.02);
    }
    for (const t of [0, 1 - eps]) {
      sampleArray(move, t, a); sampleArray(move, t + eps, b);
      for (let k = 0; k < CHANNEL_COUNT; k++) expect(Math.abs(b[k] - a[k]) / eps, CHANNELS[k]).toBeLessThan(0.02);
    }
  });

  it('turns only to the left, by whole turns, and smoothly', () => {
    const at = Array.from({ length: 201 }, (_, i) => turnAt(move, i / 200) / (Math.PI * 2));
    expect(at[0]).toBe(0);
    expect(Math.abs(at[200] - Math.round(at[200]))).toBeLessThan(1e-9);
    for (let i = 1; i <= 200; i++) {
      expect(at[i]).toBeGreaterThanOrEqual(at[i - 1] - 1e-9);
      expect(at[i] - at[i - 1]).toBeLessThan(0.05);
    }
  });
});

describe.each(SPECIAL_IDS)('the %s form', (id) => {
  const form = SPECIAL_FORMS[id], ready = raw(form.light[0], 0);

  it('chains 1, 2, 3 and back to ready; the Heavy leaves from ready and returns', () => {
    for (let i = 0; i < 3; i++) expectSamePose(raw(form.light[i], 1), raw(form.light[(i + 1) % 3], 0), `hit ${i + 1}`);
    expectSamePose(raw(form.heavy, 0), ready, 'heavy start');
    expectSamePose(raw(form.heavy, 1), ready, 'heavy end');
    const carried = new Float64Array(CHANNEL_COUNT);
    poseToArray(form.carry.pose, carried);
    expectSamePose(carried, ready, 'carry');
    expect(form.carry.left).toBe(true);
  });

  it('the blade is live on the frame each blow lands', () => {
    for (const m of form.light) for (const t of lightTiming(form.cadence).hits) expect(strikeOpen(m, t), m.id).toBe(true);
    const k = heavyTiming(form.heavy.marks.anticipate, form.heavyHits);
    expect(k.hits).toHaveLength(form.heavyHits);
    for (const t of k.hits) expect(strikeOpen(form.heavy, t), `heavy at ${t}`).toBe(true);
  });

  it('no end of the weapon goes through the floor', () => {
    for (const m of movesOf(id)) for (const p of getSpecial(id).parts) for (const s of p.sockets) {
      for (let i = 0; i <= 100; i++) expect(socketAt(id, m, i / 100, s.id, p.hand)[1], `${m.id} ${p.hand}:${s.id} @${i / 100}`).toBeGreaterThan(0.03);
    }
  });

  it('grips with the off hand only the two-handed weapon, and there it is on the shaft', () => {
    for (const m of movesOf(id)) {
      expect(m.offHand).toBe(id === 'dragon_kwan_dao' ? 'grip' : 'free');
      if (m.offHand !== 'grip') continue;
      for (const t of m.times) {
        const pose = samplePose(m, t, restPose()), along = m.offAlong! + pose.slide;
        expect(along, `${m.id} @${t}`).toBeGreaterThan(0.25);
        expect(vLen(vSub(handFrame(pose, -1).at, weaponPoint(pose, 1, along))), `${m.id} @${t}`).toBeLessThan(1e-3);
      }
    }
  });
});

describe('what each move is', () => {
  const turns = (m: Move): number => Math.round(turnAt(m, 1) / (Math.PI * 2));
  const lift = (m: Move): number => Math.max(...Array.from({ length: 101 }, (_, i) => samplePose(m, i / 100, restPose()).lift));

  it('the spins are whole turns, made while the blade is live', () => {
    const count = Object.fromEntries(ALL.filter((m) => turns(m)).map((m) => [m.id, turns(m)]));
    expect(count).toEqual({ war_fan_3: 1, kwan_dao_3: 1, moon_wheels_2: 1, moon_wheels_3: 1, moon_wheels_heavy: 2 });
    for (const id of Object.keys(count)) expect(turnAt(byId[id], byId[id].marks.strikeClose) / (Math.PI * 2), id).toBeCloseTo(count[id], 2);
  });

  it('the knock-up rises off the ground with both hooks overhead', () => {
    const m = byId.tiger_hooks_3;
    expect(lift(m)).toBeGreaterThan(0.45);
    for (const hand of ['R', 'L'] as const) {
      expect(socketAt('twin_hook_swords', m, 0.14, 'tip', hand)[1]).toBeLessThan(0.7);
      expect(socketAt('twin_hook_swords', m, 0.48, 'tip', hand)[1]).toBeGreaterThan(3.2);
    }
  });

  it('the ankle sweep crosses the front below the knee', () => {
    const xs: number[] = [];
    for (let i = 20; i <= 64; i++) {
      const p = socketAt('twin_hook_swords', byId.tiger_hooks_2, i / 100, 'tip');
      expect(p[1], `@${i / 100}`).toBeLessThan(0.55);
      xs.push(p[0]);
    }
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(2);
  });

  it('the kwan dao jabs with its butt, and its two slams end at the ground in front', () => {
    const jab = byId.kwan_dao_2;
    expect(socketAt('dragon_kwan_dao', jab, 0.46, 'butt')[2]).toBeLessThan(-1.2);
    expect(socketAt('dragon_kwan_dao', jab, 0.46, 'tip')[2]).toBeGreaterThan(0.5);
    for (const [id, t] of [['kwan_dao_3', 0.68], ['kwan_dao_heavy', 0.385]] as const) {
      const p = socketAt('dragon_kwan_dao', byId[id], t, 'tip');
      expect(p[1], id).toBeLessThan(0.5);
      expect(p[2], id).toBeLessThan(-2);
    }
    expect(lift(byId.kwan_dao_heavy)).toBeCloseTo(0.7, 5);
  });

  it('the thrusts and lunges go out in front', () => {
    const reach = (m: Move, side: 1 | -1, t: number): number => -handFrame(samplePose(m, t, restPose()), side).at[2];
    expect(reach(byId.war_fan_heavy, 1, 0.38)).toBeGreaterThan(0.8);
    for (const side of [1, -1] as const) {
      expect(reach(byId.tiger_hooks_heavy, side, 0.4)).toBeGreaterThan(0.6);
      expect(reach(byId.moon_wheels_3, side, 0.52)).toBeGreaterThan(0.6);
    }
  });

  it('the wheels stay ahead of the knuckles: no ring swings back over the forearm', () => {
    const pose = restPose();
    for (const m of movesOf('wind_fire_wheels')) for (let i = 0; i <= 100; i++) for (const side of [1, -1] as const) {
      const h = handFrame(samplePose(m, i / 100, pose), side), fore = vSub(h.at, h.elbow), ahead = qRot(h.grip, [0, -1, 0]);
      expect((fore[0] * ahead[0] + fore[1] * ahead[1] + fore[2] * ahead[2]) / vLen(fore), `${m.id} ${side} @${i / 100}`).toBeGreaterThan(0);
    }
  });
});

describe('purity', () => {
  it('only the rig imports three.js, and nothing reads a clock or rolls a die', () => {
    const files = import.meta.glob('../src/voxel/signatureSpecial/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(files).length).toBeGreaterThan(8);
    for (const [file, text] of Object.entries(files)) {
      expect(/Math\.random|performance\.now|Date\.now/.test(text), file).toBe(false);
      if (!/\/(rig|index)\.ts$/.test(file)) expect(/from '(three|[^']*\/rig)'/.test(text), file).toBe(false);
    }
  });
});
