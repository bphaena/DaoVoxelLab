/**
 * Pathfinder — voxel A* for walking NPCs. Pure logic (VoxelWorld + block tables only), so it
 * runs in Vitest and can be reused headless.
 *
 * A node is a FEET cell (x, y, z): solid voxel below, two non-solid voxels (feet + head).
 * Moves:
 *   - 4 straight + 4 diagonal neighbours on the same level (a diagonal needs both orthogonal
 *     cells standable on that level: no corner cutting);
 *   - step up 1 (needs headroom above the source cell), step down 1;
 *   - drops of 2..allowDrop cells at extra cost (one-way);
 *   - water cells cost x4, so bridges win when there is one.
 *
 * The search is A* with a binary heap and a generation-stamped open-addressing hash (no
 * world-sized arrays). It is capped (`maxExpansions`) and can be time-sliced; when the goal
 * cannot be reached it returns the PARTIAL path to the explored cell nearest the goal.
 */
import { BlockId, SOLID, WALKABLE } from '../voxel/blocks';
import { CHUNK_SIZE, type VoxelWorld } from '../voxel/VoxelWorld';

export interface Cell {
  x: number;
  y: number;
  z: number;
}

export interface PathOptions {
  /** Hard cap on expanded nodes (default 12000). */
  maxExpansions?: number;
  /** Deepest drop (in cells) the walker may take (default 3). */
  allowDrop?: number;
  /** Radius searched for a standable cell when the goal itself is not standable (default 2, 0 disables). */
  goalSnap?: number;
  /** Reserved for path smoothing: cells that must never be skipped. (Paths are not smoothed today.) */
  noSmooth?: (c: Cell) => boolean;
  /** PathService only: set false to bypass the route cache. */
  cache?: boolean;
}

export interface PathResult {
  /** start..end inclusive. When `!reachable` this is the partial path to the explored cell nearest the goal. */
  cells: Cell[];
  reachable: boolean;
  expansions: number;
  cost: number;
  /** True when the open set ran dry: everything reachable from the start was explored (`expansions` cells). */
  exhausted: boolean;
  /** The goal actually searched for (the requested goal, or the standable cell it was snapped to). */
  goal: Cell;
}

export const DEFAULT_MAX_EXPANSIONS = 12000;
export const DEFAULT_ALLOW_DROP = 3;
const WATER_COST = 4;
const STEP_UP_EXTRA = 0.5;
const STEP_DOWN_EXTRA = 0.2;
const DROP_EXTRA_PER_CELL = 1.5;
const SQRT2 = Math.SQRT2;
/**
 * Weighted A*: f = g + 1.2 h. Routes may be up to 20% longer than the optimum, in exchange
 * for 3-15x fewer expansions on long routes (open ground no longer floods equal-f plateaus).
 */
const HEURISTIC_WEIGHT = 1.2;

// ---------------------------------------------------------------------------- cell queries

/**
 * Walkable floor below (solid, and not the invisible Barrier inside furniture), feet + head cells
 * non-solid (water counts as non-solid), inside the map.
 */
export function isStandable(world: VoxelWorld, x: number, y: number, z: number): boolean {
  // Written so that NaN fails the test: the unchecked reads below need real in-bounds coordinates.
  if (!(x >= 0 && z >= 0 && x < world.sizeX && z < world.sizeZ && y >= 1 && y < world.sizeY)) return false;
  // Floor, feet and head in one chunk lookup (above the world reads as Air, which is not solid).
  const c = world.getColumn3(x, y, z);
  return WALKABLE[c & 255] === 1 && SOLID[(c >> 8) & 255] !== 1 && SOLID[c >> 16] !== 1;
}

/**
 * Nearest standable cell to (x, y, z), searching rings of growing horizontal radius and
 * every level within +-maxRadius. Vertical distance is weighted x1.5 so "same floor" wins.
 */
