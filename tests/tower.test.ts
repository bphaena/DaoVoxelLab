import { describe, expect, it, vi } from 'vitest';
import { findPath, isStandable } from '../src/npc/Pathfinder';
import { BLOCKS, BLOCK_COUNT, BlockId, EMISSIVE, SOLID } from '../src/voxel/blocks';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { VoxelWorld } from '../src/voxel/VoxelWorld';
import { CarveAir, ROTATIONS, Unchanged, rotatedDims, type BlueprintGrid, type Rotation } from '../src/voxel/prefabs';
import { PropField, barrierCells, getProp, propBounds, type PlacedProp } from '../src/voxel/props';
import {
  TOWER_FLOOR_MAX_SPAN, TOWER_FLOOR_ROOMS, TOWER_MODULES, TOWER_PROP_LIGHT_BUDGET, TOWER_THEMES, TOWER_THEME_IDS, assembleTowerFloor, chestProp, footprintsOverlap,
  getTowerModule, measureTowerGlow, moduleToFloor, placedOpening, placedSocket, registerTowerStamps, removeTowerStamps, rotateProp, sealCells, snapModule,
  socketOpening, stampTowerFloor, stampTowerModule, themeGrid, towerGlowBudget, type PlacedTowerModule, type TowerFloor, type TowerModule,
} from '../src/voxel/tower';

type Cell = { x: number; y: number; z: number };

/** id: [width, depth, height, sockets] */
const SPEC: Record<string, [number, number, number, number]> = {
  tower_entry_sanctum: [17, 17, 10, 3],
  tower_combat_arena_square: [25, 25, 11, 4],
  tower_combat_arena_tiered: [25, 25, 13, 2],
  tower_pillar_gauntlet: [25, 17, 10, 2],
  tower_chasm_bridge: [25, 17, 12, 2],
  tower_vertical_shaft: [17, 17, 22, 2],
  tower_crossroads_rotunda: [21, 21, 12, 4],
  tower_corner_cloister: [17, 17, 10, 2],
  tower_treasure_vault: [17, 17, 10, 1],
  tower_meditation_shrine: [17, 17, 10, 1],
  tower_ascension_stair: [17, 17, 12, 1],
  tower_boss_vault: [35, 35, 15, 2],
};
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);
const plain = (o: object) => JSON.stringify({ ...o, grid: null });
const key = (c: Cell) => `${c.x},${c.y},${c.z}`;
/** World sizes come in whole chunks. */
const chunks = (n: number) => Math.ceil(n / 16) * 16;
const reaches = (w: VoxelWorld, a: Cell, b: Cell) => findPath(w, a, b, { goalSnap: 0, allowDrop: 1, maxExpansions: 200000 }).reachable;

/** One module standing alone in an empty world, furnished, with a porch of floor outside every arch. */
function place(m: TowerModule, r: Rotation = 0): { world: VoxelWorld; placed: PlacedTowerModule } {
  const world = new VoxelWorld(48, 48, 48);
  const placed: PlacedTowerModule = { module: m, origin: { x: 6, y: 14, z: 6 }, rotation: r };
  stampTowerModule(world, placed, 'jade_sanctum');
  new PropField(world, m.propPlacements.map((p) => {
    const t = rotateProp(p, m.dims, r);
    return { ...t, x: t.x + 6, y: t.y + 14 - m.floorY, z: t.z + 6 };
  }));
  return { world, placed };
}

