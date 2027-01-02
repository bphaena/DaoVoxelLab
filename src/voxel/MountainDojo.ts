/**
 * MountainDojo — the Cloud-Crane Mountain Dojo on its seat in the ridge east of Emerald Hollow,
 * and the trail that climbs to its gate from the Trade Road. Pure (no DOM, no clock, no random).
 *
 * The compound is the school-dojo pack's one blueprint, asked for through `schoolDojoPack()`. It
 * carries its own hillside (everything under a floor is solid, everything above one is cleared to
 * the sky), so this file builds no terrace and no stair: it grades ONE seat and stamps.
 *
 *   origin.y        read from the ground under the gate socket, never typed
 *   under the plot  a column lower than origin.y is filled with stone up to it
 *   uphill          the hill around the plot is cut to a stepped rock batter, two up per one out,
 *                   inside a collar `COLLAR` wide; past the collar the hill is left as it stands
 *   downhill        where the plot's own ground stands proud, rubble is banked against it, `APRON` wide
 *
 * Every earthwork is a column cut from the top or filled from the ground, so nothing overhangs
 * the plot and nothing floats. The compound registers one prefab; the collar, the rubble and the
 * trail are left to the ground tiles, like the wilderness trails.
 *
 * When the seam answers null the catalog fallback stands on the same seat (a hall, an arena and
 * a gate on one flat pad) and publishes the SAME landmark shape, so nothing downstream knows which
 * compound it is reading. The fallback is not tuned for looks.
 */
import { schoolDojoPack, type SchoolDojoPack } from '../packs/schoolDojoPack';
import type { RectXZ } from '../sim/layoutTypes';
import type { FacedCell, IPrefabRegistry, MountainDojoLandmark, PrefabInfo, Vec3i } from '../types';
import { BlockId as B, SOLID } from './blocks';
import type { DoorAt, DoorSize, DoorStyle } from './doors/doorways';
import { getAnyPrefab } from './prefabs';
import { OUTWARD, localToWorld, registerStamp, stampBlueprint, worldSocket, type PlacedPrefab, type PrefabStamp } from './prefabs/place';
import { rotatedDims, type Rotation } from './prefabs/schema';
import type { PlacedProp } from './props/placement';
import { cutTrail, gradeColumn, groundTop } from './SiteTools';
import { hash } from './TownGenerator';
import type { RoadManifest } from './TradeRoad';
import type { VoxelWorld } from './VoxelWorld';

/** Where the dojo goes. All of it is data: the tests hold wherever it sits. */
export interface MountainDojoSpec {
  name: string;
  /** Minimum x / z corner of the compound's footprint. Its height is read from the terrain. */
  origin: { x: number; z: number };
  /** Quarter turns clockwise from above; 0 puts the gate on the south side. (The fallback is always built at 0.) */
  rotation: Rotation;
  /** Where the trail leaves the Trade Road, and its bends on the way up to the gate (road end first). */
  trail: { head: { x: number; z: number }; bends: readonly { x: number; z: number }[] };
}

export const MOUNTAIN_DOJO: MountainDojoSpec = {
  name: 'Cloud-Crane Mountain Dojo',
  origin: { x: 248, z: 149 },
  rotation: 0,
  trail: { head: { x: 270, z: 255 }, bends: [{ x: 268, z: 232 }, { x: 278, z: 208 }] },
};

/** How far the hill around the plot may be cut back. */
export const COLLAR = 8;
/** How wide the rubble banked against a proud face may be. */
export const APRON = 4;
/** The roof peak keeps at least this much under the world's build ceiling (`sizeY - 4`). */
export const ROOF_MARGIN = 8;
/** Emerald Hollow's core box (x and z up to these): the dojo writes nothing in it. */
export const EMERALD_CORE = { x1: 236, z1: 240 } as const;

/** One of the compound's doors: the lowest corner of its doorway, as `DoorSeed.at` wants it. */
export interface MountainDojoDoor {
  id: string;
  at: DoorAt;
  style: DoorStyle;
  size: DoorSize;
  /** Name of the prefab it belongs to. */
  owner: string;
}

