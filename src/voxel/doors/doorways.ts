/**
 * Which doorways get a door. Pure: reads the sealed voxels and the settlement manifests, writes
 * nothing, so a world generated with doors is voxel-for-voxel the world generated without them.
 *
 * A doorway is found by looking, not by trusting each generator's own idea of its door: from the
 * cell a villager arrives at, walk towards the building until the feet cell stands in a framed gap
 * in a wall (jambs both sides, a lintel above, wall running on past a jamb). Only the two sizes the
 * door art exists for are accepted (3 wide x 4 tall, 4 wide x 5 tall): an open forge front, a gate,
 * a post-and-beam porch or an arcade gets no door.
 */
import type { PlaceId } from '../../sim/layoutTypes';
import type { Vec3i } from '../../types';
import { BlockId } from '../blocks';
import type { IPrefabRegistry } from '../../types';
import type { SettlementManifest } from '../RegionGenerator';
import type { VoxelWorld } from '../VoxelWorld';

export const DOOR_STYLES = ['village_timber_door', 'lacquer_pavilion_door', 'fortress_iron_gate'] as const;
export type DoorStyle = (typeof DOOR_STYLES)[number];
export type DoorSize = '3x4' | '4x5';

/** Lowest corner of the doorway's voxels; `rot` quarter turns clockwise from above, front facing +Z at 0. */
export interface DoorAt {
  x: number;
  y: number;
  z: number;
  rot: 0 | 1 | 2 | 3;
}

export interface Doorway extends DoorAt {
  width: 3 | 4;
  height: 4 | 5;
}

/** One door of the world, as generation lists it. */
export interface DoorSeed {
  at: DoorAt;
  style: DoorStyle;
  size: DoorSize;
  /** The building it belongs to: the prefab's registry id (-1 if none) and its name. */
  prefabId: number;
  owner: string;
  place: PlaceId | null;
  /** The settlement's manifest id. */
  settlement: number;
}

/** The furniture-field prop that keeps a door's books (shattered, repaired, saved). */
export const DOOR_PROP: Readonly<Record<DoorSize, string>> = { '3x4': 'swing_door', '4x5': 'swing_door_tall' };

const open = (w: VoxelWorld, x: number, y: number, z: number): boolean => w.inBounds(x, y, z) && w.getBlock(x, y, z) === BlockId.Air;
const wall = (w: VoxelWorld, x: number, y: number, z: number): boolean => {
  if (!w.inBounds(x, y, z)) return false;
  const id = w.getBlock(x, y, z);
  return id !== BlockId.Air && id !== BlockId.Barrier && w.isSolid(x, y, z);
};

/** How far to walk from the arrival cell looking for the wall. */
const REACH = 9;
const DIRS: readonly (readonly [number, number])[] = [[0, -1], [1, 0], [0, 1], [-1, 0]];
/** Quarter turns for a door whose FRONT faces (ox, oz). */
const rotOf = (ox: number, oz: number): 0 | 1 | 2 | 3 => (oz > 0 ? 0 : ox < 0 ? 1 : oz < 0 ? 2 : 3);

/** The framed gap the feet cell (x, y, z) stands in, walking in (dx, dz); null if it is not one. */
export function frameAt(w: VoxelWorld, x: number, y: number, z: number, dx: number, dz: number): Doorway | null {
  if (!open(w, x, y, z) || !wall(w, x, y - 1, z)) return null;
  // Along the wall: px, pz.
  const px = dz !== 0 ? 1 : 0, pz = dx !== 0 ? 1 : 0;
  let a = 0, b = 0;
  while (a > -5 && open(w, x + px * (a - 1), y, z + pz * (a - 1))) a--;
  while (b < 5 && open(w, x + px * (b + 1), y, z + pz * (b + 1))) b++;
  const width = b - a + 1;
  if (width !== 3 && width !== 4) return null;
  const height = width === 3 ? 4 : 5;
  for (let t = a; t <= b; t++) {
    for (let h = 0; h < height; h++) if (!open(w, x + px * t, y + h, z + pz * t)) return null;
    if (!wall(w, x + px * t, y + height, z + pz * t)) return null; // the lintel
    if (!wall(w, x + px * t, y - 1, z + pz * t)) return null; // the sill
  }
  // Jambs the full height, and the wall carrying on past at least one of them.
  for (let h = 0; h < height; h++) if (!wall(w, x + px * (a - 1), y + h, z + pz * (a - 1)) || !wall(w, x + px * (b + 1), y + h, z + pz * (b + 1))) return null;
  const past = (t: number): boolean => wall(w, x + px * t, y + 1, z + pz * t) && wall(w, x + px * t, y + 2, z + pz * t);
  if (!past(a - 2) && !past(b + 2)) return null;
  return { x: x + px * a, y, z: z + pz * a, rot: rotOf(-dx, -dz), width: width as 3 | 4, height: height as 4 | 5 };
}

