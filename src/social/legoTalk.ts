/**
 * Lego dialogue: ONE two-way pipe.
 *
 *   speak(state, fromId, toId, block) -> Reply
 *
 * The same function serves Player -> NPC and NPC -> NPC. A block is [Verb] + [Target / Fact /
 * Tone]; the reply is a short voiced line whose people, places and facts are clickable links,
 * plus outcome badges and the arithmetic behind them. There are no conversation trees.
 */

import {
  addFact, believes, causeOf, describeFact, factOf, factText, findFact, focusOf, impersonal, instigatorOf, involves, isCrime, isWhyKind,
  knownFactsOf, knows, learnFact, livingKnowers, materializeClaim, partsText, sparkOf, type Cause,
} from './facts';
import { clauseOf, inMouth, whoIn } from './reasons';
import { actOnCrime, canReopen, debunk, makeLovers, makePeace, makeRivals, onLearn, tellFact, wed } from './react';
import { clamp, div, hash32, rngInt } from './rng';
import {
  adjustTie, attractionOk, badgeOf, badgeText, committedElsewhere, emit, hasKin, isBloodKin, kinKinds, log, moveCoins,
  nameOf, overhearers, peekTie, person, placeOf, rapport, recalls, remember, shiftMood, spouseOf,
} from './ties';
import type {
  Badge, Block, ChronicleEntry, ClaimSpec, Composer, EscalateMove, Fact, FactId, FlatterTarget, FlatterTone, KinKind,
  Motive, MockTarget, OfferWhat, Part, Person, PersonId, PlaceId, Reason, Reply, RequestWhat, SliderId, SocialState,
  RelevantOption, SpeakCtx, Suggestion, Suggestions, TieDelta, Topic, VoiceId,
} from './types';
import { DAY_LINES, FLATTER_FRAGMENT, MOCK_FRAGMENT, MOCK_NOUN, MOVE_PHRASE, inTownWords, roleClassOf, say, wantLine, type LineKey } from './voices';
import { blockerOf, stanceOf, storyFit, storyScore, voiceMore, voiceSource, voiceStance, voiceWhere, voiceYou } from './stance';
import { concernKey, concernsOf, hasAired, markAired, waryOf, type Concern } from './context';

// ---------------------------------------------------------------- small helpers

const tx = (text: string): Part => ({ t: 'text', text });

interface Turn {
  state: SocialState;
  fromId: PersonId;
  toId: PersonId;
  from: Person;
  to: Person;
  witnesses: PersonId[];
  salt: number;
  r: Reply;
  /** What moved the speaker to it, when an NPC is playing a card (`SpeakCtx.motive`). */
  motive?: Motive;
}

/**
 * Why the speaker did what this turn records. A villager with no card in hand acts on the bad
 * blood that is plainly there; the wanderer's reasons are their own, and none is put on record.
 */
function sparkFor(T: Turn): Motive | undefined {
  if (T.motive !== undefined || T.from.isPlayer) return T.motive;
  return { cause: clauseOf('bad_blood', whoIn(T.state, T.fromId), whoIn(T.state, T.toId)) };
}

/** Why the listener tells the asker a thing in reply: they were asked. */
function askedFor(T: Turn): Motive | undefined {
  if (T.to.isPlayer) return undefined;
  return { cause: clauseOf('asked', whoIn(T.state, T.toId), whoIn(T.state, T.fromId)) };
}

/** What this person is after, worded from where they stand (the Chief never envies "the Elder"). */
function wantOf(p: Person, salt: number): string {
  if (p.wants.length === 0) return 'Nothing I lack.';
  return wantLine(roleClassOf(p.role, p.isGuard), p.wants[salt % p.wants.length]);
}

function pLink(T: Turn, id: PersonId, first = false): Part {
  const p = person(T.state, id);
  let text = p.name;
  if (id === T.fromId) text = first ? 'You' : 'you';
  else if (id === T.toId) text = 'I';
  return { t: 'person', id, text };
}

function placeLink(T: Turn, id: PlaceId): Part {
  return { t: 'place', id, text: `the ${placeOf(T.state, id).name}` };
}

/** The listener speaks, in their own voice. */
function voiced(T: Turn, key: LineKey, x?: string): Part {
  return tx(say(T.to.voice, key, T.salt, x));
}

function apply(T: Turn, delta: TieDelta): TieDelta {
  return adjustTie(T.state, T.toId, T.fromId, delta);
}

function badge(T: Turn, label: string, applied: TieDelta, tone: Badge['tone']): void {
  T.r.badges.push(badgeOf(label, applied, tone));
}

function note(T: Turn, label: string, delta: number): void {
  T.r.reasons.push({ label, delta });
}

function invalid(T: Turn, why: string): void {
  T.r.outcome = 'invalid';
  T.r.parts = [tx(why)];
  T.r.summary = why;
}

function hasTrait(p: Person, t: string): boolean {
  return p.traits.indexOf(t as never) >= 0;
}

function did(T: Turn, card: string, withinDays: number): boolean {
  const rec = T.from.recent;
  for (let i = rec.length - 1; i >= 0; i--) {
    if (rec[i].card === card && rec[i].targetId === T.toId && T.state.day - rec[i].day <= withinDays) return true;
  }
  return false;
}

// ---------------------------------------------------------------- what an NPC will share

export interface ShareGate {
  ok: boolean;
  need: number;
  has: number;
}

/** Will `ownerId` tell `askerId` this fact? Secrets need trust; the numbers are shown on refusal. */
export function shareGate(state: SocialState, ownerId: PersonId, askerId: PersonId, f: Fact): ShareGate {
  const owner = person(state, ownerId);
  const has = peekTie(state, ownerId, askerId).trust;
  // Ordinary news is withheld from someone they are angry with; the hole in their own roof is not.
  let need = f.kind === 'need' ? -60 : -30;
  const ownLie = !f.truth && f.sourceId === ownerId;
  if (f.secret && !ownLie) {
    need = 30 - div(owner.sliders.warmth, 10) - (hasTrait(owner, 'gossip') ? 15 : 0) + (owner.sliders.honor > 50 ? 10 : 0);
    if (involves(f, ownerId) && f.valence < 0) need += 40;
    else if (f.valence < 0 && peekTie(state, ownerId, focusOf(f)).affection >= 40) need += 20;
    if (f.verb === 'confided' && f.subject === ownerId) need += 30;
    if (f.verb === 'loves' && f.subject === ownerId) need += 15;
  }
  const holds = ownLie || believes(state, ownerId, f.id);
  return { ok: holds && has >= need, need, has };
}

interface SharePick {
  fact: Fact | null;
  guarded: { fact: Fact; gate: ShareGate } | null;
}

function pickShare(T: Turn, filter: (f: Fact) => boolean): SharePick {
  const { state, toId, fromId } = T;
  const asker = person(state, fromId);
  let best: Fact | null = null;
  let bestScore = -1;
  let guarded: SharePick['guarded'] = null;
  const known = knownFactsOf(state, toId);
  for (let i = 0; i < known.length; i++) {
    const f = known[i];
    if (asker.knownFacts.has(f.id) || !filter(f)) continue;
    if (f.kind === 'need' && f.resolved) continue;
    const gate = shareGate(state, toId, fromId, f);
    if (!gate.ok) {
      if (believes(state, toId, f.id) && (!guarded || gate.need < guarded.gate.need)) guarded = { fact: f, gate };
      continue;
    }
    const score = f.weight * 2 - (state.day - f.day) + (f.secret ? 30 : 0);
    if (score > bestScore) { bestScore = score; best = f; }
  }
  return { fact: best, guarded: best ? null : guarded };
}

/** Listener shares a fact with the asker (asker learns it, with the usual judging). */
function shareInto(T: Turn, f: Fact, lead: string): void {
  const { state, toId, fromId } = T;
  tellFact(state, toId, fromId, f, null, T.witnesses, askedFor(T));
  T.r.parts.push(tx(lead));
  // "Listen: the wanderer ...", but "You won't believe this! The wanderer ..."
  const parts = factParts(T, f, !/[.!?]\s*$/.test(lead));
  for (let i = 0; i < parts.length; i++) T.r.parts.push(parts[i]);
  T.r.parts.push(tx('.'));
  T.r.badges.push({ label: f.secret ? 'Secret Learned' : 'Learned', deltas: [], tone: 'good' });
  T.r.newFactIds.push(f.id);
}

// ---------------------------------------------------------------- ask_about

/** Badge for "I would say more, but not to you". */
function guardBadge(T: Turn, gate: { need: number; has: number }): void {
  T.r.badges.push({ label: `Guarded (needs Trust ${gate.need}, has ${gate.has})`, deltas: [], tone: 'neutral' });
}

/** The salt behind "which way do they put it": five villagers asked on one day never share a line. */
function takeSalt(T: Turn, id: PersonId): number {
  const { state, toId, fromId, to } = T;
  let rank = 0;
  for (let i = 0; i < toId; i++) if (!state.people[i].isPlayer && state.people[i].voice === to.voice) rank++;
  const key = concernKey('about', fromId, id);
  const again = hasAired(state, toId, key, 0);
  markAired(state, toId, key);
  return hash32(state.seed, id, state.day, 41) % 1000 + rank + (again ? 1 + (T.salt % 7) : 0);
}

/** "What do you make of me?" */
function askAboutMe(T: Turn): void {
  const { state, toId, fromId, r } = T;
  const s = stanceOf(state, toId, fromId, T.witnesses);
  if (s.crime) {
    // Not an accusation to make in company, nor one to hand to someone who does not know it is being said.
    const heard = T.from.knownFacts.has(s.crime.id);
    if (s.delivery !== 'open' || (!heard && !airFact(T, s.crime))) { s.crime = null; s.tone = 'wary'; }
  }
  let story: Part[] | null = null;
  let good = false;
  const mem = T.to.memories;
  for (let i = mem.length - 1; i >= 0 && !story; i--) {
    if (mem[i].aboutId !== fromId || mem[i].feeling === 0) continue;
    const f = mem[i].factId !== null ? findFact(state, mem[i].factId as FactId) : null;
    if (f && ((f.secret && T.witnesses.length > 0) || !believes(state, toId, f.id))) continue;
    good = mem[i].feeling > 0;
    if (f) story = factParts(T, f, true);
    else if (mem[i].text.indexOf(T.from.name) === 0) story = [tx('you' + mem[i].text.slice(T.from.name.length))];
  }
  const v = voiceYou(state, s, { salt: takeSalt(T, fromId), story, storyGood: good });
  for (const p of v.parts) r.parts.push(p);
  r.stance = { kind: s.kind, tone: v.tone, delivery: s.delivery };
  r.outcome = 'answered';
}

/**
 * "Tell me about X." One stance is worked out first (stance.ts); everything said, and everything
 * held back, follows from it.
 */
function askPerson(T: Turn, id: PersonId, aspect: string): void {
  const { state, toId, fromId, r } = T;
  if (id === fromId) { askAboutMe(T); return; }
  if (aspect === 'where') {
    for (const p of voiceWhere(state, toId, id, T.salt)) r.parts.push(p);
    r.outcome = 'answered';
    return;
  }
  const s = stanceOf(state, toId, id, T.witnesses);
  const love = s.kind === 'secret_lover' || s.kind === 'hidden_crush';
  let story: Fact | null = null;
  let holding = false;
  r.outcome = 'answered';

  if (s.delivery === 'open' && (s.crime || love)) {
    // The heart of the matter is a fact: will they tell THIS person?
    const f = s.crime ?? s.bond;
    const betrays = love && (hasKin(state, fromId, toId, 'spouse') || hasKin(state, fromId, id, 'spouse'));
    const gate: ShareGate = f
      ? shareGate(state, toId, fromId, f)
      : { ok: peekTie(state, toId, fromId).trust >= 35, need: 35, has: peekTie(state, toId, fromId).trust };
    const inOnIt = f !== null && T.from.knownFacts.has(f.id);
    if (betrays || !(gate.ok || (inOnIt && !love))) {
      s.delivery = love ? 'denied' : 'veiled';
      if (!gate.ok) guardBadge(T, gate);
    } else if (f && !inOnIt) airFact(T, f);
  }
  if ((s.delivery === 'hushed' || s.delivery === 'veiled') && s.becauseOf !== null) {
    r.badges.push({ label: `Guarded: ${nameOf(state, s.becauseOf)} is within earshot`, deltas: [], tone: 'neutral' });
  }
  if (s.delivery !== 'open') {
    if (s.delivery !== 'teasing' && s.delivery !== 'defiant') r.outcome = 'guarded';
  } else if (!love && aspect !== 'to_you' && r.newFactIds.length === 0) {
    const fits = (f: Fact): boolean => involves(f, id) && f.id !== s.crime?.id && storyFit(state, s, f) !== null && blockerOf(state, f, T.witnesses, true) < 0;
    const pick = pickShare(T, fits);
    if (pick.fact) {
      story = pick.fact;
      airFact(T, story);
    } else {
      if (pick.guarded) { holding = true; guardBadge(T, pick.guarded.gate); }
      else if (aspect === 'general' && hash32(T.salt, 7) % 2 === 0) {
        // Nothing new to tell, but a story they both know may still make the point.
        let best = 0;
        const known = knownFactsOf(state, toId);
        for (let i = 0; i < known.length; i++) {
          const f = known[i];
          if (!fits(f) || !believes(state, toId, f.id) || !T.from.knownFacts.has(f.id)) continue;
          const sc = storyScore(state, f, toId, fromId);
          if (sc > best) { best = sc; story = f; }
        }
      }
    }
  }
  const v = voiceStance(state, s, fromId, { aspect, salt: takeSalt(T, id), story, holding });
  for (const p of v.parts) r.parts.push(p);
  r.stance = { kind: s.kind, tone: v.tone, delivery: s.delivery };
}

