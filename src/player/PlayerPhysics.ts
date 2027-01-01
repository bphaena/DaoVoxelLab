/**
 * PlayerPhysics — the deterministic, headless movement simulation (no DOM / scene access).
 *
 *   stepPlayer(state, cmd, world, tuning, dt, hooks?)
 *
 * `cmd` is a plain per-frame command (what the keys say), `hooks.onEvent` receives movement
 * moments ('jump', 'dash', 'land', ...) so audio / HUD / particles can react and tests can spy.
 *
 * Feel goals: snappy acceleration, momentum that CARRIES (dash-jumps, grapple slings and
 * rocket jumps are never clamped back to run speed instantly), a light non-sticky wall-run,
 * a reel-and-swing grapple and a smooth-steering flying sword.
 *
 * Frame dt may be anything from 1/240 to 1/20 s: logic is advanced in sub-steps of at most
 * LOGIC_STEP seconds, and Collision.moveAndSlide sub-steps distance on top of that.
 */
import { Vector3 } from 'three';
import { flatForward, flatRight, lookDirection } from '../types';
import type { Tuning } from '../tuning';
import type { VoxelWorld } from '../voxel/VoxelWorld';
import type { PlayerState } from './PlayerState';
import { PLAYER_EYE_HEIGHT } from './PlayerState';
import {
  clampToWorld, createMoveResult, depenetrate, moveAndSlide, probeWall,
  type MoveOptions, type MoveResult,
} from './Collision';

// ---------------------------------------------------------------------------------------
// Feel constants that are not (yet) exposed in the live tuner
// ---------------------------------------------------------------------------------------

/** Max seconds per logic sub-step. */
export const LOGIC_STEP = 1 / 90;
export const COYOTE_TIME = 0.1;
export const JUMP_BUFFER = 0.1;
export const MAX_AIR_JUMPS = 1;
/** Extra gravity while rising from a jump with Space released (light variable jump height). */
const JUMP_CUT_GRAVITY_MULT = 1.9;
const TERMINAL_FALL_SPEED = 70;
/** Ground speed kept while staggered by a Guard Break. */
const STAGGER_MOVE = 0.4;
/** Per-second exponential decay of the speed ABOVE run speed while airborne (gentle). */
const AIR_EXCESS_DRAG = 0.32;
/** Ground bleed of speed above run speed: base (u/s^2) + proportional (1/s). */
const GROUND_BLEED_BASE = 9;
const GROUND_BLEED_RATE = 3.2;

/** Fraction of dashImpulse that a dash-jump converts into carried speed (before dashJumpBoost). */
export const DASH_CARRY = 0.75;
const DASH_COOLDOWN = 0.08;

/** A wall must be this close to the side of the body to start / keep a wall-run. */
export const WALL_PROBE_DIST = 0.45;
const WALL_STICK_SPEED = 2.2;
const WALL_RUN_GRAVITY_MULT = 0.25;
/** Cooldown before re-attaching to the SAME wall after a wall-kick / after the glide ran out. */
export const WALL_KICK_COOLDOWN = 0.35;
const WALL_END_COOLDOWN = 0.55;
/** Wall-run only starts above this fraction of run speed. */
const WALL_MIN_SPEED_FRAC = 0.4;

export const GRAPPLE_RELEASE_DIST = 2.2;
export const GRAPPLE_MAX_TIME = 4;
export const GRAPPLE_COOLDOWN = 0.25;
const GRAPPLE_MIN_LATCH_DIST = GRAPPLE_RELEASE_DIST + 0.6;
const GRAPPLE_ACCEL = 120;
const GRAPPLE_STEER_ACCEL = 20;
const GRAPPLE_GRAVITY_MULT = 0.35;
const GRAPPLE_TANGENT_DAMP = 0.45;
/** Reel speed eases down inside this distance so arrivals are landable. */
const GRAPPLE_SLOW_DIST = 9;
/** Speed bound while grappling, as a multiple of grapplePullSpeed. */
export const GRAPPLE_SPEED_CAP_MULT = 1.3;
/** Chest height the tether pulls from. */
export const GRAPPLE_CHEST_HEIGHT = 1.0;

export const QI_REGEN_PER_SEC = 14;
export const FLY_BOOST_QI_PER_SEC = 18;
const FLY_LEAP_HOP = 5.5;
const FLY_REVERSE_FRAC = 0.5;
const FLY_STRAFE_FRAC = 0.8;
const FLY_VERTICAL_FRAC = 0.7;
const MAX_SPEED = 260;

// ---------------------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------------------

export interface PlayerCommand {
  /** Strafe: +1 = right (D), -1 = left (A). */
  moveX: number;
  /** +1 = forward (W), -1 = back (S). */
  moveY: number;
  /** Space went down this frame. */
  jumpPressed: boolean;
  /** Space is held. */
  jumpHeld: boolean;
  /** Shift went down this frame (dash). */
  dashPressed: boolean;
  /** Shift is held (flying-sword Qi boost). */
  boostHeld: boolean;
  /** Ctrl / C is held (descend while flying). */
  descendHeld: boolean;
  /** E went down: fire the grapple, or release it if attached. */
  grapplePressed?: boolean;
  /** F went down: toggle the flying sword. */
  flyTogglePressed?: boolean;
  /** Aim ray for the grapple. Defaults to the eye + look direction. */
  aimOrigin?: Vector3;
  aimDir?: Vector3;
}

export function createCommand(): PlayerCommand {
  return {
    moveX: 0, moveY: 0, jumpPressed: false, jumpHeld: false, dashPressed: false,
    boostHeld: false, descendHeld: false, grapplePressed: false, flyTogglePressed: false,
  };
}

