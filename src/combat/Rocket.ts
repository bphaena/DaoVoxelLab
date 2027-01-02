/**
 * Slot 4 — the Qi launcher. Fires a fast glowing energy rocket from the launcher's muzzle at the
 * crosshair point. The projectile system does the rest on impact: a real 3D voxel crater, splash
 * damage, and the rocket-jump impulse (aim at your feet).
 *
 * Three tiers (weapons/classes.ts): the Bamboo Fire-Tube is the rocket the game has always had
 * (its radius, damage and speed are the Feel Tuner's); the Bronze Qi Cannon and the Dragon-Maw
 * Siege Launcher hit harder, reload slower and cost Qi. With no launcher equipped the slot is empty.
 */
import * as THREE from 'three';
import { flatForward, flatRight, lookDirection } from '../types';
import type { CombatKit } from './kit';
import { QI_CYAN, QI_GOLD, WHITE_HOT } from './gfx';
import { toolMove } from './anim';
import { LAUNCHER_STATS, isLauncher, type LauncherStats } from './weapons/classes';

const LIFETIME = 4;
const AIM_DISTANCE = 220;

export class Rocket {
  cooldown = 0;
  private lastCooldown = 0.55;
  private readonly look = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly chest = new THREE.Vector3();
  private readonly muzzle = new THREE.Vector3();
  private readonly aim = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly vel = new THREE.Vector3();
  private readonly kick = new THREE.Vector3();

  constructor(private readonly kit: CombatKit) {}

  cooldownFraction(): number {
    return Math.max(0, Math.min(1, this.cooldown / this.lastCooldown));
  }

  tryFire(): boolean {
    if (this.cooldown > 0) return false;
    const { ctx, projectiles, held } = this.kit;
    const state = ctx.player.state;
    if (state.hp <= 0) return false;
    const key = this.kit.launcher;
    if (!isLauncher(key)) {
      this.cooldown = 0.5;
      ctx.hud.toast('No launcher equipped', '#ffb3a1');
      return false;
    }
    const L: LauncherStats = LAUNCHER_STATS[key];
    const t1 = LAUNCHER_STATS.qi_launcher_t1;
    if (state.qi < L.qi) {
      this.cooldown = 0.4;
      ctx.hud.toast('Not enough Qi', '#ffb3a1');
      return false;
    }
    if (L.qi > 0) {
      state.qi -= L.qi;
      state.qiRegenCooldown = Math.max(state.qiRegenCooldown, 0.8);
    }
    this.cooldown = this.lastCooldown = L.cooldown;

    lookDirection(state.yaw, state.pitch, this.look);
    flatRight(state.yaw, this.right);
    this.chest.set(state.position.x, state.position.y + 1.25, state.position.z);

    // Muzzle sits a little right of and ahead of the chest — unless a wall is in the way,
    // in which case the rocket starts at the chest so it can never spawn inside voxels.
    // (The model's own muzzle when it has one and the body is squared up to the shot.)
    this.muzzle.copy(this.chest).addScaledVector(this.right, 0.32).addScaledVector(this.look, 0.55);
    const socket = held.muzzle(this.aim);
    if (socket && socket.distanceToSquared(this.muzzle) < 1.2 * 1.2) this.muzzle.copy(socket);
    if (
      !ctx.world.lineOfSight(this.chest.x, this.chest.y, this.chest.z, this.muzzle.x, this.muzzle.y, this.muzzle.z)
    ) {
      this.muzzle.copy(this.chest);
    }

    // Fly toward the crosshair point so shots land where the player is looking. If that
    // point is too close / behind the muzzle (camera collision), fall back to the look vector.
    ctx.player.getAimPoint(AIM_DISTANCE, this.aim);
    this.dir.subVectors(this.aim, this.muzzle);
    const dist = this.dir.length();
    if (!(dist > 0.6) || !Number.isFinite(dist) || this.dir.dot(this.look) / dist < 0.2) this.dir.copy(this.look);
    else this.dir.multiplyScalar(1 / dist);

    // The Feel Tuner's rocket numbers are the Fire-Tube's; the bigger launchers scale from them.
    const tn = ctx.tuning;
    this.vel.copy(this.dir).multiplyScalar(Math.max(5, tn.rocketSpeed * (L.speed / t1.speed)));
    const p = projectiles.spawn({
      kind: 'rocket',
      team: 'player',
      position: this.muzzle,
      velocity: this.vel,
      radius: 0.3 * (L.blastRadius / t1.blastRadius),
      damage: tn.rocketDamage * (L.damage / t1.damage),
      craterRadius: tn.rocketBlastRadius * (L.blastRadius / t1.blastRadius),
      blockPower: L.blockPower,
      color: QI_CYAN,
      life: LIFETIME,
      explodeOnExpire: true,
    });
    if (!p) return false;

    // Juice: muzzle flash, sparks, thump, recoil.
    ctx.audio.play('rocketFire');
    ctx.voxel.fx.flash(this.muzzle, QI_CYAN, 1.6, 0.12);
    projectiles.emitBurst(this.muzzle, QI_GOLD, 12, 9, 0.3, 0.14, 0.1, this.dir, 0.45);
    projectiles.emitBurst(this.muzzle, WHITE_HOT, 6, 4, 0.2, 0.2, 0, this.dir, 0.3);
    ctx.player.addShake(0.16 * L.recoil);
    held.play(toolMove('recoil'), 0.3 * L.recoil);
    if (state.onGround && !state.flying) {
      // Small horizontal recoil kick (kept flat so it never pops you off the ground).
      this.kick.copy(flatForward(state.yaw, this.kick)).multiplyScalar(-1.3 * L.recoil);
      ctx.player.applyImpulse(this.kick);
    }
    return true;
  }

  update(dt: number): void {
    this.cooldown = Math.max(0, this.cooldown - dt);
  }

  reset(): void {
    this.cooldown = 0;
  }
}
