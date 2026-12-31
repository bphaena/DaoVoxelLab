/**
 * ChunkCulling: what of a loaded column is sent to the GPU. Every rule here claims to be exact
 * (it leaves out nothing that could have put a pixel on screen), so each one is checked against
 * a brute-force version of the same question on real mesher output.
 *
 *   - buildFaceIndex: the first run is the mesher's own index buffer; every other run is that
 *     buffer with some directions left out, in the same order.
 *   - faceMask / faceWindow: whatever faces the camera is in the range drawn.
 *   - shadowFaceMask: whatever faces away from the light is in the shadow range.
 *   - boxOutsidePlanes / sweptBoxOutsidePlanes / castsVisibleShadow: never true (never false for
 *     the last) for a box, a swept box or a shadow that reaches the view.
 *   - ChunkRenderer.cull: the ranges and pass switches the meshes end up with.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BlockId } from '../src/voxel/blocks';
import {
  FACE_ALL, FACE_B, FACE_COUNT, FACE_E, FACE_N, FACE_RUNS, FACE_RUN_COUNT, FACE_S, FACE_T, FACE_W, RING_PLANES, SHADOW_MARGIN,
  SLIVER_PIXELS, addRingPlanes, boxOutsidePlanes, buildFaceIndex, castsVisibleShadow, createFaceLayout, faceMask, faceWindow,
  fullWindow, shadowFaceMask, sliverSlack, sweptBoxOutsidePlanes, type FaceLayout, type QuadArrays,
} from '../src/voxel/ChunkCulling';
import { meshChunk } from '../src/voxel/ChunkMesher';
import { ChunkRenderer, type CullView } from '../src/voxel/ChunkRenderer';
import { curtainEnd, veilDistance } from '../src/voxel/ChunkStreamer';
import { CHUNK_SIZE, VoxelWorld } from '../src/voxel/VoxelWorld';

// The directions the day and the night light come from (Environment's SUN_DIR and MOON_DIR).
const SUN = new THREE.Vector3(-0.58, 0.5, 0.64).normalize();
const MOON = new THREE.Vector3(0.22, 0.62, -0.75).normalize();

/** Unit normal of each face direction. */
const NORMALS: readonly (readonly [number, number, number])[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const bit = (f: number): number => 1 << f;

/** A small seeded generator (the tests must not depend on Math.random). */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** A 64 x 64 x 64 world with a bit of everything: ground, a hill, a hut with eaves, a tree, an overhang. */
function sampleWorld(): VoxelWorld {
  const world = new VoxelWorld(64, 64, 64);
  world.fillRaw(0, 0, 0, 63, 9, 63, BlockId.Stone);
  const r = rng(7);
  for (let i = 0; i < 40; i++) {
    const x = Math.floor(r() * 56) + 2, z = Math.floor(r() * 56) + 2, h = 10 + Math.floor(r() * 9);
    world.fillRaw(x, 10, z, x + 3, h, z + 2, BlockId.Stone);
  }
  world.fillRaw(18, 10, 18, 29, 21, 29, BlockId.Stone); // a block that crosses the chunk seam at y = 16
  world.fillRaw(20, 10, 20, 27, 19, 27, BlockId.Air); // hollow, so it has faces turned inwards
  world.fillRaw(16, 22, 16, 31, 22, 31, BlockId.Stone); // a roof with eaves: undersides
  world.fillRaw(40, 30, 8, 47, 33, 15, BlockId.Stone); // a floating slab
  world.seal();
  return world;
}

interface Column {
  parts: QuadArrays[];
  layout: FaceLayout;
  index: Uint16Array | Uint32Array;
  /** The mesher's own index buffer for the column: the parts' indices one after the other. */
  plain: number[];
  positions: number[];
  normals: number[];
}

function buildColumn(world: VoxelWorld, cx: number, cz: number): Column {
  const parts: QuadArrays[] = [];
  const plain: number[] = [], positions: number[] = [], normals: number[] = [];
  let vertex = 0;
  for (let cy = 0; cy < world.sizeY / CHUNK_SIZE; cy++) {
    const o = meshChunk(world, cx, cy, cz).opaque;
    if (o.quadCount === 0) continue;
    // meshChunk reuses nothing between calls, but copy anyway: the test keeps every part.
    const part = { positions: o.positions.slice(), normals: o.normals.slice(), indices: o.indices.slice(), quadCount: o.quadCount };
    parts.push(part);
    for (let i = 0; i < part.quadCount * 6; i++) plain.push(part.indices[i] + vertex);
    for (let i = 0; i < part.quadCount * 12; i++) {
      positions.push(part.positions[i]);
      normals.push(part.normals[i]);
    }
    vertex += part.quadCount * 4;
  }
  const layout = createFaceLayout();
  const index = buildFaceIndex(parts, layout);
  return { parts, layout, index, plain, positions, normals };
}

/** Direction of the triangle that starts at index `i` of an index list. */
function directionOf(c: Column, v: number): number {
  const nx = c.normals[v * 3], ny = c.normals[v * 3 + 1], nz = c.normals[v * 3 + 2];
  return NORMALS.findIndex((n) => n[0] === nx && n[1] === ny && n[2] === nz);
}

const WORLD = sampleWorld();
const COLUMNS: Column[] = [];
for (let cz = 0; cz < 4; cz++) for (let cx = 0; cx < 4; cx++) COLUMNS.push(buildColumn(WORLD, cx, cz));

describe('ChunkCulling: the index buffer of a column', () => {
  it('has one run with everything, four for two adjacent sides, and one per shadow light', () => {
    expect(FACE_RUNS[0]).toBe(FACE_ALL);
    expect(FACE_RUN_COUNT).toBe(FACE_RUNS.length);
    const sides: number[] = [];
    for (const ew of [FACE_E, FACE_W]) for (const sn of [FACE_S, FACE_N]) sides.push(bit(FACE_T) | bit(FACE_B) | bit(ew) | bit(sn));
    for (const mask of sides) expect(FACE_RUNS).toContain(mask);
    expect(FACE_RUNS).toContain(shadowFaceMask(SUN.x, SUN.y, SUN.z));
    expect(FACE_RUNS).toContain(shadowFaceMask(MOON.x, MOON.y, MOON.z));
  });

  it('starts with the mesher\'s own index buffer, untouched', () => {
    let quads = 0;
    for (const c of COLUMNS) {
      const full = fullWindow(c.layout, { start: 0, count: 0 });
      expect(full.start).toBe(0);
      expect(full.count).toBe(c.plain.length);
      expect(Array.from(c.index.subarray(0, full.count))).toEqual(c.plain);
      quads += c.plain.length / 6;
    }
    expect(quads).toBeGreaterThan(500);
  });

  it('repeats it per run with only that run\'s directions, in the same order', () => {
    for (const c of COLUMNS) {
      const { offsets, counts } = c.layout;
      expect(offsets.length).toBe(FACE_RUN_COUNT + 1);
      expect(offsets[FACE_RUN_COUNT]).toBe(c.index.length);
      const byDirection = new Array<number>(FACE_COUNT).fill(0);
      for (let i = 0; i < c.plain.length; i += 3) byDirection[directionOf(c, c.plain[i])] += 3;
      expect(Array.from(counts)).toEqual(byDirection);
      for (let r = 0; r < FACE_RUN_COUNT; r++) {
        const kept: number[] = [];
        for (let i = 0; i < c.plain.length; i += 3) {
          if ((FACE_RUNS[r] & bit(directionOf(c, c.plain[i]))) === 0) continue;
          kept.push(c.plain[i], c.plain[i + 1], c.plain[i + 2]);
        }
        expect(Array.from(c.index.subarray(offsets[r], offsets[r + 1]))).toEqual(kept);
      }
    }
  });

  it('knows, per direction, the plane a camera must be beyond to see any of it', () => {
    for (const c of COLUMNS) {
      for (let f = 0; f < FACE_COUNT; f++) {
        const axis = f >> 1, positive = f % 2 === 0;
        let plane = positive ? Infinity : -Infinity;
        for (let v = 0; v < c.positions.length / 3; v++) {
          if (directionOf(c, v) !== f) continue;
          const p = c.positions[v * 3 + axis];
          plane = positive ? Math.min(plane, p) : Math.max(plane, p);
        }
        expect(c.layout.planes[f]).toBe(plane);
      }
    }
  });

  it('uses 16-bit indices up to 65,536 vertices and 32-bit beyond', () => {
    const part = (quads: number): QuadArrays => {
      const positions = new Float32Array(quads * 12), normals = new Float32Array(quads * 12), indices = new Uint32Array(quads * 6);
      for (let q = 0; q < quads; q++) {
        for (let v = 0; v < 4; v++) normals[(q * 4 + v) * 3 + 1] = q % 2 === 0 ? 1 : -1;
        indices.set([q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3], q * 6);
      }
      return { positions, normals, indices, quadCount: quads };
    };
    const layout = createFaceLayout();
    const small = buildFaceIndex([part(8192), part(8192)], layout);
    expect(small).toBeInstanceOf(Uint16Array);
    expect(small[layout.offsets[1] - 1]).toBe(65535); // the last vertex of the second part
    const big = buildFaceIndex([part(8192), part(8193)], layout);
    expect(big).toBeInstanceOf(Uint32Array);
    expect(big[layout.offsets[1] - 1]).toBe(65539);
    // An empty column has an empty buffer and nothing to draw.
    const none = buildFaceIndex([], layout);
    expect(none.length).toBe(0);
    expect(faceWindow(layout, FACE_ALL, { start: 0, count: 0 }).count).toBe(0);
  });
});

describe('ChunkCulling: which run a frame draws', () => {
  /** Triangles (as index triples) of a draw range. */
  const drawn = (c: Column, start: number, count: number): Set<string> => {
    const out = new Set<string>();
    for (let i = start; i < start + count; i += 3) {
      const key = `${c.index[i]},${c.index[i + 1]},${c.index[i + 2]}`;
      expect(out.has(key)).toBe(false); // a range never draws a triangle twice
      out.add(key);
    }
    return out;
  };

  it('draws every triangle that faces the camera, wherever the camera is', () => {
    const r = rng(11);
    const win = { start: 0, count: 0 };
    let saved = 0, total = 0, whole = 0;
    for (let n = 0; n < 60; n++) {
      // Far and near, above, below and inside; some exactly on a voxel plane (edge-on faces).
      const snap = n % 3 === 0;
      const pick = (lo: number, hi: number): number => (snap ? Math.round(lo + r() * (hi - lo)) : lo + r() * (hi - lo));
      const eye = [pick(-80, 144), pick(-10, 90), pick(-80, 144)];
      for (const c of COLUMNS) {
        faceWindow(c.layout, faceMask(c.layout, eye[0], eye[1], eye[2]), win);
        expect(c.layout.offsets).toContain(win.start);
        expect((win.start + win.count) % 3).toBe(0);
        const set = drawn(c, win.start, win.count);
        for (let i = 0; i < c.plain.length; i += 3) {
          const v = c.plain[i], f = directionOf(c, v), n3 = NORMALS[f];
          const d = (eye[0] - c.positions[v * 3]) * n3[0] + (eye[1] - c.positions[v * 3 + 1]) * n3[1] + (eye[2] - c.positions[v * 3 + 2]) * n3[2];
          if (d >= 0) expect(set.has(`${c.plain[i]},${c.plain[i + 1]},${c.plain[i + 2]}`)).toBe(true);
        }
        saved += c.plain.length - win.count;
        total += c.plain.length;
        if (win.count === c.plain.length) whole++;
      }
    }
    // It is worth having: about a third of the triangles go, and few columns need the whole run.
    expect(saved / total).toBeGreaterThan(0.25);
    expect(whole).toBeLessThan(60 * COLUMNS.length * 0.35);
  });

  it('keeps the back faces thin enough on screen for a rasteriser to draw them', () => {
    // The slack is the sliver width over the focal length, times the squared distance to the
    // farthest corner of the box: nothing at the camera, more the farther the faces are.
    expect(sliverSlack(0, 10, 20, 30, 0, 0, 0, 16, 64, 16)).toBe(0);
    expect(sliverSlack(0.5, 0, 0, 0, 3, 0, 0, 4, 0, 0)).toBe(0.5 * 16);
    expect(sliverSlack(0.5, 5, 0, 0, 3, 0, 0, 4, 0, 0)).toBe(0.5 * 4); // from the other side: the far corner is x0
    expect(sliverSlack(0.001, 100, 40, -60, 0, 0, 0, 16, 64, 16)).toBeCloseTo(0.001 * (100 * 100 + 40 * 40 + 76 * 76), 9);
    // A 720-pixel picture with a 78 degree lens: a face 100 voxels off stays in until the camera
    // is some 13 voxels behind its plane; one 10 voxels off, a seventh of a voxel.
    const focal = 360 / Math.tan((39 * Math.PI) / 180), sliver = SLIVER_PIXELS / focal;
    expect(sliver * 100 * 100).toBeGreaterThan(10);
    expect(sliver * 100 * 100).toBeLessThan(16);
    expect(sliver * 10 * 10).toBeLessThan(0.2);

    const c = COLUMNS[5]; // the hollow block: faces of all six directions
    const [east, west] = [c.layout.planes[FACE_E], c.layout.planes[FACE_W]];
    // West of every east face: none of them faces the camera, but within the slack they stay.
    expect(faceMask(c.layout, east - 2, 40, 300) & bit(FACE_E)).toBe(0);
    expect(faceMask(c.layout, east - 2, 40, 300, 1.99) & bit(FACE_E)).toBe(0);
    expect(faceMask(c.layout, east - 2, 40, 300, 2) & bit(FACE_E)).toBe(bit(FACE_E));
    expect(faceMask(c.layout, west + 2, 40, 300, 1.99) & bit(FACE_W)).toBe(0);
    expect(faceMask(c.layout, west + 2, 40, 300, 2) & bit(FACE_W)).toBe(bit(FACE_W));
    for (const f of [FACE_T, FACE_S]) expect(faceMask(c.layout, 24, c.layout.planes[f] - 3, c.layout.planes[f] - 3, 3) & bit(f)).toBe(bit(f));
    for (const f of [FACE_B, FACE_N]) expect(faceMask(c.layout, 24, c.layout.planes[f] + 3, c.layout.planes[f] + 3, 3) & bit(f)).toBe(bit(f));

    // Brute force, on a small picture (the slack is widest there): a triangle seen from behind
    // and under SLIVER_PIXELS wide is in the range drawn, with every triangle that faces the camera.
    const small = SLIVER_PIXELS / (90 / Math.tan((39 * Math.PI) / 180));
    const r = rng(29);
    const win = { start: 0, count: 0 };
    let slivers = 0, more = 0, total = 0;
    for (let n = 0; n < 60; n++) {
      const eye = [-80 + r() * 224, -10 + r() * 100, -80 + r() * 224];
      for (const c2 of COLUMNS) {
        let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
        for (let v = 0; v < c2.positions.length; v += 3) {
          x0 = Math.min(x0, c2.positions[v]); x1 = Math.max(x1, c2.positions[v]);
          y0 = Math.min(y0, c2.positions[v + 1]); y1 = Math.max(y1, c2.positions[v + 1]);
          z0 = Math.min(z0, c2.positions[v + 2]); z1 = Math.max(z1, c2.positions[v + 2]);
        }
        const slack = sliverSlack(small, eye[0], eye[1], eye[2], x0, y0, z0, x1, y1, z1);
        const plain = faceMask(c2.layout, eye[0], eye[1], eye[2]), wide = faceMask(c2.layout, eye[0], eye[1], eye[2], slack);
        expect(wide & plain).toBe(plain); // slack only ever adds
        faceWindow(c2.layout, wide, win);
        const set = drawn(c2, win.start, win.count);
        for (let i = 0; i < c2.plain.length; i += 3) {
          const v = c2.plain[i], n3 = NORMALS[directionOf(c2, v)];
          const ex = eye[0] - c2.positions[v * 3], ey = eye[1] - c2.positions[v * 3 + 1], ez = eye[2] - c2.positions[v * 3 + 2];
          const front = ex * n3[0] + ey * n3[1] + ez * n3[2];
          // Width on screen of a one-voxel face: focal * (distance behind its plane) / distance squared.
          const thin = front < 0 && -front < small * (ex * ex + ey * ey + ez * ez);
          if (thin) slivers++;
          if (front >= 0 || thin) expect(set.has(`${c2.plain[i]},${c2.plain[i + 1]},${c2.plain[i + 2]}`)).toBe(true);
        }
        faceWindow(c2.layout, plain, win);
        more += set.size * 3 - win.count;
        total += win.count;
      }
    }
    expect(slivers).toBeGreaterThan(100); // the case does come up
    expect(more).toBeGreaterThan(0);
    expect(more / total).toBeLessThan(0.5);
  });

  it('picks the shortest run that holds what is needed, and the whole one when none does', () => {
    const c = COLUMNS[5]; // the hollow block: faces of all six directions
    for (let f = 0; f < FACE_COUNT; f++) expect(c.layout.counts[f]).toBeGreaterThan(0);
    const win = { start: 0, count: 0 };
    const size = (mask: number): number => {
      let n = 0;
      for (let f = 0; f < FACE_COUNT; f++) if ((mask & bit(f)) !== 0) n += c.layout.counts[f];
      return n;
    };
    for (let mask = 1; mask <= FACE_ALL; mask++) {
      faceWindow(c.layout, mask, win);
      let best = Infinity;
      for (const run of FACE_RUNS) if ((run & mask) === mask) best = Math.min(best, size(run));
      expect(win.count).toBe(best);
    }
    // From the north-east and above: tops, undersides, east and north; nothing of the west or south.
    const mask = faceMask(c.layout, 300, 80, -300);
    expect(mask).toBe(bit(FACE_T) | bit(FACE_E) | bit(FACE_N));
    faceWindow(c.layout, mask, win);
    expect(win.count).toBe(size(bit(FACE_T) | bit(FACE_B) | bit(FACE_E) | bit(FACE_N)));
    // Standing in line with the column, both its east and its west faces can show.
    expect(faceMask(c.layout, 24, 80, -300) & (bit(FACE_E) | bit(FACE_W))).toBe(bit(FACE_E) | bit(FACE_W));
    // A direction the column has no face of is not needed: the middle of a flat floor has no sides.
    const flat = buildColumn(flatWorld(), 1, 1);
    const sidesOnly = bit(FACE_E) | bit(FACE_W) | bit(FACE_S) | bit(FACE_N);
    expect(flat.layout.counts[FACE_T]).toBe(6);
    expect(faceWindow(flat.layout, sidesOnly, win).count).toBe(0);
    expect(faceWindow(flat.layout, bit(FACE_T) | sidesOnly, win).count).toBeGreaterThanOrEqual(6);
    expect(faceMask(flat.layout, 24, 9, 24) & bit(FACE_T)).toBe(bit(FACE_T));
    expect(faceMask(flat.layout, 24, 3, 24)).toBe(0); // from inside the ground: nothing faces the camera
  });

  it('draws into the shadow map every triangle turned away from the light', () => {
    const win = { start: 0, count: 0 };
    const r = rng(3);
    const lights = [SUN, MOON, new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0.5, 0), new THREE.Vector3(0, 0.3, -1)];
    for (let i = 0; i < 12; i++) lights.push(new THREE.Vector3(r() * 2 - 1, r(), r() * 2 - 1).normalize());
    for (const l of lights) {
      const mask = shadowFaceMask(l.x, l.y, l.z);
      for (const c of COLUMNS) {
        faceWindow(c.layout, mask, win);
        const set = drawn(c, win.start, win.count);
        for (let i = 0; i < c.plain.length; i += 3) {
          const n3 = NORMALS[directionOf(c, c.plain[i])];
          // three renders the back faces into a shadow map: those whose normal points away from the light.
          if (n3[0] * l.x + n3[1] * l.y + n3[2] * l.z <= 0) expect(set.has(`${c.plain[i]},${c.plain[i + 1]},${c.plain[i + 2]}`)).toBe(true);
        }
      }
    }
    // By day and by night that is a short run: no top face is ever in it.
    for (const l of [SUN, MOON]) {
      const mask = shadowFaceMask(l.x, l.y, l.z);
      expect(mask & bit(FACE_T)).toBe(0);
      let shadow = 0, all = 0;
      for (const c of COLUMNS) {
        shadow += faceWindow(c.layout, mask, win).count;
        all += c.plain.length;
      }
      expect(shadow / all).toBeLessThan(0.5);
    }
  });
});

