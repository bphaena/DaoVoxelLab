/**
 * Hinged double doors for the town's 3x4 and 4x5 doorways: the models.
 *
 * Pure data, no three.js / DOM imports. swing.ts has the maths, rig.ts the three.js objects.
 *
 * A door stands in a wall one voxel thick and its FRONT faces +Z, like the prefabs. Each leaf is one
 * bone whose pivot is the bottom of its hinge edge, on the wall's INNER face: the left leaf (seen from
 * the front) fills x 0..w, the right one x -w..0, and both grow towards +Z from the pivot. That corner
 * is what lets a leaf swing inwards past 90 degrees without ever cutting into the jamb.
 */
import { CELL, type BoneDef, type Paint, type Sculpt, type Tone } from '../entities/schema';
import * as C from './palette';
import { GOLD, GOLD_LIGHT } from '../entities/palette';

export const DOOR_STYLES = ['village_timber_door', 'lacquer_pavilion_door', 'fortress_iron_gate'] as const;
export type DoorStyle = (typeof DOOR_STYLES)[number];
/** Doorway in voxels, width x height. */
export type DoorSize = '3x4' | '4x5';
export type LeafSide = 'left' | 'right';
export const LEAF_SIDES = ['left', 'right'] as const;

export interface DoorDef {
  /** 'village_timber_door:3x4'. */
  id: string;
  style: DoorStyle;
  size: DoorSize;
  name: string;
  /** Doorway it fills exactly, voxels. */
  width: number;
  height: number;
  /** Thickness of a leaf's slab, world units: what collides. Handles and studs stand proud of it. */
  thickness: number;
  leaves: Readonly<Record<LeafSide, BoneDef>>;
  /** Upper triangle limit for both leaves. */
  budget: number;
}

/** Cells of the slab, front to back. */
const SLAB = 3;
const FRONT = SLAB - 1;

/** Draws one leaf: x counts from the hinge (0) to the meeting edge (w - 1) whichever side it is on. */
class Leaf {
  constructor(private readonly s: Sculpt, readonly w: number, readonly h: number, readonly right: boolean) {}
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, paint: Paint): this {
    const tone: Paint = typeof paint === 'function' ? (x, y, z) => paint(this.right ? -1 - x : x, y, z) : paint;
    if (this.right) this.s.box(-1 - x1, -1 - x0, y0, y1, z0, z1, tone);
    else this.s.box(x0, x1, y0, y1, z0, z1, tone);
    return this;
  }
  /** Rails and stiles all round, `t` cells wide. */
  frame(t: number, z0: number, z1: number, paint: Paint): this {
    const { w, h } = this;
    return this.box(0, w - 1, 0, t - 1, z0, z1, paint).box(0, w - 1, h - t, h - 1, z0, z1, paint).box(0, t - 1, t, h - t - 1, z0, z1, paint).box(w - t, w - 1, t, h - t - 1, z0, z1, paint);
  }
  /** Flat paint on the cells showing at the front or back of a w x h window; null leaves a cell alone. */
  paint(dir: '+z' | '-z', x0: number, y0: number, w: number, h: number, tone: (x: number, y: number) => Tone | null): this {
    const from = this.right ? -x0 - w : x0, tones: Tone[] = [], key: Record<string, Tone> = {};
    const rows = Array.from({ length: h }, (_, r) => {
      const row = Array.from({ length: w }, (_, i) => {
        const u = from + i, t = tone(this.right ? -1 - u : u, y0 + h - 1 - r);
        if (t === null) return '.';
        if (!tones.includes(t)) key[String.fromCharCode(97 + tones.push(t) - 1)] = t;
        return String.fromCharCode(97 + tones.indexOf(t));
      });
      return (dir === '-z' ? row.reverse() : row).join('');
    });
    this.s.decal(dir, from + Math.floor(w / 2), y0, rows, key);
    return this;
  }
  erase(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): this {
    if (this.right) this.s.erase(-1 - x1, -1 - x0, y0, y1, z0, z1);
    else this.s.erase(x0, x1, y0, y1, z0, z1);
    return this;
  }
}

