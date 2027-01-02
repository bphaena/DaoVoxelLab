/**
 * PropField — the live furniture of a world: which micro-props stand where, which of them are
 * in pieces, and the invisible Barrier voxels that give the intact ones their collision.
 *
 * Pure (no three.js, no DOM): the renderer follows it through `onChange`, the voxel system
 * shatters through it, the hammer and the village builders restore through it.
 *
 * Barrier bookkeeping: an intact solid prop keeps `BlockId.Barrier` in each of its `cells`;
 * shattering clears them and restoring lays them again. Barrier is never part of a building's
 * blueprint, so furniture is never "prefab damage" and the registry's repair never fights it.
 *
 * Loose props (`def.movable`) have a third state: `away`. `lift(id)` takes one off its home spot
 * (its Barrier cells go with it) and `away` is where it is now, a pose `loose.ts` moves. An away
 * prop is out of place, so it counts with the shattered ones as needing repair, and every
 * restore puts it back on its home spot.
 */
import type { Vec3i } from '../../types';
import { BlockId } from '../blocks';
import type { VoxelWorld } from '../VoxelWorld';
import { getProp } from './catalog';
import { propBounds, rotatedFootprint, type Bounds, type PlacedProp, type PropRotation, type Vec3 } from './placement';
import type { MicroPropDef } from './schema';
import { shatterPropsInRadius, type MicroDebris, type ShatterOptions } from './shatter';

/** Where a loose prop is while it is off its home spot: its base centre and its turn (radians, clockwise from above). */
export interface LoosePose {
  pos: Vec3;
  yaw: number;
}

/** Axis-aligned box in world space (a body that must not be walled in). */
export interface AABB {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}
/** One box or several (the player plus every villager). */
export type Avoid = AABB | readonly AABB[];

export interface FieldProp extends PlacedProp {
  /** Index in `field.props`, stable for the life of the field. */
  id: number;
  /** What the game calls it, e.g. 'magistrate_desk', 'jail_bars', 'notice_board', 'spirit_crystal'; '' for plain decor. */
  tag: string;
  /** Sim PlaceId of the building it is in ('hall', 'inn', 'bakery', 'forge', 'barracks', ...) or null. */
  place: string | null;
  /** PrefabRegistry id of the building that owns it (-1 if none: only the hammer or a reset restores it). */
  prefabId: number;
  shattered: boolean;
  /** Barrier voxels it occupies while intact and at home ([] for non-blocking props). */
  cells: Vec3i[];
  /** Loose props only: where it lies or flies while it is off its home spot. Absent at home and once shattered. */
  away?: LoosePose;
}

/** What a prop needs before the field gives it an id and its cells. */
export type PropSeed = PlacedProp & { tag?: string; place?: string | null; prefabId?: number };

export interface ShatterReport {
  shattered: FieldProp[];
  debris: MicroDebris[];
}

/** What breaking one loose prop on purpose may carry. */
export interface BreakOptions {
  /** Where the blow came from: the pieces fly away from it. Default: the prop's own middle. */
  from?: Vec3;
  /** Speed of the pieces. Default 6. */
  force?: number;
}

/** Voxels of repair work one shattered or displaced prop stands for (builders' jobs and the hammer's credit). */
export const PROP_REPAIR_COST = 8;

/** How much of a voxel a prop must fill for that voxel to block bodies. */
const MIN_SPAN_XZ = 0.4;
const MIN_SPAN_Y = 0.4;
const overlap = (lo: number, hi: number, cell: number): number => Math.min(hi, cell + 1) - Math.max(lo, cell);

/**
 * The voxels a solid prop blocks: every cell its box covers well enough (slivers at the edge of
 * a centred prop do not count; thin things such as jail bars still block the cell they stand in).
 */
