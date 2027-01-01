/**
 * The Fact & Knowledge Graph.
 *
 * Every concrete thing that happened (or that someone claims happened) is one Fact record.
 * A person can only talk about, act on or cite facts in their own `knownFacts` set.
 * verifyClaim() is the single judge used for every lie, rumour, report, con and accusation,
 * whoever is speaking.
 */

import { isCrime } from './crime';
import { div } from './rng';
import { countMemories, hasKin, nameIn, nameOf, peekTie, person, placeOf } from './ties';
import {
  BELIEF_THRESHOLD, MAX_FACTS,
  type ClaimSpec, type Fact, type FactId, type FactKind, type FactVerb, type Motive, type Part, type PersonId,
  type PlaceId, type Reason, type SocialState, type Verdict,
} from './types';

interface VerbInfo {
  kind: FactKind;
  tpl: string;
  valence: number;
  weight: number;
  secret?: boolean;
  communal?: boolean;
}

/** Sentences are past tense on purpose: "I / you / Lin Fu repaired ..." needs no conjugation. */
export const VERBS: Record<FactVerb, VerbInfo> = {
  blew_up: { kind: 'witnessed_crime', tpl: '{S} [blew up] {P}', valence: -80, weight: 80 },
  damaged: { kind: 'witnessed_crime', tpl: '{S} [smashed up] {P}', valence: -45, weight: 55 },
  assaulted: { kind: 'witnessed_crime', tpl: '{S} [attacked] {O}', valence: -70, weight: 75 },
  stole_from: { kind: 'witnessed_crime', tpl: '{S} [stole from] {O}', valence: -50, weight: 60 },
  repaired: { kind: 'deed', tpl: '{S} [repaired] {P}', valence: 50, weight: 40 },
  slew: { kind: 'deed', tpl: '{S} [slew] {D}', valence: 70, weight: 70, communal: true },
  defended: { kind: 'deed', tpl: '{S} [fought off] {D}', valence: 75, weight: 75, communal: true },
  gifted: { kind: 'deed', tpl: '{S} [gave a gift to] {O}', valence: 25, weight: 12 },
  bested: { kind: 'deed', tpl: '{S} [bested] {O} in a duel', valence: 0, weight: 50 },
  weirded: { kind: 'memory', tpl: '{S} [did something deeply odd] in front of {O}', valence: -15, weight: 25 },
  punished: { kind: 'deed', tpl: '{S} [dragged] {O} before the village to be fined', valence: 0, weight: 55 },
  memory: { kind: 'secret', tpl: '{D}', valence: 0, weight: 30, secret: true },
  skims: { kind: 'secret', tpl: '{S} [skimmed coin] from the village treasury', valence: -60, weight: 70, secret: true, communal: true },
  loves: { kind: 'secret', tpl: '{S} [secretly pined for] {O}', valence: 0, weight: 45, secret: true },
  affair_with: { kind: 'secret', tpl: '{S} [began a secret affair with] {O}', valence: -40, weight: 85, secret: true },
  lovers: { kind: 'relationship', tpl: '{S} and {O} [became lovers]', valence: 10, weight: 45 },
  wed: { kind: 'relationship', tpl: '{S} [wed] {O}', valence: 30, weight: 60 },
  feud: { kind: 'relationship', tpl: '{S} [swore a feud against] {O}', valence: -20, weight: 50 },
  friends: { kind: 'relationship', tpl: '{S} and {O} [became fast friends]', valence: 15, weight: 15 },
  confided: { kind: 'relationship', tpl: '{S} [confided a secret to] {O}', valence: 0, weight: 35, secret: true },
  saw_ghost: { kind: 'rumor', tpl: '{S} [saw the ghost of] {O}', valence: 20, weight: 65 },
  kissed: { kind: 'witnessed_scandal', tpl: '{S} [kissed] {O} in front of everyone', valence: -40, weight: 85 },
  humiliated: { kind: 'memory', tpl: '{S} [humiliated] {O} in public', valence: -30, weight: 35 },
  lied_to: { kind: 'memory', tpl: '{S} [lied to] {O}', valence: -35, weight: 40 },
  needs_repair: { kind: 'need', tpl: '{P} [lay in ruins], waiting on a repair', valence: 0, weight: 20 },
  exposed: { kind: 'deed', tpl: '{S} [exposed] {O} before the court', valence: 45, weight: 60 },
  rose_to_chief: { kind: 'deed', tpl: '{S} [rose to Chief] of {D}', valence: 20, weight: 65 },
  tidings: { kind: 'rumor', tpl: 'The road [brought word] that {D}', valence: 0, weight: 45, communal: true },
};

