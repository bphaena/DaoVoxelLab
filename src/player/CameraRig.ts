/**
 * CameraRig — smooth third-person over-the-shoulder camera.
 *
 *  - mouse look (pointer lock) writes PlayerState.yaw / pitch
 *  - true over-the-shoulder frame: the camera sits well right of and above the head, so the avatar
 *    stands left of and below the crosshair in every mode (further out + higher on the flying sword)
 *  - voxel camera collision (`cameraMath.solveBoom`): the boom is a swept box, so the camera keeps
 *    a clearance from walls and ceilings; it pulls in fast and eases back out, sits out a clip of a
 *    frame or two, slides under a ceiling rather than being cut short at it, narrows its shoulder
 *    ahead of a door jamb, and draws in over the head when it is left very short
 *  - FOV kick (dash / qi-boost / raw speed): snappy in, smooth out
 *  - roll: tilt away from the wall while wall-running, bank into turns while flying
 *  - trauma-based shake, landing dip
 *  - aim helpers: the ray through the crosshair and the aim point "from the player's depth"
 */
import { Euler, Quaternion, Vector3 } from 'three';
import type { GameContext } from '../types';
import { flatRight } from '../types';
import { boxFree, newBoomState, resetBoom, solveBoom, type BoomPose, type SolidFn } from './cameraMath';
import type { PlayerState } from './PlayerState';

const HEAD_HEIGHT = 1.5;
const PITCH_LIMIT = 1.5;
/** Shoulder offset on foot / on the sword: right, up, back. */
const FOOT_OFFSET = { side: 1.1, up: 0.75, back: 4.2 };
const FLY_OFFSET = { side: 2.0, up: 1.6, back: 5.2 };

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
function damp(current: number, target: number, rate: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}

export class CameraRig {
  /** 0..1 opacity the avatar should use (fades out when the camera is pulled into the head). */
  avatarFade = 1;
  /** Current camera roll in radians (also used to bank the avatar while flying). */
  roll = 0;
  /** Camera world position / forward of the last update (the crosshair ray). */
  readonly aimOrigin = new Vector3();
  readonly aimDir = new Vector3(0, 0, -1);

  /** Where the camera sits on its boom among the voxels (smoothed between frames). */
  private readonly boom = newBoomState();
  private readonly boomPose: BoomPose = { x: 0, y: 0, z: 0, sx: 0, sy: 0, sz: 0 };
  private readonly solid: SolidFn;
  private fov: number;
  private flyBlend = 0;
  private speedPull = 0;
  private trauma = 0;
  private shakeTime = 0;
  private dip = 0;
  private dipVel = 0;
  private prevYaw = 0;
  private yawRate = 0;

  private readonly head = new Vector3();
  private readonly right = new Vector3();
  private readonly tmp = new Vector3();
  private readonly tmp2 = new Vector3();
  private readonly euler = new Euler(0, 0, 0, 'YXZ');
  private readonly quat = new Quaternion();

  constructor(private readonly ctx: GameContext, private readonly state: PlayerState) {
    this.fov = ctx.tuning.fovBase;
    this.prevYaw = state.yaw;
    const world = ctx.world;
    this.solid = (x, y, z) => world.isSolid(x, y, z);
  }

  /** Apply pointer-lock mouse movement to the look angles. */
  applyMouseLook(): void {
    const d = this.ctx.input.consumeMouseDelta();
    if (d.dx === 0 && d.dy === 0) return;
    const sens = this.ctx.tuning.mouseSensitivity / 1000;
    const s = this.state;
    s.yaw -= d.dx * sens;
    s.pitch = clamp(s.pitch - d.dy * sens, -PITCH_LIMIT, PITCH_LIMIT);
    // keep yaw bounded so floats stay precise over long sessions
    if (s.yaw > Math.PI * 4 || s.yaw < -Math.PI * 4) {
      const wrapped = Math.atan2(Math.sin(s.yaw), Math.cos(s.yaw));
      this.prevYaw += wrapped - s.yaw;
      s.yaw = wrapped;
    }
  }

