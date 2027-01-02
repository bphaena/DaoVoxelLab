# src/voxel — voxel world, generation, rendering

- `VoxelWorld` is chunk-backed (no `data` array): use `getBlock` / `setBlock` and the bulk API.
- Voxel data, `PrefabRegistry` tables and the `PropField` are never discarded. Only meshes stream:
  they exist for the columns `ChunkRenderer.streamer` has loaded and rebuild from data alone.
- The fog curtain (`FogCurtain`) closes before the mesh edge; a material that must hide out there
  includes three's fog chunks. `scripts/stream-check.cjs` fails on a budget breach or a leak.
- `Durability` (what is left of each damaged block) is data tier too: it survives streaming and
  freezing; only a repair, a reset (`clearBox`) or the voxel itself changing drops an entry.
- Generation is deterministic and ends with `world.seal()`. No world size literals: read the
  `WorldSpec` or `world.sizeX/Y/Z`. Every structure registers a uniquely named prefab.
- `ChunkMesher`, `PrefabRegistry`, `hardness`, `Durability`, `blast`, `cracks/` (except
  `CrackOverlay.ts`), `props/` (except `renderer.ts`, `DynamicProps.ts`) and `entities/` (except `rig.ts`,
  `material.ts`) stay three.js-free and are tested in Node.
- Cracks are one `InstancedMesh` (`cracks/CrackOverlay.ts`, cap `MAX_CRACK_INSTANCES`) picked from
  the durability buckets near the view; they are never baked into chunk geometry.
- Per-frame cost must not depend on world size: no whole-world scans outside generation and reset.
- Spacious interior standard: doorways ≥ 3 wide × 4 tall (`SOCKET_WIDTH` × `SOCKET_HEIGHT`), interior
  ceilings ≥ 5 clear voxels (6 in halls); `FOOTPRINTS` run up to `XL_SQ` 31×31 / `XL_RECT` 35×23.
- Regional looks come from `PALETTE_THEMES` via `stampBlueprint(..., { remap })` (`prefabs/palette.ts`),
  never from a hand-rolled repaint loop. A swap keeps collision and adds no glow.
- Doors (`doors/`, three.js-free except `DoorRenderer.ts`) write no voxel: a door is a `door`-tagged
  prop in the `PropField` plus a `DoorField` state (angle, broken). NPC bodies and the pathfinder
  never test them; a body near one holds it open. Only `explode()` shatters one.
- Loose props (`props/loose.ts`): a `movable` prop knocked off its spot is `away` in the `PropField`
  and a body in `LooseProps` (at most 48 awake). `PropField.breakLoose` is called only from there.
  Away and whole is untidy (its keeper rights it); past the tidy deadline, or in pieces, it is damage
  to its building. The save file holds where each one lies.
