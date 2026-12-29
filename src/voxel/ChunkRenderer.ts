/**
 * ChunkRenderer — meshes every 16^3 chunk with the greedy mesher and rebuilds chunks
 * from `world.consumeDirtyChunks()`.
 *
 * Chunks are meshed (and cached) individually, but the GPU geometry is stitched per
 * chunk COLUMN: one opaque + one water mesh for each 16x16 footprint. That keeps the
 * draw-call count (main pass + shadow pass) low while a crater still only re-runs the
 * mesher for the few chunks it touched.
 *
 * Remeshing is budgeted per frame, nearest chunk to the focus point first. Small dirty
 * sets (explosions, hammer repairs) are always finished in the same frame so destruction
 * feels instant; only huge sets (town reset) are spread over a few frames.
 */
import * as THREE from 'three';
import { meshChunk, type ChunkMeshData, type MeshArrays } from './ChunkMesher';
import type { ChunkMaterials } from './ChunkMaterial';
import { CHUNK_SIZE, type VoxelWorld } from './VoxelWorld';

interface ChunkMeshes {
  opaque: THREE.Mesh | null;
  water: THREE.Mesh | null;
}

/** Dirty sets up to this size are remeshed immediately. */
const INSTANT_LIMIT = 40;
/** Chunks per frame when working through a big backlog. */
const BACKLOG_BUDGET = 14;

export class ChunkRenderer {
  readonly group = new THREE.Group();
  /** Cached mesher output per chunk key. */
  private readonly meshData = new Map<number, ChunkMeshData>();
  /** GPU meshes per chunk column (cx + cz * chunksX). */
  private readonly columns = new Map<number, ChunkMeshes>();
  private readonly dirtyColumns = new Set<number>();
  private readonly partScratch: MeshArrays[] = [];
  private readonly pending = new Set<number>();
  private sortScratch: number[] = [];
  /** Totals for debugging / perf sanity checks. */
  quadCount = 0;

  constructor(private readonly world: VoxelWorld, private readonly materials: ChunkMaterials) {
    this.group.name = 'voxel-chunks';
  }

  get pendingCount(): number {
    return this.pending.size;
  }

  private collectDirty(): void {
    if (!this.world.hasDirtyChunks()) return;
    const dirty = this.world.consumeDirtyChunks();
    for (let i = 0; i < dirty.length; i++) this.pending.add(dirty[i]);
  }

  /** Budgeted remesh, nearest to `focus` first. */
  update(focus: THREE.Vector3): void {
    this.collectDirty();
    const n = this.pending.size;
    if (n === 0) return;
    if (n <= INSTANT_LIMIT) {
      this.flush();
      return;
    }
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
    this.rebuildColumns();
  }

  /** Remesh everything pending right now. */
  flush(): void {
    this.collectDirty();
    for (const key of this.pending) this.remesh(key);
    this.pending.clear();
    this.rebuildColumns();
  }

  private remesh(key: number): void {
    const { cx, cy, cz } = this.world.chunkCoords(key);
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
      const cz = (col - cx) / w.chunksX;
      let entry = this.columns.get(col);
      if (!entry) {
        entry = { opaque: null, water: null };
        this.columns.set(col, entry);
      }
      entry.opaque = this.stitch(entry.opaque, cx, cz, true);
      entry.water = this.stitch(entry.water, cx, cz, false);
    }
    this.dirtyColumns.clear();
  }

  private stitch(old: THREE.Mesh | null, cx: number, cz: number, opaque: boolean): THREE.Mesh | null {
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
    let indices: Uint32Array;
    if (parts.length === 1) {
      ({ positions, normals, colors, data, indices } = parts[0]);
    } else {
      positions = new Float32Array(quads * 12);
      normals = new Float32Array(quads * 12);
      colors = new Float32Array(quads * 12);
      data = new Float32Array(quads * 12);
      indices = new Uint32Array(quads * 6);
      let vOff = 0;
      let iOff = 0;
      for (let p = 0; p < parts.length; p++) {
        const part = parts[p];
        positions.set(part.positions, vOff * 3);
        normals.set(part.normals, vOff * 3);
        colors.set(part.colors, vOff * 3);
        data.set(part.data, vOff * 3);
        const src = part.indices;
        for (let i = 0; i < src.length; i++) indices[iOff + i] = src[i] + vOff;
        vOff += part.quadCount * 4;
        iOff += src.length;
      }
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
    this.group.clear();
  }
}
