/**
 * Slot 1 — sword slash. Instant-response 3-hit combo: each click throws a glowing crescent
 * arc in the aim direction (alternating sweep, third hit bigger and near-vertical), hits
 * masters in a ~110 degree cone, cuts enemy projectiles out of the air, and gives a light
 * forward lunge. The third hit also launches a short-range qi crescent wave.
 *
 * Destruction tier 0 (see CRATER in combatMath): no hit of the combo ever removes a voxel. A
 * blade or wave that meets stone throws sparks, dust and an impact ring, and the wall stays whole.
 */
import * as THREE from 'three';
import { flatForward, lookDirection } from '../types';
import type { CombatKit } from './kit';
import { aimQuaternion, makeArcMaterial } from './ArcFx';
import type { Projectile } from './Projectiles';
import { CRATER, inCone } from './combatMath';
import { QI_CYAN, WHITE_HOT } from './gfx';
import { IMPACT } from './impact';

const CADENCE = 0.28;
const COMBO_RESET = 0.9;
const RANGE = 4.8;
const COS_HALF_CONE = Math.cos((110 / 2) * (Math.PI / 180));
const ARC_TIME = 0.18;
const LUNGE = 3;
const WAVE_SPEED = 36;
const WAVE_LIFE = 0.42;
/** How far along the stroke a wall is close enough to be struck by the blade itself. */
const WALL_REACH = 3.6;
/** Scars of light a blade leaves on stone (drawn on the surface, fading; the stone is untouched). */
const SCARS = 6;
const SCAR_LIFE = 0.6;
/** A long thin diamond in the XY plane, 1 x 1: scaled to the length and width of the cut. */
const SCAR_GEO = (() => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0, -0.5, 0, 0.5, 0, 0, 0, 0.5, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
})();

interface Scar {
  core: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  glow: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  life: number;
}

export class Slash {
  /** Seconds until the next slash may start. */
  cooldown = 0;
  private combo = 0;
  private sinceSlash = 99;
  /** While > 0 the live arc keeps cutting projectiles that fly into it. */
  private cutTimer = 0;
  private readonly cutDir = new THREE.Vector3();

  private readonly scars: Scar[] = [];
  private scarCursor = 0;
  private readonly scarX = new THREE.Vector3();
  private readonly scarY = new THREE.Vector3();
  private readonly scarBasis = new THREE.Matrix4();
  private readonly scarAlong = new THREE.Vector3();
  private readonly scarPos = new THREE.Vector3();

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

