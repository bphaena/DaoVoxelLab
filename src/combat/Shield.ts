/**
 * Qi Shield (hold RMB on any slot). A translucent cyan fresnel sphere with rotating rune
 * rings around the player. Drains qi while held. One defense loop, for blades and Qi shots alike:
 *   - PERFECT PARRY (gold) — the shield came up within `tuning.parryWindow` seconds of a normal
 *     hit: no damage, Strain eases, a little Qi comes back. A melee attacker is staggered and a Qi
 *     shot flies straight back at whoever fired it (gold, faster, homing).
 *   - ABSORB — the shield was simply held: no health lost, but the blow's weight goes onto the
 *     guard as Strain, for a small Qi cost.
 *   - GUARD BREAK — Strain fills, or Qi runs dry while holding: the shield shatters, the player
 *     staggers and cannot raise it again for a moment.
 * A heavy (crimson) attack ignores the shield altogether; holding it up into one only adds Strain.
 *
 * Anti-mash: lowering the shield starts `tuning.parryCooldown`; a raise before it runs out is a
 * normal Qi-draining block that cannot GOLD parry (see ParryGate).
 *
 * The sphere follows `state.position` (not parented to the avatar) so it is rock-steady
 * regardless of body lean / facing.
 */
import * as THREE from 'three';
import type { CombatKit } from './kit';
import { SHIELD_RADIUS, type Projectile, type ShieldVerdict } from './Projectiles';
import { ParryGate, isGoldParry } from './combatMath';
import { QI_CYAN, QI_GOLD } from './gfx';
import { IMPACT, resolveHit, stepStrain, type Outcome, type Weight } from './impact';

const QI_DRAIN = 10; // per second
const BLOCK_COST = 5;
const PARRY_REFUND = 15;
/** Guard Break on the player: how long the stagger lasts, and how long the shield stays down. */
export const PLAYER_BREAK_STAGGER = 0.9;
export const SHIELD_LOCK = 1.5;
const RADIUS = SHIELD_RADIUS;

const SPHERE_VERT = /* glsl */ `
varying vec3 vNormal;
varying vec3 vView;
varying vec3 vPos;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vNormal = normalize(normalMatrix * normal);
  vView = normalize(-mv.xyz);
  vPos = position;
  gl_Position = projectionMatrix * mv;
}`;

const SPHERE_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uGoldColor;
uniform float uGold;    // 0..1 parry flash
uniform float uOpacity;
uniform float uTime;
uniform float uRipple;  // 0..1 block ripple
varying vec3 vNormal;
varying vec3 vView;
varying vec3 vPos;

// Distance to the nearest hexagon edge on a hex grid (0 at a cell centre, 0.5 on an edge).
float hexDist(vec2 p) {
  const vec2 r = vec2(1.0, 1.7320508);
  vec2 h = r * 0.5;
  vec2 a = mod(p, r) - h;
  vec2 b = mod(p - h, r) - h;
  vec2 g = dot(a, a) < dot(b, b) ? a : b;
  g = abs(g);
  return max(g.x, dot(g, normalize(r)));
}

