/**
 * RegionGenerator — Emerald Hollow, and the standalone 256 x 64 x 256 region it fills. Pure (no DOM).
 *
 *   terrain -> cave -> legacy town (offset to the middle) + village buildings ->
 *   ground tiles -> resource nodes -> manifest
 *
 * Every coordinate of a place, plot, tree or vein comes from `src/sim/layout.ts`, so the
 * headless economy and the voxel world always agree on where things are.
 *
 * The stages are exported one by one: `generateRegion` runs them on a map of its own, and
 * `WorldGenerator.generateWorld` runs the very same stages for Emerald Hollow inside the realm.
 */
import { Vector3 } from 'three';
import {
  BAKERY_RECT,
  BARN_RECT,
  BARRACKS_RECT,
  BUNKHOUSE_RECT,
  CRAFT_ROW,
  FARMSTEAD_RECT,
  FORGE_RECT,
  GUARDPOST_RECT,
  INN_RECT,
  LODGE_RECT,
  QUARRY,
  QUARRY_FACE_X,
  SOUTH_ROAD,
  TOWN_OX,
  TOWN_OZ,
  WOODS,
  WOOD_LANE,
  defaultLayout,
  type PlaceId,
  type RectXZ,
  type VillageLayout,
} from '../sim/layout';
import type { IPrefabRegistry, PrefabKind, TownLandmarks, Vec3i } from '../types';
import { BlockId as B, SOLID, WALKABLE } from './blocks';
import { generateCave, type CaveManifest } from './CaveGenerator';
import { buildJailCell, courtSite, furnish, inJail, jailSite } from './Furnish';
import type { PaletteThemeId } from './prefabs/palette';
import type { PropField } from './props/field';
import { ResourceNodes } from './ResourceNodes';
import { buildSiegeYard, siegeYardRect, type SiegeYardSpec } from './SiegeYard';
import { MEADOWS, generateTerrain } from './Terrain';
import { Builder, FEET, GROUND_Y, buildTown, grow, hash, inRect, lanternPost, paifang, roofTier, type Rect, type Side } from './TownGenerator';
import type { VoxelWorld } from './VoxelWorld';

export interface RegionPlace {
  id: PlaceId;
  name: string;
  /** Name of the prefab whose integrity stands for this place (buildings only). */
  prefab?: string;
  /** Outdoor feet cell in front of the door / the middle of an open place. */
  arrive: Vec3i;
  /** Feet cells inside (or around, for open places): idle, eat, sleep. Nearest the door first. */
  inside: Vec3i[];
  /** Feet cells where the place's workers stand. */
  work: Vec3i[];
  /** What a worker faces (oven, anvil, crate stack). */
  look?: Vec3i;
  /** Per-action stations (keyed by the sim action): where to stand and what to face. */
  stations?: Record<string, { stand: Vec3i; look: Vec3i }>;
  /** Feet cell on the door's threshold (stamped buildings). */
  door?: Vec3i;
  /** Where to sit and where to sleep, when the building has such spots (feet cells). */
  seats?: Vec3i[];
  beds?: Vec3i[];
  /** The blueprint's named spots, as world feet cells (stamped buildings). */
  spots?: Record<string, Vec3i>;
}

/** The landmarks every settlement has (Emerald Hollow's `TownLandmarks` is a superset). */
export type SettlementLandmarks = Pick<TownLandmarks, 'spawn' | 'spawnYaw' | 'plazaCenter' | 'overviewEye' | 'mainPavilionCenter'>;

/** A building that is not one of the sim's places: a caravan yard, a market, a bathhouse, a Siege Yard wall ... */
export interface SettlementSite {
  /** Display name, and the name of its prefab. */
  name: string;
  /** Catalog blueprint it was stamped from ('' for one built in place: a Siege Yard wall). */
  blueprint: string;
  rect: RectXZ;
  /** Outdoor feet cell in front of the door. */
  arrive: Vec3i;
  /** Feet cell on the threshold. */
  door: Vec3i;
  /** The blueprint's named spots, as world feet cells. */
  spots: Record<string, Vec3i>;
  /** The sim place this building is a second house of, when it is one. */
  place?: PlaceId;
  /** The paved apron between its door and the lane, when it has one. */
  forecourt?: RectXZ;
}

/**
 * One settlement as generated: what the NPC runtime, the labels and the tests look up.
 * Everything is in absolute world coordinates.
 */
