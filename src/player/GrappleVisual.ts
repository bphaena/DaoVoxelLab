/**
 * GrappleVisual — the glowing cyan -> gold Qi tether.
 *
 * A camera-facing ribbon (soft outer glow + hot core) from the hand to the hook point with an
 * animated wobble that tightens as the line reels in, a pulsing hook spark at the anchor, a
 * fast "shoot out" on fire and a whip-back on release / miss. Additive + un-tonemapped so the
 * bloom pass catches it.
 */
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Group, Mesh,
  MeshBasicMaterial, OctahedronGeometry, Vector3,
} from 'three';
import type { GameContext } from '../types';

const SEGMENTS = 30;
const CYAN = new Color(0x6ff2e0);
const GOLD = new Color(0xffd36b);
const EXTEND_TIME = 0.07;
const RETRACT_TIME = 0.16;

type Mode = 'idle' | 'attached' | 'retract' | 'miss';

class Ribbon {
  readonly mesh: Mesh;
  readonly positions: Float32Array;
  readonly colors: Float32Array;
  private readonly geo: BufferGeometry;

  constructor(readonly halfWidth: number, readonly brightness: number) {
    this.positions = new Float32Array(SEGMENTS * 2 * 3);
    this.colors = new Float32Array(SEGMENTS * 2 * 3);
    const index: number[] = [];
    for (let i = 0; i < SEGMENTS - 1; i++) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    this.geo = new BufferGeometry();
    const pos = new BufferAttribute(this.positions, 3);
    const col = new BufferAttribute(this.colors, 3);
    pos.setUsage(DynamicDrawUsage);
    col.setUsage(DynamicDrawUsage);
    this.geo.setAttribute('position', pos);
    this.geo.setAttribute('color', col);
    this.geo.setIndex(index);
    this.mesh = new Mesh(this.geo, new MeshBasicMaterial({
      vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false,
      side: DoubleSide, toneMapped: false, fog: false,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  commit(): void {
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }

  dispose(): void {
    this.geo.dispose();
    (this.mesh.material as MeshBasicMaterial).dispose();
  }
}

export class GrappleVisual {
  private readonly group = new Group();
  private readonly glow = new Ribbon(0.17, 0.9);
  private readonly core = new Ribbon(0.05, 3.2);
  private readonly spark: Mesh;
  private readonly sparkHalo: Mesh;
  private mode: Mode = 'idle';
  private timer = 0;
  private age = 0;
  private startDist = 1;
  private readonly tip = new Vector3();

  private readonly dir = new Vector3();
  private readonly axisA = new Vector3();
  private readonly axisB = new Vector3();
  private readonly point = new Vector3();
  private readonly widthVec = new Vector3();
  private readonly toCam = new Vector3();
  private readonly end = new Vector3();
  private readonly color = new Color();

  constructor(private readonly ctx: GameContext) {
    this.group.name = 'GrappleTether';
    this.group.visible = false;
    this.group.add(this.glow.mesh, this.core.mesh);
    const sparkGeo = new OctahedronGeometry(0.2, 0);
    this.spark = new Mesh(sparkGeo, new MeshBasicMaterial({
      color: 0xfff1c0, transparent: true, blending: AdditiveBlending, depthWrite: false, toneMapped: false, fog: false,
    }));
    this.sparkHalo = new Mesh(sparkGeo, new MeshBasicMaterial({
      color: 0xffb84a, transparent: true, opacity: 0.35, blending: AdditiveBlending, depthWrite: false, toneMapped: false, fog: false,
    }));
    this.spark.frustumCulled = false;
    this.sparkHalo.frustumCulled = false;
    this.group.add(this.spark, this.sparkHalo);
    ctx.scene.add(this.group);
  }

  /** The hook latched at `anchor`. */
  latch(anchor: Vector3, hand: Vector3): void {
    this.mode = 'attached';
    this.timer = 0;
    this.age = 0;
    this.tip.copy(anchor);
    this.startDist = Math.max(1, anchor.distanceTo(hand));
    this.ctx.voxel.fx.burst({ position: anchor, color: 0xffd36b, count: 14, speed: 5, life: 0.4, size: 0.12, gravity: 0.2, glow: true });
    this.ctx.voxel.fx.flash(anchor, 0x9ff5e6, 2.2, 0.18);
  }

  /** The shot hit nothing in range: whip out toward `point` and back. */
  miss(point: Vector3, hand: Vector3): void {
    this.mode = 'miss';
    this.timer = 0;
    this.age = 0;
    this.tip.copy(point);
    this.startDist = Math.max(1, point.distanceTo(hand));
  }

  release(): void {
    if (this.mode !== 'attached') return;
    this.mode = 'retract';
    this.timer = 0;
  }

  /** Hard reset (teleport / respawn). */
  hide(): void {
    this.mode = 'idle';
    this.group.visible = false;
  }

  update(dt: number, time: number, hand: Vector3): void {
    if (this.mode === 'idle') {
      if (this.group.visible) this.group.visible = false;
      return;
    }
    this.timer += dt;
    this.age += dt;

    // how far along hand -> tip the line currently reaches, and how bright it is
    let extend = 1, alpha = 1;
    if (this.mode === 'attached') {
      extend = Math.min(1, this.timer / EXTEND_TIME);
    } else if (this.mode === 'retract') {
      extend = 1 - this.timer / RETRACT_TIME;
      alpha = extend;
    } else {
      const out = 0.1;
      extend = this.timer < out ? this.timer / out : 1 - (this.timer - out) / (RETRACT_TIME * 1.3);
      alpha = 0.75 * Math.min(1, extend * 1.5);
    }
    if (extend <= 0 || !Number.isFinite(hand.x + hand.y + hand.z + this.tip.x + this.tip.y + this.tip.z)) {
      this.hide();
      return;
    }
    this.group.visible = true;

    const end = this.end.copy(hand).lerp(this.tip, extend);
    const dir = this.dir.copy(end).sub(hand);
    const len = dir.length();
    if (len < 1e-3) dir.set(0, 1, 0);
    else dir.multiplyScalar(1 / len);
    // two axes perpendicular to the line for the wobble
    if (Math.abs(dir.y) > 0.95) this.axisA.set(1, 0, 0);
    else this.axisA.set(0, 1, 0);
    this.axisA.cross(dir).normalize();
    this.axisB.copy(dir).cross(this.axisA).normalize();

    // slack: big right after firing, tightening as it reels in / over time
    const reel = Math.min(1, len / this.startDist);
    const slack = (0.1 + 0.75 * Math.exp(-this.age * 5)) * (0.25 + 0.75 * reel) * Math.min(1, len / 6);
    const camPos = this.ctx.camera.position;

    for (let i = 0; i < SEGMENTS; i++) {
      const u = i / (SEGMENTS - 1);
      const envelope = Math.sin(Math.PI * u);
      const wa = Math.sin(u * 13 - time * 17) * slack * envelope;
      const wb = Math.cos(u * 9 - time * 13 + 1.7) * slack * envelope * 0.8;
      const p = this.point.copy(hand).lerp(end, u).addScaledVector(this.axisA, wa).addScaledVector(this.axisB, wb);
      // face the camera
      this.toCam.copy(camPos).sub(p);
      this.widthVec.copy(dir).cross(this.toCam);
      const wl = this.widthVec.length();
      if (wl < 1e-5) this.widthVec.copy(this.axisA);
      else this.widthVec.multiplyScalar(1 / wl);

      // cyan at the hand -> gold at the hook, with qi pulses racing toward the anchor
      const pulse = 0.72 + 0.28 * Math.sin(u * 22 - time * 30);
      this.color.copy(CYAN).lerp(GOLD, u * u);
      for (let r = 0; r < 2; r++) {
        const rb = r === 0 ? this.glow : this.core;
        const taper = rb === this.glow ? 0.6 + 0.4 * envelope : 1;
        // keep a readable on-screen width far down the line
        const hw = rb.halfWidth * taper * Math.max(1, wl * 0.05);
        const k = i * 6;
        rb.positions[k] = p.x + this.widthVec.x * hw;
        rb.positions[k + 1] = p.y + this.widthVec.y * hw;
        rb.positions[k + 2] = p.z + this.widthVec.z * hw;
        rb.positions[k + 3] = p.x - this.widthVec.x * hw;
        rb.positions[k + 4] = p.y - this.widthVec.y * hw;
        rb.positions[k + 5] = p.z - this.widthVec.z * hw;
        const b = rb.brightness * pulse * alpha;
        const cr = this.color.r * b, g = this.color.g * b, bl = this.color.b * b;
        rb.colors[k] = cr; rb.colors[k + 1] = g; rb.colors[k + 2] = bl;
        rb.colors[k + 3] = cr; rb.colors[k + 4] = g; rb.colors[k + 5] = bl;
      }
    }
    this.glow.commit();
    this.core.commit();

    // hook spark
    const beat = 1 + 0.25 * Math.sin(time * 24);
    const sparkScale = (this.mode === 'attached' ? 1 : 0.6) * alpha * beat * (1 + 1.6 * Math.exp(-this.age * 9));
    this.spark.position.copy(end);
    this.spark.scale.setScalar(sparkScale);
    this.spark.rotation.set(time * 5, time * 7, 0);
    this.sparkHalo.position.copy(end);
    this.sparkHalo.scale.setScalar(sparkScale * 2.3);
    this.sparkHalo.rotation.set(-time * 3, time * 2, time * 4);
  }

  dispose(): void {
    this.ctx.scene.remove(this.group);
    this.glow.dispose();
    this.core.dispose();
    this.spark.geometry.dispose();
    (this.spark.material as MeshBasicMaterial).dispose();
    (this.sparkHalo.material as MeshBasicMaterial).dispose();
  }
}
