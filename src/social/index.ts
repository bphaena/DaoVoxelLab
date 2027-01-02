/**
 * Social engine: public API.
 *
 * ADAPTER BOUNDARY (everything the 3D village needs, in both directions):
 *
 *   world -> social   applyWorldEvent(state, WorldEvent)     "the bakery blew up, these people saw"
 *                     speak(state, fromId, toId, Block, ctx) the player (or an NPC) says one block
 *                     suggestBlocks(state, playerId, npcId)  what the dialogue wheel should offer
 *                     advancePhase(state) / advanceDay(state) NPC brains take their turns
 *   social -> world   drainEffects(state): SocialEffect[]     crime reports, heat, duels, barks,
 *                                                             coins, stance changes, scandals
 *                     state.chronicle                         the human-readable drama log
 *
 * The engine holds no reference to rendering, input, wall-clock time or global randomness:
 * the same seed and the same calls always give the same village. Save with serialize().
 */

import { hash32 } from './rng';
import { hasKin, kinKinds, peekTie, stanceOf } from './ties';
import type { ChronicleEntry, Fact, KinKind, Person, PersonId, SocialEffect, SocialState, Stance, Tie } from './types';

export * from './types';
export { clamp, div, hash32, rngInt, rngNext, rngPick, rngRange, rngShuffle } from './rng';
export {
  addKin, adjustTie, attractionOk, badgeText, chemistry, committedElsewhere, hasKin, isBloodKin, kinKinds, kinOfKind,
  log, nameOf, overhearers, peekTie, person, placeOf, presentAt, recalls, remember, shiftMood, spouseOf, stanceOf, tieOf,
} from './ties';
export {
  SLANDER_VERBS, VERBS, WHY_KINDS, addFact, believes, causeOf, describeFact, factOf, factText, findFact, focusOf, impersonal, instigatorOf,
  involves, isCrime, isWhyKind, knownFactsOf, knows, learnFact, livingKnowers, materializeClaim, partsText, pruneFacts, verifyClaim,
} from './facts';
export type { Cause, FactSpec, Pov } from './facts';
export { actOnCrime, addHeat, debunk, makeFriends, makeLovers, makePeace, makeRivals, onLearn, reconsider, roomForRival, tellFact, wed } from './react';
export type { TellResult } from './react';
export {
  DAY_LINES, FLATTER_FRAGMENT, LINES, MOCK_FRAGMENT, MOCK_NOUN, MOVE_PHRASE, ROLE_CLASSES, ROLE_FORBIDDEN, VOICE_BLURB, WANT_LINES, inTownWords,
  roleClassOf, roleLineIssues, say, wantLine,
} from './voices';
export type { LineKey, RoleClass } from './voices';
// Two different questions: `stanceOf(state, a, b)` (ties.ts) is the one-word attitude the 3D world reacts to;
// `personStanceOf(state, speaker, target, witnesses)` (stance.ts) is the full opinion a reply is voiced from.
export { blockerOf, isAllyOf, secretBondOf, stanceOf as personStanceOf, voiceStance, voiceWhere } from './stance';
export type { PersonStance } from './stance';
export {
  CROOK_VEILED, DEFIANT, GRIEF_HELD, HUSH_ALLY, HUSH_CROOK, HUSH_LOVER, HUSH_RIVAL, LOVER_DENIED, PRAISE_NEARBY, SECRET_HELD,
  STANCE_LINES, STORY_LINES, YOU_LINES, YOU_STORY,
} from './stanceLines';
export { openCrimeOf, trustCap } from './crime';
export { concernKey, concernsOf, hasAired, markAired, waryOf } from './context';
export type { Concern, ConcernKind } from './context';
export { duelReady, explain, finishDuel, followUps, hasWhy, relevantAskTopics, shareGate, speak, suggestBlocks } from './legoTalk';
export type { RelevantTopics, ShareGate } from './legoTalk';
export {
  EXCLUSIVE, TRAIT_RULES, VILLAGE_CAST, VOICE_RULES, WANT_RULES, addPerson, createGhostScenario, createRandomVillage,
  createSociety, createState, createVillage, findContradictions, generatePerson, relate, villagePlaces,
} from './cast';
export type { FactSeed, GhostScenario, PersonSpec, SocietySpec, TieOp } from './cast';
export { EMERALD_HOLLOW_SOCIETY } from './casts/emeraldHollow';
export { REDSTONE_GORGE_SOCIETY } from './casts/redstoneGorge';
export { SOCIETIES, societyOf } from './casts/index';
export { ALL_CARDS, actNpc, advanceDay, advanceDays, advancePhase, endOfDay, motiveOf, positionPeople, rootGrudge, runPhase, scoreCards, supperPlace } from './brain';
export { REASONS, REASON_KEYS, clauseOf, inMouth, motiveClause, topKey, topReason } from './reasons';
export type { ReasonKey } from './reasons';
export type { CardId, CardOption } from './brain';
export { applyWorldEvent, stakeholders } from './events';
export { isOpenAir, isWay, noteDeparture, placesNamed, recordDeparture, standingAt, whereKnowledge, witnessesAt } from './whereabouts';
export type { Where } from './whereabouts';

/** Take everything the social layer wants the world to do, and clear the queue. */
export function drainEffects(state: SocialState): SocialEffect[] {
  const out = state.effects;
  state.effects = [];
  return out;
}

/** Find a person by full or short name (case-insensitive). Returns -1 if nobody matches. */
export function findPerson(state: SocialState, name: string): PersonId {
  const n = name.toLowerCase();
  for (let i = 0; i < state.people.length; i++) {
    const p = state.people[i];
    if (p.name.toLowerCase() === n || p.short.toLowerCase() === n) return p.id;
  }
  for (let i = 0; i < state.people.length; i++) {
    if (state.people[i].name.toLowerCase().indexOf(n) >= 0) return i;
  }
  return -1;
}

