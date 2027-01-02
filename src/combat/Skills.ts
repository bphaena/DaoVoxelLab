/**
 * The three Qi skills taught by the Dojo Master (plan §4.4). All cost Qi and run on their own
 * cooldowns, independent of the hotbar:
 *
 *   C  Qi Shockwave Slam   a snap leap, then the slam: a radial shock (r 7) that pops everything
 *                          around the caster into the air and hurls it outward, with hit-stop, a
 *                          screen thump and glowing cracks across the ground. From the air or the
 *                          flying sword it is a meteor dive.
 *   V  Crescent Sword Wave a wide piercing crescent that cuts through everything on its line.
 *   Q  Thunder Palm        a short cone of force: light damage, huge knockback.
 *
 * Destruction tier 0 (see CRATER in combatMath): none of the three removes a voxel. The ground
 * under a slam cracks with light and throws dust; the floor itself stays whole.
 *
 * `ctx.game.skills.unlocked` is written by the village (Master Shen teaches them); the Feel
 * Tuner's "Unlock All Skills" switch overrides it for sandbox testing.
 */
import * as THREE from 'three';
import { lookDirection } from '../types';
import type { CombatKit } from './kit';
import { aimQuaternion, makeArcMaterial } from './ArcFx';
import type { Projectile } from './Projectiles';
import { BLOCK_POWER, CRATER, blastFalloff, inCone, slamKnock } from './combatMath';
import { QI_CYAN, QI_GOLD, WHITE_HOT } from './gfx';
import { lightMove, type Move } from './anim';
import { statsOf } from './weapons/classes';

export const SKILL_KEYS = ['KeyC', 'KeyV', 'KeyQ'] as const;
export const SKILL_NAMES = ['Qi Shockwave Slam', 'Crescent Sword Wave', 'Thunder Palm'] as const;
export const SKILL_COST = [30, 20, 15] as const;
export const SKILL_COOLDOWN = [6, 2.5, 4] as const;

