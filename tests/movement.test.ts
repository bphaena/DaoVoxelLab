/**
 * Movement feel + safety tests — headless (node) simulation of the player controller on
 * small synthetic voxel worlds.
 */
import { describe, it, expect } from 'vitest';
import { Vector3 } from 'three';
import { VoxelWorld } from '../src/voxel/VoxelWorld';
import { BlockId } from '../src/voxel/blocks';
import { createTuning, type Tuning } from '../src/tuning';
import { PlayerState } from '../src/player/PlayerState';
import { boxFree, moveAndSlide, createMoveResult, DEFAULT_MOVE_OPTIONS, FLIGHT_CEILING } from '../src/player/Collision';
import {
  stepPlayer, createCommand, fireGrapple, setFlying, applyImpulse, unstuck, getMotion,
  dashJumpSpeed, GRAPPLE_RELEASE_DIST, GRAPPLE_SPEED_CAP_MULT, GRAPPLE_CHEST_HEIGHT, WALL_KICK_COOLDOWN,
  type MoveEventKind, type PlayerCommand, type PlayerHooks,
} from '../src/player/PlayerPhysics';

// ------------------------------------------------------------------------------ helpers

const FLOOR_TOP = 4; // feet height when standing on the synthetic floor

/** World with a solid stone floor filling y = 1..3 (walkable surface at y = 4). */
function flatWorld(sx = 64, sy = 32, sz = 64): VoxelWorld {
  const w = new VoxelWorld(sx, sy, sz);
  w.fill(0, 1, 0, sx - 1, FLOOR_TOP - 1, sz - 1, BlockId.Stone);
  return w;
}

function spawn(x: number, z: number, y = FLOOR_TOP, yaw = 0): PlayerState {
  const s = new PlayerState();
  s.position.set(x, y, z);
  s.yaw = yaw;
  return s;
}

/** Independent overlap check (does not use the controller's own helper). */
function insideSolid(w: VoxelWorld, s: PlayerState): boolean {
  const e = 1e-4, p = s.position;
  return w.boxIntersectsSolid(p.x - s.radius + e, p.y + e, p.z - s.radius + e, p.x + s.radius - e, p.y + s.height - e, p.z + s.radius - e);
}

function recorder(): { hooks: PlayerHooks; events: MoveEventKind[]; values: number[]; count(k: MoveEventKind): number } {
  const events: MoveEventKind[] = [];
  const values: number[] = [];
  return {
    events, values,
    hooks: { onEvent: (k, v) => { events.push(k); values.push(v); } },
    count: (k) => events.filter((e) => e === k).length,
  };
}

interface SimOpts { dt?: number; hooks?: PlayerHooks; each?: (t: number) => void | boolean }

/** Step for `seconds`; edge-triggered command flags are cleared after the first step. */
function sim(s: PlayerState, cmd: PlayerCommand, w: VoxelWorld, t: Tuning, seconds: number, o: SimOpts = {}): void {
  const dt = o.dt ?? 1 / 60;
  const n = Math.round(seconds / dt);
  for (let i = 0; i < n; i++) {
    stepPlayer(s, cmd, w, t, dt, o.hooks);
    cmd.jumpPressed = false;
    cmd.dashPressed = false;
    cmd.grapplePressed = false;
    cmd.flyTogglePressed = false;
    if (o.each && o.each((i + 1) * dt) === false) return;
  }
}

function settle(s: PlayerState, w: VoxelWorld, t: Tuning): void {
  sim(s, createCommand(), w, t, 0.2);
}

