/**
 * Putting an arena into the world. Pure logic; the writing itself is the prefab library's.
 *
 *   const arena = getArena('sunken_eclipse_sanctum');
 *   const origin = { x, y: arenaOriginY(arena, surfaceOriginY(world, arena, x, z)), z };
 *   registerStamp(registry, world, stampArena(world, arena, origin, 0, 'crimson_sect'));
 *   const furniture = arenaProps(arena, origin, 0);
 */
import type { Vec3i } from '../../types';
import { EMISSIVE } from '../blocks';
import type { PaletteSource } from '../prefabs/palette';
import { stampBlueprint, type PrefabStamp } from '../prefabs/place';
import { CarveAir, type Rotation } from '../prefabs/schema';
import { rotatedFootprint, type PlacedProp, type PropRotation } from '../props/placement';
import type { VoxelWorld } from '../VoxelWorld';
import { lootProp } from './props';
import type { ArenaBlueprint } from './schema';

/** Origin height that sets the arena's rim into the turf, given the first free y of the plot. */
export const arenaOriginY = (arena: ArenaBlueprint, plotY: number): number => plotY - 1 - arena.groundY;

export const stampArena = (world: VoxelWorld, arena: ArenaBlueprint, origin: Vec3i, rotation: Rotation = 0, palette?: PaletteSource): PrefabStamp =>
  stampBlueprint(world, arena, origin, rotation, palette === undefined ? {} : { remap: palette });

/** The arena's props in world space, turned with it. */
export function arenaProps(arena: ArenaBlueprint, origin: Vec3i, rotation: Rotation = 0): PlacedProp[] {
  const { x: w, z: d } = arena.dims;
  return arena.props.map((a) => {
    const def = lootProp(a.propId), f = rotatedFootprint(def, a.rot);
    const cx = a.x + f.w / 2, cz = a.z + f.d / 2;
    const [rx, rz] = rotation === 0 ? [cx, cz] : rotation === 1 ? [d - cz, cx] : rotation === 2 ? [w - cx, d - cz] : [cz, w - cx];
    const rot = ((a.rot + rotation) % 4) as PropRotation, g = rotatedFootprint(def, rot);
    const placed: PlacedProp = { propId: a.propId, x: origin.x + rx - g.w / 2, y: origin.y + a.y, z: origin.z + rz - g.d / 2, rot };
    if (a.variant !== undefined) placed.variant = a.variant;
    return placed;
  });
}

/** Blocks that carry a light halo (lanterns, crystals, fires). */
export function arenaGlow(arena: ArenaBlueprint): number {
  let n = 0;
  for (const c of arena.grid.cells) if (c < CarveAir && EMISSIVE[c] >= 1) n++;
  return n;
}
