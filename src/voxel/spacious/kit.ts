/**
 * Spacious authoring kit: everything the twelve roomy buildings share on top of BlueprintBuilder.
 * Wide portals, three-wide stairs, roof trusses, and a `RoomKit` that records the furniture
 * (`propPlacements`) and the rooms of a building next to its voxels. Pure logic.
 */
import { BlockId as B } from '../blocks';
import {
  defineBlueprint, type BlueprintBuilder, type BlueprintSpec, type DraftBlueprint, type Paint, type Rect, type WallStyle,
} from '../prefabs/builder';
import { CarveAir, SOCKET_HEIGHT, SOCKET_WIDTH, type FootprintId, type PrefabBlueprint, type SocketSide } from '../prefabs/schema';
import { getProp } from '../props/catalog';
import { hangingY, propDims, rotatedFootprint, type PropRotation } from '../props/placement';
import { MICRO } from '../props/schema';

// ============================================================================ the spatial rules

/** The hard spatial rules of the pack. `tests/spacious.test.ts` holds every building to them. */
export const SPACE_RULES = {
  footprints: ['M_SQ', 'M_RECT', 'L_SQ', 'L_RECT'] as readonly FootprintId[],
  doorWidth: SOCKET_WIDTH,
  doorHeight: SOCKET_HEIGHT,
  /** Air above every walkable cell of a room, lamps and beams included. */
  minCeiling: 5,
  /** Clear height at the highest point of a room of each kind. */
  peak: { room: 5, hall: 6, vault: 9 } as Readonly<Record<RoomKind, number>>,
  /** Free voxels beside any side of a prop that is not pushed up against something. */
  aisle: 2,
  /** Self-lit voxels (lanterns, crystals, fires) one building may add to its town. */
  glow: { min: 6, max: 34 },
} as const;

export type RoomKind = 'room' | 'hall' | 'vault';

/** One interior room: an inclusive rectangle of feet cells at height `y`. */
export interface SpaciousRoom extends Rect {
  name: string;
  y: number;
  /** `hall`: a main room. `vault`: a main room open to the rafters. `room`: everything smaller. */
  kind: RoomKind;
}

/** A micro-prop in LOCAL blueprint space: same fields and conventions as `PlacedProp`. */
export interface PropPlacement {
  propId: string;
  x: number;
  y: number;
  z: number;
  rot: PropRotation;
  variant?: string;
  tag?: string;
}

export interface SpaciousExtras {
  propPlacements: readonly PropPlacement[];
  rooms: readonly SpaciousRoom[];
}
export type SpaciousDraft = DraftBlueprint & SpaciousExtras;
export type SpaciousBlueprint = PrefabBlueprint & SpaciousExtras;

// ============================================================================ furniture + rooms

interface PropOptions {
  /** Feet height of the floor it stands on. Default 1. */
  y?: number;
  rot?: PropRotation;
  variant?: string;
  tag?: string;
}

/** Collects what stands in a building while its voxels are being drawn. */
export class RoomKit {
  readonly props: PropPlacement[] = [];
  readonly rooms: SpaciousRoom[] = [];

  room(name: string, kind: RoomKind, r: Rect, y = 1): void {
    this.rooms.push({ name, kind, y, ...r });
  }

  /** Prop with its middle at (cx, cz); whole numbers are voxel corners, halves voxel centres. */
  centre(propId: string, cx: number, cz: number, o: PropOptions = {}): void {
    const rot = o.rot ?? 0, foot = rotatedFootprint(getProp(propId), rot);
    const p: PropPlacement = { propId, x: cx - foot.w / 2, y: o.y ?? 1, z: cz - foot.d / 2, rot };
    if (o.variant !== undefined) p.variant = o.variant;
    if (o.tag !== undefined) p.tag = o.tag;
    this.props.push(p);
  }