export interface SettlementManifest {
  /** `SettlementSpec.id` in the realm; 0 for the standalone region. */
  id: number;
  name: string;
  layout: VillageLayout;
  landmarks: SettlementLandmarks;
  places: Record<PlaceId, RegionPlace>;
  patrol: { name: string; cell: Vec3i }[];
  /** Null for a settlement without a dungeon (`features.cave` false). */
  cave: CaveManifest | null;
  nodes: ResourceNodes;
  /** Where the player reads the notice board (feet cell) and the board's centre. */
  board: { stand: Vec3i; center: Vec3i };
  /** Where the Chief holds court outside the hall. */
  chiefSpot: Vec3i;
  /** Granary turn-in point (the barn's door). */
  turnIn: Vec3i;
  /**
   * The jail. Feet cells: `cell` inside, `front` just outside the bars. `barIds` are the bar
   * props: all intact = sealed, any shattered = an opening. `barTag` is their PropField tag.
   */
  jail: { cell: Vec3i; front: Vec3i; barIds: number[]; barTag: string };
  /**
   * The court. Feet cells: the magistrate stands at `bench` behind the desk, the accused (and the
   * player using the desk) at `dock` in front of it. `deskId` is the desk prop.
   */
  court: { bench: Vec3i; dock: Vec3i; deskId: number };
  /** Buildings beyond the sim's places (in the standalone region: only the Siege Yard's walls). */
  sites: SettlementSite[];
  /** The town's caravan yard, when it has one (it is also in `sites`). */
  caravanYard: SettlementSite | null;
  /** Every lantern and fire voxel inside the settlement's bounds, for light and night dressing. */
  lanterns: Vec3i[];
  /**
   * The palette theme this town's catalog buildings were stamped in, and the one a building
   * commissioned here is stamped in. Absent = as the catalog draws them (Emerald Hollow).
   */
  palette?: PaletteThemeId;
}

/**
 * Emerald Hollow as the running game reads it: its settlement manifest (always with the cave
 * and the full landmark set) plus the world's furniture.
 */
export interface RegionManifest extends SettlementManifest {
  landmarks: TownLandmarks;
  cave: CaveManifest;
  /** The micro-prop furniture: what stands where, what is shattered, and its Barrier collision. */
  props: PropField;
}

// ============================================================================ helpers

/** Wall rows of a cottage: the top one is the beam, so its doorway is 4 tall and the eaves start 5 clear of the floor. */
const WALL_H = 5;

interface CottageOpts {
  rect: Rect;
  door: Side;
  doorHalf: number;
  /** Where the door's middle sits along its wall (x for N / S, z for E / W). Default: the middle of the wall. */
  doorAt?: number;
  wall: B;
  post: B;
  roof: B;
  /** Leave the door side open between posts (the forge). */
  openFront?: boolean;
  bay?: number;
}

/**
 * Small gabled building: stone platform, plank floor, five-high walls with paper windows, a
 * 3 x 4 doorway and a stepped thatch / slate gable roof along its long axis, open to the
 * rafters inside. Call inside `b.structure`.
 */
function cottage(b: Builder, o: CottageOpts): void {
  const r = o.rect;
  const bay = o.bay ?? 4;
  const plat = grow(r, 1);
  for (let z = plat.z0; z <= plat.z1; z++)
    for (let x = plat.x0; x <= plat.x1; x++) {
      if (b.get(x, FEET, z) !== B.Air) continue; // an older lantern post keeps its footing
      b.set(x, FEET, z, inRect(grow(r, -1), x, z) ? B.WoodPlank : hash(x, z, 3) < 0.25 ? B.Cobble : B.Stone);
    }

  const lenX = r.x1 - r.x0 + 1, lenZ = r.z1 - r.z0 + 1;
  const alongDoor = o.door === 'N' || o.door === 'S';
  const mid = o.doorAt ?? (alongDoor ? (r.x0 + r.x1) >> 1 : (r.z0 + r.z1) >> 1);
  const by = FEET + 1;

  const wallAt = (t: number, len: number, h: number): B => {
    const dEnd = Math.min(t, len - 1 - t);
    if (dEnd === 0 || dEnd % bay === 0) return o.post;
    if (h === WALL_H - 1) return B.WoodDark;
    if ((h === 1 || h === 2) && dEnd % bay === bay >> 1) return B.PaperScreen;
    return o.wall;
  };
  const side = (x: number, z: number): Side | null => (z === r.z0 ? 'N' : z === r.z1 ? 'S' : x === r.x0 ? 'W' : x === r.x1 ? 'E' : null);

  for (let h = 0; h < WALL_H; h++)
    for (let z = r.z0; z <= r.z1; z++)
      for (let x = r.x0; x <= r.x1; x++) {
        const s = side(x, z);
        if (!s) continue;
        const onX = z === r.z0 || z === r.z1;
        const corner = (x === r.x0 || x === r.x1) && onX;
        const t = onX ? x - r.x0 : z - r.z0, len = onX ? lenX : lenZ;
        let id = corner ? o.post : wallAt(t, len, h);
        const doorSide = !corner && s === o.door && (o.door === 'N' || o.door === 'S' ? onX : !onX);
        if (doorSide) {
          const off = (onX ? x : z) - mid;
          if (o.openFront) {
            // Open front: posts every bay, a beam on top, nothing else.
            id = h === WALL_H - 1 ? B.WoodDark : Math.min(t, len - 1 - t) % bay === 0 ? o.post : B.Air;
          } else if (Math.abs(off) <= o.doorHalf) id = h === WALL_H - 1 ? B.WoodDark : B.Air;
          else if (Math.abs(off) === o.doorHalf + 1) id = B.WoodDark;
        }
        b.set(x, by + h, z, id);
      }

  // Door lanterns + plaque.
  if (!o.openFront) {
    const out = o.door === 'N' || o.door === 'W' ? -1 : 1;
    const wallCoord = o.door === 'N' ? r.z0 : o.door === 'S' ? r.z1 : o.door === 'W' ? r.x0 : r.x1;
    for (const t of [-o.doorHalf - 1, o.doorHalf + 1]) {
      if (alongDoor) b.set(mid + t, by + 2, wallCoord + out, B.Lantern);
      else b.set(wallCoord + out, by + 2, mid + t, B.Lantern);
    }
    if (alongDoor) b.set(mid, by + WALL_H - 1, wallCoord, B.GoldTrim);
    else b.set(wallCoord, by + WALL_H - 1, mid, B.GoldTrim);
  }

  // Gable roof along the long axis, overhanging one block all round.
  const ridgeAlongX = lenX >= lenZ;
  const c0 = (ridgeAlongX ? r.z0 : r.x0) - 1, c1 = (ridgeAlongX ? r.z1 : r.x1) + 1;
  const a0 = (ridgeAlongX ? r.x0 : r.z0) - 1, a1 = (ridgeAlongX ? r.x1 : r.z1) + 1;
  const put = (a: number, c: number, y: number, id: B): void => (ridgeAlongX ? b.set(a, y, c, id) : b.set(c, y, a, id));
  const ry = by + WALL_H;
  for (let k = 0; ; k++) {
    const lo = c0 + k, hi = c1 - k;
    if (lo > hi) break;
    const y = ry + k;
    const ridge = hi - lo <= 1;
    for (let a = a0; a <= a1; a++) {
      const end = a === a0 || a === a1;
      for (const c of ridge ? [lo, hi] : [lo, lo + 1, hi - 1, hi]) put(a, c, y, ridge || end ? B.RoofRidge : o.roof);
      // Gable end walls close the triangle under the roof.
      if ((a === a0 + 1 || a === a1 - 1) && !ridge) for (let c = lo + 2; c <= hi - 2; c++) put(a, c, y, o.wall);
    }
    if (ridge) {
      put(a0, lo, y + 1, B.GoldTrim);
      put(a1, lo, y + 1, B.GoldTrim);
      break;
    }
  }
  // Ceiling lantern.
  b.set((r.x0 + r.x1) >> 1, by + WALL_H, (r.z0 + r.z1) >> 1, B.Lantern);
}

