/**
 * FlyingSwordVisual — the glowing blade the cultivator surfs on.
 *
 *  - emissive 3D sword (blade, fuller, guard, hilt, tassel, soft halo) under the feet
 *  - summon: flash + the sword sweeps in spinning from behind; dismiss: it darts ahead and fades
 *  - wind trail: a cross-ribbon following the tail, brighter / longer / gold-hot when Qi-boosting
 *  - speed streak particles while boosting, plus a soft qi light under the rider
 */
import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Group, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, PointLight, Vector3,
} from 'three';
import type { GameContext } from '../types';
import type { PlayerState } from './PlayerState';

const TRAIL_POINTS = 44;
const SUMMON_TIME = 0.38;
const DISMISS_TIME = 0.24;
/** Height of the blade centre above the collision feet. */
const SWORD_Y = 0.1;
const TAIL_Z = 1.25;
const CYAN = new Color(0x6ff2e0);
const HOT = new Color(0xffe7a8);

function damp(current: number, target: number, rate: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}
function dampAngle(current: number, target: number, rate: number, dt: number): number {
  let d = target - current;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  return current + d * (1 - Math.exp(-rate * dt));
}

export class FlyingSwordVisual {
  private readonly group = new Group();
  private readonly model = new Group();
  private readonly halo: Mesh;
  private readonly fuller: Mesh;
  private readonly bladeMat: MeshStandardMaterial;
  private readonly light: PointLight;

  private readonly trail: Mesh;
  private readonly trailGeo: BufferGeometry;
  private readonly trailPos: Float32Array;
  private readonly trailCol: Float32Array;
  // ring buffer of tail samples
  private readonly histPos = new Float32Array(TRAIL_POINTS * 3);
  private readonly histSide = new Float32Array(TRAIL_POINTS * 3);
  private readonly histUp = new Float32Array(TRAIL_POINTS * 3);
  private readonly histAge = new Float32Array(TRAIL_POINTS).fill(99);
  private histHead = 0;
  private sampleTimer = 0;

  private active = false;
  /** 0 = gone, 1 = fully summoned. */
  private presence = 0;
  private dismissing = 0;
  private yaw = 0;
  private pitch = 0;
  private roll = 0;
  private boostGlow = 0;
  private streakTimer = 0;

  private readonly tail = new Vector3();
  private readonly side = new Vector3();
  private readonly up = new Vector3();
  private readonly tmp = new Vector3();
  private readonly tmp2 = new Vector3();
  private readonly color = new Color();

