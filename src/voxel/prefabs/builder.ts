/**
 * Blueprint authoring kit: boxes, framed plaster walls, curved Xianxia roofs, rock-lined rooms.
 * Pure logic. Everything is written in local blueprint space (see schema.ts).
 */
import { BlockId as B } from '../blocks';
import {
  BlueprintGrid,
  CarveAir,
  FOOTPRINTS,
  Unchanged,
  socketColumn,
  type FootprintId,
  type GridCell,
  type LocalCell,
  type MaterialCost,
  type PrefabBlueprint,
  type PrefabCategory,
  type PrefabFixture,
  type PrefabPlacement,
  type PrefabSocket,
  type PrefabSpot,
} from './schema';

export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export const rect = (x0: number, z0: number, x1: number, z1: number): Rect => ({ x0, z0, x1, z1 });
export const grow = (r: Rect, n: number): Rect => ({ x0: r.x0 - n, z0: r.z0 - n, x1: r.x1 + n, z1: r.z1 + n });
const onEdge = (r: Rect, x: number, z: number): boolean => x === r.x0 || x === r.x1 || z === r.z0 || z === r.z1;

/** Deterministic 0..1 hash (weathering, rough rock). */
export function hash(x: number, y: number, z: number, seed = 0): number {
  let h = (Math.imul(x, 374761393) + Math.imul(z, 668265263) + Math.imul(y, 1440662683) + Math.imul(seed, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** A block, or a function choosing one per voxel. */
export type Paint = GridCell | ((x: number, y: number, z: number) => GridCell);

/** Mostly `main`, with `share` of `accent` mixed in. */
export const mix = (main: B, accent: B, share: number, seed = 0): Paint => (x, y, z) => (hash(x, y, z, seed) < share ? accent : main);
export const RUBBLE: Paint = (x, y, z) => {
  const h = hash(x, y, z, 5);
  return h < 0.18 ? B.CobbleMossy : h < 0.5 ? B.Cobble : B.Stone;
};
export const DRESSED: Paint = mix(B.Stone, B.Cobble, 0.2, 3);
export const ROCK: Paint = mix(B.CaveStone, B.Stone, 0.3, 7);

// ============================================================================ walls / roofs

export interface WallStyle {
  corner: B;
  post: B;
  /** Posts every `bay` voxels, counted from both ends so facades stay symmetric. */
  bay: number;
  fill: Paint;
  /** Bottom course(s). */
  base: Paint;
  baseRows?: number;
  /** Top course. */
  beam: B;
  /** Rows (1 = bottom) with windows; omit for blank walls. */
  windowRows?: readonly number[];
  window?: B;
  /** Window voxels sit this close (or closer) to the middle of a bay. 0 = one voxel wide. Default fills the bay. */
  windowHalf?: number;
}

export interface RoofOptions {
  /** Height gained at each step inward from the eave, e.g. [0, 1, 0, 1, 1]; the last value repeats. */
  rise: readonly number[];
  /** Stop climbing after this many steps (a flat deck for an upper storey to sit on). */
  maxSteps?: number;
  /** Cells inside are left alone: the upper storey rises through here. */
  hole?: Rect;
  /** How far the corners sweep up. 0 = straight eaves. Default 2. */
  horn?: number;
  /** Hang a light under each corner. */
  lantern?: B | null;
  /** Ridge beam with gold-tipped horns along the top. Default true when there is no hole. */
  ridge?: boolean;
  tile?: B;
  trim?: B;
  tip?: B;
}

export class BlueprintBuilder {
  readonly grid: BlueprintGrid;
  readonly spots: PrefabSpot[] = [];
  readonly fixtures: PrefabFixture[] = [];

  constructor(readonly w: number, readonly h: number, readonly d: number) {
    this.grid = new BlueprintGrid(w, h, d);
  }

  // ---------------------------------------------------------------- primitives

  set(x: number, y: number, z: number, paint: Paint): void {
    this.grid.set(x, y, z, typeof paint === 'function' ? paint(x, y, z) : paint);
  }

  get(x: number, y: number, z: number): GridCell {
    return this.grid.get(x, y, z);
  }

  fill(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, paint: Paint): void {
    for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++)
      for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z++)
        for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) this.set(x, y, z, paint);
  }

  slab(r: Rect, y: number, paint: Paint): void {
    this.fill(r.x0, y, r.z0, r.x1, y, r.z1, paint);
  }

  ring(r: Rect, y: number, paint: Paint): void {
    for (let z = r.z0; z <= r.z1; z++) for (let x = r.x0; x <= r.x1; x++) if (onEdge(r, x, z)) this.set(x, y, z, paint);
  }

  /** Room air: must be empty in the world, in rock and on the surface alike. */
  carve(r: Rect, y0: number, y1: number): void {
    this.fill(r.x0, y0, r.z0, r.x1, y1, r.z1, CarveAir);
  }

  column(x: number, z: number, y0: number, y1: number, paint: Paint): void {
    this.fill(x, y0, z, x, y1, z, paint);
  }

  /** Same call at (x, z) and its mirror image across the X middle. */
  mirrorX(fn: (mx: (x: number) => number) => void): void {
    fn((x) => x);
    fn((x) => this.w - 1 - x);
  }

  spot(name: string, x: number, y: number, z: number, access: PrefabSpot['access'] = 'open'): void {
    this.spots.push({ name, x, y, z, access });
  }

  fixture(name: string, min: LocalCell, max: LocalCell): void {
    this.fixtures.push({ name, min, max });
  }

  // ---------------------------------------------------------------- walls

  /** Framed wall ring around `r`, rows y0..y1, with the room inside carved empty. */
  walls(r: Rect, y0: number, y1: number, s: WallStyle): void {
    this.carve(grow(r, -1), y0, y1);
    const lenX = r.x1 - r.x0 + 1, lenZ = r.z1 - r.z0 + 1;
    for (let y = y0; y <= y1; y++) {
      for (let x = r.x0; x <= r.x1; x++) {
        for (const z of [r.z0, r.z1]) this.wallVoxel(x, y, z, x - r.x0, lenX, y - y0 + 1, y1 - y0 + 1, s);
      }
      for (let z = r.z0 + 1; z < r.z1; z++) {
        for (const x of [r.x0, r.x1]) this.wallVoxel(x, y, z, z - r.z0, lenZ, y - y0 + 1, y1 - y0 + 1, s);
      }
    }
  }

  private wallVoxel(x: number, y: number, z: number, t: number, len: number, row: number, rows: number, s: WallStyle): void {
    const e = Math.min(t, len - 1 - t);
    let paint: Paint = s.fill;
    if (e === 0) paint = s.corner;
    else if (row === rows) paint = s.beam;
    else if (e % s.bay === 0) paint = s.post;
    else if (row <= (s.baseRows ?? 1)) paint = s.base;
    else if (s.windowRows?.includes(row)) {
      // The middle bay can be wider or narrower than the rest; centre its window on its own middle.
      const lastPost = Math.floor((len - 1) / 2 / s.bay) * s.bay;
      const mid = e > lastPost ? (len - 1) / 2 : Math.floor(e / s.bay) * s.bay + s.bay / 2;
      if (s.windowHalf === undefined || Math.abs(e - mid) <= s.windowHalf + 0.5 * (mid % 1 ? 1 : 0)) paint = s.window ?? B.PaperScreen;
    }
    this.set(x, y, z, paint);
  }

  /**
   * Cut a 3-wide, 4-high doorway in a wall. (x, z) is the middle voxel; `out` points outdoors.
   * Dark jambs and lintel, a gold plaque above, lanterns on brackets either side.
   */
  doorway(x: number, y: number, z: number, out: 'N' | 'S' | 'E' | 'W', opts: { lantern?: B | null; plaque?: boolean; jamb?: B; lintel?: boolean } = {}): void {
    const alongX = out === 'N' || out === 'S';
    const o = out === 'S' || out === 'E' ? 1 : -1;
    const put = (t: number, h: number, d: number, p: Paint) => (alongX ? this.set(x + t, y + h, z + d * o, p) : this.set(x + d * o, y + h, z + t, p));
    const jamb = opts.jamb ?? B.WoodDark;
    for (let h = 0; h < 4; h++) {
      for (let t = -1; t <= 1; t++) put(t, h, 0, CarveAir);
      put(-2, h, 0, jamb);
      put(2, h, 0, jamb);
    }
    if (opts.lintel !== false) for (let t = -2; t <= 2; t++) put(t, 4, 0, t === 0 && opts.plaque !== false ? B.GoldTrim : jamb);
    const lantern = opts.lantern === undefined ? B.Lantern : opts.lantern;
    if (lantern !== null) {
      put(-2, 2, 1, lantern);
      put(2, 2, 1, lantern);
    }
  }

  // ---------------------------------------------------------------- roofs

  /**
   * Curved hip roof over `r` with its eave at height `y`: shallow at the eaves, steeper toward
   * the ridge, corners swept up into gold-tipped horns. Returns the y of the highest tile.
   */
  roof(r: Rect, y: number, o: RoofOptions): number {
    const tile = o.tile ?? B.RoofSlate, trim = o.trim ?? B.RoofRidge, tip = o.tip ?? B.GoldTrim;
    const half = Math.floor(Math.min(r.x1 - r.x0, r.z1 - r.z0) / 2);
    const last = Math.min(half, o.maxSteps ?? half);
    const heights = [0];
    for (let i = 1; i <= last; i++) heights.push(heights[i - 1] + o.rise[Math.min(i - 1, o.rise.length - 1)]);
    const inHole = (x: number, z: number) => !!o.hole && x >= o.hole.x0 && x <= o.hole.x1 && z >= o.hole.z0 && z <= o.hole.z1;
    for (let z = r.z0; z <= r.z1; z++) {
      for (let x = r.x0; x <= r.x1; x++) {
        if (inHole(x, z)) continue;
        const ax = Math.min(x - r.x0, r.x1 - x), az = Math.min(z - r.z0, r.z1 - z);
        const e = Math.min(ax, az), k = Math.min(e, last);
        const id = e === 0 || (ax === az && e <= last) ? trim : tile;
        // Fill down to the previous step so the shell stays watertight.
        for (let h = k > 0 ? heights[k - 1] : 0; h <= heights[k]; h++) this.set(x, y + h, z, id);
      }
    }
    // ---- upturned corners
    const horn = o.horn ?? 2;
    if (horn > 0) {
      const profile: number[] = [];
      for (let h = horn; h > 0; h--) profile.push(h, h);
      const room = Math.floor((Math.min(r.x1 - r.x0, r.z1 - r.z0) + 1) / 2) - 1;
      const reach = Math.min(profile.length, Math.max(1, room));
      for (const [cx, sx] of [[r.x0, 1], [r.x1, -1]] as const) {
        for (const [cz, sz] of [[r.z0, 1], [r.z1, -1]] as const) {
          for (let d = 0; d < reach; d++) {
            for (let h = 1; h <= profile[d]; h++) {
              this.set(cx + sx * d, y + h, cz, trim);
              this.set(cx, y + h, cz + sz * d, trim);
            }
          }
          this.set(cx, y + horn + 1, cz, tip);
          if (o.lantern) this.set(cx + sx, y - 1, cz + sz, o.lantern);
        }
      }
    }
    const top = y + heights[last];
    if (o.ridge ?? !o.hole) {
      const deck = grow(r, -last);
      const alongX = r.x1 - r.x0 >= r.z1 - r.z0;
      const cx = (deck.x0 + deck.x1) >> 1, cz = (deck.z0 + deck.z1) >> 1;
      const a0 = alongX ? deck.x0 : deck.z0, a1 = alongX ? deck.x1 : deck.z1;
      if (a1 > a0) {
        for (let a = a0; a <= a1; a++) {
          const x = alongX ? a : cx, z = alongX ? cz : a;
          this.set(x, top + 1, z, trim);
          if (a === a0 || a === a1) {
            this.set(x, top + 2, z, tip);
          }
        }
      } else {
        this.finial(cx, top + 1, cz);
      }
    }
    return top;
  }

  /** Carry a wall ring (top course at `y`) up to the underside of the roof above it. */
  meetRoof(r: Rect, y: number, paint: Paint = B.WoodDark): void {
    for (let z = r.z0; z <= r.z1; z++)
      for (let x = r.x0; x <= r.x1; x++) {
        if (!onEdge(r, x, z)) continue;
        let top = y + 1;
        while (top < this.h && !this.grid.isBlock(x, top, z)) top++;
        if (top < this.h) for (let k = y + 1; k < top; k++) this.set(x, k, z, paint);
      }
  }

  /** Gold spire crowned with a spirit lantern (4 tall). */
  finial(x: number, y: number, z: number, light: B = B.SpiritLantern): void {
    this.set(x, y, z, B.RoofRidge);
    this.set(x, y + 1, z, B.GoldTrim);
    this.set(x, y + 2, z, light);
    this.set(x, y + 3, z, B.GoldTrim);
  }

  /** Lantern hung from the block above y, on a dark cord down to `y`. */
  hang(x: number, yTop: number, y: number, z: number, light: B = B.Lantern): void {
    for (let k = yTop; k > y; k--) this.set(x, k, z, B.WoodDark);
    this.set(x, y, z, light);
  }

  lanternPost(x: number, y: number, z: number, light: B = B.Lantern): void {
    this.set(x, y, z, B.Stone);
    this.set(x, y + 1, z, B.WoodDark);
    this.set(x, y + 2, z, light);
    this.set(x, y + 3, z, B.RoofRidge);
  }

  // ---------------------------------------------------------------- underground

  /** Line every carved cell with rock (26 neighbours), leaving authored blocks and openings alone. */
  lineVoids(paint: Paint): void {
    const g = this.grid, todo: [number, number, number][] = [];
    g.forEach((x, y, z, cell) => {
      if (cell !== Unchanged) return;
      for (let dy = -1; dy <= 1; dy++)
        for (let dz = -1; dz <= 1; dz++)
          for (let dx = -1; dx <= 1; dx++)
            if (g.get(x + dx, y + dy, z + dz) === CarveAir) {
              todo.push([x, y, z]);
              return;
            }
    });
    for (const [x, y, z] of todo) this.set(x, y, z, paint);
  }

  // ---------------------------------------------------------------- finishing

  /** Exterior is what an outside flood reaches; any other untouched cell is a sealed void: carve it. */
  sealVoids(): void {
    const g = this.grid;
    const outside = new Uint8Array(g.cells.length);
    const stack: number[] = [];
    const visit = (x: number, y: number, z: number): void => {
      if (!g.inside(x, y, z)) return;
      const i = g.index(x, y, z);
      if (outside[i] || g.cells[i] !== Unchanged) return;
      outside[i] = 1;
      stack.push(x, y, z);
    };
    for (let y = 0; y < g.h; y++)
      for (let z = 0; z < g.d; z++)
        for (let x = 0; x < g.w; x++)
          if (x === 0 || z === 0 || x === g.w - 1 || z === g.d - 1 || y === g.h - 1) visit(x, y, z);
    while (stack.length) {
      const z = stack.pop()!, y = stack.pop()!, x = stack.pop()!;
      visit(x + 1, y, z); visit(x - 1, y, z);
      visit(x, y + 1, z); visit(x, y - 1, z);
      visit(x, y, z + 1); visit(x, y, z - 1);
    }
    for (let i = 0; i < outside.length; i++) if (!outside[i] && g.cells[i] === Unchanged) g.cells[i] = CarveAir;
  }
}

