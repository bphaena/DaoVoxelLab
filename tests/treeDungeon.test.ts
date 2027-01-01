import { describe, expect, it } from 'vitest';
import { findPath } from '../src/npc/Pathfinder';
import { BLOCK_COUNT, BlockId, SOLID, WALKABLE } from '../src/voxel/blocks';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { CarveAir, ROTATIONS, Unchanged, localToWorld, registerStamp, socketColumn, stampBlueprint, type LocalCell, type Rotation } from '../src/voxel/prefabs';
import { getProp } from '../src/voxel/props/catalog';
import { barrierCells } from '../src/voxel/props/field';
import { propBounds, rotatedFootprint } from '../src/voxel/props/placement';
import {
  RIPENING_TIERS, TREE_CENTER as C, TREE_DIMS, TREE_GLOW_BUDGET, buildTreeDungeon, getTreeDungeon, treeAnchor, treeOriginY, treeProps, zoneAt, type PlacedTree, type SpawnAnchor,
} from '../src/voxel/treeDungeon';
import { VoxelWorld } from '../src/voxel/VoxelWorld';

const tree = getTreeDungeon(), g = tree.grid;
const HALO: ReadonlySet<number> = new Set([BlockId.Lantern, BlockId.SpiritLantern, BlockId.SpiritCrystal, BlockId.OvenGlow]);
const LEAVES: ReadonlySet<number> = new Set([BlockId.PineLeaves, BlockId.BambooLeaves, BlockId.BlossomLeaves]);
const key = (x: number, y: number, z: number): number => x + 64 * (z + 64 * y);
const name = (c: LocalCell & { id?: string }): string => `${c.id ?? ''} ${c.x},${c.y},${c.z}`;

/** Cells furniture fills: as good as solid to whoever walks. */
const furniture = new Set(tree.propPlacements.flatMap((p) => barrierCells(getProp(p.propId), p)).map((c) => key(c.x, c.y, c.z)));
const solid = (x: number, y: number, z: number): boolean => (g.isBlock(x, y, z) && SOLID[g.get(x, y, z)] === 1) || furniture.has(key(x, y, z));
const standable = (x: number, y: number, z: number, headroom: number): boolean => {
  if (!g.inside(x, y, z) || y < 1 || !g.isBlock(x, y - 1, z) || WALKABLE[g.get(x, y - 1, z)] !== 1) return false;
  for (let k = 0; k < headroom; k++) if (solid(x, y + k, z)) return false;
  return true;
};
/** A body three cells wide fits here, `headroom` tall, with no more than one step under any part of it. */
const roomy = (x: number, y: number, z: number, headroom: number): boolean => {
  if (!standable(x, y, z, headroom)) return false;
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (![0, 1, -1].some((k) => standable(x + dx, y + k, z + dz, headroom))) return false;
  return true;
};
/** Everything walked to from `from` in straight steps, up or down one at most: no jumps, no drops. */
function flood(from: LocalCell, ok: (x: number, y: number, z: number) => boolean): Set<number> {
  const seen = new Set<number>(), stack: LocalCell[] = [];
  const visit = (x: number, y: number, z: number): void => {
    if (seen.has(key(x, y, z)) || !ok(x, y, z)) return;
    seen.add(key(x, y, z));
    stack.push({ x, y, z });
  };
  visit(from.x, from.y, from.z);
  for (let c = stack.pop(); c; c = stack.pop()) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const k of [0, 1, -1]) {
    // Stepping up needs the air over the lower cell, stepping down over the one below.
    if (k === 1 && solid(c.x, c.y + 2, c.z)) continue;
    visit(c.x + dx, c.y + k, c.z + dz);
  }
  return seen;
}
const walk = flood(tree.entrySpawn, (x, y, z) => standable(x, y, z, 2));
const climb = flood(tree.entrySpawn, (x, y, z) => roomy(x, y, z, 5));
const reached = (set: ReadonlySet<number>, c: LocalCell): boolean => set.has(key(c.x, c.y, c.z));
/** First solid cell of a box of air, or null. */
const blocked = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): string | null => {
  for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (!g.inside(x, y, z) || solid(x, y, z)) return `${x},${y},${z}`;
  return null;
};
const spiders = Object.entries(tree.spiderSpawns).flatMap(([zone, list]) => list.map((s) => ({ zone, s })));

