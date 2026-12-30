/**
 * The embodied village, headless: the real sim driving real NpcBodies over the real region.
 * This is the integration proof behind "IT'S ALIVE": people walk to work, the books balance,
 * a rocket crater becomes a build job and the builders close it block by block.
 */
import { describe, expect, it } from 'vitest';
import { boxFree } from '../src/player/Collision';
import { NPC_HEIGHT, NPC_RADIUS } from '../src/npc/NpcBody';
import { VillageRuntime } from '../src/npc/VillageRuntime';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { generateRegion } from '../src/voxel/RegionGenerator';
import { VoxelWorld } from '../src/voxel/VoxelWorld';
import { coinTotal, goodsBalanced, anyNegative } from '../src/sim';

function build(seed = 1) {
  const world = new VoxelWorld(256, 64, 256);
  const prefabs = new PrefabRegistry(world);
  const manifest = generateRegion(world, prefabs);
  manifest.nodes.watch();
  const rt = new VillageRuntime(world, prefabs, manifest, { seed, expansionsPerUpdate: 4000 });
  return { world, prefabs, manifest, rt };
}

const DT = 1 / 30;

/** Run `simMinutes` of village time at x8 (bodies are sub-stepped inside the runtime). */
function run(rt: VillageRuntime, simMinutes: number, each?: () => void): void {
  rt.speedIndex = 4;
  const target = rt.sim.state.minute + simMinutes;
  let guard = 0;
  while (rt.sim.state.minute < target && guard++ < 200000) {
    rt.update(DT);
    each?.();
  }
}

function allClear(world: VoxelWorld, rt: VillageRuntime): boolean {
  for (const a of rt.actors) {
    const p = a.body.position;
    if (!Number.isFinite(p.x + p.y + p.z)) return false;
    if (!boxFree(world, p.x, p.y, p.z, NPC_RADIUS, NPC_HEIGHT)) return false;
  }
  return true;
}

describe('embodied village', () => {
  it('everyone starts on their feet, outside every solid', () => {
    const { world, rt } = build();
    expect(rt.actors.length).toBe(17);
    expect(allClear(world, rt)).toBe(true);
  });

  it('a full day on foot: people reach their work, books balance, almost nobody needs a hop', () => {
    const { world, rt } = build();
    const S = rt.sim.state;
    let clear = true;
    let frame = 0;
    run(rt, 1440, () => {
      if (frame++ % 20 === 0 && !allClear(world, rt)) clear = false;
    });
    const produced = S.audit.produced;
    // eslint-disable-next-line no-console
    console.log('day on foot', JSON.stringify({ ...rt.stats, produced, relief: S.stats.reliefMeals, forcedSim: S.stats.forcedArrivals }));
    expect(clear).toBe(true);
    expect(coinTotal(S)).toBe(rt.sim.coinExpected);
    expect(goodsBalanced(S)).toBe(true);
    expect(anyNegative(S)).toBe(false);
    expect(rt.stats.arrivals).toBeGreaterThan(150);
    // The deadline hop is a backstop, not the way people get around.
    expect(rt.stats.forcedArrivals).toBeLessThanOrEqual(Math.ceil(rt.stats.arrivals * 0.05));
    expect(produced.grain).toBeGreaterThan(0);
    expect(produced.bread).toBeGreaterThan(0);
    expect(produced.wood).toBeGreaterThan(0);
    expect(produced.ore).toBeGreaterThan(0);
    expect(S.stats.reliefMeals).toBe(0);
  }, 120000);

  it('a rocket crater in the bakery becomes a job and the builders hammer it shut', () => {
    const { world, prefabs, manifest, rt } = build();
    run(rt, 150); // 08:00 — the day shift is at work
    const bakery = prefabs.prefabs.find((p) => p.name === manifest.places.bakery.prefab)!;
    expect(bakery).toBeTruthy();
    world.carveSphere(bakery.max.x - 1, 12, (bakery.min.z + bakery.max.z) / 2, 4);
    const lost = bakery.missingVoxels;
    expect(lost).toBeGreaterThan(40);
    run(rt, 10);
    expect(rt.sim.state.jobs.some((j) => j.prefabId === bakery.id)).toBe(true);
    let minutes = 0;
    while (bakery.missingVoxels > 0 && minutes < 360) {
      run(rt, 10);
      minutes += 10;
    }
    // eslint-disable-next-line no-console
    console.log('bakery repair', JSON.stringify({ lost, minutes, ...rt.stats }));
    expect(bakery.missingVoxels).toBe(0);
    expect(rt.stats.voxelsPlaced).toBeGreaterThanOrEqual(lost);
    expect(rt.stats.forcedRepairs).toBe(0);
    expect(rt.sim.state.jobs.some((j) => j.prefabId === bakery.id)).toBe(false);
    expect(allClear(world, rt)).toBe(true);
  }, 120000);

  it('harvest, felling and mining change real voxels; a blasted plot goes fallow', () => {
    const { world, manifest, rt } = build();
    const S = rt.sim.state;
    const ripe = S.plots.findIndex((p) => p.state === 'ripe');
    expect(ripe).toBeGreaterThanOrEqual(0);
    expect(manifest.nodes.plotStage(ripe)).toBe(3);
    const c = manifest.nodes.plotCell(ripe, 20);
    world.carveSphere(c.x + 0.5, c.y + 0.5, c.z + 0.5, 5);
    run(rt, 4);
    expect(S.plots[ripe].state).toBe('fallow');
    run(rt, 600);
    expect(S.trees.some((t) => t.state === 'stump' || t.state === 'sapling')).toBe(true);
    const stump = S.trees.find((t) => t.state === 'stump' || t.state === 'sapling')!;
    expect(manifest.nodes.treeStage(stump.id)).toBeLessThan(3);
  }, 120000);

  it('G keeps the economy and drops the damage; skip-to-dusk lands everyone somewhere sane', () => {
    const { world, prefabs, rt } = build();
    const snap = world.snapshot();
    run(rt, 60);
    world.carveSphere(128, 10, 144, 5);
    run(rt, 6);
    expect(rt.sim.state.jobs.length).toBeGreaterThan(0);
    const coinBefore = coinTotal(rt.sim.state), minuteBefore = rt.sim.state.minute;
    world.restore(snap, { diff: true });
    prefabs.resync();
    rt.manifest.nodes.reapplyAll();
    rt.onWorldReset();
    expect(rt.sim.state.jobs.length).toBe(0);
    expect(rt.sim.state.minute).toBe(minuteBefore);
    expect(coinTotal(rt.sim.state)).toBe(coinBefore);
    rt.skipTo(19 * 60);
    expect(rt.sim.state.minute % 1440).toBe(19 * 60);
    expect(allClear(world, rt)).toBe(true);
    run(rt, 30);
    expect(allClear(world, rt)).toBe(true);
    expect(coinTotal(rt.sim.state)).toBe(rt.sim.coinExpected);
  }, 120000);
});

