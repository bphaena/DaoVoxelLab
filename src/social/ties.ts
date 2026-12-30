/** People, directed ties, kin links, memories, chronicle and effect queue helpers. */

import { trustCap } from './crime';
import { clamp, div, hash32 } from './rng';
import {
  MAX_CHRONICLE, MAX_MEMORIES, MAX_TIES, TIE_AXES,
  type Badge, type KinKind, type MemoryEntry, type Person, type PersonId, type Place, type PlaceId,
  type SocialEffect, type SocialState, type Stance, type Tie, type TieAxis, type TieDelta,
} from './types';

export function person(state: SocialState, id: PersonId): Person {
  const p = state.people[id];
  if (!p) throw new Error(`social: no person ${id}`);
  return p;
}

export function placeOf(state: SocialState, id: PlaceId): Place {
  for (let i = 0; i < state.places.length; i++) if (state.places[i].id === id) return state.places[i];
  throw new Error(`social: no place ${id}`);
}

export function nameOf(state: SocialState, id: PersonId): string {
  return person(state, id).name;
}

/** Name for the middle of a sentence: the player is "you". */
export function nameIn(state: SocialState, id: PersonId): string {
  const p = person(state, id);
  return p.isPlayer ? 'you' : p.name;
}

/** Possessive: "your" for the player, "Lin Fu's" otherwise. */
export function possOf(state: SocialState, id: PersonId): string {
  const p = person(state, id);
  return p.isPlayer ? 'your' : `${p.name}'s`;
}

const ZERO_TIE: Tie = Object.freeze({
  to: -1, trust: 0, affection: 0, respect: 0, fear: 0, romance: 0, awkwardness: 0, lastDay: -1,
});

/** Read-only view of a's feelings toward b (all zeros for strangers). Never allocates. */
export function peekTie(state: SocialState, a: PersonId, b: PersonId): Readonly<Tie> {
  const ties = person(state, a).ties;
  for (let i = 0; i < ties.length; i++) if (ties[i].to === b) return ties[i];
  return ZERO_TIE;
}

function salience(t: Tie): number {
  return Math.abs(t.trust) + Math.abs(t.affection) + Math.abs(t.respect) + t.fear + t.romance + t.awkwardness;
}

/** a's tie toward b, created on demand. Evicts the faintest non-kin tie past MAX_TIES. */
export function tieOf(state: SocialState, a: PersonId, b: PersonId): Tie {
  const p = person(state, a);
  for (let i = 0; i < p.ties.length; i++) if (p.ties[i].to === b) return p.ties[i];
  const t: Tie = { to: b, trust: 0, affection: 0, respect: 0, fear: 0, romance: 0, awkwardness: 0, lastDay: state.day };
  p.ties.push(t);
  if (p.ties.length > MAX_TIES) {
    let worst = -1;
    let worstScore = 1 << 30;
    for (let i = 0; i < p.ties.length - 1; i++) {
      const c = p.ties[i];
      if (c.to === state.playerId || kinKinds(state, a, c.to).length > 0) continue;
      const s = salience(c);
      if (s < worstScore) { worstScore = s; worst = i; }
    }
    if (worst < 0) worst = 0;
    p.ties.splice(worst, 1);
  }
  return t;
}

function axisRange(axis: TieAxis): [number, number] {
  return axis === 'fear' || axis === 'romance' || axis === 'awkwardness' ? [0, 100] : [-100, 100];
}

export function stanceOf(state: SocialState, a: PersonId, toward: PersonId): Stance {
  const t = peekTie(state, a, toward);
  if (t.affection <= -40 || t.trust <= -50) return 'hostile';
  if (t.romance >= 60 || (t.affection >= 60 && t.trust >= 45)) return 'devoted';
  if (t.trust <= -15 || t.fear >= 40 || t.awkwardness >= 40) return 'wary';
  if (t.affection >= 25 && t.trust >= 0) return 'friendly';
  return 'neutral';
}

/**
 * Move a's feelings toward b. Returns what actually changed (after clamping and the soft
 * ceiling: past +/-60 further movement in the same direction is halved, so ties saturate
 * instead of slamming into the rails).
 */
export function adjustTie(state: SocialState, a: PersonId, b: PersonId, delta: TieDelta): TieDelta {
  if (a === b) return {};
  const before = b === state.playerId ? stanceOf(state, a, b) : 'neutral';
  const t = tieOf(state, a, b);
  const applied: TieDelta = {};
  for (let i = 0; i < TIE_AXES.length; i++) {
    const axis = TIE_AXES[i];
    let d = delta[axis];
    if (!d) continue;
    d = Math.round(d);
    const cur = t[axis];
    const outward = (d > 0 && cur >= 60) || (d < 0 && cur <= -60);
    if (outward && Math.abs(d) > 1) d = div(d, 2);
    const [lo, hi] = axisRange(axis);
    let next = clamp(cur + d, lo, hi);
    if (axis === 'trust' && d > 0) {
      // No amount of charm buys back trust while a crime they believe in stands open.
      const cap = trustCap(state, a, b);
      if (cap !== null) next = Math.min(next, Math.max(cur, cap));
    }
    if (next !== cur) {
      t[axis] = next;
      applied[axis] = next - cur;
    }
  }
  t.lastDay = state.day;
  if (b === state.playerId) {
    const after = stanceOf(state, a, b);
    if (after !== before) emit(state, { type: 'stance', personId: a, towardId: b, stance: after });
  }
  return applied;
}

