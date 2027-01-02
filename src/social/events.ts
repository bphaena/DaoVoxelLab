/**
 * World -> social. The game reports what physically happened (a wall fell, a monster died);
 * this turns it into facts in the heads of whoever saw it, and lets them react. Nothing else
 * in the social engine needs to know the 3D world exists.
 */

import { addFact, describeFact, learnFact, partsText } from './facts';
import { finishDuel } from './legoTalk';
import { actOnCrime, onLearn } from './react';
import { badgeText, log, person, placeOf, presentAt, shiftMood, peekTie } from './ties';
import type { Badge, Fact, PersonId, PlaceId, SocialState, WorldEvent } from './types';
import { noteDeparture } from './whereabouts';

function hasPlace(state: SocialState, id: PlaceId): boolean {
  for (let i = 0; i < state.places.length; i++) if (state.places[i].id === id) return true;
  return false;
}

function uniqueLiving(state: SocialState, ids: PersonId[], except: PersonId): PersonId[] {
  const out: PersonId[] = [];
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    if (id === except || id < 0 || id >= state.people.length || !state.people[id].alive || out.indexOf(id) >= 0) continue;
    out.push(id);
  }
  return out;
}

/** Owner, workers and residents: the people a building belongs to. */
export function stakeholders(state: SocialState, place: PlaceId): PersonId[] {
  const out: PersonId[] = [];
  const owner = hasPlace(state, place) ? placeOf(state, place).ownerId : null;
  for (let i = 0; i < state.people.length; i++) {
    const p = state.people[i];
    if (p.alive && !p.isPlayer && (p.id === owner || p.work === place || p.home === place)) out.push(p.id);
  }
  return out;
}

/** Witnesses see it first-hand, react, and any guard among them acts on the spot. */
function witnessed(state: SocialState, f: Fact, witnesses: PersonId[], card: string, tags: string[]): void {
  const badges: string[] = [];
  for (let i = 0; i < witnesses.length; i++) {
    const got: Badge[] = onLearn(state, witnesses[i], f, -1);
    for (let k = 0; k < got.length && badges.length < 4; k++) badges.push(`${person(state, witnesses[i]).short}: ${badgeText(got[k])}`);
  }
  const names = witnesses.slice(0, 4).map((w) => person(state, w).name).join(', ');
  const seen = witnesses.length === 0 ? 'Nobody saw.' : `Seen by ${names}${witnesses.length > 4 ? ` and ${witnesses.length - 4} more` : ''}.`;
  log(state, f.subject, f.object, card, `${partsText(describeFact(state, f))}. ${seen}`, badges, tags);
  for (let i = 0; i < witnesses.length; i++) {
    const w = person(state, witnesses[i]);
    if (w.isGuard && w.alive && w.id !== f.subject && w.handled.indexOf(f.id) < 0) actOnCrime(state, w.id, w.id, f);
  }
}

/**
 * Feed one world event into the social state. Returns the fact it created (null for events
 * that only move or remove people). `witnesses`, when omitted, defaults to whoever is at the
 * scene; pass an explicit list from the 3D game's line-of-sight check for full control.
 */
