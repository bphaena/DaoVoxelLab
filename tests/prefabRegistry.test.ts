/**
 * PrefabRegistry with per-chunk ownership tables against the dense implementation it replaced.
 *
 * `DensePrefabRegistry` is the old registry (two world-sized arrays, a flat scan in `resync`).
 * Two identical regions are generated, one per registry, and then put through the same
 * registrations, releases, craters, repairs and resets; every answer must match, including the
 * ORDER voxels come back in, because the builders' "lowest first" work order depends on it.
 */
import { describe, expect, it } from 'vitest';
import { findPlot } from '../src/npc/society/plots';
import { BlockId } from '../src/voxel/blocks';
import { ALL_PREFABS, registerStamp, rotatedDims, stampBlueprint, surfaceOriginY, type PrefabBlueprint, type PrefabStamp } from '../src/voxel/prefabs';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { generateRegion } from '../src/voxel/RegionGenerator';
import { MEADOWS } from '../src/voxel/Terrain';
import { VoxelWorld } from '../src/voxel/VoxelWorld';
import type { IPrefabRegistry, PrefabInfo } from '../src/types';
import { DensePrefabRegistry } from './helpers/densePrefabRegistry';
import { lcg } from './helpers/npcWorld';

interface Side<R extends IPrefabRegistry> { world: VoxelWorld; reg: R }

function region<R extends IPrefabRegistry>(make: (w: VoxelWorld) => R): Side<R> {
  const world = new VoxelWorld(256, 64, 256);
  const reg = make(world);
  generateRegion(world, reg);
  return { world, reg };
}

/** The chunked registry's missing sets, in iteration order. */
function missingOf(reg: PrefabRegistry): number[][] {
  return (reg as unknown as { missing: Set<number>[] }).missing.map((s) => [...s]);
}

function expectSameState(a: Side<PrefabRegistry>, b: Side<DensePrefabRegistry>): void {
  expect(a.world.hash()).toBe(b.world.hash());
  expect(a.reg.prefabs).toEqual(b.reg.prefabs);
  expect(a.reg.totalMissing()).toBe(b.reg.totalMissing());
  expect(missingOf(a.reg)).toEqual(b.reg.missing.map((s) => [...s]));
  for (const p of a.reg.prefabs) expect(a.reg.integrity(p.id)).toBe(b.reg.integrity(p.id));
}

function expectSameOwnership(a: Side<PrefabRegistry>, b: Side<DensePrefabRegistry>): void {
  const w = a.world;
  for (let y = 0; y < w.sizeY; y++)
    for (let z = 0; z < w.sizeZ; z++)
      for (let x = 0; x < w.sizeX; x++) {
        const pa = a.reg.prefabAt(x, y, z), pb = b.reg.prefabAt(x, y, z);
        if ((pa ? pa.id : -1) !== (pb ? pb.id : -1) || a.reg.blueprintAt(x, y, z) !== b.reg.blueprintAt(x, y, z)) {
          throw new Error(`ownership differs at ${x},${y},${z}`);
        }
      }
}

const centre = (p: PrefabInfo): [number, number, number] => [(p.min.x + p.max.x) / 2, (p.min.y + p.max.y) / 2, (p.min.z + p.max.z) / 2];

