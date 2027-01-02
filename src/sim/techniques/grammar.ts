/**
 * The rune grammar (plan §7.3): which recipes are techniques, and why the others are not.
 * A recipe is an ordered list of rune ids; order is part of it and of its key. Pure.
 */
import { FAMILY_LIMIT, RUNES, RUNE_IDS, isRuneId, type RuneFamily, type RuneId } from './runes';

export type Recipe = readonly RuneId[];

export const RECIPE_MIN = 2;
export const RECIPE_MAX = 5;
/** Capacity of a caster who belongs to no school. */
export const BASE_CAPACITY = 6;
/** The most any rank gives (Core Disciple). */
export const MAX_CAPACITY = 10;

/** Pairs with no meaning, each with the reason the panel shows. Order inside a pair does not matter. */
export const EXCLUSIONS: readonly { a: RuneId; b: RuneId; reason: string }[] = [
  { a: 'shield', b: 'forward', reason: 'A Shield stays with its caster: it cannot travel Forward.' },
  { a: 'shield', b: 'pierce', reason: 'A Shield strikes nothing, so it has nothing to Pierce.' },
  { a: 'shield', b: 'split', reason: 'A Shield cannot be Split.' },
  { a: 'shield', b: 'orbit', reason: 'A Shield already stands around its caster: Orbit adds nothing.' },
  { a: 'shield', b: 'ward', reason: 'A Shield is already a ward: the Ward intent adds nothing.' },
  { a: 'step', b: 'split', reason: 'One body cannot Step three ways at once.' },
  { a: 'step', b: 'orbit', reason: 'A Step leaves; it cannot Orbit the place it left.' },
  { a: 'wave', b: 'split', reason: 'A Wave already goes out all around: it cannot be Split.' },
  { a: 'wave', b: 'orbit', reason: 'A Wave is already a ring around its caster: Orbit adds nothing.' },
  { a: 'forward', b: 'orbit', reason: 'Forward sends the shape away and Orbit keeps it: choose one.' },
];

export type Validation = { ok: true } | { ok: false; reason: string };

const FAMILY_NAME: Readonly<Record<RuneFamily, string>> = { shape: 'Shape', motion: 'Motion', intent: 'Intent', amplifier: 'Amplifier' };

/** Total capacity weight of a recipe. */
export function recipeWeight(recipe: Recipe): number {
  let w = 0;
  for (const id of recipe) w += RUNES[id].weight;
  return w;
}

/** The canonical key of a recipe: its rune ids in the order written, e.g. "slash>forward>pierce". */
export function recipeKey(recipe: Recipe): string {
  return recipe.join('>');
}

/** A key back into a recipe, or null when it names something that is not a rune. */
export function parseKey(key: string): RuneId[] | null {
  const parts = key.split('>');
  return parts.every(isRuneId) ? parts : null;
}

/** Every rule but the minimum length: what a prefix of a recipe must already satisfy. */
function rules(r: Recipe, capacity: number): string | null {
  if (r.length > RECIPE_MAX) return `A technique holds at most ${RECIPE_MAX} runes.`;
  if (r.length > 0 && RUNES[r[0]].family !== 'shape') return 'The first rune must be a Shape.';
  const seen = new Set<RuneId>();
  const count: Record<RuneFamily, number> = { shape: 0, motion: 0, intent: 0, amplifier: 0 };
  for (const id of r) {
    if (seen.has(id)) return `${RUNES[id].name} is written twice.`;
    seen.add(id);
    const f = RUNES[id].family;
    if (++count[f] > FAMILY_LIMIT[f]) {
      return f === 'shape' ? 'A technique has exactly one Shape, and it comes first.'
        : `At most ${FAMILY_LIMIT[f]} ${FAMILY_NAME[f]} rune${FAMILY_LIMIT[f] > 1 ? 's' : ''}.`;
    }
  }
  for (const x of EXCLUSIONS) if (seen.has(x.a) && seen.has(x.b)) return x.reason;
  const w = recipeWeight(r);
  if (w > capacity) return `Weight ${w} is over your capacity of ${capacity}.`;
  return null;
}

/**
 * Is this recipe a technique a caster of `capacity` can hold? The first failing rule answers,
 * with a sentence for the workbench.
 */
export function validate(recipe: readonly string[], capacity: number = MAX_CAPACITY): Validation {
  for (const id of recipe) if (!isRuneId(id)) return { ok: false, reason: `"${id}" is not a rune.` };
  if (recipe.length < RECIPE_MIN) return { ok: false, reason: `A technique needs at least ${RECIPE_MIN} runes.` };
  const reason = rules(recipe as Recipe, capacity);
  return reason === null ? { ok: true } : { ok: false, reason };
}

/**
 * Could this still become a technique? Every rule but the minimum length: what the workbench asks
 * as each rune goes on the rail (one Shape alone is not refused; a Motion first is).
 */
export function checkPrefix(recipe: readonly string[], capacity: number = MAX_CAPACITY): Validation {
  for (const id of recipe) if (!isRuneId(id)) return { ok: false, reason: `"${id}" is not a rune.` };
  const reason = rules(recipe as Recipe, capacity);
  return reason === null ? { ok: true } : { ok: false, reason };
}

export function isValid(recipe: readonly string[], capacity: number = MAX_CAPACITY): recipe is RuneId[] {
  return validate(recipe, capacity).ok;
}

/**
 * Every valid recipe within `capacity`, in a fixed order (depth-first over `RUNE_IDS`). Tens of
 * thousands: the tests walk all of them; nothing in the game needs the list.
 */
export function enumerateRecipes(capacity: number = MAX_CAPACITY): RuneId[][] {
  const out: RuneId[][] = [];
  const cur: RuneId[] = [];
  const walk = (): void => {
    if (cur.length >= RECIPE_MIN) out.push(cur.slice());
    if (cur.length >= RECIPE_MAX) return;
    for (const id of RUNE_IDS) {
      cur.push(id);
      if (rules(cur, capacity) === null) walk();
      cur.pop();
    }
  };
  walk();
  return out;
}
