/**
 * Venue custodians (M2 A3): a whole prop knocked off its spot is untidy, not broken. The keeper
 * of the place rights it in shift time for nothing; past the tidy deadline, or where nobody
 * keeps the place, it is repair work for the builders as it always was. Embodied and headless
 * end in the same state.
 */
import { describe, expect, it } from 'vitest';
import { VillageRuntime } from '../src/npc/VillageRuntime';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { generateRegion } from '../src/voxel/RegionGenerator';
import { VoxelWorld } from '../src/voxel/VoxelWorld';
import { BlockId } from '../src/voxel/blocks';
import type { FieldProp } from '../src/voxel/props/field';
import { rngFork, rngNext } from '../src/sim/rng';
import { anyNegative, coinTotal, createVillageSim, goodsBalanced, keeperOf, staffed, untidyAt, DAY, type PlaceId } from '../src/sim';

const DT = 1 / 30;
const INN = 'Drunken Crane Inn';

function build(seed = 1, dormant = false) {
  const world = new VoxelWorld(256, 64, 256);
  const prefabs = new PrefabRegistry(world);
  const manifest = generateRegion(world, prefabs);
  manifest.nodes.watch();
  const rt = new VillageRuntime(world, prefabs, manifest, { seed, expansionsPerUpdate: 4000, dormant });
  const field = manifest.props;
  const prefabOf = (name: string): number => prefabs.prefabs.find((p) => p.name === name)!.id;
  const loose = (owner: string, propId: string): FieldProp[] => field.props.filter((p) => p.prefabId === prefabOf(owner) && p.propId === propId);
  /** Knock a prop off its spot: it lies whole, `dx` / `dz` from home. */
  const kick = (p: FieldProp, dx = 1.5, dz = 0.5): void => {
    expect(field.lift(p.id)).toBe(true);
    p.away!.pos.x += dx;
    p.away!.pos.z += dz;
  };
  return { world, prefabs, manifest, rt, field, prefabOf, loose, kick };
}

/** Run `simMinutes` of village time at x8 (bodies are sub-stepped inside the runtime). */
function run(rt: VillageRuntime, simMinutes: number, each?: () => void): void {
  rt.speedIndex = 4;
  const target = rt.sim.state.minute + simMinutes;
  let guard = 0;
  while (rt.sim.state.minute < target && guard++ < 400000) {
    rt.update(DT);
    each?.();
  }
}

const atHome = (world: VoxelWorld, p: FieldProp): boolean => !p.away && !p.shattered && p.cells.every((c) => world.getBlock(c.x, c.y, c.z) === BlockId.Barrier);
const jobsFor = (rt: VillageRuntime, prefabId: number): number => rt.sim.state.jobs.filter((j) => j.prefabId === prefabId).length;

const KEEPER = 4; // Madam Hu, the innkeeper: the only one whose work is the inn

/** Put a villager in the cell for `minutes` (the sim's own inmate list; the planner does the rest). */
function jail(rt: VillageRuntime, vid: number, minutes: number): void {
  const S = rt.sim.state;
  S.justice.inmates.push({ vid, until: S.minute + minutes, caseId: -1, charge: 'a test' });
  S.villagers[vid].plan = [];
}