export function barrierCells(def: MicroPropDef, p: PlacedProp): Vec3i[] {
  if (def.solid === false) return [];
  const b = propBounds(def, p);
  const needX = Math.min(MIN_SPAN_XZ, (b.max.x - b.min.x) * 0.8), needZ = Math.min(MIN_SPAN_XZ, (b.max.z - b.min.z) * 0.8);
  const needY = Math.min(MIN_SPAN_Y, (b.max.y - b.min.y) * 0.8);
  const cells: Vec3i[] = [];
  for (let y = Math.floor(b.min.y); y < b.max.y; y++) {
    if (overlap(b.min.y, b.max.y, y) < needY - 1e-6) continue;
    for (let z = Math.floor(b.min.z); z < b.max.z; z++) {
      if (overlap(b.min.z, b.max.z, z) < needZ - 1e-6) continue;
      for (let x = Math.floor(b.min.x); x < b.max.x; x++) {
        if (overlap(b.min.x, b.max.x, x) >= needX - 1e-6) cells.push({ x, y, z });
      }
    }
  }
  return cells;
}

const boxHitsCell = (a: AABB, c: Vec3i): boolean =>
  a.maxX > c.x && a.minX < c.x + 1 && a.maxY > c.y && a.minY < c.y + 1 && a.maxZ > c.z && a.minZ < c.z + 1;

const outside = (v: number, lo: number, hi: number): number => (v < lo ? lo - v : v > hi ? v - hi : 0);
const distanceToBox = (b: Bounds, x: number, y: number, z: number): number =>
  Math.hypot(outside(x, b.min.x, b.max.x), outside(y, b.min.y, b.max.y), outside(z, b.min.z, b.max.z));

/** An away prop as a placed prop: where it lies, turned to the nearest quarter (for its pieces and the blast test). */
export function placedAt(def: MicroPropDef, p: PlacedProp, pose: LoosePose): PlacedProp {
  const rot = ((Math.round(pose.yaw / (Math.PI / 2)) % 4) + 4) % 4 as PropRotation;
  const { w, d } = rotatedFootprint(def, rot);
  const placed: PlacedProp = { propId: p.propId, x: pose.pos.x - w / 2, y: pose.pos.y, z: pose.pos.z - d / 2, rot };
  if (p.variant !== undefined) placed.variant = p.variant;
  return placed;
}

export class PropField {
  readonly props: FieldProp[] = [];
  /** Voxels of repair work one shattered prop stands for (PROP_REPAIR_COST). */
  readonly repairCost = PROP_REPAIR_COST;
  private readonly bounds: Bounds[] = [];
  private readonly listeners = new Set<(prop: FieldProp, shattered: boolean) => void>();
  /** Props needing repair (shattered or away) per prefab id and in total, kept in step so the damage watcher can poll cheaply. */
  private readonly down = new Map<number, number>();
  private downTotal = 0;
  /** Of those, the ones that are whole and only away from home, per prefab id (untidy, not broken). */
  private readonly awayBy = new Map<number, number>();

  /** Takes the props as intact and lays their Barrier cells into `world`. */
  constructor(
    private readonly world: VoxelWorld,
    seeds: readonly PropSeed[] = [],
  ) {
    for (const s of seeds) {
      const def = getProp(s.propId);
      const prop: FieldProp = {
        propId: s.propId, x: s.x, y: s.y, z: s.z, rot: s.rot ?? 0,
        id: this.props.length,
        tag: s.tag ?? '',
        place: s.place ?? null,
        prefabId: s.prefabId ?? -1,
        shattered: false,
        cells: barrierCells(def, s),
      };
      if (s.variant !== undefined) prop.variant = s.variant;
      this.props.push(prop);
      this.bounds.push(propBounds(def, prop));
      this.lay(prop);
    }
  }

  /**
   * One more prop, intact, after the field was made (doors, added once every building stands).
   * Ids are indices, so props added later never renumber the ones before.
   */
  add(s: PropSeed): FieldProp {
    const def = getProp(s.propId);
    const prop: FieldProp = {
      propId: s.propId, x: s.x, y: s.y, z: s.z, rot: s.rot ?? 0,
      id: this.props.length,
      tag: s.tag ?? '',
      place: s.place ?? null,
      prefabId: s.prefabId ?? -1,
      shattered: false,
      cells: barrierCells(def, s),
    };
    if (s.variant !== undefined) prop.variant = s.variant;
    this.props.push(prop);
    this.bounds.push(propBounds(def, prop));
    this.lay(prop);
    return prop;
  }

  /** World-space box of a prop. */
  boundsOf(id: number): Bounds {
    return this.bounds[id];
  }

