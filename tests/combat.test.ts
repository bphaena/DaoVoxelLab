import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import {
  ParryGate,
  ROCKET_JUMP_REACH,
  blastFalloff,
  distanceToBodyAxis,
  inCone,
  inRing,
  isGoldParry,
  isParry,
  leadTarget,
  reflectVelocity,
  rocketJumpImpulse,
  segmentSphere,
  solveBallisticArc,
  subSteps,
} from '../src/combat/combatMath';
import { DEFAULT_TUNING, TUNING_SLIDERS } from '../src/tuning';
import { GUARD, GuardBrain, type GuardSense } from '../src/npc/GuardBrain';

const finite = (v: Vector3) => Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);

describe('parry window', () => {
  it('is a GOLD parry only inside the window with the shield up', () => {
    const w = DEFAULT_TUNING.parryWindow;
    expect(isParry(true, 0, w)).toBe(true);
    expect(isParry(true, w, w)).toBe(true);
    expect(isParry(true, w + 0.001, w)).toBe(false);
    expect(isParry(false, 0.01, w)).toBe(false);
    expect(isParry(true, NaN, w)).toBe(false);
  });
});

describe('GOLD parry anti-mash gate (the Sekiro rule)', () => {
  const W = DEFAULT_TUNING.parryWindow, CD = DEFAULT_TUNING.parryCooldown, DT = 1 / 60;
  /** Hold the shield up / down for `seconds`; returns whether a raise happened. */
  function hold(g: ParryGate, up: boolean, seconds: number, cd = CD): boolean {
    let raised = false;
    for (let i = 0; i < Math.max(1, Math.round(seconds / DT)); i++) raised = g.step(up, DT, cd) || raised;
    return raised;
  }

  it('the re-arm cooldown defaults to 0.45 s and is on the Feel Tuner', () => {
    expect(CD).toBe(0.45);
    const row = TUNING_SLIDERS.find((s) => s.key === 'parryCooldown');
    expect(row).toBeDefined();
    expect(row!.group).toBe('Combat');
    expect(row!.min).toBeLessThanOrEqual(0);
    expect(row!.max).toBeGreaterThanOrEqual(1);
    const toggle = TUNING_SLIDERS.find((s) => s.key === 'unlockAllSkills');
    expect(toggle?.toggle).toBe(true);
    expect(DEFAULT_TUNING.unlockAllSkills).toBe(0);
  });

  it('the first raise is armed: a well-timed tap is a GOLD parry', () => {
    const g = new ParryGate();
    expect(hold(g, true, DT)).toBe(true);
    expect(g.armed).toBe(true);
    expect(isGoldParry(true, 0.05, W, g.armed)).toBe(true);
    // Held past the window it is an ordinary block again.
    expect(isGoldParry(true, W + 0.01, W, g.armed)).toBe(false);
  });

  it('mashing RMB never re-arms: every tap is only a normal block', () => {
    const g = new ParryGate();
    hold(g, true, 0.05);
    let gold = 0, blocks = 0;
    for (let tap = 0; tap < 40; tap++) {
      hold(g, false, 0.06); // released for 60 ms...
      expect(hold(g, true, DT)).toBe(true); // ...and straight back up
      if (isGoldParry(true, DT, W, g.armed)) gold++;
      else if (isParry(true, DT, W)) blocks++; // inside the old window: it WOULD have been free gold
      hold(g, true, 0.05);
    }
    expect(gold).toBe(0);
    expect(blocks).toBe(40);
  });

  it('the shield still goes up at once during the cooldown (a block, just not gold)', () => {
    const g = new ParryGate();
    hold(g, true, 0.1);
    hold(g, false, 0.1);
    expect(g.cooldownFrac(CD)).toBeGreaterThan(0.5);
    expect(hold(g, true, DT)).toBe(true); // the raise itself is never refused
    expect(g.armed).toBe(false);
    expect(g.cooldownFrac(CD)).toBe(0);
  });

  it('waiting out the cooldown re-arms, and not a frame sooner', () => {
    const early = new ParryGate();
    hold(early, true, 0.1);
    hold(early, false, CD - 0.05);
    hold(early, true, DT);
    expect(early.armed).toBe(false);

    const patient = new ParryGate();
    hold(patient, true, 0.1);
    hold(patient, false, CD + 0.05);
    expect(patient.cooldownFrac(CD)).toBe(0);
    hold(patient, true, DT);
    expect(patient.armed).toBe(true);
    expect(isGoldParry(true, 0.02, W, patient.armed)).toBe(true);
  });

  it('a failed early raise restarts the wait (no creeping up on it)', () => {
    const g = new ParryGate();
    hold(g, true, 0.1);
    for (let i = 0; i < 6; i++) {
      hold(g, false, CD * 0.6);
      hold(g, true, DT);
      expect(g.armed).toBe(false);
    }
  });

  it('the cooldown is live-tunable: 0 restores the old behaviour, reset() re-arms', () => {
    const g = new ParryGate();
    hold(g, true, 0.05, 0);
    hold(g, false, DT, 0);
    hold(g, true, DT, 0);
    expect(g.armed).toBe(true);
    const h = new ParryGate();
    hold(h, true, 0.05);
    hold(h, false, 0.05);
    h.reset();
    hold(h, true, DT);
    expect(h.armed).toBe(true);
  });
});