describe('a keeper rights what is knocked over', () => {
  it('Emerald: who keeps what', () => {
    const t = build(1, true);
    const S = t.rt.sim.state;
    expect(keeperOf(S, 'inn')!.id).toBe(KEEPER);
    expect(keeperOf(S, 'bakery')!.role).toBe('baker');
    expect(keeperOf(S, 'hall')!.role).toBe('chief'); // the lowest id of the two who work there
    // Builders and guards keep nothing: the barn, the guard post and the board have no keeper.
    for (const place of ['barn', 'guardpost', 'board', 'barracks'] as PlaceId[]) {
      expect(staffed(S, place), place).toBe(false);
      expect(keeperOf(S, place), place).toBeNull();
    }
    jail(t.rt, KEEPER, 60);
    expect(staffed(S, 'inn')).toBe(true);
    expect(keeperOf(S, 'inn')).toBeNull();
  });

  it('three stools kicked in the inn: the innkeeper walks to each and rights it within the shift, and no build job appears', () => {
    const t = build();
    const { rt, field, world } = t, S = rt.sim.state, inn = t.prefabOf(INN);
    run(rt, 9 * 60 - (S.minute % DAY)); // 09:00, everyone at work
    const coin = coinTotal(S), wood = S.villagers[KEEPER].carry.wood, keeper = rt.actors[KEEPER];
    const stools = t.loose(INN, 'wooden_stool').slice(0, 3);
    for (const p of stools) t.kick(p);
    expect(field.awayCount(inn)).toBe(3);
    expect(field.shatteredCount(inn)).toBe(3);

    let jobs = 0, sawTidy = false, closest = Infinity;
    const righted: number[] = [];
    const off = field.onChange((p) => {
      if (p.away || p.shattered) return;
      righted.push(p.id);
      // She was standing over it, not across the room.
      closest = Math.min(closest, Math.hypot(keeper.body.position.x - (p.x + 0.5), keeper.body.position.z - (p.z + 0.5)));
      expect(Math.hypot(keeper.body.position.x - (p.x + 0.5), keeper.body.position.z - (p.z + 0.5))).toBeLessThan(5);
    });
    const start = S.minute;
    let doneAt = -1;
    run(rt, 240, () => {
      jobs += jobsFor(rt, inn);
      if (S.villagers[KEEPER].action === 'tidy') sawTidy = true;
      if (doneAt < 0 && field.awayCount(inn) === 0) doneAt = S.minute;
    });
    off();
    expect(closest).toBeLessThan(3.5);
    expect(sawTidy).toBe(true);
    expect(righted.sort((a, b) => a - b)).toEqual(stools.map((p) => p.id));
    for (const p of stools) expect(atHome(world, p), `stool ${p.id}`).toBe(true);
    expect(doneAt).toBeGreaterThan(start);
    expect(doneAt - start).toBeLessThan(120);
    expect(jobs).toBe(0);
    expect(rt.stats.propsTidied).toBe(3);
    expect(rt.stats.propsRestored).toBe(0);
    expect(untidyAt(S, 'inn')).toBe(0);
    expect(S.places.inn.untidy).toBeUndefined();
    expect(S.places.inn.tidied).toBe(3);
    // It cost no coin and no wood, and the books still balance.
    expect(coinTotal(S)).toBe(coin);
    expect(coinTotal(S)).toBe(rt.sim.coinExpected);
    expect(S.villagers[KEEPER].carry.wood).toBe(wood);
    expect(goodsBalanced(S)).toBe(true);
    // And she is back at her own work.
    expect(S.villagers[KEEPER].action).not.toBe('tidy');
  });

  it('a stool in pieces is still a build job, and the builders leave the whole ones to the keeper', () => {
    const t = build();
    const { rt, field } = t, S = rt.sim.state, inn = t.prefabOf(INN);
    run(rt, 9 * 60 - (S.minute % DAY));
    jail(rt, KEEPER, 2 * DAY); // nobody tidies: what lies whole must outlast the build job
    const [a, b, c] = t.loose(INN, 'wooden_stool');
    t.kick(a);
    t.kick(b);
    field.shatter(c.id);
    run(rt, 5);
    expect(untidyAt(S, 'inn')).toBe(2);
    const job = S.jobs.find((j) => j.prefabId === inn)!;
    expect(job.missing).toBe(field.repairCost); // one prop's worth, not three
    run(rt, 240);
    expect(jobsFor(rt, inn)).toBe(0);
    expect(c.shattered).toBe(false);
    expect(a.away && b.away).toBeTruthy();
    expect(untidyAt(S, 'inn')).toBe(2);
  });

  it('the innkeeper in the cell: the stools lie there until the deadline, then the builders put them back', () => {
    const t = build();
    const { rt, field, world } = t, S = rt.sim.state, inn = t.prefabOf(INN), cfg = rt.sim.config;
    run(rt, 7 * 60 - (S.minute % DAY)); // early: the deadline falls in the builders' afternoon
    jail(rt, KEEPER, 3 * DAY);
    const stools = t.loose(INN, 'wooden_stool').slice(0, 3);
    for (const p of stools) t.kick(p);
    run(rt, 10);
    expect(untidyAt(S, 'inn')).toBe(3);
    const since = S.places.inn.untidy!.since;
    // Up to the deadline: no job, nothing righted.
    let jobs = 0;
    run(rt, cfg.tidyDeadlineMin - 20, () => (jobs += jobsFor(rt, inn)));
    expect(jobs).toBe(0);
    expect(field.awayCount(inn)).toBe(3);
    expect(S.villagers[KEEPER].action).not.toBe('tidy');
    // Past it: the tally is gone and the three stools are one build job on the inn.
    run(rt, 40);
    expect(S.minute - since).toBeGreaterThan(cfg.tidyDeadlineMin);
    expect(S.places.inn.untidy).toBeUndefined();
    const opened = S.jobs.find((j) => j.prefabId === inn);
    if (opened) expect(opened.missing).toBeLessThanOrEqual(3 * field.repairCost);
    else expect(field.awayCount(inn)).toBeLessThan(3);
    run(rt, DAY);
    for (const p of stools) expect(atHome(world, p), `stool ${p.id}`).toBe(true);
    expect(jobsFor(rt, inn)).toBe(0);
    expect(rt.stats.propsRestored).toBe(3);
    expect(rt.stats.propsTidied).toBe(0);
    expect(S.places.inn.tidied).toBeUndefined();
    expect(coinTotal(S)).toBe(rt.sim.coinExpected);
    expect(goodsBalanced(S)).toBe(true);
  });

  it('a place nobody keeps: crates kicked at the notice board are the builders\' at once', () => {
    const t = build();
    const { rt, field, world } = t, S = rt.sim.state, board = t.prefabOf('Needs Board');
    run(rt, 9 * 60 - (S.minute % DAY));
    const crates = t.loose('Needs Board', 'wooden_crate');
    expect(crates.length).toBe(2);
    for (const p of crates) t.kick(p, 2, 1);
    run(rt, 5);
    for (const key of Object.keys(S.places) as PlaceId[]) expect(S.places[key].untidy, key).toBeUndefined();
    expect(S.jobs.find((j) => j.prefabId === board)!.missing).toBe(2 * field.repairCost);
    run(rt, 300);
    for (const p of crates) expect(atHome(world, p)).toBe(true);
    expect(jobsFor(rt, board)).toBe(0);
  });

  it('the hammer gets there first: the tally follows the room, and the keeper does not tidy what is tidy', () => {
    const t = build();
    const { rt, field } = t, S = rt.sim.state, inn = t.prefabOf(INN);
    run(rt, 9 * 60 - (S.minute % DAY));
    jail(rt, KEEPER, 120);
    const stools = t.loose(INN, 'wooden_stool').slice(0, 3);
    for (const p of stools) t.kick(p);
    run(rt, 5);
    expect(untidyAt(S, 'inn')).toBe(3);
    expect(field.restore(stools[0].id)).toBe(true);
    expect(field.restore(stools[1].id)).toBe(true);
    run(rt, 5);
    expect(untidyAt(S, 'inn')).toBe(1);
    expect(field.restore(stools[2].id)).toBe(true);
    run(rt, 5);
    expect(S.places.inn.untidy).toBeUndefined();
    expect(jobsFor(rt, inn)).toBe(0);
  });
});

