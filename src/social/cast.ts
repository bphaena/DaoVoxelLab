/**
 * The cast: how a town's society is built from a spec (`createSociety`; the towns themselves live
 * in `casts/`), the "Dead Husband's Ghost" demo preset, and a seeded generator for arbitrary
 * villagers.
 *
 * Personalities can never contradict themselves: every want, trait and voice carries a slider
 * rule, authored and generated people are both checked against the same table, and
 * findContradictions() is asserted empty in the tests.
 */

import { EMERALD_HOLLOW_CAST, EMERALD_HOLLOW_SOCIETY, emeraldHollowPlaces } from './casts/emeraldHollow';
import { addFact, type FactSpec } from './facts';
import { settleTrust } from './react';
import { rngInt, rngPick, rngRange, rngShuffle } from './rng';
import { addKin, adjustTie, remember } from './ties';
import {
  type FactKind, type FactVerb, type KinKind, type Person, type PersonId, type Place, type PlaceId, type Sex, type Sliders,
  type SocialState, type TieDelta, type TownWords, type TraitId, type VoiceId, type WantId,
} from './types';

// ---------------------------------------------------------------- consistency rules

type Rule = (s: Sliders) => boolean;

export const WANT_RULES: Record<WantId, Rule> = {
  wealth: (s) => s.greed >= 10,
  safety: (s) => s.boldness <= 20,
  glory: (s) => s.boldness >= 10,
  love: (s) => s.warmth >= -10,
  status: (s) => s.cunning >= -20,
  justice: (s) => s.honor >= 20,
  knowledge: (s) => s.cunning >= 0,
  family: (s) => s.warmth >= 0,
  peace: (s) => s.boldness <= 30 && s.warmth >= -20,
  revenge: (s) => s.warmth <= 20 && s.honor <= 60,
  craft: (s) => s.greed <= 70,
  freedom: (s) => s.boldness >= 0,
};

export const TRAIT_RULES: Record<TraitId, Rule> = {
  greedy: (s) => s.greed >= 50,
  generous: (s) => s.greed <= -40,
  honorable: (s) => s.honor >= 50,
  crooked: (s) => s.honor <= -40,
  brave: (s) => s.boldness >= 50,
  timid: (s) => s.boldness <= -40,
  kind: (s) => s.warmth >= 50,
  cold: (s) => s.warmth <= -40,
  shrewd: (s) => s.cunning >= 50,
  guileless: (s) => s.cunning <= -40,
  gossip: (s) => s.honor <= 60 && s.warmth >= -20,
  proud: (s) => s.boldness >= 0,
  jealous: (s) => s.warmth <= 40,
  devout: (s) => s.honor >= 0,
  hot_tempered: (s) => s.boldness >= 20 && s.warmth <= 50,
  romantic: (s) => s.warmth >= 10,
};

export const VOICE_RULES: Record<VoiceId, Rule> = {
  blunt: (s) => s.cunning <= 50,
  courtly: (s) => s.honor >= -40 && s.cunning >= -40,
  hothead: (s) => s.boldness >= 10,
  sly: (s) => s.cunning >= 10,
  pious: (s) => s.honor >= 10,
  shy: (s) => s.boldness <= 10,
};

/** Pairs that can never sit in the same head. */
export const EXCLUSIVE: readonly [string, string][] = [
  ['safety', 'glory'], ['peace', 'revenge'], ['safety', 'freedom'],
  ['greedy', 'generous'], ['honorable', 'crooked'], ['brave', 'timid'], ['kind', 'cold'], ['shrewd', 'guileless'],
  ['devout', 'crooked'], ['timid', 'hot_tempered'], ['cold', 'romantic'],
];

const PRIMARY_TRAITS: readonly TraitId[] = ['greedy', 'generous', 'honorable', 'crooked', 'brave', 'timid', 'kind', 'cold', 'shrewd', 'guileless'];
const FLAVOR_TRAITS: readonly TraitId[] = ['gossip', 'proud', 'jealous', 'devout', 'hot_tempered', 'romantic'];
const ALL_WANTS = Object.keys(WANT_RULES) as WantId[];
const ALL_VOICES = Object.keys(VOICE_RULES) as VoiceId[];