function flatWorld(): VoxelWorld {
  const world = new VoxelWorld(48, 16, 48);
  world.fillRaw(0, 0, 0, 47, 4, 47, BlockId.Stone);
  world.seal();
  return world;
}

// ---------------------------------------------------------------------------- boxes and planes

function pack(frustum: THREE.Frustum, out = new Float64Array(4 * (6 + RING_PLANES))): Float64Array {
  for (let i = 0; i < 6; i++) {
    const p = frustum.planes[i];
    out.set([p.normal.x, p.normal.y, p.normal.z, p.constant], i * 4);
  }
  return out;
}

function frustumOf(camera: THREE.Camera): THREE.Frustum {
  camera.updateMatrixWorld();
  return new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
}

function gameCamera(eye: [number, number, number], target: [number, number, number]): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 1200);
  camera.position.set(...eye);
  camera.lookAt(...target);
  return camera;
}

/** The shadow map's camera: an orthographic box round `focus`, looking along -light. */
function lightCamera(focus: THREE.Vector3, light: THREE.Vector3, half = 66, distance = 150): THREE.OrthographicCamera {
  const camera = new THREE.OrthographicCamera(-half, half, half, -half, 1, distance * 2);
  camera.position.copy(focus).addScaledVector(light, distance);
  camera.lookAt(focus);
  return camera;
}

