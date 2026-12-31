/**
 * TownGenerator — one small, deterministic, hand-crafted-feel Xianxia town.
 *
 * Pure logic (VoxelWorld + prefab registry only), so it runs in Vitest. Layout on the
 * 128 x 128 map (+X east, +Z south, ground top at y = GROUND_Y, feet at GROUND_Y + 1):
 *
 *              N (-Z)
 *   Crane Watchtower   Jade Cloud Pavilion   Moonlit Scripture Hall
 *   Drunken Crane Inn  ---- north street ---- Dojo Training Courtyard
 *   (west street)      CENTRAL PLAZA (spawn)  (east street)
 *   Plum Teahouse      ---- south lane ------ Lotus Pond + gazebo
 *   Spirit Shrine      stream + Moon Bridge   pines / bamboo
 *                      South Gate
 *
 * Every structure is built inside `Builder.structure(name, fn)`, which records the
 * bounds of the voxels it touched and registers them as a repairable prefab.
 */
import { Vector3 } from 'three';
import type { IPrefabRegistry, PrefabKind, TownLandmarks } from '../types';
import { BlockId as B } from './blocks';
import type { VoxelWorld } from './VoxelWorld';

/** y of the top solid ground layer. Open-ground feet height is GROUND_Y + 1. */
export const GROUND_Y = 8;
export const FEET = GROUND_Y + 1;
/**
 * Storey height: the floor block plus 5 clear, the spacious interior standard (`src/voxel/CLAUDE.md`).
 * A wall is H - 1 rows; its top row is the beam, so a doorway is H - 2 = 4 tall.
 */
export const H = 6;

/** Columns from a pavilion's side wall to the first step of a flight of stairs. */
const STAIR_LANDING = 3;

export type Side = 'N' | 'S' | 'E' | 'W';

export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export const grow = (r: Rect, n: number): Rect => ({ x0: r.x0 - n, z0: r.z0 - n, x1: r.x1 + n, z1: r.z1 + n });
export const inRect = (r: Rect, x: number, z: number): boolean => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
export const onEdge = (r: Rect, x: number, z: number): boolean =>
  inRect(r, x, z) && (x === r.x0 || x === r.x1 || z === r.z0 || z === r.z1);

/** Deterministic 0..1 hash. */
export function hash(x: number, z: number, seed = 0): number {
  let h = (Math.imul(x, 374761393) + Math.imul(z, 668265263) + Math.imul(seed, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

// ============================================================================ builder

/**
 * Writes voxels in LOCAL coordinates: every x/z is shifted by (ox, oz) on its way into
 * the world, so the same authored town can sit at the origin of a 128 map or in the
 * middle of the 256 region.
 */
export class Builder {
  private minX = Infinity;
  private minY = Infinity;
  private minZ = Infinity;
  private maxX = -Infinity;
  private maxY = -Infinity;
  private maxZ = -Infinity;
  private counters = new Map<string, number>();

  constructor(
    readonly world: VoxelWorld,
    readonly prefabs: IPrefabRegistry,
    readonly ox = 0,
    readonly oz = 0,
  ) {}

  set(x: number, y: number, z: number, id: B): void {
    x += this.ox;
    z += this.oz;
    if (!this.world.setBlock(x, y, z, id)) return;
    if (x < this.minX) this.minX = x;
    if (y < this.minY) this.minY = y;
    if (z < this.minZ) this.minZ = z;
    if (x > this.maxX) this.maxX = x;
    if (y > this.maxY) this.maxY = y;
    if (z > this.maxZ) this.maxZ = z;
  }

  get(x: number, y: number, z: number): B {
    return this.world.getBlock(x + this.ox, y, z + this.oz);
  }

  /** Feet height of the highest solid in a local column. */
  surfaceY(x: number, z: number): number {
    return this.world.surfaceY(x + this.ox, z + this.oz);
  }

  fill(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, id: B): void {
    for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++)
      for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z++)
        for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) this.set(x, y, z, id);
  }

  rect(r: Rect, y: number, id: B): void {
    this.fill(r.x0, y, r.z0, r.x1, y, r.z1, id);
  }

  /** "Old Pine" -> "Old Pine #3" style numbering. */
  numbered(base: string): string {
    const n = (this.counters.get(base) ?? 0) + 1;
    this.counters.set(base, n);
    return `${base} #${n}`;
  }

  /** Run `fn`, then register everything it touched as one prefab. */
  structure(name: string, fn: () => void, kind: PrefabKind = 'structure'): void {
    this.minX = this.minY = this.minZ = Infinity;
    this.maxX = this.maxY = this.maxZ = -Infinity;
    fn();
    if (this.maxX < this.minX) return;
    this.prefabs.register(
      name,
      { x: this.minX, y: this.minY, z: this.minZ },
      { x: this.maxX, y: this.maxY, z: this.maxZ },
      kind,
    );
  }

  /** Register a LOCAL box (x/z shifted by the origin) as a prefab without building. */
  registerBox(name: string, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, kind: PrefabKind): void {
    this.prefabs.register(name, { x: x0 + this.ox, y: y0, z: z0 + this.oz }, { x: x1 + this.ox, y: y1, z: z1 + this.oz }, kind);
  }
}

// ============================================================================ ground

const PLAZA: Rect = { x0: 44, z0: 50, x1: 84, z1: 86 };
const PLAZA_CX = 64, PLAZA_CZ = 68;
const DOJO: Rect = { x0: 90, z0: 42, x1: 120, z1: 68 };
const POND_CX = 103, POND_CZ = 90, POND_RX = 12.5, POND_RZ = 9.5;

const STREETS: Rect[] = [
  { x0: 38, z0: 42, x1: 89, z1: 49 }, // north street
  { x0: 38, z0: 26, x1: 43, z1: 110 }, // west street
  { x0: 85, z0: 32, x1: 89, z1: 90 }, // east street
  { x0: 38, z0: 87, x1: 89, z1: 90 }, // south lane
  { x0: 61, z0: 87, x1: 67, z1: 125 }, // south street to the gate
  { x0: 27, z0: 26, x1: 43, z1: 31 }, // watchtower yard
  { x0: 85, z0: 32, x1: 106, z1: 35 }, // scripture hall lane
];
const SAND_PATHS: Rect[] = [
  { x0: 25, z0: 109, x1: 37, z1: 111 }, // to the shrine
  { x0: 68, z0: 112, x1: 96, z1: 113 }, // pine shore path
  { x0: 90, z0: 69, x1: 92, z1: 79 }, // dojo side to the pond
];

