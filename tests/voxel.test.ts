import { inRing } from '../src/combat/combatMath';
import { describe, expect, it } from 'vitest';
import { BlockId, SOLID } from '../src/voxel/blocks';
import { CHUNK_SIZE, VoxelWorld } from '../src/voxel/VoxelWorld';
import { meshChunk, meshSurfaceArea, type MeshArrays } from '../src/voxel/ChunkMesher';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { generateTown, GROUND_Y } from '../src/voxel/TownGenerator';
import type { TownLandmarks } from '../src/types';

function allFinite(m: MeshArrays): boolean {
  for (const arr of [m.positions, m.normals, m.colors, m.data]) {
    for (let i = 0; i < arr.length; i++) if (!Number.isFinite(arr[i])) return false;
  }
  return true;
}

function triangles(m: MeshArrays): number {
  return m.indices.length / 3;
}

/** A small world whose middle chunk (1,1,1) is far from the bedrock layer. */
function emptyWorld(): VoxelWorld {
  return new VoxelWorld(48, 48, 48);
}

// ============================================================================ mesher

describe('greedy chunk mesher', () => {
  it('meshes a single voxel as 6 quads / 12 triangles', () => {
    const w = emptyWorld();
    w.setBlock(24, 24, 24, BlockId.Stone);
    const m = meshChunk(w, 1, 1, 1).opaque;
    expect(m.quadCount).toBe(6);
    expect(triangles(m)).toBe(12);
    expect(m.positions.length).toBe(6 * 4 * 3);
    expect(meshSurfaceArea(m)).toBeCloseTo(6, 5);
    expect(allFinite(m)).toBe(true);
  });

  it('returns nothing for an empty chunk', () => {
    const w = emptyWorld();
    const m = meshChunk(w, 1, 1, 1);
    expect(m.opaque.quadCount).toBe(0);
    expect(m.water.quadCount).toBe(0);
  });

  it('merges a flat 16x16 slab into far fewer quads than naive meshing', () => {
    const w = emptyWorld();
    w.fill(16, 20, 16, 31, 20, 31, BlockId.PlazaTile);
    const m = meshChunk(w, 1, 1, 1).opaque;
    const naive = 16 * 16 * 2 + 16 * 4;
    expect(m.quadCount).toBe(6);
    expect(m.quadCount).toBeLessThan(naive / 10);
    // Greedy merging must not change the exposed surface area.
    expect(meshSurfaceArea(m)).toBeCloseTo(16 * 16 * 2 + 16 * 4, 4);
    expect(allFinite(m)).toBe(true);
  });

  it('emits no faces between adjacent solid voxels', () => {
    const w = emptyWorld();
    w.setBlock(24, 24, 24, BlockId.Stone);
    w.setBlock(25, 24, 24, BlockId.Stone);
    const m = meshChunk(w, 1, 1, 1).opaque;
    // A 2x1x1 box has surface area 10 (the two touching faces are culled).
    expect(meshSurfaceArea(m)).toBeCloseTo(10, 5);
    expect(m.quadCount).toBe(6);

    // A fully solid chunk interior produces zero faces when its neighbours are solid too.
    const solid = emptyWorld();
    solid.fill(15, 15, 15, 32, 32, 32, BlockId.Stone);
    expect(meshChunk(solid, 1, 1, 1).opaque.quadCount).toBe(0);
  });

  it('does not merge different block types', () => {
    const w = emptyWorld();
    w.setBlock(24, 24, 24, BlockId.Stone);
    w.setBlock(25, 24, 24, BlockId.Vermilion);
    const m = meshChunk(w, 1, 1, 1).opaque;
    expect(m.quadCount).toBe(10);
    expect(meshSurfaceArea(m)).toBeCloseTo(10, 5);
  });

  it('darkens concave corners with ambient occlusion', () => {
    const w = emptyWorld();
    w.fill(16, 20, 16, 31, 20, 31, BlockId.Stone); // floor
    const flat = meshChunk(w, 1, 1, 1).opaque;
    let minFlat = 1;
    for (let i = 2; i < flat.data.length; i += 3) minFlat = Math.min(minFlat, flat.data[i]);
    expect(minFlat).toBe(1); // open floor: no occlusion anywhere

    w.fill(16, 21, 16, 16, 26, 31, BlockId.Stone); // wall along one edge
    const m = meshChunk(w, 1, 1, 1).opaque;
    let min = 1, max = 0;
    for (let i = 2; i < m.data.length; i += 3) {
      min = Math.min(min, m.data[i]);
      max = Math.max(max, m.data[i]);
    }
    expect(min).toBeLessThan(1);
    expect(max).toBe(1);
    // The darkened vertices sit on the crease between floor and wall (x == 17).
    let creaseDark = false;
    for (let v = 0; v < m.data.length / 3; v++) {
      if (m.data[v * 3 + 2] < 1 && m.positions[v * 3] === 17) creaseDark = true;
    }
    expect(creaseDark).toBe(true);
    expect(allFinite(m)).toBe(true);
    // AO must not open holes or change the surface area.
    const box = (16 * 16 * 2 + 16 * 4) + (6 * 16 * 2 + 6 * 2 + 16) - 16;
    expect(meshSurfaceArea(m)).toBeCloseTo(box, 4);
  });

  it('puts water in its own pass and culls water faces against solids', () => {
    const w = emptyWorld();
    w.fill(16, 19, 16, 31, 20, 31, BlockId.Sand);
    w.fill(18, 20, 18, 21, 20, 21, BlockId.Water); // a 4x4 pool, one voxel deep, flush in the floor
    const m = meshChunk(w, 1, 1, 1);
    expect(m.water.quadCount).toBe(1); // only the surface
    expect(meshSurfaceArea(m.water)).toBeCloseTo(16, 5);
    // The sand walls of the basin are still drawn (visible through the water).
    expect(m.opaque.quadCount).toBeGreaterThan(6);
    expect(allFinite(m.water)).toBe(true);
  });

  it('flags emissive lantern voxels in the data channel', () => {
    const w = emptyWorld();
    w.setBlock(24, 24, 24, BlockId.Lantern);
    const m = meshChunk(w, 1, 1, 1).opaque;
    expect(m.data[0]).toBeGreaterThan(1);
  });
});

