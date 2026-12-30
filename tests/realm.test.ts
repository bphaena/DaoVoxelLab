/**
 * The realm layer, headless: both towns of the generated realm walked by real bodies, the
 * hydrate / dehydrate round trip, what survives walking away, the scoped G, the realm-wide N,
 * the purse crossing the Border Stone, and a third settlement founded while the game runs.
 */
import { describe, expect, it } from 'vitest';
import { boxFree } from '../src/player/Collision';
import { NPC_HEIGHT, NPC_RADIUS } from '../src/npc/NpcBody';
import { DEHYDRATE_AT, HYDRATE_AT, Realm, type RealmOptions } from '../src/npc/realm/Realm';
import { DAY, PLAYER, TREASURY, anyNegative, plotStage, treeStage } from '../src/sim';
import { defaultWorldSpec, redstoneGorgeSpec, type WorldEvent } from '../src/sim/world';
import * as S from '../src/social';
import { BlockId } from '../src/voxel/blocks';
import { CHUNK_SIZE } from '../src/voxel/VoxelWorld';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { ALL_PREFABS, registerStamp, rotatedDims, stampBlueprint, surfaceOriginY } from '../src/voxel/prefabs';
import { MEADOWS } from '../src/voxel/Terrain';
import { generateWorld } from '../src/voxel/WorldGenerator';
import { VoxelWorld } from '../src/voxel/VoxelWorld';

const EMERALD = 0, REDSTONE = 1;
const DT = 1 / 30;

function build(opts: Partial<RealmOptions> = {}) {
  const spec = defaultWorldSpec();
  const world = new VoxelWorld(spec.size.x, spec.size.y, spec.size.z);
  const prefabs = new PrefabRegistry(world);
  const manifest = generateWorld(world, prefabs, spec);
  for (const s of manifest.settlements) s.nodes.watch();
  const realm = new Realm(world, prefabs, manifest.settlements, manifest.props, { seed: 1, expansionsPerUpdate: 4000, ...opts });
  return { world, prefabs, manifest, realm };
}

/** Run `minutes` of realm time at x8, frame by frame, as the game does. */
function run(realm: Realm, minutes: number, each?: () => void): void {
  realm.clock.speedIndex = 4;
  const target = realm.world.state.minute + minutes;
  let guard = 0;
  while (realm.world.state.minute < target && guard++ < 400000) {
    realm.update(DT);
    each?.();
  }
}

function allClear(world: VoxelWorld, realm: Realm): boolean {
  for (const t of realm.live) {
    for (const a of t.runtime.actors) {
      const p = a.body.position;
      if (!Number.isFinite(p.x + p.y + p.z)) return false;
      if (!boxFree(world, p.x, p.y, p.z, NPC_RADIUS, NPC_HEIGHT)) return false;
    }
  }
  return true;
}

/** The realm's own books and every town's: coin where it should be, no stock below zero, nobody starved. */
function expectHonest(realm: Realm, tag: string): void {
  const snap = realm.world.snapshot();
  expect(snap.audit.coinOk, `${tag}: ${snap.audit.coinLine}`).toBe(true);
  expect(snap.audit.goodsOk, `${tag}: goods`).toBe(true);
  expect(snap.balanced, tag).toBe(true);
  for (const row of snap.settlements) {
    const L = row.ledger;
    expect(L.coinTotal, `${tag}: ${row.name} coin`).toBe(L.coinExpected + L.coinNet);
    expect(L.coinBalanced && L.goodsBalanced, `${tag}: ${row.name} books`).toBe(true);
    expect(anyNegative(realm.world.settlements[row.id].sim.state), `${tag}: ${row.name} stock`).toBe(false);
  }
}

/** What G does to one settlement's ground (the headless half of `voxel.resetTown(area)`). */
function restoreSettlement(b: ReturnType<typeof build>, id: number): void {
  const { world, prefabs, manifest, realm } = b;
  const r = manifest.settlements[id].layout.bounds!;
  const x0 = Math.floor(r.x0 / CHUNK_SIZE) * CHUNK_SIZE, z0 = Math.floor(r.z0 / CHUNK_SIZE) * CHUNK_SIZE;
  const x1 = Math.min(world.sizeX, (Math.floor(r.x1 / CHUNK_SIZE) + 1) * CHUNK_SIZE) - 1, z1 = Math.min(world.sizeZ, (Math.floor(r.z1 / CHUNK_SIZE) + 1) * CHUNK_SIZE) - 1;
  world.restoreBox({ x: x0, y: 0, z: z0 }, { x: x1, y: world.sizeY - 1, z: z1 });
  manifest.props.resetIn(x0, z0, x1, z1);
  prefabs.resync();
  manifest.settlements[id].nodes.reapplyAll();
  realm.resetTown(id);
}

