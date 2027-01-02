/**
 * The Cloud-Crane Mountain Dojo and its two props (src/voxel/dojo).
 *
 * The pack registers nothing by itself, so the prop catalog is mocked here the way the game will
 * hold it once `DOJO_PROPS` are spread into `PROPS`: that proves the field, its Barrier cells and
 * the shatter helper take the new props as they are. Ids are checked against the REAL catalog.
 */
import { describe, expect, it, vi } from 'vitest';
import { findPath, isStandable, moveLegal, type Cell } from '../src/npc/Pathfinder';
import { BLOCKS, BLOCK_COUNT, BlockId as B, SOLID, WALKABLE } from '../src/voxel/blocks';
import {
  DOJO_DIMS, DOJO_GLOW_BUDGET, DOJO_PROPS, HALL, NAVE, PALETTE_THEMES, PALETTE_THEME_IDS, RING, RUNE_SLOTS, TIER,
  buildDojo, getDojo, getDojoProp, glowCount, placeDojo, stampDojo, techniqueStele, techniqueWorkbench, type DojoAnchors,
} from '../src/voxel/dojo';
import { frameAt } from '../src/voxel/doors/doorways';
import { getDoor } from '../src/voxel/gear/doors';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { paletteTable } from '../src/voxel/prefabs/palette';
import { registerStamp } from '../src/voxel/prefabs/place';
import { CarveAir, rotateXZ, rotatedDims, type Rotation } from '../src/voxel/prefabs/schema';
import { PropField, barrierCells } from '../src/voxel/props/field';
import { meshMicroGrid } from '../src/voxel/props/mesher';
import { propBounds, type PlacedProp } from '../src/voxel/props/placement';
import { MICRO, MICRO_PER_VOXEL, buildGrid, footprintOf } from '../src/voxel/props/schema';
import { VoxelWorld } from '../src/voxel/VoxelWorld';

vi.mock('../src/voxel/props/catalog', async (original) => {
  const real = await original<typeof import('../src/voxel/props/catalog')>();
  const { DOJO_PROPS: extra } = await import('../src/voxel/dojo/props');
  // The catalog spreads `DOJO_PROPS` itself since M2 Step 0.3: the patch stands down, as the gallery's does.
  if (extra.every((p) => real.PROPS.includes(p))) return real;
  return { PROPS: [...real.PROPS, ...extra], getProp: (id: string) => extra.find((p) => p.id === id) ?? real.getProp(id) };
});
const realCatalog = await vi.importActual<typeof import('../src/voxel/props/catalog')>('../src/voxel/props/catalog');

const SOURCES = import.meta.glob('../src/voxel/dojo/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const ROTATIONS = [0, 1, 2, 3] as const;
const dojo = getDojo(), g = dojo.grid;
const block = (x: number, y: number, z: number): boolean => g.isBlock(x, y, z);

const ORIGIN = { x: 20, y: 4, z: 20 };
/** A flat meadow with the dojo on it, furnished: every prop's Barrier cells are laid. */
function site(rotation: Rotation = 0, palette?: Parameters<typeof stampDojo>[3]) {
  const world = new VoxelWorld(96, 64, 96);
  for (let z = 0; z < 96; z++) for (let x = 0; x < 96; x++) {
    world.setBlock(x, 0, z, B.Bedrock);
    for (let y = 1; y <= 3; y++) world.setBlock(x, y, z, B.Dirt);
    world.setBlock(x, 4, z, B.Grass);
  }
  const placed = stampDojo(world, ORIGIN, rotation, palette);
  return { world, ...placed, field: new PropField(world, placed.props) };
}
const sites = ROTATIONS.map((r) => site(r));

function anchorCells(a: DojoAnchors): { name: string; cell: Cell & { facing: string } }[] {
  return Object.entries(a).flatMap(([name, v]) => (Array.isArray(v) ? v : [v]).map((cell, i) => ({ name: Array.isArray(v) ? `${name}[${i}]` : name, cell })));
}

/** Every cell a walker who never drops or climbs more than one can reach. */
function flood(world: VoxelWorld, start: Cell): Set<string> {
  const key = (c: Cell): string => `${c.x},${c.y},${c.z}`;
  const seen = new Set([key(start)]), queue = [start];
  for (let i = 0; i < queue.length; i++) {
    const a = queue[i];
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const dy of [0, 1, -1]) {
      const n = { x: a.x + dx, y: a.y + dy, z: a.z + dz };
      if (seen.has(key(n)) || !moveLegal(world, a, n, 1)) continue;
      seen.add(key(n));
      queue.push(n);
    }
  }
  return seen;
}

