/**
 * Martial schools. A school is a row in `SCHOOLS`: its ranks, the standing each needs, the rune
 * capacity it allows and the manual it opens. Everything is keyed by school id, so a second
 * school is a second row (and its manuals in `sim/techniques/forms.ts`).
 *
 * Standing is earned only by members, once per sim day per source; it is never spent and never
 * falls. Rank follows standing.
 */
import { BASE_CAPACITY, MANUALS } from '../techniques';
import { learnRune } from './techniques';
import type { TechniquesState } from './techniques';
import type { ActionResult } from './types';

export interface SchoolRank {
  id: string;
  name: string;
  /** Standing needed to hold the rank. */
  standing: number;
  /** The heaviest recipe a disciple of this rank may set in a slot. */
  capacity: number;
  /** The manual the rank opens at the school's stele. */
  manual: string;
}

export type SparKind = 'outer' | 'senior' | 'master';

export interface SchoolDef {
  name: string;
  master: string;
  /** The landmark the school sits at. */
  seat: string;
  ranks: readonly SchoolRank[];
  /** Standing for a spar won, by who it was against. */
  spar: Readonly<Record<SparKind, number>>;
  /** Standing for each Counter Clash landed during a spar, and how many count in one bout. */
  counter: { standing: number; max: number };
}

export const SCHOOLS: Record<string, SchoolDef> = {
  cloud_crane: {
    name: 'Cloud-Crane Martial School', master: 'Master Shen', seat: 'mountain_dojo',
    ranks: [
      { id: 'outer', name: 'Outer Disciple', standing: 0, capacity: 6, manual: 'crane_1' },
      { id: 'inner', name: 'Inner Disciple', standing: 40, capacity: 8, manual: 'crane_2' },
      { id: 'core', name: 'Core Disciple', standing: 120, capacity: 10, manual: 'crane_3' },
    ],
    spar: { outer: 3, senior: 6, master: 12 },
    counter: { standing: 1, max: 3 },
  },
};

export interface Membership {
  joinedDay: number;
  standing: number;
  /** Index into the school's ranks. */
  rank: number;
  /** The sim day each source last paid standing (a source pays once a day). */
  sparDay: Record<string, number>;
  /** Manuals read at the stele. */
  manuals: string[];
}

export type SchoolsState = Record<string, Membership>;

/** What a spar is against: the kind sets the standing, the id is the source that pays once a day. */
export interface SparOpponent {
  kind: SparKind;
  id: string;
}

const ok = (): ActionResult => ({ ok: true, reason: '' });
const no = (reason: string): ActionResult => ({ ok: false, reason });

export function isSchoolId(id: string): boolean {
  return Object.prototype.hasOwnProperty.call(SCHOOLS, id);
}

/** The highest rank a standing holds. */
export function rankFor(def: SchoolDef, standing: number): number {
  let rank = 0;
  for (let i = 0; i < def.ranks.length; i++) if (standing >= def.ranks[i].standing) rank = i;
  return rank;
}

/** Join a school as its lowest rank. */
export function joinSchool(schools: SchoolsState, id: string, day: number): ActionResult {
  if (!isSchoolId(id)) return no('There is no such school.');
  if (schools[id]) return no(`You are already a disciple of the ${SCHOOLS[id].name}.`);
  schools[id] = { joinedDay: day, standing: 0, rank: 0, sparDay: {}, manuals: [] };
  return ok();
}

/**
 * Pay standing from one source. Nothing for a non-member (and nothing is kept for later), and
 * nothing when that source has already paid today. Returns what was paid.
 */
export function addStanding(schools: SchoolsState, id: string, source: string, amount: number, day: number): number {
  const m = schools[id];
  if (!m || !isSchoolId(id) || !(amount > 0)) return 0;
  if (m.sparDay[source] === day) return 0;
  m.sparDay[source] = day;
  m.standing += amount;
  m.rank = Math.max(m.rank, rankFor(SCHOOLS[id], m.standing));
  return amount;
}

export interface SparResult extends ActionResult {
  /** Standing paid for the win and for the counters. */
  standing: number;
  /** The rank after the bout, and whether the bout raised it. */
  rank: number;
  promoted: boolean;
}

