/**
 * Autonomous NPC brains: utility AI over action cards.
 *
 * Twice a day (work hours, then supper at the inn) every villager scores every card it could
 * play against everyone in reach, from nothing but its own sliders, wants, ties and the facts
 * it knows. The winning card is turned into an ordinary dialogue Block and sent through the
 * very same speak() the player uses, so NPCs gossip, flirt, feud, report and lie under
 * identical rules, and every action lands in the chronicle.
 */

import { addFact, believes, factText, findFact, focusOf, impersonal, involves, isCrime, knownFactsOf, pruneFacts, type FactSpec } from './facts';
import { duelReady, speak } from './legoTalk';
import { actOnCrime, canReopen, makeFriends, makePeace, makeRivals, onLearn, roomForRival, settleTrust } from './react';
import { motiveClause, whoIn, type ReasonKey } from './reasons';
import { clamp, div, hash32, rngInt, rngShuffle } from './rng';
import {
  attractionOk, chemistry, committedElsewhere, countMemories, emit, hasKin, isBloodKin, kinKinds, kinSince, log, nameOf,
  peekTie, person, placeOf, recalls, remember, removeKin, spouseOf,
} from './ties';
import { isWay, recordDeparture, witnessesAt } from './whereabouts';
import type { Block, Fact, FactId, FlatterTone, MemoryEntry, MockTarget, Motive, Person, PersonId, PlaceId, Reason, Reply, SocialState, SpeakCtx } from './types';

export type CardId =
  | 'Chat' | 'AskNews' | 'GossipFact' | 'Flirt' | 'Court' | 'Confess' | 'Kiss' | 'Propose'
  | 'InsultRival' | 'StartFeud' | 'Challenge' | 'ReportCrime' | 'Arrest' | 'GiftFriend' | 'AskFavor'
  | 'CallInDebt' | 'SpreadSlander' | 'ExposeSecret' | 'ThankBenefactor' | 'MakeAmends';

export const ALL_CARDS: readonly CardId[] = [
  'Chat', 'AskNews', 'GossipFact', 'Flirt', 'Court', 'Confess', 'Kiss', 'Propose', 'InsultRival', 'StartFeud',
  'Challenge', 'ReportCrime', 'Arrest', 'GiftFriend', 'AskFavor', 'CallInDebt', 'SpreadSlander', 'ExposeSecret',
  'ThankBenefactor', 'MakeAmends',
];

export interface CardOption {
  card: CardId;
  targetId: PersonId;
  score: number;
  reasons: Reason[];
  block: Block | null;
  ctx: SpeakCtx;
  factId: number | null;
  /** One-line plain description: "Gossip to Madam Hu: Lin Fu gambled away ..." */
  label: string;
}

const MIN_SCORE = 16;

/** Days before the same card feels fresh again (toward the same person; half that toward anyone). */
const COOLDOWN: Partial<Record<CardId, number>> = {
  Chat: 1, AskNews: 2, Flirt: 2, Kiss: 2, Court: 4, InsultRival: 9, CallInDebt: 6, MakeAmends: 6, GiftFriend: 8,
  Challenge: 30, AskFavor: 8, SpreadSlander: 8, Confess: 8, StartFeud: 30, Propose: 10,
};

function has(p: Person, t: string): boolean {
  return p.traits.indexOf(t as never) >= 0;
}

function wants(p: Person, w: string): boolean {
  return p.wants.indexOf(w as never) >= 0;
}

class Scorer {
  reasons: Reason[] = [];
  score = 0;
  /** `key`: the stable name of a reason that can be the motive for a drama card (see reasons.ts). */
  add(label: string, delta: number, key?: ReasonKey): this {
    const d = Math.trunc(delta);
    if (d !== 0) this.reasons.push(key === undefined ? { label, delta: d } : { label, delta: d, key });
    this.score += d;
    return this;
  }
}

function flirtTone(p: Person): FlatterTone {
  return p.voice === 'courtly' || p.voice === 'pious' ? 'poetic' : p.voice === 'hothead' || p.voice === 'blunt' ? 'bold' : 'subtle';
}

function pickMock(state: SocialState, meId: PersonId, t: Person): MockTarget {
  const known = knownFactsOf(state, meId);
  for (let i = 0; i < known.length; i++) {
    if ((known[i].verb === 'bested' || known[i].verb === 'humiliated') && known[i].object === t.id) return 'defeat';
  }
  if (t.sliders.boldness < -20) return 'cowardice';
  if (t.sliders.greed > 30) return 'greed';
  if (t.sliders.honor > 40 || wants(t, 'family')) return 'lineage';
  return t.sliders.boldness > 30 ? 'cowardice' : 'weakness';
}

/**
 * Every card `pid` could play right now, scored, best first. Pure: reads state only (no RNG),
 * so a UI can show "why did they do that?" without disturbing the simulation.
 */