describe('guard brain', () => {
  const DT = 1 / 60;
  const sense = (over: Partial<GuardSense> = {}): GuardSense => ({ dt: DT, mode: 'hostile', dist: 1.5, dy: 0, visible: true, airborne: false, onGround: true, ...over });
  function until(b: GuardBrain, s: () => GuardSense, pred: (it: ReturnType<GuardBrain['step']>) => boolean, max = 20): number {
    let t = 0;
    for (let i = 0; i < max * 60; i++, t += DT) if (pred(b.step(s()))) return t;
    return -1;
  }

  it('his own bolts never dent the village: crater radius 0', () => {
    expect(GUARD.boltCrater).toBe(0);
    expect(GUARD.boltReflectDamage).toBeGreaterThan(GUARD.boltDamage);
  });

  it('calm: does nothing at all', () => {
    const b = new GuardBrain();
    for (let i = 0; i < 300; i++) {
      const it = b.step(sense({ mode: 'calm' }));
      expect(it.move === 'none' && it.telegraph === 'none' && !it.thrust && !it.bolt && !it.leap && !it.halt).toBe(true);
    }
  });

  it('warned: runs over, shouts HALT once, and strikes no blow', () => {
    const b = new GuardBrain();
    expect(b.step(sense({ mode: 'warned', dist: 30 })).move).toBe('approach');
    let halts = 0, blows = 0, graceOverAt = -1, t = 0;
    for (let i = 0; i < 60 * 8; i++, t += DT) {
      const it = b.step(sense({ mode: 'warned', dist: 6 }));
      if (it.halt) halts++;
      if (it.thrust || it.bolt || it.telegraph !== 'none') blows++;
      if (it.graceOver && graceOverAt < 0) graceOverAt = t;
    }
    expect(halts).toBe(1);
    expect(blows).toBe(0);
    expect(graceOverAt).toBeGreaterThan(GUARD.graceSeconds - 0.2);
    expect(graceOverAt).toBeLessThan(GUARD.graceSeconds + 0.2);
  });

  it('hostile, in reach: a telegraphed spear thrust (parryable), then a recovery', () => {
    const b = new GuardBrain();
    const start = until(b, () => sense(), (it) => it.telegraph === 'thrust');
    expect(start).toBeGreaterThanOrEqual(0);
    const t = until(b, () => sense(), (it) => it.thrust);
    expect(t).toBeGreaterThanOrEqual(GUARD.thrustTelegraph - 3 * DT);
    expect(t).toBeLessThanOrEqual(GUARD.thrustTelegraph + 3 * DT);
    let again = false;
    for (let i = 0; i < Math.floor(GUARD.thrustRecover / DT) - 2; i++) if (b.step(sense()).thrust) again = true;
    expect(again).toBe(false);
    // A GOLD parry staggers him: nothing for parryStagger seconds.
    b.stagger(GUARD.parryStagger);
    let acted = false;
    for (let i = 0; i < Math.floor(GUARD.parryStagger / DT) - 2; i++) {
      const it = b.step(sense());
      if (it.thrust || it.bolt || it.telegraph !== 'none' || it.move !== 'none') acted = true;
    }
    expect(acted).toBe(false);
  });

  it('hostile, at range: a telegraphed Qi bolt on a cooldown', () => {
    const b = new GuardBrain();
    const far = () => sense({ dist: 14 });
    let bolts = 0, tell = 0, t = 0, first = -1, second = -1, tellStart = -1;
    for (let i = 0; i < 60 * 8; i++, t += DT) {
      const it = b.step(far());
      if (it.telegraph === 'bolt') {
        tell++;
        if (tellStart < 0) tellStart = t;
      }
      if (it.bolt) {
        bolts++;
        if (first < 0) first = t;
        else if (second < 0) second = t;
      }
      expect(it.thrust).toBe(false);
    }
    expect(bolts).toBeGreaterThanOrEqual(2);
    expect(first - tellStart).toBeGreaterThanOrEqual(GUARD.boltTelegraph - 3 * DT);
    expect(first - tellStart).toBeLessThanOrEqual(GUARD.boltTelegraph + 3 * DT);
    expect(second - first).toBeGreaterThanOrEqual(GUARD.boltCooldown);
    expect(tell).toBeGreaterThan(20);
    // No line of sight: no bolt.
    const blind = new GuardBrain();
    let shot = false;
    for (let i = 0; i < 600; i++) if (blind.step(sense({ dist: 14, visible: false })).bolt) shot = true;
    expect(shot).toBe(false);
  });

  it('rooftops are not safe: he leaps (qinggong) at a target above him, on a cooldown', () => {
    const b = new GuardBrain();
    const roof = () => sense({ dist: 6, dy: 8 });
    let leaps = 0, first = -1, second = -1, t = 0;
    for (let i = 0; i < 60 * 10; i++, t += DT) {
      if (b.step(roof()).leap) {
        leaps++;
        if (first < 0) first = t;
        else if (second < 0) second = t;
      }
    }
    expect(leaps).toBeGreaterThanOrEqual(2);
    expect(second - first).toBeGreaterThanOrEqual(GUARD.leapCooldown - 0.05);
    // A hovering sword-rider cannot be leapt onto: bolts instead.
    const c = new GuardBrain();
    let leapt = false, bolts = 0;
    for (let i = 0; i < 60 * 6; i++) {
      const it = c.step(sense({ dist: 10, dy: 12, airborne: true }));
      if (it.leap) leapt = true;
      if (it.bolt) bolts++;
    }
    expect(leapt).toBe(false);
    expect(bolts).toBeGreaterThanOrEqual(2);
  });
});

