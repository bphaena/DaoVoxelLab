/** Noble Manor Estate: shell and headroom, rooms and steward anchors, doors, furniture, grounds, glow, repair. */
import { describe, expect, it, vi } from 'vitest';
import { findPath, isStandable } from '../src/npc/Pathfinder';
import { BLOCKS, BLOCK_COUNT, BlockId, EMISSIVE, INDESTRUCTIBLE, SOLID } from '../src/voxel/blocks';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { VoxelWorld } from '../src/voxel/VoxelWorld';
import {
  HALL, MANOR_ANCHORS, MANOR_DOORWAYS, MANOR_PROPS, MANOR_PROP_PLACEMENTS, MANOR_ROOMS, MID, SUITE, WING, getManor, getManorProp, stampManor,
  type ManorAnchor, type ManorAnchors, type ManorRoom,
} from '../src/voxel/manorEstate';
import { CarveAir, PALETTE_THEME_IDS, ROTATIONS, Unchanged, registerStamp, removeStamp, socketCells, worldSocket } from '../src/voxel/prefabs';
import { PropField, barrierCells } from '../src/voxel/props/field';
import { meshMicroGrid } from '../src/voxel/props/mesher';
import { propBounds } from '../src/voxel/props/placement';
import { MICRO, buildGrid, footprintOf } from '../src/voxel/props/schema';

// The pack is not in the shared catalog; the prop field looks props up there, so lend it ours.
vi.mock('../src/voxel/props/catalog', async (original) => {
  const real = await original<typeof import('../src/voxel/props/catalog')>();
  const { MANOR_PROPS: ours } = await import('../src/voxel/manorEstate/props');
  return { ...real, PROPS: [...real.PROPS, ...ours], getProp: (id: string) => ours.find((p) => p.id === id) ?? real.getProp(id) };
});

type Cell = { x: number; y: number; z: number };
const FLOOR = 9, ORIGIN = { x: 8, y: FLOOR, z: 8 };
const bp = getManor(), g = bp.grid;
const STEP = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] } as const;
const STATES = MANOR_PROPS.flatMap((def) => [undefined, ...Object.keys(def.variants ?? {})].map((variant) => ({ label: variant ? `${def.id}:${variant}` : def.id, def, variant })));

function meadow(size = 64): VoxelWorld {
  const w = new VoxelWorld(size, 64, size);
  w.fill(0, 1, 0, size - 1, 7, size - 1, BlockId.Dirt);
  w.fill(0, 8, 0, size - 1, 8, size - 1, BlockId.Grass);
  return w;
}
const key = (c: Cell): string => `${c.x},${c.y},${c.z}`;
const reaches = (w: VoxelWorld, a: Cell, b: Cell): boolean => findPath(w, a, b, { goalSnap: 0, allowDrop: 1, maxExpansions: 90000 }).reachable;
const headroom = (x: number, y: number, z: number): number => {
  let n = 0;
  while (y + n < g.h && !g.isBlock(x, y + n, z)) n++;
  return n;
};
const work = (r: ManorRoom): ManorAnchor[] => {
  const s = r.stewardAnchors;
  return [r.enter, ...s.candleSpots, ...s.diningServiceSpots, ...s.bedSpots, ...(s.hearthSpot ? [s.hearthSpot] : [])];
};
const posts = (a: ManorAnchors): ManorAnchor[] => [a.arrival, a.gate, a.bridge, a.hallDoor, a.audience, a.stairs, a.balcony, ...a.attendants];
const room = (id: string): ManorRoom => MANOR_ROOMS.find((r) => r.id === id)!;
/** Most headroom over the free floor of a room, and the least of the highest two thirds (lamps and beams aside). */
const clear = (r: ManorRoom): { min: number; typical: number } => {
  const h: number[] = [];
  for (let z = r.bounds.min.z; z <= r.bounds.max.z; z++) for (let x = r.bounds.min.x; x <= r.bounds.max.x; x++) {
    const y = r.bounds.min.y;
    if (g.isBlock(x, y - 1, z) && !g.isBlock(x, y, z)) h.push(headroom(x, y, z));
  }
  h.sort((a, b) => a - b);
  return { min: h[0], typical: h[Math.floor(h.length / 3)] };
};

