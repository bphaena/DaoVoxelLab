/**
 * The realm's seasons, Chiefs, roads and Notice Boards, module by module (Phase 2 Step 1, plan
 * §6.8 - §6.11): the edge cases behind the 100-day soaks of `worldSim.test.ts`.
 *
 * Every test ends with both coin identities and both goods identities intact (`expectHonest`)
 * and with every relation, embargo, ambush, contract and macro event inside its bounds
 * (`expectBounded`).
 */
import { describe, expect, it } from 'vitest';
import { DAY, GOODS, dayOf, minuteOfDay } from '../src/sim';
import type { Stock } from '../src/sim';
import {
  DIPLOMACY_AT, TRADE_GOODS, campJurisdiction, createWorldSim, debtOf, defaultRealmRules, defaultWorldSpec, gateTariff, hungry, knownRobber,
  liveOnBoard, restoreWorldSim, salePrice, settleRegard, stanceOf,
} from '../src/sim/world';
import type { Camp, Caravan, Contract, NewsItem, WorldEvent, WorldSim, WorldSpec } from '../src/sim/world';
import { expectBounded, expectHonest, w0 } from './worldChecks';

const EMERALD = 0, REDSTONE = 1;
/** Parties of a town's own books (`VillageSim.transfer`). */
const PLAYER = -1, TREASURY = -2;

type Ev<T extends WorldEvent['type']> = Extract<WorldEvent, { type: T }>;

function realm(seed = 1, rules?: WorldSpec['rules']): WorldSim {
  const spec = defaultWorldSpec();
  if (rules) spec.rules = rules;
  return createWorldSim({ seed, spec });
}

/** Every robber on the road comes down for every laden cart; the beasts stay home. */
const ROBBERS: WorldSpec['rules'] = { threats: { ambushPct: { bandits: 40, cultists: 0, wolves: 0, boar: 0 } } };
/** Only the beasts. */
const BEASTS: WorldSpec['rules'] = { threats: { ambushPct: { bandits: 0, cultists: 0, wolves: 40, boar: 100 } } };

function units(s: Stock): number {
  return GOODS.reduce((n, g) => n + s[g], 0);
}

/** Tick a minute at a time until `pred` answers; returns its answer and everything that happened meanwhile. */
function runUntil<T>(w: WorldSim, pred: (now: WorldEvent[], all: WorldEvent[]) => T | undefined | null | false, limitMin: number, what: string): { hit: T; events: WorldEvent[] } {
  const all: WorldEvent[] = [];
  for (let i = 0; i <= limitMin; i++) {
    const now = i === 0 ? [] : w.drainEvents();
    for (const e of now) all.push(e);
    const hit = pred(now, all);
    if (hit) return { hit, events: all };
    w.tick(1);
  }
  throw new Error(`never happened within ${limitMin} minutes: ${what}`);
}

function first<T extends WorldEvent['type']>(events: WorldEvent[], type: T, ok: (e: Ev<T>) => boolean = () => true): Ev<T> | undefined {
  return events.find((e): e is Ev<T> => e.type === type && ok(e as Ev<T>));
}

function all<T extends WorldEvent['type']>(events: WorldEvent[], type: T): Ev<T>[] {
  return events.filter((e): e is Ev<T> => e.type === type);
}

/** Run to `minute` of day `day` (the realm starts at 05:30 of day 1). */
function tickTo(w: WorldSim, day: number, minute: number): WorldEvent[] {
  const target = (day - 1) * DAY + minute;
  if (target < w.state.minute) throw new Error(`day ${day} ${minute} is past`);
  w.tick(target - w.state.minute);
  return w.drainEvents();
}

function seat(w: WorldSim, s: number): void {
  w.settlement(s).sim.state.office.holder = PLAYER;
}

function standIn(w: WorldSim, s: number): void {
  const gate = w.settlement(s).sim.layout.gateRoad;
  expect(w.setPlayerPos(gate.x, gate.z)).toBe(s);
}

function treasury(w: WorldSim, s: number): number {
  return w.settlement(s).sim.state.treasury;
}

function barn(w: WorldSim, s: number, g: keyof Stock): number {
  const V = w.settlement(s).sim.state;
  return V.places.barn.bin[g] + V.surplus[g];
}

function sound(w: WorldSim, label: string): void {
  expectHonest(w, label);
  expectBounded(w, label);
}

const TOWNS = ['Emerald Hollow', 'Redstone Gorge'];

/** What the realm's pure functions read (they take the sim's innards, not the sim). */
function coreOf(w: WorldSim) {
  return { state: w.state, sims: w.settlements.map((s) => s.sim), specs: w.settlements.map((s) => s.spec), emit: () => undefined };
}

// ---------------------------------------------------------------------------- Famine and Feast

describe('realm: Famine and Feast (plan 6.8)', () => {
  it('a Famine cuts the harvest, raises the reserve and the price at once, is cried by courier, and ends on its day', () => {
    const w = realm(1, { macro: { auto: false } });
    tickTo(w, 2, 600);
    const R = w.settlement(REDSTONE).sim, M = w.state.rules.macro;
    const was = { ...w.state.settlements[REDSTONE].prices };
    const res = w.triggerMacro('famine', REDSTONE, 3);
    expect(res).toMatchObject({ ok: true, reason: '' });
    expect(R.state.modifiers).toMatchObject({ harvestMult: M.famineHarvest, reserveMult: M.famineReserve });
    const now = w.state.settlements[REDSTONE].prices;
    expect(now.grain).toBeGreaterThanOrEqual(was.grain);
    expect(now.bread).toBeGreaterThanOrEqual(was.bread);
    expect(now.grain + now.bread).toBeGreaterThan(was.grain + was.bread);
    expect(now.iron).toBe(was.iron);
    expect(hungry(coreOf(w), REDSTONE)).toBe(true);
    const ev = w.drainEvents();
    expect(first(ev, 'macroStarted')).toMatchObject({ id: res.id, kind: 'famine', settlement: REDSTONE, endDay: 5, was, now });
    // Told in the town at once, and a rider leaves for the neighbour in the same minute.
    const item = w.newsKnownAt(REDSTONE).find((n) => n.kind === 'famine')!;
    expect(item).toMatchObject({ about: 'Redstone Gorge', origin: REDSTONE, weight: 5 });
    expect(item.detail).toBe('famine has struck Redstone Gorge: its harvest is failing and the granary is rationed until day 5');
    expect(w.newsKnownAt(EMERALD).some((n) => n.id === item.id)).toBe(false);
    const loading = first(ev, 'caravanLoading', (e) => e.kind === 'courier')!;
    expect(loading).toMatchObject({ at: REDSTONE, to: EMERALD, leavesAt: w.state.minute });
    expect(first(ev, 'caravanDeparted', (e) => e.id === loading.id)).toMatchObject({ kind: 'courier', from: REDSTONE, to: EMERALD });
    expect(ev.findIndex((e) => e === loading)).toBeLessThan(ev.findIndex((e) => e.type === 'caravanDeparted'));
    // One event at a time in a town; the snapshot shows it.
    expect(w.triggerMacro('feast', REDSTONE)).toMatchObject({ ok: false, reason: 'Redstone Gorge is already in a Famine' });
    expect(w.triggerMacro('famine', 7).ok).toBe(false);
    expect(w.snapshot().macro).toEqual([{ kind: 'famine', settlement: REDSTONE, name: 'Redstone Gorge', startDay: 2, endDay: 5, daysLeft: 3 }]);
    // The courier gets there long before a cart would.
    const { hit: heard } = runUntil(w, (now2) => first(now2, 'newsArrived', (e) => e.item.id === item.id), 6 * 60, 'the Famine is heard in Emerald Hollow');
    expect(heard).toMatchObject({ at: EMERALD, carrierKind: 'courier', heat: 0 });
    // It ends at midnight of its end day, whatever else is going on.
    const { hit: over, events } = runUntil(w, (now2) => first(now2, 'macroEnded'), 4 * DAY, 'the Famine ends');
    expect(over).toMatchObject({ id: res.id, kind: 'famine', settlement: REDSTONE });
    expect(dayOf(w.state.minute)).toBe(5);
    expect(minuteOfDay(w.state.minute)).toBe(1); // in the tick that began at midnight
    expect(R.state.modifiers).toMatchObject({ harvestMult: 1, reserveMult: 1 });
    expect(w.state.macro.find((m) => m.id === res.id)!.active).toBe(false);
    expect(w.snapshot().macro).toEqual([]);
    const done = w.newsKnownAt(REDSTONE).find((n) => n.kind === 'famine_over')!;
    expect(done).toMatchObject({ about: 'Redstone Gorge', detail: 'the Famine in Redstone Gorge is over: its fields are bearing again' });
    // While it ran, Emerald Hollow's cart sold it food at Emerald's own price, not the Famine price.
    const relief = all(events, 'caravanTraded').filter((e) => e.at === REDSTONE && e.relief);
    expect(relief.length).toBeGreaterThanOrEqual(1);
    expect(w.state.stats.famines).toBe(1);
    sound(w, 'after a Famine');
  });

  it('a Feast doubles the harvest, never raises a price, moves no coin and warms the neighbours', () => {
    const w = realm(2, { macro: { auto: false } });
    tickTo(w, 2, 600);
    const E = w.settlement(EMERALD).sim;
    const was = { ...w.state.settlements[EMERALD].prices };
    const coin = w.audit(), chest = treasury(w, EMERALD), hands = E.state.villagers.reduce((n, v) => n + v.coin, 0);
    const regard = w.relation(EMERALD, REDSTONE)!.regard;
    expect(w.triggerMacro('feast', EMERALD).ok).toBe(true);
    expect(E.state.modifiers).toMatchObject({ harvestMult: w.state.rules.macro.feastHarvest, reserveMult: 1 });
    for (const g of TRADE_GOODS) expect(w.state.settlements[EMERALD].prices[g]).toBeLessThanOrEqual(was[g]);
    // A Feast is a harvest, not a hand-out: no coin moves.
    expect(w.audit().coin).toEqual(coin.coin);
    expect(treasury(w, EMERALD)).toBe(chest);
    expect(E.state.villagers.reduce((n, v) => n + v.coin, 0)).toBe(hands);
    expect(w.relation(EMERALD, REDSTONE)!.regard).toBe(regard + w.state.rules.diplomacy.feastRegard);
    const ev = w.drainEvents();
    expect(first(ev, 'macroStarted')).toMatchObject({ kind: 'feast', settlement: EMERALD, endDay: 2 + w.state.rules.macro.feastDays[0] });
    expect(first(ev, 'relationChanged')!.reason).toBe('Emerald Hollow keeps a Feast and its neighbours are welcome');
    const item = w.newsKnownAt(EMERALD).find((n) => n.kind === 'feast')!;
    expect(item.about).toBe('Emerald Hollow');
    expect(item.detail).toMatch(/^Emerald Hollow is keeping a Feast until day \d+: a bumper harvest, with bread to spare$/);
    runUntil(w, (now) => first(now, 'macroEnded'), 4 * DAY, 'the Feast ends');
    expect(E.state.modifiers).toMatchObject({ harvestMult: 1, reserveMult: 1 });
    expect(w.newsKnownAt(EMERALD).some((n) => n.kind === 'feast_over' && n.detail === 'the Feast in Emerald Hollow is over')).toBe(true);
    sound(w, 'after a Feast');
  });

  it('the first Famine is promised to the town with the least land per mouth, between day 6 and day 10, in every seed', () => {
    const M = defaultRealmRules().macro;
    expect([M.firstFamineDay, M.firstFamineDay + M.firstFamineSpan - 1]).toEqual([6, 10]);
    const days = new Set<number>();
    for (let seed = 1; seed <= 24; seed++) {
      const w = createWorldSim({ seed });
      const plan = w.state.settlements[REDSTONE].nextMacro!;
      expect(plan.kind).toBe('famine');
      expect(plan.startDay).toBeGreaterThanOrEqual(6);
      expect(plan.startDay).toBeLessThanOrEqual(10);
      expect(plan.days).toBeGreaterThanOrEqual(M.famineDays[0]);
      expect(plan.days).toBeLessThanOrEqual(M.famineDays[1]);
      expect(w.state.settlements[EMERALD].nextMacro).toMatchObject({ kind: 'feast' });
      days.add(plan.startDay);
    }
    // The dice are the seed's: not every realm starves on the same morning.
    expect(days.size).toBeGreaterThanOrEqual(3);
    // And the promise is kept, to the minute.
    const w = createWorldSim({ seed: 9 });
    const plan = { ...w.state.settlements[REDSTONE].nextMacro! };
    const { hit } = runUntil(w, (now) => first(now, 'macroStarted'), 11 * DAY, 'the promised Famine');
    expect(hit).toMatchObject({ kind: 'famine', settlement: REDSTONE, endDay: plan.startDay + plan.days });
    expect(dayOf(w.state.minute)).toBe(plan.startDay);
    expect(minuteOfDay(w.state.minute)).toBe(1); // in the tick that began at midnight
    sound(w, 'first Famine');
  });

  it('the seasons never put two towns in Famine at once, and every event ends on its day', () => {
    const w = realm(7, { macro: { gapDays: [1, 2], faminePct: 90 } });
    const ends = new Map<number, number>();
    let famines = 0;
    for (let d = 1; d <= 45; d++) {
      w.tick(DAY);
      for (const e of w.drainEvents()) {
        if (e.type === 'macroStarted') {
          ends.set(e.id, e.endDay);
          if (e.kind === 'famine') famines++;
        } else if (e.type === 'macroEnded') {
          expect(dayOf(w.state.minute) - 1, 'ended on the day it was cried for').toBeLessThanOrEqual(ends.get(e.id)!);
          ends.delete(e.id);
        }
      }
      expect(w.state.macro.filter((m) => m.active && m.kind === 'famine').length).toBeLessThanOrEqual(1);
      expectBounded(w, `day ${d}`);
    }
    expect(famines).toBeGreaterThanOrEqual(5);
    expect(w.state.macro.length).toBeLessThanOrEqual(14); // the running ones and the last dozen ended
    sound(w, 'crowded seasons');
  });

  it('past the bound: Famine somewhere every day starves the gorge, halts nothing, and the realm recovers', () => {
    // Back-to-back four-day Famines in alternating towns with no gap, for 47 days: more than the
    // realm's fields can bear (see RELIEF in caravan.ts). The books stay honest throughout, and
    // once the harvests return the gorge is fed and solvent again within days.
    const w = realm(11, { macro: { auto: false } });
    const R = w.settlement(REDSTONE).sim;
    let hungerAt75 = 0, tripsAt75 = 0;
    for (let d = 1; d <= 100; d++) {
      if (d >= 3 && d < 50 && (d - 3) % 4 === 0) expect(w.triggerMacro('famine', ((d - 3) / 4) % 2 === 0 ? REDSTONE : EMERALD, 4).ok).toBe(true);
      w.tick(DAY);
      w.drainEvents();
      sound(w, `day ${d}`);
      if (d === 75) {
        hungerAt75 = R.state.stats.starvingMinutes;
        tripsAt75 = w.state.stats.trips;
      }
    }
    expect(hungerAt75, 'the gorge did go hungry').toBeGreaterThan(10_000);
    expect(w.settlement(EMERALD).sim.state.stats.starvingMinutes).toBe(0);
    // Credit was given and, past all hope of payment, written off: a promise, never a coin.
    expect(w.state.stats.creditForgiven).toBeGreaterThan(0);
    expect(w.audit().coinTotal).toBe(w0(w));
    // Twenty-five days on: nobody has starved since, the wage chest is whole, the carts run.
    expect(R.state.stats.starvingMinutes).toBe(hungerAt75);
    expect(R.state.treasury).toBeGreaterThanOrEqual(w.wageReserve(REDSTONE));
    expect(Math.max(...R.state.villagers.map((v) => v.owedWages))).toBeLessThanOrEqual(R.config.wage);
    expect(w.state.stats.trips - tripsAt75).toBeGreaterThanOrEqual(30);
    expect(w.state.macro.some((m) => m.active)).toBe(false);
  });
});