export function scoreCards(state: SocialState, pid: PersonId): CardOption[] {
  const me = person(state, pid);
  const out: CardOption[] = [];
  if (!me.alive || me.isPlayer) return out;
  const s = me.sliders;
  const player = person(state, state.playerId);

  const cooled = (sc: Scorer, card: CardId, targetId: PersonId): void => {
    const window = COOLDOWN[card] ?? 2;
    let same = false;
    let any = false;
    for (let i = me.recent.length - 1; i >= 0; i--) {
      const r = me.recent[i];
      if (r.card !== card) continue;
      const age = state.day - r.day;
      if (r.targetId === targetId && age <= window) same = true;
      if (age <= div(window, 2)) any = true;
    }
    if (same) sc.add('Did exactly this lately', -30);
    else if (any) sc.add('Did much the same lately', -12);
  };
  const offer = (card: CardId, targetId: PersonId, sc: Scorer, block: Block | null, label: string, ctx: SpeakCtx = {}, factId: number | null = null): void => {
    cooled(sc, card, targetId);
    out.push({ card, targetId, score: sc.score, reasons: sc.reasons, block, ctx: { ...ctx, card }, factId, label });
  };

  const known = knownFactsOf(state, pid);
  /** A recent duel between us takes the heat out of a quarrel for a while. */
  const settled = (otherId: PersonId): boolean => {
    for (let i = known.length - 1; i >= 0; i--) {
      const f = known[i];
      if (state.day - f.day > 25) break;
      if (f.verb === 'bested' && ((f.subject === pid && f.object === otherId) || (f.subject === otherId && f.object === pid))) return true;
    }
    return false;
  };

  const present: Person[] = [];
  for (let i = 0; i < state.people.length; i++) {
    const p = state.people[i];
    if (p.alive && p.id !== pid && !p.isPlayer && p.at === me.at) present.push(p);
  }

  for (let i = 0; i < present.length; i++) {
    const T = present[i];
    const t = peekTie(state, pid, T.id);
    const rival = hasKin(state, pid, T.id, 'rival');
    const near = T.group === me.group ? 1 : 0;
    const blood = isBloodKin(state, pid, T.id);
    const lovers = hasKin(state, pid, T.id, 'lover');
    const married = hasKin(state, pid, T.id, 'spouse');

    if (!rival && t.affection > -30) {
      offer('Chat', T.id, new Scorer().add('Passing the time', 14).add('Warmth', div(s.warmth, 5)).add('Likes them', div(t.affection, 6))
        .add('Awkward around them', -div(t.awkwardness, 3)).add('Same table', near * 6),
      { verb: 'ask_about', topic: { t: 'self' } }, `Chat with ${T.name}`);
    }
    if (t.trust >= 0 && !rival) {
      offer('AskNews', T.id, new Scorer().add('Curious', 6).add('Loves gossip', has(me, 'gossip') ? 16 : 0).add('Cunning', div(s.cunning, 6))
        .add('Trusts them', div(t.trust, 8)).add('Same table', near * 4),
      { verb: 'ask_about', topic: { t: 'rumor' } }, `Ask ${T.name} for news`, { private: true });
    }

    // ---- romance
    if (!blood && attractionOk(state, pid, T.id) && !rival) {
      const mine = committedElsewhere(state, pid, T.id) ? (s.honor > 0 ? 80 : 20) : 0;
      const theirs = committedElsewhere(state, T.id, pid) ? (s.honor > 0 ? 60 : 10) : 0;
      const chem = chemistry(state, pid, T.id);
      if (!lovers && !married) {
        offer('Flirt', T.id, new Scorer().add('Chemistry', chem).add('Romance', div(t.romance, 2)).add('Fondness', div(t.affection, 5))
          .add('Boldness', div(s.boldness, 6)).add('Wants love', wants(me, 'love') ? 12 : 0).add('Romantic', has(me, 'romantic') ? 8 : 0)
          .add('Awkwardness', -div(t.awkwardness, 2)).add('Already committed', -mine).add('They are taken', -theirs),
        { verb: 'flatter', target: 'looks', tone: flirtTone(me) }, `Flirt with ${T.name}`);
        if (t.romance >= 25 && me.coin >= 5) {
          offer('Court', T.id, new Scorer().add('Courting', 10).add('Romance', div(t.romance, 2)).add('Wants love', wants(me, 'love') ? 10 : 0)
            .add('Awkwardness', -div(t.awkwardness, 2)).add('Already committed', -mine).add('They are taken', -theirs),
          { verb: 'offer', what: 'gift' }, `Court ${T.name} with a gift`);
        }
        if (t.romance >= 45) {
          offer('Confess', T.id, new Scorer().add('Heart is full', div(t.romance, 2)).add('Boldness', div(s.boldness, 5)).add('Nerve', 5)
            .add('Awkwardness', -div(t.awkwardness, 2)).add('Already committed', -mine).add('They are taken', -theirs)
            .add('Was turned down before', -15 * countMemories(state, pid, T.id, 'rejected')),
          { verb: 'escalate', move: 'confess' }, `Confess love to ${T.name}`, { private: true });
        }
      } else if (lovers) {
        const since = state.day - kinSince(state, pid, T.id, 'lover');
        if (since >= 30 && t.romance >= 70 && spouseOf(state, pid) === null && spouseOf(state, T.id) === null && s.honor >= -20) {
          offer('Propose', T.id, new Scorer().add('Lovers for many days', 30).add('Romance', div(t.romance, 3)).add('Wants family', wants(me, 'family') ? 10 : 0),
            { verb: 'request', what: 'marriage' }, `Propose to ${T.name}`);
        }
        offer('Kiss', T.id, new Scorer().add('Sweethearts', 12).add('Romance', div(t.romance, 5)).add('Romantic', has(me, 'romantic') ? 6 : 0),
          { verb: 'escalate', move: 'kiss' }, `Steal a kiss from ${T.name}`, { private: true });
      }
    }

    // ---- hostility
    if (rival || t.affection <= -35) {
      const target = pickMock(state, pid, T);
      const publicly = s.boldness > 20;
      offer('InsultRival', T.id, new Scorer().add('Dislikes them', div(-t.affection, 3), 'dislikes').add('Boldness', div(s.boldness, 5), 'bold')
        .add('Hot temper', has(me, 'hot_tempered') ? 12 : 0, 'hot_temper').add('Rivals', rival ? 8 : 0, 'rivals').add('Warmth holds them back', -div(s.warmth, 4))
        .add('Fears them', -div(t.fear, 2)).add('Honor holds them back', -div(s.honor, 4)).add('Not worth the trouble', -6)
        .add('The duel settled it for now', settled(T.id) ? -40 : 0),
      { verb: 'mock', target, publicly }, `Mock ${T.name}'s ${target}${publicly ? ' in public' : ''}`);
    }
    if (!rival && t.affection <= -45 && t.trust <= -25 && roomForRival(state, pid, T.id)) {
      offer('StartFeud', T.id, new Scorer().add('Hatred has boiled over', 28, 'hatred').add('Boldness', div(s.boldness, 4), 'bold').add('Warmth holds them back', -div(s.warmth, 4)),
        { verb: 'mock', target: 'lineage', publicly: true }, `Swear a feud against ${T.name}`);
    }
    if (rival && s.boldness >= 15 && duelReady(state, pid, T.id) && (recalls(state, pid, T.id, 'mocked', 6) || recalls(state, pid, T.id, 'wronged', 6))) {
      offer('Challenge', T.id, new Scorer().add('Insult must be answered', 18, 'slight').add('Boldness', div(s.boldness, 4), 'bold')
        .add('Hot temper', has(me, 'hot_tempered') ? 15 : 0, 'hot_temper').add('Fears them', -div(t.fear, 2)).add('The duel settled it for now', settled(T.id) ? -40 : 0),
      { verb: 'request', what: 'duel' }, `Challenge ${T.name} to a duel`);
    }
    if (rival ? s.warmth >= 20 && s.honor >= 0 : t.awkwardness >= 10) {
      offer('MakeAmends', T.id, new Scorer().add('Wants to mend it', 8).add('Warmth', div(s.warmth, 4)).add('Honor', div(s.honor, 6))
        .add('Embarrassed', div(t.awkwardness, 3)).add('Pride', -div(s.boldness, 10)),
      { verb: 'offer', what: 'apology' }, `Apologise to ${T.name}`, { private: true });
    }

    // ---- favours and gifts
    if (t.affection >= 35 && me.coin >= 15 && !rival) {
      offer('GiftFriend', T.id, new Scorer().add('Fond of them', div(t.affection, 6)).add('Warmth', div(s.warmth, 5)).add('Greed', -div(s.greed, 4))
        .add('Their spirits are low', T.mood <= -20 ? 8 : 0),
        { verb: 'offer', what: 'gift' }, `Bring ${T.name} a gift`);
    }
    if (t.trust >= 25 && T.owedBy.indexOf(pid) < 0 && !rival) {
      offer('AskFavor', T.id, new Scorer().add('Could use a hand', 4).add('Cunning', div(s.cunning, 8)).add('Greed', div(s.greed, 8)).add('Likes them', div(t.affection, 10)),
        { verb: 'request', what: 'favor' }, `Ask ${T.name} for a favor`);
    }
    if (me.owedBy.indexOf(T.id) >= 0) {
      offer('CallInDebt', T.id, new Scorer().add('They owe me', 14).add('Greed', div(s.greed, 3)).add('Purse is light', me.coin < 15 ? 12 : 0).add('Likes them', -div(t.affection, 6)),
        { verb: 'request', what: 'coin' }, `Call in ${T.name}'s debt`);
    }
  }

  // ---- the player: only kind things come looking for you
  if (player.alive && !state.playerAway) {
    const tp = peekTie(state, pid, player.id);
    if (tp.romance >= 35 && !committedElsewhere(state, pid, player.id)) {
      offer('Flirt', player.id, new Scorer().add('Smitten with you', div(tp.romance, 2)).add('Boldness', div(s.boldness, 6)),
        { verb: 'flatter', target: 'looks', tone: flirtTone(me) }, 'Flirt with you');
    }
    if (tp.affection >= 50 && me.coin >= 15) {
      offer('GiftFriend', player.id, new Scorer().add('Fond of you', div(tp.affection, 5)).add('Warmth', div(s.warmth, 4)).add('Greed', -div(s.greed, 4)),
        { verb: 'offer', what: 'gift' }, 'Bring you a gift');
    }
  }

  // ---- facts they know
  let guard: Person | null = null;
  for (let i = 0; i < state.people.length; i++) {
    const g = state.people[i];
    if (g.isGuard && g.alive && g.id !== pid && (!guard || g.status > guard.status)) guard = g;
  }
  let bestGossip: { sc: Scorer; f: Fact; T: Person } | null = null;
  for (let i = 0; i < known.length; i++) {
    const f = known[i];
    const ownLie = !f.truth && f.sourceId === pid;
    if (!ownLie && !believes(state, pid, f.id)) continue;
    const done = me.handled.indexOf(f.id) >= 0;
    const culprit = f.subject;

    const goodDeed = f.verb === 'repaired' || f.verb === 'slew' || f.verb === 'defended';
    if (!done && goodDeed && f.valence >= 30 && culprit !== pid && person(state, culprit).alive && !(state.playerAway && culprit === player.id)) {
      const mineToo = f.object === pid || (f.place !== null && (me.work === f.place || me.home === f.place || placeOf(state, f.place).ownerId === pid));
      if (mineToo || (f.communal && s.warmth >= 0)) {
        offer('ThankBenefactor', culprit, new Scorer().add('A good turn deserves thanks', 40).add('It was done for me', mineToo ? 10 : 0)
          .add('Warmth', div(s.warmth, 4)).add('Honor', div(s.honor, 5)),
        { verb: 'offer', what: 'thanks', factId: f.id }, `Thank ${nameOf(state, culprit)}: ${factText(state, f)}`, {}, f.id);
      }
    }

    const reopen = !me.isGuard && s.honor >= 0 && guard !== null && guard.handled.indexOf(f.id) >= 0 && believes(state, guard.id, f.id) && canReopen(state, f);
    if ((!done || reopen) && isCrime(f) && !f.resolved && culprit !== pid && person(state, culprit).alive) {
      const tc = peekTie(state, pid, culprit);
      const personal = f.object === pid || (f.place !== null && (me.work === f.place || me.home === f.place));
      const sc = new Scorer().add('A crime should be answered', 30, 'justice').add('Honor', div(s.honor, 2), 'honor').add('Severity', div(-f.valence, 4), 'grave')
        .add('It hit home', personal ? 15 : 0, 'hit_home').add('Fond of the culprit', -div(Math.max(0, tc.affection), 2))
        .add('Afraid of the culprit', -div(tc.fear, 2)).add('The culprit is kin', kinKinds(state, pid, culprit).some((k) => k !== 'rival') ? -40 : 0)
        .add('Would enjoy seeing them fall', tc.affection <= -30 ? 15 : 0, 'spite').add('Fined, and never made it good', reopen ? 12 : 0, 'unpaid')
        .add('Only a whisper, and no proof', f.secret && !personal && state.world ? -state.world.hush : 0);
      if (me.isGuard) {
        offer('Arrest', culprit, sc.add('It is my duty', 30, 'duty'), null, `Act on the crime: ${factText(state, f)}`, {}, f.id);
      } else if (guard && guard.id !== culprit && (reopen || guard.handled.indexOf(f.id) < 0)) {
        offer('ReportCrime', guard.id, sc, { verb: 'report', factId: f.id }, `Report to ${guard.name}: ${factText(state, f)}`, { private: true }, f.id);
      }
    }

    const focus = focusOf(f);
    if (!done && f.secret && f.valence < 0 && focus !== pid && !involves(f, pid)) {
      const tx = peekTie(state, pid, focus);
      if (tx.affection <= -20 || hasKin(state, pid, focus, 'rival')) {
        const sp = spouseOf(state, focus);
        let ear: Person | null = null;
        for (let k = 0; k < present.length; k++) {
          const c = present[k];
          if (c.id === focus || c.knownFacts.has(f.id) || c.unsure.has(f.id)) continue;
          if (c.id === sp) { ear = c; break; }
          if (!ear || c.status > ear.status) ear = c;
        }
        if (ear) {
          offer('ExposeSecret', ear.id, new Scorer().add('A secret that would ruin an enemy', 22, 'ruin').add('Hates them', div(-tx.affection, 2), 'hates')
            .add('Cunning', div(s.cunning, 6), 'cunning').add('Honor holds them back', -div(s.honor, 6)),
          { verb: 'tell_about', factId: f.id }, `Expose to ${ear.name}: ${factText(state, f)}`, {}, f.id);
        }
      }
    }

    // Gossip: who here has not heard it, and how badly do I want to tell them?
    if (f.kind === 'need' && f.resolved) continue;
    if (f.weight < 20 || f.verb === 'confided') continue;
    if (involves(f, pid) && f.valence < 0 && !ownLie) continue;
    const tf = peekTie(state, pid, focus);
    // Word from the road has no one in it to spare or to spite.
    const personal = !impersonal(f);
    const base = new Scorer().add('Juicy', div(f.weight, 2), 'juicy').add('Loves gossip', has(me, 'gossip') ? 20 : 0, 'gossip').add('Stale', -clamp((state.day - f.day) * 2, 0, 60))
      .add('Sworn to secrecy', f.secret && s.honor > 0 ? -div(s.honor, 2) - 10 : 0)
      .add('Would hurt someone dear', personal && f.valence < 0 && tf.affection >= 40 ? -60 : 0)
      .add('Would hurt someone they dislike', personal && f.valence < 0 && tf.affection <= -20 ? 15 : 0, 'spite_told')
      .add('Proud of it', ownLie ? 10 : 0, 'proud').add('Not one for chatter', -12);
    for (let k = 0; k < present.length; k++) {
      const T = present[k];
      if (T.knownFacts.has(f.id) || T.unsure.has(f.id) || (personal && T.id === focus)) continue;
      const t = peekTie(state, pid, T.id);
      if (t.affection < -10) continue;
      const total = base.score + div(t.affection, 5) + div(t.trust, 5) + (T.group === me.group ? 4 : 0);
      if (!bestGossip || total > bestGossip.sc.score) {
        const sc = new Scorer();
        sc.reasons = base.reasons.slice();
        sc.score = base.score;
        sc.add('Likes the listener', div(t.affection, 5)).add('Trusts the listener', div(t.trust, 5)).add('Same table', T.group === me.group ? 4 : 0);
        bestGossip = { sc, f, T };
      }
    }
  }
  if (bestGossip) {
    offer('GossipFact', bestGossip.T.id, bestGossip.sc, { verb: 'tell_about', factId: bestGossip.f.id },
      `Gossip to ${bestGossip.T.name}: ${factText(state, bestGossip.f)}`, { private: true }, bestGossip.f.id);
  }

  // ---- slander: invent a crime for the person they hate most
  if (s.cunning >= 20 && s.honor <= 0) {
    let hated: PersonId | null = null;
    let worst = -29;
    for (let i = 0; i < me.ties.length; i++) {
      const t = me.ties[i];
      const p = person(state, t.to);
      if (!p.alive || p.isPlayer) continue;
      const a = t.affection - (hasKin(state, pid, t.to, 'rival') ? 20 : 0);
      if (a < worst) { worst = a; hated = t.to; }
    }
    // One lie per enemy: keep spreading the same story rather than inventing a new one each week.
    let lie: Fact | null = null;
    let lies = 0;
    if (hated !== null) {
      for (let i = 0; i < known.length; i++) {
        if (known[i].truth || known[i].sourceId !== pid) continue;
        lies++;
        if (known[i].subject === hated) lie = known[i];
      }
    }
    if (hated !== null && (lie !== null || lies < 3)) {
      let ear: Person | null = null;
      for (let k = 0; k < present.length; k++) {
        const c = present[k];
        if (c.id === hated || peekTie(state, c.id, hated).affection >= 40) continue;
        if (lie !== null && (c.knownFacts.has(lie.id) || c.unsure.has(lie.id) || lie.object === c.id)) continue;
        if (!ear || peekTie(state, pid, c.id).trust > peekTie(state, pid, ear.id).trust) ear = c;
      }
      if (ear) {
        const useTheft = hash32(state.seed, pid, hated, state.day) % 2 === 0;
        let victim: PersonId | null = null;
        if (useTheft) {
          for (let k = 0; k < state.people.length; k++) {
            const v = state.people[k];
            if (v.alive && !v.isPlayer && v.id !== pid && v.id !== hated && v.id !== ear.id && (victim === null || v.status > person(state, victim).status)) victim = v.id;
          }
        }
        const block: Block = lie !== null
          ? { verb: 'tell_about', factId: lie.id }
          : victim !== null
            ? { verb: 'tell_about', claim: { verb: 'stole_from', subject: hated, object: victim } }
            : { verb: 'tell_about', claim: { verb: 'skims', subject: hated } };
        offer('SpreadSlander', ear.id, new Scorer().add('Scheming', 8, 'scheming').add('Cunning', div(s.cunning, 4), 'cunning').add('No scruples', div(-s.honor, 3), 'no_scruples')
          .add('Hates the target', div(-worst, 3), 'hates').add('Has been caught lying', -25 * countMemories(state, pid, pid, 'caught')),
        block, `Slander ${nameOf(state, hated)} to ${ear.name}`, { private: true });
      }
    }
  }

  out.sort((a, b) => b.score - a.score || (a.card < b.card ? -1 : a.card > b.card ? 1 : a.targetId - b.targetId));
  return out;
}

