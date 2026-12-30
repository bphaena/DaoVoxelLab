/**
 * Slot 1 — sword slash. Instant-response 3-hit combo: each click throws a glowing crescent
 * arc in the aim direction (alternating sweep, third hit bigger and near-vertical), hits
 * masters in a ~110 degree cone, cuts enemy projectiles out of the air, and gives a light
 * forward lunge. The third hit also launches a short-range qi crescent wave that chips a
 * small voxel crater where it lands.
 */
import * as THREE from 'three';
import { flatForward, lookDirection } from '../types';
import type { CombatKit } from './kit';
import { aimQuaternion, makeArcMaterial } from './ArcFx';
import type { Projectile } from './Projectiles';
import { inCone } from './combatMath';
import { QI_CYAN, WHITE_HOT } from './gfx';

const CADENCE = 0.28;
const COMBO_RESET = 0.9;
const RANGE = 4.8;
const COS_HALF_CONE = Math.cos((110 / 2) * (Math.PI / 180));
const ARC_TIME = 0.18;
const LUNGE = 3;
const WAVE_SPEED = 36;
const WAVE_LIFE = 0.42;
const WAVE_CRATER = 1.6;

export class Slash {
  /** Seconds until the next slash may start. */
  cooldown = 0;
  private combo = 0;
  private sinceSlash = 99;
  /** While > 0 the live arc keeps cutting projectiles that fly into it. */
  private cutTimer = 0;
  private readonly cutDir = new THREE.Vector3();

  private readonly dir = new THREE.Vector3();
  private readonly chest = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly fwd = new THREE.Vector3();

  // Crescent wave visual riding on its projectile.
  private readonly waveMesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private wave: Projectile | null = null;
  private waveSerial = 0;

  constructor(private readonly kit: CombatKit) {
    this.waveMesh = new THREE.Mesh(kit.arcs.crescent, makeArcMaterial(QI_CYAN));
    this.waveMesh.visible = false;
    this.waveMesh.frustumCulled = false;
    this.waveMesh.renderOrder = 7;
    this.waveMesh.material.uniforms.uProgress.value = 0.6; // whole crescent lit
    kit.ctx.scene.add(this.waveMesh);
  }

  cooldownFraction(): number {
    return Math.max(0, Math.min(1, this.cooldown / CADENCE));
  }

  /** Try to slash now. Returns true if a slash started. */
  tryFire(): boolean {
    if (this.cooldown > 0) return false;
    const { ctx, arcs, held, projectiles } = this.kit;
    const state = ctx.player.state;
    if (state.hp <= 0) return false;

    if (this.sinceSlash > COMBO_RESET) this.combo = 0;
    const step = this.combo;
    const finisher = step === 2;
    this.combo = (this.combo + 1) % 3;
    this.sinceSlash = 0;
    this.cooldown = CADENCE;

    lookDirection(state.yaw, state.pitch, this.dir);
    this.chest.set(state.position.x, state.position.y + 1.15, state.position.z);

    // --- visual: crescent arc. Alternate the sweep; the finisher is a big overhead cleave.
    const side: 1 | -1 = step === 1 ? -1 : 1;
    arcs.spawn(
      {
        origin: this.chest,
        dir: this.dir,
        roll: finisher ? Math.PI / 2 - 0.2 : side * 0.62,
        radius: finisher ? 4.6 : 3.7,
        color: QI_CYAN,
        duration: finisher ? ARC_TIME * 1.25 : ARC_TIME,
        sweep: side,
      },
      state.position,
    );
    held.swing('slash', side, 0.2);
    ctx.audio.play('slash', 1, finisher ? 0.8 : 1 + step * 0.12);
    ctx.player.addShake(finisher ? 0.14 : 0.06);

    // Sparks thrown off the blade along the stroke.
    this.v.copy(this.chest).addScaledVector(this.dir, 2.2);
    projectiles.emitBurst(this.v, QI_CYAN, finisher ? 16 : 9, 9, 0.28, 0.13, 0.1, this.dir, 0.7);

    // --- light forward lunge on the ground.
    if (state.onGround && !state.flying) {
      ctx.player.applyImpulse(flatForward(state.yaw, this.fwd).multiplyScalar(LUNGE));
    }

    // --- hits: masters in range + cone.
    const dmg = ctx.tuning.slashDamage * this.kit.swordMult * (finisher ? 1.6 : 1);
    let hits = 0;
    const targets = projectiles.targets;
    for (let i = targets.length - 1; i >= 0; i--) {
      const m = targets[i];
      if (!m || !m.alive) continue;
      const to = this.v.subVectors(m.position, this.chest);
      if (to.length() - m.hitRadius > RANGE) continue;
      if (!inCone(this.dir, to, COS_HALF_CONE, m.hitRadius + 1.2)) continue;
      // Knock the victim back along the stroke (the finisher launches).
      this.fwd.copy(this.dir).setY(0);
      if (this.fwd.lengthSq() > 1e-6) this.fwd.normalize();
      this.fwd.multiplyScalar(finisher ? 8 : 4.5).setY(finisher ? 4.5 : 2.2);
      m.takeDamage(dmg, { crit: finisher, from: this.chest, impulse: this.fwd, source: 'player' });
      ctx.voxel.fx.flash(m.position, WHITE_HOT, 1.4, 0.12);
      hits++;
    }
    // --- cut enemy projectiles out of the air (now, and while the arc is alive).
    hits += projectiles.destroyEnemyInCone(this.chest, this.dir, RANGE, COS_HALF_CONE);
    this.cutTimer = ARC_TIME;
    this.cutDir.copy(this.dir);
    if (hits > 0) this.onHit(finisher);

    if (finisher) this.launchWave();
    return true;
  }

