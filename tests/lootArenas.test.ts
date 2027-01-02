/** Loot, relic and shop props, and the two open-air boss arenas. */
import { describe, expect, it } from 'vitest';
import { findPath, isStandable } from '../src/npc/Pathfinder';
import { BLOCKS, BLOCK_COUNT, BlockId, EMISSIVE, INDESTRUCTIBLE, SOLID } from '../src/voxel/blocks';
import { meshChunk } from '../src/voxel/ChunkMesher';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { VoxelWorld } from '../src/voxel/VoxelWorld';
import {
  ARENAS, ARENA_GLOW_BUDGET, ARENA_MIN_AIR, ARENA_MIN_SPAN, LOOT_PROPS, arenaGlow, arenaOriginY, arenaProps, getArena, lootProp, stampArena,
  type ArenaBlueprint,
} from '../src/voxel/lootArenas';
import {
  CarveAir, PALETTE_THEME_IDS, ROTATIONS, Unchanged, localToWorld, registerStamp, removeStamp, rotatedDims, socketCells, surfaceOriginY, type Rotation,
} from '../src/voxel/prefabs';
import { PROPS } from '../src/voxel/props/catalog';
import { barrierCells } from '../src/voxel/props/field';
import { meshMicroGrid } from '../src/voxel/props/mesher';
import { propBounds } from '../src/voxel/props/placement';
import { MICRO, buildGrid, footprintOf } from '../src/voxel/props/schema';

type Cell = { x: number; y: number; z: number };

// ============================================================================ props

/** id -> [most triangles, most glowing cells, strongest glow], over every state of the prop. */
const PROP_BUDGET: Record<string, [number, number, number]> = {
  dragon_hoard_pile: [1700, 3, 1],
  overflowing_treasure_chest: [1300, 0, 0],
  ripening_spirit_crystal: [1400, 80, 1],
  boss_scroll_case: [1300, 0, 0],
  bronze_incense_cauldron: [1300, 3, 1.7],
  carpenter_drafting_bench: [1700, 0, 0],
  tailor_mannequin_stand: [900, 0, 0],
  silk_bolt_rack: [1700, 0, 0],
  ornamental_folding_screen: [1400, 0, 0],
  porcelain_vase_stand: [450, 0, 0],
};
const STATES = LOOT_PROPS.flatMap((def) => [undefined, ...Object.keys(def.variants ?? {})].map((variant) => ({ label: variant ? `${def.id}:${variant}` : def.id, def, variant })));

