/**
 * Martial intents (plan §7.6): what an art IS, as a master reads it, and what each rune ANSWERS.
 * A technique's `answers` is its Shape's row plus its Intent rune's. Pure data.
 */
import type { RuneId, ShapeId } from './runes';

export const MARTIAL_INTENTS = ['heavy_smash', 'rushing_lunge', 'qi_projectile', 'sweeping_flurry'] as const;
export type MartialIntent = (typeof MARTIAL_INTENTS)[number];

export const INTENT_NAMES: Readonly<Record<MartialIntent, string>> = {
  heavy_smash: 'Heavy Smash',
  rushing_lunge: 'Rushing Lunge',
  qi_projectile: 'Qi Projectile',
  sweeping_flurry: 'Sweeping Flurry',
};

/** What a technique built on each Shape is (a Shield is a brace, not an attack: null). */
export const SHAPE_INTENT: Readonly<Record<ShapeId, MartialIntent | null>> = {
  slash: 'sweeping_flurry',
  thrust: 'rushing_lunge',
  bolt: 'qi_projectile',
  wave: 'heavy_smash',
  shield: null,
  step: 'rushing_lunge',
};

/** What each rune answers, and how that reads. Runes not listed answer nothing. */
export const ANSWERS: Readonly<Partial<Record<RuneId, { answers: readonly MartialIntent[]; reads: string }>>> = {
  thrust: { answers: ['heavy_smash'], reads: 'a stop-hit into the wind-up' },
  step: { answers: ['heavy_smash', 'rushing_lunge'], reads: 'not being there' },
  wave: { answers: ['rushing_lunge'], reads: 'the ground goes out from under the rush' },
  slash: { answers: ['qi_projectile'], reads: 'cutting the orb' },
  shield: { answers: ['qi_projectile', 'sweeping_flurry'], reads: 'a brace' },
  bolt: { answers: ['sweeping_flurry'], reads: 'out-ranging the flurry' },
  force: { answers: ['rushing_lunge'], reads: 'force meets the rush' },
  lightning: { answers: ['heavy_smash'], reads: 'faster than the wind-up' },
  wind: { answers: ['sweeping_flurry'], reads: 'the flurry is pulled off its line' },
  ward: { answers: ['qi_projectile'], reads: 'the ward takes the orb' },
};

/** Every intent a recipe answers, in the order of `MARTIAL_INTENTS`, none twice. */
export function answersOf(recipe: readonly RuneId[]): MartialIntent[] {
  const hit = new Set<MartialIntent>();
  for (const id of recipe) for (const a of ANSWERS[id]?.answers ?? []) hit.add(a);
  return MARTIAL_INTENTS.filter((i) => hit.has(i));
}

/** Does a technique with these answers counter an art of this intent? */
export function answers(spec: { answers: readonly MartialIntent[] }, intent: MartialIntent): boolean {
  return spec.answers.includes(intent);
}