  /** Centre of a prop's box. */
  centerOf(id: number): Vec3 {
    const b = this.bounds[id];
    return { x: (b.min.x + b.max.x) / 2, y: (b.min.y + b.max.y) / 2, z: (b.min.z + b.max.z) / 2 };
  }

  // ------------------------------------------------------------------ breaking

  /**
   * A blast: every intact prop with a sub-voxel inside the sphere shatters whole. Returns the
   * props that broke and their flying pieces. This is the only way gameplay breaks fixed
   * furniture.
   *
   * A loose prop is tested where it is now, and against its own share of the radius
   * (`movable.breaks.blast`): a stool outside the blast's core is thrown, not broken.
   */
  shatterInSphere(center: Vec3, radius: number, options?: ShatterOptions): ShatterReport {
    if (!(radius > 0)) return { shattered: [], debris: [] };
    const near: FieldProp[] = [];
    let loose: FieldProp[] | null = null;
    for (const p of this.props) {
      if (p.shattered) continue;
      if (getProp(p.propId).movable) {
        const c = p.away ? p.away.pos : this.bounds[p.id].min;
        if (Math.abs(c.x - center.x) <= radius + 2 && Math.abs(c.z - center.z) <= radius + 2) (loose ??= []).push(p);
      } else if (distanceToBox(this.bounds[p.id], center.x, center.y, center.z) <= radius) near.push(p);
    }
    const report: ShatterReport = { shattered: [], debris: [] };
    if (near.length > 0) {
      const { destroyed, debris } = shatterPropsInRadius(near, center, radius, options);
      for (const p of destroyed) this.setShattered(p, true);
      report.shattered = destroyed;
      report.debris = debris;
    }
    if (loose) {
      const force = options?.force ?? 4 + radius * 1.2;
      for (const p of loose) {
        const def = getProp(p.propId), where = p.away ? placedAt(def, p, p.away) : p;
        const hit = shatterPropsInRadius([where], center, radius * def.movable!.breaks.blast, { force, maxPiecesPerProp: options?.maxPiecesPerProp });
        if (hit.destroyed.length === 0) continue;
        this.setShattered(p, true);
        report.shattered.push(p);
        for (const d of hit.debris) report.debris.push(d);
      }
    }
    return report;
  }

  /**
   * Take a loose prop off its home spot: its Barrier cells are cleared and `away` is where it
   * is from now on (the caller moves that pose). False for fixed furniture, a shattered prop
   * or one that is away already.
   */
  lift(id: number): boolean {
    const p = this.props[id];
    if (!p || p.shattered || p.away || !getProp(p.propId).movable) return false;
    const b = this.bounds[id];
    p.away = { pos: { x: (b.min.x + b.max.x) / 2, y: b.min.y, z: (b.min.z + b.max.z) / 2 }, yaw: ((p.rot ?? 0) * Math.PI) / 2 };
    this.count(p, 1);
    this.countAway(p, 1);
    this.clearCells(p);
    for (const cb of [...this.listeners]) cb(p, false);
    return true;
  }

  /**
   * Break one LOOSE prop where it stands or lies (a blade's Heavy on a table, the third cut on a
   * crate). Fixed furniture is refused: only a blast breaks that. Returns its pieces, or null.
   */
  breakLoose(id: number, options: BreakOptions = {}): MicroDebris[] | null {
    const p = this.props[id];
    if (!p || p.shattered) return null;
    const def = getProp(p.propId);
    if (!def.movable) return null;
    const where = p.away ? placedAt(def, p, p.away) : p, b = propBounds(def, where);
    const mid = { x: (b.min.x + b.max.x) / 2, y: (b.min.y + b.max.y) / 2, z: (b.min.z + b.max.z) / 2 };
    // A sphere about its own middle that holds all of it: the shared helper then breaks it whole.
    const reach = Math.hypot(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z);
    const from = options.from ?? { x: mid.x, y: b.min.y, z: mid.z };
    const pieces = shatterPropsInRadius([where], mid, reach, { force: options.force ?? 6 }).debris;
    // Thrown from the middle by the helper; lean every piece away from the blow as well.
    const dx = mid.x - from.x, dz = mid.z - from.z, d = Math.hypot(dx, dz);
    if (d > 1e-3) for (const piece of pieces) {
      piece.velocity.x += (dx / d) * (options.force ?? 6) * 0.5;
      piece.velocity.z += (dz / d) * (options.force ?? 6) * 0.5;
    }
    this.setShattered(p, true);
    return pieces;
  }

