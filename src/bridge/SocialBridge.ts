/**
 * The bridge between the two pure halves of ONE town (a realm has one bridge per settlement;
 * `WorldBridge` owns them and carries the news between them):
 *
 *   src/sim     who is where, who owns which coin, the courts, the cell, the Chief's seat
 *   src/social  who knows what, who feels what about whom, what they say and do about it
 *
 * The bridge owns no gameplay of its own. It keeps the two in step:
 *
 *  - ONE CAST. Villager `vid` in the sim is person `vid + 1` in the social engine; the player is
 *    PLAYER (-1) in the sim and person 0 in the social engine. So `person = party + 1` always.
 *  - ONE PURSE. The sim's wallets are the truth. Before any social call the wallets are copied in;
 *    after it, every wallet the social engine changed is replayed as a real `sim.transfer` (a coin
 *    that vanishes there - a guard's fine - lands in the village treasury; a coin that appears from
 *    nowhere is discarded). The closed coin loop can therefore never be broken from this side.
 *  - ONE CLOCK. The sim's minute drives everything: each villager takes one social turn in working
 *    hours and one at supper, when they are awake, standing somewhere, and have company.
 *  - ONE PLACE. Everybody's `at` is read from the sim before every social call.
 *
 * world -> social:  `placeDamaged`, `assault`, `raidRepelled`, ... with witnesses chosen by the caller
 *                   (the 3D game passes real sightlines; a headless run passes who shares the place).
 * social -> world:  `drain()` returns barks, staged duels, crime reports and the rest; crime reports
 *                   against villagers have already become court cases in the sim by then.
 *
 * Pure: imports only src/sim and src/social. Deterministic: same seed + same calls = same village.
 */
import type { CourtCase, Election, Party, SimEvent, VillageSim, Villager } from '../sim';
import { DAY, PLAYER, TREASURY, dayOf, minuteOfDay, nodePlace } from '../sim';
import type {
  Block, Fact, FactVerb, Part, PersonId, Reply, SocialEffect, SocialState, SocietySpec, Stance, Suggestion, Suggestions,
} from '../social';
import {
  EMERALD_HOLLOW_SOCIETY, actNpc, actOnCrime, addFact, adjustTie, applyWorldEvent, believes, createSociety, deserialize, div,
  drainEffects, endOfDay, factText, followUps, isCrime, isWay, learnFact, log, noteDeparture, onLearn, openCrimeOf, partsText, peekTie, roleClassOf,
  rngShuffle, serialize, societyOf, speak, standingAt, stanceOf, stateHash, suggestBlocks, tellFact,
} from '../social';

// ------------------------------------------------------------------ ids

export function personOf(party: Party): PersonId {
  return party + 1;
}
export function partyOf(person: PersonId): Party {
  return person - 1;
}

// ------------------------------------------------------------------ what the bridge tells the game

export type BridgeEvent =
  /** Two villagers spoke (an autonomous turn): float it over their heads. */
  | { type: 'talk'; from: Party; to: Party; card: string; said: string; reply: string; outcome: string }
  /** A villager says something to the player unprompted. */
  | { type: 'bark'; from: Party; text: string }
  | { type: 'bond'; change: 'friends' | 'rivals' | 'lovers' | 'wed' | 'peace' | 'parted'; a: Party; b: Party }
  /** Two villagers came to blows; the social engine already knows who wins - stage it. */
  | { type: 'duel'; a: Party; b: Party; winner: Party }
  /** A duel with the player in it: the game fights it and answers with `duelResult`. */
  | { type: 'duelChallenge'; challenger: Party; target: Party }
  | { type: 'crimeReport'; suspect: Party; reporter: Party; guard: Party; severity: number; text: string; caseId: number }
  /** The watch has been told about the player: heat was added in the sim. */
  | { type: 'heat'; amount: number; text: string }
  | { type: 'coins'; from: Party; to: Party; amount: number }
  | { type: 'scandal'; a: Party; b: Party; text: string }
  | { type: 'stance'; who: Party; stance: Stance }
  /** A line for the HUD (verdicts, votes, jailings). */
  | { type: 'notice'; text: string; tone: 'good' | 'bad' | 'neutral' };

interface Turn {
  pid: PersonId;
  at: number;
  until: number;
}

interface BridgeState {
  /** Last sim minute the bridge has processed. */
  minute: number;
  turns: Turn[];
  /** key -> last sim minute (dedupes repeated world reports). */
  throttle: Record<string, number>;
  /** court case id -> the social fact it was raised from. */
  caseFact: Record<number, number>;
  /** Villager (person id) the player owes a duel, or -1. */
  pendingDuel: number;
  /** Where the player stands (a social place id). */
  playerPlace: string;
  turnsTaken: number;
  coinToTreasury: number;
  coinDiscarded: number;
  /** Story key -> the local fact word from the road was minted as (absent until the first news arrives). */
  heard?: Record<string, number>;
  /** Facts whose heat the realm has already put on the player here: the watch reports them and adds none. */
  paid?: number[];
}

/** What a saved bridge is restored from (`SocialBridge.serialize()`). */
export interface SavedBridge {
  social: string;
  bridge: string;
}

/**
 * Word from another town, ready to become a fact of this one. Every id in the fact is local:
 * the player is this town's player, and anyone or anything foreign is free text in `detail`.
 */
export interface Tidings {
  /** The same story under the same key is one fact: a second carrier adds support, not a duplicate. */
  key: string;
  verb: FactVerb;
  /** The player did it (a deed, a crime). Otherwise nobody here did: the fact is impersonal. */
  aboutPlayer: boolean;
  detail: string;
  tpl?: string;
  valence?: number;
  weight?: number;
  /** Who brought it, as the chronicle should name them ("The Green Banner caravan"). */
  carrier: string;
  /** Why it happened, as the realm has it (`NewsItem.cause`): told with the story, and the answer to "Why?". */
  cause?: string;
  /** Who set it in motion, as a stranger would name them ("Lin Fu of Emerald Hollow"): who to ask, when no reason came with it. */
  by?: string;
  /**
   * It happened in this town, or to it (its own famine, a gift to its own treasury): it is the
   * town's own knowledge, not word a carrier brought in. Default: carried (`Fact.afar`).
   */
  local?: boolean;
  /** Write no chronicle line: the caller writes its own. */
  silent?: boolean;
  /**
   * The realm has already raised the player's heat in this town for this story (the hue and cry
   * after a robbery). The watch still hears of it and reports it, but adds no heat of its own.
   */
  heatPaid?: boolean;
}

export interface TidingsResult {
  factId: number;
  /** False when the town had this story already and the carrier only added support. */
  fresh: boolean;
  /** People who came to believe it from this telling. */
  told: number;
}

const DAY_TURNS: [number, number] = [390, 1020]; // 06:30 - 17:00
const EVE_TURNS: [number, number] = [1095, 1290]; // 18:15 - 21:30
const RETRY_MIN = 20;
/**
 * For the first days the village sits on its secrets (the steward's skimming above all): bringing
 * them into the open is the player's road to the seat. Leave it long enough and they sort it out themselves.
 */
