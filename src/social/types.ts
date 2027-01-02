/**
 * Social engine data model. Pure data: no rendering, no browser objects, no wall-clock, no
 * unseeded randomness. Everything here is game-agnostic; the 3D village only ever talks to it
 * through WorldEvent (in) and SocialEffect (out).
 */

export type PersonId = number;
export type FactId = number;
export type PlaceId = string;

// ---------------------------------------------------------------- personality

export type SliderId = 'greed' | 'honor' | 'boldness' | 'warmth' | 'cunning';
/** Each slider is an integer in -100..+100. */
export type Sliders = Record<SliderId, number>;

export type VoiceId = 'blunt' | 'courtly' | 'hothead' | 'sly' | 'pious' | 'shy';

export type WantId =
  | 'wealth' | 'safety' | 'glory' | 'love' | 'status' | 'justice'
  | 'knowledge' | 'family' | 'peace' | 'revenge' | 'craft' | 'freedom';

export type TraitId =
  | 'greedy' | 'generous' | 'honorable' | 'crooked' | 'brave' | 'timid'
  | 'kind' | 'cold' | 'shrewd' | 'guileless'
  | 'gossip' | 'proud' | 'jealous' | 'devout' | 'hot_tempered' | 'romantic';

export type Sex = 'm' | 'f' | 'x';

// ---------------------------------------------------------------- relationships

export type TieAxis = 'trust' | 'affection' | 'respect' | 'fear' | 'romance' | 'awkwardness';

/** One directed tie. trust/affection/respect: -100..100. fear/romance/awkwardness: 0..100. */
export interface Tie {
  to: PersonId;
  trust: number;
  affection: number;
  respect: number;
  fear: number;
  romance: number;
  awkwardness: number;
  lastDay: number;
}

export type TieDelta = Partial<Record<TieAxis, number>>;

export type KinKind = 'spouse' | 'sibling' | 'parent' | 'child' | 'rival' | 'friend' | 'lover';

export interface KinLink {
  to: PersonId;
  kind: KinKind;
  since: number;
}

export interface MemoryEntry {
  day: number;
  aboutId: PersonId;
  /** Short machine tag: 'weirded_out', 'mocked', 'lied_to', 'thanked', 'blackmailed', 'deed', ... */
  tag: string;
  text: string;
  /** -100..100: how the owner feels about it. */
  feeling: number;
  factId: FactId | null;
}

export interface RecentAction {
  card: string;
  targetId: PersonId;
  day: number;
}

export interface Person {
  id: PersonId;
  name: string;
  /** What friends call them. */
  short: string;
  role: string;
  sex: Sex;
  /** 'x' = anyone. */
  attractedTo: Sex;
  isPlayer: boolean;
  isGuard: boolean;
  alive: boolean;
  /** 0..100 standing in the village. Notables (>= 70) cause scandals. */
  status: number;
  sliders: Sliders;
  voice: VoiceId;
  wants: WantId[];
  traits: TraitId[];
  home: PlaceId;
  work: PlaceId;
  at: PlaceId;
  /** Who they are standing or sitting with right now (same place + same group = can overhear). */
  group: number;
  mood: number;
  coin: number;
  ties: Tie[];
  kin: KinLink[];
  memories: MemoryEntry[];
  /** STRICT EPISTEMIC RULE: a person can only talk about, act on or cite facts in this set. */
  knownFacts: Set<FactId>;
  /** Facts they have heard but decided are false. */
  disbelieved: Set<FactId>;
  /** Facts they were told but did not buy: heard, neither believed nor known false. */
  unsure: Set<FactId>;
  /** factId -> who told them (-1 = saw or lived it first-hand). */
  heardFrom: Record<number, number>;
  /** Facts already acted on (thanked for, reported, exposed). */
  handled: FactId[];
  /** People who owe this person a favour. */
  owedBy: PersonId[];
  flatteredDay: number;
  flatteredCount: number;
  recent: RecentAction[];
  /**
   * What this person has already got off their chest, and to whom: concern key -> the day they
   * last led with it. Stops "How are you?" opening with the same grievance every time.
   */
  aired: Record<string, number>;
}

