/**
 * ChunkMesher — pure greedy mesher with per-vertex ambient occlusion.
 *
 * No three.js / DOM imports, so it runs in Vitest. For one 16^3 chunk it produces two
 * sets of typed arrays (opaque + water). Quads are merged only when the block id AND the
 * four corner AO values are identical; with matching AO signatures the shared corners are
 * guaranteed equal, so a merged quad shades exactly like the unmerged voxels would.
 *
 * Vertex layout (world-space positions, so chunk meshes sit at the scene origin):
 *   position (3) · normal (3) · color (3, LINEAR rgb) · data (3: emissive, tile + variance, ao 0..1)
 *
 * Per-voxel colour weathering is NOT baked here (it would break merging); the chunk
 * material hashes floor(worldPos - normal*0.5) in the fragment shader and uses the
 * variance as the jitter amount. The same float carries the face's tile code
 * (`tileCode + 0.25 + variance`, see `textures/blockTiles.ts`): no extra attribute.
 */
import { BLOCKS, BLOCK_COUNT, BlockId, FOLIAGE, OPAQUE } from './blocks';
import { BLOCK_TILE_PACKED, FACE_BOTTOM, FACE_SIDE, FACE_TOP } from './textures/blockTiles';
import { CHUNK_SIZE, type VoxelWorld } from './VoxelWorld';

export interface MeshArrays {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  /** x = emissive strength, y = tile code + 0.25 + colour variance (`packTile`), z = ambient occlusion (0 dark .. 1 open). */
  data: Float32Array;
  indices: Uint32Array;
  quadCount: number;
}

export interface ChunkMeshData {
  opaque: MeshArrays;
  water: MeshArrays;
}

/** How far the water surface sits below the top of its voxel. */
export const WATER_SURFACE_DROP = 0.14;

// ---------------------------------------------------------------------------- palette tables

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** Linear-space rgb of a block's side/bottom faces and top face (index = id*3). */
export const BLOCK_LINEAR = new Float32Array(BLOCK_COUNT * 3);
export const BLOCK_TOP_LINEAR = new Float32Array(BLOCK_COUNT * 3);
const BLOCK_EMISSIVE = new Float32Array(BLOCK_COUNT);
const IS_WATER = new Uint8Array(BLOCK_COUNT);

/**
 * Render-side albedo gain for the very darkest palette entries. Slate roofs are a main
 * running surface, and at their raw albedo (~0.05) they render as flat black even in
 * direct golden-hour sun — the gain keeps them dark slate but lets light and AO read.
 */
const RENDER_GAIN: Partial<Record<BlockId, number>> = {
  [BlockId.RoofSlate]: 2.1,
  [BlockId.RoofRidge]: 1.9,
  [BlockId.WoodDark]: 1.3,
  [BlockId.PineLeaves]: 1.25,
};

for (let id = 0; id < BLOCK_COUNT; id++) {
  const b = BLOCKS[id];
  const top = b.topColor ?? b.color;
  BLOCK_LINEAR[id * 3] = srgbToLinear(((b.color >> 16) & 255) / 255);
  BLOCK_LINEAR[id * 3 + 1] = srgbToLinear(((b.color >> 8) & 255) / 255);
  BLOCK_LINEAR[id * 3 + 2] = srgbToLinear((b.color & 255) / 255);
  BLOCK_TOP_LINEAR[id * 3] = srgbToLinear(((top >> 16) & 255) / 255);
  BLOCK_TOP_LINEAR[id * 3 + 1] = srgbToLinear(((top >> 8) & 255) / 255);
  BLOCK_TOP_LINEAR[id * 3 + 2] = srgbToLinear((top & 255) / 255);
  const gain = RENDER_GAIN[id as BlockId] ?? 1;
  for (let c = 0; c < 3; c++) {
    BLOCK_LINEAR[id * 3 + c] = Math.min(1, BLOCK_LINEAR[id * 3 + c] * gain);
    BLOCK_TOP_LINEAR[id * 3 + c] = Math.min(1, BLOCK_TOP_LINEAR[id * 3 + c] * gain);
  }
  BLOCK_EMISSIVE[id] = b.emissive;
  IS_WATER[id] = b.transparent ? 1 : 0;
}