/** Deterministic PRNG (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function finiteState(s: PlayerState): boolean {
  const p = s.position, v = s.velocity;
  return [p.x, p.y, p.z, v.x, v.y, v.z, s.stamina, s.qi, s.yaw, s.pitch].every(Number.isFinite);
}

// ------------------------------------------------------------------------------ collision

describe('voxel AABB collision', () => {
  it('stands on a floor without sinking over thousands of mixed-dt steps', () => {
    const w = flatWorld();
    const t = createTuning();
    const s = spawn(32.37, 31.61);
    const cmd = createCommand();
    const rand = rng(7);
    const dts = [1 / 240, 1 / 144, 1 / 60, 1 / 30, 1 / 20];
    for (let i = 0; i < 4000; i++) {
      cmd.moveX = i % 400 < 200 ? 1 : -1;
      cmd.moveY = i % 250 < 125 ? 1 : -1;
      stepPlayer(s, cmd, w, t, dts[Math.floor(rand() * dts.length)]);
      expect(s.position.y).toBe(FLOOR_TOP);
      expect(s.onGround).toBe(true);
    }
    expect(s.mode).toBe('ground');
    expect(finiteState(s)).toBe(true);
  });

  it('survives a 60 u/s downward slam at dt = 1/20 without tunnelling', () => {
    const w = flatWorld();
    const t = createTuning();
    for (const dt of [1 / 20, 1 / 30, 1 / 240]) {
      const s = spawn(20.5, 20.5, 24);
      s.velocity.set(3, -60, -2);
      const cmd = createCommand();
      let minY = Infinity;
      sim(s, cmd, w, t, 2, { dt, each: () => { minY = Math.min(minY, s.position.y); expect(insideSolid(w, s)).toBe(false); } });
      expect(minY).toBe(FLOOR_TOP);
      expect(s.position.y).toBe(FLOOR_TOP);
      expect(s.onGround).toBe(true);
    }
    // Even a thin 1-voxel floating slab stops the slam.
    const slab = new VoxelWorld(32, 64, 32);
    slab.fill(0, 30, 0, 31, 30, 31, BlockId.Stone);
    const s2 = spawn(16, 16, 50);
    s2.velocity.set(0, -60, 0);
    sim(s2, createCommand(), slab, t, 1.5, { dt: 1 / 20 });
    expect(s2.position.y).toBe(31);
  });

  it('never penetrates a wall when walking or dashing into it', () => {
    const w = flatWorld();
    // wall across the path: z = 20..21, full width, tall
    w.fill(0, FLOOR_TOP, 20, 63, 20, 21, BlockId.Plaster);
    const t = createTuning();
    for (const dt of [1 / 240, 1 / 60, 1 / 20]) {
      const s = spawn(32.2, 30); // yaw 0 looks toward -Z, straight at the wall
      const cmd = createCommand();
      cmd.moveY = 1;
      sim(s, cmd, w, t, 2, { dt, each: () => { expect(insideSolid(w, s)).toBe(false); } });
      expect(s.position.z).toBeGreaterThanOrEqual(22 + s.radius);
      expect(s.position.z).toBeLessThan(22 + s.radius + 0.01);
      // now dash straight into it, repeatedly, plus diagonal dashes
      for (let k = 0; k < 6; k++) {
        s.stamina = 3;
        cmd.dashPressed = true;
        cmd.moveX = k % 3 === 0 ? 0 : k % 3 === 1 ? 1 : -1;
        sim(s, cmd, w, t, 0.5, { dt, each: () => { expect(insideSolid(w, s)).toBe(false); expect(s.position.z).toBeGreaterThanOrEqual(22 + s.radius); } });
      }
      // dash from a distance so we hit the wall at full dash speed
      s.position.set(40, FLOOR_TOP, 26);
      s.velocity.set(0, 0, 0);
      cmd.moveX = 0;
      s.stamina = 3;
      cmd.dashPressed = true;
      sim(s, cmd, w, t, 0.6, { dt, each: () => { expect(insideSolid(w, s)).toBe(false); expect(s.position.z).toBeGreaterThanOrEqual(22 + s.radius); } });
    }
  });

  it('auto-steps up a 1-block stair but not a 2-block wall', () => {
    const t = createTuning();
    // staircase rising toward -Z: each step 1 high, 2 deep
    const w = flatWorld();
    for (let i = 0; i < 5; i++) w.fill(28, FLOOR_TOP, 28 - i * 2 - 1, 36, FLOOR_TOP + i, 28 - i * 2, BlockId.Cobble);
    w.fill(28, FLOOR_TOP, 6, 36, FLOOR_TOP + 4, 18, BlockId.Cobble); // plateau at the top
    const s = spawn(32, 34);
    const cmd = createCommand();
    cmd.moveY = 1;
    let maxFall = 0;
    let prevY = s.position.y;
    sim(s, cmd, w, t, 1.6, { each: () => { maxFall = Math.max(maxFall, prevY - s.position.y); prevY = s.position.y; expect(insideSolid(w, s)).toBe(false); } });
    expect(s.position.y).toBe(FLOOR_TOP + 5);
    expect(s.onGround).toBe(true);
    expect(maxFall).toBe(0); // climbing never dropped
    // ...and walking back down stays glued to the steps (no airborne hops)
    cmd.moveY = -1;
    let airSteps = 0;
    sim(s, cmd, w, t, 1.6, { each: () => { if (!s.onGround) airSteps++; } });
    expect(s.position.y).toBe(FLOOR_TOP);
    expect(airSteps).toBe(0);

    // 2-block wall: blocked
    const w2 = flatWorld();
    w2.fill(0, FLOOR_TOP, 20, 63, FLOOR_TOP + 1, 21, BlockId.Cobble);
    const s2 = spawn(32, 26);
    const cmd2 = createCommand();
    cmd2.moveY = 1;
    sim(s2, cmd2, w2, t, 2, { each: () => { expect(insideSolid(w2, s2)).toBe(false); } });
    expect(s2.position.y).toBe(FLOOR_TOP);
    expect(s2.position.z).toBeGreaterThanOrEqual(22 + s2.radius);

    // 1-block step with a low ceiling above it (no headroom): blocked too
    const w3 = flatWorld();
    w3.fill(0, FLOOR_TOP, 20, 63, FLOOR_TOP, 21, BlockId.Cobble);
    w3.fill(0, FLOOR_TOP + 2, 18, 63, FLOOR_TOP + 2, 24, BlockId.Cobble);
    const s3 = spawn(32, 26);
    sim(s3, cmd2, w3, t, 2, { each: () => { expect(insideSolid(w3, s3)).toBe(false); } });
    expect(s3.position.y).toBe(FLOOR_TOP);
  });

  it('clamps to world bounds and the flight ceiling, and bonks ceilings', () => {
    const w = flatWorld(32, 32, 32);
    const pos = new Vector3(16, FLOOR_TOP, 16), vel = new Vector3(-200, 0, 150);
    const res = createMoveResult();
    for (let i = 0; i < 60; i++) moveAndSlide(w, pos, vel.set(-200, 300, 150), 1 / 20, 0.3, 1.8, DEFAULT_MOVE_OPTIONS, res);
    expect(pos.x).toBeGreaterThanOrEqual(0.3);
    expect(pos.z).toBeLessThanOrEqual(32 - 0.3);
    expect(pos.y + 1.8).toBeLessThanOrEqual(FLIGHT_CEILING + 1e-9);

    w.fill(0, 10, 0, 31, 10, 31, BlockId.Stone); // ceiling slab
    const p2 = new Vector3(10, FLOOR_TOP, 10), v2 = new Vector3(0, 40, 0);
    let bonked = false;
    for (let i = 0; i < 4; i++) {
      moveAndSlide(w, p2, v2, 1 / 20, 0.3, 1.8, DEFAULT_MOVE_OPTIONS, res);
      bonked = bonked || res.hitCeiling;
    }
    expect(bonked).toBe(true);
    expect(v2.y).toBe(0);
    expect(p2.y + 1.8).toBeLessThanOrEqual(10);
    expect(boxFree(w, p2.x, p2.y, p2.z, 0.3, 1.8)).toBe(true);
  });

  it('unstuck() pops the player out of solid voxels', () => {
    const w = flatWorld();
    const s = spawn(30.5, 30.5);
    w.fill(29, FLOOR_TOP, 29, 31, FLOOR_TOP + 1, 31, BlockId.Plaster); // wall rebuilt on top of us
    expect(insideSolid(w, s)).toBe(true);
    expect(unstuck(s, w)).toBe(true);
    expect(insideSolid(w, s)).toBe(false);
    expect(s.position.y).toBe(FLOOR_TOP + 2);
  });
});

// ------------------------------------------------------------------------------ run / jump

describe('run, jump, double jump', () => {
  it('accelerates crisply to run speed and stops quickly', () => {
    const w = flatWorld();
    const t = createTuning();
    const s = spawn(32, 40);
    const cmd = createCommand();
    cmd.moveY = 1;
    sim(s, cmd, w, t, 0.25);
    expect(s.horizontalSpeed()).toBeCloseTo(t.runSpeed, 3);
    expect(s.velocity.z).toBeLessThan(0); // yaw 0 = -Z
    sim(s, cmd, w, t, 1);
    expect(s.horizontalSpeed()).toBeCloseTo(t.runSpeed, 3);
    cmd.moveY = 0;
    sim(s, cmd, w, t, 0.25);
    expect(s.horizontalSpeed()).toBe(0);
  });

  it('jumps to the expected height, with coyote time and jump buffering', () => {
    const w = flatWorld();
    const t = createTuning();
    const s = spawn(32, 40);
    settle(s, w, t);
    const rec = recorder();
    const cmd = createCommand();
    cmd.jumpPressed = true;
    cmd.jumpHeld = true;
    let maxY = 0;
    sim(s, cmd, w, t, 1.2, { hooks: rec.hooks, each: () => { maxY = Math.max(maxY, s.position.y); } });
    const expected = (t.jumpVelocity * t.jumpVelocity) / (2 * t.gravity);
    expect(maxY - FLOOR_TOP).toBeGreaterThan(expected * 0.93);
    expect(maxY - FLOOR_TOP).toBeLessThan(expected * 1.05);
    expect(rec.count('jump')).toBe(1);
    expect(rec.count('land')).toBe(1);
    expect(s.onGround).toBe(true);

    // early release = lower jump
    const s2 = spawn(32, 40);
    settle(s2, w, t);
    const cmd2 = createCommand();
    cmd2.jumpPressed = true;
    let maxY2 = 0;
    sim(s2, cmd2, w, t, 1.2, { each: () => { maxY2 = Math.max(maxY2, s2.position.y); } });
    expect(maxY2).toBeLessThan(maxY - 0.4);
    expect(maxY2 - FLOOR_TOP).toBeGreaterThan(0.8);

    // coyote: walk off a ledge, jump 0.06 s later
    const w3 = flatWorld();
    w3.fill(0, FLOOR_TOP, 30, 63, FLOOR_TOP + 5, 63, BlockId.Stone); // raised plateau, edge at z = 30
    const s3 = spawn(32, 30.9, FLOOR_TOP + 6);
    settle(s3, w3, t);
    const cmd3 = createCommand();
    cmd3.moveY = 1;
    const rec3 = recorder();
    sim(s3, cmd3, w3, t, 1, { hooks: rec3.hooks, each: () => (s3.onGround ? undefined : false) });
    expect(s3.onGround).toBe(false);
    sim(s3, cmd3, w3, t, 0.05, { hooks: rec3.hooks });
    cmd3.jumpPressed = true;
    cmd3.jumpHeld = true;
    sim(s3, cmd3, w3, t, 0.05, { hooks: rec3.hooks });
    expect(rec3.count('jump')).toBe(1);
    expect(rec3.count('doubleJump')).toBe(0);
    expect(s3.airJumpsUsed).toBe(0);

    // buffer: press just before landing -> jumps on touchdown
    const s4 = spawn(10, 10, FLOOR_TOP + 0.5);
    const cmd4 = createCommand();
    s4.airJumpsUsed = 1; // no air jump available
    const rec4 = recorder();
    sim(s4, cmd4, w, t, 0.12, { hooks: rec4.hooks });
    expect(s4.onGround).toBe(false);
    cmd4.jumpPressed = true;
    cmd4.jumpHeld = true;
    sim(s4, cmd4, w, t, 0.2, { hooks: rec4.hooks });
    expect(rec4.count('jump')).toBe(1);
  });

  it('double jump works exactly once per airtime', () => {
    const w = flatWorld();
    const t = createTuning();
    const s = spawn(32, 40);
    settle(s, w, t);
    const rec = recorder();
    const cmd = createCommand();
    cmd.jumpHeld = true;
    cmd.jumpPressed = true;
    sim(s, cmd, w, t, 0.3, { hooks: rec.hooks });
    cmd.jumpPressed = true;
    sim(s, cmd, w, t, 0.02, { hooks: rec.hooks });
    expect(rec.count('doubleJump')).toBe(1);
    expect(s.velocity.y).toBeGreaterThan(t.doubleJumpVelocity - 1.5);
    expect(s.airJumpsUsed).toBe(1);
    // further presses do nothing while airborne
    for (let i = 0; i < 4; i++) {
      const before = s.velocity.y;
      sim(s, cmd, w, t, 0.15, { hooks: rec.hooks });
      cmd.jumpPressed = true;
      stepPlayer(s, cmd, w, t, 1 / 60, rec.hooks);
      cmd.jumpPressed = false;
      if (!s.onGround) expect(s.velocity.y).toBeLessThan(before);
      if (s.onGround) break;
    }
    expect(rec.count('doubleJump')).toBe(1);
    // after landing the air jump is back
    sim(s, cmd, w, t, 1.5, { hooks: rec.hooks });
    expect(s.onGround).toBe(true);
    expect(s.airJumpsUsed).toBe(0);
    cmd.jumpPressed = true;
    sim(s, cmd, w, t, 0.3, { hooks: rec.hooks });
    cmd.jumpPressed = true;
    sim(s, cmd, w, t, 0.05, { hooks: rec.hooks });
    expect(rec.count('doubleJump')).toBe(2);
  });

  it('applyImpulse (rocket jump) lifts a grounded player and momentum carries', () => {
    const w = flatWorld(128, 64, 64);
    const t = createTuning();
    const s = spawn(20, 32);
    settle(s, w, t);
    applyImpulse(s, new Vector3(18, 20, 0));
    expect(s.onGround).toBe(false);
    let maxY = 0;
    const cmd = createCommand();
    sim(s, cmd, w, t, 0.5, { each: () => { maxY = Math.max(maxY, s.position.y); } });
    expect(maxY - FLOOR_TOP).toBeGreaterThan(4);
    // horizontal momentum above run speed is only gently decayed in the air
    expect(s.horizontalSpeed()).toBeGreaterThan(15);
  });
});

// ------------------------------------------------------------------------------ stamina + dash

describe('stamina pips and dash', () => {
  it('a dash costs exactly one pip, is refused at zero, regens after the delay and caps', () => {
    const w = flatWorld(128, 32, 128);
    const t = createTuning();
    const s = spawn(64, 100);
    settle(s, w, t);
    expect(s.stamina).toBe(t.staminaPips);
    const rec = recorder();
    const cmd = createCommand();

    cmd.dashPressed = true;
    stepPlayer(s, cmd, w, t, 1 / 60, rec.hooks);
    cmd.dashPressed = false;
    expect(s.stamina).toBe(t.staminaPips - 1);
    expect(s.mode).toBe('dash');
    expect(s.dashTimer).toBeGreaterThan(0);
    expect(s.horizontalSpeed()).toBeCloseTo(t.dashImpulse, 5);
    expect(rec.count('dash')).toBe(1);

    // no regen during the delay
    sim(s, cmd, w, t, t.staminaRegenDelay - 0.05, { hooks: rec.hooks });
    expect(s.stamina).toBe(t.staminaPips - 1);
    // regen rate after the delay
    sim(s, cmd, w, t, 0.05 + 1, { hooks: rec.hooks });
    expect(s.stamina).toBeCloseTo(t.staminaPips - 1 + t.staminaRegen * 1, 1);

    // burn everything
    s.stamina = t.staminaPips;
    for (let i = 0; i < t.staminaPips; i++) {
      cmd.dashPressed = true;
      sim(s, cmd, w, t, 0.3, { hooks: rec.hooks });
    }
    expect(rec.count('dash')).toBe(1 + t.staminaPips);
    expect(s.stamina).toBeLessThan(1);
    s.stamina = 0;
    s.staminaRegenCooldown = 1;
    const dashesBefore = rec.count('dash');
    cmd.dashPressed = true;
    stepPlayer(s, cmd, w, t, 1 / 60, rec.hooks);
    cmd.dashPressed = false;
    expect(rec.count('dash')).toBe(dashesBefore);
    expect(rec.count('dashRefused')).toBe(1);
    expect(s.mode).not.toBe('dash');
    expect(s.stamina).toBe(0);

    // partial pip (0.99) is still refused
    s.stamina = 0.99;
    cmd.dashPressed = true;
    stepPlayer(s, cmd, w, t, 1 / 60, rec.hooks);
    cmd.dashPressed = false;
    expect(rec.count('dashRefused')).toBe(2);

    // caps at the pip count
    sim(s, cmd, w, t, 12, { hooks: rec.hooks });
    expect(s.stamina).toBe(t.staminaPips);
    // live-tuned pip count clamps
    t.staminaPips = 4;
    sim(s, cmd, w, t, 3, { hooks: rec.hooks });
    expect(s.stamina).toBe(4);
    t.staminaPips = 3;
    stepPlayer(s, cmd, w, t, 1 / 60, rec.hooks);
    expect(s.stamina).toBe(3);
  });

  it('dashes along the held direction relative to camera yaw, with gravity suspended', () => {
    const w = flatWorld(128, 64, 128);
    const t = createTuning();
    const s = spawn(64, 64, 20, Math.PI / 2); // yaw +90deg: forward = -X, right = -Z
    const cmd = createCommand();
    cmd.moveX = 1; // strafe right => -Z
    cmd.dashPressed = true;
    const y0 = s.position.y;
    stepPlayer(s, cmd, w, t, 1 / 240);
    const yAfterFirst = s.position.y;
    sim(s, cmd, w, t, t.dashDuration - 0.03, { dt: 1 / 240 });
    expect(s.mode).toBe('dash');
    expect(s.position.y).toBe(yAfterFirst); // no gravity while dashing
    expect(y0 - yAfterFirst).toBeLessThan(0.01);
    expect(s.dashDirection.z).toBeCloseTo(-1, 5);
    expect(s.velocity.z).toBeCloseTo(-t.dashImpulse, 3);
    sim(s, cmd, w, t, 0.1, { dt: 1 / 240 });
    expect(s.mode).toBe('air');
    // ends carrying run-speed-plus momentum (not the full burst, not zero)
    expect(s.horizontalSpeed()).toBeGreaterThan(t.runSpeed);
    expect(s.horizontalSpeed()).toBeLessThan(t.dashImpulse * 0.8);
  });

  it('dash-jump carries far more speed and distance than a plain run-jump', () => {
    const t = createTuning();
    const measure = (dash: boolean, dt: number) => {
      const w = flatWorld(32, 32, 256);
      const s = spawn(16, 240);
      const cmd = createCommand();
      cmd.moveY = 1;
      cmd.jumpHeld = true;
      const rec = recorder();
      sim(s, cmd, w, t, 0.5, { dt, hooks: rec.hooks }); // reach run speed
      if (dash) {
        cmd.dashPressed = true;
        sim(s, cmd, w, t, 0.1, { dt, hooks: rec.hooks });
      }
      const z0 = s.position.z;
      cmd.jumpPressed = true;
      stepPlayer(s, cmd, w, t, dt, rec.hooks);
      cmd.jumpPressed = false;
      const launchSpeed = s.horizontalSpeed();
      sim(s, cmd, w, t, 3, { dt, hooks: rec.hooks, each: () => (s.onGround ? false : undefined) });
      return { launchSpeed, dist: z0 - s.position.z, rec };
    };
    for (const dt of [1 / 60, 1 / 20, 1 / 144]) {
      const plain = measure(false, dt);
      const dj = measure(true, dt);
      expect(plain.rec.count('jump')).toBe(1);
      expect(dj.rec.count('dashJump')).toBe(1);
      expect(dj.rec.count('jump')).toBe(0);
      expect(plain.launchSpeed).toBeCloseTo(t.runSpeed, 1);
      expect(Math.abs(dj.launchSpeed - dashJumpSpeed(t))).toBeLessThan(0.4);
      expect(dj.launchSpeed).toBeGreaterThan(plain.launchSpeed * 1.8);
      expect(dj.dist).toBeGreaterThan(plain.dist * 1.6);
      expect(dj.dist).toBeGreaterThan(14); // clears 12+ block rooftop gaps
    }
    // jumping within the window just AFTER the dash also counts
    const w = flatWorld(32, 32, 256);
    const s = spawn(16, 240);
    const cmd = createCommand();
    cmd.moveY = 1;
    const rec = recorder();
    cmd.dashPressed = true;
    sim(s, cmd, w, t, t.dashDuration + 0.1, { hooks: rec.hooks });
    expect(s.dashTimer).toBe(0);
    cmd.jumpPressed = true;
    stepPlayer(s, cmd, w, t, 1 / 60, rec.hooks);
    expect(rec.count('dashJump')).toBe(1);
    // ...but not long after
    const s2 = spawn(16, 240);
    const rec2 = recorder();
    cmd.dashPressed = true;
    cmd.jumpPressed = false;
    sim(s2, cmd, w, t, t.dashDuration + t.dashJumpWindow + 0.15, { hooks: rec2.hooks });
    cmd.jumpPressed = true;
    stepPlayer(s2, cmd, w, t, 1 / 60, rec2.hooks);
    expect(rec2.count('dashJump')).toBe(0);
    expect(rec2.count('jump')).toBe(1);
  });
});

// ------------------------------------------------------------------------------ wall-run

describe('light wall-run', () => {
  /** Long tall wall occupying x = 30 (faces at x = 30 and x = 31), z = 6..58. */
  function wallWorld(): VoxelWorld {
    const w = flatWorld();
    w.fill(30, FLOOR_TOP, 6, 30, 24, 58, BlockId.Plaster);
    return w;
  }
  const gapTo = (s: PlayerState) => 30 - (s.position.x + s.radius);

  /** Run along -Z next to the wall (wall on the right), jump, then press Space mid-air. */
  function startRun(w: VoxelWorld, t: Tuning, x: number, rec = recorder(), moveY = 1) {
    const s = spawn(x, 54);
    const cmd = createCommand();
    cmd.moveY = moveY;
    cmd.jumpHeld = true;
    sim(s, cmd, w, t, 0.3, { hooks: rec.hooks });
    cmd.jumpPressed = true;
    sim(s, cmd, w, t, 0.3, { hooks: rec.hooks });
    cmd.jumpPressed = true;
    stepPlayer(s, cmd, w, t, 1 / 60, rec.hooks);
    cmd.jumpPressed = false;
    return { s, cmd, rec };
  }

  it('starts only near a wall while moving', () => {
    const t = createTuning();
    const w = wallWorld();
    // near the wall and moving -> wall-run instead of the double jump
    const a = startRun(w, t, 29.5);
    expect(a.rec.count('wallRun')).toBe(1);
    expect(a.rec.count('doubleJump')).toBe(0);
    expect(a.s.mode).toBe('wallrun');
    expect(a.s.wallRunTimer).toBeGreaterThan(0);
    expect(a.s.wallNormal.x).toBe(-1);
    expect(a.s.wallNormal.z).toBe(0);
    expect(a.s.wallSide).toBe(1); // wall on the right when running -Z past a +X wall
    expect(a.s.airJumpsUsed).toBe(0);

    // far from the wall -> double jump
    const b = startRun(w, t, 27);
    expect(b.rec.count('wallRun')).toBe(0);
    expect(b.rec.count('doubleJump')).toBe(1);
    expect(b.s.mode).toBe('air');

    // next to the wall but not moving -> double jump
    const c = startRun(w, t, 29.6, recorder(), 0);
    expect(c.rec.count('wallRun')).toBe(0);
    expect(c.rec.count('doubleJump')).toBe(1);

    // a wall that is only 1 block tall does not count
    const low = flatWorld();
    low.fill(30, FLOOR_TOP, 6, 30, FLOOR_TOP + 1, 58, BlockId.Plaster);
    const d = startRun(low, t, 29.5);
    // (after the jump the feet are above the 2-high wall's second block)
    expect(d.rec.count('wallRun')).toBe(0);
  });

  it('glides along the wall for at most wallRunDuration, staying close, then just falls', () => {
    const t = createTuning();
    for (const dt of [1 / 60, 1 / 20, 1 / 240]) {
      const w = wallWorld();
      const { s, cmd, rec } = startRun(w, t, 29.5);
      expect(s.mode).toBe('wallrun');
      const y0 = s.position.y;
      let time = 0, maxGap = 0, maxY = -Infinity, minTanSpeed = Infinity;
      sim(s, cmd, w, t, 3, {
        dt, hooks: rec.hooks,
        each: () => {
          if (s.mode !== 'wallrun') return false;
          time += dt;
          maxGap = Math.max(maxGap, gapTo(s));
          maxY = Math.max(maxY, s.position.y);
          minTanSpeed = Math.min(minTanSpeed, -s.velocity.z);
          expect(insideSolid(w, s)).toBe(false);
          return undefined;
        },
      });
      expect(time).toBeGreaterThan(t.wallRunDuration * 0.8);
      expect(time).toBeLessThanOrEqual(t.wallRunDuration + dt + 1e-6);
      expect(maxGap).toBeLessThan(0.5);
      expect(maxY - y0).toBeGreaterThan(0.3); // slight upward arc
      expect(maxY - y0).toBeLessThan(3);
      expect(minTanSpeed).toBeGreaterThanOrEqual(t.wallRunSpeed - 1e-6);
      expect(s.mode).toBe('air'); // not sticky
      expect(s.wallSide).toBe(0);
      expect(rec.count('wallRunEnd')).toBe(1);
      // cannot instantly re-glue to the same wall
      cmd.jumpPressed = true;
      stepPlayer(s, cmd, w, t, dt, rec.hooks);
      expect(rec.count('wallRun')).toBe(1);
    }
  });

  it('ends when the wall ends or the player steers away', () => {
    const t = createTuning();
    const w = flatWorld();
    w.fill(30, FLOOR_TOP, 44, 30, 24, 58, BlockId.Plaster); // short wall: ends at z = 44
    const { s, cmd, rec } = startRun(w, t, 29.5);
    expect(s.mode).toBe('wallrun');
    let endZ = 0;
    sim(s, cmd, w, t, 2, { hooks: rec.hooks, each: () => { if (s.mode !== 'wallrun') { endZ = s.position.z; return false; } return undefined; } });
    expect(endZ).toBeLessThan(44.5);
    expect(endZ).toBeGreaterThan(42.5);

    const w2 = wallWorld();
    const r2 = startRun(w2, t, 29.5);
    r2.cmd.moveY = 0;
    r2.cmd.moveX = -1; // steer away from the wall
    sim(r2.s, r2.cmd, w2, t, 0.1, { hooks: r2.rec.hooks });
    expect(r2.s.mode).toBe('air');
  });

  it('wall-kick launches along the wall normal, restores the air jump and chains to the opposite wall', () => {
    const t = createTuning();
    const w = wallWorld();
    w.fill(25, FLOOR_TOP, 6, 25, 24, 58, BlockId.Plaster); // opposite wall: corridor x in [26, 30)
    const { s, cmd, rec } = startRun(w, t, 29.5);
    expect(s.mode).toBe('wallrun');
    s.airJumpsUsed = 1; // pretend the air jump was spent earlier
    sim(s, cmd, w, t, 0.3, { hooks: rec.hooks });
    const tanBefore = -s.velocity.z;
    cmd.jumpPressed = true;
    stepPlayer(s, cmd, w, t, 1 / 240, rec.hooks);
    cmd.jumpPressed = false;
    expect(rec.count('wallKick')).toBe(1);
    expect(s.mode).toBe('air');
    // pushed away from the wall (normal = -X)
    expect(-s.velocity.x).toBeGreaterThan(t.wallKickForce * 0.9);
    expect(-s.velocity.z).toBeGreaterThan(tanBefore * 0.9); // keeps tangent speed
    expect(s.velocity.y).toBeGreaterThan(t.jumpVelocity * 0.9);
    expect(s.airJumpsUsed).toBe(0);
    expect(s.wallRunCooldown).toBeGreaterThan(WALL_KICK_COOLDOWN - 0.02);
    // fly across the corridor and chain onto the opposite wall while the cooldown is still running
    let chained = false;
    sim(s, cmd, w, t, 0.6, {
      hooks: rec.hooks,
      each: () => {
        if (s.position.x - s.radius - 26 < 0.4) {
          cmd.jumpPressed = true;
          stepPlayer(s, cmd, w, t, 1 / 60, rec.hooks);
          cmd.jumpPressed = false;
          chained = s.mode === 'wallrun';
          return false;
        }
        return undefined;
      },
    });
    expect(chained).toBe(true);
    expect(s.wallNormal.x).toBe(1);
    expect(s.wallSide).toBe(-1);
    expect(rec.count('wallRun')).toBe(2);
    expect(rec.count('doubleJump')).toBe(0);
  });
});

