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
 * Realm events reach a town's chronicle the way they would reach its people. What happens in a
 * town, at its gate or on its stretch of road is written there at once (a cart leaving, its own
 * famine given out at the hall, the wardens riding out). What happens elsewhere is written when a
 * carrier brings word of it, and not before. `feed()` is the realm's own log, which waits for nobody.
 *
 * Heat and regard belong to the sims. Where the realm has already raised the player's heat for a
 * theft it tells of, the town's watch reports it and adds none. What a town comes to think of a
 * neighbour whose Chief is the player goes to `world.adjustRegard` at `sync`, once.
 *
 * Pure: imports only src/sim, src/social and src/bridge. No coin moves here: the bridges mirror
 * the sims' wallets, and the world ledger is never touched.
 */
import { PLAYER } from '../sim';
import type { SimEvent } from '../sim';
import { MANUALS, RUNES, isRuneId } from '../sim/techniques';
import { SCHOOLS, TRAIL_PACKS } from '../sim/world';
import type {
  ActionResult, Camp, Caravan, ManualResult, NewsItem, PackClear, SettlementId, SparOpponent, SparResult, TechniqueSlot, WorldEvent, WorldSim,
} from '../sim/world';
import type { ChronicleEntry, Fact, FactVerb, SocialState, SocietySpec } from '../social';
import { VERBS, causeOf, chronicleLine, describeFact, div, findFact, hash32, instigatorOf, partsText, societyOf } from '../social';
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

/**
 * What the player did, as a fact about this town's own player. `{D}` is the item's `detail`
 * (the object of the verb); `else` stands in when an item came with none.
 */
const PLAYER_DEEDS: Record<string, { verb: FactVerb; tpl: string; else: (origin: string) => string }> = {
  slew: { verb: 'slew', tpl: '{S} [slew] {D}', else: (o) => `a terror of the roads near ${o}` },
  defended: { verb: 'defended', tpl: '{S} [fought off] {D}', else: (o) => `those who came against ${o}` },
  repaired: { verb: 'repaired', tpl: '{S} [repaired] {D}', else: (o) => `what lay broken in ${o}` },
  exposed: { verb: 'exposed', tpl: '{S} [exposed] {D}', else: (o) => `a thief before the court of ${o}` },
  rose_to_chief: { verb: 'rose_to_chief', tpl: '{S} [rose to Chief] of {D}', else: (o) => o },
  stole_from: { verb: 'stole_from', tpl: '{S} [stole from] {D}', else: (o) => o },
  blew_up: { verb: 'blew_up', tpl: '{S} [blew up] {D}', else: (o) => `a building in ${o}` },
  damaged: { verb: 'damaged', tpl: '{S} [smashed up] {D}', else: (o) => `a building in ${o}` },
  assaulted: { verb: 'assaulted', tpl: '{S} [attacked] {D}', else: (o) => `one of the people of ${o}` },
  // Older names for a cart robbed on the road (the realm itself says `stole_from`).
  robbery: { verb: 'stole_from', tpl: '{S} [robbed] {D}', else: (o) => `a caravan on the road from ${o}` },
  robbed: { verb: 'stole_from', tpl: '{S} [robbed] {D}', else: (o) => `a caravan on the road from ${o}` },
  theft: { verb: 'stole_from', tpl: '{S} [robbed] {D}', else: (o) => `a caravan on the road from ${o}` },
};

/**
 * The realm's own kinds (the contract on `NewsItem`): how good or bad each is to hear, and where
 * its own town first has it. `hall`: given out at the town hall. `gate`: posted at the gate.
 * `road`: it happened out on the town's stretch of road, and a runner brings it in from the gate.
 * A kind that is not here (and is not a deed of the player's) is told as it came, and stirs nobody.
 */
const WORLD_NEWS: Record<string, { valence: number; at: 'hall' | 'gate' | 'road'; tags: string[] }> = {
  famine: { valence: -40, at: 'hall', tags: ['realm', 'famine', 'loss'] },
  famine_over: { valence: 25, at: 'hall', tags: ['realm', 'famine'] },
  feast: { valence: 40, at: 'hall', tags: ['realm', 'feast'] },
  feast_over: { valence: 0, at: 'hall', tags: ['realm', 'feast'] },
  gift: { valence: 25, at: 'hall', tags: ['realm', 'gift'] },
  tariff: { valence: -15, at: 'gate', tags: ['realm', 'tariff'] },
  embargo: { valence: -30, at: 'gate', tags: ['realm', 'tariff', 'loss'] },
  embargo_lifted: { valence: 25, at: 'gate', tags: ['realm', 'tariff'] },
  // A cart robbed is weight 4 and bad news; one that was only harried, or fought its way clear, is idle word.
  ambush: { valence: -35, at: 'road', tags: ['realm', 'road'] },
  robbery: { valence: -35, at: 'road', tags: ['realm', 'road'] },
  robbed: { valence: -35, at: 'road', tags: ['realm', 'road'] },
  sweep: { valence: 30, at: 'road', tags: ['realm', 'road', 'deed'] },
  contract: { valence: 20, at: 'hall', tags: ['realm', 'contract', 'deed'] },
};
/** The realm ranks a robbed cart at this weight or more (`threats.ts`); below it nothing was lost. */
const AMBUSH_LOSS_WEIGHT = 4;

/**
 * A town's own news is not word from the road: it is the word in the town itself. (It opens with
 * "The", as the road's does: the talk engine lowers that when the line lands mid-sentence.)
 */
const LOCAL_TPL = 'The word in town [is] that {D}';

