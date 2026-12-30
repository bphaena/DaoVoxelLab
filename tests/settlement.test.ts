/**
 * Settlement-ready VillageSim (Phase 2 Step 1, plan §6.2 - §6.4).
 *
 * A village is now one settlement of a realm: any cast, any layout, an optional cave, and exactly
 * four doors in or out (coinIn / coinOut / tradeIn / tradeOut) plus the player's purse. This file
 * proves those additions; the standalone Emerald Hollow village is proven unchanged by the
 * suites that predate it (`villageSim`, `cave`, `justice`, ...), which pass without edits.
 */
import { describe, expect, it } from 'vitest';
import {
  CAST, CAVE_MOUTH, DAY, EMERALD_HOLLOW_CAST, GOODS, anyNegative, auditGoods, coinTotal, createVillageSim, defaultConfig,
  defaultLayout, emptyPurse, harvestYieldOf, reserveOf, restoreVillageSim, restoreVillageSimFromSave,
} from '../src/sim';
import type { CastSpec, Good, VillageSim } from '../src/sim';

/** Local identities of a settlement: coin = founding coin + net inflow, goods audit all zeros, nothing negative. */
function expectHonest(sim: VillageSim, label = ''): void {
  expect(coinTotal(sim.state), `coin identity ${label}`).toBe(sim.coinExpected + sim.state.audit.coinNet);
  const drift = auditGoods(sim.state);
  for (const g of GOODS) expect(drift[g], `goods audit: ${g} ${label}`).toBe(0);
  expect(anyNegative(sim.state), `negative bin ${label}`).toBe(false);
}

/** 16 villagers, a different mix from Emerald Hollow's 17: one farmer fewer, one miner more, two guards. */
const SIXTEEN: CastSpec[] = [
  { name: 'Headwoman Ru', role: 'chief', shift: 'day', home: 'hall', work: 'hall' },
  { name: 'Clerk Pei', role: 'scribe', shift: 'day', home: 'scripture', work: 'hall' },
  { name: 'Baker Lin', role: 'baker', shift: 'day', home: 'bakery', work: 'bakery' },
  { name: 'Smith Gao', role: 'blacksmith', shift: 'day', home: 'forge', work: 'forge' },
  { name: 'Hostess Qin', role: 'innkeeper', shift: 'late', home: 'inn', work: 'inn' },
  { name: 'Farmer Hua', role: 'farmer', shift: 'day', home: 'farmstead', work: 'farm' },
  { name: 'Farmer He', role: 'farmer', shift: 'day', home: 'farmstead', work: 'farm' },
  { name: 'Cutter Song', role: 'woodcutter', shift: 'day', home: 'lodge', work: 'woods' },
  { name: 'Cutter Bo', role: 'woodcutter', shift: 'day', home: 'lodge', work: 'woods' },
  { name: 'Miner Kang', role: 'miner', shift: 'day', home: 'bunkhouse', work: 'mine' },
  { name: 'Miner Du', role: 'miner', shift: 'day', home: 'bunkhouse', work: 'mine' },
  { name: 'Miner Xue', role: 'miner', shift: 'day', home: 'bunkhouse', work: 'mine' },
  { name: 'Builder Ning', role: 'builder', shift: 'day', home: 'bunkhouse', work: 'plaza' },
  { name: 'Builder Yao', role: 'builder', shift: 'day', home: 'bunkhouse', work: 'plaza' },
  { name: 'Guard Fang', role: 'guard', shift: 'day', home: 'barracks', work: 'guardpost' },
  { name: 'Guard Mo', role: 'guard', shift: 'night', home: 'barracks', work: 'guardpost' },
];

function runDays(sim: VillageSim, days: number, each?: (day: number) => void): void {
  for (let d = 1; d <= days; d++) {
    sim.tick(DAY);
    sim.drainEvents();
    if (each) each(d);
  }
}

// ------------------------------------------------------------------ defaults are untouched

