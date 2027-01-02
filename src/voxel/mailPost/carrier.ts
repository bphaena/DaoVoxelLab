/**
 * Mail carriers: the entity pack's bones and sculpts (CELL = 1/16, facing -Z) plus the way each one moves and
 * the volumes an interceptor can hit. Pure data and logic, no three.js / DOM imports.
 *
 * y = 0 is the ground under a perched bird or a standing horse; in flight the game moves the root and the figure
 * stays about its own middle. The same (def, t, state) always gives the same figure.
 */
import { CELL, sculptBone, type BoneDef, type EntityDef, type Vec3 } from '../entities/schema';
import { POSE_STRIDE, poseBones, poseFrame, type PoseClip } from '../entities/pose';

export interface ClipInfo {
  /** Length of one loop or of the whole action. */
  seconds: number;
  loop: boolean;
  /** Share of an action at which the load leaves the carrier. */
  releaseAt?: number;
  /** World units per second the motion is drawn for. */
  speed?: number;
  /** Which of the entity pack's clips runs underneath. Default 'idle'. */
  base?: PoseClip;
}

export interface CarrierState {
  clip: string;
  /** How far the clip has come, 0..1. Default: read off the clock. */
  k?: number;
  /** Banking only: 1 rolls to its own left, -1 to its right. Default 1. */
  side?: number;
  /** Clip being left, and how far the change has come (0..1, default 1). */
  from?: string;
  mix?: number;
  /** Offsets the clock so that a flock does not beat in step. */
  seed?: number;
}
export type CarrierInput = string | CarrierState;

/** One instant, as the animators see it. */
export interface Frame {
  t: number;
  clip: string;
  k: number;
  side: number;
}
/** Adds to a bone's offsets: rotation in radians, then translation in CELLS. */
export type AddPose = (bone: string, rx: number, ry?: number, rz?: number, x?: number, y?: number, z?: number) => void;

/** An oriented box in a bone's own space, world units. */
export interface HitBox {
  id: string;
  bone: string;
  at: Vec3;
  half: Vec3;
  /** True on the message itself: an interceptor who hits this takes the letter, not the bird. */
  load?: boolean;
}

export interface CarrierDef extends EntityDef {
  /** First one is the clip it rests in. */
  clips: Readonly<Record<string, ClipInfo>>;
  animate: (f: Frame, add: AddPose) => void;
  /** Bones (with all they carry) that do not show at this moment. */
  hides: (f: Frame) => readonly string[];
  hitboxes: readonly HitBox[];
  /** The bone that is the message: hide it once delivered or stolen, spawn the item at its place. */
  load: string;
  /** Upper limit for `glowFlux`. */
  glowBudget: number;
}

/** Entity fields no flying thing uses: it has no stride. */
export const FLYING = { category: 'beast', family: 'quadruped', gait: { leg: 0, thigh: 1, swing: 0, speed: 8 } } as const;

export const TAU = Math.PI * 2;
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smooth = (v: number): number => { const k = clamp01(v); return k * k * (3 - 2 * k); };
/** Sine of `freq` cycles per second, wrapped so that it is still exact after a week of uptime. */
export const wave = (t: number, freq: number, phase = 0): number => Math.sin(TAU * ((t * freq) % 1) + phase);
/** A value at its moments, eased between them. */
export function along(k: number, keys: readonly (readonly [k: number, value: number])[]): number {
  let i = 0;
  while (i < keys.length - 2 && k > keys[i + 1][0]) i++;
  const [a, from] = keys[i], [b, to] = keys[i + 1];
  return from + (to - from) * smooth((k - a) / (b - a));
}

// ============================================================================ posing

const stateOf = (i: CarrierInput): CarrierState => (typeof i === 'string' ? { clip: i } : i);

export function clipOf(def: CarrierDef, clip: string): ClipInfo {
  const c = def.clips[clip];
  if (!c) throw new Error(`'${def.id}' has no clip '${clip}' (it has ${Object.keys(def.clips).join(', ')})`);
  return c;
}

const timeOf = (t: number, s: CarrierState): number => t + (s.seed ?? 0) * 7.31;
function frameOf(def: CarrierDef, time: number, s: CarrierState, clip: string, k: number | undefined): Frame {
  return { t: time, clip, k: clamp01(k ?? (((time / clipOf(def, clip).seconds) % 1) + 1) % 1), side: Math.max(-1, Math.min(1, s.side ?? 1)) };
}

/** Every bone's offsets from its rest (POSE_STRIDE numbers each: rx, ry, rz, x, y, z), written into `out`. */
export function poseCarrier(def: CarrierDef, t: number, input: CarrierInput, out: Float32Array = new Float32Array(def.bones.length * POSE_STRIDE)): Float32Array {
  const s = stateOf(input), time = timeOf(t, s), mix = s.from === undefined ? 1 : smooth(s.mix ?? 1);
  const index = new Map(def.bones.map((b, i) => [b.id, i * POSE_STRIDE]));
  out.fill(0);
  const layer = new Float32Array(out.length);
  const lay = (clip: string, k: number | undefined, share: number): void => {
    if (share <= 0) return;
    const { base = 'idle', speed } = clipOf(def, clip);
    poseBones(def.bones, poseFrame(def, time, { clip: base, speed: base === 'walk' ? speed : undefined }), {}, layer);
    def.animate(frameOf(def, time, s, clip, k), (bone, rx, ry = 0, rz = 0, x = 0, y = 0, z = 0) => {
      const o = index.get(bone);
      if (o === undefined) throw new Error(`'${def.id}' has no bone '${bone}'`);
      [rx, ry, rz, x * CELL, y * CELL, z * CELL].forEach((v, i) => { layer[o + i] += v; });
    });
    for (let i = 0; i < out.length; i++) out[i] += layer[i] * share;
  };
  if (s.from !== undefined) lay(s.from, undefined, 1 - mix);
  lay(s.clip, s.k, mix);
  return out;
}

/** Bones that do not show in this state, the ones they carry included. A change of clip swaps them halfway. */
export function hiddenBones(def: CarrierDef, t: number, input: CarrierInput): Set<string> {
  const s = stateOf(input), leaving = s.from !== undefined && (s.mix ?? 1) < 0.5;
  const out = new Set(def.hides(frameOf(def, timeOf(t, s), s, leaving ? s.from! : s.clip, leaving ? undefined : s.k)));
  for (const b of def.bones) if (b.parent !== undefined && out.has(b.parent)) out.add(b.id);
  return out;
}

// ============================================================================ light

/** Self-lit surface: cells that glow, and their exposed area x level in world units squared. */
export function glowFlux(bones: readonly BoneDef[]): { cells: number; flux: number; peak: number } {
  const AROUND = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const;
  let cells = 0, flux = 0, peak = 0;
  for (const bone of bones) {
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
