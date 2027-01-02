/**
 * WorldGenerator — the whole realm in one voxel world. Pure (no DOM).
 *
 *   realm terrain -> Emerald Hollow's site (the standalone region's own stages, same
 *   coordinates) -> every other settlement's site, stamped from its layout -> the caravan yard,
 *   the Trade Road, the Mountain Dojo on its seat, the wilderness sites and the wilds -> ground
 *   tiles over the whole map ->
 *   each settlement's resource nodes -> furnishing -> world.seal()
 *
 * Where things are comes from pure data: the `WorldSpec`'s settlement layouts and road
 * polyline, and a list of wilderness sites. The world must be the size the spec names.
 */
import { SOUTH_ROAD } from '../sim/layout';
import type { RectXZ } from '../sim/layoutTypes';
import { defaultWorldSpec } from '../sim/world/spec';
import type { WorldSpec } from '../sim/world/types';
import type { IPrefabRegistry, PrefabKind, Vec3i } from '../types';
import { BlockId as B } from './blocks';
import { furnish, type FurnishExtra } from './Furnish';
import type { PropField } from './props/field';
import { DOOR_PROP, placeDoors, type DoorSeed } from './doors/doorways';
import { MOUNTAIN_DOJO, buildMountainDojo, type MountainDojoBuild, type MountainDojoSpec } from './MountainDojo';
import { realmTerrain, riverX } from './RealmTerrain';
import { buildRedstoneSite, planRedstoneFurniture, redstoneManifest, type RedstoneBuild } from './RedstoneGorge';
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
import { CRANE_PINE_WOOD, plantWilds } from './Wilds';
import { DEFAULT_CAMPS, buildWildSites, type WildCamp, type WildSite } from './WildSites';

export { DEFAULT_CAMPS, MOUNTAIN_DOJO, type MountainDojoBuild, type MountainDojoSpec, type WildCamp, type WildSite };

