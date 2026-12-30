# src/voxel — voxel world, generation, rendering

- `VoxelWorld` is chunk-backed. Use `getBlock` / `setBlock` and the bulk API; there is no `data`
  array. `world.index(x, y, z)` is the canonical voxel key.
- Voxel data, `PrefabRegistry` tables and the `PropField` are never discarded. Only meshes stream
  (`ChunkStreamer`); a mesh must be rebuildable from data alone.
- Generation is deterministic and ends with `world.seal()`. No world size literals: read the
  `WorldSpec` or `world.sizeX/Y/Z`.
- Every structure registers a uniquely named prefab; first registered owns an overlapping voxel.
- `ChunkMesher`, `PrefabRegistry`, `props/` (except `renderer.ts`) and `entities/` (except
  `rig.ts`, `material.ts`) stay three.js-free and are tested in Node.
- Per-frame cost must not depend on world size: no whole-world scans outside generation and reset.
- Meshes exist only for the columns `ChunkRenderer.streamer` has loaded (view radius in, two
  chunks further out). Whatever draws per column hooks `onColumnLoad` / `onColumnUnload`
  (lantern halos do); the fog curtain (`FogCurtain`) closes before the mesh edge, so a material
  that should be hidden out there must include three's fog chunks. `scripts/stream-check.cjs`
  flies the world and fails on a budget breach or a leak.
