/**
 * TradeRoad — paves a road of the realm exactly along its authored polyline. Pure.
 *
 * The road is five voxels of cobble with worn edges. Its height follows the ground, smoothed
 * and slope-limited so the surface never steps more than one voxel and a tread is never shorter
 * than a cart: the ground under it is cut and filled, and the shoulders step back to the natural
 * terrain one voxel per column. Where the line crosses water it is carried by a timber bridge on
 * stone piers. Named waypoints get a small set-piece beside the road and a lantern milepost
 * stands about every 48 voxels.
 *
 * Everything is registered: `Trade Road · segment N`, the bridge, each set-piece and milepost.
 * A stretch that is already paved (Emerald Hollow's South Road) is taken over as it is.
 */
import type { RectXZ } from '../sim/layoutTypes';
import { makeRoad, pointAt } from '../sim/world/road';
import type { Road, RoadSpec } from '../sim/world/types';
import type { IPrefabRegistry, Vec3i } from '../types';
import { BlockId as B, SOLID } from './blocks';
import { isRedGround } from './RealmTerrain';
import { Sculptor, easeColumn, gradeColumn, groundTop } from './SiteTools';
import { hash } from './TownGenerator';
import type { VoxelWorld } from './VoxelWorld';

/** Half the paved width: columns within this of the centre line are road (five across). */
export const ROAD_HALF = 2.5;
/** How far the shoulders reach beyond the paving. */
const SHOULDER = 5;
/** Steepest grade: one voxel of rise per this many voxels of road. */
const TREAD = 4;
/** Sample spacing along the line. */
const DS = 0.5;
/** Length of road one segment prefab covers. */
export const SEGMENT_LENGTH = 24;
/** Height of the covered bridge's roof above its deck. */
const ROOF = 5;
/** Distance between lantern mileposts. */
export const MILEPOST_EVERY = 48;

export interface RoadWaypointSite {
  name: string;
  /** Distance along the road from end `a`. */
  s: number;
  /** Feet cell on the centre line. */
  cell: Vec3i;
  /** The set-piece that marks it (null for the gates). */
  prefab: string | null;
}

export interface RoadManifest {
  road: Road;
  /** Feet cell on the centre line for every whole voxel along the road (index = distance from end `a`). */
  centre: Vec3i[];
  waypoints: RoadWaypointSite[];
  /** The bridge: its prefab, and the feet cells at its two ends on the centre line. */
  bridge: { name: string; s0: number; s1: number; from: Vec3i; to: Vec3i } | null;
  /** Lantern voxel of every milepost. */
  mileposts: Vec3i[];
  /** Names of every prefab the road stage registered. */
  prefabs: string[];
  /** Column keys (x + z * world.sizeX) of every column the road stage changed or took over. */
  footprint: Set<number>;
}

export interface RoadOptions {
  /** Stretches that are already paved: taken over as they are, never rewritten. */
  paved?: readonly RectXZ[];
  /** Columns the road must leave alone (inside a gatehouse, say). */
  skip?: (x: number, z: number) => boolean;
}

const inRect = (r: RectXZ, x: number, z: number): boolean => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

function roadTop(x: number, z: number, d: number, natural: B): B {
  const h = hash(x, z, 5);
  const red = isRedGround(x, z);
  if (d > 1.5) {
    // Worn edges: gaps where the verge has crept in, moss (or dust) on the rest.
    if (h < 0.14) return red ? B.RedSand : natural === B.Grass ? B.Dirt : natural;
    if (h < 0.42) return red ? B.Stone : B.CobbleMossy;
  } else if (h < 0.1) return red ? B.Stone : B.CobbleMossy;
  return h > 0.93 ? B.Stone : B.Cobble;
}

const isWater = (world: VoxelWorld, x: number, z: number): boolean => world.getBlock(x, groundTop(world, x, z) + 1, z) === B.Water;