describe('the compound as a blueprint', () => {
  it('builds the same voxels, anchors and furniture every time', () => {
    const a = buildDojo(), b = buildDojo();
    expect(a.grid.cells).toEqual(b.grid.cells);
    expect(JSON.stringify({ ...a, grid: 0 })).toBe(JSON.stringify({ ...b, grid: 0 }));
    expect(getDojo()).toBe(getDojo());
  });

  it('is cloud_crane_mountain_dojo, 45 x 39, with its gate on the south side', () => {
    expect([dojo.id, dojo.placement, dojo.category]).toEqual(['cloud_crane_mountain_dojo', 'surface', 'sect']);
    expect(dojo.dims).toEqual({ x: 45, y: 32, z: 39 });
    expect([g.w, g.h, g.d]).toEqual([DOJO_DIMS.x, DOJO_DIMS.y, DOJO_DIMS.z]);
    expect(dojo.sockets).toHaveLength(1);
    expect(dojo.sockets[0]).toMatchObject({ side: 'S' });
    expect(Object.values(dojo.materialCost).every((n) => n > 0)).toBe(true);
  });

  it('holds only real blocks, no Barrier of its own, and decides every cell of the plot', () => {
    let used = 0;
    for (const c of g.cells) {
      if (c === CarveAir) continue;
      used++;
      expect(c > B.Air && c < BLOCK_COUNT && c !== B.Barrier && c !== B.Bedrock && BLOCKS[c] !== undefined, `cell ${c}`).toBe(true);
    }
    expect(used).toBeGreaterThan(5000);
  });

  it('reads no clock, no unseeded random, no three.js and no DOM', () => {
    expect(Object.keys(SOURCES).length).toBeGreaterThanOrEqual(6);
    for (const [file, src] of Object.entries(SOURCES)) {
      const code = src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
      expect(code, file).not.toMatch(/from\s+['"]three|Math\s*\.\s*random|\bDate\b|performance\s*\.|\bdocument\b|\bwindow\b/);
      // The package index pulls the three.js renderer in with it.
      expect(code, file).not.toMatch(/from\s+['"]\.\.\/props['"]/);
    }
  });

  it('has no floating voxels', () => {
    const seen = new Uint8Array(g.cells.length), stack: [number, number, number][] = [];
    const visit = (x: number, y: number, z: number): void => {
      if (!block(x, y, z) || seen[g.index(x, y, z)]) return;
      seen[g.index(x, y, z)] = 1;
      stack.push([x, y, z]);
    };
    for (let x = 0; x < g.w; x++) for (let z = 0; z < g.d; z++) visit(x, 0, z);
    while (stack.length) {
      const [x, y, z] = stack.pop()!;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) if (Math.abs(i) + Math.abs(j) + Math.abs(k) <= 2) visit(x + i, y + j, z + k);
    }
    const adrift: string[] = [];
    g.forEach((x, y, z, c) => { if (c < CarveAir && !seen[g.index(x, y, z)]) adrift.push(`${BLOCKS[c].name} ${x},${y},${z}`); });
    expect(adrift).toEqual([]);
  });

  it('keeps its glow inside the budget, with light in every area', () => {
    expect(glowCount(g)).toBeLessThanOrEqual(DOJO_GLOW_BUDGET);
    const lights: [number, number, number][] = [];
    g.forEach((x, y, z, c) => { if (c === B.Lantern || c === B.SpiritLantern || c === B.SpiritCrystal) lights.push([x, y, z]); });
    for (const a of dojo.areas) {
      expect(lights.some(([x, y, z]) => x >= a.min.x - 6 && x <= a.max.x + 6 && z >= a.min.z - 6 && z <= a.max.z + 6 && y >= a.min.y && y <= a.max.y + 4), a.id).toBe(true);
    }
  });
});

describe('room to move', () => {
  it('has four areas, each an open volume at least six high', () => {
    expect(dojo.areas.map((a) => a.id)).toEqual(['gate', 'courtyard', 'hall', 'terrace']);
    for (const a of dojo.areas) {
      expect(a.max.y - a.min.y + 1, a.id).toBeGreaterThanOrEqual(6);
      const blocked: string[] = [];
      for (let y = a.min.y; y <= a.max.y; y++) for (let z = a.min.z; z <= a.max.z; z++) for (let x = a.min.x; x <= a.max.x; x++) if (block(x, y, z)) blocked.push(`${x},${y},${z}`);
      expect(blocked, a.id).toEqual([]);
    }
  });

  it('keeps the whole 21 x 19 sparring ring level, bare and open to the sky', () => {
    expect([RING.x1 - RING.x0 + 1, RING.z1 - RING.z0 + 1]).toEqual([21, 19]);
    const { world } = sites[0], stones = new Set<number>();
    for (let x = RING.x0; x <= RING.x1; x++) for (let z = RING.z0; z <= RING.z1; z++) {
      const floor = g.get(x, TIER.yard - 1, z);
      expect(WALKABLE[floor]).toBe(1);
      stones.add(floor);
      // Checked in the furnished world, so a rack's Barrier would show up too.
      for (let y = TIER.yard; y < DOJO_DIMS.y; y++) expect(world.getBlock(ORIGIN.x + x, ORIGIN.y + y, ORIGIN.z + z), `${x},${y},${z}`).toBe(B.Air);
    }
    // Yin, yang and the vermilion rim.
    for (const id of [B.Plaster, B.RoofRidge, B.Vermilion]) expect(stones.has(id)).toBe(true);
  });

  it('draws a true taiji: half a turn swaps light for dark', () => {
    const at = (dx: number, dz: number): number => g.get(RING.cx + dx, TIER.yard - 1, RING.cz + dz), swap: Record<number, number> = { [B.Plaster]: B.RoofRidge, [B.RoofRidge]: B.Plaster };
    let light = 0, dark = 0;
    for (let dx = -7; dx <= 7; dx++) for (let dz = -7; dz <= 7; dz++) {
      const c = at(dx, dz);
      if (!(c in swap)) continue;
      if (c === B.Plaster) light++; else dark++;
      if (dx !== 0 || dz !== 0) expect(at(-dx, -dz), `${dx},${dz}`).toBe(swap[c]);
    }
    expect(Math.abs(light - dark)).toBeLessThanOrEqual(1);
    expect(light).toBeGreaterThan(50);
  });

  it('gives the hall a 23 x 17 shell, nine clear voxels over the nave and six everywhere else', () => {
    expect([HALL.z1 - HALL.z0 + 1, HALL.x1 - HALL.x0 + 1]).toEqual([23, 17]);
    const headroom = (x: number, z: number): number => {
      let feet = TIER.hall;
      while (feet < TIER.hall + 2 && block(x, feet, z)) feet++;
      let n = 0;
      while (!block(x, feet + n, z)) n++;
      return n;
    };
    for (let x = NAVE.x0; x <= NAVE.x1; x++) for (let z = NAVE.z0; z <= NAVE.z1; z++) expect(headroom(x, z), `nave ${x},${z}`).toBeGreaterThanOrEqual(9);
    for (let x = HALL.x0 + 1; x < HALL.x1; x++) for (let z = HALL.z0 + 1; z < HALL.z1; z++) {
      const floor = block(x, TIER.hall, z) ? TIER.hall + 1 : TIER.hall;
      if (block(x, floor, z)) continue; // a column, a partition or the crane's panel
      expect(headroom(x, z), `hall ${x},${z}`).toBeGreaterThanOrEqual(floor === TIER.hall ? 6 : 5); // the dais takes one
    }
  });
});

describe('doors', () => {
  it.each(ROTATIONS)('turned %i quarters, every doorway is framed for the door that goes in it', (r) => {
    // Doorways are read in the bare building: doors and furniture write nothing into them.
    const { world, doors } = sites[r];
    expect(doors).toHaveLength(4);
    expect(new Set(doors.map((d) => d.id)).size).toBe(4);
    for (const d of doors) {
      const def = getDoor(d.style, d.size), [dx, dz] = [[0, -1], [1, 0], [0, 1], [-1, 0]][d.rot];
      expect([def.width, def.height]).toEqual(d.size === '3x4' ? [3, 4] : [4, 5]);
      expect(frameAt(world, d.x, d.y, d.z, dx, dz), d.id).toEqual({ x: d.x, y: d.y, z: d.z, rot: d.rot, width: def.width, height: def.height });
      // Two clear cells on each side, the width of the door, so both leaves can swing.
      const along = dx !== 0 ? [0, 1] : [1, 0];
      for (let i = 0; i < def.width; i++) for (const s of [-2, -1, 1, 2]) for (let h = 0; h < 3; h++) {
        const c = [d.x + along[0] * i + dx * s, d.y + h, d.z + along[1] * i + dz * s] as const;
        expect(world.isSolid(...c), `${d.id} ${s},${h}`).toBe(false);
      }
    }
  });
});

describe('anchors', () => {
  it('exports every gameplay anchor', () => {
    const a = dojo.anchors;
    expect(Object.keys(a).sort()).toEqual(['discipleSpots', 'dummySpots', 'gateEntry', 'masterSpot', 'meditationSpot', 'sparringCenter', 'steleSpot', 'workbenchSpot']);
    expect([a.discipleSpots.length, a.dummySpots.length]).toEqual([4, 3]);
    expect(a.sparringCenter).toMatchObject({ x: RING.cx, z: RING.cz });
  });

  it.each(ROTATIONS)('turned %i quarters, all of them are dry standing room joined to the gate', (r) => {
    const { world, anchors } = sites[r], reach = flood(world, anchors.gateEntry);
    for (const { name, cell: c } of anchorCells(anchors)) {
      expect(isStandable(world, c.x, c.y, c.z), name).toBe(true);
      expect(world.getBlock(c.x, c.y, c.z), name).toBe(B.Air);
      expect(reach.has(`${c.x},${c.y},${c.z}`), `${name} from the gate`).toBe(true);
      expect(flood(world, c).has(`${anchors.gateEntry.x},${anchors.gateEntry.y},${anchors.gateEntry.z}`), `${name} back to the gate`).toBe(true);
    }
  });

  it.each(ROTATIONS)('turned %i quarters, the way runs gate, courtyard, hall, terrace, furniture and all', (r) => {
    const { world, anchors: a } = sites[r], { x: w, z: d } = dojo.dims;
    const inArea = (c: Cell, box: { x0: number; z0: number; x1: number; z1: number }): boolean => {
      const p = rotateXZ(box.x0, box.z0, w, d, r), q = rotateXZ(box.x1, box.z1, w, d, r), x = c.x - ORIGIN.x, z = c.z - ORIGIN.z;
      return x >= Math.min(p.x, q.x) && x <= Math.max(p.x, q.x) && z >= Math.min(p.z, q.z) && z <= Math.max(p.z, q.z);
    };
    for (const [from, to] of [[a.gateEntry, a.sparringCenter], [a.sparringCenter, a.masterSpot], [a.masterSpot, a.meditationSpot], [a.meditationSpot, a.gateEntry]]) {
      const path = findPath(world, from, to, { goalSnap: 0 });
      expect(path.reachable).toBe(true);
    }
    // One walk from the gate to the falls goes through all four, and never gets its feet wet.
    const walk = findPath(world, a.gateEntry, a.meditationSpot, { goalSnap: 0 });
    expect(walk.reachable).toBe(true);
    const first = (box: Parameters<typeof inArea>[1]): number => walk.cells.findIndex((c) => inArea(c, box));
    const steps = first({ x0: 25, z0: 23, x1: 35, z1: 33 }), yard = first({ x0: 20, z0: 1, x1: 40, z1: 21 }), hall = first(HALL), terrace = first({ x0: 0, z0: 25, x1: 18, z1: 38 });
    expect(steps).toBeGreaterThan(0);
    expect(yard).toBeGreaterThan(steps);
    expect(hall).toBeGreaterThan(yard);
    expect(terrace).toBeGreaterThan(hall);
    expect(walk.cells.every((c) => world.getBlock(c.x, c.y, c.z) === B.Air)).toBe(true);
  });

  it('puts each anchor in front of the thing it is for', () => {
    const step = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] } as const;
    const faces = (c: { x: number; z: number; facing: 'N' | 'E' | 'S' | 'W' }, tag: string): void => {
      const p = dojo.propPlacements.find((q) => q.tag === tag)!, b = propBounds(getDojoProp(p.propId), p), [dx, dz] = step[c.facing];
      const ahead = [1, 2].some((k) => {
        const x = c.x + 0.5 + dx * k, z = c.z + 0.5 + dz * k;
        return x > b.min.x - 0.5 && x < b.max.x + 0.5 && z > b.min.z - 0.5 && z < b.max.z + 0.5;
      });
      expect(ahead, tag).toBe(true);
    };
    const a = dojo.anchors;
    a.dummySpots.forEach((c, i) => faces(c, `dojo_dummy_${i}`));
    faces(a.workbenchSpot, 'technique_workbench');
    faces(a.steleSpot, 'technique_stele');
    // The master looks down the hall at the door; the meditation spot looks at the crystal and the falls.
    expect(a.masterSpot.y).toBe(TIER.hall + 1);
    const view = Array.from({ length: a.meditationSpot.x }, (_, i) => g.get(a.meditationSpot.x - 1 - i, a.meditationSpot.y, a.meditationSpot.z));
    expect(view).toContain(B.SpiritCrystal);
    expect(g.get(4, TIER.terrace + 8, a.meditationSpot.z)).toBe(B.Water);
    // Each disciple has a mat under them.
    const mats = dojo.propPlacements.filter((p) => p.tag === 'disciple_mat').map((p) => propBounds(getDojoProp(p.propId), p));
    for (const c of a.discipleSpots) expect(mats.filter((b) => c.x + 0.5 > b.min.x && c.x + 0.5 < b.max.x && c.z + 0.5 > b.min.z && c.z + 0.5 < b.max.z)).toHaveLength(1);
  });
});

describe('furniture', () => {
  it('names only props that exist: the catalog\'s own, or this pack\'s two', () => {
    const own = new Set(DOJO_PROPS.map((p) => p.id)), real = new Set(realCatalog.PROPS.map((p) => p.id));
    expect([...own].sort()).toEqual(['technique_stele', 'technique_workbench']);
    // In the catalog once at most, and then as this pack's own definition (no other prop took the id).
    for (const def of DOJO_PROPS) expect(realCatalog.PROPS.filter((p) => p.id === def.id).every((p) => p === def) && realCatalog.PROPS.filter((p) => p.id === def.id).length <= 1, `${def.id} clashes with the catalog`).toBe(true);
    for (const p of dojo.propPlacements) {
      expect(own.has(p.propId) || real.has(p.propId), p.propId).toBe(true);
      expect([p.x, p.y, p.z].every((v) => Number.isInteger(v * 8))).toBe(true);
    }
    const tags = dojo.propPlacements.map((p) => p.tag);
    for (const t of ['technique_workbench', 'technique_stele', 'dojo_dummy_0', 'dojo_dummy_1', 'dojo_dummy_2']) expect(tags.filter((x) => x === t), t).toHaveLength(1);
    for (const t of ['weapon_rack', 'scroll_wall', 'lamp', 'meditation_mat']) expect(tags).toContain(t);
    expect(() => getDojoProp('ikea_shelf')).toThrow(/unknown prop/);
  });

  it.each(ROTATIONS)('turned %i quarters, everything stands on a floor, in no wall and in nobody\'s way', (r) => {
    // A bare copy: the furnished one has Barrier cells where the props are.
    const bare = new VoxelWorld(96, 64, 96), { props } = stampDojo(bare, ORIGIN, r);
    const boxes = props.map((p) => ({ p, b: propBounds(getDojoProp(p.propId), p) }));
    for (const { p, b } of boxes) {
      const label = `${p.tag} ${p.x},${p.y},${p.z}`;
      for (let y = Math.floor(b.min.y); y < b.max.y; y++) for (let z = Math.floor(b.min.z + 1e-6); z < b.max.z - 1e-6; z++) for (let x = Math.floor(b.min.x + 1e-6); x < b.max.x - 1e-6; x++) {
        expect(bare.getBlock(x, y, z), `${label} stuck at ${x},${y},${z}`).toBe(B.Air);
        if (y === b.min.y) expect(SOLID[bare.getBlock(x, y - 1, z)], `${label} hangs at ${x},${z}`).toBe(1);
      }
    }
    for (let i = 0; i < boxes.length; i++) for (let j = 0; j < i; j++) {
      const a = boxes[i].b, b = boxes[j].b, apart = (['x', 'y', 'z'] as const).some((k) => a.min[k] >= b.max[k] - 1e-6 || b.min[k] >= a.max[k] - 1e-6);
      expect(apart, `${boxes[i].p.tag} in ${boxes[j].p.tag}`).toBe(true);
    }
  });
});

describe('technique_workbench and technique_stele', () => {
  const cases = DOJO_PROPS.map((def) => ({ id: def.id, def }));

  it.each(cases)('$id builds deterministically and fills its box', ({ def }) => {
    const a = buildGrid(def), b = buildGrid(def), m = meshMicroGrid(a);
    expect(a.cells).toEqual(b.cells);
    expect(a.glow).toEqual(b.glow);
    expect([...a.facePaint]).toEqual([...b.facePaint]);
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    m.positions.forEach((v, i) => {
      min[i % 3] = Math.min(min[i % 3], v);
      max[i % 3] = Math.max(max[i % 3], v);
    });
    expect(min).toEqual([0, 0, 0]);
    expect(max).toEqual([def.dims.x * MICRO, def.dims.y * MICRO, def.dims.z * MICRO]);
  });

  it.each(cases)('$id is closed quarter-scale geometry of furniture size', ({ def }) => {
    const grid = buildGrid(def), m = meshMicroGrid(grid), p = m.positions;
    expect(MICRO).toBe(0.25);
    expect(p.every((v) => Number.isInteger(v * MICRO_PER_VOXEL))).toBe(true);
    expect(m.indices.every((i) => i < m.quadCount * 4)).toBe(true);
    let six = 0;
    for (let i = 0; i < m.indices.length; i += 3) {
      const [a, b, c] = [m.indices[i] * 3, m.indices[i + 1] * 3, m.indices[i + 2] * 3];
      six += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) + p[a + 1] * (p[b + 2] * p[c] - p[b] * p[c + 2]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
    }
    expect(six / 6).toBeCloseTo(grid.filled * MICRO ** 3, 4);
    expect(def.footprintVoxels).toEqual(footprintOf(def.dims));
    expect(Math.max(def.dims.x, def.dims.z) * MICRO).toBeLessThanOrEqual(4);
    expect(def.dims.y * MICRO).toBeLessThanOrEqual(4);
    const colors = new Set([...grid.cells, ...grid.facePaint.values()]);
    colors.delete(-1);
    expect(colors.size).toBeGreaterThanOrEqual(6);
  });

  it.each(cases)('$id glows cyan, and only in part', ({ def }) => {
    const grid = buildGrid(def);
    expect(def.emissive).toBe(true);
    let lit = 0;
    grid.forEach((_x, _y, _z, color, glow) => {
      if (glow <= 0) return;
      lit++;
      const [r, gr, b] = [(color >> 16) & 255, (color >> 8) & 255, color & 255];
      expect(b > r && gr > r, color.toString(16)).toBe(true);
    });
    expect(lit).toBeGreaterThan(20);
    expect(lit / grid.filled).toBeLessThan(0.25);
  });

  it.each(cases)('$id is one piece: its floating parts ride on Qi', ({ def }) => {
    const grid = buildGrid(def), { x: dx, y: dy, z: dz } = grid.dims, seen = new Set<number>(), stack: [number, number, number][] = [];
    const visit = (x: number, y: number, z: number): void => {
      if (x < 0 || y < 0 || z < 0 || x >= dx || y >= dy || z >= dz || !grid.has(x, y, z) || seen.has(grid.index(x, y, z))) return;
      seen.add(grid.index(x, y, z));
      stack.push([x, y, z]);
    };
    for (let x = 0; x < dx; x++) for (let z = 0; z < dz; z++) visit(x, 0, z);
    while (stack.length) {
      const [x, y, z] = stack.pop()!;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) if (Math.abs(i) + Math.abs(j) + Math.abs(k) <= 2) visit(x + i, y + j, z + k);
    }
    expect(seen.size).toBe(grid.filled);
  });

  it('lays five separate rune slots on the table top, open to the hand', () => {
    const grid = buildGrid(techniqueWorkbench);
    expect(RUNE_SLOTS).toHaveLength(5);
    for (const [x, z] of RUNE_SLOTS) {
      expect(grid.glow[grid.index(x, 3, z)], `slot ${x},${z}`).toBeGreaterThan(0);
      expect(grid.has(x, 4, z), `slot ${x},${z} is covered`).toBe(false);
    }
    for (let i = 0; i < 5; i++) for (let j = 0; j < i; j++) expect(Math.abs(RUNE_SLOTS[i][0] - RUNE_SLOTS[j][0]) + Math.abs(RUNE_SLOTS[i][1] - RUNE_SLOTS[j][1])).toBeGreaterThanOrEqual(3);
  });

  it('suits a cultivator 1.8 tall: the table below the elbow, the stele a head taller', () => {
    expect(4 * MICRO).toBeLessThan(1.2);
    expect(techniqueStele.dims.y * MICRO).toBeGreaterThan(2);
    // Glyphs start at shin height and end above the eyes.
    const grid = buildGrid(techniqueStele), ys: number[] = [];
    grid.forEach((_x, y, _z, _c, glow) => { if (glow > 0) ys.push(y * MICRO); });
    expect(Math.min(...ys)).toBeLessThan(1);
    expect(Math.max(...ys)).toBeGreaterThan(1.8);
  });

  it.each(cases)('once in the catalog, $id blocks bodies, shatters under a blast and can be mended', ({ def }) => {
    const { world, field } = site(), prop = field.props.find((p) => p.propId === def.id)!;
    expect(prop.cells).toEqual(barrierCells(def, prop));
    expect(prop.cells.length).toBeGreaterThan(2);
    for (const c of prop.cells) expect(world.getBlock(c.x, c.y, c.z)).toBe(B.Barrier);
    const report = field.shatterInSphere(field.centerOf(prop.id), 0.8);
    expect(report.shattered.map((p) => p.propId)).toContain(def.id);
    const pieces = report.debris.filter((d) => d.size === MICRO);
    expect(pieces.length).toBeGreaterThanOrEqual(20);
    expect(pieces.some((d) => d.glow > 0)).toBe(true);
    for (const c of prop.cells) expect(world.getBlock(c.x, c.y, c.z)).toBe(B.Air);
    expect(field.restore(prop.id)).toBe(true);
    expect(prop.shattered).toBe(false);
    for (const c of prop.cells) expect(world.getBlock(c.x, c.y, c.z)).toBe(B.Barrier);
  });
});

