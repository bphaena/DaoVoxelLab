import { describe, expect, it } from 'vitest';
import { LOCK, angleDelta, angleOff, cycleTarget, pickTarget, shouldBreak, softAim, steerYaw, stepGlance, yawTo, type LockCandidate } from '../src/combat/lockMath';
import { lockLook } from '../src/player/cameraMath';

const eye = { x: 0, y: 1.6, z: 0 };
/** A candidate `d` ahead (yaw 0 faces -Z), `side` to the right. */
const at = (side: number, d: number, o: Partial<LockCandidate> = {}): LockCandidate => ({ x: side, y: 1.6, z: -d, alive: true, hostile: true, visible: true, ...o });
const DEG = Math.PI / 180;

describe('lock-on: picking a target', () => {
  it('takes the one nearest the crosshair inside 35 degrees, not the nearest body', () => {
    const c = [at(6, 8), at(0.5, 20), at(-3, 10)];
    expect(pickTarget(eye, 0, 0, c)).toBe(1);
    expect(angleOff(eye, 0, 0, c[1])).toBeLessThan(2 * DEG);
  });

  it('with nothing near the crosshair, takes the nearest within 12, even behind', () => {
    const c = [at(0, -9), at(0, -6), at(30, 2)];
    expect(pickTarget(eye, 0, 0, c)).toBe(1);
    expect(pickTarget(eye, 0, 0, [at(0, -13)])).toBe(-1);
  });

  it('ignores the dead, the hidden and anything past 32', () => {
    expect(pickTarget(eye, 0, 0, [at(0, 5, { alive: false }), at(0, 6, { visible: false }), at(0, 33)])).toBe(-1);
    expect(pickTarget(eye, 0, 0, [at(0, 31.5)])).toBe(0);
  });

  it('a foe outranks a villager; a villager is picked only when no foe qualifies', () => {
    const villager = at(0, 4, { hostile: false });
    expect(pickTarget(eye, 0, 0, [villager, at(8, 20)])).toBe(1); // foe at 22 degrees beats the villager dead ahead
    expect(pickTarget(eye, 0, 0, [villager, at(30, 20)])).toBe(0); // that foe is outside the cone and past 12
    expect(pickTarget(eye, 0, 0, [villager, at(8, -6)])).toBe(1); // a foe close behind still wins
  });

  it('follows the look direction, pitch included', () => {
    const up = { x: 0, y: 11.6, z: -10, alive: true, hostile: true, visible: true };
    expect(angleOff(eye, 0, 45 * DEG, up)).toBeCloseTo(0, 5);
    expect(pickTarget(eye, 0, 45 * DEG, [up, at(0, 20)])).toBe(0);
    // Turned to face +X (yaw -90 degrees).
    expect(pickTarget(eye, -Math.PI / 2, 0, [at(0, 10), { ...at(0, 0), x: 10, z: 0 }])).toBe(1);
  });
});

describe('lock-on: cycling', () => {
  const c = [at(-6, 12), at(0, 10), at(5, 12), at(9, 12)];

  it('moves to the next one to the right or left in screen order and wraps', () => {
    expect(cycleTarget(eye, 0, c, 1, 1)).toBe(2);
    expect(cycleTarget(eye, 0, c, 2, 1)).toBe(3);
    expect(cycleTarget(eye, 0, c, 3, 1)).toBe(0);
    expect(cycleTarget(eye, 0, c, 1, -1)).toBe(0);
    expect(cycleTarget(eye, 0, c, 0, -1)).toBe(3);
  });

  it('skips the dead, the hidden, the far and those behind; stays put when alone', () => {
    const d = [at(0, 10), at(4, 10, { alive: false }), at(6, 10, { visible: false }), at(0, -10), at(8, 40)];
    expect(cycleTarget(eye, 0, d, 0, 1)).toBe(0);
    expect(cycleTarget(eye, 0, [...d, at(-3, 9)], 0, 1)).toBe(5);
  });

  it('cycles among foes only while any foe is in view', () => {
    const m = [at(0, 10), at(3, 10, { hostile: false }), at(6, 10)];
    expect(cycleTarget(eye, 0, m, 0, 1)).toBe(2);
    expect(cycleTarget(eye, 0, [at(0, 10, { hostile: false }), at(3, 10, { hostile: false })], 0, 1)).toBe(1);
  });
});