describe('blast falloff', () => {
  it('stays within 0..1 and decreases with distance', () => {
    expect(blastFalloff(0, 5)).toBe(1);
    expect(blastFalloff(5, 5)).toBe(0);
    expect(blastFalloff(50, 5)).toBe(0);
    expect(blastFalloff(-3, 5)).toBe(1);
    expect(blastFalloff(1, 0)).toBe(0);
    expect(blastFalloff(NaN, 5)).toBe(0);
    let prev = 2;
    for (let d = 0; d <= 6; d += 0.25) {
      const f = blastFalloff(d, 5);
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThanOrEqual(1);
      expect(f).toBeLessThanOrEqual(prev);
      prev = f;
    }
  });
});

describe('rocket jump impulse', () => {
  const radius = DEFAULT_TUNING.rocketBlastRadius;
  const force = DEFAULT_TUNING.rocketJumpForce;

  it('launches the player skyward when the blast is at their feet', () => {
    const out = new Vector3();
    const feet = new Vector3(10, 9, 10);
    const body = new Vector3(10, 9.9, 10);
    const strength = rocketJumpImpulse(feet, body, radius, force, out);
    expect(strength).toBeGreaterThan(0.7);
    expect(out.y).toBeGreaterThan(force * 0.7);
    expect(Math.abs(out.x)).toBeLessThan(1e-6);
    expect(out.length()).toBeLessThanOrEqual(force + 1e-6);
  });

  it('pushes away from a side blast with an upward bias', () => {
    const out = new Vector3();
    rocketJumpImpulse(new Vector3(0, 1, 0), new Vector3(3, 1, 0), radius, force, out);
    expect(out.x).toBeGreaterThan(0);
    expect(out.y).toBeGreaterThan(0);
    expect(out.x).toBeGreaterThan(out.y);
  });

  it('is zero outside the reach and never exceeds the force', () => {
    const out = new Vector3();
    const reach = radius * ROCKET_JUMP_REACH;
    expect(rocketJumpImpulse(new Vector3(), new Vector3(reach + 0.01, 0, 0), radius, force, out)).toBe(0);
    expect(out.length()).toBe(0);
    let prev = Infinity;
    for (let d = 0; d < reach; d += 0.2) {
      const s = rocketJumpImpulse(new Vector3(), new Vector3(0, d, 0), radius, force, out);
      expect(s).toBeGreaterThan(0);
      expect(s).toBeLessThanOrEqual(1);
      expect(out.length()).toBeLessThanOrEqual(force + 1e-6);
      expect(out.length()).toBeLessThanOrEqual(prev + 1e-9);
      prev = out.length();
      expect(finite(out)).toBe(true);
    }
  });

  it('never produces NaN for degenerate input', () => {
    const out = new Vector3();
    const p = new Vector3(4, 4, 4);
    rocketJumpImpulse(p, p, radius, force, out); // blast exactly at the body centre
    expect(finite(out)).toBe(true);
    expect(out.y).toBeGreaterThan(0);
    rocketJumpImpulse(p, p, 0, force, out);
    expect(finite(out)).toBe(true);
    rocketJumpImpulse(p, new Vector3(NaN, 0, 0), radius, force, out);
    expect(finite(out)).toBe(true);
    rocketJumpImpulse(p, p, radius, NaN, out);
    expect(finite(out)).toBe(true);
  });
});

