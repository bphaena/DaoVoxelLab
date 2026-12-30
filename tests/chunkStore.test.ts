/**
 * The chunk-backed VoxelWorld against a flat-array oracle.
 *
 * `FlatVoxelWorld` is the previous implementation, kept verbatim: one Uint8Array and the
 * simplest possible code. Both worlds get the same seeded stream of edits and queries and
 * must give the same answers, while the sweeper keeps changing how the chunked one stores
 * its chunks (dense, frozen, uniform) underneath.
 */
import { describe, expect, it } from 'vitest';
import { BlockId } from '../src/voxel/blocks';
import { CHUNK_VOLUME, decodeChunk, encodeChunk, encodedVoxel, uniformValue } from '../src/voxel/ChunkCodec';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { generateRegion } from '../src/voxel/RegionGenerator';
import { VoxelWorld, type ChunkView } from '../src/voxel/VoxelWorld';
import { FlatVoxelWorld } from './helpers/flatWorld';
import { lcg } from './helpers/npcWorld';
import { hashBox, hashBytes, hashWorld } from './helpers/worldHash';

const SX = 48, SY = 32, SZ = 48;
const PALETTE: BlockId[] = [
  BlockId.Air, BlockId.Air, BlockId.Air, BlockId.Stone, BlockId.Stone, BlockId.Dirt, BlockId.Grass, BlockId.Water,
  BlockId.Lantern, BlockId.Barrier, BlockId.Bedrock, BlockId.WheatRipe, BlockId.PineLeaves,
];

type Log = [number, number, number, number, number][];

function pair(): { w: VoxelWorld; o: FlatVoxelWorld; wLog: Log; oLog: Log } {
  const w = new VoxelWorld(SX, SY, SZ), o = new FlatVoxelWorld(SX, SY, SZ);
  const wLog: Log = [], oLog: Log = [];
  w.onChange((x, y, z, a, b) => wLog.push([x, y, z, a, b]));
  o.onChange((x, y, z, a, b) => oLog.push([x, y, z, a, b]));
  return { w, o, wLog, oLog };
}

const sorted = (a: number[]): number[] => a.slice().sort((p, q) => p - q);

/** Voxel-for-voxel equality through the bulk readers, which never thaw or promote a chunk. */
function expectSame(w: VoxelWorld, o: FlatVoxelWorld): void {
  const snap = w.snapshot();
  expect(snap.length).toBe(o.data.length);
  let diff = -1;
  for (let i = 0; i < snap.length; i++) if (snap[i] !== o.data[i]) { diff = i; break; }
  expect(diff).toBe(-1);
  expect(w.hash()).toBe(hashBytes(o.data));
}