export function nearestStandable(world: VoxelWorld, x: number, y: number, z: number, maxRadius = 4): Cell | null {
  x = Math.floor(x);
  y = Math.floor(y);
  z = Math.floor(z);
  if (isStandable(world, x, y, z)) return { x, y, z };
  let best: Cell | null = null;
  let bestScore = Infinity;
  for (let r = 0; r <= maxRadius; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        for (let dy = -maxRadius; dy <= maxRadius; dy++) {
          const score = dx * dx + dz * dz + dy * dy * 2.25 + (dy > 0 ? 0.01 : 0);
          if (score >= bestScore) continue;
          if (isStandable(world, x + dx, y + dy, z + dz)) {
            bestScore = score;
            best = { x: x + dx, y: y + dy, z: z + dz };
          }
        }
      }
    }
    if (best && bestScore <= (r + 1) * (r + 1)) return best;
  }
  return best;
}

/**
 * Is the single move a -> b legal for a walker (same rules as the search)? Used to check
 * whether a path survived a voxel change.
 */
export function moveLegal(world: VoxelWorld, a: Cell, b: Cell, allowDrop = DEFAULT_ALLOW_DROP): boolean {
  const dx = b.x - a.x, dz = b.z - a.z, dy = b.y - a.y;
  if (Math.abs(dx) > 1 || Math.abs(dz) > 1 || (dx === 0 && dz === 0)) return false;
  if (!isStandable(world, b.x, b.y, b.z)) return false;
  if (dx !== 0 && dz !== 0) {
    return dy === 0 && isStandable(world, a.x + dx, a.y, a.z) && isStandable(world, a.x, a.y, a.z + dz);
  }
  if (dy === 0) return true;
  if (dy === 1) return !world.isSolid(a.x, a.y + 2, a.z);
  if (dy < 0 && -dy <= allowDrop) {
    // Walk out over the edge: the destination column must be open from head height down to b.
    for (let y = a.y + 1; y > b.y; y--) if (world.isSolid(b.x, y, b.z)) return false;
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------- search context

const DIRS: readonly (readonly [number, number])[] = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [1, 1], [1, -1], [-1, 1], [-1, -1],
];

/**
 * One resumable A* search plus its scratch memory. A context runs one search at a time;
 * `begin()` then `step(n)` until it returns true, then `result()`.
 */
export class SearchContext {
  // open-addressing hash: cell key -> node id
  private tableSize = 1 << 15;
  private tableMask = this.tableSize - 1;
  private tKey = new Int32Array(this.tableSize);
  private tVal = new Int32Array(this.tableSize);
  private tGen = new Uint32Array(this.tableSize);
  private gen = 0;
  // node pool
  private cap = 1 << 13;
  private nKey = new Int32Array(this.cap);
  private nG = new Float32Array(this.cap);
  private nH = new Float32Array(this.cap);
  private nParent = new Int32Array(this.cap);
  private nClosed = new Uint8Array(this.cap);
  private count = 0;
  // binary heap of node ids (lazy deletion), ordered by f then h
  private heap = new Int32Array(1 << 13);
  private heapF = new Float32Array(1 << 13);
  private heapSize = 0;

  private world!: VoxelWorld;
  private sx = 0;
  private sxz = 0;
  private gx = 0;
  private gy = 0;
  private gz = 0;
  private goalKey = -1;
  private maxExp = DEFAULT_MAX_EXPANSIONS;
  private allowDrop = DEFAULT_ALLOW_DROP;
  private best = -1;
  private bestH = Infinity;
  private found = -1;
  private exhausted = false;
  private done = true;
  private startCell: Cell | null = null;
  private goalCell: Cell = { x: 0, y: 0, z: 0 };
  expansions = 0;

  get active(): boolean {
    return !this.done;
  }

  begin(world: VoxelWorld, start: Cell, goal: Cell, opts: PathOptions = {}): void {
    this.world = world;
    this.sx = world.sizeX;
    this.sxz = world.sizeX * world.sizeZ;
    this.maxExp = Math.max(1, opts.maxExpansions ?? DEFAULT_MAX_EXPANSIONS);
    this.allowDrop = Math.max(1, opts.allowDrop ?? DEFAULT_ALLOW_DROP);
    this.expansions = 0;
    this.count = 0;
    this.heapSize = 0;
    this.best = -1;
    this.bestH = Infinity;
    this.found = -1;
    this.exhausted = false;
    this.done = false;
    this.gen++;
    if (this.gen >= 0xfffffff0) {
      this.tGen.fill(0);
      this.gen = 1;
    }

    const fx = Math.floor(goal.x), fy = Math.floor(goal.y), fz = Math.floor(goal.z);
    let g: Cell = { x: fx, y: fy, z: fz };
    const snap = opts.goalSnap ?? 2;
    if (snap > 0 && !isStandable(world, fx, fy, fz)) g = nearestStandable(world, fx, fy, fz, snap) ?? g;
    this.goalCell = g;
    this.gx = g.x;
    this.gy = g.y;
    this.gz = g.z;
    this.goalKey = world.inBounds(g.x, g.y, g.z) ? g.x + g.z * this.sx + g.y * this.sxz : -1;

    const s = nearestStandable(world, start.x, start.y, start.z, 3);
    this.startCell = s;
    if (!s) {
      // Nowhere to stand near the start: nothing to search.
      this.exhausted = true;
      this.done = true;
      return;
    }
    const id = this.addNode(s.x + s.z * this.sx + s.y * this.sxz, 0, this.heuristic(s.x, s.y, s.z), -1);
    this.push(id);
  }

  /** Expand up to `budget` nodes. Returns true when the search has finished. */
  step(budget: number): boolean {
    if (this.done) return true;
    const world = this.world;
    const sx = this.sx, sxz = this.sxz;
    const sizeZ = world.sizeZ;
    const allowDrop = this.allowDrop;
    let left = budget;
    while (left > 0) {
      const cur = this.pop();
      if (cur < 0) {
        this.exhausted = true;
        this.done = true;
        return true;
      }
      if (this.nClosed[cur] === 1) continue;
      this.nClosed[cur] = 1;
      const key = this.nKey[cur];
      if (key === this.goalKey) {
        this.found = cur;
        this.done = true;
        return true;
      }
      this.expansions++;
      left--;
      const y = Math.floor(key / sxz);
      const rem = key - y * sxz;
      const z = Math.floor(rem / sx);
      const x = rem - z * sx;
      // "Nearest the goal" for partial results counts height fully, so a walker that cannot
      // reach a goal up on a ledge waits beside it rather than in the pit underneath it.
      const near = this.nH[cur] + Math.abs(y - this.gy) * 0.9;
      if (near < this.bestH) {
        this.bestH = near;
        this.best = cur;
      }
      if (this.expansions >= this.maxExp) {
        this.done = true;
        return true;
      }
      const g = this.nG[cur];

      for (let d = 0; d < 8; d++) {
        const dx = DIRS[d][0], dz = DIRS[d][1];
        const nx = x + dx, nz = z + dz;
        if (nx < 0 || nz < 0 || nx >= sx || nz >= sizeZ) continue;
        let ny = y;
        let cost: number;
        if (d >= 4) {
          // Diagonal: same level only, both orthogonals standable.
          if (!isStandable(world, nx, y, nz) || !isStandable(world, nx, y, z) || !isStandable(world, x, y, nz)) continue;
          cost = SQRT2;
        } else if (isStandable(world, nx, y, nz)) {
          cost = 1;
        } else if (isStandable(world, nx, y + 1, nz) && !world.isSolid(x, y + 2, z)) {
          ny = y + 1;
          cost = 1 + STEP_UP_EXTRA;
        } else {
          // Step down / drop: the column we walk out into must be open at feet + head height.
          if (SOLID[world.getBlockUnchecked(nx, y, nz)] === 1 || (y + 1 < world.sizeY && SOLID[world.getBlockUnchecked(nx, y + 1, nz)] === 1)) continue;
          let drop = 0;
          for (let k = 1; k <= allowDrop; k++) {
            if (y - k < 1) break;
            if (SOLID[world.getBlockUnchecked(nx, y - k, nz)] === 1) break; // floor reached without a standable cell above it
            if (isStandable(world, nx, y - k, nz)) {
              drop = k;
              break;
            }
          }
          if (drop === 0) continue;
          ny = y - drop;
          cost = 1 + (drop === 1 ? STEP_DOWN_EXTRA : drop * DROP_EXTRA_PER_CELL);
        }
        const nkey = nx + nz * sx + ny * sxz;
        if (world.getBlockUnchecked(nx, ny, nz) === BlockId.Water) cost *= WATER_COST;
        const ng = g + cost;
        const existing = this.lookup(nkey);
        if (existing >= 0) {
          if (this.nClosed[existing] === 1 || ng >= this.nG[existing] - 1e-4) continue;
          this.nG[existing] = ng;
          this.nParent[existing] = cur;
          this.push(existing);
        } else {
          const id = this.addNode(nkey, ng, this.heuristic(nx, ny, nz), cur);
          this.push(id);
        }
      }
    }
    return false;
  }

  result(): PathResult {
    const reachable = this.found >= 0;
    const end = reachable ? this.found : this.best;
    const cells: Cell[] = [];
    let cost = 0;
    if (end >= 0) {
      cost = this.nG[end];
      for (let n = end; n >= 0; n = this.nParent[n]) {
        const key = this.nKey[n];
        const y = Math.floor(key / this.sxz);
        const rem = key - y * this.sxz;
        const z = Math.floor(rem / this.sx);
        cells.push({ x: rem - z * this.sx, y, z });
      }
      cells.reverse();
    } else if (this.startCell) {
      cells.push(this.startCell);
    }
    return {
      cells,
      reachable,
      expansions: this.expansions,
      cost,
      exhausted: this.exhausted,
      goal: { x: this.goalCell.x, y: this.goalCell.y, z: this.goalCell.z },
    };
  }

  /** Abort the running search (its scratch is reused by the next `begin`). */
  abort(): void {
    this.done = true;
  }

  // ---- internals

  private heuristic(x: number, y: number, z: number): number {
    const dx = Math.abs(x - this.gx), dz = Math.abs(z - this.gz);
    const lo = dx < dz ? dx : dz, hi = dx < dz ? dz : dx;
    // Octile distance; the small vertical term only breaks ties (kept tiny so h stays admissible in practice).
    return hi + (SQRT2 - 1) * lo + Math.abs(y - this.gy) * 0.1;
  }

  private addNode(key: number, g: number, h: number, parent: number): number {
    if (this.count >= this.cap) this.growPool();
    const id = this.count++;
    this.nKey[id] = key;
    this.nG[id] = g;
    this.nH[id] = h;
    this.nParent[id] = parent;
    this.nClosed[id] = 0;
    if (this.count * 2 > this.tableSize) this.growTable();
    this.insert(key, id);
    return id;
  }

  private growPool(): void {
    const cap = this.cap * 2;
    const grow = <T extends Int32Array | Float32Array | Uint8Array>(a: T, ctor: new (n: number) => T): T => {
      const n = new ctor(cap);
      n.set(a);
      return n;
    };
    this.nKey = grow(this.nKey, Int32Array);
    this.nG = grow(this.nG, Float32Array);
    this.nH = grow(this.nH, Float32Array);
    this.nParent = grow(this.nParent, Int32Array);
    this.nClosed = grow(this.nClosed, Uint8Array);
    this.cap = cap;
  }

  private growTable(): void {
    this.tableSize *= 2;
    this.tableMask = this.tableSize - 1;
    this.tKey = new Int32Array(this.tableSize);
    this.tVal = new Int32Array(this.tableSize);
    this.tGen = new Uint32Array(this.tableSize);
    for (let id = 0; id < this.count; id++) this.insert(this.nKey[id], id);
  }

  private slot(key: number): number {
    return (Math.imul(key, 0x9e3779b1) >>> 0) & this.tableMask;
  }

  private insert(key: number, id: number): void {
    let s = this.slot(key);
    while (this.tGen[s] === this.gen) s = (s + 1) & this.tableMask;
    this.tGen[s] = this.gen;
    this.tKey[s] = key;
    this.tVal[s] = id;
  }

  private lookup(key: number): number {
    let s = this.slot(key);
    while (this.tGen[s] === this.gen) {
      if (this.tKey[s] === key) return this.tVal[s];
      s = (s + 1) & this.tableMask;
    }
    return -1;
  }

  private push(id: number): void {
    if (this.heapSize >= this.heap.length) {
      const h = new Int32Array(this.heap.length * 2);
      h.set(this.heap);
      this.heap = h;
      const f = new Float32Array(this.heapF.length * 2);
      f.set(this.heapF);
      this.heapF = f;
    }
    const f = this.nG[id] + this.nH[id] * HEURISTIC_WEIGHT;
    const heap = this.heap, hf = this.heapF;
    let i = this.heapSize++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (hf[p] <= f) break;
      heap[i] = heap[p];
      hf[i] = hf[p];
      i = p;
    }
    heap[i] = id;
    hf[i] = f;
  }

  private pop(): number {
    if (this.heapSize === 0) return -1;
    const heap = this.heap, hf = this.heapF;
    const top = heap[0];
    const n = --this.heapSize;
    if (n > 0) {
      const id = heap[n], f = hf[n];
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && hf[c + 1] < hf[c]) c++;
        if (hf[c] >= f) break;
        heap[i] = heap[c];
        hf[i] = hf[c];
        i = c;
      }
      heap[i] = id;
      hf[i] = f;
    }
    return top;
  }
}