// ---------------------------------------------------------------------------- diplomacy

describe('realm: diplomacy (plan 6.9)', () => {
  it('regard stands for a stance and a customary tariff', () => {
    const R = defaultRealmRules();
    const table: [number, string, number][] = [
      [100, 'allied', 0], [50, 'allied', 0], [49, 'cordial', 5], [10, 'cordial', 5], [9, 'tense', 15], [-30, 'tense', 15], [-31, 'feud', 30], [-100, 'feud', 30],
    ];
    for (const [regard, stance, tariff] of table) {
      expect(stanceOf(R, regard), `regard ${regard}`).toBe(stance);
      expect(R.diplomacy.tariff[stanceOf(R, regard)]).toBe(tariff);
    }
    const w = createWorldSim({ seed: 1 });
    expect(w.relation(EMERALD, REDSTONE)).toMatchObject({ a: EMERALD, b: REDSTONE, regard: 25, stance: 'cordial', tariff: 5, embargoUntil: 0, decreeA: -1, decreeB: -1, debt: 0 });
    expect(w.relation(REDSTONE, EMERALD)).toBe(w.relation(EMERALD, REDSTONE));
    expect(w.relation(EMERALD, EMERALD)).toBeNull();
    expect(gateTariff(w.state, EMERALD, REDSTONE)).toBe(5);
    expect(gateTariff(w.state, REDSTONE, EMERALD)).toBe(5);
  });

  it('adjustRegard is the one public door: clamped, rounded, announced, and it moves stance and tariff', () => {
    const w = createWorldSim({ seed: 1 });
    w.drainEvents();
    expect(w.adjustRegard(EMERALD, REDSTONE, -20, 'A brawl at the Border Stone')).toBe(5);
    let ev = w.drainEvents();
    expect(all(ev, 'relationChanged')).toEqual([{
      type: 'relationChanged', a: EMERALD, b: REDSTONE, regard: 5, stance: 'tense', tariff: 15, embargoUntil: 0, reason: 'A brawl at the Border Stone',
    }]);
    expect(gateTariff(w.state, EMERALD, REDSTONE)).toBe(15);
    expect(w.relation(EMERALD, REDSTONE)!.incidents.at(-1)).toMatchObject({ text: 'A brawl at the Border Stone', delta: -20, day: 1 });
    // Either order of the pair; fractions are rounded; the same stance is still announced.
    expect(w.adjustRegard(REDSTONE, EMERALD, 2.4, 'An apology')).toBe(7);
    ev = w.drainEvents();
    expect(all(ev, 'relationChanged')).toHaveLength(1);
    expect(ev[0]).toMatchObject({ regard: 7, stance: 'tense' });
    // The scale has ends.
    expect(w.adjustRegard(EMERALD, REDSTONE, 1000, 'A wedding')).toBe(100);
    expect(w.relation(EMERALD, REDSTONE)).toMatchObject({ stance: 'allied', tariff: 0 });
    expect(w.adjustRegard(EMERALD, REDSTONE, -1000, 'A murder')).toBe(-100);
    expect(w.relation(EMERALD, REDSTONE)).toMatchObject({ stance: 'feud', tariff: 30 });
    w.drainEvents();
    // Nothing to do: no relation, no change, not a number.
    const before = w.hash();
    expect(w.adjustRegard(EMERALD, EMERALD, 5, 'x')).toBeNull();
    expect(w.adjustRegard(EMERALD, 9, 5, 'x')).toBeNull();
    expect(w.adjustRegard(EMERALD, REDSTONE, 0, 'x')).toBeNull();
    expect(w.adjustRegard(EMERALD, REDSTONE, 0.4, 'x')).toBeNull();
    expect(w.adjustRegard(EMERALD, REDSTONE, Number.NaN, 'x')).toBeNull();
    expect(w.hash()).toBe(before);
    expect(w.drainEvents()).toEqual([]);
    // An empty reason still leaves a line the Ledger can show.
    expect(w.adjustRegard(EMERALD, REDSTONE, 3, '')).toBe(-97);
    expect(w.relation(EMERALD, REDSTONE)!.incidents.at(-1)!.text).not.toBe('');
    expect(w.relation(EMERALD, REDSTONE)!.incidents.length).toBeLessThanOrEqual(w.state.rules.diplomacy.incidentsKept);
    sound(w, 'adjustRegard');
  });

  it('every morning regard drifts toward where the two Chiefs settle', () => {
    const w = realm(3, { macro: { auto: false }, threats: { ambushPct: { bandits: 0, cultists: 0, wolves: 0, boar: 0 } } });
    const rel = w.relation(EMERALD, REDSTONE)!;
    const core = coreOf(w);
    // Tense, not a feud: a feud would bring a peace gift, which is a jump and not the drift.
    w.adjustRegard(EMERALD, REDSTONE, -50, 'A quarrel');
    expect(rel.regard).toBe(-25);
    expect(rel.stance).toBe('tense');
    const path: number[] = [];
    for (let d = 0; d < 30; d++) {
      w.tick(DAY);
      path.push(rel.regard);
    }
    const target = settleRegard(core, rel);
    expect(target).toBeGreaterThan(10);
    // Never away from the target, never more than two points a morning, and it gets there.
    for (let i = 1; i < path.length; i++) {
      expect(path[i]).toBeGreaterThanOrEqual(path[i - 1]);
      expect(path[i] - path[i - 1]).toBeLessThanOrEqual(2 * w.state.rules.diplomacy.drift);
    }
    expect(path[path.length - 1]).toBeGreaterThan(-25 + 25);
    expect(DIPLOMACY_AT).toBe(240);
    sound(w, 'drift');
  });

  it('the Chief Desk is the Chief\'s: nobody else may set a tariff, send a gift or close a gate', () => {
    const w = createWorldSim({ seed: 1 });
    tickTo(w, 2, 600);
    const before = w.hash();
    const why = 'You are not the Chief of Emerald Hollow';
    expect(w.playerIsChief(EMERALD)).toBe(false);
    expect(w.setTariff(EMERALD, REDSTONE, 30)).toEqual({ ok: false, reason: why });
    expect(w.sendGift(EMERALD, REDSTONE, 24)).toEqual({ ok: false, reason: why, courier: -1 });
    expect(w.declareEmbargo(EMERALD, REDSTONE)).toEqual({ ok: false, reason: why });
    expect(w.liftEmbargo(EMERALD, REDSTONE)).toEqual({ ok: false, reason: why });
    expect(w.hash()).toBe(before);
    seat(w, EMERALD);
    expect(w.playerIsChief(EMERALD)).toBe(true);
    expect(w.snapshot().player.chiefOf).toEqual([EMERALD]);
    // Being Chief here is not being Chief there, and a town has no relation with itself.
    expect(w.setTariff(REDSTONE, EMERALD, 30)).toEqual({ ok: false, reason: 'You are not the Chief of Redstone Gorge' });
    expect(w.setTariff(EMERALD, EMERALD, 30)).toEqual({ ok: false, reason: 'No such town' });
    expect(w.declareEmbargo(EMERALD, 5).ok).toBe(false);
    expect(w.setTariff(EMERALD, REDSTONE, Number.NaN)).toEqual({ ok: false, reason: 'Not a tariff' });
    expect(w.liftEmbargo(EMERALD, REDSTONE)).toEqual({ ok: false, reason: 'No embargo is running' });
  });

  it('a Chief\'s tariff is charged at the next sale, costs regard, and is answered in kind', () => {
    const w = realm(1, { macro: { auto: false }, threats: { ambushPct: { bandits: 0, cultists: 0, wolves: 0, boar: 0 } } });
    const D = w.state.rules.diplomacy;
    tickTo(w, 4, 300);
    seat(w, REDSTONE);
    const rel = w.relation(EMERALD, REDSTONE)!;
    const regard = rel.regard, custom = rel.tariff;
    // The law caps a toll; the gate that changed is Redstone's, so it is Emerald's carts that pay.
    expect(w.setTariff(REDSTONE, EMERALD, 99)).toEqual({ ok: true, reason: '' });
    expect(rel.decreeB).toBe(D.tariffMax);
    expect(rel.decreeA).toBe(-1);
    expect(gateTariff(w.state, EMERALD, REDSTONE)).toBe(40);
    expect(gateTariff(w.state, REDSTONE, EMERALD)).toBe(custom);
    expect(rel.regard).toBe(regard - Math.ceil((40 - custom) / 5));
    const snap = w.snapshot();
    expect(snap.relations[0]).toMatchObject({ tariffAtA: custom, tariffAtB: 40, embargo: false });
    expect(snap.settlements[REDSTONE].trade.tariffs).toEqual([{ with: EMERALD, name: 'Emerald Hollow', pct: 40, embargo: false }]);
    const item = w.newsKnownAt(REDSTONE).find((n) => n.kind === 'tariff')!;
    expect(item).toMatchObject({ about: 'Emerald Hollow', detail: "Redstone Gorge set its gate tariff on Emerald Hollow's carts to 40%" });
    // That morning the Green Banner sells in Redstone Gorge and leaves two fifths of it at the gate.
    const took = w.state.settlements[REDSTONE].total.tariffs;
    const { hit: sale } = runUntil(w, (now) => first(now, 'caravanTraded', (e) => e.at === REDSTONE && e.saleValue > 0), 3 * DAY, 'the Green Banner sells in Redstone Gorge');
    expect(sale.tariff).toBe(Math.round((sale.saleValue * 40) / 100));
    expect(sale.tariff).toBeGreaterThan(0);
    expect(w.state.settlements[REDSTONE].total.tariffs).toBe(took + sale.tariff);
    // By the next morning Emerald's Chief has answered with the same.
    tickTo(w, dayOf(w.state.minute) + 1, DIPLOMACY_AT + 1);
    expect(rel.decreeA).toBe(40);
    expect(gateTariff(w.state, REDSTONE, EMERALD)).toBe(40);
    expect(w.newsKnownAt(EMERALD).some((n) => n.kind === 'tariff' && n.about === 'Redstone Gorge' && n.detail === 'Emerald Hollow answered with a 40% tariff of its own')).toBe(true);
    // Relent, and so does she.
    const low = rel.regard;
    expect(w.setTariff(REDSTONE, EMERALD, -1).ok).toBe(true);
    expect(rel.decreeB).toBe(-1);
    expect(rel.regard).toBe(low + 1);
    tickTo(w, dayOf(w.state.minute) + 1, DIPLOMACY_AT + 1);
    expect(rel.decreeA).toBe(-1);
    expect(gateTariff(w.state, REDSTONE, EMERALD)).toBe(rel.tariff);
    // A Chief may also wave carts through for nothing.
    expect(w.setTariff(REDSTONE, EMERALD, 0).ok).toBe(true);
    expect(gateTariff(w.state, EMERALD, REDSTONE)).toBe(0);
    sound(w, 'tariff war');
  });

  it('a gift is real treasury coin on a courier: out of one chest, into the other, regard for coin', () => {
    const w = realm(1, { macro: { auto: false } });
    const D = w.state.rules.diplomacy;
    tickTo(w, 2, 600);
    seat(w, EMERALD);
    const rel = w.relation(EMERALD, REDSTONE)!;
    expect(w.sendGift(EMERALD, REDSTONE, D.giftMin - 1)).toMatchObject({ ok: false, reason: `A gift is at least ${D.giftMin} coin`, courier: -1 });
    const spare = treasury(w, EMERALD) - w.treasuryFloor(EMERALD);
    expect(w.sendGift(EMERALD, REDSTONE, spare + 1)).toMatchObject({ ok: false, reason: `The treasury can spare only ${spare} coin above its wage money` });
    const chest = treasury(w, EMERALD), purses = w.audit().coin.purses, regard = rel.regard;
    const sent = w.sendGift(EMERALD, REDSTONE, 24.9);
    expect(sent.ok).toBe(true);
    const rider = w.caravan(sent.courier)!;
    expect(rider).toMatchObject({ kind: 'courier', home: EMERALD, dest: REDSTONE, gift: 24, purse: 24, phase: 'outbound' });
    expect(treasury(w, EMERALD)).toBe(chest - 24);
    expect(w.audit().coin.purses).toBe(purses + 24);
    expect(rel.regard).toBe(regard); // not until it arrives
    const far = treasury(w, REDSTONE);
    const { hit: got, events } = runUntil(w, (now) => first(now, 'giftDelivered'), 6 * 60, 'the gift arrives');
    expect(got).toEqual({ type: 'giftDelivered', from: EMERALD, to: REDSTONE, amount: 24, regard: Math.floor(24 / D.giftCoinPerRegard) });
    expect(rider.purse).toBe(0);
    expect(rider.gift).toBe(0);
    // (Redstone's own chest moved with its own day meanwhile; the gift is the courier's 24.)
    expect(treasury(w, REDSTONE)).toBeGreaterThanOrEqual(far + 24 - 60);
    const told = all(events, 'relationChanged').find((e) => e.reason === 'Emerald Hollow sent Redstone Gorge a gift of 24 coin')!;
    expect(told.regard - regard).toBeGreaterThanOrEqual(8 - 2);
    expect(w.newsKnownAt(REDSTONE).some((n) => n.kind === 'gift' && n.about === 'Emerald Hollow')).toBe(true);
    expect(w.state.stats).toMatchObject({ gifts: 1, giftCoin: 24 });
    sound(w, 'gifts');
    // A lavish gift buys no more than `giftMaxRegard`.
    const v = realm(1, { macro: { auto: false }, diplomacy: { giftMaxRegard: 5 } });
    tickTo(v, 2, 600);
    seat(v, EMERALD);
    expect(v.sendGift(EMERALD, REDSTONE, 24).ok).toBe(true);
    const { hit: capped } = runUntil(v, (now) => first(now, 'giftDelivered'), 6 * 60, 'the capped gift arrives');
    expect(capped).toMatchObject({ amount: 24, regard: 5 });
    sound(v, 'capped gift');
  });

  it('an embargo keeps carts in their yards, turns one on the road back at the gate, and its load limps home whole', () => {
    const w = realm(1, { macro: { auto: false }, threats: { ambushPct: { bandits: 0, cultists: 0, wolves: 0, boar: 0 } } });
    const D = w.state.rules.diplomacy;
    tickTo(w, 3, 330);
    seat(w, EMERALD);
    // Wait until the Green Banner is well down the road with a full load.
    const { hit: cart } = runUntil(w, () => w.state.caravans.find((c) => c.kind === 'cart' && c.home === EMERALD && c.phase === 'outbound' && c.s > 60 && units(c.cargo) > 0), 4 * DAY, 'the Green Banner is on the road');
    const load = { ...cart.cargo }, float = cart.purse;
    expect(units(load)).toBeGreaterThan(0);
    const rel = w.relation(EMERALD, REDSTONE)!, regard = rel.regard;
    expect(w.declareEmbargo(EMERALD, REDSTONE)).toEqual({ ok: true, reason: '' });
    expect(rel).toMatchObject({ embargoUntil: w.state.minute + D.embargoDays * DAY, embargoBy: EMERALD });
    expect(rel.regard).toBe(regard - D.embargoRegard);
    expect(w.declareEmbargo(EMERALD, REDSTONE)).toEqual({ ok: false, reason: 'The gates are already closed' });
    const item = w.newsKnownAt(EMERALD).find((n) => n.kind === 'embargo')!;
    expect(item).toMatchObject({ about: 'Redstone Gorge', weight: 5, detail: "Emerald Hollow closed its gate to Redstone Gorge's carts for 2 days" });
    expect(w.snapshot().relations[0]).toMatchObject({ embargo: true, embargoBy: EMERALD, embargoMin: D.embargoDays * DAY });
    // The cart reaches the far gate, is turned back, trades nothing and walks straight home.
    let prev = { chest: 0, barn: GOODS.map(() => 0) };
    const { hit: home, events } = runUntil(w, (now) => {
      const e = first(now, 'caravanReturned', (x) => x.id === cart.id);
      if (!e) prev = { chest: treasury(w, EMERALD), barn: GOODS.map((g) => barn(w, EMERALD, g)) };
      return e;
    }, DAY, 'the Green Banner comes home');
    expect(first(events, 'caravanArrived', (e) => e.id === cart.id)).toMatchObject({ at: REDSTONE, turnedBack: true });
    expect(all(events, 'caravanTraded').filter((e) => e.id === cart.id)).toEqual([]);
    // Ledger-correct: every lot back in the barn it came from, the float back in the chest, nothing imported.
    expect(units(home.imports)).toBe(0);
    expect(home.returned).toBe(float);
    expect(home.dividend).toBe(0);
    expect(units(cart.cargo)).toBe(0);
    expect(cart.purse).toBe(0);
    // Against the minute before: the float is back in the chest and every lot is back in the yard
    // (give or take what one minute of village life eats or stores).
    expect(Math.abs(treasury(w, EMERALD) - prev.chest - float)).toBeLessThanOrEqual(w.settlement(EMERALD).sim.config.wage);
    GOODS.forEach((g, i) => {
      if (load[g] > 0) expect(Math.abs(barn(w, EMERALD, g) - prev.barn[i] - load[g]), `${g} back in the yard`).toBeLessThanOrEqual(12);
    });
    sound(w, 'turned back');
    // Next morning nothing loads for the other town, either way; the peddler and the couriers still pass.
    const next = tickTo(w, dayOf(w.state.minute) + 1, 12 * 60);
    expect(all(next, 'caravanDeparted').filter((e) => e.kind === 'cart')).toEqual([]);
    expect(all(next, 'caravanLoading').filter((e) => e.kind === 'cart')).toEqual([]);
    // Only the town that closed the gate can open it; then the council wants a rest.
    seat(w, REDSTONE);
    expect(w.liftEmbargo(REDSTONE, EMERALD)).toEqual({ ok: false, reason: "It is Emerald Hollow's embargo to lift" });
    expect(w.liftEmbargo(EMERALD, REDSTONE)).toEqual({ ok: true, reason: '' });
    expect(rel).toMatchObject({ embargoUntil: 0, embargoBy: -1, embargoRestDay: dayOf(w.state.minute) + D.embargoRestDays });
    expect(w.newsKnownAt(EMERALD).some((n) => n.kind === 'embargo_lifted' && n.about === 'Redstone Gorge' && n.detail === 'Emerald Hollow lifted its embargo')).toBe(true);
    expect(w.declareEmbargo(EMERALD, REDSTONE)).toEqual({ ok: false, reason: `The council will not close the gates again before day ${rel.embargoRestDay}` });
    expect(w.declareEmbargo(REDSTONE, EMERALD).ok).toBe(false);
    // And the carts run again the morning after.
    const after = tickTo(w, dayOf(w.state.minute) + 1, 12 * 60);
    expect(all(after, 'caravanDeparted').filter((e) => e.kind === 'cart').length).toBeGreaterThanOrEqual(1);
    expect(w.state.stats.embargoes).toBe(1);
    sound(w, 'after the embargo');
  });

  it('an embargo declared while a cart is loading: it never leaves the yard, and its load goes back', () => {
    const w = realm(1, { macro: { auto: false } });
    tickTo(w, 3, 330);
    seat(w, EMERALD);
    const { hit: cart } = runUntil(w, () => w.state.caravans.find((c) => c.kind === 'cart' && c.home === EMERALD && c.phase === 'loading' && units(c.cargo) > 0), 4 * DAY, 'the Green Banner is loading');
    const load = units(cart.cargo), float = cart.purse, chest = treasury(w, EMERALD);
    expect(load).toBeGreaterThan(0);
    expect(w.declareEmbargo(EMERALD, REDSTONE).ok).toBe(true);
    const { hit: back } = runUntil(w, (now) => first(now, 'caravanReturned', (e) => e.id === cart.id), 60, 'the load goes back');
    expect(back).toMatchObject({ limped: true, reason: 'embargo', returned: float, dividend: 0 });
    expect(units(back.imports)).toBe(0);
    expect(cart).toMatchObject({ phase: 'idle', purse: 0 });
    expect(units(cart.cargo)).toBe(0);
    expect(treasury(w, EMERALD)).toBeGreaterThanOrEqual(chest + float - 20);
    expect(w.state.stats.limps).toBe(1);
    sound(w, 'never left');
  });

  it('no gate is closed on a hungry town, and a Famine opens one that is', () => {
    const w = realm(1, { macro: { auto: false } });
    tickTo(w, 3, 600);
    seat(w, EMERALD);
    expect(w.triggerMacro('famine', REDSTONE, 4).ok).toBe(true);
    expect(w.declareEmbargo(EMERALD, REDSTONE)).toEqual({ ok: false, reason: 'Redstone Gorge is going hungry: the council will not close the gates' });
    expect(w.state.stats.embargoes).toBe(0);
    // The other way round: the gate is shut first, then the harvest fails.
    const v = realm(1, { macro: { auto: false } });
    tickTo(v, 3, 600);
    seat(v, EMERALD);
    expect(v.declareEmbargo(EMERALD, REDSTONE).ok).toBe(true);
    expect(v.triggerMacro('famine', REDSTONE, 4).ok).toBe(true);
    const rel = v.relation(EMERALD, REDSTONE)!;
    expect(rel.embargoUntil).toBeGreaterThan(v.state.minute);
    const ev = tickTo(v, 4, DIPLOMACY_AT + 1);
    expect(rel.embargoUntil).toBe(0);
    expect(all(ev, 'relationChanged').some((e) => e.reason === 'The gates reopened: Redstone Gorge is going hungry')).toBe(true);
    expect(v.newsKnownAt(EMERALD).some((n) => n.kind === 'embargo_lifted' && n.detail === 'the gates reopened: Redstone Gorge is going hungry')).toBe(true);
    sound(v, 'hunger opens the gate');
  });

  it('left to themselves the Chiefs close the gates at -60 for two days, then make it up with a gift', () => {
    const w = realm(5, { macro: { auto: false }, threats: { ambushPct: { bandits: 0, cultists: 0, wolves: 0, boar: 0 } } });
    const D = w.state.rules.diplomacy;
    tickTo(w, 3, 600);
    w.adjustRegard(EMERALD, REDSTONE, -95, 'A killing at the Border Stone');
    const rel = w.relation(EMERALD, REDSTONE)!;
    expect(rel.regard).toBeLessThanOrEqual(D.embargoAt);
    const ev = tickTo(w, 4, DIPLOMACY_AT + 1);
    expect(w.state.stats.embargoes).toBe(1);
    expect(rel.embargoUntil).toBe(3 * DAY + DIPLOMACY_AT + D.embargoDays * DAY);
    expect([EMERALD, REDSTONE]).toContain(rel.embargoBy);
    const by = rel.embargoBy;
    expect(all(ev, 'relationChanged').some((e) => e.embargoUntil === rel.embargoUntil)).toBe(true);
    const cry = w.newsKnownAt(by).find((n) => n.kind === 'embargo')!;
    expect(cry.about).toBe(TOWNS[1 - by]);
    // It runs out by itself, to the minute (unless the Chief relents first), and is not renewed at once.
    const { events } = runUntil(w, () => rel.embargoUntil === 0, D.embargoDays * DAY + 1, 'the embargo ends');
    expect(w.state.minute).toBeLessThanOrEqual(3 * DAY + DIPLOMACY_AT + D.embargoDays * DAY);
    expect(all(events, 'caravanDeparted').filter((e) => e.kind === 'cart')).toEqual([]);
    expect(rel.embargoRestDay).toBe(dayOf(w.state.minute) + D.embargoRestDays);
    // A feud is bad for business: within the week one Chief sends the other a peace gift.
    const { hit: gift } = runUntil(w, (now) => first(now, 'giftDelivered'), 8 * DAY, 'a peace gift');
    expect(gift.amount).toBe(D.peaceGift);
    expect(w.state.stats.embargoes).toBeLessThanOrEqual(2);
    sound(w, 'the Chiefs alone');
  });

  it('food sent on credit is a promise between the towns: owed, repaid out of spare coin, and never a coin in the books', () => {
    const w = realm(1, { macro: { auto: false }, threats: { ambushPct: { bandits: 0, cultists: 0, wolves: 0, boar: 0 } } });
    tickTo(w, 2, 600);
    // Empty Redstone's spare coin into its people's hands, then let its harvest fail.
    const R = w.settlement(REDSTONE).sim;
    R.transfer(TREASURY, PLAYER, Math.max(0, R.state.treasury - w.treasuryFloor(REDSTONE)), 'spent');
    expect(w.triggerMacro('famine', REDSTONE, 5).ok).toBe(true);
    const total = w.audit().coinTotal;
    const { hit: lent, events } = runUntil(w, (now) => first(now, 'reliefCredit', (e) => e.credit > 0), 3 * DAY, 'food goes over on credit');
    expect(lent).toMatchObject({ debtor: REDSTONE, creditor: EMERALD });
    const rel = w.relation(EMERALD, REDSTONE)!;
    expect(debtOf(rel, REDSTONE)).toBe(lent.owed);
    expect(debtOf(rel, EMERALD)).toBe(0);
    expect(rel.debt).toBe(-lent.owed); // b owes a
    expect(lent.owed).toBeLessThanOrEqual(w.state.rules.relief.creditMax);
    expect(w.snapshot().relations[0].debt).toBe(rel.debt);
    // The sale it rode on was at Emerald's own price, and no coin was conjured for it.
    const sale = all(events, 'caravanTraded').find((e) => e.at === REDSTONE && e.relief)!;
    expect(sale.sold.grain + sale.sold.bread).toBeGreaterThan(0);
    expect(w.audit().coinTotal).toBe(total);
    expect(all(events, 'relationChanged').some((e) => e.reason === 'Emerald Hollow sent Redstone Gorge food on credit')).toBe(true);
    // Given the player's coin back, Redstone pays what it owes at the Chiefs' morning round.
    standIn(w, REDSTONE);
    R.transfer(PLAYER, TREASURY, R.state.player.coin, 'returned');
    const { hit: paid } = runUntil(w, (now) => first(now, 'reliefCredit', (e) => e.repaid > 0), 12 * DAY, 'the debt is paid down');
    expect(paid).toMatchObject({ debtor: REDSTONE, creditor: EMERALD, credit: 0 });
    expect(w.state.stats.creditRepaid).toBeGreaterThanOrEqual(paid.repaid);
    expect(w.audit().coinTotal).toBe(total);
    sound(w, 'relief credit');
  });

  it('the relief price: a hungry town is sold food at the seller\'s home price, everyone else at the posted one', () => {
    const w = realm(1, { macro: { auto: false } });
    tickTo(w, 2, 600);
    const core = coreOf(w);
    const home = w.state.settlements[EMERALD].prices;
    expect(salePrice(core, EMERALD, REDSTONE, 'grain')).toBe(w.state.settlements[REDSTONE].prices.grain);
    expect(w.triggerMacro('famine', REDSTONE, 3).ok).toBe(true);
    const far = w.state.settlements[REDSTONE].prices;
    expect(far.bread).toBeGreaterThan(home.bread);
    expect(salePrice(core, EMERALD, REDSTONE, 'grain')).toBe(Math.min(far.grain, home.grain));
    expect(salePrice(core, EMERALD, REDSTONE, 'bread')).toBe(Math.min(far.bread, home.bread));
    // Iron is not relief.
    expect(salePrice(core, EMERALD, REDSTONE, 'iron')).toBe(far.iron);
  });
});


