/**
 * ChunkCodec — lossless run-length coding of one 16^3 chunk. Pure (no imports).
 *
 * A chunk is 4096 block ids in local order `x | z << 4 | y << 8`, so a run follows a row of
 * x, then the next row of z, then the next layer of y: terrain layers and open air collapse
 * into a handful of runs.
 *
 * Format:
 *   byte 0      mode: 0 = runs, 1 = raw
 *   mode runs   pairs of (length 1..255, block id); the lengths sum to 4096
 *   mode raw    the 4096 ids verbatim (used when runs would not be smaller)
 */

/** Voxels in one chunk. */
export const CHUNK_VOLUME = 4096;

const MODE_RUNS = 0;
const MODE_RAW = 1;

const scratch = new Uint8Array(1 + CHUNK_VOLUME);

/** The block id every voxel of `src` shares, or -1 when the chunk is mixed. */
export function uniformValue(src: Uint8Array): number {
  const id = src[0];
  for (let i = 1; i < CHUNK_VOLUME; i++) if (src[i] !== id) return -1;
  return id;
}

/** Encode 4096 ids. The result is a fresh array that owns its bytes. */
export function encodeChunk(src: Uint8Array): Uint8Array {
  if (src.length !== CHUNK_VOLUME) throw new Error('encodeChunk needs 4096 voxels');
  const out = scratch;
  out[0] = MODE_RUNS;
  let o = 1;
  let i = 0;
  while (i < CHUNK_VOLUME) {
    const id = src[i];
    let n = 1;
    while (n < 255 && i + n < CHUNK_VOLUME && src[i + n] === id) n++;
    if (o + 2 > CHUNK_VOLUME) {
      // Runs are no smaller than the voxels themselves (noise): keep them raw.
      const raw = new Uint8Array(1 + CHUNK_VOLUME);
      raw[0] = MODE_RAW;
      raw.set(src, 1);
      return raw;
    }
    out[o++] = n;
    out[o++] = id;
    i += n;
  }
  return out.slice(0, o);
}

/** Decode into `out` (4096 voxels). Throws on malformed input rather than leaving `out` half-written silently. */
export function decodeChunk(bytes: Uint8Array, out: Uint8Array): void {
  if (out.length !== CHUNK_VOLUME) throw new Error('decodeChunk needs a 4096-voxel target');
  if (bytes[0] === MODE_RAW) {
    if (bytes.length !== 1 + CHUNK_VOLUME) throw new Error('corrupt raw chunk');
    out.set(bytes.subarray(1));
    return;
  }
  if (bytes[0] !== MODE_RUNS || (bytes.length & 1) !== 1) throw new Error('corrupt chunk header');
  let i = 0;
  for (let p = 1; p < bytes.length; p += 2) {
    const n = bytes[p];
    if (n === 0 || i + n > CHUNK_VOLUME) throw new Error('corrupt chunk run');
    out.fill(bytes[p + 1], i, i + n);
    i += n;
  }
  if (i !== CHUNK_VOLUME) throw new Error('corrupt chunk length');
}

/** One voxel of an encoded chunk without decoding the rest (`local` = x | z << 4 | y << 8). */
export function encodedVoxel(bytes: Uint8Array, local: number): number {
  if (bytes[0] === MODE_RAW) return bytes[1 + local];
  let i = 0;
  for (let p = 1; p < bytes.length; p += 2) {
    i += bytes[p];
    if (local < i) return bytes[p + 1];
  }
  throw new Error('corrupt chunk length');
}
