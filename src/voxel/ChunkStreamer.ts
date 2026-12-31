/**
 * ChunkStreamer — which 16 x 16 chunk columns have a mesh, and in which order the missing ones
 * get one. Pure set logic: no three.js, no clock, no allocation after warm-up, and no cost that
 * grows with the world (a rescan walks the square around the view; the queue and the loaded list
 * are bounded by the view radius).
 *
 * A column is WANTED while its centre is within `radius` chunks of the view and stays LOADED
 * until its centre is further than `radius + UNLOAD_MARGIN` (hysteresis, so pacing along a
 * chunk border never thrashes). Wanted columns wait in a queue; `next()` hands out the best one:
 * nearest first, leaning forward along the view's velocity so a fast flight meshes what is ahead.
 *
 * A loaded column is VEILED while every part of it is further than the distance at which the fog
 * curtain turns opaque (`veilDistance`): all of it is exactly the fog colour. The ring of such
 * columns out to the unload radius is there for hysteresis. Their meshes are still drawn (a
 * fog-coloured ridge hides what stands behind it), but what cannot show through the fog, such as
 * their lantern halos, is not.
 *
 * Only meshes stream. Voxel data, prefab tables and props are never touched from here.
 */

/** Voxels per column edge (`CHUNK_SIZE`, repeated here so this file imports nothing). */
export const COLUMN_SIZE = 16;
/** Columns whose centre is within this many chunks of the view are loaded. */
export const VIEW_RADIUS = 14;
/** A loaded column is kept until it is this many chunks beyond the view radius. */
export const UNLOAD_MARGIN = 2;
/** `VIEW_RADIUS + UNLOAD_MARGIN`. */
export const UNLOAD_RADIUS = VIEW_RADIUS + UNLOAD_MARGIN;
/** Limits of the view radius (the tuner offers 10..18; `?view=N` may go lower for tests). */
export const MIN_VIEW_RADIUS = 3;
export const MAX_VIEW_RADIUS = 20;
/** Voxel data stays dense this many chunks beyond the unload radius (the mesher reads neighbours). */
export const HOT_MARGIN = 1;
/** Speed (voxels / second) at which the forward bias is fully on. */
const BIAS_FULL_SPEED = 20;
/** Below this speed the order is plain nearest-first. */
const BIAS_MIN_SPEED = 1;
/** How strongly the order leans forward: a column dead ahead counts as this much nearer. */
const FORWARD_BIAS = 0.5;

/** The fog curtain at the default view radius: clear up to START voxels, opaque haze from END. */
export const CURTAIN_START = 160;
export const CURTAIN_END = 208;

export const COLUMN_UNLOADED = 0;
export const COLUMN_QUEUED = 1;
export const COLUMN_LOADED = 2;

export function clampViewRadius(r: number): number {
  if (!Number.isFinite(r)) return VIEW_RADIUS;
  return Math.max(MIN_VIEW_RADIUS, Math.min(MAX_VIEW_RADIUS, Math.round(r)));
}

/**
 * Distance (voxels) at which the fog curtain is fully opaque for a view radius. One chunk inside
 * the radius: every voxel nearer than `(radius - 0.71) * 16` lies in a wanted column, so nothing
 * unmeshed can show through once the queue has drained.
 */
export function curtainEnd(radius: number): number {
  return (radius - 1) * COLUMN_SIZE;
}

/** Distance (voxels) at which the fog curtain starts, scaled with the view radius. */
export function curtainStart(radius: number): number {
  return (curtainEnd(radius) * CURTAIN_START) / CURTAIN_END;
}

/** Slack (voxels) beyond the curtain's end before a column counts as veiled by it. */
export const VEIL_MARGIN = 1;

/**
 * Horizontal distance (voxels) beyond which a column is wholly inside the opaque part of the fog
 * curtain: every fragment of it is exactly the fog colour, whatever is there. The curtain goes
 * by the true distance from the camera, which is never less than the horizontal one.
 */