/** Every way this person's wants / traits / voice disagree with their sliders. Empty = sane. */
export function findContradictions(p: Pick<Person, 'sliders' | 'wants' | 'traits' | 'voice' | 'name'>): string[] {
  const out: string[] = [];
  const s = p.sliders;
  const ids = ['greed', 'honor', 'boldness', 'warmth', 'cunning'] as const;
  for (const id of ids) {
    if (!Number.isInteger(s[id]) || s[id] < -100 || s[id] > 100) out.push(`${p.name}: slider ${id}=${s[id]} out of range`);
  }
  for (const w of p.wants) if (!WANT_RULES[w](s)) out.push(`${p.name}: wants ${w} but sliders disagree`);
  for (const t of p.traits) if (!TRAIT_RULES[t](s)) out.push(`${p.name}: trait ${t} but sliders disagree`);
  if (!VOICE_RULES[p.voice](s)) out.push(`${p.name}: voice ${p.voice} but sliders disagree`);
  const have: string[] = [...p.wants, ...p.traits];
  for (const [a, b] of EXCLUSIVE) if (have.indexOf(a) >= 0 && have.indexOf(b) >= 0) out.push(`${p.name}: ${a} with ${b}`);
  if (p.wants.length === 0) out.push(`${p.name}: wants nothing`);
  return out;
}

// ---------------------------------------------------------------- building blocks

export interface PersonSpec {
  name: string;
  short?: string;
  role: string;
  sex: Sex;
  attractedTo?: Sex;
  status?: number;
  /** greed, honor, boldness, warmth, cunning */
  sliders: [number, number, number, number, number];
  voice: VoiceId;
  wants: WantId[];
  traits: TraitId[];
  home: PlaceId;
  work: PlaceId;
  coin?: number;
  isGuard?: boolean;
  isPlayer?: boolean;
}

export function addPerson(state: SocialState, spec: PersonSpec): Person {
  const [greed, honor, boldness, warmth, cunning] = spec.sliders;
  const p: Person = {
    id: state.people.length,
    name: spec.name,
    short: spec.short ?? spec.name.split(' ').slice(-2).join(' '),
    role: spec.role,
    sex: spec.sex,
    attractedTo: spec.attractedTo ?? (spec.sex === 'm' ? 'f' : spec.sex === 'f' ? 'm' : 'x'),
    isPlayer: spec.isPlayer ?? false,
    isGuard: spec.isGuard ?? false,
    alive: true,
    status: spec.status ?? 30,
    sliders: { greed, honor, boldness, warmth, cunning },
    voice: spec.voice,
    wants: spec.wants.slice(),
    traits: spec.traits.slice(),
    home: spec.home,
    work: spec.work,
    at: spec.work,
    group: 0,
    mood: 0,
    coin: spec.coin ?? 30,
    ties: [],
    kin: [],
    memories: [],
    knownFacts: new Set<number>(),
    disbelieved: new Set<number>(),
    unsure: new Set<number>(),
    aired: {},
    heardFrom: {},
    handled: [],
    owedBy: [],
    flatteredDay: -1,
    flatteredCount: 0,
    recent: [],
  };
  state.people.push(p);
  return p;
}

export function createState(seed: number, places: Place[]): SocialState {
  const state: SocialState = {
    seed: seed | 0,
    rng: (seed | 0) ^ 0x5eed50c1,
    day: 1,
    phase: 'day',
    playerId: 0,
    people: [],
    places,
    facts: [],
    nextFactId: 1,
    chronicle: [],
    chronicleCount: 0,
    effects: [],
    heat: {},
    talkCount: 0,
    stats: {
      conversations: 0, gossip: 0, reports: 0, liesCaught: 0, friendships: 0, rivalries: 0,
      romances: 0, weddings: 0, duels: 0, scandals: 0, peaceMade: 0,
    },
    sightings: {},
    afield: {},
  };
  addPerson(state, {
    name: 'You', short: 'you', role: 'Wandering Cultivator', sex: 'x', attractedTo: 'x', status: 40,
    sliders: [0, 0, 0, 0, 0], voice: 'blunt', wants: ['freedom'], traits: [], home: places[0].id, work: places[0].id,
    coin: 80, isPlayer: true,
  });
  return state;
}

/** Two-way tie set-up used by authored casts. */
function bond(state: SocialState, a: PersonId, b: PersonId, ab: TieDelta, ba: TieDelta = ab): void {
  adjustTie(state, a, b, ab);
  adjustTie(state, b, a, ba);
}