describe('lock-on: letting go', () => {
  const held = { alive: true, distance: 10, lostFor: 0, flying: false, modal: false };
  it('holds through a short loss of sight and breaks on each rule', () => {
    expect(shouldBreak(held)).toBe(false);
    expect(shouldBreak({ ...held, lostFor: 1.4 })).toBe(false);
    expect(shouldBreak({ ...held, lostFor: 1.5 })).toBe(true);
    expect(shouldBreak({ ...held, distance: 40 })).toBe(false);
    expect(shouldBreak({ ...held, distance: 40.1 })).toBe(true);
    expect(shouldBreak({ ...held, alive: false })).toBe(true);
    expect(shouldBreak({ ...held, flying: true })).toBe(true);
    expect(shouldBreak({ ...held, modal: true })).toBe(true);
  });
});

describe('lock-on: the camera pull', () => {
  it('halves the gap every half-life and settles on the target without overshoot', () => {
    const target = { x: 10, y: 1.6, z: -10 }; // 45 degrees to the right
    const out = { yaw: 0, pitch: 0 };
    lockLook(0, 0, eye, target, LOCK.halfLife, LOCK.halfLife, 1.5, out);
    expect(out.yaw).toBeCloseTo(-22.5 * DEG, 5);
    let yaw = 0, pitch = 0.4, prev = Infinity;
    for (let i = 0; i < 120; i++) {
      lockLook(yaw, pitch, eye, target, 1 / 60, LOCK.halfLife, 1.5, out);
      yaw = out.yaw;
      pitch = out.pitch;
      const gap = Math.abs(angleDelta(yaw, -45 * DEG));
      expect(gap).toBeLessThanOrEqual(prev + 1e-12);
      prev = gap;
    }
    expect(yaw).toBeCloseTo(-45 * DEG, 3);
    expect(pitch).toBeCloseTo(0, 3);
  });

  it('turns the short way round and respects the pitch limit', () => {
    const out = { yaw: 0, pitch: 0 };
    lockLook(170 * DEG, 0, eye, { x: 1, y: 1.6, z: 10 }, 0.05, LOCK.halfLife, 1.5, out); // target at about -174 degrees
    expect(out.yaw).toBeGreaterThan(170 * DEG);
    lockLook(0, 0, eye, { x: 0, y: 100, z: -0.1 }, 10, LOCK.halfLife, 1.2, out);
    expect(out.pitch).toBeCloseTo(1.2, 5);
    // A zero step or a target on the eye changes nothing.
    expect(lockLook(0.3, 0.1, eye, eye, 0.1, LOCK.halfLife, 1.5, out)).toEqual({ yaw: 0.3, pitch: 0.1 });
  });

  it('a glance is capped at 25 degrees and drifts back', () => {
    expect(stepGlance(0, 2, 0)).toBeCloseTo(25 * DEG, 6);
    expect(stepGlance(0, -2, 0)).toBeCloseTo(-25 * DEG, 6);
    let g = 20 * DEG;
    for (let i = 0; i < 120; i++) g = stepGlance(g, 0, 1 / 60);
    expect(Math.abs(g)).toBeLessThan(0.2 * DEG);
  });
});

describe('soft aim for Dash arts', () => {
  const from = { x: 0, y: 0, z: 0 };
  const foe = (side: number, d: number, o: Partial<LockCandidate> = {}): LockCandidate => ({ x: side, y: 0.9, z: -d, alive: true, hostile: true, visible: true, ...o });

  it('picks the foe nearest the centre line inside a 50-degree cone and 1.5 x reach', () => {
    expect(softAim(from, 0, [foe(2.5, 6), foe(-0.5, 7)], 5)).toBe(1);
    expect(softAim(from, 0, [foe(0, 7.6)], 5)).toBe(-1); // past 7.5
    expect(softAim(from, 0, [foe(4, 6)], 5)).toBe(-1); // 33.7 degrees off: outside +-25
    expect(softAim(from, 0, [foe(2.7, 6)], 5)).toBe(0); // 24.2 degrees
  });

  it('prefers a foe to a bystander and ignores what it cannot see', () => {
    expect(softAim(from, 0, [foe(0, 4, { hostile: false }), foe(1.5, 6)], 5)).toBe(1);
    expect(softAim(from, 0, [foe(0, 4, { hostile: false })], 5)).toBe(0);
    expect(softAim(from, 0, [foe(0, 4, { visible: false }), foe(0, 5, { alive: false })], 5)).toBe(-1);
  });

  it('the turn toward it is capped at 540 degrees a second', () => {
    const want = yawTo(from, foe(6, 0.001));
    expect(want).toBeCloseTo(-90 * DEG, 2);
    const y = steerYaw(0, want, LOCK.softTurn, 1 / 60);
    expect(y).toBeCloseTo(-9 * DEG, 5);
    expect(steerYaw(0, -4 * DEG, LOCK.softTurn, 1 / 60)).toBeCloseTo(-4 * DEG, 6);
  });
});