/** Columns of the main floor a body `half` * 2 + 1 wide and five tall can stand on without touching anything. */
function wideCells(m: TowerModule, half: number): Set<string> {
  const g = m.grid, y = m.floorY + 1, blocked = new Set<string>(), wide = new Set<string>();
  for (const p of m.propPlacements) for (const c of barrierCells(getProp(p.propId), p)) blocked.add(key(c));
  const free = (x: number, z: number) => {
    if (!g.isBlock(x, m.floorY, z)) return false;
    for (let h = 0; h < 5; h++) if (g.get(x, y + h, z) !== CarveAir || blocked.has(key({ x, y: y + h, z }))) return false;
    return true;
  };
  for (let z = 0; z < g.d; z++) for (let x = 0; x < g.w; x++) {
    let ok = true;
    for (let dz = -half; dz <= half && ok; dz++) for (let dx = -half; dx <= half && ok; dx++) {
      // Off the edge of an arch is the room next door: its opening is the same width.
      const px = Math.min(g.w - 1, Math.max(0, x + dx)), pz = Math.min(g.d - 1, Math.max(0, z + dz));
      ok = free(px, pz);
    }
    if (ok) wide.add(`${x},${z}`);
  }
  return wide;
}
function flood(cells: Set<string>, from: string): Set<string> {
  const seen = new Set<string>(), stack = [from];
  while (stack.length) {
    const k = stack.pop()!;
    if (seen.has(k) || !cells.has(k)) continue;
    seen.add(k);
    const [x, z] = k.split(',').map(Number);
    stack.push(`${x + 1},${z}`, `${x - 1},${z}`, `${x},${z + 1}`, `${x},${z - 1}`);
  }
  return seen;
}

/** Every prop stands on something (or hangs from it), inside open air, clear of every other prop. */
function checkProps(grid: BlueprintGrid, props: readonly PlacedProp[]): void {
  const taken = new Map<string, string>(), eps = 1e-6;
  for (const p of props) {
    const def = getProp(p.propId), box = propBounds(def, p), at = `${p.propId}@${p.x},${p.y},${p.z}`;
    if (p.variant !== undefined) expect(Object.keys(def.variants ?? {}), at).toContain(p.variant);
    expect([0, 1, 2, 3]).toContain(p.rot);
    let held = 0;
    for (let y = Math.floor(box.min.y + eps); y < box.max.y - eps; y++)
      for (let z = Math.floor(box.min.z + eps); z < box.max.z - eps; z++)
        for (let x = Math.floor(box.min.x + eps); x < box.max.x - eps; x++) {
          expect(grid.get(x, y, z), `${at} runs into something at ${x},${y},${z}`).toBe(CarveAir);
          if (def.mount === 'ceiling' ? y === Math.ceil(box.max.y - eps) - 1 && grid.isBlock(x, y + 1, z) : y === Math.floor(box.min.y + eps) && grid.isBlock(x, y - 1, z)) held++;
        }
    expect(held, `${at} support`).toBeGreaterThan(0);
    for (const c of barrierCells(def, p)) {
      expect(taken.get(key(c)), `${at} overlaps`).toBeUndefined();
      taken.set(key(c), at);
    }
  }
}

// ============================================================================ the catalog

describe('tower modules', () => {
  it('has the twelve rooms at their sizes', () => {
    expect(TOWER_MODULES.map((m) => m.id)).toEqual(Object.keys(SPEC));
    for (const m of TOWER_MODULES) {
      const [w, d, h, n] = SPEC[m.id];
      expect([m.dims.x, m.dims.z, m.dims.y, m.sockets.length], m.id).toEqual([w, d, h, n]);
      expect([m.grid.w, m.grid.h, m.grid.d], m.id).toEqual([w, m.floorY + h, d]);
    }
    expect(() => getTowerModule('tower_broom_cupboard')).toThrow(/unknown tower module/);
  });

  it('builds the same data every time the modules load', async () => {
    vi.resetModules();
    const again = (await import('../src/voxel/tower')).TOWER_MODULES;
    expect(again).not.toBe(TOWER_MODULES);
    TOWER_MODULES.forEach((m, i) => {
      expect(same(m.grid.cells, again[i].grid.cells), m.id).toBe(true);
      expect(plain(again[i])).toBe(plain(m));
    });
  });
});

