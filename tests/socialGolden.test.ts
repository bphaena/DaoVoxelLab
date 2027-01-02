/**
 * Emerald Hollow's society, pinned byte for byte.
 *
 * These numbers were recorded from the engine as it stood before a society became a spec
 * (`createSociety`) and before a second town existed. Emerald Hollow, left alone, must never
 * notice either: same cast, same ties, same hundred days, same thirty days under the bridge.
 *
 * Re-recorded once since, for one deliberate change: the mine's display name went from
 * "Redstone Quarry" to "Hollow Quarry" when Redstone Gorge was founded. Only the state hashes
 * and the serialised length (two characters shorter) moved; the chronicle, the fact and
 * chronicle counts and the sim hashes stayed exactly as first recorded.
 *
 * And once more for the "Why?" follow-up: a sworn feud now records the wrong behind it
 * (`Fact.causeId`), so the hundred-day STATE hashes moved (seed 1 was 2090426699, seed 7 was
 * 3244806474). The chronicle hashes, the fact and chronicle counts, the fresh bytes and the
 * thirty days under the bridge stayed exactly as recorded: nobody acts differently.
 *
 * And once more for the "Why?" chains (M1 plan, section 13): every drama fact (an insult, a
 * duel, a feud, a slander, a confidence, a fine) now records what moved whoever set it in motion
 * and who that was (`Fact.cause`, `causeId`, `since`, `instigator`). Facts that survive a run
 * carry the new fields, so the hundred-day STATE hashes moved (seed 1 was 1767478469, seed 7 was
 * 2416129971) and so did the two that read the society under the bridge (seed 1 was
 * '38584678ae6fd1d9:cabb10aa:157' / 549151658, seed 5 was '158d0a661924f626:5fe34f6c:157' /
 * 1790714148). Nothing else did: the fresh bytes, the chronicle hashes, the fact and chronicle
 * counts and the sim hashes are as recorded, and `UNMOVED` below pins, from the engine as it
 * stood BEFORE the change, everything that would show a villager acting differently: the
 * chronicle, how many times anyone spoke, where the seeded RNG stands, the next fact id, every
 * counter, every card played, and the hash of the whole state with only the reason fields taken
 * off its facts.
 *
 * And once more for the truthful "Where is X?" (M2 plan, section 9.2; whereabouts.ts). The state
 * now carries who saw whom leave (`sightings`), who is out in a field (`afield`), and for every
 * place whether it is under the sky (`Place.open`, and `way` on the roads). All of it is read
 * only when someone is asked where a person is, so every hash of the whole state moved and
 * nothing else did:
 *   FRESH  1: [4275896024, 1375623930, 18969] -> [1693950954, 2819331964, 19201]
 *          2: [1586816543, 2148218221, 18969] -> [2159898413,  843169307, 19201]
 *          3: [  57353675, 4095948707, 18969] -> [ 969997302, 3247146621, 19201]
 *         42: [4188388704, 1475703567, 18970] -> [2919209248, 1831516585, 19202]
 *     (232 characters longer: `"open":false` on thirteen places and `"open":true` on the fields,
 *     the wood and the quarry, then `"sightings":{},"afield":{}`)
 *   SOAK   1: state 1128257768 -> 359832295;  7: state 531052905 -> 2440138336
 *     (chronicle hash, fact count and chronicle length as recorded)
 *   BRIDGE 1: '38584678ae6fd1d9:1b3ec3c3:157' / 2119327369 -> '38584678ae6fd1d9:55fe702e:157' / 108890968
 *          5: '158d0a661924f626:5749dc87:157' /  897523181 -> '158d0a661924f626:6d5bd19d:157' / 1293008036
 *     (the sim half of each hash, and the sim hashes, as recorded)
 *   the other builders: 4022008698 -> 2575867045 (random village), 838497351 -> 986302148 (ghost)
 * `UNMOVED` is untouched: with the where-only fields taken off as well (`WHERE_FIELDS`,
 * `sightings`, `afield`), the chronicle, every counter, the RNG and the bare state hash are the
 * ones recorded before the "Why?" chains.
 */
import { describe, expect, it } from 'vitest';
import { SocialBridge } from '../src/bridge';
import { createVillageSim, DAY } from '../src/sim';
import * as S from '../src/social/index';

/** FNV-1a over a string. */
const h = (s: string): number => {
  let x = 2166136261;
  for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); }
  return x >>> 0;
};

