/**
 * Why a villager did a thing, in words.
 *
 * Every scorer reason that can push a drama card has a stable key (`Reason.key`); this table
 * turns a key into a clause that reads after "because". `{a}` is whoever acted and `{t}` is
 * whoever it was aimed at. `they` is the clause as anyone would say it; `i` is the same thing
 * from the mouth of whoever did it. Data only: no town, no building and no person is named here.
 */

import type { PersonId, Reason, SocialState } from './types';

interface Clause {
  they: string;
  i: string;
}

export const REASONS = {
  // ---- what the scorer weighs (brain.ts)
  dislikes: { they: '{a} has never been able to stand {t}', i: 'I have never been able to stand {t}' },
  hates: { they: '{a} hates {t}', i: 'I hate {t}' },
  hatred: { they: "{a}'s hatred of {t} boiled over at last", i: 'my hatred of {t} boiled over at last' },
  rivals: { they: '{a} counts {t} a sworn rival', i: 'I count {t} a sworn rival' },
  hot_temper: { they: '{a} has a temper that boils over', i: 'I have a temper that boils over' },
  bold: { they: '{a} is too bold to let a thing pass', i: 'I am too bold to let a thing pass' },
  slight: { they: '{a} would not let a slight from {t} stand', i: 'I would not let a slight from {t} stand' },
  scheming: { they: '{a} is a schemer by nature', i: 'I am a schemer by nature' },
  cunning: { they: '{a} would sooner use a whisper than a fist', i: 'I would sooner use a whisper than a fist' },
  no_scruples: { they: '{a} has never troubled much over honor', i: 'I have never troubled much over honor' },
  ruin: { they: '{a} had hold of a secret that would ruin {t}', i: 'I had hold of a secret that would ruin {t}' },
  justice: { they: '{a} holds that a crime should be answered', i: 'I hold that a crime should be answered' },
  honor: { they: '{a} is too honorable to look away', i: 'I am too honorable to look away' },
  grave: { they: '{a} thought it too grave a thing to let lie', i: 'I thought it too grave a thing to let lie' },
  hit_home: { they: "it struck at {a}'s own door", i: 'it struck at my own door' },
  spite: { they: '{a} would enjoy seeing {t} fall', i: 'I would enjoy seeing {t} fall' },
  unpaid: { they: '{a} saw that the first fine on {t} was never made good', i: 'I saw that the first fine on {t} was never made good' },
  duty: { they: "it is {a}'s duty as one of the watch", i: 'it is my duty as one of the watch' },
  juicy: { they: '{a} thought it too good a story to keep from {t}', i: 'I thought it too good a story to keep from {t}' },
  gossip: { they: '{a} never could keep a story quiet', i: 'I never could keep a story quiet' },
  spite_told: { they: '{a} wanted {t} to think the worse of someone', i: 'I wanted {t} to think the worse of someone' },
  proud: { they: '{a} is proud of the tale', i: 'I am proud of the tale' },
  // ---- the plain reasons, for a thing done with no card in hand
  asked: { they: '{t} asked {a} outright', i: '{t} asked me outright' },
  ought: { they: '{a} judged that {t} ought to know of it', i: 'I judged that {t} ought to know of it' },
  bad_blood: { they: 'there is bad blood between {a} and {t}', i: 'there is bad blood between {t} and me' },
} satisfies Record<string, Clause>;

export type ReasonKey = keyof typeof REASONS;

export const REASON_KEYS = Object.keys(REASONS) as ReasonKey[];

/** The player has no name in a town's mouth: a clause calls them this. */
export const WANDERER = 'the wanderer';

/** A person as a clause names them. */
export function whoIn(state: SocialState, id: PersonId): string {
  const p = state.people[id];
  return p.isPlayer ? WANDERER : p.name;
}

