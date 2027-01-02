/**
 * The life clips on screen: a townsperson posed from a clip, what they hold, the furniture they use,
 * and the sparks, shavings, tea and flames that go with it. Everything follows from the clip's own
 * time, so it can be scrubbed, skipped and run backwards.
 */
import * as THREE from 'three';
import { shoulderQuat } from '../../combat/anim/reach';
import { wristQuat } from '../../combat/anim/fk';
import { qMul, qX, qY, type Quat, type Vec3 } from '../../combat/anim/math';
import { EntityRig, boneGeometry, type BoneDef, type EntityDef } from '../entities';
import { createEntityMaterial } from '../entities/material';
import * as P from '../entities/palette';
import { hash, type Tone } from '../entities/schema';
import { ACCESSORY_ENTITIES, EMBER, SET_ENTITIES, WICKS } from './accessories';
import { PELVIS_Y, getFolk } from './body';
import { headQuat, propPlace, propPoint, restLife, sampleLife, type Chip, type CueAt, type LifeClip, type Sample } from './clip';
import { lifeClip } from './clips';
import { solveLeg } from './legs';
import { restPose } from '../../combat/anim/pose';

const setQ = (o: THREE.Object3D, q: Quat): void => { o.quaternion.set(q[0], q[1], q[2], q[3]); };

// ============================================================================ chips

const cube = (id: string, k: Vec3, tone: Tone): BoneDef => ({ id, at: [0, 0, 0], odd: 'xyz', scale: k, sculpt: (s) => { s.set(0, 0, 0, tone); } });
interface Flight {
  bone: BoneDef;
  /** Seconds it lives, how fast it leaves, how hard it falls, and how much of that goes upward. */
  life: number;
  speed: number;
  fall: number;
  up: number;
  drag: number;
  grow: number;
}
export const CHIPS: Readonly<Record<Chip, Flight>> = {
  spark: { bone: cube('spark', [0.36, 0.36, 0.36], EMBER), life: 0.42, speed: 2.5, fall: 6, up: 0.9, drag: 2, grow: -0.7 },
  dust: { bone: cube('dust', [0.75, 0.75, 0.75], 0xcdbb98), life: 0.6, speed: 0.95, fall: 0.3, up: 0.35, drag: 3, grow: -0.6 },
  shaving: { bone: { id: 'shaving', at: [0, 0, 0], odd: 'xyz', scale: [0.5, 0.5, 0.5], sculpt: (s) => { s.box(-1, 1, 0, 0, -1, -1, P.END_GRAIN).box(1, 1, 0, 0, 0, 1, P.END_GRAIN).box(0, 0, 0, 0, 1, 1, P.PLANK); } }, life: 0.75, speed: 1.5, fall: 4.2, up: 1.1, drag: 1.5, grow: 0 },
  smoke: { bone: cube('smoke', [0.5, 0.5, 0.5], 0xd9dbe0), life: 1, speed: 0.35, fall: -0.5, up: 0.6, drag: 1, grow: -0.5 },
  drop: { bone: cube('drop', [0.3, 0.3, 0.3], 0xd9b070), life: 0.5, speed: 1.3, fall: 7, up: 1.3, drag: 0.5, grow: 0 },
};
const STREAM: BoneDef = { id: 'stream', at: [0, 0, 0], odd: 'xz', scale: [0.34, 1, 0.34], sculpt: (s) => { s.box(0, 0, -16, -1, 0, 0, 0xc98a3c); } };

/** Where chip `i` of a burst is `age` seconds after it, from where it began. */
export function chipAt(kind: Chip, i: number, n: number, age: number, out: THREE.Vector3): THREE.Vector3 {
  const f = CHIPS[kind], a = (i / n) * Math.PI * 2 + hash(i, n, 3) * 0.9, v = f.speed * (0.55 + 0.6 * hash(i, n, 7));
  const d = f.drag > 0 ? (1 - Math.exp(-f.drag * age)) / f.drag : age;
  return out.set(Math.cos(a) * v * d, v * f.up * (0.6 + 0.6 * hash(i, n, 11)) * d - 0.5 * f.fall * age * age, Math.sin(a) * v * d);
}