export function veilDistance(radius: number): number {
  return curtainEnd(radius) + VEIL_MARGIN;
}

/** Is some part of column (cx, cz) within `distance` voxels (horizontally) of the point? */
export function columnWithin(cx: number, cz: number, x: number, z: number, distance: number): boolean {
  const nx = Math.max(cx * COLUMN_SIZE, Math.min(x, (cx + 1) * COLUMN_SIZE)) - x;
  const nz = Math.max(cz * COLUMN_SIZE, Math.min(z, (cz + 1) * COLUMN_SIZE)) - z;
  return nx * nx + nz * nz <= distance * distance;
}

export class ChunkStreamer {
  /** Columns along X and Z. A column's id is `cx + cz * columnsX`. */
  readonly columnsX: number;
  readonly columnsZ: number;
  /** Per column: COLUMN_UNLOADED, COLUMN_QUEUED or COLUMN_LOADED. One byte per column. */
  private readonly state: Uint8Array;
  /** Per column: 1 while it is loaded and wholly behind the opaque part of the fog curtain. */
  private readonly veiled: Uint8Array;
  private veiledTotal = 0;
  private veil = true;
  private readonly queue: number[] = [];
  private readonly loaded: number[] = [];
  private readonly unloads: number[] = [];
  private readonly changes: number[] = [];
  private r = VIEW_RADIUS;
  /** View position in chunk units. */
  private vx = Infinity;
  private vz = Infinity;
  /** Unit direction of travel and how much the order leans along it (0..1). */
  private ux = 0;
  private uz = 0;
  private bias = 0;
  private stale = true;
  /** Distance in voxels from the view to the centre of the column `next()` returned last. */
  lastDistance = 0;

  constructor(columnsX: number, columnsZ: number, radius = VIEW_RADIUS) {
    this.columnsX = Math.max(1, columnsX | 0);
    this.columnsZ = Math.max(1, columnsZ | 0);
    this.state = new Uint8Array(this.columnsX * this.columnsZ);
    this.veiled = new Uint8Array(this.state.length);
    this.r = clampViewRadius(radius);
  }

  /** View radius in chunks. */
  get radius(): number {
    return this.r;
  }

  get unloadRadius(): number {
    return this.r + UNLOAD_MARGIN;
  }

  /** Change the view radius. Takes effect at the next `update()`. */
  setRadius(radius: number): void {
    const r = clampViewRadius(radius);
    if (r === this.r) return;
    this.r = r;
    this.stale = true;
  }

  /** The most columns that can ever be loaded at once, whatever the world size. */
  get maxLoaded(): number {
    const u = this.unloadRadius + 1;
    return Math.min(this.state.length, Math.ceil(Math.PI * u * u));
  }

  get loadedCount(): number {
    return this.loaded.length;
  }

  /** Columns waiting for a mesh. */
  get queuedCount(): number {
    return this.queue.length;
  }

  /** The loaded columns, in no particular order. Valid until the next `update()` or `next()`. */
  get loadedColumns(): readonly number[] {
    return this.loaded;
  }

  /** Loaded columns that are wholly behind the opaque part of the fog curtain. */
  get veiledCount(): number {
    return this.veiledTotal;
  }

  /** Is this column loaded and wholly behind the opaque part of the fog curtain? */
  isVeiled(column: number): boolean {
    return this.veiled[column] === 1;
  }

  /**
   * Columns that stayed loaded through the last `update()` but went behind the curtain or came
   * out of it (ask `isVeiled`). Columns that loaded or unloaded are not listed. The array is
   * reused: read it before the next call.
   */
  get veilChanges(): readonly number[] {
    return this.changes;
  }

  /** Turn the veil rule off (no loaded column counts as veiled) or back on. For probes. */
  setVeil(on: boolean): void {
    if (on === this.veil) return;
    this.veil = on;
    this.stale = true;
  }

  stateOf(column: number): number {
    return this.state[column] ?? COLUMN_UNLOADED;
  }

