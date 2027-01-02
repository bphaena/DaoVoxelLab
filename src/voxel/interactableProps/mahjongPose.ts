/**
 * Four people at Mahjong: keyframed clips for the 1.8 person rig, as pure functions of time.
 *
 * Every clip starts and ends in the same resting pose, so any one can follow any other. The body is
 * keyed directly; the hands are keyed as POINTS in side space (see mahjongLayout) and the arms are
 * solved to put the palms there, so a hand that reaches for the wall lands on the wall.
 */
import { HAND_AT, HIP_Y, SHOULDER_X, SHOULDER_Y, WAIST_Y } from '../entities/catalog/body';
import { CELL, type BoneDef, type Vec3 } from '../entities/schema';
import { POSE_STRIDE } from '../entities/pose';
import { FELT_Y, HAND_END, MELD_FROM, SEATED_HIP_Y, SEAT_Z, WALL_TILE, discardAt, meldAt, type SeatIndex } from './mahjongLayout';
import { clamp01, smooth, wave } from './schema';

export const MAHJONG_CLIPS = ['draw_tile', 'ponder_chin', 'discard_flick', 'meld_push', 'hu_slam_celebrate'] as const;
export type MahjongClip = (typeof MAHJONG_CLIPS)[number];

export interface SeatedState {
  clip: MahjongClip;
  /** Seconds into the clip. Past its end the figure rests (`loop` starts it over). */
  at: number;
  loop?: boolean;
  /** Head turn towards somebody else at the table, radians (positive = left). */
  gaze?: number;
  /** So four people do not breathe in unison. */
  seed?: number;
}

/** What the clip does with tiles at this instant, in side space. */
export interface LiveTile {
  /** One tile in the hand, in flight or just laid down; or a set of three being pushed aside. */
  kind: 'tile' | 'set';
  /** Centre of the tile, or of the set. */
  at: Vec3;
  /** Euler XYZ. At rest a tile stands upright with its face to the player. */
  rot: Vec3;
}

export interface SeatedPose {
  /** Feet origin of the figure, relative to where it would stand at its stool. */
  lift: Vec3;
  /** Absolute joint rotations, Euler XYZ. */
  joints: Readonly<Record<SeatedJoint, Vec3>>;
  /** Small shoulder slide that makes up what a stiff arm cannot bend. */
  shoulderL: Vec3;
  shoulderR: Vec3;
  /** Where the palms are, side space. */
  palmL: Vec3;
  palmR: Vec3;
  tile: LiveTile | null;
  /** 0..1: how far the player's own hand has been laid down face up. */
  reveal: number;
  /** 0..1: how hard the table is being struck right now. */
  jolt: number;
}
export const SEATED_JOINTS = ['waist', 'head', 'armL', 'armR', 'legL', 'legR', 'skirtF', 'skirtB'] as const;
export type SeatedJoint = (typeof SEATED_JOINTS)[number];

// ============================================================================ keyframes

interface Key {
  /** Seconds. */
  t: number;
  /** Palm targets, side space. */
  r: Vec3;
  l: Vec3;
  /** Body: lean (negative = forward), turn, tilt. */
  waist: Vec3;
  /** Neck on top of that. */
  head: Vec3;
  /** Rise off the stool. */
  up?: number;
  /** Arrive at full speed instead of easing in: a flick or a slam. */
  snap?: boolean;
}

const PALM_ON_FELT = FELT_Y + 2.6 * CELL;
const REST: Omit<Key, 't'> = {
  r: [0.57, PALM_ON_FELT, 0.86], l: [-0.57, PALM_ON_FELT, 0.86],
  waist: [-0.1, 0, 0], head: [-0.06, 0, 0],
};
/** Key at `t`: the resting pose with some parts changed. */
const key = (t: number, change: Partial<Omit<Key, 't'>> = {}): Key => ({ ...REST, ...change, t });
const over = (p: Vec3, dy: number, dz = 0, dx = 0): Vec3 => [p[0] + dx, p[1] + dy, p[2] + dz];

/** How a held tile sits relative to the palm: pinched in front of the fingers. */
const HELD: Vec3 = [0, 0.02, -2.1 * CELL];
const gripOf = (tile: Vec3): Vec3 => [tile[0] - HELD[0], tile[1] - HELD[1], tile[2] - HELD[2]];

