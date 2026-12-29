/**
 * CameraRig — smooth third-person over-the-shoulder camera.
 *
 *  - mouse look (pointer lock) writes PlayerState.yaw / pitch
 *  - pivot at the head, offset right / up / back (further + higher on the flying sword)
 *  - voxel camera collision: fat ray-fan from the head to the wanted position, pulls in
 *    instantly, eases back out; never ends inside or hugging a voxel
 *  - FOV kick (dash / qi-boost / raw speed): snappy in, smooth out
 *  - roll: tilt away from the wall while wall-running, bank into turns while flying
 *  - trauma-based shake, landing dip
 *  - aim helpers: the ray through the crosshair and the aim point "from the player's depth"
 */
import { Euler, Quaternion, Vector3 } from 'three';
import type { GameContext } from '../types';
import { flatRight, lookDirection } from '../types';
import type { PlayerState } from './PlayerState';

const HEAD_HEIGHT = 1.5;
const PITCH_LIMIT = 1.5;
/** Shoulder offset on foot / on the sword: right, up, back. */
const FOOT_OFFSET = { side: 0.65, up: 0.3, back: 4.2 };
const FLY_OFFSET = { side: 0.45, up: 0.9, back: 5.4 };
/** Clearance kept between the camera and whatever blocked the ray. */
const WALL_MARGIN = 0.3;
/** Half size of the box around the camera that must be free of voxels (covers the near plane). */
const CAMERA_BOX = 0.2;
const FAN = 0.3;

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

  private frac = 1; // how far along head -> wanted position the camera currently sits (0..1)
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
  private readonly look = new Vector3();
  private readonly right = new Vector3();
  private readonly wanted = new Vector3();
  private readonly tmp = new Vector3();
  private readonly tmp2 = new Vector3();
  private readonly euler = new Euler(0, 0, 0, 'YXZ');
  private readonly quat = new Quaternion();

  constructor(private readonly ctx: GameContext, private readonly state: PlayerState) {
    this.fov = ctx.tuning.fovBase;
    this.prevYaw = state.yaw;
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
    this.frac = 1;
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

  /** Point on the crosshair ray at the depth of the player's head. */
  aimStart(out: Vector3): Vector3 {
    const s = this.state, o = this.aimOrigin, d = this.aimDir;
    const t0 = Math.max(0, (s.position.x - o.x) * d.x + (s.position.y + HEAD_HEIGHT - o.y) * d.y + (s.position.z - o.z) * d.z);
    return out.copy(o).addScaledVector(d, t0);
  }

  /** Fraction (0..1) of the way from `head` to `target` that is free of voxels, with margin. */
  private freeFraction(target: Vector3): number {
    const h = this.head;
    const dx = target.x - h.x, dy = target.y - h.y, dz = target.z - h.z;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) return 1;
    const hit = this.ctx.world.raycast(h.x, h.y, h.z, dx, dy, dz, len + WALL_MARGIN);
    if (!hit) return 1;
    return clamp((hit.distance - WALL_MARGIN) / len, 0, 1);
  }

  update(dt: number, visualYOffset: number, instant = false): void {
    const ctx = this.ctx, s = this.state, t = ctx.tuning, world = ctx.world, cam = ctx.camera;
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
    if (visualYOffset !== 0 && world.boxIntersectsSolid(p.x - 0.2, headY - 0.25, p.z - 0.2, p.x + 0.2, headY + 0.25, p.z + 0.2)) {
      headY = p.y + HEAD_HEIGHT;
    }
    this.head.set(p.x, headY, p.z);

    // ---- wanted position
    const f = this.flyBlend;
    const side = FOOT_OFFSET.side + (FLY_OFFSET.side - FOOT_OFFSET.side) * f;
    const up = FOOT_OFFSET.up + (FLY_OFFSET.up - FOOT_OFFSET.up) * f;
    const back = FOOT_OFFSET.back + (FLY_OFFSET.back - FOOT_OFFSET.back) * f + this.speedPull * 0.7;
    lookDirection(s.yaw, s.pitch, this.look);
    flatRight(s.yaw, this.right);
    this.wanted.copy(this.head).addScaledVector(this.right, side).addScaledVector(this.look, -back);
    this.wanted.y += up;

    // ---- collision: centre ray + 4 offset rays ("fat" camera)
    let free = this.freeFraction(this.wanted);
    if (free > 0) {
      free = Math.min(free, this.freeFraction(this.tmp.copy(this.wanted).addScaledVector(this.right, FAN)));
      free = Math.min(free, this.freeFraction(this.tmp.copy(this.wanted).addScaledVector(this.right, -FAN)));
      this.tmp.copy(this.wanted).y += FAN;
      free = Math.min(free, this.freeFraction(this.tmp));
      this.tmp.copy(this.wanted).y -= FAN;
      free = Math.min(free, this.freeFraction(this.tmp));
    }
    // pull in instantly, ease back out
    if (instant || free < this.frac) this.frac = free;
    else this.frac = Math.min(free, damp(this.frac, free, 6, dt));

    // final guarantee: a small box around the camera must be voxel-free (covers the near plane)
    const pos = cam.position;
    let frac = this.frac;
    for (let i = 0; i < 24; i++) {
      pos.copy(this.head).lerp(this.wanted, frac);
      if (frac <= 0 || !world.boxIntersectsSolid(pos.x - CAMERA_BOX, pos.y - CAMERA_BOX, pos.z - CAMERA_BOX, pos.x + CAMERA_BOX, pos.y + CAMERA_BOX, pos.z + CAMERA_BOX)) break;
      frac = Math.max(0, frac - 0.05);
    }
    this.frac = frac;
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
    if (this.dip !== 0) {
      const y = pos.y + this.dip;
      if (!world.boxIntersectsSolid(pos.x - CAMERA_BOX, y - CAMERA_BOX, pos.z - CAMERA_BOX, pos.x + CAMERA_BOX, y + CAMERA_BOX, pos.z + CAMERA_BOX)) pos.y = y;
    }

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