  private onHit(big: boolean): void {
    const ctx = this.kit.ctx;
    ctx.game.crosshair.hitMarker = 0.15;
    ctx.audio.play('hit', 1, big ? 0.85 : 1);
    ctx.player.addShake(big ? 0.22 : 0.12);
  }

  /** Third combo hit: a flying qi crescent that carves a small crater where it lands. */
  private launchWave(): void {
    const { ctx, projectiles } = this.kit;
    this.v.copy(this.chest).addScaledVector(this.dir, 1.0);
    const vel = this.fwd.copy(this.dir).multiplyScalar(WAVE_SPEED);
    const p = projectiles.spawn({
      kind: 'wave',
      team: 'player',
      position: this.v,
      velocity: vel,
      radius: 0.5,
      damage: ctx.tuning.slashDamage * 0.5 * this.kit.swordMult,
      craterRadius: WAVE_CRATER,
      color: QI_CYAN,
      life: WAVE_LIFE,
    });
    if (!p) return;
    this.wave = p;
    this.waveSerial = p.serial;
    aimQuaternion(this.dir, Math.PI / 2 - 0.2, this.waveMesh.quaternion);
    this.waveMesh.scale.setScalar(1.9);
    this.waveMesh.visible = true;
  }

  update(dt: number): void {
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.sinceSlash += dt;

    if (this.cutTimer > 0) {
      this.cutTimer -= dt;
      const state = this.kit.ctx.player.state;
      this.chest.set(state.position.x, state.position.y + 1.15, state.position.z);
      if (this.kit.projectiles.destroyEnemyInCone(this.chest, this.cutDir, RANGE, COS_HALF_CONE) > 0) {
        this.onHit(false);
      }
    }

    // Crescent wave mesh follows its projectile; the arc sits ahead of the core, bulging forward.
    const w = this.wave;
    if (w && w.active && w.serial === this.waveSerial) {
      this.v.copy(w.velocity);
      if (this.v.lengthSq() > 1e-6) this.v.normalize();
      this.waveMesh.position.copy(w.position).addScaledVector(this.v, -1.5);
      this.waveMesh.material.uniforms.uOpacity.value = Math.min(1, w.life / 0.12 + 0.25);
    } else if (this.waveMesh.visible) {
      this.waveMesh.visible = false;
      this.wave = null;
    }
  }

  reset(): void {
    this.cooldown = 0;
    this.combo = 0;
    this.cutTimer = 0;
    this.waveMesh.visible = false;
    this.wave = null;
  }
}