describe('Noble Manor Estate: shell', () => {
  it('fills a 49 x 49 plot with real, breakable blocks and an unbroken base', () => {
    expect(bp.dims).toEqual({ x: 49, y: 32, z: 49 });
    let top = 0;
    g.forEach((x, y, z, c) => {
      if (c === CarveAir || c === Unchanged) return;
      if (!(c > 0 && c < BLOCK_COUNT) || INDESTRUCTIBLE[c] === 1) throw new Error(`bad block ${c} at ${x},${y},${z}`);
      top = Math.max(top, y);
    });
    expect(bp.dims.y - 1 - top).toBeLessThanOrEqual(2);
    for (let z = 0; z < 49; z++) for (let x = 0; x < 49; x++) expect(g.isBlock(x, 0, z), `base ${x},${z}`).toBe(true);
  });

  it('has no floating voxels: everything hangs together, face to face, down to the base', () => {
    const seen = new Set<number>(), stack: [number, number, number][] = [];
    const push = (x: number, y: number, z: number): void => {
      if (!g.isBlock(x, y, z) || seen.has(g.index(x, y, z))) return;
      seen.add(g.index(x, y, z));
      stack.push([x, y, z]);
    };
    for (let z = 0; z < 49; z++) for (let x = 0; x < 49; x++) push(x, 0, z);
    while (stack.length) {
      const [x, y, z] = stack.pop()!;
      push(x + 1, y, z); push(x - 1, y, z); push(x, y + 1, z); push(x, y - 1, z); push(x, y, z + 1); push(x, y, z - 1);
    }
    const floating: string[] = [];
    g.forEach((x, y, z, c) => {
      if (g.isBlock(x, y, z) && !seen.has(g.index(x, y, z))) floating.push(`${BLOCKS[c].name}@${x},${y},${z}`);
    });
    expect(floating).toEqual([]);
  });

  it('soars in the hall and stays snug in the private rooms', () => {
    expect(clear(room('grand_hall')).typical).toBeGreaterThanOrEqual(7);
    // From the carpet to the ceiling, the whole way from the great door to the dais.
    for (let z = 9; z <= 16; z++) for (let x = 22; x <= 26; x++) expect(headroom(x, HALL + 1, z), `nave ${x},${z}`).toBeGreaterThanOrEqual(7);
    for (const id of ['master_bedchamber', 'master_study', 'dressing_room', 'kitchen', 'pantry', 'steward_quarters', 'armory']) {
      const c = clear(room(id));
      expect(c.typical, id).toBeGreaterThanOrEqual(5);
      expect(c.typical, id).toBeLessThanOrEqual(6);
      expect(c.min, `${id} under its lamp`).toBeGreaterThanOrEqual(4);
    }
  });

  it('has doorways of 3 x 4 or more, the hall a five-wide middle bay between two 4 x 5 pairs', () => {
    for (const d of MANOR_DOORWAYS) for (let t = -1; t <= 1; t++) {
      const along = d.inward === 'N' || d.inward === 'S';
      expect(headroom(d.x + (along ? t : 0), d.y, d.z + (along ? 0 : t)), d.id).toBeGreaterThanOrEqual(4);
    }
    for (let x = MID - 2; x <= MID + 2; x++) {
      expect(headroom(x, HALL + 1, 17)).toBeGreaterThanOrEqual(6);
      expect(headroom(x, WING + 1, 43)).toBeGreaterThanOrEqual(6);
    }
    for (const x0 of [15, 30]) for (let x = x0; x < x0 + 4; x++) expect(headroom(x, HALL + 1, 17)).toBeGreaterThanOrEqual(5);
    const doors = stampManor(meadow(), ORIGIN).doors;
    expect(doors.filter((d) => d.size === '4x5').map((d) => d.id)).toEqual(['hall_west', 'hall_east']);
    expect(doors).toHaveLength(MANOR_DOORWAYS.length);
  });

  it('climbs to the suite by stairs three wide with room to jump on every step', () => {
    for (let i = 1; i <= 9; i++) for (let x = 37; x <= 39; x++) {
      expect(g.isBlock(x, HALL + i, 15 - i)).toBe(true);
      expect(headroom(x, HALL + i + 1, 15 - i), `step ${i}`).toBeGreaterThanOrEqual(6);
    }
    for (let z = 4; z <= 5; z++) for (let x = 33; x <= 39; x++) expect(headroom(x, SUITE + 1, z), `landing ${x},${z}`).toBeGreaterThanOrEqual(5);
  });

  it('links the wings under cover: terrace, verandas and galleries have a roof all the way', () => {
    const roofed = (x: number, y: number, z: number): void => {
      const n = headroom(x, y, z);
      expect(n, `${x},${z}`).toBeGreaterThanOrEqual(4);
      expect(y + n, `no roof over ${x},${z}`).toBeLessThan(g.h);
    };
    for (const m of [(x: number) => x, (x: number) => 48 - x]) {
      for (let z = 22; z <= 42; z++) for (const x of [12, 13]) roofed(m(x), WING + 1, z);
      for (let x = 12; x <= 20; x++) for (let z = 40; z <= 42; z++) roofed(m(x), WING + 1, z);
      for (let x = 6; x <= MID; x++) for (const z of [18, 19]) roofed(m(x), HALL + 1, z);
    }
  });
});