describe('settlement: the standalone village keeps its defaults', () => {
  it('is settlement 0, Emerald Hollow, with a cave, 17 villagers and 436 coin', () => {
    const sim = createVillageSim({ seed: 1 });
    expect(sim.id).toBe(0);
    expect(sim.name).toBe('Emerald Hollow');
    expect(sim.features).toEqual({ cave: true });
    expect(CAST).toBe(EMERALD_HOLLOW_CAST);
    expect(sim.state.villagers.length).toBe(17);
    expect(sim.coinExpected).toBe(436);
    expect(sim.config.playerPayReserve).toBe(102);
    expect(sim.config.depletedVeins).toEqual([]);
    expect(sim.config.forgeDrawsBarnIron).toBe(false);
    expect(sim.state.modifiers).toEqual({ harvestMult: 1, reserveMult: 1 });
    expect(sim.state.audit.coinNet).toBe(0);
    expect(sim.state.veins.every((v) => v.ore === sim.config.veinCap)).toBe(true);
    expect(sim.state.cave.chambers.length).toBe(3);
    const snap = sim.snapshot();
    expect(snap.settlement).toEqual({ id: 0, name: 'Emerald Hollow' });
    expect(snap.coinNet).toBe(0);
    expect(snap.coinBalanced).toBe(true);
    expect(snap.cave.present).toBe(true);
  });

  it('the layout carries its bounds, gate road, cave mouth, raid targets and caravan yard', () => {
    const L = defaultLayout();
    expect(L.bounds).toEqual({ x0: 0, z0: 0, x1: 255, z1: 255 });
    expect(L.gateRoad).toEqual({ x: 128, z: 186 });
    expect(L.caveMouth).toEqual(CAVE_MOUTH);
    expect(L.raidTargets).toEqual(['barn', 'bakery']);
    const yard = L.caravanYard!;
    expect(yard.prefab).toEqual({ id: 'stable_cart_shed', rot: 1 });
    const overlaps = (a: { x0: number; z0: number; x1: number; z1: number }, pad: number) =>
      a.x0 - pad <= yard.rect.x1 && yard.rect.x0 - pad <= a.x1 && a.z0 - pad <= yard.rect.z1 && yard.rect.z0 - pad <= a.z1;
    for (const p of L.places) if (p.rect) expect(overlaps(p.rect, 3), `yard vs ${p.name}`).toBe(false);
    for (const p of L.plots) expect(overlaps(p.rect, 1), `yard vs plot ${p.id}`).toBe(false);
    for (const t of L.trees) expect(overlaps({ x0: t.x, z0: t.z, x1: t.x, z1: t.z }, 1), `yard vs tree ${t.id}`).toBe(false);
    for (const p of L.places) expect(overlaps({ x0: p.x, z0: p.z, x1: p.x, z1: p.z }, 0), `yard vs ${p.name} arrival point`).toBe(false);
    // Inside the settlement, and its arch opens onto the South Road (x 125..131).
    expect(yard.rect.x0).toBeGreaterThan(131);
    expect(yard.x).toBeGreaterThan(131);
    expect(yard.x).toBeLessThan(yard.rect.x0);
    expect(yard.rect.z1).toBeLessThanOrEqual(L.bounds.z1);
  });

  it('a pay reserve given explicitly is kept; otherwise it follows cast x wage', () => {
    expect(createVillageSim({ config: { playerPayReserve: 40 } }).config.playerPayReserve).toBe(40);
    expect(createVillageSim({ cast: SIXTEEN }).config.playerPayReserve).toBe(16 * 6);
    expect(createVillageSim({ cast: SIXTEEN, config: { wage: 5 } }).config.playerPayReserve).toBe(80);
  });
});

// ------------------------------------------------------------------ any cast

