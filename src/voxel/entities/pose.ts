/**
 * Idle, walk, sit and wheel-spin poses as pure functions of time. No state, no three.js.
 *
 * A pose is a list of offsets added to each bone's rest transform, so the same (def, t, state)
 * always gives the same figure: replays, tests and off-screen sims agree to the last bit.
 */
import type { BoneDef, EntityDef, GaitRole } from './schema';

export type PoseClip = 'idle' | 'walk' | 'sit';

export interface PoseState {
  clip: PoseClip;
  /** World units per second. Defaults to the entity's own walking pace. */
  speed?: number;
  /**
   * World units travelled so far; drives the feet and wheels. Defaults to speed * t, which is only
   * right at a constant speed: integrate your own distance when the speed changes.
   */
  distance?: number;
  /** Heading of a cart's front axle relative to its bed, radians (positive = left). */
  steer?: number;
  /** Offsets the idle clock so a crowd does not breathe in unison. */
  seed?: number;
}
export type PoseInput = PoseClip | PoseState;

/** Offsets per bone: rx, ry, rz, x, y, z. */
export const POSE_STRIDE = 6;

/** Things the gear changes about how its wearer moves. */
export interface PoseModifiers {
  /** Factor on the leg swing (long robes). Default 1. */
  stride?: number;
  /** World pitch of the item in each hand: 0 = forward, PI / 2 = upright. Undefined = empty hand. */
  aimL?: number;
  aimR?: number;
}

/** Everything about this instant that the bones need. */
export interface PoseFrame {
  time: number;
  clip: PoseClip;
  /** 0 standing, 1 at the comfortable pace, a little more when hurrying. */
  pace: number;
  /** Stride phase, radians; one full cycle is two steps. */
  phase: number;
  /** Leg swing amplitude now, radians. */
  swing: number;
  /** Knee bend amplitude now, radians. */
  bend: number;
  distance: number;
  steer: number;
  /** Lowers the body so the lowest foot is exactly on the ground. */
  drop: number;
}

/** Four-beat walk: hind left, fore left, hind right, fore right. */
const FOOTFALL: Partial<Record<GaitRole, number>> = {
  hipBL: 0, hipFL: Math.PI / 2, hipBR: Math.PI, hipFR: (3 * Math.PI) / 2,
  kneeBL: 0, kneeFL: Math.PI / 2, kneeBR: Math.PI, kneeFR: (3 * Math.PI) / 2,
  legL: 0, legR: Math.PI,
};
const KNEE_BEND = 0.85;
const SIT_LEG = 1.35;

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

const hipAngle = (f: PoseFrame, role: GaitRole): number => f.swing * Math.sin(f.phase + FOOTFALL[role]!);
/** The knee folds only while the leg swings forward. */
const kneeAngle = (f: PoseFrame, role: GaitRole): number => -f.bend * Math.max(0, Math.cos(f.phase + FOOTFALL[role]!));

export function poseFrame(def: EntityDef, t: number, input: PoseInput = 'idle', mods: PoseModifiers = {}): PoseFrame {
  const state: PoseState = typeof input === 'string' ? { clip: input } : input;
  const { gait, scale = 1 } = def;
  const moving = state.clip === 'walk';
  const speed = moving ? state.speed ?? gait.speed : 0;
  const distance = moving ? state.distance ?? speed * t : state.distance ?? 0;
  const pace = clamp(speed / gait.speed, -1.25, 1.25);
  const reach = gait.leg * scale * Math.sin(gait.swing * (mods.stride ?? 1));
  const f: PoseFrame = {
    time: t + (state.seed ?? 0) * 7.31,
    clip: state.clip,
    pace: Math.abs(pace),
    // A foot travels 2 * reach along the ground per half cycle.
    phase: reach > 0 ? (Math.PI * distance) / (2 * reach) : 0,
    swing: gait.swing * (mods.stride ?? 1) * Math.abs(pace),
    bend: gait.thigh < 1 ? KNEE_BEND * Math.min(1, Math.abs(pace)) : 0,
    distance,
    steer: state.steer ?? 0,
    drop: 0,
  };
  if (f.swing > 0 && gait.leg > 0) {
    const upper = gait.leg * gait.thigh, lower = gait.leg - upper;
    const legs: GaitRole[] = def.family === 'humanoid' ? ['legL', 'legR'] : ['hipFL', 'hipFR', 'hipBL', 'hipBR'];
    let longest = 0;
    for (const role of legs) {
      const a = hipAngle(f, role), k = lower > 0 ? kneeAngle(f, role) : 0;
      longest = Math.max(longest, upper * Math.cos(a) + lower * Math.cos(a + k));
    }
    f.drop = longest - gait.leg;
  }
  return f;
}

