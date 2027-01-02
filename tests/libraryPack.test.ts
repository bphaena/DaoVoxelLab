/** Library pack: the Grand Imperial Archive, its vault, anchors and furniture, and the ten scholarly props. */
import { describe, expect, it, vi } from 'vitest';
import { findPath, isStandable } from '../src/npc/Pathfinder';
import { BLOCKS, BLOCK_COUNT, BlockId, EMISSIVE, INDESTRUCTIBLE, SOLID } from '../src/voxel/blocks';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { VoxelWorld } from '../src/voxel/VoxelWorld';
import {
  LIBRARY_ANCHORS, LIBRARY_PROPS, LIBRARY_PROP_PLACEMENTS, MEZZ, ROYAL_VAULT_DOOR, getLibrary, getLibraryProp, stampLibrary,
  type LibraryAnchor, type LibraryAnchors, type LibraryStamp,
} from '../src/voxel/libraryPack';
import { CarveAir, FOOTPRINTS, PALETTE_THEME_IDS, ROTATIONS, Unchanged, localToWorld, registerStamp, removeStamp, rotatedDims, socketCells, worldSocket } from '../src/voxel/prefabs';
import { PropField, barrierCells } from '../src/voxel/props/field';
import { meshMicroGrid } from '../src/voxel/props/mesher';
import { propBounds } from '../src/voxel/props/placement';
import { MICRO, buildGrid, footprintOf } from '../src/voxel/props/schema';

// The pack is not in the shared catalog yet; the prop field looks props up there, so lend it ours.
vi.mock('../src/voxel/props/catalog', async (original) => {
  const real = await original<typeof import('../src/voxel/props/catalog')>();
  const { LIBRARY_PROPS: ours } = await import('../src/voxel/libraryPack/props');
  return { ...real, PROPS: [...real.PROPS, ...ours], getProp: (id: string) => ours.find((p) => p.id === id) ?? real.getProp(id) };
});

type Cell = { x: number; y: number; z: number };
const FLOOR = 9, ORIGIN = { x: 14, y: FLOOR, z: 14 };
const bp = getLibrary(), g = bp.grid;
const STATES = LIBRARY_PROPS.flatMap((def) => [undefined, ...Object.keys(def.variants ?? {})].map((variant) => ({ label: variant ? `${def.id}:${variant}` : def.id, def, variant })));

function meadow(size = 64): VoxelWorld {
  const w = new VoxelWorld(size, 64, size);
  w.fill(0, 1, 0, size - 1, 7, size - 1, BlockId.Dirt);
  w.fill(0, 8, 0, size - 1, 8, size - 1, BlockId.Grass);
  return w;
}
const reaches = (w: VoxelWorld, a: Cell, b: Cell) => findPath(w, a, b, { goalSnap: 0, allowDrop: 1, maxExpansions: 60000 }).reachable;
const key = (c: Cell) => `${c.x},${c.y},${c.z}`;
/** The vault's own anchors, and everything the public can walk to. */
const shut = (a: LibraryAnchors): readonly LibraryAnchor[] => a.royalManualPedestals;
const open = (a: LibraryAnchors): LibraryAnchor[] => [a.entrance, a.librarianDesk, a.historianDesk, ...a.readingSpots, a.royalVaultDoor, a.copyingCorner, a.observatory];
/** What gameplay does when the vault is unlocked. */
const unlock = (w: VoxelWorld, lib: LibraryStamp): void => {
  const f = bp.fixtures.find((q) => q.name === ROYAL_VAULT_DOOR)!;
  for (let y = f.min.y; y <= f.max.y; y++) for (let z = f.min.z; z <= f.max.z; z++) for (let x = f.min.x; x <= f.max.x; x++) {
    const c = localToWorld(lib.stamp, x, y, z);
    w.setBlock(c.x, c.y, c.z, BlockId.Air);
  }
};
/** Clear voxels above a feet cell, up to the first block. */
const headroom = (x: number, y: number, z: number): number => {
  let n = 0;
  while (y + n < g.h && !g.isBlock(x, y + n, z)) n++;
  return n;
};

