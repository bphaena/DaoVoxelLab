/**
 * PlayerAvatar — a stylised blocky cultivator built from boxes (no skeletal rig) with cheap
 * procedural animation: run cycle, lean into acceleration, dash stretch + qi afterimages,
 * wall-run lean, grapple reach, flying-sword surf stance, fluttering robe tails and scarf.
 *
 * IPlayer.object contract: `root.position` = feet, `root.rotation.y` = body yaw and nothing
 * else — all leaning / banking / stance turning happens on inner groups, so other modules can
 * parent held items and the shield directly to `root`.
 */
import {
  AdditiveBlending, BoxGeometry, Color, CylinderGeometry, Group, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Object3D, Vector3,
} from 'three';
import type { GameContext } from '../types';
import type { PlayerState } from './PlayerState';

const ROBE = 0xf3efe4;
const ROBE_SHADE = 0xdcd6c6;
const JADE = 0x4fbf9c;
const SASH = 0x2a2833;
const SKIN = 0xf0cfa8;
const HAIR = 0x1c1a22;
const TROUSER = 0x343a4c;
const BOOT = 0x1e1c24;
const SCARF = 0xd9452e;
const GOLD = 0xe9b949;
const QI_CYAN = 0x6ff2e0;

const HIP_Y = 0.86;
const SHOULDER_Y = 1.38;
const LEAN_PIVOT_Y = 0.9;
const GHOST_COUNT = 6;
const GHOST_LIFE = 0.28;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
function damp(current: number, target: number, rate: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}
function dampAngle(current: number, target: number, rate: number, dt: number): number {
  let d = target - current;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  return current + d * (1 - Math.exp(-rate * dt));
}
/** Body yaw that faces a horizontal direction (avatar faces local -Z). */
function yawOf(dx: number, dz: number): number {
  return Math.atan2(-dx, -dz);
}

export interface AvatarFrame {
  dt: number;
  time: number;
  /** Render offset smoothing stair pops (see PlayerMotion.visualYOffset). */
  visualYOffset: number;
  /** 0..1 body opacity (camera proximity fade). */
  fade: number;
  /** Player is attacking / blocking: face the look direction. */
  facingLook: boolean;
  /** A yaw the body holds regardless of the look (null: none). */
  facingYaw?: number | null;
  /** The player is steering (move input held): only then does the body turn to face its velocity. */
  steering: boolean;
  /** Camera bank, so the rider leans with the turn. */
  cameraRoll: number;
}

export class PlayerAvatar {
  readonly root = new Object3D();
  /** World position of the right hand (grapple tether origin). */
  readonly handWorld = new Vector3();

  private readonly lift = new Group();
  private readonly lean = new Group();
  private readonly stance = new Group();
  private readonly torso = new Group();
  private readonly head = new Group();
  private readonly armL = new Group();
  private readonly armR = new Group();
  private readonly legL = new Group();
  private readonly legR = new Group();
  private readonly skirt: Mesh;
  private readonly tails: Group[] = [];
  private readonly scarf: Group[] = [];
  private readonly handR = new Object3D();
  /** The feet-space group everything of the body hangs in. */
  private readonly body = new Group();
  /** Own parts a worn look replaces: the bun under a hat, the scarf's trail under a back piece, the robe's skirt and trim under an outfit. */
  private readonly ownHat: Object3D[] = [];
  private readonly ownBack: Object3D[] = [];
  private readonly ownRobe: Object3D[] = [];
  /** Looks other modules hang on the joints: they leave with the body when the camera closes in. */
  readonly worn: Object3D[] = [];
  private readonly materials: MeshStandardMaterial[] = [];
  private readonly baseEmissive: Color[] = [];
  private readonly tint = new Color();

  private readonly ghosts: Mesh[] = [];
  private readonly ghostLife: number[] = [];
  private ghostIndex = 0;
  private ghostTimer = 0;

  private bodyYaw = 0;
  private phase = 0;
  private leanX = 0;
  private leanZ = 0;
  private stanceYaw = 0;
  private stretch = 0;
  private flyBlend = 0;
  private airBlend = 0;
  private grappleBlend = 0;
  private readyBlend = 0;
  private wallBlend = 0;
  private liftY = 0;
  private readonly prevVel = new Vector3();
  private accF = 0;
  private accR = 0;
  private fadeNow = 1;
  private readonly scratch = new Vector3();
  private readonly burstPos = new Vector3();

