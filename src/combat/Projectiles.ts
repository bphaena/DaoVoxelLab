/**
 * ProjectileSystem — one pooled, generic projectile simulation for every flying thing in
 * the game: qi rockets, sword crescent waves, fireballs, sky barrage orbs and parried
 * (reflected) shots.
 *
 *  - Sub-stepped motion (never more than ~0.75 units or 1/90 s per step) with an exact
 *    voxel DDA raycast along every step, so nothing tunnels through walls at any frame rate.
 *  - Enemy projectiles test the Qi shield sphere and the player's body capsule;
 *    player / reflected projectiles test the training masters.
 *  - Visuals are pooled too: emissive core + additive halo sprite per projectile, a few
 *    shared PointLights for the nearest projectiles and shrinking telegraph rings for
 *    barrage orbs.
 */
import * as THREE from 'three';
import type { GameContext, BurstOptions, CombatTarget, DamageInfo, ProjectileSpec } from '../types';
import { PLAYER_HEIGHT } from '../player/PlayerState';
import {
  blastFalloff,
  clamp01,
  damp,
  distanceToBodyAxis,
  reflectVelocity,
  rocketJumpImpulse,
  segmentSphere,
  subSteps,
} from './combatMath';
import { QI_GOLD, WHITE_HOT, glowTexture, hdr } from './gfx';
import { type QiBallMaterial, makeQiBallMaterial, qiCometGeometry, setQiBallColor } from './QiBall';

export type { CombatTarget } from '../types';

export type ProjectileKind = ProjectileSpec['kind'];
export type ProjectileTeam = ProjectileSpec['team'];
/**
 * Spawn options (see ProjectileSpec in types.ts). `source` is whoever fired it (the reflect
 * target); `gravity` bends it into a ballistic arc; `craterRadius` 0 = no crater (rockets read
 * tuning live instead); `target` / `airburst` / `flightTime` drive barrage orbs.
 */
export interface ProjectileSpawn extends ProjectileSpec {
  /**
   * A technique's riders (see `techniques/riders.ts`): `shape` may rewrite a blow before it lands
   * on a target, `after` runs once it has. Shots without one strike as they always did.
   */
  rider?: ProjectileRider | null;
}

export interface ProjectileRider {
  /** Shapes the blow, and returns what its damage is multiplied by (a Counter Clash; 0 = the blow is unmade). */
  shape(target: CombatTarget, info: DamageInfo): number;
  after(target: CombatTarget, damage: number): void;
}

/** The projectile a technique's travelling body flies as (a crescent is drawn by its own mesh). */
export const BODY_KIND = { crescent: 'wave', lance: 'orb', orb: 'orb' } as const satisfies Record<string, ProjectileKind>;

export class Projectile {
  active = false;
  /** Bumped on every (re)spawn so holders of a stale reference can tell. */
  serial = 0;
  kind: ProjectileKind = 'rocket';
  team: ProjectileTeam = 'player';
  source: CombatTarget | null = null;
  rider: ProjectileRider | null = null;
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  gravity = 0;
  radius = 0.3;
  damage = 0;
  craterRadius = 0;
  /** Block power of its blast; undefined = the voxel system's default. */
  blockPower: number | undefined = undefined;
  splashRadius = 0;
  color = 0xffffff;
  life = 0;
  age = 0;
  reflected = false;
  reflectDamage = 90;
  pierce = false;
  onReflect: (() => void) | null = null;
  /** Targets a piercing shot has already cut through. */
  readonly pierced: CombatTarget[] = [];
  explodeOnExpire = false;
  homing: CombatTarget | null = null;
  readonly target = new THREE.Vector3();
  hasTarget = false;
  airburst = false;
  flightTime = 1;
  marker = -1;
  trailCarry = 0;
  // pooled visuals (group faces along the velocity: +Z forward, comet tail toward -Z)
  readonly group = new THREE.Group();
  /** Opaque ball (white-hot heart, saturated shell) + comet tail, one mesh. */
  core!: THREE.Mesh<THREE.BufferGeometry, QiBallMaterial>;
  /** Normal-blended coloured aura: keeps the hue readable against bright daylight walls. */
  aura!: THREE.Sprite;
  /** Additive halo: the glow that feeds bloom. */
  halo!: THREE.Sprite;
}

