/**
 * Who does whom believe to be a crook, and what that does to trust.
 *
 * One definition shared by ties (nobody can be charmed back into trusting a known thief),
 * reactions (how hard the news lands) and stance (what gets said about them). A crime stays
 * open until it is made good (`resolved`), whether or not the watch has fined anybody.
 */

import { div } from './rng';
import type { Fact, FactVerb, Person, PersonId, SocialState } from './types';

const CRIME_VERBS: readonly FactVerb[] = ['blew_up', 'damaged', 'assaulted', 'stole_from', 'skims'];

export function isCrime(f: Fact): boolean {
  return f.valence <= -40 && CRIME_VERBS.indexOf(f.verb) >= 0;
}

/** A crime `pid` believes in, by someone else, that has not been made good. */
export function isOpenCrimeTo(p: Person, f: Fact): boolean {
  return f.subject !== p.id && !f.resolved && isCrime(f) && p.knownFacts.has(f.id) && !p.disbelieved.has(f.id);
}

/** The worst open crime `believer` holds against `culprit` (their own injury first), or null. */
export function openCrimeOf(state: SocialState, believer: PersonId, culprit: PersonId): Fact | null {
  const p = state.people[believer];
  let best: Fact | null = null;
  let bestScore = -1;
  for (let i = 0; i < state.facts.length; i++) {
    const f = state.facts[i];
    if (f.subject !== culprit || !isOpenCrimeTo(p, f)) continue;
    const score = -f.valence + (isVictim(state, p, f) ? 60 : 0);
    if (score > bestScore) { bestScore = score; best = f; }
  }
  return best;
}

export function isVictim(state: SocialState, p: Person, f: Fact): boolean {
  if (f.object === p.id) return true;
  if (f.place === null) return false;
  if (p.work === f.place || p.home === f.place) return true;
  for (let i = 0; i < state.places.length; i++) if (state.places[i].id === f.place) return state.places[i].ownerId === p.id;
  return false;
}

/** The village chest is these people's business: the Chief, whoever keeps the books, the watch. */
export function holdsOffice(p: Person): boolean {
  return p.isGuard || p.role === 'Chief' || p.role === 'Scribe';
}

function bonded(p: Person, other: PersonId): boolean {
  for (let i = 0; i < p.kin.length; i++) {
    const k = p.kin[i];
    if (k.to === other && k.kind !== 'rival' && k.kind !== 'friend') return true;
  }
  return false;
}

/** The most trust `p` can hold in the culprit while the crime stands open. Always below zero. */
export function trustCeiling(state: SocialState, p: Person, f: Fact): number {
  if (bonded(p, f.subject)) return -5;
  return isVictim(state, p, f) || (f.communal && holdsOffice(p)) || p.sliders.honor >= 50 ? -25 : -15;
}

/** The lowest of those ceilings over everything `believer` holds against `culprit`, or null. */
export function trustCap(state: SocialState, believer: PersonId, culprit: PersonId): number | null {
  const p = state.people[believer];
  if (p.isPlayer || p.knownFacts.size === 0) return null;
  let cap: number | null = null;
  for (let i = 0; i < state.facts.length; i++) {
    const f = state.facts[i];
    if (f.subject !== culprit || !isOpenCrimeTo(p, f)) continue;
    const c = trustCeiling(state, p, f);
    if (cap === null || c < cap) cap = c;
  }
  return cap;
}

/** How much trust the news of this crime destroys in `p` (a positive number). */
export function trustCrater(state: SocialState, p: Person, f: Fact): number {
  let d = 20 + div(-f.valence, 4) + div(Math.max(0, p.sliders.honor), 4);
  if (isVictim(state, p, f)) d += 15;
  if (f.communal && holdsOffice(p)) d += 15;
  if (p.sliders.honor <= -20) d -= 12;
  if (bonded(p, f.subject)) d -= 15;
  return Math.max(12, d);
}