/** The dojo as built. Everything is in world coordinates. */
export interface MountainDojoBuild {
  name: string;
  /** False when the catalog fallback stands. */
  fromPack: boolean;
  /** What `landmarks.mountainDojo` publishes. */
  landmark: MountainDojoLandmark;
  /** The compound's footprint, and the footprint with its collar. */
  rect: RectXZ;
  seat: RectXZ;
  /** The compound's own prefab (the one named `name`) and every name the stage registered. */
  prefab: PrefabInfo;
  prefabs: string[];
  /** For the `DoorField`: one hinged door each. */
  doors: MountainDojoDoor[];
  /** For the `PropField`: the furniture with its tags, each with the name of the prefab that owns it. */
  props: (PlacedProp & { tag: string; owner: string })[];
  /** The Trade Road cell the trail leaves from, and how far along the road that is. */
  approach: Vec3i;
  roadS: number;
  /** Column keys (x + z * world.sizeX) the wilds must leave clear: the seat, the gate's forecourt, the trail. */
  footprint: Set<number>;
  /** Rectangles a wilderness site's own trail must not start in: the seat and the trail. */
  avoid: RectXZ[];
  /** Voxels of hill cut away (the plot and its collar), of stone filled under the plot, and of rubble banked. */
  earthwork: { cut: number; filled: number; rubble: number };
}

// ---------------------------------------------------------------------------- the two compounds

type Anchors = MountainDojoLandmark['anchors'];

interface Compound {
  fromPack: boolean;
  /** Footprint in the world. */
  rect: RectXZ;
  /** Layers from the floor layer to the roof peak, both included. */
  height: number;
  /** The gate socket's column (inside the footprint) and the step that leaves through it. */
  gate: { x: number; z: number; out: { x: number; z: number } };
  /** Grade what the stamp itself does not, stamp, register. */
  build(world: VoxelWorld, prefabs: IPrefabRegistry, originY: number, work: MountainDojoBuild['earthwork']): Stood;
}

interface Stood {
  prefab: PrefabInfo;
  prefabs: string[];
  anchors: Anchors;
  ring: { min: Vec3i; max: Vec3i };
  doors: MountainDojoDoor[];
  props: MountainDojoBuild['props'];
  /** Top of the compound's own ground at a footprint edge column: the collar is graded against it. */
  edgeTop(x: number, z: number): number;
}

/** Ground a builder may lean earth against or cut a batter up from: not a wall, a post or a roof. */
const EARTH: ReadonlySet<number> = new Set([B.Stone, B.Cobble, B.CobbleMossy, B.CaveStone, B.Dirt, B.Grass, B.PlazaTile]);

const GLOWS: ReadonlySet<number> = new Set([B.Lantern, B.SpiritLantern, B.SpiritCrystal, B.OvenGlow]);

/** How many solid voxels of what stood there a stamp carved away. */
function carvedOf(stamp: PrefabStamp): number {
  let n = 0;
  for (const i of stamp.carved) if (SOLID[stamp.previous.get(i) ?? B.Air] === 1) n++;
  return n;
}

function packCompound(pack: SchoolDojoPack, spec: MountainDojoSpec): Compound {
  const bp = pack.blueprint();
  const dims = rotatedDims(bp.dims, spec.rotation);
  const flat: PlacedPrefab = { blueprint: bp, origin: { x: spec.origin.x, y: 0, z: spec.origin.z }, rotation: spec.rotation };
  const socket = worldSocket(flat, bp.sockets[0]);
  return {
    fromPack: true,
    rect: { x0: spec.origin.x, z0: spec.origin.z, x1: spec.origin.x + dims.x - 1, z1: spec.origin.z + dims.z - 1 },
    height: bp.dims.y,
    gate: { x: socket.center.x, z: socket.center.z, out: OUTWARD[socket.side] },
    build(world, prefabs, originY, work) {
      // No palette: the compound stands as drawn, which is the school's look.
      const placed = pack.stamp(world, { x: spec.origin.x, y: originY, z: spec.origin.z }, spec.rotation);
      work.cut += carvedOf(placed.stamp);
      const prefab = registerStamp(prefabs, world, placed.stamp, spec.name);
      const yard = bp.areas.find((a) => a.id === 'courtyard');
      if (!yard) throw new Error(`${spec.name}: the pack's compound has no courtyard area`);
      const a = localToWorld(placed.stamp, yard.min.x, yard.min.y, yard.min.z), b = localToWorld(placed.stamp, yard.max.x, yard.max.y, yard.max.z);
      return {
        prefab,
        prefabs: [spec.name],
        anchors: placed.anchors,
        ring: { min: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), z: Math.min(a.z, b.z) }, max: { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y), z: Math.max(a.z, b.z) } },
        doors: placed.doors.map((d) => ({ id: d.id, at: { x: d.x, y: d.y, z: d.z, rot: d.rot }, style: d.style, size: d.size, owner: spec.name })),
        props: placed.props.map((p) => ({ ...p, owner: spec.name })),
        // The blueprint's ground under this column: solid from the floor layer up, as far as it is earth.
        edgeTop(x, z) {
          let y = originY - 1;
          while (y + 1 < world.sizeY && EARTH.has(world.getBlock(x, y + 1, z))) y++;
          return y;
        },
      };
    },
  };
}

