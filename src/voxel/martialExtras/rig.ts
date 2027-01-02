/**
 * three.js side: relics that float, and the driver that plays a clip on the game's own avatar,
 * lending it knees, an open hand and somewhere to put the sword away.
 */
import * as THREE from 'three';
import { samplePose, restPose } from '../../combat/anim';
import type { Quat, Vec3 } from '../../combat/anim';
import type { PlayerAvatar } from '../../player/PlayerAvatar';
import { EntityRig, WornItem, applyPose, getWearable, socketsFromHinges, type EntityOptions, type WearableDef } from '../entities';
import { clipClock, clipLength, groundAt, groundFrame, standGround, type Clip } from './clip';
import { HIP_X, SHIN, THIGH, ANKLE, solveLeg } from './legs';
import { RELICS } from './relics';
import type { RelicDef, RelicId } from './schema';
import { RIG } from '../../combat/anim/pose';

// ============================================================================ relics

/** A floating relic. Put `root` on the spot it hovers over; `update` does the rest. */
export class RelicRig extends EntityRig {
  constructor(readonly relic: RelicDef, options: EntityOptions = {}) {
    super(relic, options);
    this.update(0);
  }

  /** Hover, turn, flap and sway at `time` seconds (absolute). */
  update(time: number): void {
    applyPose(this, time);
  }
}
export const buildRelic = (id: RelicId, options?: EntityOptions): RelicRig => new RelicRig(RELICS[id], options);

// ============================================================================ the scabbard

/** The wardrobe's back scabbard with no sword in it. */
function emptied(): WearableDef {
  const def = getWearable('sword_scabbard');
  return {
    ...def, id: 'sword_scabbard_empty',
    pieces: def.pieces.map((p) => ({
      ...p,
      bones: p.bones.filter((b) => b.id !== 'tassel').map((b) => (b.id !== 'scabbard' ? b : { ...b, sculpt: (s) => { b.sculpt!(s); s.erase(-4, 4, 9, 17, 0, 1); } })),
    })),
  };
}
let empty: WearableDef | null = null;
/** Where the fist leaves the hilt when the blade is home, up the scabbard from its middle. */
const HILT_Y = 0.78;

// ============================================================================ the figure

const setQ = (o: THREE.Object3D, q: Quat): void => { o.quaternion.set(q[0], q[1], q[2], q[3]); };
const arrQ = (q: THREE.Quaternion): Quat => [q.x, q.y, q.z, q.w];

interface Leg {
  side: 1 | -1;
  hip: THREE.Object3D;
  shin: THREE.Group;
  foot: THREE.Group;
}

/**
 * Plays clips on a `PlayerAvatar` through its public seams (`hold`, `hinges`). Every frame:
 * `advance(dt)`, the avatar's own `update`, then `settle()`.
 */
export class MartialFigure {
  playing: Clip | null = null;
  /** Seconds since the clip began, the stop included. */
  seconds = 0;
  rounds = 1;
  private t = 0;
  private shiver = 0;
  private readonly legs: Leg[];
  private readonly added: THREE.Object3D[] = [];
  private readonly hidden: THREE.Object3D[] = [];
  private readonly tails: THREE.Object3D[];
  private readonly palm: THREE.Mesh;
  /** The scabbard on the back, and the place in it that takes what the right hand held. */
  readonly scabbard: WornItem | null = null;
  private readonly mouth = new THREE.Object3D();
  private readonly pose = restPose();
  private readonly ground = standGround();
  private readonly m = new THREE.Matrix4();
  private readonly m2 = new THREE.Matrix4();
  private readonly scale = new THREE.Vector3();