const syncContext = new SearchContext();

/** Solve one path to completion (synchronous). */
export function findPath(world: VoxelWorld, start: Cell, goal: Cell, opts?: PathOptions): PathResult {
  syncContext.begin(world, start, goal, opts);
  while (!syncContext.step(4096)) {
    /* run to completion */
  }
  return syncContext.result();
}

// ---------------------------------------------------------------------------- service

export interface PathServiceOptions {
  /**
   * Deterministic mode: when > 0, `update()` ignores the millisecond budget and expands
   * exactly up to this many nodes per call (tests / headless runs).
   */
  expansionsPerUpdate?: number;
  /** Max cached routes (default 256, 0 disables the cache). */
  cacheSize?: number;
}

interface Request {
  id: number;
  start: Cell;
  goal: Cell;
  cb: (r: PathResult) => void;
  opts?: PathOptions;
}

interface CacheEntry {
  result: PathResult;
  /** Chunk-column indices the route crosses and their stamps at solve time. */
  cols: number[];
  stamps: number[];
  epoch: number;
}

/**
 * Budgeted path queue + route cache. One per world.
 *
 * Call `update()` once per frame. Requests are answered FIFO; a long search is time-sliced
 * across frames. Cached routes are dropped when any voxel changes in a chunk column they
 * cross. `world.restoreBox()` bypasses change listeners, but it bumps `world.revision`, which
 * the service notices on its next call and treats as "everything changed".
 */