// ---------------------------------------------------------------------------- the roads

const QUIET: WorldSpec['rules'] = { macro: { auto: false }, threats: { ambushPct: { bandits: 0, cultists: 0, wolves: 0, boar: 0 } } };

function campNamed(w: WorldSim, name: string): Camp {
  const camp = w.state.camps.find((c) => c.name === name);
  if (!camp) throw new Error(`no camp called ${name}`);
  return camp;
}

function lotsOn(w: WorldSim, cargo: Stock): number {
  return TRADE_GOODS.reduce((n, g) => n + Math.ceil(cargo[g] / w.state.trade.lot[g]), 0);
}

/** A realm saved in the minute bandits stop a laden cart with coin in its purse. */
function stopped(seed: number): { json: string; id: number } {
  const w = realm(seed, { macro: { auto: false }, ...ROBBERS });
  const { hit } = runUntil(w, (now) => first(now, 'ambushStarted', (e) => {
    const c = w.caravan(e.caravan)!;
    return lotsOn(w, c.cargo) >= 2 && c.purse >= 10 && c.delayMin === w.state.rules.threats.ambushHeadlessMin;
  }), 20 * DAY, 'bandits stop a laden cart');
  expect(hit).toMatchObject({ kind: 'bandits', harass: false, live: false, foes: 3, elder: false, resolveAt: w.state.minute + 20 });
  return { json: w.serialize(), id: hit.id };
}

