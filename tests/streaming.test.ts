/**
 * Mesh streaming.
 *
 * `ChunkStreamer` is the pure set logic behind the renderer: which 16x16 columns are meshed
 * around the view, in what order they come in, and when they are let go. The second half is the
 * promise that makes streaming safe: voxel data, the prefab tables and the prop field are never
 * discarded, so a crater, a hammer repair and a shattered prop survive "walk away until the
 * place is unloaded and frozen, then come back" bit for bit. Block durability is data tier too:
 * the crack overlay draws from it for loaded columns only, inside its instance cap.
 *
 * Both halves run on a world wider than the one the game ships today (768 x 64 x 384).
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BlockId } from '../src/voxel/blocks';
import { meshChunk } from '../src/voxel/ChunkMesher';
import {
  COLUMN_LOADED, COLUMN_QUEUED, COLUMN_SIZE, COLUMN_UNLOADED, CURTAIN_END, CURTAIN_START, MAX_VIEW_RADIUS,
  MIN_VIEW_RADIUS, UNLOAD_MARGIN, UNLOAD_RADIUS, VEIL_MARGIN, VIEW_RADIUS, ChunkStreamer, clampViewRadius, columnWithin, curtainEnd,
  curtainStart, veilDistance,
} from '../src/voxel/ChunkStreamer';
import { MAX_CRACK_INSTANCES, createCrackPicks, pickCracks } from '../src/voxel/cracks/pick';
import { Durability } from '../src/voxel/Durability';
import { LanternGlow } from '../src/voxel/LanternGlow';
import { LIGHT_WINDOW, createLightVolumeUniforms } from '../src/voxel/LanternLightField';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { PropField } from '../src/voxel/props/field';
import { CHUNK_SIZE, VoxelWorld } from '../src/voxel/VoxelWorld';

const SIZE_X = 768, SIZE_Z = 384;
/** Timeout for the tests that build a whole wide world (they take well under a second on a quiet machine). */
const SLOW = 30_000;
const COLS_X = SIZE_X / COLUMN_SIZE, COLS_Z = SIZE_Z / COLUMN_SIZE;

const centre = (c: number): number => c * COLUMN_SIZE + COLUMN_SIZE / 2;
const colX = (col: number): number => col % COLS_X;
const colZ = (col: number): number => Math.floor(col / COLS_X);
const distance = (col: number, x: number, z: number): number => Math.hypot(centre(colX(col)) - x, centre(colZ(col)) - z);

/** Load everything that is queued; returns the order it came in. */
function drain(s: ChunkStreamer): number[] {
  const order: number[] = [];
  for (let col = s.next(); col >= 0; col = s.next()) order.push(col);
  return order;
}

/** Every column whose centre is within `radius` chunks of the point. */
function columnsWithin(x: number, z: number, radius: number): number[] {
  const out: number[] = [];
  for (let cz = 0; cz < COLS_Z; cz++)
    for (let cx = 0; cx < COLS_X; cx++) if (Math.hypot(centre(cx) - x, centre(cz) - z) <= radius * COLUMN_SIZE) out.push(cx + cz * COLS_X);
  return out;
}

describe('ChunkStreamer: constants', () => {
  it('keeps the plan numbers: 14 in, 16 out, a curtain that closes inside the meshed ring', () => {
    expect(VIEW_RADIUS).toBe(14);
    expect(UNLOAD_RADIUS).toBe(16);
    expect(UNLOAD_RADIUS - VIEW_RADIUS).toBe(UNLOAD_MARGIN);
    expect(CURTAIN_START).toBe(160);
    expect(CURTAIN_END).toBe(208);
    expect(curtainEnd(VIEW_RADIUS)).toBe(CURTAIN_END);
    expect(curtainStart(VIEW_RADIUS)).toBe(CURTAIN_START);
    for (let r = MIN_VIEW_RADIUS; r <= MAX_VIEW_RADIUS; r++) {
      expect(curtainEnd(r)).toBeLessThanOrEqual((r - 1) * COLUMN_SIZE);
      expect(curtainStart(r)).toBeLessThan(curtainEnd(r));
      expect(curtainStart(r)).toBeGreaterThan(0);
    }
  });

  it('clamps a requested radius and ignores nonsense', () => {
    expect(clampViewRadius(6)).toBe(6);
    expect(clampViewRadius(10.4)).toBe(10);
    expect(clampViewRadius(0)).toBe(MIN_VIEW_RADIUS);
    expect(clampViewRadius(500)).toBe(MAX_VIEW_RADIUS);
    expect(clampViewRadius(Number.NaN)).toBe(VIEW_RADIUS);
  });
});

