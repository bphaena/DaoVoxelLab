/**
 * Poses as pure functions of time. No state, no three.js.
 *
 * A pose turns, shifts and stretches bones away from their rest transform. Limbs can also be solved
 * backwards from where a hand or foot has to be, so planted feet stay planted and a second hand
 * stays on the shaft whatever the trunk does.
 */
import { TAU, add, clamp01, dot, ease, len, lerp, mix3, qBetween, qEuler, qInverse, qMix, qMul, qTurn, solveLimb, sub, unit, type Q4, type V3 } from './maths';
import { defaultState, type BossBone, type BossDef } from './schema';

export type ApeState = 'idle' | 'knuckle_sprint' | 'acrobatic_leap' | 'slam_windup' | 'flurry_strike' | 'stagger';
export type PriestState = 'hover_idle' | 'cast_windup' | 'eclipse_beam' | 'summon_runes' | 'blink_recoil' | 'stagger';
export type WarlordState = 'idle' | 'march' | 'halberd_sweep' | 'overhead_cleave' | 'shield_brace' | 'stagger';
export type BossState = ApeState | PriestState | WarlordState;

export interface BossPose {
  state: BossState;
  /** World units per second and units travelled, for gaits; distance defaults to speed * t. */
  speed?: number;
  distance?: number;
  /** Offsets the clock so two of a kind do not move in unison. Leave it out of timed attacks. */
  seed?: number;
}
export interface BossPoseState extends BossPose {
  /** Cross-fade: the pose being left (with its own clock `t`) and how far along the change is, 0..1. */
  from?: BossPose & { t?: number };
  blend?: number;
}
export type BossPoseInput = BossState | BossPoseState;

export interface Limb {
  upper: string;
  lower: string;
  /** Lengths of both parts, world units. */
  a: number;
  b: number;
  /** 1 = knee, -1 = elbow. */
  bend: 1 | -1;
}

/** One pose of one boss. Bones are addressed by id; pairs by the id without its R / L ending. */
export class PoseBuffer {
  /** Orientation in the parent's space, x y z w per bone. Complete once `finish` has run. */
  readonly quats: Float64Array;
  /** Shift from the rest position per bone. */
  readonly moves: Float64Array;
  /** Stretch along x, y, z per bone. */
  readonly scales: Float64Array;
  /** Strength of the pulsing bones' light: 1 = as painted. */
  glow = 1;
  private readonly angles: Float64Array;
  private readonly solved: Uint8Array;
  private readonly index: ReadonlyMap<string, number>;
  private readonly parents: readonly number[];

  constructor(private readonly bones: readonly BossBone[]) {
    const n = bones.length;
    this.quats = new Float64Array(n * 4);
    this.moves = new Float64Array(n * 3);
    this.scales = new Float64Array(n * 3).fill(1);
    this.angles = new Float64Array(n * 3);
    this.solved = new Uint8Array(n);
    this.index = new Map(bones.map((b, i) => [b.id, i]));
    this.parents = bones.map((b) => (b.parent === undefined ? -1 : this.at(b.parent)));
  }

  private at(id: string): number {
    const i = this.index.get(id);
    if (i === undefined) throw new Error(`no bone '${id}'`);
    return i;
  }

  /** Back to the rest pose plus each bone's own secondary motion at time `t`. */
  reset(t: number): void {
    this.angles.fill(0);
    this.moves.fill(0);
    this.scales.fill(1);
    this.solved.fill(0);
    this.glow = 1;
    this.bones.forEach(({ motion: m }, i) => {
      if (!m) return;
      const wave = Math.sin(TAU * (m.freq ?? 0.3) * t + (m.phase ?? 0));
      for (let k = 0; k < 3; k++) this.angles[i * 3 + k] = (m.sway?.[k] ?? 0) * wave + (((m.spin?.[k] ?? 0) * t) % TAU);
      this.moves[i * 3 + 1] = (m.bob ?? 0) * wave;
    });
  }

  turn(id: string, x: number, y = 0, z = 0): void {
    const o = this.at(id) * 3;
    this.angles[o] += x; this.angles[o + 1] += y; this.angles[o + 2] += z;
  }
  /** Turn the right-hand bone, and its left twin in mirror image. */
  turnPair(id: string, x: number, y = 0, z = 0): void {
    this.turn(`${id}R`, x, y, z);
    this.turn(`${id}L`, x, -y, -z);
  }
  shift(id: string, x: number, y: number, z: number): void {
    const o = this.at(id) * 3;
    this.moves[o] += x; this.moves[o + 1] += y; this.moves[o + 2] += z;
  }
  stretch(id: string, x: number, y = x, z = x): void {
    const o = this.at(id) * 3;
    this.scales[o] *= x; this.scales[o + 1] *= y; this.scales[o + 2] *= z;
  }

