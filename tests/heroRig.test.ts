/** The hero cultivator (`src/voxel/heroRig`): its body, its five snap-and-hold forms, and how the two fit together. */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { outOfLimits, restPose, samplePose } from '../src/combat/anim';
import { qMul, qX, qY, type Vec3 } from '../src/combat/anim/math';
import { CLASS_STATS } from '../src/combat/weapons/classes';
import { sculptBone } from '../src/voxel/entities/schema';
import { trianglesOf } from '../src/voxel/entities/mesher';
import { getGear } from '../src/voxel/gear';
import {
  BEAT, CLOTH_CHAINS, HERO, HERO_BONES, HERO_CLASSES, HERO_COMBOS, HeroRig, STRIKES, STRIKE_ISSUES, StrikeArc, WHIP, bladeAt, groundAt, solveLeg, startPose, strikeClock, type Strike,
} from '../src/voxel/heroRig';
import { ANKLE, HIP_Y, NECK_Y, PELVIS_Y, SHIN, THIGH } from '../src/voxel/heroRig/body';

const FRAME = 1 / 60;
const dist = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const steps = (from: number, to: number, n: number): number[] => Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
const tipAt = (s: Strike, t: number): Vec3 => bladeAt(s, t, s.tip);
/** How far the business end travels between two moments. */
const path = (s: Strike, a: number, b: number, n = 60): number => steps(a, b, n).slice(1).reduce((sum, t, i) => sum + dist(tipAt(s, t), tipAt(s, a + ((b - a) * i) / n)), 0);
const named = STRIKES.map((s) => [s.id, s] as const);
const box = (o: THREE.Object3D): THREE.Box3 => { o.updateWorldMatrix(true, true); return new THREE.Box3().setFromObject(o, true); };

describe('the body', () => {
  it('stands 1.8 tall on the floor, inside its triangle budget', () => {
    const rig = new HeroRig(), b = box(rig.root);
    expect(b.min.y).toBeGreaterThan(-0.02);
    expect(b.min.y).toBeLessThan(0.03);
    // (The head itself; the bun and its pin stand above it, as the old avatar's do.)
    const head = HERO_BONES.find((x) => x.id === 'head')!, top = NECK_Y + ((sculptBone(head)!.bounds().max[1] + 1) / 16) * head.scale![1];
    expect(top).toBeGreaterThan(1.74);
    expect(top).toBeLessThan(1.86);
    expect(b.max.y).toBeLessThan(2.05);
    expect(trianglesOf(HERO_BONES)).toBeLessThan(3500);
    expect(rig.triangles).toBeLessThanOrEqual(trianglesOf(HERO_BONES));
    expect(HERO.budget).toBe(3500);
  });
  it('has no glowing voxel', () => {
    for (const b of HERO_BONES) sculptBone(b)?.forEach((_x, _y, _z, c) => expect(c.glow, b.id).toBe(0));
  });
  it('is tapered: shoulders over a narrow waist', () => {
    const torso = sculptBone(HERO_BONES.find((b) => b.id === 'waist')!)!, width = (y0: number): number => {
      let lo = 99, hi = -99;
      torso.forEach((x, y) => { if (y === y0) { lo = Math.min(lo, x); hi = Math.max(hi, x); } });
      return hi - lo + 1;
    };
    expect(width(7)).toBeGreaterThanOrEqual(width(1) * 1.5);
  });
  it('has two-piece limbs, fists, boots, split coat-tails and two ribbons', () => {
    const ids = new Set(HERO_BONES.map((b) => b.id));
    for (const S of ['L', 'R']) for (const part of ['arm', 'fore', 'hand', 'grip', 'leg', 'shin', 'foot']) expect(ids.has(part + S), part + S).toBe(true);
    for (const id of ['coatFrontL', 'coatFrontR', 'coatTailL', 'coatTailR']) expect(ids.has(`${id}0`) && ids.has(`${id}1`), id).toBe(true);
    expect(CLOTH_CHAINS.filter((c) => c.from === 'head')).toHaveLength(2);
    expect(THIGH + SHIN + ANKLE).toBeCloseTo(HIP_Y, 9);
  });
  it('bends a knee to keep a foot where it is', () => {
    for (const drop of [0, 0.1, 0.25, 0.38]) for (const side of [-1, 1] as const) {
      const leg = solveLeg(side, qX(0), [0, PELVIS_Y - drop, 0], { x: side * 0.12, y: 0, z: -0.1, yaw: 0, heel: 0 });
      expect(leg.short).toBeLessThan(0.005);
      if (drop > 0.05) expect(leg.knee).toBeGreaterThan(0.5);
    }
  });
});

