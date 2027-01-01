/**
 * Reactions: what changes inside a person when they come to believe a fact, how a lie is
 * debunked, and the handful of relationship transitions (friends, rivals, lovers, wed, peace).
 * Player talk, NPC gossip and world events all funnel through these same functions.
 */

import { isVictim, trustCap, trustCeiling, trustCrater, holdsOffice } from './crime';
import { addFact, believes, describeFact, factOf, factText, impersonal, isCrime, knows, learnFact, noteDoubt, partsText, sparkOf, verifyClaim } from './facts';
import { clauseOf, whoIn } from './reasons';
import { clamp, div } from './rng';
import {
  addKin, adjustTie, badgeOf, emit, hasKin, isBloodKin, kinKinds, log, nameIn, nameOf, peekTie, person, placeOf, possOf,
  remember, removeKin, shiftMood, spouseOf, tieOf,
} from './ties';
import { MAX_RIVALS, MAX_RIVALS_PETTY } from './types';
import type { Badge, Fact, FactId, Motive, PersonId, SocialState, TieDelta, Verdict } from './types';

function closeness(state: SocialState, pid: PersonId, f: Fact): number {
  const L = person(state, pid);
  if (f.object === pid) return 10;
  if (f.place !== null) {
    const pl = placeOf(state, f.place);
    if (pl.ownerId === pid || L.work === f.place || L.home === f.place) return 10;
    if (pl.ownerId !== null && pl.ownerId !== f.subject && peekTie(state, pid, pl.ownerId).affection >= 30) return 6;
  }
  if (f.object !== null && (peekTie(state, pid, f.object).affection >= 30 || kinKinds(state, pid, f.object).length > 0)) return 6;
  if (f.communal && f.valence < 0 && holdsOffice(L)) return 8;
  return f.communal ? 5 : 3;
}

function rivalCount(state: SocialState, pid: PersonId): number {
  const kin = person(state, pid).kin;
  let n = 0;
  for (let i = 0; i < kin.length; i++) if (kin[i].kind === 'rival' && state.people[kin[i].to].alive && !state.people[kin[i].to].isPlayer) n++;
  return n;
}

/**
 * Has either of them the heart for another sworn enemy? A villager keeps up a couple of petty
 * feuds at most (one more for a real betrayal); past that they are merely disliked. Quarrels
 * with the player are always personal.
 */
export function roomForRival(state: SocialState, a: PersonId, b: PersonId, grave = false): boolean {
  if (person(state, a).isPlayer || person(state, b).isPlayer) return true;
  const cap = grave ? MAX_RIVALS : MAX_RIVALS_PETTY;
  return rivalCount(state, a) < cap && rivalCount(state, b) < cap;
}

export function makeRivals(state: SocialState, a: PersonId, b: PersonId, why: string, grave = false): boolean {
  if (a === b || hasKin(state, a, b, 'rival') || !roomForRival(state, a, b, grave)) return false;
  removeKin(state, a, b, 'friend');
  addKin(state, a, b, 'rival');
  state.stats.rivalries++;
  emit(state, { type: 'relationship', change: 'rivals', a, b });
  log(state, a, b, 'Rivalry', `${nameOf(state, a)} and ${nameOf(state, b)} are now rivals: ${why}.`, [], ['rivalry']);
  return true;
}

export function makePeace(state: SocialState, a: PersonId, b: PersonId): boolean {
  if (!hasKin(state, a, b, 'rival')) return false;
  removeKin(state, a, b, 'rival');
  state.stats.peaceMade++;
  emit(state, { type: 'relationship', change: 'peace', a, b });
  log(state, a, b, 'Peace', `${nameOf(state, a)} and ${nameOf(state, b)} buried their quarrel.`, [], ['peace']);
  return true;
}

export function makeFriends(state: SocialState, a: PersonId, b: PersonId): boolean {
  if (a === b || hasKin(state, a, b, 'friend') || hasKin(state, a, b, 'rival')) return false;
  addKin(state, a, b, 'friend');
  state.stats.friendships++;
  addFact(state, { verb: 'friends', subject: a, object: b, knowers: [a, b] });
  emit(state, { type: 'relationship', change: 'friends', a, b });
  log(state, a, b, 'Friendship', `${nameOf(state, a)} and ${nameOf(state, b)} have become fast friends.`, [], ['friendship']);
  return true;
}