const HUSH_DAYS = 14;
const HUSH_EARLY = 90;
const HUSH_LATE = 20;
const ROAD = 'road';
/** Where the player is while they are in another town: a place of this society nobody else ever stands in. */
const AFAR = 'afar';
/** A story heard again within this many days is the same story; later than that it is news again. */
const STORY_DAYS = 8;
/** Where a carrier's news is told aloud: the inn and the market square. */
const NEWS_PLACES: readonly string[] = ['inn', 'plaza'];

/**
 * Street places the sim has and a society spec may leave out. The name comes from the sim's own
 * layout when it has one; these are the fallbacks.
 */
const EXTRA_PLACES: { id: string; name: string; blurb: string }[] = [
  { id: 'plaza', name: 'Central Plaza', blurb: 'The crossroads, the well, and the Needs Board.' },
  { id: 'gate', name: 'South Gate', blurb: 'Where the road leaves the village.' },
  { id: ROAD, name: 'the village roads', blurb: 'Between one door and the next.' },
];

export interface SupportRow {
  vid: number;
  name: string;
  /** How this villager weighs the player, and the sitting Chief. */
  you: number;
  chief: number;
  backsYou: boolean;
}

export class SocialBridge {
  readonly sim: VillageSim;
  readonly social: SocialState;
  private st: BridgeState;
  private out: BridgeEvent[] = [];
  /**
   * True when the bridge is the only thing watching (headless): a guard who sees a deed raises the
   * heat here. The 3D game sets it false, because there the runtime's own witnesses already told the
   * watch about blasts, blows and breakouts - the same deed must not be counted twice.
   */
  directHeat = true;
  private mute = false;
  private depth = 0;
  /** The fact of the last `crime_reported` effect: the `heat` effect that follows it is for that fact. */
  private reported = -1;

  /**
   * One bridge per settlement: the settlement's sim, and its society.
   *
   * `society` may be a fresh `SocialState` (from `createSociety`), a `SocietySpec` to raise one
   * from with the sim's seed, or a saved bridge. Left out, the society written for a town of the
   * sim's name is raised (`societyOf(sim.name)`; Emerald Hollow's when nobody wrote one).
   */
  constructor(sim: VillageSim, society?: SocialState | SocietySpec | SavedBridge) {
    this.sim = sim;
    if (society && 'bridge' in society) {
      this.social = deserialize(society.social);
      this.st = JSON.parse(society.bridge) as BridgeState;
      this.markOpenAir(societyOf(sim.name) ?? EMERALD_HOLLOW_SOCIETY);
      this.markWays();
    } else {
      this.social = society && 'people' in society ? society
        : createSociety(society ?? societyOf(sim.name) ?? EMERALD_HOLLOW_SOCIETY, sim.state.seed);
      this.st = {
        minute: sim.state.minute, turns: [], throttle: {}, caseFact: {}, pendingDuel: -1, playerPlace: 'plaza',
        turnsTaken: 0, coinToTreasury: 0, coinDiscarded: 0,
      };
      this.align();
    }
  }

  // ---------------------------------------------------------------- setup + save

  /** Make the social cast the sim's cast: same people in the same order, the sim's homes, jobs and purses. */
  private align(): void {
    const S = this.sim.state, soc = this.social;
    if (soc.people.length !== S.villagers.length + 1) throw new Error('bridge: the two casts differ in size');
    for (let i = 0; i < S.villagers.length; i++) {
      const v = S.villagers[i], p = soc.people[i + 1];
      if (p.name !== v.name) throw new Error(`bridge: cast mismatch at ${i}: "${v.name}" vs "${p.name}"`);
      if (p.isGuard !== (v.role === 'guard')) throw new Error(`bridge: role mismatch for ${v.name}: ${v.role} vs ${p.role}`);
    }
    for (let i = 0; i < EXTRA_PLACES.length; i++) {
      const x = EXTRA_PLACES[i];
      if (!this.hasPlace(x.id)) soc.places.push({ id: x.id, name: this.simPlaceName(x.id) ?? x.name, kind: 'public', ownerId: null, blurb: x.blurb, open: true });
    }
    this.markWays();
    for (let i = 0; i < S.villagers.length; i++) {
      const v = S.villagers[i], p = soc.people[i + 1];
      if (this.hasPlace(v.home)) p.home = v.home;
      if (this.hasPlace(v.work)) p.work = v.work;
    }
    soc.world = { courts: true, hush: HUSH_EARLY };
    this.syncClock(S.minute);
    this.mirror();
    soc.effects = [];
  }

  serialize(): SavedBridge {
    return { social: serialize(this.social), bridge: JSON.stringify(this.st) };
  }

  /** One fingerprint for the whole village: economy, society and the bridge between them. */
  hash(): string {
    return `${this.sim.hash()}:${stateHash(this.social).toString(16)}:${JSON.stringify(this.st).length}`;
  }

  get stats(): { turnsTaken: number; coinToTreasury: number; coinDiscarded: number } {
    return { turnsTaken: this.st.turnsTaken, coinToTreasury: this.st.coinToTreasury, coinDiscarded: this.st.coinDiscarded };
  }

  /** Everything the social side wants the world to show since the last call. */
  drain(): BridgeEvent[] {
    const o = this.out;
    this.out = [];
    return o;
  }

  // ---------------------------------------------------------------- places + clock

  /** The roads are the way between places, not a place: nobody "at" them is with anybody (whereabouts.ts). */
  private markWays(): void {
    const P = this.social.places;
    for (let i = 0; i < P.length; i++) if (P[i].id === ROAD || P[i].id === AFAR) P[i].way = true;
  }

  /**
   * A society saved before places knew whether they were under the sky: take it from the town's
   * spec, and the street places the bridge adds are all out of doors.
   */
  private markOpenAir(spec: SocietySpec): void {
    const fresh = spec.places(), P = this.social.places;
    for (let i = 0; i < P.length; i++) {
      let open = false;
      for (let k = 0; k < EXTRA_PLACES.length; k++) if (EXTRA_PLACES[k].id === P[i].id) open = true;
      for (let k = 0; k < fresh.length; k++) if (fresh[k].id === P[i].id) open = fresh[k].open;
      if (P[i].id === AFAR) open = true;
      // `deserialize` gives an old save's places `open: false`; a new save already carries the truth, and this agrees with it.
      P[i].open = open;
    }
  }

  private hasPlace(id: string): boolean {
    const P = this.social.places;
    for (let i = 0; i < P.length; i++) if (P[i].id === id) return true;
    return false;
  }

  /** Sim place -> social place (the board stands in the plaza). */
  place(id: string | null | undefined): string {
    if (!id) return ROAD;
    if (id === 'board') return 'plaza';
    return this.hasPlace(id) ? id : ROAD;
  }

  /** What the sim's layout calls a place, if it has it. */
  private simPlaceName(id: string): string | null {
    const P = this.sim.layout.places;
    for (let i = 0; i < P.length; i++) if (P[i].id === id) return P[i].name;
    return null;
  }

  /** What this town calls a place ("Jade Cloud Pavilion"). */
  placeName(id: string): string {
    const P = this.social.places;
    for (let i = 0; i < P.length; i++) if (P[i].id === id) return P[i].name;
    return this.simPlaceName(id) ?? id;
  }

