/**
 * PlayerAvatar — a stylised blocky cultivator built from boxes (no skeletal rig) with cheap
 * procedural animation: run cycle, lean into acceleration, dash stretch + qi afterimages,
 * wall-run lean, grapple reach, flying-sword surf stance, fluttering robe tails and scarf.
 *
 * IPlayer.object contract: `root.position` = feet, `root.rotation.y` = body yaw and nothing
 * else — all leaning / banking / stance turning happens on inner groups, so other modules can
 * parent the shield directly to `root`.
 *
 * Martial moves (`src/combat/anim`) are laid over the locomotion: a waist pivot carries the torso,
 * arms and head; each arm is an upper arm and a forearm; each hand ends in a grip socket, and what
 * is held rides there. `carry()` says how the arms hold a thing between moves, `play()` throws a move.
 */
import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, Euler, Group, Matrix3, Matrix4,
  Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, Quaternion, Vector3,
} from 'three';
import type { GameContext } from '../types';
import type { PlayerState } from './PlayerState';
import { RIG, reach, restPose, samplePose, shoulderQuat, wristQuat, type BodyPose, type Euler3, type Move, type Quat } from '../combat/anim';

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

const HIP_Y = RIG.hipY;
const SHOULDER_Y = RIG.waistY + RIG.shoulderY;
const LEAN_PIVOT_Y = RIG.leanY;
/** A move eases in from whatever the body was doing over this long, and out again after it ends. */
const MOVE_IN = 0.06;
const MOVE_LINGER = 0.1;
const MOVE_OUT = 0.22;
/** Body channels a move drives besides the arms: see `bodyNow`. */
const B_HIP = 0, B_WAIST_YAW = 1, B_WAIST_PITCH = 2, B_WAIST_ROLL = 3, B_LEAN = 4, B_LIFT = 5, B_CROUCH = 6, B_HEAD = 7, B_LEG_L = 8, B_LEG_R = 9, B_COUNT = 10;