export class PathService {
  /** Total nodes expanded by queued searches (debug / perf HUD). */
  totalExpansions = 0;
  /** Milliseconds spent in the last `update()` (0 in deterministic mode). */
  lastUpdateMs = 0;

  private readonly colsX: number;
  private readonly stamps: Uint32Array;
  private epoch = 1;
  private seenRevision: number;
  private readonly unsubscribe: () => void;
  private readonly queue: Request[] = [];
  private active: Request | null = null;
  private readonly ctx = new SearchContext();
  private readonly syncCtx = new SearchContext();
  private nextId = 1;
  private readonly cache = new Map<string, CacheEntry>();
  private readonly cacheSize: number;
  readonly expansionsPerUpdate: number;

  constructor(readonly world: VoxelWorld, opts: PathServiceOptions = {}) {
    this.colsX = world.chunksX;
    this.stamps = new Uint32Array(world.chunksX * world.chunksZ);
    this.seenRevision = world.revision;
    this.expansionsPerUpdate = opts.expansionsPerUpdate ?? 0;
    this.cacheSize = opts.cacheSize ?? 256;
    this.unsubscribe = world.onChange((x, _y, z) => {
      this.stamps[(x >> 4) + (z >> 4) * this.colsX]++;
      this.seenRevision = world.revision;
    });
  }