  /** Break one prop without pieces (tests, scripted events). False when it already was. */
  shatter(id: number): boolean {
    const p = this.props[id];
    if (!p || p.shattered) return false;
    this.setShattered(p, true);
    return true;
  }

  // ------------------------------------------------------------------ mending

  /**
   * Put one prop back: whole, and on its home spot. False if it is intact and at home already
   * or a body (`avoid`) stands in its cells.
   */
  restore(id: number, avoid?: Avoid): boolean {
    const p = this.props[id];
    if (!p || !(p.shattered || p.away) || this.blocked(p, avoid)) return false;
    this.bringHome(p);
    return true;
  }

  /** Ids of the shattered props, ascending (the save file). */
  serialize(): number[] {
    const out: number[] = [];
    for (const p of this.props) if (p.shattered) out.push(p.id);
    return out;
  }

  /** Everything whole again, then the saved ids shattered (unknown ids are ignored). Returns how many broke. */
  load(ids: readonly number[]): number {
    this.reset();
    let n = 0;
    for (const id of ids) {
      const p = this.props[id];
      if (!p || p.shattered) continue;
      this.setShattered(p, true);
      n++;
    }
    return n;
  }

  /**
   * Restore up to `max` props needing repair (shattered or away) within `radius` of the point,
   * nearest first (the hammer). An away prop counts from its home spot and from where it lies.
   */
  restoreNear(x: number, y: number, z: number, radius: number, max: number, avoid?: Avoid): FieldProp[] {
    return this.restoreSome(this.shatteredNear(x, y, z, radius), max, avoid);
  }

  /**
   * Restore up to `max` props of one prefab that need repair, lowest id first (the village
   * builders). `spare` whole props that only lie away are left for the keeper of the place: the
   * lowest ids, which are the ones `tidyForPrefab` takes.
   */
  restoreForPrefab(prefabId: number, max: number, avoid?: Avoid, spare = 0): FieldProp[] {
    if (!this.down.get(prefabId)) return [];
    let left = spare;
    return this.restoreSome(this.props.filter((p) => (p.shattered || p.away) && p.prefabId === prefabId && !(p.away && left-- > 0)), max, avoid);
  }

  /** Put up to `max` whole props of one prefab back on their spots, lowest id first (its keeper, unseen). */
  tidyForPrefab(prefabId: number, max: number, avoid?: Avoid): FieldProp[] {
    if (!this.awayBy.get(prefabId)) return [];
    return this.restoreSome(this.props.filter((p) => p.away && p.prefabId === prefabId), max, avoid);
  }