describe('ChunkCodec', () => {
  const roundTrip = (src: Uint8Array): Uint8Array => {
    const bytes = encodeChunk(src);
    expect(bytes.length).toBeLessThanOrEqual(CHUNK_VOLUME + 1);
    const out = new Uint8Array(CHUNK_VOLUME).fill(99);
    decodeChunk(bytes, out);
    expect(hashBytes(out)).toBe(hashBytes(src));
    for (let i = 0; i < CHUNK_VOLUME; i++) if (out[i] !== src[i]) throw new Error(`voxel ${i} differs`);
    // Random access into the encoded form agrees too.
    for (let i = 0; i < CHUNK_VOLUME; i += 37) expect(encodedVoxel(bytes, i)).toBe(src[i]);
    expect(encodedVoxel(bytes, 0)).toBe(src[0]);
    expect(encodedVoxel(bytes, CHUNK_VOLUME - 1)).toBe(src[CHUNK_VOLUME - 1]);
    return bytes;
  };

  it('round-trips uniform chunks in a handful of bytes', () => {
    for (const id of [0, 1, 4, 255]) {
      const bytes = roundTrip(new Uint8Array(CHUNK_VOLUME).fill(id));
      expect(bytes.length).toBe(1 + 2 * Math.ceil(CHUNK_VOLUME / 255));
      expect(uniformValue(new Uint8Array(CHUNK_VOLUME).fill(id))).toBe(id);
    }
  });

  it('round-trips layered terrain compactly', () => {
    const src = new Uint8Array(CHUNK_VOLUME);
    src.fill(BlockId.Stone, 0, 256 * 9);
    src.fill(BlockId.Dirt, 256 * 9, 256 * 11);
    src.fill(BlockId.Grass, 256 * 11, 256 * 12);
    expect(roundTrip(src).length).toBeLessThan(64);
    expect(uniformValue(src)).toBe(-1);
  });

  it('round-trips run lengths around the 255 limit and single odd voxels at either end', () => {
    for (const n of [1, 2, 254, 255, 256, 257, 509, 510, 511, 4095]) {
      const src = new Uint8Array(CHUNK_VOLUME).fill(7);
      src.fill(9, 0, n);
      roundTrip(src);
      const tail = new Uint8Array(CHUNK_VOLUME).fill(7);
      tail.fill(9, CHUNK_VOLUME - n);
      roundTrip(tail);
    }
    const first = new Uint8Array(CHUNK_VOLUME);
    first[0] = 5;
    expect(uniformValue(first)).toBe(-1);
    roundTrip(first);
    const last = new Uint8Array(CHUNK_VOLUME);
    last[CHUNK_VOLUME - 1] = 5;
    expect(uniformValue(last)).toBe(-1);
    roundTrip(last);
  });

  it('falls back to raw bytes when runs would be larger than the voxels (worst case: no two neighbours equal)', () => {
    const alt = new Uint8Array(CHUNK_VOLUME);
    for (let i = 0; i < CHUNK_VOLUME; i++) alt[i] = i & 1 ? 3 : 4;
    expect(roundTrip(alt).length).toBe(CHUNK_VOLUME + 1);
    const rnd = lcg(11);
    const noise = new Uint8Array(CHUNK_VOLUME);
    for (let i = 0; i < CHUNK_VOLUME; i++) noise[i] = Math.floor(rnd() * 41);
    expect(roundTrip(noise).length).toBe(CHUNK_VOLUME + 1);
    // Just under the limit stays run-coded: 2047 runs of 2 and one of 2.
    const twos = new Uint8Array(CHUNK_VOLUME);
    for (let i = 0; i < CHUNK_VOLUME; i++) twos[i] = (i >> 1) & 1 ? 3 : 4;
    expect(roundTrip(twos).length).toBeLessThanOrEqual(CHUNK_VOLUME + 1);
  });

  it('round-trips 300 random chunks of mixed run structure', () => {
    const rnd = lcg(5);
    for (let n = 0; n < 300; n++) {
      const src = new Uint8Array(CHUNK_VOLUME);
      const meanRun = 1 + Math.floor(rnd() * rnd() * 600);
      for (let i = 0; i < CHUNK_VOLUME; ) {
        const len = 1 + Math.floor(rnd() * meanRun * 2), id = Math.floor(rnd() * 256);
        src.fill(id, i, Math.min(CHUNK_VOLUME, i + len));
        i += len;
      }
      roundTrip(src);
    }
  });

  it('refuses malformed input instead of producing a wrong chunk', () => {
    const out = new Uint8Array(CHUNK_VOLUME);
    expect(() => decodeChunk(Uint8Array.from([0, 255, 4]), out)).toThrow(); // too short
    expect(() => decodeChunk(Uint8Array.from([0, 0, 4]), out)).toThrow(); // zero-length run
    expect(() => decodeChunk(Uint8Array.from([7, 1, 1]), out)).toThrow(); // unknown mode
    expect(() => decodeChunk(Uint8Array.from([1, 1, 2, 3]), out)).toThrow(); // short raw
    const good = encodeChunk(new Uint8Array(CHUNK_VOLUME).fill(2));
    const long = new Uint8Array(good.length + 2);
    long.set(good);
    long[good.length] = 1;
    expect(() => decodeChunk(long, out)).toThrow(); // runs past the end
    expect(() => encodeChunk(new Uint8Array(10))).toThrow();
    expect(() => decodeChunk(good, new Uint8Array(10))).toThrow();
  });
});