const MELD_TO = meldAt(0);
const AT_WALL = gripOf(WALL_TILE), AT_END = gripOf(over(HAND_END, 0.01));

interface Clip {
  length: number;
  keys: readonly Key[];
}
export const CLIPS: Readonly<Record<MahjongClip, Clip>> = {
  // Reach across to the wall, take the end tile, look at it, stand it beside the hand.
  draw_tile: {
    length: 2.6,
    keys: [
      key(0),
      key(0.35, { r: [0.42, 1.08, 0.86], waist: [-0.2, 0.05, 0], head: [-0.1, -0.05, 0] }),
      key(0.75, { r: AT_WALL, waist: [-0.44, 0.1, 0], head: [0.1, -0.1, 0] }),
      key(0.9, { r: AT_WALL, waist: [-0.44, 0.1, 0], head: [0.1, -0.1, 0] }),
      key(1.35, { r: [0.16, 1.12, 0.86], waist: [-0.06, 0.02, 0], head: [-0.2, -0.08, 0.05] }),
      key(1.75, { r: [0.14, 1.14, 0.86], waist: [-0.04, 0.02, 0.02], head: [-0.22, -0.1, 0.1] }),
      key(2.15, { r: AT_END, waist: [-0.12, 0, 0], head: [-0.24, -0.25, 0] }),
      key(2.3, { r: AT_END, waist: [-0.12, 0, 0], head: [-0.24, -0.2, 0] }),
      key(2.6),
    ],
  },
  // Chin on a fist, weight on that side, a slow nod, a finger drumming with the other hand.
  ponder_chin: {
    length: 5,
    keys: [
      key(0),
      key(0.7, { r: [0.04, 1.11, 0.88], waist: [-0.2, 0.12, -0.05], head: [-0.06, -0.04, -0.12] }),
      key(1.8, { r: [0.04, 1.11, 0.88], waist: [-0.21, 0.12, -0.05], head: [-0.1, -0.12, -0.14] }),
      key(2.6, { r: [0.04, 1.12, 0.88], waist: [-0.19, 0.12, -0.05], head: [-0.02, 0.12, -0.1] }),
      key(3.6, { r: [0.04, 1.11, 0.88], waist: [-0.21, 0.12, -0.05], head: [-0.08, 0.02, -0.14] }),
      key(4.3, { r: [0.04, 1.11, 0.88], waist: [-0.2, 0.12, -0.05], head: [-0.06, -0.04, -0.12] }),
      key(5),
    ],
  },
  // Pluck the end tile, cock the wrist by the ear, flick it into the middle, hold the follow-through.
  discard_flick: {
    length: 1.9,
    keys: [
      key(0),
      key(0.3, { r: AT_END, waist: [-0.12, 0, 0], head: [-0.24, -0.25, 0] }),
      key(0.4, { r: AT_END, waist: [-0.12, 0, 0], head: [-0.24, -0.25, 0] }),
      key(0.8, { r: [0.5, 1.42, 0.9], waist: [0.05, -0.16, 0.04], head: [-0.05, 0.1, 0] }),
      key(0.9, { r: [0.5, 1.44, 0.92], waist: [0.07, -0.18, 0.04], head: [-0.05, 0.12, 0] }),
      key(1.06, { r: [0.2, 1.02, 0.66], waist: [-0.34, 0.14, 0], head: [0.06, -0.08, 0], snap: true }),
      key(1.4, { r: [0.18, 0.98, 0.66], waist: [-0.34, 0.14, 0], head: [0.04, -0.08, 0] }),
      key(1.9),
    ],
  },
  // Lay the called set down, then slide it across to the corner with both hands.
  meld_push: {
    length: 2.3,
    keys: [
      key(0),
      key(0.35, { r: [0.14, 1.0, 0.78], l: [-0.2, 1.0, 0.78], waist: [-0.2, 0, 0], head: [-0.14, 0, 0] }),
      key(0.6, { r: over(MELD_FROM, 0.13, 0.0, 0.07), l: over(MELD_FROM, 0.13, 0.0, -0.15), waist: [-0.27, 0, 0], head: [-0.12, 0, 0], snap: true }),
      key(0.8, { r: over(MELD_FROM, 0.13, 0.0, 0.07), l: over(MELD_FROM, 0.13, 0.0, -0.15), waist: [-0.27, 0, 0], head: [-0.12, 0, 0] }),
      key(1.4, { r: over(MELD_TO, 0.13, 0.0, 0.07), l: over(MELD_TO, 0.13, 0.0, -0.15), waist: [-0.24, -0.34, 0], head: [-0.12, -0.05, 0] }),
      key(1.65, { r: over(MELD_TO, 0.13, 0.0, 0.07), l: over(MELD_TO, 0.14, 0.0, -0.15), waist: [-0.24, -0.34, 0], head: [-0.05, 0.3, 0] }),
      key(2.3),
    ],
  },
  // The winning tile goes up, comes down like a hammer, the hand falls open, both fists in the air.
  hu_slam_celebrate: {
    length: 4,
    keys: [
      key(0),
      key(0.25, { r: AT_END, waist: [-0.1, 0, 0], head: [-0.2, -0.2, 0] }),
      key(0.65, { r: [0.42, 1.66, 1.12], waist: [0.1, -0.12, 0.05], head: [0.18, -0.1, 0], up: 0.03 }),
      key(0.8, { r: [0.42, 1.69, 1.14], waist: [0.12, -0.14, 0.05], head: [0.2, -0.1, 0], up: 0.04 }),
      key(0.93, { r: [0.47, 0.95, 0.74], waist: [-0.36, 0.05, 0], head: [0.02, -0.05, 0], snap: true }),
      key(1.35, { r: [0.47, 0.95, 0.74], waist: [-0.34, 0.05, 0], head: [0.1, -0.05, 0] }),
      key(1.75, { r: [0.68, 1.68, 1.2], l: [-0.68, 1.68, 1.2], waist: [0.14, 0, 0], head: [0.26, 0, 0], up: 0.07 }),
      key(2.05, { r: [0.62, 1.52, 1.0], l: [-0.62, 1.52, 1.0], waist: [0.04, 0, 0.05], head: [0.12, 0, 0.05], up: 0.01 }),
      key(2.35, { r: [0.68, 1.7, 1.2], l: [-0.68, 1.7, 1.2], waist: [0.14, 0, 0], head: [0.26, 0, 0], up: 0.07 }),
      key(2.65, { r: [0.62, 1.52, 1.0], l: [-0.62, 1.52, 1.0], waist: [0.04, 0, -0.05], head: [0.12, 0, -0.05], up: 0.01 }),
      key(2.95, { r: [0.68, 1.7, 1.2], l: [-0.68, 1.7, 1.2], waist: [0.14, 0, 0], head: [0.24, 0, 0], up: 0.06 }),
      key(3.35, { r: [0.66, 1.66, 1.16], l: [-0.66, 1.66, 1.16], waist: [0.1, 0, 0], head: [0.14, 0, 0], up: 0.01 }),
      key(4),
    ],
  },
};

