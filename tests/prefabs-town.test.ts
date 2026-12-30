import { describe, expect, it } from 'vitest';
import { findPath, isStandable } from '../src/npc/Pathfinder';
import { BLOCKS, BLOCK_COUNT, BlockId, EMISSIVE, INDESTRUCTIBLE, SOLID } from '../src/voxel/blocks';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { VoxelWorld } from '../src/voxel/VoxelWorld';
import {
  CarveAir, FOOTPRINTS, OUTWARD, PREFAB_LIST, ROTATIONS, Unchanged, canEnter, createOwnership, getPrefab, localToWorld, registerStamp,
  removeStamp, rotatedDims, snapPlacement, socketCells, stampBlueprint, swapBlueprint, worldSocket,
  type PlacedPrefab, type PrefabBlueprint, type PrefabStamp, type Rotation,
} from '../src/voxel/prefabs';
import { TOWN_DEFAULT_ACCESS, TOWN_PREFABS } from '../src/voxel/prefabs/catalog/town';

type Cell = { x: number; y: number; z: number };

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
function mountain(size = 64): VoxelWorld {
  const w = new VoxelWorld(size, 64, size);
  w.fillRaw(0, 1, 0, w.sizeX - 1, 40, w.sizeZ - 1, BlockId.Stone);
  return w;
}

function place(bp: PrefabBlueprint, rotation: Rotation = 0): { world: VoxelWorld; stamp: PrefabStamp } {
  const world = meadow(64);
  return { world, stamp: stampBlueprint(world, bp, { x: 16, y: FLOOR, z: 16 }, rotation) };
}

const town = (id: string): PrefabBlueprint => {
  const p = TOWN_PREFABS.find((q) => q.id === id);
  if (!p) throw new Error(`no town prefab '${id}'`);
  return p;
};
const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);
const solidAt = (w: VoxelWorld, c: Cell) => w.isSolid(c.x, c.y, c.z);
const reaches = (w: VoxelWorld, a: Cell, b: Cell) => findPath(w, a, b, { goalSnap: 0, allowDrop: 1, maxExpansions: 60000 }).reachable;
const spotAt = (p: PlacedPrefab, name: string) => {
  const s = p.blueprint.spots.find((q) => q.name === name)!;
  return localToWorld(p, s.x, s.y, s.z);
};
const count = (bp: PrefabBlueprint, id: BlockId) => bp.grid.cells.reduce((n, c) => n + (c === id ? 1 : 0), 0);

/** id -> footprint, sockets, fewest standable cells a visitor can walk to under the building's own roof. */
const EXPECTED: Record<string, [string, string[], number]> = {
  village_shrine: ['S_SQ', ['S4'], 12],
  lantern_shop: ['S_SQ', ['S4'], 10],
  fisherman_boathouse: ['S_RECT', ['S3', 'E2'], 12],
  peasant_cottage_rect: ['S_RECT', ['S4'], 10],
  apothecary_herb_shop: ['M_SQ', ['S7'], 45],
  silk_tailor_shop: ['M_SQ', ['S7'], 45],
  pawnshop_bank: ['M_RECT', ['S9'], 45],
  village_granary_v2: ['M_SQ', ['S7'], 35],
  bakery_oven_house: ['M_RECT', ['S9'], 40],
  carpenter_lumber_mill: ['M_RECT', ['S9'], 60],
  stable_cart_shed: ['M_RECT', ['S9'], 50],
  village_gatehouse: ['M_RECT', ['N9', 'S9'], 120],
  hot_spring_bathhouse: ['L_SQ', ['S11'], 170],
  grand_two_story_inn: ['L_RECT', ['S13', 'N5'], 220],
};

