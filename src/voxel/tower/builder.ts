/** TowerBuilder: BlueprintBuilder plus a floor level and encounter anchors, and `defineTowerModule`. Pure logic. */
import type { PlacedProp, PropRotation } from '../props/placement';
import { BlueprintBuilder } from '../prefabs/builder';
import { CarveAir, type SocketSide } from '../prefabs/schema';
import {
  TOWER_SOCKET_HEIGHT, TOWER_SOCKET_WIDTH, socketOpening,
  type TowerChestSpot, type TowerEnemySpawn, type TowerFixture, type TowerGrappleAnchor, type TowerModule, type TowerModuleId, type TowerModuleRole,
  type TowerSocket, type TowerSpot, type TowerWallRun,
} from './schema';

export class TowerBuilder extends BlueprintBuilder {
  readonly enemySpawns: TowerEnemySpawn[] = [];
  readonly chestSpots: TowerChestSpot[] = [];
  readonly grappleAnchors: TowerGrappleAnchor[] = [];
  readonly propPlacements: PlacedProp[] = [];
  readonly wallRuns: TowerWallRun[] = [];
  readonly landmarks: TowerFixture[] = [];
  bossSpawn: TowerEnemySpawn | null = null;
  arrival: TowerSpot | null = null;
  ascent: TowerSpot | null = null;
  /** Middle column of the footprint. */
  readonly cx: number;
  readonly cz: number;

  /** `f` is the floor layer, `top` the ceiling layer. */
  constructor(w: number, h: number, d: number, readonly f: number) {
    super(w, h, d);
    this.cx = (w - 1) / 2;
    this.cz = (d - 1) / 2;
  }

  get top(): number {
    return this.h - 1;
  }

  // ---------------------------------------------------------------- anchors

  enemy(name: string, role: TowerEnemySpawn['role'], x: number, y: number, z: number): void {
    this.enemySpawns.push({ name, role, x, y, z });
  }

  chest(name: string, tier: TowerChestSpot['tier'], x: number, y: number, z: number, rot: PropRotation = 0): void {
    this.chestSpots.push({ name, tier, x, y, z, rot });
  }

  grapple(name: string, x: number, y: number, z: number): void {
    this.grappleAnchors.push({ name, x, y, z });
  }

  /** (x, z) is the minimum corner of the rotated voxel footprint, as in PlacedProp. */
  prop(propId: string, x: number, y: number, z: number, rot: PropRotation = 0, variant?: string): void {
    this.propPlacements.push(variant === undefined ? { propId, x, y, z, rot } : { propId, x, y, z, rot, variant });
  }

  landmark(name: string, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    this.landmarks.push({ name, min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 } });
  }

  // ---------------------------------------------------------------- symmetry

  /** Same call for a column and its mirror images across both middles (duplicates on an axis are harmless). */
  mirror4(x: number, z: number, fn: (x: number, z: number) => void): void {
    const mx = this.w - 1 - x, mz = this.d - 1 - z;
    fn(x, z);
    if (mx !== x) fn(mx, z);
    if (mz !== z) fn(x, mz);
    if (mx !== x && mz !== z) fn(mx, mz);
  }
}

export interface TowerModuleSpec {
  id: TowerModuleId;
  name: string;
  role: TowerModuleRole;
  size: readonly [w: number, d: number];
  /** Floor layer to ceiling layer, both included. */
  height: number;
  /** Layers dug below the floor. */
  pit?: number;
  /** Side, or side and height of its sill above the main floor. */
  sockets: readonly (SocketSide | readonly [SocketSide, number])[];
  build(b: TowerBuilder): void;
}

export function defineTowerModule(spec: TowerModuleSpec): TowerModule {
  const [w, d] = spec.size, floorY = spec.pit ?? 0;
  if (w % 2 === 0 || d % 2 === 0) throw new Error(`${spec.id}: a module needs a middle voxel on every side`);
  const b = new TowerBuilder(w, floorY + spec.height, d, floorY);
  spec.build(b);
  const sockets: TowerSocket[] = spec.sockets.map((s) => {
    const [side, up] = typeof s === 'string' ? [s, 0] as const : s;
    return {
      id: up ? `${side}+${up}` : side, side, offset: side === 'N' || side === 'S' ? b.cx : b.cz, y: floorY + 1 + up, width: TOWER_SOCKET_WIDTH, height: TOWER_SOCKET_HEIGHT,
    };
  });
  // The opening is the contract: `arch` must have cut it, and nothing may have been built back into it.
  for (const s of sockets) for (const c of socketOpening(s, { x: w, z: d })) {
    if (b.get(c.x, c.y, c.z) !== CarveAir) throw new Error(`${spec.id}: socket ${s.id} is blocked at ${c.x},${c.y},${c.z}`);
  }
  return {
    id: spec.id, name: spec.name, role: spec.role,
    dims: { x: w, y: spec.height, z: d },
    floorY, sockets,
    enemySpawns: b.enemySpawns, bossSpawn: b.bossSpawn, chestSpots: b.chestSpots, grappleAnchors: b.grappleAnchors,
    propPlacements: b.propPlacements, wallRuns: b.wallRuns, fixtures: b.landmarks,
    arrival: b.arrival, ascent: b.ascent,
    grid: b.grid,
  };
}
