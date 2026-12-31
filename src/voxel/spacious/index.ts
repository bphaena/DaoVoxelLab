/**
 * Spacious Town & City pack: twelve buildings made for a third-person camera, plus the palettes
 * that repaint them for five different cities. Self-contained: nothing here registers itself, so
 * merging it into the main catalog is a matter of spreading SPACIOUS_PREFABS and
 * SPACIOUS_DEFAULT_ACCESS.
 */
import type { AccessLevel } from '../prefabs/ownership';
import { adventurersGuildHall } from './adventurers_guild_hall';
import { cityGranaryStorehouse } from './city_granary_storehouse';
import { clanAncestralHall } from './clan_ancestral_hall';
import { coveredMarketArcade } from './covered_market_arcade';
import { grandApothecaryHall } from './grand_apothecary_hall';
import { grandBakeryMill } from './grand_bakery_mill';
import type { SpaciousBlueprint, SpaciousDraft } from './kit';
import { masterSmithyHall } from './master_smithy_hall';
import { nobleCourtyardResidence } from './noble_courtyard_residence';
import { spaciousCourtyardInn } from './spacious_courtyard_inn';
import { spaciousDojoHall } from './spacious_dojo_hall';
import { spaciousTeahouseParlor } from './spacious_teahouse_parlor';
import { townGuardhousePrison } from './town_guardhouse_prison';

export { SPACE_RULES, type PropPlacement, type RoomKind, type SpaciousBlueprint, type SpaciousRoom } from './kit';
export { propSeeds } from './furnish';
export { CITY_PALETTES, CITY_THEMES, applyCityPalette, withCityPalette, type BlockRemap, type CityTheme } from './palettes';

const DRAFTS: readonly SpaciousDraft[] = [
  spaciousCourtyardInn, adventurersGuildHall, spaciousDojoHall, masterSmithyHall, grandBakeryMill, spaciousTeahouseParlor,
  townGuardhousePrison, nobleCourtyardResidence, grandApothecaryHall, cityGranaryStorehouse, clanAncestralHall, coveredMarketArcade,
];

/** In display order. `swappableWith` lists this pack's own fits. */
export const SPACIOUS_PREFABS: readonly SpaciousBlueprint[] = DRAFTS.map((a) => ({
  ...a,
  swappableWith: DRAFTS.filter((b) => b !== a && b.footprint === a.footprint && b.placement === a.placement).map((b) => b.id),
}));

const BY_ID: ReadonlyMap<string, SpaciousBlueprint> = new Map(SPACIOUS_PREFABS.map((p) => [p.id, p]));

export function getSpacious(id: string): SpaciousBlueprint {
  const p = BY_ID.get(id);
  if (!p) throw new Error(`unknown spacious prefab '${id}'`);
  return p;
}

/** Access each building starts with. Shops use `residents`: open to all by day, closed after dark. */
export const SPACIOUS_DEFAULT_ACCESS: Readonly<Record<string, AccessLevel>> = {
  spacious_courtyard_inn: 'public',
  adventurers_guild_hall: 'public',
  spacious_dojo_hall: 'public',
  master_smithy_hall: 'residents',
  grand_bakery_mill: 'residents',
  spacious_teahouse_parlor: 'public',
  town_guardhouse_prison: 'restricted',
  noble_courtyard_residence: 'private',
  grand_apothecary_hall: 'residents',
  city_granary_storehouse: 'private',
  clan_ancestral_hall: 'private',
  covered_market_arcade: 'public',
};