export function applyWorldEvent(state: SocialState, ev: WorldEvent): Fact | null {
  switch (ev.type) {
    case 'place_damaged': {
      const severity = ev.severity ?? 80;
      const seen = uniqueLiving(state, ev.witnesses ?? presentAt(state, ev.place), ev.actorId);
      const f = addFact(state, {
        verb: severity >= 60 ? 'blew_up' : 'damaged', subject: ev.actorId, place: ev.place, knowers: [ev.actorId, ...seen],
      });
      // The people it belongs to find the wreck, but only witnesses know who did it.
      const owner = hasPlace(state, ev.place) ? placeOf(state, ev.place).ownerId : null;
      const affected = uniqueLiving(state, [...stakeholders(state, ev.place), ...seen], -1);
      let open = false;
      for (let i = 0; i < state.facts.length; i++) {
        const n = state.facts[i];
        if (n.verb === 'needs_repair' && n.place === ev.place && !n.resolved) { open = true; for (const a of affected) learnFact(state, a, n.id, -1); }
      }
      if (!open) addFact(state, { verb: 'needs_repair', subject: owner ?? ev.actorId, place: ev.place, knowers: affected, causeId: f.id });
      for (const a of affected) shiftMood(state, a, -15);
      witnessed(state, f, seen, 'World', ['world', 'crime']);
      return f;
    }
    case 'place_repaired': {
      const seen = uniqueLiving(state, [...(ev.witnesses ?? presentAt(state, ev.place)), ...stakeholders(state, ev.place)], ev.actorId);
      for (let i = 0; i < state.facts.length; i++) {
        const n = state.facts[i];
        if (n.verb === 'needs_repair' && n.place === ev.place) n.resolved = true;
        // Whoever broke it has put it right: the crime is made good.
        if ((n.verb === 'blew_up' || n.verb === 'damaged') && n.place === ev.place && n.subject === ev.actorId) n.resolved = true;
      }
      const f = addFact(state, { verb: 'repaired', subject: ev.actorId, place: ev.place, knowers: [ev.actorId, ...seen] });
      witnessed(state, f, seen, 'World', ['world', 'deed']);
      return f;
    }
    case 'monster_slain': {
      let seen = ev.witnesses;
      if (!seen) {
        seen = presentAt(state, person(state, ev.actorId).at);
        for (let i = 0; i < state.people.length; i++) if (state.people[i].isGuard) seen.push(i);
      }
      const who = uniqueLiving(state, seen, ev.actorId);
      const f = addFact(state, { verb: 'slew', subject: ev.actorId, detail: ev.what, knowers: [ev.actorId, ...who] });
      witnessed(state, f, who, 'World', ['world', 'deed']);
      return f;
    }
    case 'raid_repelled': {
      let seen = ev.witnesses;
      if (!seen) {
        seen = [];
        for (let i = 0; i < state.people.length; i++) seen.push(i);
      }
      const who = uniqueLiving(state, seen, ev.actorId);
      const f = addFact(state, { verb: 'defended', subject: ev.actorId, detail: ev.what ?? 'the raiders at the gate', knowers: [ev.actorId, ...who] });
      witnessed(state, f, who, 'World', ['world', 'deed']);
      return f;
    }
    case 'assault':
    case 'theft': {
      const scene = presentAt(state, person(state, ev.victimId).at);
      // A victim always knows who hit them; a pickpocket's victim only if they were watching.
      const seen = uniqueLiving(state, ev.witnesses ? (ev.type === 'assault' ? [ev.victimId, ...ev.witnesses] : ev.witnesses) : scene, ev.actorId);
      const f = addFact(state, { verb: ev.type === 'assault' ? 'assaulted' : 'stole_from', subject: ev.actorId, object: ev.victimId, knowers: [ev.actorId, ...seen] });
      witnessed(state, f, seen, 'World', ['world', 'crime']);
      return f;
    }
    case 'weird': {
      const seen = uniqueLiving(state, ev.witnesses ?? presentAt(state, person(state, ev.actorId).at), ev.actorId);
      if (seen.length === 0) return null;
      const f = addFact(state, { verb: 'weirded', subject: ev.actorId, object: seen[0], knowers: [ev.actorId, ...seen] });
      witnessed(state, f, seen, 'World', ['world']);
      return f;
    }
    case 'duel_result': {
      const scene = ev.witnesses ?? presentAt(state, person(state, ev.winnerId).at);
      const seen = uniqueLiving(state, scene, ev.winnerId).filter((w) => w !== ev.loserId);
      return finishDuel(state, ev.winnerId, ev.loserId, seen);
    }
    case 'death': {
      const p = person(state, ev.personId);
      if (!p.alive) return null;
      p.alive = false;
      log(state, ev.personId, null, 'World', `${p.name} has died.`, [], ['world', 'death']);
      for (let i = 0; i < state.people.length; i++) {
        const o = state.people[i];
        if (!o.alive || o.isPlayer) continue;
        const t = peekTie(state, o.id, p.id);
        if (t.affection >= 30) shiftMood(state, o.id, -Math.trunc(t.affection / 2));
      }
      return null;
    }
    case 'moved': {
      const p = person(state, ev.personId);
      if (hasPlace(state, ev.place)) {
        const from = ev.from ?? p.at;
        if (from !== ev.place) noteDeparture(state, ev.personId, from, ev.said ?? null);
        p.at = ev.place;
        p.group = -1 - ev.personId; // standing alone until they join someone's circle by speaking
      }
      return null;
    }
  }
}
