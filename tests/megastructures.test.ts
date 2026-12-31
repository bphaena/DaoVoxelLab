import { describe, expect, it, vi } from 'vitest';
import { findPath, isStandable } from '../src/npc/Pathfinder';
import { BLOCKS, BLOCK_COUNT, BlockId, EMISSIVE, SOLID, WALKABLE } from '../src/voxel/blocks';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { VoxelWorld } from '../src/voxel/VoxelWorld';
import {
  BlueprintGrid, CarveAir, OUTWARD, ROTATIONS, Unchanged, localToWorld, placementProblem, registerStamp, removeStamp, snapPlacement,
  socketCells, stampBlueprint, surfaceOriginY, swapBlueprint, worldSocket, type PlacedPrefab, type PrefabStamp, type Rotation,
} from '../src/voxel/prefabs';
import { SECT_PREFABS } from '../src/voxel/prefabs/catalog/sects';
import { PropField } from '../src/voxel/props/field';
import { PROPS, getProp } from '../src/voxel/props/catalog';
import { propBounds } from '../src/voxel/props/placement';
import {
  MEGA_GLOW_BUDGET, MEGA_STRUCTURES, PALETTE_THEMES, PALETTE_THEME_IDS, applyPalette, getMegaStructure, megaOriginY, megaProps, propProblems,
  withPalette, type MegaEntrance, type MegaStructure, type MegaStructureId, type PaletteRemap,
} from '../src/voxel/megastructures';

type Cell = { x: number; y: number; z: number };
/** First free layer above the meadow. */
const GROUND = 9, SIZE = 80, HEIGHT = 64;
const HALO: ReadonlySet<number> = new Set([BlockId.Lantern, BlockId.SpiritLantern, BlockId.SpiritCrystal, BlockId.OvenGlow]);

/** id -> width, height, depth, placement, sockets. */
const EXPECTED: Record<MegaStructureId, [number, number, number, string, string[]]> = {
  imperial_throne_palace: [45, 36, 31, 'surface', ['E12', 'S22', 'W12']],
  nine_tier_ascension_pagoda: [31, 38, 31, 'surface', ['E15', 'N15', 'S15', 'W15']],
  grand_sect_citadel: [43, 32, 31, 'surface', ['S21']],
  grand_martial_amphitheater: [39, 27, 39, 'surface', ['E19', 'S19', 'W19']],
  grand_trading_guildhall: [39, 32, 27, 'surface', ['N32', 'N6', 'S19', 'S32', 'S6']],
  subterranean_dragon_vault: [35, 27, 35, 'underground', ['S17']],
};

function meadow(size = SIZE): VoxelWorld {
  const w = new VoxelWorld(size, HEIGHT, size);
  w.fill(0, 1, 0, size - 1, GROUND - 2, size - 1, BlockId.Dirt);
  w.fill(0, GROUND - 1, 0, size - 1, GROUND - 1, size - 1, BlockId.Grass);
  return w;
}
function mountain(): VoxelWorld {
  const w = new VoxelWorld(SIZE, HEIGHT, SIZE);
  w.fillRaw(0, 1, 0, w.sizeX - 1, 50, w.sizeZ - 1, BlockId.Stone);
  return w;
}
const ORIGIN = (m: MegaStructure): Cell => ({ x: 16, y: m.placement === 'underground' ? 6 : megaOriginY(m, GROUND), z: 16 });
const place = (m: MegaStructure, rotation: Rotation = 0) => {
  const world = m.placement === 'underground' ? mountain() : meadow();
  return { world, stamp: stampBlueprint(world, m, ORIGIN(m), rotation) };
};
const key = (c: Cell): string => `${c.x},${c.y},${c.z}`;
const reaches = (w: VoxelWorld, a: Cell, b: Cell): boolean => findPath(w, a, b, { goalSnap: 0, allowDrop: 1, maxExpansions: 60000 }).reachable;
const openFixture = (w: VoxelWorld, s: PrefabStamp, name: string): void => {
  const f = s.blueprint.fixtures.find((q) => q.name === name);
  if (!f) throw new Error(`${s.blueprint.id} has no fixture '${name}'`);
  for (let y = f.min.y; y <= f.max.y; y++) for (let z = f.min.z; z <= f.max.z; z++) for (let x = f.min.x; x <= f.max.x; x++) {
    const c = localToWorld(s, x, y, z);
    w.setBlock(c.x, c.y, c.z, BlockId.Air);
  }
};
/** Every feet cell across an entrance, `depth` voxels in from its outer face (negative: outside). */
const threshold = (e: MegaEntrance, depth: number): Cell[] => {
  const out = OUTWARD[e.side], half = e.width >> 1;
  return Array.from({ length: e.width }, (_, i) => ({
    x: e.center.x - out.x * depth + (out.z ? i - half : 0), y: e.center.y, z: e.center.z - out.z * depth + (out.z ? 0 : i - half),
  }));
};
const count = (g: BlueprintGrid, ids: ReadonlySet<number>): number => g.cells.reduce((n, c) => n + (ids.has(c) ? 1 : 0), 0);
const same = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((c, i) => c === b[i]);
const hash = (g: BlueprintGrid): number => g.cells.reduce((h, c) => Math.imul(h ^ c, 16777619) >>> 0, 2166136261);