  addShake(amount: number): void {
    if (!Number.isFinite(amount)) return;
    this.trauma = clamp(this.trauma + amount, 0, 1);
  }

  /** Landing dip impulse (impact speed in u/s). */
  onLand(impact: number): void {
    this.dipVel -= clamp(impact, 0, 45) * 0.085;
  }

  /** Forget all smoothing (teleport / respawn / programmatic setLook) and place the camera now. */
  snap(visualYOffset = 0): void {
    this.prevYaw = this.state.yaw;
    this.yawRate = 0;
    this.roll = 0;
    this.dip = 0;
    this.dipVel = 0;
    this.flyBlend = this.state.flying ? 1 : 0;
    this.speedPull = 0;
    resetBoom(this.boom);
    this.update(0, visualYOffset, true);
  }

  /**
   * World point under the crosshair: first solid voxel along the crosshair ray, starting at the
   * player's depth (geometry between the camera and the avatar is ignored), else the point at maxDist.
   */
  getAimPoint(maxDist: number, out: Vector3): Vector3 {
    const start = this.aimStart(this.tmp2);
    const d = this.aimDir;
    const hit = this.ctx.world.raycast(start.x, start.y, start.z, d.x, d.y, d.z, maxDist);
    if (hit) return out.set(hit.px, hit.py, hit.pz);
    return out.copy(start).addScaledVector(d, maxDist);
  }

  /**
   * Point on the crosshair ray at the depth of the player's head. If something solid sits on the
   * crosshair ray before that depth (the crosshair is visibly on it), the ray starts at the camera.
   */
  aimStart(out: Vector3): Vector3 {
    const s = this.state, o = this.aimOrigin, d = this.aimDir;
    const t0 = Math.max(0, (s.position.x - o.x) * d.x + (s.position.y + HEAD_HEIGHT - o.y) * d.y + (s.position.z - o.z) * d.z);
    if (t0 > 1e-3 && this.ctx.world.raycast(o.x, o.y, o.z, d.x, d.y, d.z, t0)) return out.copy(o);
    return out.copy(o).addScaledVector(d, t0);
  }

