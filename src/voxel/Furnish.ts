/**
 * Furnish — puts the micro-prop furniture into the generated region. Pure and deterministic.
 *
 * Every piece is hand-placed (a town is small enough to dress by hand) and then checked against
 * the world it lands in: solid floor under it, free air where it stands, no manifest spot or
 * other prop in the way. A piece that fails the check is left out and reported by
 * `furnishRejects` rather than built wrong; the tests keep that list empty.
 *
 * Coordinates below are the model's own box (its min corner), not the voxel footprint, so
 * "flush against the north wall" is simply `z = wall + 1`.
 *
 * Heights: the street is feet y 9; inside a building the plank floor is one step up, so indoor
 * props stand at y 10. The dojo yard and the Needs Board are outdoors (y 9).
 */
import { BAKERY_RECT, BARN_RECT, BARRACKS_RECT, BUNKHOUSE_RECT, FARMSTEAD_RECT, FORGE_RECT, HALL_RECT, INN_RECT, LODGE_RECT } from '../sim/layouts/emeraldHollow';
import type { IPrefabRegistry, Vec3i } from '../types';
import { BlockId as B, WALKABLE } from './blocks';
import { getProp } from './props/catalog';
import { PropField, barrierCells, type PropSeed } from './props/field';
import { hangingY, propBounds, propDims, rotatedFootprint, type Bounds, type PropRotation } from './props/placement';
import { MICRO } from './props/schema';
import type { RegionManifest } from './RegionGenerator';
import type { VoxelWorld } from './VoxelWorld';

/** What furnish reads from the manifest (the full RegionManifest fits). */
export type FurnishInput = Pick<RegionManifest, 'places' | 'landmarks' | 'patrol' | 'cave' | 'board' | 'chiefSpot' | 'turnIn'>;

/**
 * One piece of furniture for somewhere other than Emerald Hollow's hand-dressed rooms: a prop
 * and the places it may go, best first. Each candidate is the min corner of the prop's voxel
 * footprint (feet y). The first one that passes the placement checks is used.
 */
export interface FurnishRequest {
  prop: string;
  at: readonly Vec3i[];
  /** Quarter turns clockwise from above: 0 faces south, 1 west, 2 north, 3 east. */
  rot?: PropRotation;
  variant?: string;
  tag?: string;
  /** Sim PlaceId, or null. */
  place: string | null;
  /** Name of the prefab that owns the prop (its builders restore it), or null. */
  prefab: string | null;
}

/** The furniture of another settlement or site, dressed after Emerald Hollow's rooms. */
export interface FurnishExtra {
  /** Feet cells somebody is sent to stand on there: furniture never takes one. */
  reserved: readonly Vec3i[];
  requests: readonly FurnishRequest[];
}

/** Feet y on a building's plank floor. */
const IN = 10;
/** Feet y on the street / the dojo yard. */
const OUT = 9;
/** Underside of the first-storey ceiling of the big pavilions: five clear above the floor. */
const CEILING = 15;

// ---------------------------------------------------------------------------- jail + court sites

/**
 * The cell in the north-east corner of the Crane Watchtower's ground floor (sim place
 * 'barracks', `BARRACKS_RECT`, door south): three wide, four deep. The tower's own walls close it
 * to the north and east; `buildJailCell` adds the stone wall to the west and the lintel over the
 * barred front.
 */
const TOWER = BARRACKS_RECT;
export const JAIL = {
  /** Feet cells inside. */
  x0: TOWER.x1 - 3, z0: TOWER.z0 + 1, x1: TOWER.x1 - 1, z1: TOWER.z0 + 4,
  y: IN,
  /** The partition wall (x) and the barred front (z). */
  wallX: TOWER.x1 - 4,
  barsZ: TOWER.z0 + 5,
  /** Top of the three-high bars: the lintel fills the rows from here up to `topY`. */
  barsTopY: IN + 2,
  /** Top row of the walls, just under the ceiling. */
  topY: CEILING - 1,
  cell: { x: TOWER.x1 - 2, y: IN, z: TOWER.z0 + 2 } as Vec3i,
  front: { x: TOWER.x1 - 2, y: IN, z: TOWER.z0 + 6 } as Vec3i,
} as const;

