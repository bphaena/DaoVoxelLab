import { describe, expect, it, vi } from 'vitest';
import { findPath, isStandable } from '../src/npc/Pathfinder';
import { BLOCKS, BLOCK_COUNT, BlockId, EMISSIVE, SOLID } from '../src/voxel/blocks';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { VoxelWorld } from '../src/voxel/VoxelWorld';
import {
  CarveAir, FOOTPRINTS, PREFABS, ROTATIONS, Unchanged, registerStamp, removeStamp, rotatedDims, socketCells, stampBlueprint, type LocalCell, type Rotation,
} from '../src/voxel/prefabs';
import { measureCost } from '../src/voxel/prefabs/builder';
import { SECT_PREFABS } from '../src/voxel/prefabs/catalog/sects';
import { TOWN_PREFABS } from '../src/voxel/prefabs/catalog/town';
import { PropField, barrierCells, getProp, propBounds } from '../src/voxel/props';
import {
  FIRE_CLUSTER_BUDGET, MAX_RELIEF, PROP_LIGHT_BUDGET, WILDERNESS_BIOMES, WILDERNESS_SET_PIECES, anchorToWorld, getSetPiece, glowBudget, landY, measureGlow,
  pieceProps, setPiecesFor, siteGroundY, siteProblem, stampSetPiece, upgradeOf, upgradeSetPiece, type PieceEntry, type SetPieceStamp, type WildernessSetPiece,
} from '../src/voxel/wilderness';

type Cell = { x: number; y: number; z: number };
const SIZE = 80, AT = 28;

/** Dead level grass, ground at y = 8: the height of the town, and the shallowest land a crypt must fit under. */
function meadow(): VoxelWorld {
  const w = new VoxelWorld(SIZE, 64, SIZE);
  w.fill(0, 1, 0, SIZE - 1, 7, SIZE - 1, BlockId.Dirt);
  w.fill(0, 8, 0, SIZE - 1, 8, SIZE - 1, BlockId.Grass);
  return w;
}

/** Rolling hills, several voxels up and down under any plot, with pines all over them. */
function hills(): VoxelWorld {
  const w = new VoxelWorld(SIZE, 64, SIZE);
  for (let z = 0; z < SIZE; z++)
    for (let x = 0; x < SIZE; x++) {
      const h = Math.round(14 + 2.6 * Math.sin(x * 0.17 + 0.6) + 2.4 * Math.cos(z * 0.15) + 1.1 * Math.sin((x + z) * 0.31));
      w.fill(x, 1, z, x, h - 1, z, BlockId.Dirt);
      w.setBlock(x, h, z, BlockId.Grass);
      if (x % 9 === 4 && z % 9 === 4) {
        w.fill(x, h + 1, z, x, h + 6, z, BlockId.PineTrunk);
        w.fill(x - 1, h + 5, z - 1, x + 1, h + 5, z + 1, BlockId.PineLeaves);
        w.setBlock(x, h + 7, z, BlockId.PineLeaves);
      }
    }
  return w;
}

const place = (piece: WildernessSetPiece, r: Rotation = 0, world = hills()): { world: VoxelWorld; stamp: SetPieceStamp; field: PropField } => {
  const at = { x: AT, y: siteGroundY(world, piece, AT, AT, r), z: AT };
  expect(siteProblem(world, piece, at, r)).toBeNull();
  const stamp = stampSetPiece(world, piece, at, r);
  return { world, stamp, field: new PropField(world, pieceProps(stamp)) };
};
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);
const reaches = (w: VoxelWorld, a: Cell, b: Cell) => findPath(w, a, b, { goalSnap: 0, allowDrop: 1, maxExpansions: 80000 }).reachable;