describe('town prefab catalog', () => {
  it('has the fourteen buildings with their footprints and sockets, all on the surface', () => {
    expect(Object.fromEntries(TOWN_PREFABS.map((p) => [p.id, [p.footprint, p.sockets.map((s) => s.id), EXPECTED[p.id]?.[2]]]))).toEqual(EXPECTED);
    for (const p of TOWN_PREFABS) expect(p.placement).toBe('surface');
  });

  it('never reuses an id or a name of the base catalog', () => {
    const all = [...PREFAB_LIST, ...TOWN_PREFABS];
    expect(new Set(all.map((p) => p.id)).size).toBe(all.length);
    expect(new Set(all.map((p) => p.name)).size).toBe(all.length);
  });

  it('declares only same-footprint swaps, both ways', () => {
    for (const p of TOWN_PREFABS) {
      expect(p.swappableWith).not.toContain(p.id);
      for (const id of p.swappableWith) {
        const q = town(id);
        expect([q.footprint, q.placement]).toEqual([p.footprint, p.placement]);
        expect(q.swappableWith).toContain(p.id);
      }
    }
    expect(town('village_shrine').swappableWith).toEqual(['lantern_shop']);
    expect(town('hot_spring_bathhouse').swappableWith).toEqual([]);
  });

  it('gives every building a default access level', () => {
    expect(Object.keys(TOWN_DEFAULT_ACCESS).sort()).toEqual(TOWN_PREFABS.map((p) => p.id).sort());
    const enter = (id: string, night: boolean) =>
      canEnter(createOwnership({ buildingId: 1, blueprintId: id, ownerId: 1, factionId: 'village', access: TOWN_DEFAULT_ACCESS[id] }), 7, null, night).allowed;
    for (const id of ['grand_two_story_inn', 'hot_spring_bathhouse', 'village_gatehouse', 'village_shrine']) expect([enter(id, false), enter(id, true)]).toEqual([true, true]);
    for (const id of ['pawnshop_bank', 'silk_tailor_shop', 'bakery_oven_house']) expect([enter(id, false), enter(id, true)]).toEqual([true, false]);
    expect(enter('village_granary_v2', false)).toBe(false);
  });

  for (const bp of TOWN_PREFABS) {
    describe(bp.id, () => {
      it('fills its footprint and uses only real, destructible blocks', () => {
        const f = FOOTPRINTS[bp.footprint];
        expect([bp.dims.x, bp.dims.z]).toEqual([f.w, f.d]);
        expect([bp.grid.w, bp.grid.h, bp.grid.d]).toEqual([bp.dims.x, bp.dims.y, bp.dims.z]);
        let solids = 0, carved = 0, lights = 0;
        bp.grid.forEach((_x, _y, _z, c) => {
          if (c === CarveAir) carved++;
          else if (c !== Unchanged) {
            expect(c > 0 && c < BLOCK_COUNT && INDESTRUCTIBLE[c] === 0).toBe(true);
            solids += SOLID[c];
            if (EMISSIVE[c] >= 1) lights++;
          }
        });
        expect(solids).toBeGreaterThan(200);
        expect(carved).toBeGreaterThan(40);
        expect(lights).toBeGreaterThanOrEqual(3);
        // The whole plot has a floor, and no headroom is wasted above the roof.
        for (let z = 0; z < f.d; z++) for (let x = 0; x < f.w; x++) expect(bp.grid.isBlock(x, 0, z), `floor ${x},${z}`).toBe(true);
        let top = 0;
        bp.grid.forEach((x, y, z) => { if (bp.grid.isBlock(x, y, z)) top = Math.max(top, y); });
        expect(bp.dims.y - 1 - top).toBeLessThanOrEqual(1);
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

      it('water stays put: every water voxel is banked by blocks, more water, or the footprint edge', () => {
        const g = bp.grid;
        g.forEach((x, y, z, c) => {
          if (c !== BlockId.Water || y === 0) return;
          expect(g.isBlock(x, y - 1, z), `under water ${x},${y},${z}`).toBe(true);
          if (g.get(x, y - 1, z) === BlockId.Water) return; // a falling spout
          let open = 0;
          for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!g.isBlock(x + dx, y, z + dz)) open++;
          expect(open, `open sides at ${x},${y},${z}`).toBeLessThanOrEqual(1);
        });
      });

      for (const r of ROTATIONS) {
        it(`rotation ${r}: sockets are clear 3x4 openings and lead to every open spot`, () => {
          const { world, stamp } = place(bp, r);
          const dims = rotatedDims(bp.dims, r);
          expect(bp.sockets.length).toBeGreaterThan(0);
          expect(bp.spots.length).toBeGreaterThanOrEqual(2);
          for (const s of bp.sockets) {
            expect([s.width, s.height]).toEqual([3, 4]);
            const cells = socketCells(stamp, s);
            expect(cells).toHaveLength(12);
            const side = worldSocket(stamp, s).side;
            for (const c of cells) {
              expect(world.getBlock(c.x, c.y, c.z), `${s.id} at ${c.x},${c.y},${c.z}`).toBe(BlockId.Air);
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
        const stamp = stampBlueprint(world, bp, { x: 16, y: FLOOR, z: 16 });
        for (const s of bp.sockets) {
          for (const spot of bp.spots.filter((q) => q.access === 'open')) {
            expect(reaches(world, worldSocket(stamp, s).center, spotAt(stamp, spot.name)), `${s.id} -> ${spot.name}`).toBe(true);
          }
        }
      });

      it('keeps each entrance 3 wide and 4 high for three voxels in, steps aside', () => {
        const { stamp } = place(bp);
        for (const s of bp.sockets) for (const depth of [0, 1, 2]) for (const c of socketCells(stamp, s, depth)) {
          const x = c.x - stamp.origin.x, y = c.y - stamp.origin.y, z = c.z - stamp.origin.z;
          if (depth === 2 && y <= 2) continue; // a flight of steps may start here
          expect(bp.grid.isBlock(x, y, z) && SOLID[bp.grid.get(x, y, z)] === 1, `${s.id} depth ${depth} at ${x},${y},${z}`).toBe(false);
        }
      });

      it('has a walkable, lit and furnished interior', () => {
        const { world, stamp } = place(bp);
        const o = stamp.origin, { dims } = bp;
        const covered = (c: Cell) => { for (let y = c.y + 2; y < o.y + dims.y; y++) if (world.isSolid(c.x, y, c.z)) return true; return false; };
        // Flood over the walkable cells from the first socket: one step up or down at a time.
        const start = worldSocket(stamp, bp.sockets[0]).center;
        const seen = new Map<string, Cell>([[`${start.x},${start.y},${start.z}`, start]]);
        const queue = [start];
        while (queue.length) {
          const c = queue.pop()!;
          for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const dy of [0, 1, -1]) {
            const n = { x: c.x + dx, y: c.y + dy, z: c.z + dz }, k = `${n.x},${n.y},${n.z}`;
            if (n.x < o.x || n.z < o.z || n.x >= o.x + dims.x || n.z >= o.z + dims.z || seen.has(k) || !isStandable(world, n.x, n.y, n.z)) continue;
            if (dy === 1 && world.isSolid(c.x, c.y + 2, c.z)) continue;
            if (dy === -1 && world.isSolid(n.x, n.y + 2, n.z)) continue;
            seen.set(k, n);
            queue.push(n);
          }
        }
        const inside = [...seen.values()].filter(covered);
        expect(inside.length).toBeGreaterThanOrEqual(EXPECTED[bp.id][2]);
        // Nobody works in the dark: a light within 7 voxels of every open spot.
        const lights: Cell[] = [];
        for (const [i, id] of stamp.voxels) if (EMISSIVE[id] >= 1) {
          const layer = world.sizeX * world.sizeZ, y = Math.floor(i / layer), rem = i - y * layer;
          lights.push({ x: rem % world.sizeX, y, z: Math.floor(rem / world.sizeX) });
        }
        for (const s of bp.spots) {
          const at = spotAt(stamp, s.name);
          expect(Math.min(...lights.map((l) => Math.hypot(l.x - at.x, l.y - at.y, l.z - at.z))), `${s.name} lit`).toBeLessThanOrEqual(7);
        }
      });
    });
  }
});

describe('town snapPlacement', () => {
  /** Snap b onto a, stamp both, and check the joint voxel by voxel. */
  function joint(world: VoxelWorld, a: PrefabStamp, aSocket: string, bBp: PrefabBlueprint, bSocket: string): PrefabStamp {
    const snap = snapPlacement(a, aSocket, bBp, bSocket);
    expect([snap.originX, snap.originY, snap.originZ]).toEqual([snap.origin.x, snap.origin.y, snap.origin.z]);
    const b = stampBlueprint(world, bBp, snap.origin, snap.rotation);
    const sa = worldSocket(a, aSocket), sb = worldSocket(b, bSocket);
    const out = OUTWARD[sa.side];
    expect(OUTWARD[sb.side]).toEqual({ x: -out.x + 0, z: -out.z + 0 });
    const key = (c: Cell) => `${c.x},${c.y},${c.z}`;
    expect(new Set(socketCells(b, bSocket).map(key))).toEqual(new Set(socketCells(a, aSocket, -1).map(key)));
    // Two deep on either side the passage is clear and walkable.
    for (const depth of [0, 1]) {
      for (const [p, s] of [[a, aSocket], [b, bSocket]] as const) {
        const cells = socketCells(p, s, depth);
        for (const c of cells) expect(solidAt(world, c), `${p.blueprint.id} ${s} depth ${depth} ${key(c)}`).toBe(false);
        for (const c of cells.slice(0, 3)) expect(isStandable(world, c.x, c.y, c.z), `${p.blueprint.id} ${s} depth ${depth} ${key(c)}`).toBe(true);
      }
    }
    // Neither building overwrote any part of the other.
    for (const i of a.voxels.keys()) expect(b.voxels.has(i)).toBe(false);
    for (const i of a.carved) expect(b.voxels.has(i)).toBe(false);
    for (const i of b.carved) expect(a.voxels.has(i)).toBe(false);
    for (const p of [a, b]) for (const [i, id] of p.voxels) expect(world.getBlockByIndex(i)).toBe(id);
    return b;
  }

  for (const bp of TOWN_PREFABS) {
    it(`${bp.id}: every socket meets the gatehouse, however the gatehouse is turned`, () => {
      const gate = town('village_gatehouse');
      for (const rotation of ROTATIONS) {
        for (const s of bp.sockets) {
          const world = meadow(112);
          const anchor = stampBlueprint(world, gate, { x: 40, y: FLOOR, z: 40 }, rotation);
          const house = joint(world, anchor, 'S9', bp, s.id);
          for (const spot of bp.spots.filter((q) => q.access === 'open')) {
            expect(reaches(world, spotAt(anchor, 'gateway'), spotAt(house, spot.name)), spot.name).toBe(true);
          }
        }
      }
    });
  }

  it('joins the base catalog too: palace, teahouse and market', () => {
    for (const [id, s] of [['palace_hall_wing', 'E11'], ['courtyard_teahouse', 'N7'], ['market_stall_row', 'S5']]) {
      const base = getPrefab(id);
      for (const bp of TOWN_PREFABS) for (const t of bp.sockets) {
        const world = meadow(112);
        const anchor = stampBlueprint(world, base, { x: 38, y: FLOOR, z: 38 });
        joint(world, anchor, s, bp, t.id);
      }
    }
  });
});

describe('town stamping and the prefab registry', () => {
  it('is fully destructible and the hammer puts back exactly the building', () => {
    for (const bp of TOWN_PREFABS) {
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

  it('swaps buildings on one plot and clears it again', () => {
    for (const bp of TOWN_PREFABS) for (const id of bp.swappableWith) {
      const world = meadow(64), before = world.snapshot();
      const registry = new PrefabRegistry(world);
      const first = stampBlueprint(world, bp, { x: 16, y: FLOOR, z: 16 }, 3);
      registerStamp(registry, world, first);
      const second = swapBlueprint(world, first, town(id), registry);
      const direct = meadow(64);
      stampBlueprint(direct, town(id), { x: 16, y: FLOOR, z: 16 }, 3);
      expect(sameBytes(world.snapshot(), direct.snapshot())).toBe(true);
      expect(registry.totalMissing()).toBe(0);
      removeStamp(world, second, registry);
      expect(sameBytes(world.snapshot(), before)).toBe(true);
      registry.dispose();
    }
  });
});

describe('town set pieces', () => {
  it('moneyhouse: the vault opens only through its iron door, or a hole in the wall', () => {
    const bp = town('pawnshop_bank');
    const door = bp.fixtures.find((f) => f.name === 'vault-door')!;
    const breakIns: ((w: VoxelWorld, s: PrefabStamp) => void)[] = [
      (w, s) => {
        for (let y = door.min.y; y <= door.max.y; y++) for (let x = door.min.x; x <= door.max.x; x++) {
          const c = localToWorld(s, x, y, door.min.z);
          w.setBlock(c.x, c.y, c.z, BlockId.Air);
        }
      },
      (w, s) => {
        const c = localToWorld(s, 9, 2, 1);
        w.carveSphere(c.x + 0.5, c.y + 0.5, c.z + 0.5, 3);
      },
    ];
    for (const breakIn of breakIns) {
      const { world, stamp } = place(bp);
      const vault = spotAt(stamp, 'vault'), street = { x: 13, y: FLOOR, z: 40 };
      expect(reaches(world, street, vault)).toBe(false);
      breakIn(world, stamp);
      expect(findPath(world, street, vault, { goalSnap: 0 }).reachable).toBe(true);
    }
  });

  it('gatehouse: you can walk straight through, and guards can reach the walk over the arch', () => {
    const bp = town('village_gatehouse');
    const { world, stamp } = place(bp);
    const n = worldSocket(stamp, 'N9').center, s = worldSocket(stamp, 'S9').center;
    const through = findPath(world, n, s, { goalSnap: 0 });
    expect(through.reachable).toBe(true);
    expect(through.cells).toHaveLength(13); // dead straight
    const walk = spotAt(stamp, 'guard walk');
    expect(walk.y - stamp.origin.y).toBeGreaterThanOrEqual(7);
    expect(reaches(world, s, walk)).toBe(true);
  });

  it('bathhouse: indoor and open-air pools lie over glowing beds', () => {
    const bp = town('hot_spring_bathhouse');
    for (const name of ['great pool', 'open-air spring']) {
      const s = bp.spots.find((q) => q.name === name)!;
      expect(bp.grid.get(s.x, s.y, s.z)).toBe(BlockId.Water);
    }
    expect(count(bp, BlockId.Water)).toBeGreaterThan(60);
    expect(count(bp, BlockId.SpiritCrystal)).toBeGreaterThan(15);
  });

  it('inn: three guest rooms and a balcony upstairs, each with its own bed', () => {
    const bp = town('grand_two_story_inn');
    const rooms = bp.spots.filter((s) => s.name.startsWith('guest room'));
    expect(rooms).toHaveLength(3);
    for (const s of [...rooms, bp.spots.find((q) => q.name === 'balcony')!]) expect(s.y).toBeGreaterThan(5);
    for (const s of rooms) {
      let bed = 0;
      for (let x = s.x - 2; x <= s.x; x++) for (let z = 2; z <= 4; z++) if (bp.grid.get(x, s.y, z) !== CarveAir) bed++;
      expect(bed, s.name).toBeGreaterThanOrEqual(4);
    }
  });

  it('stable: the merchant cart stands in its bay on two wheels', () => {
    const { grid } = town('stable_cart_shed');
    for (const x of [11, 15]) {
      expect(grid.get(x, 2, 8)).toBe(BlockId.GoldTrim);
      for (const [y, z] of [[1, 8], [3, 8], [2, 7], [2, 9]]) expect(grid.get(x, y, z)).toBe(BlockId.WoodDark);
    }
  });

  it('bakery: the fire glows through the oven mouth into the shop', () => {
    const bp = town('bakery_oven_house');
    const { world, stamp } = place(bp);
    const baker = spotAt(stamp, 'oven'), fire = localToWorld(stamp, 6, 2, 5);
    expect(world.getBlock(fire.x, fire.y, fire.z)).toBe(BlockId.OvenGlow);
    expect(world.lineOfSight(baker.x + 0.5, baker.y + 1.5, baker.z + 0.5, fire.x + 1.05, fire.y + 0.5, fire.z + 0.5)).toBe(true);
    expect(count(bp, BlockId.OvenGlow)).toBeGreaterThanOrEqual(8);
  });
});

describe('module purity', () => {
  it('never pulls in three.js, the DOM or an unseeded random', () => {
    const raw = import.meta.glob('../src/voxel/prefabs/catalog/town/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(raw).length).toBeGreaterThanOrEqual(15);
    for (const [file, src] of Object.entries(raw)) {
      expect(/from ['"]three|\bdocument\.|\bwindow\.|Math\.random|Date\.now/.test(src), file).toBe(false);
      expect(/import (?!type)[^;]*(TownGenerator|types')/.test(src), file).toBe(false);
    }
  });
});