describe('ChunkStreamer: set logic on a 768 x 384 world', () => {
  it('queues exactly the columns inside the radius and loads them nearest first', () => {
    const s = new ChunkStreamer(COLS_X, COLS_Z);
    const x = 400, z = 200;
    expect(s.update(x, z)).toHaveLength(0);
    const wanted = columnsWithin(x, z, VIEW_RADIUS);
    expect(s.queuedCount).toBe(wanted.length);
    expect(s.loadedCount).toBe(0);
    for (const col of wanted) expect(s.stateOf(col)).toBe(COLUMN_QUEUED);

    const order = drain(s);
    expect([...order].sort((a, b) => a - b)).toEqual(wanted);
    for (let i = 1; i < order.length; i++) expect(distance(order[i], x, z)).toBeGreaterThanOrEqual(distance(order[i - 1], x, z) - 1e-9);
    expect(s.queuedCount).toBe(0);
    expect(s.loadedCount).toBe(wanted.length);
    expect(s.next()).toBe(-1);
    for (let col = 0; col < COLS_X * COLS_Z; col++) {
      expect(s.stateOf(col)).toBe(distance(col, x, z) <= VIEW_RADIUS * COLUMN_SIZE ? COLUMN_LOADED : COLUMN_UNLOADED);
    }
    expect(s.unloadedWithin(x, z, curtainEnd(VIEW_RADIUS))).toBe(0);
    // Standing still asks for nothing more.
    expect(s.update(x, z)).toHaveLength(0);
    expect(s.queuedCount).toBe(0);
  });

  it('hands columns out one at a time, so a frame budget can stop anywhere and resume', () => {
    const s = new ChunkStreamer(COLS_X, COLS_Z, 8);
    const x = 300, z = 180;
    s.update(x, z);
    const total = s.queuedCount;
    const first: number[] = [];
    for (let i = 0; i < 5; i++) first.push(s.next());
    expect(s.loadedCount).toBe(5);
    expect(s.queuedCount).toBe(total - 5);
    expect(s.lastDistance).toBeCloseTo(distance(first[4], x, z), 6);
    // The five nearest columns came first, and the nearest of all is the one underfoot.
    const near = (list: number[]): number[] => list.map((col) => Math.round(distance(col, x, z) * 1e6));
    const byDistance = columnsWithin(x, z, 8).sort((a, b) => distance(a, x, z) - distance(b, x, z));
    expect(near(first)).toEqual(near(byDistance.slice(0, 5)));
    expect(first[0]).toBe(Math.floor(x / COLUMN_SIZE) + Math.floor(z / COLUMN_SIZE) * COLS_X);
    // A later frame carries on where this one stopped: the rest, still nearest first.
    s.update(x, z);
    const rest = drain(s);
    expect(near(rest)).toEqual(near(byDistance.slice(5)));
    expect([...first, ...rest].sort((a, b) => a - b)).toEqual(columnsWithin(x, z, 8));
  });

  it('has hysteresis: a column leaves two chunks further out than it enters', () => {
    const s = new ChunkStreamer(COLS_X, COLS_Z);
    const z = 200;
    s.update(centre(20), z);
    drain(s);
    const edge = 20 + VIEW_RADIUS + (Math.floor(z / COLUMN_SIZE)) * COLS_X; // the easternmost loaded column on the view's row
    const beyond = edge + 1;
    expect(s.stateOf(edge)).toBe(COLUMN_LOADED);
    expect(s.stateOf(beyond)).toBe(COLUMN_UNLOADED);

    // One chunk east: `beyond` comes in, nothing leaves (the west edge is 15 away, inside 16).
    const row = Math.floor(z / COLUMN_SIZE) * COLS_X;
    const west = 20 - VIEW_RADIUS + row;
    expect(s.update(centre(21), z)).toHaveLength(0);
    expect(s.stateOf(beyond)).toBe(COLUMN_QUEUED);
    drain(s);
    expect(s.stateOf(west)).toBe(COLUMN_LOADED);
    // Two chunks east: still held (16 away). Three: gone.
    expect(s.update(centre(22), z)).not.toContain(west);
    drain(s);
    expect(s.stateOf(west)).toBe(COLUMN_LOADED);
    expect([...s.update(centre(23), z)]).toContain(west);
    expect(s.stateOf(west)).toBe(COLUMN_UNLOADED);
    drain(s);

    // Pacing back and forth over a boundary loads and unloads nothing (once the first pass has
    // shed what the walk here left hanging on the margin).
    for (const dx of [-6, 6]) {
      s.update(centre(23) + dx, z);
      drain(s);
    }
    const loaded = s.loadedCount;
    for (let i = 0; i < 20; i++) {
      const left = s.update(centre(23) + (i % 2 === 0 ? -6 : 6), z);
      expect(left).toHaveLength(0);
      expect(drain(s)).toHaveLength(0);
    }
    expect(s.loadedCount).toBe(loaded);
    // Stepping back one chunk does not bring `west` back either: it is 15 away, outside 14.
    s.update(centre(22), z);
    expect(s.stateOf(west)).toBe(COLUMN_UNLOADED);
  });

  it('forgets a queued column that falls out of view before it was loaded', () => {
    const s = new ChunkStreamer(COLS_X, COLS_Z, 6);
    s.update(centre(10), centre(12));
    const queued = s.queuedCount;
    expect(queued).toBeGreaterThan(0);
    // A teleport: nothing was loaded, so nothing leaves, and the old queue is dropped.
    expect(s.update(centre(40), centre(12))).toHaveLength(0);
    expect(s.loadedCount).toBe(0);
    expect(s.queuedCount).toBe(columnsWithin(centre(40), centre(12), 6).length);
    expect(s.stateOf(10 + 12 * COLS_X)).toBe(COLUMN_UNLOADED);
    for (const col of drain(s)) expect(distance(col, centre(40), centre(12))).toBeLessThanOrEqual(6 * COLUMN_SIZE);
  });

  it('biases the load order forward along the velocity, and not when standing', () => {
    const z = centre(12), x0 = centre(20), speed = 41.8;
    const fresh = (): ChunkStreamer => {
      const s = new ChunkStreamer(COLS_X, COLS_Z, 8);
      s.update(x0, z);
      drain(s);
      return s;
    };
    const ahead = (col: number, x: number): boolean => centre(colX(col)) > x;

    // Flying east: of the columns that just came into range, the ones ahead load first.
    const moving = fresh();
    moving.update(x0 + 4 * COLUMN_SIZE, z, speed, 0);
    const order = drain(moving);
    expect(order.length).toBeGreaterThan(20);
    expect(order.every((col) => ahead(col, x0))).toBe(true); // nothing behind is new
    // Same ring jumped to without a velocity: plain nearest first.
    const still = fresh();
    still.update(x0 + 4 * COLUMN_SIZE, z, 0, 0);
    const plain = drain(still);
    expect([...plain].sort((a, b) => a - b)).toEqual([...order].sort((a, b) => a - b));
    const x = x0 + 4 * COLUMN_SIZE;
    for (let i = 1; i < plain.length; i++) expect(distance(plain[i], x, z)).toBeGreaterThanOrEqual(distance(plain[i - 1], x, z) - 1e-9);

    // From rest at a new place, with a velocity: the half ahead is favoured.
    const cold = new ChunkStreamer(COLS_X, COLS_Z, 8);
    cold.update(x, z, speed, 0);
    const biased = drain(cold);
    const none = new ChunkStreamer(COLS_X, COLS_Z, 8);
    none.update(x, z);
    const unbiased = drain(none);
    const half = biased.length >> 1;
    const forwardShare = (list: number[]): number => list.slice(0, half).filter((col) => ahead(col, x)).length / half;
    expect(forwardShare(biased)).toBeGreaterThan(forwardShare(unbiased) + 0.1);
    // The bias never starves what is close: the column underfoot is still first, and every
    // column is at most a few chunks later than plain distance order would have it.
    expect(biased[0]).toBe(unbiased[0]);
    let worst = 0, seen = 0;
    for (const col of biased) {
      seen = Math.max(seen, distance(col, x, z));
      worst = Math.max(worst, seen - distance(col, x, z));
    }
    expect(worst).toBeLessThanOrEqual(8 * COLUMN_SIZE * 0.5 + COLUMN_SIZE);
  });

  it('never holds more than about pi r^2 columns, and leaves no hole behind, on a long flight', () => {
    const s = new ChunkStreamer(COLS_X, COLS_Z);
    const disc = Math.PI * (UNLOAD_RADIUS + 1) ** 2;
    expect(s.maxLoaded).toBeLessThanOrEqual(Math.ceil(disc));
    expect(s.maxLoaded).toBeLessThan(COLS_X * COLS_Z);
    const step = 41.8 / 60;
    let x = 20, z = 20, peak = 0, left = 0, frames = 0;
    // A lap round the world at flight speed, three columns per frame at most (a budget).
    const legs: [number, number][] = [[SIZE_X - 20, 20], [SIZE_X - 20, SIZE_Z - 20], [20, SIZE_Z - 20], [20, 20]];
    for (const [tx, tz] of legs) {
      for (;;) {
        const dx = tx - x, dz = tz - z, d = Math.hypot(dx, dz);
        if (d < step) break;
        x += (dx / d) * step;
        z += (dz / d) * step;
        left += s.update(x, z, (dx / d) * 41.8, (dz / d) * 41.8).length;
        for (let i = 0; i < 3; i++) if (s.next() < 0) break;
        peak = Math.max(peak, s.loadedCount + s.queuedCount);
        // The budget keeps up: nothing inside the curtain's start is ever unmeshed in flight.
        if (frames++ > 600) expect(s.unloadedWithin(x, z, curtainStart(VIEW_RADIUS))).toBe(0);
      }
    }
    expect(left).toBeGreaterThan(1000);
    expect(peak).toBeLessThanOrEqual(s.maxLoaded);
    expect(peak).toBeLessThanOrEqual(Math.ceil(disc));
    drain(s);
    // Back at the start with the queue drained: everything in range is loaded, nothing beyond
    // the unload radius is, and the set is the one a fresh streamer would hold plus the margin.
    for (let col = 0; col < COLS_X * COLS_Z; col++) {
      const d = distance(col, x, z) / COLUMN_SIZE;
      if (d <= VIEW_RADIUS) expect(s.stateOf(col)).toBe(COLUMN_LOADED);
      if (d > UNLOAD_RADIUS) expect(s.stateOf(col)).toBe(COLUMN_UNLOADED);
    }
    expect(s.loadedColumns.length).toBe(s.loadedCount);
    expect(new Set(s.loadedColumns).size).toBe(s.loadedCount);
  });

  it('follows a radius change: shrinking lets columns go, growing queues the new ring', () => {
    const s = new ChunkStreamer(COLS_X, COLS_Z, 14);
    const x = 400, z = 200;
    s.update(x, z);
    drain(s);
    const wide = s.loadedCount;
    s.setRadius(6);
    const left = s.update(x, z).length;
    expect(left).toBeGreaterThan(0);
    expect(s.loadedCount).toBe(wide - left);
    for (const col of s.loadedColumns) expect(distance(col, x, z)).toBeLessThanOrEqual((6 + UNLOAD_MARGIN) * COLUMN_SIZE);
    s.setRadius(14);
    s.update(x, z);
    drain(s);
    expect(s.loadedCount).toBe(wide);
  });

  it('keeps voxel chunks hot a ring wider than the meshes, and nothing else', () => {
    const s = new ChunkStreamer(COLS_X, COLS_Z);
    const x = 400, z = 200;
    s.update(x, z);
    drain(s);
    let hot = 0;
    for (let cz = 0; cz < COLS_Z; cz++)
      for (let cx = 0; cx < COLS_X; cx++) {
        const d = Math.hypot(centre(cx) - x, centre(cz) - z) / COLUMN_SIZE;
        const keep = s.keepHot(cx, cz);
        if (keep) hot++;
        if (s.isLoaded(cx, cz)) expect(keep).toBe(true);
        if (d <= UNLOAD_RADIUS) expect(keep).toBe(true);
        if (d > UNLOAD_RADIUS + 2) expect(keep).toBe(false);
      }
    expect(hot).toBeLessThanOrEqual(Math.ceil(Math.PI * (UNLOAD_RADIUS + 2) ** 2));
    expect(hot).toBeLessThan(COLS_X * COLS_Z);
  });
});