describe('mega-structures: catalog', () => {
  it('holds the six monuments at their promised sizes', () => {
    expect(MEGA_STRUCTURES.map((m) => m.id).sort()).toEqual(Object.keys(EXPECTED).sort());
    for (const m of MEGA_STRUCTURES) {
      const [w, h, d, placement, sockets] = EXPECTED[m.id];
      expect([m.dims.x, m.dims.y, m.dims.z], m.id).toEqual([w, h, d]);
      expect([m.grid.w, m.grid.h, m.grid.d], m.id).toEqual([w, h, d]);
      expect(m.placement).toBe(placement);
      expect(m.sockets.map((s) => s.id).sort(), m.id).toEqual(sockets);
      expect(m.sockets.every((s) => s.width === 3 && s.height === 4)).toBe(true);
      expect(getMegaStructure(m.id)).toBe(m);
      // The plot is really used: something stands near the top of the grid.
      let top = 0;
      m.grid.forEach((_x, y, _z, c) => { if (c < CarveAir) top = Math.max(top, y); });
      expect(top, m.id).toBeGreaterThanOrEqual(h - 2);
    }
    expect(() => getMegaStructure('outhouse' as MegaStructureId)).toThrow(/unknown mega-structure/);
  });

  it('builds the same voxels every time', async () => {
    vi.resetModules();
    const again = await import('../src/voxel/megastructures');
    expect(again.MEGA_STRUCTURES).not.toBe(MEGA_STRUCTURES);
    for (const m of MEGA_STRUCTURES) {
      const n = again.getMegaStructure(m.id);
      expect(hash(n.grid), m.id).toBe(hash(m.grid));
      expect(same(n.grid.cells, m.grid.cells), m.id).toBe(true);
      expect(n.props).toEqual(m.props);
      expect(n.spots).toEqual(m.spots);
    }
  });

  it('stays headless and free of chance and clocks', () => {
    const raw = import.meta.glob('../src/voxel/megastructures/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(raw).length).toBeGreaterThanOrEqual(12);
    for (const [f, text] of Object.entries(raw)) expect(text, f).not.toMatch(/from 'three|Math\.random|Date\.now|performance\.|document\.|window\./);
  });

  it.each(MEGA_STRUCTURES)('$id: real blocks only, nothing floats', (m) => {
    const g = m.grid, allowed = (c: number) => c === CarveAir || c === Unchanged || (c > BlockId.Air && c < BLOCK_COUNT);
    expect([...new Set(g.cells)].filter((c) => !allowed(c))).toEqual([]);
    expect(count(g, new Set([BlockId.Bedrock, BlockId.Barrier]))).toBe(0);
    // Everything hangs together with the ground (or, underground, with the rock it is cut into).
    const seen = new Uint8Array(g.cells.length), stack: Cell[] = [];
    const push = (x: number, y: number, z: number): void => {
      if (!g.isBlock(x, y, z) || seen[g.index(x, y, z)]) return;
      seen[g.index(x, y, z)] = 1;
      stack.push({ x, y, z });
    };
    const buried = m.placement === 'underground';
    g.forEach((x, y, z) => { if (y === 0 || (buried && (y === g.h - 1 || x === 0 || z === 0 || x === g.w - 1 || z === g.d - 1))) push(x, y, z); });
    for (let c = stack.pop(); c; c = stack.pop()) for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) push(c.x + dx, c.y + dy, c.z + dz);
    const floating: string[] = [];
    g.forEach((x, y, z, c) => { if (c < CarveAir && !seen[g.index(x, y, z)]) floating.push(`${BlockId[c]} ${x},${y},${z}`); });
    expect(floating).toEqual([]);
  });
});

describe('mega-structures: grandeur', () => {
  it.each(MEGA_STRUCTURES)('$id: a monumental way in, clear and level', (m) => {
    expect(m.entrances.some((e) => e.width >= 5 && e.height >= 5), 'a 5 x 5 doorway').toBe(true);
    for (const e of m.entrances.filter((q) => q.width >= 4)) expect(e.height, e.id).toBeGreaterThanOrEqual(5);
    for (const e of m.entrances) for (let d = 0; d < e.depth; d++) for (const c of threshold(e, d)) {
      for (let h = 0; h < e.height; h++) expect(m.grid.isBlock(c.x, c.y + h, c.z), `${e.id} blocked at ${c.x},${c.y + h},${c.z}`).toBe(false);
      expect(WALKABLE[m.grid.get(c.x, c.y - 1, c.z)], `${e.id} has no floor at ${c.x},${c.z}`).toBe(1);
    }
  });

  it('keeps its great rooms open from floor to vault', () => {
    const least: Record<MegaStructureId, number> = {
      imperial_throne_palace: 10, nine_tier_ascension_pagoda: 7, grand_sect_citadel: 10, grand_martial_amphitheater: 14,
      grand_trading_guildhall: 12, subterranean_dragon_vault: 12,
    };
    for (const m of MEGA_STRUCTURES) {
      for (const r of m.halls) for (let y = r.min.y; y <= r.max.y; y++) for (let z = r.min.z; z <= r.max.z; z++) for (let x = r.min.x; x <= r.max.x; x++)
        if (m.grid.get(x, y, z) !== CarveAir) throw new Error(`${m.id}: '${r.name}' is not clear at ${x},${y},${z}`);
      expect(Math.max(...m.halls.map((r) => r.max.y - r.min.y + 1)), m.id).toBeGreaterThanOrEqual(least[m.id]);
    }
  });

  it('gives the duellists 21 x 21 clear voxels under the open sky, in view of the judges', () => {
    const m = getMegaStructure('grand_martial_amphitheater'), floor = m.halls.find((r) => r.name === 'fighting floor')!;
    expect([floor.max.x - floor.min.x + 1, floor.max.z - floor.min.z + 1]).toEqual([21, 21]);
    for (let z = floor.min.z; z <= floor.max.z; z++) for (let x = floor.min.x; x <= floor.max.x; x++) {
      expect(WALKABLE[m.grid.get(x, floor.min.y - 1, z)]).toBe(1);
      if (z > 10) for (let y = floor.min.y; y < m.dims.y; y++) expect(m.grid.isBlock(x, y, z), `sky over ${x},${z}`).toBe(false); // the judges' eave shades the first two rows
    }
    expect(floor.min.y, 'sunken').toBeLessThanOrEqual(m.groundY);
    expect(m.entrances.filter((e) => e.id.includes('fighters gate')).map((e) => e.side).sort()).toEqual(['E', 'W']);
    const judge = m.spots.find((s) => s.name === 'chief judge')!;
    expect(judge.y - floor.min.y).toBeGreaterThanOrEqual(8);
    for (const name of ['duel west', 'duel east']) {
      const t = m.spots.find((s) => s.name === name)!;
      for (let i = 1; i < 100; i++) {
        const at = (a: number, b: number) => a + ((b - a) * i) / 100;
        const [x, y, z] = [at(judge.x + 0.5, t.x + 0.5), at(judge.y + 1.6, t.y + 1), at(judge.z + 0.5, t.z + 0.5)].map(Math.floor);
        expect(m.grid.isBlock(x, y, z), `${name} hidden by ${x},${y},${z}`).toBe(false);
      }
    }
  });

  it('lets an ox-cart drive straight through the guildhall, both sides', () => {
    const m = getMegaStructure('grand_trading_guildhall');
    for (const cx of [6, m.dims.x - 7]) for (let z = 0; z < m.dims.z; z++) for (let x = cx - 1; x <= cx + 1; x++) {
      expect(WALKABLE[m.grid.get(x, 0, z)], `${x},${z}`).toBe(1);
      for (let y = 1; y <= 5; y++) expect(m.grid.isBlock(x, y, z), `${x},${y},${z}`).toBe(false);
    }
  });

  it('has balconies, terraces and roof decks open to a flying sword', () => {
    for (const m of MEGA_STRUCTURES.filter((q) => q.placement === 'surface')) {
      expect(m.landings.length, m.id).toBeGreaterThan(0);
      const open = (x: number, y: number, z: number) => !m.grid.isBlock(x, y, z) && !m.grid.isBlock(x, y + 1, z);
      for (const l of m.landings) {
        // Some straight line, level or rising 45 degrees, leaves the plot without touching a voxel.
        const free = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => [0, 1].some((rise) => {
          for (let i = 0, x = l.x, y = l.y + 1, z = l.z; m.grid.inside(x, 0, z); i++, x += dx, z += dz, y += rise) if (!open(x, y, z)) return false;
          return true;
        }));
        const sky = Array.from({ length: m.dims.y - l.y }, (_, i) => i).every((i) => !m.grid.isBlock(l.x, l.y + i, l.z));
        expect(free || sky, `${m.id} landing ${key(l)}`).toBe(true);
      }
    }
    const storeys = new Set(getMegaStructure('nine_tier_ascension_pagoda').landings.map((l) => l.y));
    expect(storeys.size).toBeGreaterThanOrEqual(3);
  });
});