/** The floor a walker stands on inside a building (a gate passage): the lowest solid voxel with headroom over it. */
function floorUnder(world: VoxelWorld, x: number, z: number): number {
  const top = groundTop(world, x, z);
  for (let y = 2; y < top; y++) if (SOLID[world.getBlock(x, y, z)] === 1 && SOLID[world.getBlock(x, y + 1, z)] !== 1 && SOLID[world.getBlock(x, y + 2, z)] !== 1) return y;
  return top;
}

/** Pave `spec` into the world. Run it after the terrain and the towns' sites, before the ground tiles. */
export function buildTradeRoad(world: VoxelWorld, prefabs: IPrefabRegistry, spec: RoadSpec, opts: RoadOptions = {}): RoadManifest {
  const road = makeRoad(0, spec);
  const paved = opts.paved ?? [];
  const isPaved = (x: number, z: number): boolean => paved.some((r) => inRect(r, x, z));
  const skip = opts.skip ?? (() => false);
  const sx = world.sizeX;
  const footprint = new Set<number>();
  const names: string[] = [];
  const mark = (x: number, z: number): void => void footprint.add(x + z * sx);

  // ---------------------------------------------------------------- samples and the height profile
  const n = Math.floor(road.length / DS) + 1;
  const px = new Float32Array(n), pz = new Float32Array(n);
  const ground = new Float32Array(n), level = new Float32Array(n);
  const pinned = new Uint8Array(n), wet = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const p = pointAt(road, i * DS);
    px[i] = p.x;
    pz[i] = p.z;
    const x = Math.round(p.x), z = Math.round(p.z);
    wet[i] = isWater(world, x, z) ? 1 : 0;
  }
  // A bridge: the wet samples and a few voxels of abutment on each bank.
  let wet0 = -1, wet1 = -1;
  for (let i = 0; i < n; i++)
    if (wet[i]) {
      if (wet0 < 0) wet0 = i;
      wet1 = i;
    }
  const ABUT = Math.round(3 / DS);
  const span0 = wet0 < 0 ? -1 : Math.max(0, wet0 - ABUT), span1 = wet0 < 0 ? -1 : Math.min(n - 1, wet1 + ABUT);
  const onBridge = (i: number): boolean => i >= span0 && i <= span1;
  // The banks' height: the ground at the bridge's two ends.
  const bankY = span0 < 0 ? 0 : Math.max(groundTop(world, Math.round(px[span0]), Math.round(pz[span0])), groundTop(world, Math.round(px[span1]), Math.round(pz[span1])));

  for (let i = 0; i < n; i++) {
    const x = Math.round(px[i]), z = Math.round(pz[i]);
    const s = i * DS;
    if (span0 >= 0 && i >= span0 - 16 && i <= span1 + 16) {
      ground[i] = bankY;
      pinned[i] = 1;
    } else {
      ground[i] = skip(x, z) ? floorUnder(world, x, z) : groundTop(world, x, z);
      // The road meets what is already there at its ends, on paved stretches and inside buildings.
      if (s < 6 || s > road.length - 6 || isPaved(x, z) || skip(x, z)) pinned[i] = 1;
    }
  }
  const WINDOW = Math.round(8 / DS);
  for (let i = 0; i < n; i++) {
    if (pinned[i]) {
      level[i] = ground[i];
      continue;
    }
    let sum = 0, count = 0;
    for (let k = Math.max(0, i - WINDOW); k <= Math.min(n - 1, i + WINDOW); k++) {
      sum += ground[k];
      count++;
    }
    level[i] = sum / count;
  }
  const STEP = DS / TREAD;
  for (let i = 1; i < n; i++) if (!pinned[i]) level[i] = Math.max(level[i - 1] - STEP, Math.min(level[i - 1] + STEP, level[i]));
  for (let i = n - 2; i >= 0; i--) if (!pinned[i]) level[i] = Math.max(level[i + 1] - STEP, Math.min(level[i + 1] + STEP, level[i]));
  for (let i = 1; i < n; i++) if (!pinned[i]) level[i] = Math.max(level[i - 1] - STEP, Math.min(level[i - 1] + STEP, level[i]));
  const H = new Int16Array(n);
  for (let i = 0; i < n; i++) H[i] = Math.round(level[i]);
  // A tread shorter than a cart is not a tread: fold it into the one before.
  const MIN_RUN = Math.round(3 / DS);
  for (let i = 1; i < n; ) {
    let j = i;
    while (j < n && H[j] === H[i]) j++;
    if (H[i] !== H[i - 1] && j - i < MIN_RUN && j < n && !pinned[i]) for (let k = i; k < j; k++) H[k] = H[i - 1];
    i = j;
  }

  // ---------------------------------------------------------------- nearest sample of every column in reach
  const reach = ROAD_HALF + SHOULDER;
  let bx0 = Infinity, bz0 = Infinity, bx1 = -Infinity, bz1 = -Infinity;
  for (const w of road.polyline) {
    bx0 = Math.min(bx0, w.x);
    bz0 = Math.min(bz0, w.z);
    bx1 = Math.max(bx1, w.x);
    bz1 = Math.max(bz1, w.z);
  }
  const pad = Math.ceil(reach) + 1;
  bx0 = Math.max(1, Math.floor(bx0) - pad);
  bz0 = Math.max(1, Math.floor(bz0) - pad);
  bx1 = Math.min(world.sizeX - 2, Math.ceil(bx1) + pad);
  bz1 = Math.min(world.sizeZ - 2, Math.ceil(bz1) + pad);
  const gw = bx1 - bx0 + 1, gh = bz1 - bz0 + 1;
  const dist = new Float32Array(gw * gh).fill(Infinity);
  const near = new Int32Array(gw * gh).fill(-1);
  const R = Math.ceil(reach);
  for (let i = 0; i < n; i++) {
    const cx = Math.round(px[i]), cz = Math.round(pz[i]);
    for (let z = Math.max(bz0, cz - R); z <= Math.min(bz1, cz + R); z++)
      for (let x = Math.max(bx0, cx - R); x <= Math.min(bx1, cx + R); x++) {
        const d = Math.hypot(x - px[i], z - pz[i]);
        const g = x - bx0 + (z - bz0) * gw;
        if (d < dist[g]) {
          dist[g] = d;
          near[g] = i;
        }
      }
  }

  // ---------------------------------------------------------------- paving
  const segments: Sculptor[] = [];
  const segmentOf = (i: number): Sculptor => (segments[Math.floor((i * DS) / SEGMENT_LENGTH)] ??= new Sculptor(world, prefabs));
  const bridge = new Sculptor(world, prefabs);
  const deckY = bankY + 1;
  type Corner = { x: number; z: number; i: number };
  const corners: { first: Corner | null; last: Corner | null }[] = [{ first: null, last: null }, { first: null, last: null }];
  for (let z = bz0; z <= bz1; z++)
    for (let x = bx0; x <= bx1; x++) {
      const g = x - bx0 + (z - bz0) * gw;
      const d = dist[g], i = near[g];
      if (i < 0 || d > ROAD_HALF + 1.1) continue;
      if (onBridge(i)) {
        const water = isWater(world, x, z);
        const s = Math.round(i * DS);
        if (d <= ROAD_HALF) {
          if (water) {
            bridge.set(x, deckY, z, d > 1.5 || s % 4 === 0 ? B.WoodDark : B.WoodPlank);
            // Trestle legs under the edge beams, down to the river bed.
            if (d > 1.5 && s % 6 === 0) for (let y = groundTop(world, x, z) + 1; y < deckY; y++) bridge.set(x, y, z, B.WoodDark);
          } else {
            // Stone abutment: the step up from the road.
            for (let y = groundTop(world, x, z) + 1; y <= deckY; y++) bridge.set(x, y, z, hash(x, z + y, 7) < 0.3 ? B.Cobble : B.Stone);
          }
        } else {
          // Parapet: a kerb beam and a rail between stone piers; stone wing walls on the banks.
          const stone = !water || s % 6 === 0;
          if (stone) for (let y = groundTop(world, x, z) + 1; y < deckY; y++) bridge.set(x, y, z, hash(x, z + y, 7) < 0.35 ? B.CobbleMossy : B.Stone);
          bridge.set(x, deckY, z, stone ? B.Stone : B.WoodDark);
          bridge.set(x, deckY + 1, z, stone ? B.Cobble : B.WoodDark);
          // Vermilion posts carry the roof.
          if (water && s % 3 === 0) for (let y = deckY + 2; y <= deckY + ROOF - 1; y++) bridge.set(x, y, z, stone ? B.WoodDark : B.Vermilion);
          const side = (x - px[i]) * (pz[Math.min(n - 1, i + 1)] - pz[Math.max(0, i - 1)]) - (z - pz[i]) * (px[Math.min(n - 1, i + 1)] - px[Math.max(0, i - 1)]) > 0 ? 1 : 0;
          const c = corners[side];
          if (!c.first || i < c.first.i) c.first = { x, z, i };
          if (!c.last || i > c.last.i) c.last = { x, z, i };
        }
        // A slate roof over the span: a covered bridge, dry in the valley's rain.
        if (i >= wet0 - 1 && i <= wet1 + 1) {
          bridge.set(x, deckY + ROOF, z, d > ROAD_HALF ? B.RoofRidge : B.RoofSlate);
          if (d <= 1.5) bridge.set(x, deckY + ROOF + 1, z, d <= 0.75 ? B.RoofRidge : B.RoofSlate);
        }
        mark(x, z);
        continue;
      }
      if (d > ROAD_HALF) continue;
      if (skip(x, z)) {
        // Through a gatehouse the road is the passage's own floor: nothing is written, the way is noted.
        const y = floorUnder(world, x, z);
        if (Math.abs(y - H[i]) <= 1) mark(x, z);
        continue;
      }
      const seg = segmentOf(i);
      if (isPaved(x, z)) {
        // The lane's own cobble, under whatever a gate has stood on it.
        let y = groundTop(world, x, z);
        while (y > 1 && prefabs.prefabAt(x, y, z)) y--;
        seg.claim(x, y, z);
        mark(x, z);
        continue;
      }
      if (isWater(world, x, z)) continue;
      const old = groundTop(world, x, z);
      gradeColumn(world, x, z, H[i], roadTop(x, z, d, world.getBlock(x, old, z)));
      for (let y = Math.min(old + 1, H[i]); y <= H[i]; y++) seg.claim(x, y, z);
      seg.claim(x, H[i] - 1, z);
      mark(x, z);
    }
  // Lantern posts on the bridge's four corners.
  for (const c of corners)
    for (const e of [c.first, c.last]) {
      if (!e) continue;
      for (let y = groundTop(world, e.x, e.z) + 1; y <= deckY + 2; y++) bridge.set(e.x, y, e.z, B.Stone);
      bridge.set(e.x, deckY + 3, e.z, B.Lantern);
      bridge.set(e.x, deckY + 4, e.z, B.RoofRidge);
    }
  // Shoulders: step back to the natural ground one voxel per column.
  for (let z = bz0; z <= bz1; z++)
    for (let x = bx0; x <= bx1; x++) {
      const g = x - bx0 + (z - bz0) * gw;
      const d = dist[g], i = near[g];
      if (i < 0 || d <= ROAD_HALF || d > reach) continue;
      if (onBridge(i) || isPaved(x, z) || skip(x, z) || isWater(world, x, z)) continue;
      if (prefabs.prefabAt(x, groundTop(world, x, z), z)) continue; // somebody's building
      if (easeColumn(world, x, z, H[i], Math.ceil(d - ROAD_HALF))) mark(x, z);
    }

  segments.forEach((seg, k) => {
    const name = `${road.name} · segment ${k + 1}`;
    if (seg.register(name, 'ground')) names.push(name);
  });

  // ---------------------------------------------------------------- manifest: centre line, bridge
  const cellAt = (s: number): Vec3i => {
    const i = Math.max(0, Math.min(n - 1, Math.round(s / DS)));
    const x = Math.round(px[i]), z = Math.round(pz[i]);
    // On the bridge the walker is on the deck (or the abutment), under the roof.
    if (onBridge(i)) return { x, y: (bridge.get(x, deckY, z) !== B.Air ? deckY : groundTop(world, x, z)) + 1, z };
    if (skip(x, z)) return { x, y: floorUnder(world, x, z) + 1, z };
    return { x, y: world.surfaceY(x, z), z };
  };
  const centre: Vec3i[] = [];
  for (let s = 0; s <= Math.floor(road.length); s++) centre.push(cellAt(s));

  let bridgeSite: RoadManifest['bridge'] = null;
  const waypointS: number[] = [];
  {
    let run = 0;
    road.polyline.forEach((w, k) => {
      if (k > 0) run += Math.hypot(w.x - road.polyline[k - 1].x, w.z - road.polyline[k - 1].z);
      waypointS.push(run);
    });
  }
  if (span0 >= 0) {
    const mid = ((span0 + span1) / 2) * DS;
    let best = -1;
    road.polyline.forEach((w, k) => {
      if (w.name && (best < 0 || Math.abs(waypointS[k] - mid) < Math.abs(waypointS[best] - mid))) best = k;
    });
    const name = best >= 0 && Math.abs(waypointS[best] - mid) < 24 ? road.polyline[best].name! : `${road.name} Bridge`;
    bridge.register(name, 'structure');
    names.push(name);
    bridgeSite = { name, s0: span0 * DS, s1: span1 * DS, from: cellAt((span0 - 2) * DS), to: cellAt((span1 + 2) * DS) };
  }

  // ---------------------------------------------------------------- waypoint set-pieces
  const waypoints: RoadWaypointSite[] = [];
  road.polyline.forEach((w, k) => {
    if (!w.name) return;
    const s = waypointS[k];
    const site: RoadWaypointSite = { name: w.name, s, cell: cellAt(s), prefab: null };
    waypoints.push(site);
    if (bridgeSite && w.name === bridgeSite.name) {
      site.prefab = bridgeSite.name;
      return;
    }
    const piece = SET_PIECES[w.name];
    if (!piece || k === 0 || k === road.polyline.length - 1) return;
    const p = pointAt(road, s);
    // Beside the road, on the outside of the bend.
    const before = pointAt(road, Math.max(0, s - 4)), after = pointAt(road, Math.min(road.length, s + 4));
    const turn = before.dx * after.dz - before.dz * after.dx;
    const side = turn > 0 ? 1 : -1;
    const ox = Math.round(p.x + p.dz * side * piece.offset), oz = Math.round(p.z - p.dx * side * piece.offset);
    const sc = new Sculptor(world, prefabs);
    piece.build(sc, ox, groundTop(world, ox, oz), oz, { dx: p.dx, dz: p.dz, side });
    for (const c of sc.columns()) mark(c.x, c.z);
    if (sc.register(piece.prefab, 'structure')) {
      site.prefab = piece.prefab;
      names.push(piece.prefab);
    }
  });

  // ---------------------------------------------------------------- mileposts
  const mileposts: Vec3i[] = [];
  let post = 0;
  for (let s = MILEPOST_EVERY; s < road.length - 12; s += MILEPOST_EVERY) {
    const i = Math.round(s / DS);
    const x0 = Math.round(px[i]), z0 = Math.round(pz[i]);
    if (waypointS.some((ws) => Math.abs(ws - s) < 14) || isPaved(x0, z0) || skip(x0, z0) || (span0 >= 0 && i >= span0 - 12 && i <= span1 + 12)) continue;
    const p = pointAt(road, s);
    const side = post % 2 === 0 ? 1 : -1;
    const x = Math.round(p.x + p.dz * side * 4), z = Math.round(p.z - p.dx * side * 4);
    const y = groundTop(world, x, z);
    if (prefabs.prefabAt(x, y, z) || isWater(world, x, z)) continue;
    post++;
    const sc = new Sculptor(world, prefabs);
    sc.set(x, y + 1, z, B.Stone);
    sc.set(x, y + 2, z, B.WoodDark);
    sc.set(x, y + 3, z, B.WoodDark);
    sc.set(x, y + 4, z, B.Lantern);
    sc.set(x, y + 5, z, B.RoofRidge);
    mark(x, z);
    const name = `${road.name} Milepost ${post}`;
    sc.register(name, 'structure');
    names.push(name);
    mileposts.push({ x, y: y + 4, z });
  }

  return { road, centre, waypoints, bridge: bridgeSite, mileposts, prefabs: names, footprint };
}