function streamZ(x: number): number {
  return 97 + Math.round(1.6 * Math.sin(x * 0.16));
}

function plazaBlock(x: number, z: number): B {
  const dx = x - PLAZA_CX, dz = z - PLAZA_CZ;
  const r = Math.hypot(dx, dz);
  const h = hash(x, z, 11);
  let id: B = B.PlazaTile;
  if (onEdge(PLAZA, x, z)) id = B.Cobble;
  else if (onEdge(grow(PLAZA, -1), x, z)) id = B.Stone;
  else if (r < 2.6) id = B.Stone;
  else if (r >= 5.5 && r < 6.6) id = B.Stone;
  else if (r >= 10.4 && r < 12.2) id = B.Cobble;
  else if (r >= 12.2 && ((x - PLAZA.x0) % 8 === 0 || (z - PLAZA.z0) % 9 === 0)) id = B.Cobble;
  if (id === B.Cobble && h < 0.1) id = B.CobbleMossy;
  if (id === B.PlazaTile && h > 0.975) id = B.Cobble;
  return id;
}

/** Surface block of the legacy town at LOCAL (x, z): plaza tiles, streets, sand paths, grass. */
export function townSurfaceBlock(x: number, z: number): B {
  if (inRect(PLAZA, x, z)) return plazaBlock(x, z);
  for (const s of STREETS) {
    if (inRect(s, x, z)) {
      const h = hash(x, z, 5);
      const edge = onEdge(s, x, z);
      if (h < (edge ? 0.3 : 0.12)) return B.CobbleMossy;
      return h > 0.93 ? B.Stone : B.Cobble;
    }
  }
  for (const s of SAND_PATHS) if (inRect(s, x, z)) return hash(x, z, 6) < 0.12 ? B.Grass : B.Sand;
  return B.Grass;
}

function layGround(b: Builder): void {
  const w = b.world;
  for (let z = 0; z < w.sizeZ; z++) {
    for (let x = 0; x < w.sizeX; x++) {
      for (let y = 1; y <= 4; y++) w.setBlock(x, y, z, B.Stone);
      for (let y = 5; y < GROUND_Y; y++) w.setBlock(x, y, z, B.Dirt);
      w.setBlock(x, GROUND_Y, z, townSurfaceBlock(x, z));
    }
  }
}

// ============================================================================ roofs

/**
 * One flat roof tier: a slate slab over `outer` at height y (cells inside `hole` are
 * left alone), dark edge trim, hip ridges, corners that curl up with gold tips and
 * (optionally) paper lanterns hanging under the corners.
 */
export function roofTier(b: Builder, outer: Rect, hole: Rect | null, y: number, lanterns: boolean, lanternId: B = B.Lantern): void {
  for (let z = outer.z0; z <= outer.z1; z++) {
    for (let x = outer.x0; x <= outer.x1; x++) {
      if (hole && inRect(hole, x, z)) continue;
      const ax = Math.min(x - outer.x0, outer.x1 - x), az = Math.min(z - outer.z0, outer.z1 - z);
      const edge = ax === 0 || az === 0;
      b.set(x, y, z, edge || ax === az ? B.RoofRidge : B.RoofSlate);
    }
  }
  // Upturned "flying" eaves: the roof edge sweeps up toward every corner. Big roofs rise
  // two blocks over the last four edge cells, small ones one block over two.
  const span = Math.min(outer.x1 - outer.x0, outer.z1 - outer.z0) + 1;
  const profile = span >= 11 ? [2, 2, 1, 1] : span >= 7 ? [2, 1, 1] : [1, 1];
  const cornersX = [outer.x0, outer.x1], cornersZ = [outer.z0, outer.z1];
  for (let i = 0; i < 2; i++) {
    for (let j = 0; j < 2; j++) {
      const cx = cornersX[i], cz = cornersZ[j];
      const sx = i === 0 ? 1 : -1, sz = j === 0 ? 1 : -1;
      for (let d = 0; d < profile.length; d++) {
        for (let h = 1; h <= profile[d]; h++) {
          const id = d === 0 || h === profile[d] ? B.RoofRidge : B.RoofSlate;
          b.set(cx + sx * d, y + h, cz, id);
          b.set(cx, y + h, cz + sz * d, id);
        }
      }
      b.set(cx, y + profile[0] + 1, cz, B.GoldTrim);
      if (lanterns) b.set(cx + sx, y - 1, cz + sz, lanternId);
    }
  }
}

// ============================================================================ pavilions

export interface PavilionOpts {
  name: string;
  rect: Rect;
  storeys: number;
  /** Per-storey shrink on every side. */
  inset: number;
  door: Side;
  doorHalf: number; // door is (2*doorHalf + 1) wide
  wall: B;
  post: B;
  bay: number;
  overhang: number;
  /** Tiered eave ring at the top of every storey (false = tall flat wall-run walls). */
  midEaves: boolean;
  maxRoofLayers: number;
  /** Storeys whose eaves carry corner lanterns. */
  lanternStoreys: number[];
  finial?: 'spire' | 'ridge';
  stairs: boolean;
  /** Extra voxels inside the finished shell (same builder, same prefab). */
  interior?: (b: Builder) => void;
}

export interface PavilionInfo {
  /** Feet y on the flat top roof layer. */
  roofFeetY: number;
  topRect: Rect;
  /** Feet y on the first eave / roof ring. */
  center: Vector3;
}

function wallBlock(o: PavilionOpts, s: number, t: number, len: number, h: number): B {
  const dEnd = Math.min(t, len - 1 - t);
  if (dEnd === 0) return B.Vermilion;
  if (dEnd % o.bay === 0) return o.post;
  if (h === H - 2) return B.WoodDark;
  if (h === 0) return s === 0 ? B.WoodDark : o.wall;
  const inBay = dEnd % o.bay;
  if (h >= 1 && h <= H - 3) {
    if (s === 0) {
      if (inBay === (o.bay >> 1)) return B.PaperScreen;
    } else if (inBay >= 1) {
      return B.PaperScreen;
    }
  }
  return o.wall;
}

