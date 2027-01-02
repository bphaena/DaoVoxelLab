/**
 * The martial pose layer (`src/combat/anim`): every move of every class stays inside the body's
 * limits, flows without a kink, chains into the next without a jump, and has its blade live on the
 * frame the driver lands the hit. Pure: no three.js.
 */
import { describe, expect, it } from 'vitest';
import {
  BAKE_ISSUES, CARRIES, CHANNELS, CHANNEL_COUNT, LIMITS, MOVES, MOVE_SETS, RIG, SPIN, carryOf, dashMove, handFrame, heavyMove, kickMove,
  lightMove, mirror, mirrorArray, outOfLimits, poseToArray, reach, restPose, sampleArray, samplePose, shoulderAt, shoulderQuat, strikeOpen,
  tipPath, toolMove, weaponPoint, qRot, vAdd, vLen, vSub, type AnimClass, type BodyPose, type Move, type Vec3,
} from '../src/combat/anim';
import { CLASS_STATS, KICK } from '../src/combat/weapons/classes';
import { dashTiming, heavyTiming, kickTiming, lightTiming } from '../src/combat/strikeTiming';
import { PACK } from '../src/packs/weaponDoorPack';

const CLASSES = Object.keys(MOVE_SETS) as AnimClass[];
const ALL = Object.values(MOVES);
const SAMPLES = 200;

/** The pose of a move at `t` as the body would wear it (mirrored), before clamping. */
function raw(move: Move, t: number): Float64Array {
  const a = new Float64Array(CHANNEL_COUNT);
  sampleArray(move, t, a);
  if (move.mirrored) mirrorArray(a, a);
  return a;
}

/** Poses match: every channel, the weapon's spin up to whole turns. */
function expectSamePose(a: Float64Array, b: Float64Array, label: string): void {
  for (let c = 0; c < CHANNEL_COUNT; c++) {
    let d = Math.abs(a[c] - b[c]);
    if (c === SPIN) d = Math.abs(d - Math.round(d));
    expect(d, `${label}: ${CHANNELS[c]}`).toBeLessThan(1e-9);
  }
}

describe('the track bake', () => {
  it('found no hand out of reach and no joint past its limit', () => {
    expect(BAKE_ISSUES.map((i) => `${i.move} @${i.t}: ${i.what}`)).toEqual([]);
  });

  it('every class has its combo, a Heavy and the Dash art its stats name', () => {
    for (const cls of CLASSES) {
      const st = CLASS_STATS[cls];
      expect(MOVE_SETS[cls].light.length, cls).toBeGreaterThan(0);
      for (let step = 0; step < st.hits; step++) expect(lightMove(cls, step)).toBeDefined();
      expect(heavyMove(cls)).toBeDefined();
      // (A class with a Dash art has a move for it. The reverse is not asked: a form may know more than the class throws.)
      if (st.dashArt) expect(dashMove(cls), `${cls} dash`).not.toBeNull();
    }
    expect(kickMove().arms).toBe(false);
    expect(toolMove('hammer')).toBeDefined();
    expect(toolMove('recoil')).toBeDefined();
  });
});

