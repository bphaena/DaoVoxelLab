# Milestone M2 — Mountain Forest Dojo, Schools, Technique Workbench, Combat Polish, Block Textures & M1 QA Fixes: plan

Status: **proposed; awaiting owner review. No `src/` file has been touched.** This document and
`docs/BACKLOG.md` are the only changes on `plan/m2-dojo-techniques`. Section 1 ends with the
decisions that need an answer before implementation starts.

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

**The two art packs named in the brief are not on the remote.** `git ls-remote --heads origin`
at the time of writing lists `boss-pack`, `entity-pack`, `mahjong-inn`, `mega-structures`,
`micro-props`, `prefab-pack*`, `social-engine`, `spacious-town-pack`, `tower-modules`,
`tree-dungeon`, `weapon-door-pack`, `wilderness-setpieces` and the plan branches, but neither
`school-dojo-pack` nor `wall-trim-pack`. Sections 6.2 and 8.6 are therefore written as seams with a
complete fallback, against the shape the `weapon-door-pack` seam already has
(`src/packs/weaponDoorPack.ts`), not against real ids. Decision 1 covers what happens when they land.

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
| The dojo's site | A two-terrace compound on the east slope of Emerald Hollow's ridge, centre about **(268, 168)**: outside Emerald's golden core (x ≤ 236, z ≤ 240), 85 voxels up a trail that leaves the Trade Road between Ridge Foot Bend and the Border Stone. A named pine wood surrounds the trail. |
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
| Custodians | A prop knocked about but whole is **untidy**, not damaged: the venue's own keeper puts it back on their shift, with a headless resolution and a deadline after which it falls back to today's builder job. |
| Saves | M2 changes world generation, so the generator fingerprint changes and every M1 save file is refused, as the M1 format already specifies. No migration code. |

### Decisions for the owner

1. **Merge `school-dojo-pack` and `wall-trim-pack` at Step 0?** Neither branch exists on the
   remote today. Recommended rule, the one M1 used for `weapon-door-pack`: merge a pack at Step 0
   only if, on that day, it (a) is on the remote, (b) only **adds** files on top of `main` (its
   own directory, a gallery script, its tests), and (c) its tests pass here. A pack that is late
   is merged at the start of whichever later gate it is ready for, through its seam file alone.
   M2 does not wait for either: the dojo stamps from the existing sect catalog (§6.2) and the
   walls ship without trims (§8.6). **Recommend: yes, under that rule.**
2. **Where Master Shen stands.** The school's seat is the new mountain dojo. Recommended: Shen
   moves up the mountain; Emerald Hollow's dojo stays as the school's **town branch** with its
   lesson board, its Siege Yard and a senior disciple who gives the first lesson, teaches the
   three existing skills at the same martial levels as today, and tells the player where the
   mountain dojo is. Alternative: Shen stays in town and the mountain dojo gets a new master
   (more dialogue to write, and "Master Shen's school" would have its master away from its seat).
3. **The elbow.** Two-handed weapons (staff, greatsword, spear) only look gripped if the off hand
   reaches the shaft, which needs a forearm. Recommended: split each arm into upper arm and
   forearm (+2 meshes on the avatar, 0 draw calls if merged into the existing arm material
   batch). Worn looks keep hanging from `hinges.armL / armR`; sleeves stay on the upper arm.
4. **Air juggle is a new, documented mechanic.** "Rising Cleave launches enemies into air-juggle
   combos" needs a rule for hitting something that is already airborne (§5.5). Recommended: a
   small re-lift that decays per hit, four hits at most, named "Air juggle" in the README.
5. **Order sensitivity of a recipe.** The compile is a left fold, so order is part of a recipe,
   but in v1 only a short tested list of rune pairs actually gives a different result when
   swapped (§7.3). Recommended: ship that; do not add link / adjacency rules in M2.
6. **Joining costs no coin.** A school purse would be a new account in the closed coin loop.
   Recommended: joining is an entry bout (land one touch on a senior disciple); tuition is left
   out of M2.
7. **Who reads patterns.** Recommended: Master Shen and the two senior disciples feint and
   counter-counter in M2. The Stone Guardian's arts get intent tags (so they can be countered)
   but it does not read the player; the pattern memory is the hook M3's bosses use.
8. **The word "standing".** Towns already show a `Standing` number. Recommended label for the new
   one: "Cloud-Crane standing" in every string, `schoolStanding` in code.
