/**
 * GrappleVisual — the glowing Qi tether.
 *
 * A thick camera-facing ribbon from the hand to the hook point: a wide soft cyan glow (additive)
 * around a solid white-cyan core (HDR, blooms) with gold pulses racing toward the anchor, a wobble
 * that tightens as the line reels in, and a flaring hook burst at the anchor.
 *
 * It is driven by PlayerState: whenever `state.grappleActive` is true the tether is drawn hand ->
 * `state.grappleAnchor`, whichever code path latched it (E key, IPlayer.fireGrapple(), tests poking
 * the state), from the very first frame. latch()/miss()/release() only add the one-shot flourishes.
 */
import { Color, Group, Mesh, OctahedronGeometry, MeshBasicMaterial, PlaneGeometry, Vector3 } from 'three';
import type { ShaderMaterial } from 'three';
import type { GameContext } from '../types';
import type { PlayerState } from './PlayerState';
import { RibbonMesh, hdr, makeGlowMaterial, makeRibbonMaterial, ribbonSide } from './glow';

const SEGMENTS = 36;
const EXTEND_TIME = 0.06;
const RETRACT_TIME = 0.16;
/** Half widths in world units (the core is ~0.16 across); both widen with camera distance. */
const CORE_HALF = 0.08;
const GLOW_HALF = 0.32;

// linear HDR colours
const CORE_CYAN = hdr(0x5ff0dc, 1.45);
const CORE_GOLD = hdr(0xffa828, 2.1);
const GLOW_CYAN = hdr(0x4fe8d6, 1.5);
const GLOW_GOLD = hdr(0xffb030, 1.7);

type Mode = 'idle' | 'attached' | 'retract' | 'miss';

export class GrappleVisual {
  private readonly group = new Group();
  private readonly glow: RibbonMesh;
  private readonly core: RibbonMesh;
  /** Dark jade "ink" edge under the core so the line also reads against bright plaster / sky. */
  private readonly ink: RibbonMesh;
  private readonly inkMat: ShaderMaterial;
  private readonly glowMat: ShaderMaterial;
  private readonly coreMat: ShaderMaterial;
  private readonly spark: Mesh;
  private readonly burst: Mesh;
  private readonly burstMat: ShaderMaterial;
  private mode: Mode = 'idle';
  private timer = 0;
  private age = 0;
  private time = 0;
  private startDist = 1;
  private readonly tip = new Vector3();

  private readonly dir = new Vector3();
  private readonly axisA = new Vector3();
  private readonly axisB = new Vector3();
  private readonly side = new Vector3();
  private readonly tan = new Vector3();
  private readonly pts = new Float32Array(SEGMENTS * 3);
  private readonly end = new Vector3();
  private readonly cc = new Color();
  private readonly gc = new Color();

  constructor(private readonly ctx: GameContext, private readonly state: PlayerState) {
    this.group.name = 'GrappleTether';
    this.group.visible = false;
    this.glowMat = makeRibbonMaterial({ additive: true, power: 1.3, whiten: 0 });
    this.coreMat = makeRibbonMaterial({ additive: false, power: 0.5, whiten: 0.35 });
    this.glow = new RibbonMesh(SEGMENTS, this.glowMat, 5);
    this.core = new RibbonMesh(SEGMENTS, this.coreMat, 6);
    this.inkMat = makeRibbonMaterial({ additive: false, power: 0.7, whiten: 0 });
    this.ink = new RibbonMesh(SEGMENTS, this.inkMat, 4);
    this.group.add(this.ink.mesh, this.glow.mesh, this.core.mesh);

    this.spark = new Mesh(new OctahedronGeometry(0.22, 0), new MeshBasicMaterial({ color: hdr(0xfff1c0, 3) }));
    this.spark.frustumCulled = false;
    this.burstMat = makeGlowMaterial(hdr(0xffd98a, 2.2), 1, 1.7);
    this.burst = new Mesh(new PlaneGeometry(1, 1), this.burstMat);
    this.burst.frustumCulled = false;
    this.burst.renderOrder = 5;
    this.group.add(this.spark, this.burst);
    ctx.scene.add(this.group);
  }

  /** The hook latched at `anchor` (one-shot flourish; the line itself follows the state). */
  latch(anchor: Vector3, hand: Vector3): void {
    this.begin(anchor, hand);
    this.ctx.voxel.fx.burst({ position: anchor, color: 0xffd36b, count: 14, speed: 5, life: 0.4, size: 0.12, gravity: 0.2, glow: true });
    this.ctx.voxel.fx.flash(anchor, 0x9ff5e6, 2.2, 0.18);
  }

  private begin(anchor: Vector3, hand: Vector3): void {
    this.mode = 'attached';
    this.timer = 0;
    this.age = 0;
    this.tip.copy(anchor);
    this.startDist = Math.max(1, anchor.distanceTo(hand));
    // draw immediately so even a render before the next update shows the line
    this.write(hand, 0.45, 1);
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
    this.time = time;
    const s = this.state;
    // follow the state whichever path changed it
    if (s.grappleActive) {
      if (this.mode !== 'attached') this.begin(s.grappleAnchor, hand);
      else this.tip.copy(s.grappleAnchor);
    } else if (this.mode === 'attached') {
      this.mode = 'retract';
      this.timer = 0;
    }
    if (this.mode === 'idle') {
      if (this.group.visible) this.group.visible = false;
      return;
    }
    this.timer += dt;
    this.age += dt;

    // how far along hand -> tip the line currently reaches, and how bright it is
    let extend = 1, alpha = 1;
    if (this.mode === 'attached') {
      extend = Math.min(1, 0.45 + 0.55 * (this.timer / EXTEND_TIME));
    } else if (this.mode === 'retract') {
      extend = 1 - this.timer / RETRACT_TIME;
      alpha = Math.max(0, extend);
    } else {
      const out = 0.1;
      extend = this.timer < out ? Math.max(0.2, this.timer / out) : 1 - (this.timer - out) / (RETRACT_TIME * 1.3);
      alpha = 0.7 * Math.min(1, Math.max(0, extend) * 1.5);
    }
    if (extend <= 0) {
      this.hide();
      return;
    }
    this.write(hand, extend, alpha);
  }