/** Feet cells `out` voxels beyond an entry's middle, on whatever ground is there. */
function outsideOf(world: VoxelWorld, stamp: SetPieceStamp, e: PieceEntry, out: number): Cell {
  const { dims, groundY } = stamp.blueprint;
  const c = { N: { x: e.offset, z: -out }, S: { x: e.offset, z: dims.z - 1 + out }, W: { x: -out, z: e.offset }, E: { x: dims.x - 1 + out, z: e.offset } }[e.side];
  const p = anchorToWorld(stamp, { ...c, y: groundY + 1 });
  return { x: p.x, y: landY(world, p.x, p.z) + 1, z: p.z };
}
/** Every column of an entry's opening, on the footprint's edge layer. */
function entryColumns(p: WildernessSetPiece, e: PieceEntry): [number, number][] {
  const half = (e.width - 1) / 2;
  return Array.from({ length: e.width }, (_, i) => {
    const t = e.offset - half + i;
    return { N: [t, 0], S: [t, p.dims.z - 1], W: [0, t], E: [p.dims.x - 1, t] }[e.side] as [number, number];
  });
}
const openFixtures = (world: VoxelWorld, stamp: SetPieceStamp): void => {
  for (const f of stamp.blueprint.fixtures)
    for (let y = f.min.y; y <= f.max.y; y++)
      for (let z = f.min.z; z <= f.max.z; z++)
        for (let x = f.min.x; x <= f.max.x; x++) {
          const c = anchorToWorld(stamp, { x, y, z });
          world.setBlock(c.x, c.y, c.z, BlockId.Air);
        }
};

const IDS = [
  'bandit_ambush_camp', 'bandit_stockade_fort', 'cultist_ritual_clearing', 'cultist_eclipse_temple',
  'roadside_tea_waystation', 'ancient_toll_gate_bridge', 'ruined_watchtower',
  'wilderness_beast_den', 'spirit_vein_clearing', 'mossy_mountain_shrine',
];

describe('wilderness catalog', () => {
  it('has the ten set-pieces in three families, under ids no other pack uses', () => {
    expect(WILDERNESS_SET_PIECES.map((p) => p.id)).toEqual(IDS);
    const family = (f: string) => WILDERNESS_SET_PIECES.filter((p) => p.family === f).map((p) => p.id);
    expect([family('outlaw'), family('roadside'), family('mystic')]).toEqual([IDS.slice(0, 4), IDS.slice(4, 7), IDS.slice(7)]);
    const taken = new Set([...PREFABS.values(), ...SECT_PREFABS, ...TOWN_PREFABS].map((p) => p.id));
    expect(IDS.filter((id) => taken.has(id))).toEqual([]);
    expect(() => getSetPiece('nope')).toThrow(/unknown wilderness/);
  });

  it('gives every biome something to find', () => {
    for (const biome of WILDERNESS_BIOMES) expect(setPiecesFor(biome).length, biome).toBeGreaterThanOrEqual(3);
    for (const p of WILDERNESS_SET_PIECES) {
      expect(p.biomes.length).toBeGreaterThan(0);
      for (const b of p.biomes) expect(WILDERNESS_BIOMES).toContain(b);
    }
  });

  it('builds the same data every time the modules load', async () => {
    vi.resetModules();
    const again = (await import('../src/voxel/wilderness')).WILDERNESS_SET_PIECES;
    expect(again).not.toBe(WILDERNESS_SET_PIECES);
    WILDERNESS_SET_PIECES.forEach((p, i) => {
      expect(same(p.grid.cells, again[i].grid.cells), p.id).toBe(true);
      const plain = (q: WildernessSetPiece) => JSON.stringify({ ...q, grid: null });
      expect(plain(again[i])).toBe(plain(p));
    });
  });
});

