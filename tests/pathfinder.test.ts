import { describe, expect, it } from 'vitest';
import { AGILE_HOP_REACH, NPC_HEIGHT, NPC_RADIUS, NpcBody, type BodyEvent } from '../src/npc/NpcBody';
import { GUARD, GuardBrain, type GuardSense } from '../src/npc/GuardBrain';
import { chaseStep, createPursuit } from '../src/npc/guardPursuit';
import {
  findPath,
  isStandable,
  moveLegal,
  nearestStandable,
  PathService,
  type Cell,
  type PathResult,
} from '../src/npc/Pathfinder';
import { BlockId } from '../src/voxel/blocks';
import { VoxelWorld } from '../src/voxel/VoxelWorld';
import { FlatVoxelWorld } from './helpers/flatWorld';
import { bodyClear, buildTestWorld, DT, hasEvent, lcg, simulate, type PointName } from './helpers/npcWorld';

/** Set PATH_BENCH=1 to print route timings and the fuzz tally. */
const BENCH = !!(globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.PATH_BENCH;

const FLOOR = 4; // feet level of the synthetic test floor

/** 48 x 32 x 48 world with a flat stone floor (top voxel at FLOOR - 1). */
function flatWorld(): VoxelWorld {
  const w = new VoxelWorld(48, 32, 48);
  w.fill(0, 0, 0, 47, FLOOR - 1, 47, BlockId.Stone);
  return w;
}

const cell = (x: number, y: number, z: number): Cell => ({ x, y, z });

/** Every step of a path is a legal single move. */
function expectLegal(world: VoxelWorld, r: PathResult): void {
  for (let i = 1; i < r.cells.length; i++) {
    expect(moveLegal(world, r.cells[i - 1], r.cells[i]), `step ${i - 1} -> ${i}`).toBe(true);
  }
}

describe('Pathfinder: cells', () => {
  it('standable = solid below, feet and head free (water is free)', () => {
    const w = flatWorld();
    expect(isStandable(w, 10, FLOOR, 10)).toBe(true);
    expect(isStandable(w, 10, FLOOR + 1, 10)).toBe(false); // air below
    expect(isStandable(w, 10, FLOOR - 1, 10)).toBe(false); // inside the floor
    w.setBlock(10, FLOOR + 1, 10, BlockId.Stone); // head blocked
    expect(isStandable(w, 10, FLOOR, 10)).toBe(false);
    w.setBlock(12, FLOOR, 12, BlockId.Water); // water at the feet
    w.setBlock(12, FLOOR + 1, 12, BlockId.Water);
    expect(isStandable(w, 12, FLOOR, 12)).toBe(true);
    expect(isStandable(w, -1, FLOOR, 10)).toBe(false);
    expect(isStandable(w, 10, FLOOR, w.sizeZ)).toBe(false);
  });

  it('nearestStandable searches sideways and vertically', () => {
    const w = flatWorld();
    expect(nearestStandable(w, 10, FLOOR, 10)).toEqual(cell(10, FLOOR, 10));
    expect(nearestStandable(w, 10, FLOOR + 3, 10)).toEqual(cell(10, FLOOR, 10)); // hovering
    expect(nearestStandable(w, 10, FLOOR - 2, 10)).toEqual(cell(10, FLOOR, 10)); // buried
    w.fill(8, FLOOR, 8, 12, FLOOR + 5, 12, BlockId.Stone); // a block of stone around the query
    const n = nearestStandable(w, 10, FLOOR, 10, 4)!;
    expect(n).not.toBeNull();
    expect(isStandable(w, n.x, n.y, n.z)).toBe(true);
    expect(nearestStandable(w, 10, FLOOR, 10, 1)).toBeNull();
  });
});

describe('Pathfinder: moves', () => {
  it('walks a straight line on open ground', () => {
    const w = flatWorld();
    const r = findPath(w, cell(5, FLOOR, 5), cell(20, FLOOR, 5));
    expect(r.reachable).toBe(true);
    expect(r.cells[0]).toEqual(cell(5, FLOOR, 5));
    expect(r.cells[r.cells.length - 1]).toEqual(cell(20, FLOOR, 5));
    expect(r.cells.length).toBe(16);
    expect(r.cost).toBeCloseTo(15, 3);
    expectLegal(w, r);
  });

  it('steps up one block but not two, and needs headroom to step', () => {
    const w = flatWorld();
    // A wall across the whole map, 1 high: must be climbed.
    w.fill(0, FLOOR, 20, 47, FLOOR, 22, BlockId.Stone);
    let r = findPath(w, cell(10, FLOOR, 10), cell(10, FLOOR, 30));
    expect(r.reachable).toBe(true);
    expect(r.cells.some((c) => c.y === FLOOR + 1)).toBe(true);
    expectLegal(w, r);

    // Make it 2 high: no way over.
    w.fill(0, FLOOR + 1, 20, 47, FLOOR + 1, 22, BlockId.Stone);
    r = findPath(w, cell(10, FLOOR, 10), cell(10, FLOOR, 30));
    expect(r.reachable).toBe(false);

    // Back to 1 high, but with a low ceiling over the approach: stepping up would bump the head.
    const w2 = flatWorld();
    w2.fill(0, FLOOR, 20, 47, FLOOR, 22, BlockId.Stone);
    w2.fill(0, FLOOR + 2, 19, 47, FLOOR + 2, 19, BlockId.Stone);
    expect(moveLegal(w2, cell(10, FLOOR, 19), cell(10, FLOOR + 1, 20))).toBe(false);
    r = findPath(w2, cell(10, FLOOR, 10), cell(10, FLOOR, 30));
    expect(r.reachable).toBe(false);
  });

  it('steps down freely and drops up to allowDrop, one way', () => {
    const w = flatWorld();
    w.fill(10, FLOOR, 10, 14, FLOOR + 2, 14, BlockId.Stone); // 3-high platform
    const top = cell(12, FLOOR + 3, 12);
    const ground = cell(30, FLOOR, 12);
    let r = findPath(w, top, ground);
    expect(r.reachable).toBe(true);
    expectLegal(w, r);
    expect(findPath(w, top, ground, { allowDrop: 2 }).reachable).toBe(false);
    // ...and there is no way back up.
    r = findPath(w, ground, top);
    expect(r.reachable).toBe(false);
    expect(r.exhausted || r.expansions >= 12000).toBe(true);

    // A 1-high step costs less than a 3-drop.
    const w2 = flatWorld();
    w2.fill(10, FLOOR, 10, 14, FLOOR, 14, BlockId.Stone);
    const down1 = findPath(w2, cell(14, FLOOR + 1, 12), cell(15, FLOOR, 12));
    const down3 = findPath(w, cell(14, FLOOR + 3, 12), cell(15, FLOOR, 12));
    expect(down1.reachable && down3.reachable).toBe(true);
    expect(down3.cost).toBeGreaterThan(down1.cost);

    // 4-high platform: too deep by default.
    w.fill(10, FLOOR + 3, 10, 14, FLOOR + 3, 14, BlockId.Stone);
    expect(findPath(w, cell(12, FLOOR + 4, 12), ground).reachable).toBe(false);
    expect(findPath(w, cell(12, FLOOR + 4, 12), ground, { allowDrop: 4 }).reachable).toBe(true);
  });

  it('never cuts a corner', () => {
    const w = flatWorld();
    w.fill(8, FLOOR, 8, 8, FLOOR + 1, 8, BlockId.Stone); // pillar between start and goal
    const r = findPath(w, cell(7, FLOOR, 7), cell(9, FLOOR, 9));
    expect(r.reachable).toBe(true);
    expect(r.cells.length).toBe(5); // around the pillar, no diagonal
    expect(r.cost).toBeCloseTo(4, 3);
    expect(moveLegal(w, cell(7, FLOOR, 8), cell(8, FLOOR, 9))).toBe(false);

    // A maze of pillars: every diagonal step must have both orthogonal cells standable.
    const rnd = lcg(7);
    for (let i = 0; i < 260; i++) {
      const x = 2 + Math.floor(rnd() * 44), z = 2 + Math.floor(rnd() * 44);
      if ((x < 4 && z < 4) || (x > 42 && z > 42)) continue;
      w.fill(x, FLOOR, z, x, FLOOR + 1, z, BlockId.Stone);
    }
    const m = findPath(w, cell(2, FLOOR, 2), cell(45, FLOOR, 45));
    expect(m.reachable).toBe(true);
    for (let i = 1; i < m.cells.length; i++) {
      const a = m.cells[i - 1], b = m.cells[i];
      if (a.x !== b.x && a.z !== b.z) {
        expect(a.y).toBe(b.y);
        expect(isStandable(w, b.x, a.y, a.z) && isStandable(w, a.x, a.y, b.z)).toBe(true);
      }
    }
    expectLegal(w, m);
  });

  it('wades through water only when there is no bridge', () => {
    const w = flatWorld();
    // A river: the top floor voxel replaced by water for z 20..23.
    for (let x = 0; x < 48; x++) for (let z = 20; z <= 23; z++) w.setBlock(x, FLOOR - 1, z, BlockId.Water);
    const start = cell(10, FLOOR, 12), goal = cell(10, FLOOR, 32);
    const isWater = (c: Cell) => w.getBlock(c.x, c.y, c.z) === BlockId.Water;

    const wade = findPath(w, start, goal);
    expect(wade.reachable).toBe(true);
    expect(wade.cells.filter(isWater).length).toBe(4);
    expectLegal(w, wade);

    // Put a bridge a few cells to the side.
    for (let z = 20; z <= 23; z++) w.setBlock(15, FLOOR - 1, z, BlockId.Stone);
    const dry = findPath(w, start, goal);
    expect(dry.reachable).toBe(true);
    expect(dry.cells.some(isWater)).toBe(false);
    expect(dry.cells.some((c) => c.x === 15 && c.z === 21)).toBe(true);
    expect(dry.cost).toBeLessThan(wade.cost);
  });

  it('never leaves the map', () => {
    const w = flatWorld();
    w.fill(1, FLOOR, 24, 47, FLOOR + 1, 24, BlockId.Stone); // wall with its only gap at x = 0
    const r = findPath(w, cell(40, FLOOR, 10), cell(40, FLOOR, 40));
    expect(r.reachable).toBe(true);
    for (const c of r.cells) expect(c.x >= 0 && c.z >= 0 && c.x < w.sizeX && c.z < w.sizeZ).toBe(true);
    w.fill(0, FLOOR, 24, 0, FLOOR + 1, 24, BlockId.Stone);
    expect(findPath(w, cell(40, FLOOR, 10), cell(40, FLOOR, 40)).reachable).toBe(false);
  });

  it('snaps a start or goal that is not standable', () => {
    const w = flatWorld();
    const r = findPath(w, cell(5, FLOOR + 2, 5), cell(20, FLOOR + 1, 20));
    expect(r.reachable).toBe(true);
    expect(r.cells[0]).toEqual(cell(5, FLOOR, 5));
    expect(r.goal).toEqual(cell(20, FLOOR, 20));
  });

  it('expansion cap returns the partial path toward the goal', () => {
    const w = flatWorld();
    // The goal sits inside a sealed box.
    w.fill(38, FLOOR, 38, 44, FLOOR + 3, 38, BlockId.Stone);
    w.fill(38, FLOOR, 44, 44, FLOOR + 3, 44, BlockId.Stone);
    w.fill(38, FLOOR, 38, 38, FLOOR + 3, 44, BlockId.Stone);
    w.fill(44, FLOOR, 38, 44, FLOOR + 3, 44, BlockId.Stone);
    const start = cell(4, FLOOR, 4), goal = cell(41, FLOOR, 41);
    const capped = findPath(w, start, goal, { maxExpansions: 300 });
    expect(capped.reachable).toBe(false);
    expect(capped.exhausted).toBe(false);
    expect(capped.expansions).toBe(300);
    expect(capped.cells[0]).toEqual(start);
    expect(capped.cells.length).toBeGreaterThan(5);
    expectLegal(w, capped);
    const end = capped.cells[capped.cells.length - 1];
    const d = (c: Cell) => Math.hypot(c.x - goal.x, c.z - goal.z);
    expect(d(end)).toBeLessThan(d(start) * 0.6);

    // Without the cap the whole (small) map is explored and the search reports it ran dry.
    const full = findPath(w, start, goal);
    expect(full.reachable).toBe(false);
    expect(full.exhausted).toBe(true);
    expect(full.expansions).toBeLessThan(48 * 48);
    const fullEnd = full.cells[full.cells.length - 1];
    expect(d(fullEnd)).toBeLessThan(6);
  });
});

describe('PathService', () => {
  it('answers requests FIFO, time-sliced, and can cancel', () => {
    const w = flatWorld();
    const svc = new PathService(w, { expansionsPerUpdate: 40 });
    const order: string[] = [];
    let aResult: PathResult | null = null;
    svc.request(cell(2, FLOOR, 2), cell(45, FLOOR, 45), (r) => { order.push('a'); aResult = r; });
    const b = svc.request(cell(2, FLOOR, 2), cell(45, FLOOR, 2), () => order.push('b'));
    svc.request(cell(2, FLOOR, 2), cell(2, FLOOR, 45), () => order.push('c'));
    expect(order).toEqual([]); // never synchronous
    expect(svc.pending).toBe(3);
    svc.cancel(b);
    svc.update();
    expect(order).toEqual([]); // 40 expansions are not enough for the first route
    let guard = 0;
    while (svc.pending > 0 && guard++ < 1000) svc.update();
    expect(order).toEqual(['a', 'c']);
    expect(aResult!.reachable).toBe(true);
    expect(guard).toBeGreaterThan(1);
    svc.dispose();
  });

  it('real-time mode works through the queue within a millisecond budget', () => {
    const w = flatWorld();
    const svc = new PathService(w);
    const got: PathResult[] = [];
    for (let i = 0; i < 6; i++) svc.request(cell(2, FLOOR, 2 + i), cell(45, FLOOR, 45 - i), (r) => got.push(r));
    let guard = 0;
    while (svc.pending > 0 && guard++ < 10000) svc.update(0.25);
    expect(got.length).toBe(6);
    for (const r of got) expect(r.reachable).toBe(true);
    // flush() drains everything at once.
    svc.request(cell(2, FLOOR, 2), cell(30, FLOOR, 9), (r) => got.push(r), { cache: false });
    svc.flush();
    expect(got.length).toBe(7);
    expect(svc.pending).toBe(0);
    svc.dispose();
  });

  it('pathStillValid and columnStamp follow voxel changes', () => {
    const w = flatWorld();
    const svc = new PathService(w);
    const start = cell(4, FLOOR, 8), goal = cell(40, FLOOR, 8);
    const r = svc.solveSync(start, goal);
    expect(r.reachable).toBe(true);
    expect(svc.pathStillValid(r.cells)).toBe(true);
    expect(svc.solveSync(start, goal)).toBe(r); // cached

    const mid = r.cells[Math.floor(r.cells.length / 2)];
    const stampMid = svc.columnStamp(mid.x, mid.z);
    const stampFar = svc.columnStamp(mid.x, 40);
    w.setBlock(mid.x, mid.y, mid.z, BlockId.Stone); // a block lands on the path
    expect(svc.columnStamp(mid.x, mid.z)).not.toBe(stampMid);
    expect(svc.columnStamp(mid.x, 40)).toBe(stampFar);
    expect(svc.pathStillValid(r.cells)).toBe(false);
    const index = r.cells.indexOf(mid);
    expect(svc.pathStillValid(r.cells, index + 1)).toBe(true); // the part already walked is ignored
    const again = svc.solveSync(start, goal);
    expect(again).not.toBe(r); // cache entry was dropped
    expect(again.reachable).toBe(true);
    expect(svc.pathStillValid(again.cells)).toBe(true);

    // The floor under a path cell disappears.
    const c = again.cells[3];
    w.setBlock(c.x, c.y - 1, c.z, BlockId.Air);
    expect(svc.pathStillValid(again.cells)).toBe(false);

    // restore() bypasses listeners; the service notices the revision bump by itself.
    const snap = w.snapshot();
    const fresh = svc.solveSync(start, goal);
    const before = svc.columnStamp(20, 8);
    w.restore(snap);
    expect(svc.columnStamp(20, 8)).not.toBe(before);
    expect(svc.solveSync(start, goal)).not.toBe(fresh);
    const s2 = svc.columnStamp(20, 8);
    svc.invalidateAll();
    expect(svc.columnStamp(20, 8)).not.toBe(s2);
    svc.dispose();
  });
});

// ---------------------------------------------------------------------------- NpcBody

function makeBody(tw: ReturnType<typeof buildTestWorld>, at: Cell): { paths: PathService; body: NpcBody } {
  const paths = new PathService(tw.world, { expansionsPerUpdate: 4000 });
  const body = new NpcBody(tw.world, paths);
  body.placeAt(at);
  return { paths, body };
}

/** Dig a vertical shaft column (everything from `top` down to `bottom`). */
function digColumn(world: VoxelWorld, x: number, z: number, top: number, bottom: number): void {
  for (let y = top; y >= bottom; y--) world.setBlock(x, y, z, BlockId.Air);
}

describe('Pathfinder on the chunk-backed world', () => {
  /**
   * Every ordered pair of the named points: 156 routes across the region. The counts were
   * recorded on the flat-array world before the chunk store replaced it, so a change in either
   * means the search no longer sees the same world (or the map itself changed: re-record then).
   * Re-recorded for the spatial standard pass, which grew Emerald Hollow's buildings (was 21363 / 9182).
   * Re-recorded for loose props: six of them (a table, crates, barrels) stand as Barrier voxels in the
   * inn, forge and barn, so a few searches skip those cells; the routes are as long as before (was 21690 / 9179).
   * Re-recorded for M2's kickable props: three wine jars in the inn and two crates by the notice board are
   * five more Barrier voxels (listed in `tests/worldGolden.test.ts`); the routes are as long as before (was 21665 / 9179).
   */
  const ROUTE_EXPANSIONS = 21662, ROUTE_CELLS = 9179;

  it('searches the same cells as on a flat array and is not slower in kind', () => {
    const tw = buildTestWorld();
    const flat = new FlatVoxelWorld(tw.world.sizeX, tw.world.sizeY, tw.world.sizeZ);
    flat.data.set(tw.world.snapshot());
    const names = Object.keys(tw.points) as PointName[];
    const run = (world: VoxelWorld): { expansions: number; cells: number; ms: number; routes: string } => {
      let best = Infinity, expansions = 0, cells = 0, routes = '';
      for (let rep = 0; rep < 5; rep++) {
        expansions = 0; cells = 0; routes = '';
        const t0 = performance.now();
        for (const a of names) for (const b of names) {
          if (a === b) continue;
          const r = findPath(world, tw.points[a], tw.points[b], { maxExpansions: 120000 });
          expansions += r.expansions;
          cells += r.cells.length;
          if (rep === 0) routes += r.cells.map((c) => `${c.x},${c.y},${c.z}`).join(' ') + '\n';
        }
        best = Math.min(best, performance.now() - t0);
        if (rep === 0) run.routes = routes;
      }
      return { expansions, cells, ms: best, routes: run.routes };
    };
    run.routes = '';
    const chunked = run(tw.world);
    const oracle = run(flat as unknown as VoxelWorld);
    expect(chunked.expansions).toBe(ROUTE_EXPANSIONS);
    expect(chunked.cells).toBe(ROUTE_CELLS);
    expect(oracle.expansions).toBe(ROUTE_EXPANSIONS);
    expect(oracle.cells).toBe(ROUTE_CELLS);
    expect(chunked.routes).toBe(oracle.routes); // cell for cell
    if (BENCH) console.log(`[pathfinder bench] 156 routes: chunked ${chunked.ms.toFixed(1)} ms, flat ${oracle.ms.toFixed(1)} ms`);
    // Time, loosely. Measured best-of-7 on an idle 4-core box: 15.6-17.0 ms on the flat array
    // before the chunk store, 17-19 ms after (two chunk lookups per neighbour instead of one
    // array read). The bound is five times that: it lets a loaded CI machine through and still
    // catches a change in kind, such as a thaw or an allocation per read.
    expect(chunked.ms).toBeLessThan(90);
  });
});

describe('NpcBody on the town', () => {
  it('the named points are standable and mutually reachable', () => {
    const tw = buildTestWorld();
    const names = Object.keys(tw.points) as PointName[];
    for (const n of names) {
      const p = tw.points[n];
      expect(isStandable(tw.world, p.x, p.y, p.z), n).toBe(true);
    }
    const bench: string[] = [];
    for (const n of names) {
      if (n === 'plaza') continue;
      const t0 = performance.now();
      const r = findPath(tw.world, tw.points.plaza, tw.points[n]);
      const ms = performance.now() - t0;
      bench.push(`plaza -> ${n}: ${r.cells.length} cells, ${r.expansions} expansions, ${ms.toFixed(2)} ms`);
      expect(r.reachable, n).toBe(true);
      expect(r.expansions).toBeLessThan(12000);
      for (let i = 1; i < r.cells.length; i++) expect(moveLegal(tw.world, r.cells[i - 1], r.cells[i])).toBe(true);
    }
    if (BENCH) {
      // Warm numbers: long routes, a capped unreachable search, and a big synthetic maze.
      const pairs: [PointName, PointName][] = [['southGate', 'pavilionDoorway'], ['shrinePath', 'eastStreet'], ['innFront', 'southGate']];
      for (const [a, b] of pairs) {
        let r = findPath(tw.world, tw.points[a], tw.points[b]);
        const t0 = performance.now();
        for (let i = 0; i < 20; i++) r = findPath(tw.world, tw.points[a], tw.points[b]);
        const ms = (performance.now() - t0) / 20;
        bench.push(`${a} -> ${b}: ${r.cells.length} cells, ${r.expansions} expansions, ${ms.toFixed(3)} ms warm (${Math.round(r.expansions / ms)} exp/ms)`);
      }
      const g = tw.points.plaza;
      for (let dz = -3; dz <= 3; dz++)
        for (let dx = -3; dx <= 3; dx++) if (Math.max(Math.abs(dx), Math.abs(dz)) >= 2) digColumn(tw.world, g.x + dx, g.z + dz, g.y + 4, g.y - 6);
      let r = findPath(tw.world, tw.points.southGate, g);
      let t0 = performance.now();
      for (let i = 0; i < 10; i++) r = findPath(tw.world, tw.points.southGate, g);
      let ms = (performance.now() - t0) / 10;
      bench.push(`unreachable (moated plaza), cap 12000: ${r.expansions} expansions, exhausted=${r.exhausted}, ${ms.toFixed(2)} ms (${Math.round(r.expansions / ms)} exp/ms)`);

      const big = new VoxelWorld(256, 32, 256);
      big.fill(0, 0, 0, 255, FLOOR - 1, 255, BlockId.Stone);
      const rnd = lcg(99);
      for (let i = 0; i < 9000; i++) {
        const x = 2 + Math.floor(rnd() * 252), z = 2 + Math.floor(rnd() * 252);
        if ((x < 6 && z < 6) || (x > 249 && z > 249)) continue;
        big.fill(x, FLOOR, z, x, FLOOR + (rnd() < 0.5 ? 0 : 1), z, BlockId.Stone);
      }
      for (let z = 20; z < 236; z++) big.fill(128, FLOOR, z, 128, FLOOR + 2, z, BlockId.Stone); // a long wall to walk around
      r = findPath(big, cell(3, FLOOR, 3), cell(252, FLOOR, 252));
      t0 = performance.now();
      for (let i = 0; i < 10; i++) r = findPath(big, cell(3, FLOOR, 3), cell(252, FLOOR, 252));
      ms = (performance.now() - t0) / 10;
      bench.push(`256 maze corner to corner: reachable=${r.reachable}, ${r.cells.length} cells, ${r.expansions} expansions, ${ms.toFixed(2)} ms (${Math.round(r.expansions / ms)} exp/ms)`);
      r = findPath(big, cell(3, FLOOR, 128), cell(252, FLOOR, 128));
      t0 = performance.now();
      for (let i = 0; i < 10; i++) r = findPath(big, cell(3, FLOOR, 128), cell(252, FLOOR, 128));
      ms = (performance.now() - t0) / 10;
      bench.push(`256 maze around the wall: reachable=${r.reachable}, ${r.cells.length} cells, ${r.expansions} expansions, ${ms.toFixed(2)} ms (${Math.round(r.expansions / ms)} exp/ms)`);
      console.log(bench.join('\n'));
    }
  });

  it('walks a long route, through a doorway, and arrives', () => {
    const tw = buildTestWorld();
    const { paths, body } = makeBody(tw, tw.points.southGate);
    body.setGoal(tw.points.pavilionDoorway);
    expect(body.state).toBe('moving');
    const run = simulate(paths, body, 90, (ev) => hasEvent(ev, 'arrived'), () => {
      expect(bodyClear(tw.world, body)).toBe(true);
    });
    expect(run.done).toBe(true);
    expect(body.state).toBe('idle');
    expect(body.cell()).toEqual(tw.points.pavilionDoorway);
    expect(body.stats.hops + body.stats.teleports).toBe(0);
    expect(hasEvent(run.events, 'blocked')).toBe(false);
  });

  it('a crater on the route makes it replan and still arrive', () => {
    const tw = buildTestWorld();
    const { paths, body } = makeBody(tw, tw.points.plaza);
    const goal = tw.points.pavilionFront;
    body.setGoal(goal);
    simulate(paths, body, 1.5);
    // Blast the route two thirds of the way along what is left.
    const route = paths.solveSync(body.cell(), goal);
    expect(route.reachable).toBe(true);
    const hit = route.cells[Math.floor(route.cells.length * 0.5)];
    const removed = tw.world.carveSphere(hit.x + 0.5, hit.y - 0.5, hit.z + 0.5, 4);
    expect(removed.length).toBeGreaterThan(50);
    expect(paths.pathStillValid(route.cells)).toBe(false);

    const run = simulate(paths, body, 90, (ev) => hasEvent(ev, 'arrived'), () => {
      expect(bodyClear(tw.world, body)).toBe(true);
    });
    expect(run.done).toBe(true);
    expect(body.cell()).toEqual(goal);
    expect(body.stats.teleports).toBe(0);
  });

  it('a moat around the destination blocks it until the way is repaired', () => {
    const tw = buildTestWorld();
    const { world, prefabs } = tw;
    const goal = tw.points.plaza;
    const { paths, body } = makeBody(tw, tw.points.westStreet);
    // Ring trench, 3 wide and 6 deep, around the goal.
    for (let dz = -6; dz <= 6; dz++)
      for (let dx = -6; dx <= 6; dx++) {
        const ring = Math.max(Math.abs(dx), Math.abs(dz));
        if (ring >= 4) digColumn(world, goal.x + dx, goal.z + dz, goal.y + 6, goal.y - 6);
      }
    expect(findPath(world, body.cell(), goal).reachable).toBe(false);

    body.setGoal(goal);
    const first = simulate(paths, body, 60, (ev) => hasEvent(ev, 'blocked'), () => {
      expect(bodyClear(world, body)).toBe(true);
    });
    expect(first.done).toBe(true);
    const blocked = first.events.find((e) => e.type === 'blocked') as Extract<BodyEvent, { type: 'blocked' }>;
    expect(blocked.goal).toEqual(goal);
    expect(blocked.trapped).toBe(false);
    expect(body.state).toBe('waiting');
    // It walked the partial path: it is standing near the moat, not where it started.
    expect(Math.hypot(body.position.x - goal.x, body.position.z - goal.z)).toBeLessThan(12);

    // A builder repairs from the body's side, a few voxels at a time.
    let repaired = 0;
    let nextRepair = 0;
    const run = simulate(paths, body, 120, (ev) => hasEvent(ev, 'arrived'), (t) => {
      expect(bodyClear(world, body)).toBe(true);
      if (t >= nextRepair) {
        nextRepair = t + 0.25;
        const p = body.position;
        repaired += prefabs.repairNear(p.x, p.y, p.z, 10, 12, {
          minX: p.x - NPC_RADIUS, minY: p.y, minZ: p.z - NPC_RADIUS,
          maxX: p.x + NPC_RADIUS, maxY: p.y + NPC_HEIGHT, maxZ: p.z + NPC_RADIUS,
        }).length;
      }
    });
    expect(repaired).toBeGreaterThan(0);
    expect(run.done).toBe(true);
    expect(body.cell()).toEqual(goal);
    expect(body.stats.teleports + body.stats.hops).toBe(0); // it walked over the repaired ground
  });

  it('ground blasted from under a walking body: it hops out of the pit and arrives', () => {
    const tw = buildTestWorld();
    const { world } = tw;
    const { paths, body } = makeBody(tw, tw.points.eastStreet);
    const goal = tw.points.plaza;
    body.setGoal(goal);
    simulate(paths, body, 1.5);
    const c = body.cell();
    // A 3 x 3 shaft, 5 deep, straight under its feet.
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) digColumn(world, c.x + dx, c.z + dz, c.y + 3, c.y - 5);

    let lowest = Infinity;
    let hopAt = -1;
    const run = simulate(
      paths, body, 90,
      (ev, t) => {
        if (hopAt < 0 && ev.some((e) => e.type === 'unstuck' && (e.kind === 'hop' || e.kind === 'teleport'))) hopAt = t;
        return hasEvent(ev, 'arrived');
      },
      () => {
        expect(bodyClear(world, body)).toBe(true);
        lowest = Math.min(lowest, body.position.y);
      },
    );
    expect(lowest).toBeLessThanOrEqual(c.y - 4); // it really fell (>= 4 deep)
    expect(hasEvent(run.events, 'fell')).toBe(true);
    expect(hopAt).toBeGreaterThan(0);
    expect(hopAt).toBeLessThan(9); // ~1 s fall + 6 s watchdog
    expect(run.done).toBe(true);
    expect(body.cell()).toEqual(goal);
    expect(body.stats.hops + body.stats.teleports).toBe(1);
  });

  it('Chief in the doorway: entombed around, free within 6 s + one hop', () => {
    const tw = buildTestWorld();
    const { world } = tw;
    const door = tw.points.pavilionDoorway;
    const { paths, body } = makeBody(tw, door);
    simulate(paths, body, 0.5);
    // Stone all around and over the body, leaving only its own two cells.
    for (let dy = 0; dy <= 2; dy++)
      for (let dz = -1; dz <= 1; dz++)
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dz === 0 && dy < 2) continue;
          world.setBlock(door.x + dx, door.y + dy, door.z + dz, BlockId.Stone);
        }
    body.setGoal(tw.points.plaza, { fallback: [tw.points.pavilionFront] });
    let hopAt = -1;
    const run = simulate(
      paths, body, 90,
      (ev, t) => {
        if (hopAt < 0 && ev.some((e) => e.type === 'unstuck' && (e.kind === 'hop' || e.kind === 'teleport'))) hopAt = t;
        return hasEvent(ev, 'arrived');
      },
      () => expect(bodyClear(world, body)).toBe(true),
    );
    const blocked = run.events.find((e) => e.type === 'blocked') as Extract<BodyEvent, { type: 'blocked' }> | undefined;
    expect(blocked?.trapped).toBe(true);
    expect(hopAt).toBeGreaterThan(0);
    expect(hopAt).toBeLessThanOrEqual(7);
    expect(run.done).toBe(true);
    expect(body.cell()).toEqual(tw.points.plaza);
    expect(body.stats.hops + body.stats.teleports).toBe(1);
  });

  it('Chief in the doorway: its own cells filled too, it rises out and reaches the plaza', () => {
    const tw = buildTestWorld();
    const { world } = tw;
    const door = tw.points.pavilionDoorway;
    const { paths, body } = makeBody(tw, door);
    body.setGoal(tw.points.plaza, { fallback: [tw.points.pavilionFront] });
    simulate(paths, body, 0.2);
    const c = body.cell();
    for (let dy = 0; dy <= 2; dy++)
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) world.setBlock(c.x + dx, c.y + dy, c.z + dz, BlockId.Stone);
    expect(bodyClear(world, body)).toBe(false); // entombed right now

    let freeAt = -1;
    const run = simulate(paths, body, 90, (ev) => hasEvent(ev, 'arrived'), (t) => {
      // One update is enough to be out of the stone, and it never goes back in.
      expect(bodyClear(world, body)).toBe(true);
      if (freeAt < 0) freeAt = t;
    });
    expect(freeAt).toBeLessThanOrEqual(DT + 1e-9);
    expect(run.done).toBe(true);
    expect(run.t).toBeLessThan(60);
    expect(body.cell()).toEqual(tw.points.plaza);
    expect(body.stats.hops + body.stats.teleports).toBeLessThanOrEqual(1);
  });

  it('stuck watchdog: 1.5 s replan, 3 s sidestep, 6 s hop along the path', () => {
    const tw = buildTestWorld();
    const { paths, body } = makeBody(tw, tw.points.southGate);
    simulate(paths, body, 0.3);
    const startCell = body.cell();
    body.speedScale = 0; // feet glued to the ground: the path is fine, the body makes no progress
    body.setGoal(tw.points.plaza);
    const seen: { kind: string; t: number }[] = [];
    simulate(paths, body, 7, (ev, t) => {
      for (const e of ev) if (e.type === 'unstuck') seen.push({ kind: e.kind, t });
      return false;
    }, () => expect(bodyClear(tw.world, body)).toBe(true));
    expect(seen.map((s) => s.kind)).toEqual(['replan', 'sidestep', 'hop']);
    expect(seen[0].t).toBeGreaterThanOrEqual(1.5);
    expect(seen[0].t).toBeLessThan(2.2);
    expect(seen[1].t).toBeGreaterThanOrEqual(3);
    expect(seen[1].t).toBeLessThan(3.8);
    expect(seen[2].t).toBeGreaterThanOrEqual(6);
    expect(seen[2].t).toBeLessThan(7);
    expect(body.cell()).not.toEqual(startCell); // the hop moved it along the path
    expect(hasEvent(body.drainEvents(), 'blocked')).toBe(false);
    body.speedScale = 1;
    const run = simulate(paths, body, 60, (ev) => hasEvent(ev, 'arrived'));
    expect(run.done).toBe(true);
    expect(body.cell()).toEqual(tw.points.plaza);
  });

  it('hopTo is instant off-screen and a 0.4 s arc on-screen; impulse knocks it back', () => {
    const tw = buildTestWorld();
    const { paths, body } = makeBody(tw, tw.points.plaza);
    simulate(paths, body, 0.3);
    body.visible = false;
    body.hopTo(tw.points.westStreet);
    expect(body.hopping).toBe(false);
    expect(body.cell()).toEqual(tw.points.westStreet);

    body.visible = true;
    const from = { ...body.position };
    body.hopTo(tw.points.eastStreet);
    expect(body.hopping).toBe(true);
    expect(body.cell()).toEqual(tw.points.eastStreet); // the physical body is already there
    expect(body.renderPosition.x).toBeCloseTo(from.x, 5); // the drawn body starts where it was
    simulate(paths, body, 0.2);
    expect(body.hopping).toBe(true);
    expect(body.renderPosition.y).toBeGreaterThan(Math.max(from.y, body.position.y)); // mid-arc
    simulate(paths, body, 0.3);
    expect(body.hopping).toBe(false);
    expect(body.renderPosition).toBe(body.position);

    const x0 = body.position.x;
    body.impulse(6, 5, 0);
    let top = body.position.y;
    simulate(paths, body, 1.5, undefined, () => {
      expect(bodyClear(tw.world, body)).toBe(true);
      top = Math.max(top, body.position.y);
    });
    expect(top).toBeGreaterThan(tw.points.eastStreet.y + 0.2);
    expect(Math.abs(body.position.x - x0)).toBeGreaterThan(0.3);
    expect(body.onGround).toBe(true);
  });

  interface FuzzTally {
    arrived: number; forced: number; blockedEvents: number; hops: number; teleports: number;
    replans: number; sidesteps: number; falls: number; liveBlasts: number; liveRepairs: number; simSeconds: number;
  }

  /**
   * 200 seeded rocket blasts, then 8 bodies walk 4-leg routes between the named points.
   * With `live`, rockets keep landing on / next to the walkers and a careless builder keeps
   * re-placing voxels on top of them while they walk.
   * After EVERY update of EVERY body its box must be clear of solids and inside the map.
   */
  function runFuzz(seed: number, live: boolean): FuzzTally {
    const tw = buildTestWorld();
    const { world, prefabs } = tw;
    const rnd = lcg(seed);
    for (let i = 0; i < 200; i++) {
      const x = tw.area.x0 + Math.floor(rnd() * (tw.area.x1 - tw.area.x0));
      const z = tw.area.z0 + Math.floor(rnd() * (tw.area.z1 - tw.area.z0));
      world.carveSphere(x + 0.5, world.surfaceY(x, z) - 0.5, z + 0.5, 3 + rnd() * 1.5);
    }
    const paths = new PathService(world, { expansionsPerUpdate: live ? 500 : 6000 });
    const names = Object.keys(tw.points) as PointName[];
    const LEGS = 4;
    const DEADLINE = 120;
    interface Walker { body: NpcBody; route: PointName[]; leg: number; legTime: number; done: boolean }
    const walkers: Walker[] = [];
    for (let i = 0; i < 8; i++) {
      const body = new NpcBody(world, paths);
      body.visible = i % 2 === 0;
      const start = names[Math.floor(rnd() * names.length)];
      const s = tw.points[start];
      body.placeAt(nearestStandable(world, s.x, world.surfaceY(s.x, s.z), s.z, 8) ?? s);
      const route: PointName[] = [];
      let prev = start;
      for (let l = 0; l < LEGS; l++) {
        let n = prev;
        while (n === prev) n = names[Math.floor(rnd() * names.length)];
        route.push(n);
        prev = n;
      }
      walkers.push({ body, route, leg: -1, legTime: 0, done: false });
    }
    const tally: FuzzTally = {
      arrived: 0, forced: 0, blockedEvents: 0, hops: 0, teleports: 0, replans: 0, sidesteps: 0, falls: 0,
      liveBlasts: 0, liveRepairs: 0, simSeconds: 0,
    };
    const startLeg = (w: Walker): void => {
      w.leg++;
      w.legTime = 0;
      if (w.leg >= w.route.length) {
        w.done = true;
        return;
      }
      w.body.setGoal(tw.points[w.route[w.leg]], { fallback: [tw.points.plaza] });
    };
    for (const w of walkers) startLeg(w);

    const maxSteps = Math.ceil((LEGS * (DEADLINE + 5)) / DT);
    let steps = 0;
    let nextChaos = 1;
    while (walkers.some((w) => !w.done) && steps++ < maxSteps) {
      const t = steps * DT;
      if (live && t >= nextChaos && tally.liveBlasts < 150) {
        nextChaos = t + 0.4 + rnd() * 0.8;
        const w = walkers[Math.floor(rnd() * walkers.length)];
        const p = w.body.position;
        if (rnd() < 0.7) {
          // A rocket at (or a few cells from) its feet; sometimes a second one deeper down.
          const bx = p.x + (rnd() - 0.5) * 8, bz = p.z + (rnd() - 0.5) * 8;
          const r = 3 + rnd() * 1.5;
          world.carveSphere(bx, p.y - 0.5, bz, r);
          if (rnd() < 0.4) world.carveSphere(bx, p.y - 3.5, bz, r);
          tally.liveBlasts++;
        } else {
          // A builder who does not look where the villager is standing.
          tally.liveRepairs += prefabs.repairNear(p.x, p.y, p.z, 5, 60).length;
        }
      }
      paths.update();
      for (const w of walkers) {
        if (w.done) continue;
        w.body.update(DT);
        if (!bodyClear(world, w.body)) {
          const p = w.body.position;
          throw new Error(`seed ${seed}: body in a solid / out of bounds at ${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)} (leg to ${w.route[w.leg]}, t=${t.toFixed(2)})`);
        }
        w.legTime += DT;
        let arrived = false;
        for (const e of w.body.drainEvents()) {
          if (e.type === 'arrived') arrived = true;
          else if (e.type === 'blocked') tally.blockedEvents++;
        }
        if (arrived) {
          tally.arrived++;
          startLeg(w);
        } else if (w.legTime >= DEADLINE) {
          // The sim's travel deadline: force-place it and move on.
          const g = tw.points[w.route[w.leg]];
          w.body.setGoal(null);
          w.body.hopTo(nearestStandable(world, g.x, g.y, g.z, 8) ?? tw.points.plaza);
          if (!bodyClear(world, w.body)) throw new Error(`seed ${seed}: forced hop left the body in a solid`);
          tally.forced++;
          startLeg(w);
        }
      }
    }
    for (const w of walkers) {
      expect(w.done).toBe(true);
      const s = w.body.stats;
      tally.hops += s.hops;
      tally.teleports += s.teleports;
      tally.replans += s.replans;
      tally.sidesteps += s.sidesteps;
      tally.falls += s.falls;
    }
    tally.simSeconds = Math.round(steps * DT);
    expect(tally.arrived + tally.forced).toBe(8 * LEGS);
    paths.dispose();
    return tally;
  }

  it('fuzz: 200 rocket blasts, 8 bodies walking multi-leg routes, never inside a solid', () => {
    const tally = runFuzz(20261229, false);
    if (BENCH) console.log('fuzz (static craters)', JSON.stringify(tally));
    // The town is cratered but still walkable: most legs must finish on foot.
    expect(tally.arrived).toBeGreaterThanOrEqual(8 * 4 * 0.75);
  });

  it('fuzz: rockets and careless repairs keep landing on the walkers', () => {
    const extra = Number((globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.PATH_FUZZ_SEEDS ?? 0);
    const seeds = [7, 1234567];
    for (let i = 0; i < extra; i++) seeds.push(1000 + i * 7919);
    const total = { arrived: 0, forced: 0, hops: 0, teleports: 0, falls: 0, blockedEvents: 0 };
    for (const seed of seeds) {
      const tally = runFuzz(seed, true);
      if (BENCH && extra === 0) console.log(`fuzz (live, seed ${seed})`, JSON.stringify(tally));
      total.arrived += tally.arrived;
      total.forced += tally.forced;
      total.hops += tally.hops;
      total.teleports += tally.teleports;
      total.falls += tally.falls;
      total.blockedEvents += tally.blockedEvents;
    }
    if (BENCH) console.log(`fuzz (live, ${seeds.length} seeds) total`, JSON.stringify(total));
    expect(total.arrived).toBeGreaterThanOrEqual(seeds.length * 32 * 0.5);
  });
});

