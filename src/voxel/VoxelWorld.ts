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
 */
import { BlockId, SOLID, INDESTRUCTIBLE, WALKABLE } from './blocks';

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

function hash3(x: number, y: number, z: number): number {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

export class VoxelWorld {
  readonly sizeX: number;
  readonly sizeY: number;
  readonly sizeZ: number;
  readonly chunksX: number;
  readonly chunksY: number;
  readonly chunksZ: number;
  /** Raw voxel ids, index = x + z*sizeX + y*sizeX*sizeZ. */
  readonly data: Uint8Array;
  /** Bumps on every successful voxel change. */
  revision = 0;

  private dirty = new Set<number>();
  private listeners: VoxelChangeListener[] = [];
  private readonly strideZ: number;
  private readonly strideY: number;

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
    this.data = new Uint8Array(sizeX * sizeY * sizeZ);
    // Permanent bedrock floor.
    this.data.fill(BlockId.Bedrock, 0, this.strideY);
  }

  // ---------------------------------------------------------------- basic access

  inBounds(x: number, y: number, z: number): boolean {
    return x >= 0 && y >= 0 && z >= 0 && x < this.sizeX && y < this.sizeY && z < this.sizeZ;
  }

  index(x: number, y: number, z: number): number {
    return x + z * this.strideZ + y * this.strideY;
  }

  /** Integer voxel coords expected (callers should Math.floor world coords). */
  getBlock(x: number, y: number, z: number): BlockId {
    if (y < 0) return BlockId.Bedrock;
    if (y >= this.sizeY || x < 0 || z < 0 || x >= this.sizeX || z >= this.sizeZ) return BlockId.Air;
    return this.data[x + z * this.strideZ + y * this.strideY] as BlockId;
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
    if (y <= 0 || y >= this.sizeY || x < 0 || z < 0 || x >= this.sizeX || z >= this.sizeZ) return false;
    const i = x + z * this.strideZ + y * this.strideY;
    const old = this.data[i] as BlockId;
    if (old === id) return false;
    this.data[i] = id;
    this.revision++;
    this.markDirtyAround(x, y, z);
    if (this.listeners.length) {
      for (let l = 0; l < this.listeners.length; l++) this.listeners[l](x, y, z, old, id);
    }
    return true;
  }

  /** Inclusive box fill (generation helper). */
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

  private markDirtyAround(x: number, y: number, z: number): void {
    // A voxel change can affect faces + ambient occlusion of the 26 neighbours,
    // so dirty every chunk touched by the 3x3x3 neighbourhood.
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

  // ---------------------------------------------------------------- snapshot / reset

  snapshot(): Uint8Array {
    return this.data.slice();
  }

  /** Restore a snapshot taken from a world of identical size. Marks everything dirty. */
  restore(snap: Uint8Array, opts?: { diff?: boolean }): number {
    if (snap.length !== this.data.length) throw new Error('snapshot size mismatch');
    this.revision++;
    if (!opts?.diff) {
      this.data.set(snap);
      this.markAllDirty();
      return -1;
    }
    // Diff restore: only chunks whose voxels actually change get remeshed.
    const data = this.data;
    let changed = 0, i = 0;
    for (let y = 0; y < this.sizeY; y++)
      for (let z = 0; z < this.sizeZ; z++)
        for (let x = 0; x < this.sizeX; x++, i++) {
          if (data[i] === snap[i]) continue;
          data[i] = snap[i];
          this.markDirtyAround(x, y, z);
          changed++;
        }
    return changed;
  }

  // ---------------------------------------------------------------- queries

  /** y of the first free cell above the highest solid voxel in a column (0 if none... bedrock => >= 1). */
  surfaceY(x: number, z: number): number {
    x = Math.floor(x);
    z = Math.floor(z);
    for (let y = this.sizeY - 1; y >= 0; y--) {
      // Barrier (furniture collision) is never "the ground".
      if (WALKABLE[this.getBlock(x, y, z)] === 1) return y + 1;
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
    for (let i = 0; i < maxSteps; i++) {
      const id = this.getBlock(x, y, z);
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
      } else if (tMaxY <= tMaxZ) {
        t = tMaxY; tMaxY += tDeltaY; y += stepY; nx = 0; ny = -stepY; nz = 0;
      } else {
        t = tMaxZ; tMaxZ += tDeltaZ; z += stepZ; nx = 0; ny = 0; nz = -stepZ;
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