  isLoaded(cx: number, cz: number): boolean {
    return cx >= 0 && cz >= 0 && cx < this.columnsX && cz < this.columnsZ && this.state[cx + cz * this.columnsX] === COLUMN_LOADED;
  }

  /** View position of the last `update()`, in voxels. */
  get viewX(): number {
    return this.vx * COLUMN_SIZE;
  }

  get viewZ(): number {
    return this.vz * COLUMN_SIZE;
  }

  /**
   * Move the view (voxels) and tell how it is moving (voxels / second, used only to order the
   * queue). Returns the columns that just left: the caller disposes their meshes. The array is
   * reused: read it before the next call.
   */
  update(viewX: number, viewZ: number, velX = 0, velZ = 0): readonly number[] {
    const unloads = this.unloads, changes = this.changes;
    unloads.length = 0;
    changes.length = 0;
    const speed = Math.sqrt(velX * velX + velZ * velZ);
    if (speed >= BIAS_MIN_SPEED && Number.isFinite(speed)) {
      this.ux = velX / speed;
      this.uz = velZ / speed;
      this.bias = Math.min(1, speed / BIAS_FULL_SPEED) * FORWARD_BIAS;
    } else this.bias = 0;
    if (!Number.isFinite(viewX + viewZ)) return unloads;
    const vx = viewX / COLUMN_SIZE, vz = viewZ / COLUMN_SIZE;
    if (!this.stale && vx === this.vx && vz === this.vz) return unloads;
    this.stale = false;
    this.vx = vx;
    this.vz = vz;
    const cols = this.columnsX, state = this.state, veiled = this.veiled;
    const r2 = this.r * this.r, u = this.unloadRadius, u2 = u * u;
    const draw = this.veil ? veilDistance(this.r) : Infinity;

    // Loaded columns beyond the unload radius leave; the rest go behind the curtain or come out.
    const loaded = this.loaded;
    for (let i = loaded.length - 1; i >= 0; i--) {
      const col = loaded[i];
      const cx = col % cols, cz = (col - cx) / cols;
      const dx = cx + 0.5 - vx, dz = cz + 0.5 - vz;
      if (dx * dx + dz * dz <= u2) {
        const hidden = columnWithin(cx, cz, viewX, viewZ, draw) ? 0 : 1;
        if (hidden !== veiled[col]) {
          veiled[col] = hidden;
          this.veiledTotal += hidden === 1 ? 1 : -1;
          changes.push(col);
        }
        continue;
      }
      state[col] = COLUMN_UNLOADED;
      if (veiled[col] === 1) {
        veiled[col] = 0;
        this.veiledTotal--;
      }
      loaded[i] = loaded[loaded.length - 1];
      loaded.pop();
      unloads.push(col);
    }
    // Queued columns that fell out of the view radius before they were meshed are forgotten.
    const queue = this.queue;
    for (let i = queue.length - 1; i >= 0; i--) {
      const col = queue[i];
      const cx = col % cols, cz = (col - cx) / cols;
      const dx = cx + 0.5 - vx, dz = cz + 0.5 - vz;
      if (dx * dx + dz * dz <= r2) continue;
      state[col] = COLUMN_UNLOADED;
      queue[i] = queue[queue.length - 1];
      queue.pop();
    }
    // Columns inside the view radius that have no mesh yet join the queue.
    const x0 = Math.max(0, Math.floor(vx - this.r - 0.5)), x1 = Math.min(cols - 1, Math.ceil(vx + this.r - 0.5));
    const z0 = Math.max(0, Math.floor(vz - this.r - 0.5)), z1 = Math.min(this.columnsZ - 1, Math.ceil(vz + this.r - 0.5));
    for (let cz = z0; cz <= z1; cz++) {
      const dz = cz + 0.5 - vz, dz2 = dz * dz;
      for (let cx = x0; cx <= x1; cx++) {
        const col = cx + cz * cols;
        if (state[col] !== COLUMN_UNLOADED) continue;
        const dx = cx + 0.5 - vx;
        if (dx * dx + dz2 > r2) continue;
        state[col] = COLUMN_QUEUED;
        queue.push(col);
      }
    }
    return unloads;
  }

