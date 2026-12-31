/**
 * The WorldBridge against the realm's own producers: nothing here is a hand-made event unless the
 * test says so.
 *  - a quiet 100 days and a scripted 64 (a gift, a tariff, an embargo, notices done / given up /
 *    failed, a cart robbed, a camp cleared, famines in both towns): the prose, the delay of news,
 *    the books and the coin mirrors, determinism, saves
 *  - every news kind the realm mints, spoken in both towns in all six voices
 *  - heat for a robbed cart is the realm's and is added once; regard is applied once, by `sync`
 */
import { describe, expect, it } from 'vitest';
import * as S from '../src/social/index';
import type { Block, SocialState } from '../src/social/index';
import { DAY, PLAYER, dayOf } from '../src/sim';
import { createWorldSim, restoreWorldSim } from '../src/sim/world';
import type { Caravan, NewsItem, WorldEvent, WorldSim } from '../src/sim/world';
import { WorldBridge } from '../src/bridge';
import type { BridgeEvent } from '../src/bridge';

const EMERALD = 0, REDSTONE = 1;
const TOWNS = [EMERALD, REDSTONE] as const;
const VOICES = ['blunt', 'courtly', 'hothead', 'sly', 'pious', 'shy'] as const;
const newsBlock: Block = { verb: 'ask_about', topic: { t: 'rumor' } };
const said = (r: S.Reply): string => S.partsText(r.parts);

