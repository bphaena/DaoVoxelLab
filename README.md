# DaoVoxelLab — 3D Voxel Kinetic Playground

A standalone, fun-first **destructible voxel Xianxia town** built with **TypeScript + Vite + Three.js**.
No quests, no dialogue, no economy, no inventory — it exists to prove one thing:

> Can a stylish, fully destructible voxel town feel genuinely **electric** to move around in,
> blow up, repair with a hammer, and sling skills in?

Runs in any desktop browser with WebGL2. No engine install.

## Screenshots

| | |
| --- | --- |
| ![Golden-hour town overview](docs/screenshots/1-golden-hour-overview.jpg) | ![Night, lantern-lit](docs/screenshots/2-night-lantern-overview.jpg) |
| ![Flying Sword over the rooftops](docs/screenshots/3-flying-sword-rooftops.jpg) | ![Grapple tether and rocket crater](docs/screenshots/4-grapple-and-rocket-crater.jpg) |
| ![Repair Hammer ghost voxels](docs/screenshots/5-hammer-repair-ghost-voxels.jpg) | ![Fire Master, Qi Shield and Feel Tuner](docs/screenshots/6-fire-master-shield-tuner.jpg) |

## Quick start

```bash
npm install
npm run dev
```

Then open the URL Vite prints (default **http://localhost:5173**) and click the page to capture the mouse.

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the Vite dev server with hot reload |
| `npm test` | Run the Vitest unit suite (voxel engine, prefabs, movement, combat math) |
| `npm run build` | Type-check (`tsc --noEmit`) and build a production bundle into `dist/` |
| `npm run preview` | Serve the production build locally |

Requires Node 20+.

## Controls

| Input | Action |
| --- | --- |
| `W A S D` | Run |
| `Space` | Jump · double jump · **wall-run** (near a wall while moving) · wall-kick · jump-cancel a grapple |
| `Shift` | Directional **dash** (costs 1 stamina pip) — jump right after for a **dash-jump** · Qi-boost while flying |
| `E` | **Qi grappling hook** (quick-cast) |
| `F` | **Flying sword** on/off (quick-cast) — `W` flies where you look, `Space` / `Ctrl` rise / sink |
| `1`–`5` / scroll | Hotbar |
| `LMB` | Use the active slot |
| `RMB` | **Qi Shield** — tap it right as a projectile lands for a **GOLD parry** that reflects it |
| `R` | Quick-swing the repair hammer |
| `N` | Toggle day / night |
| `G` | Reset the whole town |
| `Tab` | Open the live **Feel Tuner** drawer |

### Hotbar

1. **Sword** — `LMB` three-hit slash combo, `RMB` Qi Shield
2. **Qi Grappling Hook** — latch any voxel surface, reel + swing, jump-cancel for huge air
3. **Flying Sword** — sword-surf flight with banking and a boost trail
4. **Qi Rocket** — carves a real 3D crater, launches debris, and rocket-jumps you if fired at your feet
5. **Repair Hammer** — damaged buildings show translucent **ghost voxels**; swing to snap them back in chunks

### Training masters (in the Dojo courtyard)

- **Orb Target** — passive, bobs and orbits; shows floating damage numbers.
- **T-Posing Fire Master** — telegraphs, then slings fireballs *at* you. Practise the gold parry and dashing around cover.
- **T-Posing Sky Master** — lobs high-arc orb barrages *near / above* you. Practise flying, grappling and air dodges.

## Live Feel Tuner

Press `Tab` to release the mouse and open the drawer. Every slider writes straight into the running game:
gravity, run speed, dash impulse, dash-jump boost, stamina regen, wall-run duration, grapple pull speed,
flying sword speed and turn rate, rocket blast radius, rocket-jump force and more.
**Copy Tuned Numbers** puts the full tuning object on your clipboard as JSON — paste it into
`DEFAULT_TUNING` in `src/tuning.ts` to make it permanent.

## Project layout

```
src/
  main.ts            entry point, GameContext wiring, main loop, window.__dao debug handle
  types.ts           shared interfaces every module codes against
  tuning.ts          live-tunable numbers + slider metadata
  core/              Input (keyboard / mouse / pointer lock), procedural WebAudio SFX, event bus
  voxel/             VoxelWorld data store, greedy mesher with ambient occlusion, town generator,
                     prefab blueprints + hammer repair, ghost voxels, lighting / sky / fog / lanterns,
                     debris + particles
  player/            movement physics (dash, dash-jump, wall-run, grapple, flying sword), voxel AABB
                     collision with step-up, third-person camera, avatar
  combat/            hotbar, slash, Qi shield + parry, rocket, hammer, projectiles, training masters
  ui/                HUD (crosshair, stamina pips, HP / Qi, hotbar, damage numbers) and the Feel Tuner
tests/               Vitest suites
```

The world is 128 × 64 × 128 voxels in 16³ chunks; one voxel is one world unit.
Every building, wall, tree and street tile registers its original voxel map as a **prefab blueprint**,
which is what makes ghost-voxel repair and one-key town reset possible.

### Debug handle

`window.__dao` exposes `{ ctx, THREE, paused, advance(seconds), render() }` in the browser console.
Append `?shot=1` to the URL to hide the click-to-play overlay (used for automated screenshots).

The six screenshots above are regenerated with headless Chromium (Playwright must be available to Node):

```bash
npm run dev                    # in one terminal
node scripts/screenshots.cjs   # in another; writes docs/screenshots/*.jpg
```
