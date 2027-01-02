import { describe, expect, it } from 'vitest';
import {
  LOCK, angleDelta, angleOff, cycleTarget, newAnchor, newGlance, newLockCamera, pickTarget, pinToScreen, pitchTo, shouldBreak, softAim, steerYaw, stepAnchor,
  stepGlance, stepLockCamera, unglance, yawTo, type LockCameraTuning, type LockCandidate,
} from '../src/combat/lockMath';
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

});

// ------------------------------------------------------------------ the silky lock camera (M2 A1)

/** The lock camera as it was before M2: the raw chest every frame, its whole change of bearing fed forward. */
function legacyCamera() {
  let baseYaw = 0, basePitch = 0, tracked = false, seenYaw = 0, seenPitch = 0;
  const out = { yaw: 0, pitch: 0 };
  return (e: { x: number; y: number; z: number }, target: { x: number; y: number; z: number }, dt: number) => {
    const wantYaw = yawTo(e, target), wantPitch = pitchTo(e, target);
    if (tracked) {
      baseYaw += angleDelta(seenYaw, wantYaw);
      basePitch += wantPitch - seenPitch;
    }
    tracked = true;
    seenYaw = wantYaw;
    seenPitch = wantPitch;
    lockLook(baseYaw, basePitch, e, target, dt, LOCK.halfLife, 1.5, out);
    baseYaw = out.yaw;
    basePitch = out.pitch;
    return out;
  };
}

const TUNE: LockCameraTuning = { pull: LOCK.halfLife, anchor: LOCK.anchorHalfLife, leash: LOCK.glance, hold: LOCK.glanceHold, recenter: LOCK.recenter, pitchLimit: 1.5 };
const DT = 1 / 60;

describe('lock-on: the aim anchor', () => {
  it('snaps on the first frame of a lock and on a blink of more than 6 voxels, and not on a fast step', () => {
    const a = newAnchor();
    expect(stepAnchor(a, { x: 3, y: 1.2, z: -8 }, DT)).toBe(true);
    expect([a.x, a.y, a.z]).toEqual([3, 1.2, -8]);
    // 5 voxels in a frame is a lunge: followed, not jumped to.
    expect(stepAnchor(a, { x: 8, y: 1.2, z: -8 }, DT)).toBe(false);
    expect(a.sx).toBeGreaterThan(3);
    expect(a.sx).toBeLessThan(4);
    // 6.5 voxels in a frame is a blink: the anchor is there the same frame, at rest.
    expect(stepAnchor(a, { x: 14.5, y: 1.2, z: -8 }, DT)).toBe(true);
    expect([a.x, a.y, a.z, a.vx, a.vz]).toEqual([14.5, 1.2, -8, 0, 0]);
  });

  it('follows with a 0.10 s half-life on the flat and 0.22 s up and down, past a 0.12 dead band', () => {
    const a = newAnchor();
    stepAnchor(a, { x: 0, y: 1, z: 0 }, DT);
    // A step to the side: the smoothed follow (without its lead) has closed half the gap after 0.10 s.
    for (let i = 0; i < 6; i++) stepAnchor(a, { x: 2, y: 1, z: 0 }, DT);
    expect(a.sx).toBeCloseTo(1, 6);
    // Up and down inside the band: nothing moves.
    const b = newAnchor();
    stepAnchor(b, { x: 0, y: 1, z: 0 }, DT);
    for (let i = 0; i < 60; i++) stepAnchor(b, { x: 0, y: 1 + (i % 2 ? 0.12 : -0.12), z: 0 }, DT);
    expect(b.y).toBe(1);
    // A real rise: the anchor closes on the band's near edge, half the way every 0.22 s.
    for (let i = 0; i < 132; i++) stepAnchor(b, { x: 0, y: 3, z: 0 }, 1 / 600);
    expect(b.y).toBeCloseTo(1 + (2 - 0.12) / 2, 6);
    for (let i = 0; i < 600; i++) stepAnchor(b, { x: 0, y: 3, z: 0 }, DT);
    expect(b.y).toBeCloseTo(3 - 0.12, 6);
  });

  it('is frame-rate independent, sits on a steady runner and carries on less than 0.3 voxel when one stops dead', () => {
    // Eight voxels a second for a second and a half, then a dead stop at x = 12.
    const at = (hz: number) => {
      const a = newAnchor();
      stepAnchor(a, { x: 0, y: 1, z: 0 }, 1 / hz);
      let running = 0, peak = 0;
      for (let i = 1; i <= hz * 3; i++) {
        const t = i / hz, x = Math.min(12, 8 * t);
        stepAnchor(a, { x, y: 1, z: 0 }, 1 / hz);
        if (t > 1 && t <= 1.5) running = Math.max(running, Math.abs(a.x - x));
        peak = Math.max(peak, a.x);
      }
      return { x: a.x, running, peak };
    };
    const a = at(30), b = at(144);
    expect(a.running).toBeLessThan(0.02); // the lead has taken the lag out
    expect(b.running).toBeLessThan(0.02);
    expect(a.peak - 12).toBeLessThan(0.3);
    expect(b.peak - 12).toBeLessThan(0.3);
    expect(Math.abs(a.peak - b.peak)).toBeLessThan(0.1); // sampled at its own frames
    expect(a.x).toBeCloseTo(12, 3);
    expect(b.x).toBeCloseTo(12, 3);
  });
});

