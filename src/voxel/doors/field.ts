/**
 * DoorField — every hinged door of the world and how far each stands open. Pure (no three.js, no
 * DOM, no clock): the renderer reads angles from it, the player is pushed out of its leaves, bolts
 * stop on them, and NPCs hold doors open by walking near.
 *
 * A door writes no voxel and no Barrier cell, so pathfinding and NPC bodies do not know doors
 * exist: a villager can never be stuck on one. Whether a door is in pieces is the furniture
 * field's business (its `swing_door` prop); this field is told through `setBroken`.
 *
 * Cost follows what is moving, not the world: `step` touches only doors in motion or held, and
 * every spatial question goes through chunk-column buckets.
 */
import type { DoorSeed } from './doorways';
import { doorCenter, doorFront, DOOR_DIMS, type Box, type DoorModel, type Point, type SwingStyle } from './model';

export interface DoorState {
  /** Index in `field.doors`. */
  id: number;
  seed: DoorSeed;
  /** The `swing_door` prop that keeps its books, or -1. */
  prop: number;
  /** Middle of the sill. */
  center: Point;
  /** Radians open, 0 .. model.max. */
  angle: number;
  motion: { style: SwingStyle; t: number; from: number } | null;
  /** Seconds an NPC's passing still holds it open; it shuts itself when this runs out. */
  hold: number;
  /** Opened by an NPC (so it shuts behind them) rather than by the player's hand. */
  byNpc: boolean;
  /** Seconds left of a rattle (kicked from inside): a small shake, drawn by the renderer. */
  rattle: number;
  broken: boolean;
}

export type DoorEvent = 'open' | 'shut' | 'kick' | 'rattle';

export interface DoorHit {
  id: number;
  /** 0..1 along the segment. */
  t: number;
  x: number;
  y: number;
  z: number;
}

export const DOOR = {
  /** E works this close to the middle of the doorway, on either side. */
  reach: 2.2,
  /** A walking NPC body this close holds the door. */
  npcReach: 2.0,
  /** One standing still holds it only from the doorway itself: nobody props a door open from their bed. */
  npcStand: 0.9,
  /** It shuts this long after the last body leaves. */
  npcLinger: 1.2,
  rattleTime: 0.35,
  rattleAngle: (4 * Math.PI) / 180,
  /** A door at least this far open lets bolts and bodies through the middle. */
  ajar: 0.05,
} as const;

const COLUMN = 16;
const keyOf = (cx: number, cz: number): number => cx * 65536 + cz;

export class DoorField {
  readonly doors: DoorState[] = [];
  /** Told of every swing that starts (sound, witnesses). */
  onEvent: ((door: DoorState, event: DoorEvent) => void) | null = null;
  private readonly buckets = new Map<number, number[]>();
  private readonly active = new Set<number>();
  private readonly boxCache = new Map<number, { angle: number; boxes: Box[] }>();
  private readonly found: DoorState[] = [];
  private readonly propDoor = new Map<number, number>();

  constructor(
    readonly model: DoorModel,
    seeds: readonly (DoorSeed & { prop?: number })[] = [],
  ) {
    for (const seed of seeds) {
      const center = doorCenter(seed.size, seed.at);
      const d: DoorState = { id: this.doors.length, seed, prop: seed.prop ?? -1, center, angle: 0, motion: null, hold: 0, byNpc: false, rattle: 0, broken: false };
      this.doors.push(d);
      if (d.prop >= 0) this.propDoor.set(d.prop, d.id);
      const k = keyOf(Math.floor(center.x / COLUMN), Math.floor(center.z / COLUMN));
      const list = this.buckets.get(k);
      if (list) list.push(d.id);
      else this.buckets.set(k, [d.id]);
    }
  }

  /** Doors in motion or held right now (what `step` costs). */
  get activeCount(): number {
    return this.active.size;
  }

  /** Advance swings, holds and rattles. */
  step(dt: number): void {
    if (this.active.size === 0 || !(dt > 0)) return;
    for (const id of this.active) {
      const d = this.doors[id];
      if (d.rattle > 0) d.rattle = Math.max(0, d.rattle - dt);
      const m = d.motion;
      if (m) {
        m.t += dt;
        d.angle = this.clamp(this.model.swing(m.t, m.style, m.from));
        if (m.t >= this.model.time[m.style]) d.motion = null;
      }
      if (d.hold > 0) {
        d.hold -= dt;
        if (d.hold <= 0) {
          d.hold = 0;
          if (d.byNpc && !d.broken && d.angle > 0 && d.motion?.style !== 'shut') this.start(d, 'shut');
          d.byNpc = false;
        }
      }
      if (!d.motion && d.hold <= 0 && d.rattle <= 0) this.active.delete(id);
    }
  }