describe('Noble Manor Estate: rooms and stewards', () => {
  it('names five zones, and gives every indoor room a lamp to tend and a floor to sweep', () => {
    expect([...new Set(MANOR_ROOMS.map((r) => r.zone))].sort()).toEqual(['gatehouse_court', 'kitchen_wing', 'master_suite', 'reception_hall', 'steward_wing']);
    expect(new Set(MANOR_ROOMS.map((r) => r.id)).size).toBe(MANOR_ROOMS.length);
    for (const r of MANOR_ROOMS) {
      const t = r.stewardAnchors.tidyZone;
      expect(t.max.x >= t.min.x && t.max.z >= t.min.z && t.min.y === t.max.y, r.id).toBe(true);
      if (r.id !== 'courtyard') expect(r.stewardAnchors.candleSpots.length, r.id).toBeGreaterThan(0);
    }
    expect(room('grand_hall').stewardAnchors.diningServiceSpots).toHaveLength(5);
    expect(room('master_bedchamber').stewardAnchors.bedSpots).toHaveLength(2);
    expect(room('steward_quarters').stewardAnchors.bedSpots).toHaveLength(2);
    expect(MANOR_ROOMS.filter((r) => r.stewardAnchors.hearthSpot).map((r) => r.id)).toEqual(['kitchen']);
  });

  it('points each anchor at what it is for', () => {
    const world = meadow(), m = stampManor(world, ORIGIN);
    const boxes = m.props.map((p) => ({ id: p.propId, b: propBounds(getManorProp(p.propId), p) }));
    const facing = (a: ManorAnchor, ids: readonly string[]): boolean => [0.9, 1.4].some((d) => {
      const x = a.x + 0.5 + STEP[a.facing][0] * d, z = a.z + 0.5 + STEP[a.facing][1] * d;
      return boxes.some(({ id, b }) => ids.includes(id) && x > b.min.x && x < b.max.x && z > b.min.z && z < b.max.z && Math.abs(b.min.y - a.y) < 1.1);
    });
    for (const r of m.rooms) {
      const s = r.stewardAnchors;
      for (const c of s.candleSpots) {
        expect(EMISSIVE[world.getBlock(c.lamp.x, c.lamp.y, c.lamp.z)], `${r.id} lamp`).toBeGreaterThanOrEqual(1);
        expect(Math.abs(c.lamp.x - c.x) + Math.abs(c.lamp.z - c.z)).toBeLessThanOrEqual(1);
      }
      for (const a of s.diningServiceSpots) expect(facing(a, ['tavern_banquet_table', 'tea_table_set', 'small_table', 'imperial_throne']), `${r.id} service ${key(a)}`).toBe(true);
      for (const a of s.bedSpots) expect(facing(a, ['canopy_bed', 'bunk_bed']), `${r.id} bed ${key(a)}`).toBe(true);
      const h = s.hearthSpot;
      if (h) expect(world.getBlock(h.x + STEP[h.facing][0], h.y + 1, h.z + STEP[h.facing][1])).toBe(BlockId.OvenGlow);
      for (const a of work(r)) {
        expect(a.x >= r.bounds.min.x && a.x <= r.bounds.max.x && a.z >= r.bounds.min.z && a.z <= r.bounds.max.z && a.y >= r.bounds.min.y && a.y <= r.bounds.max.y, `${r.id} holds ${key(a)}`).toBe(true);
      }
    }
  });

  it.each(ROTATIONS)('rotation %i: furnished, every anchor can be stood on and walked to and from the street', (r) => {
    const world = meadow(), m = stampManor(world, ORIGIN, r);
    new PropField(world, m.props);
    for (const c of socketCells(m.stamp, `S${MID}`)) expect(world.getBlock(c.x, c.y, c.z)).toBe(BlockId.Air);
    const street = worldSocket(m.stamp, `S${MID}`).center;
    expect(key(m.anchors.arrival)).toBe(key(street));
    for (const a of [...posts(m.anchors), ...m.rooms.flatMap(work)]) {
      expect(isStandable(world, a.x, a.y, a.z), `stand ${key(a)}`).toBe(true);
      expect(reaches(world, street, a), `street -> ${key(a)}`).toBe(true);
      expect(reaches(world, a, street), `${key(a)} -> street`).toBe(true);
    }
  });
});

