/**
 * The Technique Rune Workbench, as a model (plan §7.8): the rail being written, what may go on
 * it, and what the panel shows. Pure: it reads the sim's technique grammar and nothing else, so
 * the rules of the rail are tested without a browser.
 *
 * The rail is a recipe in the order written: five sockets, no gaps. Socket 1 takes only a Shape
 * (the grammar's first rule). Every change is checked by `checkPrefix`, and a refused one keeps
 * the rail as it was and gives the grammar's own sentence.
 */
import {
  ANSWERS, FORMS, INTENT_NAMES, RECIPE_MAX, RUNES, RUNE_IDS, checkPrefix, compile, compileForm, recipeWeight, singleTargetDamage, validate,
  type MartialIntent, type RuneFamily, type RuneId, type TechniqueSpec,
} from '../../sim/techniques';
import { SCHOOLS, TECHNIQUE_SLOTS } from '../../sim/world';
import type { TechniqueSlot, TechniquesState } from '../../sim/world';
import type { RuneChip, WorkbenchReadout, WorkbenchView } from '../../workbenchTypes';

export const SOCKETS = RECIPE_MAX;
export const TAB_KEYS = ['C', 'V', 'Q'] as const;
export const FAMILIES: readonly RuneFamily[] = ['shape', 'motion', 'intent', 'amplifier'];
export const FAMILY_TITLE: Readonly<Record<RuneFamily, string>> = { shape: 'Shape', motion: 'Motion', intent: 'Intent', amplifier: 'Amplifier' };

export type Rail = readonly RuneId[];
export type RailResult = { ok: true; rail: RuneId[] } | { ok: false; rail: RuneId[]; reason: string };

const names = (list: readonly MartialIntent[]): string => list.map((i) => INTENT_NAMES[i]).join(', ');
const n1 = (v: number): number => Math.round(v * 10) / 10;

function checked(before: Rail, after: RuneId[], capacity: number): RailResult {
  const v = checkPrefix(after, capacity);
  return v.ok ? { ok: true, rail: after } : { ok: false, rail: before.slice(), reason: v.reason };
}

/** A shelf rune onto the rail: on `socket` (replacing what is there), or appended. */
export function place(rail: Rail, rune: RuneId, socket: number | undefined, capacity: number): RailResult {
  const next = rail.slice();
  if (socket !== undefined && socket >= 0 && socket < next.length) next[socket] = rune;
  else if (next.length >= SOCKETS) return { ok: false, rail: next, reason: `A technique holds at most ${SOCKETS} runes.` };
  else next.push(rune);
  return checked(rail, next, capacity);
}

/** Take the rune out of `socket`; the ones after it close up. */
export function remove(rail: Rail, socket: number, capacity: number): RailResult {
  if (socket < 0 || socket >= rail.length) return { ok: true, rail: rail.slice() };
  const next = rail.slice();
  next.splice(socket, 1);
  return checked(rail, next, capacity);
}

/** Drag one socket's rune onto another socket: it goes there and the rest shift. */
export function move(rail: Rail, from: number, to: number, capacity: number): RailResult {
  if (from < 0 || from >= rail.length || from === to) return { ok: true, rail: rail.slice() };
  const next = rail.slice();
  const [id] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(next.length, to)), 0, id);
  return checked(rail, next, capacity);
}

/** The rail a slot opens with: its recipe, or its form's. */
export function railOf(slot: TechniqueSlot | null): RuneId[] {
  if (!slot) return [];
  if ('form' in slot) return (FORMS[slot.form]?.recipe ?? []).slice();
  return slot.runes.slice();
}

/** The known form this rail is, rune for rune in order (a form is its recipe with its own trim). */
export function formOn(rail: Rail, t: Pick<TechniquesState, 'forms'>): string | null {
  for (const id of t.forms) {
    const r = FORMS[id]?.recipe;
    if (r && r.length === rail.length && r.every((x, i) => x === rail[i])) return id;
  }
  return null;
}

/** What "Set" would write, or why it cannot. */
export function slotFor(rail: Rail, t: TechniquesState, capacity: number): { ok: true; slot: TechniqueSlot } | { ok: false; reason: string } {
  const form = formOn(rail, t);
  if (form) return { ok: true, slot: { form } };
  for (const id of rail) if (!t.runes.includes(id)) return { ok: false, reason: `You have not learned ${RUNES[id].name}.` };
  const v = validate(rail, capacity);
  return v.ok ? { ok: true, slot: { runes: rail.slice() } } : { ok: false, reason: v.reason };
}

const sameSlot = (a: TechniqueSlot | null, b: TechniqueSlot): boolean =>
  !!a && ('form' in a ? 'form' in b && a.form === b.form : 'runes' in b && a.runes.length === b.runes.length && a.runes.every((x, i) => x === b.runes[i]));