describe('VoxelWorld vs the flat-array oracle', () => {
  it('agrees on every public method through 50,000 seeded random edits, with the sweeper churning storage', () => {
    const { w, o, wLog, oLog } = pair();
    // Start from half a world of rock so there are uniform chunks of both kinds.
    w.fillRaw(0, 1, 0, SX - 1, 15, SZ - 1, BlockId.Stone);
    o.data.fill(BlockId.Stone, SX * SZ, SX * SZ * 16);
    expectSame(w, o);
    expect(w.stats().uniform).toBe(18 - 9); // 9 air chunks; the rock ones hold the bedrock layer
    // Freeze after 40 sweeps, collapse after 10: storage changes shape all through the run.
    w.freezeAfterSweeps = 40;
    w.collapseAfterSweeps = 10;

    const rnd = lcg(20261230);
    const ri = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1));
    const seen = { frozen: 0, uniform: 0, dense: 0 };
    let edits = 0, hits = 0, carved = 0, step = 0;
    // A million comparisons: plain checks that throw, not a matcher call each.
    const eq = (got: unknown, want: unknown): void => {
      if (got !== want) throw new Error(`step ${step}: got ${String(got)}, the oracle says ${String(want)}`);
    };
    const eqDeep = (got: unknown, want: unknown): void => {
      if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`step ${step}: got ${JSON.stringify(got)}, the oracle says ${JSON.stringify(want)}`);
    };

    for (; edits < 50_000; step++) {
      const r = rnd();
      if (r < 0.62) {
        // ---- single voxel, sometimes outside the world or on the bedrock layer
        const x = ri(-2, SX + 1), y = ri(-2, SY + 1), z = ri(-2, SZ + 1);
        const id = PALETTE[ri(0, PALETTE.length - 1)];
        eq(w.setBlock(x, y, z, id), o.setBlock(x, y, z, id));
        edits++;
      } else if (r < 0.66) {
        // ---- crater
        const cx = ri(-3, SX + 3) + rnd(), cy = ri(-3, SY + 3) + rnd(), cz = ri(-3, SZ + 3) + rnd();
        const radius = 0.5 + rnd() * 4.5;
        const opts = rnd() < 0.3 ? { jitter: rnd(), silent: rnd() < 0.3 } : undefined;
        const a = w.carveSphere(cx, cy, cz, radius, opts), b = o.carveSphere(cx, cy, cz, radius, opts);
        eq(a.length, b.length);
        for (let k = 0; k < a.length; k++) if (a[k].x !== b[k].x || a[k].y !== b[k].y || a[k].z !== b[k].z || a[k].id !== b[k].id) eqDeep(a[k], b[k]);
        carved += a.length;
        edits++;
      } else if (r < 0.664) {
        // ---- a whole chunk (or a slab of one) set to one block: uniform collapse fodder
        const cx = ri(0, 2), cy = ri(0, 1), cz = ri(0, 2);
        const id = rnd() < 0.6 ? BlockId.Air : BlockId.Stone;
        const y0 = cy * 16 + (rnd() < 0.7 ? 0 : ri(0, 15));
        w.fill(cx * 16, y0, cz * 16, cx * 16 + 15, cy * 16 + 15, cz * 16 + 15, id);
        o.fill(cx * 16, y0, cz * 16, cx * 16 + 15, cy * 16 + 15, cz * 16 + 15, id);
        edits++;
      } else if (r < 0.75) {
        // ---- point reads, in and out of bounds
        for (let k = 0; k < 8; k++) {
          const x = ri(-3, SX + 2), y = ri(-3, SY + 2), z = ri(-3, SZ + 2);
          eq(w.getBlock(x, y, z), o.getBlock(x, y, z));
          eq(w.isSolid(x, y, z), o.isSolid(x, y, z));
          eq(w.inBounds(x, y, z), o.inBounds(x, y, z));
          eq(w.getBlockAt(x + rnd(), y + rnd(), z + rnd()), o.getBlockAt(x + 0.5, y + 0.5, z + 0.5));
          if (o.inBounds(x, y, z)) {
            eq(w.index(x, y, z), o.index(x, y, z));
            eq(w.getBlockUnchecked(x, y, z), o.data[o.index(x, y, z)]);
            eq(w.getBlockByIndex(o.index(x, y, z)), o.data[o.index(x, y, z)]);
            if (y >= 1) eq(w.getColumn3(x, y, z), o.getColumn3(x, y, z));
          }
        }
      } else if (r < 0.83) {
        // ---- rays and sight lines
        const ox = ri(-4, SX + 3) + rnd(), oy = ri(-4, SY + 6) + rnd(), oz = ri(-4, SZ + 3) + rnd();
        const dx = rnd() < 0.1 ? 0 : rnd() * 2 - 1, dy = rnd() < 0.1 ? 0 : rnd() * 2 - 1, dz = rnd() < 0.1 ? 0 : rnd() * 2 - 1;
        const dist = rnd() * 70;
        const a = w.raycast(ox, oy, oz, dx, dy, dz, dist), b = o.raycast(ox, oy, oz, dx, dy, dz, dist);
        eqDeep(a, b);
        if (a) hits++;
        const tx = ri(0, SX) + rnd(), ty = ri(0, SY) + rnd(), tz = ri(0, SZ) + rnd();
        eq(w.lineOfSight(ox, oy, oz, tx, ty, tz), o.lineOfSight(ox, oy, oz, tx, ty, tz));
      } else if (r < 0.9) {
        // ---- columns
        for (let k = 0; k < 6; k++) {
          const x = ri(-2, SX + 1) + rnd(), z = ri(-2, SZ + 1) + rnd();
          eq(w.surfaceY(x, z), o.surfaceY(x, z));
        }
      } else {
        // ---- boxes
        const x = ri(-2, SX) + rnd(), y = ri(-2, SY) + rnd(), z = ri(-2, SZ) + rnd();
        const sx = rnd() * 4, sy = rnd() * 4, sz = rnd() * 4;
        eq(w.boxIntersectsSolid(x, y, z, x + sx, y + sy, z + sz), o.boxIntersectsSolid(x, y, z, x + sx, y + sy, z + sz));
      }

      // The sweeper runs like a frame loop would; the middle chunk column stays hot.
      w.sweep((cx, cz) => cx === 1 && cz === 1, 2);

      if (step % 64 === 0) {
        expect(w.revision).toBe(o.revision);
        expect(w.hasDirtyChunks()).toBe(o.hasDirtyChunks());
        expect(sorted(w.consumeDirtyChunks())).toEqual(sorted(o.consumeDirtyChunks()));
        expect(wLog).toEqual(oLog);
        wLog.length = oLog.length = 0;
        const s = w.stats();
        seen.frozen = Math.max(seen.frozen, s.frozen);
        seen.uniform = Math.max(seen.uniform, s.uniform);
        seen.dense = Math.max(seen.dense, s.dense);
        expect(s.uniform + s.dense + s.frozen).toBe(s.chunks);
      }
      if (step % 2500 === 0) expectSame(w, o);
    }
    expectSame(w, o);
    expect(hashWorld(w)).toBe(hashBytes(o.data)); // and once more through getBlock
    expect(w.revision).toBe(o.revision);
    expect(sorted(w.consumeDirtyChunks())).toEqual(sorted(o.consumeDirtyChunks()));
    expect(wLog).toEqual(oLog);
    // The run really did exercise everything.
    expect(hits).toBeGreaterThan(500);
    expect(carved).toBeGreaterThan(5000);
    expect(seen.frozen).toBeGreaterThan(3);
    expect(seen.uniform).toBeGreaterThan(3);
    expect(seen.dense).toBeGreaterThan(3);
  }, 30_000);

  it('keeps the out-of-bounds rules and the bedrock floor', () => {
    const { w } = pair();
    expect(w.getBlock(5, -1, 5)).toBe(BlockId.Bedrock);
    expect(w.getBlock(-5, -1, 999)).toBe(BlockId.Bedrock); // below the world, anywhere
    expect(w.getBlock(-1, 5, 5)).toBe(BlockId.Air);
    expect(w.getBlock(5, 5, SZ)).toBe(BlockId.Air);
    expect(w.getBlock(5, SY, 5)).toBe(BlockId.Air);
    expect(w.getBlock(NaN, 5, 5)).toBe(BlockId.Air);
    for (const [x, z] of [[0, 0], [SX - 1, SZ - 1], [17, 33]]) expect(w.getBlock(x, 0, z)).toBe(BlockId.Bedrock);
    // Nothing overwrites y == 0: not setBlock, not a crater, not the raw writers.
    expect(w.setBlock(5, 0, 5, BlockId.Air)).toBe(false);
    expect(w.setBlockRaw(5, 0, 5, BlockId.Air)).toBe(false);
    w.fillRaw(0, 0, 0, SX - 1, SY - 1, SZ - 1, BlockId.Stone);
    w.fillColumn(5, 5, -4, 3, BlockId.Dirt);
    w.carveSphere(8, 0, 8, 5);
    w.fillRaw(0, -3, 0, SX - 1, 2, SZ - 1, BlockId.Air);
    for (let z = 0; z < SZ; z++) for (let x = 0; x < SX; x++) if (w.getBlock(x, 0, z) !== BlockId.Bedrock) throw new Error(`bedrock lost at ${x},${z}`);
    expect(() => new VoxelWorld(40, 32, 48)).toThrow();
    expect(() => new VoxelWorld(48, 30, 48)).toThrow();
  });
});

