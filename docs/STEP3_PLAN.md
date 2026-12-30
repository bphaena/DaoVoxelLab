# Step 3 — "Words to Me": integration plan

Goal: one playable Phase 1 slice. Every piece below already exists somewhere; Step 3 wires them
into loops that close (act → witnesses → talk → court → jail → succession → build).

Surveyed before writing this: `origin/main` 62f21e3, `origin/social-engine` 5bc07a6,
`origin/micro-props` 7d15931, `src/sim/social.ts` (an empty hook), `src/combat/Masters.ts` +
`MasterBase.ts` (dojo aggro). Baseline on main: 737 tests green, build clean.

## 0. Ground rules (unchanged)

- `src/sim/`, `src/social/` and the new `src/bridge/` are pure: no three.js, no DOM, no wall clock,
  seeded RNG only. `tests/simPurity.test.ts` is extended to scan all three.
- Coin is closed-loop. **The sim's wallets are the only truth**; the ledger must always read
  `books balance ✓`.
- Nothing may halt the economy: every new plan kind (court, jail, duel) has a deadline.
- Everything placed is destructible and repairable, props included.

## 1. Merges

Both branches only add files (`src/social/**`, `src/voxel/props/**`, their tests and gallery
scripts), so they merge without conflicts. One merge commit each.

## 2. Layering

```
 3D (three.js)        src/npc/*  src/ui/*  src/voxel/props/renderer.ts
        │  witnesses by sightline / room / distance          ▲ barks, duels, court, jail
        ▼                                                    │
 src/bridge/          SocialBridge  (pure, runs in Vitest and in the 100-day soak)
        │ applyWorldEvent / speak                            ▲ drainEffects
        ▼                                                    │
 src/social/          facts, ties, Lego dialogue, NPC brains (merged, untouched API)
 src/sim/             economy + crime + NEW justice.ts + chief.ts (state, coin, plans)
```

`src/sim` may not import `src/social` (purity test), so the glue lives in `src/bridge/`.

### Identity
Social person ids: player = 0, villager `vid` = social id `vid + 1` (same order as `CAST`).
A test pins names and roles of all 17 on both sides.

### Coin (the invariant)
Social keeps its own `coin` numbers and is not closed-loop by itself (daily allowance, fines and
gifts that vanish). The bridge wraps every social call:

1. mirror sim → social (`people[i].coin = wallet`, player included);
2. run the social call, drain effects;
3. apply each `coins` effect as an exact sim transfer (clamped to what the payer has);
4. any remaining social *loss* (fine, gift bought) moves wallet → village treasury;
   any social *gain* with no payer (allowance) is discarded;
5. mirror again.

`coinTotal(state) === sim.coinExpected` after every step — asserted in the soak.

### Time and place
The sim clock drives social time: NPC social turns are spread over the day phase (07:00–17:00)
and the evening phase (18:00–22:00), then the social day rolls over. Before each turn the
villager's social `at` is set from where the sim says they are; asleep, KO or jailed villagers
skip their turn.

### World → social (`bridge.*` → `applyWorldEvent`)
| 3D happening | social event | witnesses |
|---|---|---|
| player blast damages a building / shatters props (Magistrate furniture counts double) | `place_damaged` | awake villagers with line of sight ≤ 34 m, or in the same building |
| hammer repair finishes a building, job pay collected | `place_repaired` | same rule |
| monster / Stone Guardian slain | `monster_slain` | same rule (+ everybody for the Guardian, word travels) |
| raid beaten off with the player fighting | `raid_repelled` | everyone awake in town |
| player hits a villager | `assault` | same rule, victim included |
| player breaks out of the cell | `place_damaged` at the watchtower + sim heat | guards in sight |

### Social → world (`drainEffects`)
| effect | what the world does |
|---|---|
| `bark` | speech bubble over the speaker (3D), chronicle |
| `relationship`, `scandal`, `stance` | mood emote over both heads; toast when it involves the player |
| `duel_challenge` | the two walk to the plaza and fight; result goes back through `finishDuel` |
| `heat` (player) | sim crime heat (WANTED when it crosses the line) |
| `crime_reported` | a court case is opened in `sim/justice` |
| `coins` | sim wallet transfer (see above) |

## 3. New pure sim modules

### `sim/justice.ts`
State: `cases`, `inmates`, `playerSentence`, `barsIntact`.
- **Case** (suspect villager or player, charge, severity, evidence). The magistrate (the sitting
  Chief, else Elder Bai) hears it at Jade Cloud Pavilion: the accused is walked there by a guard
  (`planKind: 'court'`, deadline → heard in absence).
- **Verdict**: fine → *treasury* (closed loop), and for serious charges a short sentence. The
  guard walks the convict to the cell (`action: 'jailed'`), release at the deadline.
