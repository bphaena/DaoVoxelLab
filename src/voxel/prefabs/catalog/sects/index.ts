/**
 * Sects, courts, underground & wilderness pack: 14 prefabs on the shared footprints and sockets.
 * Kept apart from the core catalog; `SECT_DRAFTS` can be spread into its draft list and
 * `SECT_DEFAULT_ACCESS` into `DEFAULT_ACCESS` when the packs are merged.
 */
import type { DraftBlueprint } from '../../builder';
import type { AccessLevel } from '../../ownership';
import type { PrefabBlueprint } from '../../schema';
import { alchemyFurnacePavilion } from './alchemy_furnace_pavilion';
import { banditLootWarehouse } from './bandit_loot_warehouse';
import { bellDrumTower } from './bell_drum_tower';
import { cultistRitualTemple } from './cultist_ritual_temple';
import { magistrateCourtroomYamen } from './magistrate_courtroom_yamen';
import { nobleBanquetHall } from './noble_banquet_hall';
import { palaceCorridorLink } from './palace_corridor_link';
import { princessGardenPavilion } from './princess_garden_pavilion';
import { ruinedAncientPagoda } from './ruined_ancient_pagoda';
import { sutraLibraryTower } from './sutra_library_tower';
import { swordTestingArena } from './sword_testing_arena';
import { undergroundCellblock } from './underground_cellblock';
import { undergroundDarkMageLab } from './underground_dark_mage_lab';
import { undergroundSecretPassage } from './underground_secret_passage';

export const SECT_DRAFTS: readonly DraftBlueprint[] = [
  palaceCorridorLink, undergroundSecretPassage, bellDrumTower, banditLootWarehouse,
  alchemyFurnacePavilion, sutraLibraryTower, princessGardenPavilion, undergroundCellblock,
  undergroundDarkMageLab, ruinedAncientPagoda, cultistRitualTemple,
  magistrateCourtroomYamen, swordTestingArena, nobleBanquetHall,
];

/** `swappableWith` lists swaps inside this pack only. */
export const SECT_PREFABS: readonly PrefabBlueprint[] = SECT_DRAFTS.map((a) => ({
  ...a,
  swappableWith: SECT_DRAFTS.filter(
    (b) => a !== b && a.footprint === b.footprint && (a.placement === b.placement || a.placement === 'both' || b.placement === 'both'),
  ).map((b) => b.id),
}));

/** Access each building starts with when nobody says otherwise. Keyed by prefab id. */
export const SECT_DEFAULT_ACCESS: Readonly<Record<string, AccessLevel>> = {
  palace_corridor_link: 'public',
  underground_secret_passage: 'private',
  bell_drum_tower: 'public',
  bandit_loot_warehouse: 'restricted',
  alchemy_furnace_pavilion: 'private',
  sutra_library_tower: 'private',
  princess_garden_pavilion: 'private',
  underground_cellblock: 'restricted',
  underground_dark_mage_lab: 'restricted',
  ruined_ancient_pagoda: 'public',
  cultist_ritual_temple: 'private',
  magistrate_courtroom_yamen: 'public',
  sword_testing_arena: 'public',
  noble_banquet_hall: 'private',
};
