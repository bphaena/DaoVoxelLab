/**
 * What does this villager actually THINK of that one?
 *
 * stanceOf() weighs everything at once (kin, feelings, believed crimes, secret love, death, who
 * is in earshot) and settles on ONE stance before a single word is chosen. voiceStance() then
 * says it as one thought: a line written for that stance in that voice, with the person, the
 * crime, the character trait and the story woven in as clickable parts.
 *
 * Because every word comes from the one stance, a reply cannot call a rival "a neighbor" or
 * trust an embezzler with its purse: there is no second field left to disagree.
 */

import { openCrimeOf } from './crime';
import { believes, describeFact, impersonal, involves } from './facts';
import { div, hash32 } from './rng';
import {
  CRIME_TALK, CROOK_VEILED, SOURCE_LINES, WHERE_LINES, DEFIANT, GRIEF_HELD, HUSH_ALLY, HUSH_CROOK, HUSH_LOVER, HUSH_RIVAL, LOVER_DENIED, PRAISE_NEARBY,
  SECRET_HELD, STANCE_LINES, STORY_LINES, TRAIT_CLAUSES, TRAIT_PLAIN, YOU_LINES, YOU_STORY, type VoiceLines, type YouKind,
} from './stanceLines';
import { hasKin, isBloodKin, nameOf, peekTie, person, placeOf, spouseOf } from './ties';
import { isOpenAir, standingAt, whereKnowledge } from './whereabouts';
import type {
  Fact, Part, PersonId, PlaceId, SliderId, SocialState, StanceDelivery, StanceKind, StanceTone,
} from './types';

export interface PersonStance {
  kind: StanceKind;
  tone: StanceTone;
  delivery: StanceDelivery;
  speakerId: PersonId;
  targetId: PersonId;
  /** The open crime behind a crook stance. */
  crime: Fact | null;
  /** The secret behind a secret_lover / hidden_crush stance, when there is a fact for it. */
  bond: Fact | null;
  /** The bystander who changed how it is said. */
  becauseOf: PersonId | null;
}

const TONE: Record<StanceKind, StanceTone> = {
  crook_rival: 'cold', known_crook: 'cold', crook_kin: 'mixed', sworn_rival: 'cold', bitter: 'cold', wary_acquaintance: 'wary',
  secret_lover: 'warm', sweetheart: 'warm', beloved_spouse: 'warm', strained_spouse: 'mixed', hidden_crush: 'warm',
  trusted_friend: 'warm', strained_friend: 'mixed', blood_kin_warm: 'warm', blood_kin_strained: 'mixed',
  admired_hero: 'warm', warm_acquaintance: 'warm', acquaintance: 'neutral', stranger: 'neutral',
  late_beloved: 'grief', late_neighbor: 'neutral', late_ill: 'cold',
};

// ---------------------------------------------------------------- the evaluator

/** The still-secret fact that two people are lovers, or null (none, or everyone knows by now). */
export function secretBondOf(state: SocialState, a: PersonId, b: PersonId): Fact | null {
  for (let i = state.facts.length - 1; i >= 0; i--) {
    const f = state.facts[i];
    if ((f.verb !== 'lovers' && f.verb !== 'affair_with') || !involves(f, a) || !involves(f, b)) continue;
    if (f.verb === 'affair_with') return f;
    if (!f.secret) return null;
    let living = 0;
    f.knowerIds.forEach((k) => { if (state.people[k].alive) living++; });
    return living <= 5 ? f : null;
  }
  return null;
}

/** Is being with each other something these lovers have to hide? */
function hiddenLove(state: SocialState, a: PersonId, b: PersonId): boolean {
  if (!hasKin(state, a, b, 'lover')) return false;
  const sa = spouseOf(state, a);
  const sb = spouseOf(state, b);
  return (sa !== null && sa !== b) || (sb !== null && sb !== a) || secretBondOf(state, a, b) !== null;
}

/** Would `w` carry an unkind word straight back to `id`? */
export function isAllyOf(state: SocialState, w: PersonId, id: PersonId): boolean {
  return w !== id && (hasKin(state, w, id, 'spouse') || hasKin(state, w, id, 'lover') || hasKin(state, w, id, 'friend') || isBloodKin(state, w, id));
}