/** The magistrate's court at the north end of the Jade Cloud Pavilion: throne, bench, desk, dock, on the door's axis. */
const HALL_X = (HALL_RECT.x0 + HALL_RECT.x1) >> 1;
export const COURT = {
  bench: { x: HALL_X, y: IN, z: HALL_RECT.z0 + 4 } as Vec3i,
  dock: { x: HALL_X, y: IN, z: HALL_RECT.z0 + 7 } as Vec3i,
} as const;

/** True for the feet cells inside the jail (kept out of the barracks' idle spots). */
export const inJail = (x: number, z: number): boolean => x >= JAIL.x0 && x <= JAIL.x1 && z >= JAIL.z0 && z <= JAIL.z1;

/**
 * Real voxels of the cell, in WORLD coordinates. Call while the watchtower is being built (before
 * it is registered) so the walls belong to its blueprint and the builders can mend them.
 */
export function buildJailCell(set: (x: number, y: number, z: number, id: B) => void, get: (x: number, y: number, z: number) => B): void {
  const stone = (x: number, y: number, z: number): B => ((x * 7 + y * 13 + z * 5) % 4 === 0 ? B.Cobble : B.Stone);
  // West wall, with the corner post of the barred front.
  for (let z = JAIL.z0; z <= JAIL.barsZ; z++) for (let y = JAIL.y; y <= JAIL.topY; y++) set(JAIL.wallX, y, z, stone(JAIL.wallX, y, z));
  // Lintel over the bars, up to the ceiling.
  for (let x = JAIL.x0; x <= JAIL.x1; x++) for (let y = JAIL.barsTopY + 1; y <= JAIL.topY; y++) set(x, y, JAIL.barsZ, stone(x, y, JAIL.barsZ));
  // No paper and plaster in a cell: the tower's own north and east walls are stone here (the
  // corner post stays). Only where the tower already has a wall: nothing is added outside it.
  for (let y = JAIL.y; y <= JAIL.topY; y++) {
    for (let x = JAIL.x0; x <= JAIL.x1; x++) if (get(x, y, JAIL.z0 - 1) !== B.Air) set(x, y, JAIL.z0 - 1, stone(x, y, JAIL.z0 - 1));
    for (let z = JAIL.z0; z <= JAIL.z1; z++) if (get(JAIL.x1 + 1, y, z) !== B.Air) set(JAIL.x1 + 1, y, z, stone(JAIL.x1 + 1, y, z));
  }
}

// ---------------------------------------------------------------------------- the furniture list

interface Item {
  prop: string;
  /** Min corner of the model's box. */
  x: number;
  z: number;
  /** Quarter turns clockwise from above: 0 faces south, 1 west, 2 north, 3 east. */
  rot?: PropRotation;
  variant?: string;
  tag?: string;
  /** Ceiling-mounted: the y of the ceiling's underside. */
  hang?: number;
}

interface Room {
  /** Sim PlaceId, or null for somewhere the sim has no place for. */
  place: string | null;
  /** Name of the prefab that owns these props (its builders restore them), or null. */
  prefab: string | null;
  /** Floor surface the props stand on. */
  y: number;
  items: Item[];
}

const lantern = (x: number, z: number): Item => ({ prop: 'hanging_paper_lantern', x, z, hang: CEILING });
/** A stool in the middle of voxel (x, z). */
const stool = (x: number, z: number): Item => ({ prop: 'wooden_stool', x: x + 0.125, z: z + 0.125 });
/** A rice-wine jar standing in the middle of voxel (x, z). */
const jar = (x: number, z: number): Item => ({ prop: 'wine_jar', x: x + 0.125, z: z + 0.125 });