/** Brick chimney from `y0` up to `y1` (punches through whatever roof is in the way). */
function chimney(b: Builder, x: number, z: number, y0: number, y1: number): void {
  for (let y = y0; y <= y1; y++) b.set(x, y, z, B.Brick);
  b.set(x, y1 + 1, z, B.RoofRidge);
}

function scarecrow(b: Builder, x: number, z: number): void {
  b.structure(b.numbered('Scarecrow'), () => {
    b.set(x, FEET, z, B.WoodDark);
    b.set(x, FEET + 1, z, B.Thatch);
    b.set(x - 1, FEET + 1, z, B.WoodDark);
    b.set(x + 1, FEET + 1, z, B.WoodDark);
    b.set(x, FEET + 2, z, B.PlasterWarm);
    b.set(x, FEET + 3, z, B.Thatch);
  });
}

// ============================================================================ village

function buildVillage(b: Builder): void {
  // ---------------------------------------------------------------- Harvest Barn (granary)
  b.structure('Harvest Barn', () => {
    const r = BARN_RECT;
    cottage(b, { rect: r, door: 'S', doorHalf: 2, wall: B.WoodPlank, post: B.WoodDark, roof: B.Thatch });
    // Grain crates and sacks along the back wall, an aisle up the middle.
    for (let x = r.x0 + 1; x <= r.x1 - 1; x++) {
      if (Math.abs(x - ((r.x0 + r.x1) >> 1)) <= 1) continue;
      const h = 1 + Math.floor(hash(x, r.z0, 211) * 2.4);
      for (let y = 0; y < h; y++) b.set(x, FEET + 1 + y, r.z0 + 1, hash(x, y, 212) < 0.3 ? B.Thatch : B.Crate);
      if (hash(x, r.z0, 213) < 0.5) b.set(x, FEET + 1, r.z0 + 2, B.Crate);
    }
    b.set(r.x0 + 1, FEET + 1, r.z1 - 1, B.Thatch);
    b.set(r.x1 - 1, FEET + 1, r.z1 - 1, B.Crate);
    b.set(r.x1 - 1, FEET + 2, r.z1 - 1, B.Thatch);
  });

  // ---------------------------------------------------------------- Golden Wheat Bakery
  b.structure('Golden Wheat Bakery', () => {
    const r = BAKERY_RECT;
    cottage(b, { rect: r, door: 'S', doorHalf: 1, doorAt: 144, wall: B.Plaster, post: B.Vermilion, roof: B.Thatch });
    // Brick oven in the north-east corner, mouth glowing to the south.
    const ox = r.x1 - 3;
    for (let y = FEET + 1; y <= FEET + 3; y++)
      for (let z = r.z0 + 1; z <= r.z0 + 2; z++) for (let x = ox; x <= ox + 2; x++) b.set(x, y, z, B.Brick);
    b.set(ox + 1, FEET + 2, r.z0 + 2, B.OvenGlow);
    chimney(b, ox + 1, r.z0 + 1, FEET + 4, FEET + 15);
    // Counter with bread baskets across the west half of the shop, flour sacks by the west wall.
    for (let x = r.x0 + 2; x <= r.x0 + 5; x++) b.set(x, FEET + 1, r.z0 + 4, B.WoodPlank);
    b.set(r.x0 + 3, FEET + 2, r.z0 + 4, B.Thatch);
    b.set(r.x0 + 1, FEET + 1, r.z0 + 1, B.Crate);
    b.set(r.x0 + 2, FEET + 1, r.z0 + 1, B.Crate);
    b.set(r.x0 + 1, FEET + 2, r.z0 + 1, B.Crate);
  });

  // ---------------------------------------------------------------- Iron Crane Forge
  b.structure('Iron Crane Forge', () => {
    const r = FORGE_RECT;
    cottage(b, { rect: r, door: 'S', doorHalf: 1, wall: B.Cobble, post: B.WoodDark, roof: B.RoofSlate, openFront: true });
    // Furnace against the east wall, mouth glowing west toward the anvil.
    const fx = r.x1 - 3;
    for (let y = FEET + 1; y <= FEET + 3; y++)
      for (let z = r.z0 + 1; z <= r.z0 + 3; z++) for (let x = fx; x <= fx + 2; x++) b.set(x, y, z, B.Brick);
    b.set(fx, FEET + 2, r.z0 + 2, B.OvenGlow);
    b.set(fx, FEET + 1, r.z0 + 2, B.OvenGlow);
    chimney(b, fx + 1, r.z0 + 2, FEET + 4, FEET + 15);
    // Quench trough, ore crates and stacked ingots. (The anvil is a micro-prop: see Furnish.)
    b.set(r.x0 + 2, FEET + 1, r.z0 + 1, B.Crate);
    b.set(r.x0 + 1, FEET + 1, r.z0 + 1, B.Crate);
    b.set(r.x0 + 1, FEET + 2, r.z0 + 1, B.IronOre);
    b.set(r.x0 + 1, FEET + 1, r.z0 + 3, B.IronBlock);
    b.set(r.x0 + 1, FEET + 1, r.z0 + 4, B.IronBlock);
    b.set(r.x0 + 1, FEET + 2, r.z0 + 4, B.IronBlock);
  });

  // ---------------------------------------------------------------- South Gate Guard Post
  b.structure('South Gate Guard Post', () => {
    const r = GUARDPOST_RECT;
    for (let z = r.z0; z <= r.z1; z++) for (let x = r.x0; x <= r.x1; x++) b.set(x, FEET, z, hash(x, z, 3) < 0.25 ? B.Cobble : B.Stone);
    for (const [x, z] of [[r.x0, r.z0], [r.x1, r.z0], [r.x0, r.z1], [r.x1, r.z1]] as const) b.fill(x, FEET + 1, z, x, FEET + 5, z, B.Vermilion);
    roofTier(b, grow(r, 1), null, FEET + 6, true);
    b.fill(r.x0 + 1, FEET + 7, r.z0 + 1, r.x1 - 1, FEET + 7, r.z1 - 1, B.RoofSlate);
    b.fill(r.x0 + 2, FEET + 8, r.z0 + 2, r.x1 - 2, FEET + 8, r.z1 - 2, B.RoofRidge);
    b.set((r.x0 + r.x1) >> 1, FEET + 9, (r.z0 + r.z1) >> 1, B.GoldTrim);
    // Weapon rack along the south side, a brazier in the corner.
    for (let x = r.x0 + 2; x <= r.x1 - 2; x++) b.set(x, FEET + 1, r.z1, x % 2 === 0 ? B.WoodDark : B.IronBlock);
    b.set(r.x0 + 1, FEET + 1, r.z1 - 1, B.Stone);
    b.set(r.x0 + 1, FEET + 2, r.z1 - 1, B.Lantern);
  });

  // ---------------------------------------------------------------- homes
  b.structure('Farmstead', () => {
    const r = FARMSTEAD_RECT;
    cottage(b, { rect: r, door: 'E', doorHalf: 1, doorAt: 217, wall: B.PlasterWarm, post: B.WoodDark, roof: B.Thatch });
    b.set(r.x0 + 1, FEET + 1, r.z0 + 1, B.Crate);
    b.set(r.x0 + 1, FEET + 1, r.z1 - 1, B.Thatch);
    b.set(r.x0 + 2, FEET + 1, r.z1 - 1, B.Thatch);
  });
  b.structure("Woodcutters' Lodge", () => {
    const r = LODGE_RECT;
    cottage(b, { rect: r, door: 'S', doorHalf: 1, doorAt: 50, wall: B.WoodPlank, post: B.PineTrunk, roof: B.Thatch });
    b.set(r.x0 + 1, FEET + 1, r.z0 + 1, B.Crate);
    // Log pile beside the lodge.
    for (let z = r.z0 + 1; z <= r.z0 + 4; z++) {
      b.set(r.x1 + 3, FEET, z, B.PineTrunk);
      b.set(r.x1 + 4, FEET, z, B.PineTrunk);
      if (z < r.z0 + 4) b.set(r.x1 + 3, FEET + 1, z, B.PineTrunk);
    }
  });
  b.structure("Miners' Bunkhouse", () => {
    const r = BUNKHOUSE_RECT;
    cottage(b, { rect: r, door: 'N', doorHalf: 1, wall: B.Cobble, post: B.WoodDark, roof: B.RoofSlate });
    b.set(r.x0 + 1, FEET + 1, r.z1 - 1, B.Crate);
    b.set(r.x1 - 1, FEET + 1, r.z1 - 1, B.Crate);
  });

  // ---------------------------------------------------------------- Needs Board
  b.structure('Needs Board', () => {
    const x = 134, z = 107;
    for (const px of [x - 2, x + 2]) b.fill(px, FEET, z, px, FEET + 3, z, B.WoodDark);
    for (let dx = -1; dx <= 1; dx++) {
      b.set(x + dx, FEET + 1, z, B.PaperScreen);
      b.set(x + dx, FEET + 2, z, B.PaperScreen);
      b.set(x + dx, FEET, z, B.WoodPlank);
    }
    for (let dx = -3; dx <= 3; dx++) b.set(x + dx, FEET + 4, z, Math.abs(dx) === 3 ? B.RoofRidge : B.RoofSlate);
    b.set(x, FEET + 3, z, B.GoldTrim);
    b.set(x - 1, FEET + 3, z, B.WoodDark);
    b.set(x + 1, FEET + 3, z, B.WoodDark);
    b.set(x - 3, FEET + 3, z, B.Lantern);
    b.set(x + 3, FEET + 3, z, B.Lantern);
  });

  // ---------------------------------------------------------------- gates, lanterns, field dressing
  paifang(b, 'West Gate', 66, 120, false, 3, 7);

  b.structure('Craft Row Lanterns', () => {
    for (const [x, z] of [[108, 184], [136, 184], [154, 179], [176, 179], [190, 183], [156, 184], [176, 184]] as const) lanternPost(b, x, z);
  });
  b.structure('Field Lanterns', () => {
    for (const [x, z] of [[124, 190], [132, 190], [124, 209], [132, 209], [124, 222], [120, 214]] as const) lanternPost(b, x, z);
  });
  b.structure("Woodcutters' Lane Lanterns", () => {
    for (const [x, z] of [[58, 118], [84, 122], [44, 122]] as const) lanternPost(b, x, z);
  });
  b.structure('Quarry Lanterns', () => {
    for (const [x, z] of [[198, 179], [211, 184], [211, 177], [204, 160]] as const) lanternPost(b, x, z, B.SpiritLantern);
  });
  scarecrow(b, 112, 190);
  scarecrow(b, 144, 208);
  scarecrow(b, 156, 190);

  // Stepping ford where the woodcutters cross the stream.
  b.structure("Woodcutters' Ford", () => {
    for (let x = 42; x <= 45; x++)
      for (let z = 150; z <= 174; z++)
        if (b.get(x, GROUND_Y, z) === B.Water) {
          b.prefabs.release(x, GROUND_Y, z); // the stream gives these cells up to the ford
          b.set(x, GROUND_Y, z, hash(x, z, 221) < 0.3 ? B.CobbleMossy : B.Stone);
        }
  });

  // ---------------------------------------------------------------- quarry dressing
  b.structure('Quarry Adit', () => {
    const fx = QUARRY_FACE_X;
    for (let x = fx; x <= fx + 3; x++) for (let z = 180; z <= 182; z++) for (let y = FEET; y <= FEET + 2; y++) b.set(x, y, z, B.Air);
    for (const z of [179, 183]) b.fill(fx, FEET, z, fx, FEET + 3, z, B.WoodDark);
    b.fill(fx, FEET + 3, 180, fx, FEET + 3, 182, B.WoodDark);
    b.set(fx, FEET + 4, 181, B.GoldTrim);
    b.set(fx + 3, FEET + 2, 181, B.Lantern);
    b.set(fx + 2, FEET, 180, B.Crate);
  });
  b.structure('Quarry Ore Carts', () => {
    for (const [x, z, h] of [[207, 176, 2], [208, 176, 1], [207, 175, 1], [199, 170, 1], [200, 170, 2], [209, 196, 1]] as const)
      for (let y = 0; y < h; y++) b.set(x, FEET + y, z, y === h - 1 && h > 1 ? B.IronOre : B.Crate);
  });
}