export interface FactSpec {
  verb: FactVerb;
  subject: PersonId;
  object?: PersonId | null;
  place?: PlaceId | null;
  detail?: string | null;
  kind?: FactKind;
  tpl?: string;
  secret?: boolean;
  knowers?: PersonId[];
  /** Knowers who only heard of it (default: every knower counts as first-hand). */
  firsthand?: boolean;
  truth?: boolean;
  sourceId?: PersonId | null;
  supportId?: FactId | null;
  aboutId?: FactId | null;
  valence?: number;
  weight?: number;
  communal?: boolean;
  /** Brought in by a carrier from another town (see `Fact.afar`). */
  afar?: boolean;
  /** Why it happened (see `Fact.cause`, `Fact.causeId`, `Fact.against`). */
  cause?: string;
  causeId?: FactId;
  against?: string;
  since?: string;
  /** Who set it in motion (see `Fact.instigator`, `Fact.instigatorName`). */
  instigator?: PersonId;
  instigatorName?: string;
}

export function addFact(state: SocialState, spec: FactSpec): Fact {
  const info = VERBS[spec.verb];
  const f: Fact = {
    id: state.nextFactId++,
    kind: spec.kind ?? info.kind,
    verb: spec.verb,
    subject: spec.subject,
    object: spec.object ?? null,
    place: spec.place ?? null,
    detail: spec.detail ?? null,
    tpl: spec.tpl ?? info.tpl,
    secret: spec.secret ?? info.secret ?? false,
    knowerIds: new Set<PersonId>(),
    day: state.day,
    truth: spec.truth ?? true,
    sourceId: spec.sourceId ?? null,
    supportId: spec.supportId ?? null,
    aboutId: spec.aboutId ?? null,
    valence: spec.valence ?? info.valence,
    weight: spec.weight ?? info.weight,
    communal: spec.communal ?? info.communal ?? false,
    resolved: false,
  };
  if (spec.afar) f.afar = true;
  if (spec.cause !== undefined && spec.cause !== '') f.cause = spec.cause;
  if (spec.causeId !== undefined) f.causeId = spec.causeId;
  if (spec.against !== undefined) f.against = spec.against;
  if (spec.since !== undefined && spec.since !== '') f.since = spec.since;
  if (spec.instigator !== undefined) f.instigator = spec.instigator;
  if (spec.instigatorName !== undefined && spec.instigatorName !== '') f.instigatorName = spec.instigatorName;
  state.facts.push(f);
  const knowers = spec.knowers ?? [];
  for (let i = 0; i < knowers.length; i++) learnFact(state, knowers[i], f.id, spec.firsthand === false ? knowers[0] : -1);
  return f;
}

/** Facts are kept sorted by id, so lookup is a binary search. */
export function findFact(state: SocialState, id: FactId): Fact | null {
  let lo = 0;
  let hi = state.facts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const f = state.facts[mid];
    if (f.id === id) return f;
    if (f.id < id) lo = mid + 1;
    else hi = mid - 1;
  }
  return null;
}

export function factOf(state: SocialState, id: FactId): Fact {
  const f = findFact(state, id);
  if (!f) throw new Error(`social: no fact ${id}`);
  return f;
}

export function knows(state: SocialState, pid: PersonId, fid: FactId): boolean {
  return person(state, pid).knownFacts.has(fid);
}