export interface Place {
  id: PlaceId;
  name: string;
  kind: 'work' | 'home' | 'public';
  ownerId: PersonId | null;
  blurb: string;
  /** Under the sky (a square, a street, a field): "right there, out in the open", not "under this roof". */
  open: boolean;
  /** Not somewhere to be but the way between (the roads): two people "at" it are not together. */
  way?: boolean;
}

/**
 * The last time anyone saw a person walk out of a place (whereabouts.ts). `said` is where they
 * SAID they were going (null = nothing); only the `witnesses` may speak of it.
 */
export interface Sighting {
  left: PlaceId;
  day: number;
  /** `talkCount` when it happened: the order of things within a day. */
  tick: number;
  said: PlaceId | null;
  witnesses: PersonId[];
}

// ---------------------------------------------------------------- facts

/** What one villager makes of another, all things considered (see stance.ts). */
export type StanceKind =
  | 'crook_rival' | 'known_crook' | 'crook_kin'
  | 'sworn_rival' | 'bitter' | 'wary_acquaintance'
  | 'secret_lover' | 'sweetheart' | 'beloved_spouse' | 'strained_spouse' | 'hidden_crush'
  | 'trusted_friend' | 'strained_friend' | 'blood_kin_warm' | 'blood_kin_strained'
  | 'admired_hero' | 'warm_acquaintance' | 'acquaintance' | 'stranger'
  | 'late_beloved' | 'late_neighbor' | 'late_ill';
export type StanceTone = 'cold' | 'wary' | 'neutral' | 'warm' | 'mixed' | 'grief';
/** How it comes out, given who can hear: plainly, in a hush, with the reason withheld, ... */
export type StanceDelivery = 'open' | 'hushed' | 'veiled' | 'denied' | 'defiant' | 'teasing';

export type FactKind =
  | 'witnessed_crime' | 'witnessed_scandal' | 'deed' | 'secret'
  | 'relationship' | 'rumor' | 'memory' | 'need';

export type FactVerb =
  | 'blew_up' | 'damaged' | 'assaulted' | 'stole_from'
  | 'repaired' | 'slew' | 'defended' | 'gifted' | 'bested' | 'weirded' | 'punished'
  | 'memory' | 'skims' | 'loves' | 'affair_with'
  | 'lovers' | 'wed' | 'feud' | 'friends' | 'confided'
  | 'saw_ghost' | 'kissed' | 'humiliated' | 'lied_to' | 'needs_repair'
  /** Deeds worth carrying to the next town, and word that came back down the road. */
  | 'exposed' | 'rose_to_chief' | 'tidings';

export interface Fact {
  id: FactId;
  kind: FactKind;
  verb: FactVerb;
  subject: PersonId;
  object: PersonId | null;
  place: PlaceId | null;
  detail: string | null;
  /** Sentence template: {S} {O} {P} {D} tokens, [brackets] mark the clickable fact phrase. */
  tpl: string;
  secret: boolean;
  /** Everyone who has heard this fact (believers and doubters alike). */
  knowerIds: Set<PersonId>;
  day: number;
  /** Ground truth. A false fact is a lie someone invented. */
  truth: boolean;
  /** Who invented it (lies and claims only). */
  sourceId: PersonId | null;
  /** The supporting fact a claim was bundled with ("...and he spoke of X"). */
  supportId: FactId | null;
  /** For 'confided' / 'punished': the fact it is about. */
  aboutId: FactId | null;
  /** -100..100: how good (or bad) the deed is. */
  valence: number;
  /** 0..100: how juicy it is as gossip. */
  weight: number;
  /** Benefits or harms the whole village rather than one person. */
  communal: boolean;
  resolved: boolean;
  /**
   * It happened in another town and came here by carrier: nobody in this town saw it, whoever
   * holds it "first-hand" has it from the carrier's mouth. Absent on everything local.
   */
  afar?: boolean;
  /**
   * WHY it happened, when that is on record: a clause that reads after "because" (the incident,
   * decree or grievance behind it). Whoever knows the fact was told the reason with it. Absent
   * when nothing is on record. See `causeOf`.
   */
  cause?: string;
  /** Why it happened, as another fact of this town (the wrong behind a feud, the damage behind a need). */
  causeId?: FactId;
  /**
   * A standing grievance against another town (its name, as the cast spec supplies it). The bridge
   * keeps `since` at the newest thing that town has done to earn it.
   */
  against?: string;
  /**
   * What has kept an `against` grievance alive of late: a clause that reads after "since then,".
   * On a `punished` fact: what moved whoever brought the charge (the charge itself is `aboutId`).
   */
  since?: string;
  /**
   * Who set it in motion, when that is on record: whoever threw the insult, called for the duel,
   * swore the feud, first told the story, passed the secret on or brought the charge. Not always
   * the subject (the winner of a duel is not always the one who asked for it). See `instigatorOf`.
   */
  instigator?: PersonId;
  /**
   * The same, for word from another town: nobody there is a person of this town, so the carrier's
   * words stand in ("Old Ma of Redstone Gorge").
   */
  instigatorName?: string;
}

