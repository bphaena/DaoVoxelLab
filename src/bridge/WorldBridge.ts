/**
 * The bridge for a whole realm: one `SocialBridge` per settlement, and the news that travels
 * between them.
 *
 * Every town has its own `SocialState`. Nothing crosses from one to another as it is: a person
 * id or a fact id means something only inside the state that issued it. What crosses is news,
 * as plain data, at the speed of whoever carries it:
 *
 *  1. PICK UP. While a carrier stands loading in a town, that town's biggest public facts (by
 *     weight; known to at least four people, or communal) become `NewsItem`s through
 *     `world.postNews`. The sim's own producers (a famine, an ambush, a tariff) post theirs directly.
 *  2. CARRY. The realm moves the items with its caravans, the peddler and couriers, and emits
 *     `newsArrived` when one reaches a town that had not heard it.
 *  3. DELIVER. Here the item is re-minted as a fact OF THAT TOWN (`SocialBridge.hearTidings`):
 *     the innkeeper has it from the carrier, whoever is at the inn or in the square is told
 *     through the ordinary `tellFact`, and from there it is that town's gossip. The same story
 *     from a second carrier adds support; it never becomes a second fact.
 *
 * The player is one person known in every society, with a separate reputation in each: a
 * stranger in a town until their deeds, or word of them, arrive. They stand in one town at a
 * time (the realm's `playerJurisdiction` says which) and are out of sight in the others.
 *
 * Realm events (a caravan leaving, an ambush, a famine, a change of tariff) are written into
 * every town's chronicle, each in that town's own words.
 *
 * Pure: imports only src/sim, src/social and src/bridge. No coin moves here: the bridges mirror
 * the sims' wallets, and the world ledger is never touched.
 */
import { PLAYER } from '../sim';
import type { SimEvent } from '../sim';
import type { Caravan, NewsItem, SettlementId, WorldEvent, WorldSim } from '../sim/world';
import type { ChronicleEntry, Fact, FactVerb, SocialState, SocietySpec } from '../social';
import { VERBS, chronicleLine, describeFact, div, hash32, partsText, societyOf } from '../social';
import { SocialBridge, type SavedBridge, type Tidings, type TidingsResult } from './SocialBridge';

// ------------------------------------------------------------------ tuning

/** A carrier takes at most this many of a town's own stories per stop (the realm caps what it remembers). */
const PICKUP_MAX = 3;
/** Below this weight a story is not worth a carrier's breath. */
const PICKUP_WEIGHT = 40;
/** Older than this (days) and it is no longer news to carry. */
const PICKUP_DAYS = 4;
/** "Known to at least four people, or communal". */
const PICKUP_KNOWERS = 4;
const FEED_CAP = 400;
const REGARD_CAP = 32;

// ------------------------------------------------------------------ the news table (plan §7)

/** What the player did elsewhere, as a fact about this town's own player. `{D}` is the foreign part. */
const PLAYER_DEEDS: Record<string, { verb: FactVerb; tpl: string }> = {
  slew: { verb: 'slew', tpl: '{S} [slew] {D}' },
  defended: { verb: 'defended', tpl: '{S} [fought off] {D}' },
  repaired: { verb: 'repaired', tpl: '{S} [repaired] {D}' },
  exposed: { verb: 'exposed', tpl: '{S} [exposed] {D}' },
  rose_to_chief: { verb: 'rose_to_chief', tpl: '{S} [rose to Chief] of {D}' },
  stole_from: { verb: 'stole_from', tpl: '{S} [stole from] {D}' },
  blew_up: { verb: 'blew_up', tpl: '{S} [blew up] {D}' },
  damaged: { verb: 'damaged', tpl: '{S} [smashed up] {D}' },
  assaulted: { verb: 'assaulted', tpl: '{S} [attacked] {D}' },
  // What the realm calls a cart robbed on the road.
  robbery: { verb: 'stole_from', tpl: '{S} [robbed] {D}' },
  robbed: { verb: 'stole_from', tpl: '{S} [robbed] {D}' },
  theft: { verb: 'stole_from', tpl: '{S} [robbed] {D}' },
};