// ------------------------------------------------------------------------------------------
// The veil: loaded columns wholly behind the opaque part of the fog curtain
// ------------------------------------------------------------------------------------------

/** Horizontal distance from the point to the nearest and to the farthest point of a column. */
function reach(col: number, x: number, z: number): { near: number; far: number } {
  const x0 = colX(col) * COLUMN_SIZE, z0 = colZ(col) * COLUMN_SIZE, x1 = x0 + COLUMN_SIZE, z1 = z0 + COLUMN_SIZE;
  const near = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));
  const far = Math.hypot(Math.max(x - x0, x1 - x), Math.max(z - z0, z1 - z));
  return { near, far };
}

describe('ChunkStreamer: columns behind the curtain', () => {
  it('measures to the nearest point of a column, not to its centre', () => {
    expect(veilDistance(14)).toBe(curtainEnd(14) + VEIL_MARGIN);
    expect(VEIL_MARGIN).toBeGreaterThan(0);
    // Column (2, 3) covers x 32..48, z 48..64.
    expect(columnWithin(2, 3, 40, 56, 0)).toBe(true); // inside it
    expect(columnWithin(2, 3, 20, 56, 12)).toBe(true); // 12 west of its west face
    expect(columnWithin(2, 3, 20, 56, 11.9)).toBe(false);
    expect(columnWithin(2, 3, 51, 68, 5)).toBe(true); // 3-4-5 from its south-east corner
    expect(columnWithin(2, 3, 51, 68, 4.9)).toBe(false);
    expect(columnWithin(2, 3, 40, 100, Infinity)).toBe(true);
  });

  it('veils exactly the loaded columns with no point inside the curtain\'s end', () => {
    for (const radius of [6, 10, 14]) {
      const s = new ChunkStreamer(COLS_X, COLS_Z, radius);
      const x = 401.3, z = 197.6;
      s.update(x, z);
      drain(s);
      let veiled = 0, open = 0;
      for (const col of s.loadedColumns) {
        const { near, far } = reach(col, x, z);
        expect(s.isVeiled(col)).toBe(near > veilDistance(radius));
        if (s.isVeiled(col)) veiled++;
        else open++;
        // Nothing the curtain leaves visible is ever veiled.
        if (near < curtainEnd(radius)) expect(s.isVeiled(col)).toBe(false);
        // The whole of a veiled column is in the opaque part.
        if (s.isVeiled(col)) expect(far).toBeGreaterThan(curtainEnd(radius));
      }
      expect(s.veiledCount).toBe(veiled);
      expect(veiled).toBeGreaterThan(0); // the view radius is a chunk wider than the curtain
      expect(open).toBeGreaterThan(veiled);
      // An unloaded column is never veiled.
      for (let col = 0; col < COLS_X * COLS_Z; col++) if (s.stateOf(col) !== COLUMN_LOADED) expect(s.isVeiled(col)).toBe(false);
    }
  });

  it('reports the columns that go behind the curtain or come out, and only those', () => {
    const s = new ChunkStreamer(COLS_X, COLS_Z, 8);
    let x = 300;
    const z = 200;
    s.update(x, z);
    drain(s);
    expect(s.veilChanges.length).toBe(0); // loading is not a change
    let flips = 0;
    for (let step = 0; step < 40; step++) {
      const before = new Map<number, boolean>();
      for (const col of s.loadedColumns) before.set(col, s.isVeiled(col));
      x += 5;
      const left = new Set(s.update(x, z));
      const changed = [...s.veilChanges];
      expect(new Set(changed).size).toBe(changed.length);
      for (const col of changed) {
        expect(left.has(col)).toBe(false);
        expect(before.has(col)).toBe(true);
        expect(s.isVeiled(col)).toBe(!before.get(col));
      }
      // Every column that stayed loaded and is not listed kept its flag.
      for (const [col, was] of before) {
        if (left.has(col)) expect(s.isVeiled(col)).toBe(false);
        else if (!changed.includes(col)) expect(s.isVeiled(col)).toBe(was);
      }
      flips += changed.length;
      const fresh = drain(s);
      for (const col of fresh) expect(s.isVeiled(col)).toBe(reach(col, x, z).near > veilDistance(8));
      let veiled = 0;
      for (const col of s.loadedColumns) {
        expect(s.isVeiled(col)).toBe(reach(col, x, z).near > veilDistance(8));
        if (s.isVeiled(col)) veiled++;
      }
      expect(s.veiledCount).toBe(veiled);
    }
    expect(flips).toBeGreaterThan(20);
    // Standing still changes nothing.
    s.update(x, z);
    expect(s.veilChanges.length).toBe(0);
  });

  it('follows the radius, switches off for a probe, and forgets on clear', () => {
    const s = new ChunkStreamer(COLS_X, COLS_Z, 14);
    const x = 400, z = 200;
    s.update(x, z);
    drain(s);
    const veiled = s.loadedColumns.filter((col) => s.isVeiled(col));
    expect(veiled.length).toBe(s.veiledCount);
    expect(veiled.length).toBeGreaterThan(0);
    s.setVeil(false);
    s.update(x, z);
    expect(s.veiledCount).toBe(0);
    expect([...s.veilChanges].sort((a, b) => a - b)).toEqual([...veiled].sort((a, b) => a - b));
    s.setVeil(true);
    s.update(x, z);
    expect(s.veiledCount).toBe(veiled.length);
    // A smaller radius pulls the curtain in: columns that were in the open are behind it now.
    s.setRadius(10);
    s.update(x, z);
    for (const col of s.loadedColumns) expect(s.isVeiled(col)).toBe(reach(col, x, z).near > veilDistance(10));
    expect(s.veiledCount).toBeGreaterThan(0);
    s.clear();
    expect(s.veiledCount).toBe(0);
    for (const col of veiled) expect(s.isVeiled(col)).toBe(false);
  });
});