describe('spirit tree: blueprint', () => {
  it('has the promised size and really uses it', () => {
    expect(tree.dims).toEqual(TREE_DIMS);
    expect([g.w, g.h, g.d]).toEqual([45, 82, 45]);
    const min = { x: 99, y: 99, z: 99 }, max = { x: 0, y: 0, z: 0 };
    g.forEach((x, y, z, c) => {
      if (c >= CarveAir) return;
      min.x = Math.min(min.x, x); min.y = Math.min(min.y, y); min.z = Math.min(min.z, z);
      max.x = Math.max(max.x, x); max.y = Math.max(max.y, y); max.z = Math.max(max.z, z);
    });
    expect(min.y).toBe(0);
    expect(max.y).toBeGreaterThanOrEqual(79);
    expect(max.x - min.x).toBeGreaterThanOrEqual(42);
    expect(max.z - min.z).toBeGreaterThanOrEqual(42);
  });

  it('grows the same tree every time, and is not one shared object', () => {
    const again = buildTreeDungeon();
    expect(again.grid).not.toBe(g);
    expect(again.grid.cells.every((c, i) => c === g.cells[i])).toBe(true);
    expect({ ...again, grid: null }).toEqual({ ...tree, grid: null });
    expect(getTreeDungeon()).toBe(tree);
  });

  it('stays headless and free of chance and clocks', () => {
    const raw = import.meta.glob('../src/voxel/treeDungeon/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(raw).length).toBeGreaterThanOrEqual(8);
    for (const [f, text] of Object.entries(raw)) expect(text, f).not.toMatch(/from 'three|Math\.random|Date\.now|performance\.|document\.|window\.|renderer'/);
  });

  it('is built of real, breakable blocks, and priced from them', () => {
    const used = [...new Set(g.cells)].filter((c) => c !== CarveAir && c !== Unchanged);
    expect(used.every((c) => c > BlockId.Air && c < BLOCK_COUNT)).toBe(true);
    expect(used).not.toContain(BlockId.Bedrock);
    expect(used).not.toContain(BlockId.Barrier);
    expect(tree.materialCost.wood).toBeGreaterThan(tree.materialCost.stone);
    expect(Object.values(tree.materialCost).every((n) => Number.isInteger(n) && n > 0)).toBe(true);
  });

  it('hangs together: nothing floats', () => {
    const seen = new Uint8Array(g.cells.length), stack: LocalCell[] = [];
    const push = (x: number, y: number, z: number): void => {
      if (!g.isBlock(x, y, z) || seen[g.index(x, y, z)]) return;
      seen[g.index(x, y, z)] = 1;
      stack.push({ x, y, z });
    };
    for (let z = 0; z < g.d; z++) for (let x = 0; x < g.w; x++) push(x, 0, z);
    for (let c = stack.pop(); c; c = stack.pop()) for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) push(c.x + dx, c.y + dy, c.z + dz);
    expect(g.cells.reduce((n, c, i) => n + (c < CarveAir && !seen[i] ? 1 : 0), 0)).toBe(0);
  });

  it('keeps to its glow budget, zone by zone', () => {
    const lamps: LocalCell[] = [];
    g.forEach((x, y, z, c) => { if (HALO.has(c)) lamps.push({ x, y, z }); });
    expect(lamps.length).toBeLessThanOrEqual(TREE_GLOW_BUDGET);
    for (const z of tree.zones) {
      const n = lamps.filter((l) => zoneAt(l.y) === z.id).length;
      expect(n, `${z.id} is lit`).toBeGreaterThanOrEqual(8);
      expect(n, `${z.id} is not blown out`).toBeLessThanOrEqual(40);
    }
    // The other self-lit blocks are faint; they still must not paper the walls.
    expect(g.cells.reduce((n, c) => n + (c === BlockId.PaperScreen || c === BlockId.GoldTrim ? 1 : 0), 0)).toBeLessThan(120);
  });
});