/** Turn an applied delta into a badge like "Believed! (+22 Trust)". */
export function badgeOf(label: string, applied: TieDelta, tone: Badge['tone'], aboutId?: PersonId): Badge {
  const deltas: Badge['deltas'] = [];
  for (let i = 0; i < TIE_AXES.length; i++) {
    const d = applied[TIE_AXES[i]];
    if (d) deltas.push({ axis: TIE_AXES[i], d });
  }
  const b: Badge = { label, deltas, tone };
  if (aboutId !== undefined) b.aboutId = aboutId;
  return b;
}

const AXIS_LABEL: Record<TieAxis, string> = {
  trust: 'Trust', affection: 'Affection', respect: 'Respect', fear: 'Fear', romance: 'Romance', awkwardness: 'Awkward',
};

export function badgeText(b: Badge): string {
  if (b.deltas.length === 0) return b.label;
  const bits: string[] = [];
  for (let i = 0; i < b.deltas.length; i++) {
    const d = b.deltas[i];
    bits.push(`${d.d > 0 ? '+' : ''}${d.d} ${AXIS_LABEL[d.axis]}`);
  }
  return `${b.label} (${bits.join(', ')})`;
}

// ---------------------------------------------------------------- kin

export function kinKinds(state: SocialState, a: PersonId, b: PersonId): KinKind[] {
  const out: KinKind[] = [];
  const kin = person(state, a).kin;
  for (let i = 0; i < kin.length; i++) if (kin[i].to === b) out.push(kin[i].kind);
  return out;
}

export function hasKin(state: SocialState, a: PersonId, b: PersonId, kind: KinKind): boolean {
  const kin = person(state, a).kin;
  for (let i = 0; i < kin.length; i++) if (kin[i].to === b && kin[i].kind === kind) return true;
  return false;
}

function inverseKin(kind: KinKind): KinKind {
  return kind === 'parent' ? 'child' : kind === 'child' ? 'parent' : kind;
}

/** Symmetric: addKin(a, b, 'parent') means "b is a's parent" and "a is b's child". */
export function addKin(state: SocialState, a: PersonId, b: PersonId, kind: KinKind): void {
  if (a === b) return;
  if (!hasKin(state, a, b, kind)) person(state, a).kin.push({ to: b, kind, since: state.day });
  const inv = inverseKin(kind);
  if (!hasKin(state, b, a, inv)) person(state, b).kin.push({ to: a, kind: inv, since: state.day });
}

export function removeKin(state: SocialState, a: PersonId, b: PersonId, kind: KinKind): void {
  const inv = inverseKin(kind);
  const ka = person(state, a).kin;
  for (let i = ka.length - 1; i >= 0; i--) if (ka[i].to === b && ka[i].kind === kind) ka.splice(i, 1);
  const kb = person(state, b).kin;
  for (let i = kb.length - 1; i >= 0; i--) if (kb[i].to === a && kb[i].kind === inv) kb.splice(i, 1);
}

export function kinSince(state: SocialState, a: PersonId, b: PersonId, kind: KinKind): number {
  const kin = person(state, a).kin;
  for (let i = 0; i < kin.length; i++) if (kin[i].to === b && kin[i].kind === kind) return kin[i].since;
  return -1;
}

export function isBloodKin(state: SocialState, a: PersonId, b: PersonId): boolean {
  return hasKin(state, a, b, 'sibling') || hasKin(state, a, b, 'parent') || hasKin(state, a, b, 'child');
}

/** Living spouse, or null. */
export function spouseOf(state: SocialState, a: PersonId): PersonId | null {
  const kin = person(state, a).kin;
  for (let i = 0; i < kin.length; i++) {
    if (kin[i].kind === 'spouse' && person(state, kin[i].to).alive) return kin[i].to;
  }
  return null;
}

export function kinOfKind(state: SocialState, a: PersonId, kind: KinKind): PersonId[] {
  const out: PersonId[] = [];
  const kin = person(state, a).kin;
  for (let i = 0; i < kin.length; i++) if (kin[i].kind === kind) out.push(kin[i].to);
  return out;
}

/** Married (to someone alive) or has a lover who is not `except`. */
export function committedElsewhere(state: SocialState, a: PersonId, except: PersonId): boolean {
  const kin = person(state, a).kin;
  for (let i = 0; i < kin.length; i++) {
    const k = kin[i];
    if ((k.kind === 'spouse' || k.kind === 'lover') && k.to !== except && person(state, k.to).alive) return true;
  }
  return false;
}

