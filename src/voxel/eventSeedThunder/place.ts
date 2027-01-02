/**
 * Putting the seed into the world and letting it grow there. Pure logic; the writing is the prefab library's.
 *
 *   const y = seedOriginY(surfaceOriginY(world, getSeed(1), x, z));
 *   let seed = plantSeed(world, registry, { x, y, z }, 0, 'frost_stone');
 *   seed = evolveSeed(world, registry, seed);   // 1 -> 2, later 2 -> 3, in the same place and palette
 */
import type { IPrefabRegistry, PrefabInfo, Vec3i } from '../../types';
import { EMISSIVE } from '../blocks';
import type { PaletteSource } from '../prefabs/palette';
import { localToWorld, registerStamp, stampBlueprint, swapBlueprint, type PrefabStamp } from '../prefabs/place';
import { CarveAir, type LocalCell, type Rotation } from '../prefabs/schema';
import type { VoxelWorld } from '../VoxelWorld';
import { thunderSeedCairn } from './cairn';
import { thunderSeedCrucible } from './crucible';
import { LAND, type SeedAnchors, type SeedBlueprint, type SeedStage } from './schema';
import { thunderSeedShrine } from './shrine';

export const SEED_STAGES: readonly SeedBlueprint[] = [thunderSeedCairn, thunderSeedShrine, thunderSeedCrucible];

export function getSeed(stage: SeedStage): SeedBlueprint {
  const s = SEED_STAGES[stage - 1];
  if (!s) throw new Error(`the thunder seed has no stage ${stage}`);
  return s;
}

/** Origin height that sets the plot into the turf, given the first free y over it. */
export const seedOriginY = (plotY: number): number => plotY - 1 - LAND;

/** A seed standing in the world. */
export interface PlantedSeed {
  stage: SeedStage;
  stamp: PrefabStamp;
  /** Its entry in the registry: whole, damaged and repaired like any building. */
  info: PrefabInfo;
}

type Registry = IPrefabRegistry & { setCarved?(prefabId: number, cells: readonly number[]): void };

export function plantSeed(world: VoxelWorld, registry: Registry, origin: Vec3i, rotation: Rotation = 0, palette?: PaletteSource, stage: SeedStage = 1): PlantedSeed {
  const blueprint = getSeed(stage);
  const stamp = stampBlueprint(world, blueprint, origin, rotation, palette === undefined ? {} : { remap: palette });
  return { stage, stamp, info: registerStamp(registry, world, stamp) };
}

/**
 * Replace a planted seed by its next stage (or by `to`). The old stage goes completely, damaged or whole:
 * the land it covered comes back first, then the new stage is written and registered under its own name.
 */
export function evolveSeed(world: VoxelWorld, registry: Registry, seed: PlantedSeed, to: SeedStage = (seed.stage + 1) as SeedStage): PlantedSeed {
  const stamp = swapBlueprint(world, seed.stamp, getSeed(to), registry);
  // The old entry owns nothing any more; a reset must not dig its open spaces again either.
  registry.setCarved?.(seed.info.id, []);
  return { stage: to, stamp, info: registerStamp(registry, world, stamp) };
}

/** The anchor table in world voxels. */
export function seedAnchors({ stage, stamp }: Pick<PlantedSeed, 'stage' | 'stamp'>): SeedAnchors {
  const a = getSeed(stage).anchors, at = (c: LocalCell): LocalCell => localToWorld(stamp, c.x, c.y, c.z), all = (l: readonly LocalCell[]): LocalCell[] => l.map(at);
  return {
    entrance: at(a.entrance), playerStart: at(a.playerStart), heart: at(a.heart), lootSpot: at(a.lootSpot), skySpot: at(a.skySpot),
    summonSpots: all(a.summonSpots), hoverSpots: all(a.hoverSpots), strikePoints: all(a.strikePoints),
  };
}

/** Blocks that carry a light halo (crystals, lanterns, fires). */
export function seedGlow(seed: SeedBlueprint): number {
  let n = 0;
  for (const c of seed.grid.cells) if (c < CarveAir && EMISSIVE[c] >= 1) n++;
  return n;
}