const mixV = (a: Vec3, b: Vec3, k: number): Vec3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

function sample(clip: Clip, t: number): Required<Omit<Key, 't' | 'snap'>> {
  const { keys } = clip;
  let i = 0;
  while (i < keys.length - 2 && t >= keys[i + 1].t) i++;
  const a = keys[i], b = keys[i + 1], u = clamp01((t - a.t) / (b.t - a.t)), k = b.snap ? u * u : smooth(u);
  return { r: mixV(a.r, b.r, k), l: mixV(a.l, b.l, k), waist: mixV(a.waist, b.waist, k), head: mixV(a.head, b.head, k), up: (a.up ?? 0) + ((b.up ?? 0) - (a.up ?? 0)) * k };
}

// ============================================================================ the figure

/** Length of the stiff arm, shoulder to palm. */
const ARM = -HAND_AT[1];
/** The most a shoulder gives towards its target. */
export const SHOULDER_GIVE = 0.11;

/** Rotate by Euler XYZ (three's order: v' = Rx Ry Rz v), or back again. */
export function rotate([x, y, z]: Vec3, [rx, ry, rz]: Vec3): Vec3 {
  let c = Math.cos(rz), s = Math.sin(rz);
  [x, y] = [x * c - y * s, x * s + y * c];
  c = Math.cos(ry); s = Math.sin(ry);
  [x, z] = [x * c + z * s, -x * s + z * c];
  c = Math.cos(rx); s = Math.sin(rx);
  return [x, y * c - z * s, y * s + z * c];
}
function unrotate([x, y, z]: Vec3, [rx, ry, rz]: Vec3): Vec3 {
  let c = Math.cos(rx), s = Math.sin(rx);
  [y, z] = [y * c + z * s, -y * s + z * c];
  c = Math.cos(ry); s = Math.sin(ry);
  [x, z] = [x * c - z * s, x * s + z * c];
  c = Math.cos(rz); s = Math.sin(rz);
  return [x * c + y * s, -x * s + y * c, z];
}

