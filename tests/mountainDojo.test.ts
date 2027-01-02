/**
 * The Cloud-Crane Mountain Dojo in the realm (`src/voxel/MountainDojo.ts`): its seat graded into
 * the ridge east of Emerald Hollow, the compound stamped through the school-dojo seam, the trail
 * from the Trade Road and Crane-Pine Wood around it.
 *
 * Three realms are generated here: the realm as shipped, the same realm without the dojo (the
 * sixth argument of `generateWorld`), and the realm with the seam stubbed to null (the catalog
 * fallback). Everything the dojo changed is the difference between the first two.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findPath, isStandable } from '../src/npc/Pathfinder';
import { schoolDojoPack, stubSchoolDojoPack } from '../src/packs/schoolDojoPack';
import { placeAt } from '../src/npc/dojo/roster';
import { EMERALD_DOJO_GROUNDS } from '../src/sim/layouts/emeraldHollow';
import { TRADE_ROAD_BORDER, TRADE_ROAD_WAYPOINTS, createWorldSim, defaultWorldSpec, jurisdictionAt } from '../src/sim/world';
import type { FacedCell, MountainDojoLandmark, Vec3i } from '../src/types';
import { BlockId as B } from '../src/voxel/blocks';
import { DOOR_PROP, frameAt } from '../src/voxel/doors/doorways';
import { DoorField } from '../src/voxel/doors/field';
import { BUILTIN_DOORS, DOOR_DIMS } from '../src/voxel/doors/model';
import { APRON, COLLAR, EMERALD_CORE, MOUNTAIN_DOJO, ROOF_MARGIN, type MountainDojoSpec } from '../src/voxel/MountainDojo';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { riverX } from '../src/voxel/RealmTerrain';
import { groundTop } from '../src/voxel/SiteTools';
import { fingerprintMismatch, worldFingerprint, type VoxelParts } from '../src/voxel/VoxelSave';
import { VoxelWorld } from '../src/voxel/VoxelWorld';
import { CRANE_PINE_WOOD } from '../src/voxel/Wilds';
import { generateWorld, type WorldManifest } from '../src/voxel/WorldGenerator';
import { glowVoxels } from './helpers/realmWorld';
import { hashBox, hashWorld } from './helpers/worldHash';

const T = 20_000;
const NAME = 'Cloud-Crane Mountain Dojo';

interface Built {
  world: VoxelWorld;
  prefabs: PrefabRegistry;
  m: WorldManifest;
}

function realm(dojo: MountainDojoSpec | null): Built {
  const spec = defaultWorldSpec();
  const world = new VoxelWorld(spec.size.x, spec.size.y, spec.size.z);
  const prefabs = new PrefabRegistry(world);
  return { world, prefabs, m: generateWorld(world, prefabs, spec, undefined, undefined, dojo) };
}

let WITH: Built, BARE: Built;
beforeAll(() => {
  WITH = realm(MOUNTAIN_DOJO);
  BARE = realm(null);
}, T);
afterAll(() => stubSchoolDojoPack(undefined));

const dojoOf = (r: Built): NonNullable<WorldManifest['mountainDojo']> => r.m.mountainDojo!;
const clear = (w: VoxelWorld, x: number, y: number, z: number): boolean => {
  const id = w.getBlock(x, y, z);
  return id === B.Air || id === B.Barrier;
};
const inRect = (r: { x0: number; z0: number; x1: number; z1: number }, x: number, z: number, pad = 0): boolean => x >= r.x0 - pad && x <= r.x1 + pad && z >= r.z0 - pad && z <= r.z1 + pad;
const inCore = (x: number, z: number): boolean => x <= EMERALD_CORE.x1 && z <= EMERALD_CORE.z1;

/** Every column where two realms differ. */
function changedColumns(a: VoxelWorld, b: VoxelWorld): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  for (let z = 0; z < a.sizeZ; z++)
    for (let x = 0; x < a.sizeX; x++)
      for (let y = 0; y < a.sizeY; y++)
        if (a.getBlock(x, y, z) !== b.getBlock(x, y, z)) {
          out.push({ x, z });
          break;
        }
  return out;
}

/** The anchors in the order somebody shown round the school walks them. */
function tour(l: MountainDojoLandmark): [string, FacedCell][] {
  const a = l.anchors;
  return [
    ['gateEntry', a.gateEntry],
    ['sparringCenter', a.sparringCenter],
    ...a.dummySpots.map((c, i): [string, FacedCell] => [`dummySpots[${i}]`, c]),
    ['workbenchSpot', a.workbenchSpot],
    ['masterSpot', a.masterSpot],
    ...a.discipleSpots.map((c, i): [string, FacedCell] => [`discipleSpots[${i}]`, c]),
    ['steleSpot', a.steleSpot],
    ['meditationSpot', a.meditationSpot],
  ];
}

