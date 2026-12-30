/**
 * Bone mesher: turns a Sculpt into flat typed arrays. Pure, no three.js / DOM imports.
 *
 * Only faces touching an empty cell are emitted. Every vertex carries baked ambient occlusion in
 * its LINEAR colour, like the chunk mesher. Faces are merged greedily, but only in directions
 * where the occlusion (and the light spilled by glowing neighbours) is constant, so the shading is
 * identical to an unmerged mesh at a fraction of the triangles. The per-cell grain is added in the
 * shader from `cell`, because baking it would stop faces from merging.
 */
import { CELL, sculptBone, type BoneDef, type Cell } from './schema';

export interface BoneMesh {
  /** World units, relative to the bone's pivot. */
  positions: Float32Array;
  normals: Float32Array;
  /** Linear rgb with occlusion and the bone's fade baked in. */
  colors: Float32Array;
  /** Self-lit strength per vertex. */
  emissive: Float32Array;
  /** Lattice coordinates, for the shader's per-cell grain. */
  cell: Float32Array;
  indices: Uint16Array;
  quadCount: number;
}

/** Brightness of a corner with 0..3 free neighbours (0 = fully tucked in). */
export const AO_CURVE = [0.5, 0.68, 0.84, 1] as const;
/** Share of a glowing cell's level that spills onto the vertices touching it. */
const SPILL = 0.3;

/** Per face, in FACES order: normal and the two in-plane axes, with u x v = normal. */
const FRAMES = [
  { n: [1, 0, 0], u: 1, v: 2 }, { n: [-1, 0, 0], u: 2, v: 1 },
  { n: [0, 1, 0], u: 2, v: 0 }, { n: [0, -1, 0], u: 0, v: 2 },
  { n: [0, 0, 1], u: 0, v: 1 }, { n: [0, 0, -1], u: 1, v: 0 },
] as const;
/** Quad corners, counter-clockwise seen from outside. */
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;

export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

interface Face {
  cell: Cell;
  ao: number[];
  spill: number[];
}

const sameCorner = (f: Face, a: number, b: number): boolean => f.ao[a] === f.ao[b] && f.spill[a] === f.spill[b];
const flatAlongU = (f: Face): boolean => sameCorner(f, 0, 1) && sameCorner(f, 3, 2);
const flatAlongV = (f: Face): boolean => sameCorner(f, 0, 3) && sameCorner(f, 1, 2);
function sameFace(a: Face | null, b: Face): boolean {
  if (!a || a.cell.color !== b.cell.color || a.cell.glow !== b.cell.glow) return false;
  for (let i = 0; i < 4; i++) if (a.ao[i] !== b.ao[i] || a.spill[i] !== b.spill[i]) return false;
  return true;
}

