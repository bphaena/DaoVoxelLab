/**
 * Module 2 — the player: Deadlock-style kinetic movement, light wall-running, Qi grapple,
 * flying sword, third-person camera and avatar.
 *
 *   Collision.ts          pure AABB-vs-voxel move & slide (sub-stepped, step-up, depenetration)
 *   PlayerPhysics.ts      pure deterministic movement simulation (stepPlayer) — unit tested
 *   CameraRig.ts          over-the-shoulder camera: collision, FOV kick, roll, shake, aim ray
 *   PlayerAvatar.ts       boxy cultivator with procedural animation
 *   GrappleVisual.ts      glowing qi tether
 *   FlyingSwordVisual.ts  the sword, its summon animation and wind trail
 *
 * This file wires them to the GameContext: input -> command -> physics -> events (audio,
 * particles, HUD) -> camera -> visuals, and implements IPlayer.
 */
import { Vector3 } from 'three';
import type { AimRay, GameContext, IPlayer } from '../types';
import { lookDirection } from '../types';
import { PlayerState } from './PlayerState';
import {
  applyImpulse as physicsImpulse, createCommand, fireGrapple as physicsFireGrapple, getMotion,
  releaseGrapple as physicsReleaseGrapple, resetMotion, setFlying, stepPlayer, unstuck as physicsUnstuck,
  GRAPPLE_CHEST_HEIGHT, GRAPPLE_RELEASE_DIST,
  type MoveEventKind, type PlayerHooks,
} from './PlayerPhysics';
import { CameraRig } from './CameraRig';
import { boxFree } from './Collision';
import { PlayerAvatar } from './PlayerAvatar';
import { GrappleVisual } from './GrappleVisual';
import { FlyingSwordVisual } from './FlyingSwordVisual';

const QI_CYAN = 0x6ff2e0;
const QI_GOLD = 0xffd36b;
const DUST = 0xcbb89a;
const HURT_INVULNERABILITY = 0.55;
const PITCH_LIMIT = 1.5;

