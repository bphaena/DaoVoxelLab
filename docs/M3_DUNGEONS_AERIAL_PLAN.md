# Milestone 3: Two Flagship Dungeons & Aerial Combat — Engineering Plan

**Status: PLAN ONLY. Nothing here is built. Awaiting owner and reviewer sign-off.**
Branch `plan/m3-dungeons-aerial`, cut from `origin/m2-dojo-techniques` at `f8de9fa`. This branch
holds this one file. No `src/`, `tests/`, `scripts/`, `CLAUDE.md`, `README.md`, `docs/ROADMAP.md`
or `docs/BACKLOG.md` change is made here; every such change named below happens on the M3
implementation branch, in the commit the plan names.

Roadmap entry being planned (`docs/ROADMAP.md`): *"M3: Two dungeons with boss fights and
boss-learned scrolls, on a taller world (`sizeY` 64 → 128)."* Backlog section taken:
`docs/BACKLOG.md` lines 45–180 ("M3 — Two Flagship Dungeons & Aerial Combat"), every item.

**Depends on M2 finishing.** At `f8de9fa` M2 has Step 0, Gate A, Gate B and Gate C commits
C0–C6. **C7–C11 are not built** (Master Shen and the manuals, the Workbench panel,
`openArt` / `cancelArt` / Counter Clash, `PatternMemory` feints, README and as-built). M3 needs
C8 (the Workbench panel: it is where a boss scroll is read) and C9–C10 (intents and
`PatternMemory`: the dungeon brains reuse them). Gate 0 and Gate A of this plan touch none of
C7–C11's files and may be built in parallel; Gates C and D start after C11.

## Contents

