# Milestone M1 — Combat Core, Gear, Voxel Durability, Market & Save/Load: plan

Status: **proposed; awaiting owner review. No `src/` file has been touched.** This document is
the only change on `plan/m1-combat-core`. Section 1 ends with the decisions that need an answer
before implementation starts.

Surveyed before writing: `origin/main` 2583a88; `CLAUDE.md` and the three layer `CLAUDE.md`
files; `docs/ROADMAP.md`; all of `src/combat/`, `src/player/`, `src/core/Input.ts`, `src/ui/`;
`src/npc/` (Guards, GuardBrain, DojoMaster, Masters, monsters, realm/RoadFoes, society/Duels,
VillageRuntime, wardrobe); `src/voxel/` (VoxelWorld, ChunkCodec, ChunkMesher, ChunkRenderer,
GhostVoxels, PrefabRegistry, props, entities, Effects); `src/sim/` and `src/sim/world/`
(ledger, prices, player, external, serialize, threats, contracts); `src/social/` (brain, facts,
legoTalk, react, voices); `src/bridge/`; the tests and `scripts/`.

Also read: `origin/weapon-door-pack` d2c0abb, which appeared on the remote while this plan was
being written. It is **one commit on top of `main` 2583a88 that only adds files** (nothing in
the game uses them): `src/voxel/gear/` (6 melee classes × 4 material tiers, 3 Qi launchers, 2
boss-drop blades, 3 double-door styles, pure swing / collision / splinter maths, and a
three.js `rig.ts`), `scripts/gear-gallery.mjs` and `tests/gear.test.ts`. Its tests were not run
here. §7 and §9 are written against its real ids and API; the seams in §7.5 and §9.1 keep a
procedural fallback for anything the pack lacks.

Baseline on 2583a88, measured in the planning container: `npx vitest run` passes **2,022 tests
in 45 files in 46 s**; `tsc --noEmit` is clean. (The Vite bundle step was not run.)

Contents