// Room corners the furniture is measured from (the wall's own column; the floor starts one in).
const HALL = HALL_RECT, INN = INN_RECT, BAKERY = BAKERY_RECT, FORGE = FORGE_RECT;
const FARMSTEAD = FARMSTEAD_RECT, LODGE = LODGE_RECT, BUNKHOUSE = BUNKHOUSE_RECT;

const ROOMS: Room[] = [
  {
    // Jade Cloud Pavilion: the magistrate's court against the north wall, the hall floor open
    // between it and the south door. Stairs along the north wall, west of the throne.
    place: 'hall', prefab: 'Jade Cloud Pavilion', y: IN,
    items: [
      { prop: 'imperial_throne', x: HALL_X - 1.125, z: HALL.z0 + 1, tag: 'imperial_throne' },
      { prop: 'magistrate_desk', x: HALL_X - 1.375, z: HALL.z0 + 5.25, tag: 'magistrate_desk' },
      { prop: 'treasury_chest', x: HALL_X + 5, z: HALL.z0 + 1, tag: 'treasury_chest' },
      { prop: 'scroll_bookshelf', x: HALL_X + 7.25, z: HALL.z0 + 1 },
      { prop: 'scroll_bookshelf', x: HALL.x1 - 0.75, z: HALL.z0 + 6, rot: 1 },
      { prop: 'bonsai_stand', x: HALL.x0 + 1, z: HALL.z0 + 13, rot: 3 },
      lantern(HALL_X - 5.625, HALL.z0 + 9.375),
      lantern(HALL_X + 4.375, HALL.z0 + 9.375),
    ],
  },
  {
    // Drunken Crane Inn: door east, stairs along the north wall of the west wing. The banquet
    // table stands in the middle of the common room, a tea table to either side of the door's aisle.
    place: 'inn', prefab: 'Drunken Crane Inn', y: IN,
    items: [
      { prop: 'tavern_banquet_table', x: INN.x0 + 10.25, z: INN.z0 + 6.75 },
      { prop: 'tea_table_set', x: INN.x0 + 18, z: INN.z0 + 2 },
      { prop: 'tea_table_set', x: INN.x0 + 18, z: INN.z0 + 13 },
      { prop: 'tea_table_set', x: INN.x0 + 7, z: INN.z0 + 12 },
      { prop: 'wine_jar_rack', x: INN.x0 + 1, z: INN.z0 + 6.375, rot: 3 },
      { prop: 'crate_and_barrel_stack', x: INN.x0 + 1, z: INN.z0 + 14 },
      lantern(INN.x0 + 18.875, INN.z0 + 2.375),
      lantern(INN.x0 + 18.875, INN.z0 + 13.375),
      lantern(INN.x0 + 11.375, INN.z0 + 7.375),
      lantern(INN.x0 + 4.375, INN.z0 + 7.375),
    ],
  },
  {
    place: 'bakery', prefab: 'Golden Wheat Bakery', y: IN,
    items: [
      { prop: 'bakery_bread_rack', x: BAKERY.x0 + 3, z: BAKERY.z0 + 1 },
      { prop: 'steaming_hearth_pot', x: BAKERY.x0 + 6.25, z: BAKERY.z0 + 1 },
    ],
  },
  {
    // The anvil stands where the smith's station looks; the rack hangs on the back wall.
    place: 'forge', prefab: 'Iron Crane Forge', y: IN,
    items: [
      { prop: 'blacksmith_anvil', x: FORGE.x0 + 6.25, z: FORGE.z0 + 3.5 },
      { prop: 'weapon_rack', x: FORGE.x0 + 5.25, z: FORGE.z0 + 1 },
    ],
  },
  {
    place: 'farmstead', prefab: 'Farmstead', y: IN,
    items: [
      { prop: 'carved_bed', x: FARMSTEAD.x0 + 3, z: FARMSTEAD.z0 + 1 },
      { prop: 'wooden_wardrobe', x: FARMSTEAD.x0 + 5, z: FARMSTEAD.z1 - 1.25, rot: 2 },
      { prop: 'tea_table_set', x: FARMSTEAD.x0 + 2, z: FARMSTEAD.z0 + 4, rot: 1 },
    ],
  },
  {
    place: 'lodge', prefab: "Woodcutters' Lodge", y: IN,
    items: [
      { prop: 'carved_bed', x: LODGE.x0 + 3, z: LODGE.z0 + 1 },
      { prop: 'wooden_wardrobe', x: LODGE.x1 - 1.25, z: LODGE.z0 + 3, rot: 1 },
      { prop: 'tea_table_set', x: LODGE.x0 + 6, z: LODGE.z0 + 2 },
    ],
  },
  {
    place: 'bunkhouse', prefab: "Miners' Bunkhouse", y: IN,
    items: [
      { prop: 'carved_bed', x: BUNKHOUSE.x0 + 3, z: BUNKHOUSE.z1 - 1.25, rot: 2 },
      { prop: 'carved_bed', x: BUNKHOUSE.x1 - 5, z: BUNKHOUSE.z1 - 1.25, rot: 2 },
    ],
  },
  {
    // Plum Blossom Teahouse: door east, stairs along the north wall.
    place: 'teahouse', prefab: 'Plum Blossom Teahouse', y: IN,
    items: [
      { prop: 'tea_table_set', x: 88, z: 131 },
      { prop: 'tea_table_set', x: 88, z: 136 },
      { prop: 'privacy_screen', x: 81, z: 132, rot: 3 },
      { prop: 'bonsai_stand', x: 92, z: 127 },
      { prop: 'meditation_mat', x: 83, z: 138.5 },
      { prop: 'meditation_mat', x: 87, z: 138.5 },
      lantern(88.875, 131.375),
      lantern(88.875, 136.375),
    ],
  },
  {
    // Moonlit Scripture Hall: door south, stairs along the north wall, the shelves east of them.
    place: 'scripture', prefab: 'Moonlit Scripture Hall', y: IN,
    items: [
      { prop: 'scroll_bookshelf', x: 157, z: 79 },
      { prop: 'scroll_bookshelf', x: 160, z: 79 },
      { prop: 'scroll_bookshelf', x: 163, z: 79 },
      { prop: 'scroll_bookshelf', x: 167.25, z: 83, rot: 1 },
      { prop: 'tea_table_set', x: 157, z: 85 },
      { prop: 'meditation_mat', x: 153, z: 85.125 },
      { prop: 'meditation_mat', x: 161.5, z: 85.125 },
      { prop: 'bonsai_stand', x: 165, z: 92.75, rot: 2 },
    ],
  },
  {
    // Crane Watchtower: the guards' rack, and the jail's barred front (padlocked door in the middle).
    place: 'barracks', prefab: 'Crane Watchtower', y: IN,
    items: [
      { prop: 'weapon_rack', x: TOWER.x0 + 1, z: TOWER.z0 + 9.25, rot: 3 },
      // The watch's mess table and stores, clear of the aisle from the door to the stairs.
      { prop: 'tea_table_set', x: TOWER.x1 - 6, z: TOWER.z0 + 10 },
      { prop: 'crate_and_barrel_stack', x: TOWER.x0 + 1, z: TOWER.z1 - 3 },
      { prop: 'iron_jail_bars_panel', x: JAIL.x0, z: JAIL.barsZ + 0.375, variant: 'plain', tag: 'jail_bars' },
      { prop: 'iron_jail_bars_panel', x: JAIL.x0 + 1, z: JAIL.barsZ + 0.375, tag: 'jail_bars' },
      { prop: 'iron_jail_bars_panel', x: JAIL.x0 + 2, z: JAIL.barsZ + 0.375, variant: 'plain', tag: 'jail_bars' },
    ],
  },
  {
    // Dojo yard, along the north and east walls: clear of the orb, the masters and the sparring floor.
    place: null, prefab: 'Dojo Training Floor', y: OUT,
    items: [
      { prop: 'training_dummy', x: 160.125, z: 109, tag: 'training_dummy' },
      { prop: 'training_dummy', x: 164.125, z: 109, tag: 'training_dummy' },
      { prop: 'scroll_bookshelf', x: 172, z: 108 },
      { prop: 'weapon_rack', x: 182.25, z: 115, rot: 1 },
    ],
  },
  {
    // Beside the Needs Board, in line with it, so the reading spot in front stays open.
    place: 'board', prefab: 'Needs Board', y: OUT,
    items: [{ prop: 'notice_board_prop', x: 138, z: 106.875, tag: 'notice_board' }],
  },
  {
    // Guardian's Hall, east of the dais and outside the arena ring. No prefab: only the hammer mends it.
    place: null, prefab: null, y: 25,
    items: [{ prop: 'spirit_crystal_cluster', x: 229, z: 19, tag: 'spirit_crystal' }],
  },
  // Loose props (props/loose.ts). They come last, so the fixed furniture above keeps its ids.
  {
    // Stools at the inn's tea tables, a small table with its stool by the west wall, a barrel by the stores.
    place: 'inn', prefab: 'Drunken Crane Inn', y: IN,
    items: [
      stool(INN.x0 + 17, INN.z0 + 2), stool(INN.x0 + 21, INN.z0 + 3),
      stool(INN.x0 + 17, INN.z0 + 14), stool(INN.x0 + 21, INN.z0 + 13),
      stool(INN.x0 + 6, INN.z0 + 12), stool(INN.x0 + 10, INN.z0 + 13),
      { prop: 'small_table', x: INN.x0 + 4, z: INN.z0 + 4 }, stool(INN.x0 + 5, INN.z0 + 4),
      { prop: 'storage_barrel', x: INN.x0 + 4, z: INN.z0 + 15 },
    ],
  },
  {
    place: 'teahouse', prefab: 'Plum Blossom Teahouse', y: IN,
    items: [stool(87, 131), stool(91, 132), stool(87, 137), stool(91, 136)],
  },
  {
    // Stock against the forge's west wall, clear of the anvil and the smelter.
    place: 'forge', prefab: 'Iron Crane Forge', y: IN,
    items: [{ prop: 'wooden_crate', x: FORGE.x0 + 1, z: FORGE.z0 + 5 }, { prop: 'storage_barrel', x: FORGE.x0 + 1, z: FORGE.z0 + 6 }],
  },
  {
    // Against the barn's east wall.
    place: 'barn', prefab: 'Harvest Barn', y: IN,
    items: [{ prop: 'wooden_crate', x: BARN_RECT.x1 - 1, z: BARN_RECT.z0 + 3 }, { prop: 'storage_barrel', x: BARN_RECT.x1 - 1, z: BARN_RECT.z0 + 4 }],
  },
  // More to kick (M2). After everything above, so every prop before them keeps its id.
  {
    // Floor jars at either end of the inn's wine rack, and two stools drawn up in front of it.
    place: 'inn', prefab: 'Drunken Crane Inn', y: IN,
    items: [
      jar(INN.x0 + 1, INN.z0 + 5), jar(INN.x0 + 1, INN.z0 + 10), jar(INN.x0 + 2, INN.z0 + 10),
      stool(INN.x0 + 4, INN.z0 + 7), stool(INN.x0 + 4, INN.z0 + 9),
    ],
  },
  {
    // Two crates of notices and paste beside the notice board, in line with it.
    place: 'board', prefab: 'Needs Board', y: OUT,
    items: [{ prop: 'wooden_crate', x: 142, z: 107 }, { prop: 'wooden_crate', x: 143, z: 107 }],
  },
];