/** Returns the new 'lovers' / 'affair_with' / 'kissed' fact. */
export function makeLovers(state: SocialState, a: PersonId, b: PersonId, witnesses: PersonId[]): Fact | null {
  if (hasKin(state, a, b, 'lover') || hasKin(state, a, b, 'spouse')) return null;
  addKin(state, a, b, 'lover');
  removeKin(state, a, b, 'rival');
  state.stats.romances++;
  const affair = spouseOf(state, a) !== null || spouseOf(state, b) !== null;
  const f = addFact(state, {
    verb: affair ? 'affair_with' : 'lovers', subject: a, object: b,
    secret: witnesses.length === 0, knowers: [a, b, ...witnesses],
  });
  emit(state, { type: 'relationship', change: 'lovers', a, b });
  log(state, a, b, 'Romance', `${nameOf(state, a)} and ${nameOf(state, b)} ${affair ? 'have begun an affair' : 'are now lovers'}.`, [], ['romance']);
  return f;
}

export function wed(state: SocialState, a: PersonId, b: PersonId): Fact {
  removeKin(state, a, b, 'lover');
  addKin(state, a, b, 'spouse');
  state.stats.weddings++;
  const everyone: PersonId[] = [];
  for (let i = 0; i < state.people.length; i++) if (state.people[i].alive) everyone.push(i);
  const f = addFact(state, { verb: 'wed', subject: a, object: b, knowers: [a, b, ...everyone] });
  emit(state, { type: 'relationship', change: 'wed', a, b });
  log(state, a, b, 'Wedding', `${nameOf(state, a)} and ${nameOf(state, b)} were wed before the whole village.`, [], ['wedding', 'romance']);
  for (let i = 0; i < everyone.length; i++) {
    if (everyone[i] !== a && everyone[i] !== b) onLearn(state, everyone[i], f, a);
  }
  return f;
}

/**
 * `pid` has just come to believe fact `f` (told by `fromId`, or -1 if they saw it).
 * Applies the emotional fallout and returns badges describing it.
 */