export function believes(state: SocialState, pid: PersonId, fid: FactId): boolean {
  const p = person(state, pid);
  return p.knownFacts.has(fid) && !p.disbelieved.has(fid);
}

/** Adds the fact to a person's knowledge. Returns true when it was news to them. */
export function learnFact(state: SocialState, pid: PersonId, fid: FactId, fromId: PersonId): boolean {
  const p = person(state, pid);
  if (!p.alive || p.knownFacts.has(fid)) return false;
  p.knownFacts.add(fid);
  p.unsure.delete(fid);
  p.heardFrom[fid] = fromId;
  factOf(state, fid).knowerIds.add(pid);
  return true;
}

/** The listener heard it and was not convinced. They remember having heard it (and from whom). */
export function noteDoubt(state: SocialState, pid: PersonId, fid: FactId, fromId: PersonId): void {
  const p = person(state, pid);
  if (!p.alive || p.isPlayer || p.knownFacts.has(fid) || p.unsure.has(fid)) return;
  p.unsure.add(fid);
  p.heardFrom[fid] = fromId;
}

/** Sorted list of the facts a person knows (stable order for deterministic iteration). */
export function knownFactsOf(state: SocialState, pid: PersonId): Fact[] {
  const known = person(state, pid).knownFacts;
  const out: Fact[] = [];
  for (let i = 0; i < state.facts.length; i++) if (known.has(state.facts[i].id)) out.push(state.facts[i]);
  return out;
}

export function livingKnowers(state: SocialState, f: Fact): PersonId[] {
  const out: PersonId[] = [];
  for (let i = 0; i < state.people.length; i++) {
    if (state.people[i].alive && f.knowerIds.has(i)) out.push(i);
  }
  return out;
}

export { isCrime } from './crime';

/** The person a claim is really about (the ghost, the accused, ...). */
export function focusOf(f: Fact): PersonId {
  return f.verb === 'saw_ghost' && f.object !== null ? f.object : f.subject;
}

/**
 * Word of the wider world (a famine two days down the road, a tariff). Its `subject` is only
 * whoever first had it in this town: nobody here did it, so nobody is blamed, thanked, shielded
 * or shamed by it.
 */
export function impersonal(f: Fact): boolean {
  return f.verb === 'tidings';
}

export function involves(f: Fact, pid: PersonId): boolean {
  return !impersonal(f) && (f.subject === pid || f.object === pid);
}

// ---------------------------------------------------------------- causes

/** The reason on record behind a fact: another fact of this town, or a clause that reads after "because". */
export type Cause = { factId: FactId; text?: undefined } | { text: string; factId?: undefined };

/**
 * Why a fact came about, as far as the record goes (not as far as any one person knows: see
 * `speak` for who may say it). In order: the fact it names as its cause, the charge a punishment
 * or an exposure was for, the reason it was minted with (or, for a grievance against another
 * town with none, that town's latest offence), and the proof a rumour was told with.
 */
export function causeOf(state: SocialState, f: Fact): Cause | null {
  if (f.causeId !== undefined && findFact(state, f.causeId)) return { factId: f.causeId };
  if ((f.verb === 'punished' || f.verb === 'exposed') && f.aboutId !== null && findFact(state, f.aboutId)) return { factId: f.aboutId };
  if (f.cause !== undefined && f.cause !== '') return { text: f.cause };
  if (f.since !== undefined && f.since !== '') return { text: f.since };
  if (f.kind === 'rumor' && f.supportId !== null && findFact(state, f.supportId)) return { factId: f.supportId };
  return null;
}

/**
 * The drama kinds: the things villagers do to one another out of feeling rather than need. Each
 * is set in motion by somebody, for a reason that somebody knows, so "Why?" about one of these
 * always has an honest answer (see `speak`): the reason, or who to ask for it.
 */
export const WHY_KINDS: readonly FactVerb[] = ['humiliated', 'bested', 'feud', 'confided', 'punished'];