describe('upgrade chains', () => {
  it('links camp to fort and clearing to temple, ends there, and never loops', () => {
    expect(Object.fromEntries(WILDERNESS_SET_PIECES.filter((p) => p.upgradeTo).map((p) => [p.id, p.upgradeTo]))).toEqual({
      bandit_ambush_camp: 'bandit_stockade_fort',
      cultist_ritual_clearing: 'cultist_eclipse_temple',
    });
    for (const p of WILDERNESS_SET_PIECES) {
      const seen = new Set<string>();
      for (let q: WildernessSetPiece | null = p; q; q = upgradeOf(q)) {
        expect(seen.has(q.id)).toBe(false);
        seen.add(q.id);
      }
    }
  });

  for (const from of WILDERNESS_SET_PIECES.filter((p) => p.upgradeTo)) {
    const to = upgradeOf(from)!;
    it(`${from.id} -> ${to.id}: same plot, family and way in, and a worse place to visit`, () => {
      expect([to.footprint, to.family]).toEqual([from.footprint, from.family]);
      expect(to.enemySpawns.length).toBeGreaterThan(from.enemySpawns.length);
      expect(to.materialCost.wood + to.materialCost.stone).toBeGreaterThan(from.materialCost.wood + from.materialCost.stone);
      expect(to.lootSpots.some((l) => l.tier === 'treasure')).toBe(true);
      for (const e of from.entries) expect(to.entries.some((f) => f.side === e.side && f.offset === e.offset && f.width >= e.width)).toBe(true);
      for (const b of from.biomes) expect(to.biomes).toContain(b);
    });

    for (const r of [0, 1] as const) {
      it(`${from.id} -> ${to.id}, rotation ${r}: grows in place and leaves nothing of the old piece behind`, () => {
        const world = hills(), before = world.snapshot();
        const at = { x: AT, y: siteGroundY(world, from, AT, AT, r), z: AT };
        const first = stampSetPiece(world, from, at, r);
        const second = upgradeSetPiece(world, first, to);
        expect(second.ground).toEqual(first.ground);
        const direct = hills();
        stampSetPiece(direct, to, at, r);
        expect(same(world.data, direct.data)).toBe(true);
        removeStamp(world, second);
        expect(same(world.data, before)).toBe(true);
      });
    }
    it(`refuses to turn ${from.id} into anything else`, () => {
      const world = meadow();
      const stamp = stampSetPiece(world, from, { x: AT, y: 8, z: AT });
      expect(() => upgradeSetPiece(world, stamp, getSetPiece('mossy_mountain_shrine'))).toThrow(/grows into/);
    });
  }
});