// ---------------------------------------------------------------- small talk: what matters now

/** A voiced line whose {x} is filled with clickable parts. `fill(mid)` is told if {x} sits mid-sentence. */
function voicedParts(T: Turn, key: LineKey, fill: (mid: boolean) => Part[]): Part[] {
  const line = say(T.to.voice, key, T.salt);
  const at = line.indexOf('{x}');
  if (at < 0) return [tx(line)];
  let end = at;
  while (end > 0 && line[end - 1] === ' ') end--;
  const mid = end > 0 && '.!?'.indexOf(line[end - 1]) < 0;
  const out: Part[] = [];
  if (at > 0) out.push(tx(line.slice(0, at)));
  const x = fill(mid);
  for (let i = 0; i < x.length; i++) out.push(x[i]);
  if (at + 3 < line.length) out.push(tx(line.slice(at + 3)));
  return out;
}

/** The fact as the listener would say it, cased for where it lands in the sentence. */
function factParts(T: Turn, f: Fact, mid: boolean): Part[] {
  const told = describeFact(T.state, f, { speakerId: T.toId, listenerId: T.fromId });
  if (mid && told.length > 0 && (told[0].text === 'You' || told[0].text.indexOf('The ') === 0)) {
    told[0] = { ...told[0], text: told[0].text.charAt(0).toLowerCase() + told[0].text.slice(1) };
  }
  return told;
}

/** The listener speaks of a fact: the asker learns it if it is news, and only if they would be told. */
function airFact(T: Turn, f: Fact): boolean {
  const { state, toId, fromId, r } = T;
  if (T.from.knownFacts.has(f.id)) return true;
  if (!shareGate(state, toId, fromId, f).ok) return false;
  tellFact(state, toId, fromId, f, null, T.witnesses, askedFor(T));
  r.badges.push({ label: f.secret ? 'Secret Learned' : 'Learned', deltas: [], tone: 'good' });
  r.newFactIds.push(f.id);
  state.stats.gossip++;
  return true;
}

/** Lead the reply with one concern. False when it cannot be voiced to this asker after all. */
function leadWith(T: Turn, c: Concern): boolean {
  const { state, toId, r } = T;
  const about = c.aboutId;
  const f = c.factId !== null ? findFact(state, c.factId) : null;
  const who = (): Part[] => (about === null ? [] : [pLink(T, about, true)]);
  switch (c.kind) {
    case 'hush':
    case 'hush_secret': {
      if (about === null) return false;
      for (const p of voicedParts(T, c.kind, who)) r.parts.push(p);
      r.parts.push(tx(' ' + say(T.to.voice, 'aside', T.salt)));
      r.badges.push({ label: `Guarded: ${nameOf(state, about)} is within earshot`, deltas: [], tone: 'neutral' });
      break;
    }
    case 'blame': {
      // An accusation they have only heard second-hand is held in silence, not thrown in a face.
      if (!f || !T.from.knownFacts.has(f.id)) return false;
      for (const p of voicedParts(T, 'vent_blame', (mid) => factParts(T, f, mid))) r.parts.push(p);
      break;
    }
    case 'thanks':
    case 'crisis_bad':
    case 'crisis_good': {
      if (!f || !airFact(T, f)) return false;
      const key: LineKey = c.kind === 'thanks' ? 'vent_thanks' : c.kind;
      for (const p of voicedParts(T, key, (mid) => factParts(T, f, mid))) r.parts.push(p);
      break;
    }
    case 'need': {
      if (!f || f.place === null || !airFact(T, f)) return false;
      const place = f.place;
      const ruin = (mid: boolean): Part[] => [
        { t: 'place', id: place, text: `${mid ? 'the' : 'The'} ${placeOf(state, place).name}` },
        tx(' '),
        { t: 'fact', id: f.id, text: 'still lies in ruins' },
      ];
      for (const p of voicedParts(T, 'drama_need', ruin)) r.parts.push(p);
      break;
    }
    case 'rival': for (const p of voicedParts(T, 'drama_rival', who)) r.parts.push(p); break;
    case 'love': for (const p of voicedParts(T, 'drama_love', who)) r.parts.push(p); break;
    case 'crush': for (const p of voicedParts(T, 'drama_crush', who)) r.parts.push(p); break;
    case 'grief': for (const p of voicedParts(T, 'drama_grief', who)) r.parts.push(p); break;
    case 'smitten': r.parts.push(voiced(T, 'drama_smitten')); break;
  }
  markAired(state, toId, c.key);
  r.lead = c.kind;
  return true;
}

/** Nothing pressing: their mood, and (not every time) what they are after. */
function quietLine(T: Turn): void {
  const { state, toId, fromId, to, r } = T;
  r.parts.push(voiced(T, to.mood >= 25 ? 'quiet_good' : to.mood <= -25 ? 'quiet_low' : 'chat'));
  const key = concernKey('want', fromId, 0);
  if (to.wants.length > 0 && !hasAired(state, toId, key, 2)) {
    r.parts.push(tx(` ${say(to.voice, 'want_lead', T.salt)} ${wantOf(to, hash32(state.day, toId))}`));
    markAired(state, toId, key);
  } else if (to.mood > -25) {
    // Asked again: a beat from inside their own trade, once a day.
    const dayKey = concernKey('day', fromId, 0);
    if (!hasAired(state, toId, dayKey, 0)) {
      const lines = DAY_LINES[roleClassOf(to.role, to.isGuard)];
      r.parts.push(tx(' ' + lines[hash32(state.day, toId, 3) % lines.length]));
      markAired(state, toId, dayKey);
    }
  }
  r.lead = 'quiet';
}

/** "How are you?": lead with what matters right now; fall back to mood only when life is quiet. */
function answerSelf(T: Turn): void {
  const cs = concernsOf(T.state, T.toId, T.fromId, T.witnesses);
  for (let i = 0; i < cs.length; i++) if (leadWith(T, cs[i])) return;
  quietLine(T);
}

/** "Any news?": the same priorities, with gossip where personal drama would otherwise go. */
function answerNews(T: Turn): void {
  const { state, toId, to, r } = T;
  const cs = concernsOf(state, toId, T.fromId, T.witnesses);
  // 1. Someone is listening: say so before anything else.
  for (let i = 0; i < cs.length; i++) {
    if (cs[i].tier === 1 && leadWith(T, cs[i])) { r.outcome = 'guarded'; return; }
  }
  // 2. The crisis everyone is talking about.
  for (let i = 0; i < cs.length; i++) {
    if (cs[i].tier === 2 && leadWith(T, cs[i])) { r.outcome = r.newFactIds.length > 0 ? 'shared' : 'answered'; return; }
  }
  // 3. Gossip: never about someone who can hear it.
  const near = T.witnesses;
  const wary: PersonId[] = [];
  for (let i = 0; i < near.length; i++) if (waryOf(state, toId, near[i]).score > 0) wary.push(near[i]);
  const eavesdropper = (f: Fact): PersonId => {
    if (impersonal(f)) return -1;
    const ids = [f.subject, f.object];
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      if (id === null) continue;
      if (wary.indexOf(id) >= 0 || (f.valence < 0 && near.indexOf(id) >= 0)) return id;
    }
    return -1;
  };
  const base = (f: Fact): boolean => f.kind !== 'need' && !(involves(f, toId) && f.valence < 0);
  const pick = pickShare(T, (f) => base(f) && eavesdropper(f) < 0);
  if (pick.fact) {
    shareInto(T, pick.fact, say(to.voice, 'i_gossip', T.salt) + ' ');
    state.stats.gossip++;
    r.outcome = 'shared';
    r.lead = 'gossip';
    return;
  }
  const held = pickShare(T, (f) => base(f) && eavesdropper(f) >= 0);
  if (held.fact) {
    const who = eavesdropper(held.fact);
    for (const p of voicedParts(T, 'withheld', () => [pLink(T, who, true)])) r.parts.push(p);
    r.badges.push({ label: `Holding back: ${nameOf(state, who)} is within earshot`, deltas: [], tone: 'neutral' });
    r.outcome = 'guarded';
    r.lead = 'withheld';
    return;
  }
  // 4. Their own troubles.
  for (let i = 0; i < cs.length; i++) {
    if (cs[i].tier === 3 && leadWith(T, cs[i])) { r.outcome = 'answered'; return; }
  }
  // 5. A genuinely quiet week.
  if (pick.guarded) {
    // They know something, and say so: it is the trust that is missing, not the news.
    r.parts.push(voiced(T, 'guarded'));
    r.badges.push({ label: `Guarded (needs Trust ${pick.guarded.gate.need}, has ${pick.guarded.gate.has})`, deltas: [], tone: 'neutral' });
    r.outcome = 'guarded';
    r.lead = 'guarded';
    return;
  }
  // Quiet for the listener, or only because they have already said their piece?
  let said = false;
  const all = concernsOf(state, toId, T.fromId, T.witnesses, true);
  for (let i = 0; i < all.length; i++) if (all[i].tier === 2 || all[i].kind === 'need') said = true;
  r.parts.push(voiced(T, said ? 'news_known' : 'news_quiet'));
  r.outcome = 'nothing';
  r.lead = 'quiet';
}

/**
 * What `speakerId` can honestly say when `askerId` asks "Why?" about `f`:
 *  - `fact`: the reason is another fact, and they believe it (told like any other fact);
 *  - `text`: the reason is a clause they can say (one that travels with the fact, or their own
 *    motive for a thing they set in motion);
 *  - `ask`: they know what happened and not what lay behind it, but they know who would;
 *  - `none`: nothing to give, and nobody to send the asker to.
 * `hush`: it is the motive behind a story they themselves put about, kept like any secret.
 */
type WhyPlan =
  | { t: 'none' }
  | { t: 'fact'; fact: Fact; own: string | null; hush: boolean }
  | { t: 'text'; text: string; since: string | null; hush: boolean }
  | { t: 'ask'; id: PersonId }
  | { t: 'ask_afar'; name: string };

const NO_WHY: WhyPlan = { t: 'none' };

function whyPlan(state: SocialState, speakerId: PersonId, askerId: PersonId, f: Fact): WhyPlan {
  const drama = isWhyKind(f);
  const by = drama ? instigatorOf(state, f) : null;
  const mine = by === speakerId;
  const slander = drama && f.kind === 'rumor';
  const hush = slander && mine;
  // Their own motive, for a thing they set in motion (on a fine, it is kept in `since`: the charge is the cause).
  const kept = f.verb === 'punished' ? f.since : f.cause;
  const own = mine && kept !== undefined && kept !== '' ? kept : null;
  // Why a slanderer told the story is theirs alone: to everyone else the story stands on whatever proof came with it.
  let cause: Cause | null;
  if (slander && !mine) cause = f.supportId !== null && findFact(state, f.supportId) ? { factId: f.supportId } : null;
  else cause = causeOf(state, f);
  if (cause !== null && cause.factId === undefined) {
    const since = f.since !== undefined && f.since !== '' && f.since !== cause.text ? f.since : null;
    return { t: 'text', text: cause.text, since, hush };
  }
  if (cause !== null && believes(state, speakerId, cause.factId)) return { t: 'fact', fact: factOf(state, cause.factId), own, hush };
  // They know what happened, not what lay behind it.
  if (mine) return own !== null ? { t: 'text', text: own, since: null, hush } : NO_WHY;
  if (!drama) return f.instigatorName !== undefined && f.instigatorName !== '' && f.cause === undefined ? { t: 'ask_afar', name: f.instigatorName } : NO_WHY;
  // Who would know: the one who set it in motion. A fine is the watch's to explain (who brought the
  // charge is not common knowledge, though the guard knows); a story about someone points at them,
  // or at whoever the speaker had it from.
  const heard = state.people[speakerId].heardFrom[f.id];
  const ask: (PersonId | null | undefined)[] = f.verb === 'punished' ? [f.subject, speakerId === f.subject ? by : null]
    : slander ? [f.subject, heard]
    : [by];
  for (let i = 0; i < ask.length; i++) {
    const id = ask[i];
    if (id === null || id === undefined || id < 0 || id >= state.people.length || id === speakerId || id === askerId) continue;
    if (state.people[id].alive) return { t: 'ask', id };
  }
  // Nobody left to ask: the clause on record is better than a shrug.
  if (!slander && kept !== undefined && kept !== '') return { t: 'text', text: kept, since: null, hush: false };
  return NO_WHY;
}

/**
 * "Why?" after a fact the listener spoke of: the reason on record (`causeOf`), and only as far
 * as the listener knows it. A cause that is itself a fact is told like any other fact: they must
 * believe it, be willing to share it with this asker, and nobody it would hurt may be listening.
 * Whoever set a thing in motion can always say what moved them; anyone else who does not know
 * the reason says who to ask.
 */
