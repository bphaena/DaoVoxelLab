/**
 * Settlement layouts — the shared vocabulary: WHERE things are, as plain 2D data.
 *
 * Pure (no three.js / DOM / voxel imports). The headless sim uses a layout for travel times; the
 * generators build the voxels at exactly these coordinates, so the soak tests and the live game
 * walk the same distances. One layout per settlement lives in `src/sim/layouts/`.
 *
 * World coordinates: +X east, +Z south, absolute on the realm map.
 */

export type PlaceId =
  | 'hall'
  | 'board'
  | 'inn'
  | 'barracks'
  | 'scripture'
  | 'teahouse'
  | 'barn'
  | 'bakery'
  | 'forge'
  | 'guardpost'
  | 'farmstead'
  | 'lodge'
  | 'bunkhouse'
  | 'farm'
  | 'woods'
  | 'mine'
  | 'plaza'
  | 'gate';

export interface RectXZ {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export type DoorSide = 'N' | 'S' | 'E' | 'W';

/**
 * Which catalog blueprint stands on a rect, as plain strings (the sim never imports the catalog).
 * `rot` is quarter turns clockwise seen from above, the prefab library's convention: a blueprint
 * whose door is on its south side faces W at 1, N at 2 and E at 3.
 */
export interface PrefabRef {
  id: string;
  rot: 0 | 1 | 2 | 3;
}

export interface PlaceLayout {
  id: PlaceId;
  /** Display name (matches the prefab name where the place is a building). */
  name: string;
  /** Outdoor arrival point: the cell in front of the door, or the centre of an open place. */
  x: number;
  z: number;
  /** Building footprint (walls), when the place is a building. */
  rect?: RectXZ;
  /** Side the door is on. */
  door?: DoorSide;
  /** The blueprint that fills `rect` exactly (layouts stamped from the prefab catalog). */
  prefab?: PrefabRef;
}

/** A building that is not a sim place of its own: flavour shops, a second smithy, a caravan yard. */
export interface BuildingSite {
  name: string;
  prefab: PrefabRef;
  rect: RectXZ;
  door: DoorSide;
  /** Arrival point in front of the door. */
  x: number;
  z: number;
  /** The sim place this building belongs to (a second forge hall, the watchtower beside the jail). */
  place?: PlaceId;
}

export interface PlotLayout {
  id: number;
  rect: RectXZ;
  /** Centre, used for travel distance. */
  x: number;
  z: number;
}

export interface TreeLayout {
  id: number;
  species: 'pine' | 'bamboo';
  x: number;
  z: number;
  /** Shape seed. */
  seed: number;
}

export interface VeinLayout {
  id: number;
  /** Cell the miner stands on (in front of the face). */
  x: number;
  z: number;
  /** x of the cliff face column the ore sits in; ore occupies z..z+3. */
  faceX: number;
  faceZ: number;
}

export interface VillageLayout {
  places: PlaceLayout[];
  plots: PlotLayout[];
  trees: TreeLayout[];
  veins: VeinLayout[];
  /** Guard patrol loop (also the player's Patrol job beacons). */
  patrol: { name: string; x: number; z: number }[];
  /** Everything that belongs to the settlement: hydration range, `G` reset, jurisdiction. */
  bounds: RectXZ;
  /**
   * Outlying land under this settlement's law that is not the town itself (a school on the ridge).
   * Jurisdiction only: it is not hydration range and `G` does not restore it.
   */
  grounds?: RectXZ[];
  /** Where the settlement's road leaves it (the Trade Road is paved to exactly this point). */
  gateRoad: { x: number; z: number };
  /** Where a raid pack leaves the cliff. Only settlements with a monster cave have one. */
  caveMouth?: { x: number; z: number };
  /** Bins a raid may go for (the fuller one is chosen). Defaults to the barn and the bakery. */
  raidTargets?: PlaceId[];
  /** Where the chartered caravan loads and unloads. */
  caravanYard?: BuildingSite;
  /** Buildings that are not sim places (stamped and labelled by the voxel layer). */
  extras?: BuildingSite[];
}

/** Deterministic 0..1 hash (same family as the generators use). */
export function layoutHash(x: number, z: number, seed = 0): number {
  let h = (Math.imul(x, 374761393) + Math.imul(z, 668265263) + Math.imul(seed, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

export function inRect(r: RectXZ, x: number, z: number, pad = 0): boolean {
  return x >= r.x0 - pad && x <= r.x1 + pad && z >= r.z0 - pad && z <= r.z1 + pad;
}

export function rectsOverlap(a: RectXZ, b: RectXZ, pad = 0): boolean {
  return a.x0 - pad <= b.x1 && b.x0 - pad <= a.x1 && a.z0 - pad <= b.z1 && b.z0 - pad <= a.z1;
}

export function placeOf(layout: VillageLayout, id: PlaceId): PlaceLayout {
  for (const p of layout.places) if (p.id === id) return p;
  throw new Error(`unknown place ${id}`);
}

/**
 * The smallest rect holding every place, plot, tree and vein, padded. Used for layouts that
 * predate `bounds` (old saves, hand-built test layouts).
 */
export function layoutExtent(layout: Pick<VillageLayout, 'places' | 'plots' | 'trees' | 'veins'>, pad = 16): RectXZ {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  const add = (x: number, z: number) => {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  };
  for (const p of layout.places) {
    add(p.x, p.z);
    if (p.rect) {
      add(p.rect.x0, p.rect.z0);
      add(p.rect.x1, p.rect.z1);
    }
  }
  for (const p of layout.plots) {
    add(p.rect.x0, p.rect.z0);
    add(p.rect.x1, p.rect.z1);
  }
  for (const t of layout.trees) add(t.x, t.z);
  for (const v of layout.veins) add(v.faceX, v.z);
  if (x0 > x1) return { x0: 0, z0: 0, x1: 0, z1: 0 };
  return { x0: Math.floor(x0 - pad), z0: Math.floor(z0 - pad), x1: Math.ceil(x1 + pad), z1: Math.ceil(z1 + pad) };
}
