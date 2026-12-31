/**
 * ChunkRenderer — meshes 16^3 chunks with the greedy mesher, for the chunk columns the
 * `ChunkStreamer` keeps around the view, and rebuilds chunks from `world.consumeDirtyChunks()`.
 *
 * Chunks are meshed (and cached) individually, but the GPU geometry is stitched per
 * chunk COLUMN: one opaque + one water mesh for each 16x16 footprint. That keeps the
 * draw-call count (main pass + shadow pass) low while a crater still only re-runs the
 * mesher for the few chunks it touched.
 *
 * Two kinds of work, two budgets:
 *  - EDITS (dirty chunks of loaded columns), nearest chunk to the focus point first. Small dirty
 *    sets (explosions, hammer repairs) are always finished in the same frame so destruction
 *    feels instant; only huge sets (town reset) are spread over a few frames. Edits go first.
 *  - STREAMING (columns that entered the view radius), a few milliseconds per frame, nearest
 *    first with a lean along the view's velocity. A column that leaves has its geometry disposed
 *    and its cached mesh data dropped; a dirty flag for a column without a mesh is discarded,
 *    because the column meshes from the current voxel data when it next loads.
 *
 * What is loaded is not all drawn. `cull()` runs before every frame is rendered and decides,
 * per column (rules in ChunkCulling): whether the main pass draws it (its box touches the view
 * frustum), whether the shadow pass does (its shadow can reach the view), and which face
 * directions each pass needs (those turned towards the camera, those turned away from the
 * light). All of it is exact: no pixel changes.
 *
 * Only meshes stream: nothing here ever touches voxel data.
 */
import * as THREE from 'three';
import { meshChunk, type ChunkMeshData, type MeshArrays } from './ChunkMesher';
import type { ChunkMaterials } from './ChunkMaterial';
import {
  boxOutsidePlanes, buildFaceIndex, castsVisibleShadow, createFaceLayout, faceMask, faceWindow, fullWindow, shadowFaceMask,
  sliverSlack,
  type DrawWindow, type FaceLayout,
} from './ChunkCulling';
import { COLUMN_LOADED, ChunkStreamer, VIEW_RADIUS, curtainStart } from './ChunkStreamer';
import { CHUNK_SIZE, type VoxelWorld } from './VoxelWorld';

interface ChunkMeshes {
  opaque: THREE.Mesh | null;
  water: THREE.Mesh | null;
  /** The face runs of the opaque mesh's index buffer. */
  layout: FaceLayout;
  /** Does the main pass draw the opaque mesh, and the shadow pass? */
  inView: boolean;
  caster: boolean;
  /** Index range the opaque mesh draws in the main pass and in the shadow pass. */
  mainStart: number;
  mainCount: number;
  shadowStart: number;
  shadowCount: number;
}

/**
 * What `cull()` needs to know about the frame about to be drawn. Planes are packed four numbers
 * each (normal, constant; inside is positive), as in ChunkCulling.
 */
export interface CullView {
  /** Camera position. */
  x: number;
  y: number;
  z: number;
  /** SLIVER_PIXELS over the camera's focal length in pixels (see `sliverSlack`). */
  sliver: number;
  /** The six planes of the camera's frustum. */
  frustum: Float64Array;
  /** The volume a shadow has to reach to be seen: `shadowViewCount` planes. */
  shadowView: Float64Array;
  shadowViewCount: number;
  /** The six planes of the shadow map's frustum, and the unit direction to its light. */
  light: Float64Array;
  lx: number;
  ly: number;
  lz: number;
  /** That shadow map's camera and frustum objects: a pass with any other draws everything. */
  shadowCamera: THREE.Camera | null;
  shadowFrustum: THREE.Frustum | null;
}

const INSTANT_LIMIT = 40;
/** Chunks per frame when working through a big backlog. */
const BACKLOG_BUDGET = 14;
/** Milliseconds per frame spent meshing columns that entered the view. */
export const STREAM_BUDGET_MS = 3;
/**
 * Budget while a column nearer than the fog curtain's start still has no mesh (a teleport, a
 * respawn, a jump of the view radius): there the hole would be in plain sight, so catch up faster.
 */