describe('mega-structures: furniture', () => {
  it.each(MEGA_STRUCTURES)('$id: real micro-props, each with room and a floor', (m) => {
    const known = new Set(PROPS.map((p) => p.id));
    expect(m.props.length).toBeGreaterThanOrEqual(8);
    expect(m.props.map((p) => p.propId).filter((id) => !known.has(id))).toEqual([]);
    expect(propProblems(m)).toEqual([]);
  });

  it('turns with the building', () => {
    for (const m of MEGA_STRUCTURES) for (const r of ROTATIONS) {
      const placed: PlacedPrefab = { blueprint: m, origin: ORIGIN(m), rotation: r };
      megaProps(m, placed.origin, r).forEach((p, i) => {
        const a = m.props[i], def = getProp(p.propId), local = propBounds(def, a), b = propBounds(def, p);
        // Corner points turn like cell middles do: half a voxel in, turn, half a voxel out.
        const [c0, c1] = [local.min, local.max].map((p0) => localToWorld(placed, p0.x - 0.5, p0.y, p0.z - 0.5)).map((q) => ({ x: q.x + 0.5, z: q.z + 0.5 }));
        expect([b.min.x, b.min.z], `${m.id} ${p.propId} r${r}`).toEqual([Math.min(c0.x, c1.x), Math.min(c0.z, c1.z)]);
        expect([b.max.x, b.max.z], `${m.id} ${p.propId} r${r}`).toEqual([Math.max(c0.x, c1.x), Math.max(c0.z, c1.z)]);
        expect(b.min.y).toBe(placed.origin.y + local.min.y);
      });
    }
  });
});