// ------------------------------------------------------------------------------------------
// Persistence
// ------------------------------------------------------------------------------------------

const GROUND = 20;
const SITE = { x: 120, z: 200 }; // the hall's min corner

interface Side {
  world: VoxelWorld;
  reg: PrefabRegistry;
  field: PropField;
  hall: number;
  far: number;
}

/** A wide synthetic world: flat ground, a stone hall with furniture near the west end, a hut far east. */
function buildSide(): Side {
  const world = new VoxelWorld(SIZE_X, 64, SIZE_Z);
  world.fillRaw(0, 0, 0, SIZE_X - 1, GROUND - 1, SIZE_Z - 1, BlockId.Stone);
  world.fillRaw(0, GROUND, 0, SIZE_X - 1, GROUND, SIZE_Z - 1, BlockId.Grass);
  const reg = new PrefabRegistry(world);
  const raise = (x0: number, z0: number, w: number, d: number, h: number, name: string): number => {
    const y0 = GROUND + 1;
    world.fillRaw(x0, y0, z0, x0 + w - 1, y0 + h - 1, z0 + d - 1, BlockId.Brick);
    world.fillRaw(x0 + 1, y0, z0 + 1, x0 + w - 2, y0 + h - 2, z0 + d - 2, BlockId.Air);
    world.fillRaw(x0 + 2, y0 + 1, z0, x0 + 2, y0 + 1, z0, BlockId.Lantern);
    return reg.register(name, { x: x0, y: y0, z: z0 }, { x: x0 + w - 1, y: y0 + h - 1, z: z0 + d - 1 }).id;
  };
  const hall = raise(SITE.x, SITE.z, 14, 12, 7, 'Test Hall');
  const far = raise(SIZE_X - 60, 100, 8, 8, 5, 'Far Hut');
  world.seal();
  const field = new PropField(world, [
    { propId: 'tavern_banquet_table', x: SITE.x + 5, y: GROUND + 1, z: SITE.z + 5, prefabId: hall, tag: 'hall' },
    { propId: 'tavern_banquet_table', x: SITE.x + 9, y: GROUND + 1, z: SITE.z + 8, prefabId: hall, tag: 'hall' },
    { propId: 'tavern_banquet_table', x: SIZE_X - 57, y: GROUND + 1, z: 103, prefabId: far, tag: 'hut' },
  ]);
  return { world, reg, field, hall, far };
}

interface State {
  hash: number;
  missing: number[][];
  prefabs: unknown;
  total: number;
  props: boolean[];
  shattered: number;
  barrier: number[];
}

function stateOf(s: Side): State {
  return {
    hash: s.world.hash(),
    missing: (s.reg as unknown as { missing: Set<number>[] }).missing.map((set) => [...set]),
    prefabs: JSON.parse(JSON.stringify(s.reg.prefabs)),
    total: s.reg.totalMissing(),
    props: s.field.props.map((p) => p.shattered),
    shattered: s.field.shatteredCount(),
    barrier: s.field.props.flatMap((p) => p.cells.map((c) => s.world.getBlock(c.x, c.y, c.z))),
  };
}

/** The meshes of the columns the hall stands in (what a renderer would rebuild on the way back). */
function hallMeshes(world: VoxelWorld): unknown[] {
  const out: unknown[] = [];
  const c0x = Math.floor((SITE.x - 4) / CHUNK_SIZE), c1x = Math.floor((SITE.x + 18) / CHUNK_SIZE);
  const c0z = Math.floor((SITE.z - 4) / CHUNK_SIZE), c1z = Math.floor((SITE.z + 16) / CHUNK_SIZE);
  for (let cz = c0z; cz <= c1z; cz++)
    for (let cx = c0x; cx <= c1x; cx++)
      for (let cy = 0; cy < world.chunksY; cy++) {
        const m = meshChunk(world, cx, cy, cz);
        out.push([m.opaque.quadCount, Array.from(m.opaque.positions.subarray(0, m.opaque.quadCount * 12)), m.water.quadCount]);
      }
  return out;
}