describe('embodied village under attack', () => {
  it('a struck villager is knocked back, hurt, and the witness makes the player WANTED', () => {
    const { rt } = build();
    run(rt, 240); // 09:30
    const S = rt.sim.state;
    const baker = S.villagers.find((v) => v.role === 'baker')!;
    const a = rt.actors[baker.id];
    const hp = baker.hp;
    rt.hitVillager(baker.id, 20, 'player', { x: 4, y: 3, z: 0 });
    expect(baker.hp).toBe(hp - 20);
    expect(Math.hypot(a.body.velocity.x, a.body.velocity.y, a.body.velocity.z)).toBeGreaterThan(2);
    expect(S.crime.level).toBe('hostile');
    expect(S.crime.incidents).toBe(1);
    // A monster's blow is nobody's crime.
    const heat = S.crime.heat;
    rt.hitVillager(baker.id, 5, 'monster');
    expect(baker.hp).toBe(hp - 25);
    expect(S.crime.heat).toBe(heat);
    expect(S.crime.incidents).toBe(1);
  }, 60000);

  it('a live raid is handed to the 3D host, a guard can be taken over, and the result goes back', () => {
    const { rt } = build();
    run(rt, 240);
    const S = rt.sim.state;
    const log: string[] = [];
    rt.raidHost = {
      start: (e) => (log.push(`start ${e.goblins + e.slimes}`), true),
      end: (e) => void log.push(`end ${e.repelled ? 'repelled' : 'robbed'}`),
      abandon: () => 0,
    };
    expect(rt.sim.triggerRaid()).toBe(true);
    rt.pump();
    const raid = S.cave.raid!;
    expect(raid.live).toBe(true);
    expect(log.length).toBe(1);
    // The brain takes a guard's body; the sim keeps its plan and catches up afterwards.
    const guard = S.villagers.find((v) => v.role === 'guard' && v.planKind === 'defend')!;
    expect(guard, 'a guard is called out to the raid').toBeTruthy();
    const body = rt.actors[guard.id];
    rt.setOverride(body, true);
    run(rt, 20);
    expect(body.override).toBe(true);
    expect(S.cave.raid?.id, 'a live raid is not resolved by dice').toBe(raid.id);
    for (let i = 0; i < raid.goblins + raid.slimes; i++) rt.sim.monsterSlain({ kind: i < raid.goblins ? 'goblin' : 'slime', raid: true, byPlayer: false });
    rt.sim.report({ type: 'raidOver', id: raid.id });
    rt.pump();
    expect(S.cave.raid).toBeNull();
    expect(log[1]).toBe('end repelled');
    rt.setOverride(body, false);
    run(rt, 120);
    expect(coinTotal(S)).toBe(rt.sim.coinExpected);
    expect(goodsBalanced(S)).toBe(true);
    expect(allClear(rt.world, rt)).toBe(true);
  }, 120000);
});