  constructor(private readonly ctx: GameContext, private readonly state: PlayerState) {
    const robe = this.mat(ROBE, 0.85, 0x14130f);
    const robeShade = this.mat(ROBE_SHADE, 0.9, 0x100f0c);
    const jade = this.mat(JADE, 0.6, 0x0c2a20);
    const sash = this.mat(SASH, 0.7);
    const skin = this.mat(SKIN, 0.8, 0x1a120a);
    const hair = this.mat(HAIR, 0.5);
    const trouser = this.mat(TROUSER, 0.9);
    const boot = this.mat(BOOT, 0.7);
    const scarf = this.mat(SCARF, 0.75, 0x2a0c06);
    const gold = this.mat(GOLD, 0.4, 0x2a1c04);
    gold.metalness = 0.5;

    this.root.name = 'PlayerAvatar';
    this.root.add(this.lift);
    this.lift.add(this.lean);
    this.lean.position.y = LEAN_PIVOT_Y;
    this.lean.add(this.stance);
    // everything under `stance` is authored in feet-space; shift down by the lean pivot
    const body = this.body;
    body.position.y = -LEAN_PIVOT_Y;
    this.stance.add(body);

    // ---- legs (pivot at the hips)
    for (const [leg, x] of [[this.legL, -0.115], [this.legR, 0.115]] as const) {
      leg.position.set(x, HIP_Y, 0);
      this.box(leg, trouser, 0.17, 0.74, 0.19, 0, -0.37, 0);
      this.box(leg, boot, 0.18, 0.16, 0.28, 0, -0.78, -0.035);
      body.add(leg);
    }

    // ---- robe skirt: a square frustum flaring toward the hem
    // (non-indexed + recomputed normals => crisp flat faces instead of a smooth-shaded cylinder)
    const skirtGeo = new CylinderGeometry(0.3, 0.42, 0.62, 4, 1, false, Math.PI / 4).toNonIndexed();
    skirtGeo.computeVertexNormals();
    this.skirt = new Mesh(skirtGeo, robe);
    this.skirt.castShadow = true;
    this.skirt.position.set(0, 0.66, 0);
    this.skirt.scale.set(1, 1, 0.72);
    body.add(this.skirt);
    // hem trim
    const hemGeo = new CylinderGeometry(0.425, 0.435, 0.05, 4, 1, false, Math.PI / 4).toNonIndexed();
    hemGeo.computeVertexNormals();
    const hem = new Mesh(hemGeo, jade);
    hem.position.y = -0.3;
    hem.castShadow = true;
    this.skirt.add(hem);
    this.ownRobe.push(this.skirt);

    // coat tails hanging from the back of the waist (they stream out behind at speed)
    for (const x of [-0.13, 0.13]) {
      const tail = new Group();
      tail.position.set(x, 0.95, 0.15);
      this.box(tail, robeShade, 0.2, 0.62, 0.04, 0, -0.31, 0);
      this.box(tail, jade, 0.2, 0.05, 0.045, 0, -0.6, 0);
      body.add(tail);
      this.tails.push(tail);
      this.ownRobe.push(tail);
    }

    // ---- torso
    this.torso.position.set(0, 0.93, 0);
    body.add(this.torso);
    this.box(this.torso, robe, 0.46, 0.5, 0.27, 0, 0.25, 0);
    this.ownRobe.push(
      this.box(this.torso, jade, 0.11, 0.5, 0.03, 0.03, 0.25, -0.14), // lapel stripe
      this.box(this.torso, sash, 0.49, 0.11, 0.3, 0, 0.03, 0), // sash
      this.box(this.torso, gold, 0.09, 0.09, 0.04, -0.08, 0.03, -0.16), // knot
      this.box(this.torso, sash, 0.07, 0.3, 0.03, -0.08, -0.14, -0.16), // sash tassel
    );

    // ---- arms (pivot at the shoulders), wide flowing sleeves
    for (const [arm, x] of [[this.armL, -0.3], [this.armR, 0.3]] as const) {
      arm.position.set(x, SHOULDER_Y, 0);
      this.box(arm, robe, 0.15, 0.34, 0.17, 0, -0.14, 0);
      // (the wide sleeve and its cuff give way to a worn outfit's own sleeve)
      this.ownRobe.push(this.box(arm, robeShade, 0.19, 0.24, 0.23, 0, -0.38, 0.01), this.box(arm, jade, 0.195, 0.04, 0.235, 0, -0.5, 0.01));
      this.box(arm, skin, 0.1, 0.1, 0.1, 0, -0.56, 0);
      body.add(arm);
    }
    this.handR.position.set(0, -0.58, 0);
    this.armR.add(this.handR);

    // ---- head
    this.head.position.set(0, 1.45, 0);
    body.add(this.head);
    this.box(this.head, skin, 0.3, 0.3, 0.3, 0, 0.17, 0);
    this.box(this.head, hair, 0.34, 0.13, 0.34, 0, 0.31, 0.005); // hair cap
    this.box(this.head, hair, 0.34, 0.34, 0.09, 0, 0.17, 0.14); // back hair
    this.box(this.head, hair, 0.05, 0.22, 0.2, -0.165, 0.2, 0.06); // side locks
    this.box(this.head, hair, 0.05, 0.22, 0.2, 0.165, 0.2, 0.06);
    this.ownHat.push(
      this.box(this.head, hair, 0.14, 0.13, 0.14, 0, 0.43, 0.03), // bun
      this.box(this.head, jade, 0.34, 0.035, 0.035, 0, 0.43, 0.03), // jade hairpin
    );
    this.box(this.head, hair, 0.05, 0.035, 0.02, -0.075, 0.19, -0.155); // eyes
    this.box(this.head, hair, 0.05, 0.035, 0.02, 0.075, 0.19, -0.155);

    // ---- scarf: neck band + a trailing chain of segments
    this.box(body, scarf, 0.36, 0.08, 0.32, 0, 1.44, 0);
    let parent: Object3D = body;
    // (short, broad and always drooping: it must read as cloth tied at the nape, never as a rod)
    for (let i = 0; i < 3; i++) {
      const seg = new Group();
      if (i === 0) seg.position.set(0.07, 1.42, 0.15);
      else seg.position.set(0, 0, 0.19);
      this.box(seg, scarf, 0.2 - i * 0.035, 0.035, 0.2, 0, 0, 0.1);
      parent.add(seg);
      parent = seg;
      this.scarf.push(seg);
      if (i === 0) this.ownBack.push(seg);
    }

    // ---- dash afterimage ghosts (additive qi silhouettes left behind)
    const ghostGeo = new BoxGeometry(0.5, 1.65, 0.3);
    for (let i = 0; i < GHOST_COUNT; i++) {
      const g = new Mesh(ghostGeo, new MeshBasicMaterial({
        color: QI_CYAN, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, toneMapped: false,
      }));
      g.visible = false;
      g.frustumCulled = false;
      ctx.scene.add(g);
      this.ghosts.push(g);
      this.ghostLife.push(0);
    }

    this.bodyYaw = state.yaw;
    this.root.rotation.y = this.bodyYaw;
    this.root.position.copy(state.position);
  }