for (const p of WILDERNESS_SET_PIECES) {
  describe(p.id, () => {
    it('fills a standard footprint with real, destructible blocks and prices itself from them', () => {
      const f = FOOTPRINTS[p.footprint];
      expect([p.dims.x, p.dims.z]).toEqual([f.w, f.d]);
      expect([p.grid.w, p.grid.h, p.grid.d]).toEqual([p.dims.x, p.dims.y, p.dims.z]);
      expect(p.groundY).toBeLessThanOrEqual(7); // world ground is y = 8, bedrock y = 0
      let top = 0, apron = 0;
      const used = new Set<number>();
      p.grid.forEach((_x, y, _z, c) => {
        if (c === Unchanged) return;
        if (y === p.groundY) apron++;
        if (c === CarveAir) return;
        used.add(c);
        top = Math.max(top, y);
      });
      for (const c of used) {
        expect(c > 0 && c < BLOCK_COUNT, `block ${c}`).toBe(true);
        expect(BLOCKS[c].indestructible, BLOCKS[c].name).toBe(false);
      }
      expect(p.dims.y - 1 - top, 'empty layers on top').toBeLessThanOrEqual(2);
      // An apron worth the name, with its corners given back to the land.
      expect(apron / (f.w * f.d)).toBeGreaterThan(0.7);
      expect(apron / (f.w * f.d)).toBeLessThan(1);
      expect(p.materialCost).toEqual(measureCost(p.grid));
      expect(p.materialCost.wood + p.materialCost.stone).toBeGreaterThan(20);
    });

    it('has no floating voxels', () => {
      const g = p.grid, seen = new Set<number>(), stack: [number, number, number][] = [];
      const push = (x: number, y: number, z: number) => {
        if (!g.isBlock(x, y, z) || seen.has(g.index(x, y, z))) return;
        seen.add(g.index(x, y, z));
        stack.push([x, y, z]);
      };
      for (let y = 0; y <= p.groundY; y++) for (let z = 0; z < g.d; z++) for (let x = 0; x < g.w; x++) push(x, y, z);
      while (stack.length) {
        const [x, y, z] = stack.pop()!;
        push(x + 1, y, z); push(x - 1, y, z); push(x, y + 1, z); push(x, y - 1, z); push(x, y, z + 1); push(x, y, z - 1);
      }
      const floating: string[] = [];
      g.forEach((x, y, z, c) => {
        if (g.isBlock(x, y, z) && !seen.has(g.index(x, y, z))) floating.push(`${BLOCKS[c].name}@${x},${y},${z}`);
      });
      expect(floating.slice(0, 30)).toEqual([]);
    });

    it('stays inside its glow budget and still shows a light at night', () => {
      const glow = measureGlow(p.grid, p.propPlacements);
      expect(glow.blocks).toBeLessThanOrEqual(glowBudget(p.footprint));
      expect(glow.props).toBeLessThanOrEqual(PROP_LIGHT_BUDGET);
      expect(glow.biggestFire).toBeLessThanOrEqual(FIRE_CLUSTER_BUDGET);
      expect(glow.blocks + glow.props).toBeGreaterThanOrEqual(2);
      for (const c of p.campfireSpots) expect(EMISSIVE[p.grid.get(c.x, c.y, c.z)] >= 1 || p.propPlacements.some((q) => getProp(q.propId).emissive && Math.hypot(q.x + 1 - c.x, q.y - c.y, q.z + 1 - c.z) < 2.5), c.name).toBe(true);
    });

    it('is furnished with real micro-props that stand on something and pass through nothing', () => {
      expect(p.propPlacements.length).toBeGreaterThanOrEqual(1);
      const taken = new Map<string, string>();
      for (const q of p.propPlacements) {
        const def = getProp(q.propId), box = propBounds(def, q), at = `${q.propId}@${q.x},${q.y},${q.z}`;
        if (q.variant !== undefined) expect(Object.keys(def.variants ?? {})).toContain(q.variant);
        expect([0, 1, 2, 3]).toContain(q.rot);
        const eps = 1e-6;
        let held = 0;
        for (let y = Math.floor(box.min.y + eps); y < box.max.y - eps; y++)
          for (let z = Math.floor(box.min.z + eps); z < box.max.z - eps; z++)
            for (let x = Math.floor(box.min.x + eps); x < box.max.x - eps; x++) {
              const c = p.grid.get(x, y, z);
              expect(c, `${at} runs into ${BLOCKS[c]?.name ?? 'land'} at ${x},${y},${z}`).toBe(CarveAir);
              if (y === Math.floor(box.min.y + eps) && def.mount !== 'ceiling') {
                expect(p.grid.isBlock(x, y - 1, z), `${at} hangs over ${x},${y - 1},${z}`).toBe(true);
                held++;
              }
              if (y === Math.ceil(box.max.y - eps) - 1 && def.mount === 'ceiling' && p.grid.isBlock(x, y + 1, z)) held++;
            }
        expect(held, `${at} support`).toBeGreaterThan(0);
        for (const c of barrierCells(def, q)) {
          const k = `${c.x},${c.y},${c.z}`;
          expect(taken.get(k), `${at} overlaps`).toBeUndefined();
          taken.set(k, at);
        }
      }
    });

    it('has the anchors an encounter needs, each with a name of its own', () => {
      expect(p.enemySpawns.length).toBeGreaterThanOrEqual(1);
      expect(p.lootSpots.length).toBeGreaterThanOrEqual(2);
      if (p.family === 'outlaw') expect(p.bossSpawn).toBeDefined();
      if (p.entries.some((e) => e.carts)) expect(p.cartHitchSpots.length).toBeGreaterThanOrEqual(1);
      const names = p.spots.map((s) => s.name);
      expect(new Set(names).size).toBe(names.length);
      const anchors = [...p.enemySpawns, ...(p.bossSpawn ? [p.bossSpawn] : []), ...p.lootSpots, ...p.cartHitchSpots];
      for (const a of anchors) expect(names).toContain(a.name);
      // Two enemies never wake up in the same voxel.
      const cells = [...p.enemySpawns, ...(p.bossSpawn ? [p.bossSpawn] : [])].map((s) => `${s.x},${s.y},${s.z}`);
      expect(new Set(cells).size).toBe(cells.length);
    });

    it('has entries that are full-width openings over solid ground, matched by standard sockets', () => {
      expect(p.sockets.length).toBe(p.entries.length);
      for (const e of p.entries) {
        expect(e.width % 2).toBe(1);
        if (e.carts) expect(e.width).toBeGreaterThanOrEqual(5);
        const [dx, dz] = { N: [0, 1], S: [0, -1], W: [1, 0], E: [-1, 0] }[e.side];
        // Two voxels deep: a jamb just behind the edge snags a cart as surely as one on it.
        for (const [x, z] of entryColumns(p, e)) for (const k of [0, 1]) {
          expect(SOLID[p.grid.get(x + dx * k, p.groundY, z + dz * k)], `${e.side} sill`).toBe(1);
          for (let h = 1; h <= e.height; h++) expect(p.grid.get(x + dx * k, p.groundY + h, z + dz * k), `${e.side} ${x},${h},${z}`).toBe(CarveAir);
        }
      }
    });

    for (const r of ROTATIONS) {
      it(`rotation ${r}, on wooded hills: everyone can stand at their post and walk in from open country`, () => {
        const { world, stamp } = place(p, r);
        const size = rotatedDims(p.dims, r);
        expect(stamp.min.x >= AT && stamp.max.x < AT + size.x && stamp.min.z >= AT && stamp.max.z < AT + size.z).toBe(true);
        for (const s of p.sockets) for (const c of socketCells(stamp, s)) expect(world.getBlock(c.x, c.y, c.z)).toBe(BlockId.Air);
        for (const e of p.entries) {
          const from = outsideOf(world, stamp, e, 14);
          for (const spot of p.spots) {
            const at = anchorToWorld(stamp, spot);
            expect(isStandable(world, at.x, at.y, at.z), `${spot.name} standable`).toBe(true);
            expect(reaches(world, from, at), `${e.side} -> ${spot.name}`).toBe(spot.access === 'open');
            if (spot.access === 'open') expect(reaches(world, at, from), `${spot.name} -> ${e.side}`).toBe(true);
          }
        }
      });
    }

    it('shuts locked spots behind a fixture that lets you in once it is gone', () => {
      const locked = p.spots.filter((s) => s.access === 'locked');
      if (locked.length) expect(p.fixtures.length).toBeGreaterThan(0);
      for (const f of p.fixtures) {
        let blocks = 0;
        for (let y = f.min.y; y <= f.max.y; y++) for (let z = f.min.z; z <= f.max.z; z++) for (let x = f.min.x; x <= f.max.x; x++) if (p.grid.isBlock(x, y, z)) blocks++;
        expect(blocks, f.name).toBeGreaterThan(0);
      }
      const { world, stamp } = place(p);
      openFixtures(world, stamp);
      const from = outsideOf(world, stamp, p.entries[0], 6);
      for (const s of locked) expect(reaches(world, from, anchorToWorld(stamp, s)), s.name).toBe(true);
    });

    for (const e of p.entries.filter((q) => q.carts)) {
      it(`a cart rolls in from the ${e.side} road to a hitch spot without scraping anything`, () => {
        const { world, stamp } = place(p);
        // The cart is 3 x 3 x 3: every cell of it must be free, and it climbs one step at a time.
        const fits = (c: Cell): boolean => {
          for (let dy = 0; dy < 3; dy++) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
            if (world.isSolid(c.x + dx, c.y + (dx || dz ? Math.max(dy, 1) : dy), c.z + dz)) return false;
          }
          return isStandable(world, c.x, c.y, c.z);
        };
        const start = outsideOf(world, stamp, e, 12);
        expect(fits(start)).toBe(true);
        const seen = new Set<string>(), stack = [start];
        while (stack.length) {
          const c = stack.pop()!;
          const k = `${c.x},${c.y},${c.z}`;
          if (seen.has(k)) continue;
          seen.add(k);
          for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const dy of [0, 1, -1]) {
            const n = { x: c.x + dx, y: c.y + dy, z: c.z + dz };
            if (Math.abs(n.x - start.x) < 45 && Math.abs(n.z - start.z) < 45 && fits(n)) stack.push(n);
          }
        }
        for (const h of p.cartHitchSpots) {
          const at = anchorToWorld(stamp, h);
          for (let dy = 0; dy < 3; dy++) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
            expect(world.isSolid(at.x + dx, at.y + dy, at.z + dz), `${h.name} clearance ${dx},${dy},${dz}`).toBe(false);
          }
          expect(seen.has(`${at.x},${at.y},${at.z}`), `${e.side} -> ${h.name}`).toBe(true);
        }
      });
    }

    it('blows up, repairs and clears away like any other building', () => {
      const world = hills(), before = world.snapshot();
      const at = { x: AT, y: siteGroundY(world, p, AT, AT, 1), z: AT };
      const stamp = stampSetPiece(world, p, at, 1);
      const registry = new PrefabRegistry(world);
      const info = registerStamp(registry, world, stamp);
      expect(info.totalVoxels).toBe(stamp.voxels.size);
      world.carveSphere(AT + 11, at.y + 2, AT + 8, 7);
      expect(registry.integrity(info.id)).toBeLessThan(1);
      registry.repairAll();
      for (const [i, id] of stamp.voxels) if (world.data[i] !== id) throw new Error(`voxel ${i} not repaired`);
      for (const i of stamp.carved) if (world.data[i] !== BlockId.Air) throw new Error('room filled in');
      registry.dispose();

      const fresh = hills();
      removeStamp(fresh, stampSetPiece(fresh, p, at, 1));
      expect(same(fresh.data, before)).toBe(true);
    });

    it('stands on footings: no apron voxel hangs over a dip', () => {
      const { world, stamp } = place(p);
      for (let z = 0; z < p.dims.z; z++)
        for (let x = 0; x < p.dims.x; x++) {
          if (!p.grid.isBlock(x, p.groundY, z)) continue;
          const c = anchorToWorld(stamp, { x, y: p.groundY, z });
          const below = p.groundY > 0 && p.grid.get(x, p.groundY - 1, z) === CarveAir;
          if (!below) expect(world.isSolid(c.x, c.y - 1, c.z), `${x},${z}`).toBe(true);
        }
    });

    it('also works with the plain stampBlueprint on level ground', () => {
      const world = meadow();
      const stamp = stampBlueprint(world, p, { x: AT, y: 8 - p.groundY, z: AT });
      const s = p.spots.find((q) => q.access === 'open')!;
      const at = anchorToWorld(stamp as SetPieceStamp, s);
      expect(isStandable(world, at.x, at.y, at.z)).toBe(true);
    });
  });
}