describe('realm: road threats (plan 6.10)', () => {
  it('the four camps stand where the plan put them, each on a road, unknown until they show themselves', () => {
    const w = createWorldSim({ seed: 1 });
    expect(w.state.camps.map((c) => [c.kind, c.name, c.site.x, c.site.z, c.strength, c.cap, c.elder])).toEqual([
      ['bandits', 'Broken Axle Camp', 430, 300, 3, 4, false],
      ['cultists', 'Hollow Moon Shrine', 330, 110, 3, 4, true],
      ['wolves', 'Wolf Den', 300, 320, 3, 4, false],
      ['boar', 'Boar Thicket', 460, 130, 1, 1, false],
    ]);
    const road = w.state.roads[0];
    for (const camp of w.state.camps) {
      expect(camp.road).toBe(road.id);
      expect(camp.roadS).toBeGreaterThan(0);
      expect(camp.roadS).toBeLessThan(road.length);
      expect([EMERALD, REDSTONE]).toContain(campJurisdiction(coreOf(w), camp));
      expect(camp).toMatchObject({ known: false, stash: { coin: 0, owners: [] }, recovered: null });
    }
    expect(w.snapshot().camps).toEqual([]);
    // Nothing comes down to the road in the first two days.
    w.tick(2 * DAY - 400);
    expect(all(w.drainEvents(), 'ambushStarted')).toEqual([]);
    // A realm can be founded with no camps at all, or with its own.
    const spec = defaultWorldSpec();
    spec.camps = [];
    const bare = createWorldSim({ seed: 1, spec });
    bare.tick(6 * DAY);
    expect(bare.state.camps).toEqual([]);
    expect(bare.state.stats.ambushes).toBe(0);
    sound(bare, 'no camps');
  });

  it('with nobody there, the dice decide: the same seed gives the same ambushes, to the minute', () => {
    const run = (seed: number): { log: string[]; w: WorldSim } => {
      const w = realm(seed, ROBBERS);
      const log: string[] = [];
      const began = new Map<number, number>();
      for (let i = 0; i < 16 * DAY; i++) {
        w.tick(1);
        for (const e of w.drainEvents()) {
          if (e.type === 'ambushStarted') {
            began.set(e.id, w.state.minute);
            expect(e).toMatchObject({ live: false, resolveAt: w.state.minute + w.state.rules.threats.ambushHeadlessMin });
            log.push(`${w.state.minute} start ${e.id} ${e.camp} ${e.caravan} ${e.foes}`);
          } else if (e.type === 'ambushEnded') {
            // Twenty minutes on the road, then the dice: never longer.
            expect(w.state.minute - began.get(e.id)!).toBe(w.state.rules.threats.ambushHeadlessMin);
            expect(e.live).toBe(false);
            log.push(`${w.state.minute} end ${e.id} ${e.robbed} ${e.repelled} ${e.coin} ${units(e.goods)} ${e.slain}`);
          }
        }
      }
      return { log, w };
    };
    const a = run(21), b = run(21), c = run(22);
    expect(a.log.length).toBeGreaterThanOrEqual(12);
    expect(b.log).toEqual(a.log);
    expect(b.w.hash()).toBe(a.w.hash());
    expect(c.log).not.toEqual(a.log);
    // Both outcomes happen: the driver and his guard are no pushover.
    expect(a.w.state.stats.robberies).toBeGreaterThan(0);
    expect(a.w.state.stats.repelled).toBeGreaterThan(0);
    expect(a.w.state.stats.ambushes).toBe(a.w.state.stats.robberies + a.w.state.stats.repelled + a.w.state.ambushes.length);
    sound(a.w, 'dice');
  });

  it('a robbed cart: a share of its purse and half its lots go into the stash, and come back when the camp falls', () => {
    const w = realm(21, { macro: { auto: false }, ...ROBBERS });
    const T = w.state.rules.threats;
    let was = new Map<number, { purse: number; cargo: Stock }>();
    const { hit: e, events } = runUntil(w, (now) => {
      const hit = first(now, 'ambushEnded', (x) => x.robbed);
      if (!hit) was = new Map(w.state.caravans.map((c) => [c.id, { purse: c.purse, cargo: { ...c.cargo } }]));
      return hit;
    }, 20 * DAY, 'a cart is robbed');
    const cart = w.caravan(e.caravan)!, camp = w.camp(e.camp)!, before = was.get(cart.id)!;
    const day = dayOf(w.state.minute), j = campJurisdiction(coreOf(w), camp);
    expect(camp.name).toBe('Broken Axle Camp');
    // The purse: two fifths, never more than `robCoinMax`.
    expect(e.coin).toBe(Math.min(Math.floor((before.purse * T.robCoinPct) / 100), T.robCoinMax));
    expect(e.coin).toBeGreaterThan(0);
    expect(cart.purse).toBe(before.purse - e.coin);
    // The load: half the lots, the dearest first; the rest rides on.
    expect(lotsOn(w, e.goods)).toBe(Math.ceil((lotsOn(w, before.cargo) * T.robLotsPct) / 100));
    for (const g of GOODS) expect(cart.cargo[g] + e.goods[g]).toBe(before.cargo[g]);
    // Nothing vanished: it is all in the camp's stash, with its owner's name on it.
    expect(camp.stash.coin).toBe(e.coin);
    expect(camp.stash.goods).toEqual(e.goods);
    expect(camp.stash.owners).toEqual([{ settlement: cart.home, coin: e.coin, goods: e.goods }]);
    expect(w.audit().coin.stashes).toBe(e.coin);
    expect(w.state.stats).toMatchObject({ robberies: 1, stashedCoin: e.coin, stashedGoods: units(e.goods), returnedCoin: 0 });
    expect(camp).toMatchObject({ known: true, robbedDay: day, robberies: 1 });
    expect(cart).toMatchObject({ robbed: 1, lostCoin: e.coin, escortUntilDay: day + T.escortDays, ambush: 0 });
    // Word of it: told where it happened, and a rider takes it to the cart's home if that is elsewhere.
    const told = w.newsKnownAt(j).find((n) => n.kind === 'ambush' && n.weight === 4)!;
    expect(told.about).toBe(cart.name);
    expect(told.detail).toMatch(new RegExp(`^the ${cart.name} caravan was robbed on the Trade Road by bandits from Broken Axle Camp and lost .*${e.coin} coin$`));
    if (j !== cart.home) {
      expect(first(events, 'caravanLoading', (x) => x.kind === 'courier' && x.to === cart.home)).toBeTruthy();
      expect(first(events, 'relationChanged', (x) => x.reason === `The ${cart.name} was robbed on ${TOWNS[j]}'s stretch of road`)).toBeTruthy();
    }
    sound(w, 'robbed');
    // The Guard Captain sends a guard with its next trips.
    const { hit: off } = runUntil(w, (now) => first(now, 'caravanDeparted', (x) => x.id === cart.id), 3 * DAY, 'the robbed cart goes out again');
    expect(off.id).toBe(cart.id);
    expect(cart.escort).toBe(1);
    // The camp falls to the wardens: the stash goes back to the town it was taken from, to the coin and the sack.
    const stash = { coin: camp.stash.coin, goods: { ...camp.stash.goods } };
    const chest = treasury(w, cart.home), yard = GOODS.map((g) => barn(w, cart.home, g));
    w.drainEvents();
    while (camp.strength > 0) w.report({ type: 'foeSlain', camp: camp.id, byPlayer: false });
    const fell = w.drainEvents();
    expect(first(fell, 'campCleared')).toEqual({ type: 'campCleared', camp: camp.id, by: 'wardens', returnedCoin: stash.coin, returnedGoods: stash.goods, town: j });
    expect(treasury(w, cart.home)).toBe(chest + stash.coin);
    GOODS.forEach((g, i) => expect(barn(w, cart.home, g), `${g} returned`).toBe(yard[i] + stash.goods[g]));
    expect(camp).toMatchObject({ strength: 0, known: true, clearedDay: dayOf(w.state.minute), stash: { coin: 0, owners: [] } });
    expect(units(camp.stash.goods)).toBe(0);
    expect(camp.recovered).toEqual({ day: dayOf(w.state.minute), by: 'wardens', coin: stash.coin, goods: stash.goods });
    expect(w.audit().coin.stashes).toBe(0);
    expect(w.state.stats.returnedCoin).toBe(stash.coin);
    expect(w.state.stats.returnedGoods).toBe(units(stash.goods));
    const cry = w.newsKnownAt(j).find((n) => n.kind === 'sweep')!;
    expect(cry.about).toBe(TOWNS[j]);
    expect(cry.detail).toMatch(new RegExp(`^${TOWNS[j]}'s wardens cleared Broken Axle Camp; .* went back to their owners$`));
    const row = w.snapshot().camps.find((c) => c.id === camp.id)!;
    expect(row).toMatchObject({ cleared: true, strength: 0, regroupInDays: T.respawnDays, recovered: camp.recovered });
    sound(w, 'stash returned');
    // Six days on it has regrouped: two of them, and nobody knows where until they show themselves.
    tickTo(w, camp.clearedDay + T.respawnDays - 1, DAY - 1);
    expect(camp.strength).toBe(0);
    w.tick(1); // midnight
    expect(camp).toMatchObject({ strength: T.respawnStrength, known: false });
    expect(w.snapshot().camps.some((c) => c.id === camp.id)).toBe(false);
    sound(w, 'regrouped');
  });

  it('a live ambush follows the reports: grabbed, won back, a foe down, driven off', () => {
    const { json, id } = stopped(21);
    const w = restoreWorldSim(json);
    const T = w.state.rules.threats;
    const a = w.state.ambushes.find((x) => x.id === id)!, cart = w.caravan(a.caravan)!, camp = w.camp(a.camp)!;
    const load = { ...cart.cargo }, purse = cart.purse, due = cart.phaseDeadline;
    const hoard = { ...camp.stash.goods }, stats = { ...w.state.stats }, strength = camp.strength; // an earlier haul may already lie in the camp
    // An unknown ambush is nobody's business.
    const before = w.hash();
    w.report({ type: 'ambushLive', id: 999 });
    w.report({ type: 'ambushOver', id: 999, repelled: false });
    expect(w.hash()).toBe(before);
    // Bodies on the road: no dice now, only the backstop, and the leg's deadline waits for it.
    w.report({ type: 'ambushLive', id });
    expect(a).toMatchObject({ live: true, playerNear: true, resolveAt: a.startedAt + T.ambushLiveMaxMin });
    expect(cart.phaseDeadline).toBe(due + T.ambushLiveMaxMin - T.ambushHeadlessMin);
    expect(w.state.stats.ambushesLive).toBe(stats.ambushesLive + 1);
    w.report({ type: 'ambushLive', id });
    expect(w.state.stats.ambushesLive).toBe(stats.ambushesLive + 1);
    expect(w.snapshot().ambushes).toEqual([{
      id, camp: camp.id, campName: camp.name, caravan: cart.id, caravanName: cart.name, x: a.x, z: a.z, live: true, harass: false, minutesLeft: a.resolveAt - w.state.minute,
    }]);
    // A foe runs off with a lot: it is in the camp's stash from that moment.
    const good = TRADE_GOODS.find((g) => cart.cargo[g] > 0)!, lot = Math.min(cart.cargo[good], w.state.trade.lot[good]);
    w.report({ type: 'cargoGrabbed', caravan: cart.id, good, qty: lot, by: 'foe' });
    expect(cart.cargo[good]).toBe(load[good] - lot);
    expect(camp.stash.goods[good]).toBe(hoard[good] + lot);
    expect(a.grabbed[good]).toBe(lot);
    sound(w, 'grabbed');
    // The player cuts him down and carries it back; nobody recovers what was never taken.
    w.report({ type: 'cargoRecovered', caravan: cart.id, good, qty: lot + 50 });
    expect(cart.cargo).toEqual(load);
    expect(camp.stash.goods).toEqual(hoard);
    expect(a.grabbed[good]).toBe(0);
    w.report({ type: 'cargoRecovered', caravan: cart.id, good, qty: lot });
    expect(cart.cargo).toEqual(load);
    // A blow lands on the oxen: five more minutes on this leg.
    const delay = cart.delayMin;
    w.report({ type: 'caravanStruck', id: cart.id, by: 'foe' });
    expect(cart.delayMin).toBe(delay + T.strikeDelayMin);
    expect(cart.phaseDeadline).toBe(due + T.ambushLiveMaxMin - T.ambushHeadlessMin + T.strikeDelayMin);
    // One of the three falls; the others break.
    w.report({ type: 'foeSlain', camp: camp.id, byPlayer: true, ambush: id });
    expect(camp.strength).toBe(strength - 1);
    expect(a.slain).toBe(1);
    expect(w.state.ambushes).toHaveLength(1);
    w.drainEvents();
    w.report({ type: 'ambushOver', id, repelled: true });
    const ev = w.drainEvents();
    expect(all(ev, 'ambushEnded')).toEqual([{
      type: 'ambushEnded', id, camp: camp.id, caravan: cart.id, robbed: false, coin: 0, goods: expect.objectContaining({ grain: 0, bread: 0, iron: 0, tools: 0 }), live: true, repelled: true, slain: 1, delayed: 0,
    }]);
    expect(w.state.ambushes).toEqual([]);
    expect(cart).toMatchObject({ ambush: 0, purse });
    expect(cart.cargo).toEqual(load);
    expect(camp.strength).toBe(strength - 1); // the kill was already counted
    expect(w.state.stats).toMatchObject({ repelled: stats.repelled + 1, robberies: stats.robberies, stashedGoods: stats.stashedGoods });
    const j = campJurisdiction(coreOf(w), camp);
    expect(w.newsKnownAt(j).some((n) => n.kind === 'ambush' && n.about === cart.name && n.detail === `the ${cart.name} caravan drove off bandits from Broken Axle Camp on the Trade Road`)).toBe(true);
    // And the cart rolls on to the gate it was bound for, in its own time.
    const { hit: there } = runUntil(w, (now) => first(now, 'caravanArrived', (x) => x.id === cart.id), 8 * 60, 'the cart arrives');
    expect(there).toMatchObject({ forced: false, turnedBack: false });
    sound(w, 'driven off');
  });

  it('a live ambush with every foe slain clears the camp for the player, and the realm hears who did it', () => {
    const { json, id } = stopped(21);
    const w = restoreWorldSim(json);
    const a = w.state.ambushes.find((x) => x.id === id)!, cart = w.caravan(a.caravan)!, camp = w.camp(a.camp)!;
    w.setPlayerPos(cart.x, cart.z);
    const at = w.state.player.settlement;
    w.report({ type: 'ambushLive', id });
    const good = TRADE_GOODS.find((g) => cart.cargo[g] > 0)!, lot = Math.min(cart.cargo[good], w.state.trade.lot[good]);
    // (An earlier haul may already lie in the camp: it all goes back.)
    const hoard = { coin: camp.stash.coin, goods: { ...camp.stash.goods } }, stats = { ...w.state.stats };
    const yards = [EMERALD, REDSTONE].map((s) => barn(w, s, good)), chests = [EMERALD, REDSTONE].map((s) => treasury(w, s)), escrow = w.state.escrow;
    const load = { ...cart.cargo };
    w.report({ type: 'cargoGrabbed', caravan: cart.id, good, qty: lot, by: 'foe' });
    expect(cart.cargo[good]).toBe(load[good] - lot);
    // All three of the party fall with nobody reporting the lot won back: it lies by the cart, and goes back on.
    for (let i = 0; i < a.foes; i++) w.report({ type: 'foeSlain', camp: camp.id, byPlayer: true, ambush: id });
    expect(cart.cargo).toEqual(load);
    expect(camp.stash.goods).toEqual(hoard.goods);
    // The player presses on to the camp for whoever stayed behind.
    if (camp.strength > 0) w.report({ type: 'campAssaulted', camp: camp.id });
    while (camp.strength > 0) w.report({ type: 'foeSlain', camp: camp.id, byPlayer: true });
    const ev = w.drainEvents();
    expect(first(ev, 'ambushEnded')).toMatchObject({ id, live: true, robbed: false, repelled: true, slain: 3, coin: 0 });
    // The camp's hoard goes back to the towns it was taken from.
    const fell = first(ev, 'campCleared')!;
    expect(fell).toMatchObject({ camp: camp.id, by: 'player', returnedCoin: hoard.coin, returnedGoods: hoard.goods, town: at });
    expect(barn(w, EMERALD, good) + barn(w, REDSTONE, good)).toBe(yards[0] + yards[1] + hoard.goods[good]);
    // (A notice to clear this camp that nobody had taken comes down, and its reward goes home too.)
    expect(treasury(w, EMERALD) + treasury(w, REDSTONE) + w.state.escrow).toBe(chests[0] + chests[1] + escrow + hoard.coin);
    for (const k of w.state.contracts) if (k.camp === camp.id) expect(k).toMatchObject({ state: 'failed', reason: 'cleared before the notice was taken' });
    expect(camp.stash.coin + units(camp.stash.goods)).toBe(0);
    expect(ev.findIndex((e) => e.type === 'ambushEnded')).toBeLessThan(ev.findIndex((e) => e.type === 'campCleared'));
    expect(w.newsKnownAt(at).find((n) => n.kind === 'slew')).toMatchObject({ about: 'player', weight: 4, detail: 'the bandits of Broken Axle Camp' });
    // A rider takes it down the road at once.
    expect(first(ev, 'caravanLoading', (x) => x.kind === 'courier')).toMatchObject({ at, leavesAt: w.state.minute });
    expect(w.state.stats).toMatchObject({ campsCleared: stats.campsCleared + 1, robberies: stats.robberies, repelled: stats.repelled + 1 });
    sound(w, 'camp cleared from the road');
  });

  it('the backstop: a live ambush nobody finishes ends by itself after ninety minutes, and what was grabbed stands', () => {
    const { json, id } = stopped(21);
    const T = defaultRealmRules().threats;
    // (1) a lot was carried off and never won back
    const w = restoreWorldSim(json);
    const a = w.state.ambushes.find((x) => x.id === id)!, cart = w.caravan(a.caravan)!, camp = w.camp(a.camp)!;
    const end = a.startedAt + T.ambushLiveMaxMin, purse = cart.purse;
    // A camp can only hide so much coin: the share is two fifths of the purse, or what room is left.
    const hoard = { coin: camp.stash.coin, goods: { ...camp.stash.goods } }, stats = { ...w.state.stats };
    const share = Math.min(Math.floor((purse * T.robCoinPct) / 100), T.robCoinMax, T.stashCoinMax - hoard.coin);
    w.report({ type: 'ambushLive', id });
    const good = TRADE_GOODS.find((g) => cart.cargo[g] > 0)!, lot = Math.min(cart.cargo[good], w.state.trade.lot[good]);
    w.report({ type: 'cargoGrabbed', caravan: cart.id, good, qty: lot, by: 'foe' });
    const { hit: e } = runUntil(w, (now) => first(now, 'ambushEnded'), T.ambushLiveMaxMin + 5, 'the backstop');
    expect(w.state.minute).toBe(end);
    expect(e).toMatchObject({ id, live: true, robbed: true, repelled: false, coin: share });
    expect(e.goods[good]).toBe(lot);
    expect(units(e.goods)).toBe(lot); // only what the 3D layer saw taken
    expect(camp.stash.goods[good]).toBe(hoard.goods[good] + lot);
    expect(camp.stash.coin).toBe(hoard.coin + share);
    expect(w.state.stats).toMatchObject({ robberies: stats.robberies + 1, stashedGoods: stats.stashedGoods + lot, stashedCoin: stats.stashedCoin + share });
    const { hit: there } = runUntil(w, (now) => first(now, 'caravanArrived', (x) => x.id === cart.id), 8 * 60, 'the cart still arrives');
    expect(there.turnedBack).toBe(false);
    sound(w, 'backstop, robbed');
    // (2) nothing was taken: the foes are taken to have given up
    const v = restoreWorldSim(json);
    v.report({ type: 'ambushLive', id });
    const { hit: quiet } = runUntil(v, (now) => first(now, 'ambushEnded'), T.ambushLiveMaxMin + 5, 'the quiet backstop');
    expect(v.state.minute).toBe(end);
    expect(quiet).toMatchObject({ live: true, robbed: false, repelled: true, coin: 0 });
    expect(v.caravan(quiet.caravan)!.purse).toBe(purse);
    sound(v, 'backstop, quiet');
    // (3) the player walks away: the dice take it back the very next minute
    const u = restoreWorldSim(json);
    u.report({ type: 'ambushLive', id });
    u.tick(30);
    u.report({ type: 'ambushAbandon', id });
    expect(u.state.ambushes[0]).toMatchObject({ live: false, resolveAt: u.state.minute });
    u.drainEvents();
    u.tick(1);
    expect(first(u.drainEvents(), 'ambushEnded')).toMatchObject({ id, live: false });
    expect(u.state.ambushes).toEqual([]);
    sound(u, 'abandoned');
    // (4) the 3D layer says the foes won: they take their share on the spot
    const t = restoreWorldSim(json);
    const tc = t.caravan(cart.id)!, lots = lotsOn(t, tc.cargo);
    t.report({ type: 'ambushOver', id, repelled: false });
    const lost = first(t.drainEvents(), 'ambushEnded')!;
    expect(lost).toMatchObject({ id, live: false, robbed: true, repelled: false, coin: share });
    expect(lotsOn(t, lost.goods)).toBe(Math.ceil((lots * T.robLotsPct) / 100));
    sound(t, 'lost on the spot');
  });

  it('wolves and the boar harry a cart and hold it up; they never rob it', () => {
    const w = realm(8, { macro: { auto: false }, ...BEASTS });
    const T = w.state.rules.threats;
    let held = 0, poked = false;
    for (let i = 0; i < 14 * DAY; i++) {
      w.tick(1);
      for (const e of w.drainEvents()) {
        if (e.type === 'ambushStarted') {
          expect(e.harass).toBe(true);
          expect(['wolves', 'boar']).toContain(e.kind);
          if (!poked) {
            // Even told a wolf "grabbed" a sack, the realm knows better.
            poked = true;
            const cart = w.caravan(e.caravan)!, load = { ...cart.cargo };
            w.report({ type: 'cargoGrabbed', caravan: cart.id, good: 'grain', qty: 12, by: 'foe' });
            expect(cart.cargo).toEqual(load);
            // The beasts get in among the oxen (a live fight lost): half an hour more on the road.
            const due = cart.phaseDeadline;
            w.report({ type: 'ambushOver', id: e.id, repelled: false });
            expect(cart.phaseDeadline).toBe(due + T.harassDelayMin);
            expect(cart.heldUntil).toBe(w.state.minute + T.harassDelayMin);
          }
        } else if (e.type === 'ambushEnded') {
          expect(e).toMatchObject({ robbed: false, coin: 0 });
          expect(units(e.goods)).toBe(0);
          if ((e.delayed ?? 0) > 0) {
            held++;
            expect(e.delayed).toBeLessThanOrEqual(T.harassDelayMin);
            expect(e.repelled).toBe(false);
          }
        } else if (e.type === 'caravanArrived') {
          expect(e.forced, 'a harried cart still arrives in its own time').toBe(false);
        }
      }
    }
    expect(poked).toBe(true);
    expect(held).toBeGreaterThanOrEqual(3);
    expect(w.state.stats).toMatchObject({ robberies: 0, stashedCoin: 0, stashedGoods: 0, harried: held });
    expect(w.state.stats.ambushes).toBeGreaterThanOrEqual(10);
    for (const camp of w.state.camps) expect(camp.stash.coin + units(camp.stash.goods)).toBe(0);
    expect(w.newsKnownAt(EMERALD).concat(w.newsKnownAt(REDSTONE)).some((n) => n.kind === 'ambush' && / harried the /.test(n.detail))).toBe(true);
    sound(w, 'beasts');
  });

  it('a camp assaulted by the player falls to the player; left alone it falls to the wardens', () => {
    const w = realm(1, QUIET);
    const T = w.state.rules.threats;
    tickTo(w, 2, 600);
    const axle = campNamed(w, 'Broken Axle Camp'), boar = campNamed(w, 'Boar Thicket'), shrine = campNamed(w, 'Hollow Moon Shrine');
    // The player walks into the bandit camp.
    const at = w.setPlayerPos(axle.site.x, axle.site.z);
    w.report({ type: 'campAssaulted', camp: axle.id });
    expect(axle).toMatchObject({ known: true, assaultUntil: w.state.minute + T.assaultMin });
    expect(w.snapshot().camps).toEqual([expect.objectContaining({
      id: axle.id, kind: 'bandits', name: 'Broken Axle Camp', x: 430, z: 300, strength: 3, cap: 4, cleared: false, jurisdiction: campJurisdiction(coreOf(w), axle),
    })]);
    // While the assault is on, a foe that falls there fell to the player, whoever is credited.
    w.report({ type: 'foeSlain', camp: axle.id, byPlayer: true });
    w.report({ type: 'foeSlain', camp: axle.id, byPlayer: false });
    expect(axle.strength).toBe(1);
    w.drainEvents();
    w.report({ type: 'foeSlain', camp: axle.id, byPlayer: false });
    let ev = w.drainEvents();
    expect(first(ev, 'campCleared')).toMatchObject({ camp: axle.id, by: 'player', returnedCoin: 0, town: at });
    expect(axle).toMatchObject({ strength: 0, assaultUntil: 0, clearedDay: 2 });
    expect(w.newsKnownAt(at).find((n) => n.kind === 'slew')).toMatchObject({ about: 'player', detail: 'the bandits of Broken Axle Camp' });
    // A dead camp has nobody left to kill.
    const hash = w.hash();
    w.report({ type: 'foeSlain', camp: axle.id, byPlayer: true });
    w.report({ type: 'foeSlain', camp: 99, byPlayer: true });
    expect(w.hash()).toBe(hash);
    // The spirit boar is one beast.
    w.setPlayerPos(boar.site.x, boar.site.z);
    w.report({ type: 'campAssaulted', camp: boar.id });
    w.report({ type: 'foeSlain', camp: boar.id, byPlayer: true });
    ev = w.drainEvents();
    expect(first(ev, 'campCleared')).toMatchObject({ camp: boar.id, by: 'player' });
    expect(w.state.news.filter((n) => n.kind === 'slew').map((n) => n.detail)).toEqual(['the bandits of Broken Axle Camp', 'the spirit boar of Boar Thicket']);
    // The shrine: the player looks in, leaves, and two hours later the wardens do the work.
    w.report({ type: 'campAssaulted', camp: shrine.id });
    w.tick(T.assaultMin + 1);
    w.drainEvents();
    while (shrine.strength > 0) w.report({ type: 'foeSlain', camp: shrine.id, byPlayer: false });
    ev = w.drainEvents();
    const j = campJurisdiction(coreOf(w), shrine);
    expect(first(ev, 'campCleared')).toMatchObject({ camp: shrine.id, by: 'wardens', town: j });
    expect(first(ev, 'relationChanged')!.reason).toBe(`${TOWNS[j]}'s wardens cleared Hollow Moon Shrine`);
    expect(w.newsKnownAt(j).find((n) => n.kind === 'sweep')!.detail).toBe(`${TOWNS[j]}'s wardens cleared Hollow Moon Shrine`);
    expect(w.state.stats.campsCleared).toBe(3);
    sound(w, 'camps cleared');
  });

  it('the wardens ride every third day against a known camp on their own side of the border', () => {
    const w = realm(4, QUIET);
    const T = w.state.rules.threats;
    for (const camp of w.state.camps) w.report({ type: 'campAssaulted', camp: camp.id });
    const sweeps: Ev<'wardenSweep'>[] = [];
    const days = new Map<number, number[]>();
    for (let d = 1; d <= 24; d++) {
      w.tick(DAY);
      for (const e of w.drainEvents()) {
        if (e.type !== 'wardenSweep') continue;
        sweeps.push(e);
        const camp = w.camp(e.camp)!;
        expect(campJurisdiction(coreOf(w), camp), 'on their own side').toBe(e.town);
        expect(camp.kind, 'nobody sweeps for the boar').not.toBe('boar');
        expect(e.slain).toBeLessThanOrEqual(2);
        if (!e.won) expect(e.slain).toBe(0);
        days.set(e.town, [...(days.get(e.town) ?? []), d]);
      }
      sound(w, `day ${d}`);
    }
    expect(sweeps.length).toBeGreaterThanOrEqual(8);
    expect(sweeps.some((e) => e.won)).toBe(true);
    for (const list of days.values()) for (let i = 1; i < list.length; i++) expect(list[i] - list[i - 1]).toBeGreaterThanOrEqual(T.sweepEveryDays);
    expect(w.state.stats.sweeps).toBe(sweeps.length);
  });

  it('the outlaw player: a cart\'s lots go into the pack, its strongbox opens once, and the realm will not buy from a known robber', () => {
    const w = realm(3, QUIET);
    const T = w.state.rules.threats;
    tickTo(w, 3, 330);
    const { hit: cart } = runUntil(w, () => w.state.caravans.find((c) => c.kind === 'cart' && c.phase === 'outbound' && c.s > 40 && lotsOn(w, c.cargo) >= 2 && c.purse >= 10), 8 * DAY, 'a laden cart is on the road');
    const at = w.setPlayerPos(cart.x, cart.z), other = 1 - at;
    const law = w.settlement(at).sim, heat = law.state.crime.heat;
    w.drainEvents();
    // The first blow is the crime: heat where the law saw it, and the cry goes up.
    w.report({ type: 'caravanStruck', id: cart.id, by: 'player' });
    expect(law.state.crime.heat).toBe(heat + T.robHeat);
    expect(w.state.stats.playerRobberies).toBe(1);
    const cry = w.newsKnownAt(at).find((n) => n.kind === 'stole_from')!;
    expect(cry).toMatchObject({ about: 'player', weight: 5, origin: at, detail: `the ${cart.name} caravan of ${TOWNS[cart.home]}, on the Trade Road` });
    expect(knownRobber(coreOf(w), at)).toBe(true);
    expect(knownRobber(coreOf(w), other)).toBe(false);
    // One robbery a day for one cart, however many blows.
    w.report({ type: 'caravanStruck', id: cart.id, by: 'player' });
    expect(law.state.crime.heat).toBe(heat + T.robHeat);
    expect(w.state.stats.playerRobberies).toBe(1);
    // Every lot the player lifts is in the pack, not in thin air.
    const load = { ...cart.cargo };
    for (const g of TRADE_GOODS) if (load[g] > 0) w.report({ type: 'cargoGrabbed', caravan: cart.id, good: g, qty: load[g] + 5, by: 'player' });
    expect(units(cart.cargo)).toBe(0);
    for (const g of GOODS) expect(w.state.player.pack[g]).toBe(load[g]);
    expect(w.snapshot().player).toMatchObject({ settlement: at, name: TOWNS[at], pack: load });
    // The strongbox: two fifths of the purse, once a trip, into the player's own hand.
    const purse = cart.purse, hand = law.state.player.coin, take = Math.min(Math.ceil((purse * T.robCoinPct) / 100), T.robCoinMax);
    w.report({ type: 'purseGrabbed', caravan: cart.id, by: 'player' });
    expect(cart.purse).toBe(purse - take);
    expect(law.state.player.coin).toBe(hand + take);
    w.report({ type: 'purseGrabbed', caravan: cart.id, by: 'player' });
    expect(cart.purse).toBe(purse - take);
    const robbed = all(w.drainEvents(), 'caravanRobbed');
    expect(robbed.every((e) => e.by === 'player' && e.id === cart.id && e.at === at)).toBe(true);
    expect(robbed.reduce((n, e) => n + units(e.goods), 0)).toBe(units(load));
    expect(robbed.reduce((n, e) => n + e.coin, 0)).toBe(take);
    expect(cart.lostCoin).toBe(take);
    sound(w, 'robbed by the player');
    // Nobody here will touch the goods; over the border nobody has heard yet.
    const good = TRADE_GOODS.find((g) => load[g] > 0)!;
    expect(w.sellPack(good, 1)).toEqual({ ok: false, reason: `${TOWNS[at]} has heard whose goods these are`, sold: 0, paid: 0 });
    standIn(w, other);
    const far = w.settlement(other).sim, price = w.state.settlements[other].prices[good], coin = far.state.player.coin, chest = far.state.treasury;
    const sale = w.sellPack(good, 2);
    expect(sale).toEqual({ ok: true, reason: '', sold: 2, paid: 2 * price });
    expect(w.state.player.pack[good]).toBe(load[good] - 2);
    expect(far.state.player.coin).toBe(coin + 2 * price);
    expect(far.state.treasury).toBe(chest - 2 * price);
    expect(w.sellPack('shards', 1)).toMatchObject({ ok: false, reason: 'Nobody here buys that' });
    expect(w.sellPack(good, 0)).toMatchObject({ ok: false });
    const none = TRADE_GOODS.find((g) => load[g] === 0)!;
    expect(w.sellPack(none, 1)).toMatchObject({ ok: false, reason: `No ${none} in your pack` });
    sound(w, 'fenced');
    // Then the word arrives, with its heat, and that door closes too.
    const { hit: word } = runUntil(w, (now) => first(now, 'newsArrived', (e) => e.item.id === cry.id), DAY, 'word of the robbery crosses the border');
    expect(word).toMatchObject({ at: other, heat: T.robHeat });
    expect(far.state.crime.heat).toBeGreaterThanOrEqual(T.robHeat - 1);
    expect(w.sellPack(good, 1)).toMatchObject({ ok: false, reason: `${TOWNS[other]} has heard whose goods these are` });
    // Nothing halted: the emptied cart still finished its trip.
    runUntil(w, (now) => first(now, 'caravanReturned', (e) => e.id === cart.id), 2 * DAY, 'the robbed cart comes home');
    // Five days on the talk has died down and the steward buys again.
    w.tick((T.fenceDays + 1) * DAY);
    expect(knownRobber(coreOf(w), other)).toBe(false);
    expect(w.sellPack(good, 1)).toMatchObject({ ok: true, sold: 1 });
    sound(w, 'outlaw');
  });
});

