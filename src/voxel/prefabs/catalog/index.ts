/** The prefab catalog: every blueprint, by id and in display order. */
import type { PrefabBlueprint } from '../schema';
import type { DraftBlueprint } from '../builder';
import { asceticMountainCave } from './ascetic_mountain_cave';
import { banditWatchtower } from './bandit_watchtower';
import { courtyardTeahouse } from './courtyard_teahouse';
import { jailBarracks } from './jail_barracks';
import { marketStallRow } from './market_stall_row';
import { nobleRiversideManor } from './noble_riverside_manor';
import { palaceHallWing } from './palace_hall_wing';
import { sectMountainGate } from './sect_mountain_gate';
import { smithyWorkshop } from './smithy_workshop';
import { undergroundCrossroads } from './underground_crossroads';
import { undergroundCultivationVault } from './underground_cultivation_vault';
import { woodlandCabin } from './woodland_cabin';

const DRAFTS: readonly DraftBlueprint[] = [
  woodlandCabin, marketStallRow, banditWatchtower, undergroundCrossroads,
  jailBarracks, smithyWorkshop, courtyardTeahouse, asceticMountainCave, undergroundCultivationVault,
  sectMountainGate, palaceHallWing, nobleRiversideManor,
];

const compatible = (a: DraftBlueprint, b: DraftBlueprint): boolean =>
  a !== b && a.footprint === b.footprint && (a.placement === b.placement || a.placement === 'both' || b.placement === 'both');

export const PREFAB_LIST: readonly PrefabBlueprint[] = DRAFTS.map((a) => ({
  ...a,
  swappableWith: DRAFTS.filter((b) => compatible(a, b)).map((b) => b.id),
}));

export const PREFABS: ReadonlyMap<string, PrefabBlueprint> = new Map(PREFAB_LIST.map((p) => [p.id, p]));

export function getPrefab(id: string): PrefabBlueprint {
  const p = PREFABS.get(id);
  if (!p) throw new Error(`unknown prefab '${id}'`);
  return p;
}
