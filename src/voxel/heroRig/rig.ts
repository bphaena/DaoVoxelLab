/**
 * The hero on screen: an `EntityRig` of the hero's bones, posed by a strike, a stance or the entity
 * pack's own walk, with planted feet, a fist round whatever it holds, and cloth that follows through.
 */
import * as THREE from 'three';
import { RIG, samplePose, type BodyPose } from '../../combat/anim';
import { shoulderQuat, reach, type Reach } from '../../combat/anim/reach';
import { wristQuat } from '../../combat/anim/fk';
import { qMul, qX, qY, type Quat, type Vec3 } from '../../combat/anim/math';
import { restPose } from '../../combat/anim/pose';
import { EntityRig, WornItem, applyPose, getWearable, type AvatarHinges, type PoseInput, type SocketSet, type WearableDef } from '../entities';
import { sculptBone, type BoneDef } from '../entities/schema';
import { GearRig, type GearDef } from '../gear';
import { CLOTH_CHAINS, HERO, OWN_PARTS, PELVIS_Y } from './body';
import { HeroCloth } from './cloth';
import { solveLeg } from './legs';
import { groundAt, standGround, strikeClock, type Ground, type Strike } from './strike';

const setQ = (o: THREE.Object3D, q: Quat): void => { o.quaternion.set(q[0], q[1], q[2], q[3]); };
const ELBOW = RIG.upperArm;

/** Everything the avatar code of the game asks of a body, plus the torso and the back. */
export interface HeroHinges extends AvatarHinges {
  torso: THREE.Object3D;
  back: THREE.Object3D;
  legL: THREE.Object3D;
  legR: THREE.Object3D;
}

export class HeroRig {
  readonly entity: EntityRig;
  /** Feet at the origin, facing -Z: yours to place. Strikes that travel move the body inside it. */
  readonly root: THREE.Group;
  /** The grips: what a hand holds is parented here, the fist at the origin, pointing along -Z, edge to -Y. */
  readonly handR: { readonly fist: THREE.Object3D; readonly grip: THREE.Object3D };
  readonly handL: { readonly fist: THREE.Object3D; readonly grip: THREE.Object3D };
  readonly hinges: HeroHinges;
  readonly cloth: HeroCloth;
  /** What is in hand. */
  gear: GearRig | null = null;
  /** The strike being thrown, and how long ago it began (hit-stop included). */
  playing: { strike: Strike; seconds: number; stop: number } | null = null;
  private readonly bone: (id: string) => THREE.Object3D;
  private readonly worn = new Map<string, WornItem[]>();
  private readonly pose = restPose();
  private readonly ground = standGround();
  private held: Reach | null = null;
  private readonly v = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();

  constructor(options: { material?: THREE.Material } = {}) {
    this.entity = new EntityRig(HERO, { material: options.material });
    this.root = this.entity.root;
    this.bone = (id) => this.entity.bones.get(id)!;
    this.handR = { fist: this.bone('handR'), grip: this.bone('gripR') };
    this.handL = { fist: this.bone('handL'), grip: this.bone('gripL') };
    const feet = new THREE.Object3D(), back = this.entity.sockets.get('back')!;
    feet.name = 'hinge:lift';
    feet.position.y = -PELVIS_Y;
    this.bone('pelvis').add(feet);
    // (Measured from the box figure's waist, 3 cm under this one's.)
    const waist = new THREE.Object3D();
    waist.name = 'hinge:waist';
    waist.position.y = 0.9 - RIG.waistY;
    this.bone('waist').add(waist);
    this.hinges = {
      lift: feet, waist, torso: this.bone('waist'), back, head: this.bone('head'),
      armL: this.bone('armL'), armR: this.bone('armR'), legL: this.bone('legL'), legR: this.bone('legR'),
    };
    this.cloth = new HeroCloth(CLOTH_CHAINS, this.entity.bones);
    this.bone('fingersL').visible = false;
  }

  get triangles(): number {
    let n = 0;
    for (const o of this.entity.nodes) if (o.visible && (o as THREE.Mesh).isMesh) n += (o as THREE.Mesh).geometry.index!.count / 3;
    return n;
  }

  // ------------------------------------------------------------------ what it holds and wears

  wield(def: GearDef | null, material: THREE.Material = this.entity.material): GearRig | null {
    for (const g of [this.gear?.right, this.gear?.left]) g?.removeFromParent();
    this.gear = null;
    if (!def) return null;
    const rig = new GearRig(def, { material });
    for (const [item, hand] of [[rig.right, this.handR], [rig.left, this.handL]] as const) {
      if (!item) continue;
      item.rotation.set(-Math.PI / 2, 0, 0);
      hand.grip.add(item);
    }
    for (const n of rig.nodes) n.castShadow = true;
    return (this.gear = rig);
  }