/** Ring pull hanging from a boss, centred on column x. */
function ringPull(l: Leaf, x: number, y: number, plate: Tone, ring: Tone): void {
  l.box(x - 1, x + 1, y - 1, y + 1, SLAB, SLAB, plate).box(x, x, y, y, SLAB + 1, SLAB + 1, ring);
  l.box(x - 1, x + 1, y - 5, y - 5, SLAB, SLAB, ring).box(x - 2, x - 2, y - 4, y - 2, SLAB, SLAB, ring).box(x + 2, x + 2, y - 4, y - 2, SLAB, SLAB, ring);
}

// ============================================================================ village timber

function timber(l: Leaf): void {
  const { w, h } = l, tones = [C.DOOR_PLANK, C.DOOR_PLANK_LIGHT, C.DOOR_PLANK, C.DOOR_PLANK_DARK];
  // Four broad planks with a shadow gap between them; no two neighbours the same shade.
  const plank = (x: number): number => Math.min(3, Math.floor(x / 6));
  const gap = (x: number): boolean => x % 6 === 5 && x < w - 1;
  l.box(0, w - 1, 0, h - 1, 0, 1, (x) => (gap(x) ? C.DOOR_GROOVE : tones[plank(x)]));
  l.box(0, w - 1, 0, h - 1, FRONT, FRONT, (x) => (gap(x) ? null : tones[(plank(x) + (l.right ? 2 : 0)) % 4]));
  // Ledges across the back, let in so that face stays flush with the wall.
  l.erase(0, w - 1, 0, h - 1, 0, 0);
  for (const y of [6, 29, 52]) l.box(1, w - 2, y, y + 4, 0, 0, C.DOOR_PLANK_DARK);
  // Strap hinges: long iron tongues ending in a spear point, riveted through each plank.
  for (const y of [8, 54]) {
    l.box(0, 15, y, y + 2, SLAB, SLAB, C.DOOR_IRON).box(16, 17, y - 1, y + 3, SLAB, SLAB, C.DOOR_IRON).box(18, 18, y, y + 2, SLAB, SLAB, C.DOOR_IRON).box(19, 19, y + 1, y + 1, SLAB, SLAB, C.DOOR_IRON);
    for (const x of [2, 8, 14]) l.box(x, x, y + 1, y + 1, SLAB + 1, SLAB + 1, C.DOOR_IRON_LIGHT);
  }
  // Worn iron kick plate and a ring pull by the meeting edge.
  l.box(1, w - 2, 1, 4, SLAB, SLAB, C.DOOR_IRON_DARK);
  for (const x of [3, 11, 20]) l.box(x, x, 2, 3, SLAB, SLAB, C.DOOR_IRON_LIGHT);
  ringPull(l, w - 4, 33, C.DOOR_IRON, C.DOOR_IRON_LIGHT);
  if (!l.right) l.box(w - 5, w - 1, 37, 39, SLAB, SLAB, C.DOOR_IRON).box(w - 3, w - 3, 38, 38, SLAB, SLAB, C.DOOR_IRON_DARK);
  else l.box(w - 4, w - 1, 37, 39, SLAB, SLAB, C.DOOR_IRON);
}

// ============================================================================ lacquer pavilion

/** Nested lantern-frame lattice ("denglong kuang") over a w x h window. */
function lattice(u: number, v: number, w: number, h: number): boolean {
  const du = Math.min(u, w - 1 - u), dv = Math.min(v, h - 1 - v), inset = Math.min(du, dv);
  const outer = 3, inner = 7;
  if (inset === outer) return true;
  const midU = u === Math.floor(w / 2) || u === Math.ceil(w / 2) - 1, midV = v === Math.floor(h / 2) || v === Math.ceil(h / 2) - 1;
  if (w > 2 * inner + 3 && inset === inner) return true;
  // Short ties from the window frame to the first ring, and from ring to ring.
  const ties = (midU || du === outer) && dv < outer || (midV || dv === outer) && du < outer;
  const quarter = h > 30 && (v === Math.floor(h / 4) || v === h - 1 - Math.floor(h / 4));
  const core = w > 2 * inner + 3 ? inner : outer;
  return ties || (quarter && du < core) || (midV && inset > outer && du < core) || (midU && dv > outer && dv < core);
}