export function createPlayer(ctx: GameContext): IPlayer {
  const state = new PlayerState();
  const motion = getMotion(state);
  const landmarks = ctx.voxel.landmarks;

  state.position.copy(landmarks.spawn);
  state.yaw = Number.isFinite(landmarks.spawnYaw) ? landmarks.spawnYaw : 0;
  state.pitch = -0.08;
  state.stamina = Math.max(1, Math.round(ctx.tuning.staminaPips));
  physicsUnstuck(state, ctx.world);

  const rig = new CameraRig(ctx, state);
  const avatar = new PlayerAvatar(ctx, state);
  ctx.scene.add(avatar.root);
  const tether = new GrappleVisual(ctx, state);
  const sword = new FlyingSwordVisual(ctx, state);
  const cmd = createCommand();

  // scratch
  const v1 = new Vector3();
  const v2 = new Vector3();
  const aimStart = new Vector3();
  const aimDir = new Vector3();
  const feet = new Vector3();
  const up = new Vector3(0, 1, 0);

  let faceYawTo = 0, faceYawFor = 0; // a body yaw of its own (soft-aimed arts), and how long it holds
  let attackFacing = 0; // seconds the body keeps facing the look direction after an attack input
  let wallFxTimer = 0;
  let runDustTimer = 0;

  const fx = () => ctx.voxel.fx;
  const move = (kind: string) => ctx.events.emit('move', { kind });
  const feetPos = () => feet.set(state.position.x, state.position.y + 0.08, state.position.z);

  // ------------------------------------------------------------------ movement events
  // ---- doors: a post-pass after the voxel collision, which knows nothing of them.
  const before = new Vector3();
  const doorShift = { x: 0, z: 0 };
  function doorPass(): void {
    const doors = ctx.voxel?.doors;
    if (!doors || doors.doors.length === 0) return;
    const p = state.position, v = state.velocity, r = state.radius;
    // A fast step (a dash) must not carry the body through a shut leaf: stop at its face.
    const mx = p.x - before.x, mz = p.z - before.z, moved = Math.hypot(mx, mz);
    if (moved > r * 0.5) {
      const hit = doors.segmentHit(before.x, before.y + state.height * 0.5, before.z, p.x, p.y + state.height * 0.5, p.z);
      if (hit) {
        const back = Math.max(0, hit.t * moved - r - 0.02) / moved;
        p.x = before.x + mx * back;
        p.z = before.z + mz * back;
        const along = (v.x * mx + v.z * mz) / (moved * moved);
        if (along > 0) {
          v.x -= mx * along;
          v.z -= mz * along;
        }
      }
    }
    // Standing in a leaf (it swung into the body, or the body walked into it): slide out, but
    // never into a wall. Pinned between the two, the leaf passes.
    if (!doors.resolve(p.x, p.y, p.z, r, state.height, doorShift)) return;
    const sx = doorShift.x, sz = doorShift.z;
    const tryMove = (dx: number, dz: number): boolean => {
      if ((dx === 0 && dz === 0) || !boxFree(ctx.world, p.x + dx, p.y, p.z + dz, r, state.height)) return false;
      p.x += dx;
      p.z += dz;
      const len = Math.hypot(dx, dz), nx = dx / len, nz = dz / len, into = v.x * nx + v.z * nz;
      if (into < 0) {
        v.x -= nx * into;
        v.z -= nz * into;
      }
      return true;
    };
    if (!tryMove(sx, sz) && !tryMove(sx, 0)) tryMove(0, sz);
  }

  const hooks: PlayerHooks = {
    onEvent(kind: MoveEventKind, value: number): void {
      switch (kind) {
        case 'jump':
          ctx.audio.play('jump', 0.9, 0.96 + Math.random() * 0.08);
          fx().burst({ position: feetPos(), color: DUST, count: 6, speed: 2.2, life: 0.35, size: 0.14, gravity: 0.4, glow: false });
          move('jump');
          break;
        case 'doubleJump':
          ctx.audio.play('doubleJump');
          fx().shockwave(feetPos(), QI_CYAN, 1.5, 0.28);
          fx().burst({ position: feet, color: QI_CYAN, count: 12, speed: 3.5, life: 0.4, size: 0.12, gravity: 0, glow: true, direction: v1.set(0, -1, 0), spread: 0.7 });
          move('doubleJump');
          break;
        case 'dashJump':
          ctx.audio.play('jump', 1, 0.8);
          ctx.audio.play('doubleJump', 0.8, 0.85);
          fx().shockwave(feetPos(), QI_GOLD, 2.4, 0.3);
          fx().burst({ position: feet, color: QI_GOLD, count: 16, speed: 5, life: 0.45, size: 0.13, gravity: 0.1, glow: true });
          rig.addShake(0.14);
          move('dashJump');
          break;
        case 'dash':
          ctx.audio.play('dash', 1, 0.95 + Math.random() * 0.1);
          v1.copy(state.dashDirection).multiplyScalar(-1);
          fx().burst({ position: state.centerPosition(v2), color: QI_CYAN, count: 16, speed: 7, life: 0.35, size: 0.14, gravity: 0, glow: true, direction: v1, spread: 0.35 });
          rig.addShake(0.1);
          move('dash');
          break;
        case 'dashRefused':
          ctx.audio.play('ui', 0.7, 0.45);
          move('dashFail');
          break;
        case 'land':
          rig.onLand(value);
          if (value > 4) {
            const k = Math.min(1, value / 30);
            ctx.audio.play('land', 0.45 + k * 0.75, 1.1 - k * 0.35);
            fx().burst({ position: feetPos(), color: DUST, count: Math.round(6 + k * 18), speed: 2 + k * 5, life: 0.5, size: 0.16, gravity: 0.5, glow: false, direction: up, spread: 0.95 });
            if (value > 20) {
              rig.addShake(Math.min(0.5, (value - 14) / 60));
              fx().shockwave(feet, DUST, 1.5 + k * 2, 0.3);
            }
            move('land');
          }
          break;
        case 'wallRun':
          ctx.audio.play('wallRun');
          move('wallRun');
          break;
        case 'wallKick': {
          ctx.audio.play('wallKick');
          const n = motion.lastWallNormal;
          v2.set(state.position.x - n.x * 0.4, state.position.y + 0.5, state.position.z - n.z * 0.4);
          fx().burst({ position: v2, color: QI_CYAN, count: 12, speed: 4.5, life: 0.35, size: 0.12, gravity: 0.2, glow: true, direction: v1.copy(n), spread: 0.6 });
          rig.addShake(0.08);
          move('wallKick');
          break;
        }
        case 'grapple':
          ctx.audio.play('grappleFire');
          ctx.audio.play('grappleLatch');
          tether.latch(state.grappleAnchor, avatar.handWorld);
          rig.addShake(0.08);
          move('grapple');
          break;
        case 'grappleMiss':
          ctx.audio.play('grappleFire', 0.7, 0.8);
          tether.miss(motion.grappleMissPoint, avatar.handWorld);
          break;
        case 'grappleRelease':
        case 'grappleArrive':
          ctx.audio.play('grappleRelease');
          tether.release();
          break;
        case 'grappleJump':
          ctx.audio.play('grappleRelease');
          ctx.audio.play('doubleJump', 1, 1.15);
          tether.release();
          fx().shockwave(state.centerPosition(v2), QI_GOLD, 2.2, 0.3);
          fx().burst({ position: v2, color: QI_GOLD, count: 18, speed: 6, life: 0.45, size: 0.13, gravity: 0, glow: true });
          rig.addShake(0.16);
          move('grappleJump');
          break;
        case 'flyOn':
          ctx.audio.play('swordSummon');
          sword.summon();
          move('flyOn');
          break;
        case 'flyOff':
          ctx.audio.play('swordDismiss');
          sword.dismiss();
          move('flyOff');
          break;
        case 'boostOn':
          ctx.audio.play('boost');
          rig.addShake(0.12);
          move('boost');
          break;
        default:
          break;
      }
    },
  };

  /** Start of the crosshair ray at the player's depth + its direction (fresh look angles). */
  function refreshAim(): void {
    lookDirection(state.yaw, state.pitch, aimDir);
    rig.aimDir.copy(aimDir);
    rig.aimStart(aimStart);
  }

  function updateCrosshair(): void {
    const start = rig.aimStart(v1);
    const d = rig.aimDir;
    const range = ctx.tuning.grappleRange;
    const hit = ctx.world.raycast(start.x, start.y, start.z, d.x, d.y, d.z, range + 6);
    let ok = false;
    if (hit && hit.distance > 1e-4) {
      const dist = Math.hypot(hit.px - state.position.x, hit.py - (state.position.y + GRAPPLE_CHEST_HEIGHT), hit.pz - state.position.z);
      ok = dist <= range && dist >= GRAPPLE_RELEASE_DIST + 0.6;
    }
    ctx.game.crosshair.grappleInRange = ok;
  }

  /** Continuous, state-driven particles (wall-run sparks, sprint dust). */
  function ambientFx(dt: number): void {
    if (state.mode === 'wallrun') {
      wallFxTimer -= dt;
      if (wallFxTimer <= 0) {
        wallFxTimer = 0.05;
        const n = state.wallNormal;
        v2.set(state.position.x - n.x * 0.32, state.position.y + 0.1, state.position.z - n.z * 0.32);
        fx().burst({ position: v2, color: QI_CYAN, count: 2, speed: 2.5, life: 0.3, size: 0.1, gravity: 0.3, glow: true, direction: v1.copy(n), spread: 0.6 });
      }
    } else if (state.onGround && !state.flying && state.horizontalSpeed() > ctx.tuning.runSpeed * 1.2) {
      runDustTimer -= dt;
      if (runDustTimer <= 0) {
        runDustTimer = 0.06;
        fx().burst({ position: feetPos(), color: DUST, count: 2, speed: 1.5, life: 0.35, size: 0.14, gravity: 0.2, glow: false });
      }
    }
  }

  /** Re-place camera + visuals immediately (after teleport / setLook / respawn). */
  function snapVisuals(): void {
    motion.visualYOffset = 0;
    rig.snap(0);
    refreshAim();
    avatar.setFacing(state.yaw);
    sword.sync();
    updateCrosshair();
  }

  function respawn(): void {
    physicsReleaseGrapple(state, undefined, true);
    tether.hide();
    if (state.flying) {
      state.flying = false;
      state.flyBoosting = false;
    }
    state.position.copy(landmarks.spawn);
    state.yaw = Number.isFinite(landmarks.spawnYaw) ? landmarks.spawnYaw : 0;
    state.pitch = -0.08;
    resetMotion(state);
    physicsUnstuck(state, ctx.world);
    state.hp = state.maxHp;
    state.qi = state.maxQi;
    state.stamina = Math.max(1, Math.round(ctx.tuning.staminaPips));
    state.hurtTimer = 1.2; // brief spawn protection
    state.strain = 0;
    state.stagger = 0;
    state.shieldLock = 0;
    snapVisuals();
    fx().flash(state.centerPosition(v2), QI_CYAN, 3, 0.4);
    fx().shockwave(feetPos(), QI_CYAN, 3, 0.5);
    ctx.events.emit('playerRespawn', {});
  }

  const player: IPlayer = {
    state,
    object: avatar.root,
    wardrobe: avatar,
    rig: avatar,

    update(dt: number): void {
      if (!(dt > 0) || !Number.isFinite(dt)) dt = 0;
      const input = ctx.input;

      // ---- look
      rig.applyMouseLook();
      refreshAim();

      // ---- command
      const axes = input.moveAxes();
      cmd.moveX = axes.x;
      cmd.moveY = axes.y;
      cmd.jumpPressed = input.pressed('Space');
      cmd.jumpHeld = input.down('Space');
      cmd.dashPressed = input.pressed('ShiftLeft') || input.pressed('ShiftRight');
      cmd.boostHeld = input.down('ShiftLeft') || input.down('ShiftRight');
      cmd.descendHeld = input.down('ControlLeft') || input.down('ControlRight') || input.down('KeyZ');
      cmd.grapplePressed = input.pressed('KeyE') && !ctx.game.interactPrompt;
      cmd.flyTogglePressed = input.pressed('KeyF');
      cmd.aimOrigin = aimStart;
      cmd.aimDir = aimDir;

      // ---- simulate
      if (dt > 0) {
        before.copy(state.position);
        stepPlayer(state, cmd, ctx.world, ctx.tuning, dt, hooks);
        doorPass();
        // A loose prop that lies where the body now stands is shoved aside (it has no collision of its own).
        ctx.voxel?.loose.nudge(state.position.x, state.position.y, state.position.z, state.radius, state.height);
      }

      // ease out the stair-step visual offset
      motion.visualYOffset = Math.max(-1.3, Math.min(1.3, motion.visualYOffset)) * Math.exp(-16 * dt);
      if (Math.abs(motion.visualYOffset) < 1e-3) motion.visualYOffset = 0;

      // ---- camera, avatar, ability visuals
      rig.update(dt, motion.visualYOffset);
      if (input.mouseDown(0) || input.mouseDown(2)) attackFacing = 0.45;
      else attackFacing = Math.max(0, attackFacing - dt);
      faceYawFor = Math.max(0, faceYawFor - dt);
      const time = ctx.game.time;
      avatar.update({
        dt, time,
        visualYOffset: motion.visualYOffset,
        fade: rig.avatarFade,
        facingLook: state.shieldActive || attackFacing > 0,
        facingYaw: faceYawFor > 0 ? faceYawTo : null,
        steering: cmd.moveX !== 0 || cmd.moveY !== 0,
        cameraRoll: rig.roll,
      });
      tether.update(dt, time, avatar.handWorld);
      sword.update(dt, time, motion.visualYOffset, rig.roll);
      ambientFx(dt);
      updateCrosshair();
    },

    getAimRay(): AimRay {
      return { origin: rig.aimOrigin.clone(), direction: rig.aimDir.clone() };
    },

    getAimPoint(maxDist: number, out: Vector3 = new Vector3()): Vector3 {
      return rig.getAimPoint(Number.isFinite(maxDist) ? Math.max(0, maxDist) : 0, out);
    },

    applyImpulse(impulse: Vector3): void {
      physicsImpulse(state, impulse);
    },

    damage(amount: number, from?: Vector3): void {
      if (!(amount > 0) || state.hurtTimer > 0 || state.hp <= 0) return;
      if (state.wardTime > 0) amount *= 1 - Math.min(1, Math.max(0, state.ward));
      if (!(amount > 0)) return;
      state.hp = Math.max(0, state.hp - amount);
      state.hurtTimer = HURT_INVULNERABILITY;
      ctx.audio.play('hurt');
      rig.addShake(Math.min(0.6, 0.2 + amount / 80));
      fx().burst({ position: state.centerPosition(v2), color: 0xff5a3c, count: 10, speed: 4, life: 0.35, size: 0.12, gravity: 0.3, glow: true });
      if (from) {
        // small knock away from the source
        v1.set(state.position.x - from.x, 0, state.position.z - from.z);
        const l = v1.length();
        if (l > 1e-3) physicsImpulse(state, v1.multiplyScalar(Math.min(7, 2 + amount * 0.12) / l).setY(2.5));
      }
      ctx.events.emit('playerDamaged', { amount, hp: state.hp });
      if (state.hp <= 0) respawn();
    },

    heal(amount: number): void {
      if (!(amount > 0)) return;
      state.hp = Math.min(state.maxHp, state.hp + amount);
    },

    teleport(position: Vector3, yaw?: number, pitch?: number): void {
      if (!Number.isFinite(position.x + position.y + position.z)) return;
      physicsReleaseGrapple(state, undefined, true);
      tether.hide();
      state.position.copy(position);
      if (yaw !== undefined && Number.isFinite(yaw)) state.yaw = yaw;
      if (pitch !== undefined && Number.isFinite(pitch)) state.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, pitch));
      resetMotion(state);
      physicsUnstuck(state, ctx.world);
      snapVisuals();
    },

    faceLook(seconds = 0.45): void {
      attackFacing = Math.max(attackFacing, seconds);
    },

    faceYaw(yaw: number, seconds = 0.3): void {
      if (!Number.isFinite(yaw)) return;
      faceYawTo = yaw;
      faceYawFor = Math.max(faceYawFor, seconds);
    },

    setLook(yaw: number, pitch: number): void {
      if (Number.isFinite(yaw)) state.yaw = yaw;
      if (Number.isFinite(pitch)) state.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, pitch));
      rig.snap(motion.visualYOffset);
      refreshAim();
      updateCrosshair();
    },

    fireGrapple(): boolean {
      refreshAim();
      return physicsFireGrapple(state, ctx.world, ctx.tuning, aimStart, aimDir, hooks);
    },

    releaseGrapple(): void {
      physicsReleaseGrapple(state, hooks);
    },

    toggleFlyingSword(force?: boolean): void {
      setFlying(state, force === undefined ? !state.flying : force, hooks);
    },

    addShake(amount: number): void {
      rig.addShake(amount);
    },

    unstuck(): void {
      if (physicsUnstuck(state, ctx.world)) {
        physicsReleaseGrapple(state, hooks, true);
        tether.hide();
      }
    },

    respawn,
  };

  snapVisuals();
  return player;
}