/** How the chunks the hall stands in are stored right now (0 uniform, 1 dense array, 2 frozen run-length). */
function hallStorage(world: VoxelWorld): number[] {
  const state = (world as unknown as { state: Uint8Array }).state;
  const out: number[] = [];
  for (let cz = Math.floor(SITE.z / CHUNK_SIZE); cz <= Math.floor((SITE.z + 11) / CHUNK_SIZE); cz++)
    for (let cx = Math.floor(SITE.x / CHUNK_SIZE); cx <= Math.floor((SITE.x + 13) / CHUNK_SIZE); cx++) out.push(state[world.chunkKey(cx, 1, cz)]);
  return out;
}

/** Crater, partial hammer repair, one table in pieces: the damage the walk has to preserve. */
function wreck(s: Side): void {
  const at = { x: SITE.x + 1, y: GROUND + 3, z: SITE.z + 6 };
  expect(s.world.carveSphere(at.x, at.y, at.z, 4.5).length).toBeGreaterThan(40);
  expect(s.field.shatterInSphere({ x: SITE.x + 5.5, y: GROUND + 1.5, z: SITE.z + 5.5 }, 2.5).shattered.length).toBeGreaterThan(0);
  expect(s.reg.repairNear(at.x, at.y, at.z, 6, 12)).toHaveLength(12); // a few hammer swings
}

/** What happens after coming back: the rest of the repair, a second blast, a reset of the far hut. */
function carryOn(s: Side): void {
  expect(s.reg.repairNear(SITE.x + 1, GROUND + 3, SITE.z + 6, 6, 12)).toHaveLength(12);
  s.world.carveSphere(SITE.x + 12, GROUND + 5, SITE.z + 10, 3.2);
  s.field.restoreNear(SITE.x + 5.5, GROUND + 1.5, SITE.z + 5.5, 4, 1);
  s.field.shatter(1);
  s.world.carveSphere(SIZE_X - 56, GROUND + 3, 104, 3);
  s.reg.repairPrefab(s.far, 9);
}

