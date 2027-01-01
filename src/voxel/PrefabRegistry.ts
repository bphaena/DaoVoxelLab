/**
 * PrefabRegistry — blueprint tracking + hammer repair. Pure logic (no three.js / DOM).
 *
 * Every structure registers the voxels inside its bounds as its original blueprint.
 * An `owner` table maps each claimed voxel to its prefab (first registered wins on
 * overlap), and the registry subscribes to `world.onChange`, so ANY edit by anyone
 * (rockets, fireballs, repairs, direct setBlock) keeps the per-prefab set of missing
 * voxels up to date incrementally — no rescans on the hot path.
 *
 * The `owner` and `blueprint` tables are per 16^3 chunk and exist only for chunks that hold
 * an owned voxel (open sky costs nothing). Like the voxels themselves they are data-tier:
 * never discarded, whatever is or is not meshed. Prefab ids are append-only.
 */
import type { IPrefabRegistry, PrefabInfo, PrefabKind, Vec3i } from '../types';
import { BlockId, SOLID } from './blocks';
import type { ChunkView, VoxelRecord, VoxelWorld } from './VoxelWorld';

/** Voxels in one chunk table (local index `x | z << 4 | y << 8`, as in `VoxelWorld`). */
const TABLE = 4096;

interface Avoid {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

interface Candidate {
  idx: number;
  score: number;
}

/** Visits every worn (damaged but standing) block within `maxDist` of a point. See `setWear`. */
export type WearProbe = (x: number, y: number, z: number, maxDist: number, visit: (x: number, y: number, z: number) => void) => void;

export class PrefabRegistry implements IPrefabRegistry {
  readonly prefabs: PrefabInfo[] = [];

  /** Per chunk key: blueprint block id per voxel (only meaningful where owner != 0). */
  private readonly blueprint: (Uint8Array | undefined)[] = [];
  /** Per chunk key: prefab id + 1 that owns each voxel, 0 = unowned. Missing table = nothing owned in the chunk. */
  private readonly owner: (Uint16Array | undefined)[] = [];
  /** Per prefab: world indices (`world.index`) of blueprint voxels that currently differ from the blueprint. */
  private readonly missing: Set<number>[] = [];
  /**
   * Ids of the prefabs that have missing voxels, ascending. Every "which prefab is damaged"
   * query walks this list, so its cost follows the damage, not the number of prefabs in the world.
   */
  private readonly damaged: number[] = [];
  private missingTotal = 0;
  private readonly missingListeners = new Set<(prefab: PrefabInfo) => void>();
  /** Per prefab built on a sealed world: the cells its stamp carved (rooms, doorways), see `setCarved`. */
  private readonly carved = new Map<number, number[]>();
  private readonly unsubscribe: () => void;
  private readonly sx: number;
  private readonly sxz: number;
  private readonly cx: number;
  private readonly cxz: number;
  private candidates: Candidate[] = [];
  /** `mark()`: how many prefabs there were, their voxel totals, and the tables as they stood (copied on first write). */
  private marked = -1;
  private markedTotals: number[] = [];
  private readonly markedTables = new Map<number, { own: Uint16Array | undefined; bp: Uint8Array | undefined }>();

  private wear: WearProbe | null = null;

  constructor(private readonly world: VoxelWorld) {
    this.sx = world.sizeX;
    this.sxz = world.sizeX * world.sizeZ;
    this.cx = world.chunksX;
    this.cxz = world.chunksX * world.chunksZ;
    this.unsubscribe = world.onChange((x, y, z, _old, now) => this.onVoxelChanged(x, y, z, now));
  }

  dispose(): void {
    this.unsubscribe();
    this.missingListeners.clear();
  }

  /**
   * Called whenever a prefab's `missingVoxels` changed (damage, repair, release, resync).
   * Lets a watcher follow the prefabs that changed instead of polling all of them. Returns
   * the unsubscribe.
   */
  onMissingChanged(fn: (prefab: PrefabInfo) => void): () => void {
    this.missingListeners.add(fn);
    return () => {
      this.missingListeners.delete(fn);
    };
  }