describe('the realm on foot', () => {
  it('both towns embodied for three days: everyone works, eats and sleeps, and nobody needs the deadline hop more than Emerald Hollow does alone', () => {
    const { world, realm } = build();
    expect(realm.towns.map((t) => t?.manifest.name)).toEqual(['Emerald Hollow', 'Redstone Gorge']);
    expect(realm.hydrate(EMERALD) && realm.hydrate(REDSTONE)).toBe(true);
    expect(realm.live.map((t) => t.runtime.actors.length)).toEqual([17, 16]);
    expect(allClear(world, realm)).toBe(true);

    const seen: Record<string, Set<string>> = {};
    let clear = true, frame = 0;
    run(realm, 3 * DAY, () => {
      if (frame++ % 30 !== 0) return;
      if (frame % 600 === 1 && !allClear(world, realm)) clear = false;
      for (const t of realm.live) {
        const V = t.runtime.sim.state.villagers;
        for (const a of t.runtime.actors) (seen[`${t.manifest.name}: ${V[a.vid].name} (${V[a.vid].role})`] ??= new Set()).add(V[a.vid].action);
      }
    });
    expect(clear).toBe(true);
    expect(Object.keys(seen).length).toBe(33);
    for (const who of Object.keys(seen)) {
      const did = seen[who];
      expect(did.has('eat'), `${who} ate (${[...did].join(' ')})`).toBe(true);
      expect(did.has('sleep'), `${who} slept (${[...did].join(' ')})`).toBe(true);
      // Something other than eating, sleeping and walking about: their trade.
      expect([...did].some((a) => a !== 'eat' && a !== 'sleep' && a !== 'idle' && a !== 'walk'), `${who} worked (${[...did].join(' ')})`).toBe(true);
    }
    for (const t of realm.live) {
      const st = t.runtime.stats, sim = t.runtime.sim.state;
      // eslint-disable-next-line no-console
      console.log(t.manifest.name, JSON.stringify({ ...st, produced: sim.audit.produced, relief: sim.stats.reliefMeals, starving: sim.stats.starvingMinutes }));
      expect(st.arrivals).toBeGreaterThan(t.id === EMERALD ? 450 : 300);
      // The bound `villageRuntime.test.ts` holds Emerald Hollow to on its own: the hop is a backstop.
      expect(st.forcedArrivals).toBeLessThanOrEqual(Math.ceil(st.arrivals * 0.05));
      expect(sim.stats.starvingMinutes).toBe(0);
      for (const good of ['grain', 'bread', 'wood', 'ore', 'iron'] as const) expect(sim.audit.produced[good], `${t.manifest.name} made ${good}`).toBeGreaterThan(0);
    }
    expectHonest(realm, 'three days on foot');
  }, 240000);

  it('the same seed walks the same three hours twice', () => {
    const a = build().realm, b = build().realm;
    for (const r of [a, b]) {
      r.hydrate(EMERALD);
      r.hydrate(REDSTONE);
      run(r, 180);
    }
    expect(a.world.hash()).toBe(b.world.hash());
    expect(a.wb.hash()).toBe(b.wb.hash());
  }, 120000);
});

