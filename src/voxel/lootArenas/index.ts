/** Ten loot, relic and shop props, and two open-air boss arenas. No three.js anywhere in here. */
import { sunkenEclipseSanctum } from './eclipseSanctum';
import { spiritPeachRidgeClearing } from './peachRidge';
import type { ArenaBlueprint, ArenaId } from './schema';

export * from './schema';
export * from './place';
export { LOOT_PROPS, lootProp } from './props';

export const ARENAS: readonly ArenaBlueprint[] = [spiritPeachRidgeClearing, sunkenEclipseSanctum];

export function getArena(id: ArenaId): ArenaBlueprint {
  const a = ARENAS.find((p) => p.id === id);
  if (!a) throw new Error(`unknown arena '${id}'`);
  return a;
}