// ============================================================================ region

const TOWN_TILES = [
  ['Watchtower Hill', 'Crane Yard', 'Pavilion Court', 'Scripture Garden'],
  ['Inn Lane', 'North Street', 'Plaza Approach', 'Dojo Approach'],
  ['Teahouse Lane', 'West Plaza Road', 'East Plaza Road', 'Pond Bank'],
  ['Shrine Grove', 'Bamboo Path', 'South Gate Road', 'Pine Shore'],
];

function tileInfo(i: number, j: number): { name: string; kind: PrefabKind } {
  if (i >= 2 && i <= 5 && j >= 2 && j <= 5) return { name: TOWN_TILES[j - 2][i - 2], kind: 'ground' };
  if (i <= 1 && j >= 2 && j <= 5) return { name: 'Whispering Pine Wood', kind: 'ground' };
  if (i >= 2 && i <= 5 && j === 6) return { name: 'Wheat Fields', kind: 'ground' };
  if (i === 6 && j >= 4 && j <= 6) return { name: 'Hollow Quarry', kind: 'ground' };
  if (i >= 6 && j <= 1) return { name: 'Stone Guardian Mountain', kind: 'wild' };
  if (i >= 6 && j <= 3) return { name: 'Guardian Foothills', kind: 'wild' };
  if (i === 7) return { name: 'East Ridge', kind: 'wild' };
  if (j <= 1) return { name: 'North Meadow', kind: 'wild' };
  return { name: 'South Meadow', kind: 'wild' };
}