/**
 * The bystander who makes it unwise to say `f` out loud, or -1. Nobody airs a damaging or
 * secret story in front of the people in it, or their nearest; `strict` also keeps a secret
 * from anyone who is not already in on it.
 */
export function blockerOf(state: SocialState, f: Fact, bystanders: PersonId[], strict: boolean): PersonId {
  if (impersonal(f)) return -1;
  for (let i = 0; i < bystanders.length; i++) {
    const w = bystanders[i];
    const touchy = f.secret || f.valence < 0;
    if (touchy && (involves(f, w) || isAllyOf(state, w, f.subject) || (f.secret && f.object !== null && isAllyOf(state, w, f.object)))) return w;
    if (strict && f.secret && !person(state, w).knownFacts.has(f.id)) return w;
  }
  return -1;
}

function kindOf(state: SocialState, me: PersonId, them: PersonId, crime: Fact | null): StanceKind {
  const t = peekTie(state, me, them);
  const rival = hasKin(state, me, them, 'rival');
  const spouse = hasKin(state, me, them, 'spouse');
  const lover = hasKin(state, me, them, 'lover');
  const friend = hasKin(state, me, them, 'friend');
  const blood = isBloodKin(state, me, them);
  if (!person(state, them).alive) {
    // Death settles most accounts between people who were anything to each other.
    if (spouse || lover || blood) return 'late_beloved';
    if (rival || crime || t.affection <= -25) return 'late_ill';
    return friend || t.affection >= 40 ? 'late_beloved' : 'late_neighbor';
  }
  // A hidden love is hidden first, whatever else is true of them.
  if (lover && hiddenLove(state, me, them)) return 'secret_lover';
  if (crime) return spouse || lover || blood ? 'crook_kin' : rival ? 'crook_rival' : 'known_crook';
  if (spouse) return !rival && t.affection >= 25 && t.trust >= -10 && t.awkwardness < 60 ? 'beloved_spouse' : 'strained_spouse';
  if (lover) return 'sweetheart';
  if (blood) return !rival && t.affection >= 20 && t.trust >= -10 ? 'blood_kin_warm' : 'blood_kin_strained';
  if (rival) return 'sworn_rival';
  if (friend) return t.affection >= 20 && t.trust >= 0 && t.awkwardness < 40 ? 'trusted_friend' : 'strained_friend';
  if (t.affection <= -35 || t.trust <= -45) return 'bitter';
  if (t.romance >= 40 && t.affection > 0) return 'hidden_crush';
  if (t.affection <= -10 || t.trust <= -15 || t.fear >= 40 || t.awkwardness >= 40) return 'wary_acquaintance';
  if (t.respect >= 50) return 'admired_hero';
  if (t.lastDay < 0 || (t.affection === 0 && t.trust === 0 && t.respect === 0)) return 'stranger';
  return t.affection >= 20 ? 'warm_acquaintance' : 'acquaintance';
}

