/**
 * ChunkCulling — what of a loaded chunk column is worth sending to the GPU this frame. Pure
 * arithmetic on plain numbers and typed arrays: no three.js, no clock, no allocation per frame.
 *
 * Three rules, each exact (nothing that could have changed a pixel on screen is left out):
 *
 *  1. FACES. Every voxel face is axis-aligned, so a face is back-facing for a whole column at
 *     once: a `+x` face is seen only from `camera.x > its plane`. A column's index buffer holds
 *     its triangles once per useful set of directions (`FACE_RUNS`), so the directions a frame
 *     needs are one contiguous range and the column is still one draw call. The shadow pass
 *     rasterises only the faces turned away from the light (three draws `BackSide` there),
 *     which is a run too. Back faces seen almost edge-on stay in (`sliverSlack`): a rasteriser
 *     can draw those.
 *  2. BOXES. A column is drawn only when its box touches the view frustum (three tests the
 *     bounding sphere, which for a 16 x 16 x 64 column is far too generous).
 *  3. CASTERS. A column is a shadow caster only when its box is inside the light's frustum AND
 *     the volume its shadow sweeps reaches something the camera can see.
 *
 * What is NOT a rule here: leaving out the columns behind the opaque part of the fog curtain.
 * They are exactly the fog colour, but they are still part of the picture: they stand in front
 * of the feet of the far peaks and of the sky under the haze floor's horizon, neither of which
 * is that colour. (Measured: about 0.2 % of an overview's pixels change without them.)
 */

// ---------------------------------------------------------------------------- face directions

/** Face directions. Even = the normal points along the positive axis. */
export const FACE_E = 0; // +x
export const FACE_W = 1; // -x
export const FACE_T = 2; // +y
export const FACE_B = 3; // -y
export const FACE_S = 4; // +z
export const FACE_N = 5; // -z
export const FACE_COUNT = 6;
export const FACE_ALL = 0b111111;

const E = 1 << FACE_E, W = 1 << FACE_W, T = 1 << FACE_T, B = 1 << FACE_B, S = 1 << FACE_S, N = 1 << FACE_N;

/**
 * A column's index buffer holds its triangles several times over: once per RUN. A run is the
 * mesher's own triangle order with only the listed directions kept, and a frame draws one run.
 *
 * Keeping the mesher's order matters. Two faces that meet along an edge can tie in depth on a
 * pixel of that edge, and the one drawn later wins; a run draws the triangles it keeps in the
 * order they always had, so leaving the others out changes no pixel, and nothing flickers when
 * a column changes run.
 *
 * The runs: everything (the default, and for the columns the camera stands in line with); the
 * four ways a column shows two adjacent sides with its tops and undersides; what the shadow pass
 * rasterises by day (undersides, east, north: the sun stands south-west) and by night
 * (undersides, west, south). A mask none of the short runs holds falls back to the first.
 */
export const FACE_RUNS: readonly number[] = [
  FACE_ALL,
  T | B | E | S, T | B | E | N, T | B | W | S, T | B | W | N,
  B | E | N,
  B | W | S,
];
export const FACE_RUN_COUNT = FACE_RUNS.length;

export interface FaceLayout {
  /** Index count (3 per triangle) of each direction. */
  readonly counts: Uint32Array;
  /** Where each run of FACE_RUNS starts in the index buffer; one extra entry for the end. */
  readonly offsets: Uint32Array;
  /**
   * Per direction, the plane the camera must be beyond to see any of its faces: the lowest
   * plane of a positive direction, the highest of a negative one (+-Infinity when it has none).
   */
  readonly planes: Float64Array;
}

export function createFaceLayout(): FaceLayout {
  return { counts: new Uint32Array(FACE_COUNT), offsets: new Uint32Array(FACE_RUN_COUNT + 1), planes: new Float64Array(FACE_COUNT) };
}

/** The mesher's output for one chunk, as far as this file needs it: four vertices and six indices a quad. */
export interface QuadArrays {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  quadCount: number;
}

/** Direction of a quad from its (axis-aligned) normal. */
function directionOf(normals: Float32Array, o: number): number {
  const nx = normals[o], ny = normals[o + 1];
  if (nx > 0.5) return FACE_E;
  if (nx < -0.5) return FACE_W;
  if (ny > 0.5) return FACE_T;
  if (ny < -0.5) return FACE_B;
  return normals[o + 2] > 0 ? FACE_S : FACE_N;
}

let dirScratch = new Uint8Array(1024);
const cursor = new Uint32Array(FACE_RUN_COUNT);

/**
 * The index buffer of a column stitched from `parts` (vertex data concatenated in that order):
 * every run of FACE_RUNS, one after the other. Fills `layout`. 16-bit indices where the vertex
 * count allows.
 */