  /** The town's name, as the sim's settlement carries it. */
  get town(): string {
    return this.sim.name;
  }

  /** Where the watch locks people up, as the town says it. */
  private get cell(): string {
    return this.social.words?.cell ?? 'the Watchtower cell';
  }

  private placeIndex(id: string): number {
    const P = this.social.places;
    for (let i = 0; i < P.length; i++) if (P[i].id === id) return i;
    return 0;
  }

  private syncClock(minute: number): void {
    const mod = minuteOfDay(minute);
    this.social.day = dayOf(minute);
    this.social.phase = mod >= 300 && mod < 1080 ? 'day' : 'evening';
    if (this.social.world) this.social.world.hush = this.social.day <= HUSH_DAYS ? HUSH_EARLY : HUSH_LATE;
  }

  /**
   * Keep up with where everyone is to be found, and write down who saw whom leave. Run on every
   * sync (the social engine's own `at` is only brought up to date when somebody speaks, and a walk
   * to the barn and back fits between two conversations): `afield` holds where a villager is
   * whenever that is not what `at` says, so `standingAt` is always the sim's truth, and the people
   * a departure is seen by are the people standing there at that minute.
   */
  private track(): void {
    const V = this.sim.state.villagers, soc = this.social;
    for (let i = 0; i < V.length; i++) {
      const p = soc.people[i + 1];
      const was = standingAt(soc, p.id), now = this.foundAt(V[i], was);
      if (now === was) continue;
      if (p.alive) noteDeparture(soc, p.id, was, this.boundFor(V[i], now));
      if (now === p.at) delete soc.afield[p.id];
      else soc.afield[p.id] = now;
    }
  }

  /** Copy the sim's truth (purses, whereabouts) into the social engine. */
  private mirror(): void {
    const S = this.sim.state, soc = this.social;
    const evening = soc.phase === 'evening';
    this.track();
    let seat = 0;
    for (let i = 0; i < S.villagers.length; i++) {
      const v = S.villagers[i], p = soc.people[i + 1];
      p.coin = v.coin;
      const at = v.at ? this.place(v.at) : ROAD;
      // Where they are to be found stays the truth whatever `at` is about to become.
      const found = standingAt(soc, p.id);
      p.at = at;
      if (found === at) delete soc.afield[p.id];
      else soc.afield[p.id] = found;
      if (at === ROAD) p.group = -1 - p.id; // walking alone
      else if (v.planKind === 'jailed') p.group = 950;
      else if (evening && at === 'inn') p.group = 100 + div(seat++, 4); // supper tables of four
      else p.group = this.placeIndex(at);
    }
    const me = soc.people[soc.playerId];
    me.coin = S.player.coin;
    me.at = this.hasPlace(this.st.playerPlace) ? this.st.playerPlace : ROAD;
    if (soc.playerAway) me.group = -1; // no circle here has them in it
  }

  /**
   * Where someone looking for a villager would find them: the place they are in, else the field,
   * wood or mine whose plot, tree or vein they are working (the sim has those "at" nowhere), else
   * the roads. Walking from one row to the next of the field they were already in is still being
   * in that field (`was` = where they were found last).
   */
  private foundAt(v: Villager, was: string): string {
    if (v.at) return this.place(v.at);
    const node = v.travel ? v.travel.node : v.actionNode;
    const field = node ? this.place(nodePlace(node)) : ROAD;
    return field !== ROAD && (!v.travel || was === field) ? field : ROAD;
  }

  /**
   * Where a villager who has just left is bound, as they would have said on their way out: where
   * they have already got to, else the place their walk ends at (or the field their walk ends
   * in). Null when the plan names none (a patrol point, a trouble spot). Always the truth in this build.
   */
  private boundFor(v: Villager, found: string): string | null {
    if (found !== ROAD) return found;
    const t = v.travel;
    const to = !t ? ROAD : t.place ? this.place(t.place) : t.node ? this.place(nodePlace(t.node)) : ROAD;
    return to === ROAD ? null : to;
  }

  /** Tell the bridge where the player is standing (a sim place id, or null for the open road). They are in this town. */
  setPlayerPlace(place: string | null): void {
    if (this.social.playerAway) delete this.social.playerAway;
    this.st.playerPlace = this.place(place);
    this.social.people[this.social.playerId].at = this.st.playerPlace;
  }

  /**
   * The player has left for another town. They stay a person of this society (what people here
   * think of them keeps), but nobody here can see, greet or overhear them until they come back
   * (`setPlayerPlace`).
   */
  setPlayerAway(): void {
    const soc = this.social;
    if (!this.hasPlace(AFAR)) soc.places.push({ id: AFAR, name: 'the far end of the road', kind: 'public', ownerId: null, blurb: 'Out of sight and out of earshot.', open: true, way: true });
    soc.playerAway = true;
    this.st.playerPlace = AFAR;
    const me = soc.people[soc.playerId];
    me.at = AFAR;
    me.group = -1;
  }

  /** False while the player is in another town. */
  get playerHere(): boolean {
    return !this.social.playerAway;
  }

  // ---------------------------------------------------------------- the one door into the social engine

  /**
   * Run a social call with the sim's truth copied in, then replay what it did to anyone's purse as
   * real transfers and turn its effects into bridge events / sim actions.
   */
  private run<T>(fn: () => T, mint: 'discard' | 'pair' = 'pair'): T {
    if (this.depth > 0) return fn(); // already inside a mirrored call
    this.depth++;
    this.mirror();
    let r: T;
    try {
      r = fn();
    } finally {
      this.depth--;
    }
    this.reconcile(mint);
    this.collect();
    return r;
  }

  private reconcile(mint: 'discard' | 'pair'): void {
    const S = this.sim.state, soc = this.social;
    const n = soc.people.length;
    const purse = (pid: number) => (pid === 0 ? S.player.coin : S.villagers[pid - 1].coin);
    const losers: number[] = [], gainers: number[] = [];
    const delta: number[] = [];
    for (let pid = 0; pid < n; pid++) {
      const d = Math.trunc(soc.people[pid].coin) - purse(pid);
      delta.push(d);
      if (d < 0) losers.push(pid);
      else if (d > 0) gainers.push(pid);
    }
    if (losers.length > 0 || gainers.length > 0) {
      let g = 0;
      for (let i = 0; i < losers.length; i++) {
        const from = losers[i];
        let owe = -delta[from];
        while (mint === 'pair' && owe > 0 && g < gainers.length) {
          const to = gainers[g];
          const amt = Math.min(owe, delta[to]);
          const moved = this.sim.transfer(partyOf(from), partyOf(to), amt, 'social');
          owe -= amt;
          delta[to] -= amt;
          if (delta[to] <= 0) g++;
          if (moved <= 0) break;
        }
        // Coin that left a purse and reached nobody (a gift laid on the table): the village chest takes it.
        // Booked as a gift, never as a fine: paying the watch closes a crime, and a present must not.
        if (owe > 0) this.st.coinToTreasury += this.sim.transfer(partyOf(from), TREASURY, owe, 'gift');
      }
      // Coin from nowhere is not coin.
      for (let i = 0; i < gainers.length; i++) if (delta[gainers[i]] > 0) this.st.coinDiscarded += delta[gainers[i]];
    }
    for (let pid = 0; pid < n; pid++) soc.people[pid].coin = purse(pid);
  }

