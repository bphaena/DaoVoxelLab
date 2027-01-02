/**
 * What the player knows of techniques: runes, named forms and what sits in the three slots
 * (C, V, Q). It lives in the realm's state, so it travels between towns and is in the save.
 *
 * A slot holds either a named form (by id) or a recipe of runes the player knows. Nothing here
 * compiles for combat except `slotSpec`, which is what the game pushes to `ICombat.setTechniques`.
 */
import { FORMS, LEGACY_FORM_IDS, RUNES, compile, compileForm, isLearnableForm, isRuneId, validate } from '../techniques';
import type { RuneId, TechniqueSpec } from '../techniques';
import type { ActionResult } from './types';

/** Where a rune was learned. Every rune names the one kind of source it can come from (`RuneDef.source`). */
export type LearnSource =
  | { k: 'manual'; school: string }
  | { k: 'master'; school: string }
  | { k: 'scroll'; item: string };

export type TechniqueSlot = { form: string } | { runes: RuneId[] };

export interface TechniquesState {
  /** Runes known, in the order they were learned. */
  runes: RuneId[];
  /** Named forms known, in the order they were learned. */
  forms: string[];
  /** C, V, Q. null = nothing set there yet. */
  slots: (TechniqueSlot | null)[];
}

export const TECHNIQUE_SLOTS = 3;

const ok = (): ActionResult => ({ ok: true, reason: '' });
const no = (reason: string): ActionResult => ({ ok: false, reason });

export function emptyTechniques(): TechniquesState {
  return { runes: [], forms: [], slots: [null, null, null] };
}

/** Learn one rune. False when it is already known, is no rune, or does not come from that kind of source. */
export function learnRune(t: TechniquesState, id: string, source: LearnSource): boolean {
  if (!isRuneId(id) || RUNES[id].source !== source.k || t.runes.includes(id)) return false;
  t.runes.push(id);
  return true;
}

/** Learn a named form. False when it is already known or nobody can learn it (a reserved id). */
export function learnForm(t: TechniquesState, id: string): boolean {
  if (!isLearnableForm(id) || t.forms.includes(id)) return false;
  t.forms.push(id);
  return true;
}

/** Can this go in a slot? The reason is fit for a toast. */
export function checkSlot(t: TechniquesState, slot: TechniqueSlot, capacity: number): ActionResult {
  if ('form' in slot) {
    if (!t.forms.includes(slot.form) || !FORMS[slot.form]) return no('You have not learned that form.');
    return ok();
  }
  for (let i = 0; i < slot.runes.length; i++) {
    const id = slot.runes[i];
    if (!isRuneId(id)) return no('That is not a rune.');
    if (!t.runes.includes(id)) return no(`You have not learned ${RUNES[id].name}.`);
  }
  const v = validate(slot.runes, capacity);
  return v.ok ? ok() : no(v.reason);
}

/** Put a form or a recipe in slot `i` (0 = C, 1 = V, 2 = Q). A slot is replaced, never emptied. */
export function setSlot(t: TechniquesState, i: number, slot: TechniqueSlot, capacity: number): ActionResult {
  if (!Number.isInteger(i) || i < 0 || i >= TECHNIQUE_SLOTS) return no('There is no such slot.');
  const check = checkSlot(t, slot, capacity);
  if (!check.ok) return check;
  t.slots[i] = 'form' in slot ? { form: slot.form } : { runes: slot.runes.slice() };
  return ok();
}

/** What a slot casts, compiled. null for an empty slot, or one whose form or recipe no longer compiles. */
export function slotSpec(slot: TechniqueSlot | null): TechniqueSpec | null {
  if (!slot) return null;
  if ('form' in slot) return compileForm(slot.form);
  return validate(slot.runes).ok ? compile(slot.runes) : null;
}

/** One string that changes whenever a slot does (for the game to know when to recompile). */
export function slotsKey(t: TechniquesState): string {
  return t.slots.map((s) => (!s ? '-' : 'form' in s ? `f:${s.form}` : `r:${s.runes.join('+')}`)).join('|');
}

/**
 * The three dojo skills arrive as forms. `skills[i]` is the town sim's record that skill `i` has
 * been taught (`playerLearnSkills`); each one taught becomes its form, known for good, and is put
 * in its own slot if nothing is there yet. Returns the forms that were new.
 */
export function grantSkillForms(t: TechniquesState, skills: readonly boolean[]): string[] {
  const fresh: string[] = [];
  for (let i = 0; i < LEGACY_FORM_IDS.length; i++) {
    if (!skills[i] || !learnForm(t, LEGACY_FORM_IDS[i])) continue;
    fresh.push(LEGACY_FORM_IDS[i]);
    if (i < TECHNIQUE_SLOTS && !t.slots[i]) t.slots[i] = { form: LEGACY_FORM_IDS[i] };
  }
  return fresh;
}

/** A file's technique state, made safe: unknown runes and forms dropped, slots that no longer hold up emptied. */
export function cleanTechniques(raw: unknown): TechniquesState {
  const t = emptyTechniques();
  const r = raw as Partial<TechniquesState> | null | undefined;
  if (!r || typeof r !== 'object') return t;
  if (Array.isArray(r.runes)) for (const id of r.runes) if (isRuneId(id) && !t.runes.includes(id)) t.runes.push(id);
  if (Array.isArray(r.forms)) for (const id of r.forms) if (typeof id === 'string' && isLearnableForm(id) && !t.forms.includes(id)) t.forms.push(id);
  if (Array.isArray(r.slots)) {
    for (let i = 0; i < TECHNIQUE_SLOTS; i++) {
      const s = r.slots[i] as { form?: unknown; runes?: unknown } | null | undefined;
      if (!s || typeof s !== 'object') continue;
      if (typeof s.form === 'string') {
        if (t.forms.includes(s.form)) t.slots[i] = { form: s.form };
      } else if (Array.isArray(s.runes) && s.runes.every((id) => isRuneId(id) && t.runes.includes(id)) && validate(s.runes as string[]).ok) {
        t.slots[i] = { runes: (s.runes as RuneId[]).slice() };
      }
    }
  }
  return t;
}