describe('VoxelWorld bulk API', () => {
  it('raw writes change voxels without listeners, dirty marks or a revision bump', () => {
    const { w, o, wLog } = pair();
    w.consumeDirtyChunks();
    const rev = w.revision;
    const rnd = lcg(3);
    const ri = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1));
    for (let n = 0; n < 4000; n++) {
      const kind = rnd();
      const id = PALETTE[ri(0, PALETTE.length - 1)];
      if (kind < 0.5) {
        const x = ri(-2, SX + 1), y = ri(-2, SY + 1), z = ri(-2, SZ + 1);
        const changes = o.inBounds(x, y, z) && y > 0 && o.data[o.index(x, y, z)] !== id;
        expect(w.setBlockRaw(x, y, z, id)).toBe(changes);
        if (changes) o.data[o.index(x, y, z)] = id;
      } else if (kind < 0.8) {
        const x = ri(-2, SX + 1), z = ri(-2, SZ + 1), a = ri(-3, SY + 2), b = ri(-3, SY + 2);
        w.fillColumn(x, z, a, b, id);
        if (x >= 0 && z >= 0 && x < SX && z < SZ) for (let y = Math.max(1, Math.min(a, b)); y <= Math.min(SY - 1, Math.max(a, b)); y++) o.data[o.index(x, y, z)] = id;
      } else {
        const x0 = ri(-4, SX + 3), x1 = ri(-4, SX + 3), y0 = ri(-4, SY + 3), y1 = ri(-4, SY + 3), z0 = ri(-4, SZ + 3), z1 = ri(-4, SZ + 3);
        w.fillRaw(x0, y0, z0, x1, y1, z1, id);
        for (let y = Math.max(1, Math.min(y0, y1)); y <= Math.min(SY - 1, Math.max(y0, y1)); y++)
          for (let z = Math.max(0, Math.min(z0, z1)); z <= Math.min(SZ - 1, Math.max(z0, z1)); z++)
            for (let x = Math.max(0, Math.min(x0, x1)); x <= Math.min(SX - 1, Math.max(x0, x1)); x++) o.data[o.index(x, y, z)] = id;
      }
      if (n % 500 === 0) expectSame(w, o);
    }
    expectSame(w, o);
    expect(wLog.length).toBe(0);
    expect(w.hasDirtyChunks()).toBe(false);
    expect(w.revision).toBe(rev);
  });

  it('a raw fill that covers whole chunks stores them as one byte each', () => {
    const w = new VoxelWorld(SX, SY, SZ);
    w.fillRaw(0, 16, 0, SX - 1, SY - 1, SZ - 1, BlockId.Stone);
    const s = w.stats();
    expect(s.uniform).toBe(9);
    expect(s.dense).toBe(9); // the layer that holds bedrock
    expect(s.residentBytes).toBe(9 * CHUNK_VOLUME);
    expect(w.isChunkUniform(1, 1, 1, BlockId.Stone)).toBe(true);
    expect(w.isChunkUniform(1, 1, 1, BlockId.Air)).toBe(false);
    expect(w.isChunkUniform(1, 0, 1, BlockId.Air)).toBe(false);
    expect(w.isChunkUniform(9, 0, 0, BlockId.Air)).toBe(false);
    expect(w.getBlock(20, 20, 20)).toBe(BlockId.Stone);
    // Setting a uniform chunk's voxel to what it already is does not promote it.
    expect(w.setBlock(20, 20, 20, BlockId.Stone)).toBe(false);
    expect(w.stats().uniform).toBe(9);
    expect(w.setBlock(20, 20, 20, BlockId.Dirt)).toBe(true);
    expect(w.stats().uniform).toBe(8);
    expect(w.getBlock(21, 20, 20)).toBe(BlockId.Stone);
  });

  it('forEachChunk visits exactly the chunks a box touches and shows their voxels', () => {
    const { w, o } = pair();
    const rnd = lcg(9);
    for (let n = 0; n < 6000; n++) {
      const x = Math.floor(rnd() * SX), y = 1 + Math.floor(rnd() * (SY - 1)), z = Math.floor(rnd() * SZ);
      const id = PALETTE[Math.floor(rnd() * PALETTE.length)];
      w.setBlock(x, y, z, id);
      o.setBlock(x, y, z, id);
    }
    w.fill(16, 16, 16, 31, 31, 31, BlockId.Air);
    o.fill(16, 16, 16, 31, 31, 31, BlockId.Air);
    w.seal(); // collapses the emptied chunk
    w.freezeAfterSweeps = 0;
    for (let n = 0; n < 40; n++) w.sweep((cx) => cx === 0, 4); // freeze two thirds of the world
    expect(w.stats().frozen).toBeGreaterThan(5);
    const before = w.stats();

    const keys: number[] = [];
    let voxels = 0, uniformSeen = 0;
    const check = (c: ChunkView): void => {
      keys.push(c.key);
      expect(c.key).toBe(w.chunkKey(c.cx, c.cy, c.cz));
      expect([c.x0, c.y0, c.z0]).toEqual([c.cx * 16, c.cy * 16, c.cz * 16]);
      if (c.uniform >= 0) uniformSeen++;
      for (let li = 0; li < CHUNK_VOLUME; li++) {
        const want = o.data[o.index(c.x0 + (li & 15), c.y0 + (li >> 8), c.z0 + ((li >> 4) & 15))];
        if (c.data[li] !== want || (c.uniform >= 0 && c.uniform !== want)) throw new Error(`chunk ${c.key} voxel ${li}`);
        voxels++;
      }
    };
    w.forEachChunk(null, check);
    expect(keys).toEqual(Array.from({ length: w.chunkCount }, (_, i) => i));
    expect(voxels).toBe(SX * SY * SZ);
    expect(uniformSeen).toBeGreaterThan(0);
    // Looking does not thaw or promote anything.
    expect(w.stats()).toEqual(before);

    keys.length = 0;
    w.forEachChunk({ min: { x: 15, y: 3, z: 20 }, max: { x: 16, y: 16, z: 47 } }, (c) => keys.push(c.key));
    expect(sorted(keys)).toEqual(sorted([0, 1].flatMap((cx) => [0, 1].flatMap((cy) => [1, 2].map((cz) => w.chunkKey(cx, cy, cz))))));
    keys.length = 0;
    w.forEachChunk({ min: { x: -50, y: -9, z: -3 }, max: { x: 500, y: 2, z: 0 } }, (c) => keys.push(c.key));
    expect(sorted(keys)).toEqual([0, 1, 2]);
    keys.length = 0;
    w.forEachChunk({ min: { x: SX, y: 0, z: 0 }, max: { x: SX + 40, y: 5, z: 5 } }, (c) => keys.push(c.key));
    expect(keys).toEqual([]);
  });

  it('readBox copies any box, padded with the out-of-bounds rules', () => {
    const { w, o } = pair();
    const rnd = lcg(4);
    for (let n = 0; n < 5000; n++) {
      const x = Math.floor(rnd() * SX), y = 1 + Math.floor(rnd() * (SY - 1)), z = Math.floor(rnd() * SZ);
      const id = PALETTE[Math.floor(rnd() * PALETTE.length)];
      w.setBlock(x, y, z, id);
      o.setBlock(x, y, z, id);
    }
    for (let n = 0; n < 200; n++) {
      const nx = 1 + Math.floor(rnd() * 20), ny = 1 + Math.floor(rnd() * 20), nz = 1 + Math.floor(rnd() * 20);
      const x0 = Math.floor(rnd() * (SX + 12)) - 8, y0 = Math.floor(rnd() * (SY + 12)) - 8, z0 = Math.floor(rnd() * (SZ + 12)) - 8;
      const out = new Uint8Array(nx * ny * nz).fill(200);
      w.readBox(x0, y0, z0, nx, ny, nz, out);
      for (let j = 0; j < ny; j++)
        for (let k = 0; k < nz; k++)
          for (let i = 0; i < nx; i++) if (out[i + k * nx + j * nx * nz] !== o.getBlock(x0 + i, y0 + j, z0 + k)) throw new Error(`box ${n} at ${i},${j},${k}`);
    }
  });
});