function lacquer(l: Leaf): void {
  const { w, h } = l, t = 3, rail = Math.round(h * 0.36);
  l.box(0, w - 1, 0, h - 1, 1, 1, C.LACQUER_DARK);
  l.frame(t, 0, FRONT, C.LACQUER).box(t, w - t - 1, rail, rail + 4, 0, FRONT, C.LACQUER);
  // Window: paper behind a lattice.
  const wx = t, wy = rail + 5, ww = w - 2 * t, wh = h - t - wy;
  l.box(wx, wx + ww - 1, wy, wy + wh - 1, 1, 1, C.PAPER);
  // Real bars in front; behind, their shadow on the paper is enough.
  const bars = (x: number, y: number): Tone | null => (lattice(x - wx, y - wy, ww, wh) ? C.LACQUER_LIGHT : null);
  l.box(wx, wx + ww - 1, wy, wy + wh - 1, FRONT, FRONT, bars);
  // The grand size has room for a gilded lozenge in the middle of each window.
  if (ww > 20) {
    const mx = wx + ww / 2, my = wy + Math.floor(wh / 2), far = (x: number, y: number): number => Math.abs(x + 0.5 - mx) + Math.abs(y + 0.5 - my) * 0.6;
    l.paint('+z', mx - 4, my - 7, 8, 14, (x, y) => (far(x, y) <= 4.4 && far(x, y) > 3.2 ? GOLD : far(x, y) < 1.4 ? GOLD_LIGHT : null));
  }
  // Gold fillet round the window, both sides.
  const fillet = (x: number, y: number): boolean => x === wx || x === wx + ww - 1 || y === wy || y === wy + wh - 1;
  l.box(wx, wx + ww - 1, wy, wy + wh - 1, FRONT, FRONT, (x, y) => (fillet(x, y) ? GOLD : null));
  // Apron panel with a gilded ruyi cloud, raised on the front and plain behind.
  const py = t + 1, ph = rail - t - 2, pw = ww - 2, cx = Math.floor(w / 2), cy = py + Math.floor(ph / 2);
  l.box(t + 1, t + pw, py, py + ph - 1, 0, FRONT, C.LACQUER_LIGHT).box(t + 2, t + pw - 1, py + 1, py + ph - 2, FRONT, FRONT, C.LACQUER_DARK).erase(t + 2, t + pw - 1, py + 1, py + ph - 2, 0, 0);
  const cloud = ['....##....', '...#..#...', '.##.##.##.', '#..#..#..#', '#.##..##.#', '.#......#.', '..##..##..', '....##....'];
  cloud.forEach((row, r) => { for (let i = 0; i < row.length; i++) if (row[i] === '#') l.box(cx - 5 + i, cx - 5 + i, cy + 3 - r, cy + 3 - r, SLAB, SLAB, GOLD); });
  l.box(cx - 1, cx, cy - 1, cy, SLAB, SLAB, GOLD_LIGHT);
  l.paint('-z', wx, wy, ww, wh, (x, y) => (fillet(x, y) ? GOLD : bars(x, y) === null ? null : C.LACQUER));
  // Gilded shoe and head plates, studded middle rail, ring pull on a lotus boss.
  l.box(1, w - 1, 0, 1, SLAB, SLAB, GOLD).box(1, w - 1, h - 2, h - 1, SLAB, SLAB, GOLD);
  for (let x = 4; x < w - 8; x += 4) l.box(x, x + 1, rail + 2, rail + 3, SLAB, SLAB, GOLD);
  l.box(w - 6, w - 2, rail, rail + 4, SLAB, SLAB, GOLD);
  ringPull(l, w - 4, rail + 2, GOLD_LIGHT, GOLD_LIGHT);
  // Hinge straps.
  for (const y of [Math.round(h * 0.12), Math.round(h * 0.86)]) l.box(0, 2, y, y + 3, SLAB, SLAB, GOLD);
}

// ============================================================================ fortress gate