/** Word of the wider world: how good or bad it is to hear. Anything else is told as it came, and stirs nobody. */
const WORLD_NEWS: Record<string, number> = { famine: -40, feast: 40, ambush: -35, robbery: -35, robbed: -35, tariff: -15, embargo: -30 };

/** A line of the realm's own log: what happened on the roads and between the towns. */
export interface RealmLine {
  n: number;
  minute: number;
  text: string;
  tags: string[];
}

/**
 * A town thinks better or worse of another because of what it has heard of that town's Chief
 * (the player). The realm's diplomacy owns regard; this is the bridge's advice to it.
 */
export interface RegardNudge {
  /** The town whose regard moves, and the town it is about (where the player holds the seat). */
  of: SettlementId;
  toward: SettlementId;
  delta: number;
  reason: string;
}

/** One entry of the combined chronicle: which town's chronicle it stands in, and the entry. */
export interface TownChronicleEntry {
  settlement: SettlementId;
  town: string;
  entry: ChronicleEntry;
}

interface WorldBridgeState {
  /** Per settlement: the local facts already sent down the road. */
  posted: number[][];
  /** Caravan id -> `phaseSince` of the stop whose news it has already been given. */
  stops: Record<number, number>;
  /** Where the player is. */
  playerAt: SettlementId;
  /** "a:b" -> what the two towns last stood at (so only a real change is chronicled). */
  relations: Record<string, string>;
  feed: RealmLine[];
  feedCount: number;
  /** Advice for the realm's diplomacy, until someone drains it. */
  regard: RegardNudge[];
  stats: { posted: number; delivered: number; minted: number; supported: number };
}

export interface SavedWorldBridge {
  /** One per settlement, by id (null where the town has no society). */
  towns: (SavedBridge | null)[];
  state: string;
}

export interface WorldBridgeOptions {
  /**
   * The society for a settlement, by its name. Default: `societyOf(name)` (the towns written in
   * `src/social/casts`). Return null for a town with no society: it gets no bridge and hears no news.
   */
  society?: (town: string, id: SettlementId) => SocietySpec | SocialState | null;
  saved?: SavedWorldBridge;
}

function standing(stance: string, tariff: number, embargo: boolean): string {
  return `${stance}:${tariff}:${embargo ? 1 : 0}`;
}

function lowerFirst(s: string): string {
  return s.indexOf('The ') === 0 ? 't' + s.slice(1) : s;
}

export class WorldBridge {
  readonly world: WorldSim;
  private readonly towns: (SocialBridge | null)[] = [];
  private readonly pick: (town: string, id: SettlementId) => SocietySpec | SocialState | null;
  private st: WorldBridgeState;

  constructor(world: WorldSim, opts: WorldBridgeOptions = {}) {
    this.world = world;
    this.pick = opts.society ?? ((town) => societyOf(town));
    if (opts.saved) {
      this.st = JSON.parse(opts.saved.state) as WorldBridgeState;
      for (let i = 0; i < world.settlements.length; i++) {
        const saved = opts.saved.towns[i];
        this.towns.push(saved ? new SocialBridge(world.settlements[i].sim, saved) : null);
      }
    } else {
      this.st = {
        posted: [], stops: {}, playerAt: world.state.player.settlement, relations: {}, feed: [], feedCount: 0, regard: [],
        stats: { posted: 0, delivered: 0, minted: 0, supported: 0 },
      };
      const R = world.state.relations;
      for (let i = 0; i < R.length; i++) this.st.relations[`${R[i].a}:${R[i].b}`] = standing(R[i].stance, R[i].tariff, R[i].embargoUntil > world.state.minute);
      this.adopt();
    }
  }

  /** Give every settlement that has none yet its bridge (a town founded since the last look included). */
  private adopt(): void {
    const all = this.world.settlements;
    for (let i = this.towns.length; i < all.length; i++) {
      const society = this.pick(all[i].sim.name, i);
      const b = society ? new SocialBridge(all[i].sim, society) : null;
      // The player is a stranger standing somewhere else until the realm says otherwise.
      if (b && i !== this.st.playerAt) b.setPlayerAway();
      this.towns.push(b);
      this.st.posted.push([]);
    }
  }

  // ---------------------------------------------------------------- who is where

  /** How many settlements the realm has (some may have no society). */
  get count(): number {
    return this.towns.length;
  }

