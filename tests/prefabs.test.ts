import { describe, expect, it } from 'vitest';
import { findPath, isStandable } from '../src/npc/Pathfinder';
import { BLOCKS, BLOCK_COUNT, BlockId, EMISSIVE, SOLID } from '../src/voxel/blocks';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { VoxelWorld } from '../src/voxel/VoxelWorld';
import {
  BlueprintGrid, CarveAir, DEFAULT_ACCESS, FOOTPRINTS, OUTWARD, PLAYER_ACTOR_ID, PREFAB_LIST, ROTATIONS, SIDES, Unchanged,
  allowGuest, canEnter, createOwnership, defineBlueprint, getPrefab, localToWorld, onOwnerDeath, placementProblem, registerStamp,
  removeStamp, revokeGuest, rotateSocket, rotateXZ, rotatedDims, setHeir, snapPlacement, socket, socketCells, stampBlueprint, surfaceOriginY,
  swapBlueprint, transferOwnership, worldSocket, type FootprintId, type PlacedPrefab, type PrefabBlueprint, type PrefabStamp, type Rotation,
} from '../src/voxel/prefabs';

const GROUND = 8;
const FLOOR = GROUND + 1;

/** Flat meadow, ground top at y = 8 like the town. */
function meadow(size = 96): VoxelWorld {
  const w = new VoxelWorld(size, 64, size);
  w.fill(0, 1, 0, size - 1, GROUND - 1, size - 1, BlockId.Dirt);
  w.fill(0, GROUND, 0, size - 1, GROUND, size - 1, BlockId.Grass);
  return w;
}

/** Nothing but rock up to y = 40. */
function mountain(size = 80): VoxelWorld {
  const w = new VoxelWorld(size, 64, size);
  w.fillRaw(0, 1, 0, w.sizeX - 1, 40, w.sizeZ - 1, BlockId.Stone);
  return w;
}

/** World of rock or meadow with the prefab in the middle, on the terrain it was made for. */
function place(bp: PrefabBlueprint, rotation: Rotation = 0): { world: VoxelWorld; stamp: PrefabStamp } {
  const world = bp.placement === 'underground' ? mountain(64) : meadow(64);
  return { world, stamp: stampBlueprint(world, bp, { x: 16, y: FLOOR, z: 16 }, rotation) };
}

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);
const solidAt = (w: VoxelWorld, c: { x: number; y: number; z: number }) => w.isSolid(c.x, c.y, c.z);
const reaches = (w: VoxelWorld, a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) =>
  findPath(w, a, b, { goalSnap: 0, allowDrop: 1, maxExpansions: 60000 }).reachable;
const spotAt = (p: PlacedPrefab, name: string) => {
  const s = p.blueprint.spots.find((q) => q.name === name)!;
  return localToWorld(p, s.x, s.y, s.z);
};

const EXPECTED: Record<string, [string, string]> = {
  woodland_cabin: ['S_SQ', 'surface'],
  market_stall_row: ['S_RECT', 'surface'],
  bandit_watchtower: ['S_SQ', 'surface'],
  underground_crossroads: ['S_SQ', 'underground'],
  jail_barracks: ['M_RECT', 'surface'],
  smithy_workshop: ['M_SQ', 'surface'],
  courtyard_teahouse: ['M_SQ', 'surface'],
  ascetic_mountain_cave: ['M_RECT', 'underground'],
  underground_cultivation_vault: ['M_SQ', 'underground'],
  sect_mountain_gate: ['L_RECT', 'surface'],
  palace_hall_wing: ['L_SQ', 'surface'],
  noble_riverside_manor: ['L_RECT', 'surface'],
};