/**
 * The catalog fallback, in the seat's own cells (x east, z south, feet one above the pad): the
 * banquet hall turned to open east, the arena beside it, the gate south of the arena. It is one
 * row deeper than the pack's plot (the arena and the gate are 23 + 17 deep).
 */
const FALLBACK = {
  dims: { x: 45, z: 40 },
  hall: { id: 'noble_banquet_hall', x: 0, z: 0, rot: 1 as Rotation, suffix: '' },
  arena: { id: 'sword_testing_arena', x: 20, z: 0, rot: 0 as Rotation, suffix: ' Arena' },
  gate: { id: 'sect_mountain_gate', x: 18, z: 23, rot: 0 as Rotation, suffix: ' Gate', socket: 'S13' },
  anchors: {
    gateEntry: [31, 1, 39, 'N'],
    masterSpot: [8, 2, 13, 'E'],
    discipleSpots: [[3, 1, 6, 'E'], [13, 1, 6, 'W'], [3, 1, 20, 'E'], [13, 1, 20, 'W']],
    dummySpots: [[28, 1, 4, 'N'], [31, 1, 4, 'N'], [34, 1, 4, 'N']],
    workbenchSpot: [8, 1, 7, 'N'],
    steleSpot: [12, 1, 30, 'N'],
    meditationSpot: [4, 1, 33, 'W'],
    sparringCenter: [31, 3, 11, 'S'],
  },
  /** The arena's raised floor. */
  ring: { min: [26, 3, 6], max: [36, 11, 16] },
  /** Minimum corner of each prop's footprint, on the pad. */
  workbench: [6, 4],
  stele: [11, 28],
  dummies: [[28, 2], [30.5, 2], [33, 2]],
} as const;

function fallbackCompound(spec: MountainDojoSpec): Compound {
  const F = FALLBACK, ox = spec.origin.x, oz = spec.origin.z;
  const pieces = [F.hall, F.arena, F.gate].map((p) => ({ ...p, bp: getAnyPrefab(p.id) }));
  const gatePiece: PlacedPrefab = { blueprint: pieces[2].bp, origin: { x: ox + F.gate.x, y: 0, z: oz + F.gate.z }, rotation: F.gate.rot };
  const socket = worldSocket(gatePiece, F.gate.socket);
  return {
    fromPack: false,
    rect: { x0: ox, z0: oz, x1: ox + F.dims.x - 1, z1: oz + F.dims.z - 1 },
    height: Math.max(...pieces.map((p) => p.bp.dims.y)),
    gate: { x: socket.center.x, z: socket.center.z, out: OUTWARD[socket.side] },
    build(world, prefabs, originY, work) {
      // One flat pad: the catalog's buildings bring no hillside of their own.
      for (let z = oz; z < oz + F.dims.z; z++)
        for (let x = ox; x < ox + F.dims.x; x++) {
          const top = groundTop(world, x, z);
          if (top > originY) work.cut += top - originY;
          gradeColumn(world, x, z, originY, hash(x, z, 171) < 0.2 ? B.CobbleMossy : B.Grass, world.sizeY - 1 - originY, B.Stone);
        }
      const names: string[] = [];
      const infos = pieces.map((p) => {
        // The catalog's halls are lit for a town; up here fewer than half of the lamps burn (the glow budget).
        const stamp = stampBlueprint(world, p.bp, { x: ox + p.x, y: originY, z: oz + p.z }, p.rot, {
          remap: (id, x, y, z) => (GLOWS.has(id) && hash(x * 7 + y * 13, z * 5 + y, 174) >= 0.42 ? B.WoodDark : id),
        });
        const name = spec.name + p.suffix;
        names.push(name);
        return registerStamp(prefabs, world, stamp, name);
      });
      const cell = (c: readonly [number, number, number, FacedCell['facing']]): FacedCell => ({ x: ox + c[0], y: originY + c[1], z: oz + c[2], facing: c[3] });
      const box = (c: readonly [number, number, number]): Vec3i => ({ x: ox + c[0], y: originY + c[1], z: oz + c[2] });
      const A = F.anchors, feet = originY + 1;
      const prop = (propId: string, at: readonly [number, number], tag: string, owner: string): MountainDojoBuild['props'][number] => ({ propId, x: ox + at[0], y: feet, z: oz + at[1], rot: 0, tag, owner });
      return {
        prefab: infos[0],
        prefabs: names,
        anchors: {
          gateEntry: cell(A.gateEntry),
          masterSpot: cell(A.masterSpot),
          discipleSpots: [cell(A.discipleSpots[0]), cell(A.discipleSpots[1]), cell(A.discipleSpots[2]), cell(A.discipleSpots[3])],
          dummySpots: [cell(A.dummySpots[0]), cell(A.dummySpots[1]), cell(A.dummySpots[2])],
          workbenchSpot: cell(A.workbenchSpot),
          steleSpot: cell(A.steleSpot),
          meditationSpot: cell(A.meditationSpot),
          sparringCenter: cell(A.sparringCenter),
        },
        ring: { min: box(F.ring.min), max: box(F.ring.max) },
        doors: [],
        props: [
          prop('technique_workbench', F.workbench, 'technique_workbench', names[0]),
          prop('technique_stele', F.stele, 'technique_stele', names[0]),
          ...F.dummies.map((at, i) => prop('training_dummy', at, `dojo_dummy_${i}`, names[1])),
        ],
        edgeTop: () => originY,
      };
    },
  };
}