/**
 * The wrong that rankles most: the worst thing `actor` remembers of `target` that is a fact on
 * record (the latest, of two that rankle alike), or null when they hold no such grudge.
 */
export function rootGrudge(state: SocialState, actorId: PersonId, targetId: PersonId): FactId | null {
  const memories = person(state, actorId).memories;
  let worst: MemoryEntry | null = null;
  for (let i = 0; i < memories.length; i++) {
    const m = memories[i];
    if (m.aboutId !== targetId || m.factId === null || m.feeling >= 0) continue;
    if (worst === null || m.feeling <= worst.feeling) worst = m;
  }
  return worst !== null ? worst.factId : null;
}

/** The drama cards (and plain gossip, which can spill a secret): what the villager does is recorded with its motive. */
const MOTIVE_CARDS: readonly CardId[] = ['InsultRival', 'StartFeud', 'Challenge', 'ReportCrime', 'Arrest', 'ExposeSecret', 'SpreadSlander', 'GossipFact'];

/** Who a card is aimed at: not always who it is played to (a report is made to a guard, about a culprit). */
function foeOf(state: SocialState, o: CardOption): PersonId {
  const told = o.block !== null && o.block.verb === 'tell_about' ? o.block : null;
  switch (o.card) {
    case 'ReportCrime':
    case 'Arrest': {
      const f = o.factId !== null ? findFact(state, o.factId) : null;
      return f ? f.subject : o.targetId;
    }
    case 'ExposeSecret': {
      const f = o.factId !== null ? findFact(state, o.factId) : null;
      return f ? focusOf(f) : o.targetId;
    }
    case 'SpreadSlander': {
      if (told && told.claim) return told.claim.subject;
      const f = told && told.factId !== undefined ? findFact(state, told.factId) : null;
      return f ? f.subject : o.targetId;
    }
    default:
      return o.targetId;
  }
}