/** What no line at all may contain: a value that was not there. */
const BROKEN = /undefined|NaN|\[object|Infinity/;
/** ...and what no line about the realm may contain either: the marks an empty name or an unfilled slot leaves. */
const HOLE = /undefined|NaN|\[object|Infinity|[{}[\]]| {2}| [,.;:!?]|^\s|\s$| 's\b|""|''|\(\)/;

// ------------------------------------------------------------------ driving the realm

interface Line { minute: number; town: number; card: string; text: string }

interface Run {
  w: WorldSim;
  wb: WorldBridge;
  events: { minute: number; e: WorldEvent }[];
  /** Every chronicle entry of both towns, stamped with the minute it was written. */
  lines: Line[];
  /** Every news item the realm posted, stamped with the minute it was posted. */
  news: { minute: number; item: NewsItem }[];
  town: { minute: number; e: BridgeEvent }[][];
  marks: Record<string, number>;
  audits: number;
  w0: number;
  seenLine: number[];
  seenNews: number;
  /** While set: each town's heat, every minute. */
  tracing: boolean;
  heat: { minute: number; h: number[] }[];
}

function start(seed: number): Run {
  const w = createWorldSim({ seed });
  const wb = new WorldBridge(w);
  return { w, wb, events: [], lines: [], news: [], town: [[], []], marks: {}, audits: 0, w0: w.audit().w0, seenLine: [0, 0], seenNews: 0, tracing: false, heat: [] };
}

function note(r: Run): void {
  const now = r.w.state.minute;
  for (const t of TOWNS) {
    const C = r.wb.society(t).chronicle;
    let k = C.length;
    while (k > 0 && C[k - 1].n > r.seenLine[t]) k--;
    for (; k < C.length; k++) r.lines.push({ minute: now, town: t, card: C[k].card, text: C[k].text });
    if (C.length > 0) r.seenLine[t] = C[C.length - 1].n;
    for (const e of r.wb.bridge(t).drain()) if (e.type === 'heat' || e.type === 'crimeReport') r.town[t].push({ minute: now, e });
  }
  for (const item of r.w.state.news) if (item.id > r.seenNews) r.news.push({ minute: now, item: { ...item, known: [...item.known] } });
  for (const item of r.w.state.news) if (item.id > r.seenNews) r.seenNews = item.id;
}

function step(r: Run, minutes: number): void {
  for (let i = 0; i < minutes; i++) {
    const ev = r.wb.advance(1);
    const now = r.w.state.minute;
    for (const e of ev) r.events.push({ minute: now, e });
    note(r);
    if (r.tracing) r.heat.push({ minute: now, h: TOWNS.map((t) => heat(r, t)) });
    if (now % DAY === 0) {
      // Midnight: the realm's books, and each society's mirror of its town's wallets.
      const a = r.w.audit();
      expect(a.balanced, `realm audit, day ${dayOf(now)}`).toBe(true);
      expect(a.coinDrift).toBe(0);
      expect(a.negative).toBe(false);
      expect(a.w0, 'no coin was founded or minted').toBe(r.w0);
      for (const t of TOWNS) {
        const b = r.wb.bridge(t), st = b.sim.state;
        b.suggestions(0); // any social call mirrors first
        expect(b.social.people[0].coin).toBe(st.player.coin);
        for (let v = 0; v < st.villagers.length; v++) expect(b.social.people[v + 1].coin, st.villagers[v].name).toBe(st.villagers[v].coin);
      }
      r.audits++;
    }
  }
}

const toDay = (r: Run, day: number, minute = 600): void => step(r, (day - 1) * DAY + minute - r.w.state.minute);
const seat = (r: Run, s: number): void => { r.w.settlement(s).sim.state.office.holder = PLAYER; };
const standIn = (r: Run, s: number): number => { const g = r.w.settlement(s).sim.layout.gateRoad; return r.w.setPlayerPos(g.x, g.z); };
const heat = (r: Run, s: number): number => r.w.settlement(s).sim.state.crime.heat;
const name = (r: Run, s: number): string => r.w.settlement(s).sim.name;
/** A town's lines about the realm (what the bridge wrote: the `Realm` and `News` cards). */
const linesOf = (r: Run, town: number, re: RegExp): Line[] => r.lines.filter((l) => l.town === town && (l.card === 'Realm' || l.card === 'News') && re.test(l.text));
const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The player takes everything a laden cart on the road carries. Returns the town whose stretch it was. */
function rob(r: Run, cart: Caravan): number {
  const at = r.w.setPlayerPos(cart.x, cart.z);
  r.w.report({ type: 'caravanStruck', id: cart.id, by: 'player' });
  for (const g of ['grain', 'bread', 'wood', 'ore', 'iron', 'tools'] as const) if (cart.cargo[g] > 0) r.w.report({ type: 'cargoGrabbed', caravan: cart.id, good: g, qty: cart.cargo[g], by: 'player' });
  r.w.report({ type: 'purseGrabbed', caravan: cart.id, by: 'player' });
  return at;
}

/** Wait (up to `days`) for a cart with coin in its purse out on the road, on `side`'s stretch of it. */
function ladenCart(r: Run, side: number, days = 8): Caravan {
  const road = r.w.state.roads[0];
  for (let i = 0; i < days * DAY; i++) {
    const c = r.w.state.caravans.find((x) => x.kind === 'cart' && x.phase === 'outbound' && x.purse + x.cargo.grain + x.cargo.iron + x.cargo.wood > 0
      && (side === road.a ? x.s > 30 && x.s < road.borderS - 10 : x.s > road.borderS + 10 && x.s < road.length - 30));
    if (c) return c;
    step(r, 1);
  }
  throw new Error('no laden cart on that stretch of road');
}

/** Everything a townsperson would say about the news, on a copy of the society (the run is not touched). */
function spokenLines(soc: SocialState): string[] {
  const st = S.deserialize(S.serialize(soc));
  const me = st.playerId, out: string[] = [];
  const folk = st.people.filter((p) => !p.isPlayer && p.alive);
  for (const p of folk) out.push(said(S.speak(st, me, p.id, newsBlock, { private: true })));
  for (const f of st.facts) {
    if (!f.afar && f.verb !== 'tidings') continue;
    const teller = folk.find((p) => S.believes(st, p.id, f.id) && p.id !== f.subject);
    if (!teller) continue;
    const hearer = folk.find((p) => p.id !== teller.id && !S.knows(st, p.id, f.id)) ?? folk.find((p) => p.id !== teller.id)!;
    out.push(S.partsText(S.speak(st, teller.id, hearer.id, { verb: 'tell_about', factId: f.id }, { private: true }).said));
  }
  return out;
}

/** No holes, and nothing of the other town's own places, in a town's chronicle or its people's mouths. */
function assertProse(r: Run): void {
  for (const t of TOWNS) {
    const o = t === EMERALD ? REDSTONE : EMERALD;
    const own = r.wb.society(t).places.map((p) => p.name);
    const theirs = r.wb.society(o).places.map((p) => p.name).filter((n) => !own.some((m) => m.includes(n)));
    const check = (text: string, what: string, strict = true): void => {
      expect(text, what).not.toMatch(strict ? HOLE : BROKEN);
      for (const n of theirs) expect(text.includes(n), `${what}: ${name(r, t)} names ${name(r, o)}'s ${n}: ${text}`).toBe(false);
    };
    const mine = r.lines.filter((l) => l.town === t);
    expect(mine.length).toBeGreaterThan(200);
    for (const l of mine) {
      const realm = l.card === 'Realm' || l.card === 'News';
      check(l.text, `${name(r, t)} chronicle (${l.card})`, realm);
      if (realm) expect(l.text, l.text).toMatch(/^[A-Z"].*[.!?]$/);
    }
    const spoken = spokenLines(r.wb.society(t));
    expect(spoken.length).toBeGreaterThan(20);
    for (const s of spoken) check(s, `${name(r, t)} spoken`);
  }
}

// ------------------------------------------------------------------ the two long runs

let quietRun: Run | null = null;
function quiet(): Run {
  if (quietRun) return quietRun;
  const r = start(1);
  step(r, 100 * DAY);
  return (quietRun = r);
}

/** 64 days in which everything the player can do to the realm is done once. */
function eventful(seed: number): Run {
  const r = start(seed);
  const w = r.w;
  // Day 3: the seat of Emerald Hollow, and a gift to the neighbours.
  toDay(r, 3);
  seat(r, EMERALD);
  expect(w.sendGift(EMERALD, REDSTONE, 12).ok).toBe(true);
  r.marks.gift = w.state.minute;
  // Day 4: a tariff by decree.
  toDay(r, 4);
  seat(r, EMERALD);
  expect(w.setTariff(EMERALD, REDSTONE, 30)).toEqual({ ok: true, reason: '' });
  r.marks.tariff = w.state.minute;
  // Day 5, with Redstone's cart already on the road: the gate is closed to it.
  toDay(r, 5, 300);
  for (let i = 0; i < DAY && !w.state.caravans.some((c) => c.kind === 'cart' && c.home === REDSTONE && c.phase === 'outbound'); i++) step(r, 1);
  step(r, 20);
  seat(r, EMERALD);
  expect(w.declareEmbargo(EMERALD, REDSTONE)).toEqual({ ok: true, reason: '' });
  r.marks.embargo = w.state.minute;
  // Day 8: famine in Redstone Gorge. A notice goes up for grain; the player carries it.
  toDay(r, 8);
  expect(w.triggerMacro('famine', REDSTONE, 4).ok).toBe(true);
  r.marks.famineR = w.state.minute;
  let grain = -1;
  for (let i = 0; i < 3 * DAY && grain < 0; i++) {
    step(r, 1);
    for (const k of w.state.contracts) if (k.kind === 'deliver' && k.state === 'open') grain = k.id;
  }
  expect(grain, 'a delivery notice in the famine').toBeGreaterThan(0);
  standIn(r, w.contract(grain)!.poster);
  expect(w.acceptContract(grain)).toEqual({ ok: true, reason: '' });
  step(r, 30);
  standIn(r, w.contract(grain)!.to!);
  expect(w.deliverContract(grain).ok).toBe(true);
  r.marks.delivered = w.state.minute;
  r.marks.grain = grain;
  // Day 20: a notice taken up and given up; day 22: one taken up and left to lapse.
  toDay(r, 20);
  standIn(r, EMERALD);
  step(r, 1);
  const first = w.state.contracts.find((k) => k.state === 'open' && k.poster === EMERALD && k.kind !== 'deliver')!;
  expect(w.acceptContract(first.id)).toEqual({ ok: true, reason: '' });
  step(r, 60);
  expect(w.abandonContract(first.id).ok).toBe(true);
  r.marks.abandoned = w.state.minute;
  toDay(r, 22);
  const second = w.state.contracts.find((k) => k.state === 'open' && k.poster === EMERALD && k.kind !== 'deliver')!;
  expect(w.acceptContract(second.id)).toEqual({ ok: true, reason: '' });
  r.marks.taken = w.state.minute;
  // Day 30: the Chief of Emerald Hollow robs a cart on Redstone Gorge's stretch of the road.
  toDay(r, 30, 330);
  seat(r, EMERALD);
  const cart = ladenCart(r, REDSTONE);
  seat(r, EMERALD);
  r.marks.heatE = heat(r, EMERALD);
  r.marks.heatR = heat(r, REDSTONE);
  r.marks.robbedIn = rob(r, cart);
  r.marks.robbed = w.state.minute;
  r.marks.heatAtOnce = heat(r, REDSTONE);
  // (For three days the Chief keeps the seat and both towns' heat is watched.)
  r.tracing = true;
  for (let i = 0; i < 3 * DAY; i++) { seat(r, EMERALD); step(r, 1); }
  r.tracing = false;
  // Day 40: the same Chief clears a camp.
  toDay(r, 40);
  seat(r, EMERALD);
  const camp = w.state.camps.find((c) => c.strength > 0 && c.kind !== 'boar' && c.kind !== 'wolves')!;
  r.marks.clearedIn = w.setPlayerPos(camp.site.x, camp.site.z);
  w.report({ type: 'campAssaulted', camp: camp.id });
  while (camp.strength > 0) w.report({ type: 'foeSlain', camp: camp.id, byPlayer: true });
  r.marks.cleared = w.state.minute;
  // Day 50: famine in Emerald Hollow.
  toDay(r, 50);
  standIn(r, EMERALD);
  expect(w.triggerMacro('famine', EMERALD, 4).ok).toBe(true);
  r.marks.famineE = w.state.minute;
  toDay(r, 65, 0);
  return r;
}

let eventfulRun: Run | null = null;
const busy = (): Run => eventfulRun ?? (eventfulRun = eventful(2));


// ------------------------------------------------------------------ reading a finished run

const other = (t: number): number => (t === EMERALD ? REDSTONE : EMERALD);
const place = (r: Run, t: number, key: string): string => r.wb.bridge(t).placeName(key);
/** A news detail as it is spoken: the realm's words, less a closing full stop. */
const asSpoken = (d: string): string => d.trim().replace(/\.+$/, '');
const arrivalsOf = (r: Run, at: number, id: number): { minute: number; e: WorldEvent }[] =>
  r.events.filter((x) => x.e.type === 'newsArrived' && x.e.at === at && x.e.item.id === id);

/**
 * The rule every line about the realm obeys: a town is told at once only of what the realm posted
 * in that town (given out at its hall, posted at its gate, or run in from its stretch of road);
 * anything else is in its chronicle at the minute a carrier brought it, and not before.
 */
function assertNewsTravels(r: Run): void {
  let carried = 0, local = 0, runners = 0;
  for (const l of r.lines) {
    const t = l.town;
    if (l.card === 'News') {
      const m = /^(.+?) brought (?:word to [^:]+|the same word again): (.+)\.$/.exec(l.text);
      expect(m, l.text).not.toBeNull();
      if (m![1].indexOf('A runner') === 0) {
        expect(m![1]).toBe(`A runner from the ${place(r, t, 'gate')}`);
        expect(r.news.some((n) => n.minute === l.minute && n.item.origin === t), `nothing was posted in ${name(r, t)}: ${l.text}`).toBe(true);
        runners++;
      } else {
        expect(r.events.some((x) => x.minute === l.minute && (x.e.type === 'newsArrived' || x.e.type === 'newsRepeated') && x.e.at === t), `no carrier came in: ${l.text}`).toBe(true);
        carried++;
      }
    } else if (l.card === 'Realm') {
      const m = /^It was (given out|posted) at the (.+?) that (.+)\.$/.exec(l.text);
      if (!m) continue;
      expect(m[2]).toBe(place(r, t, m[1] === 'posted' ? 'gate' : 'hall'));
      expect(r.news.some((n) => n.minute === l.minute && asSpoken(n.item.detail) === m[3] && (n.item.origin === t || n.item.about === name(r, t))), `not this town's news: ${l.text}`).toBe(true);
      local++;
    }
  }
  expect(carried).toBeGreaterThan(20);
  expect(local).toBeGreaterThan(4);
  expect(runners).toBeGreaterThan(2);
}

/** Each famine: given out at the hall of the town it struck that minute; the neighbours wait for a carrier. */
function assertFamines(r: Run): void {
  const road = r.w.state.roads[0];
  const fastest = Math.floor(road.length / r.w.state.trade.classes.courier.speed);
  expect(fastest).toBeGreaterThan(60);
  for (const s of TOWNS) {
    const o = other(s);
    const started = r.events.filter((x) => x.e.type === 'macroStarted' && x.e.kind === 'famine' && x.e.settlement === s);
    expect(started.length, `${name(r, s)} had a famine`).toBeGreaterThan(0);
    let heard = 0;
    for (const st of started) {
      const posted = r.news.find((n) => n.minute === st.minute && n.item.kind === 'famine' && n.item.origin === s);
      expect(posted, `the realm posted the famine of day ${dayOf(st.minute)}`).toBeDefined();
      const D = posted!.item.detail;
      expect(D).toContain(`famine has struck ${name(r, s)}`);
      const home = r.lines.filter((l) => l.town === s && l.minute >= st.minute && l.text.includes(D));
      expect(home[0]).toEqual({ minute: st.minute, town: s, card: 'Realm', text: `It was given out at the ${place(r, s, 'hall')} that ${D}.` });
      const arrival = arrivalsOf(r, o, posted!.item.id)[0];
      const there = r.lines.filter((l) => l.town === o && l.minute >= st.minute && l.text.includes(D));
      if (!arrival) {
        expect(there.length, `${name(r, o)} knew of a famine nobody had brought word of`).toBe(0);
        continue;
      }
      expect(arrival.minute - st.minute, 'no rider is faster than the road is long').toBeGreaterThanOrEqual(fastest);
      expect(arrival.minute - st.minute).toBeLessThan(2 * DAY);
      expect(there.length).toBeGreaterThan(0);
      expect(there[0].minute).toBe(arrival.minute);
      expect(there[0].card).toBe('News');
      expect(there[0].text).toMatch(/ brought word to [^:]+: The road brought word that famine has struck /);
      heard++;
    }
    expect(heard, `${name(r, o)} heard of a famine in ${name(r, s)}`).toBeGreaterThan(0);
  }
}

/** A carrier's repeat is never a second story: as many first tellings of a story, at most, as carriers that brought it new. */
function assertNoSecondFacts(r: Run): void {
  const repeats = r.events.filter((x) => x.e.type === 'newsRepeated').length;
  expect(repeats).toBeGreaterThan(5);
  expect(r.wb.stats.repeated).toBe(repeats);
  expect(r.wb.stats.delivered).toBe(r.events.filter((x) => x.e.type === 'newsArrived').length);
  expect(r.wb.stats.minted + r.wb.stats.supported).toBeLessThanOrEqual(r.wb.stats.delivered);
  for (const t of TOWNS) {
    const first: Record<string, number> = {};
    for (const l of r.lines) {
      if (l.town !== t || l.card !== 'News') continue;
      const m = /^.+? brought word to [^:]+: (.+)\.$/.exec(l.text);
      if (m) first[m[1]] = (first[m[1]] ?? 0) + 1;
    }
    const brought: Record<string, number> = {};
    for (const n of r.news) if (n.item.known.indexOf(t) >= 0 || arrivalsOf(r, t, n.item.id).length > 0) brought[asSpoken(n.item.detail)] = (brought[asSpoken(n.item.detail)] ?? 0) + 1;
    for (const text of Object.keys(first)) {
      const detail = Object.keys(brought).find((d) => d !== '' && text.endsWith(d));
      if (detail) expect(first[text], `${name(r, t)} was told afresh, more often than it was brought: ${text}`).toBeLessThanOrEqual(brought[detail]);
    }
    // No story is alive twice over in a town's heads.
    const soc = r.wb.society(t), seen: Record<string, number> = {};
    for (const f of soc.facts) {
      if (f.verb !== 'tidings' || f.detail === null) continue;
      if (seen[f.detail] !== undefined) expect(f.day - seen[f.detail], `${name(r, t)}: "${f.detail}" twice within the week`).toBeGreaterThan(8);
      seen[f.detail] = f.day;
    }
  }
}

// ------------------------------------------------------------------ the quiet hundred days

describe('WorldBridge on the realm as it runs: a quiet hundred days', () => {
  it('writes whole sentences, in each town\'s own words and places, and does not flood the chronicle', () => {
    const r = quiet();
    expect(r.audits).toBe(100);
    assertProse(r);
    for (const t of TOWNS) {
      const realm = r.lines.filter((l) => l.town === t && l.card === 'Realm');
      // Two carts and a peddler come and go; beyond that the realm is a few lines a week.
      const traffic = realm.filter((l) => / (left|came in|came home) by the /.test(l.text));
      expect(traffic.length).toBeLessThan(4 * 100);
      expect(realm.length - traffic.length).toBeLessThan(100);
      for (const l of realm) expect(l.text.includes(place(r, t, 'gate')) || l.text.includes(place(r, t, 'hall')) || /credit|owed|^You /.test(l.text), l.text).toBe(true);
      // Nobody writes down a cart being loaded, a sale, a notice going up or one lapsing unread.
      for (const l of realm) expect(l.text).not.toMatch(/loading|loaded|sold|notice|A courier (from|riding)/i);
    }
    // The realm's own wording: a peddler is not a caravan, and a list reads as one.
    const details = r.news.map((n) => n.item.detail);
    expect(details.some((d) => /^the (Green Banner|Red Anvil) caravan was robbed on the Trade Road by \w+ from [A-Z][\w ]+ and lost \d+ \w+( and \d+ \w+|(, \d+ \w+)+ and \d+ \w+)?$/.test(d))).toBe(true);
    for (const d of details) {
      expect(d).not.toMatch(/the Old Pan the Peddler caravan|, \d+ coin$| and lost$| and and /);
      if (/ lost /.test(d)) expect(d).toMatch(/ and lost \d+ \w+( and \d+ \w+|(, \d+ \w+)+ and \d+ \w+)?$/);
    }
  }, 20_000);

  it('gives a famine out at once where it struck, and tells the other town when a carrier gets there', () => {
    const r = quiet();
    assertFamines(r);
    assertNewsTravels(r);
    // The realm's own log has it all at the minute it happened, whoever in the towns knows.
    expect(r.wb.feed().some((f) => /^Famine has struck (Emerald Hollow|Redstone Gorge)\.$/.test(f.text))).toBe(true);
  });

  it('a second carrier with the same news strengthens the story and never mints a second one', () => {
    assertNoSecondFacts(quiet());
  });

  it('is deterministic over the hundred days', () => {
    const r = quiet();
    const twin = new WorldBridge(createWorldSim({ seed: 1 }));
    twin.advance(100 * DAY);
    expect(twin.hash()).toBe(r.wb.hash());
    expect(twin.chronicleText(1)).toBe(r.wb.chronicleText(1));
    expect(twin.stats).toEqual(r.wb.stats);
  });

  it('a save in the middle of a famine, and one in the middle of an ambush, resume to the same realm', () => {
    const r = start(3);
    // Into the first famine, and a day on.
    while (!r.events.some((x) => x.e.type === 'macroStarted' && x.e.kind === 'famine')) step(r, 1);
    step(r, DAY + 300);
    const famine = r.events.find((x) => x.e.type === 'macroStarted' && x.e.kind === 'famine')!.e;
    expect(famine.type === 'macroStarted' && r.events.some((x) => x.e.type === 'macroEnded' && x.e.id === famine.id)).toBe(false);
    const saves: { world: string; bridge: string; hash: string }[] = [];
    const save = (): void => { saves.push({ world: r.w.serialize(), bridge: JSON.stringify(r.wb.serialize()), hash: r.wb.hash() }); };
    save();
    // On to the minute a cart is stopped on the road.
    for (let n = r.events.length; !r.events.slice(n).some((x) => x.e.type === 'ambushStarted');) step(r, 1);
    expect(r.w.state.ambushes.length).toBeGreaterThan(0);
    save();
    step(r, 6 * DAY);
    for (const s of saves) {
      const w2 = restoreWorldSim(s.world);
      const wb2 = new WorldBridge(w2, { saved: JSON.parse(s.bridge) });
      expect(wb2.hash()).toBe(s.hash);
      wb2.advance(r.w.state.minute - w2.state.minute);
      expect(wb2.hash()).toBe(r.wb.hash());
      expect(wb2.chronicleText(1)).toBe(r.wb.chronicleText(1));
      expect(wb2.feed()).toEqual(r.wb.feed());
      expect(wb2.stats).toEqual(r.wb.stats);
    }
  });
});

// ------------------------------------------------------------------ the eventful sixty-four

describe('WorldBridge on the realm as it runs: everything the player can do to it', () => {
  it('one line for each thing a townsperson would talk about, in the town that saw it', () => {
    const r = busy();
    const E = (re: RegExp): Line[] => linesOf(r, EMERALD, re), R = (re: RegExp): Line[] => linesOf(r, REDSTONE, re);
    const at = (l: Line[]): number[] => l.map((x) => x.minute);

    // The gift: seen off at one gate, given out at the other hall when the courier gets there.
    expect(at(E(/^A courier left by the South Gate with a gift of 12 coin for Redstone Gorge\.$/))).toEqual([r.marks.gift + 1]);
    const given = r.events.find((x) => x.e.type === 'giftDelivered')!;
    expect(given.minute).toBeGreaterThan(r.marks.gift + 60);
    expect(at(R(/^It was given out at the Red Anvil Hall that Emerald Hollow sent Redstone Gorge a gift of 12 coin\.$/))).toEqual([given.minute]);
    expect(R(/gift/).length).toBe(1);
    // The giver hears that it arrived when a carrier is back.
    const back = E(/brought word to [^:]+: The road brought word that Emerald Hollow sent Redstone Gorge a gift of 12 coin\.$/);
    expect(back.length).toBe(1);
    expect(back[0].minute).toBeGreaterThan(given.minute);

    // The tariff: posted at the gate that set it; the other town has it from a carrier, and answers.
    expect(at(E(/^It was posted at the South Gate that Emerald Hollow set its gate tariff on Redstone Gorge's carts to 30%\.$/))).toEqual([r.marks.tariff + 1]);
    const heardTariff = R(/brought word to [^:]+: The road brought word that Emerald Hollow set its gate tariff on Redstone Gorge's carts to 30%\.$/);
    expect(heardTariff.length).toBe(1);
    expect(heardTariff[0].minute).toBeGreaterThan(r.marks.tariff + 60);
    expect(R(/^It was posted at the West Gate that Redstone Gorge answered with a 30% tariff of its own\.$/).length).toBe(1);

    // The embargo: posted, and the cart that was already on the road is turned back at the gate.
    expect(at(E(/^It was posted at the South Gate that Emerald Hollow closed its gate to Redstone Gorge's carts for 2 days\.$/))).toEqual([r.marks.embargo + 1]);
    const turned = r.events.filter((x) => x.e.type === 'caravanArrived' && x.e.turnedBack === true);

    expect(turned.length).toBeGreaterThan(0);
    // (A closed gate is closed both ways: Emerald Hollow's own cart is sent home from the other end.)
    const turnedAt = (t: number): number[] => turned.filter((x) => x.e.type === 'caravanArrived' && x.e.at === t).map((x) => x.minute);
    expect(turnedAt(EMERALD).length).toBe(1);
    expect(at(E(/^The Red Anvil caravan was turned back at the South Gate: the gate is closed to Redstone Gorge's carts\.$/))).toEqual(turnedAt(EMERALD));
    expect(at(R(/^The Green Banner caravan was turned back at the West Gate: the gate is closed to Emerald Hollow's carts\.$/))).toEqual(turnedAt(REDSTONE));
    expect(E(/turned back/).length + R(/turned back/).length).toBe(turned.length);
    expect(E(/^It was posted at the South Gate that Emerald Hollow lifted its embargo\.$/).length).toBe(1);
    expect(R(/brought word to [^:]+: The road brought word that Emerald Hollow lifted its embargo\.$/).length).toBe(1);

    // The grain notice: taken up in the town that posted it, paid for where the grain was set down.
    const k = r.events.find((x) => x.e.type === 'contractDone')!;
    expect(k.e.type === 'contractDone' && k.e.id).toBe(r.marks.grain);
    const paid = k.e.type === 'contractDone' ? k.e.paid : 0;
    expect(paid).toBeGreaterThan(0);
    expect(E(/^You took up the notice "Deliver Urgent Grain": \d+ coin when it is done\.$/).length).toBe(1);
    expect(R(/notice/).map((l) => l.text)).toEqual([`You did Emerald Hollow's notice "Deliver Urgent Grain" and were paid ${paid} coin.`]);
    // Redstone's people know of it all the same (it is the word in town), and Emerald hears by the road.
    const deed = r.news.find((n) => n.item.kind === 'contract')!;
    expect(deed.item.origin).toBe(REDSTONE);
    expect(deed.item.detail).toMatch(/^a cultivator answered Emerald Hollow's notice and carried \d+ grain to Redstone Gorge when it was short$/);
    expect(E(/brought word to [^:]+: The road brought word that a cultivator answered Emerald Hollow's notice/).length).toBe(1);

    // A notice given up, and one left to lapse: the player's own, and nobody else's lapsed notices.
    expect(at(E(/^You gave up the notice "[A-Z][\w ]+"\. It cost you Standing in Emerald Hollow\.$/))).toEqual([r.marks.abandoned + 1]);
    const failed = E(/^The notice you took up, "[A-Z][\w ]+", came to nothing: [a-z][\w ]+\.$/);
    expect(failed.length).toBe(1);
    expect(failed[0].minute).toBeGreaterThan(r.marks.taken);
    expect(r.events.filter((x) => x.e.type === 'contractFailed').length).toBeGreaterThan(20);
    expect(E(/notice/).length).toBe(3 + 1 + 1 + 1); // three taken up, one given up, one lapsed, one heard of from the road

    // The cart robbed on Redstone Gorge's stretch: run in to its gate at once, carried to Emerald Hollow.
    expect(r.marks.robbedIn).toBe(REDSTONE);
    const theft = r.news.find((n) => n.item.kind === 'stole_from')!;
    expect(theft.item.about).toBe('player');
    const run = R(/^A runner from the West Gate brought word to [^:]+: You stole from the (Green Banner|Red Anvil) caravan of (Emerald Hollow|Redstone Gorge), on the Trade Road\.$/);
    expect(at(run)).toEqual([r.marks.robbed + 1]);
    const carriedTheft = E(/brought word to [^:]+: You stole from the (Green Banner|Red Anvil) caravan of /);
    expect(at(carriedTheft)).toEqual([arrivalsOf(r, EMERALD, theft.item.id)[0].minute]);

    // The camp cleared: "You slew ...", and the owners' goods are not the player's deed to brag of.
    const slain = linesOf(r, r.marks.clearedIn, /^A runner from the (South|West) Gate brought word to [^:]+: You slew the (bandits|cultists) of [A-Z][\w ]+\.$/);
    expect(at(slain)).toEqual([r.marks.cleared + 1]);
    expect(linesOf(r, other(r.marks.clearedIn), /brought word to [^:]+: You slew the /).length).toBe(1);

    // Both famines, each in its own hall.
    expect(at(R(/^It was given out at the Red Anvil Hall that famine has struck Redstone Gorge: .* until day 12\.$/))).toEqual([r.marks.famineR + 1]);
    expect(at(E(/^It was given out at the Jade Cloud Pavilion that famine has struck Emerald Hollow: .* until day 54\.$/))).toEqual([r.marks.famineE + 1]);
    // Grain on credit in a famine: the hungry town has the debt on the day, the lender when its cart is home.
    const credit = r.events.filter((x) => x.e.type === 'reliefCredit' && x.e.credit > 0);
    expect(credit.length).toBeGreaterThan(0);
    for (const c of credit) {
      if (c.e.type !== 'reliefCredit') continue;
      const debtor = linesOf(r, c.e.debtor, new RegExp(`^${esc(name(r, c.e.creditor))}'s cart left ${c.e.credit} coin of food on credit\\. ${esc(name(r, c.e.debtor))} now owes ${esc(name(r, c.e.creditor))} ${c.e.owed} coin\\.$`));
      expect(debtor.some((l) => l.minute === c.minute), `credit of day ${dayOf(c.minute)}`).toBe(true);
    }
    expect(linesOf(r, EMERALD, /^The Green Banner caravan came home by the South Gate having left \d+ coin of food in Redstone Gorge on credit\.$/).length).toBeGreaterThan(0);
  });

  it('reads cleanly, obeys the road, balances its books and replays', () => {
    const r = busy();
    expect(r.audits).toBe(64);
    assertProse(r);
    assertFamines(r);
    assertNewsTravels(r);
    assertNoSecondFacts(r);
    const twin = eventful(2);
    expect(twin.wb.hash()).toBe(r.wb.hash());
    expect(twin.wb.chronicleText(1)).toBe(r.wb.chronicleText(1));
  });

  it('the hue and cry for a robbed cart is raised once: by the realm, never again by the bridge', () => {
    const r = busy();
    const robHeat = r.w.state.rules.threats.robHeat;
    expect(robHeat).toBeGreaterThan(0);
    // On the spot: the realm's own heat, in the town whose road it was.
    expect(r.marks.heatAtOnce).toBe(Math.min(100, r.marks.heatR + robHeat));
    const theft = r.news.find((n) => n.item.kind === 'stole_from')!;
    const arrival = arrivalsOf(r, EMERALD, theft.item.id)[0];
    expect(arrival.e.type === 'newsArrived' && arrival.e.heat).toBe(robHeat);
    expect(arrival.minute).toBeGreaterThan(r.marks.robbed + 60);
    // Three days of both towns' heat: it only ever cools, but for the one rise the realm gave Emerald Hollow.
    expect(r.heat.length).toBe(3 * DAY);
    let prev = [r.marks.heatE, r.marks.heatAtOnce], rises = 0;
    for (const h of r.heat) {
      expect(h.h[REDSTONE], `Redstone Gorge heat, minute ${h.minute}`).toBeLessThanOrEqual(prev[REDSTONE]);
      if (h.h[EMERALD] > prev[EMERALD]) {
        expect(h.minute).toBe(arrival.minute);
        expect(h.h[EMERALD] - prev[EMERALD]).toBeLessThanOrEqual(robHeat);
        expect(h.h[EMERALD] - prev[EMERALD]).toBeGreaterThanOrEqual(robHeat - 4);
        rises++;
      }
      prev = h.h;
    }
    expect(rises).toBe(1);
    // The guards of both towns did hear of it, and reported it: the fact is a crime like any other...
    for (const t of TOWNS) {
      const reports = r.town[t].filter((x) => x.e.type === 'crimeReport' && x.e.suspect === PLAYER && /^You stole from the .* caravan/.test(x.e.text));
      expect(reports.length, `${name(r, t)}'s watch`).toBeGreaterThanOrEqual(1);
      expect(reports[0].minute).toBeGreaterThan(r.marks.robbed);
      expect(reports[0].minute).toBeLessThan(r.marks.robbed + 3 * DAY);
      if (reports[0].e.type === 'crimeReport') expect(reports[0].e.caseId).toBe(-1);
      // ...but the heat for it was the realm's, and was not added twice.
      expect(r.town[t].filter((x) => x.e.type === 'heat' && x.minute >= r.marks.robbed && x.minute < r.marks.robbed + 3 * DAY)).toEqual([]);
    }
  });

  it('what a town comes to think of a Chief reaches the realm once, from sync, and feeds nothing back', () => {
    const r = busy();
    const applied = r.wb.regardApplied();
    expect(r.wb.regardWaiting()).toEqual([]);
    // Redstone Gorge saw both deeds on its own road: there the realm has no arrival to weigh, so the bridge does.
    expect(applied.map((a) => [a.of, a.toward, a.delta])).toEqual([[REDSTONE, EMERALD, -5], [REDSTONE, EMERALD, 3]]);
    expect(applied[0].reason).toMatch(/^Redstone Gorge heard that Emerald Hollow's Chief stole from the (Green Banner|Red Anvil) caravan of /);
    expect(applied[1].reason).toMatch(/^Redstone Gorge heard that Emerald Hollow's Chief slew the (bandits|cultists) of /);
    expect(applied[0].minute).toBe(r.marks.robbed + 2);
    expect(applied[1].minute).toBe(r.marks.cleared + 2);
    const changes = r.events.filter((x) => x.e.type === 'relationChanged');
    for (const a of applied) {
      const answers = changes.filter((x) => x.e.type === 'relationChanged' && x.e.reason === a.reason);
      expect(answers.length, a.reason).toBe(1);
      expect(answers[0].minute).toBe(a.minute + 1);
      expect(answers[0].e.type === 'relationChanged' && answers[0].e.regard).toBe(a.regard);
    }
    // Nothing else moved the two towns over these deeds: not the word reaching the Chief's own town,
    // not the realm's own weighing, not the relationChanged the nudge itself caused.
    expect(changes.filter((x) => x.e.type === 'relationChanged' && /Chief/.test(x.e.reason)).length).toBe(2);
    // ...and no relation change is ever a story of its own in either town.
    for (const t of TOWNS) for (const f of r.wb.society(t).facts) expect(f.detail ?? '').not.toMatch(/ heard that .*'s Chief /);
  });
});

// ------------------------------------------------------------------ focused cases

describe('WorldBridge: heat, regard and repeats, case by case', () => {
  it('a Chief who robs on their own road: the realm weighs it when the word arrives, and the bridge adds nothing', () => {
    const r = start(4);
    toDay(r, 2, 330);
    seat(r, EMERALD);
    const cart = ladenCart(r, EMERALD);
    seat(r, EMERALD);
    const robHeat = r.w.state.rules.threats.robHeat;
    const h0 = [heat(r, EMERALD), heat(r, REDSTONE)];
    expect(rob(r, cart)).toBe(EMERALD);
    expect(heat(r, EMERALD)).toBe(h0[EMERALD] + robHeat);
    const robbed = r.w.state.minute;
    r.tracing = true;
    for (let i = 0; i < 2 * DAY; i++) { seat(r, EMERALD); step(r, 1); }
    const theft = r.news.find((n) => n.item.kind === 'stole_from')!;
    expect(theft.item.origin).toBe(EMERALD);
    const arrival = arrivalsOf(r, REDSTONE, theft.item.id)[0];
    expect(arrival, 'word reached Redstone Gorge').toBeDefined();
    // Regard: one incident, the realm's.
    const changes = r.events.filter((x) => x.e.type === 'relationChanged' && /Chief/.test(x.e.reason));
    expect(changes.map((x) => [x.minute, x.e.type === 'relationChanged' ? x.e.reason : ''])).toEqual([[arrival.minute, "Emerald Hollow's Chief is named a cart robber"]]);
    expect(r.wb.regardApplied()).toEqual([]);
    expect(r.wb.regardWaiting()).toEqual([]);
    // Heat: one rise in each town, both the realm's.
    let prev = [h0[EMERALD] + robHeat, h0[REDSTONE]];
    for (const h of r.heat) {
      expect(h.h[EMERALD]).toBeLessThanOrEqual(prev[EMERALD]);
      if (h.h[REDSTONE] > prev[REDSTONE]) {
        expect(h.minute).toBe(arrival.minute);
        expect(h.h[REDSTONE] - prev[REDSTONE]).toBeLessThanOrEqual(robHeat);
      }
      prev = h.h;
    }
    for (const t of TOWNS) expect(r.town[t].filter((x) => x.e.type === 'heat' && x.minute >= robbed)).toEqual([]);
    expect(linesOf(r, EMERALD, /^A runner from the South Gate brought word to [^:]+: You stole from the /).length).toBe(1);
    expect(linesOf(r, REDSTONE, /brought word to [^:]+: You stole from the /).length).toBe(1);
  });

  it('a crime the realm raised no hue and cry for still heats the town that hears of it', () => {
    // The other half of the rule: only heat the realm has already added is left out.
    const r = start(5);
    toDay(r, 2, 600);
    const item = r.w.postNews(EMERALD, { kind: 'robbery', about: 'player', weight: 4, detail: 'the Red Anvil caravan on the Trade Road' });
    const before = heat(r, REDSTONE);
    r.wb.deliver(item, REDSTONE, 'A courier from Emerald Hollow');
    step(r, 3 * DAY);
    const heats = r.town[REDSTONE].filter((x) => x.e.type === 'heat');
    expect(heats.length).toBeGreaterThanOrEqual(1);
    expect(r.town[REDSTONE].some((x) => x.e.type === 'crimeReport' && x.e.suspect === PLAYER)).toBe(true);
    expect(before).toBe(0);
  });

  it('newsRepeated strengthens a story the town has, does nothing for one it has not, and never mints', () => {
    const r = start(6);
    toDay(r, 2, 600);
    const w = r.w, wb = r.wb;
    const R = wb.society(REDSTONE);
    const known = w.postNews(EMERALD, { kind: 'feast', about: 'Emerald Hollow', weight: 3, detail: 'Emerald Hollow is keeping a Feast until day 5: a bumper harvest, with bread to spare' });
    const never = { ...known, id: 9000, kind: 'famine', detail: 'famine has struck Emerald Hollow: its harvest is failing and the granary is rationed until day 9', known: [EMERALD] };
    const cart = w.state.caravans.find((c) => c.kind === 'cart')!;
    const tidings = (): number => R.facts.filter((f) => f.verb === 'tidings').length;
    wb.ingestWorld([]); // (the town it was posted in is told)
    const first = wb.deliver(known, REDSTONE, 'A courier from Emerald Hollow')!;
    expect(first.fresh).toBe(true);
    const facts = tidings(), lines = R.chronicle.length, stats = wb.stats;
    const fact = S.findFact(R, first.factId)!;
    const knowers = fact.knowerIds.size;
    // The same item again, as the realm reports a later carrier.
    wb.ingestWorld([{ type: 'newsRepeated', item: known, at: REDSTONE, carrier: cart.id, carrierKind: 'cart' }]);
    expect(tidings()).toBe(facts);
    expect(fact.knowerIds.size).toBeGreaterThanOrEqual(knowers);
    expect(wb.stats).toEqual({ ...stats, repeated: stats.repeated + 1 });
    const added = R.chronicle.slice(lines).map((c) => c.text);
    expect(added.length).toBeLessThanOrEqual(1);
    for (const text of added) expect(text).toMatch(/^The (Green Banner|Red Anvil) caravan brought the same word again: The road brought word that Emerald Hollow is keeping a Feast until day 5: a bumper harvest, with bread to spare\.$/);
    // An item this town was never told (or has forgotten): a repeat is not a first telling.
    const lines2 = R.chronicle.length;
    wb.ingestWorld([{ type: 'newsRepeated', item: never, at: REDSTONE, carrier: cart.id, carrierKind: 'cart' }]);
    expect(tidings()).toBe(facts);
    expect(R.chronicle.length).toBe(lines2);
    expect(R.facts.some((f) => (f.detail ?? '').includes('famine has struck Emerald Hollow'))).toBe(false);
    expect(wb.stats.minted).toBe(stats.minted);
    // A relation change is nobody's story and nobody's nudge.
    const before = { facts: TOWNS.map((t) => wb.society(t).facts.length), lines: TOWNS.map((t) => wb.society(t).chronicle.length), stats: wb.stats };
    wb.ingestWorld([{ type: 'relationChanged', a: EMERALD, b: REDSTONE, regard: -40, stance: 'tense', tariff: 15, embargoUntil: 0, reason: "Redstone Gorge heard that Emerald Hollow's Chief stole from the Red Anvil caravan" }]);
    wb.sync();
    expect({ facts: TOWNS.map((t) => wb.society(t).facts.length), lines: TOWNS.map((t) => wb.society(t).chronicle.length), stats: wb.stats }).toEqual(before);
    expect(wb.regardWaiting()).toEqual([]);
    expect(wb.regardApplied()).toEqual([]);
  });
});

// ------------------------------------------------------------------ every kind, every voice

interface Kind { kind: string; about: string; weight: number; detail: string }

/** One of every sentence the realm's producers write (a = the town it is posted in, b = its neighbour), and the edges. */
function everyKind(a: string, b: string): Kind[] {
  return [
    { kind: 'famine', about: a, weight: 5, detail: `famine has struck ${a}: its harvest is failing and the granary is rationed until day 12` },
    { kind: 'famine_over', about: a, weight: 3, detail: `the Famine in ${a} is over: its fields are bearing again` },
    { kind: 'feast', about: a, weight: 3, detail: `${a} is keeping a Feast until day 15: a bumper harvest, with bread to spare` },
    { kind: 'feast_over', about: a, weight: 2, detail: `the Feast in ${a} is over` },
    { kind: 'tariff', about: b, weight: 3, detail: `${a} and ${b} are tense: the gates take 15% of a cart's sales` },
    { kind: 'tariff', about: b, weight: 3, detail: `${a} and ${b} are at feud: the gates take 30% of a cart's sales` },
    { kind: 'tariff', about: b, weight: 3, detail: `${a} set its gate tariff on ${b}'s carts to 30%` },
    { kind: 'tariff', about: b, weight: 3, detail: `${a} answered with a 30% tariff of its own` },
    { kind: 'tariff', about: b, weight: 2, detail: `${a} let its tariff fall back to custom` },
    { kind: 'embargo', about: b, weight: 5, detail: `${a} closed its gate to ${b}'s carts for 2 days` },
    { kind: 'embargo_lifted', about: b, weight: 4, detail: `${a} lifted its embargo` },
    { kind: 'sweep', about: a, weight: 3, detail: `${a}'s wardens cleared Wolf Den; 12 grain, 4 iron and 9 coin went back to their owners` },
    { kind: 'gift', about: b, weight: 3, detail: `${b} sent ${a} a gift of 12 coin` },
    { kind: 'contract', about: b, weight: 3, detail: `a cultivator answered ${b}'s notice and carried 24 grain to ${a} when it was short` },
    { kind: 'contract', about: a, weight: 3, detail: `a cultivator answered ${a}'s notice, rode with the Green Banner caravan and saw it safe through the gate` },
    { kind: 'ambush', about: 'Green Banner', weight: 4, detail: 'the Green Banner caravan was robbed on the Trade Road by bandits from Broken Axle Camp and lost 12 grain, 12 wood and 9 coin' },
    { kind: 'ambush', about: 'Old Pan the Peddler', weight: 2, detail: 'wolves of Wolf Den harried Old Pan the Peddler on the Trade Road' },
    { kind: 'ambush', about: 'Red Anvil', weight: 3, detail: 'the Red Anvil caravan drove off cultists from Hollow Moon Shrine on the Trade Road' },
    { kind: 'slew', about: 'player', weight: 4, detail: 'the bandits of Broken Axle Camp' },
    { kind: 'stole_from', about: 'player', weight: 5, detail: `the Red Anvil caravan of ${b}, on the Trade Road` },
    { kind: 'stole_from', about: 'player', weight: 5, detail: `${a}, keeping the grain it sent for ${b}` },
    // Items that came with no detail: each kind has a plain sentence of its own.
    ...['famine', 'famine_over', 'feast', 'feast_over', 'tariff', 'embargo', 'embargo_lifted', 'sweep', 'gift', 'contract'].flatMap((kind) => [{ kind, about: a, weight: 3, detail: '' }, { kind, about: b, weight: 3, detail: '' }]),
    { kind: 'ambush', about: 'Green Banner', weight: 4, detail: '' },
    { kind: 'ambush', about: 'No Such Cart', weight: 2, detail: '' },
    { kind: 'ambush', about: a, weight: 3, detail: '' },
    { kind: 'slew', about: 'player', weight: 4, detail: '' },
    { kind: 'stole_from', about: 'player', weight: 5, detail: '' },
    // Kinds this bridge has no word for (and the old `deed`): told as they came, as plain tidings.
    { kind: 'deed', about: 'player', weight: 3, detail: '' },
    { kind: 'deed', about: 'player', weight: 3, detail: 'a wandering cultivator mended the Border Stone' },
    { kind: 'omen', about: a, weight: 2, detail: '' },
    { kind: 'omen', about: b, weight: 2, detail: '' },
    { kind: 'omen', about: '', weight: 2, detail: '' },
    { kind: 'Comet', about: 'the Border Stone', weight: 9, detail: 'A comet stood over the Border Stone for three nights.' },
  ];
}

describe('WorldBridge: every kind of news is a sentence, in both towns, in all six voices', () => {
  for (const from of TOWNS) {
    it(`posted in ${from === EMERALD ? 'Emerald Hollow' : 'Redstone Gorge'}: told there, and carried to the other town`, () => {
      const r = start(7 + from);
      toDay(r, 1, 660);
      const w = r.w, wb = r.wb;
      const kinds = everyKind(name(r, from), name(r, other(from)));
      const stock = new Set(['famine', 'famine_over', 'feast', 'feast_over', 'tariff', 'embargo', 'embargo_lifted', 'sweep', 'gift', 'contract', 'ambush', 'slew', 'stole_from']);
      expect(new Set(kinds.map((k) => k.kind).filter((k) => stock.has(k))).size).toBe(stock.size);
      let player = 0, plain = 0, local = 0, led = 0;
      const quietly = new Set<string>();
      for (const spec of kinds) {
        const item = w.postNews(from, spec);
        // In its own town (the hall, the gate or a runner from the road), then by courier in the other.
        // (A change of standing is posted at both gates at once: there the courier only repeats it.)
        const heard = [from, other(from)].map((town) => ({ town, before: wb.society(town).facts.length }));
        wb.ingestWorld([]);
        const bothGates = / are (tense|at feud): /.test(spec.detail);
        expect(wb.society(other(from)).facts.length - heard[1].before).toBe(bothGates ? 1 : 0);
        const res = wb.deliver(item, other(from), `A courier from ${name(r, from)}`)!;
        expect(res.fresh, `${spec.kind} "${spec.detail}"`).toBe(!bothGates);
        for (const h of heard) {
          const soc = wb.society(h.town);
          const what = `${spec.kind}/${spec.about} "${spec.detail}" in ${name(r, h.town)}`;
          expect(soc.facts.length, what).toBe(h.before + 1);
          const f = soc.facts[soc.facts.length - 1];
          const me = soc.playerId;
          const aboutPlayer = f.subject === me;
          const afar = f.afar === true;
          if (aboutPlayer) player++; else if (afar) plain++; else local++;
          expect(aboutPlayer, what).toBe(spec.about === 'player' && (spec.kind === 'slew' || spec.kind === 'stole_from'));
          if (!aboutPlayer) expect(f.verb).toBe('tidings');
          // A town's own hall or gate news is the word in town; everything else came by the road.
          expect(afar, what).toBe(!((h.town === from || bothGates) && !aboutPlayer && /^(famine|feast|tariff|embargo|gift|contract)/.test(spec.kind)));
          const text = S.factText(soc, f);
          expect(text, what).not.toMatch(HOLE);
          expect(text, what).toMatch(aboutPlayer ? /^You (slew|stole from) [a-zA-Z]/ : afar ? /^The road brought word that [a-zA-Z]/ : /^The word in town is that [a-zA-Z]/);
          if (spec.detail !== '') expect(text, what).toContain(asSpoken(spec.detail));
          expect(text.length, what).toBeGreaterThan(24);
          for (const voice of VOICES) {
            const st = S.deserialize(S.serialize(soc));
            const speaker = st.people.find((p) => !p.isPlayer && p.alive && p.voice === voice && p.role !== 'Chief');
            expect(speaker, `${name(r, h.town)} has no ${voice} voice`).toBeDefined();
            const sp = speaker!.id;
            const hearer = st.people.find((p) => !p.isPlayer && p.alive && p.id !== sp && !S.knows(st, p.id, f.id))!.id;
            const teller = [...f.knowerIds].find((p) => p !== me)!;
            if (!S.knows(st, sp, f.id)) S.learnFact(st, sp, f.id, teller);
            expect(S.believes(st, sp, f.id) || S.knows(st, sp, f.id), what).toBe(true);
            const g = S.findFact(st, f.id)!;
            // Passed on to a neighbour...
            const st2 = S.deserialize(S.serialize(st));
            const told = S.partsText(S.speak(st2, sp, hearer, { verb: 'tell_about', factId: f.id }, { private: true }).said);
            const tail = aboutPlayer ? asSpoken(S.factText(st, g)).replace(/^You /, '') : asSpoken(S.factText(st, g)).replace(/^The /, '');
            expect(told, `${what}, ${voice}`).toContain(tail);
            expect(told, `${what}, ${voice}`).toMatch(/^[A-Z].*[.!?]$/);
            expect(told, `${what}, ${voice}`).not.toMatch(HOLE);
            // ...and, when it is worth opening with, the first thing they tell the player: mid-sentence where the voice has it so.
            for (const x of st.facts) if (x.id !== f.id) x.day = -20;
            const lead = said(S.speak(st, me, sp, newsBlock, { private: true }));
            if (lead.includes(tail)) led++; else quietly.add(`${spec.kind}:${f.valence}`);
            expect(lead, `${what}, ${voice}`).not.toMatch(HOLE);
            expect(lead, `${what}, ${voice}`).not.toMatch(/[a-z,] (The (road|word)|You (slew|stole)) /);
          }
        }
      }
      expect(player).toBe(2 * 5);
      // (Idle word is not what anyone opens with: only stories with no weight to them were passed over.)
      expect(led).toBeGreaterThan(400);
      for (const q of quietly) expect(Math.abs(Number(q.slice(q.indexOf(':') + 1))), q).toBeLessThanOrEqual(15);
      expect(plain).toBeGreaterThan(kinds.length);
      expect(local).toBeGreaterThan(10);
      // The carried half of all that, as the chronicle has it.
      const lines = wb.society(other(from)).chronicle.filter((c) => c.card === 'News' && c.text.indexOf('A courier from') === 0).map((c) => c.text);
      expect(lines.filter((t) => / brought word to /.test(t)).length).toBe(kinds.length - 2);
      for (const text of lines) {
        expect(text).not.toMatch(HOLE);
        expect(text).toMatch(/^A courier from (Emerald Hollow|Redstone Gorge) brought (word to [^:]+|the same word again): (The road brought word that|The word in town is that|You (slew|stole from)) .+\.$/);
      }
      const o = name(r, other(from)), a = name(r, from);
      // The plain sentences, where the realm sent no words of its own.
      const facts = wb.society(other(from)).facts.map((f) => f.detail ?? '');
      for (const want of [
        `famine has struck ${a}`, `famine has struck ${o}`, `the Famine in ${a} is over`, `${a} is keeping a Feast, with bread to spare`, `the Feast in ${o} is over`,
        `a gift of coin came to ${a}`, `${o} sent ${a} a gift of coin`, `${a} has changed what its gate takes from a cart's sales`, `${a} has changed what its gate takes from ${o}'s carts`,
        `${a} has closed its gate to ${o}'s carts`, `${a} has closed its gate to a neighbour's carts`, `${a} has opened its gate to ${o}'s carts again`, `${a} has opened its gate again`,
        `${a}'s wardens cleared a camp off the road`, `a cultivator answered a notice ${o} had posted`,
        'the Green Banner caravan was ambushed on the road', `a caravan was ambushed on the road near ${a}`, `a caravan out of ${a} was ambushed on the road`,
        `there is talk of a wandering cultivator out of ${a}`, 'a wandering cultivator mended the Border Stone', `there is news out of ${a}`, `there is news of ${o} out of ${a}`,
        'A comet stood over the Border Stone for three nights',
      ]) expect(facts, want).toContain(want);
    }, 60000);
  }
});