describe('embodied and headless end the same', () => {
  /** Kick three stools at 09:00 and let `minutes` pass in one of three ways. */
  function play(mode: 'embodied' | 'dehydrated' | 'skip', jailed: boolean, minutes: number) {
    const t = build();
    const { rt } = t, S = rt.sim.state, inn = t.prefabOf(INN);
    run(rt, 9 * 60 - (S.minute % DAY));
    if (jailed) jail(rt, KEEPER, 3 * DAY);
    const stools = t.loose(INN, 'wooden_stool').slice(0, 3);
    for (const p of stools) t.kick(p);
    if (mode === 'embodied') run(rt, minutes);
    else if (mode === 'skip') rt.skipTo((S.minute + minutes) % DAY);
    else {
      rt.dehydrate();
      for (let i = 0; i < minutes; i++) {
        rt.sim.tick(1);
        rt.pump(true);
      }
      rt.hydrate();
      run(rt, 2);
    }
    return {
      home: stools.map((p) => atHome(t.world, p)),
      away: t.field.awayCount(inn),
      down: t.field.shatteredCount(inn),
      untidy: S.places.inn.untidy?.count ?? 0,
      tidied: S.places.inn.tidied ?? 0,
      jobs: jobsFor(rt, inn),
      books: coinTotal(S) === rt.sim.coinExpected && goodsBalanced(S) && !anyNegative(S),
    };
  }
  const DONE = { home: [true, true, true], away: 0, down: 0, untidy: 0, jobs: 0, books: true };

  it('the keeper at work: three stools righted, seen or unseen or skipped over', () => {
    const seen = play('embodied', false, 180);
    expect(seen).toEqual({ ...DONE, tidied: 3 });
    expect(play('dehydrated', false, 180)).toEqual(seen);
    expect(play('skip', false, 180)).toEqual(seen);
  });

  it('the keeper in the cell: still lying there at noon, the builders\' by the next morning, either way', () => {
    const noon = { home: [false, false, false], away: 3, down: 3, untidy: 3, tidied: 0, jobs: 0, books: true };
    expect(play('embodied', true, 180)).toEqual(noon);
    expect(play('dehydrated', true, 180)).toEqual(noon);
    expect(play('skip', true, 180)).toEqual(noon);
    const next = { ...DONE, tidied: 0 };
    expect(play('embodied', true, DAY)).toEqual(next);
    expect(play('dehydrated', true, DAY)).toEqual(next);
    expect(play('skip', true, DAY - 1)).toEqual(next);
  });

  it('the pure sim alone: a reported tally is worked off at one prop per `tidyMinPerProp`, or handed over at the deadline', () => {
    const t = build(1, true);
    const sim = createVillageSim({ seed: 3, layout: t.manifest.layout });
    const S = sim.state, cfg = sim.config;
    sim.tick(9 * 60 - (S.minute % DAY));
    const report = { type: 'untidy' as const, place: 'inn' as PlaceId, count: 3, prefabId: 7, name: INN, x: 90, z: 105, cost: 8 };
    sim.report(report);
    expect(untidyAt(S, 'inn')).toBe(3);
    const productive = S.villagers[KEEPER].productive;
    let first = -1, last = -1;
    const start = S.minute;
    for (let i = 0; i < 120 && last < 0; i++) {
      sim.tick(1);
      for (const e of sim.drainEvents()) if (e.type === 'tidied') {
        expect(e.vid).toBe(KEEPER);
        if (first < 0) first = S.minute;
        if (e.left === 0) last = S.minute;
      }
    }
    expect(first).toBeGreaterThan(start);
    expect(last - first).toBe(2 * cfg.tidyMinPerProp);
    expect(S.places.inn.untidy).toBeUndefined();
    expect(S.places.inn.tidied).toBe(3);
    expect(S.jobs.length).toBe(0);
    expect(S.villagers[KEEPER].productive).toBeGreaterThanOrEqual(productive + 3);

    // Nobody to do it: exactly at the deadline it is a job of count x cost on that building.
    S.justice.inmates.push({ vid: KEEPER, until: S.minute + 3 * DAY, caseId: -1, charge: 'a test' });
    S.villagers[KEEPER].plan = [];
    sim.report({ ...report, count: 2 });
    const since = S.minute;
    sim.tick(cfg.tidyDeadlineMin);
    expect(untidyAt(S, 'inn')).toBe(2);
    expect(S.jobs.length).toBe(0);
    sim.tick(1);
    expect(S.minute - since).toBe(cfg.tidyDeadlineMin + 1);
    expect(S.places.inn.untidy).toBeUndefined();
    expect(S.jobs.map((j) => [j.prefabId, j.missing, j.place])).toEqual([[7, 16, 'inn']]);
    expect(sim.drainEvents().filter((e) => e.type === 'tidyHandedOver').length).toBe(1);
    // A place nobody keeps takes no tally at all.
    sim.report({ ...report, place: 'barn', count: 2 });
    expect(S.places.barn.untidy).toBeUndefined();
    // The world restored to pristine drops every tally.
    sim.report({ ...report, count: 1 });
    expect(untidyAt(S, 'inn')).toBe(1);
    sim.report({ type: 'worldReset' });
    expect(S.places.inn.untidy).toBeUndefined();
  });
});