export function onLearn(state: SocialState, pid: PersonId, f: Fact, fromId: PersonId): Badge[] {
  const L = person(state, pid);
  const badges: Badge[] = [];
  if (L.isPlayer || !L.alive) return badges;
  if (impersonal(f)) {
    // Word from the road: it lifts or sinks the mood (hardest for those who answer for the town), and no tie moves.
    shiftMood(state, pid, div(f.valence * (holdsOffice(L) ? 8 : 5), 25));
    return badges;
  }
  if (f.subject === pid) return badges;
  const S = f.subject;
  const O = f.object;
  const push = (label: string, about: PersonId, applied: TieDelta, tone: Badge['tone']) => {
    let any = false;
    for (const _k in applied) { any = true; break; }
    if (any) badges.push(badgeOf(label, applied, tone, about === fromId ? undefined : about));
  };

  switch (f.verb) {
    case 'blew_up': case 'damaged': case 'assaulted': case 'stole_from':
    case 'repaired': case 'slew': case 'defended': case 'gifted': case 'skims': {
      const c = closeness(state, pid, f);
      const v = f.valence;
      const amp = 100 + (v < 0 ? div(Math.max(0, L.sliders.honor), 2) : 0);
      const violent = f.verb === 'blew_up' || f.verb === 'assaulted' || f.verb === 'damaged';
      const heroic = f.verb === 'slew' || f.verb === 'defended';
      const delta: TieDelta = {
        trust: div(v * c * 3 * amp, 10000),
        respect: div(v * c * 25 * amp, 100000) + (heroic ? 8 + div(Math.max(0, L.sliders.boldness), 10) : 0),
        affection: div(v * c * 25, 1000),
      };
      if (violent && v < 0) delta.fear = div(div(-v * c, 50) * (100 - L.sliders.boldness), 200);
      if (isCrime(f) && !f.resolved) {
        // Trust does not erode over a crime, it caves in: past the ceiling in one go.
        const cur = peekTie(state, pid, S).trust;
        // One crime leaves them furious rather than silent (below -60 they stop talking); a second one can do that.
        const target = Math.min(cur - trustCrater(state, L, f), trustCeiling(state, L, f));
        delta.trust = cur > -45 ? Math.max(target, -55) - cur : -15;
      }
      const applied = adjustTie(state, pid, S, delta);
      shiftMood(state, pid, div(v * c, 25));
      if (c >= 6 || person(state, S).isPlayer) {
        remember(state, pid, { aboutId: S, tag: v < 0 ? 'wronged' : 'helped', text: factText(state, f), feeling: clamp(div(v * c, 10), -100, 100), factId: f.id });
      }
      const label = v < 0 ? (c >= 10 ? 'Furious at' : 'Appalled at') : (c >= 10 ? 'Grateful to' : heroic ? 'Impressed by' : 'Approves of');
      push(`${label} ${nameIn(state, S)}`, S, applied, v < 0 ? 'bad' : 'good');
      break;
    }
    case 'kissed': case 'affair_with': {
      if (O === null) break;
      const wrongedByS = hasKin(state, pid, S, 'spouse') && O !== pid;
      const wrongedByO = hasKin(state, pid, O, 'spouse') && S !== pid;
      if (wrongedByS || wrongedByO) {
        const cheater = wrongedByS ? S : O;
        const other = wrongedByS ? O : S;
        push(`Betrayed by ${nameIn(state, cheater)}`, cheater, adjustTie(state, pid, cheater, { trust: -50, affection: -35, romance: -40, respect: -20 }), 'bad');
        push(`Hates ${nameIn(state, other)}`, other, adjustTie(state, pid, other, { trust: -30, affection: -45, respect: -20 }), 'bad');
        shiftMood(state, pid, -45);
        remember(state, pid, { aboutId: cheater, tag: 'betrayed', text: factText(state, f), feeling: -90, factId: f.id });
        makeRivals(state, pid, other, `${nameOf(state, other)} came between ${nameOf(state, pid)} and ${nameOf(state, cheater)}`, true);
      } else if (O !== pid) {
        const scorn = L.sliders.honor > -20 ? 8 + div(Math.max(0, L.sliders.honor), 10) : 0;
        const blood = isBloodKin(state, S, O) ? 10 : 0;
        if (scorn + blood > 0) {
          push(`Thinks less of ${nameIn(state, S)}`, S, adjustTie(state, pid, S, { respect: -(scorn + blood), trust: -5 }), 'bad');
          push(`Thinks less of ${nameOf(state, O)}`, O, adjustTie(state, pid, O, { respect: -(scorn + blood), trust: -3 }), 'bad');
        }
        for (const who of [S, O]) {
          const rival = who === S ? O : S;
          if (peekTie(state, pid, who).romance >= 40) {
            shiftMood(state, pid, -25);
            push(`Jealous of ${nameOf(state, rival)}`, rival, adjustTie(state, pid, rival, { affection: -20, trust: -10 }), 'bad');
          }
        }
      }
      break;
    }
    case 'lovers': case 'wed': {
      if (O === null || O === pid) break;
      for (const who of [S, O]) {
        const rival = who === S ? O : S;
        if (who === pid || rival === pid) continue;
        if (peekTie(state, pid, who).romance >= 40) {
          shiftMood(state, pid, -25);
          push(`Jealous of ${nameOf(state, rival)}`, rival, adjustTie(state, pid, rival, { affection: -20, trust: -10 }), 'bad');
          adjustTie(state, pid, who, { romance: -15 });
          if (L.traits.indexOf('jealous') >= 0 || L.sliders.boldness > 30) {
            makeRivals(state, pid, rival, `both wanted ${nameOf(state, who)}`, true);
          }
        }
      }
      break;
    }
    case 'bested': {
      if (O === null || O === pid) break;
      push(`Respects ${nameIn(state, S)}`, S, adjustTie(state, pid, S, { respect: 8 }), 'good');
      push(`Thinks less of ${nameOf(state, O)}`, O, adjustTie(state, pid, O, { respect: -6 }), 'bad');
      break;
    }
    case 'humiliated': {
      if (O === null || O === pid) break;
      const fond = peekTie(state, pid, O).affection >= 30;
      if (fond) push(`Angry at ${nameIn(state, S)}`, S, adjustTie(state, pid, S, { affection: -10, trust: -5 }), 'bad');
      else push(`Thinks less of ${nameOf(state, O)}`, O, adjustTie(state, pid, O, { respect: -5 }), 'bad');
      break;
    }
    case 'punished': {
      if (O === null || O === pid) break;
      push(`Thinks less of ${nameOf(state, O)}`, O, adjustTie(state, pid, O, { respect: -10, trust: -10 }), 'bad');
      break;
    }
    case 'feud': {
      if (O === null || O === pid) break;
      const lean = peekTie(state, pid, S).affection - peekTie(state, pid, O).affection;
      if (lean >= 30) push(`Sides against ${nameOf(state, O)}`, O, adjustTie(state, pid, O, { affection: -6 }), 'bad');
      else if (lean <= -30) push(`Sides against ${nameIn(state, S)}`, S, adjustTie(state, pid, S, { affection: -6 }), 'bad');
      break;
    }
    case 'saw_ghost': {
      if (O === null) break;
      const love = peekTie(state, pid, O).affection;
      if (love >= 40) {
        shiftMood(state, pid, 30);
        push('Believed!', S, adjustTie(state, pid, S, { trust: 22, affection: 12 }), 'good');
        remember(state, pid, { aboutId: S, tag: 'ghost', text: factText(state, f), feeling: 60, factId: f.id });
      }
      break;
    }
    case 'lied_to': {
      if (O === pid) break;
      push(`Distrusts ${nameIn(state, S)}`, S, adjustTie(state, pid, S, { trust: -8, respect: -4 }), 'bad');
      break;
    }
    case 'weirded': {
      push(`Wary of ${nameIn(state, S)}`, S, adjustTie(state, pid, S, { respect: -4, trust: -3 }), 'bad');
      break;
    }
    case 'exposed': {
      // Whoever brings a true charge earns the regard of the lawful; the crooked mark them and keep their distance.
      const honor = L.sliders.honor;
      if (O === pid) {
        // ...and whoever was exposed does not forget who did it.
        push(`Resents ${nameIn(state, S)}`, S, adjustTie(state, pid, S, { affection: -25, trust: -20, fear: 8 }), 'bad');
      } else if (holdsOffice(L) || honor >= 30) {
        push(`Respects ${nameIn(state, S)}`, S, adjustTie(state, pid, S, { respect: 10 + div(Math.max(0, honor), 10), trust: 6 }), 'good');
      } else if (honor <= -30) {
        push(`Wary of ${nameIn(state, S)}`, S, adjustTie(state, pid, S, { respect: 2, trust: -6, fear: 6 }), 'bad');
      } else {
        push(`Approves of ${nameIn(state, S)}`, S, adjustTie(state, pid, S, { respect: 4 }), 'good');
      }
      break;
    }
    case 'rose_to_chief': {
      // A seat is standing. Everyone marks it; whoever holds a seat of their own weighs a new peer.
      if (L.role === 'Chief') {
        const proud = L.traits.indexOf('proud') >= 0;
        push(proud ? `Measures ${nameIn(state, S)} as a rival` : `Greets ${nameIn(state, S)} as a peer`, S,
          adjustTie(state, pid, S, proud ? { respect: 12, trust: -8, affection: -6 } : { respect: 12, trust: 4 }), proud ? 'neutral' : 'good');
      } else {
        push(`Looks up to ${nameIn(state, S)}`, S, adjustTie(state, pid, S, { respect: 8 + (L.wants.indexOf('status') >= 0 ? 4 : 0) }), 'good');
      }
      break;
    }
    case 'confided':
      reconsider(state, pid, f);
      break;
    default:
      break;
  }
  return badges;
}

