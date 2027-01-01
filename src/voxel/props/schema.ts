/**
 * Micro-voxel props: furniture and fine detail built from quarter-size voxels.
 *
 * Pure data and logic, no three.js / DOM imports (safe in tests and workers).
 *
 * Grid space: 1 cell = 0.25 world units, x = right, y = up, z = towards the viewer. Every prop
 * faces +Z (south), the way the town prefabs do. A cultivator is 1.8 units = 7.2 cells tall.
 */

/** World units per sub-voxel. */
export const MICRO = 0.25;
/** Sub-voxels per world voxel along one axis. */
export const MICRO_PER_VOXEL = 4;

export type PropCategory = 'home' | 'tavern' | 'craft' | 'civic' | 'lighting' | 'door' | 'loose';
export interface Dims {
  x: number;
  y: number;
  z: number;
}

/** Face directions, in mesher order. */
export const FACES = ['+x', '-x', '+y', '-y', '+z', '-z'] as const;
export type FaceDir = (typeof FACES)[number];

/** A self-lit colour. `level` uses the same scale as BlockDef.emissive (paper lantern = 1.4). */
export interface Glow {
  color: number;
  glow: number;
}
export const glow = (color: number, level = 1): Glow => ({ color, glow: level });

/** sRGB hex, a glowing colour, or a function choosing one per cell (null leaves the cell alone). */
export type Tone = number | Glow;
export type Paint = Tone | ((x: number, y: number, z: number) => Tone | null);
/** Character -> paint, for the ASCII slice helpers. '.' and ' ' are always "leave alone". */
export type Key = Readonly<Record<string, Paint>>;

/** A dense block of coloured sub-voxels plus optional flat paint on single faces. */
export class MicroGrid {
  /** sRGB hex per cell, -1 = empty. Index = x + dims.x * (z + dims.z * y). */
  readonly cells: Int32Array;
  /** Emissive level per cell (0 = lit by the scene only). */
  readonly glow: Float32Array;
  /** Flat paint: cell index * 6 + face index -> sRGB hex. */
  readonly facePaint = new Map<number, number>();

  constructor(readonly dims: Dims) {
    const n = dims.x * dims.y * dims.z;
    if (!(n > 0) || ![dims.x, dims.y, dims.z].every(Number.isInteger)) throw new Error(`bad micro grid dims ${dims.x}x${dims.y}x${dims.z}`);
    this.cells = new Int32Array(n).fill(-1);
    this.glow = new Float32Array(n);
  }

  inside(x: number, y: number, z: number): boolean {
    return x >= 0 && y >= 0 && z >= 0 && x < this.dims.x && y < this.dims.y && z < this.dims.z;
  }

  index(x: number, y: number, z: number): number {
    if (!this.inside(x, y, z)) throw new Error(`micro cell ${x},${y},${z} is outside ${this.dims.x}x${this.dims.y}x${this.dims.z}`);
    return x + this.dims.x * (z + this.dims.z * y);
  }

  has(x: number, y: number, z: number): boolean {
    return this.inside(x, y, z) && this.cells[this.index(x, y, z)] >= 0;
  }

  glowAt(x: number, y: number, z: number): number {
    return this.inside(x, y, z) ? this.glow[this.index(x, y, z)] : 0;
  }

  get filled(): number {
    let n = 0;
    for (const c of this.cells) if (c >= 0) n++;
    return n;
  }

  /** Visit every filled cell, in index order. */
  forEach(visit: (x: number, y: number, z: number, color: number, glow: number) => void): void {
    let i = 0;
    for (let y = 0; y < this.dims.y; y++) for (let z = 0; z < this.dims.z; z++) for (let x = 0; x < this.dims.x; x++, i++) {
      if (this.cells[i] >= 0) visit(x, y, z, this.cells[i], this.glow[i]);
    }
  }

  // -------------------------------------------------------------------- authoring

  set(x: number, y: number, z: number, paint: Paint): this {
    const i = this.index(x, y, z);
    const tone = typeof paint === 'function' ? paint(x, y, z) : paint;
    if (tone === null) return this;
    this.unpaint(i);
    this.cells[i] = typeof tone === 'number' ? tone : tone.color;
    this.glow[i] = typeof tone === 'number' ? 0 : tone.glow;
    return this;
  }

  clear(x: number, y: number, z: number): this {
    const i = this.index(x, y, z);
    this.unpaint(i);
    this.cells[i] = -1;
    this.glow[i] = 0;
    return this;
  }