describe('palettes', () => {
  it('re-exports the library\'s six themes', () => {
    expect(PALETTE_THEME_IDS).toHaveLength(6);
    for (const id of PALETTE_THEME_IDS) expect(PALETTE_THEMES[id].id).toBe(id);
  });

  it.each(PALETTE_THEME_IDS)('%s repaints the compound by its table, keeps collision and adds no glow', (theme) => {
    const world = new VoxelWorld(96, 64, 96), { stamp } = stampDojo(world, ORIGIN, 0, theme), table = paletteTable(theme);
    let changed = 0, wrong = 0, moved = 0;
    g.forEach((x, y, z, c) => {
      const now = world.getBlock(ORIGIN.x + x, ORIGIN.y + y, ORIGIN.z + z), was = c === CarveAir ? B.Air : c;
      if (now !== (c === CarveAir ? B.Air : table[c])) wrong++;
      if (now !== was) changed++;
      if (SOLID[now] !== SOLID[was] || WALKABLE[now] !== WALKABLE[was]) moved++;
    });
    expect([wrong, moved]).toEqual([0, 0]);
    if (theme === 'emerald_jade') expect(changed).toBe(0);
    else expect(changed).toBeGreaterThan(200);
    const glow = [...stamp.voxels.values()].filter((id) => id === B.Lantern || id === B.SpiritLantern || id === B.SpiritCrystal || id === B.OvenGlow).length;
    expect(glow).toBe(glowCount(g));
    // The shared blueprint itself is never painted.
    expect(getDojo().grid.cells).toEqual(buildDojo().grid.cells);
  });
});

