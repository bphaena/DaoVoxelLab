/**
 * Shared world + helpers for the pathfinder / NPC body tests.
 *
 * `buildTestWorld()` is the ONLY place that knows which map the tests run on and where its
 * landmarks are. Tests must use `points` and the world's dimensions, never raw coordinates,
 * so this helper can be swapped to another map without touching them.
 */
import { boxFree } from '../../src/player/Collision';
import { NPC_HEIGHT, NPC_RADIUS, type BodyEvent, type NpcBody } from '../../src/npc/NpcBody';
import { isStandable, nearestStandable, type Cell, type PathService } from '../../src/npc/Pathfinder';
import { PrefabRegistry } from '../../src/voxel/PrefabRegistry';
import { generateRegion } from '../../src/voxel/RegionGenerator';
import { VoxelWorld } from '../../src/voxel/VoxelWorld';

export interface TestWorld {
  world: VoxelWorld;
  prefabs: PrefabRegistry;
  /** Named ground-level standable cells. */
  points: Record<PointName, Cell>;
  /** The part of the map the points span (+ margin): where fuzz rockets should land. */
  area: { x0: number; z0: number; x1: number; z1: number };
}

export type PointName =
  | 'plaza'
  | 'pavilionFront'
  | 'pavilionDoorway'
  | 'innFront'
  | 'teahouseFront'
  | 'southGate'
  | 'shrinePath'
  | 'westStreet'
  | 'eastStreet'
  | 'barn'
  | 'farm'
  | 'lodge'
  | 'mine';

/** [x, z] of each landmark on the 256 x 256 region (the town sits at +64, +64; the rest are work sites). */
const SPOTS: Record<PointName, readonly [number, number]> = {
  plaza: [128, 144],
  pavilionFront: [128, 107],
  pavilionDoorway: [128, 104],
  innFront: [103, 106],
  teahouseFront: [103, 134],
  southGate: [128, 176],
  shrinePath: [94, 174],
  westStreet: [104, 124],
  eastStreet: [151, 124],
  barn: [115, 177],
  farm: [128, 199],
  lodge: [50, 117],
  mine: [205, 176],
};

/** Lowest standable cell in the column (the street / floor, not the roof above it). */
export function groundCell(world: VoxelWorld, x: number, z: number): Cell | null {
  for (let y = 1; y < world.sizeY - 2; y++) if (isStandable(world, x, y, z)) return { x, y, z };
  return null;
}

function groundNear(world: VoxelWorld, x: number, z: number): Cell {
  const direct = groundCell(world, x, z);
  if (direct) return direct;
  for (let r = 1; r <= 4; r++)
    for (let dz = -r; dz <= r; dz++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const c = groundCell(world, x + dx, z + dz);
        if (c) return c;
      }
  const any = nearestStandable(world, x, world.surfaceY(x, z), z, 8);
  if (!any) throw new Error(`no standable cell near ${x},${z}`);
  return any;
}

export function buildTestWorld(): TestWorld {
  const world = new VoxelWorld(256, 64, 256);
  const prefabs = new PrefabRegistry(world);
  generateRegion(world, prefabs);
  const points = {} as Record<PointName, Cell>;
  const area = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
  for (const name of Object.keys(SPOTS) as PointName[]) {
    const c = (points[name] = groundNear(world, SPOTS[name][0], SPOTS[name][1]));
    area.x0 = Math.min(area.x0, c.x - 8);
    area.z0 = Math.min(area.z0, c.z - 8);
    area.x1 = Math.max(area.x1, c.x + 8);
    area.z1 = Math.max(area.z1, c.z + 8);
  }
  return { world, prefabs, points, area };
}

/** Small deterministic PRNG (no Math.random in tests). Returns floats in [0, 1). */
export function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** The body's box is not inside any solid voxel and is inside the map. */
export function bodyClear(world: VoxelWorld, body: NpcBody): boolean {
  const p = body.position;
  if (!Number.isFinite(p.x + p.y + p.z)) return false;
  if (p.x < NPC_RADIUS - 1e-3 || p.z < NPC_RADIUS - 1e-3) return false;
  if (p.x > world.sizeX - NPC_RADIUS + 1e-3 || p.z > world.sizeZ - NPC_RADIUS + 1e-3) return false;
  if (p.y < 1 - 1e-3 || p.y > world.sizeY + 2) return false;
  return boxFree(world, p.x, p.y, p.z, NPC_RADIUS, NPC_HEIGHT);
}

export const DT = 1 / 30;

/**
 * Step the service + one body until `until` returns true or `seconds` of simulated time
 * pass. Returns the simulated seconds used and every event the body emitted.
 */
export function simulate(
  paths: PathService,
  body: NpcBody,
  seconds: number,
  until?: (events: BodyEvent[], t: number) => boolean,
  each?: (t: number) => void,
): { t: number; events: BodyEvent[]; done: boolean } {
  const events: BodyEvent[] = [];
  const steps = Math.ceil(seconds / DT);
  for (let i = 0; i < steps; i++) {
    paths.update();
    body.update(DT);
    const t = (i + 1) * DT;
    const fresh = body.drainEvents();
    for (const e of fresh) events.push(e);
    each?.(t);
    if (until && until(fresh, t)) return { t, events, done: true };
  }
  return { t: steps * DT, events, done: false };
}

export const hasEvent = (events: BodyEvent[], type: BodyEvent['type']): boolean => events.some((e) => e.type === type);
