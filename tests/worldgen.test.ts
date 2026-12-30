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
import { MEADOWS, terrainHeight } from '../src/voxel/Terrain';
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
    expect(fnv(w2.snapshot())).toBe(fnv(world.snapshot()));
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
    for (const id of world.snapshot()) if (id === BlockId.Lantern || id === BlockId.SpiritLantern || id === BlockId.SpiritCrystal || id === BlockId.OvenGlow) n++;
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
    for (const id of world.snapshot()) if (id === BlockId.WheatRipe) ripe++;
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

  // ---- Step 2.5: the roomier cave (hall 24 x 20 where it was 17 x 14, one storey up).
  /** Air cells from a feet cell up to the first solid block (99 = open to the sky). */
  const clearAbove = (x: number, y: number, z: number): number => {
    let n = 0;
    while (y + n < world.sizeY && SOLID[world.getBlock(x, y + n, z)] !== 1) n++;
    return y + n >= world.sizeY ? 99 : n;
  };

  it("gives the Guardian's Hall about twice the old floor", () => {
    const OLD_FLOOR = Math.PI * 17 * 14; // the 17 x 14 ellipse it used to be
    const hall = m.cave.chambers[2];
    expect(hall.rx * hall.rz).toBeGreaterThanOrEqual(1.9 * 17 * 14);
    let footprint = 0, walkable = 0;
    for (let dz = -hall.rz - 2; dz <= hall.rz + 2; dz++)
      for (let dx = -hall.rx - 2; dx <= hall.rx + 2; dx++) {
        const x = hall.center.x + dx, z = hall.center.z + dz;
        if (world.getBlock(x, hall.center.y + 3, z) === BlockId.Air) footprint++;
        // The floor proper or the one-step dais.
        if (isStandable(world, x, hall.center.y, z) || isStandable(world, x, hall.center.y + 1, z)) walkable++;
      }
    expect(footprint, 'open footprint').toBeGreaterThanOrEqual(1.9 * OLD_FLOOR);
    expect(walkable, 'floor you can stand on').toBeGreaterThanOrEqual(1.7 * OLD_FLOOR);
    // The lower chambers grew too (old: grotto 10 x 8, camp 12 x 9).
    expect(m.cave.chambers[0].rx * m.cave.chambers[0].rz).toBeGreaterThanOrEqual(1.4 * 10 * 8);
    expect(m.cave.chambers[1].rx * m.cave.chambers[1].rz).toBeGreaterThanOrEqual(1.4 * 12 * 9);
  });

  it('vaults the hall 12-16 clear over a wide, flat, empty fighting floor', () => {
    const a = m.cave.arena, hall = m.cave.chambers[2];
    expect({ x: a.x, y: a.y, z: a.z }).toEqual(hall.center);
    expect(a.radius).toBeGreaterThanOrEqual(10);
    let roofed = 0;
    for (let dz = -a.radius; dz <= a.radius; dz++)
      for (let dx = -a.radius; dx <= a.radius; dx++) {
        const r = Math.hypot(dx, dz);
        if (r > a.radius) continue;
        const x = a.x + dx, z = a.z + dz, at = `${x},${z}`;
        // Dead level: standable at the hall's floor, on solid ground.
        expect(isStandable(world, x, a.y, z), `arena floor ${at}`).toBe(true);
        const clear = clearAbove(x, a.y, z);
        if (clear === 99 || Math.hypot(x - m.cave.skylight.x, z - m.cave.skylight.z) < 5) continue; // under the skylight shaft
        roofed++;
        if (r <= 10) expect(clear, `clear above ${at}`).toBeGreaterThanOrEqual(10);
        if (r <= 6) {
          // Height of the rock vault itself (a crystal stalactite may hang a block or two below it).
          let vault = clear;
          while (world.getBlock(x, a.y + vault, z) === BlockId.SpiritCrystal) vault++;
          expect(vault, `vault over the centre ${at}`).toBeGreaterThanOrEqual(12);
          expect(vault, `vault over the centre ${at}`).toBeLessThanOrEqual(16);
          expect(clear, `clear over the centre ${at}`).toBeGreaterThanOrEqual(11);
        }
      }
    expect(roofed).toBeGreaterThan(340);
    expect(hall.height).toBeGreaterThanOrEqual(12);
    expect(hall.height).toBeLessThanOrEqual(16);
  });

  it('spaces the crystal pillars out toward the rim', () => {
    const a = m.cave.arena, P = m.cave.pillars;
    expect(P.length).toBeGreaterThanOrEqual(6);
    for (let i = 0; i < P.length; i++) {
      const p = P[i];
      // A 2 x 2 column from the floor well up toward the vault, with crystal to grapple and hide behind.
      let crystal = 0;
      for (let y = a.y; y < a.y + 6; y++) {
        expect(SOLID[world.getBlock(p.x, y, p.z)], `pillar ${i} y${y}`).toBe(1);
        expect(SOLID[world.getBlock(p.x + 1, y, p.z + 1)], `pillar ${i} y${y}`).toBe(1);
      }
      for (let y = a.y; y < a.y + 14; y++) for (let d = 0; d < 4; d++) if (world.getBlock(p.x + (d & 1), y, p.z + (d >> 1)) === BlockId.SpiritCrystal) crystal++;
      expect(crystal, `pillar ${i} crystal`).toBeGreaterThan(0);
      expect(Math.hypot(p.x + 1 - a.x, p.z + 1 - a.z), `pillar ${i} is outside the arena`).toBeGreaterThan(a.radius + 2);
      for (let j = 0; j < i; j++) expect(Math.hypot(p.x - P[j].x, p.z - P[j].z), `pillars ${j}/${i} apart`).toBeGreaterThanOrEqual(8);
    }
  });

  it('has corridors at least 6 wide and 6 high', () => {
    expect(m.cave.corridors.map((c) => c.id)).toEqual(['entry', 'link', 'ascent']);
    for (const c of m.cave.corridors) {
      expect(c.width, c.id).toBeGreaterThanOrEqual(6);
      const alongX = Math.abs(c.to.x - c.from.x) >= Math.abs(c.to.z - c.from.z);
      for (const t of [0.35, 0.5, 0.65]) {
        const x = Math.round(c.from.x + (c.to.x - c.from.x) * t), z = Math.round(c.from.z + (c.to.z - c.from.z) * t);
        const want = c.from.y + (c.to.y - c.from.y) * t;
        let y = -1;
        for (let d = 0; d <= 3 && y < 0; d++) for (const cy of [Math.round(want) + d, Math.round(want) - d]) if (y < 0 && isStandable(world, x, cy, z)) y = cy;
        expect(y, `${c.id} floor at t=${t}`).toBeGreaterThan(0);
        expect(clearAbove(x, y, z), `${c.id} headroom at t=${t}`).toBeGreaterThanOrEqual(6);
        // Walk out sideways both ways over floor that steps by at most one.
        let width = 1;
        for (const dir of [-1, 1]) {
          let cy = y;
          for (let k = 1; k < 20; k++) {
            const px = alongX ? x : x + dir * k, pz = alongX ? z + dir * k : z;
            const ny = [cy, cy + 1, cy - 1].find((q) => isStandable(world, px, q, pz));
            if (ny === undefined) break;
            cy = ny;
            width++;
          }
        }
        expect(width, `${c.id} width at t=${t}`).toBeGreaterThanOrEqual(6);
      }
    }
  });

  it('climbs the Ascent from the camp into the hall without choking the way in', () => {
    const [, camp, hall] = m.cave.chambers;
    const top = m.cave.hallEntry;
    expect(top.y).toBe(hall.center.y);
    expect(isStandable(world, top.x, top.y, top.z)).toBe(true);
    // It surfaces outside the arena, so nothing but floor lies between the stairhead and the boss.
    expect(Math.hypot(top.x - m.cave.arena.x, top.z - m.cave.arena.z)).toBeGreaterThan(m.cave.arena.radius);
    const campFloor = nearestStandable(world, camp.center.x, camp.center.y, camp.center.z, 4)!;
    const up = reach(campFloor, top);
    expect(up.reachable, `camp -> stairhead (${up.expansions})`).toBe(true);
    expect(reach(top, hall.center).reachable).toBe(true);
    expect(reach(hall.center, hall.spawns[0]).reachable).toBe(true);
    expect(reach(m.cave.mouth, hall.spawns[0]).reachable).toBe(true);
    // The mouth is where the sim's raids expect it.
    expect(m.cave.mouth).toEqual({ x: 206, y: FEET, z: 70 });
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

describe('open battleground meadows', () => {
  it('are dead flat, grassy and free of obstacles', () => {
    expect(MEADOWS.map((r) => r.name)).toEqual(['North Meadow', "Pilgrim's Green", 'East Meadow', 'South Meadow']);
    for (const r of MEADOWS) {
      let lo = 99, hi = 0, bare = 0;
      for (let z = r.z0; z <= r.z1; z++)
        for (let x = r.x0; x <= r.x1; x++) {
          let top = world.sizeY - 1;
          while (top > 0 && world.getBlock(x, top, z) === BlockId.Air) top--;
          lo = Math.min(lo, top);
          hi = Math.max(hi, top);
          // Nothing stands on it: no tree, boulder, bamboo, post or wall.
          for (let y = FEET; y < FEET + 16; y++) if (world.getBlock(x, y, z) !== BlockId.Air) bare++;
          expect(SOLID[world.getBlock(x, GROUND_Y, z)], `${r.name} ground ${x},${z}`).toBe(1);
        }
      expect(hi - lo, `${r.name} height range`).toBeLessThanOrEqual(1);
      expect(lo, r.name).toBe(GROUND_Y);
      expect(hi, r.name).toBe(GROUND_Y);
      expect(bare, `${r.name} obstacles`).toBe(0);
    }
  });

  it('are big enough to fight on, and the land eases into them', () => {
    const size = (name: string) => {
      const r = MEADOWS.find((q) => q.name === name)!;
      return [r.x1 - r.x0 + 1, r.z1 - r.z0 + 1];
    };
    expect(Math.min(...size('North Meadow'))).toBeGreaterThanOrEqual(30);
    expect(Math.min(...size('South Meadow'))).toBeGreaterThanOrEqual(20);
    expect(Math.max(...size('South Meadow'))).toBeGreaterThanOrEqual(40);
    expect(Math.min(...size('East Meadow'))).toBeGreaterThanOrEqual(20);
    expect(Math.max(...size('East Meadow'))).toBeGreaterThanOrEqual(40);
    // The hills ease in: three blocks outside a meadow the natural ground is at most two up.
    for (const r of MEADOWS) {
      for (let x = r.x0; x <= r.x1; x += 3) for (const z of [r.z0 - 3, r.z1 + 3]) expect(terrainHeight(x, z), `${r.name} edge ${x},${z}`).toBeLessThanOrEqual(GROUND_Y + 2);
      for (let z = r.z0; z <= r.z1; z += 3) for (const x of [r.x0 - 3, r.x1 + 3]) expect(terrainHeight(x, z), `${r.name} edge ${x},${z}`).toBeLessThanOrEqual(GROUND_Y + 2);
    }
  });

  it('opens the strip between the Dojo wall and the east ridge into a real field', () => {
    // It used to be ~14 wide before the ridge foot; now a 22-wide walk east from the wall is level.
    for (const z of [104, 116, 128, 140]) {
      for (let x = 186; x <= 208; x++) expect(isStandable(world, x, FEET, z), `east meadow ${x},${z}`).toBe(true);
    }
    // The ridge still stands behind it, and the quarry's back wall is untouched.
    let ridge = 0;
    for (let y = world.sizeY - 1; y > 0 && world.getBlock(224, y, 122) === BlockId.Air; y--) ridge = y;
    expect(ridge).toBeGreaterThan(GROUND_Y + 14);
    for (const v of m.layout.veins) expect(SOLID[world.getBlock(v.faceX, FEET + 1, v.faceZ)], `vein face ${v.faceZ}`).toBe(1);
  });

  it('can be walked to from the plaza', () => {
    for (const r of MEADOWS) {
      const mid = { x: (r.x0 + r.x1) >> 1, y: FEET, z: (r.z0 + r.z1) >> 1 };
      const res = reach(m.places.plaza.arrive, mid);
      expect(res.reachable, `${r.name} (${res.expansions})`).toBe(true);
    }
  });
});

describe('diff restore', () => {
  it('puts back exactly the voxels that changed', () => {
    const pristine = world.snapshot();
    const hash = fnv(world.snapshot());
    const removed = world.carveSphere(128.5, 12.5, 100.5, 6).length + world.carveSphere(115.5, 12.5, 171.5, 5).length;
    expect(removed).toBeGreaterThan(200);
    expect(fnv(world.snapshot())).not.toBe(hash);
    const changed = world.restore(pristine, { diff: true });
    expect(changed).toBe(removed);
    expect(fnv(world.snapshot())).toBe(hash);
    prefabs.resync();
    expect(prefabs.prefabs.every((p) => p.missingVoxels === 0)).toBe(true);
    expect(world.restore(pristine, { diff: true })).toBe(0);
  });
});