  /** The bridge of one town (throws if that town has no society: ask `has` first). */
  bridge(id: SettlementId): SocialBridge {
    const b = this.towns[id];
    if (!b) throw new Error(`world bridge: settlement ${id} has no society`);
    return b;
  }

  has(id: SettlementId): boolean {
    return id >= 0 && id < this.towns.length && this.towns[id] !== null;
  }

  /** The society of one town. */
  society(id: SettlementId): SocialState {
    return this.bridge(id).social;
  }

  /** The town the player is in (whose law, whose inn, whose opinion of them). */
  get playerTown(): SettlementId {
    return this.st.playerAt;
  }

  /** The bridge of the town the player is in: what the talk UI, the Desk and the chronicle should read. */
  get here(): SocialBridge {
    return this.bridge(this.st.playerAt);
  }

  private townName(id: SettlementId): string {
    const s = this.world.settlements[id];
    return s ? s.sim.name : 'another town';
  }

  get stats(): { posted: number; delivered: number; minted: number; supported: number } {
    return { ...this.st.stats };
  }

  // ---------------------------------------------------------------- the clock

  /**
   * Headless driver: tick the realm minute by minute with every society running alongside.
   * Returns the realm events of those minutes (they have been acted on here already).
   */
  advance(minutes: number): WorldEvent[] {
    const out: WorldEvent[] = [];
    for (let i = 0; i < minutes; i++) {
      this.world.tick(1);
      const events = this.world.drainEvents();
      this.sync();
      this.ingestWorld(events);
      for (let k = 0; k < events.length; k++) out.push(events[k]);
    }
    return out;
  }

  /**
   * Catch every society up to the realm's clock. Call after `world.tick` (at least every few
   * minutes of sim time: a carrier loads for half an hour, and its news is gathered while it does).
   *
   * `embodied` names the towns whose own event queue someone else drains (the 3D runtime of the
   * town the player is in): that caller hands the events over with `ingestTown`. Every other
   * town's queue is drained here.
   */
  sync(embodied: readonly SettlementId[] = []): void {
    this.adopt();
    for (let i = 0; i < this.towns.length; i++) {
      const b = this.towns[i];
      if (!b) continue;
      if (embodied.indexOf(i) < 0) b.ingest(b.sim.drainEvents());
      b.sync();
    }
    this.gatherForCarriers();
  }

  /** A town's own sim events, from whoever drained them. */
  ingestTown(id: SettlementId, events: SimEvent[]): void {
    const b = this.towns[id];
    if (b) b.ingest(events);
  }

  // ---------------------------------------------------------------- pick up

  private caravanLabel(c: { kind: string; name: string; home?: SettlementId }): string {
    if (c.kind === 'cart') return `The ${c.name} caravan`;
    if (c.kind === 'courier') return c.home !== undefined ? `A courier from ${this.townName(c.home)}` : 'A courier';
    return c.name;
  }

  /** A fact of `town` as a foreign ear should hear it, or null if it is not one to carry. */
  private newsOf(b: SocialBridge, f: Fact): { kind: string; about: string; detail: string } | null {
    const soc = b.social, town = b.town;
    const stock = f.tpl === VERBS[f.verb].tpl;
    if (f.subject === soc.playerId && stock && PLAYER_DEEDS[f.verb]) {
      // The player's own doing: it will be told of the same person there.
      let detail: string | null = null;
      const who = f.object !== null ? soc.people[f.object].name : null;
      switch (f.verb) {
        case 'slew': detail = f.detail ? `${f.detail} at ${town}` : null; break;
        case 'defended': detail = f.detail ? `${f.detail} of ${town}` : null; break;
        case 'exposed': detail = who ? `${who} before the court of ${town}` : null; break;
        case 'rose_to_chief': detail = town; break;
        case 'stole_from': case 'assaulted': detail = who ? `${who} of ${town}` : null; break;
        case 'blew_up': case 'damaged': case 'repaired': detail = f.place !== null ? `the ${b.placeName(f.place)} in ${town}` : null; break;
        default: break;
      }
      if (detail !== null) return { kind: f.verb, about: 'player', detail };
    }
    // Anything else is told as a thing that happened over there. (-2: nobody's point of view, so the player is "the wanderer".)
    const clause = lowerFirst(partsText(describeFact(soc, f, { speakerId: -2 })));
    return { kind: f.verb, about: f.subject === soc.playerId ? 'player' : soc.people[f.subject].name, detail: `${clause}, over in ${town}` };
  }