export const STREAM_CATCHUP_MS = 8;
/** A view jump longer than this (voxels in one frame) is a teleport, not a velocity. */
const TELEPORT = 48;

export interface ChunkRendererOptions {
  /** View radius in chunks (default VIEW_RADIUS). */
  radius?: number;
  /** Millisecond clock for the stream budget (default `performance.now`). */
  now?: () => number;
}

export class ChunkRenderer {
  readonly group = new THREE.Group();
  /** Which columns are meshed. Read-only for callers: drive it through `update` / `setViewRadius`. */
  readonly streamer: ChunkStreamer;
  /** Called after a column got its meshes / after its meshes were disposed. `column = cx + cz * chunksX`. */
  onColumnLoad: ((column: number) => void) | null = null;
  onColumnUnload: ((column: number) => void) | null = null;
  /**
   * Called when a loaded column goes wholly behind the fog curtain's opaque edge (`true`) or
   * comes out from behind it (`false`): ChunkStreamer's veil. A column that loads behind it is
   * reported just before its `onColumnLoad`; one that unloads is not reported.
   */
  onColumnVeil: ((column: number, veiled: boolean) => void) | null = null;
  /** False: every loaded column is drawn whole in both passes (as before culling; for probes). */
  culling = true;
  /** Columns the last `cull()` let into the main pass, and into the shadow map. */
  drawnColumns = 0;
  shadowColumns = 0;
  /** Cached mesher output per chunk key (loaded columns only). */
  private readonly meshData = new Map<number, ChunkMeshData>();
  /** GPU meshes per chunk column (cx + cz * chunksX). */
  private readonly columns = new Map<number, ChunkMeshes>();
  private readonly dirtyColumns = new Set<number>();
  private readonly partScratch: MeshArrays[] = [];
  private readonly pending = new Set<number>();
  private sortScratch: number[] = [];
  private readonly now: () => number;
  private readonly columnLayer: number;
  private lastX = NaN;
  private lastZ = NaN;
  private velX = 0;
  private velZ = 0;
  /** Totals for debugging / perf sanity checks. */
  quadCount = 0;
  /** Streaming work of the last `update`: milliseconds and columns meshed. */
  streamMs = 0;
  streamColumns = 0;
  /** Worst values since `resetStreamStats()`. */
  streamMsMax = 0;
  backlogMax = 0;
  /** Columns loaded / unloaded since the renderer was made. */
  loads = 0;
  unloads = 0;
  private shadowCamera: THREE.Camera | null = null;
  private shadowFrustum: THREE.Frustum | null = null;
  private readonly window: DrawWindow = { start: 0, count: 0 };
  /** Shadow pass: the mesh draws the faces turned away from the light, then goes back to its main range. */
  private readonly beforeShadow = (_r: unknown, object: THREE.Object3D, _camera: unknown, shadowCamera: THREE.Camera, geometry: THREE.BufferGeometry): void => {
    const e = object.userData.column as ChunkMeshes;
    if (shadowCamera === this.shadowCamera) geometry.setDrawRange(e.shadowStart, e.shadowCount);
    else {
      const full = fullWindow(e.layout, this.window);
      geometry.setDrawRange(full.start, full.count);
    }
  };
  private readonly afterShadow = (_r: unknown, object: THREE.Object3D, _camera: unknown, _shadowCamera: unknown, geometry: THREE.BufferGeometry): void => {
    const e = object.userData.column as ChunkMeshes;
    geometry.setDrawRange(e.mainStart, e.mainCount);
  };
  /**
   * three asks each mesh whether a pass draws it (in place of its bounding-sphere test): the
   * shadow pass gets the casters, every other pass what is in view.
   */
  private readonly inPass: (this: THREE.Object3D, frustum: THREE.Frustum) => boolean;