describe('settlement: a cast of any size', () => {
  it('a 16-villager town with a different role mix balances for 30 days', () => {
    const sim = createVillageSim({ seed: 5, cast: SIXTEEN, id: 3, name: 'Sixteen Wells' });
    const S = sim.state, cfg = sim.config;
    expect(S.villagers.length).toBe(16);
    expect(S.villagers.map((v) => v.name)).toEqual(SIXTEEN.map((c) => c.name));
    expect(sim.coinExpected).toBe(cfg.treasuryStart + 16 * cfg.walletStart);
    expect(S.office.holder).toBe(0);
    expect(sim.snapshot().settlement).toEqual({ id: 3, name: 'Sixteen Wells' });
    const meals = S.villagers.map(() => 0);
    runDays(sim, 30, (d) => {
      expectHonest(sim, `day ${d}`);
      for (let i = 0; i < S.villagers.length; i++) {
        const v = S.villagers[i];
        expect(v.mealsEaten, `${v.name} ate on day ${d}`).toBeGreaterThan(meals[i]);
        meals[i] = v.mealsEaten;
        expect(v.hunger, `${v.name} is not starving on day ${d}`).toBeLessThan(cfg.hungerStarving);
        expect(S.minute - v.lastChange, `${v.name} changed activity on day ${d}`).toBeLessThan(DAY);
        if (v.travel) expect(S.minute, `${v.name} past a travel deadline`).toBeLessThanOrEqual(v.travel.deadline);
      }
      for (const j of S.jobs) expect(S.minute - j.openedAt, `job ${j.name} too old`).toBeLessThan(cfg.jobMaxAgeMin);
    });
    expect(S.audit.coinNet).toBe(0);
    expect(S.stats.reliefMeals).toBe(0);
    expect(S.treasury).toBeGreaterThanOrEqual(16 * cfg.wage);
    expect(S.audit.produced.grain).toBeGreaterThan(0);
    expect(S.audit.produced.tools).toBeGreaterThan(0);
  });

  it('is deterministic and survives save / load with its identity', () => {
    const a = createVillageSim({ seed: 9, cast: SIXTEEN, id: 2, name: 'Sixteen Wells', features: { cave: false } });
    const b = createVillageSim({ seed: 9, cast: SIXTEEN, id: 2, name: 'Sixteen Wells', features: { cave: false } });
    a.tick(3 * DAY + 77);
    b.tick(3 * DAY + 77);
    expect(a.hash()).toBe(b.hash());
    const c = restoreVillageSim(a.serialize());
    expect(c.id).toBe(2);
    expect(c.name).toBe('Sixteen Wells');
    expect(c.features).toEqual({ cave: false });
    expect(c.coinExpected).toBe(a.coinExpected);
    const d = restoreVillageSimFromSave(JSON.parse(JSON.stringify(a.toSave())));
    a.tick(2 * DAY);
    c.tick(2 * DAY);
    d.tick(2 * DAY);
    expect(c.hash()).toBe(a.hash());
    expect(d.hash()).toBe(a.hash());
  });

  it('rejects a cast that names a place the layout does not have', () => {
    const bad = SIXTEEN.map((c) => ({ ...c }));
    (bad[0] as { home: string }).home = 'nowhere';
    expect(() => createVillageSim({ cast: bad })).toThrow();
    expect(() => createVillageSim({ cast: [] })).toThrow();
  });
});

// ------------------------------------------------------------------ old saves