/** Is a feet cell standable: real floor below (never furniture), two clear cells for the body. */
function standable(world: VoxelWorld, x: number, y: number, z: number): boolean {
  return WALKABLE[world.getBlock(x, y - 1, z)] === 1 && SOLID[world.getBlock(x, y, z)] === 0 && SOLID[world.getBlock(x, y + 1, z)] === 0 && world.getBlock(x, y, z) !== B.Water;
}

/** Standable feet cell nearest to (x, yHint, z), searching outward a few cells. */
export function feetNear(world: VoxelWorld, x: number, z: number, yHint: number = FEET, reach = 4): Vec3i {
  for (let r = 0; r <= reach; r++)
    for (let dz = -r; dz <= r; dz++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        for (const dy of [0, 1, -1, 2, -2, 3, -3]) if (standable(world, x + dx, yHint + dy, z + dz)) return { x: x + dx, y: yHint + dy, z: z + dz };
      }
  return { x, y: world.surfaceY(x, z), z };
}

/** Up to `count` standable interior cells of a building, spread out, nearest `from` first. */
function interiorSpots(world: VoxelWorld, rect: RectXZ, from: Vec3i, count: number, skip?: (x: number, z: number) => boolean): Vec3i[] {
  const cells: Vec3i[] = [];
  const y = FEET + 1;
  for (let z = rect.z0 + 1; z <= rect.z1 - 1; z++)
    for (let x = rect.x0 + 1; x <= rect.x1 - 1; x++) if (!skip?.(x, z) && standable(world, x, y, z) && SOLID[world.getBlock(x, y + 2, z)] === 0) cells.push({ x, y, z });
  cells.sort((a, c) => Math.hypot(a.x - from.x, a.z - from.z) - Math.hypot(c.x - from.x, c.z - from.z) || a.x - c.x || a.z - c.z);
  const out: Vec3i[] = [];
  for (const c of cells) {
    if (out.length >= count) break;
    if (Math.hypot(c.x - from.x, c.z - from.z) < 2.5) continue; // keep the doorway clear
    if (out.every((o) => Math.abs(o.x - c.x) + Math.abs(o.z - c.z) >= 3)) out.push(c);
  }
  return out;
}