// ============================================================================ waypoint set-pieces

interface SetPiece {
  prefab: string;
  /** How far from the centre line its middle stands. */
  offset: number;
  /** `y` is the top of the ground at (x, z); `dir` is the road's direction there and the side it stands on. */
  build(sc: Sculptor, x: number, y: number, z: number, dir: { dx: number; dz: number; side: number }): void;
}

/** A post on the ground at (x, z): its foot is set on whatever the ground is there. */
function post(sc: Sculptor, x: number, z: number, height: number, id: B, cap?: B): number {
  const y = groundTop(sc.world, x, z);
  for (let k = 1; k <= height; k++) sc.set(x, y + k, z, id);
  if (cap !== undefined) sc.set(x, y + height + 1, z, cap);
  return y;
}

/** A roofed signpost with a hanging lantern. */
function signpost(sc: Sculptor, x: number, z: number, alongX: boolean): void {
  const y = post(sc, x, z, 4, B.WoodDark);
  sc.set(x, y + 1, z, B.Stone);
  for (const t of [-1, 1]) {
    const ax = alongX ? x + t : x, az = alongX ? z : z + t;
    sc.set(ax, y + 3, az, B.WoodPlank);
    sc.set(ax, y + 5, az, B.RoofSlate);
  }
  sc.set(x, y + 5, z, B.RoofRidge);
  sc.set(alongX ? x : x + 1, y + 4, alongX ? z + 1 : z, B.WoodDark);
  sc.set(alongX ? x : x + 1, y + 3, alongX ? z + 1 : z, B.Lantern);
}

