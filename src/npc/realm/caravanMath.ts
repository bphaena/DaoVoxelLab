/**
 * Caravan geometry and view state, headless: no three.js, no DOM, nothing here is drawn.
 *
 * THE SIM DRIVES, THE CART FOLLOWS. A caravan's place in the realm is `Caravan.s`, its distance
 * along a road; everything a view needs is a pure function of that number:
 *
 *   RoadTrack     the road as the wheels meet it: the centre line the road was built along, its
 *                 surface height smoothed over the steps, and a spur from each end to that
 *                 town's caravan yard. A pose is a function of the distance `u` along it, so a
 *                 cart hydrated in the middle of the road stands exactly where it would have
 *                 been had it been watched all the way.
 *   caravanStance which yard a standing caravan stands in, which way a travelling one faces.
 *   cargoKinds    what is on the bed: one model per lot of the real cargo.
 *   bedLoad       how much of it is on the bed right now (filling, emptying, swapping over).
 *   probeTrack    is the road ahead broken (a hole deeper than a step, or something built on it).
 *   hailDistance  how far someone on the ground stands from a rig's footprint (cart, shafts and
 *                 ox, or a pack animal and its handler): what "[E] Hail" reaches by.
 */
import type { Stock } from '../../sim';
import { TRADE_GOODS, type Camp, type Caravan, type CaravanPhase, type NewsItem, type Road, type SettlementId, type TradeGood } from '../../sim/world';
import { endS, pointAt, projectOnto } from '../../sim/world/road';
import { CARGO_CAPACITY, type CargoKind } from '../../voxel/entities/catalog/cargo';

// ============================================================================ cargo

/** How each traded good travels. */
export const CARGO_OF: Readonly<Record<TradeGood, CargoKind>> = {
  grain: 'sack', bread: 'sack', wood: 'barrel', ore: 'crate', iron: 'crate', tools: 'crate',
};

/**
 * The bed for a cargo: one piece per lot (a part lot still shows as a piece), goods in trade
 * order, at most a full bed. Fills and returns `out`.
 */
export function cargoKinds(cargo: Readonly<Stock>, lot: Readonly<Record<TradeGood, number>>, out: CargoKind[] = []): CargoKind[] {
  out.length = 0;
  for (let i = 0; i < TRADE_GOODS.length; i++) {
    const g = TRADE_GOODS[i], units = cargo[g];
    if (!(units > 0)) continue;
    const pieces = Math.ceil(units / Math.max(1, lot[g]));
    for (let k = 0; k < pieces && out.length < CARGO_CAPACITY; k++) out.push(CARGO_OF[g]);
  }
  return out;
}

/** How far through its phase a caravan is, 0..1 (a phase with no end counts as just begun). */
export function phaseFraction(c: Caravan, now: number): number {
  const span = c.phaseDeadline - c.phaseSince;
  if (!(span > 0) || !Number.isFinite(span)) return 0;
  const f = (now - c.phaseSince) / span;
  return f < 0 ? 0 : f > 1 ? 1 : f;
}

/**
 * A yard hand's share of the job done at `frac` of the time: the pieces go one by one at even
 * intervals, the first a while after the start and the last a while before the off.
 */
function share(frac: number, n: number): number {
  return Math.min(n, Math.floor(frac * (n + 1) + 1e-6));
}

/**
 * The pieces on the bed now. Loading fills it one piece at a time, unloading empties it; at the
 * far yard the load that came (`before`: what the bed held on arrival) goes off in the first
 * half of the stay and the load for home comes aboard in the second. Fills and returns `out`.
 */
export function bedLoad(phase: CaravanPhase, frac: number, cargo: readonly CargoKind[], before: readonly CargoKind[], out: CargoKind[] = []): CargoKind[] {
  let from = cargo, n = cargo.length;
  if (phase === 'loading') n = share(frac, cargo.length);
  else if (phase === 'unloading') n = cargo.length - share(frac, cargo.length);
  else if (phase === 'trading') {
    if (frac < 0.5) {
      from = before;
      n = before.length - share(frac * 2, before.length);
    } else {
      n = share((frac - 0.5) * 2, cargo.length);
    }
  }
  out.length = 0;
  for (let i = 0; i < n; i++) out.push(from[i]);
  return out;
}

