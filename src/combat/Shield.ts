/**
 * Qi Shield (hold RMB on any slot). A translucent cyan fresnel sphere with rotating rune
 * rings around the player. Drains qi while held. An enemy projectile that touches it is
 * either
 *   - GOLD PARRIED — the shield was raised within `tuning.parryWindow` seconds: the shot is
 *     reflected straight back at the master that fired it (gold, faster, homing), or
 *   - blocked — it fizzles on the shield for a small qi cost.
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

const QI_DRAIN = 10; // per second
const BLOCK_COST = 5;
const PARRY_REFUND = 15;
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
  private onProjectile(_p: Projectile | null, point: THREE.Vector3): ShieldVerdict {
    const { ctx, projectiles } = this.kit;
    const state = ctx.player.state;
    const fx = ctx.voxel.fx;
    if (this.canParry()) {
      state.parryFlash = 0.35;
      state.qi = Math.min(state.maxQi, state.qi + PARRY_REFUND);
      ctx.events.emit('parry', { position: point.clone() });
      ctx.audio.play('parry');
      ctx.hud.toast('GOLD PARRY!', '#ffd36b');
      ctx.player.addShake(0.5);
      ctx.game.crosshair.hitMarker = 0.15;
      fx.flash(point, QI_GOLD, 2.2, 0.14);
      fx.shockwave(state.centerPosition(this.tmp), QI_GOLD, 3.4, 0.4);
      projectiles.emitBurst(point, QI_GOLD, 30, 10, 0.5, 0.2, 0.1, null, 1);
      return 'parry';
    }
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
    return 'block';
  }

  /** The raised shield would GOLD parry something touching it right now. */
  canParry(): boolean {
    const ctx = this.kit.ctx, state = ctx.player.state;
    return isGoldParry(state.shieldActive, state.shieldTime, ctx.tuning.parryWindow, this.gate.armed);
  }

  /**
   * A melee blow lands on the raised shield: GOLD parry inside the window, else a block that
   * costs qi. Returns null when the shield is down (the blow lands).
   */
  onMelee(point: THREE.Vector3): ShieldVerdict | null {
    if (!this.kit.ctx.player.state.shieldActive) return null;
    return this.onProjectile(null, point);
  }

  /** `held` = RMB is physically down this frame. */
  update(dt: number, held: boolean): void {
    const ctx = this.kit.ctx;
    const state = ctx.player.state;
    const want = (held || this.forced) && state.hp > 0;
    if (!held && !this.forced) this.broken = false;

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
        if (state.qi <= 0) {
          // Out of qi: the shield shatters and must be re-raised.
          state.shieldActive = false;
          this.broken = true;
          this.forced = false;
          ctx.audio.play('shieldBlock', 0.7, 0.6);
        }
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

  /** Programmatic on/off (ICombat.setShield). Applies immediately, not next frame. */
  setForced(on: boolean): void {
    this.forced = on;
    if (on) this.broken = false;
    this.update(0, false);
  }
}
