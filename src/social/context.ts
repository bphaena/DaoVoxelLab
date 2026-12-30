/**
 * What matters to someone RIGHT NOW.
 *
 * "How are you?" must not be a lookup table. Before a villager answers small talk they rank
 * their live concerns, and lead with the most pressing one:
 *
 *   tier 1  who is standing within earshot (a rival, someone they distrust or fear, someone
 *           whose secret they are carrying)
 *   tier 2  a fresh crisis, witnessed crime or big deed they have not yet got off their chest
 *           with this listener
 *   tier 3  personal drama: a ruined workplace, a bitter rival, a new romance, a grief
 *   (tier 4 is "life is quiet": mood and, now and then, what they are after. legoTalk words it.)
 *
 * concernsOf() is a pure read. markAired() records that a concern was voiced, so the same
 * grievance does not open every conversation.
 */

import { believes, impersonal, involves, knownFactsOf } from './facts';
import { hasKin, kinSince, peekTie, person } from './ties';
import { MAX_AIRED } from './types';
import type { Fact, FactId, FactVerb, PersonId, SocialState } from './types';

export type ConcernKind =
  | 'hush' | 'hush_secret'
  | 'blame' | 'thanks' | 'crisis_bad' | 'crisis_good'
  | 'need' | 'rival' | 'love' | 'crush' | 'smitten' | 'grief';

export interface Concern {
  /** 1 = earshot, 2 = crisis / crime / deed, 3 = personal drama. */
  tier: 1 | 2 | 3;
  kind: ConcernKind;
  /** The person it is about (the bystander, the rival, the beloved...). */
  aboutId: PersonId | null;
  factId: FactId | null;
  /** Higher = more pressing, within a tier. */
  score: number;
  /** Aired-memory key (always scoped to the listener). */
  key: string;
  /** Days before they will lead with it again; -1 = once is enough. */
  again: number;
}

/** Events big enough to be the first thing out of someone's mouth. */
const CRISIS_VERBS: readonly FactVerb[] = [
  'blew_up', 'damaged', 'assaulted', 'stole_from', 'repaired', 'slew', 'defended', 'kissed', 'exposed', 'rose_to_chief', 'tidings',
];
/** Word from elsewhere is a crisis only when it is plainly good or bad news; the rest is ordinary gossip. */
const TIDINGS_STIR = 20;
/** How long a crisis stays the talk of the village. */
const CRISIS_DAYS = 6;
/** Bonds made on the first day are the authored backstory, not news. */
const FIRST_DAY = 1;

export function concernKey(kind: string, listenerId: PersonId, subject: number): string {
  return `${kind}:${listenerId}:${subject}`;
}

/** Has `speakerId` led with this within the last `again` days (-1 = ever)? */
export function hasAired(state: SocialState, speakerId: PersonId, key: string, again: number): boolean {
  const day = person(state, speakerId).aired[key];
  if (day === undefined) return false;
  return again < 0 || state.day - day <= again;
}

/** Remember that `speakerId` has led with this concern today. Oldest entries fall away. */
export function markAired(state: SocialState, speakerId: PersonId, key: string): void {
  const p = person(state, speakerId);
  if (p.isPlayer) return;
  p.aired[key] = state.day;
  const keys = Object.keys(p.aired);
  if (keys.length <= MAX_AIRED) return;
  keys.sort((a, b) => p.aired[a] - p.aired[b] || (a < b ? -1 : a > b ? 1 : 0));
  for (let i = 0; i < keys.length - MAX_AIRED; i++) delete p.aired[keys[i]];
}

/** Does `speakerId` hold something damaging on `aboutId` (and not on themselves)? */
function holdsSecretAbout(state: SocialState, known: Fact[], speakerId: PersonId, aboutId: PersonId): boolean {
  for (let i = 0; i < known.length; i++) {
    const f = known[i];
    if (f.valence >= 0 || f.resolved || involves(f, speakerId) || !involves(f, aboutId)) continue;
    // A true secret, or a crime they saw that has not yet been answered for.
    const damning = f.secret || (f.kind === 'witnessed_crime' && f.subject === aboutId);
    if (damning && believes(state, speakerId, f.id)) return true;
  }
  return false;
}