describe('settlement: saves from before the realm still load', () => {
  it('a save without coinNet / trade audit / modifiers / new config loads and runs identically', () => {
    const a = createVillageSim({ seed: 4 });
    a.tick(2 * DAY + 300);
    const old = JSON.parse(a.serialize());
    delete old.meta;
    delete old.state.audit.coinNet;
    delete old.state.audit.tradeIn;
    delete old.state.audit.tradeOut;
    delete old.state.modifiers;
    delete old.config.depletedVeins;
    delete old.config.forgeDrawsBarnIron;
    const b = restoreVillageSim(JSON.stringify(old));
    expect(b.id).toBe(0);
    expect(b.name).toBe('Emerald Hollow');
    expect(b.features).toEqual({ cave: true });
    expect(b.hash()).toBe(a.hash());
    a.tick(3 * DAY);
    b.tick(3 * DAY);
    expect(b.hash()).toBe(a.hash());
    expectHonest(b, 'migrated save');
  });

  it('a custom layout saved without bounds gets them on load', () => {
    const layout = JSON.parse(JSON.stringify(defaultLayout()));
    const a = createVillageSim({ seed: 2, layout });
    const old = JSON.parse(a.serialize());
    delete old.layout.bounds;
    delete old.layout.gateRoad;
    const b = restoreVillageSim(JSON.stringify(old));
    expect(b.layout.bounds.x0).toBeLessThan(b.layout.bounds.x1);
    expect(b.layout.gateRoad).toEqual({ x: 128, z: 181 });
    b.tick(DAY);
    expectHonest(b);
  });
});

// ------------------------------------------------------------------ the four doors

describe('settlement: external primitives', () => {
  it('coinOut / coinIn move the treasury and audit.coinNet together', () => {
    const sim = createVillageSim({ seed: 1 });
    const S = sim.state;
    expect(sim.coinOut(60, 'charter')).toBe(60);
    expect(S.treasury).toBe(240);
    expect(S.audit.coinNet).toBe(-60);
    expectHonest(sim, 'after coinOut');
    expect(sim.coinIn(85, 'dividend')).toBe(85);
    expect(S.treasury).toBe(325);
    expect(S.audit.coinNet).toBe(25);
    expectHonest(sim, 'after coinIn');
    // Clamped to what the treasury holds; fractions and nonsense move nothing.
    expect(sim.coinOut(10_000, 'too much')).toBe(325);
    expect(S.treasury).toBe(0);
    expect(sim.coinOut(5, 'empty')).toBe(0);
    expect(sim.coinOut(-5, 'negative')).toBe(0);
    expect(sim.coinIn(-5, 'negative')).toBe(0);
    expect(sim.coinIn(Number.NaN, 'nan')).toBe(0);
    expect(sim.coinIn(7.9, 'fraction')).toBe(7);
    expect(S.audit.coinNet).toBe(-300 + 7);
    expectHonest(sim, 'after clamps');
  });

  it('tradeOut draws banked surplus first, then barn stock above the reserve, never the reserve', () => {
    const sim = createVillageSim({ seed: 1 });
    const S = sim.state, barn = S.places.barn.bin;
    // Nothing banked yet and the barn sits at its reserve: nothing is for sale.
    expect(sim.tradeAvailable('grain')).toBe(0);
    expect(sim.tradeOut('grain', 12)).toBe(0);
    sim.tick(2 * DAY);
    const banked = S.surplus.grain;
    expect(banked).toBeGreaterThan(24);
    const barnBefore = barn.grain;
    expect(sim.tradeOut('grain', 24)).toBe(24);
    expect(S.surplus.grain).toBe(banked - 24);
    expect(barn.grain).toBe(barnBefore);
    expect(S.audit.tradeOut.grain).toBe(24);
    expectHonest(sim, 'after tradeOut from surplus');
    // Ask for everything: the surplus empties, the barn keeps its reserve.
    const avail = sim.tradeAvailable('grain');
    const above = Math.max(0, barn.grain - reserveOf(S, sim.config, 'grain'));
    expect(avail).toBe(S.surplus.grain + above);
    expect(sim.tradeOut('grain', 1_000_000)).toBe(avail);
    expect(S.surplus.grain).toBe(0);
    expect(barn.grain).toBe(barnBefore - above);
    expect(barn.grain).toBeGreaterThanOrEqual(Math.min(barnBefore, reserveOf(S, sim.config, 'grain')));
    expect(sim.tradeOut('grain', 12)).toBe(0);
    expect(sim.tradeOut('grain', -3)).toBe(0);
    expectHonest(sim, 'after draining');
  });

  it('tradeIn lands in the barn and is counted', () => {
    const sim = createVillageSim({ seed: 1 });
    const S = sim.state, before = S.places.barn.bin.tools;
    expect(sim.tradeIn('tools', 4)).toBe(4);
    expect(S.places.barn.bin.tools).toBe(before + 4);
    expect(S.audit.tradeIn.tools).toBe(4);
    expect(sim.tradeIn('tools', 0)).toBe(0);
    expect(sim.tradeIn('tools', -2)).toBe(0);
    expectHonest(sim, 'after tradeIn');
    expect(sim.snapshot().tradeIn.tools).toBe(4);
  });

  it('30 days of daily trade through the doors: local identity holds and goods never drift', () => {
    const sim = createVillageSim({ seed: 3 });
    const S = sim.state;
    let outside = 0;
    const cargo: Record<Good, number> = { grain: 0, bread: 0, wood: 0, ore: 0, iron: 0, tools: 0, shards: 0 };
    runDays(sim, 30, (d) => {
      // A caravan in miniature: buy a few lots of whatever is banked, sell a little iron, pay and be paid.
      for (const g of ['grain', 'bread', 'wood'] as Good[]) cargo[g] += sim.tradeOut(g, 12 * (1 + (d % 3)));
      outside -= sim.coinIn(9 + (d % 4), 'sale');
      if (d % 2 === 0) {
        cargo.iron -= sim.tradeIn('iron', 4);
        outside += sim.coinOut(20, 'purchase');
      }
      expectHonest(sim, `day ${d}`);
      expect(S.audit.coinNet, `coinNet day ${d}`).toBe(-outside);
      for (const g of GOODS) expect(S.audit.tradeOut[g] - S.audit.tradeIn[g], `net ${g} out day ${d}`).toBe(cargo[g]);
    });
    expect(S.audit.tradeOut.grain).toBeGreaterThan(100);
    expect(S.audit.tradeIn.iron).toBe(60);
    const snap = sim.snapshot();
    expect(snap.coinBalanced).toBe(true);
    expect(snap.goodsBalanced).toBe(true);
    expect(snap.coinNet).toBe(S.audit.coinNet);
  });
});