describe.each(ALL.map((m) => [m.id, m] as const))('move %s', (_id, move) => {
  it(`stays inside the anatomical limits over ${SAMPLES} samples`, () => {
    for (let i = 0; i <= SAMPLES; i++) {
      const a = raw(move, i / SAMPLES);
      expect(outOfLimits(a), `t = ${i / SAMPLES}`).toEqual([]);
      for (let c = 0; c < CHANNEL_COUNT; c++) expect(Number.isFinite(a[c])).toBe(true);
    }
  });

  it('is C1: no channel changes speed at a stroke, at a keyframe or between', () => {
    const eps = 1e-6;
    const before = new Float64Array(CHANNEL_COUNT), at = new Float64Array(CHANNEL_COUNT), after = new Float64Array(CHANNEL_COUNT);
    const times = [...move.times.slice(1, -1), ...Array.from({ length: SAMPLES - 1 }, (_, i) => (i + 1) / SAMPLES)];
    for (const t of times) {
      sampleArray(move, t - eps, before);
      sampleArray(move, t, at);
      sampleArray(move, t + eps, after);
      for (let c = 0; c < CHANNEL_COUNT; c++) {
        const into = (at[c] - before[c]) / eps, out = (after[c] - at[c]) / eps;
        expect(Math.abs(out - into), `${CHANNELS[c]} at t = ${t}`).toBeLessThan(0.02);
      }
    }
  });

  it('starts and ends at rest, and its marks are in order', () => {
    const a = new Float64Array(CHANNEL_COUNT), b = new Float64Array(CHANNEL_COUNT);
    for (const [t0, t1] of [[0, 1e-6], [1 - 1e-6, 1]]) {
      sampleArray(move, t0, a);
      sampleArray(move, t1, b);
      for (let c = 0; c < CHANNEL_COUNT; c++) expect(Math.abs(b[c] - a[c]) / 1e-6, CHANNELS[c]).toBeLessThan(0.02);
    }
    const m = move.marks;
    expect(m.anticipate).toBeGreaterThanOrEqual(0);
    expect(m.strikeOpen).toBeGreaterThanOrEqual(m.anticipate);
    expect(m.strikeClose).toBeGreaterThan(m.strikeOpen);
    expect(m.recover).toBeGreaterThanOrEqual(m.strikeClose);
    expect(m.recover).toBeLessThanOrEqual(1);
  });

  it('never stretches an arm: each fist is two bones from its shoulder', () => {
    const pose = restPose();
    for (let i = 0; i <= 40; i++) {
      samplePose(move, i / 40, pose);
      for (const side of [1, -1] as const) {
        const h = handFrame(pose, side), sh = shoulderAt(pose, side);
        expect(vLen(vSub(h.elbow, sh))).toBeCloseTo(RIG.upperArm, 9);
        expect(vLen(vSub(h.at, h.elbow))).toBeCloseTo(RIG.foreArm, 9);
      }
    }
  });
});

describe.each(CLASSES)('the %s form', (cls) => {
  const set = MOVE_SETS[cls];
  const ready = raw(lightMove(cls, 0), 0);

  it('chains: each hit starts in the pose the one before it ended in, and the last returns to ready', () => {
    for (let i = 0; i < set.light.length; i++) {
      const next = (i + 1) % set.light.length;
      expectSamePose(raw(lightMove(cls, i), 1), raw(lightMove(cls, next), 0), `${set.light[i]} -> ${set.light[next]}`);
    }
  });

  it('the Heavy and the Dash art start from ready and come back to it', () => {
    const arts = [heavyMove(cls), dashMove(cls)].filter((m): m is Move => m !== null);
    for (const m of arts) {
      expectSamePose(raw(m, 0), ready, `${m.id} start`);
      expectSamePose(raw(m, 1), ready, `${m.id} end`);
    }
  });

  it('what is carried between moves is the ready stance', () => {
    const c = carryOf(cls);
    if (!c) return;
    const a = new Float64Array(CHANNEL_COUNT);
    poseToArray(c.pose, a);
    // (The right arm always; the left where the carry holds it.)
    for (let ch = 0; ch < CHANNEL_COUNT; ch++) {
      const left = CHANNELS[ch].endsWith('L') || /L\.\d$/.test(CHANNELS[ch]);
      if (left && !c.left) continue;
      expect(Math.abs(a[ch] - ready[ch]), CHANNELS[ch]).toBeLessThan(1e-9);
    }
  });

  it('the blade is live on the frame each hit lands', () => {
    const st = CLASS_STATS[cls];
    for (let step = 0; step < st.hits; step++) {
      const m = lightMove(cls, step);
      for (const t of lightTiming(st.cadence).hits) expect(strikeOpen(m, t), `${m.id} light hit at ${t}`).toBe(true);
    }
    const heavy = heavyMove(cls), ht = heavyTiming(heavy.marks.anticipate, st.heavy.hits ?? 1);
    expect(ht.from).toBe(heavy.marks.anticipate);
    for (const t of ht.hits) expect(strikeOpen(heavy, t), `${heavy.id} hit at ${t.toFixed(3)}`).toBe(true);
    const dash = dashMove(cls);
    if (st.dashArt && dash) for (const t of dashTiming(st.dashArt.hits ?? 1).hits) expect(strikeOpen(dash, t), `${dash.id} hit at ${t.toFixed(3)}`).toBe(true);
  });

  it('grips with the off hand only a weapon that authors an off-hand socket', () => {
    const moves = [...set.light.map((id) => MOVES[id]), heavyMove(cls), dashMove(cls)].filter((m): m is Move => !!m);
    const grips = moves.some((m) => m.offHand === 'grip') || carryOf(cls)?.pose.offHand === 'grip';
    if (cls === 'unarmed') {
      expect(grips).toBe(false);
      return;
    }
    const model = PACK.held(`${cls}:iron`)!;
    if (grips) expect(model.offhand, `${cls} grips a socket its model does not author`).not.toBeNull();
    // A pair is one item per hand: nothing to grip with the off hand.
    if (model.leftGroup) expect(grips).toBe(false);
  });
});

