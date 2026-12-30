# src/voxel — voxel world, generation, rendering

- `VoxelWorld` is chunk-backed. Use `getBlock` / `setBlock` and the bulk API; there is no `data`
  array. `world.index(x, y, z)` is the canonical voxel key.
- Voxel data, `PrefabRegistry` tables and the `PropField` are never discarded. Only meshes stream:
  they exist for the columns `ChunkRenderer.streamer` has loaded and rebuild from data alone.
- The fog curtain (`FogCurtain`) closes before the mesh edge; a material that must hide out there
  includes three's fog chunks. `scripts/stream-check.cjs` fails on a budget breach or a leak.
- Generation is deterministic and ends with `world.seal()`. No world size literals: read the
  `WorldSpec` or `world.sizeX/Y/Z`. Every structure registers a uniquely named prefab.
- `ChunkMesher`, `PrefabRegistry`, `props/` (except `renderer.ts`) and `entities/` (except
  `rig.ts`, `material.ts`) stay three.js-free and are tested in Node.
- Per-frame cost must not depend on world size: no whole-world scans outside generation and reset.