// ---------------------------------------------------------------------------- growable scratch

class Scratch {
  pos = new Float32Array(4096 * 3);
  nor = new Float32Array(4096 * 3);
  col = new Float32Array(4096 * 3);
  dat = new Float32Array(4096 * 3);
  idx = new Uint32Array(4096 * 2);
  verts = 0;
  inds = 0;
  quads = 0;

  reset(): void {
    this.verts = 0;
    this.inds = 0;
    this.quads = 0;
  }

  private ensure(): void {
    if ((this.verts + 4) * 3 > this.pos.length) {
      const grow = (a: Float32Array) => {
        const n = new Float32Array(a.length * 2);
        n.set(a);
        return n;
      };
      this.pos = grow(this.pos);
      this.nor = grow(this.nor);
      this.col = grow(this.col);
      this.dat = grow(this.dat);
    }
    if (this.inds + 6 > this.idx.length) {
      const n = new Uint32Array(this.idx.length * 2);
      n.set(this.idx);
      this.idx = n;
    }
  }

  /**
   * Push one quad. Corners are given in CCW order when seen from +normal for sign > 0:
   * c00, c10, c11, c01 (flat xyz in `corners`). `ao` holds the 4 corner AO levels 0..3.
   */
  quad(corners: Float64Array, d: number, sign: number, id: number, top: boolean, ao: Int32Array): void {
    this.ensure();
    const v0 = this.verts;
    const lin = top ? BLOCK_TOP_LINEAR : BLOCK_LINEAR;
    const r = lin[id * 3], g = lin[id * 3 + 1], b = lin[id * 3 + 2];
    const em = BLOCK_EMISSIVE[id];
    // `aData.y` carries the face's tile code and the block's variance in one float
    // (`textures/blockTiles.ts`). It is a function of the id and the face alone, so the
    // greedy merge keys, and with them every quad, are what they were before tiles.
    const tv = BLOCK_TILE_PACKED[id * 3 + (top ? FACE_TOP : d === 1 ? FACE_BOTTOM : FACE_SIDE)];
    for (let c = 0; c < 4; c++) {
      const o = (v0 + c) * 3;
      this.pos[o] = corners[c * 3];
      this.pos[o + 1] = corners[c * 3 + 1];
      this.pos[o + 2] = corners[c * 3 + 2];
      this.nor[o] = d === 0 ? sign : 0;
      this.nor[o + 1] = d === 1 ? sign : 0;
      this.nor[o + 2] = d === 2 ? sign : 0;
      this.col[o] = r;
      this.col[o + 1] = g;
      this.col[o + 2] = b;
      this.dat[o] = em;
      this.dat[o + 1] = tv;
      this.dat[o + 2] = ao[c] / 3;
    }
    // Pick the diagonal that joins the brighter corner pair, so AO gradients don't
    // show the classic anisotropy artefact.
    const diag0 = ao[0] + ao[2] >= ao[1] + ao[3];
    const i = this.inds;
    const ix = this.idx;
    if (sign > 0) {
      if (diag0) {
        ix[i] = v0; ix[i + 1] = v0 + 1; ix[i + 2] = v0 + 2;
        ix[i + 3] = v0; ix[i + 4] = v0 + 2; ix[i + 5] = v0 + 3;
      } else {
        ix[i] = v0 + 1; ix[i + 1] = v0 + 2; ix[i + 2] = v0 + 3;
        ix[i + 3] = v0 + 1; ix[i + 4] = v0 + 3; ix[i + 5] = v0;
      }
    } else {
      if (diag0) {
        ix[i] = v0; ix[i + 1] = v0 + 2; ix[i + 2] = v0 + 1;
        ix[i + 3] = v0; ix[i + 4] = v0 + 3; ix[i + 5] = v0 + 2;
      } else {
        ix[i] = v0 + 1; ix[i + 1] = v0 + 3; ix[i + 2] = v0 + 2;
        ix[i + 3] = v0 + 1; ix[i + 4] = v0; ix[i + 5] = v0 + 3;
      }
    }
    this.verts += 4;
    this.inds += 6;
    this.quads++;
  }