describe('timing', () => {
  it('the kick lands inside its window, whatever is in hand', () => {
    const t = kickTiming();
    expect(t.duration).toBeCloseTo(KICK.windup + 0.22, 9);
    for (const at of t.hits) expect(strikeOpen(kickMove(), at)).toBe(true);
  });

  it('a light move is over before the next click may start one', () => {
    for (const cls of CLASSES) expect(lightTiming(CLASS_STATS[cls].cadence).duration).toBeLessThan(CLASS_STATS[cls].cadence);
  });
});

describe('the jian', () => {
  const reachOf = (m: Move): number => Math.min(...tipPath(m, 1.5, 64).map((p) => p[2]));

  it('cuts across the front: the first cut travels from the right shoulder to the left hip', () => {
    const path = tipPath(MOVES.jian_1, 1.5, 64);
    const top = path.reduce((a, b) => (b[1] > a[1] ? b : a)), end = path[path.length - 1];
    expect(top[0]).toBeGreaterThan(0.5);
    expect(top[1]).toBeGreaterThan(2);
    expect(end[0]).toBeLessThan(-0.6);
    expect(end[1]).toBeLessThan(0.8);
  });

  it('the thrusts put the point further out than any cut, and the Heavy furthest', () => {
    const cut = reachOf(MOVES.jian_1), thrust = reachOf(MOVES.jian_3), heavy = reachOf(MOVES.jian_heavy);
    expect(thrust).toBeLessThan(cut - 0.1);
    expect(heavy).toBeLessThan(thrust - 0.05);
  });

  it('the Heavy is at full stretch when it lands', () => {
    const m = MOVES.jian_heavy, pose = restPose();
    const t = heavyTiming(m.marks.anticipate).hits[0];
    const at = weaponPoint(samplePose(m, t, pose), 1, 1.5)[2];
    expect(at).toBeLessThan(reachOf(m) + 0.02);
  });
});