  private collect(): void {
    const fx: SocialEffect[] = drainEffects(this.social);
    for (let i = 0; i < fx.length; i++) this.effect(fx[i]);
  }

  private fact(id: number): Fact | null {
    const F = this.social.facts;
    for (let i = F.length - 1; i >= 0; i--) if (F[i].id === id) return F[i];
    return null;
  }

  private name(pid: PersonId): string {
    return pid === this.social.playerId ? 'you' : this.social.people[pid].name;
  }

  private effect(e: SocialEffect): void {
    const soc = this.social;
    // Only the effect right after a report is that report's heat.
    const reported = this.reported;
    this.reported = -1;
    switch (e.type) {
      case 'crime_reported': {
        const f = this.fact(e.factId);
        const text = f ? factText(soc, f) : 'a crime';
        let caseId = -1;
        if (e.suspectId !== soc.playerId) {
          caseId = this.sim.fileCase({
            // Robbing the chest you were trusted with weighs heavier than the coin taken.
            suspect: partyOf(e.suspectId), charge: f ? f.verb : 'crime', label: text, severity: f && f.verb === 'skims' ? e.severity + 15 : e.severity,
            evidence: f ? this.evidence(f) : 40, reporter: partyOf(e.reporterId),
            restitution: f && f.verb === 'skims' ? 10 : 0,
          });
          if (caseId >= 0 && f) this.st.caseFact[caseId] = f.id;
        }
        this.out.push({ type: 'crimeReport', suspect: partyOf(e.suspectId), reporter: partyOf(e.reporterId), guard: partyOf(e.guardId), severity: e.severity, text, caseId });
        this.reported = e.factId;
        break;
      }
      case 'heat': {
        // A guard's report is followed at once by its heat: the realm may have counted this one already.
        const paid = reported >= 0 && this.st.paid !== undefined && this.st.paid.indexOf(reported) >= 0;
        if (this.mute || paid) break;
        if (e.suspectId === soc.playerId && e.amount > 0) {
          const amount = Math.min(60, e.amount);
          this.sim.addHeat(amount);
          this.out.push({ type: 'heat', amount, text: 'The watch has heard what you did.' });
        }
        break;
      }
      case 'duel_challenge': {
        const a = e.challengerId, b = e.targetId;
        if (a === soc.playerId || b === soc.playerId) {
          this.st.pendingDuel = a === soc.playerId ? b : a;
          this.out.push({ type: 'duelChallenge', challenger: partyOf(a), target: partyOf(b) });
          break;
        }
        let winner = a;
        for (let i = soc.facts.length - 1; i >= 0; i--) {
          const f = soc.facts[i];
          if (f.verb === 'bested' && ((f.subject === a && f.object === b) || (f.subject === b && f.object === a))) {
            winner = f.subject;
            break;
          }
        }
        this.out.push({ type: 'duel', a: partyOf(a), b: partyOf(b), winner: partyOf(winner) });
        break;
      }
      case 'coins':
        this.out.push({ type: 'coins', from: partyOf(e.fromId), to: partyOf(e.toId), amount: e.amount });
        break;
      case 'bark':
        this.out.push({ type: 'bark', from: partyOf(e.speakerId), text: e.text });
        break;
      case 'relationship':
        this.out.push({ type: 'bond', change: e.change, a: partyOf(e.a), b: partyOf(e.b) });
        break;
      case 'scandal': {
        const f = this.fact(e.factId);
        this.out.push({ type: 'scandal', a: partyOf(e.a), b: partyOf(e.b), text: f ? factText(soc, f) : 'a scandal' });
        break;
      }
      case 'stance':
        if (e.towardId === soc.playerId) this.out.push({ type: 'stance', who: partyOf(e.personId), stance: e.stance });
        break;
    }
  }

  /** How well a charge can be proven: true deeds leave traces, and every believer is a witness. */
  private evidence(f: Fact): number {
    let believers = 0;
    f.knowerIds.forEach((pid) => {
      const p = this.social.people[pid];
      if (p && p.alive && pid !== f.subject && !p.disbelieved.has(f.id) && !p.unsure.has(f.id)) believers++;
    });
    return Math.max(0, Math.min(100, (f.truth ? 45 : 5) + Math.min(40, believers * 8)));
  }

  // ---------------------------------------------------------------- the clock: NPC turns

  /** Headless driver: tick the sim minute by minute with the society running alongside. */
  advance(minutes: number): void {
    for (let i = 0; i < minutes; i++) {
      this.sim.tick(1);
      this.ingest(this.sim.drainEvents());
      this.sync();
    }
  }

  private awake(vid: number): boolean {
    const v = this.sim.state.villagers[vid];
    return v.koMinutes === 0 && v.action !== 'sleep' && v.at !== null && v.planKind !== 'shelter';
  }

  private canAct(pid: PersonId): boolean {
    const S = this.sim.state, v = S.villagers[pid - 1];
    if (!this.awake(pid - 1) || v.planKind === 'court' || v.planKind === 'jailed' || v.planKind === 'defend') return false;
    if (S.cave.raid) return false;
    for (let i = 0; i < S.villagers.length; i++) {
      if (i !== pid - 1 && S.villagers[i].at === v.at && this.awake(i) && S.villagers[i].planKind !== 'jailed') return true;
    }
    return false;
  }

  private schedule(from: number, hours: [number, number]): void {
    const soc = this.social;
    const order: PersonId[] = [];
    for (let i = 1; i < soc.people.length; i++) if (soc.people[i].alive) order.push(i);
    rngShuffle(soc, order);
    const base = from - minuteOfDay(from);
    const span = hours[1] - hours[0];
    for (let i = 0; i < order.length; i++) {
      this.st.turns.push({ pid: order[i], at: base + hours[0] + div(i * span, order.length), until: base + hours[1] + 60 });
    }
  }

  /** Catch the society up to the sim's clock. Call after the sim has ticked (any number of minutes). */
  sync(): void {
    const now = this.sim.state.minute, st = this.st;
    this.track();
    for (let m = st.minute + 1; m <= now; m++) {
      const mod = minuteOfDay(m);
      if (mod === 0) {
        // Midnight: the social day closes (the allowance it hands out is not real coin: discarded).
        this.social.day = dayOf(m - 1);
        this.social.phase = 'evening';
        this.run(() => endOfDay(this.social), 'discard');
      }
      this.syncClock(m);
      if (mod === DAY_TURNS[0]) this.schedule(m, DAY_TURNS);
      else if (mod === EVE_TURNS[0]) this.schedule(m, EVE_TURNS);
      for (let i = 0; i < st.turns.length; i++) {
        const t = st.turns[i];
        if (t.at > m) continue;
        if (!this.canAct(t.pid)) {
          t.at = m + RETRY_MIN;
          if (t.at > t.until) st.turns.splice(i--, 1);
          continue;
        }
        st.turns.splice(i--, 1);
        this.turn(t.pid);
      }
    }
    st.minute = now;
  }