describe('Persistence across mesh streaming on a 768 x 64 x 384 world', () => {
  it('a crater, a hammer repair, a shattered prop and the prefab survive being unloaded and frozen', () => {
    const a = buildSide(), control = buildSide();
    expect(stateOf(a)).toEqual(stateOf(control));
    wreck(a);
    wreck(control);
    const wrecked = stateOf(a);
    expect(wrecked).toEqual(stateOf(control));
    expect(wrecked.total).toBeGreaterThan(20);
    expect(wrecked.shattered).toBeGreaterThan(0);
    expect(a.reg.prefabs[a.hall].missingVoxels).toBe(wrecked.total);
    const meshes = hallMeshes(a.world);

    // ---- the player stands at the hall: its columns are meshed and kept hot.
    const streamer = new ChunkStreamer(a.world.chunksX, a.world.chunksZ);
    const keepHot = (cx: number, cz: number): boolean => streamer.keepHot(cx, cz);
    const siteCx = Math.floor(SITE.x / COLUMN_SIZE), siteCz = Math.floor(SITE.z / COLUMN_SIZE);
    const siteCol = siteCx + siteCz * a.world.chunksX;
    let x = SITE.x + 7, z = SITE.z + 6;
    streamer.update(x, z);
    drain(streamer);
    expect(streamer.stateOf(siteCol)).toBe(COLUMN_LOADED);
    a.world.freezeAfterSweeps = 30;
    a.world.collapseAfterSweeps = 10;
    for (let n = 0; n < 400; n++) a.world.sweep(keepHot, 4);
    const atHome = a.world.stats();
    expect(atHome.frozen).toBeGreaterThan(0); // the far end of the world is already frozen
    expect(hallStorage(a.world).every((st) => st === 1)).toBe(true); // the hall is hot: plain arrays
    expect(stateOf(a)).toEqual(wrecked);

    // ---- walk east until the hall is far outside the unload radius, sweeping every frame.
    let unloads = 0;
    const walk = (tx: number, tz: number, speed: number): void => {
      for (;;) {
        const dx = tx - x, dz = tz - z, d = Math.hypot(dx, dz), step = speed / 60;
        if (d < step) break;
        x += (dx / d) * step;
        z += (dz / d) * step;
        unloads += streamer.update(x, z, (dx / d) * speed, (dz / d) * speed).length;
        for (let i = 0; i < 3; i++) if (streamer.next() < 0) break;
        a.world.sweep(keepHot, 1);
      }
    };
    walk(SIZE_X - 40, 110, 41.8);
    drain(streamer);
    expect(unloads).toBeGreaterThan(300);
    expect(streamer.stateOf(siteCol)).toBe(COLUMN_UNLOADED);
    expect(keepHot(siteCx, siteCz)).toBe(false);
    for (let n = 0; n < 600; n++) a.world.sweep(keepHot, 4);

    // Everything that is still a raw array is in the hot ring round the player; the hall is not.
    const away = a.world.stats();
    let hotColumns = 0;
    for (let cz = 0; cz < a.world.chunksZ; cz++) for (let cx = 0; cx < a.world.chunksX; cx++) if (keepHot(cx, cz)) hotColumns++;
    expect(away.dense).toBeLessThanOrEqual(hotColumns * a.world.chunksY);
    expect(hallStorage(a.world).every((st) => st === 2)).toBe(true); // the crater itself is run-length coded now
    expect(away.uniform + away.dense + away.frozen).toBe(away.chunks);

    // Frozen and unmeshed, the place is still exactly what it was (hash reads without thawing).
    expect(a.world.hash()).toBe(wrecked.hash);
    expect(a.world.stats().dense).toBe(away.dense);
    expect(stateOf(a)).toEqual(wrecked);

    // ---- come back.
    walk(SITE.x + 7, SITE.z + 6, 41.8);
    drain(streamer);
    expect(streamer.stateOf(siteCol)).toBe(COLUMN_LOADED);
    expect(hallStorage(a.world).every((st) => st === 2)).toBe(true); // meshing state alone thaws nothing
    expect(streamer.unloadedWithin(x, z, curtainEnd(VIEW_RADIUS))).toBe(0);
    expect(stateOf(a)).toEqual(wrecked);
    expect(stateOf(a)).toEqual(stateOf(control));
    // The meshes a renderer rebuilds from the data are the ones it threw away.
    expect(hallMeshes(a.world)).toEqual(meshes);

    // ---- and the world carries on identically to one that was never streamed.
    carryOn(a);
    carryOn(control);
    for (let n = 0; n < 200; n++) a.world.sweep(keepHot, 4);
    const end = stateOf(a);
    expect(end).toEqual(stateOf(control));
    expect(end.hash).not.toBe(wrecked.hash);
    expect(hallMeshes(a.world)).toEqual(hallMeshes(control.world));

    // A full repair brings both back to the sealed world.
    a.reg.repairAll();
    control.reg.repairAll();
    a.field.reset();
    control.field.reset();
    expect(a.reg.totalMissing()).toBe(0);
    expect(stateOf(a)).toEqual(stateOf(control));
    for (const p of a.reg.prefabs) expect(a.reg.integrity(p.id)).toBe(1);
  }, SLOW);

  it('crack instances stay inside the cap on a long walk and come back to the same picks', { timeout: 20_000 }, () => {
    const s = buildSide();
    const durability = new Durability(s.world);
    // More cracked blocks at the hall than the overlay can draw: its walls, and the ground around it.
    for (let z = SITE.z - 30; z < SITE.z + 50; z++)
      for (let x = SITE.x - 30; x < SITE.x + 50; x++) durability.damage(x, GROUND, z, 2 + ((x * 7 + z * 13) % 4)); // hairlines
    for (let y = GROUND + 1; y <= GROUND + 7; y++)
      for (let x = SITE.x; x < SITE.x + 14; x++) {
        durability.damage(x, y, SITE.z, 100);
        durability.damage(x, y, SITE.z + 11, 60);
      }
    // And a little wear at the far hut, 20 chunks and more to the east.
    for (let x = SIZE_X - 60; x < SIZE_X - 52; x++) durability.damage(x, GROUND + 3, 100, 60);
    const total = durability.size;
    expect(total).toBeGreaterThan(MAX_CRACK_INSTANCES + 2000);

    const streamer = new ChunkStreamer(s.world.chunksX, s.world.chunksZ);
    const loaded = (cx: number, cz: number): boolean => streamer.isLoaded(cx, cz);
    const keepHot = (cx: number, cz: number): boolean => streamer.keepHot(cx, cz);
    s.world.freezeAfterSweeps = 30;
    s.world.collapseAfterSweeps = 10;
    const picks = createCrackPicks();
    const home = { x: SITE.x + 7, y: GROUND + 2.6, z: SITE.z + 6 };
    const view = { ...home };
    streamer.update(view.x, view.z);
    drain(streamer);
    const snapshot = (): { count: number; cells: number[]; info: number[] } => {
      const count = pickCracks(s.world, durability, loaded, view, picks);
      return { count, cells: Array.from(picks.cells.subarray(0, count * 3)), info: Array.from(picks.info.subarray(0, count * 2)) };
    };
    const before = snapshot();
    expect(before.count).toBe(MAX_CRACK_INSTANCES); // the cap bites at home
    // The stage-3 wall outranks the acres of hairline ground: every exposed cell of it is drawn.
    let stage3 = 0;
    for (let i = 0; i < before.count; i++) if (before.info[i * 2] === 3) stage3++;
    let wall3 = 0;
    for (let y = GROUND + 1; y <= GROUND + 7; y++) for (let x = SITE.x; x < SITE.x + 14; x++) if (durability.stage(x, y, SITE.z) === 3) wall3++;
    expect(wall3).toBeGreaterThan(90);
    expect(stage3).toBe(wall3);

    let peak = 0, least = Infinity, frames = 0;
    const walk = (tx: number, tz: number, speed: number): void => {
      for (;;) {
        const dx = tx - view.x, dz = tz - view.z, d = Math.hypot(dx, dz), step = speed / 60;
        if (d < step) break;
        view.x += (dx / d) * step;
        view.z += (dz / d) * step;
        streamer.update(view.x, view.z, (dx / d) * speed, (dz / d) * speed);
        for (let i = 0; i < 3; i++) if (streamer.next() < 0) break;
        s.world.sweep(keepHot, 1);
        // The overlay re-picks at most every 100 ms: every sixth frame here.
        if (++frames % 6 === 0) {
          const n = pickCracks(s.world, durability, loaded, view, picks);
          peak = Math.max(peak, n);
          least = Math.min(least, n);
        }
      }
    };
    // 20 chunks east and on to the hut: the hall's columns are unloaded, its cracks are not drawn.
    walk(home.x + 20 * COLUMN_SIZE, home.z, 41.8);
    walk(SIZE_X - 56, 96, 41.8);
    drain(streamer);
    for (let n = 0; n < 300; n++) s.world.sweep(keepHot, 4);
    expect(streamer.isLoaded(Math.floor(SITE.x / COLUMN_SIZE), Math.floor(SITE.z / COLUMN_SIZE))).toBe(false);
    expect(peak).toBeLessThanOrEqual(MAX_CRACK_INSTANCES);
    expect(least).toBe(0); // the empty road between the two
    expect(snapshot().count).toBe(8); // only the hut's wear is in view out here
    expect(durability.size).toBe(total); // and not one entry was dropped on the way

    // Back home: the same instances, in the same order, with the same stages and variants.
    walk(home.x, home.z, 41.8);
    view.x = home.x;
    view.z = home.z;
    streamer.update(view.x, view.z);
    drain(streamer);
    expect(snapshot()).toEqual(before);
    expect(peak).toBeLessThanOrEqual(MAX_CRACK_INSTANCES);
    expect(durability.size).toBe(total);
  });

  it('the registry announces every change of a prefab\'s missing count, and only those', () => {
    const s = buildSide();
    const seen: [number, number][] = [];
    const off = s.reg.onMissingChanged((p) => seen.push([p.id, p.missingVoxels]));
    s.world.carveSphere(SITE.x + 1, GROUND + 3, SITE.z + 6, 3);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every(([id]) => id === s.hall)).toBe(true);
    expect(seen[seen.length - 1][1]).toBe(s.reg.prefabs[s.hall].missingVoxels);
    expect(s.reg.totalMissing()).toBe(s.reg.prefabs[s.hall].missingVoxels);
    expect(s.reg.nearestDamaged(SITE.x, GROUND + 2, SITE.z, 50)?.id).toBe(s.hall);
    expect(s.reg.nearestDamaged(SIZE_X - 56, GROUND + 2, 104, 50)).toBeNull();
    const n = seen.length;
    s.world.setBlock(300, GROUND, 300, BlockId.Air); // unowned ground: no prefab changed
    expect(seen.length).toBe(n);
    s.reg.repairAll();
    expect(seen[seen.length - 1]).toEqual([s.hall, 0]);
    expect(s.reg.totalMissing()).toBe(0);
    expect(s.reg.nearestDamaged(SITE.x, GROUND + 2, SITE.z, 50)).toBeNull();
    off();
    const m = seen.length;
    s.world.carveSphere(SITE.x + 1, GROUND + 3, SITE.z + 6, 3);
    expect(seen.length).toBe(m);
  });
});

