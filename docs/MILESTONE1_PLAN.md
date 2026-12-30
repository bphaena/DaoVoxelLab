# Milestone 1 Plan — One Living, Self-Feeding Voxel Village + Monster Cave + Guard/Combat Loop

**Status: Step 1 ("IT'S ALIVE!" = Pieces 1 + 2) played and approved at Playtest Stop #1. Step 2 ("PUT 'EM UP" =
Piece 3) is BUILT and waiting at Playtest Stop #2** — see §4.6 for what shipped and where it differs from the plan.
Master sequence: [`ROADMAP.md`](./ROADMAP.md).

Three pieces, two playtest stops:

| Piece | Delivers | Stop |
|---|---|---|
| 1 | `256×64×256` destructible region: town + farms + woods + mine + workplaces + empty cave | internal checkpoint (screenshots + perf numbers) |
| 2 | Headless `src/sim/` economy, 17 voxel villagers, pathfinding + anti-stuck, repair/construct crews, Chief's wants + taxes, **player step-in jobs for coins**, Village Ledger (`L`) | **Playtest Stop #1** |
| 3 | Guard reactions, cave monsters + mini-boss, **monster food raids**, **Dojo Master** teaching skills, drops → Blacksmith | **Playtest Stop #2** |

Out of scope for M1 (hooks only): macro continent, multiple villages, dialogue/social brain, trade caravans, villager death.

---

## 0. What the current code gives us (facts the plan is built on)

- `VoxelWorld` is one dense `Uint8Array` (`x + z*sx + y*sx*sz`), 16³ chunks, dirty set covers the 3×3×3 neighbourhood, `onChange` listeners, `snapshot/restore`, DDA `raycast`, `carveSphere`. Pure, already runs in Vitest.
- `PrefabRegistry` keeps a world-sized `blueprint` (1 B/voxel) + `owner` (2 B/voxel) table and per-prefab `missing` sets, updated incrementally from `onChange`. `repairNear` restores nearest/lowest first and takes an `avoid` AABB.
- `TownGenerator` writes the town in **absolute coordinates on a 128² map**; every structure goes through `Builder.structure(name, fn)` which auto-registers a prefab. Trees and lantern posts already skip occupied cells (`canPlant`, `b.get(...) === Air`), so new buildings displace greenery for free.
- `ChunkRenderer` meshes per chunk, stitches GPU geometry per 16×16 **column** (1 opaque + 1 water mesh), finishes dirty sets ≤ 40 chunks in the same frame, larger backlogs at 14 chunks/frame.
- `player/Collision.ts` (`moveAndSlide`, `depenetrate`, `boxFree`, 1.05 step height) is pure and reusable for NPC bodies as-is.
- `ProjectileSystem` + `CombatTarget` (`position`, `hitRadius`, `alive`, `takeDamage`) already drive slash / rocket / wave hits; targets are a fixed list set once by `MasterManager` (needs to become a registry).
- Keys in use: WASD, Space, Shift, Ctrl **and `C`** (both = descend while flying), E, F, 1–5, wheel, R, G, N, Tab, LMB/RMB.
- The mesher renders only `solid && !transparent` blocks (opaque pass) and water. A non-solid, non-water block is currently invisible — wheat needs a small mesher addition (§1.4).
- `tests/voxel.test.ts` builds the town on a `128×64×128` world via `generateTown(world, prefabs)`; that signature and output must keep working.

### Measured budget (throwaway benchmark in this container, Node, not committed)

| | 128×64×128 (today) | 256×64×256 (town + crude hills + mountain + carved chambers) |
|---|---|---|
| generate | 43 ms | 86 ms |
| mesh every chunk (boot) | 80 ms / 256 chunks | **237 ms / 1024 chunks** (max 1.1 ms per chunk) |
| opaque+water quads | 22 k | 71 k (crude terrain; real content budget below) |
| rocket crater r=4.2 remesh | 1.7 ms / 4 chunks | **1.0–1.8 ms / 2–4 chunks** (independent of world size) |
| r=10 blast in the mountain | — | 3.8 ms / 8 chunks |
| `snapshot` / `restore` / `prefabs.resync` | — | 1.6 ms / 1.3 ms / 12 ms |
| walkable cells (nav graph size) | — | ~72 k |
| A* long route (160–300 voxels) | — | 4.6–6.4 k expansions, 8–19 ms cold |
| A* unreachable goal (floods the map) | — | 60 k expansions, ~80 ms → **must be capped + time-sliced** |

Conclusion: a single dense `256×64×256` array is comfortable. Destruction cost does not change; only boot meshing (+160 ms once) and the `G` full-remesh backlog grow, and both have cheap fixes (§1.6).

---

## 1. Architecture

### 1.1 Layers and file layout

```
src/sim/        PURE headless village (no three, no DOM, no Math.random/Date/performance)
  index.ts        createVillageSim(config, seed) → VillageSim { tick(), report(), drainEvents(), snapshot(), serialize() }
  config.ts       every tunable: cast, recipes, rates, schedules, reserves, quotas, travel table
  types.ts        ids + state interfaces (JSON-serialisable plain data only)
  rng.ts          mulberry32 with named forks (rng.fork('farms')); state is part of VillageState
  clock.ts        minute/hour/day helpers, schedule phases
  goods.ts        Stock ops + audit counters (produced / consumed / imported / banked)
  places.ts       place graph, bins, integrity/operational flags, travel-time matrix
  nodes.ts        farm plots, trees, ore veins (growth / regrow state machines)
  villagers.ts    villager state, hunger/energy, wallet, carrying, tool wear, KO
  planner.ts      per-role priority planners: (villager, state) → Task
  tasks.ts        task execution: travel legs, work actions, hauling, eating, sleeping, patrol
  economy.ts      recipes, quotas (Chief's orders), wages, bread sales, stock-take + surplus banking
  repair.ts       damage reports → RepairJobs, claims, progress, timeouts
  crime.ts        witness reports → heat / alarm level, guard duty        (state in Piece 2, hostility in Piece 3)
  cave.ts         chamber populations, respawn timers, loot tables         (Piece 3)
  player.ts       player inventory / gear tier / standing                  (Piece 3)
  needs.ts        Needs Board (Scribe posts)                               (M2 dialogue hook)
  social.ts       INTERFACES ONLY: memory-event log + relationship table   (M2 hook, no behaviour)
  serialize.ts    toJSON / fromJSON + stable state hash                    (dehydrate / hydrate)

src/voxel/      (existing) + RegionGenerator.ts, Terrain.ts, CaveGenerator.ts, ResourceNodes.ts, Manifest.ts
src/npc/        embodiment — may import three + voxel, never imported by src/sim
  Pathfinder.ts   voxel A* + PathService (budgeted queue, route cache)     pure (VoxelWorld only)
  NpcBody.ts      AABB body on player/Collision.ts, path following, stuck watchdog   pure (three math only)
  VillageDirector.ts  hydrate/dehydrate bodies from sim state; routes sim events ↔ world reports
  DamageWatcher.ts    prefab damage → sim.report({type:'damage'}); explosion witnesses
  NodeView.ts     applies sim node state to voxels (wheat stages, tree chop/regrow, ore)
  VillagerAvatar.ts, outfits.ts, anims.ts     hinged box-limb figures
  GuardBrain.ts, monsters/{Slime,Goblin,StoneGuardian}.ts, Pickups.ts      (Piece 3)
src/combat/     + Skills.ts (C / V / Q), target registry
src/ui/         + Ledger.ts (L overlay), interaction prompt
tests/          worldgen, simPurity, villageSim, pathfinder, cave (+ existing 3 stay green)
```

Module order in `main.ts`: `voxel → player → combat → village → hud`; step order `player, combat, village, voxel, hud`.

### 1.2 The sim ↔ world contract (why a multi-village kingdom needs no sim rewrite)

The sim never reads a voxel. It knows **places** (named nodes with bins and an integrity number), **resource nodes** (plots / trees / veins with integer state), a **travel-time matrix** between places, and villagers. Everything spatial is injected or reported.

```
            reports in (world → sim)                        events out (sim → world)
  arrived{vid} · pathBlocked{vid,place} · stuck{vid}      travel{vid,to} · forceArrive{vid,place}
  damage{prefabId,place?,missing,source}                  activity{vid,action,node?} · shout{vid,kind}
  repairProgress{job,missing} · nodeDamaged{node,lost}    nodeChanged{node,stage} · stockChanged
  witness{vid,crime} · villagerHit{vid,dmg}               repairJobOpened/Closed · alarmChanged{level}
  monsterKilled{chamber,type} · turnIn{...}               needPosted · caveRespawn{chamber} · dayStarted
```