export function sameLoad(a: readonly CargoKind[], b: readonly CargoKind[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

// ============================================================================ the track

/** Where a caravan stands at a town: a distance along the track and a step to the side of it. */
export interface TrackSlot {
  u: number;
  /** Sideways from the centre line, positive to the right of travel toward end `b`. */
  lat: number;
  /** Over how much road a caravan swings from its lane to this place (the cart's `RAMP` when absent). */
  ramp?: number;
}

/** A point of the yard a caravan pulls up at (world space), by the end of the road it is at. */
export interface TrackYards {
  a?: { x: number; z: number } | null;
  b?: { x: number; z: number } | null;
}

export interface TrackPoint {
  x: number;
  y: number;
  z: number;
}

export interface CartPose {
  /** Where the cart's origin stands (between its axles, on the ground). */
  x: number;
  y: number;
  z: number;
  /** Heading, as `Object3D.rotation.y` of a figure that faces -Z. */
  yaw: number;
  /** Nose up, radians. */
  pitch: number;
  /** The front axle against the bed, radians (positive = left). */
  steer: number;
}

export type SolidFn = (x: number, y: number, z: number) => boolean;

/** Axles of the cart behind and ahead of its origin (the entity pack's `merchant_cart`). */
export const AXLE_REAR = 0.6;
export const AXLE_FRONT = 0.95;
/** Carts keep to the right of the road, so two that meet pass each other. */
export const LANE = 0.9;
/** A cart leaves its lane for its yard slot over this much road. */
const RAMP = 12;
/** Caravans standing at one yard line up this far apart. */
export const SLOT_GAP = 8;
/**
 * A yard in a town's street (the road runs on into it) has room for two carts in line and no more
 * before the gate, so pack animals stand along the side of the street there instead: this far
 * from the middle, the first this far short of the yard, the next ones this far apart.
 */
export const PACK_SIDE = 2.7;
export const PACK_FIRST = 2;
export const PACK_GAP = 4;
/** A led animal turns aside to its place over this much road. */
const PACK_RAMP = 6;
/** Extra track past a yard at the end of a spur, so a standing cart has ground under both axles. */
const PAD = 3;
const SMOOTH_XZ = 2;
const SMOOTH_Y = 3;
/** A yard this near an end of the road is reached by a spur from that end, not from beside the road. */
const END_ZONE = 3;
const MAX_SIDE = 8;
/** Half the cart's width over its wheels, and how far before a narrow place it starts for the middle. */
const HALF_WIDTH = 0.8;
const LANE_EASE = 10;

const scratchA: TrackPoint = { x: 0, y: 0, z: 0 };
const scratchB: TrackPoint = { x: 0, y: 0, z: 0 };
const scratchC: TrackPoint = { x: 0, y: 0, z: 0 };

function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

function smooth(src: Float32Array, half: number): Float32Array {
  const n = src.length, out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let k = -half; k <= half; k++) sum += src[Math.max(0, Math.min(n - 1, i + k))];
    out[i] = sum / (half * 2 + 1);
  }
  return out;
}

/** Feet height of the ground at a column, looking near `near` (a step or two up, a few down). */
function groundNear(solid: SolidFn, x: number, z: number, near: number): number {
  let y = near;
  for (let k = 0; k < 2 && solid(x, y, z); k++) y++;
  for (let k = 0; k < 4 && !solid(x, y - 1, z); k++) y--;
  return y;
}

