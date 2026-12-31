/**
 * Tower modules: the rooms a Tower floor is snapped together from. Pure data (no three.js, no DOM),
 * safe in Vitest and workers.
 *
 * LOCAL module space matches the prefab library: +X east, +Z south, rotations are quarter turns
 * CLOCKWISE seen from above. `floorY` is the grid layer you stand on (0 except where a pit is dug
 * below it), so feet on the main floor are at floorY + 1.
 *
 * Every footprint extent is odd and every socket sits in the middle of its side, so any two
 * sockets meet voxel for voxel in any rotation.
 */
import { BLOCKS, EMISSIVE } from '../blocks';
import type { PlacedProp, PropRotation } from '../props/placement';
import { getProp } from '../props/catalog';
import { CarveAir, SIDES, rotateXZ, type BlueprintGrid, type LocalCell, type Rotation, type SocketSide } from '../prefabs/schema';

export type TowerModuleId =
  | 'tower_entry_sanctum' | 'tower_combat_arena_square' | 'tower_combat_arena_tiered' | 'tower_pillar_gauntlet'
  | 'tower_chasm_bridge' | 'tower_vertical_shaft' | 'tower_crossroads_rotunda' | 'tower_corner_cloister'
  | 'tower_treasure_vault' | 'tower_meditation_shrine' | 'tower_ascension_stair' | 'tower_boss_vault';

export type TowerModuleRole = 'entry' | 'combat' | 'traversal' | 'hub' | 'reward' | 'rest' | 'exit' | 'boss';

// ============================================================================ sockets

export const TOWER_SOCKET_WIDTH = 5;
export const TOWER_SOCKET_HEIGHT = 5;

/**
 * An arched opening in the wall layer of one side: 5 x 5 voxels of air, plus a 3-wide crown row
 * above them that gives the arch its shape. Facing sockets meet flush.
 */
export interface TowerSocket {
  id: string;
  side: SocketSide;
  /** Coordinate of the opening's CENTRE voxel along the side (local x for N/S, local z for E/W). */
  offset: number;
  /** Feet height in the module's grid. */
  y: number;
  width: typeof TOWER_SOCKET_WIDTH;
  height: typeof TOWER_SOCKET_HEIGHT;
}

// ============================================================================ anchors

/** A named, standable feet cell in local grid space. */
export interface TowerSpot extends LocalCell {
  name: string;
}
export interface TowerEnemySpawn extends TowerSpot {
  /** What the spot suits: open ground, a perch with a view, or a room-anchoring heavy. */
  role: 'melee' | 'ranged' | 'elite' | 'boss';
}
/** The cell a reward chest is centred on; `chestProp` turns it into a `treasury_chest`. */
export interface TowerChestSpot extends TowerSpot {
  tier: 'common' | 'rare' | 'treasure';
  rot: PropRotation;
}
/** A solid voxel meant to be grappled: exposed, and in plain sight from below. */
export interface TowerGrappleAnchor extends LocalCell {
  name: string;
}
/** A flush stretch of wall with open air in front of it. `min`..`max` are the wall's own voxels, `side` the wall they are in. */
export interface TowerWallRun {
  side: SocketSide;
  min: LocalCell;
  max: LocalCell;
}
/** A named inclusive box of voxels gameplay may watch (cover pillars, boss crystals). */
export interface TowerFixture {
  name: string;
  min: LocalCell;
  max: LocalCell;
}

export interface TowerModule {
  id: TowerModuleId;
  name: string;
  role: TowerModuleRole;
  /** Room extents. `y` counts from the floor layer to the ceiling layer, both included; a pit is extra. */
  dims: { x: number; y: number; z: number };
  /** Grid layer of the main floor, which is also how deep the module digs below it. */
  floorY: number;
  sockets: readonly TowerSocket[];
  enemySpawns: readonly TowerEnemySpawn[];
  bossSpawn: TowerEnemySpawn | null;
  chestSpots: readonly TowerChestSpot[];
  grappleAnchors: readonly TowerGrappleAnchor[];
  propPlacements: readonly PlacedProp[];
  wallRuns: readonly TowerWallRun[];
  fixtures: readonly TowerFixture[];
  /** Where a cultivator appears on the floor (entry only). */
  arrival: TowerSpot | null;
  /** Step here to leave for the next floor (ascension stair only). */
  ascent: TowerSpot | null;
  /** `floorY + dims.y` layers tall. Authored in the neutral palette the themes remap. */
  grid: BlueprintGrid;
}

