# DaoVoxelLab — 3D Voxel Kinetic Playground

A standalone, fun-first **destructible voxel Xianxia town** built with **TypeScript + Vite + Three.js**.
It started as a pure movement + destruction feel test:

> Can a stylish, fully destructible voxel town feel genuinely **electric** to move around in,
> blow up, repair with a hammer, and sling skills in?

**Milestone 1 · Step 1 — "It's alive!"** turns that town into one living, self-feeding village:
a 256 × 64 × 256 region (farms, woods, an iron quarry, a cliff cave) where 17 named villagers farm,
chop, mine, bake, smith, haul, eat, sleep, patrol and hammer your rocket craters shut — and where you
can take any of their jobs for real coin. See [`docs/ROADMAP.md`](docs/ROADMAP.md) and
[`docs/MILESTONE1_PLAN.md`](docs/MILESTONE1_PLAN.md).

Runs in any desktop browser with WebGL2. No engine install.

## Screenshots

| | |
| --- | --- |
| ![Golden-hour town overview](docs/screenshots/1-golden-hour-overview.jpg) | ![Night, lantern-lit](docs/screenshots/2-night-lantern-overview.jpg) |
| ![Flying Sword over the rooftops](docs/screenshots/3-flying-sword-rooftops.jpg) | ![Grapple tether and rocket crater](docs/screenshots/4-grapple-and-rocket-crater.jpg) |
| ![Repair Hammer ghost voxels](docs/screenshots/5-hammer-repair-ghost-voxels.jpg) | ![Fire Master, Qi Shield and Feel Tuner](docs/screenshots/6-fire-master-shield-tuner.jpg) |

### The living village