for (const m of TOWER_MODULES) {
  describe(m.id, () => {
    it('is a sealed shell of real, destructible blocks: only its sockets lead out', () => {
      const open = new Set(m.sockets.flatMap((s) => socketOpening(s, m.dims)).map(key));
      m.grid.forEach((x, y, z, c) => {
        expect(c, 'every cell belongs to the room').not.toBe(Unchanged);
        if (c !== CarveAir) {
          expect(c > 0 && c < BLOCK_COUNT && !BLOCKS[c].indestructible).toBe(true);
          return;
        }
        const edge = x === 0 || z === 0 || y === 0 || x === m.grid.w - 1 || z === m.grid.d - 1 || y === m.grid.h - 1;
        if (edge) expect(open.has(key({ x, y, z })), `hole in the shell at ${x},${y},${z}`).toBe(true);
      });
    });

    it('has no floating voxels', () => {
      const g = m.grid, seen = new Set<number>(), stack: Cell[] = [{ x: 0, y: 0, z: 0 }];
      while (stack.length) {
        const { x, y, z } = stack.pop()!;
        if (!g.isBlock(x, y, z) || seen.has(g.index(x, y, z))) continue;
        seen.add(g.index(x, y, z));
        stack.push({ x: x + 1, y, z }, { x: x - 1, y, z }, { x, y: y + 1, z }, { x, y: y - 1, z }, { x, y, z: z + 1 }, { x, y, z: z - 1 });
      }
      const loose: string[] = [];
      g.forEach((x, y, z, c) => { if (g.isBlock(x, y, z) && !seen.has(g.index(x, y, z))) loose.push(`${BLOCKS[c].name}@${x},${y},${z}`); });
      expect(loose.slice(0, 20)).toEqual([]);
    });

    it('has standard sockets: 5 wide, 5 tall, centred, clear two voxels deep over a solid sill', () => {
      expect(new Set(m.sockets.map((s) => s.id)).size).toBe(m.sockets.length);
      for (const s of m.sockets) {
        expect([s.width, s.height]).toEqual([5, 5]);
        expect(s.offset).toBe(((s.side === 'N' || s.side === 'S' ? m.dims.x : m.dims.z) - 1) / 2);
        for (const depth of [0, 1]) {
          const cells = socketOpening(s, m.dims, depth, false);
          expect(cells.length).toBe(25);
          for (const c of cells) {
            expect(m.grid.get(c.x, c.y, c.z), `${s.id} at ${key(c)}`).toBe(CarveAir);
            if (c.y === s.y) expect(SOLID[m.grid.get(c.x, c.y - 1, c.z)], `${s.id} sill`).toBe(1);
          }
        }
      }
    });

    it('has a high ceiling: 8+ clear voxels over most of the floor and over every arch-to-middle line', () => {
      const g = m.grid, y0 = m.floorY + 1;
      const clear = (x: number, z: number) => { let n = 0; while (g.get(x, y0 + n, z) === CarveAir) n++; return n; };
      let open = 0, tall = 0, best = 0;
      for (let z = 1; z < g.d - 1; z++) for (let x = 1; x < g.w - 1; x++) {
        if (!g.isBlock(x, m.floorY, z) && m.floorY > 0) continue; // over the pit: higher still
        const n = clear(x, z);
        if (n === 0) continue;
        open++;
        if (n >= 8) tall++;
        best = Math.max(best, n);
      }
      expect(best).toBeGreaterThanOrEqual(8);
      expect(best).toBeLessThanOrEqual(m.id === 'tower_vertical_shaft' ? 20 : 14);
      // The shaft's floor lies under its own stair; everywhere else open sky is the rule.
      expect(tall / open, 'share of the floor with 8 clear').toBeGreaterThan(m.id === 'tower_vertical_shaft' ? 0.4 : 0.7);
    });

    if (m.sockets.filter((s) => s.y === m.floorY + 1).length > 1) {
      it('has no chokepoints: a 5-wide, 5-tall lane joins every pair of arches', () => {
        const wide = wideCells(m, 2);
        const doors = m.sockets.map((s) => socketOpening(s, m.dims, 0, false)[2]).map((c) => `${c.x},${c.z}`);
        const seen = flood(wide, doors[0]);
        for (const d of doors) expect(seen.has(d), `lane to ${d}`).toBe(true);
      });
    }

    it('keeps its glow budget in every theme, and is never dark', () => {
      for (const id of TOWER_THEME_IDS) {
        const glow = measureTowerGlow(themeGrid(m.grid, TOWER_THEMES[id]), m.propPlacements);
        expect(glow.blocks, id).toBeLessThanOrEqual(towerGlowBudget(m.dims));
        expect(glow.blocks, id).toBeGreaterThanOrEqual(5);
        expect(glow.props).toBeLessThanOrEqual(TOWER_PROP_LIGHT_BUDGET);
      }
    });

    it('is furnished with real micro-props that stand on something and pass through nothing, chests included', () => {
      expect(m.propPlacements.length + m.chestSpots.length).toBeGreaterThan(0);
      checkProps(m.grid, [...m.propPlacements, ...m.chestSpots.map((c) => chestProp(c))]);
    });

    it('has clean anchors', () => {
      const spawns = [...m.enemySpawns, ...(m.bossSpawn ? [m.bossSpawn] : [])];
      const spots = [...spawns, ...m.chestSpots, ...(m.arrival ? [m.arrival] : []), ...(m.ascent ? [m.ascent] : [])];
      expect(new Set(spots.map(key)).size, 'one anchor per cell').toBe(spots.length);
      expect(new Set(m.grappleAnchors.map((g) => g.name)).size).toBe(m.grappleAnchors.length);
      expect(new Set(spawns.map((g) => g.name)).size).toBe(spawns.length);
      expect(m.enemySpawns.length > 0).toBe(!['entry', 'rest', 'exit'].includes(m.role));
      expect(m.bossSpawn !== null).toBe(m.role === 'boss');
      expect(m.arrival !== null).toBe(m.role === 'entry');
      expect(m.ascent !== null).toBe(m.role === 'exit');
      expect(m.chestSpots.length).toBeGreaterThanOrEqual(1);
      expect(m.grappleAnchors.length).toBeGreaterThanOrEqual(2);
      // Fixtures are made of something.
      for (const f of m.fixtures) expect(m.grid.isBlock((f.min.x + f.max.x) >> 1, f.min.y, (f.min.z + f.max.z) >> 1), f.name).toBe(true);
    });

    it('has grapple anchors in plain sight of the ground, within the hook\'s reach', () => {
      const { world, placed } = place(m);
      const o = placed.origin, y = o.y + 1 + 1.5;
      for (const a of m.grappleAnchors) {
        const c = moduleToFloor(placed, a);
        expect(world.isSolid(c.x, c.y, c.z), a.name).toBe(true);
        let seen = 0;
        for (let z = 1; z < m.dims.z - 1; z++) for (let x = 1; x < m.dims.x - 1; x++) {
          if (!isStandable(world, o.x + x, o.y + 1, o.z + z)) continue;
          const ex = o.x + x + 0.5, ez = o.z + z + 0.5;
          const dx = c.x + 0.5 - ex, dy = c.y + 0.5 - y, dz = c.z + 0.5 - ez, len = Math.hypot(dx, dy, dz);
          const hit = world.raycast(ex, y, ez, dx / len, dy / len, dz / len, 48);
          if (hit && hit.x === c.x && hit.y === c.y && hit.z === c.z) seen++;
        }
        expect(seen, `${a.name} is visible from the floor`).toBeGreaterThanOrEqual(10);
      }
    });

    it('has wall-runs that are flush, solid and open in front', () => {
      for (const w of m.wallRuns) {
        const [dx, dz] = { N: [0, 1], S: [0, -1], W: [1, 0], E: [-1, 0] }[w.side];
        expect(Math.max(w.max.x - w.min.x, w.max.z - w.min.z) + 1).toBeGreaterThanOrEqual(6);
        for (let y = w.min.y; y <= w.max.y; y++) for (let z = w.min.z; z <= w.max.z; z++) for (let x = w.min.x; x <= w.max.x; x++) {
          expect(SOLID[m.grid.get(x, y, z)]).toBe(1);
          expect(m.grid.get(x + dx, y, z + dz), `${w.side} run at ${x},${y},${z}`).toBe(CarveAir);
        }
      }
    });

    for (const r of ROTATIONS) {
      it(`rotation ${r}: everyone can stand at their post and walk there from every arch`, () => {
        const { world, placed } = place(m, r);
        const doors = m.sockets.map((s) => placedSocket(placed, s.id).center);
        for (const s of m.sockets) for (const c of placedOpening(placed, s.id)) expect(world.getBlock(c.x, c.y, c.z)).toBe(BlockId.Air);
        // The gauntlet of the chasm: its two pillars are a jump away, by design.
        const jumpOnly = (name: string) => m.id === 'tower_chasm_bridge' && name.endsWith('pillar');
        const spots = [...m.enemySpawns, ...(m.bossSpawn ? [m.bossSpawn] : []), ...m.chestSpots, ...(m.arrival ? [m.arrival] : []), ...(m.ascent ? [m.ascent] : [])];
        for (const s of spots) {
          const at = moduleToFloor(placed, s);
          expect(isStandable(world, at.x, at.y, at.z), `${s.name} standable`).toBe(true);
          expect(world.isSolid(at.x, at.y + 2, at.z), `${s.name} has headroom`).toBe(false);
          for (const d of doors) {
            expect(reaches(world, d, at), `arch -> ${s.name}`).toBe(!jumpOnly(s.name));
            if (!jumpOnly(s.name)) expect(reaches(world, at, d), `${s.name} -> arch`).toBe(true);
          }
        }
        for (const a of doors) for (const b of doors) expect(reaches(world, a, b)).toBe(true);
      });
    }

    it('walls up an unused arch completely', () => {
      for (const s of m.sockets) {
        const cells = sealCells(m, s.id);
        expect(new Set(cells.map(key))).toEqual(new Set(socketOpening(s, m.dims).map(key)));
        for (const c of cells) expect(SOLID[c.block]).toBe(1);
      }
    });
  });
}