// ============================================================================ socket geometry

/** Voxel of a wall at `t` along the side from `offset`, `depth` voxels in from the footprint's edge. */
export function wallColumn(side: SocketSide, offset: number, t: number, depth: number, w: number, d: number): { x: number; z: number } {
  switch (side) {
    case 'N': return { x: offset + t, z: depth };
    case 'S': return { x: offset + t, z: d - 1 - depth };
    case 'W': return { x: depth, z: offset + t };
    case 'E': return { x: w - 1 - depth, z: offset + t };
  }
}

/** The opening's 5 x 5 cells, and the 3 crown cells above them unless `crown` is false. Local space, `depth` as in `wallColumn`. */
export function socketOpening(s: TowerSocket, dims: { x: number; z: number }, depth = 0, crown = true): LocalCell[] {
  const cells: LocalCell[] = [];
  for (let h = 0; h < s.height + (crown ? 1 : 0); h++) {
    const half = h === s.height ? 1 : 2;
    for (let t = -half; t <= half; t++) cells.push({ ...wallColumn(s.side, s.offset, t, depth, dims.x, dims.z), y: s.y + h });
  }
  return cells;
}

/** Local cell -> cell of the rotated footprint. */
export function rotateCell(c: LocalCell, dims: { x: number; z: number }, r: Rotation): LocalCell {
  const p = rotateXZ(c.x, c.z, dims.x, dims.z, r);
  return { x: p.x, y: c.y, z: p.z };
}

/** The turn that brings `from` round to `to`. */
export const turnBetween = (from: SocketSide, to: SocketSide): Rotation => ((SIDES.indexOf(to) - SIDES.indexOf(from) + 4) % 4) as Rotation;

/** A prop as it stands once its module has been turned by `r` (still local to the rotated footprint). Half-voxel positions survive. */
export function rotateProp(p: PlacedProp, dims: { x: number; z: number }, r: Rotation): PlacedProp {
  const own = getProp(p.propId).footprintVoxels, turned = (p.rot ?? 0) % 2 === 1;
  const w = turned ? own.d : own.w, d = turned ? own.w : own.d;
  const at = [
    { x: p.x, z: p.z },
    { x: dims.z - p.z - d, z: p.x },
    { x: dims.x - p.x - w, z: dims.z - p.z - d },
    { x: p.z, z: dims.x - p.x - w },
  ][r];
  return { ...p, ...at, rot: (((p.rot ?? 0) + r) % 4) as PropRotation };
}

/** The reward chest that belongs on a chest spot, centred on its cell. */
export function chestProp(s: TowerChestSpot, variant?: 'open'): PlacedProp {
  const at = { propId: 'treasury_chest', x: s.x - 0.5, y: s.y, z: s.z - 0.5, rot: s.rot };
  return variant ? { ...at, variant } : at;
}

// ============================================================================ glow budget

export interface TowerGlow {
  /** Summed emissive strength of every light-source voxel (emissive >= 1). */
  blocks: number;
  /** Self-lit micro-props. */
  props: number;
}
/** Emissive strength a room may carry: about one lantern per 14 floor voxels, as in the wilderness and town packs. */
export const towerGlowBudget = (dims: { x: number; z: number }): number => Math.round(dims.x * dims.z * 0.1);
export const TOWER_PROP_LIGHT_BUDGET = 6;

export function measureTowerGlow(grid: BlueprintGrid, props: readonly PlacedProp[]): TowerGlow {
  let blocks = 0;
  for (const c of grid.cells) if (c < CarveAir && EMISSIVE[c] >= 1) blocks += BLOCKS[c].emissive;
  return { blocks, props: props.filter((p) => getProp(p.propId).emissive).length };
}
