/**
 * What a recipe costs (plan §7.3): Qi, Strain on the caster's own guard, cooldown and capacity
 * weight. Products are taken in canonical rune order, so the cost of a recipe does not depend on
 * the order its runes were written in. Pure.
 */
import { recipeWeight, type Recipe } from './grammar';
import { RUNES, runeRank, type RuneId } from './runes';

export const COST_RANGE = {
  qi: { min: 5, max: 90 },
  strain: { min: 0, max: 40 },
  cooldown: { min: 1, max: 20 },
} as const;

export interface TechniqueCost {
  qi: number;
  strain: number;
  cooldown: number;
  weight: number;
}

const clamp = (v: number, r: { min: number; max: number }): number => Math.min(r.max, Math.max(r.min, v));
const round2 = (v: number): number => Math.round(v * 100) / 100;

/** The recipe's runes in canonical order (the Shape first in either order). */
export function canonical(recipe: Recipe): RuneId[] {
  return recipe.slice().sort((a, b) => runeRank(a) - runeRank(b));
}

export function costOf(recipe: Recipe): TechniqueCost {
  const shape = RUNES[recipe[0]].base;
  if (!shape) throw new Error(`costOf: "${recipe[0]}" is not a Shape`);
  let qi = shape.qi, cooldown = shape.cooldown, strain = 0;
  for (const id of canonical(recipe)) {
    const r = RUNES[id];
    qi *= r.qiMul;
    cooldown *= r.cdMul;
    strain += r.strain;
  }
  return {
    qi: clamp(Math.round(round2(qi)), COST_RANGE.qi),
    strain: clamp(strain, COST_RANGE.strain),
    cooldown: clamp(round2(cooldown), COST_RANGE.cooldown),
    weight: recipeWeight(recipe),
  };
}