export function buildPavilion(b: Builder, o: PavilionOpts): PavilionInfo {
  const base = o.rect;
  let info: PavilionInfo | null = null;

  b.structure(o.name, () => {
    // Stone platform one step above the street, plank floor inside.
    const plat = grow(base, 1);
    for (let z = plat.z0; z <= plat.z1; z++)
      for (let x = plat.x0; x <= plat.x1; x++)
        b.set(x, FEET, z, inRect(grow(base, -1), x, z) ? B.WoodPlank : hash(x, z, 3) < 0.2 ? B.Cobble : B.Stone);

    for (let s = 0; s < o.storeys; s++) {
      const r = grow(base, -s * o.inset);
      const fy = FEET + s * H; // floor block
      const by = fy + 1; // first wall row
      const lenX = r.x1 - r.x0 + 1, lenZ = r.z1 - r.z0 + 1;

      // ---- walls
      for (let h = 0; h < H - 1; h++) {
        const y = by + h;
        for (let x = r.x0; x <= r.x1; x++) {
          const id = wallBlock(o, s, x - r.x0, lenX, h);
          b.set(x, y, r.z0, id);
          b.set(x, y, r.z1, id);
        }
        for (let z = r.z0 + 1; z < r.z1; z++) {
          const id = wallBlock(o, s, z - r.z0, lenZ, h);
          b.set(r.x0, y, z, id);
          b.set(r.x1, y, z, id);
        }
      }

      // ---- ground-floor doorway with lantern brackets either side
      if (s === 0) {
        const alongX = o.door === 'N' || o.door === 'S';
        const mid = alongX ? (r.x0 + r.x1) >> 1 : (r.z0 + r.z1) >> 1;
        const wallCoord = o.door === 'N' ? r.z0 : o.door === 'S' ? r.z1 : o.door === 'W' ? r.x0 : r.x1;
        const out = o.door === 'N' || o.door === 'W' ? -1 : 1;
        for (let t = -o.doorHalf - 1; t <= o.doorHalf + 1; t++) {
          const frame = Math.abs(t) === o.doorHalf + 1;
          for (let h = 0; h < H - 1; h++) {
            const id = frame || h === H - 2 ? B.WoodDark : B.Air;
            if (alongX) b.set(mid + t, by + h, wallCoord, id);
            else b.set(wallCoord, by + h, mid + t, id);
          }
          if (frame) {
            if (alongX) b.set(mid + t, by + 3, wallCoord + out, B.Lantern);
            else b.set(wallCoord + out, by + 3, mid + t, B.Lantern);
          }
        }
        // Gold name plaque above the door.
        if (alongX) b.set(mid, by + H - 2, wallCoord, B.GoldTrim);
        else b.set(wallCoord, by + H - 2, mid, B.GoldTrim);
      }

      // ---- ceiling lantern (interior glow through the paper screens)
      const cx = (r.x0 + r.x1) >> 1, cz = (r.z0 + r.z1) >> 1;
      if (lenX >= 7 && lenZ >= 7) b.set(cx, by + H - 2, cz, B.Lantern);

      const ey = fy + H; // eave / next floor level
      const hasLanterns = o.lanternStoreys.includes(s);
      if (s < o.storeys - 1) {
        const next = grow(base, -(s + 1) * o.inset);
        // Next storey's floor + dark floor-beam band on the facade.
        for (let z = next.z0; z <= next.z1; z++)
          for (let x = next.x0; x <= next.x1; x++) b.set(x, ey, z, onEdge(next, x, z) ? B.WoodDark : B.WoodPlank);
        if (o.midEaves) {
          roofTier(b, grow(r, o.overhang), next, ey, hasLanterns);
          // Second row against the upper wall gives the skirt a gentle slope.
          const lift = grow(next, 1);
          for (let z = lift.z0; z <= lift.z1; z++)
            for (let x = lift.x0; x <= lift.x1; x++) if (onEdge(lift, x, z)) b.set(x, ey + 1, z, B.RoofSlate);
        } else if (o.inset > 0) {
          for (let z = r.z0; z <= r.z1; z++)
            for (let x = r.x0; x <= r.x1; x++) if (!inRect(next, x, z)) b.set(x, ey, z, B.RoofSlate);
        }
        // ---- interior stairs: solid plank steps, 2 wide, with a landing at the foot. Each flight
        // runs the other way along the opposite wall from the one below, so no flight ever stands
        // over the stairwell under it; the ground flight is on the wall facing the door.
        const nLenX = next.x1 - next.x0 + 1, nLenZ = next.z1 - next.z0 + 1;
        if (o.stairs && nLenX >= 11 && nLenZ >= 7) {
          const south = (o.door === 'N') === (s % 2 === 0);
          const zRow = south ? next.z1 - 1 : next.z0 + 1;
          const zIn = south ? -1 : 1;
          const dir = s % 2 === 0 ? 1 : -1;
          const xs = dir > 0 ? next.x0 + STAIR_LANDING : next.x1 - STAIR_LANDING;
          for (let i = 0; i < H - 1; i++) {
            for (let k = 0; k < 2; k++) {
              const sx = xs + dir * i, sz = zRow + zIn * k;
              for (let y = fy + 1; y <= fy + 1 + i; y++) b.set(sx, y, sz, B.WoodPlank);
              for (let y = fy + 2 + i; y <= ey; y++) b.set(sx, y, sz, B.Air);
            }
          }
        }
      } else {
        // ---- top roof: stepped slate tiers (2-run / 1-rise, so the player can run up them)
        let k = 0;
        let top = grow(r, o.overhang);
        for (; k < o.maxRoofLayers; k++) {
          const rk = grow(r, o.overhang - 2 * k);
          if (rk.x1 - rk.x0 + 1 < 3 || rk.z1 - rk.z0 + 1 < 3) break;
          top = rk;
          if (k === 0) roofTier(b, rk, null, ey, hasLanterns);
          else
            for (let z = rk.z0; z <= rk.z1; z++)
              for (let x = rk.x0; x <= rk.x1; x++) {
                const ax = Math.min(x - rk.x0, rk.x1 - x), az = Math.min(z - rk.z0, rk.z1 - z);
                b.set(x, ey + k, z, ax === az || ax === 0 || az === 0 ? B.RoofRidge : B.RoofSlate);
              }
        }
        const topY = ey + k - 1;
        const tx = (top.x0 + top.x1) >> 1, tz = (top.z0 + top.z1) >> 1;
        if (o.finial === 'spire') {
          b.set(tx, topY + 1, tz, B.RoofRidge);
          b.set(tx, topY + 2, tz, B.GoldTrim);
          b.set(tx, topY + 3, tz, B.GoldTrim);
          b.set(tx, topY + 4, tz, B.SpiritLantern);
          b.set(tx, topY + 5, tz, B.GoldTrim);
        } else {
          // Ridge beam along the long axis with raised gold-tipped ends.
          const alongX = top.x1 - top.x0 >= top.z1 - top.z0;
          const a0 = alongX ? top.x0 + 1 : top.z0 + 1, a1 = alongX ? top.x1 - 1 : top.z1 - 1;
          for (let a = a0; a <= a1; a++) {
            const x = alongX ? a : tx, z = alongX ? tz : a;
            b.set(x, topY + 1, z, B.RoofRidge);
            if (a === a0 || a === a1) {
              b.set(x, topY + 2, z, B.RoofRidge);
              b.set(x, topY + 3, z, B.GoldTrim);
            }
          }
        }
        info = {
          roofFeetY: topY + 1,
          topRect: top,
          center: new Vector3((base.x0 + base.x1 + 1) / 2, FEET + (o.storeys * H) / 2, (base.z0 + base.z1 + 1) / 2),
        };
      }
    }
    o.interior?.(b);
  });
  return info!;
}