/** How a technique reaches its target, in words. */
export function deliveryWords(s: TechniqueSpec): string {
  const e = s.emit;
  let w: string;
  if (s.delivery === 'cone') w = `A ${Math.round(e.coneDeg)}° cone reaching ${n1(e.range)} voxels`;
  else if (s.delivery === 'ring') w = e.speed > 0 ? `A front rolling out to ${n1(e.radius)} voxels all round` : `A ring ${n1(e.radius)} voxels round you`;
  else if (s.delivery === 'guard') w = `A guard in front of you for ${n1(e.ward)} s`;
  else if (s.delivery === 'dash') w = `A blink of ${n1(s.distance)} voxels along your aim that strikes what it passes`;
  else {
    const body = e.body === 'crescent' ? 'flying crescent' : e.body === 'lance' ? 'lance' : 'orb';
    w = e.orbit ? `A${body === 'orb' ? 'n' : ''} ${body} circling you ${n1(e.orbit.turns)} turns at ${n1(e.orbit.radius)} voxels` : `A${body === 'orb' ? 'n' : ''} ${body} flying ${n1(e.range)} voxels`;
  }
  if (e.count > 1) w += `, ${e.count} of them fanned ${Math.round(e.fanDeg)}° apart`;
  if (e.pierce) w += ', passing through targets and a raised block';
  if (s.program === 'lunge') w += `, after a lunge of ${n1(s.distance)} voxels`;
  else if (s.program === 'rise-dive') w += ', after you rise and dive';
  return `${w}.`;
}

function notesOf(s: TechniqueSpec): string[] {
  const out: string[] = [];
  for (const r of s.riders) {
    if (r.k === 'chain') out.push(`Chains to ${r.n} more within ${r.range} at ${Math.round(r.frac * 100)} % damage.`);
    else if (r.k === 'pull') out.push('Pulls targets toward the strike line.');
    else if (r.k === 'burn') out.push(`Burns for ${Math.round(r.frac * 100)} % of the hit over ${r.seconds} s.`);
    else if (r.k === 'ward') out.push(`Wards you for ${Math.round(r.frac * 100)} % of its damage for ${r.seconds} s.`);
    else if (r.k === 'stagger') out.push(`Staggers what it hits for ${r.seconds} s.`);
    else if (r.k === 'linger') out.push(`Stays ${r.seconds} s, ticking ${s.emit.ticks} times.`);
  }
  if (s.blockPower === 'techniqueForce') out.push('Can chip blocks.');
  return out;
}

export function readoutOf(rail: Rail, t: Pick<TechniquesState, 'forms'>): WorkbenchReadout | null {
  if (!validate(rail, Infinity).ok) return null;
  const form = formOn(rail, t);
  const s = (form ? compileForm(form) : null) ?? compile(rail);
  const school = form ? SCHOOLS[FORMS[form].school]?.name ?? '' : '';
  return {
    name: s.name, school, delivery: deliveryWords(s), qi: s.qi, strain: s.strain, cooldown: s.cooldown,
    damage: n1(singleTargetDamage(s)), is: s.intent ? INTENT_NAMES[s.intent] : '', answers: names(s.answers), notes: notesOf(s),
  };
}

function chip(id: RuneId, rail: Rail): RuneChip {
  const r = RUNES[id], a = ANSWERS[id];
  return { id, name: r.name, family: r.family, weight: r.weight, blurb: r.blurb, answers: a ? names(a.answers) : '', used: rail.includes(id) };
}

export interface BenchState {
  open: boolean;
  serial: number;
  tab: number;
  rail: Rail;
  refusal: string;
  selected: RuneId | null;
}

/** Everything the panel draws. */
export function workbenchView(b: BenchState, t: TechniquesState, capacity: number): WorkbenchView {
  const rail = b.rail;
  const slots = t.slots;
  const tabs = TAB_KEYS.slice(0, TECHNIQUE_SLOTS).map((key, i) => {
    const slot = slots[i];
    const spec = !slot ? null : 'form' in slot ? compileForm(slot.form) : validate(slot.runes, Infinity).ok ? compile(slot.runes) : null;
    return { key, holds: spec?.name ?? '', active: i === b.tab };
  });
  const shelf = FAMILIES.map((family) => ({
    family, title: FAMILY_TITLE[family],
    runes: RUNE_IDS.filter((id) => RUNES[id].family === family && t.runes.includes(id)).map((id) => chip(id, rail)),
  }));
  const on = formOn(rail, t);
  const forms = t.forms.filter((id) => FORMS[id]?.recipe).map((id) => ({ id, name: FORMS[id].name, on: id === on }));
  const want = slotFor(rail, t, capacity);
  const isSet = want.ok && sameSlot(slots[b.tab] ?? null, want.slot);
  return {
    open: b.open, serial: b.serial, tabs, shelf, forms,
    rail: Array.from({ length: SOCKETS }, (_, i) => (i < rail.length ? chip(rail[i], rail) : null)),
    weight: recipeWeight(rail), capacity,
    readout: readoutOf(rail, t),
    problem: want.ok ? '' : rail.length ? want.reason : 'Put a Shape in the first socket.',
    refusal: b.refusal,
    selected: b.selected ? chip(b.selected, rail) : null,
    canSet: want.ok && !isSet, isSet,
  };
}
