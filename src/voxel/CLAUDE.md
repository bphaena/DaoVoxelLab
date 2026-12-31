# src/voxel — voxel world, generation, rendering

- `VoxelWorld` is chunk-backed (no `data` array): use `getBlock` / `setBlock` and the bulk API.
- Voxel data, `PrefabRegistry` tables and the `PropField` are never discarded. Only meshes stream:
  they exist for the columns `ChunkRenderer.streamer` has loaded and rebuild from data alone.
- The fog curtain (`FogCurtain`) closes before the mesh edge; a material that must hide out there
  includes three's fog chunks. `scripts/stream-check.cjs` fails on a budget breach or a leak.
- Generation is deterministic and ends with `world.seal()`. No world size literals: read the
  `WorldSpec` or `world.sizeX/Y/Z`. Every structure registers a uniquely named prefab.
- `ChunkMesher`, `PrefabRegistry`, `props/` (except `renderer.ts`) and `entities/` (except
  `rig.ts`, `material.ts`) stay three.js-free and are tested in Node.
- Per-frame cost must not depend on world size: no whole-world scans outside generation and reset.
- Spacious interior standard: doorways ≥ 3 wide × 4 tall (`SOCKET_WIDTH` × `SOCKET_HEIGHT`), interior
  ceilings ≥ 5 clear voxels (6 in halls); `FOOTPRINTS` run up to `XL_SQ` 31×31 / `XL_RECT` 35×23.
- Regional looks come from `PALETTE_THEMES` via `stampBlueprint(..., { remap })` (`prefabs/palette.ts`),
  never from a hand-rolled repaint loop. A swap keeps collision and adds no glow.