/**
 * Would the speaker rather not talk freely with this person listening?
 * 0 = no; otherwise how strongly (a damaging secret scores highest).
 */
export function waryOf(state: SocialState, speakerId: PersonId, bystanderId: PersonId, known?: Fact[]): { score: number; secret: boolean } {
  if (bystanderId === speakerId) return { score: 0, secret: false };
  const t = peekTie(state, speakerId, bystanderId);
  let score = 0;
  if (hasKin(state, speakerId, bystanderId, 'rival')) score = 70;
  if (t.trust <= -25) score = Math.max(score, 40 - t.trust);
  if (t.affection <= -35) score = Math.max(score, 30 - t.affection);
  if (t.fear >= 40) score = Math.max(score, 20 + t.fear);
  const secret = holdsSecretAbout(state, known ?? knownFactsOf(state, speakerId), speakerId, bystanderId);
  if (secret) score = Math.max(score, 60) + 40;
  return { score, secret };
}

/**
 * Everything on `speakerId`'s mind that they would lead with when `listenerId` asks how they
 * are, most pressing first. `bystanders` = who else can hear. Already-aired concerns are left out
 * unless `includeAired` is set.
 */
export function concernsOf(
  state: SocialState, speakerId: PersonId, listenerId: PersonId, bystanders: PersonId[], includeAired = false,
): Concern[] {
  const me = person(state, speakerId);
  const out: Concern[] = [];
  const known = knownFactsOf(state, speakerId);
  const toListener = peekTie(state, speakerId, listenerId);
  const push = (c: Concern): void => {
    if (includeAired || !hasAired(state, speakerId, c.key, c.again)) out.push(c);
  };

  // ---- tier 1: who is standing right there
  for (let i = 0; i < bystanders.length; i++) {
    const b = bystanders[i];
    if (b === speakerId || b === listenerId || !person(state, b).alive) continue;
    const w = waryOf(state, speakerId, b, known);
    if (w.score <= 0) continue;
    push({
      tier: 1, kind: w.secret ? 'hush_secret' : 'hush', aboutId: b, factId: null, score: w.score,
      key: concernKey('hush', listenerId, b), again: 0,
    });
  }

  // ---- tier 2: a fresh crisis, crime or great deed, not yet aired to this listener
  for (let i = 0; i < known.length; i++) {
    const f = known[i];
    if (CRISIS_VERBS.indexOf(f.verb) < 0 || state.day - f.day > CRISIS_DAYS) continue;
    if (!believes(state, speakerId, f.id)) continue;
    // Word from the road is nobody's doing: whoever knows it talks of it, and blames no one.
    const news = impersonal(f);
    if (news ? Math.abs(f.valence) < TIDINGS_STIR : f.subject === speakerId) continue;
    const mine = f.object === speakerId || (f.place !== null && (f.place === me.work || f.place === me.home));
    // A good deed to the town was no kindness to the one it was done to: the exposed do not give thanks.
    const sore = f.verb === 'exposed' && f.object === speakerId;
    let kind: ConcernKind;
    if (news) {
      kind = f.valence < 0 ? 'crisis_bad' : 'crisis_good';
    } else if (sore && f.subject !== listenerId) {
      continue;
    } else if (f.subject === listenerId) {
      if (f.valence < 0 || sore) {
        // The meek do not confront someone who frightens them.
        if (toListener.fear >= 50 && me.sliders.boldness < 40) continue;
        kind = 'blame';
      } else {
        if (toListener.affection < -20) continue;
        // One Chief does not cheer another into a seat.
        if (f.verb === 'rose_to_chief' && me.role === 'Chief') continue;
        // Thanks are for what was done for us. A seat won, or a deed done in another town, is simply good to hear.
        kind = f.afar || f.verb === 'rose_to_chief' ? 'crisis_good' : 'thanks';
      }
    } else {
      // A secret stays a secret: only vent it to someone they would tell anyway.
      if (f.secret && toListener.trust < 30) continue;
      // Nobody gossips about the bystander's deeds in front of the bystander.
      if (f.valence < 0 && (bystanders.indexOf(f.subject) >= 0 || (f.object !== null && bystanders.indexOf(f.object) >= 0))) continue;
      kind = f.valence < 0 ? 'crisis_bad' : 'crisis_good';
    }
    push({
      tier: 2, kind, aboutId: news ? null : f.subject, factId: f.id,
      score: f.weight + (mine ? 30 : 0) + (!news && f.subject === listenerId ? 25 : 0) + (CRISIS_DAYS - (state.day - f.day)) * 4,
      key: concernKey('fact', listenerId, f.id), again: -1,
    });
  }

  // ---- tier 3: personal drama
  for (let i = 0; i < known.length; i++) {
    const f = known[i];
    if (f.kind !== 'need' || f.resolved || f.place === null) continue;
    if (f.subject !== speakerId && f.place !== me.work && f.place !== me.home) continue;
    push({ tier: 3, kind: 'need', aboutId: null, factId: f.id, score: 90, key: concernKey('need', listenerId, f.id), again: 2 });
  }
  let crush: PersonId = -1;
  let crushHeat = 44;
  for (let i = 0; i < me.ties.length; i++) {
    const t = me.ties[i];
    const other = state.people[t.to];
    if (other === undefined || other.id === speakerId) continue;
    const committed = hasKin(state, speakerId, other.id, 'lover') || hasKin(state, speakerId, other.id, 'spouse');
    if (other.alive && !committed && t.romance > crushHeat) { crushHeat = t.romance; crush = other.id; }
  }
  for (let i = 0; i < me.kin.length; i++) {
    const k = me.kin[i];
    const other = person(state, k.to);
    const age = state.day - k.since;
    if (k.kind === 'rival' && other.alive && other.id !== listenerId) {
      push({ tier: 3, kind: 'rival', aboutId: other.id, factId: null, score: 60 + (age <= 5 ? 25 : 0), key: concernKey('rival', listenerId, other.id), again: 6 });
    } else if ((k.kind === 'lover' || k.kind === 'spouse') && other.alive && age <= 10 && k.since > FIRST_DAY) {
      if (other.id === listenerId) {
        push({ tier: 3, kind: 'smitten', aboutId: other.id, factId: null, score: 85, key: concernKey('smitten', listenerId, other.id), again: 3 });
      } else if (!secretLove(known, speakerId, other.id) || toListener.trust >= 40) {
        push({ tier: 3, kind: 'love', aboutId: other.id, factId: null, score: 75 - age * 2, key: concernKey('love', listenerId, other.id), again: 10 });
      }
    } else if (!other.alive && k.kind !== 'rival' && k.kind !== 'friend' && toListener.trust >= 0 && toListener.affection >= 0) {
      push({ tier: 3, kind: 'grief', aboutId: other.id, factId: null, score: 40 + (k.kind === 'spouse' ? 15 : 0), key: concernKey('grief', listenerId, other.id), again: 8 });
    }
  }
  if (crush >= 0) {
    if (crush === listenerId) {
      push({ tier: 3, kind: 'smitten', aboutId: crush, factId: null, score: 55, key: concernKey('smitten', listenerId, crush), again: 3 });
    } else if (toListener.trust >= 35 && bystanders.indexOf(crush) < 0) {
      push({ tier: 3, kind: 'crush', aboutId: crush, factId: null, score: 50, key: concernKey('crush', listenerId, crush), again: 6 });
    }
  }

  out.sort((a, b) => a.tier - b.tier || b.score - a.score || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return out;
}

/** Is the bond between these two itself a secret (an affair nobody is meant to know of)? */
function secretLove(known: Fact[], a: PersonId, b: PersonId): boolean {
  for (let i = 0; i < known.length; i++) {
    const f = known[i];
    if (f.verb === 'affair_with' && f.secret && involves(f, a) && involves(f, b)) return true;
  }
  return false;
}

/** Days since two people became `kind` to each other, or -1. */
export function bondAge(state: SocialState, a: PersonId, b: PersonId, kind: 'rival' | 'lover' | 'spouse' | 'friend'): number {
  const since = kinSince(state, a, b, kind);
  return since < 0 ? -1 : state.day - since;
}