export function buildFaceIndex(parts: readonly QuadArrays[], layout: FaceLayout): Uint16Array | Uint32Array {
  let quads = 0;
  for (let p = 0; p < parts.length; p++) quads += parts[p].quadCount;
  if (dirScratch.length < quads) dirScratch = new Uint8Array(Math.max(quads, dirScratch.length * 2));
  const dirs = dirScratch, counts = layout.counts, planes = layout.planes, offsets = layout.offsets;
  counts.fill(0);
  for (let f = 0; f < FACE_COUNT; f++) planes[f] = f % 2 === 0 ? Infinity : -Infinity;
  let q = 0;
  for (let p = 0; p < parts.length; p++) {
    const { positions, normals, quadCount } = parts[p];
    for (let i = 0; i < quadCount; i++, q++) {
      const o = i * 12;
      const f = directionOf(normals, o);
      dirs[q] = f;
      counts[f] += 6;
      const plane = positions[o + (f >> 1)];
      if (f % 2 === 0 ? plane < planes[f] : plane > planes[f]) planes[f] = plane;
    }
  }
  let total = 0;
  for (let r = 0; r < FACE_RUN_COUNT; r++) {
    offsets[r] = cursor[r] = total;
    for (let f = 0; f < FACE_COUNT; f++) if ((FACE_RUNS[r] & (1 << f)) !== 0) total += counts[f];
  }
  offsets[FACE_RUN_COUNT] = total;
  const out = quads * 4 <= 65536 ? new Uint16Array(total) : new Uint32Array(total);
  q = 0;
  let vertex = 0;
  for (let p = 0; p < parts.length; p++) {
    const { indices, quadCount } = parts[p];
    for (let i = 0; i < quadCount; i++, q++) {
      const bit = 1 << dirs[q], src = i * 6;
      for (let r = 0; r < FACE_RUN_COUNT; r++) {
        if ((FACE_RUNS[r] & bit) === 0) continue;
        const at = cursor[r];
        for (let k = 0; k < 6; k++) out[at + k] = indices[src + k] + vertex;
        cursor[r] = at + 6;
      }
    }
    vertex += quadCount * 4;
  }
  return out;
}

/**
 * Width (pixels) under which a one-voxel face counts as a sliver. A rasteriser snaps vertices
 * to a sub-pixel grid (a sixteenth of a pixel in software GL, finer on hardware), so a face
 * turned AWAY from the camera but seen almost edge-on, thinner than that grid, can come out
 * front-facing and light a sample on a silhouette. That is part of the picture too. 0.6 keeps
 * every face under a tenth of a pixel wide, down to the mesher's narrowest box (a sapling's
 * stem, a sixth of a voxel).
 */
export const SLIVER_PIXELS = 0.6;

/**
 * How far (voxels) behind a face's plane the camera may be for a face of the box to be a sliver
 * still. A face `d` voxels away, seen from `s` behind its plane, is `focal * s / d * d` pixels
 * wide, so it is a sliver while `s < sliver * d * d`, with `sliver` = SLIVER_PIXELS over the
 * focal length in pixels. `d` is measured to the box's farthest corner, which covers every face
 * in it.
 */
export function sliverSlack(
  sliver: number, x: number, y: number, z: number,
  x0: number, y0: number, z0: number, x1: number, y1: number, z1: number,
): number {
  const dx = Math.max(x - x0, x1 - x), dy = Math.max(y - y0, y1 - y), dz = Math.max(z - z0, z1 - z);
  return sliver * (dx * dx + dy * dy + dz * dz);
}

/**
 * Directions with a face that can light a pixel for a camera at (x, y, z), as a bit mask
 * (`1 << FACE_*`): those turned towards it, and those turned away by no more than `slack`
 * voxels (`sliverSlack`). A face seen exactly edge-on always counts.
 */
export function faceMask(layout: FaceLayout, x: number, y: number, z: number, slack = 0): number {
  const p = layout.planes;
  return (
    (x >= p[FACE_E] - slack ? 1 << FACE_E : 0) | (x <= p[FACE_W] + slack ? 1 << FACE_W : 0) |
    (y >= p[FACE_T] - slack ? 1 << FACE_T : 0) | (y <= p[FACE_B] + slack ? 1 << FACE_B : 0) |
    (z >= p[FACE_S] - slack ? 1 << FACE_S : 0) | (z <= p[FACE_N] + slack ? 1 << FACE_N : 0)
  );
}

/**
 * Directions the shadow pass rasterises for a light in direction (x, y, z) (pointing TO the
 * light): the faces turned away from it, because three draws the back faces into a shadow map.
 * Faces edge-on to the light count, as above.
 */
export function shadowFaceMask(x: number, y: number, z: number): number {
  return (
    (x <= 0 ? 1 << FACE_E : 0) | (x >= 0 ? 1 << FACE_W : 0) |
    (y <= 0 ? 1 << FACE_T : 0) | (y >= 0 ? 1 << FACE_B : 0) |
    (z <= 0 ? 1 << FACE_S : 0) | (z >= 0 ? 1 << FACE_N : 0)
  );
}

export interface DrawWindow {
  start: number;
  count: number;
}

/**
 * The range of the index buffer to draw for `mask`: the shortest run that holds every direction
 * of it the column has faces of. `count` is 0 when the column has none of them.
 */