// ============================================================================ world

describe('voxel world', () => {
  it('dirties neighbouring chunks when editing at a chunk border', () => {
    const w = emptyWorld();
    w.consumeDirtyChunks();
    w.setBlock(24, 24, 24, BlockId.Stone); // chunk interior
    expect(w.consumeDirtyChunks()).toEqual([w.chunkKey(1, 1, 1)]);

    w.setBlock(16, 24, 24, BlockId.Stone); // on the -X border of chunk (1,1,1)
    const dirty = w.consumeDirtyChunks().sort((a, b) => a - b);
    expect(dirty).toEqual([w.chunkKey(0, 1, 1), w.chunkKey(1, 1, 1)].sort((a, b) => a - b));

    w.setBlock(16, 16, 16, BlockId.Stone); // chunk corner -> all 8 chunks around the corner
    expect(w.consumeDirtyChunks().length).toBe(8);
    expect(w.hasDirtyChunks()).toBe(false);
    expect(CHUNK_SIZE).toBe(16);
  });

  it('carves a crater, returns the removed voxels and never touches bedrock', () => {
    const w = new VoxelWorld(32, 32, 32);
    w.fill(0, 1, 0, 31, 10, 31, BlockId.Stone);
    const before = w.snapshot();
    const removed = w.carveSphere(16, 10, 16, 4);
    expect(removed.length).toBeGreaterThan(30);
    for (const r of removed) {
      expect(r.id).toBe(BlockId.Stone);
      expect(before[w.index(r.x, r.y, r.z)]).toBe(BlockId.Stone);
      expect(w.getBlock(r.x, r.y, r.z)).toBe(BlockId.Air);
      expect(Math.hypot(r.x + 0.5 - 16, r.y + 0.5 - 10, r.z + 0.5 - 16)).toBeLessThanOrEqual(4);
    }
    expect(w.getBlock(16, 9, 16)).toBe(BlockId.Air);

    // A huge blast at the bottom of the world still leaves the bedrock layer intact.
    const deep = w.carveSphere(16, 1, 16, 12);
    expect(deep.every((r) => r.y >= 1 && r.id !== BlockId.Bedrock)).toBe(true);
    for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) expect(w.getBlock(x, 0, z)).toBe(BlockId.Bedrock);
    expect(w.isSolid(16, -5, 16)).toBe(true);
  });
});

