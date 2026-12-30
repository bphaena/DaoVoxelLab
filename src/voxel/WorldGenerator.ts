/**
 * WorldGenerator — the whole realm in one voxel world. Pure (no DOM).
 *
 *   realm terrain -> Emerald Hollow's site (the standalone region's own stages, same
 *   coordinates) -> the Trade Road, the caravan yard and the wilds -> ground tiles over the
 *   whole map -> resource nodes -> furnishing -> world.seal()
 *
 * Where things are comes from the pure `WorldSpec`: the settlements' layouts and the road's
 * polyline. The world must be the size the spec names.
 */
import { SOUTH_ROAD } from '../sim/layout';
import type { RectXZ } from '../sim/layoutTypes';
import { defaultWorldSpec } from '../sim/world/spec';
import type { WorldSpec } from '../sim/world/types';
import type { IPrefabRegistry, PrefabKind } from '../types';
import { BlockId as B } from './blocks';
import { furnish, type FurnishExtra } from './Furnish';
import type { PropField } from './props/field';
import { realmTerrain, riverX } from './RealmTerrain';
import {
  EMERALD_TILES,
  TILE,
  TileNamer,
  buildEmeraldSite,
  emeraldManifest,
  feetNear,
  finishEmerald,
  registerEmeraldTiles,
  type RegionManifest,
  type SettlementManifest,
  type SettlementSite,
} from './RegionGenerator';
import { ResourceNodes } from './ResourceNodes';
import { paveForecourt, stampSite, type StampedSite } from './SiteTools';
import { generateTerrain } from './Terrain';
import { GROUND_Y, hash } from './TownGenerator';
import { ROAD_HALF, buildTradeRoad, type RoadManifest } from './TradeRoad';
import type { VoxelWorld } from './VoxelWorld';
import { plantWilds } from './Wilds';

/** A wilderness site: a camp, a shrine, a den. */
export interface WildSite {
  id: number;
  kind: string;
  name: string;
  x: number;
  z: number;
}

/** The generated realm. Everything is in absolute world coordinates. */
export interface WorldManifest {
  /** One per `spec.settlements`, in the same order. */
  settlements: SettlementManifest[];
  /** The Trade Road as paved. */
  road: RoadManifest;
  /** Wilderness sites. */
  wilds: WildSite[];
  /** The ONE furniture field of the world. */
  props: PropField;
  /**
   * The settlement the running game embodies (Emerald Hollow), in the shape the village code
   * reads: its settlement manifest (the same object as `settlements[0]`) plus `props`.
   */
  home: RegionManifest;
}

/** Optional observation points inside `generateWorld` (golden-hash tests). They must not edit the world. */
export interface WorldHooks {
  /** Terrain and Emerald Hollow's site are done; no road, yard, wilds or nodes yet. */
  afterEmeraldSite?(world: VoxelWorld): void;
  /** Right before the resource-node stage. */
  beforeNodes?(world: VoxelWorld): void;
}

/** Where Jade Serpent Valley ends and the red country begins, and where the South Downs begin (plan §4.1). */
const GORGE_REGION_X = 512, DOWNS_Z = 256;

const inRect = (r: RectXZ, x: number, z: number, pad = 0): boolean => x >= r.x0 - pad && x <= r.x1 + pad && z >= r.z0 - pad && z <= r.z1 + pad;

/** A stamped building as the manifest lists it. */
export function siteOf(world: VoxelWorld, s: StampedSite): SettlementSite {
  const site: SettlementSite = {
    name: s.site.name,
    blueprint: s.stamp.blueprint.id,
    rect: { ...s.site.rect },
    arrive: feetNear(world, s.site.x, s.site.z),
    door: s.door,
    spots: s.spots,
  };
  if (s.site.place) site.place = s.site.place;
  return site;
}

/** Ground tiles for everything outside Emerald Hollow's own 8 x 8. */
function registerRealmTiles(world: VoxelWorld, prefabs: IPrefabRegistry, spec: WorldSpec, namer: TileNamer): void {
  const tile = (i: number, j: number): { name: string; kind: PrefabKind } => {
    const cx = i * TILE + TILE / 2, cz = j * TILE + TILE / 2;
    for (let s = 1; s < spec.settlements.length; s++) {
      if (inRect(spec.settlements[s].layout.bounds, cx, cz)) return { name: `${spec.settlements[s].name} Ground`, kind: 'ground' };
    }
    if (cz >= DOWNS_Z) return { name: 'South Downs', kind: 'wild' };
    if (cx >= GORGE_REGION_X) return { name: 'Redstone Mesa', kind: 'wild' };
    return { name: 'Jade Serpent Valley', kind: 'wild' };
  };
  for (let j = 0; j * TILE < world.sizeZ; j++)
    for (let i = 0; i * TILE < world.sizeX; i++) {
      if (i < EMERALD_TILES && j < EMERALD_TILES) continue;
      const t = tile(i, j);
      prefabs.register(namer.next(t.name, false), { x: i * TILE, y: 1, z: j * TILE }, { x: i * TILE + TILE - 1, y: world.sizeY - 1, z: j * TILE + TILE - 1 }, t.kind);
    }
}