// ------------------------------------------------------------------------------ grapple

describe('qi grapple', () => {
  /** Tower whose near face is at x = 40 (occupies x = 40..45), z = 28..36, up to y = 28. */
  function towerWorld(): VoxelWorld {
    const w = flatWorld(96, 48, 64);
    w.fill(40, FLOOR_TOP, 28, 45, 28, 36, BlockId.Plaster);
    return w;
  }
  const chest = (s: PlayerState) => new Vector3(s.position.x, s.position.y + GRAPPLE_CHEST_HEIGHT, s.position.z);
  function aimAt(s: PlayerState, target: Vector3): { origin: Vector3; dir: Vector3 } {
    const origin = s.eyePosition();
    return { origin, dir: target.clone().sub(origin).normalize() };
  }

  it('latches only within grappleRange', () => {
    const t = createTuning();
    t.grappleRange = 20;
    const w = towerWorld();
    const far = spawn(10, 32);
    settle(far, w, t);
    const target = new Vector3(40, 20, 32.5);
    let aim = aimAt(far, target);
    const rec = recorder();
    expect(fireGrapple(far, w, t, aim.origin, aim.dir, rec.hooks)).toBe(false);
    expect(far.grappleActive).toBe(false);
    expect(rec.count('grappleMiss')).toBe(1);

    const near = spawn(26, 32);
    settle(near, w, t);
    aim = aimAt(near, new Vector3(40, 12, 32.5));
    expect(fireGrapple(near, w, t, aim.origin, aim.dir, rec.hooks)).toBe(true);
    expect(near.grappleActive).toBe(true);
    expect(near.mode).toBe('grapple');
    expect(near.grappleAnchor.x).toBeCloseTo(40, 5);
    expect(near.grappleAnchor.distanceTo(chest(near))).toBeLessThanOrEqual(20);
    expect(rec.count('grapple')).toBe(1);

    // aiming at empty sky never latches
    const sky = spawn(26, 20);
    expect(fireGrapple(sky, w, t, sky.eyePosition(), new Vector3(0, 1, 0), rec.hooks)).toBe(false);
    // the E key path (cmd.grapplePressed) uses the look direction
    const viaKey = spawn(26, 32, FLOOR_TOP, -Math.PI / 2); // look +X
    viaKey.pitch = 0.5;
    const cmd = createCommand();
    cmd.grapplePressed = true;
    stepPlayer(viaKey, cmd, w, t, 1 / 60, rec.hooks);
    expect(viaKey.grappleActive).toBe(true);
    // pressing E again releases
    cmd.grapplePressed = true;
    stepPlayer(viaKey, cmd, w, t, 1 / 60, rec.hooks);
    expect(viaKey.grappleActive).toBe(false);
  });

  it('reels in: distance shrinks, speed stays bounded, auto-releases near the anchor', () => {
    const t = createTuning();
    for (const dt of [1 / 60, 1 / 20, 1 / 240]) {
      const w = towerWorld();
      const s = spawn(8, 32);
      settle(s, w, t);
      const aim = aimAt(s, new Vector3(40, 26, 32.5));
      const rec = recorder();
      expect(fireGrapple(s, w, t, aim.origin, aim.dir, rec.hooks)).toBe(true);
      const anchor = s.grappleAnchor.clone();
      const cmd = createCommand();
      let prev = anchor.distanceTo(chest(s));
      const startDist = prev;
      let maxSpeed = 0, increases = 0, releaseDist = -1, time = 0;
      sim(s, cmd, w, t, 5, {
        dt, hooks: rec.hooks,
        each: (tt) => {
          const d = anchor.distanceTo(chest(s));
          if (!s.grappleActive) { releaseDist = d; time = tt; return false; }
          if (d > prev + 0.02) increases++;
          prev = d;
          maxSpeed = Math.max(maxSpeed, s.velocity.length());
          expect(insideSolid(w, s)).toBe(false);
          return undefined;
        },
      });
      expect(startDist).toBeGreaterThan(30);
      expect(increases).toBe(0); // monotonic reel
      expect(maxSpeed).toBeLessThanOrEqual(t.grapplePullSpeed * GRAPPLE_SPEED_CAP_MULT + 1e-6);
      expect(maxSpeed).toBeGreaterThan(t.grapplePullSpeed * 0.9); // actually reaches reel speed
      expect(releaseDist).toBeGreaterThan(0);
      expect(releaseDist).toBeLessThan(GRAPPLE_RELEASE_DIST + 0.2 + maxSpeed * dt);
      expect(time).toBeLessThan(2.5); // juicy, not sluggish
      expect(rec.count('grappleArrive')).toBe(1);
      expect(s.mode).not.toBe('grapple');
      expect(s.velocity.y).toBeGreaterThan(0); // mantle pop
      expect(s.airJumpsUsed).toBe(0);
    }
  });

  it('mantles onto the roof edge when hooked just below it', () => {
    const t = createTuning();
    const w = towerWorld();
    const s = spawn(14, 32);
    settle(s, w, t);
    const aim = aimAt(s, new Vector3(40, 28.4, 32.5)); // top block of the wall face (roof at y = 29)
    expect(fireGrapple(s, w, t, aim.origin, aim.dir)).toBe(true);
    const cmd = createCommand();
    sim(s, cmd, w, t, 4, { each: () => { expect(insideSolid(w, s)).toBe(false); return s.onGround && !s.grappleActive && s.position.y > 20 ? false : undefined; } });
    expect(s.position.y).toBe(29);
    expect(s.position.x).toBeGreaterThan(40);
    expect(s.onGround).toBe(true);
  });

  it('jump-cancel keeps velocity, adds a big upward boost and restores the air jump', () => {
    const t = createTuning();
    const w = towerWorld();
    const s = spawn(8, 32);
    settle(s, w, t);
    const aim = aimAt(s, new Vector3(40, 26, 32.5));
    const rec = recorder();
    expect(fireGrapple(s, w, t, aim.origin, aim.dir, rec.hooks)).toBe(true);
    const cmd = createCommand();
    sim(s, cmd, w, t, 0.45, { hooks: rec.hooks });
    expect(s.grappleActive).toBe(true);
    s.airJumpsUsed = 1;
    const before = s.velocity.clone();
    cmd.jumpPressed = true;
    stepPlayer(s, cmd, w, t, 1 / 240, rec.hooks);
    expect(s.grappleActive).toBe(false);
    expect(rec.count('grappleJump')).toBe(1);
    expect(s.velocity.y).toBeGreaterThan(before.y + t.grappleJumpBoost * 0.9);
    expect(s.velocity.x).toBeGreaterThan(before.x * 0.97); // horizontal momentum kept
    expect(s.airJumpsUsed).toBe(0);
    expect(s.mode).toBe('air');
    // short re-fire cooldown
    expect(fireGrapple(s, w, t, aim.origin, aim.dir, rec.hooks)).toBe(false);
  });

  it('lets go if the anchor voxel is destroyed', () => {
    const t = createTuning();
    const w = towerWorld();
    const s = spawn(8, 32);
    settle(s, w, t);
    const aim = aimAt(s, new Vector3(40, 20, 32.5));
    expect(fireGrapple(s, w, t, aim.origin, aim.dir)).toBe(true);
    const cmd = createCommand();
    sim(s, cmd, w, t, 0.2);
    w.carveSphere(s.grappleAnchor.x + 0.5, s.grappleAnchor.y, s.grappleAnchor.z, 3);
    sim(s, cmd, w, t, 0.05);
    expect(s.grappleActive).toBe(false);
  });
});

