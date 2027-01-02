/**
 * The storm creatures: the entity pack's bones and sculpts (CELL = 1/16, facing -Z, feet side at y = 0)
 * plus what a fight needs from the model: action clips, hit volumes and weak points. Pure data and logic.
 *
 * Hit volumes and weak points ride on bones, so they go wherever a pose takes the figure. They are shapes
 * only: what a hit on one is worth belongs to the combat code.
 */
import { CELL, sculptBone, type BoneDef, type EntityDef, type Vec3 } from '../entities/schema';
import { POSE_STRIDE, poseBones, poseFrame } from '../entities/pose';
import type { Sculpt, Tone } from '../entities/schema';

/**
 * Elemental: idle, dash, cast, stagger. Thunder God: hover, slam, barrage, stagger.
 * A clip is a loop, or an action that runs once from k = 0 to k = 1.
 */
export type StormClip = 'idle' | 'dash' | 'cast' | 'hover' | 'slam' | 'barrage' | 'stagger';

export interface ClipInfo {
  /** Length of one loop or of the whole action. */
  seconds: number;
  loop: boolean;
  /** Share of the action at which the blow lands or the bolt leaves. */
  hitAt?: number;
}

export interface StormState {
  clip: StormClip;
  /** How far the clip has come, 0..1. Default: read off the clock. */
  k?: number;
  /** Clip being left (at its rest, k = 0, unless `fromK` says otherwise), and how far the change has come (0..1, default 1). */
  from?: StormClip;
  fromK?: number;
  mix?: number;
  /** Offsets the clock so that a pack does not move in step. */
  seed?: number;
}
export type StormInput = StormClip | StormState;

/** An oriented box in a bone's own space, world units. */
export interface HitBox {
  id: string;
  bone: string;
  at: Vec3;
  half: Vec3;
}

/** A ball in a bone's own space, and the clips that bare it. */
export interface WeakPoint {
  id: string;
  bone: string;
  at: Vec3;
  radius: number;
  openIn: readonly StormClip[];
}

export interface StormFrame {
  t: number;
  clip: StormClip;
  k: number;
}
/** Adds to a bone's offsets: rotation in radians, then translation in world units. */
export type AddPose = (bone: string, rx: number, ry?: number, rz?: number, x?: number, y?: number, z?: number) => void;

export interface StormDef extends EntityDef {
  clips: Readonly<Partial<Record<StormClip, ClipInfo>>>;
  animate: (f: StormFrame, add: AddPose) => void;
  hitboxes: readonly HitBox[];
  weakPoints: readonly WeakPoint[];
  /** Upper limit for `glowFlux`. */
  glowBudget: number;
}

export const TAU = Math.PI * 2;
export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smooth = (v: number): number => { const k = clamp01(v); return k * k * (3 - 2 * k); };
/** 0 before `a`, 1 after `b`, eased between. */
export const ramp = (k: number, a: number, b: number): number => smooth((k - a) / (b - a));
/** Sine of `freq` cycles per second, wrapped so that it is still exact after a week of uptime. */
export const wave = (t: number, freq: number, phase = 0): number => Math.sin(TAU * ((t * freq) % 1) + phase);
/** -1..1, jumping to a new value `rate` times a second: what makes an arc crackle instead of glide. */
export function crackle(t: number, rate: number, seed: number): number {
  const n = Math.floor(t * rate) % 4096;
  let h = (Math.imul(n + 1, 374761393) + Math.imul(seed + 7, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 2147483648 - 1;
}

// ============================================================================ posing

const stateOf = (i: StormInput): StormState => (typeof i === 'string' ? { clip: i } : i);

export function clipOf(def: StormDef, clip: StormClip): ClipInfo {
  const c = def.clips[clip];
  if (!c) throw new Error(`'${def.id}' has no clip '${clip}' (it has ${Object.keys(def.clips).join(', ')})`);
  return c;
}

/** Every bone's offsets (POSE_STRIDE numbers each: rx, ry, rz, x, y, z), written into `out`. A pure function of (def, t, state). */
export function poseStorm(def: StormDef, t: number, input: StormInput, out: Float32Array = new Float32Array(def.bones.length * POSE_STRIDE)): Float32Array {
  const s = stateOf(input), time = t + (s.seed ?? 0) * 7.31;
  poseBones(def.bones, poseFrame(def, t, { clip: 'idle', seed: s.seed }), {}, out);
  const index = new Map(def.bones.map((b, i) => [b.id, i * POSE_STRIDE]));
  const play = (clip: StormClip, k: number | undefined, share: number): void => {
    const info = clipOf(def, clip), at = k ?? (((time / info.seconds) % 1) + 1) % 1;
    if (share > 0) def.animate({ t: time, clip, k: clamp01(at) }, (bone, rx, ry = 0, rz = 0, x = 0, y = 0, z = 0) => {
      const o = index.get(bone);
      if (o === undefined) throw new Error(`'${def.id}' has no bone '${bone}'`);
      [rx, ry, rz, x, y, z].forEach((v, i) => { out[o + i] += v * share; });
    });
  };
  const mix = s.from === undefined ? 1 : smooth(s.mix ?? 1);
  if (s.from !== undefined) play(s.from, s.fromK ?? 0, 1 - mix);
  play(s.clip, s.k, mix);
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

// ============================================================================ sculpting

export type Point = readonly [number, number, number];

/** A tapering line through `points`, in cells. `tone(k)` paints by the distance covered, 0..1. */
export function stroke(s: Sculpt, points: readonly Point[], w0: number, w1: number, tone: (k: number) => Tone): Sculpt {
  const legs = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1], p[2] - points[i][2]));
  const total = legs.reduce((a, b) => a + b, 0);
  let gone = 0;
  legs.forEach((len, i) => {
    const a = points[i], b = points[i + 1], steps = Math.max(1, Math.ceil(len * 2));
    for (let n = 0; n <= steps; n++) {
      const j = n / steps, k = (gone + len * j) / total, w = Math.max(1, Math.round(w0 + (w1 - w0) * k));
      const lo = [0, 1, 2].map((c) => Math.round(a[c] + (b[c] - a[c]) * j - (w - 1) / 2));
      s.box(lo[0], lo[0] + w - 1, lo[1], lo[1] + w - 1, lo[2], lo[2] + w - 1, tone(k));
    }
    gone += len;
  });
  return s;
}

/**
 * A ring of lightning round the y axis: a broken zigzag of `n` strokes at radius `r` cells. Strokes named
 * in `gaps` are missing, which is what makes its turning visible.
 */
export function arcRing(s: Sculpt, r: number, n: number, jag: number, seed: number, gaps: readonly number[], tone: (k: number) => Tone, flat: 'y' | 'z' = 'y'): Sculpt {
  const vertex = (i: number): Point => {
    const m = i % n, a = (m / n) * TAU, out = r + jag * crackle(m, 1, seed), up = jag * 0.9 * crackle(m, 1, seed + 50) + (m % 2 ? jag * 0.5 : -jag * 0.5);
    return flat === 'y' ? [Math.cos(a) * out, up, Math.sin(a) * out] : [Math.cos(a) * out, Math.sin(a) * out, 0];
  };
  for (let i = 0; i < n; i++) if (!gaps.includes(i)) stroke(s, [vertex(i), vertex(i + 1)], 1, 1, () => tone(i / n));
  return s;
}