describe('what it holds and wears', () => {
  it('keeps the avatar hinges where the wardrobe expects them', () => {
    const rig = new HeroRig();
    for (const k of ['head', 'torso', 'waist', 'armL', 'armR', 'back', 'lift'] as const) expect(rig.hinges[k], k).toBeInstanceOf(THREE.Object3D);
    expect(rig.handR.grip.parent).toBe(rig.handR.fist);
    expect(rig.handL.grip.parent).toBe(rig.handL.fist);
  });
  it('wears every kind of look, and its own parts come back', () => {
    const rig = new HeroRig(), before = rig.triangles;
    for (const id of ['jade_sect_robes', 'scholar_cap', 'sword_scabbard']) rig.wear(id);
    rig.poseStrike(HERO_COMBOS.spear[0], 0.5);
    for (const v of box(rig.root).max.toArray()) expect(Number.isFinite(v)).toBe(true);
    // A sleeve is cut at the elbow: half of it hangs from each bone of the arm.
    for (const bone of ['armR', 'foreR']) expect(rig.entity.bones.get(bone)!.children.some((c) => c.name.includes('jade_sect_robes') || c.children.length > 0), bone).toBe(true);
    for (const slot of ['outfit', 'head', 'back']) rig.takeOff(slot);
    expect(rig.triangles).toBe(before);
  });
  it('puts both fists on a two-handed shaft through the whole combo', () => {
    for (const cls of ['spear', 'staff', 'greatsword'] as const) {
      const rig = new HeroRig();
      rig.wield(getGear(cls, 'iron'));
      for (const s of HERO_COMBOS[cls]) for (const t of steps(0, 1, 20)) {
        rig.poseStrike(s, t);
        if (groundAt(s, t).grip < 0.999) continue;
        rig.root.updateWorldMatrix(true, true);
        const item = rig.gear!.right, hand = item.worldToLocal(rig.handL.grip.getWorldPosition(new THREE.Vector3()));
        expect(Math.hypot(hand.x, hand.z), `${s.id} ${t}`).toBeLessThan(0.08);
      }
    }
  });
  it('never holds a shaft through its own body', () => {
    // From the butt to the head of the weapon, seen from the trunk, at the three moments that are held.
    const tail = { spear: 0.8, staff: 0.8, jian: 0.25, dao: 0.28, greatsword: 0.6 };
    for (const cls of HERO_CLASSES) {
      const rig = new HeroRig();
      rig.wield(getGear(cls, 'iron'));
      for (const s of HERO_COMBOS[cls]) for (const t of [0, BEAT.coil, 0.56, 0.7, BEAT.settle]) {
        rig.poseStrike(s, t);
        rig.root.updateWorldMatrix(true, true);
        for (let y = -tail[cls]; y < 1.3; y += 0.04) {
          const p = rig.hinges.torso.worldToLocal(rig.gear!.right.localToWorld(new THREE.Vector3(0, y, 0)));
          if (p.y < 0 || p.y > 0.48) continue;
          const half = p.y < 0.14 ? 0.14 : p.y < 0.25 ? 0.19 : 0.23;
          expect(Math.min(half - Math.abs(p.x), 0.14 - Math.abs(p.z)), `${s.id} at ${t}, ${y.toFixed(2)} along`).toBeLessThan(0.03);
        }
      }
    }
  });
});