// ---------------------------------------------------------------------------- the seat

const ROCK = (x: number, z: number): B => {
  const h = hash(x, z, 172);
  return h < 0.16 ? B.CobbleMossy : h < 0.4 ? B.Cobble : B.Stone;
};
const RUBBLE = (x: number, y: number, z: number): B => {
  const h = hash(x + y * 31, z - y * 17, 173);
  return h < 0.3 ? B.CobbleMossy : h < 0.72 ? B.Cobble : B.Stone;
};

const grow = (r: RectXZ, by: number): RectXZ => ({ x0: r.x0 - by, z0: r.z0 - by, x1: r.x1 + by, z1: r.z1 + by });
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/**
 * Grade the collar around a stamped plot. Each column is judged alone against the plot's own
 * ground at the nearest edge (`edgeTop`) and its distance `d` from the plot: higher than two up
 * per one out, it is cut down to that and capped with rock; standing under a proud face and
 * within `APRON`, rubble is banked on it, one down per one out from just under that face.
 */
function gradeCollar(world: VoxelWorld, c: Compound, stood: Stood, work: MountainDojoBuild['earthwork']): void {
  const { rect, gate } = c;
  const seat = grow(rect, COLLAR);
  for (let z = seat.z0; z <= seat.z1; z++)
    for (let x = seat.x0; x <= seat.x1; x++) {
      if (x >= rect.x0 && x <= rect.x1 && z >= rect.z0 && z <= rect.z1) continue;
      if (x < 1 || z < 1 || x >= world.sizeX - 1 || z >= world.sizeZ - 1) continue;
      const ex = clamp(x, rect.x0, rect.x1), ez = clamp(z, rect.z0, rect.z1);
      const d = Math.max(Math.abs(x - ex), Math.abs(z - ez));
      const edge = stood.edgeTop(ex, ez), top = groundTop(world, x, z);
      const batter = edge + 2 * d;
      if (top > batter) {
        for (let y = world.sizeY - 1; y > batter; y--) {
          const id = world.getBlock(x, y, z);
          if (id === B.Air) continue;
          if (SOLID[id] === 1) work.cut++;
          world.setBlock(x, y, z, B.Air);
        }
        world.setBlock(x, batter, z, ROCK(x, z));
        continue;
      }
      if (d > APRON) continue;
      // The way in stays as it lies.
      const along = (x - gate.x) * gate.out.x + (z - gate.z) * gate.out.z, across = Math.abs((x - gate.x) * gate.out.z) + Math.abs((z - gate.z) * gate.out.x);
      if (along > 0 && across <= COLLAR) continue;
      const bank = Math.min(top + APRON + 1 - d, edge - d);
      for (let y = top + 1; y <= bank; y++) {
        world.setBlock(x, y, z, RUBBLE(x, y, z));
        work.rubble++;
      }
    }
}

/**
 * Build the dojo: seat, compound, trail. Run after the Trade Road and before the wilderness
 * sites, the wilds and the ground tiles. `pack` is the seam's answer (null stamps the fallback).
 */