/**
 * `pid` now knows for certain that `f` is a lie. If they had believed it, it is a betrayal.
 * Returns the tie change toward the liar.
 */
export function debunk(state: SocialState, pid: PersonId, f: Fact): TieDelta {
  const L = person(state, pid);
  if (L.isPlayer || L.disbelieved.has(f.id)) return {};
  const had = believes(state, pid, f.id);
  const first = L.heardFrom[f.id];
  if (learnFact(state, pid, f.id, -1) && first !== undefined) L.heardFrom[f.id] = first;
  L.disbelieved.add(f.id);
  // The accused is cleared, and gets back the trust the story cost them.
  if (had && isCrime(f) && f.subject !== pid) adjustTie(state, pid, f.subject, { trust: trustCrater(state, L, f), affection: 8 });
  const liar = f.sourceId;
  if (liar === null || liar === pid) return {};
  const applied = adjustTie(state, pid, liar, had ? { trust: -45, affection: -30, respect: -15 } : { trust: -25, respect: -10 });
  state.stats.liesCaught++;
  remember(state, pid, { aboutId: liar, tag: 'lied_to', text: `${nameOf(state, liar)} lied: "${factText(state, f)}"`, feeling: had ? -80 : -40, factId: f.id });
  if (had) {
    shiftMood(state, pid, -35);
    let dup = false;
    for (let i = state.facts.length - 1; i >= 0 && !dup; i--) {
      const k = state.facts[i];
      dup = k.verb === 'lied_to' && k.subject === liar && k.object === pid;
    }
    if (!dup) addFact(state, { verb: 'lied_to', subject: liar, object: pid, knowers: [pid, liar] });
    log(state, pid, liar, 'Betrayal', `${L.name} learned that ${possOf(state, liar)} tale ("${factText(state, f)}") was a lie.`, [], ['lie', 'betrayal']);
  }
  return applied;
}