describe('lock-on: the silky camera', () => {
  it('a target bobbing 0.35 voxel at 3 Hz nods the camera less than a sixth as far as it used to', () => {
    const swing = (step: (target: { x: number; y: number; z: number }) => { pitch: number }) => {
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < 600; i++) {
        const t = i * DT;
        const out = step({ x: 0, y: 1.6 + 0.35 * Math.sin(2 * Math.PI * 3 * t), z: -6 });
        if (t > 4) {
          lo = Math.min(lo, out.pitch);
          hi = Math.max(hi, out.pitch);
        }
      }
      return hi - lo;
    };
    const old = legacyCamera();
    const before = swing((target) => old(eye, target, DT));
    const cam = newLockCamera(), out = { yaw: 0, pitch: 0 };
    const after = swing((target) => stepLockCamera(cam, eye, eye, target, 0, 0, DT, TUNE, out));
    expect(before).toBeGreaterThan(6 * DEG); // one for one: atan(0.35 / 6) each way
    expect(after).toBeLessThan(before / 6);
  });

  it('a target strafing at 8 voxels a second is led: under 2 degrees off once the camera has settled', () => {
    // Round the eye at 10 voxels, which keeps the bearing turning at a steady 0.8 rad/s.
    const cam = newLockCamera(), out = { yaw: 0, pitch: 0 };
    const old = legacyCamera();
    let worst = 0, worstOld = 0;
    for (let i = 0; i < 600; i++) {
      const t = i * DT, a = (8 / 10) * t;
      const target = { x: Math.sin(a) * 10, y: 1.6, z: -Math.cos(a) * 10 };
      stepLockCamera(cam, eye, eye, target, 0, 0, DT, TUNE, out);
      const was = old(eye, target, DT);
      if (t > 2) {
        worst = Math.max(worst, angleOff(eye, out.yaw, out.pitch, target));
        worstOld = Math.max(worstOld, angleOff(eye, was.yaw, was.pitch, target));
      }
    }
    expect(worst).toBeLessThan(2 * DEG);
    expect(worstOld).toBeLessThan(2 * DEG); // and no worse at it than the camera it replaces
    // The same in a straight line past the player, 8 voxels a second, 12 voxels out.
    const c2 = newLockCamera();
    let straight = 0;
    for (let i = 0; i < 180; i++) {
      const t = i * DT;
      const target = { x: -12 + 8 * t, y: 1.6, z: -12 };
      stepLockCamera(c2, eye, eye, target, 0, 0, DT, TUNE, out);
      if (t > 1) straight = Math.max(straight, angleOff(eye, out.yaw, out.pitch, target));
    }
    expect(straight).toBeLessThan(2 * DEG);
  });

  it('a blink is followed in one frame', () => {
    const cam = newLockCamera(), out = { yaw: 0, pitch: 0 };
    const here = { x: 0, y: 1.6, z: -8 }, there = { x: 9, y: 1.6, z: -3 };
    for (let i = 0; i < 120; i++) stepLockCamera(cam, eye, eye, here, 0, 0, DT, TUNE, out);
    expect(angleOff(eye, out.yaw, out.pitch, here)).toBeLessThan(0.01 * DEG);
    stepLockCamera(cam, eye, eye, there, 0, 0, DT, TUNE, out);
    expect(angleOff(eye, out.yaw, out.pitch, there)).toBeLessThan(0.01 * DEG);
  });

  it('a new lock eases onto its target from where the view was', () => {
    const cam = newLockCamera(0.6, 0.2), out = { yaw: 0, pitch: 0 };
    const target = { x: 0, y: 1.6, z: -8 };
    stepLockCamera(cam, eye, eye, target, 0, 0, DT, TUNE, out);
    expect(out.yaw).toBeGreaterThan(0.5); // not a cut
    for (let i = 0; i < 120; i++) stepLockCamera(cam, eye, eye, target, 0, 0, DT, TUNE, out);
    expect(angleOff(eye, out.yaw, out.pitch, target)).toBeLessThan(0.05 * DEG);
  });
});