describe('hydrate and dehydrate', () => {
  it('follows the distance to a settlement, one town per call, with hysteresis', () => {
    const { realm, manifest } = build();
    const e = manifest.settlements[EMERALD].layout.bounds!, r = manifest.settlements[REDSTONE].layout.bounds!;
    const z = 180;
    const step = (x: number) => (realm.stream(x, z), realm.live.map((t) => t.id).sort().join(','));
    expect(step(128)).toBe('0');
    expect(step(e.x1 + 20)).toBe('0');
    expect(step(r.x0 - HYDRATE_AT - 2)).toBe('0'); // Redstone not yet in reach
    expect(step(r.x0 - HYDRATE_AT + 1)).toBe('0,1'); // both towns have bodies on the middle of the road
    expect(step(e.x1 + DEHYDRATE_AT - 1)).toBe('0,1'); // Emerald holds on until 256
    expect(step(e.x1 + DEHYDRATE_AT + 2)).toBe('1');
    expect(step(e.x1 + HYDRATE_AT + 5)).toBe('1'); // and does not come back before 192
    expect(step(e.x1 + HYDRATE_AT - 1)).toBe('0,1');
    // A second point (the lens of a posed camera) keeps a town alive too.
    realm.stream(600, z, 128, 128);
    expect(realm.town(EMERALD)!.runtime.hydrated).toBe(true);
    expect(realm.world.settlements.map((s) => s.embodied)).toEqual([true, true]);
  }, 60000);

  it('a round trip leaves nothing behind, and a town nobody walked in is exactly the headless one', () => {
    const never = build().realm;
    never.skip(DAY);

    // Bodies that never took a step change nothing: the sim is the one a never-embodied run has.
    const blink = build().realm;
    blink.hydrate(EMERALD);
    blink.hydrate(REDSTONE);
    blink.dehydrate(REDSTONE);
    blink.dehydrate(EMERALD);
    blink.skip(DAY);
    expect(blink.world.hash()).toBe(never.world.hash());
    expect(blink.wb.hash()).toBe(never.wb.hash());

    // Walked in for half a day, left, walked in again. Bodies take the time the streets take, so
    // this run is NOT minute-for-minute the headless one (arrivals land at other minutes, and the
    // day's output differs by a few units); what must hold is every identity of the books.
    const b = build();
    const { realm, world } = b;
    realm.hydrate(EMERALD);
    realm.hydrate(REDSTONE);
    run(realm, DAY / 2);
    expect(realm.world.hash()).not.toBe('');
    for (const id of [EMERALD, REDSTONE]) {
      const rt = realm.town(id)!.runtime;
      expect(realm.dehydrate(id)).toBe(true);
      expect(rt.hydrated).toBe(false);
      expect(rt.actors.length).toBe(0);
      expect(realm.world.settlements[id].embodied).toBe(false);
      expect(realm.world.settlements[id].sim.state.villagers.some((v) => v.embodied)).toBe(false);
    }
    expect(realm.live.length).toBe(0);
    expect(realm.paths.pending).toBe(0);
    run(realm, DAY / 2); // nobody embodied: the frame loop still carries the realm
    expectHonest(realm, 'away');
    realm.hydrate(EMERALD);
    realm.hydrate(REDSTONE);
    expect(realm.live.map((t) => t.runtime.actors.length)).toEqual([17, 16]);
    expect(allClear(world, realm)).toBe(true);
    run(realm, DAY);
    expect(allClear(world, realm)).toBe(true);
    expectHonest(realm, 'back again');
    for (const t of realm.live) {
      const sim = t.runtime.sim.state;
      expect(sim.stats.starvingMinutes).toBe(0);
      expect(t.runtime.stats.forcedArrivals).toBeLessThanOrEqual(Math.ceil(t.runtime.stats.arrivals * 0.05));
    }
    expect(realm.world.state.minute).toBe(never.world.state.minute + DAY);
  }, 240000);
});