  /** The stories `town` would give a carrier right now: its biggest public facts, not yet sent. */
  private gather(id: SettlementId): number {
    const b = this.towns[id];
    if (!b) return 0;
    const soc = b.social, sent = this.st.posted[id];
    // Forget ids of facts the town itself has forgotten.
    for (let i = sent.length - 1; i >= 0; i--) {
      let live = false;
      for (let k = soc.facts.length - 1; k >= 0 && !live; k--) live = soc.facts[k].id === sent[i];
      if (!live) sent.splice(i, 1);
    }
    const pool: Fact[] = [];
    for (let i = 0; i < soc.facts.length; i++) {
      const f = soc.facts[i];
      if (!f.truth || f.secret || f.afar || f.resolved || f.kind === 'need' || f.kind === 'rumor' || f.kind === 'memory') continue;
      if (f.weight < PICKUP_WEIGHT || soc.day - f.day > PICKUP_DAYS || sent.indexOf(f.id) >= 0) continue;
      let knowers = 0;
      f.knowerIds.forEach((pid) => { if (soc.people[pid] && soc.people[pid].alive && !soc.people[pid].isPlayer) knowers++; });
      if (!f.communal && knowers < PICKUP_KNOWERS) continue;
      pool.push(f);
    }
    pool.sort((x, y) => y.weight - x.weight || y.id - x.id);
    let n = 0;
    for (let i = 0; i < pool.length && n < PICKUP_MAX; i++) {
      const f = pool[i];
      sent.push(f.id);
      const news = this.newsOf(b, f);
      if (!news) continue;
      this.world.postNews(id, { kind: news.kind, about: news.about, weight: Math.max(1, Math.min(5, div(f.weight + 10, 20))), detail: news.detail });
      this.st.stats.posted++;
      n++;
    }
    return n;
  }

  /** Every carrier standing in a town before a leg: that town's news is ready before it rolls out. */
  private gatherForCarriers(): void {
    const C = this.world.state.caravans;
    for (let i = 0; i < C.length; i++) {
      const c: Caravan = C[i];
      const at = c.phase === 'loading' ? c.home : c.phase === 'trading' ? c.dest : -1;
      if (at < 0 || this.st.stops[c.id] === c.phaseSince) continue;
      this.st.stops[c.id] = c.phaseSince;
      this.gather(at);
      // Riders that have left the realm's books need no memory here.
      for (const key of Object.keys(this.st.stops)) if (!this.caravanOf(Number(key))) delete this.st.stops[Number(key)];
    }
  }

  /**
   * Send a rider from one town to a neighbour with the town's news (urgent news outruns a cart).
   * Returns the courier's caravan id, or -1 when no road joins the two.
   */
  sendCourier(from: SettlementId, to: SettlementId): number {
    this.gather(from);
    return this.world.dispatchCourier(from, to);
  }

  // ---------------------------------------------------------------- deliver