describe('the other five forms', () => {
  const az = (p: Vec3): number => Math.atan2(-p[0], -p[2]);
  /** How far round the figure a point of the weapon travels, in radians (the widest it gets from where it began). */
  const sweep = (m: Move, along: number): number => {
    const path = tipPath(m, along, 100);
    let total = 0, lo = 0, hi = 0, prev = az(path[0]);
    for (const p of path) {
      let d = az(p) - prev;
      d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
      total += d; prev = az(p);
      lo = Math.min(lo, total); hi = Math.max(hi, total);
    }
    return hi - lo;
  };
  const heights = (m: Move, along: number): number[] => tipPath(m, along, 100).map((p) => p[1]);
  const TIP: Record<Exclude<AnimClass, 'unarmed'>, number> = { jian: 1.5, twin_daggers: 0.81, dao: 1.61, greatsword: 1.9, spear: 2.24, staff: 1.3 };

  it('no class borrows another class\'s moves', () => {
    const seen = new Map<string, AnimClass>();
    for (const cls of CLASSES) {
      const set = MOVE_SETS[cls];
      for (const id of [...set.light, set.heavy, set.dash, set.carry].filter((x): x is string => !!x)) {
        expect(seen.get(id) ?? cls, id).toBe(cls);
        seen.set(id, cls);
      }
    }
  });

  it('no blade goes through the floor the figure stands on', () => {
    for (const cls of CLASSES) {
      if (cls === 'unarmed') continue;
      const set = MOVE_SETS[cls];
      for (const id of [...set.light, set.heavy, set.dash].filter((x): x is string => !!x)) {
        expect(Math.min(...heights(MOVES[id], TIP[cls])), id).toBeGreaterThan(0.05);
      }
    }
  });

  it('twin daggers: the hands take turns, and the left cuts as far as the right', () => {
    const travel = (m: Move, side: 1 | -1): number => {
      const path = tipPath(m, 0.81, 64, side);
      let d = 0;
      for (let i = 1; i < path.length; i++) d += vLen(vSub(path[i], path[i - 1]));
      return d;
    };
    const right = travel(MOVES.dagger_1, 1), left = travel(MOVES.dagger_2, -1);
    expect(MOVES.dagger_1.mirrored).toBe(false);
    expect(MOVES.dagger_2.mirrored).toBe(true);
    // (Not to the millimetre: the second cut starts where the first one ended, not from ready.)
    expect(Math.abs(left - right)).toBeLessThan(0.25);
    expect(right).toBeGreaterThan(1.2);
    // The hand that is not cutting guards: it moves far less.
    expect(travel(MOVES.dagger_1, -1)).toBeLessThan(right * 0.5);
    // Cross Cut closes on its first hit and opens again on its second.
    const pose = restPose(), [first, second] = heavyTiming(MOVES.dagger_heavy.marks.anticipate, 2).hits;
    const gap = (t: number): number => { samplePose(MOVES.dagger_heavy, t, pose); return vLen(vSub(handFrame(pose, 1).at, handFrame(pose, -1).at)); };
    expect(gap(MOVES.dagger_heavy.marks.anticipate)).toBeGreaterThan(0.9);
    expect(gap(first)).toBeLessThan(0.25);
    expect(gap(second + 0.02)).toBeGreaterThan(0.7);
  });

  it('dao: the sweeps carry the blade through a half turn, and the Rising Cleave ends over the head', () => {
    expect(sweep(MOVES.dao_1, 1.61)).toBeGreaterThan(Math.PI * 0.9);
    expect(sweep(MOVES.dao_2, 1.61)).toBeGreaterThan(Math.PI * 0.9);
    const h = heights(MOVES.dao_heavy, 1.61);
    expect(h[Math.round(MOVES.dao_heavy.marks.anticipate * 100)]).toBeLessThan(0.5);
    expect(Math.max(...h)).toBeGreaterThan(3);
    const pose = samplePose(MOVES.dao_heavy, heavyTiming(MOVES.dao_heavy.marks.anticipate).hits[0], restPose());
    expect(pose.lift).toBeGreaterThan(0.08);
  });

  it('greatsword: the Overhead Cleave takes the blade behind the head and brings it to the ground in front', () => {
    const m = MOVES.greatsword_heavy, path = tipPath(m, 1.9, 100);
    const coil = path[Math.round(m.marks.anticipate * 100)];
    expect(coil[1]).toBeGreaterThan(2.6);
    expect(coil[2]).toBeGreaterThan(0.5);
    const hit = weaponPoint(samplePose(m, heavyTiming(m.marks.anticipate).hits[0], restPose()), 1, 1.9);
    expect(hit[1]).toBeLessThan(0.45);
    expect(hit[2]).toBeLessThan(-1.8);
    // It bounces: after the hit the point comes up and is put down again.
    const after = heights(m, 1.9).slice(Math.round(m.marks.strikeOpen * 100) + 2, Math.round(m.marks.strikeClose * 100));
    const low = Math.min(...after), bounce = Math.max(...after.slice(after.indexOf(low)));
    expect(bounce - low).toBeGreaterThan(0.1);
  });

  it('spear: the Sweeping Arc covers 160 degrees at hip height, and the rear hand runs the shaft through the front one', () => {
    expect(sweep(MOVES.spear_heavy, 2.24)).toBeGreaterThan((160 * Math.PI) / 180 - 0.02);
    const m = MOVES.spear_heavy, h = heights(m, 2.24).slice(Math.round(m.marks.anticipate * 100), Math.round(m.marks.strikeClose * 100));
    expect(Math.min(...h)).toBeGreaterThan(0.6);
    expect(Math.max(...h)).toBeLessThan(1.25);
    const pose = restPose();
    const coil = samplePose(MOVES.spear_1, 0.14, pose).slide, out = samplePose(MOVES.spear_1, 0.38, pose).slide;
    expect(coil - out).toBeGreaterThan(0.2);
  });

  it('bo staff: the spin is one whole turn with the off hand let go, and the Ground Pound leaves the ground before it comes down', () => {
    const m = MOVES.staff_3, pose = restPose();
    expect(samplePose(m, 0, pose).spin).toBe(0);
    expect(samplePose(m, 1, pose).spin).toBe(1);
    let last = 0;
    for (let i = 0; i <= SAMPLES; i++) {
      const spin = samplePose(m, i / SAMPLES, pose).spin;
      expect(spin).toBeGreaterThanOrEqual(last - 1e-9);
      last = spin;
    }
    const pound = MOVES.staff_heavy, at = heavyTiming(pound.marks.anticipate).hits[0];
    const lifts = Array.from({ length: 101 }, (_, i) => samplePose(pound, i / 100, pose).lift);
    const top = lifts.indexOf(Math.max(...lifts)) / 100;
    expect(Math.max(...lifts)).toBeGreaterThan(0.25);
    expect(top).toBeGreaterThan(pound.marks.anticipate);
    expect(top).toBeLessThan(at);
    expect(samplePose(pound, at, pose).lift).toBeLessThan(0.02);
    expect(weaponPoint(samplePose(pound, at, pose), 1, 1.3)[1]).toBeLessThan(0.3);
  });

  it('two hands: at every keyframe the off hand is on the shaft, within the slide the weapon allows', () => {
    const SLIDE: Partial<Record<AnimClass, readonly [number, number]>> = { greatsword: [-0.3, 0.26], spear: [-0.5, 0.25], staff: [-0.42, 0.24] };
    const HILT: Partial<Record<AnimClass, number>> = { greatsword: 0.81, spear: 0.81, staff: 0.81 };
    for (const cls of CLASSES) {
      const set = MOVE_SETS[cls], range = SLIDE[cls];
      const moves = [...set.light, set.heavy, set.dash].filter((x): x is string => !!x).map((id) => MOVES[id]);
      if (!range) {
        for (const m of moves) expect(m.offHand, m.id).toBe('free');
        continue;
      }
      expect(carryOf(cls)!.pose.offHand).toBe('grip');
      for (const m of moves) {
        expect(m.offHand, m.id).toBe('grip');
        const pose = restPose();
        for (const t of m.times) {
          samplePose(m, t, pose);
          expect(pose.slide, `${m.id} @${t}`).toBeGreaterThanOrEqual(range[0] - 1e-9);
          expect(pose.slide, `${m.id} @${t}`).toBeLessThanOrEqual(range[1] + 1e-9);
          const along = m.offAlong! + pose.slide;
          // On the weapon: between the butt and the point, and never on the same spot as the right hand.
          expect(along, `${m.id} @${t}`).toBeGreaterThan(-HILT[cls]!);
          expect(Math.abs(along), `${m.id} @${t}`).toBeGreaterThan(0.1);
          const off = vLen(vSub(handFrame(pose, -1).at, weaponPoint({ ...pose, spin: 0 }, 1, along)));
          expect(off, `${m.id} @${t}`).toBeLessThan(1e-3);
        }
      }
    }
  });
});