// ============================================================================ cost

const WOOD: ReadonlySet<number> = new Set([
  B.WoodDark, B.WoodPlank, B.Vermilion, B.PaperScreen, B.PineTrunk, B.Bamboo, B.TrainingPost, B.Thatch, B.Crate, B.Lantern,
]);
const IRON: ReadonlySet<number> = new Set([B.IronBlock, B.IronOre, B.GoldTrim]);
const FREE: ReadonlySet<number> = new Set([
  B.Water, B.Grass, B.Dirt, B.Sand, B.OvenGlow, B.BlossomLeaves, B.BambooLeaves, B.PineLeaves, B.WheatRipe, B.WheatGreen, B.WheatSprout, B.Sapling,
]);
/** Voxels one unit of material builds. Tuned so a cabin costs about a day of a woodcutter's work. */
const VOXELS_PER_UNIT = 12;

/** Bill of materials read off the finished voxels, so it can never drift from the building. */
export function measureCost(grid: BlueprintGrid): MaterialCost {
  let wood = 0, stone = 0, iron = 0;
  for (const c of grid.cells) {
    if (c >= CarveAir || FREE.has(c)) continue;
    if (WOOD.has(c)) wood++;
    else if (IRON.has(c)) iron++;
    else stone++;
  }
  return { wood: Math.ceil(wood / VOXELS_PER_UNIT), stone: Math.ceil(stone / VOXELS_PER_UNIT), iron: Math.ceil(iron / VOXELS_PER_UNIT) };
}