  constructor(readonly avatar: PlayerAvatar, options: { material?: THREE.Material; scabbard?: boolean } = {}) {
    const h = avatar.hinges, skirt = h.lift.children.find((o) => (o as THREE.Mesh).geometry instanceof THREE.CylinderGeometry || ((o as THREE.Mesh).isMesh && o.children.length > 0)) as THREE.Mesh;
    const robe = skirt.material as THREE.Material, hem = (skirt.children[0] as THREE.Mesh).material as THREE.Material;
    const box = (parent: THREE.Object3D, mat: THREE.Material, w: number, hh: number, d: number, x: number, y: number, z: number): THREE.Mesh => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      parent.add(mesh);
      this.added.push(mesh);
      return mesh;
    };
    const hide = (o: THREE.Object3D): void => { o.visible = false; this.hidden.push(o); };
    this.legs = ([[h.legL, -1], [h.legR, 1]] as const).map(([hip, side]) => {
      const [trouser, boot] = hip.children.map((o) => (o as THREE.Mesh).material as THREE.Material);
      for (const o of [...hip.children]) hide(o);
      const shin = new THREE.Group(), foot = new THREE.Group();
      shin.position.y = -THIGH;
      foot.position.y = -SHIN;
      hip.add(shin);
      shin.add(foot);
      this.added.push(shin);
      box(hip, trouser, 0.17, THIGH + 0.06, 0.19, 0, -THIGH / 2, 0);
      box(shin, trouser, 0.155, SHIN, 0.17, 0, -SHIN / 2, 0);
      box(shin, boot, 0.175, 0.17, 0.195, 0, -SHIN + 0.05, 0);
      box(foot, boot, 0.18, ANKLE + 0.02, 0.28, 0, -ANKLE / 2, -0.035);
      // The robe is split to the hip: each half goes with its thigh.
      box(hip, robe, 0.245, 0.36, 0.275, side * 0.012, -0.17, 0);
      box(hip, hem, 0.252, 0.045, 0.282, side * 0.012, -0.36, 0);
      return { side, hip, shin, foot };
    });
    hide(skirt);
    this.tails = h.lift.children.filter((o) => o !== h.legL && o !== h.legR && o !== h.waist && !(o as THREE.Mesh).isMesh && o.position.z > 0.1);
    box(h.lift, robe, 0.47, 0.16, 0.285, 0, RIG.hipY + 0.04, 0);
    const skin = (avatar.gripL.parent!.parent!.children.at(-2) as THREE.Mesh);
    this.palm = box(avatar.gripL, (skin.isMesh ? skin.material : robe) as THREE.Material, 0.035, 0.11, 0.16, 0.05, 0, -0.07);
    this.palm.visible = false;
    if (options.scabbard) {
      const sockets = socketsFromHinges(h);
      this.added.push(...Object.values(sockets).filter((o) => o.name.startsWith('socket:')));
      this.scabbard = new WornItem((empty ??= emptied()), sockets, options.material);
      // (A grip points along -Z: here that is down the scabbard, the blade's flat to the back.)
      this.mouth.position.set(0, HILT_Y, 0.06);
      this.mouth.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
      this.scabbard.nodes.find((n) => n.name === 'scabbard')!.add(this.mouth);
    }
  }

  play(clip: Clip, rounds = 1): void {
    this.playing = clip;
    this.rounds = rounds;
    this.seconds = 0;
    this.advance(0);
  }

  /** Move on by `dt` seconds. False once the clip is over, and the body has been let go. */
  advance(dt: number): boolean {
    const c = this.playing;
    if (!c) return false;
    this.seconds += dt;
    if (this.seconds >= clipLength(c, this.rounds)) { this.stop(); return false; }
    const { t, frozen } = clipClock(c, this.seconds, this.rounds);
    this.stand(c, t, frozen ? 0.011 * Math.sin(this.seconds * 190) : 0);
    return true;
  }

  /** Stand in `clip` at `t` (0..1). */
  stand(clip: Clip, t: number, shiver = 0): void {
    this.playing = clip;
    this.t = t;
    this.shiver = shiver;
    this.avatar.hold(clip.move, t);
  }

  stop(): void {
    this.avatar.hold(null);
    this.playing = null;
    this.shiver = 0;
  }

  /** Lay the clip's ground track under the body. Call after the avatar's own `update`. */
  settle(time = 0): void {
    const h = this.avatar.hinges, body = h.lift, stance = body.parent!, lean = stance.parent!, lift = lean.parent!, c = this.playing;
    for (const o of this.hidden) o.visible = false;
    const g = c ? groundAt(c, this.t, this.ground) : STANDING, p = c ? samplePose(c.move, this.t, this.pose) : null;
    // The body hangs under the avatar's lift, lean and stance; the clip's own travel goes outside all three.
    for (const o of [lift, lean, stance]) o.updateMatrix();
    const inner = this.m.multiplyMatrices(lift.matrix, lean.matrix).multiply(stance.matrix), f = groundFrame(g);
    const outer = this.m2.makeRotationFromQuaternion(new THREE.Quaternion(...f.q)).setPosition(f.at[0] + this.shiver, f.at[1], f.at[2]);
    const local = new THREE.Matrix4().copy(inner).invert().multiply(outer).multiply(inner).multiply(new THREE.Matrix4().makeTranslation(0, -RIG.leanY, 0));
    local.decompose(body.position, body.quaternion, this.scale);
    // Legs, when the clip has the body; otherwise the stride's own swing, straight-kneed.
    let seat = 1;
    const pelvis = new THREE.Quaternion().multiplyQuaternions(lean.quaternion, stance.quaternion);
    for (const { side, hip, shin, foot } of this.legs) {
      if (!p) { shin.rotation.set(0, 0, 0); foot.rotation.set(0, 0, 0); continue; }
      const at = new THREE.Vector3(side * HIP_X, RIG.hipY - RIG.leanY, 0).applyMatrix4(inner);
      const leg = solveLeg(side, arrQ(pelvis), at.toArray() as Vec3, side < 0 ? g.footL : g.footR);
      setQ(hip, leg.thigh);
      shin.rotation.set(-leg.knee, 0, 0);
      setQ(foot, leg.foot);
      seat = Math.min(seat, Math.max(0, (leg.knee - 1.3) / 0.7));
    }
    // Sat down, or floating so, the coat tails gather behind instead of standing under it like planks.
    for (const tail of this.tails) {
      if (p && seat > 0) tail.rotation.x = -0.75 * seat + 0.04 * Math.sin(time * 1.6);
      tail.scale.y = p ? 1 - 0.4 * seat : 1;
    }
    if (p) h.head.rotation.x += p.leanFwd * 0.7 + g.look;
    this.palm.visible = !!c?.palm && this.t > c.palm[0] && this.t < c.palm[1];
    if (this.scabbard) {
      this.sheathe(!!c && c.sheathe !== undefined && this.t >= c.sheathe);
      this.scabbard.pose({ time, clip: 'idle', pace: 0, phase: 0, swing: 0, bend: 0, distance: 0, steer: 0, drop: 0 });
    }
    this.avatar.root.updateMatrixWorld(true);
  }

  /** Hand what the right hand holds to the scabbard, or take it back. */
  private sheathe(home: boolean): void {
    const [from, to] = home ? [this.avatar.gripR, this.mouth] : [this.mouth, this.avatar.gripR];
    for (const o of [...from.children]) to.add(o);
  }

  /** Give the avatar its own legs and skirt back. */
  dispose(): void {
    this.stop();
    this.sheathe(false);
    this.scabbard?.remove();
    for (const o of this.added) { o.removeFromParent(); (o as THREE.Mesh).geometry?.dispose(); }
    for (const o of this.hidden) o.visible = true;
    for (const tail of this.tails) tail.scale.y = 1;
    this.avatar.hinges.lift.position.set(0, -RIG.leanY, 0);
    this.avatar.hinges.lift.quaternion.identity();
  }
}
const STANDING = standGround();