describe('Grand Imperial Archive', () => {
  it('fills an XL_RECT plot, 35 x 23, with real, breakable blocks and a whole floor', () => {
    expect(bp.footprint).toBe('XL_RECT');
    expect([bp.dims.x, bp.dims.z]).toEqual([FOOTPRINTS.XL_RECT.w, FOOTPRINTS.XL_RECT.d]);
    let top = 0;
    g.forEach((x, y, z, c) => {
      if (c === CarveAir || c === Unchanged) return;
      if (!(c > 0 && c < BLOCK_COUNT) || INDESTRUCTIBLE[c] === 1) throw new Error(`bad block ${c} at ${x},${y},${z}`);
      top = Math.max(top, y);
    });
    expect(bp.dims.y - 1 - top).toBeLessThanOrEqual(2);
    for (let z = 0; z < g.d; z++) for (let x = 0; x < g.w; x++) expect(g.isBlock(x, 0, z), `floor ${x},${z}`).toBe(true);
  });

  it('has no floating voxels: everything hangs together, face to face, down to the floor', () => {
    const seen = new Set<number>(), stack: [number, number, number][] = [];
    const push = (x: number, y: number, z: number): void => {
      if (!g.isBlock(x, y, z) || seen.has(g.index(x, y, z))) return;
      seen.add(g.index(x, y, z));
      stack.push([x, y, z]);
    };
    for (let z = 0; z < g.d; z++) for (let x = 0; x < g.w; x++) push(x, 0, z);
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

  it('is spacious: 3 x 5 great door, 3 x 4 vault gate, 6 clear under the mezzanine and above it, a double-height hall', () => {
    for (let z = 20; z <= 22; z++) for (let x = 16; x <= 18; x++) expect(headroom(x, 1, z)).toBeGreaterThanOrEqual(z === 20 ? 5 : 4);
    const f = bp.fixtures.find((q) => q.name === ROYAL_VAULT_DOOR)!;
    expect([f.max.x - f.min.x + 1, f.max.y - f.min.y + 1]).toEqual([3, 4]);
    // Wings, vault, and the mezzanine above them (stairs, rails and counter aside).
    for (let z = 3; z <= 14; z++) for (const [x0, x1] of [[3, 9], [25, 31]]) for (let x = x0; x <= x1; x++) expect(headroom(x, 1, z), `wing ${x},${z}`).toBeGreaterThanOrEqual(6);
    // The vault is 13 x 7 and bare but for a sconce in each far corner.
    for (let z = 1; z <= 7; z++) for (let x = 11; x <= 23; x++) if (z > 1 || (x > 11 && x < 23)) expect(headroom(x, 1, z), `vault ${x},${z}`).toBe(6);
    for (let z = 4; z <= 7; z++) for (let x = 4; x <= 30; x++) if (x < 15 || x > 19) expect(headroom(x, MEZZ + 1, z), `mezzanine ${x},${z}`).toBeGreaterThanOrEqual(6);
    for (let z = 7; z <= 9; z++) for (let x = 14; x <= 20; x++) expect(headroom(x, MEZZ + 1, z), `loge ${x},${z}`).toBeGreaterThanOrEqual(6);
    for (let z = 11; z <= 18; z++) for (let x = 15; x <= 19; x++) expect(headroom(x, 1, z), `hall ${x},${z}`).toBeGreaterThanOrEqual(14);
    // Every step of both stairs leaves room for a jump.
    const step = (x: number, h: number, z: number): void => {
      for (const c of [x, 34 - x]) {
        expect(g.isBlock(c, h, z), `step ${c},${h},${z}`).toBe(true);
        expect(headroom(c, h + 1, z), `over ${c},${h},${z}`).toBeGreaterThanOrEqual(6);
      }
    };
    for (let z = 16; z <= 18; z++) {
      for (let i = 1; i <= 5; i++) step(12 - i, i, z);
      for (let x = 4; x <= 6; x++) step(x, 6, z);
    }
    for (let x = 4; x <= 6; x++) {
      step(x, 7, 15);
      step(x, MEZZ, 14);
    }
  });

  it('opens on a grand foyer: eleven wide between the stairs, a clear run from the door to the vault gate', () => {
    for (let z = 11; z <= 19; z++) for (let x = 13; x <= 21; x++) expect(headroom(x, 1, z), `foyer ${x},${z}`).toBeGreaterThanOrEqual(z === 19 ? 7 : 14);
    for (let z = 16; z <= 18; z++) for (let x = 12; x <= 22; x++) expect(g.isBlock(x, 1, z), `between the stairs ${x},${z}`).toBe(false);
    for (let z = 9; z <= 19; z++) for (let x = 14; x <= 20; x++) expect(headroom(x, 1, z), `nave ${x},${z}`).toBeGreaterThanOrEqual(6);
  });

  it('is lit within its glow budget', () => {
    let lamps = 0, paper = 0, vault = 0;
    g.forEach((x, y, z, c) => {
      if (c >= CarveAir) return;
      if (EMISSIVE[c] >= 1) {
        lamps++;
        if (x >= 10 && x <= 24 && z <= 8 && y <= 7) vault++;
      }
      if (c === BlockId.PaperScreen) paper++;
    });
    expect(vault).toBe(4);
    expect(lamps).toBeGreaterThanOrEqual(20);
    expect(lamps).toBeLessThanOrEqual(30);
    expect(paper).toBeLessThanOrEqual(240);
  });

  it('exports the anchors the librarians and historians will work from', () => {
    expect(LIBRARY_ANCHORS.readingSpots).toHaveLength(4);
    expect(LIBRARY_ANCHORS.royalManualPedestals).toHaveLength(3);
    const all = [...open(LIBRARY_ANCHORS), ...shut(LIBRARY_ANCHORS)];
    expect(new Set(all.map(key)).size).toBe(all.length);
    expect(bp.spots.map(key).sort()).toEqual(all.map(key).sort());
    expect(bp.spots.filter((s) => s.access === 'locked').map(key)).toEqual(shut(LIBRARY_ANCHORS).map(key));
  });

  for (const r of ROTATIONS) {
    it(`rotation ${r}: with the furniture in, every public anchor is reachable both ways and the vault only once unlocked`, () => {
      const world = meadow(), lib = stampLibrary(world, ORIGIN, r), dims = rotatedDims(bp.dims, r);
      new PropField(world, lib.props);
      expect(lib.stamp.min.x >= ORIGIN.x && lib.stamp.max.x < ORIGIN.x + dims.x && lib.stamp.min.z >= ORIGIN.z && lib.stamp.max.z < ORIGIN.z + dims.z).toBe(true);
      for (const c of socketCells(lib.stamp, 'S17')) expect(world.getBlock(c.x, c.y, c.z)).toBe(BlockId.Air);
      const door = worldSocket(lib.stamp, 'S17').center;
      for (const a of [...open(lib.anchors), ...shut(lib.anchors)]) expect(isStandable(world, a.x, a.y, a.z), key(a)).toBe(true);
      for (const a of open(lib.anchors)) {
        expect(reaches(world, door, a), `door -> ${key(a)}`).toBe(true);
        expect(reaches(world, a, door), `${key(a)} -> door`).toBe(true);
      }
      for (const a of shut(lib.anchors)) expect(reaches(world, door, a)).toBe(false);
      unlock(world, lib);
      for (const a of shut(lib.anchors)) expect(reaches(world, door, a) && reaches(world, a, door)).toBe(true);
    });

    it(`rotation ${r}: every prop stands on something, clear of walls, anchors and each other`, () => {
      const world = meadow(), lib = stampLibrary(world, ORIGIN, r);
      const spots = new Set([...open(lib.anchors), ...shut(lib.anchors)].flatMap((a) => [key(a), key({ ...a, y: a.y + 1 })]));
      const boxes = lib.props.map((p) => propBounds(getLibraryProp(p.propId), p));
      lib.props.forEach((p, i) => {
        const b = boxes[i], eps = 1e-6;
        for (let z = Math.floor(b.min.z + eps); z < b.max.z - eps; z++) for (let x = Math.floor(b.min.x + eps); x < b.max.x - eps; x++) {
          expect(world.isSolid(x, b.min.y - 1, z), `${p.propId} floor ${x},${z}`).toBe(true);
          for (let y = b.min.y; y < b.max.y; y++) expect(world.getBlock(x, y, z), `${p.propId} in ${x},${y},${z}`).toBe(BlockId.Air);
        }
        for (const c of barrierCells(getLibraryProp(p.propId), p)) expect(spots.has(key(c)), `${p.propId} on ${key(c)}`).toBe(false);
        for (let j = 0; j < i; j++) {
          const o = boxes[j];
          const hit = (['x', 'y', 'z'] as const).every((k) => b.min[k] < o.max[k] - eps && o.min[k] < b.max[k] - eps);
          expect(hit, `${p.propId} ${i} overlaps ${lib.props[j].propId} ${j}`).toBe(false);
        }
      });
    });
  }

  it('turns furniture and facings with the building', () => {
    for (const r of ROTATIONS) {
      const { stamp, props, anchors } = stampLibrary(meadow(), ORIGIN, r);
      // The historian looks at the desk: one step the way they face lands in its box.
      const desk = props.find((p) => p.tag === 'historian_desk')!, box = propBounds(getLibraryProp(desk.propId), desk);
      const step = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] }[anchors.historianDesk.facing];
      const x = anchors.historianDesk.x + 0.5 + step[0], z = anchors.historianDesk.z + 0.5 + step[1];
      expect(x > box.min.x && x < box.max.x && z > box.min.z && z < box.max.z, `rotation ${r}`).toBe(true);
      expect(stamp.rotation).toBe(r);
    }
  });

  it('closes the vault with see-through bars of iron and warded jade that no body fits', () => {
    let gaps = 0, iron = 0, ward = 0;
    for (let y = 1; y <= 6; y++) for (let x = 11; x <= 23; x++) {
      const c = g.get(x, y, 8);
      if (c === BlockId.IronBlock) iron++;
      if (c === BlockId.WardedWall) ward++;
      if (g.isBlock(x, y, 8)) continue;
      gaps++;
      expect(g.isBlock(x, y - 1, 8) && g.isBlock(x, y + 1, 8), `${x},${y}`).toBe(true);
    }
    expect(gaps).toBeGreaterThanOrEqual(12);
    expect(iron).toBeGreaterThan(15);
    expect(ward).toBeGreaterThan(10);
    // Masonry, not plaster or paper, on every other side.
    for (let y = 1; y <= 6; y++) for (let x = 11; x <= 23; x++) expect([BlockId.FortressStone, BlockId.WardedWall, BlockId.GoldTrim]).toContain(g.get(x, y, 0));
    for (let z = 1; z <= 7; z++) for (let x = 11; x <= 23; x++) expect(g.get(x, 7, z)).toBe(BlockId.FortressStone);
  });

  for (const theme of PALETTE_THEME_IDS) {
    it(`wears ${theme} without changing its collision or adding light`, () => {
      const plain = stampLibrary(meadow(), ORIGIN), themed = stampLibrary(meadow(), ORIGIN, 0, theme);
      expect(themed.stamp.remap).toBe(theme);
      expect([...themed.stamp.voxels.keys()]).toEqual([...plain.stamp.voxels.keys()]);
      for (const [i, id] of themed.stamp.voxels) {
        const was = plain.stamp.voxels.get(i)!;
        if (SOLID[id] !== SOLID[was] || EMISSIVE[id] > EMISSIVE[was]) throw new Error(`${BLOCKS[was].name} -> ${BLOCKS[id].name}`);
      }
    });
  }

  it('can be blasted, hammered back whole, and taken away again', () => {
    const world = meadow(), before = world.snapshot(), { stamp } = stampLibrary(world, ORIGIN, 1, 'imperial_gold');
    const registry = new PrefabRegistry(world), info = registerStamp(registry, world, stamp);
    expect(info.totalVoxels).toBe(stamp.voxels.size);
    world.carveSphere(ORIGIN.x + 11, FLOOR + 6, ORIGIN.z + 17, 9);
    expect(registry.integrity(info.id)).toBeLessThan(1);
    registry.repairAll();
    for (const [i, id] of stamp.voxels) if (world.getBlockByIndex(i) !== id) throw new Error(`voxel ${i} not repaired`);
    for (const i of stamp.carved) if (world.getBlockByIndex(i) !== BlockId.Air) throw new Error('room filled in');
    registry.dispose();
    // Removal, on ground no blast has dug.
    const fresh = meadow();
    removeStamp(fresh, stampLibrary(fresh, ORIGIN, 1).stamp);
    expect(fresh.snapshot().every((v, i) => v === before[i])).toBe(true);
  });
});