  finish(): MeshArrays {
    return {
      positions: this.pos.slice(0, this.verts * 3),
      normals: this.nor.slice(0, this.verts * 3),
      colors: this.col.slice(0, this.verts * 3),
      data: this.dat.slice(0, this.verts * 3),
      indices: this.idx.slice(0, this.inds),
      quadCount: this.quads,
    };
  }
}

const opaqueOut = new Scratch();
const waterOut = new Scratch();

// ---------------------------------------------------------------------------- mesher

const CS = CHUNK_SIZE;
const PAD = CS + 2;
const PAD2 = PAD * PAD;
/** Chunk voxels plus a 1-voxel border. Index = (x+1) + (z+1)*PAD + (y+1)*PAD2. */
const padded = new Uint8Array(PAD * PAD * PAD);
/** Padded-array strides for axes x, y, z. */
const STRIDE = [1, PAD2, PAD];
const maskOpaque = new Int32Array(CS * CS);
const maskWater = new Int32Array(CS * CS);
const corners = new Float64Array(12);
const aoScratch = new Int32Array(4);
const EMPTY: MeshArrays = {
  positions: new Float32Array(0),
  normals: new Float32Array(0),
  colors: new Float32Array(0),
  data: new Float32Array(0),
  indices: new Uint32Array(0),
  quadCount: 0,
};

let foliageInChunk = false;

function loadPadded(world: VoxelWorld, ox: number, oy: number, oz: number): number {
  let filled = 0;
  foliageInChunk = false;
  // Open sky: nothing to draw, whatever the neighbours hold.
  if (world.isChunkUniform(ox >> 4, oy >> 4, oz >> 4, BlockId.Air)) return 0;
  // One bulk copy (row by row out of the chunk store) instead of 5832 bounds-checked lookups.
  world.readBox(ox - 1, oy - 1, oz - 1, PAD, PAD, PAD, padded);
  for (let y = -1; y <= CS; y++) {
    for (let z = -1; z <= CS; z++) {
      let p = (z + 1) * PAD + (y + 1) * PAD2;
      const inner = y >= 0 && y < CS && z >= 0 && z < CS;
      for (let x = -1; x <= CS; x++, p++) {
        const id = padded[p];
        if (id === 0) continue;
        // Invisible collision: meshed as air, so it draws nothing, hides nothing and casts no AO.
        if (id === BlockId.Barrier) {
          padded[p] = 0;
          continue;
        }
        if (inner && x >= 0 && x < CS) {
          filled++;
          if (FOLIAGE[id] === 1) foliageInChunk = true;
        }
      }
    }
  }
  return filled;
}

function greedy(
  mask: Int32Array,
  out: Scratch,
  d: number,
  u: number,
  v: number,
  sign: number,
  plane: number,
  origin: number[],
): void {
  for (let b = 0; b < CS; b++) {
    for (let a = 0; a < CS; ) {
      const key = mask[a + b * CS];
      if (key === 0) {
        a++;
        continue;
      }
      let w = 1;
      while (a + w < CS && mask[a + w + b * CS] === key) w++;
      let h = 1;
      grow: while (b + h < CS) {
        for (let k = 0; k < w; k++) if (mask[a + k + (b + h) * CS] !== key) break grow;
        h++;
      }
      for (let hh = 0; hh < h; hh++) for (let k = 0; k < w; k++) mask[a + k + (b + hh) * CS] = 0;

      const id = key & 255;
      const u0 = origin[u] + a, u1 = u0 + w;
      const v0 = origin[v] + b, v1 = v0 + h;
      // c00, c10, c11, c01
      corners[d] = plane; corners[u] = u0; corners[v] = v0;
      corners[3 + d] = plane; corners[3 + u] = u1; corners[3 + v] = v0;
      corners[6 + d] = plane; corners[6 + u] = u1; corners[6 + v] = v1;
      corners[9 + d] = plane; corners[9 + u] = u0; corners[9 + v] = v1;
      aoScratch[0] = (key >> 8) & 3;
      aoScratch[1] = (key >> 10) & 3;
      aoScratch[2] = (key >> 12) & 3;
      aoScratch[3] = (key >> 14) & 3;
      out.quad(corners, d, sign, id, d === 1 && sign > 0, aoScratch);
      a += w;
    }
  }
}