/**
 * Why a villager is playing the card they chose: the reason that weighed most, in words, and
 * the wrong they hold against the other when there is one on record. A pure read of the scorer's
 * own reasons: it decides nothing.
 */
export function motiveOf(state: SocialState, actorId: PersonId, o: CardOption): Motive | undefined {
  if (MOTIVE_CARDS.indexOf(o.card) < 0) return undefined;
  const foe = foeOf(state, o);
  const gossip = o.card === 'GossipFact';
  const cause = motiveClause(o.reasons, whoIn(state, actorId), whoIn(state, foe), gossip ? 'gossip' : 'bad_blood');
  // Idle gossip is told to a listener, not at them: no grudge lies behind it.
  const grudge = gossip || foe === actorId ? null : rootGrudge(state, actorId, foe);
  // A lie told about them rankles too, but the lie is not what happened: only a wrong they believe in is named as the cause.
  return grudge !== null && believes(state, actorId, grudge) ? { cause, causeId: grudge } : { cause };
}

/** One villager picks and plays their best card. Returns what they did (or null: kept to themselves). */
export function actNpc(state: SocialState, pid: PersonId): { option: CardOption; reply: Reply | null } | null {
  const options = scoreCards(state, pid);
  if (options.length === 0) return null;
  // A little seeded noise among the front-runners so days do not repeat.
  let best: CardOption | null = null;
  let bestScore = -(1 << 30);
  for (let i = 0; i < options.length && i < 6; i++) {
    const noisy = options[i].score + rngInt(state, 10);
    if (noisy > bestScore) { bestScore = noisy; best = options[i]; }
  }
  if (!best || bestScore < MIN_SCORE) return null;
  const me = person(state, pid);
  me.recent.push({ card: best.card, targetId: best.targetId, day: state.day });
  if (me.recent.length > 48) me.recent.shift();
  const motive = motiveOf(state, pid, best);

  if (best.card === 'Arrest' && best.factId !== null) {
    const f = state.facts.find((x) => x.id === best.factId);
    if (f) {
      log(state, pid, f.subject, 'Arrest', `${me.name} acted on what they knew: "${factText(state, f)}".`, [], ['crime', 'justice']);
      actOnCrime(state, pid, pid, f, motive);
    }
    return { option: best, reply: null };
  }
  if (!best.block) return { option: best, reply: null };
  const reply = speak(state, pid, best.targetId, best.block, motive === undefined ? best.ctx : { ...best.ctx, motive });

  if (best.card === 'ExposeSecret' && best.factId !== null && me.handled.indexOf(best.factId) < 0) me.handled.push(best.factId);
  if (best.card === 'StartFeud') {
    makeRivals(state, pid, best.targetId, `${me.name} swore a feud`);
    // The wrong that rankles most is why (`rootGrudge`, as it stands once the words are out); the
    // hatred itself is kept beside it in words, and stands alone when no wrong is on record.
    const grudge = rootGrudge(state, pid, best.targetId);
    const feud: FactSpec = { verb: 'feud', subject: pid, object: best.targetId, knowers: [pid, best.targetId, ...reply.witnesses], instigator: pid };
    if (motive !== undefined) feud.cause = motive.cause;
    if (grudge !== null) feud.causeId = grudge;
    addFact(state, feud);
  }
  if (best.card === 'Confess' && (reply.outcome === 'weirded_out' || reply.outcome === 'let_down' || reply.outcome === 'refused_taken')) {
    remember(state, pid, { aboutId: best.targetId, tag: 'rejected', text: `${nameOf(state, best.targetId)} turned me down`, feeling: -40, factId: null });
  }
  if (best.card === 'SpreadSlander' && reply.outcome === 'caught_lying') {
    remember(state, pid, { aboutId: pid, tag: 'caught', text: 'I was caught in a lie', feeling: -30, factId: null });
  }
  return { option: best, reply };
}