  /** A news item as a fact of the town it has reached. */
  private tidingsOf(item: NewsItem, at: SettlementId, carrier: string): Tidings {
    const origin = this.townName(item.origin);
    const kind = item.kind.toLowerCase();
    const key = `${item.origin}:${kind}:${item.about}:${item.detail}`;
    const weight = Math.max(30, Math.min(90, item.weight * 20));
    const deed = PLAYER_DEEDS[kind];
    if (item.about === 'player' && deed) {
      const detail = item.detail !== '' ? item.detail : deed.verb === 'stole_from' ? `a caravan on the road from ${origin}` : origin;
      return { key, verb: deed.verb, aboutPlayer: true, detail, tpl: deed.tpl, valence: VERBS[deed.verb].valence, weight, carrier };
    }
    let detail = item.detail;
    let valence = 0;
    const about = item.about === '' || item.about === 'player' ? origin : item.about;
    if (WORLD_NEWS[kind] !== undefined) {
      valence = WORLD_NEWS[kind];
      const here = about === this.townName(at);
      switch (kind) {
        case 'famine': detail = `famine has struck ${about}`; break;
        case 'feast': detail = `there is a feast at ${about}, and food to spare`; break;
        case 'ambush': case 'robbery': case 'robbed': {
          const done = kind === 'ambush' ? 'ambushed' : 'robbed';
          detail = this.isTown(about) ? `a caravan out of ${about} was ${done} on the road` : this.isCaravan(about) ? `the ${about} caravan was ${done} on the road` : `a caravan was ${done} on the road near ${origin}`;
          break;
        }
        case 'tariff': detail = here ? `${origin} has changed what its gate takes from our caravans` : `the gate toll at ${about} has changed`; break;
        default: detail = here ? `${origin} has shut its gate to our caravans` : `${about} has shut its gate to caravans`; break;
      }
    } else {
      if (detail === '') detail = `there is news of ${about} out of ${origin}`;
      const stock = (VERBS as Record<string, { valence: number } | undefined>)[kind];
      if (stock) valence = div(stock.valence, 3);
    }
    return { key, verb: 'tidings', aboutPlayer: false, detail, valence, weight, carrier };
  }

  private isTown(name: string): boolean {
    for (let i = 0; i < this.world.settlements.length; i++) if (this.world.settlements[i].sim.name === name) return true;
    return false;
  }

  private isCaravan(name: string): boolean {
    const C = this.world.state.caravans;
    for (let i = 0; i < C.length; i++) if (C[i].name === name && C[i].kind === 'cart') return true;
    return false;
  }

  /** News has reached a town: re-mint it there. Returns null when that town has no society. */
  deliver(item: NewsItem, at: SettlementId, carrier: string): TidingsResult | null {
    const b = this.towns[at];
    if (!b) return null;
    const t = this.tidingsOf(item, at, carrier);
    const r = b.hearTidings(t);
    this.st.stats.delivered++;
    if (r.fresh && t.aboutPlayer) this.weighChief(at, t);
    if (r.fresh) this.st.stats.minted++;
    else if (r.factId >= 0) this.st.stats.supported++;
    return r;
  }

  /** Word of the player has reached `at`: if they are another town's Chief, it colours how `at` sees that town. */
  private weighChief(at: SettlementId, t: Tidings): void {
    const delta = Math.max(-10, Math.min(10, div((t.valence ?? 0) * (t.weight ?? 40), 400)));
    if (delta === 0) return;
    for (let i = 0; i < this.world.settlements.length; i++) {
      if (i === at || this.world.settlements[i].sim.state.office.holder !== PLAYER) continue;
      this.st.regard.push({ of: at, toward: i, delta, reason: `word of the Chief of ${this.townName(i)}` });
    }
    if (this.st.regard.length > REGARD_CAP) this.st.regard.splice(0, this.st.regard.length - REGARD_CAP);
  }

  /**
   * What the towns have come to think of each other because of rumors about the player as a
   * Chief (plan §6.9), since the last call. The caller applies it to the realm's relations.
   */
  drainRegard(): RegardNudge[] {
    const out = this.st.regard;
    this.st.regard = [];
    return out;
  }

  // ---------------------------------------------------------------- realm events

  private note(text: string, tags: string[]): void {
    this.st.feedCount++;
    this.st.feed.push({ n: this.st.feedCount, minute: this.world.state.minute, text, tags });
    if (this.st.feed.length > FEED_CAP) this.st.feed.splice(0, this.st.feed.length - FEED_CAP);
  }

  /** Write one realm event into every town's chronicle, each in its own words (null = that town does not log it). */
  private chronicle(tags: string[], wording: (b: SocialBridge, id: SettlementId) => string | null, feed: string): void {
    this.note(feed, tags);
    for (let i = 0; i < this.towns.length; i++) {
      const b = this.towns[i];
      if (!b) continue;
      const text = wording(b, i);
      if (text !== null) b.noteRealm(text, tags);
    }
  }

  private caravanOf(id: number): Caravan | null {
    const C = this.world.state.caravans;
    for (let i = 0; i < C.length; i++) if (C[i].id === id) return C[i];
    return null;
  }