/**
 * Why a villager did a thing, as far as they would own to it: `cause` is what drove them (a clause
 * that reads after "because"), and `causeId` is the wrong they hold against the other, when there
 * is one on record as a fact of this town. A fact minted from a motive takes `causeId` where
 * there is one and the clause otherwise (see `sparkOf`).
 */
export interface Motive {
  cause: string;
  causeId?: FactId;
}

export interface ClaimSpec {
  verb: FactVerb;
  subject: PersonId;
  object?: PersonId | null;
  place?: PlaceId | null;
  detail?: string | null;
}

export interface Reason {
  label: string;
  delta: number;
  /** A stable name for what the label says ('dislikes', 'hot_temper', 'duty', ...): see reasons.ts. Labels may be reworded; keys may not. */
  key?: string;
}

export interface Verdict {
  believed: boolean;
  /** The listener knows for certain it is a lie. */
  caught: boolean;
  /** Who the listener blames for the lie (the inventor, not an innocent re-teller). */
  liarId: PersonId | null;
  /** Fact the listener can throw back to prove it ("I told you that myself!"). */
  debunkFactId: FactId | null;
  score: number;
  threshold: number;
  reasons: Reason[];
}

// ---------------------------------------------------------------- dialogue blocks

export type AskAspect = 'general' | 'where' | 'like' | 'to_you';

export type Topic =
  | { t: 'self' }
  | { t: 'person'; id: PersonId; aspect?: AskAspect }
  | { t: 'place'; id: PlaceId }
  | { t: 'fact'; id: FactId }
  /** "Why?": the reason behind a fact the listener has just spoken of. */
  | { t: 'why'; id: FactId }
  | { t: 'need' }
  | { t: 'rumor' };

export type FlatterTarget = 'skill' | 'looks' | 'wit' | 'honor' | 'craft';
export type FlatterTone = 'subtle' | 'poetic' | 'bold';
export type EscalateMove = 'touch' | 'hug' | 'kiss' | 'confess';
export type MockTarget = 'weakness' | 'defeat' | 'greed' | 'cowardice' | 'lineage';
export type RequestWhat = 'favor' | 'coin' | 'duel' | 'marriage';
export type OfferWhat = 'gift' | 'coins' | 'thanks' | 'apology';

export type Block =
  | { verb: 'ask_about'; topic: Topic }
  | { verb: 'tell_about'; factId?: FactId; claim?: ClaimSpec; supportFactId?: FactId }
  | { verb: 'flatter'; target: FlatterTarget; tone: FlatterTone }
  | { verb: 'escalate'; move: EscalateMove }
  | { verb: 'mock'; target: MockTarget; publicly: boolean }
  | { verb: 'request'; what: RequestWhat; leverageFactId?: FactId }
  | { verb: 'report'; factId: FactId }
  | { verb: 'offer'; what: OfferWhat; amount?: number; factId?: FactId };

export type Part =
  | { t: 'text'; text: string }
  | { t: 'person'; id: PersonId; text: string }
  | { t: 'place'; id: PlaceId; text: string }
  | { t: 'fact'; id: FactId; text: string };

export interface Badge {
  label: string;
  /** Changes to the LISTENER's tie toward the speaker unless `aboutId` names someone else. */
  deltas: { axis: TieAxis; d: number }[];
  tone: 'good' | 'bad' | 'neutral';
  aboutId?: PersonId;
}

export interface SpeakCtx {
  /** Pulled aside: nobody overhears. */
  private?: boolean;
  /** Explicit onlookers (the 3D game passes whoever is within earshot). */
  witnesses?: PersonId[];
  /** Label written into the chronicle (autonomous action card name). */
  card?: string;
  /** Skip the chronicle. */
  silent?: boolean;
  /** What moved the speaker to it (an NPC playing a card): recorded on whatever fact the talk mints. */
  motive?: Motive;
}