/** Everything `speakerId` makes of `targetId`, given who (`witnesses`) is close enough to hear. Pure. */
export function stanceOf(state: SocialState, speakerId: PersonId, targetId: PersonId, witnesses: PersonId[] = []): PersonStance {
  const crime = openCrimeOf(state, speakerId, targetId);
  const kind = kindOf(state, speakerId, targetId, crime);
  const s: PersonStance = {
    kind, tone: TONE[kind], delivery: 'open', speakerId, targetId,
    crime: kind === 'crook_rival' || kind === 'known_crook' || kind === 'crook_kin' ? crime : null, bond: null, becauseOf: null,
  };
  const near = witnesses.indexOf(targetId) >= 0;
  if (near) s.becauseOf = targetId;
  if (kind === 'secret_lover' || kind === 'hidden_crush') {
    if (kind === 'secret_lover') s.bond = secretBondOf(state, speakerId, targetId);
    else {
      for (let i = 0; i < state.facts.length; i++) {
        const f = state.facts[i];
        if (f.verb === 'loves' && f.subject === speakerId && f.object === targetId && believes(state, speakerId, f.id)) s.bond = f;
      }
    }
    if (witnesses.length > 0) { s.delivery = 'hushed'; if (!near) s.becauseOf = witnesses[0]; }
    return s;
  }
  if (kind === 'late_beloved' && witnesses.length > 0 && hiddenLove(state, speakerId, targetId)) {
    // A grief nobody was ever meant to know the reason for.
    s.delivery = 'hushed';
    s.becauseOf = witnesses[0];
    return s;
  }
  if (s.crime) {
    if (near) { s.delivery = 'hushed'; return s; }
    for (let i = 0; i < witnesses.length; i++) {
      if (isAllyOf(state, witnesses[i], targetId)) { s.delivery = 'hushed'; s.becauseOf = witnesses[i]; return s; }
    }
    const w = blockerOf(state, s.crime, witnesses, true);
    if (w >= 0) { s.delivery = 'veiled'; s.becauseOf = w; }
    return s;
  }
  if (!near) return s;
  if (kind === 'sworn_rival' || kind === 'bitter') {
    const me = person(state, speakerId);
    s.delivery = me.sliders.boldness >= 35 && peekTie(state, speakerId, targetId).fear < 40 ? 'defiant' : 'hushed';
  } else if (s.tone === 'wary' || s.tone === 'mixed') s.delivery = 'hushed';
  else if (s.tone === 'warm') s.delivery = 'teasing';
  return s;
}

// ---------------------------------------------------------------- the renderer

const PRONOUNS = {
  m: { he: 'he', him: 'him', his: 'his', himself: 'himself', hes: "he's" },
  f: { he: 'she', him: 'her', his: 'her', himself: 'herself', hes: "she's" },
  x: { he: 'they', him: 'them', his: 'their', himself: 'themselves', hes: "they're" },
};

interface Slots {
  state: SocialState;
  speakerId: PersonId;
  listenerId: PersonId;
  aboutId: PersonId;
  /** What [bracketed] words link to. */
  link: Fact | null;
  crime: Fact | null;
  story: Part[] | null;
  bystander: PersonId | null;
  fond: boolean;
  salt: number;
  /** Who told them (only for "how do you know that?"). */
  source?: Part | null;
  fact?: Fact;
  /** The place a "where are they?" answer names ({p1}, {P1}). */
  p1?: PlaceId;
}

const tx = (text: string): Part => ({ t: 'text', text });

function upper(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Capitalise a clause that may open with a slot or a link. */
function upperClause(s: string): string {
  if (s.charAt(0) === '[') return '[' + upperClause(s.slice(1));
  if (s.charAt(0) === '{') return '{' + upper(s.slice(1));
  return upper(s);
}

function pick<T>(list: readonly T[], salt: number, k: number): T {
  return list[hash32(salt, k, list.length) % list.length];
}

/** The trait of theirs that THIS speaker would notice: strong in them, or unlike the speaker. */
function traitClause(q: Slots): string {
  const X = person(q.state, q.aboutId).sliders;
  const me = person(q.state, q.speakerId).sliders;
  const ids: SliderId[] = ['greed', 'honor', 'boldness', 'warmth', 'cunning'];
  let a: SliderId | null = null;
  let b: SliderId | null = null;
  let sa = 0;
  let sb = 0;
  for (let i = 0; i < ids.length; i++) {
    const v = X[ids[i]];
    if (Math.abs(v) < 25) continue;
    const s = Math.abs(v) * 2 + Math.abs(v - me[ids[i]]);
    if (s > sa) { b = a; sb = sa; a = ids[i]; sa = s; } else if (s > sb) { b = ids[i]; sb = s; }
  }
  const side = q.fond ? 0 : 1;
  if (a === null) return pick(TRAIT_PLAIN[side], q.salt, 11);
  const id = b !== null && sb * 3 >= sa * 2 && hash32(q.speakerId, q.aboutId, q.salt) % 3 === 0 ? b : a;
  return pick(TRAIT_CLAUSES[id][X[id] > 0 ? 'high' : 'low'][side], q.salt, 13);
}

/** `f` as a clause about `aboutId`, who has just been named: "he bested Lin Fu in a duel". */
export function clauseAbout(state: SocialState, f: Fact, aboutId: PersonId, speakerId: PersonId, listenerId: PersonId): Part[] {
  const parts = describeFact(state, f, { speakerId, listenerId });
  const pro = PRONOUNS[person(state, aboutId).sex];
  const out: Part[] = [];
  let named = false;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (p.t === 'person' && p.id === aboutId && aboutId !== listenerId && !named) {
      named = true;
      const next = parts[i + 1];
      const owns = next !== undefined && next.t === 'text' && next.text.indexOf("'s") === 0;
      if (owns) parts[i + 1] = { ...next, text: next.text.slice(2) };
      // A pronoun, unless the sentence opens with someone else it could be mistaken for.
      const subject = i === 0 || (i <= 2 && f.tpl.indexOf('{S} and {O}') === 0);
      out.push({ ...p, text: owns ? pro.his : subject ? pro.he : pro.him });
    } else if (i === 0 && p.t !== 'fact' && (p.text === 'You' || p.text.indexOf('The ') === 0)) {
      out.push({ ...p, text: p.text.charAt(0).toLowerCase() + p.text.slice(1) });
    } else out.push(p);
  }
  return out;
}

