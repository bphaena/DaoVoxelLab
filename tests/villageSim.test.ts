/**
 * Village sim (Milestone 1, Piece 2) — headless proof that the tycoon economy works.
 * Unit tests for every rule that moves goods or coin, determinism + save/load, the 100-day
 * surplus soak (seeds 1-3) and four stress soaks. No three.js, no DOM: this is the sim alone.
 */
import { describe, expect, it } from 'vitest';
import {
  CAST, DAY, GOODS, anyNegative, auditGoods, coinTotal, createVillageSim, defaultLayout, minuteOfDay,
  plotStage, restoreVillageSim, travelMinutes, treeStage, villagerPosition,
} from '../src/sim';
import type { Good, SimEvent, Stock, VillageSim } from '../src/sim';

// ------------------------------------------------------------------ helpers

function expectHonest(sim: VillageSim, label = ''): void {
  expect(coinTotal(sim.state), `coin total ${label}`).toBe(sim.coinExpected);
  const drift = auditGoods(sim.state);
  for (const g of GOODS) expect(drift[g], `goods audit: ${g} ${label}`).toBe(0);
  expect(anyNegative(sim.state), `negative bin ${label}`).toBe(false);
}

/** Tick until the clock reads `mod` (minute of day). Always advances at least one minute. */
function runTo(sim: VillageSim, mod: number): void {
  let guard = 0;
  do {
    sim.tick(1);
    if (++guard > 2 * DAY) throw new Error('runTo overran');
  } while (minuteOfDay(sim.state.minute) !== mod);
}

/** Tick minute by minute until `pred` holds; returns the events seen. Fails after `limit` minutes. */
function runUntil(sim: VillageSim, pred: (events: SimEvent[]) => boolean, limit: number, what: string): SimEvent[] {
  const seen: SimEvent[] = [];
  for (let i = 0; i < limit; i++) {
    sim.tick(1);
    const ev = sim.drainEvents();
    seen.push(...ev);
    if (pred(ev)) return seen;
  }
  throw new Error(`timed out waiting for: ${what}`);
}

/** Destroy goods in a bin and book them as consumed (spoilage), so the audit stays honest. */
function spoil(sim: VillageSim, bin: Stock, good: Good): void {
  sim.state.audit.consumed[good] += bin[good];
  bin[good] = 0;
}

const wantTexts = (sim: VillageSim) => sim.state.wants.map((w) => w.text);
const byRole = (sim: VillageSim, role: string) => sim.state.villagers.filter((v) => v.role === role);

// ------------------------------------------------------------------ creation

describe('village sim: creation', () => {
  it('creates the 17 named villagers, a 436-coin closed loop and stocked places', () => {
    const sim = createVillageSim({ seed: 1 });
    const S = sim.state;
    expect(S.villagers.length).toBe(17);
    expect(S.villagers.map((v) => v.name)).toEqual(CAST.map((c) => c.name));
    expect(S.villagers.map((v) => v.role).filter((r) => r === 'farmer').length).toBe(3);
    expect(byRole(sim, 'guard').map((g) => g.shift).sort()).toEqual(['day', 'late', 'night']);
    expect(sim.coinExpected).toBe(436);
    expect(S.treasury).toBe(300);
    expect(S.player.coin).toBe(0);
    expect(S.plots.length).toBe(defaultLayout().plots.length);
    expect(S.trees.length).toBe(defaultLayout().trees.length);
    expect(S.veins.length).toBe(defaultLayout().veins.length);
    for (const v of S.villagers) {
      const home = defaultLayout().places.find((p) => p.id === v.home)!;
      expect(v.pos).toEqual({ x: home.x, z: home.z });
      expect(v.at).toBe(v.home);
    }
    expectHonest(sim, 'at creation');
  });

  it('state is plain JSON data', () => {
    const sim = createVillageSim({ seed: 2 });
    sim.tick(700);
    expect(JSON.parse(JSON.stringify(sim.state))).toEqual(JSON.parse(JSON.stringify(sim.state)));
    const walk = (o: unknown): void => {
      if (o === null || typeof o !== 'object') {
        expect(['number', 'string', 'boolean', 'undefined', 'object']).toContain(typeof o);
        if (typeof o === 'number') expect(Number.isFinite(o)).toBe(true);
        return;
      }
      expect(Array.isArray(o) || Object.getPrototypeOf(o) === Object.prototype).toBe(true);
      for (const v of Object.values(o as Record<string, unknown>)) walk(v);
    };
    walk(sim.state);
  });
});

// ------------------------------------------------------------------ travel legs