function fortress(l: Leaf): void {
  const { w, h } = l;
  // Three massive baulks of black oak in an iron frame.
  const baulk = (x: number): number => (x < 9 ? 0 : x < 15 ? 1 : 2), seam = (x: number): boolean => x === 9 || x === 15;
  l.box(0, w - 1, 0, h - 1, 0, 1, (x) => (seam(x) ? C.DOOR_IRON_DARK : [C.DARK_OAK, C.DARK_OAK_LIGHT, C.DARK_OAK_DARK][baulk(x)]));
  l.frame(3, 0, FRONT, C.DOOR_IRON);
  // Cross bands, riveted; the same on both sides.
  const bands = [14, 30];
  for (const y of bands) l.box(3, w - 4, y, y + 3, FRONT, FRONT, C.DOOR_IRON);
  // Barred spy window.
  const x0 = 7, x1 = 16, y0 = 42, y1 = 52;
  l.box(x0 - 2, x1 + 2, y0 - 2, y1 + 2, FRONT, FRONT, C.DOOR_IRON_DARK).erase(x0, x1, y0, y1, 0, FRONT);
  for (const x of [8, 11, 14]) l.box(x, x + 1, y0, y1, 1, 1, C.DOOR_IRON_LIGHT);
  l.box(x0, x1, 47, 47, 1, 1, C.DOOR_IRON);
  // Studs: bosses two cells square in the field, painted rivets on the frame.
  const boss = (x: number, y: number): void => { l.box(x, x + 1, y, y + 1, SLAB, SLAB, C.DOOR_IRON_LIGHT); };
  for (const y of bands) for (const x of [5, 11, 17]) boss(x, y + 1);
  for (const y of [7, 22]) for (const x of [5, 11, 17]) l.box(x, x + 1, y, y + 1, FRONT, SLAB, C.DOOR_IRON_LIGHT);
  const rivet = (x: number, y: number): Tone | null => ((x === 1 || x === w - 2) && y % 9 === 4 || (y === 1 || y === h - 2) && x % 5 === 1 && x > 1 && x < w - 2 ? C.DOOR_IRON_LIGHT : null);
  l.paint('+z', 0, 0, w, h, rivet).paint('-z', 0, 0, w, h, rivet);
  // Lock plate on one leaf, bolt on the other, ring pulls on both.
  if (l.right) l.box(w - 6, w - 1, 31, 36, SLAB, SLAB, C.DOOR_IRON_DARK).box(w - 4, w - 3, 33, 34, SLAB, SLAB, 0x14151a);
  else l.box(w - 9, w - 1, 32, 34, SLAB, SLAB, C.DOOR_IRON_LIGHT).box(w - 7, w - 6, 31, 35, SLAB, SLAB, C.DOOR_IRON_DARK);
  ringPull(l, w - 6, 25, C.DOOR_IRON_DARK, C.DOOR_IRON_LIGHT);
}

// ============================================================================ catalog

const STYLES: Readonly<Record<DoorStyle, { name: string; sizes: readonly DoorSize[]; draw: (l: Leaf) => void; budget: number }>> = {
  village_timber_door: { name: 'Village Timber Door', sizes: ['3x4'], draw: timber, budget: 2800 },
  lacquer_pavilion_door: { name: 'Lacquer Pavilion Door', sizes: ['3x4', '4x5'], draw: lacquer, budget: 4800 },
  fortress_iron_gate: { name: 'Fortress Iron Gate', sizes: ['3x4'], draw: fortress, budget: 3200 },
};

function defineDoor(style: DoorStyle, size: DoorSize): DoorDef {
  const { name, draw, budget } = STYLES[style], [width, height] = size.split('x').map(Number);
  const w = width / 2 / CELL, h = height / CELL;
  const leaf = (side: LeafSide): BoneDef => ({
    id: side, at: [side === 'left' ? -width / 2 : width / 2, 0, HINGE_Z], fade: 0.88,
    sculpt: (s) => draw(new Leaf(s, w, h, side === 'right')),
  });
  return { id: `${style}:${size}`, style, size, name: size === '4x5' ? `Grand ${name}` : name, width, height, thickness: SLAB * CELL, leaves: { left: leaf('left'), right: leaf('right') }, budget };
}

/** The inner face of a wall one voxel thick, seen from the middle of the doorway. */
export const HINGE_Z = -0.5;

export const DOORS: readonly DoorDef[] = DOOR_STYLES.flatMap((style) => STYLES[style].sizes.map((size) => defineDoor(style, size)));

/** `getDoor('lacquer_pavilion_door', '4x5')` or `getDoor('lacquer_pavilion_door:4x5')`. */
export function getDoor(id: string, size: DoorSize = '3x4'): DoorDef {
  const key = id.includes(':') ? id : `${id}:${size}`, def = DOORS.find((d) => d.id === key);
  if (!def) throw new Error(`unknown door '${key}'`);
  return def;
}
