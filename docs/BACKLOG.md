# DaoVoxelLab — backlog of deferred ideas

The permanent record of everything that has been proposed and deliberately put off, grouped by
the milestone or phase expected to own it. Nothing here is scheduled, designed or promised: an
item becomes real when a plan document (`docs/M*_PLAN.md`) takes it up, and the plan then owns
the detail.

**How this file is used**

- It is referenced from `docs/ROADMAP.md` only. It is **not** linked from any `CLAUDE.md`, so it
  is never read automatically and costs nothing per turn. Open it when planning a milestone.
- When a plan takes an item, move the item's line to that plan's scope and leave a one-line
  pointer here (`→ docs/M3_…_PLAN.md §4`). When an idea is dropped, strike it with the reason;
  do not delete it.
- New deferred ideas go under the milestone they fit, or under "Unsorted" at the end with the
  date and where they came from.
- The project invariants in `CLAUDE.md` apply to every item (headless purity, closed-loop coin
  and goods, nothing halts the economy, destructible and repairable, power against hardness,
  scale, glow budget, no undocumented mechanics, venue-aware prose). Where an item obviously
  strains one, the note says so.

Recorded 2027-01-01 from the owner's M2 planning brief, on top of `main` a083a6c. Branch names
are the parked art and feature branches on the remote on that date; each was only glanced at
(what directories it adds), none was merged or tested for this file.

Revised 2027-01-02 with the owner's decisions on the M2 plan: the `sizeY` upgrade is recorded
as an M3 prerequisite, `wall-trim-pack` and `fast-boss-pack` are recorded with their verified
commits, and the custodian list no longer repeats what M2 ships. The test counts quoted for
those branches are the owner's.