describe('spirit tree: the climb', () => {
  it('opens on three sides, 5 wide and 5 high, level from the edge of the plot', () => {
    for (const [dx, dz] of [[0, 1], [1, 0], [-1, 0]]) for (let r = 10; r <= C; r++) for (let side = -2; side <= 2; side++) {
      const x = C + dx * r + dz * side, z = C + dz * r + dx * side;
      expect(standable(x, 1, z, 5), `${x},${z}`).toBe(true);
    }
    for (const s of tree.sockets) { const c = socketColumn(s, g.w, g.d); expect(reached(climb, { ...c, y: s.y }) || reached(walk, { ...c, y: s.y }), s.id).toBe(true); }
  });

  it('can be walked from the root arch to the crown, 3 wide with 5 clear overhead all the way', () => {
    expect(reached(climb, { x: C, y: 61, z: C })).toBe(true);
    expect(tree.climb.filter((c) => !reached(climb, c)).map(name)).toEqual([]);
    // Every level on the way is part of it: no storey is skipped by a ladder or a jump.
    const levels = new Set([...climb].map((k) => Math.floor(k / 4096)));
    for (let y = 1; y <= 62; y++) expect(levels.has(y), `feet at y = ${y}`).toBe(true);
  });

  it('visits the zones in order', () => {
    expect([...new Set(tree.climb.map((c) => c.zone))]).toEqual(tree.zones.map((z) => z.id));
    for (const c of tree.climb) expect(c.zone).toBe(zoneAt(c.y));
  });

  it('needs the outside: with the gauntlet gone, the trunk alone does not reach the crown', () => {
    const inside = flood(tree.entrySpawn, (x, y, z) => standable(x, y, z, 2) && !(y >= 47 && Math.hypot(x - C, z - C) > 14));
    expect(reached(inside, { x: C, y: 61, z: C })).toBe(false);
    expect(reached(inside, tree.climb.find((c) => c.id === 'upper bridge')!)).toBe(true);
  });

  it('gives the two trunk chambers 21 x 21 of room, and ceilings of 10 or more over the fighting floor', () => {
    for (const [feet, slab] of [[17, 31], [33, 53]] as const) {
      let tall = 0;
      for (let z = C - 10; z <= C + 10; z++) for (let x = C - 10; x <= C + 10; x++) {
        if (Math.hypot(x - C, z - C) > 10.5) continue;
        // Stairs and silk may fill part of a column; only the wall fills all of it.
        let open = 0;
        for (let y = feet; y < slab; y++) if (!solid(x, y, z)) open++;
        expect(open, `column ${x},${z} of the chamber at ${feet}`).toBeGreaterThan(0);
        if (standable(x, feet, z, 10)) tall++;
      }
      // At least 9 x 9 worth of floor lies clear of bridge, stairs and furniture.
      expect(tall, `tall floor at ${feet}`).toBeGreaterThanOrEqual(81);
    }
  });

  it('carries hanging bridges and balconies, all part of the walk', () => {
    for (let z = C - 7; z <= C + 11; z++) for (let x = C - 1; x <= C + 1; x++) expect(standable(x, 26, z, 5), `lower bridge ${x},${z}`).toBe(true);
    for (let x = C - 11; x <= C + 7; x++) for (let z = C - 1; z <= C + 1; z++) expect(standable(x, 41, z, 5), `upper bridge ${x},${z}`).toBe(true);
    for (const b of [{ x: C, y: 17, z: C - 15 }, { x: C, y: 26, z: C + 15 }, { x: C, y: 33, z: C - 15 }, { x: C - 15, y: 41, z: C }]) expect(reached(walk, b), name(b)).toBe(true);
    // A flying sword can leave every balcony level: some heading within 45 degrees of straight out is clear to the edge.
    for (const [x, y, z, out] of [[C, 17, C - 15, 180], [C, 26, C + 15, 0], [C, 33, C - 15, 180], [C - 15, 41, C, 270]]) {
      const clear = [0, 15, -15, 30, -30, 45, -45].some((turn) => {
        const a = ((out + turn) * Math.PI) / 180;
        for (let r = 0; ; r += 0.5) {
          const i = Math.round(x + Math.sin(a) * r), k = Math.round(z + Math.cos(a) * r);
          if (!g.inside(i, y, k)) return true;
          if (solid(i, y + 1, k) || solid(i, y + 2, k)) return false;
        }
      });
      expect(clear, `balcony ${x},${y},${z}`).toBe(true);
    }
  });
});

