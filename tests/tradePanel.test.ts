/**
 * The counters (M1 plan §11.6): the Trade panel's model over the realm sim's vendor table and
 * quotes, the `E` prompt in front of the Inn, the Forge and the Market, and what is written up at
 * each of them.
 *
 * The model owns nothing: every purchase, sale, meal and look is the sim's own door, and the
 * realm's identities are recomputed from raw state (`expectHonest`) after every scripted click.
 */
import { describe, expect, it } from 'vitest';
import type { CounterKindId, GearCmd } from '../src/gearTypes';
import { COUNTER_REACH, CounterDesk, isCounterCmd } from '../src/npc/gear/CounterDesk';
import { COUNTER_LINES, MARKET_OPENS, MARKET_SHUTS, counterPrompt, greetingOf, shutPrompt } from '../src/npc/gear/counterLines';
import { BUY_LOTS, CounterModel, GOOD_NAME, MEAL_HEAL } from '../src/npc/gear/counterModel';
import { lookName } from '../src/npc/gear/gearModel';
import { DAY } from '../src/sim';
import { ASK_MARKUP, BAG_SLOTS, COUNTERS, LOOKS, LOOK_IDS, MARKET_HOURS, STALE_QUOTE, STARTER_KIT, TRADE_GOODS, askOf, createWorldSim, defaultWorldSpec, itemName } from '../src/sim/world';
import type { Vendor, WorldSim } from '../src/sim/world';
import { MousePanels } from '../src/ui/mousePanels';
import { CONTROLS } from '../src/ui/controls';
import { expectHonest } from './worldChecks';