describe('the strikes', () => {
  it('are as many as each class throws, and no pose had to be forced', () => {
    for (const c of HERO_CLASSES) expect(HERO_COMBOS[c].length, c).toBe(CLASS_STATS[c].hits);
    expect(new Set(STRIKES.map((s) => s.id)).size).toBe(STRIKES.length);
    expect(STRIKE_ISSUES).toEqual([]);
  });
  it.each(named)('%s: coil 35%%, snap 15%%, hold 50%%', (_id, s) => {
    expect(BEAT).toMatchObject({ coil: 0.35, hit: 0.5 });
    expect(s.contact).toBe(0.5);
    const m = s.move.marks;
    expect(m.anticipate).toBe(0.35);
    expect(m.strikeOpen).toBeGreaterThanOrEqual(0.35);
    expect(m.strikeOpen).toBeLessThan(s.contact);
    expect(m.strikeClose).toBeGreaterThan(s.contact);
    expect(m.recover).toBeGreaterThan(m.strikeClose);
    // The whip itself is two or three frames at 60 Hz.
    const whip = ((s.contact - m.strikeOpen) * s.seconds) / FRAME;
    expect(whip).toBeGreaterThan(1.9);
    expect(whip).toBeLessThan(3.2);
    expect(WHIP).toBeLessThanOrEqual(0.0501);
  });
  it.each(named)('%s: the blade is still, then explodes, then is held', (_id, s) => {
    const three = (3 * FRAME) / s.seconds, snap = path(s, BEAT.coil, BEAT.hit), burst = Math.max(...steps(BEAT.coil, BEAT.hit - three, 20).map((t) => path(s, t, t + three, 20)));
    expect(snap).toBeGreaterThan(2);
    expect(burst / snap).toBeGreaterThan(0.58);
    // Speeds, in voxels a second: wound up, whipped, held.
    const speed = (a: number, b: number): number => path(s, a, b) / ((b - a) * s.seconds);
    const whip = burst / (3 * FRAME), coiled = speed(0.3, BEAT.coil), held = speed(0.73, 0.83);
    expect(whip).toBeGreaterThan(22);
    expect(coiled).toBeLessThan(whip * 0.12);
    expect(held).toBeLessThan(whip * 0.02);
  });
  it.each(named)('%s: every joint stays in its limits, without a jerk', (_id, s) => {
    for (const k of s.move.keys) expect(outOfLimits(k, 1e-6)).toEqual([]);
    for (const t of steps(0, 1, 50)) for (const v of Object.values(samplePose(s.move, t, restPose())).flat()) if (typeof v === 'number') expect(Number.isFinite(v)).toBe(true);
    // No key is a corner: the tip arrives at each at the speed it leaves it.
    for (const t of s.move.times.slice(1, -1)) {
      const e = 1e-5, a = tipAt(s, t - e), b = tipAt(s, t), c = tipAt(s, t + e);
      expect(Math.hypot(...[0, 1, 2].map((i) => c[i] - 2 * b[i] + a[i])) / e, `${t}`).toBeLessThan(1);
    }
  });
  it.each(named)('%s: goes the way it is meant to', (_id, s) => {
    const a = tipAt(s, BEAT.coil), b = tipAt(s, BEAT.hit), d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d);
    if (s.line === 'thrust') {
      // Straight at the mark, and the point never far off the line.
      expect(-d[2] / l).toBeGreaterThan(0.75);
      for (const t of steps(BEAT.coil, BEAT.hit, 40)) {
        const p = tipAt(s, t), v = [0, 1, 2].map((i) => p[i] - a[i]), u = v.reduce((x, y, i) => x + y * d[i], 0) / (l * l);
        expect(Math.hypot(...v.map((x, i) => x - u * d[i])) / l).toBeLessThan(0.13);
      }
    } else {
      const at = steps(BEAT.coil, BEAT.hit + 0.02, 60).map((t) => tipAt(s, t)), ys = at.map((p) => p[1]), high = Math.max(...ys), low = Math.min(...ys);
      if (s.line === 'down') { expect(high - b[1]).toBeGreaterThan(0.7); expect(ys.indexOf(high)).toBeLessThan(ys.indexOf(low)); }
      if (s.line === 'up') { expect(b[1] - low).toBeGreaterThan(0.7); expect(ys.indexOf(low)).toBeLessThan(ys.indexOf(high)); }
    }
  });
  it('spear and staff are never waved from side to side', () => {
    for (const s of [...HERO_COMBOS.spear, ...HERO_COMBOS.staff]) {
      expect(s.line, s.id).not.toBe('cut');
      // The last three frames, where the blow is: up, down or forward, hardly across.
      const t = s.contact - (1.5 * FRAME) / s.seconds, a = tipAt(s, t), b = tipAt(s, s.contact);
      expect(Math.abs(b[0] - a[0]) / dist(a, b), s.id).toBeLessThan(0.65);
    }
  });
  it.each(named)('%s: blades stay out of the floor and planted feet reach theirs', (_id, s) => {
    for (const t of steps(0, 1, 100)) {
      expect(tipAt(s, t)[1], `tip at ${t}`).toBeGreaterThan(-0.08);
      const g = groundAt(s, t), p = samplePose(s.move, t, restPose());
      if (g.rise > 0.01) continue;
      for (const [side, f] of [[-1, g.footL], [1, g.footR]] as const) {
        const leg = solveLeg(side, qMul(qX(-p.leanFwd), qY(p.hipYaw)), [0, PELVIS_Y + p.lift - p.crouch, 0], f);
        // (In the two frames of the whip a sole may skim the floor.)
        expect(leg.short, `foot ${side} at ${t}`).toBeLessThan(t > BEAT.coil && t < BEAT.hit ? 0.13 : 0.04);
      }
    }
  });
  it('flows: each strike starts in the pose the last one ended in', () => {
    for (const c of HERO_CLASSES) HERO_COMBOS[c].forEach((s, i, all) => {
      const last = all[(i + all.length - 1) % all.length], a = last.move.keys[last.move.keys.length - 1], b = s.move.keys[0];
      for (let k = 0; k < a.length; k++) expect(Math.sin((a[k] - b[k]) * 0.5), `${s.id} channel ${k}`).toBeCloseTo(0, 6);
      expect(startPose(s).hipYaw).toBeCloseTo(b[0], 12);
    });
  });
  it('leaps, turns and somersaults come back to the ground, the right way round', () => {
    for (const s of STRIKES) {
      const g = groundAt(s, 1);
      expect(g.rise, s.id).toBeCloseTo(0, 9);
      for (const a of [g.turn, g.flip]) expect(Math.cos(a), s.id).toBeCloseTo(1, 9);
    }
    const top = (s: Strike): number => Math.max(...steps(0, 1, 100).map((t) => groundAt(s, t).rise));
    for (const s of [HERO_COMBOS.spear[2], HERO_COMBOS.staff[3], HERO_COMBOS.dao[2]]) expect(top(s), s.id).toBeGreaterThan(0.7);
    expect(Math.abs(groundAt(HERO_COMBOS.dao[1], 1).turn)).toBeCloseTo(Math.PI * 2, 6);
    expect(Math.abs(groundAt(HERO_COMBOS.staff[3], 1).flip)).toBeCloseTo(Math.PI * 2, 6);
  });
  it('stands still for the hit-stop, exactly at contact', () => {
    for (const s of STRIKES) {
      const at = s.contact * s.seconds;
      expect(s.stop).toBeGreaterThanOrEqual(0.05);
      expect(strikeClock(s, at + s.stop / 2, s.stop)).toEqual({ t: s.contact, frozen: true });
      expect(strikeClock(s, at + s.stop + 0.1, s.stop).t).toBeCloseTo(s.contact + 0.1 / s.seconds, 9);
      expect(strikeClock(s, 99, s.stop)).toEqual({ t: 1, frozen: false });
    }
  });
});