describe('mega-structures: in the world', () => {
  const cases = MEGA_STRUCTURES.flatMap((m) => ROTATIONS.map((r) => ({ id: m.id, r, m })));

  it.each(cases)('$id at quarter turn $r: furnished, every spot can be walked to from every gate', ({ m, r }) => {
    const { world, stamp } = place(m, r);
    new PropField(world, megaProps(m, stamp.origin, r));
    for (const s of m.sockets) {
      const from = worldSocket(stamp, s).center, out = OUTWARD[worldSocket(stamp, s).side];
      expect(isStandable(world, from.x, from.y, from.z), s.id).toBe(true);
      for (const c of socketCells(stamp, s)) expect(world.getBlock(c.x, c.y, c.z)).toBe(BlockId.Air);
      const level = s.y - 1 === m.groundY && m.placement === 'surface';
      if (level) expect(reaches(world, { x: from.x + out.x * 4, y: from.y - 1, z: from.z + out.z * 4 }, from), `${s.id} from the meadow`).toBe(true);
    }
    const gates = m.sockets.map((s) => worldSocket(stamp, s).center);
    const unreached: string[] = [];
    for (const spot of m.spots) {
      const c = localToWorld(stamp, spot.x, spot.y, spot.z);
      expect(isStandable(world, c.x, c.y, c.z), `${spot.name} at ${spot.x},${spot.y},${spot.z}`).toBe(true);
      const locked = spot.access === 'locked';
      // Gates of one building are tied to each other through the spots, so one gate each is enough after the first turn.
      for (const [i, g] of (r === 0 ? gates : gates.slice(0, 1)).entries()) if (reaches(world, g, c) === locked) unreached.push(`${m.sockets[i].id} -> ${spot.name}`);
    }
    expect(unreached).toEqual([]);
  });

  it('keeps the guild treasury shut until the vault door is opened', () => {
    const { world, stamp } = place(getMegaStructure('grand_trading_guildhall'));
    const spot = stamp.blueprint.spots.find((s) => s.name === 'treasury')!, c = localToWorld(stamp, spot.x, spot.y, spot.z);
    const from = worldSocket(stamp, 'S19').center;
    expect(reaches(world, from, c)).toBe(false);
    openFixture(world, stamp, 'vault-door');
    expect(reaches(world, from, c)).toBe(true);
  });

  it('snaps standard side wings on to the palace, floor to floor', () => {
    const palace = getMegaStructure('imperial_throne_palace');
    for (const [side, wing, socket] of [['W12', 'palace_corridor_link', 'E3'], ['E12', 'palace_corridor_link', 'W3'], ['E12', 'noble_banquet_hall', 'W8']] as const) {
      const world = meadow(112), stamp = stampBlueprint(world, palace, { x: 18, y: megaOriginY(palace, GROUND), z: 20 });
      const bp = SECT_PREFABS.find((p) => p.id === wing)!, at = snapPlacement(stamp, side, bp, socket);
      if (placementProblem(world, { blueprint: bp, ...at })) throw new Error(`${wing} does not fit the test meadow`);
      const next = stampBlueprint(world, bp, at.origin, at.rotation);
      const a = worldSocket(stamp, side).center, b = worldSocket(next, socket).center;
      expect(Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.z - b.z), 'the openings touch').toBe(1);
      const hall = palace.spots.find((s) => s.name === 'audience')!, inward = OUTWARD[worldSocket(next, socket).side];
      expect(reaches(world, { x: b.x - inward.x * 2, y: b.y, z: b.z - inward.z * 2 }, localToWorld(stamp, hall.x, hall.y, hall.z)), wing).toBe(true);
    }
  });

  it('sinks into a hillside without leaving any of it inside', () => {
    for (const m of MEGA_STRUCTURES.filter((q) => q.placement === 'surface')) {
      const world = meadow();
      world.fill(16, GROUND, 16, 30, GROUND + 3, 24, BlockId.Dirt);
      const stamp = stampBlueprint(world, m, { x: 16, y: megaOriginY(m, GROUND), z: 16 });
      let dirt = 0;
      m.grid.forEach((x, y, z) => {
        const c = localToWorld(stamp, x, y, z);
        if (y > m.groundY && world.getBlock(c.x, c.y, c.z) === BlockId.Dirt && !m.grid.isBlock(x, y, z)) dirt++;
      });
      expect(dirt, m.id).toBe(0);
      // On a slope the siting helper finds the highest ground; the skirt fills in below.
      expect(megaOriginY(m, surfaceOriginY(world, m, 0, 0))).toBeGreaterThanOrEqual(GROUND - m.groundY);
    }
  });

  it.each(MEGA_STRUCTURES)('$id: can be damaged, repaired and taken away again', (m) => {
    const { world, stamp } = place(m, 1), registry = new PrefabRegistry(world), before = m.placement === 'underground' ? mountain() : meadow();
    const info = registerStamp(registry, world, stamp);
    expect(info.totalVoxels).toBe(stamp.voxels.size);
    const mid = localToWorld(stamp, m.dims.x >> 1, m.groundY + 2, m.dims.z >> 1);
    world.fill(mid.x - 8, mid.y - 2, mid.z - 12, mid.x + 8, mid.y + 6, mid.z + 12, BlockId.Air);
    expect(registry.totalMissing()).toBeGreaterThan(0);
    registry.repairAll();
    expect(registry.totalMissing()).toBe(0);
    for (const i of stamp.carved) if (world.getBlockByIndex(i) !== BlockId.Air) throw new Error('a room was filled in by the repair');
    const fresh = place(m, 1);
    removeStamp(fresh.world, fresh.stamp);
    const layer = SIZE * SIZE;
    for (let i = 0; i < layer * HEIGHT; i++) if (fresh.world.getBlockByIndex(i) !== before.getBlockByIndex(i)) throw new Error(`voxel ${i} was not put back`);
  });
});