describe('rooms built for the fight', () => {
  it('square arena: four breakable pillars with 5 clear voxels behind each', () => {
    const m = getTowerModule('tower_combat_arena_square');
    expect(m.fixtures.length).toBe(4);
    for (const f of m.fixtures) {
      const gap = Math.min(f.min.x - 1, 23 - f.max.x);
      expect([gap, Math.min(f.min.z - 1, 23 - f.max.z)]).toEqual([5, 5]);
    }
  });
  it('boss vault: 25 x 25 of flat, empty floor, and eight crystal pillars outside it', () => {
    const m = getTowerModule('tower_boss_vault');
    for (let z = 5; z <= 29; z++) for (let x = 5; x <= 29; x++) {
      expect(m.grid.isBlock(x, 0, z)).toBe(true);
      for (let y = 1; y <= 8; y++) expect(m.grid.get(x, y, z)).toBe(CarveAir);
    }
    expect(m.fixtures.length).toBe(8);
    for (const f of m.fixtures) {
      expect(f.max.x < 5 || f.min.x > 29 || f.max.z < 5 || f.min.z > 29, f.name).toBe(true);
      let crystals = 0;
      for (let y = f.min.y; y <= f.max.y; y++) for (let z = f.min.z; z <= f.max.z; z++) for (let x = f.min.x; x <= f.max.x; x++) if (m.grid.get(x, y, z) === BlockId.SpiritCrystal) crystals++;
      expect(crystals, f.name).toBeGreaterThanOrEqual(4);
    }
  });
  it('chasm: the pit is nine deep, both pillars stand clear of the bridge, and you can climb back out', () => {
    const m = getTowerModule('tower_chasm_bridge');
    expect(m.floorY).toBe(9);
    for (const f of m.fixtures) expect(f.max.z < 6 - 1 || f.min.z > 10 + 1, f.name).toBe(true);
    const { world, placed } = place(m);
    const bottom = moduleToFloor(placed, m.chestSpots.find((c) => c.name === 'pit floor')!);
    expect(placed.origin.y - bottom.y).toBe(8);
    expect(reaches(world, bottom, placedSocket(placed, 'W').center)).toBe(true);
    expect(reaches(world, bottom, placedSocket(placed, 'E').center)).toBe(true);
  });
  it('shaft: the upper arch is twelve voxels above the lower one', () => {
    const m = getTowerModule('tower_vertical_shaft');
    expect(m.sockets[1].y - m.sockets[0].y).toBe(12);
  });
  it('tiered hall: spawns on all three levels', () => {
    expect(new Set(getTowerModule('tower_combat_arena_tiered').enemySpawns.map((s) => s.y))).toEqual(new Set([1, 4, 8]));
  });
});