/** One arm's pose: the shoulder, how far the elbow is bent, and the grip socket in the hand. */
interface ArmPose {
  shoulder: Quaternion;
  elbow: number;
  wrist: Quaternion;
}
const armPose = (): ArmPose => ({ shoulder: new Quaternion(), elbow: 0, wrist: new Quaternion() });
function copyArm(from: ArmPose, to: ArmPose): void {
  to.shoulder.copy(from.shoulder);
  to.elbow = from.elbow;
  to.wrist.copy(from.wrist);
}
const setQ = (q: Quaternion, a: Quat): Quaternion => q.set(a[0], a[1], a[2], a[3]);
const smooth = (k: number): number => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));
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
  private readonly handL = new Object3D();
  private readonly foreL = new Group();
  private readonly foreR = new Group();
  /** The grip sockets: what a hand holds is parented here (fist at the origin, pointing along -Z, edge to -Y). */
  readonly gripR = new Group();
  readonly gripL = new Group();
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
  private wallBlend = 0;
  private liftY = 0;
  private readonly prevVel = new Vector3();
  private accF = 0;
  private accR = 0;
  private fadeNow = 1;
  private readonly scratch = new Vector3();
  private readonly burstPos = new Vector3();

  // ---- the stride's own arm swing (damped), before anything is carried or thrown
  private aLx = 0;
  private aLz = -0.08;
  private aRx = 0;
  private aRz = 0.08;
  private legLx = 0;
  private legRx = 0;
  // ---- what the hands carry between moves
  private carryPose: BodyPose | null = null;
  private carryOn = false;
  private carryLeft = false;
  private carryAim = false;
  private offSocket: Object3D | null = null;
  private carryW = 0;
  private carryLeftW = 0;
  private aimW = 0;
  private gripW = 0;
  // ---- the move being thrown
  private move: Move | null = null;
  private moveT = 0;
  private moveDur = 0.3;
  private holdAt: number | null = null;
  /** Let go of a held move: it fades from the pose it was held in. */
  private freezeT: number | null = null;
  private moveW = 0;
  private readonly pose = restPose();
  private readonly playState = { move: null as unknown as Move, t: 0 };
  /** This frame's arms and body channels, and a copy taken when a move starts (it eases in from there). */
  private readonly armR2 = armPose();
  private readonly armL2 = armPose();
  private readonly snapR = armPose();
  private readonly snapL = armPose();
  private readonly bodyNow = new Float64Array(B_COUNT);
  private readonly snapBody = new Float64Array(B_COUNT);
  private switchT = 1;
  private slideNow = 0;
  private spinNow = 0;
  private readonly scratch2 = new Vector3();
  private lastReach: { shoulder: Euler3; elbow: number } | null = null;
  private readonly qa = new Quaternion();
  private readonly qb = new Quaternion();
  private readonly qc = new Quaternion();
  private readonly euler = new Euler();
  /** Worn sleeves, cut at the elbow so the lower half follows the forearm (null: not a sleeve). */
  private readonly sleeves = new Map<Object3D, Mesh[] | null>();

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
    this.torso.position.set(0, RIG.waistY, 0);
    body.add(this.torso);
    this.box(this.torso, robe, 0.46, 0.5, 0.27, 0, 0.25, 0);
    this.ownRobe.push(
      this.box(this.torso, jade, 0.11, 0.5, 0.03, 0.03, 0.25, -0.14), // lapel stripe
      this.box(this.torso, sash, 0.49, 0.11, 0.3, 0, 0.03, 0), // sash
      this.box(this.torso, gold, 0.09, 0.09, 0.04, -0.08, 0.03, -0.16), // knot
      this.box(this.torso, sash, 0.07, 0.3, 0.03, -0.08, -0.14, -0.16), // sash tassel
    );

    // ---- arms: upper arm from the shoulder, forearm from the elbow, wide flowing sleeves.
    // (They, the head and the scarf hang from the torso group, which is the waist pivot.)
    const arms = [[this.armL, this.foreL, this.handL, this.gripL, -1], [this.armR, this.foreR, this.handR, this.gripR, 1]] as const;
    for (const [arm, fore, hand, grip, side] of arms) {
      arm.position.set(side * RIG.shoulderX, RIG.shoulderY, 0);
      this.box(arm, robe, 0.15, 0.34, 0.17, 0, -0.14, 0);
      fore.position.set(0, -RIG.upperArm, 0);
      arm.add(fore);
      // (the wide sleeve and its cuff give way to a worn outfit's own sleeve)
      this.ownRobe.push(this.box(fore, robeShade, 0.19, 0.24, 0.23, 0, -0.09, 0.01), this.box(fore, jade, 0.195, 0.04, 0.235, 0, -0.21, 0.01));
      this.box(fore, skin, 0.09, 0.24, 0.09, 0, -0.12, 0);
      this.box(fore, skin, 0.1, 0.1, 0.1, 0, -0.27, 0);
      hand.position.set(0, -RIG.foreArm, 0);
      fore.add(hand);
      grip.name = side > 0 ? 'gripR' : 'gripL';
      hand.add(grip);
      this.torso.add(arm);
    }

    // ---- head
    this.head.position.set(0, 1.45 - RIG.waistY, 0);
    this.torso.add(this.head);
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
    this.box(this.torso, scarf, 0.36, 0.08, 0.32, 0, 1.44 - RIG.waistY, 0);
    let parent: Object3D = this.torso;
    // (short, broad and always drooping: it must read as cloth tied at the nape, never as a rod)
    for (let i = 0; i < 3; i++) {
      const seg = new Group();
      if (i === 0) seg.position.set(0.07, 1.42 - RIG.waistY, 0.15);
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

  // ------------------------------------------------------------------ the pose seam (PlayerRigSeam)

  /**
   * How the arms hold what is in hand between moves (null: empty hands, they swing with the stride).
   * `left`: the pose is for the left arm too. `aim`: the right grip looks down the player's aim (a
   * launcher). `offhand`: the held model's off-hand socket, for poses that grip with both hands.
   */
  carry(pose: BodyPose | null, how: { left?: boolean; aim?: boolean; offhand?: Object3D | null } = {}): void {
    if (pose) this.carryPose = pose;
    this.carryOn = pose !== null;
    this.carryLeft = pose !== null && !!how.left;
    this.carryAim = pose !== null && !!how.aim;
    this.offSocket = pose !== null ? how.offhand ?? null : null;
  }

  /** Throw a move over `duration` seconds, from the normalised time `from` (a Heavy starts at its coil). */
  play(move: Move, duration: number, from = 0): void {
    this.snapshot();
    this.move = move;
    this.moveDur = Math.max(0.05, duration);
    this.moveT = clamp(from, 0, 1) * this.moveDur;
    this.holdAt = this.freezeT = null;
    this.moveW = 1;
  }

  /** Stand in `move` at the normalised time `t` until told otherwise (charging a Heavy). Null lets go. */
  hold(move: Move | null, t = 0): void {
    if (!move) {
      if (this.holdAt !== null) {
        this.freezeT = this.holdAt;
        this.holdAt = null;
        this.moveT = this.moveDur + MOVE_LINGER;
      }
      return;
    }
    if (this.move !== move || this.holdAt === null) {
      this.snapshot();
      this.move = move;
      this.moveW = 1;
      this.freezeT = null;
    }
    this.holdAt = clamp(t, 0, 1);
  }

  /** The move being thrown and how far through it is (0..1), or null once it has ended. */
  playing(): { move: Move; t: number } | null {
    if (!this.move || (this.holdAt === null && this.moveT >= this.moveDur)) return null;
    this.playState.move = this.move;
    this.playState.t = this.holdAt ?? this.moveT / this.moveDur;
    return this.playState;
  }

  private snapshot(): void {
    copyArm(this.armR2, this.snapR);
    copyArm(this.armL2, this.snapL);
    this.snapBody.set(this.bodyNow);
    this.switchT = 0;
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
    // surf stance: turn side-on to the direction of travel
    this.stanceYaw = damp(this.stanceYaw, fb * 1.15, 9, dt);
    // dash stretch
    this.stance.scale.set(1 - this.stretch * 0.1, 1 - this.stretch * 0.12, 1 + this.stretch * 0.38);

    // ---- legs: the stride's own swing
    const legSwing = swing * 0.95 * stride;
    const jumpTuck = ab * (1 - gb);
    const rising = clamp(v.y / 10, -1, 1);
    let legLx = legSwing + jumpTuck * (0.55 + rising * 0.25);
    let legRx = -legSwing + jumpTuck * (-0.35 + rising * 0.15);
    legLx += gb * 0.3;
    legRx += gb * -0.5;
    if (dashing) { legLx = 0.9; legRx = -0.7; }
    this.legLx = damp(this.legLx, legLx * (1 - fb), 22, dt);
    this.legRx = damp(this.legRx, legRx * (1 - fb), 22, dt);

    // ---- arms: the stride's own swing (an empty hand's; a carried thing and a move come on top)
    const armSwing = swing * 0.8 * stride * (1 - sprint);
    let aLx = -armSwing - sprint * 1.15 + ab * -0.35;
    let aLz = -0.08 - ab * 0.45 - idle * 0.015;
    let aRx = armSwing - sprint * 1.15 + ab * -0.35;
    let aRz = 0.08 + ab * 0.45 + idle * 0.015;
    if (dashing) { aLx = -1.3; aLz = -0.25; aRx = -1.3; aRz = 0.25; }
    if (wb > 0.01) { aLz -= wb * (s.wallSide < 0 ? 0.9 : 0.2); aRz += wb * (s.wallSide > 0 ? 0.9 : 0.2); }
    // flying: arms out for balance
    aLx = aLx * (1 - fb) + fb * 0.15;
    aLz = aLz * (1 - fb) + fb * (-1.05 + Math.sin(f.time * 3.1) * 0.06);
    aRx = aRx * (1 - fb) + fb * 0.15;
    aRz = aRz * (1 - fb) + fb * (1.05 + Math.sin(f.time * 2.7 + 1) * 0.06);
    // grapple: right arm reaches for the anchor
    if (gb > 0.01) {
      const dx = s.grappleAnchor.x - s.position.x, dz = s.grappleAnchor.z - s.position.z;
      const dy = s.grappleAnchor.y - (s.position.y + SHOULDER_Y);
      const elev = Math.atan2(dy, Math.max(0.01, Math.hypot(dx, dz)));
      aRx = aRx * (1 - gb) + gb * (Math.PI / 2 + elev);
      aRz = aRz * (1 - gb);
      aLx = aLx * (1 - gb) + gb * -0.7;
    }
    this.aLx = damp(this.aLx, aLx, 20, dt);
    this.aLz = damp(this.aLz, aLz, 20, dt);
    this.aRx = damp(this.aRx, aRx, 24, dt);
    this.aRz = damp(this.aRz, aRz, 20, dt);
    this.applyPose(dt, gb, fb);
    const b = this.bodyNow;

    this.lift.position.y = this.liftY + bob - this.stretch * 0.1 + b[B_LIFT] - b[B_CROUCH];
    this.lean.rotation.set(this.leanX - b[B_LEAN], 0, this.leanZ);
    this.stance.rotation.y = this.stanceYaw + b[B_HIP];
    this.torso.rotation.set(-b[B_WAIST_PITCH], b[B_WAIST_YAW], b[B_WAIST_ROLL], 'YXZ');
    // counter-rotate the head so the rider still looks where they fly, and a fighter at the foe while the trunk winds up
    this.head.rotation.y = -this.stanceYaw * 0.85 - (b[B_HIP] + b[B_WAIST_YAW]) * 0.85 + b[B_HEAD];
    this.head.rotation.x = (flying ? clamp(s.pitch * 0.4, -0.4, 0.4) : 0) + b[B_WAIST_PITCH] * 0.7;
    this.legL.rotation.x = b[B_LEG_L];
    this.legR.rotation.x = b[B_LEG_R];
    // feet planted wide: along the blade when surfing, and to keep them on the ground when the body sinks
    const splay = Math.max(0.44 * fb, Math.acos(clamp(1 - b[B_CROUCH] / HIP_Y, 0, 1)));
    this.legL.rotation.z = -splay;
    this.legR.rotation.z = splay;
    this.armL.quaternion.copy(this.armL2.shoulder);
    this.armR.quaternion.copy(this.armR2.shoulder);
    this.foreL.rotation.x = this.armL2.elbow;
    this.foreR.rotation.x = this.armR2.elbow;
    this.gripL.quaternion.copy(this.armL2.wrist);
    this.gripR.quaternion.copy(this.armR2.wrist);
    this.solveHands(dt, s.pitch);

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
    // things other modules hang on the player (the shield; what the hands hold) follow the same proximity cut
    const attachmentsVisible = this.fadeNow > 0.3;
    const kids = this.root.children;
    for (let i = 0; i < kids.length; i++) if (kids[i] !== this.lift) kids[i].visible = attachmentsVisible;
    this.gripR.visible = this.gripL.visible = attachmentsVisible;
    // (worn looks are not in the fading materials: they leave a little before the body turns to glass)
    const wornVisible = this.fadeNow > 0.62;
    this.syncSleeves();
    for (let i = 0; i < this.worn.length; i++) {
      const halves = this.sleeves.get(this.worn[i]);
      this.worn[i].visible = wornVisible && !halves;
      if (halves) for (const h of halves) h.visible = wornVisible;
    }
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

  /**
   * This frame's arms and body channels: the stride's swing, then what is carried, then the move
   * being thrown, eased in from wherever the body was when it started.
   */
  private applyPose(dt: number, grapple: number, fly: number): void {
    const R = this.armR2, L = this.armL2, b = this.bodyNow;
    // -- the stride
    R.shoulder.setFromEuler(this.euler.set(this.aRx, 0, this.aRz));
    L.shoulder.setFromEuler(this.euler.set(this.aLx, 0, this.aLz));
    R.elbow = (0.12 + clamp(this.aRx, 0, 1.2) * 0.3) * (1 - grapple);
    L.elbow = 0.12 + clamp(this.aLx, 0, 1.2) * 0.3;
    // (reaching for the grapple, the bracer lies in line with the arm)
    R.wrist.setFromEuler(this.euler.set(-Math.PI / 2 * grapple, 0, 0));
    L.wrist.identity();
    b.fill(0);
    b[B_LEG_L] = this.legLx;
    b[B_LEG_R] = this.legRx;

    // -- what the hands carry
    this.slideNow = this.carryPose?.slide ?? 0;
    this.spinNow = 0;
    this.carryW = damp(this.carryW, this.carryOn ? 1 : 0, 16, dt);
    this.carryLeftW = damp(this.carryLeftW, this.carryLeft ? 1 : 0, 16, dt);
    const c = this.carryPose;
    if (c && this.carryW > 0.001) {
      const wr = this.carryW * (1 - grapple), wl = this.carryLeftW * (1 - fly);
      this.layArm(R, 1, c.shoulderR, c.elbowR, c.wristR, 0, wr);
      if (wl > 0.001) this.layArm(L, -1, c.shoulderL, c.elbowL, c.wristL, 0, wl);
    }

    // -- the move
    const m = this.move;
    if (m) {
      let t: number;
      if (this.holdAt !== null) t = this.holdAt;
      else {
        this.moveT += dt;
        t = this.freezeT ?? Math.min(1, this.moveT / this.moveDur);
        const over = this.moveT - this.moveDur - MOVE_LINGER;
        if (over > 0) this.moveW = 1 - smooth(over / MOVE_OUT);
      }
      const w = this.moveW;
      if (w <= 0) this.move = null;
      else {
        const p = samplePose(m, t, this.pose);
        if (m.arms) {
          this.layArm(R, 1, p.shoulderR, p.elbowR, p.wristR, p.spin, w);
          this.layArm(L, -1, p.shoulderL, p.elbowL, p.wristL, 0, w);
          this.slideNow += (p.slide - this.slideNow) * w;
          this.spinNow = p.spin;
        }
        b[B_HIP] = p.hipYaw * w;
        b[B_WAIST_YAW] = p.waistYaw * w;
        b[B_WAIST_PITCH] = p.waistPitch * w;
        b[B_WAIST_ROLL] = p.waistRoll * w;
        b[B_LEAN] = p.leanFwd * w;
        b[B_LIFT] = p.lift * w;
        b[B_CROUCH] = p.crouch * w;
        b[B_HEAD] = p.headYaw * w;
        const k = p.stride * w, right = p.lead === 'R';
        b[B_LEG_L] += ((right ? p.legTrail : p.legLead) - b[B_LEG_L]) * k;
        b[B_LEG_R] += ((right ? p.legLead : p.legTrail) - b[B_LEG_R]) * k;
      }
    }

    // -- ease in from where the body was when the move began
    if (this.switchT < 1) {
      this.switchT = Math.min(1, this.switchT + dt / MOVE_IN);
      const k = smooth(this.switchT);
      if (k < 1) {
        for (const [now, was] of [[R, this.snapR], [L, this.snapL]] as const) {
          now.shoulder.copy(this.qa.copy(was.shoulder).slerp(now.shoulder, k));
          now.wrist.copy(this.qa.copy(was.wrist).slerp(now.wrist, k));
          now.elbow = was.elbow + (now.elbow - was.elbow) * k;
        }
        for (let i = 0; i < B_COUNT; i++) b[i] = this.snapBody[i] + (b[i] - this.snapBody[i]) * k;
      }
    }
  }

  /** Blend one arm toward a pose's joint angles by `w`. */
  private layArm(arm: ArmPose, side: 1 | -1, shoulder: Euler3, elbow: number, wrist: Euler3, spin: number, w: number): void {
    arm.shoulder.slerp(setQ(this.qa, shoulderQuat(side, shoulder)), w);
    arm.elbow += (elbow - arm.elbow) * w;
    arm.wrist.slerp(setQ(this.qa, wristQuat(side, wrist, spin)), w);
  }

  /**
   * What depends on where the hands ended up: a launcher's grip looks down the aim, and the off
   * hand of a two-handed hold goes to the weapon's own off-hand socket.
   */
  private solveHands(dt: number, pitch: number): void {
    this.aimW = damp(this.aimW, this.carryAim ? 1 : 0, 16, dt);
    const m = this.move;
    // (A shaft turning end over end has left the off hand: it waits where the shaft comes back to.)
    const turning = Math.abs(this.spinNow - Math.round(this.spinNow)) > 0.06;
    const twoHands = this.offSocket !== null && ((m && m.arms ? m.offHand : this.carryPose?.offHand) === 'grip') && this.carryOn && !turning;
    this.gripW = damp(this.gripW, twoHands ? 1 : 0, turning ? 40 : 18, dt);
    if (this.aimW < 0.001 && this.gripW < 0.001) return;
    this.root.updateMatrixWorld(true);
    let held: Vector3 | null = null;
    let heldW = 0;
    if (this.aimW >= 0.001) {
      // The grip's world rotation: the body's yaw, pitched with the look; the pose's wrist is the recoil on top.
      const tilt = this.qc.setFromEuler(this.euler.set(clamp(pitch * 0.6, -0.6, 0.6), 0, 0));
      if (!this.offSocket) {
        // The supporting hand rides the tube as it tips about the grip.
        const pivot = this.gripR.getWorldPosition(this.scratch2);
        const turn = this.qa.copy(this.root.quaternion).multiply(tilt).multiply(this.qb.copy(this.root.quaternion).invert());
        held = this.handL.getWorldPosition(this.scratch).sub(pivot).applyQuaternion(turn).add(pivot);
        heldW = this.aimW;
      }
      const want = this.qb.copy(this.root.quaternion).multiply(tilt).multiply(this.gripR.quaternion);
      this.handR.getWorldQuaternion(this.qa).invert().multiply(want);
      this.gripR.quaternion.slerp(this.qa, this.aimW);
      this.gripR.updateMatrixWorld(true);
    }
    if (this.gripW >= 0.001 && this.offSocket) {
      // Where the off hand holds the shaft: its socket, slid along the weapon's length.
      const along = this.scratch2.set(0, 0, -this.slideNow).applyQuaternion(this.gripR.getWorldQuaternion(this.qa));
      held = this.offSocket.getWorldPosition(this.scratch).add(along);
      heldW = this.gripW;
    }
    if (held) {
      const at = this.torso.worldToLocal(held);
      const r = reach([at.x + RIG.shoulderX, at.y - RIG.shoulderY, at.z], -1, { near: this.lastReach ?? undefined });
      this.lastReach = r;
      this.armL.quaternion.slerp(setQ(this.qa, shoulderQuat(-1, r.shoulder)), heldW);
      this.foreL.rotation.x += (r.elbow - this.foreL.rotation.x) * heldW;
    } else this.lastReach = null;
  }

  /**
   * A worn sleeve is one straight piece hung from the shoulder. Cut it at the elbow and hang the
   * lower half from the forearm, so a bent arm stays dressed. (Done once per sleeve; undone when it is taken off.)
   */
  private syncSleeves(): void {
    for (const node of this.worn) {
      if (this.sleeves.has(node)) continue;
      const holder = node.parent;
      const arm = holder?.parent === this.armL ? this.armL : holder?.parent === this.armR ? this.armR : null;
      const mesh = node as Mesh;
      if (!arm || !mesh.isMesh || !holder?.name.startsWith('gear:')) {
        this.sleeves.set(node, null);
        continue;
      }
      const fore = arm === this.armL ? this.foreL : this.foreR;
      arm.updateWorldMatrix(true, false);
      mesh.updateWorldMatrix(true, false);
      const toArm = new Matrix4().copy(arm.matrixWorld).invert().multiply(mesh.matrixWorld);
      const [upper, lower] = cutAt(mesh.geometry, toArm, -RIG.upperArm);
      const halves: Mesh[] = [];
      for (const [geo, parent] of [[upper, arm], [lower, fore]] as const) {
        if (!geo) continue;
        const half = new Mesh(geo, mesh.material);
        half.name = `${node.name}:${parent === arm ? 'upper' : 'fore'}`;
        half.castShadow = true;
        parent.add(half);
        halves.push(half);
      }
      this.sleeves.set(node, halves);
    }
    for (const [node, halves] of this.sleeves) {
      if (this.worn.includes(node)) continue;
      if (halves) for (const h of halves) {
        h.removeFromParent();
        h.geometry.dispose();
      }
      this.sleeves.delete(node);
    }
  }

  dispose(): void {
    for (const g of this.ghosts) this.ctx.scene.remove(g);
    for (const m of this.materials) m.dispose();
  }
}

/**
 * Cut a mesh's geometry by the plane y = `cut` (after `matrix`): what is above stays where it
 * is, what is below comes back measured from the cut, for a parent that sits there. Every
 * attribute is carried across the cut.
 */
function cutAt(source: BufferGeometry, matrix: Matrix4, cut: number): [BufferGeometry | null, BufferGeometry | null] {
  const names = Object.keys(source.attributes);
  const attrs = names.map((n) => source.getAttribute(n) as BufferAttribute);
  const sizes = attrs.map((a) => a.itemSize);
  const stride = sizes.reduce((a, n) => a + n, 0);
  const offsets = sizes.map((_, i) => sizes.slice(0, i).reduce((a, n) => a + n, 0));
  const pi = names.indexOf('position'), ni = names.indexOf('normal');
  const normalMatrix = new Matrix3().getNormalMatrix(matrix);
  const v = new Vector3();
  const index = source.getIndex();
  const count = index ? index.count : attrs[pi].count;
  const vertex = (i: number): number[] => {
    const at = index ? index.getX(i) : i, out = new Array<number>(stride);
    attrs.forEach((a, k) => {
      for (let c = 0; c < sizes[k]; c++) out[offsets[k] + c] = a.getComponent(at, c);
    });
    v.fromArray(out, offsets[pi]).applyMatrix4(matrix).toArray(out, offsets[pi]);
    if (ni >= 0) v.fromArray(out, offsets[ni]).applyMatrix3(normalMatrix).normalize().toArray(out, offsets[ni]);
    return out;
  };
  const yAt = offsets[pi] + 1;
  const above: number[] = [], below: number[] = [];
  const clip = (tri: number[][], keepAbove: boolean, into: number[]): void => {
    const poly: number[][] = [];
    for (let i = 0; i < 3; i++) {
      const a = tri[i], b = tri[(i + 1) % 3];
      const da = keepAbove ? a[yAt] - cut : cut - a[yAt], db = keepAbove ? b[yAt] - cut : cut - b[yAt];
      if (da >= 0) poly.push(a);
      if (da >= 0 !== db >= 0) {
        const k = da / (da - db);
        poly.push(a.map((x, j) => x + (b[j] - x) * k));
      }
    }
    for (let i = 1; i + 1 < poly.length; i++) into.push(...poly[0], ...poly[i], ...poly[i + 1]);
  };
  for (let i = 0; i + 2 < count; i += 3) {
    const tri = [vertex(i), vertex(i + 1), vertex(i + 2)];
    clip(tri, true, above);
    clip(tri, false, below);
  }
  for (let i = yAt; i < below.length; i += stride) below[i] -= cut;
  const build = (flat: number[]): BufferGeometry | null => {
    if (flat.length === 0) return null;
    const g = new BufferGeometry(), n = flat.length / stride;
    names.forEach((name, k) => {
      const data = new Float32Array(n * sizes[k]);
      for (let i = 0; i < n; i++) for (let c = 0; c < sizes[k]; c++) data[i * sizes[k] + c] = flat[i * stride + offsets[k] + c];
      g.setAttribute(name, new BufferAttribute(data, sizes[k]));
    });
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  };
  return [build(above), build(below)];
}