  constructor(private readonly world: VoxelWorld, private readonly materials: ChunkMaterials, options: ChunkRendererOptions = {}) {
    const self = this;
    this.inPass = function (this: THREE.Object3D, frustum: THREE.Frustum): boolean {
      const e = this.userData.column as ChunkMeshes;
      return frustum === self.shadowFrustum ? e.caster : e.inView;
    };
    this.group.name = 'voxel-chunks';
    this.streamer = new ChunkStreamer(world.chunksX, world.chunksZ, options.radius ?? VIEW_RADIUS);
    this.columnLayer = world.chunksX * world.chunksZ;
    this.now = options.now ?? (() => performance.now());
  }

  /** Dirty chunks of loaded columns still waiting for a remesh. */
  get pendingCount(): number {
    return this.pending.size;
  }

  /** Columns inside the view radius still waiting for their first mesh. */
  get backlog(): number {
    return this.streamer.queuedCount;
  }

  get loadedColumns(): number {
    return this.streamer.loadedCount;
  }

  get viewRadius(): number {
    return this.streamer.radius;
  }

  /** View radius in chunks. Columns enter and leave over the next frames. */
  setViewRadius(radius: number): void {
    this.streamer.setRadius(radius);
  }

  isColumnLoaded(cx: number, cz: number): boolean {
    return this.streamer.isLoaded(cx, cz);
  }

  resetStreamStats(): void {
    this.streamMsMax = 0;
    this.backlogMax = 0;
  }

  /** Dirty chunks of loaded columns join the edit queue; the rest are dropped. */
  private collectDirty(): void {
    if (!this.world.hasDirtyChunks()) return;
    const dirty = this.world.consumeDirtyChunks();
    const layer = this.columnLayer, streamer = this.streamer;
    for (let i = 0; i < dirty.length; i++) {
      if (streamer.stateOf(dirty[i] % layer) === COLUMN_LOADED) this.pending.add(dirty[i]);
    }
  }

  /** Move the view: columns that left are disposed, columns that entered are queued. */
  private moveView(focus: { x: number; z: number }, dt: number): void {
    const dx = focus.x - this.lastX, dz = focus.z - this.lastZ;
    if (dt > 0 && dx * dx + dz * dz < TELEPORT * TELEPORT) {
      const k = Math.min(1, dt * 6);
      this.velX += (dx / dt - this.velX) * k;
      this.velZ += (dz / dt - this.velZ) * k;
    } else {
      this.velX = 0;
      this.velZ = 0;
    }
    this.lastX = focus.x;
    this.lastZ = focus.z;
    const streamer = this.streamer;
    streamer.setVeil(this.culling);
    const left = streamer.update(focus.x, focus.z, this.velX, this.velZ);
    for (let i = 0; i < left.length; i++) this.unloadColumn(left[i]);
    if (this.onColumnVeil) {
      const changed = streamer.veilChanges;
      for (let i = 0; i < changed.length; i++) this.onColumnVeil(changed[i], streamer.isVeiled(changed[i]));
    }
  }