    const scarMesh = (hex: number) => {
      const m = new THREE.Mesh(SCAR_GEO, new THREE.MeshBasicMaterial({
        color: hex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      }));
      m.visible = false;
      m.frustumCulled = false;
      m.renderOrder = 7;
      kit.ctx.scene.add(m);
      return m;
    };
    for (let i = 0; i < SCARS; i++) this.scars.push({ core: scarMesh(0xffffff), glow: scarMesh(QI_CYAN), life: 0 });
  }

  /** Lay a fading line of light on the surface at `at` (normal `n`), along the stroke `along`. */
  private scar(at: THREE.Vector3, n: THREE.Vector3, along: THREE.Vector3, length: number): void {
    // The stroke's direction flattened onto the surface; any in-plane direction if it met it head on.
    const x = this.scarX.copy(along).addScaledVector(n, -along.dot(n));
    if (x.lengthSq() < 1e-4) x.set(n.y, n.z, n.x).addScaledVector(n, -(n.y * n.x + n.z * n.y + n.x * n.z));
    if (x.lengthSq() < 1e-4) x.set(1, 0, 0);
    x.normalize();
    const y = this.scarY.crossVectors(n, x).normalize();
    this.scarBasis.makeBasis(x, y, n);
    const sc = this.scars[this.scarCursor];
    this.scarCursor = (this.scarCursor + 1) % SCARS;
    sc.life = SCAR_LIFE;
    for (const m of [sc.core, sc.glow]) {
      m.quaternion.setFromRotationMatrix(this.scarBasis);
      m.position.copy(at).addScaledVector(n, m === sc.core ? 0.03 : 0.02);
      m.visible = true;
    }
    sc.core.scale.set(length, 0.14, 1);
    sc.glow.scale.set(length * 1.15, 0.55, 1);
    sc.core.material.opacity = 1;
    sc.glow.material.opacity = 0.55;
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
    ctx.game.swingAge = 0;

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
      m.takeDamage(dmg, { crit: finisher, from: this.chest, impulse: this.fwd, source: 'player', weight: finisher ? 'finisher' : 'medium', strain: finisher ? 22 : 14, side });
      ctx.voxel.fx.flash(m.position, WHITE_HOT, 1.4, 0.12);
      hits++;
    }
    // --- cut enemy projectiles out of the air (now, and while the arc is alive).
    hits += projectiles.destroyEnemyInCone(this.chest, this.dir, RANGE, COS_HALF_CONE);
    this.cutTimer = ARC_TIME;
    this.cutDir.copy(this.dir);
    if (hits > 0) {
      this.onHit(finisher);
      ctx.game.hitStop = Math.max(ctx.game.hitStop, IMPACT.hitStop[finisher ? 'finisher' : 'medium'] * ctx.tuning.hitStopScale);
    }
    this.strikeWall(finisher, finisher ? Math.PI / 2 - 0.2 : side * 0.62);

    if (finisher) this.launchWave();
    return true;
  }

  /** The blade meets stone: sparks off the surface, a puff of dust and a ring. Nothing is carved. */
  private strikeWall(finisher: boolean, roll: number): void {
    const { ctx, projectiles } = this.kit;
    const c = this.chest, d = this.dir;
    const hit = ctx.world.raycast(c.x, c.y, c.z, d.x, d.y, d.z, WALL_REACH);
    if (!hit) return;
    const n = this.fwd.set(hit.nx, hit.ny, hit.nz);
    if (n.lengthSq() < 1e-6) n.copy(d).negate();
    const at = this.v.set(hit.px, hit.py, hit.pz).addScaledVector(n, 0.12);
    // The cut itself: a line of light across the face of the stone, lying the way the blade swept.
    const right = this.scarAlong.set(-d.z, 0, d.x);
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
    right.normalize().multiplyScalar(Math.cos(roll));
    right.y += Math.sin(roll);
    // (`at` floats a little off the stone for the sparks; the cut sits on the face itself.)
    this.scar(this.scarPos.set(hit.px, hit.py, hit.pz), n, right, finisher ? 2.6 : 1.9);
    // Sparks skitter off the surface and back at the swordsman; a puff of stone dust hangs on it.
    projectiles.emitBurst(at, WHITE_HOT, finisher ? 22 : 12, finisher ? 14 : 10, 0.34, 0.11, 0.8, n, 1.1);
    projectiles.emitBurst(at, QI_CYAN, finisher ? 10 : 5, 7, 0.28, 0.13, 0.3, n, 0.8);
    const fx = ctx.voxel.fx;
    fx.burst({ position: at, color: 0xb8b0a4, count: finisher ? 9 : 5, speed: 2, life: 0.7, size: 0.45, gravity: 0.1, glow: false });
    // (A small flash: a big one hid the wall it was meant to show being struck.)
    fx.flash(at, WHITE_HOT, finisher ? 0.9 : 0.6, 0.08);
    if (finisher) fx.shockwave(at, QI_CYAN, 2.2, 0.25);
    ctx.audio.play('hit', finisher ? 0.5 : 0.35, 1.7);
    ctx.player.addShake(finisher ? 0.12 : 0.06);
  }

  private onHit(big: boolean): void {
    const ctx = this.kit.ctx;
    ctx.game.crosshair.hitMarker = 0.15;
    ctx.audio.play('hit', 1, big ? 0.85 : 1);
    ctx.player.addShake(big ? 0.22 : 0.12);
  }

  /** Third combo hit: a flying qi crescent. It cuts foes and bursts into sparks on stone (no crater). */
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
      craterRadius: CRATER.swordWave,
      splashRadius: 2.4,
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

    for (const sc of this.scars) {
      if (sc.life <= 0) continue;
      sc.life -= dt;
      if (sc.life <= 0) sc.core.visible = sc.glow.visible = false;
      else {
        const k = sc.life / SCAR_LIFE;
        sc.core.material.opacity = Math.min(1, k * k * 2.5);
        sc.glow.material.opacity = 0.55 * k;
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
    for (const sc of this.scars) {
      sc.life = 0;
      sc.core.visible = sc.glow.visible = false;
    }
  }
}
