import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import {
  ParryGate,
  ROCKET_JUMP_REACH,
  blastFalloff,
  distanceToBodyAxis,
  inCone,
  inRing,
  sparEngagement,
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
import { chaseStep, createPursuit, leapCell } from '../src/npc/guardPursuit';
import { NpcBody } from '../src/npc/NpcBody';
import { PathService } from '../src/npc/Pathfinder';
import { BlockId } from '../src/voxel/blocks';
import { VoxelWorld } from '../src/voxel/VoxelWorld';
import { BLOCK_POWER, CRATER, SLAM_KNOCK, slamKnock } from '../src/combat/combatMath';
import { compileForm } from '../src/sim/techniques';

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
    // With open ground to run he closes instead of standing off: no bolt inside the on-foot range...
    const rush = new GuardBrain();
    let rushBolt = false, moved = 0;
    for (let i = 0; i < 60 * 6; i++) {
      const it = rush.step(sense({ dist: GUARD.boltMinRangeOnFoot - 2 }));
      if (it.bolt || it.telegraph === 'bolt') rushBolt = true;
      if (it.move === 'approach') moved++;
    }
    expect(rushBolt).toBe(false);
    expect(moved).toBe(60 * 6);
    // ...but a target he cannot walk to (a roof, a ledge) still gets shot at from close by.
    const siege = new GuardBrain();
    let siegeBolts = 0;
    for (let i = 0; i < 60 * 6; i++) if (siege.step(sense({ dist: 8, dy: 14 })).bolt) siegeBolts++;
    expect(siegeBolts).toBeGreaterThanOrEqual(2);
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

describe('guard brain: pursuit that does not let go', () => {
  const DT = 1 / 60;
  const sense = (over: Partial<GuardSense> = {}): GuardSense => ({ dt: DT, mode: 'hostile', dist: 10, dy: 0, visible: true, airborne: false, onGround: true, ...over });

  it('leaps at a target on the NEXT roof (level with him) and one down in the street, once walking is no way', () => {
    // Level, 9 voxels off, a way to walk it: no leap (he runs).
    const a = new GuardBrain();
    let leapt = false;
    for (let i = 0; i < 60 * 3; i++) if (a.step(sense({ dist: 9 })).leap) leapt = true;
    expect(leapt).toBe(false);
    // The same, but his feet cannot get there (another roof): he leaps at once.
    const b = new GuardBrain();
    expect(b.step(sense({ dist: 9, blocked: true })).leap).toBe(true);
    // Far below, past a drop no body can walk: he leaps down.
    const c = new GuardBrain();
    expect(c.step(sense({ dist: 6, dy: -7, blocked: true })).leap).toBe(true);
    // Out of one leap's reach: he still leaps (toward it), and chains the next on a short cooldown.
    const d = new GuardBrain();
    let leaps = 0, first = -1, second = -1, t = 0;
    for (let i = 0; i < 60 * 6; i++, t += DT) {
      if (d.step(sense({ dist: 45, blocked: true })).leap) {
        leaps++;
        if (first < 0) first = t;
        else if (second < 0) second = t;
      }
    }
    expect(leaps).toBeGreaterThanOrEqual(2);
    expect(second - first).toBeGreaterThanOrEqual(GUARD.leapCooldown - 0.05);
    expect(GUARD.leapCooldown).toBeLessThanOrEqual(2.5);
    expect(GUARD.leapHorizontal).toBeGreaterThanOrEqual(18);
    expect(GUARD.leapHorizontal).toBeLessThanOrEqual(20);
  });

  it('never strikes or shoots in the middle of a leap', () => {
    const b = new GuardBrain();
    for (let i = 0; i < 60; i++) {
      const it = b.step(sense({ dist: 1, midLeap: true }));
      expect(it.telegraph === 'none' && !it.thrust && !it.bolt && !it.leap).toBe(true);
    }
    expect(b.step(sense({ dist: 1 })).telegraph).toBe('thrust');
  });

  it('blitz: sprints across open ground in a burst, on a cooldown, and arrives thrusting', () => {
    const b = new GuardBrain();
    const first = b.step(sense({ dist: 10 }));
    expect(first.blitz).toBe(true);
    expect(first.sprint).toBe(GUARD.blitzMult);
    expect(first.move).toBe('approach');
    let fast = 0, starts = 1, t = 0;
    for (let i = 0; i < 60 * 2; i++, t += DT) {
      const it = b.step(sense({ dist: 10 }));
      if (it.sprint > 1) fast++;
      if (it.blitz) starts++;
    }
    expect(fast * DT).toBeGreaterThan(GUARD.blitzSeconds - 0.1);
    expect(fast * DT).toBeLessThan(GUARD.blitzSeconds + 0.1);
    expect(starts).toBe(1); // cooldown: one burst in two seconds
    // In reach mid-blitz: the burst ends in a spear thrust.
    const c = new GuardBrain();
    c.step(sense({ dist: 6 }));
    expect(c.step(sense({ dist: GUARD.thrustReach - 0.2 })).telegraph).toBe('thrust');
    // No blitz at a roof, at a flyer, or with no way to run there.
    for (const over of [{ dy: 6 }, { airborne: true }, { blocked: true, dist: 2.5 }, { visible: false }] as Partial<GuardSense>[]) {
      expect(new GuardBrain().step(sense({ dist: 10, ...over })).blitz, JSON.stringify(over)).toBe(false);
    }
  });
});

describe('guard pursuit on rooftops (real bodies, real pathfinding)', () => {
  const FLOOR = 4;
  const STEP = 1 / 30;

  /**
   * A street (feet y = FLOOR) with three flat-roofed houses in a row:
   *   A  x 8..15    roof feet y FLOOR + 6
   *   B  x 22..29   roof feet y FLOOR + 6     (a 6-voxel alley between A and B)
   *   C  x 60..67   roof feet y FLOOR + 8     (far down the street)
   */
  function roofTown() {
    const world = new VoxelWorld(96, 32, 48);
    world.fill(0, 0, 0, 95, FLOOR - 1, 47, BlockId.Stone);
    world.fill(8, FLOOR, 16, 15, FLOOR + 5, 23, BlockId.Stone);
    world.fill(22, FLOOR, 16, 29, FLOOR + 5, 23, BlockId.Stone);
    world.fill(60, FLOOR, 16, 67, FLOOR + 7, 23, BlockId.Stone);
    const paths = new PathService(world, { expansionsPerUpdate: 4000 });
    const body = new NpcBody(world, paths);
    return { world, paths, body, roofA: { x: 12, y: FLOOR + 6, z: 20 }, roofB: { x: 26, y: FLOOR + 6, z: 20 }, roofC: { x: 64, y: FLOOR + 8, z: 20 }, street: { x: 12, y: FLOOR, z: 30 } };
  }

  /** Runs the chase; returns the time at which the guard stood within `near` of the target on its level (or -1). */
  function chase(t: ReturnType<typeof roofTown>, target: { x: number; y: number; z: number }, seconds: number, near = 3): { at: number; leaps: number } {
    const brain = new GuardBrain(), st = createPursuit();
    const s: GuardSense = { dt: STEP, mode: 'hostile', dist: 0, dy: 0, visible: true, airborne: false, onGround: true };
    const tp = { x: target.x + 0.5, y: target.y, z: target.z + 0.5 };
    for (let i = 0; i < Math.ceil(seconds / STEP); i++) {
      t.paths.update();
      chaseStep(t.world, t.body, brain, st, tp, { mode: 'hostile', dt: STEP, airborne: false, slot: 0 }, s);
      t.body.update(STEP);
      const p = t.body.position;
      if (!t.body.hopping && Math.hypot(p.x - tp.x, p.z - tp.z) <= near && Math.abs(p.y - tp.y) < 1) return { at: (i + 1) * STEP, leaps: st.leaps };
    }
    return { at: -1, leaps: st.leaps };
  }

  it('(a) on Roof A, the player hops to Roof B: the guard leaps across within 3 s', () => {
    const t = roofTown();
    t.body.placeAt({ x: 10, y: t.roofA.y, z: 20 });
    // Sanity: there is no walking route between the roofs.
    expect(t.paths.solveSync(t.body.cell(), t.roofB).reachable).toBe(false);
    const run = chase(t, t.roofB, 3);
    expect(run.at).toBeGreaterThan(0);
    expect(run.at).toBeLessThanOrEqual(3);
    expect(run.leaps).toBeGreaterThanOrEqual(1);
    expect(t.body.position.y).toBe(t.roofB.y);
  });

  it('the player drops off the roof into the street: the guard leaps down after them within 3 s', () => {
    const t = roofTown();
    t.body.placeAt({ x: 12, y: t.roofA.y, z: 20 });
    const run = chase(t, t.street, 3);
    expect(run.at).toBeGreaterThan(0);
    expect(run.leaps).toBeGreaterThanOrEqual(1);
    expect(t.body.position.y).toBe(FLOOR);
  });

  it('from the street up to a roof, then roof to roof to roof: he chains leaps and never stalls', () => {
    const t = roofTown();
    t.body.placeAt({ x: 4, y: FLOOR, z: 20 });
    const up = chase(t, t.roofA, 3);
    expect(up.at).toBeGreaterThan(0);
    const across = chase(t, t.roofB, 3);
    expect(across.at).toBeGreaterThan(0);
    // Roof C is ~38 voxels on: more than one leap. He bounds down the street and up onto it.
    const far = chase(t, t.roofC, 8);
    expect(far.at).toBeGreaterThan(0);
    expect(far.leaps).toBeGreaterThanOrEqual(2);
    expect(t.body.position.y).toBe(t.roofC.y);
  });

  it('a leap lands on the target\'s own level, or as far toward a distant one as it can', () => {
    const t = roofTown();
    const from = { x: 10.5, y: t.roofA.y, z: 20.5 };
    const onto = leapCell(t.world, from, { x: 26.5, y: t.roofB.y, z: 20.5 });
    expect(onto).not.toBeNull();
    expect(onto!.y).toBe(t.roofB.y);
    const toward = leapCell(t.world, from, { x: 64.5, y: t.roofC.y, z: 20.5 });
    expect(toward).not.toBeNull();
    expect(toward!.x - 10).toBeGreaterThan(8);
    expect(toward!.x - 10).toBeLessThanOrEqual(GUARD.leapHorizontal);
    // Nothing to land on beside a hovering target: no leap.
    expect(leapCell(t.world, from, { x: 18.5, y: FLOOR + 14, z: 20.5 })).toBeNull();
  });

  it('a leap lands a spear\'s length short of the target, and never on a comrade', () => {
    const t = roofTown();
    const from = { x: 10.5, y: t.roofA.y, z: 20.5 };
    const target = { x: 26.5, y: t.roofB.y, z: 20.5 };
    const first = leapCell(t.world, from, target, GUARD.leapHorizontal, 3)!;
    const gap = Math.hypot(first.x + 0.5 - target.x, first.z + 0.5 - target.z);
    expect(gap).toBeGreaterThan(1);
    expect(gap).toBeLessThanOrEqual(GUARD.thrustReach + 0.8);
    // Every other guard, whatever his slot, comes down somewhere else on the same roof.
    const taken = [{ x: first.x + 0.5, y: first.y, z: first.z + 0.5 }];
    for (let slot = 0; slot < 8; slot++) {
      const c = leapCell(t.world, from, target, GUARD.leapHorizontal, slot, taken)!;
      expect(c).not.toBeNull();
      expect(c.y).toBe(t.roofB.y);
      for (const o of taken) expect(Math.hypot(c.x + 0.5 - o.x, c.z + 0.5 - o.z)).toBeGreaterThanOrEqual(1);
    }
    // Two guards leaping one after the other end up apart.
    const second = leapCell(t.world, from, target, GUARD.leapHorizontal, 4, taken)!;
    taken.push({ x: second.x + 0.5, y: second.y, z: second.z + 0.5 });
    const third = leapCell(t.world, from, target, GUARD.leapHorizontal, 5, taken)!;
    expect(Math.hypot(third.x - second.x, third.z - second.z)).toBeGreaterThanOrEqual(1);
    expect(Math.hypot(third.x - first.x, third.z - first.z)).toBeGreaterThanOrEqual(1);
  });
});

describe('destruction tiers', () => {
  it('sword combo and starter Qi skills carve nothing; only demolition tier does', () => {
    for (const k of ['swordCombo', 'swordWave', 'slam', 'crescentWave', 'thunderPalm', 'guardBolt', 'masterFireball', 'masterSkyOrb'] as const) {
      expect(CRATER[k], k).toBe(0);
    }
    // Demolition is a blast with real block power: the launchers and the Stone Guardian.
    expect(BLOCK_POWER.guardianCharge.kind).toBe('blast');
    expect(BLOCK_POWER.guardianCharge.radius).toBeGreaterThan(2);
    expect(BLOCK_POWER.guardianCharge.power).toBeGreaterThan(120);
    expect(CRATER.guardianCharge).toBe(BLOCK_POWER.guardianCharge.radius);
    expect(DEFAULT_TUNING.rocketBlastRadius).toBeGreaterThan(3);
    expect(GUARD.boltCrater).toBe(CRATER.guardBolt);
  });

  it('the sources of the sword and the three skills never call a voxel-removing function', () => {
    const raw = import.meta.glob(['../src/combat/{Melee,Skills}.ts', '../src/combat/techniques/*.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(raw).length).toBeGreaterThanOrEqual(7);
    for (const [file, src] of Object.entries(raw)) {
      expect(/\.explode\(|carveSphere\(|setBlock\(/.test(src), file).toBe(false);
      // Every projectile they fire is tier 0: the sword's wave, and a technique's own block power (never a blast).
      for (const m of src.matchAll(/craterRadius:\s*([^,\n]+)/g)) expect(m[1].trim(), file).toMatch(/^CRATER(\.(swordWave|crescentWave)|\[spec\.blockPower\])$/);
    }
    expect(BLOCK_POWER.techniqueForce.kind).toBe('melee');
    expect(BLOCK_POWER.techniqueQi.kind).toBe('melee');
  });
});

describe('C slam knockback', () => {
  it('pops targets up and hurls them straight out, hardest at the centre', () => {
    const at = new Vector3(10, 5, 10);
    const near = slamKnock(at, new Vector3(11, 5, 10), 1);
    const edge = slamKnock(at, new Vector3(16, 5, 10), 0.1);
    expect(near.x).toBeCloseTo(SLAM_KNOCK.out + SLAM_KNOCK.outBonus, 5);
    expect(near.z).toBeCloseTo(0, 5);
    expect(near.y).toBeCloseTo(SLAM_KNOCK.up + SLAM_KNOCK.upBonus, 5);
    expect(edge.x).toBeGreaterThan(SLAM_KNOCK.out);
    expect(edge.x).toBeLessThan(near.x);
    expect(edge.y).toBeGreaterThanOrEqual(SLAM_KNOCK.up);
    // Strong enough to send a body flying several voxels (NPC knock friction is 6 /s).
    expect(near.x / 6).toBeGreaterThan(4);
    // Dead centre: straight up, never NaN.
    const c = slamKnock(at, at.clone(), 1);
    expect(c.x).toBe(0);
    expect(c.z).toBe(0);
    expect(Number.isFinite(c.y) && c.y > 0).toBe(true);
  });

  it('the slam is wide and hits hard', () => {
    const slam = compileForm('qi_shockwave_slam')!;
    expect(slam.emit.radius).toBeGreaterThanOrEqual(6.5);
    expect(slam.emit.radius).toBeLessThanOrEqual(7.5);
    expect(slam.hit.damage).toBeGreaterThanOrEqual(55);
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

describe('dojo masters spar only by consent', () => {
  it('walking into the dojo never starts a fight', () => {
    expect(sparEngagement(true, false, true, true, 0, false)).toEqual({ engaged: false, sparring: false });
    expect(sparEngagement(true, false, false, true, 0, false).engaged).toBe(false);
  });

  it('striking a master starts the bout, which lasts while the player stays in the ring', () => {
    const struck = sparEngagement(true, false, true, true, 8, false);
    expect(struck).toEqual({ engaged: true, sparring: true });
    // The provocation timer ran out, but the player is still in the courtyard.
    expect(sparEngagement(true, false, true, true, 0, struck.sparring).engaged).toBe(true);
  });

  it('leaving the ring ends it; coming back does not restart it', () => {
    const left = sparEngagement(true, false, false, true, 0, true);
    expect(left).toEqual({ engaged: false, sparring: false });
    expect(sparEngagement(true, false, true, true, 0, left.sparring).engaged).toBe(false);
  });

  it('a master struck from outside answers only while provoked and nearby', () => {
    expect(sparEngagement(true, false, false, true, 3, true).engaged).toBe(true);
    expect(sparEngagement(true, false, false, false, 3, true).engaged).toBe(false);
  });

  it('a master stood down by Master Shen, or facing a fallen player, does nothing', () => {
    expect(sparEngagement(true, true, true, true, 8, true)).toEqual({ engaged: false, sparring: false });
    expect(sparEngagement(false, false, true, true, 8, true)).toEqual({ engaged: false, sparring: false });
  });
});
