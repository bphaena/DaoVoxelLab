import { describe, expect, it } from 'vitest';
import { findPath, isStandable } from '../src/npc/Pathfinder';
import { BLOCKS, BLOCK_COUNT, BlockId, EMISSIVE, SOLID } from '../src/voxel/blocks';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { VoxelWorld } from '../src/voxel/VoxelWorld';
import {
  CarveAir, FOOTPRINTS, OUTWARD, ROTATIONS, Unchanged, createOwnership, getPrefab, localToWorld, registerStamp, removeStamp, rotatedDims,
  snapPlacement, socketCells, stampBlueprint, worldSocket, type PlacedPrefab, type PrefabBlueprint, type PrefabStamp, type Rotation,
} from '../src/voxel/prefabs';
import { SECT_DEFAULT_ACCESS, SECT_PREFABS } from '../src/voxel/prefabs/catalog/sects';

type Cell = { x: number; y: number; z: number };
const FLOOR = 9;

/** Flat grass, top at y = 8. */
function meadow(size = 64): VoxelWorld {
  const w = new VoxelWorld(size, 64, size);
  w.fill(0, 1, 0, size - 1, 7, size - 1, BlockId.Dirt);
  w.fill(0, 8, 0, size - 1, 8, size - 1, BlockId.Grass);
  return w;
}

/** Nothing but rock up to y = 45. */
function mountain(size = 64): VoxelWorld {
  const w = new VoxelWorld(size, 64, size);
  w.fillRaw(0, 1, 0, w.sizeX - 1, 45, w.sizeZ - 1, BlockId.Stone);
  return w;
}

const sect = (id: string): PrefabBlueprint => {
  const p = SECT_PREFABS.find((q) => q.id === id);
  if (!p) throw new Error(`no sect prefab '${id}'`);
  return p;
};
const terrain = (bp: PrefabBlueprint, size = 64) => (bp.placement === 'underground' ? mountain(size) : meadow(size));
const place = (bp: PrefabBlueprint, rotation: Rotation = 0) => {
  const world = terrain(bp);
  return { world, stamp: stampBlueprint(world, bp, { x: 16, y: FLOOR, z: 16 }, rotation) };
};
const reaches = (w: VoxelWorld, a: Cell, b: Cell) => findPath(w, a, b, { goalSnap: 0, allowDrop: 1, maxExpansions: 60000 }).reachable;
const spotAt = (p: PlacedPrefab, name: string): Cell => {
  const s = p.blueprint.spots.find((q) => q.name === name);
  if (!s) throw new Error(`${p.blueprint.id} has no spot '${name}'`);
  return localToWorld(p, s.x, s.y, s.z);
};
const key = (c: Cell) => `${c.x},${c.y},${c.z}`;
/** What gameplay does when someone unlocks a gate: its voxels go away. */
const openFixture = (w: VoxelWorld, s: PrefabStamp, name: string): void => {
  const f = s.blueprint.fixtures.find((q) => q.name === name);
  if (!f) throw new Error(`${s.blueprint.id} has no fixture '${name}'`);
  for (let y = f.min.y; y <= f.max.y; y++)
    for (let z = f.min.z; z <= f.max.z; z++)
      for (let x = f.min.x; x <= f.max.x; x++) {
        const c = localToWorld(s, x, y, z);
        w.setBlock(c.x, c.y, c.z, BlockId.Air);
      }
};

/** id -> footprint, placement, sockets */
const EXPECTED: Record<string, [string, string, string[]]> = {
  palace_corridor_link: ['S_RECT', 'surface', ['E3', 'N5', 'S5', 'W3']],
  underground_secret_passage: ['S_RECT', 'underground', ['E3', 'W3']],
  bell_drum_tower: ['S_SQ', 'surface', ['S4']],
  bandit_loot_warehouse: ['S_RECT', 'surface', ['S5']],
  alchemy_furnace_pavilion: ['M_SQ', 'surface', ['S7']],
  sutra_library_tower: ['M_SQ', 'surface', ['S7']],
  princess_garden_pavilion: ['M_SQ', 'surface', ['S7']],
  underground_cellblock: ['M_RECT', 'underground', ['E6', 'W6']],
  underground_dark_mage_lab: ['M_SQ', 'underground', ['N7', 'S7']],
  ruined_ancient_pagoda: ['M_SQ', 'surface', ['S7']],
  cultist_ritual_temple: ['M_RECT', 'surface', ['S9']],
  magistrate_courtroom_yamen: ['L_RECT', 'surface', ['S13']],
  sword_testing_arena: ['L_SQ', 'surface', ['N11', 'S11']],
  noble_banquet_hall: ['L_RECT', 'surface', ['E8', 'N13', 'S13', 'W8']],
};