describe('placing it', () => {
  it.each(ROTATIONS)('turned %i quarters, anchors, doors and props land with their blocks', (r) => {
    const { stamp, anchors, doors, props } = sites[r], dims = rotatedDims(dojo.dims, r);
    const again = placeDojo(dojo, stamp.origin, stamp.rotation);
    expect({ anchors, doors, props }).toEqual(again);
    for (const p of [...doors, ...props]) {
      expect(p.x >= ORIGIN.x && p.x < ORIGIN.x + dims.x && p.z >= ORIGIN.z && p.z < ORIGIN.z + dims.z, 'propId' in p ? p.propId : p.id).toBe(true);
    }
    // The stele keeps its back to the hall whichever way the compound is turned.
    const stele = props.find((p) => p.tag === 'technique_stele')! as PlacedProp, b = propBounds(techniqueStele, stele), s = anchors.steleSpot;
    expect(Math.hypot((b.min.x + b.max.x) / 2 - s.x - 0.5, (b.min.z + b.max.z) / 2 - s.z - 0.5)).toBeLessThan(2.5);
    expect(stele.rot).toBe(r);
  });

  it('registers as a prefab and can be hammered back, block for block', () => {
    const world = new VoxelWorld(96, 64, 96), registry = new PrefabRegistry(world), { stamp } = stampDojo(world, ORIGIN, 0, 'redstone_slate');
    const info = registerStamp(registry, world, stamp);
    expect(info.name).toBe('Cloud-Crane Mountain Dojo');
    const broken = [[30, 11, 35], [17, 13, 12], [9, 8, 12]].map(([x, y, z]) => ({ x: ORIGIN.x + x, y: ORIGIN.y + y, z: ORIGIN.z + z }));
    const before = broken.map((c) => world.getBlock(c.x, c.y, c.z));
    for (const c of broken) {
      expect(registry.prefabAt(c.x, c.y, c.z)?.id).toBe(info.id);
      world.setBlock(c.x, c.y, c.z, B.Air);
    }
    expect(info.missingVoxels).toBe(broken.length);
    registry.repairPrefab(info.id, 100);
    expect(broken.map((c) => world.getBlock(c.x, c.y, c.z))).toEqual(before);
    expect([before.every((id) => id !== B.Air), info.missingVoxels]).toEqual([true, 0]);
  });

  it('refuses a plot it does not fit', () => {
    expect(() => stampDojo(new VoxelWorld(32, 64, 32), { x: 0, y: 4, z: 0 })).toThrow(RangeError);
  });
});
