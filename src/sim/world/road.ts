/**
 * Roads: authored polylines in pure data. The generator paves exactly these lines, so the
 * headless caravan and the 3D cart travel the same distance. Distance `s` along a road is
 * measured from its end `a`.
 */
import type { RectXZ, VillageLayout } from '../layoutTypes';
import { inRect } from '../layoutTypes';
import type { Road, RoadId, RoadSpec, SettlementId, Waypoint } from './types';

/** The Trade Road of plan §4.2: Emerald Hollow's South Gate to Redstone Gorge's West Gate. */
export const TRADE_ROAD_WAYPOINTS: readonly Waypoint[] = [
  { name: 'South Gate', x: 128, z: 186 },
  { name: "Field's End", x: 128, z: 238 },
  { name: 'Meadow Turn', x: 192, z: 240 },
  { name: 'Ridge Foot Bend', x: 232, z: 262 },
  { name: 'Border Stone', x: 300, z: 250 },
  { name: 'Serpent Bridge', x: 384, z: 216 },
  { name: 'Milestone Wood', x: 448, z: 198 },
  { name: 'Gorge Mouth', x: 504, z: 188 },
  { name: 'Redstone West Gate', x: 528, z: 188 },
];
/** Index of the Border Stone in `TRADE_ROAD_WAYPOINTS`. */
export const TRADE_ROAD_BORDER = 4;

function segLen(a: Waypoint, b: Waypoint): number {
  return Math.sqrt((b.x - a.x) * (b.x - a.x) + (b.z - a.z) * (b.z - a.z));
}

export function polylineLength(line: readonly Waypoint[]): number {
  let n = 0;
  for (let i = 1; i < line.length; i++) n += segLen(line[i - 1], line[i]);
  return n;
}

/** `s` of waypoint `index` (clamped to the line). */
export function waypointS(line: readonly Waypoint[], index: number): number {
  let n = 0;
  const end = Math.max(0, Math.min(line.length - 1, Math.floor(index)));
  for (let i = 1; i <= end; i++) n += segLen(line[i - 1], line[i]);
  return n;
}

export function makeRoad(id: RoadId, spec: RoadSpec): Road {
  if (spec.polyline.length < 2) throw new Error(`road ${spec.name}: needs at least two waypoints`);
  if (spec.a === spec.b) throw new Error(`road ${spec.name}: must join two different settlements`);
  const polyline = spec.polyline.map((w) => (w.name ? { x: w.x, z: w.z, name: w.name } : { x: w.x, z: w.z }));
  const length = polylineLength(polyline);
  const borderS = spec.border === undefined ? length / 2 : waypointS(polyline, spec.border);
  return { id, name: spec.name, a: spec.a, b: spec.b, polyline, length, borderS };
}

export interface RoadPoint {
  x: number;
  z: number;
  /** Unit direction of travel toward end `b`. */
  dx: number;
  dz: number;
  /** Index of the segment's first waypoint. */
  segment: number;
}

/** The point `s` voxels along the road from end `a` (clamped to the road). */
export function pointAt(road: Road, s: number): RoadPoint {
  const line = road.polyline;
  let left = Math.max(0, Math.min(road.length, s));
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i];
    const len = segLen(a, b);
    if (left <= len || i === line.length - 1) {
      const t = len > 0 ? Math.min(1, left / len) : 0;
      const dx = len > 0 ? (b.x - a.x) / len : 1, dz = len > 0 ? (b.z - a.z) / len : 0;
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, dx, dz, segment: i - 1 };
    }
    left -= len;
  }
  const last = line[line.length - 1];
  return { x: last.x, z: last.z, dx: 1, dz: 0, segment: line.length - 2 };
}

/** The nearest point of the road to (x, z): its `s` and how far off the road (x, z) is. */
export function projectOnto(road: Road, x: number, z: number): { s: number; dist: number } {
  const line = road.polyline;
  let best = Infinity, bestS = 0, run = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i];
    const vx = b.x - a.x, vz = b.z - a.z;
    const len2 = vx * vx + vz * vz;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / len2)) : 0;
    const px = a.x + vx * t, pz = a.z + vz * t;
    const d = Math.sqrt((x - px) * (x - px) + (z - pz) * (z - pz));
    const len = Math.sqrt(len2);
    if (d < best) {
      best = d;
      bestS = run + len * t;
    }
    run += len;
  }
  return { s: bestS, dist: best };
}