// ---------------------------------------------------------------------------- placement checks

const EPS = 0.05;
const span = (lo: number, hi: number): [number, number] => [Math.floor(lo + EPS), Math.ceil(hi - EPS) - 1];
const touching = (a: Bounds, b: Bounds): boolean =>
  a.max.x > b.min.x + EPS && a.min.x < b.max.x - EPS && a.max.y > b.min.y + EPS && a.min.y < b.max.y - EPS && a.max.z > b.min.z + EPS && a.min.z < b.max.z - EPS;

/** Every feet cell somebody is sent to stand on: furniture must never take one. */
function reservedCells(world: VoxelWorld, m: FurnishInput): Set<number> {
  const out = new Set<number>();
  const add = (c: { x: number; y: number; z: number } | undefined | null): void => {
    if (!c) return;
    const x = Math.floor(c.x), y = Math.floor(c.y), z = Math.floor(c.z);
    out.add(world.index(x, y, z));
    out.add(world.index(x, y + 1, z));
  };
  for (const p of Object.values(m.places)) {
    add(p.arrive);
    p.inside.forEach(add);
    p.work.forEach(add);
    if (p.stations) for (const s of Object.values(p.stations)) add(s.stand);
  }
  m.patrol.forEach((p) => add(p.cell));
  add(m.board.stand);
  add(m.chiefSpot);
  add(m.turnIn);
  add(m.landmarks.spawn);
  add(m.landmarks.orbSpot);
  add(m.landmarks.fireMasterSpot);
  add(m.landmarks.skyMasterSpot);
  // The school's senior disciple waits 8 west of the dojo's centre.
  add({ x: m.landmarks.dojoCenter.x - 8, y: m.landmarks.dojoCenter.y, z: m.landmarks.dojoCenter.z });
  if (m.cave) {
    for (const c of m.cave.chambers) c.spawns.forEach(add);
    add(m.cave.hallEntry);
  }
  add(JAIL.cell);
  add(JAIL.front);
  add(COURT.bench);
  add(COURT.dock);
  return out;
}

