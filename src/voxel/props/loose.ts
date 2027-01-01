/**
 * Loose props in motion: the stools, small tables, crates and barrels a blow can send flying.
 *
 * Pure (no three.js, no DOM, no clock, no dice): `DynamicProps.ts` draws what this moves.
 *
 * The life of one:
 *  - AT HOME it is ordinary furniture in the `PropField` (a solid one keeps its Barrier cell).
 *  - LAUNCHED: `PropField.lift(id)` takes it off its home spot (the Barrier cell goes) and it
 *    becomes a body here: a position, a velocity, a turn and a spin.
 *  - FLYING: gravity, voxel-only collision in sub-steps short enough that it cannot pass through
 *    a wall, a bounce off whatever it meets, friction on the ground. Bodies do not collide with
 *    each other, with the player or with villagers.
 *  - AT REST: slow on the ground for a moment, it goes to sleep where it lies. A sleeping body
 *    writes no Barrier cell (so it never walls anybody in) and costs nothing per frame.
 *  - BROKEN: by a blast (`PropField.shatterInSphere`), or by the blows its `movable.breaks`
 *    names (`PropField.breakLoose`). Its pieces are the usual micro-debris.
 *  - RESTORED: away from home counts as needing repair, so the hammer, the builders and a town
 *    reset put it back on its home spot; the field says so and the body is dropped here.
 *
 * Nothing here scans the world or the field per frame: `step` touches awake bodies only (at most
 * `LOOSE.maxAwake`), and every query goes through column buckets.
 */
import { BlockId } from '../blocks';
import type { VoxelWorld } from '../VoxelWorld';
import { getProp } from './catalog';
import type { FieldProp, LoosePose, PropField } from './field';
import type { Vec3 } from './placement';
import { MICRO, hash, type MicroPropDef, type Movable } from './schema';
import type { MicroDebris } from './shatter';

export const LOOSE = {
  gravity: 26,
  /** Share of its speed a body keeps when it bounces off a voxel. */
  restitution: 0.35,
  /** Ground drag, per second (speed falls as e^-friction*t while it slides). */
  friction: 6,
  /** Slower than `restSpeed` on the ground for `restTime` seconds: it sleeps. */
  restSpeed: 0.3,
  restTime: 0.4,
  /** Bodies simulated at once; one more puts the longest-awake one to sleep on the ground below it. */
  maxAwake: 48,
  /** No blow throws a prop faster than this. */
  maxSpeed: 60,
  /** Longest move in one sub-step, in voxels: well under the narrowest body, so nothing tunnels. */
  subStep: 0.2,
  /** Longest frame simulated in one go, seconds. */
  maxDt: 0.05,
  /** A body still awake after this long is put down where it is (a guard, not a mechanic). */
  maxAwakeTime: 12,
  /** A blade's Heavy on a prop it does not break: impulse forward and up (the kick's is the caller's, `KICK.propForward` / `propUp`). */
  heavy: { forward: 12, up: 5 },
  /** Sideways room a blow has around its line, on top of the prop's own half width. */
  strikeWidth: 0.5,
  /** A blast throws what it does not break out to this share of its radius. */
  blastReach: 1.6,
  /** A body walking through a prop that lies about: the shove it gives it. */
  shove: { speed: 2.2, hop: 1.4 },
} as const;

/** Chunk-column sized buckets, like the doors'. */
const COLUMN = 16;
const keyOf = (cx: number, cz: number): number => cx * 65536 + cz;

/** What hit the prop: a kick, a blade's Heavy, or one light cut of a blade. */
export type Blow = 'kick' | 'heavy' | 'blade';

/** A loose prop that is away from home. `pos` / `yaw` are the field's `away` pose of that prop. */
export interface LooseBody extends LoosePose {
  /** The FieldProp id. */
  id: number;
  def: MicroPropDef;
  vel: Vec3;
  /** Radians per second about the vertical. */
  spin: number;
  awake: boolean;
  /** Collision box: half its width (x and z) and its height. */
  half: number;
  height: number;
  /** Seconds spent slow on the ground, and seconds awake in all. */
  still: number;
  age: number;
}

/** A displaced body in the save: [prop id, x, y, z, yaw]. */
export type LooseRow = readonly [id: number, x: number, y: number, z: number, yaw: number];

const round = (v: number): number => Math.round(v * 1000) / 1000;