  /** Put on one of the wardrobe's looks. A sleeve is cut at the elbow so a bent arm stays dressed. */
  wear(id: string): void {
    const def = getWearable(id);
    this.takeOff(def.slot);
    const at = Object.fromEntries(this.entity.sockets) as SocketSet, mat = this.entity.material;
    const items = [new WornItem(upperHalf(def), at, mat)], lower = lowerHalf(def);
    if (lower) items.push(new WornItem(lower, { armL: this.bone('foreL'), armR: this.bone('foreR') }, mat));
    this.worn.set(def.slot, items);
    this.refit();
  }

  takeOff(slot: string): void {
    for (const w of this.worn.get(slot) ?? []) w.remove();
    this.worn.delete(slot);
    this.refit();
  }

  private refit(): void {
    this.dress({ hat: this.worn.has('head'), back: this.worn.has('back'), robe: this.worn.has('outfit') });
  }

  /** Which of its own parts a worn look stands in for, as `PlayerAvatar.dress`. */
  dress(on: { hat: boolean; back: boolean; robe: boolean }): void {
    for (const slot of ['hat', 'back', 'robe'] as const) for (const id of OWN_PARTS[slot]) this.bone(id).visible = !on[slot];
  }

  // ------------------------------------------------------------------ motion

  /** Throw a strike. `hit`: it lands on something, and the world holds its breath. */
  strike(s: Strike, hit = true): void {
    this.playing = { strike: s, seconds: 0, stop: hit ? s.stop : 0 };
  }

  /** Advance the strike being thrown by `dt` seconds. Returns false once it is over (it stays in its last pose). */
  advance(dt: number): boolean {
    const p = this.playing;
    if (!p) return false;
    p.seconds += dt;
    const { t, frozen } = strikeClock(p.strike, p.seconds, p.stop);
    // (While the blow bites, the body shivers against it.)
    this.poseStrike(p.strike, t, frozen ? 0.011 * Math.sin(p.seconds * 190) : 0);
    this.settle(frozen ? 0 : dt);
    return p.seconds < p.strike.seconds + p.stop;
  }

  /** Stand in strike `s` at the normalised time `t`. Cloth is left to `settle`. */
  poseStrike(s: Strike, t: number, shiver = 0): void {
    this.poseBody(samplePose(s.move, t, this.pose), groundAt(s, t, this.ground), shiver);
  }

  /** Put the whole figure in a pose. */
  poseBody(p: BodyPose, g: Ground, shiver = 0): void {
    const b = this.bone;
    b('lift').position.set(g.go[0], g.rise, g.go[1]);
    b('lift').rotation.set(0, g.turn, 0);
    b('tumble').rotation.set(-g.flip, 0, 0);
    const pelvis = b('pelvis'), turn = qMul(qX(-p.leanFwd), qY(p.hipYaw));
    const at: Vec3 = [shiver, PELVIS_Y + p.lift - p.crouch, 0];
    pelvis.position.set(at[0], at[1] - 1, at[2]);
    setQ(pelvis, turn);
    b('waist').rotation.set(-p.waistPitch, p.waistYaw, p.waistRoll, 'YXZ');
    const head = b('head');
    head.rotation.set(p.waistPitch * 0.75 + p.leanFwd * 0.7, -(p.hipYaw + p.waistYaw) * 0.88 + p.headYaw, -p.waistRoll * 0.6, 'YXZ');
    for (const [side, S, foot] of [[-1, 'L', g.footL], [1, 'R', g.footR]] as const) {
      const leg = solveLeg(side, turn, at, foot);
      setQ(b(`leg${S}`), leg.thigh);
      b(`shin${S}`).rotation.set(-leg.knee, 0, 0);
      setQ(b(`foot${S}`), leg.foot);
    }
    this.poseArm(1, p.shoulderR, p.elbowR, wristQuat(1, p.wristR), p.spin);
    this.poseArm(-1, p.shoulderL, p.elbowL, wristQuat(-1, p.wristL), 0);
    this.takeHold(g.grip, p.slide, p.spin);
  }

  private poseArm(side: 1 | -1, shoulder: Vec3, elbow: number, wrist: Quat, spin: number): void {
    const S = side > 0 ? 'R' : 'L';
    setQ(this.bone(`arm${S}`), shoulderQuat(side, shoulder));
    this.bone(`fore${S}`).rotation.set(elbow, 0, 0);
    setQ(this.bone(`hand${S}`), wrist);
    this.bone(`grip${S}`).rotation.set(spin * Math.PI * 2, 0, 0);
  }

