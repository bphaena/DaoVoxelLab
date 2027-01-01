/**
 * The Giant Hollow Spirit-Tree: what a monumental climbable dungeon adds to an ordinary prefab.
 *
 * Pure data (no three.js, no DOM), safe in Vitest and workers. Local space is the prefab one:
 * +X east, +Z south, y = 0 the floor layer (feet at y = 1), main entrance facing south.
 *
 * A `TreeDungeon` IS a `PrefabBlueprint`, so `stampBlueprint`, `registerStamp` and `socketCells`
 * take it as it is. It is 82 voxels tall: it needs a world of `sizeY` 128.
 *
 * The anchors are positions only. What spawns there, when a chest fills again and how the boss
 * moves belong to whoever runs the dungeon.
 */
import type { FootprintId, LocalCell, PrefabBlueprint } from '../prefabs/schema';
import type { PropRotation } from '../props/placement';

/** Extents of the plot. Odd, so the trunk has a middle voxel. */
export const TREE_DIMS = { x: 45, y: 82, z: 45 } as const;
/** Middle voxel of the trunk, along X and along Z. */
export const TREE_CENTER = 22;

/** Most voxels with a light halo (lanterns, spirit lanterns, crystals) the tree may hold. */
export const TREE_GLOW_BUDGET = 96;

export type TreeZoneId = 'root_cavern' | 'trunk_chambers' | 'branch_gauntlet' | 'canopy_crown';

/** A storey band of the climb: feet cells with y0 <= y < y1 belong to it. */
export interface TreeZone {
  id: TreeZoneId;
  name: string;
  y0: number;
  y1: number;
}

export const TREE_ZONES: readonly TreeZone[] = [
  { id: 'root_cavern', name: 'Root Cavern', y0: 0, y1: 16 },
  { id: 'trunk_chambers', name: 'Hollow Trunk Chambers', y0: 16, y1: 48 },
  { id: 'branch_gauntlet', name: 'Branch Bridge Gauntlet', y0: 48, y1: 60 },
  { id: 'canopy_crown', name: 'Open-Sky Canopy Crown', y0: 60, y1: TREE_DIMS.y },
];

export const zoneAt = (y: number): TreeZoneId => (TREE_ZONES.find((z) => y < z.y1) ?? TREE_ZONES[TREE_ZONES.length - 1]).id;

/** A feet cell with room around it. Ids are stable, so a respawn table can key on them. */
export interface SpawnAnchor extends LocalCell {
  id: string;
  zone: TreeZoneId;
}

/** A point in the air: a body's middle, not its feet. */
export type AirAnchor = SpawnAnchor;

/** How far a chest's contents have ripened, poorest first. The higher in the tree, the riper. */
export const RIPENING_TIERS = ['budding', 'ripening', 'ripe', 'ancient'] as const;
export type RipeningTier = (typeof RIPENING_TIERS)[number];

/** A strongbox. (x, y, z) is the minimum corner of its 2 x 2 footprint; `front` the feet cell to open it from. */
export interface LootChest extends SpawnAnchor {
  rot: PropRotation;
  tier: RipeningTier;
  front: LocalCell;
}

/** A solid voxel worth hooking, and a feet cell on the climb that has it in plain view. */
export interface GrappleAnchor extends SpawnAnchor {
  from: LocalCell;
}

/** One micro-prop in local space. Same meaning as `PlacedProp`; `tag` is the chest id on strongboxes. */
export interface TreePropPlacement {
  propId: string;
  x: number;
  y: number;
  z: number;
  rot: PropRotation;
  variant?: string;
  tag?: string;
}

/** An inclusive box of cells. */
export interface TreeBox {
  name: string;
  min: LocalCell;
  max: LocalCell;
}

export interface TreeDungeon extends PrefabBlueprint {
  zones: readonly TreeZone[];
  /** Feet cell just inside the south arch. */
  entrySpawn: SpawnAnchor;
  /** Canopy spiders, by the zone they haunt. The crown belongs to the boss. */
  spiderSpawns: Readonly<Record<Exclude<TreeZoneId, 'canopy_crown'>, readonly SpawnAnchor[]>>;
  lootChests: readonly LootChest[];
  /** Phase 1: the Silk Wurm's feet cell. */
  caterpillarSpawn: SpawnAnchor;
  /** Phase 2: where the Spirit Cocoon stands, and the air its Bomber Wasps hatch into. */
  cocoonAnchor: SpawnAnchor;
  waspSpawns: readonly AirAnchor[];
  /** Phase 3: the middle of the Monarch Butterfly's flight. */
  butterflyAirCenter: AirAnchor;
  grappleAnchors: readonly GrappleAnchor[];
  propPlacements: readonly TreePropPlacement[];
  /** Feet cells along the climb, root to crown. Each can be walked to from the one before. */
  climb: readonly SpawnAnchor[];
  /** Rooms that hold no block at all: the chambers' open hearts and the boss floor up to the sky. */
  halls: readonly TreeBox[];
}

/**
 * Footprint id of the plot. The prefab table is closed and has no size this large, so the id is
 * widened here; `swapBlueprint` only ever compares ids.
 */
export const TREE_FOOTPRINT = `XL_${TREE_DIMS.x}x${TREE_DIMS.z}` as unknown as FootprintId;