describe('carved places', () => {
  /** Air cells connected to a feet cell, below a ceiling height. */
  function roomOf(p: WildernessSetPiece, from: LocalCell, maxY: number): LocalCell[] {
    const seen = new Set<number>(), out: LocalCell[] = [], stack = [from];
    while (stack.length) {
      const c = stack.pop()!;
      if (c.y > maxY || !p.grid.inside(c.x, c.y, c.z) || p.grid.get(c.x, c.y, c.z) !== CarveAir || seen.has(p.grid.index(c.x, c.y, c.z))) continue;
      seen.add(p.grid.index(c.x, c.y, c.z));
      out.push(c);
      for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) stack.push({ x: c.x + dx, y: c.y + dy, z: c.z + dz });
    }
    return out;
  }

  it('the temple crypt is a real room under the altar, lined, lit and high enough to fight in', () => {
    const p = getSetPiece('cultist_eclipse_temple'), g = p.grid;
    const boss = p.bossSpawn!;
    expect(boss.y).toBeLessThan(p.groundY);
    const room = roomOf(p, boss, 5);
    expect(room.length).toBeGreaterThan(450);
    // Right beneath the altar's crystal.
    let altar: LocalCell | null = null;
    g.forEach((x, y, z, c) => { if (c === BlockId.SpiritLantern && x === 11 && y > p.groundY + 5 && y < p.groundY + 10) altar = { x, y, z }; });
    expect(room.some((c) => c.x === altar!.x + 1 && Math.abs(c.z - altar!.z) <= 2)).toBe(true);
    // 4+ clear above every spot in it, and rock, not land, all around.
    for (const s of p.spots.filter((q) => q.y < p.groundY)) for (let h = 0; h < 4; h++) expect(g.get(s.x, s.y + h, s.z), `${s.name} +${h}`).toBe(CarveAir);
    for (const c of room) for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      expect(g.get(c.x + dx, c.y + dy, c.z + dz), `lining at ${c.x + dx},${c.y + dy},${c.z + dz}`).not.toBe(Unchanged);
    }
    let lights = 0;
    g.forEach((_x, y, _z, c) => { if (c < CarveAir && y < p.groundY && EMISSIVE[c] >= 1) lights++; });
    expect(lights).toBeGreaterThanOrEqual(4);
  });

  it('the stair to the crypt has 4 voxels of headroom on every tread', () => {
    const p = getSetPiece('cultist_eclipse_temple');
    const { world, stamp } = place(p, 0, meadow());
    const path = findPath(world, anchorToWorld(stamp, p.lootSpots.find((l) => l.name === 'altar offerings')!), anchorToWorld(stamp, p.bossSpawn!), { goalSnap: 0, allowDrop: 1, maxExpansions: 80000 });
    expect(path.reachable).toBe(true);
    for (const c of path.cells) for (let h = 0; h < 4; h++) expect(world.isSolid(c.x, c.y + h, c.z), `${c.x},${c.y + h},${c.z}`).toBe(false);
  });

  it('the den is hollow, sunken, and wide enough at the mouth for a charge', () => {
    const p = getSetPiece('wilderness_beast_den'), g = p.grid, boss = p.bossSpawn!;
    expect(boss.y).toBeLessThanOrEqual(p.groundY);
    // The hollow alone, not the yard: cells with rock overhead.
    const hollow = roomOf(p, boss, p.groundY + 7).filter((c) => c.z <= 13);
    expect(hollow.length).toBeGreaterThan(250);
    for (let h = 0; h < 5; h++) expect(g.get(boss.x, boss.y + h, boss.z)).toBe(CarveAir);
    let roof = 0;
    for (let y = boss.y; y < g.h; y++) if (g.isBlock(boss.x, y, boss.z)) roof++;
    expect(roof).toBeGreaterThan(0);
    for (let z = 14; z <= 18; z++) for (let x = 8; x <= 14; x++) for (let y = 1; y <= 4; y++) expect(g.get(x, p.groundY + y, z), `mouth ${x},${y},${z}`).toBe(CarveAir);
    // A boulder really does hang over it.
    for (let x = 8; x <= 14; x++) expect(g.isBlock(x, p.groundY + 7, 16), `arch ${x}`).toBe(true);
    // Ambush yard: nothing at chest height on the way in.
    for (let z = 19; z < 23; z++) for (let x = 9; x <= 13; x++) expect(g.get(x, p.groundY + 1, z)).toBe(CarveAir);
  });
});