describe('on screen', () => {
  it('the weapon in its hand is where the track says', () => {
    for (const c of HERO_CLASSES) {
      const rig = new HeroRig();
      rig.wield(getGear(c, 'iron'));
      for (const s of HERO_COMBOS[c]) for (const t of [0, 0.2, 0.35, 0.45, 0.5, 0.9]) {
        rig.poseStrike(s, t);
        rig.root.updateWorldMatrix(true, true);
        const p = rig.handR.grip.localToWorld(new THREE.Vector3(0, 0, -1));
        expect(dist(p.toArray() as Vec3, bladeAt(s, t, 1)), `${s.id} ${t}`).toBeLessThan(1e-3);
      }
    }
  });
  it('plays a strike to its end, cloth and all, and the same way every time', () => {
    const run = (): number[] => {
      const rig = new HeroRig(), s = HERO_COMBOS.staff[3];
      rig.wield(getGear('staff', 'iron'));
      rig.strike(s);
      let n = 0;
      while (rig.advance(FRAME)) if (++n > 200) throw new Error('never ends');
      expect(n * FRAME).toBeCloseTo(s.seconds + s.stop, 1);
      return CLOTH_CHAINS.flatMap((c) => rig.entity.bones.get(c.bones[c.bones.length - 1])!.getWorldPosition(new THREE.Vector3()).toArray());
    };
    const a = run();
    for (const v of a) expect(Number.isFinite(v)).toBe(true);
    expect(run()).toEqual(a);
  });
  it('draws an arc in the snap and its echo, and at no other time', () => {
    const arc = new StrikeArc();
    for (const s of STRIKES) {
      const on = (t: number): boolean => { arc.update(s, t); return arc.mesh.visible; };
      expect([on(0), on(0.3), on(BEAT.hit), on(0.9)], s.id).toEqual([false, false, true, false]);
      arc.update(s, BEAT.hit);
      for (const v of arc.mesh.geometry.getAttribute('position').array) expect(Number.isFinite(v)).toBe(true);
    }
    arc.update(null);
    expect(arc.mesh.visible).toBe(false);
    arc.dispose();
  });
});

describe('purity', () => {
  it('body, legs, strikes and forms need no three.js, DOM, clock or dice', () => {
    const src = import.meta.glob('../src/voxel/heroRig/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    for (const f of ['body', 'legs', 'strike', 'forms']) {
      const text = src[`../src/voxel/heroRig/${f}.ts`];
      expect(text, f).toBeTruthy();
      expect(text).not.toMatch(/from 'three|Math\.random|Date\b|performance\.|document\.|window\./);
    }
  });
});
