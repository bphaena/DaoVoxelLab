/** Two rival martial schools, built to one anchor contract. No three.js anywhere in here. */
import { bambooMistSwordDojo } from './bambooMist';
import { ironFistFoundryDojo } from './ironFist';
import type { DojoBlueprint, DojoId } from './schema';

export * from './schema';
export * from './place';

export const DOJOS: readonly DojoBlueprint[] = [ironFistFoundryDojo, bambooMistSwordDojo];

export function getDojo(id: DojoId): DojoBlueprint {
  const d = DOJOS.find((p) => p.id === id);
  if (!d) throw new Error(`unknown dojo '${id}'`);
  return d;
}