const KIN_TIES: Record<KinKind, TieDelta> = {
  spouse: { affection: 60, trust: 60, romance: 50, respect: 30 },
  sibling: { affection: 50, trust: 50, respect: 20 },
  parent: { affection: 55, trust: 55, respect: 45 },
  child: { affection: 65, trust: 45, respect: 15 },
  friend: { affection: 55, trust: 45, respect: 25 },
  rival: { affection: -45, trust: -35, respect: -10 },
  lover: { affection: 50, trust: 40, romance: 65 },
};

export function relate(state: SocialState, a: PersonId, b: PersonId, kind: KinKind): void {
  addKin(state, a, b, kind);
  adjustTie(state, a, b, KIN_TIES[kind]);
  adjustTie(state, b, a, KIN_TIES[kind === 'parent' ? 'child' : kind === 'child' ? 'parent' : kind]);
}

// ---------------------------------------------------------------- a town's society

/** One step of a cast's starting history, by name. Applied in the order written. */
export type TieOp =
  | { op: 'relate'; a: string; b: string; kind: KinKind }
  /** Feelings both ways (`ba` defaults to `ab`). */
  | { op: 'bond'; a: string; b: string; ab: TieDelta; ba?: TieDelta }
  /** Feelings one way only. */
  | { op: 'tie'; from: string; to: string; delta: TieDelta };

/** A fact the town starts with, by name (a buried secret, an old debt, an oath everyone heard). */
export interface FactSeed {
  verb: FactVerb;
  subject: string;
  object?: string;
  place?: PlaceId;
  detail?: string;
  kind?: FactKind;
  tpl?: string;
  secret?: boolean;
  valence?: number;
  weight?: number;
  /** Why it happened: a clause that reads after "because" (`Fact.cause`). */
  cause?: string;
  /** The other town it is a grievance against, by name (`Fact.against`). */
  against?: string;
  /** Names, or 'everyone' for the whole cast. */
  knowers: string[] | 'everyone';
}

/**
 * Everything that makes one town's society that town's: its places, its people, who owns what,
 * who sits in the seat and who commands the watch, the history they start with, and the words
 * they use where the stock lines would name another town's people or landmarks.
 */
export interface SocietySpec {
  /** The town's name, as the sim's settlement carries it. */
  town: string;
  /** A fresh list each call (ids match the sim's PlaceId strings). */
  places: () => Place[];
  /** Where the player stands on arrival. */
  playerAt: PlaceId;
  /** In the sim cast's order: the bridge aligns the two by index and by name. */
  cast: readonly PersonSpec[];
  owners: readonly (readonly [PlaceId, string])[];
  /** Everyone starts out knowing their place around these two. */
  chief: string;
  captain: string;
  ties: readonly TieOp[];
  facts: readonly FactSeed[];
  words?: TownWords;
}

function byName(state: SocialState, name: string): PersonId {
  for (let i = 0; i < state.people.length; i++) if (state.people[i].name === name) return i;
  throw new Error(`social: no villager named ${name}`);
}

/** A town's people with a little starting history, so day 1 already has hooks to pull on. */
export function createSociety(spec: SocietySpec, seed = 1): SocialState {
  const state = createState(seed, spec.places());
  state.people[0].home = spec.playerAt;
  state.people[0].work = spec.playerAt;
  state.people[0].at = spec.playerAt;
  for (const p of spec.cast) addPerson(state, p);
  const id = (n: string) => byName(state, n);
  for (const [place, owner] of spec.owners) {
    for (const pl of state.places) if (pl.id === place) pl.ownerId = id(owner);
  }

  // Everyone knows their place around the Chief and the Captain; workmates rub along.
  const chief = id(spec.chief);
  const captain = id(spec.captain);
  for (let a = 1; a < state.people.length; a++) {
    if (a !== chief) adjustTie(state, a, chief, { respect: 40, trust: 20 });
    if (a !== captain) adjustTie(state, a, captain, { respect: 30, trust: 15, fear: 10 });
    for (let b = a + 1; b < state.people.length; b++) {
      if (state.people[a].work === state.people[b].work) bond(state, a, b, { affection: 20, trust: 20 });
    }
  }
  for (const t of spec.ties) {
    if (t.op === 'relate') relate(state, id(t.a), id(t.b), t.kind);
    else if (t.op === 'bond') bond(state, id(t.a), id(t.b), t.ab, t.ba);
    else adjustTie(state, id(t.from), id(t.to), t.delta);
  }
  for (const s of spec.facts) {
    const knowers: PersonId[] = [];
    if (s.knowers === 'everyone') for (let i = 1; i < state.people.length; i++) knowers.push(i);
    else for (const k of s.knowers) knowers.push(id(k));
    const f: FactSpec = { verb: s.verb, subject: id(s.subject), knowers };
    if (s.object !== undefined) f.object = id(s.object);
    if (s.place !== undefined) f.place = s.place;
    if (s.detail !== undefined) f.detail = s.detail;
    if (s.kind !== undefined) f.kind = s.kind;
    if (s.tpl !== undefined) f.tpl = s.tpl;
    if (s.secret !== undefined) f.secret = s.secret;
    if (s.valence !== undefined) f.valence = s.valence;
    if (s.weight !== undefined) f.weight = s.weight;
    if (s.cause !== undefined) f.cause = s.cause;
    if (s.against !== undefined) f.against = s.against;
    addFact(state, f);
  }
  state.day = 1;
  if (spec.words) state.words = { ...spec.words };
  settleTrust(state);
  return state;
}