describe('PrefabRegistry (chunked) vs the dense oracle on the generated region', () => {
  const a = region((w) => new PrefabRegistry(w));
  const b = region((w) => new DensePrefabRegistry(w));
  const both = <T>(fn: (s: Side<IPrefabRegistry>) => T): [T, T] => [fn(a), fn(b)];
  const same = <T>(fn: (s: Side<IPrefabRegistry>) => T): T => {
    const [x, y] = both(fn);
    expect(x).toEqual(y);
    return x;
  };
  const rnd = lcg(808);

  it('registers the same prefabs with the same ownership, and allocates tables only where prefabs stand', () => {
    expect(a.reg.prefabs.length).toBeGreaterThan(100);
    expectSameState(a, b);
    expect(a.reg.totalMissing()).toBe(0);
    expectSameOwnership(a, b);
    const tables = (a.reg as unknown as { owner: (Uint16Array | undefined)[] }).owner.filter((t) => t !== undefined).length;
    expect(tables).toBeGreaterThan(20);
    expect(tables).toBeLessThan(a.world.chunkCount * 0.5);
    // Out of bounds is nobody's.
    for (const [x, y, z] of [[-1, 5, 5], [5, -1, 5], [5, 64, 5], [256, 5, 5], [5, 5, 256], [NaN, 5, 5]]) {
      expect(a.reg.prefabAt(x, y, z)).toBe(null);
      expect(a.reg.blueprintAt(x, y, z)).toBe(BlockId.Air);
      a.reg.release(x, y, z);
    }
  });

  it('tracks crater damage identically (missing sets in the same order)', () => {
    for (let n = 0; n < 60; n++) {
      const p = a.reg.prefabs[Math.floor(rnd() * a.reg.prefabs.length)];
      const [cx, cy, cz] = centre(p);
      const x = cx + (rnd() - 0.5) * 10, y = cy + (rnd() - 0.5) * 6, z = cz + (rnd() - 0.5) * 10, r = 1.5 + rnd() * 5;
      same((s) => s.world.carveSphere(x, y, z, r));
    }
    expect(a.reg.totalMissing()).toBeGreaterThan(2000);
    expectSameState(a, b);
  });

  it('answers the damage queries identically', () => {
    for (let n = 0; n < 150; n++) {
      const x = rnd() * 256, y = 8 + rnd() * 40, z = rnd() * 256, radius = 2 + rnd() * 30;
      const limit = rnd() < 0.5 ? undefined : 1 + Math.floor(rnd() * 40);
      same((s) => s.reg.missingNear(x, y, z, radius, limit));
      same((s) => s.reg.nearestDamaged(x, y, z, radius + 4));
      const id = Math.floor(rnd() * a.reg.prefabs.length);
      same((s) => s.reg.nearestMissing(id, x, y, z));
    }
    // Everything missing, in one ordered list.
    expect(same((s) => s.reg.missingNear(128, 32, 128, 1e4)).length).toBe(a.reg.totalMissing());
    same((s) => (s.reg as PrefabRegistry).findByName(a.reg.prefabs[7].name));
  });

  it('repairs identically: near a point, one prefab at a time, around a body in the way', () => {
    for (let n = 0; n < 80; n++) {
      const x = rnd() * 256, y = 8 + rnd() * 40, z = rnd() * 256;
      const avoid = rnd() < 0.4 ? { minX: x - 1, minY: y - 2, minZ: z - 1, maxX: x + 1, maxY: y + 2, maxZ: z + 1 } : undefined;
      same((s) => s.reg.repairNear(x, y, z, 15, 1 + Math.floor(n / 4), avoid));
    }
    const damaged = a.reg.prefabs.filter((p) => p.missingVoxels > 0);
    expect(damaged.length).toBeGreaterThan(5);
    for (const p of damaged.slice(0, 12)) {
      const [x, y, z] = centre(p);
      const avoid = { minX: x - 2, minY: y - 3, minZ: z - 2, maxX: x + 2, maxY: y + 3, maxZ: z + 2 };
      same((s) => s.reg.repairPrefab(p.id, 7));
      same((s) => s.reg.repairPrefab(p.id, 9, avoid));
      same((s) => s.reg.repairPrefab(p.id, Infinity, avoid));
    }
    same((s) => s.reg.repairPrefab(9999, 5));
    expectSameState(a, b);
  });

  it('first registered wins an overlap; release and re-register behave the same', () => {
    const before = a.reg.prefabs.length;
    const town = a.reg.prefabs.filter((p) => p.kind !== 'wild').slice(0, 6);
    for (const p of town) {
      // A box that swallows the building and its surroundings: it only gets what nobody owns.
      const min = { x: p.min.x - 5, y: Math.max(1, p.min.y - 3), z: p.min.z - 5 }, max = { x: p.max.x + 5, y: p.max.y + 3, z: p.max.z + 5 };
      const made = same((s) => s.reg.register(`Overlap ${p.id}`, min, max, 'wild'));
      expect(made.id).toBeGreaterThanOrEqual(before);
      const [x, y, z] = centre(p);
      // Release a slab through the middle of the older prefab, then register over the hole.
      for (let dz = -2; dz <= 2; dz++) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) both((s) => s.reg.release(Math.floor(x) + dx, Math.floor(y) + dy, Math.floor(z) + dz));
      same((s) => s.reg.register(`Patch ${p.id}`, { x: Math.floor(x) - 3, y: Math.floor(y) - 3, z: Math.floor(z) - 3 }, { x: Math.floor(x) + 3, y: Math.floor(y) + 3, z: Math.floor(z) + 3 }));
    }
    // Boxes that hang off the world, or miss it entirely, are clamped the same way.
    same((s) => s.reg.register('Edge', { x: -9, y: -4, z: 250 }, { x: 6, y: 30, z: 300 }, 'wild'));
    expect(a.reg.prefabs.length).toBe(before + town.length * 2 + 1);
    expectSameState(a, b);
    expectSameOwnership(a, b);
    for (let n = 0; n < 40; n++) {
      const p = a.reg.prefabs[before + Math.floor(rnd() * (a.reg.prefabs.length - before))];
      const [cx, cy, cz] = centre(p);
      const r = 2 + rnd() * 5;
      same((s) => s.world.carveSphere(cx + 1, cy, cz, r));
    }
    expectSameState(a, b);
    same((s) => s.reg.missingNear(128, 32, 128, 1e4));
  });

  it('resync after a listener-bypassing restore rebuilds the same sets in the same order', () => {
    expect(a.reg.totalMissing()).toBeGreaterThan(0);
    // Part of the map goes back to pristine behind the registries' backs.
    const min = { x: 90, y: 0, z: 90 }, max = { x: 150, y: 63, z: 150 };
    same((s) => s.world.restoreBox(min, max));
    both((s) => (s.reg as PrefabRegistry).resync());
    expectSameState(a, b);
    same((s) => s.reg.missingNear(128, 32, 128, 1e4, 500));
    // More damage, then the whole world.
    for (let n = 0; n < 30; n++) {
      const x = 60 + rnd() * 140, y = 20 + rnd() * 20, z = 60 + rnd() * 140;
      same((s) => s.world.carveSphere(x, y, z, 5));
    }
    expectSameState(a, b);
    same((s) => s.reg.repairAll());
    expect(a.reg.totalMissing()).toBe(0);
    for (let n = 0; n < 10; n++) same((s) => s.world.carveSphere(100 + n * 6, 26, 120, 5));
    same((s) => s.world.restoreBox({ x: 0, y: 0, z: 0 }, { x: 255, y: 63, z: 255 }));
    both((s) => (s.reg as PrefabRegistry).resync());
    expectSameState(a, b);
    // What is still "missing" is exactly where a later prefab's blueprint differs from pristine
    // (the released-and-patched holes were intact at registration, so: nothing).
    expect(a.reg.totalMissing()).toBe(0);
  });
});