/** Behind which fixture each `locked` spot is shut. */
const KEYS: Record<string, Record<string, string>> = {
  bandit_loot_warehouse: { 'loot aisle': 'front-door', strongbox: 'front-door' },
  underground_cellblock: { 'prisoner 1': 'cell-gate-1', 'prisoner 2': 'cell-gate-2', 'prisoner 3': 'cell-gate-3', 'prisoner 4': 'cell-gate-4' },
  underground_dark_mage_lab: { 'test subject 1': 'cage-door-1', 'test subject 2': 'cage-door-2' },
};

describe('sect pack', () => {
  it('has the fourteen prefabs with their footprints, placements and sockets', () => {
    expect(Object.fromEntries(SECT_PREFABS.map((p) => [p.id, [p.footprint, p.placement, p.sockets.map((s) => s.id).sort()]]))).toEqual(EXPECTED);
  });

  it('gives every prefab a default access level that ownership accepts', () => {
    expect(Object.keys(SECT_DEFAULT_ACCESS).sort()).toEqual(SECT_PREFABS.map((p) => p.id).sort());
    for (const p of SECT_PREFABS) {
      expect(createOwnership({ buildingId: 1, blueprintId: p.id, access: SECT_DEFAULT_ACCESS[p.id] }).access).toBe(SECT_DEFAULT_ACCESS[p.id]);
    }
  });

  it('never reuses a core catalog id and lists only fitting swaps, both ways', () => {
    for (const p of SECT_PREFABS) {
      expect(() => getPrefab(p.id)).toThrow(/unknown prefab/);
      for (const id of p.swappableWith) {
        const q = sect(id);
        expect([q.footprint, q.placement]).toEqual([p.footprint, p.placement]);
        expect(q.swappableWith).toContain(p.id);
      }
    }
    expect(sect('noble_banquet_hall').swappableWith).toEqual(['magistrate_courtroom_yamen']);
  });

  for (const bp of SECT_PREFABS) {
    describe(bp.id, () => {
      it('fills its footprint exactly and uses only real blocks', () => {
        const f = FOOTPRINTS[bp.footprint];
        expect([bp.dims.x, bp.dims.z]).toEqual([f.w, f.d]);
        expect([bp.grid.w, bp.grid.h, bp.grid.d]).toEqual([bp.dims.x, bp.dims.y, bp.dims.z]);
        let solids = 0, carved = 0, lights = 0, top = 0;
        bp.grid.forEach((_x, y, _z, c) => {
          if (c === CarveAir) carved++;
          else if (c !== Unchanged) {
            expect(c > 0 && c < BLOCK_COUNT && c !== BlockId.Bedrock).toBe(true);
            solids += SOLID[c];
            if (EMISSIVE[c] >= 1) lights++;
            top = Math.max(top, y);
          }
        });
        expect(solids).toBeGreaterThan(200);
        expect(carved).toBeGreaterThan(40);
        expect(lights).toBeGreaterThanOrEqual(4);
        // The declared height is honest: no more than two empty layers on top.
        expect(bp.dims.y - 1 - top).toBeLessThanOrEqual(2);
        // Something solid underfoot everywhere (ponds aside): no holes in the plot.
        for (let z = 0; z < f.d; z++) for (let x = 0; x < f.w; x++) expect(bp.grid.isBlock(x, 0, z), `floor ${x},${z}`).toBe(true);
        const { wood, stone, iron } = bp.materialCost;
        for (const n of [wood, stone, iron]) expect(Number.isInteger(n) && n >= 0).toBe(true);
        expect(wood + stone).toBeGreaterThan(10);
      });

      it('has no floating voxels: every block hangs together, face to face, down to the floor', () => {
        const g = bp.grid;
        const seen = new Set<number>();
        const stack: [number, number, number][] = [];
        const push = (x: number, y: number, z: number) => {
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
        expect(floating.slice(0, 40)).toEqual([]);
      });

      for (const r of ROTATIONS) {
        it(`rotation ${r}: every voxel lands in the turned footprint, sockets are clear 3x4 openings that lead to every open spot`, () => {
          const { world, stamp } = place(bp, r);
          const dims = rotatedDims(bp.dims, r);
          expect(stamp.min.x >= stamp.origin.x && stamp.max.x < stamp.origin.x + dims.x).toBe(true);
          expect(stamp.min.z >= stamp.origin.z && stamp.max.z < stamp.origin.z + dims.z).toBe(true);
          expect(bp.spots.some((s) => s.access === 'open')).toBe(true);
          for (const s of bp.sockets) {
            expect([s.width, s.height]).toEqual([3, 4]);
            const cells = socketCells(stamp, s);
            expect(new Set(cells.map(key)).size).toBe(12);
            const side = worldSocket(stamp, s).side;
            for (const c of cells) {
              expect(world.getBlock(c.x, c.y, c.z), `${s.id} at ${key(c)}`).toBe(BlockId.Air);
              const lx = c.x - stamp.origin.x, lz = c.z - stamp.origin.z;
              expect({ N: lz === 0, S: lz === dims.z - 1, W: lx === 0, E: lx === dims.x - 1 }[side]).toBe(true);
            }
            for (const c of cells.slice(0, 3)) expect(isStandable(world, c.x, c.y, c.z)).toBe(true);
            const from = worldSocket(stamp, s).center;
            for (const spot of bp.spots) {
              const at = spotAt(stamp, spot.name);
              expect(isStandable(world, at.x, at.y, at.z), `${spot.name} standable`).toBe(true);
              expect(reaches(world, from, at), `${s.id} -> ${spot.name}`).toBe(spot.access === 'open');
              if (spot.access === 'open') expect(reaches(world, at, from), `${spot.name} -> ${s.id}`).toBe(true);
            }
          }
        });
      }

      it('stays walkable when the plot is buried: rooms and approaches are carved, not assumed empty', () => {
        const world = mountain();
        const stamp = stampBlueprint(world, bp, { x: 16, y: FLOOR, z: 16 }, 0);
        for (const s of bp.sockets)
          for (const spot of bp.spots.filter((q) => q.access === 'open'))
            expect(reaches(world, worldSocket(stamp, s).center, spotAt(stamp, spot.name)), `${s.id} -> ${spot.name}`).toBe(true);
      });

      it('shuts locked spots behind a fixture that opens them', () => {
        const locked = bp.spots.filter((s) => s.access === 'locked').map((s) => s.name);
        expect(Object.keys(KEYS[bp.id] ?? {}).sort()).toEqual(locked.sort());
        for (const name of locked) {
          const { world, stamp } = place(bp);
          const from = worldSocket(stamp, bp.sockets[0]).center;
          expect(reaches(world, from, spotAt(stamp, name))).toBe(false);
          openFixture(world, stamp, KEYS[bp.id][name]);
          expect(reaches(world, from, spotAt(stamp, name)), `${name} once opened`).toBe(true);
          expect(reaches(world, spotAt(stamp, name), from)).toBe(true);
        }
      });

      it('fixtures are made of voxels; the hammer restores a blasted building; removal restores the land', () => {
        for (const f of bp.fixtures) {
          let blocks = 0;
          for (let y = f.min.y; y <= f.max.y; y++) for (let z = f.min.z; z <= f.max.z; z++) for (let x = f.min.x; x <= f.max.x; x++) if (bp.grid.isBlock(x, y, z)) blocks++;
          expect(blocks, f.name).toBeGreaterThan(0);
        }
        const world = terrain(bp), before = world.snapshot();
        const stamp = stampBlueprint(world, bp, { x: 16, y: FLOOR, z: 16 }, 1);
        const registry = new PrefabRegistry(world);
        const info = registerStamp(registry, world, stamp);
        expect(info.totalVoxels).toBe(stamp.voxels.size);
        world.carveSphere((stamp.min.x + stamp.max.x) / 2, stamp.origin.y + 3, (stamp.min.z + stamp.max.z) / 2, 7);
        expect(registry.integrity(info.id)).toBeLessThan(1);
        registry.repairAll();
        for (const [i, id] of stamp.voxels) if (world.getBlockByIndex(i) !== id) throw new Error(`voxel ${i} not repaired`);
        for (const i of stamp.carved) if (world.getBlockByIndex(i) !== BlockId.Air) throw new Error('room filled in');
        registry.dispose();
        const plain = stampBlueprint(terrain(bp), bp, { x: 16, y: FLOOR, z: 16 }, 1);
        const fresh = terrain(bp);
        removeStamp(fresh, stampBlueprint(fresh, bp, plain.origin, 1));
        expect(fresh.snapshot().every((v, i) => v === before[i])).toBe(true);
      });
    });
  }
});

describe('underground carving', () => {
  for (const bp of SECT_PREFABS.filter((p) => p.placement === 'underground')) {
    for (const r of ROTATIONS) {
      it(`${bp.id}, rotation ${r}: hollows solid rock into a lit, sealed room and leaves the rock around it alone`, () => {
        const world = mountain();
        const before = world.snapshot();
        const stamp = stampBlueprint(world, bp, { x: 16, y: 10, z: 16 }, r);
        expect(stamp.mode).toBe('underground');
        expect(stamp.carved.length).toBeGreaterThan(150);
        for (const i of stamp.carved) expect([before[i], world.getBlockByIndex(i)]).toEqual([BlockId.Stone, BlockId.Air]);
        let lights = 0;
        for (const id of stamp.voxels.values()) if (EMISSIVE[id] >= 1) lights++;
        expect(lights).toBeGreaterThanOrEqual(4);
        const after = world.snapshot();
        for (let i = 0; i < before.length; i++) if (!stamp.previous.has(i) && after[i] !== before[i]) throw new Error(`rock ${i} disturbed`);
        // No void touches bare mountain except straight out through a socket.
        const mouths = new Set(bp.sockets.flatMap((s) => socketCells(stamp, s, -1).map((c) => world.index(c.x, c.y, c.z))));
        const steps = [1, -1, world.sizeX, -world.sizeX, world.sizeX * world.sizeZ, -world.sizeX * world.sizeZ];
        const inside = new Set(stamp.carved);
        const bare: number[] = [];
        for (const i of stamp.carved) for (const d of steps) if (!inside.has(i + d) && !stamp.voxels.has(i + d) && !mouths.has(i + d)) bare.push(i + d);
        expect(bare).toEqual([]);
        // Every carved doorway really is cut out of rock.
        for (const s of bp.sockets) for (const c of socketCells(stamp, s)) expect(before[world.index(c.x, c.y, c.z)]).toBe(BlockId.Stone);
      });
    }
    it(`${bp.id}: refuses to be stamped on the surface`, () => {
      expect(() => stampBlueprint(meadow(), bp, { x: 16, y: FLOOR, z: 16 }, 0, { mode: 'surface' })).toThrow(/underground prefab/);
    });
  }
});

describe('snapPlacement', () => {
  /** Snap b onto a, stamp both, check the joint voxel by voxel. Only the opening itself where a door or steps stand right behind it. */
  function joint(world: VoxelWorld, a: PrefabStamp, aSocket: string, bBp: PrefabBlueprint, bSocket: string): PrefabStamp {
    const snap = snapPlacement(a, aSocket, bBp, bSocket);
    const b = stampBlueprint(world, bBp, snap.origin, snap.rotation);
    const sa = worldSocket(a, aSocket), sb = worldSocket(b, bSocket), out = OUTWARD[sa.side];
    expect(OUTWARD[sb.side]).toEqual({ x: -out.x + 0, z: -out.z + 0 });
    expect(sb.center.y).toBe(sa.center.y);
    expect(new Set(socketCells(b, bSocket).map(key))).toEqual(new Set(socketCells(a, aSocket, -1).map(key)));
    for (const [p, s] of [[a, aSocket], [b, bSocket]] as const) {
      for (const depth of ['bandit_loot_warehouse', 'sect_mountain_gate'].includes(p.blueprint.id) ? [0] : [0, 1]) {
        const cells = socketCells(p, s, depth);
        for (const c of cells) expect(world.isSolid(c.x, c.y, c.z), `${p.blueprint.id} depth ${depth} ${key(c)}`).toBe(false);
        for (const c of cells.slice(0, 3)) expect(isStandable(world, c.x, c.y, c.z)).toBe(true);
      }
    }
    for (const i of a.voxels.keys()) expect(b.voxels.has(i)).toBe(false);
    for (const i of a.carved) expect(b.voxels.has(i)).toBe(false);
    for (const i of b.carved) expect(a.voxels.has(i)).toBe(false);
    return b;
  }
  const firstOpen = (bp: PrefabBlueprint) => bp.spots.find((s) => s.access === 'open')!.name;

  it('joins the corridor link to every socket of every surface prefab in the pack', () => {
    const link = sect('palace_corridor_link');
    for (const bp of SECT_PREFABS.filter((p) => p.placement === 'surface')) {
      for (const s of link.sockets) {
        for (const t of bp.sockets) {
          const world = meadow(80);
          const a = stampBlueprint(world, link, { x: 34, y: FLOOR, z: 34 }, 1);
          const b = joint(world, a, s.id, bp, t.id);
          expect(reaches(world, spotAt(a, 'crossing'), spotAt(b, firstOpen(bp))), `${s.id} -> ${bp.id} ${t.id}`).toBe(true);
        }
      }
    }
  });

  it('builds a palace: core hall, corridor link, banquet hall, on every side of the hall', () => {
    const palace = getPrefab('palace_hall_wing'), link = sect('palace_corridor_link'), feast = sect('noble_banquet_hall');
    for (const s of palace.sockets) {
      for (const t of feast.sockets) {
        const world = meadow(160);
        const hall = stampBlueprint(world, palace, { x: 68, y: FLOOR, z: 68 });
        const walk = joint(world, hall, s.id, link, 'W3');
        const wing = joint(world, walk, 'E3', feast, t.id);
        expect(reaches(world, spotAt(hall, 'audience'), spotAt(wing, 'stage'))).toBe(true);
      }
    }
  });

  it('joins the secret passage to every socket of every underground prefab, old and new', () => {
    const passage = sect('underground_secret_passage');
    const rooms: [PrefabBlueprint, string][] = [
      [sect('underground_cellblock'), 'corridor'], [sect('underground_dark_mage_lab'), 'altar'],
      [getPrefab('underground_crossroads'), 'hub'], [getPrefab('underground_cultivation_vault'), 'focus'], [getPrefab('ascetic_mountain_cave'), 'meditation'],
    ];
    for (const [bp, spot] of rooms) {
      for (const s of passage.sockets) {
        for (const t of bp.sockets) {
          const world = mountain(80);
          const a = stampBlueprint(world, passage, { x: 34, y: 14, z: 34 }, 2);
          const b = joint(world, a, s.id, bp, t.id);
          expect(reaches(world, spotAt(a, 'passage'), spotAt(b, spot)), `${s.id} -> ${bp.id} ${t.id}`).toBe(true);
        }
      }
    }
  });

  it('chains a dungeon: cellblock, passage, crossroads, passage, laboratory', () => {
    const world = mountain(128);
    const cells = stampBlueprint(world, sect('underground_cellblock'), { x: 12, y: 14, z: 50 });
    const p1 = joint(world, cells, 'E6', sect('underground_secret_passage'), 'W3');
    const hub = joint(world, p1, 'E3', getPrefab('underground_crossroads'), 'W4');
    const p2 = joint(world, hub, 'N4', sect('underground_secret_passage'), 'E3');
    const lab = joint(world, p2, 'W3', sect('underground_dark_mage_lab'), 'S7');
    expect(reaches(world, spotAt(cells, 'warden'), spotAt(lab, 'altar'))).toBe(true);
    expect(reaches(world, spotAt(cells, 'prisoner 1'), spotAt(lab, 'altar'))).toBe(false);
  });

  it('puts the arena on the road between the mountain gate and the bell tower', () => {
    const world = meadow(96);
    const arena = stampBlueprint(world, sect('sword_testing_arena'), { x: 36, y: FLOOR, z: 30 });
    const gate = joint(world, arena, 'S11', getPrefab('sect_mountain_gate'), 'N13');
    const tower = joint(world, arena, 'N11', sect('bell_drum_tower'), 'S4');
    expect(reaches(world, spotAt(gate, 'gateway'), spotAt(tower, 'bell loft'))).toBe(true);
  });
});

describe('what each building is for', () => {
  const sees = (w: VoxelWorld, a: Cell, b: Cell) => w.lineOfSight(a.x + 0.5, a.y + 1.55, a.z + 0.5, b.x + 0.5, b.y + 1.5, b.z + 0.5);

  it('the magistrate looks down on accuser, accused and witness', () => {
    const { world, stamp } = place(sect('magistrate_courtroom_yamen'));
    const judge = spotAt(stamp, 'magistrate');
    for (const name of ['accuser', 'accused', 'witness']) {
      expect(judge.y).toBeGreaterThan(spotAt(stamp, name).y);
      expect(sees(world, judge, spotAt(stamp, name)), name).toBe(true);
    }
  });

  it('elders and spectators see the whole duel', () => {
    const { world, stamp } = place(sect('sword_testing_arena'));
    for (const seat of ['elder seat', 'west stand', 'east stand'])
      for (const d of ['duel north', 'duel south']) expect(sees(world, spotAt(stamp, seat), spotAt(stamp, d)), `${seat} -> ${d}`).toBe(true);
  });

  it('the tryst cannot be seen from the gate or over the garden wall', () => {
    const { world, stamp } = place(sect('princess_garden_pavilion'));
    const couple = spotAt(stamp, 'tryst');
    const { x, z } = stamp.origin;
    for (let t = -3; t <= 17; t++)
      for (const c of [{ x: x + t, z: z - 3 }, { x: x + t, z: z + 18 }, { x: x - 3, z: z + t }, { x: x + 18, z: z + t }]) {
        expect(sees(world, { ...c, y: FLOOR }, couple), `street ${c.x},${c.z}`).toBe(false);
      }
  });

  it('the bell hangs clear above head height in an open loft', () => {
    const { grid } = sect('bell_drum_tower');
    expect(grid.get(4, 13, 4)).toBe(CarveAir);
    expect(grid.get(4, 14, 4)).toBe(CarveAir);
    expect(grid.get(3, 15, 3)).toBe(BlockId.GoldTrim);
    for (const z of [1, 7]) expect(grid.isBlock(4, 15, z)).toBe(false);
  });

  it('the dungeon bars are see-through but no body fits', () => {
    const { grid } = sect('underground_cellblock');
    let gaps = 0;
    for (const z of [4, 8]) for (const x0 of [1, 12]) for (let x = x0; x < x0 + 6; x++) for (let y = 1; y <= 4; y++) {
      if (grid.isBlock(x, y, z)) continue;
      gaps++;
      expect(grid.isBlock(x, y - 1, z) && grid.isBlock(x, y + 1, z), `${x},${y},${z}`).toBe(true);
    }
    expect(gaps).toBeGreaterThan(12);
  });

  it('the ruin is open to the sky on its fallen side, and the treasure still glows', () => {
    const { grid, fixtures } = sect('ruined_ancient_pagoda');
    for (let y = 10; y < grid.h; y++) expect(grid.isBlock(12, y, 12)).toBe(false);
    const t = fixtures.find((f) => f.name === 'treasure')!;
    let glow = 0;
    for (let y = t.min.y; y <= t.max.y; y++) for (let x = t.min.x; x <= t.max.x; x++) if (EMISSIVE[grid.get(x, y, t.min.z)] >= 1) glow++;
    expect(glow).toBeGreaterThanOrEqual(2);
  });
});
