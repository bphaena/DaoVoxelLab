/**
 * Which cracked voxels get a crack instance. Pure (no three.js), tested in Node.
 *
 * Cracked voxels in loaded columns with at least one non-opaque neighbour, nearest the view
 * first, up to the cap; when the cap bites, stage 3 outranks stage 2 outranks stage 1. The walk
 * covers only the durability buckets of the chunks within `range` chunks of the view, so its
 * cost follows the damage nearby, never the size of the world.
 */
import { OPAQUE } from '../blocks';
import type { Durability } from '../Durability';
import { BLOCK_MAX_TENTHS, crackStage } from '../hardness';
import type { VoxelWorld } from '../VoxelWorld';
import { CRACK_VARIANTS } from './atlas';

/** Most crack instances ever drawn (one draw call). */
export const MAX_CRACK_INSTANCES = 4096;
/** Chunks around the view whose cracks are considered. */
export const CRACK_RANGE = 6;

export interface CrackPicks {
  /** Instances picked by the last `pickCracks`. */
  count: number;
  /** x, y, z per instance. */
  readonly cells: Int32Array;
  /** stage (1..3), variant (0..3) per instance. */
  readonly info: Uint8Array;
}

export function createCrackPicks(cap = MAX_CRACK_INSTANCES): CrackPicks {
  return { count: 0, cells: new Int32Array(cap * 3), info: new Uint8Array(cap * 2) };
}

/** The crack pattern a voxel keeps for life: a hash of its cell. */
export function crackVariant(x: number, y: number, z: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) % CRACK_VARIANTS;
}

/** Does the voxel show a face: is any of its six neighbours not opaque? */
export function isExposed(world: VoxelWorld, x: number, y: number, z: number): boolean {
  return (
    OPAQUE[world.getBlock(x + 1, y, z)] === 0 || OPAQUE[world.getBlock(x - 1, y, z)] === 0 ||
    OPAQUE[world.getBlock(x, y + 1, z)] === 0 || OPAQUE[world.getBlock(x, y - 1, z)] === 0 ||
    OPAQUE[world.getBlock(x, y, z + 1)] === 0 || OPAQUE[world.getBlock(x, y, z - 1)] === 0
  );
}

// Candidate scratch, grown as needed and reused between calls.
let candCell = new Int32Array(3 * 1024);
let candStage = new Uint8Array(1024);
let candDist = new Float64Array(1024);
let candBucket = new Uint32Array(1024);
let order = new Uint32Array(1024);
let chosen = new Uint32Array(1024);

function grow(n: number): void {
  if (n <= candStage.length) return;
  const size = Math.max(n, candStage.length * 2);
  const cell = new Int32Array(size * 3);
  cell.set(candCell);
  candCell = cell;
  const stage = new Uint8Array(size);
  stage.set(candStage);
  candStage = stage;
  const dist = new Float64Array(size);
  dist.set(candDist);
  candDist = dist;
  candBucket = new Uint32Array(size);
  order = new Uint32Array(size);
  chosen = new Uint32Array(size);
}

/** Buckets of the counting sort: one per whole squared voxel of distance, per stage rank. */
const DIST_BUCKETS = 32768;
const bucketStart = new Uint32Array(DIST_BUCKETS * 3 + 1);

/**
 * Sort the candidates `from[0..n)` into `order[0..n)` by distance (then index), or with
 * `byStage` by stage (worst first) and then distance. A counting sort on the whole squared
 * distance puts everything within one unit of its place in a single pass; an insertion sort
 * over that nearly sorted list makes the order exact. No comparator callback, no allocation:
 * a full cap costs a fraction of a millisecond.
 */