describe('prefab catalog', () => {
  it('has the twelve prefabs with their footprints and placements', () => {
    expect(Object.fromEntries(PREFAB_LIST.map((p) => [p.id, [p.footprint, p.placement]]))).toEqual(EXPECTED);
  });

  it('declares only same-footprint swaps, both ways, and never mixes surface with underground', () => {
    for (const p of PREFAB_LIST) {
      for (const id of p.swappableWith) {
        const q = getPrefab(id);
        expect(q.footprint).toBe(p.footprint);
        expect(q.placement).toBe(p.placement);
        expect(q.swappableWith).toContain(p.id);
      }
    }
    expect(getPrefab('smithy_workshop').swappableWith).toEqual(['courtyard_teahouse']);
    expect(getPrefab('sect_mountain_gate').swappableWith).toEqual(['noble_riverside_manor']);
  });

  for (const bp of PREFAB_LIST) {
    describe(bp.id, () => {
      it('fills its footprint and uses only real blocks', () => {
        const f = FOOTPRINTS[bp.footprint];
        expect([bp.dims.x, bp.dims.z]).toEqual([f.w, f.d]);
        expect([bp.grid.w, bp.grid.h, bp.grid.d]).toEqual([bp.dims.x, bp.dims.y, bp.dims.z]);
        let solids = 0, carved = 0, lights = 0;
        bp.grid.forEach((_x, _y, _z, c) => {
          if (c === CarveAir) carved++;
          else if (c !== Unchanged) {
            expect(c > 0 && c < BLOCK_COUNT && c !== BlockId.Bedrock).toBe(true);
            solids += SOLID[c];
            if (EMISSIVE[c] >= 1) lights++;
          }
        });
        expect(solids).toBeGreaterThan(200);
        expect(carved).toBeGreaterThan(40);
        expect(lights).toBeGreaterThanOrEqual(3);
      });

      it('has a sane bill of materials', () => {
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
        it(`rotation ${r}: sockets are clear 3x4 openings and lead to every open spot`, () => {
          const { world, stamp } = place(bp, r);
          const dims = rotatedDims(bp.dims, r);
          expect(bp.sockets.length).toBeGreaterThan(0);
          for (const s of bp.sockets) {
            expect([s.width, s.height]).toEqual([3, 4]);
            const cells = socketCells(stamp, s);
            expect(cells).toHaveLength(12);
            const side = worldSocket(stamp, s).side;
            for (const c of cells) {
              expect(world.getBlock(c.x, c.y, c.z), `${s.id} at ${c.x},${c.y},${c.z}`).toBe(BlockId.Air);
              // The opening sits exactly on the edge of the rotated footprint.
              const lx = c.x - stamp.origin.x, lz = c.z - stamp.origin.z;
              expect({ N: lz === 0, S: lz === dims.z - 1, W: lx === 0, E: lx === dims.x - 1 }[side]).toBe(true);
            }
            // Solid sill under all three columns.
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
        const world = mountain(64);
        const mode = bp.placement === 'underground' ? 'underground' : 'surface';
        const stamp = stampBlueprint(world, bp, { x: 16, y: FLOOR, z: 16 }, 0, { mode });
        for (const s of bp.sockets) {
          for (const spot of bp.spots.filter((q) => q.access === 'open')) {
            expect(reaches(world, worldSocket(stamp, s).center, spotAt(stamp, spot.name)), `${s.id} -> ${spot.name}`).toBe(true);
          }
        }
      });
    });
  }

  it('refuses writes outside the footprint and unknown blocks', () => {
    const g = new BlueprintGrid(9, 5, 9);
    expect(() => g.set(9, 0, 0, BlockId.Stone)).toThrow(/leaves/);
    expect(() => g.set(0, 5, 0, BlockId.Stone)).toThrow(/leaves/);
    expect(() => g.set(0, 0, 0, BLOCK_COUNT)).toThrow(/unknown block/);
    g.set(1, 1, 1, BlockId.Air);
    expect(g.get(1, 1, 1)).toBe(CarveAir);
    expect(g.get(-1, 0, 0)).toBe(Unchanged);
  });

  it('refuses a blueprint whose socket is walled up', () => {
    expect(() =>
      defineBlueprint({
        id: 'broken', name: 'Broken', footprint: 'S_SQ', height: 6, placement: 'surface', category: 'home',
        sockets: [{ id: 'S4', side: 'S', offset: 4, y: 1, width: 3, height: 4, kind: 'door' }],
        build: (b) => b.fill(0, 0, 0, 8, 5, 8, BlockId.Stone),
      }),
    ).toThrow(/blocked/);
  });
});

describe('footprints', () => {
  it('lists the eight plot sizes, small to extra large, every extent odd so each side has a middle voxel', () => {
    expect(Object.fromEntries(Object.entries(FOOTPRINTS).map(([id, f]) => [id, [f.w, f.d]]))).toEqual({
      S_SQ: [9, 9], S_RECT: [11, 7], M_SQ: [15, 15], M_RECT: [19, 13], L_SQ: [23, 23], L_RECT: [27, 17], XL_SQ: [31, 31], XL_RECT: [35, 23],
    });
    for (const [id, f] of Object.entries(FOOTPRINTS)) {
      expect(f.id).toBe(id);
      expect([f.w % 2, f.d % 2], id).toEqual([1, 1]);
      // A 3-wide socket on the middle voxel leaves the same wall on both sides of it.
      for (const side of [f.w, f.d]) expect(side - 1 - ((side - 1) / 2 + 1)).toBe((side - 1) / 2 - 1);
    }
    // Each size class is a bigger plot than the one before it, in both shapes.
    for (const shape of ['SQ', 'RECT']) {
      const sizes = ['S', 'M', 'L', 'XL'].map((c) => FOOTPRINTS[`${c}_${shape}` as FootprintId]);
      for (let i = 1; i < sizes.length; i++) {
        expect(sizes[i].w).toBeGreaterThan(sizes[i - 1].w);
        expect(sizes[i].d).toBeGreaterThan(sizes[i - 1].d);
      }
    }
  });

  /** A bare great hall: one room, six clear voxels under the ceiling, a standard door in the middle of each long side. */
  const greatHall = (footprint: FootprintId): PrefabBlueprint => {
    const { w, d } = FOOTPRINTS[footprint];
    const mid = (w - 1) / 2;
    const draft = defineBlueprint({
      id: `test_hall_${footprint}`, name: 'Test Hall', footprint, height: 8, placement: 'surface', category: 'civic',
      sockets: [socket('S', mid), socket('N', mid)],
      build: (b) => {
        b.fill(0, 0, 0, w - 1, 7, d - 1, BlockId.Stone);
        b.fill(1, 1, 1, w - 2, 6, d - 2, BlockId.Air);
        for (const z of [0, d - 1]) b.fill(mid - 1, 1, z, mid + 1, 4, z, BlockId.Air);
        b.spot('middle', mid, 1, (d - 1) / 2);
        b.spot('corner', 1, 1, 1);
      },
    });
    return { ...draft, swappableWith: [] };
  };

  for (const footprint of ['XL_SQ', 'XL_RECT'] as const) {
    it(`${footprint}: a blueprint can be defined on it and stamped at every rotation`, () => {
      const bp = greatHall(footprint);
      const f = FOOTPRINTS[footprint];
      expect([bp.dims.x, bp.dims.z]).toEqual([f.w, f.d]);
      expect(bp.sockets.map((s) => [s.offset, s.width, s.height])).toEqual([[(f.w - 1) / 2, 3, 4], [(f.w - 1) / 2, 3, 4]]);
      for (const r of ROTATIONS) {
        const world = meadow(96);
        const stamp = stampBlueprint(world, bp, { x: 20, y: FLOOR, z: 20 }, r);
        const dims = rotatedDims(bp.dims, r);
        expect([stamp.max.x - stamp.min.x + 1, stamp.max.z - stamp.min.z + 1]).toEqual([dims.x, dims.z]);
        const mid = spotAt(stamp, 'middle');
        // Six clear voxels from the floor to the ceiling.
        for (let h = 0; h < 6; h++) expect(world.getBlock(mid.x, mid.y + h, mid.z)).toBe(BlockId.Air);
        expect(solidAt(world, { x: mid.x, y: mid.y + 6, z: mid.z })).toBe(true);
        for (const s of bp.sockets) {
          const cells = socketCells(stamp, s);
          expect(cells).toHaveLength(12);
          for (const c of cells) expect(world.getBlock(c.x, c.y, c.z)).toBe(BlockId.Air);
          for (const spot of bp.spots) expect(reaches(world, worldSocket(stamp, s).center, spotAt(stamp, spot.name)), `${s.id} -> ${spot.name}`).toBe(true);
        }
      }
    });
  }

  it('keeps an XL plot for XL blueprints: an L hall does not fit it', () => {
    const world = meadow(96);
    const hall = stampBlueprint(world, greatHall('XL_SQ'), { x: 20, y: FLOOR, z: 20 });
    expect(() => swapBlueprint(world, hall, getPrefab('palace_hall_wing'))).toThrow(/does not fit the plot/);
    expect(swapBlueprint(world, hall, greatHall('XL_SQ')).blueprint.footprint).toBe('XL_SQ');
  });
});

describe('rotation', () => {
  it('is clockwise, reversible and keeps every column inside the rotated footprint', () => {
    expect(rotateXZ(4, 0, 9, 7, 1)).toEqual({ x: 6, z: 4 }); // north edge -> east edge
    for (const r of ROTATIONS) {
      const d = rotatedDims({ x: 11, z: 7 }, r);
      const seen = new Set<string>();
      for (let z = 0; z < 7; z++)
        for (let x = 0; x < 11; x++) {
          const p = rotateXZ(x, z, 11, 7, r);
          expect(p.x >= 0 && p.z >= 0 && p.x < d.x && p.z < d.z).toBe(true);
          seen.add(`${p.x},${p.z}`);
          expect(rotateXZ(p.x, p.z, d.x, d.z, ((4 - r) % 4) as Rotation)).toEqual({ x, z });
        }
      expect(seen.size).toBe(77);
    }
  });

  it('turns voxels and sockets together', () => {
    const bp = getPrefab('noble_riverside_manor'); // off-centre back door
    const back = bp.sockets.find((s) => s.side === 'N')!;
    expect([0, 1, 2, 3].map((r) => { const s = rotateSocket(back, bp.dims, r as Rotation); return [s.side, s.offset]; }))
      .toEqual([['N', 6], ['E', 6], ['S', 20], ['W', 20]]);
    for (const r of ROTATIONS) {
      const { world, stamp } = place(bp, r);
      bp.grid.forEach((x, y, z, c) => {
        const p = localToWorld(stamp, x, y, z);
        if (c < CarveAir) expect(world.getBlock(p.x, p.y, p.z)).toBe(c);
        else if (c === CarveAir) expect(world.getBlock(p.x, p.y, p.z)).toBe(BlockId.Air);
      });
    }
  });
});

describe('snapPlacement', () => {
  /** Snap b onto a, stamp both, and check the joint voxel by voxel. */
  function joint(world: VoxelWorld, a: PrefabStamp, aSocket: string, bBp: PrefabBlueprint, bSocket: string): PrefabStamp {
    const snap = snapPlacement(a, aSocket, bBp, bSocket);
    expect([snap.originX, snap.originY, snap.originZ]).toEqual([snap.origin.x, snap.origin.y, snap.origin.z]);
    const b = stampBlueprint(world, bBp, snap.origin, snap.rotation);
    const sa = worldSocket(a, aSocket), sb = worldSocket(b, bSocket);
    const out = OUTWARD[sa.side];
    // Openings face each other and touch: b's cells are a's cells moved one voxel outward.
    expect(OUTWARD[sb.side]).toEqual({ x: -out.x + 0, z: -out.z + 0 });
    const key = (c: { x: number; y: number; z: number }) => `${c.x},${c.y},${c.z}`;
    expect(new Set(socketCells(b, bSocket).map(key))).toEqual(new Set(socketCells(a, aSocket, -1).map(key)));
    // Two deep on either side the passage is clear and walkable.
    for (const depth of [0, 1]) {
      for (const [p, s] of [[a, aSocket], [b, bSocket]] as const) {
        const cells = socketCells(p, s, depth);
        for (const c of cells) expect(solidAt(world, c), `depth ${depth} ${key(c)}`).toBe(false);
        for (const c of cells.slice(0, 3)) expect(isStandable(world, c.x, c.y, c.z)).toBe(true);
      }
    }
    // Neither building overwrote any part of the other.
    for (const i of a.voxels.keys()) expect(b.voxels.has(i)).toBe(false);
    for (const i of a.carved) expect(b.voxels.has(i)).toBe(false);
    for (const i of b.carved) expect(a.voxels.has(i)).toBe(false);
    for (const p of [a, b]) for (const [i, id] of p.voxels) expect(world.getBlockByIndex(i)).toBe(id);
    return b;
  }

  it('joins the palace hall and the teahouse on all four sides', () => {
    const palace = getPrefab('palace_hall_wing'), tea = getPrefab('courtyard_teahouse');
    for (const rotation of ROTATIONS) {
      for (const s of palace.sockets) {
        for (const t of tea.sockets) {
          const world = meadow(80);
          const hall = stampBlueprint(world, palace, { x: 28, y: FLOOR, z: 28 }, rotation);
          const house = joint(world, hall, s.id, tea, t.id);
          expect(reaches(world, spotAt(hall, 'audience'), spotAt(house, 'tea room'))).toBe(true);
        }
      }
    }
  });

  it('joins the crossroads and the vault underground, for every pair of sockets', () => {
    const cross = getPrefab('underground_crossroads'), vault = getPrefab('underground_cultivation_vault');
    for (const s of cross.sockets) {
      for (const t of vault.sockets) {
        const world = mountain();
        const hub = stampBlueprint(world, cross, { x: 36, y: 14, z: 36 }, 1);
        const b = joint(world, hub, s.id, vault, t.id);
        expect(b.origin.y).toBe(14);
        expect(reaches(world, spotAt(hub, 'hub'), spotAt(b, 'focus'))).toBe(true);
      }
    }
  });

  it('chains a labyrinth: vault, hub, vault, hermit cave', () => {
    const world = mountain();
    const hub = stampBlueprint(world, getPrefab('underground_crossroads'), { x: 36, y: 14, z: 36 });
    const east = joint(world, hub, 'E4', getPrefab('underground_cultivation_vault'), 'W7');
    const west = joint(world, hub, 'W4', getPrefab('underground_cultivation_vault'), 'N7');
    const cave = joint(world, hub, 'N4', getPrefab('ascetic_mountain_cave'), 'S9');
    expect(reaches(world, spotAt(cave, 'meditation'), spotAt(east, 'focus'))).toBe(true);
    expect(reaches(world, spotAt(east, 'focus'), spotAt(west, 'focus'))).toBe(true);
  });

  it('names the socket it could not find', () => {
    const { stamp } = place(getPrefab('woodland_cabin'));
    expect(() => snapPlacement(stamp, 'N4', getPrefab('courtyard_teahouse'), 'N7')).toThrow(/no socket 'N4'/);
  });
});

describe('underground stamping', () => {
  for (const bp of PREFAB_LIST.filter((p) => p.placement === 'underground')) {
    it(`${bp.id}: hollows solid rock into a lit, standable room and leaves the rock around it alone`, () => {
      const world = mountain(64);
      const before = world.snapshot();
      const stamp = stampBlueprint(world, bp, { x: 16, y: 10, z: 16 });
      expect(stamp.mode).toBe('underground');
      expect(stamp.carved.length).toBeGreaterThan(200);
      for (const i of stamp.carved) {
        expect(before[i]).toBe(BlockId.Stone);
        expect(world.getBlockByIndex(i)).toBe(BlockId.Air);
      }
      let lights = 0;
      for (const id of stamp.voxels.values()) if (EMISSIVE[id] >= 1) lights++;
      expect(lights).toBeGreaterThanOrEqual(4);
      const after = world.snapshot();
      for (let i = 0; i < before.length; i++) if (!stamp.previous.has(i)) expect(after[i] === before[i]).toBe(true);
      // The room is sealed: no void touches bare mountain except straight out through a socket.
      const mouths = new Set(bp.sockets.flatMap((s) => socketCells(stamp, s, -1).map((c) => world.index(c.x, c.y, c.z))));
      const steps = [1, -1, world.sizeX, -world.sizeX, world.sizeX * world.sizeZ, -world.sizeX * world.sizeZ];
      const inside = new Set(stamp.carved);
      const bare: number[] = [];
      for (const i of stamp.carved) for (const d of steps) if (!inside.has(i + d) && !stamp.voxels.has(i + d) && !mouths.has(i + d)) bare.push(i + d);
      expect(bare).toEqual([]);
    });
  }

  it('refuses the wrong terrain mode and prefabs that do not fit', () => {
    const world = mountain(64);
    const cave = getPrefab('ascetic_mountain_cave'), cabin = getPrefab('woodland_cabin');
    expect(() => stampBlueprint(world, cabin, { x: 4, y: 9, z: 4 }, 0, { mode: 'underground' })).toThrow(/surface prefab/);
    expect(() => stampBlueprint(world, cave, { x: 4, y: 9, z: 4 }, 0, { mode: 'surface' })).toThrow(/underground prefab/);
    const at = (x: number, y: number, z: number, rotation: Rotation = 0) => placementProblem(world, { blueprint: cave, origin: { x, y, z }, rotation });
    expect(at(45, 9, 4)).toBeNull();
    expect(at(46, 9, 4)).toMatch(/outside/);
    expect(at(46, 9, 4, 1)).toBeNull(); // 13 wide once turned
    expect(at(4, 0, 4)).toMatch(/bedrock/);
    expect(at(4, 60, 4)).toMatch(/tall/);
    expect(world.revision).toBe(0);
  });
});

describe('surface stamping and the prefab registry', () => {
  it('carries the foundation down to uneven ground', () => {
    const world = meadow(64);
    world.fill(20, 6, 18, 40, GROUND, 40, BlockId.Air); // a 3-deep hollow under half the plot
    const bp = getPrefab('smithy_workshop');
    const y = surfaceOriginY(world, bp, 16, 16);
    expect(y).toBe(FLOOR);
    const stamp = stampBlueprint(world, bp, { x: 16, y, z: 16 });
    for (let z = 16; z < 31; z++) for (let x = 16; x < 31; x++) for (let h = 5; h <= y; h++) expect(world.isSolid(x, h, z)).toBe(true);
    expect(stamp.min.y).toBe(6);
  });

  it('sites on the ground, not on top of trees', () => {
    const world = meadow(64);
    world.fill(20, FLOOR, 20, 20, 15, 20, BlockId.PineTrunk);
    world.fill(18, 14, 18, 22, 16, 22, BlockId.PineLeaves);
    expect(surfaceOriginY(world, getPrefab('woodland_cabin'), 16, 16)).toBe(FLOOR);
  });

  it('is fully destructible and the hammer puts back exactly the building', () => {
    for (const bp of PREFAB_LIST) {
      const { world, stamp } = place(bp, 1);
      const registry = new PrefabRegistry(world);
      const info = registerStamp(registry, world, stamp);
      expect(info.totalVoxels).toBe(stamp.voxels.size);
      expect(registry.integrity(info.id)).toBe(1);
      const c = { x: (stamp.min.x + stamp.max.x) / 2, y: stamp.origin.y + 3, z: (stamp.min.z + stamp.max.z) / 2 };
      expect(world.carveSphere(c.x, c.y, c.z, 7).length).toBeGreaterThan(20);
      expect(registry.integrity(info.id)).toBeLessThan(1);
      registry.repairAll();
      expect(registry.integrity(info.id)).toBe(1);
      for (const [i, id] of stamp.voxels) if (world.getBlockByIndex(i) !== id) throw new Error(`${bp.id}: voxel ${i} not repaired`);
      for (const i of stamp.carved) if (world.getBlockByIndex(i) !== BlockId.Air) throw new Error(`${bp.id}: room filled in`);
      registry.dispose();
    }
  });

  it('a cave dug into a registered mountain is not "repaired" back into rock', () => {
    const world = mountain(64);
    const registry = new PrefabRegistry(world);
    const rock = registry.register('Massif', { x: 0, y: 1, z: 0 }, { x: 63, y: 40, z: 63 }, 'wild');
    const stamp = stampBlueprint(world, getPrefab('ascetic_mountain_cave'), { x: 16, y: 10, z: 16 });
    const info = registerStamp(registry, world, stamp);
    expect(registry.integrity(rock.id)).toBe(1);
    expect(info.totalVoxels).toBe(stamp.voxels.size);
    expect(registry.repairAll()).toBe(0);
    const at = spotAt(stamp, 'meditation');
    expect(isStandable(world, at.x, at.y, at.z)).toBe(true);
  });

  it('swaps a building on its plot and can clear the plot again', () => {
    const world = meadow(64);
    const before = world.snapshot();
    const registry = new PrefabRegistry(world);
    const smithy = stampBlueprint(world, getPrefab('smithy_workshop'), { x: 16, y: FLOOR, z: 16 }, 3);
    registerStamp(registry, world, smithy);
    const tea = swapBlueprint(world, smithy, getPrefab('courtyard_teahouse'), registry);
    const direct = meadow(64);
    stampBlueprint(direct, getPrefab('courtyard_teahouse'), { x: 16, y: FLOOR, z: 16 }, 3);
    expect(sameBytes(world.snapshot(), direct.snapshot())).toBe(true);
    expect(registry.totalMissing()).toBe(0);
    expect(() => swapBlueprint(world, tea, getPrefab('woodland_cabin'))).toThrow(/does not fit the plot/);
    removeStamp(world, tea, registry);
    expect(sameBytes(world.snapshot(), before)).toBe(true);
  });
});

describe('barracks jail cell', () => {
  it('holds a prisoner until the gate opens or a rocket opens the wall', () => {
    const bp = getPrefab('jail_barracks');
    const breakouts: ((w: VoxelWorld, s: PrefabStamp) => void)[] = [
      // The gaoler opens the gate.
      (w, s) => {
        const gate = bp.fixtures.find((f) => f.name === 'cell-gate')!;
        for (let y = gate.min.y; y <= gate.max.y; y++)
          for (let x = gate.min.x; x <= gate.max.x; x++) {
            const c = localToWorld(s, x, y, gate.min.z);
            w.setBlock(c.x, c.y, c.z, BlockId.Air);
          }
      },
      // A rocket hits the outer wall behind the cell.
      (w, s) => {
        const c = localToWorld(s, 16, 2, 4);
        w.carveSphere(c.x + 0.5, c.y + 0.5, c.z + 0.5, 3);
      },
    ];
    for (const breakout of breakouts) {
      const { world, stamp } = place(bp);
      const cell = spotAt(stamp, 'prisoner');
      const freedom = { x: 12, y: FLOOR, z: 40 };
      expect(isStandable(world, freedom.x, freedom.y, freedom.z)).toBe(true);
      expect(reaches(world, cell, freedom)).toBe(false);
      // The guard in the hall can see the prisoner's head through the bars.
      const hall = spotAt(stamp, 'guard post');
      const seen = [0, 1, 2, 3].some((d) => world.lineOfSight(hall.x + 0.5, hall.y + 1.55, hall.z + 0.5 - d, cell.x + 0.5, cell.y + 1.5, cell.z + 0.5));
      expect(seen).toBe(true);
      breakout(world, stamp);
      expect(findPath(world, cell, freedom, { goalSnap: 0 }).reachable).toBe(true);
    }
  });

  it('is barred with see-through iron that no body fits through', () => {
    const { grid } = getPrefab('jail_barracks');
    let iron = 0, gaps = 0;
    for (let z = 2; z <= 7; z++)
      for (let y = 1; y <= 4; y++) {
        if (grid.get(11, y, z) === BlockId.IronBlock) iron++;
        else {
          gaps++;
          // One voxel high: a 1.8-tall body cannot pass.
          expect(grid.isBlock(11, y - 1, z) && grid.isBlock(11, y + 1, z)).toBe(true);
        }
      }
    expect(iron).toBeGreaterThan(10);
    expect(gaps).toBeGreaterThan(3);
  });
});

describe('ownership', () => {
  const ASCETIC = 40, THIEF = 7, GUARD = 3, INNKEEPER = 1;

  it('gives every catalog prefab a default access level', () => {
    expect(Object.keys(DEFAULT_ACCESS).sort()).toEqual(PREFAB_LIST.map((p) => p.id).sort());
  });

  it('public places are open to anyone, day and night', () => {
    const inn = createOwnership({ buildingId: 1, blueprintId: 'courtyard_teahouse', ownerId: INNKEEPER, factionId: 'village' });
    expect(inn.access).toBe('public');
    for (const night of [false, true]) expect(canEnter(inn, THIEF, null, night)).toMatchObject({ allowed: true, trespassSeverity: 'none' });
  });

  it('homes welcome visitors by day; creeping in at night is a break-in', () => {
    const home = createOwnership({ buildingId: 2, blueprintId: 'woodland_cabin', ownerId: 5, allowedIds: [6], factionId: 'village' });
    expect(canEnter(home, THIEF, null, false).allowed).toBe(true);
    expect(canEnter(home, THIEF, null, true)).toMatchObject({ allowed: false, trespassSeverity: 'major' });
    expect(canEnter(home, GUARD, 'village', true)).toMatchObject({ allowed: false, trespassSeverity: 'minor' });
    for (const resident of [5, 6]) expect(canEnter(home, resident, null, true).allowed).toBe(true);
  });

  it('a noble manor is private: minor trespass by day, major by night, open to its own house', () => {
    const manor = createOwnership({ buildingId: 3, blueprintId: 'noble_riverside_manor', ownerId: 20, factionId: 'house-lin', heirId: 21 });
    expect(canEnter(manor, PLAYER_ACTOR_ID, null, false)).toMatchObject({ allowed: false, trespassSeverity: 'minor' });
    expect(canEnter(manor, PLAYER_ACTOR_ID, 'village', true)).toMatchObject({ allowed: false, trespassSeverity: 'major' });
    expect(canEnter(manor, 22, 'house-lin', true).allowed).toBe(true);
    expect(canEnter(manor, 21, null, true).allowed).toBe(true);
    const invited = allowGuest(manor, PLAYER_ACTOR_ID);
    expect(canEnter(invited, PLAYER_ACTOR_ID, null, true).allowed).toBe(true);
    expect(canEnter(revokeGuest(invited, PLAYER_ACTOR_ID), PLAYER_ACTOR_ID, null, true).allowed).toBe(false);
    expect(canEnter(manor, PLAYER_ACTOR_ID, null, true).reason.length).toBeGreaterThan(5);
  });

  it('the jail is restricted even to villagers without permission', () => {
    const jail = createOwnership({ buildingId: 4, blueprintId: 'jail_barracks', ownerId: null, factionId: 'village', allowedIds: [GUARD] });
    expect(canEnter(jail, GUARD, 'village', true).allowed).toBe(true);
    expect(canEnter(jail, 9, 'village', false)).toMatchObject({ allowed: false, trespassSeverity: 'minor' });
    expect(canEnter(jail, 9, 'village', true).trespassSeverity).toBe('major');
    expect(canEnter(jail, THIEF, null, false).trespassSeverity).toBe('major');
  });

  it("the ascetic's cave passes to the player, his disciple, when he dies", () => {
    let cave = createOwnership({ buildingId: 5, blueprintId: 'ascetic_mountain_cave', ownerId: ASCETIC, day: 2 });
    expect(canEnter(cave, PLAYER_ACTOR_ID, null, true).trespassSeverity).toBe('major');
    cave = setHeir(cave, PLAYER_ACTOR_ID);
    const frozen = JSON.stringify(cave);
    const inherited = onOwnerDeath(cave, 31);
    expect(JSON.stringify(cave)).toBe(frozen); // pure
    expect(inherited).toMatchObject({ ownerId: PLAYER_ACTOR_ID, heirId: null });
    expect(inherited.history).toEqual([
      { day: 2, from: null, to: ASCETIC, reason: 'built' },
      { day: 31, from: ASCETIC, to: PLAYER_ACTOR_ID, reason: 'inherited' },
    ]);
    expect(canEnter(inherited, PLAYER_ACTOR_ID, null, true).allowed).toBe(true);
    expect(canEnter(inherited, THIEF, null, true).allowed).toBe(false);
    expect(JSON.parse(JSON.stringify(inherited))).toEqual(inherited);
  });

  it('without a living heir it falls to the village, or to nobody', () => {
    const base = { buildingId: 6, blueprintId: 'noble_riverside_manor', ownerId: 20 };
    const village = onOwnerDeath(createOwnership({ ...base, factionId: 'village' }), 9);
    expect(village).toMatchObject({ ownerId: null, factionId: 'village' });
    expect(village.history.at(-1)).toEqual({ day: 9, from: 20, to: null, reason: 'abandoned' });
    expect(canEnter(village, 8, 'village', true).allowed).toBe(true);
    expect(canEnter(village, THIEF, 'bandits', true).allowed).toBe(false);

    const orphan = onOwnerDeath(createOwnership({ ...base, heirId: 21 }), 9, (id) => id !== 21);
    expect(orphan).toMatchObject({ ownerId: null, heirId: null });
    expect(canEnter(orphan, THIEF, null, true).allowed).toBe(true);
    expect(onOwnerDeath(orphan, 10)).toBe(orphan);
  });

  it('a sale or seizure is a clean break; a gift keeps the household', () => {
    const home = createOwnership({ buildingId: 7, blueprintId: 'woodland_cabin', ownerId: 5, allowedIds: [6, 8], heirId: 6 });
    const sold = transferOwnership(home, 8, 12, 'bought');
    expect(sold).toMatchObject({ ownerId: 8, allowedIds: [], heirId: null });
    expect(canEnter(sold, 5, null, true).allowed).toBe(false);
    expect(transferOwnership(home, 8, 12, 'gifted')).toMatchObject({ ownerId: 8, allowedIds: [6], heirId: 6 });
    expect(transferOwnership(home, 9, 12, 'seized').history.at(-1)).toEqual({ day: 12, from: 5, to: 9, reason: 'seized' });
  });
});

describe('module purity', () => {
  it('never pulls in three.js, the DOM or an unseeded random', () => {
    const raw = import.meta.glob('../src/voxel/prefabs/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(raw).length).toBeGreaterThanOrEqual(18);
    for (const [file, src] of Object.entries(raw)) {
      expect(/from ['"]three|\bdocument\.|\bwindow\.|Math\.random|Date\.now/.test(src), file).toBe(false);
      // Value imports of modules that load three.js would drag it in too.
      expect(/import (?!type)[^;]*(TownGenerator|types')/.test(src), file).toBe(false);
    }
    expect(SIDES).toEqual(['N', 'E', 'S', 'W']);
  });
});

describe('combined catalog (base + town + sects)', () => {
  it('exposes all 40 blueprints and their default access from one place', async () => {
    const { ALL_PREFABS, ALL_PREFABS_BY_ID, ALL_DEFAULT_ACCESS, TOWN_PREFABS, SECT_PREFABS, getAnyPrefab } = await import('../src/voxel/prefabs');
    expect(ALL_PREFABS).toHaveLength(40);
    expect(ALL_PREFABS).toHaveLength(PREFAB_LIST.length + TOWN_PREFABS.length + SECT_PREFABS.length);
    expect(new Set(ALL_PREFABS.map((p) => p.id)).size).toBe(40);
    expect(ALL_PREFABS_BY_ID.size).toBe(40);
    expect(Object.keys(ALL_DEFAULT_ACCESS).sort()).toEqual(ALL_PREFABS.map((p) => p.id).sort());
    expect(getAnyPrefab('grand_two_story_inn').id).toBe('grand_two_story_inn');
    expect(getAnyPrefab('sword_testing_arena').footprint).toBe(ALL_PREFABS_BY_ID.get('sword_testing_arena')!.footprint);
    expect(() => getAnyPrefab('nope')).toThrow();
    // Swaps are recomputed across packs: symmetric, same footprint, never self.
    for (const p of ALL_PREFABS) {
      expect(p.swappableWith).not.toContain(p.id);
      for (const id of p.swappableWith) {
        const q = getAnyPrefab(id);
        expect(q.footprint).toBe(p.footprint);
        expect(q.swappableWith).toContain(p.id);
      }
    }
    // A base building now sees town/sect buildings that fit its plot.
    const crossPack = ALL_PREFABS.some((p) => PREFAB_LIST.some((b) => b.id === p.id) && p.swappableWith.some((id) => !PREFAB_LIST.some((b) => b.id === id)));
    expect(crossPack).toBe(true);
  });
});