  update(dt: number, visualYOffset: number, instant = false): void {
    const ctx = this.ctx, s = this.state, t = ctx.tuning, cam = ctx.camera, solid = this.solid;
    const p = s.position;

    // ---- smoothed drivers
    const speed = s.velocity.length();
    const run = Math.max(0.1, t.runSpeed);
    const speedFactor = clamp((s.horizontalSpeed() - run * 1.2) / (run * 1.8), 0, 1);
    if (instant) {
      this.flyBlend = s.flying ? 1 : 0;
      this.speedPull = speedFactor;
    } else {
      this.flyBlend = damp(this.flyBlend, s.flying ? 1 : 0, 5, dt);
      this.speedPull = damp(this.speedPull, speedFactor, 4, dt);
    }
    if (dt > 1e-5) {
      const rate = (s.yaw - this.prevYaw) / dt;
      this.yawRate = damp(this.yawRate, clamp(rate, -8, 8), 10, dt);
    }
    this.prevYaw = s.yaw;

    // ---- head pivot (visual Y offset smooths stair pops; fall back if that would enter a voxel)
    let headY = p.y + HEAD_HEIGHT + visualYOffset;
    if (visualYOffset !== 0 && !boxFree(solid, p.x, headY, p.z)) headY = p.y + HEAD_HEIGHT;
    this.head.set(p.x, headY, p.z);

    // ---- wanted position
    const f = this.flyBlend;
    const side = FOOT_OFFSET.side + (FLY_OFFSET.side - FOOT_OFFSET.side) * f;
    const up = FOOT_OFFSET.up + (FLY_OFFSET.up - FOOT_OFFSET.up) * f;
    const back = FOOT_OFFSET.back + (FLY_OFFSET.back - FOOT_OFFSET.back) * f + this.speedPull * 0.7 * (1 - f);
    flatRight(s.yaw, this.right);

    // ---- the boom among the voxels: clearance, smoothing, ceilings, doorways (cameraMath)
    const at = solveBoom(solid, p.x, headY, p.z, s.yaw, s.pitch, side, up, back, this.boom, dt, instant, this.boomPose);
    const pos = cam.position.set(at.x, at.y, at.z);
    const camDist = this.tmp.copy(pos).sub(this.head).length();
    this.avatarFade = clamp((camDist - 0.55) / 0.65, 0, 1);

    // ---- landing dip (critically damped spring), only applied when it cannot push into the floor
    if (instant) {
      this.dip = 0;
      this.dipVel = 0;
    } else if (dt > 0) {
      const h = Math.min(dt, 1 / 30);
      this.dipVel += (-190 * this.dip - 24 * this.dipVel) * h;
      this.dip = clamp(this.dip + this.dipVel * h, -0.6, 0.3);
    }
    if (this.dip !== 0 && boxFree(solid, pos.x, pos.y + this.dip, pos.z)) pos.y += this.dip;

    // ---- roll: away from the wall on a wall-run, banking into turns on the sword
    let rollTarget = 0;
    if (s.mode === 'wallrun') {
      // wall on the camera's right => tilt left (+roll), and vice versa
      const wallRight = -(s.wallNormal.x * this.right.x + s.wallNormal.z * this.right.z);
      rollTarget = 0.125 * clamp(wallRight * 1.4, -1, 1);
    } else if (s.flying) {
      const strafe = (s.velocity.x * this.right.x + s.velocity.z * this.right.z) / Math.max(1, t.flySpeed);
      rollTarget = clamp(this.yawRate * 0.05, -0.2, 0.2) - clamp(strafe, -1, 1) * 0.09;
    }
    this.roll = instant ? rollTarget : damp(this.roll, rollTarget, s.mode === 'wallrun' ? 10 : 6, dt);

    // ---- shake
    this.trauma = Math.max(0, this.trauma - dt * 1.7);
    this.shakeTime += dt;
    const sh = this.trauma * this.trauma;
    const st = this.shakeTime;
    const shYaw = sh * 0.03 * (Math.sin(st * 61.3) + Math.sin(st * 23.7 + 1.3)) * 0.5;
    const shPitch = sh * 0.03 * (Math.sin(st * 53.9 + 2.1) + Math.sin(st * 29.3 + 0.4)) * 0.5;
    const shRoll = sh * 0.045 * (Math.sin(st * 47.1 + 4.2) + Math.sin(st * 19.9 + 2.9)) * 0.5;

    this.euler.set(s.pitch + shPitch, s.yaw + shYaw, this.roll + shRoll, 'YXZ');
    cam.quaternion.copy(this.quat.setFromEuler(this.euler));

    // ---- FOV kick: snappy in, smooth out
    const kick = Math.max(
      s.mode === 'dash' ? 1 : 0,
      s.flyBoosting ? 1 : 0,
      s.mode === 'grapple' ? clamp(speed / Math.max(1, t.grapplePullSpeed), 0, 1) * 0.6 : 0,
      speedFactor * 0.85,
    );
    const fovTarget = clamp(t.fovBase + t.fovKick * kick, 30, 140);
    this.fov = instant ? fovTarget : damp(this.fov, fovTarget, fovTarget > this.fov ? 16 : 4.5, dt);
    if (!Number.isFinite(this.fov)) this.fov = 78;
    if (Math.abs(cam.fov - this.fov) > 0.01) {
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }
    cam.updateMatrixWorld();

    // ---- crosshair ray
    this.aimOrigin.copy(pos);
    this.aimDir.set(0, 0, -1).applyQuaternion(cam.quaternion).normalize();
  }
}