/** Walk `stops` in order; every leg must arrive on the very cell asked for. */
function walk(world: VoxelWorld, stops: [string, Vec3i][]): void {
  for (let i = 0; i < stops.length; i++) {
    const [name, at] = stops[i];
    expect(isStandable(world, at.x, at.y, at.z), `${name} is a free feet cell`).toBe(true);
    if (i === 0) continue;
    const from = stops[i - 1], path = findPath(world, from[1], at, { maxExpansions: 60_000, goalSnap: 0 });
    expect(path.reachable, `${from[0]} -> ${name}`).toBe(true);
    const end = path.cells[path.cells.length - 1];
    expect([end.x, end.y, end.z], `${from[0]} -> ${name} ends on it`).toEqual([at.x, at.y, at.z]);
  }
}

/** The shape of a value: keys and leaf types, one element standing for a whole array. */
function shape(v: unknown): unknown {
  if (Array.isArray(v)) return v.length > 0 ? [shape(v[0]), v.every((e) => JSON.stringify(shape(e)) === JSON.stringify(shape(v[0])))] : [];
  if (v !== null && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, shape((v as Record<string, unknown>)[k])]));
  return typeof v;
}

describe('Mountain Dojo: where it sits', () => {
  it('is one registered, whole prefab, published as a landmark of the home town', () => {
    const { prefabs, m } = WITH, d = dojoOf(WITH);
    expect(prefabs.prefabs.filter((p) => p.name === NAME)).toHaveLength(1);
    expect(d.name).toBe(NAME);
    expect(d.fromPack).toBe(true);
    expect(d.prefabs).toEqual([NAME]);
    expect(d.prefab).toBe(prefabs.findByName(NAME));
    expect(d.prefab.kind).toBe('structure');
    expect(d.prefab.missingVoxels).toBe(0);
    expect(m.home.landmarks.mountainDojo).toBe(d.landmark);
    expect(d.landmark.origin).toMatchObject(MOUNTAIN_DOJO.origin);
    expect(d.landmark.rotation).toBe(MOUNTAIN_DOJO.rotation);
    expect(BARE.m.mountainDojo).toBeNull();
    expect(BARE.m.home.landmarks.mountainDojo).toBeUndefined();
    expect(BARE.prefabs.findByName(NAME)).toBeNull();
  }, T);

  it('reads its height from the ground under the gate, and keeps its roof well under the ceiling', () => {
    const { world } = WITH, d = dojoOf(WITH), bp = schoolDojoPack()!.blueprint();
    const socket = bp.sockets[0];
    expect(socket.side).toBe('S');
    // The gate socket's column, in the realm as it stood before the dojo.
    const gx = d.rect.x0 + socket.offset, gz = d.rect.z1;
    expect(d.landmark.origin.y).toBe(groundTop(BARE.world, gx, gz));
    expect(d.landmark.anchors.gateEntry).toMatchObject({ x: gx, y: d.landmark.origin.y + 1, z: gz - 1 });
    const peak = d.landmark.origin.y + bp.dims.y - 1;
    expect(d.prefab.max.y).toBeLessThanOrEqual(peak);
    expect(peak).toBeLessThanOrEqual(world.sizeY - 4 - ROOF_MARGIN);
    expect(d.prefab.min).toMatchObject({ x: d.rect.x0, z: d.rect.z0 });
    expect(d.prefab.max).toMatchObject({ x: d.rect.x1, z: d.rect.z1 });
  }, T);

  it('moves with its origin: the height follows the terrain, never a typed number', () => {
    const moved = realm({ ...MOUNTAIN_DOJO, origin: { x: MOUNTAIN_DOJO.origin.x + 6, z: MOUNTAIN_DOJO.origin.z - 3 } });
    const d = dojoOf(moved), socket = schoolDojoPack()!.blueprint().sockets[0];
    expect(d.landmark.origin.y).toBe(groundTop(BARE.world, d.rect.x0 + socket.offset, d.rect.z1));
    expect(d.rect.x0).toBe(MOUNTAIN_DOJO.origin.x + 6);
    walk(moved.world, [['trail head', d.landmark.trail[0]], ...tour(d.landmark)]);
  }, T);

  it('changes not one voxel of Emerald Hollow`s core, and nothing outside its seat, its trail and its wood', () => {
    const d = dojoOf(WITH), cols = changedColumns(WITH.world, BARE.world);
    expect(cols.length).toBeGreaterThan(2000);
    expect(cols.filter((c) => inCore(c.x, c.z))).toEqual([]);
    const { world } = WITH, sy = world.sizeY - 1;
    expect(hashBox(world, 0, 0, 0, EMERALD_CORE.x1, sy, EMERALD_CORE.z1)).toBe(hashBox(BARE.world, 0, 0, 0, EMERALD_CORE.x1, sy, EMERALD_CORE.z1));
    const trail = d.landmark.trail, wood = d.wood;
    const stray = cols.filter(
      (c) =>
        !inRect(d.seat, c.x, c.z, 8) && // the seat, and the trees that stood within a crown of it
        !inRect(d.avoid[1], c.x, c.z, 8) &&
        Math.hypot(c.x - wood.x, c.z - wood.z) > wood.radius + 6 &&
        !trail.some((t) => Math.abs(t.x - c.x) <= 3 && Math.abs(t.z - c.z) <= 3),
    );
    expect(stray).toEqual([]);
    // The collar is never west of x 240.
    expect(d.seat.x0).toBeGreaterThanOrEqual(240);
    expect(Math.min(...cols.map((c) => c.x))).toBeGreaterThanOrEqual(240);
  }, T);

  it('leaves the wilderness sites, the road and the towns exactly as they were', () => {
    const pick = (r: Built): unknown => r.m.wilds.map((w) => ({ name: w.name, approach: w.approach, roadS: w.roadS, trail: w.trail, stash: w.stash, stand: w.stand, prefabs: w.prefabs }));
    expect(pick(WITH)).toEqual(pick(BARE));
    expect(WITH.m.road.centre).toEqual(BARE.m.road.centre);
    expect(WITH.m.settlements.map((s) => s.id)).toEqual(BARE.m.settlements.map((s) => s.id));
    // Nobody's furniture moved or changed its id: the dojo's props come after everybody else's.
    // (The doors' own props are added after the world is sealed, so only those come later than before.)
    const furniture = BARE.m.props.props.filter((p) => p.tag !== 'door'), after = WITH.m.props.props;
    expect(after.slice(0, furniture.length).map((p) => [p.id, p.propId, p.x, p.y, p.z, p.tag])).toEqual(furniture.map((p) => [p.id, p.propId, p.x, p.y, p.z, p.tag]));
    expect(WITH.m.doors.slice(0, BARE.m.doors.length).map(({ prop: _p, ...seed }) => seed)).toEqual(BARE.m.doors.map(({ prop: _p, ...seed }) => seed));
  }, T);

  it('keeps clear of the road, the river, the shrine, the den and Redstone', () => {
    const { world, m } = WITH, d = dojoOf(WITH), sx = world.sizeX;
    const spec = defaultWorldSpec(), redstone = spec.settlements.find((s) => s.id !== m.home.id)!.layout.bounds;
    // The seat: off the road, far from the river, out of the core, out of Redstone.
    for (let z = d.seat.z0; z <= d.seat.z1; z++)
      for (let x = d.seat.x0; x <= d.seat.x1; x++) {
        expect(m.road.footprint.has(x + z * sx)).toBe(false);
        expect(inCore(x, z)).toBe(false);
      }
    for (let z = d.seat.z0; z <= CRANE_PINE_WOOD.z + CRANE_PINE_WOOD.radius; z++) expect(riverX(z) - Math.max(d.seat.x1, CRANE_PINE_WOOD.x + CRANE_PINE_WOOD.radius)).toBeGreaterThan(20);
    expect(d.seat.x1).toBeLessThan(redstone.x0);
    expect(CRANE_PINE_WOOD.x + CRANE_PINE_WOOD.radius).toBeLessThan(redstone.x0);
    // The shrine and the den: neither the seat, the wood nor the trail comes within 20 of their ground.
    for (const site of m.wilds.filter((w) => w.name === 'Hollow Moon Shrine' || w.name === 'Wolf Den')) {
      const c = site.center, gap = 20 + site.radius;
      const dx = Math.max(d.seat.x0 - c.x, 0, c.x - d.seat.x1), dz = Math.max(d.seat.z0 - c.z, 0, c.z - d.seat.z1);
      expect(Math.hypot(dx, dz), site.name).toBeGreaterThan(gap);
      expect(Math.hypot(c.x - CRANE_PINE_WOOD.x, c.z - CRANE_PINE_WOOD.z), site.name).toBeGreaterThan(CRANE_PINE_WOOD.radius + gap);
      for (const t of d.landmark.trail) expect(Math.hypot(c.x - t.x, c.z - t.z)).toBeGreaterThan(gap);
    }
    // The wild sites were told about it: no site trail crosses the seat or the dojo's trail.
    for (const site of m.wilds) for (const t of site.trail) expect(d.avoid.some((r) => inRect(r, t.x, t.z)), site.name).toBe(false);
  }, T);
});