  dispose(): void {
    this.unsubscribe();
    this.queue.length = 0;
    this.active = null;
    this.cache.clear();
  }

  /** Number of requests waiting or running. */
  get pending(): number {
    return this.queue.length + (this.active ? 1 : 0);
  }

  /** Treat every column as changed (also called automatically after `world.restoreBox()`). */
  invalidateAll(): void {
    this.epoch++;
    this.cache.clear();
    this.seenRevision = this.world.revision;
  }

  private sync(): void {
    if (this.world.revision !== this.seenRevision) this.invalidateAll();
  }

  /** Bumps whenever any voxel in the chunk column containing (x, z) changes. */
  columnStamp(x: number, z: number): number {
    this.sync();
    const cx = Math.floor(x) >> 4, cz = Math.floor(z) >> 4;
    if (cx < 0 || cz < 0 || cx >= this.colsX || cz >= this.world.chunksZ) return this.epoch;
    return this.stamps[cx + cz * this.colsX] + this.epoch * 0x10000;
  }

  /** Queue a search. The callback fires from a later `update()` (never synchronously). */
  request(start: Cell, goal: Cell, cb: (r: PathResult) => void, opts?: PathOptions): number {
    const id = this.nextId++;
    this.queue.push({ id, start: { x: start.x, y: start.y, z: start.z }, goal: { x: goal.x, y: goal.y, z: goal.z }, cb, opts });
    return id;
  }

