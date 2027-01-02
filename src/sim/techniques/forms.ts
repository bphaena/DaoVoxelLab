/**
 * Forms and manuals (plan §7.4, §6.4). A form is a recipe with a name, taught by a manual or a
 * master, optionally with a few extra ops (`trim`) applied after the fold: that is how a school's
 * signature techniques differ from what the same runes give anyone.
 *
 * The three Qi skills the game has always had are the first three forms. Their compiled specs
 * must equal the numbers `Skills.ts` shipped with (the parity block of tests/techniques.test.ts);
 * where the rune tables do not land on a number, the form's trim carries the difference, in data.
 *
 * Pure data.
 */
import { compile, type TechniqueSpec, type TrimOp } from './compile';
import type { Recipe } from './grammar';
import type { RuneId } from './runes';

export interface FormDef {
  id: string;
  /** '' for a reserved id nobody can learn yet. */
  name: string;
  /** A school id, or 'boss' (reserved for M3). */
  school: string;
  /** null: reserved, no recipe a player can reach. */
  recipe: Recipe | null;
  trim?: readonly TrimOp[];
  /** The form's own colour, when it is not its element's. */
  color?: number;
}

/** The three legacy skills, in slot order (C, V, Q). */
export const LEGACY_FORM_IDS = ['qi_shockwave_slam', 'crescent_sword_wave', 'thunder_palm'] as const;
export type LegacyFormId = (typeof LEGACY_FORM_IDS)[number];

export const FORMS: Readonly<Record<string, FormDef>> = {
  qi_shockwave_slam: {
    id: 'qi_shockwave_slam', name: 'Qi Shockwave Slam', school: 'cloud_crane',
    recipe: ['wave', 'charge', 'force'],
    // The slam has no wind-up of its own: the leap is the wind-up.
    trim: [{ op: 'set', path: 'windup', value: 0 }, { op: 'set', path: 'recovery', value: 0 }],
    color: 0x6ff2e0,
  },
  crescent_sword_wave: {
    id: 'crescent_sword_wave', name: 'Crescent Sword Wave', school: 'cloud_crane',
    recipe: ['slash', 'forward', 'pierce'],
    trim: [{ op: 'set', path: 'windup', value: 0 }, { op: 'set', path: 'recovery', value: 0 }],
  },
  thunder_palm: {
    id: 'thunder_palm', name: 'Thunder Palm', school: 'cloud_crane',
    recipe: ['thrust', 'lightning'],
    // An open palm, not a spear point: a wide cone, light damage, a huge shove.
    trim: [
      { op: 'set', path: 'emit.coneDeg', value: 70 },
      { op: 'set', path: 'hit.damage', value: 15 },
      { op: 'set', path: 'hit.knock', value: 17 },
      { op: 'set', path: 'hit.lift', value: 8 },
      { op: 'set', path: 'windup', value: 0 },
      { op: 'set', path: 'recovery', value: 0 },
    ],
  },
  // Reserved for M3: ids a boss's techniques will take. No name, no recipe, nothing teaches them.
  boss_1: { id: 'boss_1', name: '', school: 'boss', recipe: null },
  boss_2: { id: 'boss_2', name: '', school: 'boss', recipe: null },
  boss_3: { id: 'boss_3', name: '', school: 'boss', recipe: null },
};

export function isFormId(x: unknown): x is string {
  return typeof x === 'string' && Object.prototype.hasOwnProperty.call(FORMS, x);
}

/** A form a player can hold: it has a recipe. */
export function isLearnableForm(id: string): boolean {
  return isFormId(id) && FORMS[id].recipe !== null;
}

/** Compile a form (null for an unknown or reserved id). */
export function compileForm(id: string): TechniqueSpec | null {
  if (!isFormId(id)) return null;
  const f = FORMS[id];
  return f.recipe ? compile(f.recipe, { form: { id: f.id, name: f.name, trim: f.trim, color: f.color } }) : null;
}

export interface ManualDef {
  id: string;
  name: string;
  school: string;
  runes: readonly RuneId[];
}

/** School manuals: what the Technique Stele teaches, by rank (schools.ts names them). */
export const MANUALS: Readonly<Record<string, ManualDef>> = {
  crane_1: { id: 'crane_1', name: 'Crane Opens Its Wings', school: 'cloud_crane', runes: ['slash', 'thrust', 'forward', 'force', 'scale'] },
  crane_2: { id: 'crane_2', name: 'Cloud Hands', school: 'cloud_crane', runes: ['bolt', 'wave', 'pierce', 'split', 'wind', 'speed'] },
  crane_3: {
    id: 'crane_3', name: 'Nine Heavens Feather', school: 'cloud_crane',
    runes: ['shield', 'step', 'orbit', 'charge', 'lightning', 'flame', 'ward', 'linger', 'overcharge'],
  },
};

export function isManualId(x: unknown): x is string {
  return typeof x === 'string' && Object.prototype.hasOwnProperty.call(MANUALS, x);
}
