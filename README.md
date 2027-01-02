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

**Phase 1 · Step 3 — "Words to me"** makes the village a society and closes the loop: walk up to any of the 17
villagers and talk in building blocks, be seen (or not) doing what you do, get reported, tried by the Magistrate,
jailed behind bars you can blast, and — by trust, by a vote or by scandal — take the Chief's seat and commission
new buildings the builders raise block by block. See [Words to me](#words-to-me-phase-1--step-3).

**Phase 2 · Step 1 — "A tale of two cities"** widens the world to 768 × 64 × 384 and puts a second town in
it: **Redstone Gorge**, a forge town in red rock country, joined to Emerald Hollow by the Trade Road. Both towns
live their days whether you are there or not, caravans carry what each is short of, camps beside the road rob
them, and the two Chiefs fall out and make up over it. See
[A tale of two cities](#a-tale-of-two-cities-phase-2--step-1) and
[`docs/PHASE2_STEP1_PLAN.md`](docs/PHASE2_STEP1_PLAN.md).

Runs in any desktop browser with WebGL2. No engine install.

## Screenshots

| | |
| --- | --- |
| ![Golden-hour town overview](docs/screenshots/1-golden-hour-overview.jpg) | ![Night, lantern-lit](docs/screenshots/2-night-lantern-overview.jpg) |
| ![Flying Sword over the rooftops](docs/screenshots/3-flying-sword-rooftops.jpg) | ![Grapple tether and rocket crater](docs/screenshots/4-grapple-and-rocket-crater.jpg) |
| ![Repair Hammer ghost voxels](docs/screenshots/5-hammer-repair-ghost-voxels.jpg) | ![Fire Master, Qi Shield and Feel Tuner](docs/screenshots/6-fire-master-shield-tuner.jpg) |

### A tale of two cities

| | |
| --- | --- |
| ![Emerald Hollow from above](docs/screenshots/realm/r01_emerald_overview.jpg) | ![Redstone Gorge's main street at night](docs/screenshots/realm/r22_gorge_street_night.jpg) |
| ![The Trade Road at the Serpent Bridge](docs/screenshots/realm/r06_road_serpent_bridge.jpg) | ![The Green Banner cart setting out](docs/screenshots/realm/r52_cart_on_the_trade_road.jpg) |
| ![Cultists ambush a cart at dusk](docs/screenshots/realm/r110_cultist_ambush_at_dusk.jpg) | ![The Gorge Notice Board's contracts](docs/screenshots/realm/r86_contracts_gorge_full_board.jpg) |
| ![The Chief's Desk, the Realm page](docs/screenshots/realm/r62_desk_realm_page.jpg) | ![The Ledger's Caravans & Region tab in a famine](docs/screenshots/realm/r74_ledger_region_famine.jpg) |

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

### Words to me: talk, the law, the seat

| | |
| --- | --- |
| ![The Lego conversation panel](docs/screenshots/society/s11-lego-conversation-quick-replies.jpg) | ![Villagers talking among themselves](docs/screenshots/society/s17-villagers-talk-among-themselves.jpg) |
| ![The Magistrate's court, furnished](docs/screenshots/society/s01-jade-cloud-pavilion-court.jpg) | ![A rocket shatters the Magistrate's desk](docs/screenshots/society/s20-rocket-shatters-the-magistrates-desk.jpg) |
| ![A hearing at the Jade Cloud Pavilion](docs/screenshots/society/s31-magistrate-court-hearing.jpg) | ![Behind the Iron Cell Bars](docs/screenshots/society/s24b-surrendered-in-the-cell.jpg) |
| ![Chronicle & Web](docs/screenshots/society/s19-ledger-chronicle-and-web.jpg) | ![The Chief's Desk](docs/screenshots/society/s43-chiefs-desk.jpg) |
| ![Builders raise a commissioned building](docs/screenshots/society/s45-builders-raise-the-staked-lot.jpg) | ![The commission stands](docs/screenshots/society/s46-the-commission-stands.jpg) |

## Quick start

```bash
npm install
npm run dev
```

Then open the URL Vite prints (default **http://localhost:5173**) and click the page to capture the mouse.

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the Vite dev server with hot reload |
| `npm test` | Run the Vitest suites (voxel engine, world generation, headless village sim + 100-day soaks with raids and alarms, cave + monster brains, pathfinder + rocket fuzz, embodied village, movement, combat + parry gate + guard brain, the social engine, micro-props + shatter/repair, courts + jail + succession, the social-world bridge with its 100-day society + economy soak, witnesses + the Chief's building order) |
| `npm run build` | Type-check (`tsc --noEmit`) and build a production bundle into `dist/` |
| `npm run preview` | Serve the production build locally |

Requires Node 20+.

## Controls

| Input | Action |
| --- | --- |
| `W A S D` | Run |
| `Space` | Jump · double jump · **wall-run** (near a wall while moving) · wall-kick · jump-cancel a grapple |
| `Shift` | Directional **dash** (costs 1 stamina pip) — jump right after for a **dash-jump** · Qi-boost while flying |
| `E` | **Talk / work** when a prompt shows (any villager of the town you are in, a caravan's driver, the town's notice board, the town dojo's **senior disciple**, **Master Shen** and the disciples at the Mountain Dojo, its **Technique Stele**, **Technique Rune Workbench** and centre sparring dummy, wheat, tree, ore, Harvest Barn, the Chief's Desk once the seat is yours; anyone may read the desk's realm papers at the bench; beside a caravan you have just struck, a lot off its bed or coin from its purse); **Trade** on the doorstep of a town's Inn, Forge or Market stalls, which opens that counter's panel (see [Inventory, Market and Forge](#inventory-market-and-forge)) — otherwise **Qi grappling hook** (quick-cast) |
| `←` `→` · `↑` `↓` · `Enter` · `X` | At a town's notice board (the Needs Board in Emerald Hollow, the Gorge Notice Board in Redstone Gorge): `←` / `→` turn the page (**Needs**, **Contracts**, and **Sell** while your pack holds goods that belong to no delivery), `↑` / `↓` or a number key choose a row, `Enter` accepts a contract, hands a delivery over or sells, `X` twice abandons a contract (the first press says what it costs) |
| `1` `2` · `↑` `↓` · `←` `→` · `Enter` | At the Chief's Desk: `1` / `2` switch between **The Town** and **The Realm**; on The Realm `↑` / `↓` choose a row, `←` / `→` step the tariff or the gift, `Enter` confirms (the buttons do the same with the mouse) |
| `1`–`4` / mouse | While talking: the four **quick replies**; everything else in the panel is clicked (verb tabs, chips, follow-ups, **Pull aside**, business buttons). `Esc` or `E` ends the talk |
| `P` / `K` | While WANTED, beside a guard or inside the town's hall (the Jade Cloud Pavilion, Red Anvil Hall): **pay the fine** / **surrender**. In the cell `P` pays your way out |
| `F` | **Flying sword** on/off (quick-cast) — `W` flies where you look, `Space` rises, `Z` sinks (`Ctrl` sinks too, but `Ctrl`+`W` is the browser's close-tab shortcut, so the game asks before leaving) |
| `1`–`5` / scroll | Hotbar (the wheel moves a lock-on instead while one is held). Pressing `1` again while the weapon slot is out draws the next weapon: **Primary → Secondary → Fists** |
| `LMB` | Use the active slot. On the weapon slot: a tap is one hit of the combo (the last hit is the finisher), **hold and release** (0.35 s) throws the weapon's **Heavy** (8 Qi), and a click in the first 0.3 s of a dash throws its **Dash art** (10 Qi) |
| `MMB` / `` ` `` | **Lock-on**: holds the camera on the target nearest the crosshair (a foe before a bystander; failing that the nearest within 12). The camera follows a smoothed aim point on the target, so a foe that bobs, hops or flinches does not shake the view. The mouse can still look up to 75° to either side (30° up or down): the view stays there for 0.45 s after the mouse stops and then swings back, and while the target is off screen its ring waits at the screen's edge on its side. `A` / `D` circle it, and the **wheel** moves the lock to the next target left or right. Press again to let go; it also lets go when the target falls, gets more than 40 away, stays out of sight for 1.5 s, or you mount the flying sword or open a panel |
| `X` | **Kick**, with any slot out: short and heavy, it goes straight through a block stance and loads the guard with Strain (1 stamina pip). It also bursts a shut door open from the front, sends a loose prop flying and chips Light blocks |
| `RMB` | **Qi Shield** — tap it right as a blow or projectile lands for a gold **Perfect Parry**: no damage, a Qi shot flies back at whoever fired it and a melee attacker is staggered. Held, it **absorbs** normal hits as **Strain**; a full Strain bar (or running out of Qi) is a **Guard Break**. A heavy attack (crimson wind-up) goes straight through it: dash out instead. Mashing does not work: after you lower the shield the gold window needs **0.45 s** to re-arm (raise it sooner and you still get a normal absorb) |
| `C` | Technique slot C: **Qi Shockwave Slam** — leap and slam: radial shock, knockback, and a plank or tile floor cracks under you (taught at a dojo) — or the technique you set in the slot at the Rune Workbench |
| `V` | Technique slot V: **Crescent Sword Wave** — a piercing blade of Qi down the crosshair (Combat Level 2) — or the technique you set there |
| `Q` | **Thunder Palm** — point-blank burst with a big launch; its bolt jumps from each foe it strikes to the two nearest others within 5 voxels for half damage (Combat Level 3) — or the technique you set there |
| `I` | **Inventory** — a mouse panel: your six equipment slots (Primary, Secondary, Qi Launcher, Hat, Back, Robe), the 24-slot weapon bag, and what else you carry (Spoils, Pack, Job satchel, coin). **Drag** a weapon onto a slot or **double-click** it to equip it or put it away; click an item to read its numbers. The world keeps running while it is open, and a blow closes it. `I` or `Esc` closes |
| `T` / `Y` | At a town's forge: open the smith's book to **commission** a weapon, **reforge** one or trade at the **shelf** / while the smith is working, **donate** ore and shards |
| `R` | Quick-swing the repair hammer |
| `L` | **Ledger** — one **Books** tab per town (stock, coin, trade, wants, repair jobs, and what every villager is doing), **Caravans & Region** (every caravan's cargo, purse and arrival, and the realm's books) and, for the town you are in, **Chronicle & Web**; `←` / `→` switch tabs (`↑` / `↓` filter: Drama · Involving You · Everything); as Chief, `O` opens the Chief's Desk from here |
| `[` / `]` | Village time slower / faster (pause, ×1, ×2, ×4, ×8) |
| `B` | **Building labels** on / off — floating names over the buildings, the Dojo, the quarry and the cave mouth of the town you are in or nearest to, eight at most (on by default; a name hides only within 6 voxels of its building, indoors or underground, behind a nearer building, or beyond about 140 voxels) |
| `N` | Skip to dusk / dawn for the whole realm: every town and every caravan lives through the hours (the clock runs day and night by itself). During a raid the skip settles it without you; a banner and a Chronicle line report how many raiders were slain and what food was lost. A live ambush on the road is handed to the realm's dice the same way |
| `G` / `Shift+G` | `G`: restore the voxels of the town you are in (its economy keeps running; the other town is untouched; out in the wilds it restores the ground around you) · `Shift+G` starts a brand-new realm: the whole world restored and new people in every town |
| `Tab` | Open the live **Feel Tuner** drawer (the strip in the corner calls it Tuner) |

### Hotbar

1. **Weapon** — the weapon in hand (`LMB` combo, hold for its Heavy, `RMB` Qi Shield). Press `1` again to change between your Primary, your Secondary and your Fists
2. **Qi Grappling Hook** — latch any voxel surface, reel + swing, jump-cancel for huge air
3. **Flying Sword** — sword-surf flight with banking and a boost trail
4. **Qi Launcher** — the launcher you have equipped; its rocket carves a real 3D crater, launches debris, and rocket-jumps you if fired at your feet. What it breaks depends on its power and the block's hardness (see *Breaking things*)
5. **Repair Hammer** — while it is selected, damaged buildings show translucent **ghost voxels**; swing to snap them back in chunks

The three technique slots beside it (`C`, `V`, `Q`) each show the name of the technique set there; a slot
stays locked until its skill has been taught at a dojo. Only one technique is cast at a time: a slot
does not answer while another cast is still going. A disciple of the Cloud-Crane Martial School can
write a technique of their own into a slot at the school's workbench (see
[The Cloud-Crane Martial School](#the-cloud-crane-martial-school)).

### Weapons

Six weapon classes and your fists share one combo driver; each has its own reach, arc, rhythm, **Heavy** (hold and
release `LMB`, 8 Qi) and **Dash art** (click in the first 0.3 s of a dash, 10 Qi). The last hit of a combo is the
finisher, and a short **recovery** follows it (0.22 s for fists up to 0.5 s for the zhanmadao) before the next
chain can start. You start with a Wood & Bronze Jian.

| Weapon | Combo | Reach | Arc | Damage a hit | What it is for | Heavy | Dash art |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Fists** | 4 hits, 0.20 s | 2.4 | 90° | 9 | Always there; the third hit is a kick | Palm Strike | Flying Kick |
| **Jian** | 3 hits, 0.28 s | 3.6 | 110° | 28 | The all-rounder; its finisher throws a Qi wave | Piercing Thrust | Dash-and-Slash |
| **Twin Spirit Daggers** | 5 hits, 0.17 s | 2.8 | 100° | 13 | The fastest hands, the shortest reach | Cross Cut (two cuts) | Shadow Step (×1.5 from behind) |
| **Ring-Guard Dao** | 3 hits, 0.36 s | 3.5 | 130° | 36 | Wide cuts for a crowd | Rising Cleave (launches) | Dash-and-Slash |
| **Zhanmadao** | 2 hits, 0.62 s | 4.2 | 140° | 62 | Slow, heavy: every hit staggers | Overhead Cleave | none: too heavy to dash with |
| **Red-Tassel Spear** | 3 hits, 0.40 s | 4.5 | 50° | 32 | The longest reach, the narrowest arc | Sweeping Arc (160°) | Lunge (6 reach) |
| **Bo Staff** | 4 hits, 0.32 s | 4 | 150° | 20 | Loads a guard with Strain faster than any blade | Ground Pound (a ring around you) | Vault Kick |

A weapon's **material** multiplies its damage: Wood & Bronze ×1, Forged Iron ×1.25, Spirit Steel ×1.5,
Jade & Gold ×1.8 (and adds a little Strain and knockback). Fists take no material.

The **Kick** (`X`) works with anything in hand: 14 damage, a long shove, and 45 Strain that a block stance cannot stop.

A weapon's Heavy also **cuts enemy projectiles** inside its arc out of the air (the staff's Ground Pound and bare
fists do not). Plain hits and Dash arts cut nothing: parry, dodge or shield what is thrown at you.

Each Heavy leaves its own mark where it lands:

| Heavy | On top of the hit |
| --- | --- |
| Palm Strike | One shock ring at chest height; what it hits is popped a little higher. |
| Piercing Thrust | A straight lance of light to full reach and a short jolt of the camera. |
| Cross Cut | Two crossing ribbons; the hit-stop comes on the second cut. |
| Rising Cleave | Launches whoever it hits (see **Air juggle**), with dust under their feet. |
| Overhead Cleave | A shock ring, a fan of dust, a scorch mark on the ground and the hardest camera shake short of a rocket; the blade bounces off the ground. |
| Sweeping Arc | A ribbon across the whole sweep and dust along the arc. |
| Ground Pound | You hop as the staff comes up and come down with it: two shock rings, a circle of dust and a scorch mark, and everything in the ring is popped higher. |

A scorch mark is drawn on the ground and fades within 9 s. It breaks nothing.

### Air juggle

The dao's **Rising Cleave** sends a foe straight up and holds it at the top of the rise for 0.35 s. While a foe is
in the air, every melee hit of yours (a combo hit, a Heavy, a Dash art, a kick, with any weapon) lifts it again
instead of knocking it up by the hit's own amount: the first re-lift is the strongest and each one after keeps 70%
of the last.

- **Four re-lifts an airtime.** The fifth hit lands as an ordinary blow with no lift, and the foe falls. The count
  starts again when it lands.
- **Who can be juggled.** Goblins, slingers, slimes, Bandit Marauders, Cultist Acolytes and Wilderness Wolves. The
  Stone Guardian, the Dojo's masters, a Cultist Elder and a Spirit Boar cannot be launched or re-lifted; how much of
  an ordinary hit's lift each of them takes is its own rule, as before.
- **Ceilings.** Indoors a launch, a re-lift and a Heavy's extra pop are cut down so the rise stops at least a quarter
  of a voxel under the first solid voxel over the foe's head (looked for up to 8 voxels; open sky is no limit). A
  launch that was cut down skips the pause at the top.

### Gauges

| Gauge | Where | What it does |
| --- | --- | --- |
| **HP** | red bar, bottom left | Health. At zero you wake at the town's spawn. |
| **Qi** | cyan bar under HP | Fuels the Qi Shield (drains while held), the grapple, the flying sword's boost and the Qi skills. Refills by itself. |
| **Stamina** | pips above the hotbar | One pip per dash. Refills by itself. |
| **Strain** | amber bar under Qi, hidden while empty | The one defensive gauge, yours and every armed fighter's (a thin amber line under their health). Hits fill it, absorbed hits fill it faster, and it drains after 1.2 s without being hit. Full is a **Guard Break**: you stagger for 0.9 s (no attack, no shield, slowed) and the shield stays down for 1.5 s; a foe staggers for 1.4 s and takes ×1.5 damage meanwhile. |

### How foes fight

The colour of a wind-up says what is coming.

- **White-gold** is a normal blow: the Qi Shield absorbs it as Strain and a Perfect Parry turns it.
- **Crimson** is a **heavy**: it goes through the shield and cannot be parried. Dash out, leave the circle or jump
  the ring.
- **Guards and bandits** circle you between blows, 3 to 4.5 voxels out, and raise a **block** when you start a swing
  in reach. From the front (a 120° arc) it stops all but a fifth of the blow; it holds for 1.2 s at most and takes
  2.5 s to come back. The Kick goes straight through it. After two normal attacks, or at once against a held
  shield, they throw a heavy (0.8 s wind-up); the 0.9 s it takes them to recover is your opening. A bandit under
  30 % health backs off once.
- **Cultists** mark a **Ground Rune** under you: a crimson circle of radius 2.6 that goes off 1.1 s later for 14
  damage and a toss into the air. It carves nothing, and three burn at once at most. A cultist with a blade within
  3 voxels of it blinks 6 voxels back, once every 8 s.
- **The Stone Guardian** has three more attacks. The **arm sweep** is a normal blow (a 270° arc, 5 reach, 18
  damage): a Perfect Parry staggers the Guardian for a second. Below half health it also **throws a boulder** (a
  crimson circle of radius 3 shows where it lands; 20 damage, and it breaks blocks like the ground slam) and
  **stomps**: three rings run outward along the floor for 12 damage each; jump them.
  It has 1200 health and a **stone hide**: outside the moments its core is cracked open or it is reeling from its
  own charge, a light hit keeps half its damage and a medium hit 65 %; Heavies and finishers land in full. Strike it
  three times from more than 5 voxels away (with no pause of 3 s between blows) and it stops waiting: it **pounces** (a crimson ring where it will land
  0.8 s later, 2 voxels short of you; the landing is an unblockable 30-damage shockwave of radius 5 that carves
  nothing) or charges, turn about.

### Breaking things: power against hardness

Every block has a **hardness tier** and every source of block damage a **power**. A block loses durability, shows
cracks in three stages and breaks when it has none left. What a hit takes off is its power less the tier's armor.

| Tier | Blocks | Durability | Armor | A blade or a boot | Bamboo Fire-Tube (60) | Bronze Qi Cannon (90) | Dragon-Maw Siege Launcher (420) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Earth** | soil, sand, crops, leaves | 20 | 0 | nothing | digs a crater | digs a crater | digs a crater |
| **Light** | plaster, planks, thatch, paper screens, bamboo, crates, lanterns | 30 | 0 | chips it: 5 jian cuts, 3 kicks | breaks it in one shot | one shot | one shot |
| **Medium** | stone, cobble, brick, tile, dark timber, roofs, red rock, ore | 120 | 8 | barely marks it (a tenth of the blow) | cracks it; the third shot breaches | the second shot breaches | one shot |
| **Heavy** | fortress stone, iron | 600 | 40 | nothing | cracks it: thirty shots to breach | cracks it: twelve shots | the second shot breaches |
| **Warded** | warded wall | 900 | 80 | nothing | nothing: the ward flashes | ninety shots | three shots breach |

- A blast keeps its full power out to 70 % of its radius and fades to 35 % at the edge, so the rim of a crater
  is cracked rather than gone.
- **Melee** marks only Light and Medium blocks. A kick (power 12) also shakes the four blocks around the one it
  lands on at half power; the Qi Shockwave Slam (14) strikes the floor in a ring of two voxels under you: planks and tiles crack, earth does not. Qi
  waves, bolts, palms and fireballs hurt fighters, not walls.
- The **Stone Guardian** (power 200) goes through Medium blocks at a blow and wears Heavy ones down.
- **Cracks are damage**: the Repair Hammer and the town's builders make cracked blocks whole as well as putting
  missing ones back, and `G` restores them with the rest of the town.
- The **Siege Yard** beside each town's Dojo is a practice range: four target walls, one per tier (in Emerald
  Hollow plaster, cobble, fortress stone and a warded wall), each named by its label and mended by the builders.

### Doors

Every doorway in both towns hangs a two-leaf door. They are shut unless somebody is using them.

- **`E`** beside a door opens or closes it (the prompt reads *Open door* / *Close door* and names the building).
- **Villagers** open a door as they walk up to it and it shuts behind the last one through; nobody is ever
  locked in or out.
- A shut door stops you, arrows, bolts and rockets, and you cannot talk to somebody through one.
- **Kick** (`X`) a door from the front and it bursts inwards: whoever stands within 2.6 voxels behind it takes
  half a kick (7 damage) and is thrown back. Doors open inwards, so a kick from the inside only rattles it.
- A blast that reaches a door **shatters** it into its own planks; one that only comes near throws it open.
  A shattered door is repaired like any furniture, with the Repair Hammer or by the town's builders.

### Loose props

Stools, small tables, crates, barrels and rice wine jars are not nailed down, and neither are the tea table
sets and the bonsai stands. Stools stand at the inn and teahouse tables; crates and barrels at the barns, forges,
market stalls and caravan yards; three wine jars and two more stools beside every wine jar rack; two crates
beside every notice board. The racks, the boards and the stacked crates and barrels stay fixed.

- **Kick** (`X`, or a kicking Dash art) one and it flies: a stool furthest, then a wine jar or a bonsai stand,
  a crate, a barrel, a small table. A tea table set is the heaviest and goes the least far.
- A weapon's **Heavy** breaks a small table, a barrel, a wine jar, a bonsai stand or a tea table set and throws
  a stool or a crate. **Two hits** of a weapon break a wine jar or a bonsai stand, **three** break a crate. Fists
  break none of them.
- A **blast** that reaches a table, tea table set, crate, barrel, wine jar or bonsai stand breaks it; a stool
  breaks only in the inner 70 % of the blast. Whatever it does not break, out to 1.6 times its radius, is
  thrown outwards.
- The **Shockwave Slam** throws every loose prop in its ring and breaks none.
- A thrown prop bounces off walls and floors and lies where it comes to rest; it hurts nobody. Walk into one
  that lies out of place, or let a villager do it, and it is shoved aside.
- **Keepers tidy.** A prop that is knocked over but whole is untidy, not broken. The keeper of the place
  (the innkeeper at the inn, the baker at the bakery, the smith at the forge, the Elder at the Pavilion)
  walks over during the working day and sets each one back on its spot. It costs no wood and no coin and
  opens no repair job. The Repair Hammer does the same at once.
- If nobody rights it within 8 hours (the keeper is in the cell, say), or the place has no keeper (a barn, a
  guard post, a notice board), it counts as damage to its building and the town's builders put it back. A
  prop **in pieces** is always damage: the Repair Hammer or the builders make it whole where it stood.

### Inventory, Market and Forge

**Inventory** (`I`). Three weapon slots (Primary, Secondary, Qi Launcher), three look slots (Hat, Back, Robe) and a
24-slot weapon bag. You start with a Wood & Bronze Jian, a Bamboo Fire-Tube and the Peasant Linen robe. Whatever is
in the Primary and Secondary slots is what `1` draws, and the Qi Launcher slot is what hotbar slot 4 fires. Looks
change nothing but how you look. The panel also lists what else you carry: **Spoils** from the cave (ore, spirit
shards, Guardian Cores), the **Pack** of trade goods (40 of each good at most) and the **Job satchel**.

**Counters** (`E` on the doorstep). Each town has three, and each opens the same panel: the counter's stock on the
left, your weapon bag in the middle, what you carry on the right.

| Counter | Sells | Buys from your pack | Also | Hours |
| --- | --- | --- | --- | --- |
| **Inn** | bread | grain, bread | A meal: 2 coin, restores 30 health, for the hurt only | always open |
| **Forge** | ore, iron, tools | ore, iron, wood | Buys cave ore out of your Spoils at its price for ore | always open |
| **Market** | grain, bread, wood, tools | grain, bread, wood, ore, iron, tools | Sells looks | 06:00 to 20:00 |

- The **bid** is the town's posted price; the **ask** is that plus 25%, rounded up, and never
  less than 1 coin more. The two towns post different prices, so a pack bought in one can be sold in the other.
- A town sells only the stock it holds **above its reserve** (the panel's *To spare* column) and pays only out of
  the treasury coin **above its floor** (1.75 days of wages). Every coin you pay goes to that town's treasury.
- Lots carried for a delivery contract are not for sale, and a town that has heard of a cart you robbed serves
  you at no counter until the news goes stale.
- A **look** is paid for once at a Market and kept for good; put it on from the Inventory's wardrobe row.

| Look | Slot | Fee |
| --- | --- | --- |
| Bamboo Conical Hat (Douli) | Hat | 6 |
| Scholar Topknot Cap | Hat | 12 |
| Iron Guard Helm | Hat | 12 |
| Princess Hairpin Crown | Hat | 20 |
| Small Cloth Pack | Back | 6 |
| Large Explorer Backpack | Back | 12 |
| Flying-Sword Scabbard | Back | 12 |
| Flowing Sect Cloak | Back | 20 |
| Blacksmith Apron | Robe | 6 |
| Jade Sect Robes | Robe | 12 |
| Magistrate Crimson Coat | Robe | 20 |
| Royal Gold Brocade | Robe | 20 |

**The Forge** (`T` at a forge, or the tabs of its counter). The smith's book has three pages, and every line on
them is the forge's own quote: what the work needs, what you hand in, what the town supplies and at what price, the
smith's labour, the total, and the reason when it cannot be done.

- **Commission**: have a weapon made. What you carry goes in first (ore and spirit shards from your Spoils, then
  ore, iron and wood from your Pack); the town supplies the rest of the ore, iron and wood from its stock above the
  reserve, at its **ask**. Spirit shards and Guardian Cores are yours alone to bring: no town stocks them. When the
  store cannot spare what a piece takes, the quote says how much it can; what you carry yourself is worked all the
  same. The labour is paid to the smith, and the piece lands in your weapon bag. The smith must be at work.

| Piece | Ore | Iron | Wood | Spirit shards | Guardian Cores | Labour | Worth | Made at |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Wood & Bronze Jian | 2 | – | 1 | – | – | 4 | 9 | either forge |
| Forged Iron Jian | – | 3 | 1 | 6 | – | 8 | 30 | either forge |
| Wood & Bronze Twin Spirit Daggers | 2 | – | 1 | – | – | 4 | 9 | either forge |
| Forged Iron Twin Spirit Daggers | – | 3 | 1 | 6 | – | 8 | 30 | either forge |
| Wood & Bronze Ring-Guard Dao | 3 | – | 1 | – | – | 5 | 12 | either forge |
| Forged Iron Ring-Guard Dao | – | 4 | 1 | 6 | – | 10 | 37 | either forge |
| Wood & Bronze Zhanmadao | 5 | – | 2 | – | – | 7 | 19 | either forge |
| Forged Iron Zhanmadao | – | 7 | 2 | 6 | – | 14 | 57 | either forge |
| Wood & Bronze Red-Tassel Spear | 1 | – | 3 | – | – | 4 | 9 | either forge |
| Forged Iron Red-Tassel Spear | – | 2 | 3 | 6 | – | 8 | 27 | either forge |
| Wood & Bronze Bo Staff | – | – | 4 | – | – | 3 | 7 | either forge |
| Forged Iron Bo Staff | – | 1 | 4 | 6 | – | 7 | 22 | either forge |
| Bamboo Fire-Tube | – | 4 | 2 | 8 | – | 12 | 42 | either forge |
| Bronze Qi Cannon | – | 8 | 2 | 20 | 1 | 24 | 116 | either forge |
| Dragon-Maw Siege Launcher | – | 14 | 4 | 40 | 3 | 40 | 244 | Great Redstone Forge only |

- **Reforge**: take a melee weapon one material step up, where it lies (in a slot or in the bag). You bring the
  spirit shards and Guardian Cores, the town's iron goes into it at no charge, and the labour is all the coin it
  costs. Spirit Steel and Jade & Gold are reached only this way. A launcher cannot be reforged.

| Reforge to | Spirit shards | Town iron | Guardian Cores | Labour |
| --- | --- | --- | --- | --- |
| Forged Iron | 6 | 3 | – | 6 |
| Spirit Steel | 14 | 6 | 1 | 12 |
| Jade & Gold | 30 | 10 | 2 | 20 |

- **Shelf**: the forge buys any weapon you hold for **half its worth** (rounded down, out of the treasury coin
  above its floor) and puts it on its shelf, where it sells for its **full worth**. A piece's worth is its inputs
  (ore 2, iron 5, wood 1, a spirit shard 1, a Guardian Core 30) plus the labour; a Spirit Steel piece is worth its
  Forged Iron worth plus 86, and a Jade & Gold piece 160 more than that. The shelf trades whether or not the smith
  is in.
- `Y` at the forge, while the smith is at work, **donates** the ore and spirit shards in your Spoils to the town
  for Standing.

### Saving and loading

The Inventory (`I`) has two buttons in its footer.

- **Export save** downloads the session as one JSON file, `daovoxellab-day-N.json`. Nothing is sent anywhere
  and nothing is kept in the browser: the file is the save.
- **Import save…** asks for such a file and becomes that session: both towns and the road between them, every
  purse, skill and grudge, what you carry and wear, where you stand, and the world as you left it (craters,
  cracked blocks, broken furniture, doors ajar, buildings the Chief ordered and how far the builders have got).
- A file is checked whole before anything is touched. One saved in a **differently generated world**, a damaged
  one or one from a newer build is refused with the reason, and the running session is left exactly as it was.
  A file from before the Mountain Dojo was built is such a file: the world it was saved in had no dojo.
- The techniques in your three slots, the runes you know, your school rank, standing and the manuals you have
  read, and the day each trail pack was last cleared are in the file.
- Neither button works in the middle of a spar, a duel, an arrest or a raid; the refusal says which.
- Crops, trees and ore veins are redrawn from the town's books on a load, so a half-cut row may look whole or
  bare again; what the farmers have actually harvested is what was saved.

### Training masters (in the Dojo courtyard)

They are sparring partners, not sentries: **they never attack first**, so you can walk into the Dojo and talk to
Senior Disciple Mei in peace. Strike one and the bout is on with that master for as long as you stay in the dojo ring (the
courtyard, its walls and the air above it); hit one from outside and it answers back for a few seconds.

- **Orb Target** — passive, bobs and orbits; shows floating damage numbers.
- **T-Posing Fire Master** — telegraphs, then slings fireballs *at* you. Practise the gold parry and dashing around cover.
- **T-Posing Sky Master** — lobs high-arc orb barrages *near / above* you. Practise flying, grappling and air dodges.

## A tale of two cities (Phase 2 · Step 1)

The world is 768 × 64 × 384 voxels in 16³ chunks; one voxel is one world unit. Emerald Hollow's
256 × 256 region stands in the west exactly as before; the cobbled Trade Road leaves its South Gate
and runs east through Jade Serpent Valley, past the Border Stone and over the covered Serpent Bridge,
into the red rock country, where it enters **Redstone Gorge** by the West Gate. The Gorge is a forge
town on a flat floor between red cliffs: Main Street from the gate through Anvil Square to the Deep
Vein Mine in the head wall, slate roofs, smoke stacks, slag heaps, an ore rail, terrace plots and an
ore face of ten veins. Four wilderness sites stand a short trail off the road: Broken Axle Camp,
Hollow Moon Shrine, Wolf Den and Boar Thicket. The town and the sites are built, furnished,
destructible and hammer-repairable.

**The Cloud-Crane Mountain Dojo** stands on a graded seat in the ridge east of Emerald Hollow, among
the pines of Crane-Pine Wood. A trail leaves the Trade Road east of the town and climbs north to its
gate. The compound (the gate, the courtyard with the Yin-Yang sparring ring, the Technique Hall and
the meditation terrace, furnished down to a stele and a rune workbench) is one registered building:
destructible and hammer-repairable like the rest. Standing in its grounds, the plate in the corner
reads **Cloud-Crane Mountain Dojo**; the law and the books there are still Emerald Hollow's.

### The Cloud-Crane Martial School

**Who is there.** **Master Shen** stands on the dais of the Technique Hall. Four outer disciples
(Lin, Bao, Yue and Tan) keep the hall's mats and take turns drilling at the two outer dummies in the
court; **Senior Disciple Ru** keeps the gate and **Senior Disciple Kang** the Yin-Yang ring. Down in
Emerald Hollow, **Senior Disciple Mei** keeps the town branch in the Dojo courtyard: she spars,
teaches the three Qi skills as your Combat Level rises, and tells you the way up the mountain. `E`
talks to any of them. Nobody at the school attacks first, and a bout costs nothing: the health it
took is given back when it ends.

**Joining.** Ask Senior Disciple Ru at the gate for **the entry bout**: first to one touch, fought in
the Yin-Yang ring. Land one clean blow before you are touched and you are an Outer Disciple. It
costs nothing and may be asked for again.

**Standing and rank.** Only disciples earn standing; it is never spent and never falls.

| Rank | Standing | Rune capacity | Manual it opens | Runes the manual teaches |
| --- | --- | --- | --- | --- |
| Outer Disciple | 0 | 6 | Crane Opens Its Wings | Slash, Thrust, Forward, Force, Scale |
| Inner Disciple | 40 | 8 | Cloud Hands | Bolt, Wave, Pierce, Split, Wind, Speed |
| Core Disciple | 120 | 10 | Nine Heavens Feather | Shield, Step, Orbit, Charge, Lightning, Flame, Ward, Linger, Overcharge |

A bout won pays +3 against an outer disciple, +6 against a senior (Mei in town counts) and +12
against Master Shen, once a day for each opponent. Every Counter Clash landed during a bout pays +1,
three at most in a bout, also once a day for each opponent, whoever wins. A bout is won by filling
the opponent's **Strain**, and lost after three clean touches (four against Master Shen) or by
leaving the ring.

**The Technique Stele** stands on the waterfall terrace, out of the hall's south door. `E` lists the
manuals your rank opens; reading one teaches its runes.

**The Technique Rune Workbench** is in the Technique Hall. `E` opens a mouse panel with a tab for each
slot (`C`, `V`, `Q`), five rune sockets and a shelf of the runes you know; the five rune slots on the
bench itself light while the panel is open. Drag a rune to a socket, or double-click it to add it; drag a socket to reorder, double-click it to take
the rune out. A technique is two to
five runes and starts with a **Shape** (Slash, Thrust, Bolt, Wave, Shield, Step); **Motion** runes
(Forward, Pierce, Split, Orbit, Charge), **Intent** runes (Force, Lightning, Wind, Flame, Ward) and
**Amplifiers** (Scale, Speed, Linger, Overcharge) change what it does. Every rune has a weight, and the
whole recipe must fit your rank's rune capacity. A pair that means nothing is refused with the reason
(a Shield cannot travel Forward). The readout names the technique and gives its Qi cost, damage, what
it **is** and what it **answers** (below). **Set** writes it into the slot, in place of what was there.

**The sparring dummies.** Three stand in the court. They take any blow and
never fall to one; the centre dummy's plate reads the last technique thrown at it (damage, Strain,
hits). `E` at the centre dummy changes what it **shows**: nothing, Heavy Smash, Rushing Lunge, Qi
Projectile or Sweeping Flurry. Every three seconds it shows that art for 1.2 s, with its flare and
glyph. Its art never hurts, but it is a real art: the right technique Counter-Clashes it.

### Readable counters

Every attack that shows a wind-up is one of four **martial intents**, and the wind-up draws the
intent's glyph beside the flare: a fist (Heavy Smash), an arrow (Rushing Lunge), an orb (Qi
Projectile) or a crescent (Sweeping Flurry). A fighter's glyph stays up for as long as the art can be
answered. The glyph of the foe you are locked on to (or, with no lock, the one you are facing) is
drawn at full size, everyone else's at half.

| Intent | Whose art |
| --- | --- |
| Heavy Smash | the crimson overhead of a guard, a duelist, a bandit, Master Shen or a disciple; a cultist's Ground Rune; the Stone Guardian's slam, leap, boulder and stomp |
| Rushing Lunge | the thrust of a guard, Master Shen or a disciple; a duelist's strike; a wolf's bite; a boar's charge; a goblin's cleaver; the Stone Guardian's charge |
| Qi Projectile | the Qi bolt of a guard, Master Shen or a disciple; a cultist's orb volley; a slinger's stone; the Stone Guardian's orbs |
| Sweeping Flurry | a bandit's strike chain; the Stone Guardian's arm sweep |

A technique **answers** the intents its Shape answers, plus its Intent rune's:

| Rune | Answers |
| --- | --- |
| Thrust | Heavy Smash |
| Step | Heavy Smash, Rushing Lunge |
| Wave | Rushing Lunge |
| Slash | Qi Projectile |
| Shield | Qi Projectile, Sweeping Flurry |
| Bolt | Sweeping Flurry |
| Force (Intent) | Rushing Lunge |
| Lightning (Intent) | Heavy Smash |
| Wind (Intent) | Sweeping Flurry |
| Ward (Intent) | Qi Projectile |

**Counter Clash.** Land a technique on a foe while an art it answers is open (from the first frame of
the wind-up until 0.15 s after it is thrown) and aimed at you, and the art is cancelled: nothing of
it lands, the foe staggers for 1.6 s as from a Perfect Parry, and the blow lands for the **counter
chain**: ×1.5, and +0.25 for each further clash within 6 s of the last, up to ×2.5. There is a jade-white
flash, a beat of hit-stop, and `COUNTER ×1.75` under the crosshair. Taking a hit ends the chain.
A shot already in the air, a stomp ring already running and a Ground Rune already burning are not
recalled. A clash on the Stone Guardian leaves it reeling as a parried sweep does.

The two standing answers work without striking. While a **Shield** technique's ward is up, a blow or
a shot it answers is met and cancelled the same way. A **Step** technique meets every art it answers
that is open within 7 voxels of where it began, and any blow it answers that lands in the next 0.4 s.

**Feints.** Master Shen and the school's two senior disciples remember, for the length of a bout,
which technique met which of their arts. When the same technique has met the same art in two of its
last three showings (three of four for the seniors), that art becomes a bait: at 60 % of the wind-up
the flare blinks twice, the glyph changes, and 0.25 s later a short wind-up begins for an art that
technique does not answer. Throw the habitual technique into the bait or the art behind it and it is
you who is clashed: the technique does nothing, you take 25 Strain and a short stagger, the chain is
lost and the crosshair reads `READ`. Answer the second art instead and it is a **chained counter**:
two steps on the chain at once. Vary your answers and he stops reading them. No dice are involved.

Both towns are lived in. Each has its own people, jobs, stock, coin, law, Chief and Chronicle, and
both keep their hours whether you are there or not; a town's people have bodies while you are
within about 190 voxels of it and go back to being book-keeping when you are 256 away. The plate in
the corner, the Ledger's Chronicle, the notice board, the guards and the Chief's seat are those of
the town you stand in: crossing the Border Stone moves your purse to the other town's books, and
there it is that town's law and that town's opinion of you that count.
The wilderness sites have their own occupants, below.

Caravans travel the Trade Road in the open. Each town's cart (a covered cart behind a draft ox, its
driver on the seat), the peddler leading a pack mule and a courier leading a horse have bodies
while you are within about 200 voxels of them. A cart loads in its town's caravan yard in the
morning, the bed filling a piece at a time with what the town is sending (grain and bread in sacks,
wood in barrels, ore, iron and tools in crates), keeps to the right of the road, stands in the
other town's yard while it trades and comes home to unload (in Redstone Gorge's street the carts
line up down the middle and pack animals stand along the side). Walk up beside any part of a rig
(the ox, the cart, the tailgate, a peddler's mule) and the prompt reads `[E] Hail the carter`
(or `peddler`, `courier`): the first hail asks where they are bound and what they carry, a second
asks about the road (which camps have shown themselves along it and what they last did), a third
asks for the word they carry from the town they last left, and then round again. A crater or a wall in the road ahead stops a cart: mend the road and
it rolls on, or after two game hours the crew lay planks over the break themselves (the road is
repaired) and drive on. Carts, animals and crews can be struck but not killed, and guards never
take them for enemies; for three days after a camp robs a cart a Road Guard walks beside it.

**Beasts on the dojo trail.** Three packs hold the trail: three wolves in the lower wood, a spirit
boar at the middle bend, and two wolves and a boar below the gate. A pack stands at its post when
you come within 60 voxels and turns on you when you walk in close or strike one. They are the road's
own wolves and boar, with the same blows, but they belong to no camp: they never go for a cart,
carry nothing and drop nothing. Cut down the last of a pack and that post is clear for three days.
Road foes share six bodies in all, and a party that has come down on a caravan takes its bodies
first, so with a fight on the road nearby a pack may stand short until there is room.

**Trouble on the road.** Broken Axle Camp holds bandits, Hollow Moon Shrine cultists; a wolf pack
dens at Wolf Den and the spirit boar keeps Boar Thicket. Those who are at home stand at their site
when you come within about 110 voxels, and turn on you if you walk in close or strike one. After
the first two days a party of up to three comes down to the road from time to time and falls on a
caravan: bandits and cultists on a cart with goods or coin aboard, wolves and the boar on a cart or
the peddler, nobody on a courier. If you are far away the realm settles it by dice; within about
120 voxels of the cart it is fought in front of you: the bell rings, the plate reads **AMBUSH!**,
the compass and an arrow at the screen's edge point at the cart, and skipping the clock with `N`
hands the fight back to the dice. Bandits fight you and the cart's Road Guard, if it has one, while
one of them runs for the camp with the dearest lot on its back (bring the runner down and the lot
goes back on the cart). Cultists stand off and throw orbs you can see coming, and while you are
out of their range one walks in for a lot. Wolves harry the draft animal and take nothing; the
boar paws the ground and charges the cart in a straight line, or you once you have hurt it. Every
party breaks off after a short fight, and walking away from one leaves it to the dice. Road foes
drop no loot.

A camp becomes known when it comes down on a caravan or when its fighters turn on you. The town on
whose side of the Border Stone a known camp stands can post a notice for it at the next 05:00: for
bandits or cultists once they are three strong or have robbed a cart in the last three days, for
the boar always, for the wolves never. Wolf Den is on Emerald Hollow's side and the other three
sites on Redstone Gorge's, so those notices hang on the Gorge Notice Board. Bring down everyone at
a camp and it is cleared: its stash goes back to its owners, and it stands empty for six days
before it regroups (two strong; the boar alone), unknown again.

**Robbing a cart yourself.** Strike a caravan that is not standing idle between trips and not in a
live ambush, and for the next 45 seconds `E` beside a cart's bed takes one lot into your pack, the
dearest first, and `E` beside the driver takes coin from the purse: 40 per cent of it, 24 coin at
most, once a trip. The peddler and the couriers have a purse but no bed. The cart does not stop for
you. The first blow on each caravan in a day is the crime, whether or not you take anything. The
town on whose side of the Border Stone you stand hears at once, and the caravan's home town when a
courier or another caravan brings the news. A town that hears adds 40 to your heat there (its guards
are wary at 15, you are WANTED at 60, and heat cools by a point or more every two game minutes), so
one caravan makes the guards wary and a second, struck before the first has cooled, makes you
WANTED; and it buys nothing from your pack until five days after the robbery.

**Contracts.** At 05:00 each town pins paid work to its notice board, four notices at most: carry
grain or iron to a neighbour that is short of it, break up a robber camp or bring down the spirit
boar on its side of the border, thin its cave when the cave is full or has just raided the stores
(Emerald Hollow only: the Gorge has no cave), ride with the day's cart when robbers are known on its
road. The reward is set aside from the paying treasury when the notice goes up and is paid, with
Standing, when the work is done. The Contracts page of the board lists each notice with what it
asks, the reward, the time left and its state. You take a notice at the board it hangs on and carry
three at most; a delivery puts the lots in your pack and is handed over at the receiving town's
board. Abandoning costs a point of Standing and puts the notice back up, but a delivery abandoned,
or left to run out of time, while you hold its lots on the far side of the Border Stone is theft:
the contract fails, and the town that sent the goods hears of it and its guards grow wary. Contracts
you hold show under the village plate with the time left, and each has a compass marker: the camp or
the cave, the town a delivery is for, the cart you ride with. A finished or failed contract is
announced once, in the realm's own words. Goods in your pack that belong to no delivery can be sold
on the board's **Sell** page at the town's posted price, out of the treasury's spare coin; a town
that has heard of a robbery will not buy from the robber for five days.

**The Chief and the neighbours.** Two towns that share a road hold each other in a regard from -100
to 100, which sets their stance (allied, cordial, tense, feud) and the customary tariff each gate
takes from the sales of the other town's carts (0, 5, 15 and 30 per cent). The Realm page of the
Chief's Desk shows, for each neighbour, the regard and stance, what each gate charges, any embargo,
any debt and the last few incidents. A Chief decrees a tariff from 0 to 40 per cent or returns to
custom (raising it costs regard at once, and a Chief who is not you answers a tariff above both
custom and 5 per cent with the same), sends a gift of spare treasury coin by courier (6 coin at
least; 3 coin buys a point of regard when it is handed over, 20 points at most), and declares or
lifts an embargo: two days in which no chartered cart passes between the two towns, at a cost of 10
regard, not to be repeated for five days and never declared while either town is going hungry
(hunger in either town also ends one). The peddler and the couriers still pass. The page says what
an action costs before you confirm it and gives the realm's answer after. Anyone can read the page
at the bench; only the Chief signs.

**Hard times and good ones.** A **Famine** (three to five days) cuts a town's harvest to about a
third and makes its steward hold more grain back, so food is dear there and the carts bring grain
and bread first; a neighbour that cannot pay is sent food on credit, the debt is shown in the
Ledger and on the desk, and an old debt is forgiven after twelve days. A **Feast** (two to three
days) doubles the harvest, and the surplus goes over the border. The Ledger's **Caravans & Region**
tab names a running Famine or Feast with its days left, the contracts on both boards, what each
gate charges and every known camp with its strength. Each town's **wardens** ride out every third
day against a known camp on its side of the border (one sitting on stolen goods first, then the
weakest; never the boar) and cut down one or two if they win, with better odds while the two towns
are allied; a camp they clear before you do closes its notice.

## World polish and the spatial standard (before Phase 2 · Step 2)

- **Roomy interiors.** Emerald Hollow's original buildings (the Drunken Crane Inn, the Jade Cloud Pavilion, the
  Golden Wheat Bakery, the Iron Crane Forge, the Watchtower and its jail, the farmstead, lodge and bunkhouse) were
  rebuilt larger on the same lots: doorways are at least 3 wide × 4 tall, ceilings leave at least 5 clear voxels
  (lanterns may hang one voxel into that), and there is open floor around the furniture. Every sim place, work spot
  and route is still standable and reachable. The standard is written down in `src/voxel/CLAUDE.md`.
- **Indoor camera.** Under a roof the third-person camera eases in and settles below the ceiling and off the walls
  instead of snapping against them.
- **Three props to scale.** The notice board, the wooden wardrobe and the weapon rack are two micro-voxels (half a
  voxel) shorter.
- **Regional palettes.** `PALETTE_THEMES` in `src/voxel/prefabs/palette.ts` names six looks (`emerald_jade`,
  `redstone_slate`, `imperial_gold`, `crimson_sect`, `frost_stone`, `ancient_ruin`); `stampBlueprint(..., { remap })`
  stamps any blueprint in one of them. A swap changes colour only: collision stays and no glow is added. Redstone
  Gorge is painted through the same table.
- **XL footprints.** `FOOTPRINTS` gains `XL_SQ` (31 × 31) and `XL_RECT` (35 × 23) for halls to come.
- **Why?** and **hailing a caravan** are described under *Words to me* and *A tale of two cities*.

| | |
|---|---|
| ![The Drunken Crane Inn, rebuilt roomy](docs/screenshots/polish/p01-inn-interior.jpg) | ![Asking a Chief why](docs/screenshots/polish/p11-why-answered.jpg) |
| ![Hailing a carter from beside the ox](docs/screenshots/polish/p21-hailed-route-and-cargo.jpg) | ![The Iron Crane Forge](docs/screenshots/polish/p03-forge-interior.jpg) |

## Words to me (Phase 1 · Step 3)

One loop, closed end to end: **act → be seen → be talked about → court → cell → the seat → build.**

- **Talk to anyone.** Walk up to any villager and press `E`. The clock pauses, they turn to you, and the panel shows
  who is **within earshot** (with a **Pull aside (private)** toggle), three or four contextual **quick replies**
  (`1`–`4`), the full sentence builder — **Ask about / Tell about / Flatter / Escalate / Mock / Request / Offer /
  Report** — and clickable **follow-ups** on every name, place and fact they mention. When what they mention has a
  cause they know of (a vow, a feud, a punishment, a repair that is wanted, a change of stance or tariff between the
  towns, a robbery on the road), a gold **Why?** follow-up asks for it, and the answer is the cause the sim recorded:
  a secret behind it is guarded like any other secret, and someone who never learned the cause is not offered the
  chip. **Where is X?** is answered from what that villager can honestly know: that X is right there (said for a
  room indoors, for the open air outside), that they watched X walk out that day and where X said they were going,
  that X ought to be here at this hour and is not, that X is on the road, or X's usual places in the order of the
  hour (work first by day, home first after dark). They never send you to the place the two of you are standing in,
  and only someone who was there to see X leave says so. What you say is heard by whoever
  is standing there, remembered, believed or doubted, and repeated. Lies can be caught. Village business lives in the
  same panel: the Elder's **Village jobs** board, the blacksmith's **Donate your pouch** (the `Y` quick key at the forge
  still works), a guard's **Pay the fine / Surrender / Bribe**, the seat-holder's **Ask to step down** /
  **Press a succession vote**.
- **The village talks without you.** All 17 villagers live in both the economy and the social engine (same names,
  roles, places, wallets, day phases). They chat, gossip, flatter, borrow, court and feud on their own; near enough to
  hear, you see it as **speech bubbles** over their heads, and a rivalry that boils over becomes a **duel in the
  street**. Challenge someone yourself with *Request → a duel*.
- **Witnesses are real.** What the village knows about you comes from who could actually see it: line of sight,
  the same room, or close by — never the sleeping. Blow up a building, shatter the Magistrate's desk, mend a wall,
  finish a job, fight off a raid, kill the Stone Guardian, hit a neighbour, break out of jail: each becomes a fact in
  the heads of the people who saw it (they say so on the spot), and spreads from there. Unseen, it stays unknown.
- **A furnished, shatterable village.** 53 micro-voxel props stand in the existing buildings: the Magistrate's desk
  and the Elder's dragon seat, the inn's tables, wine rack and lanterns, the bakery's bread rack and hearth, the anvil
  and weapon rack, the Dojo's wooden dummies and scroll shelf, beds, screens and tea tables in the cottages, the
  Village Notice Board, the Spirit Crystal in the cave. **Qi Rockets and the Stone Guardian's slam** shatter them into
  debris; the sword combo and starter Qi skills do not. Builders restore them as part of a repair job, and so does
  your Repair Hammer.
- **The law.** A crime reported with evidence or witnesses opens a case. The accused is summoned to a **hearing at
  the Jade Cloud Pavilion** — Magistrate at the bench, accused in the dock, a guard as bailiff — and a guilty verdict
  means a **fine paid into the village treasury** and/or a march to the **cell under the Crane Watchtower**. For you:
  WANTED can be settled by **paying the fine** or **surrendering** to a guard or at the Pavilion (some guards take a
  **bribe**; the Captain does not). Beaten down while WANTED, you wake in the cell. Inside, you can **wait out the
  sentence**, **pay**, or **blast the Iron Cell Bars** and walk out — a guard who sees it means fresh WANTED heat.
- **Becoming Village Chief.** Three ways to the seat: earn enough trust and respect that Elder Bai **steps down**
  when asked; earn Standing and **press a succession vote** (every villager votes by what they think of you; Steward
  Wen Zhu may stand too); or **expose a scandal** that forces an emergency vote. Once Chief, press `E` at the bench
  in the Jade Cloud Pavilion (or `O` from the Ledger) for the **Chief's Desk**: set the daily **head tax (0–5
  coin)**, post **wants and bounties**, **pardon or sentence** whoever is in the cell or before the court, and
  **commission a building** — pick one of the catalog's prefabs, and it is staked out on an open meadow plot as an
  empty lot that the builders haul materials to and raise block by block through the same job pipeline as repairs.
- **Chronicle & Web.** The Ledger's second tab is the village's memory: the drama chronicle (filter: Drama /
  Involving You / Everything), the bonds and feuds worth knowing, the rumors you have heard, where the seat and the
  court stand, and how each of the 17 regards you.
- **The books still balance.** Fines, bribes, gifts, taxes and commissions are all transfers between real wallets
  and the treasury. `treasury + wallets + your purse` is asserted constant after every step of a 100-day soak with
  the society and the economy running together.

Under the hood: `src/social/` (facts, ties, Lego dialogue, NPC brains) and `src/sim/` (economy, crime, courts, jail,
the Chief's office) are both pure and headless; `src/bridge/SocialBridge.ts` joins them — also pure — and
`src/npc/society/` gives it eyes, voices and bodies in 3D.

Scenes and the perf probe are regenerated by `scripts/society-shots.cjs` (`docs/screenshots/society/`). Latest probe (`docs/screenshots/society/perf.json`, headless software renderer, so CPU step time only): the full game step with all 17 villagers, the social engine, the bridge and 53 props costs **0.15–0.45 ms on average** (p95 0.4–1.0 ms, worst single step 5.3 ms) at x1 in the plaza, inside the furnished Pavilion, over the village, and at x8 fast-forward; the scene draws 392–701 calls / 239k–305k triangles; the books read 436/436 and the watchdogs logged 0 forced arrivals.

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
  and Standing. The **Summon Raid Now** button in the Feel Tuner starts one on demand. An **alarm bell** tolls when
  a raid starts (three strikes, louder the nearer you are to the target, twice more while the raid lasts), the
  **compass strip** at the top of the screen marks the target in red beside the town's own marker, and an arrow at the
  screen edge points to it with the distance in voxels until it is in view.
- **Senior Disciple Mei** keeps the town branch of the Cloud-Crane Martial School in the Dojo courtyard, and
  **Master Shen** teaches at the Mountain Dojo. `E` to talk to either: they will **spar** (fill their **Strain** to break
  the guard before they land three touches, four for Master Shen; it costs you nothing but pride) and teach the three Qi
  skills as your **Combat Level** rises — the Slam at once, the Crescent Wave at level 2, the Thunder Palm at level 3. XP comes from sparring, cave
  kills and raid defence. The Feel Tuner's **Unlock All Skills** switch skips the grind for sandbox testing.
- **Drops and the forge.** Monsters drop voxel pickups — iron ore, spirit shards, the Guardian's Core. Take them to
  the Iron Crane Forge while Tie Dachui is at work: `T` opens the smith's book, where your shards, your cores and
  **real iron bars from the village store** are **reforged** into your weapon (three steps, ×1.25 / ×1.5 / ×1.8
  damage) or go into a **commission**; `Y` **donates** your ore and shards to the village for Standing. See
  [Inventory, Market and Forge](#inventory-market-and-forge).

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

  Goods the Chief currently **wants** pay ×1.5. A meal at the Inn's counter costs 2 coin and restores 30 health.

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
The Camera group's **Block texture** slider sets how strongly the 16×16 block tiles (plank grain, brick courses,
roof ribs, lattice bars) show on the world: 1 is full, 0 is the flat block colours. The tiles fade out
between 48 and 112 voxels from the eye, so the far field keeps the flat colours.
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
                     wants, repair jobs, player jobs, crime heat, courts + jail, the Chief's office +
                     succession + commissions, cave census + raids, XP + tempering, layout)
                     — no Three.js or DOM imports
  social/            the social engine: pure, headless, deterministic (fact graph, personalities,
                     ties, Lego dialogue blocks, autonomous NPC turns, romance, rivalries, schemes)
  bridge/            SocialBridge: pure glue between sim and social (one cast, one clock, one set of
                     wallets; world events in, effects out; closed-loop coin)
  npc/               embodiment: 3D pathfinder, walking bodies, hinged voxel villager avatars,
                     VillageRuntime (sim <-> world), player step-in jobs, guards (GuardBrain),
                     the Dojo Master and dojo/ (the school: disciples, the town branch, the stele,
                     the workbench, the sparring dummies), loot pickups, monsters/ (pure brains, views, Monsters), and
                     society/ (witnesses, conversations, speech bubbles, duels, the law, the Chief's
                     Desk, meadow plots for commissions)
  voxel/             VoxelWorld data store, greedy mesher with ambient occlusion, region generator
                     (terrain, town, farms, woods, quarry, cave), world generator (realm terrain, the
                     Trade Road, the wilds, the caravan yard, Redstone Gorge and the wilderness
                     sites), resource nodes, prefab blueprints +
                     hammer repair, ghost voxels, lighting / sky / fog / lanterns, debris + particles,
                     props/ (micro-voxel furniture: schema, catalog, placement, shatter + restore;
                     loose props that fly, rest, break and come home)
  player/            movement physics (dash, dash-jump, wall-run, grapple, flying sword), voxel AABB
                     collision with step-up, third-person camera, avatar
  combat/            hotbar, slash, Qi shield + parry gate, rocket, hammer, projectiles, Qi skills,
                     the CombatTarget registry, training masters
  ui/                HUD (crosshair, stamina pips, HP / Qi, hotbar, damage numbers), village plate,
                     job board, Village Ledger (+ Chronicle & Web), the conversation panel, speech
                     bubbles, the law plate, the Chief's Desk, and the Feel Tuner
tests/               Vitest suites
```

The world is 768 × 64 × 384 voxels in 16³ chunks; one voxel is one world unit. Voxel data for the
whole world is always in memory; meshes exist only inside the view distance and are rebuilt from the
data as you travel.

Every building, wall, tree and street tile registers its original voxel map as a **prefab blueprint**,
which is what makes ghost-voxel repair and one-key town reset possible.

### Debug handle

`window.__dao` exposes `{ ctx, THREE, paused, advance(seconds), step(dt), render() }` in the browser console;
`ctx.village.debug` holds the realm (`realm`, `views`, `caravans`, `foes`) and the runtime of the
town you are in (`sim`, `skipTo(minuteOfDay)`, `setSpeed(i)`, …), and `ctx.village.debug.society`
that town's society layer (`debug.bridge()`, `duels`, `talk`, `desk`).
Append `?shot=1` to the URL to hide the click-to-play overlay (used for automated screenshots),
`?perf=1` for a small frame / sim / pathfinding cost plate, `?seed=7` for a different realm,
`?view=10` for a different view distance in 16-voxel chunks (default 14; the Feel Tuner's
**View Distance** slider does the same live). Terrain is meshed only inside that distance and a
fog curtain closes just before its edge; `ctx.voxel.streamStats()` reports what is loaded.

The six screenshots above are regenerated with headless Chromium (Playwright must be available to Node):

```bash
npm run dev                    # in one terminal
node scripts/screenshots.cjs   # in another; writes docs/screenshots/*.jpg
node scripts/village-shots.cjs # the village scenes + perf probe -> docs/screenshots/village/
node scripts/combat-shots.cjs  # guards, raids, cave, boss, dojo, skills + perf -> docs/screenshots/combat/
node scripts/society-shots.cjs # furnished rooms, talk, court, jail, the Chief + perf -> docs/screenshots/society/
node scripts/realm-shots.cjs   # both towns, the road, caravans, ambushes, contracts, the realm desk -> docs/screenshots/realm/
node scripts/stream-check.cjs  # flies the camera round the world: streaming budgets, leaks, page errors (exit 1 on a breach)
```