/** Ring of standable cells around a point (open places). */
function ringSpots(world: VoxelWorld, x: number, z: number, radius: number, count: number): Vec3i[] {
  const out: Vec3i[] = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + 0.4;
    const c = feetNear(world, Math.round(x + Math.cos(a) * radius), Math.round(z + Math.sin(a) * radius), FEET, 3);
    if (!out.some((o) => o.x === c.x && o.z === c.z)) out.push(c);
  }
  return out;
}

/** Optional observation points inside `generateRegion` (golden-hash tests). They must not edit the world. */
export interface RegionHooks {
  /** Called once, right before the resource-node stage (terrain, cave, town, village and ground tiles are done). */
  beforeNodes?(world: VoxelWorld): void;
}

/** Side of a ground tile, in voxels. */
export const TILE = 32;
/** Emerald Hollow's region is this many ground tiles square. */
export const EMERALD_TILES = 8;

/**
 * Emerald Hollow's Siege Yard: south-east of the Dojo, on the strip between the East Meadow
 * and the foot of the ridge. It is shot at from the meadow; the hill behind stops what misses.
 * Two clear of the meadow's south edge, so the meadow stays open ground and keeps every plot.
 */
export const EMERALD_SIEGE_YARD: SiegeYardSpec = {
  name: 'Siege Yard',
  x0: 183,
  z: 146,
  light: { block: B.Plaster, material: 'Plaster' },
  medium: { block: B.Cobble, material: 'Cobble' },
};

/**
 * Site stage of Emerald Hollow: the cave, the town and the village buildings, at their fixed
 * coordinates. Needs the terrain; registers every structure it builds.
 */