function answerWhy(T: Turn, id: FactId): void {
  const { state, toId, fromId, to, r } = T;
  const f = findFact(state, id);
  if (!f || !to.knownFacts.has(f.id)) {
    r.parts.push(voiced(T, 'dontKnow'));
    r.outcome = 'nothing';
    return;
  }
  r.summary = `${T.from.name} asked ${to.name} why: "${factText(state, f)}"`;
  const plan = to.disbelieved.has(f.id) ? NO_WHY : whyPlan(state, toId, fromId, f);
  if (plan.t === 'none') {
    r.parts.push(voiced(T, 'why_unknown'));
    r.outcome = 'nothing';
    return;
  }
  if (plan.t === 'ask' || plan.t === 'ask_afar') {
    const who: Part = plan.t === 'ask' ? pLink(T, plan.id) : tx(plan.name);
    for (const p of voicedParts(T, 'why_ask_actor', () => [who])) r.parts.push(p);
    r.outcome = 'pointed';
    return;
  }
  if (plan.hush) {
    // To say why they told it is to own that they had a reason to: it is kept as a secret is.
    const kept: Fact = { ...f, secret: true, truth: true };
    const ear = blockerOf(state, kept, T.witnesses, true);
    if (ear >= 0) {
      for (const p of voicedParts(T, 'withheld', () => [pLink(T, ear, true)])) r.parts.push(p);
      r.badges.push({ label: `Holding back: ${nameOf(state, ear)} is within earshot`, deltas: [], tone: 'neutral' });
      r.outcome = 'guarded';
      return;
    }
    const gate = shareGate(state, toId, fromId, kept);
    if (!gate.ok) {
      r.parts.push(voiced(T, 'guarded'));
      guardBadge(T, gate);
      r.outcome = 'guarded';
      return;
    }
  }
  const sayText = (text: string, since: string | null): void => {
    const mine = inMouth(text, whoIn(state, toId), whoIn(state, fromId));
    for (const p of voicedParts(T, 'why_because', () => [tx(mine)])) r.parts.push(p);
    if (since !== null) {
      r.parts.push(tx(' '));
      for (const p of voicedParts(T, 'why_since', () => [tx(since)])) r.parts.push(p);
    }
    r.outcome = 'answered';
  };
  if (plan.t === 'text') return sayText(plan.text, plan.since);
  const behind = plan.fact;
  const who = blockerOf(state, behind, T.witnesses, true);
  if (who >= 0) {
    // What moved them is theirs to say, even when the wrong behind it is not for these ears.
    if (plan.own !== null) return sayText(plan.own, null);
    for (const p of voicedParts(T, 'withheld', () => [pLink(T, who, true)])) r.parts.push(p);
    r.badges.push({ label: `Holding back: ${nameOf(state, who)} is within earshot`, deltas: [], tone: 'neutral' });
    r.outcome = 'guarded';
    return;
  }
  if (!airFact(T, behind)) {
    if (plan.own !== null) return sayText(plan.own, null);
    r.parts.push(voiced(T, 'guarded'));
    guardBadge(T, shareGate(state, toId, fromId, behind));
    r.outcome = 'guarded';
    return;
  }
  for (const p of voicedParts(T, 'why_because', (mid) => factParts(T, behind, mid))) r.parts.push(p);
  r.outcome = r.newFactIds.length > 0 ? 'shared' : 'answered';
}

/**
 * Does `pid` have something to say when asked "Why?" about `f`? A reason that is itself a fact
 * must be one they believe; for the drama kinds (`WHY_KINDS`) a believer always has an answer,
 * if only who to ask, unless `askerId` is the very one they would send them to.
 */
export function hasWhy(state: SocialState, pid: PersonId, f: Fact, askerId: PersonId = -1): boolean {
  if (!believes(state, pid, f.id)) return false;
  return whyPlan(state, pid, askerId, f).t !== 'none';
}

function doAsk(T: Turn, topic: Topic): void {
  const { state, toId, fromId, to, r } = T;
  const t = peekTie(state, toId, fromId);
  r.said = [tx(askLabel(state, fromId, toId, topic))];
  if (!T.from.isPlayer) r.said = [tx(say(T.from.voice, topic.t === 'rumor' ? 'i_news' : 'i_chat', T.salt))];
  if (t.affection <= -50 || t.trust <= -60) {
    r.parts = [voiced(T, 'refuse')];
    r.badges.push({ label: 'Hostile: will not talk to you', deltas: [], tone: 'bad' });
    r.outcome = 'hostile';
    return;
  }
  switch (topic.t) {
    case 'self': {
      answerSelf(T);
      // An accusation is not a pleasant chat.
      if (r.lead !== 'blame' && !did(T, 'ask_about', 0)) {
        const d = rapport(state, fromId, toId);
        const cur = peekTie(state, toId, fromId);
        const a = apply(T, { affection: d < 0 || cur.affection < 40 ? d : 0, trust: d > 0 && cur.trust < 30 ? 1 : 0 });
        const back = peekTie(state, fromId, toId);
        adjustTie(state, fromId, toId, { affection: d < 0 || back.affection < 40 ? d : 0, trust: d > 0 && back.trust < 30 ? 1 : 0 });
        if (a.affection || a.trust) badge(T, d >= 0 ? 'Pleasant Chat' : 'Rubbed the Wrong Way', a, d >= 0 ? 'good' : 'bad');
      }
      r.outcome = 'answered';
      break;
    }
    case 'person':
      if (topic.id === toId) doAsk(T, { t: 'self' });
      else askPerson(T, topic.id, topic.aspect ?? 'general');
      break;
    case 'place': {
      const pl = placeOf(state, topic.id);
      r.parts.push({ ...placeLink(T, pl.id), text: `The ${pl.name}` }, tx(`? ${pl.blurb}`));
      const workers: PersonId[] = [];
      for (let i = 0; i < state.people.length; i++) {
        const p = state.people[i];
        if (p.alive && !p.isPlayer && p.id !== toId && (p.work === pl.id || p.home === pl.id)) workers.push(p.id);
      }
      if (workers.length > 0) {
        r.parts.push(tx(" You'll find "));
        for (let i = 0; i < workers.length && i < 4; i++) {
          if (i > 0) r.parts.push(tx(', '));
          r.parts.push(pLink(T, workers[i]));
        }
        r.parts.push(tx(' there.'));
      }
      const pick = pickShare(T, (f) => f.place === pl.id && blockerOf(state, f, T.witnesses, true) < 0);
      if (pick.fact && airFact(T, pick.fact)) {
        for (const p of voiceMore(state, toId, factParts(T, pick.fact, true), T.salt)) r.parts.push(p);
      }
      r.outcome = 'answered';
      break;
    }
    case 'need': {
      const pick = pickShare(T, (f) => f.kind === 'need' && !f.resolved && f.subject === toId);
      let own: Fact | null = pick.fact;
      if (!own) {
        const known = knownFactsOf(state, toId);
        for (let i = 0; i < known.length; i++) if (known[i].kind === 'need' && !known[i].resolved && known[i].subject === toId) own = known[i];
      }
      if (own) {
        for (const p of describeFact(state, own, { speakerId: toId, listenerId: fromId })) r.parts.push(p);
        r.parts.push(tx('. ' + say(to.voice, 'mend_it', T.salt)));
        tellFact(state, toId, fromId, own, null, []);
      } else {
        r.parts.push(tx(`What do I need? ${wantOf(to, 0)}`));
      }
      r.outcome = 'answered';
      break;
    }
    case 'rumor':
      answerNews(T);
      break;
    case 'why':
      answerWhy(T, topic.id);
      break;
    case 'fact': {
      const f = findFact(state, topic.id);
      if (!f || !to.knownFacts.has(f.id)) {
        r.parts.push(voiced(T, 'dontKnow'));
        r.outcome = 'nothing';
        break;
      }
      const src = to.heardFrom[f.id];
      const how = to.disbelieved.has(f.id) ? 'lie' : (!f.truth && f.sourceId === toId) || src === -1 || src === undefined ? 'saw' : 'heard';
      // Nobody here saw what happened in another town: at best they had it from the carrier's own mouth.
      const carried = how === 'saw' && f.afar === true;
      const told = voiceSource(state, toId, f, carried ? 'heard' : how, carried ? tx('a carrier off the road') : how === 'heard' ? pLink(T, src) : null, T.salt);
      if (carried && told.length > 0 && told[0].text.indexOf('a carrier') === 0) told[0] = { ...told[0], text: 'A' + told[0].text.slice(1) };
      for (const p of told) r.parts.push(p);
      if (f.supportId !== null && how !== 'lie' && believes(state, toId, f.supportId) && (T.from.knownFacts.has(f.supportId) || shareGate(state, toId, fromId, factOf(state, f.supportId)).ok)) {
        r.parts.push(tx(' ' + say(to.voice, 'proof', T.salt) + ' '));
        for (const p of factParts(T, factOf(state, f.supportId), true)) r.parts.push(p);
        r.parts.push(tx('.'));
      } else {
        const focus = focusOf(f);
        const pick = pickShare(T, (k) => k.id !== f.id && involves(k, focus) && k.kind !== 'need' && blockerOf(state, k, T.witnesses, true) < 0);
        if (pick.fact && airFact(T, pick.fact)) {
          for (const p of voiceMore(state, toId, factParts(T, pick.fact, true), T.salt)) r.parts.push(p);
        } else if (pick.guarded) {
          r.parts.push(tx(' ' + say(to.voice, 'guarded', T.salt)));
          guardBadge(T, pick.guarded.gate);
        }
      }
      r.outcome = 'answered';
      break;
    }
  }
}

// ---------------------------------------------------------------- tell_about / report

function tellSaid(T: Turn, f: Fact, supportId: FactId | null, opener: LineKey): Part[] {
  const { state, fromId, toId } = T;
  const pov = { speakerId: fromId, listenerId: toId };
  const out: Part[] = [];
  if (!T.from.isPlayer) out.push(tx(say(T.from.voice, opener, T.salt) + ' '));
  for (const p of describeFact(state, f, pov)) out.push(p);
  if (supportId !== null) {
    out.push(tx(' - and the proof is this: '));
    for (const p of describeFact(state, factOf(state, supportId), pov)) out.push(p);
  }
  out.push(tx('.'));
  return out;
}

function resolveTold(T: Turn, block: Block & { verb: 'tell_about' }): { f: Fact; supportId: FactId | null } | null {
  const { state, fromId } = T;
  const supportId = block.supportFactId ?? null;
  if (supportId !== null && !knows(state, fromId, supportId)) {
    invalid(T, 'You cannot cite a fact you do not know.');
    return null;
  }
  if (block.factId !== undefined) {
    const f = findFact(state, block.factId);
    if (!f || !knows(state, fromId, f.id)) {
      invalid(T, 'You cannot tell what you do not know.');
      return null;
    }
    return { f, supportId: supportId ?? f.supportId };
  }
  if (block.claim) {
    const before = state.nextFactId;
    const f = materializeClaim(state, fromId, block.claim, supportId, T.motive);
    if (f.id >= before) T.r.newFactIds.push(f.id);
    return { f, supportId };
  }
  invalid(T, 'Nothing to tell.');
  return null;
}

function doTell(T: Turn, block: Block & { verb: 'tell_about' }): void {
  const { state, fromId, toId, to, r } = T;
  const told = resolveTold(T, block);
  if (!told) return;
  const { f, supportId } = told;
  r.said = tellSaid(T, f, supportId, 'i_gossip');
  const res = tellFact(state, fromId, toId, f, supportId, T.witnesses, T.motive);
  if (res.verdict) r.reasons = res.verdict.reasons;
  // Quoted speech reads from the speaker's mouth: "I", "you", "the wanderer".
  const what = factText(state, f, { speakerId: fromId, listenerId: toId });
  if (to.isPlayer) {
    r.outcome = 'said';
    r.summary = `${T.from.name} told you: "${what}".`;
    return;
  }
  for (let i = 0; i < res.badges.length; i++) r.badges.push(res.badges[i]);
  switch (res.status) {
    case 'known':
      r.parts = [voiced(T, 'alreadyKnow')];
      r.badges.push({ label: 'Already Knew', deltas: [], tone: 'neutral' });
      r.outcome = 'known';
      break;
    case 'believed': {
      state.stats.gossip++;
      let shock = false;
      let aboutSpeaker = false;
      for (let i = 0; i < res.badges.length; i++) {
        const b = res.badges[i];
        if (b.aboutId === undefined) aboutSpeaker = true;
        for (let k = 0; k < b.deltas.length; k++) if (b.tone === 'bad' && Math.abs(b.deltas[k].d) >= 20) shock = true;
      }
      r.parts = [voiced(T, f.verb === 'saw_ghost' && aboutSpeaker ? 'believeGhost' : shock ? 'shocked' : 'believe')];
      if (!aboutSpeaker) {
        const bond = apply(T, { trust: f.weight >= 50 ? 3 : 1, affection: hasTrait(to, 'gossip') ? 2 : 0 });
        badge(T, 'Believed!', bond, 'good');
      }
      r.outcome = 'believed';
      if (to.isGuard && isCrime(f) && to.handled.indexOf(f.id) < 0 && f.subject !== toId) {
        actOnCrime(state, toId, fromId, f, T.motive);
        r.parts.push(tx(' ' + say(to.voice, 'reportAck', T.salt)));
        r.badges.push({ label: 'The Watch Is Alerted', deltas: [], tone: 'neutral' });
      }
      break;
    }
    case 'doubted': {
      r.parts = [voiced(T, 'doubt')];
      const a = apply(T, { trust: -3 });
      badge(T, `Doubted (${res.verdict ? res.verdict.score : 0}/${res.verdict ? res.verdict.threshold : 0})`, a, 'bad');
      r.outcome = 'doubted';
      break;
    }
    case 'caught':
      if (res.verdict && res.verdict.liarId === fromId) {
        r.parts = [voiced(T, 'caughtLie')];
        r.outcome = 'caught_lying';
        if (!T.from.isPlayer) shiftMood(state, fromId, -10);
      } else {
        r.parts = [voiced(T, 'seenThrough')];
        if (res.verdict && res.verdict.debunkFactId !== null) {
          r.parts.push(tx(' '));
          for (const p of describeFact(state, factOf(state, res.verdict.debunkFactId), { speakerId: toId, listenerId: fromId })) r.parts.push(p);
          r.parts.push(tx('.'));
        }
        r.outcome = 'seen_through';
      }
      break;
  }
  r.summary = `${T.from.name} told ${to.name}: "${what}"${supportId !== null ? ' (with proof)' : ''}. ${OUTCOME_WORD[r.outcome] ?? ''}`;
}

