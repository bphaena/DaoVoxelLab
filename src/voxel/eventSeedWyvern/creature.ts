/**
 * The wyverns: the entity pack's bones and sculpts (CELL = 1/16, facing -Z, soles at y = 0) plus what a fight
 * needs from the model: action clips, hit volumes and weak points. Pure data and logic.
 *
 * Hit volumes and weak points ride on bones, so they go wherever a pose takes the figure. They are shapes
 * only: what a hit on one is worth belongs to the combat code.
 */
import { CELL, sculptBone, type BoneDef, type EntityDef, type Vec3 } from '../entities/schema';
import { POSE_STRIDE, poseBones, poseFrame } from '../entities/pose';

/** Young: perch, hover, dive_swoop, tail_whip, stagger. Broodmother: perch, hover, wing_gust, fire_breath, claw_rake, stagger. */
export type WyvernClip = 'perch' | 'hover' | 'dive_swoop' | 'tail_whip' | 'wing_gust' | 'fire_breath' | 'claw_rake' | 'stagger';

/** A clip is a loop, or an action that runs once from k = 0 to k = 1. */
export interface ClipInfo {
  /** Length of one loop or of the whole action. */
  seconds: number;
  loop: boolean;
  /** The loop an action starts from and returns to: on its feet or on the wing. */
  base: 'perch' | 'hover';
  /** Share of the action at which the blow lands or the breath leaves. */
  hitAt?: number;
}

export interface WyvernState {
  clip: WyvernClip;
  /** How far the clip has come, 0..1. Default: read off the clock. */
  k?: number;
  /** Clip being left (at its rest, k = 0, unless `fromK` says otherwise), and how far the change has come (0..1, default 1). */
  from?: WyvernClip;
  fromK?: number;
  mix?: number;
  /** Offsets the clock so that a flight does not beat in step. */
  seed?: number;
}
export type WyvernInput = WyvernClip | WyvernState;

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
  openIn: readonly WyvernClip[];
}

/** Bones that are only there for part of one clip (the fire of a breath). */
export interface Effect {
  bones: readonly string[];
  clip: WyvernClip;
  /** Shown while `from` <= k < `to`. */
  from: number;
  to: number;
}

export interface WyvernFrame {
  t: number;
  clip: WyvernClip;
  k: number;
}
/** Adds to a bone's offsets: rotation in radians, then translation in world units. */
export type AddPose = (bone: string, offsets: readonly number[]) => void;

export interface WyvernDef extends EntityDef {
  clips: Readonly<Partial<Record<WyvernClip, ClipInfo>>>;
  animate: (f: WyvernFrame, add: AddPose) => void;
  hitboxes: readonly HitBox[];
  weakPoints: readonly WeakPoint[];
  effects: readonly Effect[];
  /** Wing tip to wing tip with the wings spread, world units. */
  wingspan: number;
  /** Upper limit for `glowFlux` of the body, and of the body with every effect showing. */
  glowBudget: { body: number; effects: number };
}

export const TAU = Math.PI * 2;
export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smooth = (v: number): number => { const k = clamp01(v); return k * k * (3 - 2 * k); };
/** Sine of `freq` cycles per second, wrapped so that it is still exact after a week of uptime. */
export const wave = (t: number, freq: number, phase = 0): number => Math.sin(TAU * ((t * freq) % 1) + phase);

// ============================================================================ posing

const stateOf = (i: WyvernInput): WyvernState => (typeof i === 'string' ? { clip: i } : i);

export function clipOf(def: WyvernDef, clip: WyvernClip): ClipInfo {
  const c = def.clips[clip];
  if (!c) throw new Error(`'${def.id}' has no clip '${clip}' (it has ${Object.keys(def.clips).join(', ')})`);
  return c;
}

const timeOf = (s: WyvernState, t: number): number => t + (s.seed ?? 0) * 7.31;
const shareOf = (def: WyvernDef, clip: WyvernClip, k: number | undefined, time: number): number => clamp01(k ?? (((time / clipOf(def, clip).seconds) % 1) + 1) % 1);

/** Every bone's offsets (POSE_STRIDE numbers each: rx, ry, rz, x, y, z), written into `out`. A pure function of (def, t, state). */
export function poseWyvern(def: WyvernDef, t: number, input: WyvernInput, out: Float32Array = new Float32Array(def.bones.length * POSE_STRIDE)): Float32Array {
  const s = stateOf(input), time = timeOf(s, t);
  poseBones(def.bones, poseFrame(def, t, { clip: 'idle', seed: s.seed }), {}, out);
  const index = new Map(def.bones.map((b, i) => [b.id, i * POSE_STRIDE]));
  const play = (clip: WyvernClip, k: number | undefined, share: number): void => {
    const at = shareOf(def, clip, k, time);
    if (share > 0) def.animate({ t: time, clip, k: at }, (bone, offsets) => {
      const o = index.get(bone);
      if (o === undefined) throw new Error(`'${def.id}' has no bone '${bone}'`);
      offsets.forEach((v, i) => { out[o + i] += v * share; });
    });
  };
  const mix = s.from === undefined ? 1 : smooth(s.mix ?? 1);
  if (s.from !== undefined) play(s.from, s.fromK ?? 0, 1 - mix);
  play(s.clip, s.k, mix);
  return out;
}

/** Bones that do not show in this state. */
export function hiddenBones(def: WyvernDef, t: number, input: WyvernInput): Set<string> {
  const s = stateOf(input), k = shareOf(def, s.clip, s.k, timeOf(s, t)), full = s.from === undefined || (s.mix ?? 1) > 0.5;
  return new Set(def.effects.filter((e) => !(full && e.clip === s.clip && k >= e.from && k < e.to)).flatMap((e) => e.bones));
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

/** The body without its effects, and what the effects add when they all show. */
export function wyvernGlow(def: WyvernDef): { body: number; effects: number; peak: number } {
  const fx = new Set(def.effects.flatMap((e) => e.bones));
  const body = glowFlux(def.bones.filter((b) => !fx.has(b.id))), all = glowFlux(def.bones);
  return { body: body.flux, effects: all.flux, peak: all.peak };
}