  /** The whole prop of a prefab that lies nearest to the point, away from its spot, or null. */
  nearestAway(prefabId: number, x: number, y: number, z: number): FieldProp | null {
    if (!this.awayBy.get(prefabId)) return null;
    let best: FieldProp | null = null, bestD = Infinity;
    for (const p of this.props) {
      if (!p.away || p.prefabId !== prefabId) continue;
      const d = Math.hypot(p.away.pos.x - x, p.away.pos.y - y, p.away.pos.z - z);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  /** Props needing repair (shattered, or loose and away from home) within `radius` of the point, nearest first. */
  shatteredNear(x: number, y: number, z: number, radius: number): FieldProp[] {
    if (this.downTotal === 0) return [];
    const found: { p: FieldProp; d: number }[] = [];
    for (const p of this.props) {
      if (!p.shattered && !p.away) continue;
      let d = distanceToBox(this.bounds[p.id], x, y, z);
      if (p.away) d = Math.min(d, Math.hypot(p.away.pos.x - x, p.away.pos.y - y, p.away.pos.z - z));
      if (d <= radius) found.push({ p, d });
    }
    return found.sort((a, b) => a.d - b.d || a.p.id - b.p.id).map((f) => f.p);
  }

  /** The prop of a prefab needing repair whose home spot is nearest to the point, or null. */
  nearestShattered(prefabId: number, x: number, y: number, z: number): FieldProp | null {
    if (!this.down.get(prefabId)) return null;
    let best: FieldProp | null = null, bestD = Infinity;
    for (const p of this.props) {
      if (!(p.shattered || p.away) || p.prefabId !== prefabId) continue;
      const d = distanceToBox(this.bounds[p.id], x, y, z);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  /** Everything intact and at home again (town reset). Re-lays every Barrier cell, whoever stands there. */
  reset(): void {
    for (const p of this.props) {
      if (p.shattered || p.away) this.bringHome(p);
      else this.lay(p);
    }
  }

  /**
   * `reset()` for the props whose box touches the columns `x0..x1`, `z0..z1` (inclusive voxel
   * columns): one settlement's furniture, when only that settlement is restored.
   */
  resetIn(x0: number, z0: number, x1: number, z1: number): void {
    for (const p of this.props) {
      const b = this.bounds[p.id];
      if (b.max.x < x0 || b.min.x > x1 + 1 || b.max.z < z0 || b.min.z > z1 + 1) continue;
      if (p.shattered || p.away) this.bringHome(p);
      else this.lay(p);
    }
  }

  // ------------------------------------------------------------------ queries

  /** How many props need repair (in pieces, or loose and away from home): of one prefab, or in all. */
  shatteredCount(prefabId?: number): number {
    return prefabId === undefined ? this.downTotal : this.down.get(prefabId) ?? 0;
  }

  /** How many props of a prefab are whole and only away from home: untidy, its keeper's to right. */
  awayCount(prefabId: number): number {
    return this.awayBy.get(prefabId) ?? 0;
  }

  byTag(tag: string): FieldProp[] {
    return this.props.filter((p) => p.tag === tag);
  }

  /** True when no prop with this tag is shattered (also when there is none). */
  allIntact(tag: string): boolean {
    return this.props.every((p) => p.tag !== tag || !p.shattered);
  }

  /**
   * Called after a prop shatters (true), and after it is restored or a loose one is lifted off
   * its home spot (false; `prop.away` tells the two apart). Returns the unsubscribe.
   */
  onChange(cb: (prop: FieldProp, shattered: boolean) => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  // ------------------------------------------------------------------ internals

  private restoreSome(candidates: FieldProp[], max: number, avoid?: Avoid): FieldProp[] {
    const out: FieldProp[] = [];
    for (const p of candidates) {
      if (out.length >= max) break;
      if (this.restore(p.id, avoid)) out.push(p);
    }
    return out;
  }

  private blocked(p: FieldProp, avoid?: Avoid): boolean {
    if (!avoid || p.cells.length === 0) return false;
    const boxes = (Array.isArray(avoid) ? avoid : [avoid]) as readonly AABB[];
    for (const a of boxes) for (const c of p.cells) if (boxHitsCell(a, c)) return true;
    return false;
  }

  private count(p: FieldProp, step: 1 | -1): void {
    this.downTotal += step;
    this.down.set(p.prefabId, (this.down.get(p.prefabId) ?? 0) + step);
  }

  private countAway(p: FieldProp, step: 1 | -1): void {
    this.awayBy.set(p.prefabId, (this.awayBy.get(p.prefabId) ?? 0) + step);
  }

  /** Whole and on its home spot again. */
  private bringHome(p: FieldProp): void {
    p.shattered = false;
    if (p.away) this.countAway(p, -1);
    delete p.away;
    this.count(p, -1);
    this.lay(p);
    for (const cb of [...this.listeners]) cb(p, false);
  }

  private setShattered(p: FieldProp, shattered: boolean): void {
    if (!shattered) return this.bringHome(p);
    // An away prop was counted when it was lifted, and its cells are clear already.
    if (!p.away) this.count(p, 1);
    else this.countAway(p, -1);
    delete p.away;
    p.shattered = true;
    this.clearCells(p);
    for (const cb of [...this.listeners]) cb(p, true);
  }

  /** Barrier only ever goes into empty air: rubble or a regrown wall in the way is left alone. */
  private lay(p: FieldProp): void {
    for (const c of p.cells) if (this.world.getBlock(c.x, c.y, c.z) === BlockId.Air) this.world.setBlock(c.x, c.y, c.z, BlockId.Barrier);
  }

  private clearCells(p: FieldProp): void {
    for (const c of p.cells) if (this.world.getBlock(c.x, c.y, c.z) === BlockId.Barrier) this.world.setBlock(c.x, c.y, c.z, BlockId.Air);
  }
}