/** After learning who confided what to whom, re-examine every story that leaned on that secret. */
export function reconsider(state: SocialState, pid: PersonId, confided: Fact): void {
  if (confided.aboutId === null || confided.object === null) return;
  for (let i = 0; i < state.facts.length; i++) {
    const r = state.facts[i];
    if (r.truth || r.supportId !== confided.aboutId || r.sourceId !== confided.object) continue;
    if (believes(state, pid, r.id)) debunk(state, pid, r);
  }
}

export interface TellResult {
  status: 'known' | 'believed' | 'doubted' | 'caught';
  verdict: Verdict | null;
  badges: Badge[];
}

/** What moved a villager to do a thing, when they were playing no card of their own: the plain reason. */
function plainMotive(state: SocialState, key: 'ought' | 'duty' | 'justice', actorId: PersonId, targetId: PersonId): Motive | undefined {
  // The wanderer's reasons are their own: the town does not presume to know them.
  if (person(state, actorId).isPlayer) return undefined;
  return { cause: clauseOf(key, whoIn(state, actorId), whoIn(state, targetId)) };
}

function recordConfidence(state: SocialState, fromId: PersonId, toId: PersonId, f: Fact, witnesses: PersonId[], motive?: Motive): void {
  if (!f.secret || !f.truth || f.verb === 'confided') return;
  for (let i = 0; i < state.facts.length; i++) {
    const k = state.facts[i];
    if (k.verb === 'confided' && k.subject === fromId && k.object === toId && k.aboutId === f.id) return;
  }
  addFact(state, {
    verb: 'confided', subject: fromId, object: toId, aboutId: f.id, knowers: [fromId, toId, ...witnesses],
    ...sparkOf(motive ?? plainMotive(state, 'ought', fromId, toId)), instigator: fromId,
  });
}

/**
 * The one channel through which knowledge moves between two people. `from` tells `to` fact
 * `f` (optionally backed by a supporting fact); the listener judges it with verifyClaim and,
 * if convinced, learns it and reacts. Anyone listed in `witnesses` overhears and judges too.
 * `motive`: what moved the teller, recorded if the telling is itself worth a fact (a confidence).
 */