// ---------------------------------------------------------------------------- the Notice Boards

function liveNotices(w: WorldSim): Contract[] {
  return w.state.contracts.filter((k) => k.state === 'open' || k.state === 'accepted');
}

/** Every camp shows itself, so the boards have work to offer from the next dawn. */
function reveal(w: WorldSim): void {
  for (const camp of w.state.camps) w.report({ type: 'campAssaulted', camp: camp.id });
}

function playerCoin(w: WorldSim, s: number): number {
  return w.settlement(s).sim.state.player.coin;
}

function playerStanding(w: WorldSim, s: number): number {
  return w.settlement(s).sim.state.player.standing;
}

describe('realm: contracts (plan 6.11)', () => {
  it('a notice is paid for when it is pinned up: escrow is always exactly the rewards on the boards, four to a board', () => {
    const w = realm(2);
    const C = w.state.rules.contracts;
    reveal(w);
    const posted: Contract[] = [];
    let refunded = 0, lapsed = 0;
    for (let i = 0; i < 9 * DAY; i++) {
      w.tick(1);
      for (const e of w.drainEvents()) {
        if (e.type === 'contractPosted') {
          posted.push(e.contract);
          expect(minuteOfDay(w.state.minute), 'boards are looked over at dawn').toBe(C.postAt);
          expect(e.contract).toMatchObject({ state: 'open', reward: C.reward[e.contract.kind], standing: C.standing[e.contract.kind], acceptedAt: 0, postedDay: dayOf(w.state.minute) });
          expect(e.contract.deadline).toBeGreaterThan(w.state.minute);
          expect(e.contract.deadline - w.state.minute).toBeLessThanOrEqual(5 * DAY);
          expect(e.contract.detail.length).toBeGreaterThan(20);
        } else if (e.type === 'contractFailed') {
          // Nobody took any of them: each lapses or is overtaken, and every coin goes back.
          const k = posted.find((x) => x.id === e.id)!;
          expect(e.refunded).toBe(k.reward);
          refunded += e.refunded;
          lapsed++;
        }
      }
      const live = liveNotices(w);
      expect(w.state.escrow).toBe(live.reduce((n, k) => n + k.reward, 0));
      for (const s of [EMERALD, REDSTONE]) {
        expect(liveOnBoard(coreOf(w), s)).toBeLessThanOrEqual(C.perBoard);
        expect(live.filter((k) => k.payer === s).reduce((n, k) => n + k.reward, 0)).toBeLessThanOrEqual(C.escrowMax);
      }
    }
    expect(posted.length).toBeGreaterThanOrEqual(8);
    expect(new Set(posted.map((k) => k.title)).size).toBeGreaterThanOrEqual(3);
    const stats = w.state.stats;
    expect(stats.contractsPosted).toBe(posted.length);
    expect(stats.escrowed).toBe(posted.reduce((n, k) => n + k.reward, 0));
    expect(stats.escrowRefunded).toBe(refunded);
    expect(stats.contractsExpired).toBe(lapsed);
    expect(stats.escrowed - stats.escrowRefunded - stats.escrowPaid).toBe(w.state.escrow);
    expect(w.audit().coin.escrow).toBe(w.state.escrow);
    // The snapshot shows one board a town, the live notices first.
    const snap = w.snapshot();
    expect(snap.boards.map((b) => [b.settlement, b.name])).toEqual([[EMERALD, 'Emerald Hollow'], [REDSTONE, 'Redstone Gorge']]);
    for (const b of snap.boards) {
      expect(b.contracts.filter((k) => k.state === 'open').length).toBe(liveOnBoard(coreOf(w), b.settlement));
      for (const k of b.contracts) expect(k).toMatchObject({ poster: b.settlement, posterName: b.name });
    }
    expect(snap.contracts.map((k) => k.id).sort()).toEqual(w.state.contracts.map((k) => k.id).sort());
    sound(w, 'boards');
  });

  it('a town down to its wage money pins up nothing', () => {
    const w = realm(2);
    reveal(w);
    let proved = false;
    for (let day = 2; day <= 8 && !proved; day++) {
      tickTo(w, day, w.state.rules.contracts.postAt - 1);
      const json = w.serialize();
      // A twin with its chests untouched posts this dawn ...
      const twin = restoreWorldSim(json);
      twin.tick(1);
      if (all(twin.drainEvents(), 'contractPosted').length === 0) continue;
      // ... but with every spare coin paid out, neither town can put up a reward.
      const bare = restoreWorldSim(json);
      for (const s of bare.settlements) s.sim.transfer(TREASURY, PLAYER, Math.max(0, s.sim.state.treasury - bare.treasuryFloor(s.id)), 'spent');
      const escrow = bare.state.escrow;
      bare.tick(1);
      expect(all(bare.drainEvents(), 'contractPosted')).toEqual([]);
      expect(bare.state.escrow).toBeLessThanOrEqual(escrow);
      for (const s of bare.settlements) expect(s.sim.state.treasury).toBeGreaterThanOrEqual(0);
      sound(bare, 'bare chests');
      proved = true;
    }
    expect(proved).toBe(true);
  });

  /** A realm saved the dawn Emerald Hollow asks for grain to be carried to a starving Redstone Gorge. */
  function urgentGrain(): { json: string; id: number } {
    const w = realm(2, QUIET);
    tickTo(w, 4, 600);
    expect(w.triggerMacro('famine', REDSTONE, 4).ok).toBe(true);
    const { hit } = runUntil(w, (now) => first(now, 'contractPosted', (e) => e.contract.kind === 'deliver' && e.contract.good === 'grain'), 3 * DAY, 'a grain delivery is posted');
    expect(hit.contract).toMatchObject({
      title: 'Deliver Urgent Grain', poster: EMERALD, to: REDSTONE, payer: REDSTONE, reward: w.state.rules.contracts.reward.deliver,
      detail: `Carry ${hit.contract.qty} grain from Emerald Hollow's yard to the steward of Redstone Gorge, who is short of it.`,
    });
    expect(hit.contract.deadline).toBe(w.state.minute + w.state.rules.contracts.deadlineMin.deliver);
    return { json: w.serialize(), id: hit.contract.id };
  }

  it('a delivery: lots out of the yard into the pack, over the border, and the reward out of escrow into the player\'s hand', () => {
    const { json, id } = urgentGrain();
    const w = restoreWorldSim(json);
    const C = w.state.rules.contracts, k = w.contract(id)!;
    // Taken from the board it hangs on, nowhere else.
    standIn(w, REDSTONE);
    expect(w.acceptContract(id)).toEqual({ ok: false, reason: 'Take it from the Notice Board in Emerald Hollow' });
    expect(w.acceptContract(999)).toEqual({ ok: false, reason: 'That notice is no longer up' });
    expect(w.deliverContract(id)).toEqual({ ok: false, reason: 'You hold no such delivery', delivered: 0 });
    standIn(w, EMERALD);
    const yard = barn(w, EMERALD, 'grain');
    expect(w.acceptContract(id)).toEqual({ ok: true, reason: '' });
    const qty = k.carried!;
    expect(qty).toBeGreaterThan(0);
    expect(k).toMatchObject({ state: 'accepted', acceptedAt: w.state.minute, qty });
    expect(w.state.player.pack.grain).toBe(qty);
    expect(barn(w, EMERALD, 'grain')).toBe(yard - qty);
    expect(first(w.drainEvents(), 'contractAccepted')).toEqual({ type: 'contractAccepted', id });
    expect(w.snapshot().player).toMatchObject({ accepted: [id], pack: { grain: qty } });
    expect(w.acceptContract(id).ok).toBe(false);
    sound(w, 'carrying');
    // Not here ...
    expect(w.deliverContract(id)).toEqual({ ok: false, reason: 'The lots are for Redstone Gorge', delivered: 0 });
    // ... there. Redstone's steward pays Emerald's yard for the grain; Redstone's escrow pays the carrier.
    standIn(w, REDSTONE);
    const hand = playerCoin(w, REDSTONE), escrow = w.state.escrow, far = barn(w, REDSTONE, 'grain');
    const chests = [treasury(w, EMERALD), treasury(w, REDSTONE)], earned = w.state.settlements[EMERALD].total.earned;
    const standing = [playerStanding(w, EMERALD), playerStanding(w, REDSTONE)];
    expect(w.deliverContract(id)).toEqual({ ok: true, reason: '', delivered: qty });
    const cost = w.state.settlements[EMERALD].total.earned - earned;
    expect(cost).toBe(Math.min(qty * w.state.settlements[EMERALD].prices.grain, Math.max(0, chests[1] - w.treasuryFloor(REDSTONE))));
    expect(w.state.player.pack.grain).toBe(0);
    expect(barn(w, REDSTONE, 'grain')).toBe(far + qty);
    expect(playerCoin(w, REDSTONE)).toBe(hand + k.reward);
    expect(w.state.escrow).toBe(escrow - k.reward);
    expect(treasury(w, EMERALD)).toBe(chests[0] + cost);
    expect(treasury(w, REDSTONE)).toBe(chests[1] - cost);
    expect(playerStanding(w, EMERALD)).toBe(standing[0] + C.standing.deliver);
    expect(playerStanding(w, REDSTONE)).toBe(standing[1] + k.standingOther);
    expect(k).toMatchObject({ state: 'done', closedDay: dayOf(w.state.minute), carried: 0 });
    expect(first(w.drainEvents(), 'contractDone')).toEqual({ type: 'contractDone', id, paid: k.reward, standing: C.standing.deliver + k.standingOther });
    expect(w.newsKnownAt(REDSTONE).find((n) => n.kind === 'contract')).toMatchObject({
      about: 'Emerald Hollow', detail: `a cultivator answered Emerald Hollow's notice and carried ${qty} grain to Redstone Gorge when it was short`,
    });
    expect(w.state.stats).toMatchObject({ contractsDone: 1, escrowPaid: k.reward });
    expect(w.deliverContract(id).ok).toBe(false);
    expect(w.abandonContract(id)).toEqual({ ok: false, reason: 'You hold no such contract' });
    sound(w, 'delivered');
    // The settled notice comes down at the next dawn.
    tickTo(w, dayOf(w.state.minute) + 1, C.postAt + 1);
    expect(w.contract(id)).toBeNull();
    sound(w, 'taken down');
  });

  it('a contract accepted, then abandoned: the lots go back to the yard and the notice goes back up, for a point of Standing', () => {
    const { json, id } = urgentGrain();
    const w = restoreWorldSim(json);
    const C = w.state.rules.contracts, k = w.contract(id)!;
    const E = w.settlement(EMERALD).sim;
    E.state.player.standing = 5;
    standIn(w, EMERALD);
    const yard = barn(w, EMERALD, 'grain'), escrow = w.state.escrow;
    expect(w.acceptContract(id).ok).toBe(true);
    const qty = k.carried!;
    w.tick(30);
    w.drainEvents();
    const mid = barn(w, EMERALD, 'grain');
    expect(w.abandonContract(id)).toEqual({ ok: true, reason: '' });
    expect(first(w.drainEvents(), 'contractAbandoned')).toEqual({ type: 'contractAbandoned', id });
    expect(k).toMatchObject({ state: 'open', acceptedAt: 0, carried: 0 });
    expect(w.state.player.pack.grain).toBe(0);
    expect(barn(w, EMERALD, 'grain')).toBe(mid + qty);
    expect(Math.abs(mid + qty - yard)).toBeLessThanOrEqual(30); // half an hour of the village's own eating and threshing
    expect(E.state.player.standing).toBe(5 - C.abandonStanding);
    // The reward never left escrow, and anyone may still take the notice.
    expect(w.state.escrow).toBe(escrow);
    expect(w.state.stats).toMatchObject({ contractsFailed: 0, contractsDone: 0 });
    expect(w.snapshot().player.accepted).toEqual([]);
    expect(w.acceptContract(id).ok).toBe(true);
    expect(w.state.player.pack.grain).toBe(k.carried);
    sound(w, 'abandoned and retaken');
    // Unclaimed, it lapses at its deadline and Redstone gets its reward back, to the coin.
    expect(w.abandonContract(id).ok).toBe(true);
    const chest = treasury(w, REDSTONE);
    let before = chest;
    const { hit: gone } = runUntil(w, (now) => {
      const e = first(now, 'contractFailed', (x) => x.id === id);
      if (!e) before = treasury(w, REDSTONE);
      return e;
    }, 2 * DAY, 'the notice lapses');
    expect(gone).toEqual({ type: 'contractFailed', id, reason: 'expired', refunded: k.reward });
    expect(w.state.minute).toBe(k.deadline);
    expect(treasury(w, REDSTONE) - before).toBeGreaterThanOrEqual(k.reward - w.settlement(REDSTONE).sim.config.wage);
    expect(w.state.stats.escrowRefunded).toBeGreaterThanOrEqual(k.reward);
    expect(E.state.player.standing).toBe(5 - 2 * C.abandonStanding);
    sound(w, 'lapsed');
  });

  it('walking off with a delivery is theft: the reward goes back, the town says so, and the law remembers', () => {
    const { json, id } = urgentGrain();
    const w = restoreWorldSim(json);
    const C = w.state.rules.contracts, k = w.contract(id)!;
    standIn(w, EMERALD);
    expect(w.acceptContract(id).ok).toBe(true);
    const qty = k.carried!;
    standIn(w, REDSTONE);
    const chest = treasury(w, REDSTONE), heat = w.settlement(EMERALD).sim.state.crime.heat;
    w.drainEvents();
    expect(w.abandonContract(id)).toEqual({ ok: true, reason: '' });
    const ev = w.drainEvents();
    expect(first(ev, 'contractFailed')).toEqual({ type: 'contractFailed', id, reason: 'abandoned with the goods', refunded: k.reward });
    expect(treasury(w, REDSTONE)).toBe(chest + k.reward);
    expect(k).toMatchObject({ state: 'failed', reason: 'abandoned with the goods', carried: 0 });
    expect(w.state.player.pack.grain).toBe(qty); // still on the player's back, and still counted
    expect(w.settlement(EMERALD).sim.state.crime.heat).toBe(heat + C.undeliveredHeat);
    expect(w.newsKnownAt(EMERALD).find((n) => n.kind === 'stole_from')).toMatchObject({
      about: 'player', weight: 4, detail: 'Emerald Hollow, keeping the grain it sent for Redstone Gorge',
    });
    expect(w.state.stats).toMatchObject({ contractsFailed: 1 });
    expect(knownRobber(coreOf(w), EMERALD)).toBe(true);
    sound(w, 'walked off');
    // Holding it past the deadline comes to the same thing.
    const v = restoreWorldSim(json);
    standIn(v, EMERALD);
    expect(v.acceptContract(id).ok).toBe(true);
    standIn(v, REDSTONE);
    const { hit: late } = runUntil(v, (now) => first(now, 'contractFailed', (e) => e.id === id), 2 * DAY, 'the delivery runs out of time');
    expect(late).toMatchObject({ reason: 'expired', refunded: k.reward });
    expect(v.state.minute).toBe(k.deadline);
    expect(v.newsKnownAt(EMERALD).some((n) => n.kind === 'stole_from' && n.about === 'player')).toBe(true);
    expect(v.state.player.pack.grain).toBe(qty);
    sound(v, 'too late');
  });

  it('three contracts at a time; cleared by the player it pays, cleared by the wardens it does not; unclaimed it lapses to the coin', () => {
    // (A deeper purse for rewards than the default, so one town can ask for all its camps at once.)
    const w = realm(1, { ...QUIET, contracts: { escrowMax: 200 } });
    const C = w.state.rules.contracts;
    reveal(w);
    // By the second dawn the boards hold a notice for each camp of robbers, for the boar and for a cave.
    tickTo(w, 2, C.postAt + 1);
    const open = (): Contract[] => liveNotices(w).filter((k) => k.kind === 'clear' || k.kind === 'hunt');
    expect(open().map((k) => k.title).sort()).toEqual(expect.arrayContaining(['Clear Roadside Bandits', 'Clear Roadside Cultists', 'Hunt Spirit Boar']));
    const bandits = open().find((k) => k.title === 'Clear Roadside Bandits')!, cult = open().find((k) => k.title === 'Clear Roadside Cultists')!;
    const boar = open().find((k) => k.title === 'Hunt Spirit Boar')!, cave = open().find((k) => k.title === 'Hunt Cave Threat');
    expect(bandits).toMatchObject({ reward: C.reward.clear, camp: campNamed(w, 'Broken Axle Camp').id, detail: 'Break up Broken Axle Camp beside the Trade Road. What they took goes back to its owners.' });
    expect(bandits.poster).toBe(campJurisdiction(coreOf(w), campNamed(w, 'Broken Axle Camp')));
    expect(bandits.deadline).toBe(w.state.minute - 1 + C.deadlineMin.clear);
    expect(boar).toMatchObject({ reward: C.reward.hunt, target: 'boar', detail: 'Bring down the spirit boar of Boar Thicket; it has been at the carts on the Trade Road.' });
    for (const k of [bandits, cult, boar]) {
      standIn(w, k.poster);
      expect(w.acceptContract(k.id)).toEqual({ ok: true, reason: '' });
    }
    expect(w.snapshot().player.accepted).toEqual([bandits.id, cult.id, boar.id].sort((x, y) => x - y));
    expect(cave).toBeTruthy();
    standIn(w, cave!.poster);
    expect(w.acceptContract(cave!.id)).toEqual({ ok: false, reason: `You already carry ${C.maxAccepted} contracts` });
    expect(cave!.state).toBe('open');
    w.drainEvents();
    // The bandits: the player does the work, and is paid where they stand.
    const axle = campNamed(w, 'Broken Axle Camp');
    const at = w.setPlayerPos(axle.site.x, axle.site.z);
    const hand = playerCoin(w, at), escrow = w.state.escrow, standing = playerStanding(w, bandits.poster);
    w.report({ type: 'campAssaulted', camp: axle.id });
    while (axle.strength > 0) w.report({ type: 'foeSlain', camp: axle.id, byPlayer: true });
    let ev = w.drainEvents();
    expect(first(ev, 'contractDone')).toEqual({ type: 'contractDone', id: bandits.id, paid: C.reward.clear, standing: C.standing.clear });
    expect(playerCoin(w, at)).toBe(hand + C.reward.clear);
    expect(w.state.escrow).toBe(escrow - C.reward.clear);
    expect(playerStanding(w, bandits.poster)).toBe(standing + C.standing.clear);
    // The cultists: the wardens get there first. No pay, no blame, and the reward goes home.
    const shrine = campNamed(w, 'Hollow Moon Shrine');
    expect(shrine.assaultUntil).toBeLessThan(w.state.minute);
    const chest = treasury(w, cult.payer);
    while (shrine.strength > 0) w.report({ type: 'foeSlain', camp: shrine.id, byPlayer: false });
    ev = w.drainEvents();
    expect(first(ev, 'contractFailed')).toEqual({ type: 'contractFailed', id: cult.id, reason: 'the wardens got there first', refunded: C.reward.clear });
    expect(treasury(w, cult.payer)).toBe(chest + C.reward.clear);
    expect(w.contract(cult.id)).toMatchObject({ state: 'failed', reason: 'the wardens got there first' });
    expect(w.state.stats).toMatchObject({ contractsDone: 1, contractsFailed: 1 });
    // The boar: nobody goes. Five days on the notice lapses, and comes down the dawn after.
    const { hit: lapsed } = runUntil(w, (now) => first(now, 'contractFailed', (e) => e.id === boar.id), 6 * DAY, 'the boar hunt lapses');
    expect(lapsed).toEqual({ type: 'contractFailed', id: boar.id, reason: 'expired', refunded: C.reward.hunt });
    expect(w.state.minute).toBe(boar.deadline);
    expect(w.contract(boar.id)).toMatchObject({ state: 'failed', closedDay: dayOf(w.state.minute) });
    tickTo(w, dayOf(w.state.minute) + 1, C.postAt + 1);
    expect(w.contract(boar.id)).toBeNull();
    expect(w.snapshot().player.accepted).toEqual([]);
    const stats = w.state.stats;
    expect(stats.escrowed - stats.escrowRefunded - stats.escrowPaid).toBe(w.state.escrow);
    expect(stats.escrowPaid).toBe(C.reward.clear);
    sound(w, 'three contracts');
  });

  it('a cave hunt counts the player\'s own kills from the moment it is taken', () => {
    const w = realm(1, QUIET);
    const C = w.state.rules.contracts;
    const { hit } = runUntil(w, (now) => first(now, 'contractPosted', (e) => e.contract.title === 'Hunt Cave Threat'), 12 * DAY, 'a cave hunt is posted');
    const k = w.contract(hit.contract.id)!, sim = w.settlement(k.poster).sim;
    expect(k).toMatchObject({ kind: 'hunt', target: 'cave', reward: C.reward.hunt, payer: k.poster });
    expect(k.need).toBeGreaterThanOrEqual(1);
    expect(k.need).toBeLessThanOrEqual(C.caveKills);
    // Kills before the notice was taken do not count.
    const den = sim.state.cave.chambers.find((c) => c.alive > k.need! + 1)!;
    expect(den).toBeTruthy();
    const chamber = den.id;
    sim.monsterSlain({ kind: 'slime', chamber, byPlayer: true });
    standIn(w, k.poster);
    expect(w.acceptContract(k.id).ok).toBe(true);
    expect(k.baseline).toBe(sim.state.player.kills);
    w.tick(1);
    expect(k.state).toBe('accepted');
    const hand = playerCoin(w, k.poster);
    for (let i = 0; i < k.need! - 1; i++) sim.monsterSlain({ kind: 'slime', chamber, byPlayer: true });
    w.tick(1);
    expect(k.state).toBe('accepted');
    sim.monsterSlain({ kind: 'slime', chamber, byPlayer: false }); // a guard's kill is a guard's
    w.tick(1);
    expect(k.state).toBe('accepted');
    sim.monsterSlain({ kind: 'slime', chamber, byPlayer: true });
    w.drainEvents();
    w.tick(1);
    expect(first(w.drainEvents(), 'contractDone')).toEqual({ type: 'contractDone', id: k.id, paid: C.reward.hunt, standing: C.standing.hunt });
    expect(playerCoin(w, k.poster)).toBeGreaterThanOrEqual(hand + C.reward.hunt);
    expect(w.newsKnownAt(k.poster).some((n) => n.kind === 'contract' && n.detail === `a cultivator answered ${TOWNS[k.poster]}'s notice and thinned the cave that raids the town`)).toBe(true);
    sound(w, 'cave hunt');
  });

  /** A realm saved the dawn a town asks for an escort (the bandits are known, and stay home). */
  function escortPosted(): { json: string; id: number } {
    const w = realm(1, QUIET);
    tickTo(w, 3, 600);
    w.report({ type: 'campAssaulted', camp: campNamed(w, 'Broken Axle Camp').id });
    const { hit } = runUntil(w, (now) => first(now, 'contractPosted', (e) => e.contract.kind === 'escort'), 10 * DAY, 'an escort is posted');
    const k = hit.contract, cart = w.caravan(k.caravan!)!;
    expect(k).toMatchObject({ title: 'Escort Caravan', poster: cart.home, payer: cart.home, reward: w.state.rules.contracts.reward.escort });
    expect(k.detail).toBe(`Ride with the ${cart.name} when it leaves the yard this morning and see it through ${TOWNS[k.to!]}'s gate unrobbed. Broken Axle Camp is watching the Trade Road.`);
    expect(minuteOfDay(k.deadline)).toBe(22 * 60);
    expect(dayOf(k.deadline)).toBe(dayOf(w.state.minute));
    return { json: w.serialize(), id: k.id };
  }

  /** Walk beside a cart, minute by minute, until `until` answers. */
  function rideWith<T>(w: WorldSim, cart: Caravan, until: (now: WorldEvent[]) => T | undefined, limit: number): T {
    return runUntil(w, (now) => {
      w.setPlayerPos(cart.x, cart.z);
      return until(now);
    }, limit, `riding with the ${cart.name}`).hit;
  }

  it('an escort is paid at the far gate to whoever rode with the cart, and to nobody else', () => {
    const { json, id } = escortPosted();
    const C = defaultRealmRules().contracts;
    // (1) taken, and ridden all the way
    const w = restoreWorldSim(json);
    const k = w.contract(id)!, cart = w.caravan(k.caravan!)!;
    standIn(w, k.to!);
    expect(w.acceptContract(id).ok).toBe(false);
    standIn(w, k.poster);
    expect(w.acceptContract(id)).toEqual({ ok: true, reason: '' });
    const standing = [playerStanding(w, k.poster), playerStanding(w, k.to!)];
    const done = rideWith(w, cart, (now) => first(now, 'contractDone', (e) => e.id === id), 17 * 60);
    expect(done).toEqual({ type: 'contractDone', id, paid: C.reward.escort, standing: C.standing.escort + k.standingOther });
    expect(cart.phase).toBe('trading');
    expect(w.state.player.settlement).toBe(k.to);
    expect(playerStanding(w, k.poster)).toBe(standing[0] + C.standing.escort);
    expect(playerStanding(w, k.to!)).toBe(standing[1] + k.standingOther);
    expect(w.newsKnownAt(k.to!).some((n) => n.kind === 'contract' && n.about === TOWNS[k.poster]
      && n.detail === `a cultivator answered ${TOWNS[k.poster]}'s notice, rode with the ${cart.name} caravan and saw it safe through the gate`)).toBe(true);
    expect(w.state.stats).toMatchObject({ contractsDone: 1, escrowPaid: C.reward.escort });
    sound(w, 'escorted');
    // (2) taken, and the player stays in bed
    const v = restoreWorldSim(json);
    standIn(v, k.poster);
    expect(v.acceptContract(id).ok).toBe(true);
    const chest = (): number => treasury(v, k.payer);
    let before = chest();
    const { hit: missed } = runUntil(v, (now) => {
      const e = first(now, 'contractFailed', (x) => x.id === id);
      if (!e) before = chest();
      return e;
    }, 17 * 60, 'the cart arrives alone');
    expect(missed).toEqual({ type: 'contractFailed', id, reason: 'you were not with the cart', refunded: C.reward.escort });
    expect(chest() - before).toBeGreaterThanOrEqual(C.reward.escort - v.settlement(k.payer).sim.config.wage);
    expect(v.state.stats).toMatchObject({ contractsFailed: 1, contractsDone: 0 });
    sound(v, 'not with the cart');
    // (3) nobody takes it
    const u = restoreWorldSim(json);
    const { hit: untaken } = runUntil(u, (now) => first(now, 'contractFailed', (x) => x.id === id), 17 * 60, 'the cart goes alone');
    expect(untaken).toMatchObject({ reason: 'the cart went without an escort', refunded: C.reward.escort });
    expect(u.state.stats).toMatchObject({ contractsFailed: 0, contractsExpired: 1 });
    sound(u, 'no escort');
    // (4) the escort turns robber on the road
    const t = restoreWorldSim(json);
    const tk = t.contract(id)!, tcart = t.caravan(tk.caravan!)!;
    standIn(t, tk.poster);
    expect(t.acceptContract(id).ok).toBe(true);
    rideWith(t, tcart, () => (tcart.phase === 'outbound' && tcart.s > 30 && units(tcart.cargo) > 0 ? true : undefined), 6 * 60);
    t.drainEvents();
    const good = TRADE_GOODS.find((g) => tcart.cargo[g] > 0)!;
    t.report({ type: 'cargoGrabbed', caravan: tcart.id, good, qty: 1, by: 'player' });
    expect(first(t.drainEvents(), 'contractFailed')).toEqual({ type: 'contractFailed', id, reason: 'the cart was robbed', refunded: C.reward.escort });
    sound(t, 'escort turned robber');
  });

  it('an escort fails if the cart is robbed, or if the player was elsewhere when the bandits came', () => {
    // Bandits come down for every laden cart; a known camp means an escort is asked for.
    const w = realm(21, { macro: { auto: false }, ...ROBBERS });
    const C = w.state.rules.contracts;
    let reasons: string[] = [], paid = 0;
    const outcome = new Map<number, string>();
    for (let day = 2; day <= 31; day++) {
      // Dawn: take any escort on offer; on even days ride with the cart, on odd days stay behind.
      tickTo(w, day, C.postAt + 1);
      const k = liveNotices(w).find((x) => x.kind === 'escort' && x.state === 'open');
      let cart: Caravan | null = null;
      if (k) {
        standIn(w, k.poster);
        expect(w.acceptContract(k.id).ok).toBe(true);
        if (day % 2 === 0) cart = w.caravan(k.caravan!);
      }
      const end = day * DAY + 300;
      while (w.state.minute < end) {
        w.tick(1);
        if (cart && k && k.state === 'accepted') w.setPlayerPos(cart.x, cart.z);
        for (const e of w.drainEvents()) {
          if (e.type === 'contractDone' && k && e.id === k.id) {
            paid += e.paid;
            outcome.set(k.id, 'done');
          } else if (e.type === 'contractFailed' && k && e.id === k.id) {
            reasons.push(e.reason);
            outcome.set(k.id, e.reason);
            expect(e.refunded).toBe(C.reward.escort);
          }
        }
      }
      if (k) expect(outcome.has(k.id), `escort ${k.id} was settled the day it was posted`).toBe(true);
    }
    reasons = [...new Set(reasons)].sort();
    expect(reasons).toEqual(expect.arrayContaining(['the cart was robbed', 'you were not with the cart']));
    for (const r of reasons) expect(['the cart was robbed', 'you were not with the cart', 'the cart came home early', 'the cart was turned back at the gate', 'expired']).toContain(r);
    // With the player beside the cart the dice lean its way (an escort counts as a guard), and some trips pay.
    expect(paid).toBeGreaterThan(0);
    expect(paid).toBe(w.state.stats.escrowPaid);
    sound(w, 'escorts on a rough road');
  });
});

