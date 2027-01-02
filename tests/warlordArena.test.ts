/** The Jade Warlord's proving ground: flat floor, clear ways, tiers, anchors, light, and repair. */
import { describe, expect, it } from 'vitest';
import { findPath, isStandable } from '../src/npc/Pathfinder';
import { BLOCKS, BLOCK_COUNT, BlockId, EMISSIVE, INDESTRUCTIBLE, SOLID } from '../src/voxel/blocks';
import { meshChunk } from '../src/voxel/ChunkMesher';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { VoxelWorld } from '../src/voxel/VoxelWorld';
import {
  DAIS, FLOOR_EDGE, FLOOR_SPAN, MARGIN_EDGE, MID, PLOT, WARLORD_ARENA as ARENA, WARLORD_GLOW_BUDGET, octagon, stampWarlordArena, warlordArenaAnchors, warlordArenaGlow,
  warlordArenaOriginY, type WarlordArenaAnchors,
} from '../src/voxel/warlordArena';
import { CarveAir, PALETTE_THEME_IDS, ROTATIONS, Unchanged, registerStamp, removeStamp, socketCells, surfaceOriginY, type Rotation } from '../src/voxel/prefabs';

type Cell = { x: number; y: number; z: number };
const TURF = 12, O = 16, TRIANGLES = 20000;
const g = ARENA.grid, a = ARENA.anchors;

/** Level grass, top layer at y = TURF. */
function meadow(): VoxelWorld {
  const w = new VoxelWorld(96, 64, 96);
  w.fillRaw(0, 1, 0, 95, TURF - 1, 95, BlockId.Dirt);
  w.fillRaw(0, TURF, 0, 95, TURF, 95, BlockId.Grass);
  return w;
}
const origin: Cell = { x: O, y: warlordArenaOriginY(TURF + 1), z: O };
const list = (s: WarlordArenaAnchors): [string, Cell][] => [
  ['entrance', s.entrance], ['playerStart', s.playerStart], ['bossSpot', s.bossSpot], ['commandSpot', s.commandSpot], ['lootSpot', s.lootSpot],
  ...s.bannerSpots.map((c, i): [string, Cell] => [`bannerSpots[${i}]`, c]),
];
/** Highest block of a column at or below `from`. */
function deck(x: number, z: number, from = ARENA.dims.y - 1): number {
  let y = from;
  while (y >= 0 && !g.isBlock(x, y, z)) y--;
  return y;
}

