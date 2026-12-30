/**
 * Articulated voxel entities and wearable gear: the data model.
 *
 * Pure data and logic, no three.js / DOM imports (safe in tests and workers).
 *
 * Space: world units, feet / wheels on y = 0, and everything FACES -Z, exactly like PlayerAvatar
 * and VillagerAvatar. A model is a tree of hinged bones. Each bone carries one `Sculpt`: a block of
 * coloured cells, CELL = 1/16 world unit (a quarter of a micro-prop cell), placed around its pivot.
 */

/** World units per cell. */
export const CELL = 1 / 16;

export type Vec3 = readonly [number, number, number];

export const FACES = ['+x', '-x', '+y', '-y', '+z', '-z'] as const;
export type FaceDir = (typeof FACES)[number];
export type Axis = 'x' | 'y' | 'z';

/** A self-lit colour. `level` uses the same scale as BlockDef.emissive (paper lantern = 1.4). */
export interface Glow {
  color: number;
  glow: number;
}
export const glow = (color: number, level = 1): Glow => ({ color, glow: level });

/** sRGB hex or a glowing colour. */
export type Tone = number | Glow;
/** A tone, or a function choosing one per cell (null leaves the cell alone). */
export type Paint = Tone | ((x: number, y: number, z: number) => Tone | null);

export interface Cell {
  color: number;
  glow: number;
}

const OFF = 128;
const keyOf = (x: number, y: number, z: number): number => (x + OFF) | ((y + OFF) << 8) | ((z + OFF) << 16);
const toneCell = (t: Tone): Cell => (typeof t === 'number' ? { color: t, glow: 0 } : { color: t.color, glow: t.glow });

