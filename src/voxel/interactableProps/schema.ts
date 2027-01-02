/**
 * Fixtures: small articulated furniture with states (a candle burning down, a lid swinging open, a
 * Mahjong table filling with discards). Pure data, no three.js / DOM imports.
 *
 * A fixture is an entity-pack model (`BoneDef`s, 1/16-unit cells, facing -Z) plus two pure
 * functions of its state: which bones are on show, and how far each is from its rest transform.
 */
import { POSE_STRIDE } from '../entities/pose';
import { cachedMesh } from '../entities/mesher';
import { CELL, sculptBone, type BoneDef, type EntityDef, type Vec3 } from '../entities/schema';

/** Adds to one bone's offsets. Rotations in radians, positions in world units. */
export type AddPose = (bone: string, rot: Vec3, pos?: Vec3) => void;

export interface FixtureDef<S> extends EntityDef {
  /** 'wall' fixtures have their back on z = 0 and reach out along -Z; the rest stand on y = 0. */
  mount: 'floor' | 'wall';
  /** One of each look, for catalogs and tests. */
  looks: readonly S[];
  /** Is this bone drawn in this state? Every bone not mentioned is. */
  shows(bone: string, state: S): boolean;
  animate(t: number, state: S, add: AddPose): void;
  /** Strength of its real light, if it has one: 1 = the definition's full intensity. */
  light?(t: number, state: S): number;
  /** Upper limit for `glowFlux` in any state. */
  glowBudget: number;
}

/** Entity fields furniture has no use for: it does not walk. */
export const FURNITURE = { category: 'reference', family: 'cart', gait: { leg: 0, thigh: 1, swing: 0, speed: 1 } } as const;

const indexOf = new WeakMap<readonly BoneDef[], ReadonlyMap<string, number>>();
export function boneIndex(bones: readonly BoneDef[]): ReadonlyMap<string, number> {
  let map = indexOf.get(bones);
  if (!map) indexOf.set(bones, (map = new Map(bones.map((b, i) => [b.id, i]))));
  return map;
}

/** Writes every bone's offsets (POSE_STRIDE numbers each) for this instant into `out` and returns it. */
export function poseFixture<S>(def: FixtureDef<S>, t: number, state: S, out: Float32Array = new Float32Array(def.bones.length * POSE_STRIDE)): Float32Array {
  out.fill(0);
  const index = boneIndex(def.bones);
  def.animate(t, state, (bone, rot, pos) => {
    const i = index.get(bone);
    if (i === undefined) throw new Error(`'${def.id}' has no bone '${bone}'`);
    for (let k = 0; k < 3; k++) {
      out[i * POSE_STRIDE + k] += rot[k];
      if (pos) out[i * POSE_STRIDE + 3 + k] += pos[k];
    }
  });
  return out;
}

export const visibleBones = <S>(def: FixtureDef<S>, state: S): BoneDef[] => def.bones.filter((b) => def.shows(b.id, state));

/** Triangles drawn in this state. */
export const fixtureTriangles = <S>(def: FixtureDef<S>, state: S): number =>
  visibleBones(def, state).reduce((n, b) => n + (cachedMesh(b)?.quadCount ?? 0) * 2, 0);

const AROUND = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const;
/**
 * Self-lit surface times its level, in square units: what the night bloom has to cope with. For
 * scale, one town lantern block is 6 faces at level 1.4 = 8.4.
 */
export function glowFlux<S>(def: FixtureDef<S>, state: S): number {
  let flux = 0;
  for (const bone of visibleBones(def, state)) {
    const s = sculptBone(bone);
    s?.forEach((x, y, z, cell) => {
      if (cell.glow > 0) for (const [i, j, k] of AROUND) if (!s.has(x + i, y + j, z + k)) flux += cell.glow * CELL * CELL;
    });
  }
  return flux;
}

export const TAU = Math.PI * 2;
export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smooth = (v: number): number => { const k = clamp01(v); return k * k * (3 - 2 * k); };
/** Sine of `freq` cycles per second, wrapped so that it is still exact after a week of uptime. */
export const wave = (t: number, freq: number, phase = 0): number => Math.sin(TAU * ((t * freq) % 1) + phase);
/** Cells -> world units. */
export const cells = (x: number, y: number, z: number): Vec3 => [x * CELL, y * CELL, z * CELL];