export type MoveEventKind =
  | 'jump' | 'doubleJump' | 'dashJump'
  | 'dash' | 'dashEnd' | 'dashRefused'
  | 'land'
  | 'wallRun' | 'wallRunEnd' | 'wallKick'
  | 'grapple' | 'grappleMiss' | 'grappleRelease' | 'grappleArrive' | 'grappleJump'
  | 'flyOn' | 'flyOff' | 'boostOn' | 'boostOff';

export interface PlayerHooks {
  /** `value` is event specific (land: impact speed in u/s). */
  onEvent?(kind: MoveEventKind, value: number): void;
}

/**
 * Controller-private state that does not belong in the shared (locked) PlayerState:
 * buffers, cooldowns and per-ability scratch. One per PlayerState (see `getMotion`).
 */
export class PlayerMotion {
  jumpBuffer = 0;
  /** Coyote jump still allowed (cleared by any jump / impulse). */
  canCoyote = false;
  /** Rising from a plain jump — eligible for the early-release height cut. */
  jumpRising = false;
  dashCooldown = 0;
  /** A dash-jump is available for the current / most recent dash. */
  dashJumpArmed = false;

  readonly wallTangent = new Vector3();
  readonly lastWallNormal = new Vector3();
  wallSpeed = 0;

  grappleTime = 0;
  grappleCooldown = 0;
  grappleStall = 0;
  grappleLosTimer = 0;
  grappleLosCheck = 0;
  grappleStartDist = 1;
  grappleVoxelX = 0;
  grappleVoxelY = 0;
  grappleVoxelZ = 0;
  /** Face normal of the grappled voxel (for the arrival mantle assist). */
  readonly grappleNormal = new Vector3();
  /** Where the last missed grapple shot ended (for the tether visual). */
  readonly grappleMissPoint = new Vector3();

  /** After a grapple arrival: gently push onto the ledge for this long. */
  mantleTimer = 0;
  readonly mantleDir = new Vector3();

  /** Boost ran dry: stays locked until Shift is released or qi recovers a little. */
  boostLocked = false;
  hoverPhase = 0;

  /**
   * Visual-only Y offset (render Y = position.y + visualYOffset). Step-ups / snap-downs move
   * the body instantly; this absorbs the pop and is eased back to 0 by the visuals.
   */
  visualYOffset = 0;
  /** Speed (u/s, positive) of the most recent landing. */
  lastImpact = 0;
  /** Seconds since leaving the ground (for landing FX gating). */
  airTime = 0;

  readonly lastGoodPosition = new Vector3();
  hasLastGood = false;
  readonly moveResult: MoveResult = createMoveResult();
}

const MOTIONS = new WeakMap<PlayerState, PlayerMotion>();

/** Controller-private companion state for a PlayerState (created on first use). */
export function getMotion(state: PlayerState): PlayerMotion {
  let m = MOTIONS.get(state);
  if (!m) {
    m = new PlayerMotion();
    MOTIONS.set(state, m);
  }
  return m;
}

// ---------------------------------------------------------------------------------------
// Scratch (module-level, never held across calls)
// ---------------------------------------------------------------------------------------