describe('subterranean dragon vault', () => {
  const vault = getMegaStructure('subterranean_dragon_vault');

  it('is hollowed out of solid rock with CarveAir, a dozen voxels high', () => {
    const { world, stamp } = place(vault);
    expect(stamp.mode).toBe('underground');
    let carved = 0;
    vault.grid.forEach((x, y, z, cell) => {
      if (cell !== CarveAir) return;
      carved++;
      const c = localToWorld(stamp, x, y, z);
      if (world.getBlock(c.x, c.y, c.z) !== BlockId.Air) throw new Error(`rock left at ${x},${y},${z}`);
    });
    expect(carved).toBeGreaterThan(8000);
    // Headroom over the floor of the great hall, straight up from the feet.
    for (let z = 20; z <= 22; z++) for (let x = 10; x <= 24; x++) {
      let h = 0;
      while (!vault.grid.isBlock(x, 7 + h, z) && 7 + h < vault.dims.y) h++;
      expect(h, `${x},${z}`).toBeGreaterThanOrEqual(12);
    }
    expect(() => stampBlueprint(meadow(), vault, { x: 16, y: 9, z: 16 }, 0, { mode: 'surface' })).toThrow(/underground/);
  });

  it('is sealed: the only way out of the cavern is the stair', () => {
    const { world, stamp } = place(vault), inside = new Set(stamp.carved), mouth = worldSocket(stamp, 'S17');
    const layer = SIZE * SIZE, leaks: string[] = [];
    for (const i of inside) {
      const y = Math.floor(i / layer), z = Math.floor((i % layer) / SIZE), x = i % SIZE;
      for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        const n = world.index(x + dx, y + dy, z + dz);
        if (inside.has(n) || stamp.voxels.has(n)) continue;
        if (z + dz > mouth.center.z && Math.abs(x - mouth.center.x) <= 2 && y >= mouth.center.y) continue; // the doorway itself
        leaks.push(`${x},${y},${z}`);
      }
    }
    expect(leaks).toEqual([]);
  });

  it('spans its chasm with the bridge, and the drop is real', () => {
    for (let z = 13; z <= 18; z++) expect(WALKABLE[vault.grid.get(17, 8, z)] || WALKABLE[vault.grid.get(17, 7, z)]).toBe(1);
    const wet = [...Array(vault.dims.x).keys()].filter((x) => vault.grid.get(x, 1, 15) === BlockId.Water);
    expect(wet.length).toBeGreaterThanOrEqual(20);
    for (const x of wet.filter((q) => Math.abs(q - 17) > 3 && vault.grid.get(q, 2, 15) === CarveAir)) for (let y = 2; y <= 6; y++) expect(vault.grid.isBlock(x, y, 15)).toBe(false);
  });

  it('lights its pillars with spirit crystal', () => {
    expect(count(vault.grid, new Set([BlockId.SpiritCrystal]))).toBeGreaterThanOrEqual(20);
  });
});