// ============================================================================ small structures

export function lanternPost(b: Builder, x: number, z: number, id: B = B.Lantern): void {
  b.set(x, FEET, z, B.Stone);
  b.set(x, FEET + 1, z, B.WoodDark);
  b.set(x, FEET + 2, z, B.WoodDark);
  b.set(x, FEET + 3, z, id);
  b.set(x, FEET + 4, z, B.RoofRidge);
}

/** Paifang gate. `alongX` = the gate spans the X axis (street runs N-S through it). */
export function paifang(b: Builder, name: string, cx: number, cz: number, alongX: boolean, half: number, height: number): void {
  const put = (t: number, y: number, d: number, id: B) => (alongX ? b.set(cx + t, y, cz + d, id) : b.set(cx + d, y, cz + t, id));
  b.structure(name, () => {
    const topY = FEET + height;
    for (const t of [-half, half]) {
      put(t, FEET, 0, B.Stone);
      put(t, FEET, -1, B.Stone);
      put(t, FEET, 1, B.Stone);
      for (let y = FEET + 1; y < topY; y++) put(t, y, 0, B.Vermilion);
    }
    for (let t = -half - 1; t <= half + 1; t++) {
      put(t, topY - 2, 0, B.WoodDark);
      put(t, topY - 1, 0, Math.abs(t) <= 1 ? B.GoldTrim : Math.abs(t) === half ? B.Vermilion : B.PlasterWarm);
    }
    for (let t = -half - 2; t <= half + 2; t++) {
      const end = Math.abs(t) === half + 2;
      for (let d = -1; d <= 1; d++) put(t, topY, d, d === 0 ? B.RoofRidge : B.RoofSlate);
      if (end) {
        for (let d = -1; d <= 1; d++) put(t, topY + 1, d, B.RoofSlate);
        put(t, topY + 2, 0, B.GoldTrim);
      } else if (Math.abs(t) < half) {
        put(t, topY + 1, 0, B.RoofRidge);
      }
    }
    put(-half + 1, topY - 3, 0, B.Lantern);
    put(half - 1, topY - 3, 0, B.Lantern);
  });
}

function pine(b: Builder, x: number, z: number, seed: number): void {
  const height = 7 + Math.floor(hash(x, z, seed) * 4);
  b.structure(b.numbered('Old Pine'), () => {
    for (let y = FEET; y < FEET + height; y++) {
      if (b.get(x, y, z) !== B.Air) break; // never grow through an eave
      b.set(x, y, z, B.PineTrunk);
    }
    // Flat cloud-like needle pads, offset from the trunk like an ink-painting pine.
    const pads = 3 + (hash(x, z, seed + 1) < 0.5 ? 1 : 0);
    for (let p = 0; p < pads; p++) {
      const py = FEET + height - 1 - p * 2;
      const radius = 1.6 + p * 0.75;
      const ox = Math.round((hash(x + p, z, seed + 2) - 0.5) * 2.4);
      const oz = Math.round((hash(x, z + p, seed + 3) - 0.5) * 2.4);
      const ri = Math.ceil(radius);
      for (let dz = -ri; dz <= ri; dz++)
        for (let dx = -ri; dx <= ri; dx++) {
          const d = Math.hypot(dx, dz);
          if (d > radius + 0.3 * (hash(x + dx, z + dz, seed + p) - 0.5)) continue;
          if (b.get(x + ox + dx, py, z + oz + dz) === B.Air) b.set(x + ox + dx, py, z + oz + dz, B.PineLeaves);
          if (d < radius - 1.2 && b.get(x + ox + dx, py + 1, z + oz + dz) === B.Air) b.set(x + ox + dx, py + 1, z + oz + dz, B.PineLeaves);
        }
    }
    if (b.get(x, FEET + height, z) === B.Air) b.set(x, FEET + height, z, B.PineLeaves);
  });
}

function blossomTree(b: Builder, x: number, z: number, seed: number): void {
  b.structure(b.numbered('Plum Blossom Tree'), () => {
    const trunk = 4 + Math.floor(hash(x, z, seed) * 2);
    for (let y = FEET; y < FEET + trunk; y++) b.set(x, y, z, B.WoodDark);
    b.set(x + 1, FEET + trunk - 1, z, B.WoodDark);
    b.set(x - 1, FEET + trunk, z, B.WoodDark);
    b.set(x, FEET + trunk, z + 1, B.WoodDark);
    const cy = FEET + trunk + 1.5, rad = 3.6;
    for (let dy = -3; dy <= 3; dy++)
      for (let dz = -4; dz <= 4; dz++)
        for (let dx = -4; dx <= 4; dx++) {
          const d = Math.hypot(dx, dy * 1.45, dz);
          const hh = hash(x + dx * 7 + dy * 13, z + dz * 5 - dy * 3, seed + 4);
          if (d > rad - hh * 1.1) continue;
          const y = Math.round(cy + dy);
          if (b.get(x + dx, y, z + dz) === B.Air) b.set(x + dx, y, z + dz, B.BlossomLeaves);
        }
  });
}