describe('lock-on: free look', () => {
  it('the leash is 75 degrees of yaw and 30 of pitch', () => {
    const g = stepGlance(newGlance(), 4, 4, DT);
    expect(g.yaw).toBeCloseTo(75 * DEG, 9);
    expect(g.pitch).toBeCloseTo(30 * DEG, 9);
    stepGlance(g, -9, -9, DT);
    expect(g.yaw).toBeCloseTo(-75 * DEG, 9);
    expect(g.pitch).toBeCloseTo(-30 * DEG, 9);
  });

  it('a 75-degree flick holds for 0.45 s, then swings back: within 2 degrees 1.6 s after the flick, never past centre', () => {
    const g = stepGlance(newGlance(), 75 * DEG, 0, DT);
    let t = 0, min = Infinity, prev = g.yaw;
    while (t < 0.45 - 1e-9) {
      stepGlance(g, 0, 0, DT);
      t += DT;
      if (t <= 0.45 + 1e-9) expect(g.yaw).toBeCloseTo(75 * DEG, 9);
    }
    while (t < 1.6 - 1e-9) {
      stepGlance(g, 0, 0, DT);
      t += DT;
      expect(g.yaw).toBeLessThanOrEqual(prev + 1e-12); // one way only
      prev = g.yaw;
      min = Math.min(min, g.yaw);
    }
    expect(g.yaw).toBeLessThan(2 * DEG);
    expect(min).toBeGreaterThan(0); // it does not cross the target
    // Half the way back 0.35 s after the hold ended.
    const h = stepGlance(newGlance(), 60 * DEG, 0, DT);
    stepGlance(h, 0, 0, 0.45);
    stepGlance(h, 0, 0, 0.35);
    expect(h.yaw).toBeCloseTo(30 * DEG, 6);
  });

  it('the hold is measured from the last mouse movement, and moving again stops the swing', () => {
    const g = stepGlance(newGlance(), 40 * DEG, 0, DT);
    for (let i = 0; i < 20; i++) stepGlance(g, 0, 0, DT); // 0.33 s still
    stepGlance(g, 1 * DEG, 0, DT); // a nudge: the hold starts over
    for (let i = 0; i < 26; i++) stepGlance(g, 0, 0, DT); // 0.43 s still
    expect(g.yaw).toBeCloseTo(41 * DEG, 9);
    for (let i = 0; i < 30; i++) stepGlance(g, 0, 0, DT);
    expect(g.yaw).toBeLessThan(35 * DEG);
    const mid = g.yaw;
    stepGlance(g, 5 * DEG, 0, DT);
    expect(g.yaw).toBeCloseTo(mid + 5 * DEG, 9);
    expect(g.yawVel).toBe(0);
  });

  it('the lock aims from where the lens sits with the view centred, however far the glance has swung it', () => {
    // A boom 4.4 back, 1.1 to the right and 0.9 up, at a base yaw of 0.4.
    const yaw = 0.4, out = { x: 0, y: 0, z: 0 };
    const boom = (lookYaw: number, lookPitch: number) => {
      const f = { x: -Math.sin(lookYaw), z: -Math.cos(lookYaw) }, r = { x: Math.cos(lookYaw), z: -Math.sin(lookYaw) };
      const back = -4.4 * Math.cos(lookPitch) - 0.9 * Math.sin(lookPitch), up = -4.4 * Math.sin(lookPitch) + 0.9 * Math.cos(lookPitch);
      return { x: eye.x + f.x * back + r.x * 1.1, y: eye.y + up, z: eye.z + f.z * back + r.z * 1.1 };
    };
    const centred = boom(yaw, 0);
    for (const [gy, gp] of [[0, 0], [75 * DEG, 0], [-40 * DEG, 0], [0, 25 * DEG], [60 * DEG, -20 * DEG]]) {
      unglance(eye, boom(yaw + gy, gp), yaw, gy, gp, out);
      expect(out.x).toBeCloseTo(centred.x, 9);
      expect(out.y).toBeCloseTo(centred.y, 9);
      expect(out.z).toBeCloseTo(centred.z, 9);
    }
  });

  it('rides on top of the lock: the glance turns the view, the aim stays on the target', () => {
    const cam = newLockCamera(), out = { yaw: 0, pitch: 0 };
    const target = { x: 0, y: 1.6, z: -8 };
    for (let i = 0; i < 60; i++) stepLockCamera(cam, eye, eye, target, 0, 0, DT, TUNE, out);
    stepLockCamera(cam, eye, eye, target, 50 * DEG, 10 * DEG, DT, TUNE, out);
    expect(out.yaw).toBeCloseTo(50 * DEG, 6);
    expect(out.pitch).toBeCloseTo(10 * DEG, 6);
    expect(cam.baseYaw).toBeCloseTo(0, 6);
    for (let i = 0; i < 240; i++) stepLockCamera(cam, eye, eye, target, 0, 0, DT, TUNE, out);
    expect(Math.abs(out.yaw)).toBeLessThan(0.5 * DEG);
  });
});

describe('lock-on: the reticle at the screen edge', () => {
  const out = { x: 0, y: 0, pinned: false };
  it('leaves a target in view where it is and pins one that is off screen to the edge on its side', () => {
    expect(pinToScreen(0.3, -0.5, true, 0.9, out)).toEqual({ x: 0.3, y: -0.5, pinned: false });
    const right = pinToScreen(2.4, 0.6, true, 0.9, out);
    expect([right.pinned, right.x, right.y].map((v) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v))).toEqual([true, 0.9, 0.225]);
    const above = pinToScreen(-0.2, 1.8, true, 0.9, out);
    expect([above.pinned, above.x, above.y].map((v) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v))).toEqual([true, -0.1, 0.9]);
    // Behind the lens: camera-space x and y still say which side it is on.
    const behind = pinToScreen(-3, 0.5, false, 0.9, out);
    expect(behind.pinned).toBe(true);
    expect(behind.x).toBeCloseTo(-0.9, 9);
    expect(Math.abs(pinToScreen(0, 0, false, 0.9, out).y)).toBeCloseTo(0.9, 9);
    expect(pinToScreen(NaN, NaN, true, 0.9, out).pinned).toBe(true);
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