// ------------------------------------------------------------------ the player's purse

describe('settlement: the player crosses between towns', () => {
  it('playerLeave then playerEnter on another sim conserves coin, loot and progress', () => {
    const a = createVillageSim({ seed: 1 });
    const b = createVillageSim({ seed: 2, cast: SIXTEEN, id: 1, name: 'Sixteen Wells', features: { cave: false } });
    // Earn in A: coin from the treasury (closed loop), drops and XP from the cave.
    a.transfer(-2, -1, 37, 'test wage');
    a.playerLoot({ ore: 5, shards: 3, cores: 1 });
    a.monsterSlain({ kind: 'goblin', chamber: 'camp', byPlayer: true });
    a.monsterSlain({ kind: 'goblin', chamber: 'camp', byPlayer: true });
    const PA = a.state.player;
    PA.swordTier = 2;
    PA.skills[1] = true;
    PA.standing = 9;
    a.playerTakeJob('farm');
    const before = { coin: PA.coin, xp: PA.xp, kills: PA.kills, loot: { ...PA.loot } };
    expect(before.coin).toBe(37);
    expect(before.xp).toBeGreaterThan(0);
    const sum = coinTotal(a.state) + coinTotal(b.state);

    const purse = a.playerLeave();
    expect(purse).toEqual({ coin: 37, loot: before.loot, xp: before.xp, skills: [false, true, false], swordTier: 2, kills: 2 });
    expect(PA.coin).toBe(0);
    expect(PA.loot).toEqual({ ore: 0, shards: 0, cores: 0 });
    expect(PA.xp).toBe(0);
    expect(PA.swordTier).toBe(0);
    expect(PA.skills).toEqual([false, false, false]);
    expect(PA.kills).toBe(0);
    // What belongs to the town stays in the town.
    expect(PA.standing).toBe(9);
    expect(PA.job).toBe(null);
    expect(a.state.audit.coinNet).toBe(-37);
    expectHonest(a, 'A after leaving');
    // In between, the purse is the only place the coin exists.
    expect(coinTotal(a.state) + coinTotal(b.state) + purse.coin).toBe(sum);

    b.playerEnter(purse);
    const PB = b.state.player;
    expect(PB.coin).toBe(37);
    expect(PB.loot).toEqual(before.loot);
    expect(PB.xp).toBe(before.xp);
    expect(PB.kills).toBe(2);
    expect(PB.swordTier).toBe(2);
    expect(PB.skills).toEqual([false, true, false]);
    expect(PB.standing).toBe(0);
    expect(b.state.audit.coinNet).toBe(37);
    expectHonest(b, 'B after entering');
    expect(coinTotal(a.state) + coinTotal(b.state)).toBe(sum);
    expect(a.state.audit.coinNet + b.state.audit.coinNet).toBe(0);

    // And back again, after both towns have lived a day: still nothing minted or lost.
    a.tick(DAY);
    b.tick(DAY);
    a.playerEnter(b.playerLeave());
    expect(a.state.player.coin).toBe(37);
    expect(a.state.player.xp).toBe(before.xp);
    expect(a.state.player.standing).toBe(9);
    expect(a.state.audit.coinNet + b.state.audit.coinNet).toBe(0);
    expect(coinTotal(a.state) + coinTotal(b.state)).toBe(sum);
    expectHonest(a, 'A after the return');
    expectHonest(b, 'B after the return');
  });

  it('an empty purse changes nothing', () => {
    const sim = createVillageSim({ seed: 1 });
    const hash = sim.hash();
    sim.playerEnter(emptyPurse());
    expect(sim.hash()).toBe(hash);
    expect(sim.playerLeave()).toEqual(emptyPurse());
    expect(sim.hash()).toBe(hash);
  });
});