describe('scholarly props', () => {
  it('holds the ten designed props, all of them used in the archive', () => {
    expect(LIBRARY_PROPS.map((p) => p.id).sort()).toEqual([
      'book_copying_press', 'celestial_armillary_sphere', 'hanging_scroll_rack', 'historian_chronicle_desk', 'reading_alcove_table',
      'royal_manual_pedestal', 'scholar_lantern_stand', 'seal_stamp_cabinet', 'tall_ladder_bookshelf', 'wax_sealed_tome_stack',
    ]);
    expect(new Set(LIBRARY_PROP_PLACEMENTS.map((p) => p.propId)).size).toBe(10);
  });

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
    expect(Math.max(dx, dy, dz) * MICRO).toBeLessThanOrEqual(4);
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
    // Budgets: triangles, glowing cells and how bright the brightest is (a paper lantern is 1.4).
    expect(mesh.quadCount * 2).toBeLessThanOrEqual(3000);
    const lit = [...grid.glow].filter((v) => v > 0);
    expect(buildGrid(def).glow.some((v) => v > 0)).toBe(def.emissive === true);
    expect(lit.length).toBeLessThanOrEqual(16);
    for (const v of lit) expect(v).toBeLessThan(1.4);
  });

  it('only the tome stack is loose: a blow lifts it, a repair puts it back, and only a blast breaks the desk', () => {
    expect(LIBRARY_PROPS.filter((p) => p.movable).map((p) => p.id)).toEqual(['wax_sealed_tome_stack']);
    const world = meadow(), lib = stampLibrary(world, ORIGIN), field = new PropField(world, lib.props);
    const tomes = field.props.find((p) => p.propId === 'wax_sealed_tome_stack')!, desk = field.props.find((p) => p.propId === 'historian_chronicle_desk')!;
    expect(field.breakLoose(desk.id)).toBeNull();
    expect(field.lift(desk.id)).toBe(false);
    expect(field.lift(tomes.id)).toBe(true);
    expect(tomes.away).toBeDefined();
    expect(field.restore(tomes.id)).toBe(true);
    expect(tomes.away).toBeUndefined();
    expect(field.breakLoose(tomes.id)?.length).toBeGreaterThan(0);
    expect(tomes.shattered).toBe(true);
    // A blast takes the fixed desk, collision and all.
    expect(desk.cells.length).toBeGreaterThan(0);
    field.shatterInSphere(field.centerOf(desk.id), 1.5);
    expect(desk.shattered).toBe(true);
    for (const c of desk.cells) expect(world.getBlock(c.x, c.y, c.z)).toBe(BlockId.Air);
  });

  it('the pedestal can stand empty once its manual is taken', () => {
    const full = buildGrid(getLibraryProp('royal_manual_pedestal')), empty = buildGrid(getLibraryProp('royal_manual_pedestal'), 'empty');
    expect(empty.dims.y).toBeLessThan(full.dims.y);
    expect([empty.dims.x, empty.dims.z]).toEqual([full.dims.x, full.dims.z]);
  });
});

describe('purity', () => {
  it('imports no three.js, DOM, clock or unseeded randomness', () => {
    const files = import.meta.glob('../src/voxel/libraryPack/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(files)).toHaveLength(4);
    for (const [name, src] of Object.entries(files)) expect(src, name).not.toMatch(/from 'three|Math\.random|\bDate\b|\bdocument\b|\bwindow\.|performance\./);
  });
});
