/**
 * Golden hashes of the generated world.
 *
 * The three constants were recorded from the flat-array VoxelWorld BEFORE the chunk store
 * replaced it, and must never change as a side effect of a storage or generator refactor:
 * the same seed has to give the same voxels. A deliberate change to what the region looks like
 * re-records them in the same commit and says so.
 */
import { describe, expect, it } from 'vitest';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { generateRegion } from '../src/voxel/RegionGenerator';
import { VoxelWorld } from '../src/voxel/VoxelWorld';
import { hashBox, hashBytes, hashWorld } from './helpers/worldHash';

/** FNV-1a of every voxel of the 256 x 64 x 256 region, in y, z, x order. */
const GOLDEN_WORLD = 852728404;
/** The Emerald Hollow core: the box x 0..236, y 0..63, z 0..240. */
const GOLDEN_EMERALD_CORE = 1836577666;
/** The same box before resource nodes (ore, crystal, crops) and furniture were written. */
const GOLDEN_EMERALD_CORE_PRE_NODES = 3683398453;

describe('generated world goldens', () => {
  const world = new VoxelWorld(256, 64, 256);
  const prefabs = new PrefabRegistry(world);
  let preNodes = -1;
  generateRegion(world, prefabs, { beforeNodes: (w) => { preNodes = hashBox(w, 0, 0, 0, 236, 63, 240); } });

  it('the whole world matches GOLDEN_WORLD by every route to a hash', () => {
    expect(hashWorld(world)).toBe(GOLDEN_WORLD); // getBlock, voxel by voxel
    expect(world.hash()).toBe(GOLDEN_WORLD); // chunk-wise, no thaw
    expect(hashBytes(world.snapshot())).toBe(GOLDEN_WORLD); // flat copy
    expect(hashBox(world, 0, 0, 0, world.sizeX - 1, world.sizeY - 1, world.sizeZ - 1)).toBe(GOLDEN_WORLD);
  });

  it('the Emerald Hollow core matches, before and after resource nodes', () => {
    expect(hashBox(world, 0, 0, 0, 236, 63, 240)).toBe(GOLDEN_EMERALD_CORE);
    expect(preNodes).toBe(GOLDEN_EMERALD_CORE_PRE_NODES);
  });

  it('generation is deterministic and registers the same prefabs each time', () => {
    const again = new VoxelWorld(256, 64, 256);
    const reg = new PrefabRegistry(again);
    generateRegion(again, reg);
    expect(again.hash()).toBe(GOLDEN_WORLD);
    expect(reg.prefabs).toEqual(prefabs.prefabs);
    expect(prefabs.prefabs.length).toBe(140);
  });

  it('the sealed pristine copy is the generated world', () => {
    expect(world.sealed).toBe(true);
    expect(world.editedChunks()).toEqual([]);
    expect(world.carveSphere(128, world.surfaceY(128, 128), 128, 9).length).toBeGreaterThan(500);
    expect(world.carveSphere(40, world.surfaceY(40, 200), 200, 6).length).toBeGreaterThan(200);
    expect(world.editedChunks().length).toBeGreaterThan(4);
    expect(world.hash()).not.toBe(GOLDEN_WORLD);
    world.restoreBox({ x: 0, y: 0, z: 0 }, { x: world.sizeX - 1, y: world.sizeY - 1, z: world.sizeZ - 1 });
    expect(world.hash()).toBe(GOLDEN_WORLD);
    expect(hashBox(world, 0, 0, 0, 236, 63, 240)).toBe(GOLDEN_EMERALD_CORE);
    expect(world.editedChunks()).toEqual([]);
  });
});