  /**
   * Prop with its back to a wall, facing the room. `line` is the row of free cells along that
   * wall (its x for E / W, its z for N / S), `along` the prop's middle in the other direction.
   */
  flush(propId: string, wall: SocketSide, line: number, along: number, o: Omit<PropOptions, 'rot'> = {}): void {
    const half = (propDims(getProp(propId), o.variant).z * MICRO) / 2;
    switch (wall) {
      case 'N': return this.centre(propId, along, line + half, { ...o, rot: 0 });
      case 'E': return this.centre(propId, line + 1 - half, along, { ...o, rot: 1 });
      case 'S': return this.centre(propId, along, line + 1 - half, { ...o, rot: 2 });
      case 'W': return this.centre(propId, line + half, along, { ...o, rot: 3 });
    }
  }

  /** Red paper lantern hung under the block at height `beamY`. */
  lamp(x: number, z: number, beamY: number): void {
    this.centre('hanging_paper_lantern', x + 0.5, z + 0.5, { y: hangingY(getProp('hanging_paper_lantern'), beamY) });
  }
}

export interface SpaciousSpec extends Omit<BlueprintSpec, 'height' | 'build'> {
  build(b: BlueprintBuilder, k: RoomKit): void;
}

/** Tallest building the pack may define: leaves room above the ground of a 64-high world. */
const MAX_HEIGHT = 44;

/** Build once to see how tall it gets, then again in a grid that fits it exactly. */
export function defineSpacious(spec: SpaciousSpec): SpaciousDraft {
  let kit = new RoomKit();
  const draw = (height: number): DraftBlueprint =>
    defineBlueprint({ ...spec, height, build: (b) => spec.build(b, (kit = new RoomKit())) });
  const tall = draw(MAX_HEIGHT);
  let top = 0;
  tall.grid.forEach((x, y, z) => { if (y > top && tall.grid.isBlock(x, y, z)) top = y; });
  return { ...draw(top + 1), propPlacements: kit.props, rooms: kit.rooms };
}

// ============================================================================ walls and openings

/** Dark timber frame, tall paper windows three voxels wide. */
export const TIMBER: WallStyle = {
  corner: B.WoodDark, post: B.WoodDark, bay: 4, fill: B.Plaster, base: B.Stone, beam: B.WoodDark, windowRows: [2, 3, 4], windowHalf: 1,
};
/** The same in lacquer, for buildings that want to be looked at. */
export const LACQUER: WallStyle = { ...TIMBER, corner: B.Vermilion, post: B.Vermilion };

const step = (out: SocketSide): number => (out === 'S' || out === 'E' ? 1 : -1);

export interface PortalOptions {
  /** Middle voxel of the opening. */
  x: number;
  z: number;
  /** The way out. */
  out: SocketSide;
  y?: number;
  /** Voxels to either side of the middle: 1 = 3 wide, 2 = 5 wide. Default 1. */
  half?: number;
  /** Clear height. Default 4. */
  tall?: number;
  jamb?: Paint;
  /** Gold name plaque on the lintel. Default false. */
  plaque?: boolean;
  /** Lights hung outside from both ends of the lintel. Default none. */
  lantern?: B | null;
}

/** An opening at least 3 wide and 4 high through a one-thick wall, with jambs and a lintel. */
export function portal(b: BlueprintBuilder, o: PortalOptions): void {
  const y = o.y ?? 1, half = o.half ?? 1, tall = o.tall ?? SOCKET_HEIGHT, jamb = o.jamb ?? B.WoodDark;
  const alongX = o.out === 'N' || o.out === 'S', s = step(o.out);
  const put = (t: number, h: number, d: number, p: Paint): void => (alongX ? b.set(o.x + t, y + h, o.z + d * s, p) : b.set(o.x + d * s, y + h, o.z + t, p));
  for (let h = 0; h < tall; h++) {
    for (let t = -half; t <= half; t++) put(t, h, 0, CarveAir);
    for (const t of [-half - 1, half + 1]) put(t, h, 0, jamb);
  }
  for (let t = -half - 1; t <= half + 1; t++) put(t, tall, 0, o.plaque && Math.abs(t) < half ? B.GoldTrim : jamb);
  if (o.lantern) for (const t of [-half - 1, half + 1]) put(t, tall, 1, o.lantern);
}

// ============================================================================ stairs, rails, trusses

/**
 * Three-wide flight climbing one voxel per step. (x, z) is the middle of the first step and `dir`
 * the way up; the last step is level with a floor slab at `y + steps - 1`. Five voxels of air are
 * cut above every step, through whatever floor is in the way.
 */
