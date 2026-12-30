/**
 * The cast: the 17 named villagers of Milestone 1 (names and roles from
 * docs/MILESTONE1_PLAN.md section 3.2), the "Dead Husband's Ghost" demo preset, and a seeded
 * generator for arbitrary villagers.
 *
 * Personalities can never contradict themselves: every want, trait and voice carries a slider
 * rule, authored and generated people are both checked against the same table, and
 * findContradictions() is asserted empty in the tests.
 */

import { addFact } from './facts';
import { settleTrust } from './react';
import { rngInt, rngPick, rngRange, rngShuffle } from './rng';
import { addKin, adjustTie, remember } from './ties';
import {
  type KinKind, type Person, type PersonId, type Place, type PlaceId, type Sex, type Sliders, type SocialState,
  type TieDelta, type TraitId, type VoiceId, type WantId,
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

// ---------------------------------------------------------------- the village

/** Places from MILESTONE1_PLAN.md section 2.3 (ids match the sim's PlaceId strings). */
export function villagePlaces(): Place[] {
  const P = (id: PlaceId, name: string, kind: Place['kind'], blurb: string): Place => ({ id, name, kind, ownerId: null, blurb });
  return [
    P('inn', 'Drunken Crane Inn', 'public', 'Supper, wages and every rumor in the valley.'),
    P('hall', 'Jade Cloud Pavilion', 'public', 'The town hall. The Elder holds court there.'),
    P('bakery', 'Golden Wheat Bakery', 'work', 'Bread for the whole village, hot from the brick oven.'),
    P('forge', 'Iron Crane Forge', 'work', 'Tools, nails and the odd blade.'),
    P('barracks', 'Crane Watchtower', 'work', 'Where the watch sleeps and sharpens spears.'),
    P('guardpost', 'South Gate Guard Post', 'work', 'Weapon rack, brazier, and a bored sentry.'),
    P('scripture', 'Moonlit Scripture Hall', 'home', 'Scrolls, dust and the Steward.'),
    P('teahouse', 'Plum Blossom Teahouse', 'public', 'Quiet tea and builders arguing about joinery.'),
    P('barn', 'Harvest Barn', 'work', "The village's grain and the builders' timber yard."),
    P('farm', 'Wheat Fields', 'work', 'Twelve plots either side of the south road.'),
    P('farmstead', 'Farmstead Cottage', 'home', 'Home of the farmers.'),
    P('woods', 'Whispering Pine Wood', 'work', 'Pines, bamboo and the sound of axes.'),
    P('lodge', "Woodcutters' Lodge", 'home', 'Home of the Lin brothers.'),
    P('mine', 'Redstone Quarry', 'work', 'Six iron veins in a red cliff.'),
    P('bunkhouse', "Miners' Bunkhouse", 'home', 'Home of the miners.'),
    P('cave', 'Hollow of the Stone Guardian', 'public', 'Monsters. Nobody sensible goes in.'),
  ];
}

/** Section 3.2 of the plan: exact names and roles. Personalities are this engine's invention. */
export const VILLAGE_CAST: readonly PersonSpec[] = [
  { name: 'Elder Bai Songhe', short: 'Elder Bai', role: 'Chief', sex: 'm', status: 95, sliders: [10, 70, 20, 40, 45], voice: 'courtly', wants: ['status', 'peace'], traits: ['honorable', 'proud'], home: 'hall', work: 'hall', coin: 80 },
  { name: 'Steward Wen Zhu', short: 'Wen Zhu', role: 'Scribe', sex: 'm', status: 70, sliders: [65, -45, -30, -10, 80], voice: 'sly', wants: ['wealth', 'status'], traits: ['greedy', 'crooked', 'shrewd'], home: 'scripture', work: 'hall', coin: 90 },
  { name: 'Auntie Mai Xiang', short: 'Auntie Mai', role: 'Baker', sex: 'f', status: 55, sliders: [-45, 40, 0, 85, -10], voice: 'pious', wants: ['family', 'craft'], traits: ['generous', 'kind', 'gossip'], home: 'bakery', work: 'bakery', coin: 40 },
  { name: 'Tie Dachui', short: 'Dachui', role: 'Blacksmith', sex: 'm', status: 55, sliders: [0, 55, 60, 20, -30], voice: 'blunt', wants: ['craft', 'love'], traits: ['honorable', 'brave', 'proud'], home: 'forge', work: 'forge', coin: 45 },
  { name: 'Madam Hu', short: 'Madam Hu', role: 'Innkeeper', sex: 'f', status: 60, sliders: [45, 5, 40, 45, 65], voice: 'sly', wants: ['wealth', 'knowledge'], traits: ['shrewd', 'gossip'], home: 'inn', work: 'inn', coin: 70 },
  { name: 'Tian Da', role: 'Farmer', sex: 'm', status: 30, sliders: [20, 45, 10, 30, -20], voice: 'blunt', wants: ['family', 'peace'], traits: ['proud'], home: 'farmstead', work: 'farm' },
  { name: 'Tian Er', role: 'Farmer', sex: 'm', status: 25, sliders: [-10, 20, 45, 50, 0], voice: 'hothead', wants: ['love', 'glory'], traits: ['kind', 'romantic', 'hot_tempered'], home: 'farmstead', work: 'farm' },
  { name: 'He Miao', role: 'Farmer', sex: 'f', status: 25, sliders: [-20, 35, -45, 60, 10], voice: 'shy', wants: ['love', 'safety'], traits: ['timid', 'kind', 'romantic'], home: 'farmstead', work: 'farm' },
  { name: 'Lin Fu', role: 'Woodcutter', sex: 'm', status: 30, sliders: [35, -10, 55, -20, 15], voice: 'hothead', wants: ['glory', 'wealth'], traits: ['brave', 'hot_tempered', 'proud'], home: 'lodge', work: 'woods' },
  { name: 'Lin Song', role: 'Woodcutter', sex: 'm', status: 25, sliders: [-30, 50, -10, 40, -45], voice: 'pious', wants: ['peace', 'family'], traits: ['honorable', 'devout', 'guileless'], home: 'lodge', work: 'woods' },
  { name: 'Shi Tou', role: 'Miner', sex: 'm', status: 25, sliders: [15, 10, 35, -45, -20], voice: 'blunt', wants: ['revenge', 'freedom'], traits: ['cold', 'jealous'], home: 'bunkhouse', work: 'mine' },
  { name: 'Kuang Liang', role: 'Miner', sex: 'm', status: 25, sliders: [55, -25, -15, 10, 40], voice: 'sly', wants: ['wealth', 'safety'], traits: ['greedy', 'gossip'], home: 'bunkhouse', work: 'mine' },
  { name: 'Mu Jiang', role: 'Builder', sex: 'm', status: 35, sliders: [-15, 60, 25, 35, 5], voice: 'courtly', wants: ['craft', 'justice'], traits: ['honorable', 'devout'], home: 'teahouse', work: 'barn' },
  { name: 'Zhu Ping', role: 'Builder', sex: 'f', status: 30, sliders: [5, 15, 50, 55, 20], voice: 'hothead', wants: ['craft', 'freedom'], traits: ['brave', 'kind', 'romantic'], home: 'teahouse', work: 'barn' },
  { name: 'Captain Yue Feng', short: 'Captain Yue', role: 'Guard Captain', sex: 'f', status: 80, sliders: [-20, 85, 75, 5, 30], voice: 'blunt', wants: ['justice', 'glory'], traits: ['honorable', 'brave', 'proud'], home: 'barracks', work: 'barracks', isGuard: true, coin: 50 },
  { name: 'Luo Gang', role: 'Guard', sex: 'm', status: 45, sliders: [30, 25, 55, 15, -10], voice: 'hothead', wants: ['glory', 'wealth'], traits: ['brave', 'hot_tempered'], home: 'barracks', work: 'guardpost', isGuard: true },
  { name: 'Han Shan', role: 'Guard', sex: 'm', status: 40, sliders: [-25, 65, 5, 45, -15], voice: 'shy', wants: ['love', 'justice'], traits: ['honorable', 'romantic'], home: 'barracks', work: 'guardpost', isGuard: true },
];

function byName(state: SocialState, name: string): PersonId {
  for (let i = 0; i < state.people.length; i++) if (state.people[i].name === name) return i;
  throw new Error(`social: no villager named ${name}`);
}

/** The 17 villagers with a little starting history, so day 1 already has hooks to pull on. */
export function createVillage(seed = 1): SocialState {
  const state = createState(seed, villagePlaces());
  state.people[0].home = 'inn';
  state.people[0].work = 'inn';
  state.people[0].at = 'inn';
  for (const spec of VILLAGE_CAST) addPerson(state, spec);
  const id = (n: string) => byName(state, n);
  const own = (place: PlaceId, n: string) => {
    for (const pl of state.places) if (pl.id === place) pl.ownerId = id(n);
  };
  own('hall', 'Elder Bai Songhe'); own('bakery', 'Auntie Mai Xiang'); own('forge', 'Tie Dachui'); own('inn', 'Madam Hu');
  own('barracks', 'Captain Yue Feng'); own('scripture', 'Steward Wen Zhu'); own('farmstead', 'Tian Da'); own('farm', 'Tian Da');
  own('lodge', 'Lin Fu'); own('bunkhouse', 'Shi Tou'); own('teahouse', 'Mu Jiang'); own('guardpost', 'Luo Gang');

  // Everyone knows their place around the Elder and the Captain; workmates rub along.
  const elder = id('Elder Bai Songhe');
  const captain = id('Captain Yue Feng');
  for (let a = 1; a < state.people.length; a++) {
    if (a !== elder) adjustTie(state, a, elder, { respect: 40, trust: 20 });
    if (a !== captain) adjustTie(state, a, captain, { respect: 30, trust: 15, fear: 10 });
    for (let b = a + 1; b < state.people.length; b++) {
      if (state.people[a].work === state.people[b].work) bond(state, a, b, { affection: 20, trust: 20 });
    }
  }
  relate(state, id('Tian Da'), id('Tian Er'), 'sibling');
  relate(state, id('Lin Fu'), id('Lin Song'), 'sibling');
  relate(state, id('Mu Jiang'), id('Zhu Ping'), 'friend');
  relate(state, id('Auntie Mai Xiang'), id('Madam Hu'), 'friend');
  relate(state, id('Lin Fu'), id('Shi Tou'), 'rival');
  bond(state, id('Luo Gang'), id('Han Shan'), { affection: 35, trust: 40 });
  bond(state, id('Luo Gang'), captain, { respect: 25, trust: 25 }, { respect: 20, trust: 30 });
  bond(state, id('Tie Dachui'), id('Madam Hu'), { affection: 35, romance: 32, trust: 25 }, { affection: 30, romance: 28, trust: 20 });
  bond(state, id('Tian Er'), id('He Miao'), { affection: 40, romance: 38, trust: 30 }, { affection: 40, romance: 42, trust: 35 });
  bond(state, id('Han Shan'), captain, { affection: 50, romance: 60, respect: 40, trust: 30 }, { affection: 15, respect: 20, trust: 30 });
  adjustTie(state, elder, id('Steward Wen Zhu'), { trust: 50, respect: 30 });
  adjustTie(state, id('Steward Wen Zhu'), elder, { trust: -10, respect: -30 });

  // Three buried secrets.
  addFact(state, { verb: 'skims', subject: id('Steward Wen Zhu'), knowers: [id('Steward Wen Zhu'), id('Madam Hu')] });
  addFact(state, { verb: 'loves', subject: id('Han Shan'), object: captain, knowers: [id('Han Shan'), id('Luo Gang')] });
  addFact(state, {
    verb: 'memory', subject: id('Lin Fu'), object: id('Shi Tou'), kind: 'secret', valence: -35, weight: 50,
    tpl: "{S} [gambled away] {O}'s whole season of wages at dice and never repaid a coin",
    knowers: [id('Lin Fu'), id('Shi Tou'), id('Kuang Liang')],
  });
  state.day = 1;
  settleTrust(state);
  return state;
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