export class LooseProps {
  /** Every loose prop that is away from home, awake or asleep, by prop id. */
  readonly bodies = new Map<number, LooseBody>();
  /** Bodies whose pose changed since the renderer last looked (it clears this). */
  readonly moved = new Set<LooseBody>();
  /** Bumped whenever a body appears or goes: the renderer rebuilds its lists on a new value. */
  version = 0;
  /** Pieces of a prop broken by a blow (the voxel system hands them to the debris pool). */
  onDebris: ((pieces: MicroDebris[], prop: FieldProp) => void) | null = null;

  /** In wake order: the first is the one put to sleep when there are too many. */
  private readonly awake: LooseBody[] = [];
  /** Loose props by the column of their home spot (they never change), and sleeping bodies by where they lie. */
  private readonly homes = new Map<number, number[]>();
  private readonly resting = new Map<number, LooseBody[]>();
  private restingCount = 0;
  /** Field props indexed into `homes` so far (props added to the field later are picked up lazily). */
  private indexed = 0;
  /** Light blade cuts each prop has taken since it was last whole and home. */
  private readonly cuts = new Map<number, number>();
  /** Launches so far, per prop: varies the spin without dice. */
  private readonly launches = new Map<number, number>();
  private readonly unsubscribe: () => void;

  constructor(
    private readonly world: VoxelWorld,
    private readonly field: PropField,
  ) {
    this.unsubscribe = field.onChange((prop) => {
      if (prop.away) return;
      // Shattered, or restored to its home spot: either way it is no longer a body.
      this.cuts.delete(prop.id);
      const body = this.bodies.get(prop.id);
      if (body) this.drop(body);
    });
  }

  dispose(): void {
    this.unsubscribe();
  }

  get awakeCount(): number {
    return this.awake.length;
  }

  /** True when the prop can be knocked about at all. */
  isLoose(id: number): boolean {
    const p = this.field.props[id];
    return !!p && getProp(p.propId).movable !== undefined;
  }

  // ------------------------------------------------------------------ blows

  /**
   * Throw one prop at a given velocity. A prop at home is lifted off its spot first; one that
   * lies about wakes up. False for fixed furniture and for a prop in pieces.
   */
  launch(id: number, vx: number, vy: number, vz: number): boolean {
    const body = this.wake(id);
    if (!body) return false;
    body.vel.x += vx;
    body.vel.y += vy;
    body.vel.z += vz;
    const speed = Math.hypot(body.vel.x, body.vel.y, body.vel.z);
    if (speed > LOOSE.maxSpeed) {
      const k = LOOSE.maxSpeed / speed;
      body.vel.x *= k; body.vel.y *= k; body.vel.z *= k;
    }
    const n = (this.launches.get(id) ?? 0) + 1;
    this.launches.set(id, n);
    body.spin = (hash(id, n, 7) - 0.5) * 2 * Math.min(9, 2 + speed * 0.5);
    return true;
  }

  /**
   * A blow along a line: from `from`, `reach` far along `dir` (its horizontal part). Every loose
   * prop on that line that nothing solid screens is hit:
   *  - a kick throws it (`impulse`, shared out by its mass);
   *  - a blade's Heavy breaks a prop whose `breaks.heavy` says so and throws the others;
   *  - a light cut counts against `breaks.bladeHits` and breaks the prop on the last one; props
   *    without that number ignore light cuts.
   * Returns how many props it threw, marked or broke.
   */
  strike(from: Vec3, dir: Vec3, reach: number, blow: Blow, impulse: { forward: number; up: number } = LOOSE.heavy): number {
    const len = Math.hypot(dir.x, dir.z);
    if (!(len > 1e-6) || !(reach > 0)) return 0;
    const dx = dir.x / len, dz = dir.z / len;
    const hit: number[] = [];
    this.each(from.x + dx * reach * 0.5, from.z + dz * reach * 0.5, reach * 0.5 + 1.5, (id, x, y, z, half, height) => {
      const rx = x - from.x, rz = z - from.z, ry = y + height / 2 - from.y;
      const along = rx * dx + rz * dz, across = Math.abs(rx * dz - rz * dx);
      if (along < -0.3 || along > reach + half || across > half + LOOSE.strikeWidth || Math.abs(ry) > 1.7) return;
      if (this.screened(from, x, y + height / 2, z)) return;
      hit.push(id);
    });
    hit.sort((a, b) => a - b);
    let n = 0;
    for (const id of hit) {
      const movable = getProp(this.field.props[id].propId).movable!;
      if (blow === 'blade') {
        if (movable.breaks.bladeHits <= 0) continue;
        const cuts = (this.cuts.get(id) ?? 0) + 1;
        if (cuts >= movable.breaks.bladeHits) this.shatter(id, from);
        else this.cuts.set(id, cuts);
      } else if (blow === 'heavy' && movable.breaks.heavy) this.shatter(id, from);
      else this.punt(id, movable, dx, dz, impulse.forward, impulse.up);
      n++;
    }
    return n;
  }

