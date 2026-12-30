/**
 * The whole realm, generated once for a test file: the 768 x 64 x 384 world of the default
 * `WorldSpec`. Suites that only need Emerald Hollow keep using the standalone 256 region.
 */
import { defaultWorldSpec } from '../../src/sim/world';
import type { WorldSpec } from '../../src/sim/world/types';
import { BlockId } from '../../src/voxel/blocks';
import { PrefabRegistry } from '../../src/voxel/PrefabRegistry';
import { VoxelWorld } from '../../src/voxel/VoxelWorld';
import { generateWorld, type WorldHooks, type WorldManifest } from '../../src/voxel/WorldGenerator';

export interface Realm {
  spec: WorldSpec;
  world: VoxelWorld;
  prefabs: PrefabRegistry;
  m: WorldManifest;
  /** Wall-clock milliseconds `generateWorld` took. */
  ms: number;
}

export function buildRealm(hooks?: WorldHooks): Realm {
  const spec = defaultWorldSpec();
  const world = new VoxelWorld(spec.size.x, spec.size.y, spec.size.z);
  const prefabs = new PrefabRegistry(world);
  const t0 = performance.now();
  const m = generateWorld(world, prefabs, spec, hooks);
  return { spec, world, prefabs, m, ms: performance.now() - t0 };
}

const GLOW = new Set<number>([BlockId.Lantern, BlockId.SpiritLantern, BlockId.SpiritCrystal, BlockId.OvenGlow]);

/** Every glowing voxel (lantern, spirit lantern, crystal, fire) of the world. */
export function glowVoxels(world: VoxelWorld): { x: number; y: number; z: number }[] {
  const out: { x: number; y: number; z: number }[] = [];
  world.forEachChunk(null, (c) => {
    if (c.uniform >= 0) return;
    for (let i = 0; i < c.data.length; i++) {
      if (!GLOW.has(c.data[i])) continue;
      out.push({ x: c.x0 + (i & 15), y: c.y0 + (i >> 8), z: c.z0 + ((i >> 4) & 15) });
    }
  });
  return out;
}
