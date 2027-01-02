/**
 * The tile array as the GPU takes it, and a flat contact sheet of the same tiles. Pure (no
 * three.js, no DOM): this file makes bytes and says how they are to be sampled;
 * `ChunkMaterial.ts` hands them to a `THREE.DataArrayTexture`.
 *
 * An array texture rather than one atlas image, because each layer mipmaps on its own: nothing
 * bleeds from a tile into its neighbour, and at distance every layer averages to its mean,
 * which is "multiply by 1.0". 16 x 16 x 128 RGBA8 is 128 KB (about 171 KB with the mip chain).
 */
import { TILE_BYTES, TILE_LAYERS, TILE_NEUTRAL, TILE_SIZE, drawTile } from './tiles';

export interface TileAtlas {
  /** `TILE_LAYERS` layers of `TILE_SIZE` x `TILE_SIZE` RGBA8, layer 0 first, row 0 (v = 0) first. */
  data: Uint8Array;
  width: number;
  height: number;
  depth: number;
}

/**
 * How the array is sampled. Repeat, because a face's UV is its world position and a merged quad
 * spans many voxels; nearest when magnified, so a texel is a crisp square like the 1/16 sculpts;
 * and the nearest texel of two blended mip levels when minified, so a tile fades to its mean
 * with distance instead of shimmering.
 */
export const TILE_SAMPLING = {
  wrap: 'repeat',
  magFilter: 'nearest',
  minFilter: 'nearest-mipmap-linear',
  generateMipmaps: true,
} as const;

let cached: TileAtlas | null = null;

/** The whole array. Deterministic, and built once: the same object is returned every time. */
export function buildTileAtlas(): TileAtlas {
  if (cached) return cached;
  const data = new Uint8Array(TILE_LAYERS * TILE_BYTES);
  for (let layer = 0; layer < TILE_LAYERS; layer++) data.set(drawTile(layer), layer * TILE_BYTES);
  cached = { data, width: TILE_SIZE, height: TILE_SIZE, depth: TILE_LAYERS };
  return cached;
}

/** True if a layer is the flat, detail-free tile (layer 0 and every spare layer). */
export function isFlatLayer(atlas: TileAtlas, layer: number): boolean {
  const o = layer * TILE_BYTES;
  for (let i = 0; i < TILE_BYTES; i += 4)
    if (atlas.data[o + i] !== TILE_NEUTRAL || atlas.data[o + i + 1] !== TILE_NEUTRAL || atlas.data[o + i + 2] !== TILE_NEUTRAL || atlas.data[o + i + 3] !== 0) return false;
  return true;
}

export const SHEET_COLUMNS = 16;
export const SHEET_ROWS = TILE_LAYERS / SHEET_COLUMNS;
export const SHEET_WIDTH = SHEET_COLUMNS * TILE_SIZE;
export const SHEET_HEIGHT = SHEET_ROWS * TILE_SIZE;

/**
 * Every layer on one 256 x 128 RGBA image, sixteen to a row, layer 0 at the top left. Image
 * rows run downwards and a tile's rows run up a wall, so each tile is laid in upside down:
 * what is at the top of the picture is at the top of the voxel.
 */
export function buildContactSheet(atlas: TileAtlas = buildTileAtlas()): Uint8Array {
  const out = new Uint8Array(SHEET_WIDTH * SHEET_HEIGHT * 4);
  for (let layer = 0; layer < TILE_LAYERS; layer++) {
    const ox = (layer % SHEET_COLUMNS) * TILE_SIZE, oy = Math.floor(layer / SHEET_COLUMNS) * TILE_SIZE;
    for (let y = 0; y < TILE_SIZE; y++) {
      const from = layer * TILE_BYTES + (TILE_SIZE - 1 - y) * TILE_SIZE * 4;
      out.set(atlas.data.subarray(from, from + TILE_SIZE * 4), (ox + (oy + y) * SHEET_WIDTH) * 4);
    }
  }
  return out;
}