  /**
   * The throw of a blast, for the loose props it did not break (call it after the field's
   * `shatterInSphere`): everything within `LOOSE.blastReach` radii flies outwards and up.
   */
  blast(center: Vec3, radius: number): number {
    if (!(radius > 0)) return 0;
    const reach = radius * LOOSE.blastReach;
    return this.throwFrom(center, reach, null, (t, movable) => {
      const speed = ((7 + radius * 1.6) * (1 - 0.6 * t)) / Math.sqrt(movable.mass);
      return { out: speed, up: speed * 0.55 + 2 };
    });
  }

  /** The Shockwave Slam: loose props within `radius` on about the same floor are thrown outwards. It breaks none. */
  slam(center: Vec3, radius: number): number {
    if (!(radius > 0)) return 0;
    return this.throwFrom(center, radius, 2.5, (t, movable) => ({ out: (8 * (1 - 0.7 * t)) / Math.sqrt(movable.mass), up: (4 + 3 * (1 - t)) / Math.sqrt(movable.mass) }));
  }

  /**
   * A body (feet at x, y, z; `radius` wide, `height` tall) is walking where a displaced prop
   * sleeps: the prop is shoved aside. Props at home are never touched. Returns how many moved.
   */
  nudge(x: number, y: number, z: number, radius: number, height: number): number {
    if (this.restingCount === 0) return 0;
    let found: LooseBody[] | null = null;
    const c0 = Math.floor((x - radius - 0.5) / COLUMN), c1 = Math.floor((x + radius + 0.5) / COLUMN);
    const d0 = Math.floor((z - radius - 0.5) / COLUMN), d1 = Math.floor((z + radius + 0.5) / COLUMN);
    for (let cz = d0; cz <= d1; cz++)
      for (let cx = c0; cx <= c1; cx++) {
        const list = this.resting.get(keyOf(cx, cz));
        if (!list) continue;
        for (const b of list) {
          if (b.pos.y >= y + height || b.pos.y + b.height <= y) continue;
          if (Math.abs(b.pos.x - x) < radius + b.half && Math.abs(b.pos.z - z) < radius + b.half) (found ??= []).push(b);
        }
      }
    if (!found) return 0;
    for (const b of found) {
      let ox = b.pos.x - x, oz = b.pos.z - z;
      const d = Math.hypot(ox, oz);
      if (d > 1e-4) {
        ox /= d; oz /= d;
      } else {
        // Dead centre: any way out will do, but the same one every time.
        const a = hash(b.id, 3, 1) * Math.PI * 2;
        ox = Math.cos(a); oz = Math.sin(a);
      }
      const k = 1 / Math.sqrt(b.def.movable!.mass);
      this.launch(b.id, ox * LOOSE.shove.speed * k, LOOSE.shove.hop * k, oz * LOOSE.shove.speed * k);
    }
    return found.length;
  }

  // ------------------------------------------------------------------ time

  /** Move the awake bodies. Sleeping ones, and props at home, are not looked at. */
  step(dt: number): void {
    if (this.awake.length === 0 || !(dt > 0)) return;
    const t = Math.min(dt, LOOSE.maxDt);
    for (let i = this.awake.length - 1; i >= 0; i--) {
      const b = this.awake[i];
      this.move(b, t);
      this.moved.add(b);
      if (b.still >= LOOSE.restTime) this.sleep(b);
      else if (b.age >= LOOSE.maxAwakeTime) this.putDown(b);
    }
  }

  /** The meshes of chunk column (cx, cz) were unloaded: whatever flies there lands and sleeps. */
  settleColumn(cx: number, cz: number): void {
    for (let i = this.awake.length - 1; i >= 0; i--) {
      const b = this.awake[i];
      if (Math.floor(b.pos.x / COLUMN) === cx && Math.floor(b.pos.z / COLUMN) === cz) this.putDown(b);
    }
  }

