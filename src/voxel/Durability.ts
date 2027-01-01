/**
 * Durability — what is left of every damaged block. Pure data (no three.js, no DOM).
 *
 * Sparse: a pristine block has no entry, so the store is as big as what has been hit. Entries
 * are bucketed per chunk (`world.chunkKey`) under the chunk-local index `x | z << 4 | y << 8`
 * and hold the remaining hit points in tenths (1..65535).
 *
 * This is the data tier. Mesh streaming, `world.sweep` freezing and column unloads never touch
 * it: the chunk store's run-length freeze concerns block ids only. The one thing that drops an
 * entry from outside is the voxel itself changing (`world.onChange`): a block that was carved,
 * rebuilt by a builder, hammered back or overwritten is always pristine.
 * `world.restoreBox` / `world.restore` bypass change events, so a reset calls `clearBox`.
 */
import { BLOCK_MAX_TENTHS, crackStage } from './hardness';
import type { VoxelWorld } from './VoxelWorld';

export type DamageResult = 'none' | 'cracked' | 'broken';
export type DurabilityListener = (chunkKey: number) => void;

export interface Cell {
  x: number;
  y: number;
  z: number;
}

/** Hard cap on entries. Past it the least damaged entries go first: they are the ones nobody can see. */
export const DURABILITY_CAP = 200_000;
/** Fraction of the cap freed by one eviction pass, so passes stay rare. */
const EVICT_FRACTION = 0.05;
const EVICT_BUCKETS = 256;

export class Durability {
  /** chunkKey -> (local index 0..4095 -> remaining hp in tenths). */
  private readonly chunks = new Map<number, Map<number, number>>();
  private readonly listeners: DurabilityListener[] = [];
  private count = 0;
  private readonly unsubscribe: () => void;
  readonly cap: number;

  constructor(private readonly world: VoxelWorld, opts: { cap?: number } = {}) {
    this.cap = Math.max(1, Math.floor(opts.cap ?? DURABILITY_CAP));
    this.unsubscribe = world.onChange((x, y, z) => {
      if (this.count !== 0) this.drop(x, y, z);
    });
  }

  /** Stop listening to the world (tests, tools). */
  dispose(): void {
    this.unsubscribe();
  }

  /** Number of damaged blocks on record. */
  get size(): number {
    return this.count;
  }

  private key(x: number, y: number, z: number): number {
    return this.world.chunkKey(x >> 4, y >> 4, z >> 4);
  }

  private emit(chunkKey: number): void {
    for (let i = 0; i < this.listeners.length; i++) this.listeners[i](chunkKey);
  }

  private drop(x: number, y: number, z: number): boolean {
    const ck = this.key(x, y, z);
    const bucket = this.chunks.get(ck);
    if (!bucket || !bucket.delete((x & 15) | ((z & 15) << 4) | ((y & 15) << 8))) return false;
    if (bucket.size === 0) this.chunks.delete(ck);
    this.count--;
    this.emit(ck);
    return true;
  }

  /**
   * Take `amount` hit points off the block at a voxel. 'broken' means it has none left: its
   * entry is gone and the caller carves the voxel. Air, indestructible blocks, the bedrock
   * layer and anything outside the world take nothing.
   */
  damage(x: number, y: number, z: number, amount: number): DamageResult {
    if (!(amount > 0) || !Number.isFinite(amount) || y < 1 || !this.world.inBounds(x, y, z)) return 'none';
    const max = BLOCK_MAX_TENTHS[this.world.getBlock(x, y, z)];
    if (max === 0) return 'none';
    const tenths = Math.round(amount * 10);
    if (tenths <= 0) return 'none';
    const ck = this.key(x, y, z);
    const li = (x & 15) | ((z & 15) << 4) | ((y & 15) << 8);
    let bucket = this.chunks.get(ck);
    const had = bucket?.get(li);
    const left = (had ?? max) - tenths;
    if (left <= 0) {
      if (had !== undefined) {
        bucket!.delete(li);
        if (bucket!.size === 0) this.chunks.delete(ck);
        this.count--;
      }
      this.emit(ck);
      return 'broken';
    }
    if (!bucket) this.chunks.set(ck, (bucket = new Map()));
    bucket.set(li, left);
    if (had === undefined && ++this.count > this.cap) this.evict();
    this.emit(ck);
    return 'cracked';
  }

  /** Remaining hit points of the block at a voxel (its full hit points when pristine; 0 if it cannot be damaged). */
  hp(x: number, y: number, z: number): number {
    if (!this.world.inBounds(x, y, z)) return 0;
    const had = this.chunks.get(this.key(x, y, z))?.get((x & 15) | ((z & 15) << 4) | ((y & 15) << 8));
    return (had ?? BLOCK_MAX_TENTHS[this.world.getBlock(x, y, z)]) / 10;
  }