describe('Noble Manor Estate: furniture and grounds', () => {
  it.each(ROTATIONS)('rotation %i: every prop stands on something, clear of walls, doorways, anchors and each other', (r) => {
    const world = meadow(), m = stampManor(world, ORIGIN, r), eps = 1e-6;
    const spots = new Set([...posts(m.anchors), ...m.rooms.flatMap(work)].flatMap((a) => [key(a), key({ ...a, y: a.y + 1 })]));
    const boxes = m.props.map((p) => propBounds(getManorProp(p.propId), p));
    const doorway = new Set<string>();
    for (const d of m.doors) for (let t = 0; t < (d.size === '3x4' ? 3 : 4); t++) for (const s of [-1, 0, 1]) {
      const along = d.at.rot % 2 === 0;
      doorway.add(key({ x: d.at.x + (along ? t : s), y: d.at.y, z: d.at.z + (along ? s : t) }));
    }
    m.props.forEach((p, i) => {
      const b = boxes[i], def = getManorProp(p.propId);
      for (let z = Math.floor(b.min.z + eps); z < b.max.z - eps; z++) for (let x = Math.floor(b.min.x + eps); x < b.max.x - eps; x++) {
        const under = world.isSolid(x, b.min.y - 1, z) || boxes.some((o, j) => j !== i && Math.abs(o.max.y - b.min.y) < eps && x + 0.5 > o.min.x && x + 0.5 < o.max.x && z + 0.5 > o.min.z && z + 0.5 < o.max.z);
        expect(under, `${p.propId} floor ${x},${z}`).toBe(true);
        for (let y = Math.floor(b.min.y); y < b.max.y - eps; y++) expect(world.isSolid(x, y, z), `${p.propId} in a wall at ${x},${y},${z}`).toBe(false);
      }
      for (const c of barrierCells(def, p)) {
        expect(spots.has(key(c)), `${p.propId} on an anchor ${key(c)}`).toBe(false);
        expect(doorway.has(key(c)), `${p.propId} in a doorway ${key(c)}`).toBe(false);
      }
      for (let j = 0; j < i; j++) {
        const o = boxes[j];
        const hit = b.min.x < o.max.x - eps && o.min.x < b.max.x - eps && b.min.y < o.max.y - eps && o.min.y < b.max.y - eps && b.min.z < o.max.z - eps && o.min.z < b.max.z - eps;
        expect(hit, `${p.propId} in ${m.props[j].propId}`).toBe(false);
      }
    });
  });

  it('furnishes every room', () => {
    const inside = (r: ManorRoom) => MANOR_PROP_PLACEMENTS.filter((p) => p.x >= r.bounds.min.x - 1 && p.x <= r.bounds.max.x && p.z >= r.bounds.min.z && p.z <= r.bounds.max.z && p.y >= r.bounds.min.y && p.y <= r.bounds.min.y + 1);
    for (const id of ['grand_hall', 'service_annex', 'master_bedchamber', 'master_study', 'dressing_room', 'balcony', 'kitchen', 'pantry', 'steward_quarters', 'armory', 'courtyard']) expect(inside(room(id)).length, id).toBeGreaterThanOrEqual(2);
  });

  it('bridges the lotus pond on the axis, high enough to see water under it', () => {
    let water = 0;
    for (let z = 27; z <= 33; z++) for (let x = 18; x <= 30; x++) if (g.get(x, 2, z) === BlockId.Water) { water++; expect(g.isBlock(x, 1, z)).toBe(true); }
    expect(water).toBeGreaterThanOrEqual(70);
    for (let z = 29; z <= 31; z++) for (let x = 23; x <= 25; x++) {
      expect(g.get(x, 2, z)).toBe(BlockId.Water);
      expect(g.isBlock(x, 3, z)).toBe(false);
      expect(g.isBlock(x, 4, z)).toBe(true);
    }
    // Clean footing either side of it.
    for (let z = 22; z <= 38; z++) expect(headroom(15, 3, z), `walk at ${z}`).toBeGreaterThanOrEqual(3);
  });

  it('keeps its glow budget: at most 48 lights, lamps and glowing props together, under every palette', () => {
    for (const theme of [undefined, ...PALETTE_THEME_IDS]) {
      const m = stampManor(meadow(), ORIGIN, 0, theme);
      const lamps = [...m.stamp.voxels.values()].filter((id) => EMISSIVE[id] >= 1).length;
      const glowing = m.props.filter((p) => buildGrid(getManorProp(p.propId), p.variant).glow.some((v) => v > 0)).length;
      expect(lamps + glowing).toBeLessThanOrEqual(48);
      expect(lamps).toBeGreaterThanOrEqual(28);
    }
    expect([...g.cells].filter((c) => c === BlockId.PaperScreen).length).toBeLessThanOrEqual(460);
  });
});