  /** E: open a shut door, shut an open one. Returns what it started, or null for a broken door. */
  interact(id: number): 'open' | 'shut' | null {
    const d = this.doors[id];
    if (!d || d.broken) return null;
    const opening = d.motion ? d.motion.style !== 'shut' : d.angle > DOOR.ajar;
    d.byNpc = false;
    this.start(d, opening ? 'shut' : 'open');
    return opening ? 'shut' : 'open';
  }

  /** What E would do now ('open' / 'shut'), for the prompt. */
  verb(id: number): 'open' | 'shut' {
    const d = this.doors[id];
    return d && (d.motion ? d.motion.style !== 'shut' : d.angle > DOOR.ajar) ? 'shut' : 'open';
  }

  /**
   * A boot, a Heavy or a weak blast. From the front the door bursts inwards ('kick'); from inside
   * it cannot (the leaves open inwards only): it rattles and stays as it was.
   */
  kick(id: number, fromFront: boolean): 'burst' | 'rattle' | null {
    const d = this.doors[id];
    if (!d || d.broken) return null;
    if (!fromFront) {
      d.rattle = DOOR.rattleTime;
      this.active.add(id);
      this.onEvent?.(d, 'rattle');
      return 'rattle';
    }
    d.byNpc = false;
    this.start(d, 'kick');
    return 'burst';
  }

  /** Is the point on the door's front side (outside the building)? */
  inFront(id: number, x: number, z: number): boolean {
    const d = this.doors[id], f = doorFront(d.seed.at);
    return (x - d.center.x) * f.x + (z - d.center.z) * f.z > 0;
  }

  /** An NPC body at (x, y, z): every door within `reach` opens and stays open while bodies keep coming. */
  holdNear(x: number, y: number, z: number, reach: number = DOOR.npcReach): void {
    for (const d of this.near(x, z, reach)) {
      if (d.broken || Math.abs(y - d.center.y) > 3) continue;
      if (d.angle <= DOOR.ajar && !d.motion) {
        d.byNpc = true;
        this.start(d, 'open');
      } else if (d.motion?.style === 'shut') {
        this.start(d, 'open');
      }
      d.hold = DOOR.npcLinger;
      this.active.add(d.id);
    }
  }

  /** Doors whose sill middle is within `r` of (x, z). The array is reused: read it before the next call. */
  near(x: number, z: number, r: number): DoorState[] {
    const out = this.found;
    out.length = 0;
    const c0 = Math.floor((x - r) / COLUMN), c1 = Math.floor((x + r) / COLUMN), e0 = Math.floor((z - r) / COLUMN), e1 = Math.floor((z + r) / COLUMN);
    for (let cx = c0; cx <= c1; cx++)
      for (let cz = e0; cz <= e1; cz++) {
        const list = this.buckets.get(keyOf(cx, cz));
        if (!list) continue;
        for (const id of list) {
          const d = this.doors[id];
          if ((d.center.x - x) ** 2 + (d.center.z - z) ** 2 <= r * r) out.push(d);
        }
      }
    return out;
  }

  /** The nearest working door within reach of a point, or null. */
  nearest(x: number, y: number, z: number, r: number = DOOR.reach): DoorState | null {
    let best: DoorState | null = null, bd = Infinity;
    for (const d of this.near(x, z, r)) {
      if (d.broken || y < d.center.y - 1.5 || y > d.center.y + DOOR_DIMS[d.seed.size].height) continue;
      const dd = (d.center.x - x) ** 2 + (d.center.z - z) ** 2;
      if (dd < bd) { bd = dd; best = d; }
    }
    return best;
  }

  /** World boxes around both leaves at the current angle ([] for a broken door). Cached per angle. */
  boxes(id: number): readonly Box[] {
    const d = this.doors[id];
    if (!d || d.broken) return [];
    const hit = this.boxCache.get(id);
    if (hit && hit.angle === d.angle) return hit.boxes;
    const boxes = this.model.boxes(d.seed.style, d.seed.size, d.seed.at, d.angle);
    this.boxCache.set(id, { angle: d.angle, boxes });
    return boxes;
  }