function seedOf(room: Room, item: Item, prefabId: number): PropSeed {
  const def = getProp(item.prop), rot = item.rot ?? 0;
  const dims = propDims(def, item.variant), foot = rotatedFootprint(def, rot), flip = rot % 2 === 1;
  const sx = (flip ? dims.z : dims.x) * MICRO, sz = (flip ? dims.x : dims.z) * MICRO;
  const seed: PropSeed = {
    propId: item.prop,
    // PlacedProp wants the corner of the voxel footprint the model is centred in.
    x: item.x - (foot.w - sx) / 2,
    y: item.hang !== undefined ? hangingY(def, item.hang) : room.y,
    z: item.z - (foot.d - sz) / 2,
    rot,
    tag: item.tag ?? '',
    place: room.place,
    prefabId,
  };
  if (item.variant !== undefined) seed.variant = item.variant;
  return seed;
}

/** Why a prop cannot stand here, or null when it can. */
/**
 * Why a prop cannot stand where its seed puts it (no floor, a wall in the way, somebody's
 * standing spot, another prop), or null when it can. `reserved` holds voxel indices.
 */
export function propProblem(world: VoxelWorld, seed: PropSeed, hanging: boolean, reserved: ReadonlySet<number>, placed: readonly Bounds[]): string | null {
  const def = getProp(seed.propId), box = propBounds(def, seed);
  const [x0, x1] = span(box.min.x, box.max.x), [y0, y1] = span(box.min.y, box.max.y), [z0, z1] = span(box.min.z, box.max.z);
  for (let z = z0; z <= z1; z++)
    for (let x = x0; x <= x1; x++) {
      if (!hanging && WALKABLE[world.getBlock(x, y0 - 1, z)] !== 1) return `no floor under ${x},${y0},${z}`;
      for (let y = y0; y <= y1; y++) if (world.getBlock(x, y, z) !== B.Air) return `${x},${y},${z} is not empty`;
    }
  if (hanging) {
    const cx = Math.floor((box.min.x + box.max.x) / 2), cz = Math.floor((box.min.z + box.max.z) / 2);
    if (WALKABLE[world.getBlock(cx, y1 + 1, cz)] !== 1) return `no ceiling over ${cx},${y1},${cz}`;
  }
  for (const c of barrierCells(def, seed)) if (reserved.has(world.index(c.x, c.y, c.z))) return `stands on the spot ${c.x},${c.y},${c.z}`;
  if (placed.some((b) => touching(b, box))) return 'overlaps another prop';
  return null;
}

