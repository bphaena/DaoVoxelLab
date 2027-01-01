/**
 * VoxelWorld — LOCKED shared voxel data store + queries.
 *
 * Pure data (no three.js, no DOM) so it runs in Vitest. 1 voxel == 1 world unit.
 * Axes: +X east, +Y up, +Z south. Voxel (x,y,z) occupies [x,x+1) x [y,y+1) x [z,z+1).
 *
 * Out-of-bounds rules (important for "never fall through the floor"):
 *   - y < 0            -> Bedrock (solid)
 *   - y >= sizeY       -> Air
 *   - x/z out of range -> Air   (the player controller clamps to world bounds)
 *   - layer y == 0 is always Bedrock and can never be carved or overwritten.
 *
 * Storage is one entry per 16^3 chunk, in one of three representations that nothing outside
 * this class can observe:
 *   - uniform: a single block id (open sky, solid rock)
 *   - dense:   4096 ids, local index `x | z << 4 | y << 8`
 *   - frozen:  the same 4096 ids run-length coded (`ChunkCodec`)
 * A write promotes a uniform or frozen chunk to dense; a read of a frozen chunk thaws it.
 * `sweep()` freezes chunks nobody has written for a while and collapses chunks that became
 * uniform. `seal()` records the world as PRISTINE (what `restoreBox` puts back).
 *
 * There is no flat `data` array. `index(x, y, z)` is still the canonical voxel key for Sets
 * and Maps, but it does not address storage.
 */
import { BlockId, SOLID, INDESTRUCTIBLE, WALKABLE } from './blocks';
import { CHUNK_VOLUME, decodeChunk, encodeChunk, encodedVoxel, uniformValue } from './ChunkCodec';

export const CHUNK_SIZE = 16;

export interface VoxelHit {
  /** Voxel coordinates of the solid voxel that was hit. */
  x: number;
  y: number;
  z: number;
  /** Face normal of the hit (points back toward the ray origin). Zero if the ray started inside a solid. */
  nx: number;
  ny: number;
  nz: number;
  /** World-space hit point. */
  px: number;
  py: number;
  pz: number;
  distance: number;
  block: BlockId;
}

export interface VoxelRecord {
  x: number;
  y: number;
  z: number;
  id: BlockId;
}

export interface CarveOptions {
  /** 0..1 — raggedness of the crater rim (deterministic hash noise). Default 0.35. */
  jitter?: number;
  /** If true, emissive/any blocks are still removed but never returned. Default false. */
  silent?: boolean;
}

export type VoxelChangeListener = (x: number, y: number, z: number, oldId: BlockId, newId: BlockId) => void;

/** Inclusive voxel box. `PrefabInfo` has this shape. */
export interface VoxelBox {
  min: { x: number; y: number; z: number };
  max: { x: number; y: number; z: number };
}

/**
 * One chunk as `forEachChunk` shows it. The object and its `data` are only valid during the
 * callback, and `data` is READ ONLY (it may be storage shared by many chunks).
 */
export interface ChunkView {
  /** `world.chunkKey(cx, cy, cz)`. */
  key: number;
  cx: number;
  cy: number;
  cz: number;
  /** World coordinates of the chunk's first voxel. */
  x0: number;
  y0: number;
  z0: number;
  /** The block id every voxel shares when the chunk is stored uniform, else -1 (a mixed chunk, or one not collapsed yet). */
  uniform: number;
  /** 4096 block ids, local index `x | z << 4 | y << 8`. */
  data: Uint8Array;
}

export interface VoxelStats {
  chunks: number;
  uniform: number;
  dense: number;
  frozen: number;
  /** Chunks written since `seal()` (they may have been put back since). */
  edited: number;
  /** Bytes held for live voxels: dense arrays plus frozen runs that are not shared with the pristine store. */
  residentBytes: number;
  /** Bytes held by the pristine store. */
  pristineBytes: number;
}

