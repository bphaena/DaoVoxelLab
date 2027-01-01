/**
 * Slot 5 — Repair Hammer. Each swing snaps a chunk of missing blueprint voxels near the
 * aim point back into place (the voxel module's prefab registry does the bookkeeping),
 * with a gold swoosh, pops of gold / cyan sparks at the restored voxels and a toast when
 * a building reaches 100 % again. Hold LMB / R to keep swinging.
 *
 * The same swing puts shattered furniture (micro-props) back together: each prop within the
 * hammer's radius pops back whole and counts as `field.repairCost` voxels of repair work.
 *
 * Whatever the swing has left after that makes cracked blocks whole again (`Durability.healNear`).
 */
import * as THREE from 'three';
import type { VoxelRecord } from '../types';
import type { CombatKit } from './kit';
import { QI_CYAN, QI_GOLD, WHITE_HOT } from './gfx';

const CADENCE = 0.32;
/** How far along the aim ray the hammer can reach (generous: roof craters are repairable from the street). */
const REACH = 12;
const MAX_BURSTS = 18;
const RANGE_CHECK_INTERVAL = 0.1;
/** Shattered props one swing can put back. */
const PROPS_PER_SWING = 3;
/** Cracked blocks one voxel of swing budget makes whole (mending a crack is lighter work than placing a block). */
const CRACKS_PER_VOXEL = 4;