describe('Mountain Dojo: the seat', () => {
  it('has nothing over the plot that is not the compound, and nothing hanging above it', () => {
    const { world, prefabs } = WITH, d = dojoOf(WITH), id = d.prefab.id;
    const top = d.landmark.origin.y + schoolDojoPack()!.blueprint().dims.y - 1;
    let foreign = 0, above = 0;
    for (let z = d.rect.z0; z <= d.rect.z1; z++)
      for (let x = d.rect.x0; x <= d.rect.x1; x++) {
        for (let y = d.landmark.origin.y + 1; y <= top; y++) if (!clear(world, x, y, z) && prefabs.prefabAt(x, y, z)?.id !== id) foreign++;
        for (let y = top + 1; y < world.sizeY; y++) if (world.getBlock(x, y, z) !== B.Air) above++;
      }
    expect(foreign).toBe(0);
    expect(above).toBe(0);
  }, T);

  it('stands on solid ground: no gap under the plot, none under the collar', () => {
    const { world } = WITH, d = dojoOf(WITH);
    let gaps = 0;
    for (let z = d.seat.z0; z <= d.seat.z1; z++)
      for (let x = d.seat.x0; x <= d.seat.x1; x++) {
        const inPlot = inRect(d.rect, x, z);
        // Under the plot: everything below the floor layer. In the collar: everything below the column's top.
        const from = inPlot ? d.landmark.origin.y : groundTop(world, x, z);
        for (let y = from; y >= 1; y--) if (!world.isSolid(x, y, z)) gaps++;
        // Nothing floats above a collar column's ground either.
        if (!inPlot) for (let y = from + 1; y < world.sizeY; y++) if (world.getBlock(x, y, z) !== B.Air) gaps++;
      }
    expect(gaps).toBe(0);
  }, T);

  it('cuts the hill to a stepped batter, two up per one out, and banks rubble on the downhill faces', () => {
    const { world } = WITH, d = dojoOf(WITH), r = d.rect;
    const top = (x: number, z: number): number => groundTop(world, x, z);
    let cut = 0, banked = 0;
    for (let z = d.seat.z0; z <= d.seat.z1; z++)
      for (let x = d.seat.x0; x <= d.seat.x1; x++) {
        if (inRect(r, x, z)) continue;
        const ex = Math.min(Math.max(x, r.x0), r.x1), ez = Math.min(Math.max(z, r.z0), r.z1);
        const dist = Math.max(Math.abs(x - ex), Math.abs(z - ez));
        expect(dist).toBeLessThanOrEqual(COLLAR);
        const was = groundTop(BARE.world, x, z), now = top(x, z);
        if (now < was) {
          cut++;
          // One step out from a cut column the hill is at most two higher... (two steps out of the plot: the first leans on a wall.)
          if (dist >= 2) expect(now - top(x - Math.sign(x - ex), z - Math.sign(z - ez)), `batter at ${x},${z}`).toBeLessThanOrEqual(2);
        } else if (now > was) {
          banked++;
          expect(dist, `rubble at ${x},${z}`).toBeLessThanOrEqual(APRON);
          expect(now - was).toBeLessThanOrEqual(APRON);
          expect([B.Cobble, B.CobbleMossy, B.Stone]).toContain(world.getBlock(x, now, z));
        }
      }
    expect(cut).toBeGreaterThan(300);
    expect(banked).toBeGreaterThan(100);
    // The uphill side is the west, the downhill side the east.
    expect(top(r.x0 - 1, (r.z0 + r.z1) >> 1)).toBeLessThan(groundTop(BARE.world, r.x0 - 1, (r.z0 + r.z1) >> 1));
    expect(top(r.x1 + 1, (r.z0 + r.z1) >> 1)).toBeGreaterThan(groundTop(BARE.world, r.x1 + 1, (r.z0 + r.z1) >> 1));
    expect(d.earthwork.cut).toBeGreaterThan(1000);
    expect(d.earthwork.rubble).toBeGreaterThan(100);
  }, T);

  it('glows within the pack`s budget, all of it inside the compound', () => {
    const { world, prefabs } = WITH, d = dojoOf(WITH);
    const glow = glowVoxels(world).filter((g) => inRect(d.seat, g.x, g.z));
    expect(glow.length).toBeGreaterThan(0);
    expect(glow.length).toBeLessThanOrEqual(48);
    expect(glow.length).toBeLessThanOrEqual(schoolDojoPack()!.glowBudget);
    for (const g of glow) expect(prefabs.prefabAt(g.x, g.y, g.z)?.name).toBe(NAME);
    // The trail and the wood are dark.
    const lit = (r: Built): number => glowVoxels(r.world).length;
    expect(lit(WITH) - lit(BARE)).toBe(glow.length);
  }, T);
});