function hash3(x: number, y: number, z: number): number {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

const UNIFORM = 0;
const DENSE = 1;
const FROZEN = 2;

/** Shared read-only voxel arrays for uniform chunks, one per block id that has ever been needed. */
const UNIFORM_VOXELS: (Uint8Array | undefined)[] = [];
function uniformVoxels(id: number): Uint8Array {
  let a = UNIFORM_VOXELS[id];
  if (!a) a = UNIFORM_VOXELS[id] = new Uint8Array(CHUNK_VOLUME).fill(id);
  return a;
}

/** Cheap candidate checks per unit of sweep work (so one sweep call stays O(1) but still finds work). */
const SWEEP_SCAN = 32;
/** Spare dense arrays kept for the next thaw or promotion. */
const POOL_LIMIT = 64;

export class VoxelWorld {
  readonly sizeX: number;
  readonly sizeY: number;
  readonly sizeZ: number;
  readonly chunksX: number;
  readonly chunksY: number;
  readonly chunksZ: number;
  /** Bumps on every successful voxel change. */
  revision = 0;
  /** `sweep()` freezes a dense chunk outside `keepHot` once it has gone this many sweeps without a write or a thaw. */
  freezeAfterSweeps = 7200;
  /** `sweep()` tests a written chunk for uniform collapse once it has gone this many sweeps without a write. */
  collapseAfterSweeps = 120;

  private dirty = new Set<number>();
  private listeners: VoxelChangeListener[] = [];
  private readonly strideZ: number;
  private readonly strideY: number;
  private readonly chunkLayer: number;

  /** Per chunk: UNIFORM, DENSE or FROZEN. */
  private readonly state: Uint8Array;
  /** Per chunk: the block id of a UNIFORM chunk. */
  private readonly uniformId: Uint8Array;
  /**
   * Per chunk: what a read indexes. A DENSE chunk's own voxels, the shared constant array of a
   * UNIFORM chunk's id (never written), or null for a FROZEN chunk (thaw first).
   */
  private readonly voxels: (Uint8Array | null)[];
  /** Per chunk: the run-length bytes of a FROZEN chunk. */
  private readonly frozen: (Uint8Array | null)[];
  /** Per chunk: sweep clock at the last write, thaw or promotion. */
  private readonly touched: Uint32Array;
  /** Per chunk: 1 = written since it was last tested for uniformity. */
  private readonly written: Uint8Array;
  /** Per chunk: 1 = written since `seal()`. */
  private readonly edited: Uint8Array;
  /** Pristine store (after `seal()`): run-length bytes per chunk, null where the chunk was uniform. */
  private pristine: (Uint8Array | null)[] | null = null;
  private pristineUniform: Uint8Array | null = null;
  private clock = 0;
  private cursor = 0;
  private readonly pool: Uint8Array[] = [];
  private readonly scratchA = new Uint8Array(CHUNK_VOLUME);
  private readonly scratchB = new Uint8Array(CHUNK_VOLUME);
  private readonly view: ChunkView = { key: 0, cx: 0, cy: 0, cz: 0, x0: 0, y0: 0, z0: 0, uniform: -1, data: this.scratchA };

  constructor(sizeX = 128, sizeY = 64, sizeZ = 128) {
    if (sizeX % CHUNK_SIZE || sizeY % CHUNK_SIZE || sizeZ % CHUNK_SIZE) {
      throw new Error('VoxelWorld dimensions must be multiples of CHUNK_SIZE');
    }
    this.sizeX = sizeX;
    this.sizeY = sizeY;
    this.sizeZ = sizeZ;
    this.chunksX = sizeX / CHUNK_SIZE;
    this.chunksY = sizeY / CHUNK_SIZE;
    this.chunksZ = sizeZ / CHUNK_SIZE;
    this.strideZ = sizeX;
    this.strideY = sizeX * sizeZ;
    this.chunkLayer = this.chunksX * this.chunksZ;
    const n = this.chunkLayer * this.chunksY;
    this.state = new Uint8Array(n);
    this.uniformId = new Uint8Array(n);
    this.touched = new Uint32Array(n);
    this.written = new Uint8Array(n);
    this.edited = new Uint8Array(n);
    this.voxels = new Array<Uint8Array | null>(n).fill(uniformVoxels(BlockId.Air));
    this.frozen = new Array<Uint8Array | null>(n).fill(null);
    // Permanent bedrock floor: the lowest layer of the lowest chunks.
    for (let ck = 0; ck < this.chunkLayer; ck++) {
      const d = new Uint8Array(CHUNK_VOLUME);
      d.fill(BlockId.Bedrock, 0, CHUNK_SIZE * CHUNK_SIZE);
      this.voxels[ck] = d;
      this.state[ck] = DENSE;
    }
  }

  // ---------------------------------------------------------------- basic access

  inBounds(x: number, y: number, z: number): boolean {
    return x >= 0 && y >= 0 && z >= 0 && x < this.sizeX && y < this.sizeY && z < this.sizeZ;
  }

  /** Canonical voxel key: `x + z * sizeX + y * sizeX * sizeZ`. */
  index(x: number, y: number, z: number): number {
    return x + z * this.strideZ + y * this.strideY;
  }

  /** Integer voxel coords expected (callers should Math.floor world coords). */
  getBlock(x: number, y: number, z: number): BlockId {
    if (y < 0) return BlockId.Bedrock;
    if (!(y < this.sizeY && x >= 0 && z >= 0 && x < this.sizeX && z < this.sizeZ)) return BlockId.Air;
    const ck = (x >> 4) + (z >> 4) * this.chunksX + (y >> 4) * this.chunkLayer;
    const d = this.voxels[ck];
    return (d !== null ? d : this.thaw(ck))[(x & 15) | ((z & 15) << 4) | ((y & 15) << 8)] as BlockId;
  }

  /** `getBlock` without the bounds checks, for hot loops: the caller guarantees `inBounds(x, y, z)`. */
  getBlockUnchecked(x: number, y: number, z: number): BlockId {
    const ck = (x >> 4) + (z >> 4) * this.chunksX + (y >> 4) * this.chunkLayer;
    const d = this.voxels[ck];
    return (d !== null ? d : this.thaw(ck))[(x & 15) | ((z & 15) << 4) | ((y & 15) << 8)] as BlockId;
  }

  /**
   * The blocks at (x, y-1, z), (x, y, z) and (x, y+1, z) in one lookup, packed as
   * `below | at << 8 | above << 16`. For hot loops that test "floor, feet, head" (the
   * pathfinder): the caller guarantees `inBounds(x, y, z)` and `y >= 1`. Above the world is Air.
   */
  getColumn3(x: number, y: number, z: number): number {
    const col = (x >> 4) + (z >> 4) * this.chunksX;
    const ck = col + (y >> 4) * this.chunkLayer;
    let d = this.voxels[ck];
    if (d === null) d = this.thaw(ck);
    const ly = y & 15;
    const li = (x & 15) | ((z & 15) << 4) | (ly << 8);
    // Fourteen times out of sixteen all three voxels are in the same chunk.
    if (ly !== 0 && ly !== 15) return d[li - 256] | (d[li] << 8) | (d[li + 256] << 16);
    if (ly === 0) {
      let e = this.voxels[ck - this.chunkLayer];
      if (e === null) e = this.thaw(ck - this.chunkLayer);
      return e[li + 3840] | (d[li] << 8) | (d[li + 256] << 16);
    }
    if (y + 1 >= this.sizeY) return d[li - 256] | (d[li] << 8);
    let e = this.voxels[ck + this.chunkLayer];
    if (e === null) e = this.thaw(ck + this.chunkLayer);
    return d[li - 256] | (d[li] << 8) | (e[li - 3840] << 16);
  }

  /** The block at a canonical voxel key (`index(x, y, z)`); Air for a key outside the world. */
  getBlockByIndex(index: number): BlockId {
    const y = Math.floor(index / this.strideY);
    const rem = index - y * this.strideY;
    const z = Math.floor(rem / this.strideZ);
    return this.getBlock(rem - z * this.strideZ, y, z);
  }

  /** World-space (float) convenience lookup. */
  getBlockAt(wx: number, wy: number, wz: number): BlockId {
    return this.getBlock(Math.floor(wx), Math.floor(wy), Math.floor(wz));
  }

  isSolid(x: number, y: number, z: number): boolean {
    return SOLID[this.getBlock(x, y, z)] === 1;
  }

  isSolidAt(wx: number, wy: number, wz: number): boolean {
    return SOLID[this.getBlock(Math.floor(wx), Math.floor(wy), Math.floor(wz))] === 1;
  }

  /**
   * Set a voxel. Returns true if the world changed. Refuses out-of-bounds and the
   * bedrock layer (y == 0). Marks affected chunks dirty and notifies listeners.
   */
  setBlock(x: number, y: number, z: number, id: BlockId): boolean {
    if (!(y > 0 && y < this.sizeY && x >= 0 && z >= 0 && x < this.sizeX && z < this.sizeZ)) return false;
    const ck = (x >> 4) + (z >> 4) * this.chunksX + (y >> 4) * this.chunkLayer;
    const li = (x & 15) | ((z & 15) << 4) | ((y & 15) << 8);
    let d = this.voxels[ck];
    if (d === null) d = this.thaw(ck);
    const old = d[li] as BlockId;
    if (old === id) return false;
    if (this.state[ck] !== DENSE) d = this.promote(ck);
    d[li] = id;
    this.touched[ck] = this.clock;
    this.written[ck] = 1;
    this.edited[ck] = 1;
    this.revision++;
    this.markDirtyAround(x, y, z);
    if (this.listeners.length) {
      for (let l = 0; l < this.listeners.length; l++) this.listeners[l](x, y, z, old, id);
    }
    return true;
  }

  /** Inclusive box fill (generation helper). Goes through `setBlock`: listeners hear every voxel. */
  fill(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, id: BlockId): void {
    const ax = Math.min(x0, x1), bx = Math.max(x0, x1);
    const ay = Math.min(y0, y1), by = Math.max(y0, y1);
    const az = Math.min(z0, z1), bz = Math.max(z0, z1);
    for (let y = ay; y <= by; y++)
      for (let z = az; z <= bz; z++)
        for (let x = ax; x <= bx; x++) this.setBlock(x, y, z, id);
  }

  /** Subscribe to voxel changes. Returns an unsubscribe function. */
  onChange(fn: VoxelChangeListener): () => void {
    this.listeners.push(fn);
    return () => {
      const i = this.listeners.indexOf(fn);
      if (i >= 0) this.listeners.splice(i, 1);
    };
  }

  // ---------------------------------------------------------------- bulk API (generators)
  //
  // Raw writes: no change listeners, no dirty marking, no revision bump. Run them before
  // anything subscribes to the world, then call `markAllDirty()` and bump `revision` once.
  // The bedrock layer and the world bounds are respected exactly as by `setBlock`.

  /** Set one voxel raw. Returns true if the voxel changed. */
  setBlockRaw(x: number, y: number, z: number, id: BlockId): boolean {
    if (!(y > 0 && y < this.sizeY && x >= 0 && z >= 0 && x < this.sizeX && z < this.sizeZ)) return false;
    const ck = (x >> 4) + (z >> 4) * this.chunksX + (y >> 4) * this.chunkLayer;
    const li = (x & 15) | ((z & 15) << 4) | ((y & 15) << 8);
    let d = this.voxels[ck];
    if (d === null) d = this.thaw(ck);
    if (d[li] === id) return false;
    if (this.state[ck] !== DENSE) d = this.promote(ck);
    d[li] = id;
    this.touched[ck] = this.clock;
    this.written[ck] = 1;
    this.edited[ck] = 1;
    return true;
  }

  /** Fill the inclusive run y0..y1 of one column raw (clamped to 1..sizeY-1). */
  fillColumn(x: number, z: number, y0: number, y1: number, id: BlockId): void {
    if (!(x >= 0 && z >= 0 && x < this.sizeX && z < this.sizeZ)) return;
    const a = Math.max(1, Math.min(y0, y1)), b = Math.min(this.sizeY - 1, Math.max(y0, y1));
    const col = (x >> 4) + (z >> 4) * this.chunksX;
    const base = (x & 15) | ((z & 15) << 4);
    for (let y = a; y <= b; ) {
      const cy = y >> 4;
      const end = Math.min(b, (cy << 4) + 15);
      const ck = col + cy * this.chunkLayer;
      if (this.state[ck] === UNIFORM && this.uniformId[ck] === id) {
        y = end + 1;
        continue;
      }
      const d = this.writable(ck);
      for (let li = base | ((y & 15) << 8), stop = base | ((end & 15) << 8); li <= stop; li += 256) d[li] = id;
      y = end + 1;
    }
  }

  /** Fill an inclusive box raw. Chunks the box covers completely become uniform at no cost. */
  fillRaw(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, id: BlockId): void {
    const ax = Math.max(0, Math.min(x0, x1)), bx = Math.min(this.sizeX - 1, Math.max(x0, x1));
    const ay = Math.max(1, Math.min(y0, y1)), by = Math.min(this.sizeY - 1, Math.max(y0, y1));
    const az = Math.max(0, Math.min(z0, z1)), bz = Math.min(this.sizeZ - 1, Math.max(z0, z1));
    if (ax > bx || ay > by || az > bz) return;
    for (let cy = ay >> 4; cy <= by >> 4; cy++)
      for (let cz = az >> 4; cz <= bz >> 4; cz++)
        for (let cx = ax >> 4; cx <= bx >> 4; cx++) {
          const ck = cx + cz * this.chunksX + cy * this.chunkLayer;
          const lx0 = Math.max(ax, cx << 4) & 15, lx1 = Math.min(bx, (cx << 4) + 15) & 15;
          const ly0 = Math.max(ay, cy << 4) & 15, ly1 = Math.min(by, (cy << 4) + 15) & 15;
          const lz0 = Math.max(az, cz << 4) & 15, lz1 = Math.min(bz, (cz << 4) + 15) & 15;
          if (this.state[ck] === UNIFORM && this.uniformId[ck] === id) continue;
          if (lx0 === 0 && ly0 === 0 && lz0 === 0 && lx1 === 15 && ly1 === 15 && lz1 === 15) {
            this.setUniform(ck, id);
            this.touched[ck] = this.clock;
            this.edited[ck] = 1;
            continue;
          }
          const d = this.writable(ck);
          for (let ly = ly0; ly <= ly1; ly++)
            for (let lz = lz0; lz <= lz1; lz++) {
              const row = (lz << 4) | (ly << 8);
              d.fill(id, row + lx0, row + lx1 + 1);
            }
        }
  }

  /**
   * Visit every chunk that intersects `box` (null = the whole world), lowest key first. Reads
   * do not thaw or promote anything. See `ChunkView` for the lifetime rules.
   */
  forEachChunk(box: VoxelBox | null, fn: (chunk: ChunkView) => void): void {
    const r = this.chunkRange(box);
    if (!r) return;
    const v = this.view;
    for (let cy = r.cy0; cy <= r.cy1; cy++)
      for (let cz = r.cz0; cz <= r.cz1; cz++)
        for (let cx = r.cx0; cx <= r.cx1; cx++) {
          const ck = cx + cz * this.chunksX + cy * this.chunkLayer;
          v.key = ck;
          v.cx = cx; v.cy = cy; v.cz = cz;
          v.x0 = cx << 4; v.y0 = cy << 4; v.z0 = cz << 4;
          v.uniform = this.state[ck] === UNIFORM ? this.uniformId[ck] : -1;
          v.data = this.peek(ck, this.scratchA);
          fn(v);
        }
  }

  /**
   * Copy the nx * ny * nz box that starts at (x0, y0, z0) into `out`, index
   * `x + z * nx + y * nx * nz`, applying the out-of-bounds rules. For meshers.
   */
  readBox(x0: number, y0: number, z0: number, nx: number, ny: number, nz: number, out: Uint8Array): void {
    let o = 0;
    for (let j = 0; j < ny; j++) {
      const y = y0 + j;
      for (let k = 0; k < nz; k++, o += nx) {
        const z = z0 + k;
        if (y < 0) {
          out.fill(BlockId.Bedrock, o, o + nx);
          continue;
        }
        if (y >= this.sizeY || z < 0 || z >= this.sizeZ) {
          out.fill(BlockId.Air, o, o + nx);
          continue;
        }
        const rowKey = (z >> 4) * this.chunksX + (y >> 4) * this.chunkLayer;
        const rowLocal = ((z & 15) << 4) | ((y & 15) << 8);
        let i = 0;
        while (i < nx) {
          const x = x0 + i;
          if (x < 0 || x >= this.sizeX) {
            out[o + i++] = BlockId.Air;
            continue;
          }
          const ck = (x >> 4) + rowKey;
          let d = this.voxels[ck];
          if (d === null) d = this.thaw(ck);
          const lx = x & 15;
          const n = Math.min(16 - lx, nx - i);
          for (let p = rowLocal | lx, q = o + i, e = q + n; q < e; p++, q++) out[q] = d[p];
          i += n;
        }
      }
    }
  }

  /** True when the chunk is stored as one block id that equals `id` (cheap "nothing here" test). */
  isChunkUniform(cx: number, cy: number, cz: number, id: BlockId): boolean {
    if (cx < 0 || cy < 0 || cz < 0 || cx >= this.chunksX || cy >= this.chunksY || cz >= this.chunksZ) return false;
    const ck = cx + cz * this.chunksX + cy * this.chunkLayer;
    return this.state[ck] === UNIFORM && this.uniformId[ck] === id;
  }

  // ---------------------------------------------------------------- chunks

  chunkKey(cx: number, cy: number, cz: number): number {
    return cx + cz * this.chunksX + cy * this.chunksX * this.chunksZ;
  }

  chunkCoords(key: number): { cx: number; cy: number; cz: number } {
    const layer = this.chunksX * this.chunksZ;
    const cy = Math.floor(key / layer);
    const rem = key - cy * layer;
    const cz = Math.floor(rem / this.chunksX);
    return { cx: rem - cz * this.chunksX, cy, cz };
  }

  get chunkCount(): number {
    return this.chunksX * this.chunksY * this.chunksZ;
  }

  /**
   * A voxel change can affect faces + ambient occlusion of the 26 neighbours,
   * so dirty every chunk touched by the 3x3x3 neighbourhood.
   */
  markDirtyAround(x: number, y: number, z: number): void {
    const cx0 = Math.max(0, (x - 1) >> 4), cx1 = Math.min(this.chunksX - 1, (x + 1) >> 4);
    const cy0 = Math.max(0, (y - 1) >> 4), cy1 = Math.min(this.chunksY - 1, (y + 1) >> 4);
    const cz0 = Math.max(0, (z - 1) >> 4), cz1 = Math.min(this.chunksZ - 1, (z + 1) >> 4);
    for (let cy = cy0; cy <= cy1; cy++)
      for (let cz = cz0; cz <= cz1; cz++)
        for (let cx = cx0; cx <= cx1; cx++) this.dirty.add(this.chunkKey(cx, cy, cz));
  }

  markAllDirty(): void {
    for (let k = 0; k < this.chunkCount; k++) this.dirty.add(k);
  }

  hasDirtyChunks(): boolean {
    return this.dirty.size > 0;
  }

  /** Returns and clears the set of chunk keys whose meshes need rebuilding. */
  consumeDirtyChunks(): number[] {
    const out = Array.from(this.dirty);
    this.dirty.clear();
    return out;
  }

  // ---------------------------------------------------------------- representation (private)

  private alloc(): Uint8Array {
    return this.pool.pop() ?? new Uint8Array(CHUNK_VOLUME);
  }

  private release(d: Uint8Array): void {
    if (this.pool.length < POOL_LIMIT) this.pool.push(d);
  }

  /** FROZEN -> DENSE. */
  private thaw(ck: number): Uint8Array {
    const d = this.alloc();
    decodeChunk(this.frozen[ck]!, d);
    this.frozen[ck] = null;
    this.voxels[ck] = d;
    this.state[ck] = DENSE;
    this.touched[ck] = this.clock;
    return d;
  }

  /** UNIFORM -> DENSE. */
  private promote(ck: number): Uint8Array {
    const d = this.alloc();
    d.fill(this.uniformId[ck]);
    this.voxels[ck] = d;
    this.state[ck] = DENSE;
    this.touched[ck] = this.clock;
    return d;
  }

  /** The chunk's own dense array, ready to be written (and flagged as written). */
  private writable(ck: number): Uint8Array {
    const s = this.state[ck];
    const d = s === DENSE ? this.voxels[ck]! : s === FROZEN ? this.thaw(ck) : this.promote(ck);
    this.touched[ck] = this.clock;
    this.written[ck] = 1;
    this.edited[ck] = 1;
    return d;
  }

  /** Any state -> UNIFORM. */
  private setUniform(ck: number, id: number): void {
    if (this.state[ck] === DENSE) this.release(this.voxels[ck]!);
    this.frozen[ck] = null;
    this.state[ck] = UNIFORM;
    this.uniformId[ck] = id;
    this.voxels[ck] = uniformVoxels(id);
    this.written[ck] = 0;
  }

  /** DENSE -> FROZEN. An unedited chunk shares the pristine store's bytes instead of encoding again. */
  private freeze(ck: number): void {
    const d = this.voxels[ck]!;
    const shared = this.edited[ck] === 0 && this.pristine !== null ? this.pristine[ck] : null;
    this.frozen[ck] = shared ?? encodeChunk(d);
    this.voxels[ck] = null;
    this.state[ck] = FROZEN;
    this.release(d);
  }

  /** The chunk's voxels for reading without changing its state (a frozen chunk is decoded into `scratch`). */
  private peek(ck: number, scratch: Uint8Array): Uint8Array {
    const d = this.voxels[ck];
    if (d !== null) return d;
    decodeChunk(this.frozen[ck]!, scratch);
    return scratch;
  }

  private chunkRange(box: VoxelBox | null): { cx0: number; cy0: number; cz0: number; cx1: number; cy1: number; cz1: number } | null {
    if (!box) return { cx0: 0, cy0: 0, cz0: 0, cx1: this.chunksX - 1, cy1: this.chunksY - 1, cz1: this.chunksZ - 1 };
    const x0 = Math.max(0, Math.min(box.min.x, box.max.x)), x1 = Math.min(this.sizeX - 1, Math.max(box.min.x, box.max.x));
    const y0 = Math.max(0, Math.min(box.min.y, box.max.y)), y1 = Math.min(this.sizeY - 1, Math.max(box.min.y, box.max.y));
    const z0 = Math.max(0, Math.min(box.min.z, box.max.z)), z1 = Math.min(this.sizeZ - 1, Math.max(box.min.z, box.max.z));
    if (!(x0 <= x1 && y0 <= y1 && z0 <= z1)) return null;
    return { cx0: x0 >> 4, cy0: y0 >> 4, cz0: z0 >> 4, cx1: x1 >> 4, cy1: y1 >> 4, cz1: z1 >> 4 };
  }

  // ---------------------------------------------------------------- pristine store

  /** True once `seal()` has run. */
  get sealed(): boolean {
    return this.pristine !== null;
  }

  /**
   * Record the world as it is now as PRISTINE: every mixed chunk is run-length coded once,
   * uniform chunks cost a byte. Call it when generation finishes. Sealing again moves the
   * pristine point to "now".
   */
  seal(): void {
    const n = this.chunkCount;
    const store = new Array<Uint8Array | null>(n).fill(null);
    const uni = new Uint8Array(n);
    for (let ck = 0; ck < n; ck++) {
      if (this.state[ck] === DENSE) {
        const u = uniformValue(this.voxels[ck]!);
        if (u >= 0) this.setUniform(ck, u);
        else store[ck] = encodeChunk(this.voxels[ck]!);
        this.written[ck] = 0;
      } else if (this.state[ck] === FROZEN) store[ck] = this.frozen[ck];
      if (this.state[ck] === UNIFORM) uni[ck] = this.uniformId[ck];
    }
    this.pristine = store;
    this.pristineUniform = uni;
    this.edited.fill(0);
  }

  /** The block the sealed world held here (same out-of-bounds rules as `getBlock`). */
  pristineBlock(x: number, y: number, z: number): BlockId {
    if (!this.pristine) throw new Error('VoxelWorld.pristineBlock: seal() the world first');
    if (y < 0) return BlockId.Bedrock;
    if (!(y < this.sizeY && x >= 0 && z >= 0 && x < this.sizeX && z < this.sizeZ)) return BlockId.Air;
    const ck = (x >> 4) + (z >> 4) * this.chunksX + (y >> 4) * this.chunkLayer;
    const li = (x & 15) | ((z & 15) << 4) | ((y & 15) << 8);
    const d = this.voxels[ck];
    if (this.edited[ck] === 0 && d !== null) return d[li] as BlockId;
    const bytes = this.pristine[ck];
    return (bytes === null ? this.pristineUniform![ck] : encodedVoxel(bytes, li)) as BlockId;
  }

  /** Keys of the chunks written since `seal()`. A chunk stays listed until `restoreBox` puts it back. */
  editedChunks(): number[] {
    const out: number[] = [];
    for (let ck = 0; ck < this.edited.length; ck++) if (this.edited[ck] === 1) out.push(ck);
    return out;
  }

  /**
   * Put every chunk that intersects the inclusive box back to its sealed content. Like the old
   * `restore`, this bypasses change listeners (callers resync what they track); it marks the
   * chunks around each changed voxel dirty and bumps `revision` once. Returns the number of
   * voxels that changed.
   */
  restoreBox(min: { x: number; y: number; z: number }, max: { x: number; y: number; z: number }): number {
    if (!this.pristine) throw new Error('VoxelWorld.restoreBox: seal() the world first');
    this.revision++;
    const r = this.chunkRange({ min, max });
    if (!r) return 0;
    let changed = 0;
    const want = this.scratchB;
    for (let cy = r.cy0; cy <= r.cy1; cy++)
      for (let cz = r.cz0; cz <= r.cz1; cz++)
        for (let cx = r.cx0; cx <= r.cx1; cx++) {
          const ck = cx + cz * this.chunksX + cy * this.chunkLayer;
          if (this.edited[ck] === 0) continue;
          const bytes = this.pristine[ck];
          let target: Uint8Array;
          if (bytes === null) target = uniformVoxels(this.pristineUniform![ck]);
          else {
            decodeChunk(bytes, want);
            target = want;
          }
          const now = this.peek(ck, this.scratchA);
          let differs = false;
          for (let li = 0; li < CHUNK_VOLUME; li++) {
            if (now[li] === target[li]) continue;
            differs = true;
            changed++;
            this.markDirtyAround((cx << 4) | (li & 15), (cy << 4) | (li >> 8), (cz << 4) | ((li >> 4) & 15));
          }
          this.edited[ck] = 0;
          if (!differs) continue;
          if (bytes === null) this.setUniform(ck, this.pristineUniform![ck]);
          else {
            const d = this.state[ck] === DENSE ? this.voxels[ck]! : this.state[ck] === FROZEN ? this.thaw(ck) : this.promote(ck);
            d.set(target);
            this.touched[ck] = this.clock;
            this.written[ck] = 0;
          }
        }
    return changed;
  }

  // ---------------------------------------------------------------- saved edits

  /**
   * FNV-1a over the sealed world as it is stored (one id per uniform chunk, the run-length
   * bytes of the rest). Two builds that generate the same world give the same number; it costs
   * the size of the pristine store, not of the world.
   */
  pristineHash(): number {
    if (!this.pristine) throw new Error('VoxelWorld.pristineHash: seal() the world first');
    let h = 0x811c9dc5;
    for (let ck = 0; ck < this.pristine.length; ck++) {
      const bytes = this.pristine[ck];
      if (bytes === null) h = Math.imul(h ^ (256 + this.pristineUniform![ck]), 16777619);
      else for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 16777619);
    }
    return h >>> 0;
  }

  /**
   * Every chunk that differs from the sealed world, run-length coded: `[chunkKey, bytes]` in key
   * order. An untouched world yields nothing. O(edited chunks): for saves, not per frame.
   */
  exportEdits(): [number, Uint8Array][] {
    if (!this.pristine) throw new Error('VoxelWorld.exportEdits: seal() the world first');
    const out: [number, Uint8Array][] = [];
    const want = this.scratchB;
    for (let ck = 0; ck < this.edited.length; ck++) {
      if (this.edited[ck] === 0) continue;
      const bytes = this.pristine[ck];
      let target: Uint8Array;
      if (bytes === null) target = uniformVoxels(this.pristineUniform![ck]);
      else {
        decodeChunk(bytes, want);
        target = want;
      }
      const now = this.peek(ck, this.scratchA);
      let differs = false;
      for (let li = 0; li < CHUNK_VOLUME; li++) {
        if (now[li] !== target[li]) {
          differs = true;
          break;
        }
      }
      if (differs) out.push([ck, encodeChunk(now)]);
    }
    return out;
  }

  /**
   * Lay saved chunks (`exportEdits`) over the world as it is; the caller has put the sealed
   * world back first. Like `restoreBox` this bypasses change listeners, marks the chunks around
   * each changed voxel dirty and bumps `revision` once. Throws on a key or a chunk that cannot
   * belong to this world, before anything is written. Returns the number of voxels changed.
   */
  importEdits(edits: readonly (readonly [number, Uint8Array])[]): number {
    const n = this.chunkCount;
    const decoded: Uint8Array[] = [];
    for (const [ck, bytes] of edits) {
      if (!Number.isInteger(ck) || ck < 0 || ck >= n) throw new Error(`saved chunk ${ck} is outside this world`);
      const d = new Uint8Array(CHUNK_VOLUME);
      decodeChunk(bytes, d);
      decoded.push(d);
    }
    this.revision++;
    let changed = 0;
    for (let e = 0; e < edits.length; e++) {
      const ck = edits[e][0], want = decoded[e];
      const { cx, cy, cz } = this.chunkCoords(ck);
      const now = this.peek(ck, this.scratchA);
      let differs = false;
      for (let li = 0; li < CHUNK_VOLUME; li++) {
        if (now[li] === want[li]) continue;
        differs = true;
        changed++;
        this.markDirtyAround((cx << 4) | (li & 15), (cy << 4) | (li >> 8), (cz << 4) | ((li >> 4) & 15));
      }
      if (!differs) continue;
      const u = uniformValue(want);
      if (u >= 0) this.setUniform(ck, u);
      else {
        const d = this.state[ck] === DENSE ? this.voxels[ck]! : this.state[ck] === FROZEN ? this.thaw(ck) : this.promote(ck);
        d.set(want);
        this.written[ck] = 0;
      }
      this.touched[ck] = this.clock;
      this.edited[ck] = 1;
    }
    return changed;
  }

  // ---------------------------------------------------------------- flat snapshots (tests, tools)

  /** Every voxel as one flat array, index = `world.index(x, y, z)`. O(world): not for per-frame use. */
  snapshot(): Uint8Array {
    const out = new Uint8Array(this.sizeX * this.sizeY * this.sizeZ);
    const n = this.chunkCount;
    for (let ck = 0; ck < n; ck++) {
      if (this.state[ck] === UNIFORM && this.uniformId[ck] === 0) continue;
      const d = this.peek(ck, this.scratchA);
      const { cx, cy, cz } = this.chunkCoords(ck);
      for (let ly = 0; ly < 16; ly++)
        for (let lz = 0; lz < 16; lz++) {
          const row = (lz << 4) | (ly << 8);
          out.set(d.subarray(row, row + 16), (cx << 4) + ((cz << 4) + lz) * this.strideZ + ((cy << 4) + ly) * this.strideY);
        }
    }
    return out;
  }

  /**
   * Load a flat snapshot taken from a world of identical size. Bypasses change listeners and
   * bumps `revision`. Without `diff` everything is marked dirty and -1 is returned; with
   * `diff` only the chunks around voxels that actually change are, and their count is returned.
   */
  restore(snap: Uint8Array, opts?: { diff?: boolean }): number {
    if (snap.length !== this.sizeX * this.sizeY * this.sizeZ) throw new Error('snapshot size mismatch');
    this.revision++;
    const diff = !!opts?.diff;
    const want = this.scratchB;
    const n = this.chunkCount;
    let changed = 0;
    for (let ck = 0; ck < n; ck++) {
      const { cx, cy, cz } = this.chunkCoords(ck);
      for (let ly = 0; ly < 16; ly++)
        for (let lz = 0; lz < 16; lz++) {
          const from = (cx << 4) + ((cz << 4) + lz) * this.strideZ + ((cy << 4) + ly) * this.strideY;
          want.set(snap.subarray(from, from + 16), (lz << 4) | (ly << 8));
        }
      const now = this.peek(ck, this.scratchA);
      let differs = false;
      for (let li = 0; li < CHUNK_VOLUME; li++) {
        if (now[li] === want[li]) continue;
        differs = true;
        changed++;
        if (diff) this.markDirtyAround((cx << 4) | (li & 15), (cy << 4) | (li >> 8), (cz << 4) | ((li >> 4) & 15));
      }
      if (!differs) continue;
      const u = uniformValue(want);
      if (u >= 0) this.setUniform(ck, u);
      else {
        const d = this.state[ck] === DENSE ? this.voxels[ck]! : this.state[ck] === FROZEN ? this.thaw(ck) : this.promote(ck);
        d.set(want);
        this.written[ck] = 0;
      }
      this.touched[ck] = this.clock;
      this.edited[ck] = 1;
    }
    if (diff) return changed;
    this.markAllDirty();
    return -1;
  }

  /**
   * FNV-1a over every voxel in `index` order (y, then z, then x). Depends only on the logical
   * content, never on how chunks are stored. O(world): for tests, saves and debugging.
   */
  hash(): number {
    let h = 0x811c9dc5;
    const layer: Uint8Array[] = new Array(this.chunkLayer);
    for (let cy = 0; cy < this.chunksY; cy++) {
      for (let c = 0; c < this.chunkLayer; c++) {
        const ck = c + cy * this.chunkLayer;
        layer[c] = this.voxels[ck] ?? this.peek(ck, new Uint8Array(CHUNK_VOLUME));
      }
      for (let ly = 0; ly < 16; ly++)
        for (let z = 0; z < this.sizeZ; z++) {
          const row = ((z & 15) << 4) | (ly << 8);
          const first = (z >> 4) * this.chunksX;
          for (let cx = 0; cx < this.chunksX; cx++) {
            const d = layer[first + cx];
            for (let p = row, e = row + 16; p < e; p++) h = Math.imul(h ^ d[p], 16777619);
          }
        }
    }
    return h >>> 0;
  }

  // ---------------------------------------------------------------- sweeper

  /**
   * One step of background housekeeping. Call once per frame; it never changes what any read
   * returns. Looks at a few chunks (round robin) and does at most `maxChunks` units of work:
   *   - a dense chunk that was written, and then left alone for `collapseAfterSweeps`, is
   *     tested for uniformity and collapsed to one byte if it is;
   *   - a dense chunk outside `keepHot` that has seen no write and no thaw for
   *     `freezeAfterSweeps` is run-length coded and its array freed.
   * Time is counted in sweeps (there is no clock in here). Returns the work done.
   */
  sweep(keepHot: (cx: number, cz: number) => boolean, maxChunks = 1): number {
    this.clock++;
    const n = this.chunkCount;
    const scan = Math.min(n, Math.max(1, maxChunks) * SWEEP_SCAN);
    let work = 0;
    for (let i = 0; i < scan && work < maxChunks; i++) {
      const ck = this.cursor;
      this.cursor = ck + 1 === n ? 0 : ck + 1;
      if (this.state[ck] !== DENSE) continue;
      const idle = this.clock - this.touched[ck];
      if (this.written[ck] === 1 && idle >= this.collapseAfterSweeps) {
        this.written[ck] = 0;
        work++;
        const u = uniformValue(this.voxels[ck]!);
        if (u >= 0) {
          this.setUniform(ck, u);
          continue;
        }
      }
      if (idle < this.freezeAfterSweeps) continue;
      const rem = ck % this.chunkLayer;
      const cz = Math.floor(rem / this.chunksX);
      if (keepHot(rem - cz * this.chunksX, cz)) continue;
      if (this.written[ck] === 1) {
        // Never tested since its last write (collapseAfterSweeps > freezeAfterSweeps): test it now.
        this.written[ck] = 0;
        const u = uniformValue(this.voxels[ck]!);
        if (u >= 0) {
          this.setUniform(ck, u);
          work++;
          continue;
        }
      }
      this.freeze(ck);
      work++;
    }
    return work;
  }

  /** Chunk counts per representation and the bytes they hold. O(chunks). */
  stats(): VoxelStats {
    const s: VoxelStats = { chunks: this.chunkCount, uniform: 0, dense: 0, frozen: 0, edited: 0, residentBytes: 0, pristineBytes: 0 };
    for (let ck = 0; ck < s.chunks; ck++) {
      const st = this.state[ck];
      if (st === UNIFORM) s.uniform++;
      else if (st === DENSE) {
        s.dense++;
        s.residentBytes += CHUNK_VOLUME;
      } else {
        s.frozen++;
        const bytes = this.frozen[ck]!;
        if (!this.pristine || this.pristine[ck] !== bytes) s.residentBytes += bytes.length;
      }
      if (this.edited[ck] === 1) s.edited++;
      const p = this.pristine ? this.pristine[ck] : null;
      if (p) s.pristineBytes += p.length;
    }
    return s;
  }

  // ---------------------------------------------------------------- queries

  /** y of the first free cell above the highest solid voxel in a column (0 if none... bedrock => >= 1). */
  surfaceY(x: number, z: number): number {
    x = Math.floor(x);
    z = Math.floor(z);
    if (!(x >= 0 && z >= 0 && x < this.sizeX && z < this.sizeZ)) return 0;
    const col = (x >> 4) + (z >> 4) * this.chunksX;
    const base = (x & 15) | ((z & 15) << 4);
    for (let cy = this.chunksY - 1; cy >= 0; cy--) {
      const ck = col + cy * this.chunkLayer;
      // Barrier (furniture collision) is never "the ground".
      if (this.state[ck] === UNIFORM) {
        if (WALKABLE[this.uniformId[ck]] === 1) return (cy << 4) + 16;
        continue;
      }
      const d = this.voxels[ck] ?? this.thaw(ck);
      for (let ly = 15; ly >= 0; ly--) if (WALKABLE[d[base | (ly << 8)]] === 1) return (cy << 4) + ly + 1;
    }
    return 0;
  }

  /** True if the world-space AABB overlaps any solid voxel. */
  boxIntersectsSolid(minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number): boolean {
    const eps = 1e-6;
    const x0 = Math.floor(minX), x1 = Math.floor(maxX - eps);
    const y0 = Math.floor(minY), y1 = Math.floor(maxY - eps);
    const z0 = Math.floor(minZ), z1 = Math.floor(maxZ - eps);
    for (let y = y0; y <= y1; y++)
      for (let z = z0; z <= z1; z++)
        for (let x = x0; x <= x1; x++) if (this.isSolid(x, y, z)) return true;
    return false;
  }

  /**
   * Voxel DDA raycast against solid voxels (water/air are skipped).
   * Direction does not need to be normalised. Returns null if nothing within maxDist.
   */
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxDist: number): VoxelHit | null {
    const len = Math.hypot(dx, dy, dz);
    if (!(len > 0) || !Number.isFinite(len)) return null;
    dx /= len;
    dy /= len;
    dz /= len;

    let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz);
    const stepX = dx > 0 ? 1 : -1, stepY = dy > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
    const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
    const tDeltaY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
    const tDeltaZ = dz !== 0 ? Math.abs(1 / dz) : Infinity;
    let tMaxX = dx !== 0 ? ((dx > 0 ? x + 1 - ox : ox - x) * tDeltaX) : Infinity;
    let tMaxY = dy !== 0 ? ((dy > 0 ? y + 1 - oy : oy - y) * tDeltaY) : Infinity;
    let tMaxZ = dz !== 0 ? ((dz > 0 ? z + 1 - oz : oz - z) * tDeltaZ) : Infinity;

    let t = 0;
    let nx = 0, ny = 0, nz = 0;
    // Hard cap on iterations as a NaN/infinite-loop guard.
    const maxSteps = Math.ceil(maxDist * 3) + 8;
    // A ray stays inside one chunk for many steps. While it does, `d` is that chunk's voxels
    // and `li` the local index of (x, y, z), stepped along with it; crossing a chunk face (or
    // being outside the world) sets `d` back to null and the next step locates the voxel again.
    let d: Uint8Array | null = null;
    let li = 0;
    const edgeX = stepX > 0 ? 0 : 15, edgeY = stepY > 0 ? 0 : 15, edgeZ = stepZ > 0 ? 0 : 15;
    for (let i = 0; i < maxSteps; i++) {
      let id: BlockId;
      if (d !== null) id = d[li] as BlockId;
      else if (y < 0) id = BlockId.Bedrock;
      else if (!(y < this.sizeY && x >= 0 && z >= 0 && x < this.sizeX && z < this.sizeZ)) id = BlockId.Air;
      else {
        const k = (x >> 4) + (z >> 4) * this.chunksX + (y >> 4) * this.chunkLayer;
        d = this.voxels[k] ?? this.thaw(k);
        li = (x & 15) | ((z & 15) << 4) | ((y & 15) << 8);
        id = d[li] as BlockId;
      }
      if (SOLID[id] === 1) {
        return {
          x, y, z, nx, ny, nz,
          px: ox + dx * t, py: oy + dy * t, pz: oz + dz * t,
          distance: t,
          block: id,
        };
      }
      if (tMaxX <= tMaxY && tMaxX <= tMaxZ) {
        t = tMaxX; tMaxX += tDeltaX; x += stepX; nx = -stepX; ny = 0; nz = 0;
        li += stepX;
        if ((x & 15) === edgeX) d = null;
      } else if (tMaxY <= tMaxZ) {
        t = tMaxY; tMaxY += tDeltaY; y += stepY; nx = 0; ny = -stepY; nz = 0;
        li += stepY << 8;
        if ((y & 15) === edgeY) d = null;
      } else {
        t = tMaxZ; tMaxZ += tDeltaZ; z += stepZ; nx = 0; ny = 0; nz = -stepZ;
        li += stepZ << 4;
        if ((z & 15) === edgeZ) d = null;
      }
      if (t > maxDist) return null;
    }
    return null;
  }

  /** True if nothing solid lies on the segment a->b. */
  lineOfSight(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 1e-6) return true;
    return this.raycast(ax, ay, az, dx, dy, dz, dist) === null;
  }

  // ---------------------------------------------------------------- destruction

  /**
   * Carve a (slightly ragged) sphere out of the world. Returns every removed solid
   * voxel (for debris + prefab damage tracking). Bedrock / indestructible blocks and
   * the y==0 layer are never removed. Water inside the sphere is removed silently.
   */
  carveSphere(cx: number, cy: number, cz: number, radius: number, opts: CarveOptions = {}): VoxelRecord[] {
    const removed: VoxelRecord[] = [];
    if (!(radius > 0) || !Number.isFinite(cx + cy + cz + radius)) return removed;
    const jitter = opts.jitter ?? 0.35;
    const x0 = Math.floor(cx - radius), x1 = Math.floor(cx + radius);
    const y0 = Math.max(1, Math.floor(cy - radius)), y1 = Math.min(this.sizeY - 1, Math.floor(cy + radius));
    const z0 = Math.floor(cz - radius), z1 = Math.floor(cz + radius);
    for (let y = y0; y <= y1; y++) {
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          const id = this.getBlock(x, y, z);
          if (id === BlockId.Air || INDESTRUCTIBLE[id] === 1) continue;
          const ddx = x + 0.5 - cx, ddy = y + 0.5 - cy, ddz = z + 0.5 - cz;
          const r = radius - jitter * hash3(x, y, z) * Math.min(1.5, radius * 0.5);
          if (ddx * ddx + ddy * ddy + ddz * ddz > r * r) continue;
          if (this.setBlock(x, y, z, BlockId.Air)) {
            if (SOLID[id] === 1 && !opts.silent) removed.push({ x, y, z, id });
          }
        }
      }
    }
    return removed;
  }
}
