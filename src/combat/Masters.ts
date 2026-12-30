/**
 * The two T-posing training masters + the manager that owns all three targets.
 *
 *  - FireMaster: hovers just above its spot, turns to face the player and, every ~2.4 s,
 *    telegraphs (swelling fire orb + aim line + ring) then slings a fireball AT the player.
 *  - SkyMaster: hovers high, and every ~4.5 s launches a high-arc barrage of orbs that come
 *    down NEAR / ABOVE the player (air-bursting at the player's altitude when they are
 *    airborne, flying or up on a roof), each with a shrinking telegraph ring.
 */
import * as THREE from 'three';
import type { GameContext, MasterKind } from '../types';
import { MasterBase } from './MasterBase';
import { OrbTarget } from './OrbTarget';
import type { ProjectileSystem } from './Projectiles';
import { buildTPoseFigure, type TPoseFigure } from './TPoseFigure';
import { CRATER, clamp01, damp, leadTarget, solveBallisticArc } from './combatMath';
import {
  FIREBALL_COLOR,
  FIRE_HOT,
  FIRE_ORANGE,
  QI_GOLD,
  SKY_AZURE,
  SKY_ORB_COLOR,
  glowMaterial,
  makeAuraSprite,
  makeGlowSprite,
  mergeParts,
  tintGeometry,
  tintedBox,
  vertexGlowMaterial,
} from './gfx';
import { type QiBallMaterial, makeQiBallMaterial, qiBallGeometry } from './QiBall';

type AttackPhase = 'idle' | 'telegraph';