describe('ChunkCulling: boxes against planes', () => {
  it('agrees with three\'s box test and never drops a box with a point in view', () => {
    const r = rng(5);
    const camera = gameCamera([128.5, 12.5, 152], [128.5, 12, 124]);
    const frustum = frustumOf(camera), planes = pack(frustum);
    const box = new THREE.Box3(), p = new THREE.Vector3();
    let outside = 0, inside = 0;
    for (let n = 0; n < 4000; n++) {
      const x0 = Math.floor(r() * 30 - 6) * 16, z0 = Math.floor(r() * 30 - 10) * 16, y0 = Math.floor(r() * 20), y1 = y0 + 1 + Math.floor(r() * 40);
      box.min.set(x0, y0, z0);
      box.max.set(x0 + 16, y1, z0 + 16);
      const out = boxOutsidePlanes(planes, 6, x0, y0, z0, x0 + 16, y1, z0 + 16);
      expect(out).toBe(!frustum.intersectsBox(box));
      if (out) {
        outside++;
        for (let k = 0; k < 8; k++) {
          p.set(x0 + r() * 16, y0 + r() * (y1 - y0), z0 + r() * 16);
          expect(frustum.containsPoint(p)).toBe(false);
        }
      } else inside++;
    }
    expect(outside).toBeGreaterThan(1000);
    expect(inside).toBeGreaterThan(100);
  });

  it('a swept box is outside only when no position along the sweep is in view', () => {
    const r = rng(9);
    const camera = gameCamera([370, 16, 228], [400, 8, 212]);
    const frustum = frustumOf(camera), planes = pack(frustum);
    const box = new THREE.Box3();
    let culled = 0, kept = 0;
    for (let n = 0; n < 3000; n++) {
      const x0 = 200 + r() * 400, z0 = 50 + r() * 350, y0 = r() * 30, w = 4 + r() * 20, h = 4 + r() * 40;
      const sx = (r() - 0.5) * 200, sy = -r() * 60, sz = (r() - 0.5) * 200;
      const out = sweptBoxOutsidePlanes(planes, 6, x0, y0, z0, x0 + w, y0 + h, z0 + w, sx, sy, sz);
      // No sweep at all is the plain box test.
      expect(sweptBoxOutsidePlanes(planes, 6, x0, y0, z0, x0 + w, y0 + h, z0 + w, 0, 0, 0)).toBe(boxOutsidePlanes(planes, 6, x0, y0, z0, x0 + w, y0 + h, z0 + w));
      if (!out) {
        kept++;
        continue;
      }
      culled++;
      for (let k = 0; k <= 16; k++) {
        const t = k / 16;
        box.min.set(x0 + sx * t, y0 + sy * t, z0 + sz * t);
        box.max.set(x0 + w + sx * t, y0 + h + sy * t, z0 + w + sz * t);
        expect(frustum.intersectsBox(box)).toBe(false);
      }
    }
    expect(culled).toBeGreaterThan(500);
    expect(kept).toBeGreaterThan(200);
  });

  it('rings the view with a prism that holds the whole circle and little more', () => {
    const planes = new Float64Array(4 * (6 + RING_PLANES));
    expect(addRingPlanes(planes, 6, 300, 200, 209)).toBe(6 + RING_PLANES);
    const inside = (x: number, z: number): boolean => {
      for (let i = 6; i < 6 + RING_PLANES; i++) if (planes[i * 4] * x + planes[i * 4 + 2] * z + planes[i * 4 + 3] < 0) return false;
      return true;
    };
    for (let a = 0; a < 360; a += 3) {
      const c = Math.cos((a * Math.PI) / 180), s = Math.sin((a * Math.PI) / 180);
      expect(inside(300 + c * 208.99, 200 + s * 208.99)).toBe(true);
      expect(inside(300 + c * 209 * 1.083, 200 + s * 209 * 1.083)).toBe(false); // 1 / cos(22.5 deg) = 1.0824
    }
    // The planes are vertical: height does not matter.
    for (let i = 6; i < 6 + RING_PLANES; i++) expect(planes[i * 4 + 1]).toBe(0);
  });
});