/** The reason that weighed most: the largest positive delta, the first of them on a tie. */
export function topReason(reasons: readonly Reason[]): Reason | null {
  let best: Reason | null = null;
  for (let i = 0; i < reasons.length; i++) {
    const r = reasons[i];
    if (r.delta > 0 && (best === null || r.delta > best.delta)) best = r;
  }
  return best;
}

function isKey(key: string | undefined): key is ReasonKey {
  return key !== undefined && Object.prototype.hasOwnProperty.call(REASONS, key);
}

/** The key of the reason that weighed most, among those that have one (a cooldown or a mood has none). */
export function topKey(reasons: readonly Reason[]): ReasonKey | null {
  const keyed: Reason[] = [];
  for (let i = 0; i < reasons.length; i++) if (isKey(reasons[i].key)) keyed.push(reasons[i]);
  const top = topReason(keyed);
  return top !== null && isKey(top.key) ? top.key : null;
}

function fill(tpl: string, a: string, t: string): string {
  return tpl.split('{a}').join(a).split('{t}').join(t);
}

/** The clause for a key, with the two names in place: "Old Ma has a temper that boils over". */
export function clauseOf(key: ReasonKey, actor: string, target: string): string {
  return fill(REASONS[key].they, actor, target);
}

/** The clause for what weighed most in a set of scorer reasons (`fallback`: when none of them has a key). */
export function motiveClause(reasons: readonly Reason[], actor: string, target: string, fallback: ReasonKey = 'bad_blood'): string {
  return clauseOf(topKey(reasons) ?? fallback, actor, target);
}

/** Read the two names back out of a clause made from `tpl`, or null when it was not made from it. */
function unfill(tpl: string, text: string): { a: string | null; t: string | null } | null {
  const slots: { at: number; who: 'a' | 't' }[] = [];
  if (tpl.indexOf('{a}') >= 0) slots.push({ at: tpl.indexOf('{a}'), who: 'a' });
  if (tpl.indexOf('{t}') >= 0) slots.push({ at: tpl.indexOf('{t}'), who: 't' });
  slots.sort((x, y) => x.at - y.at);
  const out: { a: string | null; t: string | null } = { a: null, t: null };
  if (slots.length === 0) return tpl === text ? out : null;
  const head = tpl.slice(0, slots[0].at);
  const tail = tpl.slice(slots[slots.length - 1].at + 3);
  if (text.length < head.length + tail.length || text.indexOf(head) !== 0 || text.lastIndexOf(tail) !== text.length - tail.length) return null;
  const mid = text.slice(head.length, text.length - tail.length);
  if (slots.length === 1) {
    if (mid === '') return null;
    out[slots[0].who] = mid;
    return out;
  }
  const between = tpl.slice(slots[0].at + 3, slots[1].at);
  const cut = mid.indexOf(between);
  if (between === '' || cut <= 0 || cut + between.length >= mid.length) return null;
  out[slots[0].who] = mid.slice(0, cut);
  out[slots[1].who] = mid.slice(cut + between.length);
  return out;
}

/**
 * A clause from this table as one person says it to another: whoever did it says "I", whoever
 * it was aimed at says "me", and a listener it was aimed at is "you". A clause that did not come
 * from this table (the realm's own reasons, a cast's backstory) is said as it was written.
 */
export function inMouth(text: string, speaker: string, listener: string): string {
  for (let k = 0; k < REASON_KEYS.length; k++) {
    const c: Clause = REASONS[REASON_KEYS[k]];
    const m = unfill(c.they, text);
    if (m === null) continue;
    // `{t}` is an object everywhere but at the head of a clause ("{t} asked {a} outright").
    const leads = c.they.indexOf('{t}') === 0;
    const t = m.t === null ? '' : m.t === speaker ? (leads ? 'I' : 'me') : m.t === listener ? 'you' : m.t;
    return m.a === speaker ? fill(c.i, '', t) : fill(c.they, m.a ?? '', t);
  }
  return text;
}
