# Milestone M2 — Mountain Forest Dojo, Schools, Technique Workbench, Combat Polish, Block Textures & M1 QA Fixes: plan

Status: **revision 2 (2027-01-02): the owner's decisions are locked in (§1). Implementation has
not started; no `src/`, `tests/` or `scripts/` file has been touched.** This document and
`docs/BACKLOG.md` are the only changes on `plan/m2-dojo-techniques`.

What changed in revision 2: all twelve decisions are recorded as decided; §§6–7 follow the real
`origin/school-dojo-pack` compound; `wall-trim-pack` and Gate B4 leave M2 (§8.6); the
block-texture shader and packing are corrected (§8.2–§8.4); the held-weapon seam gains the left
hand and the `offhand` socket (§5.4); `CombatTarget` gains the Counter Clash contract (§7.6);
the golden re-records are stated per commit (§9.3, §6.1); Step 0 gains four hygiene items (§11).

Surveyed before writing: `origin/main` a083a6c; `CLAUDE.md` and `src/voxel/CLAUDE.md`;
`docs/ROADMAP.md`; `docs/M1_COMBAT_CORE_PLAN.md` (including its "As built" section);
`src/combat/` (`Melee`, `HeldItems`, `Skills`, `ArcFx`, `impact`, `index`, `lockMath`, `LockOn`,
`combatMath`, `weapons/classes`); `src/player/PlayerAvatar.ts` and `cameraMath.ts`;
`src/npc/DojoMaster.ts`, `GuardBrain`, `fightCraft`, `realm/roadFoeMath`, `VillageRuntime` (the
builders' repair path); `src/voxel/ChunkMaterial.ts`, `ChunkMesher.ts`, `ChunkRenderer.ts`,
`blocks.ts`, `cracks/atlas.ts`, `props/` (`schema`, `field`, `loose`, every catalog file),
`Furnish.ts`, `WildSites.ts`, `Wilds.ts`, `Terrain.ts`, `RealmTerrain.ts`; `src/social/`
(`legoTalk`, `stance`, `stanceLines`, `events`, `types`); `src/bridge/SocialBridge.ts`;
`src/sim/player.ts`, `planner.ts`, `world/road.ts`, `world/threats.ts`; `src/packs/weaponDoorPack.ts`;
`src/ui/controls.ts`; the test and script lists.

**Art packs, as fetched on 2027-01-02.** Each is one commit on top of `main` a083a6c that only
adds files. The test, build and visual-QA results are the owner's; the file lists and the
`src/voxel/dojo/` contents quoted in §§6–7 were read from the branches for this revision.

| Branch | Adds | Owner's check | M2 |
|---|---|---|---|
| `origin/school-dojo-pack` (cbce179) | `src/voxel/dojo/` (`schema`, `compound`, `kit`, `place`, `props`, `index`), `scripts/dojo-gallery.mjs`, `tests/dojo.test.ts` | 54/54, build, visual QA | **merged at Step 0**, behind `src/packs/schoolDojoPack.ts` |
| `origin/wall-trim-pack` (1e7dbca) | `src/voxel/trim/` (1/16 `BoneDef` sculpts on `TrimRig` / `WallMount`), `scripts/trim-gallery.mjs`, `tests/trim.test.ts` | 244/244, build, visual QA | **deferred to M4**: no instancing yet, and not `PropField` props (§8.6) |
| `origin/fast-boss-pack` (44912be) | `src/voxel/moreBosses/`, `tests/moreBosses.test.ts` | 157/157, build, visual QA | parked for M3 / M4 |

Baseline on a083a6c, measured in the planning container: `npx vitest run` passes **2,835 tests in
64 files in 74 s**; `tsc --noEmit` is clean. (The Vite bundle step and the Playwright scripts were
not run.)

Contents

1. [Decisions at a glance](#1-decisions-at-a-glance) · 2. [Ground rules](#2-ground-rules-and-invariant-changes) ·
3. [Keybindings](#3-keybindings) · 4. [Module boundaries](#4-module-boundaries) ·
5. [Martial animation and heavy payoff](#5-martial-animation-and-heavy-payoff) ·
6. [Mountain Forest Dojo and Schools](#6-mountain-forest-dojo-and-schools) ·
7. [Technique Workbench, executor and counters](#7-technique-workbench-executor-and-counters) ·
8. [Block textures](#8-block-textures-on-chunkmaterial) · 9. [M1 QA fixes](#9-m1-qa-fixes) ·
10. [Changes to locked files](#10-changes-to-locked-files) · 11. [Commit sequence](#11-commit-sequence) ·
12. [Test plan](#12-test-plan) · 13. [Playwright audit](#13-playwright-visual-and-perf-audit) ·
14. [Risks](#14-risks-and-fallbacks) · 15. [Out of scope](#15-out-of-scope)

---

## 1. Decisions at a glance

| Topic | Decision |
|---|---|
| Why melee feels weak | The weapon hangs from the avatar **root** at a fixed offset (`HeldItems.HOLD`) and a swing turns only `item.rotation.x/y`. Arms are one rigid box, the torso never twists, and no weapon class sets a body pose (only fists do). M2 adds a pure keyframe layer, a waist and an elbow to the avatar, and moves the weapon into the hand. |
| Animation data | Pure pose tracks in `src/combat/anim/` (three.js-free, tested in Node): one track per move, sampled by normalised swing time. `PlayerAvatar` applies a `BodyPose`; it does not know what a jian is. |
| Slash ribbons | A tip trail sampled from the held model's own `base` / `tip` sockets while the move's strike window is open, so the ribbon is exactly as long and as wide as the weapon's real sweep. The pooled crescent (`ArcFx`) stays for fists, kicks and techniques and learns a per-spawn arc angle. |
| Heavy and Dash-Art payoff | Data on `ArtStats` (`fx`: vault, rings, dust, pop, launch, quake), read by one routine in `Melee.landArt`. No per-class branch. |
| The dojo's site | The pack's one 45 × 39 × 32 compound, gate to the south, seated into the east slope of Emerald Hollow's ridge with its centre about **(270, 168)**: outside Emerald's golden core (x ≤ 236, z ≤ 240), about 70 voxels up a trail that leaves the Trade Road between Ridge Foot Bend and the Border Stone. A named pine wood surrounds the trail. |
| Beasts on the approach | Three **trail packs** (wolves, the spirit boar's kin) that live on the trail. They reuse the road-foe bodies and brains, never touch a caravan, drop no coin and no goods, and respawn after three days. |
| Schools | Pure state in `src/sim/world/schools.ts`: membership, rank (Outer, Inner, Core Disciple), school standing, manuals read. One school in M2, *Cloud-Crane Martial School*; the table is keyed by school id. |
| Technique data | Pure and in `src/sim/techniques/`: 20 runes in four families, a grammar, a left-fold `compile(recipe) → TechniqueSpec`, a cost formula, and named **forms** (a recipe with a name, taught by a manual). |
| Technique runtime | **One** executor, `src/combat/techniques/TechniqueExecutor.ts`, which interprets a `TechniqueSpec` through 4 movement programs, 5 deliveries and 6 riders. A source-scan test fails if a rune id or a form id ever appears in it. |
| Today's three skills | Become three Cloud-Crane forms. A parity test pins their compiled numbers to today's `Skills.ts` constants before the bespoke code is deleted. |
| Counters | Pure `src/combat/counterMath.ts`: four martial intents on enemy arts and on techniques, one answer table, a Counter Clash (cancel, stagger, stacking multiplier, hit-stop) and a deterministic pattern memory that lets Master Shen and senior disciples feint. |
| Block textures | A pure generator draws 16×16 tiles; the GPU gets them as **one `DataArrayTexture`** (one layer per tile, real mipmaps, no bleeding). The tile index rides in the integer part of the existing `aData.y`. Zero new attributes, zero extra draw calls or triangles, greedy merging untouched. Every tile's mean is 1.0, so the far field is today's picture. |
| Lock-on | The camera follows a damped **anchor**, not the raw target position, and the 100 % feed-forward is applied to the anchor's bearing only. Free-look leash ±75°, a 0.45 s hold, then a critically damped recentre. |
| "Where is X?" | `voiceWhere` gets a knowledge ladder: here; saw them leave (with the destination they announced); expected here but absent; routine. It never sends the player to the place the conversation is in. Departures are recorded by the bridge with witnesses. |
| Kickable props | `tea_table_set` and `bonsai_stand` become movable; a new loose `wine_jar`; more stools and crates placed at wine racks and notice boards. |
| Wall trims | Not in M2. `wall-trim-pack` is verified but needs its own instanced field and renderer; that is M4 work (§8.6). |
| Custodians | A prop knocked about but whole is **untidy**, not damaged: the venue's own keeper puts it back on their shift, with a headless resolution and a deadline after which it falls back to today's builder job. |
| Saves | M2 changes world generation, so the generator fingerprint changes and every M1 save file is refused, as the M1 format already specifies. No migration code. |

### The owner's decisions (locked 2027-01-02)

All twelve are decided. Decisions 2–12 were approved as recommended; decision 1 was decided pack
by pack.

1. **Art packs.**
   - `school-dojo-pack` (cbce179): **merge at Step 0**, used through `src/packs/schoolDojoPack.ts`
     (§6.2).
   - `wall-trim-pack` (1e7dbca): **deferred to M4.** Its pieces are 1/16 `BoneDef` entity sculpts
     (`TrimRig`, `WallMount`) with no instancing, not 0.25-cell `PropField` props. In M4 it gets
     an instanced `TrimField` / `TrimRenderer`, as doors have `DoorField` / `DoorRenderer`. Gate
     B4 is removed from M2, so no `mount: 'wall'`, no `furnishTrim()` and no
     `src/packs/wallTrimPack.ts` are built (§8.6).
   - `fast-boss-pack` (44912be): stays parked for M3 / M4. M2 does not merge or import it.
2. **Master Shen** moves to the mountain dojo. Emerald Hollow's dojo stays as the school's
   **town branch** with its lesson board, its Siege Yard and a senior disciple who gives the
   first lesson, teaches the three existing skills at today's martial levels and tells the
   player where the mountain dojo is.
3. **Elbows.** Each arm is split into upper arm and forearm (+2 meshes on the avatar, 0 draw
   calls if merged into the existing arm material batch). Worn looks keep hanging from
   `hinges.armL / armR`; sleeves stay on the upper arm.
4. **Air juggle** is a documented mechanic (§5.5): a re-lift that decays per hit, **four hits at
   most** per airtime, **bosses and masters immune**, and every launch and re-lift **clamped
   under the ceiling** so an indoor juggle never wedges a target into a roof. Named "Air juggle"
   in the README.
5. **Recipe order** is a left fold. Only the short tested list of rune pairs in §7.3 gives a
   different result when swapped; no link or adjacency rules in M2.
6. **Joining costs no coin.** It is an entry bout (land one touch on a senior disciple). No
   tuition and no school purse in M2.
7. **Who reads patterns.** Master Shen and the two senior disciples feint and counter-counter.
   The Stone Guardian's arts get intent tags (so they can be countered) but it does not read
   the player; the pattern memory is the hook M3's bosses use.
8. **The word "standing".** "Cloud-Crane standing" in every string, `schoolStanding` in code.
9. **`crate_and_barrel_stack`** stays fixed; two more loose `wooden_crate`s are placed at each
   notice board.
10. **Gates.** Work stops for the owner's review and playtest after **each** of Gates A, B and C
    (§11). A gate is pushed to `main` only when the owner says so. Each push that changes
    generation (A3, C5) invalidates existing save files.
11. **`docs/ROADMAP.md`** is updated in Step 0 (the M2 entry, the milestone numbering and the
    one-line reference to `docs/BACKLOG.md`), not on this plan branch.
12. **Plaster.** The zero-triangle course-line tile is the default (§8.3). B2 still reports what
    a foot-row dado would cost in triangles; a real dado rail is M4 trim work.

---

## 2. Ground rules and invariant changes

Every invariant in `CLAUDE.md` holds. Where M2 touches one:

- **Headless purity.** New sim code lives in `src/sim/techniques/` and `src/sim/world/`
  (`schools.ts`, `techniques.ts`, `trailPacks.ts`), new social code in `src/social/`, glue in
  `src/bridge/`. `tests/simPurity.test.ts` already walks those trees. Three more pure islands sit
  outside them and get the same scan in their own suites: `src/combat/anim/`,
  `src/combat/counterMath.ts`, `src/voxel/textures/`.
- **Closed-loop coin and goods.** Runes, forms and school standing are knowledge, like today's
  `skills: boolean[]`; nothing is minted, bought or sold. Trail packs drop nothing. Tidying costs
  the keeper shift minutes and no coin. The Ledger is not touched.
- **Nothing halts the economy.** The dojo's disciples and the trail packs are outside both town
  sims. Tidying has a headless resolution and a deadline (§9.3).
- **Destructible and repairable.** The compound registers as one prefab, `Cloud-Crane Mountain
  Dojo`; its workbench, stele, dummies and furniture are `PropField` props and its four doors go
  through `DoorField`, like every town doorway.
- **Destruction is power against hardness.** Techniques add two `BLOCK_POWER` entries and no new
  kind: `techniqueForce` (`melee`, power 14, radius 2: today's `slam`) and `techniqueQi`
  (`NO_BLOCK_POWER`). Amplifier runes never scale block power. Heavy payoff effects (dust,
  rings, scuffs) are power 0.
- **Scale.** Avatar bones keep the 1.8 cultivator; the workbench and the stele are 0.25-cell props;
  texture tiles are 16 px per voxel, matching the crack overlay.
- **Glow budget.** The compound holds at most `DOJO_GLOW_BUDGET = 48` halo voxels (the pack's
  own test counts them). Step 0 splits the worldgen test's single non-town cap into per-landmark
  budgets, so the dojo is checked against its own 48 and the road keeps its own bound (§11). The
  texture pass adds no emission (it only modulates what `PaperScreen` already emits).
- **No undocumented mechanics.** README gains: Technique Workbench, runes and forms, technique
  capacity, Counter Clash and counter chain, feints, Air juggle, school ranks and Cloud-Crane
  standing, trail packs, keepers tidying. Boss runes are reserved in data but named nowhere in
  UI or README until M3.
- **Venue-aware prose.** New lines are tagged by venue (`dojo_gate`, `dojo_court`, `dojo_hall`, `dojo_terrace`, `trail`, and
  the existing town venues for the new "Where is X?" lines); a test rejects an untagged line.

Wording that changes in `src/voxel/CLAUDE.md` at implementation: "Away counts as damage to its
building" becomes "Away and whole is untidy (its keeper rights it); past the tidy deadline, or
in pieces, it is damage to its building".

A naming note: cultists already lay **Ground Runes** (`RUNE`, `RuneHazard` in
`src/npc/realm/roadFoeMath.ts`). The workbench's are always **Technique Runes** in prose and
`RuneId` / `RuneDef` in code under `src/sim/techniques/`; the two never share a module.

---

## 3. Keybindings

No new key. Changed entries in `src/ui/controls.ts` (`tests/controls.test.ts` keeps README and
table in step):

| Key | Today | M2 |
|---|---|---|
| `C` / `V` / `Q` | Qi Shockwave Slam / Crescent Sword Wave / Thunder Palm | Technique slot 1 / 2 / 3; the hint shows the name of whatever is slotted (the three forms above until the player changes them) |
| `E` | Talk, work, trade, grapple | also: the Technique Rune Workbench, the Technique Stele (read a manual), the centre dummy's plate (choose what it telegraphs) |
| Mouse while locked on | glance ±25°, decays at once | free look ±75°, holds 0.45 s, then recentres |

Free keys stay free: `H`, `J`, `M`, `U`, `6`–`0`, mouse 4.

---

## 4. Module boundaries

`pure` = no three.js, DOM, clock or `Math.random`; tested in Node. `three` = rendering or scene.

```
src/sim/techniques/                  NEW  pure   (sim imports only itself)
  runes.ts          RuneId, RuneDef, RUNES (20), families, weights, ops
  grammar.ts        validate(recipe) → ok | reason; canonical key of a recipe
  compile.ts        compile(recipe) → TechniqueSpec (left fold of rune ops over the shape's base)
  cost.ts           qi, strain, cooldown, capacity weight of a recipe
  forms.ts          FORMS: named recipes (the three legacy skills; school manuals; reserved boss ids)
  intents.ts        MartialIntent, what each shape IS and what each rune ANSWERS
  index.ts

src/sim/world/
  schools.ts        NEW  pure   SCHOOLS table, join, spar results, standing, ranks, manuals
  techniques.ts     NEW  pure   WorldState.player.techniques: known runes, forms, 3 slots; learnRune/learnForm/setSlot
  trailPacks.ts     NEW  pure   pack table, clearedDay, respawn
  types.ts          EDIT        player.techniques, player.schools, wilds.packs
  serialize.ts      EDIT        the three new fields round-trip; fingerprint covers them
src/sim/
  tidy.ts           NEW  pure   untidy tallies per place, keeper choice, headless resolution, deadline
  planner.ts        EDIT        rule 7b: the keeper tidies before ordinary work
  player.ts         EDIT        playerLearnSkills grants forms; playerSpar keeps its XP rule

src/social/
  whereabouts.ts    NEW  pure   sightings (left, when, said, witnesses), whereKnowledge()
  stance.ts         EDIT        voiceWhere reads whereKnowledge
  stanceLines.ts    EDIT        WHERE_LINES: four new keys × six voices, indoor / outdoor variants of 'here'
  events.ts, types.ts  EDIT     'moved' carries from / said; Place gains `open`
src/bridge/
  SocialBridge.ts   EDIT        mirror() records a departure when `at` changes; passes the plan's destination as `said`
  WorldBridge.ts    EDIT        school and technique actions; trail-pack reports

src/combat/
  anim/             NEW  pure
    pose.ts           BodyPose channels, blend, clamp, mirror
    tracks.ts         keyframe tables, one per move id
    moves.ts          class × (combo step | heavy | dash art | kick | block | technique cast) → move id
    sample.ts         samplePose(move, t, out); strike window; tip path of a move (for tests)
    reach.ts          two-bone reach for the off hand (shoulder + elbow angles to a point)
  counterMath.ts    NEW  pure   answer table, clash window, chain multiplier, PatternMemory, feint choice
  hitVolume.ts      NEW  pure   cone / ring / line tests lifted out of Melee.strike (shared with the executor)
  techniques/
    TechniqueExecutor.ts  NEW three  the one interpreter: windup → move → release → recover
    programs.ts           NEW three  4 movement programs (none, lunge, rise-dive, blink)
    deliveries.ts         NEW three  5 deliveries (cone, ring, projectile, guard, dash)
    riders.ts             NEW three  6 riders (chain, pull, burn, ward, stagger, linger)
  TipTrail.ts       NEW  three  the weapon ribbon (two pooled strips)
  Melee.ts          EDIT        asks anim for the move; payoff from ArtStats.fx; juggle
  HeldItems.ts      EDIT        weapon rides the grip socket; swing() plays a move, not an item rotation
  ArcFx.ts          EDIT        per-spawn arc angle and band
  Skills.ts         EDIT        shell: keys, cooldowns, slots → executor (bespoke slam / wave / palm deleted at C3)
  LockOn.ts, lockMath.ts  EDIT  anchor, leash, hold, recentre
  combatMath.ts     EDIT        BLOCK_POWER.techniqueForce / techniqueQi
  impact.ts         EDIT        IMPACT.counter; juggleLift()
  gfx.ts            EDIT        telegraph(..., { intent }) draws the intent glyph
  weapons/classes.ts EDIT       ArtStats.fx; ArtStats.intent

src/player/
  PlayerAvatar.ts   EDIT  three waist + forearms; applyPose(BodyPose); grip sockets; fade list covers held items
  cameraMath.ts     EDIT  pure  dampTo(), springAngle() (the generic followers LockOn uses)

src/npc/
  DojoMaster.ts     EDIT        stands at anchors.masterSpot; manuals board; PatternMemory
  dojo/Disciples.ts NEW  three  six disciples (GuardBrain + Stance, like Shen and the duelists)
  dojo/SparDummy.ts NEW  three  three CombatTargets that never die (one per dojo_dummy_<i>); plate and telegraph loop on dojo_dummy_1
  dojo/lines.ts     NEW  pure   venue-tagged lines
  realm/TrailPacks.ts NEW three hydrates packs near the player through RoadFoes' bodies
  realm/RoadFoes.ts EDIT        a party may have no ambush behind it
  VillageRuntime.ts EDIT        'tidy' action; away-and-whole props leave missingOf() until the deadline

src/voxel/
  textures/         NEW  pure
    tiles.ts          draws every 16×16 tile from a seeded LCG (no Math.random)
    blockTiles.ts     block id × face (top / side / bottom) → tile id and variant mode
    atlas.ts          packs tiles into layers (GPU) and into a contact sheet (gallery, tests)
  ChunkMesher.ts    EDIT  pure  aData.y = tile code + 0.25 + variance
  ChunkMaterial.ts  EDIT  three one sampler2DArray, ~25 fragment lines, cache key bump
  dojo/             MERGED (Step 0, from school-dojo-pack; pure; not edited by M2)
  MountainDojo.ts   NEW  pure   the graded seat, the stamp through the seam, trail, landmarks
  SiteTools.ts      EDIT  pure  cutTrail moves here from WildSites (shared)
  Wilds.ts          EDIT        one more named wood (data)
  props/catalog/    EDIT        movable on two props; wine_jar; `...DOJO_PROPS` spread into PROPS (index.ts)
  Furnish.ts        EDIT        new loose placements

src/packs/
  schoolDojoPack.ts NEW         the only importer of src/voxel/dojo's compound and placement; answers the pack or null
  weaponDoorPack.ts EDIT        HeldModel gains the left-hand item, its tip / base, and the `offhand` socket (§5.4)

src/ui/
  Workbench.ts      NEW         the rune rail panel (a mouse panel, like Inventory)
  Hotbar.ts, Hud.ts, controls.ts, Tuner.ts  EDIT
src/types.ts        EDIT (locked; §10)
src/tuning.ts       EDIT        lock-on and texture sliders
```

Import rules that tests enforce: `src/sim/techniques` imports nothing outside `src/sim`;
`src/combat/techniques/*` imports rune **types** only, never `RUNES` or `FORMS` values (the
executor sees a compiled spec); `src/combat/anim` imports nothing outside itself;
`src/voxel/dojo/` is imported by `src/packs/schoolDojoPack.ts` and, for `DOJO_PROPS` alone (the
one line the pack's header prescribes), by `props/catalog/index.ts`. Nothing else imports it.
`src/combat/` and `src/player/` reach gear rigs only through `src/packs/weaponDoorPack.ts`.

---

## 5. Martial animation and heavy payoff

### 5.1 What is wrong today

- `HeldItems` parents every held group to the avatar root at `HOLD = (0.38, 1.05, −0.35)`.
  `swing(kind, side, duration)` animates `item.rotation.x / y` and `position.z / y` with one
  sine. The hand does not carry the weapon; the weapon pitches on its own.
- `PlayerAvatar` is `root → lift → lean → stance → body → {legs, skirt, torso, arms, head}`.
  Arms are single boxes on a shoulder pivot; the torso has no twist; the right arm is parked at
  `0.78 × readyBlend` "so weapons look gripped".
- Only fists set `state.strikePose` (`punchR`, `punchL`, `palm`, `kick`). For the six weapon
  classes the body does nothing during a swing.
- `ArcFx` draws one fixed 2.3 rad crescent scaled by `reach × 0.62 … 0.96`: a dagger and a
  zhanmadao get the same arc at different sizes, unrelated to where the blade went.

### 5.2 The pose layer (pure)

```ts
// src/combat/anim/pose.ts
export interface BodyPose {
  hipYaw: number;            // pelvis turn, radians (drives the legs' stance)
  waistYaw: number; waistPitch: number; waistRoll: number;   // torso over pelvis
  shoulderR: Euler3; elbowR: number; wristR: Euler3;         // wrist = the grip socket
  shoulderL: Euler3; elbowL: number; wristL: Euler3;
  offHand: 'free' | 'grip';  // 'grip': the left arm is solved to reach the shaft (reach.ts)
  legLead: number; legTrail: number; stride: number;         // step-in: lead foot forward, rear leg drives
  lift: number; crouch: number; leanFwd: number;
  headYaw: number;
}
```

A **move** is a track: keyframes of partial poses at normalised times, each with an easing, plus
four marks every move must carry:

| Mark | Meaning |
|---|---|
| `anticipate` | end of the wind-up (the body coils against the strike direction) |
| `strikeOpen` / `strikeClose` | the window in which the blade is live; the tip trail draws only here, and the driver's hit frame must fall inside it |
| `recover` | from here the pose blends back to the ready stance and the next input may cancel |

`samplePose(move, t, out)` interpolates and clamps every channel to anatomical limits
(`pose.ts` holds the table; the test drives every move through 200 samples and asserts the
limits, C¹ continuity inside a move and C⁰ continuity across a combo chain).

Timings stay the driver's: `Melee` passes its own `cadence` / `HEAVY_WINDUP` / `ART_RECOVERY`
as the move's duration, and the test asserts that each move's strike window contains the frame
on which `Melee` lands the hit for that class. **M2 changes no damage, reach, cone or cadence
number** except the payoff fields of §5.5.

### 5.3 Move sets

`moves.ts` maps each class to move ids. Every cell below is a track in `tracks.ts`; mirrored
moves share one track through `mirror(pose)`.

| Class | Light chain | Heavy | Dash art | Signature of the motion |
|---|---|---|---|---|
| Fists | jab R, cross L, palm, (kick) | Palm Strike: rear hip drives, both feet set | Flying Kick | hips square up on each punch instead of the arm alone |
| Jian | diagonal cut, backhand return, **thrust** with a step-in, finisher flick | Piercing Thrust: coil at the hip, full-body lunge, arm locked out | Dash-and-Slash | wrist leads; off hand in sword-fingers at the hip |
| Twin daggers | R, L, R, L flurry with alternating waist yaw, double cross | Cross Cut: arms open wide, scissor shut | Shadow Step | each hit is a short waist snap; ribbons on both hands |
| Dao | wide horizontal sweeps that carry through a half turn | Rising Cleave: drop low, rip upward, body rises onto the toes | Dash-and-Slash | shoulder-driven; the follow-through wraps past the hip |
| Greatsword (zhanmadao) | slow two-hand arcs, the blade dragging behind the turn | Overhead Cleave: blade over and behind the head, both hands, a step, slam, **recoil** up the arms | none | long anticipation, the whole torso goes over the top |
| Spear | two-hand thrusts with a sliding rear hand, a butt-end sweep | Sweeping Arc: the shaft swings 160° at hip height | Lunge | rear hand drives, front hand guides (`offHand: 'grip'`) |
| Bo staff | figure-eight **spin** between strikes, end-over-end strikes L and R | Ground Pound: plant, **vault**, overhead slam | Vault Kick | the staff turns about its middle: wrist roll carries whole turns |

A staff spin is the one move whose wrist channel is unbounded (whole turns); the sampler keeps
it as an angle in turns and the continuity test compares it modulo 2π.

### 5.4 Avatar and held items

`PlayerAvatar` (edit):

- A `waist` pivot between pelvis and torso (`waistYaw / Pitch / Roll`). `hinges.waist` keeps
  pointing at the torso group, so worn looks are unaffected.
- Each arm becomes upper arm + forearm on an elbow pivot (decision 3). `handR` / a new `handL`
  move to the forearm's end; each holds a `grip` socket whose rotation is the pose's wrist.
- `applyPose(pose, weight)` blends the sampled pose over the locomotion pose: full weight from
  `anticipate` to `recover`, eased in and out over 60 ms. Locomotion keeps the legs unless the
  move sets `stride`. The contract "`root.rotation.y` is body yaw only" is unchanged.
- `reach.ts` solves the off arm when `offHand === 'grip'`: shoulder and elbow angles that put
  `handL` on the held model's own **`offhand` socket** (below). The pure solver takes the
  target point in the shoulder's space and is tested without three.js. Out of reach, it points
  the arm at the socket and stops; it never stretches a bone. A weapon that authors no `offhand`
  socket is never given `offHand: 'grip'` (a test walks every class's held model).

**The held-weapon seam** (`src/packs/weaponDoorPack.ts`, edit). Today `held(key)` wraps a
`GearRig` in `heldGroup(rig)`, which puts the left item of a pair a fixed `handSpan` beside the
right one inside **one** group, and returns only the right item's `tip` / `base`. The rig
already carries everything the animation needs (`rig.left`; sockets `L:tip`, `L:base`,
`offhand`), so the seam exposes it:

```ts
export interface HeldModel {
  /** Right-hand item (`rig.right`): mounts to handR.grip. Points along -Z, pitched by `rotation.x` alone. */
  group: THREE.Group;
  /** Left-hand item of a pair (`rig.left`), or null: mounts to handL.grip. */
  leftGroup: THREE.Group | null;
  muzzle: THREE.Object3D | null;
  /** The ends of the right blade, for trails. */
  tip: THREE.Object3D | null;
  base: THREE.Object3D | null;
  /** The ends of the left blade (`L:tip`, `L:base`), or null. */
  leftTip: THREE.Object3D | null;
  leftBase: THREE.Object3D | null;
  /** Where the off hand holds a two-handed weapon (the authored `offhand` socket), or null. */
  offhand: THREE.Object3D | null;
  update(time: number): void;
}
```

For a single item nothing changes: `group` is what it is today. For a pair the seam stops
using the combined `heldGroup` and hands back the two items separately, each aimed as today.
`combat/` still never imports `src/voxel/gear`; the seam stays the only importer.

`HeldItems` (edit): `group` is parented to `handR.grip`; a pair's `leftGroup` to `handL.grip`,
so twin daggers follow both wrists and draw **two** tip trails (`tip` / `base` and `leftTip` /
`leftBase`). `swing()` becomes `play(moveId, duration)` and forwards to the avatar;
the item keeps only the pack's secondary motion (`HeldModel.update`). `HeldModel`'s contract
("points along −Z, pitched up by `rotation.x` alone") still holds inside each socket. `tip()`
and `muzzle()` keep returning world positions, now of the animated weapon. The near-camera fade
(`kids[i] !== lift`) is replaced by an explicit list of materials that includes held items, since
they now live under `lift`.

First person / over-the-shoulder aim for launchers is the one case that keeps a fixed hold: a
launcher's grip socket is aimed along the camera ray so rockets keep leaving the muzzle where
the crosshair says.

### 5.5 Ribbons and payoff

**Tip trail** (`TipTrail.ts`): while a move's strike window is open, each frame samples the held
model's `base` and `tip` socket world positions into a 16-sample ring and draws the strip
between successive pairs, additive, brightest at the newest edge, fading over 0.14 s. Two
pooled strips, one per hand (the left one reads `leftBase` / `leftTip`) = at most 2 draw calls,
0 when nothing swings. Because the samples
are the sockets, a dagger's ribbon is a hand's width and a zhanmadao's is the length of the
blade, and it bends exactly where the wrist turned. Fists and kicks have no sockets and keep
the crescent.

**Crescent** (`ArcFx`): `ArcSpawn` gains `arc` (radians, from the class cone or the technique's
spread) and `band` (inner / outer radius). The geometry stays one unit strip; the vertex shader
bends it by `uArc`, so no per-weapon geometry. Pool 5 → 8.

**Payoff data** on `ArtStats`:

```ts
fx?: {
  vault?: number;                    // upward speed given to the player at wind-up (Ground Pound)
  rings?: number;                    // shockwave rings, staggered 60 ms, radius from art.reach
  dust?: number;                     // dust puffs around the impact, on the ground the art struck
  pop?: number;                      // extra upward impulse on everything hit (added to `lift`)
  launch?: { lift: number; hang: number };   // sends a target up and holds it for `hang` s (juggle opener)
  quake?: number;                    // added screen shake
  scuff?: boolean;                   // a scorch decal on the ground (power 0: no block is touched)
}
```

| Art | Today | M2 `fx` |
|---|---|---|
| Bo staff **Ground Pound** | ring r 3, one `shockwave`, one dust burst | `vault 4.2` (a hop of about 0.35 voxel during the wind-up), `rings 2`, `dust 10` in a circle, `pop 2` on top of `lift 5`, `quake`, `scuff` |
| Dao **Rising Cleave** | cone, `lift 7` | `launch { lift 9, hang 0.35 }`, a vertical tip trail, `dust 3` under the target |
| Zhanmadao **Overhead Cleave** | finisher weight, knock 12 | `rings 1`, `dust 14` in a forward fan, `quake` (largest in the game short of a rocket), `scuff`, and the recoil keyframes |
| Spear **Sweeping Arc** | 160° cone | trail across the whole sweep, `dust 6` along the arc |
| Jian **Piercing Thrust** | narrow cone | a straight lance ribbon to full reach, `quake` small |
| Twin daggers **Cross Cut** | 2 hits | two crossing ribbons, hit-stop on the second |
| Fists **Palm Strike** | cone | `rings 1` at chest height, `pop 1` |

`Melee.landArt` reads `fx` in one block (rings, dust, pop, launch, quake, scuff in that order).
Adding an art is adding a row of data.

**Air juggle** (decision 4). `impact.ts` gains `juggleLift(hitsInAir) = JUGGLE.relift × JUGGLE.decay^hitsInAir`
with `relift 3.2`, `decay 0.7`, at most `maxHits 4` per airtime. A target reports `airborne`
(an optional field on `CombatTarget`); when `Melee.strike` hits an airborne target it replaces
the hit's own `lift` with `juggleLift`. A launched target's `hang` is a short gravity pause at
the top. The rules, all in the README under "Air juggle":

- **Four hits at most** per airtime; the fifth hit lands as an ordinary blow and the target
  falls.
- **Boss and master immunity.** The Stone Guardian, Master Shen and the senior disciples never
  report `airborne` and ignore `launch`. How much of an ordinary hit's `lift` each enemy takes
  stays that enemy's own rule, as today.
- **Ceiling-safe.** `impact.ts` gains the pure `clampLift(lift, headroom)`: the upward speed is
  capped so the rise ends at least 0.25 voxel below the first solid voxel above the target's
  head (`headroom` is measured by the caller from the target's column, up to 8 voxels; open sky
  means no cap). Every `launch`, `pop` and re-lift goes through it, and `hang` is skipped when
  the cap bit. A juggle indoors (an inn, the Technique Hall) is lower, never wedged into a roof.
  Test: for every headroom from 0 to 8 the peak of the arc stays under the ceiling.

---

## 6. Mountain Forest Dojo and Schools

### 6.1 The site

The compound is **one blueprint**, the pack's `cloud_crane_mountain_dojo` (§6.2): 45 × 39 in plan
and 32 high, drawn facing south, and it carries its own hillside. In its local space (+X east,
+Z south, y 0 the gate plaza's floor layer):

```
       x 0          19 20                 40 41 44
  z 0  +--------------+---------------------+----+
       | Technique    |    training yard    |    |     feet: hall 9, yard 7
       | Hall 17 x 23 |   Yin-Yang ring     |pav.|
       | (east front) |      21 x 19        |    |
 z 22  |  south door  +---- balustrade -----+----+
       +----- || -----+   |  broad steps |  beds      feet 7 down to 1
       | Meditation   |pool|   11 wide   |
       | Terrace      |    |             |            feet 9
 z 38  +--------------+----+--- gate ----+-------+    feet 1, socket S30
```

Feet heights: **gate 1 → yard 7 → hall and terrace 9**; the crown roof's peak is layer **31**.
Everything under a floor is solid in the blueprint and everything above one is carved to the
sky, so the plot is cut into a slope rather than perched on it: the land to its north and west
may rise, the south looks out. M2 therefore builds **no terraces and no grand stair of its
own**. `MountainDojo.ts` grades one 45 × 39 seat, stamps the compound and runs the trail to its
gate.

Sampled from `realmTerrain(768, 384)` in the planning container: Emerald Hollow's ridge stands
30–40 voxels high at x 230–240 for z 100–215 and falls eastward to the valley floor (y 8–9) by
x 272; south of z 190 the ground between the seat and the Trade Road is flat (y 7–9). The road
passes from Ridge Foot Bend (232, 262) to the Border Stone (300, 250).

```
MOUNTAIN_DOJO = { name: 'Cloud-Crane Mountain Dojo', origin: { x: 248, z: 149 }, rotation: 0 }   // origin.y is read from the terrain
```

| Piece | Where (planned; the test reads the real numbers) | Notes |
|---|---|---|
| Footprint | x 248–292, z 149–187, centre about (270, 168), rotation 0 (gate south, toward the road) | every voxel at x ≥ 240: clear of Emerald's core |
| `origin.y` | the terrain height under the gate socket (S30, world (278, 187)): **8** in the sample | gate feet 9, yard feet 15, hall and terrace feet 17 |
| Roof peak | `origin.y + 31` = **39** | `sizeY − 4` is 60: 21 voxels to spare |
| Uphill cut (west and north edges) | the hill stands up to 13 above the hall floor at the west edge | a stepped rock batter, 2 up per 1 out, inside a collar at most 8 wide (never west of x 240) |
| Downhill face (east edge) | the yard's own solid ground stands about 6 above the valley floor | a rubble apron 4 wide against it, so the podium does not read as a box |
| Under the plot | any column lower than `origin.y` is filled with stone up to it | none in the sample (the lowest ground under the footprint is 8) |
| Trail | Trade Road near (270, 255) → the cell south of `anchors.gateEntry` (world (278, 188)) | `cutTrail`, about 70 voxels over level ground, two easy bends through the wood; the climb itself is the compound's own steps |
| Crane-Pine Wood | centre (274, 222), radius 40 | a named wood in `plantWilds`' `woods` option; the trail runs through it; it stops short of the gate plaza |

Sampled cost of that seat: about 2,900 voxels cut. Sliding the plot 8 east halves the cut but
lifts the whole yard clear of the hill; 4 west doubles it. The origin is data; the tests below
hold wherever it sits.

Constraints, each a test in `tests/mountainDojo.test.ts`:

- **Nothing is written at x ≤ 236 with z ≤ 240.** C5 leaves `GOLDEN_EMERALD_CORE` and
  `GOLDEN_EMERALD_CORE_PRE_NODES` as they stand after Gate A (§9.3 re-records the first of the
  two in A3 for a different reason, and says so); C5 re-records `GOLDEN_WORLD` only, and only
  for voxels inside the seat's collar, the trail and the wood. `tests/worldGolden.test.ts`
  proves the core is byte-identical across C5.
- The seat, the wood and the trail keep clear of the road footprint, the river, the Hollow Moon
  Shrine (330, 110), the Wolf Den (300, 320) and both towns' rectangles; they are added to the
  `avoid` list the wild sites already take.
- `origin.y` and the collar's heights are read from the terrain, not typed; the roof peak
  (`origin.y + 31`) stays well under `world.sizeY − 4` (asserted with at least 8 to spare).
- No terrain overhangs the plot: after grading, the collar's batter never leans inward over
  the footprint, and no collar voxel floats.
- A pathfinder test walks trail head → `gateEntry` → the steps → `sparringCenter` → each
  `dummySpots[i]` → the hall's centre door → `workbenchSpot` → `masterSpot` → each
  `discipleSpots[i]` → the hall's terrace door → `steleSpot` → `meditationSpot`. (The pack's own
  suite checks the anchors in the blueprint; this one proves the walk in the world, after
  grading.)
- The spacious standard holds as built: the pack's doorways are 3 × 4 and 4 × 5, its four
  areas are at least six high and the nave nine (its own suite asserts both); the world test
  re-measures the doorways and the nave after the stamp.
- Generation stays deterministic and ends in `world.seal()`; the compound registers one prefab,
  `Cloud-Crane Mountain Dojo`.
- Glow: the stamped compound holds at most `DOJO_GLOW_BUDGET` (48) halo voxels, counted in the
  world inside the footprint, under its own line of the split budget (Step 0, §11).

`src/types.ts` landmarks gain `mountainDojo: { origin, rotation, anchors, ring }`: `anchors` are
the pack's eight, in world space, exactly as `placeDojo` returns them (`gateEntry`,
`masterSpot`, `discipleSpots[4]`, `dummySpots[3]`, `workbenchSpot`, `steleSpot`,
`meditationSpot`, `sparringCenter`); `ring` is the world box of the `courtyard` area (the
21 × 19 Yin-Yang ring, level and open to the sky). The shape is declared in `types.ts` structurally, so that file
imports nothing from the pack.

### 6.2 The compound and the `school-dojo-pack` seam

What the pack exports (`src/voxel/dojo/index.ts` at cbce179; pure, three.js-free, and it
registers nothing by itself):

| Export | What it is |
|---|---|
| `getDojo(): DojoBlueprint` | the compound, built once. A `PrefabBlueprint` (`id: 'cloud_crane_mountain_dojo'`, footprint `XL_45x39`, dims 45 × 39 × 32, `placement: 'surface'`, `category: 'sect'`, one socket `S30`) plus `anchors`, `areas` (`gate`, `courtyard`, `hall`, `terrace`), `doorPlacements` and `propPlacements` |
| `stampDojo(world, origin, rotation, palette?)` | writes it through `stampBlueprint` and returns `{ stamp, anchors, doors, props }` in world space. Registering the stamp is the caller's. Throws a `RangeError` if it does not fit |
| `placeDojo(dojo, origin, rotation)` | the same world-space anchors, doors and props without writing a voxel |
| `DOJO_PROPS` | two micro-props: `technique_workbench` (Technique Rune Workbench, 15 × 13 × 9 cells) and `technique_stele` (Technique Stele, 14 × 16 × 7 cells), both emissive |
| `RUNE_SLOTS` | the centres of the workbench's five rune slots on its top, in prop cells: the far one first, then clockwise |
| `DOJO_GLOW_BUDGET` | 48 |
| `doorPlacements` | four `lacquer_pavilion_door`s: `hall_front_centre` (3 × 4), `hall_front_north` and `hall_front_south` (4 × 5) on the hall's east front, `hall_terrace` (3 × 4) in its south wall |
| `propPlacements` | tagged furniture: `technique_workbench`; five `scroll_bookshelf` (`scroll_wall`); four `meditation_mat` (`disciple_mat`); two `bonsai_stand` (`dais`); a `tea_table_set`; three `training_dummy` (`dojo_dummy_0/1/2`); three `weapon_rack`; two `stone_garden_lantern`; `technique_stele`; a terrace `meditation_mat` |

```ts
// src/packs/schoolDojoPack.ts — the ONLY importer of the pack's compound and placement
export interface SchoolDojoPack {
  blueprint(): DojoBlueprint;                                  // getDojo()
  stamp(world: VoxelWorld, origin: Vec3i, rotation: Rotation, palette?: PaletteSource): PlacedDojo & { stamp: PrefabStamp };   // stampDojo()
  place(origin: Vec3i, rotation: Rotation): PlacedDojo;        // placeDojo(getDojo(), …)
  readonly props: readonly MicroPropDef[];                     // DOJO_PROPS
  readonly runeSlots: readonly (readonly [number, number])[];  // RUNE_SLOTS
  readonly glowBudget: number;                                 // DOJO_GLOW_BUDGET
}
/** The pack, or null: the game then stamps the catalog fallback. */
export function schoolDojoPack(): SchoolDojoPack | null;
```

`MountainDojo.ts` with the pack:

1. grades the seat (§6.1) and calls `pack.stamp(world, origin, 0)`. No palette: the compound
   stands as drawn, which is the school's look. (The `cloud_crane` palette theme of revision 1
   is dropped.)
2. `registerStamp(registry, world, stamp, 'Cloud-Crane Mountain Dojo')`;
3. hands `doors` to `DoorField` and `props` to `PropField`, keeping each prop's `tag` (the
   runtime finds the workbench, the stele and each dummy by tag, never by position);
4. publishes `landmarks.mountainDojo` from `anchors` and the `courtyard` area.

The two prop definitions reach the prop catalog the way the pack's header prescribes: one line
in `props/catalog/index.ts` spreads `DOJO_PROPS` into `PROPS`. `src/voxel/dojo/props.ts` imports
nothing from the catalog, so there is no cycle, and the gallery script's own catalog patch then
stands down by itself (it skips a catalog that already names `DOJO_PROPS`).

**Fallback, only when the seam answers null** (the pack removed or failing its own suite; a
stub exercises it in `tests/packs.test.ts`): `MountainDojo.ts` stamps `sect_mountain_gate`,
`sword_testing_arena` and `noble_banquet_hall` from the existing catalog on the same seat, sets
the workbench in the hall, three `training_dummy`s along the arena's north side and the stele
outside the hall's south wall, and fills the **same** `landmarks.mountainDojo` shape from fixed
offsets. Everything downstream reads anchors only, so nothing else knows which compound stands.
The fallback is not tuned for looks; it exists so that no later step depends on the pack's
internals.

Step 0 carries one fix to the pack's gallery script if it is touched:
`scripts/dojo-gallery.mjs` line 299 at cbce179 (the brief cites 298) compares
`path.normalize(id.split('?')[0]) !== CATALOG` case-sensitively, which never matches on a
Windows drive whose letter case differs. The one-line fix is
`path.normalize(id.split('?')[0]).toLowerCase() !== CATALOG.toLowerCase()`.

### 6.3 Trail packs

"Beast-infested" without touching the economy: `src/sim/world/trailPacks.ts` holds a table of
three packs on the trail and, per pack, `clearedDay`.

| Pack | Where on the trail | Who |
|---|---|---|
| Lower wood | one third of the way | 3 wolves |
| The middle bend | half way | 1 spirit boar |
| Below the gate | the last bend, 20 voxels short of the gate plaza | 2 wolves and 1 boar |

`TrailPacks.ts` puts a pack on the ground when the player is within 60 voxels and the pack is
due (`day − clearedDay ≥ 3`), through `RoadFoes`' existing bodies, stats (`FOES.wolf`,
`FOES.boar`) and `FoeBrain` (`melee`, `charger`), with `errand: 'fight'` and no cart or ambush
behind it. It draws from the same live-foe budget as ambushes, and an ambush has priority.
Killing the last member reports `packCleared(i, day)`. A kill pays whatever a road foe's kill
pays today (M2 adds no XP source). **A clear is worth Cloud-Crane standing only to a member of
the school**: `packCleared` awards +2 when `player.schools.cloud_crane` exists, once per pack
per respawn cycle; for anyone else it records the clear and awards nothing, and nothing is
banked for a later joining. Nothing is dropped. Nobody
embodies a pack when the player is away, and nothing waits on one, so there is no headless case.

### 6.4 Schools

```ts
// src/sim/world/schools.ts
export const SCHOOLS = {
  cloud_crane: {
    name: 'Cloud-Crane Martial School', master: 'Master Shen', seat: 'mountain_dojo',
    ranks: [
      { id: 'outer', name: 'Outer Disciple', standing: 0,   capacity: 6,  manual: 'crane_1' },
      { id: 'inner', name: 'Inner Disciple', standing: 40,  capacity: 8,  manual: 'crane_2' },
      { id: 'core',  name: 'Core Disciple',  standing: 120, capacity: 10, manual: 'crane_3' },
    ],
  },
} as const;

// WorldState.player.schools[schoolId]
interface Membership { joinedDay: number; standing: number; rank: 0 | 1 | 2; sparDay: Record<string, number>; manuals: string[]; }
```

- **Joining.** Talk to the senior disciple at `anchors.gateEntry`: an entry bout, first to one
  touch, fought in the Yin-Yang ring (decision 6). Membership starts at Outer Disciple.
- **Standing** is earned, each once per sim day per source, following `sparWinDay`'s precedent:
  a spar won against a disciple (+3 outer, +6 senior), against Master Shen (+12), a Counter
  Clash landed during a spar (+1, at most 3 a bout), a trail pack cleared (+2). **Every source
  requires membership**: `addStanding` is a no-op for a non-member, so nothing earned before
  joining counts (§6.3). It is never spent and never falls in M2.
- **Manuals** are read at the **one Technique Stele**, which stands on the Waterfall Meditation
  Terrace outside the hall's south door (`anchors.steleSpot`; the prop tagged
  `technique_stele`). `E` there lists every manual the player's rank has unlocked: the ones
  already read are marked, and choosing an unread one calls `learnRune` for each rune it holds.
  A non-member is told to see the disciple at the gate.

  | Manual | Rank | Runes |
  |---|---|---|
  | *Crane Opens Its Wings* | Outer | Slash, Thrust, Forward, Force, Scale |
  | *Cloud Hands* | Inner | Bolt, Wave, Pierce, Split, Wind, Speed |
  | *Nine Heavens Feather* | Core | Shield, Step, Orbit, Charge, Lightning, Flame, Ward, Linger, Overcharge |

- **The three existing skills** are still taught by martial level (`cfg.skillLevels`), at the
  town branch or the mountain dojo, exactly as now; they arrive as forms (§7.4) placed in
  C / V / Q. A player who never joins the school keeps today's game.
- **Room for more schools:** everything is keyed by school id; a second school is a table row,
  a seat landmark and its manuals. Nothing in M2 reads `cloud_crane` by name outside the table,
  the dojo's lines and the landmark.

`WorldBridge` exposes `joinSchool`, `schoolSpar(opponent, won, counters)`, `readManual`; each is
an `ActionResult` with a reason string, like the forge and the market.

### 6.5 The people

Everyone stands on the pack's anchors (`landmarks.mountainDojo.anchors`):

- **Master Shen** (`DojoMaster.ts`, edit): on the dais of the Technique Hall at `masterSpot`,
  facing the hall's front doors. His bout is today's (four touches, `GuardBrain(99)`,
  `Stance`), plus intent glyphs and the pattern memory of §7.7; it is fought in the Yin-Yang
  ring (both walk to `sparringCenter`; the ring's box is `landmarks.mountainDojo.ring`). His
  board lists the spar, the skills by martial level and, for members, "Read the stele" with the
  next rank's requirement.
- **Disciples** (`dojo/Disciples.ts`): four outer and two senior, each with one weapon class so
  the yard teaches the player to read classes (staff, jian, spear, twin daggers; seniors: dao,
  greatsword). They share `GuardBrain` and `Stance` with Shen and the duelists and spar to
  three touches in the ring. Idle, the four outer disciples sit the alcove mats at
  `discipleSpots[0..3]` or drill at the outer dummies (`dummySpots[0]` and `dummySpots[2]`; the
  centre dummy is left to the player, §7.8). One senior keeps the gate at `gateEntry` (the
  entry bout); the other stands at the ring's edge. They exist while the player is within the
  dojo's hydration radius, as wild-site garrisons do.
- **The town branch**: one senior disciple at Emerald Hollow's `dojoCenter` takes Shen's old
  spot, board and first lesson (decision 2).
- None of them is a town villager or a social-engine person in M2. Their lines come from
  `dojo/lines.ts`, each tagged with a venue (`dojo_gate`, `dojo_court`, `dojo_hall`,
  `dojo_terrace`, and the town branch's existing venue); a test rejects a dojo line that names
  a town-only place, a hall line that speaks of the open sky, or an untagged line.

---

## 7. Technique Workbench, executor and counters

### 7.1 Shape of the whole thing

```
 runes (data) ──► grammar ──► compile (left fold) ──► TechniqueSpec ──► TechniqueExecutor ──► existing primitives
   src/sim/techniques (pure)                              plain data        src/combat/techniques (three)
                         └──► cost (qi, strain, cooldown, capacity)         projectiles.spawn · hitVolume · fx · voxel.chip
```

The executor never sees a rune. The workbench never sees the executor. A new rune is a table
row; a new behaviour is one new primitive that every recipe can then use.

### 7.2 The 20 starter runes

| Family | Rune | What it contributes | Weight |
|---|---|---|---|
| **Shape** (exactly one, first) | Slash | cone, wide (110°), melee reach, medium weight | 2 |
| | Thrust | cone, narrow (30°), long reach, stop-hit speed | 2 |
| | Bolt | projectile orb, straight, 28 range | 2 |
| | Wave | ring on the ground around the caster, radius 4 | 3 |
| | Shield | guard: a ward in front of the caster for 1.2 s that soaks hits as Strain | 2 |
| | Step | dash: a 5-voxel blink along the aim; strikes what it passes | 2 |
| **Motion** (up to two) | Forward | the shape travels: a Slash becomes a flying crescent, a Thrust a lance, a Wave a rolling front | 1 |
| | Pierce | passes through targets (and through a raised block) | 1 |
| | Split | +2 emissions fanned ±18°, each at 55 % damage | 2 |
| | Orbit | the emission circles the caster (1.5 turns, radius 3) instead of leaving | 2 |
| | Charge | a longer wind-up (+0.35 s); with a ground shape the caster rises and dives | 2 |
| **Intent** (at most one) | Force | knock ×1.6, lift, the only intent that can chip blocks (`techniqueForce`) | 1 |
| | Lightning | chains to 2 more targets within 5 at 50 %; fastest wind-up | 2 |
| | Wind | pulls targets toward the strike line; +30 % travel speed | 1 |
| | Flame | burn: 20 % of the hit again over 3 s | 2 |
| | Ward | the technique also shields the caster: 40 % of its damage as a ward for 2 s | 2 |
| **Amplifier** (up to two) | Scale | size ×1.35 (cone reach, ring radius, orb radius) | 1 |
| | Speed | wind-up and travel time ×0.7, cooldown ×0.85 | 1 |
| | Linger | the hit volume stays 1.5 s, ticking 3 times at 30 % | 2 |
| | Overcharge | damage ×1.5, Qi ×1.6, +12 Strain | 3 |

Numbers above are starting values; they are tuned in C1 against the parity test (§7.4) and a
sustained-damage bound: the test asserts that no valid recipe within capacity 10 beats the best
M1 weapon class's `sustainedDamage` by more than a stated factor, so the workbench cannot
out-damage the armoury by accident.

### 7.3 Grammar, compile and cost

`validate(recipe)`:

- 2 to 5 runes; rune 1 is a Shape and is the only Shape;
- at most 2 Motion, 1 Intent, 2 Amplifier; no rune twice;
- a small exclusion table for pairs with no meaning (`Shield + Split`, `Step + Orbit`, …), each
  with its own reason string for the panel;
- total weight ≤ the caster's **capacity** (6 without a school, then by rank).

`compile(recipe)` starts from the Shape's base spec and folds each later rune's `ops` over it,
left to right. An op is data: `{ op: 'mul' | 'add' | 'set' | 'max', path, value }` or one of a
closed set of structural ops (`travel`, `fan`, `orbit`, `rider`). The result:

```ts
export interface TechniqueSpec {
  key: string;                 // canonical recipe key, e.g. "slash>forward>pierce"
  name: string;                // a form's name, else composed from rune words: "Piercing Lightning Lance"
  program: 'none' | 'lunge' | 'rise-dive' | 'blink';
  delivery: 'cone' | 'ring' | 'projectile' | 'guard' | 'dash';
  emit: { count: number; fanDeg: number; speed: number; range: number; radius: number; coneDeg: number;
          pierce: boolean; orbit: { radius: number; turns: number } | null; ticks: number; tickEvery: number };
  hit: { damage: number; strain: number; knock: number; lift: number; weight: Weight };
  riders: Rider[];             // { k: 'chain', n, frac } | { k: 'pull', v } | { k: 'burn', frac, seconds } | { k: 'ward', frac, seconds } | { k: 'stagger', seconds } | { k: 'linger', seconds }
  windup: number; recovery: number;
  qi: number; strain: number; cooldown: number;
  intent: MartialIntent | null;          // what this technique IS (what a master reads)
  answers: readonly MartialIntent[];     // what it counters
  blockPower: 'techniqueForce' | 'techniqueQi';
  look: { element: Element; color: number; sound: string };
}
```

Order (decision 5): because it is a fold, order is part of the recipe and of its key. In v1 the
pairs that give a different spec when swapped are exactly those where an `add` and a `mul` meet
on one field; the list is short and is a test fixture:

| Recipe fragment | Result |
|---|---|
| Split, then Scale | three full-size emissions |
| Scale, then Split | one large emission flanked by two of base size |
| Linger, then Overcharge | the ticks are overcharged too |
| Overcharge, then Linger | only the first hit is |

`cost.ts`: `qi = round(shape.qi × Π rune.qiMul)`, `strain = Σ rune.strain`,
`cooldown = shape.cooldown × Π rune.cdMul`, all clamped to stated ranges. **Strain** is the
caster's own guard gauge (the single defensive gauge from M1): casting loads it through
`Stance`'s existing path, so an overcharged build leaves the guard thin; a cast that would break
the guard is refused with a toast. The panel shows Qi, Strain, cooldown and weight live.

### 7.4 Forms, and today's three skills

A **form** is `{ id, name, school, recipe, trim? }`: a recipe with a name, taught by a manual or
a master, optionally with a short list of extra ops (`trim`) applied after the fold. Forms are
how a school's signature techniques, and later a boss's, differ from what the same runes give
anyone.

| Form | Recipe | Must equal today (`Skills.ts`) |
|---|---|---|
| Qi Shockwave Slam | Wave · Charge · Force | Qi 30, cooldown 6; rise-dive; radial falloff, knock and `BLOCK_POWER.slam` ring of radius 2 |
| Crescent Sword Wave | Slash · Forward · Pierce | Qi 20, cooldown 2.5; `kind: 'wave'` projectile, piercing |
| Thunder Palm | Thrust · Lightning | Qi 15, cooldown 4; cone hit and forked ribbons |

`tests/techniques.test.ts` has a **parity block**: the three compiled specs are compared field
by field with constants copied from `Skills.ts` as it stands on a083a6c. The executor lands
behind the old code (C2), the parity block and a frame-stepped comparison of damage dealt to a
dummy go green, and only then are `startSlam`, `fireWave` and `firePalm` deleted (C3). If the
rune tables cannot hit a number exactly, the form's `trim` carries the difference, in data.

Reserved for M3: `forms.ts` carries ids with `school: 'boss'` and no recipe players can reach;
`RuneDef.source` already admits `'boss'`; `learnRune(id, source)` takes
`{ k: 'manual', school } | { k: 'master', school } | { k: 'scroll', item }`. M2 ships no boss
rune, and no UI string mentions one.

### 7.5 The executor

`TechniqueExecutor.cast(spec)` runs one small state machine for every technique:

```
windup (spec.windup; the caster plays the cast move; telegraph-free for the player)
  → program   none | lunge(distance) | rise-dive(height) | blink(distance)
  → release   delivery: cone | ring | projectile×count | guard | dash
                each hit → hitVolume test → target.takeDamage({ weight, strain, impulse, source: 'player' })
                         → riders in spec order (chain, pull, burn, ward, stagger, linger)
                         → counterMath.clash(...) (§7.6)
                blocks  → ctx.voxel.chip(...) with BLOCK_POWER[spec.blockPower] (rings and dashes on the ground only)
  → recover   (spec.recovery), cooldown starts
```

- The primitives are the ones the game already has: `projectiles.spawn` (kinds `wave`, `orb`),
  the cone / ring tests lifted from `Melee.strike` into pure `hitVolume.ts`, `fx.shockwave /
  burst / flash`, `ArcFx`, `ctx.voxel.chip`, `ctx.voxel.loose.slam`.
- 4 programs + 5 deliveries + 6 riders = 15 small functions, each written once. The valid
  recipes number in the tens of thousands; none has code of its own.
- **The rule is enforced:** `tests/techniqueExecutor.test.ts` reads the four files in
  `src/combat/techniques/` and fails if any `RuneId` or form id appears as a string literal, or
  if they import a value from `src/sim/techniques`.
- The timeline is pure and testable without three.js: `planCast(spec)` returns the list of
  timed steps the executor will run; the tests check it for every valid recipe (a soak; §12).
- `Skills.ts` shrinks to the shell: keys, slot lookup, Qi and cooldown checks, the `'skill'`
  event, `GameState.skills` (`unlocked[i]` = slot i holds a recipe).

### 7.6 Readable counters

```ts
export type MartialIntent = 'heavy_smash' | 'rushing_lunge' | 'qi_projectile' | 'sweeping_flurry';
```

**Enemy arts carry an intent** (one field in each brain's stats table; the telegraph shows it):

| Who | Art | Intent |
|---|---|---|
| Guards, Master Shen, disciples, duelists | thrust | Rushing Lunge |
| | bolt | Qi Projectile |
| | heavy overhead | Heavy Smash |
| Bandits | strike chain | Sweeping Flurry |
| Wolves, boar | bite, charge | Rushing Lunge |
| Acolytes, elder | orb volley | Qi Projectile |
| | Ground Rune | Heavy Smash |
| Stone Guardian | slam / sweep / orbs | Heavy Smash / Sweeping Flurry / Qi Projectile |

`telegraph(ctx, pos, kind, { intent })` draws a small glyph above the existing flare (fist,
arrow, orb, crescent). The colour rule is untouched: white-gold = parryable, crimson = heavy,
gold = Perfect Parry only.

**What answers what** (`intents.ts`; a technique's `answers` is its Shape's row plus its Intent
rune's):

| Rune | Answers | Reads as |
|---|---|---|
| Thrust | Heavy Smash | a stop-hit into the wind-up |
| Step | Heavy Smash, Rushing Lunge | not being there |
| Wave | Rushing Lunge | the ground goes out from under the rush |
| Slash | Qi Projectile | cutting the orb |
| Shield | Qi Projectile, Sweeping Flurry | a brace |
| Bolt | Sweeping Flurry | out-ranging the flurry |
| Force / Lightning / Wind / Ward | + Rushing Lunge / + Heavy Smash / + Sweeping Flurry / + Qi Projectile | |

**Counter Clash.** An enemy art is *open* from the start of its telegraph until
`COUNTER.grace` (0.15 s) after it releases, and only for the target it is aimed at. The
executor learns that through two optional members of `CombatTarget` (`src/types.ts`), so it
never asks what kind of enemy it hit:

```ts
export interface CombatTarget {
  // … existing members …
  /** The art this target has open right now, or null. `aimAtPlayer` is false when it is thrown at somebody else. */
  openArt?: () => { intent: MartialIntent; aimAtPlayer: boolean } | null;
  /** Cancel the open art (it deals no damage and no Strain) and stagger for `staggerSec`. */
  cancelArt?: (staggerSec: number) => void;
}
```

Every fighter that telegraphs implements both from the state it already keeps (the guards'
`GuardIntent`, a road foe's `FoeIntent`, the Guardian's phase, a duelist's and a disciple's
brain): `openArt` is a read of that state and `cancelArt` is the fighter's existing parry
stagger with the pending strike dropped. A target without them (a villager, a cart, a dummy
that is not telegraphing) simply cannot be Counter-Clashed. `TechniqueExecutor` resolves an
offensive clash in one place, with no per-enemy branch:

```ts
const open = target.openArt?.();
if (open?.aimAtPlayer && spec.answers.includes(open.intent) && target.cancelArt) { /* clash */ }
```

`MartialIntent` is a type in `src/sim/techniques/intents.ts`; `src/types.ts` imports it as a
type only, as it already does `Weight` from `combat/impact`. If a technique whose `answers` includes the art's intent connects with that enemy
while the art is open (for Shield and Step: is active when the art would land), then:

- the art is cancelled through `target.cancelArt(IMPACT.parryStagger)` (no damage, no Strain);
- the enemy is staggered for that long;
- the technique's damage is multiplied by the **counter chain**: ×1.5, +0.25 for each further
  Counter Clash within 6 s, capped at ×2.5; the chain resets on timeout or when the player is hit;
- `IMPACT.counter` gives the hit-stop (0.14 s) and shake; a jade-white ring flash and a
  "COUNTER ×1.75" readout by the reticle. It is the existing `CLASH` branch in
  `combat/index.ts strikePlayer`, extended: a plain clash (two blows meeting inside
  `clashWindow`) stays as it is.

Perfect Parry is unchanged and separate: it answers any white-gold art with the shield; a
Counter Clash answers a specific art with a specific technique, and is the only one of the two
that works on crimson arts.

### 7.7 Counter-counters

`PatternMemory` (pure, in `counterMath.ts`): the last six `(enemyIntent, playerAnswerKey)`
pairs in a ring. `reads(intent)` is true when the same answer met that intent in at least two
of its last three appearances (seniors: three of four).

A fighter who `reads` the art he is about to throw **feints**: he telegraphs it for 60 % of its
wind-up, the flare blinks twice, the glyph changes, and he throws a different art instead,
chosen by a pure function as the one whose intent is not in the player's habitual technique's
`answers` and which answers that technique's own `intent`. Then:

- the player's habitual technique fired into the feint → the fighter Counter-Clashes **the
  player** (cancel, 25 Strain, a short stagger);
- the player answers the **second** art inside its shortened window → a **chained counter**:
  two steps on the counter chain at once.

No dice: the choice is a function of the memory and of the arts the fighter owns. Spars keep
their existing seeded `GuardBrain(99)` stream for everything else. The memory belongs to the
fighter and is cleared when the bout ends.

### 7.8 The workbench

The **Technique Rune Workbench** (the prop tagged `technique_workbench`) stands **inside the
Technique Hall**, in its north wing on a stone hearth before the scroll wall. The player stands
at `anchors.workbenchSpot`, facing north. `E` there opens `src/ui/Workbench.ts`, a mouse panel
like the Inventory:

- left: the rune shelf, four columns by family, each family one colour; unknown runes are
  absent (not greyed: no undocumented mechanics);
- centre: the **rail**, five sockets, one per slot of the prop's Rune Array (`RUNE_SLOTS`: the
  far slot first, then clockwise, which is the order the rail reads left to right). Socket 1
  takes only a Shape. Drag, or double-click to append. An invalid drop is refused with the
  grammar's reason;
- right: the live readout: name, delivery in words, Qi, Strain, cooldown, weight / capacity,
  "Is: Rushing Lunge", "Answers: Heavy Smash"; a named form shows its name and its school;
- top: three tabs, `C` `V` `Q`; "Set" writes the recipe to the slot through
  `WorldBridge.setTechniqueSlot` (sim state, saved).

While the panel is open, the prop's five slots light in the socketed runes' family colours:
small additive markers placed at `pack.runeSlots` (prop cells turned into world space by the
prop's own placement), one pooled instanced mesh, 1 draw call while the panel is open and 0
otherwise. Under the fallback compound the prop is the same catalog prop, so nothing differs.

**The dummies.** The compound's three wooden dummies (`training_dummy` props tagged
`dojo_dummy_0`, `dojo_dummy_1`, `dojo_dummy_2`) stand along the **north wall of the outdoor
Yin-Yang courtyard**; the player faces each from `anchors.dummySpots[i]`. They are not beside
the workbench: from `workbenchSpot` it is about 21 voxels to the centre dummy, out through the
hall's centre door (`hall_front_centre`) and down the broad step into the yard. A slotted
technique stays slotted, so the loop is: set it at the bench, walk out, try it.

`SparDummy.ts` wraps each of the three as a `CombatTarget` that cannot die and shows damage
numbers. **The centre one, `dojo_dummy_1`, is the interactive one**: it carries the readout
plate (the last technique's total damage and Strain) and the telegraph loop. `E` on its plate
cycles what it telegraphs on a 3 s loop (nothing, or each of the four intents; its "art" deals
no damage, and it implements `openArt` / `cancelArt`, so a correct answer shows a real Counter
Clash). That is how the player learns the counter table. `dojo_dummy_0` and `dojo_dummy_2` are
plain practice targets, and are where the outer disciples drill (§6.5).

---

## 8. Block textures on ChunkMaterial

### 8.1 Constraints

0 extra draw calls, 0 extra triangles, greedy merging unchanged, every existing effect kept
(per-voxel weathering, noise patches, night tint, seams, per-vertex AO, emissive windows, the
baked lantern volume, fog and the fog curtain), palette themes still work, and the picture at
distance does not change.

### 8.2 Where the tile index comes from

`ChunkMesher`'s `Scratch.quad(corners, d, sign, id, top, ao)` already knows the block id and
whether the face is a top. It writes `aData = (emissive, variance, ao)`; `variance` is 0–0.2.
M2 writes

```
aData.y = tileCode + 0.25 + variance          tileCode = tile (0–127) | variantMode << 7   (an integer ≤ 511)
```

and the fragment shader reads `code = floor(vVoxData.y)`, `variance = fract(vVoxData.y) − 0.25`,
`tile = mod(code, 128.0)`, `mode = floor(code / 128.0)`.
The quarter offset keeps `floor` exact under interpolation; all four vertices of a quad carry
the same value because the mesher only merges equal ids. **No new attribute, no larger vertex
(0 extra vertex bytes), no change to the merge key**, so `quadCount` and the index count of
every chunk are identical to today's (asserted in `tests/voxel.test.ts` against counts recorded
before the change).

Seven bits of tile give **128 layers**, twice revision 1's 64, at no cost per vertex: the tile
table below already uses about 70 once variants are counted, and a cap of 64 would have forced
blocks to share. The packed value stays well inside a float32's exact range (511.75 needs 11
bits), and the varying is read at `highp`, which WebGL2 guarantees in fragment shaders.

`variantMode`: 0 one tile; 1 one of four **consecutive layers** by the per-cell hash the shader
already computes; 2 alternate by row (running bond for brick and masonry, offset planks);
3 hash and mirror (grass, sand, foliage, so no tile repeats visibly).

Two bounds are asserted for every block and face in `tests/blockTextures.test.ts`:

- `tile + (mode === 1 ? 3 : 0) < 128`, so a four-variant block never indexes past the last layer;
- `b.variance <= 0.5`, so `0.25 + variance` never reaches the next integer and `fract` returns
  it intact (today's largest is 0.2).

### 8.3 The tiles

`src/voxel/textures/tiles.ts` draws each 16×16 tile with a seeded LCG, the way
`cracks/atlas.ts` draws cracks. Four channels:

| Channel | Meaning |
|---|---|
| R | detail luminance; 128 = ×1.0. **Every tile's mean is 128 ± 1** |
| G | warm / cool shift, mean neutral (grain and moss variety without touching the palette) |
| B | emissive mask (only `PaperScreen` uses it: the lattice bars are dark, the panes lit) |
| A | 255 where the tile draws its own seams, so the generic `uSeam` line is suppressed there |

| Blocks | Tile | Variants |
|---|---|---|
| `WoodPlank`, `Crate` | long grain, plank seams every 4 px, nail heads; end grain on tops | 4 |
| `WoodDark`, `TrainingPost`, `PineTrunk`, `Bamboo` | darker, tighter grain; bark / nodes for the trunks | 2 each |
| `Stone`, `CaveStone` | irregular masonry blocks with mortar | 4 |
| `Cobble`, `CobbleMossy` | rounded cobbles; moss in G on the mossy one | 4 |
| `Brick` | running bond, 8 × 4 px bricks | row mode |
| `FortressStone`, `WardedWall` | large ashlar courses, chiselled edges | row mode |
| `RoofSlate`, `RoofRidge` | curved tile ribs: a half-round every 4 px with a shadow under each lip | 1 |
| `PaperScreen` | fine lattice (a 4 px grid with a doubled frame), B-channel panes | 1 |
| `Plaster`, `PlasterWarm` | faint trowel mottling and a soft stucco course line at the base of each voxel (the wainscot: see below) | 2 |
| `PlazaTile` | square pavers with a diagonal chip pattern | 2 |
| `Grass` top / side, `Dirt`, `TilledSoil` | soft blade flecks; soil crumbs; furrows | mirror mode |
| `Sand`, `RedSand`, `RedRock`, `RedRockDark` | wind ripples; strata lines on the rock | mirror mode |
| `BambooLeaves`, `PineLeaves`, `BlossomLeaves`, `Thatch` | leaf clusters; straw | mirror mode |
| `Vermilion`, `GoldTrim`, `IronBlock`, `IronOre`, `Bedrock` | lacquer sheen bands; hammered metal; ore flecks | 1–2 |
| Lantern, crystal and glow blocks, wheat, sapling, `Water`, `Barrier` | tile 0 (flat 128: no detail) | |

**The wainscot** (decision 12). A true dado, a band on only the lowest voxel of a wall, needs
the mesher to tell a wall's foot row from the rows above it, and rows that differ cannot merge:
it costs triangles. M2's default therefore keeps the zero-triangle rule: every plaster voxel
carries the course line and mottling above, which reads as panelled stucco up close and
averages away at distance. The alternative is one extra bit in the merge key for plaster side
faces whose block below is not plaster, selecting a darker dado tile; B2 measures its triangle
cost on the default realm before anyone chooses it.

`blockTiles.ts` holds `block id × {top, side, bottom} → tileCode` for all 46 ids
(`BLOCK_COUNT`); a test fails if a block id has no row.

### 8.4 On the GPU

`atlas.ts` packs the tiles as **layers of one `DataArrayTexture`** (16 × 16 × 128, RGBA8:
128 KB, about 171 KB with its mip chain), `RepeatWrapping`, `NearestFilter` magnification,
`NearestMipmapLinearFilter` minification, `generateMipmaps`. An array texture, rather than one
flat atlas image, because each layer mipmaps on its own: no bleeding between tiles, and at
distance every layer averages to its mean, which is ×1.0. Unused layers are flat 128. The same
file also packs a flat 256 × 128 contact sheet (16 × 8 tiles) for the gallery script and the
tests.

`ChunkMaterial.ts`. One line goes **before** `VOXEL_COLOR_FRAGMENT`'s `{ … }` block, at
`main()` scope, so the emissive chunk further down can read it; the rest goes inside the block:

```glsl
// in the fragment prelude, beside uNightTint:
uniform mediump sampler2DArray uTiles;  uniform float uTexel;          // 0..1, Tuner "Block texture"

// VOXEL_COLOR_FRAGMENT (spliced into main() after <color_fragment>):
float voxTileEmis = 1.0;                // HOISTED: declared outside the { } below, so it outlives the block
{
  vec3 voxCell = floor(vVoxPos - vVoxNormal * 0.5);   // existing
  float voxN = voxHash(voxCell);                       // existing
  float voxCode = floor(vVoxData.y);
  float variance = fract(vVoxData.y) - 0.25;           // was: vVoxData.y
  float voxTile = mod(voxCode, 128.0);
  float voxMode = floor(voxCode / 128.0);

  // Continuous face UV (not fract(): the sampler repeats) and ITS derivatives, taken before any
  // per-cell change below. Modes 2 and 3 make the UV jump at cell edges; implicit derivatives
  // would see that jump, pick the smallest mip for one pixel and draw a flat seam along every row.
  vec3 voxAbsN = abs(vVoxNormal);
  vec2 baseUv = voxAbsN.x > 0.5 ? vVoxPos.zy : (voxAbsN.y > 0.5 ? vVoxPos.xz : vVoxPos.xy);
  vec2 dux = dFdx(baseUv);
  vec2 duy = dFdy(baseUv);
  vec2 tuv = baseUv;
  if (voxMode == 1.0) voxTile += floor(voxN * 4.0);                           // one of four layers per cell
  else if (voxMode == 2.0) tuv.x += 0.5 * mod(floor(baseUv.y), 2.0);          // running bond: every other row shifts half a tile
  else if (voxMode == 3.0) tuv = mix(tuv, -tuv, step(0.5, vec2(voxN, voxN2))); // mirror per cell (repeat wrap makes -uv a mirror)
  vec4 voxT = textureGrad(uTiles, vec3(tuv, voxTile), dux, duy);              // WebGL2: explicit gradients

  diffuseColor.rgb = pow(diffuseColor.rgb, vec3(0.86));                       // existing lift of the dark albedos
  // NEW, exactly here: AFTER the pow, BEFORE the night tint.
  diffuseColor.rgb *= mix(1.0, voxT.r * 2.0, uTexel);
  diffuseColor.rgb += (voxT.g - 0.5) * WARM_COOL * uTexel;
  float voxLum = dot(diffuseColor.rgb, vec3(0.3, 0.5, 0.2));                  // existing: feeds uNightTint
  // … night tint, weathering, patches: unchanged …
  voxLine *= 1.0 - voxT.a * uTexel;     // the tile's own seams replace the generic one (before voxLine is applied)
  // … seam and AO: unchanged …
  voxTileEmis = mix(1.0, voxT.b * 2.0, uTexel);
}
```

and `VOXEL_EMISSIVE_FRAGMENT` multiplies its paper term by `voxTileEmis`:
`totalEmissiveRadiance += voxEmis * max(vVoxData.x, 0.0) * uEmissive * (…) * mix(1.0, voxTileEmis, voxPaper);`
**`uTiles` is sampled once per fragment**; the emissive chunk reuses the value.

Why each of the three corrections:

- **`textureGrad` with pre-offset derivatives.** The derivative of a UV that jumps is a spike.
  Taking `dFdx` / `dFdy` of `baseUv`, which is continuous across a whole merged quad, gives
  every pixel the mip its screen footprint deserves whichever mode moved the lookup. Mode 1
  changes the layer, not the UV, and needs nothing more.
- **The hoist.** Both shader chunks are spliced into the same `main()`, the colour one first;
  a variable declared inside the colour chunk's braces would be out of scope in the emissive
  one, and sampling twice would double the only new cost.
- **The multiply order.** After the `pow(0.86)`: the tiles are mean-1.0 multipliers, and a
  mean-1.0 multiply only preserves the far-field colour if it is applied to the colour the eye
  gets, not to its input (the mean of a power is not the power of the mean). Before
  `uNightTint`: the tint is driven by `voxLum`, so the dark bars of a lattice and the mortar of
  a wall are no longer cooled as if they were bright plaster.

As built (Gate B3), two things differ from the sketch above and both are pinned by
`tests/chunkMaterial.test.ts`:

- **The lookup is `textureLod`, at a level worked out from the same two derivatives**
  (`0.5 * log2(max(dot(dux, dux), dot(duy, duy)) * 256.0)`: the longer footprint axis in texels,
  which is what `textureGrad` computes on a sampler without anisotropy). The rule is unchanged:
  the derivatives are those of the continuous `baseUv`, and there is no implicit-derivative
  lookup. The call changed because the container's software rasteriser runs `textureGrad`
  several times slower (+7.7 % of a frame at the Emerald plaza, against +2.2 % for this form);
  on a GPU the two cost the same. Gate B's seam sheets (b07, b08) check it, with an
  implicit-derivative control that must fail.
- **The tiles fade out with distance** (`voxTexel = uTexel * (1 - smoothstep(48, 112, dist))`),
  as the per-voxel checker and the seams already did, and the sample is skipped where that is
  0. Mips alone left the Emerald plaza's far field at 2.09 / 255 (lattice screens and roofs
  still resolve at 60 to 100 voxels at 1280 × 720); with the fade the worst station is under 1.

Other notes:

- `vVoxData.y`'s existing readers use `variance`; everything else in the shader is untouched.
- `customProgramCacheKey` becomes `'dao-voxel-opaque-2'`. The water material is not touched.
- `uTexel = 0` reproduces today's colour exactly (every new term multiplies by 1.0 or adds
  0.0); that is the A/B switch for the perf check and a Tuner slider for the owner.
- Cost: one array-texture sample with explicit gradients and about fifteen ALU per opaque
  fragment; one more texture bound; no new program, geometry, draw call or triangle.
- Debris, ghost voxels, props, doors and cracks have their own materials and are unchanged.

### 8.5 Zero-regression checks

1. **Geometry:** per-chunk `quadCount` and index counts equal the pre-change recording for the
   whole default realm (Vitest, 20 000 ms).
2. **Means:** every tile's R mean is 128 ± 1 and G mean 128 ± 1 (Vitest).
3. **Far field:** Playwright renders the four M1 stations at noon and midnight with `uTexel` 0
   and 1; pixels farther than 60 voxels (from the depth buffer) differ by less than 2/255 mean.
4. **Perf** (`scripts/m2-perf.cjs`, the M1 four stations, 20 s each, fixed path, 1920×1080,
   device scale 1): with `uTexel` 0 → 1 in the same run, draw calls, triangles and program
   count are identical, textures +1, p50 and p95 frame time within +6 %. The planning container
   renders in software, which overstates fragment cost; the owner's GPU number is the one
   recorded at the playtest.
5. `scripts/stream-check.cjs` passes unchanged (no budget breach, no leak).
6. **Seams:** a brick wall (mode 2) and a meadow (mode 3) are rendered at 8, 24 and 60 voxels;
   along cell boundaries no row or column of pixels differs from its neighbours by more than
   the tile's own contrast (the flat-mip line that implicit derivatives would draw fails this).
7. **Packing bounds:** the two assertions of §8.2, for every block id and face.

### 8.6 No wall trims in M2

`origin/wall-trim-pack` (1e7dbca) is on the remote and passed the owner's checks (244/244,
build, visual QA). It is **not** merged in M2 (decision 1). Its pieces (carved windows, shop
signs, eave brackets, festival decor) are 1/16 `BoneDef` entity sculpts assembled by a
`TrimRig` and hung by a `WallMount`; nothing instances them yet, and they are not 0.25-cell
`PropField` props. Revision 1's hook would have pushed them through `PropField`
(`mount: 'wall'` in `props/schema.ts`, a `furnishTrim()` pass, `src/packs/wallTrimPack.ts`);
that plumbing would be thrown away the day the pack gets its real home.

So **Gate B4 is removed**. M2 adds no `mount: 'wall'`, no `furnishTrim()`, no
`src/packs/wallTrimPack.ts`, and does not touch `props/schema.ts`. In M4 the pack gets an
instanced `TrimField` / `TrimRenderer` of its own, modelled on `DoorField` / `DoorRenderer`
(`docs/BACKLOG.md`, M4). Nothing in M2 depends on trims: the block-texture pass stands alone,
and it stays at zero extra triangles.

---

## 9. M1 QA fixes

### 9.1 Silky lock-on camera

Cause, in `LockOn.ts`: each frame it reads the raw `t.position`, adds the **whole** change of
bearing to the camera's base yaw and pitch (`baseYaw += angleDelta(seenYaw, wantYaw)`), then
eases with `lockLook`. A bobbing or animated target therefore moves the camera one for one.
Free look (`stepGlance`) is clamped to ±25° and starts decaying the same frame.

Fix:

- `cameraMath.ts` gains two pure followers: `dampTo(current, target, halfLife, dt)` and
  `springAngle(state, target, halfLife, dt)` (critically damped, no overshoot).
- `lockMath.ts` gains `stepAnchor(anchor, target, dt)`: the **anchor** follows the target's
  aim point with a horizontal half-life of 0.10 s and a vertical one of 0.22 s, a vertical
  dead band of 0.12 voxel, and a snap when the target jumps more than 6 voxels in a frame (a
  blink) or on the first frame of a new lock.
- `LockOn` aims at the anchor. The feed-forward stays (it is what makes orbiting a strafing
  target feel tight) but is computed from the anchor's bearing, which is smooth.
- Free look: `LOCK.glance` 25° → **75°** (pitch ±30°); `glanceHold` 0.45 s measured from the
  last mouse movement; then `springAngle` brings it back with a 0.35 s half-life. At a wide
  glance the target can leave the screen; `LockReticle` pins its marker to the screen edge then
  (a small edit if it does not already).
- Tuner, group "Lock-on": `lockAnchorHalfLife`, `lockGlanceLeash`, `lockGlanceHold`,
  `lockRecenter`.

Tests (`tests/lockOn.test.ts`, `tests/camera.test.ts`): a target bobbing ±0.35 voxel at 3 Hz
moves the camera pitch by less than a sixth of what it does today; a target strafing at
8 voxels/s is led with a steady-state error under 2°; a 75° flick holds for 0.45 s and is
within 2° of centre 1.6 s later without crossing it; a blink snaps in one frame.

### 9.2 Truthful "Where is X?" and announced destinations

Today (`stance.ts voiceWhere`): `dead`; `here` if `X.at === speaker.at`; otherwise a routine
line naming `{work}` and `{home}`. It never asks where the conversation is, so standing in Jade
Cloud Pavilion with Elder Bai out, the answer is "Check Jade Cloud Pavilion". The `here` lines
also say "in this very room" on the plaza.

New pure module `src/social/whereabouts.ts`:

```ts
interface Sighting { left: PlaceId; day: number; tick: number; said: PlaceId | null; witnesses: PersonId[]; }
// state.sightings[personId] = the latest departure of that person
noteDeparture(state, personId, from, said): void      // witnesses = everyone at `from` at that moment
whereKnowledge(state, speakerId, aboutId): Where
type Where =
  | { k: 'dead' } | { k: 'here'; near: boolean }                    // same place; same group = near
  | { k: 'saw_leave'; said: PlaceId | null }                        // the speaker is in `witnesses`, same day
  | { k: 'absent_here'; tryPlace: PlaceId | null }                  // X's usual place at this hour IS where we stand
  | { k: 'road' }                                                   // X is between places or out of town
  | { k: 'routine'; now: PlaceId; later: PlaceId | null };          // by day: work first; in the evening: home first
```

Rules: the strict epistemic rule holds (a `saw_leave` answer needs the speaker among the
witnesses); an answer **never names the place the speaker is standing in** unless X is there;
`routine` orders the two places by the current phase.

`said` is the destination the person **announced** on leaving. In M2 the bridge always fills it
with the truth (the place of the villager's next `go` step, or null when the plan names none),
and speakers only ever repeat `said`. That is the hook for lying later: a person who announces
one place and goes to another needs no change on the answering side.

- `SocialBridge.mirror()` already copies `v.at` into `p.at` every sync; when it changes, it now
  calls `noteDeparture` first. `events.ts`'s `'moved'` carries `from` and `said` for the
  standalone playground.
- `Place` gains `open: boolean` (street, plaza, court) so `here` can say "right there by the
  well" outdoors and "in this very room" indoors.
- `WHERE_LINES` gains `saw_leave`, `left_unsaid`, `absent_here`, `road` and the two `here`
  variants, six voices each, each line checked by the venue test.

Tests (`tests/whereIs.test.ts`): the Elder Bai case by name; over a 30-day two-town soak
(`20_000`), for every speaker and subject at sampled ticks, the answer's places never include
the speaker's own unless the subject is there, and `saw_leave` only comes from a witness;
determinism across two runs. `tests/socialGolden.test.ts` is re-recorded where a "where" answer
appears, in the same commit, with the diff in the message.

### 9.3 More kickable props and venue custodians

**Movable additions** (`props/catalog/`):

| Prop | Change | Mass | Breaks at |
|---|---|---|---|
| `tea_table_set` | becomes movable | 4 | any rocket, a Heavy attack |
| `bonsai_stand` | becomes movable | 1.5 | any rocket, a Heavy attack, two sword hits |
| `wine_jar` (new, 0.75 × 1 × 0.75) | loose; three placed at each `wine_jar_rack` | 1.5 | any rocket, a Heavy attack, two sword hits |
| `wooden_stool` | two more placed at each wine rack | 1 | as today |
| `wooden_crate` | two more placed at each notice board (decision 9) | 2 | as today |

The rack, the notice board and `crate_and_barrel_stack` stay fixed. New placements are appended
after the existing loose props in `Furnish.ts`, so fixed furniture keeps its ids. `LOOSE.maxAwake`
(48) is unchanged.

**What A3 does to the world goldens** (`tests/worldGolden.test.ts`), stated here so that it is
not mistaken for the dojo's doing in C5:

- An intact **solid** prop keeps a `BlockId.Barrier` voxel in each of its cells
  (`PropField`); that is how M1's loose table, barrels and crates each laid one voxel and
  re-recorded two goldens. A3's new `wooden_crate`s and `wine_jar`s are solid and stand
  **inside Emerald Hollow** (at its notice boards and wine racks), so each lays Barrier in
  air that is empty today. The extra `wooden_stool`s lay none, as M1's stools lay none.
  `tea_table_set` and `bonsai_stand` only gain `movable`: at home they keep exactly the cells
  they have as fixed furniture, so they change no voxel.
- Therefore **A3 re-records `GOLDEN_WORLD` and `GOLDEN_EMERALD_CORE`**, and
  **`GOLDEN_EMERALD_CORE_PRE_NODES` stays untouched** (furniture is written after that stage).
  Redstone Gorge's new props change `GOLDEN_WORLD` only.
- The commit records it the way M1 did: the test file's header gains a paragraph that lists
  **every added Barrier voxel by coordinate** (`y`, then each `x,z`), gives the two hashes from
  before, and states that with exactly those voxels cleared the old hashes return. A3's own
  test asserts that last sentence, so the re-record cannot hide any other change. The
  coordinates are not in this plan because they follow from where A3 puts each prop; the
  count is two per notice board and three per wine rack inside the core.
- **C5 (the dojo) writes nothing inside x ≤ 236, z ≤ 240.** It re-records `GOLDEN_WORLD` once
  more and leaves both core hashes exactly as A3 left them (§6.1). So across M2:
  `GOLDEN_WORLD` changes twice (A3, C5), `GOLDEN_EMERALD_CORE` once (A3), and
  `GOLDEN_EMERALD_CORE_PRE_NODES` never.

**Custodians.** Today a prop that is `away` counts as `PROP_COST` voxels of damage to its
prefab, so it becomes a build job that builders (or a wrecked workplace's own craftsman) work
off. M2 separates *untidy* from *broken*:

- `src/sim/tidy.ts` (pure): per place, how many whole props are away and since when. The
  **keeper** of a place is the lowest-id living, un-jailed villager whose `work` is that place
  and whose role is not builder or guard (the innkeeper at the inn, the blacksmith at the
  forge, the baker at the bakery, and so on, with no per-role code).
- `planner.ts` rule 7b, after the wrecked-workplace rule and before ordinary work: a keeper on
  shift with untidy props plans `go(place)` then `tidy`, `tidyMinPerProp` (4 sim minutes) each.
- Embodied (`VillageRuntime`): the keeper walks to where each prop lies, plays the `tidy`
  action and calls `field.restore(id)` (refused while a body stands on the home spot, as the
  hammer's restore is). No material, no coin, no wage change: the cost is the shift minutes.
- Headless: the tally counts down at the same rate; when the bodies return, `catchUpBuilds`'
  sibling restores what the sim says is done, exactly as builds catch up today.
- **Deadline and fallback:** a prop untidy for longer than `tidyDeadlineMin` (one shift, 480
  minutes), or in a place with no keeper, is handed to today's path: it counts in
  `missingOf()` and the builders put it back. Nothing waits on a keeper.
- Props **in pieces** are unchanged: always a build job.

Tests (`tests/custodian.test.ts`): kick three stools in the inn → the innkeeper rights them
within a shift and no build job appears; jail the innkeeper → the builders do it after the
deadline; headless parity (same end state embodied and not); a 30-day soak (`20_000`) with
random kicks from a seeded stream keeps the books balanced and leaves no tally older than the
deadline plus one build job.

---

## 10. Changes to locked files

| File | Change |
|---|---|
| `src/types.ts` | `CombatTarget.airborne?: boolean`; `CombatTarget.openArt?: () => { intent: MartialIntent; aimAtPlayer: boolean } \| null` and `CombatTarget.cancelArt?: (staggerSec: number) => void` (§7.6); `StrikeOptions.intent?: MartialIntent`; landmarks `mountainDojo: { origin, rotation, anchors, ring }` (§6.1); `GameState.skills` gains `names: string[]` (what is slotted); `ICombat.castSkill` unchanged, `ICombat.setTechniques(specs)` added |
| `src/packs/weaponDoorPack.ts` | `HeldModel` gains `leftGroup`, `leftTip`, `leftBase`, `offhand` (§5.4); a pair is returned as two items instead of one combined `heldGroup`. No change to the door half of the seam |
| `src/voxel/blocks.ts` | none (no new block) |
| `src/voxel/dojo/*` | none: merged as it is at cbce179 and not edited by M2 |
| `src/voxel/props/catalog/index.ts` | `...DOJO_PROPS` spread into `PROPS` (§6.2) |
| `src/voxel/props/schema.ts` | none (revision 1's `mount: 'wall'` is withdrawn with Gate B4) |
| `src/sim/world/types.ts` | `player.techniques`, `player.schools`, `wilds.packs` |
| `src/social/types.ts` | `Place.open`; `SocialState.sightings`; `'moved'` event fields |
| `src/combat/combatMath.ts` | two `BLOCK_POWER` entries |
| `src/save/SaveGame.ts`, `src/voxel/VoxelSave.ts`, `src/npc/society/Desk.ts` | the Step 0 hygiene fixes (§11, 0.5–0.7) |
| `tests/worldgen.test.ts` | the split glow budget (§11, 0.4) |
| `CLAUDE.md`, `src/voxel/CLAUDE.md` | Step 0: the stale plan pointer (§11, 0.1). C11: the wording in §2 |
| `README.md` | the mechanics listed in §2; the controls table |
| `docs/ROADMAP.md` | Step 0: milestone numbering, the M2 entry and one line referencing `docs/BACKLOG.md` (decision 11) |

---

## 11. Commit sequence

Each commit leaves `npx vitest run` green and `npm run build` clean. Work happens on
`m2-dojo-techniques` (or the branch the owner names). After each gate's audit the work **stops
for the owner's review and playtest** (decision 10); nothing is pushed to `main` until the
owner says so.

**Step 0 — ground** (no gameplay change; no world-generation change)
- 0.1 **Docs reconciled.** `CLAUDE.md` still names `docs/PHASE2_STEP1_PLAN.md` as the current
  step plan; it is pointed at this plan. `docs/ROADMAP.md`: Phase 2's milestones are numbered
  M1–M4 consistently (M1 is there today as an unnumbered insert between Step 1 and Step 2; M2
  is this plan, M3 the two dungeons, M4 founding, growth and housing, which absorbs the old
  "Step 2 — Founding & Growth"), and it gains the single line that references
  `docs/BACKLOG.md`. `CLAUDE.md` does not mention the backlog.
- 0.2 **Merge `origin/school-dojo-pack` (cbce179)** (decision 1): a merge commit that only adds
  `src/voxel/dojo/`, `scripts/dojo-gallery.mjs` and `tests/dojo.test.ts`. Its 54 tests join the
  suite. If the gallery script is touched, the one-line Windows path fix of §6.2 goes in here.
  `wall-trim-pack` and `fast-boss-pack` are not merged.
- 0.3 **Seams.** `src/packs/schoolDojoPack.ts` (wraps the pack; `tests/packs.test.ts` drives it
  and a null stub). `DOJO_PROPS` spread into the prop catalog. `HeldModel`'s four new members
  in `src/packs/weaponDoorPack.ts`, unused until A4 (a pair still renders as today through a
  small adapter, so this commit changes no picture).
- 0.4 **Glow budget split** (`tests/worldgen.test.ts`). The test has one cap for every halo
  voxel outside a town, `ROAD = 64`. A 48-voxel compound cannot share it with the road's lamps.
  The cap becomes a budget per landmark: each town as today; the **road** (mileposts, lamps,
  bridge posts, waypoints) under its own cap; the **wilds** (camps, shrine, den) under theirs;
  the **mountain dojo ≤ 48** (`DOJO_GLOW_BUDGET`), counted inside its footprint; and zero halo
  voxels anywhere else. In Step 0 the dojo's count is 0 and the road and wilds caps are set
  from today's measured counts with the same headroom `ROAD = 64` gives now; the sum of the
  caps is stated in the commit.
- 0.5 **`src/save/SaveGame.ts`: validate the player on import.** `checkPlayer` today only
  asks that the numbers are finite. It will also refuse a file whose position lies outside the
  world (`0 ≤ x < sizeX`, `0 ≤ y < sizeY`, `0 ≤ z < sizeZ`), whose HP, Qi or Strain is negative
  or above its maximum, or whose `activeSlot` is not an integer slot of the hotbar, each with
  its own reason string, before anything is applied ("Nothing was changed" stays true).
- 0.6 **`src/voxel/VoxelSave.ts`: one full-world restore per load.** `loadVoxels` calls a
  full-world `world.restoreBox` twice: once before it re-stamps the commissions and again
  before `importEdits`, so that the saved chunks go back over the sealed world and not over
  the fresh stamps. The second full pass is the redundant one: only the chunks the stamps just
  wrote can differ from the sealed world at that point. It is narrowed to the stamps' own
  boxes (no pass at all for a save without commissions). `tests/saveGame.test.ts` gains a
  load-twice equality check and a count of full-world restores.
- 0.7 **`src/npc/society/Desk.ts` / `StampRecord`: keep the regional palette** (the brief
  writes `src/npc/Desk.ts`; the file is under `society/`). Redstone Gorge's generated
  buildings are repainted through `stampSite(…, 'redstone_slate')`, but `Desk.commission`
  calls `stampBlueprint` with no `remap`, and `StampRecord` (`blueprint`, `origin`, `rot`,
  `name`) has nowhere to keep one, so `loadVoxels` could not restore it either. The fix: the
  desk stamps a commission in its town's palette theme; `StampRecord` gains an optional
  `remap` (a palette theme id); `loadVoxels` passes it back to `stampBlueprint`; a record
  without one loads as today, so the save format does not break. Test: commission in Redstone
  Gorge, save, load, and the hash over the building's box is unchanged and differs from the
  same blueprint stamped as drawn.
- 0.8 `scripts/m2-perf.cjs`, `scripts/m2-shots.cjs`; record the baseline numbers and the
  per-chunk quad counts before anything changes.

**Gate A — feel and fixes** (no world change until A3)
- A1 Lock-on: `dampTo`, `springAngle`, `stepAnchor`, leash, hold, recentre, Tuner.
- A2 "Where is X?": `whereabouts.ts`, bridge departures, lines, golden re-record.
- A3 Kickable props, `wine_jar`, placements; `tidy.ts`, planner rule 7b, the `tidy` action.
  *(changes the generator fingerprint; re-records `GOLDEN_WORLD` and `GOLDEN_EMERALD_CORE`
  with every added Barrier voxel listed, §9.3)*
- A4 `src/combat/anim/` pure layer with the fist and jian move sets; avatar waist and forearms;
  grip sockets on both hands; `HeldItems` plays moves and mounts `group` / `leftGroup`.
- A5 The other five classes' move sets; two-hand reach to the `offhand` socket; twin daggers
  on both wrists.
- A6 `TipTrail` (both hands); `ArcFx` arc and band.
- A7 `ArtStats.fx`, the payoff block in `landArt`, Air juggle with its cap, immunity and
  ceiling clamp, README.
- **Gate A audit, then stop for review and playtest.**

**Gate B — textures**
- B1 `src/voxel/textures/` (tiles, block table, 128-layer atlas) and its tests; gallery
  contact sheet.
- B2 Mesher packing (`tile | mode << 7`); the shader of §8.4 (`textureGrad`, the hoisted
  `voxTileEmis`, the multiply after the `pow`); Tuner slider; quad-count equality test; the
  foot-row dado's triangle cost, reported and not shipped (decision 12).
- B3 Far-field, seam and perf checks; tune tile contrast per block against screenshots.
- **Gate B audit, then stop for review and playtest.** *(Revision 1's B4, the wall-trim hook,
  is removed: §8.6.)*

**Gate C — dojo, schools, techniques**
- C1 `src/sim/techniques/`: runes, grammar, compile, cost, forms, intents; parity constants.
- C2 `hitVolume.ts`; the executor, programs, deliveries, riders, behind a Tuner switch; the
  parity comparison against the live skills.
- C3 `Skills.ts` becomes the shell; the bespoke slam / wave / palm are deleted.
- C4 Sim state: `player.techniques`, `player.schools`; serialize; bridge actions.
- C5 Worldgen: `MountainDojo.ts` (the seat, `pack.stamp`, doors and props into their fields,
  landmarks), the wood, the trail; `GOLDEN_WORLD` re-recorded, both core hashes unchanged.
  *(changes the generator fingerprint)*
- C6 Trail packs (standing for members only).
- C7 Master Shen at `masterSpot`; disciples on their anchors; the town branch; spars,
  standing, manuals at the Technique Stele.
- C8 The Workbench panel and its slot markers; the three dummies, the plate on `dojo_dummy_1`.
- C9 Intents on every enemy art; `openArt` / `cancelArt` on every telegraphing fighter;
  telegraph glyphs; Counter Clash and the chain.
- C10 `PatternMemory`, feints, chained counters (Shen and the two seniors).
- C11 README, controls, `CLAUDE.md` wording; "As built" section appended to this plan.
- **Gate C audit**: suites, build, Playwright shots audited by a sub-agent; **then stop for
  review and playtest** (standing rule 5).

---

## 12. Test plan

Soaks and whole-world tests carry an explicit `20_000` ms timeout, as the M1 suites do.

### New suites

| Suite | Covers | Timeout |
|---|---|---|
| `martialAnim.test.ts` | every class × (each combo step, heavy, dash art) has a move; channel limits; continuity inside moves and across chains; each strike window contains the driver's hit frame; reach solver never stretches a bone and is only asked for weapons with an `offhand` socket; twin-dagger moves drive both wrists; purity scan of `src/combat/anim` | default |
| `techniques.test.ts` | grammar accepts / rejects with reasons; compile is deterministic; the order fixture of §7.3; cost ranges; the **parity block** for the three legacy forms; the sustained-damage bound; **every valid recipe compiles to a spec inside its ranges** (exhaustive) | `20_000` |
| `techniqueExecutor.test.ts` | `planCast` for every valid recipe ends, in bounded time, with one release; the source scan (no rune or form id, no value import) | `20_000` |
| `counterMath.test.ts` | the answer table; clash window edges; chain growth, cap and reset; `PatternMemory.reads`; the feint choice never picks an art the habitual technique answers; a clash resolves against a stub target through `openArt` / `cancelArt` alone, and a target without them is never clashed; determinism; purity scan | default |
| `schools.test.ts` | join; standing once per day per source, and none at all for a non-member; rank thresholds; the stele offers exactly the manuals the rank has unlocked and a manual grants exactly its runes; serialize round trip; a second school added in the test needs no code change | default |
| `mountainDojo.test.ts` | the constraints of §6.1 (core untouched, clearances, one registered prefab, roof peak, no overhang, doorways and nave, the pathfinder walk over every anchor, glow ≤ 48, determinism); doors in `DoorField` and tagged props in `PropField`; the same landmarks shape from the fallback when the seam is stubbed to null | `20_000` |
| `trailPacks.test.ts` | due / cleared / respawn; a pack never targets a cart; live budget shared with ambushes; a clear gives standing to a member and none to a non-member, and nothing is banked | default |
| `blockTextures.test.ts` | every block id has tiles; tile means; determinism of the generator (same bytes twice); packing of `aData.y` round-trips tile (0–127), mode and variance; `tile + (mode === 1 ? 3 : 0) < 128` and `b.variance <= 0.5` for every block and face; the atlas has 128 layers; purity scan | default |
| `whereIs.test.ts` | §9.2 | `20_000` (soak) |
| `custodian.test.ts` | §9.3 | `20_000` (soak) |
| `packs.test.ts` | `schoolDojoPack()` answers the pack's blueprint, props, rune slots and glow budget, and a null stub makes `MountainDojo` fall back; `HeldModel` exposes `leftGroup`, `leftTip`, `leftBase` for every paired weapon and `offhand` for every weapon that authors the socket | default |
| `dojo.test.ts` (merged with the pack, 54 tests) | the compound as a blueprint: determinism, purity, no floating voxels, glow inside the budget, areas, ring, doors, anchors, furniture, the two props, palettes, placing and hammering back | as shipped |

### Existing suites that change

| Suite | Why |
|---|---|
| `voxel.test.ts` | `aData.y` now packed; per-chunk quad and index counts pinned to the pre-change recording (`20_000`) |
| `worldGolden.test.ts`, `realm.test.ts` | A3 re-records `GOLDEN_WORLD` and `GOLDEN_EMERALD_CORE` with the added Barrier voxels listed and a clear-them-and-compare check; C5 re-records `GOLDEN_WORLD` only; `GOLDEN_EMERALD_CORE_PRE_NODES` never changes (§9.3) |
| `worldgen.test.ts` | Step 0: the single `ROAD = 64` cap becomes per-landmark budgets (road, wilds, mountain dojo ≤ 48, nothing elsewhere) |
| `socialGolden.test.ts`, `social.test.ts` | "where" answers |
| `lockOn.test.ts`, `camera.test.ts` | anchor, leash, hold, recentre |
| `looseProps.test.ts`, `props.test.ts`, `propsField.test.ts` | new movables and counts; the catalog now holds `technique_workbench` and `technique_stele` |
| `villageRuntime.test.ts`, `villageSim.test.ts` | the tidy rule; away props and `missingOf()` |
| `combat.test.ts`, `impact.test.ts`, `weapons.test.ts` | `ArtStats.fx`, juggle (cap of four, immunity, `clampLift` under every headroom 0–8), `IMPACT.counter`, `BLOCK_POWER` entries, the skills shell |
| `enemies.test.ts`, `roadFoes.test.ts` | intent on every art; `openArt` / `cancelArt` on every telegraphing fighter; parties without an ambush |
| `saveGame.test.ts`, `worldSim.test.ts` | Step 0: out-of-range player position, vitals and slot are refused with a reason; one full-world restore per load; a Redstone commission keeps its palette across save and load. Gate C: the three new state fields round-trip; an M1 file is refused for its fingerprint |
| `controls.test.ts`, `simPurity.test.ts` | the changed entries; the new sim directory |

---

## 13. Playwright visual and perf audit

Scripts: `scripts/m2-shots.cjs`, `scripts/m2-perf.cjs` (driving `window.__dao`: `ctx`, `paused`,
`advance`, `step`, `render`), plus the existing `stream-check.cjs` and `save-check.cjs`. Shots
are taken at device scale 2 and audited by a sub-agent against this list.

### Visual checklist

Animation (one strip of six frames per move, side and three-quarter view, slow motion):
- [ ] Each class's light chain: the waist turns, the weapon stays in the hand, the tip trail
      matches the blade's length; no arm passes through the torso.
- [ ] Bo staff spin and Ground Pound: feet leave the ground, two rings, a dust circle, the
      target pops up.
- [ ] Dao Rising Cleave into two juggle hits on a bandit.
- [ ] Zhanmadao Overhead Cleave: blade behind the head, the slam, dust fan, recoil.
- [ ] Spear, staff and greatsword: the off hand is on the weapon's `offhand` socket through the
      whole move.
- [ ] Twin daggers: a blade in each hand, each following its own wrist, two ribbons.
- [ ] Rising Cleave under a 5-high ceiling (the inn): the target rises, stops short of the
      boards and falls; nothing is left stuck in the roof.
- [ ] Launcher aim unchanged; worn looks (two outfits) unbroken at the elbow.

Dojo and schools:
- [ ] The trail from the road, the wood, a trail pack engaging; the gate from below.
- [ ] The whole compound from the air: the seat's cut into the hill on the west and north, the
      apron on the east, no terrain overhanging the plot.
- [ ] The broad steps from the gate to the yard; the Yin-Yang ring; the three dummies on the
      north wall with the plate on the centre one.
- [ ] The Technique Hall interior: Master Shen on the dais, the four mats, the workbench in
      the north wing on its hearth.
- [ ] Through the hall's south door: the Technique Stele on the Waterfall Meditation Terrace,
      the crystal and the fall.
- [ ] Day and night; lantern halos within the compound's 48.
- [ ] A spar with a disciple; a spar with Master Shen in the ring; the town branch's senior
      disciple.
- [ ] The fallback compound once, same camera, for the record (seam stubbed to null).

Workbench and counters:
- [ ] The panel: an empty rail, a valid five-rune recipe, a refused drop with its reason, a
      named form; the prop's five slots lit in the runes' family colours.
- [ ] Six techniques cast at the centre dummy, one per Shape, and the three legacy forms beside
      screenshots of the same skills from `main`.
- [ ] Telegraph glyphs for the four intents; a Counter Clash frame; the chain readout at ×2.5.
- [ ] A feint: the blink, the glyph change, the chained counter.

Textures (each at 3, 12 and 60 voxels, noon and midnight, `uTexel` 0 and 1 side by side):
- [ ] Plank floor and dark timber; plaster wall with its course line; brick oven; cobble street;
      fortress wall; slate roof; paper screens lit at night; grass, sand, red rock; pine and
      bamboo foliage.
- [ ] No shimmer on a slow camera pan at 60 voxels (a 2 s clip, frame-differenced).
- [ ] No flat seam lines along brick courses (mode 2) or between grass cells (mode 3) at 8, 24
      and 60 voxels, at grazing angles as well as face on.
- [ ] Paper screens at night: the lattice bars stay dark against lit panes.
- [ ] Emerald Hollow and Redstone Gorge themes both read correctly.

QA fixes:
- [ ] Lock-on on the Stone Guardian and on a wolf: a 5 s clip, camera pitch trace overlaid.
- [ ] A 75° glance, held, and the recentre.
- [ ] The Elder Bai case: the new answer, in the pavilion; the same question in the street.
- [ ] The inn after a brawl, and again one shift later with the innkeeper mid-tidy.

### Perf checklist

Stations: the four from M1 (Emerald plaza, Redstone forge yard, road midpoint, Guardian's cave)
plus the dojo court and the trail. 20 s each, fixed path, 1920×1080, device scale 1.

| Measure | Budget |
|---|---|
| Draw calls, triangles, programs at the four M1 stations | identical with `uTexel` 0 and 1; vs `main`: ≤ +2 draw calls while swinging (tip trails), 0 at rest |
| Texture memory | +1 array texture, 16 × 16 × 128 RGBA8 with mips (about 171 KB) |
| Workbench panel open | +1 draw call (slot markers); 0 when closed |
| Frame time p50 / p95, `uTexel` 0 → 1 | within +6 % in the planning container (software GL); within +0.3 ms / +0.5 ms on the owner's GPU |
| Frame time p50 / p95 vs `main`, textures off | within +3 % at the four M1 stations |
| Dojo court, six disciples drilling, one spar | p95 no worse than Emerald plaza's |
| Technique cast, worst recipe (Bolt · Split · Orbit · Linger · Overcharge) | ≤ 3 live projectiles' worth of pool, no frame over 2× p50 |
| Chunk mesh time per column | within +3 % (the mesher writes one more term) |
| Heap after a 10-minute loop of the six stations | no growth beyond M1's bound |
| `stream-check.cjs` | passes: no budget breach, no leak |
| `save-check.cjs` | export, import, fingerprints match; technique slots, school rank and untidy props survive |

---

## 14. Risks and fallbacks

| Risk | Fallback |
|---|---|
| The dojo pack has to be backed out | The seam answers null and `MountainDojo` stamps the catalog fallback with the same landmarks shape; nothing downstream reads the pack directly. |
| The 45 × 39 compound does not sit well on the chosen slope | The origin is data and is read against the terrain; the seat's tests (no overhang, roof peak, walkable anchors) hold wherever it goes. Rotation is data too. |
| The packed `aData.y` loses bits | 511.75 needs 11 bits; the attribute is a float32 and the varying is read at `highp`, which WebGL2 guarantees in fragment shaders. The packing round-trip is a unit test. |
| Forearms break worn looks | Keep the forearm as a child of the existing arm with the sleeve on the upper arm; if a look still breaks, that look pins the elbow straight (a per-look flag) rather than the feature being cut. |
| Weapon in the hand breaks launcher aim | Launchers keep a camera-aimed grip (§5.4); melee only uses the animated socket. |
| Tip trails look noisy at low frame rates | Sub-sample the move's pure tip path between frames (the pose is a function of time), so the ribbon is smooth at 30 fps. |
| Juggle trivialises fights | `maxHits 4` and the decay are data; bosses and masters ignore launch; the numbers go on the Tuner for the playtest. |
| A launched target ends up inside a roof | `clampLift` caps every launch, pop and re-lift under the ceiling above the target (§5.5). |
| A weapon has no `offhand` socket | The move table only asks for a two-hand grip where the held model authors one; a test walks every class. Without it the off arm keeps its free pose. |
| Rune tables cannot reproduce a legacy skill exactly | The form's `trim` holds the residue, in data; the parity test still gates the deletion. |
| A degenerate recipe (damage or uptime) | The exhaustive compile test enforces ranges and the sustained-damage bound before any UI exists. |
| Counters are unreadable in a crowd | Only the locked or soft-aimed target's glyph is drawn at full size; others at half. Clash needs the art to be aimed at the player. |
| Feints feel unfair | The blink and glyph change are a fixed 0.25 s before the second art's window opens; seniors need three of four repeats, and the dummy can rehearse every intent. |
| Textures shimmer or darken the world | Real mips per layer and mean-1.0 tiles by construction; `uTexel` scales contrast and is a live slider; at 0 the shader is today's. |
| Array textures unsupported somewhere | The game already requires WebGL2, where they are core. If a driver misbehaves, `uTexel` is forced to 0 at startup and a line is logged. |
| The dojo site collides with something unseen | The site is data; the clearance test names the offender; moving it is two numbers and a golden re-record. |
| The world goldens churn twice (A3, C5) | Accepted and stated per commit (§9.3): A3 lists every added Barrier voxel; C5 leaves both core hashes alone. If the owner prefers one save break, A3's placements move to C5. |
| A keeper tidies forever instead of working | `tidyMinPerProp` caps the time; the soak asserts production with random kicks stays within a stated share of the no-kick run. |
| "Where is X?" goldens hide a regression | The re-record is its own commit with the before / after lines in the message. |
| M2 is too large for one pass | The gates are independent: A ships alone, B ships alone, C needs neither. |

---

## 15. Out of scope

Recorded in `docs/BACKLOG.md` under the milestone that owns them: the two flagship dungeons,
boss fights and boss-learned scrolls, and the `sizeY` 64 → 128 upgrade they need (M3; M2 only
reserves the ids and `learnRune` sources); `fast-boss-pack` (parked, M3 / M4);
merging `mahjong-inn`, `wilderness-setpieces`, `spacious-town-pack`, `mega-structures` and
`wall-trim-pack` with its instanced `TrimField` / `TrimRenderer` (M4);
founding, housing, the prop shop, venue custodians beyond tidying (serving, room assignment,
the 2 AM audit) (M4); seasons, factions, technique schisms, portraits (Phase 2.3+).

Also not in M2: tuition or any school purse; disciples as social-engine people with memories
and gossip; a second school; element interactions with blocks (flame never burns a wall);
techniques for NPCs other than the arts they have; rebinding technique keys; a texture pack
loader or any external image file.

---

## 16. As built: Gate C part two (C7 – C11)

What shipped, and where it differs from the sections above.

**C7. Master Shen, the disciples, the town branch, the stele.** Shen stands at `masterSpot`; four
outer disciples and two seniors (`src/npc/dojo/roster.ts`) hold the mats, the gate and the ring;
Senior Disciple Mei keeps the town branch in Emerald Hollow's dojo courtyard with the same lessons.
The entry bout, standing, ranks and manuals are `src/sim/world/schools.ts`, unchanged. The corner
plate reads **Cloud-Crane Mountain Dojo** inside the compound: `VillageLayout.grounds` names the
places a town's jurisdiction holds, and `VillageHudState.place?` carries the one the player is in
(the law and the books stay Emerald Hollow's).

**C8. The workbench panel and the dummies.** `WorkbenchHost` + `workbenchModel.ts` (pure) +
`ui/Workbench.ts`; `checkPrefix` in the grammar lets the panel refuse a rune as it is placed; the
five rune slots on the bench are one pooled instanced mesh (one draw call open, none closed).
`SparDummy` + `dummyModel.ts` (pure): three immortal targets, the centre one with a plate and a
show loop (every 3 s for 1.2 s).

**C9. Readable counters.** As §7.6, with these choices:

- The clash is asked in one place, `Counters` (`src/combat/Counters.ts`), over the pure
  `counterMath.ts`. Offensive: `Riders.strike` and a technique's travelling bodies
  (`ProjectileRider.shape` now returns the multiplier; 0 unmakes the blow). Defensive: the guard
  delivery calls `counters.braced`, the dash delivery `counters.stepped`; `strikePlayer` with an
  `intent` and an enemy shot on the shield or the body ask `counters.defend` / `defendShot`.
- A Step clashes every answered art open within 7 voxels of where it began, then stands for 0.4 s.
- Intents the table in §7.6 did not list: a duelist's strike and a goblin's cleaver are Rushing
  Lunges, a slinger's stone a Qi Projectile; a bandit's and a duelist's crimson overhead, and the
  Stone Guardian's boulder, stomp and crater-leap, are Heavy Smashes; its charge is a Rushing Lunge.
- `cancelArt` on the Stone Guardian is `GuardianBrain.interrupt`: the `selfStun` a parried sweep
  gives, so a clash opens its hide for the stagger. Shots already loosed, a stomp ring already
  running and a Ground Rune already burning are not recalled.
- A glyph is held on screen for as long as its fighter's art is open (`IntentGlyphs`), whatever
  the flare's own duration.
- A bout's counter standing is the fighter's own count of clashes (`DojoFighter.clashes`).
- The sparring dummies' hit sphere reaches past the Barrier cells the post stands in (a C8 defect:
  a shot stopped on the cells before it reached the dummy).

**C10. Counter-counters.** As §7.7, with these choices:

- The bait reads the habitual technique from its first frame (`OpenArt.reads`), not only after the
  swap: the habitual technique thrown into the bait or into the art behind it is the one that is
  clashed. A different technique that answers the bait still clashes it.
- A read Step is punished the same way; a read brace simply meets nothing.
- Only a clash that was not itself read is remembered. `planFeint` / `feintChoice` are pure;
  `GuardBrain.feintTo` draws nothing. The second art's window is 0.25 s + 0.4 s (0.7 s for the
  overhead).
- The town branch's senior and the outer disciples never feint (`READS` in the roster).

**Additions to shared types beyond §10**, all optional or additive: `VillageHudState.place?`,
`IVillageSystem.workbench?`, `VillageLayout.grounds`, `CombatTarget.openArt? / cancelArt?`,
`StrikeOptions.intent?`, `OpenArt.chained? / reads?`, the `counterClash` event,
`ProjectileSystem.bodyHandler`, `CombatKit.counters`, `TelegraphOptions.intent / by / feint /
glyphAt`, a generic `SlotPointer` in the inventory panel, `GuardBrain.feintTo`,
`GuardianBrain.interrupt`, `Guards.duelist()` returning the target.

**Not done in M2 part two:** nothing in `src/voxel/dojo/*` was edited; no tuition, no second
school, no NPC techniques beyond the arts they had.