export type ShieldVerdict = 'parry' | 'block';

const MAX_PROJECTILES = 40;
const MAX_MARKERS = 14;
const MAX_LIGHTS = 2;
/** Qi shield sphere radius (shared with the Shield visual). */
export const SHIELD_RADIUS = 1.25;
const BODY_RADIUS = 0.42;
/** Damage of a GOLD-parried projectile when it lands back on its master. */
const REFLECT_DAMAGE = 90;

export class ProjectileSystem {
  readonly pool: Projectile[] = [];
  /** Decides what happens when an enemy projectile touches the raised shield. */
  shieldHandler: ((p: Projectile, point: THREE.Vector3) => ShieldVerdict) | null = null;
  /** Asked when an enemy shot reaches the player's body: true unmakes it (a Counter Clash by a Step). */
  bodyHandler: ((p: Projectile) => boolean) | null = null;
  /** Multiplier on rocket damage (unused for now; sword tempering scales slash + skills). */
  damageMult = 1;

  /** Everything a player / ally projectile can hit (masters, villagers, monsters). */
  readonly targets: CombatTarget[] = [];
  private readonly knock = new THREE.Vector3();
  private readonly root = new THREE.Group();
  private readonly markers: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
  private readonly markerUsed: boolean[] = [];
  private readonly lights: THREE.PointLight[] = [];
  private serialCounter = 1;

  // scratch (no per-frame allocations)
  private readonly p0 = new THREE.Vector3();
  private readonly p1 = new THREE.Vector3();
  private readonly seg = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  private readonly tmp2 = new THREE.Vector3();
  private readonly bodyC = new THREE.Vector3();
  private readonly impulse = new THREE.Vector3();
  private readonly burstPos = new THREE.Vector3();
  private readonly burstDir = new THREE.Vector3();
  private readonly burstBack = new THREE.Vector3();
  private readonly burstOpts: BurstOptions = {
    position: this.burstPos,
    color: 0xffffff,
    count: 1,
    speed: 1,
    life: 0.3,
    size: 0.2,
    gravity: 0,
    glow: true,
  };