describe('snapping', () => {
  it('makes any two sockets meet voxel for voxel, whatever the turn', () => {
    for (const a of TOWER_MODULES) for (const b of TOWER_MODULES) for (const r of ROTATIONS) for (const s of a.sockets) for (const t of b.sockets) {
      const p: PlacedTowerModule = { module: a, origin: { x: 100, y: 50, z: 100 }, rotation: r };
      const q = snapModule(p, s.id, b, t.id);
      expect(footprintsOverlap(p, q)).toBe(false);
      const beyond = new Set(placedOpening(p, s.id, -1).map(key));
      expect(new Set(placedOpening(q, t.id).map(key))).toEqual(beyond);
    }
  });
});

// ============================================================================ themes

describe('tower themes', () => {
  it('has the five floors, each with its lighting', () => {
    expect(TOWER_THEME_IDS).toEqual(['jade_sanctum', 'crimson_demon_spire', 'frozen_crypt', 'imperial_gold_vault', 'obsidian_eclipse']);
    for (const id of TOWER_THEME_IDS) {
      const t = TOWER_THEMES[id];
      expect(t.id).toBe(id);
      for (const c of [t.fog.color, t.ambient.color]) expect(Number.isInteger(c) && c >= 0 && c <= 0xffffff).toBe(true);
      expect(t.fog.density > 0 && t.fog.density < 0.05).toBe(true);
      expect(t.ambient.intensity).toBeGreaterThan(0);
    }
  });
  it('only changes looks: solid stays solid, lights stay lights, nothing becomes unbreakable', () => {
    for (const id of TOWER_THEME_IDS) for (const [from, to] of Object.entries(TOWER_THEMES[id].blocks)) {
      const a = BLOCKS[Number(from)], b = BLOCKS[to!];
      expect(b, `${id} ${from}`).toBeDefined();
      expect([b.solid, b.foliage, b.transparent, b.indestructible], `${id}: ${a.name} -> ${b.name}`).toEqual([a.solid, a.foliage, a.transparent, false]);
      expect(EMISSIVE[to!] >= 1, `${id}: ${a.name} -> ${b.name}`).toBe(EMISSIVE[Number(from)] >= 1);
    }
  });
  it('makes five floors that really differ', () => {
    for (const m of TOWER_MODULES) {
      const looks = TOWER_THEME_IDS.map((id) => themeGrid(m.grid, TOWER_THEMES[id]).cells);
      for (let i = 0; i < looks.length; i++) for (let j = 0; j < i; j++) {
        let blocks = 0, differ = 0;
        looks[i].forEach((c, k) => { if (c < CarveAir) { blocks++; if (c !== looks[j][k]) differ++; } });
        expect(differ / blocks, `${m.id}: ${TOWER_THEME_IDS[i]} vs ${TOWER_THEME_IDS[j]}`).toBeGreaterThan(0.5);
      }
    }
  });
});