  private turn(pid: PersonId): void {
    const res = this.run(() => actNpc(this.social, pid));
    this.st.turnsTaken++;
    if (!res || !res.reply) return;
    const r = res.reply;
    if (r.toId === this.social.playerId) return; // a bark effect already carries it
    this.out.push({
      type: 'talk', from: partyOf(r.fromId), to: partyOf(r.toId), card: res.option.card,
      said: partsText(r.said), reply: partsText(r.parts), outcome: r.outcome,
    });
  }

  // ---------------------------------------------------------------- sim -> social

  private everyone(): PersonId[] {
    const out: PersonId[] = [];
    for (let i = 0; i < this.social.people.length; i++) if (this.social.people[i].alive) out.push(i);
    return out;
  }

  /** The debt is paid: the culprit's open crimes stop poisoning every tie. */
  private absolve(pid: PersonId): void {
    const F = this.social.facts;
    for (let i = 0; i < F.length; i++) if (F[i].subject === pid && isCrime(F[i])) F[i].resolved = true;
    if (this.social.heat[pid] !== undefined) delete this.social.heat[pid];
  }

  /** Feed what the sim did (verdicts, jailings, votes) into what the village knows. */
  ingest(events: SimEvent[]): void {
    for (let i = 0; i < events.length; i++) this.simEvent(events[i]);
  }

  private simCase(id: number): CourtCase | null {
    const C = this.sim.state.justice.cases;
    for (let i = 0; i < C.length; i++) if (C[i].id === id) return C[i];
    return null;
  }

  private simEvent(e: SimEvent): void {
    const soc = this.social, S = this.sim.state;
    switch (e.type) {
      case 'caseFiled':
        this.out.push({ type: 'notice', tone: 'neutral', text: `${S.villagers[e.suspect].name} is summoned to court: ${e.label}.` });
        break;
      case 'courtOpened':
        this.out.push({ type: 'notice', tone: 'neutral', text: `Court is in session at the ${this.placeName('hall')}: ${S.villagers[e.suspect].name} stands accused.` });
        break;
      case 'verdict': {
        const sus = personOf(e.suspect), c = this.simCase(e.caseId);
        const mag = c && c.magistrate >= 0 ? personOf(c.magistrate) : sus;
        const who = soc.people[sus].name;
        if (e.verdict === 'guilty') {
          this.run(() => {
            const factId = this.st.caseFact[e.caseId];
            const about = factId !== undefined ? this.fact(factId) : null;
            if (about) about.secret = false;
            const all = this.everyone();
            const pf = addFact(soc, { verb: 'punished', subject: mag, object: sus, aboutId: about ? about.id : null, knowers: all });
            soc.people[sus].status = Math.max(0, soc.people[sus].status - 10);
            const hours = Math.round(e.jailMin / 60);
            log(soc, mag, sus, 'Court', `The court at the ${this.placeName('hall')} found ${who} guilty: ${e.label}. Fined ${e.fine} coin${e.jailMin > 0 ? ` and ${hours} hour${hours === 1 ? '' : 's'} in ${this.cell}` : ''}.`, [], ['justice', 'crime', 'court']);
            for (let k = 0; k < all.length; k++) if (all[k] !== mag && all[k] !== sus) onLearn(soc, all[k], pf, mag);
            // Whoever brought a true charge is thanked for it; the Chief whose steward stole is not.
            if (e.reporter === PLAYER) {
              for (let k = 1; k < soc.people.length; k++) if (k !== sus) adjustTie(soc, k, soc.playerId, { respect: 10, trust: 8 });
              // And it is a deed the town can speak of (and a carrier can take down the road). Everyone
              // here saw the court sit, so nobody learns it twice: the thanks above are the reaction.
              addFact(soc, { verb: 'exposed', subject: soc.playerId, object: sus, aboutId: about ? about.id : null, knowers: all });
            }
            const holder = S.office.holder;
            if (S.villagers[e.suspect].role === 'scribe' && holder >= 0 && holder !== e.suspect) {
              for (let k = 1; k < soc.people.length; k++) if (k !== personOf(holder)) adjustTie(soc, k, personOf(holder), { respect: -22, trust: -12 });
              const their = soc.people[sus].sex === 'm' ? 'his' : soc.people[sus].sex === 'f' ? 'her' : 'their';
              log(soc, personOf(holder), sus, 'Scandal', `The Chief's own ${soc.words?.steward ?? 'steward'} had ${their} hand in the chest. The village looks at ${soc.people[personOf(holder)].name} differently tonight.`, [], ['scandal', 'court']);
            }
          });
          this.out.push({ type: 'notice', tone: 'good', text: `Guilty: ${who} - fined ${e.fine} coin${e.jailMin > 0 ? ', sent to the cell' : ''}.` });
        } else if (e.verdict === 'acquitted') {
          this.run(() => {
            log(soc, mag, sus, 'Court', `The court heard the charge against ${who} (${e.label}) and let them go: not proven.`, [], ['justice', 'court']);
            if (e.reporter === PLAYER) adjustTie(soc, sus, soc.playerId, { affection: -20, trust: -20 });
          });
          this.out.push({ type: 'notice', tone: 'neutral', text: `Not proven: ${who} walks free.` });
        } else if (e.verdict === 'pardoned') {
          log(soc, sus, null, 'Court', `The Chief set the charge against ${who} aside.`, [], ['justice', 'court']);
        }
        break;
      }
      case 'jailed':
        if (e.who === PLAYER) {
          log(soc, soc.playerId, null, 'Jail', `You were locked in ${this.cell} (${e.reason}).`, [], ['justice', 'jail']);
          this.out.push({ type: 'notice', tone: 'bad', text: `You are locked in ${this.cell}.` });
        } else {
          log(soc, personOf(e.who), null, 'Jail', `${S.villagers[e.who].name} was marched to ${this.cell}.`, [], ['justice', 'jail']);
        }
        break;
      case 'released': {
        const pid = personOf(e.who);
        if (e.reason === 'served' || e.reason === 'paid') this.absolve(pid);
        if (e.who === PLAYER) {
          const how = e.reason === 'served' ? 'served your time' : e.reason === 'paid' ? 'paid your fine' : e.reason === 'escape' ? 'broke out of the cell' : 'were let go';
          log(soc, soc.playerId, null, 'Jail', `You ${how}.`, [], ['justice', 'jail']);
          this.out.push({ type: 'notice', tone: e.reason === 'escape' ? 'bad' : 'good', text: `You ${how}.` });
        } else {
          const how = e.reason === 'served' ? 'has served their time and walks free' : e.reason === 'pardon' ? 'was pardoned by the Chief' : e.reason === 'escape' ? 'slipped out through the broken cell bars' : 'was let go';
          log(soc, pid, null, 'Jail', `${S.villagers[e.who].name} ${how}.`, [], ['justice', 'jail']);
        }
        break;
      }
      case 'coinMoved':
        // The player squared it with the watch in coin: the matter is closed.
        if (e.from === PLAYER && e.to === TREASURY && e.reason === 'fine') this.absolve(soc.playerId);
        break;
      case 'electionCalled': {
        const el = S.office.election;
        if (el) this.sim.castBallots(this.ballots(el));
        const names = e.candidates.map((c) => (c === PLAYER ? 'you' : S.villagers[c].name)).join(' against ');
        const why = e.reason === 'scandal' ? 'After the scandal, a' : e.reason === 'ambition' ? `${e.calledBy >= 0 ? S.villagers[e.calledBy].name : 'The Scribe'} has demanded a` : e.reason === 'vacancy' ? 'The seat is empty: a' : 'A';
        log(soc, e.calledBy === PLAYER ? soc.playerId : personOf(Math.max(0, e.calledBy)), null, 'Election', `${why} vote for Village Chief has been called: ${names}.`, [], ['election', 'chief']);
        this.out.push({ type: 'notice', tone: 'neutral', text: `A vote for Village Chief has been called: ${names}.` });
        break;
      }
      case 'electionHeld': {
        const tally = e.tally.map((t) => `${t.who === PLAYER ? 'You' : S.villagers[t.who].name} ${t.votes}`).join(', ');
        const win = e.winner === PLAYER ? 'You' : S.villagers[e.winner].name;
        log(soc, e.winner === PLAYER ? soc.playerId : personOf(e.winner), null, 'Election', `The village voted: ${tally}. ${win} ${e.winner === PLAYER ? 'hold' : 'holds'} the seat.`, [], ['election', 'chief']);
        this.out.push({ type: 'notice', tone: e.winner === PLAYER ? 'good' : 'neutral', text: `The vote is in: ${tally}.` });
        break;
      }
      case 'chiefChanged':
        if (e.holder === PLAYER) {
          soc.people[soc.playerId].status = Math.max(soc.people[soc.playerId].status, 90);
          log(soc, soc.playerId, null, 'Chief', `You are Village Chief now (${e.how}).`, [], ['chief']);
          // A fact as well as a line in the chronicle: the town can talk about it, and so can the next town.
          addFact(soc, { verb: 'rose_to_chief', subject: soc.playerId, detail: this.town, knowers: this.everyone() });
          this.out.push({ type: 'notice', tone: 'good', text: `You are the Village Chief (${e.how}).` });
        } else if (e.holder >= 0) {
          log(soc, personOf(e.holder), null, 'Chief', `${S.villagers[e.holder].name} is Village Chief now (${e.how}).`, [], ['chief']);
          this.out.push({ type: 'notice', tone: 'neutral', text: `${S.villagers[e.holder].name} is Village Chief now.` });
        }
        break;
      case 'commissionDone':
        if (S.office.holder === PLAYER) {
          this.run(() => {
            const all = this.everyone();
            const f = addFact(soc, {
              verb: 'repaired', subject: soc.playerId, detail: e.name, tpl: '{S} [raised] the {D} for the village',
              valence: 45, communal: true, knowers: all,
            });
            log(soc, soc.playerId, null, 'Chief', `The builders finished the ${e.name} the Chief ordered.`, [], ['chief', 'deed']);
            for (let k = 0; k < all.length; k++) onLearn(soc, all[k], f, -1);
          });
          this.out.push({ type: 'notice', tone: 'good', text: `The ${e.name} stands finished.` });
        }
        break;
      default:
        break;
    }
  }

