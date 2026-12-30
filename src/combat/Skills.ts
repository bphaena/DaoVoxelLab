/**
 * The three Qi skills taught by the Dojo Master (plan §4.4). All cost Qi and run on their own
 * cooldowns, independent of the hotbar:
 *
 *   C  Qi Shockwave Slam   leap, then slam: radial shock (r 6) with outward knockback and a
 *                          small crater. From the air or the flying sword it is a meteor dive.
 *   V  Crescent Sword Wave a wide piercing crescent that cuts through everything on its line.
 *   Q  Thunder Palm        a short cone of force: light damage, huge knockback, no terrain damage.
 *
 * `ctx.game.skills.unlocked` is written by the village (Master Shen teaches them); the Feel
 * Tuner's "Unlock All Skills" switch overrides it for sandbox testing.
 */
import * as THREE from 'three';
import { lookDirection } from '../types';
import type { CombatKit } from './kit';
import { aimQuaternion, makeArcMaterial } from './ArcFx';
import type { Projectile } from './Projectiles';
import { blastFalloff, inCone } from './combatMath';
import { QI_CYAN, QI_GOLD, WHITE_HOT } from './gfx';

export const SKILL_KEYS = ['KeyC', 'KeyV', 'KeyQ'] as const;
export const SKILL_NAMES = ['Qi Shockwave Slam', 'Crescent Sword Wave', 'Thunder Palm'] as const;
export const SKILL_COST = [30, 20, 15] as const;
export const SKILL_COOLDOWN = [6, 2.5, 4] as const;

export const SLAM_RADIUS = 6;
export const SLAM_DAMAGE = 45;
const SLAM_CRATER = 2;
const SLAM_LEAP = 13.5;
const SLAM_DIVE = 42;
export const WAVE_DAMAGE = 35;
const WAVE_SPEED = 40;
const WAVE_RANGE = 28;
export const PALM_RANGE = 6;
export const PALM_DAMAGE = 15;
const PALM_COS = Math.cos((70 / 2) * (Math.PI / 180));
const THUNDER = 0xb9a4ff;
const FORKS = 6;
const FORK_SEGS = 7;
const FORK_LIFE = 0.22;

/** One flat quad (two triangles) from P to N, `w0`/`w1` half-wide along `ax`, written at vertex `k`. */
function ribbon(
  attr: THREE.BufferAttribute, k: number,
  px: number, py: number, pz: number, nx: number, ny: number, nz: number,
  ax: THREE.Vector3, w0: number, w1: number,
): void {
  const ax0 = ax.x * w0, ay0 = ax.y * w0, az0 = ax.z * w0, ax1 = ax.x * w1, ay1 = ax.y * w1, az1 = ax.z * w1;
  attr.setXYZ(k, px - ax0, py - ay0, pz - az0);
  attr.setXYZ(k + 1, px + ax0, py + ay0, pz + az0);
  attr.setXYZ(k + 2, nx + ax1, ny + ay1, nz + az1);
  attr.setXYZ(k + 3, px - ax0, py - ay0, pz - az0);
  attr.setXYZ(k + 4, nx + ax1, ny + ay1, nz + az1);
  attr.setXYZ(k + 5, nx - ax1, ny - ay1, nz - az1);
}

export class Skills {
  private readonly cd = [0, 0, 0];
  private slam: 'none' | 'rise' | 'dive' = 'none';
  private slamTimer = 0;
  private slamFrom = 0;
  private lockedToast = 0;
  private wave: Projectile | null = null;
  private waveSerial = -1;
  private readonly waveMesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly dir = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();
  private readonly chest = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly forks: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly forkGlow: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly forkFrom = new THREE.Vector3();
  private readonly forkDir = new THREE.Vector3();
  private readonly forkSide = new THREE.Vector3();
  private readonly forkRise = new THREE.Vector3();
  private forkLife = 0;