interface ArmFit { rot: Vec3; slide: Vec3; palm: Vec3 }
/** Point a stiff arm at `target` (waist space); the shoulder gives a little if it is too near or too far. */
function reach(side: 1 | -1, target: Vec3): ArmFit {
  const from: Vec3 = [side * SHOULDER_X, SHOULDER_Y - WAIST_Y, 0];
  const d: Vec3 = [target[0] - from[0], target[1] - from[1], target[2] - from[2]], len = Math.hypot(...d) || 1;
  const n: Vec3 = [d[0] / len, d[1] / len, d[2] / len], give = Math.max(-SHOULDER_GIVE, Math.min(SHOULDER_GIVE, len - ARM));
  const slide: Vec3 = [n[0] * give, n[1] * give, n[2] * give];
  return {
    // Rx Ry(0) Rz turns "straight down" into n.
    rot: [Math.atan2(-n[2], -n[1]), 0, Math.asin(Math.max(-1, Math.min(1, n[0])))],
    slide,
    palm: [from[0] + slide[0] + n[0] * ARM, from[1] + slide[1] + n[1] * ARM, from[2] + slide[2] + n[2] * ARM],
  };
}

const LEG_PITCH = 0.76;
const SKIRT_PITCH = 0.66;

export const clipTime = (s: SeatedState): number => (s.loop ? ((s.at % CLIPS[s.clip].length) + CLIPS[s.clip].length) % CLIPS[s.clip].length : Math.max(0, Math.min(CLIPS[s.clip].length, s.at)));

/** The next free discard slot and set slot in front of a player. */
export interface FreeSlots { discard: number; meld: number }
const FIRST: FreeSlots = { discard: 0, meld: 0 };

/**
 * The seated figure at world time `t` (only breathing and blinking-slow sway read it) and `state.at`
 * seconds into its clip. `free` is where its next thrown tile and next claimed set go.
 */
export function seatedPose(t: number, state: SeatedState, free: FreeSlots = FIRST): SeatedPose {
  const u = clipTime(state), k = sample(CLIPS[state.clip], u), seed = state.seed ?? 0;
  // The clip is keyed for the first set; later ones stop shorter.
  const short = state.clip === 'meld_push' ? (meldAt(free.meld)[0] - MELD_TO[0]) * smooth((u - 0.8) / 0.6) * (1 - smooth((u - 1.65) / 0.65)) : 0;
  const breath = wave(t, 0.27, seed * 2.1), gaze = (state.gaze ?? 0) * (1 - busy(state.clip, u));
  const waist: Vec3 = [k.waist[0] + 0.012 * breath, k.waist[1], k.waist[2]];
  const lift: Vec3 = [0, SEATED_HIP_Y - HIP_Y + k.up, 0];
  const drum = state.clip === 'ponder_chin' && u > 0.9 && u < 4.1 ? 0.012 * Math.max(0, wave(t, 2.2, seed)) : 0;
  const origin: Vec3 = [0, WAIST_Y + lift[1], SEAT_Z];
  const local = (p: Vec3): Vec3 => unrotate([p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]], waist);
  const world = (p: Vec3): Vec3 => { const q = rotate(p, waist); return [q[0] + origin[0], q[1] + origin[1], q[2] + origin[2]]; };
  const r = reach(1, local([k.r[0] + short, k.r[1], k.r[2]])), l = reach(-1, local([k.l[0] + short, k.l[1] + drum, k.l[2]]));
  const palmR = world(r.palm), palmL = world(l.palm);
  // Feet stay planted while the body rises.
  const leg = Math.min(LEG_PITCH, Math.acos(Math.min(1, Math.max(0.5, (SEATED_HIP_Y + k.up - 0.03) / HIP_Y))));
  return {
    lift,
    joints: {
      waist, head: [k.head[0] + 0.01 * wave(t, 0.19, seed), k.head[1] + gaze, k.head[2]],
      armR: r.rot, armL: l.rot,
      legL: [leg, 0, -0.1], legR: [leg, 0, 0.1],
      skirtF: [leg - LEG_PITCH + SKIRT_PITCH, 0, 0], skirtB: [-0.02, 0, 0],
    },
    shoulderR: r.slide, shoulderL: l.slide, palmR, palmL,
    tile: liveTile(state.clip, u, palmR, free),
    reveal: state.clip === 'hu_slam_celebrate' ? smooth((u - 0.93) / 0.22) * (1 - smooth((u - 3.5) / 0.4)) : 0,
    jolt: state.clip === 'hu_slam_celebrate' && u >= 0.93 ? Math.max(0, 1 - (u - 0.93) / 0.4) : 0,
  };
}