const SOURCES = import.meta.glob(['../src/ui/Trade.ts', '../src/ui/gearStyles.ts', '../src/npc/gear/*.ts', '../src/gearTypes.ts', '../src/npc/PlayerJobs.ts', '../src/npc/realm/SettlementView.ts'], {
  query: '?raw', import: 'default', eager: true,
}) as Record<string, string>;
const README = (import.meta.glob('../README.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)['../README.md'];

const KINDS: readonly CounterKindId[] = ['inn', 'forge', 'market'];
const TOWNS = ['Emerald Hollow', 'Redstone Gorge'];

function realm(seed = 7): WorldSim {
  const spec = defaultWorldSpec();
  spec.rules = { macro: { auto: false }, threats: { ambushPct: { bandits: 0, cultists: 0, wolves: 0, boar: 0 } } };
  return createWorldSim({ seed, spec });
}

/** The realm at 09:00 after a day's work (or three): the towns hold stock above their reserves. */
function thirdMorning(seed = 7, days = 3): WorldSim {
  const w = realm(seed);
  w.tick(days * DAY + 9 * 60 - w.state.minute);
  return w;
}

/** Walk the player to a town the way a body reports it: the purse travels with them. */
function go(w: WorldSim, town: number): void {
  const v = vendorOf(w, town, 'inn');
  w.report({ type: 'playerAt', x: v.at.x, z: v.at.z });
  expect(w.state.player.settlement).toBe(town);
}

const vendorOf = (w: WorldSim, town: number, kind: CounterKindId): Vendor => w.vendors().find((v) => v.settlement === town && v.kind === kind)!;
const simOf = (w: WorldSim) => w.settlements[w.state.player.settlement].sim;
const purse = (w: WorldSim) => simOf(w).state.player;

/** A wage paid early: coin from the town's own treasury into the purse, so none is made. */
function pay(w: WorldSim, n: number): void {
  const S = simOf(w).state;
  expect(S.treasury).toBeGreaterThanOrEqual(n);
  S.treasury -= n;
  S.player.coin += n;
}

/** Every coin in the realm: towns, purses, escrow and stashes. */
const realmCoin = (w: WorldSim): number => w.audit().coinTotal;

function books(w: WorldSim, label: string): void {
  expectHonest(w, label);
  const snap = w.snapshot();
  expect(snap.balanced, `books balance ${label}`).toBe(true);
  expect(snap.audit.itemsOk, `items ${label}`).toBe(true);
}

function at(w: WorldSim, town: number, kind: CounterKindId): CounterModel {
  go(w, town);
  const m = new CounterModel(w);
  m.openAt(vendorOf(w, town, kind));
  return m;
}

// ---------------------------------------------------------------------------- the panel is the vendor table

describe('trade panel: every row is the sim\'s vendor table and the sim\'s prices', () => {
  it('shows exactly the goods a counter sells or buys, with the ask, the bid and the stock to spare', () => {
    const w = thirdMorning();
    for (let town = 0; town < 2; town++) {
      for (const kind of KINDS) {
        const m = at(w, town, kind), H = m.hud, sim = w.settlements[town].sim, rec = w.state.settlements[town];
        expect(H.open).toBe(true);
        expect(H.kind).toBe(kind);
        expect(H.name).toBe(vendorOf(w, town, kind).name);
        expect(H.town).toBe(TOWNS[town]);
        const goods = TRADE_GOODS.filter((g) => COUNTERS[kind].sells.includes(g) || COUNTERS[kind].buys.includes(g));
        expect(H.stock.map((r) => r.good)).toEqual(goods);
        for (const r of H.stock) {
          const sells = COUNTERS[kind].sells.includes(r.good as never), buys = COUNTERS[kind].buys.includes(r.good as never);
          expect(r.name).toBe(GOOD_NAME[r.good]);
          expect(r.ask, `${kind} ask ${r.good}`).toBe(sells ? askOf(rec.prices[r.good as 'grain']) : 0);
          expect(r.bid, `${kind} bid ${r.good}`).toBe(buys ? rec.prices[r.good as 'grain'] : 0);
          if (sells) expect(r.ask).toBeGreaterThan(rec.prices[r.good as 'grain']); // the ask is always above the bid
          expect(r.onHand).toBe(sim.tradeAvailable(r.good as 'grain'));
          expect(r.buy.map((b) => b.qty)).toEqual(sells ? [...BUY_LOTS] : []);
          expect(r.sell).toHaveLength(buys ? 2 : 0);
          // A button is the sim's quote: same verdict, same words.
          for (const b of r.buy) {
            const q = w.quoteBuy(kind, r.good as 'grain', b.qty);
            expect([b.ok, b.total, b.why]).toEqual([q.ok, q.total, q.ok ? q.note : q.reason]);
          }
        }
        expect(H.services.map((s) => s.id)).toEqual(kind === 'inn' ? ['meal'] : kind === 'forge' ? ['spoils'] : []);
        expect(H.tabs.map((t) => t.id)).toEqual(kind === 'market' ? ['counter', 'looks'] : kind === 'forge' ? ['counter', 'commission', 'reforge', 'shelf'] : ['counter']);
        expect(H.looks.map((l) => l.id).sort()).toEqual(kind === 'market' ? [...LOOK_IDS].sort() : []);
        expect(H.packCap).toBe(sim.config.playerCarryCap);
      }
    }
  });

  it('the Market lists every look with its fee, and the hours read off the sim\'s table', () => {
    const w = thirdMorning();
    const m = at(w, 0, 'market');
    for (const l of m.hud.looks) {
      expect(l.fee).toBe(LOOKS[l.id].fee);
      expect(l.slot).toBe(LOOKS[l.id].slot);
      expect(l.owned).toBe(w.state.player.loadout.unlocked.includes(l.id));
    }
    expect(m.hud.looks.filter((l) => l.owned).map((l) => l.id)).toEqual(['peasant_linen']);
    expect(m.hud.hours).toBe(`09:00 · open ${MARKET_OPENS} to ${MARKET_SHUTS}`);
    expect([MARKET_OPENS, MARKET_SHUTS]).toEqual(['06:00', '20:00']);
    expect([MARKET_HOURS.open, MARKET_HOURS.close]).toEqual([360, 1200]);
    expect(at(w, 0, 'inn').hud.hours).toBe('09:00 · open all hours');
  });
});

// ---------------------------------------------------------------------------- clicks are quote-then-act

describe('trade panel: a click is the sim\'s quote handed back, and the books balance after every one', () => {
  it('buying and selling goods at all three counters of both towns conserves coin and goods', () => {
    const w = thirdMorning();
    for (let town = 0; town < 2; town++) {
      for (const kind of KINDS) {
        const m = at(w, town, kind);
        pay(w, 40);
        const coin0 = realmCoin(w);
        for (const row of [...m.hud.stock]) {
          for (const cmd of [{ type: 'buy', good: row.good, qty: 5 }, { type: 'sell', good: row.good, qty: 2 }, { type: 'sell', good: row.good, qty: 99 }] as GearCmd[]) {
            const P = purse(w), c0 = P.coin, p0 = w.state.player.pack[row.good as 'grain'], t0 = simOf(w).state.treasury;
            const quote = cmd.type === 'buy' ? w.quoteBuy(kind, row.good as 'grain', 5) : w.quoteSell(kind, row.good as 'grain', cmd.type === 'sell' ? cmd.qty : 0);
            const out = m.dispatch(cmd);
            const label = `${TOWNS[town]} ${kind} ${cmd.type} ${row.good}`;
            expect(out.ok, label).toBe(quote.ok);
            const dPack = w.state.player.pack[row.good as 'grain'] - p0, dCoin = P.coin - c0;
            if (!out.ok) {
              // Refused in the sim's own words, and nothing moved.
              expect(out.text, label).toBe(quote.reason);
              expect([dPack, dCoin]).toEqual([0, 0]);
            } else if (cmd.type === 'buy') {
              expect([dPack, dCoin], label).toEqual([quote.qty, -quote.total]);
              expect(quote.price).toBe(askOf(w.state.settlements[town].prices[row.good as 'grain']));
            } else {
              expect([dPack, dCoin], label).toEqual([-quote.qty, quote.total]);
              expect(quote.price).toBe(w.state.settlements[town].prices[row.good as 'grain']);
            }
            // The coin went to, or came from, the town's treasury and nowhere else.
            expect(simOf(w).state.treasury - t0 + dCoin, label).toBe(0);
            expect(m.hud.note).toBe(out.text);
            expect(m.hud.noteTone).toBe(out.ok ? 'good' : 'bad');
            expect(realmCoin(w), label).toBe(coin0);
            books(w, label);
          }
        }
      }
    }
  });

  it('something was really bought and really sold (the loop above is not all refusals)', () => {
    const w = thirdMorning(7, 1);
    const m = at(w, 0, 'market');
    pay(w, 40);
    const grain = m.hud.stock.find((r) => r.good === 'grain')!;
    expect(grain.onHand).toBeGreaterThanOrEqual(5);
    const c0 = purse(w).coin;
    expect(m.dispatch({ type: 'buy', good: 'grain', qty: 5 })).toMatchObject({ ok: true, text: `Bought 5 grain for ${5 * grain.ask} coin` });
    expect(w.state.player.pack.grain).toBe(5);
    expect(m.hud.stock.find((r) => r.good === 'grain')!.yours).toBe(5);
    expect(m.dispatch({ type: 'sell', good: 'grain', qty: 2 })).toMatchObject({ ok: true, text: `Sold 2 grain for ${2 * grain.bid} coin` });
    // Bought at the ask, sold at the bid: the round trip costs the spread.
    expect(purse(w).coin).toBe(c0 - 5 * grain.ask + 2 * grain.bid);
    expect(grain.ask).toBeGreaterThan(grain.bid);
    books(w, 'round trip');
  });

  it('the Forge buys cave ore out of the pouch at its bid for ore, and nothing else from it', () => {
    const w = thirdMorning(7, 1);
    const m = at(w, 0, 'forge');
    const P = purse(w);
    expect(simOf(w).state.treasury - w.treasuryFloor(0)).toBeGreaterThan(20); // the town has coin above its floor
    P.loot.ore += 6; // what the cave dropped
    P.loot.shards += 9;
    m.refresh(true);
    const row = m.hud.services[0];
    expect(row).toMatchObject({ id: 'spoils', yours: 6, price: w.state.settlements[0].prices.ore });
    expect(row.detail).toMatch(/Ore only/);
    const c0 = P.coin, coin0 = realmCoin(w);
    const out = m.dispatch({ type: 'spoils', qty: 6 });
    expect(out.ok).toBe(true);
    expect(P.loot.ore).toBe(0);
    expect(P.loot.shards).toBe(9);
    expect(P.coin - c0).toBe(6 * row.price);
    expect(realmCoin(w)).toBe(coin0);
    books(w, 'spoils');
    expect(m.dispatch({ type: 'spoils', qty: 1 })).toMatchObject({ ok: false, text: 'No ore in your pouch' });
    // Only the Forge has a scale.
    expect(at(w, 0, 'inn').dispatch({ type: 'spoils', qty: 1 }).ok).toBe(false);
    expect(at(w, 0, 'market').dispatch({ type: 'spoils', qty: 1 }).ok).toBe(false);
  });

  it('a meal at the Inn is the old bread door: coin to the treasury, 30 health for the host to give, only to the hurt', () => {
    const w = thirdMorning();
    const m = at(w, 0, 'inn'), sim = simOf(w), P = purse(w), price = sim.config.breadPrice;
    expect(MEAL_HEAL).toBe(30);
    expect(price).toBe(2);
    const meal = () => m.hud.services[0];
    expect(meal()).toMatchObject({ id: 'meal', price });
    expect(meal().detail).toContain(`restores ${MEAL_HEAL} health`);
    // No coin.
    P.coin = 0;
    m.refresh(true);
    expect(meal().buttons[0]).toMatchObject({ ok: false, why: 'You need 2 coin (you have 0)' });
    expect(m.dispatch({ type: 'meal' })).toEqual({ ok: false, text: 'You need 2 coin (you have 0)', heal: 0 });
    pay(w, 10);
    // Not hurt.
    m.hurt = false;
    m.refresh(true);
    expect(meal().buttons[0].ok).toBe(false);
    expect(m.dispatch({ type: 'meal' })).toMatchObject({ ok: false, heal: 0 });
    expect(P.coin).toBe(10);
    // Hurt, with coin.
    m.hurt = true;
    const t0 = sim.state.treasury, coin0 = realmCoin(w);
    const bread0 = sim.state.places.inn.bin.bread + sim.state.places.barn.bin.bread;
    expect(bread0).toBeGreaterThan(0);
    expect(m.dispatch({ type: 'meal' })).toEqual({ ok: true, text: 'A meal for 2 coin · +30 health', heal: 30 });
    expect(P.coin).toBe(8);
    expect(sim.state.treasury).toBe(t0 + 2);
    expect(sim.state.places.inn.bin.bread + sim.state.places.barn.bin.bread).toBe(bread0 - 1);
    expect(realmCoin(w)).toBe(coin0);
    books(w, 'meal');
    // Only the Inn has a kitchen.
    expect(at(w, 0, 'market').dispatch({ type: 'meal' })).toMatchObject({ ok: false, heal: 0 });
  });

  it('a look is unlocked once for its fee at the Market, and only there', () => {
    const w = thirdMorning();
    const m = at(w, 0, 'market');
    pay(w, 20);
    const P = purse(w), L = w.state.player.loadout, coin0 = realmCoin(w);
    m.dispatch({ type: 'tab', tab: 'looks' });
    expect(m.hud.tab).toBe('looks');
    expect(m.dispatch({ type: 'unlock', id: 'bamboo_douli' })).toMatchObject({ ok: true });
    expect(P.coin).toBe(20 - LOOKS.bamboo_douli.fee);
    expect(L.unlocked).toContain('bamboo_douli');
    expect(L.looks.head).toBeNull(); // paid for, not put on: that is the Inventory's wardrobe
    expect(m.hud.looks.find((l) => l.id === 'bamboo_douli')).toMatchObject({ owned: true, worn: false });
    expect(m.dispatch({ type: 'unlock', id: 'bamboo_douli' })).toMatchObject({ ok: false, text: 'You already own that look' });
    expect(m.dispatch({ type: 'unlock', id: 'princess_crown' })).toMatchObject({ ok: false, text: `You need ${LOOKS.princess_crown.fee} coin (you have ${P.coin})` });
    expect(m.hud.looks.find((l) => l.id === 'princess_crown')).toMatchObject({ owned: false, ok: false });
    expect(P.coin).toBe(14);
    expect(realmCoin(w)).toBe(coin0);
    books(w, 'looks');
    expect(at(w, 0, 'forge').dispatch({ type: 'unlock', id: 'scholar_cap' }).ok).toBe(false);
    expect(w.state.player.loadout.unlocked).not.toContain('scholar_cap');
  });

  it('a shut market refuses every button with the sim\'s sentence, and a click moves nothing', () => {
    const w = thirdMorning();
    const m = at(w, 0, 'market');
    pay(w, 40);
    w.tick(13 * 60); // 22:00
    m.refresh();
    const shut = `The market is shut: it opens at ${MARKET_OPENS}`;
    for (const r of m.hud.stock) for (const b of [...r.buy, ...r.sell]) expect([b.ok, b.why]).toEqual([false, shut]);
    for (const l of m.hud.looks) if (!l.owned) expect([l.ok, l.why]).toEqual([false, shut]);
    const c0 = purse(w).coin;
    expect(m.dispatch({ type: 'buy', good: 'grain', qty: 1 })).toMatchObject({ ok: false, text: shut });
    expect(m.dispatch({ type: 'unlock', id: 'bamboo_douli' })).toMatchObject({ ok: false, text: shut });
    expect(purse(w).coin).toBe(c0);
    // The Inn and the Forge keep no hours.
    expect(at(w, 0, 'inn').hud.hours).toBe('22:00 · open all hours');
    books(w, 'night');
  });

  it('the panel follows the sim between clicks, and shuts when the player has left the town', () => {
    const w = thirdMorning();
    const m = at(w, 0, 'market');
    const s0 = m.hud.serial;
    m.refresh();
    expect(m.hud.serial).toBe(s0); // nothing changed: nothing redrawn
    pay(w, 5);
    m.refresh();
    expect(m.hud.serial).toBe(s0 + 1);
    go(w, 1);
    m.refresh();
    expect(m.hud.open).toBe(false);
    expect(m.dispatch({ type: 'buy', good: 'grain', qty: 1 }).ok).toBe(false);
    expect(STALE_QUOTE).toBe('That offer has changed: ask again');
  });

  it('a hundred days of trading at every counter leaves the books balanced', () => {
    const w = realm(11);
    const cmds: GearCmd[] = [];
    for (const g of TRADE_GOODS) cmds.push({ type: 'buy', good: g, qty: 5 }, { type: 'sell', good: g, qty: 3 });
    cmds.push({ type: 'meal' }, { type: 'spoils', qty: 2 }, { type: 'unlock', id: 'cloth_pack' }, { type: 'unlock', id: 'scholar_cap' });
    const coin0 = realmCoin(w);
    let done = 0;
    for (let day = 0; day < 100; day++) {
      w.tick(DAY);
      const town = day % 2;
      go(w, town);
      if (simOf(w).state.treasury > 60 && purse(w).coin < 30) pay(w, 20);
      if (day % 7 === 0) purse(w).loot.ore += 2; // what the cave dropped
      for (const kind of KINDS) {
        const m = at(w, town, kind);
        for (const cmd of cmds) if (m.dispatch(cmd).ok) done++;
      }
      // The pack goes back over a counter before the player walks to the other town.
      const m = at(w, town, 'market');
      for (const g of TRADE_GOODS) m.dispatch({ type: 'sell', good: g, qty: 99 });
      expect(realmCoin(w), `day ${day}`).toBe(coin0);
      if (day % 10 === 9) books(w, `day ${day}`);
    }
    expect(done).toBeGreaterThan(200);
    books(w, 'day 100');
  }, 20_000);
});

// ---------------------------------------------------------------------------- the prompt and the keys

function deskRig(w: WorldSim) {
  const pressed = new Set<string>();
  const handlers: Record<string, (() => void)[]> = {};
  const toasts: string[] = [];
  const healed: number[] = [];
  const player = {
    state: { position: { x: 0, y: 9, z: 0 }, flying: false, hp: 100, maxHp: 100 },
    heal(n: number) {
      healed.push(n);
      this.state.hp = Math.min(this.state.maxHp, this.state.hp + n);
    },
  };
  const ctx = {
    game: { mousePanel: false },
    input: { pressed: (c: string) => pressed.has(c), rawPressed: (c: string) => pressed.has(c), exitLock: () => {}, requestLock: () => {} },
    events: { on: (name: string, fn: () => void) => void (handlers[name] ??= []).push(fn) },
    audio: { play: () => {} },
    hud: { toast: (t: string) => void toasts.push(t) },
    player,
  };
  const realmLike = { world: w, get here() { return w.state.player.settlement; } };
  const panels = new MousePanels(ctx);
  const desk = new CounterDesk(ctx as never, realmLike as never, panels);
  const actors: { body: { position: { x: number; y: number; z: number } } }[] = [];
  let pumps = 0;
  const site = (id: number) => ({ id, runtime: { actors, pump: () => void pumps++, manifest: { places: { inn: { arrive: { x: 0, y: 9, z: 0 } }, forge: { arrive: { x: 0, y: 9, z: 0 } } } } } });
  const hud = { prompt: null as { key: string; text: string; detail?: string } | null, board: { open: false } };
  const stand = (v: Vendor, dx = 0) => Object.assign(player.state.position, { x: v.at.x + 0.5 + dx, y: 9, z: v.at.z + 0.5 });
  /** One frame: the town's prompt pass, then the desk's own keys. */
  const frame = (town: number, key?: string) => {
    pressed.clear();
    if (key) pressed.add(key);
    hud.prompt = null;
    desk.prompt(site(town), hud as never);
    desk.update();
  };
  return { desk, ctx, panels, hud, player, actors, toasts, healed, stand, frame, site, pumps: () => pumps, emit: (name: string) => handlers[name]?.forEach((f) => f()) };
}

describe('counter desk: the E prompt in front of the Inn, the Forge and the Market', () => {
  it('prompts within reach of each counter of the town the player is in, and not beyond it', () => {
    const w = thirdMorning();
    const R = deskRig(w);
    for (let town = 0; town < 2; town++) {
      go(w, town);
      for (const kind of KINDS) {
        const v = vendorOf(w, town, kind);
        R.stand(v, COUNTER_REACH[kind] - 0.3);
        R.frame(town);
        expect(R.hud.prompt, `${TOWNS[town]} ${kind}`).toEqual(counterPrompt(TOWNS[town], kind, v.name));
        expect(R.hud.prompt!.key).toBe('E');
        expect(R.hud.prompt!.text).toBe(`Trade at the ${v.name}`);
        R.stand(v, COUNTER_REACH[kind] + 0.3);
        R.frame(town);
        expect(R.hud.prompt, `${TOWNS[town]} ${kind} out of reach`).toBeNull();
        // The other town's view asks too (it is hydrated nearby): it is not where the player is.
        R.stand(v);
        R.frame(1 - town);
        expect(R.hud.prompt).toBeNull();
      }
    }
  });

  it('a job or dojo prompt keeps E; a forge-desk prompt keeps its own key in the detail line', () => {
    const w = thirdMorning();
    const R = deskRig(w);
    const v = vendorOf(w, 0, 'forge');
    R.stand(v);
    const job = { key: 'E', text: 'Turn in goods at the Harvest Barn' };
    R.hud.prompt = job;
    R.desk.prompt(R.site(0), R.hud as never);
    expect(R.hud.prompt).toBe(job);
    R.hud.prompt = { key: 'Y', text: 'Donate 3 ore' };
    R.desk.prompt(R.site(0), R.hud as never);
    expect(R.hud.prompt).toMatchObject({ key: 'E', text: `Trade at the ${v.name}`, detail: '[Y] Donate 3 ore' });
  });

  it('a villager right beside the player, nearer than the counter, keeps E for talking', () => {
    const w = thirdMorning();
    const R = deskRig(w);
    const v = vendorOf(w, 0, 'inn');
    R.stand(v, 3);
    R.actors.push({ body: { position: { x: v.at.x + 0.5 + 3 + 1.2, y: 9, z: v.at.z + 0.5 } } });
    R.frame(0);
    expect(R.hud.prompt).toBeNull();
    // Standing on the doorstep itself, the counter is the nearer of the two.
    R.stand(v, 0.5);
    R.frame(0);
    expect(R.hud.prompt?.key).toBe('E');
  });

  it('E opens the panel and frees the pointer; E, Esc, a blow, or walking away shuts it', () => {
    const w = thirdMorning();
    const R = deskRig(w);
    const v = vendorOf(w, 0, 'inn');
    R.stand(v);
    R.frame(0, 'KeyE');
    expect(R.desk.open).toBe(true);
    expect(R.panels.isOpen('counter')).toBe(true);
    expect(R.ctx.game.mousePanel).toBe(true);
    expect(R.desk.model.hud.name).toBe(v.name);
    // The opening press is not also the closing one (the key is still down as the panel's first frame runs).
    expect(R.desk.open).toBe(true);
    R.frame(0);
    R.frame(0);
    R.frame(0, 'KeyE');
    expect(R.desk.open).toBe(false);
    expect(R.ctx.game.mousePanel).toBe(false);
    for (const how of ['Escape', 'blow', 'walk', 'leave', 'town'] as const) {
      R.stand(v);
      go(w, 0);
      R.frame(0, 'KeyE');
      R.frame(0);
      R.frame(0);
      expect(R.desk.open, how).toBe(true);
      if (how === 'Escape') R.frame(0, 'Escape');
      else if (how === 'blow') R.emit('playerDamaged');
      else if (how === 'walk') {
        R.stand(v, COUNTER_REACH.inn + 3);
        R.frame(0);
      } else if (how === 'leave') R.desk.dispatch({ type: 'leave' });
      else {
        go(w, 1);
        R.frame(1);
      }
      expect(R.desk.open, how).toBe(false);
      expect(R.panels.any, how).toBe(false);
    }
  });

  it('a shut market shows its closed line instead, and E opens nothing', () => {
    const w = thirdMorning();
    w.tick(13 * 60); // 22:00
    const R = deskRig(w);
    for (let town = 0; town < 2; town++) {
      go(w, town);
      const v = vendorOf(w, town, 'market');
      R.stand(v);
      R.frame(town, 'KeyE');
      expect(R.desk.open).toBe(false);
      expect(R.hud.prompt).toEqual(shutPrompt(TOWNS[town], v.name));
      expect(R.hud.prompt!.key).not.toBe('E');
      expect(R.hud.prompt!.text).toBe(`The ${v.name} are shut for the night`);
      expect(R.hud.prompt!.detail).toContain(MARKET_OPENS);
      // The Inn next door is open all night.
      R.stand(vendorOf(w, town, 'inn'));
      R.frame(town);
      expect(R.hud.prompt!.key).toBe('E');
    }
    expect(shutPrompt(TOWNS[0], 'x').detail).not.toBe(shutPrompt(TOWNS[1], 'x').detail);
  });

  it('a click goes through the model, heals what a meal restores, and toasts the sim\'s refusal', () => {
    const w = thirdMorning();
    const R = deskRig(w);
    const v = vendorOf(w, 0, 'inn');
    pay(w, 10);
    R.stand(v);
    R.player.state.hp = 50;
    R.frame(0, 'KeyE');
    const out = R.desk.dispatch({ type: 'meal' });
    expect(out).toMatchObject({ ok: true, heal: MEAL_HEAL });
    expect(R.healed).toEqual([MEAL_HEAL]);
    expect(R.player.state.hp).toBe(80);
    expect(R.toasts.at(-1)).toBe('A meal for 2 coin · +30 health');
    expect(R.pumps()).toBe(1);
    R.player.state.hp = 100;
    expect(R.desk.dispatch({ type: 'meal' }).ok).toBe(false);
    expect(R.healed).toHaveLength(1);
    expect(R.desk.dispatch({ type: 'sell', good: 'grain', qty: 1 })).toMatchObject({ ok: false, text: 'No grain in your pack' });
    expect(R.toasts.at(-1)).toBe('No grain in your pack');
    books(w, 'desk');
    for (const t of ['leave', 'tab', 'buy', 'sell', 'meal', 'spoils', 'unlock']) expect(isCounterCmd({ type: t } as never), t).toBe(true);
    for (const t of ['open', 'close', 'select', 'move', 'use', 'look']) expect(isCounterCmd({ type: t } as never), t).toBe(false);
  });
});

// ---------------------------------------------------------------------------- what is written up at a counter

describe('counter lines: fit the venue and the town, and name only what the counter does', () => {
  const BUILDING: Record<string, Record<CounterKindId, string>> = {
    'Emerald Hollow': { inn: 'Drunken Crane', forge: 'Iron Crane', market: 'Hollow Market' },
    'Redstone Gorge': { inn: 'Ember Kettle', forge: 'Great Redstone Forge', market: 'Gorge Market' },
  };

  it('the buildings in the lines are the vendor table\'s own', () => {
    const w = realm();
    for (let town = 0; town < 2; town++) for (const kind of KINDS) expect(vendorOf(w, town, kind).name).toContain(BUILDING[TOWNS[town]][kind]);
  });

  it('every venue of every town has its own line, naming its own building and never the other town\'s', () => {
    expect(Object.keys(COUNTER_LINES).sort()).toEqual([...TOWNS].sort());
    const seen = new Set<string>();
    for (const town of TOWNS) {
      const other = TOWNS.find((t) => t !== town)!;
      for (const kind of KINDS) {
        const line = greetingOf(town, kind);
        expect(seen.has(line)).toBe(false);
        seen.add(line);
        expect(line, `${town} ${kind}`).toContain(BUILDING[town][kind]);
        for (const k of KINDS) expect(line, `${town} ${kind}`).not.toContain(BUILDING[other][k]);
        expect(line).not.toContain(other.split(' ')[0]);
      }
    }
    expect(seen.size).toBe(6);
    // A town the table has never heard of still gets a line for the venue.
    expect(greetingOf('Willow Ford', 'inn')).toMatch(/bread/i);
  });

  it('a line names the goods its counter trades and none it does not', () => {
    for (const town of [...TOWNS, 'Willow Ford']) {
      for (const kind of KINDS) {
        const line = greetingOf(town, kind).toLowerCase();
        const traded = new Set<string>([...COUNTERS[kind].sells, ...COUNTERS[kind].buys]);
        if (kind === 'market') expect(line).toContain('all six goods');
        for (const g of TRADE_GOODS) {
          if (kind === 'market' && !COUNTERS.market.sells.includes(g)) continue; // bought under "all six goods"
          expect(new RegExp(`\\b${g}\\b`).test(line), `${town} ${kind} ${g}`).toBe(traded.has(g));
        }
        expect(line.includes('meal'), `${town} ${kind} meal`).toBe(kind === 'inn');
        expect(line.includes('pouch'), `${town} ${kind} cave ore`).toBe(kind === 'forge');
        expect(/look|hats/.test(line), `${town} ${kind} looks`).toBe(kind === 'market');
        expect(line.includes(MARKET_SHUTS), `${town} ${kind} hours`).toBe(kind === 'market');
      }
    }
  });
});

// ---------------------------------------------------------------------------- the words on the panel

describe('trade panel: words', () => {
  it('names no stat the game does not have', () => {
    for (const [file, text] of Object.entries(SOURCES)) {
      if (!/Trade\.ts|gear\/|gearTypes|gearStyles/.test(file)) continue;
      expect(/poise/i.test(text), file).toBe(false);
    }
  });

  it('the meal is bought over the Inn\'s counter now: the old quick prompt is gone, the hook sits before Talk', () => {
    const jobs = SOURCES['../src/npc/PlayerJobs.ts'];
    expect(jobs).not.toContain('Buy bread');
    expect(jobs).not.toContain('playerBuyBread');
    const view = SOURCES['../src/npc/realm/SettlementView.ts'];
    const mentors = view.slice(view.indexOf('private mentors()'));
    expect(mentors.indexOf('this.counters?.()')).toBeGreaterThan(0);
    const interact = view.slice(view.indexOf('interact(dt: number)'));
    expect(interact.indexOf('this.mentors()')).toBeLessThan(interact.indexOf('this.society.interact'));
    expect(interact.indexOf('this.mentors()')).toBeGreaterThan(0);
  });

  it('the README and the controls table say what E does at a counter', () => {
    const e = CONTROLS.find((c) => c.keys.includes('E'))!;
    expect(e.action).toMatch(/trade/i);
    const row = README.split('\n').find((l) => l.startsWith('| `E` |'))!;
    expect(row).toMatch(/\*\*Trade\*\*/);
    for (const venue of ['Inn', 'Forge', 'Market']) expect(row).toContain(venue);
  });
});

// ---------------------------------------------------------------------------- the README states the code's numbers

/** The README's "Inventory, Market and Forge" section. */
function gearSection(): string {
  const from = README.indexOf('### Inventory, Market and Forge');
  expect(from).toBeGreaterThan(0);
  return README.slice(from, README.indexOf('### Training masters', from));
}

/** The body rows of the table whose header starts with `| head |`, as trimmed cells. */
function tableRows(text: string, head: string): string[][] {
  const lines = text.split('\n');
  const at = lines.findIndex((l) => l.startsWith(`| ${head} |`));
  expect(at, head).toBeGreaterThanOrEqual(0);
  const rows: string[][] = [];
  for (let i = at + 2; i < lines.length && lines[i].startsWith('|'); i++) rows.push(lines[i].split('|').slice(1, -1).map((c) => c.trim()));
  return rows;
}

describe('README: the Inventory and Market numbers are the sim\'s', () => {
  it('the counters table is the vendor table', () => {
    const rows = tableRows(gearSection(), 'Counter');
    expect(rows.map((r) => r[0])).toEqual(['**Inn**', '**Forge**', '**Market**']);
    KINDS.forEach((kind, i) => {
      expect(rows[i][1], `${kind} sells`).toBe(COUNTERS[kind].sells.join(', '));
      expect(rows[i][2], `${kind} buys`).toBe(COUNTERS[kind].buys.join(', '));
    });
    const w = realm(), sim = w.settlements[0].sim;
    expect(rows[0][3]).toBe(`A meal: ${sim.config.breadPrice} coin, restores ${MEAL_HEAL} health, for the hurt only`);
    expect(rows[1][3]).toMatch(/cave ore/);
    expect(rows[2][3]).toBe('Sells looks');
    expect(rows.map((r) => r[4])).toEqual(['always open', 'always open', `${MARKET_OPENS} to ${MARKET_SHUTS}`]);
    for (const v of w.vendors()) expect(v.hours === null).toBe(v.kind !== 'market');
  });

  it('the ask markup, the pack, the bag, the treasury floor and the starting kit are the code\'s', () => {
    const text = gearSection().replace(/\s+/g, ' ');
    const w = realm(), sim = w.settlements[0].sim;
    expect(text).toContain(`the **ask** is that plus ${ASK_MARKUP * 100}%, rounded up, and never less than 1 coin more`);
    for (const posted of [1, 2, 3, 4, 8, 12, 15]) expect(askOf(posted)).toBe(posted + Math.max(1, Math.ceil(posted * ASK_MARKUP)));
    expect(text).toContain(`${sim.config.playerCarryCap} of each good at most`);
    expect(text).toContain(`a ${BAG_SLOTS}-slot weapon bag`);
    expect(text).toContain(`above its floor** (${w.state.trade.floorMult} days of wages)`);
    expect(w.treasuryFloor(0)).toBe(Math.ceil(sim.state.villagers.length * sim.config.wage * w.state.trade.floorMult));
    expect(text).toContain(`You start with a ${itemName(STARTER_KIT.primary)}, a ${itemName(STARTER_KIT.launcher)} and the ${lookName(STARTER_KIT.look)} robe`);
  });

  it('the looks table lists every look the Market sells, with its slot and fee', () => {
    const rows = tableRows(gearSection(), 'Look');
    const SLOT = { head: 'Hat', back: 'Back', outfit: 'Robe' } as const;
    const sold = LOOK_IDS.filter((id) => id !== STARTER_KIT.look);
    expect(rows).toHaveLength(sold.length);
    for (const id of sold) {
      const row = rows.find((r) => r[0] === lookName(id));
      expect(row, id).toBeDefined();
      expect(row![1], id).toBe(SLOT[LOOKS[id].slot]);
      expect(Number(row![2]), id).toBe(LOOKS[id].fee);
    }
  });
});