describe('reach (the two-bone solver)', () => {
  const fist = (r: { shoulder: [number, number, number]; elbow: number }, side: 1 | -1): Vec3 => {
    const q = shoulderQuat(side, r.shoulder);
    const elbow = qRot(q, [0, -RIG.upperArm, 0]);
    const c = Math.cos(r.elbow), s = Math.sin(r.elbow);
    return vAdd(elbow, qRot(q, [0, -RIG.foreArm * c, -RIG.foreArm * s]));
  };

  it('puts the fist on any point within reach, either arm, without leaving the limits', () => {
    let seed = 7;
    const rnd = (): number => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
    for (let i = 0; i < 400; i++) {
      const side = i % 2 ? 1 : -1;
      const target: Vec3 = [rnd() * 0.4, rnd() * 0.4, -Math.abs(rnd()) * 0.4 - 0.05];
      // (Closer than 0.15 the elbow would have to fold past its limit.)
      if (vLen(target) > 0.55 || vLen(target) < 0.15) continue;
      const r = reach(target, side);
      expect(r.reached).toBe(true);
      expect(vLen(vSub(fist(r, side), target))).toBeLessThan(1e-9);
      expect(r.elbow).toBeGreaterThanOrEqual(0);
      expect(r.elbow).toBeLessThanOrEqual(LIMITS[CHANNELS.indexOf('elbowR')][1]);
    }
  });

  it('out of reach, it points the arm at the target and stops: no bone is stretched', () => {
    const target: Vec3 = [0.2, 0.3, -1.4];
    const r = reach(target, 1);
    expect(r.reached).toBe(false);
    const at = fist(r, 1), len = vLen(at);
    expect(len).toBeLessThanOrEqual(RIG.upperArm + RIG.foreArm + 1e-9);
    expect(len).toBeGreaterThan((RIG.upperArm + RIG.foreArm) * 0.98);
    const k = vLen(target);
    for (let i = 0; i < 3; i++) expect(at[i] / len).toBeCloseTo(target[i] / k, 6);
  });
});