/** Shortest signed angle from a to b. */
function angleDelta(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Shared T-pose plumbing: figure, facing, hand positions in world space. */
abstract class TPoseMaster extends MasterBase {
  protected readonly figure: TPoseFigure;
  protected phase: AttackPhase = 'idle';
  protected phaseTimer = 0;
  protected cooldown: number;
  protected forced = false;
  protected hoverHeight = 0.4;
  protected readonly v1 = new THREE.Vector3();
  protected readonly v2 = new THREE.Vector3();
  protected readonly v3 = new THREE.Vector3();
  protected readonly up = new THREE.Vector3(0, 1, 0);
  private emberTimer = 0;

  constructor(
    ctx: GameContext,
    projectiles: ProjectileSystem,
    name: string,
    maxHp: number,
    spot: THREE.Vector3,
    qiColor: number,
    plateColor: string,
    figure: TPoseFigure,
    protected readonly firstDelay: number,
  ) {
    super(ctx, projectiles, name, maxHp, spot, qiColor, plateColor);
    this.figure = figure;
    this.body.add(figure.group);
    this.cooldown = firstDelay;
    this.hitRadius = 1.45;
    this.centerHeight = 1.7;
    this.plateHeight = figure.height + 0.2;
  }

  /** World position of a point given in the figure's local space. */
  protected localToWorld(local: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const yaw = this.body.rotation.y;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    return out.set(
      this.group.position.x + local.x * c + local.z * s,
      this.group.position.y + local.y,
      this.group.position.z - local.x * s + local.z * c,
    );
  }

  /** Hover, bob and slowly turn to face the player. */
  protected hoverAndFace(dt: number): void {
    const s = this.ctx.player.state;
    this.group.position.set(
      this.home.x,
      this.home.y + this.hoverHeight + Math.sin(this.age * 1.6) * 0.14,
      this.home.z,
    );
    const dx = s.position.x - this.home.x;
    const dz = s.position.z - this.home.z;
    if (dx * dx + dz * dz > 0.04) {
      const want = Math.atan2(dx, dz);
      this.body.rotation.y += angleDelta(this.body.rotation.y, want) * damp(this.phase === 'telegraph' ? 9 : 4, dt);
    }
  }

  /** Qi motes drifting up from both hands. */
  protected handEmbers(dt: number, color: number, rate: number): void {
    this.emberTimer -= dt;
    if (this.emberTimer > 0) return;
    this.emberTimer = rate;
    for (let i = 0; i < 2; i++) {
      this.localToWorld(i === 0 ? this.figure.handL : this.figure.handR, this.v1);
      this.v1.y += 0.15;
      this.projectiles.emitBurst(this.v1, color, 1, 1.5, 0.7, 0.13, -0.25, this.up, 0.35);
    }
  }

  forceAttack(): void {
    if (!this.alive) this.reset();
    this.forced = true;
    this.beginTelegraph();
  }

  protected abstract beginTelegraph(): void;
}

// ============================================================================
// Fire master
// ============================================================================

const FIRE_PERIOD = 2.4;
const FIRE_TELEGRAPH = 0.7;
const FIREBALL_SPEED = 28;

export class FireMaster extends TPoseMaster {
  readonly kind: MasterKind = 'fire';
  private readonly chargeOrb: THREE.Mesh<THREE.BufferGeometry, QiBallMaterial>;
  private readonly chargeAura: THREE.Sprite;
  private readonly chargeHalo: THREE.Sprite;
  private readonly chargeRing: THREE.Mesh;
  private readonly chargeProps: THREE.Object3D[];
  private readonly aimLine: THREE.Mesh<THREE.BoxGeometry, THREE.ShaderMaterial>;

  constructor(ctx: GameContext, projectiles: ProjectileSystem, spot: THREE.Vector3, fxRoot: THREE.Object3D) {
    super(
      ctx,
      projectiles,
      'Fire Master',
      400,
      spot,
      FIRE_ORANGE,
      '#ff6a3a',
      buildTPoseFigure({
        robe: 0xb3201c,
        robeDark: 0x1c1416,
        trim: 0xe9b548,
        skin: 0xd9a37a,
        hair: 0x15100f,
        eye: 0xff9a3a,
        beard: null,
      }),
      1.6,
    );
    this.hoverHeight = 0.4;

    // Telegraph props live in the figure's local space so they follow its facing.
    // The orb is an opaque white-hot / orange ball with a normal-blended aura, so the wind-up
    // reads in full daylight (additive glow alone vanishes against sunlit plaster).
    this.chargeOrb = new THREE.Mesh(qiBallGeometry(), makeQiBallMaterial(FIREBALL_COLOR));
    this.chargeOrb.renderOrder = 6;
    this.chargeAura = makeAuraSprite(FIREBALL_COLOR, 1, 0.9);
    this.chargeHalo = makeGlowSprite(FIRE_ORANGE, 1, 0.4);
    this.chargeHalo.renderOrder = 7;
    this.chargeRing = new THREE.Mesh(new THREE.TorusGeometry(1, 0.07, 6, 40), glowMaterial(QI_GOLD, 1.5));
    this.chargeProps = [this.chargeAura, this.chargeOrb, this.chargeHalo, this.chargeRing];
    for (const o of this.chargeProps) {
      o.position.copy(this.figure.chest);
      o.visible = false;
      this.figure.group.add(o);
    }
    // Aim line: a unit-long beam starting at its origin, stretched toward the player in world
    // space. Normal-blended saturated red-orange (again: daylight), thickening as it locks on.
    const lineGeo = new THREE.BoxGeometry(0.07, 0.07, 1);
    lineGeo.translate(0, 0, 0.5);
    // Dashes race from the master toward the player and the beam fades out over its last
    // stretch, so it always reads as "aimed at you from over there", never as a bar stuck
    // to the player.
    this.aimLine = new THREE.Mesh(
      lineGeo,
      new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color(FIREBALL_COLOR).multiplyScalar(1.5) },
          uOpacity: { value: 0.5 },
          uLen: { value: 1 },
          uTime: { value: 0 },
        },
        vertexShader: /* glsl */ `
          varying float vZ;
          void main() {
            vZ = position.z;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          uniform float uOpacity;
          uniform float uLen;
          uniform float uTime;
          varying float vZ;
          void main() {
            float fade = 1.0 - smoothstep(0.72, 1.0, vZ);
            float dash = 0.5 + 0.5 * step(0.45, fract(vZ * uLen * 0.6 - uTime * 6.0));
            gl_FragColor = vec4(uColor, uOpacity * fade * dash);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.aimLine.renderOrder = 5;
    this.aimLine.visible = false;
    this.aimLine.frustumCulled = false;
    fxRoot.add(this.aimLine);
    this.update(0);
  }

  protected beginTelegraph(): void {
    this.phase = 'telegraph';
    this.phaseTimer = FIRE_TELEGRAPH;
    this.ctx.audio.play('telegraph', this.volumeAtPlayer(), 1);
  }

  protected resetBehaviour(): void {
    this.phase = 'idle';
    this.cooldown = this.firstDelay;
    this.forced = false;
    for (const o of this.chargeProps) o.visible = false;
    this.aimLine.visible = false;
  }

  protected tick(dt: number): void {
    const ctx = this.ctx;
    const state = ctx.player.state;
    this.hoverAndFace(dt);
    this.handEmbers(dt, FIRE_ORANGE, 0.09);

    const orbWorld = this.localToWorld(this.figure.chest, this.v2);
    const target = state.centerPosition(this.v3);

    if (this.phase === 'idle') {
      this.cooldown -= dt;
      if (this.cooldown <= 0) {
        // Only start an attack with the player alive, near the dojo and in line of sight.
        const ok =
          this.playerEngaged() &&
          ctx.world.lineOfSight(orbWorld.x, orbWorld.y, orbWorld.z, target.x, target.y, target.z);
        if (ok) this.beginTelegraph();
        else this.cooldown = 0.25;
      }
    } else {
      this.phaseTimer -= dt;
      const k = clamp01(1 - this.phaseTimer / FIRE_TELEGRAPH);
      // Swelling fire orb + closing ring in front of the chest.
      const swell = 0.16 + 0.42 * k * k + Math.sin(this.age * 50) * 0.02;
      for (const o of this.chargeProps) o.visible = true;
      this.chargeOrb.scale.setScalar(swell);
      this.chargeAura.scale.setScalar(swell * 5.2);
      this.chargeHalo.scale.setScalar(swell * 8);
      this.chargeRing.scale.setScalar(1.7 - 0.95 * k);
      this.chargeRing.rotation.z = this.age * 7;
      // Aim line from the orb to the player: thin, flickering, brightening.
      this.aimLine.visible = true;
      this.aimLine.position.copy(orbWorld);
      this.aimLine.lookAt(target);
      // Stop short of the body so the beam never smears across a close camera or pokes out
      // of the player's silhouette.
      const len = Math.max(0.1, orbWorld.distanceTo(target) - 1.7);
      this.aimLine.scale.set(1 + 1.2 * k, 1 + 1.2 * k, len);
      const lu = this.aimLine.material.uniforms;
      lu.uOpacity.value = 0.4 + 0.55 * k;
      lu.uLen.value = len;
      lu.uTime.value = this.age;
      // The player walked out of the ring mid wind-up: stand down instead of shelling the street.
      if (!this.forced && !this.playerEngaged()) this.resetBehaviour();
      else if (this.phaseTimer <= 0) this.sling(orbWorld, target);
    }
  }

  private sling(origin: THREE.Vector3, playerCenter: THREE.Vector3): void {
    const state = this.ctx.player.state;
    // Lead the target a little so strafing in a straight line gets you tagged.
    const aim = leadTarget(origin, playerCenter, state.velocity, FIREBALL_SPEED, 0.55, 0.8, this.v1);
    const vel = aim.sub(origin);
    if (vel.lengthSq() < 1e-6) vel.set(0, 0, 1);
    vel.setLength(FIREBALL_SPEED);
    this.projectiles.spawn({
      kind: 'fireball',
      team: 'enemy',
      source: this,
      position: origin,
      velocity: vel,
      radius: 0.55,
      damage: 14,
      craterRadius: CRATER.masterFireball,
      color: FIREBALL_COLOR,
      life: 5,
    });
    this.projectiles.emitBurst(origin, FIRE_HOT, 14, 7, 0.35, 0.18, 0, vel.normalize(), 0.5);
    this.ctx.voxel.fx.flash(origin, FIRE_ORANGE, 1.8, 0.15);
    this.ctx.audio.play('fireball', this.volumeAtPlayer(), 1);
    this.wobble = Math.max(this.wobble, 0.35);

    this.phase = 'idle';
    this.cooldown = FIRE_PERIOD - FIRE_TELEGRAPH;
    this.forced = false;
    for (const o of this.chargeProps) o.visible = false;
    this.aimLine.visible = false;
  }
}

// ============================================================================
// Sky master
// ============================================================================

const SKY_PERIOD = 4.5;
const SKY_TELEGRAPH = 0.9;
const SKY_ORBS = 6;
const SKY_GRAVITY = 22;
const SKY_SCATTER = 6;

export class SkyMaster extends TPoseMaster {
  readonly kind: MasterKind = 'sky';
  private readonly halo: THREE.Mesh;
  private readonly haloGlow: THREE.Sprite;
  private readonly handOrbs: THREE.Mesh[] = [];
  private readonly handHalos: THREE.Sprite[] = [];
  private readonly target = new THREE.Vector3();
  private readonly origin = new THREE.Vector3();
  private readonly vel = new THREE.Vector3();

  constructor(ctx: GameContext, projectiles: ProjectileSystem, spot: THREE.Vector3) {
    super(
      ctx,
      projectiles,
      'Sky Master',
      400,
      spot,
      SKY_AZURE,
      '#8fd0ff',
      buildTPoseFigure({
        robe: 0xeef1f4,
        robeDark: 0x3f7fc4,
        trim: 0xe9c25a,
        skin: 0xe2b48c,
        hair: 0xdfe6ee,
        eye: 0x9fe8ff,
        beard: 0xf4f6f8,
      }),
      3.2,
    );
    this.hoverHeight = 5;
    this.plateHeight = this.figure.head.y + 1.3; // clears the nimbus behind the head

    // Halo: a beaded ring standing behind the head like a deity's nimbus.
    // (two rings + eight beads merged into a single unlit, vertex-coloured mesh)
    const haloParts: THREE.BufferGeometry[] = [
      tintGeometry(new THREE.TorusGeometry(0.82, 0.045, 6, 48), QI_GOLD, 1.48),
      tintGeometry(new THREE.TorusGeometry(1.02, 0.02, 6, 48), SKY_AZURE, 1.4),
    ];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const bead = tintedBox(i % 2 ? SKY_AZURE : QI_GOLD, 0.12, 0.12, 0.12, 0, 0, 0, 1.56);
      bead.rotateZ(a);
      bead.translate(Math.cos(a) * 0.92, Math.sin(a) * 0.92, 0);
      haloParts.push(bead);
    }
    this.halo = new THREE.Mesh(mergeParts(haloParts), vertexGlowMaterial());
    this.halo.position.set(0, this.figure.head.y + 0.1, -0.42);
    this.haloGlow = makeGlowSprite(SKY_AZURE, 3.2, 0.35);
    this.haloGlow.position.copy(this.halo.position);
    this.figure.group.add(this.halo, this.haloGlow);

    for (const hand of [this.figure.handL, this.figure.handR]) {
      const orb = new THREE.Mesh(qiBallGeometry(), makeQiBallMaterial(SKY_ORB_COLOR));
      orb.renderOrder = 6;
      const glow = makeAuraSprite(SKY_ORB_COLOR, 1, 0.9);
      orb.position.set(hand.x, hand.y + 0.75, hand.z);
      glow.position.copy(orb.position);
      orb.visible = glow.visible = false;
      this.figure.group.add(orb, glow);
      this.handOrbs.push(orb);
      this.handHalos.push(glow);
    }
    this.update(0);
  }

  protected beginTelegraph(): void {
    this.phase = 'telegraph';
    this.phaseTimer = SKY_TELEGRAPH;
    this.ctx.audio.play('telegraph', this.volumeAtPlayer(90), 1.4);
  }

  protected resetBehaviour(): void {
    this.phase = 'idle';
    this.cooldown = this.firstDelay;
    this.forced = false;
    for (let i = 0; i < 2; i++) this.handOrbs[i].visible = this.handHalos[i].visible = false;
  }

  protected tick(dt: number): void {
    this.hoverAndFace(dt);
    this.handEmbers(dt, SKY_AZURE, 0.14);

    let flare = 0;
    if (this.phase === 'idle') {
      this.cooldown -= dt;
      if (this.cooldown <= 0) {
        // Barrages arc over cover, so no line-of-sight requirement.
        if (this.playerEngaged()) this.beginTelegraph();
        else this.cooldown = 0.25;
      }
    } else {
      this.phaseTimer -= dt;
      flare = clamp01(1 - this.phaseTimer / SKY_TELEGRAPH);
      const swell = 0.12 + 0.34 * flare + Math.sin(this.age * 44) * 0.015;
      for (let i = 0; i < 2; i++) {
        this.handOrbs[i].visible = this.handHalos[i].visible = true;
        this.handOrbs[i].scale.setScalar(swell);
        this.handHalos[i].scale.setScalar(swell * 5.4);
      }
      if (!this.forced && !this.playerEngaged()) this.resetBehaviour();
      else if (this.phaseTimer <= 0) this.launchBarrage();
    }
    // Halo spins lazily, flaring up while charging.
    this.halo.rotation.z = this.age * 0.6;
    this.halo.scale.setScalar(1 + flare * 0.55);
    this.haloGlow.scale.setScalar(3.2 + flare * 4.5);
    (this.haloGlow.material as THREE.SpriteMaterial).opacity = 0.35 + flare * 0.6;
  }

  /**
   * Pick the point orb `i` should come down on: scattered around where the player will be,
   * on the ground below — or at the player's own altitude (air-burst) when they are up high.
   * Returns true for an air-burst.
   */
  private pickTarget(i: number, out: THREE.Vector3): boolean {
    const state = this.ctx.player.state;
    const world = this.ctx.world;
    const a = Math.random() * Math.PI * 2;
    // The first orb lands close to keep the pressure on; the rest scatter up to +-6.
    const r = (i === 0 ? 0.25 : Math.sqrt(Math.random())) * SKY_SCATTER;
    const lead = 0.6;
    const x = state.position.x + state.velocity.x * lead + Math.cos(a) * r;
    const z = state.position.z + state.velocity.z * lead + Math.sin(a) * r;
    const feet = state.position.y;
    const hit = world.raycast(x, feet + 1.2, z, 0, -1, 0, 64);
    let groundY = feet;
    let drop = 0;
    if (hit && hit.distance > 0.01) {
      groundY = hit.py;
      drop = feet - groundY;
    } else if (!hit) {
      drop = 99;
    }
    const elevated = state.flying || !state.onGround || drop > 2.5;
    if (elevated) {
      out.set(x, feet + 0.9 + (Math.random() - 0.4) * 2.4, z);
      return true;
    }
    out.set(x, groundY, z);
    return false;
  }

  private launchBarrage(): void {
    for (let i = 0; i < SKY_ORBS; i++) {
      const hand = i % 2 === 0 ? this.figure.handL : this.figure.handR;
      this.localToWorld(hand, this.origin);
      this.origin.y += 0.75;
      const airburst = this.pickTarget(i, this.target);
      // Staggered flight times so the orbs rain down one after another.
      const flight = 1.7 + i * 0.16;
      solveBallisticArc(this.origin, this.target, SKY_GRAVITY, flight, this.vel);
      this.projectiles.spawn({
        kind: 'skyOrb',
        team: 'enemy',
        source: this,
        position: this.origin,
        velocity: this.vel,
        gravity: SKY_GRAVITY,
        radius: 0.45,
        damage: 10,
        craterRadius: CRATER.masterSkyOrb,
        color: SKY_ORB_COLOR,
        life: flight + 3,
        target: this.target,
        airburst,
        flightTime: flight,
      });
      this.projectiles.emitBurst(this.origin, SKY_AZURE, 6, 5, 0.35, 0.15, 0, this.up, 0.5);
    }
    this.ctx.audio.play('fireball', this.volumeAtPlayer(90), 1.6);
    this.wobble = Math.max(this.wobble, 0.3);
    this.phase = 'idle';
    this.cooldown = SKY_PERIOD - SKY_TELEGRAPH;
    this.forced = false;
    for (let i = 0; i < 2; i++) this.handOrbs[i].visible = this.handHalos[i].visible = false;
  }
}

// ============================================================================
// Manager
// ============================================================================

export class MasterManager {
  readonly masters: MasterBase[] = [];
  private readonly root = new THREE.Group();

  constructor(ctx: GameContext, projectiles: ProjectileSystem) {
    this.root.name = 'combat-masters';
    ctx.scene.add(this.root);
    const lm = ctx.voxel.landmarks;
    this.masters.push(
      new OrbTarget(ctx, projectiles, lm.orbSpot),
      new FireMaster(ctx, projectiles, lm.fireMasterSpot, this.root),
      new SkyMaster(ctx, projectiles, lm.skyMasterSpot),
    );
    for (const m of this.masters) this.root.add(m.group);
    for (const m of this.masters) projectiles.register(m);
  }

  /** Stand the masters down (the Dojo Master is teaching or sparring). */
  setPassive(on: boolean): void {
    for (const m of this.masters) m.passive = on;
  }

  update(dt: number): void {
    for (let i = 0; i < this.masters.length; i++) this.masters[i].update(dt);
  }

  reset(): void {
    for (let i = 0; i < this.masters.length; i++) this.masters[i].reset();
  }
}