/** A spar at the school ended. A win pays by opponent; counters pay whoever won. Each once a day per opponent. */
export function schoolSpar(schools: SchoolsState, id: string, opponent: SparOpponent, won: boolean, counters: number, day: number): SparResult {
  const m = schools[id];
  if (!isSchoolId(id)) return { ...no('There is no such school.'), standing: 0, rank: 0, promoted: false };
  const def = SCHOOLS[id];
  if (!m) return { ...no(`Only a disciple of the ${def.name} earns standing here.`), standing: 0, rank: 0, promoted: false };
  const before = m.rank;
  let paid = 0;
  if (won) paid += addStanding(schools, id, `spar:${opponent.id}`, def.spar[opponent.kind] ?? 0, day);
  const clashes = Math.min(def.counter.max, Math.max(0, Math.floor(counters)));
  paid += addStanding(schools, id, `counter:${opponent.id}`, clashes * def.counter.standing, day);
  return { ok: true, reason: '', standing: paid, rank: m.rank, promoted: m.rank > before };
}

export interface ManualOffer {
  id: string;
  name: string;
  /** The rank that opens it. */
  rank: string;
  read: boolean;
}

/** What the stele offers a member: every manual up to their rank, read ones marked. Empty for a non-member. */
export function manualsOffered(schools: SchoolsState, id: string): ManualOffer[] {
  const m = schools[id];
  if (!m || !isSchoolId(id)) return [];
  const out: ManualOffer[] = [];
  const ranks = SCHOOLS[id].ranks;
  for (let i = 0; i <= m.rank && i < ranks.length; i++) {
    const def = MANUALS[ranks[i].manual];
    if (def) out.push({ id: def.id, name: def.name, rank: ranks[i].name, read: m.manuals.includes(def.id) });
  }
  return out;
}

export interface ManualResult extends ActionResult {
  /** Runes the reading taught (those not known before). */
  runes: string[];
}

/** Read a manual at the stele: it teaches exactly the runes it holds. */
export function readManual(schools: SchoolsState, techniques: TechniquesState, id: string, manual: string): ManualResult {
  if (!isSchoolId(id)) return { ...no('There is no such school.'), runes: [] };
  const m = schools[id], def = SCHOOLS[id];
  if (!m) return { ...no(`The stele teaches only disciples of the ${def.name}.`), runes: [] };
  const at = def.ranks.findIndex((r) => r.manual === manual);
  const book = MANUALS[manual];
  if (at < 0 || !book) return { ...no('The stele holds no such manual.'), runes: [] };
  if (at > m.rank) return { ...no(`That manual opens at the rank of ${def.ranks[at].name}.`), runes: [] };
  if (m.manuals.includes(manual)) return { ...no('You have already read it.'), runes: [] };
  m.manuals.push(manual);
  const runes: string[] = [];
  for (const rune of book.runes) if (learnRune(techniques, rune, { k: 'manual', school: id })) runes.push(rune);
  return { ok: true, reason: '', runes };
}

/** The heaviest recipe the player may set: the best their ranks allow, and the base for someone in no school. */
export function runeCapacity(schools: SchoolsState): number {
  let cap = BASE_CAPACITY;
  for (const id of Object.keys(schools)) {
    const def = SCHOOLS[id];
    if (def) cap = Math.max(cap, def.ranks[Math.min(schools[id].rank, def.ranks.length - 1)].capacity);
  }
  return cap;
}

/** A file's memberships, made safe: unknown schools dropped, ranks re-read from standing. */
export function cleanSchools(raw: unknown): SchoolsState {
  const out: SchoolsState = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const id of Object.keys(raw as object)) {
    const m = (raw as Record<string, Partial<Membership> | null>)[id];
    if (!m || typeof m !== 'object' || !isSchoolId(id)) continue;
    const standing = Number.isFinite(m.standing) ? Math.max(0, Math.floor(m.standing as number)) : 0;
    const sparDay: Record<string, number> = {};
    if (m.sparDay && typeof m.sparDay === 'object') {
      for (const k of Object.keys(m.sparDay)) if (Number.isFinite(m.sparDay[k])) sparDay[k] = m.sparDay[k];
    }
    const ranks = SCHOOLS[id].ranks;
    out[id] = {
      joinedDay: Number.isFinite(m.joinedDay) ? (m.joinedDay as number) : 1,
      standing,
      rank: rankFor(SCHOOLS[id], standing),
      sparDay,
      manuals: Array.isArray(m.manuals) ? m.manuals.filter((x, i, a) => ranks.some((r) => r.manual === x) && a.indexOf(x) === i) : [],
    };
  }
  return out;
}