const SET_PIECES: Record<string, SetPiece> = {
  "Field's End": {
    prefab: "Field's End Signpost",
    offset: 5,
    build(sc, x, _y, z) {
      signpost(sc, x, z, true);
      // The last of the field walls.
      for (let k = 2; k <= 6; k++) post(sc, x - k, z, hash(x - k, z, 31) < 0.3 ? 2 : 1, hash(x - k, z, 32) < 0.4 ? B.CobbleMossy : B.Cobble);
    },
  },
  'Meadow Turn': {
    prefab: 'Meadow Turn Rest',
    offset: 6,
    build(sc, x, _y, z) {
      signpost(sc, x - 3, z, false);
      // A stone bench for whoever is waiting on a cart.
      for (const k of [0, 2]) post(sc, x + k, z, 1, B.Cobble);
      const y = groundTop(sc.world, x + 1, z);
      for (let k = 0; k <= 2; k++) sc.set(x + k, y + 2, z, B.Stone);
      post(sc, x + 5, z + 1, 1, B.Crate);
    },
  },
  'Ridge Foot Bend': {
    prefab: 'Ridge Foot Cairn',
    offset: 6,
    build(sc, x, _y, z) {
      // A cairn of ridge stone with a lamp niche.
      for (let dz = -1; dz <= 1; dz++)
        for (let dx = -1; dx <= 1; dx++) {
          const h = dx === 0 && dz === 0 ? 4 : Math.abs(dx) + Math.abs(dz) === 1 ? 2 : 1;
          const y = groundTop(sc.world, x + dx, z + dz);
          for (let k = 1; k <= h; k++) sc.set(x + dx, y + k, z + dz, hash(x + dx + k, z + dz, 33) < 0.35 ? B.CobbleMossy : B.Stone);
        }
      const top = groundTop(sc.world, x, z);
      sc.set(x, top + 1, z, B.SpiritLantern);
      sc.set(x, top + 2, z, B.RoofRidge);
    },
  },
  'Border Stone': {
    prefab: 'Border Stone',
    offset: 6,
    build(sc, x, _y, z, dir) {
      // The stele on its plinth.
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) post(sc, x + dx, z + dz, 1, Math.abs(dx) + Math.abs(dz) === 2 ? B.Cobble : B.Stone);
      const y = groundTop(sc.world, x, z);
      for (let k = 1; k <= 4; k++) sc.set(x, y + k, z, B.CaveStone);
      sc.set(x, y + 3, z, B.GoldTrim);
      sc.set(x, y + 5, z, B.RoofRidge);
      // A banner post for each realm, on its own side of the line: green for the Hollow, red for the Gorge.
      const alongX = Math.abs(dir.dx) >= Math.abs(dir.dz);
      for (const [t, cloth] of [[-3, B.BambooLeaves], [3, B.Vermilion]] as const) {
        const ax = alongX ? x + t * Math.sign(dir.dx || 1) : x, az = alongX ? z : z + t * Math.sign(dir.dz || 1);
        const py = post(sc, ax, az, 5, B.WoodDark, B.GoldTrim);
        sc.set(ax, py + 1, az, B.Stone);
        const bx = alongX ? ax : ax + 1, bz = alongX ? az + 1 : az;
        sc.set(bx, py + 5, bz, cloth);
        sc.set(bx, py + 4, bz, cloth);
        sc.set(bx, py + 3, bz, cloth);
      }
    },
  },
  'Milestone Wood': {
    prefab: 'Milestone Wood Milestone',
    offset: 5,
    build(sc, x, _y, z) {
      const y = post(sc, x, z, 2, B.Stone, B.GoldTrim);
      sc.set(x, y + 1, z, B.Cobble);
      // A felled log to sit on and the woodcutters' stack.
      for (let k = 2; k <= 5; k++) post(sc, x + k, z + 1, 1, B.PineTrunk);
      for (let k = -4; k <= -2; k++) post(sc, x + k, z + 1, k === -3 ? 2 : 1, B.PineTrunk);
    },
  },
  'Gorge Mouth': {
    prefab: 'Gorge Mouth Braziers',
    offset: 0,
    build(sc, x, _y, z, dir) {
      // A pair of rock pylons with iron fire-baskets, one each side of the road.
      const alongX = Math.abs(dir.dx) >= Math.abs(dir.dz);
      for (const t of [-5, 5]) {
        const cx = alongX ? x : x + t, cz = alongX ? z + t : z;
        for (let dz = 0; dz <= 1; dz++)
          for (let dx = 0; dx <= 1; dx++) {
            const y = groundTop(sc.world, cx + dx, cz + dz);
            for (let k = 1; k <= 3; k++) sc.set(cx + dx, y + k, cz + dz, k === 2 ? B.RedRockDark : B.RedRock);
            sc.set(cx + dx, y + 4, cz + dz, B.IronBlock);
          }
        const y = groundTop(sc.world, cx, cz) - 4;
        sc.set(cx, y + 5, cz, B.OvenGlow);
        sc.set(cx + 1, y + 5, cz + 1, B.OvenGlow);
        sc.set(cx + 1, y + 5, cz, B.IronBlock);
        sc.set(cx, y + 5, cz + 1, B.IronBlock);
      }
    },
  },
};