export class RoadTrack {
  /** Track distance of the road's end `a`: `u = head + s`. */
  readonly head: number;
  /** Track distance of the last sample. */
  readonly length: number;
  /** Where a caravan stands at each end's town (null: that town has no yard on this road, it stands at the gate). */
  readonly slotA: TrackSlot;
  readonly slotB: TrackSlot;
  /** Is the yard at that end in the street past the road's end (not a place beside the road)? */
  readonly streetA: boolean;
  readonly streetB: boolean;
  private readonly n: number;
  private readonly X: Float32Array;
  private readonly Y: Float32Array;
  private readonly Z: Float32Array;
  /** Unsmoothed feet height per sample: what the probe measures holes against. */
  private readonly feet: Int16Array;
  /** How much of its lane a cart may keep at each sample, 0..1: a gate's posts close it to the middle. */
  private readonly open: Float32Array;

  /**
   * `feetY(i)` is the feet height on the centre line `i` whole voxels from end `a` (the road
   * manifest's `centre`); `solid` is read once, here, to find the ground under the yard spurs.
   */
  constructor(readonly road: Road, feetY: (i: number) => number, yards: TrackYards, solid: SolidFn) {
    const len = road.length;
    // Road coordinates name cells; the wheels run through the middle of them.
    const a0 = pointAt(road, 0), ax = a0.x + 0.5, az = a0.z + 0.5;
    const b0 = pointAt(road, len), bx = b0.x + 0.5, bz = b0.z + 0.5;

    // Each yard: beside the road (a slot off to one side), or beyond its end (a spur).
    let spurA = 0, spurB = 0, sideA: TrackSlot | null = null, sideB: TrackSlot | null = null;
    const side = (yard: { x: number; z: number }): TrackSlot | null => {
      const hit = projectOnto(road, yard.x - 0.5, yard.z - 0.5);
      if (hit.s < END_ZONE || hit.s > len - END_ZONE) return null;
      const p = pointAt(road, hit.s);
      // Right of travel toward `b` is (-dz, dx).
      const lat = (yard.x - 0.5 - p.x) * -p.dz + (yard.z - 0.5 - p.z) * p.dx;
      return { u: hit.s, lat: Math.max(-MAX_SIDE, Math.min(MAX_SIDE, lat)) };
    };
    if (yards.a) {
      sideA = side(yards.a);
      if (!sideA) spurA = Math.hypot(yards.a.x - ax, yards.a.z - az);
    }
    if (yards.b) {
      sideB = side(yards.b);
      if (!sideB) spurB = Math.hypot(yards.b.x - bx, yards.b.z - bz);
    }
    const head = spurA > 0 ? Math.ceil(spurA) + PAD : 0;
    const tail = spurB > 0 ? Math.ceil(spurB) + PAD : 0;
    this.head = head;
    const n = head + Math.ceil(len) + tail + 1;
    this.n = n;
    this.length = n - 1;

    const X = new Float32Array(n), Y = new Float32Array(n), Z = new Float32Array(n);
    const feet = new Int16Array(n);
    const last = Math.floor(len);
    for (let i = head; i < n - tail; i++) {
      const s = Math.min(len, i - head);
      const p = pointAt(road, s);
      X[i] = p.x + 0.5;
      Z[i] = p.z + 0.5;
      feet[i] = feetY(Math.max(0, Math.min(last, Math.round(s))));
    }
    // Spurs: straight from the road's end to the yard and a little past it, over the ground as it lies.
    if (head > 0 && yards.a) {
      const dx = (yards.a.x - ax) / spurA, dz = (yards.a.z - az) / spurA;
      for (let i = head - 1; i >= 0; i--) {
        const d = head - i;
        X[i] = ax + dx * d;
        Z[i] = az + dz * d;
        feet[i] = groundNear(solid, Math.floor(X[i]), Math.floor(Z[i]), feet[i + 1]);
      }
    }
    if (tail > 0 && yards.b) {
      const dx = (yards.b.x - bx) / spurB, dz = (yards.b.z - bz) / spurB;
      const from = head + len;
      for (let i = n - tail; i < n; i++) {
        const d = i - from;
        X[i] = bx + dx * d;
        Z[i] = bz + dz * d;
        feet[i] = groundNear(solid, Math.floor(X[i]), Math.floor(Z[i]), feet[i - 1]);
      }
    }
    for (let i = 0; i < n; i++) Y[i] = feet[i];
    this.X = smooth(X, SMOOTH_XZ);
    this.Z = smooth(Z, SMOOTH_XZ);
    this.Y = smooth(Y, SMOOTH_Y);
    this.feet = feet;

    // Where something stands close beside the centre line (a gate's posts), there is no room for
    // a lane: the cart takes the middle, easing over on the way in and back out on the way through.
    const tight = new Uint8Array(n), open = new Float32Array(n).fill(1);
    this.open = open;
    for (let i = 0; i < n; i++) {
      for (let side = -1; side <= 1 && !tight[i]; side += 2) {
        const p = this.point(i, side * (LANE + HALF_WIDTH), scratchA);
        const x = Math.floor(p.x), z = Math.floor(p.z);
        if (solid(x, feet[i], z) && solid(x, feet[i] + 1, z)) tight[i] = 1;
      }
    }
    for (let i = 0; i < n; i++) {
      if (!tight[i]) continue;
      for (let k = -LANE_EASE; k <= LANE_EASE; k++) {
        const j = i + k;
        if (j >= 0 && j < n) open[j] = Math.min(open[j], Math.max(0, Math.abs(k) - 2) / (LANE_EASE - 2));
      }
    }

    this.slotA = sideA ? { u: head + sideA.u, lat: sideA.lat } : { u: spurA > 0 ? head - spurA : head, lat: 0 };
    this.slotB = sideB ? { u: head + sideB.u, lat: sideB.lat } : { u: head + len + spurB, lat: 0 };
    this.streetA = !sideA;
    this.streetB = !sideB;
  }