const OUTCOME_WORD: Record<string, string> = {
  known: 'Old news.', believed: 'Believed.', doubted: 'Not believed.', caught_lying: 'Caught in the lie!',
  seen_through: 'The listener knew it for a lie.',
};

function doReport(T: Turn, factId: FactId): void {
  const { state, fromId, toId, to, from, r } = T;
  const f = findFact(state, factId);
  if (!f || !knows(state, fromId, f.id)) return invalid(T, 'You cannot report what you do not know.');
  r.said = tellSaid(T, f, f.supportId, 'i_report');
  // Quoted speech reads from the speaker's mouth: "I", "you", "the wanderer".
  const what = factText(state, f, { speakerId: fromId, listenerId: toId });
  if (from.handled.indexOf(f.id) < 0) from.handled.push(f.id);
  if (to.isPlayer) { r.outcome = 'said'; return; }
  if (!to.isGuard) {
    tellFact(state, fromId, toId, f, null, T.witnesses, T.motive);
    r.parts = [voiced(T, 'notWatch')];
    r.outcome = 'not_guard';
    r.summary = `${from.name} told ${to.name} of a crime ("${what}"), but ${to.name} is no guard.`;
    return;
  }
  if (to.handled.indexOf(f.id) >= 0 && !(believes(state, toId, f.id) && canReopen(state, f))) {
    r.parts = [voiced(T, 'alreadyKnow')];
    r.badges.push({ label: 'Already Reported', deltas: [], tone: 'neutral' });
    r.outcome = 'known';
    r.summary = `${from.name} reported "${what}" to ${to.name}, who already had it in hand.`;
    return;
  }
  const res = tellFact(state, fromId, toId, f, null, T.witnesses, T.motive);
  if (res.verdict) r.reasons = res.verdict.reasons;
  for (let i = 0; i < res.badges.length; i++) r.badges.push(res.badges[i]);
  if (res.status === 'caught') {
    r.parts = [voiced(T, 'caughtLie')];
    r.outcome = 'caught_lying';
    r.summary = `${from.name} made a false report to ${to.name} ("${what}") and was caught.`;
  } else if (res.status === 'doubted') {
    r.parts = [voiced(T, 'doubt')];
    badge(T, `Report Doubted (${res.verdict ? res.verdict.score : 0}/${res.verdict ? res.verdict.threshold : 0})`, apply(T, { trust: -3 }), 'bad');
    r.outcome = 'doubted';
    r.summary = `${from.name} reported "${what}" to ${to.name}, who did not believe it.`;
  } else if (!isCrime(f)) {
    r.parts = [voiced(T, 'refuse'), tx(' That is no crime.')];
    r.outcome = 'not_crime';
    r.summary = `${from.name} reported "${what}" to ${to.name}: no crime in it.`;
  } else {
    const severity = actOnCrime(state, toId, fromId, f, T.motive);
    r.parts = [voiced(T, 'reportAck')];
    if (f.subject !== fromId) badge(T, 'Report Filed', apply(T, { trust: 5, respect: 3 }), 'good');
    else badge(T, 'Confession Heard', apply(T, { respect: 4 }), 'neutral');
    r.badges.push({ label: `The Watch Is Alerted (heat +${severity})`, deltas: [], tone: 'neutral' });
    r.outcome = 'reported';
    r.summary = `${from.name} reported to ${to.name}: "${what}". The watch is alerted.`;
  }
}

// ---------------------------------------------------------------- flatter

const PLAYER_FLATTER: Record<FlatterTone, string> = {
  subtle: "I couldn't help noticing {x}.",
  poetic: 'The autumn moon would blush beside {x}.',
  bold: "Finest in the province: {x}. I'll fight anyone who says otherwise.",
};

function doFlatter(T: Turn, target: FlatterTarget, tone: FlatterTone): void {
  const { state, fromId, toId, to, from, r } = T;
  const s = to.sliders;
  const frag = FLATTER_FRAGMENT[target];
  r.said = [tx(from.isPlayer ? PLAYER_FLATTER[tone].split('{x}').join(frag) : say(from.voice, 'i_flatter', T.salt, frag))];
  r.summary = `${from.name} flattered ${to.name}'s ${target} (${tone}).`;
  if (to.isPlayer) {
    adjustTie(state, fromId, toId, { romance: target === 'looks' ? 2 : 0, affection: 1 });
    r.outcome = 'said';
    return;
  }
  const t = peekTie(state, toId, fromId);
  let fit = 5;
  if (target === 'craft') fit = 12 + (to.wants.indexOf('craft') >= 0 ? 8 : 0);
  else if (target === 'skill') fit = s.boldness > 20 || to.isGuard ? 14 : 6;
  else if (target === 'looks') fit = s.honor > 60 ? 2 : hasTrait(to, 'romantic') || s.warmth > 20 ? 11 : 6;
  else if (target === 'wit') fit = s.cunning > 20 ? 14 : s.cunning < -30 ? 2 : 7;
  else if (target === 'honor') fit = s.honor > 30 ? 14 : s.honor < -20 ? 0 : 6;
  note(T, `Praise of ${target} suits them`, fit);
  let toneFit = 5;
  const v = to.voice;
  if (tone === 'subtle') toneFit = 6 + (s.cunning > 20 || v === 'sly' || v === 'shy' || v === 'courtly' ? 6 : 0);
  else if (tone === 'poetic') toneFit = 4 + (v === 'courtly' || v === 'pious' || hasTrait(to, 'romantic') ? 8 : 0) - (v === 'blunt' || v === 'hothead' ? 5 : 0);
  else toneFit = 5 + (v === 'hothead' || v === 'blunt' || s.boldness > 30 ? 8 : 0);
  note(T, `A ${tone} tone lands`, toneFit);
  if (to.flatteredDay !== state.day) { to.flatteredDay = state.day; to.flatteredCount = 0; }
  const rep = to.flatteredCount;
  to.flatteredCount++;
  const through = div(Math.max(0, s.cunning), 5) + rep * 8 - div(t.trust, 10);
  note(T, rep > 0 ? `Sees through it (already flattered ${rep}x today)` : 'Sees through it', -through);
  const gain = fit + toneFit - through;
  const blood = isBloodKin(state, fromId, toId);
  const spark = !blood && attractionOk(state, fromId, toId) && (target === 'looks' || tone !== 'subtle');
  if (rep >= 3) {
    r.parts = [voiced(T, 'thick')];
    badge(T, 'Laying It On Thick', apply(T, { trust: -4, respect: -3 }), 'bad');
    r.outcome = 'thick';
  } else if (v === 'shy' && tone === 'bold' && gain >= 4) {
    r.parts = [voiced(T, 'flustered')];
    badge(T, 'Flustered', apply(T, { awkwardness: 6, affection: 3, romance: spark ? 5 : 0 }), 'neutral');
    r.outcome = 'flustered';
  } else if (gain >= 10) {
    r.parts = [voiced(T, 'charmed')];
    const cap = t.affection >= 55 ? 2 : div(gain, 2);
    badge(T, 'Charmed', apply(T, { affection: clamp(cap, 2, 12), trust: clamp(div(gain, 5), 1, 5), romance: spark ? clamp(div(gain, 3), 1, 8) : 0 }), 'good');
    r.outcome = 'charmed';
  } else if (gain >= 0) {
    r.parts = [voiced(T, 'polite')];
    badge(T, 'Politely Received', apply(T, { affection: 1 }), 'neutral');
    r.outcome = 'polite';
  } else {
    r.parts = [voiced(T, 'seesThrough')];
    badge(T, 'Sees Through It', apply(T, { trust: -4, respect: -2 }), 'bad');
    r.outcome = 'sees_through';
  }
  if (r.outcome === 'charmed' || r.outcome === 'flustered') adjustTie(state, fromId, toId, { affection: 1, romance: spark && !from.isPlayer ? 3 : 0 });
  r.summary += ` ${r.badges.map(badgeText).join(' ')}`;
}

// ---------------------------------------------------------------- escalate

function scandalFact(T: Turn, weight: number, valence: number): Fact {
  const { state, fromId, toId } = T;
  const f = addFact(state, { verb: 'kissed', subject: fromId, object: toId, knowers: [fromId, toId, ...T.witnesses], weight, valence });
  state.stats.scandals++;
  emit(state, { type: 'scandal', factId: f.id, a: fromId, b: toId });
  for (let i = 0; i < T.witnesses.length; i++) onLearn(state, T.witnesses[i], f, -1);
  T.r.newFactIds.push(f.id);
  T.r.badges.push({ label: `Public Scandal! (${T.witnesses.length} saw it)`, deltas: [], tone: 'bad' });
  return f;
}