export function buildMountainDojo(world: VoxelWorld, prefabs: IPrefabRegistry, road: RoadManifest, spec: MountainDojoSpec = MOUNTAIN_DOJO, pack: SchoolDojoPack | null = schoolDojoPack()): MountainDojoBuild {
  const c = pack ? packCompound(pack, spec) : fallbackCompound(spec);
  const { rect, gate } = c, seat = grow(rect, COLLAR), sx = world.sizeX;
  if (seat.x0 < 1 || seat.z0 < 1 || seat.x1 >= sx - 1 || seat.z1 >= world.sizeZ - 1) throw new Error(`${spec.name}: the seat ${seat.x0},${seat.z0} .. ${seat.x1},${seat.z1} leaves the world`);
  if (seat.x0 <= EMERALD_CORE.x1 && seat.z0 <= EMERALD_CORE.z1) throw new Error(`${spec.name}: the seat reaches into Emerald Hollow's core (x <= ${EMERALD_CORE.x1}, z <= ${EMERALD_CORE.z1})`);

  // The plot's floor layer is the ground the gate opens onto.
  const originY = groundTop(world, gate.x, gate.z);
  const peak = originY + c.height - 1;
  if (peak > world.sizeY - 4 - ROOF_MARGIN) throw new Error(`${spec.name}: a roof peak at ${peak} is within ${ROOF_MARGIN} of the build ceiling (${world.sizeY - 4})`);

  const work = { cut: 0, filled: 0, rubble: 0 };
  for (let z = rect.z0; z <= rect.z1; z++)
    for (let x = rect.x0; x <= rect.x1; x++) {
      // Stone under the plot where the ground falls away.
      for (let y = groundTop(world, x, z) + 1; y < originY; y++) {
        world.setBlock(x, y, z, B.Stone);
        work.filled++;
      }
      // Nothing of the hill may hang over the plot.
      for (let y = world.sizeY - 1; y > peak; y--) {
        const id = world.getBlock(x, y, z);
        if (id === B.Air) continue;
        if (SOLID[id] === 1) work.cut++;
        world.setBlock(x, y, z, B.Air);
      }
    }
  const stood = c.build(world, prefabs, originY, work);
  gradeCollar(world, c, stood, work);

  // ---- the trail: from the gate down to the road, bend by bend
  const footprint = new Set<number>();
  const mark = (x: number, z: number): void => {
    if (x >= 0 && z >= 0 && x < sx && z < world.sizeZ) footprint.add(x + z * sx);
  };
  for (let z = seat.z0; z <= seat.z1; z++) for (let x = seat.x0; x <= seat.x1; x++) mark(x, z);
  // The gate's forecourt: the wood stops short of it.
  for (let k = 1; k <= COLLAR + 4; k++) for (let t = -COLLAR; t <= COLLAR; t++) mark(gate.x + gate.out.x * k + gate.out.z * t, gate.z + gate.out.z * k + gate.out.x * t);

  let roadS = 0, near = Infinity;
  for (let i = 4; i < road.centre.length - 4; i++) {
    const d = Math.hypot(road.centre[i].x - spec.trail.head.x, road.centre[i].z - spec.trail.head.z);
    if (d < near) {
      near = d;
      roadS = i;
    }
  }
  const approach = road.centre[roadS];
  const taken = (x: number, z: number): boolean => road.footprint.has(x + z * sx);
  const cells: Vec3i[] = [];
  let from = { x: gate.x + gate.out.x, z: gate.z + gate.out.z }, padY = originY;
  for (const next of [...spec.trail.bends].reverse().concat([approach])) {
    const to: Vec3i = next === approach ? approach : { x: next.x, y: groundTop(world, next.x, next.z) + 1, z: next.z };
    const leg = cutTrail(world, prefabs, from, padY, to, taken, mark);
    cells.push(...(cells.length > 0 ? leg.slice(1) : leg));
    from = to;
    padY = to.y - 1;
  }
  const trail = cells.reverse();
  let tx0 = Infinity, tz0 = Infinity, tx1 = -Infinity, tz1 = -Infinity;
  for (const t of trail) {
    tx0 = Math.min(tx0, t.x);
    tz0 = Math.min(tz0, t.z);
    tx1 = Math.max(tx1, t.x);
    tz1 = Math.max(tz1, t.z);
  }

  return {
    name: spec.name,
    fromPack: c.fromPack,
    landmark: { origin: { x: rect.x0, y: originY, z: rect.z0 }, rotation: c.fromPack ? spec.rotation : 0, anchors: stood.anchors, ring: stood.ring, trail },
    rect,
    seat,
    prefab: stood.prefab,
    prefabs: stood.prefabs,
    doors: stood.doors,
    props: stood.props,
    approach,
    roadS,
    footprint,
    avoid: trail.length > 0 ? [seat, { x0: tx0, z0: tz0, x1: tx1, z1: tz1 }] : [seat],
    earthwork: work,
  };
}
