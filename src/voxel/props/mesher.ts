/**
 * Micro-mesher: turns a MicroGrid into flat typed arrays. Pure, no three.js / DOM imports.
 *
 * Only faces that touch an empty cell are emitted. Each vertex carries baked ambient occlusion,
 * and each cell a slight brightness jitter, both multiplied into `colors` (LINEAR rgb, like the
 * chunk mesher). Glowing cells are never occluded, and they spill a little light on the faces
 * around them so a firebox or a candle lights its own housing.
 *
 * Positions are in world units: the grid's minimum corner is at 0,0,0 and one cell is 0.25.
 */
import { MICRO, hash, type MicroGrid } from './schema';

export interface MicroMesh {
  positions: Float32Array;
  normals: Float32Array;
  /** Linear rgb, with occlusion and jitter baked in. */
  colors: Float32Array;
  /** Self-lit strength per vertex: the cell's own glow, or light spilled from a glowing neighbour. */
  emissive: Float32Array;
  indices: Uint32Array;
  quadCount: number;
}

export interface MesherOptions {
  /** Treat the ground under y = 0 as an occluder, which seats the prop on the floor. Default true. */
  grounded?: boolean;
  /** Per-cell brightness jitter, +/-. Default 0.05. */
  jitter?: number;
}

/** Brightness of a corner with 0..3 occluded neighbours free (0 = fully tucked in). */
export const AO_CURVE = [0.42, 0.64, 0.83, 1] as const;
/** Share of a glowing cell's level that spills onto the vertices touching it. */
const SPILL = 0.32;

/** Per face, in FACES order: normal and the two in-plane axes, with u x v = normal. */
const FRAMES: readonly { n: readonly number[]; u: readonly number[]; v: readonly number[] }[] = [
  { n: [1, 0, 0], u: [0, 1, 0], v: [0, 0, 1] },
  { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
  { n: [0, 1, 0], u: [0, 0, 1], v: [1, 0, 0] },
  { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
  { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
  { n: [0, 0, -1], u: [0, 1, 0], v: [1, 0, 0] },
];
/** Quad corners, counter-clockwise seen from outside. */
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;

export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function meshMicroGrid(grid: MicroGrid, options: MesherOptions = {}): MicroMesh {
  const { grounded = true, jitter = 0.05 } = options;
  const pos: number[] = [], nor: number[] = [], col: number[] = [], emi: number[] = [], idx: number[] = [];

  const blocks = (x: number, y: number, z: number): boolean => (y < 0 ? grounded : grid.has(x, y, z) && grid.glowAt(x, y, z) === 0);

  const ao = [0, 0, 0, 0];
  grid.forEach((x, y, z, color, level) => {
    const cell = grid.index(x, y, z);
    const shade = level > 0 ? 1 : 1 + (hash(x, y, z, 11) - 0.5) * 2 * jitter;
    for (let f = 0; f < 6; f++) {
      const { n, u, v } = FRAMES[f];
      const ax = x + n[0], ay = y + n[1], az = z + n[2];
      if (grid.has(ax, ay, az)) continue;
      const hex = grid.facePaint.get(cell * 6 + f) ?? color;
      const r = srgbToLinear(((hex >> 16) & 255) / 255), g = srgbToLinear(((hex >> 8) & 255) / 255), b = srgbToLinear((hex & 255) / 255);
      const base = pos.length / 3;
      for (let c = 0; c < 4; c++) {
        const [su, sv] = CORNERS[c];
        // The three cells beside this corner, in the open layer in front of the face.
        const s1x = ax + u[0] * su, s1y = ay + u[1] * su, s1z = az + u[2] * su;
        const s2x = ax + v[0] * sv, s2y = ay + v[1] * sv, s2z = az + v[2] * sv;
        const dx = s1x + v[0] * sv, dy = s1y + v[1] * sv, dz = s1z + v[2] * sv;
        const s1 = blocks(s1x, s1y, s1z), s2 = blocks(s2x, s2y, s2z);
        ao[c] = s1 && s2 ? 0 : 3 - (s1 ? 1 : 0) - (s2 ? 1 : 0) - (blocks(dx, dy, dz) ? 1 : 0);
        if (level > 0) ao[c] = 3;
        const light = shade * AO_CURVE[ao[c]];
        const spill = level > 0 ? level : SPILL * Math.max(grid.glowAt(s1x, s1y, s1z), grid.glowAt(s2x, s2y, s2z), grid.glowAt(dx, dy, dz));
        pos.push(
          (x + 0.5 + 0.5 * (n[0] + u[0] * su + v[0] * sv)) * MICRO,
          (y + 0.5 + 0.5 * (n[1] + u[1] * su + v[1] * sv)) * MICRO,
          (z + 0.5 + 0.5 * (n[2] + u[2] * su + v[2] * sv)) * MICRO,
        );
        nor.push(n[0], n[1], n[2]);
        col.push(Math.min(1, r * light), Math.min(1, g * light), Math.min(1, b * light));
        emi.push(spill);
      }
      // Split along the diagonal that keeps the occlusion gradient symmetric.
      if (ao[0] + ao[2] >= ao[1] + ao[3]) idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      else idx.push(base + 1, base + 2, base + 3, base + 1, base + 3, base);
    }
  });

  return {
    positions: Float32Array.from(pos),
    normals: Float32Array.from(nor),
    colors: Float32Array.from(col),
    emissive: Float32Array.from(emi),
    indices: Uint32Array.from(idx),
    quadCount: idx.length / 6,
  };
}