// ------------------------------------------------------------------------------ flying sword

describe('flying sword', () => {
  it('has no gravity, hovers, and steers toward flySpeed / boosted speed while draining qi', () => {
    const t = createTuning();
    const w = flatWorld(256, 64, 32);
    const s = spawn(6, 16, 20, -Math.PI / 2); // look +X
    const rec = recorder();
    const cmd = createCommand();
    cmd.flyTogglePressed = true;
    stepPlayer(s, cmd, w, t, 1 / 60, rec.hooks);
    cmd.flyTogglePressed = false;
    expect(s.flying).toBe(true);
    expect(s.mode).toBe('flying');
    expect(rec.count('flyOn')).toBe(1);

    // hover: no gravity
    const y0 = s.position.y;
    sim(s, cmd, w, t, 2, { hooks: rec.hooks, each: () => { expect(Math.abs(s.position.y - y0)).toBeLessThan(0.5); } });
    expect(s.velocity.length()).toBeLessThan(0.5);

    // cruise converges to flySpeed along the look direction
    cmd.moveY = 1;
    sim(s, cmd, w, t, 1.6, { hooks: rec.hooks });
    expect(s.velocity.length()).toBeGreaterThan(t.flySpeed * 0.985);
    expect(s.velocity.length()).toBeLessThanOrEqual(t.flySpeed + 1e-6);
    expect(s.velocity.x).toBeGreaterThan(t.flySpeed * 0.98);
    expect(Math.abs(s.position.y - y0)).toBeLessThan(0.6);
    expect(s.qi).toBe(s.maxQi);

    // qi boost
    cmd.boostHeld = true;
    sim(s, cmd, w, t, 1.6, { hooks: rec.hooks });
    expect(s.flyBoosting).toBe(true);
    expect(rec.count('boostOn')).toBe(1);
    expect(s.velocity.length()).toBeGreaterThan(t.flySpeed * t.flyBoostMult * 0.985);
    expect(s.velocity.length()).toBeLessThanOrEqual(t.flySpeed * t.flyBoostMult + 1e-6);
    expect(s.qi).toBeLessThan(s.maxQi - 20);
    expect(s.qi).toBeCloseTo(s.maxQi - 18 * 1.6, 0);
    expect(s.qiRegenCooldown).toBeGreaterThan(0);
    expect(s.stamina).toBe(t.staminaPips); // Shift does not dash while flying

    // boost stops when qi runs dry
    s.qi = 2;
    sim(s, cmd, w, t, 0.5, { hooks: rec.hooks });
    expect(s.flyBoosting).toBe(false);
    expect(s.qi).toBeLessThan(15);

    // qi regenerates once the cooldown passes
    cmd.boostHeld = false;
    cmd.moveY = 0;
    sim(s, cmd, w, t, 3, { hooks: rec.hooks });
    expect(s.qi).toBeGreaterThan(25);
  });

  it('look pitch steers flight in 3D; Space rises and Ctrl descends', () => {
    const t = createTuning();
    const w = flatWorld(128, 64, 128);
    const s = spawn(64, 100, 12, 0);
    setFlying(s, true);
    s.pitch = 0.6;
    const cmd = createCommand();
    cmd.moveY = 1;
    sim(s, cmd, w, t, 1);
    expect(s.velocity.y).toBeGreaterThan(t.flySpeed * Math.sin(0.6) * 0.95);
    expect(s.velocity.z).toBeLessThan(0);
    cmd.moveY = 0;
    s.pitch = 0;
    cmd.jumpPressed = true;
    cmd.jumpHeld = true;
    sim(s, cmd, w, t, 1);
    expect(s.flying).toBe(true);
    expect(s.velocity.y).toBeGreaterThan(5);
    cmd.jumpHeld = false;
    cmd.descendHeld = true;
    sim(s, cmd, w, t, 1);
    expect(s.velocity.y).toBeLessThan(-5);
    // landing while flying keeps you on the sword
    sim(s, cmd, w, t, 4, { each: () => { expect(insideSolid(w, s)).toBe(false); } });
    expect(s.position.y).toBe(FLOOR_TOP);
    expect(s.flying).toBe(true);
    expect(s.mode).toBe('flying');
  });

  it('leap-off keeps velocity, hops, restores the air jump and allows an immediate dash', () => {
    const t = createTuning();
    const w = flatWorld(256, 64, 32);
    const s = spawn(6, 16, 24, -Math.PI / 2);
    setFlying(s, true);
    const cmd = createCommand();
    cmd.moveY = 1;
    sim(s, cmd, w, t, 1.5);
    s.airJumpsUsed = 1;
    const vx = s.velocity.x;
    const rec = recorder();
    cmd.flyTogglePressed = true;
    stepPlayer(s, cmd, w, t, 1 / 240, rec.hooks);
    cmd.flyTogglePressed = false;
    expect(s.flying).toBe(false);
    expect(s.mode).toBe('air');
    expect(rec.count('flyOff')).toBe(1);
    expect(s.velocity.x).toBeGreaterThan(vx * 0.97);
    expect(s.velocity.y).toBeGreaterThan(3);
    expect(s.airJumpsUsed).toBe(0);
    // gravity is back
    sim(s, cmd, w, t, 0.5, { hooks: rec.hooks });
    expect(s.velocity.y).toBeLessThan(0);
    cmd.dashPressed = true;
    stepPlayer(s, cmd, w, t, 1 / 60, rec.hooks);
    expect(s.mode).toBe('dash');
  });
});

