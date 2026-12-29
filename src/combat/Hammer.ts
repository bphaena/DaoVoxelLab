/**
 * Slot 5 — Repair Hammer. Each swing snaps a chunk of missing blueprint voxels near the
 * aim point back into place (the voxel module's prefab registry does the bookkeeping),
 * with a gold swoosh, pops of gold / cyan sparks at the restored voxels and a toast when
 * a building reaches 100 % again. Hold LMB / R to keep swinging.
 */
import * as THREE from 'three';
import { lookDirection } from '../types';
import type { CombatKit } from './kit';
import { QI_CYAN, QI_GOLD, WHITE_HOT } from './gfx';

const CADENCE = 0.32;
const REACH = 7;
const MAX_BURSTS = 12;
const RANGE_CHECK_INTERVAL = 0.1;

export class Hammer {
  cooldown = 0;
  private rangeTimer = 0;
  private swingSide = 1;
  private readonly aim = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly chest = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly avoid = { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
  private readonly wasDamaged: boolean[] = [];

  constructor(private readonly kit: CombatKit) {}

  cooldownFraction(): number {
    return Math.max(0, Math.min(1, this.cooldown / CADENCE));
  }

  trySwing(): boolean {
    if (this.cooldown > 0) return false;
    const { ctx, arcs, held, projectiles } = this.kit;
    const state = ctx.player.state;
    if (state.hp <= 0) return false;
    this.cooldown = CADENCE;
    const tuning = ctx.tuning;

    // --- swing visual: the held hammer slams + a chunky gold swoosh in front of the player.
    lookDirection(state.yaw, state.pitch, this.dir);
    this.chest.set(state.position.x, state.position.y + 1.1, state.position.z);
    this.swingSide = -this.swingSide;
    arcs.spawn(
      {
        origin: this.chest,
        dir: this.dir,
        roll: Math.PI / 2 + this.swingSide * 0.35,
        radius: 2.6,
        color: QI_GOLD,
        duration: 0.2,
        sweep: 1,
      },
      state.position,
    );
    held.swing('hammer', this.swingSide, 0.24);
    ctx.audio.play('hammerSwing', 1, 0.95 + Math.random() * 0.1);

    // --- repair around the aim point, never inside the player's own body.
    ctx.player.getAimPoint(REACH, this.aim);
    const r = state.radius + 0.05;
    const a = this.avoid;
    a.minX = state.position.x - r;
    a.maxX = state.position.x + r;
    a.minY = state.position.y;
    a.maxY = state.position.y + state.height + 0.05;
    a.minZ = state.position.z - r;
    a.maxZ = state.position.z + r;
    const prefabs = ctx.voxel.prefabs;
    const list = prefabs.prefabs;
    // Remember which prefabs were damaged before this swing (bounds overlap, so "contains a
    // restored voxel" alone cannot tell which building was actually completed).
    const wasDamaged = this.wasDamaged;
    wasDamaged.length = list.length;
    for (let i = 0; i < list.length; i++) wasDamaged[i] = prefabs.integrity(list[i].id) < 1 - 1e-9;
    const restored = prefabs.repairNear(
      this.aim.x,
      this.aim.y,
      this.aim.z,
      tuning.hammerRadius,
      Math.max(1, Math.round(tuning.hammerVoxelsPerSwing)),
      a,
    );
    if (restored.length === 0) {
      // Whiff: a small puff where the hammer lands so the swing still has weight.
      projectiles.emitBurst(this.aim, WHITE_HOT, 4, 2.5, 0.25, 0.1, 0.4, null, 1);
      return true;
    }

    // --- the satisfying pop.
    const fx = ctx.voxel.fx;
    const stride = Math.max(1, Math.ceil(restored.length / MAX_BURSTS));
    let n = 0;
    for (let i = 0; i < restored.length && n < MAX_BURSTS; i += stride, n++) {
      const vox = restored[i];
      this.v.set(vox.x + 0.5, vox.y + 0.5, vox.z + 0.5);
      projectiles.emitBurst(this.v, n % 3 === 2 ? QI_CYAN : QI_GOLD, 6, 3.5, 0.5, 0.16, -0.15, this.up, 0.9);
    }
    fx.shockwave(this.aim, QI_GOLD, Math.max(1.5, tuning.hammerRadius * 0.9), 0.3);
    fx.flash(this.aim, QI_GOLD, 1.8, 0.14);
    ctx.audio.play('repairPop', 1, 0.9 + Math.min(0.5, restored.length / 180) + Math.random() * 0.08);
    ctx.player.addShake(0.12);
    ctx.game.crosshair.hitMarker = 0.15;
    ctx.events.emit('repair', { voxels: restored, position: this.aim.clone() });

    // Any prefab that this swing brought back to 100 % gets its moment.
    let toasts = 0;
    for (let i = 0; i < list.length && toasts < 2; i++) {
      const p = list[i];
      if (!wasDamaged[i] || prefabs.integrity(p.id) < 1 - 1e-9) continue;
      toasts++;
      ctx.hud.toast(`${p.name.toUpperCase()} RESTORED`, '#ffd36b');
      ctx.audio.play('repairComplete');
      // Celebrate at the swing point (prefab bounds can be huge, e.g. ground regions).
      fx.shockwave(this.aim, QI_GOLD, 7, 0.7);
      projectiles.emitBurst(this.aim, QI_GOLD, 50, 9, 1.1, 0.22, -0.1, this.up, 1);
    }

    // Safety: a voxel may have regrown around the player.
    ctx.player.unstuck();
    return true;
  }

  update(dt: number): void {
    this.cooldown = Math.max(0, this.cooldown - dt);
    // Crosshair hint: damaged prefab voxels within reach of the aim point (hammer slot only).
    this.rangeTimer -= dt;
    if (this.rangeTimer <= 0) {
      this.rangeTimer = RANGE_CHECK_INTERVAL;
      this.refreshRange();
    }
  }

  /** Recompute `crosshair.hammerInRange` right now. */
  refreshRange(): void {
    const ctx = this.kit.ctx;
    let inRange = false;
    if (ctx.game.activeSlot === 4) {
      ctx.player.getAimPoint(REACH, this.aim);
      inRange =
        ctx.voxel.prefabs.missingNear(this.aim.x, this.aim.y, this.aim.z, ctx.tuning.hammerRadius, 1).length > 0;
    }
    ctx.game.crosshair.hammerInRange = inRange;
  }

  reset(): void {
    this.cooldown = 0;
    this.kit.ctx.game.crosshair.hammerInRange = false;
  }
}
