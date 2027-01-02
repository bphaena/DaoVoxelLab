# DaoVoxelLab

Destructible voxel Xianxia sandbox: TypeScript, Vite, three.js, Vitest. Roadmap and standing
rules: `docs/ROADMAP.md`. Current step plan: `docs/M2_DOJO_TECHNIQUES_PLAN.md`.

## Commands
- `npx vitest run` — every suite must be green before a commit.
- `npm run build` — `tsc --noEmit` + Vite build; must be clean.
- Playwright is global (`require('playwright')`); shot scripts live in `scripts/` and need `npm run dev`.

## Invariants
- **Headless purity.** `src/sim/`, `src/social/`, `src/bridge/` import no three.js, DOM, clock or
  `Math.random`; seeded RNG only. `tests/simPurity.test.ts` enforces it. `src/sim` and `src/social`
  import only themselves; glue goes in `src/bridge/`.
- **Closed-loop coin and goods.** Coin is conserved across towns, caravans, escrow, stashes and
  the player; goods come only from recipes that consumed inputs. The Ledger must read
  `books balance ✓`.
- **Nothing halts the economy.** Every leg, job, raid, ambush and contract has a deadline with a
  headless resolution; the 6-second unstuck watchdog and role fallbacks stay.
- **Destructible and repairable.** Everything built registers with `PrefabRegistry` and can be
  hammered back.
- **Destruction is power against hardness.** Every source of block damage has a `BLOCK_POWER`
  entry in `src/combat/combatMath.ts`; every block has a `BLOCK_HARDNESS` tier in
  `src/voxel/hardness.ts`. Blocks lose durability, crack in three stages and break at zero.
  Melee chips Light blocks and barely marks Medium ones; it never touches earth, Heavy or
  Warded blocks. Only launchers and the Stone Guardian breach Medium and above.
- **Scale.** 1 voxel = 1 unit; a cultivator is 1.8 tall; micro-props use 0.25 cells; entity
  sculpts use 1/16 cells.
- **Glow budget.** Lantern/glow voxels stay within the worldgen test's bounds; halos are capped.
- **No undocumented mechanics.** UI text, dialogue and docs name only mechanics that exist in
  code and the README (no invented stats such as "Poise" where none is implemented).
- **Venue-aware prose.** A spoken or logged line must fit where it is said (inn, street, court,
  road) and which town it is in.

## Branches
- Work on your own feature branch. Push to `main` only when the owner says so; every push to
  `main` deploys Pages.
- Never merge or rebase another feature branch (`mahjong-inn`, `wilderness-setpieces`, …) unless asked.