describe('ChunkCulling: shadow casters', () => {
  const FLOOR = 0;
  interface Scene {
    view: Float64Array;
    viewCount: number;
    light: Float64Array;
    frustum: THREE.Frustum;
    eye: THREE.Vector3;
    radius: number;
  }
  /** The frame as Environment describes it: camera frustum cut off at the veil, light frustum round the focus. */
  function scene(eye: [number, number, number], target: [number, number, number], l: THREE.Vector3, radius = veilDistance(14)): Scene {
    const camera = gameCamera(eye, target);
    const frustum = frustumOf(camera);
    const view = pack(frustum);
    const viewCount = addRingPlanes(view, 6, eye[0], eye[2], radius);
    const light = pack(frustumOf(lightCamera(new THREE.Vector3(...target), l)));
    return { view, viewCount, light, frustum, eye: new THREE.Vector3(...eye), radius };
  }

  it('keeps every caster whose shadow can land in view, by day and by night', () => {
    const r = rng(21);
    const p = new THREE.Vector3();
    for (const l of [SUN, MOON]) {
      const s = scene([128.5, 12.5, 152], [128.5, 12, 124], l);
      let casters = 0, dropped = 0;
      for (let cz = 0; cz < 24; cz++) {
        for (let cx = 0; cx < 24; cx++) {
          const x0 = cx * 16, z0 = cz * 16, y0 = 0, y1 = 8 + ((cx * 7 + cz * 13) % 40);
          const casts = castsVisibleShadow(s.light, s.view, s.viewCount, x0, y0, z0, x0 + 16, y1, z0 + 16, l.x, l.y, l.z, FLOOR);
          if (casts) {
            casters++;
            continue;
          }
          dropped++;
          // Brute force: no point of the column throws its shadow through a point the camera sees
          // in front of the opaque fog, unless the column is outside the shadow map altogether.
          const inMap = !boxOutsidePlanes(s.light, 6, x0, y0, z0, x0 + 16, y1, z0 + 16);
          if (!inMap) continue;
          for (let k = 0; k < 60; k++) {
            const px = x0 + r() * 16, py = y0 + r() * (y1 - y0), pz = z0 + r() * 16;
            const reach = (py - FLOOR) / l.y;
            for (let t = 0; t <= reach; t += 1.5) {
              p.set(px - l.x * t, py - l.y * t, pz - l.z * t);
              const seen = s.frustum.containsPoint(p) && Math.hypot(p.x - s.eye.x, p.z - s.eye.z) <= s.radius;
              expect(seen).toBe(false);
            }
          }
        }
      }
      // Far fewer than the map could hold, but not none.
      expect(casters).toBeGreaterThan(10);
      expect(dropped).toBeGreaterThan(casters);
    }
  });

  it('keeps a caster that is out of view but shades what is in view, and drops one outside the map', () => {
    // Looking north along the ground from (128, 12, 152): the sun stands south-west, so a tower
    // behind the camera's left shoulder throws its shadow forward into the picture.
    const s = scene([128.5, 12.5, 152], [128.5, 12, 124], SUN);
    const tower: [number, number, number, number, number, number] = [112, 0, 160, 128, 60, 176];
    expect(boxOutsidePlanes(s.view, 6, ...tower)).toBe(true); // not in view itself
    expect(castsVisibleShadow(s.light, s.view, s.viewCount, ...tower, SUN.x, SUN.y, SUN.z, FLOOR)).toBe(true);
    // The same tower well behind and down-sun of everything in view: its shadow leaves the picture.
    const behind: [number, number, number, number, number, number] = [160, 0, 176, 176, 20, 192];
    expect(castsVisibleShadow(s.light, s.view, s.viewCount, ...behind, SUN.x, SUN.y, SUN.z, FLOOR)).toBe(false);
    // In plain view, but outside the shadow map's box: it could not be drawn into it anyway.
    const far: [number, number, number, number, number, number] = [112, 0, -80, 128, 40, -64];
    expect(boxOutsidePlanes(s.view, 6, ...far)).toBe(false);
    expect(castsVisibleShadow(s.light, s.view, s.viewCount, ...far, SUN.x, SUN.y, SUN.z, FLOOR)).toBe(false);
    // The margin: a box just outside the light's frustum still counts (soft shadow filter, bias).
    expect(SHADOW_MARGIN).toBeGreaterThan(0);
  });

  it('drops a caster whose shadow lands only behind the opaque fog', () => {
    // An overview from high up: the shadow map follows the look-at point, but a view radius of 6
    // puts the curtain's end at 80, so most of the map is behind the fog.
    const near = scene([128.5, 62, 222], [128.5, 9, 128], SUN, veilDistance(6));
    const wide = scene([128.5, 62, 222], [128.5, 9, 128], SUN, veilDistance(14));
    expect(veilDistance(6)).toBeGreaterThan(curtainEnd(6));
    let nearCount = 0, wideCount = 0;
    for (let cz = 0; cz < 24; cz++) {
      for (let cx = 0; cx < 24; cx++) {
        const box: [number, number, number, number, number, number] = [cx * 16, 0, cz * 16, cx * 16 + 16, 24, cz * 16 + 16];
        const a = castsVisibleShadow(near.light, near.view, near.viewCount, ...box, SUN.x, SUN.y, SUN.z, FLOOR);
        const b = castsVisibleShadow(wide.light, wide.view, wide.viewCount, ...box, SUN.x, SUN.y, SUN.z, FLOOR);
        if (a) nearCount++;
        if (b) wideCount++;
        if (a) expect(b).toBe(true); // a wider view never needs fewer casters
      }
    }
    expect(wideCount).toBeGreaterThan(nearCount);
  });
});