// ============================================================================ the figure

export interface LifeOptions {
  material?: THREE.Material;
  /** A townsperson by id; otherwise whoever the clip was written for. */
  look?: string;
  /** Leave the furniture out: the place has its own. */
  bare?: boolean;
  /** Point lights on flames. */
  lights?: boolean;
}

export class LifeRig {
  /** The spot: feet on y = 0, facing -Z. Yours to place. */
  readonly root = new THREE.Group();
  readonly figure: EntityRig;
  readonly clip: LifeClip;
  readonly props: readonly EntityRig[];
  readonly sets: readonly EntityRig[];
  readonly sample: Sample;
  private readonly chips: { cue: CueAt; meshes: THREE.Mesh[] }[] = [];
  private readonly stream: THREE.Mesh | null = null;
  private readonly lamps: THREE.PointLight[] = [];
  private readonly v = new THREE.Vector3();

  constructor(clip: LifeClip | string, options: LifeOptions = {}) {
    this.clip = typeof clip === 'string' ? lifeClip(clip) : clip;
    const material = options.material ?? createEntityMaterial(), make = (d: EntityDef | undefined): EntityRig => new EntityRig(d!, { material });
    this.figure = make(getFolk(options.look ?? this.clip.look));
    this.props = this.clip.props.map((p) => make(ACCESSORY_ENTITIES.get(p.acc)));
    this.sets = options.bare ? [] : this.clip.sets.map((s) => {
      const r = make(SET_ENTITIES.get(s.id));
      r.root.position.set(...s.at);
      r.root.rotation.y = s.yaw ?? 0;
      return r;
    });
    this.root.name = `life:${this.clip.id}`;
    this.root.add(this.figure.root, ...this.props.map((p) => p.root), ...this.sets.map((s) => s.root));
    for (const cue of this.clip.cues) {
      if (!cue.burst || !cue.at) continue;
      const geo = boneGeometry(CHIPS[cue.burst.kind].bone)!, meshes = Array.from({ length: cue.burst.n }, () => new THREE.Mesh(geo, material));
      for (const m of meshes) { m.visible = false; this.root.add(m); }
      this.chips.push({ cue, meshes });
    }
    if (this.clip.cues.some((c) => c.cue === 'pour')) { this.stream = new THREE.Mesh(boneGeometry(STREAM)!, material); this.root.add(this.stream); }
    if (options.lights) for (const r of this.sets) if (r.def.id === 'brass_candle_stand') for (const w of WICKS) {
      const l = new THREE.PointLight(0xffb066, 0, 5, 1.6);
      l.position.set(w[0], w[1] + 0.16, w[2]);
      r.root.add(l);
      this.lamps.push(l);
    }
    this.sample = { clip: this.clip, t: 0, pose: restPose(), life: restLife() };
    this.pose(0);
  }

  get triangles(): number {
    return this.figure.triangles;
  }

  /** Put everything where it is `t` seconds into the clip. */
  pose(t: number): void {
    const s = sampleLife(this.clip, t, this.sample), { pose: p, life: l } = s, b = (id: string): THREE.Object3D => this.figure.bones.get(id)!;
    const turn = qMul(qX(-p.leanFwd), qY(p.hipYaw)), at: Vec3 = [l.go[0], PELVIS_Y + p.lift - p.crouch, l.go[1]];
    b('pelvis').position.set(...at);
    setQ(b('pelvis'), turn);
    b('waist').rotation.set(-p.waistPitch, p.waistYaw, p.waistRoll, 'YXZ');
    setQ(b('head'), headQuat(p, l));
    for (const [side, S, foot] of [[-1, 'L', l.footL], [1, 'R', l.footR]] as const) {
      const leg = solveLeg(side, turn, at, foot);
      setQ(b(`leg${S}`), leg.thigh);
      b(`shin${S}`).rotation.set(-leg.knee, 0, 0);
      setQ(b(`foot${S}`), leg.foot);
      const arm = side > 0 ? p.shoulderR : p.shoulderL, flat = (side > 0 ? l.flatR : l.flatL) > 0.5;
      setQ(b(`arm${S}`), shoulderQuat(side, arm));
      b(`fore${S}`).rotation.set(side > 0 ? p.elbowR : p.elbowL, 0, 0);
      setQ(b(`hand${S}`), wristQuat(side, side > 0 ? p.wristR : p.wristL));
      b(`fist${S}`).visible = !flat;
      b(`palm${S}`).visible = flat;
    }
    b('lids').visible = l.eyes > 0.5 || blink(t);
    b('mouth').visible = l.mouth > 0.4;
    this.props.forEach((r, i) => { const q = propPlace(s, i); r.root.position.set(...q.at); setQ(r.root, q.q); });
    this.dress(s);
    for (const { cue, meshes } of this.chips) this.burst(cue, meshes, s.t - cue.t);
  }