describe('village sim: travel legs (sim proposes, body confirms, deadline disposes)', () => {
  it('eta and deadline follow the plan formula', () => {
    const sim = createVillageSim({ seed: 1 });
    let checked = 0;
    for (let i = 0; i < 400; i++) {
      sim.tick(1);
      for (const e of sim.drainEvents()) {
        if (e.type !== 'travel') continue;
        const t = sim.state.villagers[e.vid].travel;
        if (!t || t.start !== sim.state.minute) continue;
        const dist = Math.sqrt((t.x - t.fromX) ** 2 + (t.z - t.fromZ) ** 2);
        const dur = Math.max(1, Math.ceil((dist * 1.25 * 1) / 2));
        expect(travelMinutes(sim.config, dist)).toBe(dur);
        expect(t.eta).toBe(t.start + dur);
        expect(t.deadline).toBe(t.eta + Math.max(30, dur));
        expect(e.eta).toBe(t.eta);
        expect(e.deadline).toBe(t.deadline);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(20);
  });

  it('a headless villager arrives at eta; an embodied one waits for `arrived`', () => {
    const sim = createVillageSim({ seed: 1 });
    const v = sim.state.villagers[5]; // farmer Tian Da
    v.embodied = true;
    runUntil(sim, () => v.travel !== null, 300, 'farmer starts walking');
    const leg = { ...v.travel! };
    while (sim.state.minute < leg.eta + 5) sim.tick(1);
    expect(v.travel, 'embodied villager still travelling after eta').not.toBeNull();
    const mid = villagerPosition(v, leg.start + (leg.eta - leg.start) / 2);
    expect(mid.x).toBeCloseTo((leg.fromX + leg.x) / 2, 5);
    sim.report({ type: 'arrived', vid: v.id });
    expect(v.travel).toBeNull();
    expect(v.pos).toEqual({ x: leg.x, z: leg.z });
    expect(sim.state.stats.forcedArrivals).toBe(0);
  });

  it('an embodied villager that never reports is force-arrived at the deadline', () => {
    const sim = createVillageSim({ seed: 1 });
    const v = sim.state.villagers[8]; // woodcutter
    v.embodied = true;
    runUntil(sim, () => v.travel !== null, 300, 'woodcutter starts walking');
    const leg = { ...v.travel! };
    const seen = runUntil(sim, (ev) => ev.some((e) => e.type === 'forceArrive' && e.vid === v.id), 400, 'forceArrive');
    expect(sim.state.minute).toBe(leg.deadline);
    const fa = seen.find((e) => e.type === 'forceArrive')!;
    expect(fa).toMatchObject({ vid: v.id, x: leg.x, z: leg.z });
    expect(v.pos).toEqual({ x: leg.x, z: leg.z });
    expect(sim.state.stats.forcedArrivals).toBe(1);
  });

  it('`stuck` snaps the leg at once; `pathBlocked` opens a top-priority job and the villager waits', () => {
    const sim = createVillageSim({ seed: 1 });
    const a = sim.state.villagers[10], b = sim.state.villagers[11]; // miners
    a.embodied = b.embodied = true;
    runUntil(sim, () => a.travel !== null && b.travel !== null, 300, 'miners walking');
    sim.drainEvents();
    sim.report({ type: 'stuck', vid: a.id });
    expect(a.travel).toBeNull();
    expect(a.stuckCount).toBe(1);
    expect(sim.drainEvents().some((e) => e.type === 'forceArrive' && e.vid === a.id)).toBe(true);

    sim.report({ type: 'pathBlocked', vid: b.id, x: 190, z: 181 });
    const ev = sim.drainEvents();
    expect(ev.some((e) => e.type === 'shout' && e.vid === b.id && e.kind === 'blocked')).toBe(true);
    expect(ev.some((e) => e.type === 'jobOpened')).toBe(true);
    expect(b.action).toBe('wait');
    expect(sim.state.jobs.length).toBe(1);
    expect(sim.state.jobs[0].priority).toBe(0);
    sim.report({ type: 'pathBlocked', vid: b.id, x: 191, z: 181 }); // same blockage: no duplicate job
    expect(sim.state.jobs.length).toBe(1);
    expectHonest(sim);
  });
});

// ------------------------------------------------------------------ economy rules

describe('village sim: goods and coin are conserved', () => {
  it('recipes conserve goods (audit is zero every hour; inputs match outputs exactly)', () => {
    const sim = createVillageSim({ seed: 3 });
    for (let h = 0; h < 24 * 4; h++) {
      sim.tick(60);
      expectHonest(sim, `hour ${h}`);
    }
    const a = sim.state.audit, cfg = sim.config;
    expect(a.produced.bread).toBeGreaterThan(0);
    expect(a.produced.iron).toBeGreaterThan(0);
    expect(a.produced.tools).toBeGreaterThan(0);
    // 12 grain -> 6 bread; 2 ore -> 1 iron; 2 iron -> 1 tools. Nothing else uses grain, ore or iron.
    expect(a.consumed.grain * cfg.bakeBread).toBe(a.produced.bread * cfg.bakeGrain);
    expect(a.consumed.ore).toBe(a.produced.iron * cfg.smeltOre);
    expect(a.consumed.iron).toBe(a.produced.tools * cfg.forgeIron);
    expect(a.produced.grain % cfg.harvestYield).toBe(0);
    // Bread is only ever eaten: one per meal.
    expect(a.consumed.bread).toBe(sim.state.stats.meals);
  });

  it('wages, bread sales and tax conserve coin every single minute', () => {
    const sim = createVillageSim({ seed: 1 });
    for (let i = 0; i < 2 * DAY; i++) {
      sim.tick(1);
      expect(coinTotal(sim.state)).toBe(sim.coinExpected);
    }
    const st = sim.state.stats;
    expect(st.wagesPaid).toBe(2 * 17 * sim.config.wage);
    expect(st.taxCollected).toBe(2 * 17 * 2);
    expect(st.reliefMeals).toBe(0);
    // wage 6 - bread 4 - tax 2 = 0: every wallet and the treasury end the day where they began.
    expect(sim.state.treasury).toBe(300);
    for (const v of sim.state.villagers) expect(v.coin).toBe(sim.config.walletStart);
    expect(sim.drainEvents().some((e) => e.type === 'wagesPaid')).toBe(true);
  });

  it('head tax follows the treasury (1 / 2 / 3)', () => {
    const sim = createVillageSim({ seed: 1 });
    const S = sim.state;
    runTo(sim, 361);
    expect(S.taxRate).toBe(2);
    S.treasury -= 200; // the treasury is robbed into a wallet: coin still conserved
    S.villagers[0].coin += 200;
    runTo(sim, 361);
    expect(S.treasury).toBeLessThan(150);
    expect(S.taxRate).toBe(3);
    S.villagers[0].coin -= 200;
    S.treasury += 200;
    for (const v of S.villagers) {
      const give = Math.min(5, v.coin);
      v.coin -= give;
      S.treasury += give;
    }
    runTo(sim, 361);
    expect(S.treasury).toBeGreaterThan(350);
    expect(S.taxRate).toBe(1);
    expectHonest(sim);
  });

  it('an empty treasury puts wages on the tab, raises the tax, and pays the arrears later', () => {
    const sim = createVillageSim({ seed: 1 });
    const S = sim.state;
    runTo(sim, 16 * 60);
    // Every coin in the village walks off (still inside the closed loop, in the player's pocket).
    S.player.coin += S.treasury;
    S.treasury = 0;
    for (const v of S.villagers) {
      S.player.coin += v.coin;
      v.coin = 0;
    }
    runTo(sim, 22 * 60 + 1);
    expect(S.villagers.every((v) => v.owedWages === sim.config.wage), 'wages accrued').toBe(true);
    expect(S.stats.reliefMeals, 'nobody goes hungry for lack of coin').toBeGreaterThan(0);
    expect(wantTexts(sim).some((t) => t.startsWith('Wages owed to'))).toBe(true);
    runTo(sim, 361);
    expect(S.taxRate).toBe(3);
    S.treasury += S.player.coin;
    S.player.coin = 0;
    runTo(sim, 22 * 60 + 1);
    expect(S.villagers.every((v) => v.owedWages === 0), 'arrears paid').toBe(true);
    expect(wantTexts(sim).some((t) => t.startsWith('Wages owed to'))).toBe(false);
    expectHonest(sim);
  });

  it('the Scribe banks everything above the 3-day reserve as surplus', () => {
    const sim = createVillageSim({ seed: 1 });
    sim.tick(3 * DAY);
    const S = sim.state;
    expect(S.stats.bankedByScribe).toBe(3);
    expect(S.stats.ordersByChief).toBe(3);
    expect(S.surplus.grain).toBeGreaterThan(0);
    expect(S.surplus.bread).toBeGreaterThan(0);
    runTo(sim, 17 * 60 + 5);
    for (const g of GOODS) expect(S.places.barn.bin[g]).toBeLessThanOrEqual(sim.config.reserve[g] + sim.config.carryCap.baker);
    expectHonest(sim);
  });
});

// ------------------------------------------------------------------ wants

describe("village sim: the Chief's wants are real and clear with their cause", () => {
  it('tools: a worker without a tool and an empty tool rack -> want -> smith forges -> cleared', () => {
    const sim = createVillageSim({ seed: 1 });
    const S = sim.state;
    runTo(sim, 8 * 60 + 5);
    spoil(sim, S.places.barn.bin, 'tools');
    spoil(sim, S.places.forge.bin, 'tools');
    const farmer = S.villagers[5];
    farmer.hasTool = false;
    const quotaBefore = S.quotas.tools;
    runTo(sim, 9 * 60);
    expect(wantTexts(sim)).toContain('Farmers need tools');
    expect(S.wants.find((w) => w.kind === 'tools')!.good).toBe('tools');
    expect(S.quotas.tools).toBe(quotaBefore + 1);
    expect(sim.snapshot().villagers[5].flags).toContain('no tool');
    let cleared = false;
    for (let h = 0; h < 48 && !cleared; h++) {
      sim.tick(60);
      cleared = farmer.hasTool && !wantTexts(sim).includes('Farmers need tools');
    }
    expect(cleared, 'tool want cleared once a tool was forged and issued').toBe(true);
    expectHonest(sim);
  });

  it('bread: a famine raises the want, nobody is stuck, and baking clears it', () => {
    const sim = createVillageSim({ seed: 2 });
    const S = sim.state;
    runTo(sim, 12 * 60);
    for (const id of ['barn', 'inn', 'bakery']) spoil(sim, S.places[id].bin, 'bread');
    for (const v of S.villagers) {
      S.audit.consumed.bread += v.pantryBread;
      v.pantryBread = 0;
    }
    expectHonest(sim, 'after the spoilage');
    let appeared = false, cleared = false, maxQuota = 0;
    for (let h = 0; h < 24 * 5 && !cleared; h++) {
      sim.tick(60);
      const has = S.wants.some((w) => w.kind === 'bread');
      if (has) appeared = true;
      maxQuota = Math.max(maxQuota, S.quotas.bread);
      if (appeared && !has && h > 30) cleared = true;
      expectHonest(sim);
    }
    expect(appeared, 'bread want appeared').toBe(true);
    expect(cleared, 'bread want cleared').toBe(true);
    expect(maxQuota).toBeGreaterThan(sim.config.quotas.bread);
    expect(S.villagers.every((v) => v.hunger < sim.config.hungerMax || v.mealsEaten > 0)).toBe(true);
  });

  it('repair: a wrecked bakery is wanted fixed, its baker helps, and the want clears when it is whole', () => {
    const sim = createVillageSim({ seed: 1 });
    const S = sim.state;
    runTo(sim, 10 * 60 - 5);
    sim.report({ type: 'placeIntegrity', place: 'bakery', integrity: 450 });
    sim.report({ type: 'damage', prefabId: 7, name: 'Golden Wheat Bakery', kind: 'structure', x: 144, z: 176, missing: 2400, place: 'bakery' });
    expect(S.places.bakery.operational).toBe(false);
    expect(S.jobs[0]).toMatchObject({ mode: 'repair', priority: 0, place: 'bakery', missing: 2400 });
    runTo(sim, 10 * 60);
    const text = wantTexts(sim).find((t) => t.endsWith('wants the Golden Wheat Bakery repaired'));
    expect(text).toBeDefined();
    const baker = S.villagers[2];
    let bakerHelped = false;
    const seen = runUntil(sim, (ev) => {
      if (baker.action === 'repair') bakerHelped = true;
      return ev.some((e) => e.type === 'jobClosed');
    }, 240, 'bakery repaired');
    expect(bakerHelped, 'the baker helped rebuild her bakery').toBe(true);
    expect(seen.some((e) => e.type === 'forceRepair')).toBe(false);
    expect(S.places.bakery.integrity).toBe(1000);
    runTo(sim, minuteOfDay(S.minute - (S.minute % 60) + 60));
    expect(wantTexts(sim).some((t) => t.includes('repaired'))).toBe(false);
    expectHonest(sim);
  });
});

// ------------------------------------------------------------------ build jobs

describe('village sim: build jobs (repair | construct, one pipeline)', () => {
  it('a blueprint is built through the normal pipeline and uses 1 wood per 60 voxels', () => {
    const sim = createVillageSim({ seed: 4 });
    const control = createVillageSim({ seed: 4 });
    runTo(sim, 9 * 60);
    runTo(control, 9 * 60);
    sim.drainEvents();
    sim.report({ type: 'blueprint', prefabId: 900, name: 'New Granary', x: 120, z: 150, missing: 480 });
    const opened = sim.drainEvents().find((e) => e.type === 'jobOpened');
    expect(opened && opened.type === 'jobOpened' && opened.job.mode).toBe('construct');
    const startedAt = sim.state.minute;
    let sawBuilder = false;
    const seen = runUntil(sim, (ev) => {
      if (byRole(sim, 'builder').some((b) => b.action === 'repair')) sawBuilder = true;
      return ev.some((e) => e.type === 'jobClosed');
    }, 240, 'blueprint built');
    const closed = seen.find((e) => e.type === 'jobClosed');
    expect(closed && closed.type === 'jobClosed' && closed.forced).toBe(false);
    expect(sawBuilder).toBe(true);
    expect(seen.some((e) => e.type === 'activity' && e.action === 'repair' && e.job !== undefined)).toBe(true);
    expect(sim.state.jobs.length).toBe(0);
    expect(sim.state.minute - startedAt).toBeLessThan(sim.config.repairBackstopMin);
    control.tick(sim.state.minute - control.state.minute);
    expect(sim.state.audit.consumed.wood - control.state.audit.consumed.wood).toBe(480 / 60);
    expect(sim.snapshot().jobs).toEqual([]);
    expectHonest(sim);
  });

  it('damage reports update one job per prefab and missing=0 closes it', () => {
    const sim = createVillageSim({ seed: 1 });
    sim.report({ type: 'damage', prefabId: 12, name: 'Iron Crane Forge', kind: 'structure', x: 166, z: 176, missing: 300, place: 'forge' });
    sim.report({ type: 'damage', prefabId: 12, name: 'Iron Crane Forge', kind: 'structure', x: 166, z: 176, missing: 500, place: 'forge' });
    sim.report({ type: 'damage', prefabId: 40, name: 'Plaza paving', kind: 'ground', x: 128, z: 140, missing: 90 });
    expect(sim.state.jobs.map((j) => [j.prefabId, j.missing, j.priority])).toEqual([[12, 500, 1], [40, 90, 3]]);
    expect(sim.snapshot().jobs.map((j) => j.name)).toEqual(['Iron Crane Forge', 'Plaza paving']);
    sim.report({ type: 'damage', prefabId: 12, name: 'Iron Crane Forge', kind: 'structure', x: 166, z: 176, missing: 0, place: 'forge' });
    expect(sim.state.jobs.map((j) => j.prefabId)).toEqual([40]);
    sim.report({ type: 'worldReset' });
    expect(sim.state.jobs.length).toBe(0);
  });

  it('an embodied builder leaves the voxels to the world: progress reports close the job', () => {
    const sim = createVillageSim({ seed: 1 });
    const builders = byRole(sim, 'builder');
    runTo(sim, 9 * 60);
    for (const b of builders) b.embodied = true;
    sim.report({ type: 'damage', prefabId: 30, name: 'Plum Blossom Teahouse', kind: 'structure', x: 103, z: 132, missing: 200, place: 'teahouse' });
    const jobId = sim.state.jobs[0].id;
    for (let i = 0; i < 400 && !builders.some((b) => b.action === 'repair'); i++) {
      sim.tick(1);
      for (const b of builders) if (b.travel && sim.state.minute >= b.travel.eta) sim.report({ type: 'arrived', vid: b.id });
    }
    expect(builders.some((b) => b.action === 'repair')).toBe(true);
    sim.tick(20);
    expect(sim.state.jobs[0].missing, 'the sim does not place blocks for an embodied builder').toBe(200);
    sim.report({ type: 'repairProgress', jobId, missing: 80 });
    expect(sim.state.jobs[0].missing).toBe(80);
    sim.drainEvents();
    sim.report({ type: 'repairProgress', jobId, missing: 0 });
    const ev = sim.drainEvents();
    expect(ev.some((e) => e.type === 'jobClosed' && !e.forced)).toBe(true);
    expect(sim.state.jobs.length).toBe(0);
    expectHonest(sim);
  });

  it('backstop: a job the world never finishes is force-repaired 3 hours after it was claimed', () => {
    const sim = createVillageSim({ seed: 1 });
    runTo(sim, 9 * 60);
    for (const b of byRole(sim, 'builder')) b.embodied = true; // bodies that never arrive and never build
    sim.report({ type: 'damage', prefabId: 31, name: 'Drunken Crane Inn', kind: 'structure', x: 103, z: 104, missing: 900, place: 'inn' });
    sim.drainEvents();
    const seen = runUntil(sim, (ev) => ev.some((e) => e.type === 'forceRepair'), 400, 'forceRepair');
    const job = seen.find((e) => e.type === 'jobClosed');
    expect(job && job.type === 'jobClosed' && job.forced).toBe(true);
    const fr = seen.find((e) => e.type === 'forceRepair')!;
    expect(fr).toMatchObject({ prefabId: 31 });
    expect(sim.state.jobs.length).toBe(0);
    expect(sim.state.stats.forcedRepairs).toBe(1);
    expect(sim.state.stats.maxJobAgeMin).toBeLessThanOrEqual(sim.config.repairBackstopMin + 60);
  });

  it('damage at night waits for the builders, but never longer than a day', () => {
    const sim = createVillageSim({ seed: 1 });
    runTo(sim, 23 * 60);
    sim.report({ type: 'damage', prefabId: 50, name: 'South Gate', kind: 'structure', x: 128, z: 181, missing: 300, place: 'gate' });
    sim.tick(4 * 60);
    expect(sim.state.jobs.length, 'still waiting at 03:00').toBe(1);
    runUntil(sim, (ev) => ev.some((e) => e.type === 'jobClosed' && !e.forced), 10 * 60, 'gate repaired in the morning');
    expect(sim.state.stats.forcedRepairs).toBe(0);
  });
});

// ------------------------------------------------------------------ crime + harm

describe('village sim: alarm state and harm', () => {
  it('heat thresholds, decay and guards investigating', () => {
    const sim = createVillageSim({ seed: 1 });
    const S = sim.state;
    runTo(sim, 10 * 60);
    sim.drainEvents();
    sim.report({ type: 'witness', crime: 'vandalism', x: 140, z: 150, vid: 2 });
    expect(S.crime).toMatchObject({ heat: 25, level: 'warned', incidents: 1 });
    let ev = sim.drainEvents();
    expect(ev.some((e) => e.type === 'alarmChanged' && e.level === 'warned')).toBe(true);
    expect(ev.some((e) => e.type === 'shout' && e.kind === 'alarm' && e.vid === 2)).toBe(true);
    const onDuty = byRole(sim, 'guard').filter((g) => g.planKind === 'investigate');
    expect(onDuty.length).toBe(2); // two day guards; the night guard sleeps
    // Heat cools one point every two sim-minutes: a single blast keeps the guards wary for a while.
    sim.tick(2);
    expect(S.crime).toMatchObject({ heat: 24, level: 'warned' });
    sim.tick(2 * (24 - sim.config.crimeWarned) + 2);
    expect(S.crime.level).toBe('calm');
    expect(S.crime.heat).toBe(sim.config.crimeWarned - 1);
    sim.report({ type: 'witness', crime: 'assault', x: 140, z: 150 });
    expect(S.crime.level).toBe('hostile');
    expect(sim.snapshot().alarm).toEqual({ level: 'hostile', heat: S.crime.heat });
    let investigated = false;
    for (let i = 0; i < 200; i++) {
      sim.tick(1);
      if (onDuty.some((g) => g.action === 'investigate')) investigated = true;
    }
    expect(investigated).toBe(true);
    expect(S.crime.heat).toBe(0);
    expect(S.crime.level).toBe('calm');
    expect(onDuty.every((g) => g.planKind !== 'investigate')).toBe(true);
    ev = sim.drainEvents();
    expect(ev.filter((e) => e.type === 'alarmChanged').map((e) => e.type === 'alarmChanged' && e.level)).toEqual(['calm', 'hostile', 'warned', 'calm']);
  });

  it('three blasts make the player WANTED; heat holds while the guards can see them', () => {
    const sim = createVillageSim({ seed: 1 });
    const S = sim.state;
    runTo(sim, 10 * 60);
    sim.report({ type: 'witness', crime: 'vandalism', x: 128, z: 150, vid: 4 });
    sim.report({ type: 'witness', crime: 'vandalism', x: 128, z: 150, vid: 4 });
    expect(S.crime).toMatchObject({ heat: 50, level: 'warned' });
    sim.report({ type: 'witness', crime: 'vandalism', x: 128, z: 150, vid: 4 });
    expect(S.crime).toMatchObject({ heat: 75, level: 'hostile' });
    // In sight: the heat does not cool.
    sim.report({ type: 'crimeHold', minutes: 40 });
    sim.tick(39);
    expect(S.crime.heat).toBe(75);
    // Out of sight: it cools, through wary, back to calm.
    sim.tick(2 * (75 - sim.config.crimeHostile) + 2);
    expect(S.crime.level).toBe('warned');
    sim.tick(2 * 75);
    expect(S.crime).toMatchObject({ heat: 0, level: 'calm' });
    // A hold on a calm village does nothing; a knocked-down culprit is forgiven on the spot.
    sim.report({ type: 'crimeHold', minutes: 40 });
    expect(S.crime.holdUntil).toBeLessThanOrEqual(S.minute);
    sim.report({ type: 'witness', crime: 'assault', x: 128, z: 150 });
    sim.report({ type: 'crimeHold', minutes: 40 });
    sim.report({ type: 'playerDown' });
    expect(S.crime).toMatchObject({ heat: 0, level: 'calm' });
    sim.tick(1);
    expect(S.crime.heat).toBe(0);
  });

  it('standing earned by donations and raid defence cools the village faster', () => {
    const cool = (standing: number) => {
      const sim = createVillageSim({ seed: 1 });
      runTo(sim, 10 * 60);
      sim.state.player.standing = standing;
      sim.report({ type: 'witness', crime: 'assault', x: 128, z: 150 });
      let n = 0;
      while (sim.state.crime.heat > 0 && n < 2000) {
        sim.tick(1);
        n++;
      }
      return n;
    };
    const stranger = cool(0), friend = cool(30);
    expect(stranger).toBeGreaterThanOrEqual(118);
    expect(stranger).toBeLessThanOrEqual(122);
    expect(friend).toBeLessThan(stranger * 0.5);
  });

  it('a street fight sends the neighbours indoors until the village is calm again', () => {
    const sim = createVillageSim({ seed: 1 });
    const S = sim.state;
    runTo(sim, 11 * 60);
    const baker = byRole(sim, 'baker')[0];
    const at = villagerPosition(baker, S.minute);
    sim.report({ type: 'witness', crime: 'vandalism', x: at.x, z: at.z, vid: baker.id });
    expect(S.villagers.some((v) => v.planKind === 'shelter'), 'a warning empties no street').toBe(false);
    sim.report({ type: 'witness', crime: 'assault', x: at.x, z: at.z, vid: baker.id });
    expect(S.crime.level).toBe('hostile');
    const hiding = S.villagers.filter((v) => v.planKind === 'shelter');
    expect(hiding.length).toBeGreaterThanOrEqual(1);
    expect(hiding.some((v) => v.id === baker.id)).toBe(true);
    expect(hiding.every((v) => v.role !== 'guard')).toBe(true);
    sim.tick(2 * 100);
    expect(S.crime.level).toBe('calm');
    expect(S.villagers.some((v) => v.planKind === 'shelter')).toBe(false);
    sim.tick(DAY);
    expectHonest(sim);
  });

  it('nobody dies: 0 HP is a 60-minute knock-out, then back to the routine', () => {
    const sim = createVillageSim({ seed: 1 });
    const S = sim.state;
    runTo(sim, 11 * 60);
    const v = S.villagers[6];
    sim.report({ type: 'villagerHit', vid: v.id, dmg: 40 });
    expect(v.hp).toBe(60);
    expect(v.koMinutes).toBe(0);
    sim.report({ type: 'villagerHit', vid: v.id, dmg: 80 });
    expect(v.koMinutes).toBe(sim.config.koMinutes);
    expect(v.action).toBe('ko');
    expect(S.crime.heat).toBe(100);
    expect(sim.snapshot().villagers[6].flags).toContain('ko');
    sim.tick(sim.config.koMinutes - 1);
    expect(v.action).toBe('ko');
    sim.tick(2);
    expect(v.koMinutes).toBe(0);
    expect(v.hp).toBe(sim.config.hpMax);
    const before = v.productive;
    sim.tick(DAY);
    expect(v.productive).toBeGreaterThan(before);
    sim.report({ type: 'villagerHit', vid: 3, dmg: 500 });
    sim.report({ type: 'worldReset' });
    expect(S.villagers[3].koMinutes).toBe(0);
    expect(S.crime.heat).toBe(0);
    expectHonest(sim);
  });

  it('destroyed nodes come back through normal work (sow / replant / regen)', () => {
    const sim = createVillageSim({ seed: 1 });
    const S = sim.state, cfg = sim.config;
    runTo(sim, 9 * 60);
    const plot = S.plots.find((p) => p.state === 'growing')!;
    const tree = S.trees.find((t) => t.state === 'mature' && t.claimedBy === -1)!;
    sim.drainEvents();
    sim.report({ type: 'nodeDamaged', kind: 'plot', id: plot.id });
    sim.report({ type: 'nodeDamaged', kind: 'tree', id: tree.id });
    sim.report({ type: 'nodeDamaged', kind: 'vein', id: 0, remaining: 0 });
    expect(plotStage(plot, cfg)).toBe(0);
    expect(treeStage(tree, cfg)).toEqual({ form: 'stump', frac: 0 });
    expect(S.veins[0].ore).toBe(0);
    expect(sim.drainEvents().filter((e) => e.type === 'nodeChanged').length).toBe(3);
    sim.tick(DAY);
    expect(plot.state).not.toBe('fallow');
    expect(plotStage(plot, cfg)).toBeGreaterThanOrEqual(1);
    expect(['sapling', 'young']).toContain(tree.state);
    expect(treeStage(tree, cfg).frac).toBeGreaterThan(0);
    expect(S.veins[0].ore).toBeGreaterThan(0);
    expectHonest(sim);
  });
});

// ------------------------------------------------------------------ player jobs

describe('village sim: player step-in jobs are paid from the treasury, never minted', () => {
  function swing(sim: VillageSim, kind: 'harvest' | 'sow' | 'chop' | 'mine', id: number, n: number) {
    let r = sim.playerWork(kind, id);
    for (let i = 1; i < n; i++) r = sim.playerWork(kind, id);
    return r;
  }

  it('farm: 6 swings harvest 24 grain, 4 grain = 1 coin, treasury -> player', () => {
    const sim = createVillageSim({ seed: 1 });
    const S = sim.state;
    const ripe = S.plots.find((p) => p.state === 'ripe')!;
    expect(sim.playerWork('harvest', ripe.id)).toMatchObject({ ok: false, reason: 'not your job' });
    sim.playerTakeJob('farm');
    for (let i = 1; i <= 5; i++) expect(sim.playerWork('harvest', ripe.id)).toMatchObject({ ok: true, done: false, progress: i, need: 6 });
    const done = sim.playerWork('harvest', ripe.id);
    expect(done).toMatchObject({ ok: true, done: true, gained: { good: 'grain', qty: 24 } });
    expect(ripe.state).toBe('fallow');
    expect(S.player.carry.grain).toBe(24);
    expect(sim.playerWork('harvest', ripe.id)).toMatchObject({ ok: false, reason: 'not ripe' });
    expect(swing(sim, 'sow', ripe.id, sim.config.swingsSow)).toMatchObject({ ok: true, done: true });
    expect(ripe.state).toBe('growing');
    expectHonest(sim, 'carrying the harvest');
    const barnBefore = S.places.barn.bin.grain;
    const pay = sim.playerTurnInGoods();
    expect(pay).toEqual({ paid: 6, owed: 0, goods: { grain: 24 } });
    expect(S.places.barn.bin.grain).toBe(barnBefore + 24);
    expect(S.player.coin).toBe(6);
    expect(S.treasury).toBe(294);
    expect(S.audit.produced.grain).toBe(24);
    expect(sim.snapshot().player).toMatchObject({ job: 'farm', earnedTotal: 6, owed: 0 });
    expectHonest(sim, 'after pay');
    expect(sim.playerBuyBread()).toBe(true);
    expect(S.player.coin).toBe(4);
    expect(S.treasury).toBe(296);
    expectHonest(sim, 'after bread');
  });

  it('chop + mine: swings, yields and pay rates', () => {
    const sim = createVillageSim({ seed: 1 });
    const S = sim.state, L = sim.layout;
    sim.playerTakeJob('chop');
    const pine = S.trees.find((t) => t.species === 'pine' && t.state === 'mature')!;
    const bamboo = S.trees.find((t) => t.species === 'bamboo' && t.state === 'mature')!;
    expect(L.trees[pine.id].species).toBe('pine');
    expect(sim.playerWork('chop', pine.id)).toMatchObject({ ok: true, done: false, progress: 1, need: 8 });
    expect(treeStage(pine, sim.config).form).toBe('chopping');
    expect(swing(sim, 'chop', pine.id, 7)).toMatchObject({ done: true, gained: { good: 'wood', qty: 10 } });
    expect(pine.state).toBe('stump');
    expect(swing(sim, 'chop', bamboo.id, 3)).toMatchObject({ done: true, gained: { good: 'wood', qty: 4 } });
    expect(sim.playerTurnInGoods()).toEqual({ paid: 7, owed: 0, goods: { wood: 14 } }); // 2 wood = 1 coin
    sim.playerTakeJob('mine');
    expect(sim.playerWork('mine', 2)).toMatchObject({ ok: true, done: false, need: 2 });
    expect(sim.playerWork('mine', 2)).toMatchObject({ done: true, gained: { good: 'ore', qty: 1 } });
    expect(S.veins[2].ore).toBe(sim.config.veinCap - 1);
    expect(swing(sim, 'mine', 2, 6)).toMatchObject({ done: true });
    expect(sim.playerTurnInGoods()).toEqual({ paid: 4, owed: 0, goods: { ore: 4 } }); // 1 ore = 1 coin
    expect(S.player.coin).toBe(11);
    expect(sim.playerWork('chop', pine.id).ok).toBe(false);
    expectHonest(sim);
    sim.tick(DAY); // woodcutters replant the player's stump
    expect(pine.state).not.toBe('stump');
    expectHonest(sim);
  });

  it('wanted goods pay a x1.5 bounty', () => {
    const sim = createVillageSim({ seed: 1 });
    const S = sim.state;
    spoil(sim, S.places.barn.bin, 'grain');
    spoil(sim, S.places.bakery.bin, 'grain');
    runTo(sim, 6 * 60);
    expect(S.wants.some((w) => w.good === 'grain')).toBe(true);
    expect(sim.jobOffers().find((o) => o.job === 'farm')!.bounty).toBe(true);
    expect(sim.jobOffers().find((o) => o.job === 'mine')!.bounty).toBe(false);
    sim.playerTakeJob('farm');
    const ripe = S.plots.find((p) => p.state === 'ripe')!;
    swing(sim, 'harvest', ripe.id, 6);
    const treasury = S.treasury;
    expect(sim.playerTurnInGoods()).toMatchObject({ paid: 9, owed: 0 }); // 24 grain = 6 coin x 1.5
    expect(S.treasury).toBe(treasury - 9);
    expectHonest(sim);
  });

  it('repair + patrol credits, and an IOU when the treasury is short', () => {
    const sim = createVillageSim({ seed: 1 });
    const S = sim.state;
    sim.playerRepaired(300); // not on the repair job: ignored
    expect(S.player.repairCredit).toBe(0);
    sim.playerTakeJob('repair');
    sim.playerRepaired(300);
    expect(S.player.repairCredit).toBe(300);
    expect(sim.snapshot().player.payDue).toBe(10);
    sim.playerTakeJob('patrol');
    const n = sim.layout.patrol.length;
    expect(sim.playerPatrolReached(1)).toEqual({ ok: false, loopDone: false, next: 0 });
    for (let i = 0; i < n - 1; i++) expect(sim.playerPatrolReached(i)).toEqual({ ok: true, loopDone: false, next: i + 1 });
    expect(sim.playerPatrolReached(n - 1)).toEqual({ ok: true, loopDone: true, next: 0 });
    expect(S.player.patrolLoops).toBe(1);
    // 15 coin earned (10 repair + 5 patrol), but the treasury is low. One day's villager wages
    // are held back first, so only 4 coin can be paid now; the rest is an IOU.
    const reserve = sim.config.playerPayReserve;
    expect(reserve).toBe(17 * sim.config.wage);
    S.villagers[0].coin += S.treasury - (reserve + 4);
    S.treasury = reserve + 4;
    expect(sim.playerCollectPay()).toEqual({ paid: 4, owed: 11 });
    expect(S.player.coin).toBe(4);
    expect(S.treasury).toBe(reserve);
    expect(sim.snapshot().player.owed).toBe(11);
    expectHonest(sim, 'with an IOU');
    expect(sim.playerCollectPay()).toEqual({ paid: 0, owed: 11 });
    S.villagers[0].coin -= 100;
    S.treasury += 100;
    expect(sim.playerCollectPay()).toEqual({ paid: 11, owed: 0 });
    expect(S.player.coin).toBe(15);
    expect(S.player.earnedTotal).toBe(15);
    expectHonest(sim, 'IOU settled');
    expect(sim.jobOffers().map((o) => o.job)).toEqual(['farm', 'chop', 'mine', 'repair', 'patrol']);
  });

  it('the pack has a carry cap and bread costs coin', () => {
    const sim = createVillageSim({ seed: 1 });
    sim.playerTakeJob('mine');
    expect(sim.playerBuyBread(), 'no coin, no bread').toBe(false);
    let mined = 0;
    for (let vein = 0; vein < sim.state.veins.length; vein++) {
      for (let i = 0; i < 40; i++) if (sim.playerWork('mine', vein).done) mined++;
    }
    expect(mined).toBe(sim.config.playerCarryCap);
    expect(sim.playerWork('mine', 5)).toMatchObject({ ok: false, reason: 'pack full' });
    expectHonest(sim);
  });
});

// ------------------------------------------------------------------ determinism + save/load

describe('village sim: determinism and save / load', () => {
  it('same seed -> identical run; different seed -> different run', () => {
    const a = createVillageSim({ seed: 7 }), b = createVillageSim({ seed: 7 }), c = createVillageSim({ seed: 8 });
    expect(a.hash()).toBe(b.hash());
    a.tick(3 * DAY);
    for (let i = 0; i < 3 * DAY; i += 97) b.tick(Math.min(97, 3 * DAY - i)); // chunking must not matter
    c.tick(3 * DAY);
    expect(a.state.minute).toBe(b.state.minute);
    expect(a.hash()).toBe(b.hash());
    expect(a.hash()).not.toBe(c.hash());
    expect(a.hash()).toMatch(/^[0-9a-f]{16}$/);
  });

  it('serialize -> restore mid-run -> identical hash at the end', () => {
    const a = createVillageSim({ seed: 5, config: { travelScale: 1.5 } });
    a.tick(2000);
    a.report({ type: 'damage', prefabId: 3, name: 'Harvest Barn', kind: 'structure', x: 115, z: 176, missing: 700, place: 'barn' });
    a.report({ type: 'witness', crime: 'vandalism', x: 115, z: 176 });
    a.state.villagers[0].embodied = true;
    a.playerTakeJob('mine');
    a.playerWork('mine', 1);
    a.tick(25); // mid-travel, mid-job, mid-swing
    const json = a.serialize();
    const b = restoreVillageSim(json);
    expect(b.hash()).toBe(a.hash());
    expect(b.config.travelScale).toBe(1.5);
    expect(b.state.villagers[0].embodied).toBe(true);
    expect(b.serialize()).toBe(json);
    a.tick(3000);
    b.tick(3000);
    expect(b.hash()).toBe(a.hash());
    expect(b.snapshot()).toEqual(a.snapshot());
    expectHonest(b);
    expect(() => restoreVillageSim('{"nope":1}')).toThrow();
  });

  it('the event queue is capped so a headless soak cannot grow without bound', () => {
    const sim = createVillageSim({ seed: 1, config: { eventCap: 500 } });
    sim.tick(3 * DAY);
    const ev = sim.drainEvents();
    expect(ev.length).toBeGreaterThan(0);
    expect(ev.length).toBeLessThanOrEqual(1000);
    expect(sim.drainEvents()).toEqual([]);
  });

  it('snapshot gives the ledger panel everything it needs', () => {
    const sim = createVillageSim({ seed: 1 });
    runTo(sim, 11 * 60);
    const s = sim.snapshot();
    expect(s.day).toBe(1);
    expect(s.clock).toBe('11:00');
    expect(s.minuteOfDay).toBe(660);
    expect(s.goods.map((g) => g.good)).toEqual([...GOODS]);
    expect(s.coinTotal).toBe(s.coinExpected);
    expect(s.treasury + s.walletsTotal + s.playerCoin).toBe(436);
    expect(s.goodsBalanced).toBe(true);
    expect(s.villagers.length).toBe(17);
    for (const v of s.villagers) {
      expect(v.action.length).toBeGreaterThan(0);
      expect(v.location.length).toBeGreaterThan(0);
    }
    const labels = new Set<string>();
    for (let i = 0; i < 600; i++) {
      sim.tick(1);
      for (const v of sim.snapshot().villagers) labels.add(v.action.replace(/\d+/g, '#'));
    }
    expect([...labels].some((l) => /^Hauling # grain → Harvest Barn$/.test(l)), [...labels].join(' | ')).toBe(true);
    expect([...labels]).toEqual(expect.arrayContaining(['Baking bread', 'Smelting iron', 'On patrol', 'Paying wages', 'Eating']));
  });

  it('events cover what the 3D view must draw', () => {
    const sim = createVillageSim({ seed: 1 });
    sim.tick(DAY);
    const types = new Set(sim.drainEvents().map((e) => e.type));
    for (const t of ['travel', 'activity', 'nodeChanged', 'stockChanged', 'dayStarted', 'wagesPaid', 'ordersIssued', 'surplusBanked']) {
      expect(types.has(t as SimEvent['type']), `event ${t}`).toBe(true);
    }
  });
});

// ------------------------------------------------------------------ soaks

/** Plan §3.5: banked surplus a healthy village must reach in 100 days. */
const THRESHOLDS: Partial<Record<Good, number>> = { grain: 1500, bread: 600, wood: 800, ore: 150, iron: 80, tools: 50 };
const SOAK_DAYS = 100;

interface SoakHooks {
  /** Called at the start of each simulated day (05:30); may tick the sim itself, up to one day. */
  day?: (sim: VillageSim, day: number) => void;
  /** Stress soaks disturb the routine on purpose: bread still reaches every table, but timings slip. */
  stress?: boolean;
}

function soak(sim: VillageSim, factor: number, hooks: SoakHooks = {}): VillageSim {
  const S = sim.state, cfg = sim.config;
  const half: Partial<Record<Good, number>> = {};
  const meals = S.villagers.map(() => 0);
  const productive = S.villagers.map(() => 0);
  for (let d = 1; d <= SOAK_DAYS; d++) {
    const dayEnd = S.minute + DAY;
    if (hooks.day) hooks.day(sim, d);
    expect(S.minute).toBeLessThanOrEqual(dayEnd);
    sim.tick(dayEnd - S.minute);
    sim.drainEvents();

    // Invariants, every day.
    expectHonest(sim, `day ${d}`);
    for (let i = 0; i < S.villagers.length; i++) {
      const v = S.villagers[i];
      // Liveness: everyone ate, did something, and nobody is frozen in place or on the road.
      expect(v.mealsEaten, `${v.name} ate on day ${d}`).toBeGreaterThan(meals[i]);
      expect(S.minute - v.lastChange, `${v.name} changed activity on day ${d}`).toBeLessThan(DAY);
      if (v.travel) expect(S.minute, `${v.name} past a travel deadline`).toBeLessThanOrEqual(v.travel.deadline);
      if (d % 5 === 0) {
        expect(v.productive, `${v.name} got work done by day ${d}`).toBeGreaterThan(productive[i]);
        productive[i] = v.productive;
      }
      expect(v.hunger, `${v.name} is not starving on day ${d}`).toBeLessThan(cfg.hungerStarving);
      meals[i] = v.mealsEaten;
    }
    for (const j of S.jobs) expect(S.minute - j.openedAt, `job ${j.name} too old`).toBeLessThan(cfg.jobMaxAgeMin);
    if (d === SOAK_DAYS / 2) for (const g of GOODS) half[g] = S.surplus[g];
  }
  for (const g of GOODS) {
    const need = THRESHOLDS[g];
    if (need === undefined) continue;
    expect(S.surplus[g], `banked ${g} after ${SOAK_DAYS} days`).toBeGreaterThanOrEqual(need * factor);
    // Steady state: the second 50 days bank at least 80 % of what the first 50 did.
    const first = half[g]!, second = S.surplus[g] - first;
    expect(second, `${g}: second half ${second} vs first half ${first}`).toBeGreaterThanOrEqual(0.8 * first);
  }
  expect(S.stats.ordersByChief + S.stats.ordersAuto).toBe(SOAK_DAYS);
  expect(S.stats.bankedByScribe + S.stats.bankedAuto).toBe(SOAK_DAYS);
  expect(S.stats.maxJobAgeMin).toBeLessThan(cfg.jobMaxAgeMin + 1);
  if (!hooks.stress) {
    expect(S.stats.reliefMeals, 'nobody needed relief bread').toBe(0);
    expect(S.stats.starvingMinutes).toBe(0);
    expect(S.stats.maxHunger).toBeLessThan(cfg.hungerUrgent);
    expect(S.stats.forcedArrivals).toBe(0);
    expect(S.stats.ordersAuto).toBe(0);
    expect(S.stats.bankedAuto).toBe(0);
    expect(S.stats.meals).toBeGreaterThanOrEqual(17 * 2 * SOAK_DAYS);
    expect(S.villagers.every((v) => v.owedWages === 0)).toBe(true);
  }
  return sim;
}

describe('village sim: 100-day surplus soak', () => {
  for (const seed of [1, 2, 3]) {
    it(`seed ${seed}: positive surplus of every good, coin + goods conserved, nobody stuck`, () => {
      const sim = soak(createVillageSim({ seed }), 1);
      // The books: wage 6 = bread 4 + tax 2, so the treasury holds steady without any outside income.
      expect(sim.state.treasury).toBeGreaterThanOrEqual(250);
      expect(sim.state.treasury).toBeLessThanOrEqual(350);
      expect(sim.state.jobs.length).toBe(0);
    });
  }
});

describe('village sim: stress soaks (half the surplus is still required)', () => {
  it('(a) every walk takes twice as long', () => {
    soak(createVillageSim({ seed: 1, config: { travelScale: 2 } }), 0.5, { stress: true });
  });

  it('(b) a vandal wrecks something every day', () => {
    const places = ['bakery', 'forge', 'inn', 'barn', 'hall', 'teahouse', 'farmstead', 'lodge', 'bunkhouse'] as const;
    const sim = createVillageSim({ seed: 2 });
    let ko = 0;
    soak(sim, 0.5, {
      stress: true,
      day(s, d) {
        const S = s.state, L = s.layout;
        s.tick(270); // 10:00 — smash a building (every third day badly enough to shut it)
        const place = places[d % places.length];
        const lp = L.places.find((p) => p.id === place)!;
        s.report({ type: 'placeIntegrity', place, integrity: d % 3 === 0 ? 400 : 800 });
        s.report({ type: 'damage', prefabId: 100 + (d % places.length), name: lp.name, kind: 'structure', x: lp.x, z: lp.z - 2, missing: 300 + (d % 7) * 150, place });
        s.report({ type: 'witness', crime: 'vandalism', x: lp.x, z: lp.z, vid: d % 17 });
        s.tick(180); // 13:00 — trample a field, fell a tree, crack a vein, block a road
        s.report({ type: 'nodeDamaged', kind: 'plot', id: d % S.plots.length });
        s.report({ type: 'nodeDamaged', kind: 'tree', id: (d * 7) % S.trees.length });
        s.report({ type: 'nodeDamaged', kind: 'vein', id: d % S.veins.length, remaining: 2 });
        const walker = S.villagers.find((v) => v.travel !== null);
        if (walker) s.report({ type: 'pathBlocked', vid: walker.id, x: 128, z: 160 + (d % 20) });
        s.tick(120); // 15:00 — knock somebody out
        const victim = S.villagers[(d * 5) % S.villagers.length];
        s.report({ type: 'witness', crime: 'assault', x: victim.pos.x, z: victim.pos.z });
        s.report({ type: 'villagerHit', vid: victim.id, dmg: 150 });
        if (victim.koMinutes > 0) ko++;
        s.tick(480); // 23:00 — dig up the street while everyone sleeps
        s.report({ type: 'damage', prefabId: 200 + (d % 4), name: 'Street paving', kind: 'ground', x: 128, z: 150, missing: 240 });
      },
    });
    const st = sim.state.stats;
    expect(ko).toBeGreaterThan(80);
    expect(st.jobsOpened).toBeGreaterThan(250);
    expect(st.jobsClosed).toBeGreaterThanOrEqual(st.jobsOpened - 2);
    expect(st.forcedRepairs, 'builders, not the backstop, did the repairs').toBeLessThan(st.jobsClosed * 0.1);
    expect(sim.state.audit.consumed.wood).toBeGreaterThan(2500);
  });

  it('(e) raids every few days AND an alarm every day: the village bends, the books hold', () => {
    const sim = createVillageSim({ seed: 2 });
    const S = sim.state;
    let liveRaids = 0, hostileDays = 0, maxStolen = 0, lastSeen = 0;
    /** Every other raid is fought in the open (a live raid the 3D world resolves). */
    const fight = (s: VillageSim) => {
      const raid = s.state.cave.raid;
      if (!raid || raid.live || raid.id % 2 !== 0) return;
      s.report({ type: 'raidLive', id: raid.id });
      // Two raiders reach the bin, one sack is won back, and the whole pack is cut down.
      const a = s.raidSteal();
      s.raidSteal();
      s.raidRecover(raid.target, a.bread, a.grain);
      for (let i = 0; i < raid.goblins + raid.slimes; i++) s.monsterSlain({ kind: i < raid.goblins ? 'goblin' : 'slime', raid: true, byPlayer: i % 2 === 0 });
      s.report({ type: 'raidOver', id: raid.id });
      liveRaids++;
    };
    soak(sim, 0.5, {
      stress: true,
      day(s, d) {
        s.tick(20); // 05:50 — a dawn pack is on the road
        fight(s);
        s.tick(220); // 09:30 — somebody saw the player smash a wall; the guards investigate
        const lp = s.layout.places[d % s.layout.places.length];
        s.report({ type: 'witness', crime: 'vandalism', x: lp.x, z: lp.z, vid: d % 17 });
        if (d % 2 === 0) {
          // ...and every other day it turns into a street fight the guards have to chase down.
          s.report({ type: 'witness', crime: 'assault', x: lp.x, z: lp.z });
          s.report({ type: 'witness', crime: 'vandalism', x: lp.x, z: lp.z });
          s.report({ type: 'crimeHold', minutes: 40 });
          if (s.state.crime.level === 'hostile') hostileDays++;
          s.report({ type: 'villagerHit', vid: (d * 3) % 17, dmg: 45 });
        }
        s.tick(610); // 19:40 — a dusk pack is on the road
        fight(s);
        const last = s.state.cave.last;
        if (last && last.id !== lastSeen) {
          lastSeen = last.id;
          maxStolen = Math.max(maxStolen, last.stolen);
        }
      },
    });
    // Raids really happened, all through the hundred days, and some of them got through.
    const C = S.cave;
    expect(C.raids).toBeGreaterThanOrEqual(33);
    expect(C.raids).toBeLessThanOrEqual(50);
    expect(C.raidsRepelled).toBeGreaterThan(0);
    expect(C.raids - C.raidsRepelled, 'raids that carried food off').toBeGreaterThan(10);
    expect(liveRaids).toBeGreaterThanOrEqual(12);
    expect(hostileDays).toBe(50);
    expect(S.crime.incidents).toBe(200);
    // Stolen food left the books honestly: stock + stolen still adds up (expectHonest ran daily).
    const stolen = S.audit.stolen.bread + S.audit.stolen.grain;
    expect(stolen).toBeGreaterThan(100);
    expect(stolen).toBe(S.stats.stolenFood);
    expect(maxStolen).toBeGreaterThan(0);
    expect(maxStolen).toBeLessThanOrEqual(5 * sim.config.raidStealPer);
    // Resilient: nobody starved, bread was still banked, every coin is where it should be.
    expect(S.stats.starvingMinutes).toBe(0);
    expect(S.stats.shelterMinutes).toBeGreaterThan(0);
    expect(coinTotal(S)).toBe(436);
    expect(S.player.xp).toBeGreaterThan(0);
    expect(S.player.standing).toBeGreaterThan(0);
  });

  it('(c) the Chief and the Scribe have bodies that never report arriving', () => {
    const sim = createVillageSim({ seed: 3 });
    sim.state.villagers[0].embodied = true;
    sim.state.villagers[1].embodied = true;
    soak(sim, 0.5, { stress: true });
    const st = sim.state.stats;
    expect(st.forcedArrivals).toBeGreaterThan(300); // every one of their walks ended at its deadline
    expect(st.wagesPaid).toBeGreaterThan(17 * 6 * SOAK_DAYS * 0.9);
  });

  it('(d) the player works a different job every day and collects the pay', () => {
    const sim = createVillageSim({ seed: 1 });
    const jobs = ['farm', 'chop', 'mine', 'repair', 'patrol'] as const;
    let earnedDays = 0, breadBought = 0;
    soak(sim, 0.5, {
      stress: true,
      day(s, d) {
        const S = s.state, cfg = s.config;
        s.tick(210); // 09:00
        const job = jobs[d % jobs.length];
        const before = S.player.earnedTotal;
        s.playerTakeJob(job);
        if (job === 'farm') {
          for (const p of S.plots) {
            if (p.state === 'ripe') for (let i = 0; i < cfg.swingsHarvest; i++) s.playerWork('harvest', p.id);
            if (p.state === 'fallow') for (let i = 0; i < cfg.swingsSow; i++) s.playerWork('sow', p.id);
            if (S.player.carry.grain + cfg.harvestYield > cfg.playerCarryCap) break;
          }
        } else if (job === 'chop') {
          let felled = 0;
          for (const t of S.trees) {
            if (felled >= 3 || t.state !== 'mature' || t.claimedBy !== -1) continue;
            for (let i = 0; i < 8; i++) if (s.playerWork('chop', t.id).done) break;
            felled++;
          }
        } else if (job === 'mine') {
          for (let i = 0; i < 16; i++) s.playerWork('mine', (d + (i >> 2)) % S.veins.length);
        } else if (job === 'repair') {
          s.playerRepaired(240);
        } else {
          for (let lap = 0; lap < 2; lap++) for (let i = 0; i < s.layout.patrol.length; i++) s.playerPatrolReached(i);
        }
        s.tick(60);
        s.playerTurnInGoods();
        s.playerCollectPay();
        if (S.player.earnedTotal > before) earnedDays++;
        if (s.playerBuyBread()) breadBought++;
        expect(coinTotal(S)).toBe(s.coinExpected);
        expect(S.player.owedToPlayer).toBeGreaterThanOrEqual(0);
      },
    });
    const P = sim.state.player;
    expect(earnedDays).toBeGreaterThan(90);
    expect(breadBought).toBeGreaterThan(90);
    expect(P.earnedTotal).toBeGreaterThan(400);
    expect(P.coin + P.owedToPlayer).toBe(P.earnedTotal - breadBought * sim.config.breadPrice);
    // A player who hoards drains the purse, but never the villagers' wages: the treasury keeps a
    // day of wages back and writes the player an IOU for the rest.
    expect(P.coin).toBeLessThanOrEqual(sim.coinExpected - sim.config.playerPayReserve);
    expect(P.owedToPlayer).toBeGreaterThan(0);
    expect(sim.state.villagers.every((v) => v.owedWages === 0), 'villagers are still paid').toBe(true);
    expect(sim.state.stats.wagesPaid).toBe(17 * sim.config.wage * SOAK_DAYS);
    expect(sim.state.stats.reliefMeals).toBeLessThan(60);
    expect(sim.state.stats.starvingMinutes).toBe(0);
    expect(sim.state.taxRate).toBe(3);
    expect(P.patrolLoops).toBe(40);
  });
});