function doEscalate(T: Turn, move: EscalateMove): void {
  const { state, fromId, toId, to, from, r } = T;
  const narr = `${from.name} ${MOVE_PHRASE[move].split('{n}').join(to.name)}`;
  r.said = move === 'confess'
    ? [tx(from.isPlayer ? 'I love you.' : say(from.voice, 'i_confess', T.salt))]
    : [tx(`*${MOVE_PHRASE[move].split('{n}').join(to.short)}*` + (move === 'kiss' && !from.isPlayer ? ' ' + say(from.voice, 'i_kiss', T.salt) : ''))];
  const pub = T.witnesses.length > 0;
  r.summary = `${narr}${pub ? ` in front of ${T.witnesses.length}` : ' in private'}.`;
  if (to.isPlayer) { r.outcome = 'said'; return; }

  const t = peekTie(state, toId, fromId);
  const blood = isBloodKin(state, toId, fromId);
  const drawn = attractionOk(state, fromId, toId);
  const together = hasKin(state, toId, fromId, 'lover') || hasKin(state, toId, fromId, 'spouse');
  const taken = committedElsewhere(state, toId, fromId);
  const platonic = div(t.affection * 6 + t.trust * 3 - t.awkwardness * 5, 10);
  const romantic = t.romance + div(t.affection * 3 + t.trust * 2 - t.awkwardness * 5 + to.sliders.boldness, 10) + (together ? 30 : 0);
  note(T, 'Platonic comfort (affection, trust, minus awkwardness)', platonic);
  note(T, 'Romantic comfort (romance + a share of affection and trust)', romantic);
  const weird = (label: string, line: LineKey, delta: TieDelta, outcome: string) => {
    r.parts = [voiced(T, line)];
    badge(T, label, apply(T, delta), 'bad');
    r.outcome = outcome;
    adjustTie(state, fromId, toId, { awkwardness: 12, romance: -8 });
    if (!from.isPlayer) shiftMood(state, fromId, -15);
    if (outcome === 'weirded_out') {
      remember(state, toId, { aboutId: fromId, tag: 'weirded_out', text: `${from.name} ${MOVE_PHRASE[move].split('{n}').join('me')} and it was all wrong`, feeling: -50, factId: null });
      for (let i = 0; i < T.witnesses.length; i++) adjustTie(state, T.witnesses[i], fromId, { respect: -4 });
    }
  };

  if (move === 'touch' || move === 'hug') {
    const needP = move === 'touch' ? 10 : 25;
    const needR = move === 'touch' ? 20 : 35;
    note(T, 'Needed (platonic)', -needP);
    if (platonic >= needP || romantic >= needR) {
      const spark = !blood && drawn && t.romance >= (move === 'touch' ? 15 : 20);
      r.parts = [voiced(T, 'warmOk')];
      badge(T, move === 'touch' ? 'Welcome Touch' : 'Warm Hug', apply(T, move === 'touch'
        ? { affection: 3, romance: spark ? 3 : 0 }
        : { affection: 5, trust: 2, romance: spark ? 5 : 0 }), 'good');
      adjustTie(state, fromId, toId, { affection: 2, romance: spark ? 3 : 0 });
      r.outcome = 'welcome';
    } else if (move === 'touch') {
      r.parts = [tx(`${to.short} drew back.`)];
      badge(T, 'Awkward', apply(T, { awkwardness: 8, trust: -3 }), 'bad');
      r.outcome = 'awkward';
    } else {
      weird('Weirded Out', 'weirded', { awkwardness: 20, trust: -8 }, 'weirded_out');
    }
    r.summary += ` ${r.badges.map(badgeText).join(' ')}`;
    return;
  }

  // kiss / confess
  const base = move === 'kiss' ? 55 : 45;
  let need = base;
  if (taken) { const d = to.sliders.honor > 20 ? 30 : 10; need += d; note(T, 'Committed to someone else', -d); }
  if (pub) {
    const d = move === 'kiss' ? (to.sliders.boldness < 0 || to.sliders.honor > 40 ? 15 : 5) : 10;
    need += d;
    note(T, `${T.witnesses.length} watching`, -d);
  }
  if (!drawn) { need += 200; note(T, 'Not drawn to you that way', -200); }
  note(T, 'Needed (romantic)', -need);
  const marriedOther = (spouseOf(state, toId) !== null && spouseOf(state, toId) !== fromId)
    || (spouseOf(state, fromId) !== null && spouseOf(state, fromId) !== toId);
  const notable = to.status >= 70 || from.status >= 70;

  if (blood) {
    weird('Weirded Out', 'weirdedKin', move === 'kiss'
      ? { awkwardness: 50, trust: -25, affection: -10, respect: -15 }
      : { awkwardness: 40, trust: -15, respect: -10 }, 'weirded_out');
    if (pub && move === 'kiss') scandalFact(T, 70, -45);
  } else if (romantic >= need) {
    r.parts = [voiced(T, move === 'kiss' ? 'kissYes' : 'confessYes')];
    const applied = apply(T, move === 'kiss' ? { romance: 20, affection: 8, trust: 3 } : { romance: 15, affection: 6, trust: 3 });
    adjustTie(state, fromId, toId, move === 'kiss' ? { romance: 15, affection: 6 } : { romance: 10, affection: 4 });
    const scandal = pub && move === 'kiss' && (marriedOther || notable);
    let started: Fact | null = null;
    if (!together && peekTie(state, toId, fromId).romance >= (move === 'kiss' ? 50 : 45)) {
      started = makeLovers(state, fromId, toId, scandal ? [] : T.witnesses);
    }
    badge(T, started ? 'Romance Begins' : move === 'kiss' ? 'Kiss Returned' : 'Feeling Returned', applied, 'good');
    r.outcome = started ? 'romance_started' : 'returned';
    if (started) {
      r.newFactIds.push(started.id);
      if (!scandal) for (let i = 0; i < T.witnesses.length; i++) onLearn(state, T.witnesses[i], started, -1);
    }
    if (scandal) {
      scandalFact(T, marriedOther ? 85 : 45, marriedOther ? -40 : -15);
      r.outcome = 'scandal';
    }
  } else if (taken && romantic >= base) {
    r.parts = [voiced(T, 'marriedNo')];
    badge(T, 'Refused: Already Committed', apply(T, { awkwardness: 10, respect: -5 }), 'bad');
    adjustTie(state, fromId, toId, { awkwardness: 8 });
    r.outcome = 'refused_taken';
  } else if (move === 'confess' && t.affection >= 30) {
    r.parts = [voiced(T, 'letDown')];
    badge(T, 'Let Down Gently', apply(T, { awkwardness: 15, trust: -3 }), 'bad');
    adjustTie(state, fromId, toId, { awkwardness: 12, romance: -8 });
    if (!from.isPlayer) shiftMood(state, fromId, -20);
    r.outcome = 'let_down';
  } else {
    const gap = need - romantic;
    weird('Weirded Out', 'weirded', move === 'kiss'
      ? { awkwardness: clamp(20 + div(gap, 3), 20, 45), trust: -clamp(8 + div(gap, 6), 8, 20), affection: -5, respect: pub ? -5 : 0 }
      : { awkwardness: 25, trust: -8 }, 'weirded_out');
  }
  r.summary += ` ${r.badges.map(badgeText).join(' ')}`;
}

// ---------------------------------------------------------------- mock

/**
 * A fight is settled. Used for NPC duels (rolled here) and for player duels the game resolved
 * (reported back as a 'duel_result' world event). `spark`: who brought it to blows, and why,
 * when that is known (the winner need not be the one who started it).
 */
export function finishDuel(state: SocialState, winnerId: PersonId, loserId: PersonId, witnesses: PersonId[], spark?: { by: PersonId; motive?: Motive }): Fact {
  const w = person(state, winnerId);
  const l = person(state, loserId);
  state.stats.duels++;
  const f = addFact(state, {
    verb: 'bested', subject: winnerId, object: loserId, knowers: [winnerId, loserId, ...witnesses],
    ...(spark ? { ...sparkOf(spark.motive), instigator: spark.by } : {}),
  });
  adjustTie(state, loserId, winnerId, { respect: 10, fear: 15, affection: -5 });
  adjustTie(state, winnerId, loserId, { respect: -5, fear: -20 });
  shiftMood(state, winnerId, 20);
  shiftMood(state, loserId, -25);
  remember(state, loserId, { aboutId: winnerId, tag: 'defeated', text: `${w.name} beat me in a duel`, feeling: -60, factId: f.id });
  for (let i = 0; i < witnesses.length; i++) onLearn(state, witnesses[i], f, -1);
  log(state, winnerId, loserId, 'Duel', `${w.name} bested ${l.name} in a duel before ${witnesses.length} onlooker${witnesses.length === 1 ? '' : 's'}. "${say(w.voice, 'duelWon', f.id)}"`, [], ['duel']);
  if (w.sliders.honor >= 0 && l.sliders.honor >= 0) makePeace(state, winnerId, loserId);
  return f;
}

function duelStrength(state: SocialState, p: Person): number {
  const brawny = p.role === 'Blacksmith' || p.role === 'Miner' || p.role === 'Woodcutter' || p.role === 'Builder';
  return div(p.sliders.boldness, 2) + (p.isGuard ? 30 : 0) + (brawny ? 12 : 0) + rngInt(state, 41);
}

/** Days before the same two fight again, and before either of them fights anyone. */
const REMATCH_DAYS = 45;
const BRUISE_DAYS = 14;

/** Are these two fit for a duel? Villagers nurse their bruises; the player may always be called out. */
export function duelReady(state: SocialState, a: PersonId, b: PersonId): boolean {
  if (person(state, a).isPlayer || person(state, b).isPlayer) return true;
  for (let i = state.facts.length - 1; i >= 0; i--) {
    const f = state.facts[i];
    const age = state.day - f.day;
    if (age > REMATCH_DAYS) break;
    if (f.verb !== 'bested') continue;
    const ia = involves(f, a);
    const ib = involves(f, b);
    if ((ia && ib) || ((ia || ib) && age <= BRUISE_DAYS)) return false;
  }
  return true;
}

/** `challenger` and `target` fight. With the player involved the game decides; otherwise roll it. */
function startDuel(T: Turn, challengerId: PersonId, targetId: PersonId): void {
  const { state } = T;
  emit(state, { type: 'duel_challenge', challengerId, targetId });
  if (person(state, challengerId).isPlayer || person(state, targetId).isPlayer) return;
  const everyone = overhearers(state, challengerId, targetId, true);
  const a = duelStrength(state, person(state, challengerId));
  const b = duelStrength(state, person(state, targetId));
  // Whoever spoke first this turn set it in motion: the challenger, or the one whose insult drew the challenge.
  const spark = { by: T.fromId, motive: sparkFor(T) };
  const f = a >= b ? finishDuel(state, challengerId, targetId, everyone, spark) : finishDuel(state, targetId, challengerId, everyone, spark);
  T.r.newFactIds.push(f.id);
}

function doMock(T: Turn, target: MockTarget, publicly: boolean): void {
  const { state, fromId, toId, to, from, r } = T;
  const s = to.sliders;
  const frag = MOCK_FRAGMENT[target];
  r.said = [tx(from.isPlayer
    ? (publicly ? `Everyone, look: ${frag}!` : `Between us: how do you live with ${frag}?`)
    : say(from.voice, 'i_mock', T.salt, frag))];
  const pub = publicly && T.witnesses.length > 0;
  r.summary = `${from.name} mocked ${to.name}'s ${MOCK_NOUN[target]}${pub ? ` in front of ${T.witnesses.length}` : ' in private'}.`;
  if (to.isPlayer) { r.outcome = 'said'; return; }

  let sting = 10;
  if (target === 'defeat') {
    let lost = false;
    const known = knownFactsOf(state, toId);
    for (let i = 0; i < known.length; i++) if ((known[i].verb === 'bested' || known[i].verb === 'humiliated') && known[i].object === toId) lost = true;
    sting = lost ? 22 : 6;
    note(T, lost ? 'They really were beaten: it stings' : 'No defeat to point at', sting);
  } else if (target === 'greed') {
    sting = s.greed > 30 ? 18 : s.greed < -20 ? 3 : 8;
    note(T, s.greed > 30 ? 'They are greedy: a true hit' : 'Greed is not their weakness', sting);
  } else if (target === 'cowardice') {
    sting = s.boldness < -20 ? 20 : s.boldness > 30 ? 16 : 8;
    note(T, s.boldness < -20 ? 'They are timid: it cuts deep' : s.boldness > 30 ? 'Calling the brave a coward is a provocation' : 'A middling jab', sting);
  } else if (target === 'lineage') {
    sting = to.wants.indexOf('family') >= 0 || s.honor > 40 || hasTrait(to, 'proud') ? 20 : 8;
    note(T, sting >= 20 ? 'Family honor is everything to them' : 'They care little for bloodlines', sting);
  } else {
    note(T, 'A plain insult', sting);
  }
  if (pub) { const add = div(sting, 2); sting += add; note(T, `Said in front of ${T.witnesses.length}`, add); }

  const t = peekTie(state, toId, fromId);
  const pride = div(s.boldness, 4) + (hasTrait(to, 'proud') ? 10 : 0) + (to.voice === 'hothead' || hasTrait(to, 'hot_tempered') ? 15 : 0);
  const rage = sting + pride - div(t.fear, 2) - (t.respect > 50 ? 10 : 0);
  note(T, 'Temper (sting + pride - fear of you)', rage);
  const hurt: TieDelta = { affection: -sting, trust: -div(sting, 2) };
  let rival = false;

  if (sting < 8 && (s.warmth > 0 || s.cunning > 40)) {
    r.parts = [voiced(T, 'mockLaugh')];
    badge(T, 'Shrugged Off', apply(T, { respect: -2 }), 'neutral');
    for (let i = 0; i < T.witnesses.length; i++) adjustTie(state, T.witnesses[i], fromId, { respect: -3 });
    r.outcome = 'shrugged';
  } else if (rage >= 30 && (to.voice === 'hothead' || s.boldness >= 30) && duelReady(state, toId, fromId)) {
    r.parts = [voiced(T, 'mockRage')];
    const applied = apply(T, { ...hurt, respect: -5 });
    rival = makeRivals(state, toId, fromId, `${from.name} mocked ${to.name}'s ${MOCK_NOUN[target]}`);
    badge(T, `Enraged: Duel Challenge!${rival ? ' Rival!' : ''}`, applied, 'bad');
    r.outcome = 'duel';
    remember(state, toId, { aboutId: fromId, tag: 'mocked', text: `${from.name} mocked my ${MOCK_NOUN[target]}`, feeling: -sting * 2, factId: null });
    startDuel(T, toId, fromId);
  } else {
    const cold = s.cunning >= 30;
    r.parts = [voiced(T, cold ? 'mockCold' : 'mockHurt')];
    if (!cold && s.boldness < 0) hurt.fear = div(sting, 3);
    if (pub) hurt.respect = -div(sting, 3);
    const applied = apply(T, hurt);
    shiftMood(state, toId, -sting);
    if (sting >= 15 && (pub || cold)) rival = makeRivals(state, toId, fromId, `${from.name} mocked ${to.name}'s ${MOCK_NOUN[target]}`);
    badge(T, (pub ? 'Publicly Humiliated' : cold ? 'Grudge Noted' : 'Stung') + (rival ? ' Rival!' : ''), applied, 'bad');
    r.outcome = pub ? 'humiliated' : cold ? 'grudge' : 'stung';
    remember(state, toId, { aboutId: fromId, tag: 'mocked', text: `${from.name} mocked my ${MOCK_NOUN[target]}`, feeling: -sting * 2, factId: null });
  }

  if (pub && r.outcome !== 'shrugged') {
    let standing = 0;
    for (let i = 0; i < T.witnesses.length; i++) {
      const w = T.witnesses[i];
      const W = person(state, w);
      if (W.isPlayer) continue;
      const fond = peekTie(state, w, toId).affection;
      if (r.outcome === 'humiliated') {
        const a = adjustTie(state, w, toId, { respect: -div(sting, 4) });
        standing += a.respect ?? 0;
      }
      if (fond >= 30) adjustTie(state, w, fromId, { affection: -8, respect: -3 });
      else if (fond <= -20) adjustTie(state, w, fromId, { affection: 3 });
      else if (W.sliders.warmth > 20) adjustTie(state, w, fromId, { respect: -4 });
    }
    if (standing !== 0) r.badges.push({ label: `Standing: ${standing} Respect across ${T.witnesses.length} onlookers`, deltas: [], tone: 'bad' });
    if (sting >= 15 && r.outcome === 'humiliated') {
      // The same two at it again within the season is the same story with a bigger audience.
      let f: Fact | null = null;
      for (let i = state.facts.length - 1; i >= 0 && !f; i--) {
        const k = state.facts[i];
        if (state.day - k.day > 60) break;
        if (k.verb === 'humiliated' && k.subject === fromId && k.object === toId) f = k;
      }
      if (f) for (let i = 0; i < T.witnesses.length; i++) learnFact(state, T.witnesses[i], f.id, -1);
      else f = addFact(state, { verb: 'humiliated', subject: fromId, object: toId, knowers: [fromId, toId, ...T.witnesses], ...sparkOf(sparkFor(T)), instigator: fromId });
      r.newFactIds.push(f.id);
    }
  }
  adjustTie(state, fromId, toId, { affection: -3 });
  r.summary += ` ${r.badges.map(badgeText).join(' ')}`;
}