export function faceWindow(layout: FaceLayout, mask: number, out: DrawWindow): DrawWindow {
  const counts = layout.counts, offsets = layout.offsets;
  let need = 0;
  for (let f = 0; f < FACE_COUNT; f++) if ((mask & (1 << f)) !== 0 && counts[f] > 0) need |= 1 << f;
  out.start = 0;
  out.count = 0;
  if (need === 0) return out;
  let best = Infinity;
  for (let r = 0; r < FACE_RUN_COUNT; r++) {
    if ((FACE_RUNS[r] & need) !== need) continue;
    const size = offsets[r + 1] - offsets[r];
    if (size < best) {
      best = size;
      out.start = offsets[r];
      out.count = size;
    }
  }
  return out;
}

/** The run that draws every face once (what a column shows before anything culls it). */
export function fullWindow(layout: FaceLayout, out: DrawWindow): DrawWindow {
  out.start = layout.offsets[0];
  out.count = layout.offsets[1] - out.start;
  return out;
}

// ---------------------------------------------------------------------------- boxes and planes

/**
 * Planes are packed four numbers each: nx, ny, nz, d. A point is inside when
 * `nx x + ny y + nz z + d >= 0` (three's `Plane.normal` / `.constant`).
 *
 * True when the box lies wholly outside one of the planes. Conservative the usual way: a box
 * outside the volume but outside no single plane counts as inside.
 */
export function boxOutsidePlanes(
  planes: ArrayLike<number>, count: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number,
): boolean {
  for (let i = 0, o = 0; i < count; i++, o += 4) {
    const nx = planes[o], ny = planes[o + 1], nz = planes[o + 2];
    // The box corner furthest along the normal.
    if (nx * (nx > 0 ? x1 : x0) + ny * (ny > 0 ? y1 : y0) + nz * (nz > 0 ? z1 : z0) + planes[o + 3] < 0) return true;
  }
  return false;
}

/**
 * The same for the volume the box sweeps when it is moved by (sx, sy, sz): the convex hull of
 * the box and its moved copy lies outside a plane only when both ends do.
 */
export function sweptBoxOutsidePlanes(
  planes: ArrayLike<number>, count: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number,
  sx: number, sy: number, sz: number,
): boolean {
  for (let i = 0, o = 0; i < count; i++, o += 4) {
    const nx = planes[o], ny = planes[o + 1], nz = planes[o + 2];
    const far = nx * (nx > 0 ? x1 : x0) + ny * (ny > 0 ? y1 : y0) + nz * (nz > 0 ? z1 : z0) + planes[o + 3];
    if (far >= 0) continue;
    if (far + nx * sx + ny * sy + nz * sz < 0) return true;
  }
  return false;
}

/** Slack (voxels) round a caster for the soft shadow's filter and the bias. */
export const SHADOW_MARGIN = 1;
/** Planes of `viewVolumePlanes`' ring: a regular polygon round the view's vertical axis. */
export const RING_PLANES = 8;

/**
 * Append the planes of a vertical prism round (x, z) that contains the circle of `radius`:
 * everything outside it is further than `radius` from the view and so is pure fog colour.
 * Writes RING_PLANES planes at `planes[at * 4]`; returns the new plane count.
 */
export function addRingPlanes(planes: Float64Array, at: number, x: number, z: number, radius: number): number {
  for (let i = 0; i < RING_PLANES; i++) {
    const a = (i / RING_PLANES) * Math.PI * 2;
    const nx = -Math.cos(a), nz = -Math.sin(a), o = (at + i) * 4;
    planes[o] = nx;
    planes[o + 1] = 0;
    planes[o + 2] = nz;
    planes[o + 3] = radius - nx * x - nz * z;
  }
  return at + RING_PLANES;
}

/**
 * Must this box be drawn into the shadow map? Only when it is inside the light's frustum
 * (`lightPlanes`, six of them) and its shadow can land on something in view: the box, grown by
 * SHADOW_MARGIN and swept away from the light until it is wholly below `floorY` (nothing lies
 * lower), has to touch the volume `viewPlanes` bound (the camera's frustum, cut off where the
 * fog curtain is opaque). (lx, ly, lz) is the unit direction TO the light.
 */
export function castsVisibleShadow(
  lightPlanes: ArrayLike<number>, viewPlanes: ArrayLike<number>, viewCount: number,
  x0: number, y0: number, z0: number, x1: number, y1: number, z1: number,
  lx: number, ly: number, lz: number, floorY: number,
): boolean {
  const m = SHADOW_MARGIN;
  x0 -= m; y0 -= m; z0 -= m; x1 += m; y1 += m; z1 += m;
  if (boxOutsidePlanes(lightPlanes, 6, x0, y0, z0, x1, y1, z1)) return false;
  // A light at or below the horizon throws its shadows for ever: sweep a long way.
  const t = ly > 1e-3 ? Math.max(0, (y1 - floorY) / ly) : 1e5;
  return !sweptBoxOutsidePlanes(viewPlanes, viewCount, x0, y0, z0, x1, y1, z1, -lx * t, -ly * t, -lz * t);
}