  // ------------------------------------------------------------------ save, reset

  /** Every prop away from home as [id, x, y, z, yaw], by id (one in flight is saved where it is). */
  serialize(): LooseRow[] {
    const rows: LooseRow[] = [];
    for (const b of this.bodies.values()) rows.push([b.id, round(b.pos.x), round(b.pos.y), round(b.pos.z), round(b.yaw)]);
    return rows.sort((a, b) => a[0] - b[0]);
  }

  /**
   * Put saved bodies back, asleep on the ground under where they were saved; every other loose
   * prop goes home. Rows naming fixed furniture, a prop in pieces or bad numbers are ignored.
   */
  restore(rows: readonly LooseRow[]): void {
    const wanted = new Map<number, LooseRow>();
    for (const row of rows) if (Array.isArray(row) && row.length >= 5 && row.every((v) => Number.isFinite(v))) wanted.set(row[0], row);
    for (const id of [...this.bodies.keys()]) if (!wanted.has(id)) this.field.restore(id);
    for (const [id, row] of wanted) {
      const body = this.wake(id);
      if (!body) continue;
      body.pos.x = Math.min(this.world.sizeX - body.half, Math.max(body.half, row[1]));
      body.pos.y = Math.max(0, row[2]);
      body.pos.z = Math.min(this.world.sizeZ - body.half, Math.max(body.half, row[3]));
      body.yaw = row[4];
      body.vel.x = body.vel.y = body.vel.z = 0;
      this.putDown(body);
    }
  }

  /** Every loose prop whole and home again, and every cut forgotten. */
  reset(): void {
    for (const id of [...this.bodies.keys()]) this.field.restore(id);
    this.forgetCuts();
  }

  /** A town was reset: the cuts its crates had taken are gone with the rest of the damage. */
  forgetCuts(): void {
    this.cuts.clear();
  }

  // ------------------------------------------------------------------ queries

  /** Light cuts a prop has taken towards `breaks.bladeHits`. */
  cutsOn(id: number): number {
    return this.cuts.get(id) ?? 0;
  }

  /**
   * Visit every intact loose prop whose base centre is within `r` (in x and z) of the point:
   * those at home, those lying about and those in flight.
   */
  each(x: number, z: number, r: number, visit: (id: number, x: number, y: number, z: number, half: number, height: number) => void): void {
    this.index();
    const c0 = Math.floor((x - r) / COLUMN), c1 = Math.floor((x + r) / COLUMN), d0 = Math.floor((z - r) / COLUMN), d1 = Math.floor((z + r) / COLUMN);
    for (let cz = d0; cz <= d1; cz++)
      for (let cx = c0; cx <= c1; cx++) {
        const key = keyOf(cx, cz);
        const homes = this.homes.get(key);
        if (homes) for (const id of homes) {
          const p = this.field.props[id];
          if (p.shattered || p.away) continue;
          const b = this.field.boundsOf(id), hx = (b.min.x + b.max.x) / 2, hz = (b.min.z + b.max.z) / 2;
          if (Math.abs(hx - x) <= r && Math.abs(hz - z) <= r) visit(id, hx, b.min.y, hz, halfOf(getProp(p.propId)), b.max.y - b.min.y);
        }
        const resting = this.resting.get(key);
        if (resting) for (const b of resting) if (Math.abs(b.pos.x - x) <= r && Math.abs(b.pos.z - z) <= r) visit(b.id, b.pos.x, b.pos.y, b.pos.z, b.half, b.height);
      }
    for (const b of this.awake) if (Math.abs(b.pos.x - x) <= r && Math.abs(b.pos.z - z) <= r) visit(b.id, b.pos.x, b.pos.y, b.pos.z, b.half, b.height);
  }

  // ------------------------------------------------------------------ internals

  /** Homes of the loose props, bucketed once (and again for any prop the field was given since). */
  private index(): void {
    const props = this.field.props;
    for (; this.indexed < props.length; this.indexed++) {
      const p = props[this.indexed];
      if (!getProp(p.propId).movable) continue;
      const b = this.field.boundsOf(p.id);
      const key = keyOf(Math.floor((b.min.x + b.max.x) / 2 / COLUMN), Math.floor((b.min.z + b.max.z) / 2 / COLUMN));
      const list = this.homes.get(key);
      if (list) list.push(p.id);
      else this.homes.set(key, [p.id]);
    }
  }