export class Hammer {
  cooldown = 0;
  private rangeTimer = 0;
  private readonly toCam = new THREE.Vector3();
  private swingSide = 1;
  private readonly aim = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly avoid = { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
  private readonly wasDamaged: boolean[] = [];
  private readonly boxMin = { x: 0, y: 0, z: 0 };
  private readonly boxMax = { x: 0, y: 0, z: 0 };

  constructor(private readonly kit: CombatKit) {}

  cooldownFraction(): number {
    return Math.max(0, Math.min(1, this.cooldown / CADENCE));
  }

  trySwing(): boolean {
    if (this.cooldown > 0) return false;
    const { ctx, held, projectiles } = this.kit;
    const state = ctx.player.state;
    if (state.hp <= 0) return false;
    this.cooldown = CADENCE;
    const tuning = ctx.tuning;

    // --- swing visual: the held hammer slams. No blade arc here (it reads as a sword slash); the
    // repair pop at the impact point carries the hit.
    this.swingSide = -this.swingSide;
    held.swing('hammer', this.swingSide, 0.24);
    ctx.audio.play('hammerSwing', 1, 0.95 + Math.random() * 0.1);

    // --- repair around the aim point, never inside the player's own body.
    this.findRepairPoint();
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
    const placed = prefabs.repairNear(
      this.aim.x,
      this.aim.y,
      this.aim.z,
      tuning.hammerRadius,
      Math.max(1, Math.round(tuning.hammerVoxelsPerSwing)),
      a,
    );
    // Furniture in reach comes back too. Each prop joins the swing's tally as a handful of voxel
    // records at the prop itself, so the sparks and the repair credit treat it like placed blocks.
    const field = ctx.voxel.props;
    const mended = field.restoreNear(this.aim.x, this.aim.y, this.aim.z, tuning.hammerRadius, PROPS_PER_SWING, a);
    let restored: VoxelRecord[] = placed;
    if (mended.length > 0) {
      restored = placed.slice();
      for (const prop of mended) {
        const c = field.centerOf(prop.id);
        for (let k = 0; k < field.repairCost; k++) {
          const cell = prop.cells.length > 0 ? prop.cells[k % prop.cells.length] : { x: Math.floor(c.x), y: Math.floor(c.y), z: Math.floor(c.z) };
          restored.push({ x: cell.x, y: cell.y, z: cell.z, id: ctx.world.getBlock(cell.x, cell.y, cell.z) });
        }
      }
    }
    // What is left of the swing mends cracked blocks: lighter work, and no repair credit.
    const budget = Math.max(1, Math.round(tuning.hammerVoxelsPerSwing)) - restored.length;
    const healed = budget > 0 ? ctx.voxel.durability.healNear(this.aim, tuning.hammerRadius, budget * CRACKS_PER_VOXEL) : 0;
    if (restored.length === 0 && healed > 0) {
      projectiles.emitBurst(this.aim, QI_GOLD, 9, 3.4, 0.5, 0.2, -0.15, this.up, 0.9);
      ctx.voxel.fx.shockwave(this.aim, QI_GOLD, Math.max(1.2, tuning.hammerRadius * 0.6), 0.25);
      ctx.audio.play('repairPop', 0.7, 1.1 + Math.random() * 0.08);
      return true;
    }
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
      // Spawn just outside the restored block on the camera's side: sparks born at the voxel centre
      // would be hidden inside the block that has just snapped back.
      this.v.set(vox.x + 0.5, vox.y + 0.5, vox.z + 0.5);
      this.toCam.subVectors(ctx.camera.position, this.v);
      const len = this.toCam.length();
      if (len > 1e-3) this.v.addScaledVector(this.toCam, 0.8 / len);
      projectiles.emitBurst(this.v, n % 3 === 2 ? QI_CYAN : QI_GOLD, 9, 4.2, 0.75, 0.26, -0.15, this.up, 0.9);
    }
    fx.shockwave(this.aim, QI_GOLD, Math.max(1.5, tuning.hammerRadius * 0.9), 0.3);
    fx.flash(this.aim, QI_GOLD, Math.max(2.2, tuning.hammerRadius * 0.8), 0.22);
    ctx.audio.play('repairPop', 1, 0.9 + Math.min(0.5, restored.length / 180) + Math.random() * 0.08);
    ctx.player.addShake(0.12);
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

  /**
   * Set `this.aim` to the repair centre: the point along the aim ray (walking out from the
   * camera) with the most missing blueprint voxels within the hammer radius. A crater is a
   * hole, so the plain aim point would sail through it into the building; walking the ray
   * finds the damage the crosshair is actually passing over. Falls back to the aim point.
   * Shattered furniture and cracked blocks count as damage too. Returns true if damage is in reach.
   */
  private findRepairPoint(): boolean {
    const ctx = this.kit.ctx;
    const prefabs = ctx.voxel.prefabs;
    const radius = ctx.tuning.hammerRadius;
    ctx.player.getAimPoint(REACH, this.aim);
    const ray = ctx.player.getAimRay();
    const o = ray.origin, d = ray.direction;
    // Distance from the camera to the aim point bounds the walk (the aim point already stops at solids).
    const maxT = Math.hypot(this.aim.x - o.x, this.aim.y - o.y, this.aim.z - o.z);
    if (!(maxT > 0) || !Number.isFinite(maxT)) return false;
    // Pick the sample along the ray that covers the most damage (not merely the first one that
    // grazes a crater's rim), so each swing fills a satisfying chunk.
    const SAMPLE_CAP = 48;
    const field = ctx.voxel.props;
    const durability = ctx.voxel.durability, lo = this.boxMin, hi = this.boxMax;
    const crackedAt = (x: number, y: number, z: number): number => {
      if (durability.size === 0) return 0;
      lo.x = x - radius, lo.y = y - radius, lo.z = z - radius;
      hi.x = x + radius, hi.y = y + radius, hi.z = z + radius;
      return Math.ceil(durability.crackedInBox(lo, hi) / CRACKS_PER_VOXEL);
    };
    const damageAt = (x: number, y: number, z: number): number =>
      Math.min(SAMPLE_CAP, prefabs.missingNear(x, y, z, radius, SAMPLE_CAP).length + field.shatteredNear(x, y, z, radius).length * field.repairCost + crackedAt(x, y, z));
    let best = damageAt(this.aim.x, this.aim.y, this.aim.z);
    for (let t = Math.min(2, maxT); t <= maxT + 1e-3 && best < SAMPLE_CAP; t += 1) {
      const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
      const n = damageAt(x, y, z);
      if (n > best) {
        best = n;
        this.aim.set(x, y, z);
      }
    }
    return best > 0;
  }

  /** Recompute `crosshair.hammerInRange` right now. */
  refreshRange(): void {
    const ctx = this.kit.ctx;
    let inRange = false;
    if (ctx.game.activeSlot === 4) {
      inRange = this.findRepairPoint();
    }
    ctx.game.crosshair.hammerInRange = inRange;
  }

  reset(): void {
    this.cooldown = 0;
    this.kit.ctx.game.crosshair.hammerInRange = false;
  }
}