  /** "the Trade Road" between two towns ("the road" when none joins them). */
  private roadName(a: SettlementId, b: SettlementId): string {
    const R = this.world.state.roads;
    for (let i = 0; i < R.length; i++) if ((R[i].a === a && R[i].b === b) || (R[i].a === b && R[i].b === a)) return `the ${R[i].name}`;
    return 'the road';
  }

  /** Feed the realm's events in (the caller drained them with `world.drainEvents()`). */
  ingestWorld(events: WorldEvent[]): void {
    this.adopt();
    for (let i = 0; i < events.length; i++) this.worldEvent(events[i]);
  }

  private worldEvent(e: WorldEvent): void {
    const W = this.world.state;
    switch (e.type) {
      case 'newsArrived': {
        const c = this.caravanOf(e.carrier);
        this.deliver(e.item, e.at, c ? this.caravanLabel(c) : e.carrierKind === 'courier' ? 'A courier' : 'A traveller off the road');
        break;
      }
      case 'playerJurisdiction': {
        this.st.playerAt = e.to;
        if (this.towns[e.from]) this.bridge(e.from).setPlayerAway();
        if (this.towns[e.to]) this.bridge(e.to).setPlayerPlace(null);
        const from = this.townName(e.from), to = this.townName(e.to);
        this.chronicle(['realm', 'road'], (_b, id) => (id === e.to ? `You crossed into the jurisdiction of ${to}.` : id === e.from ? `You left ${from} for ${to}.` : null), `The player crossed from ${from} into ${to}.`);
        break;
      }
      case 'caravanDeparted': {
        // Each trip is one line in each town: the leaving where it left, the coming in where it came in.
        const who = this.caravanLabel({ kind: e.kind, name: e.name, home: e.from });
        const from = this.townName(e.from), to = this.townName(e.to);
        this.chronicle(['realm', 'caravan'], (b, id) => (id === e.from ? `${who} left by the ${b.placeName('gate')} for ${to}.` : null), `${who} left ${from} for ${to}.`);
        break;
      }
      case 'caravanArrived': {
        const c = this.caravanOf(e.id);
        // A cart or rider back at its own gate is its own town's business; the peddler's home is wherever he is.
        if (!c || (c.kind !== 'peddler' && e.at === c.home)) break;
        const who = this.caravanLabel(c), at = this.townName(e.at);
        const from = c.kind === 'peddler' ? '' : ` from ${this.townName(c.home)}`;
        const tail = e.turnedBack ? ' and was turned back' : '';
        this.chronicle(['realm', 'caravan'], (b, id) => (id === e.at ? `${who} came in by the ${b.placeName('gate')}${from}${tail}.` : null), `${who} reached ${at}${tail}.`);
        break;
      }
      case 'ambushEnded': {
        const c = this.caravanOf(e.caravan);
        let camp = 'raiders', campRoad = -1;
        for (let i = 0; i < W.camps.length; i++) {
          const k = W.camps[i];
          if (k.id !== e.camp) continue;
          camp = k.kind === 'bandits' ? `the bandits of ${k.name}` : k.kind === 'cultists' ? `the cultists of ${k.name}` : k.kind === 'wolves' ? 'wolves' : 'a boar';
          campRoad = k.road;
        }
        const who = c ? this.caravanLabel(c) : 'A caravan';
        // The cart's road while it is out; the road its attackers prey on once it is back in a yard.
        const on = c && W.roads[c.road] ? W.roads[c.road] : W.roads[campRoad];
        const road = on ? `the ${on.name}` : 'the road';
        const how = e.robbed ? `and robbed${e.coin > 0 ? ` of ${e.coin} coin` : ''}` : 'and drove the attack off';
        const text = `${who} was ambushed on ${road} by ${camp} ${how}.`;
        this.chronicle(e.robbed ? ['realm', 'road', 'loss'] : ['realm', 'road'], () => text, text);
        break;
      }
      case 'campCleared': {
        let camp = 'A camp on the road';
        for (let i = 0; i < W.camps.length; i++) if (W.camps[i].id === e.camp) camp = W.camps[i].name;
        const text = `${camp} was cleared by ${e.by === 'player' ? 'you' : 'the road wardens'}. What it had taken goes back to its owners.`;
        this.chronicle(['realm', 'road', 'deed'], () => text, text);
        break;
      }
      case 'macroStarted': {
        const town = this.townName(e.settlement);
        const famine = e.kind === 'famine';
        this.chronicle(famine ? ['realm', 'famine', 'loss'] : ['realm', 'feast'], (_b, id) => (id === e.settlement
          ? (famine ? `Famine has come to ${town}.` : `A feast has begun in ${town}.`)
          : (famine ? `Famine has struck ${town}, down ${this.roadName(id, e.settlement)}.` : `${town}, down ${this.roadName(id, e.settlement)}, is feasting.`)),
        famine ? `Famine has struck ${town}.` : `A feast has begun in ${town}.`);
        break;
      }
      case 'macroEnded': {
        const town = this.townName(e.settlement);
        const text = e.kind === 'famine' ? `The famine in ${town} is over.` : `The feast in ${town} is over.`;
        this.chronicle(['realm', e.kind], () => text, text);
        break;
      }
      case 'relationChanged': {
        const embargo = e.embargoUntil > W.minute;
        const now = standing(e.stance, e.tariff, embargo);
        const key = `${e.a}:${e.b}`;
        const before = this.st.relations[key];
        this.st.relations[key] = now;
        // Regard drifts with every trade; only a change of standing, toll or embargo is worth a line.
        if (before === now) break;
        const a = this.townName(e.a), b2 = this.townName(e.b);
        const tail = `${e.tariff}% of every sale is taken at the gate${embargo ? ', and caravans are turned back' : ''}.`;
        this.chronicle(['realm', 'tariff'], (_b, id) => (id === e.a || id === e.b
          ? `Our standing with ${id === e.a ? b2 : a} is now ${e.stance}: ${tail}` : `${a} and ${b2} now stand ${e.stance}: ${tail}`),
        `${a} and ${b2} now stand ${e.stance}: ${tail}`);
        break;
      }
      default:
        break;
    }
  }