describe('what survives walking away (plan 5.5)', () => {
  it('a crater, a hammer repair, a shattered prop, a commissioned building and the worked nodes are all there on the way back', () => {
    const b = build();
    const { world, prefabs, manifest, realm } = b;
    const town = manifest.settlements[EMERALD], rt = realm.town(EMERALD)!.runtime, sim = rt.sim;
    realm.hydrate(EMERALD);
    run(realm, 150); // 08:00: the day shift is at work

    // 1. A rocket crater in the bakery (a build job for the town) and one in the open road (nobody's job).
    const bakery = prefabs.prefabs.find((p) => p.name === town.places.bakery.prefab)!;
    world.carveSphere(bakery.max.x - 1, 12, (bakery.min.z + bakery.max.z) / 2, 4);
    const bakeryLost = bakery.missingVoxels;
    expect(bakeryLost).toBeGreaterThan(40);
    const road = manifest.road.centre[Math.floor(manifest.road.centre.length / 2)];
    expect(realm.townAt(road.x, road.z)).toBeNull();
    world.carveSphere(road.x + 0.5, road.y, road.z + 0.5, 3);
    expect(world.getBlock(road.x, road.y - 1, road.z)).toBe(BlockId.Air);

    // 2. A wall blown out of the barn and hammered whole again by the player.
    const barn = prefabs.prefabs.find((p) => p.name === town.places.barn.prefab)!;
    world.carveSphere(barn.min.x + 1, 12, (barn.min.z + barn.max.z) / 2, 3);
    expect(barn.missingVoxels).toBeGreaterThan(10);
    expect(prefabs.repairPrefab(barn.id, Infinity).length).toBeGreaterThan(10);
    expect(barn.missingVoxels).toBe(0);

    // 3. Furniture in pieces that no building owns: only a hammer or G brings it back.
    const loose = manifest.props.props.find((p) => p.prefabId < 0 && !p.shattered && rt.manifest.layout.bounds!.x1 >= p.x && p.cells.length > 0)!;
    expect(loose).toBeTruthy();
    expect(manifest.props.shatter(loose.id)).toBe(true);

    // 4. The Chief (the player, here) orders a building on the North Meadow.
    sim.abdicate(PLAYER);
    const bp = ALL_PREFABS.filter((p) => p.placement !== 'underground' && p.category === 'home').sort((p, q) => p.dims.x * p.dims.z - q.dims.x * q.dims.z)[0];
    const meadow = MEADOWS[0], at = { x: meadow.x0 + 12, z: meadow.z0 + 8 };
    const stamp = stampBlueprint(world, bp, { x: at.x, y: surfaceOriginY(world, bp, at.x, at.z, 0), z: at.z }, 0);
    const lot = registerStamp(prefabs, world, stamp, bp.name);
    const layer = world.sizeX * world.sizeZ;
    for (const i of stamp.voxels.keys()) {
      const vy = Math.floor(i / layer), rem = i - vy * layer, vz = Math.floor(rem / world.sizeX);
      world.setBlock(rem - vz * world.sizeX, vy, vz, BlockId.Air);
    }
    const staked = lot.missingVoxels;
    expect(staked).toBe(stamp.voxels.size);
    const dims = rotatedDims(bp.dims, 0);
    expect(sim.chiefCommission({ prefabId: lot.id, name: bp.name, x: at.x + dims.x / 2, z: at.z + dims.z / 2, voxels: staked }).ok).toBe(true);
    rt.pump();

    run(realm, 20); // the town has seen the damage: jobs are open, builders are on their way
    expect(sim.state.jobs.some((j) => j.prefabId === bakery.id)).toBe(true);
    expect(sim.state.jobs.some((j) => j.prefabId === lot.id && j.mode === 'construct')).toBe(true);

    // ---- walk away
    realm.dehydrate(EMERALD);
    const away = { bakery: bakery.missingVoxels, lot: lot.missingVoxels };
    realm.skip(3 * DAY);
    // Nothing is applied to the voxels while nobody is there: the data tier keeps what it had.
    expect(bakery.missingVoxels).toBe(away.bakery);
    expect(lot.missingVoxels).toBe(away.lot);
    expect(world.getBlock(road.x, road.y - 1, road.z)).toBe(BlockId.Air);
    expect(barn.missingVoxels).toBe(0);
    expect(manifest.props.props[loose.id].shattered).toBe(true);
    // The builders went on headlessly.
    const bakeryJob = sim.state.jobs.find((j) => j.prefabId === bakery.id), lotJob = sim.state.jobs.find((j) => j.prefabId === lot.id);
    expect(bakeryJob).toBeUndefined();
    expect(sim.snapshot().office.commissions.find((c) => c.name === bp.name)!.state).toBe('done');

    // ---- and come back
    realm.hydrate(EMERALD);
    expect(bakery.missingVoxels).toBe(0); // closed while away: finished
    expect(lot.missingVoxels).toBe(lotJob ? lotJob.missing : 0); // the registry is at the job's state
    for (const i of stamp.voxels.keys()) {
      const vy = Math.floor(i / layer), rem = i - vy * layer, vz = Math.floor(rem / world.sizeX);
      expect(world.getBlock(rem - vz * world.sizeX, vy, vz)).not.toBe(BlockId.Air);
    }
    expect(barn.missingVoxels).toBe(0);
    expect(world.getBlock(road.x, road.y - 1, road.z)).toBe(BlockId.Air); // nobody's job: the crater is still there
    expect(manifest.props.props[loose.id].shattered).toBe(true);
    // 5. Felled trees, mined ore, crops: the voxels show what the sim holds.
    const st = sim.state, cfg = sim.config;
    for (const p of st.plots) expect(town.nodes.plotStage(p.id), `plot ${p.id}`).toBe(plotStage(p, cfg));
    const form = ['stump', 'sapling', 'young'];
    for (const t of st.trees) expect(form[town.nodes.treeStage(t.id)] ?? treeStage(t, cfg).form, `tree ${t.id}`).toBe(treeStage(t, cfg).form);
    expect(st.trees.some((t) => t.state !== 'mature')).toBe(true);
    run(realm, 60);
    expect(sim.state.jobs.some((j) => j.prefabId === bakery.id || j.prefabId === lot.id)).toBe(false);
    expectHonest(realm, 'persistence');
  }, 240000);

  it('a job still open on the way back is repaired down to what the builders have left', () => {
    const { world, prefabs, manifest, realm } = build();
    const town = manifest.settlements[REDSTONE], rt = realm.town(REDSTONE)!.runtime, sim = rt.sim;
    realm.hydrate(REDSTONE);
    run(realm, 150);
    const hall = prefabs.prefabs.find((p) => p.name === town.places.hall.prefab)!;
    world.carveSphere((hall.min.x + hall.max.x) / 2, hall.max.y - 3, (hall.min.z + hall.max.z) / 2, 7);
    const lost = hall.missingVoxels;
    expect(lost).toBeGreaterThan(200);
    run(realm, 15);
    expect(sim.state.jobs.some((j) => j.prefabId === hall.id)).toBe(true);
    realm.dehydrate(REDSTONE);
    const left = hall.missingVoxels;
    // A short absence: the headless builders have started, and are not done.
    let guard = 0;
    while (guard++ < 600) {
      realm.skip(10);
      const job = sim.state.jobs.find((j) => j.prefabId === hall.id);
      if (!job || job.missing < left - 20) break;
    }
    const job = sim.state.jobs.find((j) => j.prefabId === hall.id);
    expect(hall.missingVoxels).toBe(left);
    realm.hydrate(REDSTONE);
    if (job) {
      expect(job.missing).toBeLessThan(left);
      expect(hall.missingVoxels).toBe(job.missing);
    } else expect(hall.missingVoxels).toBe(0);
    let minutes = 0;
    while (hall.missingVoxels > 0 && minutes < 1440) {
      run(realm, 30);
      minutes += 30;
    }
    expect(hall.missingVoxels).toBe(0);
    expect(sim.state.jobs.some((j) => j.prefabId === hall.id)).toBe(false);
  }, 240000);
});