// ---------------------------------------------------------------------------- foliage

/**
 * Non-solid rendered blocks are drawn as a few small boxes (unit-cube coordinates
 * x0,y0,z0,x1,y1,z1) instead of a full cube: wheat as two planted rows running along X,
 * a sapling as a stem with a leaf tuft.
 */
const FOLIAGE_BOXES: Partial<Record<BlockId, number[][]>> = {
  [BlockId.WheatSprout]: [[0, 0, 0.18, 1, 0.26, 0.36], [0, 0, 0.64, 1, 0.26, 0.82]],
  [BlockId.WheatGreen]: [[0, 0, 0.12, 1, 0.62, 0.4], [0, 0, 0.6, 1, 0.62, 0.88]],
  [BlockId.WheatRipe]: [[0, 0, 0.08, 1, 0.94, 0.44], [0, 0, 0.56, 1, 0.94, 0.92]],
  [BlockId.Sapling]: [[0.42, 0, 0.42, 0.58, 0.7, 0.58], [0.22, 0.5, 0.22, 0.78, 0.98, 0.78]],
};
const AO_OPEN = Int32Array.of(3, 3, 3, 3);
const AO_SIDE_X = Int32Array.of(1, 3, 3, 1); // d = 0: u = y, so c00 / c01 are the bottom corners
const AO_SIDE_Z = Int32Array.of(1, 1, 3, 3); // d = 2: v = y, so c00 / c10 are the bottom corners

function foliageFace(d: number, sign: number, plane: number, u0: number, u1: number, v0: number, v1: number, id: number): void {
  const u = (d + 1) % 3, v = (d + 2) % 3;
  corners[d] = plane; corners[u] = u0; corners[v] = v0;
  corners[3 + d] = plane; corners[3 + u] = u1; corners[3 + v] = v0;
  corners[6 + d] = plane; corners[6 + u] = u1; corners[6 + v] = v1;
  corners[9 + d] = plane; corners[9 + u] = u0; corners[9 + v] = v1;
  opaqueOut.quad(corners, d, sign, id, d === 1, d === 1 ? AO_OPEN : d === 0 ? AO_SIDE_X : AO_SIDE_Z);
}

function meshFoliage(origin: number[]): void {
  for (let y = 0; y < CS; y++)
    for (let z = 0; z < CS; z++) {
      let p = 1 + (z + 1) * PAD + (y + 1) * PAD2;
      for (let x = 0; x < CS; x++, p++) {
        const id = padded[p];
        if (FOLIAGE[id] !== 1) continue;
        const boxes = FOLIAGE_BOXES[id as BlockId];
        if (!boxes) continue;
        const wx = origin[0] + x, wy = origin[1] + y, wz = origin[2] + z;
        // Rows run along X: skip the end caps between two cells of the same crop.
        const capM = padded[p - 1] !== id, capP = padded[p + 1] !== id;
        for (let b = 0; b < boxes.length; b++) {
          const bx = boxes[b];
          const x0 = wx + bx[0], y0 = wy + bx[1], z0 = wz + bx[2];
          const x1 = wx + bx[3], y1 = wy + bx[4], z1 = wz + bx[5];
          const full = bx[0] === 0 && bx[3] === 1;
          foliageFace(1, 1, y1, z0, z1, x0, x1, id);
          foliageFace(2, 1, z1, x0, x1, y0, y1, id);
          foliageFace(2, -1, z0, x0, x1, y0, y1, id);
          if (!full || capP) foliageFace(0, 1, x1, y0, y1, z0, z1, id);
          if (!full || capM) foliageFace(0, -1, x0, y0, y1, z0, z1, id);
        }
      }
    }
}