function bambooGrove(b: Builder, cx: number, cz: number, stalks: number, seed: number, keepClear?: (x: number, z: number) => boolean): void {
  b.structure(b.numbered('Bamboo Grove'), () => {
    for (let i = 0; i < stalks; i++) {
      const x = cx + Math.round((hash(i, seed, 21) - 0.5) * 7);
      const z = cz + Math.round((hash(seed, i, 22) - 0.5) * 7);
      if (b.get(x, GROUND_Y, z) !== B.Grass || b.get(x, FEET, z) !== B.Air || keepClear?.(x, z)) continue;
      const height = 6 + Math.floor(hash(x, z, seed) * 5);
      let top = FEET;
      for (; top < FEET + height; top++) {
        if (b.get(x, top, z) !== B.Air) break; // never grow through an eave
        b.set(x, top, z, B.Bamboo);
      }
      if (b.get(x, top, z) === B.Air) b.set(x, top, z, B.BambooLeaves);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        for (let k = 1; k <= 2; k++) {
          if (hash(x + dx * k, z + dz * k, seed + k) < 0.3) continue;
          const y = top - k - (dx !== 0 ? 0 : 1);
          if (b.get(x + dx, y, z + dz) === B.Air) b.set(x + dx, y, z + dz, B.BambooLeaves);
        }
      }
    }
  });
}

function boulder(b: Builder, x: number, z: number, seed: number): void {
  b.structure(b.numbered("Scholar's Rock"), () => {
    for (let dy = 0; dy <= 2; dy++)
      for (let dz = -1; dz <= 1; dz++)
        for (let dx = -1; dx <= 1; dx++) {
          if (Math.abs(dx) + Math.abs(dz) + dy * 1.2 > 1.6 + hash(x + dx, z + dz + dy, seed) * 1.4) continue;
          if (b.get(x + dx, FEET + dy, z + dz) === B.Air) b.set(x + dx, FEET + dy, z + dz, hash(x + dx, z + dz, seed + dy) < 0.3 ? B.CobbleMossy : B.Stone);
        }
  });
}

/** Free-standing wall section, 2 thick: stone footing, plaster, dark band, walkable slate cap. */
function courtyardWall(b: Builder, name: string, r: Rect, height: number, opening?: Rect, roofedGate = false): void {
  b.structure(name, () => {
    const alongX = r.x1 - r.x0 >= r.z1 - r.z0;
    const top = FEET + height - 1;
    for (let z = r.z0; z <= r.z1; z++)
      for (let x = r.x0; x <= r.x1; x++) {
        const t = alongX ? x - r.x0 : z - r.z0;
        const len = alongX ? r.x1 - r.x0 + 1 : r.z1 - r.z0 + 1;
        const pillar = Math.min(t, len - 1 - t) % 6 === 0 || Math.min(t, len - 1 - t) === 1;
        for (let y = FEET; y <= top; y++) {
          let id: B = B.PlasterWarm;
          if (y === top) id = B.RoofSlate;
          else if (y === FEET) id = hash(x, z, 9) < 0.25 ? B.Cobble : B.Stone;
          else if (pillar) id = B.Vermilion;
          else if (y === top - 1) id = B.WoodDark;
          if (opening && inRect(opening, x, z) && y < top - 1) id = B.Air;
          else if (opening && inRect(grow(opening, 1), x, z) && !inRect(opening, x, z) && y < top) id = B.Vermilion;
          else if (opening && inRect(opening, x, z) && y === top - 1) id = B.GoldTrim;
          b.set(x, y, z, id);
        }
      }
    if (opening && roofedGate) {
      // Little gatehouse roof straddling the wall, with lanterns on the approach side.
      const g: Rect = alongX
        ? { x0: opening.x0 - 2, z0: r.z0 - 2, x1: opening.x1 + 2, z1: r.z1 + 2 }
        : { x0: r.x0 - 2, z0: opening.z0 - 2, x1: r.x1 + 2, z1: opening.z1 + 2 };
      roofTier(b, g, null, top + 1, true);
      const inner = grow(g, -1);
      for (let z = inner.z0; z <= inner.z1; z++) for (let x = inner.x0; x <= inner.x1; x++) b.set(x, top + 2, z, B.RoofRidge);
    }
  });
}

/** Shallow stream (water over a sand bed with mossy banks) for x in [xFrom, xTo]. */
function carveStream(b: Builder, xFrom: number, xTo: number): void {
  for (let x = xFrom; x <= xTo; x++) {
    const zc = streamZ(x);
    const culvert = x >= 38 && x <= 43; // the west street crosses on a stone slab
    for (let z = zc - 1; z <= zc + 3; z++) {
      const bank = z === zc - 1 || z === zc + 3;
      if (bank) {
        if (b.get(x, GROUND_Y, z) === B.Grass) b.set(x, GROUND_Y, z, hash(x, z, 33) < 0.25 ? B.CobbleMossy : B.Sand);
      } else if (!culvert && b.get(x, GROUND_Y, z) !== B.Water) {
        b.set(x, GROUND_Y, z, B.Water);
        b.set(x, GROUND_Y - 1, z, B.Sand);
      }
    }
  }
}

// ============================================================================ town

export interface TownBuildOptions {
  /** Carve the stream starting at this LOCAL x (the region extends it to the map edge). */
  streamFromX?: number;
  /** Extra structures built after the legacy buildings and before the greenery (which skips occupied cells). */
  beforeGreenery?: (b: Builder) => void;
  /** LOCAL cells the greenery must leave empty (new lanes / yards the region adds). */
  keepClear?: (x: number, z: number) => boolean;
  /** Extra voxels inside the Crane Watchtower, part of its prefab (the region's jail cell). */
  watchtowerInterior?: (b: Builder) => void;
}

/** The legacy 128 x 128 town at the world origin (kept byte-for-byte for the original tests). */
export function generateTown(world: VoxelWorld, prefabs: IPrefabRegistry): TownLandmarks {
  const b = new Builder(world, prefabs);
  layGround(b);
  const landmarks = buildTown(b, {});

  // ---------------------------------------------------------------- ground tiles (registered last)
  const tileNames = [
    ['Watchtower Hill', 'Crane Yard', 'Pavilion Court', 'Scripture Garden'],
    ['Inn Lane', 'North Street', 'Plaza Approach', 'Dojo Approach'],
    ['Teahouse Lane', 'West Plaza Road', 'East Plaza Road', 'Pond Bank'],
    ['Shrine Grove', 'Bamboo Path', 'South Gate Road', 'Pine Shore'],
  ];
  const tx = world.sizeX / 4, tz = world.sizeZ / 4;
  for (let j = 0; j < 4; j++)
    for (let i = 0; i < 4; i++)
      prefabs.register(
        `${tileNames[j][i]} Ground`,
        { x: Math.floor(i * tx), y: 1, z: Math.floor(j * tz) },
        { x: Math.floor((i + 1) * tx) - 1, y: GROUND_Y, z: Math.floor((j + 1) * tz) - 1 },
        'ground',
      );
  return landmarks;
}