  /**
   * Throw every intact loose prop within `reach` of the centre outwards. `floor` set: the reach
   * is measured on the ground and only props within that many voxels above or below count.
   */
  private throwFrom(center: Vec3, reach: number, floor: number | null, speeds: (t: number, movable: Movable) => { out: number; up: number }): number {
    const hit: { id: number; x: number; z: number; d: number }[] = [];
    this.each(center.x, center.z, reach + 1, (id, x, y, z, _half, height) => {
      const dy = y + height / 2 - center.y;
      if (floor !== null && Math.abs(dy) > floor) return;
      const d = Math.hypot(x - center.x, floor === null ? dy : 0, z - center.z);
      if (d <= reach) hit.push({ id, x, z, d });
    });
    hit.sort((a, b) => a.id - b.id);
    for (const h of hit) {
      const movable = getProp(this.field.props[h.id].propId).movable!;
      const { out, up } = speeds(Math.min(1, h.d / reach), movable);
      let ox = h.x - center.x, oz = h.z - center.z;
      const flat = Math.hypot(ox, oz);
      if (flat > 0.05) {
        ox /= flat; oz /= flat;
      } else ox = oz = 0;
      this.launch(h.id, ox * out, up, oz * out);
    }
    return hit.length;
  }

  /** Velocity = impulse / sqrt(mass): a heavier prop flies less far, yet a table still moves. */
  private punt(id: number, movable: Movable, dx: number, dz: number, forward: number, up: number): void {
    const k = 1 / Math.sqrt(movable.mass);
    this.launch(id, dx * forward * k, up * k, dz * forward * k);
  }

  private shatter(id: number, from: Vec3): void {
    const prop = this.field.props[id];
    const pieces = this.field.breakLoose(id, { from });
    if (pieces && pieces.length > 0) this.onDebris?.(pieces, prop);
  }

  /** True when a solid voxel stands between the blow and the prop (furniture's Barrier cells do not count). */
  private screened(from: Vec3, x: number, y: number, z: number): boolean {
    const dx = x - from.x, dy = y - from.y, dz = z - from.z, dist = Math.hypot(dx, dy, dz);
    const steps = Math.ceil(dist / 0.25);
    for (let i = 1; i < steps; i++) {
      const t = i / steps, vx = Math.floor(from.x + dx * t), vy = Math.floor(from.y + dy * t), vz = Math.floor(from.z + dz * t);
      if (this.world.isSolid(vx, vy, vz) && this.world.getBlock(vx, vy, vz) !== BlockId.Barrier) return true;
    }
    return false;
  }

  /** The prop as an awake body: lifted off its home spot if it stood there, woken if it slept. */
  private wake(id: number): LooseBody | null {
    const p = this.field.props[id];
    if (!p || p.shattered) return null;
    let body = this.bodies.get(id);
    if (!body) {
      const def = getProp(p.propId);
      if (!def.movable || !this.field.lift(id) || !p.away) return null;
      body = { id, def, pos: p.away.pos, yaw: p.away.yaw, vel: { x: 0, y: 0, z: 0 }, spin: 0, awake: false, half: halfOf(def), height: def.dims.y * MICRO - 0.02, still: 0, age: 0 };
      // One object for both: the field reads the pose this store moves.
      p.away = body;
      this.bodies.set(id, body);
      this.version++;
    }
    if (!body.awake) {
      if (this.bucketed(body)) this.unbucket(body);
      body.awake = true;
      this.awake.push(body);
      this.free(body);
      while (this.awake.length > LOOSE.maxAwake) this.putDown(this.awake[0]);
    }
    body.still = 0;
    body.age = 0;
    this.moved.add(body);
    return body;
  }

  /** Asleep exactly where it is. */
  private sleep(b: LooseBody): void {
    const i = this.awake.indexOf(b);
    if (i >= 0) this.awake.splice(i, 1);
    b.awake = false;
    b.vel.x = b.vel.y = b.vel.z = 0;
    b.spin = 0;
    b.still = 0;
    if (this.bodies.get(b.id) === b && !this.bucketed(b)) {
      const key = keyOf(Math.floor(b.pos.x / COLUMN), Math.floor(b.pos.z / COLUMN));
      const list = this.resting.get(key);
      if (list) list.push(b);
      else this.resting.set(key, [b]);
      this.restingCount++;
    }
    this.moved.add(b);
  }