  /** Track distance of a road distance. */
  u(s: number): number {
    return this.head + s;
  }

  /** Is this stretch of the track the built road (not a yard spur)? */
  onRoad(u: number): boolean {
    return u >= this.head && u <= this.head + this.road.length;
  }

  /** Which end of the road a town is at: +1 = `b` (the far end of `u`), -1 = `a`. */
  endOf(town: SettlementId): 1 | -1 {
    return town === this.road.b ? 1 : -1;
  }

  /** Do pack animals stand aside from the carts' line at a town's yard (a yard in the street)? */
  packAside(town: SettlementId): boolean {
    return this.endOf(town) > 0 ? this.streetB : this.streetA;
  }

  /**
   * Where the `k`-th caravan standing at a town stands (0 = the yard itself, the next ones
   * lined up toward the open road). With `aside`, the `k`-th place of the pack animals' own line
   * along the side of the street (see `packAside`). Fills and returns `out`.
   */
  slot(town: SettlementId, k: number, out: TrackSlot, aside = false): TrackSlot {
    const end = this.endOf(town), base = end > 0 ? this.slotB : this.slotA;
    if (aside) {
      // Three along the street, then on past the yard. The side is the one that keeps the animal
      // between its leader and the wall when it faces the open road.
      const off = k < 3 ? PACK_FIRST + k * PACK_GAP : -PACK_FIRST - (k - 3) * PACK_GAP;
      out.u = Math.max(0, Math.min(this.length, base.u - end * off));
      out.lat = base.lat - end * PACK_SIDE;
      out.ramp = PACK_RAMP;
      return out;
    }
    out.u = Math.max(0, Math.min(this.length, base.u - end * k * SLOT_GAP));
    out.lat = base.lat;
    out.ramp = RAMP;
    return out;
  }

  /** Unsmoothed feet height at a track distance. */
  feetAt(u: number): number {
    return this.feet[Math.max(0, Math.min(this.n - 1, Math.round(u)))];
  }