/** The crimes a slanderer invents: as a rumour, such a story is a drama kind too. */
export const SLANDER_VERBS: readonly FactVerb[] = ['stole_from', 'skims'];

/** Is this fact one of the drama kinds (`WHY_KINDS`, or a rumour of a crime a slanderer would invent)? */
export function isWhyKind(f: Fact): boolean {
  if (f.afar) return false;
  return f.kind === 'rumor' ? SLANDER_VERBS.indexOf(f.verb) >= 0 : WHY_KINDS.indexOf(f.verb) >= 0;
}

/**
 * Who set a fact in motion, as far as the record goes. A drama fact with nobody named (an old
 * save, a sentence of the court) falls to whoever did the deed: a rumour's first teller, the one
 * who mocked, swore, confided or fined. A duel with nobody named has no instigator: the winner
 * need not be the one who asked for it.
 */
export function instigatorOf(state: SocialState, f: Fact): PersonId | null {
  if (f.instigator !== undefined) return f.instigator >= 0 && f.instigator < state.people.length ? f.instigator : null;
  if (!isWhyKind(f)) return null;
  if (f.kind === 'rumor') return f.sourceId;
  return f.verb === 'bested' ? null : f.subject;
}

/**
 * What a fact minted from a motive records: the wrong on record when there is one (with the
 * clause kept beside it, for whoever did it to fall back on), else the clause alone.
 */
export function sparkOf(motive: Motive | undefined): { cause?: string; causeId?: FactId } {
  if (motive === undefined) return {};
  return motive.causeId !== undefined ? { cause: motive.cause, causeId: motive.causeId } : { cause: motive.cause };
}

// ---------------------------------------------------------------- rendering

export interface Pov {
  speakerId?: PersonId;
  listenerId?: PersonId;
}

function refName(state: SocialState, id: PersonId, pov: Pov, asObject: boolean, first: boolean): string {
  if (id === pov.speakerId) return asObject ? 'me' : 'I';
  if (id === pov.listenerId) return first ? 'You' : 'you';
  const p = person(state, id);
  // Villagers talking among themselves have no "you" for the player: they are the outsider.
  if (p.isPlayer) return pov.speakerId !== undefined ? (first ? 'The wanderer' : 'the wanderer') : (first ? 'You' : 'you');
  return p.name;
}

/**
 * Renders a fact as sentence parts. People and places become links; the [bracketed] verb
 * phrase becomes the link to the fact itself ("tell me more about that").
 */
export function describeFact(state: SocialState, f: Fact, pov: Pov = {}): Part[] {
  let tpl = f.tpl;
  if (f.subject === pov.speakerId && tpl.indexOf('{S} and {O}') === 0) tpl = '{O} and {S}' + tpl.slice(11);
  const parts: Part[] = [];
  let text = '';
  const flush = () => {
    if (text) parts.push({ t: 'text', text });
    text = '';
  };
  let i = 0;
  while (i < tpl.length) {
    const ch = tpl[i];
    if (ch === '{' && tpl[i + 2] === '}') {
      const tok = tpl[i + 1];
      const first = parts.length === 0 && text === '';
      if (tok === 'S' || (tok === 'O' && f.object !== null)) {
        flush();
        const id = tok === 'S' ? f.subject : (f.object as PersonId);
        parts.push({ t: 'person', id, text: refName(state, id, pov, tok === 'O' && i > 0, first) });
      } else if (tok === 'P' && f.place !== null) {
        flush();
        const nm = placeOf(state, f.place).name;
        parts.push({ t: 'place', id: f.place, text: first ? `The ${nm}` : `the ${nm}` });
      } else if (tok === 'D') {
        text += f.detail ?? 'something';
      } else {
        text += 'someone';
      }
      i += 3;
    } else if (ch === '[') {
      const end = tpl.indexOf(']', i);
      flush();
      parts.push({ t: 'fact', id: f.id, text: tpl.slice(i + 1, end) });
      i = end + 1;
    } else {
      text += ch;
      i++;
    }
  }
  flush();
  // "me's wages" is nobody's grammar.
  for (let k = 0; k + 1 < parts.length; k++) {
    const p = parts[k];
    const next = parts[k + 1];
    if (p.t !== 'person' || next.t !== 'text' || next.text.indexOf("'s") !== 0) continue;
    const own = p.text === 'me' || p.text === 'I' ? 'my' : p.text === 'you' ? 'your' : p.text === 'You' ? 'Your' : null;
    if (own === null) continue;
    parts[k] = { ...p, text: own };
    parts[k + 1] = { ...next, text: next.text.slice(2) };
  }
  return parts;
}