  private mat(color: number, roughness: number, emissive = 0x000000): MeshStandardMaterial {
    const m = new MeshStandardMaterial({ color, roughness, metalness: 0, emissive });
    this.materials.push(m);
    this.baseEmissive.push(new Color(emissive));
    return m;
  }

  private box(parent: Object3D, material: MeshStandardMaterial, w: number, h: number, d: number, x: number, y: number, z: number): Mesh {
    const m = new Mesh(new BoxGeometry(w, h, d), material);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    return m;
  }

  /**
   * The joints worn looks hang on, in the shape the entity pack's `socketsFromHinges` takes: the
   * neck, the waist, the shoulders, the hips, and the feet-space body that carries them.
   */
  get hinges(): { head: Object3D; waist: Object3D; armL: Object3D; armR: Object3D; legL: Object3D; legR: Object3D; lift: Object3D } {
    return { head: this.head, waist: this.torso, armL: this.armL, armR: this.armR, legL: this.legL, legR: this.legR, lift: this.body };
  }

  /** Which of the avatar's own parts a worn look stands in for (a hat for the bun, and so on). */
  dress(on: { hat: boolean; back: boolean; robe: boolean }): void {
    for (const o of this.ownHat) o.visible = !on.hat;
    for (const o of this.ownBack) o.visible = !on.back;
    for (const o of this.ownRobe) o.visible = !on.robe;
  }