describe('reflect velocity', () => {
  it('aims straight at the owner with the requested speed', () => {
    const pos = new Vector3(3, 2, -4);
    const owner = new Vector3(-10, 6, 12);
    const v = reflectVelocity(pos, owner, 50, new Vector3());
    expect(v.length()).toBeCloseTo(50, 6);
    const toOwner = owner.clone().sub(pos).normalize();
    expect(v.clone().normalize().dot(toOwner)).toBeCloseTo(1, 6);
    // Flying along it actually reaches the owner.
    const t = pos.distanceTo(owner) / 50;
    expect(pos.clone().addScaledVector(v, t).distanceTo(owner)).toBeLessThan(1e-6);
  });

  it('is finite when the projectile sits on its owner', () => {
    const p = new Vector3(1, 1, 1);
    const v = reflectVelocity(p, p, 40, new Vector3());
    expect(finite(v)).toBe(true);
    expect(v.length()).toBeCloseTo(40, 6);
  });
});

describe('ballistic arc', () => {
  it('lands on the target after the flight time (simulated)', () => {
    const from = new Vector3(70, 16, 30);
    const to = new Vector3(58, 9, 47);
    const g = 22;
    const T = 1.9;
    const v = solveBallisticArc(from, to, g, T, new Vector3());
    expect(finite(v)).toBe(true);
    expect(v.y).toBeGreaterThan(0); // a high arc: it goes up first
    // Semi-implicit Euler like the projectile system, small steps.
    const p = from.clone();
    const n = 1900;
    const h = T / n;
    for (let i = 0; i < n; i++) {
      v.y -= g * h;
      p.addScaledVector(v, h);
    }
    expect(p.distanceTo(to)).toBeLessThan(0.05);
  });

  it('works for targets above the launcher and guards a zero flight time', () => {
    const from = new Vector3(0, 0, 0);
    const to = new Vector3(5, 20, 5);
    const v = solveBallisticArc(from, to, 22, 2, new Vector3());
    const end = new Vector3(v.x * 2, v.y * 2 - 0.5 * 22 * 4, v.z * 2);
    expect(end.distanceTo(to)).toBeLessThan(1e-6);
    expect(finite(solveBallisticArc(from, to, 22, 0, new Vector3()))).toBe(true);
    expect(finite(solveBallisticArc(from, to, NaN, NaN, new Vector3()))).toBe(true);
  });
});