/** How much the clip itself decides where the head looks. */
const busy = (clip: MahjongClip, u: number): number => (clip === 'ponder_chin' ? 0.35 : smooth(u / 0.2) * (1 - smooth((u - CLIPS[clip].length + 0.3) / 0.3)));

const FLAT: Vec3 = [-Math.PI / 2, 0, 0], UPRIGHT: Vec3 = [0, 0, 0];
/** Seconds a thrown tile is in the air, and when it leaves the fingers. */
const RELEASE = 1.04, FLIGHT = 0.26;

function liveTile(clip: MahjongClip, u: number, palm: Vec3, free: FreeSlots): LiveTile | null {
  const held: Vec3 = [palm[0] + HELD[0], palm[1] + HELD[1], palm[2] + HELD[2]];
  switch (clip) {
    case 'draw_tile':
      if (u < 0.82) return null;
      // Peeled off the wall lying down, turned up on the way back, left standing beside the hand.
      return { kind: 'tile', at: u < 2.22 ? held : HAND_END, rot: mixV([Math.PI / 2, 0, 0], UPRIGHT, smooth((u - 0.9) / 0.4)) };
    case 'discard_flick': {
      if (u < 0.35) return { kind: 'tile', at: HAND_END, rot: UPRIGHT };
      if (u < RELEASE) return { kind: 'tile', at: held, rot: [0.5 * smooth((u - 0.4) / 0.4), 0, 0] };
      const from = seatedPalmAtRelease(), to = discardAt(free.discard), f = clamp01((u - RELEASE) / FLIGHT);
      const at = mixV(from, to, f);
      // A low, spinning arc that lands flat and face up.
      return { kind: 'tile', at: [at[0], at[1] + 0.16 * 4 * f * (1 - f), at[2]], rot: f < 1 ? [FLAT[0] * f - Math.PI * 2 * (1 - f), 0, 0] : FLAT };
    }
    case 'meld_push':
      if (u < 0.5) return null;
      return { kind: 'set', at: mixV(MELD_FROM, meldAt(free.meld), smooth((u - 0.8) / 0.6)), rot: UPRIGHT };
    case 'hu_slam_celebrate': {
      if (u < 0.25) return { kind: 'tile', at: HAND_END, rot: UPRIGHT };
      // Slammed down face up just below the hand.
      const k = smooth((u - 0.8) / 0.13), down: Vec3 = [HAND_END[0], FELT_Y + 0.5 * CELL, HAND_END[2] + 0.5 * CELL];
      return { kind: 'tile', at: mixV(held, down, k), rot: mixV(UPRIGHT, FLAT, k) };
    }
    default: return null;
  }
}

let released: Vec3 | null = null;
/** Where the thrown tile leaves the hand: the same for everybody, so worked out once. */
function seatedPalmAtRelease(): Vec3 {
  if (!released) {
    const p = seatedPose(0, { clip: 'discard_flick', at: RELEASE - 1e-6 }).palmR;
    released = [p[0] + HELD[0], p[1] + HELD[1], p[2] + HELD[2]];
  }
  return released;
}