  /** The point `lat` to the right of the centre line at `u` (right of travel toward `b`). */
  point(u: number, lat: number, out: TrackPoint): TrackPoint {
    const f = Math.max(0, Math.min(this.n - 1 - 1e-4, u));
    const i = Math.floor(f), t = f - i;
    const X = this.X, Y = this.Y, Z = this.Z;
    out.x = X[i] + (X[i + 1] - X[i]) * t;
    out.y = Y[i] + (Y[i + 1] - Y[i]) * t;
    out.z = Z[i] + (Z[i + 1] - Z[i]) * t;
    if (lat !== 0) {
      // The tangent eased between the two samples, so the lane swings round a corner instead of stepping.
      const n1 = this.n - 1, a = Math.max(0, i - 1), b = Math.min(n1, i + 2);
      const dx = X[i + 1] - X[a] + (X[b] - X[i] - (X[i + 1] - X[a])) * t;
      const dz = Z[i + 1] - Z[a] + (Z[b] - Z[i] - (Z[i + 1] - Z[a])) * t;
      const d = Math.hypot(dx, dz) || 1;
      out.x += (-dz / d) * lat;
      out.z += (dx / d) * lat;
    }
    return out;
  }

  /** How far to the side a caravan heading `dir` runs at `u`: its lane, easing over to its slot near it. */
  lateral(u: number, dir: number, slot: TrackSlot | null): number {
    const f = Math.max(0, Math.min(this.n - 1 - 1e-4, u)), i = Math.floor(f);
    const lane = dir * LANE * (this.open[i] + (this.open[i + 1] - this.open[i]) * (f - i));
    if (!slot) return lane;
    const d = Math.abs(u - slot.u), ramp = slot.ramp ?? RAMP;
    if (d >= ramp) return lane;
    const w = 1 - d / ramp, k = w * w * (3 - 2 * w);
    return lane + (slot.lat - lane) * k;
  }

  /**
   * The cart with its origin at `u`, heading `dir` (+1 toward `b`), both axles on the ground.
   * `slot` is the yard slot it is pulling into or out of (null on the open road).
   * Alloc-free; a pure function of its arguments.
   */
  pose(u: number, dir: number, slot: TrackSlot | null, out: CartPose): CartPose {
    const ur = u - dir * AXLE_REAR, uf = u + dir * AXLE_FRONT, ua = uf + dir * 1.6;
    const R = this.point(ur, this.lateral(ur, dir, slot), scratchA);
    const F = this.point(uf, this.lateral(uf, dir, slot), scratchB);
    const A = this.point(ua, this.lateral(ua, dir, slot), scratchC);
    let hx = F.x - R.x, hz = F.z - R.z;
    const run = Math.hypot(hx, hz);
    if (run > 1e-4) {
      hx /= run;
      hz /= run;
    } else {
      hx = 0;
      hz = -dir;
    }
    out.x = R.x + hx * AXLE_REAR;
    out.z = R.z + hz * AXLE_REAR;
    out.y = R.y + ((F.y - R.y) * AXLE_REAR) / (AXLE_REAR + AXLE_FRONT);
    out.yaw = Math.atan2(-hx, -hz);
    out.pitch = run > 1e-4 ? Math.atan2(F.y - R.y, run) : 0;
    const ax = A.x - F.x, az = A.z - F.z;
    const steer = ax * ax + az * az > 1e-6 ? wrapAngle(Math.atan2(-ax, -az) - out.yaw) : 0;
    out.steer = Math.max(-0.6, Math.min(0.6, steer));
    return out;
  }
}

// ============================================================================ sim phase -> view state

export interface CaravanStance {
  /** Standing in a yard (true) or on the road (false). */
  standing: boolean;
  /** The town whose yard it stands in; while travelling, the town it is making for. */
  town: SettlementId;
  /** Which way it faces along the road: +1 toward end `b`. A standing caravan faces the open road. */
  dir: 1 | -1;
  /** On the road but stopped by an ambush or by beasts. */
  held: boolean;
}

/**
 * What a caravan is doing, as a view must show it. `road` is the road of its trip, or for one
 * that has not travelled yet the road its town's yard is on (null: there is none, and nothing
 * is shown).
 */