Contents: [M3](#m3--two-flagship-dungeons) · [M4](#m4--founding-growth-housing--living-economy) ·
[Phase 2.3+](#phase-23--world-seasons-factions--scale) · [Hooks M2 leaves](#hooks-m2-leaves-for-these) ·
[Unsorted](#unsorted)

---

## M3 — Two Flagship Dungeons

### Prerequisite: a taller world (`sizeY` 64 → 128)

Both dungeons need more sky than the world has. The world is `768 × 64 × 384` today
(`WORLD_SIZE` in `src/sim/world/spec.ts`); an 82-voxel climb and an aerial boss fight above a
five-floor tower do not fit under a 64-voxel ceiling. **Raising `sizeY` from 64 to 128 comes
first in M3**, before either dungeon is placed. Known places that assume the present height
and have to move with it:

- `src/voxel/Environment.ts`: the **shadow frustum** (it must cover the taller volume without
  losing resolution at street level) and the **cloud altitude** (clouds must clear the new
  peaks and sit above an aerial fight, not in it).
- `src/voxel/FogCurtain.ts`: the fog distance must be measured **horizontally, in XZ**, so
  that a player 80 voxels up a tree does not have the curtain close in or fall away.
- `src/voxel/LanternLightField.ts`: the **vertical height of the light window**
  (`LIGHT_WINDOW` is `[320, 64, 320]`), so lanterns high in a tower or a canopy still light
  their surroundings.
- Also to re-check when it is planned: the world goldens and the generator fingerprint (every
  save is invalidated), chunk streaming budgets, per-frame costs that scale with column
  height, and anything that reads `world.sizeY − n` as a roof limit.
  - Strains: scale and perf (twice the column height); the glow budget is counted per
    landmark from M2 on, which a tall lit tower will need.

### The Dragon Spire

- **5-floor procedural Dragon Spire.** A tower assembled from floor modules, different each
  regeneration. Source: `origin/tower-modules` (`src/voxel/tower/`, a module catalog).
- **The Sky-Breaker Dragon.** The Spire's boss, from `origin/boss-pack` (`src/voxel/bosses/`).
  Its set piece: it **smashes upward through all five ceilings**, floor by floor, and the fight
  ends as an **aerial sky battle** above the broken tower.
  - Strains: every smashed ceiling is block damage, so the dragon needs its own `BLOCK_POWER`
    entry, and the tower must register with `PrefabRegistry` so it can be rebuilt (see the
    regeneration cycle below).

### The Spirit-Tree Climb

- **Giant Hollow Spirit-Tree Climb.** A vertical dungeon inside a colossal hollow tree.
  Source: `origin/tree-dungeon` (`src/voxel/treeDungeon/`).
- **Its encounter ladder**, bottom to top:
  1. Canopy Spiders.
  2. The Silk-Wurm Caterpillar.
  3. The Spirit Cocoon, defended by Bomber Wasps.
  4. The **Airborne Monarch Spirit Butterfly** (the boss, fought in the air).

### Rewards

- **Loot Fountains.** A cleared dungeon pays out as a visible fountain of loot.
  - Strains: closed-loop coin and goods. Whatever a fountain holds has to come from somewhere
    the books can see.
- **Legendary boss drops.** `dragonfang_blade` (the Dragon) and `monarch_wing_blades` (the
  Butterfly). Both ids are already reserved by M1's item tables, and `weapon-door-pack` carries
  two boss-drop blades.
- **Boss-learned Technique Scrolls.** Each boss drops a scroll that teaches its signature
  Technique Rune at the Technique Workbench. M2 reserves the hook (see the last section).

### The regeneration cycle

- **4–5 day layered dungeon regeneration**, in this order:
  `Structure → Monsters → Ripening Loot → Boss`. A cleared dungeon rebuilds its voxels first,
  is then repopulated, its loot ripens over the following days, and the boss returns last.
  - Strains: nothing halts the economy (the cycle needs a headless clock and resolution), and
    the ripening loot is the same closed-loop question as the fountains.

---

## M4 — Founding, Growth, Housing & Living Economy

### Branch merges

Merge, each behind its own adapter seam in `src/packs/` as `weapon-door-pack` was:

- `mahjong-inn` (`src/minigames/mahjong/`, mahjong props)
- `wilderness-setpieces` (`src/voxel/wilderness/`)
- `spacious-town-pack` (`src/voxel/spacious/`)
- `mega-structures` (`src/voxel/megastructures/`)
- `wall-trim-pack` — **verified on `origin` at 1e7dbca** (owner's check: 244/244 tests, build,
  visual QA). Adds `src/voxel/trim/` (carved windows, shop signs, eave brackets, festival
  decor), `scripts/trim-gallery.mjs` and `tests/trim.test.ts`. Its pieces are 1/16 `BoneDef`
  entity sculpts assembled by a `TrimRig` and hung by a `WallMount`, with **no instancing
  yet**. They are **not** 0.25-cell `PropField` props and must not be pushed through
  `PropField`. What it needs here: its own instanced **`TrimField` / `TrimRenderer`**,
  modelled on `DoorField` / `DoorRenderer` (placement rules per prefab wall, shatter and
  hammer-back through `PrefabRegistry`, a draw-call budget, no glow voxels). M2 deliberately
  builds no hook for it (the M2 plan's §8.6 says why).

Parked, not scheduled for a merge yet:

- `fast-boss-pack` — **verified on `origin` at 44912be** (owner's check: 157/157 tests, build,
  visual QA). Adds `src/voxel/moreBosses/` and `tests/moreBosses.test.ts`: three fast boss
  rigs, the **Mountain White Ape**, the **Crimson Eclipse High Priest** (named
  `Crimson Eclipse Priest` in the pack's catalog) and the **Jade-Armoured Warlord**. Parked
  for M3 or M4, whichever finds them a home (a dungeon mid-boss, a wilderness lair, a
  tournament). M2 gives each a head start: a boss art is a row with a `MartialIntent`, and
  the pattern memory is fighter-agnostic (see the hooks table).

### Founding and growth

- **Founding from one Town Hall.** A settlement starts as a single Town Hall.
- **Organic town growth** from there: the town adds buildings as its people and trade need
  them. (`docs/ROADMAP.md` Phase 2 Step 2, "Founding & Growth", is the same work.)

### Player villages and housing

- **Standard-plot prefabs**: ready-made houses for standard plots.
- **Socketed room-builder** for custom Palaces and Sects: rooms joined at sockets.
- **Hammer Landscaping / Flatten tool.**
- **Road painting.**
- **Prefab blueprint editing**, so that a player's changes become the building's blueprint and
  **Builders repair back to the player's version**, not the original.
- **Two ways to place props:** *snap-placed* (NPCs and players) and *free-placed* (players only).

### Shops, fashion and decor as wage sinks

- **In-world Carpenter / Artisan Prop Shop**: furniture and props are bought from a craftsman
  in the world.
- **Tailor Seasonal Fashion**: collections named by season and year, for example
  "Summer Fashion · Year 244".
- **Decor aging and redecorating**: furnishings wear out or go out of style and are replaced.
- Purpose of all three: **perpetual sinks for NPC wages**, so coin keeps circulating.
  - Strains: closed-loop coin. A sink has to pay somebody; nothing may be destroyed.

### Venue custodians

**Tidying is M2's, not M4's.** M2 (§9.3 of its plan) ships shift-based righting of loose props
by each venue's keeper, the Innkeeper included, with a headless resolution and a deadline. It
is not repeated here. What M4 adds on top of that role:

- The Innkeeper **serves tea and food**.
- The Innkeeper **assigns rooms**.
- **Physical 2 AM audits**: the custodian walks the building at 2 AM and sees for themselves
  what is missing (the heist check), instead of the sim simply knowing.

### Caravans and inns

- **Caravan Drivers rent Inn rooms overnight.**
- If there is no room they **sleep in their wagons and complain about it**.

### Player jobs

- **Workplace minigames** for the jobs a player can take.

---

## Phase 2.3+ — World, Seasons, Factions & Scale

### Scale

- **Lazy, on-demand chunk generation**, scaling to a **huge but finite living continent**:
  `4,096 × 128 × 4,096` voxels, **15–30 towns**, **4–6 kingdoms**.
  - Strains: generation is deterministic and ends with `world.seal()` today; saves key on a
    generator fingerprint; per-frame cost must not depend on world size.

### Seasons and festivals

- **Four seasons** as both a visual cycle and a simulation cycle.
- **Cyclic festivals**: decorations, market surges, social gatherings.

### Factions

- **Faction creation and management.**
- **Faction dialogue**: recruitment, negotiations, planning, delegation.

### Conversation

- **Two-way, proactive and interrupting NPC conversations**: NPCs start conversations, and can
  break into one.

### Hygiene

- **Hygiene and cleanliness** feeding **social rumours**.
- Late game: **Cleanliness Qi Arts**.
  - Strains: no undocumented mechanics (a cleanliness stat must exist in code before any line
    mentions it).

### Destruction

- **Full structural-collapse gravity pass**: unsupported structures fall.

### Legendary world events

- **The Imperial Tribute Caravan.**
- **Grand Martial Tournaments.**

### Techniques over time

- **Technique Schisms**: branches of a sect mutate the player's techniques over centuries.
  (Builds on M2's schools and forms, and on `docs/ROADMAP.md` Step 5, "Deep History &
  Generations".)

### Portraits

- **Layered anime paper-doll portraits**, when external PNG art packs are ready.
  - Note: this would be the project's first external image asset; everything drawn so far is
    generated in code.

---

## Hooks M2 leaves for these

So that later milestones attach without rework (`docs/M2_DOJO_TECHNIQUES_PLAN.md` has the detail):

| Later item | Hook in M2 |
|---|---|
| Boss-learned Technique Scrolls (M3) | `RuneDef.source` admits `'boss'`; `learnRune(id, { k: 'scroll', item })`; `forms.ts` reserves boss form ids. No boss rune ships, and no UI names one. |
| Bosses that read the player (M3) | `PatternMemory` and the feint choice in `src/combat/counterMath.ts` are fighter-agnostic; M2 gives them to Master Shen and the senior disciples only. |
| Boss arts (M3) | Every enemy art carries a `MartialIntent`; a new boss art is a row with an intent and is counterable from day one. |
| More schools and sects; Technique Schisms | `SCHOOLS` is a table keyed by school id; a form is a named recipe owned by a school. |
| `wall-trim-pack` (M4) | None, on purpose: M2 builds no `PropField` plumbing for it. The model to copy is `DoorField` / `DoorRenderer`. |
| `school-dojo-pack` | Merged in M2 Step 0 behind `src/packs/schoolDojoPack.ts`; a second school's compound is another blueprint behind the same seam shape (anchors, doors, tagged props). |
| A taller world (M3) | M2's dojo reads its roof limit from `world.sizeY` and its seat from the terrain; the glow budget is per landmark. |
| Venue custodians (M4) | `src/sim/tidy.ts`: the keeper of a place, a tidy task with a headless resolution and a deadline. Serving, rooms and the 2 AM audit hang further duties on the same keeper. |
| NPCs lying about whereabouts | `Sighting.said`, the destination a person **announced** on leaving, is stored apart from where they went; speakers repeat only `said`. |
| A dado rail, lattice windows | The block-texture pass keeps zero extra triangles; real relief on walls is trim-pack work. |

---

## Unsorted

*(nothing yet)*