  constructor(private readonly ctx: GameContext, private readonly state: PlayerState) {
    this.group.name = 'FlyingSword';
    this.group.visible = false;
    this.group.add(this.model);

    // ---- sword model: tip toward local -Z, lying flat so the rider stands on the flat of the blade
    this.bladeMat = new MeshStandardMaterial({
      color: 0xd9f4ee, roughness: 0.3, metalness: 0.35, emissive: 0x2fbfae, emissiveIntensity: 0.55,
    });
    const gold = new MeshStandardMaterial({ color: 0xe9b949, roughness: 0.35, metalness: 0.7, emissive: 0x4a3206 });
    const dark = new MeshStandardMaterial({ color: 0x23202b, roughness: 0.7 });
    const red = new MeshStandardMaterial({ color: 0xd9452e, roughness: 0.7, emissive: 0x2a0c06 });
    const add = (mat: MeshStandardMaterial | MeshBasicMaterial, w: number, h: number, d: number, x: number, y: number, z: number, shadow = true): Mesh => {
      const m = new Mesh(new BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = shadow;
      this.model.add(m);
      return m;
    };
    add(this.bladeMat, 0.34, 0.05, 2.1, 0, 0, -0.2); // blade: z in [-1.25, 0.85]
    add(this.bladeMat, 0.26, 0.05, 0.3, 0, 0, -1.38);
    const tip = add(this.bladeMat, 0.2, 0.05, 0.2, 0, 0, -1.55);
    tip.rotation.y = Math.PI / 4;
    this.fuller = add(new MeshBasicMaterial({ color: 0x8fe9da }), 0.07, 0.062, 2.0, 0, 0, -0.3, false);
    add(gold, 0.62, 0.1, 0.13, 0, 0, 0.9); // guard
    add(gold, 0.1, 0.16, 0.13, -0.3, 0.04, 0.9);
    add(gold, 0.1, 0.16, 0.13, 0.3, 0.04, 0.9);
    add(dark, 0.11, 0.09, 0.42, 0, 0, 1.17); // hilt
    add(gold, 0.15, 0.13, 0.13, 0, 0, 1.42); // pommel
    add(red, 0.05, 0.3, 0.05, 0, -0.18, 1.46, false); // tassel
    this.halo = add(new MeshBasicMaterial({
      color: 0x6ff2e0, transparent: true, opacity: 0.22, blending: AdditiveBlending, depthWrite: false, toneMapped: false,
    }), 0.8, 0.03, 3.3, 0, -0.03, -0.25, false);

    // Always present (intensity 0 when idle) so toggling flight never changes the light count / recompiles shaders.
    this.light = new PointLight(0x6ff2e0, 0, 9, 2);
    this.light.position.set(0, 0.3, 0);
    this.light.castShadow = false;
    ctx.scene.add(this.light);

    // ---- trail: two ribbons (flat + upright) sharing one geometry
    const verts = TRAIL_POINTS * 4;
    this.trailPos = new Float32Array(verts * 3);
    this.trailCol = new Float32Array(verts * 3);
    const index: number[] = [];
    for (let strip = 0; strip < 2; strip++) {
      const base = strip * TRAIL_POINTS * 2;
      for (let i = 0; i < TRAIL_POINTS - 1; i++) {
        const a = base + i * 2;
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    this.trailGeo = new BufferGeometry();
    const pos = new BufferAttribute(this.trailPos, 3);
    const col = new BufferAttribute(this.trailCol, 3);
    pos.setUsage(DynamicDrawUsage);
    col.setUsage(DynamicDrawUsage);
    this.trailGeo.setAttribute('position', pos);
    this.trailGeo.setAttribute('color', col);
    this.trailGeo.setIndex(index);
    this.trail = new Mesh(this.trailGeo, new MeshBasicMaterial({
      vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide,
      toneMapped: false, fog: false,
    }));
    this.trail.frustumCulled = false;
    this.trail.visible = false;
    this.trail.renderOrder = 4;

    ctx.scene.add(this.group, this.trail);
    this.yaw = state.yaw;
  }

  summon(): void {
    if (this.active) return;
    this.active = true;
    this.dismissing = 0;
    this.presence = Math.min(this.presence, 0.02);
    this.yaw = this.state.yaw;
    this.pitch = 0;
    this.histAge.fill(99);
    const p = this.tmp.copy(this.state.position);
    p.y += 0.2;
    const fx = this.ctx.voxel.fx;
    fx.flash(p, 0x8ff7ea, 3.2, 0.3);
    fx.shockwave(p, 0x6ff2e0, 2.6, 0.35);
    fx.burst({ position: p, color: 0x6ff2e0, count: 22, speed: 6, life: 0.5, size: 0.13, gravity: 0, glow: true });
  }

  dismiss(): void {
    if (!this.active) return;
    this.active = false;
    this.dismissing = DISMISS_TIME;
    const p = this.tmp.copy(this.state.position);
    this.ctx.voxel.fx.burst({ position: p, color: 0xbffcf2, count: 12, speed: 4, life: 0.35, size: 0.1, gravity: 0, glow: true });
  }

  /** Snap visibility to the current flying state without animations (teleport / spawn). */
  sync(): void {
    this.active = this.state.flying;
    this.presence = this.active ? 1 : 0;
    this.dismissing = 0;
    this.yaw = this.state.yaw;
    this.histAge.fill(99);
  }

  update(dt: number, time: number, visualYOffset: number, cameraRoll: number): void {
    const s = this.state, v = s.velocity;
    const speed = v.length();

    // ---- presence animation
    if (this.active) this.presence = Math.min(1, this.presence + dt / SUMMON_TIME);
    else if (this.dismissing > 0) {
      this.dismissing -= dt;
      this.presence = Math.max(0, this.dismissing / DISMISS_TIME);
    } else this.presence = 0;

    this.boostGlow = damp(this.boostGlow, s.flyBoosting ? 1 : 0, 8, dt);
    const visible = this.presence > 0.001;
    this.group.visible = visible;
    this.light.intensity = visible ? this.presence * (3 + this.boostGlow * 3) : 0;

    if (visible) {
      const e = this.presence;
      const ease = 1 - Math.pow(1 - e, 3);
      // orientation: nose follows the look yaw, pitches with climb / dive, banks with the camera
      this.yaw = dampAngle(this.yaw, s.yaw, 12, dt);
      const climb = speed > 2 ? Math.asin(Math.max(-1, Math.min(1, v.y / speed))) : 0;
      this.pitch = damp(this.pitch, Math.max(-0.7, Math.min(0.7, climb)), 7, dt);
      this.roll = damp(this.roll, cameraRoll * 1.8, 8, dt);

      const g = this.group;
      g.position.set(s.position.x, s.position.y + visualYOffset + SWORD_Y + Math.sin(time * 2.6) * 0.03 * e, s.position.z);
      g.rotation.set(this.pitch, this.yaw, this.roll, 'YXZ');

      const m = this.model;
      if (this.active) {
        // sweep in from behind and above while spinning, with a little overshoot in scale
        const k = 1 - ease;
        m.position.set(0, k * 1.6, k * 3.6);
        m.rotation.set(0, k * Math.PI * 2.5, k * 1.2);
        m.scale.setScalar(0.25 + 0.75 * ease + Math.sin(e * Math.PI) * 0.18);
      } else {
        // dart forward and shrink away
        const k = 1 - e;
        m.position.set(0, k * 0.6, -k * 4.5);
        m.rotation.set(0, 0, k * 3);
        m.scale.setScalar(Math.max(0.01, e));
      }
      const pulse = 0.85 + Math.sin(time * 7) * 0.12;
      this.bladeMat.emissiveIntensity = (0.55 + this.boostGlow * 0.6) * pulse;
      (this.halo.material as MeshBasicMaterial).opacity = (0.1 + this.boostGlow * 0.1) * pulse * e;
      this.halo.scale.set(1 + this.boostGlow * 0.5, 1, 1 + this.boostGlow * 0.25);
      this.fuller.scale.x = 1 + this.boostGlow * 0.8;
      // below the blade: washes roofs / ground you skim over without blowing out the blade or the rider
      this.light.position.set(g.position.x, g.position.y - 0.7, g.position.z);

      // tail + basis in world space for the trail
      g.updateMatrixWorld(true);
      this.tail.set(0, 0, TAIL_Z).applyMatrix4(g.matrixWorld);
      this.side.set(1, 0, 0).transformDirection(g.matrixWorld);
      this.up.set(0, 1, 0).transformDirection(g.matrixWorld);
    }

    this.updateTrail(dt, speed, visible && this.active);

    // ---- boost streaks
    if (s.flying && s.flyBoosting && speed > 4) {
      this.streakTimer -= dt;
      if (this.streakTimer <= 0) {
        this.streakTimer = 0.04;
        const back = this.tmp2.copy(v).multiplyScalar(-1 / speed);
        const p = this.tmp.copy(this.tail);
        this.ctx.voxel.fx.burst({
          position: p, color: Math.random() < 0.5 ? 0xffe2a0 : 0x8ff7ea, count: 3, speed: speed * 0.35, life: 0.35,
          size: 0.11, gravity: 0, glow: true, direction: back, spread: 0.22,
        });
      }
    }
  }

  private updateTrail(dt: number, speed: number, emitting: boolean): void {
    // age every sample; add a new one at a fixed cadence while flying
    let anyAlive = false;
    for (let i = 0; i < TRAIL_POINTS; i++) this.histAge[i] += dt;
    this.sampleTimer -= dt;
    if (emitting && this.sampleTimer <= 0) {
      this.sampleTimer = 1 / 60;
      this.histHead = (this.histHead + 1) % TRAIL_POINTS;
      const k = this.histHead * 3;
      this.histPos[k] = this.tail.x; this.histPos[k + 1] = this.tail.y; this.histPos[k + 2] = this.tail.z;
      this.histSide[k] = this.side.x; this.histSide[k + 1] = this.side.y; this.histSide[k + 2] = this.side.z;
      this.histUp[k] = this.up.x; this.histUp[k + 1] = this.up.y; this.histUp[k + 2] = this.up.z;
      this.histAge[this.histHead] = 0;
    }
    // bounded in both time and length, so at boost speed it never streams back past the camera
    const life = 0.3 + this.boostGlow * 0.15;
    const maxLen = 3.4 + this.boostGlow * 1.6;
    const speedK = Math.min(1, speed / Math.max(1, this.ctx.tuning.flySpeed));
    const bright = (0.2 + 0.4 * speedK) * (0.8 + this.boostGlow * 0.5);
    let travelled = 0;
    this.color.copy(CYAN).lerp(HOT, this.boostGlow * 0.7);
    const P = this.trailPos, C = this.trailCol;
    let lastX = this.tail.x, lastY = this.tail.y, lastZ = this.tail.z;
    for (let i = 0; i < TRAIL_POINTS; i++) {
      // i = 0 is the newest sample (glued to the live tail so the ribbon never detaches)
      const idx = (this.histHead - i + TRAIL_POINTS) % TRAIL_POINTS;
      const k = idx * 3;
      const age = this.histAge[idx];
      let px = this.histPos[k], py = this.histPos[k + 1], pz = this.histPos[k + 2];
      if (i === 0 && emitting) { px = this.tail.x; py = this.tail.y; pz = this.tail.z; }
      let a = Math.max(0, 1 - age / life);
      if (a > 0) {
        travelled += Math.hypot(px - lastX, py - lastY, pz - lastZ);
        a *= Math.max(0, 1 - travelled / maxLen);
      }
      if (a > 0) anyAlive = true;
      // expired samples collapse onto the last live one (no long streaks to stale positions)
      else if (i > 0) { px = lastX; py = lastY; pz = lastZ; }
      lastX = px; lastY = py; lastZ = pz;
      const w = (0.2 + this.boostGlow * 0.16) * a;
      const b = a * a * bright;
      const r = this.color.r * b, g = this.color.g * b, bl = this.color.b * b;
      for (let strip = 0; strip < 2; strip++) {
        const H = strip === 0 ? this.histSide : this.histUp;
        const ww = strip === 0 ? w : w * 0.55;
        const o = (strip * TRAIL_POINTS * 2 + i * 2) * 3;
        P[o] = px + H[k] * ww; P[o + 1] = py + H[k + 1] * ww; P[o + 2] = pz + H[k + 2] * ww;
        P[o + 3] = px - H[k] * ww; P[o + 4] = py - H[k + 1] * ww; P[o + 5] = pz - H[k + 2] * ww;
        C[o] = r; C[o + 1] = g; C[o + 2] = bl;
        C[o + 3] = r; C[o + 4] = g; C[o + 5] = bl;
      }
    }
    this.trail.visible = anyAlive;
    if (anyAlive) {
      this.trailGeo.attributes.position.needsUpdate = true;
      this.trailGeo.attributes.color.needsUpdate = true;
    }
  }

  dispose(): void {
    this.ctx.scene.remove(this.group, this.trail, this.light);
    this.trailGeo.dispose();
  }
}