// ============================================================================ prefabs

function hutWorld(): { world: VoxelWorld; prefabs: PrefabRegistry; snap: Uint8Array } {
  const world = new VoxelWorld(48, 32, 48);
  world.fill(0, 1, 0, 47, 4, 47, BlockId.Stone);
  const prefabs = new PrefabRegistry(world);
  // a hollow hut 10 x 6 x 10 with a roof
  for (let y = 5; y <= 10; y++)
    for (let z = 15; z <= 24; z++)
      for (let x = 15; x <= 24; x++) {
        const wall = x === 15 || x === 24 || z === 15 || z === 24;
        if (y === 10) world.setBlock(x, y, z, BlockId.RoofSlate);
        else if (wall) world.setBlock(x, y, z, (x + z) % 4 === 0 ? BlockId.Vermilion : BlockId.Plaster);
      }
  prefabs.register('Test Hut', { x: 15, y: 5, z: 15 }, { x: 24, y: 10, z: 24 });
  prefabs.register('Test Ground', { x: 0, y: 1, z: 0 }, { x: 47, y: 4, z: 47 });
  return { world, prefabs, snap: world.snapshot() };
}

function worldsEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

describe('prefab blueprints + hammer repair', () => {
  it('snapshots the blueprint on register', () => {
    const { prefabs } = hutWorld();
    const hut = prefabs.prefabs[0];
    expect(hut.name).toBe('Test Hut');
    expect(hut.totalVoxels).toBe(10 * 10 + (10 * 10 - 8 * 8) * 5);
    expect(hut.missingVoxels).toBe(0);
    expect(prefabs.integrity(hut.id)).toBe(1);
    expect(prefabs.nearestDamaged(20, 7, 20, 100)).toBeNull();
    expect(prefabs.missingNear(20, 7, 20, 50)).toEqual([]);
  });

  it('tracks crater damage: integrity drops and missingNear finds the voxels', () => {
    const { world, prefabs } = hutWorld();
    const hut = prefabs.prefabs[0], ground = prefabs.prefabs[1];
    const removed = world.carveSphere(15, 7, 20, 3.5);
    expect(removed.length).toBeGreaterThan(5);
    expect(hut.missingVoxels).toBeGreaterThan(0);
    expect(prefabs.integrity(hut.id)).toBeLessThan(1);
    expect(prefabs.integrity(hut.id)).toBeCloseTo(1 - hut.missingVoxels / hut.totalVoxels, 10);
    // Every removed voxel belongs to exactly one prefab.
    expect(hut.missingVoxels + ground.missingVoxels).toBe(removed.length);

    const missing = prefabs.missingNear(15, 7, 20, 6);
    expect(missing.length).toBe(removed.length);
    const key = (v: { x: number; y: number; z: number; id: number }) => `${v.x},${v.y},${v.z},${v.id}`;
    expect(new Set(missing.map(key))).toEqual(new Set(removed.map(key)));
    // limit keeps the nearest ones
    const limited = prefabs.missingNear(15, 7, 20, 6, 4);
    expect(limited.length).toBe(4);
    // far away: nothing
    expect(prefabs.missingNear(40, 7, 40, 3)).toEqual([]);
    expect(prefabs.nearestDamaged(14, 7, 20, 10)?.name).toBe('Test Hut');
    expect(prefabs.nearestDamaged(45, 20, 45, 5)).toBeNull();
  });

  it('tracks edits made by anyone (direct setBlock), including manual restores', () => {
    const { world, prefabs } = hutWorld();
    const hut = prefabs.prefabs[0];
    world.setBlock(15, 6, 18, BlockId.Air);
    expect(hut.missingVoxels).toBe(1);
    world.setBlock(15, 6, 18, BlockId.Stone); // wrong block still counts as damaged
    expect(hut.missingVoxels).toBe(1);
    world.setBlock(15, 6, 18, BlockId.Plaster);
    expect(hut.missingVoxels).toBe(prefabs.blueprintAt(15, 6, 18) === BlockId.Plaster ? 0 : 1);
    world.setBlock(15, 6, 18, prefabs.blueprintAt(15, 6, 18));
    expect(hut.missingVoxels).toBe(0);
    // Air inside the hut is not part of the blueprint.
    world.setBlock(20, 7, 20, BlockId.Stone);
    expect(hut.missingVoxels).toBe(0);
  });

  it('gives overlapping voxels to the first registered prefab', () => {
    const { world, prefabs } = hutWorld();
    const overlap = prefabs.register('Overlap', { x: 10, y: 1, z: 10 }, { x: 30, y: 12, z: 30 });
    expect(overlap.totalVoxels).toBe(0); // everything inside was already claimed
    world.setBlock(20, 10, 20, BlockId.Air);
    expect(prefabs.prefabs[0].missingVoxels).toBe(1);
    expect(overlap.missingVoxels).toBe(0);
    expect(prefabs.prefabAt(20, 10, 20)?.name).toBe('Test Hut');
    expect(prefabs.integrity(overlap.id)).toBe(1);
  });

  it('hammer repair restores the building to exactly 100%, voxel for voxel', () => {
    const { world, prefabs, snap } = hutWorld();
    const hut = prefabs.prefabs[0];
    world.carveSphere(15, 7, 20, 4);
    world.carveSphere(22, 10, 22, 3);
    world.carveSphere(20, 4, 15, 3);
    const damaged = hut.missingVoxels + prefabs.prefabs[1].missingVoxels;
    expect(damaged).toBeGreaterThan(40);
    expect(worldsEqual(world.snapshot(), snap)).toBe(false);

    let swings = 0, restoredTotal = 0, lastIntegrity = prefabs.integrity(hut.id);
    while (prefabs.totalMissing() > 0 && swings < 500) {
      const restored = prefabs.repairNear(20, 7, 20, 14, 12);
      expect(restored.length).toBeGreaterThan(0);
      expect(restored.length).toBeLessThanOrEqual(12);
      for (const r of restored) expect(world.getBlock(r.x, r.y, r.z)).toBe(r.id);
      restoredTotal += restored.length;
      const integrity = prefabs.integrity(hut.id);
      expect(integrity).toBeGreaterThanOrEqual(lastIntegrity);
      lastIntegrity = integrity;
      swings++;
    }
    expect(restoredTotal).toBe(damaged);
    expect(swings).toBeGreaterThan(3); // restored in chunks, not all at once
    expect(prefabs.integrity(hut.id)).toBe(1);
    expect(prefabs.integrity(prefabs.prefabs[1].id)).toBe(1);
    expect(hut.missingVoxels).toBe(0);
    expect(worldsEqual(world.snapshot(), snap)).toBe(true);
    expect(prefabs.repairNear(20, 7, 20, 14, 12)).toEqual([]);
    expect(prefabs.nearestDamaged(20, 7, 20, 100)).toBeNull();
  });

  it('repairs nearest / lowest voxels first', () => {
    const { world, prefabs } = hutWorld();
    for (let y = 5; y <= 9; y++) world.setBlock(15, y, 20, BlockId.Air); // a wall column
    const first = prefabs.repairNear(14.5, 7.5, 20.5, 6, 1);
    expect(first.length).toBe(1);
    expect(first[0].y).toBeLessThanOrEqual(7);
    const rest = prefabs.repairNear(14.5, 5.5, 20.5, 6, 10);
    expect(rest.length).toBe(4);
    expect(prefabs.prefabs[0].missingVoxels).toBe(0);
  });

  it('respects the avoid AABB (never rebuilds voxels inside the player)', () => {
    const { world, prefabs } = hutWorld();
    world.carveSphere(15, 7, 20, 3);
    const hut = prefabs.prefabs[0];
    const missingBefore = prefabs.totalMissing();
    // A player standing in the breach.
    const avoid = { minX: 14.9, minY: 5, minZ: 19.7, maxX: 15.5, maxY: 6.8, maxZ: 20.3 };
    let guard = 0;
    while (guard++ < 200 && prefabs.repairNear(15, 6, 20, 10, 16, avoid).length > 0) {
      /* keep swinging */
    }
    expect(world.boxIntersectsSolid(avoid.minX, avoid.minY, avoid.minZ, avoid.maxX, avoid.maxY, avoid.maxZ)).toBe(false);
    const left = prefabs.totalMissing();
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThan(missingBefore);
    for (const v of prefabs.missingNear(15, 6, 20, 50)) {
      const overlaps = v.x < avoid.maxX && v.x + 1 > avoid.minX && v.y < avoid.maxY && v.y + 1 > avoid.minY && v.z < avoid.maxZ && v.z + 1 > avoid.minZ;
      expect(overlaps).toBe(true);
    }
    // Step away and the last pieces snap in.
    prefabs.repairNear(15, 6, 20, 10, 100);
    expect(prefabs.totalMissing()).toBe(0);
    expect(prefabs.integrity(hut.id)).toBe(1);
  });

  it('repairAll restores every prefab and reports the voxel count', () => {
    const { world, prefabs, snap } = hutWorld();
    const removed = world.carveSphere(20, 8, 20, 7).length + world.carveSphere(5, 4, 5, 3).length;
    expect(removed).toBeGreaterThan(100);
    expect(prefabs.repairAll()).toBe(removed);
    expect(prefabs.totalMissing()).toBe(0);
    expect(worldsEqual(world.snapshot(), snap)).toBe(true);
    expect(prefabs.repairAll()).toBe(0);
  });

  it('resync recovers after a raw snapshot restore', () => {
    const { world, prefabs, snap } = hutWorld();
    world.carveSphere(20, 8, 20, 6);
    expect(prefabs.totalMissing()).toBeGreaterThan(0);
    world.restore(snap); // bypasses change listeners
    prefabs.resync();
    expect(prefabs.totalMissing()).toBe(0);
    expect(prefabs.integrity(0)).toBe(1);
  });

  it('survives garbage input without NaN or throwing', () => {
    const { prefabs } = hutWorld();
    expect(prefabs.missingNear(NaN, 0, 0, 5)).toEqual([]);
    expect(prefabs.repairNear(0, 0, 0, NaN, 10)).toEqual([]);
    expect(prefabs.repairNear(0, 0, 0, 5, 0)).toEqual([]);
    expect(prefabs.nearestDamaged(NaN, NaN, NaN, 10)).toBeNull();
    expect(prefabs.integrity(999)).toBe(1);
    expect(prefabs.focusDamaged(NaN, 0, 0, 12, 20)).toBeNull();
  });

  it('focusDamaged prefers the prefab with the most damage near the player / aim point', () => {
    const world = new VoxelWorld(64, 32, 64);
    const prefabs = new PrefabRegistry(world);
    world.fill(10, 5, 10, 12, 7, 12, BlockId.Stone);
    const small = prefabs.register('Lantern Post', { x: 10, y: 5, z: 10 }, { x: 12, y: 7, z: 12 });
    world.fill(16, 5, 8, 26, 12, 14, BlockId.Plaster);
    const big = prefabs.register('Big Hall', { x: 16, y: 5, z: 8 }, { x: 26, y: 12, z: 14 });
    expect(prefabs.focusDamaged(11, 6, 11, 12, 20)).toBeNull();

    // One chipped voxel right next to the player, a real crater a few blocks away.
    world.setBlock(11, 6, 12, BlockId.Air);
    world.carveSphere(20, 8, 11, 3);
    expect(prefabs.prefabs[small.id].missingVoxels).toBe(1);
    expect(prefabs.prefabs[big.id].missingVoxels).toBeGreaterThan(20);
    // plain nearest picks the chipped post; the focus query picks the hall
    expect(prefabs.nearestDamaged(11.5, 6.5, 13.5, 20)?.name).toBe('Lantern Post');
    expect(prefabs.focusDamaged(11.5, 6.5, 13.5, 12, 20)?.name).toBe('Big Hall');
    // aiming at the post makes its single voxel count more, but the crater still dominates
    expect(prefabs.focusDamaged(11.5, 6.5, 13.5, 12, 20, { x: 11.5, y: 6.5, z: 12.5 }, 2)?.name).toBe('Big Hall');
    // out of the focus radius it falls back to the nearest damaged prefab within fallbackDist
    expect(prefabs.focusDamaged(11.5, 6.5, 13.5, 2, 20)?.name).toBe('Lantern Post');
    expect(prefabs.focusDamaged(60, 30, 60, 2, 5)).toBeNull();
    // once the hall is repaired the post is all that is left
    prefabs.repairNear(20, 8, 11, 8, 1000);
    expect(prefabs.focusDamaged(11.5, 6.5, 13.5, 12, 20)?.name).toBe('Lantern Post');
  });
});