// ---------------------------------------------------------------------------- news

describe('realm: news of it all (plan 6.7 - 6.11)', () => {
  it('a town hears a thing once; when a later carrier tells it again, that is `newsRepeated`', () => {
    const w = realm(1, QUIET);
    tickTo(w, 2, 600);
    const item = w.postNews(EMERALD, { kind: 'tidings', about: 'Emerald Hollow', weight: 3, detail: 'the mill wheel in Emerald Hollow has been mended' });
    w.drainEvents();
    const one = w.dispatchCourier(EMERALD, REDSTONE);
    const start = w.drainEvents();
    // A second rider sets out ten minutes behind with the same tale.
    w.tick(10);
    const two = w.dispatchCourier(EMERALD, REDSTONE);
    expect(w.caravan(two)!.news).toContain(item.id);
    // The carrier-departing hook: loading is announced before the gate, with the minute it leaves.
    expect(first(start, 'caravanLoading')).toEqual({ type: 'caravanLoading', id: one, kind: 'courier', name: w.caravan(one)!.name, at: EMERALD, to: REDSTONE, leavesAt: w.state.minute - 10 });
    expect(start.findIndex((e) => e.type === 'caravanLoading')).toBeLessThan(start.findIndex((e) => e.type === 'caravanDeparted'));
    const { hit: heard, events } = runUntil(w, (now) => first(now, 'newsArrived', (e) => e.item.id === item.id), 6 * 60, 'the tidings arrive');
    expect(heard).toMatchObject({ at: REDSTONE, carrier: one, carrierKind: 'courier', heat: 0 });
    expect(heard.item.known).toEqual([EMERALD, REDSTONE]);
    expect(all(events, 'newsRepeated').filter((e) => e.item.id === item.id)).toEqual([]);
    const { hit: again, events: later } = runUntil(w, (now) => first(now, 'newsRepeated', (e) => e.item.id === item.id), 6 * 60, 'the tidings are told again');
    expect(again).toMatchObject({ type: 'newsRepeated', at: REDSTONE, carrier: two, carrierKind: 'courier' });
    expect(all(later, 'newsArrived').filter((e) => e.item.id === item.id)).toEqual([]);
    expect(w.state.news.find((n) => n.id === item.id)!.known).toEqual([EMERALD, REDSTONE]);
    sound(w, 'told twice');
  });

  it('every carrier announces its loading with the minute it will leave, and leaves then', () => {
    const w = realm(1);
    const leaves = new Map<number, { at: number; said: number }>();
    let carts = 0, others = 0;
    for (let i = 0; i < 12 * DAY; i++) {
      w.tick(1);
      for (const e of w.drainEvents()) {
        if (e.type === 'caravanLoading') {
          expect(e.name).toBe(w.caravan(e.id)!.name);
          leaves.set(e.id, { at: e.leavesAt, said: w.state.minute });
          // A town's cart stands half an hour in its own yard.
          if (e.kind === 'cart' && e.at === w.caravan(e.id)!.home) expect(e.leavesAt - w.state.minute).toBe(w.state.trade.loadMin);
        } else if (e.type === 'caravanDeparted') {
          const told = leaves.get(e.id)!;
          expect(told, `${e.kind} ${e.id} was announced`).toBeTruthy();
          if (told.said === w.state.minute) {
            // A rider sent at once (urgent news, a gift): loading and leaving are the same moment.
            expect(e.kind).toBe('courier');
            expect(w.state.minute - told.at).toBeLessThanOrEqual(1);
          } else {
            expect(told.at).toBe(w.state.minute);
          }
          leaves.delete(e.id);
          if (e.kind === 'cart') carts++;
          else others++;
        }
      }
    }
    expect(carts).toBeGreaterThanOrEqual(12);
    expect(others).toBeGreaterThanOrEqual(6);
  });

  it('every item minted keeps the contract the towns\' tongues rely on', () => {
    // A busy realm: rough roads, a tariff, an embargo, a gift, a robbery by the player and a camp cleared.
    const w = realm(9, { threats: { ambushPct: { bandits: 6, cultists: 8, wolves: 4, boar: 10 } } });
    const seen = new Map<number, NewsItem>();
    const note = (): void => { for (const n of w.state.news) seen.set(n.id, n); };
    for (let day = 1; day <= 40; day++) {
      w.tick(DAY);
      w.drainEvents();
      if (day === 8) {
        seat(w, EMERALD);
        expect(w.setTariff(EMERALD, REDSTONE, 20).ok).toBe(true);
      }
      if (day === 12) {
        w.adjustRegard(EMERALD, REDSTONE, -30, 'A brawl at the Border Stone');
        w.declareEmbargo(EMERALD, REDSTONE);
      }
      if (day === 13) w.liftEmbargo(EMERALD, REDSTONE);
      if (day === 15) w.sendGift(EMERALD, REDSTONE, 12);
      if (day === 16) w.settlement(EMERALD).sim.state.office.holder = 0;
      if (day === 20) {
        const cart = w.state.caravans.find((c) => c.kind === 'cart')!;
        w.tick(120);
        if (cart.phase !== 'idle') {
          w.setPlayerPos(cart.x, cart.z);
          w.report({ type: 'caravanStruck', id: cart.id, by: 'player' });
        }
      }
      if (day === 25) {
        const camp = campNamed(w, 'Hollow Moon Shrine');
        w.report({ type: 'campAssaulted', camp: camp.id });
        while (camp.strength > 0) w.report({ type: 'foeSlain', camp: camp.id, byPlayer: true });
      }
      note();
    }
    const towns = new Set(TOWNS), carts = new Set(w.state.caravans.map((c) => c.name)), camps = w.state.camps.map((c) => c.name);
    const playerKinds = ['slew', 'robbery', 'robbed', 'theft', 'stole_from', 'exposed', 'rose_to_chief'];
    const townKinds = ['famine', 'famine_over', 'feast', 'feast_over', 'tariff', 'embargo', 'embargo_lifted', 'sweep', 'gift', 'contract'];
    const kinds = new Set<string>();
    for (const n of seen.values()) {
      kinds.add(n.kind);
      const where = `${n.kind}: "${n.detail}"`;
      expect(n.detail.length, where).toBeGreaterThan(8);
      // Spoken after "The road brought word that ..." or "You robbed ...": no capital unless it is a name, no full stop.
      expect(/[.!?]$/.test(n.detail), where).toBe(false);
      const named = [...towns, ...carts, ...camps].some((name) => n.detail.startsWith(name));
      if (!named) expect(n.detail[0], where).toBe(n.detail[0].toLowerCase());
      expect(n.weight, where).toBeGreaterThanOrEqual(1);
      expect(n.weight, where).toBeLessThanOrEqual(5);
      expect(n.known[0], where).toBe(n.origin);
      if (n.about === 'player') expect(playerKinds, where).toContain(n.kind);
      else expect(towns.has(n.about) || carts.has(n.about), `${where} is about ${n.about}`).toBe(true);
      if (townKinds.includes(n.kind)) expect(towns.has(n.about), `${where} is about ${n.about}`).toBe(true);
      if (n.kind === 'ambush') expect(carts.has(n.about), where).toBe(true);
      // Only what exists: no word here names a mechanic the game does not have.
      expect(/poise|stamina|mana|karma|reputation points/i.test(n.detail), where).toBe(false);
    }
    for (const k of ['famine', 'famine_over', 'ambush', 'tariff', 'embargo', 'embargo_lifted', 'gift', 'slew', 'sweep']) expect([...kinds], `some ${k} news`).toContain(k);
    expect(seen.size).toBeGreaterThanOrEqual(40);
    sound(w, 'forty days of news');
  });
});