  /** Bring `missingVoxels`, the damaged list and the total in step with a prefab's missing set. */
  private sync(p: number): void {
    const info = this.prefabs[p];
    const now = this.missing[p].size, was = info.missingVoxels;
    if (now === was) return;
    info.missingVoxels = now;
    this.missingTotal += now - was;
    if (was === 0 || now === 0) {
      const list = this.damaged;
      let lo = 0, hi = list.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (list[mid] < p) lo = mid + 1;
        else hi = mid;
      }
      if (was === 0) list.splice(lo, 0, p);
      else if (list[lo] === p) list.splice(lo, 1);
    }
    if (this.missingListeners.size > 0) for (const fn of this.missingListeners) fn(info);
  }

  // ------------------------------------------------------------------ registration

  register(name: string, min: Vec3i, max: Vec3i, kind: PrefabKind = 'structure'): PrefabInfo {
    const w = this.world;
    const x0 = Math.max(0, Math.min(min.x, max.x)), x1 = Math.min(w.sizeX - 1, Math.max(min.x, max.x));
    const y0 = Math.max(0, Math.min(min.y, max.y)), y1 = Math.min(w.sizeY - 1, Math.max(min.y, max.y));
    const z0 = Math.max(0, Math.min(min.z, max.z)), z1 = Math.min(w.sizeZ - 1, Math.max(min.z, max.z));
    const id = this.prefabs.length;
    let total = 0;
    // Which voxel a prefab gets does not depend on the order they are visited in, so the box
    // is walked chunk by chunk and chunks of open air are skipped without a table.
    const claim = (c: ChunkView): void => {
      if (c.uniform === BlockId.Air || c.uniform === BlockId.Bedrock || c.uniform === BlockId.Barrier) return;
      const d = c.data;
      const ax = Math.max(x0 - c.x0, 0), bx = Math.min(x1 - c.x0, 15);
      const ay = Math.max(y0 - c.y0, 0), by = Math.min(y1 - c.y0, 15);
      const az = Math.max(z0 - c.z0, 0), bz = Math.min(z1 - c.z0, 15);
      this.keep(c.key);
      let own = this.owner[c.key], bp = this.blueprint[c.key];
      for (let ly = ay; ly <= by; ly++) {
        for (let lz = az; lz <= bz; lz++) {
          let li = ax | (lz << 4) | (ly << 8);
          for (let lx = ax; lx <= bx; lx++, li++) {
            const block = d[li];
            // Bedrock can never be removed, so it is not worth tracking. Barrier belongs to the
            // PropField (furniture collision) and is never part of a building's blueprint.
            if (block === BlockId.Air || block === BlockId.Bedrock || block === BlockId.Barrier) continue;
            if (own === undefined) {
              own = this.owner[c.key] = new Uint16Array(TABLE);
              bp = this.blueprint[c.key] = new Uint8Array(TABLE);
            } else if (own[li] !== 0) continue;
            own[li] = id + 1;
            bp![li] = block;
            total++;
          }
        }
      }
    };
    if (x0 <= x1 && y0 <= y1 && z0 <= z1) w.forEachChunk({ min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 } }, claim);
    const info: PrefabInfo = {
      id,
      name,
      kind,
      min: { x: x0, y: y0, z: z0 },
      max: { x: x1, y: y1, z: z1 },
      totalVoxels: total,
      missingVoxels: 0,
    };
    this.prefabs.push(info);
    this.missing.push(new Set());
    return info;
  }

  // ------------------------------------------------------------------ what generation built, and going back to it

  /**
   * Generation is done: everything registered from here on is "built since" (a commission).
   * `truncate()` goes back to exactly this point, so the tables a later registration or release
   * writes to are copied the first time they are touched.
   */
  mark(): void {
    this.marked = this.prefabs.length;
    this.markedTotals = this.prefabs.map((p) => p.totalVoxels);
    this.markedTables.clear();
  }

  /** How many prefabs generation registered (`mark()`), or every prefab when it was never called. */
  get generated(): number {
    return this.marked < 0 ? this.prefabs.length : this.marked;
  }

  /** Before a chunk's tables change after `mark()`: keep them as they were. True when a copy was taken. */
  private keep(ck: number): boolean {
    if (this.marked < 0 || this.markedTables.has(ck)) return false;
    const own = this.owner[ck], bp = this.blueprint[ck];
    this.markedTables.set(ck, { own, bp });
    // The live tables become the copies, so nobody holding the old arrays sees later writes.
    if (own !== undefined) {
      this.owner[ck] = own.slice();
      this.blueprint[ck] = bp!.slice();
    }
    return own !== undefined;
  }

  /**
   * Forget every prefab registered since `mark()` and give the generated ones back every voxel
   * those took from them (a loaded save brings its own commissions). The voxels themselves are
   * not touched: the caller restores the world and then calls `resync()`.
   */
  truncate(): void {
    if (this.marked < 0) return;
    for (const [ck, t] of this.markedTables) {
      this.owner[ck] = t.own;
      this.blueprint[ck] = t.bp;
    }
    this.markedTables.clear();
    for (let id = this.prefabs.length - 1; id >= this.marked; id--) {
      const set = this.missing[id];
      if (set.size > 0) {
        set.clear();
        this.sync(id);
      }
      this.carved.delete(id);
    }
    this.prefabs.length = this.marked;
    this.missing.length = this.marked;
    for (let id = 0; id < this.marked; id++) this.prefabs[id].totalVoxels = this.markedTotals[id];
  }

  /** Give up ownership of one voxel (resource nodes). The voxel stops counting as blueprint. */
  release(x: number, y: number, z: number): void {
    if (!this.world.inBounds(x, y, z)) return;
    const ck = (x >> 4) + (z >> 4) * this.cx + (y >> 4) * this.cxz;
    let own = this.owner[ck];
    if (own === undefined) return;
    const li = (x & 15) | ((z & 15) << 4) | ((y & 15) << 8);
    const o = own[li];
    if (o === 0) return;
    if (this.keep(ck)) own = this.owner[ck]!;
    own[li] = 0;
    const i = x + z * this.sx + y * this.sxz;
    const p = this.prefabs[o - 1];
    p.totalVoxels--;
    if (this.missing[o - 1].delete(i)) this.sync(o - 1);
  }

  private onVoxelChanged(x: number, y: number, z: number, now: BlockId): void {
    const ck = (x >> 4) + (z >> 4) * this.cx + (y >> 4) * this.cxz;
    const own = this.owner[ck];
    if (own === undefined) return;
    const li = (x & 15) | ((z & 15) << 4) | ((y & 15) << 8);
    const o = own[li];
    if (o === 0) return;
    const i = x + z * this.sx + y * this.sxz;
    const set = this.missing[o - 1];
    if (now === this.blueprint[ck]![li]) {
      if (set.delete(i)) this.sync(o - 1);
    } else if (!set.has(i)) {
      set.add(i);
      this.sync(o - 1);
    }
  }

  /**
   * Recompute every missing set from scratch. Needed after `world.restoreBox()` /
   * `world.restore()` (which bypass change listeners), e.g. on town reset. Walks chunk by
   * chunk and skips every chunk that has no owner table.
   */
  resync(): void {
    const world = this.world;
    const found: number[][] = [];
    for (let p = 0; p < this.prefabs.length; p++) found.push([]);
    world.forEachChunk(null, (c) => {
      const own = this.owner[c.key];
      if (own === undefined) return;
      const bp = this.blueprint[c.key]!, d = c.data;
      for (let li = 0; li < TABLE; li++) {
        const o = own[li];
        if (o !== 0 && d[li] !== bp[li]) found[o - 1].push(world.index(c.x0 + (li & 15), c.y0 + (li >> 8), c.z0 + ((li >> 4) & 15)));
      }
    });
    for (let p = 0; p < this.prefabs.length; p++) {
      // Ascending voxel key, the order a flat scan fills the sets in (ties in the queries
      // below go to the first voxel a set yields).
      const list = found[p].sort((a, b) => a - b);
      const set = this.missing[p];
      set.clear();
      for (let i = 0; i < list.length; i++) set.add(list[i]);
      this.sync(p);
    }
  }

  // ------------------------------------------------------------------ structures built after generation

  /**
   * Remember the cells a structure's stamp carved out (rooms, doorways). Carved cells are not
   * blueprint voxels — nothing owns them — so without this a pristine restore would fill a
   * commissioned building's rooms back in with the meadow it was dug into. `registerStamp`
   * calls this for stamps placed on a sealed world.
   */
  setCarved(prefabId: number, cells: readonly number[]): void {
    if (!this.prefabs[prefabId]) return;
    if (cells.length > 0) this.carved.set(prefabId, cells.slice());
    else this.carved.delete(prefabId);
  }

  /**
   * Stand a prefab up exactly as built: its carved cells are emptied (where no prefab owns
   * them) and every blueprint voxel is put back. Returns the number of voxels changed.
   */
  rebuild(prefabId: number): number {
    if (!this.prefabs[prefabId]) return 0;
    let n = 0;
    const cells = this.carved.get(prefabId);
    if (cells) {
      for (let i = 0; i < cells.length; i++) {
        const idx = cells[i];
        const y = Math.floor(idx / this.sxz);
        const rem = idx - y * this.sxz;
        const z = Math.floor(rem / this.sx);
        const x = rem - z * this.sx;
        if (this.prefabAt(x, y, z) === null && this.world.setBlock(x, y, z, BlockId.Air)) n++;
      }
    }
    return n + this.repairPrefab(prefabId, Infinity).length;
  }

  /**
   * After the world was put back to pristine (and `resync()` has run): re-apply every prefab
   * registered since `firstId`, i.e. everything built after generation. Returns voxels changed.
   */
  rebuildFrom(firstId: number): number {
    let n = 0;
    for (let id = Math.max(0, firstId); id < this.prefabs.length; id++) n += this.rebuild(id);
    return n;
  }

  // ------------------------------------------------------------------ queries

  integrity(prefabId: number): number {
    const p = this.prefabs[prefabId];
    if (!p || p.totalVoxels <= 0) return 1;
    return 1 - p.missingVoxels / p.totalVoxels;
  }

  /** Total missing voxels across all prefabs. */
  totalMissing(): number {
    return this.missingTotal;
  }

  /** Prefab that owns the voxel, or null. */
  prefabAt(x: number, y: number, z: number): PrefabInfo | null {
    if (!this.world.inBounds(x, y, z)) return null;
    const own = this.owner[(x >> 4) + (z >> 4) * this.cx + (y >> 4) * this.cxz];
    if (own === undefined) return null;
    const o = own[(x & 15) | ((z & 15) << 4) | ((y & 15) << 8)];
    return o === 0 ? null : this.prefabs[o - 1];
  }

  /** Blueprint block id at a voxel (Air when unowned). */
  blueprintAt(x: number, y: number, z: number): BlockId {
    if (!this.world.inBounds(x, y, z)) return BlockId.Air;
    const ck = (x >> 4) + (z >> 4) * this.cx + (y >> 4) * this.cxz;
    const own = this.owner[ck];
    if (own === undefined) return BlockId.Air;
    const li = (x & 15) | ((z & 15) << 4) | ((y & 15) << 8);
    return own[li] === 0 ? BlockId.Air : (this.blueprint[ck]![li] as BlockId);
  }

  private static boxDistSq(p: PrefabInfo, x: number, y: number, z: number): number {
    const dx = x < p.min.x ? p.min.x - x : x > p.max.x + 1 ? x - (p.max.x + 1) : 0;
    const dy = y < p.min.y ? p.min.y - y : y > p.max.y + 1 ? y - (p.max.y + 1) : 0;
    const dz = z < p.min.z ? p.min.z - z : z > p.max.z + 1 ? z - (p.max.z + 1) : 0;
    return dx * dx + dy * dy + dz * dz;
  }

  /** Collect missing voxels within radius into this.candidates (score = distance^2). Returns lowest y found. */
  private collect(x: number, y: number, z: number, radius: number): number {
    const out = this.candidates;
    out.length = 0;
    if (!(radius > 0) || !Number.isFinite(x + y + z + radius)) return 0;
    const r2 = radius * radius;
    const sx = this.sx, sxz = this.sxz;
    let lowest = Infinity;
    for (let k = 0; k < this.damaged.length; k++) {
      const p = this.damaged[k];
      const set = this.missing[p];
      if (PrefabRegistry.boxDistSq(this.prefabs[p], x, y, z) > r2) continue;
      for (const idx of set) {
        const vy = Math.floor(idx / sxz);
        const rem = idx - vy * sxz;
        const vz = Math.floor(rem / sx);
        const vx = rem - vz * sx;
        const dx = vx + 0.5 - x, dy = vy + 0.5 - y, dz = vz + 0.5 - z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > r2) continue;
        out.push({ idx, score: d2 });
        if (vy < lowest) lowest = vy;
      }
    }
    return lowest;
  }

  private record(idx: number): VoxelRecord {
    const y = Math.floor(idx / this.sxz);
    const rem = idx - y * this.sxz;
    const z = Math.floor(rem / this.sx);
    const x = rem - z * this.sx;
    // Only ever called for indices taken from a missing set, so the chunk has a table.
    const bp = this.blueprint[(x >> 4) + (z >> 4) * this.cx + (y >> 4) * this.cxz]!;
    return { x, y, z, id: bp[(x & 15) | ((z & 15) << 4) | ((y & 15) << 8)] as BlockId };
  }

  missingNear(x: number, y: number, z: number, radius: number, limit?: number): VoxelRecord[] {
    this.collect(x, y, z, radius);
    const c = this.candidates;
    if (limit !== undefined && c.length > limit) {
      c.sort((a, b) => a.score - b.score);
      c.length = Math.max(0, Math.floor(limit));
    }
    const out: VoxelRecord[] = new Array(c.length);
    for (let i = 0; i < c.length; i++) out[i] = this.record(c[i].idx);
    return out;
  }

  repairNear(x: number, y: number, z: number, radius: number, maxVoxels: number, avoid?: Avoid): VoxelRecord[] {
    const restored: VoxelRecord[] = [];
    if (!(maxVoxels > 0)) return restored;
    const lowest = this.collect(x, y, z, radius);
    const c = this.candidates;
    if (c.length === 0) return restored;
    // Nearest first, with a bias toward low voxels so structures regrow from the ground up.
    for (let i = 0; i < c.length; i++) {
      const vy = Math.floor(c[i].idx / this.sxz);
      c[i].score = Math.sqrt(c[i].score) + (vy - lowest) * 1.25;
    }
    c.sort((a, b) => a.score - b.score || a.idx - b.idx);
    for (let i = 0; i < c.length && restored.length < maxVoxels; i++) {
      const rec = this.record(c[i].idx);
      if (
        avoid &&
        SOLID[rec.id] === 1 &&
        rec.x < avoid.maxX && rec.x + 1 > avoid.minX &&
        rec.y < avoid.maxY && rec.y + 1 > avoid.minY &&
        rec.z < avoid.maxZ && rec.z + 1 > avoid.minZ
      ) {
        continue;
      }
      if (this.world.setBlock(rec.x, rec.y, rec.z, rec.id)) restored.push(rec);
    }
    return restored;
  }

  repairPrefab(prefabId: number, maxVoxels: number, avoid?: Avoid): VoxelRecord[] {
    const restored: VoxelRecord[] = [];
    const set = this.missing[prefabId];
    if (!set || set.size === 0 || !(maxVoxels > 0)) return restored;
    // World index grows with y first, so ascending index = lowest voxels first.
    const list = Array.from(set).sort((a, b) => a - b);
    for (let i = 0; i < list.length && restored.length < maxVoxels; i++) {
      const rec = this.record(list[i]);
      if (
        avoid &&
        SOLID[rec.id] === 1 &&
        rec.x < avoid.maxX && rec.x + 1 > avoid.minX &&
        rec.y < avoid.maxY && rec.y + 1 > avoid.minY &&
        rec.z < avoid.maxZ && rec.z + 1 > avoid.minZ
      ) {
        continue;
      }
      if (this.world.setBlock(rec.x, rec.y, rec.z, rec.id)) restored.push(rec);
    }
    return restored;
  }

  nearestMissing(prefabId: number, x: number, y: number, z: number): Vec3i | null {
    const set = this.missing[prefabId];
    if (!set || set.size === 0) return null;
    const sx = this.sx, sxz = this.sxz;
    let best: Vec3i | null = null, bestD = Infinity;
    for (const idx of set) {
      const vy = Math.floor(idx / sxz);
      const rem = idx - vy * sxz;
      const vz = Math.floor(rem / sx);
      const vx = rem - vz * sx;
      const dx = vx + 0.5 - x, dy = vy + 0.5 - y, dz = vz + 0.5 - z;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < bestD) {
        bestD = d;
        best = { x: vx, y: vy, z: vz };
      }
    }
    return best;
  }

  /** First prefab with this exact name, or null. */
  findByName(name: string): PrefabInfo | null {
    for (let i = 0; i < this.prefabs.length; i++) if (this.prefabs[i].name === name) return this.prefabs[i];
    return null;
  }

  repairAll(): number {
    let n = 0;
    // A copy: every repaired prefab drops out of the damaged list while this runs.
    const ids = this.damaged.slice();
    for (let k = 0; k < ids.length; k++) {
      const set = this.missing[ids[k]];
      const list = Array.from(set);
      for (let i = 0; i < list.length; i++) {
        const rec = this.record(list[i]);
        if (this.world.setBlock(rec.x, rec.y, rec.z, rec.id)) n++;
      }
    }
    return n;
  }

  nearestDamaged(x: number, y: number, z: number, maxDist: number): PrefabInfo | null {
    if (!(maxDist >= 0) || !Number.isFinite(x + y + z)) return null;
    let best: PrefabInfo | null = null;
    let bestD2 = maxDist * maxDist;
    const sx = this.sx, sxz = this.sxz;
    for (let k = 0; k < this.damaged.length; k++) {
      const p = this.damaged[k];
      const set = this.missing[p];
      if (PrefabRegistry.boxDistSq(this.prefabs[p], x, y, z) > bestD2) continue;
      // Distance to the nearest actually-missing voxel (big ground tiles would otherwise
      // always win just because the player is standing on them).
      for (const idx of set) {
        const vy = Math.floor(idx / sxz);
        const rem = idx - vy * sxz;
        const vz = Math.floor(rem / sx);
        const vx = rem - vz * sx;
        const dx = vx + 0.5 - x, dy = vy + 0.5 - y, dz = vz + 0.5 - z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 <= bestD2) {
          bestD2 = d2;
          best = this.prefabs[p];
        }
      }
    }
    // Nothing is missing nearby: a prefab whose blocks are only cracked is the one to mend.
    if (!best && this.wear) {
      this.wear(x, y, z, maxDist, (vx, vy, vz) => {
        const dx = vx + 0.5 - x, dy = vy + 0.5 - y, dz = vz + 0.5 - z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > bestD2) return;
        const owner = this.prefabAt(vx, vy, vz);
        if (!owner) return;
        bestD2 = d2;
        best = owner;
      });
    }
    return best;
  }

  /**
   * Where worn blocks are, for `nearestDamaged`: a probe that visits every damaged-but-standing
   * block within `maxDist` of a point (the voxel system passes the durability store's). With
   * it, a prefab that is whole but cracked counts as damaged when nothing nearer is missing
   * blocks. The registry keeps no durability of its own. `null` removes the probe.
   */
  setWear(probe: WearProbe | null): void {
    this.wear = probe;
  }

  /**
   * The damaged prefab the player is most plausibly repairing: the one owning the most
   * missing voxels within `radius` of the point, with voxels near the optional aim point
   * counting several times over. Falls back to `nearestDamaged(.., fallbackDist)`.
   */
  focusDamaged(
    x: number,
    y: number,
    z: number,
    radius: number,
    fallbackDist: number,
    aim?: { x: number; y: number; z: number },
    aimRadius = 5,
  ): PrefabInfo | null {
    if (!(radius >= 0) || !Number.isFinite(x + y + z)) return null;
    const r2 = radius * radius;
    const a2 = aimRadius * aimRadius;
    const useAim = !!aim && Number.isFinite(aim.x + aim.y + aim.z);
    const sx = this.sx, sxz = this.sxz;
    let best: PrefabInfo | null = null;
    let bestScore = 0;
    for (let k = 0; k < this.damaged.length; k++) {
      const p = this.damaged[k];
      const set = this.missing[p];
      if (PrefabRegistry.boxDistSq(this.prefabs[p], x, y, z) > r2) continue;
      let score = 0;
      for (const idx of set) {
        const vy = Math.floor(idx / sxz);
        const rem = idx - vy * sxz;
        const vz = Math.floor(rem / sx);
        const vx = rem - vz * sx;
        const dx = vx + 0.5 - x, dy = vy + 0.5 - y, dz = vz + 0.5 - z;
        if (dx * dx + dy * dy + dz * dz > r2) continue;
        score += 1;
        if (useAim) {
          const ex = vx + 0.5 - aim!.x, ey = vy + 0.5 - aim!.y, ez = vz + 0.5 - aim!.z;
          if (ex * ex + ey * ey + ez * ez <= a2) score += 4;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        best = this.prefabs[p];
      }
    }
    return best ?? this.nearestDamaged(x, y, z, fallbackDist);
  }
}
