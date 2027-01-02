/**
 * Putting the proving ground into the world. Pure logic; the writing itself is the prefab library's.
 *
 *   const origin = { x, y: warlordArenaOriginY(surfaceOriginY(world, WARLORD_ARENA, x, z)), z };
 *   registerStamp(registry, world, stampWarlordArena(world, origin, 0, 'imperial_gold'));
 *   const { bossSpot, playerStart } = warlordArenaAnchors(origin, 0);
 */
import type { Vec3i } from '../../types';
import { EMISSIVE } from '../blocks';
import type { PaletteSource } from '../prefabs/palette';
import { localToWorld, stampBlueprint, type PrefabStamp } from '../prefabs/place';
import { CarveAir, type Rotation } from '../prefabs/schema';
import type { VoxelWorld } from '../VoxelWorld';
import { WARLORD_ARENA } from './provingGround';
import type { WarlordArenaAnchors } from './schema';

/** Origin height that lays the floor level with the turf, given the first free y of the plot. */
export const warlordArenaOriginY = (plotY: number): number => plotY - 1 - WARLORD_ARENA.groundY;

export const stampWarlordArena = (world: VoxelWorld, origin: Vec3i, rotation: Rotation = 0, palette?: PaletteSource): PrefabStamp =>
  stampBlueprint(world, WARLORD_ARENA, origin, rotation, palette === undefined ? {} : { remap: palette });

/** Every anchor as a world feet cell, turned with the arena. */
export function warlordArenaAnchors(origin: Vec3i, rotation: Rotation = 0): WarlordArenaAnchors {
  const to = (c: Vec3i): Vec3i => localToWorld({ blueprint: WARLORD_ARENA, origin, rotation }, c.x, c.y, c.z);
  const a = WARLORD_ARENA.anchors;
  return {
    entrance: to(a.entrance),
    playerStart: to(a.playerStart),
    bossSpot: to(a.bossSpot),
    commandSpot: to(a.commandSpot),
    lootSpot: to(a.lootSpot),
    bannerSpots: a.bannerSpots.map(to),
  };
}

/** Blocks that carry a light halo (lanterns, fires). */
export function warlordArenaGlow(): number {
  let n = 0;
  for (const c of WARLORD_ARENA.grid.cells) if (c < CarveAir && EMISSIVE[c] >= 1) n++;
  return n;
}
