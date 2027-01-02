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

Revised 2027-01-02 (second pass, before M2 Gate B) with the owner's brainstorm decisions and
the new shelf branches. Every branch quoted below with a commit and the word **verified** was
checked by the owner (tests, build, visual QA); the commit ids were read back from the remote
with `git ls-remote` on that date and match. None of those branches is merged, and nothing in
this pass is scheduled: the entries record what was decided so that the plan that takes each
one up starts from it.

Contents: [M3](#m3--two-flagship-dungeons--aerial-combat) · [M4](#m4--founding-growth-housing--living-economy) ·
[Phase 2.3+](#phase-23--world-seasons-factions--scale) ·
[Deep History](#phase-23--deep-history-step-5) · [Hooks M2 leaves](#hooks-m2-leaves-for-these) ·
[Unsorted](#unsorted)

---

## M3 — Two Flagship Dungeons & Aerial Combat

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
- **Bottom-Up Dragon Spire Breach** (owner's decision, 2027-01-02). Source:
  `origin/spire-dungeon-pack` — **verified at 83843bb**. The fight is staged from the bottom,
  not the top:
  1. **Stage 1** is fought in the **Underground Vault** beneath the tower.
  2. **Stage 2**: the Sky-Breaker Dragon blasts **straight up** through all five ceiling seals,
     which are aligned one above the other for exactly this:
     `Vault → F1 → F2 → F3 → F4 → Open-Sky Ruined Crown`. The player follows it up the shaft
     it has just made, and the fight ends as aerial combat over the crown.
  - Strains: the five seals are block damage (the dragon's own `BLOCK_POWER` entry, above)
    and part of a registered prefab, so the regeneration cycle can put them back; the shaft
    needs the taller world; the aerial stage needs the flight work below.

### Aerial sword-riding combat

- **Flying Sword proficiency.** Riding the sword is a skill that grows: from a "baby deer"
  wobble at the start to a "magical F-35" at mastery (the owner's phrase: *fighter jet meets
  skateboard*).
- **Passive airborne Qi regeneration**, so a fight can stay in the air.
- **A dedicated `AerialLockOn` mode** that does not break while the player is flying (M2's
  lock-on anchor is the base it extends).
- **Grapple slingshot speed bursts**: the grapple flings a rider, and the speed it gives is
  the input to the next item.
- **Kinetic Sword Slash**: a slash whose damage scales with the rider's velocity, stated as
  **damage per u/s** of speed.
- **A pluggable `FlightStyle` interface from day one**, so the sword is only the first
  style. The others plug into the same seam: **Flying Clouds**, **Air-Running**, **Ice-Path
  Running** and **Summonable Flying Mounts** (a mount that dies goes on a cooldown before it
  can be summoned again). Source for the mounts: `origin/aerial-mounts-pack` — **verified at
  0d42603**.
  - Strains: no undocumented mechanics (proficiency, airborne Qi regeneration and the
    per-speed damage each need a README entry and a number in code before any line names
    them); power against hardness (if a Kinetic Slash can mark blocks it needs a
    `BLOCK_POWER` entry: see body impacts below).

### Character weight and body durability (anime wall-smash and craters)

- Every fighter gets a documented **`mass`** and **`bodyHardness`**, and block damage gains
  a **`BLOCK_POWER.bodyImpact`** entry.
- **High-speed knockback** (a boss slam, a heavy Force technique, a Kinetic Slash above a
  speed threshold) throws a body hard enough that it **punches a body-sized hole through
  Light and Medium walls**, or **cracks Heavy stone and leaves a crater in the ground**. The
  outcome is decided by `BLOCK_HARDNESS`, like every other source of block damage, and the
  hole goes through `PrefabRegistry`, so Builders repair it.
- The flight of the body uses **swept collision**, and it recovers to a place it can stand
  through **`nearestStandable`**, so nobody ends up inside a wall.
  - Strains: this changes a stated invariant (`CLAUDE.md`: "Only launchers and the Stone
    Guardian breach Medium and above"). The plan that takes it up rewrites that line and
    the README together; until then the invariant stands as written.

### Spacious fast-boss arenas

- **Purpose-built, spacious arenas** for acrobatic and hovering bosses, which do not fit the
  town-scale rooms. Source: `origin/loot-and-arenas-pack` — **verified at 2c88303**: the
  **Spirit-Peach Ridge Clearing**, the **Sunken Eclipse Sanctum**, and ten loot, relic and
  shop props. (The three `fast-boss-pack` rigs parked under M4 are the obvious tenants.)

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
- **Hybrid closed-loop Boss Hoards** (owner's decision, 2027-01-02): the answer to where a
  fountain's contents come from.
  - A real **`bossHoards` wallet in `WorldState`**, counted by the Ledger like every other
    purse, so the books still read `books balance ✓`.
  - It is **fed by what monsters actually take**: monster raids and road ambushes pay their
    plunder into the hoard of the boss they answer to. Optionally a town treasury posts a
    **Clearing Bounty**, which is treasury coin paid out on the clear, not minted.
  - A cleared boss **erupts in a Loot Fountain** holding the hoard's coin and goods,
    **Qi-ripened spirit materials** (the "Ripening Loot" layer of the regeneration cycle),
    **Legendaries** and the **Boss Technique Scroll**.
  - Legendaries: `origin/legendary-weapons-pack` — **verified at 4f84b5e**, six boss weapons,
    one per weapon class (class-complete).
  - Strains: closed-loop coin and goods. Spirit materials and Legendaries are goods, so each
    needs a recipe that consumed inputs (Qi over days is the stated input for ripening; the
    plan must say what a Legendary consumes).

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
- **Custom Prefab Maker / Editor and blueprint import / export** (owner's decision,
  2027-01-02; it supersedes and widens "Prefab blueprint editing" above). **Prefabs stay the
  core building unit.** An in-world editor with a **world-seed preview** (the prefab shown
  as the generator would stamp it) and **JSON blueprint import and export**; Builders repair
  to the **player-edited blueprint**.
- **Two founding paces.** *Governor mode*: fast, paid for in coin, the town builds itself.
  *City-State mode*: hands-on, the player places and edits.
  - Strains: destructible and repairable (an imported blueprint must register with
    `PrefabRegistry` under a unique name and pass the spacious-interior checks before it
    can be stamped); closed-loop goods (a blueprint costs its materials).

### Settlers and immigration

- **Organic settler migration under an immigration policy.** People come because of
  **recruitment**, **Notice Boards** and **travelling rumours of the town's immigration
  policy**. Who comes depends on the policy: **unhappy migrants from other towns**,
  **non-criminal wanderers and orphaned heirs**, and, **if the gates are wide open,
  unsavoury and outlaw types** as well.
  - Strains: the rumours are social-engine facts that travel, not a global flag; a person
    who moves takes their coin with them (closed loop).

### Player estates, room stewards and interactable props

- **Room Stewards / Castle Maids.** Extend M2's `src/sim/tidy.ts` (the keeper of a place)
  so that a player estate assigns **a maid or steward per room**. Their duties: **refill
  burning candles** (candles burn down, and wax is bought: a closed-loop wax sink), **fix
  and tidy props**, and **prepare and serve meals**. Estate source:
  `origin/player-manor-estate-pack` (1624ee3).
- **Interactable props.** `origin/interactable-props-pack` — **verified at dd843e7**:
  **hinged chests**, and **display crates and barrels whose contents are visible**. The
  same pack carries the seated poses the mahjong table below uses.
  - Strains: nothing halts the economy (each duty needs a headless resolution and a
    deadline, as tidying has); a chest's contents are goods in a stash the Ledger counts.

### Tavern nights

- **Nightly Tavern Mahjong.** Animated, **seated** Mahjong as the tavern's centrepiece
  every night, with **open seats the player can drop into**. Sources: `origin/mahjong-inn`
  (the game, already listed under branch merges) and `interactable-props-pack` (the poses).
- **Staggered bedtimes.** NPCs go to bed by schedule at different hours, so the room
  empties gradually instead of all at once.
  - Strains: closed-loop coin if stakes are real (a stake moves between purses; nothing is
    minted or lost).

### Mail (regular and magical)

- **Extend `dispatchCourier`** (`src/sim/world/caravan.ts`) into a mail system:
  - **Mundane mail**: horse couriers, and **Carrier Birds** that fly and **can be
    intercepted**.
  - **Magical Mail**: faster and warded (**spirit cranes**, **jade slips**).
- **Letters.** Anything that can be **asked in Lego Dialogue can be sent by letter**.
- **Parcels.** Anything that can be **sold can be shipped, for a fee**, closed-loop.
- **Security matches the payload.** **Royal Orders and rare secrets travel with elite
  couriers and escorts, never with scrubs**; an ordinary letter goes with whoever is riding.
  - Strains: nothing halts the economy (every letter and parcel needs a deadline and a
    headless resolution, lost and intercepted included); closed-loop coin and goods (the fee
    pays the carrier; an intercepted parcel is in somebody's stash, not gone).

### World "Event Seeds" (evolving threats → dungeons → city sieges)

- **Undeveloped wilds sprout evolving footprints in three stages.** Left alone, a seed
  **escalates**: into a **lair**, then a **boss sanctum**, then **hoard raids** and finally a
  **city siege**. Sources: `origin/event-seed-thunder-pack` — **verified at 43eb589**, and
  `origin/event-seed-wyvern-pack` — **verified at 0fb9fde**.
  - Strains: nothing halts the economy (each stage needs a headless clock and resolution);
    the raids feed M3's `bossHoards`; a siege is block damage through `BLOCK_POWER` and
    `BLOCK_HARDNESS` on registered prefabs.

### Additional verified shelf packs

Parked with the others; each gets its own adapter seam in `src/packs/` when a plan takes it.

- `origin/library-archive-pack` — **verified at d35e8cb**: the **Grand Imperial Archive**,
  the **Royal Manual Vault** and ten scholarly props. (The Deep History items on historians,
  librarians and vaulted manuals are its use.)
- `origin/rival-dojos-pack` — **verified at 345a2bc**: the **Iron-Fist Foundry** and the
  **Bamboo-Mist Sword Pavilion**. (Compounds for M2's `SCHOOLS` table: "More schools and
  sects" in the hooks table.)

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

## Phase 2.3+ / Deep History (Step 5)

`docs/ROADMAP.md` Step 5, "Deep History & Generations". Owner's decisions of 2027-01-02.

### Deep-time cultivation and closed-door meditation

- **A 500–1,000 year ascension arc.**
- **Stepped closed-door meditation**: seclusions of **10 → 25 → 50 → 100 years**. Short
  sessions are what advance a cultivator early (late on they only recharge);
  **multi-decade seclusions are mandatory in the late game**.
- **Affinity and Calamity Sense interrupts.** A cultivator in seclusion senses when someone
  they are bound to, or the world itself, is in danger, and must choose: **break the
  seclusion and forfeit its progress, or let the world burn and rebuild afterwards**.
- **A multi-resolution seclusion simulation**: the economy advances in **monthly or seasonal**
  steps and the social drama in **weekly or bi-weekly** steps while the player is secluded,
  run in a **Web Worker** (and natively in a future desktop build).
  - Strains: headless purity is what makes this possible (the sims already run without a
    clock or the DOM); the coarse steps must conserve coin and goods exactly as the fine
    ones do, and must resolve every deadline they step over.

### Aging, families and rejuvenation

- **Family trees** for NPCs and the player; **human life cycles** (birth, aging, death).
- **Cultivation extends lifespan**, and a **breakthrough rejuvenates appearance**.
  - Strains: closed-loop coin (an estate is inherited, never deleted).

### Historians, librarians and royal-vaulted manuals

- **Tax-funded Historians** record events into **Books**.
- **Librarians** buy, copy, sort and sell books, and **archive skill manuals**.
- **Rare and one-time-use manuals are locked in Royal Vaults by decree.**
- Buildings: `library-archive-pack` (M4, above).
  - Strains: closed-loop coin and goods (a copy consumes paper and ink and a scribe's time;
    the historian's wage is tax coin); a one-time-use manual is a good that a recipe
    consumes.

### Kin investigation and flashbulb memory

- **Tiered causal pruning.** Milestone `Fact.causeId` chains are kept permanently; lesser
  chains are pruned by tier.
- **Kin investigation.** Close kin who did not witness an event **investigate on their
  own**: they question witnesses and read the Chronicles to reconstruct the `Why?` chain,
  then pin it, **lies and cover-ups preserved as they were told**.
- **Flashbulb memory.** A `{ at, doing }` snapshot is taken for everyone at the moment of a
  milestone event, so a person can answer *"Where were you?"*, with **trait-driven regret
  clauses**.
  - Strains: venue-aware prose (the answer names a real place and activity from the
    snapshot); no undocumented mechanics.

### The calamity cycle, god trials and the prosperity cap

- **A world calamity every 500–1,500 years**: an escalating calamity boss. **Failure wipes
  about 90 % of the world and loses libraries and crafts** (which is what the historians and
  vaults are a hedge against); **backup heroes exist**, so the world is not lost with the
  player.
- **God Trials / Choices** that are not combat.
- **Post-ascension stewardship** of the world, up to a **maturity power cap at 4,000–5,000
  years**.
- **Alternate Dimensions / Secret Realms**: dives that skip months or years of world time.
  - Strains: nothing halts the economy (a wipe is a headless resolution with books that
    still balance: what is destroyed is recorded as destroyed, not silently dropped).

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
