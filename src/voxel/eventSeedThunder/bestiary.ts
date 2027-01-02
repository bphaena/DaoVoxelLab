import type { StormDef } from './creature';
import { LIGHTNING_ELEMENTAL } from './elemental';
import { WRATHFUL_THUNDER_GOD } from './thunderGod';

export type StormCreatureId = 'lightning_elemental' | 'wrathful_thunder_god';

export const STORM_CREATURES: readonly StormDef[] = [LIGHTNING_ELEMENTAL, WRATHFUL_THUNDER_GOD];

export function getStormCreature(id: StormCreatureId): StormDef {
  const d = STORM_CREATURES.find((c) => c.id === id);
  if (!d) throw new Error(`unknown storm creature '${id}'`);
  return d;
}
