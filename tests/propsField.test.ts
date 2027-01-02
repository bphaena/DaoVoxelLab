/**
 * The furnished village: micro-props placed by `furnish`, their invisible Barrier collision, the
 * one way they break (a blast) and the three ways they come back (hammer, builders, reset).
 */
import { describe, expect, it } from 'vitest';
import { CRATER } from '../src/combat/combatMath';
import { NPC_HEIGHT, NPC_RADIUS } from '../src/npc/NpcBody';
import { findPath, isStandable } from '../src/npc/Pathfinder';
import { VillageRuntime } from '../src/npc/VillageRuntime';
import { boxFree } from '../src/player/Collision';
import type { Vec3i } from '../src/types';
import { BlockId, WALKABLE } from '../src/voxel/blocks';
import { JAIL, furnishRejects } from '../src/voxel/Furnish';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { getProp } from '../src/voxel/props/catalog';
import { PROP_REPAIR_COST, type FieldProp } from '../src/voxel/props/field';
import { propBounds } from '../src/voxel/props/placement';
import { propTouchesSphere } from '../src/voxel/props/shatter';
import { generateRegion, type RegionManifest } from '../src/voxel/RegionGenerator';
import { VoxelWorld } from '../src/voxel/VoxelWorld';

function build() {
  const world = new VoxelWorld(256, 64, 256);
  const prefabs = new PrefabRegistry(world);
  const manifest = generateRegion(world, prefabs);
  return { world, prefabs, manifest, field: manifest.props };
}

const shared = build();
const cellsAre = (world: VoxelWorld, p: FieldProp, id: BlockId): boolean => p.cells.every((c) => world.getBlock(c.x, c.y, c.z) === id);
const totalMissing = (prefabs: PrefabRegistry): number => prefabs.prefabs.reduce((n, p) => n + p.missingVoxels, 0);
const center = (p: FieldProp) => {
  const b = propBounds(getProp(p.propId), p);
  return { x: (b.min.x + b.max.x) / 2, y: (b.min.y + b.max.y) / 2, z: (b.min.z + b.max.z) / 2 };
};
const inPlace = (m: RegionManifest, place: string): FieldProp[] => m.props.props.filter((p) => p.place === place);

/** Every feet cell the manifest sends somebody to. */
function manifestSpots(m: RegionManifest): { name: string; cell: Vec3i }[] {
  const out: { name: string; cell: Vec3i }[] = [];
  for (const p of Object.values(m.places)) {
    out.push({ name: `${p.id}.arrive`, cell: p.arrive });
    p.inside.forEach((c, i) => out.push({ name: `${p.id}.inside[${i}]`, cell: c }));
    p.work.forEach((c, i) => out.push({ name: `${p.id}.work[${i}]`, cell: c }));
    if (p.stations) for (const [k, s] of Object.entries(p.stations)) out.push({ name: `${p.id}.station.${k}`, cell: s.stand });
  }
  m.patrol.forEach((p) => out.push({ name: `patrol ${p.name}`, cell: p.cell }));
  out.push({ name: 'board.stand', cell: m.board.stand }, { name: 'chiefSpot', cell: m.chiefSpot }, { name: 'turnIn', cell: m.turnIn });
  out.push({ name: 'court.bench', cell: m.court.bench }, { name: 'court.dock', cell: m.court.dock }, { name: 'jail.front', cell: m.jail.front });
  return out;
}