/** Deterministic 0..1 hash of a cell. */
export function hash(x: number, y: number, z: number, seed = 0): number {
  let h = (Math.imul(x, 374761393) + Math.imul(z, 668265263) + Math.imul(y, 1440662683) + Math.imul(seed, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * A sparse block of coloured cells with signed coordinates around the bone's pivot.
 *
 * On an "even" axis the pivot lies between cells -1 and 0; on an "odd" one it is the centre of
 * cell 0. Ranges are inclusive and ordered (x0, x1, y0, y1, z0, z1).
 */
export class Sculpt {
  private readonly cells = new Map<number, Cell>();
  private readonly faces = new Map<number, Cell>();
  readonly oddX: boolean;
  readonly oddY: boolean;
  readonly oddZ: boolean;

  constructor(odd = '') {
    this.oddX = odd.includes('x');
    this.oddY = odd.includes('y');
    this.oddZ = odd.includes('z');
  }

  get filled(): number {
    return this.cells.size;
  }
  get(x: number, y: number, z: number): Cell | undefined {
    return this.cells.get(keyOf(x, y, z));
  }
  has(x: number, y: number, z: number): boolean {
    return this.cells.has(keyOf(x, y, z));
  }
  /** Flat paint on one face, if any. */
  facePaint(x: number, y: number, z: number, face: number): Cell | undefined {
    return this.faces.size === 0 ? undefined : this.faces.get(keyOf(x, y, z) * 6 + face);
  }
  forEach(visit: (x: number, y: number, z: number, cell: Cell) => void): void {
    for (const [k, c] of this.cells) visit((k & 255) - OFF, ((k >> 8) & 255) - OFF, ((k >> 16) & 255) - OFF, c);
  }
  /** Inclusive cell bounds. Throws on an empty sculpt. */
  bounds(): { min: [number, number, number]; max: [number, number, number] } {
    if (this.cells.size === 0) throw new Error('empty sculpt');
    const min: [number, number, number] = [OFF, OFF, OFF], max: [number, number, number] = [-OFF, -OFF, -OFF];
    this.forEach((x, y, z) => {
      min[0] = Math.min(min[0], x); min[1] = Math.min(min[1], y); min[2] = Math.min(min[2], z);
      max[0] = Math.max(max[0], x); max[1] = Math.max(max[1], y); max[2] = Math.max(max[2], z);
    });
    return { min, max };
  }

  // -------------------------------------------------------------------- authoring

  set(x: number, y: number, z: number, paint: Paint): this {
    if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) >= OFF - 1) throw new Error(`cell ${x},${y},${z} is out of range`);
    const tone = typeof paint === 'function' ? paint(x, y, z) : paint;
    if (tone !== null) this.cells.set(keyOf(x, y, z), toneCell(tone));
    return this;
  }

  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, paint: Paint): this {
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) this.set(x, y, z, paint);
    return this;
  }

  /** The cell on the other side of the x = 0 plane. */
  mirror(x: number): number {
    return this.oddX ? -x : -1 - x;
  }

  /** Box `w` cells wide, centred on x = 0. `w` must match the parity of the x axis. */
  c(w: number, y0: number, y1: number, z0: number, z1: number, paint: Paint): this {
    const [x0, x1] = this.span(w);
    return this.box(x0, x1, y0, y1, z0, z1, paint);
  }

  /** The same box on both sides of x = 0 (author the +x side). */
  pair(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, paint: Paint): this {
    return this.box(x0, x1, y0, y1, z0, z1, paint).box(this.mirror(x1), this.mirror(x0), y0, y1, z0, z1, paint);
  }

  /** Box centred on x = 0 whose four edges parallel to `along` are stepped off by `bevel` cells. */
  rc(w: number, y0: number, y1: number, z0: number, z1: number, bevel: number, paint: Paint, along: Axis = 'z'): this {
    const [x0, x1] = this.span(w);
    return this.round(x0, x1, y0, y1, z0, z1, bevel, paint, along);
  }

  round(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, bevel: number, paint: Paint, along: Axis = 'z'): this {
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const ex = Math.min(x - x0, x1 - x), ey = Math.min(y - y0, y1 - y), ez = Math.min(z - z0, z1 - z);
      const a = along === 'x' ? ey : ex, b = along === 'z' ? ey : ez;
      if (a + b >= bevel) this.set(x, y, z, paint);
    }
    return this;
  }

  /** Round slab across `axis`, spanning cells a0..a1 along it. (cu, cv) shifts its centre, in cells. */
  disc(axis: Axis, a0: number, a1: number, d: number, paint: Paint, hole = 0, cu = 0, cv = 0): this {
    const [ou, ov] = axis === 'x' ? [this.oddY, this.oddZ] : axis === 'y' ? [this.oddX, this.oddZ] : [this.oddX, this.oddY];
    const R = Math.ceil(d / 2) + 1;
    for (let a = a0; a <= a1; a++) for (let i = -R + Math.floor(cu); i <= R + Math.ceil(cu); i++) for (let k = -R + Math.floor(cv); k <= R + Math.ceil(cv); k++) {
      const u = i + (ou ? 0 : 0.5) - cu, v = k + (ov ? 0 : 0.5) - cv, r2 = u * u + v * v;
      if (r2 > (d / 2) ** 2 || r2 < (hole / 2) ** 2) continue;
      if (axis === 'x') this.set(a, i, k, paint);
      else if (axis === 'y') this.set(i, a, k, paint);
      else this.set(i, k, a, paint);
    }
    return this;
  }

  erase(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): this {
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) this.cells.delete(keyOf(x, y, z));
    return this;
  }

  /** Recolour only cells that already exist. */
  tint(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, paint: Paint): this {
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (this.has(x, y, z)) this.set(x, y, z, paint);
    return this;
  }

  /** Recolour every existing cell the paint returns a tone for. */
  dye(paint: (x: number, y: number, z: number, color: number) => Tone | null): this {
    for (const [x, y, z, color] of [...this.cells].map(([k, c]) => [(k & 255) - OFF, ((k >> 8) & 255) - OFF, ((k >> 16) & 255) - OFF, c.color])) {
      const t = paint(x, y, z, color);
      if (t !== null) this.set(x, y, z, t);
    }
    return this;
  }

  /**
   * Paint a flat picture onto the surface seen when looking at side `dir`: every character lands on
   * the outermost cell behind it, adding no thickness. Rows run top to bottom and read left to right
   * for that viewer. `centre` is the middle cell column (x, or z for the +-x sides); the LAST row
   * sits at `base` (y, or -z for '+y'). '.' and ' ' leave the surface alone.
   */
  decal(dir: Exclude<FaceDir, '-y'>, centre: number, base: number, rows: readonly string[], key: Readonly<Record<string, Tone>>): this {
    const { min, max } = this.bounds();
    const f = FACES.indexOf(dir);
    rows.forEach((row, r) => {
      const v = base + rows.length - 1 - r;
      for (let i = 0; i < row.length; i++) {
        const ch = row[i];
        if (ch === '.' || ch === ' ') continue;
        if (!(ch in key)) throw new Error(`no paint for '${ch}'`);
        const flip = dir === '-z' || dir === '+x';
        const u = centre - Math.floor(row.length / 2) + (flip ? row.length - 1 - i : i);
        const hit = this.surface(dir, u, v, min, max);
        if (!hit) throw new Error(`decal ${dir} misses the model at ${u},${v}`);
        this.faces.set(keyOf(...hit) * 6 + f, toneCell(key[ch]));
      }
    });
    return this;
  }

  private surface(dir: FaceDir, u: number, v: number, min: readonly number[], max: readonly number[]): [number, number, number] | null {
    const walk = (from: number, to: number, at: (n: number) => [number, number, number]): [number, number, number] | null => {
      const step = to >= from ? 1 : -1;
      for (let n = from; n !== to + step; n += step) if (this.has(...at(n))) return at(n);
      return null;
    };
    if (dir === '-z') return walk(min[2], max[2], (n) => [u, v, n]);
    if (dir === '+z') return walk(max[2], min[2], (n) => [u, v, n]);
    if (dir === '+x') return walk(max[0], min[0], (n) => [n, v, u]);
    if (dir === '-x') return walk(min[0], max[0], (n) => [n, v, u]);
    return walk(max[1], min[1], (n) => [u, n, -v]);
  }

  private span(w: number): [number, number] {
    if (!Number.isInteger(w) || w < 1 || (w % 2 === 1) !== this.oddX) throw new Error(`width ${w} does not fit an ${this.oddX ? 'odd' : 'even'} x axis`);
    return this.oddX ? [-(w - 1) / 2, (w - 1) / 2] : [-w / 2, w / 2 - 1];
  }
}