  cancel(id: number): void {
    if (this.active && this.active.id === id) {
      this.ctx.abort();
      this.active = null;
      return;
    }
    for (let i = 0; i < this.queue.length; i++)
      if (this.queue[i].id === id) {
        this.queue.splice(i, 1);
        return;
      }
  }

  /** Run queued searches for up to `budgetMs` (or `expansionsPerUpdate` nodes in deterministic mode). */
  update(budgetMs = 1.5): void {
    this.sync();
    if (!this.active && this.queue.length === 0) {
      this.lastUpdateMs = 0;
      return;
    }
    const det = this.expansionsPerUpdate > 0;
    const t0 = det ? 0 : now();
    let left = det ? this.expansionsPerUpdate : Infinity;
    for (;;) {
      if (!this.active) {
        const next = this.queue.shift();
        if (!next) break;
        const hit = this.cacheGet(next);
        if (hit) {
          next.cb(hit);
          continue;
        }
        this.active = next;
        this.ctx.begin(this.world, next.start, next.goal, next.opts);
      }
      const before = this.ctx.expansions;
      const slice = det ? Math.min(256, left) : 256;
      const finished = this.ctx.step(slice);
      const used = this.ctx.expansions - before;
      this.totalExpansions += used;
      left -= Math.max(1, used);
      if (finished) {
        const req = this.active;
        this.active = null;
        const res = this.ctx.result();
        this.cachePut(req, res);
        req.cb(res);
      }
      if (det ? left <= 0 : now() - t0 >= budgetMs) break;
    }
    this.lastUpdateMs = det ? 0 : now() - t0;
  }

