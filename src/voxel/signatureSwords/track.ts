/**
 * Turns authored keys into `SignatureMove`s with Gate A's own baker, slopes and sampler. What is
 * added is the spin: `turn` on a key is where the whole figure faces at that time, in turns to the
 * left, and the key's hands and blade stay in the figure's own (turning) frame.
 */
import { BAKE_ISSUES, STAND, applyKey, bakeStance, type KeySpec, type Stance } from '../../combat/anim/bake';
import { arrayToPose, restPose } from '../../combat/anim/pose';
import { slopesOf, type Marks } from '../../combat/anim/sample';
import type { Vec3 } from '../../combat/anim/math';
import type { Carry } from '../../combat/anim/tracks';
import type { MoveCue, SignatureMove } from './schema';

export interface SwordKey extends KeySpec {
  turn?: number;
}

export interface SwordMoveSpec {
  id: string;
  marks: Marks;
  cue: MoveCue;
  keys: SwordKey[];
  lead?: 'L' | 'R';
}

/** A two-handed hold: where along the weapon the off hand grips, and how far it may slide either way. */
export interface Hold {
  offAlong: number;
  offSlide: readonly [number, number];
}

interface Built {
  move: SignatureMove;
  end: Stance;
  endPose: Float64Array;
}

const TAU = Math.PI * 2;

/** Monotone cubic slopes for the spin, flat at both ends and at every hold (as `slopesOf` has them for the joints). */
function turnSlopes(times: readonly number[], yaw: readonly number[], holds: readonly boolean[]): number[] {
  return times.map((t, i) => {
    if (i === 0 || i === times.length - 1 || holds[i]) return 0;
    const h0 = t - times[i - 1], h1 = times[i + 1] - t, d0 = (yaw[i] - yaw[i - 1]) / h0, d1 = (yaw[i + 1] - yaw[i]) / h1;
    return d0 * d1 > 0 ? (3 * (h0 + h1)) / ((2 * h1 + h0) / d0 + (h1 + 2 * h0) / d1) : 0;
  });
}

/**
 * Legs are authored against the ground: how far each foot stands ahead of or behind the hips. The
 * avatar hangs them from the leaning body, so the lean is taken back out here and the feet stay put.
 */
const plant = (s: Stance): Stance => (s.stride > 0 ? { ...s, legLead: s.legLead + s.leanFwd, legTrail: s.legTrail + s.leanFwd } : s);

function build(from: Stance, fromPose: Float64Array | null, spec: SwordMoveSpec, hold: Hold | null): Built {
  const issue = (t: number) => (what: string): void => void BAKE_ISSUES.push({ move: spec.id, t, what });
  let stance = from, pose = fromPose ?? bakeStance(plant(from), null, hold ?? {}, issue(0)), yaw = 0;
  const times = [0], keys = [pose], holds = [true], yaws = [0];
  const push = (t: number, still: boolean): void => { times.push(t); keys.push(pose); holds.push(still); yaws.push(yaw); };
  for (const k of spec.keys) {
    if (k.t <= times[times.length - 1]) throw new Error(`move '${spec.id}': keys must be in order, after t = 0`);
    const { turn, ...rest } = k;
    if (turn !== undefined) yaw = turn * TAU;
    stance = applyKey(stance, rest);
    pose = bakeStance(plant(stance), pose, hold ?? {}, issue(k.t));
    push(k.t, k.ease === 'hold');
  }
  if (times[times.length - 1] < 1) push(1, true);
  if (Math.abs(yaw / TAU - Math.round(yaw / TAU)) > 1e-9) throw new Error(`move '${spec.id}': a spin must come round to the front`);
  const m = spec.marks;
  if (!(m.anticipate >= 0 && m.anticipate <= m.strikeOpen && m.strikeOpen < m.strikeClose && m.strikeClose <= m.recover && m.recover <= 1)) throw new Error(`move '${spec.id}': marks out of order`);
  return {
    move: {
      id: spec.id, times, keys, slopes: slopesOf(times, keys, holds), marks: m, mirrored: false,
      offHand: hold ? 'grip' : 'free', offAlong: hold ? hold.offAlong : null, lead: spec.lead ?? 'L', arms: true,
      turn: { yaw: yaws, slopes: turnSlopes(times, yaws, holds) }, cue: spec.cue,
    },
    end: stance,
    endPose: pose,
  };
}