const rejects = new WeakMap<PropField, string[]>();
/** Pieces `furnish` had to leave out, as "prop @ x,z: reason". Empty in a healthy world. */
export const furnishRejects = (field: PropField): readonly string[] => rejects.get(field) ?? [];

/**
 * Place the village's furniture and return the live field (Barrier cells already laid).
 * Call after every prefab is registered: props look up the prefab that owns them by name.
 */
export function furnish(world: VoxelWorld, registry: IPrefabRegistry, manifest: FurnishInput, more: readonly FurnishExtra[] = []): PropField {
  const reserved = reservedCells(world, manifest);
  for (const extra of more)
    for (const c of extra.reserved) {
      reserved.add(world.index(c.x, c.y, c.z));
      reserved.add(world.index(c.x, c.y + 1, c.z));
    }
  const seeds: PropSeed[] = [], boxes: Bounds[] = [], skipped: string[] = [];
  for (const room of ROOMS) {
    const prefabId = room.prefab === null ? -1 : registry.prefabs.find((p) => p.name === room.prefab)?.id ?? -1;
    for (const item of room.items) {
      const seed = seedOf(room, item, prefabId);
      const why = propProblem(world, seed, item.hang !== undefined, reserved, boxes);
      if (why) {
        skipped.push(`${item.prop} @ ${item.x},${item.z}: ${why}`);
        continue;
      }
      seeds.push(seed);
      boxes.push(propBounds(getProp(seed.propId), seed));
    }
  }
  // Emerald Hollow's rooms come first, so its props keep their ids whatever else the world holds.
  const prefabIds = new Map<string, number>();
  for (const p of registry.prefabs) if (!prefabIds.has(p.name)) prefabIds.set(p.name, p.id);
  for (const extra of more)
    for (const req of extra.requests) {
      const prefabId = req.prefab === null ? -1 : prefabIds.get(req.prefab) ?? -1;
      let why = 'nowhere to put it';
      let done = false;
      for (const c of req.at) {
        const seed: PropSeed = { propId: req.prop, x: c.x, y: c.y, z: c.z, rot: req.rot ?? 0, tag: req.tag ?? '', place: req.place, prefabId };
        if (req.variant !== undefined) seed.variant = req.variant;
        const problemHere = propProblem(world, seed, false, reserved, boxes);
        if (problemHere) {
          why = problemHere;
          continue;
        }
        seeds.push(seed);
        boxes.push(propBounds(getProp(seed.propId), seed));
        done = true;
        break;
      }
      if (!done) skipped.push(`${req.prop} @ ${req.prefab ?? req.place ?? 'the wilds'}: ${why}`);
    }
  const field = new PropField(world, seeds);
  rejects.set(field, skipped);
  return field;
}

/** The jail as the manifest describes it: where a prisoner stands, where a visitor stands, which props are its bars. */
export function jailSite(field: PropField): { cell: Vec3i; front: Vec3i; barIds: number[]; barTag: string } {
  return { cell: { ...JAIL.cell }, front: { ...JAIL.front }, barIds: field.byTag('jail_bars').map((p) => p.id), barTag: 'jail_bars' };
}

/** The court: the magistrate's cell behind the desk, the accused's cell in front of it, and the desk prop (-1 if absent). */
export function courtSite(field: PropField): { bench: Vec3i; dock: Vec3i; deskId: number } {
  return { bench: { ...COURT.bench }, dock: { ...COURT.dock }, deskId: field.byTag('magistrate_desk')[0]?.id ?? -1 };
}