  constructor(private readonly kit: CombatKit) {
    this.waveMesh = new THREE.Mesh(kit.arcs.crescent, makeArcMaterial(QI_CYAN));
    this.waveMesh.visible = false;
    this.waveMesh.frustumCulled = false;
    this.waveMesh.renderOrder = 7;
    this.waveMesh.material.uniforms.uProgress.value = 0.6;
    kit.ctx.scene.add(this.waveMesh);

    // Each bolt segment is two crossed ribbons (a + in cross-section), so it has real thickness
    // from any angle: a white-hot core inside a wider violet sheath.
    const forkMesh = (hex: number) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(FORKS * FORK_SEGS * 12 * 3), 3));
      return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
        color: hex, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
      }));
    };
    this.forks = forkMesh(0xffffff);
    this.forkGlow = forkMesh(THUNDER);
    for (const o of [this.forks, this.forkGlow]) {
      o.visible = false;
      o.frustumCulled = false;
      o.renderOrder = 7;
      kit.ctx.scene.add(o);
    }
  }

  /** Jagged bolts from the palm out through the cone; re-rolled every frame while they live. */
  private rollForks(): void {
    const core = this.forks.geometry.getAttribute('position') as THREE.BufferAttribute;
    const glow = this.forkGlow.geometry.getAttribute('position') as THREE.BufferAttribute;
    const a = this.forkFrom, d = this.forkDir;
    const side = this.forkSide.crossVectors(d, this.up);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    side.normalize();
    const rise = this.forkRise.crossVectors(side, d).normalize();
    let k = 0;
    for (let f = 0; f < FORKS; f++) {
      // Each fork fans out to its own point on the far rim of the cone.
      const ang = (f / FORKS) * Math.PI * 2 + Math.random() * 0.8;
      const spread = f === 0 ? 0 : 0.42 + Math.random() * 0.25;
      const len = PALM_RANGE * (f === 0 ? 1 : 0.6 + Math.random() * 0.4);
      const ex = Math.cos(ang) * spread * len, ey = Math.sin(ang) * spread * len * 0.6;
      let px = a.x, py = a.y, pz = a.z;
      for (let s = 1; s <= FORK_SEGS; s++) {
        const t = s / FORK_SEGS;
        const jx = s === FORK_SEGS ? 0 : (Math.random() - 0.5) * 0.9, jy = s === FORK_SEGS ? 0 : (Math.random() - 0.5) * 0.7;
        const ox = ex * t + jx, oy = ey * t + jy;
        const nx = a.x + d.x * len * t + side.x * ox + rise.x * oy;
        const ny = a.y + d.y * len * t + side.y * ox + rise.y * oy;
        const nz = a.z + d.z * len * t + side.z * ox + rise.z * oy;
        // Tapering: fat at the palm, a needle at the tip; side forks thinner than the main bolt.
        const thick = f === 0 ? 1 : 0.6;
        const w0 = thick * (1 - 0.75 * ((s - 1) / FORK_SEGS)), w1 = thick * (1 - 0.75 * t);
        for (const ax of [side, rise]) {
          ribbon(core, k, px, py, pz, nx, ny, nz, ax, 0.05 * w0, 0.05 * w1);
          ribbon(glow, k, px, py, pz, nx, ny, nz, ax, 0.17 * w0, 0.17 * w1);
          k += 6;
        }
        px = nx; py = ny; pz = nz;
      }
    }
    core.needsUpdate = true;
    glow.needsUpdate = true;
  }

  unlocked(i: number): boolean {
    const ctx = this.kit.ctx;
    return ctx.tuning.unlockAllSkills >= 0.5 || !!ctx.game.skills.unlocked[i];
  }

  /** Try to cast skill `i` (0 Slam, 1 Wave, 2 Palm). Returns true if it fired. */
  cast(i: number): boolean {
    const ctx = this.kit.ctx, state = ctx.player.state;
    if (state.hp <= 0 || i < 0 || i > 2) return false;
    if (!this.unlocked(i)) {
      if (this.lockedToast <= 0) {
        this.lockedToast = 2.5;
        ctx.hud.toast(`${SKILL_NAMES[i].toUpperCase()} · LEARN IT FROM MASTER SHEN AT THE DOJO`, '#c9c2b0');
        ctx.audio.play('ui', 0.6, 0.6);
      }
      return false;
    }
    if (this.cd[i] > 0 || (i === 0 && this.slam !== 'none')) return false;
    if (state.qi < SKILL_COST[i]) {
      if (this.lockedToast <= 0) {
        this.lockedToast = 1.5;
        ctx.hud.toast('NOT ENOUGH QI', '#8fd8ff');
      }
      return false;
    }
    state.qi -= SKILL_COST[i];
    state.qiRegenCooldown = 0.8;
    this.cd[i] = SKILL_COOLDOWN[i];
    ctx.player.faceLook(i === 0 ? 0.3 : 0.5);
    if (i === 0) this.startSlam();
    else if (i === 1) this.fireWave();
    else this.firePalm();
    ctx.events.emit('skill', { index: i });
    return true;
  }

  get slamming(): boolean {
    return this.slam !== 'none';
  }

  // ------------------------------------------------------------------ C: slam

  private startSlam(): void {
    const { ctx, held } = this.kit;
    const state = ctx.player.state;
    this.slamFrom = state.position.y;
    held.swing('slash', 1, 0.5);
    ctx.audio.play('boost', 0.8, 1.3);
    if (state.flying) ctx.player.toggleFlyingSword(false);
    if (state.onGround) {
      // Leap first: the slam is the landing.
      ctx.player.applyImpulse(this.v.set(0, SLAM_LEAP - state.velocity.y, 0));
      this.slam = 'rise';
      this.slamTimer = 0.34;
      ctx.voxel.fx.shockwave(state.position, QI_CYAN, 2.2, 0.25);
    } else {
      this.beginDive();
    }
  }

  private beginDive(): void {
    const ctx = this.kit.ctx, state = ctx.player.state;
    this.slam = 'dive';
    this.slamTimer = 3;
    this.slamFrom = Math.max(this.slamFrom, state.position.y);
    ctx.player.applyImpulse(this.v.set(-state.velocity.x * 0.6, -SLAM_DIVE - state.velocity.y, -state.velocity.z * 0.6));
    ctx.audio.play('dash', 0.8, 0.7);
  }

  private updateSlam(dt: number): void {
    if (this.slam === 'none') return;
    const { ctx, projectiles } = this.kit;
    const state = ctx.player.state;
    this.slamTimer -= dt;
    if (state.hp <= 0) {
      this.slam = 'none';
      return;
    }
    if (this.slam === 'rise') {
      if (this.slamTimer <= 0 || state.velocity.y <= 0.5) this.beginDive();
      return;
    }
    // dive: a comet trail, and keep the plunge honest if something slowed it
    state.centerPosition(this.chest);
    projectiles.emitBurst(this.chest, QI_CYAN, 3, 3, 0.3, 0.16, 0, this.up, 0.5);
    if (state.flying) ctx.player.toggleFlyingSword(false);
    if (!state.onGround && state.velocity.y > -SLAM_DIVE * 0.7) ctx.player.applyImpulse(this.v.set(0, -SLAM_DIVE - state.velocity.y, 0));
    if (state.onGround || this.slamTimer <= 0) this.landSlam();
  }

  private landSlam(): void {
    const { ctx, projectiles } = this.kit;
    const state = ctx.player.state;
    this.slam = 'none';
    const fall = Math.max(0, this.slamFrom - state.position.y);
    const meteor = fall > 7;
    const radius = SLAM_RADIUS * (meteor ? 1.25 : 1);
    const damage = SLAM_DAMAGE * this.kit.swordMult * (meteor ? 1.35 : 1);
    const at = this.v2.set(state.position.x, state.position.y + 0.4, state.position.z);

    let hits = 0;
    const targets = projectiles.targets;
    for (let k = targets.length - 1; k >= 0; k--) {
      const m = targets[k];
      if (!m || !m.alive) continue;
      const d = Math.max(0, m.position.distanceTo(at) - m.hitRadius);
      const f = blastFalloff(d, radius);
      if (f <= 0) continue;
      const push = this.v.subVectors(m.position, at).setY(0);
      const l = push.length();
      if (l > 1e-3) push.multiplyScalar((5 + 7 * f) / l);
      else push.set(0, 0, 0);
      push.y = 4 + 4 * f;
      m.takeDamage(Math.max(1, Math.round(damage * (0.4 + 0.6 * f))), { crit: f > 0.8, from: at, impulse: push, source: 'player' });
      hits++;
    }
    projectiles.destroyEnemyInCone(at, this.up, radius, -1);

    const crater = SLAM_CRATER * (meteor ? 1.3 : 1);
    const removed = ctx.voxel.explode(at, crater, { color: QI_CYAN, debrisForce: 9 }).length;
    ctx.events.emit('explosion', { position: at.clone(), radius: crater, removed, source: 'player' });
    const fx = ctx.voxel.fx;
    fx.shockwave(at, QI_CYAN, radius * 1.15, 0.5);
    fx.shockwave(at, WHITE_HOT, radius * 0.6, 0.3);
    // (A small, short flash: a bigger one swallowed the caster whole for a fifth of a second.)
    fx.flash(at, QI_CYAN, radius * 0.38, 0.13);
    // Dust is thrown up in a ring around the caster and blown outward, not dumped on their head
    // (the caster has to stay readable in the middle of their own blast).
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const out = this.v.set(Math.cos(a), 0.35, Math.sin(a)).normalize();
      this.dir.set(at.x + Math.cos(a) * 1.9, at.y, at.z + Math.sin(a) * 1.9);
      projectiles.emitBurst(this.dir, 0xcdbf9a, 4, 9, 0.7, 0.24, 0.9, out, 0.45);
      projectiles.emitBurst(this.dir, QI_CYAN, 3, 12, 0.5, 0.2, 0.2, out, 0.45);
    }
    ctx.audio.play('explosion', 0.9, meteor ? 0.8 : 1.15);
    ctx.audio.play('land', 1, 0.6);
    ctx.player.addShake(meteor ? 1 : 0.75);
    // The landing must not bounce the player out of their own crater.
    ctx.player.applyImpulse(this.v.set(-state.velocity.x, 0, -state.velocity.z));
    if (hits > 0) {
      ctx.game.crosshair.hitMarker = 0.2;
      ctx.game.hitStop = 0.09;
    }
    if (meteor) ctx.hud.toast('METEOR SLAM!', '#6ff2e0');
  }

  // ------------------------------------------------------------------ V: crescent wave

  private fireWave(): void {
    const { ctx, projectiles, held, arcs } = this.kit;
    const state = ctx.player.state;
    lookDirection(state.yaw, state.pitch, this.dir);
    this.chest.set(state.position.x, state.position.y + 1.15, state.position.z);
    const wide = this.kit.swordMult >= 1.75 ? 1.3 : 1; // tier 3: wider wave
    const origin = this.v.copy(this.chest).addScaledVector(this.dir, 1.2);
    const p = projectiles.spawn({
      kind: 'wave', team: 'player', position: origin, velocity: this.v2.copy(this.dir).multiplyScalar(WAVE_SPEED),
      radius: 1.25 * wide, damage: WAVE_DAMAGE * this.kit.swordMult, craterRadius: 1.7, color: QI_CYAN,
      life: WAVE_RANGE / WAVE_SPEED, pierce: true,
    });
    held.swing('slash', -1, 0.3);
    arcs.spawn({ origin: this.chest, dir: this.dir, roll: 0.15, radius: 5.2, color: QI_CYAN, duration: 0.24, sweep: -1 }, state.position);
    ctx.audio.play('slash', 1, 0.6);
    ctx.audio.play('boost', 0.5, 1.6);
    ctx.player.addShake(0.2);
    projectiles.emitBurst(origin, QI_CYAN, 18, 11, 0.35, 0.16, 0, this.dir, 0.6);
    if (!p) return;
    this.wave = p;
    this.waveSerial = p.serial;
    aimQuaternion(this.dir, 0.12, this.waveMesh.quaternion);
    this.waveMesh.scale.setScalar(4.4 * wide);
    this.waveMesh.visible = true;
  }

  // ------------------------------------------------------------------ Q: thunder palm

  private firePalm(): void {
    const { ctx, projectiles, held } = this.kit;
    const state = ctx.player.state;
    lookDirection(state.yaw, state.pitch, this.dir);
    this.chest.set(state.position.x, state.position.y + 1.15, state.position.z);
    const flat = this.v2.copy(this.dir).setY(0);
    if (flat.lengthSq() > 1e-6) flat.normalize();
    let hits = 0;
    const targets = projectiles.targets;
    for (let k = targets.length - 1; k >= 0; k--) {
      const m = targets[k];
      if (!m || !m.alive) continue;
      const to = this.v.subVectors(m.position, this.chest);
      if (to.length() - m.hitRadius > PALM_RANGE) continue;
      if (!inCone(this.dir, to, PALM_COS, m.hitRadius + 1.4)) continue;
      const push = this.v.copy(flat).multiplyScalar(17).setY(8);
      m.takeDamage(PALM_DAMAGE * this.kit.swordMult, { from: this.chest, impulse: push, source: 'player' });
      hits++;
    }
    hits += projectiles.destroyEnemyInCone(this.chest, this.dir, PALM_RANGE, PALM_COS);
    held.swing('slash', 1, 0.25);
    const palm = this.v.copy(this.chest).addScaledVector(this.dir, 1.1);
    const fx = ctx.voxel.fx;
    this.forkFrom.copy(this.chest).addScaledVector(this.dir, 0.7); // from the hand itself
    this.forkDir.copy(this.dir);
    this.forkLife = FORK_LIFE;
    this.rollForks();
    this.forks.visible = this.forkGlow.visible = true;
    fx.flash(palm, THUNDER, 2.6, 0.16);
    fx.shockwave(palm, THUNDER, 3.2, 0.28);
    fx.shockwave(this.v2.copy(this.chest).addScaledVector(this.dir, 3.4), QI_GOLD, 2.4, 0.34);
    projectiles.emitBurst(palm, THUNDER, 30, 20, 0.32, 0.16, 0, this.dir, 0.55);
    projectiles.emitBurst(palm, WHITE_HOT, 14, 26, 0.22, 0.12, 0, this.dir, 0.3);
    ctx.audio.play('parry', 0.7, 0.55);
    ctx.audio.play('dash', 0.9, 0.8);
    ctx.player.addShake(0.35);
    if (hits > 0) {
      ctx.game.crosshair.hitMarker = 0.2;
      ctx.game.hitStop = 0.06;
      ctx.audio.play('hit', 1, 0.7);
    }
  }

  // ------------------------------------------------------------------ frame

  update(dt: number, allowInput: boolean): void {
    const ctx = this.kit.ctx;
    this.lockedToast = Math.max(0, this.lockedToast - dt);
    for (let i = 0; i < 3; i++) {
      this.cd[i] = Math.max(0, this.cd[i] - dt);
      ctx.game.skills.cooldown[i] = this.cd[i] / SKILL_COOLDOWN[i];
    }
    if (allowInput) for (let i = 0; i < 3; i++) if (ctx.input.pressed(SKILL_KEYS[i])) this.cast(i);
    this.updateSlam(dt);

    if (this.forkLife > 0) {
      this.forkLife -= dt;
      if (this.forkLife <= 0) this.forks.visible = this.forkGlow.visible = false;
      else {
        if (dt > 0) this.rollForks();
        const k = this.forkLife / FORK_LIFE;
        this.forks.material.opacity = Math.min(1, k * 1.6);
        this.forkGlow.material.opacity = Math.min(0.75, k * 1.1);
      }
    }

    const w = this.wave;
    if (w && w.active && w.serial === this.waveSerial) {
      this.v.copy(w.velocity);
      if (this.v.lengthSq() > 1e-6) this.v.normalize();
      this.waveMesh.position.copy(w.position).addScaledVector(this.v, -3.4);
      this.waveMesh.material.uniforms.uOpacity.value = Math.min(1, w.life / 0.15 + 0.3);
    } else if (this.waveMesh.visible) {
      this.waveMesh.visible = false;
      this.wave = null;
    }
  }

  reset(): void {
    this.cd.fill(0);
    this.slam = 'none';
    this.waveMesh.visible = false;
    this.wave = null;
    this.forkLife = 0;
    this.forks.visible = this.forkGlow.visible = false;
  }
}
