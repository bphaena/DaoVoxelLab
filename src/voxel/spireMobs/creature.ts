/**
 * The Dragon Spire's guardians: the entity pack's bones and sculpts (CELL = 1/16, facing -Z, soles at y = 0)
 * plus what a fight needs from the model: clips, body volumes, striking volumes and weak points. Pure data and logic.
 *
 * Every mob is posed by a `stance`: plain numbers that read like stage directions (where the hands are, where
 * the spear points). Stances blend as numbers and only then become bone rotations, so no blend can twist a limb.
 * Volumes ride on bones. They are shapes only: what a hit on one is worth belongs to the combat code.
 */
import { CELL, sculptBone, type BoneDef, type EntityDef, type Vec3 } from '../entities/schema';
import { POSE_STRIDE, poseBones, poseFrame } from '../entities/pose';
import { TAU, clamp, lerp, smooth, type V3 } from './math';

export interface ClipInfo {
  /** Length of one loop or of the whole action. */
  seconds: number;
  loop: boolean;
  /** Actions: the share of the clip during which the coiled, readable warning pose is held. */
  tell?: readonly [from: number, to: number];
  /** Share at which the blow lands, the flame leaves the throat, the rune fires or the wraith is gone. */
  hitAt?: number;
  /** Actions that end in a held pose: the clip that goes on from exactly there. */
  next?: string;
  /** Loops that cover ground: world units per second at which the feet do not slide. */
  speed?: number;
  /** Actions that cover ground: how far the game carries the root forward, and when. The clip itself stays in place. */
  travel?: { distance: number; from: number; to: number };
}

export interface MobState {
  clip: string;
  /** How far the clip has come, 0..1. Default: read off the clock. */
  k?: number;
  /** Clip being left (at its rest, k = 0, unless `fromK` says otherwise), and how far the change has come (0..1, default 1). */
  from?: string;
  fromK?: number;
  mix?: number;
  /** Offsets the clock so that a patrol does not move in step. */
  seed?: number;
}
export type MobInput = string | MobState;

/** An oriented box in a bone's own space, world units. */
export interface HitBox {
  id: string;
  bone: string;
  at: Vec3;
  half: Vec3;
}
/** A box that hurts, and when: one clip, from one share of it to another. */
export interface Strike extends HitBox {
  clip: string;
  from: number;
  to: number;
}
/** A ball in a bone's own space, and the clips that bare it. */
export interface WeakPoint {
  id: string;
  bone: string;
  at: Vec3;
  radius: number;
  openIn: readonly string[];
}

export interface Frame {
  t: number;
  clip: string;
  k: number;
}

/** Any tree of numbers. */
export type Numbers = number | readonly Numbers[] | { readonly [name: string]: Numbers };
/** What a pose does to one bone: its rotation (Euler XYZ), and how far it leaves its pivot, in cells. */
export interface Placed {
  rot: V3;
  move?: V3;
}
export type Figure = Map<string, Placed>;

export interface MobDef extends EntityDef {
  /** Spire storey it guards, 1-4. */
  floor: 1 | 2 | 3 | 4;
  /** First one is the clip it rests in. */
  clips: Readonly<Record<string, ClipInfo>>;
  figure: (now: Frame, before: Frame | null, mix: number) => Figure;
  /** Bones (with all they carry) that do not show at this moment. */
  hides: (f: Frame) => readonly string[];
  hitboxes: readonly HitBox[];
  strikes: readonly Strike[];
  weakPoints: readonly WeakPoint[];
  /** Upper limit for `glowFlux` with every effect showing. */
  glowBudget: number;
}

export interface MobSpec<S> extends Omit<MobDef, 'figure' | 'category' | 'gait' | 'hides'> {
  hides?: MobDef['hides'];
  stance: (f: Frame) => S;
  solve: (s: S, t: number) => Figure;
}

const mixOf = (a: unknown, b: unknown, k: number): unknown =>
  typeof a === 'number' ? lerp(a, b as number, k)
    : Array.isArray(a) ? a.map((v, i) => mixOf(v, (b as unknown[])[i], k))
      : Object.fromEntries(Object.entries(a as object).map(([n, v]) => [n, mixOf(v, (b as Record<string, unknown>)[n], k)]));
export const blend = <S>(a: S, b: S, k: number): S => (k <= 0 ? a : k >= 1 ? b : mixOf(a, b, k) as S);

/** How one key stance is reached from the one before: eased, whipped (slow then violent), or braked. */
export type Ease = 'ease' | 'snap' | 'brake' | 'even';
const EASE: Record<Ease, (k: number) => number> = { ease: smooth, snap: (k) => k ** 2.4, brake: (k) => 1 - (1 - k) ** 2.6, even: (k) => k };
export type Key<S> = readonly [k: number, stance: S, how?: Ease];
/** Stances at their moments. */
export function along<S>(keys: readonly Key<S>[], k: number): S {
  let i = 0;
  while (i < keys.length - 2 && k > keys[i + 1][0]) i++;
  const [a, from] = keys[i], [b, to, how = 'ease'] = keys[i + 1];
  return blend(from, to, EASE[how](clamp((k - a) / (b - a), 0, 1)));
}

/**
 * Close a spec over its stance type, and bake the first clip's opening stance into the bones as their rest,
 * so that the plain `EntityRig` also shows the figure standing.
 */