  // -------------------------------------------------------------------- solving

  private local(i: number): Q4 {
    if (this.solved[i]) return [this.quats[i * 4], this.quats[i * 4 + 1], this.quats[i * 4 + 2], this.quats[i * 4 + 3]];
    const r = this.bones[i].rest, o = i * 3;
    return qEuler((r?.[0] ?? 0) + this.angles[o], (r?.[1] ?? 0) + this.angles[o + 1], (r?.[2] ?? 0) + this.angles[o + 2]);
  }
  /** Where a bone is right now, in the model's space. Stretched parents are not accounted for. */
  private world(i: number): { p: V3; q: Q4 } {
    if (i < 0) return { p: [0, 0, 0], q: [0, 0, 0, 1] };
    const up = this.world(this.parents[i]), { at } = this.bones[i], o = i * 3;
    return { p: add(up.p, qTurn(up.q, [at[0] + this.moves[o], at[1] + this.moves[o + 1], at[2] + this.moves[o + 2]])), q: qMul(up.q, this.local(i)) };
  }
  /** A point of a bone, in the model's space. */
  point(id: string, v: readonly number[] = [0, 0, 0]): V3 {
    const w = this.world(this.at(id));
    return add(w.p, qTurn(w.q, v));
  }
  /** A direction of a bone, in the model's space. */
  dir(id: string, v: readonly number[]): V3 {
    return qTurn(this.world(this.at(id)).q, v);
  }
  /** Put a bone's pivot on a point of the model's space (k < 1: only part of the way). */
  place(id: string, point: readonly number[], k = 1): void {
    if (k <= 0) return;
    const i = this.at(id), up = this.world(this.parents[i]), v = qTurn(qInverse(up.q), sub(point, up.p)), { at } = this.bones[i];
    for (let c = 0; c < 3; c++) this.moves[i * 3 + c] = lerp(this.moves[i * 3 + c], v[c] - at[c], k);
  }
  /** Give a bone an orientation in the model's space, whatever its parents do (k < 1: only part of the way). */
  orient(id: string, q: readonly number[], k = 1): void {
    if (k <= 0) return;
    const i = this.at(id), want = qMul(qInverse(this.world(this.parents[i]).q), q);
    this.quats.set(k < 1 ? qMix(this.local(i), want, k) : want, i * 4);
    this.solved[i] = 1;
  }
  /** Let a bone hang plumb: cloth, tassels, chains. */
  hang(id: string, k = 1): void {
    const { q } = this.world(this.at(id));
    this.orient(id, qMul(qBetween(qTurn(q, [0, 1, 0]), [0, 1, 0]), q), k);
  }
  /** Bend a limb so its end reaches `target`, the joint pointing towards `pole` (both in the model's space). */
  reach(limb: Limb, target: readonly number[], pole: readonly number[]): void {
    const i = this.at(limb.upper), { upper, lower } = solveLimb(this.world(i).p, target, pole, limb.a, limb.b, limb.bend);
    this.orient(limb.upper, upper);
    this.orient(limb.lower, lower);
  }

  /** Settle every bone that was only turned. */
  finish(): void {
    for (let i = 0; i < this.bones.length; i++) if (!this.solved[i]) this.quats.set(this.local(i), i * 4);
  }

  /** Fade from `other` (k = 0) to this pose (k = 1). Both must be finished. */
  mix(other: PoseBuffer, k: number): void {
    for (let i = 0; i < this.bones.length; i++) this.quats.set(qMix(other.quats.subarray(i * 4, i * 4 + 4) as unknown as number[], this.quats.subarray(i * 4, i * 4 + 4) as unknown as number[], k), i * 4);
    for (let i = 0; i < this.moves.length; i++) {
      this.moves[i] = lerp(other.moves[i], this.moves[i], k);
      this.scales[i] = lerp(other.scales[i], this.scales[i], k);
    }
    this.glow = lerp(other.glow, this.glow, k);
  }
}

// ============================================================================ two arms, two legs

/** How a figure's limbs are put together. Bones are named armR, foreR, handR, legR, shinR, footR and their L twins. */
export interface Frame {
  arm: number;
  fore: number;
  /** From the wrist to the middle of the fist, where a shaft runs through it. */
  grip: number;
  thigh?: number;
  shin?: number;
  /** Ankle height over the sole. */
  ankle?: number;
  /** Where the right elbow sticks out to when the arm reaches forward, in the chest's space. */
  elbow: V3;
}

/** Reaching this way (right arm, in the chest's space) the elbow points exactly where `Frame.elbow` says. */
const REACHING: V3 = unit([0.1, -0.45, -0.9]);

