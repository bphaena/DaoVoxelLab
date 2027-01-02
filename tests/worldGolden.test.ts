/**
 * Golden hashes of the generated world.
 *
 * The three constants were recorded from the flat-array VoxelWorld BEFORE the chunk store
 * replaced it, and must never change as a side effect of a storage or generator refactor:
 * the same seed has to give the same voxels. A deliberate change to what the region looks like
 * re-records them in the same commit and says so.
 *
 * Re-recorded for the spatial standard pass (Emerald Hollow's own buildings grown to five-clear
 * ceilings and 3 x 4 doorways: taller storeys, a larger court, inn, watchtower and craft row).
 * Before that pass: 852728404 / 1836577666 / 3683398453.
 *
 * Re-recorded for the Siege Yard (four 5 x 4 target walls south-east of the Dojo, each on a
 * fortress-stone footing with a marker stele behind it: 146 voxels at x 183..207, y 8..16,
 * z 146..147, and nothing else; four more prefabs, 140 -> 144).
 * Before the yard: 994952505 / 1510529681 / 3985222958.
 *
 * Re-recorded for loose props (GOLDEN_WORLD and GOLDEN_EMERALD_CORE only): the small table and
 * the barrel in the inn, and the crate and barrel in the forge and in the barn, each lay one
 * Barrier voxel where they stand (six voxels at y 10: 76,102 / 76,113 / 159,172 / 159,173 /
 * 120,170 / 120,171). With those six voxels cleared the hashes are the ones before. The stools
 * lay none, and the pre-nodes hash is untouched. Before: 2235203363 / 3269772735.
 *
 * Re-recorded for M2 step A3, more kickable props (GOLDEN_WORLD and GOLDEN_EMERALD_CORE only):
 * three floor jars at the inn's wine rack and two crates beside the notice board each lay one
 * Barrier voxel where they stand. Five voxels and nothing else:
 *   y 10: 73,103 / 73,108 / 74,108     (`wine_jar`, Drunken Crane Inn)
 *   y  9: 142,107 / 143,107            (`wooden_crate`, Needs Board)
 * With those five cleared the hashes are the ones before (`A3_BARRIERS`, asserted below). The
 * two new stools lay none; the tea tables and the bonsai only became movable and keep the cells
 * they had; the pre-nodes hash is untouched. Before: 1889062483 / 909318783.
 */
import { describe, expect, it } from 'vitest';
import { BlockId } from '../src/voxel/blocks';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { generateRegion } from '../src/voxel/RegionGenerator';
import { VoxelWorld } from '../src/voxel/VoxelWorld';
import { buildRealm } from './helpers/realmWorld';
import { hashBox, hashBytes, hashWorld } from './helpers/worldHash';