// ---------------------------------------------------------------- the daily rhythm

const ERRAND_SPOTS: readonly PlaceId[] = ['inn', 'bakery', 'forge', 'hall', 'teahouse'];

function hasPlace(state: SocialState, id: PlaceId): boolean {
  for (let i = 0; i < state.places.length; i++) if (state.places[i].id === id) return true;
  return false;
}

function placeIndex(state: SocialState, id: PlaceId): number {
  for (let i = 0; i < state.places.length; i++) if (state.places[i].id === id) return i;
  return 0;
}

/** Where everyone gathers for supper. */
export function supperPlace(state: SocialState): PlaceId {
  if (hasPlace(state, 'inn')) return 'inn';
  for (let i = 0; i < state.places.length; i++) if (state.places[i].kind === 'public') return state.places[i].id;
  return state.places[0].id;
}

/**
 * Put everyone where the current phase says they are.
 *   day:     at work, in one circle per workplace; about a quarter run an errand elsewhere.
 *   evening: supper at the inn in shuffled tables of four; one guard stays on watch.
 * The player is never moved.
 */
export function positionPeople(state: SocialState): void {
  const npcs: Person[] = [];
  for (let i = 0; i < state.people.length; i++) {
    const p = state.people[i];
    if (p.alive && !p.isPlayer) npcs.push(p);
  }
  // Everyone sets out at once: who was standing where is read before anybody moves, and each
  // departure is written down with the truth of where that person went (whereabouts.ts).
  const from: PlaceId[] = [], seenBy: PersonId[][] = [];
  for (let i = 0; i < npcs.length; i++) {
    from.push(npcs[i].at);
    seenBy.push(witnessesAt(state, npcs[i].at, npcs[i].id));
  }
  const noteAll = (): void => {
    for (let i = 0; i < npcs.length; i++) {
      if (npcs[i].at !== from[i] && !isWay(state, from[i])) recordDeparture(state, npcs[i].id, from[i], npcs[i].at, seenBy[i]);
    }
  };
  if (state.phase === 'day') {
    for (let i = 0; i < npcs.length; i++) {
      const p = npcs[i];
      p.at = p.work;
      if (rngInt(state, 4) === 0) {
        const spot = ERRAND_SPOTS[rngInt(state, ERRAND_SPOTS.length)];
        if (hasPlace(state, spot)) p.at = spot;
      }
      p.group = placeIndex(state, p.at);
    }
    noteAll();
    return;
  }
  const inn = supperPlace(state);
  const guards = npcs.filter((p) => p.isGuard);
  const onWatch = guards.length > 1 ? guards[state.day % guards.length] : null;
  const diners: Person[] = [];
  for (let i = 0; i < npcs.length; i++) {
    const p = npcs[i];
    if (p === onWatch) { p.at = p.work; p.group = 900; continue; }
    p.at = inn;
    diners.push(p);
  }
  rngShuffle(state, diners);
  for (let i = 0; i < diners.length; i++) diners[i].group = 100 + div(i, 4);
  noteAll();
}