  /** The off hand goes to the weapon's own off-hand socket, slid along the shaft as the track has it. */
  private takeHold(grip: number, slide: number, spin: number): void {
    const off = this.gear?.sockets.get('offhand');
    const away = Math.abs(spin - Math.round(spin)) > 0.06;
    this.bone('fingersL').visible = this.gear?.def.weaponClass === 'jian';
    if (!off || grip <= 0.001 || away) { this.held = null; return; }
    const waist = this.bone('waist'), arm = this.bone('armL'), fore = this.bone('foreL'), hand = this.bone('handL');
    this.root.updateWorldMatrix(true, true);
    const at = off.localToWorld(this.v.set(0, slide, 0));
    waist.worldToLocal(at);
    const r = reach([at.x + RIG.shoulderX, at.y - RIG.shoulderY, at.z], -1, { pole: this.hintL(), near: this.held });
    this.held = r;
    const s = shoulderQuat(-1, r.shoulder);
    arm.quaternion.slerp(this.q.set(s[0], s[1], s[2], s[3]), grip);
    fore.rotation.x += (r.elbow - fore.rotation.x) * grip;
    // The fist closes round the shaft: as the weapon lies, seen from this forearm.
    waist.updateWorldMatrix(false, true);
    const lies = this.handR.grip.getWorldQuaternion(new THREE.Quaternion());
    hand.quaternion.slerp(fore.getWorldQuaternion(this.q).invert().multiply(lies), grip);
  }

  /** The elbow the track chose, as a direction for the solver. */
  private hintL(): Vec3 {
    const e = this.v2.set(0, -1, 0).applyQuaternion(this.bone('armL').quaternion);
    return [e.x, e.y, e.z];
  }
  private readonly v2 = new THREE.Vector3();

  /** Let the cloth and tassels catch up. Call after posing. `dt` 0 changes nothing but where they hang from. */
  settle(dt: number, time = 0): void {
    this.root.updateWorldMatrix(true, true);
    this.cloth.update(dt);
    this.gear?.update(time);
  }

  /** The entity pack's own clips (idle, walk), knees and all. */
  applyPose(t: number, state: PoseInput = 'idle'): void {
    for (const id of ['tumble', 'pelvis', 'footL', 'footR', 'handL', 'handR']) this.bone(id).quaternion.identity();
    this.bone('lift').rotation.set(0, 0, 0);
    this.entity.mods.aimR = this.gear?.def.aim;
    const frame = applyPose(this.entity, t, state);
    for (const w of this.worn.values()) for (const i of w) i.pose(frame);
    this.playing = null;
    this.held = null;
  }

  /** The two ends of the blade in world space (what `TipTrail` reads). False: nothing in that hand. */
  blade(hand: 'R' | 'L', base: THREE.Vector3, tip: THREE.Vector3): boolean {
    const p = hand === 'L' ? 'L:' : '', b = this.gear?.sockets.get(`${p}base`), t = this.gear?.sockets.get(`${p}tip`);
    if (!b || !t) return false;
    b.getWorldPosition(base);
    t.getWorldPosition(tip);
    return true;
  }
}

// ============================================================================ sleeves

/** Cells of a sleeve bone above (or below) the elbow; the row the joint crosses belongs to both. */
function cutSleeve(b: BoneDef, upper: boolean): BoneDef {
  const row = (-ELBOW / (b.scale?.[1] ?? 1)) * 16 - (b.shift?.[1] ?? 0), cut = Math.floor(row);
  return {
    ...b, id: `${b.id}:${upper ? 'upper' : 'fore'}`, at: upper ? b.at : [b.at[0], b.at[1] + ELBOW, b.at[2]],
    sculpt: (s) => {
      b.sculpt!(s);
      const { min, max } = s.bounds();
      if (upper) s.erase(min[0], max[0], min[1], cut - 1, min[2], max[2]);
      else s.erase(min[0], max[0], cut + 1, max[1], min[2], max[2]);
    },
  };
}
const isSleeve = (socket: string): boolean => socket === 'armL' || socket === 'armR';
const filled = (b: BoneDef): boolean => (sculptBone(b)?.filled ?? 0) > 0;
const halves = new Map<string, { upper: WearableDef; lower: WearableDef | null }>();
function split(def: WearableDef): { upper: WearableDef; lower: WearableDef | null } {
  let h = halves.get(def.id);
  if (!h) {
    const cut = (upper: boolean): WearableDef['pieces'] => def.pieces.filter((p) => isSleeve(p.socket))
      .map((p) => ({ socket: p.socket, bones: p.bones.map((b) => cutSleeve(b, upper)).filter(filled) })).filter((p) => p.bones.length > 0);
    const lower = cut(false);
    h = {
      upper: { ...def, pieces: [...def.pieces.filter((p) => !isSleeve(p.socket)), ...cut(true)] },
      lower: lower.length > 0 ? { ...def, pieces: lower } : null,
    };
    halves.set(def.id, h);
  }
  return h;
}
const upperHalf = (def: WearableDef): WearableDef => split(def).upper;
const lowerHalf = (def: WearableDef): WearableDef | null => split(def).lower;