  /** Snap facing (spawn / teleport). */
  setFacing(yaw: number): void {
    this.bodyYaw = yaw;
    this.root.rotation.y = yaw;
    this.root.position.copy(this.state.position);
    this.prevVel.copy(this.state.velocity);
    this.root.updateMatrixWorld(true);
    this.handR.getWorldPosition(this.handWorld);
  }

  update(f: AvatarFrame): void {
    const s = this.state, v = s.velocity, t = this.ctx.tuning;
    const dt = f.dt;
    const run = Math.max(0.1, t.runSpeed);
    const hs = Math.hypot(v.x, v.z);

    // ------------------------------------------------------------ body yaw
    let yawTarget = this.bodyYaw;
    let yawRate = 14;
    if (!s.flying && f.facingYaw != null) {
      yawTarget = f.facingYaw;
      yawRate = 30;
    } else if (s.flying || f.facingLook) {
      yawTarget = s.yaw;
      yawRate = s.flying ? 9 : 22;
    } else if (s.mode === 'grapple') {
      const dx = s.grappleAnchor.x - s.position.x, dz = s.grappleAnchor.z - s.position.z;
      if (dx * dx + dz * dz > 0.25) yawTarget = yawOf(dx, dz);
    } else if (s.mode === 'dash') {
      yawTarget = yawOf(s.dashDirection.x, s.dashDirection.z);
      yawRate = 30;
    } else if (hs > 0.6 && f.steering) {
      // (Not when merely shoved: a knock-back must not turn your back on whoever hit you.)
      yawTarget = yawOf(v.x, v.z);
      yawRate = s.onGround ? 16 : 10;
    }
    this.bodyYaw = dt > 0 ? dampAngle(this.bodyYaw, yawTarget, yawRate, dt) : yawTarget;
    if (!Number.isFinite(this.bodyYaw)) this.bodyYaw = 0;

    // local-space velocity / acceleration
    const sin = Math.sin(this.bodyYaw), cos = Math.cos(this.bodyYaw);
    const vF = -v.x * sin - v.z * cos; // forward
    const vR = v.x * cos - v.z * sin; // right
    if (dt > 1e-5) {
      const ax = clamp((v.x - this.prevVel.x) / dt, -120, 120), az = clamp((v.z - this.prevVel.z) / dt, -120, 120);
      this.accF = damp(this.accF, -ax * sin - az * cos, 8, dt);
      this.accR = damp(this.accR, ax * cos - az * sin, 8, dt);
    }
    this.prevVel.copy(v);

    // ------------------------------------------------------------ blends
    const flying = s.flying;
    const dashing = s.mode === 'dash';
    const wallrun = s.mode === 'wallrun';
    const grappling = s.mode === 'grapple';
    const airborne = !s.onGround && !flying && !wallrun;
    this.flyBlend = damp(this.flyBlend, flying ? 1 : 0, 7, dt);
    this.airBlend = damp(this.airBlend, airborne ? 1 : 0, 12, dt);
    this.grappleBlend = damp(this.grappleBlend, grappling ? 1 : 0, 14, dt);
    this.wallBlend = damp(this.wallBlend, wallrun ? 1 : 0, 12, dt);
    this.readyBlend = damp(this.readyBlend, 1, 10, dt);
    this.stretch = damp(this.stretch, dashing ? 1 : 0, dashing ? 30 : 9, dt);
    const fb = this.flyBlend, ab = this.airBlend, gb = this.grappleBlend, wb = this.wallBlend;

    // ------------------------------------------------------------ run cycle
    const moveF = clamp(hs / run, 0, 1.3);
    const cycleSpeed = wallrun ? 17 : 5.2 + hs * 0.95;
    if ((s.onGround && hs > 0.3) || wallrun) this.phase += cycleSpeed * dt;
    else if (!s.onGround) this.phase += 3 * dt;
    const swing = Math.sin(this.phase);
    const stride = (s.onGround || wallrun ? Math.min(1, moveF) : 0) * (1 - fb);
    const sprint = clamp((hs - run * 1.15) / (run * 0.5), 0, 1) * (1 - fb); // momentum: arms sweep back

    // ------------------------------------------------------------ lean
    let leanX = 0, leanZ = 0;
    if (flying) {
      leanX = -clamp(vF / Math.max(1, t.flySpeed), -1, 1.8) * 0.16 - s.pitch * 0.12;
      leanZ = f.cameraRoll * 1.6 - clamp(vR / Math.max(1, t.flySpeed), -1, 1) * 0.2;
    } else if (dashing) {
      leanX = -0.6;
    } else if (wallrun) {
      leanX = -0.2;
      leanZ = -0.38 * s.wallSide; // lean toward the wall
    } else if (grappling) {
      leanX = -0.35;
    } else if (s.onGround) {
      leanX = -clamp(vF / run, -1, 1.6) * 0.17 - clamp(this.accF * 0.0045, -0.22, 0.22);
      leanZ = -clamp(vR / run, -1, 1) * 0.12 - clamp(this.accR * 0.0045, -0.2, 0.2);
    } else {
      leanX = -clamp(vF / run, -1, 2) * 0.12 + clamp(v.y * 0.012, -0.25, 0.2);
      leanZ = -clamp(vR / run, -1, 1) * 0.1;
    }
    this.leanX = damp(this.leanX, leanX, 12, dt);
    this.leanZ = damp(this.leanZ, leanZ, 12, dt);

    // ------------------------------------------------------------ apply: transforms
    const idle = Math.sin(f.time * 2.1);
    this.root.position.set(s.position.x, s.position.y + f.visualYOffset, s.position.z);
    this.root.rotation.set(0, this.bodyYaw, 0);

    const bob = Math.abs(Math.cos(this.phase)) * 0.075 * stride;
    // on the sword the rider stands a little above the collision feet so the blade fits underneath
    const liftTarget = fb * (0.26 + Math.sin(f.time * 2.6) * 0.03) - 0.085 * fb;
    this.liftY = damp(this.liftY, liftTarget, 14, dt);
    this.lift.position.y = this.liftY + bob - this.stretch * 0.1;

    this.lean.rotation.set(this.leanX, 0, this.leanZ);
    // surf stance: turn side-on to the direction of travel
    this.stanceYaw = damp(this.stanceYaw, fb * 1.15, 9, dt);
    this.stance.rotation.y = this.stanceYaw;
    // counter-rotate the head so the rider still looks where they fly
    this.head.rotation.y = -this.stanceYaw * 0.85;
    this.head.rotation.x = flying ? clamp(s.pitch * 0.4, -0.4, 0.4) : 0;
    // dash stretch
    this.stance.scale.set(1 - this.stretch * 0.1, 1 - this.stretch * 0.12, 1 + this.stretch * 0.38);

    // ---- legs
    const legSwing = swing * 0.95 * stride;
    const jumpTuck = ab * (1 - gb);
    const rising = clamp(v.y / 10, -1, 1);
    let legLx = legSwing + jumpTuck * (0.55 + rising * 0.25);
    let legRx = -legSwing + jumpTuck * (-0.35 + rising * 0.15);
    legLx += gb * 0.3;
    legRx += gb * -0.5;
    if (dashing) { legLx = 0.9; legRx = -0.7; }
    this.legL.rotation.x = damp(this.legL.rotation.x, legLx * (1 - fb), 22, dt);
    this.legR.rotation.x = damp(this.legR.rotation.x, legRx * (1 - fb), 22, dt);
    // surf stance: feet planted wide along the blade
    this.legL.rotation.z = -0.44 * fb;
    this.legR.rotation.z = 0.44 * fb;

    // ---- arms
    const armSwing = swing * 0.8 * stride * (1 - sprint);
    let aLx = -armSwing - sprint * 1.15 + ab * -0.35;
    let aLz = -0.08 - ab * 0.45 - idle * 0.015;
    // right hand stays near the held-item anchor (0.38, 1.05, -0.35) so weapons look gripped
    let aRx = 0.78 * this.readyBlend + armSwing * 0.3 - sprint * 0.25;
    let aRz = 0.06 + idle * 0.015;
    if (dashing) { aLx = -1.3; aLz = -0.25; aRx = 0.2; }
    if (wb > 0.01) { aLz -= wb * (s.wallSide < 0 ? 0.9 : 0.2); aRz += wb * (s.wallSide > 0 ? 0.9 : 0.2); }
    // flying: arms out for balance
    aLx = aLx * (1 - fb) + fb * 0.15;
    aLz = aLz * (1 - fb) + fb * (-1.05 + Math.sin(f.time * 3.1) * 0.06);
    // (the right hand keeps to the held-item anchor, which sits back-and-out once the body turns side-on)
    aRx = aRx * (1 - fb) + fb * -0.68;
    aRz = aRz * (1 - fb) + fb * (0.51 + Math.sin(f.time * 2.7 + 1) * 0.04);
    // grapple: right arm reaches for the anchor
    if (gb > 0.01) {
      const dx = s.grappleAnchor.x - s.position.x, dz = s.grappleAnchor.z - s.position.z;
      const dy = s.grappleAnchor.y - (s.position.y + SHOULDER_Y);
      const elev = Math.atan2(dy, Math.max(0.01, Math.hypot(dx, dz)));
      aRx = aRx * (1 - gb) + gb * (Math.PI / 2 + elev);
      aRz = aRz * (1 - gb);
      aLx = aLx * (1 - gb) + gb * -0.7;
    }
    // A blow thrown with the body: the fist (or the boot) snaps out and comes back.
    let snap = 20;
    if (s.strikePose !== 'none' && s.strikeTime > 0) {
      const k = 1 - s.strikeTime / Math.max(0.05, s.strikeFor); // 0 -> 1 through the blow
      const out = Math.sin(Math.min(1, k * 1.35) * Math.PI); // out fast, back slower
      snap = 60;
      if (s.strikePose === 'punchR') { aRx = 0.5 + 1.1 * out; aRz = -0.1 * out; aLx = 0.55; aLz = 0.1; }
      else if (s.strikePose === 'punchL') { aLx = 0.5 + 1.1 * out; aLz = 0.1 * out; aRx = 0.55; }
      else if (s.strikePose === 'palm') { aRx = 0.3 + 1.3 * out; aLx = 0.3 + 1.3 * out; aRz = -0.18; aLz = 0.18; }
      else { // kick: the right leg drives out level, arms fly back for balance
        this.legR.rotation.x = 1.45 * out;
        this.legL.rotation.x = -0.25 * out;
        aLx = -0.7 * out; aRx = 0.3 - 0.6 * out; aLz = -0.5 * out;
      }
    }
    this.armL.rotation.x = damp(this.armL.rotation.x, aLx, snap, dt);
    this.armL.rotation.z = damp(this.armL.rotation.z, aLz, 20, dt);
    this.armR.rotation.x = damp(this.armR.rotation.x, aRx, snap + 4, dt);
    this.armR.rotation.z = damp(this.armR.rotation.z, aRz, 20, dt);

    // ---- cloth: skirt sway, coat tails + scarf streaming with speed
    const speed3 = Math.hypot(hs, v.y);
    const wind = clamp(speed3 / (run * 1.6), 0, 1);
    const flutter = Math.sin(f.time * (9 + wind * 9));
    this.skirt.rotation.x = clamp(vF / run, -1, 1.5) * 0.1 * (1 - fb) + flutter * 0.03 * wind;
    this.skirt.rotation.z = flutter * 0.025 * fb;
    for (let i = 0; i < this.tails.length; i++) {
      const tl = this.tails[i];
      const target = wind * 1.15 + Math.sin(f.time * (10 + i * 1.7) + i) * (0.05 + wind * 0.16) - clamp(v.y * 0.03, -0.5, 0.3) * ab;
      tl.rotation.x = damp(tl.rotation.x, clamp(target, -0.3, 1.45), 9, dt);
      tl.rotation.z = Math.sin(f.time * 7 + i * 2) * 0.08 * wind;
    }
    for (let i = 0; i < this.scarf.length; i++) {
      const seg = this.scarf[i];
      const wave = Math.sin(f.time * (8 + wind * 8) - i * 1.1);
      if (i === 0) {
        // hangs down at rest (rot.x = +PI/2 => points -Y); at speed it streams back but stays well
        // below the horizontal so it never pokes out level with the head
        const hang = (1 - wind) * 0.9 + 0.55 + clamp(v.y * 0.03, -0.25, 0.5) * ab;
        seg.rotation.x = damp(seg.rotation.x, clamp(hang, 0.5, 1.5) + wave * 0.1, 10, dt);
        seg.rotation.y = wave * 0.18 * (0.3 + wind) - clamp(vR / run, -1, 1) * 0.3;
      } else {
        // each further segment curls a little more (cloth curve) and flutters
        seg.rotation.x = 0.16 * (1 - wind * 0.5) + wave * (0.12 + wind * 0.22);
        seg.rotation.y = Math.cos(f.time * (7 + wind * 6) - i * 1.3) * (0.1 + wind * 0.2);
      }
    }

    // ---- opacity (camera proximity) + hurt / parry tint
    this.fadeNow = dt > 0 ? damp(this.fadeNow, f.fade, 18, dt) : f.fade;
    // below ~0.22 the camera is practically inside the body: hide it outright instead of showing box guts
    const fade = Math.max(0, (this.fadeNow - 0.22) / 0.78);
    const transparent = fade < 0.985;
    this.lift.visible = fade > 0.02;
    // things other modules hang on the player (held items) follow the same proximity cut
    const attachmentsVisible = this.fadeNow > 0.3;
    const kids = this.root.children;
    for (let i = 0; i < kids.length; i++) if (kids[i] !== this.lift) kids[i].visible = attachmentsVisible;
    // (worn looks are not in the fading materials: they leave a little before the body turns to glass)
    const wornVisible = this.fadeNow > 0.62;
    for (let i = 0; i < this.worn.length; i++) this.worn[i].visible = wornVisible;
    const hurt = clamp(s.hurtTimer * 2.2, 0, 1);
    const parry = clamp(s.parryFlash * 3, 0, 1);
    for (let i = 0; i < this.materials.length; i++) {
      const m = this.materials[i];
      if (m.transparent !== transparent) {
        m.transparent = transparent;
        m.depthWrite = !transparent || fade > 0.5;
        m.needsUpdate = true;
      }
      m.opacity = transparent ? fade : 1;
      this.tint.copy(this.baseEmissive[i]);
      if (hurt > 0) this.tint.r += hurt * 0.9;
      if (parry > 0) { this.tint.r += parry * 0.9; this.tint.g += parry * 0.65; this.tint.b += parry * 0.2; }
      m.emissive.copy(this.tint);
    }

    // ---- dash afterimages
    this.ghostTimer -= dt;
    if (dashing && this.ghostTimer <= 0 && dt > 0) {
      this.ghostTimer = 0.035;
      const gi = this.ghostIndex;
      const g = this.ghosts[gi];
      this.ghostIndex = (gi + 1) % GHOST_COUNT;
      g.position.set(s.position.x, s.position.y + 0.85, s.position.z);
      g.rotation.set(-0.5, this.bodyYaw, 0, 'YXZ');
      g.scale.set(1, 1, 1);
      g.visible = true;
      this.ghostLife[gi] = GHOST_LIFE;
      // a few qi motes peel off the body
      this.ctx.voxel.fx.burst({
        position: this.burstPos.set(s.position.x, s.position.y + 0.9, s.position.z),
        color: QI_CYAN, count: 3, speed: 1.6, life: 0.4, size: 0.13, gravity: 0, glow: true,
      });
    }
    for (let i = 0; i < GHOST_COUNT; i++) {
      if (this.ghostLife[i] <= 0) continue;
      this.ghostLife[i] -= dt;
      const g = this.ghosts[i];
      const k = Math.max(0, this.ghostLife[i] / GHOST_LIFE);
      (g.material as MeshBasicMaterial).opacity = k * k * 0.42;
      g.scale.set(0.6 + k * 0.4, 0.85 + k * 0.15, 1);
      if (k <= 0) g.visible = false;
    }

    // ---- hand world position for the tether
    this.root.updateMatrixWorld(true);
    this.handR.getWorldPosition(this.handWorld);
    if (!Number.isFinite(this.handWorld.x + this.handWorld.y + this.handWorld.z)) {
      this.handWorld.copy(s.position).add(this.scratch.set(0, 1.1, 0));
    }
  }

  dispose(): void {
    for (const g of this.ghosts) this.ctx.scene.remove(g);
    for (const m of this.materials) m.dispose();
  }
}