function sortCandidates(from: Uint32Array | null, n: number, byStage: boolean): void {
  const buckets = byStage ? DIST_BUCKETS * 3 : DIST_BUCKETS;
  bucketStart.fill(0, 0, buckets + 1);
  for (let i = 0; i < n; i++) {
    const c = from ? from[i] : i;
    const d = candDist[c] < DIST_BUCKETS - 1 ? candDist[c] | 0 : DIST_BUCKETS - 1;
    candBucket[c] = byStage ? (3 - candStage[c]) * DIST_BUCKETS + d : d;
    bucketStart[candBucket[c] + 1]++;
  }
  for (let b = 1; b <= buckets; b++) bucketStart[b] += bucketStart[b - 1];
  for (let i = 0; i < n; i++) {
    const c = from ? from[i] : i;
    order[bucketStart[candBucket[c]]++] = c;
  }
  for (let i = 1; i < n; i++) {
    const c = order[i], bucket = candBucket[c], dist = candDist[c];
    let j = i - 1;
    while (j >= 0 && candBucket[order[j]] === bucket && (candDist[order[j]] > dist || (candDist[order[j]] === dist && order[j] > c))) {
      order[j + 1] = order[j];
      j--;
    }
    order[j + 1] = c;
  }
}

/**
 * Fill `out` with the crack instances to draw from `view`. `loaded(cx, cz)` says whether a
 * chunk column has a mesh. Returns the count (also `out.count`).
 */
export function pickCracks(
  world: VoxelWorld,
  durability: Durability,
  loaded: (cx: number, cz: number) => boolean,
  view: { x: number; y: number; z: number },
  out: CrackPicks,
  range = CRACK_RANGE,
): number {
  out.count = 0;
  const cap = Math.floor(out.cells.length / 3);
  if (durability.size === 0 || cap === 0) return 0;
  const vcx = Math.floor(view.x / 16), vcz = Math.floor(view.z / 16);
  const cx0 = Math.max(0, vcx - range), cx1 = Math.min(world.chunksX - 1, vcx + range);
  const cz0 = Math.max(0, vcz - range), cz1 = Math.min(world.chunksZ - 1, vcz + range);
  let n = 0;
  for (let cz = cz0; cz <= cz1; cz++) {
    for (let cx = cx0; cx <= cx1; cx++) {
      if (!loaded(cx, cz)) continue;
      for (let cy = 0; cy < world.chunksY; cy++) {
        const bucket = durability.inChunk(world.chunkKey(cx, cy, cz));
        if (!bucket) continue;
        grow(n + bucket.size);
        for (const [li, tenths] of bucket) {
          const x = (cx << 4) | (li & 15), y = (cy << 4) | (li >> 8), z = (cz << 4) | ((li >> 4) & 15);
          const stage = crackStage(tenths, BLOCK_MAX_TENTHS[world.getBlock(x, y, z)]);
          if (stage === 0 || !isExposed(world, x, y, z)) continue;
          candCell[n * 3] = x;
          candCell[n * 3 + 1] = y;
          candCell[n * 3 + 2] = z;
          candStage[n] = stage;
          const dx = x + 0.5 - view.x, dy = y + 0.5 - view.y, dz = z + 0.5 - view.z;
          candDist[n] = dx * dx + dy * dy + dz * dz;
          n++;
        }
      }
    }
  }
  if (n === 0) return 0;
  let count = n;
  if (n > cap) {
    // The cap bites: the worst cracks first, the nearest of each stage; then those, nearest first.
    sortCandidates(null, n, true);
    count = cap;
    chosen.set(order.subarray(0, count));
    sortCandidates(chosen, count, false);
  } else {
    sortCandidates(null, n, false);
  }
  for (let i = 0; i < count; i++) {
    const c = order[i];
    const x = candCell[c * 3], y = candCell[c * 3 + 1], z = candCell[c * 3 + 2];
    out.cells[i * 3] = x;
    out.cells[i * 3 + 1] = y;
    out.cells[i * 3 + 2] = z;
    out.info[i * 2] = candStage[c];
    out.info[i * 2 + 1] = crackVariant(x, y, z);
  }
  out.count = count;
  return count;
}
