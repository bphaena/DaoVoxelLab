/**
 * Flight poses and the rider's posture as pure functions of time: the same (def, t, state) always
 * gives the same figure. Cloth, tails and rings sway through the entity pack's own `poseBones`.
 */
import { HIP_Y } from '../entities/catalog/body';
import { CELL, sculptBone, type Vec3 } from '../entities/schema';
import { POSE_STRIDE, poseBones, poseFrame } from '../entities/pose';
import { clamp01, smooth, wave, type FlightFrame, type MountClip, type MountDef, type MountState } from './schema';

export type MountPoseInput = MountClip | MountState;
const stateOf = (input: MountPoseInput): MountState => (typeof input === 'string' ? { clip: input } : input);

const frameOf = (t: number, s: MountState, clip: MountClip): FlightFrame => ({
  t: t + (s.seed ?? 0) * 7.31, clip, bank: Math.max(-1, Math.min(1, s.bank ?? 0)), bloom: clamp01(s.bloom ?? 1),
});

/** The clips in play and their shares. */
function blend(s: MountState): [MountClip, number][] {
  const k = s.from === undefined ? 1 : smooth(s.mix ?? 1);
  return k >= 1 ? [[s.clip, 1]] : [[s.from!, 1 - k], [s.clip, k]];
}

/** Every bone's offsets (POSE_STRIDE numbers each: rx, ry, rz, x, y, z), written into `out`. */
export function poseMount(def: MountDef, t: number, input: MountPoseInput = 'hover', out: Float32Array = new Float32Array(def.bones.length * POSE_STRIDE)): Float32Array {
  const s = stateOf(input);
  poseBones(def.bones, poseFrame(def, t, { clip: 'idle', seed: s.seed }), {}, out);
  const index = new Map(def.bones.map((b, i) => [b.id, i * POSE_STRIDE]));
  for (const [clip, share] of blend(s)) def.animate(frameOf(t, s, clip), (bone, rx, ry = 0, rz = 0, x = 0, y = 0, z = 0) => {
    const o = index.get(bone);
    if (o === undefined) throw new Error(`'${def.id}' has no bone '${bone}'`);
    [rx, ry, rz, x, y, z].forEach((v, i) => { out[o + i] += v * share; });
  });
  return out;
}

/** Scale of the whole figure at this instant. */
export function mountScale(def: MountDef, t: number, input: MountPoseInput = 'hover'): number {
  const s = stateOf(input);
  return def.grow?.(frameOf(t, s, s.clip)) ?? 1;
}

// ============================================================================ rider

/** Joint angles (Euler XYZ, absolute) for the 1.8 person rig, and where its feet-origin goes relative to 'mountSeat'. */
export interface RiderPose {
  at: Vec3;
  yaw: number;
  head: Vec3;
  waist: Vec3;
  armL: Vec3;
  armR: Vec3;
  legL: Vec3;
  legR: Vec3;
  /** Front and back robe panels. */
  skirtF: Vec3;
  skirtB: Vec3;
}

/** How a side-on rider is turned: most of a quarter turn to the right, left foot leading. */
const SURF_YAW = -1.32;

export function riderPose(def: MountDef, t: number, input: MountPoseInput = 'hover'): RiderPose {
  const s = stateOf(input), bank = Math.max(-1, Math.min(1, s.bank ?? 0)), breath = wave(t, 0.27);
  let lean = 0;
  for (const [clip, share] of blend(s)) lean += share * { hover: 0, cruise: 0.4, sprint: 1, rear: -0.6 }[clip];
  const { stance, pitch = 0.8, splay = 0.6 } = def.rider;
  if (stance === 'astride') {
    // Thighs over the flanks, hands on the rail; the trunk folds forward at speed and sits up to a rear.
    const fold = -0.1 - 0.12 * Math.max(0, lean) - 0.25 * Math.max(0, -lean) + 0.012 * breath, arm = 1.0 - fold * 1.15;
    return {
      at: [0, -HIP_Y, 0], yaw: 0, waist: [fold, 0, -0.1 * bank], head: [-fold * 0.7 + 0.1 * Math.max(0, lean), 0.22 * bank, -0.1 * bank],
      armL: [arm, 0, 0.16], armR: [arm, 0, -0.16], legL: [pitch, 0, -splay], legR: [pitch, 0, splay],
      skirtF: [1.42, 0, 0], skirtB: [-1.27, 0, 0],
    };
  }
  if (stance === 'surf') {
    const spread = 0.24, low = Math.max(0, lean);
    return {
      // Dropped by what the spread legs lose in height.
      at: [0, -HIP_Y * (1 - Math.cos(spread)) + 0.022, 0], yaw: SURF_YAW,
      waist: [-0.05 - 0.1 * low, 0.5, -0.06 - 0.1 * low], head: [0.02, 0.72 + 0.12 * bank, 0.04],
      // Leading hand points the way in a sword seal, the other rests behind the back.
      armL: [0.25, 0, -1.12 - 0.04 * breath], armR: [-0.62, 0, -0.16],
      legL: [0, 0, -spread], legR: [0, 0, spread],
      skirtF: [0.05 + 0.1 * low, 0, 0], skirtB: [-0.06 - 0.12 * low, 0, 0],
    };
  }
  const spread = 0.09;
  return {
    at: [0, -HIP_Y * (1 - Math.cos(spread)) + 0.01, 0], yaw: 0,
    waist: [-0.03 - 0.16 * lean, 0, -0.14 * bank], head: [0.02 + 0.12 * lean, 0.25 * bank, -0.08 * bank],
    // Hands folded behind the back at rest, sleeves thrown back at speed.
    armL: [-0.5 - 0.35 * Math.max(0, lean), 0, 0.14 - 0.5 * Math.max(0, lean)], armR: [-0.5 - 0.35 * Math.max(0, lean), 0, -0.14 + 0.5 * Math.max(0, lean)],
    legL: [0, 0, -spread], legR: [0, 0, spread],
    skirtF: [0.02, 0, 0], skirtB: [-0.06 - 0.2 * Math.max(0, lean), 0, 0],
  };
}

// ============================================================================ glow

/** Self-lit surface of a mount: cells that glow, and their exposed area x level in world units squared. */
export function glowFlux(def: MountDef): { cells: number; flux: number; peak: number } {
  const AROUND = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const;
  let cells = 0, flux = 0, peak = 0;
  for (const bone of def.bones) {
    const s = sculptBone(bone);
    s?.forEach((x, y, z, cell) => {
      if (cell.glow > 0) cells++;
      AROUND.forEach(([i, j, k], f) => {
        if (s.has(x + i, y + j, z + k)) return;
        const level = (s.facePaint(x, y, z, f) ?? cell).glow;
        flux += level * CELL * CELL;
        peak = Math.max(peak, level);
      });
    });
  }
  return { cells, flux, peak };
}