export function buildEmeraldSite(world: VoxelWorld, prefabs: IPrefabRegistry): { landmarks: TownLandmarks; cave: CaveManifest; siegeYard: SettlementSite[] } {
  const cave = generateCave(world);
  const vb = new Builder(world, prefabs, 0, 0);
  const tb = new Builder(world, prefabs, TOWN_OX, TOWN_OZ);
  const clearRects: RectXZ[] = [
    grow(CRAFT_ROW, 4),
    grow(SOUTH_ROAD, 2),
    grow(WOOD_LANE, 2),
    grow(BARN_RECT, 3),
    grow(BAKERY_RECT, 3),
    grow(FORGE_RECT, 3),
    grow(GUARDPOST_RECT, 3),
    // The grown pavilions keep their eaves clear of pine and bamboo.
    grow(INN_RECT, 4),
    grow(BARRACKS_RECT, 4),
    { x0: 130, z0: 104, x1: 138, z1: 108 },
    // Open battleground meadows: no pines, bamboo or boulders (with a margin for the crowns).
    ...MEADOWS.map((m) => grow(m, 2)),
    grow(siegeYardRect(EMERALD_SIEGE_YARD), 2),
  ];
  const landmarks = buildTown(tb, {
    streamFromX: 1 - TOWN_OX,
    beforeGreenery: () => buildVillage(vb),
    // The jail cell's stone walls are part of the watchtower's blueprint.
    watchtowerInterior: (b) => buildJailCell((x, y, z, id) => b.set(x - TOWN_OX, y, z - TOWN_OZ, id), (x, y, z) => b.get(x - TOWN_OX, y, z - TOWN_OZ)),
    keepClear: (x, z) => clearRects.some((r) => inRect(r, x + TOWN_OX, z + TOWN_OZ)),
  });
  return { landmarks, cave, siegeYard: buildSiegeYard(world, prefabs, EMERALD_SIEGE_YARD) };
}

/** Names the tiles of one world: "Town Tile Ground" for a town's own, "Name #n" for the rest. */
export class TileNamer {
  private counts = new Map<string, number>();
  next(name: string, plain: boolean): string {
    if (plain) return `${name} Ground`;
    const n = (this.counts.get(name) ?? 0) + 1;
    this.counts.set(name, n);
    return `${name} #${n}`;
  }
}

/**
 * Ground-tile stage for Emerald Hollow's 8 x 8 tiles. Run it after every structure in them is
 * registered: a tile only claims what is left.
 */
export function registerEmeraldTiles(world: VoxelWorld, prefabs: IPrefabRegistry, namer: TileNamer = new TileNamer()): void {
  for (let j = 0; j < EMERALD_TILES; j++)
    for (let i = 0; i < EMERALD_TILES; i++) {
      const t = tileInfo(i, j);
      const name = namer.next(t.name, i >= 2 && i <= 5 && j >= 2 && j <= 5);
      prefabs.register(name, { x: i * TILE, y: 1, z: j * TILE }, { x: i * TILE + TILE - 1, y: world.sizeY - 1, z: j * TILE + TILE - 1 }, t.kind);
    }
}

/** Every lantern and fire voxel in a box of columns (a settlement's bounds). */
export function lanternsIn(world: VoxelWorld, r: RectXZ): Vec3i[] {
  const out: Vec3i[] = [];
  const x0 = Math.max(0, r.x0), x1 = Math.min(world.sizeX - 1, r.x1), z0 = Math.max(0, r.z0), z1 = Math.min(world.sizeZ - 1, r.z1);
  world.forEachChunk({ min: { x: x0, y: 0, z: z0 }, max: { x: x1, y: world.sizeY - 1, z: z1 } }, (c) => {
    if (c.uniform >= 0 && !GLOWS.has(c.uniform)) return;
    for (let ly = 0; ly < 16; ly++)
      for (let lz = 0; lz < 16; lz++)
        for (let lx = 0; lx < 16; lx++) {
          const x = c.x0 + lx, y = c.y0 + ly, z = c.z0 + lz;
          if (x < x0 || x > x1 || z < z0 || z > z1) continue;
          if (GLOWS.has(world.getBlock(x, y, z))) out.push({ x, y, z });
        }
  });
  out.sort((a, b) => a.y - b.y || a.z - b.z || a.x - b.x);
  return out;
}
const GLOWS: ReadonlySet<number> = new Set([B.Lantern, B.SpiritLantern, B.SpiritCrystal, B.OvenGlow]);