// ---------------------------------------------------------------------------- Rule C: combat agility

describe('NpcBody: combat agility on torn-up ground (Rule C)', () => {
  const ROCKET = 4.2; // DEFAULT_TUNING.rocketBlastRadius

  /** 64 x 32 x 32 arena with a flat stone floor 8 deep (feet y = 8), so craters have room to bite. */
  function arena(): VoxelWorld {
    const w = new VoxelWorld(64, 32, 32);
    w.fill(0, 0, 0, 63, 7, 31, BlockId.Stone);
    return w;
  }
  const G = 8;

  function agileBody(world: VoxelWorld, at: Cell, agile = true): { paths: PathService; body: NpcBody } {
    const paths = new PathService(world, { expansionsPerUpdate: 4000 });
    const body = new NpcBody(world, paths);
    body.agile = agile;
    body.placeAt(at);
    return { paths, body };
  }

  /** A rocket hit on the floor at (x, z): the crater the Qi Rocket really leaves. */
  const rocket = (w: VoxelWorld, x: number, z: number, r = ROCKET) => w.carveSphere(x + 0.5, G - 0.08, z + 0.5, r);

  /**
   * A guard chasing a (standing) target, exactly as `Guards.ts` drives it. Returns when he was in
   * spear reach, the longest he went without making ground, and how many hops he took.
   */
  function guardChase(world: VoxelWorld, paths: PathService, body: NpcBody, target: Cell, seconds: number, agile = true) {
    const brain = new GuardBrain(), st = createPursuit();
    const s: GuardSense = { dt: DT, mode: 'hostile', dist: 0, dy: 0, visible: true, airborne: false, onGround: true };
    const tp = { x: target.x + 0.5, y: target.y, z: target.z + 0.5 };
    let best = Infinity, sinceBest = 0, worstStall = 0, reached = -1;
    for (let i = 0; i < Math.ceil(seconds / DT) && reached < 0; i++) {
      paths.update();
      chaseStep(world, body, brain, st, tp, { mode: 'hostile', dt: DT, airborne: false, slot: 0 }, s);
      if (!agile) body.agile = false;
      body.update(DT);
      expect(bodyClear(world, body)).toBe(true);
      const p = body.position;
      const d = Math.hypot(p.x - tp.x, p.z - tp.z);
      if (d < best - 0.3) {
        best = d;
        sinceBest = 0;
      } else sinceBest += DT;
      worstStall = Math.max(worstStall, sinceBest);
      if (d <= GUARD.thrustReach + 0.5 && Math.abs(p.y - tp.y) <= 1.6) reached = (i + 1) * DT;
    }
    return { reached, worstStall, hops: body.stats.combatHops, leaps: st.leaps };
  }

  it('hops straight out of a 2-deep pit instead of waiting for the 6 s failsafe', () => {
    const w = arena();
    // A 3 x 3 pit, 2 deep: walls too high to step out of.
    w.fill(20, G - 2, 14, 22, G - 1, 16, BlockId.Air);
    const { paths, body } = agileBody(w, cell(21, G - 2, 15));
    const goal = cell(40, G, 15);
    expect(paths.solveSync(body.cell(), goal).reachable).toBe(false);
    body.setGoal(goal);
    const run = simulate(paths, body, 20, (ev) => hasEvent(ev, 'arrived'), () => expect(bodyClear(w, body)).toBe(true));
    expect(run.done).toBe(true);
    // 19 cells at 4 /s is ~5 s of walking: the pit cost him a hop, not a 6 s stall.
    expect(run.t).toBeLessThan(7.5);
    expect(body.stats.combatHops).toBeGreaterThanOrEqual(1);
    expect(body.stats.teleports).toBe(0);

    // A villager (not agile) in the same pit still waits for the old failsafe.
    const slow = agileBody(w, cell(21, G - 2, 15), false);
    slow.body.setGoal(goal);
    const slowRun = simulate(slow.paths, slow.body, 20, (ev) => hasEvent(ev, 'arrived'));
    expect(slow.body.stats.combatHops).toBe(0);
    expect(slowRun.t).toBeGreaterThan(run.t + 4);
  });

  it('clears a 2-voxel gap (and a 1-voxel one) that cannot be walked around', () => {
    for (const gap of [1, 2]) {
      const w = arena();
      // A trench right across the arena, wall to wall, far too deep to climb out of.
      w.fill(30, 1, 0, 30 + gap - 1, G - 1, 31, BlockId.Air);
      const { paths, body } = agileBody(w, cell(20, G, 15));
      const goal = cell(42, G, 15);
      expect(paths.solveSync(body.cell(), goal).reachable, `gap ${gap}`).toBe(false);
      body.setGoal(goal);
      const run = simulate(paths, body, 20, (ev) => hasEvent(ev, 'arrived'), () => {
        expect(bodyClear(w, body)).toBe(true);
        expect(body.position.y, `gap ${gap}: never falls in`).toBeGreaterThanOrEqual(G - 0.01);
      });
      expect(run.done, `gap ${gap}`).toBe(true);
      expect(run.t, `gap ${gap}`).toBeLessThan(8);
      expect(body.stats.combatHops, `gap ${gap}`).toBe(1);
    }
    expect(AGILE_HOP_REACH).toBeGreaterThanOrEqual(3.5); // a 2-voxel gap is 3 cells centre to centre
    // Too wide (5 voxels): he does not try, and waits at the lip like anyone else.
    const w = arena();
    w.fill(30, 1, 0, 34, G - 1, 31, BlockId.Air);
    const { paths, body } = agileBody(w, cell(20, G, 15));
    body.setGoal(cell(42, G, 15));
    // (5 s: before the 6 s anti-stuck failsafe, which is every body's last resort.)
    const run = simulate(paths, body, 5, (ev) => hasEvent(ev, 'arrived'));
    expect(run.done).toBe(false);
    expect(body.stats.combatHops).toBe(0);
    expect(body.position.x).toBeLessThan(30);
  });

  it('never hops through a wall: a blocked arc is refused', () => {
    const w = arena();
    w.fill(30, 1, 0, 31, G - 1, 31, BlockId.Air); // the 2-voxel trench again...
    w.fill(32, G, 0, 32, G + 6, 31, BlockId.Stone); // ...with a wall along its far side
    const { paths, body } = agileBody(w, cell(20, G, 15));
    body.setGoal(cell(42, G, 15));
    simulate(paths, body, 5, undefined, () => expect(bodyClear(w, body)).toBe(true));
    expect(body.stats.combatHops).toBe(0);
    expect(body.position.x).toBeLessThan(30);
  });

  it('(b) a chasing guard crosses a rocket crater without stalling', () => {
    const w = arena();
    // One Qi Rocket crater square on the line between guard and target.
    expect(rocket(w, 30, 15).length).toBeGreaterThan(80);
    const { paths, body } = agileBody(w, cell(12, G, 15));
    const target = cell(48, G, 15);
    const run = guardChase(w, paths, body, target, 12);
    expect(run.reached).toBeGreaterThan(0);
    // 36 voxels at a guard's sprint (7.6 /s) is under 5 s; the crater may cost a moment, no more.
    expect(run.reached).toBeLessThan(7);
    expect(run.worstStall).toBeLessThan(1.2);
  });

  it('a strip of ground torn up by rockets from wall to wall: the guard hops through, a plain walker is stuck', () => {
    const build = () => {
      const w = arena();
      // Overlapping craters across the whole width, two rows deep: there is no way around.
      for (let z = 2; z < 32; z += 5) rocket(w, 28, z);
      for (let z = 4; z < 32; z += 5) rocket(w, 34, z);
      return w;
    };
    const w = build();
    const { paths, body } = agileBody(w, cell(10, G, 15));
    const target = cell(52, G, 15);
    const run = guardChase(w, paths, body, target, 15);
    expect(run.reached).toBeGreaterThan(0);
    expect(run.reached).toBeLessThan(10);
    expect(run.worstStall).toBeLessThan(1.5);
    expect(run.hops + run.leaps).toBeGreaterThanOrEqual(1);

    // Control: the same chase with agility (and the leap) switched off stalls in the craters.
    const w2 = build();
    const plain = agileBody(w2, cell(10, G, 15), false);
    const brain = new GuardBrain(), st = createPursuit();
    const s: GuardSense = { dt: DT, mode: 'warned', dist: 0, dy: 0, visible: true, airborne: false, onGround: true };
    const tp = { x: target.x + 0.5, y: target.y, z: target.z + 0.5 };
    let reached = false;
    for (let i = 0; i < Math.ceil(10 / DT); i++) {
      plain.paths.update();
      // 'warned' mode walks at the target but never leaps or strikes: pure legwork.
      chaseStep(w2, plain.body, brain, st, tp, { mode: 'warned', dt: DT, airborne: false, slot: 0 }, s);
      plain.body.agile = false;
      plain.body.update(DT);
      if (Math.hypot(plain.body.position.x - tp.x, plain.body.position.z - tp.z) < 4) reached = true;
    }
    expect(reached).toBe(false);
  });

  it('a goblin-style chaser knocked into a crater climbs straight back out after its target', () => {
    const w = arena();
    rocket(w, 30, 15);
    // Dropped in the bottom of the crater (as a knockback would leave it).
    const floor = nearestStandable(w, 30, G - 4, 15, 3)!;
    expect(floor.y).toBeLessThanOrEqual(G - 2);
    const { paths, body } = agileBody(w, floor);
    const target = cell(44, G, 15);
    // Re-aimed twice a second, like every chaser (this used to reset the watchdog forever).
    let t = 0, arrived = -1;
    for (let i = 0; i < Math.ceil(10 / DT) && arrived < 0; i++, t += DT) {
      if (i % 15 === 0) body.setGoal(target, { arriveRadius: 1 });
      paths.update();
      body.update(DT);
      expect(bodyClear(w, body)).toBe(true);
      if (Math.hypot(body.position.x - 44.5, body.position.z - 15.5) < 1.5 && body.position.y >= G - 0.01) arrived = t;
    }
    expect(arrived).toBeGreaterThan(0);
    expect(arrived).toBeLessThan(6);
  });
});