export const SLAM_RADIUS = 7;
export const SLAM_DAMAGE = 60;
/** The windup: a short, sharp leap. The dive starts after SLAM_RISE seconds at the latest. */
const SLAM_LEAP = 12.5;
const SLAM_RISE = 0.24;
const SLAM_DIVE = 50;
const CRACKS = 9;
const CRACK_SEGS = 6;
const BRANCH_SEGS = 3;
const CRACK_LIFE = 1.7;
/** The slam's ground wave: a bright band racing out to the edge of the blast along the floor. */
const WAVE_RING_LIFE = 0.42;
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
  /** Glowing cracks left on the ground by a slam (light only: no voxel is touched). */
  private readonly cracks: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly crackGlow: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly crackAxis = new THREE.Vector3();
  private crackLife = 0;
  /** Ground wave of a slam: flat rings on the floor, so the reach of the blast is plain to see. */
  private readonly slamRing: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private readonly slamRingGlow: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private slamRingLife = 0;
  private slamRingRadius = 1;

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
    const crackMesh = (hex: number) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(CRACKS * (CRACK_SEGS + BRANCH_SEGS) * 6 * 3), 3));
      return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
        color: hex, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      }));
    };
    this.cracks = crackMesh(0xffffff);
    this.crackGlow = crackMesh(QI_CYAN);
    const ringMesh = (hex: number, inner: number, opacity: number) => {
      const m = new THREE.Mesh(new THREE.RingGeometry(inner, 1, 72), new THREE.MeshBasicMaterial({
        color: hex, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      }));
      m.rotation.x = -Math.PI / 2;
      return m;
    };
    this.slamRing = ringMesh(0xffffff, 0.93, 1);
    this.slamRingGlow = ringMesh(QI_CYAN, 0.72, 0.6);
    for (const o of [this.forks, this.forkGlow, this.cracks, this.crackGlow, this.slamRing, this.slamRingGlow]) {
      o.visible = false;
      o.frustumCulled = false;
      o.renderOrder = 7;
      kit.ctx.scene.add(o);
    }
  }

  /** Top of the ground in a column near height `y` (the surface the cracks are drawn on). */
  private groundY(x: number, y: number, z: number): number {
    const world = this.kit.ctx.world;
    const y0 = Math.floor(y) + 2;
    for (let k = y0; k >= y0 - 5; k--) if (world.isSolidAt(x, k + 0.5, z) && !world.isSolidAt(x, k + 1.5, z)) return k + 1;
    return y;
  }

  /** Jagged cracks of light radiating over the ground from a slam. They follow steps and slopes. */
  private rollCracks(at: THREE.Vector3, radius: number): void {
    const core = this.cracks.geometry.getAttribute('position') as THREE.BufferAttribute;
    const glow = this.crackGlow.geometry.getAttribute('position') as THREE.BufferAttribute;
    const ax = this.crackAxis;
    const lift = 0.05;
    let k = 0;
    const seg = (px: number, py: number, pz: number, nx: number, ny: number, nz: number, w0: number, w1: number) => {
      // The ribbon lies flat: its width runs across the crack, in the ground plane.
      ax.set(-(nz - pz), 0, nx - px);
      if (ax.lengthSq() < 1e-8) ax.set(1, 0, 0);
      ax.normalize();
      ribbon(core, k, px, py, pz, nx, ny, nz, ax, 0.06 * w0, 0.06 * w1);
      ribbon(glow, k, px, py, pz, nx, ny, nz, ax, 0.26 * w0, 0.26 * w1);
      k += 6;
    };
    for (let c = 0; c < CRACKS; c++) {
      let ang = (c / CRACKS) * Math.PI * 2 + Math.random() * 0.5;
      const len = radius * (0.62 + Math.random() * 0.36);
      const step = len / CRACK_SEGS;
      let px = at.x + Math.cos(ang) * 0.5, pz = at.z + Math.sin(ang) * 0.5;
      let py = this.groundY(px, at.y, pz) + lift;
      const branchAt = 2 + Math.floor(Math.random() * 2);
      for (let s = 1; s <= CRACK_SEGS; s++) {
        ang += (Math.random() - 0.5) * 0.7;
        const nx = px + Math.cos(ang) * step, nz = pz + Math.sin(ang) * step;
        const ny = this.groundY(nx, py, nz) + lift;
        seg(px, py, pz, nx, ny, nz, 1 - 0.85 * ((s - 1) / CRACK_SEGS), 1 - 0.85 * (s / CRACK_SEGS));
        if (s === branchAt) {
          // One thinner side crack forking off.
          let ba = ang + (Math.random() < 0.5 ? -1 : 1) * (0.6 + Math.random() * 0.5);
          let bx = nx, by = ny, bz = nz;
          for (let b = 1; b <= BRANCH_SEGS; b++) {
            ba += (Math.random() - 0.5) * 0.6;
            const ex = bx + Math.cos(ba) * step * 0.8, ez = bz + Math.sin(ba) * step * 0.8;
            const ey = this.groundY(ex, by, ez) + lift;
            seg(bx, by, bz, ex, ey, ez, 0.55 * (1 - (b - 1) / BRANCH_SEGS), 0.55 * (1 - b / BRANCH_SEGS));
            bx = ex; by = ey; bz = ez;
          }
        }
        px = nx; py = ny; pz = nz;
      }
    }
    core.needsUpdate = true;
    glow.needsUpdate = true;
    this.crackLife = CRACK_LIFE;
    this.cracks.visible = this.crackGlow.visible = true;
    this.cracks.material.opacity = 1;
    this.crackGlow.material.opacity = 0.85;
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

  /** The move a skill is cast with: a cut of the weapon in hand, or an open palm with anything else out. */
  private castMove(step: number): Move {
    const { ctx, hand } = this.kit;
    return ctx.game.activeSlot === 0 && hand ? lightMove(statsOf(hand).cls, step) : lightMove('unarmed', 2);
  }

  private startSlam(): void {
    const { ctx, held } = this.kit;
    const state = ctx.player.state;
    this.slamFrom = state.position.y;
    held.play(this.castMove(0), 0.42);
    ctx.audio.play('boost', 0.9, 1.5);
    if (state.flying) ctx.player.toggleFlyingSword(false);
    if (state.onGround) {
      // A snap leap straight up (momentum killed, so it reads as a windup): the slam is the landing.
      ctx.player.applyImpulse(this.v.set(-state.velocity.x * 0.7, SLAM_LEAP - state.velocity.y, -state.velocity.z * 0.7));
      this.slam = 'rise';
      this.slamTimer = SLAM_RISE;
      ctx.voxel.fx.shockwave(state.position, QI_CYAN, 2.6, 0.2);
      ctx.voxel.fx.shockwave(state.position, WHITE_HOT, 1.4, 0.14);
      this.kit.projectiles.emitBurst(state.position, QI_CYAN, 14, 7, 0.3, 0.16, 0, this.up, 0.9);
      ctx.player.addShake(0.12);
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

    // Everything in the ring is popped into the air and hurled straight out from the caster.
    let hits = 0;
    const targets = projectiles.targets;
    for (let k = targets.length - 1; k >= 0; k--) {
      const m = targets[k];
      if (!m || !m.alive) continue;
      const d = Math.max(0, m.position.distanceTo(at) - m.hitRadius);
      const f = blastFalloff(d, radius);
      if (f <= 0) continue;
      const push = slamKnock(at, m.position, f, meteor ? 1.2 : 1, this.v);
      m.takeDamage(Math.max(1, Math.round(damage * (0.45 + 0.55 * f))), { crit: f > 0.7, from: at, impulse: push, source: 'player' });
      ctx.voxel.fx.flash(m.position, WHITE_HOT, 1.5, 0.12);
      hits++;
    }
    projectiles.destroyEnemyInCone(at, this.up, radius, -1);

    // Power against hardness: the ring strikes the floor it lands on, one melee blow per voxel.
    // Planks and tiles crack and give; earth takes nothing.
    let removed = 0;
    const R = BLOCK_POWER.slam.radius, fx0 = Math.floor(state.position.x), fy0 = Math.floor(state.position.y - 0.5), fz0 = Math.floor(state.position.z);
    for (let dx = -R; dx <= R; dx++)
      for (let dz = -R; dz <= R; dz++)
        if (dx * dx + dz * dz <= R * R && ctx.voxel.chip(fx0 + dx, fy0, fz0 + dz, BLOCK_POWER.slam.power).result === 'broken') removed++;
    ctx.events.emit('explosion', { position: at.clone(), radius: CRATER.slam, removed, source: 'player' });
    // Loose props in the ring (stools, tables, crates, barrels) are thrown outwards; none breaks.
    ctx.voxel.loose.slam(at, radius);
    const fx = ctx.voxel.fx;
    this.rollCracks(at, radius);
    this.slamRingRadius = radius;
    this.slamRingLife = WAVE_RING_LIFE;
    for (const o of [this.slamRing, this.slamRingGlow]) {
      o.position.set(at.x, this.groundY(at.x, at.y, at.z) + 0.06, at.z);
      o.scale.setScalar(0.6);
      o.visible = true;
    }
    // Three rings: a white-hot snap, the wide Qi wave, and a slower outer swell.
    fx.shockwave(at, WHITE_HOT, radius * 0.55, 0.22);
    fx.shockwave(at, QI_CYAN, radius * 1.1, 0.4);
    fx.shockwave(this.dir.set(at.x, at.y + 0.5, at.z), QI_CYAN, radius * 1.45, 0.55);
    // (A small, short flash: a bigger one swallowed the caster whole for a fifth of a second.)
    fx.flash(at, QI_CYAN, radius * 0.36, 0.13);
    // Dust and Qi sparks are thrown up in two rings around the caster and blown outward, not
    // dumped on their head (the caster has to stay readable in the middle of their own blast).
    const spokes = 12;
    for (let i = 0; i < spokes; i++) {
      const a = (i / spokes) * Math.PI * 2;
      const cx = Math.cos(a), cz = Math.sin(a);
      const out = this.v.set(cx, 0.4, cz).normalize();
      this.dir.set(at.x + cx * 2, at.y, at.z + cz * 2);
      fx.burst({ position: this.dir, color: 0xcdbf9a, count: 5, speed: 10, life: 0.85, size: 0.75, gravity: 0.25, glow: false, direction: out, spread: 0.4 });
      projectiles.emitBurst(this.dir, QI_CYAN, 4, 15, 0.5, 0.2, 0.2, out, 0.4);
      // Chips of light kicked straight up off the cracks further out.
      this.dir.set(at.x + cx * radius * 0.55, at.y, at.z + cz * radius * 0.55);
      projectiles.emitBurst(this.dir, WHITE_HOT, 3, 9, 0.45, 0.13, 1.2, this.up, 0.5);
    }
    ctx.audio.play('explosion', 1, meteor ? 0.7 : 0.95);
    ctx.audio.play('land', 1, 0.5);
    ctx.audio.play('hit', 0.7, 0.55);
    ctx.player.addShake(meteor ? 1 : 0.9);
    // The caster sticks the landing.
    ctx.player.applyImpulse(this.v.set(-state.velocity.x, 0, -state.velocity.z));
    // A beat of frozen time on every landing sells the weight; longer when it connects.
    ctx.game.hitStop = Math.max(ctx.game.hitStop, hits > 0 ? 0.12 : 0.06);
    if (hits > 0) ctx.game.crosshair.hitMarker = 0.2;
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
      radius: 1.25 * wide, damage: WAVE_DAMAGE * this.kit.swordMult, craterRadius: CRATER.crescentWave, splashRadius: 2.7, color: QI_CYAN,
      life: WAVE_RANGE / WAVE_SPEED, pierce: true,
    });
    held.play(this.castMove(1), 0.3);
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
    held.play(lightMove('unarmed', 2), 0.3);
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

    if (this.crackLife > 0) {
      this.crackLife -= dt;
      if (this.crackLife <= 0) this.cracks.visible = this.crackGlow.visible = false;
      else {
        // White-hot for a moment, then the glow lingers and dies.
        const k = this.crackLife / CRACK_LIFE;
        this.cracks.material.opacity = Math.min(1, k * k * 2.2);
        this.crackGlow.material.opacity = Math.min(0.85, Math.pow(k, 0.8) * 1.1);
      }
    }

    if (this.slamRingLife > 0) {
      this.slamRingLife -= dt;
      if (this.slamRingLife <= 0) this.slamRing.visible = this.slamRingGlow.visible = false;
      else {
        // Out fast, easing to a stop at the edge of the blast; bright until the last third.
        const t = 1 - this.slamRingLife / WAVE_RING_LIFE;
        const e = 1 - (1 - t) * (1 - t) * (1 - t);
        const r = 0.6 + (this.slamRingRadius - 0.6) * e;
        this.slamRing.scale.setScalar(r);
        this.slamRingGlow.scale.setScalar(r);
        const fade = Math.min(1, (1 - t) * 3);
        this.slamRing.material.opacity = fade;
        this.slamRingGlow.material.opacity = 0.6 * fade;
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
    this.crackLife = 0;
    this.cracks.visible = this.crackGlow.visible = false;
    this.slamRingLife = 0;
    this.slamRing.visible = this.slamRingGlow.visible = false;
  }
}
