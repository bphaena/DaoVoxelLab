/**
 * Redstone Gorge as voxels, and the wilderness sites off the Trade Road. The pure layout
 * (`src/sim/layouts/redstoneGorge.ts`) says where everything is; these tests hold the generator
 * to it: every building inside its rect with a door on the street, one flat floor, every place
 * walkable from Anvil Square, everything a registered prefab that can be hammered back, the
 * furniture on its floors, and a manifest the village code can read.
 */
import { describe, expect, it } from 'vitest';
import { findPath, isStandable } from '../src/npc/Pathfinder';
import type { BuildingSite, RectXZ } from '../src/sim';
import { REDSTONE_FACE_X, REDSTONE_FLOOR, REDSTONE_MAIN_STREET, REDSTONE_SQUARE } from '../src/sim/world';
import type { Vec3i } from '../src/types';
import { BlockId, SOLID } from '../src/voxel/blocks';
import { furnishRejects } from '../src/voxel/Furnish';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { getProp } from '../src/voxel/props/catalog';
import { propBounds } from '../src/voxel/props/placement';
import { REDSTONE_TAGS } from '../src/voxel/RedstoneGorge';
import type { RegionPlace, SettlementManifest } from '../src/voxel/RegionGenerator';
import { GROUND_Y } from '../src/voxel/TownGenerator';
import { VoxelWorld } from '../src/voxel/VoxelWorld';
import { DEFAULT_CAMPS, generateWorld, type WildCamp } from '../src/voxel/WorldGenerator';
import { buildRealm } from './helpers/realmWorld';

const FEET = GROUND_Y + 1;
const r = buildRealm();
const town = r.m.settlements[1];
const layout = town.layout;
const inRect = (q: RectXZ, x: number, z: number, pad = 0): boolean => x >= q.x0 - pad && x <= q.x1 + pad && z >= q.z0 - pad && z <= q.z1 + pad;
const key = (c: Vec3i): string => `${c.x},${c.y},${c.z}`;
const reach = (from: Vec3i, to: Vec3i): boolean => findPath(r.world, from, to, { maxExpansions: 400000 }).reachable;

/** Every stamped building of the layout: the places with a prefab, then the extras. */
function buildings(): BuildingSite[] {
  const out: BuildingSite[] = [];
  for (const p of layout.places) if (p.prefab && p.rect && p.door) out.push({ name: p.name, prefab: p.prefab, rect: p.rect, door: p.door, x: p.x, z: p.z, place: p.id } as BuildingSite);
  for (const e of layout.extras ?? []) out.push(e);
  return out;
}

/** Every feet cell the manifest sends somebody to. */
function manifestSpots(m: SettlementManifest): { name: string; cell: Vec3i }[] {
  const out: { name: string; cell: Vec3i }[] = [];
  for (const p of Object.values(m.places) as RegionPlace[]) {
    out.push({ name: `${p.id}.arrive`, cell: p.arrive });
    if (p.door) out.push({ name: `${p.id}.door`, cell: p.door });
    p.inside.forEach((c, i) => out.push({ name: `${p.id}.inside[${i}]`, cell: c }));
    p.work.forEach((c, i) => out.push({ name: `${p.id}.work[${i}]`, cell: c }));
    (p.seats ?? []).forEach((c, i) => out.push({ name: `${p.id}.seat[${i}]`, cell: c }));
    (p.beds ?? []).forEach((c, i) => out.push({ name: `${p.id}.bed[${i}]`, cell: c }));
    if (p.stations) for (const [k, s] of Object.entries(p.stations)) out.push({ name: `${p.id}.station.${k}`, cell: s.stand });
  }
  m.patrol.forEach((p) => out.push({ name: `patrol ${p.name}`, cell: p.cell }));
  for (const s of m.sites) out.push({ name: `${s.name}.arrive`, cell: s.arrive }, { name: `${s.name}.door`, cell: s.door });
  out.push({ name: 'board.stand', cell: m.board.stand }, { name: 'chiefSpot', cell: m.chiefSpot }, { name: 'turnIn', cell: m.turnIn });
  out.push({ name: 'court.bench', cell: m.court.bench }, { name: 'court.dock', cell: m.court.dock }, { name: 'jail.front', cell: m.jail.front });
  out.push({ name: 'spawn', cell: m.landmarks.spawn });
  return out;
}

