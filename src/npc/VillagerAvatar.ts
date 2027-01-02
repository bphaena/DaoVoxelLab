/**
 * VillagerAvatar — the visible body of one villager: a hinged box figure (hips, shoulders, neck,
 * waist, lift) with a role outfit + hat, a role tool, a carried load, a name plate and an emote
 * bubble. No per-frame allocations, one shared material (see avatarParts.ts).
 *
 * The seven limbs are ONE mesh: each vertex follows the one hinge its limb hangs on (rigid
 * skinning, see `LimbSkeleton`), so a villager is a body and a tool: two draw calls a pass, not
 * eight. Every mesh of the figure is culled as a whole (`inPass`): in view or not, and in the
 * sun's shadow pass only while its shadow can land somewhere the frame shows.
 *
 * Conventions (identical to PlayerAvatar): `root.position` = feet, the figure faces local -Z,
 * yaw 0 looks down -Z and positive yaw turns left. The owner feeds a physical pose every frame;
 * the avatar only smooths it slightly and animates the limbs from the villager's `Action`.
 *
 * Swing actions (chop, mine, repair, forge, smelt, harvest, sow, plant, tend) call `onStrike`
 * once per cycle at the impact frame — also when the avatar is too far away to be animated or
 * drawn, so gameplay driven by strikes never depends on the camera.
 */
import {
  Bone, type BufferGeometry, type Camera, type Frustum, Group, Matrix4, Mesh, Object3D, Skeleton, SkinnedMesh, Sphere, Sprite,
  SpriteMaterial, Vector3,
} from 'three';
import { LabelSight } from '../combat/gfx';
import type { Action, Good, Role } from '../sim/types';
import {
  CARRY_Y, CARRY_Z, HAND_Y, HIP_X, HIP_Y, NECK_Y, PLATE_ASPECT, ROLE_TOOL, SHOULDER_X, SHOULDER_Y, WAIST_Y,
  carryGeometry, emoteTexture, figureInPass, goldMaterial, plateTexture,
  toolSpec, villagerDepthMaterial, villagerHeldMaterial, villagerMaterial, HAIR_TONES, SKIN_TONES, type EmoteKind, type ToolKind, type ToolSpec,
} from './avatarParts';
import { PLAIN, wardrobeFor, type Outfit } from './wardrobe';
import { dressedParts } from './wardrobeParts';
import type { AvatarHinges } from '../voxel/entities/rig';

export type { EmoteKind } from './avatarParts';
export { ROLE_COLOR, ROLE_LABEL } from './avatarParts';

export interface AvatarLook {
  id: number;
  name: string;
  role: Role;
  /** Plate label instead of the role's ("Dojo Master"). */
  title?: string;
  /** Hand tool instead of the role's (and instead of any hand gear in the wardrobe). */
  tool?: ToolKind;
  /** The settlement the villager belongs to: dresses them from that town's wardrobe (`wardrobe.ts`). */
  town?: string;
  /** Exactly these clothes, whatever the wardrobe says. Without this or a `town`, the bare role costume. */
  outfit?: Outfit;
}

export interface AvatarPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Horizontal speed in voxels / second (drives the stride). */
  walkSpeed: number;
  onGround: boolean;
}

// ------------------------------------------------------------------ swing timing

const SWING: Partial<Record<Action, number>> = {
  chop: 0.9, mine: 0.9, repair: 0.9, forge: 0.9, smelt: 1.4, harvest: 1.0, sow: 1.2, plant: 1.6, tend: 1.1,
};
/** Fraction of a swing cycle at which the tool lands (`onStrike`). */
export const STRIKE_PHASE = 0.55;
const WIND_END = 0.4;

/** Seconds per swing cycle for a swing action; 0 for every other action. */
export function swingPeriod(action: Action): number {
  return SWING[action] ?? 0;
}

/** 0 at rest / impact, 1 fully wound up. */
function windup(p: number): number {
  if (p < WIND_END) {
    const u = p / WIND_END;
    return u * u * (3 - 2 * u);
  }
  if (p < STRIKE_PHASE) {
    const u = (p - WIND_END) / (STRIKE_PHASE - WIND_END);
    return 1 - u * u;
  }
  return 0.1 * Math.sin(((p - STRIKE_PHASE) / (1 - STRIKE_PHASE)) * Math.PI);
}

// ------------------------------------------------------------------ joints

const LEG_L = 0, LEG_R = 1;
const ARM_LX = 2, ARM_LZ = 3, ARM_RX = 4, ARM_RZ = 5;
const HEAD_X = 6, HEAD_Y = 7;
const WAIST_X = 8, WAIST_Y_ = 9, WAIST_Z = 10;
const LIFT_Y = 11, LIFT_ROT = 12, LIFT_Z = 13;
const TOOL_X = 14;
const JOINTS = 15;

