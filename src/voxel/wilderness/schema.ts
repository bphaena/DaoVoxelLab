/**
 * Wilderness set-pieces: landmarks, lairs and ambush sites stamped between towns. Pure data (no
 * three.js, no DOM), safe in Vitest and workers.
 *
 * A set-piece IS a PrefabBlueprint (same grid, footprints, sockets, cost and registry contract)
 * plus what an encounter needs: who spawns where, what can be looted, where carts pull up.
 *
 * One difference in the grid: a piece may own cells BELOW ground (a crypt, a sunken den), so its
 * ground layer is `groundY`, not always 0. Stamp with `stampSetPiece` (place.ts), which lines
 * `groundY` up with the land and beds the piece into uneven terrain. To use the plain
 * `stampBlueprint`, pass origin.y = ground - piece.groundY.
 */
import { BLOCKS, EMISSIVE } from '../blocks';
import type { PlacedProp } from '../props/placement';
import { getProp } from '../props/catalog';
import { CarveAir, FOOTPRINTS, type BlueprintGrid, type FootprintId, type LocalCell, type PrefabBlueprint, type PrefabSpot, type SocketSide } from '../prefabs/schema';

export type WildernessFamily = 'outlaw' | 'roadside' | 'mystic';
export type WildernessBiome = 'roadside' | 'forest' | 'mountain' | 'highland';
export const WILDERNESS_BIOMES: readonly WildernessBiome[] = ['roadside', 'forest', 'mountain', 'highland'];

export type EnemyKind =
  | 'bandit' | 'bandit_archer' | 'bandit_chief'
  | 'cultist' | 'cultist_adept' | 'cult_hierophant'
  | 'wolf' | 'spirit_boar' | 'alpha_spirit_boar'
  | 'restless_spirit';

/** Standable feet cells in local grid space. `access: 'locked'` ones are shut in until a fixture is opened or blown up. */
export interface EnemySpawn extends PrefabSpot {
  kind: EnemyKind;
}
export interface LootSpot extends PrefabSpot {
  tier: 'common' | 'rare' | 'treasure';
}
/** Where the ox stands. The 3 x 3 x 3 cells around it are clear, and a 3-wide lane leads to a cart entry. */
export interface CartHitchSpot extends PrefabSpot {
  /** The way the animal looks (towards the rail). */
  facing: SocketSide;
}
/** The burning voxel itself (not a feet cell): anchor for smoke, crackle and warmth. */
export interface CampfireSpot extends LocalCell {
  name: string;
}

/**
 * An open way in, centred on `offset` along a footprint edge: `width` x `height` voxels of air
 * over solid ground. `carts` entries are at least 5 wide and lead to a gentle 1:2 ramp.
 */
export interface PieceEntry {
  side: SocketSide;
  offset: number;
  width: number;
  height: number;
  carts: boolean;
}

export interface WildernessSetPiece extends PrefabBlueprint {
  family: WildernessFamily;
  /** Grid layer that lies level with the surrounding ground; feet outside stand at groundY + 1. */
  groundY: number;
  biomes: readonly WildernessBiome[];
  entries: readonly PieceEntry[];
  enemySpawns: readonly EnemySpawn[];
  bossSpawn?: EnemySpawn;
  lootSpots: readonly LootSpot[];
  campfireSpots: readonly CampfireSpot[];
  cartHitchSpots: readonly CartHitchSpot[];
  /** Micro-props in local grid space at rotation 0; `pieceProps` turns them into world placements. */
  propPlacements: readonly PlacedProp[];
  /** Id of the piece this one grows into when nobody deals with it. Always the same footprint. */
  upgradeTo?: string;
}

// ============================================================================ glow budget

export interface GlowTally {
  /** Summed emissive strength of every light-source voxel (emissive >= 1). */
  blocks: number;
  /** Self-lit micro-props. */
  props: number;
  /** Most fire voxels touching each other: above a handful, bloom melts them into one white blob. */
  biggestFire: number;
}

/** Emissive strength a footprint may carry: about one lantern per 14 floor voxels. */
export const glowBudget = (footprint: FootprintId): number => Math.round(FOOTPRINTS[footprint].w * FOOTPRINTS[footprint].d * 0.1);
export const PROP_LIGHT_BUDGET = 6;
export const FIRE_CLUSTER_BUDGET = 4;
const FIRE_STRENGTH = 2;

export function measureGlow(grid: BlueprintGrid, props: readonly PlacedProp[]): GlowTally {
  let blocks = 0, biggestFire = 0;
  const seen = new Set<number>();
  grid.forEach((x, y, z, c) => {
    if (c >= CarveAir || EMISSIVE[c] < 1) return;
    blocks += BLOCKS[c].emissive;
    if (EMISSIVE[c] < FIRE_STRENGTH || seen.has(grid.index(x, y, z))) return;
    let size = 0;
    const stack = [[x, y, z]];
    while (stack.length) {
      const [a, h, b] = stack.pop()!;
      const id = grid.get(a, h, b);
      if (id >= CarveAir || EMISSIVE[id] < FIRE_STRENGTH || seen.has(grid.index(a, h, b))) continue;
      seen.add(grid.index(a, h, b));
      size++;
      stack.push([a + 1, h, b], [a - 1, h, b], [a, h + 1, b], [a, h - 1, b], [a, h, b + 1], [a, h, b - 1]);
    }
    biggestFire = Math.max(biggestFire, size);
  });
  return { blocks, props: props.filter((p) => getProp(p.propId).emissive).length, biggestFire };
}