export function tellFact(state: SocialState, fromId: PersonId, toId: PersonId, f: Fact, supportId: FactId | null, witnesses: PersonId[], motive?: Motive): TellResult {
  const L = person(state, toId);
  if (L.isPlayer) {
    // The player makes up their own mind; hearing it is enough to be able to use it.
    const fresh = learnFact(state, toId, f.id, fromId);
    if (fresh) recordConfidence(state, fromId, toId, f, witnesses, motive);
    return { status: fresh ? 'believed' : 'known', verdict: null, badges: [] };
  }
  if (believes(state, toId, f.id)) return { status: 'known', verdict: null, badges: [] };

  const verdict = verifyClaim(state, fromId, toId, f, supportId ?? f.supportId);
  let result: TellResult;
  if (verdict.caught) {
    const applied = debunk(state, toId, f);
    const badges: Badge[] = [];
    if (verdict.liarId === fromId) badges.push(badgeOf('Caught Lying!', applied, 'bad'));
    else if (verdict.liarId !== null) badges.push(badgeOf(`Sees through ${possOf(state, verdict.liarId)} lie`, applied, 'bad', verdict.liarId));
    // The listener throws the proof straight back at an innocent re-teller.
    if (verdict.debunkFactId !== null && verdict.liarId !== fromId && !knows(state, fromId, verdict.debunkFactId)) {
      const proof = factOf(state, verdict.debunkFactId);
      learnFact(state, fromId, proof.id, toId);
      onLearn(state, fromId, proof, toId);
    }
    result = { status: 'caught', verdict, badges };
  } else if (verdict.believed) {
    learnFact(state, toId, f.id, fromId);
    recordConfidence(state, fromId, toId, f, witnesses, motive);
    result = { status: 'believed', verdict, badges: onLearn(state, toId, f, fromId) };
  } else {
    noteDoubt(state, toId, f.id, fromId);
    result = { status: 'doubted', verdict, badges: [] };
  }

  for (let i = 0; i < witnesses.length; i++) {
    const w = witnesses[i];
    const W = person(state, w);
    if (!W.alive || believes(state, w, f.id)) continue;
    if (W.isPlayer) { learnFact(state, w, f.id, fromId); continue; }
    const wv = verifyClaim(state, fromId, w, f, supportId ?? f.supportId);
    if (wv.caught) debunk(state, w, f);
    else if (wv.believed) { learnFact(state, w, f.id, fromId); onLearn(state, w, f, fromId); }
    else noteDoubt(state, w, f.id, fromId);
  }
  return result;
}

/** Trust left over from before a crime came to light never outlives it. Run nightly, and once at the start. */
export function settleTrust(state: SocialState): void {
  for (let i = 0; i < state.facts.length; i++) {
    const f = state.facts[i];
    if (!isCrime(f) || f.resolved) continue;
    for (let k = 0; k < state.people.length; k++) {
      const p = state.people[k];
      if (!p.alive || p.isPlayer || peekTie(state, k, f.subject).trust <= -25) continue;
      const cap = trustCap(state, k, f.subject);
      if (cap !== null && peekTie(state, k, f.subject).trust > cap) tieOf(state, k, f.subject).trust = cap;
    }
  }
}

const REOPEN_DAYS = 60;

/** Fined once and never made good: after a couple of months somebody may bring the case again (once). */
export function canReopen(state: SocialState, f: Fact): boolean {
  if (f.resolved || !isCrime(f) || person(state, f.subject).isPlayer || !person(state, f.subject).alive) return false;
  let trials = 0;
  let last = f.day;
  for (let i = 0; i < state.facts.length; i++) {
    const k = state.facts[i];
    if (k.verb === 'punished' && k.aboutId === f.id) { trials++; last = k.day; }
  }
  return trials === 1 && state.day - last >= REOPEN_DAYS;
}

/** Guard attention on a suspect; mirrored to the world as a 'heat' effect. */
export function addHeat(state: SocialState, suspectId: PersonId, amount: number): void {
  const total = clamp((state.heat[suspectId] ?? 0) + amount, 0, 100);
  state.heat[suspectId] = total;
  emit(state, { type: 'heat', suspectId, amount, total });
}