const _fwd = new Vector3();
const _right = new Vector3();
const _wish = new Vector3();
const _look = new Vector3();
const _v1 = new Vector3();
const _v2 = new Vector3();
const _v3 = new Vector3();
const _opts: MoveOptions = { stepHeight: 1.05, airStepHeight: 0.6, airStepMaxVy: 1, snapDown: 0 };
const AXIS_DIRS: ReadonlyArray<readonly [number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
function moveToward(v: number, target: number, maxDelta: number): number {
  if (v < target) return Math.min(target, v + maxDelta);
  return Math.max(target, v - maxDelta);
}
function finiteOr(v: number, fallback: number): number {
  return Number.isFinite(v) ? v : fallback;
}
function emit(hooks: PlayerHooks | undefined, kind: MoveEventKind, value = 0): void {
  if (hooks && hooks.onEvent) hooks.onEvent(kind, value);
}

/** Speed a dash settles to when the burst ends (run speed plus a little carried momentum). */
export function dashExitSpeed(t: Tuning): number {
  return Math.min(t.dashImpulse, Math.max(t.runSpeed * 1.25, t.dashImpulse * 0.55));
}
/** Horizontal speed granted by a dash-jump. */
export function dashJumpSpeed(t: Tuning): number {
  return Math.max(t.runSpeed, t.dashImpulse * DASH_CARRY * t.dashJumpBoost);
}

// ---------------------------------------------------------------------------------------
// Ability entry points (also used directly by IPlayer methods)
// ---------------------------------------------------------------------------------------

function endDash(state: PlayerState, m: PlayerMotion, t: Tuning, hooks?: PlayerHooks): void {
  if (state.dashTimer <= 0 && state.mode !== 'dash') return;
  state.dashTimer = 0;
  state.timeSinceDash = 0;
  m.dashCooldown = DASH_COOLDOWN;
  if (state.mode === 'dash') state.mode = state.onGround ? 'ground' : 'air';
  // Settle to run-speed-plus: the burst is over but momentum carries.
  const sp = state.horizontalSpeed();
  const exit = dashExitSpeed(t);
  if (sp > exit && sp > 1e-6) {
    const k = exit / sp;
    state.velocity.x *= k;
    state.velocity.z *= k;
  }
  emit(hooks, 'dashEnd');
}

function cancelDashSilently(state: PlayerState, m: PlayerMotion): void {
  if (state.dashTimer > 0 || state.mode === 'dash') {
    state.dashTimer = 0;
    state.timeSinceDash = 999;
    m.dashJumpArmed = false;
    if (state.mode === 'dash') state.mode = state.onGround ? 'ground' : 'air';
  }
}

function endWallRun(state: PlayerState, m: PlayerMotion, cooldown: number, hooks?: PlayerHooks): void {
  if (state.mode !== 'wallrun') return;
  m.lastWallNormal.copy(state.wallNormal);
  // Drop the "stick to wall" component so we simply fall away — never sticky.
  const into = -(state.velocity.x * state.wallNormal.x + state.velocity.z * state.wallNormal.z);
  if (into > 0) {
    state.velocity.x += state.wallNormal.x * into;
    state.velocity.z += state.wallNormal.z * into;
  }
  state.mode = state.onGround ? 'ground' : 'air';
  state.wallRunTimer = 0;
  state.wallSide = 0;
  state.wallRunCooldown = cooldown;
  emit(hooks, 'wallRunEnd');
}

/** Detach the grapple (no boost). Safe to call when not attached. */
export function releaseGrapple(state: PlayerState, hooks?: PlayerHooks, silent = false): void {
  if (!state.grappleActive) return;
  const m = getMotion(state);
  state.grappleActive = false;
  m.grappleCooldown = GRAPPLE_COOLDOWN;
  if (state.mode === 'grapple') state.mode = state.onGround ? 'ground' : 'air';
  if (!silent) emit(hooks, 'grappleRelease');
}

/** Mount / dismount the flying sword. Dismounting is a "leap off": velocity kept + small hop. */
export function setFlying(state: PlayerState, on: boolean, hooks?: PlayerHooks): void {
  if (state.flying === on) return;
  const m = getMotion(state);
  if (on) {
    releaseGrapple(state, hooks);
    cancelDashSilently(state, m);
    endWallRun(state, m, 0, hooks);
    state.flying = true;
    state.flyBoosting = false;
    state.mode = 'flying';
    m.jumpRising = false;
    m.mantleTimer = 0;
    m.hoverPhase = 0;
    // Lift off the ground a touch so the sword has room under the feet.
    if (state.onGround) state.velocity.y = Math.max(state.velocity.y, 3.5);
    emit(hooks, 'flyOn');
  } else {
    if (state.flyBoosting) emit(hooks, 'boostOff');
    state.flying = false;
    state.flyBoosting = false;
    state.mode = 'air';
    state.onGround = false;
    state.velocity.y = Math.max(state.velocity.y, 0) + FLY_LEAP_HOP;
    state.airJumpsUsed = 0;
    m.canCoyote = false;
    m.jumpRising = false;
    emit(hooks, 'flyOff');
  }
}

/**
 * Fire the Qi grapple along a ray. Latches onto the first solid voxel if it is within
 * `tuning.grappleRange` of the player's chest. Returns true if it latched.
 */
export function fireGrapple(
  state: PlayerState, world: VoxelWorld, tuning: Tuning, origin: Vector3, dir: Vector3, hooks?: PlayerHooks,
): boolean {
  const m = getMotion(state);
  if (state.grappleActive || m.grappleCooldown > 0) return false;
  m.grappleCooldown = GRAPPLE_COOLDOWN;
  const range = Math.max(0, finiteOr(tuning.grappleRange, 0));
  const dl = Math.hypot(dir.x, dir.y, dir.z);
  const cx = state.position.x, cy = state.position.y + GRAPPLE_CHEST_HEIGHT, cz = state.position.z;
  if (!(dl > 1e-6) || !Number.isFinite(dl + origin.x + origin.y + origin.z)) {
    m.grappleMissPoint.set(cx, cy, cz);
    emit(hooks, 'grappleMiss');
    return false;
  }
  // The ray may start a little away from the chest (third-person camera), so search a bit further
  // and then validate the true chest -> anchor distance.
  const startOffset = Math.hypot(origin.x - cx, origin.y - cy, origin.z - cz);
  const hit = world.raycast(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, range + startOffset);
  let ok = false;
  if (hit && hit.distance > 1e-4) {
    const d = Math.hypot(hit.px - cx, hit.py - cy, hit.pz - cz);
    ok = d <= range && d >= GRAPPLE_MIN_LATCH_DIST;
    if (ok) {
      state.grappleAnchor.set(hit.px, hit.py, hit.pz);
      m.grappleVoxelX = hit.x; m.grappleVoxelY = hit.y; m.grappleVoxelZ = hit.z;
      m.grappleNormal.set(hit.nx, hit.ny, hit.nz);
      m.grappleStartDist = Math.max(d, 1e-3);
    } else {
      m.grappleMissPoint.set(hit.px, hit.py, hit.pz);
    }
  } else {
    m.grappleMissPoint.set(origin.x + (dir.x / dl) * range, origin.y + (dir.y / dl) * range, origin.z + (dir.z / dl) * range);
  }
  if (!ok) {
    emit(hooks, 'grappleMiss');
    return false;
  }
  if (state.flying) setFlying(state, false, hooks);
  cancelDashSilently(state, m);
  endWallRun(state, m, 0, hooks);
  state.grappleActive = true;
  state.mode = 'grapple';
  m.grappleTime = 0;
  m.grappleStall = 0;
  m.grappleLosTimer = 0;
  m.grappleLosCheck = 0;
  m.jumpRising = false;
  m.mantleTimer = 0;
  emit(hooks, 'grapple');
  return true;
}

/** Instant velocity change (rocket jump / knockback). Lifts the player off the ground. */
export function applyImpulse(state: PlayerState, impulse: Vector3): void {
  if (!Number.isFinite(impulse.x + impulse.y + impulse.z)) return;
  const m = getMotion(state);
  cancelDashSilently(state, m);
  if (state.mode === 'wallrun') endWallRun(state, m, WALL_KICK_COOLDOWN);
  // A grounded body has no meaningful downward velocity to fight the blast.
  if (state.onGround && state.velocity.y < 0) state.velocity.y = 0;
  state.velocity.add(impulse);
  m.jumpRising = false;
  m.mantleTimer = 0;
  if (state.velocity.y > 0.01) {
    state.onGround = false;
    m.canCoyote = false;
    if (state.mode === 'ground') state.mode = 'air';
  }
}

/** Clear every transient movement mode (teleport / respawn). Keeps the flying toggle. */
export function resetMotion(state: PlayerState): void {
  const m = getMotion(state);
  state.velocity.set(0, 0, 0);
  state.grappleActive = false;
  state.dashTimer = 0;
  state.timeSinceDash = 999;
  state.wallRunTimer = 0;
  state.wallSide = 0;
  state.wallRunCooldown = 0;
  state.flyBoosting = false;
  state.onGround = false;
  state.mode = state.flying ? 'flying' : 'air';
  m.jumpBuffer = 0;
  m.canCoyote = false;
  m.jumpRising = false;
  m.dashJumpArmed = false;
  m.dashCooldown = 0;
  m.grappleCooldown = 0;
  m.mantleTimer = 0;
  m.visualYOffset = 0;
  m.hasLastGood = false;
}

// ---------------------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------------------

function tryDash(state: PlayerState, m: PlayerMotion, t: Tuning, wishLen: number, hooks?: PlayerHooks): boolean {
  if (state.flying) return false; // Shift is the Qi boost while flying
  if (state.dashTimer > 0 || m.dashCooldown > 0 || state.stagger > 0) return false;
  if (state.stamina < 1 - 1e-6) {
    emit(hooks, 'dashRefused');
    return false;
  }
  state.stamina = Math.max(0, state.stamina - 1);
  state.staminaRegenCooldown = Math.max(0, finiteOr(t.staminaRegenDelay, 0));
  if (wishLen > 0.1) state.dashDirection.copy(_wish).multiplyScalar(1 / wishLen);
  else state.dashDirection.copy(_fwd);
  releaseGrapple(state, hooks);
  endWallRun(state, m, WALL_KICK_COOLDOWN, hooks);
  state.dashTimer = Math.max(0.02, finiteOr(t.dashDuration, 0.18));
  state.timeSinceDash = 0;
  state.mode = 'dash';
  state.velocity.set(state.dashDirection.x * t.dashImpulse, 0, state.dashDirection.z * t.dashImpulse);
  m.dashJumpArmed = true;
  m.jumpRising = false;
  m.mantleTimer = 0;
  emit(hooks, 'dash');
  return true;
}

/** Look for a runnable wall next to the player given its horizontal travel direction. */
function tryStartWallRun(state: PlayerState, m: PlayerMotion, world: VoxelWorld, t: Tuning, hooks?: PlayerHooks): boolean {
  const vx = state.velocity.x, vz = state.velocity.z;
  const speed = Math.hypot(vx, vz);
  if (speed < t.runSpeed * WALL_MIN_SPEED_FRAC || speed < 1e-3) return false;
  const mx = vx / speed, mz = vz / speed;
  const p = state.position;
  let bestGap = Infinity, bestDx = 0, bestDz = 0, bestTx = 0, bestTz = 0, bestTan = 0;
  for (let i = 0; i < 4; i++) {
    const dx = AXIS_DIRS[i][0], dz = AXIS_DIRS[i][1];
    // Wall must be at least 2 blocks tall next to the body.
    const gap = probeWall(world, p.x, p.z, state.radius, dx, dz, WALL_PROBE_DIST, p.y + 0.35, p.y + 1.35);
    if (gap < 0) continue;
    const into = mx * dx + mz * dz; // > 0: moving toward the wall
    if (into < -0.3) continue; // moving away from it
    const tx = mx - dx * into, tz = mz - dz * into;
    const tl = Math.hypot(tx, tz);
    if (tl < 0.3) continue; // head-on: nothing to glide along
    // Same wall we just left? Respect the cooldown (opposite / other walls chain freely).
    if (state.wallRunCooldown > 0 && -dx * m.lastWallNormal.x + -dz * m.lastWallNormal.z > 0.5) continue;
    if (gap < bestGap - 1e-6 || (Math.abs(gap - bestGap) <= 1e-6 && tl > bestTan)) {
      bestGap = gap; bestDx = dx; bestDz = dz; bestTx = tx / tl; bestTz = tz / tl; bestTan = tl;
    }
  }
  if (bestGap === Infinity) return false;

  cancelDashSilently(state, m);
  state.mode = 'wallrun';
  state.wallRunTimer = Math.max(0.05, finiteOr(t.wallRunDuration, 1.2));
  state.wallNormal.set(-bestDx + 0, 0, -bestDz + 0); // (+ 0 avoids -0)
  m.wallTangent.set(bestTx, 0, bestTz);
  // Keep incoming momentum if it is faster than the glide speed; it eases down during the run.
  m.wallSpeed = Math.max(t.wallRunSpeed, speed * bestTan);
  state.velocity.set(
    bestTx * m.wallSpeed + bestDx * WALL_STICK_SPEED,
    t.wallRunArc,
    bestTz * m.wallSpeed + bestDz * WALL_STICK_SPEED,
  );
  // Right-hand vector of the travel direction is (-tz, 0, tx).
  state.wallSide = bestDx * -bestTz + bestDz * bestTx > 0 ? 1 : -1;
  m.jumpRising = false;
  m.mantleTimer = 0;
  emit(hooks, 'wallRun');
  return true;
}

function handleJump(state: PlayerState, m: PlayerMotion, world: VoxelWorld, t: Tuning, wishLen: number, hooks?: PlayerHooks): void {
  const v = state.velocity;
  if (state.flying) {
    m.jumpBuffer = 0; // Space = rise while flying
    return;
  }
  // --- grapple jump-cancel: keep everything, add big upward boost
  if (state.grappleActive) {
    releaseGrapple(state, hooks, true);
    v.y = Math.max(v.y, 0) + t.grappleJumpBoost;
    state.airJumpsUsed = 0;
    state.onGround = false;
    state.mode = 'air';
    m.canCoyote = false;
    m.jumpRising = false;
    m.jumpBuffer = 0;
    emit(hooks, 'grappleJump');
    return;
  }
  // --- wall-kick
  if (state.mode === 'wallrun') {
    const n = state.wallNormal, tan = m.wallTangent;
    const s = m.wallSpeed;
    state.mode = 'air';
    state.wallRunTimer = 0;
    state.wallSide = 0;
    state.wallRunCooldown = WALL_KICK_COOLDOWN;
    m.lastWallNormal.copy(n);
    v.set(tan.x * s + n.x * t.wallKickForce, t.jumpVelocity, tan.z * s + n.z * t.wallKickForce);
    state.airJumpsUsed = 0;
    state.onGround = false;
    m.canCoyote = false;
    m.jumpRising = false;
    m.jumpBuffer = 0;
    emit(hooks, 'wallKick');
    return;
  }

  const groundedish = state.onGround || (m.canCoyote && state.timeSinceGrounded <= COYOTE_TIME);

  // --- dash-jump: THE rooftop-crossing move
  const dashWindow = state.dashTimer > 0 || state.timeSinceDash <= t.dashJumpWindow;
  if (dashWindow && m.dashJumpArmed && (groundedish || state.airJumpsUsed < MAX_AIR_JUMPS)) {
    if (!groundedish) state.airJumpsUsed++;
    const sp = dashJumpSpeed(t);
    const d = state.dashDirection;
    state.dashTimer = 0;
    state.timeSinceDash = 0;
    m.dashCooldown = DASH_COOLDOWN;
    m.dashJumpArmed = false;
    v.set(d.x * sp, t.jumpVelocity, d.z * sp);
    state.mode = 'air';
    state.onGround = false;
    m.canCoyote = false;
    m.jumpRising = false; // always full height
    m.jumpBuffer = 0;
    emit(hooks, 'dashJump');
    return;
  }
  if (state.mode === 'dash') return; // mid-dash without a jump available: keep the buffer

  // --- ground / coyote jump
  if (groundedish) {
    v.y = t.jumpVelocity;
    state.mode = 'air';
    state.onGround = false;
    m.canCoyote = false;
    m.jumpRising = true;
    m.jumpBuffer = 0;
    emit(hooks, 'jump');
    return;
  }

  // --- airborne: light wall-run takes priority over the double jump
  if (tryStartWallRun(state, m, world, t, hooks)) {
    m.jumpBuffer = 0;
    return;
  }
  if (state.airJumpsUsed < MAX_AIR_JUMPS) {
    state.airJumpsUsed++;
    v.y = t.doubleJumpVelocity;
    // Redirect: blend horizontal velocity toward the held direction, keeping (most of) the speed.
    if (wishLen > 0.1) {
      const sp = Math.hypot(v.x, v.z);
      const target = Math.max(sp, t.runSpeed * 0.85);
      const wx = (_wish.x / wishLen) * target, wz = (_wish.z / wishLen) * target;
      v.x += (wx - v.x) * 0.55;
      v.z += (wz - v.z) * 0.55;
      const nsp = Math.hypot(v.x, v.z);
      const keep = Math.max(sp * 0.9, Math.min(target, t.runSpeed * 0.85));
      if (nsp > 1e-4 && nsp < keep) {
        v.x *= keep / nsp;
        v.z *= keep / nsp;
      }
    }
    m.jumpRising = true;
    m.jumpBuffer = 0;
    m.mantleTimer = 0;
    emit(hooks, 'doubleJump');
  }
  // otherwise: keep the buffer so a landing within JUMP_BUFFER seconds still jumps
}

function tickGroundAir(state: PlayerState, m: PlayerMotion, cmd: PlayerCommand, t: Tuning, wishLen: number, h: number): void {
  const v = state.velocity;
  // Staggered by a Guard Break: the legs barely answer.
  const run = Math.max(0.1, t.runSpeed) * (state.stagger > 0 ? STAGGER_MOVE : 1);
  const accel = Math.max(0, t.groundAccel);
  const speed = Math.hypot(v.x, v.z);
  const wx = wishLen > 1e-3 ? _wish.x / wishLen : 0;
  const wz = wishLen > 1e-3 ? _wish.z / wishLen : 0;

  if (state.onGround) {
    if (wishLen > 1e-3) {
      if (speed > run * 1.03) {
        // Carrying momentum: steer toward the input and bleed the excess (faster than in the air).
        const newSpeed = Math.max(run, speed - (GROUND_BLEED_BASE + (speed - run) * GROUND_BLEED_RATE) * h);
        v.x += wx * accel * 0.6 * h;
        v.z += wz * accel * 0.6 * h;
        const s = Math.hypot(v.x, v.z);
        if (s > 1e-5) {
          v.x *= newSpeed / s;
          v.z *= newSpeed / s;
        }
      } else {
        // Crisp accelerate / turn toward the target velocity.
        const tx = wx * run * wishLen, tz = wz * run * wishLen;
        const dx = tx - v.x, dz = tz - v.z;
        const d = Math.hypot(dx, dz);
        const step = accel * h;
        if (d <= step || d < 1e-6) {
          v.x = tx;
          v.z = tz;
        } else {
          v.x += (dx / d) * step;
          v.z += (dz / d) * step;
        }
      }
    } else if (speed > 0) {
      // Quick stop.
      const friction = Math.max(30, accel * 0.85) + (speed > run ? (speed - run) * GROUND_BLEED_RATE : 0);
      const ns = Math.max(0, speed - friction * h);
      v.x *= ns / speed;
      v.z *= ns / speed;
    }
  } else {
    if (wishLen > 1e-3) {
      // Quake-style air control: add speed along the wish direction only up to run speed,
      // never increasing total speed beyond what we already carry.
      const proj = v.x * wx + v.z * wz;
      const add = run * wishLen - proj;
      if (add > 0) {
        const a = Math.min(accel * clamp(t.airControl, 0, 1) * h, add);
        v.x += wx * a;
        v.z += wz * a;
        const cap = Math.max(speed, run);
        const ns = Math.hypot(v.x, v.z);
        if (ns > cap && ns > 1e-6) {
          v.x *= cap / ns;
          v.z *= cap / ns;
        }
      }
    }
    // Gentle decay of speed above run speed — momentum carries.
    const s = Math.hypot(v.x, v.z);
    if (s > run) {
      const ns = run + (s - run) * Math.exp(-AIR_EXCESS_DRAG * h);
      v.x *= ns / s;
      v.z *= ns / s;
    }
    // Grapple-arrival mantle assist: nudge onto the ledge we were reeled to.
    if (m.mantleTimer > 0) {
      m.mantleTimer -= h;
      const d = m.mantleDir;
      if (wishLen > 1e-3 && wx * d.x + wz * d.z < -0.3) m.mantleTimer = 0;
      else {
        const along = v.x * d.x + v.z * d.z;
        if (along < 4.5) {
          v.x += d.x * (4.5 - along);
          v.z += d.z * (4.5 - along);
        }
      }
    }
  }

  // Gravity (+ light variable jump height on early release).
  if (m.jumpRising && v.y <= 0) m.jumpRising = false;
  const cut = m.jumpRising && !cmd.jumpHeld ? JUMP_CUT_GRAVITY_MULT : 1;
  v.y -= t.gravity * cut * h;
  if (v.y < -TERMINAL_FALL_SPEED) v.y = -TERMINAL_FALL_SPEED;
}

function tickWallRun(state: PlayerState, m: PlayerMotion, world: VoxelWorld, t: Tuning, wishLen: number, h: number, hooks?: PlayerHooks): void {
  const v = state.velocity, n = state.wallNormal, tan = m.wallTangent, p = state.position;
  state.wallRunTimer -= h;
  const gap = probeWall(world, p.x, p.z, state.radius, -n.x, -n.z, WALL_PROBE_DIST + 0.15, p.y + 0.9, p.y + 0.9);
  let away = false;
  if (wishLen > 0.1) {
    const wx = _wish.x / wishLen, wz = _wish.z / wishLen;
    away = wx * n.x + wz * n.z > 0.5 || wx * tan.x + wz * tan.z < -0.5;
  }
  if (state.wallRunTimer <= 0 || gap < 0 || away || state.onGround) {
    state.wallRunTimer = Math.max(0, state.wallRunTimer);
    endWallRun(state, m, WALL_END_COOLDOWN, hooks);
    // fall as plain air this sub-step
    v.y -= t.gravity * h;
    return;
  }
  m.wallSpeed = Math.max(t.wallRunSpeed, m.wallSpeed - 8 * h);
  v.x = tan.x * m.wallSpeed - n.x * WALL_STICK_SPEED;
  v.z = tan.z * m.wallSpeed - n.z * WALL_STICK_SPEED;
  v.y -= t.gravity * WALL_RUN_GRAVITY_MULT * h;
}

function tickGrapple(state: PlayerState, m: PlayerMotion, world: VoxelWorld, t: Tuning, wishLen: number, h: number, hooks?: PlayerHooks): void {
  const v = state.velocity, p = state.position, a = state.grappleAnchor;
  m.grappleTime += h;
  const tx = a.x - p.x, ty = a.y - (p.y + GRAPPLE_CHEST_HEIGHT), tz = a.z - p.z;
  const dist = Math.hypot(tx, ty, tz);

  // Anchor voxel got blown up, or we have been hanging too long.
  if (!world.isSolid(m.grappleVoxelX, m.grappleVoxelY, m.grappleVoxelZ) || m.grappleTime > GRAPPLE_MAX_TIME) {
    releaseGrapple(state, hooks);
    v.y -= t.gravity * h;
    return;
  }
  // Arrived: release with a mantle pop sized to clear the anchor height.
  if (dist <= GRAPPLE_RELEASE_DIST || m.grappleStall > 0.3) {
    releaseGrapple(state, hooks, true);
    const rise = a.y + 0.7 - p.y;
    const pop = rise > 0 ? Math.min(13, Math.sqrt(2 * Math.max(1, t.gravity) * rise)) : 4;
    v.y = Math.max(v.y, pop);
    state.onGround = false;
    state.mode = 'air';
    state.airJumpsUsed = 0;
    m.canCoyote = false;
    m.jumpRising = false;
    // If the hook sits on a wall face, keep nudging toward it so we roll over the edge.
    const gn = m.grappleNormal;
    if (Math.abs(gn.y) < 0.5 && gn.x * gn.x + gn.z * gn.z > 0.5) {
      m.mantleDir.set(-gn.x, 0, -gn.z);
      m.mantleTimer = 0.45;
    }
    emit(hooks, 'grappleArrive');
    return;
  }
  // Line of sight (checked at ~10 Hz): release if something solid stays between us and the hook.
  m.grappleLosCheck -= h;
  if (m.grappleLosCheck <= 0) {
    m.grappleLosCheck = 0.1;
    const k = Math.max(0, (dist - 0.45) / dist);
    const clear = world.lineOfSight(p.x, p.y + GRAPPLE_CHEST_HEIGHT, p.z, p.x + tx * k, p.y + GRAPPLE_CHEST_HEIGHT + ty * k, p.z + tz * k);
    m.grappleLosTimer = clear ? 0 : m.grappleLosTimer + 0.1;
    if (m.grappleLosTimer > 0.5) {
      releaseGrapple(state, hooks);
      v.y -= t.gravity * h;
      return;
    }
  }

  const dx = tx / dist, dy = ty / dist, dz = tz / dist;
  const pull = Math.max(1, t.grapplePullSpeed);
  // Radial (reel) component: accelerate hard toward the reel speed, easing down near the hook.
  let vr = v.x * dx + v.y * dy + v.z * dz;
  let tanX = v.x - dx * vr, tanY = v.y - dy * vr, tanZ = v.z - dz * vr;
  const target = pull * clamp(dist / GRAPPLE_SLOW_DIST, 0.5, 1);
  vr = moveToward(vr, target, GRAPPLE_ACCEL * h);
  // Tangential (swing) component: preserved, lightly damped, steerable.
  const damp = Math.exp(-GRAPPLE_TANGENT_DAMP * h);
  tanX *= damp; tanY *= damp; tanZ *= damp;
  if (wishLen > 1e-3) {
    tanX += _wish.x * GRAPPLE_STEER_ACCEL * h;
    tanZ += _wish.z * GRAPPLE_STEER_ACCEL * h;
  }
  v.set(dx * vr + tanX, dy * vr + tanY - t.gravity * GRAPPLE_GRAVITY_MULT * h, dz * vr + tanZ);
  const cap = pull * GRAPPLE_SPEED_CAP_MULT;
  const sp = v.length();
  if (sp > cap) v.multiplyScalar(cap / sp);
}

function tickFlying(state: PlayerState, m: PlayerMotion, cmd: PlayerCommand, t: Tuning, h: number, hooks?: PlayerHooks): void {
  const v = state.velocity;
  lookDirection(state.yaw, state.pitch, _look);
  const fwdIn = clamp(finiteOr(cmd.moveY, 0), -1, 1);
  const sideIn = clamp(finiteOr(cmd.moveX, 0), -1, 1);
  const vertIn = (cmd.jumpHeld ? 1 : 0) - (cmd.descendHeld ? 1 : 0);
  const hasInput = fwdIn !== 0 || sideIn !== 0 || vertIn !== 0;

  // Qi boost with a dry-lockout so it cannot flicker at 0 qi.
  if (!cmd.boostHeld || state.qi >= 15) m.boostLocked = false;
  let boosting = cmd.boostHeld && hasInput && !m.boostLocked && state.qi > 0;
  if (boosting) {
    state.qi = Math.max(0, state.qi - FLY_BOOST_QI_PER_SEC * h);
    state.qiRegenCooldown = 0.8;
    if (state.qi <= 0) {
      m.boostLocked = true;
      boosting = false;
    }
  }
  if (boosting !== state.flyBoosting) {
    state.flyBoosting = boosting;
    emit(hooks, boosting ? 'boostOn' : 'boostOff');
  }

  const top = Math.max(0, t.flySpeed) * (boosting ? Math.max(1, t.flyBoostMult) : 1);
  const d = _v1.set(0, 0, 0);
  if (fwdIn > 0) d.addScaledVector(_look, fwdIn);
  else if (fwdIn < 0) d.addScaledVector(_look, fwdIn * FLY_REVERSE_FRAC);
  d.addScaledVector(_right, sideIn * FLY_STRAFE_FRAC);
  d.y += vertIn * FLY_VERTICAL_FRAC;
  const dl = d.length();
  if (dl > 1) d.multiplyScalar(1 / dl);
  d.multiplyScalar(top);
  if (!hasInput) {
    // Smooth hover with a gentle bob.
    m.hoverPhase += h * 2.2;
    d.y = Math.sin(m.hoverPhase) * 0.3;
  }
  const k = 1 - Math.exp(-Math.max(0.1, t.flyTurnRate) * h);
  v.x += (d.x - v.x) * k;
  v.y += (d.y - v.y) * k;
  v.z += (d.z - v.z) * k;
}

function subStep(
  state: PlayerState, m: PlayerMotion, cmd: PlayerCommand, world: VoxelWorld, t: Tuning,
  h: number, first: boolean, hooks?: PlayerHooks,
): void {
  const v = state.velocity, p = state.position;

  // ---- timers & vitals
  state.timeSinceGrounded += h;
  if (state.dashTimer <= 0) state.timeSinceDash += h;
  if (state.wallRunCooldown > 0) state.wallRunCooldown = Math.max(0, state.wallRunCooldown - h);
  if (m.dashCooldown > 0) m.dashCooldown -= h;
  if (m.grappleCooldown > 0) m.grappleCooldown -= h;
  if (state.hurtTimer > 0) state.hurtTimer = Math.max(0, state.hurtTimer - h);
  if (state.stagger > 0) state.stagger = Math.max(0, state.stagger - h);

  const pips = Math.max(1, Math.round(finiteOr(t.staminaPips, 3)));
  if (state.staminaRegenCooldown > 0) state.staminaRegenCooldown -= h;
  else if (state.stamina < pips) state.stamina += Math.max(0, finiteOr(t.staminaRegen, 0)) * h;
  state.stamina = clamp(finiteOr(state.stamina, 0), 0, pips);

  if (state.qiRegenCooldown > 0) state.qiRegenCooldown -= h;
  else if (state.qi < state.maxQi) state.qi += QI_REGEN_PER_SEC * h;
  state.qi = clamp(finiteOr(state.qi, 0), 0, state.maxQi);

  // ---- input basis
  const basisYaw = state.moveYaw !== null && Number.isFinite(state.moveYaw) ? state.moveYaw : state.yaw;
  flatForward(basisYaw, _fwd);
  flatRight(basisYaw, _right);
  const mx = clamp(finiteOr(cmd.moveX, 0), -1, 1), my = clamp(finiteOr(cmd.moveY, 0), -1, 1);
  _wish.set(_fwd.x * my + _right.x * mx, 0, _fwd.z * my + _right.z * mx);
  let wishLen = Math.hypot(_wish.x, _wish.z);
  if (wishLen > 1) {
    _wish.multiplyScalar(1 / wishLen);
    wishLen = 1;
  }

  // ---- edge-triggered actions (first sub-step of the frame only)
  if (first) {
    if (cmd.jumpPressed) m.jumpBuffer = JUMP_BUFFER;
    if (cmd.flyTogglePressed) setFlying(state, !state.flying, hooks);
    if (cmd.grapplePressed) {
      if (state.grappleActive) releaseGrapple(state, hooks);
      else if (cmd.aimOrigin && cmd.aimDir) fireGrapple(state, world, t, cmd.aimOrigin, cmd.aimDir, hooks);
      else {
        _v2.set(p.x, p.y + PLAYER_EYE_HEIGHT, p.z);
        fireGrapple(state, world, t, _v2, lookDirection(state.yaw, state.pitch, _v3), hooks);
      }
    }
    if (cmd.dashPressed) tryDash(state, m, t, wishLen, hooks);
  }
  if (m.jumpBuffer > 0) {
    handleJump(state, m, world, t, wishLen, hooks);
    m.jumpBuffer -= h;
  }

  // ---- per-mode velocity
  if (state.flying) {
    state.mode = 'flying';
    tickFlying(state, m, cmd, t, h, hooks);
  } else if (state.grappleActive) {
    state.mode = 'grapple';
    tickGrapple(state, m, world, t, wishLen, h, hooks);
  } else if (state.dashTimer > 0) {
    state.mode = 'dash';
    state.dashTimer -= h;
    v.y = 0; // gravity suspended during the burst
    if (state.dashTimer <= 0) endDash(state, m, t, hooks);
  } else if (state.mode === 'wallrun') {
    tickWallRun(state, m, world, t, wishLen, h, hooks);
  } else {
    if (state.mode !== 'ground' && state.mode !== 'air') state.mode = state.onGround ? 'ground' : 'air';
    tickGroundAir(state, m, cmd, t, wishLen, h);
  }

  // ---- speed sanity
  v.x = clamp(finiteOr(v.x, 0), -MAX_SPEED, MAX_SPEED);
  v.y = clamp(finiteOr(v.y, 0), -MAX_SPEED, MAX_SPEED);
  v.z = clamp(finiteOr(v.z, 0), -MAX_SPEED, MAX_SPEED);

  // ---- move & collide
  const mode = state.mode;
  const hs = Math.hypot(v.x, v.z);
  _opts.stepHeight = mode === 'wallrun' ? 0 : 1.05;
  _opts.airStepHeight = mode === 'wallrun' ? 0 : mode === 'grapple' ? 1.05 : 0.6;
  _opts.airStepMaxVy = mode === 'grapple' || mode === 'flying' ? Infinity : 1;
  _opts.snapDown = mode === 'ground' && hs <= t.runSpeed * 1.3 ? 1.05 : 0;

  const wasGround = state.onGround;
  const preVy = v.y;
  const res = moveAndSlide(world, p, v, h, state.radius, state.height, _opts, m.moveResult);
  m.visualYOffset -= res.stepOffset;

  state.onGround = res.onGround;
  if (res.onGround) {
    if (!wasGround) {
      m.lastImpact = Math.max(0, -preVy);
      if (!state.flying) emit(hooks, 'land', m.lastImpact);
    }
    state.timeSinceGrounded = 0;
    state.airJumpsUsed = 0;
    m.canCoyote = true;
    m.mantleTimer = 0;
    m.airTime = 0;
  } else {
    m.airTime += h;
  }

  // ---- post-move mode resolution
  if (state.mode === 'ground' || state.mode === 'air') {
    state.mode = res.onGround ? 'ground' : 'air';
  } else if (state.mode === 'wallrun') {
    // Ran into something head-on, or touched down: the glide is over.
    const tan = m.wallTangent;
    const blocked = res.wallX * tan.x + res.wallZ * tan.z < -0.5;
    if (blocked || res.onGround) endWallRun(state, m, WALL_END_COOLDOWN, hooks);
  } else if (state.mode === 'grapple') {
    // Jammed against geometry: count stall time so tickGrapple can let go.
    if (v.lengthSq() < 9) m.grappleStall += h;
    else m.grappleStall = 0;
  }

  if (Number.isFinite(p.x + p.y + p.z)) {
    m.lastGoodPosition.copy(p);
    m.hasLastGood = true;
  }
}

/**
 * Advance the player by `dt` seconds. Deterministic for a given (state, cmd, world, tuning, dt).
 */
export function stepPlayer(
  state: PlayerState, cmd: PlayerCommand, world: VoxelWorld, tuning: Tuning, dt: number, hooks?: PlayerHooks,
): void {
  if (!(dt > 0) || !Number.isFinite(dt)) return;
  if (dt > 0.25) dt = 0.25;
  const m = getMotion(state);
  const p = state.position, v = state.velocity;

  // NaN firewall: recover to the last good position rather than propagate garbage.
  if (!Number.isFinite(p.x + p.y + p.z)) {
    if (m.hasLastGood) p.copy(m.lastGoodPosition);
    else p.set(world.sizeX * 0.5, world.sizeY, world.sizeZ * 0.5);
    v.set(0, 0, 0);
  }
  if (!Number.isFinite(v.x + v.y + v.z)) v.set(0, 0, 0);
  if (!Number.isFinite(state.yaw)) state.yaw = 0;
  if (!Number.isFinite(state.pitch)) state.pitch = 0;

  const n = Math.max(1, Math.ceil(dt / LOGIC_STEP - 1e-6));
  const h = dt / n;
  for (let i = 0; i < n; i++) subStep(state, m, cmd, world, tuning, h, i === 0, hooks);
}

/** If the body overlaps solid voxels, move it to the nearest free spot. Returns true if moved. */
export function unstuck(state: PlayerState, world: VoxelWorld): boolean {
  const moved = depenetrate(world, state.position, state.radius, state.height);
  clampToWorld(world, state.position, state.velocity, state.radius, state.height);
  if (moved) {
    state.velocity.set(0, 0, 0);
    getMotion(state).visualYOffset = 0;
  }
  return moved;
}