describe('aiming helpers', () => {
  it('leads a moving target but never more than the cap', () => {
    const shooter = new Vector3(0, 0, 0);
    const target = new Vector3(28, 0, 0);
    const vel = new Vector3(0, 0, 10);
    const aim = leadTarget(shooter, target, vel, 28, 1, 0.8, new Vector3());
    expect(aim.z).toBeCloseTo(8, 6); // 1 s away, capped at 0.8 s
    expect(finite(leadTarget(shooter, target, vel, 0, 1, 0.8, new Vector3()))).toBe(true);
  });

  it('cone test accepts targets inside ~110 degrees and anything point-blank', () => {
    const dir = new Vector3(0, 0, -1);
    const cos = Math.cos((55 * Math.PI) / 180);
    expect(inCone(dir, new Vector3(0, 0, -4), cos)).toBe(true);
    expect(inCone(dir, new Vector3(3, 0, -3), cos)).toBe(true); // 45 degrees
    expect(inCone(dir, new Vector3(4, 0, -1), cos)).toBe(false); // ~76 degrees
    expect(inCone(dir, new Vector3(0, 0, 4), cos)).toBe(false); // behind
    expect(inCone(dir, new Vector3(0, 0, 0.5), cos)).toBe(true); // point-blank
    expect(inCone(dir, new Vector3(0, 0, 0), cos)).toBe(true);
  });
});

describe('hit tests', () => {
  it('segment vs sphere returns the first contact parameter', () => {
    const c = new Vector3(5, 0, 0);
    const t = segmentSphere(new Vector3(0, 0, 0), new Vector3(10, 0, 0), c, 1);
    expect(t).toBeCloseTo(0.4, 6);
    expect(segmentSphere(new Vector3(0, 3, 0), new Vector3(10, 3, 0), c, 1)).toBe(-1);
    expect(segmentSphere(new Vector3(0, 0, 0), new Vector3(2, 0, 0), c, 1)).toBe(-1); // stops short
    expect(segmentSphere(new Vector3(5, 0.2, 0), new Vector3(9, 0, 0), c, 1)).toBe(0); // starts inside
    expect(segmentSphere(c, c, c, 1)).toBe(0);
    expect(segmentSphere(new Vector3(), new Vector3(), c, 1)).toBe(-1); // zero-length miss
  });

  it('a fast projectile cannot tunnel through a target between frames', () => {
    // 60 u/s at 20 FPS = 3 units per frame; sub-steps are capped at 0.75 units.
    const n = subSteps(60, 1 / 20, 0.75, 1 / 90);
    expect(n).toBeGreaterThanOrEqual(4);
    expect((60 / 20) / n).toBeLessThanOrEqual(0.75 + 1e-9);
    expect(subSteps(0, 1 / 60, 0.75, 1 / 90)).toBeGreaterThanOrEqual(1);
    expect(subSteps(NaN, 1 / 60, 0.75, 1 / 90)).toBe(1);
    expect(subSteps(1e9, 1 / 20, 0.75, 1 / 90)).toBeLessThanOrEqual(64);
  });

  it('body-axis distance clamps to the capsule segment', () => {
    const feet = new Vector3(0, 10, 0);
    expect(distanceToBodyAxis(new Vector3(2, 10.9, 0), feet, 1.8, 0.3)).toBeCloseTo(2, 6);
    expect(distanceToBodyAxis(new Vector3(0, 13, 0), feet, 1.8, 0.3)).toBeCloseTo(1.5, 6); // above the head
    expect(distanceToBodyAxis(new Vector3(0, 9, 0), feet, 1.8, 0.3)).toBeCloseTo(1.3, 6); // below the feet
  });
});

describe('dojo ring (where the masters will fight)', () => {
  const centre = new Vector3(169.5, 9, 119.5);
  const hx = 15.5, hz = 13.5;
  it('covers the courtyard, its walls and the air above it', () => {
    expect(inRing(centre, centre, hx, hz)).toBe(true);
    expect(inRing(new Vector3(centre.x + 15, 9, centre.z - 13), centre, hx, hz)).toBe(true);
    expect(inRing(new Vector3(centre.x, 9 + 25, centre.z), centre, hx, hz)).toBe(true);
  });
  it('excludes the streets outside the wall, however close', () => {
    expect(inRing(new Vector3(centre.x + 17, 9, centre.z), centre, hx, hz)).toBe(false);
    expect(inRing(new Vector3(centre.x, 9, centre.z + 15), centre, hx, hz)).toBe(false);
    expect(inRing(new Vector3(centre.x - 16, 12, centre.z - 14), centre, hx, hz)).toBe(false);
    expect(inRing(new Vector3(centre.x, 9 - 10, centre.z), centre, hx, hz)).toBe(false);
  });
});