/** Everything of Emerald Hollow's manifest but the furniture-dependent parts. Run after the node stage. */
export function emeraldManifest(
  world: VoxelWorld,
  layout: VillageLayout,
  site: { landmarks: TownLandmarks; cave: CaveManifest },
  nodes: ResourceNodes,
): EmeraldBase {
  const places = {} as Record<PlaceId, RegionPlace>;
  for (const p of layout.places) {
    const arrive = feetNear(world, p.x, p.z);
    const place: RegionPlace = { id: p.id, name: p.name, arrive, inside: [], work: [] };
    if (p.rect) {
      place.prefab = p.name;
      place.inside = p.id === 'guardpost' ? ringSpots(world, 118, 188, 2, 4) : interiorSpots(world, p.rect, arrive, 8, p.id === 'barracks' ? inJail : undefined);
    } else {
      place.inside = ringSpots(world, p.x, p.z, p.id === 'plaza' ? 7 : 3, p.id === 'plaza' ? 10 : 6);
    }
    if (place.inside.length === 0) place.inside = [arrive];
    place.work = [place.inside[0]];
    places[p.id] = place;
  }
  const at = (x: number, z: number, y: number = FEET): Vec3i => feetNear(world, x, z, y, 2);
  // Hand-placed work spots where the props are.
  places.bakery.work = [at(BAKERY_RECT.x1 - 2, BAKERY_RECT.z0 + 3, FEET + 1), at(BAKERY_RECT.x0 + 4, BAKERY_RECT.z0 + 5, FEET + 1)];
  places.bakery.look = { x: BAKERY_RECT.x1 - 2, y: FEET + 2, z: BAKERY_RECT.z0 + 2 };
  places.forge.work = [at(FORGE_RECT.x0 + 7, FORGE_RECT.z0 + 5, FEET + 1), at(FORGE_RECT.x1 - 5, FORGE_RECT.z0 + 2, FEET + 1)];
  places.forge.look = { x: FORGE_RECT.x0 + 7, y: FEET + 1, z: FORGE_RECT.z0 + 4 };
  // The smith hammers at the anvil and feeds the furnace mouth on the east wall.
  places.forge.stations = {
    forge: { stand: places.forge.work[0], look: places.forge.look },
    smelt: { stand: places.forge.work[1], look: { x: FORGE_RECT.x1 - 3, y: FEET + 1, z: FORGE_RECT.z0 + 2 } },
  };
  places.bakery.stations = { bake: { stand: places.bakery.work[0], look: places.bakery.look } };
  places.barn.work = [at(115, BARN_RECT.z0 + 3, FEET + 1), at(112, BARN_RECT.z0 + 4, FEET + 1)];
  places.barn.look = { x: 115, y: FEET + 2, z: BARN_RECT.z0 + 1 };
  places.guardpost.work = [at(118, 187, FEET + 1), at(116, 186, FEET + 1), at(120, 186, FEET + 1)];
  places.gate.work = [at(126, 184), at(130, 184)];
  places.mine.work = layout.veins.map((v) => at(v.x, v.z));
  places.board.look = { x: 134, y: FEET + 2, z: 107 };

  return {
    id: 0,
    name: 'Emerald Hollow',
    layout,
    landmarks: site.landmarks,
    places,
    patrol: layout.patrol.map((p) => ({ name: p.name, cell: feetNear(world, p.x, p.z) })),
    cave: site.cave,
    nodes,
    board: { stand: at(134, 109), center: { x: 134, y: FEET + 2, z: 107 } },
    chiefSpot: at(124, 108),
    turnIn: places.barn.arrive,
  };
}

/** Emerald Hollow's manifest before the furniture is in: what `furnish` reads. */
export type EmeraldBase = Pick<RegionManifest, 'id' | 'name' | 'layout' | 'landmarks' | 'places' | 'patrol' | 'cave' | 'nodes' | 'board' | 'chiefSpot' | 'turnIn'>;

/** Complete Emerald Hollow's manifest once the furniture is placed. */
export function finishEmerald(world: VoxelWorld, base: EmeraldBase, props: PropField, more: Pick<SettlementManifest, 'sites' | 'caravanYard'> = { sites: [], caravanYard: null }): RegionManifest {
  return { ...base, ...more, props, jail: jailSite(props), court: courtSite(props), lanterns: lanternsIn(world, base.layout.bounds) };
}

/**
 * The standalone region: Emerald Hollow alone on a 256 x 256 map of its own. The realm
 * (`generateWorld`) runs the same stages; this one stays for the suites that only need a village.
 */
export function generateRegion(world: VoxelWorld, prefabs: IPrefabRegistry, hooks?: RegionHooks): RegionManifest {
  const layout = defaultLayout();

  generateTerrain(world);
  const site = buildEmeraldSite(world, prefabs);

  // ---------------------------------------------------------------- ground tiles (last, so they only claim what is left)
  registerEmeraldTiles(world, prefabs);

  // ---------------------------------------------------------------- resource nodes (after the tiles: crops and trees stay unowned)
  hooks?.beforeNodes?.(world);
  const nodes = new ResourceNodes(world, layout);
  nodes.build(prefabs);

  const base = emeraldManifest(world, layout, site, nodes);
  // ---------------------------------------------------------------- furniture (last: it needs every spot and prefab)
  const props = furnish(world, prefabs, base);
  // Generation is over: this is the pristine world a reset puts back.
  world.seal();
  return finishEmerald(world, base, props, { sites: site.siegeYard, caravanYard: null });
}

/** World-space centre of a feet cell. */
export function cellCenter(c: Vec3i, out = new Vector3()): Vector3 {
  return out.set(c.x + 0.5, c.y, c.z + 0.5);
}

export { WOODS, QUARRY };