describe('palettes', () => {
  const themes = PALETTE_THEME_IDS;

  it('offers the five regional themes, made of real full blocks that never add a light', () => {
    expect([...themes].sort()).toEqual(['emerald_jade', 'frost_sanctum', 'imperial_gold', 'obsidian_cult', 'redstone_slate']);
    expect(PALETTE_THEMES.imperial_gold).toEqual({});
    for (const t of themes) for (const [from, to] of Object.entries(PALETTE_THEMES[t]).map(([a, b]) => [Number(a), Number(b)])) {
      for (const id of [from, to]) {
        expect(Number.isInteger(id) && id > BlockId.Air && id < BLOCK_COUNT && id !== BlockId.Bedrock && id !== BlockId.Barrier, `${t} ${id}`).toBe(true);
        expect(SOLID[id] === 1 && WALKABLE[id] === 1, `${t}: ${BLOCKS[id].name} is a full block`).toBe(true);
      }
      expect(from, t).not.toBe(to);
      if (!HALO.has(from)) expect(HALO.has(to) || EMISSIVE[to] > EMISSIVE[from], `${t}: ${BlockId[from]} lights up`).toBe(false);
    }
  });

  it.each(MEGA_STRUCTURES)('$id: re-skins cleanly in every theme', (m) => {
    const before = m.grid.cells.slice(), looks = new Set<number>();
    for (const t of themes) {
      const g = applyPalette(m.grid, t);
      expect(g).not.toBe(m.grid);
      expect([g.w, g.h, g.d]).toEqual([m.grid.w, m.grid.h, m.grid.d]);
      const table = PALETTE_THEMES[t];
      for (let i = 0; i < before.length; i++) {
        const c = before[i];
        if (g.cells[i] !== (c >= CarveAir ? c : (table[c as BlockId] ?? c))) throw new Error(`${t}: cell ${i} went ${c} -> ${g.cells[i]}`);
      }
      expect(same(applyPalette(m.grid, t).cells, g.cells), 'repeatable').toBe(true);
      const glow = count(g, HALO);
      expect(glow, `${t} glow`).toBeGreaterThan(0);
      expect(glow, `${t} glow`).toBeLessThanOrEqual(MEGA_GLOW_BUDGET);
      looks.add(hash(g));
    }
    expect(looks.size, 'five different looks').toBe(themes.length);
    expect(same(m.grid.cells, before), 'the original is untouched').toBe(true);
    expect(same(applyPalette(m.grid, 'imperial_gold').cells, before)).toBe(true);
  });

  it('takes a table of your own, swaps in one pass and refuses unknown themes', () => {
    const g = new BlueprintGrid(4, 1, 1);
    [BlockId.Stone, BlockId.Brick, CarveAir, Unchanged].forEach((c, x) => g.set(x, 0, 0, c));
    const swap: PaletteRemap = { [BlockId.Stone]: BlockId.Brick, [BlockId.Brick]: BlockId.Stone };
    expect([...applyPalette(g, swap).cells]).toEqual([BlockId.Brick, BlockId.Stone, CarveAir, Unchanged]);
    expect(() => applyPalette(g, 'beige' as never)).toThrow(/unknown palette/);
  });

  it('withPalette gives a building that stamps, costs and swaps like the original', () => {
    const gold = getMegaStructure('imperial_throne_palace'), frost = withPalette(gold, 'frost_sanctum');
    expect([gold.theme, frost.theme]).toEqual(['imperial_gold', 'frost_sanctum']);
    expect(frost.materialCost).not.toEqual(gold.materialCost);
    expect(frost.props).toEqual(gold.props);
    const { world, stamp } = place(gold), next = swapBlueprint(world, stamp, frost);
    expect(next.voxels.size).toBe(stamp.voxels.size);
    const c = localToWorld(next, ...(Object.values(gold.spots[0]).slice(1, 4) as [number, number, number]));
    expect(world.isSolid(c.x, c.y - 1, c.z)).toBe(true);
  });
});