// ---------------------------------------------------------------------------- the snapshot

describe('realm: what the Ledger is shown', () => {
  it('the snapshot carries relations, seasons, known camps, boards, ambushes and the player, as plain data', () => {
    const w = realm(21, { macro: { auto: false }, ...ROBBERS });
    seat(w, REDSTONE);
    // A Famine on, a cart stopped on the road, a notice taken.
    runUntil(w, (now) => first(now, 'contractPosted', (e) => e.contract.kind === 'clear'), 12 * DAY, 'a clear notice');
    const k = liveNotices(w).find((x) => x.kind === 'clear')!;
    standIn(w, k.poster);
    expect(w.acceptContract(k.id).ok).toBe(true);
    expect(w.triggerMacro('famine', REDSTONE, 6).ok).toBe(true);
    runUntil(w, (now) => first(now, 'ambushStarted'), 6 * DAY, 'an ambush');
    const hash = w.hash();
    const snap = w.snapshot();
    expect(JSON.parse(JSON.stringify(snap))).toEqual(snap);
    expect(w.hash(), 'a snapshot changes nothing').toBe(hash);
    const rel = w.relation(EMERALD, REDSTONE)!;
    expect(snap.relations).toEqual([{
      a: EMERALD, b: REDSTONE, names: ['Emerald Hollow', 'Redstone Gorge'], regard: rel.regard, stance: rel.stance, tariff: rel.tariff,
      embargo: false, embargoMin: 0, embargoBy: -1, incidents: rel.incidents, tariffAtA: gateTariff(w.state, REDSTONE, EMERALD), tariffAtB: gateTariff(w.state, EMERALD, REDSTONE), debt: rel.debt,
    }]);
    expect(snap.macro).toEqual([expect.objectContaining({ kind: 'famine', settlement: REDSTONE, name: 'Redstone Gorge' })]);
    expect(snap.macro[0].daysLeft).toBe(snap.macro[0].endDay - snap.day);
    // Only the camps the towns know of.
    const known = w.state.camps.filter((c) => c.known);
    expect(known.length).toBeGreaterThanOrEqual(1);
    expect(known.length).toBeLessThan(w.state.camps.length);
    expect(snap.camps.map((c) => c.id)).toEqual(known.map((c) => c.id));
    for (const row of snap.camps) {
      const camp = w.camp(row.id)!;
      expect(row).toMatchObject({ kind: camp.kind, name: camp.name, x: camp.site.x, z: camp.site.z, road: camp.road, strength: camp.strength, cap: camp.cap, cleared: camp.strength === 0, robbedDay: camp.robbedDay });
      // What a live camp is sitting on is its own secret.
      if (camp.strength > 0) expect(row.stashCoin + units(row.stashGoods)).toBe(0);
    }
    expect(snap.contracts).toEqual(w.state.contracts);
    expect(snap.boards.flatMap((b) => b.contracts.map((c) => c.id)).sort()).toEqual(w.state.contracts.map((c) => c.id).sort());
    expect(snap.ambushes).toHaveLength(1);
    expect(snap.ambushes[0]).toMatchObject({ live: false, harass: false, campName: 'Broken Axle Camp', minutesLeft: w.state.rules.threats.ambushHeadlessMin });
    expect(snap.player).toEqual({ settlement: w.state.player.settlement, name: TOWNS[w.state.player.settlement], pack: w.state.player.pack, chiefOf: [REDSTONE], accepted: [k.id] });
    expect(snap.balanced).toBe(true);
    // A copy: scribbling on it does not touch the realm.
    snap.relations[0].regard = -100;
    snap.player.pack.grain = 999;
    snap.contracts.length = 0;
    expect(w.hash()).toBe(hash);
    sound(w, 'snapshot');
    // And all of it survives a save.
    const back = restoreWorldSim(w.serialize());
    expect(back.snapshot()).toEqual(w.snapshot());
    expect(back.hash()).toBe(hash);
  });
});