// ============================================================================ bones

/** What a bone does in the walk cycle. */
export type GaitRole =
  | 'lift' | 'waist' | 'head' | 'legL' | 'legR' | 'armL' | 'armR' | 'gripL' | 'gripR'
  | 'neck' | 'hipFL' | 'hipFR' | 'hipBL' | 'hipBR' | 'kneeFL' | 'kneeFR' | 'kneeBL' | 'kneeBR'
  | 'wheel' | 'steer' | 'chassis';

/** Secondary motion: cloth, tails, halos. Angles in radians. */
export interface Motion {
  /** Sine sway amplitude per axis. */
  sway?: Vec3;
  /** Sway cycles per second. Default 0.3. */
  freq?: number;
  /** Sway phase offset, radians. */
  phase?: number;
  /** Constant spin per axis, radians per second. */
  spin?: Vec3;
  /** Vertical bob, world units. */
  bob?: number;
  /** Extra pitch at full walking speed (cloth streaming back). */
  stream?: number;
  /** Extra pitch per radian of leg swing (robe panels that make room for the knees). */
  step?: number;
}

export interface BoneDef {
  id: string;
  /** Absent = child of the model's root (or of the socket, for gear). */
  parent?: string;
  /** Pivot in the parent's space, world units. */
  at: Vec3;
  /** Rest rotation (Euler XYZ, radians). Poses are added on top. */
  rest?: Vec3;
  role?: GaitRole;
  /** Rolling radius of a 'wheel', world units. */
  radius?: number;
  motion?: Motion;
  /** The bone's voxels; a bone without them is a bare pivot. */
  sculpt?: (s: Sculpt) => void;
  /** Axes whose cell 0 is centred on the pivot, e.g. 'xz'. */
  odd?: string;
  /** Moves the lattice relative to the pivot, in cells. */
  shift?: Vec3;
  /** Stretches the finished mesh about the pivot (keeps gear clear of the body underneath). */
  scale?: Vec3;
  /** Brightness at the bottom of the bone relative to the top, a cheap painted gradient. Default 1. */
  fade?: number;
}

/** A named anchor other things attach to. */
export interface SocketDef {
  id: string;
  /** Absent = the model's root. */
  bone?: string;
  at: Vec3;
}

export interface LightDef {
  socket: string;
  color: number;
  intensity: number;
  distance: number;
}

/** Numbers behind the walk cycle. */
export interface Gait {
  /** Hip height = leg length, world units (0 for carts). */
  leg: number;
  /** Share of the leg above the knee; 1 = no knee. */
  thigh: number;
  /** Leg swing amplitude at `speed`, radians. */
  swing: number;
  /** Comfortable walking speed, world units per second. */
  speed: number;
}

export type EntityCategory = 'caravan' | 'faction' | 'beast' | 'reference';
export type RigFamily = 'humanoid' | 'quadruped' | 'cart';

export interface EntityDef {
  id: string;
  name: string;
  category: EntityCategory;
  family: RigFamily;
  bones: readonly BoneDef[];
  sockets: readonly SocketDef[];
  gait: Gait;
  /** Uniform model scale. Default 1. */
  scale?: number;
  /** Wearables it comes with. */
  gear?: readonly string[];
  /** Upper triangle limit for body plus default gear (empty cart). */
  budget: number;
  lights?: readonly LightDef[];
}

// ============================================================================ gear

export type WearableSlot = 'head' | 'outfit' | 'back' | 'hand' | 'saddle';
/** The anchors of the 1.8-voxel person rig, plus 'saddle' on pack animals. */
export type SocketId =
  | 'head' | 'torso' | 'back' | 'hips' | 'armL' | 'armR' | 'legL' | 'legR' | 'handL' | 'handR' | 'saddle';

export interface WearablePiece {
  socket: SocketId;
  bones: readonly BoneDef[];
}

export interface WearableDef {
  id: string;
  name: string;
  slot: WearableSlot;
  pieces: readonly WearablePiece[];
  /** Body bones it replaces while worn (the bun under a helmet). */
  hides?: readonly string[];
  /** Hand gear: carried upright like a staff, or pointing forward like a blade. */
  grip?: 'upright' | 'forward';
  /** Long robes shorten the stride: factor on the leg swing. */
  stride?: number;
  budget: number;
}

/** Build a fresh sculpt of a bone, or null for a bare pivot. */
export function sculptBone(bone: BoneDef): Sculpt | null {
  if (!bone.sculpt) return null;
  const s = new Sculpt(bone.odd);
  bone.sculpt(s);
  return s;
}
