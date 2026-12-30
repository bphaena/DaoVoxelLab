/**
 * Representation-independent world hashes for golden tests.
 *
 * `hashBox` reads only through `world.getBlock`, so it gives the same number whatever the
 * world's internal storage is (flat array, chunks, frozen chunks) and whatever its size is:
 * a box hash recorded on the 256 x 64 x 256 region still applies after the world is widened,
 * as long as the voxels inside the box did not change.
 */
import type { VoxelWorld } from '../../src/voxel/VoxelWorld';

/** FNV-1a over the logical block ids of an inclusive box, iterating y, then z, then x. */
export function hashBox(world: VoxelWorld, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): number {
  let h = 0x811c9dc5;
  for (let y = y0; y <= y1; y++)
    for (let z = z0; z <= z1; z++)
      for (let x = x0; x <= x1; x++) h = Math.imul(h ^ world.getBlock(x, y, z), 16777619);
  return h >>> 0;
}

/** Hash of every voxel in the world. */
export function hashWorld(world: VoxelWorld): number {
  return hashBox(world, 0, 0, 0, world.sizeX - 1, world.sizeY - 1, world.sizeZ - 1);
}

/** FNV-1a over a flat byte array (same function, for oracles and snapshots). */
export function hashBytes(data: Uint8Array): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < data.length; i++) h = Math.imul(h ^ data[i], 16777619);
  return h >>> 0;
}