  /**
   * Push a standing body (a box of half-width `radius` about x, z, from `y` up `height`) out of any
   * leaf it overlaps. Writes the shift into `out` and returns true if there is one.
   */
  resolve(x: number, y: number, z: number, radius: number, height: number, out: { x: number; z: number }): boolean {
    out.x = 0;
    out.z = 0;
    let moved = false;
    const candidates = this.near(x, z, 3 + radius).slice();
    for (const d of candidates) {
      if (d.broken) continue;
      for (const b of this.boxes(d.id)) {
        const px = x + out.x, pz = z + out.z;
        if (y + height <= b.min.y || y >= b.max.y) continue;
        const ox = Math.min(px + radius, b.max.x) - Math.max(px - radius, b.min.x);
        const oz = Math.min(pz + radius, b.max.z) - Math.max(pz - radius, b.min.z);
        if (ox <= 0 || oz <= 0) continue;
        if (ox < oz) out.x += px < (b.min.x + b.max.x) / 2 ? -ox : ox;
        else out.z += pz < (b.min.z + b.max.z) / 2 ? -oz : oz;
        moved = true;
      }
    }
    return moved;
  }

  /** First leaf a segment strikes, or null. */
  segmentHit(ax: number, ay: number, az: number, bx: number, by: number, bz: number): DoorHit | null {
    const mx = (ax + bx) / 2, mz = (az + bz) / 2, reach = Math.hypot(bx - ax, bz - az) / 2 + 3;
    let best: DoorHit | null = null;
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    for (const d of this.near(mx, mz, reach)) {
      if (d.broken) continue;
      for (const b of this.boxes(d.id)) {
        let t0 = 0, t1 = 1;
        const slab = (o: number, dd: number, lo: number, hi: number): boolean => {
          if (Math.abs(dd) < 1e-9) return o >= lo && o <= hi;
          let a = (lo - o) / dd, c = (hi - o) / dd;
          if (a > c) [a, c] = [c, a];
          t0 = Math.max(t0, a);
          t1 = Math.min(t1, c);
          return t0 <= t1;
        };
        if (!slab(ax, dx, b.min.x, b.max.x) || !slab(ay, dy, b.min.y, b.max.y) || !slab(az, dz, b.min.z, b.max.z)) continue;
        if (!best || t0 < best.t) best = { id: d.id, t: t0, x: ax + dx * t0, y: ay + dy * t0, z: az + dz * t0 };
      }
    }
    return best;
  }

  /** In pieces (true) or mended (false: back on its hinges, shut). */
  setBroken(id: number, broken: boolean): void {
    const d = this.doors[id];
    if (!d || d.broken === broken) return;
    d.broken = broken;
    d.motion = null;
    d.hold = 0;
    d.rattle = 0;
    d.byNpc = false;
    d.angle = 0;
    this.active.delete(id);
  }

  /** The door a furniture prop stands for, or null. */
  byProp(prop: number): DoorState | null {
    const id = this.propDoor.get(prop);
    return id === undefined ? null : this.doors[id];
  }

  /** `reset()` for the doors standing in the columns `x0..x1`, `z0..z1` (one settlement's reset). */
  resetIn(x0: number, z0: number, x1: number, z1: number): void {
    for (const d of this.doors) {
      if (d.center.x < x0 || d.center.x > x1 + 1 || d.center.z < z0 || d.center.z > z1 + 1) continue;
      d.broken = false;
      d.motion = null;
      d.hold = d.rattle = 0;
      d.byNpc = false;
      d.angle = 0;
      this.active.delete(d.id);
    }
  }

  /** Every door shut and whole (a town reset). */
  reset(): void {
    for (const d of this.doors) {
      d.broken = false;
      d.motion = null;
      d.hold = 0;
      d.rattle = 0;
      d.byNpc = false;
      d.angle = 0;
    }
    this.active.clear();
  }

  /** Doors that are not shut, as [id, angle] (the save file). */
  serialize(): [number, number][] {
    const out: [number, number][] = [];
    for (const d of this.doors) if (!d.broken && (d.angle > 0 || d.motion)) out.push([d.id, Math.round((d.motion ? this.settled(d) : d.angle) * 1e4) / 1e4]);
    return out;
  }

  /** Put saved angles back (unknown ids and bad numbers are ignored). */
  restore(saved: readonly (readonly [number, number])[]): void {
    for (const [id, angle] of saved) {
      const d = this.doors[id];
      if (!d || d.broken || !Number.isFinite(angle)) continue;
      d.motion = null;
      d.angle = this.clamp(angle);
    }
  }

  /** Where a moving door will come to rest. */
  private settled(d: DoorState): number {
    const m = d.motion!;
    return this.clamp(this.model.swing(this.model.time[m.style], m.style, m.from));
  }

  private start(d: DoorState, style: SwingStyle): void {
    d.motion = { style, t: 0, from: d.angle };
    this.active.add(d.id);
    this.onEvent?.(d, style);
  }

  private clamp(a: number): number {
    return Number.isFinite(a) ? Math.min(Math.max(a, 0), this.model.max) : 0;
  }
}