describe('G, Shift+G and N', () => {
  it('G in one town restores that town and leaves the other town\'s craters, jobs and sim alone', () => {
    const b = build();
    const { world, prefabs, manifest, realm } = b;
    realm.hydrate(EMERALD);
    realm.hydrate(REDSTONE);
    run(realm, 150);
    const bakery = prefabs.prefabs.find((p) => p.name === manifest.settlements[EMERALD].places.bakery.prefab)!;
    const forge = prefabs.prefabs.find((p) => p.name === manifest.settlements[REDSTONE].places.forge.prefab)!;
    world.carveSphere(bakery.max.x - 1, 12, (bakery.min.z + bakery.max.z) / 2, 4);
    world.carveSphere(forge.max.x - 1, 12, (forge.min.z + forge.max.z) / 2, 4);
    run(realm, 8);
    const emerald = realm.world.settlements[EMERALD].sim, redstone = realm.world.settlements[REDSTONE].sim;
    expect(emerald.state.jobs.some((j) => j.prefabId === bakery.id)).toBe(true);
    expect(redstone.state.jobs.some((j) => j.prefabId === forge.id)).toBe(true);
    const lostE = bakery.missingVoxels, hashE = emerald.hash(), coinR = redstone.snapshot().coinTotal, minute = realm.world.state.minute;

    restoreSettlement(b, REDSTONE);
    expect(forge.missingVoxels).toBe(0);
    expect(redstone.state.jobs.length).toBe(0);
    expect(redstone.snapshot().coinTotal).toBe(coinR); // the economy keeps what it had
    expect(redstone.state.minute).toBe(minute);
    // Emerald Hollow heard nothing.
    expect(bakery.missingVoxels).toBe(lostE);
    expect(emerald.hash()).toBe(hashE);
    expect(emerald.state.jobs.some((j) => j.prefabId === bakery.id)).toBe(true);
    expect(allClear(world, realm)).toBe(true);
    run(realm, 30);
    expect(allClear(world, realm)).toBe(true);
    expectHonest(realm, 'after G');
  }, 240000);

  it('N skips the whole realm: a live raid goes to the dice, both towns and the carts move on, bodies land where the sim has them', () => {
    const { world, realm } = build();
    realm.hydrate(EMERALD);
    realm.hydrate(REDSTONE);
    run(realm, 200);
    const rt = realm.town(EMERALD)!.runtime, sim = rt.sim;
    const log: string[] = [];
    rt.raidHost = { start: () => (log.push('start'), true), end: (e) => void log.push(e.repelled ? 'repelled' : 'robbed'), abandon: () => (log.push('abandon'), 3) };
    expect(sim.triggerRaid()).toBe(true);
    rt.pump();
    expect(sim.state.cave.raid?.live).toBe(true);

    const trips = realm.world.snapshot().caravans.reduce((n, c) => n + c.trips, 0);
    const events: string[] = [];
    realm.onWorldEvents = (list: WorldEvent[], headless) => void list.forEach((e) => events.push(`${e.type}${headless ? '' : ' (live)'}`));
    realm.skipTo(19 * 60 + 15);
    expect(log).toContain('abandon');
    expect(sim.state.cave.raid).toBeNull();
    const now = realm.world.state.minute;
    expect(now % DAY).toBe(19 * 60 + 15);
    expect(realm.world.settlements.map((s) => s.sim.state.minute)).toEqual([now, now]);
    expect(events.some((e) => e.startsWith('caravan')), events.join(' ')).toBe(true);
    expect(events.every((e) => !e.endsWith('(live)'))).toBe(true);
    expect(allClear(world, realm)).toBe(true);
    // A second skip runs the night: the carts come home.
    realm.skipTo(6 * 60);
    realm.skipTo(19 * 60 + 15);
    expect(realm.world.snapshot().caravans.reduce((n, c) => n + c.trips, 0)).toBeGreaterThan(trips);
    expect(allClear(world, realm)).toBe(true);
    run(realm, 30);
    expect(allClear(world, realm)).toBe(true);
    expectHonest(realm, 'after N');
  }, 240000);

  it('Shift+G makes a new realm in the same streets', () => {
    const { world, realm } = build();
    realm.hydrate(EMERALD);
    realm.hydrate(REDSTONE);
    run(realm, 120);
    const before = realm.world.hash(), names = realm.world.settlements[EMERALD].sim.state.villagers.map((v) => v.name);
    const dropped: number[] = [];
    realm.onDehydrate = (t) => void dropped.push(t.id);
    realm.reroll();
    expect(dropped.sort()).toEqual([EMERALD, REDSTONE]);
    expect(realm.live.length).toBe(0);
    expect(realm.seed).toBe(2);
    expect(realm.world.hash()).not.toBe(before);
    expect(realm.world.state.minute).toBeLessThan(DAY);
    expect(realm.town(EMERALD)!.runtime.sim).toBe(realm.world.settlements[EMERALD].sim);
    expect(realm.wb.has(EMERALD) && realm.wb.has(REDSTONE)).toBe(true);
    realm.stream(128, 128);
    expect(realm.live.map((t) => t.id)).toEqual([EMERALD]);
    realm.hydrate(REDSTONE);
    expect(realm.world.settlements[EMERALD].sim.state.villagers.map((v) => v.name)).toEqual(names); // the cast is the town's
    run(realm, 120);
    expect(allClear(world, realm)).toBe(true);
    expectHonest(realm, 'new realm');
  }, 240000);
});