export function partsText(parts: Part[]): string {
  let s = '';
  for (let i = 0; i < parts.length; i++) s += parts[i].text;
  return s;
}

export function factText(state: SocialState, f: Fact, pov: Pov = {}): string {
  return partsText(describeFact(state, f, pov));
}

// ---------------------------------------------------------------- claims

/** Turn a composed claim into a Fact record (reusing an identical earlier claim). */
export function materializeClaim(state: SocialState, speakerId: PersonId, spec: ClaimSpec, supportId: FactId | null, motive?: Motive): Fact {
  const object = spec.object ?? null;
  const place = spec.place ?? null;
  const detail = spec.detail ?? null;
  let real: Fact | null = null;
  for (let i = 0; i < state.facts.length; i++) {
    const f = state.facts[i];
    if (f.verb !== spec.verb || f.subject !== spec.subject || f.object !== object || f.place !== place) continue;
    if (f.truth && f.kind !== 'rumor') real = f;
    if (f.kind === 'rumor' && f.sourceId === speakerId && f.supportId === supportId && f.detail === detail) return f;
  }
  // If the speaker actually knows the real thing, they are simply telling the truth.
  if (real && knows(state, speakerId, real.id) && supportId === null) return real;
  return addFact(state, {
    verb: spec.verb, subject: spec.subject, object, place, detail,
    kind: 'rumor', truth: real !== null && spec.verb !== 'saw_ghost', sourceId: speakerId,
    supportId, secret: false, knowers: [speakerId],
    // Why they told it is their own affair: it is recorded, and never told along with the story.
    ...sparkOf(motive), instigator: speakerId,
  });
}

/** How (as far as the listener knows) the story's inventor could have got hold of fact `s`. */
function knownChannel(state: SocialState, listenerId: PersonId, originId: PersonId, s: Fact): { via: PersonId; confidedId: FactId | null } | null {
  const L = person(state, listenerId);
  let close: PersonId | null = null;
  for (let i = 0; i < state.facts.length; i++) {
    const f = state.facts[i];
    if (!L.knownFacts.has(f.id) || L.disbelieved.has(f.id)) continue;
    if (f.verb === 'confided' && f.aboutId === s.id && f.object === originId) return { via: f.subject, confidedId: f.id };
    if (f.kind === 'relationship' && f.object !== null && close === null) {
      const other = f.subject === originId ? f.object : f.object === originId ? f.subject : -1;
      if (other >= 0 && other !== listenerId && s.knowerIds.has(other) && person(state, other).alive) close = other;
    }
  }
  if (close === null) {
    for (let k = 0; k < state.people.length; k++) {
      if (k === listenerId || k === originId || !s.knowerIds.has(k) || !state.people[k].alive) continue;
      if (hasKin(state, originId, k, 'spouse') || hasKin(state, originId, k, 'sibling') || hasKin(state, originId, k, 'friend')
        || hasKin(state, originId, k, 'parent') || hasKin(state, originId, k, 'child')) { close = k; break; }
    }
  }
  return close === null ? null : { via: close, confidedId: null };
}

/**
 * Would `listener` believe `claim` when `speaker` tells it, optionally bundled with a
 * supporting fact? Pure: changes nothing. The returned reasons are the whole calculation.
 *
 *   1. First-hand knowledge beats any story (it is about me / I saw who really did it).
 *   2. Base plausibility + trust in the speaker - the listener's cunning + emotional stake.
 *   3. Supporting fact: it must be about the same person, the listener must know it to be
 *      true, it is worth more the fewer people ever knew it, and it is worth nothing (or
 *      exposes the lie) if the listener knows how the speaker could otherwise have heard it.
 */