describe('a building raised after generation survives a reset', () => {
  /** What the Chief's Desk does: stake the plan out on a meadow, register it, take the blocks away. */
  function commission(world: VoxelWorld, reg: IPrefabRegistry, bp: PrefabBlueprint, meadow = 0): { stamp: PrefabStamp; info: PrefabInfo } {
    const dims = rotatedDims(bp.dims, 0);
    const taken = reg.prefabs.filter((p) => p.kind !== 'wild').map((p) => ({ x0: p.min.x, z0: p.min.z, x1: p.max.x, z1: p.max.z }));
    const at = findPlot(MEADOWS[meadow], dims.x, dims.z, taken, { x: 128, z: 120 });
    if (!at) throw new Error('no plot');
    const stamp = stampBlueprint(world, bp, { x: at.x, y: surfaceOriginY(world, bp, at.x, at.z, 0), z: at.z }, 0);
    const info = registerStamp(reg, world, stamp, bp.name);
    return { stamp, info };
  }
  const blank = (world: VoxelWorld, stamp: PrefabStamp): void => {
    const layer = world.sizeX * world.sizeZ;
    for (const i of stamp.voxels.keys()) {
      const y = Math.floor(i / layer), rem = i - y * layer, z = Math.floor(rem / world.sizeX);
      world.setBlock(rem - z * world.sizeX, y, z, BlockId.Air);
    }
  };
  const xyz = (world: VoxelWorld, i: number): [number, number, number] => {
    const layer = world.sizeX * world.sizeZ;
    const y = Math.floor(i / layer), rem = i - y * layer, z = Math.floor(rem / world.sizeX);
    return [rem - z * world.sizeX, y, z];
  };
  /** Surface plans with rooms (carved cells) that a village could order. */
  const plans = ALL_PREFABS.filter((bp) => bp.placement !== 'underground' && bp.dims.x <= 20 && bp.dims.z <= 20).slice(0, 3);

  it('reset = pristine restore + resync + rebuildFrom: finished and half-built commissions stand complete, the rest of the world is as generated', () => {
    expect(plans.length).toBe(3);
    const { world, reg } = region((w) => new PrefabRegistry(w));
    const generated = reg.prefabs.length;
    const pristineHash = world.hash();

    // Two buildings on the North Meadow, one on the South: the first finished, the others not.
    const done = commission(world, reg, plans[0], 0);
    const half = commission(world, reg, plans[1], 0);
    const lot = commission(world, reg, plans[2], 3);
    expect(reg.prefabs.length).toBe(generated + 3);
    expect(done.stamp.carved.length + half.stamp.carved.length + lot.stamp.carved.length).toBeGreaterThan(0);
    blank(world, half.stamp);
    blank(world, lot.stamp);
    expect(reg.integrity(lot.info.id)).toBe(0);
    reg.repairPrefab(half.info.id, Math.floor(half.stamp.voxels.size / 2));
    expect(reg.integrity(half.info.id)).toBeGreaterThan(0.3);
    expect(reg.integrity(half.info.id)).toBeLessThan(0.7);

    // The reference: a fresh region with the same three buildings stamped whole.
    const ref = region((w) => new PrefabRegistry(w));
    for (const [bp, m] of [[plans[0], 0], [plans[1], 0], [plans[2], 3]] as const) commission(ref.world, ref.reg, bp, m);
    const builtHash = ref.world.hash();
    expect(builtHash).not.toBe(pristineHash);

    // Play happens: craters in town, in the finished building, and in the half-built one.
    world.carveSphere(128, 30, 120, 8);
    world.carveSphere((done.info.min.x + done.info.max.x) / 2, done.info.min.y + 2, (done.info.min.z + done.info.max.z) / 2, 6);
    world.carveSphere(half.info.min.x, half.info.min.y + 1, half.info.min.z, 5);
    expect(reg.integrity(done.info.id)).toBeLessThan(1);

    // ---- what `resetTown` does
    const changed = world.restoreBox({ x: 0, y: 0, z: 0 }, { x: world.sizeX - 1, y: world.sizeY - 1, z: world.sizeZ - 1 });
    expect(changed).toBeGreaterThan(0);
    expect(world.hash()).toBe(pristineHash); // the meadow has swallowed all three
    reg.resync();
    expect(reg.integrity(done.info.id)).toBeLessThan(1);
    for (let id = 0; id < generated; id++) if (reg.prefabs[id].missingVoxels !== 0) throw new Error(`${reg.prefabs[id].name} damaged after restore`);
    expect(reg.rebuildFrom(generated)).toBeGreaterThan(0);

    expect(world.hash()).toBe(builtHash);
    expect(reg.totalMissing()).toBe(0);
    for (const c of [done, half, lot]) {
      expect(reg.integrity(c.info.id)).toBe(1);
      for (const [i, id] of c.stamp.voxels) if (world.getBlockByIndex(i) !== id) throw new Error(`${c.info.name}: voxel ${xyz(world, i)} not rebuilt`);
      for (const i of c.stamp.carved) if (world.getBlockByIndex(i) !== BlockId.Air) throw new Error(`${c.info.name}: room cell ${xyz(world, i)} is filled in`);
    }
    // A second reset (nothing new built) lands in the same place.
    world.carveSphere(lot.info.min.x + 2, lot.info.min.y + 2, lot.info.min.z + 2, 4);
    world.restoreBox({ x: 0, y: 0, z: 0 }, { x: world.sizeX - 1, y: world.sizeY - 1, z: world.sizeZ - 1 });
    reg.resync();
    reg.rebuildFrom(generated);
    expect(world.hash()).toBe(builtHash);
    expect(reg.totalMissing()).toBe(0);
  });

  it('rebuild never empties a cell another prefab owns, and ignores unknown ids', () => {
    const { world, reg } = region((w) => new PrefabRegistry(w));
    const c = commission(world, reg, plans[0], 0);
    expect(reg.rebuild(c.info.id)).toBe(0); // standing already
    expect(reg.rebuild(9999)).toBe(0);
    expect(reg.rebuildFrom(reg.prefabs.length)).toBe(0);
    // A later structure claims one of the room cells (a table, say).
    const cell = c.stamp.carved.find((i) => reg.prefabAt(...xyz(world, i)) === null);
    expect(cell).toBeDefined();
    const [x, y, z] = xyz(world, cell!);
    world.setBlock(x, y, z, BlockId.WoodPlank);
    const table = reg.register('Table', { x, y, z }, { x, y, z });
    expect(reg.prefabAt(x, y, z)?.id).toBe(table.id);
    expect(reg.rebuild(c.info.id)).toBe(0);
    expect(world.getBlock(x, y, z)).toBe(BlockId.WoodPlank);
    // A stamp registered while generating (world not yet sealed) keeps no carve list: generation's
    // own buildings are part of the pristine world.
    const fresh = new VoxelWorld(256, 64, 256);
    const freshReg = new PrefabRegistry(fresh);
    fresh.fillRaw(0, 1, 0, 255, 20, 255, BlockId.Stone);
    const s = stampBlueprint(fresh, plans[0], { x: 40, y: 21, z: 40 }, 0);
    const info = registerStamp(freshReg, fresh, s);
    expect((freshReg as unknown as { carved: Map<number, number[]> }).carved.has(info.id)).toBe(false);
  });
});