describe('furnish', () => {
  it('is deterministic and leaves nothing out', () => {
    const a = shared, b = build();
    expect(furnishRejects(a.field)).toEqual([]);
    expect(JSON.stringify(a.field.props)).toBe(JSON.stringify(b.field.props));
    let differing = 0;
    const va = a.world.snapshot(), vb = b.world.snapshot();
    for (let i = 0; i < va.length; i++) if (va[i] !== vb[i]) differing++;
    expect(differing).toBe(0);
    expect(a.manifest.jail).toEqual(b.manifest.jail);
    expect(a.manifest.court).toEqual(b.manifest.court);
    // Enough to dress the town, few enough to stay cheap.
    expect(a.field.props.length).toBeGreaterThanOrEqual(45);
    expect(a.field.props.length).toBeLessThanOrEqual(90); // 82 with M2's wine jars, stools and board crates
    a.field.props.forEach((p, i) => expect(p.id).toBe(i));
  });

  const REQUIRED: [place: string, prop: string, count: number][] = [
    ['hall', 'magistrate_desk', 1], ['hall', 'imperial_throne', 1], ['hall', 'treasury_chest', 1], ['hall', 'scroll_bookshelf', 1], ['hall', 'hanging_paper_lantern', 2],
    ['inn', 'tavern_banquet_table', 1], ['inn', 'tea_table_set', 2], ['inn', 'wine_jar_rack', 1], ['inn', 'hanging_paper_lantern', 2],
    ['bakery', 'bakery_bread_rack', 1], ['bakery', 'steaming_hearth_pot', 1],
    ['forge', 'blacksmith_anvil', 1], ['forge', 'weapon_rack', 1],
    ['farmstead', 'carved_bed', 1], ['lodge', 'carved_bed', 1], ['bunkhouse', 'carved_bed', 2],
    ['teahouse', 'tea_table_set', 1], ['scripture', 'scroll_bookshelf', 2],
    ['barracks', 'iron_jail_bars_panel', 3], ['board', 'notice_board_prop', 1],
  ];

  it.each(REQUIRED)('%s has its %s (x%i), inside the building, on a floor, owned by its prefab', (place, prop, count) => {
    const { world, prefabs, manifest } = shared;
    const found = inPlace(manifest, place).filter((p) => p.propId === prop);
    expect(found.length).toBeGreaterThanOrEqual(count);
    const site = manifest.layout.places.find((p) => p.id === place)!;
    // (The board is a landmark of the layout, not a workplace of the manifest.)
    const ownerName = place === 'board' ? 'Needs Board' : manifest.places[place as keyof typeof manifest.places].prefab;
    const owner = prefabs.prefabs.find((p) => p.name === ownerName);
    for (const p of found) {
      const def = getProp(p.propId), b = propBounds(def, p);
      if (site.rect) {
        // Strictly inside the walls.
        expect(b.min.x).toBeGreaterThanOrEqual(site.rect.x0 + 1);
        expect(b.max.x).toBeLessThanOrEqual(site.rect.x1);
        expect(b.min.z).toBeGreaterThanOrEqual(site.rect.z0 + 1);
        expect(b.max.z).toBeLessThanOrEqual(site.rect.z1);
      } else {
        expect(Math.hypot((b.min.x + b.max.x) / 2 - site.x, (b.min.z + b.max.z) / 2 - site.z)).toBeLessThan(8);
      }
      if (def.mount === 'ceiling') {
        // Hangs from a real ceiling, clear of the floor.
        expect(world.isSolid(Math.floor((b.min.x + b.max.x) / 2), Math.round(b.max.y), Math.floor((b.min.z + b.max.z) / 2))).toBe(true);
        expect(b.min.y).toBeGreaterThan(11.5);
      } else {
        for (let z = Math.floor(b.min.z + 0.05); z < b.max.z - 0.05; z++)
          for (let x = Math.floor(b.min.x + 0.05); x < b.max.x - 0.05; x++) expect(WALKABLE[world.getBlock(x, p.y - 1, z)], `${prop} floor ${x},${z}`).toBe(1);
      }
      expect(owner).toBeTruthy();
      expect(p.prefabId).toBe(owner!.id);
    }
  });

  it('tags the props the game logic looks for', () => {
    const { field, manifest, prefabs } = shared;
    expect(field.byTag('magistrate_desk').map((p) => p.id)).toEqual([manifest.court.deskId]);
    expect(field.byTag('jail_bars').map((p) => p.id)).toEqual(manifest.jail.barIds);
    expect(manifest.jail.barIds).toHaveLength(3);
    // The middle panel is the padlocked door, the others are plain bars.
    expect(field.byTag('jail_bars').map((p) => p.variant)).toEqual(['plain', undefined, 'plain']);
    expect(field.byTag('notice_board')).toHaveLength(1);
    const crystal = field.byTag('spirit_crystal');
    expect(crystal).toHaveLength(1);
    expect(crystal[0].propId).toBe('spirit_crystal_cluster');
    // In the Guardian's Hall, outside the arena ring; nobody's building, so only the hammer mends it.
    const c = center(crystal[0]), cave = manifest.cave;
    expect(Math.hypot(c.x - cave.arena.x, c.z - cave.arena.z)).toBeGreaterThan(cave.arena.radius + 1);
    expect(Math.hypot(c.x - cave.arena.x, c.z - cave.arena.z)).toBeLessThan(26);
    expect(crystal[0].prefabId).toBe(-1);
    expect(field.allIntact('spirit_crystal')).toBe(true);
    expect(field.allIntact('no such tag')).toBe(true);
    // The throne sits behind the desk, the bench between them, the dock in front.
    const desk = center(field.byTag('magistrate_desk')[0]), throne = center(field.byTag('imperial_throne')[0]);
    expect(throne.z).toBeLessThan(manifest.court.bench.z);
    expect(manifest.court.bench.z + 0.5).toBeLessThan(desk.z);
    expect(desk.z).toBeLessThan(manifest.court.dock.z);
    expect(Math.abs(throne.x - desk.x)).toBeLessThan(0.01);
    // Outdoor props belong to the structure they stand on, so the builders mend them.
    for (const p of field.props.filter((q) => q.propId === 'training_dummy' || q.tag === 'notice_board')) {
      expect(prefabs.prefabs[p.prefabId]?.kind).toBe('structure');
    }
  });

  it('keeps the dojo furniture off the orb, the masters and Master Shen', () => {
    const { field, manifest } = shared;
    const L = manifest.landmarks;
    const dojo = field.props.filter((p) => {
      const c = center(p);
      return Math.abs(c.x - L.dojoCenter.x) < L.dojoHalf.x && Math.abs(c.z - L.dojoCenter.z) < L.dojoHalf.z;
    });
    expect(dojo.filter((p) => p.propId === 'training_dummy')).toHaveLength(2);
    expect(dojo.some((p) => p.propId === 'scroll_bookshelf')).toBe(true);
    const keepOff = [L.orbSpot, L.fireMasterSpot, L.skyMasterSpot, { x: L.dojoCenter.x - 8, z: L.dojoCenter.z }];
    for (const p of dojo) for (const s of keepOff) expect(Math.hypot(center(p).x - s.x, center(p).z - s.z)).toBeGreaterThan(2.5);
  });

  it('never overlaps two props and never fills a cell that was not empty air', () => {
    const { field } = shared;
    const seen = new Set<string>();
    for (const p of field.props) {
      for (const c of p.cells) {
        const k = `${c.x},${c.y},${c.z}`;
        expect(seen.has(k), k).toBe(false);
        seen.add(k);
      }
      expect(p.cells.length > 0).toBe(getProp(p.propId).solid !== false);
    }
  });
});