/** Everyone takes one turn, in seeded order. */
export function runPhase(state: SocialState): void {
  const order: PersonId[] = [];
  for (let i = 0; i < state.people.length; i++) {
    if (state.people[i].alive && !state.people[i].isPlayer) order.push(i);
  }
  rngShuffle(state, order);
  for (let i = 0; i < order.length; i++) {
    if (person(state, order[i]).alive) actNpc(state, order[i]);
  }
}

/** Night falls: moods settle, grudges cool, friendships and feuds are declared. (Exported for the sim bridge, which keeps its own clock.) */
export function endOfDay(state: SocialState): void {
  const n = state.people.length;
  for (let i = 0; i < n; i++) {
    const p = state.people[i];
    if (!p.alive || p.isPlayer) continue;
    const baseline = div(p.sliders.warmth, 5);
    p.mood += div(baseline - p.mood, 4);
    p.coin = clamp(p.coin + 3, 0, 150);
    if (p.handled.length > 80) p.handled.splice(0, p.handled.length - 80);
    for (let k = 0; k < p.ties.length; k++) {
      const t = p.ties[k];
      if (t.awkwardness > 0) t.awkwardness = Math.max(0, t.awkwardness - 2);
      if (t.fear > 0) t.fear -= 1;
      const bound = hasKin(state, p.id, t.to, 'lover') || hasKin(state, p.id, t.to, 'spouse');
      if (t.romance > 0 && !bound && state.day - t.lastDay > 6) t.romance -= 1;
      // Grudges cool when nobody feeds them (sworn rivals keep theirs).
      if (state.day - t.lastDay > 3 && !hasKin(state, p.id, t.to, 'rival')) {
        if (t.affection < 0) t.affection += 1;
        if (t.trust < 0) t.trust += 1;
      }
    }
  }
  for (let a = 1; a < n; a++) {
    const A = state.people[a];
    if (!A.alive || A.isPlayer) continue;
    for (let b = a + 1; b < n; b++) {
      const B = state.people[b];
      if (!B.alive || B.isPlayer) continue;
      const ab = peekTie(state, a, b);
      const ba = peekTie(state, b, a);
      const friend = hasKin(state, a, b, 'friend');
      const rival = hasKin(state, a, b, 'rival');
      const closer = isBloodKin(state, a, b) || hasKin(state, a, b, 'spouse') || hasKin(state, a, b, 'lover');
      if (!friend && !rival && !closer && ab.affection >= 45 && ba.affection >= 45 && ab.trust >= 30 && ba.trust >= 30) makeFriends(state, a, b);
      else if (friend && (ab.affection < 15 || ba.affection < 15 || ab.trust <= -15 || ba.trust <= -15)) removeKin(state, a, b, 'friend');
      if (rival && ab.affection > -10 && ba.affection > -10) makePeace(state, a, b);
      if (!rival && ab.affection <= -60 && ba.affection <= -60) makeRivals(state, a, b, 'they cannot stand each other');
      if (hasKin(state, a, b, 'lover') && (ab.romance < 20 || ba.romance < 20)) {
        removeKin(state, a, b, 'lover');
        emit(state, { type: 'relationship', change: 'parted', a, b });
        log(state, a, b, 'Parting', `${A.name} and ${B.name} have parted ways.`, [], ['romance']);
      }
    }
  }
  for (const key of Object.keys(state.heat)) {
    const id = Number(key);
    const next = state.heat[id] - 5;
    if (next <= 0) delete state.heat[id];
    else state.heat[id] = next;
  }
  relapse(state);
  settleTrust(state);
  pruneFacts(state);
}

