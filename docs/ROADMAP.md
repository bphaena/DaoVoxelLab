# DaoVoxelLab — Official 2-Phase Master Roadmap

This is the agreed sequence. Every session builds the **current step only** and stops at its playtest stop.
Detailed engineering for Phase 1 Steps 1–2 lives in [`MILESTONE1_PLAN.md`](./MILESTONE1_PLAN.md).

## Phase 1 — ONE Living Village (`256×64×256` fixed region)

### Step 1 — `IT'S ALIVE!` (= Milestone 1 Pieces 1 + 2 → **Playtest Stop #1**)
- Self-feeding living village with 17 employed, named villagers.
- Chief managing real villager wants and taxes.
- Builders repairing damage, through a job pipeline with a `repair | construct` blueprint hook.
- **Player can step into ANY village job for coins** (farm, chop, mine, repair, patrol), paid out of the village treasury.
- Village Ledger (`L`).

### Step 2 — `PUT 'EM UP` (= Milestone 1 Piece 3 → **Playtest Stop #2**)
- Destructible Monster Cave, populated.
- **Occasional Monster Food Raids** leaving the cave to steal village food, so Guards visibly defend the town.
- **Dojo Master**: spar with him; he teaches Skill #1 first and Skill #2 at a higher level.
- Blacksmith forging better swords from monster and cave materials.

### Step 2.5 — Combat feel, scale and guard pursuit (after Playtest Stop #2)
- Destruction tiers: sword combo and starter Qi skills carve nothing; only the Qi Rocket and the Stone Guardian crater.
- `C` Shockwave Slam buffed (wider, harder, pops enemies up and out, floor stays whole).
- Guards chain roof-to-roof leaps and blitz; combat NPCs hop pits and gaps in torn-up ground.
- Guardian's Hall at twice the floor with a 13-voxel vault; bigger grotto, camp and tunnels; four flat meadows.
- The three prefab packs merged into one 40-building catalog.

### Step 3 — `WORDS TO ME` (→ **Playtest Stop #3**)
- **3A**: Fact-Graph, Personalities and Lego Building-Block Dialogue.
- **3B**: Autonomous NPC Brains, Romance, Rivalries, Schemes and Local Succession.
- **Built as one vertical slice** (plan: [`STEP3_PLAN.md`](./STEP3_PLAN.md)):
  - `src/social/` and the micro-props merged; 53 shatterable props furnish the existing buildings (rocket and
    Guardian slam shatter them; builders and the Repair Hammer restore them).
  - `src/bridge/SocialBridge.ts` (pure) joins the 17 villagers of `src/sim/` and `src/social/`: one cast, one clock,
    one set of wallets. World → social by real witnesses (sightline / same room / proximity); social → world as
    speech bubbles, duels, crime reports, heat and exact coin transfers.
  - `E` on any villager opens the Lego conversation panel (earshot, pull aside, quick replies, composer, follow-ups,
    village business buttons); the Ledger gains **Chronicle & Web**.
  - Courts and jail in `src/sim/justice.ts`: reported crime → hearing at the Jade Cloud Pavilion → fine to the
    treasury and/or the cell; the player pays, surrenders, waits, bribes or blasts the Iron Cell Bars.
  - The seat in `src/sim/chief.ts`: step-down by trust, succession vote by Standing, emergency vote by scandal;
    Chief powers (head tax 0–5, wants and bounties, pardon / sentence, **commission a building** from the 40-prefab
    catalog onto a meadow plot, raised by the builders through the `construct` job).
  - Dojo training masters no longer attack first.

## Phase 2 — A Whole New World

### Step 1 — `A Tale of Two Cities` (→ **Playtest Stop #4**)
Engineering plan and as-built notes: [`PHASE2_STEP1_PLAN.md`](./PHASE2_STEP1_PLAN.md).
- **3D Chunk Streaming + Off-Screen Headless Sim.** A 768×64×384 world whose voxel data is always
  kept and whose meshes stream; every town is a headless sim that keeps its hours off screen and
  gets bodies when the player is near. Settlements are a list, never `town1` / `town2`.
- 2nd village (Redstone Gorge) + the Trade Road + Cart Merchants, comparative advantage, with coin
  conserved across towns, caravans, escrow, stashes and the player.
- `Famine` (harvest cut to about a third) and `Feast` (harvest doubled) events, with relief on credit.
- Regard, stance, tariffs, gifts and embargoes between the two Chiefs; news and rumours that travel
  with the carts.
- Road threats: bandits, cultists, wolves and the spirit boar; live ambushes near the player, dice
  elsewhere; wardens; robbing a cart yourself.
- Notice Board contracts, building labels, the alarm bell with compass and edge arrow, and the
  Stone Guardian's leap out of a crater.

### World Polish & Spatial Standard (between Step 1 and Milestone M1)
- Emerald Hollow's original interiors rebuilt to the spacious standard: doorways ≥ 3 × 4, ceilings ≥ 5 clear
  (6 in halls), open floor around furniture. The standard is in `src/voxel/CLAUDE.md` and binds every later building.