void main() {
  float ndv = abs(dot(normalize(vNormal), normalize(vView)));
  float edge = 1.0 - ndv;
  // A glassy bubble: nearly clear in the middle, a crisp bright rim at the silhouette.
  float rim = pow(edge, 3.6);
  float line = smoothstep(0.80, 0.97, edge);
  // Faint hexagonal weave, strongest toward the rim, drifting slowly upward.
  vec3 q = normalize(vPos);
  vec2 huv = vec2(atan(q.z, q.x) / 6.2831853 * 20.0, asin(clamp(q.y, -1.0, 1.0)) * 3.7 - uTime * 0.12);
  float hex = smoothstep(0.43, 0.5, hexDist(huv)) * (1.0 - abs(q.y) * abs(q.y));
  float ripple = uRipple * (0.5 + 0.5 * sin(length(vPos) * 3.0 + vPos.y * 9.0 - uTime * 30.0));
  float gold = uGold * uGold;
  float a = 0.03 + rim * 0.62 + line * 0.3 + hex * (0.035 + 0.16 * edge) + ripple * 0.16 + gold * 0.07;
  vec3 col = mix(uColor, uGoldColor, uGold) * (0.8 + rim * 0.5 + line * 0.35 + gold * 0.35 + ripple * 0.25);
  gl_FragColor = vec4(col, clamp(a * uOpacity, 0.0, 1.0));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const RING_VERT = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const RING_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uGoldColor;
uniform float uGold;
uniform float uOpacity;
uniform float uSegments;
varying vec2 vP;
void main() {
  float ang = atan(vP.y, vP.x) / 6.2831853 + 0.5;
  float r = length(vP);
  // Rune-like dashes: long strokes broken by short gaps, with a thin continuous inner line.
  float seg = fract(ang * uSegments);
  float dash = step(0.18, seg) * (1.0 - step(0.86, seg));
  float tick = step(0.45, seg) * (1.0 - step(0.55, seg));
  float inner = 1.0 - smoothstep(0.0, 0.035, abs(r - 0.86));
  float outer = smoothstep(0.9, 0.93, r) * dash * (1.0 - tick * 0.7);
  float a = max(inner * 0.8, outer) * uOpacity;
  vec3 col = mix(uColor, uGoldColor, uGold) * 1.15;
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Shield {
  /** setShield(true) from code — behaves like RMB held. */
  forced = false;
  /** Seconds the shield stands by itself: a technique's guard (`brace`). */
  private braced = 0;
  private broken = false;
  private fade = 0; // 0 hidden .. 1 fully up (visual)
  private ripple = 0;
  /** GOLD-parry re-arm gate (anti-mash). */
  readonly gate = new ParryGate();

  private readonly group = new THREE.Group();
  private readonly sphere: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private readonly rings: THREE.Mesh<THREE.RingGeometry, THREE.ShaderMaterial>[] = [];
  private readonly center = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();

  constructor(private readonly kit: CombatKit) {
    // Slightly deeper than the HUD cyan so the rim stays cyan (not white) through ACES + bloom.
    const cyan = new THREE.Color(0x3fe8dc);
    const gold = new THREE.Color(QI_GOLD);
    this.sphere = new THREE.Mesh(
      new THREE.SphereGeometry(RADIUS, 36, 24),
      new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: cyan },
          uGoldColor: { value: gold },
          uGold: { value: 0 },
          uOpacity: { value: 0 },
          uTime: { value: 0 },
          uRipple: { value: 0 },
        },
        vertexShader: SPHERE_VERT,
        fragmentShader: SPHERE_FRAG,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.sphere.renderOrder = 9;
    this.group.add(this.sphere);

    const ringGeo = new THREE.RingGeometry(0.8, 1, 64);
    const specs: [number, number, number][] = [
      // radius, tilt x, segments
      [RADIUS * 1.1, Math.PI / 2, 14],
      [RADIUS * 1.0, Math.PI / 2 - 0.5, 9],
    ];
    for (const [radius, tilt, segs] of specs) {
      const ring = new THREE.Mesh(
        ringGeo,
        new THREE.ShaderMaterial({
          uniforms: {
            uColor: { value: cyan },
            uGoldColor: { value: gold },
            uGold: { value: 0 },
            uOpacity: { value: 0 },
            uSegments: { value: segs },
          },
          vertexShader: RING_VERT,
          fragmentShader: RING_FRAG,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
        }),
      );
      ring.scale.setScalar(radius);
      ring.rotation.x = tilt;
      ring.renderOrder = 9;
      // Holder spins around world Y; the ring keeps its tilt inside it.
      const holder = new THREE.Group();
      holder.add(ring);
      this.group.add(holder);
      this.rings.push(ring);
    }
    this.group.visible = false;
    kit.ctx.scene.add(this.group);

    kit.projectiles.shieldHandler = (p, point) => this.onProjectile(p, point);
  }

  /** Called by the projectile system when an enemy shot touches the raised shield. */
  private onProjectile(p: Projectile | null, point: THREE.Vector3): ShieldVerdict {
    // A technique's brace that answers a Qi Projectile unmakes the shot: a Counter Clash, no Strain.
    if (p && this.kit.counters.defendShot(p.source)) return 'block';
    if (this.canParry()) {
      this.parry(point);
      return 'parry';
    }
    const damage = p ? p.damage : 0;
    this.absorb(point, { damage, strain: damage, knock: 0, lift: 0, weight: 'medium', from: point });
    return 'block';
  }

  /** PERFECT PARRY: gold flash, Strain eased, Qi back. (The caller staggers or reflects the attacker.) */
  parry(point: THREE.Vector3): void {
    const { ctx, projectiles } = this.kit;
    const state = ctx.player.state;
    const fx = ctx.voxel.fx;
    state.parryFlash = 0.35;
    state.qi = Math.min(state.maxQi, state.qi + PARRY_REFUND);
    state.strain = Math.max(0, state.strain - IMPACT.parryRelief);
    ctx.events.emit('parry', { position: point.clone() });
    ctx.audio.play('parry');
    ctx.hud.toast('PERFECT PARRY!', '#ffd36b');
    ctx.player.addShake(IMPACT.shake.parry * 2);
    ctx.game.hitStop = Math.max(ctx.game.hitStop, IMPACT.hitStop.parry * ctx.tuning.hitStopScale);
    ctx.game.crosshair.hitMarker = 0.15;
    fx.flash(point, QI_GOLD, 2.2, 0.14);
    fx.shockwave(state.centerPosition(this.tmp), QI_GOLD, 3.4, 0.4);
    projectiles.emitBurst(point, QI_GOLD, 30, 10, 0.5, 0.2, 0.1, null, 1);
  }

  /**
   * ABSORB a normal hit on the held shield: no health lost, its Strain goes onto the guard for a
   * small Qi cost. A full gauge breaks the guard. Returns what the impact model made of it.
   */
  absorb(point: THREE.Vector3, hit: { damage: number; strain: number; knock: number; lift: number; weight: Weight; from: THREE.Vector3 }): Outcome {
    const { ctx, projectiles } = this.kit;
    const state = ctx.player.state;
    const fx = ctx.voxel.fx;
    const o = resolveHit(hit, {
      strain: state.strain, maxStrain: state.maxStrain, blocking: true, facing: state.yaw,
      committed: false, staggered: 0, blockFrac: 0, breakTime: PLAYER_BREAK_STAGGER,
    }, state.position);
    state.strain = o.strainAfter;
    state.strainIdle = 0;
    state.qi = Math.max(0, state.qi - BLOCK_COST);
    state.qiRegenCooldown = 0.8;
    this.ripple = 1;
    ctx.audio.play('shieldBlock');
    ctx.player.addShake(0.1);
    // Ripple sparks sprayed outward from the impact point.
    const out = this.tmp.subVectors(point, state.centerPosition(this.center));
    if (out.lengthSq() > 1e-6) out.normalize();
    else out.set(0, 1, 0);
    projectiles.emitBurst(point, QI_CYAN, 14, 5, 0.4, 0.14, 0.1, out, 0.8);
    fx.shockwave(point, QI_CYAN, 1.5, 0.25);
    if (o.react === 'guardBreak') this.guardBreak();
    return o;
  }

  /** The guard gives way: the shield shatters, the player staggers, and it stays down for a moment. */
  guardBreak(): void {
    const { ctx, projectiles } = this.kit;
    const state = ctx.player.state;
    const fx = ctx.voxel.fx;
    state.shieldActive = false;
    this.broken = true;
    this.forced = false;
    this.braced = 0;
    state.stagger = Math.max(state.stagger, PLAYER_BREAK_STAGGER);
    state.shieldLock = SHIELD_LOCK;
    state.strain = state.maxStrain * IMPACT.breakReset;
    state.strainIdle = 0;
    ctx.audio.play('shieldBlock', 0.9, 0.55);
    ctx.hud.toast('GUARD BREAK', '#ff7a5a');
    ctx.player.addShake(IMPACT.shake.guardBreak);
    ctx.game.hitStop = Math.max(ctx.game.hitStop, IMPACT.hitStop.guardBreak * ctx.tuning.hitStopScale);
    const c = state.centerPosition(this.center);
    projectiles.emitBurst(c, QI_CYAN, 34, 9, 0.55, 0.16, 0.5, null, 1);
    fx.shockwave(c, QI_CYAN, 3.2, 0.35);
    fx.flash(c, QI_CYAN, 2, 0.12);
  }

  /** Strain a heavy attack adds when the shield was held up into it. */
  strainFromHeavy(): void {
    const state = this.kit.ctx.player.state;
    if (!state.shieldActive) return;
    state.strain = Math.min(state.maxStrain, state.strain + IMPACT.unblockableStrain);
    state.strainIdle = 0;
    if (state.strain >= state.maxStrain) this.guardBreak();
  }

  /** The raised shield would GOLD parry something touching it right now. */
  canParry(): boolean {
    const ctx = this.kit.ctx, state = ctx.player.state;
    return isGoldParry(state.shieldActive, state.shieldTime, ctx.tuning.parryWindow, this.gate.armed);
  }


  /** `held` = RMB is physically down this frame. */
  update(dt: number, held: boolean): void {
    const ctx = this.kit.ctx;
    const state = ctx.player.state;
    state.shieldLock = Math.max(0, state.shieldLock - dt);
    state.strainIdle += dt;
    if (state.stagger <= 0) state.strain = stepStrain(state.strain, state.strainIdle, dt);
    this.braced = Math.max(0, this.braced - dt);
    const up = held || this.forced || this.braced > 0;
    const want = up && state.hp > 0 && state.stagger <= 0 && state.shieldLock <= 0;
    if (!up) this.broken = false;

    if (want && !state.shieldActive && !this.broken && state.qi > 1) {
      state.shieldActive = true;
      state.shieldTime = 0;
      ctx.audio.play('shieldUp');
    } else if (state.shieldActive) {
      if (!want) {
        state.shieldActive = false;
      } else {
        state.shieldTime += dt;
        state.qi = Math.max(0, state.qi - QI_DRAIN * dt);
        state.qiRegenCooldown = 0.8;
        // Out of qi while holding: the guard breaks.
        if (state.qi <= 0) this.guardBreak();
      }
    }
    if (!state.shieldActive) state.shieldTime = 0;
    this.gate.step(state.shieldActive, dt, ctx.tuning.parryCooldown);
    state.parryFlash = Math.max(0, state.parryFlash - dt);
    this.ripple = Math.max(0, this.ripple - dt * 4);

    // --- visuals: snap up fast (pop), fade a touch slower.
    const target = state.shieldActive ? 1 : 0;
    const rate = target > this.fade ? 18 : 9;
    this.fade += (target - this.fade) * Math.min(1, rate * dt);
    if (dt === 0) this.fade = target; // staged screenshots: no lag
    const gold = Math.min(1, state.parryFlash / 0.35);
    const visible = this.fade > 0.02 || gold > 0.02;
    this.group.visible = visible;
    if (!visible) return;

    state.centerPosition(this.center);
    this.group.position.set(this.center.x, state.position.y + 0.95, this.center.z);
    const opacity = Math.max(this.fade, gold);
    const t = ctx.game.time;
    const su = this.sphere.material.uniforms;
    su.uOpacity.value = opacity;
    su.uGold.value = gold;
    su.uTime.value = t;
    su.uRipple.value = this.ripple;
    this.sphere.scale.setScalar(0.82 + 0.18 * this.fade + gold * 0.06 + this.ripple * 0.03);
    for (let i = 0; i < this.rings.length; i++) {
      const ring = this.rings[i];
      const holder = ring.parent!;
      holder.rotation.y = t * (i === 0 ? 1.6 : -2.3);
      ring.material.uniforms.uOpacity.value = opacity * 0.7;
      ring.material.uniforms.uGold.value = gold;
    }
  }

  /** Raise the shield for `seconds` with no button held (a technique's guard). It drains Qi and breaks as any guard does. */
  brace(seconds: number): void {
    if (!(seconds > 0)) return;
    this.braced = Math.max(this.braced, seconds);
    this.broken = false;
    this.update(0, false);
  }

  /** Programmatic on/off (ICombat.setShield). Applies immediately, not next frame. */
  setForced(on: boolean): void {
    this.forced = on;
    if (on) this.broken = false;
    this.update(0, false);
  }
}
