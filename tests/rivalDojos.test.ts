/** Two rival martial school compounds: shape, footing, anchors, furniture, light, and repair. */
import { describe, expect, it } from 'vitest';
import { findPath, isStandable } from '../src/npc/Pathfinder';
import { BLOCKS, BLOCK_COUNT, BlockId, EMISSIVE, INDESTRUCTIBLE, SOLID } from '../src/voxel/blocks';
import { meshChunk } from '../src/voxel/ChunkMesher';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { VoxelWorld } from '../src/voxel/VoxelWorld';
import {
  DOJOS, DOJO_D, DOJO_GLOW_BUDGET, DOJO_MIN_CEILING, DOJO_W, HALL, YARD, dojoAnchors, dojoGlow, dojoOriginY, dojoProps, getDojo, stampDojo, type DojoAnchors, type DojoBlueprint,
} from '../src/voxel/rivalDojos';
import {
  CarveAir, PALETTE_THEME_IDS, ROTATIONS, Unchanged, registerStamp, removeStamp, rotatedDims, socketCells, surfaceOriginY, type Rotation,
} from '../src/voxel/prefabs';
import { PROPS, getProp } from '../src/voxel/props/catalog';
import { barrierCells } from '../src/voxel/props/field';
import { propBounds } from '../src/voxel/props/placement';

type Cell = { x: number; y: number; z: number };
const TURF = 12, O = 16;

/** Level grass, top layer at y = TURF. */
function meadow(): VoxelWorld {
  const w = new VoxelWorld(80, 64, 80);
  w.fillRaw(0, 1, 0, 79, TURF - 1, 79, BlockId.Dirt);
  w.fillRaw(0, TURF, 0, 79, TURF, 79, BlockId.Grass);
  return w;
}
const originOf = (d: DojoBlueprint): Cell => ({ x: O, y: dojoOriginY(d, TURF + 1), z: O });
const list = (a: DojoAnchors): [string, Cell][] => Object.entries(a).flatMap(([k, v]) => (Array.isArray(v) ? v.map((c, i): [string, Cell] => [`${k}[${i}]`, c]) : [[k, v as Cell] as [string, Cell]]));
/** Most triangles each compound may add to the world mesh. */
const TRIANGLES: Record<string, number> = { iron_fist_foundry_dojo: 16000, bamboo_mist_sword_dojo: 20000 };

/** A compound with its furniture's collision laid, as the game has it. */
function furnished(d: DojoBlueprint, r: Rotation): VoxelWorld {
  const w = meadow(), origin = originOf(d);
  stampDojo(w, d, origin, r);
  for (const p of dojoProps(d, origin, r)) for (const c of barrierCells(getProp(p.propId), p)) w.setBlock(c.x, c.y, c.z, BlockId.Barrier);
  return w;
}

it('there are two schools on one plot size and one anchor contract', () => {
  expect(DOJOS.map((d) => d.id)).toEqual(['iron_fist_foundry_dojo', 'bamboo_mist_sword_dojo']);
  expect(() => getDojo('bowling_alley' as never)).toThrow(/unknown dojo/);
  const keys = ['dummySpots', 'discipleSpots', 'gateEntry', 'masterSpot', 'meditationSpot', 'sparringCenter', 'steleSpot', 'workbenchSpot'].sort();
  for (const d of DOJOS) {
    expect(Object.keys(d.anchors).sort()).toEqual(keys);
    expect(d.anchors.discipleSpots).toHaveLength(4);
    expect(d.anchors.dummySpots).toHaveLength(3);
    expect([d.dims.x, d.dims.z]).toEqual([DOJO_W, DOJO_D]);
    expect(d.footprint).toBe(DOJOS[0].footprint);
  }
  const [iron, bamboo] = DOJOS.map((d) => d.anchors.sparringCenter.y);
  expect(iron).toBe(YARD + 1 - 3); // three steps down into the pit
  expect(bamboo).toBe(YARD + 2); // one step up on to the stage
});