// ---------------------------------------------------------------- request

function owes(creditor: Person, debtorId: PersonId): boolean {
  return creditor.owedBy.indexOf(debtorId) >= 0;
}

function addDebt(creditor: Person, debtorId: PersonId): void {
  if (!owes(creditor, debtorId) && creditor.owedBy.length < 8) creditor.owedBy.push(debtorId);
}

function clearDebt(creditor: Person, debtorId: PersonId): boolean {
  const i = creditor.owedBy.indexOf(debtorId);
  if (i < 0) return false;
  creditor.owedBy.splice(i, 1);
  return true;
}

const REQUEST_SAID: Record<RequestWhat, string> = {
  favor: 'I need a favor.',
  coin: 'Could you spare ten coins?',
  duel: 'I challenge you.',
  marriage: 'Marry me.',
};

function doRequest(T: Turn, what: RequestWhat, leverageId: FactId | null): void {
  const { state, fromId, toId, to, from, r } = T;
  const s = to.sliders;
  const openers: Record<RequestWhat, LineKey> = { favor: 'i_favor', coin: 'i_debt', duel: 'i_challenge', marriage: 'i_propose' };
  r.said = [tx(from.isPlayer ? REQUEST_SAID[what] : say(from.voice, openers[what], T.salt))];
  r.summary = `${from.name} asked ${to.name} for ${what === 'favor' ? 'a favor' : what === 'coin' ? 'coin' : what === 'duel' ? 'a duel' : 'their hand in marriage'}.`;
  if (to.isPlayer) {
    if (what === 'duel') emit(state, { type: 'duel_challenge', challengerId: fromId, targetId: toId });
    r.outcome = 'said';
    return;
  }
  const t = peekTie(state, toId, fromId);

  if (what === 'duel') {
    if (s.boldness >= -20 || to.voice === 'hothead' || hasTrait(to, 'proud')) {
      r.parts = [voiced(T, 'mockRage')];
      r.badges.push({ label: 'Duel Accepted', deltas: [], tone: 'neutral' });
      r.outcome = 'duel';
      r.summary += ' Accepted.';
      startDuel(T, fromId, toId);
    } else {
      r.parts = [voiced(T, 'refuse')];
      badge(T, 'Backed Down', apply(T, { fear: 12, respect: 3, affection: -5 }), 'neutral');
      const all = overhearers(state, fromId, toId, true);
      for (let i = 0; i < all.length; i++) adjustTie(state, all[i], toId, { respect: -5 });
      r.outcome = 'backed_down';
      r.summary += ` ${to.name} backed down.`;
    }
    return;
  }

  if (what === 'marriage') {
    const will = t.romance + div(t.affection, 2);
    note(T, 'Romance + half of affection', will);
    note(T, 'Needed', -90);
    if (hasKin(state, toId, fromId, 'lover') && will >= 90 && spouseOf(state, toId) === null && spouseOf(state, fromId) === null) {
      r.parts = [voiced(T, 'proposeYes')];
      const f = wed(state, fromId, toId);
      r.newFactIds.push(f.id);
      badge(T, 'Betrothed and Wed!', apply(T, { romance: 10, affection: 10, trust: 10 }), 'good');
      r.outcome = 'wed';
    } else {
      r.parts = [voiced(T, t.affection >= 30 ? 'letDown' : 'refuse')];
      badge(T, 'Proposal Refused', apply(T, { awkwardness: 15 }), 'bad');
      r.outcome = 'refused';
    }
    r.summary += ` ${r.badges.map(badgeText).join(' ')}`;
    return;
  }

  // Blackmail: a favor or coin demanded with a damaging secret held over them.
  if (leverageId !== null) {
    const lev = findFact(state, leverageId);
    if (!lev || !knows(state, fromId, lev.id) || !involves(lev, toId)) return invalid(T, 'That fact gives you no hold over them.');
    r.said.push(tx(' Or everyone hears this: '), ...describeFact(state, lev, { speakerId: fromId, listenerId: toId }), tx('.'));
    r.summary = `${from.name} blackmailed ${to.name} over "${factText(state, lev)}".`;
    const real = lev.truth && lev.valence < 0;
    const quiet = livingKnowers(state, lev).length <= 5;
    const pressure = real && quiet ? div(-lev.valence, 2) + div(to.status, 4) + (spouseOf(state, toId) !== null && (lev.verb === 'affair_with' || lev.verb === 'kissed') ? 20 : 0) : 0;
    const resist = div(s.boldness, 2) + (to.voice === 'hothead' ? 20 : 0) + (s.honor > 50 ? 10 : 0);
    note(T, !real ? 'The threat is empty: nothing shameful in it' : !quiet ? 'Empty threat: half the village already knows' : 'Pressure (how damaging + their standing)', pressure);
    note(T, 'Backbone (boldness, temper, honor)', -resist);
    remember(state, toId, { aboutId: fromId, tag: 'blackmailed', text: `${from.name} threatened to expose me`, feeling: -80, factId: lev.id });
    if (pressure - resist >= 15) {
      const paid = what === 'coin' ? moveCoins(state, toId, fromId, 25) : 0;
      if (what === 'favor') addDebt(from, toId);
      r.parts = [voiced(T, 'yield')];
      badge(T, `Yielded${paid ? ` (paid ${paid} coin)` : ' (owes you)'}`, apply(T, { fear: 25, trust: -35, affection: -30, respect: -10 }), 'bad');
      r.outcome = 'yielded';
    } else {
      r.parts = [voiced(T, 'defy')];
      const applied = apply(T, { trust: -35, affection: -30 });
      const rival = makeRivals(state, toId, fromId, `${from.name} tried to blackmail ${to.name}`);
      badge(T, `Defied You${rival ? ' Rival!' : ''}`, applied, 'bad');
      r.outcome = 'defied';
      if (to.voice === 'hothead' && duelReady(state, toId, fromId)) startDuel(T, toId, fromId);
    }
    r.summary += ` ${r.badges.map(badgeText).join(' ')}`;
    return;
  }

  const debt = owes(from, toId);
  let will = div(t.affection, 2) + div(t.trust, 3) + div(t.respect, 5) + div(s.warmth, 5) + div(t.fear, 4) - div(t.awkwardness, 3);
  note(T, 'Goodwill (affection, trust, respect, warmth, fear)', will);
  if (debt) { will += 35; note(T, 'They owe you', 35); }
  if (what === 'coin') { const g = div(s.greed, 3) + 10; will -= g; note(T, 'Parting with coin', -g); }
  const need = what === 'coin' ? 40 : 30;
  note(T, 'Needed', -need);
  if (will >= need && (what !== 'coin' || to.coin >= 10)) {
    r.parts = [voiced(T, 'agree')];
    if (what === 'coin') moveCoins(state, toId, fromId, 10);
    const settled = debt && clearDebt(from, toId);
    if (!settled) addDebt(to, fromId);
    badge(T, settled ? 'Agreed (debt settled)' : 'Agreed (a favor owed in return)', apply(T, { affection: 2 }), 'good');
    r.outcome = 'agreed';
  } else {
    r.parts = [voiced(T, 'refuse')];
    badge(T, `Refused (${will}/${need})`, apply(T, debt ? { affection: -5 } : {}), 'bad');
    if (debt) adjustTie(state, fromId, toId, { trust: -15, respect: -10 });
    r.outcome = 'refused';
  }
  r.summary += ` ${r.badges.map(badgeText).join(' ')}`;
}

// ---------------------------------------------------------------- offer

function doOffer(T: Turn, what: OfferWhat, amountIn: number | undefined, factId: FactId | null): void {
  const { state, fromId, toId, to, from, r } = T;
  const s = to.sliders;
  const t = peekTie(state, toId, fromId);
  const courting = !isBloodKin(state, fromId, toId) && attractionOk(state, fromId, toId) && peekTie(state, fromId, toId).romance >= 25;

  if (what === 'gift' || what === 'coins') {
    const amount = what === 'gift' ? 5 : clamp(amountIn ?? 10, 1, 100);
    if (from.coin < amount) return invalid(T, `Not enough coin (${from.coin}/${amount}).`);
    r.said = [tx(from.isPlayer
      ? (what === 'gift' ? 'A small gift, for you.' : `Here: ${amount} coins. Yours.`)
      : say(from.voice, courting ? 'i_court' : 'i_gift', T.salt))];
    r.summary = `${from.name} gave ${to.name} ${what === 'gift' ? 'a gift' : `${amount} coins`}.`;
    if (to.isPlayer) {
      from.coin -= amount;
      to.coin += what === 'coins' ? amount : 0;
      adjustTie(state, fromId, toId, { affection: 1 });
      r.outcome = 'said';
      return;
    }
    if (what === 'coins' && s.honor > 50 && amount >= 20 && t.affection < 30) {
      r.parts = [voiced(T, 'bribeRefuse')];
      badge(T, 'Bribe Refused', apply(T, { respect: -5, trust: -3 }), 'bad');
      r.outcome = 'bribe_refused';
    } else {
      const again = did(T, 'offer', 0);
      let delta: TieDelta;
      if (what === 'gift') {
        from.coin -= amount;
        delta = { affection: 6 + div(s.warmth, 25) + (s.greed > 40 ? 2 : 0), trust: 4, romance: courting && t.romance >= 15 ? 5 : 0 };
      } else {
        moveCoins(state, fromId, toId, amount);
        delta = { affection: clamp(div(amount * (100 + s.greed), 500), 1, 14), trust: clamp(div(amount, 10), 1, 5) };
      }
      if (again) delta = { affection: div(delta.affection ?? 0, 3), trust: 1 };
      const settled = clearDebt(to, fromId);
      r.parts = [voiced(T, 'giftThanks')];
      badge(T, (what === 'gift' ? 'Gift Accepted' : 'Coins Accepted') + (settled ? ' (debt settled)' : ''), apply(T, delta), 'good');
      shiftMood(state, toId, 8);
      remember(state, toId, { aboutId: fromId, tag: 'gift', text: `${from.name} gave me ${what === 'gift' ? 'a gift' : 'coin'}`, feeling: 25, factId: null });
      adjustTie(state, fromId, toId, { affection: 2 });
      r.outcome = 'accepted';
    }
    r.summary += ` ${r.badges.map(badgeText).join(' ')}`;
    return;
  }

  if (what === 'thanks') {
    r.said = [tx(from.isPlayer ? 'Thank you. Truly.' : say(from.voice, 'i_thank', T.salt))];
    const f = factId !== null ? findFact(state, factId) : null;
    if (f && from.handled.indexOf(f.id) < 0) from.handled.push(f.id);
    r.summary = `${from.name} thanked ${to.name}${f ? `: "${factText(state, f, { speakerId: fromId, listenerId: toId })}"` : ''}.`;
    adjustTie(state, fromId, toId, { affection: 3 });
    if (to.isPlayer) { r.outcome = 'said'; return; }
    r.parts = [voiced(T, 'welcome')];
    badge(T, 'Thanked', apply(T, did(T, 'offer', 0) ? { affection: 1 } : { affection: 5, trust: 3, respect: 2 }), 'good');
    r.outcome = 'thanked';
    return;
  }

  // apology
  r.said = [tx(from.isPlayer ? 'I wronged you. I am sorry.' : say(from.voice, 'i_apology', T.salt))];
  r.summary = `${from.name} apologised to ${to.name}.`;
  if (to.isPlayer) { r.outcome = 'said'; return; }
  const rival = hasKin(state, toId, fromId, 'rival');
  const grudge = Math.max(0, -t.affection) + t.awkwardness + Math.max(0, -t.trust);
  if (grudge < 10 && !rival) {
    r.parts = [voiced(T, 'polite')];
    r.badges.push({ label: 'Nothing to Forgive', deltas: [], tone: 'neutral' });
    r.outcome = 'nothing';
    return;
  }
  const mercy = 25 + div(s.warmth, 2) + div(s.honor, 4) + div(t.respect, 4) - div(grudge, 3) - (did(T, 'offer', 3) ? 20 : 0);
  note(T, 'Mercy (warmth, honor, respect for you)', mercy + div(grudge, 3));
  note(T, 'Weight of the grudge', -div(grudge, 3));
  note(T, 'Needed', -20);
  if (mercy >= 20) {
    r.parts = [voiced(T, 'forgive')];
    const applied = apply(T, { awkwardness: -25, affection: 10, trust: 6 });
    adjustTie(state, fromId, toId, { awkwardness: -25, affection: 5 });
    const peace = rival && peekTie(state, toId, fromId).affection > -35 && makePeace(state, toId, fromId);
    badge(T, peace ? 'Forgiven: Feud Ended' : 'Forgiven', applied, 'good');
    r.outcome = 'forgiven';
  } else {
    r.parts = [voiced(T, 'refuse')];
    badge(T, `Not Forgiven (${mercy}/20)`, apply(T, { respect: 1 }), 'bad');
    r.outcome = 'unforgiven';
  }
  r.summary += ` ${r.badges.map(badgeText).join(' ')}`;
}

