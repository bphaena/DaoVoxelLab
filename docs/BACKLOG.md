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

Contents: [M3](#m3--two-flagship-dungeons) · [M4](#m4--founding-growth-housing--living-economy) ·
[Phase 2.3+](#phase-23--world-seasons-factions--scale) · [Hooks M2 leaves](#hooks-m2-leaves-for-these) ·
[Unsorted](#unsorted)

---

## M3 — Two Flagship Dungeons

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
- `wall-trim-pack` (1/16 wall-mounted lattice windows, signboards, eave brackets, festival
  banners). Not on the remote at the time of writing. M2 builds its hook (`mount: 'wall'`,
  `Furnish`'s trim pass, `src/packs/wallTrimPack.ts`) and will merge it early if it is ready;
  otherwise it lands here.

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

M2 ships the first piece only (a venue's keeper rights loose props in their own building).
Deferred:

- The Innkeeper **tidies and rights** the Inn's props as a standing duty of the role.
- The Innkeeper **serves tea and food**.
- The Innkeeper **assigns rooms**.
- **Physical 2 AM heist / audit checks**: the custodian walks the building at 2 AM and sees for
  themselves what is missing.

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
| `wall-trim-pack` (M4, or M2 if ready) | `mount: 'wall'`, `furnishTrim()`, `src/packs/wallTrimPack.ts`. |
| `school-dojo-pack` | `src/packs/schoolDojoPack.ts`, with a per-role fallback to the existing sect catalog. |
| Venue custodians (M4) | `src/sim/tidy.ts`: the keeper of a place, a tidy task with a headless resolution and a deadline. |
| NPCs lying about whereabouts | `Sighting.said`, the destination a person **announced** on leaving, is stored apart from where they went; speakers repeat only `said`. |
| A dado rail, lattice windows | The block-texture pass keeps zero extra triangles; real relief on walls is trim-pack work. |

---

## Unsorted

*(nothing yet)*