export function attractionOk(state: SocialState, a: PersonId, b: PersonId): boolean {
  const pa = person(state, a);
  const pb = person(state, b);
  const aLikes = pa.attractedTo === 'x' || pb.sex === 'x' || pa.attractedTo === pb.sex;
  const bLikes = pb.attractedTo === 'x' || pa.sex === 'x' || pb.attractedTo === pa.sex;
  return aLikes && bLikes;
}

/** Stable -6..+14 spark between two people; independent of the RNG stream. */
export function chemistry(state: SocialState, a: PersonId, b: PersonId): number {
  const lo = a < b ? a : b;
  const hi = a < b ? b : a;
  return (hash32(state.seed, lo, hi, 77) % 21) - 6;
}

/** -3..+4: how naturally two temperaments get along over small talk. */
export function rapport(state: SocialState, a: PersonId, b: PersonId): number {
  const sa = person(state, a).sliders;
  const sb = person(state, b).sliders;
  const gap = Math.abs(sa.honor - sb.honor) + div(Math.abs(sa.warmth - sb.warmth), 2) + div(Math.abs(sa.greed - sb.greed), 2);
  const warmth = div(sa.warmth + sb.warmth, 80);
  return clamp(3 - div(gap, 40) + warmth + div(chemistry(state, a, b), 7), -3, 4);
}

// ---------------------------------------------------------------- presence

export function presentAt(state: SocialState, place: PlaceId): PersonId[] {
  const out: PersonId[] = [];
  for (let i = 0; i < state.people.length; i++) {
    const p = state.people[i];
    if (p.alive && p.at === place) out.push(p.id);
  }
  return out;
}

/** People who can overhear a talk between a and b: same place and same group as b. */
export function overhearers(state: SocialState, a: PersonId, b: PersonId, wholePlace: boolean): PersonId[] {
  const pb = person(state, b);
  const out: PersonId[] = [];
  for (let i = 0; i < state.people.length; i++) {
    const p = state.people[i];
    if (!p.alive || p.id === a || p.id === b || p.at !== pb.at) continue;
    if (wholePlace || p.group === pb.group) out.push(p.id);
  }
  return out;
}

// ---------------------------------------------------------------- memory, chronicle, effects

export function remember(state: SocialState, pid: PersonId, m: Omit<MemoryEntry, 'day'>): void {
  const p = person(state, pid);
  if (p.isPlayer) return;
  p.memories.push({ day: state.day, ...m });
  if (p.memories.length > MAX_MEMORIES) {
    // Forget the faintest old memory, never the newest.
    let worst = 0;
    let worstScore = 1 << 30;
    for (let i = 0; i < p.memories.length - 1; i++) {
      const s = Math.abs(p.memories[i].feeling) * 2 - (state.day - p.memories[i].day);
      if (s < worstScore) { worstScore = s; worst = i; }
    }
    p.memories.splice(worst, 1);
  }
}

export function recalls(state: SocialState, pid: PersonId, aboutId: PersonId, tag: string, withinDays: number): boolean {
  const mem = person(state, pid).memories;
  for (let i = mem.length - 1; i >= 0; i--) {
    if (mem[i].aboutId === aboutId && mem[i].tag === tag && state.day - mem[i].day <= withinDays) return true;
  }
  return false;
}

export function countMemories(state: SocialState, pid: PersonId, aboutId: PersonId, tag: string): number {
  const mem = person(state, pid).memories;
  let n = 0;
  for (let i = 0; i < mem.length; i++) if (mem[i].aboutId === aboutId && mem[i].tag === tag) n++;
  return n;
}

export function log(
  state: SocialState, actorId: PersonId, targetId: PersonId | null, card: string, text: string,
  badges: string[] = [], tags: string[] = [],
): void {
  state.chronicleCount++;
  state.chronicle.push({
    n: state.chronicleCount, day: state.day, phase: state.phase, place: person(state, actorId).at,
    actorId, targetId, card, text, badges, tags,
  });
  if (state.chronicle.length > MAX_CHRONICLE) state.chronicle.splice(0, state.chronicle.length - MAX_CHRONICLE);
}

export function emit(state: SocialState, effect: SocialEffect): void {
  state.effects.push(effect);
  // The queue is meant to be drained every tick; never let an undrained headless run grow it.
  if (state.effects.length > 512) state.effects.splice(0, state.effects.length - 512);
}

export function shiftMood(state: SocialState, pid: PersonId, d: number): void {
  const p = person(state, pid);
  p.mood = clamp(p.mood + Math.round(d), -100, 100);
}

export function moveCoins(state: SocialState, fromId: PersonId, toId: PersonId, amount: number): number {
  const from = person(state, fromId);
  const paid = clamp(amount, 0, from.coin);
  if (paid <= 0) return 0;
  from.coin -= paid;
  person(state, toId).coin += paid;
  emit(state, { type: 'coins', fromId, toId, amount: paid });
  return paid;
}