  /**
   * The next column to mesh, or -1 when nothing waits. The column counts as loaded from here on.
   * Order: nearest first, with columns ahead of a moving view counted as nearer.
   */
  next(): number {
    const queue = this.queue;
    const n = queue.length;
    if (n === 0) return -1;
    const cols = this.columnsX, vx = this.vx, vz = this.vz, ux = this.ux, uz = this.uz, bias = this.bias;
    let best = 0, bestScore = Infinity, bestDist = 0;
    for (let i = 0; i < n; i++) {
      const col = queue[i];
      const cx = col % cols, cz = (col - cx) / cols;
      const dx = cx + 0.5 - vx, dz = cz + 0.5 - vz;
      const d = Math.sqrt(dx * dx + dz * dz);
      const score = d - bias * (dx * ux + dz * uz);
      if (score < bestScore || (score === bestScore && col < queue[best])) {
        bestScore = score;
        best = i;
        bestDist = d;
      }
    }
    const col = queue[best];
    queue[best] = queue[n - 1];
    queue.pop();
    this.state[col] = COLUMN_LOADED;
    this.loaded.push(col);
    this.lastDistance = bestDist * COLUMN_SIZE;
    // A column mostly loads behind the curtain: it enters at the view radius, a chunk further out.
    const cx = col % cols;
    if (this.veil && !columnWithin(cx, (col - cx) / cols, vx * COLUMN_SIZE, vz * COLUMN_SIZE, veilDistance(this.r))) {
      this.veiled[col] = 1;
      this.veiledTotal++;
    }
    return col;
  }

  /**
   * Should the voxel data of this chunk column stay dense? True under every loaded mesh and a
   * margin beyond (the sweeper's `keepHot`).
   */
  keepHot(cx: number, cz: number): boolean {
    const h = this.unloadRadius + HOT_MARGIN;
    const dx = cx + 0.5 - this.vx, dz = cz + 0.5 - this.vz;
    if (dx * dx + dz * dz <= h * h) return true;
    return cx >= 0 && cz >= 0 && cx < this.columnsX && cz < this.columnsZ && this.state[cx + cz * this.columnsX] !== COLUMN_UNLOADED;
  }

  /**
   * Columns that are not loaded although some part of them is within `distance` voxels of the
   * point. The fog curtain needs this to be zero inside its start distance. For tests and probes.
   */
  unloadedWithin(x: number, z: number, distance: number): number {
    const cols = this.columnsX;
    const x0 = Math.max(0, Math.floor((x - distance) / COLUMN_SIZE)), x1 = Math.min(cols - 1, Math.floor((x + distance) / COLUMN_SIZE));
    const z0 = Math.max(0, Math.floor((z - distance) / COLUMN_SIZE)), z1 = Math.min(this.columnsZ - 1, Math.floor((z + distance) / COLUMN_SIZE));
    let n = 0;
    for (let cz = z0; cz <= z1; cz++)
      for (let cx = x0; cx <= x1; cx++) {
        if (this.state[cx + cz * cols] === COLUMN_LOADED) continue;
        const nx = Math.max(cx * COLUMN_SIZE, Math.min(x, (cx + 1) * COLUMN_SIZE)) - x;
        const nz = Math.max(cz * COLUMN_SIZE, Math.min(z, (cz + 1) * COLUMN_SIZE)) - z;
        if (nx * nx + nz * nz < distance * distance) n++;
      }
    return n;
  }

  /** Forget everything (every column unloaded, nothing queued). The caller disposes its meshes. */
  clear(): void {
    this.state.fill(COLUMN_UNLOADED);
    this.veiled.fill(0);
    this.veiledTotal = 0;
    this.queue.length = 0;
    this.loaded.length = 0;
    this.unloads.length = 0;
    this.changes.length = 0;
    this.stale = true;
  }
}