// ------------------------------------------------------------------------------------------
// The lantern light window and the per-column halos
// ------------------------------------------------------------------------------------------

describe('Lantern light on a world wider than its window', () => {
  /** Lanterns every 24 voxels along a street from one end of the world to the other, and a cluster in the east. */
  function lanternWorld(): { world: VoxelWorld; posts: [number, number, number][] } {
    const world = new VoxelWorld(SIZE_X, 64, SIZE_Z);
    world.fillRaw(0, 0, 0, SIZE_X - 1, GROUND, SIZE_Z - 1, BlockId.Stone);
    const posts: [number, number, number][] = [];
    for (let x = 12; x < SIZE_X; x += 24) posts.push([x, GROUND + 3, 190]);
    for (let i = 0; i < 9; i++) posts.push([600 + (i % 3) * 5, GROUND + 2 + (i % 2), 60 + Math.floor(i / 3) * 5]);
    for (const [x, y, z] of posts) world.setBlockRaw(x, y, z, i3(x) ? BlockId.SpiritLantern : BlockId.Lantern);
    world.seal();
    return { world, posts };
  }
  const i3 = (x: number): boolean => x % 3 === 0;
  const bytes = (glow: LanternGlow): Uint8Array => glow.field.texture.image.data as Uint8Array;
  const settle = (glow: LanternGlow, focus: THREE.Vector3, frames = 400): void => {
    for (let i = 0; i < frames; i++) glow.update(1 / 60, i / 60, 1, focus);
  };

  it('keeps a fixed-size window, follows the view, and bakes exactly what a fresh bake would', () => {
    const { world, posts } = lanternWorld();
    const uniforms = createLightVolumeUniforms();
    const home = new THREE.Vector3(100, GROUND + 2, 190);
    const glow = new LanternGlow(world, { uniforms, center: home });
    expect(glow.count).toBe(posts.length);
    // The window is 320 x 64 x 320 however wide the world is.
    expect([glow.field.sizeX, glow.field.sizeY, glow.field.sizeZ]).toEqual([LIGHT_WINDOW[0], 64, LIGHT_WINDOW[2]]);
    expect(LIGHT_WINDOW[0]).toBeLessThan(SIZE_X);
    const lit = (x: number, y: number, z: number): number => glow.field.sample(x, y, z).reduce((a, b) => a + b, 0);
    settle(glow, home, 5);
    expect(glow.rebakes).toBe(0);
    expect(lit(108.5, GROUND + 2.5, 190.5)).toBeGreaterThan(0.05); // the lantern down the street
    expect(lit(612.5, GROUND + 2.5, 190.5)).toBe(0); // far outside the window

    // A short stroll does not move the window (it re-bakes once the view is 48 voxels off-centre).
    const ox = glow.field.originX;
    settle(glow, new THREE.Vector3(130, GROUND + 2, 190), 30);
    expect(glow.rebakes).toBe(0);
    expect(glow.field.originX).toBe(ox);

    // Fly east. The window follows in steps, and never lags the view by more than a bake.
    const pos = home.clone();
    let swaps = 0, maxBlendJump = 0, lastBlend = uniforms.uLightVolBlend.value, inside = Infinity;
    for (let i = 0; pos.x < 606; i++) {
      pos.x += 41.8 / 60;
      const before = glow.rebakes;
      glow.update(1 / 60, i / 60, 1, pos);
      if (glow.rebakes > before) {
        swaps++;
        // The new window starts fully transparent over the old one: no pop.
        expect(uniforms.uLightVolBlend.value).toBeLessThan(0.05);
        // (Compared as a boolean: a failed `toBe` would print two 3 MB textures.)
        expect(uniforms.uLightVolPrev.value !== uniforms.uLightVol.value).toBe(true);
      } else maxBlendJump = Math.max(maxBlendJump, uniforms.uLightVolBlend.value - lastBlend);
      lastBlend = uniforms.uLightVolBlend.value;
      // The view is always well inside the window the shaders read.
      const f = glow.field;
      inside = Math.min(inside, pos.x - f.originX, f.originX + f.sizeX - pos.x);
    }
    expect(inside).toBeGreaterThan(40);
    expect(swaps).toBeGreaterThanOrEqual(4);
    expect(maxBlendJump).toBeLessThan(0.05); // the cross-fade is a ramp, a frame at a time
    settle(glow, pos);
    expect(uniforms.uLightVolBlend.value).toBe(1);
    expect(uniforms.uLightVolOrigin.value.x).toBe(glow.field.originX);
    expect(uniforms.uLightVolOrigin.value.z).toBe(glow.field.originZ);
    expect(lit(612.5, GROUND + 2.5, 190.5)).toBeGreaterThan(0.05);
    expect(lit(602.5, GROUND + 2.5, 62.5)).toBeGreaterThan(0.05); // the eastern cluster is in the window now

    // Bit for bit what a glow started here would have baked (to rounding of the summation order).
    // (The followed window trails the ideal one by less than the 48-voxel re-bake distance.)
    const mid = new THREE.Vector3(glow.field.originX + glow.field.sizeX / 2, pos.y, glow.field.originZ + glow.field.sizeZ / 2);
    expect(Math.hypot(mid.x - pos.x, mid.z - pos.z)).toBeLessThan(48 + 16);
    const fresh = new LanternGlow(world, { center: mid });
    settle(fresh, mid, 5);
    expect([fresh.field.originX, fresh.field.originY, fresh.field.originZ]).toEqual([glow.field.originX, glow.field.originY, glow.field.originZ]);
    const a = bytes(glow), b = bytes(fresh);
    expect(a.length).toBe(b.length);
    let worst = 0, litBytes = 0;
    for (let i = 0; i < a.length; i++) {
      worst = Math.max(worst, Math.abs(a[i] - b[i]));
      if (a[i] > 0) litBytes++;
    }
    expect(worst).toBeLessThanOrEqual(1);
    expect(litBytes).toBeGreaterThan(1000);
    glow.dispose();
    fresh.dispose();
  }, SLOW);

  it('applies an edit made while a window is being baked, on either side of the bake cursor', () => {
    const { world, posts } = lanternWorld();
    const pos = new THREE.Vector3(100, GROUND + 2, 190);
    const glow = new LanternGlow(world, { center: pos });
    settle(glow, pos, 5);
    // Jump 200 voxels east and let the bake run for a single frame: it is under way, not done.
    pos.x = 300;
    glow.update(1 / 60, 0, 1, pos);
    expect(glow.rebakes).toBe(0);
    // Break one lantern near each end of the new window and hang a new one, mid-bake.
    const inNew = posts.filter(([x, , z]) => z === 190 && x > 150 && x < 450);
    const first = inNew[0], last = inNew[inNew.length - 1];
    world.setBlock(first[0], first[1], first[2], BlockId.Air);
    world.setBlock(last[0], last[1], last[2], BlockId.Air);
    world.setBlock(301, GROUND + 4, 200, BlockId.Lantern);
    settle(glow, pos);
    expect(glow.rebakes).toBe(1);
    expect(glow.count).toBe(posts.length - 1);
    const fresh = new LanternGlow(world, { center: pos });
    settle(fresh, pos, 5);
    const a = bytes(glow), b = bytes(fresh);
    let worst = 0;
    for (let i = 0; i < a.length; i++) worst = Math.max(worst, Math.abs(a[i] - b[i]));
    expect(worst).toBeLessThanOrEqual(1);
    expect(glow.field.sample(first[0] + 0.5, first[1] + 0.5, first[2] + 0.5).reduce((x, y) => x + y, 0)).toBeLessThan(0.02);
    expect(glow.field.sample(301.5, GROUND + 4.5, 200.5).reduce((x, y) => x + y, 0)).toBeGreaterThan(0.05);
    glow.dispose();
    fresh.dispose();
  }, SLOW);

  it('draws halos for loaded columns only, and for every lantern when nothing streams', () => {
    const { world, posts } = lanternWorld();
    const pos = new THREE.Vector3(100, GROUND + 2, 190);
    const all = new LanternGlow(world, { center: pos });
    settle(all, pos, 2);
    expect(all.haloCount).toBe(posts.length);
    all.dispose();

    const glow = new LanternGlow(world, { center: pos, streamed: true });
    settle(glow, pos, 2);
    expect(glow.count).toBe(posts.length); // every lantern is indexed (and lights the window)...
    expect(glow.haloCount).toBe(0); // ...but no column is loaded yet
    const streamer = new ChunkStreamer(world.chunksX, world.chunksZ, 6);
    const sync = (): void => {
      for (const col of streamer.update(pos.x, pos.z)) glow.setColumnLoaded(col, false);
      for (const col of drain(streamer)) glow.setColumnLoaded(col, true);
      settle(glow, pos, 2);
    };
    const expected = (): number => posts.filter(([x, , z]) => streamer.isLoaded(x >> 4, z >> 4)).length;
    sync();
    expect(glow.haloCount).toBe(expected());
    expect(glow.haloCount).toBeGreaterThan(3);
    expect(glow.haloCount).toBeLessThan(posts.length);
    // A lantern hung or broken in a loaded column shows at once; one in an unloaded column does not.
    const n = glow.haloCount;
    world.setBlock(101, GROUND + 5, 191, BlockId.Lantern);
    world.setBlock(700, GROUND + 5, 191, BlockId.Lantern);
    settle(glow, pos, 2);
    expect(glow.haloCount).toBe(n + 1);
    expect(glow.count).toBe(posts.length + 2);
    world.setBlock(101, GROUND + 5, 191, BlockId.Air);
    world.setBlock(700, GROUND + 5, 191, BlockId.Air);
    for (pos.x = 100; pos.x < 620; pos.x += 16) {
      sync();
      expect(glow.haloCount).toBe(expected());
      expect(glow.halosDropped).toBe(0);
    }
    expect(glow.haloCount).toBeGreaterThanOrEqual(9); // the eastern cluster
    glow.dispose();
  }, SLOW);

  it('draws no halo for a column behind the curtain: the veil drives the same switch', () => {
    const { world, posts } = lanternWorld();
    const pos = new THREE.Vector3(100, GROUND + 2, 190);
    const glow = new LanternGlow(world, { center: pos, streamed: true });
    const streamer = new ChunkStreamer(world.chunksX, world.chunksZ, 6);
    // What the ChunkRenderer reports: a column shows its halos while it is loaded and not veiled.
    const sync = (): void => {
      for (const col of streamer.update(pos.x, pos.z)) glow.setColumnLoaded(col, false);
      for (const col of streamer.veilChanges) glow.setColumnVeiled(col, streamer.isVeiled(col));
      for (const col of drain(streamer)) {
        if (streamer.isVeiled(col)) glow.setColumnVeiled(col, true);
        glow.setColumnLoaded(col, true);
      }
      settle(glow, pos, 2);
    };
    const column = (x: number, z: number): number => (x >> 4) + (z >> 4) * world.chunksX;
    const shown = (): number => posts.filter(([x, , z]) => streamer.isLoaded(x >> 4, z >> 4) && !streamer.isVeiled(column(x, z))).length;
    let hidden = 0;
    for (pos.x = 100; pos.x < 620; pos.x += 8) {
      sync();
      expect(glow.haloCount).toBe(shown());
      // A halo the veil took away stood wholly in the opaque fog: it had no alpha left.
      for (const [x, , z] of posts) {
        if (!streamer.isVeiled(column(x, z))) continue;
        hidden++;
        expect(Math.hypot(x + 0.5 - pos.x, z + 0.5 - pos.z)).toBeGreaterThan(curtainEnd(6));
      }
    }
    expect(hidden).toBeGreaterThan(0);
    // A lantern hung behind the curtain stays dark until its column comes out; one broken there is forgotten.
    const far = posts.find(([x, , z]) => streamer.isVeiled(column(x, z)))!;
    const n = glow.haloCount;
    world.setBlock(far[0], far[1] + 2, far[2], BlockId.Lantern);
    settle(glow, pos, 2);
    expect(glow.haloCount).toBe(n);
    glow.setColumnVeiled(column(far[0], far[2]), false);
    settle(glow, pos, 2);
    expect(glow.haloCount).toBe(n + 2);
    glow.setColumnVeiled(column(far[0], far[2]), true);
    world.setBlock(far[0], far[1] + 2, far[2], BlockId.Air);
    settle(glow, pos, 2);
    expect(glow.haloCount).toBe(n);
    // Losing its mesh lifts the veil: loaded again, the column shows its halos until it is reported veiled.
    glow.setColumnLoaded(column(far[0], far[2]), false);
    glow.setColumnLoaded(column(far[0], far[2]), true);
    settle(glow, pos, 2);
    expect(glow.haloCount).toBe(n + 1);
    glow.dispose();
  }, SLOW);
});