/**
 * The doorway between `arrive` (an outdoor feet cell) and `toward` (a cell inside, or the
 * threshold). Tries the straight line first, then the other three ways.
 */
export function findDoorway(w: VoxelWorld, arrive: Vec3i, toward: Vec3i | null): Doorway | null {
  const tx = toward ? toward.x - arrive.x : 0, tz = toward ? toward.z - arrive.z : 0;
  const order = DIRS.map((d, i) => ({ d, score: d[0] * tx + d[1] * tz, i })).sort((p, q) => q.score - p.score || p.i - q.i);
  for (const { d, score } of order) {
    if (toward && score <= 0) break;
    for (let k = 0; k <= REACH; k++)
      for (const dy of [0, 1, -1]) {
        const f = frameAt(w, arrive.x + d[0] * k, arrive.y + dy, arrive.z + d[1] * k, d[0], d[1]);
        if (f) return f;
      }
  }
  return null;
}

const FORTRESS: ReadonlySet<string> = new Set(['forge', 'barracks', 'guardpost', 'mine', 'gate']);
const TIMBER: ReadonlySet<string> = new Set(['barn', 'farmstead', 'lodge', 'bunkhouse', 'farm', 'woods']);

/**
 * Style by owner: farm and workers' buildings timber, fortified ones iron, everything else (inns,
 * shops, halls, courts, and every 4 x 5 doorway) lacquer. A building that is not one of the sim's
 * places goes by its name.
 */
export function doorStyle(place: string | null, owner: string, size: DoorSize): DoorStyle {
  if (size === '4x5') return 'lacquer_pavilion_door';
  if (place) return FORTRESS.has(place) ? 'fortress_iron_gate' : TIMBER.has(place) ? 'village_timber_door' : 'lacquer_pavilion_door';
  const name = owner.toLowerCase();
  if (/forge|jail|barrack|armou?ry|keep|fort|siege|watchtower|garrison|vault|bank/.test(name)) return 'fortress_iron_gate';
  if (/cottage|barn|farm|mill|hut|shed|stable|stall|granary|cabin|yard|row/.test(name)) return 'village_timber_door';
  return 'lacquer_pavilion_door';
}

/**
 * Every door of the given settlements: one per place and per extra site whose arrival cell faces a
 * doorway, each doorway once. Order is stable (settlement, then places in manifest order, then sites).
 */
export function placeDoors(w: VoxelWorld, registry: IPrefabRegistry, settlements: readonly SettlementManifest[]): DoorSeed[] {
  const out: DoorSeed[] = [], seen = new Set<string>();
  const ids = new Map<string, number>();
  for (const p of registry.prefabs) if (!ids.has(p.name)) ids.set(p.name, p.id);
  const add = (s: SettlementManifest, owner: string, place: PlaceId | null, arrive: Vec3i, toward: Vec3i | null): void => {
    const f = findDoorway(w, arrive, toward);
    if (!f) return;
    const key = `${f.x},${f.y},${f.z},${f.rot}`;
    if (seen.has(key)) return;
    seen.add(key);
    const size: DoorSize = f.width === 3 ? '3x4' : '4x5';
    out.push({ at: { x: f.x, y: f.y, z: f.z, rot: f.rot }, style: doorStyle(place, owner, size), size, prefabId: ids.get(owner) ?? -1, owner, place, settlement: s.id });
  };
  for (const s of settlements) {
    for (const p of Object.values(s.places)) {
      if (!p.prefab) continue;
      add(s, p.prefab, p.id, p.arrive, p.door ?? p.inside[0] ?? null);
    }
    for (const site of s.sites ?? []) add(s, site.name, site.place ?? null, site.arrive, site.door);
  }
  return out;
}
