/**
 * Village & town life pack: 14 buildings. Self-contained, so it can be merged into the main
 * catalog by spreading TOWN_PREFABS and TOWN_DEFAULT_ACCESS.
 */
import type { DraftBlueprint } from '../../builder';
import type { AccessLevel } from '../../ownership';
import type { PrefabBlueprint } from '../../schema';
import { apothecaryHerbShop } from './apothecary_herb_shop';
import { bakeryOvenHouse } from './bakery_oven_house';
import { carpenterLumberMill } from './carpenter_lumber_mill';
import { fishermanBoathouse } from './fisherman_boathouse';
import { grandTwoStoryInn } from './grand_two_story_inn';
import { hotSpringBathhouse } from './hot_spring_bathhouse';
import { lanternShop } from './lantern_shop';
import { pawnshopBank } from './pawnshop_bank';
import { peasantCottageRect } from './peasant_cottage_rect';
import { silkTailorShop } from './silk_tailor_shop';
import { stableCartShed } from './stable_cart_shed';
import { villageGatehouse } from './village_gatehouse';
import { villageGranaryV2 } from './village_granary_v2';
import { villageShrine } from './village_shrine';

const DRAFTS: readonly DraftBlueprint[] = [
  villageShrine, lanternShop, fishermanBoathouse, peasantCottageRect,
  apothecaryHerbShop, silkTailorShop, pawnshopBank, villageGranaryV2, bakeryOvenHouse, carpenterLumberMill, stableCartShed, villageGatehouse,
  hotSpringBathhouse, grandTwoStoryInn,
];

/** In display order. `swappableWith` lists this pack's own fits; the main catalog recomputes it over everything. */
export const TOWN_PREFABS: readonly PrefabBlueprint[] = DRAFTS.map((a) => ({
  ...a,
  swappableWith: DRAFTS.filter((b) => b !== a && b.footprint === a.footprint && b.placement === a.placement).map((b) => b.id),
}));

/** Access each building starts with. Shops use `residents`: open to all by day, closed after dark. */
export const TOWN_DEFAULT_ACCESS: Readonly<Record<string, AccessLevel>> = {
  village_shrine: 'public',
  lantern_shop: 'residents',
  fisherman_boathouse: 'residents',
  peasant_cottage_rect: 'residents',
  apothecary_herb_shop: 'residents',
  silk_tailor_shop: 'residents',
  pawnshop_bank: 'residents',
  village_granary_v2: 'private',
  bakery_oven_house: 'residents',
  carpenter_lumber_mill: 'residents',
  stable_cart_shed: 'residents',
  village_gatehouse: 'public',
  hot_spring_bathhouse: 'public',
  grand_two_story_inn: 'public',
};