function placePart(state: SocialState, id: string): Part {
  return { t: 'place', id, text: `the ${placeOf(state, id).name}` };
}

function whenOf(state: SocialState, f: Fact | undefined): string {
  const n = f ? state.day - f.day : 0;
  return n <= 0 ? 'today' : n === 1 ? 'yesterday' : n < 14 ? `${n} days ago` : n < 45 ? 'some weeks ago' : 'a good while ago';
}

/** Fill every slot of one line. */
export function renderLine(line: string, q: Slots): Part[] {
  const talk = q.crime ? CRIME_TALK[q.crime.verb] : undefined;
  let s = line;
  const swap = (slot: string, make: () => string): void => {
    const cap = '{' + upper(slot) + '}';
    const low = '{' + slot + '}';
    if (s.indexOf(low) < 0 && s.indexOf(cap) < 0) return;
    const v = make();
    s = s.split(low).join(v).split(cap).join(upperClause(v));
  };
  swap('deed', () => (talk ? pick(talk.deed, q.salt, 47) : '[did wrong]'));
  swap('trait', () => traitClause(q));
  swap('tell', () => (talk ? pick(talk.tell, q.salt, 17) : '{he} [crossed a line]'));
  const advice = (mine: boolean): string => {
    const w = talk ? pick(talk.warn, q.salt, 19) : 'keep {my} distance';
    return w.split('{my}').join(mine ? 'my' : 'your').split('{I}').join(mine ? 'I' : 'you').split('{am}').join(mine ? 'am' : 'are')
      .split('{us}').join(mine ? 'us' : 'you');
  };
  swap('warnI', () => advice(true));
  swap('warn', () => advice(false));
  swap('deedpp', () => (talk ? talk.pp : '[done wrong]'));

  const pro = PRONOUNS[person(q.state, q.aboutId).sex];
  const many = person(q.state, q.aboutId).sex === 'x';
  const out: Part[] = [];
  let text = '';
  let linked = false;
  const flush = (): void => {
    if (text !== '') out.push(linked && q.link ? { t: 'fact', id: q.link.id, text } : tx(text));
    text = '';
  };
  const push = (parts: Part[], cap: boolean): void => {
    flush();
    for (let i = 0; i < parts.length; i++) out.push(i === 0 && cap ? { ...parts[i], text: upper(parts[i].text) } : parts[i]);
  };
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '[' || ch === ']') { flush(); linked = ch === '['; i++; continue; }
    if (ch !== '{') { text += ch; i++; continue; }
    const end = s.indexOf('}', i);
    const slot = s.slice(i + 1, end);
    i = end + 1;
    switch (slot) {
      case 'n': push([{ t: 'person', id: q.aboutId, text: nameOf(q.state, q.aboutId) }], false); break;
      case 'w': push(q.bystander === null ? [tx('someone')] : [{ t: 'person', id: q.bystander, text: person(q.state, q.bystander).isPlayer ? 'the wanderer' : nameOf(q.state, q.bystander) }], false); break;
      case 'fact': case 'Fact': push(q.story ?? [], slot === 'Fact'); break;
      case 'P': if (q.crime && q.crime.place !== null) push([{ t: 'place', id: q.crime.place, text: `the ${placeOf(q.state, q.crime.place).name}` }], false); else text += 'it'; break;
      case 'O':
        if (q.crime && q.crime.object !== null) {
          const o = q.crime.object;
          push([{ t: 'person', id: o, text: o === q.speakerId ? 'me' : o === q.listenerId ? 'you' : nameOf(q.state, o) }], false);
        } else text += 'someone';
        break;
      case 'src': if (q.source) push([q.source], false); break;
      case 'when': text += whenOf(q.state, q.fact); break;
      case 'work': push([placePart(q.state, person(q.state, q.aboutId).work)], false); break;
      case 'Work': push([placePart(q.state, person(q.state, q.aboutId).work)], true); break;
      case 'home': push([placePart(q.state, person(q.state, q.aboutId).home)], false); break;
      case 'Home': push([placePart(q.state, person(q.state, q.aboutId).home)], true); break;
      case 'p1': case 'P1': if (q.p1 !== undefined) push([placePart(q.state, q.p1)], slot === 'P1'); else text += 'somewhere'; break;
      case 'he': case 'him': case 'his': case 'himself': case 'hes': text += pro[slot]; break;
      case 'He': case 'Him': case 'His': case 'Hes': text += upper(pro[slot.toLowerCase() as 'he']); break;
      case 's': text += many ? '' : 's'; break;
      case 'es': text += many ? '' : 'es'; break;
      case 'is': text += many ? 'are' : 'is'; break;
      case 'is2': text += many ? "'re" : "'s"; break;
      case 'was': text += many ? 'were' : 'was'; break;
      case 'has': text += many ? 'have' : 'has'; break;
      default: throw new Error(`social: unknown slot {${slot}}`);
    }
  }
  flush();
  return out;
}