describe('loot, relic and shop props', () => {
  it('are the ten that were asked for, and clash with nothing in the town catalog', () => {
    expect(LOOT_PROPS.map((p) => p.id).sort()).toEqual(Object.keys(PROP_BUDGET).sort());
    const taken = new Set(PROPS.flatMap((p) => [p.id, p.name]));
    for (const p of LOOT_PROPS) {
      expect(taken.has(p.id) || taken.has(p.name), p.id).toBe(false);
      expect(lootProp(p.id)).toBe(p);
    }
    expect(lootProp('carved_bed').id).toBe('carved_bed');
    expect(() => lootProp('vending_machine')).toThrow(/unknown prop/);
  });

  it.each(STATES)('$label is deterministic, fills its box and is rich enough to read', ({ def, variant }) => {
    const a = buildGrid(def, variant), b = buildGrid(def, variant);
    expect([a.cells, a.glow, [...a.facePaint]]).toEqual([b.cells, b.glow, [...b.facePaint]]);
    const lo = [Infinity, Infinity, Infinity], hi = [-1, -1, -1];
    a.forEach((x, y, z) => [x, y, z].forEach((v, i) => { lo[i] = Math.min(lo[i], v); hi[i] = Math.max(hi[i], v); }));
    expect(lo).toEqual([0, 0, 0]);
    expect(hi).toEqual([a.dims.x - 1, a.dims.y - 1, a.dims.z - 1]);
    const colors = new Set([...a.cells, ...a.facePaint.values()]);
    colors.delete(-1);
    expect(colors.size).toBeGreaterThanOrEqual(6);
    // Furniture-sized beside a 1.8-voxel cultivator.
    expect(Math.max(a.dims.x, a.dims.z) * MICRO).toBeLessThanOrEqual(4);
    expect(a.dims.y * MICRO).toBeLessThanOrEqual(3);
    expect(def.footprintVoxels).toEqual(footprintOf(def.dims));
    // A variant never needs more floor than the prop it stands in for.
    const f = footprintOf(a.dims);
    expect(f.w <= def.footprintVoxels.w && f.d <= def.footprintVoxels.d).toBe(true);
  });

  it.each(STATES)('$label has no floating pieces', ({ def, variant }) => {
    const g = buildGrid(def, variant), seen = new Set<number>(), stack: [number, number, number][] = [];
    const visit = (x: number, y: number, z: number): void => {
      if (!g.has(x, y, z) || seen.has(g.index(x, y, z))) return;
      seen.add(g.index(x, y, z));
      stack.push([x, y, z]);
    };
    for (let x = 0; x < g.dims.x; x++) for (let z = 0; z < g.dims.z; z++) visit(x, 0, z);
    while (stack.length) {
      const [x, y, z] = stack.pop()!;
      // Joined by a face or an edge, the rule the town catalog keeps.
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) if (Math.abs(i) + Math.abs(j) + Math.abs(k) <= 2) visit(x + i, y + j, z + k);
    }
    const floating: string[] = [];
    g.forEach((x, y, z) => { if (!seen.has(g.index(x, y, z))) floating.push(`${x},${y},${z}`); });
    expect(floating).toEqual([]);
  });

  it.each(STATES)('$label keeps its triangle and glow budget', ({ def, variant }) => {
    const g = buildGrid(def, variant), [tris, cells, level] = PROP_BUDGET[def.id];
    expect(meshMicroGrid(g).quadCount * 2).toBeLessThanOrEqual(tris);
    const lit = [...g.glow].filter((v) => v > 0);
    expect(lit.length).toBeLessThanOrEqual(cells);
    expect(Math.max(0, ...lit)).toBeLessThanOrEqual(level + 1e-6);
    expect(lit.length > 0).toBe(def.emissive === true);
  });

  it('only the vase is loose: a kick moves it, one cut breaks it', () => {
    expect(LOOT_PROPS.filter((p) => p.movable).map((p) => p.id)).toEqual(['porcelain_vase_stand']);
    const vase = lootProp('porcelain_vase_stand');
    expect(vase.category).toBe('loose');
    expect(vase.movable!.mass).toBeLessThan(2);
    expect(vase.movable!.breaks).toEqual({ blast: 1, heavy: true, bladeHits: 1 });
    expect(vase.footprintVoxels).toEqual({ w: 1, d: 1 });
  });

  it('a spirit crystal grows taller and brighter as it ripens', () => {
    const [budding, ripening, ripe] = ['budding', 'ripening', undefined].map((v) => buildGrid(lootProp('ripening_spirit_crystal'), v));
    const light = (g: typeof ripe): number => g.glow.reduce((a, v) => a + v, 0);
    expect(budding.dims.y < ripening.dims.y && ripening.dims.y < ripe.dims.y).toBe(true);
    expect(light(budding) < light(ripening) && light(ripening) < light(ripe)).toBe(true);
  });
});

// ============================================================================ arenas

const TURF = 12;
/** Level grass, top layer at y = TURF. */
function meadow(): VoxelWorld {
  const w = new VoxelWorld(96, 64, 96);
  w.fillRaw(0, 1, 0, 95, TURF - 1, 95, BlockId.Dirt);
  w.fillRaw(0, TURF, 0, 95, TURF, 95, BlockId.Grass);
  return w;
}
const originOf = (a: ArenaBlueprint): Cell => ({ x: 16, y: arenaOriginY(a, TURF + 1), z: 16 });
const cells = (a: ArenaBlueprint): [string, Cell][] => [
  ['entrance', a.anchors.entrance], ['playerStart', a.anchors.playerStart], ['bossSpot', a.anchors.bossSpot], ['lootSpot', a.anchors.lootSpot],
  ...a.anchors.perches.map((p, i): [string, Cell] => [`perch ${i}`, p]), ...a.spots.map((s): [string, Cell] => [s.name, s]),
];
/** id -> most triangles in the world mesh, most haloed blocks. */
const ARENA_BUDGET: Record<string, [number, number]> = {
  spirit_peach_ridge_clearing: [40000, 16],
  sunken_eclipse_sanctum: [36000, 24],
};