/**
 * A guard who believes a crime acts on it: raises heat, briefs the rest of the watch and, for
 * a villager suspect, hauls them before the Chief. Returns the severity. `motive`: what moved
 * whoever brought the charge (a guard acting on their own does their duty).
 */
export function actOnCrime(state: SocialState, guardId: PersonId, reporterId: PersonId, f: Fact, motive?: Motive): number {
  if (!isCrime(f)) return 0;
  const suspect = f.subject;
  const severity = clamp(div(-f.valence * 3, 4), 10, 100);
  state.stats.reports++;
  emit(state, { type: 'crime_reported', factId: f.id, suspectId: suspect, reporterId, guardId, severity });
  addHeat(state, suspect, severity);
  const guard = person(state, guardId);
  if (guard.handled.indexOf(f.id) < 0) guard.handled.push(f.id);
  for (let i = 0; i < state.people.length; i++) {
    const g = state.people[i];
    if (!g.isGuard || !g.alive || g.id === guardId) continue;
    if (g.handled.indexOf(f.id) < 0) g.handled.push(f.id);
    if (learnFact(state, g.id, f.id, guardId)) onLearn(state, g.id, f, guardId);
  }
  const S = person(state, suspect);
  if (!S.isPlayer && S.alive && suspect !== guardId && state.world && state.world.courts) {
    // A real court sits in this village: the guard files the charge and the bench does the rest.
    f.secret = false;
    shiftMood(state, suspect, -20);
    log(state, guardId, suspect, 'Justice', `${guard.name} wrote up a charge against ${S.name}: ${factText(state, f)}. The court at ${state.words?.court ?? 'the pavilion'} will hear it.`, [], ['justice', 'crime']);
    adjustTie(state, suspect, guardId, { fear: 15, affection: -10 });
    for (let i = 0; i < state.people.length; i++) {
      const J = state.people[i];
      if (!J.alive || J.isPlayer || J.id === suspect || J.id === guardId || J.knownFacts.has(f.id) || !(holdsOffice(J) || isVictim(state, J, f))) continue;
      if (!f.truth) tellFact(state, guardId, J.id, f, null, []);
      else if (learnFact(state, J.id, f.id, guardId)) onLearn(state, J.id, f, guardId);
    }
  } else if (!S.isPlayer && S.alive && suspect !== guardId) {
    const fine = clamp(S.coin, 0, 20);
    S.coin -= fine;
    S.status = clamp(S.status - 10, 0, 100);
    shiftMood(state, suspect, -30);
    const everyone: PersonId[] = [];
    for (let i = 0; i < state.people.length; i++) if (state.people[i].alive) everyone.push(i);
    // The charge is the reason for the fine; what moved whoever brought it is kept beside it.
    const moved = motive ?? plainMotive(state, reporterId === guardId ? 'duty' : 'justice', reporterId, suspect);
    const pf = addFact(state, {
      verb: 'punished', subject: guardId, object: suspect, aboutId: f.id, knowers: everyone,
      since: moved ? moved.cause : undefined, instigator: reporterId,
    });
    f.secret = false;
    log(state, guardId, suspect, 'Justice', `${partsText(describeFact(state, pf))} (${fine} coin). The charge: ${factText(state, f)}.`, [], ['justice', 'crime']);
    for (let i = 0; i < everyone.length; i++) {
      if (everyone[i] !== guardId && everyone[i] !== suspect) onLearn(state, everyone[i], pf, guardId);
    }
    adjustTie(state, suspect, guardId, { fear: 20, affection: -15 });
    // The charge is heard before the Chief, whoever keeps the books, and whoever it was done to.
    // A true one sticks; a false one is judged like any other story.
    for (let i = 0; i < everyone.length; i++) {
      const j = everyone[i];
      const J = person(state, j);
      if (J.isPlayer || j === suspect || j === guardId || J.knownFacts.has(f.id) || !(holdsOffice(J) || isVictim(state, J, f))) continue;
      if (!f.truth) tellFact(state, guardId, j, f, null, []);
      else if (learnFact(state, j, f.id, guardId)) onLearn(state, j, f, guardId);
    }
  }
  return severity;
}