/** The end of the road `from` is at: 0 for `a`, `length` for `b`. */
export function endS(road: Road, at: SettlementId): number {
  return at === road.b ? road.length : 0;
}

export function otherEnd(road: Road, at: SettlementId): SettlementId {
  return at === road.a ? road.b : road.a;
}

/** Roads that touch a settlement, in id order. */
export function roadsOf(roads: readonly Road[], s: SettlementId): Road[] {
  const out: Road[] = [];
  for (let i = 0; i < roads.length; i++) if (roads[i].a === s || roads[i].b === s) out.push(roads[i]);
  return out;
}

/** The (first) road that joins two settlements directly, or null. */
export function roadBetween(roads: readonly Road[], a: SettlementId, b: SettlementId): Road | null {
  for (let i = 0; i < roads.length; i++) {
    const r = roads[i];
    if ((r.a === a && r.b === b) || (r.a === b && r.b === a)) return r;
  }
  return null;
}

/** Sim-minutes to travel a whole road at `speed` voxels per minute. */
export function travelMinutesOn(road: Road, speed: number): number {
  return Math.ceil(road.length / Math.max(0.01, speed));
}

/** How far inside a border the player must be before the realm hands them to the other town. */
export const BORDER_HYSTERESIS = 6;

/**
 * Which settlement's law applies at (x, z).
 *   1. Inside a settlement's bounds: that settlement (the nearest plaza if bounds overlap).
 *      Failing that, inside a settlement's outlying `grounds`: that settlement.
 *   2. Otherwise the nearest road decides: before its border line it is `a`'s, after it `b`'s.
 *      Within `BORDER_HYSTERESIS` of the line the current jurisdiction is kept, so standing on the
 *      Border Stone does not flicker.
 *   3. No roads at all: the nearest plaza.
 */
export function jurisdictionAt(
  layouts: readonly VillageLayout[], roads: readonly Road[], x: number, z: number, current: SettlementId,
): SettlementId {
  let inside = -1, insideDist = Infinity;
  for (let i = 0; i < layouts.length; i++) {
    if (!inRect(layouts[i].bounds, x, z)) continue;
    const d = plazaDistance(layouts[i], x, z);
    if (d < insideDist) {
      insideDist = d;
      inside = i;
    }
  }
  if (inside >= 0) return inside;
  for (let i = 0; i < layouts.length; i++) {
    const grounds = layouts[i].grounds;
    if (!grounds) continue;
    for (let g = 0; g < grounds.length; g++) if (inRect(grounds[g], x, z)) return i;
  }
  let road: Road | null = null, at = { s: 0, dist: Infinity };
  for (let i = 0; i < roads.length; i++) {
    const p = projectOnto(roads[i], x, z);
    if (p.dist < at.dist) {
      at = p;
      road = roads[i];
    }
  }
  if (road) {
    if ((current === road.a || current === road.b) && Math.abs(at.s - road.borderS) < BORDER_HYSTERESIS) return current;
    return at.s < road.borderS ? road.a : road.b;
  }
  let best = current, bestDist = Infinity;
  for (let i = 0; i < layouts.length; i++) {
    const d = plazaDistance(layouts[i], x, z);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
}

function plazaDistance(layout: VillageLayout, x: number, z: number): number {
  let px = (layout.bounds.x0 + layout.bounds.x1) / 2, pz = (layout.bounds.z0 + layout.bounds.z1) / 2;
  for (let i = 0; i < layout.places.length; i++) {
    if (layout.places[i].id === 'plaza') {
      px = layout.places[i].x;
      pz = layout.places[i].z;
    }
  }
  return Math.sqrt((x - px) * (x - px) + (z - pz) * (z - pz));
}

/** Shortest distance from a point to a rect (0 inside). */
export function distanceToRect(r: RectXZ, x: number, z: number): number {
  const dx = Math.max(r.x0 - x, 0, x - r.x1), dz = Math.max(r.z0 - z, 0, z - r.z1);
  return Math.sqrt(dx * dx + dz * dz);
}
