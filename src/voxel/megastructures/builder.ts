/**
 * Monumental authoring kit on top of the prefab `BlueprintBuilder`: tiled roofs with raised hips,
 * gables and swept corners, bracket courses, lattice facades, marble terraces and stairs.
 * Pure logic; everything is written in local blueprint space.
 */
import { BlockId as B } from '../blocks';
import { BlueprintBuilder, grow, measureCost, rect, type Paint, type Rect } from '../prefabs/builder';
import {
  CarveAir, Unchanged, socketColumn, type LocalCell, type PrefabCategory, type PrefabPlacement, type PrefabSocket, type SocketSide,
} from '../prefabs/schema';
import { getProp } from '../props/catalog';
import { hangingY, rotatedFootprint, type PropRotation } from '../props/placement';
import { megaFootprint, type MegaEntrance, type MegaHall, type MegaPropAnchor, type MegaStructure, type MegaStructureId } from './schema';

const onRing = (r: Rect, x: number, z: number): boolean => x === r.x0 || x === r.x1 || z === r.z0 || z === r.z1;
const inRect = (r: Rect, x: number, z: number): boolean => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

export interface GrandRoofOptions {
  /** Height gained at each step in from the eave; the last value repeats. Small first, then steeper: that is the curve. */
  rise: readonly number[];
  /** Hip-and-gable: the end slopes stop after this many steps and a gable wall goes up to the ridge. Omit for a full hip. */
  gable?: number;
  /** Stop climbing after this many steps (a skirt roof around an upper storey). */
  steps?: number;
  /** Left open: the storey above rises through here. */
  hole?: Rect;
  /** How far the corners sweep up. Default 3. */
  sweep?: number;
  /** Boarding on the underside, over this area only. */
  lining?: Rect;
  /** Which way the ridge runs. Default: along the longer side. */
  axis?: 'x' | 'z';
  /** Ornamented ridge beam ('small' for gates and pavilions). Default true when there is no hole. */
  ridge?: boolean | 'small';
  tile?: B;
  /** Every third course runs in this block, from eave to ridge. */
  rib?: B;
  trim?: B;
  /** The outermost course. Default: `trim`. */
  eave?: B;
  tip?: B;
  gablePaint?: Paint;
  /** Light hung under each corner. */
  lantern?: B | null;
}

export interface FacadeStyle {
  /** A column every `bay` voxels, counted from the middle of the wall so the door stays centred. */
  bay: number;
  /** Rows of solid panel under the windows. */
  dado?: number;
  /** False for solid panels. */
  windows?: boolean;
  column?: B;
  panel?: Paint;
}

export class MegaBuilder extends BlueprintBuilder {
  readonly entrances: MegaEntrance[] = [];
  readonly halls: MegaHall[] = [];
  readonly landings: LocalCell[] = [];
  readonly props: MegaPropAnchor[] = [];

  /** Set a block only where there is none yet and only inside the plot. */
  dab(x: number, y: number, z: number, paint: Paint): void {
    if (this.grid.inside(x, y, z) && !this.grid.isBlock(x, y, z)) this.set(x, y, z, paint);
  }

  // ---------------------------------------------------------------- contract

  entrance(id: string, side: SocketSide, x: number, y: number, z: number, width: number, height: number, depth = 1): void {
    this.entrances.push({ id, side, center: { x, y, z }, width, height, depth });
  }