  constructor(private readonly ctx: GameContext) {
    this.root.name = 'combat-projectiles';
    ctx.scene.add(this.root);
    const coreGeo = qiCometGeometry();
    for (let i = 0; i < MAX_PROJECTILES; i++) {
      const p = new Projectile();
      p.core = new THREE.Mesh(coreGeo, makeQiBallMaterial());
      p.core.material.uniforms.uSeed.value = i * 1.618;
      p.core.frustumCulled = false; // the tail wobbles in the vertex shader
      p.core.renderOrder = 6;
      const sprite = (blending: THREE.Blending, order: number) => {
        const s = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: glowTexture(),
            color: 0xffffff,
            transparent: true,
            blending,
            depthWrite: false,
            fog: false,
          }),
        );
        s.renderOrder = order;
        return s;
      };
      p.aura = sprite(THREE.NormalBlending, 5);
      p.halo = sprite(THREE.AdditiveBlending, 7);
      p.group.add(p.aura, p.core, p.halo);
      p.group.visible = false;
      this.root.add(p.group);
      this.pool.push(p);
    }
    // Landing rings: a bold outer band + a thin inner one, normal-blended so they stay
    // readable on sunlit sand (an additive ring vanishes there).
    const ringGeo = new THREE.RingGeometry(0.76, 1, 40);
    ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < MAX_MARKERS; i++) {
      const m = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0.9,
          depthWrite: false,
          side: THREE.DoubleSide,
          fog: false,
        }),
      );
      m.visible = false;
      m.renderOrder = 5;
      this.root.add(m);
      this.markers.push(m);
      this.markerUsed.push(false);
    }
    // Lights stay in the scene permanently (intensity 0 when idle) so the lit-material
    // shader programs never need recompiling when a projectile appears.
    for (let i = 0; i < MAX_LIGHTS; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 16, 2);
      this.root.add(l);
      this.lights.push(l);
    }
  }

  register(t: CombatTarget): void {
    if (this.targets.indexOf(t) < 0) this.targets.push(t);
  }

  unregister(t: CombatTarget): void {
    const i = this.targets.indexOf(t);
    if (i >= 0) this.targets.splice(i, 1);
  }

  /** Knockback for a direct projectile hit: along its flight, with a little lift. */
  private knockOf(p: Projectile): THREE.Vector3 {
    const k = this.knock.copy(p.velocity).setY(0);
    const l = k.length();
    if (l > 1e-4) k.multiplyScalar(Math.min(9, 3 + p.damage * 0.08) / l);
    k.y = 2.5;
    return k;
  }

  // ------------------------------------------------------------------ spawn / kill

  spawn(o: ProjectileSpawn): Projectile | null {
    let p: Projectile | null = null;
    for (let i = 0; i < this.pool.length; i++) {
      if (!this.pool[i].active) {
        p = this.pool[i];
        break;
      }
    }
    if (!p) return null;
    if (!Number.isFinite(o.position.x + o.position.y + o.position.z + o.velocity.x + o.velocity.y + o.velocity.z)) {
      return null;
    }
    p.active = true;
    p.serial = this.serialCounter++;
    p.kind = o.kind;
    p.team = o.team;
    p.source = o.source ?? null;
    p.position.copy(o.position);
    p.velocity.copy(o.velocity);
    p.gravity = o.gravity ?? 0;
    p.radius = o.radius;
    p.damage = o.damage;
    p.craterRadius = o.craterRadius;
    p.blockPower = o.blockPower;
    p.splashRadius = o.splashRadius ?? 0;
    p.color = o.color;
    p.life = o.life;
    p.age = 0;
    p.reflected = false;
    p.reflectDamage = o.reflectDamage ?? REFLECT_DAMAGE;
    p.pierce = !!o.pierce;
    p.onReflect = o.onReflect ?? null;
    p.rider = o.rider ?? null;
    p.pierced.length = 0;
    p.explodeOnExpire = !!o.explodeOnExpire;
    p.homing = null;
    p.hasTarget = !!o.target;
    if (o.target) p.target.copy(o.target);
    p.airburst = !!o.airburst;
    p.flightTime = Math.max(0.05, o.flightTime ?? 1);
    p.trailCarry = 0;
    p.marker = -1;
    if (o.target) this.acquireMarker(p);
    p.group.position.copy(p.position);
    this.styleVisual(p);
    p.group.visible = true;
    return p;
  }

  /** Visual scale of the ball relative to the collision radius (rockets are slim darts). */
  private ballScale(p: Projectile): number {
    return p.kind === 'rocket' ? 0.85 : 1;
  }

  private styleVisual(p: Projectile): void {
    // The crescent wave brings its own mesh (Melee.ts); it only keeps a soft halo here.
    const ball = p.kind !== 'wave';
    setQiBallColor(p.core.material, p.color);
    (p.aura.material as THREE.SpriteMaterial).color.setHex(p.color);
    (p.aura.material as THREE.SpriteMaterial).opacity = 0.9;
    (p.halo.material as THREE.SpriteMaterial).color.setHex(p.color);
    (p.halo.material as THREE.SpriteMaterial).opacity = ball ? 0.32 : 0.6;
    p.core.visible = ball;
    p.aura.visible = ball;
    const r = p.radius * this.ballScale(p);
    p.core.scale.set(r, r, p.kind === 'rocket' ? r * 1.7 : r);
    p.aura.scale.setScalar(r * 5.6);
    p.halo.scale.setScalar(p.radius * (ball ? 9 : 4));
    this.orient(p);
  }

  /** Point the group (and so the comet tail) along the velocity. */
  private orient(p: Projectile): void {
    if (p.velocity.lengthSq() < 1e-6) return;
    this.tmp.copy(p.position).add(p.velocity);
    p.group.lookAt(this.tmp);
  }

  private acquireMarker(p: Projectile): void {
    for (let i = 0; i < this.markers.length; i++) {
      if (this.markerUsed[i]) continue;
      this.markerUsed[i] = true;
      p.marker = i;
      const m = this.markers[i];
      m.position.copy(p.target);
      m.position.y += 0.06;
      hdr(p.color, 1.25, m.material.color);
      m.visible = true;
      return;
    }
  }

  private releaseMarker(p: Projectile): void {
    if (p.marker < 0) return;
    this.markerUsed[p.marker] = false;
    this.markers[p.marker].visible = false;
    p.marker = -1;
  }

  kill(p: Projectile): void {
    if (!p.active) return;
    p.active = false;
    p.group.visible = false;
    p.homing = null;
    p.source = null;
    p.onReflect = null;
    p.pierced.length = 0;
    this.releaseMarker(p);
  }

  /** Remove every projectile and marker (town reset, respawn). */
  clear(): void {
    for (let i = 0; i < this.pool.length; i++) this.kill(this.pool[i]);
    for (let i = 0; i < this.lights.length; i++) this.lights[i].intensity = 0;
  }

  activeCount(): number {
    let n = 0;
    for (let i = 0; i < this.pool.length; i++) if (this.pool[i].active) n++;
    return n;
  }

  // ------------------------------------------------------------------ interactions

  /**
   * GOLD parry: turn an enemy projectile into a fast, lightly homing gold shot aimed
   * straight back at the master that fired it.
   */
  reflect(p: Projectile): void {
    const src = p.source && p.source.alive ? p.source : null;
    const speed = Math.max(46, p.velocity.length() * 1.8);
    if (src) reflectVelocity(p.position, src.position, speed, p.velocity);
    else if (p.velocity.lengthSq() > 1e-8) p.velocity.setLength(speed).negate();
    else p.velocity.set(0, speed, 0);
    p.team = 'player';
    p.reflected = true;
    p.homing = src;
    p.gravity = 0;
    p.airburst = false;
    p.hasTarget = false;
    this.releaseMarker(p);
    p.damage = p.reflectDamage;
    p.color = QI_GOLD;
    p.radius = Math.max(p.radius, 0.4) * 1.15;
    // A shot that could not scar the village on the way in cannot on the way back either.
    p.craterRadius = p.craterRadius > 0 ? Math.max(p.craterRadius, 1.5) : 0;
    const cb = p.onReflect;
    p.onReflect = null;
    if (cb) cb();
    p.life = 4;
    p.explodeOnExpire = false;
    this.styleVisual(p);
  }

  /** Small harmless pop where a projectile is destroyed (blocked, slashed). */
  fizzle(p: Projectile, color = p.color): void {
    if (!p.active) return;
    this.emitBurst(p.position, color, 10, 5, 0.35, 0.16, 0.2, null, 1);
    this.kill(p);
  }

  /**
   * Destroy enemy projectiles inside a cone (sword slash). Returns how many were cut.
   */
  destroyEnemyInCone(origin: THREE.Vector3, dir: THREE.Vector3, range: number, cosHalf: number): number {
    let n = 0;
    for (let i = 0; i < this.pool.length; i++) {
      const p = this.pool[i];
      if (!p.active || p.team !== 'enemy') continue;
      const to = this.tmp.subVectors(p.position, origin);
      const d = to.length();
      if (d > range + p.radius) continue;
      if (d > 1.4 && to.dot(dir) / d < cosHalf) continue;
      this.fizzle(p, WHITE_HOT);
      n++;
    }
    return n;
  }

  // ------------------------------------------------------------------ update

  update(dt: number): void {
    if (!(dt > 0)) return;
    const state = this.ctx.player.state;
    const world = this.ctx.world;
    state.centerPosition(this.bodyC);

    for (let i = 0; i < this.pool.length; i++) {
      const p = this.pool[i];
      if (!p.active) continue;
      p.age += dt;
      p.life -= dt;
      const startX = p.position.x, startY = p.position.y, startZ = p.position.z;

      const n = subSteps(p.velocity.length(), dt, 0.75, 1 / 90);
      const h = dt / n;
      for (let s = 0; s < n && p.active; s++) {
        if (p.gravity !== 0) p.velocity.y -= p.gravity * h;
        if (p.homing) {
          if (p.homing.alive) {
            const speed = p.velocity.length();
            reflectVelocity(p.position, p.homing.position, speed, this.tmp);
            p.velocity.lerp(this.tmp, damp(9, h));
            if (p.velocity.lengthSq() > 1e-8) p.velocity.setLength(speed);
          } else p.homing = null;
        }
        this.seg.copy(p.velocity).multiplyScalar(h);
        const segLen = this.seg.length();
        if (!(segLen > 1e-9) || !Number.isFinite(segLen)) {
          if (!Number.isFinite(segLen)) this.kill(p);
          continue;
        }
        this.p0.copy(p.position);
        this.p1.copy(p.position).add(this.seg);

        // --- nearest thing hit along this step: 0 voxel, 1 shield, 2 body, 3 master
        let bestT = 2;
        let what = -1;
        let master: CombatTarget | null = null;
        const hit = world.raycast(this.p0.x, this.p0.y, this.p0.z, this.seg.x, this.seg.y, this.seg.z, segLen);
        if (hit) {
          bestT = clamp01(hit.distance / segLen);
          what = 0;
        }
        // A door leaf stops a bolt and sets off a rocket exactly as a wall does.
        const leaf = this.ctx.voxel.doors?.segmentHit(this.p0.x, this.p0.y, this.p0.z, this.p1.x, this.p1.y, this.p1.z);
        if (leaf && leaf.t < bestT) {
          bestT = leaf.t;
          what = 0;
        }
        if (p.team === 'enemy') {
          if (state.hp > 0) {
            if (state.shieldActive) {
              const t = segmentSphere(this.p0, this.p1, this.bodyC, SHIELD_RADIUS + p.radius);
              if (t >= 0 && t < bestT) {
                bestT = t;
                what = 1;
              }
            }
            // Body capsule approximated by three stacked spheres.
            for (let k = 0; k < 3; k++) {
              this.tmp.set(state.position.x, state.position.y + PLAYER_HEIGHT * (0.22 + 0.28 * k), state.position.z);
              const t = segmentSphere(this.p0, this.p1, this.tmp, BODY_RADIUS + p.radius);
              if (t >= 0 && t < bestT) {
                bestT = t;
                what = 2;
              }
            }
          }
          // A monster's shot also lands on whoever else stands in its way: townsfolk, a cart, its crew.
          if (p.source && p.source.faction === 'monster' && !p.reflected) {
            for (let k = 0; k < this.targets.length; k++) {
              const m = this.targets[k];
              if (!m.alive || (m.faction !== 'villager' && m.faction !== 'caravan')) continue;
              const t = segmentSphere(this.p0, this.p1, m.position, m.hitRadius + p.radius);
              if (t >= 0 && t < bestT) {
                bestT = t;
                what = 3;
                master = m;
              }
            }
          }
        } else {
          for (let k = 0; k < this.targets.length; k++) {
            const m = this.targets[k];
            if (!m.alive || m === p.source && !p.reflected) continue;
            if (p.team === 'ally' && m.faction !== 'monster') continue;
            if (p.pierce && p.pierced.indexOf(m) >= 0) continue;
            const t = segmentSphere(this.p0, this.p1, m.position, m.hitRadius + p.radius);
            if (t >= 0 && t < bestT) {
              bestT = t;
              what = 3;
              master = m;
            }
          }
        }

        if (what < 0) {
          p.position.copy(this.p1);
          // Barrage orbs burst in mid-air once they fall to the altitude they were aimed at.
          if (p.airburst && p.velocity.y < 0 && p.position.y <= p.target.y) this.detonate(p, p.position, true);
          continue;
        }

        p.position.copy(this.p0).addScaledVector(this.seg, bestT);
        if (what === 0) {
          // Step the blast centre a hair out of the surface so the crater bites into the wall.
          this.tmp.copy(p.position).addScaledVector(this.seg, -0.08 / segLen);
          this.detonate(p, this.tmp, false);
        } else if (what === 1) {
          const verdict = this.shieldHandler ? this.shieldHandler(p, p.position) : 'block';
          if (verdict === 'parry') {
            this.reflect(p);
            break; // finish this frame's travel next frame (it now flies the other way)
          }
          this.fizzle(p, p.color);
        } else if (what === 2 && this.bodyHandler?.(p)) {
          this.fizzle(p, p.color);
        } else if (what === 2) {
          this.ctx.player.damage(p.damage, p.position);
          this.ctx.voxel.fx.flash(p.position, p.color, 1.6, 0.18);
          this.emitBurst(p.position, p.color, 14, 6, 0.4, 0.18, 0.3, null, 1);
          this.kill(p);
        } else if (master) {
          if (p.kind === 'rocket') {
            this.detonate(p, p.position, false);
          } else {
            const by = p.team === 'ally' ? 'guard' : p.team === 'enemy' ? 'monster' : 'player';
            const info: DamageInfo = { crit: p.reflected, from: p.position, impulse: this.knockOf(p), source: by };
            const k = p.reflected ? 1 : p.rider?.shape(master, info) ?? 1;
            if (k > 0) {
              if (k > 1) info.crit = true;
              master.takeDamage(p.damage * k, info);
              if (!p.reflected) p.rider?.after(master, p.damage * k);
            }
            if (p.pierce) {
              // A piercing crescent cuts through and keeps flying.
              p.pierced.push(master);
              this.ctx.game.crosshair.hitMarker = 0.15;
              this.ctx.audio.play('hit', 0.8, 1.2);
              this.emitBurst(p.position, p.color, 10, 7, 0.35, 0.18, 0.2, null, 1);
              continue;
            }
            if (p.team === 'player') this.ctx.game.crosshair.hitMarker = 0.15;
            this.ctx.audio.play('hit', p.team === 'enemy' ? 0.5 : 1, p.reflected ? 0.8 : 1.1);
            this.ctx.voxel.fx.flash(p.position, p.color, p.reflected ? 3 : 1.6, 0.2);
            this.emitBurst(p.position, p.color, p.reflected ? 26 : 12, 8, 0.45, 0.2, 0.2, null, 1);
            if (p.reflected) {
              this.ctx.voxel.fx.shockwave(p.position, QI_GOLD, 3.2, 0.35);
              this.ctx.player.addShake(0.25);
            }
            this.kill(p);
          }
        }
      }

      if (!p.active) continue;
      if (p.life <= 0) {
        if (p.explodeOnExpire) this.detonate(p, p.position, true);
        else this.fizzle(p);
        continue;
      }
      this.updateVisual(p, dt, startX, startY, startZ);
    }
    this.updateLights();
  }

  private updateVisual(p: Projectile, dt: number, sx: number, sy: number, sz: number): void {
    p.group.position.copy(p.position);
    const t = this.ctx.game.time;
    this.orient(p);
    p.core.material.uniforms.uTime.value = t;
    const ball = p.kind !== 'wave';
    const r = p.radius * this.ballScale(p);
    // Fireballs / orbs breathe a little so they read as living qi, not billiard balls.
    const pulse = 1 + Math.sin(t * 28 + p.serial) * 0.07;
    p.core.scale.set(r * pulse, r * pulse, p.kind === 'rocket' ? r * 1.7 : r);
    p.aura.scale.setScalar(r * 5.6 * (1 + Math.sin(t * 23 + p.serial * 2.3) * 0.06));
    p.halo.scale.setScalar(p.radius * (ball ? 9 : 4) * (1 + Math.sin(t * 19 + p.serial * 1.7) * 0.07));

    // Trail: embers shed along this frame's travel so fast shots leave a thick, solid streak.
    const moved = Math.hypot(p.position.x - sx, p.position.y - sy, p.position.z - sz);
    const fire = p.kind === 'fireball';
    const spacing = p.kind === 'rocket' ? 0.45 : fire ? 0.5 : 0.65;
    p.trailCarry += moved;
    let guard = 0;
    while (p.trailCarry >= spacing && guard++ < 6) {
      p.trailCarry -= spacing;
      const back = moved > 1e-6 ? Math.min(1, p.trailCarry / moved) : 0;
      this.burstPos.set(
        p.position.x + (sx - p.position.x) * back,
        p.position.y + (sy - p.position.y) * back,
        p.position.z + (sz - p.position.z) * back,
      );
      const o = this.burstOpts;
      o.color = p.reflected ? QI_GOLD : p.color;
      o.count = fire ? 3 : p.kind === 'rocket' ? 2 : 1;
      o.speed = fire ? 1.7 : 0.8;
      o.life = p.kind === 'rocket' ? 0.42 : fire ? 0.55 : 0.4;
      o.size = p.radius * (p.kind === 'rocket' ? 0.75 : fire ? 0.7 : 0.55);
      o.gravity = fire ? -0.15 : 0;
      o.glow = true;
      o.direction = undefined;
      o.spread = undefined;
      this.ctx.voxel.fx.burst(o);
    }
    if (guard >= 6) p.trailCarry = 0;

    // Telegraph ring closes in on the landing point as the orb approaches.
    if (p.marker >= 0) {
      const m = this.markers[p.marker];
      const k = clamp01(p.age / p.flightTime);
      m.scale.setScalar(2.6 - 1.9 * k);
      m.material.opacity = 0.45 + 0.5 * k;
      m.rotation.y = t * 2.5 + p.marker;
    }
    void dt;
  }

  /** Light the scene from the projectiles nearest the camera (pooled, max MAX_LIGHTS). */
  private updateLights(): void {
    const cam = this.ctx.camera.position;
    let a: Projectile | null = null, b: Projectile | null = null;
    let da = Infinity, db = Infinity;
    for (let i = 0; i < this.pool.length; i++) {
      const p = this.pool[i];
      if (!p.active) continue;
      const d = p.position.distanceToSquared(cam);
      if (d < da) {
        b = a;
        db = da;
        a = p;
        da = d;
      } else if (d < db) {
        b = p;
        db = d;
      }
    }
    this.setLight(0, a);
    this.setLight(1, b);
  }

  private setLight(i: number, p: Projectile | null): void {
    const l = this.lights[i];
    if (!l) return;
    if (!p) {
      l.intensity = 0;
      return;
    }
    l.position.copy(p.position);
    l.color.setHex(p.color);
    l.intensity = 12 + p.radius * 22;
  }

  // ------------------------------------------------------------------ detonation

  /**
   * Impact / air-burst. Carves the crater (voxel module spawns debris, dust and the flash),
   * splashes masters (player shots) or the player (enemy shots), applies the rocket-jump
   * impulse and shakes the camera by distance.
   */
  detonate(p: Projectile, point: THREE.Vector3, midAir: boolean): void {
    if (!p.active) return;
    const ctx = this.ctx;
    const state = ctx.player.state;
    const pt = this.tmp2.copy(point);
    const isRocket = p.kind === 'rocket';
    const radius = isRocket ? ctx.tuning.rocketBlastRadius : p.craterRadius;
    const team = p.team;
    const damage = isRocket ? ctx.tuning.rocketDamage * this.damageMult : p.damage;
    const color = p.color;
    const reflected = p.reflected;
    const splash = p.splashRadius;
    const size = p.radius;
    const rider = reflected ? null : p.rider;
    const blockPower = p.blockPower;
    const back = this.burstBack.copy(p.velocity);
    if (back.lengthSq() > 1e-8) back.normalize().negate();
    else back.set(0, 1, 0);
    this.kill(p);

    let removed = 0;
    if (radius > 0 && !(midAir && !isRocket)) {
      removed = ctx.voxel.explode(pt, radius, { color, debrisForce: isRocket ? 15 : 8, power: blockPower }).length;
    } else {
      // No crater (an air-burst, or a shot below the demolition tier): flash, ring and sparks only.
      ctx.voxel.fx.flash(pt, color, Math.max(1.4, radius * 1.3, size * 1.2), 0.22);
      ctx.voxel.fx.shockwave(pt, color, Math.max(1.6, radius * 1.6, size * 1.8), 0.3);
      if (!midAir) {
        // It glances off stone: white-hot sparks thrown back off the surface and a puff of dust.
        this.emitBurst(pt, WHITE_HOT, 10 + Math.round(size * 8), 12, 0.32, 0.12, 0.7, back, 0.95);
        ctx.voxel.fx.burst({ position: pt, color: 0xb8b0a4, count: 6 + Math.round(size * 5), speed: 2.4, life: 0.75, size: 0.5, gravity: 0.1, glow: false });
        if (team === 'player') {
          const d = state.centerPosition(this.bodyC).distanceTo(pt);
          ctx.audio.play('hit', 0.4 * clamp01(1.2 - d / 40), 1.6);
          ctx.player.addShake(0.1 * clamp01(1 - d / 14));
        }
      }
    }
    this.emitBurst(pt, color, isRocket ? 34 : 14, isRocket ? 13 : 7, 0.6, isRocket ? 0.3 : 0.2, 0.25, null, 1);
    if (isRocket) this.emitBurst(pt, WHITE_HOT, 12, 6, 0.3, 0.22, 0, null, 1);

    const dist = state.centerPosition(this.bodyC).distanceTo(pt);
    if (radius > 0) {
      ctx.events.emit('explosion', { position: pt.clone(), radius, removed, source: team === 'player' && !reflected ? 'player' : 'enemy' });
      const vol = clamp01(1.15 - dist / 70) * (isRocket ? 1 : 0.45);
      if (vol > 0.02) ctx.audio.play('explosion', vol, isRocket ? 1 : 1.5);
      ctx.player.addShake((isRocket ? 0.75 : 0.22) * clamp01(1 - dist / (radius * 9 + 8)));
    }

    if (team !== 'enemy') {
      // Splash on masters (rockets, wave, reflected shots that hit a wall beside the master).
      const reach = Math.max(0.1, radius * 1.6, splash);
      for (let k = 0; k < this.targets.length; k++) {
        const m = this.targets[k];
        if (!m.alive || (team === 'ally' && m.faction !== 'monster')) continue;
        const d = Math.max(0, m.position.distanceTo(pt) - m.hitRadius);
        const f = blastFalloff(d, reach);
        if (f <= 0) continue;
        const push = this.knock.subVectors(m.position, pt).setY(0);
        const pl = push.length();
        if (pl > 1e-3) push.multiplyScalar(((isRocket ? 11 : 5) * f) / pl);
        push.y = (isRocket ? 6 : 3) * f;
        const dealt = Math.max(1, Math.round(damage * (0.3 + 0.7 * f)));
        const info: DamageInfo = { crit: reflected || f > 0.85, from: pt, impulse: push, source: team === 'ally' ? 'guard' : 'player' };
        const mult = rider?.shape(m, info) ?? 1;
        if (mult <= 0) continue;
        if (mult > 1) info.crit = true;
        m.takeDamage(dealt * mult, info);
        rider?.after(m, dealt * mult);
        if (team === 'player') ctx.game.crosshair.hitMarker = 0.15;
      }
      if (isRocket && state.hp > 0) {
        // Rocket jump — never any self damage, fun first.
        const strength = rocketJumpImpulse(pt, this.bodyC, radius, ctx.tuning.rocketJumpForce, this.impulse);
        if (strength > 0 && this.impulse.lengthSq() > 1e-6) ctx.player.applyImpulse(this.impulse);
      }
    } else if (state.hp > 0) {
      // Enemy splash: near misses still sting a little.
      const d = distanceToBodyAxis(pt, state.position, PLAYER_HEIGHT, 0.3);
      const reach = Math.max(1.2, radius + 0.9);
      if (d < reach) {
        if (state.shieldActive) {
          ctx.audio.play('shieldBlock', 0.6);
        } else {
          ctx.player.damage(Math.max(1, Math.round(damage * (midAir ? 0.8 : 0.6))), pt);
        }
      }
    }
  }

  // ------------------------------------------------------------------ fx helper

  /** Allocation-free wrapper around fx.burst. */
  emitBurst(
    pos: THREE.Vector3,
    color: number,
    count: number,
    speed: number,
    life: number,
    size: number,
    gravity: number,
    direction: THREE.Vector3 | null,
    spread: number,
  ): void {
    const o = this.burstOpts;
    this.burstPos.copy(pos);
    o.color = color;
    o.count = count;
    o.speed = speed;
    o.life = life;
    o.size = size;
    o.gravity = gravity;
    o.glow = true;
    if (direction) {
      o.direction = this.burstDir.copy(direction);
      o.spread = spread;
    } else {
      o.direction = undefined;
      o.spread = undefined;
    }
    this.ctx.voxel.fx.burst(o);
  }
}
