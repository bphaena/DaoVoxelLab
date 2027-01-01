/**
 * Carving kit for things that grow: tapering limbs, leaf clouds, spiral stairs, doors cut through
 * a round trunk. Pure logic on top of the prefab `BlueprintBuilder`.
 *
 * Angles are degrees around the trunk: 0 = south, 90 = east, 180 = north, 270 = west. They may run
 * past 360, so a stair can be written as one rising sweep.
 *
 * Order matters: wood first (`put`, `limb`), then hollows (`clear`), then floors and stairs, and
 * last the dressing (`grow` outdoors, `dress` indoors), which never covers a block or a path.
 */
import { BlockId as B } from '../blocks';
import { BlueprintBuilder, hash, type Paint } from '../prefabs/builder';
import { CarveAir, Unchanged } from '../prefabs/schema';
import { TREE_CENTER as C, TREE_DIMS } from './schema';

export const DEG = Math.PI / 180;
/** Clear height kept over every stair, bridge and walkway. */
export const HEADROOM = 6;

/** x, y, z, radius of a limb at one point along it. */
export type Knot = readonly [number, number, number, number];
/** The same with the position given around the trunk: angle, distance, y, radius. */
export type PolarKnot = readonly [number, number, number, number];

export const polar = (deg: number, r: number): { x: number; z: number } => ({ x: C + r * Math.sin(deg * DEG), z: C + r * Math.cos(deg * DEG) });
export const knots = (list: readonly PolarKnot[]): Knot[] => list.map(([a, r, y, w]) => { const p = polar(a, r); return [p.x, y, p.z, w] as const; });

/** Distance from the trunk's axis, and the angle around it in 0..360. */
export const radius = (x: number, z: number): number => Math.hypot(x - C, z - C);
export const angle = (x: number, z: number): number => { const a = Math.atan2(x - C, z - C) / DEG; return a < 0 ? a + 360 : a; };
/** Smallest turn between two angles. */
export const turn = (a: number, b: number): number => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
/** Distance in the crown's norm: a rounded square, as wide as the plot allows. */
export const squircle = (x: number, z: number): number => (Math.abs(x - C) ** 3 + Math.abs(z - C) ** 3) ** (1 / 3);

/** Piecewise-linear value through `[at, value]` pairs, flat beyond both ends. */
export function along(keys: readonly (readonly [number, number])[], t: number): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) {
    const [t0, v0] = keys[i - 1], [t1, v1] = keys[i];
    return v0 + ((v1 - v0) * (t - t0)) / (t1 - t0);
  }
  return keys[keys.length - 1][1];
}

const spline = (a: number, b: number, c: number, d: number, t: number): number =>
  0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);

/** Points every half voxel or so along a smooth curve through the knots. */
export function trace(k: readonly Knot[], visit: (x: number, y: number, z: number, r: number, t: number) => void): void {
  const at = (i: number): Knot => k[Math.min(k.length - 1, Math.max(0, i))];
  for (let i = 0; i < k.length - 1; i++) {
    const [p, q, r, s] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const n = Math.ceil(Math.hypot(r[0] - q[0], r[1] - q[1], r[2] - q[2]) * 2);
    for (let j = i === 0 ? 0 : 1; j <= n; j++) {
      const t = j / n;
      visit(spline(p[0], q[0], r[0], s[0], t), spline(p[1], q[1], r[1], s[1], t), spline(p[2], q[2], r[2], s[2], t), q[3] + (r[3] - q[3]) * t, (i + t) / (k.length - 1));
    }
  }
}

/** One flight of a spiral stair: `[angle, feet height]` keys, sweeping less than a full turn. */
export interface Spiral {
  keys: readonly (readonly [number, number])[];
  rIn: number;
  rOut: number;
  /** Floor layer the flight starts from. Low steps are solid down to it. */
  base: number;
  /** Angles [from, to] where the banister is left open (a bridge head, an alcove). */
  gaps?: readonly (readonly [number, number])[];
  /** Angles of the banister's lamp posts. */
  lamps?: readonly (readonly [number, B])[];
}

export class TreeBuilder extends BlueprintBuilder {
  /** Cells that belong to a path, a room or a view. Dressing stays out of them. */
  private readonly kept: Uint8Array;