describe('jurisdiction', () => {
  it('crossing the Border Stone moves the purse and switches which town is "here"', () => {
    const { realm, manifest } = build();
    const emerald = realm.world.settlements[EMERALD].sim, redstone = realm.world.settlements[REDSTONE].sim;
    realm.setPlayer(128, 128);
    expect(realm.here).toBe(EMERALD);
    expect(emerald.transfer(TREASURY, PLAYER, 25, 'a gift for the test')).toBe(25);
    emerald.playerLoot({ ore: 3 });
    const events: WorldEvent[] = [];
    realm.onWorldEvents = (list) => void events.push(...list);
    const w0 = realm.world.snapshot().audit.w0;

    const plaza = manifest.settlements[REDSTONE].places.plaza.arrive;
    realm.setPlayer(plaza.x, plaza.z);
    expect(realm.here).toBe(REDSTONE);
    expect(realm.hereSim).toBe(redstone);
    expect(realm.wb.playerTown).toBe(REDSTONE);
    expect(realm.wb.here.town).toBe('Redstone Gorge');
    expect(events.filter((e) => e.type === 'playerJurisdiction')).toMatchObject([{ from: EMERALD, to: REDSTONE }]);
    expect(emerald.state.player.coin).toBe(0);
    expect(redstone.state.player.coin).toBe(25);
    expect(redstone.state.player.loot.ore).toBe(3);
    expect(realm.world.snapshot().audit.w0).toBe(w0);
    expectHonest(realm, 'in Redstone Gorge');

    // The border is a line on the road, with hysteresis: a step back does not flip it.
    const border = manifest.road.waypoints.find((w) => w.name === 'Border Stone')!.cell;
    realm.setPlayer(border.x + 2, border.z);
    expect(realm.here).toBe(REDSTONE);
    realm.setPlayer(border.x - 12, border.z);
    expect(realm.here).toBe(EMERALD);
    expect(emerald.state.player.coin).toBe(25);
    expect(redstone.state.player.coin).toBe(0);
    expectHonest(realm, 'home again');
  }, 60000);
});