  // ---------------------------------------------------------------- world -> social (the caller names the witnesses)

  private pids(vids: number[] | undefined): PersonId[] | undefined {
    if (!vids) return undefined;
    const out: PersonId[] = [];
    for (let i = 0; i < vids.length; i++) if (vids[i] >= 0 && vids[i] < this.sim.state.villagers.length) out.push(vids[i] + 1);
    return out;
  }

  private once(key: string, everyMin: number): boolean {
    const now = this.sim.state.minute, last = this.st.throttle[key];
    if (last !== undefined && now - last < everyMin) return false;
    this.st.throttle[key] = now;
    return true;
  }

  /** Those who see a thing react to it, and any guard among them acts on the spot. */
  private seen(f: Fact, witnesses: PersonId[], card: string, tags: string[]): void {
    const soc = this.social;
    for (let i = 0; i < witnesses.length; i++) onLearn(soc, witnesses[i], f, -1);
    const names = witnesses.slice(0, 4).map((w) => soc.people[w].name).join(', ');
    const tail = witnesses.length === 0 ? 'Nobody saw.' : `Seen by ${names}${witnesses.length > 4 ? ` and ${witnesses.length - 4} more` : ''}.`;
    log(soc, f.subject, f.object, card, `${factText(soc, f)}. ${tail}`, [], tags);
    for (let i = 0; i < witnesses.length; i++) {
      const w = soc.people[witnesses[i]];
      if (w.isGuard && w.alive && w.id !== f.subject && w.handled.indexOf(f.id) < 0 && isCrime(f)) actOnCrime(soc, w.id, w.id, f);
    }
  }

  /** A deed the sim hears about through its own witness reports as well (see `directHeat`). */
  private seenByRuntime(fn: () => void): void {
    this.mute = !this.directHeat;
    try {
      this.run(fn);
    } finally {
      this.mute = false;
    }
  }

  /** The player wrecked (part of) a building. `severity` 0..100; 60+ counts as blowing it up. */
  placeDamaged(place: string, severity: number, witnesses: number[]): boolean {
    const at = this.place(place);
    if (at === ROAD) return false;
    const grave = severity >= 60;
    // The same wound reported again and again is one deed - unless it just got much worse.
    if (!this.once(`dmg:${at}:${grave ? 'x' : 'd'}`, 240)) return false;
    this.seenByRuntime(() => applyWorldEvent(this.social, { type: 'place_damaged', actorId: 0, place: at, severity, witnesses: this.pids(witnesses) }));
    return true;
  }

  /** The player smashed something that matters (the Magistrate's desk, the notice board, ...). */
  propSmashed(place: string, what: string, witnesses: number[]): boolean {
    const at = this.place(place);
    if (!this.once(`prop:${at}:${what}`, 240)) return false;
    this.run(() => {
      const w = this.pids(witnesses) ?? [];
      const f = addFact(this.social, {
        verb: 'damaged', subject: 0, place: at === ROAD ? null : at, detail: what,
        tpl: at === ROAD ? '{S} [smashed] {D}' : '{S} [smashed] {D} in {P}', knowers: [0, ...w],
      });
      this.seen(f, w, 'World', ['world', 'crime']);
    });
    return true;
  }

  placeRepaired(place: string, witnesses: number[]): boolean {
    const at = this.place(place);
    if (at === ROAD || !this.once(`fix:${at}`, 360)) return false;
    this.run(() => applyWorldEvent(this.social, { type: 'place_repaired', actorId: 0, place: at, witnesses: this.pids(witnesses) }));
    return true;
  }

  /** Honest work the village saw: a full load hauled in, a patrol walked. */
  jobDone(what: string, witnesses: number[]): boolean {
    if (!this.once(`job:${what}`, DAY / 2)) return false;
    this.run(() => {
      const w = this.pids(witnesses) ?? [];
      const f = addFact(this.social, {
        verb: 'repaired', subject: 0, detail: what, tpl: '{S} [pitched in] for the village: {D}', valence: 30, weight: 25, communal: true, knowers: [0, ...w],
      });
      this.seen(f, w, 'World', ['world', 'deed']);
    });
    return true;
  }