// ---------------------------------------------------------------- the first village

/** Emerald Hollow's places and people, under the names the engine has always exported. */
export const villagePlaces = emeraldHollowPlaces;
export const VILLAGE_CAST = EMERALD_HOLLOW_CAST;

/** Emerald Hollow: the 17 villagers of Milestone 1. */
export function createVillage(seed = 1): SocialState {
  return createSociety(EMERALD_HOLLOW_SOCIETY, seed);
}

export interface GhostScenario {
  state: SocialState;
  widowId: PersonId;
  twinId: PersonId;
  husbandId: PersonId;
  secretFactId: number;
}

/**
 * The village plus three newcomers: Widow Su Lan, her twin Su Mei, and Su Lan's drowned
 * husband Jiang He. One private memory is known only to the three of them.
 */
export function createGhostScenario(seed = 1): GhostScenario {
  const state = createVillage(seed);
  const widow = addPerson(state, { name: 'Widow Su Lan', short: 'Su Lan', role: 'Weaver', sex: 'f', status: 35, sliders: [-10, 50, -20, 65, -15], voice: 'pious', wants: ['family', 'peace'], traits: ['honorable', 'kind', 'devout'], home: 'teahouse', work: 'teahouse' });
  const twin = addPerson(state, { name: 'Su Mei', short: 'Su Mei', role: 'Herbalist', sex: 'f', status: 35, sliders: [0, 25, 30, 45, 35], voice: 'courtly', wants: ['family', 'knowledge'], traits: ['proud', 'romantic'], home: 'teahouse', work: 'teahouse' });
  const husband = addPerson(state, { name: 'Jiang He', short: 'Jiang He', role: 'Ferryman', sex: 'm', status: 30, sliders: [-20, 40, 30, 60, -10], voice: 'blunt', wants: ['love', 'family'], traits: ['kind'], home: 'teahouse', work: 'teahouse' });
  relate(state, widow.id, twin.id, 'sibling');
  adjustTie(state, widow.id, twin.id, { affection: 25, trust: 30 });
  adjustTie(state, twin.id, widow.id, { affection: 25, trust: 30 });
  relate(state, widow.id, husband.id, 'spouse');
  adjustTie(state, widow.id, husband.id, { affection: 40, romance: 40, trust: 35 });
  adjustTie(state, twin.id, husband.id, { affection: 40, trust: 30 });
  const secret = addFact(state, {
    verb: 'memory', subject: husband.id, object: widow.id,
    tpl: '{S} [carved a peach-wood cricket] for {O} the night before their wedding and hid it under the third plank of the ferry',
    knowers: [husband.id, widow.id, twin.id], weight: 40, valence: 0,
  });
  husband.alive = false;
  husband.at = 'cave';
  adjustTie(state, twin.id, state.playerId, { trust: 22, affection: 20 });
  adjustTie(state, widow.id, state.playerId, { trust: 10, affection: 5 });
  remember(state, twin.id, { aboutId: state.playerId, tag: 'helped', text: 'You hauled my herb-cart out of the ditch', feeling: 30, factId: null });
  widow.mood = -40;
  return { state, widowId: widow.id, twinId: twin.id, husbandId: husband.id, secretFactId: secret.id };
}