export function caravanStance(c: Caravan, road: Road | null, now: number, out: CaravanStance): CaravanStance {
  out.held = false;
  if (c.phase === 'outbound' || c.phase === 'inbound') {
    const to = c.phase === 'outbound' ? c.dest : c.home;
    out.standing = false;
    out.town = to;
    out.dir = road && to === road.a ? -1 : 1;
    out.held = c.ambush !== 0 || now < c.heldUntil;
    return out;
  }
  // The far yard while trading (a peddler has made that town its home by then), else its own.
  let town = c.home;
  if (c.phase === 'trading' && road && c.s !== endS(road, c.home)) town = c.dest;
  out.standing = true;
  out.town = town;
  out.dir = road && town === road.b ? -1 : 1;
  return out;
}

// ============================================================================ the road ahead

export interface RoadProbe {
  blocked: boolean;
  /** Track distance of the first bad stretch. */
  u: number;
  /** A hole (true) or something standing on the road (false). */
  gap: boolean;
}

/** The probe looks this far ahead of the cart's origin: from the ox's nose to a few lengths on. */
export const PROBE_FROM = 4;
export const PROBE_TO = 11;

/**
 * Is the road ahead of a cart at `u` heading `dir` fit to drive? Looks a few cells ahead across
 * the cart's lane for a hole deeper than a step (nothing for two voxels under the wheels) or for
 * something solid at body height. Only the built road is judged: yard spurs are the town's
 * ground. Alloc-free.
 */
export function probeTrack(solid: SolidFn, track: RoadTrack, u: number, dir: number, out: RoadProbe): RoadProbe {
  out.blocked = false;
  out.u = u;
  out.gap = false;
  for (let d = PROBE_FROM; d <= PROBE_TO; d++) {
    const uu = u + dir * d;
    if (!track.onRoad(uu)) continue;
    const feet = track.feetAt(uu), lane = track.lateral(uu, dir, null);
    for (let k = -1; k <= 1; k++) {
      const p = track.point(uu, lane + k * 0.8, scratchA);
      const x = Math.floor(p.x), z = Math.floor(p.z);
      const wall = solid(x, feet + 1, z);
      const hole = !wall && !solid(x, feet - 1, z) && !solid(x, feet - 2, z);
      if (wall || hole) {
        out.blocked = true;
        out.u = uu;
        out.gap = hole;
        return out;
      }
    }
  }
  return out;
}

// ============================================================================ hailing

/** A hail carries this far from the edge of a rig's footprint, measured on the ground. */
export const HAIL_REACH = 2.75;
/** ...from someone whose feet are no further than this above or below the road under the rig. */
export const HAIL_BAND = 2.5;

/** A rig's footprint on the ground: how far it reaches ahead of and behind its origin, and to either side of its heading. */
export interface RigFootprint {
  ahead: number;
  behind: number;
  half: number;
}

/** Where a rig stands: its origin on the ground, its heading (`CartPose.yaw`) and its nose-up pitch. */
export interface RigPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

/** The `merchant_cart` from its origin: tailgate behind, wheel hubs to the side; the `draft_ox`'s nose ahead of its own root. */
const CART_TAIL = 1.5, CART_HALF = 1, OX_NOSE = 2.2;
/** A pack mule or a courier's horse from its root, with its handler on foot at its shoulder. */
const PACK_FOOTPRINT: Readonly<RigFootprint> = { ahead: 2, behind: 1.1, half: 1.1 };

/**
 * The footprint of a cart whose ox stands `lead` ahead of the cart's origin (tailgate to the ox's
 * nose, bench and driver inside it), or of a pack animal and its handler.
 */
export function rigFootprint(cart: boolean, lead: number, out: RigFootprint): RigFootprint {
  out.ahead = cart ? lead + OX_NOSE : PACK_FOOTPRINT.ahead;
  out.behind = cart ? CART_TAIL : PACK_FOOTPRINT.behind;
  out.half = cart ? CART_HALF : PACK_FOOTPRINT.half;
  return out;
}

/**
 * How far feet at (px, py, pz) stand from a rig's footprint, on the ground: 0 inside it, and
 * Infinity when they are more than `HAIL_BAND` above or below the road under the nearest part of
 * the rig (a roof, a bridge deck, a cellar). The driver's bench height plays no part.
 */