describe('VoxelWorld storage is invisible', () => {
  it('a full freeze, a full thaw and uniform collapse leave the hash and every voxel unchanged', () => {
    const { w, o } = pair();
    const rnd = lcg(77);
    for (let n = 0; n < 9000; n++) {
      const x = Math.floor(rnd() * SX), y = 1 + Math.floor(rnd() * 20), z = Math.floor(rnd() * SZ);
      const id = PALETTE[Math.floor(rnd() * PALETTE.length)];
      w.setBlock(x, y, z, id);
      o.setBlock(x, y, z, id);
    }
    // Empty one chunk and fill another completely by hand: both are uniform in content, dense in storage.
    w.fill(0, 16, 0, 15, 31, 15, BlockId.Air);
    o.fill(0, 16, 0, 15, 31, 15, BlockId.Air);
    w.fill(32, 16, 32, 47, 31, 47, BlockId.Stone);
    o.fill(32, 16, 32, 47, 31, 47, BlockId.Stone);
    const hash = w.hash();
    expect(hash).toBe(hashBytes(o.data));
    const start = w.stats();
    expect(start.frozen).toBe(0);

    // ---- collapse: after `collapseAfterSweeps` quiet sweeps the two hand-made chunks become one byte each.
    w.collapseAfterSweeps = 5;
    w.freezeAfterSweeps = 1e9;
    for (let n = 0; n < 60; n++) w.sweep(() => false, 4);
    const collapsed = w.stats();
    expect(collapsed.uniform).toBeGreaterThanOrEqual(start.uniform + 2);
    expect(collapsed.frozen).toBe(0);
    expect(w.isChunkUniform(0, 1, 0, BlockId.Air)).toBe(true);
    expect(w.isChunkUniform(2, 1, 2, BlockId.Stone)).toBe(true);
    expect(w.hash()).toBe(hash);

    // ---- freeze everything that is left
    w.freezeAfterSweeps = 0;
    for (let n = 0; n < 60; n++) w.sweep(() => false, 4);
    const frozen = w.stats();
    expect(frozen.dense).toBe(0);
    expect(frozen.frozen).toBe(collapsed.dense);
    expect(frozen.residentBytes).toBeLessThan(collapsed.residentBytes);
    expect(w.hash()).toBe(hash); // hashing reads frozen chunks without thawing them
    expect(w.stats().dense).toBe(0);
    expectSame(w, o);
    expect(w.stats().dense).toBe(0); // nor does a snapshot

    // ---- reading through getBlock thaws on demand, and gives the same world
    expect(hashWorld(w)).toBe(hash);
    const thawed = w.stats();
    expect(thawed.frozen).toBe(0);
    expect(thawed.dense).toBe(collapsed.dense);
    expectSame(w, o);

    // ---- a hot chunk column is never frozen; a write keeps its chunk dense for a while
    w.freezeAfterSweeps = 30;
    for (let n = 0; n < 29; n++) w.sweep((cx, cz) => cx === 1 && cz === 1, 4);
    expect(w.stats().frozen).toBe(0);
    w.setBlock(40, 5, 40, BlockId.Lantern);
    o.setBlock(40, 5, 40, BlockId.Lantern);
    for (let n = 0; n < 20; n++) w.sweep((cx, cz) => cx === 1 && cz === 1, 4);
    const mid = w.stats();
    expect(mid.frozen).toBeGreaterThan(0);
    expect(mid.dense).toBe(3); // the hot column's bedrock chunk and upper chunk, plus the chunk just written
    for (let n = 0; n < 40; n++) w.sweep((cx, cz) => cx === 1 && cz === 1, 4);
    expect(w.stats().dense).toBe(2);
    expectSame(w, o);
  });

  it('sweep does a bounded amount of work per call and reports it', () => {
    const w = new VoxelWorld(SX, SY, SZ);
    w.fillRaw(0, 1, 0, SX - 1, 9, SZ - 1, BlockId.Stone);
    w.freezeAfterSweeps = 0;
    let total = 0;
    for (let n = 0; n < 9; n++) {
      const did = w.sweep(() => false);
      expect(did).toBe(1);
      total += did;
      expect(w.stats().frozen).toBe(total);
    }
    expect(w.sweep(() => false)).toBe(0);
    expect(w.stats().dense).toBe(0);
  });

  it('a frozen world answers every query like a dense one', () => {
    const { w, o } = pair();
    const rnd = lcg(31);
    for (let n = 0; n < 12000; n++) {
      const x = Math.floor(rnd() * SX), y = 1 + Math.floor(rnd() * (SY - 1)), z = Math.floor(rnd() * SZ);
      const id = rnd() < 0.5 ? BlockId.Stone : PALETTE[Math.floor(rnd() * PALETTE.length)];
      w.setBlock(x, y, z, id);
      o.setBlock(x, y, z, id);
    }
    w.freezeAfterSweeps = 0;
    const freezeAll = (): void => {
      for (let n = 0; n < 30; n++) w.sweep(() => false, 4);
      expect(w.stats().dense).toBe(0);
    };
    freezeAll();
    for (let n = 0; n < 300; n++) {
      const ox = rnd() * SX, oy = rnd() * SY, oz = rnd() * SZ;
      const dx = rnd() - 0.5, dy = rnd() - 0.5, dz = rnd() - 0.5;
      expect(w.raycast(ox, oy, oz, dx, dy, dz, 60)).toEqual(o.raycast(ox, oy, oz, dx, dy, dz, 60));
    }
    freezeAll();
    for (let z = 0; z < SZ; z += 3) for (let x = 0; x < SX; x += 3) expect(w.surfaceY(x, z)).toBe(o.surfaceY(x, z));
    freezeAll();
    expect(w.carveSphere(24, 12, 24, 6)).toEqual(o.carveSphere(24, 12, 24, 6));
    freezeAll();
    expect(w.setBlock(3, 3, 3, BlockId.Lantern)).toBe(o.setBlock(3, 3, 3, BlockId.Lantern));
    expect(sorted(w.consumeDirtyChunks())).toEqual(sorted(o.consumeDirtyChunks()));
    expectSame(w, o);
  });
});