// ============================================================================ town

function buildTown(): { world: VoxelWorld; prefabs: PrefabRegistry; landmarks: TownLandmarks } {
  const world = new VoxelWorld(128, 64, 128);
  const prefabs = new PrefabRegistry(world);
  const landmarks = generateTown(world, prefabs);
  return { world, prefabs, landmarks };
}

describe('town generator', () => {
  const town = buildTown();

  it('is deterministic', () => {
    const again = buildTown();
    expect(worldsEqual(town.world.snapshot(), again.world.snapshot())).toBe(true);
    expect(again.prefabs.prefabs.map((p) => p.name)).toEqual(town.prefabs.prefabs.map((p) => p.name));
    expect(again.landmarks.spawn.equals(town.landmarks.spawn)).toBe(true);
    expect(again.landmarks.rooftopSpot.equals(town.landmarks.rooftopSpot)).toBe(true);
  });

  it('registers plenty of named prefabs, all pristine', () => {
    const list = town.prefabs.prefabs;
    expect(list.length).toBeGreaterThanOrEqual(12);
    const names = list.map((p) => p.name);
    expect(new Set(names).size).toBe(names.length);
    for (const n of ['Jade Cloud Pavilion', 'Crane Watchtower', 'Drunken Crane Inn', 'Moon Bridge', 'Dojo West Wall', 'Plaza Stones']) {
      expect(names).toContain(n);
    }
    for (const p of list) {
      expect(p.totalVoxels).toBeGreaterThan(0);
      expect(p.missingVoxels).toBe(0);
    }
    expect(town.prefabs.totalMissing()).toBe(0);
    // Every non-air, non-bedrock voxel in town is owned by some prefab => everything is repairable.
    let unowned = 0;
    const w = town.world;
    for (let y = 1; y < w.sizeY; y++)
      for (let z = 0; z < w.sizeZ; z++)
        for (let x = 0; x < w.sizeX; x++) if (w.getBlock(x, y, z) !== BlockId.Air && !town.prefabs.prefabAt(x, y, z)) unowned++;
    expect(unowned).toBe(0);
  });

  it('places landmarks on free cells with solid ground below', () => {
    const { world, landmarks: lm } = town;
    const grounded = { spawn: lm.spawn, plazaCenter: lm.plazaCenter, dojoCenter: lm.dojoCenter, orbSpot: lm.orbSpot, fireMasterSpot: lm.fireMasterSpot, skyMasterSpot: lm.skyMasterSpot, rooftopSpot: lm.rooftopSpot };
    for (const [name, p] of Object.entries(grounded)) {
      expect(Number.isFinite(p.x + p.y + p.z), name).toBe(true);
      // the player AABB (0.6 x 1.8) fits
      expect(world.boxIntersectsSolid(p.x - 0.3, p.y, p.z - 0.3, p.x + 0.3, p.y + 1.8, p.z + 0.3), `${name} is free`).toBe(false);
      expect(world.isSolidAt(p.x, p.y - 0.5, p.z), `${name} has ground`).toBe(true);
    }
    for (const p of [lm.overviewEye, lm.mainPavilionCenter]) {
      expect(world.isSolidAt(p.x, p.y, p.z)).toBe(false);
      expect(world.inBounds(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z))).toBe(true);
    }
    expect(lm.spawn.y).toBe(GROUND_Y + 1);
    expect(lm.rooftopSpot.y).toBeGreaterThan(GROUND_Y + 8);
    expect(lm.overviewEye.y).toBeGreaterThan(30);
    // masters have clear line of sight to each other and to the dojo centre (chest height)
    const eye = 1.2;
    const spots = [lm.orbSpot, lm.fireMasterSpot, lm.skyMasterSpot, lm.dojoCenter];
    for (const a of spots) for (const b of spots) expect(world.lineOfSight(a.x, a.y + eye, a.z, b.x, b.y + eye, b.z)).toBe(true);
    // the dojo ring holds the masters and stops at the courtyard wall: the plaza, the spawn and
    // the street cells just outside the wall are all out of it
    for (const p of [lm.orbSpot, lm.fireMasterSpot, lm.skyMasterSpot, lm.dojoCenter]) expect(inRing(p, lm.dojoCenter, lm.dojoHalf.x, lm.dojoHalf.z)).toBe(true);
    for (const p of [lm.spawn, lm.plazaCenter, lm.mainPavilionCenter]) expect(inRing(p, lm.dojoCenter, lm.dojoHalf.x, lm.dojoHalf.z)).toBe(false);
    for (const [dx, dz] of [[lm.dojoHalf.x + 1.5, 0], [-lm.dojoHalf.x - 1.5, 0], [0, lm.dojoHalf.z + 1.5], [0, -lm.dojoHalf.z - 1.5]]) {
      const out = lm.dojoCenter.clone();
      out.x += dx;
      out.z += dz;
      expect(inRing(out, lm.dojoCenter, lm.dojoHalf.x, lm.dojoHalf.z)).toBe(false);
    }
    // the spawn looks north (-Z, yaw 0) at the main pavilion across open plaza
    expect(lm.spawnYaw).toBe(0);
    expect(lm.mainPavilionCenter.z).toBeLessThan(lm.spawn.z);
    expect(world.lineOfSight(lm.spawn.x, lm.spawn.y + 1.55, lm.spawn.z, lm.spawn.x, lm.spawn.y + 1.55, lm.spawn.z - 8)).toBe(true);
  });

  it('contains lanterns, water and tall buildings', () => {
    const { world } = town;
    let lanterns = 0, spirit = 0, water = 0, maxY = 0;
    for (let y = 1; y < world.sizeY; y++)
      for (let z = 0; z < world.sizeZ; z++)
        for (let x = 0; x < world.sizeX; x++) {
          const id = world.getBlock(x, y, z);
          if (id === BlockId.Lantern) lanterns++;
          else if (id === BlockId.SpiritLantern) spirit++;
          else if (id === BlockId.Water) water++;
          if (id !== BlockId.Air && SOLID[id] && y > maxY) maxY = y;
        }
    expect(lanterns).toBeGreaterThanOrEqual(60);
    expect(lanterns + spirit).toBeLessThanOrEqual(200);
    expect(spirit).toBeGreaterThanOrEqual(4);
    expect(water).toBeGreaterThan(200);
    expect(maxY).toBeGreaterThan(GROUND_Y + 22); // the watchtower
    expect(maxY).toBeLessThan(world.sizeY - 4);
  });

  it('meshes every town chunk with finite data and a sane quad budget', () => {
    const { world } = town;
    let quads = 0, naiveFaces = 0;
    for (let cy = 0; cy < world.chunksY; cy++)
      for (let cz = 0; cz < world.chunksZ; cz++)
        for (let cx = 0; cx < world.chunksX; cx++) {
          const m = meshChunk(world, cx, cy, cz);
          expect(allFinite(m.opaque)).toBe(true);
          expect(allFinite(m.water)).toBe(true);
          quads += m.opaque.quadCount + m.water.quadCount;
          naiveFaces += meshSurfaceArea(m.opaque);
        }
    expect(quads).toBeGreaterThan(1000);
    expect(quads).toBeLessThan(naiveFaces * 0.75); // greedy merging pays off on the real town
    expect(quads * 2).toBeLessThan(600_000); // triangles
  });

  it('a rocket crater in the main pavilion is fully repairable with the hammer', () => {
    const { world, prefabs, landmarks: lm } = buildTown();
    const snap = world.snapshot();
    const c = lm.mainPavilionCenter;
    const removed = world.carveSphere(c.x, c.y, c.z + 8, 5);
    expect(removed.length).toBeGreaterThan(50);
    const near = prefabs.nearestDamaged(c.x, c.y, c.z + 8, 20);
    expect(near?.name).toBe('Jade Cloud Pavilion');
    expect(prefabs.integrity(near!.id)).toBeLessThan(1);
    let guard = 0;
    while (prefabs.totalMissing() > 0 && guard++ < 1000) prefabs.repairNear(c.x, c.y, c.z + 8, 9, 24);
    expect(prefabs.totalMissing()).toBe(0);
    expect(prefabs.integrity(near!.id)).toBe(1);
    expect(worldsEqual(world.snapshot(), snap)).toBe(true);
  });
});