- **Player**: while WANTED — *surrender* (hearing at once: pay the fine, or serve), *pay the fine*
  at the Pavilion / to a guard, or be *knocked down by guards* (wake in the cell). In the cell:
  wait, pay, or break the bars. A breakout seen by a guard is fresh WANTED heat.
- Bars broken → every inmate walks free (the sim is told through a `jailBars` report).

### `sim/chief.ts`
State: `holder` (villager id or player), `taxOverride`, `bounties`, `rivalBid`, `history`.
- **Paths to the seat**: (a) press a vote — ballots come from social ties (trust + respect) and
  village standing; (b) Elder Bai steps down for a trusted, respected player; (c) a conviction for
  corruption (Wen Zhu's skimming, exposed by the player) forces an emergency vote with the exposer
  favoured. Steward Wen Zhu campaigns on his own and can take the seat if nobody stops him.
- **Powers** (holder = player): head tax 0–5, post bounties (wanted goods pay ×1.5), pardon or
  extend sentences, **commission construction** → `blueprint` report → the existing
  `repair | construct` job pipeline. Elder Bai keeps doing the paperwork either way, so the
  economy never waits on the player.

## 4. Micro-props in the village (`src/voxel/props/field.ts`, `src/voxel/Furnish.ts`)

- `furnish(world, manifest)` (pure, deterministic) places catalog props inside the existing
  buildings and returns a `PropField`: Jade Cloud Pavilion (magistrate desk, dragon seat, treasury
  chest), Inn (banquet + tea tables, wine rack, lanterns), Bakery (bread rack, hearth pot), Forge
  (anvil, weapon rack), Dojo (Mu Ren Zhuang, scroll shelf), cottages (beds, screens, tea tables),
  Needs Board, the cave's Spirit Crystal, and the **jail cell** in the Crane Watchtower: stone
  cell closed by `iron_jail_bars_panel` props (one padlocked).
- Solid props block bodies through an invisible `Barrier` block (solid, never meshed, never owned
  by a prefab), so the bars really gate the cell and the pathfinder walks around furniture.
- **Shatter**: inside `voxel.explode` — i.e. exactly the blasts that already carve voxels (Qi
  Rocket, Stone Guardian slam / charge). Sword combos and starter Qi skills have crater tier 0 and
  never call it. Debris flies through `MicroDebrisPool`.
- **Repair**: a shattered prop is repair debt on the building that owns it. Builders restore it
  as part of that building's job (also on forced / headless job closure); the player's Repair
  Hammer restores props in its pulse. Town reset (G) restores everything.

## 5. 3D + UI

- `src/npc/Society.ts`: owns the bridge on top of `VillageRuntime`; computes witnesses; turns
  bridge output into bubbles, emotes, duels, the court scene and jail marches.
- `src/npc/Talk.ts` + `src/ui/Talk.ts`: **E** on any of the 17 opens the conversation panel
  (mouse released while it is open): "Within earshot: …", *Pull aside (private)*, 3–4 quick
  replies (keys 1–4), the Lego composer (Ask about / Tell about / Flatter / Escalate / Mock /
  Request / Offer / Report), clickable follow-up chips. Role actions stay one click / key away:
  Chief → job board, Blacksmith → temper / donate; Master Shen keeps his own board.
- Ledger (**L**): tabs *Ledger* | *Chronicle & Web* (filter Drama / Involving You / Everything,
  key relationships and rumours).
- Court, surrender, jail and the **Chief's Desk** (tax, bounties, cell, commission from the
  40-prefab catalog onto a meadow plot) reuse the keyed board panel.

## 6. Dojo aggro

`MasterBase.playerEngaged()` treats "inside the dojo ring" as consent. Change: a master fights
only once the player has struck it (and then for as long as the player stays in the ring);
entering the Dojo to see Master Shen is always safe.

## 7. Tests and proof

New Vitest suites: bridge (cast sync, witnesses, effects), crime → trial → jail → breakout, coin
conservation across fines / bribes / gifts / taxes, succession (all three paths + Wen Zhu) and a
commissioned prefab built by the builders, prop shatter & repair, dojo aggro, and a 100-day
headless soak with social + economy together (books balanced every day, nobody starves, no stuck
plans, deterministic hash). Then: full suite, `npm run build`, Playwright screenshots audited by a
sub-agent, perf probe, README / ROADMAP.

## 8. Commit order

1. this plan  2. merge social-engine  3. merge micro-props  4. purity scan + dojo aggro
5. props in the village  6. sim justice + chief  7. bridge + soak  8. 3D society, talk UI, ledger
tabs, court / jail / Chief's Desk, commissioning  9. screenshots, perf, docs.