describe('a third settlement', () => {
  it('founded while the game runs, with no streets: it lives in the sim and the realm layer carries on', () => {
    const { realm } = build();
    realm.hydrate(EMERALD);
    run(realm, 120);
    const spec = { ...redstoneGorgeSpec(), name: 'Third Ford' };
    const adopted: number[] = [];
    realm.onAdopt = (t) => void adopted.push(t.id);
    const founded: string[] = [];
    realm.onWorldEvents = (list) => void list.forEach((e) => e.type === 'settlementFounded' && founded.push(e.name));
    realm.world.foundSettlement(spec);
    run(realm, DAY);
    expect(founded).toEqual(['Third Ford']);
    expect(realm.world.settlements.length).toBe(3);
    expect(realm.towns.length).toBe(3);
    expect(realm.towns[2]).toBeNull(); // no manifest: nothing to walk on
    expect(adopted).toEqual([]);
    expect(realm.hydrate(2)).toBe(false);
    expect(realm.world.settlements[2].sim.state.minute).toBe(realm.world.state.minute);
    realm.skip(DAY);
    realm.reroll();
    expect(realm.towns.length).toBe(2);
    expectHonest(realm, 'three towns, one without streets');
  }, 120000);

  it('given a manifest and a society it is embodied like any other, by id', () => {
    const { world, realm, manifest } = build({
      // Streets for whoever is founded next: a stand-in copy of the Gorge's (its own town stays unembodied here).
      manifestOf: (s) => (s.id === 2 ? { ...manifest.settlements[REDSTONE], id: 2, name: s.sim.name } : null),
      society: (town) => S.societyOf(town) ?? { ...S.REDSTONE_GORGE_SOCIETY, town },
    });
    realm.hydrate(EMERALD);
    const adopted: string[] = [];
    realm.onAdopt = (t) => void adopted.push(`${t.id}:${t.manifest.name}`);
    realm.world.foundSettlement({ ...redstoneGorgeSpec(), name: 'Third Ford' });
    run(realm, 30);
    expect(adopted).toEqual(['2:Third Ford']);
    expect(realm.wb.has(2)).toBe(true);
    expect(realm.hydrate(2)).toBe(true);
    expect(realm.live.map((t) => t.id)).toEqual([EMERALD, 2]);
    const third = realm.town(2)!.runtime;
    expect(third.actors.length).toBe(realm.world.settlements[2].sim.state.villagers.length);
    run(realm, DAY);
    expect(allClear(world, realm)).toBe(true);
    expect(third.stats.arrivals).toBeGreaterThan(80);
    expect(third.stats.forcedArrivals).toBeLessThanOrEqual(Math.ceil(third.stats.arrivals * 0.05));
    expect(realm.dehydrate(2)).toBe(true);
    realm.skip(DAY);
    expectHonest(realm, 'three towns on foot');
  }, 240000);
});