  constructor() {
    super(TREE_DIMS.x, TREE_DIMS.y, TREE_DIMS.z);
    this.kept = new Uint8Array(this.grid.cells.length);
  }

  /** Every column of the plot within `r` of (cx, cz). */
  columns(cx: number, cz: number, r: number, fn: (x: number, z: number) => void): void {
    for (let z = Math.max(0, Math.ceil(cz - r)); z <= Math.min(this.d - 1, Math.floor(cz + r)); z++)
      for (let x = Math.max(0, Math.ceil(cx - r)); x <= Math.min(this.w - 1, Math.floor(cx + r)); x++) fn(x, z);
  }

  // ---------------------------------------------------------------- writing

  /** Like `set`, but parts that lean out of the plot are simply cut off. */
  put(x: number, y: number, z: number, paint: Paint): void {
    if (this.grid.inside(x, y, z)) this.set(x, y, z, paint);
  }

  isBlock(x: number, y: number, z: number): boolean {
    return this.grid.isBlock(x, y, z);
  }

  isKept(x: number, y: number, z: number): boolean {
    return this.grid.inside(x, y, z) && this.kept[this.grid.index(x, y, z)] === 1;
  }

  /** Hollow a cell out. `keep` also bars dressing from it. */
  clear(x: number, y: number, z: number, keep = true): void {
    if (!this.grid.inside(x, y, z)) return;
    this.grid.set(x, y, z, CarveAir);
    if (keep) this.kept[this.grid.index(x, y, z)] = 1;
  }

  /** Outdoor dressing (leaves, vines): only where nothing at all has been said about the cell. */
  grow(x: number, y: number, z: number, paint: Paint): boolean {
    if (this.grid.get(x, y, z) !== Unchanged || !this.grid.inside(x, y, z)) return false;
    this.set(x, y, z, paint);
    return true;
  }

  /** Indoor dressing (silk, lamps): any empty cell that no path needs. */
  dress(x: number, y: number, z: number, paint: Paint): boolean {
    if (!this.grid.inside(x, y, z) || this.isBlock(x, y, z) || this.isKept(x, y, z)) return false;
    this.set(x, y, z, paint);
    return true;
  }

  // ---------------------------------------------------------------- growing