export function stairs(b: BlueprintBuilder, x: number, z: number, dir: SocketSide, steps: number, y = 1, paint: Paint = B.WoodPlank): void {
  const dx = dir === 'E' ? 1 : dir === 'W' ? -1 : 0, dz = dir === 'S' ? 1 : dir === 'N' ? -1 : 0;
  for (let i = 0; i < steps; i++) for (let t = -1; t <= 1; t++) {
    const px = x + dx * i + (dz ? t : 0), pz = z + dz * i + (dx ? t : 0);
    b.column(px, pz, y, y + i, i > 0 ? (_x, py) => (py < y + i ? B.WoodDark : typeof paint === 'function' ? paint(px, py, pz) : paint) : paint);
    b.column(px, pz, y + i + 1, y + i + 5, CarveAir);
  }
}

/** Waist-high rail with lacquered posts at its ends and every fourth voxel. */
export function rail(b: BlueprintBuilder, x0: number, z0: number, x1: number, z1: number, y: number, post: B = B.Vermilion, bar: B = B.WoodDark): void {
  const len = Math.max(x1 - x0, z1 - z0);
  b.fill(x0, y, z0, x1, y, z1, (x, _y, z) => {
    const t = x - x0 + (z - z0);
    return t === 0 || t === len || t % 4 === 0 ? post : bar;
  });
}

/**
 * Roof truss from wall to wall: tie beam at `y`, a king post in the middle and two queen posts
 * up to the tiles. Call after the roof is on. `along` is the way the beam runs.
 */
export function truss(b: BlueprintBuilder, along: 'x' | 'z', at: number, from: number, to: number, y: number, wood: B = B.WoodDark): void {
  // Free cells only: a beam that runs into the slope ends there instead of showing through the tiles.
  for (let t = from; t <= to; t++) {
    const [x, z] = along === 'x' ? [t, at] : [at, t];
    if (!b.grid.isBlock(x, y, z)) b.set(x, y, z, wood);
  }
  const mid = (from + to) >> 1, quarter = Math.max(2, Math.round((to - from) / 4));
  for (const t of [mid, mid - quarter, mid + quarter]) {
    const [x, z] = along === 'x' ? [t, at] : [at, t];
    let top = y + 1;
    while (top < b.h && !b.grid.isBlock(x, top, z)) top++;
    // No room for a post: `fill` would swap the ends round and eat the tiles.
    if (top > y + 1 && top < b.h) b.fill(x, y + 1, z, x, top - 1, z, wood);
  }
}

/** Lantern at height `y` on a cord from whatever is above it. Call after the roof is on. */
export function pendant(b: BlueprintBuilder, x: number, z: number, y: number, light: B = B.Lantern): void {
  let top = y + 1;
  while (top < b.h && !b.grid.isBlock(x, top, z)) top++;
  if (top > y + 1 && top < b.h) b.column(x, z, y + 1, top - 1, B.WoodDark);
  b.set(x, y, z, light);
}

/** Row of posts on stone feet, from the ground up to `y1`. */
export function posts(b: BlueprintBuilder, cells: readonly (readonly [number, number])[], y1: number, wood: B = B.Vermilion, y0 = 1): void {
  for (const [x, z] of cells) {
    b.set(x, y0, z, B.Stone);
    b.column(x, z, y0 + 1, y1, wood);
  }
}

/** Carpet or inlay: a coloured floor strip with a contrasting border. */
export function carpet(b: BlueprintBuilder, r: Rect, y: number, field: Paint, border: Paint = B.GoldTrim): void {
  b.slab(r, y, field);
  b.ring(r, y, border);
}

/**
 * Claim the air of a room that is open to the street: every untouched cell of `r` from `y` up to
 * the first block becomes room air, so the building stays open wherever it is stamped.
 */
export function hollow(b: BlueprintBuilder, r: Rect, y = 1): void {
  for (let z = r.z0; z <= r.z1; z++) for (let x = r.x0; x <= r.x1; x++) {
    let top = y;
    while (top < b.h && !b.grid.isBlock(x, top, z)) top++;
    if (top < b.h && top > y) b.column(x, z, y, top - 1, CarveAir);
  }
}