describe('mirror', () => {
  const poses: BodyPose[] = ALL.flatMap((m) => [0.3, 0.6].map((t) => samplePose(m, t, restPose())));

  it('twice is the pose you started with', () => {
    const a = new Float64Array(CHANNEL_COUNT), b = new Float64Array(CHANNEL_COUNT);
    for (const p of poses) {
      poseToArray(p, a);
      poseToArray(mirror(mirror(p)), b);
      expect([...b]).toEqual([...a]);
      expect(mirror(mirror(p)).lead).toBe(p.lead);
    }
  });

  it('puts the left fist where a mirror would show the right one', () => {
    for (const p of poses) {
      const m = mirror(p);
      for (const side of [1, -1] as const) {
        const a = handFrame(p, side).at, b = handFrame(m, side === 1 ? -1 : 1).at;
        expect(b[0]).toBeCloseTo(-a[0], 9);
        expect(b[1]).toBeCloseTo(a[1], 9);
        expect(b[2]).toBeCloseTo(a[2], 9);
      }
    }
  });
});

describe('carries', () => {
  it('every tool and weapon has one, inside the limits', () => {
    for (const id of ['jian', 'hammer', 'launcher', 'bracer', 'talisman']) {
      const c = CARRIES[id];
      expect(c, id).toBeDefined();
      const a = new Float64Array(CHANNEL_COUNT);
      poseToArray(c.pose, a);
      expect(outOfLimits(a), id).toEqual([]);
    }
  });
});

describe('purity', () => {
  const ANIM = import.meta.glob('../src/combat/anim/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
  const GAME = import.meta.glob(['../src/combat/**/*.ts', '../src/player/**/*.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
  const imports = (text: string): string[] => [...text.matchAll(/(?:from|import)\s+['"]([^'"]+)['"]/g)].map((m) => m[1]);

  it('src/combat/anim imports nothing outside itself', () => {
    expect(Object.keys(ANIM).length).toBeGreaterThanOrEqual(5);
    for (const [file, text] of Object.entries(ANIM)) {
      for (const from of imports(text)) expect(/^\.\/[a-z]+$/.test(from), `${file} imports '${from}'`).toBe(true);
      expect(/Math\.random|performance\.now|Date\.now/.test(text), file).toBe(false);
    }
  });

  it('combat and the player reach gear rigs only through the weapon pack seam', () => {
    for (const [file, text] of Object.entries(GAME)) {
      for (const from of imports(text)) expect(/voxel\/gear|voxel\/entities\/catalog/.test(from), `${file} imports '${from}'`).toBe(false);
    }
  });
});