describe('soak', () => {
  it('thirty days of kicked furniture: the books balance and nothing waits past the deadline', () => {
    const t = build(5);
    const { rt, field, world } = t, S = rt.sim.state, cfg = rt.sim.config;
    const stream = rngFork(0xd070, 'kicks'), rand = (): number => rngNext(stream);
    const movable = field.props.filter((p) => p.prefabId >= 0 && field.lift(p.id) && field.restore(p.id));
    expect(movable.length).toBeGreaterThan(20);
    let kicks = 0, worst = 0, handed = 0;
    rt.onSimEvents = (events) => {
      for (const e of events) if (e.type === 'tidyHandedOver') handed++;
    };
    const check = (): void => {
      for (const key of Object.keys(S.places) as PlaceId[]) {
        const u = S.places[key].untidy;
        if (!u) continue;
        worst = Math.max(worst, S.minute - u.since);
        expect(u.count).toBeGreaterThan(0);
        expect(u.count).toBeLessThanOrEqual(field.awayCount(u.prefabId));
      }
      expect(coinTotal(S)).toBe(rt.sim.coinExpected);
      expect(goodsBalanced(S)).toBe(true);
      expect(anyNegative(S)).toBe(false);
    };
    for (let day = 0; day < 30; day++) {
      // Some days the innkeeper sits in the cell for the day.
      if (rand() < 0.2 && !S.justice.inmates.some((m) => m.vid === KEEPER)) jail(rt, KEEPER, DAY);
      for (const at of [9 * 60, 15 * 60, 21 * 60 + 30, 5 * 60]) {
        rt.skipTo(at);
        check();
        const n = Math.floor(rand() * 4);
        for (let i = 0; i < n; i++) {
          const p = movable[Math.floor(rand() * movable.length)];
          if (p.away || p.shattered) continue;
          if (rand() < 0.15) field.shatter(p.id);
          else t.kick(p, rand() * 3 - 1.5, rand() * 3 - 1.5);
          kicks++;
        }
        run(rt, 2);
        check();
      }
    }
    expect(kicks).toBeGreaterThan(100);
    expect(rt.stats.propsTidied).toBeGreaterThan(20);
    expect(handed).toBeGreaterThan(0);
    // No tally ever outlived the deadline (a skip lands up to one leg past it).
    expect(worst).toBeLessThanOrEqual(cfg.tidyDeadlineMin + 1);
    // Left alone for two days, the town is whole: every prop home, no tally, no job for furniture.
    for (let i = 0; i < 4; i++) rt.skipTo(i % 2 === 0 ? 12 * 60 : 0);
    run(rt, 2);
    for (const key of Object.keys(S.places) as PlaceId[]) expect(S.places[key].untidy, key).toBeUndefined();
    expect(field.shatteredCount()).toBe(0);
    for (const p of movable) expect(atHome(world, p), `${p.propId} ${p.id}`).toBe(true);
    expect(S.jobs.filter((j) => j.prefabId >= 0).length).toBeLessThanOrEqual(1);
    check();
  }, 20_000);
});