// ============================================================================ floors

const SEEDS = Array.from({ length: 25 }, (_, i) => i + 1);
const floorOf = (seed: number): TowerFloor => assembleTowerFloor(seed, 1 + (seed % 12), TOWER_THEME_IDS[seed % 5]);

describe('assembleTowerFloor', () => {
  for (const seed of SEEDS) {
    it(`seed ${seed}: entry -> boss vault -> ascension stair, nothing overlapping, nothing left open`, () => {
      const f = floorOf(seed);
      expect(f.rooms.length).toBeGreaterThanOrEqual(TOWER_FLOOR_ROOMS.min);
      expect(f.rooms.length).toBeLessThanOrEqual(TOWER_FLOOR_ROOMS.max);
      expect(Math.max(f.grid.w, f.grid.d)).toBeLessThanOrEqual(TOWER_FLOOR_MAX_SPAN);

      // ---- the plan
      const ids = f.rooms.map((r) => r.module.id), path = f.rooms.filter((r) => r.critical).map((r) => r.module.id);
      expect(new Set(ids).size, 'no room twice').toBe(ids.length);
      expect(path[0]).toBe('tower_entry_sanctum');
      expect(path.slice(-2)).toEqual(['tower_boss_vault', 'tower_ascension_stair']);
      expect(path.length).toBeGreaterThanOrEqual(5);
      expect(f.rooms.some((r) => r.critical && r.module.role === 'combat')).toBe(true);
      for (const r of f.rooms.filter((q) => !q.critical)) expect(['reward', 'rest']).toContain(r.module.role);

      // ---- no overlaps
      for (const a of f.rooms) for (const b of f.rooms) if (a.index < b.index) expect(footprintsOverlap(a, b), `${a.module.id} / ${b.module.id}`).toBe(false);

      // ---- a tree of links, each meeting flush
      expect(f.links.length).toBe(f.rooms.length - 1);
      const joined = new Set<number>([0]);
      for (const l of f.links) {
        const a = f.rooms[l.a.room], b = f.rooms[l.b.room];
        expect(joined.has(a.index) && !joined.has(b.index) && b.parent === a.index).toBe(true);
        joined.add(b.index);
        expect(new Set(placedOpening(a, l.a.socket, -1).map(key))).toEqual(new Set(placedOpening(b, l.b.socket).map(key)));
      }
      expect(joined.size).toBe(f.rooms.length);

      // ---- every socket is a link or a wall
      const linked = new Set(f.links.flatMap((l) => [`${l.a.room}:${l.a.socket}`, `${l.b.room}:${l.b.socket}`]));
      const shut = new Set(f.sealed.map((s) => `${s.room}:${s.socket}`));
      for (const r of f.rooms) for (const s of r.module.sockets) {
        const id = `${r.index}:${s.id}`;
        expect(linked.has(id) !== shut.has(id), id).toBe(true);
        for (const c of placedOpening(r, s.id)) expect(f.grid.isBlock(c.x, c.y, c.z), `${id} ${key(c)}`).toBe(shut.has(id));
      }
      // Air on a room's edge is a linked arch or it is a leak.
      const arches = new Set(f.links.flatMap((l) => [...placedOpening(f.rooms[l.a.room], l.a.socket), ...placedOpening(f.rooms[l.b.room], l.b.socket)]).map(key));
      for (const r of f.rooms) {
        const d = rotatedDims(r.module.dims, r.rotation);
        for (let y = 0; y < r.module.grid.h; y++) for (let z = 0; z < d.z; z++) for (let x = 0; x < d.x; x++) {
          if (x > 0 && z > 0 && x < d.x - 1 && z < d.z - 1) continue;
          const c = { x: r.origin.x + x, y: r.origin.y - r.module.floorY + y, z: r.origin.z + z };
          if (!f.grid.isBlock(c.x, c.y, c.z)) expect(arches.has(key(c)), `leak in ${r.module.id} at ${key(c)}`).toBe(true);
        }
      }

      // ---- walk it, furnished
      const world = new VoxelWorld(chunks(f.grid.w), chunks(f.grid.h + 4), chunks(f.grid.d));
      stampTowerFloor(world, f, { x: 0, y: 3, z: 0 });
      new PropField(world, f.propPlacements.map((p) => ({ ...p, y: p.y + 3 })));
      const up = (c: Cell): Cell => ({ x: c.x, y: c.y + 3, z: c.z });
      expect(reaches(world, up(f.arrival), up(f.bossSpawn)), 'entry -> boss').toBe(true);
      expect(reaches(world, up(f.bossSpawn), up(f.ascent)), 'boss -> stair').toBe(true);
      expect(reaches(world, up(f.ascent), up(f.arrival)), 'and back').toBe(true);
      for (const l of f.links) expect(reaches(world, up(f.arrival), up(placedSocket(f.rooms[l.b.room], l.b.socket).center)), `entry -> room ${l.b.room}`).toBe(true);
      for (const s of [f.bossSpawn, ...f.enemySpawns, ...f.chestSpots]) expect(isStandable(world, s.x, s.y + 3, s.z), s.name).toBe(true);
      for (const a of f.grappleAnchors) expect(f.grid.isBlock(a.x, a.y, a.z), a.name).toBe(true);
      checkProps(f.grid, [...f.propPlacements, ...f.chestSpots.map((c) => chestProp(c))]);
      const names = [...f.enemySpawns, f.bossSpawn].map((s) => s.name);
      expect(new Set(names).size).toBe(names.length);
    });
  }

  it('is deterministic, and a theme changes the blocks but not the plan', () => {
    for (const seed of [3, 11, 24]) {
      const a = assembleTowerFloor(seed, 4, 'jade_sanctum'), b = assembleTowerFloor(seed, 4, 'jade_sanctum'), c = assembleTowerFloor(seed, 4, 'obsidian_eclipse');
      expect(same(a.grid.cells, b.grid.cells)).toBe(true);
      expect(plain(a)).toBe(plain(b));
      expect(plain({ ...c, theme: a.theme })).toBe(plain(a));
      expect(same(a.grid.cells, c.grid.cells)).toBe(false);
    }
  });

  it('gives varied floors: every room turns up, and seeds and floor numbers both matter', () => {
    const seen = new Set<string>(), counts = new Set<number>(), plans = new Set<string>();
    for (let seed = 0; seed < 40; seed++) {
      const f = assembleTowerFloor(seed, 1 + (seed % 3), 'jade_sanctum');
      for (const r of f.rooms) seen.add(r.module.id);
      counts.add(f.rooms.length);
      plans.add(f.rooms.map((r) => `${r.module.id}@${r.origin.x},${r.origin.z}`).join());
    }
    expect(seen.size).toBe(12);
    expect([...counts].sort()).toEqual([6, 7, 8, 9]);
    expect(plans.size).toBeGreaterThanOrEqual(39);
    const layouts = new Set([1, 2, 3, 4, 5].map((n) => plain({ ...assembleTowerFloor(7, n, 'jade_sanctum'), floorNum: 0 })));
    expect(layouts.size).toBe(5);
  });

  it('stamps rooms that can be registered, wrecked, mended and taken away', () => {
    const f = assembleTowerFloor(5, 2, 'crimson_demon_spire');
    const world = new VoxelWorld(chunks(f.grid.w + 8), chunks(f.grid.h + 8), chunks(f.grid.d + 8)), before = world.hash();
    const stamp = stampTowerFloor(world, f, { x: 4, y: 4, z: 4 });
    const registry = new PrefabRegistry(world);
    const infos = registerTowerStamps(registry, world, stamp.rooms);
    expect(new Set(infos.map((i) => i.name)).size).toBe(f.rooms.length);
    const boss = { x: f.bossSpawn.x + 4, y: f.bossSpawn.y + 3, z: f.bossSpawn.z + 4 };
    expect(registry.prefabAt(boss.x, boss.y, boss.z)?.name).toMatch(/Boss Vault$/);
    expect(world.setBlock(boss.x, boss.y, boss.z, BlockId.Air)).toBe(true);
    expect(world.isSolid(boss.x, boss.y - 1, boss.z), 'footing under the paving').toBe(true);
    removeTowerStamps(world, stamp.rooms, registry);
    expect(world.hash()).toBe(before);
    expect(() => stampTowerFloor(world, f, { x: 60, y: 4, z: 4 })).toThrow(/leaves the world/);
  });
});