// ---------------------------------------------------------------- generator

const FAMILY_NAMES = ['Zhao', 'Qian', 'Sun', 'Li', 'Zhou', 'Wu', 'Zheng', 'Wang', 'Feng', 'Chen', 'Chu', 'Wei', 'Jiang', 'Shen', 'Han', 'Yang'];
const GIVEN_NAMES = ['An', 'Bo', 'Cai', 'Dan', 'En', 'Fang', 'Gui', 'Hai', 'Jun', 'Kai', 'Lan', 'Min', 'Ning', 'Ping', 'Qing', 'Rong', 'Shu', 'Tao', 'Wen', 'Xia', 'Yan', 'Zhi'];
const ROLES = ['Farmer', 'Woodcutter', 'Miner', 'Builder', 'Weaver', 'Potter', 'Fisher', 'Herbalist', 'Peddler', 'Guard'];

/** A seeded random villager whose wants, traits and voice are all drawn from what their sliders allow. */
export function generatePerson(state: SocialState, home: PlaceId, work: PlaceId): Person {
  const sliders: [number, number, number, number, number] = [
    rngRange(state, -100, 100), rngRange(state, -100, 100), rngRange(state, -100, 100), rngRange(state, -100, 100), rngRange(state, -100, 100),
  ];
  const s: Sliders = { greed: sliders[0], honor: sliders[1], boldness: sliders[2], warmth: sliders[3], cunning: sliders[4] };
  const voices = ALL_VOICES.filter((v) => VOICE_RULES[v](s));
  const voice = voices.length > 0 ? rngPick(state, voices) : 'blunt';
  const clash = (have: string[], next: string) => EXCLUSIVE.some(([a, b]) => (a === next && have.indexOf(b) >= 0) || (b === next && have.indexOf(a) >= 0));
  const wantPool = rngShuffle(state, ALL_WANTS.filter((w) => WANT_RULES[w](s)));
  const wants: WantId[] = [];
  for (const w of wantPool) if (wants.length < 2 && !clash(wants, w)) wants.push(w);
  if (wants.length === 0) wants.push('craft');
  const traits: TraitId[] = PRIMARY_TRAITS.filter((t) => TRAIT_RULES[t](s));
  const flavor = rngShuffle(state, FLAVOR_TRAITS.filter((t) => TRAIT_RULES[t](s)));
  const extra = rngInt(state, 3);
  for (let i = 0; i < flavor.length && i < extra; i++) if (!clash([...wants, ...traits], flavor[i])) traits.push(flavor[i]);
  const role = rngPick(state, ROLES);
  const sex: Sex = rngInt(state, 2) === 0 ? 'm' : 'f';
  const name = `${rngPick(state, FAMILY_NAMES)} ${rngPick(state, GIVEN_NAMES)}`;
  return addPerson(state, {
    name: `${name} ${state.people.length}`, short: name, role, sex,
    attractedTo: rngInt(state, 10) === 0 ? 'x' : undefined,
    status: rngRange(state, 15, 60), sliders, voice, wants, traits, home, work, isGuard: role === 'Guard',
    coin: rngRange(state, 10, 60),
  });
}

/** A fully random village of `n` people: proof that nothing in the engine is tied to the 17. */
export function createRandomVillage(seed: number, n: number): SocialState {
  const state = createState(seed, villagePlaces());
  state.people[0].at = 'inn';
  const works: PlaceId[] = ['farm', 'woods', 'mine', 'barn', 'bakery', 'forge', 'guardpost'];
  const homes: PlaceId[] = ['farmstead', 'lodge', 'bunkhouse', 'teahouse'];
  for (let i = 0; i < n; i++) generatePerson(state, rngPick(state, homes), rngPick(state, works));
  for (let a = 1; a < state.people.length; a++) {
    for (let b = a + 1; b < state.people.length; b++) {
      if (state.people[a].work === state.people[b].work) bond(state, a, b, { affection: 15, trust: 15 });
    }
  }
  // A few siblings and one old grudge so the first week is not silent.
  for (let i = 1; i + 1 < state.people.length && i < 8; i += 4) relate(state, i, i + 1, 'sibling');
  if (state.people.length > 6) relate(state, 3, 6, 'rival');
  return state;
}