/** Writes every bone's offsets into `out` (POSE_STRIDE numbers per bone) and returns it. */
export function poseBones(bones: readonly BoneDef[], f: PoseFrame, mods: PoseModifiers = {}, out: Float32Array = new Float32Array(bones.length * POSE_STRIDE)): Float32Array {
  out.fill(0);
  const { time: t, pace } = f;
  const s = Math.sin(f.phase), still = 1 - Math.min(1, pace), breath = Math.sin(t * 1.7);
  const waistX = f.clip === 'sit' ? 0.04 : -0.07 * pace + 0.014 * breath * still;

  /** Arm pitch: swings against the leg, or barely when it is carrying something. */
  const armX = (bone: BoneDef, side: 1 | -1, aim: number | undefined): number => {
    if (f.clip === 'sit') return 0.55 - (bone.rest?.[0] ?? 0);
    return side * s * f.swing * (aim === undefined ? 0.75 : 0.18) + 0.03 * side * Math.sin(t * 1.1) * still;
  };

  for (let i = 0; i < bones.length; i++) {
    const bone = bones[i], o = i * POSE_STRIDE, m = bone.motion;
    switch (bone.role) {
      case 'lift': out[o + 4] = f.drop; break;
      case 'waist': out[o] = waistX; out[o + 1] = 0.06 * s * Math.min(1, pace); break;
      case 'head':
        out[o] = 0.05 * pace;
        out[o + 1] = 0.26 * Math.sin(t * 0.45) * still - 0.05 * s * Math.min(1, pace);
        break;
      case 'neck':
        out[o] = 0.05 * Math.sin(2 * f.phase) * pace + 0.05 * Math.sin(t * 0.9) * still;
        out[o + 1] = 0.12 * Math.sin(t * 0.5) * still;
        break;
      case 'legL': case 'legR': out[o] = f.clip === 'sit' ? SIT_LEG : hipAngle(f, bone.role); break;
      case 'hipFL': case 'hipFR': case 'hipBL': case 'hipBR': out[o] = hipAngle(f, bone.role); break;
      case 'kneeFL': case 'kneeFR': case 'kneeBL': case 'kneeBR': out[o] = kneeAngle(f, bone.role); break;
      case 'armL': out[o] = armX(bone, -1, mods.aimL); break;
      case 'armR': out[o] = armX(bone, 1, mods.aimR); break;
      case 'gripL': case 'gripR': {
        // Hold the item at its own angle whatever the arm is doing.
        const left = bone.role === 'gripL', aim = left ? mods.aimL : mods.aimR;
        const arm = bones.find((b) => b.role === (left ? 'armL' : 'armR'));
        if (aim === undefined || !arm) break;
        // Undo the arm's own pitch and outward tilt: Rz(-tilt) * Rx(pitch), as XYZ Euler angles.
        const pitch = aim - (arm.rest?.[0] ?? 0) - armX(arm, left ? -1 : 1, aim) - waistX, tilt = -(arm.rest?.[2] ?? 0);
        out[o] = Math.atan2(Math.cos(tilt) * Math.sin(pitch), Math.cos(pitch));
        out[o + 1] = Math.asin(Math.sin(tilt) * Math.sin(pitch));
        out[o + 2] = Math.atan2(Math.sin(tilt) * Math.cos(pitch), Math.cos(tilt));
        break;
      }
      case 'wheel': out[o] = -f.distance / (bone.radius ?? 1); break;
      case 'steer': out[o + 1] = f.steer; break;
      case 'chassis':
        out[o] = 0.008 * Math.sin(f.distance * 2.3) * pace;
        out[o + 2] = 0.012 * Math.sin(f.distance * 1.7) * pace;
        break;
    }
    if (!m) continue;
    const wave = Math.sin(2 * Math.PI * (m.freq ?? 0.3) * (1 + pace) * t + (m.phase ?? 0));
    if (m.sway) for (let k = 0; k < 3; k++) out[o + k] += m.sway[k] * wave;
    // Wrapped, so a halo is still precise after a week of uptime.
    if (m.spin) for (let k = 0; k < 3; k++) out[o + k] += (m.spin[k] * t) % (2 * Math.PI);
    if (m.bob) out[o + 4] += m.bob * wave;
    if (m.stream) out[o] += m.stream * pace;
    if (m.step) out[o] += m.step * (f.clip === 'sit' ? (m.step > 0 ? SIT_LEG : 0) : Math.abs(s) * f.swing);
  }
  return out;
}