describe('Redstone Gorge, built', () => {
  it('is the second settlement of the realm, named from the spec', () => {
    expect(r.m.settlements.length).toBe(r.spec.settlements.length);
    expect(town.name).toBe('Redstone Gorge');
    expect(town.id).toBe(r.spec.settlements[1].id);
    expect(town.layout).toBe(r.spec.settlements[1].layout);
    expect(r.m.home).toBe(r.m.settlements[0]);
    expect(r.m.home.name).toBe('Emerald Hollow');
  });

  it('stamps every building of the layout inside its rect, under its own name', () => {
    const list = buildings();
    expect(list.length).toBeGreaterThanOrEqual(18);
    for (const b of list) {
      const info = r.prefabs.findByName(b.name);
      expect(info, b.name).toBeTruthy();
      expect(info!.kind, b.name).toBe('structure');
      expect(info!.min.x, `${b.name} x0`).toBeGreaterThanOrEqual(b.rect.x0);
      expect(info!.max.x, `${b.name} x1`).toBeLessThanOrEqual(b.rect.x1);
      expect(info!.min.z, `${b.name} z0`).toBeGreaterThanOrEqual(b.rect.z0);
      expect(info!.max.z, `${b.name} z1`).toBeLessThanOrEqual(b.rect.z1);
      // On the floor: nothing buried below the street, nothing floating above it.
      expect(info!.min.y, `${b.name} foundation`).toBe(GROUND_Y);
      expect(r.prefabs.integrity(info!.id), b.name).toBe(1);
    }
  });

  it('keeps every building rect clear of every other', () => {
    const list = buildings();
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i].rect, b = list[j].rect;
        expect(a.x1 < b.x0 || b.x1 < a.x0 || a.z1 < b.z0 || b.z1 < a.z0, `${list[i].name} / ${list[j].name}`).toBe(true);
      }
    // And inside a building's rect, nothing above the floor belongs to another structure.
    for (const b of list) {
      const own = r.prefabs.findByName(b.name)!;
      for (let z = b.rect.z0; z <= b.rect.z1; z++)
        for (let x = b.rect.x0; x <= b.rect.x1; x++)
          for (let y = FEET; y <= own.max.y; y++) {
            const p = r.prefabs.prefabAt(x, y, z);
            if (p && p !== own && p.kind === 'structure') expect.fail(`${p.name} stands inside ${b.name} at ${x},${y},${z}`);
          }
    }
  });

  it('gives every prefab of the world its own name', () => {
    const names = r.prefabs.prefabs.map((p) => p.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('puts every door threshold on the street level, standable and walkable from Anvil Square', () => {
    const square = town.places.plaza.arrive;
    expect(inRect(REDSTONE_SQUARE, square.x, square.z)).toBe(true);
    expect(isStandable(r.world, square.x, square.y, square.z)).toBe(true);
    const doors: { name: string; door: Vec3i; arrive: Vec3i }[] = [];
    for (const b of buildings()) {
      const place = (Object.values(town.places) as RegionPlace[]).find((p) => p.name === b.name);
      const site = town.sites.find((s) => s.name === b.name);
      const door = place?.door ?? site?.door, arrive = place?.arrive ?? site?.arrive;
      expect(door && arrive, `${b.name} has a door`).toBeTruthy();
      doors.push({ name: b.name, door: door!, arrive: arrive! });
    }
    for (const d of doors) {
      expect(d.door.y, `${d.name} threshold`).toBe(FEET);
      expect(d.arrive.y, `${d.name} doorstep`).toBe(FEET);
      expect(isStandable(r.world, d.door.x, d.door.y, d.door.z), `${d.name} door`).toBe(true);
      expect(isStandable(r.world, d.arrive.x, d.arrive.y, d.arrive.z), `${d.name} doorstep`).toBe(true);
      expect(reach(square, d.door), `${d.name} door from the square`).toBe(true);
      expect(reach(d.door, square), `${d.name} door to the square`).toBe(true);
    }
  });

  it('keeps every spot of the manifest standable and every place reachable from every other', () => {
    const square = town.places.plaza.arrive;
    const spots = manifestSpots(town);
    expect(spots.length).toBeGreaterThan(80);
    // Both ways from the square: then any place reaches any other through it.
    const seen = new Set<string>();
    for (const s of spots) {
      if (seen.has(key(s.cell))) continue;
      seen.add(key(s.cell));
      expect(isStandable(r.world, s.cell.x, s.cell.y, s.cell.z), `${s.name} ${key(s.cell)}`).toBe(true);
      expect(reach(square, s.cell), `${s.name} from the square`).toBe(true);
    }
    for (const p of Object.values(town.places) as RegionPlace[]) expect(reach(p.arrive, square), `${p.id} to the square`).toBe(true);
    // The jail cell is sealed by its bars, and still a place to stand.
    expect(isStandable(r.world, town.jail.cell.x, town.jail.cell.y, town.jail.cell.z)).toBe(true);
    expect(reach(town.jail.front, town.jail.cell)).toBe(false);
    // The West Gate opens onto the Trade Road: the square is a walk from Emerald Hollow's gate road.
    const end = r.m.road.centre[r.m.road.centre.length - 1];
    expect(reach(square, end)).toBe(true);
  });

  it('is dead flat at the same ground level as Emerald Hollow', () => {
    const { world, prefabs } = r;
    let open = 0;
    for (let z = REDSTONE_FLOOR.z0; z <= REDSTONE_FLOOR.z1; z++)
      for (let x = REDSTONE_FLOOR.x0; x <= REDSTONE_FLOOR.x1; x++) {
        // Solid underfoot everywhere: no pit and no step down.
        expect(SOLID[world.getBlock(x, GROUND_Y, z)], `${x},${z} floor`).toBe(1);
        // Whatever rises above the floor is something built, never a bump of ground.
        const feet = world.getBlock(x, FEET, z);
        if (!SOLID[feet] || feet === BlockId.Barrier) {
          open++;
          continue;
        }
        const owner = prefabs.prefabAt(x, FEET, z);
        // (A scrub pine is a resource node: it is the nodes' to regrow, not a prefab.)
        const pine = feet === BlockId.PineTrunk && town.nodes.trees.some((t) => t.x === x && t.z === z);
        expect(pine || (owner && owner.kind !== 'ground'), `${x},${FEET},${z} is ${BlockId[feet]}`).toBeTruthy();
      }
    const area = (REDSTONE_FLOOR.x1 - REDSTONE_FLOOR.x0 + 1) * (REDSTONE_FLOOR.z1 - REDSTONE_FLOOR.z0 + 1);
    expect(open).toBeGreaterThan(area * 0.6);
    expect(r.m.home.places.plaza.arrive.y).toBe(FEET);
    expect(town.places.plaza.arrive.y).toBe(FEET);
  });

  it('paves Main Street in dark stone from the West Gate to the mine', () => {
    const { world } = r;
    const DARK = new Set<number>([BlockId.CaveStone, BlockId.Stone, BlockId.RedRockDark, BlockId.Brick, BlockId.Cobble, BlockId.PlazaTile, BlockId.IronBlock]);
    const z = (REDSTONE_MAIN_STREET.z0 + REDSTONE_MAIN_STREET.z1) >> 1;
    let dark = 0, n = 0;
    for (let x = REDSTONE_MAIN_STREET.x0; x <= REDSTONE_MAIN_STREET.x1; x++) {
      n++;
      if (DARK.has(world.getBlock(x, GROUND_Y, z))) dark++;
      expect(isStandable(world, x, FEET, z), `main street x=${x}`).toBe(true);
    }
    expect(dark).toBe(n);
    for (const name of ['Main Street', 'Anvil Square', 'Forge Lane', 'Terrace Lane']) expect(r.prefabs.findByName(name)?.kind, name).toBe('ground');
    // Not Emerald Hollow's pale plaza tile.
    expect(world.getBlock(REDSTONE_SQUARE.x0 + 4, GROUND_Y, REDSTONE_SQUARE.z0 + 4)).not.toBe(BlockId.PlazaTile);
    for (const name of ['The Great Anvil', 'Ore Cart 1', 'Slag Heap 1', 'West Wall, North Reach', 'West Wall, South Reach', 'Deep Vein Mine Headframe']) {
      expect(r.prefabs.findByName(name), name).toBeTruthy();
    }
  });

  it('walls the town in red rock, with the ore face at the head of the gorge', () => {
    const { world } = r;
    const RED = new Set<number>([BlockId.RedRock, BlockId.RedRockDark, BlockId.RedSand]);
    // Cliffs stand well above the floor north, south and east of it.
    const mid = { x: (REDSTONE_FLOOR.x0 + REDSTONE_FLOOR.x1) >> 1, z: (REDSTONE_FLOOR.z0 + REDSTONE_FLOOR.z1) >> 1 };
    let north = 0, south = 0;
    for (let d = 2; d <= 24; d++) {
      north = Math.max(north, world.surfaceY(mid.x, REDSTONE_FLOOR.z0 - d));
      south = Math.max(south, world.surfaceY(mid.x, REDSTONE_FLOOR.z1 + d));
    }
    expect(north).toBeGreaterThan(GROUND_Y + 8);
    expect(south).toBeGreaterThan(GROUND_Y + 8);
    expect(world.surfaceY(REDSTONE_FACE_X + 3, mid.z)).toBeGreaterThan(GROUND_Y + 10);
    // Red rock, not the green country's stone and grass.
    let red = 0, rock = 0;
    for (let x = REDSTONE_FLOOR.x0; x <= REDSTONE_FLOOR.x1; x += 3)
      for (const z of [REDSTONE_FLOOR.z0 - 6, REDSTONE_FLOOR.z1 + 6])
        for (let y = GROUND_Y + 2; y < world.sizeY; y++) {
          const id = world.getBlock(x, y, z);
          if (!SOLID[id] || r.prefabs.prefabAt(x, y, z)?.kind === 'structure') continue;
          rock++;
          if (RED.has(id)) red++;
        }
    expect(rock).toBeGreaterThan(400);
    expect(red / rock).toBeGreaterThan(0.9);
    // The ten veins are iron ore in the face, each with somewhere to stand in front of it.
    expect(town.nodes.veins.length).toBe(layout.veins.length);
    expect(town.nodes.veins.length).toBe(10);
    for (const v of town.nodes.veins) {
      expect(v.cells.length).toBeGreaterThan(0);
      for (const c of v.cells) {
        expect(world.getBlock(c.x, c.y, c.z), `vein ${v.id}`).toBe(BlockId.IronOre);
        expect(c.x).toBeGreaterThanOrEqual(REDSTONE_FACE_X);
      }
    }
    expect(town.places.mine.work.length).toBeGreaterThanOrEqual(4);
  });

  it('builds the terrace plots and scrub pines from the layout', () => {
    const { world } = r;
    expect(town.nodes.plots.length).toBe(layout.plots.length);
    expect(town.nodes.plots.length).toBe(3);
    expect(town.nodes.trees.length).toBe(layout.trees.length);
    expect(town.nodes.trees.length).toBe(10);
    for (const p of town.nodes.plots) for (const c of p.cells) expect(world.getBlock(c.x, GROUND_Y, c.z), `plot ${p.id}`).toBe(BlockId.TilledSoil);
    for (const t of town.nodes.trees) expect(SOLID[world.getBlock(t.x, t.y - 1, t.z)], `tree ${t.id} rooted`).toBe(1);
    // Emerald Hollow's own nodes are a separate instance and untouched.
    expect(r.m.home.nodes).not.toBe(town.nodes);
    expect(r.m.home.nodes.plots.length).toBe(12);
  });

  it('hands the village code a full manifest, without a cave', () => {
    expect(town.cave).toBeNull();
    for (const p of layout.places) {
      const place = town.places[p.id];
      expect(place, p.id).toBeTruthy();
      expect(place.name).toBe(p.name);
      expect(place.inside.length, `${p.id} inside`).toBeGreaterThan(0);
      if (p.prefab) expect(r.prefabs.findByName(place.prefab!), `${p.id} prefab`).toBeTruthy();
    }
    expect(town.places.hall.name).toBe('Red Anvil Hall');
    expect(town.places.inn.name).toBe('Ember Kettle Inn');
    for (const id of ['inn', 'bunkhouse'] as const) expect((town.places[id].beds ?? []).length + (town.places[id].seats ?? []).length, id).toBeGreaterThan(0);
    for (const id of ['bakery', 'forge', 'barn', 'mine', 'farm', 'woods', 'guardpost', 'gate'] as const) expect(town.places[id].work.length, `${id} work`).toBeGreaterThan(0);
    expect(Object.keys(town.places.bakery.stations ?? {})).toContain('bake');
    expect(Object.keys(town.places.forge.stations ?? {})).toEqual(expect.arrayContaining(['forge', 'smelt']));
    expect(town.patrol.length).toBeGreaterThanOrEqual(4);
    // Every extra building, and the Siege Yard's four target walls.
    expect(town.sites.length).toBe((layout.extras ?? []).length + 4);
    expect(town.sites.filter((s) => s.name.startsWith('Gorge Siege Yard: ')).length).toBe(4);
    expect(town.caravanYard?.name).toBe(layout.caravanYard!.name);
    expect(town.sites).toContain(town.caravanYard);
    // The tagged furniture the court, the jail and the board are read through.
    const props = r.m.props;
    const desk = props.byTag(REDSTONE_TAGS.desk), bars = props.byTag(REDSTONE_TAGS.bars), board = props.byTag(REDSTONE_TAGS.board);
    expect(desk.length).toBe(1);
    expect(desk[0].id).toBe(town.court.deskId);
    expect(bars.length).toBeGreaterThan(0);
    expect(bars.map((b) => b.id)).toEqual(town.jail.barIds);
    expect(town.jail.barTag).toBe(REDSTONE_TAGS.bars);
    expect(board.length).toBe(1);
    expect(Math.hypot(town.board.stand.x - layout.places.find((p) => p.id === 'board')!.x, town.board.stand.z - layout.places.find((p) => p.id === 'board')!.z)).toBeLessThan(6);
    // Emerald Hollow's own tags are still its own.
    expect(props.byTag('magistrate_desk').length).toBe(1);
    expect(props.byTag('notice_board').length).toBe(1);
    // Lanterns and fires: lit, inside the bounds, and a town's worth of them.
    expect(town.lanterns.length).toBeGreaterThan(120);
    for (const l of town.lanterns) expect(inRect(layout.bounds, l.x, l.z)).toBe(true);
  });

  it('opens the jail when its bars are broken and seals it when they are mended', () => {
    const { world, m } = r;
    const { cell, front, barIds } = town.jail;
    expect(findPath(world, cell, front).reachable).toBe(false);
    for (const id of barIds) m.props.shatter(id);
    expect(findPath(world, cell, front).reachable).toBe(true);
    for (const id of barIds) expect(m.props.restore(id)).toBe(true);
    expect(findPath(world, cell, front).reachable).toBe(false);
  });
});

describe('Redstone Gorge furniture and the camps’ chests', () => {
  it('places every requested prop', () => {
    expect(furnishRejects(r.m.props)).toEqual([]);
  });

  it('sets every floor prop on a solid surface, in empty air, clear of every other prop', () => {
    const { world, m } = r;
    const mine = m.props.props.filter((p) => !inRect(r.m.home.layout.bounds, Math.floor(p.x), Math.floor(p.z)));
    expect(mine.length).toBeGreaterThan(60);
    const seen = new Set<string>();
    for (const p of m.props.props) for (const c of p.cells) {
      expect(seen.has(key(c)), `two props in ${key(c)}`).toBe(false);
      seen.add(key(c));
    }
    for (const p of mine) {
      const def = getProp(p.propId);
      const b = propBounds(def, p);
      for (const c of p.cells) expect(world.getBlock(c.x, c.y, c.z), `${p.propId} cell`).toBe(BlockId.Barrier);
      if (def.mount === 'ceiling') {
        // Hung: something solid over the top of it.
        let held = false;
        for (let z = Math.floor(b.min.z); z < b.max.z && !held; z++)
          for (let x = Math.floor(b.min.x); x < b.max.x && !held; x++) if (SOLID[world.getBlock(x, Math.floor(b.max.y + 0.01), z)] && world.getBlock(x, Math.floor(b.max.y + 0.01), z) !== BlockId.Barrier) held = true;
        expect(held, `${p.propId} hangs from something`).toBe(true);
        continue;
      }
      // Standing: its base rests on a whole voxel top, and every column under it is solid.
      expect(Number.isInteger(b.min.y), `${p.propId} base at ${b.min.y}`).toBe(true);
      for (let z = Math.floor(b.min.z + 0.01); z < b.max.z - 0.01; z++)
        for (let x = Math.floor(b.min.x + 0.01); x < b.max.x - 0.01; x++) {
          const under = world.getBlock(x, b.min.y - 1, z);
          expect(SOLID[under] === 1 && under !== BlockId.Barrier, `${p.propId} at ${x},${b.min.y},${z} stands on ${BlockId[under]}`).toBe(true);
        }
    }
  });

  it('ties each building’s furniture to its prefab, so the builders put it back', () => {
    const inTown = r.m.props.props.filter((p) => inRect(layout.bounds, Math.floor(p.x), Math.floor(p.z)));
    const housed = inTown.filter((p) => p.place !== null);
    expect(housed.length).toBeGreaterThan(40);
    for (const p of housed) {
      expect(p.prefabId, `${p.propId} in ${p.place}`).toBeGreaterThanOrEqual(0);
      expect(town.places[p.place as keyof typeof town.places], `${p.place}`).toBeTruthy();
    }
  });
});

describe('wilderness sites', () => {
  it('builds the default four where the plan puts them, and exports their anchors', () => {
    expect(r.m.wilds.map((w) => w.name)).toEqual(DEFAULT_CAMPS.map((c) => c.name));
    expect(r.m.wilds.map((w) => w.name)).toEqual(['Broken Axle Camp', 'Hollow Moon Shrine', 'Wolf Den', 'Boar Thicket']);
    for (const w of r.m.wilds) {
      const camp = DEFAULT_CAMPS.find((c) => c.name === w.name)!;
      expect(w.kind).toBe(camp.kind);
      expect([w.x, w.z]).toEqual([camp.x, camp.z]);
      expect(Math.hypot(w.center.x - camp.x, w.center.z - camp.z)).toBeLessThan(w.radius);
      // Out in the wilds: in neither town.
      for (const s of r.spec.settlements) expect(inRect(s.layout.bounds, w.x, w.z, w.radius)).toBe(false);
    }
  });

  it('registers each as destructible prefabs under its own name', () => {
    for (const w of r.m.wilds) {
      expect(w.prefabs.length).toBeGreaterThan(1);
      for (const name of w.prefabs) {
        expect(name.startsWith(w.name), name).toBe(true);
        const info = r.prefabs.findByName(name);
        expect(info, name).toBeTruthy();
        expect(r.prefabs.integrity(info!.id), name).toBe(1);
        expect(Math.hypot((info!.min.x + info!.max.x) / 2 - w.x, (info!.min.z + info!.max.z) / 2 - w.z), name).toBeLessThan(w.radius + 6);
      }
    }
  });

  it('leaves a clear flat spot for whoever holds it, and a stash chest', () => {
    const { world, m } = r;
    for (const w of m.wilds) {
      expect(w.stand.length, w.name).toBeGreaterThanOrEqual(5);
      const ys = new Set(w.stand.map((c) => c.y));
      expect(ys.size, `${w.name} stands on one level`).toBe(1);
      expect(w.center.y).toBe(w.stand[0].y);
      for (const c of [w.center, ...w.stand]) {
        expect(isStandable(world, c.x, c.y, c.z), `${w.name} ${key(c)}`).toBe(true);
        expect(Math.hypot(c.x - w.x, c.z - w.z)).toBeLessThanOrEqual(w.radius);
      }
      expect(new Set(w.stand.map(key)).size).toBe(w.stand.length);
      // The chest: one prop under the site's tag, where the manifest says, within reach of a standing cell.
      const chest = m.props.byTag(w.stashTag);
      expect(chest.length, `${w.name} chest`).toBe(1);
      expect(chest[0].propId).toBe('treasury_chest');
      expect([w.stash.x, w.stash.y, w.stash.z]).toEqual([Math.floor(chest[0].x), Math.floor(chest[0].y), Math.floor(chest[0].z)]);
      expect(Math.hypot(w.stash.x - w.x, w.stash.z - w.z)).toBeLessThanOrEqual(w.radius);
      let beside: Vec3i | null = null;
      for (let dz = -2; dz <= 2 && !beside; dz++)
        for (let dx = -2; dx <= 2 && !beside; dx++)
          for (let dy = -1; dy <= 1 && !beside; dy++) {
            const c = { x: w.stash.x + dx, y: w.stash.y + dy, z: w.stash.z + dz };
            if (isStandable(world, c.x, c.y, c.z) && reach(w.center, c)) beside = c;
          }
      expect(beside, `${w.name} chest can be walked to`).toBeTruthy();
    }
  });

  it('can be walked to from the Trade Road', () => {
    const { world, m } = r;
    const onRoad = new Set(m.road.centre.map(key));
    for (const w of m.wilds) {
      expect(onRoad.has(key(w.approach)), `${w.name} leaves the road at a road cell`).toBe(true);
      expect(w.roadS).toBeGreaterThan(0);
      expect(w.roadS).toBeLessThan(m.road.road.length);
      expect(w.trail.length).toBeGreaterThan(10);
      for (const c of w.trail) expect(isStandable(world, c.x, c.y, c.z), `${w.name} trail ${key(c)}`).toBe(true);
      for (let i = 1; i < w.trail.length; i++) expect(Math.abs(w.trail[i].y - w.trail[i - 1].y), `${w.name} trail step`).toBeLessThanOrEqual(1);
      expect(reach(w.approach, w.center), `${w.name} from the road`).toBe(true);
      expect(reach(w.center, w.approach), `${w.name} to the road`).toBe(true);
      for (const c of w.stand) expect(reach(w.center, c), `${w.name} stand ${key(c)}`).toBe(true);
    }
  });

  it('takes its list of sites as a parameter', () => {
    const camps: WildCamp[] = [
      { id: 'a', kind: 'wolves', name: 'Grey Fang Den', x: 318, z: 300 },
      { id: 'b', kind: 'bandits', name: 'Split Wheel Camp', x: 440, z: 110 },
    ];
    const world = new VoxelWorld(r.spec.size.x, r.spec.size.y, r.spec.size.z);
    const prefabs = new PrefabRegistry(world);
    const m = generateWorld(world, prefabs, r.spec, undefined, camps);
    expect(m.wilds.map((w) => [w.id, w.kind, w.name])).toEqual([['a', 'wolves', 'Grey Fang Den'], ['b', 'bandits', 'Split Wheel Camp']]);
    expect(prefabs.findByName('Grey Fang Den')).toBeTruthy();
    expect(prefabs.findByName('Split Wheel Camp Palisade')).toBeTruthy();
    expect(prefabs.findByName('Broken Axle Camp Palisade')).toBeFalsy();
    for (const w of m.wilds) {
      expect(findPath(world, w.approach, w.center, { maxExpansions: 400000 }).reachable, w.name).toBe(true);
      expect(m.props.byTag(w.stashTag).length).toBe(1);
    }
    expect(furnishRejects(m.props)).toEqual([]);
    // The towns do not move for it.
    expect(m.settlements[1].places.plaza.arrive).toEqual(town.places.plaza.arrive);
  });
});

// Last: these edit the shared world.
describe('Redstone Gorge and the camps, damaged and mended', () => {
  it('puts every one of their prefabs back after a blast', () => {
    const { world, prefabs, m } = r;
    const wildNames = new Set(m.wilds.flatMap((w) => w.prefabs));
    const sample = prefabs.prefabs.filter((p) => wildNames.has(p.name) || (inRect(layout.bounds, p.min.x, p.min.z) && inRect(layout.bounds, p.max.x, p.max.z) && !p.name.startsWith('Trade Road')));
    expect(sample.length).toBeGreaterThan(80);
    const named = new Set(sample.map((p) => p.name));
    for (const b of buildings()) expect(named.has(b.name), b.name).toBe(true);
    for (const p of sample) {
      let hit: Vec3i | null = null;
      const cx = (p.min.x + p.max.x) >> 1, cz = (p.min.z + p.max.z) >> 1;
      search: for (let rad = 0; rad <= 16; rad++)
        for (let z = Math.max(p.min.z, cz - rad); z <= Math.min(p.max.z, cz + rad); z++)
          for (let x = Math.max(p.min.x, cx - rad); x <= Math.min(p.max.x, cx + rad); x++)
            for (let y = p.max.y; y >= p.min.y; y--)
              if (prefabs.prefabAt(x, y, z) === p && world.getBlock(x, y, z) !== BlockId.Air) {
                hit = { x, y, z };
                break search;
              }
      expect(hit, `${p.name} owns a voxel`).toBeTruthy();
      world.carveSphere(hit!.x, hit!.y, hit!.z, 3);
      expect(prefabs.integrity(p.id), `${p.name} damaged`).toBeLessThan(1);
    }
    prefabs.repairAll();
    for (const p of prefabs.prefabs) expect(prefabs.integrity(p.id), `${p.name} repaired`).toBe(1);
    for (const s of m.settlements) s.nodes.reapplyAll();
    m.props.reset();
    world.restoreBox({ x: 0, y: 0, z: 0 }, { x: world.sizeX - 1, y: world.sizeY - 1, z: world.sizeZ - 1 });
    expect(world.editedChunks()).toEqual([]);
    // And the town is whole: the same doors, still walkable from the square.
    for (const b of buildings().slice(0, 6)) {
      const place = (Object.values(town.places) as RegionPlace[]).find((p) => p.name === b.name);
      if (place?.door) expect(reach(town.places.plaza.arrive, place.door), b.name).toBe(true);
    }
  });
});