  /** Asleep on the ground straight below (or, caught inside something, just above it). */
  private putDown(b: LooseBody): void {
    this.free(b);
    if (!this.hits(b, b.pos.x, b.pos.y, b.pos.z)) {
      let y = Math.floor(b.pos.y + 1e-6);
      if (!this.hits(b, b.pos.x, y, b.pos.z)) {
        while (y > 0 && !this.hits(b, b.pos.x, y - 1, b.pos.z)) y--;
        b.pos.y = y;
      }
    }
    this.sleep(b);
  }

  /** No longer a body (restored to its home spot, or in pieces). */
  private drop(b: LooseBody): void {
    const i = this.awake.indexOf(b);
    if (i >= 0) this.awake.splice(i, 1);
    if (this.bucketed(b)) this.unbucket(b);
    b.awake = false;
    this.bodies.delete(b.id);
    this.moved.delete(b);
    this.version++;
  }

  private bucketed(b: LooseBody): boolean {
    return this.resting.get(keyOf(Math.floor(b.pos.x / COLUMN), Math.floor(b.pos.z / COLUMN)))?.includes(b) ?? false;
  }

  private unbucket(b: LooseBody): void {
    const key = keyOf(Math.floor(b.pos.x / COLUMN), Math.floor(b.pos.z / COLUMN));
    const list = this.resting.get(key)!;
    list.splice(list.indexOf(b), 1);
    if (list.length === 0) this.resting.delete(key);
    this.restingCount--;
  }

  private hits(b: LooseBody, x: number, y: number, z: number): boolean {
    return this.world.boxIntersectsSolid(x - b.half, y, z - b.half, x + b.half, y + b.height, z + b.half);
  }

  /** A body that finds itself inside something (a wall mended over it) comes up out of it, if there is room above. */
  private free(b: LooseBody): void {
    if (!this.hits(b, b.pos.x, b.pos.y, b.pos.z)) return;
    const base = Math.floor(b.pos.y);
    for (let up = 1; up <= 3; up++) {
      if (this.hits(b, b.pos.x, base + up, b.pos.z)) continue;
      b.pos.y = base + up;
      return;
    }
  }

  private move(b: LooseBody, t: number): void {
    const { pos, vel } = b, w = this.world;
    const fastest = Math.max(Math.abs(vel.x), Math.abs(vel.z), Math.abs(vel.y) + LOOSE.gravity * t);
    const n = Math.max(1, Math.ceil((fastest * t) / LOOSE.subStep)), h = t / n;
    let grounded = false;
    for (let i = 0; i < n; i++) {
      vel.y = Math.max(-LOOSE.maxSpeed, vel.y - LOOSE.gravity * h);
      const nx = pos.x + vel.x * h;
      if (nx < b.half || nx > w.sizeX - b.half || this.hits(b, nx, pos.y, pos.z)) vel.x *= -LOOSE.restitution;
      else pos.x = nx;
      const nz = pos.z + vel.z * h;
      if (nz < b.half || nz > w.sizeZ - b.half || this.hits(b, pos.x, pos.y, nz)) vel.z *= -LOOSE.restitution;
      else pos.z = nz;
      const ny = pos.y + vel.y * h;
      grounded = false;
      if (this.hits(b, pos.x, ny, pos.z)) {
        if (vel.y < 0) {
          // Down onto the voxel it met (voxel tops are whole numbers), if it is clear there.
          const top = Math.ceil(ny);
          if (top <= pos.y && !this.hits(b, pos.x, top, pos.z)) pos.y = top;
          grounded = true;
          vel.y = vel.y < -2 ? -vel.y * LOOSE.restitution : 0;
        } else vel.y *= -LOOSE.restitution;
      } else pos.y = ny;
      if (grounded) {
        const drag = Math.exp(-LOOSE.friction * h);
        vel.x *= drag; vel.z *= drag;
        b.spin *= drag;
      }
    }
    b.yaw += b.spin * t;
    b.age += t;
    b.still = grounded && Math.hypot(vel.x, vel.y, vel.z) < LOOSE.restSpeed ? b.still + t : 0;
  }
}

/** Half the width of a loose prop's collision box: a little inside the model, so it fits where it stood. */
function halfOf(def: MicroPropDef): number {
  return Math.min(0.42, (Math.min(def.dims.x, def.dims.z) * MICRO) / 2 - 0.02);
}