export interface Suggestion {
  label: string;
  block: Block;
  hint?: string;
}

export interface Reply {
  fromId: PersonId;
  toId: PersonId;
  block: Block;
  /** Machine-readable result: 'believed', 'weirded_out', 'romance_started', 'duel', ... */
  outcome: string;
  /** What the speaker said. */
  said: Part[];
  /** What the listener answered. Person / place / fact parts are clickable links. */
  parts: Part[];
  badges: Badge[];
  /** Transparent arithmetic behind the outcome. */
  reasons: Reason[];
  followUps: Suggestion[];
  witnesses: PersonId[];
  newFactIds: FactId[];
  /** One-line chronicle summary. */
  summary: string;
  /**
   * For small talk: what the listener chose to lead with ('hush', 'blame', 'crisis_bad', 'need',
   * 'rival', ... or 'quiet' when nothing is pressing). Absent for other blocks.
   */
  lead?: string;
  /** When asked about a person: the one stance the whole reply was voiced from, and how it came out. */
  stance?: { kind: StanceKind; tone: StanceTone; delivery: StanceDelivery };
}

export interface ComposerOption<T> {
  label: string;
  value: T;
}

/** A curated chip: `why` is the short human reason it made the cut ("within earshot"). */
export interface RelevantOption<T> extends ComposerOption<T> {
  why: string;
}
export interface Composer {
  /** The 3-5 people worth asking THIS villager about right now. Show these by default. */
  relevantPeople: RelevantOption<PersonId>[];
  /** The 1-3 places worth asking them about right now. */
  relevantPlaces: RelevantOption<PlaceId>[];
  /** Everyone / everywhere, for the "All villagers / places..." search. */
  askPeople: ComposerOption<PersonId>[];
  askPlaces: ComposerOption<PlaceId>[];
  askFacts: ComposerOption<FactId>[];
  tellFacts: ComposerOption<FactId>[];
  claims: ComposerOption<ClaimSpec>[];
  supports: ComposerOption<FactId>[];
  reportFacts: ComposerOption<FactId>[];
  leverage: ComposerOption<FactId>[];
  flatterTargets: FlatterTarget[];
  flatterTones: FlatterTone[];
  moves: EscalateMove[];
  mockTargets: MockTarget[];
  requests: RequestWhat[];
  offers: OfferWhat[];
}

export interface Suggestions {
  /** The 3-4 likeliest ready-made prompts: one click each. */
  quick: Suggestion[];
  /** Everything else: [Verb] + [Target / Fact / Tone]. */
  composer: Composer;
}

// ---------------------------------------------------------------- adapter boundary

/** World -> social. Witnesses default to whoever shares the place (or its owner / workers). */
export type WorldEvent =
  | { type: 'place_damaged'; actorId: PersonId; place: PlaceId; severity?: number; witnesses?: PersonId[] }
  | { type: 'place_repaired'; actorId: PersonId; place: PlaceId; witnesses?: PersonId[] }
  | { type: 'monster_slain'; actorId: PersonId; what: string; witnesses?: PersonId[] }
  | { type: 'raid_repelled'; actorId: PersonId; what?: string; witnesses?: PersonId[] }
  | { type: 'assault'; actorId: PersonId; victimId: PersonId; witnesses?: PersonId[] }
  | { type: 'theft'; actorId: PersonId; victimId: PersonId; witnesses?: PersonId[] }
  | { type: 'weird'; actorId: PersonId; witnesses?: PersonId[] }
  | { type: 'duel_result'; winnerId: PersonId; loserId: PersonId; witnesses?: PersonId[] }
  | { type: 'death'; personId: PersonId }
  /** `from` (default: where they are) and `said` (what they announced on leaving; default: nothing) feed whereabouts.ts. */
  | { type: 'moved'; personId: PersonId; place: PlaceId; from?: PlaceId; said?: PlaceId | null };