// ---------------------------------------------------------------- the pipe

/**
 * `from` says one Lego block to `to`. Works identically for the player and for NPCs.
 * Mutates state (ties, facts, memories, chronicle, effects) and returns the voiced Reply.
 */
export function speak(state: SocialState, fromId: PersonId, toId: PersonId, block: Block, ctx: SpeakCtx = {}): Reply {
  const from = person(state, fromId);
  const to = person(state, toId);
  const r: Reply = {
    fromId, toId, block, outcome: 'said', said: [], parts: [], badges: [], reasons: [], followUps: [],
    witnesses: [], newFactIds: [], summary: '',
  };
  if (fromId === toId || !from.alive || !to.alive) {
    r.outcome = 'invalid';
    r.parts = [tx(to.alive ? 'You cannot talk to yourself.' : `${to.name} is beyond hearing.`)];
    return r;
  }
  // The speaker walks over and joins the listener's circle.
  from.at = to.at;
  from.group = to.group;
  let witnesses: PersonId[];
  if (ctx.witnesses) witnesses = ctx.witnesses.filter((w) => w !== fromId && w !== toId && person(state, w).alive);
  else if (block.verb === 'mock') witnesses = block.publicly ? overhearers(state, fromId, toId, true) : [];
  else if (ctx.private) witnesses = [];
  else witnesses = overhearers(state, fromId, toId, false);
  r.witnesses = witnesses;
  const loggedBefore = state.chronicleCount;
  state.talkCount++;
  state.stats.conversations++;
  const T: Turn = { state, fromId, toId, from, to, witnesses, salt: hash32(state.seed, state.talkCount, fromId, toId), r };
  if (ctx.motive !== undefined) T.motive = ctx.motive;

  switch (block.verb) {
    case 'ask_about': doAsk(T, block.topic); break;
    case 'tell_about': doTell(T, block); break;
    case 'report': doReport(T, block.factId); break;
    case 'flatter': doFlatter(T, block.target, block.tone); break;
    case 'escalate': doEscalate(T, block.move); break;
    case 'mock': doMock(T, block.target, block.publicly); break;
    case 'request': doRequest(T, block.what, block.leverageFactId ?? null); break;
    case 'offer': doOffer(T, block.what, block.amount, block.factId ?? null); break;
  }
  if (r.outcome === 'invalid') return r;
  if (state.words) {
    // Stock lines, said the way this town says them. Names of people and places are never reworded.
    for (const list of [r.said, r.parts]) {
      for (let i = 0; i < list.length; i++) {
        const part = list[i];
        if (part.t === 'text' || part.t === 'fact') list[i] = { ...part, text: inTownWords(state.words, part.text) };
      }
    }
  }

  if (!r.summary) r.summary = `${from.name} asked ${to.name}: "${partsText(r.said)}"`;
  from.recent.push({ card: block.verb, targetId: toId, day: state.day });
  if (from.recent.length > 48) from.recent.shift();
  adjustTie(state, toId, fromId, {});
  r.followUps = collectFollowUps(state, fromId, toId, r.parts);
  // Asked what they know of a story with a reason on record, the next question is "Why?".
  if (block.verb === 'ask_about' && block.topic.t === 'fact' && r.outcome === 'answered') {
    const asked = findFact(state, block.topic.id);
    const whyId = block.topic.id;
    if (asked && hasWhy(state, toId, asked, fromId) && !r.followUps.some((x) => x.block.verb === 'ask_about' && x.block.topic.t === 'why' && x.block.topic.id === whyId)) {
      const taken = r.followUps.some((x) => x.label === 'Why?');
      r.followUps.unshift({ label: taken ? 'Why did that happen?' : 'Why?', block: { verb: 'ask_about', topic: { t: 'why', id: whyId } }, hint: 'Ask what lay behind it' });
      if (r.followUps.length > 6) r.followUps.length = 6;
    }
  }
  if (to.isPlayer && !from.isPlayer) emit(state, { type: 'bark', speakerId: fromId, toId, text: partsText(r.said) });
  if (!ctx.silent) {
    const quote = r.parts.length > 0 && block.verb !== 'ask_about' ? ` ${to.short}: "${partsText(r.parts)}"` : '';
    const tags: string[] = [block.verb, r.outcome];
    if (from.isPlayer || to.isPlayer) tags.push('player');
    const last = r.summary.charAt(r.summary.length - 1);
    const stop = quote !== '' && last !== '.' && last !== '!' && last !== '?' && last !== '"' ? '.' : '';
    log(state, fromId, toId, ctx.card ?? block.verb, r.summary.trim() + stop + quote, r.badges.map(badgeText), tags);
    // Fallout logged while the talk was being resolved (a duel, a new rivalry) reads better after the line that caused it.
    const c = state.chronicle;
    const first = c.length - (state.chronicleCount - loggedBefore);
    if (first >= 0 && first < c.length - 1) {
      const own = c.pop() as ChronicleEntry;
      c.splice(first, 0, own);
      for (let i = first; i < c.length; i++) c[i].n = loggedBefore + 1 + (i - first);
    }
  }
  return r;
}

// ---------------------------------------------------------------- suggestions

function askLabel(state: SocialState, askerId: PersonId, targetId: PersonId, topic: Topic): string {
  switch (topic.t) {
    case 'self': return 'How are you?';
    case 'need': return 'What do you need?';
    case 'rumor': return 'Any news?';
    case 'why': return 'Why?';
    case 'place': return `Tell me about the ${placeOf(state, topic.id).name}.`;
    case 'fact': {
      const f = findFact(state, topic.id);
      return f ? `What do you know of this: "${factText(state, f, { speakerId: askerId, listenerId: targetId })}"?` : 'Tell me more about that.';
    }
    case 'person': {
      if (topic.id === askerId) return 'What do you make of me?';
      const n = nameOf(state, topic.id);
      if (topic.aspect === 'where') return `Where is ${n}?`;
      if (topic.aspect === 'like') return `What is ${n} like?`;
      if (topic.aspect === 'to_you') return `What is ${n} to you?`;
      return `Tell me about ${n}.`;
    }
  }
}

/** The instant follow-up blocks behind one clickable link in a reply. */
export function followUps(state: SocialState, askerId: PersonId, targetId: PersonId, part: Part): Suggestion[] {
  const mk = (topic: Topic): Suggestion => ({ label: askLabel(state, askerId, targetId, topic), block: { verb: 'ask_about', topic } });
  if (part.t === 'person') {
    if (part.id === askerId) return [mk({ t: 'person', id: askerId })];
    if (part.id === targetId) return [mk({ t: 'self' }), mk({ t: 'need' })];
    const out = [mk({ t: 'person', id: part.id, aspect: 'like' }), mk({ t: 'person', id: part.id, aspect: 'to_you' })];
    if (person(state, part.id).alive) out.unshift(mk({ t: 'person', id: part.id, aspect: 'where' }));
    return out;
  }
  if (part.t === 'place') return [mk({ t: 'place', id: part.id })];
  if (part.t === 'fact') {
    // A fact the speaker has a reason for can be asked after: "Why?" comes first.
    const f = findFact(state, part.id);
    const out = [mk({ t: 'fact', id: part.id })];
    if (f && hasWhy(state, targetId, f, askerId)) out.unshift({ ...mk({ t: 'why', id: part.id }), hint: 'Ask what lay behind it' });
    return out;
  }
  return [];
}

function collectFollowUps(state: SocialState, askerId: PersonId, targetId: PersonId, parts: Part[]): Suggestion[] {
  const out: Suggestion[] = [];
  const seen: string[] = [];
  // "Why?" leads, so a line full of names cannot crowd it out; a second one says which story it means.
  for (let i = 0; i < parts.length && out.length < 2; i++) {
    const p = parts[i];
    if (p.t !== 'fact') continue;
    const why = followUps(state, askerId, targetId, p)[0];
    if (why.block.verb !== 'ask_about' || why.block.topic.t !== 'why') continue;
    const label = out.length === 0 ? why.label : `Why "${p.text}"?`;
    if (seen.indexOf(label) >= 0 || out.some((s) => s.block.verb === 'ask_about' && s.block.topic.t === 'why' && s.block.topic.id === p.id)) continue;
    seen.push(label);
    out.push({ ...why, label });
  }
  seen.push('Why?');
  for (let i = 0; i < parts.length && out.length < 6; i++) {
    const p = parts[i];
    if (p.t === 'text' || (p.t === 'person' && (p.id === askerId || p.id === targetId))) continue;
    const f = followUps(state, askerId, targetId, p);
    for (let k = 0; k < f.length && out.length < 6; k++) {
      if (seen.indexOf(f[k].label) >= 0) continue;
      seen.push(f[k].label);
      out.push(f[k]);
    }
  }
  return out;
}

function deadKinOf(state: SocialState, pid: PersonId): PersonId[] {
  const out: PersonId[] = [];
  const kin = person(state, pid).kin;
  for (let i = 0; i < kin.length; i++) {
    if (!person(state, kin[i].to).alive && kin[i].kind !== 'rival' && out.indexOf(kin[i].to) < 0) out.push(kin[i].to);
  }
  return out;
}

/**
 * What can `playerId` say to `targetId` right now? `quick` is the 3-4 likeliest prompts (one
 * click each); `composer` lists every Lego slot. Only facts the player actually knows appear.
 */
