/**
 * Bakes this pack's forms with `src/combat/anim`'s own pipeline (`KeySpec` -> `bakeStance` ->
 * `slopesOf`), by the rules its `tracks.ts` keeps: a combo is a chain, each move starting in the
 * pose the one before it ended in; problems land in the shared `BAKE_ISSUES`. The moves are plain
 * `Move`s, so `PlayerAvatar.play` and `TipTrail` take them as they are, and nothing is added to
 * the game's `MOVES` table.
 *
 * One thing is added: `turn`. The body's own channels stop at anatomical limits (hips and waist
 * give about 300 degrees between them), so a whole turn on the spot is a turn of the FIGURE. A key
 * may say how many turns to the left the figure has made, and `turnAt` reads it back as a yaw to
 * add to whatever way the body faces. It always ends on a whole turn: a driver that ignores it
 * still plays a complete move, only without the pirouette.
 */
import { applyKey, bakeStance, mirrorStance, type BakeOptions, type KeySpec, type Stance } from '../../combat/anim/bake';
import { BAKE_ISSUES, CHANNEL_COUNT, arrayToPose, mirrorArray, restPose, type Carry, type Marks, type Move, type Vec3 } from '../../combat/anim';
import { sampleArray, slopesOf } from '../../combat/anim/sample';

export interface SpecialKey extends KeySpec {
  /** Turns to the left the whole figure has made by now. Like every channel, it stays until said again. */
  turn?: number;
}

export interface SpecialSpec {
  id: string;
  marks: Marks;
  keys: SpecialKey[];
  mirror?: boolean;
  lead?: 'L' | 'R';
}

export interface SpecialMove extends Move {
  /** The turn track, in the first channel of a move of its own; null when the figure does not turn. */
  turn: Move | null;
}

export type Hold = Required<Pick<BakeOptions, 'offSlide'>> & { offAlong: number };

interface Built {
  move: SpecialMove;
  end: Stance;
  endPose: Float64Array;
}

function build(from: Stance, fromPose: Float64Array | null, spec: SpecialSpec, off: Hold | null): Built {
  const issue = (t: number) => (what: string): void => void BAKE_ISSUES.push({ move: spec.id, t, what });
  let stance = spec.mirror ? mirrorStance(from) : from;
  let pose: Float64Array;
  if (fromPose) {
    pose = new Float64Array(fromPose);
    if (spec.mirror) mirrorArray(pose, pose);
  } else pose = bakeStance(stance, null, off ?? {}, issue(0));
  let turn = 0;
  const times = [0], keys = [pose], holds = [true], turns = [0];
  const push = (t: number, hold: boolean): void => { times.push(t); keys.push(pose); holds.push(hold); turns.push(turn); };
  for (const k of spec.keys) {
    if (k.t <= times[times.length - 1]) throw new Error(`move '${spec.id}': keys must be in order, after t = 0`);
    const { turn: to, ...key } = k;
    if (to !== undefined) turn = to;
    stance = applyKey(stance, key);
    pose = bakeStance(stance, pose, off ?? {}, issue(k.t));
    push(k.t, k.ease === 'hold');
  }
  if (times[times.length - 1] < 1) push(1, true);
  const m = spec.marks;
  if (!(m.anticipate >= 0 && m.anticipate <= m.strikeOpen && m.strikeOpen < m.strikeClose && m.strikeClose <= m.recover && m.recover <= 1)) throw new Error(`move '${spec.id}': marks out of order`);
  if (!Number.isInteger(turn)) throw new Error(`move '${spec.id}': must end facing the way it began`);
  const base: Move = {
    id: spec.id, times, keys, slopes: slopesOf(times, keys, holds), marks: m, mirrored: !!spec.mirror,
    offHand: off ? 'grip' : 'free', offAlong: off ? off.offAlong : null, lead: spec.lead ?? 'L', arms: true,
  };
  let track: Move | null = null;
  if (turns.some((n) => n !== 0)) {
    const rows = turns.map((n) => { const a = new Float64Array(CHANNEL_COUNT); a[0] = spec.mirror ? -n : n; return a; });
    // (A pose may be held while the figure goes on turning, so the turn flows through every key.)
    track = { ...base, keys: rows, slopes: slopesOf(times, rows, times.map(() => false)) };
  }
  const endPose = new Float64Array(pose);
  if (spec.mirror) mirrorArray(endPose, endPose);
  return { move: { ...base, turn: track }, end: spec.mirror ? mirrorStance(stance) : stance, endPose };
}

const ROW = new Float64Array(CHANNEL_COUNT);
/** The yaw (radians, positive to the left, three.js +Y) the whole figure has turned at `t` of the move. */
export function turnAt(move: Move, t: number): number {
  const track = (move as Partial<SpecialMove>).turn;
  if (!track) return 0;
  sampleArray(track, t, ROW);
  return ROW[0] * Math.PI * 2;
}

/** A combo: each move starts where the one before it ended. */
export function chain(ready: Stance, specs: SpecialSpec[], off: Hold | null = null): SpecialMove[] {
  let at = ready, pose: Float64Array | null = null;
  return specs.map((spec) => {
    const b = build(at, pose, spec, off);
    at = b.end;
    pose = b.endPose;
    return b.move;
  });
}

/** A move on its own, from the ready stance. */
export const solo = (ready: Stance, spec: SpecialSpec, off: Hold | null = null): SpecialMove => build(ready, null, spec, off).move;

export function carry(id: string, stance: Stance, left: boolean, off: Hold | null = null): Carry {
  const pose = restPose();
  arrayToPose(bakeStance(stance, null, off ?? {}, (what) => void BAKE_ISSUES.push({ move: `carry:${id}`, t: 0, what })), pose);
  pose.offHand = off ? 'grip' : 'free';
  return { pose, left };
}

/** Back to `ready` at the end of a move: its arms, its waist, feet under the body. */
export const back = (ready: Stance, t = 1): SpecialKey => ({
  t, hipYaw: ready.hipYaw, waistYaw: ready.waistYaw, waistPitch: ready.waistPitch, waistRoll: ready.waistRoll,
  handR: ready.handR, bladeR: ready.bladeR, edgeR: ready.edgeR, poleR: ready.poleR, ...(ready.wristR ? { wristR: ready.wristR } : {}),
  handL: ready.handL, bladeL: ready.bladeL, edgeL: ready.edgeL, poleL: ready.poleL, ...(ready.wristL ? { wristL: ready.wristL } : {}),
  legLead: 0, legTrail: 0, stride: 0, lift: 0, crouch: 0, leanFwd: 0, headYaw: 0,
});

/** A vector of the figure's frame, turned `yaw` to the left about the vertical. */
const turnV = (yaw: number, v: Vec3): Vec3 => {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
};

/** A key authored square-on and thrown with the trunk turned `yaw`: the pelvis takes 0.4 of it, the waist the rest. */
export function turned(yaw: number, k: SpecialKey): SpecialKey {
  const out: SpecialKey = { ...k, hipYaw: yaw * 0.4, waistYaw: yaw * 0.6 };
  for (const f of ['handR', 'bladeR', 'edgeR', 'handL', 'bladeL', 'edgeL'] as const) {
    const v = k[f];
    if (v) out[f] = turnV(yaw, v);
  }
  return out;
}
