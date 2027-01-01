/**
 * The Siege Yard: a practice range of four free-standing target walls in a row, one per
 * hardness tier, where the difference between plaster and fortress stone can be felt.
 *
 * Each wall is `SIEGE_WALL.width` x `SIEGE_WALL.height` voxels of ONE material, one voxel
 * thick, on a fortress-stone footing (so the ground under a target does not wash out with the
 * first crater). Each wall is its own prefab, named for its material: the builders mend them
 * one by one, and the building labels name each material over its wall (a `SettlementSite`
 * per wall, the list the labels already read).
 *
 * Behind the middle of each wall stands a fortress-stone marker stele, alternately tall and
 * short. It marks the target when the wall itself is gone, and it is what the label floats
 * over: neighbouring labels sit at two heights, so all four names can be read from the firing
 * line instead of hiding one another.
 *
 * The row runs west to east and is shot at from the north: warded, heavy, medium, light, so a
 * shooter reads them light to warded from left to right. The two that shrug a blast off stand
 * one voxel apart; the others two, so a centred first-tier blast on one does not reach the next.
 *
 * Pure (no three.js / DOM); it adds no glow voxels.
 */
import type { IPrefabRegistry, Vec3i } from '../types';
import { BlockId as B } from './blocks';
import { BLOCK_HARDNESS, type TierName } from './hardness';
import type { SettlementSite } from './RegionGenerator';
import { Sculptor } from './SiteTools';
import { FEET, GROUND_Y } from './TownGenerator';
import type { VoxelWorld } from './VoxelWorld';

/** One target wall: five wide, four tall, one thick. */
export const SIEGE_WALL = { width: 5, height: 4 } as const;

/** How far the marker steles rise above the wall top, west to east: neighbours differ by three. */
const STELE_RISE = [4, 1, 4, 1] as const;

/** West-edge offsets of the four walls from the yard's `x0`, west to east. */
const OFFSETS = [0, 6, 13, 20] as const;
/** Voxels from the west edge of the first wall to the east edge of the last. */
export const SIEGE_YARD_LENGTH = OFFSETS[3] + SIEGE_WALL.width;

export interface SiegeTarget {
  /** The wall's only block. */
  block: B;
  /** The material's name as the label shows it. */
  material: string;
}

export interface SiegeYardSpec {
  /** Prefix of the four prefab names ("Siege Yard" -> "Siege Yard: Plaster"); unique per town. */
  name: string;
  /** West end of the row and the z of the walls. The footing takes `z` and `z + 1`. */
  x0: number;
  z: number;
  /** The light and the medium wall of this town; the heavy and the warded are the same everywhere. */
  light: SiegeTarget;
  medium: SiegeTarget;
}

export interface SiegeWall {
  name: string;
  tier: TierName;
  block: B;
  /** The wall's voxels: `min.y` is the feet row, the footing lies below it. */
  min: Vec3i;
  max: Vec3i;
  /** The marker stele behind it: a one-voxel column from the feet row up to `top`. */
  stele: { x: number; z: number; top: number };
}

const HEAVY: SiegeTarget = { block: B.FortressStone, material: 'Fortress Stone' };
const WARDED: SiegeTarget = { block: B.WardedWall, material: 'Warded Wall' };

/** True for the prefab name of a target wall of any town's yard ("Siege Yard: Plaster", "Gorge Siege Yard: Plank"). */
export const isSiegeWall = (prefabName: string): boolean => prefabName.includes('Siege Yard: ');

/** The four walls of a yard, west to east, without building anything. */
export function siegeWalls(spec: SiegeYardSpec): SiegeWall[] {
  const targets = [WARDED, HEAVY, spec.medium, spec.light];
  return targets.map((t, i) => {
    const x = spec.x0 + OFFSETS[i];
    const top = FEET + SIEGE_WALL.height - 1;
    return {
      name: `${spec.name}: ${t.material}`,
      tier: BLOCK_HARDNESS[t.block].name,
      block: t.block,
      min: { x, y: FEET, z: spec.z },
      max: { x: x + SIEGE_WALL.width - 1, y: top, z: spec.z },
      stele: { x: x + (SIEGE_WALL.width >> 1), z: spec.z + 1, top: top + STELE_RISE[i] },
    };
  });
}

/** Every column the yard stands on (walls, footing and steles), for a generator to keep clear. */
export function siegeYardRect(spec: SiegeYardSpec): { x0: number; z0: number; x1: number; z1: number } {
  return { x0: spec.x0, z0: spec.z, x1: spec.x0 + SIEGE_YARD_LENGTH - 1, z1: spec.z + 1 };
}

/**
 * Build the yard on flat ground and register each wall. Returns one site per wall: `door` is
 * the feet cell at the foot of its north face, `arrive` the cell three steps back from it.
 */
export function buildSiegeYard(world: VoxelWorld, prefabs: IPrefabRegistry, spec: SiegeYardSpec): SettlementSite[] {
  const sites: SettlementSite[] = [];
  const sc = new Sculptor(world, prefabs);
  for (const w of siegeWalls(spec)) {
    sc.fill(w.min.x, GROUND_Y, w.min.z, w.max.x, GROUND_Y, w.min.z + 1, B.FortressStone);
    sc.fill(w.min.x, w.min.y, w.min.z, w.max.x, w.max.y, w.max.z, w.block);
    sc.fill(w.stele.x, FEET, w.stele.z, w.stele.x, w.stele.top, w.stele.z, B.FortressStone);
    sc.register(w.name);
    const cx = (w.min.x + w.max.x) >> 1;
    sites.push({
      name: w.name,
      blueprint: '',
      rect: { x0: w.min.x, z0: w.min.z, x1: w.max.x, z1: w.max.z },
      arrive: { x: cx, y: FEET, z: w.min.z - 4 },
      door: { x: cx, y: FEET, z: w.min.z - 1 },
      spots: {},
    });
  }
  return sites;
}