describe('Noble Manor Estate: in the world', () => {
  it.each(PALETTE_THEME_IDS)('wears %s without changing its collision or adding light', (theme) => {
    const plain = stampManor(meadow(), ORIGIN), themed = stampManor(meadow(), ORIGIN, 0, theme);
    expect([...themed.stamp.voxels.keys()]).toEqual([...plain.stamp.voxels.keys()]);
    for (const [i, id] of themed.stamp.voxels) {
      const was = plain.stamp.voxels.get(i)!;
      if (SOLID[id] !== SOLID[was] || EMISSIVE[id] > EMISSIVE[was]) throw new Error(`${BLOCKS[was].name} -> ${BLOCKS[id].name}`);
    }
  });

  it('can be blasted, hammered back whole, and taken away again', () => {
    const world = meadow(), { stamp } = stampManor(world, ORIGIN, 1, 'imperial_gold');
    const registry = new PrefabRegistry(world), info = registerStamp(registry, world, stamp);
    expect(info.totalVoxels).toBe(stamp.voxels.size);
    for (const [x, y, z] of [[24, 8, 24], [40, 12, 24], [12, 5, 40]]) world.carveSphere(ORIGIN.x + x, FLOOR + y, ORIGIN.z + z, 8);
    expect(registry.integrity(info.id)).toBeLessThan(1);
    registry.repairAll();
    for (const [i, id] of stamp.voxels) if (world.getBlockByIndex(i) !== id) throw new Error(`voxel ${i} not repaired`);
    for (const i of stamp.carved) if (world.getBlockByIndex(i) !== BlockId.Air) throw new Error('room filled in');
    registry.dispose();
    const fresh = meadow(), before = fresh.snapshot();
    removeStamp(fresh, stampManor(fresh, ORIGIN, 1).stamp);
    expect(fresh.snapshot().every((v, i) => v === before[i])).toBe(true);
  });
});