export function verifyClaim(state: SocialState, speakerId: PersonId, listenerId: PersonId, claim: Fact, supportId: FactId | null): Verdict {
  const L = person(state, listenerId);
  const origin = claim.sourceId ?? speakerId;
  const reasons: Reason[] = [];
  let score = 0;
  const add = (label: string, delta: number) => {
    if (delta !== 0) reasons.push({ label, delta });
    score += delta;
  };
  const caught = (label: string, debunkFactId: FactId | null): Verdict => {
    reasons.push({ label, delta: -100 });
    return { believed: false, caught: true, liarId: origin, debunkFactId, score: 0, threshold: BELIEF_THRESHOLD, reasons };
  };

  if (L.disbelieved.has(claim.id)) return caught('Already knows this one is a lie', null);

  if (!claim.truth) {
    if (claim.object === listenerId || (claim.subject === listenerId && claim.verb !== 'saw_ghost')) {
      return caught('It is about them, and it never happened', null);
    }
    for (let i = 0; i < state.facts.length; i++) {
      const k = state.facts[i];
      if (k.id === claim.id || !k.truth || k.verb !== claim.verb || k.subject === claim.subject) continue;
      if (k.object !== claim.object || k.place !== claim.place || !L.knownFacts.has(k.id) || L.disbelieved.has(k.id)) continue;
      if (L.heardFrom[k.id] === -1) return caught(`Saw with their own eyes that ${nameOf(state, k.subject)} did it`, k.id);
      add(`Already heard that ${nameOf(state, k.subject)} did it`, -30);
    }
  }

  const extraordinary = claim.verb === 'saw_ghost';
  add(extraordinary ? 'An extraordinary claim' : 'A plausible story', extraordinary ? -5 : 45);

  const trust = peekTie(state, listenerId, speakerId).trust;
  add(`${trust >= 0 ? 'Trusts' : 'Distrusts'} ${nameIn(state, speakerId)}`, div(trust, extraordinary ? 4 : 2));
  const cunning = L.sliders.cunning;
  add(cunning >= 0 ? 'Skeptical by nature' : 'Guileless by nature', -div(cunning, 4));
  if (L.unsure.has(claim.id) && L.heardFrom[claim.id] !== speakerId) add('Has heard the same from someone else', 12);
  const lies = countMemories(state, listenerId, origin, 'lied_to');
  if (lies > 0) add('Has caught them lying before', -20 * lies);
  if (!extraordinary && (origin === speakerId || person(state, speakerId).heardFrom[claim.id] === -1)) {
    add(claim.afar ? 'Word a carrier brought in' : 'Says they saw it themselves', 10);
    if (L.isGuard && claim.valence <= -40) add('Duty: the watch must take a witness seriously', 10);
  }

  // Emotional stake: people believe what they ache (or dread) to believe.
  const focus = focusOf(claim);
  if (focus !== listenerId && !impersonal(claim)) {
    const tf = peekTie(state, listenerId, focus);
    const fname = nameOf(state, focus);
    if (extraordinary) {
      const ache = div(Math.max(0, tf.affection) + tf.romance, 8);
      add(`Aches to believe it of ${fname}`, ache > 25 ? 25 : ache);
      add(`Dreads ${fname}`, div(tf.fear, 4));
    } else if (claim.valence < 0) {
      if (tf.affection >= 30) add(`Will not hear ill of ${fname}`, -div(tf.affection, 4));
      else if (tf.affection <= -20) add(`Eager to believe the worst of ${fname}`, div(-tf.affection, 4));
    } else if (claim.valence > 0) {
      if (tf.affection >= 30) add(`Glad to hear good of ${fname}`, div(tf.affection, 8));
      else if (tf.affection <= -20) add(`Grudges ${fname} any credit`, div(tf.affection, 6));
    }
  }

  if (supportId !== null) {
    const s = factOf(state, supportId);
    if (!involves(s, focus)) {
      reasons.push({ label: 'The supporting fact has nothing to do with it', delta: 0 });
    } else if (!L.knownFacts.has(s.id)) {
      reasons.push({ label: 'Cannot check the supporting fact: never heard of it', delta: 0 });
    } else if (L.disbelieved.has(s.id)) {
      add('Built on something they hold to be false', -15);
    } else {
      const channel = knownChannel(state, listenerId, origin, s);
      if (channel && channel.confidedId !== null) {
        const via = nameOf(state, channel.via);
        if (extraordinary) return caught(`Knows ${via} told ${nameOf(state, origin)} that secret`, channel.confidedId);
        add(`Knows ${via} told them that secret`, -30);
      } else if (channel) {
        add('The supporting fact is true', 5);
        add(`...but they are close to ${nameOf(state, channel.via)}, who also knows it`, -15);
      } else {
        let others = 0;
        let living = 0;
        for (let k = 0; k < state.people.length; k++) {
          if (k === origin || k === speakerId || !s.knowerIds.has(k)) continue;
          others++;
          if (k !== listenerId && state.people[k].alive) living++;
        }
        if (s.secret && others <= 3) add(`A private truth only ${others} soul${others === 1 ? '' : 's'} ever knew`, 45);
        else if (s.secret && others <= 6) add('A secret only a handful knew', 25);
        else add('True, but common knowledge proves little', 10);
        if (living === 0) add('No one else alive could have told them', 10);
        else if (cunning > 50) add('Wary: someone else alive knows it too', -10);
      }
    }
  }

  return { believed: score >= BELIEF_THRESHOLD, caught: false, liarId: null, debunkFactId: null, score, threshold: BELIEF_THRESHOLD, reasons };
}