describe('Mountain Dojo: the compound as it stands in the world', () => {
  it('has its four doorways, measured in the world: 3 x 4 and 4 x 5', () => {
    const { world, m } = WITH, d = dojoOf(WITH);
    const doors = m.doors.filter((s) => s.owner === NAME);
    expect(doors.map((s) => s.size).sort()).toEqual(['3x4', '3x4', '4x5', '4x5']);
    expect(doors).toHaveLength(d.doors.length);
    const INTO: readonly (readonly [number, number])[] = [[0, -1], [1, 0], [0, 1], [-1, 0]];
    for (const s of doors) {
      const [dx, dz] = INTO[s.at.rot];
      const frame = frameAt(world, s.at.x, s.at.y, s.at.z, dx, dz);
      expect(frame, `door at ${s.at.x},${s.at.y},${s.at.z}`).not.toBeNull();
      expect(frame).toMatchObject({ x: s.at.x, y: s.at.y, z: s.at.z, rot: s.at.rot, width: DOOR_DIMS[s.size].width, height: DOOR_DIMS[s.size].height });
      expect(`${frame!.width}x${frame!.height}`).toBe(s.size);
    }
  }, T);

  it('has a nave at least nine clear voxels high, and a ring open to the sky', () => {
    const { world } = WITH, d = dojoOf(WITH), o = d.landmark.origin;
    const nave = schoolDojoPack()!.blueprint().areas.find((a) => a.id === 'hall')!;
    for (let z = nave.min.z; z <= nave.max.z; z++)
      for (let x = nave.min.x; x <= nave.max.x; x++) {
        let h = 0;
        while (clear(world, o.x + x, o.y + nave.min.y + h, o.z + z)) h++;
        expect(h, `nave column ${x},${z}`).toBeGreaterThanOrEqual(9);
        expect(world.isSolid(o.x + x, o.y + nave.min.y - 1, o.z + z)).toBe(true);
      }
    const ring = d.landmark.ring, c = d.landmark.anchors.sparringCenter;
    expect(c.y).toBe(ring.min.y);
    expect(inRect({ x0: ring.min.x, z0: ring.min.z, x1: ring.max.x, z1: ring.max.z }, c.x, c.z)).toBe(true);
    for (let z = ring.min.z; z <= ring.max.z; z++)
      for (let x = ring.min.x; x <= ring.max.x; x++) {
        expect(world.isSolid(x, ring.min.y - 1, z)).toBe(true);
        for (let y = ring.min.y; y < world.sizeY; y++) expect(world.getBlock(x, y, z), `ring ${x},${y},${z}`).toBe(B.Air);
      }
  }, T);

  it('hands its doors to the DoorField and its tagged furniture to the PropField', () => {
    const { m } = WITH, d = dojoOf(WITH);
    const field = new DoorField(BUILTIN_DOORS, m.doors);
    const mine = m.doors.filter((s) => s.owner === NAME);
    expect(mine).toHaveLength(4);
    for (const s of mine) {
      expect(s.prefabId).toBe(d.prefab.id);
      expect(s.settlement).toBe(m.home.id);
      expect(s.place).toBeNull();
      const state = field.byProp(s.prop)!;
      expect(state.seed.at).toEqual(s.at);
      const prop = m.props.props[s.prop];
      expect([prop.propId, prop.tag, prop.prefabId]).toEqual([DOOR_PROP[s.size], 'door', d.prefab.id]);
      expect([prop.x, prop.y, prop.z, prop.rot]).toEqual([s.at.x, s.at.y, s.at.z, s.at.rot]);
    }
    const one = (tag: string) => {
      const found = m.props.byTag(tag);
      expect(found, tag).toHaveLength(1);
      expect(found[0].prefabId, tag).toBe(d.prefab.id);
      return found[0];
    };
    expect(one('technique_workbench').propId).toBe('technique_workbench');
    expect(one('technique_stele').propId).toBe('technique_stele');
    const a = d.landmark.anchors;
    for (let i = 0; i < 3; i++) {
      const dummy = one(`dojo_dummy_${i}`), spot = a.dummySpots[i];
      expect(dummy.propId).toBe('training_dummy');
      // Each dummy stands right in front of its own spot.
      expect(Math.abs(dummy.x + 1 - (spot.x + 0.5))).toBeLessThanOrEqual(1);
      expect(spot.z - dummy.z).toBeGreaterThan(0);
      expect(spot.z - dummy.z).toBeLessThanOrEqual(4);
    }
    // Every prop the pack lists went in, tag and all.
    expect(d.props.length).toBe(schoolDojoPack()!.place(d.landmark.origin, 0).props.length);
    for (const p of d.props) expect(m.props.byTag(p.tag).some((f) => f.propId === p.propId && f.x === p.x && f.y === p.y && f.z === p.z), p.tag).toBe(true);
    expect(m.props.props.length - BARE.m.props.props.length).toBe(d.props.length + mine.length);
  }, T);

  it('can be walked end to end: trail head, gate, yard, every dummy, hall, every mat, terrace, stele', () => {
    const { world, m } = WITH, d = dojoOf(WITH), l = d.landmark, a = l.anchors;
    const door = (size: string, rot: number, label: string): [string, Vec3i] => {
      const found = m.doors.filter((s) => s.owner === NAME && s.size === size && s.at.rot === rot);
      expect(found, label).toHaveLength(1);
      const { at } = found[0], mid = Math.floor(DOOR_DIMS[found[0].size].width / 2);
      return [label, at.rot % 2 === 1 ? { x: at.x, y: at.y, z: at.z + mid } : { x: at.x + mid, y: at.y, z: at.z }];
    };
    const stops: [string, Vec3i][] = [
      ['trail head', l.trail[0]],
      ['gate plaza', l.trail[l.trail.length - 1]],
      ['gateEntry', a.gateEntry],
      ['sparringCenter', a.sparringCenter],
      ...a.dummySpots.map((c, i): [string, Vec3i] => [`dummySpots[${i}]`, c]),
      door('3x4', 3, 'hall centre door'),
      ['workbenchSpot', a.workbenchSpot],
      ['masterSpot', a.masterSpot],
      ...a.discipleSpots.map((c, i): [string, Vec3i] => [`discipleSpots[${i}]`, c]),
      door('3x4', 0, 'hall terrace door'),
      ['steleSpot', a.steleSpot],
      ['meditationSpot', a.meditationSpot],
    ];
    expect(stops).toHaveLength(17);
    walk(world, stops);
    // And all the way back down to the road.
    expect(findPath(world, a.meditationSpot, l.trail[0], { maxExpansions: 60_000, goalSnap: 0 }).reachable).toBe(true);
    // The steps climb: gate, yard and hall are three levels.
    expect(a.sparringCenter.y).toBeGreaterThan(a.gateEntry.y);
    expect(a.workbenchSpot.y).toBeGreaterThan(a.sparringCenter.y);
  }, T);
});