const HALF_PI = Math.PI / 2;
const BLEND_RATE = 24; // ~0.15 s to settle into a new clip
const ANIM_DIST = 90;
const HIDE_DIST = 150;
const PLATE_NEAR = 26;
const PLATE_FAR = 32;
const PLATE_H = 0.4;
const EMOTE_SIZE = 0.62;
const EMOTE_FAR = 48;
const MAX_LAG = 0.15;
const MOVING_SPEED = 0.25;
/** Seated: the hips come down so the underside of the thighs is at the feet position, the legs lie forward. */
const SEAT_DROP = -(HIP_Y - 0.1);
const SEAT_LEG = 1.38;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function hash(n: number): number {
  let h = (n | 0) * 0x9e3779b1;
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/**
 * The sphere a whole figure is culled by, around a point `FIGURE_Y` above the feet. It holds the
 * body in every clip (standing, bent over, flat on a bed) and the longest tool at full reach: a
 * halberd at the end of a thrust is 2.96 out (a test walks every villager through every clip).
 */
export const FIGURE_Y = 1;
export const FIGURE_RADIUS = 3.2;

const IDENTITY = new Matrix4();
const boneScratch = new Matrix4();

/**
 * The hinges as the bones of the merged body, in `BODY_LIMBS` order.
 *
 * three would hand the shader each bone's WORLD matrix and take the mesh's own back out in single
 * precision. The body mesh sits in the avatar's frame instead, and this skeleton hands over each
 * hinge's matrix relative to that frame: small numbers, and rigid (the frame's build scale stays
 * in the mesh's own matrix), so positions and normals come out as they did limb by limb.
 */
class LimbSkeleton extends Skeleton {
  constructor(
    private readonly lift: Bone, private readonly waist: Bone,
    legL: Bone, legR: Bone, armL: Bone, armR: Bone, head: Bone,
  ) {
    super([legL, legR, lift, waist, armL, armR, head]);
  }

  /** Called by the renderer once per frame the body is drawn in, after the scene's matrices are current. */
  override update(): void {
    const out = this.boneMatrices!, bones = this.bones;
    const lift = this.lift.matrix, torso = boneScratch.multiplyMatrices(lift, this.waist.matrix);
    for (let i = 0; i < bones.length; i++) {
      const bone = bones[i];
      const o = i * 16;
      if (bone === this.lift) lift.toArray(out, o);
      else if (bone === this.waist) torso.toArray(out, o);
      else {
        const parent = bone.parent === this.waist ? torso : lift;
        const a = parent.elements, b = bone.matrix.elements;
        // parent * bone, written straight into the texture's array (both are affine)
        for (let c = 0; c < 4; c++) {
          const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
          out[o + c * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
          out[o + c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
          out[o + c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
          out[o + c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
        }
      }
    }
    if (this.boneTexture) this.boneTexture.needsUpdate = true;
  }
}

/** Fighting poses laid over the routine clip (see `setCombat`). */
export type CombatPose = 'none' | 'ready' | 'thrust' | 'bolt' | 'heavy' | 'block';

export class VillagerAvatar {
  /** Owner adds / removes this from the scene. `root.position` = feet. */
  readonly root = new Object3D();
  readonly look: AvatarLook;
  /** Called once per swing cycle at the impact frame. */
  onStrike: (() => void) | null = null;
  /** World position of the tool head / right hand (refreshed on strikes and while visibly swinging). */
  readonly handWorld = new Vector3();
  private combatKind: CombatPose = 'none';
  private combatFrac = 0;
  private sinceStrike = 9;
  private struckHeavy = false;

  private readonly lift = new Bone();
  private readonly waist = new Bone();
  private readonly head = new Bone();
  private readonly armL = new Bone();
  private readonly armR = new Bone();
  private readonly legL = new Bone();
  private readonly legR = new Bone();
  private readonly skeleton: LimbSkeleton;
  private readonly toolPivot = new Group();
  private readonly tip = new Object3D();
  private readonly toolMesh: Mesh;
  private readonly glowMesh: Mesh | null = null;
  private readonly carryMesh: Mesh;
  private readonly plate: Sprite | null = null;
  private readonly plateMat: SpriteMaterial | null = null;
  /** Labels draw over the world, so they hide themselves when the lens cannot see the head. */
  private readonly sight = new LabelSight();
  private readonly emoteSprite: Sprite | null = null;
  private readonly emoteMat: SpriteMaterial | null = null;

  private readonly tgt = new Float32Array(JOINTS);
  private readonly cur = new Float32Array(JOINTS);
  private readonly heightScale: number;
  private readonly plateY: number;
  private readonly seed: number;
  private readonly baseTool: ToolSpec;
  private readonly altTool: ToolSpec | null;
  private tool: ToolSpec;

  private action: Action = 'idle';
  private period = 0;
  private swingPhase = 0;
  private walkPhase = 0;
  private time = 0;
  private yaw = 0;
  private placed = false;
  private hasTool = true;
  private carry: Good | null = null;
  private hasFocus = false;
  private readonly focus = new Vector3();
  private emoteLeft = 0;
  private emoteAge = 0;
  private seated = false;

  /** The joints in the shape `socketsFromHinges` takes, for gear that is hung on rather than merged in. */
  get hinges(): AvatarHinges {
    return {
      head: this.head, waist: this.waist, armL: this.armL, armR: this.armR,
      legL: this.legL, legR: this.legR, lift: this.lift, toolPivot: this.toolPivot,
    };
  }

  constructor(look: AvatarLook) {
    this.look = look;
    const { id, role } = look;
    this.seed = hash(id * 7 + 3) * 20;
    const skin = Math.floor(hash(id * 3 + 1) * SKIN_TONES.length) % SKIN_TONES.length;
    const hair = Math.floor(hash(id * 5 + 2) * HAIR_TONES.length) % HAIR_TONES.length;
    this.heightScale = 0.93 + hash(id * 11 + 5) * 0.13;
    const build = 0.95 + hash(id * 13 + 7) * 0.13;
    const mat = villagerMaterial(), held = villagerHeldMaterial();
    const worn = look.outfit ?? (look.town === undefined ? PLAIN : wardrobeFor(look.town, role, look.name));
    const parts = dressedParts(role, skin, hair, worn);

    this.root.name = `Villager:${look.name}`;
    const frame = new Group();
    frame.scale.set(build, this.heightScale, build);
    this.root.add(frame);
    frame.add(this.lift);

    const part = <T extends Mesh>(parent: Object3D, m: T): T => {
      m.castShadow = true;
      m.intersectsFrustum = this.inPass;
      parent.add(m);
      return m;
    };
    const hold = (parent: Object3D, geo: BufferGeometry): Mesh => part(parent, new Mesh(geo, held));

    // legs + hips stay put when the waist bends; the upper body hangs off the waist hinge
    this.legL.position.set(-HIP_X, HIP_Y, 0);
    this.legR.position.set(HIP_X, HIP_Y, 0);
    this.lift.add(this.legL, this.legR);
    this.waist.position.set(0, WAIST_Y, 0);
    this.lift.add(this.waist);
    this.armL.position.set(-SHOULDER_X, SHOULDER_Y - WAIST_Y, 0);
    this.armR.position.set(SHOULDER_X, SHOULDER_Y - WAIST_Y, 0);
    this.head.position.set(0, NECK_Y - WAIST_Y, 0);
    this.waist.add(this.armL, this.armR, this.head);

    // the limbs themselves: one mesh in the frame, every vertex on its limb's hinge
    this.skeleton = new LimbSkeleton(this.lift, this.waist, this.legL, this.legR, this.armL, this.armR, this.head);
    const body = part(frame, new SkinnedMesh(parts.body, mat));
    body.name = 'body';
    body.bindMode = 'detached';
    body.bind(this.skeleton, IDENTITY);
    body.customDepthMaterial = villagerDepthMaterial();
    // three would measure the bind pose once and cull by that; the figure's own sphere is used instead.
    body.boundingSphere = new Sphere(new Vector3(0, FIGURE_Y, 0), FIGURE_RADIUS);

    // tool in the right hand
    const gear = look.tool === undefined ? parts.tool : null;
    this.baseTool = gear ?? toolSpec(look.tool ?? ROLE_TOOL[role]);
    this.altTool = role === 'farmer' && !gear ? toolSpec('scythe') : null;
    this.tool = this.baseTool;
    this.toolPivot.position.set(0, HAND_Y, 0);
    this.armR.add(this.toolPivot);
    this.toolMesh = hold(this.toolPivot, this.tool.geometry);
    if (this.tool.glow) this.glowMesh = part(this.toolPivot, new Mesh(this.tool.glow, goldMaterial()));
    this.tip.position.set(0, 0, -this.tool.tip);
    this.toolPivot.add(this.tip);

    // carried load, held in front of the chest
    this.carryMesh = hold(this.waist, carryGeometry('grain'));
    this.carryMesh.position.set(0, CARRY_Y - WAIST_Y, CARRY_Z);
    this.carryMesh.visible = false;

    // name plate + emote bubble (skipped without a DOM)
    this.plateY = (NECK_Y + parts.hatTop) * this.heightScale + 0.34;
    const plateTex = plateTexture(look.name, role, look.title);
    if (plateTex) {
      this.plateMat = new SpriteMaterial({
        map: plateTex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false, opacity: 0,
      });
      this.plate = new Sprite(this.plateMat);
      this.plate.scale.set(PLATE_H * PLATE_ASPECT, PLATE_H, 1);
      this.plate.position.y = this.plateY;
      this.plate.renderOrder = 10;
      this.plate.visible = false;
      this.root.add(this.plate);

      this.emoteMat = new SpriteMaterial({
        transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false,
      });
      this.emoteSprite = new Sprite(this.emoteMat);
      this.emoteSprite.scale.set(EMOTE_SIZE, EMOTE_SIZE, 1);
      this.emoteSprite.renderOrder = 11;
      this.emoteSprite.visible = false;
      this.root.add(this.emoteSprite);
    }

    this.cur[TOOL_X] = this.tool.upright ? HALF_PI : 0.35;
    this.applyJoints();
  }

  /** Cheap to call every frame. */
  setAction(action: Action): void {
    if (action === this.action) return;
    this.action = action;
    this.period = SWING[action] ?? 0;
    this.swingPhase = 0;
    if (this.altTool) {
      const next = action === 'harvest' ? this.altTool : this.baseTool;
      if (next !== this.tool) {
        this.tool = next;
        this.toolMesh.geometry = next.geometry;
        this.tip.position.z = -next.tip;
      }
    }
  }

  /**
   * Fighting pose over whatever clip is playing: 'ready' = weapon levelled, 'thrust' / 'bolt' =
   * wind-up (`frac` 0..1), then `strike()` snaps the follow-through. 'heavy' = the weapon raised
   * overhead in both hands, 'block' = the shaft held across the body. 'none' returns to the routine.
   */
  setCombat(kind: CombatPose, frac = 0): void {
    this.combatKind = kind;
    this.combatFrac = frac;
  }

  /** The blow lands / the bolt leaves the palm now. `heavy` = the overhead comes down. */
  strike(heavy = false): void {
    this.sinceStrike = 0;
    this.struckHeavy = heavy;
  }

  /** Point the worker faces / reaches toward while standing (node, crater); null = keep `pose.yaw`. */
  setFocus(p: { x: number; y: number; z: number } | null): void {
    this.hasFocus = !!p;
    if (p) this.focus.set(p.x, p.y, p.z);
  }

  /**
   * Sit on a bench that moves (a cart's driving seat): `pose` is then the top of the seat, the
   * body follows it exactly instead of easing after it, and the legs rest forward.
   */
  setSeated(on: boolean): void {
    this.seated = on;
  }

  /** Role tool visible in hand (false = empty hands). */
  setTool(has: boolean): void {
    this.hasTool = has;
  }

  setCarry(good: Good | null): void {
    if (good === this.carry) return;
    this.carry = good;
    if (good) this.carryMesh.geometry = carryGeometry(good);
  }

  emote(kind: EmoteKind | null, seconds = 3): void {
    if (!this.emoteSprite || !this.emoteMat) return;
    if (!kind) {
      this.emoteLeft = 0;
      this.emoteSprite.visible = false;
      return;
    }
    const tex = emoteTexture(kind);
    if (!tex) return;
    if (this.emoteMat.map !== tex) {
      this.emoteMat.map = tex;
      this.emoteMat.needsUpdate = true;
    }
    this.emoteLeft = seconds;
    this.emoteAge = 0;
  }

  /**
   * `dist` = distance to the camera. Beyond ~90 the limbs stop animating, beyond ~150 the avatar
   * is hidden. Strikes keep firing at any distance.
   */
  update(dt: number, pose: AvatarPose, _camera: Camera, dist: number): void {
    const r = this.root.position;
    const act = this.action;
    const lying = act === 'sleep' || act === 'ko';
    const moving = pose.walkSpeed > MOVING_SPEED && !lying;
    this.time += dt;
    this.sinceStrike += dt;

    // ---- position: follow the body closely, soften 1-block step pops
    if (!this.placed || this.seated) {
      r.set(pose.x, pose.y, pose.z);
      this.yaw = pose.yaw;
      this.placed = true;
    } else {
      const k = 1 - Math.exp(-30 * dt);
      let nx = r.x + (pose.x - r.x) * k, nz = r.z + (pose.z - r.z) * k;
      const dx = pose.x - nx, dz = pose.z - nz;
      const d2 = dx * dx + dz * dz;
      if (d2 > MAX_LAG * MAX_LAG) {
        const s = MAX_LAG / Math.sqrt(d2);
        nx = pose.x - dx * s;
        nz = pose.z - dz * s;
      }
      const dy = pose.y - r.y;
      const ny = Math.abs(dy) > 1.6 ? pose.y : r.y + dy * (1 - Math.exp(-(pose.onGround ? 14 : 40) * dt));
      r.set(nx, ny, nz);
    }

    // ---- facing: the body's yaw, or the work focus while standing
    let yawTarget = pose.yaw;
    if (this.hasFocus && !moving && !lying) {
      const fx = this.focus.x - r.x, fz = this.focus.z - r.z;
      if (fx * fx + fz * fz > 0.02) yawTarget = Math.atan2(-fx, -fz);
    }
    let dYaw = yawTarget - this.yaw;
    dYaw = Math.atan2(Math.sin(dYaw), Math.cos(dYaw));
    this.yaw += this.seated ? dYaw : dYaw * (1 - Math.exp(-12 * dt));
    if (!Number.isFinite(this.yaw)) this.yaw = 0;
    this.root.rotation.y = this.yaw;

    // ---- swing clock (runs regardless of LOD so strikes are camera-independent)
    let strike = false;
    if (this.period > 0 && !moving) {
      const prev = this.swingPhase;
      let p = prev + dt / this.period;
      if (prev < STRIKE_PHASE && p >= STRIKE_PHASE) strike = true;
      if (p >= 1) p -= Math.floor(p);
      this.swingPhase = p;
    }
    if (moving) this.walkPhase += (3 + pose.walkSpeed * 1.7) * dt;

    const hidden = dist > HIDE_DIST;
    this.root.visible = !hidden;
    if (!hidden) {
      if (dist <= ANIM_DIST) {
        this.computeClip(act, moving, pose.walkSpeed);
        const k = 1 - Math.exp(-BLEND_RATE * dt);
        const cur = this.cur, tgt = this.tgt;
        for (let i = 0; i < JOINTS; i++) cur[i] += (tgt[i] - cur[i]) * k;
        this.applyJoints();
      }
      this.updateSprites(dt, dist);
      if (this.period > 0 && dist < 48) this.tip.getWorldPosition(this.handWorld);
    } else if (this.emoteLeft > 0) {
      this.emoteLeft -= dt;
    }

    if (strike) {
      if (hidden) this.handWorld.set(r.x, r.y + 1.1, r.z);
      else this.tip.getWorldPosition(this.handWorld);
      if (this.onStrike) this.onStrike();
    }
  }

  /**
   * Is the figure in the pass that culls by `frustum`? Asked by three for every mesh of it in
   * place of the per-mesh bounding sphere, so the body and what it holds come and go together.
   */
  private readonly inPass = (frustum: Frustum): boolean => {
    const r = this.root.position;
    return figureInPass(frustum, r.x, r.y + FIGURE_Y, r.z, FIGURE_RADIUS);
  };

  dispose(): void {
    this.root.removeFromParent();
    this.skeleton.dispose();
    this.plateMat?.dispose();
    this.emoteMat?.dispose();
    this.onStrike = null;
  }

  // ------------------------------------------------------------------ clips

  /** Writes joint targets for the current action into `tgt`. */
  private computeClip(act: Action, moving: boolean, speed: number): void {
    const T = this.tgt;
    T.fill(0);
    const t = this.time + this.seed;
    const upright = this.tool.upright;
    const carrying = this.carry !== null && (act === 'carry' || act === 'walk' || act === 'idle' || act === 'wait' || act === 'patrol');
    let toolShown = this.hasTool && !carrying;
    /** Absolute tool pitch in the torso frame (0 = pointing forward, PI/2 = straight up); NaN = rest grip. */
    let aim = NaN;

    T[LIFT_Y] = Math.sin(t * 1.7) * 0.008;
    T[ARM_LZ] = -0.06;
    T[ARM_RZ] = 0.06;

    const carryArms = (): void => {
      T[ARM_LX] = 0.88;
      T[ARM_RX] = 0.88;
      T[ARM_LZ] = 0.26;
      T[ARM_RZ] = -0.26;
      T[WAIST_X] += 0.06;
    };
    /** Stand holding a long tool planted beside the body. */
    const plantTool = (): void => {
      if (upright && toolShown) {
        T[ARM_RX] = 0.24;
        T[ARM_RZ] = 0.1;
        aim = HALF_PI;
      }
    };

    if (moving) {
      // ---- gait (overrides any work clip: nobody swings an axe mid-stride)
      const amp = Math.min(1, speed / 3.2);
      const s = Math.sin(this.walkPhase);
      T[LEG_L] = s * 0.72 * amp;
      T[LEG_R] = -s * 0.72 * amp;
      T[LIFT_Y] = Math.abs(Math.cos(this.walkPhase)) * 0.035 * amp;
      T[WAIST_X] = -0.07 * amp;
      T[WAIST_Y_] = s * 0.06 * amp;
      if (carrying) {
        carryArms();
      } else {
        T[ARM_LX] = -s * 0.55 * amp;
        T[ARM_RX] = s * 0.55 * amp;
        if (upright && toolShown) {
          T[ARM_RX] = 0.24 + s * 0.1 * amp;
          T[ARM_RZ] = 0.1;
          aim = HALF_PI;
        }
      }
      if (act === 'patrol') T[HEAD_Y] = Math.sin(t * 0.7) * 0.4;
    } else {
      const p = this.swingPhase;
      const w = this.period > 0 ? windup(p) : 0;
      switch (act) {
        case 'idle':
        case 'walk':
        case 'carry':
          if (carrying) carryArms();
          else {
            T[ARM_LX] = Math.sin(t * 1.1) * 0.03;
            T[ARM_RX] = -Math.sin(t * 1.1) * 0.03;
            plantTool();
          }
          T[HEAD_Y] = Math.sin(t * 0.45) * 0.3;
          break;
        case 'wait':
          if (carrying) carryArms();
          else plantTool();
          T[WAIST_Z] = Math.sin(t * 0.7) * 0.03;
          T[HEAD_Y] = Math.sin(t * 0.3) * 0.2;
          break;
        case 'patrol':
          if (carrying) carryArms();
          else plantTool();
          T[HEAD_Y] = Math.sin(t * 0.6) * 0.55;
          break;
        case 'sow':
          toolShown = false;
          T[ARM_LX] = 0.9; // seed bag at the chest
          T[ARM_LZ] = 0.35;
          T[ARM_RX] = 1.2 - 1.0 * w;
          T[ARM_RZ] = 0.5 - 0.45 * w;
          T[WAIST_Y_] = 0.15 - 0.4 * w;
          T[WAIST_X] = -0.12;
          break;
        case 'plant': {
          toolShown = false;
          const d = 1 - w; // bent over at the impact, upright at the top of the cycle
          T[WAIST_X] = -1.05 * d;
          T[ARM_LX] = 0.3 + 0.95 * d;
          T[ARM_RX] = 0.3 + 0.95 * d;
          T[ARM_LZ] = 0.15;
          T[ARM_RZ] = -0.15;
          T[HEAD_X] = 0.4 * d;
          T[LIFT_Y] = -0.05 * d;
          break;
        }
        case 'tend':
          T[ARM_RX] = 0.75 + 0.85 * w;
          T[ARM_LX] = 0.95 + 0.75 * w;
          T[ARM_LZ] = 0.3;
          T[ARM_RZ] = -0.15;
          T[WAIST_X] = -0.38 + 0.3 * w;
          T[HEAD_X] = -0.15;
          aim = -0.55 + 1.5 * w;
          break;
        case 'harvest':
          T[ARM_RX] = 0.8;
          T[ARM_LX] = 0.95;
          T[ARM_LZ] = 0.4;
          T[ARM_RZ] = -0.1;
          T[WAIST_X] = -0.4;
          T[WAIST_Y_] = 0.5 - 1.25 * w; // wound to the right, sweeps through to the left
          T[HEAD_Y] = -T[WAIST_Y_] * 0.4;
          aim = -0.5;
          break;
        case 'chop':
          // Wound back the axe rides high over the shoulder, so it reads before it bites the trunk.
          T[ARM_RX] = 1.2 + 0.75 * w;
          T[ARM_LX] = 1.25 + 0.6 * w;
          T[ARM_LZ] = 0.45;
          T[ARM_RZ] = -0.2;
          T[WAIST_X] = -0.1;
          T[WAIST_Y_] = 0.35 - 1.15 * w;
          T[HEAD_Y] = -T[WAIST_Y_] * 0.5;
          T[LEG_L] = 0.18;
          T[LEG_R] = -0.18;
          aim = 0.05 + 0.85 * w;
          break;
        case 'mine':
          T[ARM_RX] = 0.95 + 1.6 * w;
          T[ARM_LX] = 1.05 + 1.5 * w;
          T[ARM_LZ] = 0.35;
          T[ARM_RZ] = -0.2;
          T[WAIST_X] = -0.3 + 0.45 * w;
          T[HEAD_X] = 0.1 * w;
          T[LEG_L] = 0.15;
          T[LEG_R] = -0.15;
          aim = -0.15 + 2.2 * w;
          break;
        case 'repair': {
          // reach up / down toward the focus (crater in a roof, hole in the road)
          const reach = this.hasFocus
            ? clamp((this.focus.y - (this.root.position.y + 1.25 * this.heightScale)) * 0.35, -0.55, 0.65)
            : 0;
          T[ARM_RX] = 1.15 + reach + 1.1 * w;
          T[ARM_LX] = 1.0 + reach;
          T[ARM_LZ] = 0.25;
          T[WAIST_X] = -0.12 + 0.15 * w + (reach < 0 ? reach * 0.9 : 0);
          T[HEAD_X] = reach * 0.5;
          aim = 0.45 + reach + 1.6 * w;
          break;
        }
        case 'forge':
          T[ARM_RX] = 0.75 + 1.6 * w;
          T[ARM_LX] = 0.85; // tongs hand
          T[ARM_LZ] = 0.3;
          T[WAIST_X] = -0.22 + 0.2 * w;
          T[HEAD_X] = -0.2;
          aim = -0.45 + 2.3 * w;
          break;
        case 'smelt': {
          const push = 1 - w;
          T[ARM_RX] = 0.75 + 0.55 * push;
          T[ARM_LX] = 0.75 + 0.55 * push;
          T[ARM_LZ] = 0.25;
          T[ARM_RZ] = -0.2;
          T[WAIST_X] = -0.05 - 0.3 * push;
          aim = -0.1;
          break;
        }
        case 'bake': {
          toolShown = false;
          const k = Math.sin(t * 6);
          T[ARM_LX] = 1.0 + k * 0.14;
          T[ARM_RX] = 1.0 - k * 0.14;
          T[ARM_LZ] = 0.25;
          T[ARM_RZ] = -0.25;
          T[WAIST_X] = -0.32 + Math.abs(k) * 0.05;
          T[HEAD_X] = -0.25;
          break;
        }
        case 'serve': {
          const bow = Math.max(0, Math.sin(t * 0.9));
          T[ARM_LX] = 1.05;
          T[ARM_LZ] = 0.2;
          T[ARM_RX] = 0.9 + Math.sin(t * 3) * 0.15;
          T[ARM_RZ] = -0.2 + Math.cos(t * 3) * 0.12;
          T[WAIST_X] = -0.08 - 0.25 * bow * bow * bow * bow;
          T[HEAD_Y] = Math.sin(t * 0.5) * 0.3;
          aim = upright ? HALF_PI : -0.3;
          break;
        }
        case 'eat': {
          toolShown = false;
          const m = 0.5 + 0.5 * Math.sin(t * 2.4);
          T[ARM_RX] = 0.95 + 0.95 * m;
          T[ARM_RZ] = -0.1 - 0.45 * m;
          T[ARM_LX] = 0.85; // bowl
          T[ARM_LZ] = 0.3;
          T[HEAD_X] = -0.14 * m;
          break;
        }
        case 'sleep': // flat on the back
          toolShown = false;
          T[LIFT_ROT] = HALF_PI;
          T[LIFT_Y] = 0.17 + Math.sin(t * 1.1) * 0.012;
          T[LIFT_Z] = -0.85;
          T[ARM_LZ] = -0.12;
          T[ARM_RZ] = 0.12;
          break;
        case 'ko': // face down, limbs slack
          toolShown = false;
          T[LIFT_ROT] = -HALF_PI;
          T[LIFT_Y] = 0.17;
          T[LIFT_Z] = 0.85;
          T[ARM_LX] = 0.3;
          T[ARM_LZ] = -1.1;
          T[ARM_RZ] = 1.2;
          T[ARM_RX] = 1.9;
          T[LEG_L] = 0.12;
          T[LEG_R] = -0.2;
          T[HEAD_Y] = 0.6;
          break;
        case 'inspect':
          T[ARM_LX] = -0.35; // hands clasped behind the back
          T[ARM_LZ] = 0.25;
          T[ARM_RX] = -0.35;
          T[ARM_RZ] = -0.25;
          plantTool();
          T[WAIST_X] = -0.1 - 0.12 * Math.max(0, Math.sin(t * 0.8));
          T[HEAD_Y] = Math.sin(t * 0.7) * 0.45;
          T[HEAD_X] = -0.1;
          break;
        case 'tidy': {
          // Stoop to the thing on the floor, take it in both hands, straighten up with it.
          toolShown = false;
          const d = 0.5 + 0.5 * Math.sin(t * 2.1);
          T[WAIST_X] = -0.2 - 0.75 * d;
          T[ARM_LX] = 0.55 + 0.7 * d;
          T[ARM_RX] = 0.55 + 0.7 * d;
          T[ARM_LZ] = 0.28;
          T[ARM_RZ] = -0.28;
          T[HEAD_X] = 0.3 * d;
          T[LIFT_Y] = -0.04 * d;
          break;
        }
        case 'write':
          T[ARM_LX] = 1.0; // ledger
          T[ARM_LZ] = 0.3;
          T[ARM_RX] = 1.05 + Math.sin(t * 9) * 0.05;
          T[ARM_RZ] = -0.3 + Math.sin(t * 4.3) * 0.08;
          T[HEAD_X] = -0.3;
          T[WAIST_X] = -0.08;
          aim = upright ? HALF_PI : -0.6;
          break;
        case 'stocktake':
          T[ARM_LX] = 0.95;
          T[ARM_LZ] = 0.3;
          T[ARM_RX] = 1.3 + Math.sin(t * 4) * 0.1; // counting
          T[ARM_RZ] = -0.1 + Math.sin(t * 1.3) * 0.25;
          T[HEAD_Y] = Math.sin(t * 1.3) * 0.45;
          T[HEAD_X] = -0.12;
          aim = upright ? HALF_PI : 0.2;
          break;
        case 'paywages':
          toolShown = false;
          T[ARM_RX] = 1.2 + Math.max(0, Math.sin(t * 2.2)) * 0.3;
          T[ARM_RZ] = -0.1;
          T[ARM_LX] = 0.6; // purse
          T[ARM_LZ] = 0.35;
          T[HEAD_X] = -0.1;
          break;
        case 'investigate':
          T[HEAD_Y] = Math.sin(t * 1.4) * 0.7;
          T[WAIST_Y_] = Math.sin(t * 0.7) * 0.25;
          T[WAIST_X] = -0.14;
          T[ARM_RX] = 0.7;
          T[ARM_LX] = 0.5;
          T[ARM_LZ] = 0.3;
          aim = 0.45; // weapon levelled
          break;
      }
    }

    // ---- on a driving bench: hips on the seat, legs out to the footboard, hands on the reins
    if (this.seated && act !== 'ko' && act !== 'sleep') {
      toolShown = false;
      aim = NaN;
      T[LIFT_Y] = SEAT_DROP + Math.sin(t * 1.7) * 0.006;
      T[LEG_L] = SEAT_LEG;
      T[LEG_R] = SEAT_LEG - 0.08;
      T[ARM_LX] = 0.72 + Math.sin(t * 1.3) * 0.04;
      T[ARM_RX] = 0.72 - Math.sin(t * 1.3) * 0.04;
      T[ARM_LZ] = 0.1;
      T[ARM_RZ] = -0.1;
      T[WAIST_X] = -0.05;
      T[WAIST_Y_] = 0;
    }

    // ---- fighting (guards): overrides the arms and the weapon, keeps the legs' gait
    const ck = this.combatKind;
    if (ck !== 'none' && act !== 'ko' && act !== 'sleep') {
      const f = this.combatFrac, since = this.sinceStrike;
      toolShown = this.hasTool;
      T[HEAD_Y] = 0;
      T[HEAD_X] = 0;
      if (ck === 'bolt') {
        // Palm out, qi gathering; the spear grounded in the other hand.
        T[ARM_LX] = 1.1 + 0.45 * f;
        T[ARM_LZ] = 0.1;
        T[ARM_RX] = 0.3;
        T[ARM_RZ] = 0.12;
        T[WAIST_Y_] = -0.25 * f;
        aim = HALF_PI * 0.9;
      } else if (since < 0.3 && this.struckHeavy) {
        // The overhead has come down: both hands low in front, the body bent over the blow.
        T[ARM_RX] = 0.85;
        T[ARM_RZ] = -0.12;
        T[ARM_LX] = 0.95;
        T[ARM_LZ] = 0.4;
        T[WAIST_X] = -0.5;
        T[WAIST_Y_] = -0.1;
        if (!moving) {
          T[LEG_L] = 0.55;
          T[LEG_R] = -0.45;
        }
        aim = -0.45;
      } else if (ck === 'block') {
        // The shaft held upright across the body in both hands.
        T[ARM_RX] = 1.25;
        T[ARM_RZ] = -0.45;
        T[ARM_LX] = 1.25;
        T[ARM_LZ] = 0.55;
        T[WAIST_X] = -0.06;
        T[WAIST_Y_] = 0.2;
        aim = HALF_PI * 0.92;
      } else if (ck === 'heavy') {
        // Raised overhead in both hands and leaning back under it: the long tell.
        T[ARM_RX] = 1.6 + 1.25 * f;
        T[ARM_RZ] = -0.18;
        T[ARM_LX] = 1.5 + 1.2 * f;
        T[ARM_LZ] = 0.42;
        T[WAIST_X] = 0.06 + 0.16 * f;
        T[WAIST_Y_] = 0.1;
        aim = HALF_PI * (0.55 + 0.75 * f);
      } else if (since < 0.22) {
        // The lunge: arm and spear driven straight out, body behind it.
        T[ARM_RX] = 1.5;
        T[ARM_RZ] = -0.1;
        T[ARM_LX] = 0.9;
        T[ARM_LZ] = 0.3;
        T[WAIST_X] = -0.32;
        T[WAIST_Y_] = -0.35;
        if (!moving) {
          T[LEG_L] = 0.5;
          T[LEG_R] = -0.4;
        }
        aim = 0;
      } else if (ck === 'thrust') {
        // Drawn back and coiled: the tell.
        T[ARM_RX] = 0.75 - 0.95 * f;
        T[ARM_RZ] = 0.05;
        T[ARM_LX] = 1.15;
        T[ARM_LZ] = 0.35;
        T[WAIST_Y_] = 0.55 * f;
        T[WAIST_X] = -0.1;
        aim = 0.08;
      } else {
        T[ARM_RX] = 0.7;
        T[ARM_LX] = 0.85;
        T[ARM_LZ] = 0.32;
        T[WAIST_X] += -0.1;
        aim = 0.12;
      }
    }

    T[TOOL_X] = Number.isNaN(aim) ? (upright ? HALF_PI - T[ARM_RX] : 0.35) : aim - T[ARM_RX];
    this.toolPivot.visible = toolShown;
    this.carryMesh.visible = carrying;
  }

  private applyJoints(): void {
    const c = this.cur;
    this.legL.rotation.x = c[LEG_L];
    this.legR.rotation.x = c[LEG_R];
    this.armL.rotation.set(c[ARM_LX], 0, c[ARM_LZ]);
    this.armR.rotation.set(c[ARM_RX], 0, c[ARM_RZ]);
    this.head.rotation.set(c[HEAD_X], c[HEAD_Y], 0);
    this.waist.rotation.set(c[WAIST_X], c[WAIST_Y_], c[WAIST_Z]);
    this.lift.position.set(0, c[LIFT_Y], c[LIFT_Z]);
    this.lift.rotation.x = c[LIFT_ROT];
    this.toolPivot.rotation.x = c[TOOL_X];
  }

  // ------------------------------------------------------------------ plate + emote

  private updateSprites(dt: number, dist: number): void {
    const plate = this.plate, plateMat = this.plateMat;
    if (!plate || !plateMat) return;
    const lie = Math.min(1, Math.abs(this.cur[LIFT_ROT]) / HALF_PI);
    // scale with distance (small up close, larger far away) so the name stays one legible size, then fade out
    const grow = clamp(dist / 9, 0.5, 2.4);
    const baseY = this.plateY * (1 - 0.62 * lie) + (grow - 1) * 0.22 + Math.min(0, this.cur[LIFT_Y]) * this.heightScale;
    let fade = dist <= PLATE_NEAR ? 1 : dist >= PLATE_FAR ? 0 : 1 - (dist - PLATE_NEAR) / (PLATE_FAR - PLATE_NEAR);
    const rp = this.root.position;
    const seen = fade > 0.01 || this.emoteLeft > 0 ? this.sight.at(rp.x, rp.y + baseY - 0.3, rp.z) : 1;
    fade *= seen;
    plate.visible = fade > 0.01;
    if (plate.visible) {
      plateMat.opacity = fade;
      plate.scale.set(PLATE_H * PLATE_ASPECT * grow, PLATE_H * grow, 1);
      plate.position.y = baseY;
    }

    const emote = this.emoteSprite, emoteMat = this.emoteMat;
    if (!emote || !emoteMat) return;
    if (this.emoteLeft > 0) {
      this.emoteLeft -= dt;
      this.emoteAge += dt;
      const show = this.emoteLeft > 0 && dist < EMOTE_FAR && seen > 0;
      emote.visible = show;
      if (show) {
        const pop = Math.min(1, this.emoteAge / 0.16);
        const out = Math.min(1, this.emoteLeft / 0.25);
        const s = EMOTE_SIZE * clamp(dist / 9, 1, 2.6) * (0.6 + 0.4 * pop * (2 - pop));
        emote.scale.set(s, s, 1);
        emoteMat.opacity = out * seen;
        emote.position.y = baseY + PLATE_H * grow * 0.5 + s * 0.55 + Math.sin(this.emoteAge * 4) * 0.04;
      }
    } else if (emote.visible) {
      emote.visible = false;
    }
  }
}