0. [What was surveyed, and what was measured](#0-what-was-surveyed-and-what-was-measured)
1. [Decisions at a glance, and the owner's questions](#1-decisions-at-a-glance-and-the-owners-questions)
2. [Ground rules and invariant changes](#2-ground-rules-and-invariant-changes)
3. [Module boundaries](#3-module-boundaries)
4. [Gate 0 — the taller world and the vertical rendering fixes](#4-gate-0--the-taller-world-and-the-vertical-rendering-fixes)
5. [Gate A — the Hero Rig and snap-and-hold combat](#5-gate-a--the-hero-rig-and-snap-and-hold-combat)
6. [Gate B — aerial sword-riding combat, weight and body impacts](#6-gate-b--aerial-sword-riding-combat-weight-and-body-impacts)
7. [Gate C — the two flagship dungeons](#7-gate-c--the-two-flagship-dungeons)
8. [Gate D — hoards, fountains, scrolls, Legendaries and regeneration](#8-gate-d--hoards-fountains-scrolls-legendaries-and-regeneration)
9. [Changes to locked files](#9-changes-to-locked-files)
10. [Gate structure and commit sequence](#10-gate-structure-and-commit-sequence)
11. [Test plan](#11-test-plan)
12. [Lean screenshot budget](#12-lean-screenshot-budget)
13. [Risks](#13-risks)
14. [Out of scope](#14-out-of-scope)

---

## 0. What was surveyed, and what was measured

Everything below was read with `git show` / `git ls-tree` or measured in a throwaway worktree
that was never pushed. Nothing is quoted from memory of a brief.

### 0.1 The shelf packs (ten on the shelf and one already merged; each verified against `origin`, each one add-only commit)

| Pack branch @ sha | Adds | What it really exports | M3 verdict |
| --- | --- | --- | --- |
| `hero-rig-and-stylized-combat-pack` @ `92f4913` | `src/voxel/heroRig/` (8 files), 1 test | `HeroRig` (`entity: EntityRig`, `hinges`, `handR/L`, `wield`, `wear`, `dress`, `strike`, `advance`, `poseBody(BodyPose, Ground)`, `blade()`), `HERO_BONES` (3,412 triangles, budget 3,500), `STRIKES` (15, for `spear staff jian dao greatsword`), `BEAT {coil .35, hit .5, settle .84}`, `strikeClock`, `StrikeArc` | **Gate A** |
| `spire-dungeon-pack` @ `83843bb` | `src/voxel/spireDungeon/` (10 files), 1 test | `getSpire()`, `stampSpire`, `spireOrigin`, `registerSpire`, `sealCells`, `spireInWorld`; `SIZE 49`, `HEIGHT 80`, `GROUND 14`, `PITCH 13`, `SEAL 5` (11 × 11), `SEAL_Y`, six `SPIRE_STAGES`, `anchors`, `breachSeals[5]`, 4 doors, 33 props, `glowCounts` | **Gate C** |
| `spire-mobs-pack` @ `4fe4e68` | `src/voxel/spireMobs/` (11 files), 1 test | `SPIRE_MOBS` (4 `MobDef`, one per floor), `SpireMobRig.act / hitAt / struckBy`, clips with `tell` and `hitAt`, `hitboxes`, `strikes`, `weakPoints`; 5,500 triangles each | **Gate C** |
| `tree-dungeon` @ `f4eb204` | `src/voxel/treeDungeon/` (10 files), 1 test | `getTreeDungeon()` (a `PrefabBlueprint`), `TREE_DIMS 45 × 82 × 45`, `TREE_GLOW_BUDGET 96`, 4 zones, 14 spider spawns, 9 `lootChests` with `RIPENING_TIERS`, `caterpillarSpawn`, `cocoonAnchor`, 6 `waspSpawns`, `butterflyAirCenter`, 11 `grappleAnchors`, `climb[22]`, `treeProps`, `treeAnchor` | **Gate C** |
| `boss-pack` @ `6c7b2f7` | `src/voxel/bosses/` (14 files), 1 test | `BOSSES` (dragon 33,000 tris; caterpillar 21,000; cocoon 22,000, stages `intact cracked bursting`; butterfly 16,000; wasp 2,200; spider 6,000), `BossRig.hitBox / weakPoints / commit(stage)`, `applyPose`, `TREE_BOSS_FORMS` | **Gate C** |
| `aerial-mounts-pack` @ `0d42603` | `src/voxel/mounts/` (12 files), 1 test | `MOUNTS` (crane 8,000; qilin 8,000; cloud 2,500; three flying swords; `air_step_lotus` 2,500), `MOUNT_CLIPS hover cruise sprint rear`, `MountState.bank`, `MountRig.seat(rider: EntityRig)`, `poseRider`, `rider.stance astride / stand / surf` | **Gate B** |
| `legendary-weapons-pack` @ `4f84b5e` | `src/voxel/legendaryGear/` (11 files), 1 test | `LEGENDARY_WEAPONS` (six, one per `WeaponClass`), `legendaryOfClass`, each an ordinary `GearDef` | **Gate D** |
| `weapon-door-pack` @ `d2c0abb` | already merged in M1 | `LEGENDARIES`: `dragonfang_blade`, `monarch_wing_blades` (`src/voxel/gear/legendary.ts`); ids reserved in `src/sim/items.ts:25` | **Gate D** |
| `loot-and-arenas-pack` @ `2c88303` | `src/voxel/lootArenas/` (9 files), 1 test | 5 treasure props (`dragon_hoard_pile`, `overflowing_treasure_chest`, `ripening_spirit_crystal` with `budding / ripening / ripe`, `boss_scroll_case`, `bronze_incense_cauldron`), 5 shop props, 2 arenas (59 × 59, 57 × 57) | **props: Gate D. Arenas and shop props: M4** |
| `fast-boss-pack` @ `44912be` | `src/voxel/moreBosses/` (13 files), 1 test | ape, priest, warlord (18,000 tris each) | **M4** |
| `warlord-arena-pack` @ `cb544f6` | `src/voxel/warlordArena/` (9 files), 1 test | `WARLORD_ARENA` 55 × 55 | **M4** |

### 0.2 Measurements

| What | Result |
| --- | --- |
| Baseline suite at `f8de9fa` | **3,412 tests in 79 files, green** |
| Trial merge of all ten packs onto `f8de9fa`, in sequence | **0 conflicts each; `tsc --noEmit` exit 0; 4,473 tests in 89 files, green** |
| Same tree with `WORLD_SIZE.y = 128`, nothing else changed | **6 of 4,474 fail**, all of them a recorded size or a hash that contains it (§4.2) |
| World generation, 64 → 128 | 1,095 ms → 1,279 ms |
| Chunks | 4,608 → 9,216; dense 2,176 both; uniform 2,432 → 7,040 |
| Voxel memory | `residentBytes` 8,912,896 both; `pristineBytes` 929,024 both. **Open sky costs nothing.** |
| Voxels at y ≤ 63, 64 vs 128 | `hashBox` identical. **0 non-Air voxels at y ≥ 64.** Highest voxel y = 55 at (233, 28). |
| Spire glow voxels | **126** (vault 36, bastion 25, armory 18, archive 17, sky-guard 16, crown 14) |
| Spirit-Tree glow voxels | **74** (pack budget 96) |
| Both dungeons stamped in the 128 world | fits; Emerald core hash unchanged; dense chunks 2,176 → 2,280; `residentBytes` +425,984; glow voxels 758 → 958; highest voxel y = 96 |
| Block ids used by the two dungeons | all existing, each already has a `BLOCK_HARDNESS` tier. **No new block.** |

**Not measured, and said so where it matters:** `npm run build` on the merged tree (`tsc --noEmit`
was run; the Vite bundle was not); anything in a browser (no Playwright run, so no frame times,
draw calls or light re-bake times: §4.8 sets the budgets Gate 0 must measure against);
`PrefabRegistry` memory at 128 (§4.2); the Hero Rig's reach against M2's baked reach (§5.2).

### 0.3 Facts in the base code that shape the plan

- `src/sim/world/spec.ts:16`: `WORLD_SIZE = { x: 768, y: 64, z: 384 }`. `WorldGenerator.ts:145`
  throws when the world and the spec disagree.
- `src/voxel/RealmTerrain.ts`: the height clamp is a literal, `y > 59 ? 59 : y`.
- `src/voxel/Environment.ts`: `SHADOW_HALF 66`, `SHADOW_MAP 2048`, `SHADOW_DISTANCE 150`; the
  shadow focus is pinned with `f.y = 14`; clouds sit at `cy = 104 + rnd() * 44`.
- `src/voxel/FogCurtain.ts`: the curtain is `length( vFogPosition )`, a 3D distance in view space.
- `src/voxel/LanternLightField.ts`: `LIGHT_WINDOW = [320, 64, 320]`, `LIGHT_WINDOW_FADE = 16`,
  `FIELD_CELL = 2`; the shader fades at **both** faces of any axis where the window is smaller
  than the world. `LanternGlow.ts`: `WINDOW_REBAKE = 48`.
- `src/player/Collision.ts:22`: `FLIGHT_CEILING = 120`, a literal, already above today's world top.
- `src/combat/LockOn.ts`: `toggle()` refuses while `s.flying`; `shouldBreak` breaks on `s.flying`.
- `src/player/PlayerPhysics.ts`: firing the grapple calls `setFlying(state, false)`; the grapple
  speed cap is `34 × 1.3 = 44.2` u/s; flight is `flySpeed 22`, boosted `41.8`; Qi regenerates at
  14/s after a 0.8 s pause, the same on the ground and in the air.
- `src/combat/combatMath.ts`: `BLOCK_POWER` has no body entry and no dragon entry.
  `src/combat/impact.ts` has no mass and no body hardness.
- `src/sim/world/ledger.ts`: coin lives in `treasury | purse | escrow | stash`; the audit is
  `net + purses + escrow + stashes === 0`. A cleared camp gives its whole stash back
  (`threats.ts:136–166`). A contract pays the player through
  `worldTransfer(ESCROW, treasuryOf(at))` then `sims[at].transfer(TREASURY, PLAYER)`.
- `src/sim/cave.ts:282–295`: monster kills already roll `ore / shards / cores` into the player's
  pouch. Food a raid steals leaves the books through `audit.stolen`.
- `src/sim/world/techniques.ts:41`: `learnRune` refuses unless `RUNES[id].source === source.k`.
  `LearnSource` is `manual | master | scroll`; `RuneSource` also has `'boss'`. So a rune authored
  with `source: 'boss'` **cannot be learned through the reserved scroll hook as written** (§8.5).
- `src/sim/techniques/forms.ts:59–62`: `boss_1`, `boss_2`, `boss_3` are reserved, unnamed.
- `src/voxel/PrefabRegistry.ts`: `repairPrefab(prefabId, maxVoxels, avoid?)` and `rebuild(id)`
  exist and are three.js-free.

---

## 1. Decisions at a glance, and the owner's questions

### 1.1 Decisions this plan makes

| # | Decision | Where |
| --- | --- | --- |
| D1 | `sizeY` 64 → 128 lands alone, first, with **zero voxel change**: terrain stays clamped at 59 and a test holds every voxel at y ≤ 63 to today's hash and everything above to Air. | §4.1 |
| D2 | The sky is taller than the voxels. Flight ceiling becomes `world.sizeY + 40` = **168**; clouds move to **190–234**. A dogfight has y 85–168 to itself. | §4.4 |
| D3 | The fog curtain is measured in **XZ**. Atmospheric `FogExp2` stays 3D. | §4.5 |
| D4 | The light window becomes the **whole height** (`[320, 128, 320]`), with a hard edge in Y: no follow, no dark band. | §4.6 |
| D5 | The shadow focus follows the viewer's height; the depth range doubles; street-level texel size does not change. | §4.3 |
| D6 | Glow is budgeted per landmark: **Spire 126, Spirit-Tree 96**, read from the pack seams, on top of today's `TOWN 1024 / ROAD 18 / WILDS 46 / DOJO 48`. | §4.7 |
| D7 | The Hero Rig replaces the box figure behind the two existing seams (`PlayerRigSeam`, `PlayerWardrobeSeam`). No caller changes. | §5.1 |
| D8 | Every class is sculpted from the first Gate A commit: M2's `BodyPose` moves play on the Hero Rig through `poseBody`. The 15 pack strikes replace the light chains of five classes; `twin_daggers`, `unarmed`, Heavies, Dash arts and the kick are authored in the game on the pack's `StrikeSpec`. | §5.3 |
| D9 | Weapon Proficiency gets a data hook only (`ComboChain`, `ProficiencyState`): no XP for weapons, no UI, no line of text in M3. | §5.5 |
| D10 | Flight is a pure `FlightStyle` interface in `src/player/flight/`. The flying sword is the first style; the mounts, the cloud and the air-step plug in through one seam. | §6.1 |
| D11 | The grapple no longer dismounts a rider. Releasing it is the slingshot. | §6.4 |
| D12 | Body impacts use the collision substeps that already exist; one new `BLOCK_POWER.bodyImpact`; thresholds are stated in u/s and held by tests. | §6.6 |
| D13 | Dungeons are placed by one generator stage, in data (`WorldSpec.dungeons`), after the Mountain Dojo. Neither touches Emerald Hollow's region. | §7.1 |
| D14 | One seam per pack in `src/packs/`. A null seam means the realm generates without that dungeon and the sim's dungeon is inert. | §3 |
| D15 | `fast-boss-pack`, `warlord-arena-pack` and the two open-air arenas are **M4**. M3 takes only the five treasure props. | §7.6 |
| D16 | `bossHoards` are real ledger buckets (`{ k: 'hoard' }`) fed by a tithe on robberies. Food stolen by cave raids stays where it is (`audit.stolen`: it was eaten). | §8.1 |
| D17 | Ripened materials are `shards` and `cores` in the existing loot pouch. No new good. | §8.3 |
| D18 | A Legendary is a forge recipe whose extra input is a **boss essence**. The fountain forges it on the spot when the hoard holds the iron. | §8.4 |
| D19 | Regeneration is a day counter in `WorldState`. Voxels are reconciled to it; they never drive it. | §8.6 |
| D20 | Every gate is one to two hours, ends green, and is audited with **at most eight** pictures. | §10, §12 |

### 1.2 Questions for the owner

Each has a recommendation. Coding does not start on the gate it belongs to until it is answered.

| Q | Question | Recommendation | Alternative |
| --- | --- | --- | --- |
| Q1 | **Where does the Dragon Spire stand?** It needs ground at layer ≥ 15 (the Vault is 14 deep and bedrock is y 0). No free 49 × 49 plot outside the towns has natural ground that high except mesa tops. | **Axis (448, 52)**, in the valley under the Redstone rampart, on a graded stone plinth at ground layer 16. Prefab y 2–81, crown deck y 69. 87 voxels of sky above the deck. | Mesa top south of Redstone, axis (532, 302), ground 29: prefab y 15–94, a dramatic silhouette, but it stands on Redstone's ground tiles and leaves 74 of sky. |
| Q2 | **Where does the Spirit-Tree stand?** | **Plot corner (128, 298)**, South Downs, 60 voxels south of Field's End, rotated to face the road. Graded seat at y 10: boss floor y 71, top y 90. | In Jade Serpent Valley at (428–452, 92), the only naturally flat plot found; it crowds the Spire. |
| Q3 | **Light hits: on the press, or at the end of the snap?** Today `lightTiming` lands the hit at normalised time 0. A snap-and-hold strike shows contact at `BEAT.hit`. | **At the end of the snap**, with the coil skipped so the snap ends ≤ 0.09 s after the press. Cadence between presses does not change. | Keep damage on the press and let the picture trail it (cheaper, reads worse). |
| Q4 | **Light window memory.** Full height at cell 2 is 26.2 MB a field instead of 13.1 MB (up to three live). | **Full height, cell 2.** Quality is what it is today. | Cell 4 in Y only: 13.1 MB, softer light between storeys. Chosen automatically if Gate 0's bake budget fails. |
| Q5 | **Kinetic Slash number.** | **+2.5 % damage per u/s above 24 u/s, capped at × 2.5.** Boosted flight (41.8) gives × 1.45; a full slingshot (70) gives × 2.15. | Any other slope; it is one constant. |
| Q6 | **Body-impact thresholds.** | **Light walls break at ≥ 34 u/s, Medium at ≥ 60 u/s, Heavy never (it cracks and the body rebounds).** Boosted flight (41.8 today, 58 at the last rank) goes through paper and plaster, never stone: stone takes a slingshot or a dive. | Lower the Medium threshold to 44 so boosted flight breaches stone. Not recommended: towns would be wrecked by commuting. |
| Q7 | **Does flying into a wall hurt the flier?** | **Yes, above 34 u/s**: 1 HP per u/s above it, halved by a block that broke. | No self-damage (pure spectacle). |
| Q8 | **Which robbers feed which hoard?** Both robbing camps are nearer the Spire site. | **A tithe of 25 % of every robbery goes to whichever hoard holds less.** No lore needed, both dungeons pay. | Cultists feed the Spire, bandits feed the Tree. |
| Q9 | **Clearing Bounties.** | **Yes**: a `purge` contract on the existing contract machinery (treasury → escrow → player, refund on lapse), reward 40 (a `clear` pays 20). | Leave them out; hoards are fed by the tithe alone. |
| Q10 | **What does a Legendary consume?** | **One boss essence (one per kill, the product of a full regeneration cycle) + 10 iron + 30 shards + 2 cores.** Iron comes from the hoard when it has it. | Essence only (simpler, but the blade is then made of nothing the books can see). |
| Q11 | **Regeneration length.** | **Spire 5 days, Spirit-Tree 4 days**: structure day 1, monsters day 2, ripening days 3–4, boss last. | One length for both. |
| Q12 | **A hoard nobody clears.** Coin must not sink for ever. | **A hoard is capped at 60 coin (a treasury starts at 300; one robbery takes at most 24); after 10 days at the cap a sect expedition clears the dungeon on dice and the hoard goes back to the town treasuries.** | No cap and no expedition (breaks "nothing halts the economy" in a long headless run). |
| Q13 | **A boss fought without a flying sword.** | **The fight stays winnable**: both air bosses come down to perch on a timer, and launchers reach them. | Require flight (gate the crown behind it). |
| Q14 | **Mounts in M3.** | **Only the flying sword is playable. Its three pack sculpts follow the rider's rank (Jade Leaf, Thunder-Forged, Crimson Lotus). Cloud, crane, qilin and air-step are wired behind `FlightStyle`, tested, and reachable from the debug handle only, until a later plan says where a cultivator gets one.** | Ship the cloud too, unlocked at rank 2 (one more acquisition rule to document). |
| Q15 | **Legendary strength.** | **The class's top-tier numbers with +15 % damage.** No new mechanic. | A signature effect each (needs its own plan: "no undocumented mechanics"). |

---

## 2. Ground rules and invariant changes

Every invariant in `CLAUDE.md` stands. Four are strained; this is how each is kept.

1. **Destruction is power against hardness — the line changes.** `CLAUDE.md` says: *"Only
   launchers and the Stone Guardian breach Medium and above."* Gate B adds body impacts and
   Gate C adds the dragon's breach. In the commit that adds `BLOCK_POWER.bodyImpact` (B5) the line
   becomes:
   > Melee chips Light blocks and barely marks Medium ones; it never touches earth, Heavy or
   > Warded blocks. Medium and above are breached only by launchers, the Stone Guardian, the
   > Sky-Breaker Dragon, and a body that hits at speed (`BLOCK_POWER.bodyImpact`).

   README "Breaking things: power against hardness" is rewritten in the same commit. Until B5
   the invariant stands as written. New `BLOCK_POWER` entries, each with a test:
   `bodyImpact` (B5), `dragonBreach`, `dragonBreath`, `dragonDive`, `waspBomb` (C3, C5), and
   explicit no-damage entries `kineticSlash`, `wingGust`, `silkSpit` (`NO_BLOCK_POWER`).
2. **Closed-loop coin and goods.** Hoards are ledger buckets; the audit gains one term on each
   side (§8.1). Ripening and essences are bounded faucets of the pouch kind that already exists
   (`cave.ts` loot rolls), counted in `stats` and shown in the Ledger. `books balance ✓` is
   asserted in a 100-day soak with dungeons on.
3. **Nothing halts the economy.** Every dungeon phase is a date. A fountain nobody collects goes
   back to the hoard after one day. A bounty lapses and refunds. A full hoard is cleared by an
   expedition. A fight the player walks away from resets after `DUNGEON.leashMin`.
4. **No undocumented mechanics.** Flying Sword Proficiency, airborne Qi regeneration, the
   Kinetic Slash slope, `mass`, `bodyHardness`, the impact thresholds, the tithe, ripening and
   the regeneration days each get a README entry **and** a named constant in the same commit
   that first shows them on screen. Weapon Proficiency ships as data only and is named nowhere.
5. **Headless purity.** `src/sim/world/dungeons.ts` and `hoards.ts` import only `src/sim`.
   Flight physics, lock maths, impact maths and every boss brain are three.js-free and tested in
   Node. `tests/simPurity.test.ts` is extended to `src/player/flight/` and
   `src/npc/dungeons/brains/`.
6. **Scale.** 1 voxel = 1 unit; the Hero is 1.8 tall on a 1/16 lattice; every pack rig is 1/16.
7. **Glow budget.** Per landmark (§4.7). No pack block list adds a light in any palette (the
   pack tests already hold that; the seam test repeats it for the palette actually used).
8. **Venue-aware prose.** Every new line is said somewhere: a bounty notice on a town board
   names the town; the fountain's lines are said at the crown or in the canopy; an expedition is
   reported as road news. Each new `FactVerb` gets a `VERBS` entry and works in six voices.
9. **Branches.** M3 is built on its own feature branch from `m2-dojo-techniques`. The ten packs
   are **merged only on the owner's word**, one per gate, in the commit that first needs them
   (§10). Nothing is pushed to `main` until the owner says so.

---

## 3. Module boundaries

```
src/sim/world/
  dungeons.ts        pure   DungeonState, phases, stepDungeons(day), clear, expedition
  hoards.ts          pure   hoard buckets, tithe, bounty hooks, fountain booking
  ledger.ts          pure   + { k: 'hoard' } in CoinBucket / GoodsBucket, audit terms
  spec.ts            pure   WORLD_SIZE.y = 128; DUNGEON_SITES (data)
  proficiency.ts     pure   ProficiencyState (flying sword XP; weapon slots reserved)
src/sim/items.ts     pure   Legendary item keys, LEGENDARY_RECIPES
src/sim/techniques/  pure   two boss runes, boss_1 / boss_2 forms

src/packs/                  the ONLY importers of pack folders; each has stub…Pack() for tests
  heroRigPack.ts            three
  aerialMountsPack.ts       three
  spireDungeonPack.ts       pure (blueprint, anchors, seals, glowBudget 126)
  spireMobsPack.ts          three (rigs) + pure (defs)
  treeDungeonPack.ts        pure (glowBudget 96)
  bossPack.ts               three (rigs) + pure (defs)
  legendaryGearPack.ts      three
  lootPropsPack.ts          pure (the five treasure props only)

src/player/
  HeroAvatar.ts             three   implements PlayerRigSeam + PlayerWardrobeSeam on HeroRig
  flight/                   pure    FlightStyle, handling, sword / cloud / mount / airStep styles,
                                    proficiency curves, slingshot, airborne Qi
  bodyImpact.ts             pure    impact from MoveResult + pre-move velocity
src/combat/
  AerialLockOn.ts           three   thin driver; maths in lockMath.ts (pure)
  KineticSlash.ts           three   driver; sweep volume and damage in combatMath.ts (pure)
  heroForms/                pure    StrikeSpecs for twin_daggers, unarmed, Heavies, Dash arts, kick
  combos.ts                 pure    ComboChain, comboFor(cls, proficiency)
src/npc/dungeons/
  brains/                   pure    sentinel, hound, wraith, lancer, spider, wurm, cocoon, wasp,
                                    dragon (two stages), butterfly; seeded RNG, PatternMemory
  DungeonRuntime.ts         three   spawns by anchor, bodies, registers CombatTargets
  Breach.ts                 three   the five-seal set piece
  LootFountain.ts           three   the visible payout (views of sim bookings)
src/voxel/
  DungeonSites.ts           pure    grade a seat, stamp, register, doors, props, trail
src/bridge/
  DungeonBridge.ts          pure    sim phase ↔ PrefabRegistry / PropField / DoorField
```

Seam shape (the `schoolDojoPack.ts` pattern, unchanged): an interface, a `REAL` object, a
`usable()` try/catch, `xPack(): XPack | null`, `stubXPack(pack | null | undefined)`, and
`tests/packs.test.ts` drives the real pack and the null stub.

Note for M4: `bosses/` and `moreBosses/` both export `BOSSES`, `getBoss`, `BossRig`, `buildBoss`
and `applyPose`, and their `BossDef`s differ (`stages` against `looks`). They must keep separate
seams and are never star-imported into one module.

---

## 4. Gate 0 — the taller world and the vertical rendering fixes

Gate 0 is one number and the six things that number breaks in the renderer. It stamps nothing,
moves nothing and adds no mechanic. It ends with the realm looking exactly as it does today from
the street, and correct from y 120.

### 4.1 The size change

- `src/sim/world/spec.ts`: `WORLD_SIZE = { x: 768, y: 128, z: 384 }`.
- `src/voxel/RealmTerrain.ts`: the literal `59` becomes `export const TERRAIN_MAX_Y = 59`. Its
  value does not change. Terrain does not grow in M3: taller mountains are a different world and
  a different plan.
- 16³ chunks: `chunksY` 4 → 8. The 4,608 new chunks are uniform Air and hold no array
  (measured: `residentBytes` and `pristineBytes` are byte-for-byte the same).

**The zero-regression test (`tests/tallWorld.test.ts`, new, written before the number changes):**

1. `hashBox(world, 0, 0, 0, 767, 63, 383)` equals a constant recorded at G0.0 from the branch
   base (measured on the survey tree: `3623680040`; it is recorded again, not copied, because
   M2 C7–C11 land first).
2. Every voxel at y ≥ 64 is Air.
3. `world.stats()` after generation: dense chunk count and `residentBytes` equal the values
   recorded at y = 64.
4. Prefab, prop and door counts equal the values recorded at y = 64.

The three standalone goldens in `tests/worldGolden.test.ts` construct `new VoxelWorld(256, 64,
256)` with a literal 64 and do not move. The realm's Emerald-core comparison in the same file
(`hashBox(w, 0, 0, 0, 236, 63, 240)`) was measured unchanged.

### 4.2 Every place that reads the height

| Site | Today | At 128 | Action in Gate 0 |
| --- | --- | --- | --- |
| `WorldGenerator.ts:118`, `RegionGenerator.ts:577` | ground-tile prefabs own `y 1 … sizeY − 1` | each tile's box doubles; owner-table cost **not measured** | measure `PrefabRegistry` memory before and after; if it grows, tiles own up to a new `TILE_TOP = 63` (what they own today). Structures above a tile register their own prefab, as every structure already does. |
| `MountainDojo.ts:221, 295, 329, 340` | grades, cuts and clears up to `sizeY − 1`; throws when a roof is within 8 of `sizeY − 4` | loops are longer over Air; the throw can no longer fire | none; test 1 proves the dojo did not move |
| `CaveGenerator.ts:160, 266` | scans to `sizeY` | same voxels (test 1) | none |
| `VoxelSave.ts:155` fingerprint | `size: [768, 64, 384]` | **every existing save is refused**: "the file was saved in a world of another size" | intended; README "Saving and loading" says so in G0.1 |
| `SaveGame.ts:110` | player y must be under 64 | under 128 | message text follows the number; the test's regex is updated |
| `VoxelSave.ts:257`, `index.ts:127, 347` | whole-world `restoreBox` on load and reset | box is twice as tall, chunk walk visits uniform chunks | none (reset only, not per frame) |
| `ChunkRenderer.ts:375, 399, 462` | 4 chunk visits a column | 8; four are uniform Air and emit nothing | measured by `stream-check` (§4.8) |
| `cracks/pick.ts:132` | walks `chunksY` buckets | 8 | none; buckets are empty above 64 until Gate C |
| `LanternGlow.ts:180–190`, `LanternLightField.ts:126` | window Y = `min(sizeY, 64)` | **the dark band** | §4.6 |
| `Collision.ts:22` | `FLIGHT_CEILING = 120` literal | 8 under the new top | §4.4 |
| `Collision.ts:106–131`, `PlayerPhysics.ts:960` | unstuck: "straight up until free", last resort `sizeY + 1` | a body stuck under the Spire could be lifted to y 129 | Gate B replaces this with `nearestStandable` first (§6.7); Gate 0 leaves it |
| `VillageRuntime.ts:905` | column scan `2 … sizeY − 3` | twice as long | start from `TERRAIN_MAX_Y + 8` when the column has no structure prefab above it; else unchanged |
| `guardPursuit.ts:78` | scans down from `min(sizeY − 2, top)` | already bounded by `top` | none |
| `blast.ts:53`, `Durability.ts:253`, `PrefabRegistry.ts:120`, `Pathfinder.ts:72, 284`, `place.ts:161` | clamps | correct at any height | none |
| `main.ts:33` | camera far 600 | clouds move up (§4.4) | far stays 600; the highest cloud is 234 and the ceiling 168 |

`src/voxel/CLAUDE.md` already says *"No world size literals"*; the literals found are the three
above (`59`, `120`, the light window's `64`).

**The six tests that fail on the number alone** (measured), each re-recorded in G0.1:

| Test | Why |
| --- | --- |
| `tests/chunkQuads.test.ts` | records `size: [768, 64, 384]` |
| `tests/forge.test.ts` (seeds 1, 7, 42) | the 100-day headless baseline hashes a state that contains `WorldState.size` |
| `tests/saveGame.test.ts` | regex `/outside the world \(y = 64.*under 64\)/` |
| `tests/worldSim.test.ts` | `size` equals `{ x: 768, y: 64, z: 384 }` |

The three `forge` hashes are re-recorded **with proof that only `size` moved**: the test gains a
second hash of the same state with `size` removed, recorded before the change and required
unchanged after it.

### 4.3 Shadows: a focus that follows the viewer

Today (`Environment.updateShadowFrustum`): one 2048² orthographic map, half-width 66, near 1,
far 300, light 150 from a focus whose height is pinned at `f.y = 14`. With the sun at elevation
θ, a point `h` above the focus sits `h · cos θ` off the map's centre. For a 25° sun: h = 55
(the crown deck above a y-14 focus) uses 50 of the 66 available, and h = 68 (the Butterfly's air
centre) uses 62. The map's margin on the up-sun side is then 16 and 4 voxels: the far half of
the deck, and anything flying over it, is outside the map and neither casts nor receives.

New pure function `shadowFrustum(viewerY)` in `src/voxel/shadowFrustum.ts` (tested in Node):

```ts
const RISE = Math.max(0, viewerY - 24);
focusY = 14 + 0.5 * RISE;                       // 14 at the street, 66 at y 128
half   = STEPS[min(4, floor(RISE / 21))];       // 66, 79, 92, 105, 118
far    = 300 + 1.2 * RISE;                      // 300 … 425
```

- **Below y 24 the result is exactly today's** (`focusY 14`, `half 66`, `far 300`): a test pins
  it, and town and road pictures cannot change.
- `half` moves in five steps with 3 voxels of hysteresis, because texel snapping
  (`2 · half / 2048`) only works on a fixed grid. The grid changes four times between the
  street and the ceiling; each change is one frame of shimmer, not a crawl.
- Texel size goes from 0.064 to 0.115 units at the top step. The ground is then ≥ 80 away.
  `shadow.bias` and `normalBias` scale by `half / 66`.
- `ChunkCulling`'s caster test (a column casts when its swept box reaches something in view)
  needs no change: it sweeps real boxes. Column boxes must use the column's real top, not
  `sizeY`; G0.2 asserts it.

### 4.4 The ceiling and the clouds

- `FLIGHT_CEILING` (literal 120) becomes `flightCeiling(world) = world.sizeY + 40` = **168**.
  Flying above the voxel grid already works (`Collision.ts:127`: "y ≥ sizeY is always air").
- Clouds: `cy = 104 + rnd() * 44` becomes `CLOUD_BASE + rnd() * 44` with
  `CLOUD_BASE = flightCeiling + 22` = **190**, so 190–234. Nothing flies into a cloud, and no
  cloud hangs in a fight.
- To keep the sky looking the same from the street, cluster scale and `CLOUD_SPAN` grow by the
  ratio of heights above the street, (212 − 14) / (126 − 14) ≈ 1.75: `CLOUD_SPAN` 880 → 1,540.
  Clouds ignore fog (`fog: false`) and the camera's far plane (600) still holds the nearest
  ring; clusters beyond it were never drawn and are not now.

Resulting airspace, with the recommended sites (Q1, Q2):

| Layer | y |
| --- | --- |
| Valley floor | 7–16 |
| Terrain maximum | 59 |
| Spire crown deck / roof top | 69 / 81 |
| Spirit-Tree boss floor / canopy top | 71 / 90 |
| Voxel top | 127 |
| **Open dogfight air above the Spire** | **85–168** (83 voxels; the dragon's wingspan is 10) |
| Flight ceiling | 168 |
| Clouds | 190–234 |

### 4.5 Fog curtain: distance on the ground, not through the air

`FogCurtain.ts` hides the mesh edge with `length( vFogPosition )`: the 3D distance in view
space. Columns stream by **XZ** distance (`VIEW_RADIUS 14` columns; curtain 160 → 208). The two
agree at street level and part company with height: from y 168 the ground straight below is 160
away and starts to fade, and at 100 up the curtain closes at 125 on the ground although meshes
exist out to 208.

Change (vertex chunk): one more varying, the world-space offset from the camera, from data the
chunk already has:

```glsl
vFogPlanar = ( mvPosition.xyz * mat3( viewMatrix ) ).xz;   // v * M == transpose(M) * v
```

and in the fragment chunk the curtain reads `length( vFogPlanar )` in place of
`length( vFogPosition )`. The exponential atmosphere (`FogExp2`) keeps the 3D distance: height
haze is right. `LanternGlow`'s halo shader reads the same `fogCurtain` uniform and gets the same
varying. `tests/fogCurtain.test.ts` (new, pure): the GLSL patch still applies to three's chunk
text (the existing guard), and a CPU mirror of the curtain function returns the same value for a
point at any height over the same ground point.

The curtain now matches the streamer's shape exactly, so nothing unloaded can show from any
height. Looking down from the ceiling shows the whole loaded disc: the same columns and draw
calls as today, none new.

### 4.6 Lantern light: the whole height, and why the band appears

Root cause, in the code as written. `LanternGlow.ts:180` takes `min(world.sizeY, LIGHT_WINDOW[1])`
with `LIGHT_WINDOW[1] = 64`. At 64 the window **is** the world in Y, so `follows` is false for Y
and the edge uniform is `1e6` (no fade). At 128 the window is smaller than the world, so:

1. Y starts following the focus, re-baking only when the focus moves `WINDOW_REBAKE = 48`;
2. the shader's edge term `min(p, 1 − p) * uLightVolEdge` fades **both** Y faces over
   `LIGHT_WINDOW_FADE = 16`: lantern light is dimmed from y 0 to 16 — street level — and again
   from 48 to 64;
3. nothing above y 64 is lit until the player has climbed 48.

That is the night band at y 48–72, plus a dim street nobody asked for.

Fix: the window's Y is the world's height. `LIGHT_WINDOW` becomes `[320, world.sizeY, 320]`
(the Y entry is read from the world, so it cannot fall behind again). Y never follows, the Y
edge is hard, and every lantern in a 320 × 320 column of world is baked from bedrock to sky.

Cost: a field is `160 × 32 × 160` texels today (13.1 MB); it becomes `160 × 64 × 160`
(26.2 MB), and up to three are live during a re-bake. The bake's work is per lantern
(`LIGHT_RADIUS 10`), not per texel, so an empty upper half costs a clear, not a bake. G0.4
measures the re-bake with `stream-check`; if a step exceeds its 12 ms limit the fallback is
`FIELD_CELL_Y = 4` (13.1 MB, Q4), a one-line change the shader already supports through
`uLightVolInv`.

`tests/lanternWindow.test.ts` (new, pure): for a world of any height the window's Y equals
`sizeY` and the Y edge is `1e6`; a lantern at y 90 lights a cell at y 94 with the player's focus
at y 10.

### 4.7 Glow budgets per landmark

`tests/worldgen.test.ts` already sorts every glow voxel into a zone and requires `stray` to be
empty. Gate 0 adds the two zones and their caps; Gate C fills them.

| Zone | Cap | Measured | Source of the cap |
| --- | --- | --- | --- |
| Towns | 1,024 | — | unchanged |
| Road | 18 | — | unchanged |
| Wilds | 46 | — | unchanged |
| Mountain Dojo | 48 | — | `schoolDojoPack().glowBudget` |
| **Sky-Breaker Dragon Spire** | **126** | **126** | `spireDungeonPack().glowBudget`, and per stage `36 / 25 / 18 / 17 / 16 / 14` |
| **Giant Hollow Spirit-Tree** | **96** | **74** | `treeDungeonPack().glowBudget` |

The Spire has **no headroom**: the cap is the pack's count, per stage. That is deliberate (a
palette swap or a repair cannot add a light), and it means any prop the game adds inside the
Spire must be unlit. Ripening crystals and hoard piles are `PropField` props with emissive
material, not glow voxels: they take no halo and no pooled light.

Realm total 758 → 958 glow voxels. `MAX_HALOS = 1024` holds the whole realm at once, and a view
never holds it. Entity glow (mob eyes, boss cores, mount trails) is emissive only: no
`PointLight`, no halo. One exception, stated here so it is not invented later: the dragon's
breath borrows **one** light from the existing `LIGHT_POOL` of 10 while it burns.

### 4.8 Streaming and mesh budgets

- Limits do not move: `STREAM_BUDGET_MS = 3`, `stream-check`'s `--max-step 12`,
  `--max-stream 9`, `--max-backlog 60`, no leak, culling changes no pixel.
- `scripts/stream-check.cjs` gains two legs (script change, G0.5): a climb from the street to the
  ceiling and a lap at y 150. A lap at altitude sees the whole loaded disc, which is the worst
  case for draw calls.
- `docs/perf/` gets the before/after table: generation ms, mesh ms for the first 40 columns,
  draw calls and triangles from the street and from y 150, light re-bake ms.
- Gate C adds at most 32 columns with tall meshes. The rule for them is set here: **a column's
  triangle count is capped at 2 × the heaviest column in Emerald Hollow today** (recorded in
  G0.5). If the Spire's core columns exceed it, the Vault (y 2–15) is meshed as its own
  sub-column so that the underground never draws from the crown.

### 4.9 Gate 0 commits

| # | Commit | Green means |
| --- | --- | --- |
| G0.0 | record the y ≤ 63 hash, stats and counts; add `tests/tallWorld.test.ts` (passes at 64) | suite green at 64 |
| G0.1 | `WORLD_SIZE.y = 128`, `TERRAIN_MAX_Y`, re-record the six tests with the size-free proof, README save note | `tallWorld` green at 128 |
| G0.2 | `shadowFrustum.ts` + `Environment` uses it; column boxes use real tops | identical below y 24 |
| G0.3 | `flightCeiling`, clouds to 190–234 | — |
| G0.4 | fog curtain in XZ; light window full height | `fogCurtain`, `lanternWindow` tests |
| G0.5 | `stream-check` altitude legs, `docs/perf` table, column triangle cap recorded, glow zones (empty) in `worldgen.test` | budgets hold |

Shots (6): street at noon before/after (must match); South Gate sky before/after; from y 150
looking down, day; the same at night (no band).

---

## 5. Gate A — the Hero Rig and snap-and-hold combat

### 5.1 One figure behind the two seams that already exist

`src/types.ts` already declares `PlayerRigSeam` (hinges, grips, `play / hold / playing`,
`update(AvatarFrame)`) and `PlayerWardrobeSeam` (`dress`, `carry`). `PlayerAvatar.ts` (932 lines
of boxes) implements both. Gate A adds `src/player/HeroAvatar.ts`, which implements the same
two seams on the pack's `HeroRig`, and `src/packs/heroRigPack.ts`, the only importer of
`src/voxel/heroRig/`. No caller of either seam changes.

- `heroRigPack()` non-null → `HeroAvatar`. Null (pack absent or throwing) → `PlayerAvatar`, as
  today. `PlayerAvatar.ts` is frozen: it gets no M3 feature. Whether to delete it is the owner's
  call at as-built; the plan keeps it so that the seam has a real fallback.
- The pack's rig takes M2's `BodyPose` directly (`HeroRig.poseBody(pose, ground, shiver)`,
  `applyPose`). That is what makes the swap cheap: every move M2 authored (`lightMove`,
  `heavyMove`, `dashMove`, `kickMove`, for all seven combat classes) plays on the sculpted
  figure on the first day, before one new strike is authored.

**Parity list. Each row is a test or a picture before Gate A closes.**

| Feature | Box figure today | On the Hero Rig | Work |
| --- | --- | --- | --- |
| Locomotion (idle, walk, run, jump, fall, land, wall-run, dash, grapple swing) | hinge angles computed inside `PlayerAvatar.update` | `poseBody` | **A1.1 extracts that maths into a pure `locomotionPose(frame): BodyPose`** (`src/player/locomotionPose.ts`, Node-tested). Both figures consume it, so the box figure's motion is the regression oracle. Feet use the pack's `solveLeg` and `standGround`. |
| Flying surf stance | hand-posed | `poseBody` now; `poseRider(mount, hero.entity)` in Gate B | A1 keeps today's stance |
| Wardrobe: every look in `PlayerWardrobe.ts` | `dress` swaps box materials | `HeroRig.wear(id)` / `dress` | test: every wardrobe id dresses, and the dressed figure stays ≤ 3,500 triangles |
| Held items, slots 0–4 (weapon, grapple bracer, talisman, launcher, hammer) | parented to `gripR` / `gripL` | `gripR` / `gripL` are `HeroRig.handR` / `handL` with the same local grip frame | test: a held item's world position matches the box figure's within 0.03 in the T-pose |
| Weapon sculpt | `HeldItems` builds `GearRig` | `HeroRig.wield(GearDef)` | same `GearDef`s; Legendaries (Gate D) come for free |
| Launcher aim, supporting hand | arm follows pitch; off hand on the socket | additive arm pitch over `poseBody`; `offHand: 'grip'` | picture |
| Lock-on facing | root yaw | root yaw | none |
| Hit-stop | the driver stops calling `update` with time | `HeroRig.advance(0)` holds the pose | `IMPACT.hitStop[weight] × hitStopScale` stays the **only** authority. A pack strike's own `stop` field is not read by the game (it would double the freeze). |
| Blade trails | `TipTrail` from grip + reach | `HeroRig.blade(hand, 'base')` and `blade(hand, 'tip')`, plus the pack's `StrikeArc` on finishers | trail test: the tip point is continuous across a chain |
| Dash ghosts | `snapshot()` clones boxes | three frozen copies of the rig's bone matrices drawn with the rig's own geometry and one flat material | ≤ 3 ghosts, ≤ 10,236 triangles, no new geometry |
| Cloth | none | `HeroCloth` on `CLOTH_CHAINS` | visual only; steps on the render clock, never read by combat |
| Shadow, outline, damage flash | per box | per bone mesh | picture |

Budget: the figure is 3,412 triangles (pack cap 3,500) against a few hundred today. One hero,
three ghosts and a Legendary (≤ 1,500) stay under 16,000 triangles. Villagers, masters and the
Stone Guardian keep their present figures: giving them sculpts is not M3 (§14).

### 5.2 Timing: how a 0.44–1.1 s strike fits a 0.16–0.57 s light

The pack's strikes are authored on a normalised clock with three beats,
`BEAT = { coil: 0.35, hit: 0.5, settle: 0.84 }`: coil, **snap** (coil → hit), **hold**
(hit → settle), recover. The live game's light is `lightTiming(cadence)`: duration
`0.92 × cadence` (jian 0.26 s, dao 0.33, spear 0.37, staff 0.29, greatsword 0.57, daggers 0.16,
unarmed 0.18) with the hit resolved at normalised time 0, on the press.

`src/combat/heroTiming.ts` (pure) maps one onto the other. For a light of duration `D`:

| Game time | Strike clock | What shows |
| --- | --- | --- |
| 0 → `SNAP` where `SNAP = min(0.09, 0.3 · D)` | `coil → hit` | the snap: the whole arc, in ≤ 0.09 s |
| `SNAP` → `D` | `hit → settle`; over the last 30 % the pose eases to the **next** step's coil (`startPose`) | the hold |
| after `D`, no next press | `settle → 1`, cut by any input | recovery |

- The coil `[0, coil]` is never waited for: a chain's next coil is reached during the previous
  hold, and the first strike from idle blends idle → coil inside the input's own frame.
- **Cadence does not change.** Test: for every class and step, `D` equals
  `lightTiming(cadence).duration`, and ten seconds of held attack lands the same number of hits
  as today.
- **Q3:** with the recommendation, `lightTiming` returns `hits: [SNAP / D]`, so damage lands
  when the blade arrives (≤ 0.09 s after the press). M2 C0's blade-true reach test is run
  against the Hero Rig's `bladeAt(strike, BEAT.hit)`: for every strike, the blade tip is inside
  its hit volume at the hit beat. If the Hero's reach differs from M2's baked reach by more than
  0.1 for a class, the reach table is re-baked from `bladeAt` and the range tests are
  re-recorded in the same commit.
- Heavy already is snap-and-hold (held coil, release, `HEAVY_WINDUP 0.12`): its clock maps
  `anticipate → coil`, release → snap. Dash arts and the kick map the same way.

### 5.3 What the pack has, what the game needs

| Class | Live light chain | Pack strikes | Gate A |
| --- | --- | --- | --- |
| `jian` | 3 | 3 | pack |
| `dao` | 3 | 3 | pack |
| `spear` | 3 | 3 | pack |
| `greatsword` | 2 | 3 | pack 1–2; the third is kept for the 3-hit slot (§5.5) |
| `staff` | 4 | 3 | pack 1–3 + **one authored** |
| `twin_daggers` | 5 | **none** (`HERO_CLASSES` has five classes) | **five authored** |
| `unarmed` | 4 | **none** | **four authored** |
| Heavy × 7, Dash art × 7, kick | M2 moves | none | M2 moves, retimed through `heroTiming` |

Two steps, so that nothing is ever missing:

1. **A2.1 — one clock for everything.** Every M2 `Move` (all classes, all kinds) plays on the
   Hero Rig through `heroTiming`. The figure is sculpted and every attack snaps and holds, for
   all seven classes, with no new pose.
2. **A2.2 — sculpted strikes where they exist, authored where they do not.** The 14 pack strikes
   that map to live steps replace those steps. `src/combat/heroForms/` adds ten `StrikeSpec`s in
   the pack's own format: `twin_daggers` × 5, `unarmed` × 4, `staff` fourth. They are linted by
   the pack's `STRIKE_ISSUES` rules (the same test the pack runs on its own 15), so a game-side
   strike cannot drift from the pack's style. Heavies, Dash arts and the kick stay on retimed M2
   moves in M3.

### 5.4 Gate A, in two sittings

| Gate | Commits | Shots (≤ 8) |
| --- | --- | --- |
| **A1 — the figure** | A1.0 merge `hero-rig-and-stylized-combat-pack` (owner's word), `heroRigPack.ts`, stub, `tests/packs.test.ts` · A1.1 `locomotionPose` extracted, box figure unchanged (oracle test) · A1.2 `HeroAvatar` on the seams: locomotion, wardrobe, held items, ghosts, cloth | idle, front and back on one sheet; run; wall-run; four wardrobe looks on one sheet; launcher aim; flying surf stance; dash ghosts; night |
| **A2 — the strikes** | A2.0 `heroTiming` + Q3 · A2.1 every M2 move on the one clock · A2.2 pack strikes + ten authored · A2.3 `combos.ts` hook (§5.5), README "Weapons" timing note | one contact frame per class (7); one Heavy |

### 5.5 The hook for Weapon Proficiency trees (data only)

```ts
// src/combat/combos.ts — pure
export interface ComboChain {
  id: string;
  cls: CombatClass;
  steps: readonly string[];        // strike ids, in order
  finisher: string | null;         // a Heavy-weight strike that ends the chain
}
export const DEFAULT_CHAINS: Record<CombatClass, ComboChain>;   // exactly today's chains
export function comboFor(cls: CombatClass, prof: ProficiencyState): ComboChain;

// src/sim/world/proficiency.ts — pure
export interface WeaponProficiency { xp: number; slot3: string | null; slot5: string | null }
export interface ProficiencyState {
  flyingSword: number;                                            // XP; used in Gate B
  weapons: Partial<Record<WeaponClass, WeaponProficiency>>;       // reserved; always {} in M3
}
```

`Melee.ts` asks `comboFor(cls, prof).steps[step]` where it asks `lightMove(cls, step)` today.
In M3 `comboFor` returns `DEFAULT_CHAINS[cls]` for every input, and a test says so. `slot3` and
`slot5` are where a later milestone plugs a swappable 3-hit or 5-hit chain with a Heavy
finisher; the validator that milestone will need ships now (`steps.length ∈ {3, 5}` for a slot
chain, `finisher` is a Heavy). No weapon XP is earned, no panel shows it, and no line of text
names it.

---

## 6. Gate B — aerial sword-riding combat, weight and body impacts

### 6.1 `FlightStyle`: flight as data plus one pure step

Today flight is a branch of `PlayerPhysics.ts`: speed 22, boost × 1.9, a yaw rate, no inertia,
no bank in the physics (the camera rolls; the body does not slide). Gate B moves it to
`src/player/flight/` (three.js-free, in the purity test).

```ts
export type FlightStyleId = 'flying_sword' | 'spirit_cloud' | 'spirit_crane' | 'jade_qilin' | 'air_step';

export interface FlightHandling {
  cruise: number;       // u/s
  boost: number;        // u/s while boosting
  accel: number;        // u/s²
  brake: number;        // u/s²
  grip: number;         // 1/s: how fast sideways speed dies. Low = drift, high = rails
  turn: number;         // rad/s at cruise
  turnAtBoost: number;  // rad/s at boost speed: less steering at speed
  bankMax: number;      // rad
  climb: number;        // u/s
  wobble: number;       // rad: a seeded sway on heading at low skill
  boostQi: number;      // Qi/s while boosting
  airQi: number;        // Qi/s regained while riding and not boosting
}

export interface FlightStyle {
  id: FlightStyleId;
  rider: 'surf' | 'stand' | 'astride';       // the pack's RiderFit.stance
  mount: string | null;                      // aerial-mounts-pack id for the view
  handling(rank: number): FlightHandling;
  melee: 'kinetic' | 'none';                 // what LMB does in the saddle
  grappleKeepsFlight: boolean;
  hp: number | null;                         // a beast can be brought down; a sword cannot
  downedCooldown: number;                    // seconds before a downed mount answers again
}

export function stepFlight(body: FlightBody, input: FlightInput, h: FlightHandling, dt: number): void;
```

`stepFlight`, one fixed step (`LOGIC_STEP = 1/90`):

1. Heading turns toward the camera yaw at `lerp(turn, turnAtBoost, speed / boost)`.
2. Velocity is split along and across the heading. Along: accelerate to the throttle's target
   at `accel`, or shed at `brake`. Across: `lateral *= exp(−grip · dt)`. **Low `grip` is the
   skateboard** (the board keeps sliding where it was going while the nose comes round);
   **high `grip` with a low `turnAtBoost` is the F1 car** (no slide, but a wide line at speed).
3. Bank is `clamp(−yawRate · speed · BANK_K, ±bankMax)`, eased; it feeds `MountState.bank`, the
   rider's lean and the camera roll `CameraRig` already applies.
4. **Carve exit.** Holding ≥ 70 % bank for ≥ 0.4 s and then straightening gives + 10 % speed for
   0.8 s. This is the only "trick" in M3; it is a constant (`CARVE`) with a README line.
5. Speed above `boost` (from a slingshot or a dive) is not clamped; it bleeds at
   `SLING_DECAY = 6` u/s².
6. Vertical: `climb` up and down on Space / Ctrl; a dive (nose below −35° with boost) adds
   gravity's share, up to `TERMINAL_FALL_SPEED = 70`.

Collision stays the existing swept `moveBody` (substeps ≤ 0.4 voxel, up to 96 a step; 70 u/s is
0.78 voxel a step, two substeps).

`MountState.clip` follows from speed: `hover` < 4, `cruise`, `sprint` while boosting, `rear` on
a hard brake.

### 6.2 Flying Sword Proficiency: from newborn deer to sword immortal

`ProficiencyState.flyingSword` is XP in `WorldState.player` (saved; `cleanProficiency(raw)` in
the loader). XP: 1 per second flown above 10 u/s, 5 per Kinetic Slash that lands, 20 per wall
breached. Pure: `flightRank(xp)`.

| Rank | XP | cruise | boost | accel | grip | turn | wobble | `airQi` | `boostQi` | Sculpt |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | 0 | 16 | 28 | 14 | 1.6 | 2.6 | 0.10 | 6 | 22 | `flying_sword_jade_leaf` |
| 1 | 120 | 19 | 35 | 22 | 2.6 | 3.4 | 0.05 | 10 | 20 | jade leaf |
| **2** | 400 | **22** | **41.8** | 30 | 4.0 | **4.5** | 0.02 | **14** | **18** | `flying_sword_thunder_forged` |
| 3 | 1,000 | 25 | 50 | 42 | 6.0 | 5.5 | 0 | 16 | 15 | thunder-forged |
| 4 | 2,200 | 28 | 58 | 60 | 9.0 | 6.5 | 0 | 18 | 12 | `flying_sword_crimson_lotus` |

- **Rank 2 is today's sword** (bold: `flySpeed 22`, boost 41.8, `flyTurnRate 4.5`, 18 Qi/s,
  14 Qi/s regained). A new cultivator flies worse than today for about seven minutes of
  airtime; a master flies well past it. The owner should know that is what "baby deer" costs.
- `wobble` is a sway from a seeded phase, not `Math.random`: the same flight replays the same.
- Rank names are the owner's to give. The plan uses numbers; the README gets whatever names the
  owner picks, in the commit that shows a rank on screen.
- **Passive airborne Qi.** Today Qi comes back at 14/s anywhere after a 0.8 s pause, and a
  boost resets the pause. In the saddle the rate becomes the style's `airQi` and the pause
  after a boost stays. Nothing changes on foot.

### 6.3 `AerialLockOn`: a lock that survives the sky

Today `LockOn.toggle()` returns false while `s.flying`, and `shouldBreak` breaks any lock the
moment the flag is set. Ground rules are `LOCK = { range 32, cone 35°, breakRange 40,
lostSight 1.5 s }`.

`lockMath.ts` (pure) gains a second rule set and the driver picks by `state.flying`; mounting or
dismounting **swaps the rules and keeps the target**:

```ts
export const AERIAL_LOCK = { range: 96, cone: rad(55), breakRange: 140, breakAfter: 2.0, pull: 0.35 };
```

- **Breaks only on:** the target dying or despawning, the player's toggle, or the target staying
  beyond `breakRange` for `breakAfter` seconds. **Never on losing sight** (a dragon behind a
  tower is still your dragon; the bracket dims and holds its last seen point) and never on the
  `flying` flag.
- **Soft, not hard.** A ground lock turns the camera to the target. In the air the rider is
  steering a fast body: the camera is only pulled 35 % of the way, an edge arrow shows an
  off-screen target, and steering stays free.
- **Lead pip.** Pure `leadPoint(from, targetPos, targetVel, shotSpeed)`: where to aim the
  launcher. Drawn only with the launcher out.
- **Weak points.** A locked boss offers its **open** `BossRig.weakPoints()` as sub-targets; the
  wheel cycles them (the README already says the wheel moves a lock-on).
- Tests (`tests/aerialLock.test.ts`): no break across mount / dismount; no break through 10 s
  without sight; break at 140 after 2 s, not before; `leadPoint` against a closed form.

### 6.4 Grapple slingshot

Today firing the grapple calls `setFlying(state, false)` (it dismounts), pulls at
`GRAPPLE_ACCEL 120` to a cap of `34 × 1.3 = 44.2` u/s, at range 48.

- With `style.grappleKeepsFlight`, firing from the saddle **keeps the rider mounted**. The pull
  is the same 120 u/s² along the rope, with the cap raised to `SLING_CAP = 70` while mounted
  (on foot the cap stays 44.2: M1's feel and tests do not move).
- **Release is the slingshot**: letting go, or passing within 3 of the anchor, keeps the
  velocity. `stepFlight` bleeds it at 6 u/s², so a 70 u/s sling from a 41.8 boost lasts about
  4.7 s. That window is where Kinetic Slashes and breaches live.
- Anchors: any solid voxel in range, as today, and the Spirit-Tree's 11 `grappleAnchors`, which
  get a marker prop. Hooking a boss's body is out of scope.

### 6.5 Kinetic Sword Slash

Every attack path in `Melee.ts` is guarded by `!state.flying`. Gate B adds `KineticSlash.ts`,
which `Melee` delegates to in the saddle when `style.melee === 'kinetic'`.

- LMB: a riding cut. Its hit volume is the **swept** blade over the step (a capsule from the
  blade's last position to this one, M2's `hitVolume` shapes), so a pass at 70 u/s cannot skip
  a target between steps.
- Damage = the held class's light damage × `kineticMult(speed)`:

  ```ts
  export const KINETIC = { from: 24, perSpeed: 0.025, cap: 2.5 };
  kineticMult(v) = min(cap, 1 + perSpeed * max(0, v - from));
  ```

  | Speed | × | |
  | --- | --- | --- |
  | ≤ 24 | 1.00 | cruise at any rank below 3 |
  | 41.8 | 1.45 | today's boost |
  | 58 | 1.85 | rank 4 boost |
  | 70 | 2.15 | full slingshot or dive |

- One hit per target per 0.4 s. At ≥ 34 u/s the cut cleaves every target in the volume.
- Hit-stop freezes the pass and gives the speed back (half the ground value in the air).
- **No block damage.** `kineticSlash` is in `NO_BLOCK_POWER`. Walls are the body's business
  (§6.6), and a test says a slash at any speed chips nothing.
- Three rider strikes are authored in `heroForms/` (cut left, cut right, downward thrust); the
  rider's legs stay on `poseRider`.

### 6.6 Weight, body durability and `BLOCK_POWER.bodyImpact`

Two new numbers on every body (`src/combat/impact.ts`):

| | What it is | Where it acts |
| --- | --- | --- |
| `mass` | weight; the cultivator is **70** | impact power scales by `mass / 70`; knockback taken scales by `70 / mass` |
| `bodyHardness` | what a body survives and what it can break; the cultivator is **40** | a body **breaks** only tiers whose `armor` is below its hardness; it also divides self-damage (`40 / bodyHardness`) |

Every foe that exists today gets `mass 70`, so no M1 or M2 knockback changes (a test holds the
table). Dungeon foes get real weight (§7.4): a Terracotta Sentinel at 400 barely slides.

```ts
export const BODY_IMPACT = {
  safe: 26,          // u/s along the surface normal: under this a body just stops, as today
  perSpeed: 3.77,    // block power per u/s above `safe`, for mass 70
  soilScale: 0.3,    // soil swallows a body (vegetation does not)
  carry: 0.55,       // speed kept after breaking a layer
  rebound: 0.35,     // speed thrown back by a block that held
  hurtFrom: 34, hurtPerSpeed: 1, brokeThrough: 0.5,
};
bodyImpactPower(mass, v) = perSpeed * (mass / 70) * max(0, v - safe);
BLOCK_POWER.bodyImpact = { kind: 'blast', power: bodyImpactPower(70, 70) /* 165.9 */, radius: 1.2 };
```

What that does against the tiers in `hardness.ts` (blast: `max(power − armor, 0)` against hp):

| Tier (hp / armor) | Examples | Breaks at | At the 70 u/s maximum |
| --- | --- | --- | --- |
| vegetation (`earth` 20 / 0) | leaves, crops | **31.3 u/s** | parts |
| soil (`earth` 20 / 0, × 0.3) | grass, dirt, sand | **43.7 u/s** | a crater |
| `light` 30 / 0 | plaster, plank, paper screen, thatch | **34 u/s** | two layers (70 → 38.5 → 21) |
| `medium` 120 / 8 | stone, cave stone, trunk, roof slate, vermilion | **60 u/s** | one layer, then 38.5 u/s: the next one holds |
| `heavy` 600 / 40 | fortress stone, iron block | **never** (armor 40 is not below hardness 40) | takes 126 a hit, floored at its last crack stage; the body rebounds |
| `warded` 900 / 80 | warded wall | never | takes 86, floored; rebound |

The thresholds are asserted as numbers (`tests/bodyImpact.test.ts`), so a retune of
`perSpeed` that moves one fails loudly.

**The step, in order** (pure `src/player/bodyImpact.ts`; the driver calls it after `moveBody`):

1. Keep the velocity `v0` the step started with. If `MoveResult` reports a wall, ceiling or
   ground newly hit and `v0 · n ≥ safe`, that is an impact of speed `v0 · n`.
2. Damage the cells the body's face overlaps, one layer deep, with `bodyImpactPower`, through
   the same durability path a blast uses (cracks, break at zero, debris, a shattered door).
   A tier at or above `bodyHardness` is floored at its last crack stage.
3. **All of them broke:** velocity becomes `v0 × carry` and the rest of the step's time is moved
   again through the same swept `moveBody`. The body passes through in the frame it hit, in
   substeps, so it can neither tunnel nor stop inside a block.
4. **Any held:** normal velocity becomes `−v0·n × rebound`, tangential × 0.8; the flier takes
   `(v − 34) × 1 × 40 / bodyHardness` damage, halved if something broke (Q7); camera kick, 0.06 s
   hit-stop, rank XP for a breach.
5. **Downward slam.** The same rule with `n` up: a dive at ≥ 43.7 u/s craters soil; the crater's
   radius grows from 1.2 to 2.5 with the excess power. The existing `BLOCK_POWER.slam` (melee,
   14) is unchanged and stacks with nothing.
6. Everything broken belongs to a prefab or a ground tile, so the hammer repairs it
   (`PrefabRegistry.repairNear`). A test breaches a town wall, a dojo screen, a hillside and a
   Spire wall and repairs each to its pristine hash.

### 6.7 Never stuck

After any step that ended in an impact, and on every dismount:

1. If the body overlaps solid: `depenetrate` (exists).
2. Still overlapping: `nearestStandable(world, x, y, z, 4)` (exists in `Pathfinder.ts`; the
   player does not use it today).
3. Still nothing: the last free position from a 0.5 s ring of positions.
4. Last resort, unchanged: straight up until free.

`tests/bodyImpact.test.ts` fires the body at 10,000 seeded walls (every tier, thickness 1–4,
speed 0–70, every axis and diagonal) and asserts: never overlapping solid at the end of a step,
never past a block that did not break, never NaN, energy never rising.

### 6.8 Mounts through one seam

`src/packs/aerialMountsPack.ts` exposes `buildMount(id)`, `poseRider`, the seven `MountDef`s and
their glow budgets. `poseRider` takes an `EntityRig`: the Hero's `entity`. **That is why Gate A
precedes Gate B.** With the hero seam null, the box figure keeps today's surf stance on today's
`FlyingSwordVisual`.

- The sword sculpt replaces `FlyingSwordVisual`'s blade; its summon, dismiss, under-glow, ribbon
  trail and speed streaks stay.
- `spirit_cloud`, `spirit_crane`, `jade_qilin`, `air_step` each have a `FlightStyle` row and a
  handling test (a crane banks wide and cannot slash; air-step has no mount and a stride
  cadence). They are reachable only from the debug handle (Q14).
- A beast has `hp`. Downed, it throws the rider (dismount + §6.7) and does not answer for
  `downedCooldown` seconds. Tested headless; not reachable by a player in M3.

### 6.9 Keys

| Key | Today | Gate B |
| --- | --- | --- |
| `F` | mount / dismount the flying sword | unchanged |
| `Shift` | boost | unchanged |
| `Space` / `Ctrl` (`C`) | climb / descend | unchanged; nose below −35° with boost is a dive |
| `E` | grapple (dismounts) | grapple; **keeps the rider mounted**; release slingshots |
| LMB in the saddle | nothing | Kinetic Slash |
| RMB in the saddle | launcher, as today | unchanged, plus the lead pip under a lock |
| lock-on key | refused in flight | aerial lock |
| `H` (free) | — | cycle flight style, when more than one is available (debug only in M3) |

### 6.10 Gate B, in five sittings

| Gate | Commits | Shots (≤ 8) |
| --- | --- | --- |
| **B1 — the flight model** | `flight/` types, `stepFlight`, sword style at rank 2 numbers, `PlayerPhysics` delegates; camera FOV 78 → 92 with speed | level flight; full bank; carve exit streak; dive |
| **B2 — mounts and proficiency** | merge `aerial-mounts-pack` (owner's word), seam, rider on the sword sculpts, `ProficiencyState`, ranks, `airQi`, README | three sword sculpts; rank 0 wobble; cloud and crane from the debug handle (2) |
| **B3 — aerial lock and the Kinetic Slash** | `AERIAL_LOCK`, soft camera, edge arrow, lead pip, `KineticSlash`, rider strikes | lock bracket; off-screen arrow; lead pip; slash contact; cleave |
| **B4 — slingshot** | mounted grapple, `SLING_CAP`, decay, tree-anchor marker prop | rope taut; release at speed |
| **B5 — body impacts** | `mass`, `bodyHardness`, `BODY_IMPACT`, `BLOCK_POWER.bodyImpact`, the step, anti-stuck, **`CLAUDE.md` invariant line and README section rewritten** | through a paper screen; through a stone wall; rebound off fortress stone with cracks; soil crater; the same wall hammered back |

---

## 7. Gate C — the two flagship dungeons

### 7.1 Where they stand (768 × 128 × 384; no edit to Emerald Hollow)

The site survey ran over the generated realm: every 49 × 49 and 45 × 45 plot outside the town
regions, 8 clear of any structure prefab, road or water.

- Lowlands are y 7–16; the Emerald ridge (x 176–270) reaches 55; Redstone's mesas (x ≥ 480) are
  25–38; the river is x ≈ 366–415.
- **No** 49 × 49 plot has natural ground at 14–20 with a range ≤ 9. The Spire's Vault is 14
  deep (`GROUND = 14`), so `spireOrigin` needs ground at layer ≥ 15 and `stampSpire` throws
  "below bedrock" otherwise.
- The only naturally flat 45 × 45 plots (range ≤ 5) are in the valley at (428–452, 92).

| | Recommended site | Plot ground today | Seat | Prefab box | Key heights |
| --- | --- | --- | --- | --- | --- |
| **Sky-Breaker Dragon Spire** | axis **(448, 52)**, Jade Serpent Valley, under the Redstone rampart | 7–15, mostly 7–10 | ground layer 16, on a **mound** | (424, 2, 28) – (472, 81, 76) | entrance (448, 17, 76) faces the road; floors at feet y 17 / 30 / 43 / 56; seals at y 16 / 29 / 42 / 55 / 68; Vault boss spot (448, 3, 52); crown y 69 |
| **Giant Hollow Spirit-Tree** | corner **(128, 298)**, the downs south of Field's End | 6–16, mostly 8–10 | ground layer 10 | (128, 10, 298) – (172, 90, 342) | boss floor y 71; cocoon (150, 71, 320); Butterfly's air centre (150, 82, 320); top y 90 |

Both were trial-stamped in a 128-tall realm: `placementProblem` null, no structure prefab, road
or water under either, **Emerald core hash unchanged**, glow 758 → 958. (The trial stamped the
tree on the plot's highest ground, top y 96; the plan grades a seat at 10 instead.)

**The Spire's mound.** The blueprint carries its own Vault (y 2–15, 9,260 cave-stone voxels).
On a valley floor at 7–10 that rock would stand in the open as a drum. The site stage therefore
raises the ground to layer 15 at the footprint's edge and steps it down to the valley over a
collar of 8 and a rubble apron of 4 (`MountainDojo.ts`'s `gradeColumn` / batter, reused, not
copied), with a 5-wide stair on the entrance side. The Vault stays buried. On the alternative
site (Q1, mesa top) no mound is needed; the seat is cut.

**Generator stage.** `src/voxel/DungeonSites.ts`, called from `generateWorld` after
`buildMountainDojo` and before `buildWildSites`, driven by data:

```ts
// src/sim/world/spec.ts
export interface DungeonSiteSpec {
  id: 'dragon_spire' | 'spirit_tree';
  name: string;
  at: { x: number; z: number };      // axis (Spire) or min corner (Tree)
  groundY: number;
  rotation: 0 | 1 | 2 | 3;
  trail: { head: string; bends: readonly { x: number; z: number }[] };   // a Trade Road waypoint
}
export const DUNGEON_SITES: readonly DungeonSiteSpec[];
```

Per site: grade the seat → stamp (`stampSpire` / `stampBlueprint`) → register **one** uniquely
named repairable prefab (`registerSpire` includes the five seals) → place the pack's doors in
the `DoorField` and props in the `PropField` → cut a trail to its road waypoint (Spire:
Milestone Wood (448, 198), bending west of Boar Thicket; Tree: Field's End (128, 238)) → return
its rectangle, which joins the wild sites' `avoid` list and `plantWilds`' `keepClear`.

**Zero-regression outside the sites.** `tests/tallWorld.test.ts` changes from "the realm equals
the Gate 0 hash" to two statements: with `dungeons: []` the realm equals the Gate 0 hash; with
the dungeons, every voxel outside the two site rectangles and their trails equals it. If
`plantWilds` draws from a sequential RNG (so that clearing a plot shifts every later tree) the
stage moves after planting and clears its own plot; the test decides.

**Walkable, by test.** From each entrance the pathfinder reaches: every Spire floor spawn, the
Vault boss spot and the crown; every tree spider spawn, the caterpillar's floor and the cocoon.
If a pack's blueprint has no walkable way to one of its own anchors, that is reported to the
owner as a pack defect; the seam does not patch geometry.

**Saves break a second time** at C1 (the fingerprint's pristine hash and prefab count change).
Gate 0 and C1 are the only two breaks in M3.

### 7.2 The sim owns the census; geometry gates nothing

`src/sim/world/dungeons.ts` (pure; the `cave.ts` and `trailPacks.ts` precedents):

```ts
export interface DungeonState {
  id: DungeonId;
  stages: { alive: number; clearedDay: number | null }[];   // Spire: 4 floors. Tree: cavern, trunk, boughs
  boss: { form: string; stage: number; hp: number; warded: boolean; alive: boolean };
  breached: boolean;               // Spire: the five seals are gone this cycle
  clearedDay: number | null;       // whole dungeon; drives regeneration (§8.6)
  engagedUntil: number | null;     // world minute; the leash
  hoard: Stash;                    // §8.1
  nodes: { tier: 0 | 1 | 2 | 3 }[]; // ripening loot (§8.3)
}
```

Everything destructible can be broken into. A cultivator at 60 u/s can come through the Spire's
stone wall on floor 3, and a launcher can open the Vault from above. **That is allowed, and it
skips nothing**, because the gate is the census:

- `boss.warded` is true while any stage of this cycle is uncleared. A warded boss takes no
  damage and does not leave its idle state. Each cleared stage drops one ward.
- The Spire's `vault_gate` door is `barred` (a new `DoorField` flag: bodies do not hold a
  barred door open) until the fourth ward falls. Blowing it up opens the room, not the fight.

The game puts bodies on the ground only near the player (the `trailPacks` rule): the player's
stage and its neighbours have rigs; every other stage is a number.

### 7.3 Dungeon #1 — the Sky-Breaker Dragon Spire, bottom-up

| Step | Place (world y) | Foes (`spire-mobs-pack`, floor order) | Ends when |
| --- | --- | --- | --- |
| Floor 1, Gate Bastion | feet 17 | 4 × Terracotta Sentinel; two stand as `dormant_statue` until approached | census 0 → ward 1 |
| Floor 2, Armory Cloister | 30 | 5 × Cinder Drake Hound (a pair and a three) | ward 2 |
| Floor 3, Jade Archive | 43 | 4 × Scroll Wraith | ward 3 |
| Floor 4, Sky-Guard Chamber | 56 | 4 × Sky-Guard Lancer | ward 4; `vault_gate` unbars |
| **Stage 1, the Vault** | 3–14 (29 × 29 × 12 clear) | Sky-Breaker Dragon, `ground_idle` / `ground_lunge` | Stage 1 HP 0 |
| **The Breach** | 16 → 68 | the Dragon goes straight up through `seal_1 … seal_5` | 2.5 s |
| **Stage 2, open sky** | 86–150 over the crown | `air_hover` / `air_dive` / `breath` | Stage 2 HP 0 → fountain on the crown |

**Mobs.** The pack gives each mob clips with `tell` windows and `hitAt`, strike boxes, hit boxes
and weak points, and deliberately no numbers. Brains are pure state machines in
`src/npc/dungeons/brains/` that pick a clip; the tell window is the telegraph (M2 C9's Counter
Clash reads it like any other); `liveStrikes(def, clip, t)` gives the live boxes;
`weakPoints[].openIn` says when a weak point takes the bonus. Numbers live in one game table:

| Foe | HP | Hits for | `mass` | `bodyHardness` | Notes |
| --- | --- | --- | --- | --- | --- |
| Terracotta Sentinel | 260 | chop 18 | 400 | 60 | `shield_advance` blocks the front; `shatter_stagger` (2.8 s) opens both weak points |
| Cinder Drake Hound | 110 | bite 12, bark 8 | 60 | 30 | `lunge_bite` travels 3.5 |
| Scroll Wraith | 90 | whip 10, rune 14 | 20 | 10 | `blink_fade`; floats; light enough to juggle |
| Sky-Guard Lancer | 200 | thrust 16, sweep 14, slam 22 | 90 | 40 | `jump_slam` travels 3 |
| Sky-Breaker Dragon | 2,400 + 3,600 | lunge 26, dive 30, breath 12 a tick | 6,000 | 80 | weak points: core always, throat in `breath` only |

For scale (from the code): the cultivator has 100 HP; a base jian does 28 a hit at 0.28 s; the
Stone Guardian has 1,200 HP; a wolf 70. A hit on an open weak point counts double
(`WEAK_POINT_MULT = 2`, one constant, one README line). All of these are tuned at the audit; the
table is the single place they live.

**Stage 1.** The pack gives the grounded Dragon one attack clip. The brain gets its variety from
aim and chaining, not from new animation: a single lunge, a double lunge with the second
re-aimed, and a feinted lunge once `PatternMemory` (M2 C10) has seen the player dodge early. A
lunge that ends in a wall applies `BLOCK_POWER.dragonLunge`. If Stage 1 reads thin at the C3
audit, a second grounded attack is **asked of the pack's author**; the game does not invent rig
animation.

**The Breach** (`src/npc/dungeons/Breach.ts`, driven by `DungeonState.breached`):

- The Dragon rises along `breachShaftCenter`. Every 0.5 s it meets the next seal and
  `BLOCK_POWER.dragonBreach = { kind: 'blast', power: 240, radius: 7.8 }` is applied to
  **exactly** `sealCells(seal)` (121 cells) and the seal's rim. The seal's motif blocks are
  light and medium (240 − 8 against 120 hp: gone). The fortress-stone rim and iron corners are
  heavy (240 − 40 against 600 hp: cracked, standing), which is what the pack designed: *the rim
  outlives the seal*.
- 605 voxels go in 2.5 s, through the normal break path, five bursts of debris under the
  existing particle cap. Anyone in the shaft takes the Dragon's contact hit and is thrown
  outward (`clampLift`, `headroomOver`).
- Afterwards an 11 × 11 shaft runs from the Vault to the sky. It is the way up: fly it, or
  grapple rim to rim (five rims, 13 apart; the grapple reaches 48), or take the stairs.
- The seals belong to the Spire's prefab, so regeneration puts them back (§8.6), and so can a
  hammer.
- Headless, the breach is one boolean. If the player is not there to see it, the bridge removes
  the seal cells without effects.

**Stage 2.** Airspace: a cylinder of radius 40 about the Spire's axis, y 86–150 (the leash).
The Dragon cruises at 30 u/s and dives at 52: faster than a rank-2 boost (41.8), so a dive is
dodged across its line, not outrun, and is caught with a slingshot off the Spire's own roofs.

| Move | Clip | Rule | Block power |
| --- | --- | --- | --- |
| Hover | `air_hover` | repositions; core open | — |
| Dive | `air_dive` | a pass through the rider's predicted position (the same `leadPoint`) | `dragonDive`: blast 200, r 2.5 where it clips the Spire. Roofs break; regeneration mends them. |
| Breath | `breath` | an 18-long cone, 4 ticks a second; **throat open** | `dragonBreath`: blast 60, r 2 where the cone meets blocks (paper and plank burn through; stone is marked) |
| Perch | `air_hover` at the crown | every 20 s, 6 s at 6 above `crownCenter`: in reach of a launcher and a jumping blade (Q13) | — |

### 7.4 Dungeon #2 — the Giant Hollow Spirit-Tree climb

| Step | Place (pack zone) | Foes (`boss-pack`) | Ends when |
| --- | --- | --- | --- |
| Root Cavern | y 10–26 | 3 × Canopy Spider (the pack's 3 anchors) | ward 1 |
| Trunk Chambers | 26–58 | 7 × Canopy Spider | ward 2 |
| Branch Gauntlet | 58–70 | 4 × Canopy Spider; the 11 grapple anchors and the 22-cell `climb` | ward 3 |
| **Caterpillar** | boss floor, y 71 (25 × 25, 20 high) | Silk-Wurm Caterpillar: `crawl`, `rear`; core and four sacs | HP 0 → it spins |
| **Cocoon and wasps** | `cocoonAnchor` | Spirit Cocoon (`intact → cracked → bursting` at 66 % and 33 %; core open only when cracked or bursting); 6 Bomber Wasps from the pack's 6 air anchors at each stage change | cocoon HP 0, or 120 s |
| **Monarch Spirit Butterfly** | hall, then the air over the canopy to y 130 | `air_hover`, `wing_gust`, `dive` | HP 0 → fountain at the cocoon's husk |

| Foe | HP | Hits for | `mass` | Notes |
| --- | --- | --- | --- | --- |
| Canopy Spider | 80 | lunge 10 | 30 | drops from the ceiling anchors |
| Silk-Wurm Caterpillar | 1,800 | rear slam 20 | 2,500 | each sac burst: 150 and a stagger |
| Spirit Cocoon | 900 | — | — | does not move |
| Bomber Wasp | 30 | bomb 16, r 1.8 | 8 | `armed` is the fuse and the tell; `waspBomb`: blast 40, r 1.8 (plank and leaf go; trunk is marked) |
| Monarch Spirit Butterfly | 2,400 | dive 18 | 300 | `wing_gust` pushes (`70 / mass` of the target), no damage, no block power |

- **The cocoon is a clock.** Broken inside 120 s, the Butterfly comes out at 70 % HP; left
  alone, it hatches whole. (One rule, one constant, one README line.)
- **The Butterfly's air.** The hall is 25 × 25 × 20: room for a hovering duel, not a dogfight.
  At 50 % HP it leaves through the canopy and fights in a cylinder of radius 30 from the boss
  floor to y 130. It passes through leaves (a spirit; vegetation only, never wood). A rider
  parts leaves at 31.3 u/s (§6.6) or goes round.
- **Without a sword** (Q13): the climb is walkable (`climb`) and grapple-able; the Butterfly
  perches on the husk every 18 s for 5 s.

### 7.5 Budgets for bodies

| Moment | Rigs | Triangles |
| --- | --- | --- |
| A Spire floor | ≤ 6 mobs × 5,500 | 33,000 |
| Vault / sky | Dragon | 33,000 |
| Tree climb | ≤ 5 spiders × 6,000 | 30,000 |
| Caterpillar | 1 | 21,000 |
| Cocoon + 6 wasps | 22,000 + 13,200 | 35,200 |
| Butterfly | 1 | 16,000 |
| Always | Hero 3,412 + weapon ≤ 1,500 + sword ≤ 2,500 | 7,412 |

`DUNGEON.maxEntityTriangles = 40,000` (foes), asserted by a test over every step's roster. No
boss shares the screen with its stage's mobs: the ward rule guarantees it.

### 7.6 What waits for M4, and why

| Pack | Verdict | Reason |
| --- | --- | --- |
| `loot-and-arenas-pack`: `dragon_hoard_pile`, `overflowing_treasure_chest`, `ripening_spirit_crystal`, `boss_scroll_case`, `bronze_incense_cauldron` | **M3, Gate D** | They are the visible half of hoards, ripening and scrolls. Props only: no worldgen change. |
| same pack: the five shop props | **M4** | They dress carpenter and tailor shops; M3 has no such shop. |
| same pack: Spirit-Peach Ridge Clearing, Sunken Eclipse Sanctum | **M4** | Two more 57–59-wide sites: two more placements, glow zones (≤ 32 each), a third save break, and no tenant without the fast bosses. |
| `fast-boss-pack`: White Ape, Eclipse Priest, Jade Warlord | **M4** | 54,000 triangles of rigs and three more brains. M3 already ships two three-stage bosses and eight mob kinds. Its `BOSSES / getBoss / BossRig` collide by name with `boss-pack` (separate seam needed). `boss_3` stays reserved for them. |
| `warlord-arena-pack` | **M4** | It is the Warlord's room. |

The backlog already calls the three fast bosses *"the obvious tenants"* of those arenas and
parks them under M4; this plan agrees. Nothing in M3 blocks them: the dungeon site stage, the
`DungeonState` census, the hoard bucket and the fountain are written for N dungeons, and a
fourth and fifth are rows of data.

### 7.7 Gate C, in five sittings

| Gate | Commits | Shots (≤ 8) |
| --- | --- | --- |
| **C1 — the sites** | merge `spire-dungeon-pack` and `tree-dungeon` (owner's word); two seams; `DUNGEON_SITES`; `DungeonSites.ts`; doors, props, trails; glow zones filled; walkability and outside-the-sites tests; `chunkQuads` re-recorded; README save note | Spire from the road, day / night; Tree from the road, day / night; one interior each; both from y 150; the mound |
| **C2 — the census and the Spire's floors** | `dungeons.ts` (census, wards, leash); merge `spire-mobs-pack`; seam; four brains; `DungeonRuntime`; `barred` doors | one tell per mob (4); a floor fight; the unbarred gate |
| **C3 — the Dragon** | merge `boss-pack`; seam; Stage 1 brain; `Breach`; Stage 2 brain; `dragonLunge / dragonBreach / dragonDive / dragonBreath`; `CLAUDE.md` line names the Dragon | Vault wake; lunge; mid-breach; the open shaft from below; hover; dive; breath; perch |
| **C4 — the Tree's climb** | spiders; Caterpillar; Cocoon and wasps; `waspBomb` | cavern; trunk; gauntlet with anchors; caterpillar `rear`; cocoon cracked; a wasp armed |
| **C5 — the Butterfly** | hall duel; canopy exit; perch; leash and reset; README "Dungeons" | hover; gust; dive; over the canopy; perch |

---

## 8. Gate D — hoards, fountains, scrolls, Legendaries and regeneration

Everything in this gate is decided in `src/sim/world/` first, headless, with the audit green;
the three.js side only shows it.

### 8.1 `bossHoards`: a real bucket in the ledger

Coin today lives in four kinds of bucket (`CoinBucket`: `treasury`, `purse`, `escrow`, `stash`)
and moves only through `worldTransfer`. Goods move only through `moveGoods`
(`town`, `cargo`, `stash`, `pack`). Gate D adds one kind to each:

```ts
export type CoinBucket  = … | { k: 'hoard'; dungeon: DungeonId };
export type GoodsBucket = … | { k: 'hoard'; dungeon: DungeonId };
```

with the hoard stored as `DungeonState.hoard: Stash` and handled in `coinIn`, `coinExists`,
`worldTransfer`, `goodsIn`, `moveGoods` and `worldAudit`. The identities gain one term each:

```
coin :  net + purses + escrow + stashes + hoards === 0
goods:  Σ(tradeOut − tradeIn) === cargo + stashes + hoards + pack        (per good)
```

`worldAudit().coin.hoards` is reported, and the Ledger panel gets one row, "Hoards (Spire /
Spirit-Tree)". `books balance ✓` is unchanged as a sentence and as a test.

**What feeds a hoard** (coin scale, from `rules.ts`: a treasury starts at 300, a wage is 6, a
robbery takes at most 24, a camp stash holds at most 36):

| Source | Rule (all in `rules.dungeons`) | Ledger move |
| --- | --- | --- |
| **Tithe on every robbery** (caravan raids and road ambushes go through the same function in `threats.ts`) | `tithePct = 25`: a quarter of the coin and of the lots just taken goes on to the hoard that holds less (Q8). Each owner's recorded claim on the stash is reduced by the same quarter, so a cleared camp still returns exactly what it holds. | `worldTransfer(stash → hoard, 'hoard tithe')`, `moveGoods(stash → hoard)` |
| Hoard cap | `hoardCoinMax = 60`: at the cap the tithe is not taken; the coin stays in the stash and goes home with its owners as today. Nothing is destroyed. | none |
| **Clearing Bounty** (Q9) | A town posts a `purge` contract when a hoard has been ≥ 30 for 3 days: reward 40 from its treasury into escrow, deadline 6 days. It does not feed the hoard; it pays on top of it. | the existing `post` / `complete` / lapse-refund paths |
| Cave raids | **Unchanged.** Bread and grain a raid steals leave town books through `audit.stolen`: they were eaten. Routing them to a hoard would make food that nobody ate reappear (D16). | none |

**What empties a hoard:**

| Event | Ledger move |
| --- | --- |
| The player kills the boss and collects the fountain | coin: `worldTransfer(hoard → treasuryOf(at))` then `sims[at].transfer(TREASURY, PLAYER, 'hoard')`, which is exactly how `contracts.complete` pays. Lots: `moveGoods(hoard → pack)` up to the pack's room. |
| Fountain left for a day | what was not collected was never moved: it is still the hoard |
| A sect expedition clears the dungeon (§8.2) | coin split between the town treasuries; lots into their barns (`moveGoods(hoard → town)`) |

### 8.2 Nothing halts: every dungeon state has a date

| State | Deadline | Headless resolution |
| --- | --- | --- |
| A fight the player left | `engagedUntil` (3 h of world time) | the boss is whole again; census of the player's stage stands |
| A stage cleared, dungeon not | `stages[i].clearedDay + 2` | the stage refills |
| Fountain open | 1 day | closes; the remainder stays in the hoard |
| Dungeon cleared | §8.6 | regenerates by the calendar |
| `purge` contract open | 6 days | lapses; escrow goes back to the treasury |
| Hoard at its cap | 10 days | **sect expedition**: seeded dice, 60 % to clear. Cleared: hoard to the towns, `clearedDay` set, regeneration runs, road news says so. Failed: it tries again in 5 days. |
| Ripe loot nobody takes | one more cycle | it becomes `ancient` and stops; nothing accrues without bound |

`tests/dungeonSim.test.ts` runs 100 headless days with no player and asserts: the audit balances
every day; each hoard is ≤ 60 every day; at least one expedition happened; both town treasuries
stay above 80 % of their low-water mark in the same seed without dungeons.

### 8.3 Ripening: Qi over days

Each dungeon has loot **nodes** (`DungeonState.nodes`): the Spirit-Tree's nine `lootChests`
(the pack already gives each a `RIPENING_TIERS` slot), and in the Spire the `spirit_crystal_cluster`
and the five treasury chests. A node is shown by `ripening_spirit_crystal` (`budding`,
`ripening`, ripe: the pack's three sculpts, each taller and brighter, emissive only).

| Tier | Reached | Harvest |
| --- | --- | --- |
| 0 budding | when monsters return | nothing |
| 1 ripening | + 1 day | 2 shards |
| 2 ripe | + 1 day | 5 shards |
| 3 ancient | left unharvested through one further whole cycle | 8 shards + 1 core |

- A harvested node is empty until the next cycle. Taking early loot is allowed and costs yield.
- **The books.** Shards and cores in the player's pouch are the loot a cave kill already rolls
  (`cave.ts:282`: up to 12 shards and a core a kill). They are not ledger goods until they
  pass the existing `imported` door (`importLoot`), which the goods identity already counts.
  Ripening is the same faucet with a calendar for an input: at most 45 shards a cycle from the
  Tree and 30 from the Spire. `stats.ripened` counts it, and the Ledger shows "ripened in the
  wilds" beside "imported". No new good, no new identity (D17).

### 8.4 Legendaries: a recipe that consumed its inputs

The item rule today (`src/sim/items.ts`): a key is *"minted only by a forge recipe that consumed
its inputs"*, and `minted[key] === bag + equipped + shelves`. `dragonfang_blade` and
`monarch_wing_blades` are in `RESERVED_ITEM_IDS`: nothing mints them.

- **Eight Legendary keys** join `ITEM_KEYS`: the two reserved ids (un-reserved) and the six of
  `legendary-weapons-pack`, through `legendaryGearPack.ts`. Each names its class: the Dragonfang
  fights as a `greatsword`, the Silk-Wing Fans as `twin_daggers`, the six as their
  `weaponClass`. With the recommendation (Q15) each takes its class's `jade_gold` numbers × 1.15
  damage. No new mechanic, so nothing new to document beyond the names.
- **Boss essence.** A boss kill by the player puts one essence in the pouch (`loot.essence.dragon`
  / `.monarch`), next to `cores`. It is the product of a whole regeneration cycle, and it is the
  only way one exists.
- **The recipe** (Q10): `{ essence: 1, iron: 10, shards: 30, cores: 2 }`. For scale, the Dragon-Maw
  launcher is `iron 14, wood 4, shards 40, cores 3`. `RECIPE_INPUTS` gains `'essence'`.
- **Where it is forged.** At the fountain, at once, if the inputs are there: iron is taken from
  the hoard's own lots first (robbed iron becomes a blade), then from the pack. Otherwise the
  essence stays in the pouch and any town forge lists the recipe. Either way it is the existing
  mint path, so the item identity holds without a new case.
- **Which blade.** Fixed order per boss, no dice:

  | Kill | Dragon | Monarch Butterfly |
  | --- | --- | --- |
  | 1st | Sky-Breaker Dragonfang | Monarch Silk-Wing Fans |
  | 2nd | Mountain Cleaver (greatsword) | Nine-Tails Daggers |
  | 3rd | Sky-Piercing Halberd (spear) | Cloud-Splitter Staff |
  | 4th | Phoenix-Ring Dao | Blood-Moon Jian |
  | later | the essence refines to 20 shards at any forge | same |

- Tests that move: `tests/loadout.test.ts` (`GEAR.length === ITEM_KEYS.length +
  RESERVED_ITEM_IDS.length`), `tests/forge.test.ts:159`, `tests/weapons.test.ts:38`.

### 8.5 Boss technique scrolls, through M2's reserved hook

What M2 reserved, and one thing about it that must be fixed:

- `learnRune(t, id, source)` with `LearnSource = manual | master | { k: 'scroll', item }`.
- `RuneSource = 'manual' | 'master' | 'scroll' | 'boss'`, and `learnRune` refuses unless
  `RUNES[id].source === source.k`.
- **So a rune authored with `source: 'boss'` can never be learned:** no `LearnSource` has
  `k: 'boss'`. The plan authors boss runes with **`source: 'scroll'`** and learns them with
  `{ k: 'scroll', item }`, which is the hook as the owner wrote it. `'boss'` stays in
  `RuneSource` unused; a test states that no rune carries it.
- `forms.ts` reserves `boss_1`, `boss_2`, `boss_3` (`school: 'boss'`, `recipe: null`).

Gate D:

| | Dragon | Monarch Butterfly |
| --- | --- | --- |
| Scroll (held in `player.techniques.scrolls`, minted once, on the first kill) | `scroll_dragon_breath` | `scroll_monarch_gale` |
| Shown as | `boss_scroll_case` in the fountain | same prop |
| Read at | the Workbench panel (M2 C8) → `learnRune(t, rune, { k: 'scroll', item })`; the scroll is consumed | same |
| Rune | one new rune in the M2 grammar: a breath cone | one new rune: a radial gust that pushes |
| Form | `boss_1` gets a name and a recipe using the rune | `boss_2` |
| Block power | the existing `techniqueForce` class (melee 14): **a learned boss technique does not breach Medium** | `NO_BLOCK_POWER` |

Each rune is expressed with the shapes and effects the M2 executor has at C11; the exact rune
record is written against the as-built grammar, not guessed here. `boss_3` stays reserved (M4).

### 8.6 Regeneration: four or five days, layer by layer

State is one number, `DungeonState.clearedDay` (the `trailPacks.ts` pattern). The phase is a
pure function `dungeonPhase(state, day, rules)`:

| Days after the clear | Spire (`regenDays = 5`) | Spirit-Tree (`regenDays = 4`) |
| --- | --- | --- |
| 0 | cleared; fountain open | cleared; fountain open |
| **1 — Structure** | walls, roofs, floors and the five seals are whole; doors rehung; props righted | trunk, boughs, bridges whole |
| **2 — Monsters** | floors 1 → 4 refill through the day; nodes bud | spiders return; nodes bud |
| **3 — Ripening** | nodes ripening | nodes ripening; the Caterpillar returns |
| **4** | nodes ripe | nodes ripe; **ready** |
| **5 — Boss** | the Dragon is back in the Vault, wards up; **ready** | |

**Voxels follow the calendar** (`src/bridge/DungeonBridge.ts`, three.js-free):

- When the sim enters *Structure* and the player is beyond the fog curtain (208), the prefab is
  rebuilt in one call (`PrefabRegistry.rebuild`): data only, no mesh exists there.
- When the player is near, it knits: `repairPrefab(id, 400 voxels a second, avoid)`, where
  `avoid` is every body's box, so no block is ever put inside someone. The five seals close last.
- `Durability.clearBox` over the prefab's box; `DoorField` and `PropField` entries of the
  prefab are restored; loose props are righted.
- The bridge is idempotent: on load it compares the sim's phase with the prefab's pristine hash
  and repairs if the calendar says it should be whole. A save taken mid-breach therefore loads
  into a consistent world.
- The player's hammer still works on a dungeon at any time. It changes nothing in the sim.

### 8.7 The Loot Fountain

At the boss's death, at the pack's own anchor (`lootFountainSpot` on the crown; the cocoon's husk
in the tree):

- `dragon_hoard_pile` in one of three sizes by the hoard's coin, `overflowing_treasure_chest`
  for its lots, `boss_scroll_case` on a first kill, and the essence as a ripe crystal.
- A six-second arc of coin sprites (one instanced mesh, ≤ 200). The sprites are a picture; the
  coin moves when the player collects, in the ledger moves of §8.1, and the HUD prints the
  amount with its reason ("Spire hoard").
- Before the fight the same hoard is already visible: the pile in the Vault (and the chests in
  the tree) are sized by the hoard the robbers have paid in. What is seen is what the ledger holds.
- One fact per clear goes to the gossip network (`FactVerb` `purged`, with its `VERBS` entry in
  six voices); where it is said, it is said as road or inn news, naming the dungeon.

### 8.8 Gate D, in four sittings

| Gate | Commits | Shots (≤ 8) |
| --- | --- | --- |
| **D1 — hoards in the books** | `hoard` buckets, audit, tithe with claim reduction, cap, Ledger row; `dungeonSim` soak | the Ledger panel with the hoard row; `books balance ✓` |
| **D2 — the calendar** | `dungeonPhase`, stage refill, expedition, `DungeonBridge`, knit-back | the Spire breached; half knitted; whole; the tree the same (2) |
| **D3 — ripening, fountain, bounty** | nodes, merge `loot-and-arenas-pack` (owner's word), `lootPropsPack` (five props), fountain, `purge` contract | three crystal tiers on one sheet; Vault pile small / large; the fountain; the notice on a town board |
| **D4 — essences, Legendaries, scrolls** | merge `legendary-weapons-pack` (owner's word); seam; keys, recipe, fixed order; scrolls, two runes, `boss_1`, `boss_2`; README; as-built | eight Legendaries on one sheet; one in the hand; the scroll at the Workbench; each boss form cast (2) |

---

## 9. Changes to locked files

Nothing below is done on this branch. Each is done in the named commit of the M3 branch.

| File | Change | Commit |
| --- | --- | --- |
| `docs/BACKLOG.md` | every M3 item gets its pointer (`→ docs/M3_DUNGEONS_AERIAL_PLAN.md §n`); the fast bosses and arenas stay under M4 with a pointer to §7.6 | Step 0 |
| `docs/ROADMAP.md` | M3 marked in progress; the plan linked | Step 0 |
| `CLAUDE.md` | "Current step plan" points here; **the power-against-hardness line is rewritten** (§2.1) | Step 0; B5 and C3 |
| `README.md` | saving note (G0.1, C1); weapon timing (A2); flight, ranks, airborne Qi, lock, slingshot, Kinetic Slash (B1–B4); weight and body impacts, "Breaking things" (B5); dungeons, weak points, the cocoon clock (C2–C5); hoards, ripening, Legendaries, scrolls, regeneration (D1–D4) | as named |
| `src/sim/world/spec.ts` | `WORLD_SIZE.y`; `DUNGEON_SITES` | G0.1; C1 |
| `tests/worldGolden.test.ts` | untouched (standalone goldens use a literal 64) | — |
| `tests/tallWorld.test.ts` | new; changes form at C1 (§7.1) | G0.0; C1 |
| `tests/chunkQuads.test.ts`, `forge.test.ts` × 3, `saveGame.test.ts`, `worldSim.test.ts` | re-recorded for the size (§4.2) | G0.1 |
| `tests/worldgen.test.ts` | glow zones `SPIRE 126`, `TREE 96` | G0.5; C1 |
| `tests/simPurity.test.ts` | covers `src/player/flight/`, `src/npc/dungeons/brains/` | B1; C2 |
| `tests/packs.test.ts` | each new seam, real and stubbed null | with each merge |
| `tests/loadout.test.ts`, `forge.test.ts:159`, `weapons.test.ts:38` | Legendary keys | D4 |
| `src/combat/combatMath.ts` `BLOCK_POWER` | `bodyImpact`; `dragonLunge`, `dragonBreach`, `dragonDive`, `dragonBreath`; `waspBomb`; `NO_BLOCK_POWER` entries | B5; C3; C4 |
| `src/voxel/hardness.ts` | **none**: both dungeons use existing block ids | — |
| `src/sim/world/ledger.ts`, `types.ts` | `hoard` buckets; `DungeonState`; `ProficiencyState` | A2; C2; D1 |
| Save format | world fingerprint changes at G0.1 and C1; `WorldState` gains `dungeons` and `player.proficiency` with `clean…(raw)` loaders that accept a save without them | G0.1; C1; C2 |
| `scripts/stream-check.cjs` | altitude legs | G0.5 |

---

## 10. Gate structure and commit sequence

Eighteen sittings. Each is one to two hours, starts from a green suite, ends with
`npx vitest run` green and `npm run build` clean, and is audited with at most eight pictures
before the next starts. A sitting that runs past two hours stops at its last green commit and
the rest becomes its own sitting.

| # | Gate | Needs | Pack merged (on the owner's word) | Shots |
| --- | --- | --- | --- | --- |
| 0 | Step 0: docs pointers | sign-off on this plan | — | 0 |
| 1 | **G0** taller world | — | — | 6 |
| 2 | **A1** the figure | — | `hero-rig-and-stylized-combat-pack` | 8 |
| 3 | **A2** the strikes | A1 | — | 8 |
| 4 | **B1** flight model | — | — | 4 |
| 5 | **B2** mounts, proficiency | A1, B1 | `aerial-mounts-pack` | 6 |
| 6 | **B3** aerial lock, Kinetic Slash | B1, A2 | — | 5 |
| 7 | **B4** slingshot | B1 | — | 2 |
| 8 | **B5** body impacts | B1 | — | 5 |
| 9 | **D1** hoards in the books | — (pure sim) | — | 2 |
| 10 | **C1** the sites | G0 | `spire-dungeon-pack`, `tree-dungeon` | 8 |
| 11 | **C2** census, Spire floors | C1, M2 C9–C10 | `spire-mobs-pack` | 6 |
| 12 | **C3** the Dragon | C2, B3, B5 | `boss-pack` | 8 |
| 13 | **C4** the Tree's climb | C2 | — | 6 |
| 14 | **C5** the Butterfly | C4, B3 | — | 5 |
| 15 | **D2** the calendar | C3, C5, D1 | — | 5 |
| 16 | **D3** ripening, fountain, bounty | D2 | `loot-and-arenas-pack` | 5 |
| 17 | **D4** essences, Legendaries, scrolls | D3, M2 C8 | `legendary-weapons-pack` | 5 |

Independence: G0, A1, B1 and D1 need nothing but the base and can be built in any order or
handed to different sessions. Nothing depends on `fast-boss-pack` or `warlord-arena-pack`.

Commit messages follow the house style (`M3 G0.1: …`, `M3 B5: …`). A pack merge is its own
commit with nothing else in it.

---

## 11. Test plan

Baseline: 3,412 tests in 79 files at `f8de9fa`. The eight M3 packs bring their own suites with
them as they merge (the ten shelf packs together add 1,061 tests in 10 files; measured green on
the merged tree).

| New suite | Pure? | Holds |
| --- | --- | --- |
| `tallWorld` | yes | y ≤ 63 hash; Air above; chunk stats; counts. From C1: identical outside the sites. |
| `shadowFrustum` | yes | today's values below y 24; five steps; hysteresis; bias scale |
| `fogCurtain` | yes | the patch applies; curtain value is independent of height |
| `lanternWindow` | yes | window Y = world height at any height; hard Y edge; a lantern at y 90 lights y 94 |
| `locomotionPose` | yes | the extracted pose equals the box figure's hinge angles, frame for frame, over a recorded input tape |
| `heroAvatar` | three, Node | seams satisfied; every wardrobe look dresses; ≤ 3,500 triangles; grips match the box figure |
| `heroTiming` | yes | cadence unchanged for every class and step; hit ≤ 0.09 s; blade inside its hit volume at the hit beat |
| `heroForms` | yes | the ten authored strikes and three rider strikes pass the pack's `STRIKE_ISSUES` lint |
| `combos` | yes | `comboFor` is `DEFAULT_CHAINS` for any proficiency; slot validator |
| `flight` | yes | rank 2 reproduces today's speed, boost, turn and Qi numbers; grip and bank laws; carve exit; sling decay; determinism on a tape |
| `aerialLock` | yes | §6.3 |
| `kineticSlash` | yes | the multiplier table; the swept volume misses nothing at 70 u/s; no block is chipped |
| `bodyImpact` | yes | the threshold table as numbers; carry and rebound; Heavy never breaks; 10,000 seeded impacts never end inside solid; repair restores the pristine hash |
| `dungeonSites` | yes | placement, mound, one prefab each, doors, props, glow per stage, walkability, trails clear of camps and water |
| `dungeonBrains` | yes | every brain's clips exist in its pack def; tells precede hits; seeded determinism; leash |
| `breach` | yes | exactly `sealCells` break, in order; the rims stand; `repairPrefab` restores all 605 |
| `dungeonSim` | yes | wards, refill, phases by day, expedition, 100-day soak with the audit balanced daily |
| `hoards` | yes | tithe moves coin and lots, reduces claims, respects the cap; a cleared camp returns exactly its stash; payout equals the hoard |
| `ripening` | yes | tiers by day; yields; per-cycle bound; `stats.ripened` |
| `legendaries` | yes | minted only by the recipe; the fixed order; item identity; essence consumed |
| `bossScrolls` | yes | a scroll rune is learned only with `{ k: 'scroll' }`; no rune has `source: 'boss'`; `boss_1`, `boss_2` learnable after it, `boss_3` not |
| `dungeonBridge` | yes | rebuild far, knit near, never inside a body, idempotent on load |
| `packs` (extended) | — | eight seams: real pack usable, null stub degrades as §3 says |
| `simPurity` (extended) | — | the two new pure trees |

Every existing invariant test stays: `BLOCK_POWER` completeness, `BLOCK_HARDNESS` completeness,
the glow zones, the three ledger identities, the item identity, save round-trips.

Scripts, run at the gates that touch them: `scripts/stream-check.cjs` (G0, C1, C3),
`scripts/save-check.cjs` (G0, C1, D2).

---

## 12. Lean screenshot budget

The rule, per gate: **at most eight pictures, each answering one question that a test cannot.**
No galleries, no 30-scene audits. Pictures go to `docs/screenshots/m3-<gate>/`, 1280 × 720, and
each gate's list is fixed in its table above (§4.9, §5.4, §6.10, §7.7, §8.8).

| Gate group | Sittings | Pictures |
| --- | --- | --- |
| G0 | 1 | 6 |
| A | 2 | 16 |
| B | 5 | 22 |
| C | 5 | 33 |
| D | 4 | 17 |
| **M3** | **17** | **94, never more than 8 at once** |

If a picture shows a defect, the fix and one re-shot of that picture belong to the same gate.
A gate does not grow pictures to be sure.

---

## 13. Risks

| Risk | What would show it | Answer |
| --- | --- | --- |
| The light field at full height is too slow to re-bake or too heavy (78.6 MB with three live) | `stream-check` step > 12 ms on a window re-bake | `FIELD_CELL_Y = 4` (Q4): half the memory, same code |
| `PrefabRegistry` tables grow with the taller tile boxes | measured in G0 | tiles own up to `TILE_TOP = 63` |
| Hero Rig reach differs from M2's baked reach | `heroTiming`'s blade-in-volume test | re-bake the reach table from `bladeAt`; re-record range tests in the same commit |
| Hit moved off the press (Q3) changes M1 / M2 combat feel | owner's hands at the A2 audit | the alternative is one line (`hits: [0]`) |
| Rank 0 flight is worse than today's and annoys | owner's hands at B2 | start cultivators at rank 2; ranks 0–1 become data nobody sees |
| Body breaches wreck towns | B5 pictures; the threshold test | thresholds are two constants; Medium needs a slingshot or a dive by construction |
| Breaking into a dungeon skips it | `dungeonSim` ward tests | the census gates the boss, not the walls (§7.2) |
| A pack's blueprint is not walkable to its own anchors | C1 walkability test | report to the owner; do not patch a pack in a seam |
| The grounded Dragon has one attack clip | C3 audit | ask the pack's author for a second; do not animate in the game |
| 33,000-triangle Dragon plus a view of the whole disc from y 150 | `stream-check` altitude lap with the Dragon out | Dragon LOD is the pack's `veil` / bone culling first; otherwise the Spire's Vault sub-column rule (§4.8) |
| The tithe starves towns over a long run | `dungeonSim` treasury floor | `tithePct` and the cap are rules; the expedition returns every coin |
| M2 C7–C11 change what this plan read (Workbench, intents, `PatternMemory`, rune catalogue) | Step 0 re-survey | §8.5 and the brains are written against the as-built M2, and this document is amended before C2 and D4 |
| Two save breaks (G0, C1) | the fingerprint | stated in the README both times; merging them would couple two gates |
| The sculpted Hero out-details every villager | A1 pictures | accepted for M3; sculpted NPCs are their own milestone |

---

## 14. Out of scope

- `fast-boss-pack`, `warlord-arena-pack`, the two open-air arenas and the five shop props (M4, §7.6).
- Weapon Proficiency trees themselves: XP for weapons, the 3-hit and 5-hit chains, any UI. M3
  ships the hook (§5.5) and nothing a player can see.
- Obtaining a cloud, a crane, a qilin or the air-step; Ice-Path Running (no pack, no plan).
- Taller terrain. The world is taller; the mountains are not.
- Sculpted villagers, masters or guards.
- Signature effects on Legendaries.
- A third boss form (`boss_3`), multiplayer, mobile controls.
- Distant silhouettes of the dungeons beyond the fog curtain (offered: a karst-style backdrop
  mesh per dungeon, about half a sitting, if the owner wants the Spire on the horizon).
- Anything in M2 C7–C11.

---

*End of plan. Nothing is built. Awaiting the owner's answers to Q1–Q15 and a reviewer's audit.*