  hall(name: string, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    this.halls.push({ name, min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 } });
  }

  /** A spot in the open air that a flyer can come down on. */
  landing(name: string, x: number, y: number, z: number): void {
    this.spot(name, x, y, z);
    this.landings.push({ x, y, z });
  }

  // ---------------------------------------------------------------- furniture

  /** Furniture by the middle of its footprint: 22.5 is the middle of column 22. */
  place(propId: string, cx: number, y: number, cz: number, rot: PropRotation = 0, extra: { variant?: string; tag?: string } = {}): void {
    const f = rotatedFootprint(getProp(propId), rot);
    this.props.push({ propId, x: cx - f.w / 2, y, z: cz - f.d / 2, rot, ...extra });
  }

  /** The same piece on both sides of the middle axis, turned to match. */
  placePair(propId: string, cx: number, y: number, cz: number, rot: PropRotation = 0, extra: { variant?: string; tag?: string } = {}): void {
    this.place(propId, cx, y, cz, rot, extra);
    this.place(propId, this.w - cx, y, cz, ((4 - rot) % 4) as PropRotation, extra);
  }

  /** Paper lantern on a cord: the cord hangs from the block at `yTop` and ends at `yCord`. */
  hangLantern(x: number, yTop: number, yCord: number, z: number): void {
    for (let y = yTop - 1; y >= yCord; y--) this.set(x, y, z, B.WoodDark);
    this.place('hanging_paper_lantern', x + 0.5, hangingY(getProp('hanging_paper_lantern'), yCord), z + 0.5);
  }

  // ---------------------------------------------------------------- masonry

  /** Solid platform with a dressed edge course on top. */
  terrace(r: Rect, y0: number, y1: number, face: Paint, top: Paint, edge: Paint = B.Plaster): void {
    for (let y = y0; y <= y1; y++) this.slab(r, y, y === y1 ? top : face);
    this.ring(r, y1, edge);
  }

  /** One-high rail with taller posts. `gap` leaves cells open (stairs, bridges). */
  balustrade(r: Rect, y: number, gap: (x: number, z: number) => boolean = () => false, rail: Paint = B.Plaster, cap: Paint = B.GoldTrim, every = 4): void {
    const mx = (r.x0 + r.x1) / 2, mz = (r.z0 + r.z1) / 2;
    for (let z = r.z0; z <= r.z1; z++) for (let x = r.x0; x <= r.x1; x++) {
      if (!onRing(r, x, z) || gap(x, z)) continue;
      this.dab(x, y, z, rail);
      const corner = (x === r.x0 || x === r.x1) && (z === r.z0 || z === r.z1);
      const t = z === r.z0 || z === r.z1 ? Math.abs(x - mx) : Math.abs(z - mz);
      if (corner || Math.floor(t) % every === 0) this.dab(x, y + 1, z, cap);
    }
  }

  /**
   * Straight flight climbing north, x0..x1 wide: the bottom step stands on row `z`, one voxel up and
   * one row north per step, solid down to `y0`. Marble cheeks either side.
   */
  stairsNorth(x0: number, x1: number, z: number, y0: number, count: number, paint: Paint = B.Stone, cheek: Paint | null = B.Plaster): void {
    for (let i = 0; i < count; i++) {
      this.fill(x0, y0, z - i, x1, y0 + i, z - i, paint);
      this.fill(x0, y0 + i + 1, z - i, x1, y0 + i + 5, z - i, CarveAir);
      if (cheek !== null) for (const x of [x0 - 1, x1 + 1]) this.fill(x, y0, z - i, x, y0 + i + 1, z - i, cheek);
    }
  }

  // ---------------------------------------------------------------- timber

  /** Round-looking column: stone foot, lacquered shaft, gilded collar. `size` 2 makes a giant order. */
  pillar(x: number, z: number, y0: number, y1: number, size: 1 | 2 = 1, shaft: Paint = B.Vermilion): void {
    const s = size - 1;
    this.fill(x, y0, z, x + s, y1, z + s, shaft);
    this.fill(x, y0, z, x + s, y0, z + s, B.Stone);
    this.fill(x, y1 - 1, z, x + s, y1 - 1, z + s, B.GoldTrim);
  }

  /**
   * Timber facade around `r`, rows y0..y1, and an empty room inside: columns, panels, lattice
   * windows, a gilded frieze and a beam. Doors are cut afterwards.
   */
  facade(r: Rect, y0: number, y1: number, s: FacadeStyle): void {
    this.carve(grow(r, -1), y0, y1);
    const rows = y1 - y0 + 1, dado = s.dado ?? 2;
    const mx = (r.x0 + r.x1) >> 1, mz = (r.z0 + r.z1) >> 1;
    const column = s.column ?? B.Vermilion, panel = s.panel ?? B.PlasterWarm;
    for (let z = r.z0; z <= r.z1; z++) for (let x = r.x0; x <= r.x1; x++) {
      if (!onRing(r, x, z)) continue;
      const alongX = z === r.z0 || z === r.z1;
      const corner = alongX && (x === r.x0 || x === r.x1);
      const t = Math.abs(alongX ? x - mx : z - mz);
      const u = (t + (s.bay >> 1)) % s.bay; // the middle of the wall is the middle of a bay
      for (let y = y0; y <= y1; y++) {
        const row = y - y0 + 1;
        let p: Paint;
        if (corner || u === 0) p = row === rows ? B.GoldTrim : column;
        else if (row === rows) p = B.WoodDark;
        else if (row === rows - 1) p = u % 2 ? B.GoldTrim : B.WoodDark;
        else if (row <= dado) p = row === dado ? B.WoodDark : panel;
        else if (s.windows === false) p = panel;
        else if (u === 1 || u === s.bay - 1) p = B.WoodDark;
        else p = (row - dado) % 3 === 0 ? B.WoodDark : B.PaperScreen;
        this.set(x, y, z, p);
      }
    }
  }

  /** Bracket sets (dougong) carrying an eave: a toothed course outside the wall `r`, wider above. */
  brackets(r: Rect, y: number, tooth: Paint = B.Vermilion): void {
    const a = grow(r, 1), b = grow(r, 2);
    const mx = (r.x0 + r.x1) >> 1, mz = (r.z0 + r.z1) >> 1;
    const odd = (q: Rect, x: number, z: number) => (z === q.z0 || z === q.z1 ? Math.abs(x - mx) : Math.abs(z - mz)) % 2;
    for (let z = b.z0; z <= b.z1; z++) for (let x = b.x0; x <= b.x1; x++) {
      if (onRing(a, x, z)) {
        if (odd(a, x, z) === 0) this.dab(x, y, z, tooth);
        this.dab(x, y + 1, z, B.WoodDark);
      } else if (onRing(b, x, z) && odd(b, x, z) === 0) this.dab(x, y + 1, z, B.WoodDark);
    }
  }

  /**
   * Monumental doorway in a wall of the given side: `width` x `height` clear, framed in dark timber
   * and gold, name plaque above, a light on either side. (x, z) is the middle voxel of the outer layer.
   */
  grandDoor(id: string, side: SocketSide, x: number, y: number, z: number, width: number, height: number, o: { depth?: number; light?: B | null; plaque?: boolean; frame?: B } = {}): void {
    const alongX = side === 'N' || side === 'S', out = side === 'S' || side === 'E' ? 1 : -1;
    const half = width >> 1, depth = o.depth ?? 1, frame = o.frame ?? B.WoodDark;
    const at = (t: number, h: number, d: number, p: Paint) => (alongX ? this.set(x + t, y + h, z + d * out, p) : this.set(x + d * out, y + h, z + t, p));
    for (let d = 0; d < depth; d++) {
      for (let h = 0; h < height; h++) {
        for (let t = -half; t <= half; t++) at(t, h, -d, CarveAir);
        at(-half - 1, h, -d, frame);
        at(half + 1, h, -d, frame);
      }
      for (let t = -half - 1; t <= half + 1; t++) at(t, height, -d, Math.abs(t) === half + 1 ? B.GoldTrim : frame);
    }
    if (o.plaque !== false) {
      at(0, height, 1, B.GoldTrim);
      for (const t of [-1, 0, 1]) at(t, height + 1, 1, t === 0 ? B.Vermilion : B.GoldTrim);
      for (const t of [-1, 0, 1]) at(t, height + 1, 0, B.WoodDark);
    }
    const light = o.light === undefined ? B.Lantern : o.light;
    if (light !== null) for (const s of [-1, 1]) {
      at(s * (half + 1), 3, 1, light);
      at(s * (half + 1), 4, 1, B.WoodDark);
    }
    this.entrance(id, side, x, y, z, width, height, depth);
  }

  // ---------------------------------------------------------------- roofs

  /** Tiled roof over `r` with its eave at `y`. Returns the y of the highest tile. */
  grandRoof(r: Rect, y: number, o: GrandRoofOptions): number {
    const tile = o.tile ?? B.Thatch, rib = o.rib ?? B.Crate, trim = o.trim ?? B.RoofRidge, tip = o.tip ?? B.GoldTrim;
    const alongX = o.axis ? o.axis === 'x' : r.x1 - r.x0 >= r.z1 - r.z0;
    const half = Math.floor(Math.min(r.x1 - r.x0, r.z1 - r.z0) / 2), last = Math.min(half, o.steps ?? half);
    const H = [0];
    for (let i = 1; i <= last; i++) H.push(H[i - 1] + o.rise[Math.min(i - 1, o.rise.length - 1)]);
    const gable = o.gable ?? Infinity, sweep = o.sweep ?? 3, reach = sweep * 2.5;
    const mx = (r.x0 + r.x1) >> 1, mz = (r.z0 + r.z1) >> 1;
    const open = (x: number, z: number) => !inRect(r, x, z) || (!!o.hole && inRect(o.hole, x, z));
    const side = (x: number, z: number) => {
      const ax = Math.min(x - r.x0, r.x1 - x), az = Math.min(z - r.z0, r.z1 - z);
      const s = alongX ? ax : az, m = alongX ? az : ax; // distance from the short ends / the long eaves
      return { ax, az, s, m, e: s >= gable ? m : Math.min(s, m) };
    };
    const top = (x: number, z: number): number => {
      const { ax, az, e } = side(x, z);
      const c = Math.max(ax, az);
      return y + H[Math.min(e, last)] + (c < reach ? Math.round(sweep * (1 - c / reach) ** 1.7) : 0);
    };
    for (let z = r.z0; z <= r.z1; z++) for (let x = r.x0; x <= r.x1; x++) {
      if (open(x, z)) continue;
      const t = top(x, z), { ax, az, s, m, e } = side(x, z);
      let low = t;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!open(x + dx, z + dz)) low = Math.min(low, top(x + dx, z + dz));
      const facesLong = m <= s || s >= gable;
      const course = facesLong === alongX ? Math.abs(x - mx) : Math.abs(z - mz);
      const hip = ax === az && s < gable && e <= last && e > 0;
      const verge = s === gable && m > gable;
      const main = hip || verge || (e === 0 && ax === az) ? trim : e === 0 ? (o.eave && course % 3 === 0 ? rib : o.eave ?? trim) : course % 3 === 0 ? rib : tile;
      for (let k = low; k <= t; k++) this.set(x, k, z, verge && k < t ? (o.gablePaint ?? B.Vermilion) : main);
      if (hip && e < last) this.set(x, t + 1, z, trim); // raised hip
      if (verge && m < half) this.set(x, t + 1, z, trim);
      if (o.lining && inRect(o.lining, x, z) && low - 1 >= 0) this.dab(x, low - 1, z, course % 3 === 0 ? B.WoodDark : B.WoodPlank);
    }
    for (const [cx, sx] of [[r.x0, 1], [r.x1, -1]] as const) for (const [cz, sz] of [[r.z0, 1], [r.z1, -1]] as const) {
      const t = top(cx, cz);
      this.dab(cx, t + 1, cz, tip);
      if (o.lantern) {
        const lx = cx + sx, lz = cz + sz;
        let u = top(lx, lz);
        while (this.grid.isBlock(lx, u - 1, lz)) u--;
        this.set(lx, u - 1, lz, B.WoodDark);
        this.set(lx, u - 2, lz, o.lantern);
      }
    }
    const crown = y + H[last];
    const ridge = o.ridge ?? !o.hole;
    if (ridge && last === half) this.ridge(r, crown, alongX, Math.min(gable, last), trim, tip, ridge === 'small');
    return crown;
  }

  /** Ridge beam with a curling dragon-fish at each end and a pearl in the middle. */
  private ridge(r: Rect, y: number, alongX: boolean, inset: number, trim: B, tip: B, small: boolean): void {
    const mid = alongX ? (r.z0 + r.z1) >> 1 : (r.x0 + r.x1) >> 1;
    const a0 = (alongX ? r.x0 : r.z0) + inset, a1 = (alongX ? r.x1 : r.z1) - inset;
    const at = (a: number, h: number, p: B) => {
      const x = alongX ? a : mid, z = alongX ? mid : a;
      if (this.grid.inside(x, y + h, z)) this.set(x, y + h, z, p);
    };
    if (small && a1 > a0) {
      for (let a = a0; a <= a1; a++) at(a, 1, trim);
      for (const a of [a0, a1]) [trim, tip].forEach((p, i) => at(a, 2 + i, p));
      return;
    }
    if (a1 - a0 < 4) {
      const c = (a0 + a1) >> 1;
      for (let a = a0; a <= a1; a++) at(a, 1, trim);
      [trim, tip, B.SpiritLantern, tip].forEach((p, i) => at(c, 1 + i, p));
      return;
    }
    for (let a = a0; a <= a1; a++) {
      at(a, 1, trim);
      at(a, 2, tip);
    }
    for (const [e, inward] of [[a0, 1], [a1, -1]] as const) {
      for (let h = 1; h <= 4; h++) at(e, h, trim);
      at(e + inward, 3, trim);
      at(e, 5, tip);
      at(e + inward, 5, tip);
      at(e - inward, 3, tip);
      at(e - inward, 2, trim);
    }
    const c = (a0 + a1) >> 1;
    for (const d of [-1, 0, 1]) at(c + d, 3, d ? tip : trim);
    at(c, 4, tip);
    at(c, 5, B.SpiritLantern);
    at(c, 6, tip);
  }

  // ---------------------------------------------------------------- garden and yard

  /** Brazier: stone foot, iron bowl, open flame or spirit light. */
  brazier(x: number, y: number, z: number, light: B = B.Lantern): void {
    this.set(x, y, z, B.Stone);
    this.set(x, y + 1, z, B.IronBlock);
    this.set(x, y + 2, z, light);
  }

  /** Small tree: trunk and a ragged ball of leaves. */
  tree(x: number, y: number, z: number, height: number, radius: number, leaves: B = B.BlossomLeaves): void {
    const cy = y + height;
    for (let dy = -radius; dy <= radius; dy++) for (let dz = -radius; dz <= radius; dz++) for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dy * dy * 1.7 + dz * dz <= radius * radius + 0.6) this.dab(x + dx, cy + dy, z + dz, leaves);
    }
    this.column(x, z, y, cy, B.PineTrunk);
  }

  // ---------------------------------------------------------------- finishing

  /** A plot is cleared land: nothing of the hillside is left under a roof or in the first `headroom` above `groundY`. */
  clearPlot(groundY: number, headroom = 6): void {
    for (let z = 0; z < this.d; z++) for (let x = 0; x < this.w; x++) {
      let top = this.h - 1;
      while (top > 0 && !this.grid.isBlock(x, top, z)) top--;
      for (let y = 0; y <= Math.min(this.h - 1, Math.max(top, groundY + headroom)); y++) if (this.grid.get(x, y, z) === Unchanged) this.set(x, y, z, CarveAir);
    }
  }
}