Each villager has `embodied: boolean`.

- **Headless / dehydrated** (`false`): a travel leg completes at its ETA, work actions run on their timers. This is the Vitest soak and every future off-screen village.
- **Embodied** (`true`): the sim waits for the body's `arrived` report — but only until the leg's **deadline** (`eta + max(30 sim-min, travel time)`). At the deadline the sim emits `forceArrive` and carries on. *The sim proposes, the body confirms, the deadline disposes.* No physics problem can stall the economy.

`VillageDirector.hydrate(state)` / `dehydrate()` flip that flag and create/destroy bodies. M1 exercises it at boot, on `G`, on "skip to dawn", and in tests — the same path the kingdom layer will use.

### 1.3 Determinism rules (enforced by `tests/simPurity.test.ts`)

- Fixed tick = **1 sim-minute**. The live game accumulates `dt × timeScale` and runs whole ticks; frame rate never changes outcomes.
- Integers only for goods, coin and progress counters (growth is "minutes grown", not a float fraction).
- All iteration by array index; no `Map`/`Set` iteration order dependence in logic.
- Purity test greps `src/sim/**` for `three`, `document`, `window`, `Math.random`, `Date`, `performance` and fails on any hit.

### 1.4 Additive changes to LOCKED shared files (need your OK)

| File | Change |
|---|---|
| `voxel/blocks.ts` | append 13 block ids (27 → 40); new `foliage` flag = rendered, non-solid, never culls neighbours |
| `voxel/ChunkMesher.ts` | third branch for `foliage` blocks (opaque pass, no AO occlusion contribution) |
| `voxel/VoxelWorld.ts` | `restore(snap, { diff: true })` marks only chunks whose bytes changed |
| `types.ts` | `PrefabInfo.kind?: 'structure' \| 'ground' \| 'wild'`; `IPrefabRegistry.repairPrefab(id, max, avoid)` + `release(cells)`; `IVoxelSystem.manifest`; `GameContext.village`; `GameState.clock / alarmLevel`; `ICombat.registerTarget / unregisterTarget` |
| `core/Events.ts` | `explosion.source: 'player' \| 'enemy' \| 'npc'`; new `villagerHit`, `alarm`, `pickup` |
| `combat/Projectiles.ts` | `takeDamage(…, { impulse?, source? })` for knockback + crime attribution |
| `main.ts` | world size, `createVillage`, step order |

New block ids: `TilledSoil, WheatSprout*, WheatGreen*, WheatRipe*, Sapling*, IronOre, CaveStone, SpiritCrystal (emissive), Brick, OvenGlow (emissive), IronBlock, Thatch, Crate` (`*` = foliage).

---

## 2. Piece 1 — Expanded destructible region

### 2.1 World size: dense `256×64×256` (recommended over a sparse chunk map)

| Memory | Bytes |
|---|---|
| voxel data | 4.19 MB |
| prefab blueprint (1 B) + owner (2 B) | 12.58 MB |
| pristine snapshot for `G` | 4.19 MB |
| **typed arrays total** | **≈ 21 MB** (5.2 MB today) |
| GPU + cached mesh arrays at the 140 k-quad budget | ≈ 30 MB + 30 MB |

Sparse chunk storage buys nothing at this size and costs a rewrite of the hot `getBlock` path. `getBlock/setBlock` already is the abstraction; storage can change behind it when a second village needs it.

**Render budget (hard targets, checked by the perf probe):** ≤ 140 k opaque quads total; ≤ 256 column draw calls before culling (64 today); crater remesh ≤ 4 ms; steady-state `step()` CPU p95 ≤ 4 ms with 17 villagers. Fog already hides the far side (59 % fogged at 256 voxels at the day density), so no LOD system is planned.

### 2.2 Town placement: centred, offset `(+64, +64)`

`TownGenerator` gets a `Builder` origin; all its direct `world.*` calls (`layGround`, `canPlant`, `feetAt`, tile registration) go through local→world helpers. `generateTown(world, prefabs)` on a 128 world keeps producing today's town byte-for-byte (regression-tested). New entry point: `generateRegion(world, prefabs, seed) → RegionManifest`.

Map, 1 character = 8 voxels, north up, sun comes from the south-west (so the mountain sits NE and never shades the town):

```
nnnnnnnnnnnnnnnnnnn^^^^^^^^^^^^^     ^ mountain   n foothills   . meadow
nnnnnnnnnnnnnnnnnnn^^^^^^^^^^^^^     # legacy town footprint (unchanged)
nnnnnnnnnnnnnnnnnnn^^^^^^^^^^^^^     T logging woods      " wheat plots
...................^^^^^^^^^G^^^     ~ stream / pond      = lanes   : south road
...................^^^^^^^^^^^^^     M mine face + ore veins
...................^^^^^^^^^^^^^     E cave mouth  S slime grotto  R raider camp  G guardian hall
.......................^^^S^^R^^
.......................^E^^^^^^^     W watchtower (guard barracks)   L scripture hall
........################^^^^^^^^     H town hall (Jade Cloud Pavilion)   I inn
........################..^^^^^^     D dojo   P plaza (spawn)   t teahouse   s shrine
........####W######LL###..^^^^^^     B storage barn   K bakery   F forge   (Craft Row)
.TTTTTT.################..^^^^^^     O south gate   p guard post   g west gate
.TTTTTT.########H#######..^^^^^^     w woodcutters' lodge   k miners' bunkhouse   f farmstead
.TTTTTT.###I############..^^^^^^
.TTTTTT.#############D##..^^^^^^
.TTTTTw=g###############..^^^^^^
.TTTTTT.###t####P#######..^^^^^^
.TTTTTT.################..^^^^^^
.TTTTTT.################..^^^^^^
.TTTTTT.############~~##..M^^^^^
~~~~~~~~~~~~~~~~~~~~~###..M^^^^^
.TTTTTT.##s##BB##K##F###..M^^^^^
.TTTTTT.========O=========M^^^^^
.TTTTTT........p:........kM^^^^^
...........""""":""""....^^^^^^^
...........""""":""""....^^^^^^^
................:.........^^^^^^
..............f.:.........nnnnnn
................:.........nnnnnn
..........................nnnnnn
................................
................................
```

### 2.3 Places (world coordinates; footprints ±2 tuned in implementation)

| Place id | What | Footprint / anchor | Notes |
|---|---|---|---|
| `hall` | Town Hall = existing **Jade Cloud Pavilion** | x116–140, z88–104, door S (128,104) | name and voxels unchanged |
| `inn` | existing **Drunken Crane Inn** | x76–100, z98–114, door E (100,106) | supper + wage table |
| `barracks` | existing **Crane Watchtower** | x92–106, z74–88 | guards sleep here |
| `scripture`, `teahouse` | existing | — | Scribe's home; evening leisure spot |
| `barn` | **Harvest Barn** (new) | ≈ x109–121, z167–176, door S | thatch roof, crate stacks, builders' timber yard on the west side |
| `bakery` | **Golden Wheat Bakery** (new) | ≈ x135–147, z168–176, door S | brick oven with `OvenGlow`, chimney |
| `forge` | **Iron Crane Forge** (new) | ≈ x160–172, z168–176, open south front | furnace (`OvenGlow`), `IronBlock` anvil, quench trough |
| `guardpost` | **South Gate Guard Post** (new) | ≈ x117–123, z183–189 | weapon rack, brazier |
| `farmstead`, `lodge`, `bunkhouse` | three one-storey cottages (new) | (115,218) · (55,120) · (200,190) | homes for farmers / woodcutters / miners |
| `farm` | 12 wheat plots, 10×6 each | x92–126 and x132–166, rows z192–197 and z201–206 | either side of the south road |
| `woods` | Whispering Pine Wood | x6–58, z92–188 | 36 pines + 8 bamboo clumps as resource nodes |
| `mine` | Redstone Quarry | cliff face x216–222, z150–200 | 6 veins × 16 `IronOre`, one stepped terrace |
| `cave` | Hollow of the Stone Guardian | mouth (196,10,62), interior x198–250, z6–66 | §2.5 |