// ---------------------------------------------------------------- housekeeping

/** Bounded memory: forget the stalest, least juicy public facts once the graph is full. */
export function pruneFacts(state: SocialState): number {
  if (state.facts.length <= MAX_FACTS) return 0;
  const referenced = new Set<FactId>();
  for (let i = 0; i < state.facts.length; i++) {
    const f = state.facts[i];
    if (f.supportId !== null) referenced.add(f.supportId);
    if (f.aboutId !== null) referenced.add(f.aboutId);
    if (f.causeId !== undefined) referenced.add(f.causeId);
  }
  const candidates: Fact[] = [];
  for (let i = 0; i < state.facts.length; i++) {
    const f = state.facts[i];
    if (state.day - f.day < 12 || referenced.has(f.id)) continue;
    if (f.secret && f.truth) continue;
    if (f.kind === 'need' && !f.resolved) continue;
    // A real crime that was never made good is not forgotten.
    if (f.truth && !f.resolved && isCrime(f)) continue;
    candidates.push(f);
  }
  candidates.sort((a, b) => (a.weight - (state.day - a.day)) - (b.weight - (state.day - b.day)) || a.id - b.id);
  const target = div(MAX_FACTS * 9, 10);
  const drop = new Set<FactId>();
  for (let i = 0; i < candidates.length && state.facts.length - drop.size > target; i++) drop.add(candidates[i].id);
  if (drop.size === 0) return 0;
  state.facts = state.facts.filter((f) => !drop.has(f.id));
  for (let i = 0; i < state.people.length; i++) {
    const p = state.people[i];
    drop.forEach((id) => {
      if (p.knownFacts.delete(id)) delete p.heardFrom[id];
      p.disbelieved.delete(id);
      if (p.unsure.delete(id)) delete p.heardFrom[id];
    });
    p.handled = p.handled.filter((id) => !drop.has(id));
    for (let m = 0; m < p.memories.length; m++) {
      const fid = p.memories[m].factId;
      if (fid !== null && drop.has(fid)) p.memories[m].factId = null;
    }
  }
  return drop.size;
}