// ------------------------------------------------------------------ features.cave

describe('settlement: a town without a cave', () => {
  it('never raids, has no chambers, and a forced raid is refused', () => {
    const sim = createVillageSim({ seed: 1, features: { cave: false } });
    const S = sim.state;
    expect(S.cave.chambers).toEqual([]);
    expect(sim.triggerRaid()).toBe(false);
    let raidEvents = 0;
    for (let d = 1; d <= 30; d++) {
      sim.tick(DAY);
      for (const e of sim.drainEvents()) if (e.type === 'raidStarted' || e.type === 'raidEnded' || e.type === 'caveRespawn') raidEvents++;
      expect(S.cave.raid).toBe(null);
    }
    expect(raidEvents).toBe(0);
    expect(S.cave.raids).toBe(0);
    expect(S.stats.stolenFood).toBe(0);
    expect(S.stats.shelterMinutes).toBe(0);
    const snap = sim.snapshot();
    expect(snap.cave.present).toBe(false);
    expect(snap.cave.nextRaidInMin).toBe(-1);
    expectHonest(sim, 'cave-less town');
    // The same town with its cave does get raided in that time.
    const raided = createVillageSim({ seed: 1 });
    raided.tick(30 * DAY);
    expect(raided.state.cave.raids).toBeGreaterThan(0);
  });

  it('a raid goes for the bins the layout names', () => {
    const layout = { ...defaultLayout(), raidTargets: ['inn' as const] };
    const sim = createVillageSim({ seed: 1, layout });
    expect(sim.triggerRaid()).toBe(true);
    expect(sim.state.cave.raid!.target).toBe('inn');
  });
});

// ------------------------------------------------------------------ depleted veins

