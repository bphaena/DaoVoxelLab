/**
 * Boss poses as pure functions of time. No state, no three.js.
 *
 * Like the entity poses, a pose is a list of offsets added to each bone's rest transform; bosses
 * also stretch bones (folding wings, swelling sacs) and set the strength of their pulsing glow.
 */
import { POSE_STRIDE } from '../entities/pose';
import { defaultState, type BossBone, type BossDef } from './schema';

export type DragonState = 'ground_idle' | 'ground_lunge' | 'air_hover' | 'air_dive' | 'breath';
export type CaterpillarState = 'idle' | 'crawl' | 'rear';
export type CocoonState = 'pulse';
export type ButterflyState = 'air_hover' | 'wing_gust' | 'dive';
export type WaspState = 'buzz' | 'armed';
export type SpiderState = 'idle' | 'walk' | 'lunge';
export type BossState = DragonState | CaterpillarState | CocoonState | ButterflyState | WaspState | SpiderState;
export type CocoonStage = 'intact' | 'cracked' | 'bursting';

export interface BossPose {
  state: BossState;
  /** Damage look (the cocoon). Defaults to the undamaged one. */
  stage?: CocoonStage;
  /** World units per second and units travelled, for gaits; distance defaults to speed * t. */
  speed?: number;
  distance?: number;
  /** Offsets the clock so a swarm does not move in unison. Leave it out of timed attacks. */
  seed?: number;
}
export interface BossPoseState extends BossPose {
  /** Cross-fade: the pose being left (with its own clock `t`) and how far along the change is, 0..1. */
  from?: BossPose & { t?: number };
  blend?: number;
}
export type BossPoseInput = BossState | BossPoseState;

// ============================================================================ maths

export const TAU = Math.PI * 2;
export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
export const ease = (k: number): number => { const c = clamp01(k); return c * c * (3 - 2 * c); };
/** Position in a loop, 0..1. */
export const loop = (t: number, period: number): number => { const u = (t / period) % 1; return u < 0 ? u + 1 : u; };
/** A smooth curve through (time, value) keys. */
export function keys(u: number, points: readonly (readonly [number, number])[]): number {
  for (let i = 1; i < points.length; i++) {
    const [u0, v0] = points[i - 1], [u1, v1] = points[i];
    if (u <= u1) return lerp(v0, v1, ease((u - u0) / (u1 - u0)));
  }
  return points[points.length - 1][1];
}

/** The turn from one heading to another, taken the short way round. */
export const turnTo = (from: number, to: number): number => { const d = (to - from) % TAU; return d > Math.PI ? d - TAU : d < -Math.PI ? d + TAU : d; };

/** Two-part limb: lengths a and b reaching a distance d. `lift` = angle between limb a and the line to the target, `fold` = bend at the joint. */
export function reach(a: number, b: number, d: number): { lift: number; fold: number } {
  const D = Math.min(Math.max(d, Math.abs(a - b) + 1e-4), a + b - 1e-4);
  return {
    lift: Math.acos(Math.min(1, Math.max(-1, (a * a + D * D - b * b) / (2 * a * D)))),
    fold: Math.PI - Math.acos(Math.min(1, Math.max(-1, (a * a + b * b - D * D) / (2 * a * b)))),
  };
}

// ============================================================================ the buffer

/** One pose of one boss. Bones are addressed by id; pairs by the id without its R / L ending. */
export class PoseBuffer {
  /** rx, ry, rz, x, y, z per bone, added to the rest transform. */
  readonly offsets: Float32Array;
  /** Stretch along x, y, z per bone. */
  readonly scales: Float32Array;
  /** Strength of the pulsing bones' light: 1 = as painted. */
  glow = 1;
  private readonly index: ReadonlyMap<string, number>;

  constructor(bones: readonly BossBone[], offsets: Float32Array = new Float32Array(bones.length * POSE_STRIDE)) {
    this.offsets = offsets;
    this.scales = new Float32Array(bones.length * 3).fill(1);
    this.index = new Map(bones.map((b, i) => [b.id, i]));
  }

  private at(id: string): number {
    const i = this.index.get(id);
    if (i === undefined) throw new Error(`no bone '${id}'`);
    return i;
  }
  reset(): void {
    this.offsets.fill(0);
    this.scales.fill(1);
    this.glow = 1;
  }
  turn(id: string, x: number, y = 0, z = 0): void {
    const o = this.at(id) * POSE_STRIDE;
    this.offsets[o] += x; this.offsets[o + 1] += y; this.offsets[o + 2] += z;
  }
  /** Turn the right-hand bone, and its left twin in mirror image. */
  turnPair(id: string, x: number, y = 0, z = 0): void {
    this.turn(`${id}R`, x, y, z);
    this.turn(`${id}L`, x, -y, -z);
  }
  shift(id: string, x: number, y: number, z: number): void {
    const o = this.at(id) * POSE_STRIDE;
    this.offsets[o + 3] += x; this.offsets[o + 4] += y; this.offsets[o + 5] += z;
  }
  stretch(id: string, x: number, y = x, z = x): void {
    const o = this.at(id) * 3;
    this.scales[o] *= x; this.scales[o + 1] *= y; this.scales[o + 2] *= z;
  }
  stretchPair(id: string, x: number, y = x, z = x): void {
    this.stretch(`${id}R`, x, y, z);
    this.stretch(`${id}L`, x, y, z);
  }
  /** Fade from `other` (k = 0) to this pose (k = 1). */
  mix(other: PoseBuffer, k: number): void {
    for (let i = 0; i < this.offsets.length; i++) this.offsets[i] = lerp(other.offsets[i], this.offsets[i], k);
    for (let i = 0; i < this.scales.length; i++) this.scales[i] = lerp(other.scales[i], this.scales[i], k);
    this.glow = lerp(other.glow, this.glow, k);
  }
}

// ============================================================================ evaluation

function write(def: BossDef, t: number, pose: BossPose, out: PoseBuffer): string {
  if (!Object.hasOwn(def.states, pose.state)) throw new Error(`'${def.id}' has no state '${pose.state}' (it has ${Object.keys(def.states).join(', ')})`);
  const stage = pose.stage ?? def.stages[0] ?? '';
  if (pose.stage !== undefined && !def.stages.includes(pose.stage)) throw new Error(`'${def.id}' has no stage '${pose.stage}'`);
  out.reset();
  def.animate(out, { t: t + (pose.seed ?? 0) * 7.31, state: pose.state, stage, distance: pose.distance ?? (pose.speed ?? def.gait.speed) * t });
  return stage;
}

/** Fills `out` with the figure at time `t` and returns the stage to draw. `scratch` is only used while blending. */
export function evaluate(def: BossDef, t: number, input: BossPoseInput | undefined, out: PoseBuffer, scratch: () => PoseBuffer = () => new PoseBuffer(def.bones)): string {
  const pose: BossPoseState = input === undefined ? { state: defaultState(def) as BossState } : typeof input === 'string' ? { state: input } : input;
  const stage = write(def, t, pose, out), k = ease(pose.blend ?? 1);
  if (pose.from && k < 1) {
    const old = scratch();
    write(def, pose.from.t ?? t, pose.from, old);
    out.mix(old, k);
  }
  return stage;
}