  /**
   * Once per rendered frame, after the camera and the shadow frustum are final: decide what each
   * loaded column draws. Cost follows the number of loaded columns, never the world.
   */
  cull(view: CullView): void {
    const win = this.window, on = this.culling;
    this.shadowCamera = view.shadowCamera;
    this.shadowFrustum = view.shadowFrustum;
    const shadowFaces = shadowFaceMask(view.lx, view.ly, view.lz);
    let drawnColumns = 0, shadowColumns = 0;
    for (const e of this.columns.values()) {
      const mesh = e.opaque, water = e.water;
      if (water) {
        const b = water.geometry.boundingBox!;
        water.visible = !on || !boxOutsidePlanes(view.frustum, 6, b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z);
      }
      if (!mesh) continue;
      if (!on) {
        fullWindow(e.layout, win);
        e.mainStart = e.shadowStart = win.start;
        e.mainCount = e.shadowCount = win.count;
        e.inView = e.caster = true;
      } else {
        const b = mesh.geometry.boundingBox!;
        const x0 = b.min.x, y0 = b.min.y, z0 = b.min.z, x1 = b.max.x, y1 = b.max.y, z1 = b.max.z;
        e.inView = false;
        if (!boxOutsidePlanes(view.frustum, 6, x0, y0, z0, x1, y1, z1)) {
          const slack = sliverSlack(view.sliver, view.x, view.y, view.z, x0, y0, z0, x1, y1, z1);
          faceWindow(e.layout, faceMask(e.layout, view.x, view.y, view.z, slack), win);
          e.mainStart = win.start;
          e.mainCount = win.count;
          e.inView = win.count > 0;
        }
        faceWindow(e.layout, shadowFaces, win);
        e.shadowStart = win.start;
        e.shadowCount = win.count;
        e.caster = win.count > 0 &&
          castsVisibleShadow(view.light, view.shadowView, view.shadowViewCount, x0, y0, z0, x1, y1, z1, view.lx, view.ly, view.lz, 0);
      }
      mesh.visible = e.inView || e.caster;
      if (e.inView) {
        mesh.geometry.setDrawRange(e.mainStart, e.mainCount);
        drawnColumns++;
      }
      if (e.caster) shadowColumns++;
    }
    this.drawnColumns = drawnColumns;
    this.shadowColumns = shadowColumns;
  }

  /**
   * Once per frame. Budgeted: pending edits first (nearest to `focus` first), then a few
   * milliseconds of newly entered columns.
   */
  update(focus: THREE.Vector3, dt = 1 / 60): void {
    this.moveView(focus, dt);
    this.collectDirty();
    const n = this.pending.size;
    if (n > 0 && n <= INSTANT_LIMIT) {
      for (const key of this.pending) this.remesh(key);
      this.pending.clear();
    } else if (n > 0) {
      const list = this.sortScratch;
      list.length = 0;
      for (const k of this.pending) list.push(k);
      const w = this.world;
      const dist = (key: number): number => {
        const c = w.chunkCoords(key);
        const dx = (c.cx + 0.5) * CHUNK_SIZE - focus.x;
        const dy = (c.cy + 0.5) * CHUNK_SIZE - focus.y;
        const dz = (c.cz + 0.5) * CHUNK_SIZE - focus.z;
        return dx * dx + dy * dy + dz * dz;
      };
      list.sort((a, b) => dist(a) - dist(b));
      const count = Math.min(BACKLOG_BUDGET, list.length);
      for (let i = 0; i < count; i++) {
        this.pending.delete(list[i]);
        this.remesh(list[i]);
      }
    }
    this.rebuildColumns();
    this.stream(false);
  }

  /**
   * Finish everything right now: every pending edit and every column the view wants. With a
   * `focus` the view moves there first (boot, screenshots, a debug camera cut). A renderer that
   * was never given a view looks from the middle of the world (galleries: small worlds, all of
   * it inside the radius).
   */
  flush(focus?: { x: number; z: number }): void {
    if (focus) this.moveView(focus, 0);
    else if (Number.isNaN(this.lastX)) this.moveView({ x: this.world.sizeX / 2, z: this.world.sizeZ / 2 }, 0);
    this.collectDirty();
    for (const key of this.pending) this.remesh(key);
    this.pending.clear();
    this.rebuildColumns();
    this.stream(true);
  }

  /** Mesh queued columns until the budget is spent (`all`: until none is left). */
  private stream(all: boolean): void {
    const streamer = this.streamer;
    const queued = streamer.queuedCount;
    if (queued > this.backlogMax) this.backlogMax = queued;
    this.streamColumns = 0;
    if (queued === 0) {
      this.streamMs = 0;
      return;
    }
    const near = curtainStart(streamer.radius);
    const t0 = this.now();
    let elapsed = 0;
    for (;;) {
      const col = streamer.next();
      if (col < 0) break;
      this.loadColumn(col);
      this.streamColumns++;
      if (all) continue;
      const before = elapsed;
      elapsed = this.now() - t0;
      // Stop when another column like this one would not fit: the budget is a ceiling, not a target.
      if (elapsed + (elapsed - before) > (streamer.lastDistance < near ? STREAM_CATCHUP_MS : STREAM_BUDGET_MS)) break;
    }
    if (!all) {
      this.streamMs = elapsed;
      if (elapsed > this.streamMsMax) this.streamMsMax = elapsed;
    }
  }