/** Sentences in a line (slots never contain a full stop). */
export function sentencesIn(line: string): number {
  const m = line.match(/[.!?]+["']?(?=\s|$)/g);
  return m ? m.length : 0;
}

/** Pick line number `turn`, honouring what the question was after and leaving room for a story when there is one. */
function choose(pool: VoiceLines, q: Slots, aspect: string, room: boolean, turn: number): string {
  const all = pool[person(q.state, q.speakerId).voice];
  let set: readonly string[] = all;
  const narrow = (ok: (l: string) => boolean): void => {
    const next = set.filter(ok);
    if (next.length > 0) set = next;
  };
  if (room) narrow((l) => sentencesIn(l) <= 1);
  if (aspect === 'like') narrow((l) => l.toLowerCase().indexOf('{trait}') >= 0);
  return set[turn % set.length];
}

export interface VoicedStance {
  parts: Part[];
  tone: StanceTone;
}

export interface VoiceOptions {
  /** 'general' | 'like' | 'to_you'. */
  aspect: string;
  salt: number;
  /** A fact to weave in as the second sentence. */
  story: Fact | null;
  /** They are sitting on something and will not say it to this asker. */
  holding: boolean;
}

/** Which kind of story this fact makes, told by someone with this stance. Null = it does not fit the thought. */
export function storyFit(state: SocialState, s: PersonStance, f: Fact): keyof typeof STORY_LINES | null {
  const X = s.targetId;
  if (f.verb === 'friends' || f.verb === 'confided' || f.kind === 'need') return null;
  if ((f.verb === 'lovers' || f.verb === 'wed' || f.verb === 'affair_with' || f.verb === 'loves') && involves(f, s.speakerId)) return null;
  if (s.tone === 'grief') return f.valence < 0 && f.subject === X ? null : 'grief';
  const did = f.subject === X;
  const worse = did ? f.valence < 0 : f.valence < 0 || f.verb === 'bested' || f.verb === 'punished';
  if (s.tone === 'cold') {
    if (s.kind === 'late_ill') return null;
    if (f.subject === s.speakerId) return f.verb === 'humiliated' || f.verb === 'bested' || f.verb === 'punished' ? 'brag' : null;
    if (did) return f.valence < 0 || (f.verb === 'bested' && f.object === s.speakerId) ? 'ill' : null;
    // They came off worse: a small, mean pleasure (unless the speaker was the one who did it wrong).
    return worse && f.verb !== 'affair_with' && f.verb !== 'kissed' ? 'gloat' : null;
  }
  if (s.tone === 'warm') {
    if (did) return f.valence > 0 && f.verb !== 'saw_ghost' ? (f.verb === 'wed' || f.verb === 'lovers' ? 'plain' : 'good') : f.valence === 0 ? 'plain' : null;
    if (f.verb === 'punished') return null;
    return f.verb === 'kissed' || f.verb === 'affair_with' ? null : worse ? (f.subject === s.speakerId ? null : 'pity') : 'plain';
  }
  return did && f.valence <= -30 ? 'ill' : 'plain';
}

/** One stance, one voice, one thought. */
export function voiceStance(state: SocialState, s: PersonStance, listenerId: PersonId, o: VoiceOptions): VoicedStance {
  const q: Slots = {
    state, speakerId: s.speakerId, listenerId, aboutId: s.targetId, link: s.crime ?? s.bond, crime: s.crime, story: null,
    bystander: s.becauseOf, fond: s.tone === 'warm' || s.tone === 'neutral' || s.tone === 'grief', salt: hash32(o.salt, s.speakerId, s.targetId),
  };
  const say = (pool: VoiceLines): VoicedStance => ({ parts: renderLine(choose(pool, q, o.aspect, false, o.salt), q), tone: s.tone });
  const love = s.kind === 'secret_lover' || s.kind === 'hidden_crush' || s.kind === 'late_beloved';
  switch (s.delivery) {
    case 'hushed':
      if (love) return say(HUSH_LOVER);
      if (s.becauseOf !== s.targetId) return say(HUSH_ALLY);
      return say(s.kind === 'sworn_rival' || s.kind === 'bitter' ? HUSH_RIVAL : HUSH_CROOK);
    case 'defiant': return say(DEFIANT);
    case 'teasing': return say(PRAISE_NEARBY);
    case 'denied': return say(LOVER_DENIED);
    case 'veiled': return say(CROOK_VEILED);
    default: break;
  }
  if (o.holding && s.tone === 'grief') return say(GRIEF_HELD);
  if (o.holding && (s.tone === 'neutral' || s.tone === 'wary' || s.kind === 'warm_acquaintance')) return say(SECRET_HELD);
  const fit = o.story ? storyFit(state, s, o.story) : null;
  const parts = renderLine(choose(STANCE_LINES[s.kind], q, o.aspect, fit !== null, o.salt), q);
  if (o.story && fit !== null) {
    q.story = clauseAbout(state, o.story, s.targetId, s.speakerId, listenerId);
    parts.push(tx(' '));
    const more = renderLine(pick(STORY_LINES[fit][person(state, s.speakerId).voice], q.salt, 29), q);
    for (let i = 0; i < more.length; i++) parts.push(more[i]);
  }
  return { parts, tone: s.tone };
}

// ---------------------------------------------------------------- "What do you make of me?"

const YOU_TONE: Record<YouKind, StanceTone> = {
  crook: 'cold', hostile: 'cold', wary: 'wary', neutral: 'neutral', warm: 'warm', dear: 'warm', smitten: 'warm', hushed: 'warm',
};

/** The stance toward the very person asking, in the second person. `story` = something they did (sign gives its flavour). */
export function voiceYou(state: SocialState, s: PersonStance, o: { salt: number; story: Part[] | null; storyGood: boolean }): VoicedStance {
  const t = peekTie(state, s.speakerId, s.targetId);
  let kind: YouKind;
  if (s.kind === 'secret_lover' || s.kind === 'hidden_crush') kind = s.delivery === 'hushed' ? 'hushed' : 'smitten';
  else if (s.crime) kind = 'crook';
  else if (s.kind === 'sweetheart') kind = 'smitten';
  else if (s.tone === 'cold') kind = 'hostile';
  else if (s.tone === 'wary' || s.tone === 'mixed') kind = 'wary';
  else if (s.kind === 'beloved_spouse' || s.kind === 'trusted_friend' || s.kind === 'blood_kin_warm' || t.affection >= 55) kind = 'dear';
  else kind = t.affection >= 20 || t.trust >= 25 ? 'warm' : 'neutral';
  const q: Slots = {
    state, speakerId: s.speakerId, listenerId: s.targetId, aboutId: s.targetId, link: s.crime, crime: s.crime, story: o.story,
    bystander: null, fond: true, salt: hash32(o.salt, s.speakerId, 5),
  };
  const cold = kind === 'hostile' || kind === 'wary';
  const useStory = o.story !== null && kind !== 'hushed' && kind !== 'crook' && kind !== 'smitten' && o.storyGood !== cold;
  const parts = renderLine(choose(YOU_LINES[kind], q, 'general', useStory, o.salt), q);
  if (useStory) {
    parts.push(tx(' '));
    for (const p of renderLine(pick(YOU_STORY[cold ? 'ill' : 'good'][person(state, s.speakerId).voice], q.salt, 31), q)) parts.push(p);
  }
  return { parts, tone: YOU_TONE[kind] };
}

// ---------------------------------------------------------------- where they are, how it is known, what else

function plainSlots(state: SocialState, speakerId: PersonId, aboutId: PersonId, salt: number): Slots {
  return { state, speakerId, listenerId: -1, aboutId, link: null, crime: null, story: null, bystander: null, fond: true, salt };
}

/**
 * "Where is X?" What the speaker can honestly say (whereabouts.ts), in their own voice: never the
 * place they are standing in unless X is there, and "I saw them leave" only from one who did.
 */
export function voiceWhere(state: SocialState, speakerId: PersonId, aboutId: PersonId, salt: number): Part[] {
  const w = whereKnowledge(state, speakerId, aboutId);
  const X = person(state, aboutId);
  const q = plainSlots(state, speakerId, aboutId, salt);
  let key: keyof typeof WHERE_LINES;
  if (w.k === 'dead') key = 'dead';
  else if (w.k === 'here') key = isOpenAir(state, standingAt(state, speakerId)) ? 'here_out' : 'here_in';
  else if (w.k === 'saw_leave') {
    key = w.said === null ? 'left_unsaid' : 'saw_leave';
    if (w.said !== null) q.p1 = w.said;
  } else if (w.k === 'absent_here') {
    key = w.tryPlace === null ? 'absent_lost' : 'absent_here';
    if (w.tryPlace !== null) q.p1 = w.tryPlace;
  } else if (w.k === 'road') key = 'road';
  else if (w.later !== null) key = w.now === X.work ? 'two' : 'two_eve';
  else if (X.work === X.home) key = 'one';
  else {
    key = 'now_only';
    q.p1 = w.now;
  }
  return renderLine(pick(WHERE_LINES[key][person(state, speakerId).voice], salt, 37), q);
}

/** "How do you know that?": first-hand, from someone, or not true at all. */
export function voiceSource(state: SocialState, speakerId: PersonId, f: Fact, how: 'saw' | 'heard' | 'lie', source: Part | null, salt: number): Part[] {
  const mine = f.subject === speakerId && !impersonal(f);
  const q = { ...plainSlots(state, speakerId, f.subject, salt), source, fact: f };
  return renderLine(pick(SOURCE_LINES[mine && how === 'saw' ? 'mine' : how][person(state, speakerId).voice], salt, 41), q);
}

/** One more story as a sentence of its own, with a leading space. */
export function voiceMore(state: SocialState, speakerId: PersonId, story: Part[], salt: number): Part[] {
  const q = { ...plainSlots(state, speakerId, speakerId, salt), story };
  return [tx(' '), ...renderLine(pick(STORY_LINES.plain[person(state, speakerId).voice], salt, 43), q)];
}

/** Rank for choosing which story to tell: news first, then what touched the speaker, then sheer weight. */
export function storyScore(state: SocialState, f: Fact, speakerId: PersonId, listenerId: PersonId): number {
  return f.weight + (person(state, listenerId).knownFacts.has(f.id) ? 0 : 60) + (involves(f, speakerId) ? 25 : 0) - Math.min(60, div(state.day - f.day, 2));
}