9. **`crate_and_barrel_stack`.** The brief lists "notice_crates". The catalog's stack is one fixed
   solid prop; the crate and the barrel beside it are already loose. Recommended: keep the stack
   fixed and place two more loose `wooden_crate`s at each notice board.
10. **Push cadence.** Three gates (§11). Recommended: push to `main` and stop for a playtest
    after **each** gate, since Gate A alone answers the "melee feels weak" report. Each push that
    changes generation (A3, C5) invalidates existing save files.
11. **`docs/ROADMAP.md`.** The brief asks that `BACKLOG.md` be referenced from the roadmap only,
    and also that this branch carry two files only. The one-line roadmap reference and the M2
    roadmap entry are therefore **not** on this branch; they are the first edit of Step 0.
12. **A true plaster wainscot costs triangles.** §8.3: a dado band on only the foot row of a
    wall splits that row from the wall above in the greedy mesher. Recommended: ship the
    zero-triangle course-line tile; B2 reports what the foot-row split would cost, and the
    owner can take it then (a real dado rail is also a natural `wall-trim-pack` piece).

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
- **Destructible and repairable.** Every dojo building registers a uniquely named prefab; the
  workbench, steles, dummy and (if merged) wall trims are `PropField` props.
- **Destruction is power against hardness.** Techniques add two `BLOCK_POWER` entries and no new
  kind: `techniqueForce` (`melee`, power 14, radius 2: today's `slam`) and `techniqueQi`
  (`NO_BLOCK_POWER`). Amplifier runes never scale block power. Heavy payoff effects (dust,
  rings, scuffs) are power 0.
- **Scale.** Avatar bones keep the 1.8 cultivator; the workbench and steles are 0.25-cell props;
  texture tiles are 16 px per voxel, matching the crack overlay.
- **Glow budget.** The dojo's lanterns count toward the worldgen test's bounds; the texture pass
  adds no emission (it only modulates what `PaperScreen` already emits).
- **No undocumented mechanics.** README gains: Technique Workbench, runes and forms, technique
  capacity, Counter Clash and counter chain, feints, Air juggle, school ranks and Cloud-Crane
  standing, trail packs, keepers tidying. Boss runes are reserved in data but named nowhere in
  UI or README until M3.
- **Venue-aware prose.** New lines are tagged by venue (`dojo_court`, `dojo_hall`, `trail`, and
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
| `E` | Talk, work, trade, grapple | also: the Technique Workbench, a Stone Stele (read a manual), the sparring dummy's plate (choose what it telegraphs) |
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
  DojoMaster.ts     EDIT        stands at the mountain dojo; manuals board; PatternMemory
  dojo/Disciples.ts NEW  three  six disciples (GuardBrain + Stance, like Shen and the duelists)
  dojo/SparDummy.ts NEW  three  CombatTarget that never dies; readout plate; telegraph loop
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
  MountainDojo.ts   NEW  pure   terraces, stairs, compound, trail, landmarks
  SiteTools.ts      EDIT  pure  cutTrail moves here from WildSites (shared)
  Wilds.ts          EDIT        one more named wood (data)
  prefabs/palette.ts EDIT       PALETTE_THEMES.cloud_crane
  props/catalog/    EDIT        movable on two props; wine_jar; technique_workbench, stone_stele (fallback art)
  props/schema.ts   EDIT        mount: 'wall' (for the trim seam)
  Furnish.ts        EDIT        new loose placements; furnishTrim() pass (no-op without the pack)

src/packs/
  schoolDojoPack.ts NEW         the only importer of the dojo pack; every method may answer null
  wallTrimPack.ts   NEW         the only importer of the trim pack; every method may answer null

src/ui/
  Workbench.ts      NEW         the rune rail panel (a mouse panel, like Inventory)
  Hotbar.ts, Hud.ts, controls.ts, Tuner.ts  EDIT
src/types.ts        EDIT (locked; §10)
src/tuning.ts       EDIT        lock-on and texture sliders
```

Import rules that tests enforce: `src/sim/techniques` imports nothing outside `src/sim`;
`src/combat/techniques/*` imports rune **types** only, never `RUNES` or `FORMS` values (the
executor sees a compiled spec); `src/combat/anim` imports nothing outside itself.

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
  `handL` on a point a fixed distance down the held model's shaft. Out of reach, it points the
  arm at the shaft and stops; it never stretches a bone.

`HeldItems` (edit): the held group is parented to `handR.grip` (twin daggers: the pack's second
blade to `handL.grip`). `swing()` becomes `play(moveId, duration)` and forwards to the avatar;
the item keeps only the pack's secondary motion (`HeldModel.update`). `HeldModel`'s contract
("points along −Z, pitched up by `rotation.x` alone") still holds inside the socket. `tip()`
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
pooled strips (one per hand) = at most 2 draw calls, 0 when nothing swings. Because the samples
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
the top. The Stone Guardian and the masters never report `airborne` and ignore `launch`; how
much of a hit's `lift` each enemy takes stays that enemy's own rule, as today.

---

## 6. Mountain Forest Dojo and Schools

### 6.1 The site

Sampled from `realmTerrain(768, 384)`: Emerald Hollow's ridge stands 30–40 voxels high at
x 230–240 for z 100–215 and falls to the valley floor (y 7–10) by x 270. The Trade Road passes
south of it from Ridge Foot Bend (232, 262) to the Border Stone (300, 250).

```
MOUNTAIN_DOJO = { name: 'Cloud-Crane Mountain Dojo', x: 268, z: 168 }
```

| Piece | Where | Ground | Notes |
|---|---|---|---|
| Upper terrace (Great Hall, Manual Pavilion, Master's court) | x 248–266, z 150–186 | cut into the slope at y ≈ 18 | the ridge is its back wall; retaining wall on the east side |
| Grand stair | x 266–272 | 18 → 10 | three flights, 5 wide, landings with stone lanterns |
| Lower terrace (gate, sparring court, disciples' quarters, workbench pavilion, dummy) | x 272–296, z 146–190 | levelled at y ≈ 10 | the gate faces south-east, toward the trail |
| Trail | gate → the road near (270, 255) | follows the slope's foot | `cutTrail`, 85 voxels, two switchbacks |
| Crane-Pine Wood | centre (272, 214), radius 44 | | a named wood in `plantWilds`' `woods` option; the trail runs through it |

Constraints, each a test in `tests/mountainDojo.test.ts`:

- Nothing is written at x ≤ 236 with z ≤ 240 (Emerald's golden core stays byte-identical;
  `tests/worldGolden.test.ts` proves it). The realm golden is re-recorded once, in C5.
- The pad, the wood and the trail keep clear of the road footprint, the river, the Hollow Moon
  Shrine (330, 110), the Wolf Den (300, 320) and both towns' rectangles; they are added to the
  `avoid` list the wild sites already take.
- Site numbers come from `world.sizeX / Y / Z` and the `WorldSpec`; the terrace heights are
  read from the terrain, not typed. The tallest roof stays under `world.sizeY − 4`.
- Spacious interior standard: doorways ≥ 3 × 4, ceilings ≥ 5 (6 in the Great Hall); a
  pathfinder test walks gate → court → stair → hall → workbench.
- Generation stays deterministic and ends in `world.seal()`; every building registers a prefab
  named `Cloud-Crane <piece>`.
- Glow: the dojo's lanterns are inside the worldgen test's bounds (the test's bound is raised
  only if the count requires it, and the new number is stated in the commit).

`src/types.ts` landmarks gain `mountainDojo: { gate, court, courtHalf, hall, workbench, dummy,
steles[], masterSpot }`.

### 6.2 The compound and the `school-dojo-pack` seam

```ts
// src/packs/schoolDojoPack.ts — the ONLY importer of the pack
export interface SchoolDojoPack {
  /** Blueprints for the compound, by role. Null = stamp the fallback. */
  compound(): { gate: Blueprint; hall: Blueprint; pavilion: Blueprint; quarters: Blueprint; court: Blueprint } | null;
  /** Micro-prop defs to register in the catalog. Null = the built-in fallback props. */
  props(): { workbench: MicroPropDef; stele: MicroPropDef; dummy?: MicroPropDef } | null;
  /** Optional three.js figure for the workbench's rune rail (sockets the panel lights up). Null = none. */
  workbenchFigure(): WorkbenchFigure | null;
}
```

`MountainDojo.ts` asks the seam for each role and stamps what it gets with
`stampBlueprint(..., { remap: PALETTE_THEMES.cloud_crane })`. Where the seam answers null:

| Role | Fallback from the existing catalog |
|---|---|
| Gate | `sect_mountain_gate` |
| Sparring court | `sword_testing_arena` |
| Manual Pavilion (steles, workbench) | `sutra_library_tower` |
| Great Hall | `noble_banquet_hall` |
| Quarters | `woodland_cabin` × 2 |
| Bell | `bell_drum_tower` |
| Workbench | a new `technique_workbench` prop (4 × 3 × 2 voxels; a stone slab with five inlaid sockets and a rune shelf), built with `MicroGrid` |
| Stele | a new `stone_stele` prop (1 × 3 × 1 voxels) |
| Dummy | the existing `training_dummy` |

A pack blueprint is accepted only if it passes the checks every catalog prefab passes
(`tests/prefabs*.test.ts`: sockets, doorway and ceiling minimums, palette ids, glow count); a
failing piece falls back by role, with a console line naming it, so a partial pack still ships.
Merging the pack later is a change to `schoolDojoPack.ts` and a re-record of the realm golden.

### 6.3 Trail packs

"Beast-infested" without touching the economy: `src/sim/world/trailPacks.ts` holds a table of
three packs on the trail and, per pack, `clearedDay`.

| Pack | Where on the trail | Who |
|---|---|---|
| Lower wood | one third up | 3 wolves |
| The ford of the stream bed | half way | 1 spirit boar |
| Under the gate | the last switchback | 2 wolves and 1 boar |

`TrailPacks.ts` puts a pack on the ground when the player is within 60 voxels and the pack is
due (`day − clearedDay ≥ 3`), through `RoadFoes`' existing bodies, stats (`FOES.wolf`,
`FOES.boar`) and `FoeBrain` (`melee`, `charger`), with `errand: 'fight'` and no cart or ambush
behind it. It draws from the same live-foe budget as ambushes, and an ambush has priority.
Killing the last member reports `packCleared(i, day)`. A kill pays whatever a road foe's kill
pays today (M2 adds no XP source); a first clear in each respawn cycle is worth a little
Cloud-Crane standing. Nothing is dropped. Nobody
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

- **Joining.** Talk to a senior disciple at the gate: an entry bout, first to one touch
  (decision 6). Membership starts at Outer Disciple.
- **Standing** is earned, each once per sim day per source, following `sparWinDay`'s precedent:
  a spar won against a disciple (+3 outer, +6 senior), against Master Shen (+12), a Counter
  Clash landed during a spar (+1, at most 3 a bout), a trail pack cleared (+2). It is never
  spent and never falls in M2.
- **Manuals** are read at the Stone Steles in the Manual Pavilion, one per rank. Reading one
  calls `learnRune` for each rune it holds:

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

- **Master Shen** (`DojoMaster.ts`, edit): stands at `landmarks.mountainDojo.masterSpot`. His
  bout is today's (four touches, `GuardBrain(99)`, `Stance`), plus intent glyphs and the
  pattern memory of §7.7. His board lists the spar, the skills by martial level and, for
  members, "Read the steles" with the next rank's requirement.
- **Disciples** (`dojo/Disciples.ts`): four outer and two senior, each with one weapon class so
  the court teaches the player to read classes (staff, jian, spear, twin daggers; seniors: dao,
  greatsword). They share `GuardBrain` and `Stance` with Shen and the duelists, spar to three
  touches, and drill at the posts when idle. They exist while the player is within the dojo's
  hydration radius, as wild-site garrisons do.
- **The town branch**: one senior disciple at Emerald Hollow's `dojoCenter` takes Shen's old
  spot, board and first lesson (decision 2).
- None of them is a town villager or a social-engine person in M2. Their lines come from
  `dojo/lines.ts`, each tagged with a venue; a test rejects a dojo line that names a town-only
  place or an untagged line.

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
`COUNTER.grace` (0.15 s) after it releases, and only for the target it is aimed at. If a
technique whose `answers` includes the art's intent connects with that enemy while the art is
open (for Shield and Step: is active when the art would land), then:

- the art is cancelled (no damage, no Strain);
- the enemy takes `IMPACT.parryStagger`;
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

`E` at the Technique Workbench opens `src/ui/Workbench.ts`, a mouse panel like the Inventory:

- left: the rune shelf, four columns by family, each family one colour; unknown runes are
  absent (not greyed: no undocumented mechanics);
- centre: the **rail**, five sockets left to right. Socket 1 takes only a Shape. Drag, or
  double-click to append. An invalid drop is refused with the grammar's reason;
- right: the live readout: name, delivery in words, Qi, Strain, cooldown, weight / capacity,
  "Is: Rushing Lunge", "Answers: Heavy Smash"; a named form shows its name and its school;
- top: three tabs, `C` `V` `Q`; "Set" writes the recipe to the slot through
  `WorldBridge.setTechniqueSlot` (sim state, saved).

The **sparring dummy** stands five voxels from the bench, in view through the pavilion's open
side: a `CombatTarget` that cannot die, shows damage numbers and a plate with the last
technique's total damage and Strain. `E` on its plate cycles what it telegraphs on a 3 s loop
(nothing, or each of the four intents; its "art" deals no damage), which is how the player
learns the counter table. Closing the panel leaves the player facing it.

If the pack supplies `workbenchFigure()`, the prop's five sockets light with the slotted
runes' family colours; otherwise the fallback prop shows five inlaid sockets without lights.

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
aData.y = tileCode + 0.25 + variance          tileCode = tile (0–63) | variantMode << 6   (an integer ≤ 255)
```

and the fragment shader reads `tileCode = floor(vVoxData.y)`, `variance = fract(vVoxData.y) − 0.25`.
The quarter offset keeps `floor` exact under interpolation; all four vertices of a quad carry
the same value because the mesher only merges equal ids. **No new attribute, no larger vertex,
no change to the merge key**, so `quadCount` and the index count of every chunk are identical
to today's (asserted in `tests/voxel.test.ts` against counts recorded before the change).

`variantMode`: 0 one tile; 1 one of four by the per-cell hash the shader already computes;
2 alternate by row (running bond for brick and masonry, offset planks); 3 hash and mirror
(grass, sand, foliage, so no tile repeats visibly).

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

`atlas.ts` packs the tiles as **layers of one `DataArrayTexture`** (16 × 16 × 64, RGBA8, 65 KB),
`RepeatWrapping`, `NearestFilter` magnification, `NearestMipmapLinearFilter` minification,
`generateMipmaps`. An array texture, rather than one flat atlas image, because each layer
mipmaps on its own: no bleeding between tiles, correct derivatives across cell edges, and at
distance every layer averages to its mean, which is ×1.0. The same file also packs a flat
128×128 contact sheet for the gallery script and the tests.

`ChunkMaterial.ts`, inside `VOXEL_COLOR_FRAGMENT` (about 25 lines):

```glsl
uniform mediump sampler2DArray uTiles;  uniform float uTexel;          // 0..1, Tuner "Block texture"
float code = floor(vVoxData.y);  float vary = fract(vVoxData.y) - 0.25;
float tile = mod(code, 64.0);    float mode = floor(code / 64.0);
vec2 tuv = faceUv(vVoxPos, vVoxNormal);                 // continuous, not fract(): the sampler repeats
// mode 1: tile += floor(cellHash * 4.0); mode 2: tuv.x += 0.5 * mod(cell.y, 2.0); mode 3: mirror by cellHash bits
vec4 t = texture(uTiles, vec3(tuv, tile));
float detail = mix(1.0, t.r * 2.0, uTexel);
diffuseColor.rgb *= detail;   diffuseColor.rgb += (t.g - 0.5) * WARM_COOL * uTexel;
voxLine *= 1.0 - t.a * uTexel;                           // the tile's own seams replace the generic one
```

and in `VOXEL_EMISSIVE_FRAGMENT` the paper-screen emission is multiplied by `mix(1.0, t.b * 2.0, uTexel)`.

- `vVoxData.y`'s existing readers use `vary`; everything else in the shader is untouched, and
  the texture multiplies in **before** the night tint and AO, so those still see a plausible
  colour.
- `customProgramCacheKey` becomes `'dao-voxel-opaque-2'`. The water material is not touched.
- `uTexel = 0` reproduces today's colour exactly (the multiply is by 1.0); that is the A/B
  switch for the perf check and a Tuner slider for the owner.
- Cost: one array-texture sample and a dozen ALU per opaque fragment; one more texture bound;
  no new program, geometry, draw call or triangle.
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

### 8.6 The `wall-trim-pack` hook

The pack (lattice windows, signboards, eave brackets, festival banners at 1/16) is not on the
remote. The hook, so that merging it is a two-file change:

- `src/packs/wallTrimPack.ts`: `trims(): TrimDef[] | null` and
  `rulesFor(blueprintId): TrimRule[]` (which trim, which wall of which prefab, at what height).
- `props/schema.ts`: `mount` gains `'wall'` (a prop anchored to a wall face, occupying no floor
  cell); `placement.ts` gets the anchor maths (pure, tested now with a stub trim).
- `Furnish.ts`: one `furnishTrim(manifest, PACK)` pass after the fixed furniture and before the
  loose props, which returns at once when the pack is absent. Trims are `trim`-tagged
  `PropField` props, so they shatter, count as their building's damage and are hammered back
  like any other prop.
- Budget for the day it lands: at most 4 extra draw calls (instanced per material), no glow
  voxels, banners sway in the vertex shader only.

M2 without the pack ships no trims; nothing else depends on them.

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
| `src/types.ts` | `CombatTarget.airborne?: boolean`; `StrikeOptions.intent?: MartialIntent`; landmarks `mountainDojo`; `GameState.skills` gains `names: string[]` (what is slotted) ; `ICombat.castSkill` unchanged, `ICombat.setTechniques(specs)` added |
| `src/voxel/blocks.ts` | none (no new block) |
| `src/sim/world/types.ts` | `player.techniques`, `player.schools`, `wilds.packs` |
| `src/social/types.ts` | `Place.open`; `SocialState.sightings`; `'moved'` event fields |
| `src/voxel/props/schema.ts` | `mount: 'wall'` |
| `src/combat/combatMath.ts` | two `BLOCK_POWER` entries |
| `CLAUDE.md`, `src/voxel/CLAUDE.md` | the wording in §2; a pointer to this plan in place of the Phase 2 Step 1 plan |
| `README.md` | the mechanics listed in §2; the controls table |
| `docs/ROADMAP.md` | the M2 entry and one line referencing `docs/BACKLOG.md` (Step 0; decision 11) |

---

## 11. Commit sequence

Each commit leaves `npx vitest run` green and `npm run build` clean. Work happens on
`m2-dojo-techniques` (or the branch the owner names); nothing is pushed to `main` before a gate
is accepted.

**Step 0 — ground**
- 0.1 `docs/ROADMAP.md`: M2 entry, backlog reference. `CLAUDE.md`: current plan pointer.
- 0.2 (decision 1) merge `school-dojo-pack` and / or `wall-trim-pack` if they qualify that day.
- 0.3 Seam stubs `src/packs/schoolDojoPack.ts`, `wallTrimPack.ts` (all methods null), with tests.
- 0.4 `scripts/m2-perf.cjs`, `scripts/m2-shots.cjs`; record the baseline numbers and the
  per-chunk quad counts before anything changes.

**Gate A — feel and fixes** (no world change until A3)
- A1 Lock-on: `dampTo`, `springAngle`, `stepAnchor`, leash, hold, recentre, Tuner.
- A2 "Where is X?": `whereabouts.ts`, bridge departures, lines, golden re-record.
- A3 Kickable props, `wine_jar`, placements; `tidy.ts`, planner rule 7b, the `tidy` action.
  *(changes the generator fingerprint)*
- A4 `src/combat/anim/` pure layer with the fist and jian move sets; avatar waist and forearms;
  grip sockets; `HeldItems` plays moves.
- A5 The other five classes' move sets; two-hand reach.
- A6 `TipTrail`; `ArcFx` arc and band.
- A7 `ArtStats.fx`, the payoff block in `landArt`, Air juggle, README.
- **Gate A audit**, then stop (decision 10).

**Gate B — textures**
- B1 `src/voxel/textures/` (tiles, block table, atlas) and its tests; gallery contact sheet.
- B2 Mesher packing; shader; Tuner slider; quad-count equality test.
- B3 Far-field and perf check; tune tile contrast per block against screenshots.
- B4 Trim hook: `mount: 'wall'`, anchor maths, `furnishTrim` no-op (and the pack, if ready).
- **Gate B audit**, then stop.

**Gate C — dojo, schools, techniques**
- C1 `src/sim/techniques/`: runes, grammar, compile, cost, forms, intents; parity constants.
- C2 `hitVolume.ts`; the executor, programs, deliveries, riders, behind a Tuner switch; the
  parity comparison against the live skills.
- C3 `Skills.ts` becomes the shell; the bespoke slam / wave / palm are deleted.
- C4 Sim state: `player.techniques`, `player.schools`; serialize; bridge actions.
- C5 Worldgen: `MountainDojo.ts`, the wood, the trail, the fallback compound, landmarks, the
  `cloud_crane` theme; goldens re-recorded. *(changes the generator fingerprint)*
- C6 Trail packs.
- C7 Master Shen at the mountain dojo; disciples; the town branch; spars, standing, manuals.
- C8 The Workbench panel; the sparring dummy.
- C9 Intents on every enemy art; telegraph glyphs; Counter Clash and the chain.
- C10 `PatternMemory`, feints, chained counters (Shen and the seniors).
- C11 README, controls, `CLAUDE.md` wording; "As built" section appended to this plan.
- **Gate C audit**: suites, build, Playwright shots audited by a sub-agent, push when the owner
  says so, stop for the playtest (standing rule 5).

---

## 12. Test plan

Soaks and whole-world tests carry an explicit `20_000` ms timeout, as the M1 suites do.

### New suites

| Suite | Covers | Timeout |
|---|---|---|
| `martialAnim.test.ts` | every class × (each combo step, heavy, dash art) has a move; channel limits; continuity inside moves and across chains; each strike window contains the driver's hit frame; reach solver never stretches a bone; purity scan of `src/combat/anim` | default |
| `techniques.test.ts` | grammar accepts / rejects with reasons; compile is deterministic; the order fixture of §7.3; cost ranges; the **parity block** for the three legacy forms; the sustained-damage bound; **every valid recipe compiles to a spec inside its ranges** (exhaustive) | `20_000` |
| `techniqueExecutor.test.ts` | `planCast` for every valid recipe ends, in bounded time, with one release; the source scan (no rune or form id, no value import) | `20_000` |
| `counterMath.test.ts` | the answer table; clash window edges; chain growth, cap and reset; `PatternMemory.reads`; the feint choice never picks an art the habitual technique answers; determinism; purity scan | default |
| `schools.test.ts` | join; standing once per day per source; rank thresholds; manuals grant exactly their runes; serialize round trip; a second school added in the test needs no code change | default |
| `mountainDojo.test.ts` | the constraints of §6.1 (core untouched, clearances, prefabs registered and named, doorways and ceilings, pathfinder walk, glow count, determinism); the seam's fallback by role with a stub pack that fails one piece | `20_000` |
| `trailPacks.test.ts` | due / cleared / respawn; a pack never targets a cart; live budget shared with ambushes | default |
| `blockTextures.test.ts` | every block id has tiles; tile means; determinism of the generator (same bytes twice); packing of `aData.y` round-trips tile, mode and variance; purity scan | default |
| `whereIs.test.ts` | §9.2 | `20_000` (soak) |
| `custodian.test.ts` | §9.3 | `20_000` (soak) |
| `packs.test.ts` | both seam stubs answer null and the game falls back | default |

### Existing suites that change

| Suite | Why |
|---|---|
| `voxel.test.ts` | `aData.y` now packed; per-chunk quad and index counts pinned to the pre-change recording (`20_000`) |
| `worldGolden.test.ts`, `worldgen.test.ts`, `realm.test.ts` | the realm golden is re-recorded once (C5); Emerald's core hash must **not** change; glow bound |
| `socialGolden.test.ts`, `social.test.ts` | "where" answers |
| `lockOn.test.ts`, `camera.test.ts` | anchor, leash, hold, recentre |
| `looseProps.test.ts`, `props.test.ts`, `propsField.test.ts` | new movables and counts; `mount: 'wall'` |
| `villageRuntime.test.ts`, `villageSim.test.ts` | the tidy rule; away props and `missingOf()` |
| `combat.test.ts`, `impact.test.ts`, `weapons.test.ts` | `ArtStats.fx`, juggle, `IMPACT.counter`, `BLOCK_POWER` entries, the skills shell |
| `enemies.test.ts`, `roadFoes.test.ts` | intent on every art; parties without an ambush |
| `saveGame.test.ts`, `worldSim.test.ts` | the three new state fields round-trip; an M1 file is refused for its fingerprint |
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
- [ ] Spear and greatsword: the off hand is on the shaft through the whole move.
- [ ] Launcher aim unchanged; worn looks (two outfits) unbroken at the elbow.

Dojo and schools:
- [ ] The trail from the road, the wood, a trail pack engaging; the gate from below.
- [ ] Both terraces from the air; the stair; the Great Hall interior (ceiling ≥ 6).
- [ ] The Manual Pavilion: steles, workbench, the dummy through the open side.
- [ ] Day and night; lantern halos within the cap.
- [ ] A spar with a disciple; a spar with Master Shen; the town branch's senior disciple.
- [ ] Fallback compound and (if merged) pack compound, same camera.

Workbench and counters:
- [ ] The panel: an empty rail, a valid five-rune recipe, a refused drop with its reason, a
      named form.
- [ ] Six techniques cast at the dummy, one per Shape, and the three legacy forms beside
      screenshots of the same skills from `main`.
- [ ] Telegraph glyphs for the four intents; a Counter Clash frame; the chain readout at ×2.5.
- [ ] A feint: the blink, the glyph change, the chained counter.

Textures (each at 3, 12 and 60 voxels, noon and midnight, `uTexel` 0 and 1 side by side):
- [ ] Plank floor and dark timber; plaster wall with wainscot; brick oven; cobble street;
      fortress wall; slate roof; paper screens lit at night; grass, sand, red rock; pine and
      bamboo foliage.
- [ ] No shimmer on a slow camera pan at 60 voxels (a 2 s clip, frame-differenced).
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
| The packs never arrive | M2 is complete without them: catalog compound, built-in workbench and stele, no trims. |
| A pack arrives half-finished | The seam falls back per role; a failing blueprint names itself in the console. |
| Forearms break worn looks | Keep the forearm as a child of the existing arm with the sleeve on the upper arm; if a look still breaks, that look pins the elbow straight (a per-look flag) rather than the feature being cut. |
| Weapon in the hand breaks launcher aim | Launchers keep a camera-aimed grip (§5.4); melee only uses the animated socket. |
| Tip trails look noisy at low frame rates | Sub-sample the move's pure tip path between frames (the pose is a function of time), so the ribbon is smooth at 30 fps. |
| Juggle trivialises fights | `maxHits 4` and the decay are data; bosses ignore launch; the numbers go on the Tuner for the playtest. |
| Rune tables cannot reproduce a legacy skill exactly | The form's `trim` holds the residue, in data; the parity test still gates the deletion. |
| A degenerate recipe (damage or uptime) | The exhaustive compile test enforces ranges and the sustained-damage bound before any UI exists. |
| Counters are unreadable in a crowd | Only the locked or soft-aimed target's glyph is drawn at full size; others at half. Clash needs the art to be aimed at the player. |
| Feints feel unfair | The blink and glyph change are a fixed 0.25 s before the second art's window opens; seniors need three of four repeats, and the dummy can rehearse every intent. |
| Textures shimmer or darken the world | Real mips per layer and mean-1.0 tiles by construction; `uTexel` scales contrast and is a live slider; at 0 the shader is today's. |
| Array textures unsupported somewhere | The game already requires WebGL2, where they are core. If a driver misbehaves, `uTexel` is forced to 0 at startup and a line is logged. |
| The dojo site collides with something unseen | The site is data; the clearance test names the offender; moving it is two numbers and a golden re-record. |
| The realm golden churns twice (A3, C5) | Accepted and stated; or, if the owner prefers one save break, A3's placements move to C5. |
| A keeper tidies forever instead of working | `tidyMinPerProp` caps the time; the soak asserts production with random kicks stays within a stated share of the no-kick run. |
| "Where is X?" goldens hide a regression | The re-record is its own commit with the before / after lines in the message. |
| M2 is too large for one pass | The gates are independent: A ships alone, B ships alone, C needs neither. |

---

## 15. Out of scope

Recorded in `docs/BACKLOG.md` under the milestone that owns them: the two flagship dungeons,
boss fights and boss-learned scrolls (M3; M2 only reserves the ids and `learnRune` sources);
merging `mahjong-inn`, `wilderness-setpieces`, `spacious-town-pack`, `mega-structures` (M4);
founding, housing, the prop shop, venue custodians beyond tidying (serving, room assignment,
the 2 AM audit) (M4); seasons, factions, technique schisms, portraits (Phase 2.3+).

Also not in M2: tuition or any school purse; disciples as social-engine people with memories
and gossip; a second school; element interactions with blocks (flame never burns a wall);
techniques for NPCs other than the arts they have; rebinding technique keys; a texture pack
loader or any external image file.
