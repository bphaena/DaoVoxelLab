/**
 * PlayerState — LOCKED shared player data. Pure data (three.js math only, no DOM),
 * mutated by the player controller, read by combat / HUD / voxel systems.
 *
 * Conventions:
 *  - `position` is the FEET CENTRE of the player AABB (bottom-centre).
 *  - AABB = [pos.x-radius, pos.x+radius] x [pos.y, pos.y+height] x [pos.z-radius, pos.z+radius].
 *  - `yaw` / `pitch` are the LOOK angles in radians (camera aim).
 *      yaw = 0 looks down -Z, positive yaw turns LEFT (three.js rotation.y convention).
 *      pitch > 0 looks up. Use `lookDirection()` from types.ts — never re-derive.
 */
import { Vector3 } from 'three';

export type MoveMode = 'ground' | 'air' | 'dash' | 'wallrun' | 'grapple' | 'flying';

export const PLAYER_RADIUS = 0.3;
export const PLAYER_HEIGHT = 1.8;
export const PLAYER_EYE_HEIGHT = 1.55;

export class PlayerState {
  // --- transform
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  yaw = 0;
  pitch = 0;
  readonly radius = PLAYER_RADIUS;
  readonly height = PLAYER_HEIGHT;

  // --- movement state machine
  mode: MoveMode = 'air';
  onGround = false;
  /** Air jumps used since last grounded (0 = double jump still available). */
  airJumpsUsed = 0;
  /** Seconds since the player last stood on ground (coyote time). */
  timeSinceGrounded = 0;

  // --- stamina (float, in pips: 0..tuning.staminaPips)
  stamina = 3;
  staminaRegenCooldown = 0;

  // --- dash
  /** > 0 while the dash burst is active. */
  dashTimer = 0;
  /** Seconds since the last dash ended (dash-jump window check). Large when no recent dash. */
  timeSinceDash = 999;
  readonly dashDirection = new Vector3();

  // --- wall run
  /** Remaining wall-run time; > 0 only in 'wallrun' mode. */
  wallRunTimer = 0;
  /** Horizontal unit normal of the wall being run on (points away from the wall). */
  readonly wallNormal = new Vector3();
  /** -1 = wall on the left, +1 = wall on the right, 0 = none. Drives camera tilt. */
  wallSide: -1 | 0 | 1 = 0;
  /** Cooldown before the same wall can be re-grabbed (prevents sticky re-attach). */
  wallRunCooldown = 0;

  // --- grapple
  grappleActive = false;
  readonly grappleAnchor = new Vector3();

  // --- flying sword
  flying = false;
  flyBoosting = false;

  // --- vitals
  hp = 100;
  maxHp = 100;
  qi = 100;
  maxQi = 100;
  /**
   * Qi regen is owned by the PLAYER module: it regenerates `qi` only while this is <= 0
   * (and counts it down). Anything that spends qi (flight boost, shield) sets it to ~0.8.
   */
  qiRegenCooldown = 0;
  /** > 0 while briefly invulnerable after a hit. */
  hurtTimer = 0;

  // --- shield (owned by combat, lives here so HUD/player visuals can read it)
  shieldActive = false;
  /** Seconds since the shield was raised (parry window check). */
  shieldTime = 0;
  /** > 0 for a short moment after a successful GOLD parry (visual flash). */
  parryFlash = 0;

  // --- guard (owned by combat)
  /** Strain on the guard, 0..maxStrain: absorbed hits fill it, a full gauge is a Guard Break. */
  strain = 0;
  maxStrain = 100;
  /** Seconds since Strain last rose (it drains after a quiet spell). */
  strainIdle = 99;
  /** > 0 while staggered by a Guard Break: no attack, no shield, slowed. (player physics counts it down) */
  stagger = 0;
  /** > 0 while the shield cannot be raised again after it broke. */
  shieldLock = 0;
  /** A blow thrown with the body (the avatar poses it): which, seconds left, and its whole length. */
  strikePose: 'none' | 'punchR' | 'punchL' | 'palm' | 'kick' = 'none';
  /**
   * While locked on, the bearing WASD is measured from: feet to target, not the look yaw. The
   * shoulder camera looks a few degrees across the line to the target, so strafing by the look
   * would wind a circle into a spiral. Null when nothing is locked.
   */
  moveYaw: number | null = null;
  strikeTime = 0;
  strikeFor = 0.2;

  /** World-space eye position (aim origin before camera offset). */
  eyePosition(out = new Vector3()): Vector3 {
    return out.set(this.position.x, this.position.y + PLAYER_EYE_HEIGHT, this.position.z);
  }

  /** World-space centre of the body (good target point for enemies). */
  centerPosition(out = new Vector3()): Vector3 {
    return out.set(this.position.x, this.position.y + this.height * 0.5, this.position.z);
  }

  horizontalSpeed(): number {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }
}