describe('settlement: depleted veins', () => {
  it('start empty, never regrow and yield nothing; the live veins carry the mine', () => {
    const sim = createVillageSim({ seed: 1, config: { depletedVeins: [0, 1, 4, 5] } });
    const S = sim.state, cap = sim.config.veinCap;
    expect(S.veins.map((v) => v.ore)).toEqual([0, 0, cap, cap, 0, 0]);
    let depletedClaims = 0;
    for (let d = 1; d <= 20; d++) {
      for (let m = 0; m < DAY; m += 10) {
        sim.tick(10);
        for (const id of [0, 1, 4, 5]) {
          expect(S.veins[id].ore).toBe(0);
          if (S.veins[id].claimedBy !== -1) depletedClaims++;
        }
      }
      sim.drainEvents();
      expectHonest(sim, `day ${d}`);
    }
    expect(depletedClaims).toBe(0);
    // Two live veins regrow 4 ore a day each: far less than six do.
    const full = createVillageSim({ seed: 1 });
    full.tick(20 * DAY);
    expect(S.audit.produced.ore).toBeGreaterThan(60);
    expect(S.audit.produced.ore).toBeLessThanOrEqual(2 * cap + 20 * 8 + 8);
    expect(full.state.audit.produced.ore).toBeGreaterThan(S.audit.produced.ore * 1.5);
    // The player gets nothing from a worked-out face either.
    sim.playerTakeJob('mine');
    expect(sim.playerWork('mine', 0).ok).toBe(false);
  });

  it('with every vein depleted nothing is ever mined', () => {
    const sim = createVillageSim({ seed: 2, config: { depletedVeins: [0, 1, 2, 3, 4, 5] } });
    sim.tick(10 * DAY);
    expect(sim.state.audit.produced.ore).toBe(0);
    expectHonest(sim);
  });
});

// ------------------------------------------------------------------ modifiers