  ball(cx: number, cy: number, cz: number, r: number, fn: (x: number, y: number, z: number) => void): void {
    for (let y = Math.ceil(cy - r); y <= Math.floor(cy + r); y++)
      for (let z = Math.ceil(cz - r); z <= Math.floor(cz + r); z++)
        for (let x = Math.ceil(cx - r); x <= Math.floor(cx + r); x++) if ((x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2 <= r * r) fn(x, y, z);
  }

  /** A root or a bough: a round limb along a smooth curve. */
  limb(k: readonly Knot[], paint: Paint): void {
    trace(k, (x, y, z, r) => this.ball(x, y, z, r, (i, j, l) => this.put(i, j, l, paint)));
  }

  /** A cloud of leaves with a ragged skin, only where `may` allows it. */
  cloud(cx: number, cy: number, cz: number, rx: number, ry: number, leaf: Paint, seed: number, may: (x: number, y: number, z: number) => boolean): void {
    for (let y = Math.ceil(cy - ry); y <= Math.floor(cy + ry); y++)
      for (let z = Math.ceil(cz - rx); z <= Math.floor(cz + rx); z++)
        for (let x = Math.ceil(cx - rx); x <= Math.floor(cx + rx); x++) {
          // Lumpy, not round: the skin swells and dips by a tenth of the radius.
          const lump = 0.13 * Math.sin(x * 1.1 + seed) * Math.sin(y * 1.3 + seed * 2) + 0.11 * Math.sin(z * 1.05 - y * 0.7 + seed * 3);
          const q = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 + ((z - cz) / rx) ** 2 + lump + 0.04;
          if (q > 1 || (q > 0.72 && hash(x, y, z, seed) < (q - 0.72) * 1.7)) continue;
          if (may(x, y, z)) this.grow(x, y, z, leaf);
        }
  }

  // ---------------------------------------------------------------- cutting

  /**
   * Cells of a passage pointing away from the trunk's axis, as (distance, offset) pairs. Diagonal
   * ones are covered without gaps.
   */
  spoke(deg: number, r0: number, r1: number, half: number, fn: (x: number, z: number, out: number, side: number) => void): void {
    const s = Math.sin(deg * DEG), c = Math.cos(deg * DEG);
    this.columns(C, C, r1 + half + 1, (x, z) => {
      const dx = x - C, dz = z - C, out = dx * s + dz * c, side = dx * c - dz * s;
      if (out >= r0 - 0.01 && out <= r1 + 0.01 && Math.abs(side) <= half + 0.01) fn(x, z, out, side);
    });
  }

  /** Cut an arched passage `2 * half + 1` wide through whatever is there, feet at `feet`. */
  passage(deg: number, r0: number, r1: number, half: number, feet: number, height: number): void {
    this.spoke(deg, r0, r1, half, (x, z, _out, side) => {
      const h = Math.abs(side) > half - 0.6 ? height - 1 : height;
      for (let y = feet; y < feet + h; y++) this.clear(x, y, z);
    });
  }

  /** Hollow a niche out of the wood: every open cell around it is walled up first. */
  niche(deg: number, r0: number, r1: number, half: number, feet: number, height: number, wall: Paint): void {
    this.spoke(deg, r0, r1 + 1.3, half + 1.2, (x, z) => {
      for (let y = feet - 1; y <= feet + height; y++) if (!this.isBlock(x, y, z) && !this.isKept(x, y, z)) this.put(x, y, z, wall);
    });
    this.passage(deg, r0 - 1, r1, half, feet, height);
  }

  // ---------------------------------------------------------------- stairs and decks

  /**
   * Stand a walkway on the column: deck under the feet, clear air above it. The clearing also
   * opens the floor of the storey above, so a stairwell is exactly as large as the climb needs.
   */
  deck(x: number, z: number, feet: number, top: Paint, under: Paint | null, clear = HEADROOM): void {
    if (!this.grid.inside(x, feet, z)) return;
    for (let y = feet; y < feet + clear; y++) this.clear(x, y, z);
    this.set(x, feet - 1, z, top);
    if (under !== null && feet >= 2 && !this.isBlock(x, feet - 2, z)) this.set(x, feet - 2, z, under);
  }

  spiral(s: Spiral): void {
    const a0 = s.keys[0][0], a1 = s.keys[s.keys.length - 1][0], top = s.keys[s.keys.length - 1][1];
    const sweep = (x: number, z: number): number | null => {
      let a = angle(x, z);
      while (a < a0) a += 360;
      return a <= a1 ? a : null;
    };
    const feetAt = (a: number): number => Math.floor(along(s.keys, a) + 0.001);
    this.columns(C, C, s.rOut, (x, z) => {
      const r = radius(x, z), a = sweep(x, z);
      if (a === null || r > s.rOut || r < s.rIn) return;
      const feet = feetAt(a);
      // Dark nosing on every step, so the climb reads from below and from above.
      const tread = a - 5 > a0 && feetAt(a - 5) < feet ? B.WoodDark : hash(Math.floor(a / 4), feet, 0, 11) < 0.3 ? B.TrainingPost : B.WoodPlank;
      this.deck(x, z, feet, tread, B.PineTrunk);
      // The first steps are roots you walk up, not a shelf to get stuck under.
      if (feet - s.base <= 4) for (let y = s.base + 1; y < feet - 1; y++) this.set(x, y, z, B.PineTrunk);
    });
    // ---- banister: a gnarled root along the open side
    const open = (a: number): boolean => (s.gaps ?? []).some(([g0, g1]) => a >= g0 && a <= g1);
    this.columns(C, C, s.rIn, (x, z) => {
      const r = radius(x, z), a = sweep(x, z);
      if (a === null || r >= s.rIn || r < s.rIn - 1) return;
      const feet = feetAt(a);
      if (feet - s.base < 3 || feet >= top) return;
      for (const y of [feet - 2, feet - 1]) if (!this.isBlock(x, y, z)) this.set(x, y, z, B.WoodDark);
      if (!open(a) && !this.isBlock(x, feet, z)) this.set(x, feet, z, B.PineTrunk);
    });
    for (const [a, light] of s.lamps ?? []) {
      const p = polar(a, s.rIn - 0.6), x = Math.round(p.x), z = Math.round(p.z), feet = feetAt(a);
      for (const [y, id] of [[feet - 1, B.WoodDark], [feet, B.WoodDark], [feet + 1, B.WoodDark], [feet + 2, light]] as const) this.set(x, y, z, id);
    }
  }

  /** A curb wherever the floor at `feet` breaks off into a stairwell, so nobody backs into it. */
  curb(feet: number, inside: (x: number, z: number) => boolean, paint: Paint): void {
    const deep = (x: number, z: number): boolean => [1, 2, 3].every((k) => !this.isBlock(x, feet - k, z));
    const todo: [number, number][] = [];
    for (let z = 1; z < this.d - 1; z++) for (let x = 1; x < this.w - 1; x++) {
      if (!inside(x, z) || this.isKept(x, feet, z) || !this.isBlock(x, feet - 1, z) || this.isBlock(x, feet, z)) continue;
      if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => inside(x + dx, z + dz) && deep(x + dx, z + dz))) todo.push([x, z]);
    }
    for (const [x, z] of todo) this.set(x, feet, z, paint);
  }

  // ---------------------------------------------------------------- silk

  /** A thread from (x, y, z) up to the first block overhead. False, and no thread, when there is none. */
  thread(x: number, y: number, z: number, paint: Paint, reach = 24): boolean {
    let top = y;
    while (top < y + reach && top < this.h && !this.isBlock(x, top, z) && !this.isKept(x, top, z)) top++;
    if (!this.isBlock(x, top, z)) return false;
    for (let k = y; k < top; k++) this.dress(x, k, z, paint);
    return true;
  }

  /** An orb web in the plane through the centre spanned by two unit directions. */
  web(cx: number, cy: number, cz: number, u: readonly [number, number, number], v: readonly [number, number, number], r: number, silk: Paint): void {
    const seen = new Set<string>();
    const spot = (a: number, b: number): void => {
      const x = Math.round(cx + u[0] * a + v[0] * b), y = Math.round(cy + u[1] * a + v[1] * b), z = Math.round(cz + u[2] * a + v[2] * b);
      const k = `${x},${y},${z}`;
      if (!seen.has(k)) { seen.add(k); this.dress(x, y, z, silk); }
    };
    for (let i = 0; i < 8; i++) for (let t = 0; t <= r; t += 0.5) spot(t * Math.cos(i * 45 * DEG), t * Math.sin(i * 45 * DEG));
    // Rings sag inward between the spokes, which is what makes it read as silk.
    for (let q = 2.4; q <= r; q += 2.6) for (let a = 0; a < 360; a += 4) {
      const sag = q * (1 - 0.14 * Math.sin(((a % 45) / 45) * Math.PI));
      spot(sag * Math.cos(a * DEG), sag * Math.sin(a * DEG));
    }
  }

  // ---------------------------------------------------------------- finishing

  /** Whatever no longer hangs together with the ground floor is taken away again. */
  pruneFloating(): number {
    const g = this.grid, seen = new Uint8Array(g.cells.length), stack: number[] = [];
    const visit = (x: number, y: number, z: number): void => {
      if (!g.isBlock(x, y, z)) return;
      const i = g.index(x, y, z);
      if (seen[i]) return;
      seen[i] = 1;
      stack.push(x, y, z);
    };
    for (let z = 0; z < g.d; z++) for (let x = 0; x < g.w; x++) visit(x, 0, z);
    while (stack.length) {
      const z = stack.pop()!, y = stack.pop()!, x = stack.pop()!;
      visit(x + 1, y, z); visit(x - 1, y, z);
      visit(x, y + 1, z); visit(x, y - 1, z);
      visit(x, y, z + 1); visit(x, y, z - 1);
    }
    let cut = 0;
    for (let i = 0; i < seen.length; i++) if (!seen[i] && g.cells[i] < CarveAir) { g.cells[i] = Unchanged; cut++; }
    return cut;
  }
}