// ------------------------------------------------------------------------------ fuzz

describe('fuzz: random inputs never break the invariants', () => {
  /** Lumpy random town: boxes, pillars, overhangs, stairs, holes. */
  function randomWorld(rand: () => number): VoxelWorld {
    const w = flatWorld(64, 48, 64);
    for (let i = 0; i < 70; i++) {
      const x = Math.floor(rand() * 60), z = Math.floor(rand() * 60);
      const sx = 1 + Math.floor(rand() * 6), sz = 1 + Math.floor(rand() * 6);
      const y0 = rand() < 0.3 ? FLOOR_TOP + 2 + Math.floor(rand() * 8) : FLOOR_TOP;
      const sy = 1 + Math.floor(rand() * (rand() < 0.3 ? 14 : 3));
      w.fill(x, y0, z, x + sx, y0 + sy - 1, z + sz, BlockId.Cobble);
    }
    for (let i = 0; i < 6; i++) w.carveSphere(rand() * 64, FLOOR_TOP + rand() * 4, rand() * 64, 2 + rand() * 3);
    return w;
  }

  for (const seed of [1, 2, 3, 4, 5, 6]) {
    it(`seed ${seed}: 20 s of chaos stays finite, in bounds and out of walls`, () => {
      const rand = rng(seed * 7919);
      const w = randomWorld(rand);
      const t = createTuning();
      if (seed === 5) { t.flySpeed = 60; t.flyBoostMult = 3.5; t.dashImpulse = 60; t.grapplePullSpeed = 80; }
      if (seed === 6) { t.gravity = 70; t.runSpeed = 24; t.wallRunDuration = 3; }
      const s = spawn(32, 32, 40);
      unstuck(s, w);
      const cmd = createCommand();
      const events: MoveEventKind[] = [];
      const hooks: PlayerHooks = { onEvent: (k) => { events.push(k); } };
      const dts = [1 / 240, 1 / 144, 1 / 90, 1 / 60, 1 / 30, 1 / 20];
      const impulse = new Vector3();
      let time = 0, steps = 0;
      while (time < 20) {
        const dt = rand() < 0.15 ? dts[Math.floor(rand() * dts.length)] : 1 / 240 + rand() * (1 / 20 - 1 / 240);
        if (steps % 6 === 0) {
          cmd.moveX = Math.floor(rand() * 3) - 1;
          cmd.moveY = rand() < 0.6 ? 1 : Math.floor(rand() * 3) - 1;
          cmd.jumpHeld = rand() < 0.5;
          cmd.boostHeld = rand() < 0.4;
          cmd.descendHeld = rand() < 0.2;
        }
        cmd.jumpPressed = rand() < 0.12;
        cmd.dashPressed = rand() < 0.08;
        cmd.grapplePressed = rand() < 0.05;
        // Fly only in the second half of each 5 s block so every run also spends time on foot.
        cmd.flyTogglePressed = time % 5 > 2.5 ? rand() < 0.012 : s.flying;
        if (rand() < 0.1) s.yaw += (rand() - 0.5) * 2.5;
        if (rand() < 0.1) s.pitch = (rand() - 0.5) * 3;
        if (rand() < 0.01) applyImpulse(s, impulse.set((rand() - 0.5) * 60, rand() * 40 - 10, (rand() - 0.5) * 60));
        if (rand() < 0.004) w.carveSphere(s.position.x, s.position.y, s.position.z, 3 + rand() * 3);
        if (rand() < 0.01) s.stamina = 3;

        stepPlayer(s, cmd, w, t, dt, hooks);
        time += dt;
        steps++;

        const p = s.position;
        expect(finiteState(s), `finite @${time.toFixed(3)}`).toBe(true);
        expect(p.x).toBeGreaterThanOrEqual(s.radius);
        expect(p.x).toBeLessThanOrEqual(w.sizeX - s.radius);
        expect(p.z).toBeGreaterThanOrEqual(s.radius);
        expect(p.z).toBeLessThanOrEqual(w.sizeZ - s.radius);
        expect(p.y).toBeGreaterThanOrEqual(1);
        expect(p.y + s.height).toBeLessThanOrEqual(FLIGHT_CEILING + 1e-9);
        if (insideSolid(w, s)) {
          throw new Error(`inside solid @t=${time.toFixed(3)} mode=${s.mode} pos=${p.x},${p.y},${p.z}`);
        }
        expect(s.stamina).toBeGreaterThanOrEqual(0);
        expect(s.stamina).toBeLessThanOrEqual(t.staminaPips);
        expect(s.qi).toBeGreaterThanOrEqual(0);
        expect(s.qi).toBeLessThanOrEqual(s.maxQi);
        expect(s.grappleActive).toBe(s.mode === 'grapple');
        expect(s.flying).toBe(s.mode === 'flying');
      }
      // the run exercised a healthy mix of mechanics
      const kinds = new Set(events);
      for (const k of ['dash', 'flyOn'] as MoveEventKind[]) expect(kinds.has(k), k).toBe(true);
      // (seed 5's extreme tuning keeps it airborne for the whole run)
      if (seed !== 5) expect(kinds.has('land'), 'land').toBe(true);
      expect(kinds.size).toBeGreaterThanOrEqual(7);
      expect(getMotion(s).hasLastGood).toBe(true);
    });
  }

  it('garbage in (NaN velocity / dt) never produces garbage out', () => {
    const w = flatWorld();
    const t = createTuning();
    const s = spawn(32, 32);
    settle(s, w, t);
    const cmd = createCommand();
    s.velocity.set(NaN, Infinity, -Infinity);
    stepPlayer(s, cmd, w, t, 1 / 60);
    expect(finiteState(s)).toBe(true);
    stepPlayer(s, cmd, w, t, NaN);
    stepPlayer(s, cmd, w, t, 0);
    stepPlayer(s, cmd, w, t, 5);
    s.position.set(NaN, 3, 2);
    stepPlayer(s, cmd, w, t, 1 / 60);
    expect(finiteState(s)).toBe(true);
    expect(insideSolid(w, s)).toBe(false);
    cmd.moveX = NaN;
    cmd.moveY = Infinity;
    sim(s, cmd, w, t, 0.5);
    expect(finiteState(s)).toBe(true);
    // zero-length aim never latches or NaNs
    expect(fireGrapple(s, w, t, s.eyePosition(), new Vector3(0, 0, 0))).toBe(false);
    expect(finiteState(s)).toBe(true);
  });
});