describe('Mountain Dojo: the trail and Crane-Pine Wood', () => {
  it('runs from the Trade Road to the cell outside the gate, one step at a time', () => {
    const { world, m } = WITH, d = dojoOf(WITH), trail = d.landmark.trail, sx = world.sizeX;
    expect(trail[0]).toEqual(d.approach);
    expect(m.road.centre[d.roadS]).toEqual(d.approach);
    expect(Math.hypot(trail[0].x - MOUNTAIN_DOJO.trail.head.x, trail[0].z - MOUNTAIN_DOJO.trail.head.z)).toBeLessThan(3);
    const end = trail[trail.length - 1], gate = d.landmark.anchors.gateEntry;
    // Straight out of the gate: the socket cell lies between the last trail cell and `gateEntry`.
    expect([end.x, end.y, end.z]).toEqual([gate.x, gate.y, gate.z + 2]);
    expect(inRect(d.rect, end.x, end.z)).toBe(false);
    for (let i = 0; i < trail.length; i++) {
      const t = trail[i];
      expect(isStandable(world, t.x, t.y, t.z), `trail[${i}]`).toBe(true);
      if (i === 0) continue;
      const p = trail[i - 1];
      expect(Math.max(Math.abs(t.x - p.x), Math.abs(t.z - p.z)), `trail[${i}] step`).toBe(1);
      expect(Math.abs(t.y - p.y), `trail[${i}] rise`).toBeLessThanOrEqual(1);
    }
    // It leaves the road at once and never comes back to it.
    const onRoad = trail.map((t) => m.road.footprint.has(t.x + t.z * sx));
    expect(onRoad[0]).toBe(true);
    expect(onRoad.lastIndexOf(true)).toBeLessThan(8);
    // The last bend is 20 short of the gate plaza, and every bend is on the trail.
    const bends = MOUNTAIN_DOJO.trail.bends, last = bends[bends.length - 1];
    for (const b of bends) expect(trail.some((t) => t.x === b.x && t.z === b.z)).toBe(true);
    expect(Math.hypot(last.x - end.x, last.z - end.z)).toBe(20);
    expect(trail.length).toBeGreaterThan(60);
  }, T);

  it('plants Crane-Pine Wood around the trail, short of the gate and off the trail itself', () => {
    const { world, m } = WITH, d = dojoOf(WITH), wood = d.wood, sx = world.sizeX;
    expect(wood).toEqual(CRANE_PINE_WOOD);
    expect(wood).toMatchObject({ name: 'Crane-Pine Wood', x: 274, z: 222, radius: 40 });
    const trunks = (r: Built, x: number, z: number): boolean => {
      for (let y = 1; y < r.world.sizeY; y++) if (r.world.getBlock(x, y, z) === B.PineTrunk) return true;
      return false;
    };
    let pines = 0, before = 0;
    for (let z = wood.z - wood.radius; z <= wood.z + wood.radius; z++)
      for (let x = wood.x - wood.radius; x <= wood.x + wood.radius; x++) {
        if (Math.hypot(x - wood.x, z - wood.z) > wood.radius) continue;
        if (trunks(BARE, x, z) && !inRect(d.rect, x, z)) before++;
        // (The compound's own posts are pine too: the plot is not the wood's.)
        if (!trunks(WITH, x, z) || inRect(d.rect, x, z)) continue;
        pines++;
        expect(inCore(x, z)).toBe(false);
        expect(m.road.footprint.has(x + z * sx)).toBe(false);
        expect(inRect(d.seat, x, z), `pine in the seat at ${x},${z}`).toBe(false);
        expect(d.landmark.trail.some((t) => Math.abs(t.x - x) <= 2 && Math.abs(t.z - z) <= 2), `pine on the trail at ${x},${z}`).toBe(false);
      }
    // One tree to a five-voxel cell at most, three in four of them pines: a stand, not a hedge.
    expect(pines).toBeGreaterThanOrEqual(40);
    expect(pines).toBeGreaterThan(before + 12);
    // The trail runs through it: most of its cells are inside the wood.
    const inside = d.landmark.trail.filter((t) => Math.hypot(t.x - wood.x, t.z - wood.z) <= wood.radius).length;
    expect(inside).toBeGreaterThan(d.landmark.trail.length * 0.8);
    // It stops short of the gate: the forecourt in front of the gate is open ground.
    const gate = d.landmark.anchors.gateEntry;
    for (let z = gate.z + 2; z <= gate.z + 8; z++) for (let x = gate.x - 5; x <= gate.x + 5; x++) expect(trunks(WITH, x, z), `forecourt ${x},${z}`).toBe(false);
  }, T);
});