const FRESH: Record<number, [number, number, number]> = {
  1: [1693950954, 2819331964, 19201],
  2: [2159898413, 843169307, 19201],
  3: [969997302, 3247146621, 19201],
  42: [2919209248, 1831516585, 19202],
};
const SOAK: Record<number, [number, number, number, number]> = {
  1: [359832295, 3875696848, 57, 2810],
  7: [2440138336, 3469341237, 67, 2821],
};
const BRIDGE: Record<number, [string, number, string]> = {
  1: ['38584678ae6fd1d9:55fe702e:157', 108890968, '38584678ae6fd1d9'],
  5: ['158d0a661924f626:6d5bd19d:157', 1293008036, '158d0a661924f626'],
};

/** The fields a fact carries to say why it happened and who set it in motion: data, read only when someone asks "Why?". */
const WHY_FIELDS = ['cause', 'causeId', 'since', 'instigator', 'instigatorName'];

/** What a place carries for "Where is X?" alone: read only when someone asks. */
const WHERE_FIELDS = ['open', 'way'];

/** Everything about a society that would differ if anyone had acted differently. */
interface Behaviour {
  chronicle: number;
  entries: number;
  talks: number;
  rng: number;
  nextFactId: number;
  facts: number;
  effects: number;
  /** The whole state, with the reason fields taken off every fact. */
  bare: number;
  stats: string;
  cards: string;
  verbs: string;
}

const tally = (keys: string[]): string => {
  const n: Record<string, number> = {};
  for (const k of keys) n[k] = (n[k] ?? 0) + 1;
  return Object.keys(n).sort().map((k) => `${k} ${n[k]}`).join(', ');
};

function behaviour(st: S.SocialState): Behaviour {
  const plain = JSON.parse(S.serialize(st)) as { facts: Record<string, unknown>[]; places: Record<string, unknown>[]; sightings?: unknown; afield?: unknown };
  for (const f of plain.facts) for (const k of WHY_FIELDS) delete f[k];
  // What "Where is X?" reads (whereabouts.ts): who saw whom leave, who is out in a field, which places are under the sky.
  delete plain.sightings;
  delete plain.afield;
  for (const p of plain.places) for (const k of WHERE_FIELDS) delete p[k];
  return {
    chronicle: h(S.chronicleText(st)), entries: st.chronicleCount, talks: st.talkCount, rng: st.rng, nextFactId: st.nextFactId,
    facts: st.facts.length, effects: st.effects.length, bare: h(JSON.stringify(plain)),
    stats: Object.entries(st.stats).map(([k, v]) => `${k} ${v}`).join(', '),
    cards: tally(st.chronicle.map((e) => e.card)), verbs: tally(st.facts.map((f) => f.verb)),
  };
}