1. [Decisions at a glance](#1-decisions-at-a-glance) · 2. [Ground rules](#2-ground-rules-and-invariant-changes) ·
3. [Keybindings](#3-keybindings) · 4. [Module boundaries](#4-module-boundaries) ·
5. [Combat core](#5-combat-core) · 6. [Enemies](#6-enemies) · 7. [Weapons and launchers](#7-weapons-materials-and-launchers) ·
8. [Voxel durability](#8-voxel-durability-hardness-and-cracks) · 9. [Doors and loose props](#9-hinged-doors-and-loose-props) ·
10. [Inventory and equipment](#10-inventory-equipment-and-wardrobe) · 11. [Market and crafting](#11-market-and-crafting-closed-loop-math) ·
12. [Save and load](#12-save-and-load) · 13. [Social Why?](#13-social-why-chains) ·
14. [Changes to locked files](#14-changes-to-locked-files) · 15. [Commit sequence](#15-commit-sequence) ·
16. [Test plan](#16-test-plan) · 17. [Playwright audit](#17-playwright-visual-and-perf-audit) ·
18. [Risks](#18-risks-and-fallbacks) · 19. [Out of scope](#19-out-of-scope)

---

## 1. Decisions at a glance

| Topic | Decision |
|---|---|
| Lock-on key | **`MMB`**, with **`` ` ``** (Backquote) as the keyboard twin. `Tab` stays the Feel Tuner, untouched. While locked, the wheel cycles targets; `1`–`5` still pick slots. |
| Kick | **`X`**, from any slot, any weapon. Free in play today (`X` is only read while the modal board is open). |
| Unarmed | Always reachable: pressing `1` while slot 1 is active cycles Primary → Secondary → Fists. An empty weapon slot is fists. |
| Class skills | No new keys. **Heavy** = hold and release `LMB`; **Dash art** = `LMB` during a dash (Dash-and-Slash lives here). `C` / `V` / `Q` keep the three dojo skills. |
| Defense | One loop: tap `RMB` on the hit = Gold Perfect Parry; held `RMB` absorbs into a new, documented **Strain** gauge (and a little Qi) until **Guard Break**. Heavy attacks flash crimson and cannot be blocked or parried. |
| "Poise" | Removed everywhere. Master Shen and every humanoid foe use the same Strain gauge the player has. |
| Impact | One pure helper (`impact.ts`) decides hit-stop, knockback, flinch and strain for every hit in the game, replacing four copies of per-family stagger code. |
| Weapons | Pure data: fists + the pack's 6 melee classes × 4 material tiers + 3 launchers, under the pack's own ids (`jian:iron`, `qi_launcher_t2`). Materials reuse today's temper multipliers exactly (×1.0 / 1.25 / 1.5 / 1.8), so `swordTier` 0–3 maps 1:1 onto Wood & Bronze / Forged Iron / Spirit Steel / Jade & Gold. |
| `weapon-door-pack` | Used through one adapter file. Held models come from its `heldGroup(buildGear(...))`, doors from its `DoorRig` and pure `swing.ts`. Where the pack has no entry (fists, a missing size) a procedural fallback draws. |
| Durability | A sparse, pure `Durability` store (per-chunk `Map<localIndex, hp>`), a static `BLOCK_HARDNESS[blockId]`, and one rule: `effective = power − armor`. Blocks at 0 are carved through the existing path, so `PrefabRegistry` sees them as before. |
| Cracks | A single instanced overlay (one draw call, ≤ 4,096 instances) built from the store for loaded columns. No chunk remesh on a hit. Cracks are data-tier: they survive streaming, freezing and save/load. |
| Launcher tiers | T1 Bamboo Fire-Tube (today's rocket), T2 Bronze Qi Cannon, T3 Dragon-Maw Siege Launcher. Numbers in §8.3 make the brief's shot counts come out exactly. |
| Doors | The pack's inward-opening double doors in every town doorway, tracked as `PropField` entries with no voxels. The pathfinder and `NpcBody` never see them, so villagers cannot get stuck; doors open for NPCs by proximity. |
| Loose props | Stool, small table, crate, barrel: new micro-props with a `movable` flag. At home they are ordinary props; kicked, they become cheap rigid bodies that collide with voxels only. Hammer and builders put them back. |
| Loadout state | Lives in the realm (`WorldState.player.loadout`), next to `pack`. It is sim state, so it is audited and saved like everything else. |
| Items and the books | Items are minted only by forge recipes that consumed real inputs. A third identity, **items minted − held = 0**, joins coin and goods under `books balance ✓`. |
| Market | Buy and sell goods at each town's Inn, Forge and Market against real town stock through the existing `tradeAvailable` / `moveGoods` / `transfer` doors. Ask = posted + 25 % (at least +1); bid = posted (today's `sellPack`). |
| Forge | **Commission** (town supplies iron/ore/wood at ask price), **craft** (you supply them) or any mix, plus **reforge** one material step using today's temper table. No background NPC stocking, so headless goldens stay put. |
| Wardrobe | Hat / Back / Robe are **looks**, unlocked as a tailoring service (coin → treasury) and cosmetic only. They are not goods. |
| Save file | One `.json` (`format: 'dao-voxel-lab-save'`, `version: 1`), assembled from the serializers that already exist plus a voxel diff. Export is a Blob download, import a file picker; nothing leaves the browser. |
| Why? | Every drama action records its top scorer reason or grudge on the fact it mints. The chip always shows for drama facts; a speaker who lacks the root says *"No idea what sparked it — ask {Actor} yourself."* |
| Delivery | Three gates on a feature branch (A: combat feel, B: world, C: economy and saves), 16 commits after the pack merge, each green. Push to `main` only when the owner says. |

### Decisions for the owner

Each has a recommendation; the plan below assumes the recommendation.

1. **Lock-on keys.** `MMB` + `` ` `` (recommended), or give `Tab` to lock-on and move the
   Tuner to `` ` ``. The second matches Souls muscle memory but changes a key that three
   on-screen hints and the README name.
2. **Hold-to-charge on `LMB`.** Today holding `LMB` repeats the sword. M1 makes a hold charge
   the class Heavy; tapping still combos. Rocket and hammer keep hold-to-repeat.
   Alternative: put Heavy on `H`.
3. **The "Destruction is a tier" invariant must be rewritten.** Today only the Qi Rocket and
   the Stone Guardian carve, and "sword combos and starter skills carve nothing". The brief
   asks for swords and kicks to chip Light blocks until they break. Proposed wording is in §2.
   Melee still cannot touch earth, stone terrain only "barely", or fortress blocks at all.
4. **Rock is Medium.** The brief lists Stone as Medium, so a T1 rocket no longer digs a
   4-voxel hole in bare rock in one shot (it takes three). Dirt, grass and sand crater as
   today. This changes rocket-digging in caves and on cliffs; §18 has the fallback.
5. **Two new block ids**, `FortressStone` (44) and `WardedWall` (45), used in M1 only by a
   small **Siege Yard** practice range beside each dojo (one Light, one Medium, one Heavy and
   one Warded wall, registered as a prefab so builders mend it). Existing buildings keep
   their blocks. Alternative: also re-skin the Redstone treasury; not recommended in M1.
6. **The T3 Dragon-Maw Siege Launcher is craftable**, at the Great Redstone Forge only, for a
   steep price (3 Guardian Cores). The brief lists only T1–T2 as craftable, but without a source the T3
   could not exist under the closed-loop rule. Alternative: data-only until M2.
7. **Emerald Hollow gets a market.** It has none today (Redstone has Gorge Market Stalls).
   Recommended: stamp the existing `market_stall_row` prefab by the Central Plaza if a free
   7 × 11 rect exists, else a counter at the Harvest Barn door. Either re-records the Emerald
   world goldens, with the reason in the test header, as earlier passes did.
8. **Selling spoils.** Cave ore in `player.loot` can today only be donated for Standing. M1
   lets the Forge also buy it for coin through the same `audit.imported` door. Shards and
   cores stay untradeable.
9. **Reforge labour.** Tempering is free of coin today. M1 charges labour (6 / 12 / 20 coin,
   paid to the smith who did the work). Alternative: keep it free.
10. **Implementation branch name.** Recommended `m1-combat-core`, cut from `main`, with this
    plan branch merged in first.
11. **Merge `weapon-door-pack` at the start.** `CLAUDE.md` forbids merging another feature
    branch unless asked, so this needs a yes. It is one additive commit directly on `main`'s
    head, so the merge is a fast-forward with nothing to conflict. Recommended: merge it as
    step 0 of the implementation branch. If the answer is no, M1 is built on the fallbacks
    and the pack plugs into the one adapter file later.
12. **The top material is "Jade & Gold"** in the pack; the brief said "Jade / Obsidian".
    Recommended: take the pack's name, since its models are painted jade and gold.
13. **The pack's two boss drops** (`dragonfang_blade`, `monarch_wing_blades`) stay out of M1:
    they belong to the Dragon and Butterfly dungeons (M3). The item schema reserves their ids.

---

## 2. Ground rules and invariant changes

Everything in the root `CLAUDE.md` holds. Two lines of it change, both because the brief asks:

**Destruction is a tier** becomes:

> **Destruction is power against hardness.** Every source of block damage has a `BLOCK_POWER`
> entry in `src/combat/combatMath.ts`; every block has a `BLOCK_HARDNESS` tier in
> `src/voxel/hardness.ts`. Blocks lose durability, crack in three stages and break at zero.
> Melee chips Light blocks and barely marks Medium ones; it never touches earth, Heavy or
> Warded blocks. Only launchers and the Stone Guardian breach Medium and above.

**No undocumented mechanics** gains its first enforcement beyond prose: a test bans the word
"Poise" from `src/` and requires every gauge the HUD draws (HP, Qi, Stamina, Strain) to appear
in the README's mechanics table (§16).

Rules this plan is built around:

- **Headless purity.** Gear, items, market, crafting, the realm half of the save file and all
  Why? work are in `src/sim/`, `src/social/` or `src/bridge/` and obey `tests/simPurity.test.ts`.
  The DOM appears in exactly two new places: `src/ui/` panels and `src/save/saveIO.ts`.
- **Closed loop.** No function in this plan writes a coin or good field directly. Coin moves
  through `transfer` (town) and `worldTransfer` (realm); goods through `consume`, `produce`,
  `moveGoods`, `tradeIn`, `tradeOut` and the existing `imported` door. §11 lists every flow.
- **Nothing halts the economy.** Player trade can never take a town below its reserves
  (`tradeAvailable`) or its `treasuryFloor`. Doors and loose props cannot block a path (§9).
  No new sim job, leg or contract is added, so there are no new deadlines to give.
- **Destructible and repairable.** Doors, loose props and cracked blocks all come back through
  the Repair Hammer, the Village Builders and `G`.
- **Per-frame cost independent of world size.** The crack overlay, doors and loose props work
  from per-chunk buckets around the player and fixed caps. Nothing scans the world.
- **Three.js-free cores.** `Durability`, `hardness`, the crack instance picker, `DoorField`,
  loose-prop physics, lock-on maths, the impact model and the weapon tables are pure and
  tested in Node. `tests/props.test.ts`'s source scan is extended to cover them.
- **Glow budget.** Telegraphs, parry flashes and runes are pooled transient effects through
  `IEffects`, not lantern voxels or new halos. Cracks add no emissive.
- **Venue-aware prose.** Vendor lines are written per venue and per town (§11.6); the new
  Why? line exists in all six voices and names no town.

---

## 3. Keybindings

### 3.1 New and changed

| Input | Action | Notes |
|---|---|---|
| `MMB`, `` ` `` | Lock-on toggle | Mouse button 1 is already tracked by `Input` and read by nothing. `Input.ts` gains `preventDefault` on middle `mousedown` so the browser does not start autoscroll. |
| Wheel (while locked) | Previous / next target | Wheel still cycles the hotbar when not locked. |
| `X` | Kick | Gameplay input is suspended while the board is open, so its `X` (quit job) cannot collide. |
| `1` (again) | Cycle Primary → Secondary → Fists | First press selects slot 1 as today. |
| `LMB` tap | Light attack / fire | Unchanged. |
| `LMB` hold, release | Class Heavy | Charge threshold 0.35 s (Tuner: `heavyChargeTime`). Rocket and hammer slots keep hold-to-repeat. |
| `LMB` during a dash | Dash art | Window: first 0.30 s of the dash. |
| `RMB` tap / hold | Perfect Parry / Qi Shield | Same button as today; the loop behind it changes (§5.2). |
| `E` at a door | Open / close | Uses `game.interactPrompt`, which already suppresses the grapple on `E`. |
| `E` at a counter | Trade panel | Inn, Forge, Market. |
| `T` at the forge | Forge panel (commission, craft, reforge) | Was: instant temper. `Y` (donate) unchanged. |
| `I` | Inventory and equipment | Free today. Mouse panel; `I` or `Esc` closes. |

Save and load are two buttons in the Inventory panel footer (**Export save**, **Import
save…**), not keys: `F5`/`F9` belong to the browser.

### 3.2 Unchanged

`W A S D`, `Space`, `Shift`, `Ctrl`/`Z`, `E` (grapple, interact), `F`, `C` `V` `Q`, `R`,
`G` / `Shift+G`, `1`–`5`, wheel, `L`, `[` `]`, `N`, `B`, `O`, `P` / `K`, arrows, `Enter`,
`Esc`, and **`Tab` = Feel Tuner**.

Still free after M1: `H`, `J`, `M`, `U`, `6`–`0`, mouse 3 and 4.

### 3.3 One table instead of three

The key list is hard-coded three times (`ui/Overlay.ts:8-28`, `ui/Readouts.ts:104-124`,
`README.md:92-118`). M1 adds `src/ui/controls.ts` (one `CONTROLS` array of
`{keys, action, context}`) that both UI lists render from, and a test that the README table
names every entry. Raw `KeyboardEvent.code` strings stay; M1 does not add a rebinding layer.

---

## 4. Module boundaries

`pure` = no three.js, DOM, clock or `Math.random`; tested in Node.

```
src/sim/                                   (pure; imports only src/sim)
  items.ts            NEW  ItemKey, class / tier / launcher ids (equal to the pack's), recipes, values
  world/loadout.ts    NEW  LoadoutState on WorldState.player: bag, equip, looks; equip/move/swap
  world/market.ts     NEW  quoteBuy/buyGoods, quoteSell (wraps sellPack), sellSpoils, vendors
  world/forge.ts      NEW  quoteForge/forgeItem, quoteReforge/reforgeItem, sellItem, buyShelf
  world/ledger.ts     EDIT worldAudit gains the items identity
  world/types.ts      EDIT WorldState.player.loadout, settlements[s].shelf, items audit
  world/snapshot.ts   EDIT R.balanced also requires itemsBalanced
  player.ts           EDIT extract payTemper(sim, tier) from playerTemper (behaviour unchanged)

src/social/                                (pure; imports only ./)
  reasons.ts          NEW  ReasonKey → "because" clause templates; topReason()
  brain.ts            EDIT scorers tag reasons with a key; actNpc passes the motive on
  facts.ts            EDIT WHY_KINDS, instigatorOf(); causeOf unchanged
  legoTalk.ts         EDIT hasWhy / answerWhy: no dead end
  react.ts            EDIT mint sites take a motive
  voices.ts           EDIT why_ask_actor × 6 voices
  types.ts            EDIT Fact.instigator?, SpeakCtx.motive?, Reason.key?

src/bridge/                                (pure; imports bridge, sim, social)
  realmSave.ts        NEW  RealmSave = world + WorldBridge + SocialBridges; pack/unpack
  WorldBridge.ts      EDIT tidings carry cause + instigator name; player deeds keep their cause

src/combat/
  impact.ts           NEW  pure  hit weights, hit-stop, knock, flinch, Strain, clash
  lockOn.ts           NEW  pure  pickTarget, cycleTarget, shouldBreak, softAim
  weapons/classes.ts  NEW  pure  combat stats per class and material, launcher tiers
  weapons/skills.ts   NEW  pure  class Heavy and Dash-art definitions
  weapons/models.ts   NEW  three  held model per item: the pack's, else a procedural fallback
  Melee.ts            NEW        replaces Slash.ts: one driver for every melee class, punch, kick
  LockOn.ts           NEW        input, camera hand-off, reticle
  Shield.ts           EDIT       Strain, Guard Break, unblockable heavies
  Rocket.ts           EDIT       reads the equipped launcher tier
  HeldItems.ts        EDIT       slot 1 and 4 models come from weapons/models.ts
  combatMath.ts       EDIT pure  CRATER → BLOCK_POWER (CRATER kept as a derived alias)
  Hotbar.ts, Skills.ts, Hammer.ts, Projectiles.ts, index.ts   EDIT

src/voxel/
  hardness.ts         NEW  pure  BLOCK_HARDNESS, tiers, effective()
  Durability.ts       NEW  pure  sparse store, damage, heal, stages, serialize
  cracks/pick.ts      NEW  pure  which cracked voxels get an instance
  cracks/CrackOverlay.ts NEW three  one InstancedMesh + generated 16 px atlas
  gear/               (from weapon-door-pack, unchanged: models, swing maths, rigs)
  doors/field.ts      NEW  pure  DoorField: which doors exist, their swing state, NPC hold, box tests
  doors/DoorRenderer.ts NEW three  a pooled DoorRig per nearby door, else the fallback leaf
  props/loose.ts      NEW  pure  loose-prop bodies
  props/DynamicProps.ts NEW three  instanced drawing of loose props
  props/catalog/loose.ts NEW pure stool, small table, crate, barrel, the fallback door leaf
  VoxelSave.ts        NEW  pure  voxel diff + durability + props + doors + stamped prefabs
  blocks.ts           EDIT       ids 44, 45 appended; tables extended
  index.ts            EDIT       explode() routes through Durability; resetTown clears it
  PrefabRegistry.ts   EDIT pure  exportStamps()/importStamps() for post-seal registrations

src/packs/
  weaponDoorPack.ts   NEW        the only file that imports src/voxel/gear (an empty stub without the pack)

src/player/
  cameraMath.ts       EDIT pure  lockLook()
  CameraRig.ts, index.ts, PlayerState.ts, PlayerAvatar.ts   EDIT (lock pull, strain, stagger, wardrobe)
  Collision.ts        unchanged  (doors and loose props resolve in a post-pass)

src/npc/
  GuardBrain.ts, realm/roadFoeMath.ts, monsters/brains.ts   EDIT pure  new states and patterns
  Guards.ts, DojoMaster.ts, realm/RoadFoes.ts, monsters/Monsters.ts, society/Duels.ts  EDIT
  realm/Realm.ts      EDIT       load path (modelled on reroll)
  Vendors.ts          NEW        counters, prompts, panel wiring

src/save/
  SaveGame.ts         NEW  pure  compose, validate, version, migrate
  saveIO.ts           NEW  DOM   Blob download, file picker

src/ui/
  controls.ts, Inventory.ts, Trade.ts, LockReticle.ts   NEW
  Vitals.ts, Hotbar.ts, Hud.ts, Overlay.ts, Readouts.ts, styles.ts   EDIT

src/core/Input.ts     EDIT (locked)  middle-button preventDefault
src/types.ts          EDIT (locked)  see §14
src/tuning.ts         EDIT           new Tuner groups: Impact, Lock-on, Weapons, Durability
```

`src/combat`, `src/npc`, `src/ui` and `src/save` may import `src/sim` and `src/bridge`; nothing
in `src/sim`, `src/social` or `src/bridge` imports them. `src/save/SaveGame.ts` imports
`src/bridge/realmSave.ts` and `src/voxel/VoxelSave.ts`; neither of those knows about the other.

---

## 5. Combat core

### 5.1 One impact model

Today `game.hitStop` is set only by skills and the Guardian's death, sword hits have no
hit-stop, and stagger rules are copied per family ("≥ 25 damage staggers 0.3 s" in
`Monsters.ts` and `RoadFoes.ts`, nothing at all in `Guards.struck`). `src/combat/impact.ts`
replaces that with one pure function:

```ts
type Weight = 'light' | 'medium' | 'heavy' | 'finisher';
interface Hit   { damage: number; strain: number; knock: number; lift: number; weight: Weight;
                  unblockable?: boolean; from: Vec3Like; }
interface Guard { strain: number; maxStrain: number; blocking: boolean; facing: number;
                  committed: boolean;   // mid heavy attack: light hits do not interrupt
                  staggered: number; }  // seconds left
interface Outcome { damage: number; strainAfter: number; react: 'none'|'flinch'|'reel'|'stagger'|'guardBreak';
                    reactTime: number; hitStop: number; knock: Vec3; blocked: boolean; }
function resolveHit(hit: Hit, guard: Guard, targetPos: Vec3Like): Outcome
```

| Weight | Hit-stop | Camera shake | Reaction on an unguarded target |
|---|---|---|---|
| light | 0.035 s | 0.05 | flinch 0.18 s (does not interrupt a committed heavy) |
| medium | 0.05 s | 0.10 | reel 0.30 s |
| heavy | 0.08 s | 0.22 | reel 0.45 s, interrupts anything but the Guardian |
| finisher | 0.10 s | 0.28 | reel 0.45 s |
| Perfect Parry | 0.12 s | 0.25 | attacker staggered 1.6 s (today's value) |
| Guard Break | 0.14 s | 0.35 | stagger 1.4 s, damage taken ×1.5 while staggered |

`game.hitStop` already crawls `dt` ×0.06 (`main.ts:143`); `Melee`, `Shield` and the enemy
classes now set it from `Outcome.hitStop`. Knockback is directional: along attacker → target,
rotated toward the swing's travel side by up to 25°, plus `lift`. A killing blow doubles knock.

**Strain** is the one new stat. Every humanoid (player, guards, Master Shen, bandits, cultists,
duelists) has `strain` 0..`maxStrain`. Hits add `hit.strain` (×1.5 when absorbed on a block);
it decays 18/s after 1.2 s without being hit. Full Strain is a Guard Break. Beasts, slimes and
the Guardian have no gauge and use the weight table only.

**Clash.** If the player's strike and a foe's *normal* strike both go active within 0.08 s and
each is inside the other's cone, both are cancelled: sparks at the midpoint, the `parry` SFX at
a lower pitch, both pushed 2 units apart, +10 Strain each. Pure: `isClash(tA, tB, window)`.

All numbers above are Tuner entries in a new **Impact** group.

### 5.2 Qi Shield, Perfect Parry, Strain

Today (`Shield.ts`): holding `RMB` drains Qi 10/s, each block costs 5 Qi and ignores the
attack's damage, a parry refunds 15 Qi, and the shield breaks when Qi hits 0.

M1:

| Situation | Result |
|---|---|
| Tap `RMB` so the shield comes up ≤ `parryWindow` (0.22 s) before a **normal** hit lands | **Gold Perfect Parry**: no damage, Strain −25, Qi +15, gold flash. Melee attacker staggered 1.6 s and takes 40 Strain; a Qi projectile is reflected at its caster (today's gold-parry path). `ParryGate`'s anti-mash re-arm stays. |
| `RMB` held when a normal hit lands | **Absorb**: no HP lost, Strain += damage × 1.5, Qi −5. Pushed back `knock × 0.35`. |
| Strain reaches 100, or Qi reaches 0 while holding | **Guard Break**: shield shatters, 0.9 s stagger (no attack, no shield, move ×0.4), Strain resets to 50, shield locked 1.5 s. |
| A **heavy** (crimson) attack lands, shield up or not | Full damage and knock. Holding the shield into it adds +30 Strain. Get out of the shape instead. |
| Not blocking | As today, through `player.damage`, with the new directional knock. |

Holding the shield still drains Qi 10/s, so turtling stays bounded twice over. The HUD gains a
Strain bar under Qi (`ui/Vitals.ts`); it is hidden at 0.

### 5.3 Telegraph language

One helper in `combat/gfx.ts`, used by every enemy:

- **Normal, parryable:** white-gold glint on the weapon or casting hand, the existing
  `telegraph` SFX, and the wind-up pose. Minimum wind-up 0.40 s.
- **Heavy, unblockable:** a **crimson** flash ring on the attacker, a lower `telegraph` pitch,
  and for area attacks a crimson ground decal showing the exact shape for the whole wind-up.
  Minimum wind-up 0.70 s.

The colour rule is absolute: crimson is never used for a parryable attack, and gold is reserved
for the player's Perfect Parry. Effects are pooled through `IEffects.flash` / `shockwave`.

### 5.4 Unarmed: punch and kick

- **Fists** (class `unarmed`): four-hit combo, cadence 0.20 s, reach 2.4, 9 damage, light
  weight, 10 Strain per hit. Heavy: **Palm Strike** (medium weight, knock 7). Dash art:
  **Flying Kick**.
- **Kick** (`X`, any slot): 0.18 s wind-up, 0.75 s cooldown, reach 2.8 in a 70° cone, 14
  damage, heavy weight, knock 11 + lift 3, **45 Strain**, and it always drops a foe's block
  stance. It is the guard-break tool. It costs one stamina pip so it cannot be spammed.
  The kick also:
  - bursts a door open when it is kicked from the front (§9.1),
  - punts loose props (§9.2): impulse 9 forward + 5 up,
  - chips blocks with `BLOCK_POWER.kick = 12` (§8).

### 5.5 Hybrid lock-on

The camera is the over-the-shoulder `CameraRig`; yaw and pitch live in `PlayerState`.

**Acquire** (`lockOn.pickTarget`, pure): among `combat.targets` that are alive, within 32
units, with voxel line of sight, take the one with the smallest angle to the crosshair inside
35°; if none, the nearest within 12. Hostile targets outrank neutral ones (a new optional
`CombatTarget.hostile` getter); a villager is only picked when nothing hostile qualifies.

**While locked:**

- Camera yaw and pitch are pulled toward the target with a damped spring (half-life 0.12 s,
  `cameraMath.lockLook`). Mouse movement adds an offset of up to ±25° that decays, so you can
  glance without losing the lock.
- Movement stays camera-relative, which makes `A`/`D` a strafe around the target for free.
  Dashes go where the keys point. Attacks face the target (`player.faceLook`).
- A reticle ring sits on the target's chest (`ui/LockReticle.ts`, via `ui/project.ts`); its
  name plate shows HP and Strain.
- The wheel cycles by screen-space order (`cycleTarget`).

**Break:** toggle again; target dead; distance > 40; line of sight lost for 1.5 s; mounting the
flying sword; any modal or mouse panel opening.

**Skill-triggered auto-lock** (no toggle involved, `lockOn.softAim`): when a Dash art starts,
pick a target in a 50° cone within 1.5× the art's reach. For the art's travel time (≤ 0.45 s)
the player's yaw and lunge velocity steer toward it (turn rate capped at 540°/s) and the camera
eases 35 % of the way. When the strike resolves the pull is dropped in one frame: no residual
camera drift, free look returns exactly where the mouse left it. If you were hard-locked, the
hard lock simply continues. Tuner: `autoLockAssist` 0..1 (0 disables).

### 5.6 Removing "Poise"

`DojoMaster.ts` has `POISE = 220`, a plate whose name line reads "POISE" (`:74`), the board
text "break his poise" (`:153`) and the spar toast (`:197`). `README.md:350` and
`docs/MILESTONE1_PLAN.md:648` repeat it.

Master Shen's 220-point pool becomes his `maxStrain`. The plate reads **MASTER SHEN** with a
Strain bar. Board text: *"Fill his Strain to break his guard. Parry the staff, reflect the
bolts. Four clean touches and the bout is his."* The spar rules do not change (you still win by
filling the same 220, he still wins on four touches); only the name and the fact that it is now
the same gauge the player has.

### 5.7 HUD additions

Strain bar; lock reticle; enemy plates with HP + Strain; the slot-1 label shows the weapon in
hand ("Forged Iron Ring-Guard Dao", "Fists"); slot 4 shows the launcher tier or "no launcher".

---

## 6. Enemies

Survey facts this section changes: no enemy blocks or strafes; only the Guardian's slam and
leap landing are unblockable; player hits never stagger a guard; cultists have no ground
hazard and no answer at close range. `GuardBrain`, `roadFoeMath` and `monsters/brains` are pure
and use no RNG; the additions below keep that (choices come from timers, ids and range bands).

### 6.1 Town Guards, Master Shen, bandits, duelists

New pure states in `GuardBrain` and `FoeBrain`: `strafe`, `block`, `heavy`.

| Behaviour | Rule |
|---|---|
| **Strafe** | Between attacks, circle at 3.0–4.5 units. Side = id parity, flipped when a wall probe fails or every 1.8 s. |
| **Block** | Raised when the player starts a swing inside reach and the foe's block timer is ready (2.5 s re-arm); held ≤ 1.2 s, frontal 120° only. Blocked hits do 20 % damage and ×1.5 Strain. A kick, a Heavy or a hit from behind goes through. Dropped while the foe attacks. |
| **Thrust / slash** (normal) | Today's attack: 0.45 s wind-up, parryable. Now medium weight with directional knock. |
| **Overhead / lunge** (heavy) | New: crimson, 0.80 s wind-up, 18 damage (guard) / 14 (bandit), knock 8, 0.9 s recovery, which is the punish window. Used after two normal attacks or when the player is holding the shield. |
| **Reactions** | `Guards.struck` now goes through `resolveHit`, so player hits flinch, reel and Guard-Break guards like anyone else. |
| **Bandit retreat** | Below 30 % HP a bandit backs off to 6 units for 1.5 s before re-engaging, once. |

Guard Qi bolts keep their 0.6 s wind-up and stay reflectable. Master Shen reuses the brain, so
he gains strafe, block and the overhead; his damage values do not change.

`society/Duels.ts` has no pure brain today. Bouts move onto `FoeBrain` with a duelist profile
(70 HP, 9 damage, 0.55 s tell, as now), which also gives duels tests.

### 6.2 Cultists

- **Cast telegraph:** a rune circle grows under the caster for the whole wind-up (0.7 s
  Acolyte, 1.3 s Elder), white-gold for orbs. Orbs stay reflectable.
- **Ground rune** (new, heavy): the Elder marks a crimson circle of radius 2.6 at the player's
  feet that detonates 1.1 s later for 14 damage and lift 6. Unblockable, dodgeable by walking
  out, carves nothing (`BLOCK_POWER.cultRune = 0`). At most 3 live runes. Acolytes cast one
  every third cast. Pure `RuneHazard {x, z, r, t0, fuse}` in `roadFoeMath.ts`.
- **Close-range answer:** when the player is within 3 units the cultist blinks back 6 units
  along a free line (0.35 s, 8 s cooldown) instead of standing still.

### 6.3 Stone Guardian

Kept: slam, orb volley (reflect the whole volley to expose the core), charge, crater-leap.
The Flagship Dragon and Butterfly dungeons stay in M3.

Added or tightened:

| Pattern | Type | Numbers |
|---|---|---|
| **Arm sweep** (new) | normal, parryable | 0.7 s wind-up, 270° arc, reach 5, 18 damage, knock 9. A Perfect Parry staggers it 1.0 s. Chosen at close range, which today has only the slam. |
| **Boulder toss** (new, phase 2) | heavy | Rips a block from the floor, lobs it with `solveBallisticArc`; crimson landing decal r 3 for the flight time; 20 damage; `BLOCK_POWER.guardianBoulder`. |
| **Stomp ripple** (new, phase 2) | heavy | Three expanding rings 0.5 s apart (`inRing`), 12 damage each; jump or dash through the gap. Carves nothing. |
| Slam | heavy | Unchanged numbers; gains the crimson ring decal, hit-stop 0.10 s on landing and distance-scaled shake. |
| Charge | normal | Unchanged; a wall hit now applies `BLOCK_POWER.guardianCharge`. |

Pattern choice is a pure, deterministic selector: range band → candidate list → the candidate
used least recently, never the same pattern twice in a row. It is tested for coverage (every
pattern appears within 12 picks in its band) and for no-repeat.

The literal `2.9` at `Monsters.ts:876` and `it.slam.crater` at `:952` become `BLOCK_POWER`
entries with a radius and a power of 200, which breaks cave stone (Medium, 120 HP) in one hit
exactly as now. `tests/cave.test.ts:574` (the leap landing carves nothing) stays true.

### 6.4 Beasts and slimes

No new attacks. They go through `resolveHit`, so wolves and goblins reel by weight instead of
by the 25-damage threshold, and the spirit boar's charge gets the crimson treatment it already
deserves (it is blockable today; it stays blockable and therefore stays white-gold).

---

## 7. Weapons, materials and launchers

### 7.1 Schema

Ids and recipes are sim data; combat numbers are combat data keyed by the same ids.

The ids are the pack's (`src/voxel/gear/schema.ts`), so an item key is a pack gear id and no
mapping table exists. `src/sim` may not import `src/voxel`, so `items.ts` declares the same
three lists itself and a test asserts they are equal to the pack's.

```ts
// src/sim/items.ts (pure)
const WEAPON_CLASSES = ['jian','twin_daggers','dao','greatsword','spear','staff'] as const;
const MATERIAL_TIERS = ['wood_bronze','iron','spirit_steel','jade_gold'] as const;   // index = old swordTier 0..3
const LAUNCHER_IDS   = ['qi_launcher_t1','qi_launcher_t2','qi_launcher_t3'] as const;
type ItemKey = `${WeaponClass}:${MaterialTier}` | LauncherId;     // 27 keys; 'jian:iron', as getGear() takes
// reserved, not obtainable in M1: 'dragonfang_blade', 'monarch_wing_blades'
interface Recipe   { ore?: number; iron?: number; wood?: number; shards?: number; cores?: number;
                     labour: number; forge?: 'any'|'redstone'; }
const RECIPES: Partial<Record<ItemKey, Recipe>>;             // craftable keys only
function itemName(key: ItemKey): string;                     // "Forged Iron Ring-Guard Dao", as the pack names it
function referenceValue(key: ItemKey): number;               // Σ inputs × base price + labour

// src/combat/weapons/classes.ts (pure)
type CombatClass = WeaponClass | 'unarmed';
interface WeaponStats { hits; cadence; reach; cone; damage; knock; strain; weight: Weight;
                        blockPower; finisher?: {...}; heavy: SkillId; dashArt?: SkillId; }
interface TierStats   { damage: number; blockPower: number; strain: number; knock: number; }
function weaponStats(cls: CombatClass, tier: MaterialTier): ResolvedStats;
```

### 7.2 Classes (values at Wood & Bronze)

| Class (pack name) | Hits | Cadence | Reach | Cone | Damage | Knock | Strain | Block power | Heavy (hold) | Dash art |
|---|---|---|---|---|---|---|---|---|---|---|
| `unarmed` (Fists) | 4 | 0.20 s | 2.4 | 90° | 9 | 2.5 | 10 | 2 | Palm Strike | Flying Kick |
| `jian` (Jian, the fast blade) | 3 | 0.28 s | 4.8 | 110° | 28 | 4.5 | 14 | 6 | Piercing Thrust | **Dash-and-Slash** |
| `twin_daggers` (Twin Spirit Daggers) | 5 | 0.17 s | 3.2 | 100° | 13 | 2 | 8 | 3 | Cross Cut | Shadow Step (×1.5 from behind) |
| `dao` (Ring-Guard Dao, balanced) | 3 | 0.36 s | 4.4 | 130° | 36 | 6 | 20 | 8 | Rising Cleave (lift 7) | Dash-and-Slash |
| `greatsword` (Zhanmadao, heavy) | 2 | 0.62 s | 5.2 | 140° | 62 | 10 | 38 | 14 | Overhead Cleave (block power 24, breaks block stances) | — |
| `spear` (Red-Tassel Spear) | 3 | 0.40 s | 6.4 | 50° | 32 | 6 | 18 | 7 | Sweeping Arc (160°, knock 9) | Lunge (reach 9) |
| `staff` (Bo Staff) | 4 | 0.32 s | 5.4 | 150° | 20 | 7 | 26 | 9 | Ground Pound (ring r 3, no carve) | Vault Kick |

Reach is the hit test's range (it includes the step-in), so it is larger than a model's
length; the ordering matches the pack's models, whose own test pins daggers < jian <
greatsword < spear. A test here keeps the two orderings in agreement.

The `jian` row is today's sword exactly (`Slash.ts`: cadence 0.28, range 4.8, 110°, 28
damage, knock 4.5, crescent-wave finisher ×1.6), so the starting feel does not move. Sustained
damage is deliberately close across blades (≈ 100/s for jian, dao and greatsword) so the choice
is reach, arc, Strain and block power, not a ladder. Every number is a Tuner entry in a new
**Weapons** group.

A Heavy costs 8 Qi; a Dash art costs the dash's stamina pip plus 10 Qi. Neither needs the dojo:
they belong to the weapon. `C` / `V` / `Q` work with any weapon in hand.

### 7.3 Materials

| Tier | Shown as (pack swatch) | Damage | Block power | Strain | Knock | Old tier |
|---|---|---|---|---|---|---|
| `wood_bronze` | Wood & Bronze | ×1.00 | ×1.00 | ×1.00 | ×1.00 | 0 |
| `iron` | Forged Iron | ×1.25 | ×1.25 | ×1.10 | ×1.05 | 1 |
| `spirit_steel` | Spirit Steel | ×1.50 | ×1.50 | ×1.20 | ×1.10 | 2 |
| `jade_gold` | Jade & Gold | ×1.80 | ×1.80 | ×1.30 | ×1.15 | 3 |

In the pack every class is one sculpt repainted per tier, and only the two spirit tiers glow.
That glow is entity-material glow on a held item, not a lantern voxel or a halo, so the glow
budget's counts do not move; the Gate A audit still checks it at night.

The damage column is `cfg.temper`'s existing multipliers. `ctx.combat.swordMult` is now fed from
the weapon in hand (`npc/index.ts:328`) and keeps scaling the dojo skills as it does today.
`PlayerEconomy.swordTier` stays in the state as a legacy field: it seeds the starter jian's
material when a pre-M1 state is loaded and is otherwise unused.

### 7.4 Launchers

| | T1 Bamboo Fire-Tube (`qi_launcher_t1`) | T2 Bronze Qi Cannon (`qi_launcher_t2`) | T3 Dragon-Maw Siege Launcher (`qi_launcher_t3`) |
|---|---|---|---|
| Blast radius | 4.2 (`rocketBlastRadius`) | 5.0 | 6.0 |
| Block power | 60 | 90 | 420 |
| Damage | 60 | 85 | 140 |
| Cooldown | 0.55 s | 0.9 s | 2.2 s |
| Qi per shot | 0 (as today) | 10 | 30 |
| Projectile speed | 60 | 60 | 40 |
| Recoil / rocket-jump | as today | ×1.2 | ×1.6 |

T1 is today's Qi Rocket with the same radius, damage and cooldown; only what the blast does to
hard blocks changes (§8.3). Rockets leave from the model's `muzzle` socket when the pack is
present, and from today's fixed offset otherwise.

### 7.5 Held models and the `weapon-door-pack` seam

`HeldItems.ts` builds one box group per hotbar slot and nothing swaps a model within a slot.
The pack already provides exactly what it needs: `heldGroup(buildGear(id, tier))` returns a
group that "hangs at the right hand, points along -Z and is pitched up by `rotation.x` alone,
so the swing and recoil code works on it unchanged", with the left item of a pair placed
beside it.

One file is the seam, and it is the only file in the game that imports `src/voxel/gear`:

```ts
// src/packs/weaponDoorPack.ts
export interface WeaponDoorPack {
  held(key: ItemKey): { group: THREE.Group; muzzle?: THREE.Object3D; update(frame): void; dispose(): void } | null;
  door(style: DoorStyle, size: '3x4' | '4x5'): DoorHandle | null;     // wraps DoorRig
  doorMath: DoorMath | null;      // swingAngle, SWING_TIME, collisionBoxes, clearWidth, shatterDoor
}
export const PACK: WeaponDoorPack;
```

With the pack merged, each method is a few lines over `buildGear`, `heldGroup`, `buildDoor`
and `swing.ts`. Without it, the file exports `held: () => null`, `door: () => null`,
`doorMath: null`, and everything below falls back. Merging the pack later is then a change to
this one file.

- **`src/combat/weapons/models.ts`** asks `PACK.held(key)` first. **Fallback:** a procedural
  box builder per class (blade length, guard, grip, a tint per tier), extending the boxes
  `HeldItems` already makes. Fists have no model in either case: the slot-1 group is hidden.
- Models are built once per item key and cached; the pack shares geometry buffers between
  copies, so switching weapons allocates nothing after the first use.
- `HeldItems.swing` gains kinds `'thrust' | 'punch' | 'kick' | 'heavy'`; the existing three stay.
- Slash trails and the melee hit test use the pack's `tip` and `base` sockets when present
  (so a spear's trail is as long as the spear), else the class's `reach`.
- **Optional, only with the pack:** guards, bandits, duelists and Master Shen hold a weapon
  through the pack's `wieldGear(rig, def)` (guards a Forged Iron spear, bandits a Wood & Bronze
  dao, Shen a Bo Staff). It is a look; their attacks stay the brain's.

---

## 8. Voxel durability, hardness and cracks

### 8.1 Hardness

`src/voxel/hardness.ts` (pure): one tier per block id, covering all 46 ids (a test checks the
table length equals `BLOCK_COUNT`).

| Tier | HP | Armor | Melee | Blocks |
|---|---|---|---|---|
| Indestructible | — | — | no | Bedrock, Barrier (today's `INDESTRUCTIBLE` table, unchanged) |
| Earth | 20 | 0 | **no** (sparks and a scuff, as today) | Grass, Dirt, Sand, RedSand, TilledSoil, crops, Sapling, all leaves, Water |
| **Light** | 30 | 0 | yes | Plaster, PlasterWarm, WoodPlank, Thatch, PaperScreen, Bamboo, Crate, TrainingPost, Lantern, SpiritLantern |
| **Medium** | 120 | 8 | barely | Stone, Cobble, CobbleMossy, PlazaTile, Brick, WoodDark and PineTrunk (timber beams), Vermilion, RoofSlate, RoofRidge, GoldTrim, CaveStone, RedRock, RedRockDark, IronOre, SpiritCrystal, OvenGlow |
| **Heavy** | 600 | 40 | **no** | IronBlock, FortressStone (new, 44) |
| **Warded** | 900 | 80 | **no** | WardedWall (new, 45) |

```ts
function effective(power: number, tier: Tier, kind: 'melee'|'blast'): number {
  if (tier.indestructible || (kind === 'melee' && !tier.melee)) return 0;
  const through = power - tier.armor;
  return kind === 'melee' ? Math.max(through, power * 0.1) : Math.max(through, 0);
}
```

The melee floor of 10 % is what "barely chip" means: a Bronze Jian (power 6) takes 0.6 off a
120-HP stone block per swing, 200 swings to get through one block.

### 8.2 The sparse store

`src/voxel/Durability.ts` (pure, no three.js):

```ts
class Durability {
  // chunkKey → (local index 0..4095 → remaining hp in tenths, 1..65535). Pristine blocks have no entry.
  private chunks = new Map<number, Map<number, number>>();
  damage(x, y, z, amount): 'none' | 'cracked' | 'broken';    // broken: entry deleted, caller carves
  stage(x, y, z): 0 | 1 | 2 | 3;                             // 1: > 66 %, 2: 33–66 %, 3: ≤ 33 %
  heal(x, y, z): boolean;
  healNear(point, radius, budget): number;                   // Repair Hammer
  healBox(min, max): number;                                 // builders, per prefab
  clearBox(min, max): void;                                  // resetTown
  inChunk(chunkKey): ReadonlyMap<number, number> | undefined;  // overlay and save
  crackedInBox(min, max): number;                            // "is this prefab worn?"
  onChange(listener: (chunkKey: number) => void): () => void;
  serialize(): number[][];  static deserialize(rows): Durability;
  get size(): number;
}
```

- It subscribes to `world.onChange`: when a voxel's id changes for any reason (carved, rebuilt
  by a builder, hammered back, overwritten by a commissioned building) its entry is dropped. A
  newly placed block is always pristine.
- `world.restoreBox` and `world.restore` bypass per-voxel change events in places, so
  `resetTown` calls `clearBox` (or `clear`) explicitly.
- It is **data tier**. Nothing about mesh streaming, `sweep`/freezing or column unloads touches
  it; the chunk store's RLE freeze concerns block ids only.
- Size is bounded by what the player has hit. A hard cap of 200,000 entries evicts the
  least-damaged stage-1 entries first (they are the invisible ones); a test pins this.

### 8.3 What damages blocks

`combatMath.CRATER` (a radius per source) becomes `BLOCK_POWER` (power, radius, kind per
source). `CRATER` remains as a derived read-only alias so nothing that imports it breaks.

| Source | Kind | Power | Radius |
|---|---|---|---|
| Punch | melee | 2 | 1 voxel (the one hit) |
| Kick | melee | 12 | 1 voxel + its 4 face neighbours at half power |
| Weapon light attack | melee | class block power × material | 1 voxel (`strikeWall`'s raycast hit) |
| Overhead Cleave | melee | 24 × material | 1 voxel + 4 neighbours at half |
| Slam (`C`) | melee | 14 | ring r 2 on the ground |
| Crescent Wave, Thunder Palm, sword wave, guard bolt, master fireball and sky orb, cult rune, stomp ripple, leap landing | — | 0 | — |
| T1 / T2 / T3 launcher | blast | 60 / 90 / 420 | 4.2 / 5.0 / 6.0 |
| Guardian slam / charge / boulder | blast | 200 | 2.2 / 2.9 / 3.0 |

Blast profile: full power out to 70 % of the radius, then linear down to 35 % of power at the
edge. Each cell in the sphere gets `effective(profile(d) × power, tier, 'blast')` applied.

What that gives, checked by test (§16):

| Target | T1 (60) | T2 (90) | T3 (420) |
|---|---|---|---|
| **Light** wall (30 HP) | 1 shot: hole of radius ≈ 3.9, cracked rim | 1 shot, full radius | 1 shot |
| **Medium** wall (120 HP, armor 8) | shot 1 → 68 HP (stage 2); shot 2 → 16 HP (stage 3); **shot 3 breaches** (hole r ≈ 3.4) | shot 1 → 38 HP (stage 3); shot 2 breaches | 1 shot |
| **Heavy** wall (600 HP, armor 40) | 20 per shot: 30 shots | 50 per shot: 12 shots | shot 1 → 220 HP (stage 2); **shot 2 tears it open** |
| **Warded** wall (900 HP, armor 80) | no effect (ward flash) | 10 per shot | 3 shots |
| Dirt, grass, sand (20 HP) | crater as today | as today | as today |

Melee against a Light wall: Bronze Jian (6) cracks it on swing 1, stage 2 on swing 2, stage 3
on swing 4, through on swing 5. A kick (12) goes stage 2, stage 3, break.

**The carve path.** `voxel.explode(position, radius, opts)` keeps its signature and gains
`opts.power`. Inside, `world.carveSphere` is replaced by a new pure
`blast(world, durability, position, radius, power)` that walks the sphere once, applies
damage, and for the cells that reach zero does exactly what `carveSphere` does today (skip
`INDESTRUCTIBLE` and `y == 0`, write Air, return the removed list). So debris, dust,
`props.shatterInSphere`, the `PrefabRegistry` missing sets, node bookkeeping and rocket-jump
impulses all behave as before. `carveSphere` itself stays on `VoxelWorld` for tests and tools.
`Slash.strikeWall` (today sparks only) becomes `Melee.strikeBlock`, calling a new
`voxel.chip(x, y, z, power)`.

A block that breaks from melee drops 3–5 debris cubes through the existing `DebrisPool`.

### 8.4 Crack rendering

The greedy mesher merges faces by block id and AO, so cracks cannot be baked into chunk
geometry without splitting quads and remeshing on every hit. Instead:

- **One `InstancedMesh`** of a unit cube inflated to 1.002, at most **4,096 instances**, one
  draw call (`cracks/CrackOverlay.ts`), following the `GhostVoxels` pattern.
- **Per-instance attributes:** position, `aStage` (1–3), `aVariant` (0–3, from the voxel hash
  the chunk material already uses, so a block keeps its pattern).
- **Texture:** a 64 × 48 `DataTexture` generated in code at start-up (no asset file): 4
  variants × 3 stages of 16 × 16 crack tiles, `NearestFilter`. Sixteen texels per voxel face
  matches the 1/16 entity sculpt scale, so cracks read as crisp pixel lines, not noise.
  Stage 1 is a hairline fork, stage 2 a branching web, stage 3 a shattered web with chips
  darkened. Each face rotates the tile by the face index.
- **Shading:** multiply-darken with `alphaTest`, `polygonOffset` to sit on the face, depth
  write off. It includes three's fog chunks so it closes with the `FogCurtain`, and the night
  tint uniforms so cracks do not glow after dusk. No emissive.
- **Which voxels get an instance** (`cracks/pick.ts`, pure): cracked voxels in loaded columns
  with at least one non-opaque neighbour, nearest the player first, up to the cap. Stage 3
  outranks stage 1 when the cap bites.
- **When it rebuilds:** when `Durability.onChange` fires for a chunk within range, on column
  load and unload (`ChunkRenderer.streamer` hooks), and when the player has moved 8 units.
  Rebuilds are coalesced to one per 100 ms and walk only the buckets of chunks within 6
  chunks of the player. Per frame it costs nothing.

### 8.5 Repair

- **Repair Hammer:** each swing, after `prefabs.repairNear` and `field.restoreNear`, spends any
  remaining voxel budget on `durability.healNear` at 4 cracked blocks per voxel of budget.
  `Hammer.findRepairPoint` also samples cracked blocks, so the crosshair's in-range cue lights
  for a cracked wall.
- **Village Builders:** `VillageRuntime` calls `prefabs.repairPrefab` and
  `field.restoreForPrefab`; M1 adds `durability.healBox(prefab.min, prefab.max)` on the same
  paths, and a prefab with `missingVoxels === 0` but `crackedInBox > 0` now counts as damaged
  for `nearestDamaged` (a small `wear` callback passed to the registry, which stays pure).
  Healing cracks pays no repair credit in M1, so no coin rule changes.
- **`G`:** `resetTown` clears the store in the reset area.

### 8.6 New blocks and the Siege Yard

`FortressStone` (44) and `WardedWall` (45) are appended to `BlockId`; `SOLID`, `OPAQUE`,
`WALKABLE` true; not emissive. A Warded block hit below its armor shows a brief pale ward
ripple (a pooled flash, not a glow voxel).

A **Siege Yard** prefab beside each dojo holds four 5 × 4 target walls, one per tier, with a
sign naming each material. It is where the tiers can be felt, and where the Playwright audit
shoots. It is registered, so the builders mend it. Adding it re-records the world goldens.

---

## 9. Hinged doors and loose props

### 9.1 Doors

Doorways today are open 3 × 4 holes (`SOCKET_WIDTH` × `SOCKET_HEIGHT`); there are no door
entities. The pack supplies the doors themselves: three double-door styles
(`village_timber_door`, `lacquer_pavilion_door`, `fortress_iron_gate`) for 3 × 4 doorways, the
pavilion door also for 4 × 5, each two leaves hinged on the wall's inner face. Its pure
`swing.ts` defines how they move and block:

- one opening angle, 0 (shut) to `MAX_SWING` 110°; **both leaves swing inwards**, away from
  the door's front, so a leaf never cuts its jamb;
- `swingAngle(t, style, from)` with three styles: `open` (0.7 s, eases to 95°), `shut`
  (0.6 s) and `kick` (1.1 s: slams to the stop and rebounds), each continuing smoothly from
  wherever the door stands;
- `collisionBoxes(def, at, angle)`: a chain of small boxes that hug both leaves at any angle;
- `shatterDoor(def, at, angle)`: coloured splinters as the same `MicroDebris` records broken
  furniture uses. Its own rule: only a blast that carves voxels calls it; a kick just swings
  the door.

M1 adopts that model rather than inventing a second one. What M1 adds is the game around it.

**Which doors exist.** Generation places one at every socket of kind `door` and every
`RegionPlace.door`, as a `DoorPlacement` (lowest corner of the doorway, quarter-turn `rot`,
front facing out of the building) owned by the building's prefab. Gates and open arches get
none. Style follows the owner: cottages, barns and stalls `village_timber_door`; inns, shops,
courts and halls `lacquer_pavilion_door` (the only style for 4 × 5 doorways); forges, jails,
Redstone's fortified buildings and the Siege Yard `fortress_iron_gate`.

**Bookkeeping through `PropField`.** Each door is also a `FieldProp` of a new def `swing_door`
(category `door`, `solid: false`, so it writes no Barrier cell and no voxel). That buys, with
no new code paths: shattering in blasts (`shatterInSphere`), the Repair Hammer
(`restoreNear`), the Village Builders (`restoreForPrefab`), `G`, and a place in the save
file's shattered list. The static prop renderer skips the `door` category.

**`src/voxel/doors/field.ts`** (pure) holds the moving part, keyed by prop id:

```ts
interface DoorState { id; def: DoorDef; at: DoorPlacement; motion: { style: SwingStyle; t: number; from: number } | null;
                      angle: number; npcHold: number; }
class DoorField {
  step(dt): void;                         // advances only doors in motion or held
  interact(id): void;                     // E: 'open' if shut, 'shut' if open
  kick(id, fromFront: boolean): void;     // from the front: 'kick'; from inside: rattles, stays shut
  holdFor(id): void;                      // an NPC is near: open, and stay open while held
  boxes(id): Box[];                       // collisionBoxes at the current angle
  resolve(playerBox): Vec3;               // push the player out of leaf boxes
  segmentHit(a, b): DoorHit | null;       // projectiles against leaf boxes
  near(x, z, r): DoorState[];             // per-chunk-column buckets, so cost follows the player, not the world
}
```

- **`E`** shows "Open door" / "Close door" within 2.2 units on either side.
- **Kicked from the front,** or hit by a Heavy or a blast wave too weak to carve: the `kick`
  swing. Anything standing in the arc behind it takes the kick's knock at half strength.
  Because the pack's doors open inwards only, a kick **from inside** cannot burst one: it
  rattles (a 4° shake and a thud) and the prompt reminds you `E` opens it.
- **Player collision:** a post-pass after `moveAndSlide` against `boxes(id)` of doors within
  3 units. `Collision.ts` is not changed. A leaf swinging into the player pushes them along.
- **Projectiles:** leaf boxes stop bolts and detonate rockets; a wide-open door leaves the
  doorway clear (`clearWidth`).
- **Breaking:** launchers and the Guardian's blasts shatter a door (`shatterDoor` into the
  existing debris pool). Melee and kicks never do, as the pack intends.
- **Sound:** a pitched-down `dash` for the bang and `hit` for the rattle until door sounds exist.

**NPCs can never be stuck on a door**, by construction: a door writes no voxel and no Barrier
cell, so the voxel A* in `Pathfinder` and the AABB in `NpcBody` are unaware of it. Separately,
any NPC body within 2.0 units of a door calls `holdFor`, which swings it open (0.7 s) and lets
it shut 1.2 s after the last body leaves. A villager can at worst brush a moving leaf for a
few frames. The headless sim knows nothing of doors. Two tests pin this: generation with and
without doors yields identical voxels, and a scripted villager route through every town
doorway takes the same time either way.

**Drawing (`doors/DoorRenderer.ts`).** A pool of the pack's `DoorRig`s for the nearest 24
doors in loaded columns (two meshes each; the pack shares geometry between copies), with the
rig's angle set from `DoorField`. If the perf gate is missed, the fallback is one
`InstancedMesh` per style and leaf side over the same shared geometry.

**Without the pack** (`PACK.door() === null`): the leaf is meshed from the `swing_door`
micro-prop definition by the existing `meshMicroGrid` (a plank leaf at 0.25-cell detail), and
`doors/field.ts` uses a built-in copy of the three swing curves and a plain two-box collider.
Placement, bookkeeping, NPC holds and tests are identical either way.

### 9.2 Loose props

The catalog has no standalone stool, crate, barrel or small table. M1 adds four to
`props/catalog/loose.ts` and a `movable` field to `MicroPropDef`:

| Prop | Size (voxels) | At home | Mass | Breaks at |
|---|---|---|---|---|
| `wooden_stool` | 0.75 × 0.75 × 0.75 | not solid | 1 | a rocket within its inner radius |
| `small_table` | 1 × 0.75 × 1 | solid | 3 | any rocket, a Heavy attack |
| `wooden_crate` | 1 × 1 × 1 | solid | 2 | any rocket, three sword hits |
| `storage_barrel` | 1 × 1.25 × 1 | solid | 2.5 | any rocket, a Heavy attack |

`Furnish.ts` places them: stools at inn and tavern tables, crates and barrels at the barns,
forges, market stalls and the caravan yard. The large set pieces that already exist (banquet
table, bookshelf, anvil) stay static and shatter-only.

**Life of a loose prop** (`props/loose.ts`, pure):

1. **At home** it is an ordinary prop: instanced by the existing renderer, with its Barrier
   cell if solid.
2. **Launched** by a kick, a Heavy, a Slam or a blast wave: `PropField.lift(id)` removes its
   Barrier cell and it becomes a body `{pos, vel, yaw, spin, awake}`.
3. **Flying:** gravity 26 (the `DebrisPool` value), collision against voxels only with
   `subSteps` so it cannot tunnel, restitution 0.35, friction on ground contact. No
   body-to-body collision. At most **48 awake bodies**; the oldest is put to sleep first.
4. **At rest** (speed < 0.3 for 0.4 s on the ground) it sleeps where it lies, **without a
   Barrier cell**. The player's post-pass nudges it aside; an NPC walking through gives it a
   small shove. Because a displaced prop never writes collision, it cannot wall a villager in
   or close a doorway.
5. **Broken** above its threshold: `field.shatter(id)` and the existing `MicroDebris`.
6. **Restored:** a prop that is shattered *or away from home* counts as needing repair, so the
   hammer's `restoreNear` and the builders' `restoreForPrefab` return it to its home pose.

Loose props are drawn by `props/DynamicProps.ts`: one `InstancedMesh` per def (4 draw
calls), instance matrices rewritten only for awake bodies. A body
whose column unloads is put to sleep on the ground below it; sleeping bodies cost nothing.

### 9.3 Out of scope here

No structural collapse: a wall with its base shot out stays up, as today.

---

## 10. Inventory, equipment and wardrobe

### 10.1 State

```ts
// src/sim/world/loadout.ts (pure) — on WorldState.player, beside `pack`
interface LoadoutState {
  bag: (ItemKey | null)[];                 // 24 slots; position is state, so the grid is stable
  primary: ItemKey | null;  secondary: ItemKey | null;  launcher: LauncherId | null;
  hand: 'primary' | 'secondary' | 'fists';
  looks: { head: string | null; back: string | null; outfit: string | null };
  unlocked: string[];                      // wardrobe ids paid for, sorted
}
function moveItem(core, from: SlotRef, to: SlotRef): Result;   // swap-or-move; type-checked per slot
function setLook(core, slot, id | null): Result;
```

It is realm-level because it travels with the player, so `Purse`, `playerLeave` and
`playerEnter` do not change.

**Starting kit** (minted once in `createWorldSim`, counted under `items.minted.starter`):
`jian:wood_bronze` in Primary, `qi_launcher_t1` (the Bamboo Fire-Tube) in Launcher, the
`peasant_linen` look. That is exactly
what the player has today, so nothing is taken away. The Repair Hammer, grapple and flying
sword are abilities, not items, and stay on their hotbar slots.

### 10.2 The panel (`I`)

`src/ui/Inventory.ts`, plain DOM through `el()`, `dv-` classes in the one stylesheet, a
read-only view model (`InventoryHudState`) in, commands out through the existing dispatch:

- **Left:** the avatar's six equipment slots: Primary, Secondary, Qi Launcher, Hat, Back, Robe.
- **Centre:** the 6 × 4 weapon bag.
- **Right:** read-only material rows exactly as the sim holds them: **Spoils** (ore, shards,
  cores from `loot`), **Pack** (`pack`: grain, bread, wood, ore, iron, tools), **Job satchel**
  (`carry`), and coin.
- **Footer:** selected item's stat card (every number from §7.2, so nothing is hidden), then
  **Export save** and **Import save…**.

Drag and drop uses pointer events (`pointerdown` / `move` / `up` with a ghost element), not the
HTML5 drag API, which misbehaves inside the HUD's `--dv-k` zoom. Double-click equips or
unequips, so the panel is usable without dragging. A drop on a slot of the wrong type bounces
back with a toast ("A launcher goes in the launcher slot").

It is a **mouse panel**: it follows the Talk / Desk pattern (`game.mousePanel`, release the
pointer lock). `Society.setMouse()` currently derives the flag from `talk.open || desk.open`
alone; that becomes a small shared arbiter (`ui/mousePanels.ts`) that Talk, Desk, Inventory and
Trade all register with. The world keeps running while the panel is open, and it closes itself
if the player takes damage.

### 10.3 Wardrobe on the player

`PlayerAvatar` is procedural boxes and wears nothing today; `socketsFromHinges(h)` in
`entities/rig.ts` is documented as fitting it but is unused. M1 wires it:

- **Hat** and **Back** mount on the head and back sockets as `WornItem`s, from `HEAD_GEAR`
  (bamboo douli, scholar cap, iron guard helm, princess crown) and `BACK_GEAR` (cloth pack,
  explorer backpack, sword scabbard, sect cloak).
- **Robe** recolours and recuts the avatar's robe boxes from `OUTFITS` (peasant linen, jade
  sect robes, blacksmith apron, magistrate coat, royal brocade) through the same `recut` /
  `dressedParts` path villagers use.
- The `hand` wearables are not offered: the hand belongs to the weapon model.

Looks are **cosmetic and say so** in the panel ("Looks change nothing but how you look"). They
are unlocked at the Market for 6 / 12 / 20 coin by rarity; see §11.5.

---

## 11. Market and crafting: closed-loop math

### 11.1 What exists

- Coin, town: `transfer(sim, from, to, amount, reason)`, parties `PLAYER = -1`, `TREASURY = -2`.
  Identity: `coinTotal === coinExpected + audit.coinNet`.
- Coin, realm: `worldTransfer(core, from, to, amount, reason)`. Identity (`worldAudit`):
  `net + purses + escrow + stashes === 0`.
- Goods, town: `consume` / `produce` book the change; `auditGoods` must be 0.
- Goods, realm: `moveGoods(core, from, to, good, qty, reason)`; identity
  `Σ(tradeOut − tradeIn) = cargo + stashes + pack`.
- What a town will part with: `tradeAvailable(sim, good)` = surplus + barn above reserve.
- What a town can pay: treasury above `treasuryFloor` (wage bill × 1.75).
- The player can already **sell** (`world.sellPack`, at the posted price) and buy a meal
  (`playerBuyBread`). The player cannot buy any good to keep, and no weapon item exists.

M1 adds no new primitive. Every flow below is a composition of those.

### 11.2 Prices

- **Bid** (town buys from you) = posted price `settlements[s].prices[g]`. Unchanged.
- **Ask** (town sells to you) = `posted + max(1, ceil(posted × 0.25))`.

So `ask > bid` always, in every town: buying and selling back in one town always loses coin.
Carrying goods between towns for the spread is the intended trade, and is bounded three ways:
posted prices refresh each evening from real stock (`refreshPrices`), a town sells only above
its reserve, and a town pays only above its floor.

### 11.3 Flows

`P` = player purse, `T` = the town's treasury, `S` = the smith who did the work.

| Action | Coin | Goods and items | Identity it rests on |
|---|---|---|---|
| **Buy goods** (`buyGoods`) | `transfer(P → T, qty × ask)` | `moveGoods(town → pack)`; `qty ≤ tradeAvailable` and `pack[g] + qty ≤ packCap` | realm goods: `tradeOut` and `pack` rise together |
| **Sell goods** (existing `sellPack`) | `transfer(T → P, qty × bid)`, capped at treasury above floor | `moveGoods(pack → town)` | as today |
| **Sell spoils** (`sellSpoils`, ore only) | `transfer(T → P, qty × bid)`, same cap | `loot.ore −= qty`; barn `+= qty`; `audit.imported += qty` | town goods: the `imported` door donation already uses |
| **Meal** (existing `playerBuyBread`) | 2 coin `P → T` | inn bin or barn → `consume` | as today |
| **Forge an item** (`forgeItem`), each input: player's part | — | ore / shards / cores from `loot` enter through `imported`; wood / iron / ore from `pack` enter through `moveGoods(pack → town)`; all land in the forge bin | town and realm goods |
| … town's part (commission) | `transfer(P → T, shortfall × ask)` | forge bin first, then barn **above reserve** | no goods leave the town |
| … the recipe | `transfer(P → S, labour)` (to `T` if the smith is gone) | `consume(sim, good, need)` for every input from the forge bin; `items.minted[key] += 1`; item → bag | items: minted − held = 0 |
| **Reforge one step** (`reforgeItem`) | `transfer(P → S, labour)` | `payTemper(sim, tier)`: today's `cfg.temper` costs, consumed exactly as `playerTemper` does; the item's material index + 1. `minted[old] −= 1`, `minted[new] += 1` | items |
| **Sell an item** (`sellItem`) | `transfer(T → P, floor(referenceValue / 2))`, capped at treasury above floor | bag → `settlements[s].shelf` | items: shelves are holders |
| **Buy from the shelf** (`buyShelf`) | `transfer(P → T, referenceValue)` | shelf → bag | items |
| **Unlock a look** | `transfer(P → T, fee)` | `unlocked += id` (a service, not a good) | coin only |

Every function is `quote*` + act: the quote returns the lines the UI shows (`{good, need,
fromPlayer, fromTown, coin}`, labour, total, and a `reason` if it cannot be done), and the act
re-derives the quote and refuses if it changed, so the panel can never charge a stale price.
Every refusal has a plain reason ("The granary is at its reserve", "The treasury is at its
floor: it can pay 14 of 30 coin today", "The smith is not at the forge").

Guards carried over from `sellPack`: a `knownRobber` is refused at every counter, and lots held
for a delivery contract are excluded (`freePack`'s rule moves from the UI helper into the sim,
closing the gap the survey found).

### 11.4 The three identities

```
coin   town:  coinTotal === coinExpected + audit.coinNet                 (unchanged)
       realm: net + purses + escrow + stashes === 0                      (unchanged)
goods  town:  auditGoods(sim) === 0                                      (unchanged)
       realm: Σ(tradeOut − tradeIn) === cargo + stashes + pack           (unchanged)
items  realm: for every ItemKey:  minted[key] === bag + equipped + Σ shelves      (new)
```

`worldAudit` gains the items line; `world/snapshot.ts` sets `R.balanced` only when all three
hold; the Ledger prints `books balance ✓` from that flag as now. No weapon can enter the world
except through `forgeItem` (which consumed inputs) or the one-time starter kit.

**Why commissions instead of NPC-stocked shelves.** Having smiths forge stock in the
background would be the other honest way to fill a shop, but it would draw iron every evening
in every headless run, move every realm golden, and compete with tool-making in Emerald Hollow,
whose quarry is nearly worked out. A commission consumes the same real town iron, but only when
the player orders, so a headless run with no player actions is **bit-identical** to today.

### 11.5 Recipes

Wood & Bronze pieces are made from raw ore and wood; Forged Iron from iron bars, wood and a
shard quench. Spirit Steel and Jade & Gold are reached by reforging, which is today's temper
table.

| Item | Wood & Bronze | Forged Iron |
|---|---|---|
| Jian | 2 ore, 1 wood, labour 4 | 3 iron, 1 wood, 6 shards, labour 8 |
| Twin Spirit Daggers | 2 ore, 1 wood, labour 4 | 3 iron, 1 wood, 6 shards, labour 8 |
| Ring-Guard Dao | 3 ore, 1 wood, labour 5 | 4 iron, 1 wood, 6 shards, labour 10 |
| Zhanmadao | 5 ore, 2 wood, labour 7 | 7 iron, 2 wood, 6 shards, labour 14 |
| Red-Tassel Spear | 1 ore, 3 wood, labour 4 | 2 iron, 3 wood, 6 shards, labour 8 |
| Bo Staff | 4 wood, labour 3 | 1 iron, 4 wood, 6 shards, labour 7 |

| Reforge | Cost (existing `cfg.temper`) | Labour |
|---|---|---|
| → Forged Iron | 6 shards, 3 iron | 6 |
| → Spirit Steel | 14 shards, 6 iron, 1 core | 12 |
| → Jade & Gold | 30 shards, 10 iron, 2 cores | 20 |

| Launcher | Recipe | Where |
|---|---|---|
| T1 Bamboo Fire-Tube | 4 iron, 2 wood, 8 shards, labour 12 | either forge |
| T2 Bronze Qi Cannon | 8 iron, 2 wood, 20 shards, 1 core, labour 24 | either forge |
| T3 Dragon-Maw Siege Launcher | 14 iron, 4 wood, 40 shards, 3 cores, labour 40 | Great Redstone Forge (decision 6) |

Shards and cores are always the player's own: towns do not stock them. The forge needs its
smith at work, which is the rule tempering has today (`SettlementView.ts:380-405`).

### 11.6 Vendors

| Counter | Emerald Hollow | Redstone Gorge | Sells | Buys |
|---|---|---|---|---|
| Inn | Drunken Crane Inn | Ember Kettle Inn | a meal (as today), bread | grain, bread |
| Forge | Iron Crane Forge | Great Redstone Forge | ore, iron, tools; commissions; the shelf | ore, iron, wood, spoils ore, weapons |
| Market | new (decision 7) | Gorge Market Stalls | grain, bread, wood, tools; looks | every tradeable good |

There is no `market` `PlaceId` and M1 does not add one (that would ripple through every layout
and cast). Vendors are a small pure table in `world/market.ts`: `{kind, settlement, at, name,
sells, buys}`, with `at` taken from the layout's building entry. The Notice Board's **Sell**
page stays and calls the same functions. The Market keeps hours (06:00–20:00); the Inn is
always open.

`src/ui/Trade.ts` is the Inventory panel with the equipment column swapped for the counter's
stock, each row showing on-hand quantity, ask and bid. The Forge adds **Commission / Craft**
and **Reforge** tabs listing every recipe with its quote lines. Counter greetings are written
per venue and town and name only what is in the table above.

---

## 12. Save and load

### 12.1 What already round-trips

`WorldSim.serialize()` / `restoreWorldSim` (which nests every town's `dao-village-sim` save),
`WorldBridge.serialize()` / `new WorldBridge(world, {saved})`, and `SocialBridge.serialize()` /
`new SocialBridge(sim, saved)` are all tested to continue to an identical later hash. None of
it is wired to the game: `Realm` has no load path, and nothing in `src/` outside the pure
layers calls a save or restore.

### 12.2 The file

```jsonc
{
  "format": "dao-voxel-lab-save",
  "version": 1,
  "app": "<package.json version>",
  "generator": { "seed": 1, "spec": "<WorldSpec id>", "pristine": 994952505 },   // fingerprint of the sealed world
  "realm": {                       // src/bridge/realmSave.ts, pure
    "world":   { /* WorldSave: state (incl. player.loadout, pack, shelves, items audit), specs, sims */ },
    "bridge":  { /* SavedWorldBridge */ },
    "society": [ { /* SavedBridge, one per settlement */ } ],
    "host":    { "acc": 0.0, "at": 0, "directHeat": true }     // the few Realm fields the sim does not hold
  },
  "player": { "pos": [x, y, z], "yaw": 0, "pitch": 0, "hp": 100, "qi": 100, "strain": 0, "activeSlot": 0 },
  "voxel": {                       // src/voxel/VoxelSave.ts, pure
    "chunks":     [ [chunkKey, "<base64 of ChunkCodec.encodeChunk>"], ... ],   // world.editedChunks() only
    "durability": [ [chunkKey, [localIndex, hp, ...]], ... ],
    "stamps":     [ { "blueprint": "...", "origin": [x, y, z], "rot": 0, "theme": "...", "name": "..." } ],
    "props":      { "shattered": [id, ...], "loose": [ [id, x, y, z, yaw], ... ] },
    "doors":      [ [id, angle], ... ]
  }
}
```

- **Sparse.** Only chunks that differ from the sealed world are written, each RLE-encoded by
  the existing `ChunkCodec`. An untouched world saves no chunks at all.
- **Plain data.** `Set`s are already turned into sorted arrays by the social serializer; a test
  asserts the whole file survives `JSON.parse(JSON.stringify(x))` unchanged and contains no
  `NaN`, `undefined` or `Infinity`.
- **Skills, XP, Standing, jobs, heat, jail** are inside the town sims. **Inventory and
  equipment** are inside `world.state.player.loadout`. Nothing about the player's progress lives
  outside the pure state except position, look and vitals.
- **Not saved, by rule:** anything that is a pure function of the above (meshes, villager
  bodies, caravan views, the crack overlay), and short-lived fight actors (projectiles, road
  foes on the field, a bout in progress, live runes). Road foes and cave monsters come back
  from their sim records as they do when the player walks away and returns.

### 12.3 Export

1. **Export save** is disabled with a reason while a spar, a duel bout, an arrest or the
   Guardian fight is live.
2. At the end of the frame, after the sim and bridge event queues have drained (the survey
   found undrained queues are not serialized), `SaveGame.compose(...)` builds the object.
3. `saveIO.download(json, "daovoxellab-day-37.json")`: a `Blob`, an object URL, a synthetic
   `<a download>` click, then `revokeObjectURL`. No network, no server, no `localStorage`.

### 12.4 Import

1. **Import save…** opens a hidden `<input type="file" accept="application/json">`, read with
   `File.text()`.
2. `SaveGame.validate(text)` (pure): parses, checks `format`, runs `migrate` up to the current
   `version`, checks the shape, and compares the `generator` fingerprint with the running
   build's sealed world. A file from a build with different worldgen is **refused with a clear
   message** and an offer to load the realm only (sim, society and gear onto a fresh world);
   it is never half-applied.
3. On a valid file, with the loop paused: `resetTown()` over the whole world → decode and write
   each saved chunk → `importStamps` re-registers commissioned buildings (the voxel diff has
   already restored their voxels) → `prefabs.resync()` rebuilds the missing sets from data →
   props, loose poses, doors, durability.
4. The realm: `restoreWorldSim` → `new WorldBridge(world, {saved})` → a `SocialBridge` per town
   → host fields re-applied (`directHeat` defaults to true and must be set again) → the steps
   `Realm.reroll` already does to rebind (`runtime.rebind(sim)`, `adopt()`).
5. Player pose and vitals, then one `snap` of the camera, then unpause.

Any throw in steps 3–5 restores the pre-import state from a snapshot taken at step 3 (the
current session composed into a save object in memory) and reports the error, so a bad file
cannot leave a broken world.

### 12.5 Determinism

The test (§16) saves a scripted session at day 12 with a cart mid-road, a cracked wall, a
shattered prop, a kicked crate, a forged weapon and a feud in progress; restores it into a
fresh process; and requires equal `world.hash()`, equal durability, props and doors, and equal
realm, bridge and society hashes, both immediately and after both copies run to day 40.

---

## 13. Social `Why?` chains

### 13.1 Today

- `Fact` already has `cause?: string` (a clause that reads after "because") and
  `causeId?: FactId`; `causeOf(state, f)` resolves them.
- `Scorer` returns `reasons: {label, delta}[]`. In `actNpc`, `best.reasons` is in hand but
  never read, and `SpeakCtx` has no field to carry it.
- Of the six drama actions, only `StartFeud` records a cause (`causeId` = the actor's most
  negative fact-backed memory). `InsultRival` (`humiliated` / `bested`), `Challenge`
  (`bested`), `SpreadSlander` (the rumour), `ExposeSecret` (`confided`) and `ReportCrime`
  (`punished`, which has `aboutId` only) record nothing about motive.
- `hasWhy` hides the chip when a fact has no cause, or when its cause is a fact the speaker
  does not believe. That is the dead end.

### 13.2 Recording the spark

- `Reason` gains an optional stable `key` (`'dislikes'`, `'hot_temper'`, `'grudge'`,
  `'envy'`, `'duty'`, …). Labels and deltas do not change, so cards look the same and
  `tests/social.test.ts:128-139` (reasons sum to the score) still holds.
- `src/social/reasons.ts`: `topReason(reasons)` = the largest positive delta, first on ties;
  and a table from key to a "because" clause with `{a}` (actor) and `{t}` (target) slots, e.g.
  `hot_temper` → "{a} has a temper that boils over", `dislikes` → "{a} has never been able to
  stand {t}". Data only, no town or person named.
- A **motive** is `{causeId}` when the actor holds a fact-backed grudge against the target
  (the rule `StartFeud` already uses, lifted into `rootGrudge(state, actor, target)`), else
  `{cause: clause(topReason)}`. `actNpc` computes it from `best.reasons` and passes it in
  `SpeakCtx.motive`.
- All six mint sites write it, plus a new `instigator: PersonId` on the fact (who set this in
  motion; for `bested` the subject is the winner, who may not be the challenger):

| Card | Fact minted | Where | Gains |
|---|---|---|---|
| InsultRival | `humiliated` / `bested` | `legoTalk.ts:1131` | motive, instigator |
| Challenge | `bested` | `legoTalk.ts:1037` | motive, instigator |
| StartFeud | `feud` | `brain.ts:422-424` | keeps its `causeId`; falls back to a text cause when there is no grudge fact; instigator |
| SpreadSlander | rumour (`stole_from` / `skims`) | `facts.ts:323` | motive, instigator (the slanderer); never told along with the rumour |
| ExposeSecret | `confided` | `react.ts:337` | motive, instigator; `aboutId` as now |
| ReportCrime / Arrest | `punished` | `react.ts:465` | `aboutId` as now (the crime is the cause); instigator = the reporter, with their motive as `since` |

No RNG call and no scoring change is added, so behaviour is identical; only the recorded
fields grow.

### 13.3 No dead ends

- `WHY_KINDS` = the drama kinds above plus `feud`. For a fact of these kinds that the speaker
  believes, **`hasWhy` is always true**.
- `answerWhy` then has three honest answers:
  1. The speaker knows the root (a text cause travels with the fact; a `causeId` fact they
     believe): `why_because` / `why_since`, as today. The cause fact becomes the topic, with
     its own `Why?` chip, so chains run as deep as the record goes.
  2. The speaker **is** the instigator: they always know their own motive, and say it.
  3. Otherwise: the new `why_ask_actor` line, in six voices. Blunt: *"No idea what sparked it
     — ask {x} yourself."* `{x}` is the instigator's name, the only slot, as `L(...)` requires.
- A slander rumour is the interesting case: bystanders believe the theft happened and can only
  point you at the slanderer's victim or source; the slanderer, asked, gives case 2 only if
  the existing guarded / `withheld` rules let them. Lying stays as it is.
- A root that is a trait clause ("because Old Ma has a temper that boils over") is the end of
  the chain: it is an answer, so there is no further chip.
- Authored cast backstory of these kinds gets an authored `cause` where it lacks one; a test
  fails on any seeded `WHY_KINDS` fact without one.

### 13.4 Across towns

`causeId`s are town-local and never cross; text causes already do (`Tidings.cause`). M1 flattens
a `causeId` into its clause when tidings are built (`WorldBridge.tidingsOf`), carries the
instigator's name as text, and removes the early return at `WorldBridge.ts:492-494` that drops
the cause from player deeds. A bystander in the other town can therefore say "ask {x}" about
news from afar, with the town supplied from data.

### 13.5 Tests that change

- `tests/whyFollowUp.test.ts`: `:72`, `:79`, `:82` (no cause → no chip) and `:100`, `:105`,
  `:127`, `:137` (no chip for a disbeliever or for an owner without the culprit fact) are
  rewritten to the new contract: the chip is present for `WHY_KINDS`, the forced answer is
  `why_ask_actor`, and the owner's line still does not name the culprit.
- `tests/socialGolden.test.ts`: the SOAK state hashes (seeds 1 and 7) and BRIDGE hashes (seeds
  1 and 5) move because surviving facts carry new fields; FRESH does not. They are re-recorded
  in the same commit with the reason in the header, and that commit also asserts the
  **chronicle hash and event counts are unchanged**, which proves no behaviour moved.
- The social purity scan does not strip line comments, so the new files avoid the banned words
  even in prose.

---

## 14. Changes to locked files

| File | Change |
|---|---|
| `src/types.ts` | `GameState`: `lockTarget`, `strain`, `handWeapon`. `CombatTarget`: optional `hostile`, `strain`, `maxStrain`. `DamageInfo`: `weight`, `strain`. `ProjectileSpec`: `blockPower`. `IVoxelSystem`: `durability`, `doors`, `chip(x, y, z, power)`, `explode` opts gain `power`. `ICombat`: `lockOn`, `kick()`, `strikePlayer` opts gain `weight`. `HOTBAR_SLOTS`: slot 1 and 4 labels become functions of the equipped item. New `InventoryHudState`, `TradeHudState`; `IHud` gains `inventory`, `trade`. `VillageHudState.gear.swordTier` → `weapon: string`. |
| `src/core/Input.ts` | `preventDefault` on middle-button `mousedown` on the canvas; nothing else. |
| `src/voxel/blocks.ts` | Append ids 44, 45; extend the six tables. Append-only. |
| `src/combat/combatMath.ts` | `BLOCK_POWER` added; `CRATER` derived from it. |
| `CLAUDE.md` | The two invariant edits in §2; `src/voxel/CLAUDE.md` gains one line each for `Durability` (data tier) and doors (no voxels). |
| `README.md` | Controls table, a Strain row in the mechanics table, weapon and hardness tables, market, crafting, save/load; every "poise" removed. |

---

## 15. Commit sequence

On the implementation branch. Every commit leaves `npx vitest run` green and `npm run build`
clean, and adds its own tests. Nothing goes to `main` until the owner says.

**Gate A — combat feel**

1. **Why? chains.** §13 in full: reasons, motive, instigator, `why_ask_actor`, tidings,
   updated and new tests, re-recorded social goldens. First because it is pure and independent.
2. **Impact model and Strain.** `impact.ts`; `Shield` rewritten to §5.2; player stagger;
   Strain bar; every existing hit routed through `resolveHit`; hit-stop on sword hits; Poise
   removed from `DojoMaster`, the README and the docs; the Poise ban test.
3. **Weapon data and loadout state.** `sim/items.ts`, `world/loadout.ts`, the items identity,
   starter kit, `weapons/classes.ts`, `swordMult` fed from the weapon in hand.
4. **Melee driver, fists and kick.** `Melee.ts` replaces `Slash.ts` with the jian row
   reproducing today's numbers; the `1` cycle; punch; Kick on `X`; `HeldItems` through
   `weapons/models.ts`; `src/packs/weaponDoorPack.ts` (adapter, or stub); `controls.ts`.
5. **Lock-on and class skills.** `lockOn.ts`, `LockOn.ts`, `cameraMath.lockLook`, the reticle,
   Heavy and Dash arts with soft aim; `Input.ts` middle button.
6. **Enemies.** Guard and foe strafe / block / heavy; duels on `FoeBrain`; cultist runes and
   blink; Guardian sweep, boulder, ripple and selector; the telegraph helper.

   *Gate A check: suites, build, `scripts/m1-shots.cjs --gate a`, audit, owner playtest of feel.*

**Gate B — the world**

7. **Durability core.** `hardness.ts`, `Durability.ts`, `blast`, `BLOCK_POWER`, launcher tiers
   in `Rocket` (still one launcher: the starter T1), `voxel.chip`, ids 44 and 45, the
   invariant text. No rendering yet; tests prove the shot counts.
8. **Crack overlay and repair.** `cracks/`, hammer and builder healing, `resetTown`,
   `stream-check` budgets.
9. **Siege Yard.** The prefab by each dojo; world goldens re-recorded.
10. **Doors.** `swing_door`, `DoorField` over the pack's `swing.ts`, `DoorRenderer`, the player
    post-pass, projectiles, NPC hold, kick bursts, shatter and repair.
11. **Loose props.** The four props, `movable`, `loose.ts`, `DynamicProps`, furnishing,
    punting, shatter and restore; world goldens re-recorded (furniture writes Barrier cells).

    *Gate B check: suites, build, `--gate b` shots, `scripts/m1-perf.cjs`, audit.*

**Gate C — economy and saves**

12. **Inventory and wardrobe.** `Inventory.ts`, the mouse-panel arbiter, equip and look
    commands, `PlayerAvatar` sockets and robe.
13. **Market.** `world/market.ts`, vendors, `Trade.ts`, the Emerald market (decision 7), the
    closed-loop soak.
14. **Forge.** `world/forge.ts`, commission / craft / reforge, shelves, `T` opens the panel,
    launcher crafting.
15. **Save and load.** `realmSave.ts`, `VoxelSave.ts`, `PrefabRegistry` stamp export,
    `SaveGame.ts`, `saveIO.ts`, `Realm` load path, the round-trip tests.
16. **Docs and audit.** README, `docs/ROADMAP.md` status, the full Playwright run and perf
    comparison, fixes from the audit.

    *Gate C check: everything, then stop for the owner's playtest and the word on `main`.*

**Step 0**, before commit 1 and only with the owner's yes (decision 11): merge
`origin/weapon-door-pack` (a fast-forward from `main`), re-run the suites and record the new
baseline. If the answer is no, commits 4 and 10 ship the stub and the fallbacks, and the pack
later changes `src/packs/weaponDoorPack.ts` alone.

---

## 16. Test plan

Baseline on 2583a88, measured in the planning container: `npx vitest run` passes **2,022 tests
in 45 files in 46 s** and `tsc --noEmit` is clean. The pack's `tests/gear.test.ts` was not run
here; step 0 of the build re-measures the baseline with the pack merged.

### New suites

| File | What it pins |
|---|---|
| `tests/impact.test.ts` | The weight table; Strain gain, decay and Guard Break; blocked vs unblocked; committed heavies ignore light hits; unblockable ignores block and parry; `isClash`; knock direction and the killing-blow double. |
| `tests/weapons.test.ts` | The sim's class, tier and launcher id lists equal the pack's; every class × tier resolves; the jian row equals today's `Slash` constants; tiers are monotone and equal `cfg.temper` multipliers; stat reach is ordered like the pack's model lengths; sustained damage of the three blades within ±10 %; every class has a Heavy; every name is in the README; `models.ts` returns a fallback for every key against the stub pack and the pack's model when it is present. |
| `tests/lockOn.test.ts` | `pickTarget` (cone before distance, hostile before neutral, line of sight); `cycleTarget` order and wrap; every break condition; `softAim` turn-rate cap and that the pull is exactly zero one frame after release. |
| `tests/durability.test.ts` | Table covers `BLOCK_COUNT`; `effective` including the 10 % melee floor and melee immunity; **the shot-count table of §8.3, cell for cell**; stage thresholds; an entry dies when its voxel changes; `healNear`, `healBox`, `clearBox`; the 200,000 cap evicts stage 1 first; serialize round-trip; **entries survive `world.sweep` and a full unload/reload of their column**. |
| `tests/crackOverlay.test.ts` | `pick`: buried voxels excluded, cap respected, nearest first, stage 3 outranks stage 1, deterministic variant per voxel, only loaded columns. The generated atlas has three distinct stages (each stage strictly adds texels). |
| `tests/doors.test.ts` | Every `door` socket in both towns has a door and no gate does; generation with and without doors gives identical voxels; every door's style has a model for its doorway size; the angle stays within 0..110° through any sequence of `E`, kick and hold; a kick from the front bursts it and one from inside does not; `resolve` never pushes the player into a solid voxel; `segmentHit` shut vs wide open; NPC hold has the doorway clear (`clearWidth`) before arrival at walking speed; the built-in fallback curves match the pack's `swingAngle` at sampled times; **a villager route through every doorway takes the same time with doors as without**; shatter and restore through `PropField`. |
| `tests/looseProps.test.ts` | A punted crate comes to rest, never inside a voxel (max speed, `subSteps`); bounce energy decays; the 48-body cap; a displaced prop holds **no** Barrier cell; break thresholds; hammer and builder restore return it to its home pose; column unload puts it to sleep on the ground. |
| `tests/loadout.test.ts` (the pack owns `tests/gear.test.ts`) | Starter kit; `moveItem` swap and type rules; the `hand` cycle; legacy `swordTier` seeds the starter material; gear survives a town crossing; the items identity after every operation. |
| `tests/market.test.ts` | Ask > bid for every good at every price; a same-town buy-and-sell-back loses coin; `tradeAvailable`, `packCap` and `treasuryFloor` are never crossed; robber refusal; contract lots excluded; stale quotes refused; spoils sale books `imported`. **Soak:** a scripted trader bot (buys low, hauls, sells, commissions, reforges, buys looks; seeded) runs 100 days on seeds 1 and 7 across both towns, and after **every day** `worldAudit` holds, every town's `coinBalanced` and `goodsBalanced` hold, and the items identity holds; no town ends with more hunger deaths or unpaid wage-days than the same seed without the bot plus a fixed margin. |
| `tests/forge.test.ts` | Every recipe: inputs consumed from the forge bin, coin to the right party, one item minted; mixed player / town supply; refusal when the barn is at reserve; reforge equals `playerTemper`'s consumption exactly; T3 only at the Redstone forge; sell to shelf and buy back; **a headless 100-day run with no player actions is hash-identical to the baseline** (the no-background-stocking promise). |
| `tests/saveGame.test.ts` | The §12.5 scenario: equal hashes at once and at day 40; the file is JSON-stable; `format` / `version` / fingerprint refusals; a truncated or hand-edited file is refused and the session is intact; a throw mid-import rolls back; an untouched world saves zero chunks; a save of a heavily cratered world stays under 5 MB; `migrate` from a synthetic v0. |
| `tests/whyChains.test.ts` | After a 100-day soak on seeds 1 and 7, every `WHY_KINDS` fact has `cause`, `causeId` or `since`, and an `instigator`; for every such fact and every believer, `hasWhy` is true and `answerWhy` is never `dontKnow`; walking `Why?` from any drama fact ends in a finite number of steps at a text cause or an `ask {x}` line; the instigator always answers with the motive; `why_ask_actor` exists in all six voices with only `{x}`; tidings carry the clause and the name. |
| `tests/controls.test.ts` | No two `CONTROLS` entries share a key in the same context; the README table names every entry; `Tab` is the Tuner and nothing else. |

### Existing suites that change

- `tests/combat.test.ts`: `:449` reads `BLOCK_POWER.guardianCharge`; `Shield` tests move to the
  Strain loop; `ParryGate` tests untouched.
- `tests/cave.test.ts`: `:574` still holds (leap landing carves nothing); Guardian selector
  tests added.
- `tests/roadFoes.test.ts`: block, strafe, heavy, retreat, rune and blink states.
- `tests/whyFollowUp.test.ts`, `tests/socialGolden.test.ts`: §13.5.
- `tests/worldGolden.test.ts`, `tests/worldgen.test.ts`: re-recorded in commits 9, 11 and 13
  (Siege Yard, loose props, Emerald market), each with its reason; glow bounds must still pass
  untouched, since nothing added glows.
- `tests/props.test.ts`: the three.js-free source scan extended to `hardness`, `Durability`,
  `cracks/pick`, `doors/field`, `props/loose`, `VoxelSave`, and the pure combat files.
- `tests/worldRealm.test.ts:1695`: the banned-word regex gains a sibling test that "Poise"
  appears nowhere under `src/`.
- `tests/simPurity.test.ts`: no edit needed; it scans the new sim, social and bridge files
  automatically.
- `tests/streaming.test.ts` and `scripts/stream-check.cjs`: crack-overlay instances and dynamic
  prop instances are inside their caps, and return to the same counts after walking 20 chunks
  away and back.

---

## 17. Playwright visual and perf audit

Scripts (need `npm run dev`; they drive `window.__dao`: `ctx`, `paused`, `advance`, `step`,
`render`): `scripts/m1-shots.cjs` and `scripts/m1-perf.cjs`. Screenshots at device scale 2 go
to a sub-agent for audit against this list, per roadmap rule 5.

### Visual checklist

**Combat feel (Gate A)**

- [ ] Fists: all four punches and the kick pose read at gameplay distance.
- [ ] One frame mid-swing for each of the six weapon classes: reach and arc visibly differ.
- [ ] Each class in all four tiers in the hand: tiers distinct; only Spirit Steel and Jade &
      Gold glow, and not enough to light the scene at night.
- [ ] Normal wind-up (white-gold glint) and heavy wind-up (crimson ring) side by side on a
      guard: unmistakable at 15 units, day and night.
- [ ] Perfect Parry: gold flash, attacker staggered, Strain bar drops.
- [ ] Guard Break: shield shatter, Strain full, player stagger pose.
- [ ] Lock-on: reticle on the chest, target plate with HP and Strain; after a wheel cycle the
      reticle is on the neighbour.
- [ ] Dash-and-Slash: three frames (start, lunge, after) showing the camera returning to free.
- [ ] A guard blocking, and the same guard after a kick with the block down.
- [ ] Cultist rune: growing cast circle, crimson ground rune with the player inside, then
      outside at detonation.
- [ ] Guardian: sweep wind-up, boulder landing decal, stomp ripple rings.
- [ ] Master Shen's plate: his name and a Strain bar; the word "Poise" nowhere on screen,
      board or toast.
- [ ] HUD: Strain bar, weapon name on slot 1, launcher tier on slot 4; key hints match §3.

**World (Gate B)**

- [ ] Siege Yard before any shot; Light wall after one T1 shot (hole, cracked rim).
- [ ] Medium wall after T1 shots 1, 2 and 3: stage 2, stage 3, breach.
- [ ] Heavy wall after T3 shots 1 and 2; Warded wall shrugging off T1 with the ward ripple.
- [ ] Crack stages 1–3 close up on plaster, plank, cobble, brick and fortress stone: crisp
      pixel lines, aligned to faces, no z-fighting, no shimmer while moving, correct at night
      and in fog.
- [ ] A cracked wall, then after walking 20 chunks away and back: identical.
- [ ] Hammer on a cracked wall: cracks gone. A builder doing the same.
- [ ] Doors: shut, opened with `E`, burst by a kick from the front (mid-swing, at the stop),
      rattled from inside, shattered by a rocket, and mended. All three styles, and the
      pavilion door in a 4 × 5 doorway; no leaf cuts a jamb at any angle.
- [ ] A villager walking through an inn door that opened for them.
- [ ] A crate mid-flight from a kick; stools scattered in the inn; a barrel shattered; the room
      after the builders restored it.

**Economy and saves (Gate C)**

- [ ] Inventory panel at 1280 × 720 and 1920 × 1080: grid, six slots, material rows, stat card;
      a drag in progress.
- [ ] Player wearing each hat, back piece and robe.
- [ ] Trade panel at the Inn, Forge and Market in both towns: stock, ask and bid; a refusal
      reason showing.
- [ ] Forge panel: a commission quote with mixed player and town inputs; a reforge quote.
- [ ] Ledger after a trading session: `books balance ✓` and `realm books balance ✓`.
- [ ] `Why?` on a feud from a bystander ("ask {x} yourself"), then from the instigator (the
      cause), then `Why?` again on the cause.
- [ ] Export, reload the page, import: two screenshots from the same spot, before and after,
      pixel-compared (cracks, a missing wall, a displaced crate, the equipped weapon).

### Perf checklist

Measured by `m1-perf.cjs` at four stations (Emerald plaza, Redstone forge yard, the road
midpoint, the Guardian's cave), 20 s each, against the same script on `main`:

- [ ] Frame time p50 and p95 within **+5 %** of `main` at every station with nothing damaged.
- [ ] With 2,000 cracked blocks in view and 40 loose props at rest: p95 within **+10 %**.
- [ ] Draw calls: crack overlay **1**; loose props **≤ 4**; doors **≤ 48** (24 pooled rigs, two leaves each).
- [ ] A T3 blast (radius 6): the frame it lands in stays under 20 ms.
- [ ] 48 awake props: physics step under 0.5 ms.
- [ ] Crack overlay rebuild under 2 ms, at most one per 100 ms.
- [ ] `stream-check.cjs` passes: no mesh, instance or listener leak over a there-and-back run.
- [ ] Heap after a 5-minute fight-and-wreck loop, then `G`: back within 5 % of the start.
- [ ] Save: compose under 150 ms, import under 2 s, on the cratered test world.
- [ ] Nothing in the per-frame profile scales with world size (spot check by running the same
      scene at the world's far corner).

---

## 18. Risks and fallbacks

| Risk | Mitigation / fallback |
|---|---|
| **Rock as Medium changes rocket-digging** (decision 4). Cave shortcuts and cliff craters need three T1 shots. | `BLOCK_HARDNESS` is one table: natural `Stone`, `CaveStone` and `RedRock` can move to a "Rock" tier (60 HP, armor 0: two T1 shots) without touching code. How ore nodes are mined (`ResourceNodes`) is checked in commit 7; if mining goes through `explode`, ore keeps a one-hit rule. |
| **Hold-to-charge makes the sword feel laggy.** | The tap path is unchanged (release before 0.35 s = light attack on press, not on release). Fallback: Heavy on `H`, one Tuner flag. |
| **Scope.** Sixteen commits across every layer. | Three gates that each stand alone. Gate A is shippable without B or C; B without C. If time runs short, the order of cuts is: Guardian boulder and ripple, duels on `FoeBrain`, wardrobe on the player, the Emerald market building (the Notice Board page still trades). |
| **Enemy block and strafe make fights tedious.** | Block has a 2.5 s re-arm and a 1.2 s cap, and the kick always opens it. All timings are Tuner entries; Gate A ends in a playtest. |
| **Lock-on camera fights the collision boom.** | Lock only drives yaw and pitch targets; the boom (`cameraMath`) still owns distance and collision. `tests/camera.test.ts` gets a locked-camera-in-a-corridor case. |
| **Crack overlay z-fights or shimmers.** | `polygonOffset` plus the 1.002 inflate; fallback is a per-face quad set built only for exposed faces (same data, more instances). |
| **A leaf swings into furniture or a wall return** just inside a doorway. | Generation checks the inward arc of both leaves against voxels and prop cells; a blocked doorway gets a door whose open angle is capped short of the obstacle, or none, and a test counts both cases per town. |
| **Loose props without collision feel ghostly to NPCs.** | Accepted trade for "never stuck"; NPCs shove them. If it reads badly, a resting prop can re-take a Barrier cell only when that cell is neither a doorway threshold nor in a corridor narrower than three. |
| **Trade unbalances a town.** | Reserves and floors bound it by construction; the soak compares against the no-trade baseline. The 25 % spread is one constant. |
| **Goldens.** Social goldens move in commit 1; world goldens in 9, 11, 13. | Each is re-recorded once, deliberately, with the reason in the test header, and commit 1 proves behaviour did not change by the unchanged chronicle hash. Realm sim goldens must **not** move in any commit; commit 14's no-player test enforces that. |
| **Save files across builds.** Any worldgen change invalidates voxel diffs. | The generator fingerprint refuses cleanly and offers a realm-only load. `version` + `migrate` cover schema changes. |
| **Save size.** | Sparse chunks and RLE; the 5 MB test. Fallback: `CompressionStream('gzip')` behind the same `.json` name is rejected (it would no longer be plain JSON); instead cap durability entries written to stages 2–3. |
| **`weapon-door-pack` changes under us**, or the owner prefers not to merge it yet. | Only `src/packs/weaponDoorPack.ts` imports it, and every call through that file has a fallback, so M1 builds, runs and passes with or without the pack. A test runs the weapon and door suites against the stub as well. |
| **Inward-only doors** mean a kick from inside cannot burst one. | Stated in the prompt and the README. If it feels wrong in the Gate B playtest, the fix belongs in the pack's `swing.ts` (a signed angle), not in a second door model here. |
| **Pooled door rigs cost draw calls** in a dense street. | The pool is capped at 24; the fallback is instancing per style over the pack's shared geometry. |
| **Middle mouse button** on trackpads and some mice. | The `` ` `` twin; both are in the hints. |
| **New invariants drift.** | The Poise ban, the README-names-every-gauge test and the controls test make "no undocumented mechanics" mechanical for what M1 adds. |

---

## 19. Out of scope

- Full structural collapse (unsupported walls falling).
- The Flagship Dragon and Butterfly dungeons (M3); any new dungeon.
- NPC-stocked shop shelves and NPCs using or carrying weapon items; NPC wardrobe changes.
- Armour with stats, weapon wear, enchantments, ammunition.
- A rebinding menu or gamepad support.
- Autosave, `localStorage` saves, cloud saves, multiple slots (the file is the slot).
- Eating from the pack in the field (bread bought to the pack is a trade good in M1).
- Tradeable shards and cores.
- The pack's two boss drops (`dragonfang_blade`, `monarch_wing_blades`): M3.
- Changing anything inside `src/voxel/gear/`; M1 only consumes it.
- Merging or rebasing `mahjong-inn`, `wilderness-setpieces` or any other feature branch, and
  `weapon-door-pack` itself unless the owner says yes to decision 11.
- Pushing to `main`.

---

## 19. As built: where the code differs from this plan

Written when Gate C closed. The plan above is kept as approved; this section is the errata.

**Save file (§12).**
- The file is `{ format, version, app, generator, realm, player, voxel }`. `generator` is
  `{ size, pristine, prefabs, props, doors }`: the world's dimensions, the hash of the sealed
  world and the counts generation left. `realm` is `{ world, bridge: { state, towns }, host:
  { seed, acc } }`; each town's society is nested in `bridge.towns` rather than listed beside it.
- `voxel` is `{ chunks, durability, stamps, props: { shattered, loose }, doors }`. Chunks are
  stored only where they differ from the sealed world. A commissioned building is stored as its
  stamp (blueprint, origin, rotation, name) and replayed before the chunk diff goes on.
- There is **no "load the realm only" offer**. A file whose `generator` does not match the
  running world is refused whole, with the reason, and nothing is changed.
- Crop, tree and vein voxels are not saved as voxels: `Realm.resyncNodes()` redraws them from
  the sim after a load.
- The player's loadout, bag and looks live in `world.state.player.loadout` (sim state), so they
  ride the realm half of the file; `player` in the file is pose, HP, Qi, Strain and active slot.
- Saving and loading are refused during a spar, a duel, an arrest or a live raid.
- The buttons are in the Inventory's footer; there is no separate save menu and no autosave.

**Loose props (§9.2).** Four props are loose (stool, small table, crate, barrel), 34 in the realm.
A second renderer, `props/DynamicProps.ts`, draws the ones away from home. `PropField.breakLoose`
is a second way to break a prop, called only from `props/loose.ts`; `explode()` remains the only
thing that shatters fixed furniture and doors.

**NPC weapons (§7.5, optional).** Done for the Emerald Hollow watch (iron Red-Tassel Spears),
bandits (Wood & Bronze Ring-Guard Daos) and Master Shen (Bo Staff). Redstone's guards keep
their own kit.

**Forge.** The old `T` temper is retired; `T` opens the smith's book. `Y` still donates.

**Pointer lock.** A lock requested as one mouse panel closes can be granted after the next has
opened; `Input` now lets the last request win (`lockWanted`).