New lanes: **Craft Row** (z180–182, x104–192) continuing east as **Mine Road** to x214; **Woodcutters' Lane** (z119–121) west from the west street through a new small **West Gate** paifang at (66,120); **South Road** (x125–131) from the gate to z230; **Pilgrim's Path** from the scripture-hall lane to the cave mouth.

New buildings reuse `buildPavilion` with new option sets plus a few interior props; every one is wrapped in `b.structure(...)`, so it is a prefab: destructible and hammer-repairable with no extra work. `kind: 'structure'`.

### 2.4 Terrain, ground prefabs, resource nodes

- `Terrain.ts`: deterministic height function. Flat `GROUND_Y = 8` inside the town footprint and under farms/lanes; ±3 rolling meadow blending in over 24 voxels; NE massif and east ridge up to y≈58 (stone core, `CaveStone` below 6 deep, grass/dirt skin). All slopes that villagers use are 1-block steps.
- Ground prefabs: the existing 32×32 tiles extend to the whole map and to full height, registered **last** so they only claim unowned voxels. Town + farm + lane tiles are `kind: 'ground'` (builders maintain them). Mountain/cave/meadow tiles are `kind: 'wild'` — the player can hammer them back, builders ignore them.
- **Resource nodes are deliberately not prefabs.** A chopped tree or mined vein must not show ghost voxels, raise a repair job, or be "repaired" for free wood. `ResourceNodes.ts` (pure) owns per-node voxel lists (bottom-up), calls `prefabs.release(cells)` for cells that replace terrain (ore), and exposes `setStage(node, n)`. It also watches `onChange` on its cells so a rocket through the wheat becomes `nodeDamaged` for the sim.

