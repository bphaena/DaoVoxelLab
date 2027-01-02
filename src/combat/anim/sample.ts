/**
 * Moves and how to sample them. A move is a track of baked pose vectors at normalised times; the
 * sampler interpolates each channel with a monotone cubic (so a channel never overshoots the
 * keyframes it runs between, and the motion is C1 inside the move), mirrors if the move is thrown
 * from the other side, and clamps to the anatomical limits.
 */
import { CHANNEL_COUNT, LIMITS, arrayToPose, mirrorArray, restPose, type BodyPose } from './pose';
import { weaponPoint } from './fk';
import type { Vec3 } from './math';

/** The four moments every move carries, as normalised times. */
export interface Marks {
  /** End of the wind-up: the body is coiled against the strike. */
  anticipate: number;
  /** The blade is live between these: the tip trail draws here, and the driver's hit lands inside. */
  strikeOpen: number;
  strikeClose: number;
  /** From here the pose is on its way back to the ready stance and the next input may cancel. */
  recover: number;
}

export interface Move {
  id: string;
  times: readonly number[];
  /** One pose vector per keyframe, as authored (before mirroring). */
  keys: readonly Float64Array[];
  /** d(channel)/dt at each keyframe. */
  slopes: readonly Float64Array[];
  marks: Marks;
  /** Thrown from the left: the sampled pose is the track's mirror image. */
  mirrored: boolean;
  /** 'grip': the off hand holds the weapon's off-hand socket through the whole move. */
  offHand: 'free' | 'grip';
  /** Where along the weapon that socket is, as the track was baked (for tests; the avatar uses the model's own socket). */
  offAlong: number | null;
  /** Which leg `legLead` drives. */
  lead: 'L' | 'R';
  /** False: the move is legs, hips and waist only, and the arms keep carrying what they carry. */
  arms: boolean;
}

/** Slopes for a monotone cubic through `keys` (Fritsch and Butland), flat at the ends and at every 'hold'. */
export function slopesOf(times: readonly number[], keys: readonly Float64Array[], holds: readonly boolean[]): Float64Array[] {
  const n = times.length;
  const out: Float64Array[] = [];
  for (let i = 0; i < n; i++) {
    const m = new Float64Array(CHANNEL_COUNT);
    if (i > 0 && i < n - 1 && !holds[i]) {
      const h0 = times[i] - times[i - 1], h1 = times[i + 1] - times[i];
      for (let c = 0; c < CHANNEL_COUNT; c++) {
        const d0 = (keys[i][c] - keys[i - 1][c]) / h0, d1 = (keys[i + 1][c] - keys[i][c]) / h1;
        if (d0 * d1 > 0) m[c] = (3 * (h0 + h1)) / ((2 * h1 + h0) / d0 + (h1 + 2 * h0) / d1);
      }
    }
    out.push(m);
  }
  return out;
}

/** The track's pose vector at `t` (0..1), before mirroring and clamping. */
export function sampleArray(move: Move, t: number, out: Float64Array | number[]): void {
  const times = move.times, n = times.length;
  const x = t <= 0 ? 0 : t >= 1 ? 1 : t;
  let i = 0;
  while (i < n - 2 && x > times[i + 1]) i++;
  const h = times[i + 1] - times[i];
  const s = h > 0 ? (x - times[i]) / h : 0;
  const s2 = s * s, s3 = s2 * s;
  const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
  const a = move.keys[i], b = move.keys[i + 1], ma = move.slopes[i], mb = move.slopes[i + 1];
  for (let c = 0; c < CHANNEL_COUNT; c++) out[c] = h00 * a[c] + h10 * h * ma[c] + h01 * b[c] + h11 * h * mb[c];
}

const SCRATCH = new Float64Array(CHANNEL_COUNT);

/** The pose of `move` at normalised time `t`, mirrored if the move is, every channel inside its limit. */
export function samplePose(move: Move, t: number, out: BodyPose): BodyPose {
  const a = SCRATCH;
  sampleArray(move, t, a);
  if (move.mirrored) mirrorArray(a, a);
  for (let c = 0; c < CHANNEL_COUNT; c++) a[c] = a[c] < LIMITS[c][0] ? LIMITS[c][0] : a[c] > LIMITS[c][1] ? LIMITS[c][1] : a[c];
  arrayToPose(a, out);
  out.offHand = move.offHand;
  out.lead = move.mirrored ? (move.lead === 'L' ? 'R' : 'L') : move.lead;
  return out;
}

/** Is the blade live at `t`? */
export const strikeOpen = (move: Move, t: number): boolean => t >= move.marks.strikeOpen && t <= move.marks.strikeClose;

/** Where a point `along` the right-hand item goes through the move, in `n + 1` samples (figure space). */
export function tipPath(move: Move, along: number, n = 32, side: 1 | -1 = 1): Vec3[] {
  const pose = restPose(), path: Vec3[] = [];
  for (let i = 0; i <= n; i++) path.push(weaponPoint(samplePose(move, i / n, pose), side, along));
  return path;
}