describe('Mountain Dojo: generation', () => {
  it('is deterministic', () => {
    const again = realm(MOUNTAIN_DOJO);
    expect(hashWorld(again.world)).toBe(hashWorld(WITH.world));
    expect(again.m.mountainDojo!.landmark).toEqual(dojoOf(WITH).landmark);
    expect(again.m.mountainDojo!.earthwork).toEqual(dojoOf(WITH).earthwork);
    expect(again.prefabs.prefabs.map((p) => p.name)).toEqual(WITH.prefabs.prefabs.map((p) => p.name));
    expect(hashWorld(WITH.world)).not.toBe(hashWorld(BARE.world));
  }, T);

  it('a save from before the dojo stood is refused: the world it was saved in is not this one', () => {
    const print = (r: Built) => {
      r.prefabs.mark();
      return worldFingerprint({ world: r.world, prefabs: r.prefabs, props: r.m.props, doors: new DoorField(BUILTIN_DOORS, r.m.doors) } as unknown as VoxelParts);
    };
    const now = print(WITH), before = print(BARE);
    expect(fingerprintMismatch(now, now)).toBeNull();
    expect(before.pristine).not.toBe(now.pristine);
    expect(before.prefabs).toBe(now.prefabs - 1);
    expect(before.doors).toBe(now.doors - 4);
    expect(fingerprintMismatch(before, now)).toMatch(/differently generated world/);
  });

  it('falls back to catalog buildings on the same seat, with the same landmark shape, when the seam answers null', () => {
    stubSchoolDojoPack(null);
    let fallback: Built;
    try {
      fallback = realm(MOUNTAIN_DOJO);
    } finally {
      stubSchoolDojoPack(undefined);
    }
    const f = dojoOf(fallback), d = dojoOf(WITH);
    expect(f.fromPack).toBe(false);
    expect(f.name).toBe(NAME);
    expect(fallback.prefabs.prefabs.filter((p) => p.name === NAME)).toHaveLength(1);
    expect(f.prefabs).toEqual([NAME, `${NAME} Arena`, `${NAME} Gate`]);
    for (const n of f.prefabs) expect(fallback.prefabs.findByName(n)!.missingVoxels).toBe(0);
    // The same seat: same corner, same height read from the same ground.
    expect(f.landmark.origin).toEqual(d.landmark.origin);
    expect(fallback.m.home.landmarks.mountainDojo).toBe(f.landmark);
    // The same shape, key for key.
    expect(shape(f.landmark)).toEqual(shape(d.landmark));
    expect(f.landmark.anchors.discipleSpots).toHaveLength(4);
    expect(f.landmark.anchors.dummySpots).toHaveLength(3);
    // Every anchor is a free cell and the whole tour can be walked from the road.
    walk(fallback.world, [['trail head', f.landmark.trail[0]], ...tour(f.landmark)]);
    for (const tag of ['technique_workbench', 'technique_stele', 'dojo_dummy_0', 'dojo_dummy_1', 'dojo_dummy_2']) expect(fallback.m.props.byTag(tag), tag).toHaveLength(1);
    expect(fallback.m.props.byTag('technique_workbench')[0].propId).toBe('technique_workbench');
    expect(fallback.m.props.byTag('dojo_dummy_1')[0].propId).toBe('training_dummy');
    // The ring is level and open.
    const ring = f.landmark.ring;
    for (let z = ring.min.z; z <= ring.max.z; z++) for (let x = ring.min.x; x <= ring.max.x; x++) expect(isStandable(fallback.world, x, ring.min.y, z)).toBe(true);
    // The core is as untouched as ever.
    expect(changedColumns(fallback.world, BARE.world).filter((c) => inCore(c.x, c.z))).toEqual([]);
    expect(glowVoxels(fallback.world).filter((g) => inRect(f.seat, g.x, g.z)).length).toBeLessThanOrEqual(48);
    // And the real pack is back.
    expect(schoolDojoPack()).not.toBeNull();
  }, T);
});