describe('boss arenas', () => {
  it('are the two that were asked for', () => {
    expect(ARENAS.map((a) => a.id)).toEqual(['spirit_peach_ridge_clearing', 'sunken_eclipse_sanctum']);
    expect(() => getArena('car_park' as never)).toThrow(/unknown arena/);
  });

  for (const a of ARENAS) describe(a.id, () => {
    const g = a.grid;

    it('has a dead-flat floor of at least 25 x 25 with nothing whatever in the air over it', () => {
      const { min, max } = a.clear;
      expect(max.x - min.x + 1).toBeGreaterThanOrEqual(ARENA_MIN_SPAN);
      expect(max.z - min.z + 1).toBeGreaterThanOrEqual(ARENA_MIN_SPAN);
      expect(max.y - min.y + 1).toBeGreaterThanOrEqual(ARENA_MIN_AIR);
      expect(min.y).toBe(1);
      expect(max.y).toBe(a.dims.y - 1); // open to the sky
      for (let z = min.z; z <= max.z; z++)
        for (let x = min.x; x <= max.x; x++) {
          expect(g.isBlock(x, 0, z) && SOLID[g.get(x, 0, z)] === 1, `floor ${x},${z}`).toBe(true);
          // Carved, not merely left alone: it stays open when the arena is cut into a hillside.
          for (let y = min.y; y <= max.y; y++) if (g.get(x, y, z) !== CarveAir) throw new Error(`${x},${y},${z} is not clear`);
        }
      // Nothing of the furniture stands in it either.
      for (const p of a.props) {
        const b = propBounds(lootProp(p.propId), p);
        expect(b.max.x <= min.x || b.min.x >= max.x + 1 || b.max.z <= min.z || b.min.z >= max.z + 1, p.propId).toBe(true);
      }
    });

    it('uses only destructible blocks, every one joined face to face to the ground', () => {
      const seen = new Set<number>(), stack: number[][] = [];
      const visit = (x: number, y: number, z: number): void => {
        if (!g.isBlock(x, y, z) || seen.has(g.index(x, y, z))) return;
        seen.add(g.index(x, y, z));
        stack.push([x, y, z]);
      };
      for (let z = 0; z < g.d; z++) for (let x = 0; x < g.w; x++) visit(x, 0, z);
      while (stack.length) {
        const [x, y, z] = stack.pop()!;
        visit(x + 1, y, z); visit(x - 1, y, z); visit(x, y + 1, z); visit(x, y - 1, z); visit(x, y, z + 1); visit(x, y, z - 1);
      }
      const floating: string[] = [], bad: string[] = [];
      let top = 0;
      g.forEach((x, y, z, c) => {
        if (c === CarveAir || c === Unchanged) return;
        top = Math.max(top, y);
        if (!(c > 0 && c < BLOCK_COUNT) || INDESTRUCTIBLE[c]) bad.push(`${c}@${x},${y},${z}`);
        if (!seen.has(g.index(x, y, z))) floating.push(`${BLOCKS[c].name}@${x},${y},${z}`);
      });
      expect(floating.slice(0, 20)).toEqual([]);
      expect(bad).toEqual([]);
      expect(a.dims.y - 1 - top).toBeLessThanOrEqual(2);
    });

    it('stays inside its glow budget in every palette', () => {
      const n = arenaGlow(a);
      expect(n).toBeGreaterThanOrEqual(4);
      expect(n).toBeLessThanOrEqual(ARENA_BUDGET[a.id][1]);
      expect(ARENA_BUDGET[a.id][1]).toBeLessThanOrEqual(ARENA_GLOW_BUDGET);
      for (const theme of PALETTE_THEME_IDS) {
        const stamp = stampArena(meadow(), a, originOf(a), 0, theme);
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
      stampArena(w, a, originOf(a));
      expect(count(w) - before).toBeLessThanOrEqual(ARENA_BUDGET[a.id][0]);
    });

    it.each(ROTATIONS.map((r) => [r]))('rotation %i: a wide way in leads to every spot on foot, and every anchor can be stood on', (r: Rotation) => {
      const w = meadow(), origin = originOf(a), stamp = stampArena(w, a, origin, r);
      const dims = rotatedDims(a.dims, r);
      expect(stamp.min.x >= origin.x && stamp.max.x < origin.x + dims.x && stamp.min.z >= origin.z && stamp.max.z < origin.z + dims.z).toBe(true);
      for (const c of socketCells(stamp, a.sockets[0])) expect(w.getBlock(c.x, c.y, c.z)).toBe(BlockId.Air);
      for (const [name, c] of cells(a)) {
        const p = localToWorld(stamp, c.x, c.y, c.z);
        expect(isStandable(w, p.x, p.y, p.z), name).toBe(true);
      }
      const from = localToWorld(stamp, a.anchors.entrance.x, a.anchors.entrance.y, a.anchors.entrance.z);
      expect(from.y).toBe(TURF + 1); // level with the land
      for (const key of ['playerStart', 'bossSpot', 'lootSpot'] as const) {
        const c = a.anchors[key], to = localToWorld(stamp, c.x, c.y, c.z);
        for (const [s, e] of [[from, to], [to, from]]) expect(findPath(w, s, e, { goalSnap: 0, allowDrop: 1, maxExpansions: 60000 }).reachable, key).toBe(true);
      }
    });

    it('has a way in at least five wide and six high, all the way to the floor', () => {
      const { entrance, playerStart } = a.anchors;
      for (let z = playerStart.z; z <= entrance.z; z++)
        for (let x = entrance.x - 2; x <= entrance.x + 2; x++) {
          let floor = a.groundY;
          while (floor > 0 && !g.isBlock(x, floor, z)) floor--;
          for (let y = floor + 1; y <= floor + 6; y++) expect(g.isBlock(x, y, z), `${x},${y},${z}`).toBe(false);
        }
    });

    it('gives a leaper room on every perch and a hovering body open air', () => {
      expect(a.anchors.perches.length).toBeGreaterThanOrEqual(3);
      for (const p of a.anchors.perches)
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
          expect(g.isBlock(p.x + dx, p.y - 1, p.z + dz), `footing ${p.x + dx},${p.z + dz}`).toBe(true);
          for (let y = p.y; y < p.y + 4; y++) expect(g.isBlock(p.x + dx, y, p.z + dz), `headroom ${p.x + dx},${y},${p.z + dz}`).toBe(false);
        }
      for (const h of a.anchors.hoverSpots) {
        expect(h.x >= a.clear.min.x + 2 && h.x <= a.clear.max.x - 2 && h.z >= a.clear.min.z + 2 && h.z <= a.clear.max.z - 2).toBe(true);
        expect(h.y).toBeLessThan(ARENA_MIN_AIR);
      }
    });

    it.each(ROTATIONS.map((r) => [r]))('rotation %i: its props stand on solid blocks and in nothing', (r: Rotation) => {
      const w = meadow(), origin = originOf(a);
      stampArena(w, a, origin, r);
      const placed = arenaProps(a, origin, r);
      expect(placed).toHaveLength(a.props.length);
      for (const p of placed) {
        const def = lootProp(p.propId), b = propBounds(def, p), at = `${p.propId} ${p.x},${p.y},${p.z}`;
        for (let y = Math.floor(b.min.y); y < b.max.y; y++) for (let z = Math.floor(b.min.z); z < b.max.z; z++) for (let x = Math.floor(b.min.x); x < b.max.x; x++) expect(w.isSolid(x, y, z), at).toBe(false);
        for (const c of barrierCells(def, p)) if (c.y === p.y) expect(w.isSolid(c.x, c.y - 1, c.z), `${at} footing`).toBe(true);
      }
    });

    it('comes down under a blast and the hammer puts every block back', () => {
      const w = meadow(), before = w.snapshot(), stamp = stampArena(w, a, originOf(a), 1);
      const registry = new PrefabRegistry(w), info = registerStamp(registry, w, stamp);
      expect(info.totalVoxels).toBe(stamp.voxels.size);
      for (const [x, z] of [[24, 24], [45, 20], [70, 45]]) w.carveSphere(x, TURF + 4, z, 8);
      expect(registry.integrity(info.id)).toBeLessThan(0.97);
      registry.repairAll();
      for (const [i, id] of stamp.voxels) if (w.getBlockByIndex(i) !== id) throw new Error(`voxel ${i} not repaired`);
      for (const i of stamp.carved) if (w.getBlockByIndex(i) !== BlockId.Air) throw new Error('the floor space was filled in');
      registry.dispose();
      const again = meadow();
      removeStamp(again, stampArena(again, a, originOf(a), 1));
      expect(again.snapshot()).toEqual(before);
    });

    it('sets its rim into the turf on a real plot', () => {
      const w = meadow(), y = arenaOriginY(a, surfaceOriginY(w, a, 16, 16));
      expect(y + a.groundY).toBe(TURF);
    });
  });

  it('the sanctum is sunken: three steps down from the land to the court', () => {
    const a = getArena('sunken_eclipse_sanctum');
    expect(a.groundY).toBe(3);
    expect(a.anchors.entrance.y - a.anchors.bossSpot.y).toBe(3);
  });
});

describe('headless purity', () => {
  const RAW = import.meta.glob('../src/voxel/lootArenas/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

  it.each(Object.entries(RAW))('%s uses no three.js, DOM, clock or random source', (_path, source) => {
    const code = source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
    expect(code).not.toMatch(/from\s+['"]three|import\s*\(|require\s*\(/);
    // `props/index.ts` pulls the renderer in: this pack goes to the headless modules directly.
    expect(code).not.toMatch(/from\s+['"]([^'"]*(renderer|DynamicProps)|\.\.\/props(\/index)?)['"]/);
    expect(code).not.toMatch(/\b(document|window|navigator|performance)\s*\.|Math\.random|Date\.now|new Date/);
  });
});