export function generateWorld(world: VoxelWorld, prefabs: IPrefabRegistry, spec: WorldSpec = defaultWorldSpec(), hooks?: WorldHooks): WorldManifest {
  if (world.sizeX !== spec.size.x || world.sizeY !== spec.size.y || world.sizeZ !== spec.size.z) {
    throw new Error(`generateWorld: the world is ${world.sizeX} x ${world.sizeY} x ${world.sizeZ}, the spec wants ${spec.size.x} x ${spec.size.y} x ${spec.size.z}`);
  }
  const emeraldSpec = spec.settlements[0];
  const layout = emeraldSpec.layout;

  // ---------------------------------------------------------------- terrain, then Emerald Hollow exactly as it stands alone
  generateTerrain(world, realmTerrain(world.sizeX, world.sizeZ));
  const emeraldSite = buildEmeraldSite(world, prefabs);
  hooks?.afterEmeraldSite?.(world);

  // ---------------------------------------------------------------- the Trade Road and the caravan yard
  const yard = layout.caravanYard ? stampSite(world, prefabs, layout.caravanYard, GROUND_Y) : null;
  const yardApron = yard ? paveForecourt(world, prefabs, yard, (x, z) => (hash(x, z, 5) < 0.22 ? B.CobbleMossy : B.Cobble)) : null;
  const road = buildTradeRoad(world, prefabs, spec.roads[0], { paved: [SOUTH_ROAD] });

  // ---------------------------------------------------------------- the wilds (before the tiles, which then own them)
  const roadCells = road.footprint;
  const sx = world.sizeX;
  plantWilds(world, {
    keepClear: (x, z) =>
      // Emerald Hollow's own region is dressed by its site stage and stays as it is.
      (x >= layout.bounds.x0 && z >= layout.bounds.z0 && x <= layout.bounds.x1 - 6 && z <= layout.bounds.z1 - 6) ||
      roadCells.has(x + z * sx) ||
      Math.abs(x - riverX(z)) < 5,
    woods: road.waypoints.filter((w) => w.name === 'Milestone Wood').map((w) => ({ x: w.cell.x, z: w.cell.z, radius: 34 })),
  });

  // ---------------------------------------------------------------- ground tiles (last, so they only claim what is left)
  const namer = new TileNamer();
  registerEmeraldTiles(world, prefabs, namer);
  registerRealmTiles(world, prefabs, spec, namer);

  // ---------------------------------------------------------------- resource nodes (after the tiles: crops and trees stay unowned)
  hooks?.beforeNodes?.(world);
  const nodes = new ResourceNodes(world, layout);
  nodes.build(prefabs);

  // ---------------------------------------------------------------- manifests and furniture
  const base = emeraldManifest(world, layout, emeraldSite, nodes);
  base.id = emeraldSpec.id;
  base.name = emeraldSpec.name;
  const yardSite = yard ? siteOf(world, yard) : null;
  if (yardSite && yardApron) yardSite.forecourt = yardApron;
  const extras: FurnishExtra[] = [];
  if (yard && yardSite) extras.push(yardFurniture(yard, yardSite));
  const props = furnish(world, prefabs, base, extras);
  world.seal();
  const home = finishEmerald(world, base, props, { sites: yardSite ? [yardSite] : [], caravanYard: yardSite });
  return { settlements: [home], road, wilds: [], props, home };
}

/** A caravan yard's loose gear: crates and barrels by the cart bay. */
export function yardFurniture(yard: StampedSite, site: SettlementSite): FurnishExtra {
  const bay = yard.spots['cart bay'];
  const reserved = [site.arrive, site.door, ...Object.values(site.spots)];
  if (!bay) return { reserved, requests: [] };
  const at = [];
  for (let r = 1; r <= 3; r++)
    for (let dz = -r; dz <= r; dz++)
      for (let dx = -r; dx <= r; dx++) if (Math.max(Math.abs(dx), Math.abs(dz)) === r) at.push({ x: bay.x + dx, y: bay.y, z: bay.z + dz });
  return { reserved, requests: [{ prop: 'crate_and_barrel_stack', at, place: null, prefab: site.name }] };
}

export { ROAD_HALF };