/**
 * Regard the realm itself moves when word of the player reaches a town whose neighbour they rule
 * (`diplomacyOnEvent`, on `newsArrived`). For these kinds the bridge adds nothing on arrival, and
 * uses the realm's own figure where the realm has no event to act on (the town the news began in).
 */
const REALM_WEIGHS: Record<string, number> = { stole_from: -5, slew: 3 };

/** A line of the realm's own log: what happened on the roads and between the towns. */
export interface RealmLine {
  n: number;
  minute: number;
  text: string;
  tags: string[];
}

/**
 * A town thinks better or worse of another because of what it has heard of that town's Chief
 * (the player). The realm's diplomacy owns regard: the bridge hands each nudge to
 * `world.adjustRegard` at its next `sync`.
 */
export interface RegardNudge {
  /** The town whose regard moves, and the town it is about (where the player holds the seat). */
  of: SettlementId;
  toward: SettlementId;
  delta: number;
  reason: string;
}

/** A nudge the realm has been given: when, and where the regard stood afterwards (null: no road joins the two). */
export interface AppliedRegard extends RegardNudge {
  minute: number;
  regard: number | null;
}

/** How a news item came to be told in a town (see `WorldBridge.deliver`). */
export interface Delivery {
  /** A second carrier with a story the town was already told (`newsRepeated`): it can only strengthen it. */
  again?: boolean;
  /** The realm has already raised the player's heat in that town for this item (`newsArrived.heat`). */
  heatPaid?: boolean;
  /** It came as the realm's own `newsArrived`, so the realm has already weighed what it says of a Chief. */
  realmWeighed?: boolean;
}

/** One entry of the combined chronicle: which town's chronicle it stands in, and the entry. */
export interface TownChronicleEntry {
  settlement: SettlementId;
  town: string;
  entry: ChronicleEntry;
}

export interface WorldBridgeStats {
  /** Stories of a town's own that the bridge sent down the road. */
  posted: number;
  /** News items a carrier brought into a town (`newsArrived`): each is `minted` or `supported`, or found nobody to tell. */
  delivered: number;
  minted: number;
  supported: number;
  /** News items told in the town they began in (its own famine, a cart robbed on its road). */
  told: number;
  /** Stories a later carrier only repeated (`newsRepeated`). */
  repeated: number;
}

interface WorldBridgeState {
  /** Per settlement: the local facts already sent down the road. */
  posted: number[][];
  /** Caravan id -> `phaseSince` of the stop whose news it has already been given. */
  stops: Record<number, number>;
  /** Where the player is. */
  playerAt: SettlementId;
  /** "a:b" -> what the two towns last stood at (so only a real change is noted). */
  relations: Record<string, string>;
  feed: RealmLine[];
  feedCount: number;
  /** Nudges not yet handed to the realm (they go at the next `sync`). */
  regard: RegardNudge[];
  /** The last nudges the realm was given. */
  applied: AppliedRegard[];
  /** The newest realm news item already told in its own town. */
  newsSeen: number;
  /** Ids of the items the bridge posted itself (a town's own facts: that town needs no telling). */
  mine: number[];
  /** "creditor:debtor" -> coin of food left on credit that the creditor's cart has not yet come home to tell of. */
  credit: Record<string, number>;
  /**
   * News id -> what lay behind a story the bridge posted, as words that can leave the town it
   * began in: the reason on record (`cause`) and who set it in motion (`by`: "Lin Fu of Emerald
   * Hollow"). The realm's news item is not touched. Absent until a story has either.
   */
  why?: Record<number, { cause?: string; by?: string }>;
  stats: WorldBridgeStats;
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

function upperFirst(s: string): string {
  return s === '' ? s : s.charAt(0).toUpperCase() + s.slice(1);
}

/** A news item's `detail` as it is spoken: no stray space, no closing full stop. */
function spoken(detail: string): string {
  let t = detail.trim();
  while (t.length > 0 && t.charAt(t.length - 1) === '.') t = t.slice(0, -1).trim();
  return t;
}

const FOES: Record<Camp['kind'], string> = { bandits: 'bandits', cultists: 'cultists', wolves: 'wolves', boar: 'the spirit boar' };

/** Why an accepted notice came to nothing, as the realm gives it, in a sentence. */
function failure(reason: string): string {
  return reason === 'expired' ? 'its time ran out' : reason === '' ? 'it could not be done' : reason;
}

export class WorldBridge {
  readonly world: WorldSim;
  private readonly towns: (SocialBridge | null)[] = [];
  private readonly pick: (town: string, id: SettlementId) => SocietySpec | SocialState | null;
  private st: WorldBridgeState;
  /** Within one `ingestWorld`: a notice was paid out (the pay line says so; the town's own word of it needs no second line). */
  private paidOut = false;