describe('VoxelWorld pristine store', () => {
  function built(): { w: VoxelWorld; o: FlatVoxelWorld; pristine: Uint8Array } {
    const { w, o } = pair();
    const rnd = lcg(123);
    w.fillRaw(0, 1, 0, SX - 1, 10, SZ - 1, BlockId.Stone);
    o.data.fill(BlockId.Stone, SX * SZ, SX * SZ * 11);
    for (let n = 0; n < 3000; n++) {
      const x = Math.floor(rnd() * SX), y = 1 + Math.floor(rnd() * 14), z = Math.floor(rnd() * SZ);
      const id = PALETTE[Math.floor(rnd() * PALETTE.length)];
      w.setBlockRaw(x, y, z, id);
      o.data[o.index(x, y, z)] = id;
    }
    expect(w.sealed).toBe(false);
    expect(() => w.restoreBox({ x: 0, y: 0, z: 0 }, { x: 1, y: 1, z: 1 })).toThrow();
    expect(() => w.pristineBlock(0, 0, 0)).toThrow();
    w.seal();
    expect(w.sealed).toBe(true);
    w.consumeDirtyChunks();
    o.consumeDirtyChunks();
    return { w, o, pristine: o.data.slice() };
  }

  /** What `restoreBox` must do, spelled out on the flat array: whole chunks, changed voxels only. */
  function oracleRestore(o: FlatVoxelWorld, pristine: Uint8Array, min: { x: number; y: number; z: number }, max: { x: number; y: number; z: number }): number {
    let changed = 0;
    const lo = (v: number): number => Math.max(0, v) >> 4 << 4;
    const hi = (v: number, size: number): number => (Math.min(size - 1, v) >> 4 << 4) + 15;
    o.revision++;
    if (max.x < 0 || max.y < 0 || max.z < 0 || min.x >= SX || min.y >= SY || min.z >= SZ) return 0;
    for (let y = lo(min.y); y <= hi(max.y, SY); y++)
      for (let z = lo(min.z); z <= hi(max.z, SZ); z++)
        for (let x = lo(min.x); x <= hi(max.x, SX); x++) {
          const i = o.index(x, y, z);
          if (o.data[i] === pristine[i]) continue;
          o.data[i] = pristine[i];
          o.markDirtyAround(x, y, z);
          changed++;
        }
    return changed;
  }

  it('seal collapses uniform chunks, costs little, and remembers every voxel', () => {
    const { w, o, pristine } = built();
    const s = w.stats();
    expect(s.edited).toBe(0);
    expect(s.uniform).toBe(9);
    expect(s.pristineBytes).toBeGreaterThan(0);
    expect(s.pristineBytes).toBeLessThan(s.residentBytes);
    expect(w.editedChunks()).toEqual([]);
    w.carveSphere(20, 9, 20, 7);
    o.carveSphere(20, 9, 20, 7);
    w.setBlock(40, 25, 40, BlockId.Lantern);
    o.setBlock(40, 25, 40, BlockId.Lantern);
    expect(w.editedChunks().length).toBeGreaterThan(1);
    expect(w.editedChunks()).toContain(w.chunkKey(2, 1, 2));
    for (let y = -1; y <= SY; y++)
      for (let z = -1; z <= SZ; z += 1)
        for (let x = -1; x <= SX; x += 1) {
          const want = y < 0 ? BlockId.Bedrock : o.inBounds(x, y, z) ? pristine[o.index(x, y, z)] : BlockId.Air;
          if (w.pristineBlock(x, y, z) !== want) throw new Error(`pristine ${x},${y},${z}`);
        }
    expectSame(w, o); // asking about the past does not change the present
  });

  it('restoreBox puts back exactly the chunks the box touches, marks what changed and bypasses listeners', () => {
    const { w, o, pristine } = built();
    const rnd = lcg(55);
    const calls: number[] = [];
    w.onChange((x) => calls.push(x));
    for (let round = 0; round < 12; round++) {
      for (let n = 0; n < 6; n++) {
        const cx = rnd() * SX, cy = rnd() * 20, cz = rnd() * SZ, r = 1 + rnd() * 5;
        expect(w.carveSphere(cx, cy, cz, r)).toEqual(o.carveSphere(cx, cy, cz, r));
      }
      for (let n = 0; n < 40; n++) {
        const x = Math.floor(rnd() * SX), y = 1 + Math.floor(rnd() * (SY - 1)), z = Math.floor(rnd() * SZ);
        const id = PALETTE[Math.floor(rnd() * PALETTE.length)];
        expect(w.setBlock(x, y, z, id)).toBe(o.setBlock(x, y, z, id));
      }
      if (round % 3 === 0) {
        w.freezeAfterSweeps = 0;
        for (let n = 0; n < 12; n++) w.sweep((cx) => cx === 2, 4);
        w.freezeAfterSweeps = 7200;
      }
      expect(sorted(w.consumeDirtyChunks())).toEqual(sorted(o.consumeDirtyChunks()));
      const heard = calls.length;
      // A settlement-sized box somewhere in (or partly outside) the world.
      const min = { x: Math.floor(rnd() * 60) - 8, y: Math.floor(rnd() * 20) - 4, z: Math.floor(rnd() * 60) - 8 };
      const max = { x: min.x + Math.floor(rnd() * 30), y: min.y + Math.floor(rnd() * 30), z: min.z + Math.floor(rnd() * 30) };
      const rev = w.revision;
      const changed = w.restoreBox(min, max);
      expect(changed).toBe(oracleRestore(o, pristine, min, max));
      expect(w.revision).toBe(rev + 1);
      expect(calls.length).toBe(heard);
      expect(sorted(w.consumeDirtyChunks())).toEqual(sorted(o.consumeDirtyChunks()));
      expectSame(w, o);
      // Restoring the same box again finds nothing to do.
      expect(w.restoreBox(min, max)).toBe(0);
      expect(w.hasDirtyChunks()).toBe(false);
      o.revision++;
    }
    // The whole world: back to the sealed state, bit for bit, with nothing left flagged.
    w.restoreBox({ x: 0, y: 0, z: 0 }, { x: SX - 1, y: SY - 1, z: SZ - 1 });
    expect(hashBytes(w.snapshot())).toBe(hashBytes(pristine));
    expect(w.editedChunks()).toEqual([]);
    expect(w.stats().uniform).toBe(9);
  });

  it('a chunk frozen while unedited shares the pristine bytes; an edited one is encoded on its own', () => {
    const { w } = built();
    w.freezeAfterSweeps = 0;
    for (let n = 0; n < 30; n++) w.sweep(() => false, 4);
    expect(w.stats().dense).toBe(0);
    expect(w.stats().residentBytes).toBe(0);
    w.setBlock(5, 5, 5, BlockId.Lantern);
    for (let n = 0; n < 30; n++) w.sweep(() => false, 4);
    const s = w.stats();
    expect(s.dense).toBe(0);
    expect(s.residentBytes).toBeGreaterThan(0);
    expect(s.residentBytes).toBeLessThan(CHUNK_VOLUME);
    expect(w.getBlock(5, 5, 5)).toBe(BlockId.Lantern);
    expect(w.pristineBlock(5, 5, 5)).not.toBe(BlockId.Lantern);
  });

  it('flat snapshot and restore still round-trip (diff and full), whatever the storage', () => {
    const { w, o } = built();
    const snap = w.snapshot();
    expect(hashBytes(snap)).toBe(hashBytes(o.data));
    w.carveSphere(24, 8, 24, 8);
    o.carveSphere(24, 8, 24, 8);
    w.freezeAfterSweeps = 0;
    for (let n = 0; n < 30; n++) w.sweep((cx) => cx === 0, 4);
    w.consumeDirtyChunks();
    o.consumeDirtyChunks();
    expect(w.restore(snap, { diff: true })).toBe(o.restore(snap, { diff: true }));
    expect(sorted(w.consumeDirtyChunks())).toEqual(sorted(o.consumeDirtyChunks()));
    expectSame(w, o);
    expect(w.restore(snap, { diff: true })).toBe(0);
    w.carveSphere(10, 8, 10, 4);
    expect(w.restore(snap)).toBe(-1);
    expect(w.consumeDirtyChunks().length).toBe(w.chunkCount);
    expectSame(w, o);
    expect(() => w.restore(new Uint8Array(5))).toThrow();
  });
});

describe('the generated region in the chunk store', () => {
  it('is sealed by generation, mostly uniform above the roofs, and survives a full freeze', () => {
    const world = new VoxelWorld(256, 64, 256);
    generateRegion(world, new PrefabRegistry(world));
    expect(world.sealed).toBe(true);
    const s = world.stats();
    expect(s.edited).toBe(0);
    expect(s.uniform).toBeGreaterThan(s.chunks * 0.4);
    expect(s.residentBytes).toBeLessThan(256 * 64 * 256 * 0.6);
    expect(s.pristineBytes).toBeLessThan(s.residentBytes * 0.25);
    const hash = world.hash();
    expect(hash).toBe(hashWorld(world));
    world.freezeAfterSweeps = 0;
    for (let n = 0; n < world.chunkCount; n++) world.sweep(() => false, 8);
    const f = world.stats();
    expect(f.dense).toBe(0);
    expect(f.residentBytes).toBe(0); // every frozen chunk is the pristine store's own bytes
    expect(world.hash()).toBe(hash);
    expect(hashBox(world, 100, 0, 100, 160, 63, 160)).toBeGreaterThan(0);
    expect(world.hash()).toBe(hash);
  });
});