describe('chunk store, seen from outside', () => {
  it('a new world is a bedrock layer under uniform air, and holds one chunk layer of bytes', () => {
    const w = new VoxelWorld(64, 48, 32);
    expect([w.chunksX, w.chunksY, w.chunksZ]).toEqual([4, 3, 2]);
    expect(w.chunkCount).toBe(24);
    const s = w.stats();
    expect(s).toMatchObject({ chunks: 24, uniform: 16, dense: 8, frozen: 0, edited: 0, pristineBytes: 0 });
    expect(s.residentBytes).toBe(8 * CHUNK_SIZE ** 3);
    expect('data' in w).toBe(false); // the flat array is gone: getBlock / setBlock and the bulk API only
    expect(w.sealed).toBe(false);
  });

  it('index() is still the canonical key: x + z * sizeX + y * sizeX * sizeZ, read back by getBlockByIndex', () => {
    const w = new VoxelWorld(64, 48, 32);
    expect(w.index(0, 0, 0)).toBe(0);
    expect(w.index(5, 0, 0)).toBe(5);
    expect(w.index(0, 0, 3)).toBe(3 * 64);
    expect(w.index(0, 7, 0)).toBe(7 * 64 * 32);
    expect(w.index(63, 47, 31)).toBe(64 * 48 * 32 - 1);
    w.setBlock(21, 33, 17, BlockId.Lantern);
    expect(w.getBlockByIndex(w.index(21, 33, 17))).toBe(BlockId.Lantern);
    expect(w.getBlockByIndex(w.index(20, 33, 17))).toBe(BlockId.Air);
    expect(w.getBlockByIndex(w.index(9, 0, 9))).toBe(BlockId.Bedrock);
    expect(w.chunkCoords(w.chunkKey(3, 2, 1))).toEqual({ cx: 3, cy: 2, cz: 1 });
  });

  it('the town meshes to the same quads from frozen chunks as from dense ones', () => {
    const { world } = buildTown();
    const meshAll = (): number[] => {
      const out: number[] = [];
      for (let cy = 0; cy < world.chunksY; cy++)
        for (let cz = 0; cz < world.chunksZ; cz++)
          for (let cx = 0; cx < world.chunksX; cx++) {
            const m = meshChunk(world, cx, cy, cz);
            let h = m.opaque.quadCount * 31 + m.water.quadCount;
            for (let i = 0; i < m.opaque.positions.length; i++) h = (Math.imul(h, 16777619) ^ (m.opaque.positions[i] * 16)) >>> 0;
            for (let i = 0; i < m.opaque.colors.length; i++) h = (Math.imul(h, 16777619) ^ (m.opaque.colors[i] * 255)) >>> 0;
            out.push(h);
          }
      return out;
    };
    const dense = meshAll();
    const hash = world.hash();
    world.freezeAfterSweeps = 0;
    for (let n = 0; n < world.chunkCount; n++) world.sweep(() => false, 8);
    expect(world.stats().dense).toBe(0);
    expect(world.stats().frozen).toBeGreaterThan(20);
    expect(meshAll()).toEqual(dense);
    expect(world.hash()).toBe(hash);
  });
});
