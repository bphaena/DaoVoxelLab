/** The twelve tower modules, looked up by id. */
import type { TowerModule } from '../schema';
import { towerAscensionStair } from './ascension_stair';
import { towerBossVault } from './boss_vault';
import { towerChasmBridge } from './chasm_bridge';
import { towerCombatArenaSquare } from './combat_arena_square';
import { towerCombatArenaTiered } from './combat_arena_tiered';
import { towerCornerCloister } from './corner_cloister';
import { towerCrossroadsRotunda } from './crossroads_rotunda';
import { towerEntrySanctum } from './entry_sanctum';
import { towerMeditationShrine } from './meditation_shrine';
import { towerPillarGauntlet } from './pillar_gauntlet';
import { towerTreasureVault } from './treasure_vault';
import { towerVerticalShaft } from './vertical_shaft';

export const TOWER_MODULES: readonly TowerModule[] = [
  towerEntrySanctum, towerCombatArenaSquare, towerCombatArenaTiered, towerPillarGauntlet, towerChasmBridge, towerVerticalShaft,
  towerCrossroadsRotunda, towerCornerCloister, towerTreasureVault, towerMeditationShrine, towerAscensionStair, towerBossVault,
];

const BY_ID: ReadonlyMap<string, TowerModule> = new Map(TOWER_MODULES.map((m) => [m.id, m]));

export function getTowerModule(id: string): TowerModule {
  const m = BY_ID.get(id);
  if (!m) throw new Error(`unknown tower module '${id}'`);
  return m;
}