for (const d of DOJOS) describe(d.id, () => {
  const g = d.grid, a = d.anchors;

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
    expect(d.dims.y - 1 - top).toBeLessThanOrEqual(2);
  });

  it('holds its water: no pond cell leaks sideways or down', () => {
    const leaks: string[] = [];
    g.forEach((x, y, z, c) => {
      if (c !== BlockId.Water || y > YARD - 1) return; // the fall itself hangs free
      for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, -1, 0]]) if (!g.isBlock(x + dx, y + dy, z + dz)) leaks.push(`${x},${y},${z}`);
    });
    expect(leaks).toEqual([]);
  });

  it('has a flat sparring floor under open sky', () => {
    const { min, max } = d.sparring;
    expect(max.x - min.x + 1).toBeGreaterThanOrEqual(9);
    expect(max.z - min.z + 1).toBeGreaterThanOrEqual(9);
    for (let z = min.z; z <= max.z; z++) for (let x = min.x; x <= max.x; x++) {
      expect(SOLID[g.get(x, min.y - 1, z)], `floor ${x},${z}`).toBe(1);
      for (let y = min.y; y < d.dims.y; y++) if (g.isBlock(x, y, z)) throw new Error(`${x},${y},${z} is not clear`);
    }
    // Side to side through the middle it is fifteen wide.
    for (let t = -7; t <= 7; t++) for (const [x, z] of [[a.sparringCenter.x + t, a.sparringCenter.z], [a.sparringCenter.x, a.sparringCenter.z + t]]) {
      expect(g.isBlock(x, min.y - 1, z) && !g.isBlock(x, min.y, z) && !g.isBlock(x, min.y + 1, z), `${x},${z}`).toBe(true);
    }
  });

  it('has a ceiling of at least six over the whole hall floor', () => {
    const { min, max } = d.hall;
    for (let z = min.z; z <= max.z; z++) for (let x = min.x; x <= max.x; x++) {
      expect(SOLID[g.get(x, HALL, z)]).toBe(1);
      for (let y = HALL + 1; y < HALL + 1 + DOJO_MIN_CEILING; y++) {
        const lamp = EMISSIVE[g.get(x, y, z)] >= 1 && y >= HALL + 6; // a lamp may hang into the top course
        expect(!g.isBlock(x, y, z) || lamp, `${x},${y},${z}`).toBe(true);
      }
    }
  });

  it('has a clear way, at least 3 wide and 4 high, from the gate to the hall', () => {
    for (let z = HALL + 2; z < DOJO_D; z++) for (let x = a.gateEntry.x - 1; x <= a.gateEntry.x + 1; x++) {
      let floor = 7;
      while (!g.isBlock(x, floor, z)) floor--;
      for (let y = floor + 1; y <= floor + 4; y++) expect(g.isBlock(x, y, z), `${x},${y},${z}`).toBe(false);
    }
  });

  it('keeps the workbench and stele pads clear: 3 x 3 flat, 5 high, nothing on them', () => {
    for (const s of [a.workbenchSpot, a.steleSpot]) {
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        expect(SOLID[g.get(s.x + dx, s.y - 1, s.z + dz)]).toBe(1);
        for (let y = s.y; y < s.y + 5; y++) expect(g.isBlock(s.x + dx, y, s.z + dz), `${s.x + dx},${y},${s.z + dz}`).toBe(false);
      }
      for (const p of d.propPlacements) {
        const b = propBounds(getProp(p.propId), p);
        expect(b.max.x <= s.x - 1 || b.min.x >= s.x + 2 || b.max.z <= s.z - 1 || b.min.z >= s.z + 2, p.propId).toBe(true);
      }
    }
  });

  it('furnishes with town catalog props only, a dummy before every striker and a mat to sit on', () => {
    const known = new Set(PROPS.map((p) => p.id));
    for (const p of d.propPlacements) expect(known.has(p.propId), p.propId).toBe(true);
    const dummies = d.propPlacements.filter((p) => p.propId === 'training_dummy').map((p) => propBounds(getProp(p.propId), p));
    expect(dummies).toHaveLength(3);
    a.dummySpots.forEach((s, i) => {
      const gap = dummies[i].min.x - (s.x + 0.5);
      expect(gap).toBeGreaterThan(0.5);
      expect(gap).toBeLessThan(2.5);
      expect(dummies[i].min.z < s.z + 0.5 && dummies[i].max.z > s.z + 0.5).toBe(true);
    });
    const mat = d.propPlacements.find((p) => p.propId === 'meditation_mat')!, b = propBounds(getProp(mat.propId), mat), m = a.meditationSpot;
    expect(b.min.x < m.x + 0.5 && b.max.x > m.x + 0.5 && b.min.z < m.z + 0.5 && b.max.z > m.z + 0.5 && mat.y === m.y).toBe(true);
  });

  it('stays inside its light budget in every palette', () => {
    const glow = dojoGlow(d);
    expect(glow.total).toBeGreaterThanOrEqual(16);
    expect(glow.total).toBeLessThanOrEqual(DOJO_GLOW_BUDGET);
    for (const theme of PALETTE_THEME_IDS) {
      const stamp = stampDojo(meadow(), d, originOf(d), 0, theme);
      expect([...stamp.voxels.values()].filter((id) => EMISSIVE[id] >= 1).length, theme).toBe(glow.blocks);
    }
  });

  it('stays inside its triangle budget', () => {
    const count = (w: VoxelWorld): number => {
      let quads = 0;
      for (let cy = 0; cy < 4; cy++) for (let cz = 0; cz < 5; cz++) for (let cx = 0; cx < 5; cx++) {
        const m = meshChunk(w, cx, cy, cz);
        quads += m.opaque.quadCount + m.water.quadCount;
      }
      return quads * 2;
    };
    const w = meadow(), before = count(w);
    stampDojo(w, d, originOf(d));
    expect(count(w) - before).toBeLessThanOrEqual(TRIANGLES[d.id]);
  });

  it.each(ROTATIONS.map((r) => [r]))('rotation %i: every anchor is standable and can be walked to and from, furniture in place', (r: Rotation) => {
    const w = furnished(d, r), origin = originOf(d), dims = rotatedDims(d.dims, r), spots = dojoAnchors(d, origin, r), gate = spots.gateEntry;
    expect(gate.y).toBe(TURF + 1);
    const plain = meadow(), stamp = stampDojo(plain, d, origin, r);
    expect(stamp.min.x >= O && stamp.max.x < O + dims.x && stamp.min.z >= O && stamp.max.z < O + dims.z).toBe(true);
    for (const c of socketCells(stamp, d.sockets[0])) expect(plain.getBlock(c.x, c.y, c.z)).toBe(BlockId.Air);
    for (const [name, c] of list(spots)) {
      expect(isStandable(w, c.x, c.y, c.z), name).toBe(true);
      for (const [s, e] of [[gate, c], [c, gate]]) expect(findPath(w, s, e, { goalSnap: 0, allowDrop: 1, maxExpansions: 60000 }).reachable, name).toBe(true);
    }
  });

  it.each(ROTATIONS.map((r) => [r]))('rotation %i: its props stand on solid blocks, in nothing, and clear of each other', (r: Rotation) => {
    const w = meadow(), origin = originOf(d), taken = new Map<string, string>();
    stampDojo(w, d, origin, r);
    for (const p of dojoProps(d, origin, r)) {
      const def = getProp(p.propId), b = propBounds(def, p), at = `${p.propId} ${p.x - O},${p.y - origin.y},${p.z - O}`;
      for (let y = Math.floor(b.min.y); y < b.max.y; y++) for (let z = Math.floor(b.min.z + 1e-6); z < b.max.z - 1e-6; z++) for (let x = Math.floor(b.min.x + 1e-6); x < b.max.x - 1e-6; x++) expect(w.isSolid(x, y, z), `${at} in ${x - O},${y - origin.y},${z - O}`).toBe(false);
      for (const c of barrierCells(def, p)) {
        if (c.y === p.y) expect(w.isSolid(c.x, c.y - 1, c.z), `${at} footing`).toBe(true);
        const k = `${c.x},${c.y},${c.z}`;
        expect(taken.get(k), at).toBeUndefined();
        taken.set(k, at);
      }
    }
  });

  it('comes down under a blast and the hammer puts every block back', () => {
    const w = meadow(), before = w.snapshot(), stamp = stampDojo(w, d, originOf(d), 1);
    const registry = new PrefabRegistry(w), info = registerStamp(registry, w, stamp);
    expect(info.totalVoxels).toBe(stamp.voxels.size);
    for (const [x, z] of [[22, 30], [40, 38], [50, 50]]) w.carveSphere(x, TURF + 5, z, 8);
    expect(registry.integrity(info.id)).toBeLessThan(0.97);
    registry.repairAll();
    for (const [i, id] of stamp.voxels) if (w.getBlockByIndex(i) !== id) throw new Error(`voxel ${i} not repaired`);
    for (const i of stamp.carved) if (w.getBlockByIndex(i) !== BlockId.Air) throw new Error('a room was filled in');
    registry.dispose();
    const again = meadow();
    removeStamp(again, stampDojo(again, d, originOf(d), 1));
    expect(again.snapshot()).toEqual(before);
  });

  it('sets the foot of its gate steps into the turf on a real plot', () => {
    const w = meadow();
    expect(dojoOriginY(d, surfaceOriginY(w, d, O, O)) + d.groundY).toBe(TURF);
  });
});

describe('headless purity', () => {
  const RAW = import.meta.glob('../src/voxel/rivalDojos/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

  it.each(Object.entries(RAW))('%s uses no three.js, DOM, clock or random source', (_path, source) => {
    const code = source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
    expect(code).not.toMatch(/from\s+['"]three|import\s*\(|require\s*\(/);
    expect(code).not.toMatch(/from\s+['"]([^'"]*(renderer|DynamicProps)|\.\.\/props(\/index)?)['"]/);
    expect(code).not.toMatch(/\b(document|window|navigator|performance)\s*\.|Math\.random|Date\.now|new Date/);
  });
});