/** Recorded from the engine before the "Why?" chains went in, and not since (not for "Where is X?" either). */
const UNMOVED: Record<string, Behaviour> = {
  'alone 1': {
    chronicle: 3875696848, entries: 2810, talks: 2780, rng: -989992586, nextFactId: 58,
    facts: 57, effects: 34, bare: 2416182621,
    stats: 'conversations 2780, gossip 122, reports 5, liesCaught 4, friendships 8, rivalries 1, romances 5, weddings 5, duels 5, scandals 0, peaceMade 0',
    cards: 'AskFavor 35, AskNews 385, Challenge 2, Chat 1871, Confess 5, Court 13, Crime 1, Duel 5, ExposeSecret 3, Flirt 97, Friendship 8, GiftFriend 125, GossipFact 51, InsultRival 103, Justice 5, Kiss 73, Propose 5, ReportCrime 7, Rivalry 1, Romance 5, SpreadSlander 4, StartFeud 1, Wedding 5',
    verbs: 'bested 5, confided 16, feud 1, friends 8, humiliated 6, lovers 5, loves 1, memory 1, punished 5, skims 3, stole_from 1, wed 5',
  },
  'alone 7': {
    chronicle: 3469341237, entries: 2821, talks: 2786, rng: -1174239871, nextFactId: 68,
    facts: 67, effects: 41, bare: 659978977,
    stats: 'conversations 2786, gossip 164, reports 6, liesCaught 3, friendships 9, rivalries 2, romances 5, weddings 5, duels 6, scandals 0, peaceMade 1',
    cards: 'AskFavor 42, AskNews 387, CallInDebt 2, Challenge 2, Chat 1833, Confess 5, Court 8, Crime 1, Duel 6, ExposeSecret 1, Flirt 115, Friendship 9, GiftFriend 125, GossipFact 68, InsultRival 101, Justice 6, Kiss 76, Peace 1, Propose 5, ReportCrime 8, Rivalry 2, Romance 5, SpreadSlander 7, StartFeud 1, Wedding 5',
    verbs: 'bested 6, confided 22, feud 1, friends 9, humiliated 7, lovers 5, loves 1, memory 1, punished 6, skims 2, stole_from 2, wed 5',
  },
  'bridge 1': {
    chronicle: 10066390, entries: 774, talks: 758, rng: 1720165375, nextFactId: 25,
    facts: 24, effects: 0, bare: 4255706318,
    stats: 'conversations 758, gossip 20, reports 1, liesCaught 0, friendships 3, rivalries 0, romances 3, weddings 0, duels 1, scandals 0, peaceMade 0',
    cards: 'AskFavor 11, AskNews 121, CallInDebt 7, Chat 470, Confess 5, Court 12, Duel 1, Election 4, Flirt 88, Friendship 3, GossipFact 11, InsultRival 5, Jail 2, Justice 1, Kiss 28, ReportCrime 1, Romance 3, Scandal 1',
    verbs: 'bested 1, confided 11, friends 3, humiliated 2, lovers 3, loves 1, memory 1, punished 1, skims 1',
  },
  'bridge 5': {
    chronicle: 450137335, entries: 788, talks: 767, rng: -558988813, nextFactId: 27,
    facts: 26, effects: 0, bare: 624610465,
    stats: 'conversations 767, gossip 30, reports 1, liesCaught 0, friendships 5, rivalries 1, romances 4, weddings 0, duels 1, scandals 0, peaceMade 1',
    cards: 'AskFavor 11, AskNews 122, CallInDebt 5, Chat 433, Confess 4, Court 12, Duel 1, Election 4, Flirt 119, Friendship 5, GossipFact 14, InsultRival 7, Jail 2, Justice 1, Kiss 29, MakeAmends 11, Peace 1, ReportCrime 1, Rivalry 1, Romance 4, Scandal 1',
    verbs: 'bested 1, confided 10, friends 5, humiliated 2, lovers 4, loves 1, memory 1, punished 1, skims 1',
  },
};

describe('Emerald Hollow golden', () => {
  it('a fresh village serialises to the recorded bytes', () => {
    for (const seed of [1, 2, 3, 42]) {
      const st = S.createVillage(seed);
      const text = S.serialize(st);
      expect([S.stateHash(st), h(text), text.length], `seed ${seed}`).toEqual(FRESH[seed]);
    }
  });

  it('createVillage is createSociety over the Emerald Hollow spec', () => {
    for (const seed of [1, 42]) {
      expect(S.serialize(S.createSociety(S.EMERALD_HOLLOW_SOCIETY, seed))).toBe(S.serialize(S.createVillage(seed)));
    }
    expect(S.createVillage(3).words).toBeUndefined();
  });

  it('a hundred days alone end on the recorded state and chronicle', () => {
    for (const seed of [1, 7]) {
      const st = S.createVillage(seed);
      S.positionPeople(st);
      S.advanceDays(st, 100);
      expect([S.stateHash(st), h(S.chronicleText(st)), st.facts.length, st.chronicle.length], `seed ${seed}`).toEqual(SOAK[seed]);
      expect(behaviour(st), `seed ${seed}: nobody acts differently`).toEqual(UNMOVED[`alone ${seed}`]);
    }
  }, 20_000);

  it('thirty days under the bridge end on the recorded sim and society', () => {
    for (const seed of [1, 5]) {
      const b = new SocialBridge(createVillageSim({ seed }));
      b.advance(DAY * 30);
      expect([b.hash(), h(JSON.stringify(b.serialize())), b.sim.hash()], `seed ${seed}`).toEqual(BRIDGE[seed]);
      expect(behaviour(b.social), `seed ${seed}: nobody acts differently`).toEqual(UNMOVED[`bridge ${seed}`]);
    }
  }, 20_000);

  it('the other builders still make what they made', () => {
    expect(S.stateHash(S.createRandomVillage(9, 14))).toBe(2575867045);
    expect(S.stateHash(S.createGhostScenario(4).state)).toBe(986302148);
  });
});