// ---------------------------------------------------------------------------- the renderer

describe('ChunkRenderer.cull: what the meshes end up drawing', () => {
  const materials = { opaque: new THREE.MeshBasicMaterial(), water: new THREE.MeshBasicMaterial() };
  const eye: [number, number, number] = [120, 40, 150], target: [number, number, number] = [40, 10, 40];

  function describeView(light: THREE.Vector3, sliver = 0): CullView & { shadowCamera: THREE.Camera; shadowFrustum: THREE.Frustum } {
    const frustum = pack(frustumOf(gameCamera(eye, target)), new Float64Array(24));
    const shadowView = new Float64Array(4 * (6 + RING_PLANES));
    shadowView.set(frustum);
    const shadowCamera = lightCamera(new THREE.Vector3(...target), light);
    const shadowFrustum = frustumOf(shadowCamera);
    return {
      x: eye[0], y: eye[1], z: eye[2], sliver, frustum, shadowView,
      shadowViewCount: addRingPlanes(shadowView, 6, eye[0], eye[2], veilDistance(14)),
      light: pack(shadowFrustum, new Float64Array(24)), lx: light.x, ly: light.y, lz: light.z, shadowCamera, shadowFrustum,
    };
  }

  /** three calls the shadow hooks with the object drawn (its typings say a scene). */
  type ShadowHook = (renderer: null, object: THREE.Object3D, camera: null, shadowCamera: THREE.Camera, geometry: THREE.BufferGeometry) => void;
  const shadowHook = (hook: unknown): ShadowHook => hook as ShadowHook;

  function columnMeshes(chunks: ChunkRenderer): THREE.Mesh[] {
    return (chunks.group.children as THREE.Mesh[]).filter((m) => m.userData.column !== undefined);
  }

  it('gives each column one run for the camera and one for the shadow map, and three the answer per pass', () => {
    const chunks = new ChunkRenderer(WORLD, materials as never, { radius: 6 });
    chunks.flush({ x: 32, z: 32 });
    const meshes = columnMeshes(chunks);
    expect(meshes.length).toBe(16);
    const view = describeView(SUN);
    chunks.cull(view);
    const other = new THREE.Frustum();
    let inView = 0, casters = 0, shorter = 0;
    for (const mesh of meshes) {
      const geometry = mesh.geometry, total = geometry.index!.count;
      const layout = (mesh.userData.column as { layout: FaceLayout }).layout;
      const main = mesh.intersectsFrustum(other), shadow = mesh.intersectsFrustum(view.shadowFrustum);
      expect(mesh.visible).toBe(main || shadow);
      if (main) {
        inView++;
        // The main range is the run faceWindow picks for this camera.
        const win = faceWindow(layout, faceMask(layout, eye[0], eye[1], eye[2]), { start: 0, count: 0 });
        expect(geometry.drawRange).toEqual({ start: win.start, count: win.count });
        if (win.count < layout.offsets[1]) shorter++;
      }
      if (shadow) {
        casters++;
        const before = { ...geometry.drawRange };
        // three calls these round the shadow draw; the range goes to the shadow run and comes back.
        shadowHook(mesh.onBeforeShadow)(null, mesh, null, view.shadowCamera, geometry);
        const win = faceWindow(layout, shadowFaceMask(SUN.x, SUN.y, SUN.z), { start: 0, count: 0 });
        expect(geometry.drawRange).toEqual({ start: win.start, count: win.count });
        expect(win.count).toBeLessThan(layout.offsets[1]);
        // Another light's shadow pass gets everything.
        shadowHook(mesh.onBeforeShadow)(null, mesh, null, new THREE.OrthographicCamera(), geometry);
        expect(geometry.drawRange).toEqual({ start: 0, count: layout.offsets[1] });
        shadowHook(mesh.onAfterShadow)(null, mesh, null, view.shadowCamera, geometry);
        if (main) expect(geometry.drawRange).toEqual(before);
      }
      expect(layout.offsets[FACE_RUN_COUNT]).toBe(total);
    }
    expect(chunks.drawnColumns).toBe(inView);
    expect(chunks.shadowColumns).toBe(casters);
    expect(inView).toBeGreaterThan(0);
    expect(shorter).toBeGreaterThan(0);
    expect(casters).toBeGreaterThan(0);

    // On a small picture the back faces that could be slivers stay in: the range is the one the
    // slack gives, never shorter than before, and longer for some column.
    const coarse = describeView(SUN, 0.004);
    chunks.cull(coarse);
    let longer = 0;
    for (const mesh of meshes) {
      if (!mesh.intersectsFrustum(other)) continue;
      const layout = (mesh.userData.column as { layout: FaceLayout }).layout, b = mesh.geometry.boundingBox!;
      const slack = sliverSlack(0.004, eye[0], eye[1], eye[2], b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z);
      const win = faceWindow(layout, faceMask(layout, eye[0], eye[1], eye[2], slack), { start: 0, count: 0 });
      expect(mesh.geometry.drawRange).toEqual({ start: win.start, count: win.count });
      const exact = faceWindow(layout, faceMask(layout, eye[0], eye[1], eye[2]), { start: 0, count: 0 }).count;
      expect(win.count).toBeGreaterThanOrEqual(exact);
      if (win.count > exact) longer++;
    }
    expect(longer).toBeGreaterThan(0);

    // Looking the other way: nothing is in view, and what throws no shadow into view is not drawn at all.
    const away = describeView(SUN);
    away.frustum.set(pack(frustumOf(gameCamera(eye, [eye[0] + 80, 10, eye[2] + 110])), new Float64Array(24)));
    away.shadowView.set(away.frustum);
    chunks.cull(away);
    expect(chunks.drawnColumns).toBe(0);
    expect(chunks.shadowColumns).toBe(0);
    for (const mesh of meshes) expect(mesh.visible).toBe(false);

    // The probe switch: everything, whole, in both passes.
    chunks.culling = false;
    chunks.cull(away);
    for (const mesh of meshes) {
      const layout = (mesh.userData.column as { layout: FaceLayout }).layout;
      expect(mesh.visible).toBe(true);
      expect(mesh.intersectsFrustum(other)).toBe(true);
      expect(mesh.intersectsFrustum(away.shadowFrustum)).toBe(true);
      expect(mesh.geometry.drawRange).toEqual({ start: 0, count: layout.offsets[1] });
    }
    expect(chunks.drawnColumns).toBe(16);
    expect(chunks.shadowColumns).toBe(16);
  });

  it('keeps the ranges right when an edit rebuilds a column', () => {
    const world = sampleWorld();
    const chunks = new ChunkRenderer(world, materials as never, { radius: 6 });
    const focus = new THREE.Vector3(32, 0, 32);
    chunks.flush(focus);
    const view = describeView(SUN);
    chunks.cull(view);
    const quadsBefore = chunks.quadCount;
    world.fill(4, 10, 4, 11, 30, 11, BlockId.Stone); // a new tower in column (0, 0)
    chunks.update(focus);
    expect(chunks.quadCount).not.toBe(quadsBefore);
    // Until the next cull the rebuilt column draws everything: never less than it should.
    const rebuilt = columnMeshes(chunks).find((m) => m.geometry.boundingBox!.min.x === 0 && m.geometry.boundingBox!.min.z === 0)!;
    const layout = (rebuilt.userData.column as { layout: FaceLayout }).layout;
    expect(rebuilt.geometry.drawRange).toEqual({ start: 0, count: layout.offsets[1] });
    expect(layout.offsets[FACE_RUN_COUNT]).toBe(rebuilt.geometry.index!.count);
    chunks.cull(view);
    const win = faceWindow(layout, faceMask(layout, eye[0], eye[1], eye[2]), { start: 0, count: 0 });
    if (rebuilt.intersectsFrustum(new THREE.Frustum())) expect(rebuilt.geometry.drawRange).toEqual({ start: win.start, count: win.count });
  });

  it('tells who listens which columns are behind the curtain', () => {
    const world = new VoxelWorld(768, 64, 384);
    world.fillRaw(0, 0, 0, 767, 8, 383, BlockId.Stone);
    world.seal();
    const chunks = new ChunkRenderer(world, materials as never, { radius: 6 });
    // A listener that keeps both flags, as LanternGlow does.
    const loaded = new Set<number>(), veiled = new Set<number>();
    chunks.onColumnLoad = (column) => {
      expect(loaded.has(column)).toBe(false);
      loaded.add(column);
    };
    chunks.onColumnUnload = (column) => {
      expect(loaded.delete(column)).toBe(true);
      veiled.delete(column); // not reported: gone is gone
    };
    chunks.onColumnVeil = (column, on) => {
      // Only a change is reported, and a column that loads veiled is reported before it loads.
      expect(veiled.has(column)).toBe(!on);
      if (on) veiled.add(column);
      else {
        expect(loaded.has(column)).toBe(true);
        veiled.delete(column);
      }
    };
    const s = chunks.streamer;
    const sorted = (set: Iterable<number>): number[] => [...set].sort((a, b) => a - b);
    for (let x = 200; x <= 520; x += 40) {
      chunks.flush({ x, z: 190 });
      expect(sorted(loaded)).toEqual(sorted(s.loadedColumns));
      expect(sorted(veiled)).toEqual(sorted(s.loadedColumns.filter((col) => s.isVeiled(col))));
      expect(veiled.size).toBeGreaterThan(0);
      expect(veiled.size).toBeLessThan(loaded.size);
    }
    // With culling off (the probe), nothing counts as veiled.
    chunks.culling = false;
    chunks.flush({ x: 524, z: 190 });
    expect(veiled.size).toBe(0);
    expect(loaded.size).toBe(s.loadedCount);
  });
});
