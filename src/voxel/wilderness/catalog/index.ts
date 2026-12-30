/** The ten wilderness set-pieces, looked up by id or by biome. Pure data. */
import type { DraftSetPiece } from '../builder';
import type { WildernessBiome, WildernessSetPiece } from '../schema';
import { ancientTollGateBridge } from './ancient_toll_gate_bridge';
import { banditAmbushCamp } from './bandit_ambush_camp';
import { banditStockadeFort } from './bandit_stockade_fort';
import { cultistEclipseTemple } from './cultist_eclipse_temple';
import { cultistRitualClearing } from './cultist_ritual_clearing';
import { mossyMountainShrine } from './mossy_mountain_shrine';
import { roadsideTeaWaystation } from './roadside_tea_waystation';
import { ruinedWatchtower } from './ruined_watchtower';
import { spiritVeinClearing } from './spirit_vein_clearing';
import { wildernessBeastDen } from './wilderness_beast_den';

const DRAFTS: readonly DraftSetPiece[] = [
  banditAmbushCamp, banditStockadeFort, cultistRitualClearing, cultistEclipseTemple,
  roadsideTeaWaystation, ancientTollGateBridge, ruinedWatchtower,
  wildernessBeastDen, spiritVeinClearing, mossyMountainShrine,
];

/** `swappableWith` lists pieces with the same plot AND the same ground layer, as `swapBlueprint` needs. */
export const WILDERNESS_SET_PIECES: readonly WildernessSetPiece[] = DRAFTS.map((a) => ({
  ...a,
  swappableWith: DRAFTS.filter((b) => a !== b && a.footprint === b.footprint && a.groundY === b.groundY).map((b) => b.id),
}));

const BY_ID = new Map(WILDERNESS_SET_PIECES.map((p) => [p.id, p]));

export function getSetPiece(id: string): WildernessSetPiece {
  const p = BY_ID.get(id);
  if (!p) throw new Error(`unknown wilderness set-piece '${id}'`);
  return p;
}

export const setPiecesFor = (biome: WildernessBiome): readonly WildernessSetPiece[] => WILDERNESS_SET_PIECES.filter((p) => p.biomes.includes(biome));

/** What a neglected piece turns into, or null when it is as bad as it gets. */
export const upgradeOf = (piece: WildernessSetPiece): WildernessSetPiece | null => (piece.upgradeTo ? getSetPiece(piece.upgradeTo) : null);