describe('Barrier collision', () => {
  it('appears with the prop, goes when it shatters, returns when it is restored, and is never prefab damage', () => {
    const { world, prefabs, field } = build();
    expect(totalMissing(prefabs)).toBe(0);
    for (const p of field.props) {
      expect(cellsAre(world, p, BlockId.Barrier), p.propId).toBe(true);
      for (const c of p.cells) {
        expect(prefabs.prefabAt(c.x, c.y, c.z)).toBeNull();
        expect(prefabs.blueprintAt(c.x, c.y, c.z)).toBe(0);
      }
    }
    const changes: string[] = [];
    const off = field.onChange((p, shattered) => changes.push(`${p.id}:${shattered}`));
    const table = field.props.find((p) => p.propId === 'tavern_banquet_table')!;
    expect(field.shatter(table.id)).toBe(true);
    expect(field.shatter(table.id)).toBe(false);
    expect(table.shattered).toBe(true);
    expect(cellsAre(world, table, BlockId.Air)).toBe(true);
    expect(field.shatteredCount()).toBe(1);
    expect(field.shatteredCount(table.prefabId)).toBe(1);
    expect(field.shatteredCount(table.prefabId + 1)).toBe(0);
    expect(totalMissing(prefabs)).toBe(0);
    // The registry has nothing to repair and does not touch the gap.
    expect(prefabs.repairAll()).toBe(0);
    expect(prefabs.repairPrefab(table.prefabId, Infinity)).toHaveLength(0);
    expect(cellsAre(world, table, BlockId.Air)).toBe(true);

    expect(field.restore(table.id)).toBe(true);
    expect(field.restore(table.id)).toBe(false);
    expect(cellsAre(world, table, BlockId.Barrier)).toBe(true);
    expect(totalMissing(prefabs)).toBe(0);
    expect(changes).toEqual([`${table.id}:true`, `${table.id}:false`]);
    off();
    field.shatter(table.id);
    expect(changes).toHaveLength(2);
  });

  it('blocks bodies but is not ground, not rubble and not a blueprint', () => {
    const { world, prefabs, field } = build();
    const table = field.props.find((p) => p.propId === 'tavern_banquet_table')!;
    const top = table.cells.reduce((a, c) => (c.y > a.y ? c : a));
    // Solid for the player's box and for rays ...
    expect(world.isSolid(top.x, top.y, top.z)).toBe(true);
    expect(boxFree(world, top.x + 0.5, table.y, top.z + 0.5, 0.3, 1.8)).toBe(false);
    // ... but nobody is sent to stand on a table, and the surface helpers look past it.
    expect(isStandable(world, top.x, top.y + 1, top.z)).toBe(false);
    const board = field.byTag('notice_board')[0];
    expect(world.surfaceY(board.cells[0].x, board.cells[0].z)).toBe(board.y);
    // A carve leaves the Barrier alone (the field owns it) and produces no rubble from it.
    const removed = world.carveSphere(top.x + 0.5, top.y + 0.5, top.z + 0.5, 1.2);
    expect(removed.every((v) => v.id !== BlockId.Barrier)).toBe(true);
    expect(cellsAre(world, table, BlockId.Barrier)).toBe(true);
    // A prefab registered over furniture does not adopt it.
    const late = prefabs.register('late box', { x: top.x - 3, y: table.y, z: top.z - 3 }, { x: top.x + 3, y: table.y + 2, z: top.z + 3 });
    field.shatter(table.id);
    expect(late.missingVoxels).toBe(0);
  });

  it('non-solid props (lanterns, mats) lay no Barrier', () => {
    const { field } = shared;
    const soft = field.props.filter((p) => p.propId === 'hanging_paper_lantern' || p.propId === 'meditation_mat');
    expect(soft.length).toBeGreaterThan(4);
    for (const p of soft) expect(p.cells).toEqual([]);
  });
});