export function suggestBlocks(state: SocialState, playerId: PersonId, targetId: PersonId): Suggestions {
  const target = person(state, targetId);
  const mine = knownFactsOf(state, playerId);
  const pov = { speakerId: playerId, listenerId: targetId };
  const quick: Suggestion[] = [];
  const push = (s: Suggestion) => {
    if (quick.length < 4 && !quick.some((q) => q.label === s.label)) quick.push(s);
  };
  const tToMe = peekTie(state, targetId, playerId);

  if (target.isGuard) {
    for (let i = mine.length - 1; i >= 0; i--) {
      const f = mine[i];
      if (isCrime(f) && f.subject !== playerId && target.handled.indexOf(f.id) < 0) {
        push({ label: `Report: ${factText(state, f, pov)}`, block: { verb: 'report', factId: f.id }, hint: 'Guards act on crimes they believe' });
        break;
      }
    }
  }
  const dead = deadKinOf(state, targetId);
  for (let d = 0; d < dead.length; d++) {
    for (let i = 0; i < mine.length; i++) {
      const f = mine[i];
      if (f.secret && f.truth && f.verb !== 'confided' && involves(f, dead[d])) {
        push({
          label: `Tell: I saw the ghost of ${nameOf(state, dead[d])} + proof: "${factText(state, f, pov)}"`,
          block: { verb: 'tell_about', claim: { verb: 'saw_ghost', subject: playerId, object: dead[d] }, supportFactId: f.id },
          hint: 'A claim backed by a private truth',
        });
        break;
      }
    }
  }
  if (tToMe.romance >= 55) push({ label: 'Kiss', block: { verb: 'escalate', move: 'kiss' }, hint: 'Romance is high' });
  else if (tToMe.romance >= 35) push({ label: 'Confess your feelings', block: { verb: 'escalate', move: 'confess' }, hint: 'Romance is warming' });
  if (tToMe.awkwardness >= 20 || tToMe.affection <= -20) push({ label: 'Apologise', block: { verb: 'offer', what: 'apology' }, hint: 'Mend the damage' });
  const theirs = knownFactsOf(state, targetId);
  for (let i = 0; i < theirs.length; i++) {
    if (theirs[i].kind === 'need' && !theirs[i].resolved && theirs[i].subject === targetId) {
      push({ label: 'What do you need?', block: { verb: 'ask_about', topic: { t: 'need' } }, hint: 'They have a problem' });
      break;
    }
  }
  for (let i = mine.length - 1; i >= 0; i--) {
    const f = mine[i];
    if (f.weight < 50 || f.subject === playerId || f.kind === 'need' || involves(f, targetId)) continue;
    const kinHit = (f.object !== null && kinKinds(state, targetId, f.object).length > 0) || kinKinds(state, targetId, f.subject).length > 0;
    if (kinHit || (f.place !== null && (target.work === f.place || target.home === f.place))) {
      push({ label: `Tell: ${factText(state, f, pov)}`, block: { verb: 'tell_about', factId: f.id }, hint: 'It concerns someone close to them' });
      break;
    }
  }
  push({ label: 'Any news?', block: { verb: 'ask_about', topic: { t: 'rumor' } }, hint: 'They share the juiciest thing they will trust you with' });
  push({ label: 'How are you?', block: { verb: 'ask_about', topic: { t: 'self' } }, hint: 'They lead with whatever is on their mind right now' });
  const best: FlatterTarget = target.isGuard ? 'skill' : target.sliders.honor > 50 ? 'honor' : target.sliders.cunning > 40 ? 'wit' : 'craft';
  push({ label: `Flatter their ${best}`, block: { verb: 'flatter', target: best, tone: 'subtle' }, hint: 'Safe opener' });
  push({ label: 'What do you make of me?', block: { verb: 'ask_about', topic: { t: 'person', id: playerId } } });

  // ---- composer
  const composer: Composer = {
    relevantPeople: [], relevantPlaces: [], askPeople: [], askPlaces: [], askFacts: [], tellFacts: [], claims: [], supports: [], reportFacts: [], leverage: [],
    flatterTargets: ['skill', 'looks', 'wit', 'honor', 'craft'],
    flatterTones: ['subtle', 'poetic', 'bold'],
    moves: ['touch', 'hug', 'kiss', 'confess'],
    mockTargets: ['weakness', 'defeat', 'greed', 'cowardice', 'lineage'],
    requests: ['favor', 'coin', 'duel', 'marriage'],
    offers: ['gift', 'coins', 'thanks', 'apology'],
  };
  for (let i = 0; i < state.people.length; i++) {
    const p = state.people[i];
    if (p.id === targetId) continue;
    composer.askPeople.push({ label: p.isPlayer ? 'me' : p.alive ? p.name : `${p.name} (dead)`, value: p.id });
  }
  for (let i = 0; i < state.places.length; i++) composer.askPlaces.push({ label: state.places[i].name, value: state.places[i].id });
  const relevant = relevantAskTopics(state, playerId, targetId);
  composer.relevantPeople = relevant.people;
  composer.relevantPlaces = relevant.places;
  const sorted = mine.slice().sort((a, b) => b.weight - a.weight || b.id - a.id);
  for (let i = 0; i < sorted.length && i < 40; i++) {
    const f = sorted[i];
    const label = (f.secret ? '[secret] ' : '') + (!f.truth ? '[lie] ' : '') + factText(state, f, pov);
    composer.askFacts.push({ label, value: f.id });
    composer.tellFacts.push({ label, value: f.id });
    if (!(f.kind === 'rumor' && f.sourceId === playerId)) composer.supports.push({ label, value: f.id });
    if (isCrime(f)) composer.reportFacts.push({ label, value: f.id });
    if (involves(f, targetId) && f.valence < 0 && f.subject !== playerId) composer.leverage.push({ label, value: f.id });
  }
  const claim = (label: string, c: ClaimSpec) => composer.claims.push({ label, value: c });
  for (let i = 0; i < state.people.length; i++) {
    const p = state.people[i];
    if (!p.alive) claim(`I saw the ghost of ${p.name}`, { verb: 'saw_ghost', subject: playerId, object: p.id });
  }
  const sp = spouseOf(state, targetId);
  for (let i = 0; i < state.people.length; i++) {
    const p = state.people[i];
    if (!p.alive || p.isPlayer || p.id === targetId) continue;
    claim(`${p.name} stole from you`, { verb: 'stole_from', subject: p.id, object: targetId });
    if (sp !== null && p.id !== sp) claim(`${p.name} began a secret affair with ${nameOf(state, sp)}`, { verb: 'affair_with', subject: p.id, object: sp });
    if (target.isGuard) claim(`${p.name} skimmed coin from the treasury`, { verb: 'skims', subject: p.id });
  }
  return { quick, composer };
}

// ---------------------------------------------------------------- curated "Ask about" chips

export interface RelevantTopics {
  people: RelevantOption<PersonId>[];
  places: RelevantOption<PlaceId>[];
}

const KIN_WHY: Record<KinKind, string> = {
  spouse: 'spouse', sibling: 'sibling', parent: 'parent', child: 'child', rival: 'rival', friend: 'friend', lover: 'lover',
};
const KIN_PULL: Record<KinKind, number> = { rival: 58, lover: 56, spouse: 52, sibling: 36, parent: 36, child: 36, friend: 26 };

/**
 * The handful of people and places actually worth asking `targetId` about right now, each
 * with the reason it made the cut. A UI shows these by default and keeps the full cast behind
 * an "All villagers / places..." toggle.
 *
 * Built only from what the asker can see or already knows (who is in earshot, public bonds,
 * facts the asker holds), so a chip never leaks a secret.
 */
export function relevantAskTopics(state: SocialState, askerId: PersonId, targetId: PersonId, limit = 5): RelevantTopics {
  const target = person(state, targetId);
  const asker = person(state, askerId);
  const n = state.people.length;
  const maxPeople = clamp(limit, 3, 8);
  const score: number[] = [];
  const top: number[] = [];
  const why: string[] = [];
  for (let i = 0; i < n; i++) { score.push(0); top.push(-1); why.push(''); }
  // `rank` picks the reason shown on the chip: a bond says more than "they were standing there".
  const add = (id: PersonId, pts: number, reason: string, rank: number): void => {
    if (id < 0 || id >= n || id === askerId || id === targetId) return;
    score[id] += pts;
    if (rank > top[id]) { top[id] = rank; why[id] = reason; }
  };
  const mine = knownFactsOf(state, askerId);

  // Who is standing right here.
  const close = overhearers(state, askerId, targetId, false);
  for (let i = 0; i < close.length; i++) add(close[i], 60, 'within earshot', 5);
  const around = overhearers(state, askerId, targetId, true);
  for (let i = 0; i < around.length; i++) if (close.indexOf(around[i]) < 0) add(around[i], 18, 'nearby', 1);

  // Their kin, rivals and lovers (a secret affair only if the asker is in on it).
  for (let i = 0; i < target.kin.length; i++) {
    const k = target.kin[i];
    if (k.kind === 'lover') {
      let hidden = false;
      let known = false;
      for (let j = 0; j < state.facts.length; j++) {
        const f = state.facts[j];
        if (f.verb !== 'affair_with' || !f.secret || !involves(f, targetId) || !involves(f, k.to)) continue;
        hidden = true;
        if (asker.knownFacts.has(f.id)) known = true;
      }
      if (hidden && !known) continue;
    }
    const dead = !person(state, k.to).alive;
    add(k.to, KIN_PULL[k.kind] + (dead ? 8 : 0), `their ${dead ? 'late ' : ''}${KIN_WHY[k.kind]}`, 6);
    // In-laws: the husband or wife of their own blood.
    if (k.kind === 'sibling' || k.kind === 'parent' || k.kind === 'child') {
      const theirs = person(state, k.to).kin;
      for (let j = 0; j < theirs.length; j++) {
        if (theirs[j].kind !== 'spouse') continue;
        const gone = !person(state, theirs[j].to).alive;
        add(theirs[j].to, 30 + (gone ? 8 : 0), `their ${gone ? 'late ' : ''}in-law`, 6);
      }
    }
  }

  // People in the stories the asker knows.
  const factPull: number[] = [];
  const factFresh: boolean[] = [];
  for (let i = 0; i < n; i++) { factPull.push(0); factFresh.push(false); }
  for (let i = 0; i < mine.length; i++) {
    const f = mine[i];
    if (f.kind === 'need' && f.resolved) continue;
    const fresh = state.day - f.day <= 6;
    const theirs = involves(f, targetId) || (f.place !== null && (f.place === target.work || f.place === target.home));
    if (!fresh && f.weight < 60 && !theirs) continue;
    const pull = div(f.weight, 3) + (fresh ? 10 : 0) + (theirs ? 25 : 0);
    const ids: (PersonId | null)[] = [f.subject, f.object];
    // Whoever works where it happened is part of the story too.
    if (f.place !== null && fresh) {
      for (let j = 0; j < n; j++) if (state.people[j].alive && !state.people[j].isPlayer && state.people[j].work === f.place) ids.push(j);
    }
    for (let j = 0; j < ids.length; j++) {
      const id = ids[j];
      if (id === null || id < 0 || id >= n) continue;
      if (pull > factPull[id]) { factPull[id] = pull; factFresh[id] = fresh; }
    }
  }
  for (let i = 0; i < n; i++) if (factPull[i] > 0) add(i, factPull[i], factFresh[i] ? 'in the latest news' : 'in a story you know', 4);

  for (let i = 0; i < n; i++) {
    const p = state.people[i];
    if (p.id === askerId || p.id === targetId) continue;
    // Open bad blood, or an obvious closeness.
    const t = peekTie(state, targetId, p.id);
    if (t.affection <= -40 || t.trust <= -40) add(p.id, 30, 'bad blood between them', 3);
    else if (t.affection >= 60) add(p.id, 18, 'close to them', 3);
    if (p.alive && !p.isPlayer) {
      if (p.work === target.work) add(p.id, 22, 'works alongside them', 2);
      else if (p.home === target.home) add(p.id, 14, 'shares their roof', 2);
      if (p.status >= 70) add(p.id, 6, 'village notable', 0);
    }
  }
  // The asker's own entanglements.
  for (let i = 0; i < asker.kin.length; i++) {
    const k = asker.kin[i];
    if (k.kind === 'rival' || k.kind === 'lover' || k.kind === 'spouse') add(k.to, 16, `your ${KIN_WHY[k.kind]}`, 1);
  }

  const order: PersonId[] = [];
  for (let i = 0; i < n; i++) if (score[i] > 0) order.push(i);
  order.sort((a, b) => score[b] - score[a] || a - b);
  if (order.length < 3) {
    // A thin day: pad with the village's best-known faces.
    const rest: PersonId[] = [];
    for (let i = 0; i < n; i++) {
      const p = state.people[i];
      if (score[i] === 0 && p.alive && !p.isPlayer && p.id !== askerId && p.id !== targetId) rest.push(i);
    }
    rest.sort((a, b) => state.people[b].status - state.people[a].status || a - b);
    for (let i = 0; i < rest.length && order.length < 3; i++) { why[rest[i]] = 'a neighbor'; order.push(rest[i]); }
  }
  // A crowded room must not push out kin and rivals: at most three chips are there only for standing near.
  const people: RelevantOption<PersonId>[] = [];
  const chip = (id: PersonId): RelevantOption<PersonId> => {
    const p = state.people[id];
    return { label: p.isPlayer ? 'the wanderer' : p.alive ? p.name : `${p.name} (dead)`, value: id, why: why[id] };
  };
  let bystanders = 0;
  let newsmakers = 0;
  for (let i = 0; i < order.length && people.length < maxPeople; i++) {
    const p = state.people[order[i]];
    if (why[p.id] === 'within earshot' && ++bystanders > 3) continue;
    if ((why[p.id] === 'in the latest news' || why[p.id] === 'in a story you know') && ++newsmakers > 2) continue;
    people.push(chip(p.id));
  }
  for (let i = 0; i < order.length && people.length < 3; i++) {
    let have = false;
    for (let j = 0; j < people.length; j++) if (people[j].value === order[i]) have = true;
    if (!have) people.push(chip(order[i]));
  }

  // Places: where they work, where you both stand, and wherever the news is.
  const pScore: Record<string, number> = {};
  const pTop: Record<string, number> = {};
  const pWhy: Record<string, string> = {};
  const addPlace = (id: PlaceId | null, pts: number, reason: string): void => {
    if (id === null) return;
    pScore[id] = (pScore[id] ?? 0) + pts;
    if (pts > (pTop[id] ?? 0)) { pTop[id] = pts; pWhy[id] = reason; }
  };
  addPlace(target.work, 50, 'where they work');
  addPlace(target.at, 40, 'where you are now');
  addPlace(target.home, 22, 'their home');
  for (let i = 0; i < mine.length; i++) {
    const f = mine[i];
    if (f.place === null) continue;
    if (f.kind === 'need') { if (!f.resolved) addPlace(f.place, 46, 'in ruins'); continue; }
    if (state.day - f.day <= 6) addPlace(f.place, 44, 'in the latest news');
  }
  const places: RelevantOption<PlaceId>[] = [];
  for (let i = 0; i < state.places.length; i++) {
    const pl = state.places[i];
    if (pl.ownerId === targetId) addPlace(pl.id, 20, 'theirs');
    if ((pScore[pl.id] ?? 0) > 0) places.push({ label: pl.name, value: pl.id, why: pWhy[pl.id] });
  }
  places.sort((a, b) => pScore[b.value] - pScore[a.value] || (a.value < b.value ? -1 : a.value > b.value ? 1 : 0));
  return { people, places: places.slice(0, 3) };
}

/** Did the listener weigh in on this (for UIs that want the "why" drawer)? */
export function explain(reasons: Reason[]): string[] {
  return reasons.map((x) => `${x.delta > 0 ? '+' : ''}${x.delta}  ${x.label}`);
}

export { debunk, recalls };