export function hailDistance(px: number, py: number, pz: number, rig: Readonly<RigPose>, fp: Readonly<RigFootprint>): number {
  const sin = Math.sin(rig.yaw), cos = Math.cos(rig.yaw);
  const dx = px - rig.x, dz = pz - rig.z;
  // Forward is (-sin, -cos), right is (cos, -sin): the frame `RoadTrack.pose` and the views stand a rig in.
  const along = -dx * sin - dz * cos, lat = Math.abs(dx * cos - dz * sin);
  const near = Math.max(-fp.behind, Math.min(fp.ahead, along));
  if (Math.abs(py - (rig.y + near * Math.tan(rig.pitch))) > HAIL_BAND) return Infinity;
  return Math.hypot(along - near, Math.max(0, lat - fp.half));
}

/** Can someone standing at (px, py, pz) hail this rig's crew? */
export function inHailReach(px: number, py: number, pz: number, rig: Readonly<RigPose>, fp: Readonly<RigFootprint>): boolean {
  return hailDistance(px, py, pz, rig, fp) < HAIL_REACH;
}

// ============================================================================ words

/** "24 grain and 12 wood" for a cargo; '' when there is none. */
export function cargoText(cargo: Readonly<Stock>): string {
  const parts: string[] = [];
  for (let i = 0; i < TRADE_GOODS.length; i++) {
    const g = TRADE_GOODS[i];
    if (cargo[g] > 0) parts.push(`${cargo[g]} ${g}`);
  }
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0];
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/** What a crew can truthfully say: every name comes from the realm, nothing is invented here. */
export interface CrewFacts {
  /** The caravan's own town, the town it trades with on this trip, and the town it is standing in or making for. */
  home: string;
  dest: string;
  town: string;
  /** The yard it stands at ('' on the road, or in a town without one). */
  yard: string;
  road: string;
  /** Clock time its phase ends ("06:15"), '' when it has no end. */
  when: string;
}

/**
 * The line a driver gives when hailed: where the caravan is bound and what it carries, from its
 * real state, said where it is (a yard of the right town, or the road by name).
 */
export function crewLine(c: Caravan, now: number, f: CrewFacts): string {
  const load = cargoText(c.cargo);
  const at = f.yard ? `at the ${f.yard}` : `in ${f.town}`;
  const travelling = c.phase === 'outbound' || c.phase === 'inbound';
  if (travelling) {
    if (c.ambush !== 0 || now < c.heldUntil) return `We are set upon on the ${f.road}. Nothing moves until this is settled.`;
    if (c.blocked) return `The ${f.road} is broken ahead. We wait here until it is mended.`;
  }
  if (c.kind === 'courier') {
    switch (c.phase) {
      case 'loading':
      case 'outbound': return c.gift > 0 ? `Bound for ${f.dest} with a gift of ${c.gift} coin from the Chief of ${f.home}.` : `Bound for ${f.dest} with word from ${f.home}.`;
      case 'trading': return `Resting the horse in ${f.town} before the road home to ${f.home}.`;
      case 'inbound': return `Homeward to ${f.home} on the ${f.road}.`;
      default: return `Waiting ${at} for word to carry.`;
    }
  }
  if (c.kind === 'peddler') {
    const bags = load ? `${load} in the panniers` : 'the panniers empty';
    switch (c.phase) {
      case 'loading': return `Packing the mule ${at} for ${f.dest}: ${bags}.`;
      case 'outbound': return `On the ${f.road} to ${f.dest}, ${bags}.`;
      case 'inbound': return `On the ${f.road} back to ${f.home}, ${bags}.`;
      case 'trading': return `Selling ${at}. ${f.town} is home until I take the road again.`;
      default: return `Resting ${at}, ${bags}.`;
    }
  }
  const bed = load ? `with ${load}` : 'the bed empty';
  const guard = c.escort > 0 && travelling ? ' The Guard Captain sent a guard to ride with us.' : '';
  switch (c.phase) {
    case 'loading': return load ? `Loading ${at}: ${load} for ${f.dest}. We roll at ${f.when}.` : `Making ready ${at} for ${f.dest}. We roll at ${f.when}.`;
    case 'outbound': return `Bound for ${f.dest} on the ${f.road}, ${bed}.${guard}`;
    case 'trading': return c.turned ? `${f.town} has shut its gate to our trade. We turn for ${f.home}.` : `Trading ${at}${f.yard ? ` in ${f.town}` : ''}. We start back for ${f.home} at ${f.when}.`;
    case 'inbound': return `Homeward to ${f.home} on the ${f.road}, ${bed}.${guard}`;
    case 'unloading': return load ? `Unloading ${at}: ${load} from ${f.dest}.` : `Back from ${f.dest}. Putting the cart away ${at}.`;
    default: return f.when ? `Nothing to haul yet. The yard loads at ${f.when}.` : 'Nothing to haul yet.';
  }
}