/** Which way the figure faces at `t`: radians to the left of where it faced when the move began. */
export function turnAt(move: SignatureMove, t: number): number {
  const times = move.times, { yaw, slopes } = move.turn, x = t <= 0 ? 0 : t >= 1 ? 1 : t;
  let i = 0;
  while (i < times.length - 2 && x > times[i + 1]) i++;
  const h = times[i + 1] - times[i], s = (x - times[i]) / h, s2 = s * s, s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * yaw[i] + (s3 - 2 * s2 + s) * h * slopes[i] + (3 * s2 - 2 * s3) * yaw[i + 1] + (s3 - s2) * h * slopes[i + 1];
}

/** A combo: each move starts in the stance the one before it ended in. */
export function chain(ready: Stance, specs: readonly SwordMoveSpec[], hold: Hold | null = null): SignatureMove[] {
  let at = ready, pose: Float64Array | null = null;
  return specs.map((spec) => {
    const b = build(at, pose, spec, hold);
    at = b.end;
    pose = b.endPose;
    return b.move;
  });
}

/** A move on its own, from the ready stance. */
export const solo = (ready: Stance, spec: SwordMoveSpec, hold: Hold | null = null): SignatureMove => build(ready, null, spec, hold).move;

export function carry(id: string, ready: Stance, left: boolean, hold: Hold | null = null): Carry {
  const pose = restPose();
  arrayToPose(bakeStance(ready, null, hold ?? {}, (what) => void BAKE_ISSUES.push({ move: `carry:${id}`, t: 0, what })), pose);
  pose.offHand = hold ? 'grip' : 'free';
  return { pose, left };
}

/** Back to `ready`: its arms, its waist, feet under the body. */
export const back = (ready: Stance, t = 1): SwordKey => ({
  t, hipYaw: ready.hipYaw, waistYaw: ready.waistYaw, waistPitch: ready.waistPitch, waistRoll: ready.waistRoll,
  handR: ready.handR, bladeR: ready.bladeR, edgeR: ready.edgeR, poleR: ready.poleR,
  handL: ready.handL, bladeL: ready.bladeL, edgeL: ready.edgeL, poleL: ready.poleL, ...(ready.wristL ? { wristL: ready.wristL } : {}),
  legLead: 0, legTrail: 0, stride: 0, lift: 0, crouch: 0, leanFwd: 0, headYaw: 0,
});

/** A vector of the figure's frame, turned `yaw` to the left about the vertical. */
const turnV = (yaw: number, v: Vec3): Vec3 => {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
};

/** A key authored square-on and thrown with the trunk wound `yaw`: 0.4 of it in the hips, the rest in the waist, the arms riding along. */
export function wound(yaw: number, k: SwordKey): SwordKey {
  const out: SwordKey = { ...k, hipYaw: yaw * 0.4, waistYaw: yaw * 0.6 };
  for (const f of ['handR', 'bladeR', 'edgeR', 'handL', 'bladeL', 'edgeL'] as const) {
    const v = k[f];
    if (v) out[f] = turnV(yaw, v);
  }
  return out;
}

/** What the right side does, done by the left. */
export const leftAs = (k: Pick<KeySpec, 'handR' | 'bladeR' | 'edgeR'>): Pick<KeySpec, 'handL' | 'bladeL' | 'edgeL'> => {
  const flip = (v?: Vec3): Vec3 | undefined => (v ? [-v[0], v[1], v[2]] : undefined);
  return { handL: flip(k.handR), bladeL: flip(k.bladeR), edgeL: flip(k.edgeR) };
};

export { STAND };
export type { Stance };