  constructor(world: WorldSim, opts: WorldBridgeOptions = {}) {
    this.world = world;
    this.pick = opts.society ?? ((town) => societyOf(town));
    if (opts.saved) {
      const st = JSON.parse(opts.saved.state) as WorldBridgeState;
      // A save from before the realm's own producers: everything the realm remembers is old news.
      if (st.applied === undefined) st.applied = [];
      if (st.mine === undefined) st.mine = [];
      if (st.credit === undefined) st.credit = {};
      if (st.newsSeen === undefined) st.newsSeen = world.state.nextNewsId - 1;
      if (st.stats.told === undefined) st.stats.told = 0;
      if (st.stats.repeated === undefined) st.stats.repeated = 0;
      this.st = st;
      for (let i = 0; i < world.settlements.length; i++) {
        const saved = opts.saved.towns[i];
        this.towns.push(saved ? new SocialBridge(world.settlements[i].sim, saved) : null);
      }
    } else {
      this.st = {
        posted: [], stops: {}, playerAt: world.state.player.settlement, relations: {}, feed: [], feedCount: 0, regard: [], applied: [],
        newsSeen: world.state.nextNewsId - 1, mine: [], credit: {},
        stats: { posted: 0, delivered: 0, minted: 0, supported: 0, told: 0, repeated: 0 },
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

  get stats(): WorldBridgeStats {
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
   *
   * This is also where the realm is told what the towns have come to think of each other's Chief
   * (`world.adjustRegard`): the `relationChanged` it answers with is in the next `drainEvents()`.
   */
  sync(embodied: readonly SettlementId[] = []): void {
    this.adopt();
    for (let i = 0; i < this.towns.length; i++) {
      const b = this.towns[i];
      if (!b) continue;
      if (embodied.indexOf(i) < 0) b.ingest(b.sim.drainEvents());
      b.sync();
    }
    this.applyRegard();
    this.gatherForCarriers();
  }

  /** A town's own sim events, from whoever drained them. */
  ingestTown(id: SettlementId, events: SimEvent[]): void {
    const b = this.towns[id];
    if (b) b.ingest(events);
  }

  // ---------------------------------------------------------------- pick up

  /** A carrier as a line names it; `at`: the town the line is written in (its own rider is not "from" it). */
  private caravanLabel(c: { kind: string; name: string; home?: SettlementId }, at: SettlementId = -1): string {
    if (c.kind === 'cart') return `The ${c.name} caravan`;
    if (c.kind === 'courier') return c.home === undefined ? 'A courier' : c.home === at ? 'A courier riding home' : `A courier from ${this.townName(c.home)}`;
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
      // Word of the realm (`tidings`, carried in or the town's own) is the realm's to carry: it already is a news item.
      if (!f.truth || f.secret || f.afar || f.resolved || f.verb === 'tidings' || f.kind === 'need' || f.kind === 'rumor' || f.kind === 'memory') continue;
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
      const item = this.world.postNews(id, { kind: news.kind, about: news.about, weight: Math.max(1, Math.min(5, div(f.weight + 10, 20))), detail: news.detail });
      // The town it came from knows it already: it is not told there as word of the realm.
      this.st.mine.push(item.id);
      this.noteWhy(item.id, b, f);
      this.st.stats.posted++;
      n++;
    }
    return n;
  }

  /**
   * What lay behind a story that is leaving town, in words a stranger can be told. A reason that
   * is itself a fact of this town cannot cross (its ids mean nothing elsewhere), so it is told as
   * its own sentence, and only if the town would say it aloud: a charge the watch has acted on, or
   * a true thing that is no secret. Otherwise the clause kept beside it stands.
   */
  private noteWhy(newsId: number, b: SocialBridge, f: Fact): void {
    const soc = b.social;
    const entry: { cause?: string; by?: string } = {};
    const c = causeOf(soc, f);
    if (c !== null && c.factId === undefined) {
      entry.cause = c.text;
    } else if (c !== null) {
      const behind = findFact(soc, c.factId);
      const charge = f.verb === 'punished' || f.verb === 'exposed';
      if (behind !== null && !behind.secret && (charge || (behind.truth && behind.kind !== 'rumor'))) {
        entry.cause = lowerFirst(partsText(describeFact(soc, behind, { speakerId: -2 })));
      } else if (f.cause !== undefined && f.cause !== '') {
        entry.cause = f.cause;
      }
    }
    // Who to ask: whoever set it in motion (for a fine, the guard who levied it: who brought the charge is the watch's to say).
    const who = f.verb === 'punished' ? f.subject : instigatorOf(soc, f);
    if (who !== null && who !== soc.playerId && soc.people[who]) entry.by = `${soc.people[who].name} of ${b.town}`;
    if (entry.cause === undefined && entry.by === undefined) return;
    const why = this.st.why ?? (this.st.why = {});
    // The realm forgets old news; so does this.
    const live = this.world.state.news;
    for (const key of Object.keys(why)) {
      let kept = false;
      for (let i = 0; i < live.length && !kept; i++) kept = live[i].id === Number(key);
      if (!kept) delete why[Number(key)];
    }
    why[newsId] = entry;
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

  /**
   * The story key of an item: the same in every town, whoever brings it and however often. The
   * day is not part of it: wolves that harry the same cart again within the week are the same
   * talk of the town, heard again (`SocialBridge.hearTidings` forgets a story after eight days).
   */
  private keyOf(item: NewsItem): string {
    return `${item.origin}:${item.kind.toLowerCase()}:${item.about}:${item.detail}`;
  }

  /**
   * A news item as a fact of the town it is told in. The realm's `detail` is spoken as it came
   * (the contract on `NewsItem`); an item that came with none gets a plain sentence for its kind.
   */
  private tidingsOf(item: NewsItem, carrier: string): Tidings {
    const origin = this.townName(item.origin);
    const kind = item.kind.toLowerCase();
    const key = this.keyOf(item);
    const weight = Math.max(30, Math.min(90, item.weight * 20));
    const said = spoken(item.detail);
    const deed = PLAYER_DEEDS[kind];
    // The reason travels with the item: whoever is told the news is told why. The realm's own
    // reason comes first; a story a town sent out carries what that town had on record (`noteWhy`).
    const why = this.st.why !== undefined ? this.st.why[item.id] : undefined;
    const reason = item.cause !== undefined ? item.cause : why !== undefined ? why.cause : undefined;
    const cause = reason !== undefined ? lowerFirst(spoken(reason)) : '';
    const by = why !== undefined && why.by !== undefined ? why.by : '';
    if (item.about === 'player' && deed) {
      const mine: Tidings = { key, verb: deed.verb, aboutPlayer: true, detail: said !== '' ? said : deed.else(origin), tpl: deed.tpl, valence: VERBS[deed.verb].valence, weight, carrier };
      if (cause !== '') mine.cause = cause;
      if (by !== '') mine.by = by;
      return mine;
    }
    const named = item.about !== '' && item.about !== 'player';
    // The town the item is about, when it names one; else the town it came from.
    const town = named && this.isTown(item.about) ? item.about : origin;
    const other = town !== origin;
    let detail = said;
    let valence = 0;
    const meta = WORLD_NEWS[kind];
    if (meta !== undefined) {
      valence = meta.valence;
      switch (kind) {
        case 'famine': if (detail === '') detail = `famine has struck ${town}`; break;
        case 'famine_over': if (detail === '') detail = `the Famine in ${town} is over`; break;
        case 'feast': if (detail === '') detail = `${town} is keeping a Feast, with bread to spare`; break;
        case 'feast_over': if (detail === '') detail = `the Feast in ${town} is over`; break;
        case 'gift': if (detail === '') detail = other ? `${town} sent ${origin} a gift of coin` : `a gift of coin came to ${origin}`; break;
        case 'tariff': if (detail === '') detail = other ? `${origin} has changed what its gate takes from ${town}'s carts` : `${origin} has changed what its gate takes from a cart's sales`; break;
        case 'embargo': if (detail === '') detail = other ? `${origin} has closed its gate to ${town}'s carts` : `${origin} has closed its gate to a neighbour's carts`; break;
        case 'embargo_lifted': if (detail === '') detail = other ? `${origin} has opened its gate to ${town}'s carts again` : `${origin} has opened its gate again`; break;
        case 'sweep': if (detail === '') detail = `${town}'s wardens cleared a camp off the road`; break;
        case 'contract': if (detail === '') detail = `a cultivator answered a notice ${town} had posted`; break;
        default: {
          // A cart on the road. Only a robbed one (the realm's weight 4) is bad news; one that got through is idle word.
          const lost = kind !== 'ambush' || item.weight >= AMBUSH_LOSS_WEIGHT;
          if (!lost) valence = item.weight === AMBUSH_LOSS_WEIGHT - 1 ? 15 : -10;
          if (detail === '') {
            const done = kind === 'ambush' ? 'ambushed' : 'robbed';
            const c = named ? this.carrierNamed(item.about) : null;
            detail = c ? `${lowerFirst(this.caravanLabel(c))} was ${done} on the road`
              : named && this.isTown(item.about) ? `a caravan out of ${item.about} was ${done} on the road`
              : `a caravan was ${done} on the road near ${origin}`;
          }
          break;
        }
      }
    } else {
      // A kind this listener has no word for: it is told as it came.
      if (detail === '') {
        detail = item.about === 'player' ? `there is talk of a wandering cultivator out of ${origin}`
          : named && item.about !== origin ? `there is news of ${item.about} out of ${origin}` : `there is news out of ${origin}`;
      }
      const stock = (VERBS as Record<string, { valence: number } | undefined>)[kind];
      if (stock) valence = div(stock.valence, 3);
    }
    const t: Tidings = { key, verb: 'tidings', aboutPlayer: false, detail, valence, weight, carrier };
    if (cause !== '') t.cause = cause;
    if (by !== '') t.by = by;
    return t;
  }

  /**
   * An incident that cost two towns regard through one town's doing is fresh cause for whatever
   * the other holds against it (`Fact.against`): the answer to "Why?" names it. Only the wronged
   * town cites it, and only while the realm's Ledger still remembers the incident.
   */
  private grievance(a: SettlementId, b: SettlementId, blame: SettlementId, reason: string): void {
    const wronged = blame === a ? b : blame === b ? a : -1;
    const tw = wronged >= 0 ? this.towns[wronged] : null;
    if (tw) tw.noteGrievance(this.townName(blame), lowerFirst(spoken(reason)));
    const R = this.world.state.relations;
    for (let i = 0; i < R.length; i++) {
      const r = R[i];
      if (!((r.a === a && r.b === b) || (r.a === b && r.b === a))) continue;
      const live: string[] = [];
      for (let k = 0; k < r.incidents.length; k++) if (r.incidents[k].delta < 0) live.push(lowerFirst(spoken(r.incidents[k].text)));
      const ta = this.towns[a], tb = this.towns[b];
      if (ta) ta.dropGrievance(this.townName(b), live);
      if (tb) tb.dropGrievance(this.townName(a), live);
      return;
    }
  }

  private isTown(name: string): boolean {
    for (let i = 0; i < this.world.settlements.length; i++) if (this.world.settlements[i].sim.name === name) return true;
    return false;
  }

  private townNamed(name: string): SettlementId {
    for (let i = 0; i < this.world.settlements.length; i++) if (this.world.settlements[i].sim.name === name) return i;
    return -1;
  }

  /** The cart or the peddler of that name (a courier has no name worth telling). */
  private carrierNamed(name: string): Caravan | null {
    const C = this.world.state.caravans;
    for (let i = 0; i < C.length; i++) if (C[i].name === name && C[i].kind !== 'courier') return C[i];
    return null;
  }

  /**
   * News has reached a town: re-mint it there. Returns null when that town has no society.
   * `how.again`: a later carrier is only repeating it (`newsRepeated`): the story is strengthened
   * where the town still has it, and is never minted a second time.
   */
  deliver(item: NewsItem, at: SettlementId, carrier: string, how: Delivery = {}): TidingsResult | null {
    const b = this.towns[at];
    if (!b) return null;
    const t = this.tidingsOf(item, carrier);
    if (how.heatPaid) t.heatPaid = true;
    if (how.again) {
      this.st.stats.repeated++;
      return b.hearTidings(t, true);
    }
    const r = b.hearTidings(t);
    this.st.stats.delivered++;
    if (r.fresh) this.st.stats.minted++;
    else if (r.factId >= 0) this.st.stats.supported++;
    if (r.fresh && t.aboutPlayer) this.weighChief(at, item, t, how.realmWeighed === true);
    return r;
  }

  /**
   * Word of the player has reached `at`: if they are another town's Chief, it colours how `at`
   * sees that town. The realm does this itself for a cart robbed and a camp cleared when the word
   * arrives by carrier (`realmWeighed`); in the town where it happened, and for every other deed,
   * the nudge is the bridge's, and goes to the realm at the next `sync`.
   */
  private weighChief(at: SettlementId, item: NewsItem, t: Tidings, realmWeighed: boolean): void {
    // Taking a seat is not something a neighbour holds for or against the town.
    if (t.verb === 'rose_to_chief') return;
    const fixed = REALM_WEIGHS[item.kind];
    if (fixed !== undefined && realmWeighed) return;
    const delta = fixed !== undefined ? fixed : Math.max(-10, Math.min(10, div((t.valence ?? 0) * (t.weight ?? 40), 400)));
    if (delta === 0) return;
    const did = (t.tpl ?? '').replace('{S} ', '').replace('[', '').replace(']', '').replace('{D}', t.detail);
    for (let i = 0; i < this.world.settlements.length; i++) {
      if (i === at || this.world.settlements[i].sim.state.office.holder !== PLAYER) continue;
      this.st.regard.push({ of: at, toward: i, delta, reason: `${this.townName(at)} heard that ${this.townName(i)}'s Chief ${did}` });
    }
    if (this.st.regard.length > REGARD_CAP) this.st.regard.splice(0, this.st.regard.length - REGARD_CAP);
  }

  /** Hand the realm every nudge that is waiting (once each: the list is emptied first). */
  private applyRegard(): void {
    const waiting = this.st.regard;
    if (waiting.length === 0) return;
    this.st.regard = [];
    for (let i = 0; i < waiting.length; i++) {
      const n = waiting[i];
      // What a town holds against a neighbour's Chief, it holds against the neighbour.
      const regard = this.world.adjustRegard(n.of, n.toward, n.delta, n.reason, n.toward);
      this.st.applied.push({ ...n, minute: this.world.state.minute, regard });
    }
    if (this.st.applied.length > REGARD_CAP) this.st.applied.splice(0, this.st.applied.length - REGARD_CAP);
  }

  /**
   * What the towns have come to think of each other because of word about the player as a Chief
   * (plan §6.9): the last nudges the realm was given (`world.adjustRegard`, at `sync`), oldest
   * first. A record only: there is nothing for a caller to apply.
   */
  regardApplied(): readonly AppliedRegard[] {
    return this.st.applied;
  }

  /** Nudges minted since the last `sync` (they go to the realm at the next one). */
  regardWaiting(): readonly RegardNudge[] {
    return this.st.regard;
  }

  // ---------------------------------------------------------------- the town a story began in

  /**
   * Every news item the realm has posted since the last look is told in the town it began in:
   * that town does not wait for a carrier to learn of its own famine. Everywhere else the same
   * item is told when a cart, the peddler or a courier brings it (`newsArrived`).
   */
  private tellAtHome(): void {
    const N = this.world.state.news;
    let seen = this.st.newsSeen;
    for (let i = 0; i < N.length; i++) {
      const item = N[i];
      if (item.id <= this.st.newsSeen) continue;
      if (item.id > seen) seen = item.id;
      if (this.st.mine.indexOf(item.id) >= 0) continue;
      this.tellOrigin(item);
    }
    this.st.newsSeen = seen;
    if (this.st.mine.length > 0) this.st.mine = this.st.mine.filter((id) => id > seen);
  }

  private tellOrigin(item: NewsItem): void {
    const at = item.origin;
    const b = this.towns[at];
    if (!b) return;
    const kind = item.kind.toLowerCase();
    const meta = WORLD_NEWS[kind];
    const deed = item.about === 'player' && PLAYER_DEEDS[kind] !== undefined;
    const t = this.tidingsOf(item, `A runner from the ${b.placeName('gate')}`);
    if (deed || meta === undefined || meta.at === 'road') {
      // It happened out on this town's stretch of road: word comes in by the gate, as a carrier's would.
      // A theft the realm posts, it has raised the hue and cry for already (a cart robbed; a delivery kept).
      if (deed && item.kind === 'stole_from') t.heatPaid = true;
      const r = b.hearTidings(t);
      if (r.factId >= 0) this.st.stats.told++;
      if (r.fresh && t.aboutPlayer) this.weighChief(at, item, t, false);
      return;
    }
    // The town's own business: the hall gives it out, or it is posted at the gate. Nobody carried it in.
    t.local = true;
    t.tpl = LOCAL_TPL;
    t.silent = true;
    this.tellTown(b, t, meta, kind);
    // A change of standing is the same at both gates: the other town has it posted too.
    if (kind === 'tariff') {
      const other = this.townNamed(item.about);
      const ob = other >= 0 && other !== at ? this.towns[other] : null;
      if (ob && item.detail.indexOf(`${this.townName(at)} and ${item.about} are `) === 0) this.tellTown(ob, { ...t }, meta, kind);
    }
  }

  private tellTown(b: SocialBridge, t: Tidings, meta: { at: string; tags: string[] }, kind: string): void {
    // The talk of the town (a second famine ending within the week is the same talk) ...
    if (b.hearTidings(t).factId >= 0) this.st.stats.told++;
    // ... and its line in the chronicle. A notice the player has just been paid for has that line already.
    if (kind === 'contract' && this.paidOut) return;
    const where = meta.at === 'gate' ? `It was posted at the ${b.placeName('gate')}` : `It was given out at the ${b.placeName('hall')}`;
    b.noteRealm(`${where} that ${t.detail}.`, meta.tags);
  }

  // ---------------------------------------------------------------- realm events

  private note(text: string, tags: string[]): void {
    this.st.feedCount++;
    this.st.feed.push({ n: this.st.feedCount, minute: this.world.state.minute, text, tags });
    if (this.st.feed.length > FEED_CAP) this.st.feed.splice(0, this.st.feed.length - FEED_CAP);
  }

  /** One line in one town's chronicle. */
  private line(town: SettlementId, text: string, tags: string[]): void {
    const b = this.towns[town];
    if (b) b.noteRealm(text, tags);
  }

  private caravanOf(id: number): Caravan | null {
    const C = this.world.state.caravans;
    for (let i = 0; i < C.length; i++) if (C[i].id === id) return C[i];
    return null;
  }

  private campOf(id: number): Camp | null {
    const K = this.world.state.camps;
    for (let i = 0; i < K.length; i++) if (K[i].id === id) return K[i];
    return null;
  }

  /**
   * Feed the realm's events in (the caller drained them with `world.drainEvents()`), then tell
   * each town the news the realm has posted about it since the last call.
   */
  ingestWorld(events: WorldEvent[]): void {
    this.adopt();
    this.paidOut = false;
    for (let i = 0; i < events.length; i++) this.worldEvent(events[i]);
    this.tellAtHome();
  }

  private worldEvent(e: WorldEvent): void {
    const W = this.world.state;
    switch (e.type) {
      // ---- news
      case 'newsArrived': {
        const c = this.caravanOf(e.carrier);
        const who = c ? this.caravanLabel(c, e.at) : e.carrierKind === 'courier' ? 'A courier' : 'A traveller off the road';
        this.deliver(e.item, e.at, who, { heatPaid: (e.heat ?? 0) > 0, realmWeighed: true });
        break;
      }
      case 'newsRepeated': {
        const c = this.caravanOf(e.carrier);
        const who = c ? this.caravanLabel(c, e.at) : e.carrierKind === 'courier' ? 'A courier' : 'A traveller off the road';
        this.deliver(e.item, e.at, who, { again: true });
        break;
      }
      // ---- the player
      case 'playerJurisdiction': {
        this.st.playerAt = e.to;
        if (this.towns[e.from]) this.bridge(e.from).setPlayerAway();
        if (this.towns[e.to]) this.bridge(e.to).setPlayerPlace(null);
        const from = this.townName(e.from), to = this.townName(e.to);
        this.note(`The player crossed from ${from} into ${to}.`, ['realm', 'road']);
        this.line(e.from, `You left ${from} for ${to}.`, ['realm', 'road']);
        this.line(e.to, `You crossed into the jurisdiction of ${to}.`, ['realm', 'road']);
        break;
      }
      // ---- carts, the peddler, couriers
      case 'caravanDeparted': {
        const who = this.caravanLabel({ kind: e.kind, name: e.name, home: e.from });
        const from = this.townName(e.from), to = this.townName(e.to);
        const b = this.towns[e.from];
        if (e.kind === 'courier') {
          // A rider with word is heard of where the word lands. One with a Chief's gift is seen off.
          const c = this.caravanOf(e.id);
          if (!c || c.gift <= 0) break;
          this.note(`A courier left ${from} with a gift of ${c.gift} coin for ${to}.`, ['realm', 'gift']);
          if (b) b.noteRealm(`A courier left by the ${b.placeName('gate')} with a gift of ${c.gift} coin for ${to}.`, ['realm', 'gift']);
          break;
        }
        // A town's own carts roll out every day: that is the realm's log, not the town's chronicle.
        // What a town writes down is who came in at its gate.
        this.note(`${who} left ${from} for ${to}.`, ['realm', 'caravan']);
        break;
      }
      case 'caravanArrived': {
        const c = this.caravanOf(e.id);
        // A cart back at its own gate is its own town's business; a rider is heard of by the word he brings.
        if (!c || c.kind === 'courier' || (c.kind !== 'peddler' && e.at === c.home)) break;
        const who = this.caravanLabel(c), at = this.townName(e.at), home = this.townName(c.home);
        const b = this.towns[e.at];
        if (e.turnedBack) {
          this.note(`${who} was turned back at ${at}.`, ['realm', 'caravan', 'tariff']);
          if (b) b.noteRealm(`${who} was turned back at the ${b.placeName('gate')}: the gate is closed to ${home}'s carts.`, ['realm', 'caravan', 'tariff']);
          break;
        }
        this.note(`${who} reached ${at}.`, ['realm', 'caravan']);
        if (b) b.noteRealm(`${who} came in by the ${b.placeName('gate')}${c.kind === 'peddler' ? '' : ` from ${home}`}.`, ['realm', 'caravan']);
        break;
      }
      case 'caravanReturned': {
        // The cart is the first to tell its own town what it left on credit.
        const c = this.caravanOf(e.id);
        for (const key of Object.keys(this.st.credit)) {
          const cut = key.indexOf(':');
          const creditor = Number(key.slice(0, cut)), debtor = Number(key.slice(cut + 1));
          if (creditor !== e.home) continue;
          const coin = this.st.credit[key];
          delete this.st.credit[key];
          const b = this.towns[creditor];
          if (b && coin > 0) b.noteRealm(`${c ? this.caravanLabel(c) : 'The caravan'} came home by the ${b.placeName('gate')} having left ${coin} coin of food in ${this.townName(debtor)} on credit.`, ['realm', 'famine', 'caravan']);
        }
        break;
      }
      case 'caravanRobbed': {
        // The realm raises the hue and cry where it happened, and posts the news that town is told (`tellAtHome`).
        const c = this.caravanOf(e.id);
        this.note(`The player robbed ${c ? lowerFirst(this.caravanLabel(c)) : 'a caravan'} near ${this.townName(e.at)}.`, ['realm', 'road', 'crime']);
        break;
      }
      // ---- the roads
      case 'ambushEnded': {
        // Robbed, harried or fought clear: the realm posts it as news in the town whose stretch of road it was.
        const c = this.caravanOf(e.caravan), k = this.campOf(e.camp);
        const who = c ? this.caravanLabel(c) : 'A caravan';
        const by = k ? `${FOES[k.kind]} of ${k.name}` : 'raiders';
        const text = e.robbed ? `${who} was robbed${e.coin > 0 ? ` of ${e.coin} coin` : ''} by ${by}.` : e.repelled ? `${who} drove off ${by}.` : `${who} was harried by ${by}.`;
        this.note(text, e.robbed ? ['realm', 'road', 'loss'] : ['realm', 'road']);
        break;
      }
      case 'wardenSweep': {
        const k = this.campOf(e.camp);
        const camp = k ? k.name : 'a camp on the road';
        this.note(`${this.townName(e.town)}'s wardens rode against ${camp} and ${e.won ? `cut down ${e.slain}` : 'were beaten back'}.`, ['realm', 'road']);
        // The camp broken for good is told as the realm's own news (`sweep`), with what went back to its owners.
        if (e.won && e.strength <= 0) break;
        const b = this.towns[e.town];
        if (!b) break;
        const out = `The wardens rode out by the ${b.placeName('gate')} against ${camp}`;
        b.noteRealm(e.won && e.slain > 0 ? `${out} and cut down ${e.slain} of its ${k ? FOES[k.kind] : 'fighters'}.` : `${out} and were beaten back.`, ['realm', 'road']);
        break;
      }
      case 'campCleared': {
        const k = this.campOf(e.camp);
        this.note(`${k ? k.name : 'A camp on the road'} was cleared by ${e.by === 'player' ? 'the player' : 'the road wardens'}.`, ['realm', 'road', 'deed']);
        break;
      }
      // ---- famine, feast, and what the towns owe each other
      case 'macroStarted':
        this.note(e.kind === 'famine' ? `Famine has struck ${this.townName(e.settlement)}.` : `A Feast has begun in ${this.townName(e.settlement)}.`, e.kind === 'famine' ? ['realm', 'famine', 'loss'] : ['realm', 'feast']);
        break;
      case 'macroEnded':
        this.note(`The ${e.kind === 'famine' ? 'Famine' : 'Feast'} in ${this.townName(e.settlement)} is over.`, ['realm', e.kind]);
        break;
      case 'reliefCredit': {
        const debtor = this.townName(e.debtor), creditor = this.townName(e.creditor);
        const left = e.owed > 0 ? `${debtor} now owes ${creditor} ${e.owed} coin` : `${debtor} owes ${creditor} nothing more`;
        if (e.credit > 0) {
          // The hungry town has the food and the debt at once; the lender hears when its cart is home.
          const key = `${e.creditor}:${e.debtor}`;
          this.st.credit[key] = (this.st.credit[key] ?? 0) + e.credit;
          this.note(`${creditor} left ${e.credit} coin of food in ${debtor} on credit.`, ['realm', 'famine']);
          this.line(e.debtor, `${creditor}'s cart left ${e.credit} coin of food on credit. ${left}.`, ['realm', 'famine']);
        }
        if (e.repaid > 0) {
          this.note(`${debtor} paid ${creditor} ${e.repaid} coin for food sent on credit. ${left}.`, ['realm', 'famine']);
          // It is paid down a little every day: the day it is cleared is the one worth a line.
          if (e.owed <= 0 && e.forgiven <= 0) {
            const text = `${debtor} paid ${creditor} the last of what it owed for food sent on credit.`;
            this.line(e.debtor, text, ['realm', 'famine']);
            this.line(e.creditor, text, ['realm', 'famine']);
          }
        }
        if (e.forgiven > 0) {
          const text = `${creditor} wrote off ${e.forgiven} coin that ${debtor} owed for food sent on credit.`;
          this.note(text, ['realm', 'famine']);
          this.line(e.debtor, text, ['realm', 'famine']);
          this.line(e.creditor, text, ['realm', 'famine']);
        }
        break;
      }
      case 'giftDelivered':
        // The town that got it hears from its own hall (the realm's `gift` news); the giver, when a carrier comes back.
        this.note(`${this.townName(e.from)}'s gift of ${e.amount} coin reached ${this.townName(e.to)}.`, ['realm', 'gift']);
        break;
      case 'relationChanged': {
        const embargo = e.embargoUntil > W.minute;
        const now = standing(e.stance, e.tariff, embargo);
        const key = `${e.a}:${e.b}`;
        const before = this.st.relations[key];
        this.st.relations[key] = now;
        this.grievance(e.a, e.b, e.blame ?? -1, e.reason);
        // Regard drifts with every trade; only a change of standing, toll or embargo is worth a line, and the
        // towns are told of it by the realm's own news (`tariff`, `embargo`, `embargo_lifted`).
        if (before === now) break;
        this.note(`${this.townName(e.a)} and ${this.townName(e.b)} ${e.stance === 'feud' ? 'are now at feud' : `now stand ${e.stance}`}: the gates take ${e.tariff}% of a cart's sales${embargo ? ', and a gate is closed' : ''}.`, ['realm', 'tariff']);
        break;
      }
      // ---- the notice board (only what the player took up)
      case 'contractAccepted': {
        const k = this.world.contract(e.id);
        if (!k) break;
        this.note(`The player took up ${this.townName(k.poster)}'s notice: ${k.title}.`, ['realm', 'contract']);
        this.line(k.poster, `You took up the notice "${k.title}": ${k.reward} coin when it is done.`, ['realm', 'contract']);
        break;
      }
      case 'contractAbandoned': {
        const k = this.world.contract(e.id);
        if (!k) break;
        this.note(`The player gave up ${this.townName(k.poster)}'s notice: ${k.title}.`, ['realm', 'contract']);
        this.line(k.poster, `You gave up the notice "${k.title}". It cost you Standing in ${this.townName(k.poster)}.`, ['realm', 'contract']);
        break;
      }
      case 'contractDone': {
        const k = this.world.contract(e.id);
        if (!k) break;
        this.paidOut = true;
        const poster = this.townName(k.poster);
        this.note(`The player did ${poster}'s notice: ${k.title} (${e.paid} coin).`, ['realm', 'contract', 'deed']);
        // The reward is paid over the counter of the town the player stands in.
        const here = this.st.playerAt;
        this.line(here, `You did ${here === k.poster ? 'the notice' : `${poster}'s notice`} "${k.title}" and were paid ${e.paid} coin.`, ['realm', 'contract', 'deed']);
        break;
      }
      case 'contractFailed': {
        const k = this.world.contract(e.id);
        // Notices nobody took lapse every day: only the player's own failure is worth a line.
        if (!k || k.acceptedAt <= 0) break;
        this.note(`The player failed ${this.townName(k.poster)}'s notice: ${k.title} (${failure(e.reason)}).`, ['realm', 'contract']);
        // Walking off with the goods has its own lines: the notice given up, and the theft.
        if (e.reason === 'abandoned with the goods') break;
        const text = `"${k.title}", came to nothing: ${failure(e.reason)}.`;
        this.line(k.poster, `The notice you took up, ${text}`, ['realm', 'contract']);
        if (this.st.playerAt !== k.poster) this.line(this.st.playerAt, `${this.townName(k.poster)}'s notice that you took up, ${text}`, ['realm', 'contract']);
        break;
      }
      case 'settlementFounded':
        this.note(`${upperFirst(e.name)} was founded.`, ['realm']);
        break;
      // Loading, a sale, an ambush begun, a notice posted: the day's business, and nobody's news.
      default:
        break;
    }
  }

  // ---------------------------------------------------------------- schools and techniques

  /** Enter a school as its lowest rank. */
  joinSchool(id: string): ActionResult {
    const r = this.world.joinSchool(id);
    const def = SCHOOLS[id];
    if (r.ok && def) this.note(`The player joined the ${def.name} at the rank of ${def.ranks[0].name}.`, ['realm', 'school']);
    return r;
  }

  /** A spar at a school ended. Standing is paid to a disciple only, once a day per opponent. */
  schoolSpar(id: string, opponent: SparOpponent, won: boolean, counters: number): SparResult {
    const r = this.world.schoolSpar(id, opponent, won, counters);
    const def = SCHOOLS[id];
    if (r.ok && r.promoted && def) this.note(`The ${def.name} raised the player to the rank of ${def.ranks[r.rank].name}.`, ['realm', 'school']);
    return r;
  }

  /** Read a manual at the school's stele: it teaches exactly the runes it holds. */
  readManual(id: string, manual: string): ManualResult {
    const r = this.world.readManual(id, manual);
    const book = MANUALS[manual];
    if (r.ok && book) {
      const names = r.runes.map((x) => (isRuneId(x) ? RUNES[x].name : x));
      this.note(`The player read ${book.name} at the stele${names.length ? `: ${names.join(', ')}` : ''}.`, ['realm', 'school']);
    }
    return r;
  }

  /** Put a known form or a recipe of known runes in slot 0..2 (C, V, Q). */
  setTechniqueSlot(i: number, slot: TechniqueSlot): ActionResult {
    return this.world.setTechniqueSlot(i, slot);
  }

  /** The last beast of a trail pack fell. */
  packCleared(i: number): PackClear {
    const r = this.world.packCleared(i);
    const def = TRAIL_PACKS[i];
    if (r.cleared && def) this.note(`The player cleared the beasts on the dojo trail (${def.name.charAt(0).toLowerCase()}${def.name.slice(1)}).`, ['realm', 'road']);
    return r;
  }

  // ---------------------------------------------------------------- reading it back

  /** The realm's own log, oldest first: everything, at the moment it happened, whoever in the towns knows of it. */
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