describe('spirit tree: the crown', () => {
  it('has a flat 25 x 25 floor with nothing but sky over it', () => {
    for (let z = C - 12; z <= C + 12; z++) for (let x = C - 12; x <= C + 12; x++) {
      expect(WALKABLE[g.get(x, 60, z)], `floor ${x},${z}`).toBe(1);
      expect(g.get(x, 61, z), `kept clear ${x},${z}`).toBe(CarveAir);
      for (let y = 61; y < g.h; y++) expect(g.isBlock(x, y, z), `sky over ${x},${z} at ${y}`).toBe(false);
    }
  });

  it('is 35 across, rim to rim, and framed by leaves on every side', () => {
    for (let i = -17; i <= 17; i++) expect([60, 61].some((y) => g.isBlock(C + i, y, C)), `west-east ${i}`).toBe(true);
    for (let i = -17; i <= 17; i++) expect([60, 61].some((y) => g.isBlock(C, y, C + i)) || i < -15, `north-south ${i}`).toBe(true);
    const quarter = [0, 0, 0, 0], kinds = new Set<number>();
    g.forEach((x, y, z, c) => { if (y > 64 && LEAVES.has(c)) { quarter[(x > C ? 1 : 0) + (z > C ? 2 : 0)]++; kinds.add(c); } });
    for (const n of quarter) expect(n).toBeGreaterThan(400);
    expect(kinds).toContain(BlockId.BlossomLeaves);
  });

  it('keeps its halls empty', () => {
    for (const h of tree.halls) expect(blocked(h.min.x, h.min.y, h.min.z, h.max.x, h.max.y, h.max.z), h.name).toBeNull();
  });
});