/** FNV-1a of every voxel of the 256 x 64 x 256 region, in y, z, x order. */
const GOLDEN_WORLD = 3516345611;
/** The Emerald Hollow core: the box x 0..236, y 0..63, z 0..240. */
const GOLDEN_EMERALD_CORE = 3943562343;
/** The same box before resource nodes (ore, crystal, crops) and furniture were written. */
const GOLDEN_EMERALD_CORE_PRE_NODES = 2245048744;
/** The two hashes before M2 step A3, and the Barrier voxels A3 added (x, y, z): see the header. */
const GOLDEN_WORLD_BEFORE_A3 = 1889062483;
const GOLDEN_EMERALD_CORE_BEFORE_A3 = 909318783;
const A3_BARRIERS: readonly (readonly [number, number, number])[] = [[73, 10, 103], [73, 10, 108], [74, 10, 108], [142, 9, 107], [143, 9, 107]];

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

  it('A3 added five Barrier voxels and nothing else: cleared, the hashes are the ones before it', () => {
    const before = new VoxelWorld(256, 64, 256);
    generateRegion(before, new PrefabRegistry(before));
    for (const [x, y, z] of A3_BARRIERS) {
      expect(before.getBlock(x, y, z), `${x},${y},${z}`).toBe(BlockId.Barrier);
      before.setBlock(x, y, z, BlockId.Air);
    }
    expect(before.hash()).toBe(GOLDEN_WORLD_BEFORE_A3);
    expect(hashBox(before, 0, 0, 0, 236, 63, 240)).toBe(GOLDEN_EMERALD_CORE_BEFORE_A3);
  });

  it('generation is deterministic and registers the same prefabs each time', () => {
    const again = new VoxelWorld(256, 64, 256);
    const reg = new PrefabRegistry(again);
    generateRegion(again, reg);
    expect(again.hash()).toBe(GOLDEN_WORLD);
    expect(reg.prefabs).toEqual(prefabs.prefabs);
    expect(prefabs.prefabs.length).toBe(144);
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

/**
 * The realm is one wider world with Emerald Hollow where it always stood. Its core box is the
 * standalone region's, voxel for voxel, except under the things the realm deliberately adds
 * there: the first stretch of the Trade Road and the caravan yard.
 */
describe('Emerald Hollow inside the realm', () => {
  const CORE = { x1: 236, y1: 63, z1: 240 };
  let afterSite = -1, coreBeforeNodes = -1;
  const realm = buildRealm({
    afterEmeraldSite: (w) => { afterSite = hashBox(w, 0, 0, 0, CORE.x1, CORE.y1, CORE.z1); },
    beforeNodes: (w) => { coreBeforeNodes = hashBox(w, 0, 0, 0, CORE.x1, CORE.y1, CORE.z1); },
  });
  const alone = new VoxelWorld(256, 64, 256);
  generateRegion(alone, new PrefabRegistry(alone));

  it('terrain and site stages give GOLDEN_EMERALD_CORE_PRE_NODES before the road and the yard', () => {
    expect(afterSite).toBe(GOLDEN_EMERALD_CORE_PRE_NODES);
    // The road and the yard do change the box: the hooks are not looking at the same world twice.
    expect(coreBeforeNodes).not.toBe(GOLDEN_EMERALD_CORE_PRE_NODES);
  });

  it('the finished core differs from GOLDEN_EMERALD_CORE only under the Trade Road and the caravan yard', () => {
    const { world, m } = realm;
    expect(hashBox(alone, 0, 0, 0, CORE.x1, CORE.y1, CORE.z1)).toBe(GOLDEN_EMERALD_CORE);
    const yard = m.home.layout.caravanYard!.rect;
    const apron = m.home.caravanYard!.forecourt!;
    const sx = world.sizeX;
    const within = (r: { x0: number; z0: number; x1: number; z1: number }, x: number, z: number): boolean => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
    const masked = (x: number, z: number): boolean => m.road.footprint.has(x + z * sx) || within(yard, x, z) || within(apron, x, z);
    // The apron is the few cells between the yard's door and the South Road.
    expect((apron.x1 - apron.x0 + 1) * (apron.z1 - apron.z0 + 1)).toBeLessThanOrEqual(24);
    let maskedColumns = 0, changedColumns = 0;
    for (let z = 0; z <= CORE.z1; z++)
      for (let x = 0; x <= CORE.x1; x++) {
        const mask = masked(x, z);
        if (mask) maskedColumns++;
        let same = true;
        for (let y = 0; y <= CORE.y1; y++) if (world.getBlock(x, y, z) !== alone.getBlock(x, y, z)) same = false;
        if (!same && !mask) throw new Error(`the realm changed Emerald Hollow's column ${x},${z} outside the road and the yard`);
        if (!same) changedColumns++;
      }
    // The mask is those two footprints and nothing more: the yard's 13 x 19 plot, the road from
    // the South Gate to where it leaves the box, its shoulders and two waypoint markers.
    const yardColumns = (yard.x1 - yard.x0 + 1) * (yard.z1 - yard.z0 + 1);
    expect(maskedColumns).toBeGreaterThan(yardColumns);
    expect(maskedColumns).toBeLessThan(yardColumns + 700);
    expect(changedColumns).toBeGreaterThan(200);
    // Every masked column is by the road or in the yard.
    const road = m.road.centre;
    for (let z = 0; z <= CORE.z1; z++)
      for (let x = 0; x <= CORE.x1; x++) {
        if (!m.road.footprint.has(x + z * sx)) continue;
        let near = Infinity;
        for (const c of road) near = Math.min(near, Math.hypot(c.x - x, c.z - z));
        expect(near, `footprint column ${x},${z}`).toBeLessThan(14);
      }
  });

  it('generates the same realm every time', () => {
    const again = buildRealm();
    expect(again.world.hash()).toBe(realm.world.hash());
    expect(again.prefabs.prefabs).toEqual(realm.prefabs.prefabs);
  });
});