/** Days a thief lies low before the chest calls again. */
const LIE_LOW_DAYS = 40;

/**
 * Greed does not retire. A villager who has already skimmed the treasury, and has the appetite
 * and the conscience for it, will sooner or later do it again; somebody always notices. This is
 * what keeps the watch in work: each new theft has to be noticed, passed on and reported.
 */
function relapse(state: SocialState): void {
  for (let i = 0; i < state.people.length; i++) {
    const p = state.people[i];
    if (!p.alive || p.isPlayer || p.sliders.greed < 30 || p.sliders.honor >= 0) continue;
    let last = -1;
    for (let k = 0; k < state.facts.length; k++) {
      const f = state.facts[k];
      if (f.verb === 'skims' && f.truth && f.subject === i) last = Math.max(last, f.day);
      if (f.verb === 'punished' && f.object === i && last >= 0) last = Math.max(last, f.day);
    }
    if (last < 0 || state.day - last < LIE_LOW_DAYS || rngInt(state, 12) !== 0) continue;
    const eyes: PersonId[] = [];
    for (let k = 0; k < state.people.length; k++) {
      const w = state.people[k];
      if (w.alive && !w.isPlayer && !w.isGuard && k !== i && kinKinds(state, k, i).every((x) => x === 'rival')) eyes.push(k);
    }
    if (eyes.length === 0) continue;
    const w = eyes[rngInt(state, eyes.length)];
    const f = addFact(state, { verb: 'skims', subject: i, tpl: '{S} [went back to skimming] the village treasury', knowers: [i, w] });
    log(state, i, null, 'Crime', `${factText(state, f)}. ${person(state, w).name} noticed.`, [], ['crime']);
    onLearn(state, w, f, -1);
  }
}

/** Run the NPCs for the current phase, then move the clock to the next one. */
export function advancePhase(state: SocialState): void {
  runPhase(state);
  if (state.phase === 'day') {
    state.phase = 'evening';
  } else {
    endOfDay(state);
    state.day++;
    state.phase = 'day';
  }
  positionPeople(state);
}

/** Advance through the rest of today (work hours and supper) to the next morning. */
export function advanceDay(state: SocialState): void {
  const day = state.day;
  let guard = 0;
  while (state.day === day && guard++ < 4) advancePhase(state);
}

export function advanceDays(state: SocialState, days: number): void {
  for (let i = 0; i < days; i++) advanceDay(state);
}