describe('siting', () => {
  it('turns down cliffs, lakes and the edge of the world', () => {
    const p = getSetPiece('spirit_vein_clearing');
    const world = meadow();
    const at = { x: AT, y: 8, z: AT };
    expect(siteProblem(world, p, at)).toBeNull();
    expect(siteProblem(world, p, { ...at, x: SIZE - 5 })).toMatch(/outside/);
    expect(siteProblem(world, getSetPiece('cultist_eclipse_temple'), { ...at, y: 6 })).toMatch(/bedrock/);
    world.fill(AT, 9, AT, AT + 6, 9 + MAX_RELIEF, AT + 22, BlockId.Stone);
    expect(siteProblem(world, p, at)).toBe('too steep');
    const lake = meadow();
    lake.fill(AT, 8, AT, AT + 10, 8, AT + 22, BlockId.Water);
    expect(siteProblem(lake, p, at)).toBe('under water');
  });

  it('fells whole trees and leaves no canopy hanging over the site', () => {
    const { world, stamp } = place(getSetPiece('ruined_watchtower'));
    const wild = hills();
    let felled = 0;
    for (let z = AT; z < AT + 15; z++) for (let x = AT; x < AT + 15; x++) for (let y = 1; y < 40; y++) {
      const i = world.index(x, y, z);
      if (wild.data[i] === BlockId.PineLeaves && !stamp.voxels.has(i)) {
        if (world.data[i] !== BlockId.PineLeaves) felled++;
        else expect(world.data[world.index(x, landY(world, x, z) + 1, z)], `orphaned canopy at ${x},${y},${z}`).not.toBe(BlockId.PineLeaves);
      }
    }
    expect(felled).toBeGreaterThan(8);
  });
});