/** Social -> world. Drain with drainEffects() once per frame or tick. */
export type SocialEffect =
  | { type: 'crime_reported'; factId: FactId; suspectId: PersonId; reporterId: PersonId; guardId: PersonId; severity: number }
  | { type: 'heat'; suspectId: PersonId; amount: number; total: number }
  | { type: 'duel_challenge'; challengerId: PersonId; targetId: PersonId }
  | { type: 'coins'; fromId: PersonId; toId: PersonId; amount: number }
  | { type: 'bark'; speakerId: PersonId; toId: PersonId; text: string }
  | { type: 'relationship'; change: 'friends' | 'rivals' | 'lovers' | 'wed' | 'peace' | 'parted'; a: PersonId; b: PersonId }
  | { type: 'scandal'; factId: FactId; a: PersonId; b: PersonId }
  | { type: 'stance'; personId: PersonId; towardId: PersonId; stance: Stance };

export type Stance = 'hostile' | 'wary' | 'neutral' | 'friendly' | 'devoted';

export type Phase = 'day' | 'evening';

export interface ChronicleEntry {
  n: number;
  day: number;
  phase: Phase;
  place: PlaceId;
  actorId: PersonId;
  targetId: PersonId | null;
  /** Action card or verb that produced it. */
  card: string;
  text: string;
  /** e.g. "Believed! (+22 Trust)". */
  badges: string[];
  tags: string[];
}

export interface SocialStats {
  conversations: number;
  gossip: number;
  reports: number;
  liesCaught: number;
  friendships: number;
  rivalries: number;
  romances: number;
  weddings: number;
  duels: number;
  scandals: number;
  peaceMade: number;
}

export interface SocialState {
  seed: number;
  rng: number;
  day: number;
  phase: Phase;
  playerId: PersonId;
  /** Index === id. */
  people: Person[];
  places: Place[];
  facts: Fact[];
  nextFactId: number;
  chronicle: ChronicleEntry[];
  chronicleCount: number;
  effects: SocialEffect[];
  /** suspectId -> guard attention. */
  heat: Record<number, number>;
  talkCount: number;
  stats: SocialStats;
  /** Person id -> their latest departure that anyone saw (whereabouts.ts). */
  sightings: Record<number, Sighting>;
  /**
   * Person id -> where they are to be found, when that is not what `at` says: out among the plots,
   * the trees or the veins (the host has those on the roads), or moved since `at` was last brought
   * up to date. A host that knows fills it; only whereabouts.ts reads it (`standingAt`).
   */
  afield: Record<number, PlaceId>;
  /**
   * Set by a host world that has institutions of its own (absent in the stand-alone engine):
   *  - `courts`: a charge against a villager goes to a real court. The guard who hears it files it
   *    (the `crime_reported` effect) and leaves the fining and the shaming to the verdict.
   *  - `hush`: how strongly villagers sit on a *secret* crime that is not theirs to avenge
   *    ("only a whisper, and no proof") instead of taking it to the watch on their own.
   */
  world?: { courts: boolean; hush: number };
  /** This town's own wording, where it differs from the stock lines (absent = speak them as written). */
  words?: TownWords;
  /**
   * The player is in another town: still a person of this society (what people think of them
   * keeps), but nobody here can go looking for them. Absent = they are here.
   */
  playerAway?: boolean;
}

/**
 * The lines in voices.ts and stanceLines.ts are written once, in stock wording ("the Elder",
 * "the valley"). A town that is not a valley village under an Elder says them its own way.
 */
export interface TownWords {
  /** Where charges are heard, as a guard would write it: "the pavilion". */
  court?: string;
  /** Where the watch locks people up: "the Watchtower cell". */
  cell?: string;
  /** What the town calls the Chief's keeper of the books: "steward". */
  steward?: string;
  /** Stock phrase -> this town's phrase, applied in order to every spoken line. */
  say?: [string, string][];
}

export const TIE_AXES: readonly TieAxis[] = ['trust', 'affection', 'respect', 'fear', 'romance', 'awkwardness'];
export const SLIDER_IDS: readonly SliderId[] = ['greed', 'honor', 'boldness', 'warmth', 'cunning'];
export const MAX_TIES = 24;
export const MAX_MEMORIES = 24;
/** Aired-concern keys kept per person. */
export const MAX_AIRED = 24;
export const MAX_FACTS = 420;
/** Sworn rivals one villager can keep up: petty quarrels stop at the first number, betrayals at the second. */
export const MAX_RIVALS_PETTY = 2;
export const MAX_RIVALS = 3;
export const MAX_CHRONICLE = 6000;
export const BELIEF_THRESHOLD = 50;