  // ---------------------------------------------------------------- reading it back

  /** The realm's own log, oldest first. */
  feed(): readonly RealmLine[] {
    return this.st.feed;
  }

  /** Every town's chronicle as one feed, in the order things happened (same moment: by settlement id). */
  chronicleFeed(sinceDay = 0): TownChronicleEntry[] {
    const out: TownChronicleEntry[] = [];
    for (let i = 0; i < this.towns.length; i++) {
      const b = this.towns[i];
      if (!b) continue;
      const C = b.social.chronicle;
      for (let k = 0; k < C.length; k++) if (C[k].day >= sinceDay) out.push({ settlement: i, town: b.town, entry: C[k] });
    }
    const rank = (e: TownChronicleEntry): number => e.entry.day * 2 + (e.entry.phase === 'day' ? 0 : 1);
    out.sort((x, y) => rank(x) - rank(y) || x.settlement - y.settlement || x.entry.n - y.entry.n);
    return out;
  }

  /** The combined chronicle as text, one line per entry, each tagged with its town. */
  chronicleText(sinceDay = 0): string {
    const feed = this.chronicleFeed(sinceDay);
    const lines: string[] = [];
    for (let i = 0; i < feed.length; i++) lines.push(`${feed[i].town}: ${chronicleLine(feed[i].entry)}`);
    return lines.join('\n');
  }

  // ---------------------------------------------------------------- save + fingerprint

  serialize(): SavedWorldBridge {
    const towns: (SavedBridge | null)[] = [];
    for (let i = 0; i < this.towns.length; i++) {
      const b = this.towns[i];
      towns.push(b ? b.serialize() : null);
    }
    return { towns, state: JSON.stringify(this.st) };
  }

  /** One fingerprint for the realm, every society in it, and the news traffic between them. */
  hash(): string {
    const s = JSON.stringify(this.st);
    let h = 0x811c9dc5 | 0;
    for (let i = 0; i < s.length; i++) h = hash32(h, s.charCodeAt(i));
    const parts: string[] = [this.world.hash()];
    for (let i = 0; i < this.towns.length; i++) {
      const b = this.towns[i];
      parts.push(b ? b.hash() : '-');
    }
    parts.push((h >>> 0).toString(16));
    return parts.join('|');
  }
}