describe('spirit tree: anchors', () => {
  it('names every anchor once and puts it in the zone it says', () => {
    const all: SpawnAnchor[] = [tree.entrySpawn, ...spiders.map((q) => q.s), ...tree.lootChests, tree.caterpillarSpawn, tree.cocoonAnchor, ...tree.waspSpawns, tree.butterflyAirCenter, ...tree.grappleAnchors];
    expect(new Set(all.map((a) => a.id)).size).toBe(all.length);
    for (const a of all) {
      expect([a.x, a.y, a.z].every(Number.isInteger) && g.inside(a.x, a.y, a.z), name(a)).toBe(true);
      expect(a.zone, name(a)).toBe(zoneAt(a.y));
    }
    for (const { zone, s } of spiders) expect(s.zone, name(s)).toBe(zone);
  });

  it('has 3 x 3 x 3 of free floor for every spider, on the climb', () => {
    for (const { s } of spiders) {
      expect(reached(walk, s), name(s)).toBe(true);
      expect(roomy(s.x, s.y, s.z, 3), name(s)).toBe(true);
      expect(Math.hypot(s.x - tree.entrySpawn.x, s.y - tree.entrySpawn.y, s.z - tree.entrySpawn.z), `${s.id} ambushes the door`).toBeGreaterThan(8);
    }
    for (const list of Object.values(tree.spiderSpawns)) expect(list.length).toBeGreaterThanOrEqual(3);
  });

  it('has room for each body of the boss', () => {
    const box = (a: LocalCell, r: number, y0: number, y1: number) => blocked(a.x - r, a.y + y0, a.z - r, a.x + r, a.y + y1, a.z + r);
    expect(reached(climb, tree.entrySpawn)).toBe(true);
    expect(box(tree.caterpillarSpawn, 5, 0, 8)).toBeNull();
    expect(box(tree.cocoonAnchor, 4, 0, 8)).toBeNull();
    for (const w of tree.waspSpawns) expect(box(w, 2, -2, 2), name(w)).toBeNull();
    // The Monarch is 7 across and wheels about: 9 voxels to each side, and out through the top.
    expect(box(tree.butterflyAirCenter, 9, -6, TREE_DIMS.y - 1 - tree.butterflyAirCenter.y)).toBeNull();
    expect(Math.hypot(tree.butterflyAirCenter.x - tree.cocoonAnchor.x, tree.butterflyAirCenter.z - tree.cocoonAnchor.z)).toBeLessThan(2);
    for (const a of [tree.caterpillarSpawn, tree.cocoonAnchor]) expect(reached(climb, a), name(a)).toBe(true);
  });

  it('stands every strongbox free, lid and front, riper the higher it lies', () => {
    for (const c of tree.lootChests) {
      for (const [dx, dz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        expect(WALKABLE[g.get(c.x + dx, c.y - 1, c.z + dz)], `${name(c)} floor`).toBe(1);
        for (let y = c.y; y < c.y + 3; y++) expect(g.isBlock(c.x + dx, y, c.z + dz), `${name(c)} stuck at ${c.x + dx},${y},${c.z + dz}`).toBe(false);
      }
      expect(reached(walk, c.front), `${c.id} can be walked up to`).toBe(true);
      // `front` touches the side the lock is on.
      const [fx, fz] = [[0, 1], [-1, 0], [0, -1], [1, 0]][c.rot];
      const cx = c.x + 0.5, cz = c.z + 0.5;
      expect((c.front.x - cx) * fx + (c.front.z - cz) * fz, `${c.id} faces ${name(c.front)}`).toBeGreaterThan(1);
      expect(Math.hypot(c.front.x - cx, c.front.z - cz), c.id).toBeLessThan(3);
    }
    const rank = tree.lootChests.map((c) => RIPENING_TIERS.indexOf(c.tier));
    const byHeight = tree.lootChests.map((c, i) => [c.y, rank[i]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((q) => q[1]);
    expect(rank.every((r) => r >= 0)).toBe(true);
    expect(byHeight).toEqual([...byHeight].sort((a, b) => a - b));
    expect(new Set(rank).size).toBe(RIPENING_TIERS.length);
    expect(tree.lootChests.filter((c) => c.zone === 'canopy_crown').length).toBeGreaterThanOrEqual(3);
  });

  it('hooks every grapple on solid wood, in sight and in reach of the walk', () => {
    for (const a of tree.grappleAnchors) {
      expect(solid(a.x, a.y, a.z), `${name(a)} is air`).toBe(true);
      expect(reached(walk, a.from), `${a.id} from ${name(a.from)}`).toBe(true);
      const eye = { x: a.from.x + 0.5, y: a.from.y + 1.5, z: a.from.z + 0.5 }, d = { x: a.x + 0.5 - eye.x, y: a.y + 0.5 - eye.y, z: a.z + 0.5 - eye.z };
      const len = Math.hypot(d.x, d.y, d.z);
      expect(len, a.id).toBeLessThan(40);
      let hit = '';
      for (let t = 0; t <= 1 && !hit; t += 0.1 / len) {
        const c = [eye.x + d.x * t, eye.y + d.y * t, eye.z + d.z * t].map(Math.floor);
        if (solid(c[0], c[1], c[2])) hit = c.join();
      }
      expect(hit, a.id).toBe(`${a.x},${a.y},${a.z}`);
    }
    expect(new Set(tree.grappleAnchors.map((a) => a.zone)).size).toBe(4);
  });

  it('furnishes with real micro-props that stand on a floor and touch nothing', () => {
    const boxes: { at: string; b: ReturnType<typeof propBounds> }[] = [];
    for (const p of tree.propPlacements) {
      const def = getProp(p.propId), b = propBounds(def, p), at = `${p.propId} at ${p.x},${p.y},${p.z}`, f = rotatedFootprint(def, p.rot);
      expect(def.mount ?? 'floor', at).toBe('floor');
      for (let y = Math.floor(b.min.y); y < b.max.y; y++) for (let z = Math.floor(b.min.z); z < b.max.z; z++) for (let x = Math.floor(b.min.x); x < b.max.x; x++)
        expect(g.inside(x, y, z) && !g.isBlock(x, y, z), `${at} is stuck at ${x},${y},${z}`).toBe(true);
      for (let z = p.z; z < p.z + f.d; z++) for (let x = p.x; x < p.x + f.w; x++) expect(WALKABLE[g.get(x, p.y - 1, z)], `${at} has no floor at ${x},${z}`).toBe(1);
      for (const o of boxes) expect((['x', 'y', 'z'] as const).every((k) => b.min[k] < o.b.max[k] && o.b.min[k] < b.max[k]), `${at} overlaps ${o.at}`).toBe(false);
      boxes.push({ at, b });
      expect(p.y === 61 && p.x + f.w > C - 12 && p.x <= C + 12 && p.z + f.d > C - 12 && p.z <= C + 12, `${at} stands on the boss floor`).toBe(false);
    }
    expect(tree.propPlacements.filter((p) => p.tag).map((p) => p.tag).sort()).toEqual(tree.lootChests.map((c) => c.id).sort());
  });
});

describe('spirit tree: in a world of sizeY 128', () => {
  const SIZE = 64, TURF = 8;
  const plant = (rotation: Rotation = 0) => {
    const world = new VoxelWorld(SIZE, 128, SIZE);
    world.fill(0, 1, 0, SIZE - 1, TURF, SIZE - 1, BlockId.Grass);
    const origin = { x: 9, y: treeOriginY(TURF + 1), z: 9 };
    const at: PlacedTree = { blueprint: tree, origin, rotation };
    return { world, at, stamp: stampBlueprint(world, tree, origin, rotation) };
  };

  it('is climbed by the game\'s own pathfinder, from the meadow to the boss floor', () => {
    const { world, at } = plant();
    for (const p of treeProps(at)) for (const c of barrierCells(getProp(p.propId), p)) world.setBlock(c.x, c.y, c.z, BlockId.Barrier);
    const stops = [{ x: 9 + C, y: TURF + 1, z: 9 + 47 }, ...tree.climb.map((c) => localToWorld(at, c.x, c.y, c.z))];
    for (let i = 1; i < stops.length; i++) {
      const r = findPath(world, stops[i - 1], stops[i], { goalSnap: 0, allowDrop: 1, maxExpansions: 40000 });
      expect(r.reachable, `to ${tree.climb[i - 1].id}`).toBe(true);
    }
  });

  it.each(ROTATIONS)('turns with its props and anchors (rotation %i)', (r) => {
    const { world, at } = plant(r);
    for (const p of treeProps(at)) {
      const b = propBounds(getProp(p.propId), p);
      for (let z = Math.floor(b.min.z); z < b.max.z; z++) for (let x = Math.floor(b.min.x); x < b.max.x; x++) {
        expect(world.isSolid(x, p.y, z), `${p.propId} ${x},${z}`).toBe(false);
        expect(world.isSolid(x, p.y - 1, z), `${p.propId} floor ${x},${z}`).toBe(true);
      }
    }
    for (const a of [tree.entrySpawn, ...spiders.map((q) => q.s), tree.cocoonAnchor]) {
      const w = treeAnchor(at, a);
      expect(w.id).toBe(a.id);
      expect(world.isSolid(w.x, w.y, w.z)).toBe(false);
      expect(world.isSolid(w.x, w.y - 1, w.z), name(w)).toBe(true);
    }
  });

  it('can be blown open and hammered whole again', () => {
    const { world, stamp } = plant();
    const registry = new PrefabRegistry(world), info = registerStamp(registry, world, stamp);
    expect(registry.integrity(info.id)).toBe(1);
    const before = world.snapshot(), at = localToWorld(stamp, C, 26, C);
    let broken = 0;
    for (let dy = -4; dy <= 4; dy++) for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) if (Math.hypot(dx, dy, dz) <= 4.2 && world.setBlock(at.x + dx, at.y + dy, at.z + dz, BlockId.Air)) broken++;
    expect(broken).toBeGreaterThan(20);
    expect(registry.integrity(info.id)).toBeLessThan(1);
    expect(registry.repairPrefab(info.id, Infinity).length).toBe(broken);
    expect(registry.integrity(info.id)).toBe(1);
    expect(world.snapshot().every((c, i) => c === before[i])).toBe(true);
  });
});
