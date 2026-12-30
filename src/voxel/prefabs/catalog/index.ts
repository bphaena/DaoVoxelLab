/**
 * The prefab catalog: every blueprint, by id and in display order.
 *
 * `PREFAB_LIST` / `PREFABS` are the 12-building base pack. `ALL_PREFABS` / `ALL_PREFABS_BY_ID` /
 * `ALL_DEFAULT_ACCESS` span all 40 (base + town + sects) and are what gameplay should query.
 */
import type { PrefabBlueprint } from '../schema';
import type { DraftBlueprint } from '../builder';
import { DEFAULT_ACCESS, type AccessLevel } from '../ownership';
import { SECT_DEFAULT_ACCESS, SECT_PREFABS } from './sects';
import { TOWN_DEFAULT_ACCESS, TOWN_PREFABS } from './town';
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

export { TOWN_PREFABS, TOWN_DEFAULT_ACCESS } from './town';
export { SECT_PREFABS, SECT_DEFAULT_ACCESS } from './sects';

const ALL_SOURCES: readonly PrefabBlueprint[] = [...PREFAB_LIST, ...TOWN_PREFABS, ...SECT_PREFABS];

/** All 40 blueprints: base pack, then town, then sects. `swappableWith` is recomputed across every pack. */
export const ALL_PREFABS: readonly PrefabBlueprint[] = ALL_SOURCES.map((a) => ({
  ...a,
  swappableWith: ALL_SOURCES.filter((b) => compatible(a, b)).map((b) => b.id),
}));

export const ALL_PREFABS_BY_ID: ReadonlyMap<string, PrefabBlueprint> = new Map(ALL_PREFABS.map((p) => [p.id, p]));

/** Starting access for every one of the 40 blueprints, keyed by id. */
export const ALL_DEFAULT_ACCESS: Readonly<Record<string, AccessLevel>> = {
  ...DEFAULT_ACCESS, ...TOWN_DEFAULT_ACCESS, ...SECT_DEFAULT_ACCESS,
};

/** Looks a blueprint up across all packs. */
export function getAnyPrefab(id: string): PrefabBlueprint {
  const p = ALL_PREFABS_BY_ID.get(id);
  if (!p) throw new Error(`unknown prefab '${id}'`);
  return p;
}