  /** Crack stage: 0 pristine, 1 above two thirds of its hit points, 2 above one third, 3 at or below. */
  stage(x: number, y: number, z: number): 0 | 1 | 2 | 3 {
    if (this.count === 0 || !this.world.inBounds(x, y, z)) return 0;
    const had = this.chunks.get(this.key(x, y, z))?.get((x & 15) | ((z & 15) << 4) | ((y & 15) << 8));
    if (had === undefined) return 0;
    return crackStage(had, BLOCK_MAX_TENTHS[this.world.getBlock(x, y, z)]);
  }

  /** Make one block whole again. True if it was damaged. */
  heal(x: number, y: number, z: number): boolean {
    return this.world.inBounds(x, y, z) && this.drop(x, y, z);
  }

  /** Heal up to `budget` damaged blocks within `radius` of a point, nearest first. Returns how many. */
  healNear(point: Cell, radius: number, budget: number): number {
    if (this.count === 0 || !(radius > 0) || !(budget >= 1)) return 0;
    const found: { x: number; y: number; z: number; d: number }[] = [];
    const r2 = radius * radius;
    this.forEachIn(
      { x: Math.floor(point.x - radius), y: Math.floor(point.y - radius), z: Math.floor(point.z - radius) },
      { x: Math.floor(point.x + radius), y: Math.floor(point.y + radius), z: Math.floor(point.z + radius) },
      (x, y, z) => {
        const dx = x + 0.5 - point.x, dy = y + 0.5 - point.y, dz = z + 0.5 - point.z;
        const d = dx * dx + dy * dy + dz * dz;
        if (d <= r2) found.push({ x, y, z, d });
      },
    );
    found.sort((a, b) => a.d - b.d || a.y - b.y || a.z - b.z || a.x - b.x);
    const n = Math.min(found.length, Math.floor(budget));
    for (let i = 0; i < n; i++) this.drop(found[i].x, found[i].y, found[i].z);
    return n;
  }

  /** Heal every damaged block in the inclusive box (the builders, per prefab). Returns how many. */
  healBox(min: Cell, max: Cell): number {
    if (this.count === 0) return 0;
    const hit: number[] = [];
    this.forEachIn(min, max, (x, y, z) => hit.push(x, y, z));
    for (let i = 0; i < hit.length; i += 3) this.drop(hit[i], hit[i + 1], hit[i + 2]);
    return hit.length / 3;
  }

  /** Forget every entry in the inclusive box (a reset put the generated world back there). */
  clearBox(min: Cell, max: Cell): void {
    this.healBox(min, max);
  }

  /** Forget everything. */
  clear(): void {
    if (this.count === 0) return;
    const keys = [...this.chunks.keys()];
    this.chunks.clear();
    this.count = 0;
    for (const ck of keys) this.emit(ck);
  }

  /** How many damaged blocks the inclusive box holds ("is this prefab worn?"). */
  crackedInBox(min: Cell, max: Cell): number {
    if (this.count === 0) return 0;
    let n = 0;
    this.forEachIn(min, max, () => n++);
    return n;
  }

  /** Visit every damaged block in the inclusive box (cost follows the damage there, not the box). */
  eachInBox(min: Cell, max: Cell, fn: (x: number, y: number, z: number) => void): void {
    if (this.count > 0) this.forEachIn(min, max, fn);
  }

  /** The damaged blocks of one chunk: local index `x | z << 4 | y << 8` -> hp in tenths (overlay, save). */
  inChunk(chunkKey: number): ReadonlyMap<number, number> | undefined {
    return this.chunks.get(chunkKey);
  }

  /** Keys of the chunks that hold at least one damaged block. */
  chunkKeys(): IterableIterator<number> {
    return this.chunks.keys();
  }

  /** Hear of every chunk whose entries change. Returns an unsubscribe function. */
  onChange(listener: DurabilityListener): () => void {
    this.listeners.push(listener);
    return () => {
      const i = this.listeners.indexOf(listener);
      if (i >= 0) this.listeners.splice(i, 1);
    };
  }

  /** One row per chunk: `[chunkKey, index, tenths, index, tenths, ...]`, chunks and indices ascending. */
  serialize(): number[][] {
    const rows: number[][] = [];
    for (const ck of [...this.chunks.keys()].sort((a, b) => a - b)) {
      const bucket = this.chunks.get(ck)!;
      const row = [ck];
      for (const li of [...bucket.keys()].sort((a, b) => a - b)) row.push(li, bucket.get(li)!);
      rows.push(row);
    }
    return rows;
  }