// ============================================================================ define

export interface BlueprintSpec {
  id: string;
  name: string;
  footprint: FootprintId;
  height: number;
  placement: PrefabPlacement;
  category: PrefabCategory;
  sockets: readonly PrefabSocket[];
  build(b: BlueprintBuilder): void;
}

/** Everything but `swappableWith`, which only the whole catalog can answer. */
export type DraftBlueprint = Omit<PrefabBlueprint, 'swappableWith'>;

export function defineBlueprint(spec: BlueprintSpec): DraftBlueprint {
  const f = FOOTPRINTS[spec.footprint];
  const b = new BlueprintBuilder(f.w, spec.height, f.d);
  spec.build(b);
  // Openings are part of the contract: always carved, whatever the author drew there.
  for (const s of spec.sockets) {
    const c = socketColumn(s, f.w, f.d);
    const alongX = s.side === 'N' || s.side === 'S';
    for (let h = 0; h < s.height; h++)
      for (let t = -1; t <= 1; t++) {
        const x = c.x + (alongX ? t : 0), z = c.z + (alongX ? 0 : t);
        if (b.grid.isBlock(x, s.y + h, z)) throw new Error(`${spec.id}: socket ${s.id} is blocked at ${x},${s.y + h},${z}`);
        b.set(x, s.y + h, z, CarveAir);
      }
  }
  b.sealVoids();
  return {
    id: spec.id,
    name: spec.name,
    footprint: spec.footprint,
    dims: { x: f.w, y: spec.height, z: f.d },
    placement: spec.placement,
    category: spec.category,
    sockets: spec.sockets,
    materialCost: measureCost(b.grid),
    spots: b.spots,
    fixtures: b.fixtures,
    grid: b.grid,
  };
}
