/**
 * World generation — the 256 x 64 x 256 region of Milestone 1.
 * Everything here runs headless: no three.js scene, no DOM.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { findPath, isStandable, nearestStandable, type Cell } from '../src/npc/Pathfinder';
import { defaultLayout } from '../src/sim/layout';
import { BlockId, SOLID } from '../src/voxel/blocks';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { generateRegion, type RegionManifest } from '../src/voxel/RegionGenerator';
import { FEET, GROUND_Y } from '../src/voxel/TownGenerator';
import { VoxelWorld } from '../src/voxel/VoxelWorld';

function fnv(data: Uint8Array): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < data.length; i++) h = Math.imul(h ^ data[i], 16777619);
  return h >>> 0;
}

let world: VoxelWorld;
let prefabs: PrefabRegistry;
let m: RegionManifest;
let genMs = 0;

beforeAll(() => {
  const t0 = performance.now();
  world = new VoxelWorld(256, 64, 256);
  prefabs = new PrefabRegistry(world);
  m = generateRegion(world, prefabs);
  genMs = performance.now() - t0;
});

const reach = (from: Cell, to: Cell) => findPath(world, from, to, { maxExpansions: 120000 });

describe('region generation', () => {
  it('is deterministic', () => {
    const w2 = new VoxelWorld(256, 64, 256);
    generateRegion(w2, new PrefabRegistry(w2));
    expect(fnv(w2.data)).toBe(fnv(world.data));
  });

  it('generates within the load budget', () => {
    expect(genMs).toBeLessThan(4000);
  });

  it('keeps the legacy town, moved to the middle of the region', () => {
    const jade = prefabs.findByName('Jade Cloud Pavilion')!;
    expect(jade).toBeTruthy();
    expect(jade.min.x).toBeGreaterThanOrEqual(64 + 49);
    expect(jade.max.x).toBeLessThanOrEqual(64 + 79);
    for (const name of ['Crane Watchtower', 'Drunken Crane Inn', 'Plum Blossom Teahouse', 'Moonlit Scripture Hall', 'South Gate', 'Moon Bridge', 'Lotus Pond', 'Plaza Stones'])
      expect(prefabs.findByName(name), name).toBeTruthy();
    expect(isStandable(world, Math.floor(m.landmarks.spawn.x), m.landmarks.spawn.y, Math.floor(m.landmarks.spawn.z))).toBe(true);
  });

  it('builds every new workplace and home as a named prefab', () => {
    for (const name of ['Harvest Barn', 'Golden Wheat Bakery', 'Iron Crane Forge', 'South Gate Guard Post', 'Farmstead', "Woodcutters' Lodge", "Miners' Bunkhouse", 'Needs Board', 'West Gate']) {
      const p = prefabs.findByName(name);
      expect(p, name).toBeTruthy();
      expect(p!.kind).toBe('structure');
      expect(p!.totalVoxels).toBeGreaterThan(20);
    }
  });

  it('tags prefab kinds: village ground is maintained, mountain and cave are wild', () => {
    const kinds = new Map<string, number>();
    for (const p of prefabs.prefabs) kinds.set(p.kind, (kinds.get(p.kind) ?? 0) + 1);
    expect(kinds.get('structure')!).toBeGreaterThan(40);
    expect(kinds.get('ground')!).toBeGreaterThanOrEqual(16);
    expect(kinds.get('wild')!).toBeGreaterThan(10);
    expect(prefabs.findByName('South Gate Road Ground')!.kind).toBe('ground');
    expect(prefabs.findByName('Stone Guardian Mountain #1')!.kind).toBe('wild');
    expect(prefabs.prefabs.every((p) => prefabs.integrity(p.id) === 1)).toBe(true);
  });

  it('stays inside the glow budget (lanterns + crystals + fires)', () => {
    let n = 0;
    for (const id of world.data) if (id === BlockId.Lantern || id === BlockId.SpiritLantern || id === BlockId.SpiritCrystal || id === BlockId.OvenGlow) n++;
    expect(n).toBeGreaterThan(150);
    expect(n).toBeLessThan(1024);
  });
});

describe('places', () => {
  it('every place has standable arrival, inside and work cells', () => {
    const layout = defaultLayout();
    for (const p of layout.places) {
      const place = m.places[p.id];
      expect(place, p.id).toBeTruthy();
      expect(isStandable(world, place.arrive.x, place.arrive.y, place.arrive.z), `${p.id} arrive`).toBe(true);
      expect(Math.hypot(place.arrive.x - p.x, place.arrive.z - p.z), `${p.id} arrive near layout`).toBeLessThanOrEqual(2);
      expect(place.inside.length, `${p.id} inside`).toBeGreaterThanOrEqual(p.rect ? 4 : 3);
      for (const c of [...place.inside, ...place.work]) expect(isStandable(world, c.x, c.y, c.z), `${p.id} ${c.x},${c.y},${c.z}`).toBe(true);
    }
  });

  it('every place, work spot and bed is reachable on foot from the plaza', () => {
    const from = m.places.plaza.arrive;
    for (const place of Object.values(m.places)) {
      for (const c of [place.arrive, ...place.inside, ...place.work]) {
        const r = reach(from, c);
        expect(r.reachable, `${place.id} ${c.x},${c.y},${c.z} (${r.expansions} expansions)`).toBe(true);
      }
    }
    for (const c of [m.board.stand, m.chiefSpot, m.turnIn]) expect(reach(from, c).reachable).toBe(true);
  });

  it('the patrol loop is walkable', () => {
    for (let i = 0; i < m.patrol.length; i++) {
      const a = m.patrol[i].cell, b = m.patrol[(i + 1) % m.patrol.length].cell;
      expect(reach(a, b).reachable, `${m.patrol[i].name} -> next`).toBe(true);
    }
  });
});

describe('resource nodes', () => {
  it('lays 12 tilled plots with wheat on them', () => {
    expect(m.nodes.plots.length).toBe(12);
    for (const p of m.layout.plots) {
      for (let z = p.rect.z0; z <= p.rect.z1; z++)
        for (let x = p.rect.x0; x <= p.rect.x1; x++) expect(world.getBlock(x, GROUND_Y, z)).toBe(BlockId.TilledSoil);
    }
    let ripe = 0;
    for (const id of world.data) if (id === BlockId.WheatRipe) ripe++;
    expect(ripe).toBeGreaterThan(100);
  });

  it('wheat is walk-through foliage', () => {
    expect(SOLID[BlockId.WheatRipe]).toBe(0);
    const p = m.layout.plots[0];
    expect(isStandable(world, p.rect.x0 + 2, FEET, p.rect.z0 + 2)).toBe(true);
  });

  it('plants every tree and exposes every vein', () => {
    expect(m.nodes.trees.length).toBe(m.layout.trees.length);
    for (const t of m.nodes.trees) {
      const id = world.getBlock(t.x, t.y, t.z);
      expect(id === BlockId.PineTrunk || id === BlockId.Bamboo, `tree ${t.id} at ${t.x},${t.y},${t.z} is ${id}`).toBe(true);
    }
    for (const v of m.nodes.veins) {
      expect(v.cells.length).toBeGreaterThanOrEqual(8);
      for (const c of v.cells) expect(world.getBlock(c.x, c.y, c.z)).toBe(BlockId.IronOre);
    }
  });

  it('workers can reach every plot, tree and vein', () => {
    const from = m.places.plaza.arrive;
    for (const p of m.layout.plots) expect(reach(from, { x: p.x, y: FEET, z: p.z }).reachable, `plot ${p.id}`).toBe(true);
    for (const t of m.nodes.trees) {
      const stand = nearestStandable(world, t.x + 1, t.y, t.z, 2)!;
      expect(stand, `tree ${t.id} stand`).toBeTruthy();
      expect(reach(from, stand).reachable, `tree ${t.id} at ${t.x},${t.z}`).toBe(true);
    }
    for (const v of m.layout.veins) expect(reach(from, nearestStandable(world, v.x, FEET, v.z, 2)!).reachable, `vein ${v.id}`).toBe(true);
  });

  it('harvesting, felling and mining never register as prefab damage', () => {
    const missing = () => prefabs.prefabs.reduce((n, p) => n + p.missingVoxels, 0);
    expect(missing()).toBe(0);
    m.nodes.setPlot(0, 0);
    m.nodes.setPlot(1, 3, 0.5);
    m.nodes.setTree(0, 0);
    m.nodes.setTree(1, 1);
    m.nodes.setVein(0, 0.25);
    expect(missing()).toBe(0);
    const p0 = m.layout.plots[0];
    expect(world.getBlock(p0.rect.x0 + 3, FEET, p0.rect.z0 + 3)).toBe(BlockId.Air);
    const t0 = m.nodes.trees[0];
    expect(world.getBlock(t0.x, t0.y + 1, t0.z)).toBe(BlockId.Air);
    const v0 = m.nodes.veins[0];
    expect(v0.cells.filter((c) => world.getBlock(c.x, c.y, c.z) === BlockId.IronOre).length).toBe(Math.ceil(v0.cells.length * 0.25));
    m.nodes.setPlot(0, 3);
    m.nodes.setPlot(1, 2);
    m.nodes.setTree(0, 3);
    m.nodes.setTree(1, 3);
    m.nodes.setVein(0, 1);
    expect(missing()).toBe(0);
    for (const c of v0.cells) expect(world.getBlock(c.x, c.y, c.z)).toBe(BlockId.IronOre);
  });

  it('reports outside damage to crops, trees and ore', () => {
    m.nodes.watch();
    m.nodes.drainDamage();
    m.nodes.setPlot(2, 3);
    const p = m.layout.plots[2];
    world.carveSphere(p.x + 0.5, FEET + 0.5, p.z + 0.5, 2.5);
    const t = m.nodes.trees[3];
    world.setBlock(t.x, t.y + 1, t.z, BlockId.Air);
    const v = m.nodes.veins[1];
    world.setBlock(v.cells[0].x, v.cells[0].y, v.cells[0].z, BlockId.Air);
    const d = m.nodes.drainDamage();
    const plot = d.find((e) => e.kind === 'plot' && e.id === 2)!;
    expect(plot.lost).toBeGreaterThan(4);
    expect(d.find((e) => e.kind === 'tree' && e.id === 3)!.felled).toBe(true);
    expect(world.getBlock(t.x, t.y + 3, t.z)).toBe(BlockId.Air);
    expect(d.find((e) => e.kind === 'vein' && e.id === 1)!.lost).toBe(1);
    expect(m.nodes.drainDamage().length).toBe(0);
    // Put everything back for the tests below.
    prefabs.repairAll();
    m.nodes.setTree(3, 3);
    m.nodes.setVein(1, 1);
    m.nodes.tick();
    expect(world.getBlock(p.x, FEET, p.z)).toBe(BlockId.WheatRipe);
  });
});

describe('the Hollow of the Stone Guardian', () => {
  it('has three chambers with room to fight in', () => {
    expect(m.cave.chambers.map((c) => c.id)).toEqual(['grotto', 'camp', 'hall']);
    for (const c of m.cave.chambers) {
      let air = 0;
      for (let dz = -c.rz; dz <= c.rz; dz++)
        for (let dx = -c.rx; dx <= c.rx; dx++) for (let dy = 0; dy < c.height; dy++) if (world.getBlock(c.center.x + dx, c.center.y + dy, c.center.z + dz) === BlockId.Air) air++;
      expect(air, c.id).toBeGreaterThan(c.rx * c.rz * 8);
      expect(c.spawns.length, `${c.id} spawns`).toBeGreaterThanOrEqual(1);
      for (const s of c.spawns) expect(isStandable(world, s.x, s.y, s.z), `${c.id} spawn`).toBe(true);
    }
    expect(m.cave.chambers[0].spawns.length).toBeGreaterThanOrEqual(4);
    expect(m.cave.chambers[1].spawns.length).toBeGreaterThanOrEqual(4);
  });

  it('is roofed by the mountain (only the skylight sees the sky)', () => {
    for (const c of m.cave.chambers) {
      let open = 0, cols = 0;
      for (let dz = -c.rz + 2; dz <= c.rz - 2; dz++)
        for (let dx = -c.rx + 2; dx <= c.rx - 2; dx++) {
          const x = c.center.x + dx, z = c.center.z + dz;
          if (world.getBlock(x, c.center.y + 1, z) !== BlockId.Air) continue;
          cols++;
          // Open to the sky = no solid block anywhere above the chamber floor.
          let covered = false;
          for (let y = c.center.y + 2; y < world.sizeY; y++) if (SOLID[world.getBlock(x, y, z)] === 1) covered = true;
          if (!covered) open++;
        }
      expect(cols, c.id).toBeGreaterThan(60);
      expect(open, `${c.id} open columns`).toBeLessThanOrEqual(c.id === 'hall' ? 40 : 0);
    }
    const s = m.cave.skylight;
    let covered = false;
    for (let y = m.cave.chambers[2].center.y + 2; y < world.sizeY; y++) if (SOLID[world.getBlock(s.x, y, s.z)] === 1) covered = true;
    expect(covered).toBe(false);
  });

  it('can be walked from the plaza to the Guardian\'s dais', () => {
    const from = m.places.plaza.arrive;
    expect(isStandable(world, m.cave.mouth.x, m.cave.mouth.y, m.cave.mouth.z)).toBe(true);
    expect(reach(from, m.cave.mouth).reachable).toBe(true);
    expect(reach(m.cave.mouth, m.cave.entry).reachable).toBe(true);
    for (const c of m.cave.chambers) {
      const goal = nearestStandable(world, c.center.x, c.center.y, c.center.z, 4)!;
      const r = reach(m.cave.entry, goal);
      expect(r.reachable, `${c.id} (${r.expansions})`).toBe(true);
      for (const s of c.spawns) expect(reach(m.cave.entry, s).reachable, `${c.id} spawn`).toBe(true);
    }
  });

  it('is destructible terrain owned by wild prefabs', () => {
    const c = m.cave.chambers[0].center;
    const before = prefabs.prefabs.reduce((n, p) => n + p.missingVoxels, 0);
    const removed = world.carveSphere(c.x + 12.5, c.y + 2.5, c.z + 0.5, 3);
    expect(removed.length).toBeGreaterThan(20);
    const damaged = prefabs.prefabs.filter((p) => p.missingVoxels > 0);
    expect(damaged.length).toBeGreaterThan(0);
    expect(damaged.every((p) => p.kind === 'wild')).toBe(true);
    prefabs.repairAll();
    expect(prefabs.prefabs.reduce((n, p) => n + p.missingVoxels, 0)).toBe(before);
  });
});

describe('diff restore', () => {
  it('puts back exactly the voxels that changed', () => {
    const pristine = world.snapshot();
    const hash = fnv(world.data);
    const removed = world.carveSphere(128.5, 12.5, 100.5, 6).length + world.carveSphere(115.5, 12.5, 171.5, 5).length;
    expect(removed).toBeGreaterThan(200);
    expect(fnv(world.data)).not.toBe(hash);
    const changed = world.restore(pristine, { diff: true });
    expect(changed).toBe(removed);
    expect(fnv(world.data)).toBe(hash);
    prefabs.resync();
    expect(prefabs.prefabs.every((p) => p.missingVoxels === 0)).toBe(true);
    expect(world.restore(pristine, { diff: true })).toBe(0);
  });
});