// ---------------------------------------------------------------- save / load

type PlainPerson = Omit<Person, 'knownFacts' | 'disbelieved' | 'unsure'> & { knownFacts: number[]; disbelieved: number[]; unsure: number[] };
type PlainFact = Omit<Fact, 'knowerIds'> & { knowerIds: number[] };
type PlainState = Omit<SocialState, 'people' | 'facts'> & { people: PlainPerson[]; facts: PlainFact[] };

function sorted(s: Set<number>): number[] {
  const a: number[] = [];
  s.forEach((v) => a.push(v));
  a.sort((x, y) => x - y);
  return a;
}

/** Canonical JSON: equal states always give byte-identical strings. */
export function serialize(state: SocialState): string {
  const plain: PlainState = {
    ...state,
    people: state.people.map((p) => ({ ...p, knownFacts: sorted(p.knownFacts), disbelieved: sorted(p.disbelieved), unsure: sorted(p.unsure) })),
    facts: state.facts.map((f) => ({ ...f, knowerIds: sorted(f.knowerIds) })),
  };
  return JSON.stringify(plain);
}

export function deserialize(json: string): SocialState {
  const plain = JSON.parse(json) as PlainState;
  return {
    ...plain,
    people: plain.people.map((p) => ({ ...p, aired: p.aired ?? {}, knownFacts: new Set(p.knownFacts), disbelieved: new Set(p.disbelieved), unsure: new Set(p.unsure) })),
    facts: plain.facts.map((f) => ({ ...f, knowerIds: new Set(f.knowerIds) })),
    // States saved before whereabouts.ts: nobody has been seen leaving, and every place is indoors until its host says otherwise.
    places: plain.places.map((p) => (p.open === undefined ? { ...p, open: false } : p)),
    sightings: plain.sightings ?? {},
    afield: plain.afield ?? {},
  };
}

/** A 32-bit fingerprint of the whole state, for determinism checks and desync detection. */
export function stateHash(state: SocialState): number {
  const s = serialize(state);
  let h = 0x811c9dc5 | 0;
  for (let i = 0; i < s.length; i++) h = hash32(h, s.charCodeAt(i));
  return h >>> 0;
}

// ---------------------------------------------------------------- read models for a UI

export function chronicleLine(e: ChronicleEntry): string {
  const when = `Day ${e.day} ${e.phase === 'day' ? 'day' : 'eve'}`;
  return `[${when}] ${e.text}${e.badges.length > 0 ? `  {${e.badges.join(' | ')}}` : ''}`;
}

export function chronicleText(state: SocialState, fromN = 0): string {
  const lines: string[] = [];
  for (let i = 0; i < state.chronicle.length; i++) {
    if (state.chronicle[i].n > fromN) lines.push(chronicleLine(state.chronicle[i]));
  }
  return lines.join('\n');
}

export interface WebEdge {
  a: PersonId;
  b: PersonId;
  /** Strongest named bond between the two, if any. */
  bond: KinKind | null;
  /** a's feelings toward b, and b's toward a. */
  ab: Readonly<Tie>;
  ba: Readonly<Tie>;
  /** Mutual warmth: average affection, -100..100. */
  warmth: number;
  /** Stronger of the two romance values. */
  romance: number;
}

const BOND_ORDER: readonly KinKind[] = ['spouse', 'lover', 'rival', 'friend', 'sibling', 'parent', 'child'];

/** Every pair that feels something worth drawing: named bonds, or |affection| / romance >= minStrength. */
export function relationshipWeb(state: SocialState, minStrength = 30): WebEdge[] {
  const out: WebEdge[] = [];
  const n = state.people.length;
  for (let a = 0; a < n; a++) {
    if (!state.people[a].alive) continue;
    for (let b = a + 1; b < n; b++) {
      if (!state.people[b].alive) continue;
      const ab = peekTie(state, a, b);
      const ba = peekTie(state, b, a);
      let bond: KinKind | null = null;
      for (let k = 0; k < BOND_ORDER.length && bond === null; k++) if (hasKin(state, a, b, BOND_ORDER[k])) bond = BOND_ORDER[k];
      const warmth = Math.trunc((ab.affection + ba.affection) / 2);
      const romance = Math.max(ab.romance, ba.romance);
      if (bond === null && Math.abs(warmth) < minStrength && romance < minStrength) continue;
      out.push({ a, b, bond, ab, ba, warmth, romance });
    }
  }
  return out;
}

export interface PersonCard {
  id: PersonId;
  name: string;
  role: string;
  place: string;
  stanceToPlayer: Stance;
  bonds: { kind: KinKind; withId: PersonId; name: string }[];
  knownFactCount: number;
}

/** A compact per-person summary for lists and tooltips. */
export function personCard(state: SocialState, id: PersonId): PersonCard {
  const p = state.people[id];
  let placeName = p.at;
  for (let i = 0; i < state.places.length; i++) if (state.places[i].id === p.at) placeName = state.places[i].name;
  const bonds: PersonCard['bonds'] = [];
  for (let i = 0; i < state.people.length; i++) {
    if (i === id) continue;
    const kinds = kinKinds(state, id, i);
    for (let k = 0; k < kinds.length; k++) bonds.push({ kind: kinds[k], withId: i, name: state.people[i].name });
  }
  return {
    id, name: p.name, role: p.role, place: placeName, stanceToPlayer: stanceOf(state, id, state.playerId), bonds,
    knownFactCount: p.knownFacts.size,
  };
}
