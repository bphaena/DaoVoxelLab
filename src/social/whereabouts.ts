/**
 * Where someone is, as far as the person asked can honestly say.
 *
 * A speaker knows three things: who is standing where they stand, what they saw (a `Sighting`:
 * someone walking out, and where that someone said they were going), and the common knowledge of
 * a small town (where each person works and sleeps). `whereKnowledge` answers from those and from
 * nothing else that would send the asker wrong:
 *
 *  - it never names the place the speaker is standing in, unless the person asked about is there;
 *  - "I saw them leave" is only ever said by someone who was there to see it, that same day, and
 *    only while it still leads to them (they are still on the way, or where they said);
 *  - the two places of a routine are given in the order of the hour: work first by day, home
 *    first in the evening.
 *
 * `said` is what the person ANNOUNCED on leaving. Hosts fill it with the truth today; a speaker
 * only ever repeats it, so a person who names one place and goes to another needs no change here.
 */
import type { Person, PersonId, Place, PlaceId, Sighting, SocialState } from './types';

export type Where =
  | { k: 'dead' }
  /** In the same place; `near` = in the same circle. */
  | { k: 'here'; near: boolean }
  /** The speaker watched them go. `said` = where they said they were going, or null. */
  | { k: 'saw_leave'; said: PlaceId | null }
  /** Where the speaker stands is where they ought to be at this hour, and they are not. */
  | { k: 'absent_here'; tryPlace: PlaceId | null }
  /** Between one place and another. */
  | { k: 'road' }
  /** What everyone knows: where they are at this hour, and where the rest of the day. */
  | { k: 'routine'; now: PlaceId; later: PlaceId | null };

function placeOf(state: SocialState, id: PlaceId): Place | null {
  const P = state.places;
  for (let i = 0; i < P.length; i++) if (P[i].id === id) return P[i];
  return null;
}

/** True for somewhere nobody is "at": the roads between doors, or a place this town does not have. */
export function isWay(state: SocialState, id: PlaceId): boolean {
  const p = placeOf(state, id);
  return p === null || p.way === true;
}

/** True under the sky (a square, a street, a field): the place's own `open` mark. */
export function isOpenAir(state: SocialState, id: PlaceId): boolean {
  const p = placeOf(state, id);
  return p !== null && p.open === true;
}

/**
 * Where a person is for the purposes of being found: where the host says (`state.afield`: out in
 * a field, or moved since the engine last looked), else the place the engine has them at.
 */
export function standingAt(state: SocialState, id: PersonId): PlaceId {
  const out = state.afield[id];
  return out !== undefined ? out : state.people[id].at;
}

/** Everyone alive and standing in `place` right now, but for `except`. */
export function witnessesAt(state: SocialState, place: PlaceId, except: PersonId): PersonId[] {
  const out: PersonId[] = [];
  const P = state.people;
  for (let i = 0; i < P.length; i++) if (P[i].alive && P[i].id !== except && standingAt(state, P[i].id) === place) out.push(P[i].id);
  return out;
}

/** Write down one departure, seen by `witnesses`. It replaces what was known of that person's last one. */
export function recordDeparture(state: SocialState, personId: PersonId, from: PlaceId, said: PlaceId | null, witnesses: PersonId[]): void {
  const s: Sighting = { left: from, day: state.day, tick: state.talkCount, said: said === from ? null : said, witnesses };
  state.sightings[personId] = s;
}

/**
 * `personId` is leaving `from`, and says they are going to `said` (null = they said nothing).
 * Everyone standing in `from` at this moment sees it. Call it BEFORE the person's place changes.
 * Leaving the road is not a departure: nobody stands there to see it, and it would only blot out
 * the last thing anyone did see.
 */
export function noteDeparture(state: SocialState, personId: PersonId, from: PlaceId, said: PlaceId | null): void {
  if (isWay(state, from)) return;
  recordDeparture(state, personId, from, said, witnessesAt(state, from, personId));
}

/** The last departure of `personId` that anyone saw today, or null. */
function seenToday(state: SocialState, personId: PersonId): Sighting | null {
  const s = state.sightings[personId];
  return s !== undefined && s.day === state.day ? s : null;
}

/** What `speakerId` can honestly say about where `aboutId` is. Reads the state, changes nothing. */
export function whereKnowledge(state: SocialState, speakerId: PersonId, aboutId: PersonId): Where {
  const X: Person = state.people[aboutId], me: Person = state.people[speakerId];
  if (!X.alive) return { k: 'dead' };
  if (speakerId === aboutId) return { k: 'here', near: true };
  const xAt = standingAt(state, aboutId), myAt = standingAt(state, speakerId);
  const together = X.group === me.group && X.at === me.at;
  // On the roads two people are only together if they are walking together.
  if (xAt === myAt && (together || !isWay(state, xAt))) return { k: 'here', near: together };

  const moving = isWay(state, xAt);
  const s = seenToday(state, aboutId);
  // What the speaker saw still leads to them: they have not come back, and they are on their way
  // or where they said. A place the speaker is standing in is never the answer (they are not here).
  if (s !== null && s.witnesses.indexOf(speakerId) >= 0 && xAt !== s.left) {
    if (s.said === null) return { k: 'saw_leave', said: null };
    if (s.said !== myAt && (moving || xAt === s.said)) return { k: 'saw_leave', said: s.said };
  }

  const day = state.phase === 'day';
  const now = day ? X.work : X.home, other = day ? X.home : X.work;
  if (now === myAt) return { k: 'absent_here', tryPlace: other !== myAt ? other : null };
  // On the way to a place they named when they set out: the town's talk has them on the road.
  if (moving && s !== null && s.said !== null) return { k: 'road' };
  return { k: 'routine', now, later: other !== now && other !== myAt ? other : null };
}

/** Every place an answer names (for checking that none of them is where the speaker stands). */
export function placesNamed(w: Where): PlaceId[] {
  if (w.k === 'saw_leave') return w.said === null ? [] : [w.said];
  if (w.k === 'absent_here') return w.tryPlace === null ? [] : [w.tryPlace];
  if (w.k === 'routine') return w.later === null ? [w.now] : [w.now, w.later];
  return [];
}
