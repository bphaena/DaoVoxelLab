/**
 * FlyingSwordVisual — the great glowing blade the cultivator surfs on.
 *
 *  - a ~3.4 unit xianxia sword: wide tapered diamond-section blade (dark jade-steel bevels) with a
 *    blazing cyan-white core strip (HDR, blooms), gold guard / pommel, wrapped hilt, vermilion tassel
 *  - soft additive under-glow (radial falloff, no hard edges) + a qi light washing roofs below
 *  - summon: flash + the sword sweeps in spinning from behind; dismiss: it darts ahead and fades
 *  - wind trail: a camera-facing ribbon that tapers and fades to nothing at the tail and both edges,
 *    cyan normally, hotter gold and longer while Qi-boosting
 *  - thin soft speed streaks whipping past while boosting
 */
import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  PlaneGeometry, PointLight, Vector3,
} from 'three';
import type { ShaderMaterial } from 'three';
import type { GameContext } from '../types';
import type { PlayerState } from './PlayerState';
import { RibbonMesh, StreakPool, hdr, makeGlowMaterial, makeRibbonMaterial, ribbonSide } from './glow';

const TRAIL_POINTS = 40;
const HISTORY = 64;
const SUMMON_TIME = 0.38;
const DISMISS_TIME = 0.24;
/** Height of the blade centre above the collision feet. */
const SWORD_Y = 0.1;
/** Sword layout along local Z (tip toward -Z, the direction of flight). */
const TIP_Z = -2.1;
const GUARD_Z = 0.78;
const POMMEL_Z = 1.3;
const TRAIL_Z = 1.05;

const TRAIL_CYAN = hdr(0x6ff2e0, 1.25);
const TRAIL_GOLD = hdr(0xffb648, 1.9);
const CORE_CALM = hdr(0xa8fff2, 1.0);
const CORE_BOOST = hdr(0xffe9b0, 1.5);

function damp(current: number, target: number, rate: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}
function dampAngle(current: number, target: number, rate: number, dt: number): number {
  let d = target - current;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  return current + d * (1 - Math.exp(-rate * dt));
}

/** Blade outline: [z, half width]. */
const PROFILE: ReadonlyArray<readonly [number, number]> = [
  [GUARD_Z, 0.24], [0.42, 0.34], [-0.85, 0.3], [-1.5, 0.21], [-1.88, 0.11], [TIP_Z, 0],
];
const RIDGE = 0.065;

/** Diamond cross-section tapered blade, flat shaded (the dark bevels). */
function makeBladeGeometry(): BufferGeometry {
  const v: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[]) => { v.push(...a, ...b, ...c, ...a, ...c, ...d); };
  for (let i = 0; i < PROFILE.length - 1; i++) {
    const [z0, w0] = PROFILE[i], [z1, w1] = PROFILE[i + 1];
    const h0 = RIDGE * (w0 > 0 ? 1 : 0), h1 = RIDGE * (w1 > 0 ? 1 : 0.2);
    for (const sy of [1, -1]) {
      for (const sx of [1, -1]) {
        const ridge0 = [0, sy * h0, z0], ridge1 = [0, sy * h1, z1];
        const edge0 = [sx * w0, 0, z0], edge1 = [sx * w1, 0, z1];
        // wind so the normal points outward
        if (sx * sy > 0) quad(ridge0, edge0, edge1, ridge1);
        else quad(ridge0, ridge1, edge1, edge0);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(v), 3));
  g.computeVertexNormals();
  return g;
}

