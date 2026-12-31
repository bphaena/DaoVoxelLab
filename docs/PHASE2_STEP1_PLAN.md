# Phase 2, Step 1 — "A Tale of Two Cities": plan

Status: **approved; in implementation.** The owner confirmed all open decisions, with one
override (a single push to `main` after Gate C) and three adjustments, all folded in below.
This document is kept current as details shift during the build.

Surveyed before writing: `origin/main` f840373, `origin/entity-pack` 0acb155 (merge-base
62f21e3), all of `src/voxel/`, `src/sim/`, `src/social/`, `src/bridge/`, `src/npc/`, the UI,
audio, combat, scripts and tests.

Baseline, measured on a trial merge of the two branches (scratch worktree, since deleted):
the merge is conflict-free, `tsc --noEmit` is clean, and `vitest run` passes
**1,467 tests in 20 files in 21.5 s**.

Contents

1. [Decisions at a glance](#1-decisions-at-a-glance) · 2. [Ground rules](#2-ground-rules) ·
3. [Merging the entity pack](#3-merging-the-entity-pack) · 4. [The world](#4-the-world) ·
5. [Voxel storage and streaming](#5-voxel-storage-and-streaming) ·
6. [The headless realm](#6-the-headless-realm-srcsimworld) ·
7. [Society across two towns](#7-society-across-two-towns) ·
8. [Building Redstone Gorge and the road](#8-building-redstone-gorge-and-the-road) ·
9. [Embodiment](#9-embodiment-hydrate-and-dehydrate) · 10. [UI and the four QOL fixes](#10-ui-and-the-four-qol-fixes) ·
11. [Changes to locked files](#11-changes-to-locked-files) · 12. [Commit sequence](#12-commit-sequence) ·
13. [Test plan](#13-test-plan) · 14. [Playwright audit](#14-playwright-visual-and-perf-audit) ·
15. [Risks](#15-risks-and-fallbacks) · 16. [Out of scope](#16-out-of-scope)

---

## 1. Decisions at a glance

| Topic | Decision |
|---|---|
| World size | **768 × 64 × 384** voxels (48 × 4 × 24 = 4,608 chunks). Emerald Hollow keeps its exact coordinates in the north-west 256 × 256. |
| Town separation | Plaza to plaza ≈ 443 voxels: **20 s** on the sword at cruise (22 v/s), about 15 s with one qi bar of boost, about 50 s on foot along the ≈ 500-voxel road. A cart takes ≈ 4 h 10 of sim time one way. |
| Voxel storage | `VoxelWorld` keeps its public API; inside it becomes a chunk table with three representations (uniform, dense, RLE-frozen). `world.data` is removed. |
| What streams | Three independent tiers: chunk **data** (always addressable, never discarded), column **meshes** (radius 14 chunks with a fog curtain), **actors** (hydrated per settlement, caravan and camp). |
| Persistence | Free by construction: streaming never drops voxel data, registry tables, the prop field or sim state. Meshes and bodies are pure functions of those. |
| Sim architecture | New pure `src/sim/world/`: `WorldSim` owns `Settlement[]`, `Road[]`, `Caravan[]`, `Camp[]`, macro events, diplomacy and contracts. All indexed by id; nothing knows there are two towns. |
| Coin | One function, `worldTransfer`, moves coin between settlements and the world buckets. Invariant: every coin that left a town is in exactly one of caravan purses, contract escrow or outlaw stashes. |
| Player | One purse that travels with the player (coin, loot, XP, skills, sword tier). Job, Standing, heat and jail status are per town. |
| Caravan crews | Not sim villagers in Step 1 (like Master Shen today). Emerald Hollow's cast stays at 17; the standalone village soak is untouched. |
| Rumors | Carried as plain `NewsItem` data by caravans, the peddler and couriers; re-minted as local `Fact`s in the destination town's social state. |
| Delivery | Three verified gates (A: tech skeleton, B: headless realm, C: alive) on the feature branch; **one** merge and push to `main` when Gate C is green and visually audited. |

### Decisions confirmed by the owner

All seven are settled: 1–5 and 7 as proposed, 6 overridden (see below).

1. **World depth 384 instead of 256.** 256 makes the valley a corridor with the road 18 voxels
   from the south edge. 384 gives wilderness on both flanks for camps and ambushes. Cost: 1.5×
   generation time and memory; no per-frame cost (§5). Dimensions live in one `WorldSpec`, so
   768 × 64 × 256 remains a one-line fallback.
2. **Rename Emerald Hollow's "Redstone Quarry"** to "Hollow Quarry" (display string only) so
   it does not clash with Redstone Gorge.
3. **Emerald Hollow's in-realm economy profile.** To make it *need* iron and tools, its quarry
   is "nearly worked out" in the realm (2 of 6 veins live). The standalone profile
   (`defaultConfig()` / `defaultLayout()`) and its soak thresholds do not change.
4. **`G` resets only the settlement the player is standing in**; Shift+G still rerolls the
   whole realm.
5. **`src/types.ts` is marked LOCKED.** §11 lists the exact additions that need sign-off.
6. **One push to `main`** (owner's override). Gates A, B and C run in order on the feature
   branch with full verification at each; `main` is merged and pushed once, after Gate C, so
   Pages never deploys a half-built Gate B town.
7. **New keys:** `B` toggles building labels. Contracts live on the existing `E` board.

---

## 2. Ground rules

Unchanged from the roadmap, restated because every section below leans on them.

- `src/sim/`, `src/social/`, `src/bridge/` are pure and headless. `src/sim/world/` sits under
  `src/sim/`, so `tests/simPurity.test.ts` scans it automatically and it may import only
  `src/sim`. Cross-layer glue goes in `src/bridge/`.
- Coin is a closed loop across **all settlements + caravans + escrow + stashes + player**.
  Every good is produced by a recipe that consumed inputs. The ledger reads `books balance ✓`
  per town and for the realm.
- Nothing halts the economy: every caravan leg, ambush, contract and blocked road has a
  deadline with a headless resolution.
- Everything built is destructible and hammer-repairable, including the Trade Road, the bridge
  and every Redstone Gorge building.
- Seeded RNG only. Same seed, same realm, byte for byte.

---

## 3. Merging the entity pack

`origin/entity-pack` adds 18 files (3,434 lines: `src/voxel/entities/**`,
`tests/entities.test.ts`, `scripts/entity-gallery.mjs`) and modifies nothing. `main` has moved
128 files since the merge-base without touching those paths.

- One commit: `git merge --no-ff origin/entity-pack`.
- Verified on the trial merge: no conflicts, typecheck clean, 1,467 tests green.
- One follow-up edit later (commit 4): `entities/material.ts` gains the `uLightVolOrigin`
  uniform when the light volume becomes a moving window (§5.4).

---

## 4. The world

### 4.1 Map

```
 x: 0            256                       512                    768
 z:0 ┌────────────┬─────────────────────────┬──────────────────────┐
     │ Stone      │  north hills            │  Redstone massif     │
     │ Guardian ▲ │   · Hollow Moon Shrine  │   (mine adits)       │
     │  EMERALD   │      (cultists)         │                      │
     │  HOLLOW    │                 Boar    │  ┌────────────────┐  │
     │ ▣ plaza    │   Jade Serpent  Thicket │  │ REDSTONE GORGE │  │
     │ (128,140)  │      River ≈≈           │══╪═▣ plaza        │  │
     │ fields     │        ≈≈ ══bridge══════╝  │  (568,188)     │  │
  256│ ════╗──────┤  ══════≈≈               │  └────────────────┘  │
     │     ╚═══════════╝   ≈≈               │                      │
     │ South      │  · wolf den   · Broken  │  south scree         │
     │ Downs      │                Axle Camp│                      │
  384└────────────┴─────────────────────────┴──────────────────────┘
        region A        region V (valley)         region G
```

| Region | Bounds (x, z) | Content |
|---|---|---|
| A — Emerald Hollow | 0–255, 0–255 | The existing village, generated by the existing code at the existing coordinates. |
| V — Jade Serpent Valley | 256–511, 0–383 | Rolling valley floor, a north–south river, flanking wooded hills. |
| G — Redstone Gorge | 512–767, 0–383 | A red-rock plateau cut by an east–west gorge; the town sits on terraces along the gorge floor. |
| South Downs | 0–255, 256–383 | Low downs south of Emerald Hollow's fields; the road's first leg. |

### 4.2 Trade Road

Authored as a polyline in pure data (`src/sim/world/road.ts`); the generator paves exactly that
line, so the headless caravan and the 3D cart travel the same distance.

| Waypoint | (x, z) | Note |
|---|---|---|
| South Gate | (128, 186) | existing gate and South Road |
| Field's End | (128, 238) | end of the existing South Road |
| Meadow Turn | (192, 240) | across the South Meadow |
| Ridge Foot Bend | (232, 262) | around the toe of the east ridge |
| Border Stone | (300, 250) | jurisdiction boundary marker |
| Serpent Bridge | (384, 216) | stone bridge over the river |
| Milestone Wood | (448, 198) | flanking pine wood |
| Gorge Mouth | (504, 188) | the pass narrows |
| Redstone West Gate | (528, 188) | `village_gatehouse` |

The road is 5 cobble wide with mossy edges (the existing `laneBlock` look), has a lantern
milepost every 48 voxels, and is registered as `Trade Road · segment N` prefabs so a rocket
crater in it is a repair job like any other.

### 4.3 Terrain

`terrainHeight(x, z)` becomes a composition of region functions.

- **Region A** is today's function with two edits: the border tapers use the world bounds
  instead of the literal `255`, and the **east** taper is removed so the ridge and the Stone
  Guardian massif run on into the valley instead of ending in a 14-voxel trench.
- **Guard:** a golden FNV hash of Emerald Hollow's voxels in `x ≤ 236, z ≤ 240`, recorded from
  `main` before any change, must still match the output of the terrain and Emerald Hollow site
  stages after the widening (hashed before the road and caravan yard are added). Only the
  documented east and south margins are re-profiled.
- **Region V and G** are new functions that start from `GROUND_Y` at the seams.
- New blocks: `RedRock`, `RedRockDark` (ids 41, 42). Nothing else in the palette changes.

---

## 5. Voxel storage and streaming

### 5.1 The three tiers

| Tier | Lives in | Streams by | Dropped when far? |
|---|---|---|---|
| **Data** — voxels, registry tables, prop field, resource nodes | CPU | representation only (dense ↔ frozen) | **Never.** |
| **Mesh** — column geometry, lantern halos, light volume, prop instances | GPU | distance to camera, with hysteresis | Yes; rebuilt from data. |
| **Actors** — villager bodies and avatars, carts, foes | CPU + GPU | distance to settlement, caravan or camp | Yes; rebuilt from sim state. |

This split is the answer to the persistence requirement. A crater, a hammer repair, a shattered
barrel and a commissioned building are all **data-tier** facts. The mesh and actor tiers hold
nothing that is not derivable, so leaving and returning cannot lose anything.

### 5.2 `VoxelWorld` becomes chunk-backed

The public API is unchanged: `getBlock`, `setBlock`, `inBounds`, `index`, `surfaceY`,
`boxIntersectsSolid`, `raycast`, `lineOfSight`, `carveSphere`, `onChange`,
`consumeDirtyChunks`, `revision`. Out-of-bounds rules are unchanged.

Inside, one entry per chunk (16³):

| State | Storage | Used for |
|---|---|---|
| `uniform` | one byte (the block id) | all-air sky chunks, all-stone deep chunks |
| `dense` | `Uint8Array(4096)` | anything being read or written |
| `frozen` | RLE bytes (`ChunkCodec`) | chunks nobody has touched for a while |

- A write to a `uniform` or `frozen` chunk promotes it to `dense`. A read of a `frozen` chunk
  thaws it. Nothing outside `VoxelWorld` can observe the state.
- A sweeper (one chunk per frame) freezes `dense` chunks that are outside the view radius and
  untouched for 120 s, and collapses chunks that have become uniform.
- **Pristine store.** When generation finishes, `world.seal()` RLE-encodes every non-uniform
  chunk once. This replaces the whole-world `snapshot()` taken at boot today, and it serves
  `resetTown`, the "edited since generation" test and the future save file (seed + edited
  chunks).
- `world.data` is **removed**, so the compiler finds every direct reader.
  `world.index(x, y, z)` keeps its formula and stays the canonical voxel key for `Set`s and
  `Map`s.

New bulk API for generators, replacing direct `data[]` writes: `fillColumn(x, z, y0, y1, id)`,
`setBlockRaw(x, y, z, id)` (no listeners, no dirty marking), `forEachChunk(box, fn)`.

**Readers to migrate** (found by grep; each moves to `getBlock` or the bulk API):

| File | Today |
|---|---|
| `voxel/PrefabRegistry.ts` | world-sized `blueprint` and `owner`; `register` and `resync` index `world.data` |
| `voxel/Terrain.ts`, `CaveGenerator.ts`, `TownGenerator.ts` | write `world.data` directly |
| `voxel/LanternGlow.ts` | `rescan()` walks all of `world.data` |
| `voxel/ResourceNodes.ts`, `Furnish.ts` | flat-index keys; Furnish hard-codes strides 256 / 65536 |
| `npc/Pathfinder.ts` | `isStandable` and `step` read `world.data` |
| `npc/NpcBody.ts` | `flood`, `escapeHop`, `unstuck` |
| `npc/VillageRuntime.ts`, `npc/society/Desk.ts` | flat-index keys and stamp decoding |
| `voxel/RegionGenerator.ts` | throws unless the world is 256 × 256 |

A micro-benchmark test pins the Pathfinder: the route-expansion budget tests must not slow by
more than 20 % after the migration.

**`PrefabRegistry` tables** become per-chunk arrays (`Uint8Array` blueprint, `Uint16Array`
owner) allocated only for chunks that contain an owned voxel. Behaviour is identical: first
registered wins, `release`, incremental `missing` sets, append-only prefab ids (which is what
keeps a commission's `prefabId` stable across streaming). `resync()` walks chunks and skips
uniform ones. The old dense implementation is kept in `tests/helpers/` as an oracle for an
equivalence test.

Estimated resident memory at 768 × 64 × 384: voxels about 10 MB after uniform collapse
(18.9 MB if fully dense), pristine store about 2 MB, registry tables about 20–25 MB. If a later
map needs less, wild ground tiles can resolve ownership implicitly from the tile grid and the
pristine store; that is a registry-only change and is **not** part of Step 1.

**As built (commit 3).**

- Goldens recorded from the pre-refactor code live in `tests/worldGolden.test.ts`:
  whole region `852728404`, Emerald core box (x 0–236, z 0–240) `1836577666`, the same box
  before the resource-node stage `3683398453` (`generateRegion` takes an optional
  `RegionHooks { beforeNodes }` for it).
- Extra readers keep the hot paths tight: `getBlockUnchecked`, `getColumn3` (below | at | above
  in one call, for the pathfinder), `getBlockByIndex`, `readBox` (one padded box per chunk for
  the mesher), `isChunkUniform`, `fillRaw`, `editedChunks`. Raw writers do not bump `revision`
  or mark dirty; generators end with `revision++` and `markAllDirty()`.
- `snapshot()` / `restore()` stay as flat-copy helpers for tests and tools; nothing per-frame
  uses them. `restoreBox` works at chunk granularity and skips unedited chunks.
- A chunk counts as touched on a write, thaw or promotion, not on a plain read. The sweeper
  runs one chunk per frame; `freezeAfterSweeps = 7200` (about 120 s).
- `resetTown` = `restoreBox` → `props.reset()` → `prefabs.resync()` →
  `prefabs.rebuildFrom(generatedPrefabs)` → nodes, lanterns, effects. A stamp placed on a
  sealed world records its carved cells (`registry.setCarved`), so rebuilding a commissioned
  building also re-empties its rooms. Because the sim's `worldReset` marks open jobs done, `G`
  leaves every commission standing complete, including one that was half built.
- Measured on the 256² region: 576 uniform + 448 dense chunks, 1.84 MB resident (4.19 MB flat
  before) plus 194 KB pristine. Worldgen and meshing got faster; the pathfinder is 10–12 %
  slower, inside the 20 % bar, with expansion counts pinned exactly in `pathfinder.test.ts`.

### 5.3 Mesh streaming

`ChunkRenderer` already builds one opaque and one water mesh per 16 × 16 column and remeshes
nearest-first under a budget. It gains a `ChunkStreamer` (pure set logic, testable without a
GPU).

| Constant | Value | Meaning |
|---|---|---|
| `VIEW_RADIUS` | 14 chunks (224 voxels) | columns inside are loaded |
| `UNLOAD_RADIUS` | 16 chunks | columns outside are disposed (hysteresis) |
| fog curtain | 160 → 208 voxels | everything is fully fogged before the mesh edge |
| stream budget | 3 ms per frame | meshing of newly entered columns |
| edit budget | existing 40 / 14 | remesh of dirty chunks; edits near the player always go first |

- Load order is nearest-first with a forward bias along the camera's velocity, so a boosted
  sword flight (41.8 v/s, a new chunk row every 0.38 s) meshes what is ahead.
- Unloading disposes geometry and drops cached mesh data. Dirty flags on unloaded chunks are
  discarded: the column is meshed from current data when it next loads.
- At most π · 14² ≈ 616 columns are ever loaded, whatever the world size. Today all 256 are
  always loaded.
- The radius is a tuner slider (10–18) and `?view=N`.

**Fog.** Today's `FogExp2` (density 0.003 by day) leaves about 75 % of a surface's colour at
180 voxels, so it cannot hide a mesh edge. Raising the density enough to hide it would haze the
whole town. Instead the base fog stays as it is and a **curtain** is added:
`fogFactor = max(fogFactor, smoothstep(160, 208, depth))`. It is patched once into
`THREE.ShaderChunk.fog_fragment`, so chunks, props, avatars, entities and effects all get it
with no per-material work. The sky dome, sun, moon, clouds and far peaks already use
`fog: false` and stay visible above the curtain.

**As built (commit 4).** `src/voxel/ChunkStreamer.ts` (pure) decides which 16×16 columns are
meshed; `ChunkRenderer` owns one (`chunks.streamer`) and fires `onColumnLoad` / `onColumnUnload`.
What differs from the text above:

- The curtain measures true radial distance through its own varying, so it does not swing when
  the camera turns. Its start scales with the radius (`curtainEnd(r) = (r − 1)·16`, start =
  end × 160/208). A flat haze ring carries the fog colour out past the last mesh.
- Budget: 3 ms of meshing a frame, 8 ms while a column inside the curtain's start is missing,
  and never less than one column a frame. `__dao.advance()` and `__dao.render()` finish all
  streaming for the view; `__dao.step()` shows the budget.
- The view radius is live: `ctx.tuning.viewRadius` (Feel Tuner slider, 10–18) or `?view=N` (3–20).
- Lantern halos load and unload with their column, fade with the curtain and are capped
  nearest-first; the light volume is a window that cross-fades when it moves.
- Peaks and clouds follow the camera exactly, so they no longer ring the world's centre.
- `ctx.voxel.streamStats()` reports columns, backlog, stream time and halos.
  `scripts/stream-check.cjs` flies the world and fails on a budget breach, an unmeshed column
  inside the curtain's start, or a leaked geometry or texture. A single slow frame that no other
  lap repeats at the same place is printed as a note, not a failure (shared CI machines).
- Measured on the 768×384 realm at radius 14: boot 5.2 s to first frame (7 s with the whole
  world meshed), 450–630 of 1,152 columns loaded, zero page errors.

**As built (culling).** On the wide world the shadow pass drew every loaded column whole
(37–50 % of the frame) and half of all chunk triangles faced away from the camera.
`src/voxel/ChunkCulling.ts` (pure) now decides per loaded column, per frame: a column's index
buffer holds its triangles once per useful set of directions, and each pass draws one range
(faces towards the camera in the main pass, faces away from the light in the shadow map); a
column outside the view frustum is not in the main pass; a column casts only if its swept
shadow reaches the view in front of the opaque fog. A column is still one draw call, and cost
follows loaded columns, never world size. Idle debris and particle pools are hidden while
empty. The picture is unchanged: `scripts/stream-check.cjs` compares culling off and on along
the flight and fails on any differing pixel. Columns beyond the curtain's end are still drawn,
because hiding them changes the horizon band under the distant peaks.

Measured at 1280×720, radius 14, both towns embodied: Emerald plaza 573 draws / 212k
triangles, Emerald overview 830 / 240k, mid-road 468 / 208k, Redstone plaza 656 / 260k
(before culling the world alone was 350–390k everywhere). The wide-world flight passes at
radius 6 and 14: no column unmeshed inside the curtain's start, backlog ≤ 5, no leaked
geometry or texture, zero page errors. The script reads one pixel back after each frame so
software GL cannot queue frames and blame a later step.

**As built (figures).** A villager's seven body limbs are one skinned mesh (geometry shared per
look, a 7-bone skeleton per avatar), every mesh of a figure is culled by one sphere around it,
and a figure is drawn into the shadow map only when the chunk rule (`castsVisibleShadow`, via
`IVoxelSystem.figureInPass`) says its shadow can reach the view. There is no distance cut and no
indoor skipping. Emerald overview went from 831 to 633 draw calls at noon, Emerald plaza 578 to
429, Redstone plaza 682 to 533; at most 19 of 921,600 pixels differ, on the edges of distant
figures. Cart and animal rigs (`buildEntity`) and the player avatar are a different code path
and are drawn as before.

Villagers, carts and animals also stand in the baked lantern light now: the voxel system binds
its chunk uniforms for entity materials (`bindEntityUniforms`, `IVoxelSystem.entityUniforms`,
`lanternLit(material)`), so a cart under a lantern row at night is warm, not moonlit blue. By
day the only change is a cart's own lantern cells following the world's day emissive value.

### 5.4 Everything else that was sized to the world

| Subsystem | Today | Step 1 |
|---|---|---|
| Lantern light volume | half-resolution 3D texture of the whole world; it would grow 4.5× with the new map | fixed 320 × 64 × 320 **window** that follows the camera, re-baked into a back buffer over a few frames when the camera moves 48 voxels, then swapped. New uniform `uLightVolOrigin`. |
| Lantern halos | global scan; silent cap of 1,024 | lanterns indexed per column; halos built only for loaded columns |
| Distant peaks, clouds, scenery clumps | ringed around the world centre | follow the camera on X/Z (clouds wrap as now); scenery clumps ring the world's bounding box |
| Shadow focus clamp, NaN recovery | world size | already derived from world size; verified, no change |
| Player bounds | `world.sizeX/Z` | already derived; no change |
| `resetTown` | restore the boot snapshot of the whole world | restore pristine chunks inside the current settlement's bounds, then re-apply completed commissions from their blueprints (this also fixes today's "`G` after a commission leaves an empty lot") |
| `PropField` | one list, never unloaded | unchanged; it is data-tier. `PropRenderer` already culls at 96 voxels. |
| `watchDamage`, `Desk.taken` | loop all prefabs | loop the hydrated settlement's prefabs only |

### 5.5 Persistence across streaming

| What the player did | Where the truth lives | Why it survives |
|---|---|---|
| Rocket crater | chunk data | data tier is never discarded; freezing is lossless RLE |
| Hammer repair | chunk data + registry `missing` sets | same; the registry is updated by `onChange` whether or not the column is meshed |
| Shattered or restored micro-prop | `PropField` (`shattered` flags, `Barrier` cells) | world-level list, never unloaded |
| Chief-commissioned building | registry entry + chunk data + sim `construct` job | prefab ids are append-only; builders finish headlessly; on hydrate the registry is repaired down to the job's `missing` count |
| Felled trees, mined ore, crops | sim node state | `ResourceNodes.syncAll` re-applies sim truth on hydrate |

One test covers the whole table (§13, `streaming.test.ts`).

---

## 6. The headless realm (`src/sim/world/`)

### 6.1 Modules

```
src/sim/world/
  types.ts      WorldState, Settlement, Road, Caravan, Camp, MacroEvent, Relation, Contract,
                NewsItem, WorldEvent (out), WorldReport (in)
  spec.ts       SettlementSpec, WorldSpec; emeraldHollowSpec(), redstoneGorgeSpec()
  index.ts      createWorldSim / restoreWorldSim; tick order; foundSettlement()
  ledger.ts     buckets, worldTransfer, goods moves, world audit
  road.ts       polylines, length, pointAt(s), jurisdiction
  prices.ts     posted prices from stock vs reserve
  caravan.ts    schedule, loading, travel, net settlement, dividend
  macro.ts      Famine and Feast
  diplomacy.ts  regard, stance, tariff, embargo
  threats.ts    camps, ambush start, headless resolution, warden sweeps
  contracts.ts  generation, escrow, completion
  news.ts       NewsItem creation and carriage
  snapshot.ts   RealmSnapshot for the Ledger
  serialize.ts  format 'dao-world-sim', version 1; hash
src/sim/layouts/emeraldHollow.ts   (today's layout.ts, moved; layout.ts re-exports it)
src/sim/layouts/redstoneGorge.ts
src/sim/casts/emeraldHollow.ts     (today's CAST)
src/sim/casts/redstoneGorge.ts
```

### 6.2 `Settlement[]`

```ts
interface SettlementSpec {
  id: SettlementId;            // 0, 1, 2 ... assigned in founding order
  name: string;                // 'Emerald Hollow'
  layout: VillageLayout;       // absolute world coordinates; gains bounds + gateRoad
  cast: CastSpec[];            // any size
  config: Partial<SimConfig>;  // overrides on defaultConfig()
  features: { cave: boolean };
}
interface Settlement { spec: SettlementSpec; sim: VillageSim; embodied: boolean }
```

- `WorldState.settlements` is an array; roads are a graph (`Road { id, a, b, polyline }`);
  relations are keyed by unordered pair; caravans carry `home` and `dest` ids.
- `world.foundSettlement(spec)` appends at runtime. Step 2 calls it; Step 1 tests it with a
  synthetic third town (§13) to prove nothing assumes two.

**Changes inside `VillageSim`** (all additive; a standalone village behaves exactly as today):

| Today | Change |
|---|---|
| `CAST` module constant | `createVillageSim({ cast })`; default is the Emerald Hollow cast |
| `defaultLayout()` cached singleton, `REGION_SIZE` | layout passed in; bounds come from `layout.bounds` |
| `playerPayReserve: 102` (literal 17 × 6) | derived: villagers × wage |
| `CAVE_MOUTH`, `RAID_TARGETS` constants | read from layout and spec; `features.cave: false` makes the cave module a no-op |
| no way for coin or goods to leave | four external primitives (below) |
| harvest yield and reserves fixed | `setModifiers({ harvestMult, reserveMult })` for macro events |

External primitives on `VillageSim`, the only doors in or out of a town:

```ts
coinOut(amount, reason): number   // treasury → outside; returns what actually left
coinIn(amount, reason): void      // outside → treasury
tradeOut(good, qty): number       // surplus → outside
tradeIn(good, qty): void          // outside → barn
playerLeave(): Purse              // coin, loot, xp, skills, sword tier
playerEnter(purse: Purse): void
```

### 6.3 Closed-loop coin, exactly

Per settlement *s*:

- `C_s = treasury_s + Σ wallets_s + playerCoin_s`
- `X_s = coinIn_s − coinOut_s` (cumulative, stored in `audit.coinNet`)
- `E_s = treasuryStart_s + n_s × walletStart_s` (today's `coinExpected`)
- **Local identity: `C_s = E_s + X_s`.** For a standalone village `X_s = 0`, so every existing
  test that asserts `coinTotal === coinExpected` still holds unchanged.

World buckets: caravan purses `P_c`, contract escrow `Q`, outlaw stashes `H_k`.

- **World identity: `Σ_s X_s + Σ_c P_c + Q + Σ_k H_k = 0`.**
- Equivalently `Σ_s C_s + Σ_c P_c + Q + Σ_k H_k = W₀ = Σ_s E_s`, a constant for the life of the
  realm.

`worldTransfer(from, to, amount, reason)` in `ledger.ts` is the **only** function that changes
`X_s`, `P_c`, `Q` or `H_k`. It moves integer coins, clamps to what the payer has, and returns
the amount moved. Coin inside a town still moves only through the existing `sim.transfer`.

The player's purse is inside `C_s` of the settlement they are in. Crossing the Border Stone
calls `playerLeave()` on one town and `playerEnter()` on the other, which is a `coinOut` and a
`coinIn` of the same amount: `X` shifts, the world sum does not.

### 6.4 Closed-loop goods

Per settlement and good *g*, extending today's `auditGoods`:

`stock = initial + produced + imported − consumed − stolen + tradeIn − tradeOut`

World identity per good:

`Σ_s (tradeOut_s − tradeIn_s) = Σ_c cargo_c + Σ_k stash_k + playerPack`

There is no sink term: Step 1 has no spoilage and no crew rations. Goods that leave a town are
on a cart, in a camp's stash or on the player's back. Both identities are checked every sim day
in the soak and shown in the Ledger.

### 6.5 Comparative advantage

It comes from specs, not from special-case code.

| | Emerald Hollow | Redstone Gorge |
|---|---|---|
| Cast | 17 (unchanged) | 16 (deliberately not 17) |
| Farmers / plots | 3 / 12 | 1 / 2 terrace plots |
| Woodcutters / trees | 2 / 44 | 1 / 10 scrub pines |
| Miners / veins | 2 / **2 live** of 6 (`depletedVeins` in the realm profile) | 4 / 10 |
| Blacksmiths | 1 | 2 |
| Cave and raids | yes | no (its danger is the road) |
| Surplus | grain, bread, wood | ore, iron, tools |
| Shortfall | iron, tools | grain, bread, wood |

Why the shortfalls bite, using mechanics that already exist: workers without a tool work 1.5×
slower (`noToolFactor`) and tools wear out in 5 days, so Emerald Hollow slows without imports;
Redstone Gorge's smelting and forging burn wood, and its 16 mouths out-eat two plots.

### 6.6 Prices

`price_s(g) = clamp(round(base_g × reserve_s(g) / max(1, stock_s(g))), floor_g, cap_g)`

Base per unit: grain 1, bread 2, wood 1, ore 2, iron 5, tools 12. Trade is in **lots**, one
cargo slot each: 12 grain, bread, wood or ore; 4 iron; 2 tools. Prices refresh at each town's
stock-take. Scarce goods are dear, glut goods are cheap, so the same lot of grain is worth more
in Redstone Gorge than in Emerald Hollow.

### 6.7 Caravans

| Kind | Entity | Slots | Speed | Role |
|---|---|---|---|---|
| Cart | `merchant_cart` + `draft_ox` | 8 | 2 voxels/min | each town's chartered caravan (Green Banner, Red Anvil) |
| Peddler | `pack_mule` + panniers | 3 | 2.4 | one independent traveller; mostly a rumor carrier |
| Courier | `courier_horse` + saddlebags | 1 | 3.2 | sent on Famine, a robbery or a diplomatic change; carries news and letters |

Cart round trip (phases `loading → outbound → trading → inbound → unloading`):

1. **Charter.** The first departure draws a 60-coin float from the home treasury into the
   caravan's purse (`worldTransfer`).
2. **Load at home.** Buy up to 8 lots from the home town's banked surplus at home prices
   (purse → home treasury; `tradeOut`). It departs at dawn if there are at least 3 lots to
   carry or the destination is short.
3. **Travel.** Position `s` along the road advances by speed each minute. One way ≈ 250 min.
4. **Trade at the destination.** Sell the cargo at destination prices and buy return lots from
   the destination's surplus. The two are **settled net**: only the difference moves as coin,
   and lots are trimmed until the payer can afford it without dipping below its wage reserve.
   A coin-poor town therefore barters instead of stalling.
5. **Tariff.** The destination treasury takes `tariff × sale value` from the purse (§6.9).
6. **Return and unload.** Sell imports to the home treasury (`tradeIn`), then pay any purse
   above the float back to the home treasury as a dividend.

Rule 3 applies: every phase has a deadline. A caravan that overruns (road blocked, ambush
unresolved) is force-advanced, and if it cannot finish it returns its cargo and purse to their
owners through the ledger and logs "limped home".

### 6.8 Famine and Feast

`macro.ts` schedules multi-day events per settlement from the world RNG. At most one is active
per town, and the first Famine is guaranteed between days 6 and 10 so a playtest sees one.

| | Famine (3–5 days) | Feast (2–3 days) |
|---|---|---|
| Crop yield | `harvestMult` 0.35 | `harvestMult` 2.0 |
| Food demand | `reserveMult` 1.5 on grain and bread, which lifts their price | — |
| Caravans | the other town's cart loads food first and may run on consecutive days; a courier rides ahead | the glut is exported; the peddler carries the news |
| Town | "Deliver Urgent Grain" contract posted; relief meals expected | the treasury funds a feast day at the inn through the existing meal path |
| Diplomacy | relief delivered: regard +; gouging (selling at the price cap): regard − | regard + |
| Chronicle | "Day 7: Famine grips Redstone Gorge" and its end, in both towns | likewise |

Yields change only through `produce()` inside the harvest recipe, so the goods audit is
unaffected.

### 6.9 Diplomacy

One `Relation` per pair: `regard` (−100..100), `stance`, `tariff`, `embargoUntil`, and a short
`incidents` list for the Ledger.

| Stance | Regard | Tariff | Effect |
|---|---|---|---|
| allied | ≥ 50 | 0 % | joint road-warden sweeps |
| cordial | 10..49 | 5 % | normal trade |
| tense | −30..9 | 15 % | contracts for the other town pay less Standing |
| feud | < −30 | 30 %, then a 2-day embargo at −60 | caravans turned back at the gate; shortages follow |

What moves regard: completed trades (+), tariffs paid (−), a caravan robbed in the other town's
jurisdiction (−), famine relief (+ +), price gouging (−), the two Chiefs' seeded temperaments,
warden sweeps (+), and rumors about the player once they are a Chief (§7). A player Chief gets
three new actions at the Desk (`O`): set tariff, send a gift (real treasury coin by courier),
declare or lift an embargo.

### 6.10 Road threats

| Camp | Site | Foes | Behaviour |
|---|---|---|---|
| Broken Axle Camp | (430, 300), south flank | Bandit Marauders | ambushes carts for cargo and coin |
| Hollow Moon Shrine | (330, 110), north hills | Cultist Acolytes + one Elder | ambushes at dusk; ranged magic |
| Wolf den | (300, 320) | Wilderness Wolves | harries travellers on foot; delays carts |
| Boar Thicket | (460, 130) | one Spirit Boar | roams; a hunt target |

Pure state: `Camp { id, kind, site, roadS, strength, cap, stash: { coin, goods, owners }, regrowDay }`.

- **Ambush.** When a cart passes a camp's stretch of road, the world RNG rolls against camp
  strength, escort strength and time of day. The model copies the cave raid: if the player is
  near, the ambush is **live** and the 3D layer reports the result; otherwise dice resolve it
  after `ambushHeadlessMin` (20). A live ambush has a 90-minute backstop.
- **Outcome.** *Repelled*: camp strength drops. *Robbed*: a share of the cargo and purse moves
  into the camp's stash (still inside the world identities) and the cart limps on.
- **Restoring force.** If no one clears a camp, each town's Guard Captain mounts a headless
  warden sweep every few days (dice against strength). A cleared camp's stash returns to its
  recorded owners, so stashes cannot become a permanent coin sink.
- **The outlaw player.** Attacking a cart spills real lots into the player's pack and coin into
  their purse. It is a `stole_from` crime: heat rises at once in the local jurisdiction if any
  crew or escort is still standing, and in the caravan's home town when the news arrives. The
  player can sell the goods in the other town only until the rumor gets there.

### 6.11 Contracts

Each town's board shows up to four, generated at dawn from live state. The reward is moved
from the posting treasury into escrow `Q` when the contract is posted, so it is always payable;
a town that cannot fund the reward above its wage reserve does not post it.

| Contract | Posted when | Done when | Pays |
|---|---|---|---|
| Escort Caravan | a cart leaves within 2 h and a camp near the road has strength ≥ 2 | the cart arrives unrobbed and the player was beside it at each ambush | coin + Standing in both towns |
| Clear Roadside Bandits / Cultists | a camp has strength ≥ 3 or robbed a cart recently | camp strength reaches 0 while the player is fighting it | coin + Standing; the stash returns to its owners |
| Hunt Spirit Boar / Cave Threat | the boar was sighted; or (Emerald Hollow) the cave census is high or a raid stole food | the target is slain | coin + Standing + the usual loot |
| Deliver Urgent Grain / Iron | the other town's stock is under a day's reserve, or a Famine | the player hands the lots to the other town's steward before the deadline | paid by the **receiving** town + Standing in both |

Failure and timeouts refund escrow to the poster. Goods a player fails to deliver count as
stolen and raise heat.

### 6.12 Tick order, events and cost

Each sim minute: macro events → every settlement's `sim.tick(1)` in id order → reactions to
settlement events (raid ended, Chief changed, stock-take) → caravans → threats → contracts →
diplomacy (daily) → emit `WorldEvent`s.

- **Out (`WorldEvent`):** `caravanDeparted | caravanArrived | caravanTraded | caravanReturned`,
  `ambushStarted | ambushEnded`, `campCleared`, `macroStarted | macroEnded`,
  `relationChanged`, `contractPosted | contractDone | contractFailed`, `newsArrived`,
  `playerJurisdiction`.
- **In (`WorldReport`):** `playerAt`, `caravanBlocked`, `ambushLive`, `ambushOver`,
  `cargoGrabbed`, `cargoRecovered`, `foeSlain`, `campAssaulted`, `caravanStruck`.

Off-screen cost is the point of the design: a dehydrated town is just `sim.tick(1)` plus about
34 social turns a day. The README puts a 100-day single-village soak at well under a second, so
two towns and a handful of caravans stay far below one millisecond per frame. Budget, asserted
in Vitest: a 100-day two-town realm soak in under 4 s.

---

### 6.13 As built (commits 6–7)

Where the tuned realm differs from the sections above:

- **Consignment, not buy-at-home.** A 60-coin float cannot buy eight lots, so a town's cart
  loads its own town's surplus (`Caravan.own`), draws the float each trip, sells at the far
  market, buys there within its purse, and returns the whole purse; the dividend is what came
  back above the float. The peddler is the one independent trader: staked 24 coin by his home
  treasury at founding, he buys with his own purse and pays the excess to his host as lodging.
- **A haulage margin.** A lot only travels when the far price beats the home price by 40 %
  (`minMarginPct`), and a cart trims its load to what the buyer's treasury can pay above its
  floor. Without the margin prices converged to parity; without trimming carts hauled food a
  coin-poor town could not pay for.
- **Treasury floor** is 1.75 × the daily wage bill. The daily soak assertion is `≥ the wage
  bill`, since wages and tax can move a treasury a coin or two under the floor.
- **`releaseSurplus()`.** Banked surplus is dead stock in a standalone village; a realm releases
  it at each stock-take so it counts toward price and can be traded. Price stock is barn plus
  banked surplus. `tradeOut` draws surplus first, then barn stock above reserve.
- **Emerald Hollow's realm profile:** veins 0, 1, 4 and 5 start exhausted, `veinRegenMin`
  4320, `reserve.ore` 0, and its forge draws iron from the barn (`forgeDrawsBarnIron`), so it
  depends on imported iron. Metal crosses the road mainly as iron (about 200 units per 100
  days) with a smaller trade in finished tools (about 30); there is no ore trade.
- **Redstone Gorge's profile:** 3 terrace plots (2 could not pay for its food), `hearthWood` 6
  (a modest wood import), reserves of 48 grain and 96 bread. Both smiths share the `forge`
  place; the second smithy and the watchtower are flavour buildings.
- **Prices:** floors 1/1/1/1/1/3 and caps 3/6/3/6/15/36 for grain/bread/wood/ore/iron/tools.
- **Deadlines:** a leg's deadline is travel time + `maxBlockedMin` (120) + slack (45); a whole
  trip limps home at `maxTripMin` (960). There is an extra `idle` phase between trips.
- **Measured over 100 days (seeds 1–3):** 217–231 cart trips, Emerald exports about 1,450 grain,
  900 bread and 200 wood, Redstone exports about 208 iron and 32 tools; grain averages 1.0 in
  Emerald against 1.8–1.9 in Redstone and iron 14.9 against 4.0–4.5; no relief meals, no
  starving, no limps; a run takes 0.6–0.7 s. With the road cut, Emerald loses 732 worker-days
  to missing tools and Redstone starves, which is the interdependence the step is about.
- **API additions:** `sim.toSave()` / `restoreVillageSimFromSave`, `tradeAvailable`,
  `world.transfer`, `world.moveGoods`, `addRoad`, `addCaravan`, `recallCaravan`,
  `dispatchCourier`, `postNews`, `newsKnownAt`, `jurisdictionAt`, and a `settlementFounded`
  event. `src/sim/world` is imported directly, not re-exported from `src/sim/index.ts`. The
  realm does not drain a town's own event queue; whoever embodies a town does.

### 6.14 As built (commit 8)

New modules `macro.ts`, `diplomacy.ts`, `threats.ts`, `contracts.ts` and `rules.ts`; every
constant lives in `WorldState.rules` and can be overridden with `WorldSpec.rules`. Camps are
data too (`WorldSpec.camps: CampSpec[]`, `world.addCamp`). What differs from §6.8–§6.11:

- **A Feast moves no coin.** It is harvest ×2 plus regard, so the loop stays closed.
- **Relief.** A hungry town (in Famine, or stores under 40 % of reserve) is sold grain and bread
  at the seller's home price, and on credit if it lacks spare coin. The credit is a promise
  between the towns (`Relation.debt`, cap 120), repaid from spare coin at 04:00 and written off
  after 12 days at a cost in regard. Nothing is minted. No embargo can be declared on a hungry
  town, and hunger lifts one. This is the answer to the coin-sink spiral noted in §6.13.
- **The first Famine** falls on the town with least land per mouth (Redstone Gorge), days 6–10.
- **The physical bound.** The realm grows about 16,700 grain in 100 days and eats about 13,250.
  Famine somewhere every single day cannot be fed by any trade rule; that case is tested for
  honest books, nothing halting and recovery within 10–25 days, not for "nobody starves". The
  Famine-heavy stress run is 8 Famine days in every 14.
- **Embargo** stops the two towns' chartered carts only. The peddler and couriers pass, so news
  and gifts still move.
- **Warden sweeps** are by jurisdiction: a town rides every third day against known camps on
  its side of the Border Stone; an ally adds a bonus. Nobody sweeps for the boar. A cleared camp
  regroups after six days at strength 2 and unknown.
- **Ambush.** Headless dice fall 20 minutes after `ambushStarted`; a live fight (`ambushLive`)
  has a 90-minute backstop. Wolves and the boar only delay a cart, never rob it. When the whole
  party is slain, lots it had grabbed go back on the cart.
- **Outlaw.** `caravanStruck` by the player is the crime (once per cart per day, 40 heat where
  the player stands and wherever the news arrives); `purseGrabbed` takes at most 24 coin; stolen
  goods are fenced with `sellPack`, refused for 5 days in any town that has heard.
- **Contracts.** Four kinds (escort, clear, hunt, deliver), four per board, at most three
  accepted, escrow capped at 48 coin per payer. Accepting needs the player in the poster's
  town. Escort notices are posted at 05:00 only when the cart has a trip planned on a road with
  a known robber camp. A delivery's goods are paid for by the receiving town.
- **Chief's actions:** `setTariff`, `sendGift`, `declareEmbargo`, `liftEmbargo`, each returning
  `{ ok, reason }` with a line fit for a toast. `adjustRegard(a, b, delta, reason)` is how the
  society's rumors move regard.
- **Events added:** `caravanLoading`, `caravanRobbed`, `wardenSweep`, `giftDelivered`,
  `reliefCredit`, `contractAccepted`, `contractAbandoned`, `newsRepeated`. Reports added:
  `ambushAbandon`, `purseGrabbed`.

Measured, 100 days, seeds 1–3: 244–272 trips, 4–7 Famines and 5–8 Feasts, 29–42 ambushes
(8–15 robberies), 4–9 camps cleared by wardens, no starving minutes in either town, books
balanced daily, 0.6–0.7 s a run. Stress runs cover Famine-heavy, bandit-heavy, feud (five
embargoes), outlaw player, a hired sword working the boards, churn and a third town founded
mid-run. Saving and loading in the middle of an ambush reproduces the day-100 hash.

## 7. Society across two towns

**One `SocialState` per town.** The survey found that a merged state would leak (every guard
briefed about any crime, one inn, one `MAX_FACTS` cap), and that `src/social` has no mutable
module state, so independent instances already work.

- `createVillage(seed)` becomes a thin wrapper over `createSociety(spec, seed)`; Emerald
  Hollow's output must stay byte-identical (existing determinism tests).
- Redstone Gorge's cast lives in `src/social/casts/redstoneGorge.ts`: own bonds, feuds and one
  secret, validated by the existing `findContradictions` and `roleLineIssues`.
- `SocialBridge` takes its society spec and place names as parameters. Hard-coded strings
  ("Jade Cloud Pavilion", "Watchtower", "Steward Wen Zhu") come from the spec. `align()` checks
  the given cast instead of assuming 17.
- New `src/bridge/WorldBridge.ts` owns one `SocialBridge` per settlement and the news traffic.

**Named cast of Redstone Gorge** (16): Forge-Matron Lei Hongyu (Chief, proud, the rival),
Assayer Qian Suan (Scribe), Old Ma (Innkeeper, Ember Kettle Inn), Granny Dou (Baker), Lei
Tiezhu and Hammer-Sister Yan (Blacksmiths), four Miners, one Builder, one Farmer, one
Woodcutter, Captain Iron-Brow Shan and two Guards.

### Traveling rumors

1. **Pick up.** When a carrier leaves a town, `WorldBridge` selects that town's biggest public
   facts (by weight, known to at least four people or communal) and turns each into a
   `NewsItem { kind, about, origin, day, weight, detail }`. World events (Famine, a robbery,
   a tariff change) create items directly.
2. **Carry.** The item rides in the caravan's state at the caravan's speed. A courier is
   faster, which is how urgent news outruns a cart.
3. **Deliver.** On arrival the item is re-minted as a local `Fact` and told to the innkeeper
   and whoever is at the inn or market through the normal `tellFact` path. From there the
   town's own gossip, belief and staleness rules apply; a second carrier with the same news
   adds support.

Facts cannot cross states as they are (every id is local), which is why they are re-minted.
Foreign names go into the fact's free-text `detail`.

| News | Local fact in the other town | Effect there |
|---|---|---|
| Player slew the Stone Guardian | `slew`, subject = player | existing good-deed reactions; your fame precedes you |
| Player exposed Wen Zhu | new verb `exposed`, subject = player | respect from the lawful |
| Player became Chief | new verb `rose_to_chief`, subject = player | status; the rival Chief's regard shifts |
| Player robbed a caravan | `stole_from`, subject = player | a known crime: guards react and heat is added |
| Famine, Feast, ambush, tariff, embargo | new communal verb `tidings` | crisis talk ("Any news?"), no personal blame |

New verbs follow the engine's existing recipe (a `VERBS` entry, an `onLearn` case,
`CRISIS_VERBS` for Famine). Because a fact with a good template is speakable in all six voices,
no new dialogue lines are required. Two gaps found in the survey are closed on the way: exposing
Wen Zhu and becoming Chief are chronicle lines today, not facts, so they cannot be gossiped even
inside one town.

One existing quirk would bite the new systems and is fixed in the bridge commit: a player
"gift" is booked with reason `'fine'` and so clears the player's crimes.

### As built (commit 9)

- `createSociety(spec: SocietySpec, seed)`; `createVillage(seed)` wraps it with
  `EMERALD_HOLLOW_SOCIETY` and stays byte-identical (`tests/socialGolden.test.ts`). A spec
  carries the town, places, cast, ties, seeded facts and `TownWords` (phrase swaps applied where
  a line is spoken, so "the Elder" becomes "the Forge-Matron" in Redstone Gorge).
- `new SocialBridge(sim, society?)` per settlement; `new WorldBridge(world)` owns them.
  Headless, `wb.advance(minutes)` does everything; with an embodied town the runtime drains
  that town's events and calls `wb.ingestTown`, `wb.sync([town])`, `wb.ingestWorld(events)`.
- Redstone Gorge's drama seeds: Captain Iron-Brow Shan skims (only Old Ma knows); Tong Zhu
  loves Hammer-Sister Yan; Kuang Hei cracked the Forge-Matron's best crucible and let Pickhand
  Luo take the blame; and the Forge-Matron's public oath in Anvil Square that Elder Bai Songhe
  will never again buy Redstone iron cheap.
- A carried crime of the player's becomes a known crime with heat in the other town, never a
  court case there. Ordinary townsfolk's stories travel as `tidings`. Re-minted facts are dated
  on arrival. While the player is in the other town, nobody seeks them out to flirt, gift or
  thank (`playerAway`).
- Quirks: a player gift is now booked as `'gift'` and no longer clears crimes. The nightly
  sweep of wallets above 150 is **kept**: the tuned realm economy relies on it.

---

### As built (the bridge against the real realm)

- **Where a thing is written down.** A realm event is chronicled at once only in the town where
  it happens: its own news is "given out at the hall" or "posted at the gate", and road news is
  run in by "a runner from the gate". Every other town gets it as a `News` line at the minute a
  cart, the peddler or a courier arrives with it. `wb.feed()` stays the immediate log of
  everything.
- **Lines a town writes:** carts and the peddler coming in at its gate (its own carts rolling
  out go to the feed only), a cart turned back by an embargo, a courier leaving with a gift,
  the wardens riding out and what came of it, food left on credit and the debt cleared or
  written off, and the player's contracts taken, given up, done or lapsed.
- **Heat is the realm's.** The bridge no longer adds heat for a robbed cart; a guard who hears
  of it still files the report.
- **Regard.** `WorldBridge.sync()` applies rumor-driven regard itself through
  `world.adjustRegard`; `drainRegard()` is gone (`regardApplied()` is the record). A
  `relationChanged` never mints a fact or a nudge, so there is no loop.
- **No flapping.** A stance holds until regard is `stanceSlack` (3) clear of its threshold.
- Callers pass `wb.ingestWorld(events)` every sim minute, even an empty list: it also tells each
  town the news the realm posted there.

## 8. Building Redstone Gorge and the road

`RegionGenerator` is split into a `WorldGenerator` that runs: world terrain → Emerald Hollow
site (the existing code, unchanged) → Redstone Gorge site → Trade Road and wilderness sites →
ground tiles → resource nodes → furnishing → `world.seal()`.

The result is a `WorldManifest { settlements: SettlementManifest[], road, wilds, props }`.
`SettlementManifest` is today's `RegionManifest` minus `props` (one world-level `PropField`).

**Redstone Gorge** is stamped entirely from the existing catalog with `stampBlueprint` +
`registerStamp`, then dressed with micro-props through the `Furnish` helpers. Like Emerald
Hollow's basin, the gorge floor the town stands on is dead flat at `GROUND_Y`, so villagers'
routes need no special cases; the terraces are scenery cut into the gorge walls. The pure
layout (`src/sim/layouts/redstoneGorge.ts`) is the single source of truth: each place carries
its prefab id and rotation, and a test checks every rect against the real footprint.
It reuses the existing `PlaceId` set, so the sim needs no new place kinds.

| Place | Name | Prefab |
|---|---|---|
| hall | Red Anvil Hall | `magistrate_courtroom_yamen` |
| board | Gorge Notice Board | `notice_board` prop on the plaza |
| inn | Ember Kettle Inn | `grand_two_story_inn` |
| barracks | Gorge Watchtower & Jail | `bandit_watchtower` + `jail_barracks` |
| forge | Great Redstone Forge | two `smithy_workshop` |
| mine | Deep Vein Mine | `ascetic_mountain_cave` adit + ore faces in the gorge wall |
| barn | Rock Granary | `village_granary_v2` |
| bakery | Dou's Oven | `bakery_oven_house` |
| teahouse | Slag-Heap Teahouse | `courtyard_teahouse` |
| scripture | Ancestor Shrine | `village_shrine` |
| guardpost, gate | West Gate | `village_gatehouse` |
| farmstead, lodge, bunkhouse | cottage, sawpit, Miners' Row | `peasant_cottage_rect`, `carpenter_lumber_mill`, `woodland_cabin` |
| (flavour, not sim places) | caravan yard, market, bank, bathhouse, lantern shop | `stable_cart_shed`, `market_stall_row`, `pawnshop_bank`, `hot_spring_bathhouse`, `lantern_shop` |

Emerald Hollow gains one building: a `stable_cart_shed` caravan yard beside the South Gate.

**Road and wilds:** cobble road, lantern mileposts, the Border Stone, Serpent Bridge
(stone piers, timber deck), pine and bamboo woods on the flanks, Broken Axle Camp
(`bandit_watchtower` + `bandit_loot_warehouse`), Hollow Moon Shrine (`cultist_ritual_temple`).

Each prefab is registered by a name that is unique in the world (today some lookups take the
first match by name), and `jail_bars` and similar prop-tag queries become per settlement.

### As built (commits 5 and 10)

- `generateWorld(world, prefabs, spec, hooks?, camps?)` returns `WorldManifest { settlements,
  road, wilds, props, home }`. `voxel.manifest` is `realm.home` (Emerald Hollow's manifest with
  its cave and the prop field, exactly what today's village code reads) and `voxel.realm` is
  the whole thing; Redstone Gorge is `realm.settlements[1]` with `cave: null`.
  `generateRegion` remains the standalone 256² Emerald generator, byte-identical, sharing the
  same site stages; the existing suites keep running on it.
- A third new block, `RedSand` (43), floors the gorge. Catalog buildings are repainted as they
  are stamped in Redstone Gorge (thatch → slate, gold trim → iron, grass → red sand), and a
  grey ironstone seam marks the foot of the ore face, because rust-coloured ore was invisible
  on red rock.
- Redstone's tagged props carry `@redstone` tags (`notice_board@redstone`, …) so Emerald's
  tag lookups still find exactly one prop.
- The Serpent Bridge is a covered bridge over an 11-wide river. The road is not paved inside
  the West Gatehouse; its centre line runs through the passage.
- Camps use the sim's kinds (`bandits`, `cultists`, `wolves`, `boar`). Broken Axle Camp is the
  catalog watchtower and loot warehouse inside a palisade; Hollow Moon Shrine is the ritual
  temple with most of its glow replaced to stay in budget. Each site exports `stand` cells, a
  `stash` chest (a `treasury_chest` prop tagged `stash@<name>`), an `approach` point and a
  trail to the road.
- Glow test bounds: under 1,024 per settlement, under 64 outside towns. Measured 326 in
  Emerald Hollow, 350 in Redstone Gorge, 44 on the road and camps.
- Measured: generation about 1.0 s; 4,608 chunks of which 2,446 uniform; 8.9 MB of voxels and
  0.9 MB pristine; 475 prefabs and 125 props.
- "Hollow Quarry" changed the hashed society state, so `tests/socialGolden.test.ts` was
  re-recorded once; the chronicle, counts and sim hashes did not move.

---

## 9. Embodiment: hydrate and dehydrate

### 9.1 Structure

`src/npc/index.ts` today is one closure around one village. It becomes:

```
src/npc/realm/Realm.ts          owns WorldSim + WorldBridge, the shared PathService, the clock keys
src/npc/realm/SettlementView.ts one per settlement: VillageRuntime, Guards, Society, PlayerJobs,
                                Desk, and (if it has a cave) Monsters; Emerald Hollow also owns the Dojo
src/npc/realm/CaravanViews.ts   carts, animals, crew, cargo
src/npc/realm/RoadFoes.ts       bandits, cultists, wolves, the boar; live ambushes
src/npc/realm/EntityActor.ts    EntityRig + NpcBody + CombatTarget
```

`VillageRuntime` keeps its logic but takes its settlement's manifest, and its literals
(`FEET_Y = 9`, `TOWN`, place names, "the Chief is villager 0") become lookups.

### 9.2 Lifecycle

| | Hydrate when | Dehydrate when |
|---|---|---|
| Settlement | player within 192 voxels of its bounds | beyond 256 |
| Caravan, camp | within 208 | beyond 240 |

Villagers are hidden beyond 150 voxels anyway, and carts and foes appear only where the fog
curtain is already complete (208), so nothing pops into view.

**Hydrate a settlement**

1. `nodes.syncAll(sim.state)`: crops, trees and ore match the sim.
2. Reconcile builds: every prefab with an open job is repaired down to the job's `missing`
   count; every job that closed while away is completed (`repairPrefab(id, Infinity)`).
3. Create bodies at `placeAll()` positions (this function already exists for time-skip) and
   build avatars, four per frame to avoid a hitch.
4. `sim.setEmbodied(true)`; register combat targets.

**Dehydrate:** `sim.setEmbodied(false)` (legs in flight resolve by ETA, which the sim already
supports), abandon a live raid to the dice exactly as the `N` skip does, dispose avatars and
bodies, unregister targets, clear claims.

While dehydrated a settlement applies **nothing** to voxels and runs no bodies; it is only its
sim and social ticks. A dehydrated town cannot take new voxel damage, since only the player and
live foes cause it.

### 9.3 Caravans in 3D

- Built with `buildEntity('merchant_cart')` and `buildEntity('draft_ox')`; each frame
  `applyPose(cart)`, then `hitch(cart, ox)`, as the pack requires. Wheels spin from
  `PoseState.distance`.
- **Cargo is real.** `rig.setCargo(load)` is driven by the caravan's cargo: grain and bread
  show as sacks, ore, iron and tools as crates, wood as barrels, one model per lot. The bed
  visibly fills at loading and empties at the far end.
- Crew use the pack's humanoid rig dressed from the wardrobe (driver in `bamboo_douli` and
  `peasant_linen` on the `driver` socket; escorts are `royal_soldier` with `halberd`).
- **The sim drives, the cart follows.** The cart sits at `road.pointAt(s)` with its height
  smoothed from `surfaceY`. There is no cart physics and no pathfinding to go wrong.
- **Blocked road.** If the road ahead is cratered or walled, the view reports
  `caravanBlocked`; the sim pauses the cart and opens a repair job on that road segment. Past
  the deadline the crew "lay planks" and the sim forces it through.
- The cart and crew are `CombatTarget`s with the new faction `'caravan'`.

### As built (commits 11–12)

`src/npc/realm/`: `Realm.ts` owns the `WorldSim`, the `WorldBridge`, the shared clock and one
`VillageRuntime` per town; `SettlementView.ts` is one town's bodies (avatars, guards, monsters,
dojo, jobs, society, alerts); `CaravanViews.ts` embodies caravans; `caravanMath.ts` is the pure
road geometry (`RoadTrack`); `EntityActor.ts` wraps an entity-pack rig as a `CombatTarget`.
Wiring is in `src/npc/index.ts`; `ctx.village.debug` exposes `realm`, `views`, `caravans`.

- A town's bodies appear within 192 voxels of its bounds and go beyond 256; caravans within 208
  and beyond 240, at most two carts embodied. A dehydrated town keeps living headless.
- `G` restores the voxels of the town you stand in (in the wilds, a ±48 box around you);
  `Shift+G` rerolls the whole realm; `N` skips the whole realm and caravans snap to where the sim
  has them. The HUD plate, Chronicle, Needs Board, law and Chief's seat follow the town you are in.
- The Ledger has a Books tab per town, **Caravans & Region** (every caravan, the realm's books,
  relations, running Famine or Feast, known camps, open contracts) and **Chronicle & Web**.
- Crews are wardrobe villagers, not pack humanoids: a driver on the bench, a "Road Guard" only
  while the sim has an escort riding (three days after a robbery). The peddler and couriers walk
  beside their animal. `caravanLoading` shows the cart being loaded in the yard.
- Only an embodied cart probes the road: a crater ahead stops it (`caravanBlocked`), and past
  the deadline the crew lay planks and drive on. Inside a town its own builders may mend the
  road first. An unseen crater stops nothing.
- Hooks for the next layer: `CaravanViews.onAmbush`, `onAmbushEnded`, `onStruck`, `onEmbodied`,
  `onReleased`. Faction `'caravan'` is ignored by guards, villagers and ally projectiles.
- Known gaps: a cart may stand in the yard a moment after the sim has it leaving; two caravans
  meeting in a narrow gate overlap.

### 9.4 Foes and combat

| Foe | Rig | Brain | Attack |
|---|---|---|---|
| Bandit Marauder | `bandit_marauder` + `curved_saber` | the existing melee raider brain | melee; grabs a lot and runs for camp |
| Cultist Acolyte | `cultist_acolyte` + `ritual_staff` | the existing slinger brain | `spawnProjectile({ kind: 'orb', team: 'enemy' })`, parryable |
| Cultist Elder | `cultist_elder` + `elder_staff` | new, small | three-orb volley; one per shrine |
| Wilderness Wolf | `wilderness_wolf` | melee pack, flees when hurt | bite |
| Spirit Boar | `spirit_boar` | a lighter Guardian charge | charge, no terrain carving |

- Foes register as `faction: 'monster'`, so guards (`RAID_SEEK`), ally shots and the player's
  weapons already work on them.
- **One combat change:** enemy projectiles today test only the player. They will also test
  targets of faction `'villager'` and `'caravan'`, so a cultist can actually hit a cart guard.
- A live ambush mirrors a live raid: foes spawn from the camp side of the road, grabbed lots are
  reported with `cargoGrabbed`, killing the carrier reports `cargoRecovered`, and
  `ambushOver` closes it.
- Loot from foes goes through the same audited path as cave monsters.
- Budget: at most 2 carts and 8 foes embodied at once; rigs are built on hydrate, disposed on
  dehydrate, and share one entity material.

**Wardrobe on villagers.** The existing avatars are dressed by role through
`socketsFromHinges`: aprons for smiths, the magistrate coat for Chiefs, iron helms and halberds
for Redstone Gorge's guards. This is what makes the two towns read differently at a glance.

As built: `src/npc/wardrobe.ts` is the table (`wardrobeFor(town, role, name)`: the person's
entry, then the town's role entry, then role defaults, then plain) and `wardrobeParts.ts` bakes
the pack's wearables into the avatar's limb geometries at the socket anchors, so a dressed
villager has no more meshes than a bare one: +0 draw calls and about +5,800 triangles in the
plaza. Clothes follow every clip rigidly (no cloth sway). An outfit replaces the role tunic, so
Emerald Hollow's labourers now wear linen with bare forearms and the Elder wears the magistrate
coat. Redstone Gorge dresses in soot, oxblood and iron; its guards wear `iron_guard_helm` and
carry halberds. A new town is one more entry in `WARDROBES`; an unlisted town gets the role
defaults.

### 9.5 Time skip (`N`)

`N` now skips the whole realm. Any live raid or ambush is handed to the dice first, every
settlement and caravan ticks headlessly, and hydrated towns re-place their bodies as they do
today.

---

## 10. UI and the four QOL fixes

### 10.1 Ledger (`L`)

Tabs, cycled with ← →: **Emerald Hollow · Redstone Gorge · Caravans & Region · Chronicle & Web**.
(`ledgerTab` is toggled with `1 - ledgerTab` today; it becomes an index.)

- **Town tabs:** today's Books for that town, plus a Trade section (posted prices, today's
  imports and exports, tariff). The badge formula becomes `coinTotal === coinExpected + coinNet`.
- **Caravans & Region:** each caravan's phase, cargo, purse and ETA; the relation between the
  towns (stance, regard, tariff, last incidents); the active Famine or Feast; known camps; and
  the realm line `towns + caravans + escrow + stashes = W₀ · realm books balance ✓`.
- **Chronicle:** the current town's chronicle; realm events (caravans, ambushes, Famine,
  tariffs) are logged into both.

### 10.2 The four fixes

**(a) Building labels.** `src/ui/BuildingLabels.ts`: a pool of 16 canvas-text sprites in the
style of the existing name plates, anchored 2.5 voxels above each major building's bounds in
both towns (plus the caravan yards, the Dojo and the cave mouth), 2.5–3 voxels above the
roofline. They stay readable right down to **6 voxels**, so a player standing in the street
outside a shop can see which building it is; a label hides only when the player is closer than
6 voxels or indoors (inside the building's footprint). At range they fade out from 110 to 140
voxels, before the fog curtain. The eight nearest show. `B` toggles them.

As built: labels draw on top and are fed with `labels.setLabels([...])` (any number of towns;
sources in `src/ui/labelSources.ts`, rules in `src/ui/labelMath.ts`). Beyond the range rule a
label also fades when it sits behind a nearer labelled building, when the lens is under rock or
a roof, when it would slide under the top HUD plates, or when it would have to climb too far to
clear a nearer label. A label close overhead is held inside the top of the view.

**(b) Notice Board contracts.** `E` on either town's board opens the existing board panel with
two pages: **Needs** (today's five jobs, unchanged) and **Contracts** (§6.11). Each contract
row shows the reward, Standing, deadline and distance. Accepting one adds a compass marker.

**(c) Alarm bell and compass.**

- New `SfxName` `alarmBell`: three strikes of a struck-bell tone built from the existing
  `ToneSpec` oscillators. It plays when a raid or ambush starts, louder when near but never
  silent, and repeats twice while the event is active.
- New `src/ui/Compass.ts`: a bearing strip at the top of the HUD with markers for both towns,
  the active raid or ambush (red), an accepted contract (gold) and an escorted cart (teal). When
  the alarm's target is off-screen an edge arrow with the distance points to it, projected the
  same way the speech bubbles are.
- `VillageHudState.raid` is only a place name today; it gains a position and kind.
- As built: `VillageHudState.raid` became `hud.alert: VillageAlert { kind: 'raid' | 'ambush',
  label, x, y, z }`, compass markers are entries in `hud.compass` (`CompassMarker { id, kind,
  label, x, z }`, heading 0 = north = −Z, clockwise), and `src/npc/RaidAlerts.ts` drives the
  alert, marker, bell (tolls at 0, 12 and 24 s; volume floor 0.4) and the skip note. The bell
  replaces the old `telegraph` cue at raid start.
- **`N` note:** while a raid or ambush is active the clock hint reads "N: skip — settles the
  raid without you", and after a skip a toast and a Chronicle line state the result ("The raid
  on the Harvest Barn was settled without you: 2 raiders slain, 6 bread lost").

**(d) Stone Guardian crater-leap.** The survey found why it gets stuck: it is not `agile`,
its approach re-issues `setGoal` every 0.45 s, which resets the 6-second unstuck watchdog before
it can fire, and it aims at its own pit-level `y`.

- New pure function `guardianEscape(input, progress)` in `src/npc/monsters/brains.ts` returns
  `'leap'` only from the brain's `idle` state, off cooldown (4 s from landing), when one holds:
  **pitted** (feet more than 1.5 below the arena floor *and* inside the arena ring, so a chase
  down the Ascent ramp does not count), or, while it is closing in on a target inside the hall,
  **unreachable** (path plan state) or **stalled** (2.5 s neither 0.5 closer to the target nor
  1.0 from where its own timer started). It keeps its own progress timer.
- It then telegraphs for 0.9 s (the existing slam ring, drawn at the landing spot, with the
  `telegraph` sound), leaps with `body.hopTo` (0.7 s) to the cell `guardianLanding` picks (the
  arena-floor cell nearest it and leaning toward its target, at least 3 away, whose whole 3×3
  footing is standable; its home cell if no floor is left), and lands with a radius-5 slam
  shockwave that **does not carve**, so it cannot dig itself back in.
- Its approach goal uses the arena floor height.

---

### 9.5 As built (commit 13: foes on the road)

`src/npc/realm/RoadFoes.ts` (with the three.js-free `roadFoeMath.ts`) stands the sim's road
threats in the world and reports what the player does back to it.

- **Garrison.** A camp's fighters who are not out on the road stand at the camp. Striking one,
  or coming within a fighter's reach, reports `campAssaulted`, which makes the camp known, so its
  notice can post at the next 05:00 under the posting rules (bandits and cultists at strength 3
  or after a robbery in the last three days, the boar always, wolves never);
  each kill reports `foeSlain`, and a camp at strength 0 is cleared and pays the contract.
- **Live ambush.** When the sim's ambush falls on a cart near the player, its foes are embodied
  around the cart: bandits fight the Road Guard while one runner takes the dearest lot towards
  the camp (kill the runner and the lot goes back); cultists throw telegraphed orbs and one
  walks in for a lot; wolves harry the draft animal and rob nothing; the boar charges the cart
  in a straight line. Every foe has a deadline and turns for home when it is carrying, badly
  hurt or out of time. Walking away reports `ambushAbandon` and the sim rolls its dice at once.
- **Outlaw raid.** The player can take a lot or the purse from a cart with `E`; the cart keeps
  rolling, the pack holds the lot, and heat follows the sim's rule (the first blow on a cart
  each day is 40; a second cart makes WANTED only while the first 40 has not cooled below 20).
  Blows on a cart during a live ambush are not a robbery.
- **Alarm.** `alarmMath.pickAlert` chooses the one alert shown: a raid in the town the player
  stands in, else the nearest, else the latest.
- **Cap.** At most 6 road foes are embodied (the plan said 8): eight bodies broke the 750 draw
  call budget. Only the three nearest cast shadows. Measured at a live ambush: 633–705 draws,
  217–241k triangles, 0.23–0.45 ms a step; 744 draws with the cap in a pulled-back view.
- Road foes drop no loot, and enemy projectiles now hit villagers and caravans.
- Scenes r90–r113 of `scripts/realm-shots.cjs`; r90–r101 are played through keys, sword and
  board with nothing staged, r102–r113 force the ambush at a chosen cart.

### 10.3 As built (the realm UI)

- **Notice Board** has three pages: Needs, **Contracts** (each notice with its ask, reward in
  coin and Standing, time left and state; accept, hand over, abandon with `X` twice) and
  **Sell**, which appears while the pack holds goods that belong to no delivery and shows the
  town's refusal where it has heard of the robbery. A notice nobody took reads LAPSED.
- **HUD:** up to three held contracts sit in a plate under the village plate, each with a
  compass marker (the camp, the destination town, or the escorted cart).
- **Chief's Desk** has a second page, The Realm: per neighbour, the tariff, a gift and an
  embargo, each row stating its cost before Enter and the sim's answer after. Anyone else reads
  the same page read-only, with the name of the Chief who decides.
- **Ledger, Caravans & Region:** a contracts table, tariffs as each gate charges them, and the
  Famine or Feast line with days left.
- **Compass:** both towns are always marked; markers on one bearing stack by priority (alarm,
  escort, contract, town).
- **Labels:** only the town the player is in or near shows labels, and overlapping labels
  declutter in screen space with the nearer one kept and held.
- Emerald Hollow's board tops out at three notices under the sim's posting rules (cave,
  delivery, escort); Redstone Gorge reaches four.
- Text lives in `src/npc/society/realmText.ts` (pure); the board pages hook into
  `src/npc/PlayerJobs.ts`, where the Notice Board lives.

### 10.4 As built (the Guardian's leap, checked live)

Checked in the browser against real Qi Rocket craters 3 to 6 deep, blasted shafts of 10, 12 and
16, a rocket into the painted ring during the wind-up, and the player down a 9-deep shaft: the
Guardian telegraphed, leapt, landed on standing ground inside the hall and fought on every time,
and no leap carved a voxel. One drawing fault was fixed: from a shaft about 8 or more deep the
hop arc passed through the rock under the rim, so the drawn height now climbs the depth beyond
`leapArcDepth` (3) in the first `leapClimb` (0.35) of the way across (`guardianLeapLift`). Body,
landing, timing and strike are unchanged. If its ring is cratered during the wind-up it lands on
the nearest standing cell, up to about 4 voxels from the painted ring.

## 11. Changes to locked files

`src/types.ts` and `VoxelWorld.ts` are marked as locked shared interfaces. Proposed changes:

| File | Change |
|---|---|
| `VoxelWorld.ts` | internals replaced; `data` removed; `seal`, `fillColumn`, `setBlockRaw`, `forEachChunk` added. Public behaviour unchanged. |
| `types.ts` · `IVoxelSystem` | add `world: WorldManifest`. `manifest` and `landmarks` stay as Emerald Hollow aliases, so the player spawn and the Dojo keep working. |
| `types.ts` · `CombatTarget.faction` | add `'caravan'` |
| `types.ts` · `VillageHudState` | add `settlement`, `compass`, `contracts`, `realm`; `raid` gains position and kind |
| `types.ts` · `IVillageSystem` | name kept; `debug` gains realm hooks for the Playwright scripts |
| `societyTypes.ts` · `SocietyHud` | `ledgerTab` becomes a tab index over four tabs |
| `core/Events.ts` | add `alarm { kind, position }` |
| `core/Audio.ts` | add `alarmBell` |
| `voxel/blocks.ts` | add `RedRock`, `RedRockDark` |

---

## 12. Commit sequence

Every commit leaves `npm test` and `npm run build` green. Work happens on the feature branch
(`claude/peaceful-einstein-g9al5k`). Each gate ends with the full verification pass; `main` is
merged and pushed once, after Gate C. `origin/mahjong-inn` and `origin/wilderness-setpieces`
are not merged in this step.

**Commit 0 — housekeeping:** a lean root `CLAUDE.md`, three nested ones (`src/sim`,
`src/social`, `src/voxel`) and `.github/workflows/ci.yml` (`npm ci`, `npm test`,
`npm run build` on push and pull request).

**Gate A — the skeleton (the game still plays as one village, in a bigger world)**

| # | Commit | Content |
|---|---|---|
| 1 | Merge entity pack | `git merge --no-ff origin/entity-pack` |
| 2 | Stone Guardian crater-leap | §10.2 (d); independent, so it ships first |
| 3 | Chunk-backed `VoxelWorld` | chunk table, codec, pristine store; migrate every `world.data` reader; chunked registry tables; world still 256² |
| 4 | Mesh streaming and fog curtain | `ChunkStreamer`, light-volume window, per-column lanterns, camera-following backdrop; world still 256², so it must look the same as before |
| 5 | Widen the world | `WorldSpec` 768 × 64 × 384, region terrain, Trade Road, ground tiles, `WorldGenerator`, Emerald golden-hash guard |

**Gate B — the headless realm (visible through the Ledger; Redstone Gorge is a real economy with no buildings yet)**

| # | Commit | Content |
|---|---|---|
| 6 | Settlement-ready `VillageSim` | cast, layout and config as parameters; external primitives; `coinNet`, `tradeIn/Out` audits |
| 7 | `WorldSim` | `Settlement[]`, road, ledger, prices, caravans, both specs; the realm soak |
| 8 | Macro events, threats, contracts | Famine and Feast, camps and headless ambush, warden sweeps, contracts with escrow, diplomacy numbers |
| 9 | Society for two towns | `createSociety(spec)`, Redstone cast, parameterised `SocialBridge`, `WorldBridge`, news and new verbs, feud drivers |

**Gate C — alive**

| # | Commit | Content |
|---|---|---|
| 10 | Redstone Gorge in voxels | site terracing, prefab stamping, props, nodes, manifest; road dressing; camps and shrine |
| 11 | Multi-settlement embodiment | `Realm`, `SettlementView`, hydrate and dehydrate, realm-wide `N` |
| 12 | Caravans in 3D | cart, ox, crew, cargo, blocked-road reports; mule and courier |
| 13 | Road foes | bandits, cultists, wolves, boar; live ambush; the outlaw raid; projectile factions |
| 14 | Ledger, board and labels | four Ledger tabs, contracts on the board, building labels, wardrobe on villagers |
| 15 | Alarm and compass | bell, compass strip, edge arrow, `N` note |
| 16 | Balance and audit | soak thresholds, `scripts/realm-shots.cjs`, perf budgets, README and ROADMAP, sub-agent screenshot audit |

---

## 13. Test plan

New and extended Vitest suites, by commit.

| Commit | Suite | What it proves |
|---|---|---|
| 2 | `cave.test.ts` (+) | `guardianEscape` triggers when pitted, unreachable or stalled; never while attacking; the landing cell is standable arena floor; the landing does not carve |
| 3 | `voxel.test.ts` (+), `chunkStore.test.ts` | every public method agrees with a flat-array oracle under 50,000 random edits; codec round-trip; freeze, thaw and uniform collapse are invisible; seal and settlement-scoped reset |
| 3 | `prefabRegistry.test.ts` | chunked tables equal the dense oracle through register, release, damage, repair and resync |
| 3 | `pathfinder.test.ts` (+) | existing route and fuzz tests unchanged; expansion-time budget within 20 % |
| 4 | `streaming.test.ts` | load and unload sets with hysteresis; nearest-first with forward bias; budgets respected; never more than the cap loaded |
| 4 | `streaming.test.ts` — **persistence** | in Emerald Hollow: crater a building, hammer-repair part of it, shatter two props and restore one, complete a commission. Stream away until every column is unloaded and its chunks frozen, then return. World hash, each prefab's `missing` set, the shattered-prop ids and the commission's voxels are all identical. |
| 5 | `worldgen.test.ts` (+) | deterministic hash; Emerald golden hash; every place in both towns reachable from its plaza; the road walkable end to end by the Pathfinder; both gates on the road; generation under 6 s |
| 6 | `villageSim.test.ts` (unchanged) | the standalone village: every existing test, including its eight 100-day soaks, passes without edits |
| 6 | `settlement.test.ts` | a 16-villager cast balances; primitives keep `C_s = E_s + X_s`; `playerLeave` then `playerEnter` conserves; a cave-less town never raids |
| 7–8 | `worldSim.test.ts` | below |
| 9 | `social.test.ts`, `bridge.test.ts` (+) | Emerald Hollow byte-identical; Redstone cast has no contradictions; both bridges conserve coin; a deed done in one town on day 10 is known to at least three people in the other by day 14; a robbery adds heat there on arrival; determinism and save/load with two towns |
| 10–13 | `villageRuntime.test.ts` (+) | dehydrate mid-day then hydrate: no villager lost, positions match the sim, forced arrivals within today's 5 % bound; a cart crosses the real road; a cratered road blocks then clears |
| all | `simPurity.test.ts` | scans `src/sim/world/` and the new bridge file |

### The 100-day multi-town soak (`worldSim.test.ts`)

Runs: seeds 1, 2, 3 untouched; then six stress runs.

| Run | Stress |
|---|---|
| a | Famine-heavy: back-to-back Famines in alternating towns |
| b | Bandit-heavy: camps at cap, warden sweeps weakened |
| c | Feud: injected provocations until embargo, then gifts |
| d | Outlaw player: raids a cart every third day and sells the goods across the border |
| e | Churn: both towns flip embodied on and off at random with no body reports, so every leg ends on its deadline |
| f | Three towns: a synthetic third settlement founded on day 20 through `foundSettlement` |

Checked **every sim day**, in every run:

- World coin identity and each town's local identity (§6.3).
- World goods identity per good and each town's `auditGoods` at zero (§6.4).
- Nothing negative anywhere: stock, cargo, purses, escrow, stashes.
- Every villager in every town ate; hunger below the starving threshold outside a Famine;
  activity changed within a day; no travel leg past its deadline; no job past its maximum age.
- No caravan in one phase longer than its deadline; every contract resolved or expired.
- Every treasury at or above its wage reserve.

Checked **at day 100** in the untouched runs:

- Emerald Hollow exported grain, bread and wood and imported iron and tools; Redstone Gorge the
  reverse; both above a minimum volume fixed in the balance commit.
- Comparative advantage persists: grain is still dearer in Redstone Gorge, tools dearer in
  Emerald Hollow.
- Neither town spent more than a bounded number of worker-days without tools or on relief
  meals.
- No treasury holds more than 80 % of `W₀`; outlaw stashes hold less than 10 %.
- At least one Famine and one Feast happened, and food shipped to the Famine town during it was
  at least 1.5× the baseline.
- The second 50 days trade at least 80 % of the first 50 (no slow death).
- Two runs of the same seed hash identically; saving on day 37 with a cart mid-road and loading
  continues to the same day-100 hash.
- The whole run takes under 4 s.

---

## 14. Playwright visual and perf audit

New `scripts/realm-shots.cjs` (same `window.__dao` hooks as the existing scripts; output to
`docs/screenshots/realm/` plus `perf.json`). A sub-agent audits every shot against this list.

**Screenshots**

| # | Scene | Must show |
|---|---|---|
| r01 | Emerald Hollow plaza, day | same framing as the existing showcase shot; the town is not hazier than before |
| r02 | Emerald Hollow overview from the rooftop | the whole town clear; the curtain only beyond it; no missing columns |
| r03 | South Gate, caravan loading | cart, ox, driver; the bed filling with sacks |
| r04 | Mid-road at the Border Stone | cobble, mileposts, flanking woods, both horizons fogged evenly |
| r05 | Serpent Bridge with a cart crossing | wheels on the deck, ox hitched at the pole |
| r06 | Gorge Mouth looking east | red rock, the gatehouse emerging from the curtain |
| r07 | Redstone Gorge plaza, day | labelled buildings, villagers in role dress, forge glow |
| r08 | Redstone Gorge overview | terraces, mine adits, no z-fighting on stamped prefabs |
| r09 | Redstone Gorge at night | lanterns and light volume correct 440 voxels from the old world centre |
| r10 | Bandit ambush, live | marauders, escort fighting, alarm arrow on the HUD |
| r11 | Cultist ambush at dusk | orbs in flight, the Elder's staff |
| r12 | Wolves and the Spirit Boar | silhouettes read at 30 voxels |
| r13 | Player raids a cart | crates spilled, WANTED on the HUD |
| r14 | Notice Board, Contracts page | four contracts with rewards |
| r15 | Ledger: each of the four tabs | both `books balance ✓` badges and the realm line |
| r16 | Chronicle during a Famine | announcement lines and a traveling rumor |
| r17 | Compass during a cave raid | bearing strip, red marker, edge arrow |
| r18 | Stone Guardian in a crater | landing telegraph, then back on the arena floor |
| r19 | Persistence pair | crater and smashed props in Emerald Hollow; fly to Redstone Gorge and back; the second shot matches the first |
| r20 | Sword flight strip, 8 frames from town to town at boost | no holes, no popping inside the curtain |

**Perf probe** (600 frames per site; SwiftShader, so only step time and counts are judged):

| Site | Draw calls | Triangles | Step avg |
|---|---|---|---|
| Emerald Hollow plaza | ≤ 620 (baseline 526–582) | ≤ 330k (baseline 223k–296k) | ≤ 0.5 ms |
| Emerald Hollow overview | ≤ 800 (baseline 661–701) | ≤ 350k | ≤ 0.6 ms |
| Mid-road, cart passing | ≤ 500 | ≤ 250k | ≤ 0.5 ms |
| Redstone Gorge plaza | ≤ 700 | ≤ 350k | ≤ 0.5 ms |
| Live ambush | ≤ 750 | ≤ 350k | ≤ 0.7 ms |

The existing probes record numbers but enforce nothing; this one **fails** on a breach. Further
checks:

- **Flatness.** Emerald Hollow's numbers after commit 5 (world widened) are within 10 % of the
  numbers after commit 4 (same streaming, 256² world). That is the direct proof that cost does
  not follow world size.
- **Flight.** During the r20 boost flight: no frame's step above 12 ms, the stream backlog never
  above 60 columns, and zero unmeshed columns inside the curtain's start radius on any sampled
  frame.
- **Hydration.** Entering Redstone Gorge: no single frame above 12 ms.
- **Boot.** Time to first frame recorded, and no more than 2.5 s above today's.
- **Memory.** Resident typed-array bytes (voxels, pristine, registry, light volume) reported by
  `debugStats()` and recorded.
- Zero page errors and console errors in every scene.

---

### 14.1 As built (the final build, measured)

Software renderer, 1280×720, radius 14, both towns embodied, 11:00.

| View | Draw calls | Triangles | Step (ms) | Budget |
|---|---|---|---|---|
| Emerald Hollow plaza | 427 | 203k | 0.46 | 620 / 330k / 0.5 |
| Emerald Hollow overview | 632 | 240k | 0.33 | 800 / 350k / 0.6 |
| Mid-road | 468 | 208k | 0.32 | 500 / 250k / 0.5 |
| Redstone Gorge plaza | 511 | 260k | 0.43 | 700 / 350k / 0.5 |
| Redstone Gorge overview | 590 | 255k | 0.39 | |
| Valley from the south | 463 | 233k | 0.27 | |
| Live ambush, 4 bandits | 656 | 236k | 0.45 | 750 / 350k / 0.7 |
| Live ambush, 6 foes, pulled back | 744 | 273k | | 750 / 350k |

Boot is 5.2 s with zero page errors. `scripts/stream-check.cjs --view=0` passes on the built
bundle: two laps of 6,423 frames, no column unmeshed inside the curtain's start, backlog at most
5, 805 geometries and 52 textures before and after each of three out-and-back flights, and no
pixel changed by culling in nine views.

**Bodies are built at load.** The first run of that check on the final code failed: the first
cart rig, the first foe of each kind and Redstone Gorge's villagers getting their bodies each
cost one step of 12 to 25 ms. Their geometry is cached for the life of the app, so
`SettlementView.prewarm`, `CaravanViews.prewarm` and `RoadFoes.prewarm` build one of each while
the game loads, and a town's bodies arrive two a frame. A town getting its bodies is now a step
of about 5 ms, and boot time did not measurably change.

### 14.2 As built (the visual audit)

A sub-agent that built none of it ran every scene of every shot script on the final build
(104 realm, 6 root, 20 village, 33 combat, 38 society; no page errors) and looked at the realm
images and about half of the Phase 1 sets. Fixed from it: the alarm label overprinting the
compass caption when the cart is dead ahead, long toasts running under the HUD plates, Ledger
coin rows running label and value together, the Chronicle's side column running over the
hotbar, and `scripts/society-shots.cjs` (written for a two-tab Ledger). 36 realm images are
committed in `docs/screenshots/realm/`; the rest are regenerated by `scripts/realm-shots.cjs`.

Left open, in the order a player would mind them: name plates overlap one another in a close
fight (3D sprites with no declutter, as in Phase 1); speech bubbles and toasts are cut by an
open board panel; a building label can show through an interior wall or leave a clipped
fragment at the screen's edge; "1 iron bars"; the Chief's Town page has no scroll cue; a
free-camera still of the Gorge carries the plate of the town the player's body stands in;
`scripts/village-shots.cjs` poses three scenes for an older UI.

## 15. Risks and fallbacks

| Risk | Mitigation or fallback |
|---|---|
| Meshing cannot keep up at boost speed | forward-biased queue and a 48-voxel curtain of slack; then lower `VIEW_RADIUS`; last resort, move the mesher to a worker (the chunk table makes that possible) |
| World generation makes boot too slow | the frozen store and seal are incremental; fallback is 768 × 64 × 256 via `WorldSpec` |
| The curtain makes Emerald Hollow look hazier | curtain starts at 160, beyond the town's far corner from the plaza; r01 and r02 are compared with today's shots |
| Coin pools in one town or in merchant purses | net settlement, wage-reserve clamps, dividends, tariffs and warden sweeps; the soak asserts the 80 % and 10 % bounds |
| Two-town balance takes long to tune | Gate B exists for this: the realm soak and the Ledger are available before any 3D work depends on the numbers |
| `src/npc/index.ts` restructuring breaks Emerald Hollow | commit 11 is a behaviour-preserving refactor first, with the existing runtime, society and combat suites as the net; Redstone Gorge is switched on in the same commit only after they pass |
| Rumors land awkwardly in dialogue | re-minted facts use the existing templating path; the existing 300-day prose-coherence fuzz is extended to cover the new verbs |
| Two smiths contend for one forge station | checked in commit 6; fallback is one smith plus role fallback, with the same output from the richer veins |
| Scope | the gates are independently shippable; Gate C's commits 12–15 can be reordered or trimmed without touching A or B |

---

## 16. Out of scope

- Founding new settlements in play (Step 2). The API (`foundSettlement`) and the three-town
  soak exist; no UI or gameplay does.
- Saving to disk. The realm serialises and restores in tests; no save slot is added.
- Caravan crews as full social persons (wages, meals, ties, romance). Step 1 keeps them
  abstract; the `NewsItem` path does not change when that is added.
- Lazy generation of regions and worker meshing. Both are prepared for, neither is built.
- Exiled-villager bandit camps and wilderness monster caves (Step 4). Step 1's camps are fixed
  sites with a strength number.