describe('manor props', () => {
  it.each(STATES)('$label is deterministic, fills its box, has no loose pieces and keeps its budgets', ({ def, variant }) => {
    const grid = buildGrid(def, variant), mesh = meshMicroGrid(grid), { x: dx, y: dy, z: dz } = grid.dims;
    expect(meshMicroGrid(buildGrid(def, variant))).toEqual(mesh);
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    mesh.positions.forEach((v, i) => {
      min[i % 3] = Math.min(min[i % 3], v);
      max[i % 3] = Math.max(max[i % 3], v);
    });
    expect(min).toEqual([0, 0, 0]);
    expect(max).toEqual([dx * MICRO, dy * MICRO, dz * MICRO]);
    expect(def.footprintVoxels).toEqual(footprintOf(def.dims));
    // Touching by a face or an edge counts as joined, as in the shared catalog.
    const seen = new Set<number>(), stack: [number, number, number][] = [];
    const push = (x: number, y: number, z: number): void => {
      if (!grid.has(x, y, z) || seen.has(grid.index(x, y, z))) return;
      seen.add(grid.index(x, y, z));
      stack.push([x, y, z]);
    };
    for (let x = 0; x < dx; x++) for (let z = 0; z < dz; z++) push(x, 0, z);
    while (stack.length) {
      const [x, y, z] = stack.pop()!;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) if (Math.abs(i) + Math.abs(j) + Math.abs(k) <= 2) push(x + i, y + j, z + k);
    }
    expect(seen.size).toBe(grid.filled);
    expect(mesh.quadCount * 2).toBeLessThanOrEqual(3000);
    const lit = [...grid.glow].filter((v) => v > 0);
    expect(lit.length > 0).toBe(def.emissive === true);
    expect(lit.length).toBeLessThanOrEqual(8);
    for (const v of lit) expect(v).toBeLessThan(1.4);
  });

  it('adds six props at most, all of them used', () => {
    expect(MANOR_PROPS).toHaveLength(6);
    const used = new Set(MANOR_PROP_PLACEMENTS.map((p) => p.propId));
    for (const p of MANOR_PROPS) expect(used.has(p.id), p.id).toBe(true);
    expect(posts(MANOR_ANCHORS).length).toBe(11);
  });
});

describe('purity', () => {
  it('imports no three.js, DOM, clock or unseeded randomness', () => {
    const files = import.meta.glob('../src/voxel/manorEstate/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(files).length).toBeGreaterThanOrEqual(8);
    for (const [name, src] of Object.entries(files)) expect(src, name).not.toMatch(/from 'three|Math\.random|\bDate\b|\bdocument\b|\bwindow\.|performance\./);
  });
});