describe('warlord proving ground', () => {
  it('is a 55 x 55 surface blueprint', () => {
    expect([ARENA.dims.x, ARENA.dims.z]).toEqual([55, 55]);
    expect([PLOT, MID, FLOOR_SPAN]).toEqual([55, 27, 31]);
    expect(ARENA.placement).toBe('surface');
  });

  it('has a dead-flat octagon 31 across, and a flush margin round it, with nothing in the air over either', () => {
    let floor = 0;
    for (let z = 0; z < PLOT; z++) for (let x = 0; x < PLOT; x++) {
      const o = octagon(x - MID, z - MID);
      if (o > MARGIN_EDGE) continue;
      if (o <= FLOOR_EDGE) floor++;
      expect(SOLID[g.get(x, 0, z)], `floor ${x},${z}`).toBe(1);
      for (let y = 1; y < g.h; y++) if (g.get(x, y, z) !== CarveAir) throw new Error(`${x},${y},${z} is not open sky`);
    }
    for (const t of [-15, 15]) expect(octagon(t, 0) <= FLOOR_EDGE && octagon(0, t) <= FLOOR_EDGE).toBe(true);
    expect(octagon(16, 0)).toBeGreaterThan(FLOOR_EDGE);
    expect(floor).toBeGreaterThan(780);
  });

  it('lays a dragon of jade and bronze into the floor', () => {
    const count = new Map<number, number>();
    for (let z = 0; z < PLOT; z++) for (let x = 0; x < PLOT; x++) if (octagon(x - MID, z - MID) <= FLOOR_EDGE) count.set(g.get(x, 0, z), (count.get(g.get(x, 0, z)) ?? 0) + 1);
    expect(count.get(BlockId.WardedWall)!).toBeGreaterThan(120);
    expect(count.get(BlockId.GoldTrim)!).toBeGreaterThan(80);
  });

  it('steps up evenly, one high and two deep, on the east, west and south', () => {
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1]]) {
      const across = dz ? 5 : 0; // the gate fills the middle of the south side
      const seen: number[] = [];
      for (let d = 17; d <= (dz ? 19 : 25); d++) seen.push(deck(MID + dx * d + across, MID + dz * d, 6));
      expect(seen).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4].slice(0, seen.length));
    }
    // South-east and south-west the same steps run on behind the gate towers.
    for (const s of [-1, 1]) {
      let last = 0;
      for (let d = 12; d <= 17; d++) {
        const y = deck(MID + s * d, MID + d, 7);
        expect(y - last).toBeGreaterThanOrEqual(0);
        expect(y - last).toBeLessThanOrEqual(1);
        last = y;
      }
      expect(last).toBeGreaterThanOrEqual(DAIS);
    }
  });

  it('has a War-Gate at least five wide and seven high, level from the road to the floor', () => {
    for (let z = MID + 15; z < PLOT; z++) for (let x = MID - 3; x <= MID + 3; x++) {
      expect(SOLID[g.get(x, 0, z)]).toBe(1);
      for (let y = 1; y <= 7; y++) expect(g.isBlock(x, y, z), `${x},${y},${z}`).toBe(false);
    }
  });

  it('gives the Warlord, three wide and five high, a clear walk from his throne to the gate', () => {
    for (let z = a.commandSpot.z; z < PLOT; z++) for (let x = MID - 1; x <= MID + 1; x++) {
      const y = deck(x, z, 6);
      expect(y).toBe(z <= MID - 21 ? DAIS : Math.max(0, MID - 17 - z));
      for (let k = 1; k <= 5; k++) expect(g.isBlock(x, y + k, z), `${x},${y + k},${z}`).toBe(false);
    }
    expect(a.lootSpot.y - a.bossSpot.y).toBe(DAIS);
  });

  it('stands a jade warrior on each corner, only one of them whole', () => {
    const tops = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => {
      let jade = 0, top = 0;
      for (let y = 6; y < g.h; y++) for (let v = -3; v <= 3; v++) for (let u = -5; u <= 5; u++) {
        if (!g.isBlock(MID + sx * 21 + u, y, MID + sz * 21 + v)) continue;
        top = Math.max(top, y);
        if (g.get(MID + sx * 21 + u, y, MID + sz * 21 + v) === BlockId.WardedWall) jade++;
      }
      expect(jade).toBeGreaterThan(40);
      return top;
    });
    expect(Math.max(...tops)).toBe(tops[0]);
    for (const t of tops.slice(1)) expect(t).toBeLessThanOrEqual(tops[0] - 4);
  });

  it('hangs a crimson banner over every banner spot', () => {
    expect(a.bannerSpots).toHaveLength(12);
    for (const s of a.bannerSpots) {
      let red = 0;
      for (let y = s.y + 1; y < s.y + 15; y++) for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) if (Math.min(Math.abs(dx), Math.abs(dz)) <= 1 && g.get(s.x + dx, y, s.z + dz) === BlockId.Vermilion) red++;
      expect(red, `${s.x},${s.y},${s.z}`).toBeGreaterThan(15);
    }
  });

  it('has nowhere to get stuck: from wherever a body can drop to, it can walk back to the floor', () => {
    const open = (x: number, y: number, z: number): boolean => y >= g.h || SOLID[g.isBlock(x, y, z) ? g.get(x, y, z) : 0] !== 1;
    const stand = (x: number, y: number, z: number): boolean => g.inside(x, y - 1, z) && !open(x, y - 1, z) && open(x, y, z) && open(x, y + 1, z);
    const flood = (up: number, down: number): Set<number> => {
      const seen = new Set<number>([g.index(a.bossSpot.x, 1, a.bossSpot.z)]), stack: Cell[] = [a.bossSpot];
      while (stack.length) {
        const c = stack.pop()!;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (let dy = -down; dy <= up; dy++) {
          const n = { x: c.x + dx, y: c.y + dy, z: c.z + dz };
          if (!stand(n.x, n.y, n.z) || seen.has(g.index(n.x, n.y, n.z))) continue;
          // Headroom over the lower of the two cells, up to the height of the higher.
          const [lo, hi] = dy > 0 ? [c, n] : [n, c];
          let free = true;
          for (let y = lo.y; y <= hi.y + 1; y++) free &&= open(lo.x, y, lo.z);
          if (!free) continue;
          seen.add(g.index(n.x, n.y, n.z));
          stack.push(n);
        }
      }
      return seen;
    };
    const reached = flood(1, 12), returns = flood(12, 1);
    expect(reached.size).toBeGreaterThan(1900);
    // The outermost ring is the far side of the wall: from there a step leads out to the road.
    const outside = (i: number): boolean => [0, PLOT - 1].some((e) => i % PLOT === e || Math.floor(i / PLOT) % PLOT === e);
    const stuck = [...reached].filter((i) => !returns.has(i) && !outside(i)).map((i) => `${i % PLOT},${Math.floor(i / PLOT / PLOT)},${Math.floor(i / PLOT) % PLOT}`);
    expect(stuck).toEqual([]);
  });

  it('uses only destructible blocks, every one joined face to face to the ground', () => {
    const seen = new Set<number>(), stack: number[][] = [];
    const visit = (x: number, y: number, z: number): void => {
      if (!g.isBlock(x, y, z) || seen.has(g.index(x, y, z))) return;
      seen.add(g.index(x, y, z));
      stack.push([x, y, z]);
    };
    for (let z = 0; z < g.d; z++) for (let x = 0; x < g.w; x++) {
      expect(g.isBlock(x, 0, z)).toBe(true);
      visit(x, 0, z);
    }
    while (stack.length) {
      const [x, y, z] = stack.pop()!;
      visit(x + 1, y, z); visit(x - 1, y, z); visit(x, y + 1, z); visit(x, y - 1, z); visit(x, y, z + 1); visit(x, y, z - 1);
    }
    const bad: string[] = [];
    let top = 0;
    g.forEach((x, y, z, c) => {
      if (c === CarveAir || c === Unchanged) return;
      top = Math.max(top, y);
      if (!(c > 0 && c < BLOCK_COUNT) || INDESTRUCTIBLE[c] || !seen.has(g.index(x, y, z))) bad.push(`${BLOCKS[c]?.name ?? c}@${x},${y},${z}`);
    });
    expect(bad).toEqual([]);
    expect(ARENA.dims.y - 1 - top).toBeLessThanOrEqual(2);
  });

  it('stays inside its glow budget in every palette', () => {
    const n = warlordArenaGlow();
    expect(WARLORD_GLOW_BUDGET).toBe(28);
    expect(n).toBeGreaterThanOrEqual(12);
    expect(n).toBeLessThanOrEqual(WARLORD_GLOW_BUDGET);
    for (const theme of PALETTE_THEME_IDS) {
      const stamp = stampWarlordArena(meadow(), origin, 0, theme);
      expect([...stamp.voxels.values()].filter((id) => EMISSIVE[id] >= 1).length, theme).toBe(n);
    }
  });

  it('stays inside its triangle budget', () => {
    const count = (w: VoxelWorld): number => {
      let quads = 0;
      for (let cy = 0; cy < 4; cy++) for (let cz = 0; cz < 6; cz++) for (let cx = 0; cx < 6; cx++) quads += meshChunk(w, cx, cy, cz).opaque.quadCount;
      return quads * 2;
    };
    const w = meadow(), before = count(w);
    stampWarlordArena(w, origin);
    expect(count(w) - before).toBeLessThanOrEqual(TRIANGLES);
  });

  it.each(ROTATIONS.map((r) => [r]))('rotation %i: every anchor can be stood on and walked to and from', (r: Rotation) => {
    const w = meadow(), stamp = stampWarlordArena(w, origin, r), spots = warlordArenaAnchors(origin, r);
    expect(stamp.min.x >= O && stamp.max.x < O + PLOT && stamp.min.z >= O && stamp.max.z < O + PLOT).toBe(true);
    for (const c of socketCells(stamp, ARENA.sockets[0])) expect(w.getBlock(c.x, c.y, c.z)).toBe(BlockId.Air);
    expect(spots.entrance.y).toBe(TURF + 1);
    for (const [name, c] of list(spots)) {
      expect(isStandable(w, c.x, c.y, c.z), name).toBe(true);
      for (const [s, e] of [[spots.entrance, c], [c, spots.entrance]]) expect(findPath(w, s, e, { goalSnap: 0, allowDrop: 1, maxExpansions: 60000 }).reachable, name).toBe(true);
    }
  });

  it('comes down under a blast and the hammer puts every block back', () => {
    const w = meadow(), before = w.snapshot(), stamp = stampWarlordArena(w, origin, 1);
    const registry = new PrefabRegistry(w), info = registerStamp(registry, w, stamp);
    expect(info.totalVoxels).toBe(stamp.voxels.size);
    for (const [x, z] of [[24, 24], [43, 20], [62, 43]]) w.carveSphere(x, TURF + 5, z, 8);
    expect(registry.integrity(info.id)).toBeLessThan(0.97);
    registry.repairAll();
    for (const [i, id] of stamp.voxels) if (w.getBlockByIndex(i) !== id) throw new Error(`voxel ${i} not repaired`);
    for (const i of stamp.carved) if (w.getBlockByIndex(i) !== BlockId.Air) throw new Error('the open court was filled in');
    registry.dispose();
    const again = meadow();
    removeStamp(again, stampWarlordArena(again, origin, 1));
    expect(again.snapshot()).toEqual(before);
  });

  it('lies level with the turf on a real plot', () => {
    expect(warlordArenaOriginY(surfaceOriginY(meadow(), ARENA, O, O)) + ARENA.groundY).toBe(TURF);
  });
});

describe('headless purity', () => {
  const RAW = import.meta.glob('../src/voxel/warlordArena/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

  it.each(Object.entries(RAW))('%s uses no three.js, DOM, clock or random source', (_path, source) => {
    const code = source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
    expect(code).not.toMatch(/from\s+['"]three|import\s*\(|require\s*\(/);
    expect(code).not.toMatch(/\b(document|window|navigator|performance)\s*\.|Math\.random|Date\.now|new Date/);
  });
});
