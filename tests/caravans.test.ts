/**
 * Caravans in 3D: the pure half (cargo on the bed, the pose a road position gives, the probe for
 * a broken road, what a sim phase means for a view) and the views themselves run headless over
 * the generated realm: a cart loaded in the yard, followed down the Trade Road, stopped by a
 * crater, through on planks, and gone without a trace when the player walks away.
 */
import { Scene, PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { dayOf, emptyStock } from '../src/sim';
import { TRADE_GOODS, createWorldSim, defaultWorldSpec, endS, makeRoad, type Camp, type Caravan, type CaravanPhase, type NewsItem } from '../src/sim/world';
import {
  AXLE_FRONT, AXLE_REAR, HAIL_BAND, HAIL_REACH, LANE, PACK_SIDE, PROBE_TO, RoadTrack, bedLoad, cargoKinds, cargoText, caravanStance, crewLine, hailDistance,
  inHailReach, phaseFraction, probeTrack, rigFootprint, roadLine, wordLine,
  type CaravanStance, type CartPose, type CrewFacts, type RigFootprint, type RigPose, type RoadProbe,
} from '../src/npc/realm/caravanMath';
import { CARAVAN_DEHYDRATE, CARAVAN_HYDRATE, CaravanViews, MAX_CARTS } from '../src/npc/realm/CaravanViews';
import { Realm } from '../src/npc/realm/Realm';
import type { CombatTarget, GameContext, VillageHudState } from '../src/types';
import type { SocietyHud } from '../src/societyTypes';
import { BlockId } from '../src/voxel/blocks';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { generateWorld } from '../src/voxel/WorldGenerator';
import { ROAD_HALF } from '../src/voxel/TradeRoad';
import { VoxelWorld } from '../src/voxel/VoxelWorld';

const EMERALD = 0, REDSTONE = 1;
const DT = 1 / 30;
const LOT = { grain: 12, bread: 12, wood: 12, ore: 12, iron: 4, tools: 2 };

/** Lots aboard (a part lot is a lot). */
function lotsOf(c: Caravan): number {
  let n = 0;
  for (const good of TRADE_GOODS) n += Math.ceil(c.cargo[good] / LOT[good]);
  return n;
}

function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

// ============================================================================ cargo

describe('cargo on the bed', () => {
  it('shows grain and bread as sacks, ore, iron and tools as crates, wood as barrels: one piece per lot', () => {
    const cargo = { ...emptyStock(), grain: 24, bread: 12, wood: 12, ore: 12, iron: 4, tools: 2 };
    expect(cargoKinds(cargo, LOT)).toEqual(['sack', 'sack', 'sack', 'barrel', 'crate', 'crate', 'crate']);
    expect(cargoKinds({ ...emptyStock(), wood: 36 }, LOT)).toEqual(['barrel', 'barrel', 'barrel']);
    expect(cargoKinds(emptyStock(), LOT)).toEqual([]);
  });

  it('a part lot is still a piece, shards never ride on the bed, and the bed holds eight', () => {
    expect(cargoKinds({ ...emptyStock(), iron: 5, shards: 40 }, LOT)).toEqual(['crate', 'crate']);
    expect(cargoKinds({ ...emptyStock(), grain: 120, wood: 60 }, LOT)).toHaveLength(8);
    // Reuses the array it is given.
    const out: ReturnType<typeof cargoKinds> = ['crate'];
    expect(cargoKinds({ ...emptyStock(), bread: 12 }, LOT, out)).toBe(out);
    expect(out).toEqual(['sack']);
  });

  it('fills while loading, rides full, swaps over at the far yard and empties at home', () => {
    const cargo = cargoKinds({ ...emptyStock(), grain: 36, wood: 24 }, LOT);
    const back = cargoKinds({ ...emptyStock(), ore: 24, iron: 4 }, LOT);
    const count = (phase: CaravanPhase, frac: number, now = cargo, before = cargo): number => bedLoad(phase, frac, now, before).length;
    // Loading: one piece at a time, never fewer than before, all aboard before the off.
    let last = 0;
    for (let f = 0; f <= 1.0001; f += 0.05) {
      const n = count('loading', f);
      expect(n).toBeGreaterThanOrEqual(last);
      expect(n - last).toBeLessThanOrEqual(1);
      last = n;
    }
    expect(count('loading', 0)).toBe(0);
    expect(count('loading', 0.95)).toBe(5);
    expect(count('outbound', 0.3)).toBe(5);
    expect(count('inbound', 0.3, back)).toBe(3);
    // The far yard: what came goes off first, then the load for home comes aboard.
    expect(bedLoad('trading', 0, back, cargo)).toEqual(cargo);
    expect(count('trading', 0.5, back, cargo)).toBe(0);
    expect(bedLoad('trading', 1, back, cargo)).toEqual(back);
    for (let f = 0; f < 0.5; f += 0.05) expect(bedLoad('trading', f, back, cargo).every((k, i) => k === cargo[i])).toBe(true);
    for (let f = 0.5; f <= 1; f += 0.05) expect(bedLoad('trading', f, back, cargo).every((k, i) => k === back[i])).toBe(true);
    // Home: the bed empties.
    expect(count('unloading', 0, back)).toBe(3);
    expect(count('unloading', 1, back)).toBe(0);
    expect(cargoText({ ...emptyStock(), grain: 24, wood: 12, tools: 2 })).toBe('24 grain, 12 wood and 2 tools');
    expect(cargoText(emptyStock())).toBe('');
  });
});

// ============================================================================ a synthetic road

/** A flat slab with a straight road along x at z = 16: ground top at y = 7, feet at 8. */
function slab() {
  const world = new VoxelWorld(96, 32, 32);
  for (let x = 0; x < 96; x++) for (let z = 0; z < 32; z++) for (let y = 0; y < 8; y++) world.setBlock(x, y, z, BlockId.Stone);
  const road = makeRoad(0, { name: 'Test Road', a: 0, b: 1, polyline: [{ x: 8, z: 16 }, { x: 88, z: 16 }] });
  const solid = (x: number, y: number, z: number): boolean => world.isSolid(x, y, z);
  const track = new RoadTrack(road, () => 8, {}, solid);
  return { world, road, track, solid };
}

describe('the road ahead', () => {
  const probe: RoadProbe = { blocked: false, u: 0, gap: false };

  it('a sound road is clear both ways, and a pothole one voxel deep is only a bump', () => {
    const { world, track, solid } = slab();
    for (let u = 0; u <= track.length; u += 0.5) {
      expect(probeTrack(solid, track, u, 1, probe).blocked).toBe(false);
      expect(probeTrack(solid, track, u, -1, probe).blocked).toBe(false);
    }
    for (let z = 14; z <= 18; z++) world.setBlock(48, 7, z, BlockId.Air);
    for (let u = 20; u <= 60; u += 0.5) expect(probeTrack(solid, track, u, 1, probe).blocked).toBe(false);
  });

  it('a hole deeper than a step blocks the cart that is driving at it, from a few cells off', () => {
    const { world, track, solid } = slab();
    // A crater across the road at x = 48..50 (track u = 40..42), three deep.
    for (let x = 48; x <= 50; x++) for (let z = 13; z <= 19; z++) for (let y = 5; y <= 7; y++) world.setBlock(x, y, z, BlockId.Air);
    const hole = track.u(40);
    // Far off: nothing yet. Within the probe's reach: blocked, and it says where and what.
    expect(probeTrack(solid, track, hole - PROBE_TO - 2, 1, probe).blocked).toBe(false);
    const p = probeTrack(solid, track, hole - 8, 1, probe);
    expect(p.blocked).toBe(true);
    expect(p.gap).toBe(true);
    expect(p.u).toBeGreaterThanOrEqual(hole - 0.5);
    expect(p.u).toBeLessThanOrEqual(hole + 3);
    // Driving away from it, or already past it, it is nobody's problem.
    expect(probeTrack(solid, track, hole - 8, -1, probe).blocked).toBe(false);
    expect(probeTrack(solid, track, hole + 6, 1, probe).blocked).toBe(false);
    // Coming the other way it is in the way again.
    expect(probeTrack(solid, track, hole + 10, -1, probe).blocked).toBe(true);
    // Planks over the top (the surface layer back, the pit still under it) make it a road again.
    for (let x = 48; x <= 50; x++) for (let z = 13; z <= 19; z++) world.setBlock(x, 7, z, BlockId.WoodPlank);
    expect(probeTrack(solid, track, hole - 8, 1, probe).blocked).toBe(false);
  });

  it('something built on the road blocks it, a kerb beside the lane does not', () => {
    const { world, track, solid } = slab();
    // A wall across the right-hand lane (z > 16.5 heading +x), two high.
    for (let z = 17; z <= 19; z++) for (let y = 8; y <= 9; y++) world.setBlock(50, y, z, BlockId.Stone);
    const wall = track.u(42);
    const p = probeTrack(solid, track, wall - 7, 1, probe);
    expect(p.blocked).toBe(true);
    expect(p.gap).toBe(false);
    // The cart coming the other way keeps to its own side (z < 16): the wall is not in its lane.
    expect(probeTrack(solid, track, wall + 7, -1, probe).blocked).toBe(false);
    // One loose block lying on the road is a bump, not a wall.
    const flat = slab();
    flat.world.setBlock(50, 8, 17, BlockId.Stone);
    expect(probeTrack(flat.solid, flat.track, flat.track.u(42) - 7, 1, probe).blocked).toBe(false);
  });
});

// ============================================================================ the generated Trade Road

function generate() {
  const spec = defaultWorldSpec();
  const world = new VoxelWorld(spec.size.x, spec.size.y, spec.size.z);
  const prefabs = new PrefabRegistry(world);
  const manifest = generateWorld(world, prefabs, spec);
  return { world, prefabs, manifest };
}

describe('the pose a road position gives', () => {
  const { world, manifest } = generate();
  const built = manifest.road;
  const solid = (x: number, y: number, z: number): boolean => world.isSolid(x, y, z);
  const yard = (id: number) => {
    const at = manifest.settlements[id].caravanYard!.arrive;
    return { x: at.x + 0.5, z: at.z + 0.5 };
  };
  const track = new RoadTrack(built.road, (i) => built.centre[Math.min(built.centre.length - 1, i)].y, { a: yard(EMERALD), b: yard(REDSTONE) }, solid);
  const pose: CartPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, steer: 0 };

  it('stands the cart on the road surface: within a step of the built height everywhere, and never tilted like a ladder', () => {
    for (let s = 2; s <= built.road.length - 2; s += 0.5) {
      const p = track.pose(track.u(s), 1, null, pose);
      const feet = built.centre[Math.round(s)].y;
      expect(Math.abs(p.y - feet), `height at s=${s}`).toBeLessThanOrEqual(1.01);
      expect(Math.abs(p.pitch), `pitch at s=${s}`).toBeLessThan(0.3);
      // In its lane, on the paving.
      expect(built.footprint.has(Math.floor(p.x) + Math.floor(p.z) * world.sizeX), `on the road at s=${s}`).toBe(true);
    }
    // On a level stretch it is exactly on the ground, and keeps right.
    const flat = track.pose(track.u(20), 1, null, pose);
    expect(flat.y).toBeCloseTo(built.centre[20].y, 5);
    expect(flat.pitch).toBeCloseTo(0, 5);
    expect(LANE).toBeLessThan(ROAD_HALF - 0.85);
  });

  it('turns through every corner without a jump: position, height and heading are continuous all the way, both ways', () => {
    for (const dir of [1, -1] as const) {
      let px = NaN, py = NaN, pz = NaN, pyaw = NaN, worstYaw = 0, worstStep = 0, worstRise = 0;
      for (let u = 2; u <= track.length - 2; u += 0.25) {
        const p = track.pose(u, dir, null, pose);
        if (!Number.isNaN(px)) {
          worstStep = Math.max(worstStep, Math.hypot(p.x - px, p.z - pz));
          worstRise = Math.max(worstRise, Math.abs(p.y - py));
          worstYaw = Math.max(worstYaw, Math.abs(wrap(p.yaw - pyaw)));
        }
        px = p.x; py = p.y; pz = p.z; pyaw = p.yaw;
      }
      // A quarter voxel of road is a quarter voxel of travel, a few degrees of turn, a few centimetres of climb.
      expect(worstStep).toBeLessThan(0.4);
      expect(worstStep).toBeGreaterThan(0.2);
      expect(worstYaw).toBeLessThan(0.2);
      expect(worstRise).toBeLessThan(0.08);
    }
    // Heading follows the road: south out of Emerald Hollow's gate (+z), east into Gorge Mouth (+x).
    const south = track.pose(track.u(10), 1, null, pose);
    expect(Math.abs(wrap(south.yaw - Math.PI))).toBeLessThan(0.05);
    const east = track.pose(track.u(built.road.length - 2), 1, null, pose);
    expect(Math.abs(wrap(east.yaw - -Math.PI / 2))).toBeLessThan(0.1);
    // And the other way it faces the other way, in the other lane.
    const back = track.pose(track.u(10), -1, null, pose);
    expect(Math.abs(wrap(back.yaw))).toBeLessThan(0.05);
    expect(Math.abs(back.x - track.pose(track.u(10), 1, null, pose).x)).toBeCloseTo(2 * LANE, 1);
  });

  it('is a pure function of the distance: a cart met in the middle of the road stands exactly where one watched from the gate would', () => {
    const fresh: CartPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, steer: 0 };
    const other = new RoadTrack(built.road, (i) => built.centre[Math.min(built.centre.length - 1, i)].y, { a: yard(EMERALD), b: yard(REDSTONE) }, solid);
    // One cart driven the whole way in small steps; another dropped onto the road at each checkpoint.
    let u = track.slotA.u;
    for (const stop of [60, 150.5, 233.25, 320, 410.75]) {
      while (u < track.u(stop)) u = Math.min(track.u(stop), u + 4 * DT);
      const driven = track.pose(u, 1, null, pose);
      const met = other.pose(other.u(stop), 1, null, fresh);
      expect(met).toEqual(driven);
    }
  });

  it('pulls up at each town\'s caravan yard: beside the road at Emerald Hollow, down the street at Redstone Gorge, on sound ground', () => {
    const e = manifest.settlements[EMERALD].caravanYard!, r = manifest.settlements[REDSTONE].caravanYard!;
    const slot = { u: 0, lat: 0 };
    // Emerald: the yard is beside the road, so the slot is a step off it, level with the yard's forecourt.
    const a = track.slot(EMERALD, 0, slot);
    const pa = track.pose(a.u, 1, a, pose);
    expect(Math.hypot(pa.x - (e.arrive.x + 0.5), pa.z - (e.arrive.z + 0.5))).toBeLessThan(1.5);
    expect(Math.abs(a.lat)).toBeGreaterThan(ROAD_HALF + 0.85);
    // Redstone: the yard is past the road's end, so the track runs on to it.
    const b = track.slot(REDSTONE, 0, slot);
    expect(b.u).toBeGreaterThan(track.u(built.road.length) + 10);
    const pb = track.pose(b.u, -1, b, pose);
    expect(Math.hypot(pb.x - (r.arrive.x + 0.5), pb.z - (r.arrive.z + 0.5))).toBeLessThan(1.5);
    for (const p of [pa, pb]) {
      const x = Math.floor(p.x), y = Math.round(p.y), z = Math.floor(p.z);
      expect(world.isSolid(x, y - 1, z), 'ground under the cart').toBe(true);
      expect(world.isSolid(x, y, z) || world.isSolid(x, y + 1, z), 'nothing in the cart').toBe(false);
    }
    // The second caravan at a yard stands a cart's length up the road from the first.
    const a1 = track.slot(EMERALD, 1, { u: 0, lat: 0 }), b1 = track.slot(REDSTONE, 1, { u: 0, lat: 0 });
    expect(a1.u - track.slot(EMERALD, 0, slot).u).toBeCloseTo(8, 5);
    expect(track.slot(REDSTONE, 0, slot).u - b1.u).toBeCloseTo(8, 5);
    // Pulling out of the yard is a smooth swing into the lane, not a hop.
    const from = track.slot(EMERALD, 0, { u: 0, lat: 0 });
    let px = NaN, pz = NaN, pyaw = NaN;
    for (let u = from.u; u < from.u + 20; u += 0.25) {
      const p = track.pose(u, 1, from, pose);
      if (!Number.isNaN(px)) {
        expect(Math.hypot(p.x - px, p.z - pz)).toBeLessThan(0.45);
        expect(Math.abs(wrap(p.yaw - pyaw))).toBeLessThan(0.15);
      }
      px = p.x; pz = p.z; pyaw = p.yaw;
    }
    expect(Math.abs(track.lateral(from.u + 20, 1, from) - LANE)).toBeLessThan(1e-6);
  });

  it('keeps pack animals out of the carts\' way in Redstone Gorge\'s street: their own line along the side, on clear ground, inside the gate', () => {
    const slot = { u: 0, lat: 0 }, at = { x: 0, y: 0, z: 0 };
    // Emerald Hollow's yard is beside the road, with room down the verge: one line for everybody.
    expect(track.packAside(EMERALD)).toBe(false);
    expect(track.packAside(REDSTONE)).toBe(true);
    const carts = [track.slot(REDSTONE, 0, { u: 0, lat: 0 }), track.slot(REDSTONE, 1, { u: 0, lat: 0 })];
    const gate = track.u(built.road.length);
    const seen: number[] = [];
    for (let k = 0; k < 4; k++) {
      const p = track.slot(REDSTONE, k, slot, true);
      expect(Math.abs(p.lat)).toBeCloseTo(PACK_SIDE, 5);
      expect(p.u, `place ${k} is inside the gatehouse`).toBeGreaterThan(gate + 8);
      expect(p.u).toBeLessThanOrEqual(track.length);
      for (const u of seen) expect(Math.abs(u - p.u)).toBeGreaterThanOrEqual(4 - 1e-6);
      seen.push(p.u);
      // Clear of the carts' line by more than half a cart and half a mule.
      for (const c of carts) expect(Math.abs(p.lat - c.lat)).toBeGreaterThan(0.8 + 0.5);
      // The animal, and its leader on the street side of it, stand on the paving with nothing in them.
      for (const lat of [p.lat - 0.45, p.lat, p.lat + 0.45, p.lat + 0.8, p.lat + 1.1]) for (const du of [-1, 0, 1]) {
        track.point(p.u + du, lat, at);
        const x = Math.floor(at.x), y = Math.round(track.feetAt(p.u + du)), z = Math.floor(at.z);
        expect(world.isSolid(x, y - 1, z), `ground at place ${k}`).toBe(true);
        expect(world.isSolid(x, y, z) || world.isSolid(x, y + 1, z), `place ${k} is clear (${x}, ${y}, ${z})`).toBe(false);
      }
      // The way in from the lane is clear too, and it is a turn aside, not a hop.
      let px = NaN, pz = NaN;
      for (let u = p.u - 9; u <= p.u; u += 0.25) {
        const lat = track.lateral(u, 1, p);
        track.point(u, lat, at);
        if (!Number.isNaN(px)) expect(Math.hypot(at.x - px, at.z - pz)).toBeLessThan(0.45);
        px = at.x; pz = at.z;
        for (const side of [-0.45, 0.45]) {
          track.point(u, lat + side, at);
          const x = Math.floor(at.x), y = Math.round(track.feetAt(u)), z = Math.floor(at.z);
          expect(world.isSolid(x, y, z) && world.isSolid(x, y + 1, z), `the way to place ${k} at u=${u}`).toBe(false);
        }
      }
    }
  });

  it('finds nothing wrong with the road as it was built, end to end, both ways', () => {
    const probe: RoadProbe = { blocked: false, u: 0, gap: false };
    for (let u = 0; u <= track.length; u += 0.5) {
      for (const dir of [1, -1]) {
        const p = probeTrack(solid, track, u, dir, probe);
        expect(p.blocked, `u=${u} dir=${dir} at ${p.u} (${p.gap ? 'hole' : 'wall'})`).toBe(false);
      }
    }
    expect(AXLE_REAR + AXLE_FRONT).toBeCloseTo(1.55, 5);
  });
});