export function defineMob<S>(spec: MobSpec<S>): MobDef {
  const { stance, solve, hides = () => [], ...rest } = spec;
  const home = solve(stance({ t: 0, clip: Object.keys(spec.clips)[0], k: 0 }), 0);
  const bones = spec.bones.map((b): BoneDef => {
    const p = home.get(b.id), m = p?.move;
    return p ? { ...b, rest: p.rot, at: m ? [b.at[0] + m[0] * CELL, b.at[1] + m[1] * CELL, b.at[2] + m[2] * CELL] : b.at } : b;
  });
  const figure: MobDef['figure'] = (now, before, mix) => {
    const s = before ? blend(stance(before), stance(now), mix) : stance(now), out = solve(s, now.t);
    for (const [id, p] of out) {
      const h = home.get(id);
      if (!h) throw new Error(`'${spec.id}' poses '${id}' only sometimes`);
      out.set(id, { rot: [p.rot[0] - h.rot[0], p.rot[1] - h.rot[1], p.rot[2] - h.rot[2]], move: [0, 1, 2].map((i) => (p.move?.[i] ?? 0) - (h.move?.[i] ?? 0)) as V3 });
    }
    return out;
  };
  return { ...rest, bones, category: 'faction', gait: { leg: 0, thigh: 1, swing: 0, speed: 1 }, figure, hides };
}

// ============================================================================ posing

const stateOf = (i: MobInput): MobState => (typeof i === 'string' ? { clip: i } : i);

export function clipOf(def: MobDef, clip: string): ClipInfo {
  const c = def.clips[clip];
  if (!c) throw new Error(`'${def.id}' has no clip '${clip}' (it has ${Object.keys(def.clips).join(', ')})`);
  return c;
}
/** The loop an action leaves from and returns to. */
export const restClip = (def: MobDef): string => Object.keys(def.clips).find((c) => c !== 'dormant_statue')!;

const frameOf = (def: MobDef, time: number, clip: string, k: number | undefined): Frame => ({ t: time, clip, k: clamp(k ?? (((time / clipOf(def, clip).seconds) % 1) + 1) % 1, 0, 1) });

/** Every bone's offsets from its rest (POSE_STRIDE numbers each: rx, ry, rz, x, y, z), written into `out`. A pure function of (def, t, state). */
export function poseMob(def: MobDef, t: number, input: MobInput, out: Float32Array = new Float32Array(def.bones.length * POSE_STRIDE)): Float32Array {
  const s = stateOf(input), time = t + (s.seed ?? 0) * 7.31;
  // Cloth sway only: the bones carry no gait roles.
  poseBones(def.bones, poseFrame(def, t, { clip: 'idle', seed: s.seed }), {}, out);
  const before = s.from === undefined ? null : frameOf(def, time, s.from, s.fromK ?? 0);
  const fig = def.figure(frameOf(def, time, s.clip, s.k), before, smooth(s.mix ?? 1));
  let seen = 0;
  def.bones.forEach((b, i) => {
    const p = fig.get(b.id), o = i * POSE_STRIDE;
    if (!p) return;
    seen++;
    for (let c = 0; c < 3; c++) { out[o + c] += p.rot[c]; out[o + 3 + c] += (p.move?.[c] ?? 0) * CELL; }
  });
  if (seen !== fig.size) throw new Error(`'${def.id}' poses a bone it does not have`);
  return out;
}

/** Bones that do not show in this state, the ones they carry included. */
export function hiddenBones(def: MobDef, t: number, input: MobInput): Set<string> {
  const s = stateOf(input), time = t + (s.seed ?? 0) * 7.31, arrived = s.from === undefined || (s.mix ?? 1) >= 0.5;
  const out = new Set(def.hides(arrived ? frameOf(def, time, s.clip, s.k) : frameOf(def, time, s.from!, s.fromK ?? 0)));
  for (const b of def.bones) if (b.parent !== undefined && out.has(b.parent)) out.add(b.id);
  return out;
}

/** The striking volumes that are live at this moment. */
export const liveStrikes = (def: MobDef, clip: string, k: number): readonly Strike[] => def.strikes.filter((s) => s.clip === clip && k >= s.from && k <= s.to);

/** How far along its `travel` an action has carried the root by `k`, world units. */
export function travelled(def: MobDef, clip: string, k: number): number {
  const v = clipOf(def, clip).travel;
  return v ? v.distance * clamp((k - v.from) / (v.to - v.from), 0, 1) : 0;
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

// ============================================================================ walking

/**
 * One foot of a walk at `phase` (in cycles): planted for `duty` of it while the ground passes under at an even
 * pace, then lifted and brought forward. Returns z, height and toe pitch for a stride of `stride` cells.
 */
export function footfall(phase: number, stride: number, lift: number, duty: number): { z: number; y: number; pitch: number } {
  const p = ((phase % 1) + 1) % 1;
  if (p < duty) return { z: lerp(-stride / 2, stride / 2, p / duty), y: 0, pitch: 0 };
  const q = (p - duty) / (1 - duty), arc = Math.sin(Math.PI * q);
  return { z: lerp(stride / 2, -stride / 2, smooth(q)), y: lift * arc, pitch: lerp(-0.45, 0.25, q) * arc };
}
/** World units per second at which that walk does not slide, for a model drawn at `scale`. */
export const walkSpeed = (stride: number, duty: number, seconds: number, scale: number): number => (stride * CELL * scale) / (duty * seconds);
export const circle = (phase: number): number => Math.sin(TAU * phase);