/** Glowing core strip lying on the ridge (both faces): white-hot centre line, cyan shoulders. */
function makeCoreGeometry(): BufferGeometry {
  const pos: number[] = [], col: number[] = [];
  const centre = [1.9, 2.9, 2.8], rim = [0.2, 1.25, 1.12];
  const push = (p: number[], c: number[]) => { pos.push(...p); col.push(...c); };
  for (let i = 0; i < PROFILE.length - 1; i++) {
    const [z0, w0] = PROFILE[i], [z1, w1] = PROFILE[i + 1];
    const c0 = w0 * 0.5, c1 = w1 * 0.5;
    for (const sy of [1, -1]) {
      const y0 = sy * (RIDGE + 0.006), y1 = sy * (RIDGE * (w1 > 0 ? 1 : 0.2) + 0.006);
      const ye0 = sy * (RIDGE * 0.5 + 0.008), ye1 = sy * (RIDGE * (w1 > 0 ? 0.5 : 0.2) + 0.008);
      for (const sx of [1, -1]) {
        const a = [0, y0, z0], b = [0, y1, z1], c = [sx * c1, ye1, z1], d = [sx * c0, ye0, z0];
        if (sx * sy > 0) { push(a, centre); push(d, rim); push(c, rim); push(a, centre); push(c, rim); push(b, centre); }
        else { push(a, centre); push(b, centre); push(c, rim); push(a, centre); push(c, rim); push(d, rim); }
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  return g;
}

export class FlyingSwordVisual {
  private readonly group = new Group();
  private readonly model = new Group();
  private readonly bladeMat: MeshStandardMaterial;
  private readonly coreMat: MeshBasicMaterial;
  private readonly underGlow: Mesh;
  private readonly underGlowMat: ShaderMaterial;
  private readonly aura: Mesh;
  private readonly auraMat: ShaderMaterial;
  private readonly light: PointLight;
  private readonly disposables: Array<{ dispose(): void }> = [];

  private readonly trail: RibbonMesh;
  private readonly trailMat: ShaderMaterial;
  private readonly streaks: StreakPool;
  // ring buffer of tail positions
  private readonly histPos = new Float32Array(HISTORY * 3);
  private readonly histAge = new Float32Array(HISTORY).fill(99);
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
  private readonly fwd = new Vector3(0, 0, -1);
  private readonly sideAxis = new Vector3(1, 0, 0);
  private readonly tan = new Vector3();
  private readonly side = new Vector3();
  private readonly tmp = new Vector3();
  private readonly tmp2 = new Vector3();
  private readonly tmp3 = new Vector3();
  private readonly color = new Color();

  constructor(private readonly ctx: GameContext, private readonly state: PlayerState) {
    this.group.name = 'FlyingSword';
    this.group.visible = false;
    this.group.add(this.model);

    // ---- sword model: tip toward local -Z, lying flat so the rider stands on the flat of the blade
    this.bladeMat = new MeshStandardMaterial({
      color: 0x2c6f72, roughness: 0.32, metalness: 0.55, emissive: 0x14585a, emissiveIntensity: 0.7, flatShading: true,
    });
    const gold = new MeshStandardMaterial({ color: 0xf0bd45, roughness: 0.32, metalness: 0.6, emissive: 0x7a4d08, emissiveIntensity: 0.9 });
    const dark = new MeshStandardMaterial({ color: 0x23202b, roughness: 0.7 });
    const red = new MeshStandardMaterial({ color: 0xd9452e, roughness: 0.7, emissive: 0x2a0c06 });
    this.coreMat = new MeshBasicMaterial({ vertexColors: true, color: CORE_CALM.clone() });
    this.disposables.push(this.bladeMat, gold, dark, red, this.coreMat);

    const blade = new Mesh(makeBladeGeometry(), this.bladeMat);
    blade.castShadow = true;
    const core = new Mesh(makeCoreGeometry(), this.coreMat);
    this.model.add(blade, core);
    this.disposables.push(blade.geometry, core.geometry);

    const add = (mat: MeshStandardMaterial, w: number, h: number, d: number, x: number, y: number, z: number, shadow = true): Mesh => {
      const m = new Mesh(new BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = shadow;
      this.model.add(m);
      this.disposables.push(m.geometry);
      return m;
    };
    // guard: a broad gold cross-piece with swept-forward wings and a jewel
    add(gold, 0.78, 0.14, 0.17, 0, 0, GUARD_Z + 0.06);
    add(gold, 0.17, 0.14, 0.22, -0.44, 0, GUARD_Z - 0.03).rotation.y = 0.5;
    add(gold, 0.17, 0.14, 0.22, 0.44, 0, GUARD_Z - 0.03).rotation.y = -0.5;
    add(gold, 0.22, 0.17, 0.22, 0, 0, GUARD_Z + 0.04).rotation.y = Math.PI / 4;
    add(dark, 0.12, 0.1, 0.36, 0, 0, GUARD_Z + 0.3); // wrapped hilt
    add(gold, 0.135, 0.115, 0.05, 0, 0, GUARD_Z + 0.26);
    add(gold, 0.135, 0.115, 0.05, 0, 0, GUARD_Z + 0.38);
    add(gold, 0.2, 0.16, 0.14, 0, 0, POMMEL_Z - 0.04); // pommel
    add(red, 0.05, 0.34, 0.05, 0, -0.2, POMMEL_Z + 0.02, false); // tassel
    add(red, 0.09, 0.09, 0.09, 0, -0.38, POMMEL_Z + 0.02, false);

    // soft glow lying under the blade (radial falloff: no visible quad edges)
    this.underGlowMat = makeGlowMaterial(hdr(0x6ff2e0, 1.3), 0.55, 1.6);
    this.underGlow = new Mesh(new PlaneGeometry(1.9, 5.2), this.underGlowMat);
    this.underGlow.rotation.x = -Math.PI / 2;
    this.underGlow.position.set(0, -0.09, -0.55);
    this.underGlow.renderOrder = 3;
    this.model.add(this.underGlow);
    // camera-facing aura around the whole sword
    this.auraMat = makeGlowMaterial(hdr(0x6ff2e0, 1.0), 0.3, 2.2);
    this.aura = new Mesh(new PlaneGeometry(1, 1), this.auraMat);
    this.aura.renderOrder = 3;
    this.aura.frustumCulled = false;
    this.aura.visible = false;
    this.disposables.push(this.underGlow.geometry, this.underGlowMat, this.aura.geometry, this.auraMat);

    // Always present (intensity 0 when idle) so toggling flight never changes the light count / recompiles shaders.
    this.light = new PointLight(0x6ff2e0, 0, 9, 2);
    this.light.castShadow = false;

    // ---- trail + streaks
    this.trailMat = makeRibbonMaterial({ additive: true, power: 1.7, whiten: 0.6 });
    this.trail = new RibbonMesh(TRAIL_POINTS, this.trailMat, 4);
    this.trail.mesh.visible = false;
    this.streaks = new StreakPool(18);
    this.disposables.push(this.trailMat);

    ctx.scene.add(this.group, this.aura, this.light, this.trail.mesh, this.streaks.mesh);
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
    fx.burst({ position: p, color: 0x6ff2e0, count: 14, speed: 6, life: 0.4, size: 0.1, gravity: 0, glow: true });
  }

  dismiss(): void {
    if (!this.active) return;
    this.active = false;
    this.dismissing = DISMISS_TIME;
    const p = this.tmp.copy(this.state.position);
    this.ctx.voxel.fx.burst({ position: p, color: 0xbffcf2, count: 10, speed: 4, life: 0.3, size: 0.09, gravity: 0, glow: true });
  }

  /** Snap visibility to the current flying state without animations (teleport / spawn). */
  sync(): void {
    this.active = this.state.flying;
    this.presence = this.active ? 1 : 0;
    this.dismissing = 0;
    this.yaw = this.state.yaw;
    this.histAge.fill(99);
    this.streaks.clear();
  }

  update(dt: number, time: number, visualYOffset: number, cameraRoll: number): void {
    const s = this.state, v = s.velocity;
    const speed = v.length();
    const cam = this.ctx.camera;
    // follow the state even if flight was toggled without going through summon()/dismiss()
    if (s.flying && !this.active) this.summon();
    else if (!s.flying && this.active) this.dismiss();

    // ---- presence animation
    if (this.active) this.presence = Math.min(1, this.presence + dt / SUMMON_TIME);
    else if (this.dismissing > 0) {
      this.dismissing -= dt;
      this.presence = Math.max(0, this.dismissing / DISMISS_TIME);
    } else this.presence = 0;

    this.boostGlow = damp(this.boostGlow, s.flyBoosting ? 1 : 0, 8, dt);
    const boost = this.boostGlow;
    const visible = this.presence > 0.001;
    this.group.visible = visible;
    this.aura.visible = visible;
    this.light.intensity = visible ? this.presence * (3 + boost * 3) : 0;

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
      const pulse = 0.9 + Math.sin(time * 7) * 0.1;
      this.coreMat.color.copy(CORE_CALM).lerp(CORE_BOOST, boost).multiplyScalar(pulse);
      this.bladeMat.emissiveIntensity = (0.7 + boost * 0.5) * pulse;
      this.underGlowMat.uniforms.uOpacity.value = (0.5 + boost * 0.3) * pulse * e;
      (this.underGlowMat.uniforms.uColor.value as Color).copy(TRAIL_CYAN).lerp(TRAIL_GOLD, boost * 0.6).multiplyScalar(0.85);
      // below the blade: washes roofs / ground you skim over without blowing out the blade or the rider
      this.light.position.set(g.position.x, g.position.y - 0.7, g.position.z);

      g.updateMatrixWorld(true);
      this.tail.set(0, 0, TRAIL_Z).applyMatrix4(g.matrixWorld);
      this.fwd.set(0, 0, -1).transformDirection(g.matrixWorld);
      this.sideAxis.set(1, 0, 0).transformDirection(g.matrixWorld);

      // aura billboard centred on the blade
      this.aura.position.set(0, 0, -0.6).applyMatrix4(g.matrixWorld);
      this.aura.quaternion.copy(cam.quaternion);
      this.aura.scale.setScalar((3.4 + boost * 1.2) * (0.4 + 0.6 * ease));
      this.auraMat.uniforms.uOpacity.value = (0.22 + boost * 0.2) * pulse * e;
      (this.auraMat.uniforms.uColor.value as Color).copy(TRAIL_CYAN).lerp(TRAIL_GOLD, boost * 0.5).multiplyScalar(0.7);
    }

    this.updateTrail(dt, speed, visible && this.active);

    // ---- boost speed streaks: thin soft lines hanging in the air around the flight path
    if (s.flying && s.flyBoosting && speed > 6) {
      this.streakTimer -= dt;
      if (this.streakTimer <= 0) {
        this.streakTimer = 0.028;
        const dir = this.tmp2.copy(v).multiplyScalar(1 / speed);
        // random offset perpendicular to the flight direction, in a ring around the rider
        const up = this.tmp3.set(0, 1, 0);
        if (Math.abs(dir.y) > 0.95) up.set(1, 0, 0);
        const sx = this.tmp.copy(dir).cross(up).normalize();
        const sy = up.copy(sx).cross(dir).normalize();
        const ang = Math.random() * Math.PI * 2;
        const rad = 2.2 + Math.random() * 2.6;
        const ahead = 3 + Math.random() * 9;
        const len = 1.6 + Math.random() * 2.2;
        const ox = s.position.x + dir.x * ahead + (sx.x * Math.cos(ang) + sy.x * Math.sin(ang)) * rad;
        const oy = s.position.y + 0.8 + dir.y * ahead + (sx.y * Math.cos(ang) + sy.y * Math.sin(ang)) * rad;
        const oz = s.position.z + dir.z * ahead + (sx.z * Math.cos(ang) + sy.z * Math.sin(ang)) * rad;
        const gold = Math.random() < 0.5;
        this.streaks.spawn(
          ox, oy, oz, ox + dir.x * len, oy + dir.y * len, oz + dir.z * len,
          0.016 + Math.random() * 0.012, 0.2,
          gold ? 0.9 : 0.4, gold ? 0.75 : 0.9, gold ? 0.4 : 0.85,
        );
      }
    }
    this.streaks.update(dt, cam);
  }

  private updateTrail(dt: number, speed: number, emitting: boolean): void {
    for (let i = 0; i < HISTORY; i++) this.histAge[i] += dt;
    this.sampleTimer -= dt;
    if (emitting && this.sampleTimer <= 0) {
      this.sampleTimer = 1 / 90;
      this.histHead = (this.histHead + 1) % HISTORY;
      const k = this.histHead * 3;
      this.histPos[k] = this.tail.x; this.histPos[k + 1] = this.tail.y; this.histPos[k + 2] = this.tail.z;
      this.histAge[this.histHead] = 0;
    }
    const boost = this.boostGlow;
    const cam = this.ctx.camera;
    // bounded in time and in length, so at boost speed it never streams back past the camera
    const life = 0.42;
    const maxLen = 3.6 + boost * 1.6;
    const speedK = Math.min(1, speed / Math.max(1, this.ctx.tuning.flySpeed));
    const bright = (0.25 + 0.75 * speedK) * this.presence;
    const halfW = 0.36 + boost * 0.1;
    this.color.copy(TRAIL_CYAN).lerp(TRAIL_GOLD, boost);

    // Resample the history at even arc-length steps: i = 0 sits on the live tail, the last point is
    // maxLen back along the path (or wherever the live samples run out).
    let anyAlive = false;
    let hi = 0; // history cursor (0 = newest)
    let ax = this.tail.x, ay = this.tail.y, az = this.tail.z; // segment start (newer)
    let acc = 0; // arc length consumed up to (ax,ay,az)
    let px = ax, py = ay, pz = az;
    let prevX = px + this.fwd.x, prevY = py + this.fwd.y, prevZ = pz + this.fwd.z;
    let ended = !emitting;
    const step = maxLen / (TRAIL_POINTS - 1);
    for (let i = 0; i < TRAIL_POINTS; i++) {
      const want = i * step;
      let fade = 0;
      if (!ended) {
        // advance along the history polyline until arc length `want` is reached
        for (;;) {
          if (hi >= HISTORY) { ended = true; break; }
          const idx = (this.histHead - hi + HISTORY) % HISTORY;
          if (this.histAge[idx] > life) { ended = true; break; }
          const k = idx * 3;
          const bx = this.histPos[k], by = this.histPos[k + 1], bz = this.histPos[k + 2];
          const seg = Math.hypot(bx - ax, by - ay, bz - az);
          if (acc + seg >= want && seg > 1e-6) {
            const t = (want - acc) / seg;
            px = ax + (bx - ax) * t; py = ay + (by - ay) * t; pz = az + (bz - az) * t;
            const age = this.histAge[idx];
            fade = (1 - want / maxLen) * Math.max(0, 1 - age / life);
            break;
          }
          acc += seg;
          ax = bx; ay = by; az = bz;
          hi++;
        }
        if (i === 0 && !ended) fade = 1;
      }
      if (ended) {
        px = ax; py = ay; pz = az;
        fade = 0;
      }
      if (fade > 0.002) anyAlive = true;
      // tangent from the previous (newer) point to this one
      this.tan.set(prevX - px, prevY - py, prevZ - pz);
      if (this.tan.lengthSq() < 1e-10) this.tan.copy(this.fwd);
      ribbonSide(cam, px, py, pz, this.tan, this.sideAxis, this.side);
      // taper: full width at the sword narrowing to a point; alpha eases out toward the tail
      const w = halfW * (0.12 + 0.88 * Math.pow(fade, 0.6));
      const a = fade * fade * (3 - 2 * fade) * bright;
      // hotter (whiter) right behind the sword, saturated toward the tail
      const heat = 1 + fade * fade * 0.5;
      this.trail.set(i, px, py, pz, this.side.x * w, this.side.y * w, this.side.z * w, this.color.r * heat, this.color.g * heat, this.color.b * heat, a);
      prevX = px; prevY = py; prevZ = pz;
    }
    this.trail.mesh.visible = anyAlive;
    if (anyAlive) this.trail.commit();
  }

  dispose(): void {
    this.ctx.scene.remove(this.group, this.aura, this.light, this.trail.mesh, this.streaks.mesh);
    this.trail.dispose();
    this.streaks.dispose();
    for (const d of this.disposables) d.dispose();
  }
}