  /** Mesh every chunk of a column from the current voxel data and build its GPU meshes. */
  private loadColumn(col: number): void {
    const w = this.world;
    const cx = col % w.chunksX, cz = (col - cx) / w.chunksX;
    for (let cy = 0; cy < w.chunksY; cy++) this.remeshAt(w.chunkKey(cx, cy, cz), cx, cy, cz);
    this.dirtyColumns.delete(col);
    this.restitch(col, cx, cz);
    this.loads++;
    if (this.onColumnVeil && this.streamer.isVeiled(col)) this.onColumnVeil(col, true);
    this.onColumnLoad?.(col);
  }

  /** Dispose a column's geometry and forget its mesh data. Its voxel data is untouched. */
  private unloadColumn(col: number): void {
    const w = this.world;
    const cx = col % w.chunksX, cz = (col - cx) / w.chunksX;
    const entry = this.columns.get(col);
    if (entry) {
      if (entry.opaque) {
        this.group.remove(entry.opaque);
        entry.opaque.geometry.dispose();
      }
      if (entry.water) {
        this.group.remove(entry.water);
        entry.water.geometry.dispose();
      }
      this.columns.delete(col);
    }
    for (let cy = 0; cy < w.chunksY; cy++) {
      const key = w.chunkKey(cx, cy, cz);
      const data = this.meshData.get(key);
      if (data) {
        this.quadCount -= data.opaque.quadCount;
        this.meshData.delete(key);
      }
      this.pending.delete(key);
    }
    this.dirtyColumns.delete(col);
    this.unloads++;
    this.onColumnUnload?.(col);
  }

  private remesh(key: number): void {
    const { cx, cy, cz } = this.world.chunkCoords(key);
    this.remeshAt(key, cx, cy, cz);
  }

  private remeshAt(key: number, cx: number, cy: number, cz: number): void {
    const data = meshChunk(this.world, cx, cy, cz);
    const old = this.meshData.get(key);
    if (old) this.quadCount -= old.opaque.quadCount;
    if (data.opaque.quadCount === 0 && data.water.quadCount === 0) {
      if (!old) return;
      this.meshData.delete(key);
    } else {
      this.meshData.set(key, data);
      this.quadCount += data.opaque.quadCount;
    }
    this.dirtyColumns.add(cx + cz * this.world.chunksX);
  }

  /** Re-stitch the GPU geometry of every column that had a chunk remeshed. */
  private rebuildColumns(): void {
    if (this.dirtyColumns.size === 0) return;
    const w = this.world;
    for (const col of this.dirtyColumns) {
      const cx = col % w.chunksX;
      this.restitch(col, cx, (col - cx) / w.chunksX);
    }
    this.dirtyColumns.clear();
  }

  private restitch(col: number, cx: number, cz: number): void {
    let entry = this.columns.get(col);
    if (!entry) {
      entry = { opaque: null, water: null, layout: createFaceLayout(), inView: true, caster: true, mainStart: 0, mainCount: 0, shadowStart: 0, shadowCount: 0 };
      this.columns.set(col, entry);
    }
    entry.opaque = this.stitch(entry.opaque, cx, cz, entry);
    entry.water = this.stitch(entry.water, cx, cz, null);
  }