/** What a hailed crew will speak of, in the order repeated hails bring it up. */
export const HAIL_TOPICS = ['route', 'road', 'word'] as const;
export type HailTopic = (typeof HAIL_TOPICS)[number];

function daysAgo(today: number, day: number): string {
  const n = today - day;
  return n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;
}

/** A camp as the road speaks of it: "bandits from Broken Axle Camp", "wolves of Wolf Den". */
function campFolk(camp: Readonly<Camp>): string {
  switch (camp.kind) {
    case 'boar': return `the spirit boar of ${camp.name}`;
    case 'wolves': return `wolves of ${camp.name}`;
    default: return `${camp.kind} from ${camp.name}`;
  }
}

/**
 * What a crew say of the road's dangers: the camps on `road` that have shown themselves and still
 * stand (`Camp.known`, strength above nothing), worst first, with what each last did and when.
 * A camp nobody has seen is not spoken of: the crew do not know it either.
 */
export function roadLine(camps: readonly Readonly<Camp>[], road: number, roadName: string, today: number): string {
  const seen: Readonly<Camp>[] = [];
  for (let i = 0; i < camps.length; i++) if (camps[i].road === road && camps[i].known && camps[i].strength > 0) seen.push(camps[i]);
  if (seen.length === 0) return `The ${roadName} has been quiet. No camp has shown itself along it.`;
  seen.sort((a, b) => Math.max(b.robbedDay, b.sightedDay) - Math.max(a.robbedDay, a.sightedDay) || a.id - b.id);
  const tell = (c: Readonly<Camp>): string => {
    if (c.robbedDay > 0 && c.robbedDay >= c.sightedDay) return `${campFolk(c)} robbed a cart ${daysAgo(today, c.robbedDay)}`;
    if (c.sightedDay > 0) return `${campFolk(c)} harried a cart ${daysAgo(today, c.sightedDay)}`;
    return `${campFolk(c)} keep to their camp by it`;
  };
  const first = tell(seen[0]);
  return seen.length === 1 ? `Mind the ${roadName}: ${first}.` : `Mind the ${roadName}: ${first}, and ${tell(seen[1])}.`;
}

/**
 * The word a crew carry: the weightiest, newest item in the caravan's own satchel (`Caravan.news`,
 * picked up where it last set out from), told as the realm worded it (a `NewsItem.detail` reads
 * after "word that" and names its own town). With nothing aboard, they say so. An item about the
 * player is left to the towns to tell.
 */
export function wordLine(c: Readonly<Caravan>, news: readonly Readonly<NewsItem>[], bound: string): string {
  let best: Readonly<NewsItem> | null = null;
  for (let i = 0; i < news.length; i++) {
    const n = news[i];
    if (c.news.indexOf(n.id) < 0 || n.about === 'player' || n.detail === '') continue;
    if (!best || n.weight > best.weight || (n.weight === best.weight && n.id > best.id)) best = n;
  }
  if (!best) return bound === '' ? 'I carry no word the road has not already had.' : `I carry no word that ${bound} has not already heard.`;
  return `I carry word that ${best.detail}.`;
}