/** The pose as offsets on the rest transforms of a person rig's bones, in the entity pack's own format. */
export function seatedOffsets(bones: readonly BoneDef[], pose: SeatedPose, out: Float32Array = new Float32Array(bones.length * POSE_STRIDE)): Float32Array {
  out.fill(0);
  bones.forEach((b, i) => {
    const o = i * POSE_STRIDE, rot = pose.joints[b.id as SeatedJoint] as Vec3 | undefined;
    if (rot) for (let k = 0; k < 3; k++) out[o + k] = rot[k] - (b.rest?.[k] ?? 0);
    const move = b.id === 'lift' ? pose.lift : b.id === 'armL' ? pose.shoulderL : b.id === 'armR' ? pose.shoulderR : null;
    if (move) for (let k = 0; k < 3; k++) out[o + 3 + k] = move[k];
  });
  return out;
}

// ============================================================================ a round of play

interface Beat { seat: SeatIndex; clip: Exclude<MahjongClip, 'ponder_chin'> }
/** One lap of a lively table: turns go round to the right, somebody calls a set, somebody wins. */
export const MAHJONG_ROUND: readonly Beat[] = [
  { seat: 0, clip: 'draw_tile' }, { seat: 0, clip: 'discard_flick' },
  { seat: 1, clip: 'draw_tile' }, { seat: 1, clip: 'discard_flick' },
  { seat: 3, clip: 'meld_push' }, { seat: 3, clip: 'discard_flick' },
  { seat: 0, clip: 'draw_tile' }, { seat: 0, clip: 'discard_flick' },
  { seat: 1, clip: 'draw_tile' }, { seat: 1, clip: 'discard_flick' },
  { seat: 2, clip: 'draw_tile' }, { seat: 2, clip: 'hu_slam_celebrate' },
];
export const ROUND_LENGTH = MAHJONG_ROUND.reduce((n, b) => n + CLIPS[b.clip].length, 0);

/** What each of the four is doing at time `t` of an endless game: one acts, the rest think and watch. */
export function roundAt(t: number): { active: SeatIndex; seats: SeatedState[] } {
  let u = ((t % ROUND_LENGTH) + ROUND_LENGTH) % ROUND_LENGTH, i = 0;
  while (i < MAHJONG_ROUND.length - 1 && u >= CLIPS[MAHJONG_ROUND[i].clip].length) u -= CLIPS[MAHJONG_ROUND[i++].clip].length;
  const turn = MAHJONG_ROUND[i], before = MAHJONG_ROUND[(i + MAHJONG_ROUND.length - 1) % MAHJONG_ROUND.length];
  const look = (seat: number, who: SeatIndex): number => [0, -0.62, 0, 0.62][(who - seat + 4) % 4];
  const seats = [0, 1, 2, 3].map((seat): SeatedState => {
    if (seat === turn.seat) return { clip: turn.clip, at: u, seed: seat };
    const from = before.seat === seat ? 0 : look(seat, before.seat), gaze = from + (look(seat, turn.seat) - from) * smooth(u / 0.5);
    return { clip: 'ponder_chin', at: ponderClock(seat, t), seed: seat, gaze };
  });
  return { active: turn.seat, seats };
}

/** Seconds into the thinking clip for a waiting seat: it thinks only when there is time for a whole one. */
function ponderClock(seat: number, t: number): number {
  // Stretches of the lap between this seat's own turns.
  const own: [number, number][] = [];
  let at = 0;
  for (const b of MAHJONG_ROUND) { const end = at + CLIPS[b.clip].length; if (b.seat === seat) own.push([at, end]); at = end; }
  const u = ((t % ROUND_LENGTH) + ROUND_LENGTH) % ROUND_LENGTH, L = CLIPS.ponder_chin.length, pause = 0.5 + seat * 0.45;
  const prev = Math.max(...own.map(([, e]) => (e <= u ? e : e - ROUND_LENGTH))), next = Math.min(...own.map(([s]) => (s > u ? s : s + ROUND_LENGTH)));
  const since = u - prev - pause, n = Math.floor(since / (L + pause));
  if (since < 0 || prev + pause + n * (L + pause) + L > next) return 0;
  return Math.min(L, since - n * (L + pause));
}