/** Greedy-mesh one chunk (chunk coordinates). */
export function meshChunk(world: VoxelWorld, cx: number, cy: number, cz: number): ChunkMeshData {
  const origin = [cx * CS, cy * CS, cz * CS];
  if (loadPadded(world, origin[0], origin[1], origin[2]) === 0) return { opaque: EMPTY, water: EMPTY };
  opaqueOut.reset();
  waterOut.reset();
  if (foliageInChunk) meshFoliage(origin);

  for (let d = 0; d < 3; d++) {
    const u = (d + 1) % 3, v = (d + 2) % 3;
    const sd = STRIDE[d], su = STRIDE[u], sv = STRIDE[v];
    for (let side = 0; side < 2; side++) {
      const sign = side === 0 ? 1 : -1;
      for (let i = 0; i < CS; i++) {
        let anyO = false, anyW = false;
        for (let b = 0; b < CS; b++) {
          for (let a = 0; a < CS; a++) {
            const p = (i + 1) * sd + (a + 1) * su + (b + 1) * sv;
            const id = padded[p];
            const m = a + b * CS;
            maskOpaque[m] = 0;
            maskWater[m] = 0;
            if (id === 0) continue;
            const q = p + sign * sd;
            const nb = padded[q];
            if (OPAQUE[id] === 1) {
              if (OPAQUE[nb] === 1) continue;
              // Per-corner AO from the three neighbours in the layer the face looks into.
              const sUm = OPAQUE[padded[q - su]], sUp = OPAQUE[padded[q + su]];
              const sVm = OPAQUE[padded[q - sv]], sVp = OPAQUE[padded[q + sv]];
              const a00 = sUm & sVm ? 0 : 3 - sUm - sVm - OPAQUE[padded[q - su - sv]];
              const a10 = sUp & sVm ? 0 : 3 - sUp - sVm - OPAQUE[padded[q + su - sv]];
              const a11 = sUp & sVp ? 0 : 3 - sUp - sVp - OPAQUE[padded[q + su + sv]];
              const a01 = sUm & sVp ? 0 : 3 - sUm - sVp - OPAQUE[padded[q - su + sv]];
              maskOpaque[m] = id | (a00 << 8) | (a10 << 10) | (a11 << 12) | (a01 << 14);
              anyO = true;
            } else if (IS_WATER[id] === 1) {
              // Water only shows a surface against air (never against solids or more water).
              if (nb !== BlockId.Air) continue;
              maskWater[m] = id | (0xff << 8);
              anyW = true;
            }
          }
        }
        const plane = origin[d] + i + (sign > 0 ? 1 : 0);
        if (anyO) greedy(maskOpaque, opaqueOut, d, u, v, sign, plane, origin);
        if (anyW) greedy(maskWater, waterOut, d, u, v, sign, d === 1 && sign > 0 ? plane - WATER_SURFACE_DROP : plane, origin);
      }
    }
  }
  return {
    opaque: opaqueOut.quads ? opaqueOut.finish() : EMPTY,
    water: waterOut.quads ? waterOut.finish() : EMPTY,
  };
}

/** Sum of triangle areas — handy for tests (equals exposed surface area for opaque meshes). */
export function meshSurfaceArea(m: MeshArrays): number {
  let area = 0;
  const p = m.positions, ix = m.indices;
  for (let i = 0; i < ix.length; i += 3) {
    const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    area += 0.5 * Math.hypot(nx, ny, nz);
  }
  return area;
}