describe('shattering', () => {
  it('a blast sphere shatters exactly the props it touches', () => {
    const { field, manifest } = build();
    const desk = field.props[manifest.court.deskId];
    const at = center(desk), radius = 2.6;
    const expected = field.props.filter((p) => propTouchesSphere(p, at, radius)).map((p) => p.id);
    expect(expected).toContain(desk.id);
    expect(expected.length).toBeLessThan(6);
    const hit = field.shatterInSphere(at, radius);
    expect(hit.shattered.map((p) => p.id).sort((a, b) => a - b)).toEqual(expected);
    expect(hit.debris.length).toBeGreaterThan(20);
    expect(field.props.filter((p) => p.shattered).map((p) => p.id)).toEqual(expected);
    expect(field.allIntact('magistrate_desk')).toBe(false);
    expect(field.allIntact('treasury_chest')).toBe(true);
    // Hitting the same spot again finds nothing left; an empty field of grass breaks nothing.
    expect(field.shatterInSphere(at, radius).shattered).toHaveLength(0);
    expect(field.shatterInSphere({ x: 20, y: 12, z: 20 }, 6).shattered).toHaveLength(0);
    expect(field.shatterInSphere(at, 0).shattered).toHaveLength(0);
    expect(field.shatteredCount()).toBe(expected.length);
  });

  it('a near miss leaves the furniture standing', () => {
    const { field } = build();
    const table = field.props.find((p) => p.propId === 'tavern_banquet_table')!;
    const b = propBounds(getProp(table.propId), table);
    const hit = field.shatterInSphere({ x: b.max.x + 1.3, y: (b.min.y + b.max.y) / 2, z: (b.min.z + b.max.z) / 2 }, 1.2);
    expect(hit.shattered.map((p) => p.id)).not.toContain(table.id);
    expect(table.shattered).toBe(false);
  });

  it('crater-tier-0 skills carve nothing, and only explode() shatters props', () => {
    expect(CRATER.swordCombo).toBe(0);
    expect(CRATER.swordWave).toBe(0);
    expect(CRATER.slam).toBe(0);
    expect(CRATER.crescentWave).toBe(0);
    expect(CRATER.thunderPalm).toBe(0);

    const raw = import.meta.glob('../src/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(raw).length).toBeGreaterThan(50);
    const callers: string[] = [];
    for (const [file, src] of Object.entries(raw)) {
      if (file.endsWith('/voxel/props/field.ts')) continue; // the definition
      if (/shatterInSphere\(/.test(src)) callers.push(file);
      // No other shatter path: nobody calls field.shatter(id) or the raw helper either.
      // (The standalone PropRenderer wraps the helper for demos; the game never calls that method.)
      if (!file.endsWith('/voxel/props/renderer.ts') && !file.endsWith('/voxel/props/shatter.ts')) expect(/shatterPropsInRadius\(/.test(src), file).toBe(false);
      expect(/(props|field|propRenderer)\.shatter\(/.test(src), file).toBe(false);
    }
    expect(callers).toEqual(['../src/voxel/index.ts']);
    // ... and that one call sits inside explode(), behind its radius > 0 guard.
    const src = raw['../src/voxel/index.ts'];
    const start = src.indexOf('function explode('), end = src.indexOf('function resetTown(');
    const call = src.indexOf('shatterInSphere(');
    expect(start).toBeGreaterThan(0);
    expect(call).toBeGreaterThan(start);
    expect(call).toBeLessThan(end);
    expect(src.lastIndexOf('shatterInSphere(')).toBe(call);
    expect(src.slice(start, call)).toMatch(/if \(!\(radius > 0\)/);
  });
});

describe('restoring', () => {
  it('the hammer path: restoreNear mends what is in reach, never around a body', () => {
    const { world, field } = build();
    const inn = field.props.filter((p) => p.place === 'inn' && p.cells.length > 0);
    const table = inn.find((p) => p.propId === 'tavern_banquet_table')!;
    for (const p of inn) field.shatter(p.id);
    const at = center(table);
    expect(field.shatteredNear(at.x, at.y, at.z, 3.5).map((p) => p.id)).toContain(table.id);
    // Out of reach: nothing.
    expect(field.restoreNear(at.x + 60, at.y, at.z, 3.5, 9)).toHaveLength(0);
    // A body standing where the table was keeps it from closing around it.
    const c = table.cells[0];
    const body = { minX: c.x + 0.2, minY: c.y, minZ: c.z + 0.2, maxX: c.x + 0.8, maxY: c.y + 1.8, maxZ: c.z + 0.8 };
    expect(field.restore(table.id, body)).toBe(false);
    expect(field.restoreNear(at.x, at.y, at.z, 0.5, 9, body)).toHaveLength(0);
    expect(field.restoreNear(at.x, at.y, at.z, 0.5, 9, [body])).toHaveLength(0);
    expect(table.shattered).toBe(true);
    // Step aside: one swing brings it back, nearest first, at most `max`.
    const first = field.restoreNear(at.x, at.y, at.z, 3.5, 1);
    expect(first.map((p) => p.id)).toEqual([table.id]);
    expect(cellsAre(world, table, BlockId.Barrier)).toBe(true);
    const rest = field.restoreNear(at.x, at.y, at.z, 30, 99);
    expect(rest.length).toBe(inn.length - 1);
    expect(field.shatteredCount()).toBe(0);
    expect(field.restoreNear(at.x, at.y, at.z, 30, 99)).toHaveLength(0);
  });

  it('restoreForPrefab mends only that building, up to max', () => {
    const { field } = build();
    const hall = field.props.filter((p) => p.place === 'hall'), inn = field.props.filter((p) => p.place === 'inn');
    for (const p of [...hall, ...inn]) field.shatter(p.id);
    const one = field.restoreForPrefab(hall[0].prefabId, 1);
    expect(one).toHaveLength(1);
    expect(one[0].place).toBe('hall');
    expect(field.restoreForPrefab(hall[0].prefabId, Infinity)).toHaveLength(hall.length - 1);
    expect(field.shatteredCount(hall[0].prefabId)).toBe(0);
    expect(field.shatteredCount(inn[0].prefabId)).toBe(inn.length);
    expect(field.nearestShattered(inn[0].prefabId, 0, 0, 0)?.place).toBe('inn');
    expect(field.nearestShattered(hall[0].prefabId, 0, 0, 0)).toBeNull();
  });

  it('reset() restores everything and re-lays every Barrier cell', () => {
    const { world, field } = build();
    const snapshot = world.snapshot();
    const hit = field.shatterInSphere({ x: 128, y: 11, z: 96 }, 40);
    expect(hit.shattered.length).toBeGreaterThan(8);
    const back: number[] = [];
    field.onChange((p, shattered) => {
      if (!shattered) back.push(p.id);
    });
    // The town reset restores the voxels first (as the voxel system does), then the field.
    world.restore(snapshot, { diff: true });
    field.reset();
    expect(field.shatteredCount()).toBe(0);
    expect(back.sort((a, b) => a - b)).toEqual(hit.shattered.map((p) => p.id).sort((a, b) => a - b));
    for (const p of field.props) {
      expect(p.shattered).toBe(false);
      expect(cellsAre(world, p, BlockId.Barrier)).toBe(true);
    }
    // And on its own, without the voxel restore.
    field.shatterInSphere({ x: 88, y: 11, z: 106 }, 12);
    field.reset();
    for (const p of field.props) expect(cellsAre(world, p, BlockId.Barrier)).toBe(true);
  });
});

describe('the jail', () => {
  const bar = (world: VoxelWorld, x: number): boolean => boxFree(world, x, JAIL.y, JAIL.barsZ + 0.5, 0.3, 1.8);

  it('is a stone cell inside the watchtower with room to stand', () => {
    const { world, prefabs, manifest } = shared;
    const rect = manifest.layout.places.find((p) => p.id === 'barracks')!.rect!;
    const tower = prefabs.prefabs.find((p) => p.name === manifest.places.barracks.prefab)!;
    let feet = 0;
    for (let z = JAIL.z0; z <= JAIL.z1; z++)
      for (let x = JAIL.x0; x <= JAIL.x1; x++) {
        expect(x > rect.x0 && x < rect.x1 && z > rect.z0 && z < rect.z1).toBe(true);
        if (isStandable(world, x, JAIL.y, z) && !world.isSolid(x, JAIL.y + 2, z)) feet++;
      }
    expect(feet).toBeGreaterThanOrEqual(4);
    expect(isStandable(world, manifest.jail.cell.x, manifest.jail.cell.y, manifest.jail.cell.z)).toBe(true);
    expect(isStandable(world, manifest.jail.front.x, manifest.jail.front.y, manifest.jail.front.z)).toBe(true);
    // Walled on every side from floor to ceiling, by voxels the tower's blueprint owns.
    for (let y = JAIL.y; y <= JAIL.topY + 1; y++) {
      for (let x = JAIL.x0 - 1; x <= JAIL.x1 + 1; x++) {
        expect(world.isSolid(x, y, JAIL.z0 - 1), `north ${x},${y}`).toBe(true);
        expect(world.isSolid(x, y, JAIL.barsZ), `front ${x},${y}`).toBe(true);
      }
      for (let z = JAIL.z0; z <= JAIL.z1; z++) {
        expect(world.isSolid(JAIL.x0 - 1, y, z), `west ${z},${y}`).toBe(true);
        expect(world.isSolid(JAIL.x1 + 1, y, z), `east ${z},${y}`).toBe(true);
        for (let x = JAIL.x0; x <= JAIL.x1; x++) if (y === JAIL.topY + 1) expect(world.isSolid(x, y, z)).toBe(true);
      }
    }
    for (let z = JAIL.z0; z <= JAIL.barsZ; z++) expect(prefabs.prefabAt(JAIL.wallX, JAIL.y + 1, z)?.id).toBe(tower.id);
    // Stone, not paper: the three walls at body height.
    const isStone = (x: number, y: number, z: number): boolean => world.getBlock(x, y, z) === BlockId.Stone || world.getBlock(x, y, z) === BlockId.Cobble;
    for (let y = JAIL.y; y <= JAIL.y + 2; y++) {
      for (let x = JAIL.x0; x <= JAIL.x1; x++) expect(isStone(x, y, JAIL.z0 - 1), `north ${x},${y}`).toBe(true);
      for (let z = JAIL.z0; z <= JAIL.z1; z++) {
        expect(isStone(JAIL.x0 - 1, y, z), `west ${z},${y}`).toBe(true);
        expect(isStone(JAIL.x1 + 1, y, z), `east ${z},${y}`).toBe(true);
        expect(prefabs.prefabAt(JAIL.x1 + 1, y, z)?.id).toBe(tower.id);
      }
    }
    expect(world.getBlock(JAIL.wallX, JAIL.y + 1, JAIL.z0)).not.toBe(BlockId.Barrier);
    // No idle spot of the barracks is inside the cell.
    for (const c of manifest.places.barracks.inside) expect(c.x >= JAIL.x0 && c.x <= JAIL.x1 && c.z >= JAIL.z0 && c.z <= JAIL.z1).toBe(false);
  });

  it('is sealed while the bars stand and open once they shatter', () => {
    const { world, field, manifest } = build();
    const { cell, front, barIds } = manifest.jail;
    // Sealed: the pathfinder cannot get out or in, and no body fits through the bars.
    expect(findPath(world, cell, front).reachable).toBe(false);
    expect(findPath(world, front, cell, { maxExpansions: 4000 }).reachable).toBe(false);
    for (let x = JAIL.x0 + 0.3; x <= JAIL.x1 + 0.7; x += 0.1) expect(bar(world, x), `x=${x}`).toBe(false);

    // Breaking the padlocked door panel alone makes a doorway.
    const door = field.props[barIds[1]];
    const c = center(door);
    const hit = field.shatterInSphere({ x: c.x, y: c.y, z: c.z }, 0.4);
    expect(hit.shattered.map((p) => p.id)).toEqual([door.id]);
    expect(field.allIntact('jail_bars')).toBe(false);
    expect(bar(world, c.x)).toBe(true);
    expect(findPath(world, cell, front).reachable).toBe(true);
    expect(findPath(world, front, cell).reachable).toBe(true);

    // Mended: sealed again. All three gone: wide open.
    expect(field.restore(door.id)).toBe(true);
    expect(findPath(world, cell, front).reachable).toBe(false);
    for (const id of barIds) field.shatter(id);
    for (let x = JAIL.x0 + 0.3; x <= JAIL.x1 + 0.7; x += 0.1) expect(bar(world, x)).toBe(true);
    expect(findPath(world, cell, front).reachable).toBe(true);
    // A body inside the bars' cells keeps them from coming back around it.
    const body = { minX: c.x - 0.3, minY: JAIL.y, minZ: JAIL.barsZ + 0.2, maxX: c.x + 0.3, maxY: JAIL.y + 1.8, maxZ: JAIL.barsZ + 0.8 };
    expect(field.restore(door.id, body)).toBe(false);
    expect(field.restoreForPrefab(door.prefabId, 9, body).map((p) => p.id)).not.toContain(door.id);
  });
});

describe('the furnished world stays walkable', () => {
  it('every manifest spot is standable and clear of furniture', () => {
    const { world, manifest } = shared;
    for (const s of [...manifestSpots(manifest), { name: 'jail.cell', cell: manifest.jail.cell }]) {
      expect(isStandable(world, s.cell.x, s.cell.y, s.cell.z), s.name).toBe(true);
      expect(boxFree(world, s.cell.x + 0.5, s.cell.y, s.cell.z + 0.5, NPC_RADIUS, NPC_HEIGHT), s.name).toBe(true);
    }
  });

  it('every manifest spot is reachable from the plaza', () => {
    const { world, manifest } = shared;
    const plaza = manifest.places.plaza.arrive;
    // Hub and spoke: plaza -> each place's door, door -> each spot of that place.
    const hubs = new Map<string, Vec3i>();
    for (const p of Object.values(manifest.places)) {
      hubs.set(p.id, p.arrive);
      expect(findPath(world, plaza, p.arrive, { maxExpansions: 80000 }).reachable, `plaza -> ${p.id}`).toBe(true);
    }
    for (const s of manifestSpots(manifest)) {
      const place = s.name.split(/[ .]/)[0];
      const from = hubs.get(place) ?? (place === 'court' ? hubs.get('hall')! : place === 'jail' ? hubs.get('barracks')! : plaza);
      expect(findPath(world, from, s.cell, { maxExpansions: 80000 }).reachable, s.name).toBe(true);
    }
  }, 60000);
});

describe('village builders mend furniture', () => {
  const DT = 1 / 30;
  function run(rt: VillageRuntime, simMinutes: number): void {
    rt.speedIndex = 4;
    const target = rt.sim.state.minute + simMinutes;
    let guard = 0;
    while (rt.sim.state.minute < target && guard++ < 200000) rt.update(DT);
  }
  function village() {
    const b = build();
    b.manifest.nodes.watch();
    const rt = new VillageRuntime(b.world, b.prefabs, b.manifest, { seed: 1, expansionsPerUpdate: 4000 });
    return { ...b, rt };
  }
  const allClear = (world: VoxelWorld, rt: VillageRuntime): boolean =>
    rt.actors.every((a) => Number.isFinite(a.body.position.x + a.body.position.y + a.body.position.z) && boxFree(world, a.body.position.x, a.body.position.y, a.body.position.z, NPC_RADIUS, NPC_HEIGHT));

  it('shattered props in the inn open a repair job and the builders close it, with no wall missing', () => {
    const { world, prefabs, manifest, field, rt } = village();
    run(rt, 150); // 08:00: the day shift is at work
    const inn = prefabs.prefabs.find((p) => p.name === manifest.places.inn.prefab)!;
    const table = field.props.find((p) => p.propId === 'tavern_banquet_table')!;
    const rack = field.props.find((p) => p.propId === 'wine_jar_rack')!;
    expect(table.prefabId).toBe(inn.id);
    field.shatter(table.id);
    field.shatter(rack.id);
    expect(inn.missingVoxels).toBe(0);
    run(rt, 4);
    const job = rt.sim.state.jobs.find((j) => j.prefabId === inn.id);
    expect(job).toBeTruthy();
    expect(job!.missing).toBe(2 * PROP_REPAIR_COST);
    let minutes = 0;
    while (rt.sim.state.jobs.some((j) => j.prefabId === inn.id) && minutes < 480) {
      run(rt, 10);
      minutes += 10;
    }
    // eslint-disable-next-line no-console
    console.log('inn furniture repair', JSON.stringify({ minutes, ...rt.stats }));
    expect(rt.sim.state.jobs.some((j) => j.prefabId === inn.id)).toBe(false);
    expect(table.shattered).toBe(false);
    expect(rack.shattered).toBe(false);
    expect(cellsAre(world, table, BlockId.Barrier)).toBe(true);
    expect(rt.stats.propsRestored).toBe(2);
    expect(rt.stats.forcedRepairs).toBe(0);
    expect(inn.missingVoxels).toBe(0);
    expect(allClear(world, rt)).toBe(true);
    // Nothing re-opens once the furniture is back.
    run(rt, 30);
    expect(rt.sim.state.jobs.some((j) => j.prefabId === inn.id)).toBe(false);
    expect(allClear(world, rt)).toBe(true);
  }, 120000);

  it('a crater with furniture in it: walls first, then the props, one job', () => {
    const { world, prefabs, manifest, field, rt } = village();
    run(rt, 150);
    const bakery = prefabs.prefabs.find((p) => p.name === manifest.places.bakery.prefab)!;
    const rackProp = field.props.find((p) => p.propId === 'bakery_bread_rack')!;
    const at = center(rackProp);
    // What voxel.explode does: carve, then shatter what the sphere touches.
    world.carveSphere(at.x, at.y, at.z - 1, 2.6);
    const hit = field.shatterInSphere({ x: at.x, y: at.y, z: at.z - 1 }, 2.6);
    expect(hit.shattered.map((p) => p.id)).toContain(rackProp.id);
    const lost = bakery.missingVoxels;
    expect(lost).toBeGreaterThan(5);
    run(rt, 4);
    const job = rt.sim.state.jobs.find((j) => j.prefabId === bakery.id)!;
    expect(job.missing).toBe(lost + PROP_REPAIR_COST * field.shatteredCount(bakery.id));
    let minutes = 0;
    while (rt.sim.state.jobs.some((j) => j.prefabId === bakery.id) && minutes < 480) {
      run(rt, 10);
      minutes += 10;
    }
    expect(bakery.missingVoxels).toBe(0);
    expect(field.shatteredCount(bakery.id)).toBe(0);
    expect(rt.stats.forcedRepairs).toBe(0);
    expect(allClear(world, rt)).toBe(true);
  }, 120000);

  it('a world reset puts every prop back and leaves no job behind', () => {
    const { world, field, rt } = village();
    run(rt, 30);
    const snapshot = world.snapshot();
    field.shatterInSphere({ x: 128, y: 11, z: 96 }, 30);
    expect(field.shatteredCount()).toBeGreaterThan(4);
    run(rt, 10);
    expect(rt.sim.state.jobs.length).toBeGreaterThan(2);
    world.restore(snapshot, { diff: true });
    rt.onWorldReset();
    expect(field.shatteredCount()).toBe(0);
    run(rt, 5);
    expect(rt.sim.state.jobs).toHaveLength(0);
  }, 120000);
});