  /** Build one mesh of a column: the opaque one (`entry` given, its face layout is filled) or the water. */
  private stitch(old: THREE.Mesh | null, cx: number, cz: number, entry: ChunkMeshes | null): THREE.Mesh | null {
    const opaque = entry !== null;
    const w = this.world;
    const parts = this.partScratch;
    parts.length = 0;
    let quads = 0;
    let minCy = w.chunksY;
    let maxCy = -1;
    for (let cy = 0; cy < w.chunksY; cy++) {
      const data = this.meshData.get(w.chunkKey(cx, cy, cz));
      if (!data) continue;
      const arrays = opaque ? data.opaque : data.water;
      if (arrays.quadCount === 0) continue;
      parts.push(arrays);
      quads += arrays.quadCount;
      if (cy < minCy) minCy = cy;
      if (cy > maxCy) maxCy = cy;
    }
    if (quads === 0) {
      if (old) {
        this.group.remove(old);
        old.geometry.dispose();
      }
      return null;
    }
    let positions: Float32Array;
    let normals: Float32Array;
    let colors: Float32Array;
    let data: Float32Array;
    let indices: Uint16Array | Uint32Array;
    if (parts.length === 1) {
      ({ positions, normals, colors, data, indices } = parts[0]);
    } else {
      positions = new Float32Array(quads * 12);
      normals = new Float32Array(quads * 12);
      colors = new Float32Array(quads * 12);
      data = new Float32Array(quads * 12);
      indices = new Uint32Array(entry ? 0 : quads * 6);
      let vOff = 0;
      let iOff = 0;
      for (let p = 0; p < parts.length; p++) {
        const part = parts[p];
        positions.set(part.positions, vOff * 3);
        normals.set(part.normals, vOff * 3);
        colors.set(part.colors, vOff * 3);
        data.set(part.data, vOff * 3);
        if (!entry) {
          const src = part.indices;
          for (let i = 0; i < src.length; i++) indices[iOff + i] = src[i] + vOff;
          iOff += src.length;
        }
        vOff += part.quadCount * 4;
      }
    }
    // The opaque mesh's triangles are sorted by face direction, so a frame can draw only the
    // directions it can see. Until the first `cull()` it draws every face once.
    if (entry) {
      indices = buildFaceIndex(parts, entry.layout);
      const full = fullWindow(entry.layout, this.window);
      entry.mainStart = entry.shadowStart = full.start;
      entry.mainCount = entry.shadowCount = full.count;
    }
    parts.length = 0;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('aData', new THREE.BufferAttribute(data, 3));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    const x0 = cx * CHUNK_SIZE;
    const z0 = cz * CHUNK_SIZE;
    const y0 = minCy * CHUNK_SIZE;
    const y1 = (maxCy + 1) * CHUNK_SIZE;
    geo.boundingBox = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x0 + CHUNK_SIZE, y1, z0 + CHUNK_SIZE));
    geo.boundingSphere = geo.boundingBox.getBoundingSphere(new THREE.Sphere());
    geo.boundingSphere.radius += 0.01;
    if (entry) geo.setDrawRange(entry.mainStart, entry.mainCount);
    if (old) {
      old.geometry.dispose();
      old.geometry = geo;
      return old;
    }
    const mesh = new THREE.Mesh(geo, opaque ? this.materials.opaque : this.materials.water);
    mesh.matrixAutoUpdate = false;
    mesh.castShadow = opaque;
    mesh.receiveShadow = true;
    mesh.renderOrder = opaque ? 0 : 2;
    if (entry) {
      mesh.userData.column = entry;
      mesh.onBeforeShadow = this.beforeShadow;
      mesh.onAfterShadow = this.afterShadow;
      mesh.intersectsFrustum = this.inPass;
    }
    this.group.add(mesh);
    return mesh;
  }

  dispose(): void {
    for (const entry of this.columns.values()) {
      entry.opaque?.geometry.dispose();
      entry.water?.geometry.dispose();
    }
    this.columns.clear();
    this.meshData.clear();
    this.pending.clear();
    this.dirtyColumns.clear();
    this.streamer.clear();
    this.quadCount = 0;
    this.group.clear();
  }
}