// ============================================================================ define

export interface MegaSpec {
  id: MegaStructureId;
  name: string;
  size: { x: number; y: number; z: number };
  placement: PrefabPlacement;
  category: PrefabCategory;
  groundY?: number;
  sockets: readonly PrefabSocket[];
  build(b: MegaBuilder): void;
}

export function defineMega(spec: MegaSpec): MegaStructure {
  const { x: w, y: h, z: d } = spec.size, groundY = spec.groundY ?? 0;
  const b = new MegaBuilder(w, h, d);
  spec.build(b);
  const must = (ok: boolean, what: string): void => {
    if (!ok) throw new Error(`${spec.id}: ${what}`);
  };
  // Openings and rooms are the contract: whatever the author drew has to leave them clear.
  for (const s of spec.sockets) {
    const c = socketColumn(s, w, d), alongX = s.side === 'N' || s.side === 'S';
    for (let i = 0; i < s.height; i++) for (let t = -1; t <= 1; t++) {
      const x = c.x + (alongX ? t : 0), z = c.z + (alongX ? 0 : t);
      must(!b.grid.isBlock(x, s.y + i, z), `socket ${s.id} is blocked at ${x},${s.y + i},${z}`);
      b.set(x, s.y + i, z, CarveAir);
    }
  }
  for (const r of b.halls) for (let y = r.min.y; y <= r.max.y; y++) for (let z = r.min.z; z <= r.max.z; z++) for (let x = r.min.x; x <= r.max.x; x++) {
    must(!b.grid.isBlock(x, y, z), `hall '${r.name}' is blocked at ${x},${y},${z}`);
    b.set(x, y, z, CarveAir);
  }
  if (spec.placement === 'surface') b.clearPlot(groundY);
  b.sealVoids();
  return {
    id: spec.id,
    name: spec.name,
    footprint: megaFootprint(w, d),
    dims: { x: w, y: h, z: d },
    placement: spec.placement,
    category: spec.category,
    sockets: spec.sockets,
    materialCost: measureCost(b.grid),
    spots: b.spots,
    fixtures: b.fixtures,
    swappableWith: [],
    grid: b.grid,
    groundY,
    entrances: b.entrances,
    halls: b.halls,
    landings: b.landings,
    props: b.props,
    theme: 'imperial_gold',
  };
}

export { grow, rect, onRing };
export type { Rect };