describe('settlement: realm modifiers', () => {
  it('harvestMult scales the harvest recipe, for villagers and for the player', () => {
    const famine = createVillageSim({ seed: 1 });
    const normal = createVillageSim({ seed: 1 });
    const feast = createVillageSim({ seed: 1 });
    famine.setModifiers({ harvestMult: 0.35 });
    feast.setModifiers({ harvestMult: 2 });
    const base = defaultConfig().harvestYield;
    expect(harvestYieldOf(normal.state, normal.config)).toBe(base);
    expect(harvestYieldOf(famine.state, famine.config)).toBe(Math.round(base * 0.35));
    expect(harvestYieldOf(feast.state, feast.config)).toBe(base * 2);
    for (const sim of [famine, normal, feast]) {
      sim.tick(6 * DAY);
      expectHonest(sim);
    }
    const n = normal.state.audit.produced.grain;
    expect(n).toBeGreaterThan(0);
    // Every harvest is a whole multiple of the scaled yield.
    expect(famine.state.audit.produced.grain % Math.round(base * 0.35)).toBe(0);
    expect(feast.state.audit.produced.grain % (base * 2)).toBe(0);
    expect(famine.state.audit.produced.grain).toBeLessThan(n * 0.6);
    expect(feast.state.audit.produced.grain).toBeGreaterThan(n * 1.4);

    // The player's sickle obeys the same recipe.
    const sim = createVillageSim({ seed: 1 });
    sim.setModifiers({ harvestMult: 1.5 }); // 36 grain: still fits the player's 40-unit pack
    const ripe = sim.state.plots.find((p) => p.state === 'ripe')!;
    sim.playerTakeJob('farm');
    let r = sim.playerWork('harvest', ripe.id);
    for (let i = 0; i < 20 && !r.done; i++) r = sim.playerWork('harvest', ripe.id);
    expect(r.reason).toBe(undefined);
    expect(r.gained).toEqual({ good: 'grain', qty: base * 1.5 });
    expectHonest(sim, 'player harvest under a feast');
  });

  it('reserveMult raises the food reserves: more is kept back, less is banked or for sale', () => {
    const sim = createVillageSim({ seed: 1 });
    const S = sim.state, cfg = sim.config;
    sim.tick(3 * DAY);
    expect(reserveOf(S, cfg, 'grain')).toBe(cfg.reserve.grain);
    const before = sim.tradeAvailable('grain');
    expect(before).toBeGreaterThan(0);
    sim.setModifiers({ reserveMult: 1.5 });
    expect(reserveOf(S, cfg, 'grain')).toBe(Math.round(cfg.reserve.grain * 1.5));
    expect(reserveOf(S, cfg, 'bread')).toBe(Math.round(cfg.reserve.bread * 1.5));
    // Only food: the other reserves do not move.
    for (const g of ['wood', 'ore', 'iron', 'tools'] as Good[]) expect(reserveOf(S, cfg, g)).toBe(cfg.reserve[g]);
    expect(sim.snapshot().goods.find((r) => r.good === 'grain')!.reserve).toBe(Math.round(cfg.reserve.grain * 1.5));
    const bankedBefore = S.surplus.grain;
    const barnBefore = S.places.barn.bin.grain;
    sim.tick(DAY);
    // The stock-take banks only what is above the raised reserve.
    if (S.places.barn.bin.grain + (S.surplus.grain - bankedBefore) > barnBefore) {
      expect(S.places.barn.bin.grain).toBeGreaterThan(cfg.reserve.grain);
    }
    expect(S.places.barn.bin.grain).toBeLessThanOrEqual(Math.round(cfg.reserve.grain * 1.5) + 2 * cfg.harvestYield * 3);
    // Missing fields keep their value; back to 1 restores the plain reserve exactly.
    sim.setModifiers({});
    expect(S.modifiers).toEqual({ harvestMult: 1, reserveMult: 1.5 });
    sim.setModifiers({ reserveMult: 1 });
    expect(reserveOf(S, cfg, 'grain')).toBe(cfg.reserve.grain);
    expectHonest(sim);
  });

  it('modifiers are part of the saved state', () => {
    const a = createVillageSim({ seed: 6 });
    a.setModifiers({ harvestMult: 0.35, reserveMult: 1.5 });
    a.tick(DAY);
    const b = restoreVillageSim(a.serialize());
    expect(b.state.modifiers).toEqual({ harvestMult: 0.35, reserveMult: 1.5 });
    a.tick(2 * DAY);
    b.tick(2 * DAY);
    expect(b.hash()).toBe(a.hash());
  });
});

// ------------------------------------------------------------------ imported iron

describe('settlement: a town that imports iron', () => {
  it('with forgeDrawsBarnIron the smith carries barn iron to the forge and makes tools without a mine', () => {
    const none = [0, 1, 2, 3, 4, 5];
    const make = (draw: boolean) => createVillageSim({
      seed: 1,
      config: { depletedVeins: none, forgeDrawsBarnIron: draw, initialForge: { ore: 0, iron: 0 }, initialBarn: { ore: 0, iron: 0 } },
    });
    const off = make(false), on = make(true);
    for (const sim of [off, on]) {
      for (let d = 1; d <= 12; d++) {
        sim.tradeIn('iron', 6); // a caravan's worth, every morning
        sim.tick(DAY);
        sim.drainEvents();
        expectHonest(sim, `day ${d}`);
      }
    }
    // Off (the standalone rule): iron in the barn is never touched, so no tool is ever forged.
    expect(off.state.audit.produced.tools).toBe(0);
    expect(off.state.places.barn.bin.iron + off.state.surplus.iron).toBe(72);
    // On: the bars go up to the forge and come back as tools.
    expect(on.state.audit.produced.tools).toBeGreaterThanOrEqual(20);
    expect(on.state.audit.consumed.iron).toBe(on.state.audit.produced.tools * on.config.forgeIron);
  });
});