/**
 * Build the town's structures and greenery through `b` (which may carry an origin offset).
 * The ground must already exist. Registers 'Plaza Stones' / 'Dojo Foundations' but NOT the
 * big ground tiles — the caller owns those.
 */
export function buildTown(b: Builder, opts: TownBuildOptions): TownLandmarks {

  // ---------------------------------------------------------------- water first (digs into the ground)
  b.structure('Lotus Pond', () => {
    for (let z = POND_CZ - 13; z <= POND_CZ + 13; z++)
      for (let x = POND_CX - 16; x <= POND_CX + 16; x++) {
        const nx = (x - POND_CX) / POND_RX, nz = (z - POND_CZ) / POND_RZ;
        const d = nx * nx + nz * nz + (hash(x >> 1, z >> 1, 31) - 0.5) * 0.16;
        if (d < 1) {
          b.set(x, GROUND_Y, z, B.Water);
          if (d < 0.42) {
            b.set(x, GROUND_Y - 1, z, B.Water);
            b.set(x, GROUND_Y - 2, z, B.Sand);
          } else {
            b.set(x, GROUND_Y - 1, z, B.Sand);
          }
        } else if (d < 1.32 && b.get(x, GROUND_Y, z) === B.Grass) {
          b.set(x, GROUND_Y, z, hash(x, z, 32) < 0.2 ? B.CobbleMossy : B.Sand);
        }
      }
    // Gazebo island + stepping stones from the north shore.
    for (let dz = -3; dz <= 3; dz++)
      for (let dx = -3; dx <= 3; dx++) {
        if (Math.abs(dx) + Math.abs(dz) > 5) continue;
        b.fill(POND_CX + dx, GROUND_Y - 2, POND_CZ + dz, POND_CX + dx, GROUND_Y, POND_CZ + dz, B.Stone);
      }
    for (let z = POND_CZ - 12; z < POND_CZ - 3; z += 2) b.fill(POND_CX, GROUND_Y - 1, z, POND_CX, GROUND_Y, z, B.PlazaTile);
    // The stream's mouth lies inside the pond's bounds, so it belongs to the pond prefab.
    carveStream(b, POND_CX - 16, 92);
  });

  b.structure('Spirit Stream', () => carveStream(b, opts.streamFromX ?? 1, POND_CX - 17));

  // ---------------------------------------------------------------- pavilions
  const jade = buildPavilion(b, {
    name: 'Jade Cloud Pavilion',
    rect: { x0: 52, z0: 20, x1: 76, z1: 40 },
    storeys: 3, inset: 2, door: 'S', doorHalf: 1,
    wall: B.Plaster, post: B.Vermilion, bay: 4, overhang: 2,
    midEaves: true, maxRoofLayers: 3, lanternStoreys: [0, 1, 2], finial: 'ridge', stairs: true,
  });
  buildPavilion(b, {
    name: 'Crane Watchtower',
    rect: { x0: 26, z0: 6, x1: 44, z1: 24 },
    storeys: 5, inset: 1, door: 'S', doorHalf: 1,
    wall: B.PlasterWarm, post: B.WoodDark, bay: 4, overhang: 2,
    midEaves: true, maxRoofLayers: 3, lanternStoreys: [0, 2, 4], finial: 'spire', stairs: true,
    interior: opts.watchtowerInterior,
  });
  const inn = buildPavilion(b, {
    name: 'Drunken Crane Inn',
    rect: { x0: 8, z0: 34, x1: 36, z1: 50 },
    storeys: 2, inset: 0, door: 'E', doorHalf: 1,
    wall: B.PlasterWarm, post: B.WoodDark, bay: 4, overhang: 2,
    midEaves: false, maxRoofLayers: 3, lanternStoreys: [1], finial: 'ridge', stairs: true,
  });
  buildPavilion(b, {
    name: 'Plum Blossom Teahouse',
    rect: { x0: 16, z0: 62, x1: 36, z1: 78 },
    storeys: 2, inset: 1, door: 'E', doorHalf: 1,
    wall: B.Plaster, post: B.Vermilion, bay: 4, overhang: 2,
    midEaves: true, maxRoofLayers: 3, lanternStoreys: [0, 1], finial: 'ridge', stairs: true,
  });
  buildPavilion(b, {
    name: 'Moonlit Scripture Hall',
    rect: { x0: 84, z0: 14, x1: 104, z1: 30 },
    storeys: 2, inset: 0, door: 'S', doorHalf: 1,
    wall: B.Plaster, post: B.WoodDark, bay: 4, overhang: 2,
    midEaves: false, maxRoofLayers: 4, lanternStoreys: [1], finial: 'ridge', stairs: true,
  });

  // ---------------------------------------------------------------- dojo training courtyard
  const D = DOJO;
  const WALL_H = 6;
  const gate: Rect = { x0: D.x0, z0: 53, x1: D.x0 + 1, z1: 57 };
  courtyardWall(b, 'Dojo West Wall', { x0: D.x0, z0: D.z0, x1: D.x0 + 1, z1: D.z1 }, WALL_H, gate, true);
  courtyardWall(b, 'Dojo North Wall', { x0: D.x0 + 2, z0: D.z0, x1: D.x1 - 2, z1: D.z0 + 1 }, WALL_H);
  courtyardWall(b, 'Dojo South Wall', { x0: D.x0 + 2, z0: D.z1 - 1, x1: D.x1 - 2, z1: D.z1 }, WALL_H);
  courtyardWall(b, 'Dojo East Wall', { x0: D.x1 - 1, z0: D.z0, x1: D.x1, z1: D.z1 }, WALL_H);

  const dojoIn: Rect = { x0: D.x0 + 2, z0: D.z0 + 2, x1: D.x1 - 2, z1: D.z1 - 2 };
  const dcx = 105, dcz = 55;
  b.structure('Dojo Training Floor', () => {
    for (let z = dojoIn.z0; z <= dojoIn.z1; z++)
      for (let x = dojoIn.x0; x <= dojoIn.x1; x++) {
        const edge = Math.min(x - dojoIn.x0, dojoIn.x1 - x, z - dojoIn.z0, dojoIn.z1 - z);
        const r = Math.hypot(x - dcx, z - dcz);
        let id: B = B.Sand;
        if (edge < 2) id = edge === 0 ? B.Cobble : B.PlazaTile;
        else if (r < 1.6) id = B.Stone;
        else if (r >= 5.6 && r < 6.7) id = B.PlazaTile;
        else if ((x === dcx || z === dcz) && r < 5.6) id = B.PlazaTile;
        b.set(x, GROUND_Y, z, id);
      }
    // The gate threshold.
    for (let z = gate.z0; z <= gate.z1; z++) for (let x = gate.x0; x <= gate.x1; x++) b.set(x, GROUND_Y, z, B.PlazaTile);
    b.fill(dojoIn.x0, GROUND_Y - 1, dojoIn.z0, dojoIn.x1, GROUND_Y - 1, dojoIn.z1, B.Dirt);
  });

  // Low cover walls + pillars, kept off the east-west and north-south centre lines so the
  // masters keep clear line of sight across the courtyard.
  const covers: Rect[] = [
    { x0: 96, z0: 50, x1: 99, z1: 50 },
    { x0: 96, z0: 60, x1: 99, z1: 60 },
    { x0: 111, z0: 49, x1: 113, z1: 49 },
    { x0: 111, z0: 61, x1: 113, z1: 61 },
  ];
  for (const c of covers) {
    b.structure(b.numbered('Dojo Cover Wall'), () => {
      for (let x = c.x0; x <= c.x1; x++) {
        b.set(x, FEET, c.z0, hash(x, c.z0, 41) < 0.3 ? B.CobbleMossy : B.Cobble);
        b.set(x, FEET + 1, c.z0, B.Stone);
      }
    });
  }
  for (const [px, pz] of [[101, 49], [101, 61], [108, 64]] as const) {
    b.structure(b.numbered('Dojo Stone Pillar'), () => {
      b.fill(px, FEET, pz, px + 1, FEET + 3, pz + 1, B.Stone);
      b.fill(px, FEET + 4, pz, px + 1, FEET + 4, pz + 1, B.RoofSlate);
      b.set(px, FEET + 2, pz, B.Cobble);
      b.set(px + 1, FEET + 1, pz + 1, B.CobbleMossy);
    });
  }
  for (const px of [95, 99, 103]) {
    b.structure(b.numbered('Training Dummy'), () => {
      const pz = dojoIn.z1 - 2;
      b.fill(px, FEET, pz, px, FEET + 2, pz, B.TrainingPost);
      b.set(px - 1, FEET + 1, pz, B.TrainingPost);
      b.set(px + 1, FEET + 1, pz, B.TrainingPost);
      b.set(px, FEET + 3, pz, B.WoodDark);
    });
  }
  b.structure('Dojo Spirit Lanterns', () => {
    for (const [lx, lz] of [[dojoIn.x0 + 1, dojoIn.z0 + 1], [dojoIn.x1 - 1, dojoIn.z0 + 1], [dojoIn.x0 + 1, dojoIn.z1 - 1], [dojoIn.x1 - 1, dojoIn.z1 - 1]] as const) {
      lanternPost(b, lx, lz, B.SpiritLantern);
    }
    lanternPost(b, dcx, dojoIn.z0 + 1);
    lanternPost(b, dojoIn.x1 - 1, dcz - 5);
    lanternPost(b, dojoIn.x1 - 1, dcz + 5);
    lanternPost(b, 112, dojoIn.z1 - 1);
  });

  // ---------------------------------------------------------------- plaza dressing
  b.structure('Plaza Spirit Beacon', () => {
    b.fill(PLAZA_CX - 1, FEET, PLAZA_CZ - 1, PLAZA_CX + 1, FEET, PLAZA_CZ + 1, B.Stone);
    b.set(PLAZA_CX, FEET + 1, PLAZA_CZ, B.Cobble);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) b.set(PLAZA_CX + dx, FEET + 1, PLAZA_CZ + dz, B.GoldTrim);
    b.set(PLAZA_CX, FEET + 2, PLAZA_CZ, B.SpiritLantern);
    b.set(PLAZA_CX, FEET + 3, PLAZA_CZ, B.RoofRidge);
  });

  const plazaPosts: [number, number][] = [];
  for (let z = PLAZA.z0 + 2; z <= PLAZA.z1 - 2; z += 8) {
    plazaPosts.push([PLAZA.x0 + 1, z], [PLAZA.x1 - 1, z]);
  }
  for (let x = PLAZA.x0 + 9; x <= PLAZA.x1 - 9; x += 8) {
    if (Math.abs(x - PLAZA_CX) < 5) continue;
    plazaPosts.push([x, PLAZA.z0 + 1], [x, PLAZA.z1 - 1]);
  }
  b.structure('Plaza Lanterns', () => {
    for (const [x, z] of plazaPosts) lanternPost(b, x, z);
  });
  b.structure('Street Lanterns', () => {
    for (const [x, z] of [[60, 107], [68, 107], [60, 119], [68, 119], [37, 56], [37, 84], [44, 104], [84, 38], [44, 36], [10, 54], [46, 112]] as const) {
      if (b.get(x, FEET, z) === B.Air) lanternPost(b, x, z);
    }
  });

  // ---------------------------------------------------------------- gates + bridge
  paifang(b, 'South Gate', 64, 114, true, 5, 8);
  paifang(b, 'East Paifang', 87, 83, true, 3, 7);
  paifang(b, 'Plaza North Arch', 64, 49, true, 4, 7);

  b.structure('Moon Bridge', () => {
    const z0 = 92, z1 = 102;
    const deck = [0, 0, 1, 1, 2, 2, 2, 1, 1, 0, 0];
    for (let z = z0; z <= z1; z++) {
      const dy = FEET + deck[z - z0];
      const abut = z <= z0 + 2 || z >= z1 - 2;
      for (let x = 61; x <= 67; x++) {
        const rail = x === 61 || x === 67;
        b.set(x, dy, z, rail ? B.Stone : B.WoodPlank);
        if (abut) for (let y = FEET; y < dy; y++) b.set(x, y, z, B.Stone);
        else if (deck[z - z0] === 2) b.set(x, dy - 1, z, rail ? B.Stone : B.Air);
        if (rail) {
          b.set(x, dy + 1, z, B.Vermilion);
          if (z === z0 || z === z1 || z === (z0 + z1) >> 1) {
            b.set(x, dy + 2, z, B.Vermilion);
            b.set(x, dy + 3, z, z === (z0 + z1) >> 1 ? B.GoldTrim : B.Lantern);
          }
        }
      }
    }
  });

  b.structure('Lotus Gazebo', () => {
    const gx = POND_CX, gz = POND_CZ;
    b.fill(gx - 2, FEET, gz - 2, gx + 2, FEET, gz + 2, B.WoodPlank);
    for (const [dx, dz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]] as const) b.fill(gx + dx, FEET + 1, gz + dz, gx + dx, FEET + 4, gz + dz, B.Vermilion);
    roofTier(b, { x0: gx - 4, z0: gz - 4, x1: gx + 4, z1: gz + 4 }, null, FEET + 5, true);
    b.fill(gx - 2, FEET + 6, gz - 2, gx + 2, FEET + 6, gz + 2, B.RoofSlate);
    b.fill(gx - 1, FEET + 7, gz - 1, gx + 1, FEET + 7, gz + 1, B.RoofRidge);
    b.set(gx, FEET + 8, gz, B.GoldTrim);
    b.set(gx, FEET + 4, gz, B.Lantern);
  });

  b.structure('Spirit Spring Shrine', () => {
    const sx = 20, sz = 110;
    b.fill(sx - 4, FEET, sz - 4, sx + 4, FEET, sz + 4, B.Stone);
    for (const [dx, dz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]] as const) b.fill(sx + dx, FEET + 1, sz + dz, sx + dx, FEET + 4, sz + dz, B.Vermilion);
    roofTier(b, { x0: sx - 5, z0: sz - 5, x1: sx + 5, z1: sz + 5 }, null, FEET + 5, true, B.SpiritLantern);
    b.fill(sx - 3, FEET + 6, sz - 3, sx + 3, FEET + 6, sz + 3, B.RoofSlate);
    b.fill(sx - 1, FEET + 7, sz - 1, sx + 1, FEET + 7, sz + 1, B.RoofRidge);
    b.set(sx, FEET + 8, sz, B.GoldTrim);
    b.fill(sx - 1, FEET + 1, sz - 1, sx + 1, FEET + 1, sz + 1, B.Cobble);
    b.set(sx, FEET + 2, sz, B.GoldTrim);
    b.set(sx, FEET + 3, sz, B.SpiritLantern);
    // Back wall (west) so the shrine reads as a little building.
    b.fill(sx - 3, FEET + 1, sz - 2, sx - 3, FEET + 4, sz + 2, B.Plaster);
    b.fill(sx - 3, FEET + 4, sz - 2, sx - 3, FEET + 4, sz + 2, B.WoodDark);
  });

  opts.beforeGreenery?.(b);

  // ---------------------------------------------------------------- greenery
  const canPlant = (x: number, z: number, clear = 2): boolean => {
    if (opts.keepClear?.(x, z)) return false;
    for (let dz = -clear; dz <= clear; dz++)
      for (let dx = -clear; dx <= clear; dx++) {
        if (b.get(x + dx, FEET, z + dz) !== B.Air) return false;
        if (Math.abs(dx) <= 1 && Math.abs(dz) <= 1 && b.get(x + dx, GROUND_Y, z + dz) !== B.Grass) return false;
      }
    return true;
  };

  const blossoms: [number, number][] = [[47, 30], [80, 38], [50, 93], [76, 93], [9, 58]];
  blossoms.forEach(([x, z], i) => {
    if (canPlant(x, z)) blossomTree(b, x, z, 50 + i);
  });

  const pines: [number, number][] = [
    [8, 10], [18, 16], [112, 10], [120, 22], [110, 34], [6, 28], [8, 70], [6, 88], [10, 120], [34, 118],
    [50, 108], [78, 104], [116, 110], [108, 110], [120, 100], [118, 118], [120, 76], [76, 120], [50, 12], [70, 10],
    [122, 38], [46, 118], [84, 118], [16, 24],
  ];
  pines.forEach(([x, z], i) => {
    if (canPlant(x, z)) pine(b, x, z, 60 + i);
  });

  const groves: [number, number, number][] = [
    [30, 104, 12], [52, 118, 10], [74, 110, 9], [8, 100, 10], [100, 118, 9], [116, 88, 8], [2, 40, 8], [20, 8, 9], [60, 12, 8], [112, 28, 8],
  ];
  groves.forEach(([x, z, n], i) => bambooGrove(b, x, z, n, 70 + i, opts.keepClear));

  const rocks: [number, number][] = [[88, 98], [118, 94], [48, 102], [26, 96], [78, 14], [14, 78]];
  rocks.forEach(([x, z], i) => {
    if (canPlant(x, z, 1)) boulder(b, x, z, 90 + i);
  });

  // ---------------------------------------------------------------- paved ground (registered before the caller's tiles)
  b.registerBox('Plaza Stones', PLAZA.x0, 1, PLAZA.z0, PLAZA.x1, GROUND_Y, PLAZA.z1, 'ground');
  b.registerBox('Dojo Foundations', DOJO.x0, 1, DOJO.z0, DOJO.x1, GROUND_Y, DOJO.z1, 'ground');

  // ---------------------------------------------------------------- landmarks
  const ox = b.ox, oz = b.oz;
  const feetAt = (x: number, z: number): Vector3 => new Vector3(x + ox + 0.5, b.surfaceY(x, z), z + oz + 0.5);
  const innTop = inn.topRect;
  return {
    spawn: feetAt(PLAZA_CX, 80),
    spawnYaw: 0, // looking north (-Z) across the plaza at the Jade Cloud Pavilion
    plazaCenter: new Vector3(PLAZA_CX + ox + 0.5, FEET, PLAZA_CZ + oz + 4.5),
    dojoCenter: feetAt(dcx, dcz),
    dojoHalf: { x: (DOJO.x1 - DOJO.x0 + 1) / 2, z: (DOJO.z1 - DOJO.z0 + 1) / 2 },
    orbSpot: feetAt(dcx, dcz + 1),
    fireMasterSpot: feetAt(115, dcz),
    skyMasterSpot: feetAt(dcx, 47),
    overviewEye: new Vector3(112.5 + ox, 46, 119.5 + oz),
    rooftopSpot: feetAt(innTop.x0 + 3, innTop.z0 + 1),
    mainPavilionCenter: jade.center.clone().add(new Vector3(ox, 0, oz)),
  };
}