/** The generated realm. Everything is in absolute world coordinates. */
export interface WorldManifest {
  /** One per `spec.settlements`, in the same order. */
  settlements: SettlementManifest[];
  /** The Trade Road as paved. */
  road: RoadManifest;
  /** Wilderness sites: camps, a shrine, a den, each with its anchor cells. */
  wilds: WildSite[];
  /**
   * The Cloud-Crane Mountain Dojo as built (null in a realm generated without one). Its
   * `landmark` is the same object as `home.landmarks.mountainDojo`.
   */
  mountainDojo: (Omit<MountainDojoBuild, 'footprint'> & { wood: typeof CRANE_PINE_WOOD }) | null;
  /** The ONE furniture field of the world. */
  props: PropField;
  /**
   * Every hinged door, each with the `swing_door` prop (`prop`, an id in `props`) that keeps its
   * books. Doors write no voxel and no Barrier cell.
   */
  doors: (DoorSeed & { prop: number })[];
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

/** The wilderness sites a spec names (`spec.camps`, entries with `x`/`z` or a `site`), or null when it names none. */
function campsOf(spec: WorldSpec): WildCamp[] | null {
  const list = (spec as { camps?: unknown }).camps;
  if (!Array.isArray(list) || list.length === 0) return null;
  return list.map((raw, i) => {
    const c = raw as Partial<WildCamp> & { site?: { x: number; z: number } };
    return { id: c.id ?? i, kind: String(c.kind ?? 'bandits'), name: String(c.name ?? `Camp ${i + 1}`), x: c.x ?? c.site?.x ?? 0, z: c.z ?? c.site?.z ?? 0 };
  });
}

/**
 * Generate the realm. `camps` are the wilderness sites to build; left out, the spec's own
 * `camps` are used when it has any, else the default four. `dojo` is where the Mountain Dojo
 * goes; null builds the realm without it (and without its trail and its wood).
 */
export function generateWorld(
  world: VoxelWorld,
  prefabs: IPrefabRegistry,
  spec: WorldSpec = defaultWorldSpec(),
  hooks?: WorldHooks,
  camps?: readonly WildCamp[],
  dojo: MountainDojoSpec | null = MOUNTAIN_DOJO,
): WorldManifest {
  if (world.sizeX !== spec.size.x || world.sizeY !== spec.size.y || world.sizeZ !== spec.size.z) {
    throw new Error(`generateWorld: the world is ${world.sizeX} x ${world.sizeY} x ${world.sizeZ}, the spec wants ${spec.size.x} x ${spec.size.y} x ${spec.size.z}`);
  }
  const emeraldSpec = spec.settlements[0];
  const layout = emeraldSpec.layout;

  // ---------------------------------------------------------------- terrain, then Emerald Hollow exactly as it stands alone
  generateTerrain(world, realmTerrain(world.sizeX, world.sizeZ));
  const emeraldSite = buildEmeraldSite(world, prefabs);
  hooks?.afterEmeraldSite?.(world);

  // ---------------------------------------------------------------- the other settlements, stamped from their layouts
  const towns: { spec: (typeof spec.settlements)[number]; build: RedstoneBuild }[] = [];
  for (let i = 1; i < spec.settlements.length; i++) {
    const s = spec.settlements[i];
    // Only a layout whose buildings name catalog prefabs can be stamped.
    if (!s.layout.places.some((p) => p.prefab)) throw new Error(`generateWorld: ${s.name}'s layout names no prefabs to stamp`);
    towns.push({ spec: s, build: buildRedstoneSite(world, prefabs, s.layout) });
  }
  const townRects = towns.flatMap((t) => t.build.rects);

  // ---------------------------------------------------------------- the Trade Road and the caravan yard
  const yard = layout.caravanYard ? stampSite(world, prefabs, layout.caravanYard, GROUND_Y) : null;
  const yardApron = yard ? paveForecourt(world, prefabs, yard, (x, z) => (hash(x, z, 5) < 0.22 ? B.CobbleMossy : B.Cobble)) : null;
  // The road stops at a gatehouse's wall and picks up again as the town's own street.
  const road = buildTradeRoad(world, prefabs, spec.roads[0], { paved: [SOUTH_ROAD], skip: (x, z) => townRects.some((r) => inRect(r, x, z)) });

  // ---------------------------------------------------------------- the Mountain Dojo: its seat in the ridge, the compound, the trail
  const school = dojo ? buildMountainDojo(world, prefabs, road, dojo) : null;

  // ---------------------------------------------------------------- camps, a shrine and a den off the road
  const wild = buildWildSites(world, prefabs, camps ?? campsOf(spec) ?? DEFAULT_CAMPS, road, [...spec.settlements.map((s) => s.layout.bounds), ...(school?.avoid ?? [])]);

  // ---------------------------------------------------------------- the wilds (before the tiles, which then own them)
  const roadCells = road.footprint;
  const sx = world.sizeX;
  plantWilds(world, {
    keepClear: (x, z) =>
      // Emerald Hollow's own region is dressed by its site stage and stays as it is.
      (x >= layout.bounds.x0 && z >= layout.bounds.z0 && x <= layout.bounds.x1 - 6 && z <= layout.bounds.z1 - 6) ||
      roadCells.has(x + z * sx) ||
      wild.footprint.has(x + z * sx) ||
      school?.footprint.has(x + z * sx) === true ||
      towns.some((t) => inRect(t.spec.layout.bounds, x, z) && townRects.some((r) => inRect(r, x, z, 3))) ||
      Math.abs(x - riverX(z)) < 5,
    woods: [...road.waypoints.filter((w) => w.name === 'Milestone Wood').map((w) => ({ x: w.cell.x, z: w.cell.z, radius: 34 })), ...(school ? [CRANE_PINE_WOOD] : [])],
  });

  // ---------------------------------------------------------------- ground tiles (last, so they only claim what is left)
  const namer = new TileNamer();
  registerEmeraldTiles(world, prefabs, namer);
  registerRealmTiles(world, prefabs, spec, namer);

  // ---------------------------------------------------------------- resource nodes (after the tiles: crops and trees stay unowned)
  hooks?.beforeNodes?.(world);
  const nodes = new ResourceNodes(world, layout);
  nodes.build(prefabs);
  const townNodes = towns.map((t) => {
    const n = new ResourceNodes(world, t.spec.layout);
    n.build(prefabs);
    return n;
  });

  // ---------------------------------------------------------------- manifests and furniture
  const base = emeraldManifest(world, layout, emeraldSite, nodes);
  base.id = emeraldSpec.id;
  base.name = emeraldSpec.name;
  const yardSite = yard ? siteOf(world, yard) : null;
  if (yardSite && yardApron) yardSite.forecourt = yardApron;
  const extras: FurnishExtra[] = [];
  if (yard && yardSite) extras.push(yardFurniture(yard, yardSite));
  const plans = towns.map((t) => planRedstoneFurniture(world, t.build));
  for (const p of plans) extras.push(p.extra);
  extras.push(...wild.furniture);
  const props = furnish(world, prefabs, base, extras);
  // The stash stands where its chest ended up.
  for (const site of wild.sites) {
    const chest = props.byTag(site.stashTag)[0];
    if (chest) site.stash = { x: chest.x, y: chest.y, z: chest.z };
  }
  // The dojo's furniture goes in after everybody else's, so no older prop changes its id. Each
  // keeps its tag: the game finds the workbench, the stele and each dummy by tag, never by position.
  const prefabIds = new Map<string, number>();
  for (const p of prefabs.prefabs) if (!prefabIds.has(p.name)) prefabIds.set(p.name, p.id);
  if (school) {
    for (const { owner, ...p } of school.props) props.add({ ...p, place: null, prefabId: prefabIds.get(owner) ?? -1 });
    emeraldSite.landmarks.mountainDojo = school.landmark;
  }
  world.seal();
  const home = finishEmerald(world, base, props, { sites: [...(yardSite ? [yardSite] : []), ...emeraldSite.siegeYard], caravanYard: yardSite });
  const others = towns.map((t, i) => redstoneManifest(world, t.spec.id, t.spec.name, t.build, plans[i].planners, townNodes[i], props));
  // Doors last: they are found by reading the finished, sealed buildings and change no voxel.
  const settlements = [home, ...others];
  const doors = placeDoors(world, prefabs, settlements).map((seed) => ({
    ...seed,
    prop: props.add({ propId: DOOR_PROP[seed.size], x: seed.at.x, y: seed.at.y, z: seed.at.z, rot: seed.at.rot, tag: 'door', place: seed.place, prefabId: seed.prefabId }).id,
  }));
  // The dojo's doors are its blueprint's own: listed by the compound, not looked for.
  for (const d of school?.doors ?? []) {
    const prefabId = prefabIds.get(d.owner) ?? -1;
    doors.push({
      at: d.at, style: d.style, size: d.size, prefabId, owner: d.owner, place: null, settlement: home.id,
      prop: props.add({ propId: DOOR_PROP[d.size], x: d.at.x, y: d.at.y, z: d.at.z, rot: d.at.rot, tag: 'door', place: null, prefabId }).id,
    });
  }
  let mountainDojo: WorldManifest['mountainDojo'] = null;
  if (school) {
    const { footprint: _columns, ...built } = school;
    mountainDojo = { ...built, wood: CRANE_PINE_WOOD };
  }
  return { settlements, road, wilds: wild.sites, mountainDojo, props, doors, home };
}

/** A caravan yard's loose gear: crates and barrels by the cart bay. */
export function yardFurniture(yard: StampedSite, site: SettlementSite): FurnishExtra {
  const bay = yard.spots['cart bay'];
  const reserved = [site.arrive, site.door, ...Object.values(site.spots)];
  if (!bay) return { reserved, requests: [] };
  const at: Vec3i[] = [];
  for (let r = 1; r <= 3; r++)
    for (let dz = -r; dz <= r; dz++)
      for (let dx = -r; dx <= r; dx++) if (Math.max(Math.abs(dx), Math.abs(dz)) === r) at.push({ x: bay.x + dx, y: bay.y, z: bay.z + dz });
  // The stack stands; the crate and the barrel beside it are loose (props/loose.ts).
  return { reserved, requests: ['crate_and_barrel_stack', 'wooden_crate', 'storage_barrel'].map((prop) => ({ prop, at, place: null, prefab: site.name })) };
}

export { ROAD_HALF };