/**
 * Put the middle of a fist on a point of the model's space. The elbow swings round with the arm, so
 * it never flips, except for a hand passing straight behind the head. `flat` = 1 plants the knuckles.
 */
export function handTo(p: PoseBuffer, f: Frame, side: 'R' | 'L', target: readonly number[], elbow: readonly number[] = f.elbow, flat = 0): void {
  const s = side === 'R' ? 1 : -1, at: V3 = [target[0], target[1] + f.grip * flat, target[2]], away = sub(at, p.point(`arm${side}`));
  const inChest = (v: V3): V3 => [dot(v, p.dir('chest', [s, 0, 0])), dot(v, p.dir('chest', [0, 1, 0])), dot(v, p.dir('chest', [0, 0, 1]))];
  const pole = qTurn(qBetween(REACHING, unit(inChest(away), REACHING)), elbow);
  p.reach({ upper: `arm${side}`, lower: `fore${side}`, a: f.arm, b: f.fore + f.grip * (1 - flat), bend: -1 }, at, p.dir('chest', [pole[0] * s, pole[1], pole[2]]));
  p.hang(`hand${side}`, flat);
}

/**
 * Put a sole on `at` = x, y, z, and optionally the foot's pitch and outward turn. Knees point where
 * the hips face, and spread as he squats; `curl` = 1 lets them follow the hips head over heels.
 */
export function footTo(p: PoseBuffer, f: Frame, side: 'R' | 'L', at: readonly number[], curl = 0): void {
  const s = side === 'R' ? 1 : -1, [x, y, z, pitch = 0, out = 0.2] = at, heel: V3 = [x, y + f.ankle!, z], hip = p.point(`leg${side}`);
  const facing = p.dir('body', [0, 0, -1]), ahead = mix3([facing[0], 0, facing[2]], p.dir('body', [0, 0.7, -0.7]), curl);
  const squat = clamp01(1 - len(sub(heel, hip)) / (f.thigh! + f.shin!)) * (1 - curl);
  p.reach({ upper: `leg${side}`, lower: `shin${side}`, a: f.thigh!, b: f.shin!, bend: 1 }, heel, add(ahead, [s * (0.25 + 1.5 * squat), 0, 0]));
  p.orient(`foot${side}`, qMul(qEuler(0, -out * s, 0), qEuler(pitch, 0, 0)));
}

/**
 * Where a foot (or a hand that walks) is in its stride: on the floor for the first `duty` of the
 * cycle, gliding back exactly as fast as the body moves on, then swinging forward again.
 */
export function stride(distance: number, cycle: number, offset: number, duty: number, lift: number): { z: number; y: number; down: boolean; swing: number } {
  const u = (((distance / cycle + offset) % 1) + 1) % 1, half = (duty * cycle) / 2;
  if (u < duty) return { z: -half + u * cycle, y: 0, down: true, swing: 0 };
  const k = (u - duty) / (1 - duty);
  // Leaves and lands with the floor's speed, so the change is smooth.
  const m = cycle * (1 - duty), k2 = k * k, k3 = k2 * k;
  return { z: (2 * k3 - 3 * k2 + 1) * half + (k3 - 2 * k2 + k) * m * 0.6 + (3 * k2 - 2 * k3) * -half + (k3 - k2) * m * 0.6, y: lift * Math.sin(Math.PI * k) ** 1.5, down: false, swing: k };
}

// ============================================================================ evaluation

function write(def: BossDef, t: number, pose: BossPose, look: string, out: PoseBuffer): void {
  if (!Object.hasOwn(def.states, pose.state)) throw new Error(`'${def.id}' has no state '${pose.state}' (it has ${Object.keys(def.states).join(', ')})`);
  const clock = t + (pose.seed ?? 0) * 7.31;
  out.reset(clock);
  def.animate(out, { t: clock, state: pose.state, look, distance: pose.distance ?? (pose.speed ?? def.gait.speed) * t });
  out.finish();
}

/** Fills `out` with the figure at time `t`. `scratch` is only used while blending. */
export function evaluate(def: BossDef, t: number, input: BossPoseInput | undefined, look: string, out: PoseBuffer, scratch: () => PoseBuffer = () => new PoseBuffer(def.bones)): void {
  const pose: BossPoseState = input === undefined ? { state: defaultState(def) as BossState } : typeof input === 'string' ? { state: input } : input;
  write(def, t, pose, look, out);
  const k = ease(clamp01(pose.blend ?? 1));
  if (pose.from && k < 1) {
    const old = scratch();
    write(def, pose.from.t ?? t, pose.from, look, old);
    out.mix(old, k);
  }
}