export function meshBone(bone: BoneDef): BoneMesh | null {
  const s = sculptBone(bone);
  if (!s) return null;
  const { min, max } = s.bounds();
  const [sx, sy, sz] = bone.shift ?? [0, 0, 0], scale = bone.scale ?? [1, 1, 1];
  const off = [sx - (s.oddX ? 0.5 : 0), sy - (s.oddY ? 0.5 : 0), sz - (s.oddZ ? 0.5 : 0)];
  const fade = bone.fade ?? 1, height = max[1] + 1 - min[1];
  const pos: number[] = [], nor: number[] = [], col: number[] = [], emi: number[] = [], lat: number[] = [], idx: number[] = [];

  const blocks = (p: readonly number[]): number => {
    const c = s.get(p[0], p[1], p[2]);
    return c && c.glow === 0 ? 1 : 0;
  };
  const glowAt = (p: readonly number[]): number => s.get(p[0], p[1], p[2])?.glow ?? 0;

  for (let f = 0; f < 6; f++) {
    const { n, u, v } = FRAMES[f];
    const w = 3 - u - v, nu = max[u] - min[u] + 1, nv = max[v] - min[v] + 1;
    for (let layer = min[w]; layer <= max[w]; layer++) {
      const mask: (Face | null)[] = new Array(nu * nv).fill(null);
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
        const p = [0, 0, 0];
        p[w] = layer; p[u] = min[u] + i; p[v] = min[v] + j;
        const own = s.get(p[0], p[1], p[2]);
        if (!own) continue;
        const open = [p[0] + n[0], p[1] + n[1], p[2] + n[2]];
        if (s.has(open[0], open[1], open[2])) continue;
        const cell = s.facePaint(p[0], p[1], p[2], f) ?? own;
        const ao: number[] = [], spill: number[] = [];
        for (const [su, sv] of CORNERS) {
          const a = [...open], b = [...open], d = [...open];
          a[u] += su; b[v] += sv; d[u] += su; d[v] += sv;
          const sa = blocks(a), sb = blocks(b);
          ao.push(cell.glow > 0 ? 3 : sa && sb ? 0 : 3 - sa - sb - blocks(d));
          spill.push(cell.glow > 0 ? cell.glow : SPILL * Math.max(glowAt(a), glowAt(b), glowAt(d)));
        }
        mask[i + j * nu] = { cell, ao, spill };
      }
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
        const face = mask[i + j * nu];
        if (!face) continue;
        let du = 1, dv = 1;
        if (flatAlongU(face)) while (i + du < nu && sameFace(mask[i + du + j * nu], face)) du++;
        if (flatAlongV(face)) {
          grow: while (j + dv < nv) {
            for (let k = 0; k < du; k++) if (!sameFace(mask[i + k + (j + dv) * nu], face)) break grow;
            dv++;
          }
        }
        for (let b = 0; b < dv; b++) for (let a = 0; a < du; a++) mask[i + a + (j + b) * nu] = null;

        const { color, glow } = face.cell;
        const rgb = [srgbToLinear(((color >> 16) & 255) / 255), srgbToLinear(((color >> 8) & 255) / 255), srgbToLinear((color & 255) / 255)];
        const base = pos.length / 3;
        for (let c = 0; c < 4; c++) {
          const p = [0, 0, 0];
          p[w] = layer + (n[w] > 0 ? 1 : 0);
          p[u] = min[u] + i + (CORNERS[c][0] > 0 ? du : 0);
          p[v] = min[v] + j + (CORNERS[c][1] > 0 ? dv : 0);
          const light = AO_CURVE[face.ao[c]] * (glow > 0 ? 1 : fade + ((1 - fade) * (p[1] - min[1])) / height);
          for (let k = 0; k < 3; k++) {
            pos.push((p[k] + off[k]) * CELL * scale[k]);
            nor.push(n[k]);
            col.push(rgb[k] * light);
            lat.push(p[k]);
          }
          emi.push(face.spill[c]);
        }
        // Split along the diagonal that keeps the occlusion gradient symmetric.
        if (face.ao[0] + face.ao[2] >= face.ao[1] + face.ao[3]) idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
        else idx.push(base + 1, base + 2, base + 3, base + 1, base + 3, base);
      }
    }
  }
  if (pos.length / 3 > 65535) throw new Error(`bone '${bone.id}' has too many vertices`);
  return {
    positions: Float32Array.from(pos),
    normals: Float32Array.from(nor),
    colors: Float32Array.from(col),
    emissive: Float32Array.from(emi),
    cell: Float32Array.from(lat),
    indices: Uint16Array.from(idx),
    quadCount: idx.length / 6,
  };
}

const meshCache = new WeakMap<BoneDef, BoneMesh | null>();
/** Bone meshes are pure functions of their definition, so each is built once. */
export function cachedMesh(bone: BoneDef): BoneMesh | null {
  let m = meshCache.get(bone);
  if (m === undefined) meshCache.set(bone, (m = meshBone(bone)));
  return m;
}

export const trianglesOf = (bones: readonly BoneDef[]): number => bones.reduce((sum, b) => sum + (cachedMesh(b)?.quadCount ?? 0) * 2, 0);