  /** Rebuild both ribbons + the hook burst for the current hand / tip. */
  private write(hand: Vector3, extend: number, alpha: number): void {
    if (!Number.isFinite(hand.x + hand.y + hand.z + this.tip.x + this.tip.y + this.tip.z)) {
      this.hide();
      return;
    }
    this.group.visible = true;
    const time = this.time;
    const cam = this.ctx.camera;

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

    // slack: a whip right after firing, then nearly taut and tightening as it reels in
    const reel = Math.min(1, len / this.startDist);
    const slack = (0.04 + 0.6 * Math.exp(-this.age * 6)) * (0.3 + 0.7 * reel) * Math.min(1, len / 6);
    const attached = this.mode === 'attached';

    // pass 1: the wobbling centre line
    const pts = this.pts;
    for (let i = 0; i < SEGMENTS; i++) {
      const u = i / (SEGMENTS - 1);
      const envelope = Math.sin(Math.PI * u);
      const wa = Math.sin(u * 11 - time * 17) * slack * envelope;
      const wb = Math.cos(u * 8 - time * 13 + 1.7) * slack * envelope * 0.8;
      pts[i * 3] = hand.x + (end.x - hand.x) * u + this.axisA.x * wa + this.axisB.x * wb;
      pts[i * 3 + 1] = hand.y + (end.y - hand.y) * u + this.axisA.y * wa + this.axisB.y * wb;
      pts[i * 3 + 2] = hand.z + (end.z - hand.z) * u + this.axisA.z * wa + this.axisB.z * wb;
    }
    // pass 2: widen each cross-section toward the camera using the LOCAL tangent (so the ribbon
    // keeps its full width even when the line is seen nearly end-on, i.e. aiming at the anchor)
    for (let i = 0; i < SEGMENTS; i++) {
      const u = i / (SEGMENTS - 1);
      const envelope = Math.sin(Math.PI * u);
      const px = pts[i * 3], py = pts[i * 3 + 1], pz = pts[i * 3 + 2];
      const i0 = Math.max(0, i - 1) * 3, i1 = Math.min(SEGMENTS - 1, i + 1) * 3;
      this.tan.set(pts[i1] - pts[i0], pts[i1 + 1] - pts[i0 + 1], pts[i1 + 2] - pts[i0 + 2]);
      if (this.tan.lengthSq() < 1e-10) this.tan.copy(dir);
      const dist = ribbonSide(cam, px, py, pz, this.tan, this.axisA, this.side);
      // keep a constant-ish screen presence far down the line
      const far = Math.max(1, dist * 0.07);

      // gold pulses racing from the hand to the hook
      const wave = Math.sin(u * len * 0.55 - time * 16);
      const pulse = wave > 0 ? wave * wave * wave * wave : 0;
      const goldMix = Math.min(1, pulse + u * u * 0.25);
      this.cc.copy(CORE_CYAN).lerp(CORE_GOLD, goldMix);
      this.gc.copy(GLOW_CYAN).lerp(GLOW_GOLD, goldMix);
      const bead = 1 + pulse * 0.6;

      const ch = CORE_HALF * far * bead;
      this.core.set(i, px, py, pz, this.side.x * ch, this.side.y * ch, this.side.z * ch, this.cc.r, this.cc.g, this.cc.b, alpha);
      const ih = ch * 2.1;
      this.ink.set(i, px, py, pz, this.side.x * ih, this.side.y * ih, this.side.z * ih, 0.012, 0.07, 0.085, alpha * 0.62);
      const gh = GLOW_HALF * far * bead * (0.75 + 0.25 * envelope);
      const ga = alpha * (0.7 + 0.3 * pulse);
      this.glow.set(i, px, py, pz, this.side.x * gh, this.side.y * gh, this.side.z * gh, this.gc.r, this.gc.g, this.gc.b, ga);
    }
    this.core.commit();
    this.glow.commit();
    this.ink.commit();

    // hook burst: flares on latch, then a steady pulsing star at the anchor
    const flare = Math.exp(-this.age * 8);
    const beat = 1 + 0.2 * Math.sin(time * 22);
    const distEnd = cam.position.distanceTo(end);
    const farEnd = Math.max(1, distEnd * 0.04);
    const k = (attached ? 1 : 0.55) * alpha;
    this.spark.position.copy(end);
    this.spark.scale.setScalar(k * beat * (1 + 1.5 * flare) * farEnd);
    this.spark.rotation.set(time * 5, time * 7, 0);
    this.burst.position.copy(end);
    this.burst.quaternion.copy(cam.quaternion);
    this.burst.scale.setScalar((1.7 + 2.6 * flare) * beat * farEnd * Math.max(0.3, k));
    this.burstMat.uniforms.uOpacity.value = k * (0.75 + 0.6 * flare);
  }

  dispose(): void {
    this.ctx.scene.remove(this.group);
    this.glow.dispose();
    this.core.dispose();
    this.ink.dispose();
    this.inkMat.dispose();
    this.glowMat.dispose();
    this.coreMat.dispose();
    this.spark.geometry.dispose();
    (this.spark.material as MeshBasicMaterial).dispose();
    this.burst.geometry.dispose();
    this.burstMat.dispose();
  }
}