| Node | Voxels | Visual stages driven by the sim |
|---|---|---|
| farm plot | `TilledSoil` bed (ground prefab) + wheat cells (node) | fallow → `WheatSprout` → `WheatGreen` → `WheatRipe` → cut |
| pine / bamboo | trunk + needle pads (same shapes as today's pines) | mature → removed top-down while chopped → stump → `Sapling` → young → mature |
| ore vein | 16 `IronOre` cells set in the cliff face | ore count shown front-to-back |

### 2.5 Cave layout (carved in Piece 1, populated in Piece 3)

`CaveGenerator.ts` carves deterministic SDF primitives (ellipsoids + capsules along a polyline, hash-roughened walls) and returns a `CaveManifest` with chamber centres, floor heights, spawn points and the boss arena.

| Part | Centre (x, floor y, z) | Size (x × z × h) | Contents |
|---|---|---|---|
| Mouth | (196, 10, 62) | 5 × 5 opening, faces SW toward town | timber frame, two spirit braziers |
| Tunnel A | → NE | 4 wide, 4 high, ~12 long | |
| **Slime Grotto** | (210, 10, 52) | 20 × 16 × 8 | shallow pool, cyan crystal clusters |
| Tunnel B | → E | 3 wide, side nook with ore + shard cluster | |
| **Raider Camp** | (234, 13, 54) | 24 × 18 × 9 | two levels (ledge +3), crates, campfire |
| Tunnel C | → N, rising | stair ramp, 3-wide stone bridge over an 8-deep chasm (pit has a climb-out ramp) | |
| **Guardian's Hall** | (226, 17, 24) | 34 × 30 × 14 dome | 4 crystal pillars, dais, violet/gold crystals |
| Skylight shaft | above the hall | 5 × 5, up to the summit | sun shaft; flying-sword entrance/escape |

Walls are ordinary `wild` terrain: fully destructible, player-repairable.

**Cave darkness** without voxel lighting: a "cave factor" from the camera's position inside the manifest's dark volumes scales the hemisphere light (×0.2 at depth), shifts fog to near-black and nudges exposure; the mountain already blocks the sun via the shadow map. `SpiritCrystal` joins the `LanternGlow` halo + pooled point-light system (lantern cap 512 → 1024, light pool 8 → 10) and the player carries a faint qi light underground. Town look is untouched.

### 2.6 Performance work items

1. `restore(snap, {diff:true})`: `G` remeshes only chunks that actually changed (today it would queue all 1024 → ~1.2 s of catch-up).
2. Boot: keep the synchronous first mesh (~240 ms); if it shows as a hitch, mesh nearest-first over 3–4 frames behind the existing click-to-play overlay.
3. NPC draw calls: 6 merged meshes per villager on one shared vertex-colour material; shadow casting only within 60 voxels.
4. `?perf=1` HUD line: fps, frame-ms p95, draw calls, triangles, quads, pending chunks, NPC count, path-ms.
5. Playwright perf probe: scripted flight + 20 rockets, records `step()` CPU ms and renderer stats. Headless Chromium fps is not representative, so the 60 FPS sign-off is the probe's CPU/draw-call numbers **plus** your machine at the playtest.

### 2.7 Piece 1 tests and done-criteria

`tests/worldgen.test.ts`:
- region generation is deterministic (same seed → identical bytes);
- legacy town region equals the 128-world town voxel-for-voxel outside the listed new-building footprints;
- every workplace is a registered prefab at integrity 1; no two `structure` prefabs overlap;
- every non-air voxel is prefab-owned **or** a resource-node cell;
- every place door / work spot is standable, and every pair of places is connected (uses the Piece 2 pathfinder; added when it lands);
- cave: entrance → each chamber → boss arena connected; spawn points have headroom.

Done when: existing 3 suites + worldgen pass, `npm run build` passes, budgets in §2.1 hold, and new overview screenshots (day, night, farms, mine, cave mouth, cave interior) pass the Sonnet visual audit. No playtest stop; I continue into Piece 2 unless you want to look.

---

## 3. Piece 2 — `src/sim/` economy + living villagers + Ledger (**Playtest Stop #1**)

### 3.1 Time

- 1 tick = 1 sim-minute; 1 day = 1440 ticks; live speed **2 sim-min per real second → 12 real minutes per day**.
- `[` / `]` switch ×1 / ×2 (bodies jog at ×2). Anything faster is a **skip**: dehydrate → tick headless → hydrate.
- The clock drives the existing day/night blend (dusk 19:00, dawn 05:30, blend lengthened to ~12 s). `N` becomes "skip to next dawn/dusk".

### 3.2 Cast (17 named villagers)

| Role | Name | Home → Work | Outfit / prop |
|---|---|---|---|
| Chief | Elder Bai Songhe | hall | purple-gold robe, winged official hat, staff |
| Scribe | Steward Wen Zhu | scripture → hall | grey-blue robe, scholar cap, scroll |
| Baker | Auntie Mai Xiang | bakery | white apron, puffy cap, peel |
| Blacksmith | Tie Dachui | forge | leather apron, bandana, smith hammer |
| Innkeeper | Madam Hu | inn | green tunic, teal sash, jug |
| Farmers ×3 | Tian Da, Tian Er, He Miao | farmstead → farm | straw dǒulì hat, hoe / sickle |
| Woodcutters ×2 | Lin Fu, Lin Song | lodge → woods | brown vest, green cap, axe |
| Miners ×2 | Shi Tou, Kuang Liang | bunkhouse → mine | grey tunic, lamp helmet (emissive), pick |
| Builders ×2 | Mu Jiang, Zhu Ping | teahouse → barn yard | ochre tunic, yellow headband, **gold Repair Hammer** |
| Guards ×3 | Captain Yue Feng, Luo Gang, Han Shan | barracks → patrol | vermilion lamellar, plumed helmet, spear |

### 3.3 Core data structures (`src/sim/types.ts`)

```ts
type Good = 'grain' | 'bread' | 'wood' | 'ore' | 'iron' | 'tools' | 'shards';
type Stock = Record<Good, number>;                       // integers

interface Place {
  id: PlaceId; kind: 'workplace' | 'home' | 'field' | 'public';
  bin: Stock;                 // goods physically here (barn = the big one)
  integrity: number;          // 0..1000, reported by the world; headless = 1000
  operational: boolean;       // integrity >= 600
}

interface Villager {
  id: number; name: string; role: Role; shift: 'day' | 'late' | 'night';
  home: PlaceId; work: PlaceId;
  at: PlaceId | null;                                    // null while travelling
  travel: { from: PlaceId; to: PlaceId; start: number; eta: number; deadline: number } | null;
  task: Task | null;
  hunger: number;             // 0 full … 120; +1 per 12 min; bread −60
  energy: number;             // 0..100
  hp: number; koMinutes: number;
  coin: number; owedWages: number; pantryBread: number;
  carry: { good: Good; qty: number } | null;             // cap 20 (craftsmen 24, innkeeper cart 40)
  hasTool: boolean; toolWear: number;
  embodied: boolean; stuckCount: number;
}

type Task =
  | { kind: 'goto'; to: PlaceId }
  | { kind: 'work'; action: ActionId; node?: NodeId; left: number }      // minutes remaining
  | { kind: 'haul'; good: Good; qty: number; from: PlaceId; to: PlaceId }
  | { kind: 'repair'; job: number }
  | { kind: 'patrol'; route: number; leg: number }
  | { kind: 'eat' } | { kind: 'sleep' } | { kind: 'idle'; why: string };

interface FarmPlot { id; state: 'fallow'|'sown'|'growing'|'ripe'|'ruined'; grownMin: number; tendedDay: number; claimedBy: number }
interface Tree     { id; species: 'pine'|'bamboo'; state: 'mature'|'stump'|'sapling'|'young'; grownMin: number; chopMin: number; claimedBy: number }
interface OreVein  { id; ore: number; regenMin: number; claimedBy: number }

interface BuildJob  { id; mode: 'repair' | 'construct';   // same Builder hammer pipeline for both
                      prefabId: number; place: PlaceId | null; missing: number;
                      priority: 0|1|2|3; state: 'open'|'claimed'|'done'; builders: number[]; openedAt: number }
type RepairJob = BuildJob;   // mode 'repair' = a damaged prefab; 'construct' = a blueprint with nothing built yet

interface VillageState { seed; rng; minute; places; villagers; plots; trees; veins;
                         treasury: number; taxRate: number; surplus: Stock; audit: Audit; quotas; jobs: BuildJob[]; wants: Want[];
                         needs: Need[]; crime: CrimeState; cave: CaveState; player: PlayerEconomy }
```

### 3.4 Recipes and rates (initial values in `config.ts`; the soak test is the arbiter)

| Action | Worker-minutes | In → Out |
|---|---|---|
| sow plot | 30 | — |
| tend plot (once per growth day; an untended day counts half) | 15 | — |
| wheat growth | 2880 passive | — |
| harvest plot | 60 | → 24 grain |
| bake batch | 50 | 12 grain + 1 wood → 6 bread |
| chop pine / bamboo | 90 / 30 | → 10 / 4 wood |
| replant | 10 | regrow 5 days pine, 2 days bamboo |
| mine | 30 | → 1 ore (vein cap 16, regen 1 per 360 min) |
| smelt | 40 | 2 ore + 1 wood → 1 iron |
| forge tools | 60 | 2 iron + 1 wood → 1 tools |
| builder repair | — | 20 voxels per sim-min; 1 wood per 60 voxels |

Other constants: walk speed 2 voxels/sim-min (4 voxels/s); 2 bread per villager per day; inn hearth 2 wood/day; one tool lasts 5 worker-days for farmers/woodcutters/miners/builders (no tool → actions take ×1.5, never blocked); gross wage 6 coin/day, bread 2 coin, head tax 1–3 coin/day set by the Chief (§3.5a).

**Chief's morning orders = daily quotas**: yesterday's consumption + an **export quota**, clamped by inputs. Initial quotas: bread 48, wood 40, ore 20, iron 8, tools 3; grain = every ripe plot. The export quota is the kingdom hook (a future tribute/trade dial).

### 3.5 Nominal daily balance (design arithmetic, to be confirmed by the soak)

| Good | Produced | Consumed | Net / day | ×100 days | Soak threshold |
|---|---|---|---|---|---|
| grain | 12 plots × 24 ÷ 2.2 days ≈ 131 | 96 (8 batches) | +35 | 3500 | ≥ 1500 |
| bread | 48 | 34 (17 × 2) | +14 | 1400 | ≥ 600 |
| wood | 40 | 8 bake + 8 smelt + 3 forge + 2 hearth = 21 | +19 | 1900 | ≥ 800 |
| ore | 20 | 16 | +4 | 400 | ≥ 150 |
| iron | 8 | 6 | +2 | 200 | ≥ 80 |
| tools | 3 | 1.8 | +1.2 | 120 | ≥ 50 |

Labour check against a ~660-minute working window (travel from the §2.3 layout):

| Worker | Minutes used | Load | At travel ×2 |
|---|---|---|---|
| farmer (each) | harvest 109 + sow 55 + tend 60 + haul 87 = 311 | 47 % | 60 % |
| baker | 400 baking + 104 barn trips = 504 | 76 % | 92 % |
| woodcutter | 200 chop/replant + 20 + 150 haul = 370 | 56 % | 79 % |
| miner | 300 mining + 112 haul = 412 | 62 % | 79 % |
| blacksmith | 500 at the forge + 52 barn trip = 552 | 84 % | 92 % |

The blacksmith and baker are the tight ones; if the soak shows them slipping, the first dial is the export quota, not the recipe.

**Surplus**: at the 16:30 stock-take the Scribe moves everything above the 3-day reserve (bread 102, grain 204, wood 63, ore 48, iron 18, tools 6) into `surplus` — "surplus crates" in the barn. That keeps workers busy every day and gives the soak a monotone number to assert on.

**No fake money, no fake goods**
- Coin is a closed loop: treasury 300 + 17 wallets × 8 + player 0 = **436 coin, constant forever**. Wages move treasury → wallet; bread sales and the head tax move wallet → treasury; job pay moves treasury → player; the player's purchases move player → treasury. Test asserts `treasury + Σ wallets + player.coin == 436` every sim-day.
- Every unit of a good is created only by a recipe that consumed its inputs. `audit` tracks produced / consumed / imported (player turn-ins) / banked per good; test asserts `bins + carried + surplus == initial + produced + imported − consumed` and that no bin is ever negative.

### 3.5a Chief's wants and taxes

- **Wants are derived from real sim state**, recomputed every sim-hour and shown on the Needs Board and in the Ledger. Each want is `{ who (role or villager), what, severity, since }`:

| Want | Raised when (real state) | Chief's response |
|---|---|---|
| "Woodcutters want new axes" / "Miners want pickaxes" / "Farmers want sickles" / "Builders want hammers" | a worker of that role has `hasTool == false` and no tools are in the barn | tools quota +1, smith puts forging ahead of smelting |
| "Guards asking for bread" (any role) | that role's `pantryBread == 0` or hunger ≥ 90 | bread quota +1 batch, innkeeper restocks first |
| "Baker needs grain / firewood", "Forge needs ore" | recipe input missing at the workplace and in the barn | quota for the missing input raised |
| "Wages owed to …" | `owedWages > 0` | tax rate raised next morning |
| "… wants the Bakery repaired" | home or workplace integrity < 100 % | build job priority raised |
| "Timber low for repairs" | open build jobs and wood below reserve | wood quota raised |

- **Head tax**: collected by the Scribe at the wage table. The Chief sets it each morning from the treasury level: treasury < 150 → 3 coin, 150–350 → 2 coin, > 350 → 1 coin. With a gross wage of 6 and 4 coin of bread, a villager's wallet is flat at tax 2, grows at tax 1 and shrinks at tax 3 — so the treasury self-corrects when the player draws pay out of it. A villager who cannot pay is not taxed that day.
- Any good on the wants list pays the player a **×1.5 bounty** (§3.11a), so the board tells the player what the village actually needs.

### 3.6 Daily routine

Day shift: 05:30 wake, breakfast at home from `pantryBread` → 06:00 walk to work → work to 17:30 → deposit carried goods → 18:30 supper at the Inn (Scribe pays the wage at his table, villager buys supper + tomorrow's pantry bread) → leisure at plaza/teahouse to 21:00 (M2 social hook) → home → sleep 22:00.

- Chief: 06:30 orders at the Hall → inspection walk (barn, Craft Row, gate, plaza) → Hall audiences → teahouse → Inn.
- Scribe: 07:00 stock-take at the barn → Hall desk (posts the Needs Board) → 16:30 second stock-take + surplus banking → 18:15 wage table at the Inn.
- Innkeeper: two cart runs to the barn for bread + hearth wood, serves 18:30–20:00.
- Guards: two on staggered day shifts (one patrols the loop plaza → south gate → Craft Row → east paifang → north arch → west gate, one holds the gate), one on night shift with a lantern.
- Planner per role is a short priority list, e.g. farmer: urgent hunger → schedule phase → carry full? haul → ripe plot? harvest → fallow? sow → untended? tend → rest in the field. Nodes are claimed so two workers never take the same plot/tree/vein; a claim dies with the task.

### 3.7 The village must never deadlock — explicit rules

| # | Risk | Rule |
|---|---|---|
| 1 | a body cannot reach its destination | travel **deadline** → `forceArrive` (§1.2) |
| 2 | Chief unavailable (stuck, KO, asleep) | yesterday's quotas stand; auto-issued at 07:30 |
| 3 | Scribe unavailable | wages accrue in `owedWages` and are paid at the next contact; stock-take runs from the ledger at 18:00 |
| 4 | Innkeeper unavailable / inn wrecked | self-service from the inn bin, else the barn |
| 5 | villager cannot afford bread | fed anyway, logged as relief; hunger is never blocked on coin |
| 6 | no tools / no wood for repairs | slower (×1.5 action time, repair at half rate), never zero |
| 7 | workplace integrity < 60 % | highest-priority repair job; its craftsman picks up a hammer and helps |
| 8 | resource node destroyed by the player | node becomes `ruined`/`stump`; the normal sow/replant path revives it; node cells are reserved, so a node can never be lost |
| 9 | repair job unreachable or slow | builder repairs from the closest reachable cell; job older than 3 sim-hours completes by `repairPrefab` directly |
| 10 | villager at 0 HP | knocked out 60 sim-min, then rests; nobody dies in M1 |
| 11 | starvation spiral | hunger ≥ 90 interrupts work; ≥ 110 only halves work speed |

### 3.8 Pathfinding (`src/npc/Pathfinder.ts`, pure)

- **Node** = feet cell `(x, y, z)`; standable ⇔ solid below, two non-solid cells above. NPC box is 0.6 wide, 1.8 tall, so one cell is enough clearance.
- **Moves**: 4 straight + 4 diagonal (diagonals only on the same level with both orthogonals standable — no corner cutting); **step up 1** (needs headroom at the source), step down 1 free, drop 2–3 allowed at extra cost; water cells ×4 cost so bridges win.
- **Doors**: doorways are open 3-wide gaps. Door cells from the manifest are waypoints that path smoothing may not skip, so villagers cross the threshold on the centre line. NPCs never hard-collide with each other or the player (soft separation only), so two villagers cannot jam a doorway.
- **Search**: A* with a binary heap and a generation-stamped open-address hash (≈1 MB, not world-sized arrays). Cap **12 000 expansions** (2× the longest measured route). On cap or exhaustion it returns a **partial path to the explored cell nearest the goal** plus `reachable: false`.
- **PathService**: FIFO request queue, **1.5 ms per frame** budget; headless tests call `solveSync`. Route cache per place pair, invalidated when any voxel changes in a chunk column the route crosses.

### 3.9 Bodies and the two anti-stuck rules (`src/npc/NpcBody.ts`)

Bodies move with the player's own `moveAndSlide` (gravity, sliding, 1-block auto step). They genuinely fall when the ground is blasted from under them, and can never end a step inside a solid.

**Rule A — broken path or workplace → Repair Request.**
1. A voxel change in a column on the current path, or a blocked next waypoint → replan from the current cell.
2. Replan `reachable: false` → walk the partial path, then report `pathBlocked{vid, place}`. The sim opens a priority-0 `RepairJob` on the damaged prefab(s) between the villager and the goal; the villager plays a waiting emote and retries every 5 s.
3. `DamageWatcher` independently turns any missing voxels on `structure`/`ground` prefabs into jobs (debounced 0.5 s), prioritised: path/workplace blocker → workplace → home → street → decoration.
4. Builders claim the nearest job, fetch wood, walk to a stand cell within **hammer reach 8** of the damage (roofs are fixed from the street, like the player) and swing: `prefabs.repairNear` with an `avoid` box covering every nearby body, then `depenetrate` any body that got enclosed — a villager in a filled crater simply rises with the fill.
5. If the builder cannot reach a stand cell, it repairs ground from the nearest reachable cell and advances. Missing voxels strictly decrease each swing; rule 9 above is the backstop.
6. If the player caused it and a villager **witnessed** it (within 40 voxels with line of sight, or within 12 regardless): shout emote + `witness` report → guards run to the spot. In Piece 2 they investigate and return; Piece 3 makes them fight.

**Rule B — physically stuck > 6 s → nudge.** A watchdog samples progress toward the current waypoint every 0.5 s:
- 1.5 s without progress → replan;
- 3 s → sidestep attempt;
- **6 s → `unstuck()`**: depenetrate upward if inside solid; breadth-first search (radius 6) for the nearest standable cell with a path to the goal and hop there in a 0.4 s arc with a qi puff; if none, hop to the place's arrival cell (ordered spots: work spot → door front → street fallback → nearest standable cell to the place centre, which always exists above bedrock).
- Off-screen (outside the frustum or > 90 voxels away) the hop is instant.
- Independently, the sim's travel deadline fires `forceArrive`.

So the Chief in a doorway is freed by the 6-second watchdog; if that somehow fails, by the travel deadline; and even while he is stuck the quotas auto-issue (rule 2). Three independent layers.

### 3.10 Villager avatars (`src/npc/VillagerAvatar.ts`)

- Same blocky look as `PlayerAvatar` / `TPoseFigure`: boxes only, no skeleton. Six meshes per villager (body+head+hat merged, two arms, two legs, held prop), limbs on shoulder/hip pivot groups.
- Procedural clips as functions of phase, blended by damping joint angles: walk, carry, hoe, sickle sweep, chop, pick swing, repair-hammer swing, knead, forge strike (sparks on the impact frame), eat, sleep (lying), wave, shout, hit-react, knocked-out. Guard thrust/cast and monster clips arrive in Piece 3.
- Impact frames emit `fx.burst` chips/sparks and a positional sound.
- Billboard name + role plate (reusing `NamePlate`) within ~25 voxels; small emote sprite (`!`, `?`, `Zz`, hammer, bread).

### 3.11 Village Ledger (`L`, `src/ui/Ledger.ts`)

Non-modal HTML panel on the right, styled from the Feel Tuner's classes; gameplay and pointer lock continue so it can stay open while flying. Refreshes 4× per second from `sim.snapshot()`.

```
┌ VILLAGE LEDGER ─ Day 7 · 14:32 · ×1  ( [ ] speed · N skip ) ─────────┐
│ STOCKPILE    stock  today(+/−)   reserve          surplus banked      │
│ Grain         212    +96 / −60   ████████░ 204        +241            │
│ Bread          98    +36 / −17   ███████░░ 102         +88            │
│ Wood · Ore · Iron · Tools · Shards …                                  │
│ Treasury 268 coin · wallets 168 · total 436 ✓                         │
├ VILLAGERS ───────────────────────────────────────────────────────────┤
│ Elder Bai Songhe  Chief   Inspecting Craft Row       hunger ██░  —    │
│ Auntie Mai Xiang  Baker   Baking batch 5/8 @ Bakery  hunger █░░  —    │
│ Tian Da           Farmer  Hauling 20 grain → Barn    hunger ██░ grain │
│ Mu Jiang          Builder Repairing Harvest Barn     hunger █░░ wood  │
├ REPAIR JOBS ─────────────────────────────────────────────────────────┤
│ Harvest Barn  312 missing  P1  Mu Jiang, Zhu Ping  00:14              │
├ NEEDS BOARD ─ "Wood below reserve" · "South road cratered" ───────────┤
└ ALARM calm ── CAVE (Piece 3) ─────────────────────────────────────────┘
```

### 3.11a Player step-in jobs (any village job, for real coins)

- **Taking a job**: walk up to the Chief, or to the **Needs Board** in front of the Town Hall (always available, even when the Chief is asleep), and press `E`. A small job board opens: `Farm Wheat`, `Chop Wood`, `Mine Iron`, `Repair Buildings`, `Patrol`, plus `Collect pay` and `Quit job`. `E` only interacts while an interaction prompt is on screen; everywhere else it is still the grapple.
- **Doing the work physically** (prompt shows progress; each press is one work swing with chips, sound and a swing pose):

| Job | In the world | Sim effect (same state the villagers use) |
|---|---|---|
| Farm Wheat | `E` at a ripe plot: 6 sickle swings; also `E` on a fallow plot to sow | plot → fallow, player carries 24 grain |
| Chop Wood | `E` at a mature pine/bamboo: 8 / 3 axe swings, tree comes down top-first | tree → stump, player carries 10 / 4 wood |
| Mine Iron | `E` at an ore vein: 2 pick swings per ore | vein ore −1, player carries ore |
| Repair Buildings | the existing Repair Hammer (`5` / `R`) on any damaged village prefab | build job `missing` drops; voxels credited to the player |
| Patrol | walk the glowing guard-route beacons in order | one loop credited |

- **Getting paid**: goods are turned in at the **Granary** (Harvest Barn) with `E` — they enter the barn bin and are audited as normal production. Repair and patrol credits are paid at the Chief or the Needs Board.

| Work | Pay | With a ×1.5 bounty |
|---|---|---|
| 4 grain | 1 coin (6 per plot) | 9 per plot |
| 2 wood | 1 coin (5 per pine) | 7 per pine |
| 1 ore | 1 coin | 1.5 |
| 30 voxels repaired | 1 coin | — |
| 1 patrol loop | 5 coin | — |

- **Honest coin**: pay is `treasury → player.coin`. If the treasury cannot cover it, the remainder is an IOU (`owedToPlayer`) settled at a later turn-in; coin is never minted. The player can spend coin at the Inn (`E` at the innkeeper: 2 coin for bread, restores health and Qi), which is `player.coin → treasury`. Carry cap 40 per good.
- Player state lives in `sim/player.ts` (`coin, job, carry, repairCredit, patrolLoops, owedToPlayer, earnedTotal`) so it serialises with the village.

### 3.11b Builder `repair | construct` hook

Build jobs carry `mode: 'repair' | 'construct'`. Both run the identical pipeline: claim → fetch timber → walk to a stand cell → hammer swings that call the prefab registry → job closes when `missing == 0`. A `construct` job is simply a prefab whose blueprint exists but whose voxels have not been placed yet (opened by a `blueprint` report instead of a `damage` report). Step 1 ships the field, the sim path and a headless test that a construct job is built to completion; Phase 2 Step 2 (founding and growth) supplies the blueprints.

`G` after this piece: restore all voxels, clear repair jobs, heal and re-place villagers, calm the alarm; the economy and day count keep running. `Shift+G` starts a brand-new village at day 1.

### 3.12 Piece 2 tests

`tests/villageSim.test.ts`
- unit: each recipe conserves goods; wages/sales/tax conserve coin; wants appear and clear with the state that causes them; tax rate follows the treasury; a `construct` build job completes through the repair pipeline; player jobs (harvest → turn-in → pay, IOU when the treasury is short, bounty ×1.5) keep `treasury + wallets + player.coin` constant; hunger and meals; schedule phases; node state machines; claims; repair-job lifecycle including the 3-hour backstop; Needs Board; crime heat transitions.
- determinism: same seed → identical state hash after 10 days; `serialize → deserialize` mid-run continues to the identical hash (hydrate/dehydrate proof).
- **100-day soak**, seeds 1–3 (144 000 ticks each, expected < 2 s):
  - no villager ever reaches starving (hunger < 110) after day 2; ≥ 99 % of meals eaten; bread stock never 0 after day 3;
  - banked surplus ≥ the §3.5 thresholds for grain, bread, wood, ore, iron, tools;
  - **steady, not front-loaded**: surplus banked in days 51–100 ≥ 0.8 × days 1–50, per good;
  - coin total constant; goods audit balanced; no negative bins;
  - liveness: every villager changes task every day; every production role completes ≥ 1 productive action per day on average; no repair job open > 1 day.
- stress soaks (must still self-feed, with halved surplus thresholds):
  - (a) all travel ×2;
  - (b) scripted vandal — each day one workplace to 40 % integrity, two `pathBlocked` reports, one villager KO, one ruined plot, one felled grove;
  - (c) Chief and Scribe never report arrival (every leg ends by deadline);
  - (d) a scripted player who works a different job every day and collects all pay.

`tests/pathfinder.test.ts`
- standable / step-up / step-down / drop / no-corner-cut / door waypoints / water prefers the bridge;
- expansion cap returns a partial path; route cache invalidates on a voxel change;
- **anti-stuck through blast craters** (headless `NpcBody` on the real region):
  - crater on the route → replans and arrives;
  - ring crater isolating the destination → `pathBlocked` emitted, builder converges, villager arrives before the deadline;
  - ground blasted from under a walking villager (4-deep pit) → out via the hop;
  - Chief entombed in the Town Hall doorway → free within 6 s + one hop, quotas still issued that morning;
  - seeded fuzz: 200 random rocket blasts across town, then every villager walks home → work → inn; all arrive or are force-arrived by deadline, and no body ever overlaps a solid after any step.

`tests/simPurity.test.ts` (§1.3). `npm run build` clean.

### 3.13 Playtest Stop #1 — what you will be able to do

Take a job from the Chief or the Needs Board, harvest wheat / fell a pine / mine ore / hammer a crater / walk the patrol, and get paid out of the village treasury. Fly over the village with the Ledger open and watch a full day: farmers sowing/harvesting gold wheat, the baker's oven glowing, the smith at the anvil, woodcutters felling and replanting, miners at the cliff, the supper rush and wage table at the Inn, the night guard's lantern. Rocket a building or the south road and watch the shout, the repair job appear in the Ledger and both builders run out with gold hammers. Trap someone on purpose and watch the nudge. **I stop here and wait.**

---

## 4. Piece 3 — Guards, monster cave, combat upgrade (**Playtest Stop #2**)

### 4.1 Guard reactions

`sim/crime.ts` holds a deterministic `heat` 0–100: witnessed vandalism (> 20 voxels off a building) +25, assault +60, knocking a villager out +100; −1 per sim-minute with no new crime.

| Heat | Level | Behaviour |
|---|---|---|
| < 25 | calm | patrol |
| 25–59 | warned | witness shouts, nearest guards run over, "Halt!" emote, 3 s grace; civilians stare |
| ≥ 60 | hostile | guards attack; nearby civilians flee indoors (their work pauses — destruction costs the village) |

`GuardBrain.ts` (real-time, outside the sim), HP 120:
- **Spear thrust** — reach 2.2, 0.45 s telegraph, 12 damage, blockable and parryable.
- **Qi bolt** — used when the player is > 5 away, on a roof, or flying: 0.6 s telegraph, speed 30, 8 damage, led with the existing `leadTarget`, parryable (gold parry reflects it), **crater radius 0** so guards never wreck their own town.
- **Leap** — qinggong arc to a standable cell within 14 voxels horizontally and +8 up, 4 s cooldown. Rooftops and a 3-block hover are not safe.
- De-escalation: heat decays once line of sight is broken for 20 s or the player leaves the village; at 0 HP the player respawns at the plaza with heat cleared; knocked-out guards recover at the post after 45 s; `G` resets everything. Masters' fireballs are `source: 'enemy'` — never a crime, but the dojo damage still creates repair jobs.

Villagers and guards register as `CombatTarget`s (new registry), so sword, rocket and skills hit them and knockback comes free from their physics bodies.

### 4.2 Monsters (`src/npc/monsters/`, population + respawn in `sim/cave.ts`)

| Monster | HP | Where | Behaviour |
|---|---|---|---|
| **Cave Slime** | 40 | grotto ×6 | ballistic hops every 0.9 s, contact 6 damage, squash-stretch jelly box; splits once into two 12-HP minis |
| **Goblin Raider** | 70 | camp ×3 melee + ×2 slingers on the ledge | melee: runs 6 voxels/s on the shared pathfinder, 0.4 s cleaver telegraph, 10 damage; slinger: holds 10–16 voxels, lobs parryable stones (`solveBallisticArc`); flees below 25 % HP |
| **Stone Guardian** (mini-boss) | 900 | Guardian's Hall | 4-voxel-tall golem with a crystal core, attacks below |

Stone Guardian attacks:
- **Slam (unblockable)** — red-gold ground ring telegraph 1.1 s, radius 6, 30 damage + knockback; shield does nothing, dodge by dash/jump/flight. Carves a shallow crater and shatters crystal pillars.
- **Crystal orbs (parryable)** — volley of 3 after a 0.8 s telegraph; a gold parry returns 80 damage each. Reflecting a whole volley exposes the core: 4 s stun, double damage.
- **Charge** when the player is far: breaks through walls, self-stuns 2 s on impact.
- Phase 2 at 50 % HP: double slam, 5-orb volleys.

Brains are small pure state machines (`step(dt, perception) → intent`) so `tests/cave.test.ts` can check telegraph timings and flags without a renderer. Monsters are leashed to the cave in M1 (raids on the village are a later milestone). Respawn: a cleared chamber refills after 2 sim-days, the boss after 4, only while the player is outside the cave.

### 4.2a Monster food raids

- While any cave chamber is populated, `sim/cave.ts` rolls a raid every 2–3 sim-days (seeded): a pack of 3–5 (goblins with one or two slimes) leaves the cave mouth at dusk or dawn and paths to the **Granary** or the **Bakery**, whichever holds more food.
- Each raider that reaches the bin steals up to 6 bread/grain (real stock, audited as `stolen`) and runs back to the cave; killing it on the way drops the food as a pickup that returns to the bin.
- A raid raises the alarm (`raid` level, separate from crime heat): guards sprint to intercept with spear, Qi bolts and leaps, civilians run indoors. Guards fight raiders in live 3D whether or not the player helps.
- Headless: a raid resolves by a deterministic guards-vs-pack roll, so off-screen villages lose a bounded amount of food. Soak test: the village still self-feeds with raids enabled, and stolen goods balance the audit.
- Monsters are otherwise leashed to the cave; a raid is the one exception.

### 4.2b Dojo Master

- **Master Shen** stands in the Dojo courtyard (the existing sparring masters stay as the ranged-attack toys).
- `E` → **Spar**: a duel inside the courtyard ring with a telegraphed, parryable three-strike staff combo, a palm push and a leap. Spar damage is non-lethal — at 0 HP either side kneels and the bout ends. Sparring is never a crime.
- **Teaching**: he teaches Skill #1 (`C` Qi Shockwave Slam) on the first visit. Skill #2 (`V` Crescent Sword Wave) unlocks at **martial level 3**; Skill #3 (`Q` Thunder Palm) at level 5 if it ships.
- **Martial level** is earned from martial XP: cave kills (slime 5, goblin 12, Guardian 150) and sparring (20 for a loss, 50 for a win, once per sim-day each). Levels at 40 / 120 / 250 / 450 XP. Stored in `sim/player.ts`.
- Untaught skills show as locked pips on the HUD. The Feel Tuner gets an **"Unlock all skills"** toggle for sandbox testing.

### 4.3 Drops and the Blacksmith

- Kills drop floating voxel pickups (magnet radius 3): slimes 0–1 shard; goblins 1 shard + 1–3 ore; the Guardian 12 shards + 1 Guardian Core. Loot tables use the sim's seeded RNG.
- `sim/player.ts`: `{ ore, shards, cores, swordTier, standing }`, shown as a small HUD strip.
- At the forge during the smith's working hours, a contextual prompt: **`T` temper sword** / **`Y` donate materials**.
  - Tier 1: 6 shards + 3 village iron → slash and wave damage ×1.25. Tier 2: 14 shards + 6 iron + 1 core → ×1.5. Tier 3: 30 shards + 10 iron + 2 cores → ×1.8, wider wave.
  - Iron comes out of the village bins — the village's surplus is what powers the player.
  - Donated ore/shards enter the bins as `imported` in the audit and raise `standing` (which speeds heat decay).

### 4.4 Skills (all five toys unchanged)

| Key | Skill | Qi | Cooldown | Effect |
|---|---|---|---|---|
| `C` | **Qi Shockwave Slam** | 30 | 6 s | leap-and-slam: radial shock r=6, 45 damage with falloff, strong outward knockback, small r=2 crater, ring + dust + camera shake. While flying: **meteor dive** — drop out of flight and slam on landing |
| `V` | **Crescent Sword Wave** | 20 | 2.5 s | large piercing crescent (reuses the 3rd-hit wave projectile + mesh, scaled up), speed 40, 35 damage to everything on the line, range 28, small crater at the end |
| `Q` | **Thunder Palm** | 15 | 4 s | 6-voxel cone burst, 15 damage, huge knockback, **no terrain damage** — the in-town crowd-pusher |

Each gets a cast pose on the avatar, a distinct sound, hit-stop on connect, and a HUD cooldown pip beside the hotbar. Skills are taught by the Dojo Master (§4.2b); the Feel Tuner toggle unlocks them all. `C` currently doubles as "descend while flying" alongside Ctrl; descend stays on Ctrl only.

### 4.5 Piece 3 tests, verification, visual audit

`tests/cave.test.ts`
- cave generation deterministic; chambers connected; spawn points standable with headroom (boss: 4 high);
- respawn timers and loot tables deterministic by seed; no respawn while the player is inside;
- boss state machine: slam flagged unblockable with a 1.1 s telegraph, orbs parryable, phase switch at 50 %, full-volley reflect → stun;
- clearing → drops → turn-in: village bins and audit update, sword tier applies its multiplier, coin total still 436.

Additions to `tests/villageSim.test.ts`: crime heat levels and decay; a 100-day soak with daily alarms (civilians fleeing) still self-feeds; a 100-day soak with food raids still self-feeds and the `stolen` audit balances; martial XP → level → skill unlock table.

**Final verification for the milestone**: all Vitest suites, `npm run build`, then `scripts/screenshots.cjs` extended with staged scenes — region overview (day + night), farmers in the wheat, baker and smith at work, builders hammer-repairing a crater, Ledger open, guards responding (bolt in flight + leap), cave mouth, grotto with slimes, raider camp, Guardian slam telegraph, each skill. A **Sonnet sub-agent** reviews every image against a written checklist (readable silhouettes, no floating or buried figures, no z-fighting, no missing textures, UI legible at 1280×720, cave neither black nor flat-lit); I fix what it flags and re-shoot before each playtest stop.

### 4.6 As built (Playtest Stop #2) — where Step 2 differs from the plan above

Everything in §4.1–§4.5 shipped. The differences, all deliberate:

| Topic | Plan | As built | Why |
|---|---|---|---|
| GOLD parry | tap RMB any time | **re-arm cooldown** `parryCooldown` 0.45 s after the shield drops (Feel Tuner); an early raise is a normal block | Playtest #1: mashing RMB gave free gold parries |
| Skill gates | Wave at martial level 3, Palm at 5 | Wave at **Combat Level 2** (40 XP), Palm at **Level 3** (120 XP) | owner's call for Step 2 |
| Crime heat | warned ≥ 25, −1 heat per sim-minute | warned ≥ **15**, −1 heat per **2** sim-minutes (`crimeCoolEvery`), frozen while a guard can see a wanted player | at 2 sim-minutes per real second a single blast was forgiven before a guard could turn round |
| Fly descend | `Ctrl` only | `Ctrl` or **`Z`** | `C` is the Slam; `Ctrl`+`W` closes the tab |
| Dojo spar | three-strike combo, palm push, leap; first to 0 HP kneels | Master Shen fights with the guard move-set (staff thrust, Qi bolt, leap); win by breaking his **poise** (220), lose after **4 touches**; HP lost is given back | one tested brain for every armed villager; sparring is practice for the guards |
| Raids | pack walks to the bin | every other goblin is a **runner** that ignores the guards and goes for the food; guards deal half damage to monsters (12 thrust / 7 bolt) and spread over the pack | with full damage the guards deleted every raid and nothing was ever stolen |
| Raid rewards | — | raid kills pay +6 XP each; a repelled raid pays +20 XP and Standing (+4 if the player fought) | makes "jump in to help" worth doing |
| Sandbox | Unlock-all toggle | plus a **Summon Raid Now** button in the Feel Tuner | a raid every 2–3 sim-days is a long wait for a playtest |
| Guardian slam | crater under the boss | two shallow bowls where the fists land, in front of it; the warning ring is painted on the floor the ring crosses, not at the boss's feet | a crater under itself dug the boss into a pit; on its dais the ring hung in the air |
| Name plates | depth-tested sprites | drawn over the world, faded out when the lens cannot see the owner's head | a pillar or crystal in front sliced names in half |
| Player facing | body turns to its velocity | only while steering; casting `C`/`V`/`Q` squares the body to the aim | a knock-back spun the player's back to whoever hit them |
| Master Shen | south-west corner by the racks | open tiles west of the centre orb | racks, a pillar and a low wall boxed in both the bout and the camera |

Verification: `tests/cave.test.ts` (brains, census, respawn, loot, XP, tempering, raids, cave geometry),
`tests/combat.test.ts` (parry gate, guard brain), `tests/villageSim.test.ts` (crime heat, and a 100-day soak with a
raid every 2–3 days plus an alarm every day: nobody starves, stolen food balances the audit, coin stays 436),
`tests/villageRuntime.test.ts` (hit a villager, live raid hand-off). Screenshots and the combat perf probe:
`scripts/combat-shots.cjs` → `docs/screenshots/combat/`.

### 4.7 Step 2.5 — what the owner's Playtest #2 notes changed

| Note from the playtest | Before | Now | Where |
|---|---|---|---|
| "Why does every third sword slash tear a wall down??" | the finisher's wave carved a 1.6 crater | LMB combo, `C`, `V`, `Q` carve **nothing**: sparks, dust, rings, and a fading cut of light where the blade met stone. Only the Qi Rocket and the Stone Guardian's slam and charge crater. Guard bolts and the practice masters' orbs are 0 as well | `CRATER` in `combatMath.ts`; `Slash.strikeWall`; `Projectile.splashRadius` |
| "The slam ability is underwhelming" | radius 6, 45 damage, a radius-2 crater under the caster | radius **7**, **60** damage, faster rise and dive, hit-stop and shake on every landing, radial knock-back with an upward pop (`slamKnock`), a bright ground wave out to the edge of the blast, glowing floor cracks that fade, floor intact | `Skills.ts` |
| "The guards jump up on a roof and then I move roofs and they just stay there" | a guard leapt only at a target **above** him | he leaps whenever there is **no walking route** (or only a long way round): level, down, up, chained every 2.2 s over 19 voxels, landing a spear's length short and never on a comrade. A sprint **blitz** closes 4.5–18 voxels on the flat. On foot he bolts only from beyond 12 voxels | `GuardBrain.ts`, `guardPursuit.ts` |
| "NPC combat pathfinding isn't great especially when the ground gets torn up" | a chaser re-aimed every 0.5 s, which reset the stuck watchdog: in a 2-deep pit he stood for ever | **Rule C** for combat bodies (`agile`): hop out of a pit or across a 1–2 voxel gap at once when the goal is unreachable, and hop a hole when the detour is long. The arc is checked for head room first | `NpcBody.ts` |
| "the cave feels WAY too small (especially with a boss)" | hall 17 × 14, vault 14 over a small centre, a chasm and bridge through the middle | hall **24 × 20** (2.0× floor) one storey up, vault 13–14, flat empty arena of radius 12, eight pillars at the rim, crevasse moved to the east wall; grotto 13 × 10, camp 14 × 11, tunnels 6–7 wide, a 7-wide ramp up to the hall | `CaveGenerator.ts` |
| "Bigger more open maps and more flat lands" | hills ran up to the walls | four flat meadows (`MEADOWS` in `Terrain.ts`): North 101 × 37, Pilgrim's Green 19 × 31, East 23 × 45 (the ridge foot pushed back 8), South 105 × 23 | `Terrain.ts`, `RegionGenerator.ts` |

Not done, on purpose: the Dojo ring and main courtyard are not widened (walls, cover and the masters' marks are
hard-coded; not a clean change), and there is no apron straight outside the West and South gates (the Woods and the
wheat plots are there).

Verification added: `tests/combat.test.ts` (guard on Roof A reaches Roof B inside 3 s; drop to the street; a three-roof
chain; the destruction table and a source scan of `Slash.ts` / `Skills.ts` for carve calls; slam knock-back),
`tests/pathfinder.test.ts` (pit escape, trench hops, a chaser across a rocket crater with no stall over 1.2 s, a
cratered strip a walking body cannot cross), `tests/worldgen.test.ts` and `tests/cave.test.ts` (hall footprint and
vault, arena fit for the boss, pillars, corridor widths, the walk from the camp to the boss, meadows flat and
reachable), `tests/prefabs.test.ts` (the 40-building catalog).

---

## 5. Build order (each line = one reviewable commit, tests green at every step)

**Piece 1**
1. `Builder` origin + `generateRegion` shell; legacy-equality test.
2. Block palette + foliage mesher branch.
3. Terrain + extended ground tiles + `PrefabInfo.kind`.
4. New buildings, lanes, gates; manifest.
5. `ResourceNodes` (plots, woods, veins) + `prefabs.release`.
6. `CaveGenerator` + cave darkness + crystal glow.
7. Perf items (diff restore, perf HUD, probe); screenshots + audit.

**Piece 2**
8. `sim` core: rng, clock, goods, places, villagers, tasks; purity test.
9. Nodes + planners + economy; unit tests.
10. Build jobs (`repair | construct`), wants + taxes, player jobs, crime state, serialize; soak + stress soaks green.
11. `Pathfinder` + `PathService` + tests.
12. `NpcBody`, watchdog, anti-stuck tests.
13. Avatars, outfits, animations.
14. `VillageDirector`, `NodeView`, `DamageWatcher`, clock-driven day/night.
15. Ledger, job board + interaction prompts; screenshots + audit → **STOP #1**.

**Piece 3**
16. Target registry, knockback, event attribution.
17. Guard brain + alarm UI.
18. Monsters, pickups, `sim/cave`, cave tests; food raids.
19. Skills C / V / Q; Dojo Master (spar + teaching), unlock toggle.
20. Blacksmith turn-in + gear tiers.
21. Full screenshot audit → **STOP #2**.

## 6. Main risks

| Risk | Mitigation |
|---|---|
| Economy arithmetic is wrong and the soak shows shortage | all rates in one `config.ts`; the soak is written before any 3D work (steps 8–10), so balance is settled headless |
| Live play diverges from the soak because real walking is slower | travel deadlines cap it at 2×; the ×2-travel stress soak proves that case |
| Villager draw calls on weak GPUs | 6 meshes per villager, distance-gated shadows; fall back to instancing per limb type if the probe shows > 600 calls |
| New Craft Row buildings clash with existing greenery/lanterns | generator already skips occupied cells; overlap test in `worldgen.test.ts` |
| Cave reads flat without real voxel light | camera-based ambient dimming + crystal lights first; baked sky-exposure in the mesher is the fallback |
| Scope of Piece 3 | cut line, in order: Thunder Palm → sword tier 3 → slime split → boss charge (raids and the Dojo Master are not on the cut line) |

## 7. Decisions (all 14 recommended picks **approved** by the owner)

1. **World storage** — dense `256×64×256` *(recommended)*, or a sparse chunk map now.
2. **Town position** — centred with +64/+64 offset *(recommended)*, or left in the corner and grown east/south only.
3. **Day length** — 12 real minutes, `[`/`]` for ×1/×2, `N` = skip to dawn/dusk *(recommended)*, or keep `N` as a cosmetic toggle with no clock.
4. **`G` semantics** — repair voxels + calm guards + heal, economy keeps running, `Shift+G` = new village *(recommended)*, or `G` resets the economy too.
5. **Villager death** — knock-out only in M1 *(recommended)*, or permanent death with replacements.
6. **Housing** — three small outskirts cottages *(recommended)*, or everyone lodges at the Inn/Teahouse (config-only change, saves ~1 day).
7. **Ore** — slowly regenerating veins *(recommended)*, or finite veins with miners digging real tunnels.
8. **Wheat** — non-solid voxel blocks you wade through *(recommended)*, or solid cube rows.
9. **Repairs cost wood** — yes, 1 per 60 voxels, never blocking *(recommended)*, or free.
10. **`C` key** — becomes the Slam, flying-descend stays on Ctrl only *(recommended)*, or put skills on `Z`/`X`.
    - *Playtest note (Step 1):* `Ctrl`+`W` is the browser's close-tab shortcut and a page cannot block it, so descend cannot live on `Ctrl` alone. Revisit before Piece 4: keep `C` for descend and move the Slam, or give descend another non-`Ctrl` key.
11. **Third skill** — include `Q` Thunder Palm *(recommended, first on the cut line)*, or ship two.
12. **Blacksmith interaction keys** — `T` temper / `Y` donate *(recommended)*.
13. **Existing building names** — keep "Jade Cloud Pavilion" as the Town Hall and "Crane Watchtower" as the barracks *(recommended, keeps tests and the look)*, or rename.
14. **Locked-interface changes in §1.4** — approved as written (additive only).