  /** Run every queued request to completion (tests, hydrate-at-boot). */
  flush(): void {
    this.sync();
    while (this.active || this.queue.length > 0) {
      if (!this.active) {
        const next = this.queue.shift()!;
        const hit = this.cacheGet(next);
        if (hit) {
          next.cb(hit);
          continue;
        }
        this.active = next;
        this.ctx.begin(this.world, next.start, next.goal, next.opts);
      }
      const before = this.ctx.expansions;
      const finished = this.ctx.step(4096);
      this.totalExpansions += this.ctx.expansions - before;
      if (finished) {
        const req = this.active;
        this.active = null;
        const res = this.ctx.result();
        this.cachePut(req, res);
        req.cb(res);
      }
    }
  }

  solveSync(start: Cell, goal: Cell, opts?: PathOptions): PathResult {
    this.sync();
    const req: Request = { id: 0, start, goal, cb: noop, opts };
    const hit = this.cacheGet(req);
    if (hit) return hit;
    this.syncCtx.begin(this.world, start, goal, opts);
    while (!this.syncCtx.step(4096)) {
      /* run to completion */
    }
    const res = this.syncCtx.result();
    this.cachePut(req, res);
    return res;
  }

  /** Every cell from `fromIndex` on is still standable and every step between them still legal. */
  pathStillValid(cells: Cell[], fromIndex = 0, allowDrop = DEFAULT_ALLOW_DROP): boolean {
    const w = this.world;
    const i0 = Math.max(0, fromIndex);
    if (i0 >= cells.length) return true;
    if (!isStandable(w, cells[i0].x, cells[i0].y, cells[i0].z)) return false;
    for (let i = i0 + 1; i < cells.length; i++) if (!moveLegal(w, cells[i - 1], cells[i], allowDrop)) return false;
    return true;
  }

  // ---- route cache

  private static key(r: Request): string {
    const o = r.opts;
    return `${Math.floor(r.start.x)},${Math.floor(r.start.y)},${Math.floor(r.start.z)}>${Math.floor(r.goal.x)},${Math.floor(r.goal.y)},${Math.floor(r.goal.z)}|${o?.maxExpansions ?? 0},${o?.allowDrop ?? 0},${o?.goalSnap ?? -1}`;
  }

  private cacheGet(r: Request): PathResult | null {
    if (this.cacheSize <= 0 || r.opts?.cache === false) return null;
    const k = PathService.key(r);
    const e = this.cache.get(k);
    if (!e) return null;
    let ok = e.epoch === this.epoch;
    for (let i = 0; ok && i < e.cols.length; i++) if (this.stamps[e.cols[i]] !== e.stamps[i]) ok = false;
    if (!ok) {
      this.cache.delete(k);
      return null;
    }
    // Refresh LRU position.
    this.cache.delete(k);
    this.cache.set(k, e);
    return e.result;
  }

  private cachePut(r: Request, res: PathResult): void {
    // Only complete routes are worth remembering (failures depend on everything explored).
    if (this.cacheSize <= 0 || r.opts?.cache === false || !res.reachable) return;
    const cols: number[] = [];
    const stamps: number[] = [];
    let last = -1;
    for (const c of res.cells) {
      // A voxel change next door can also break a step, so remember the 3x3 column block
      // around cells that sit on a chunk border.
      for (let dz = -1; dz <= 1; dz++)
        for (let dx = -1; dx <= 1; dx++) {
          const cx = (c.x + dx) >> 4, cz = (c.z + dz) >> 4;
          if (cx < 0 || cz < 0 || cx >= this.colsX || cz >= this.world.chunksZ) continue;
          const col = cx + cz * this.colsX;
          if (col === last || cols.indexOf(col) >= 0) continue;
          last = col;
          cols.push(col);
          stamps.push(this.stamps[col]);
        }
    }
    const k = PathService.key(r);
    this.cache.delete(k);
    this.cache.set(k, { result: res, cols, stamps, epoch: this.epoch });
    if (this.cache.size > this.cacheSize) {
      const first = this.cache.keys().next().value;
      if (first !== undefined) this.cache.delete(first);
    }
  }
}

function noop(): void {}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : 0;
}

/** Chunk size re-export so callers can reason about column stamps. */
export const PATH_COLUMN_SIZE = CHUNK_SIZE;