describe('Mountain Dojo: whose law, and what the HUD calls it', () => {
  // The compound stands east of Emerald Hollow's town bounds (x <= 255) and west of the Border
  // Stone (x = 300). Without the town's `grounds` the nearest stretch of road decided, and from
  // the court that is the stretch past the stone: the HUD read REDSTONE GORGE.
  const sim = createWorldSim();
  const layouts = sim.settlements.map((s) => s.sim.layout);
  const EMERALD = 0, REDSTONE = 1;
  const law = (x: number, z: number, current: number): number => jurisdictionAt(layouts, sim.state.roads, x, z, current);

  it('every cell of the ring, the compound and the seat is Emerald Hollow`s, whichever town the player came from', () => {
    const d = dojoOf(WITH), ring = d.landmark.ring;
    expect(sim.settlements[EMERALD].sim.name).toBe('Emerald Hollow');
    expect(sim.settlements[REDSTONE].sim.name).toBe('Redstone Gorge');
    let cells = 0;
    for (const current of [EMERALD, REDSTONE]) {
      for (let x = ring.min.x; x <= ring.max.x; x++) for (let z = ring.min.z; z <= ring.max.z; z++, cells++) expect(law(x + 0.5, z + 0.5, current), `ring ${x},${z}`).toBe(EMERALD);
      for (const r of [d.rect, d.seat]) {
        for (let x = r.x0; x <= r.x1; x++) for (let z = r.z0; z <= r.z1; z++) expect(law(x + 0.5, z + 0.5, current), `seat ${x},${z}`).toBe(EMERALD);
      }
    }
    expect(cells).toBeGreaterThan(300);
    // The spot the bug was seen from, through the realm sim the game asks.
    expect(sim.jurisdictionAt(278, 168)).toBe(EMERALD);
    expect(sim.setPlayerPos(278, 168)).toBe(EMERALD);
  });

  it('the whole Crane-Pine trail is walked under Emerald Hollow`s law', () => {
    for (const t of dojoOf(WITH).landmark.trail) expect(law(t.x + 0.5, t.z + 0.5, EMERALD), `trail ${t.x},${t.z}`).toBe(EMERALD);
  });

  it('the grounds take no stretch of the Trade Road: the Border Stone still divides it', () => {
    const border = TRADE_ROAD_WAYPOINTS[TRADE_ROAD_BORDER];
    for (let i = 1; i < TRADE_ROAD_WAYPOINTS.length; i++) {
      const a = TRADE_ROAD_WAYPOINTS[i - 1], b = TRADE_ROAD_WAYPOINTS[i];
      for (let t = 0; t <= 1; t += 1 / 64) {
        const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
        expect(EMERALD_DOJO_GROUNDS.some((g) => inRect(g, x, z)), `road at ${x.toFixed(0)},${z.toFixed(0)}`).toBe(false);
      }
    }
    expect(law(border.x - 40, border.z + 6, EMERALD)).toBe(EMERALD);
    expect(law(border.x + 40, border.z - 12, REDSTONE)).toBe(REDSTONE);
    expect(law(border.x + 40, border.z - 12, EMERALD)).toBe(REDSTONE);
    // And the grounds hold the compound, its seat and every trail cell off the road's own verge.
    const held = (x: number, z: number): boolean => x <= 255 || EMERALD_DOJO_GROUNDS.some((g) => inRect(g, x, z));
    const d = dojoOf(WITH);
    for (const r of [d.rect, d.seat]) for (const [x, z] of [[r.x0, r.z0], [r.x1, r.z0], [r.x0, r.z1], [r.x1, r.z1]]) expect(held(x, z), `${x},${z}`).toBe(true);
    for (const t of d.landmark.trail) if (t.z <= 240) expect(held(t.x, t.z), `trail ${t.x},${t.z}`).toBe(true);
  });

  it('the town plate reads the dojo`s name inside the compound and the town`s outside it', () => {
    const d = dojoOf(WITH), ring = d.landmark.ring;
    for (let x = ring.min.x; x <= ring.max.x; x++) for (let z = ring.min.z; z <= ring.max.z; z++) expect(placeAt(x + 0.5, z + 0.5, d)).toBe(NAME);
    expect(placeAt(278, 168, d)).toBe(NAME);
    const a = d.landmark.anchors;
    for (const c of [a.masterSpot, a.workbenchSpot, a.steleSpot, a.sparringCenter, ...a.discipleSpots, ...a.dummySpots]) expect(placeAt(c.x + 0.5, c.z + 0.5, d)).toBe(NAME);
    expect(placeAt(d.rect.x0 - 2, d.rect.z0 + 4, d)).toBeNull();
    expect(placeAt(d.landmark.trail[0].x, d.landmark.trail[0].z, d)).toBeNull();
    expect(placeAt(128, 128, d)).toBeNull();
    expect(placeAt(278, 168, null)).toBeNull();
  });
});