  /** Replace the store's content with `rows`. An entry that no longer fits its voxel is dropped. Returns how many were kept. */
  load(rows: readonly (readonly number[])[]): number {
    this.clear();
    const world = this.world;
    for (const row of rows) {
      const ck = row[0];
      if (!Number.isInteger(ck) || ck < 0 || ck >= world.chunkCount) continue;
      const { cx, cy, cz } = world.chunkCoords(ck);
      let bucket: Map<number, number> | undefined;
      for (let i = 1; i + 1 < row.length; i += 2) {
        const li = row[i], tenths = row[i + 1];
        if (!Number.isInteger(li) || li < 0 || li > 4095 || !Number.isInteger(tenths) || tenths < 1) continue;
        const max = BLOCK_MAX_TENTHS[world.getBlock((cx << 4) | (li & 15), (cy << 4) | (li >> 8), (cz << 4) | ((li >> 4) & 15))];
        if (tenths >= max || this.count >= this.cap) continue;
        if (!bucket) bucket = new Map();
        if (!bucket.has(li)) this.count++;
        bucket.set(li, tenths);
      }
      if (bucket && bucket.size > 0) {
        this.chunks.set(ck, bucket);
        this.emit(ck);
      }
    }
    return this.count;
  }

  static deserialize(world: VoxelWorld, rows: readonly (readonly number[])[], opts?: { cap?: number }): Durability {
    const d = new Durability(world, opts);
    d.load(rows);
    return d;
  }

  /**
   * Visit the entries inside an inclusive box. Walks whichever is shorter: the chunks the box
   * covers, or the chunks that hold entries at all.
   */
  private forEachIn(min: Cell, max: Cell, fn: (x: number, y: number, z: number, tenths: number) => void): void {
    const w = this.world;
    const x0 = Math.max(0, Math.floor(min.x)), y0 = Math.max(0, Math.floor(min.y)), z0 = Math.max(0, Math.floor(min.z));
    const x1 = Math.min(w.sizeX - 1, Math.floor(max.x)), y1 = Math.min(w.sizeY - 1, Math.floor(max.y)), z1 = Math.min(w.sizeZ - 1, Math.floor(max.z));
    if (x1 < x0 || y1 < y0 || z1 < z0) return;
    const visit = (cx: number, cy: number, cz: number, bucket: Map<number, number>): void => {
      const bx = cx << 4, by = cy << 4, bz = cz << 4;
      for (const [li, tenths] of bucket) {
        const x = bx | (li & 15), y = by | (li >> 8), z = bz | ((li >> 4) & 15);
        if (x >= x0 && x <= x1 && y >= y0 && y <= y1 && z >= z0 && z <= z1) fn(x, y, z, tenths);
      }
    };
    const cx0 = x0 >> 4, cy0 = y0 >> 4, cz0 = z0 >> 4, cx1 = x1 >> 4, cy1 = y1 >> 4, cz1 = z1 >> 4;
    const covered = (cx1 - cx0 + 1) * (cy1 - cy0 + 1) * (cz1 - cz0 + 1);
    if (covered <= this.chunks.size) {
      for (let cy = cy0; cy <= cy1; cy++)
        for (let cz = cz0; cz <= cz1; cz++)
          for (let cx = cx0; cx <= cx1; cx++) {
            const bucket = this.chunks.get(w.chunkKey(cx, cy, cz));
            if (bucket) visit(cx, cy, cz, bucket);
          }
    } else {
      for (const [ck, bucket] of this.chunks) {
        const { cx, cy, cz } = w.chunkCoords(ck);
        if (cx >= cx0 && cx <= cx1 && cy >= cy0 && cy <= cy1 && cz >= cz0 && cz <= cz1) visit(cx, cy, cz, bucket);
      }
    }
  }

  /**
   * Over the cap: forget the least damaged entries (highest fraction of hit points left), a
   * batch at a time. Stage 1 goes first by construction, then the best of stage 2, and so on.
   */
  private evict(): void {
    const w = this.world;
    const want = Math.max(1, this.count - this.cap + Math.floor(this.cap * EVICT_FRACTION));
    const histogram = new Uint32Array(EVICT_BUCKETS);
    const bucketOf = (ck: number, li: number, tenths: number): number => {
      const { cx, cy, cz } = w.chunkCoords(ck);
      const max = BLOCK_MAX_TENTHS[w.getBlock((cx << 4) | (li & 15), (cy << 4) | (li >> 8), (cz << 4) | ((li >> 4) & 15))];
      // An entry whose block can no longer be damaged is stale: it goes with the least damaged.
      if (!(max > 0)) return EVICT_BUCKETS - 1;
      return Math.min(EVICT_BUCKETS - 1, Math.floor((tenths / max) * EVICT_BUCKETS));
    };
    for (const [ck, bucket] of this.chunks) for (const [li, tenths] of bucket) histogram[bucketOf(ck, li, tenths)]++;
    // The lowest fraction bucket that still has to lose entries.
    let cut = EVICT_BUCKETS - 1, above = 0;
    while (cut > 0 && above + histogram[cut] < want) above += histogram[cut--];
    let fromCut = want - above;
    for (const [ck, bucket] of this.chunks) {
      let changed = false;
      for (const [li, tenths] of bucket) {
        const b = bucketOf(ck, li, tenths);
        if (b < cut || (b === cut && fromCut <= 0)) continue;
        if (b === cut) fromCut--;
        bucket.delete(li);
        this.count--;
        changed = true;
      }
      if (bucket.size === 0) this.chunks.delete(ck);
      if (changed) this.emit(ck);
    }
  }
}