  monsterSlain(what: string, witnesses: number[]): void {
    if (!this.once(`slew:${what}`, 120)) return;
    this.run(() => applyWorldEvent(this.social, { type: 'monster_slain', actorId: 0, what, witnesses: this.pids(witnesses) }));
  }

  raidRepelled(witnesses: number[]): void {
    if (!this.once('raid', 240)) return;
    this.run(() => applyWorldEvent(this.social, { type: 'raid_repelled', actorId: 0, witnesses: this.pids(witnesses) }));
  }

  /** The player struck a villager. */
  assault(victim: number, witnesses: number[]): void {
    if (!this.once(`hit:${victim}`, 60)) return;
    this.seenByRuntime(() => applyWorldEvent(this.social, { type: 'assault', actorId: 0, victimId: victim + 1, witnesses: this.pids(witnesses) }));
  }

  /** The player got out of the cell before the sentence was up. */
  jailbreak(witnesses: number[]): void {
    this.seenByRuntime(() => {
      const w = this.pids(witnesses) ?? [];
      const f = addFact(this.social, {
        verb: 'damaged', subject: 0, place: 'barracks', tpl: '{S} [broke out of the cell] at {P}', valence: -55, weight: 75, knowers: [0, ...w],
      });
      this.seen(f, w, 'World', ['world', 'crime', 'jail']);
    });
  }

  /** The duel the player owed (or was owed) has been fought. */
  duelResult(playerWon: boolean, witnesses: number[]): boolean {
    const foe = this.st.pendingDuel;
    if (foe < 0) return false;
    this.st.pendingDuel = -1;
    this.run(() => applyWorldEvent(this.social, {
      type: 'duel_result', winnerId: playerWon ? 0 : foe, loserId: playerWon ? foe : 0, witnesses: this.pids(witnesses),
    }));
    return true;
  }

  /** Villager the player has a duel pending with, or -1. */
  get pendingDuel(): number {
    return this.st.pendingDuel < 0 ? -1 : this.st.pendingDuel - 1;
  }

  // ---------------------------------------------------------------- word from the road

  /** Whoever keeps the inn (every carrier's first stop), or the best stand-in the town has. */
  private newsKeeper(crowd: PersonId[]): PersonId {
    const soc = this.social, me = soc.playerId;
    for (let i = 1; i < soc.people.length; i++) {
      const p = soc.people[i];
      if (p.alive && roleClassOf(p.role, p.isGuard) === 'innkeeper') return i;
    }
    for (let i = 0; i < soc.places.length; i++) {
      const owner = soc.places[i].ownerId;
      if (soc.places[i].id === 'inn' && owner !== null && owner !== me && soc.people[owner].alive) return owner;
    }
    for (let i = 0; i < crowd.length; i++) if (crowd[i] !== me) return crowd[i];
    const holder = this.sim.state.office.holder;
    if (holder >= 0 && soc.people[personOf(holder)].alive) return personOf(holder);
    for (let i = 1; i < soc.people.length; i++) if (soc.people[i].alive) return i;
    return -1;
  }

  /** Everyone awake at the inn or in the market square right now (the player too, if they are standing there). */
  private newsCrowd(): PersonId[] {
    const soc = this.social, S = this.sim.state;
    const out: PersonId[] = [];
    for (let i = 0; i < soc.people.length; i++) {
      const p = soc.people[i];
      if (!p.alive || NEWS_PLACES.indexOf(p.at) < 0) continue;
      if (p.isPlayer ? !soc.playerAway : this.awake(i - 1) && S.villagers[i - 1].planKind !== 'jailed') out.push(i);
    }
    return out;
  }

  /**
   * `town` has wronged this town afresh (an incident of its doing that cost the two regard):
   * every standing grievance against it (`Fact.against`) now cites that incident.
   * Returns how many facts changed.
   */
  noteGrievance(town: string, since: string): number {
    let n = 0;
    const F = this.social.facts;
    for (let i = 0; i < F.length; i++) {
      if (since === '' || F[i].against !== town || F[i].since === since) continue;
      F[i].since = since;
      n++;
    }
    return n;
  }

  /**
   * The realm's Ledger keeps only so many incidents. A grievance against `town` stops citing one
   * that is no longer among `live` (the incidents still remembered). Returns how many were dropped.
   */
  dropGrievance(town: string, live: readonly string[]): number {
    let n = 0;
    const F = this.social.facts;
    for (let i = 0; i < F.length; i++) {
      const since = F[i].since;
      if (F[i].against !== town || since === undefined || live.indexOf(since) >= 0) continue;
      delete F[i].since;
      n++;
    }
    return n;
  }

  /**
   * A carrier has come in with word from another town. It becomes a fact of THIS town (minted
   * here, with this town's ids) that the innkeeper has straight from the carrier, and it is told
   * to whoever is at the inn or in the square through the same `tellFact` everyone's gossip uses:
   * each listener judges it, and a guard who believes word of a crime acts on it. From there it
   * is ordinary gossip. The same story from a second carrier mints nothing: someone who was not
   * yet sure hears it first-hand and tells it again, so the doubters have now heard it twice.
   *
   * `again`: the carrier is known to be repeating a story this town was already told. It can only
   * strengthen the fact the town has; a town that has forgotten the story is not told it afresh.
   */
  hearTidings(t: Tidings, again = false): TidingsResult {
    return this.run(() => {
      const soc = this.social, me = soc.playerId;
      const heard = this.st.heard ?? (this.st.heard = {});
      // A story the town has forgotten is no longer a story it has heard.
      for (const key of Object.keys(heard)) if (key !== t.key && !this.fact(heard[key])) delete heard[key];
      const crowd = this.newsCrowd();
      let f = heard[t.key] !== undefined ? this.fact(heard[t.key]) : null;
      if (f && soc.day - f.day > STORY_DAYS) f = null;
      if (f === null && again) return { factId: -1, fresh: false, told: 0 };
      const fresh = f === null;
      let teller = -1;
      if (f === null) {
        teller = this.newsKeeper(crowd);
        if (teller < 0) return { factId: -1, fresh: false, told: 0 };
        f = addFact(soc, {
          verb: t.verb, subject: t.aboutPlayer ? me : teller, detail: t.detail, tpl: t.tpl, valence: t.valence, weight: t.weight,
          communal: t.aboutPlayer ? false : undefined, afar: !t.local, knowers: t.aboutPlayer ? [teller, me] : [teller],
          cause: t.cause, instigatorName: t.by,
        });
        heard[t.key] = f.id;
        if (t.heatPaid) {
          const paid = this.st.paid ?? (this.st.paid = []);
          for (let i = paid.length - 1; i >= 0; i--) if (!this.fact(paid[i])) paid.splice(i, 1);
          paid.push(f.id);
        }
        // Whoever holds a seat elsewhere is somebody here too.
        if (t.aboutPlayer && t.verb === 'rose_to_chief') soc.people[me].status = Math.max(soc.people[me].status, 75);
        onLearn(soc, teller, f, -1);
        if (!t.silent) log(soc, teller, null, 'News', `${t.carrier} brought word to ${soc.people[teller].name}: ${factText(soc, f)}.`, [], ['news', 'road']);
      } else {
        for (let i = 0; i < crowd.length && teller < 0; i++) if (crowd[i] !== me && !soc.people[crowd[i]].knownFacts.has(f.id)) teller = crowd[i];
        if (teller >= 0) {
          if (learnFact(soc, teller, f.id, -1)) onLearn(soc, teller, f, -1);
        } else {
          for (let i = 0; i < crowd.length && teller < 0; i++) if (crowd[i] !== me && believes(soc, crowd[i], f.id)) teller = crowd[i];
          if (teller < 0) teller = this.newsKeeper(crowd);
          if (teller < 0 || !believes(soc, teller, f.id)) return { factId: f.id, fresh: false, told: 0 };
        }
        if (!t.silent) log(soc, teller, null, 'News', `${t.carrier} brought the same word again: ${factText(soc, f)}.`, [], ['news', 'road']);
      }
      let told = 0;
      const act = (guard: PersonId, reporter: PersonId): void => {
        const g = soc.people[guard];
        if (g.isGuard && isCrime(f as Fact) && g.handled.indexOf((f as Fact).id) < 0 && (f as Fact).subject !== guard) actOnCrime(soc, guard, reporter, f as Fact);
      };
      act(teller, teller);
      for (let i = 0; i < crowd.length; i++) {
        const c = crowd[i];
        if (c === teller || believes(soc, c, f.id)) continue;
        if (tellFact(soc, teller, c, f, null, []).status !== 'believed') continue;
        told++;
        if (c !== me) act(c, teller);
      }
      return { factId: f.id, fresh, told };
    });
  }