// ============================================================================ sim phases -> view state

describe('what a caravan\'s phase means for its view', () => {
  it('through four days of the realm: standing in the right yard, facing the open road; travelling, facing the way the sim moves it; and a line that fits', () => {
    const world = createWorldSim({ seed: 1 });
    const W = world.state, roads = W.roads;
    const st: CaravanStance = { standing: true, town: 0, dir: 1, held: false };
    const seen = new Map<string, Set<CaravanPhase>>();
    const lines = new Set<string>();
    const facts: CrewFacts = { home: '', dest: '', town: '', yard: '', road: '', when: '' };
    const name = (id: number): string => world.settlements[id].sim.name;
    const prevS: number[] = [];
    for (let m = 0; m < 4 * 1440; m++) {
      for (let i = 0; i < W.caravans.length; i++) prevS[i] = W.caravans[i].s;
      world.tick(1);
      world.drainEvents();
      for (let i = 0; i < W.caravans.length; i++) {
        const c: Caravan = W.caravans[i];
        const road = c.road >= 0 ? roads[c.road] : roads[0];
        caravanStance(c, road, W.minute, st);
        (seen.get(c.name) ?? seen.set(c.name, new Set()).get(c.name)!).add(c.phase);
        const travelling = c.phase === 'outbound' || c.phase === 'inbound';
        expect(st.standing).toBe(!travelling);
        if (travelling) {
          // It faces the town it is making for, which is the way the sim moves it.
          expect(st.town).toBe(c.phase === 'outbound' ? c.dest : c.home);
          expect(st.dir).toBe(endS(road, st.town) > 0 ? 1 : -1);
          if (c.s !== prevS[i]) expect(Math.sign(c.s - prevS[i])).toBe(st.dir);
          expect(st.held).toBe(c.ambush !== 0 || W.minute < c.heldUntil);
        } else {
          // The sim has it at the end of the road that is the town it stands in; it faces away from that end.
          if (c.road >= 0) expect(c.s, `${c.name} ${c.phase}`).toBe(endS(road, st.town));
          expect(st.dir).toBe(st.town === road.b ? -1 : 1);
          expect(st.held).toBe(false);
        }
        const f = phaseFraction(c, W.minute);
        expect(f).toBeGreaterThanOrEqual(0);
        expect(f).toBeLessThanOrEqual(1);
        if (m % 7 === 0) {
          facts.home = name(c.home);
          facts.dest = name(c.dest);
          facts.town = name(st.town);
          facts.yard = st.standing ? `${facts.town} Yard` : '';
          facts.road = road.name;
          facts.when = '06:15';
          const line = crewLine(c, W.minute, facts);
          lines.add(`${c.kind} ${c.phase}: ${line}`);
          expect(line).not.toMatch(/undefined|NaN|\[object/);
          // A line said on the road names the road; one said in a yard names that yard or its town.
          if (travelling) expect(line).toContain(road.name);
          else expect(line.includes(facts.yard) || line.includes(facts.town) || c.phase === 'idle', line).toBe(true);
          const moving = travelling && !c.blocked && !st.held;
          if (moving && c.phase === 'outbound') expect(line).toContain(facts.dest);
          if (moving && c.phase === 'inbound') expect(line).toContain(facts.home);
          if (c.kind === 'cart' && travelling && !c.blocked && !st.held) expect(line.includes(cargoText(c.cargo)) || lotsOf(c) === 0).toBe(true);
        }
      }
    }
    // A cart goes through the whole round; the peddler walks one way and stays.
    const cart = [...seen.entries()].find(([n]) => n === W.caravans.find((c) => c.kind === 'cart')!.name)!;
    for (const phase of ['idle', 'loading', 'outbound', 'trading', 'inbound', 'unloading'] as const) expect(cart[1].has(phase), `${cart[0]} ${phase}`).toBe(true);
    expect(lines.size).toBeGreaterThan(10);
  });
});

// ============================================================================ hailing

describe('hailing a caravan', () => {
  const LEAD = 2.6;
  const cart = rigFootprint(true, LEAD, { ahead: 0, behind: 0, half: 0 });
  const pack = rigFootprint(false, LEAD, { ahead: 0, behind: 0, half: 0 });
  /** A point `along` ahead of and `lat` to the right of a rig, `up` above the road under that part of it. */
  const at = (rig: RigPose, along: number, lat: number, up = 0): [number, number, number] => {
    const fx = -Math.sin(rig.yaw), fz = -Math.cos(rig.yaw), rx = Math.cos(rig.yaw), rz = -Math.sin(rig.yaw);
    return [rig.x + fx * along + rx * lat, rig.y + along * Math.tan(rig.pitch) + up, rig.z + fz * along + rz * lat];
  };
  const HEADINGS = [0, Math.PI / 4, Math.PI / 2, Math.PI, -Math.PI / 2, 2.2, -0.7];
  const rigs: RigPose[] = HEADINGS.flatMap((yaw) => [0, 0.2, -0.2].map((pitch) => ({ x: 140.3, y: 9, z: 88.7, yaw, pitch })));

  it('covers the whole rig: tailgate to the ox\'s nose, the bench and the driver inside it', () => {
    expect(cart).toEqual({ ahead: LEAD + 2.2, behind: 1.5, half: 1 });
    expect(pack).toEqual({ ahead: 2, behind: 1.1, half: 1.1 });
    for (const rig of rigs) {
      // The bench (1.13 ahead of the origin), the ox's root, its nose, the tailgate, a wheel hub.
      for (const [along, lat] of [[1.13, 0], [LEAD, 0], [LEAD + 2.1, 0], [-1.4, 0], [-0.6, 0.9], [0.95, -0.9]]) {
        expect(hailDistance(...at(rig, along, lat), rig, cart), `${along},${lat}`).toBe(0);
      }
      // A pack animal's nose and rump, and its handler at its shoulder.
      for (const [along, lat] of [[1.9, 0], [-1, 0], [0.75, -0.8]]) expect(hailDistance(...at(rig, along, lat), rig, pack)).toBe(0);
    }
  });

  it('reaches from the ground all round it, at any heading and on a slope', () => {
    const around: [string, number, number][] = [
      ['beside the ox, right', LEAD, 2.6], ['beside the ox, left', LEAD, -2.6], ['at the ox\'s head', LEAD + 1.8, 3],
      ['in front of the ox', LEAD + 2.2 + 2.5, 0], ['beside the bed, right', -0.4, 3.5], ['beside the bed, left', -0.4, -3.5],
      ['beside the bench', 1.13, 3.4], ['behind the tailgate', -1.5 - 2.5, 0], ['off a rear corner', -1.5 - 1.8, 1 + 1.8], ['off a front corner', LEAD + 2.2 + 1.8, -1 - 1.8],
    ];
    for (const rig of rigs) {
      for (const [where, along, lat] of around) {
        // On the road, a step down off a town's platform, a step up a bank.
        for (const up of [0, -1, 1, 1.5]) expect(inHailReach(...at(rig, along, lat, up), rig, cart), `${where} yaw ${rig.yaw} pitch ${rig.pitch} up ${up}`).toBe(true);
      }
      // What it is measured from is the footprint's edge: the same distance out, wherever along the rig.
      expect(hailDistance(...at(rig, LEAD, 1 + 2), rig, cart)).toBeCloseTo(2, 9);
      expect(hailDistance(...at(rig, -0.4, -1 - 2), rig, cart)).toBeCloseTo(2, 9);
      expect(hailDistance(...at(rig, -1.5 - 2, 0.3), rig, cart)).toBeCloseTo(2, 9);
      expect(hailDistance(...at(rig, LEAD + 2.2 + 3, 1 + 4), rig, cart)).toBeCloseTo(5, 9);
    }
    // Where the old rule gave up: 3.4 from the bench, so not at the ox's head and not behind the tailgate.
    const rig = rigs[0], [bx, , bz] = at(rig, 1.13, 0);
    for (const [along, lat] of [[LEAD + 1.8, 3], [-1.5 - 2.5, 0], [LEAD + 2.2 + 2.5, 0]]) {
      const [x, y, z] = at(rig, along, lat);
      expect(Math.hypot(x - bx, z - bz)).toBeGreaterThan(3.4);
      expect(inHailReach(x, y, z, rig, cart)).toBe(true);
    }
  });

  it('does not reach across the road and beyond, nor to a roof or a cellar', () => {
    for (const rig of rigs) {
      for (const [along, lat] of [[LEAD, 1 + 6], [0, -1 - 6], [-1.5 - 6, 0], [LEAD + 2.2 + 6, 0], [-1.5 - 5, 1 + 5], [LEAD, 1 + HAIL_REACH + 0.05], [-1.5 - HAIL_REACH - 0.05, 0]]) {
        const d = hailDistance(...at(rig, along, lat), rig, cart);
        expect(d).toBeGreaterThan(HAIL_REACH);
        expect(Number.isFinite(d)).toBe(true);
        expect(inHailReach(...at(rig, along, lat), rig, cart)).toBe(false);
      }
      // Right over it or under it, but not on its road.
      for (const up of [HAIL_BAND + 0.1, 4, 6, -HAIL_BAND - 0.1, -5]) {
        expect(hailDistance(...at(rig, LEAD, 1.5, up), rig, cart)).toBe(Infinity);
        expect(inHailReach(...at(rig, 0, 0, up), rig, cart)).toBe(false);
      }
      expect(inHailReach(...at(rig, LEAD, 1.5, HAIL_BAND - 0.1), rig, cart)).toBe(true);
    }
    // The height that counts is the road under the nearest part of the rig, not under its origin:
    // on a climb the ox stands higher than the cart, and so does whoever stands beside it.
    const climb: RigPose = { x: 0, y: 9, z: 0, yaw: 0, pitch: 0.5 };
    const rise = (LEAD + 2.2) * Math.tan(0.5);
    expect(rise).toBeGreaterThan(HAIL_BAND);
    expect(inHailReach(0, 9 + rise, -(LEAD + 2.2) - 1, climb, cart)).toBe(true);
    expect(inHailReach(0, 9, -(LEAD + 2.2) - 1, climb, cart)).toBe(false);
  });

  it('a pack animal and its handler are hailed the same way', () => {
    const fp: RigFootprint = pack;
    for (const rig of rigs) {
      for (const [along, lat] of [[0, 3.5], [0, -3.5], [2 + 2.5, 0], [-1.1 - 2.5, 0], [0.75, -0.8 - 2.9]]) expect(inHailReach(...at(rig, along, lat), rig, fp)).toBe(true);
      for (const [along, lat] of [[0, 1.1 + 6], [2 + 6, 0], [-1.1 - 6, 0]]) expect(inHailReach(...at(rig, along, lat), rig, fp)).toBe(false);
    }
  });
});

describe('what a hailed crew speak of after the route', () => {
  const camp = (over: Partial<Camp>): Camp => ({
    id: 0, kind: 'bandits', name: 'Broken Axle Camp', site: { x: 0, z: 0 }, road: 0, roadS: 100, strength: 3, cap: 4,
    stash: { coin: 0, goods: emptyStock() }, regrowDay: 0, elder: false, reach: 10, known: true, robbedDay: 0, sightedDay: 0, clearedDay: 0,
    assaultUntil: 0, recovered: null, ambushes: 0, robberies: 0, ...over,
  } as Camp);

  it('the road: only camps that have shown themselves and still stand, with what they last did', () => {
    expect(roadLine([], 0, 'Trade Road', 9)).toBe('The Trade Road has been quiet. No camp has shown itself along it.');
    // A camp nobody has seen, a camp that was cleared, a camp on another road: the crew know of none of them.
    const hidden = [camp({ known: false, robbedDay: 8 }), camp({ id: 1, strength: 0, robbedDay: 8 }), camp({ id: 2, road: 1, robbedDay: 8 })];
    expect(roadLine(hidden, 0, 'Trade Road', 9)).toBe('The Trade Road has been quiet. No camp has shown itself along it.');
    expect(roadLine([camp({ robbedDay: 8, sightedDay: 6 })], 0, 'Trade Road', 9)).toBe('Mind the Trade Road: bandits from Broken Axle Camp robbed a cart yesterday.');
    expect(roadLine([camp({ robbedDay: 2, sightedDay: 9 })], 0, 'Trade Road', 9)).toBe('Mind the Trade Road: bandits from Broken Axle Camp harried a cart today.');
    expect(roadLine([camp({ kind: 'wolves', name: 'Wolf Den', sightedDay: 4 })], 0, 'Trade Road', 9)).toBe('Mind the Trade Road: wolves of Wolf Den harried a cart 5 days ago.');
    expect(roadLine([camp({ kind: 'cultists', name: 'Hollow Moon Shrine' })], 0, 'Trade Road', 9)).toBe('Mind the Trade Road: cultists from Hollow Moon Shrine keep to their camp by it.');
    // Two or more: the two that struck most lately, newest first.
    const three = [camp({ sightedDay: 3 }), camp({ id: 1, kind: 'boar', name: 'Boar Thicket', sightedDay: 7 }), camp({ id: 2, kind: 'cultists', name: 'Hollow Moon Shrine', robbedDay: 9 })];
    expect(roadLine(three, 0, 'Trade Road', 9)).toBe('Mind the Trade Road: cultists from Hollow Moon Shrine robbed a cart today, and the spirit boar of Boar Thicket harried a cart 2 days ago.');
  });

  it('the word: the weightiest, newest item in the caravan\'s own satchel, and nothing it does not carry', () => {
    const item = (id: number, over: Partial<NewsItem>): NewsItem => ({ id, kind: 'tariff', about: 'Redstone Gorge', origin: EMERALD, day: 3, weight: 2, detail: `item ${id}`, known: [EMERALD], ...over });
    const news = [
      item(1, { detail: 'Emerald Hollow set its gate tariff on Redstone Gorge\'s carts to 30%', weight: 3 }),
      item(2, { detail: 'a thing the cart never picked up', weight: 5 }),
      item(3, { about: 'player', detail: 'the Red Anvil caravan on the Trade Road', weight: 5 }),
      item(4, { origin: REDSTONE, detail: 'Redstone Gorge answered with a 30% tariff of its own', weight: 3 }),
      item(5, { detail: '', weight: 5 }),
    ];
    const cart = { news: [1, 3, 4, 5] } as unknown as Caravan;
    expect(wordLine(cart, news, 'Redstone Gorge')).toBe('I carry word that Redstone Gorge answered with a 30% tariff of its own.');
    expect(wordLine({ news: [1, 3] } as unknown as Caravan, news, 'Redstone Gorge')).toBe("I carry word that Emerald Hollow set its gate tariff on Redstone Gorge's carts to 30%.");
    // Word of the player's own deeds is for the towns to tell; an empty satchel says so.
    expect(wordLine({ news: [3] } as unknown as Caravan, news, 'Redstone Gorge')).toBe('I carry no word that Redstone Gorge has not already heard.');
    expect(wordLine({ news: [] } as unknown as Caravan, news, '')).toBe('I carry no word the road has not already had.');
  });
});

// ============================================================================ the views, headless

function stage() {
  const { world, prefabs, manifest } = generate();
  for (const s of manifest.settlements) s.nodes.watch();
  const realm = new Realm(world, prefabs, manifest.settlements, manifest.props, { seed: 1, expansionsPerUpdate: 4000 });
  const scene = new Scene();
  const targets: CombatTarget[] = [];
  const toasts: string[] = [];
  const player = new Vector3(150.5, 9, 218.5);
  const lens = new Vector3();
  let pressed = '';
  const ctx = {
    scene, world, camera: new PerspectiveCamera(),
    combat: { targets, registerTarget: (t: CombatTarget) => void targets.push(t), unregisterTarget: (t: CombatTarget) => void targets.splice(targets.indexOf(t), 1) },
    voxel: { realm: manifest, prefabs, viewPosition: lens },
    player: { state: { position: player } },
    input: { pressed: (code: string) => code === pressed },
    hud: { toast: (text: string) => void toasts.push(text) },
    audio: { play: () => {} },
  } as unknown as GameContext;
  const hud = { prompt: null, board: { open: false } } as unknown as VillageHudState;
  const society = { bubbles: [], mouse: false } as unknown as SocietyHud;
  const views = new CaravanViews({ ctx, realm, hud, society });
  realm.onWorldEvents = (events, headless) => views.hear(events, headless);
  realm.clock.speedIndex = 4;
  const frame = (): void => {
    lens.copy(player);
    realm.setPlayer(player.x, player.z);
    realm.update(DT);
    views.update(DT);
    views.interact();
  };
  const until = (done: () => boolean, max = 200000): void => {
    for (let i = 0; i < max && !done(); i++) frame();
    expect(done(), 'ran out of frames').toBe(true);
  };
  return { world, prefabs, manifest, realm, scene, targets, toasts, player, hud, society, views, frame, until, press: (code: string) => (pressed = code) };
}

describe('caravans embodied', () => {
  it('a cart is loaded in the yard, driven down the road, stopped by a crater, through on planks, and leaves nothing behind', () => {
    const g = stage();
    const { realm, views, scene, targets, player, world, prefabs } = g;
    const W = realm.world.state;
    const cart = W.caravans.find((c) => c.kind === 'cart' && c.home === EMERALD)!;
    const track = () => views.view(cart.id)!.track;
    const prompt = (): string | undefined => (g.hud as VillageHudState).prompt?.text;

    // ---- standing in the yard, a body within reach: cart, ox and driver are there to be hit
    g.frame();
    for (let i = 0; i < 8; i++) g.frame();
    let v = views.view(cart.id)!;
    expect(v, 'the home cart has a body').toBeTruthy();
    expect(v.cart && v.animal && v.driver).toBeTruthy();
    expect(v.standing).toBe(true);
    expect(views.views.filter((x) => x.kind === 'cart').length).toBeLessThanOrEqual(MAX_CARTS);
    const mine = targets.filter((t) => t.faction === 'caravan');
    expect(mine.length).toBe(targets.length);
    expect(mine).toContain(v.cart);
    expect(mine).toContain(v.animal);
    expect(mine).toContain(v.driver);
    const yard = g.manifest.settlements[EMERALD].caravanYard!;
    expect(Math.hypot(v.x - (yard.arrive.x + 0.5), v.z - (yard.arrive.z + 0.5))).toBeLessThan(1.5);
    expect(v.cart!.rig.cargoCount).toBe(0);
    // A blow lands, the cart shudders, nothing dies.
    v.cart!.takeDamage(40);
    v.driver.takeDamage(40);
    expect(v.cart!.alive && v.driver.alive && v.cart!.hits === 1).toBe(true);

    // ---- hailed in the yard: a line about the yard, in a bubble over the driver
    expect(g.hud.prompt, 'no prompt from across the yard').toBeNull();
    // From the ground anywhere round the rig, though the driver sits on the bench above it: beside
    // the ox, at its nose, along the bed either side, behind the tailgate.
    expect(v.driver.pose.y - v.y).toBeGreaterThan(1);
    const beside = (along: number, lat: number, up = 0): void => {
      const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
      player.set(v.x + fx * along + fz * -lat, v.y + up, v.z + fz * along + fx * lat);
      g.frame();
    };
    const ox = Math.hypot(v.animal.root.position.x - v.x, v.animal.root.position.z - v.z);
    expect(ox).toBeCloseTo(v.lead, 5);
    for (const [along, lat] of [[ox, 2.8], [ox, -2.8], [ox + 2.2, 2.4], [0, 3.4], [0, -3.4], [-1.5 - 2.4, 0], [1.13, 1.5]]) {
      beside(along, lat);
      expect(g.hud.prompt?.text, `${along},${lat}`).toBe('Hail the carter');
      expect(g.hud.prompt?.key).toBe('E');
      expect(g.hud.prompt?.detail).toBe(`${cart.name} · route · road · word they carry`);
    }
    // In front of the ox's nose too (the peddler's mule stands next in the line: whoever is nearer answers).
    beside(ox + 2.2 + 2.4, 0);
    expect(g.hud.prompt?.text).toMatch(/^Hail the (carter|peddler)$/);
    // Not from across the yard, and not from a roof over it.
    for (const [along, lat, up] of [[ox, 7.5, 0], [0, -7.5, 0], [-9, 0, 0], [ox, 2, 5]]) {
      beside(along, lat, up);
      expect(g.hud.prompt, `${along},${lat},${up}`).toBeNull();
    }
    // Whatever the town has up already keeps the key: the hail does not take it, or its place.
    const talk = { key: 'E', text: 'Talk to someone' };
    g.hud.prompt = talk;
    g.press('KeyE');
    beside(ox, 2.8);
    g.press('');
    expect(g.hud.prompt).toBe(talk);
    expect(g.society.bubbles).toHaveLength(0);
    expect(views.stats.hails).toBe(0);
    g.hud.prompt = null;
    // E from beside the ox's head is the same hail as E from under the bench.
    beside(ox + 1, -2.8);
    expect(prompt()).toBe('Hail the carter');
    g.press('KeyE');
    g.frame();
    g.press('');
    g.frame();
    expect(g.society.bubbles).toHaveLength(1);
    expect(g.society.bubbles[0].name).toBe(cart.name);
    expect(g.society.bubbles[0].text).toMatch(/Nothing to haul yet|Loading at the Green Banner Caravan Yard|Making ready at the Green Banner Caravan Yard/);
    // Hailed again, the carter moves on: the road's dangers, then the word in the satchel, then round again.
    const hailAgain = (): string => { g.press('KeyE'); g.frame(); g.press(''); g.frame(); return g.society.bubbles[0].text; };
    const W0 = realm.world.state;
    expect(hailAgain()).toBe(roadLine(W0.camps, v.track.road.id, 'Trade Road', dayOf(W0.minute)));
    expect(hailAgain()).toBe(wordLine(cart, W0.news, cart.phase === 'loading' ? 'Redstone Gorge' : ''));
    expect(hailAgain()).toMatch(/Nothing to haul yet|Loading at the Green Banner Caravan Yard|Making ready at the Green Banner Caravan Yard/);
    expect(views.stats.hails).toBe(4);
    expect(g.society.bubbles).toHaveLength(1);
    player.set(150.5, 9, 218.5);
    g.frame();
    expect(g.hud.prompt).toBeNull();

    // ---- loading: the bed fills a piece at a time with the real cargo
    // (A cart may first go out empty, to buy: wait for a morning when the town has a surplus to send.
    // By then the body in the yard is a new one: the old one went with the cart out of sight.)
    g.until(() => cart.phase === 'loading' && lotsOf(cart) > 0, 600000);
    expect(views.view(cart.id)).not.toBe(v);
    v = views.view(cart.id)!;
    expect(v.standing).toBe(true);
    expect(g.toasts.some((t) => /^Green Banner: loading for Redstone Gorge, leaving at \d\d:\d\d$/.test(t)), g.toasts.join(' | ')).toBe(true);
    const lots = lotsOf(cart);
    expect(lots).toBeGreaterThan(0);
    let most = 0, steps = 0;
    g.until(() => {
      const n = v.cart!.rig.cargoCount;
      expect(n).toBeGreaterThanOrEqual(most);
      if (n > most) steps++;
      most = n;
      return cart.phase === 'outbound';
    });
    expect(most).toBe(Math.min(8, lots));
    expect(steps).toBe(most);

    // ---- on the road: the player walks with it; it never jumps, and stays on the paving
    let px = v.x, pz = v.z, pyaw = v.yaw, worst = 0, worstYaw = 0;
    const follow = (): void => {
      player.set(v.x + 3, v.y, v.z);
      worst = Math.max(worst, Math.hypot(v.x - px, v.z - pz));
      worstYaw = Math.max(worstYaw, Math.abs(wrap(v.yaw - pyaw)));
      px = v.x; pz = v.z; pyaw = v.yaw;
    };
    let rolling = 0, hailable = 0;
    g.until(() => {
      follow();
      if (Math.abs(v.speed) > 0.05) {
        rolling++;
        if (prompt() === 'Hail the carter') hailable++;
      }
      return cart.s > 150;
    });
    // Walking beside a rolling cart, the prompt is up all the way (the player is set 3 off its origin each frame).
    expect(rolling).toBeGreaterThan(50);
    expect(hailable).toBe(rolling);
    // At x8 the sim moves it 32 voxels a second; the view never outruns one and a half times that.
    expect(worst).toBeLessThanOrEqual(32 * 1.5 * DT + 0.05);
    expect(worstYaw).toBeLessThan(0.5);
    expect(v.standing).toBe(false);
    expect(g.manifest.road.footprint.has(Math.floor(v.x) + Math.floor(v.z) * world.sizeX)).toBe(true);
    expect(Math.abs(track().u(cart.s) - v.u)).toBeLessThan(6);
    expect(v.cart!.rig.cargoCount).toBe(most);

    // ---- a crater in the road ahead: the cart reports it, the sim stops it short of the hole
    const road = g.manifest.road, at = road.centre[Math.round(cart.s) + 26];
    world.carveSphere(at.x + 0.5, at.y - 1, at.z + 0.5, 4);
    expect(world.isSolid(at.x, at.y - 1, at.z)).toBe(false);
    realm.clock.speedIndex = 1;
    g.until(() => (follow(), cart.blocked));
    expect(views.stats.blockedReports).toBe(1);
    expect(g.toasts.some((t) => t.includes('is broken ahead'))).toBe(true);
    const stoppedAt = cart.s;
    for (let i = 0; i < 300; i++) g.frame(), follow();
    expect(cart.s).toBe(stoppedAt);
    expect(v.blocked).toBe(true);
    expect(Math.abs(v.speed)).toBe(0);
    // The ox's nose is short of the hole.
    expect(Math.hypot(v.x - (at.x + 0.5), v.z - (at.z + 0.5))).toBeGreaterThan(4 + 4.5);
    // Halted on the open road, hailed from the verge behind the tailgate.
    player.set(v.x + Math.sin(v.yaw) * 3.6, v.y, v.z + Math.cos(v.yaw) * 3.6);
    g.frame();
    expect(prompt()).toBe('Hail the carter');
    g.press('KeyE');
    g.frame();
    g.press('');
    g.frame();
    expect(g.society.bubbles[0].text).toBe('The Trade Road is broken ahead. We wait here until it is mended.');

    // ---- the sim's patience runs out: the crew lay planks (the road segment is repaired) and drive on
    realm.clock.speedIndex = 4;
    const chronicle = realm.wb.bridge(EMERALD).social.chronicle;
    g.until(() => (follow(), views.stats.planks > 0));
    expect(cart.blockedMin).toBe(W.trade.maxBlockedMin);
    expect(world.isSolid(at.x, at.y - 1, at.z), 'the road surface is back').toBe(true);
    expect(prefabs.prefabAt(at.x, at.y - 1, at.z)!.missingVoxels).toBe(0);
    expect(g.toasts.some((t) => t.includes('lay planks over the Trade Road'))).toBe(true);
    expect(chronicle.some((line) => line.text.includes('laid planks over the broken Trade Road'))).toBe(true);
    g.until(() => (follow(), cart.s > stoppedAt + 40));
    expect(cart.blocked).toBe(false);
    // One mending serves everyone on the road: whoever else was held at the hole drives on too, and nobody lays planks twice.
    expect(views.stats.planks).toBe(1);
    expect(views.stats.blockedReports).toBeGreaterThanOrEqual(1);
    expect(W.caravans.every((c) => !c.blocked)).toBe(true);

    // ---- the player walks away: every mesh and every target goes with the body
    const before = views.stats.dehydrations;
    player.set(v.x, v.y, v.z - (CARAVAN_DEHYDRATE + 30));
    for (let i = 0; i < 30; i++) g.frame();
    expect(views.view(cart.id)).toBeNull();
    expect(views.stats.dehydrations).toBeGreaterThan(before);
    expect(views.views.length).toBe(0);
    expect(scene.children.length).toBe(0);
    expect(targets.length).toBe(0);
    expect(g.society.bubbles.length).toBe(0);

    // ---- and back: it is where the sim has it by now, not where it was left
    const c0 = { x: cart.x + 0.5, z: cart.z + 0.5 };
    player.set(c0.x + 4, 9, c0.z);
    for (let i = 0; i < 12; i++) g.frame();
    const again = views.view(cart.id)!;
    expect(again).toBeTruthy();
    expect(again).not.toBe(v);
    expect(Math.abs(again.track.u(cart.s) - again.u)).toBeLessThan(6);
    expect(again.cart!.rig.cargoCount).toBe(most);
    expect(views.views.filter((x) => x.id === cart.id).length).toBe(1);
    const snap = realm.world.snapshot();
    expect(snap.balanced).toBe(true);
    views.dispose();
    expect(scene.children.length).toBe(0);
    expect(targets.length).toBe(0);
  }, 240000);

  it('bodies come and go by distance, never more than the cap, and a far cart blocks nothing', () => {
    const g = stage();
    const { realm, views, player, world } = g;
    const W = realm.world.state;
    // From the middle of nowhere nothing is embodied.
    player.set(384, 9, 40);
    for (let i = 0; i < 20; i++) g.frame();
    expect(views.views.length).toBe(0);
    // A crater in the road with nobody near it: the sim's carts are never stopped by what nobody sees.
    const hole = g.manifest.road.centre[200];
    world.carveSphere(hole.x + 0.5, hole.y - 1, hole.z + 0.5, 4);
    g.until(() => W.caravans.some((c) => c.phase === 'trading' || c.phase === 'inbound'), 400000);
    expect(views.stats.blockedReports).toBe(0);
    expect(W.caravans.every((c) => !c.blocked && c.blockedMin === 0)).toBe(true);
    // Stand between hydrate and dehydrate distance of a yard: what is embodied stays, what is not stays out.
    const yard = g.manifest.settlements[REDSTONE].caravanYard!.arrive;
    player.set(yard.x, 9, yard.z);
    for (let i = 0; i < 40; i++) g.frame();
    const near = views.views.length;
    expect(near).toBeGreaterThan(0);
    expect(views.views.filter((x) => x.kind === 'cart').length).toBeLessThanOrEqual(MAX_CARTS);
    expect(new Set(views.views.map((x) => x.id)).size).toBe(near);
    expect(CARAVAN_HYDRATE).toBeLessThan(CARAVAN_DEHYDRATE);
    // However many pull up here over the days, nobody stands in the gate: carts in line down the
    // middle of the street, the peddler's mule along the side of it.
    const gate = g.manifest.road.centre[g.manifest.road.centre.length - 1];
    let stood = 0, mules = 0;
    for (let n = 0; n < 6000; n++) {
      g.frame();
      for (const v of views.views) {
        if (!v.standing || v.speed !== 0) continue;
        stood++;
        expect(v.x - gate.x, `${v.kind} standing at x=${v.x.toFixed(1)}`).toBeGreaterThan(10);
        if (v.kind === 'cart') expect(Math.abs(v.slot.lat)).toBe(0);
        else {
          expect(Math.abs(v.slot.lat)).toBeCloseTo(PACK_SIDE, 5);
          mules++;
        }
      }
    }
    expect(stood).toBeGreaterThan(0);
    expect(mules).toBeGreaterThan(0);
    views.dispose();
  }, 240000);
});