  /** What the things in hand are doing. */
  private dress(s: Sample): void {
    const since = (cue: string): number[] => s.clip.cues.filter((c) => c.cue === cue && c.t <= s.t).map((c) => s.t - c.t);
    const { fx } = s.life;
    this.props.forEach((r, i) => {
      const b = (id: string): THREE.Object3D => r.bones.get(id)!;
      if (r.def.id === 'chopsticks') b('morsel').visible = fx > 0.5;
      if (r.def.id === 'candle_taper') { b('flame').visible = since('blow_out').length === 0; this.upright(b('flame'), r.root, flicker(s.t, 9)); }
      if (r.def.id === 'ledger') for (let n = 0; n < 3; n++) { const k = Math.min(1, fx - n); b(`line${n}`).visible = k > 0.04; b(`line${n}`).scale.z = Math.max(0.04, k); }
      if (r.def.id === 'teapot' && this.stream) {
        const from = propPoint(s, i, 'spout'), drop = from[1] - 0.86;
        this.stream.visible = fx > 0.1;
        this.stream.position.set(from[0], from[1], from[2]);
        this.stream.scale.set(fx, drop, fx);
      }
    });
    for (const r of this.sets) if (r.def.id === 'brass_candle_stand') {
      const lit = since('light');
      WICKS.forEach((_, i) => {
        const f = r.bones.get(`flame${i}`)!, age = lit[i];
        f.visible = age !== undefined;
        // (It catches: a leap, then it burns steady.)
        if (age !== undefined) { const k = age < 0.3 ? 0.5 + 1.9 * Math.sin((age / 0.3) * Math.PI * 0.75) ** 2 * 0.7 : 1; f.scale.set(1, k * flicker(s.t, i), 1); }
        if (this.lamps[i]) this.lamps[i].intensity = age !== undefined ? 1.5 * flicker(s.t, i) : 0;
      });
    }
  }

  /** A flame points up, however its stick is held. */
  private upright(flame: THREE.Object3D, parent: THREE.Object3D, k: number): void {
    flame.quaternion.copy(parent.quaternion).invert();
    flame.scale.set(1, k, 1);
  }

  private burst(cue: CueAt, meshes: readonly THREE.Mesh[], age: number): void {
    const { kind, n } = cue.burst!, f = CHIPS[kind];
    meshes.forEach((m, i) => {
      const life = f.life * (0.7 + 0.3 * hash(i, n, 5));
      m.visible = age >= 0 && age < life;
      if (!m.visible) return;
      chipAt(kind, i, n, age, this.v);
      m.position.set(cue.at![0] + this.v.x, Math.max(0.015, cue.at![1] + this.v.y), cue.at![2] + this.v.z);
      m.rotation.set(age * 9 * (hash(i, n, 1) - 0.5), age * 11 * (hash(i, n, 2) - 0.5), 0);
      m.scale.setScalar(Math.max(0.05, 1 + (f.grow * age) / life));
    });
  }
}

const flicker = (t: number, seed: number): number => 1 + 0.1 * Math.sin(t * 11 + seed * 2.1) + 0.07 * Math.sin(t * 17.3 + seed);
/** A tenth of a second every couple, for figures that have nothing else to do with their eyes. */
const blink = (t: number): boolean => (t + 0.7) % 2.3 < 0.09;