  /** A line for this town's chronicle about the wider realm (a caravan in, a famine down the road). */
  noteRealm(text: string, tags: string[]): void {
    const soc = this.social, holder = this.sim.state.office.holder;
    let by = holder >= 0 && soc.people[personOf(holder)].alive ? personOf(holder) : -1;
    for (let i = 1; i < soc.people.length && by < 0; i++) if (soc.people[i].alive) by = i;
    log(soc, by < 0 ? soc.playerId : by, null, 'Realm', text, [], tags);
  }

  /** The local fact a story from the road was minted as, or null if this town has not heard it. */
  heardFact(key: string): Fact | null {
    const id = this.st.heard ? this.st.heard[key] : undefined;
    return id === undefined ? null : this.fact(id);
  }

  // ---------------------------------------------------------------- conversation (the player speaks)

  suggestions(vid: number): Suggestions {
    return this.run(() => suggestBlocks(this.social, this.social.playerId, vid + 1));
  }

  /** Say one block to a villager. `witnesses` = everyone else within real earshot (ignored when private). */
  say(vid: number, block: Block, opts: { private?: boolean; witnesses?: number[] } = {}): Reply {
    const target = this.sim.state.villagers[vid];
    if (target && target.at) this.st.playerPlace = this.place(target.at);
    return this.run(() => {
      const soc = this.social;
      soc.people[soc.playerId].group = soc.people[vid + 1].group;
      // Face to face: a villager the sim has between places (crossing the hall, stopped in the
      // square) is, for what they say, standing where the player stands. "Where is X?" then never
      // sends the player to the room the two of them are in.
      const here = this.st.playerPlace;
      if (isWay(soc, standingAt(soc, vid + 1)) && !isWay(soc, here)) soc.afield[vid + 1] = here;
      return speak(soc, soc.playerId, vid + 1, block, { private: !!opts.private, witnesses: opts.private ? [] : this.pids(opts.witnesses) ?? [] });
    });
  }

  followUps(vid: number, part: Part): Suggestion[] {
    return followUps(this.social, this.social.playerId, vid + 1, part);
  }

  /** One-word attitude of a villager toward the player. */
  stance(vid: number): Stance {
    return stanceOf(this.social, vid + 1, this.social.playerId);
  }

  // ---------------------------------------------------------------- the seat: opinions become ballots

  private weigh(voter: PersonId, cand: Party): number {
    const soc = this.social, S = this.sim.state;
    const c = personOf(cand);
    if (voter === c) return 1000;
    const t = peekTie(soc, voter, c);
    let s = t.trust + t.respect + div(t.affection, 2);
    if (openCrimeOf(soc, voter, c)) s -= 60;
    if (cand === PLAYER) s += S.player.standing * 2 - div(S.crime.heat, 2);
    else s += div(soc.people[c].status, 4);
    return s;
  }

  /** One candidate per villager, from what each of them actually thinks. */
  ballots(e: Election): Party[] {
    const S = this.sim.state;
    const out: Party[] = [];
    for (let i = 0; i < S.villagers.length; i++) {
      let best = e.candidates[0], bestScore = -(1 << 30);
      // The sitting Chief is weighed first: on a dead heat the village keeps what it has.
      const order = e.candidates.slice().sort((a, b) => (a === S.office.holder ? -1 : b === S.office.holder ? 1 : 0));
      for (let k = 0; k < order.length; k++) {
        const s = this.weigh(i + 1, order[k]);
        if (s > bestScore) {
          bestScore = s;
          best = order[k];
        }
      }
      out.push(best);
    }
    return out;
  }

  /** If the vote were held now, you against the sitting Chief: who backs you? */
  support(): { backers: number; voters: number; rows: SupportRow[] } {
    const S = this.sim.state, holder = S.office.holder;
    this.mirror();
    const rows: SupportRow[] = [];
    let backers = 0;
    for (let i = 0; i < S.villagers.length; i++) {
      const you = this.weigh(i + 1, PLAYER);
      const chief = holder >= 0 ? this.weigh(i + 1, holder) : -999;
      const backsYou = holder === PLAYER || you > chief;
      if (backsYou) backers++;
      rows.push({ vid: i, name: S.villagers[i].name, you, chief, backsYou });
    }
    return { backers, voters: S.villagers.length, rows };
  }

  /**
   * Ask the sitting Elder to step down in your favour. He does it only for someone he trusts and
   * respects, whom a fair part of the village already backs, and who is not wanted by the watch.
   */
  askStepDown(): { ok: boolean; text: string } {
    const S = this.sim.state, soc = this.social, holder = S.office.holder;
    if (holder === PLAYER) return { ok: false, text: 'The seat is already yours.' };
    if (holder < 0) return { ok: false, text: 'The seat is empty: the village must vote.' };
    const elder = soc.people[personOf(holder)];
    if (S.crime.heat >= this.sim.config.crimeWarned || S.justice.player.status === 'jailed') {
      return { ok: false, text: `${elder.short}: "Settle your account with the watch first."` };
    }
    const t = peekTie(soc, elder.id, soc.playerId);
    const backers = this.support().backers;
    const need = 45, crowd = 6;
    if (openCrimeOf(soc, elder.id, soc.playerId)) return { ok: false, text: `${elder.short}: "After what you did? Make it good first."` };
    if (t.trust < need || t.respect < need || backers < crowd) {
      return {
        ok: false,
        text: `${elder.short}: "Not yet." (trust ${t.trust}/${need}, respect ${t.respect}/${need}, villagers who would back you ${backers}/${crowd})`,
      };
    }
    this.sim.abdicate(PLAYER, `${elder.name} stepped down in your favour`);
    return { ok: true, text: `${elder.short}: "The seat needs younger legs. It is yours - look after them."` };
  }
}