| | |
| --- | --- |
| ![The whole region by day](docs/screenshots/village/v01-region-day.jpg) | ![Village streets](docs/screenshots/village/v02-village-day-streets.jpg) |
| ![Farmer in the wheat](docs/screenshots/village/v03-farmers-in-wheat.jpg) | ![Blacksmith at the anvil](docs/screenshots/village/v06-blacksmith-at-the-forge.jpg) |
| ![Builders repairing a rocket crater](docs/screenshots/village/v09-builders-repair-rocket-crater.jpg) | ![The Chief's job board](docs/screenshots/village/v11-chief-job-board.jpg) |
| ![Village Ledger](docs/screenshots/village/v14-village-ledger.jpg) | ![The cliff cave](docs/screenshots/village/v15-cave-entrance.jpg) |

### Put 'em up: guards, the monster cave, raids and the Dojo Master

| | |
| --- | --- |
| ![Guards answer a wanted player](docs/screenshots/combat/c01-guards-wanted-spear-thrust.jpg) | ![A gold parry staggers the guard](docs/screenshots/combat/c04-gold-parry-staggers-the-guard.jpg) |
| ![Guards defend the food from a raid](docs/screenshots/combat/c06-raid-guards-defend-the-food.jpg) | ![Slimes in the cave grotto](docs/screenshots/combat/c09-cave-grotto-slimes.jpg) |
| ![Ledge slingers in the raider camp](docs/screenshots/combat/c13-ledge-slingers-lob-stones.jpg) | ![Stone Guardian slam telegraph](docs/screenshots/combat/c14-stone-guardian-slam-telegraph.jpg) |
| ![Sparring with Master Shen](docs/screenshots/combat/c22-dojo-master-sparring.jpg) | ![Thunder Palm](docs/screenshots/combat/c25-skill-thunder-palm.jpg) |

## Quick start

```bash
npm install
npm run dev
```

Then open the URL Vite prints (default **http://localhost:5173**) and click the page to capture the mouse.

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the Vite dev server with hot reload |
| `npm test` | Run the Vitest suites (voxel engine, world generation, headless village sim + 100-day soaks with raids and alarms, cave + monster brains, pathfinder + rocket fuzz, embodied village, movement, combat + parry gate + guard brain) |
| `npm run build` | Type-check (`tsc --noEmit`) and build a production bundle into `dist/` |
| `npm run preview` | Serve the production build locally |

Requires Node 20+.

## Controls

| Input | Action |
| --- | --- |
| `W A S D` | Run |
| `Space` | Jump · double jump · **wall-run** (near a wall while moving) · wall-kick · jump-cancel a grapple |
| `Shift` | Directional **dash** (costs 1 stamina pip) — jump right after for a **dash-jump** · Qi-boost while flying |
| `E` | **Talk / work** when a prompt shows (Chief, Needs Board, **Dojo Master**, wheat, tree, ore, Harvest Barn, Inn) — otherwise **Qi grappling hook** (quick-cast) |
| `F` | **Flying sword** on/off (quick-cast) — `W` flies where you look, `Space` rises, `Z` sinks (`Ctrl` sinks too, but `Ctrl`+`W` is the browser's close-tab shortcut, so the game asks before leaving) |
| `1`–`5` / scroll | Hotbar |
| `LMB` | Use the active slot |
| `RMB` | **Qi Shield** — tap it right as a blow or projectile lands for a **GOLD parry** that reflects it. Mashing does not work: after you lower the shield the gold window needs **0.45 s** to re-arm (raise it sooner and you still get a normal Qi-draining block) |
| `C` | **Qi Shockwave Slam** — leap and slam: radial shock, knockback, a shallow crater (taught by the Dojo Master) |
| `V` | **Crescent Sword Wave** — a piercing blade of Qi down the crosshair (Combat Level 2) |
| `Q` | **Thunder Palm** — point-blank burst with a big launch (Combat Level 3) |
| `T` / `Y` | At the Iron Crane Forge while the smith is working: **temper** your sword / **donate** ore and shards |
| `R` | Quick-swing the repair hammer |
| `L` | **Village Ledger** — stock, coin, wants, repair jobs, and what every villager is doing |
| `[` / `]` | Village time slower / faster (pause, ×1, ×2, ×4, ×8) |
| `N` | Skip to dusk / dawn (the village clock runs day and night by itself) |
| `G` | Reset the whole town's voxels (the economy keeps running) · `Shift+G` starts a brand-new village |
| `Tab` | Open the live **Feel Tuner** drawer |

### Hotbar

1. **Sword** — `LMB` three-hit slash combo, `RMB` Qi Shield
2. **Qi Grappling Hook** — latch any voxel surface, reel + swing, jump-cancel for huge air
3. **Flying Sword** — sword-surf flight with banking and a boost trail
4. **Qi Rocket** — carves a real 3D crater, launches debris, and rocket-jumps you if fired at your feet
5. **Repair Hammer** — while it is selected, damaged buildings show translucent **ghost voxels**; swing to snap them back in chunks

### Training masters (in the Dojo courtyard)

They only fight you **inside the dojo ring** (the courtyard, its walls and the air above it). Walk past in the street
and they hold their fire; hit one from outside and that master answers back for a few seconds.

- **Orb Target** — passive, bobs and orbits; shows floating damage numbers.
- **T-Posing Fire Master** — telegraphs, then slings fireballs *at* you. Practise the gold parry and dashing around cover.
- **T-Posing Sky Master** — lobs high-arc orb barrages *near / above* you. Practise flying, grappling and air dodges.

## Put 'em up (Milestone 1 · Step 2)

- **The village fights back.** Villagers and guards can be hit and knocked about — and they remember it. Vandalism
  or assault that somebody *sees* raises the village's heat: **calm → guards wary → WANTED**. Wanted, the neighbours run
  indoors and the guards come for you with telegraphed **spear thrusts** (parry them gold and the guard staggers),
  **qinggong leaps** onto whatever roof you thought was safe (and the next one, and the one after), and **led Qi bolts** that never leave a crater in their
  own village (reflect those too). Break line of sight and the heat cools; being knocked down settles the debt.
  Standing earned by helping the village makes it forgive faster.
- **The cave has tenants.** In the north-east cliff: a grotto of **Cave Slimes** (ballistic hops, squash and stretch,
  each splits once), a **Goblin Raider** camp (cleaver runners on the floor, slingers on the ledges lobbing parryable
  stones) and, in the Great Hall, the **Stone Guardian** — a crystal golem with an **unblockable** red-gold ground slam
  that carves a real crater, 3-orb volleys (5 in phase two) that crack its core open for a few seconds if you reflect
  every orb, and a charge that goes straight through walls. Cleared chambers refill after 2 in-game days (the boss
  after 4), never while you are inside.
- **Food raids.** Every two or three days, while the cave is occupied, a pack leaves the cliff for the **Harvest
  Barn** or the **Bakery**. Raiders that reach the bins carry off real bread and grain (the Ledger shows it, the Chief
  starts wanting it), and the guards turn out to fight them in the street. Watch, or join in: raid kills pay bonus XP
  and Standing. The **Summon Raid Now** button in the Feel Tuner starts one on demand.
- **Master Shen, the Dojo Master,** stands in the Dojo courtyard. `E` to talk: he will **spar** (break his poise before
  he lands four touches; it costs you nothing but pride) and he teaches the three Qi skills as your **Combat Level**
  rises — the Slam at once, the Crescent Wave at level 2, the Thunder Palm at level 3. XP comes from sparring, cave
  kills and raid defence. The Feel Tuner's **Unlock All Skills** switch skips the grind for sandbox testing.
- **Drops and the forge.** Monsters drop voxel pickups — iron ore, spirit shards, the Guardian's Core. Take them to
  the Iron Crane Forge while Tie Dachui is at work: `T` **tempers** your sword (three tiers, ×1.25 / ×1.5 / ×1.8
  damage) using your shards and **real iron bars from the village store**, `Y` **donates** your ore and shards to the
  village for Standing.

Scenes and the combat perf probe are regenerated by `scripts/combat-shots.cjs` (`docs/screenshots/combat/`). With
monsters, guards and a live raid in play the whole game step still averages about **0.15 ms** (p95 0.4 ms, worst
frame 2 ms), in the doubled Guardian's Hall included.

## Step 2.5: combat feel, scale and guard pursuit

What changed after Playtest Stop #2:

- **Destruction is a tier, not a default.** The whole LMB sword combo (finisher and its wave included) and the three
  starter Qi skills — `C` Slam, `V` Crescent Wave, `Q` Thunder Palm — remove **zero** solid voxels: a blade that meets
  stone leaves a fading cut of light on it and throws sparks and dust. Craters belong to the **Qi Rocket** (slot 4) and to the **Stone
  Guardian's** slam and charge. Guard bolts and the practice masters' orbs leave the scenery alone too. The table is
  one constant (`CRATER` in `src/combat/combatMath.ts`) and a test scans the sword and skill code for carve calls.
- **The `C` Shockwave Slam hits like it sounds.** Quicker wind-up, a ring of radius 7 (was 6), 60 damage at the
  centre (was 45), hit-stop and a screen thump on landing, a bright wave racing across the floor to the edge of the
  blast, and everything caught in it thrown **up and outward**. The floor cracks open in glowing lines for a couple
  of seconds, then closes without a scratch.
- **Guards do not let go.** A guard with no walking route to you — you hopped to the next roof, dropped to the street,
  put a canal or a crater between you — **leaps**: level, down, or up, 19 voxels a bound, again 2.2 s later, chaining
  roofs until he lands a spear's length away (each guard on his own side, never on a comrade). On open ground he closes the last stretch in a **blitz** sprint and
  keeps his bolts for targets he cannot reach quickly.
- **Torn-up ground no longer stops a fight.** Combat NPCs (guards, goblin raiders, slingers) hop out of pits and
  across gaps of one or two voxels instead of standing at the rim, and hop a crater when the way round is long.
- **Room to fight.** The Guardian's Hall is twice the floor (24 × 20 radius, a 13-voxel vault, a dead-flat arena 24
  across, eight crystal pillars pushed out to the rim) and sits one storey above the grotto and the raider camp, up a
  broad ramp. The grotto and camp grew by about half, the tunnels are 6–7 wide. Outside, four flat meadows (north,
  east, south and the green below the cave) give street fights somewhere to spill.
- **40 buildings on file.** The three prefab packs (base 12, town 14, sects 14) are merged into one catalog:
  `ALL_PREFABS` / `ALL_DEFAULT_ACCESS` in `src/voxel/prefabs/catalog`.

| | |
| --- | --- |
| ![The Guardian's Hall, twice the floor](docs/screenshots/combat/c31-guardian-hall-vaulted-vista.jpg) | ![Shockwave Slam: everything up and out, the floor whole](docs/screenshots/combat/c23-skill-qi-shockwave-slam.jpg) |
| ![A guard bounds from roof to roof](docs/screenshots/combat/c30-guard-roof-to-roof-blitz.jpg) | ![The sword finisher sparks off a wall](docs/screenshots/combat/c28-sword-finisher-sparks-off-the-wall.jpg) |

## The living village (Milestone 1 · Step 1)

- **One clock, one economy.** A day is 12 real minutes at ×1. Farmers sow, tend and scythe wheat; woodcutters fell and
  replant pines; miners break ore; the baker turns grain into bread and the smith turns ore into iron and tools;
  everyone hauls to the Harvest Barn, eats at the Inn, gets paid at dusk and sleeps at home. Nothing is faked:
  every loaf, log and coin on the **Ledger** (`L`) is a counted item, and `treasury + wallets + your purse` never changes.
- **Destruction matters.** Blow a hole in a building and a repair job appears on the Ledger; the builders fetch timber,
  walk over and hammer it shut with gold hammers. Wreck the bakery and bread stops until it is mended. Flatten ripe
  wheat or a pine and it is really gone.
- **Nobody gets stuck.** Villagers path through doors and up single steps, re-route around craters, ask the builders to
  mend a broken street, and as a last resort are nudged to safety — the Chief can never halt the economy.
- **Take a job.** Press `E` at the Chief (Elder Bai Songhe) or the Needs Board outside the Jade Cloud Pavilion and pick one:

  | Job | What you do | Pay (from the village treasury) |
  | --- | --- | --- |
  | Farm Wheat | `E` (hold) in ripe wheat to scythe, in bare plots to sow; carry grain to the Harvest Barn | 1 coin per 4 grain |
  | Chop Wood | `E` at a grown pine or bamboo; carry timber to the Harvest Barn | 1 coin per 2 wood |
  | Mine Iron | `E` at the ore face in the east quarry; carry ore to the Harvest Barn | 1 coin per ore |
  | Repair Buildings | mend anything damaged with the Repair Hammer (`5` / `R`); collect at the Chief or Board | 1 coin per 30 blocks |
  | Patrol | walk the guard round, gold beacon to gold beacon; collect at the Chief or Board | 5 coin per loop |

  Goods the Chief currently **wants** pay ×1.5. Bread at the Inn costs 2 coin and heals you.

The economy lives in `src/sim/` as a pure, deterministic, headless simulation (no Three.js, no DOM, seeded RNG),
soak-tested for 100 in-game days in well under a second; `src/npc/` embodies it with walking, pathfinding bodies.

**Cost of the village.** The headless perf probe in `scripts/village-shots.cjs` (results in
`docs/screenshots/village/perf.json`) measures the whole game step — player, combat, sim, pathfinding and
17 walking avatars — at about **0.1 ms** on average (p95 0.3 ms, worst frame 2.5 ms), even at ×8 fast-forward.
The 256² region draws in roughly 540–660 draw calls and ~230–245 k triangles.

## Live Feel Tuner

Press `Tab` to release the mouse and open the drawer. Every slider writes straight into the running game:
gravity, run speed, dash impulse, dash-jump boost, stamina regen, wall-run duration, grapple pull speed,
flying sword speed and turn rate, rocket blast radius, rocket-jump force, the parry window and its
**re-arm cooldown**, and more. The Combat group also holds the **Unlock All Skills** switch and **Summon Raid Now**.
**Copy Tuned Numbers** puts the full tuning object on your clipboard as JSON — paste it into
`DEFAULT_TUNING` in `src/tuning.ts` to make it permanent.

## Project layout

```
src/
  main.ts            entry point, GameContext wiring, main loop, window.__dao debug handle
  types.ts           shared interfaces every module codes against
  tuning.ts          live-tunable numbers + slider metadata
  core/              Input (keyboard / mouse / pointer lock), procedural WebAudio SFX, event bus
  sim/               the village economy: pure, headless, deterministic (clock, goods, coin, planner,
                     wants, repair jobs, player jobs, crime heat, cave census + raids, XP + tempering,
                     layout) — no Three.js or DOM imports
  npc/               embodiment: 3D pathfinder, walking bodies, hinged voxel villager avatars,
                     VillageRuntime (sim <-> world), player step-in jobs, guards (GuardBrain),
                     the Dojo Master, loot pickups, and monsters/ (pure brains, views, Monsters)
  voxel/             VoxelWorld data store, greedy mesher with ambient occlusion, region generator
                     (terrain, town, farms, woods, quarry, cave), resource nodes, prefab blueprints +
                     hammer repair, ghost voxels, lighting / sky / fog / lanterns, debris + particles
  player/            movement physics (dash, dash-jump, wall-run, grapple, flying sword), voxel AABB
                     collision with step-up, third-person camera, avatar
  combat/            hotbar, slash, Qi shield + parry gate, rocket, hammer, projectiles, Qi skills,
                     the CombatTarget registry, training masters
  ui/                HUD (crosshair, stamina pips, HP / Qi, hotbar, damage numbers), village plate,
                     job board, Village Ledger, and the Feel Tuner
tests/               Vitest suites
```

The world is 256 × 64 × 256 voxels in 16³ chunks; one voxel is one world unit.
Every building, wall, tree and street tile registers its original voxel map as a **prefab blueprint**,
which is what makes ghost-voxel repair and one-key town reset possible.

### Debug handle

`window.__dao` exposes `{ ctx, THREE, paused, advance(seconds), step(dt), render() }` in the browser console;
`ctx.village.debug` holds the village runtime (`sim`, `skipTo(minuteOfDay)`, `setSpeed(i)`, …).
Append `?shot=1` to the URL to hide the click-to-play overlay (used for automated screenshots),
`?perf=1` for a small frame / sim / pathfinding cost plate, `?seed=7` for a different village.

The six screenshots above are regenerated with headless Chromium (Playwright must be available to Node):

```bash
npm run dev                    # in one terminal
node scripts/screenshots.cjs   # in another; writes docs/screenshots/*.jpg
node scripts/village-shots.cjs # the village scenes + perf probe -> docs/screenshots/village/
node scripts/combat-shots.cjs  # guards, raids, cave, boss, dojo, skills + perf -> docs/screenshots/combat/
```