- Smooth indoor camera; the notice board, wardrobe and weapon rack trimmed to the cultivator's scale.
- `PALETTE_THEMES` and `stampBlueprint(..., { remap })`; `XL_SQ` 31×31 and `XL_RECT` 35×23 footprints.
- A **Why?** follow-up that gives the recorded cause of a vow, feud, punishment, repair, stance, tariff or robbery.
- `[E] Hail` from the ground beside any part of a caravan: route and cargo, the road, the word they carry.

Phase 2 continues after Step 1 as four numbered milestones, **M1–M4**. Ideas deliberately put off,
grouped by the milestone expected to own them, are recorded in [`BACKLOG.md`](./BACKLOG.md).

### Milestone M1 — Combat Core, Gear, Voxel Durability, Market & Save/Load
Plan and as-built notes: `docs/M1_COMBAT_CORE_PLAN.md`. Screenshots: `docs/screenshots/m1/`.
- **Combat.** Six weapon classes and fists on one combo driver, each with a Heavy (hold `LMB`) and a Dash art;
  four materials; the Kick; lock-on (`MMB` / `` ` ``); one defensive gauge, **Strain**, for the player and every
  armed fighter, with Perfect Parry and Guard Break. Guards block and strafe, cultists cast ground runes, the
  Stone Guardian sweeps, throws boulders and stomps.
- **Destruction is power against hardness.** Every block has a hardness tier and durability, cracks in three
  stages (one instanced overlay) and breaks at zero; three launcher tiers; Fortress Stone and Warded Wall; a Siege
  Yard beside each dojo. The hammer and the builders mend cracks.
- **Doors and loose props.** Doors open for `E` and for villagers, burst under a kick from the front and shatter
  only under a blast. Stools, small tables, crates and barrels fly, break and are put back.
- **Gear and counters.** The Inventory (`I`): three weapon slots, three look slots, a 24-slot bag. Inn, Forge and
  Market counters in both towns trade at the posted bid and ask out of real stock and treasury; the Market sells
  looks; the smith's book (`T`) commissions, reforges and keeps a shelf. Coin and goods stay closed-loop.
- **Save and load.** One JSON file holds the realm, the player and the world's difference from generation;
  `Export save` / `Import save…` in the Inventory. A file from another world is refused whole.

### Milestone M2 — Mountain Forest Dojo, Schools, Technique Workbench, Combat Polish & Block Textures
Plan: `docs/M2_DOJO_TECHNIQUES_PLAN.md`. Built in three gates, each ending in an audit and a stop for the
owner's review and playtest; a gate reaches `main` only when the owner says so.
- **Gate A — feel and M1 QA fixes.** A pure keyframe pose layer with full-body move sets for fists and the six
  weapon classes; a waist and elbows on the avatar; the weapon in the hand (both hands for a pair, the off hand
  on the shaft of a two-handed weapon); socket-sampled tip trails; data-driven Heavy and Dash-art payoff;
  **Air juggle**. A damped lock-on camera with a wide free look; a truthful "Where is X?"; more kickable props,
  and keepers who tidy their own venue.
- **Gate B — block textures.** 16×16 tiles in one array texture on the chunk material: no new attribute, draw
  call or triangle, and the far field unchanged.
- **Gate C — the dojo, schools and techniques.** The Cloud-Crane Mountain Dojo above Emerald Hollow with its
  trail, wood and trail packs; the Cloud-Crane Martial School (rank, Cloud-Crane standing, manuals); the
  Technique Rune Workbench (runes compiled into techniques by one executor; today's three skills become forms);
  readable counters, the Counter Clash and feints.

### Milestone M3 — Two Flagship Dungeons
- Two dungeons with boss fights and boss-learned scrolls, on a taller world (`sizeY` 64 → 128).

### Milestone M4 — Founding, Growth, Housing & Living Economy
(absorbs the former "Step 2 — `Founding & Growth`"; Phase 2 then resumes at Step 3)
- Founding a new settlement from 1 Town Hall where everyone lives and works until Builders construct homes and workshops.
- Villages organically growing into towns and cities.
- Housing, and the parked art and feature packs that need their own fields and renderers.

### Step 3 — `Kingdom-Scale Social`
- Multi-city kingdoms, vassals, distant rivalries.
- High-level political social sim running alongside local village life.

### Step 4 — `Xianxia Endgame World`
- The Tower + Heavenly Realm (NPCs hear and talk when you clear floors).
- Sects, Mystical Mountains (rare skills / items / meditation).
- Exiled-Villager Bandit Camps, Wilderness Monster Caves.

### Step 5 — `Deep History & Generations`
- Generational families, multi-century history.
- Cherry-picking proven soak / determinism invariants.

---

## Standing rules (carry into every step)

1. `src/sim/`, `src/social/` and `src/bridge/` stay pure and headless: no Three.js, no DOM, seeded RNG only, Vitest soak tests. Embodiment (`src/npc`, `src/voxel`, `src/ui`) hydrates from it and can be dehydrated at any time.
2. No fake money, no fake goods: coin is a closed loop (`treasury + villager wallets + player coin` is constant); every good is produced by a recipe that consumed its inputs.
3. No villager may ever halt the economy: travel deadlines, the 6-second unstuck watchdog and role fallbacks stay in force.
4. Everything built is destructible and hammer-repairable through `PrefabRegistry`.
5. Each step ends with: all Vitest suites green, `npm run build` clean, Playwright screenshots audited by a sub-agent, push to `main`, then stop for the owner's playtest.
