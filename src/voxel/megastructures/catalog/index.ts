/** The mega-structure catalog. Pure data, built once on import. */
import type { MegaStructure, MegaStructureId } from '../schema';
import { grandMartialAmphitheater } from './grand_martial_amphitheater';
import { grandSectCitadel } from './grand_sect_citadel';
import { grandTradingGuildhall } from './grand_trading_guildhall';
import { imperialThronePalace } from './imperial_throne_palace';
import { nineTierAscensionPagoda } from './nine_tier_ascension_pagoda';
import { subterraneanDragonVault } from './subterranean_dragon_vault';

export const MEGA_STRUCTURES: readonly MegaStructure[] = [
  imperialThronePalace, nineTierAscensionPagoda, grandSectCitadel, grandMartialAmphitheater, grandTradingGuildhall, subterraneanDragonVault,
];

const BY_ID = new Map(MEGA_STRUCTURES.map((m) => [m.id, m]));

export function getMegaStructure(id: MegaStructureId): MegaStructure {
  const m = BY_ID.get(id);
  if (!m) throw new Error(`unknown mega-structure '${id}'`);
  return m;
}