  /** Filled box, both corners included. */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, paint: Paint): this {
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) this.set(x, y, z, paint);
    return this;
  }

  /** The same cells mirrored left-right across the grid's middle. */
  pair(x: number, y: number, z: number, paint: Paint): this {
    return this.set(x, y, z, paint).set(this.dims.x - 1 - x, y, z, paint);
  }

  /** Horizontal round slab, `d` cells across, whose bounding square starts at (x0, z0). */
  disc(x0: number, z0: number, y0: number, y1: number, d: number, paint: Paint): this {
    const r = d / 2;
    for (let y = y0; y <= y1; y++) for (let i = 0; i < d; i++) for (let k = 0; k < d; k++) {
      if ((i + 0.5 - r) ** 2 + (k + 0.5 - r) ** 2 <= r * r) this.set(x0 + i, y, z0 + k, paint);
    }
    return this;
  }

  /** ASCII plan at height `y`: rows run back to front, columns left to right from (x0, z0). */
  plan(y: number, x0: number, z0: number, rows: readonly string[], key: Key): this {
    rows.forEach((row, dz) => this.stroke(row, key, (dx, p) => this.set(x0 + dx, y, z0 + dz, p)));
    return this;
  }

  /** ASCII front view at depth `z`: rows run top to bottom, the LAST row sits at height `y0`. */
  front(z: number, x0: number, y0: number, rows: readonly string[], key: Key): this {
    rows.forEach((row, i) => this.stroke(row, key, (dx, p) => this.set(x0 + dx, y0 + rows.length - 1 - i, z, p)));
    return this;
  }

  /** Paint one face of a filled cell without adding any thickness (lettering, handles, glaze). */
  face(x: number, y: number, z: number, dir: FaceDir, color: number): this {
    const i = this.index(x, y, z);
    if (this.cells[i] < 0) throw new Error(`cannot paint the empty cell ${x},${y},${z}`);
    this.facePaint.set(i * 6 + FACES.indexOf(dir), color);
    return this;
  }

  /** Like `front`, but paints the +z faces of cells that already exist. */
  mural(z: number, x0: number, y0: number, rows: readonly string[], key: Readonly<Record<string, number>>): this {
    rows.forEach((row, i) => this.stroke(row, key, (dx, p) => this.face(x0 + dx, y0 + rows.length - 1 - i, z, '+z', p as number)));
    return this;
  }

  private stroke(row: string, key: Key, put: (dx: number, paint: Paint) => void): void {
    for (let dx = 0; dx < row.length; dx++) {
      const ch = row[dx];
      if (ch === '.' || ch === ' ') continue;
      if (!(ch in key)) throw new Error(`no paint for '${ch}'`);
      put(dx, key[ch]);
    }
  }

  private unpaint(i: number): void {
    if (this.facePaint.size > 0) for (let f = 0; f < 6; f++) this.facePaint.delete(i * 6 + f);
  }
}

/** An alternative state of a prop, such as an open lid. */
export interface PropVariant {
  dims: Dims;
  build(grid: MicroGrid): void;
}

/** A prop that is not fixed to the floor: a blow sends it flying and enough of one breaks it. */
export interface Movable {
  /** A blow's impulse is shared out by it: the heavier the prop, the less far it flies. */
  mass: number;
  breaks: {
    /**
     * Share of a blast's radius within which the prop breaks: 1 = any blast that reaches it,
     * less = only one that has it that deep inside (the rest of the blast throws it).
     */
    blast: number;
    /** A blade's Heavy breaks it (otherwise the Heavy only throws it). */
    heavy: boolean;
    /** Light blade hits that break it; 0 = they never do. */
    bladeHits: number;
  };
}

export interface MicroPropDef {
  id: string;
  name: string;
  category: PropCategory;
  /** Extent in sub-voxels. */
  dims: Dims;
  /** World voxels the prop occupies on the floor at rotation 0. */
  footprintVoxels: { w: number; d: number };
  /** True when at least one sub-voxel glows. */
  emissive?: boolean;
  /** Whether bodies should collide with it. Defaults to true. */
  solid?: boolean;
  /** What it is fixed to; 'ceiling' props hang from their top. Defaults to 'floor'. */
  mount?: 'floor' | 'ceiling';
  /** Set on loose props (stools, crates): they can be kicked and blown about. Fixed furniture has none. */
  movable?: Movable;
  build(grid: MicroGrid): void;
  variants?: Readonly<Record<string, PropVariant>>;
}

export const footprintOf = (dims: Dims): { w: number; d: number } => ({
  w: Math.ceil(dims.x / MICRO_PER_VOXEL),
  d: Math.ceil(dims.z / MICRO_PER_VOXEL),
});

/** Fills in the footprint from the dims. */
export function defineProp(def: Omit<MicroPropDef, 'footprintVoxels'>): MicroPropDef {
  return { ...def, footprintVoxels: footprintOf(def.dims) };
}

/** Build a fresh grid of a prop (or one of its variants). */
export function buildGrid(def: MicroPropDef, variant?: string): MicroGrid {
  const source: PropVariant | undefined = variant === undefined ? def : def.variants?.[variant];
  if (!source) throw new Error(`prop '${def.id}' has no variant '${variant}'`);
  const grid = new MicroGrid(source.dims);
  source.build(grid);
  return grid;
}

/** Deterministic 0..1 hash of a cell. */
export function hash(x: number, y: number, z: number, seed = 0): number {
  let h = (Math.imul(x, 374761393) + Math.imul(z, 668265263) + Math.imul(y, 1440662683) + Math.imul(seed, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Mostly `main`, with `share` of `accent` mixed in. */
export const mix = (main: Tone, accent: Tone, share: number, seed = 0): Paint => (x, y, z) => (hash(x, y, z, seed) < share ? accent : main);
