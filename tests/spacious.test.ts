import { describe, expect, it } from 'vitest';
import { findPath, isStandable } from '../src/npc/Pathfinder';
import { BLOCKS, BLOCK_COUNT, BlockId, EMISSIVE, FOLIAGE, INDESTRUCTIBLE, SOLID } from '../src/voxel/blocks';
import { propProblem } from '../src/voxel/Furnish';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { VoxelWorld } from '../src/voxel/VoxelWorld';
import {
  ALL_PREFABS, CarveAir, FOOTPRINTS, OUTWARD, ROTATIONS, SOCKET_HEIGHT, SOCKET_WIDTH, Unchanged, canEnter, createOwnership, localToWorld,
  registerStamp, rotatedDims, snapPlacement, socketCells, stampBlueprint, worldSocket, type PrefabStamp, type Rotation,
} from '../src/voxel/prefabs';
import { PROPS, getProp } from '../src/voxel/props/catalog';
import { PropField, barrierCells } from '../src/voxel/props/field';
import { propBounds, rotatedFootprint, type Bounds } from '../src/voxel/props/placement';
import {
  CITY_PALETTES, CITY_THEMES, SPACE_RULES, SPACIOUS_DEFAULT_ACCESS, SPACIOUS_PREFABS, applyCityPalette, getSpacious, propSeeds, withCityPalette,
  type SpaciousBlueprint, type SpaciousRoom,
} from '../src/voxel/spacious';

type Cell = { x: number; y: number; z: number };

const GROUND = 8;
const FLOOR = GROUND + 1;
const AT = { x: 16, y: FLOOR, z: 16 };
const EPS = 1e-6;

/** Flat meadow, ground top at y = 8 like the town. */
function meadow(size = 64): VoxelWorld {
  const w = new VoxelWorld(size, 64, size);
  w.fill(0, 1, 0, size - 1, GROUND - 1, size - 1, BlockId.Dirt);
  w.fill(0, GROUND, 0, size - 1, GROUND, size - 1, BlockId.Grass);
  return w;
}

interface Site {
  bp: SpaciousBlueprint;
  world: VoxelWorld;
  stamp: PrefabStamp;
  field: PropField;
}
/** The building on a meadow with its furniture in (or left out). */
function site(bp: SpaciousBlueprint, rotation: Rotation = 0, furnished = true): Site {
  const world = meadow();
  const stamp = stampBlueprint(world, bp, AT, rotation);
  return { bp, world, stamp, field: new PropField(world, furnished ? propSeeds(stamp, bp.propPlacements) : []) };
}

/** Fails with the whole list, which is what you need to fix it. */
const none = (found: readonly string[]): void => expect(found.length, found.slice(0, 40).join(' | ')).toBe(0);
const key = (c: Cell): string => `${c.x},${c.y},${c.z}`;
const reaches = (w: VoxelWorld, a: Cell, b: Cell): boolean => findPath(w, a, b, { goalSnap: 0, allowDrop: 1, maxExpansions: 60000 }).reachable;
const spotCell = (s: Site, name: string): Cell => {
  const p = s.bp.spots.find((q) => q.name === name)!;
  return localToWorld(s.stamp, p.x, p.y, p.z);
};
/** Free voxels above a floor, feet cell included, up to `max`. */
const headroom = (w: VoxelWorld, c: Cell, max = 40): number => {
  let n = 0;
  while (n < max && c.y + n < w.sizeY && !w.isSolid(c.x, c.y + n, c.z)) n++;
  return n;
};
const covered = (s: Site, c: Cell): boolean => headroom(s.world, c) < 40 && c.y + headroom(s.world, c) < s.world.sizeY;
const onPlot = (s: Site, c: Cell): boolean => {
  const o = s.stamp.origin, d = rotatedDims(s.bp.dims, s.stamp.rotation);
  return c.x >= o.x && c.z >= o.z && c.x < o.x + d.x && c.z < o.z + d.z;
};

/**
 * Floors only: cells that belong to a level stretch of at least twelve. Drops counters, sills and
 * low walls somebody could hop onto, and the single steps of a flight.
 */
function floors(cells: ReadonlyMap<string, Cell>): Cell[] {
  const out: Cell[] = [], done = new Set<string>();
  for (const from of cells.values()) {
    if (done.has(key(from))) continue;
    const level = [from];
    done.add(key(from));
    for (const c of level) for (const [dx, dz] of STEPS) {
      const n = { x: c.x + dx, y: c.y, z: c.z + dz };
      if (!cells.has(key(n)) || done.has(key(n))) continue;
      done.add(key(n));
      level.push(n);
    }
    if (level.length >= 12) out.push(...level);
  }
  return out;
}

const STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

/**
 * Every cell of the plot that a line of `abreast` people, each needing `tall` voxels of air, can
 * walk to from the first socket: whenever a cell is crossed, `abreast` cells side by side across
 * the way are free before and after the step.
 */
function walk(s: Site, abreast: number, tall: number): Map<string, Cell> {
  const { world } = s;
  const ok = (x: number, y: number, z: number): boolean => onPlot(s, { x, y, z }) && isStandable(world, x, y, z) && headroom(world, { x, y, z }, tall) >= tall;
  const start = worldSocket(s.stamp, s.bp.sockets[0]).center;
  const seen = new Map<string, Cell>([[key(start), start]]);
  const queue = [start];
  while (queue.length) {
    const c = queue.pop()!;
    for (const [dx, dz] of STEPS) for (const dy of [0, 1, -1]) {
      const n = { x: c.x + dx, y: c.y + dy, z: c.z + dz };
      if (seen.has(key(n))) continue;
      let fits = false;
      for (let first = 1 - abreast; first <= 0 && !fits; first++) {
        fits = true;
        for (let t = first; t < first + abreast && fits; t++) {
          const ox = dz ? t : 0, oz = dx ? t : 0;
          fits = ok(c.x + ox, c.y, c.z + oz) && ok(n.x + ox, n.y, n.z + oz);
          // Climbing needs the air above the lower step, going down the air above the farther one.
          if (fits && dy === 1) fits = !world.isSolid(c.x + ox, c.y + 2, c.z + oz);
          if (fits && dy === -1) fits = !world.isSolid(n.x + ox, n.y + 2, n.z + oz);
        }
      }
      if (!fits) continue;
      seen.set(key(n), n);
      queue.push(n);
    }
  }
  return seen;
}

/** Local coordinates at rotation 0. */
const local = (c: Cell): Cell => ({ x: c.x - AT.x, y: c.y - AT.y, z: c.z - AT.z });
/** A dais or a threshold one step up still belongs to the room it is in. */
const inRoom = (r: SpaciousRoom, c: Cell): boolean => c.x >= r.x0 && c.x <= r.x1 && c.z >= r.z0 && c.z <= r.z1 && (c.y === r.y || c.y === r.y + 1);

const IDS: Record<string, [footprint: string, sockets: string[], rooms: number]> = {
  spacious_courtyard_inn: ['L_RECT', ['S13', 'N22'], 5],
  adventurers_guild_hall: ['L_SQ', ['S11'], 4],
  spacious_dojo_hall: ['L_SQ', ['S11'], 2],
  master_smithy_hall: ['M_RECT', ['S9'], 1],
  grand_bakery_mill: ['M_RECT', ['S9'], 3],
  spacious_teahouse_parlor: ['M_SQ', ['S7'], 1],
  town_guardhouse_prison: ['L_RECT', ['S13'], 6],
  noble_courtyard_residence: ['L_SQ', ['S11'], 2],
  grand_apothecary_hall: ['M_RECT', ['S6', 'S15'], 1],
  city_granary_storehouse: ['M_RECT', ['S9', 'N9'], 1],
  clan_ancestral_hall: ['L_SQ', ['S11', 'E9', 'W9'], 1],
  covered_market_arcade: ['L_RECT', ['W8', 'E8', 'S13', 'N13'], 3],
};

describe('spacious catalog', () => {
  it('has the twelve buildings, on roomy footprints only', () => {
    expect(Object.fromEntries(SPACIOUS_PREFABS.map((p) => [p.id, [p.footprint, p.sockets.map((s) => s.id), p.rooms.length]]))).toEqual(IDS);
    for (const p of SPACIOUS_PREFABS) {
      expect(SPACE_RULES.footprints).toContain(p.footprint);
      expect(p.placement).toBe('surface');
    }
  });

  it('never reuses an id or a name of the forty existing buildings', () => {
    const all = [...ALL_PREFABS, ...SPACIOUS_PREFABS];
    expect(new Set(all.map((p) => p.id)).size).toBe(all.length);
    expect(new Set(all.map((p) => p.name)).size).toBe(all.length);
  });

  it('declares same-footprint swaps, both ways', () => {
    for (const p of SPACIOUS_PREFABS) for (const id of p.swappableWith) {
      expect(getSpacious(id).footprint).toBe(p.footprint);
      expect(getSpacious(id).swappableWith).toContain(p.id);
    }
    expect(getSpacious('covered_market_arcade').swappableWith).toEqual(['spacious_courtyard_inn', 'town_guardhouse_prison']);
  });

  it('gives every building an access default the ownership rules understand', () => {
    expect(Object.keys(SPACIOUS_DEFAULT_ACCESS).sort()).toEqual(SPACIOUS_PREFABS.map((p) => p.id).sort());
    const enter = (id: string, night: boolean): boolean =>
      canEnter(createOwnership({ buildingId: 1, blueprintId: id, ownerId: 1, factionId: 'village', access: SPACIOUS_DEFAULT_ACCESS[id] }), 7, null, night).allowed;
    for (const id of ['spacious_courtyard_inn', 'covered_market_arcade', 'spacious_dojo_hall']) expect([enter(id, false), enter(id, true)]).toEqual([true, true]);
    for (const id of ['grand_bakery_mill', 'master_smithy_hall', 'grand_apothecary_hall']) expect([enter(id, false), enter(id, true)]).toEqual([true, false]);
    for (const id of ['town_guardhouse_prison', 'noble_courtyard_residence']) expect(enter(id, false)).toBe(false);
  });
});

for (const bp of SPACIOUS_PREFABS) {
  describe(bp.id, () => {
    const s = site(bp);
    const bare = site(bp, 0, false);

    // ------------------------------------------------------------------ the hard spatial rules

    it('every doorway is at least 3 wide and 4 high: no gap between walls, inside or on a threshold, is tighter', () => {
      const wall = (x: number, y: number, z: number): boolean => [0, 1, 2].every((h) => bare.world.isSolid(x, y + h, z));
      const narrow: string[] = [], low: string[] = [];
      for (const c of floors(walk(bare, 1, 2))) {
        const at = local(c), l = key(at);
        // Rooms and the cells one step out of them; the space between a porch post and the wall is no doorway.
        if (![[0, 0], ...STEPS].some(([dx, dz]) => bp.rooms.some((r) => inRoom(r, { x: at.x + dx, y: at.y, z: at.z + dz })))) continue;
        if (headroom(bare.world, c) < SOCKET_HEIGHT) low.push(l);
        for (const [dx, dz] of [[1, 0], [0, 1]] as const) {
          // Something you walk through (free before and behind), with walls close on either hand.
          if (!isStandable(bare.world, c.x + dz, c.y, c.z + dx) || !isStandable(bare.world, c.x - dz, c.y, c.z - dx)) continue;
          let width = 1;
          for (const way of [1, -1]) {
            let t = 1;
            while (t <= SOCKET_WIDTH && !wall(c.x + dx * t * way, c.y, c.z + dz * t * way)) t++;
            width += t - 1;
          }
          if (width < SOCKET_WIDTH) narrow.push(`${l} (${width} wide)`);
        }
      }
      none([...narrow, ...low]);
    });

    it('three can walk abreast from the street into every room, furniture and all', () => {
      // Cell doors are barred by props; the rest of the furniture stays where it is.
      const open = site(bp, 0, false);
      new PropField(open.world, propSeeds(open.stamp, bp.propPlacements).filter((p) => !p.tag?.startsWith('jail_')));
      const wide = [...walk(open, SOCKET_WIDTH, SOCKET_HEIGHT).values()].map(local);
      for (const r of bp.rooms) {
        const area = (r.x1 - r.x0 + 1) * (r.z1 - r.z0 + 1);
        expect(wide.filter((c) => inRoom(r, c)).length / area, r.name).toBeGreaterThan(0.25);
      }
    });

    it('every room has a ceiling of 5 or more over all of its floor, halls 6, vaults 9', () => {
      const cells = floors(walk(bare, 1, 2));
      const tight: string[] = [];
      for (const r of bp.rooms) {
        const floor = cells.filter((c) => inRoom(r, local(c)));
        expect(floor.length, `${r.name} floor`).toBeGreaterThanOrEqual(12);
        let peak = 0;
        for (const c of floor) {
          expect(covered(bare, c), `${r.name} has a roof over ${key(local(c))}`).toBe(true);
          const h = headroom(bare.world, c);
          peak = Math.max(peak, h);
          // The stairwell and the threshold are doorways, not ceilings.
          if (h < SPACE_RULES.minCeiling) tight.push(`${r.name} ${key(local(c))}: ${h}`);
        }
        expect(peak, `${r.name} peak`).toBeGreaterThanOrEqual(SPACE_RULES.peak[r.kind]);
      }
      none(tight);
      expect(bp.rooms.some((r) => r.kind !== 'room'), 'has a main room').toBe(true);
    });

    it('declares every room it has: nothing under the roof escapes the ceiling rule', () => {
      const lost = floors(walk(bare, 1, 2)).filter((c) => covered(bare, c)).map(local)
        .filter((c) => !bp.rooms.some((r) => inRoom(r, c)))
        // What is left is thresholds, stairs, porches and overhangs: at least 4 high everywhere.
        .filter((c) => headroom(bare.world, { x: c.x + AT.x, y: c.y + AT.y, z: c.z + AT.z }) < SOCKET_HEIGHT);
      none(lost.map(key));
    });

    it('main rooms are mostly bare floor: no 2 x 2 patch of furniture-free floor is cut off', () => {
      const reached = walk(s, 2, SOCKET_HEIGHT);
      for (const r of bp.rooms.filter((q) => q.kind !== 'room')) {
        const free = [...reached.values()].filter((c) => inRoom(r, local(c))).length;
        expect(free, `${r.name} floor two can walk abreast`).toBeGreaterThanOrEqual(40);
        expect(free / ((r.x1 - r.x0 + 1) * (r.z1 - r.z0 + 1)), `${r.name} openness`).toBeGreaterThanOrEqual(0.5);
      }
    });

    // ------------------------------------------------------------------ furniture

    it('furniture uses real prop ids and stands on the floor, in free air, clear of spots and of each other', () => {
      const known = new Set(PROPS.map((p) => p.id));
      expect(bp.propPlacements.length).toBeGreaterThanOrEqual(3);
      const reserved = new Set(bp.spots.flatMap((q) => [0, 1].map((h) => { const c = localToWorld(bare.stamp, q.x, q.y + h, q.z); return bare.world.index(c.x, c.y, c.z); })));
      const placed: Bounds[] = [];
      for (const seed of propSeeds(bare.stamp, bp.propPlacements)) {
        expect(known.has(seed.propId), seed.propId).toBe(true);
        const def = getProp(seed.propId), box = propBounds(def, seed);
        const at = `${seed.propId} @ ${seed.x - AT.x},${seed.y - AT.y},${seed.z - AT.z}`;
        expect(propProblem(bare.world, seed, def.mount === 'ceiling', reserved, placed), at).toBeNull();
        if (def.mount === 'ceiling') {
          // Lamps hang clear of heads and cameras: five voxels above the floor under them.
          const x = Math.floor((box.min.x + box.max.x) / 2), z = Math.floor((box.min.z + box.max.z) / 2);
          let floor = Math.floor(box.min.y);
          while (!bare.world.isSolid(x, floor - 1, z)) floor--;
          expect(box.min.y - floor, `${at} over the floor`).toBeGreaterThanOrEqual(SPACE_RULES.minCeiling - EPS);
        }
        placed.push(box);
      }
    });

    it('leaves an aisle of 2 or more beside every side of a prop that is not against something', () => {
      const squeezed: string[] = [];
      for (const p of s.field.props) {
        const def = getProp(p.propId), cells = barrierCells(def, p);
        if (def.mount === 'ceiling' || cells.length === 0) continue;
        const y = Math.min(...cells.map((c) => c.y)), feet = cells.filter((c) => c.y === y);
        const taken = new Set(feet.map(key));
        const front = [[0, 1], [-1, 0], [0, -1], [1, 0]][p.rot ?? 0];
        let faces = 0;
        for (const c of feet) for (const [dx, dz] of STEPS) {
          if (taken.has(key({ x: c.x + dx, y, z: c.z + dz }))) continue;
          let gap = 0;
          while (gap < SPACE_RULES.aisle && !s.world.isSolid(c.x + dx * (gap + 1), y, c.z + dz * (gap + 1)) && !s.world.isSolid(c.x + dx * (gap + 1), y + 1, c.z + dz * (gap + 1))) gap++;
          const isFront = dx === front[0] && dz === front[1];
          if (isFront) faces++;
          if (gap < SPACE_RULES.aisle && (gap > 0 || isFront)) squeezed.push(`${p.propId} at ${key(local(c))}: ${gap} free towards ${dx},${dz}${isFront ? ' (front)' : ''}`);
        }
        expect(faces, `${p.propId} has a front`).toBeGreaterThan(0);
      }
      none(squeezed);
    });

    it('keeps two abreast walking up to the front of every prop', () => {
      const reached = walk(s, 2, SOCKET_HEIGHT);
      const cut: string[] = [];
      for (const p of s.field.props) {
        const def = getProp(p.propId), cells = barrierCells(def, p);
        if (def.mount === 'ceiling' || cells.length === 0 || p.tag.startsWith('jail_')) continue;
        const y = Math.min(...cells.map((c) => c.y));
        if (!cells.some((c) => c.y === y && STEPS.some(([dx, dz]) => reached.has(key({ x: c.x + dx, y, z: c.z + dz }))))) cut.push(`${p.propId} ${key(local(cells[0]))}`);
      }
      none(cut);
    });

    // ------------------------------------------------------------------ sockets and spots

    for (const r of ROTATIONS) {
      it(`rotation ${r}: sockets are clear 3x4 openings and lead to every open spot, furnished`, () => {
        const t = site(bp, r), dims = rotatedDims(bp.dims, r);
        expect(bp.spots.length).toBeGreaterThanOrEqual(4);
        for (const q of bp.sockets) {
          expect([q.width, q.height]).toEqual([3, 4]);
          const cells = socketCells(t.stamp, q), side = worldSocket(t.stamp, q).side;
          expect(cells).toHaveLength(12);
          for (const c of cells) {
            expect(t.world.getBlock(c.x, c.y, c.z), `${q.id} at ${key(c)}`).toBe(BlockId.Air);
            const lx = c.x - AT.x, lz = c.z - AT.z;
            expect({ N: lz === 0, S: lz === dims.z - 1, W: lx === 0, E: lx === dims.x - 1 }[side]).toBe(true);
          }
          for (const c of cells.slice(0, 3)) expect(isStandable(t.world, c.x, c.y, c.z)).toBe(true);
          for (const depth of [1, 2]) for (const c of socketCells(t.stamp, q, depth)) {
            if (depth === 2 && c.y <= FLOOR + 1) continue; // a step may start here
            expect(t.world.isSolid(c.x, c.y, c.z), `${q.id} depth ${depth} ${key(c)}`).toBe(false);
          }
          const from = worldSocket(t.stamp, q).center;
          for (const spot of bp.spots) {
            const at = spotCell(t, spot.name);
            expect(isStandable(t.world, at.x, at.y, at.z), `${spot.name} standable`).toBe(true);
            expect(reaches(t.world, from, at), `${q.id} -> ${spot.name}`).toBe(spot.access === 'open');
            if (spot.access === 'open') expect(reaches(t.world, at, from), `${spot.name} -> ${q.id}`).toBe(true);
          }
        }
        // The furniture turned with the building: nothing ended up inside a wall.
        const placed: Bounds[] = [];
        const empty = site(bp, r, false);
        for (const seed of propSeeds(empty.stamp, bp.propPlacements)) {
          expect(propProblem(empty.world, seed, getProp(seed.propId).mount === 'ceiling', new Set(), placed), `${seed.propId} turned ${r}`).toBeNull();
          placed.push(propBounds(getProp(seed.propId), seed));
        }
      });
    }

    it('snaps flush to every other building of the pack that has a matching street side', () => {
      const other = getSpacious('covered_market_arcade');
      for (const a of bp.sockets) for (const b of other.sockets) {
        const world = meadow(128);
        const first = stampBlueprint(world, bp, { x: 48, y: FLOOR, z: 48 });
        const snap = snapPlacement(first, a, other, b);
        const second = stampBlueprint(world, other, snap.origin, snap.rotation);
        const wa = worldSocket(first, a), wb = worldSocket(second, b);
        expect(OUTWARD[wb.side]).toEqual({ x: -OUTWARD[wa.side].x + 0, z: -OUTWARD[wa.side].z + 0 });
        expect(new Set(socketCells(second, b).map(key))).toEqual(new Set(socketCells(first, a, -1).map(key)));
        for (const i of first.voxels.keys()) if (second.voxels.has(i)) throw new Error(`${a.id} / ${b.id}: buildings overlap`);
        expect(reaches(world, wa.center, wb.center), `${a.id} -> ${b.id}`).toBe(true);
      }
    });

    // ------------------------------------------------------------------ voxels

    it('fills its footprint with real, destructible blocks and stays in its glow budget', () => {
      const f = FOOTPRINTS[bp.footprint], g = bp.grid;
      expect([bp.dims.x, bp.dims.y, bp.dims.z]).toEqual([f.w, g.h, f.d]);
      let glow = 0, top = 0;
      g.forEach((x, y, z, c) => {
        if (c === CarveAir || c === Unchanged) return;
        if (!(c > 0 && c < BLOCK_COUNT) || INDESTRUCTIBLE[c] || c === BlockId.Barrier) throw new Error(`block ${c} at ${x},${y},${z}`);
        if (EMISSIVE[c] >= 1) glow++;
        top = Math.max(top, y);
      });
      expect(glow).toBeGreaterThanOrEqual(SPACE_RULES.glow.min);
      expect(glow).toBeLessThanOrEqual(SPACE_RULES.glow.max);
      expect(bp.dims.y - 1).toBe(top);
      for (let z = 0; z < f.d; z++) for (let x = 0; x < f.w; x++) expect(g.isBlock(x, 0, z), `floor ${x},${z}`).toBe(true);
      const { wood, stone, iron } = bp.materialCost;
      for (const n of [wood, stone, iron]) expect(Number.isInteger(n) && n >= 0).toBe(true);
      expect(wood + stone).toBeGreaterThan(50);
    });

    it('has no floating voxels and no loose water', () => {
      const g = bp.grid, seen = new Set<number>(), stack: [number, number, number][] = [];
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
      const floating: string[] = [], leaks: string[] = [];
      g.forEach((x, y, z, c) => {
        if (g.isBlock(x, y, z) && !seen.has(g.index(x, y, z))) floating.push(`${BLOCKS[c].name}@${x},${y},${z}`);
        if (c === BlockId.Water && y > 0) for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, -1, 0]]) if (!g.isBlock(x + dx, y + dy, z + dz)) leaks.push(`${x},${y},${z}`);
      });
      none(floating);
      none(leaks);
    });

    it('no beam pokes out through the roof tiles', () => {
      const g = bp.grid, pokes: string[] = [];
      const tile = (x: number, y: number, z: number): boolean => ([BlockId.RoofSlate, BlockId.RoofRidge, BlockId.Brick] as number[]).includes(g.get(x, y, z));
      for (let z = 0; z < g.d; z++) for (let x = 0; x < g.w; x++) {
        let y = g.h - 1;
        while (y > 0 && !g.isBlock(x, y, z)) y--;
        if (g.get(x, y, z) !== BlockId.WoodDark) continue;
        const beside = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dz]) => tile(x + dx, y, z + dz) || tile(x + dx, y - 1, z + dz));
        if (beside.length >= 2) pokes.push(`${x},${y},${z}`);
      }
      none(pokes);
    });

    it('nobody stands in the dark: a light within 8 voxels of every open spot', () => {
      const lights: Cell[] = [];
      bp.grid.forEach((x, y, z, c) => { if (c < CarveAir && EMISSIVE[c] >= 1) lights.push({ x, y, z }); });
      for (const p of bp.propPlacements) if (getProp(p.propId).emissive) {
        const { w, d } = rotatedFootprint(getProp(p.propId), p.rot);
        lights.push({ x: p.x + (w - 1) / 2, y: p.y, z: p.z + (d - 1) / 2 });
      }
      for (const q of bp.spots) if (q.access === 'open') expect(Math.min(...lights.map((l) => Math.hypot(l.x - q.x, l.y - q.y, l.z - q.z))), q.name).toBeLessThanOrEqual(8);
    });

    it('is repairable: blown open and hammered back voxel for voxel', () => {
      const { world, stamp } = site(bp, 1, false);
      const registry = new PrefabRegistry(world);
      const info = registerStamp(registry, world, stamp);
      expect(world.carveSphere((stamp.min.x + stamp.max.x) / 2, FLOOR + 3, (stamp.min.z + stamp.max.z) / 2, 8).length).toBeGreaterThan(20);
      expect(registry.integrity(info.id)).toBeLessThan(1);
      registry.repairAll();
      for (const [i, id] of stamp.voxels) if (world.getBlockByIndex(i) !== id) throw new Error(`voxel ${i} not repaired`);
      for (const i of stamp.carved) if (world.getBlockByIndex(i) !== BlockId.Air) throw new Error('room filled in');
      registry.dispose();
    });

    for (const theme of CITY_THEMES) {
      it(`repaints for ${theme} without changing its shape`, () => {
        const before = bp.grid.cells.slice(), out = applyCityPalette(bp.grid, theme), remap = CITY_PALETTES[theme];
        expect(bp.grid.cells).toEqual(before);
        expect(out).not.toBe(bp.grid);
        expect([out.w, out.h, out.d]).toEqual([bp.grid.w, bp.grid.h, bp.grid.d]);
        let changed = 0, solid = 0;
        for (let i = 0; i < before.length; i++) {
          const a = before[i], c = out.cells[i];
          if (a >= CarveAir) {
            if (c !== a) throw new Error(`cell ${i}: air became ${c}`);
            continue;
          }
          if (c !== (remap[a as BlockId] ?? a)) throw new Error(`cell ${i}: ${a} -> ${c}`);
          if (SOLID[a] !== SOLID[c] || (EMISSIVE[a] >= 1) !== (EMISSIVE[c] >= 1)) throw new Error(`cell ${i}: ${a} -> ${c} changes its nature`);
          solid++;
          if (a !== c) changed++;
        }
        expect(changed / solid, 'share of voxels repainted').toBeGreaterThan(0.2);
        const painted = withCityPalette(bp, theme);
        expect([painted.id, painted.propPlacements, painted.rooms]).toEqual([bp.id, bp.propPlacements, bp.rooms]);
        const world = meadow();
        expect(() => stampBlueprint(world, painted, AT, 2)).not.toThrow();
      });
    }
  });
}

// ============================================================================ what each brief asked for

/** True when no block or furniture stands in the local box. */
function clearBox(s: Site, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): string[] {
  const hit: string[] = [];
  for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (s.world.isSolid(x + AT.x, y + AT.y, z + AT.z)) hit.push(`${x},${y},${z}`);
  return hit;
}
const props = (id: string, propId: string) => getSpacious(id).propPlacements.filter((p) => p.propId === propId);
const count = (id: string, block: BlockId): number => getSpacious(id).grid.cells.reduce((n, c) => n + (c === block ? 1 : 0), 0);

describe('each building does its job', () => {
  it('inn and teahouse keep a 4 x 4 Mahjong corner with two free voxels all round', () => {
    for (const id of ['spacious_courtyard_inn', 'spacious_teahouse_parlor']) {
      const s = site(getSpacious(id)), f = s.bp.fixtures.find((q) => q.name === 'mahjong corner')!;
      expect([f.max.x - f.min.x + 1, f.max.z - f.min.z + 1]).toEqual([4, 4]);
      expect(clearBox(s, f.min.x - 2, 1, f.min.z - 2, f.max.x + 2, 4, f.max.z + 2), id).toEqual([]);
    }
  });

  it('inn: banquet tables below, three guest rooms with beds above, a balcony two deep', () => {
    expect(props('spacious_courtyard_inn', 'tavern_banquet_table')).toHaveLength(2);
    expect(props('spacious_courtyard_inn', 'carved_bed').every((p) => p.y === 8)).toBe(true);
    expect(props('spacious_courtyard_inn', 'carved_bed')).toHaveLength(3);
    expect(clearBox(site(getSpacious('spacious_courtyard_inn')), 2, 8, 14, 24, 12, 15)).toEqual([]);
  });

  it('guild: a contract board at least 7 x 4 in its alcove, the study above the desk', () => {
    const { grid, rooms } = getSpacious('adventurers_guild_hall');
    let papers = 0;
    for (let y = 2; y <= 5; y++) for (let x = 3; x <= 9; x++) {
      expect(grid.isBlock(x, y, 2) && !grid.isBlock(x, y, 3), `board ${x},${y}`).toBe(true);
      if (grid.get(x, y, 2) !== BlockId.WoodPlank) papers++;
    }
    expect(papers).toBeGreaterThanOrEqual(14);
    expect(rooms.find((r) => r.name === "guildmaster's study")!.y).toBe(8);
  });

  it('dojo: 17 x 17 of bare timber with 7 clear above it, dummies and racks around the edge', () => {
    const s = site(getSpacious('spacious_dojo_hall')), f = s.bp.fixtures.find((q) => q.name === 'sparring ring')!;
    expect([f.max.x - f.min.x + 1, f.max.y - f.min.y + 1, f.max.z - f.min.z + 1]).toEqual([17, 7, 17]);
    expect(clearBox(s, f.min.x, f.min.y, f.min.z, f.max.x, f.max.y, f.max.z)).toEqual([]);
    for (const p of s.field.props) if (getProp(p.propId).mount === 'ceiling') expect(s.field.boundsOf(p.id).min.y - FLOOR - 1).toBeGreaterThanOrEqual(7);
    expect(props('spacious_dojo_hall', 'training_dummy').length).toBeGreaterThanOrEqual(2);
    expect(props('spacious_dojo_hall', 'weapon_rack').length).toBeGreaterThanOrEqual(4);
  });

  it('smithy: two lit furnaces, two anvils, water in the trough, an open front at least 9 wide', () => {
    const s = site(getSpacious('master_smithy_hall'));
    for (const x of [4, 14]) expect(s.bp.grid.get(x, 2, 3)).toBe(BlockId.OvenGlow);
    expect(props('master_smithy_hall', 'blacksmith_anvil')).toHaveLength(2);
    expect(count('master_smithy_hall', BlockId.Water)).toBeGreaterThanOrEqual(3);
    expect(clearBox(s, 5, 1, 9, 13, 5, 9)).toEqual([]);
  });

  it('bakery: a fire in the oven, five metres of bread, sacks in the loft', () => {
    const { grid } = getSpacious('grand_bakery_mill');
    expect(count('grand_bakery_mill', BlockId.OvenGlow)).toBeGreaterThanOrEqual(4);
    for (let x = 8; x <= 12; x++) expect(grid.isBlock(x, 2, 5)).toBe(true);
    expect(grid.get(16, 8, 2)).toBe(BlockId.Plaster);
  });

  it('guardhouse: four locked 5 x 5 cells behind three bar panels each, one padlocked door apiece', () => {
    const s = site(getSpacious('town_guardhouse_prison'));
    const cells = s.bp.rooms.filter((r) => r.name.startsWith('cell'));
    expect(cells).toHaveLength(4);
    for (const r of cells) expect([r.x1 - r.x0 + 1, r.z1 - r.z0 + 1]).toEqual([5, 5]);
    expect(s.bp.spots.filter((q) => q.access === 'locked')).toHaveLength(4);
    const bars = props('town_guardhouse_prison', 'iron_jail_bars_panel');
    expect(bars).toHaveLength(12);
    expect(bars.filter((p) => p.tag === 'jail_door' && p.variant === undefined)).toHaveLength(4);
    // Take the bars of one cell away and its prisoner walks out; the others stay put.
    for (const p of s.field.props) if (p.tag.startsWith('jail_') && p.x - AT.x < 7) s.field.shatter(p.id);
    const street = worldSocket(s.stamp, s.bp.sockets[0]).center;
    expect([1, 2, 3, 4].map((n) => reaches(s.world, spotCell(s, `cell ${n}`), street))).toEqual([true, false, false, false]);
    // Corridor in front of the bars: three deep from end to end.
    expect(clearBox(site(s.bp), 3, 1, 8, 24, 4, 10)).toEqual([]);
  });

  it('residence: the garden is open to the sky, the bedroom has a bed', () => {
    const { world } = site(getSpacious('noble_courtyard_residence'));
    let sky = 0;
    for (let z = 12; z <= 20; z++) for (let x = 1; x <= 12; x++) if (headroom(world, { x: x + AT.x, y: FLOOR + 1, z: z + AT.z }, 60) >= 40) sky++;
    expect(sky).toBeGreaterThan(50);
    expect(props('noble_courtyard_residence', 'carved_bed').length).toBeGreaterThanOrEqual(1);
  });

  it('apothecary: pill furnace, scroll shelf, and at least twenty herbs planted in soil', () => {
    const { grid } = getSpacious('grand_apothecary_hall');
    expect(props('grand_apothecary_hall', 'alchemy_cauldron')).toHaveLength(1);
    expect(props('grand_apothecary_hall', 'scroll_bookshelf').length).toBeGreaterThanOrEqual(1);
    let herbs = 0;
    grid.forEach((x, y, z, c) => { if (c < CarveAir && FOLIAGE[c] && grid.get(x, y - 1, z) === BlockId.TilledSoil) herbs++; });
    expect(herbs).toBeGreaterThanOrEqual(20);
  });

  it('granary: a cart lane 7 wide and 5 high runs straight through a floor raised off the ground', () => {
    const s = site(getSpacious('city_granary_storehouse'));
    expect(clearBox(s, 6, 2, 0, 12, 6, 12)).toEqual([]);
    for (let x = 2; x <= 16; x++) expect(s.bp.grid.isBlock(x, 1, 5)).toBe(true);
  });

  it('ancestral hall: a raised dais, a lit incense altar, eleven tablets, a door in each flank', () => {
    const { grid } = getSpacious('clan_ancestral_hall');
    expect(grid.get(11, 3, 5)).toBe(BlockId.OvenGlow);
    let tablets = 0;
    for (let x = 6; x <= 16; x++) if (grid.get(x, x % 2 ? 4 : 6, x % 2 ? 3 : 2) === BlockId.GoldTrim) tablets++;
    expect(tablets).toBe(11);
    for (const x of [2, 20]) for (let z = 8; z <= 10; z++) for (let y = 1; y <= 4; y++) expect(grid.isBlock(x, y, z)).toBe(false);
  });

  it('market: a promenade 5 wide from end to end and eight booths with a counter each', () => {
    const s = site(getSpacious('covered_market_arcade'));
    expect(clearBox(s, 0, 1, 6, 26, 6, 10)).toEqual([]);
    expect(s.bp.spots.filter((q) => q.name.includes('booth'))).toHaveLength(8);
  });
});

describe('city palettes', () => {
  it('has the five themes, each a remap of real blocks that keeps their nature', () => {
    expect([...CITY_THEMES].sort()).toEqual(['emerald_jade', 'frontier_sandstone', 'frost_cloud', 'imperial_crimson', 'redstone_slate']);
    const fixed = [BlockId.Water, BlockId.OvenGlow, BlockId.IronBlock, BlockId.TilledSoil, BlockId.WheatRipe, BlockId.Crate];
    for (const theme of CITY_THEMES) {
      for (const [from, to] of Object.entries(CITY_PALETTES[theme]).map(([a, b]) => [Number(a), b] as const)) {
        const label = `${theme}: ${BLOCKS[from]?.name} -> ${BLOCKS[to]?.name}`;
        expect(from > 0 && from < BLOCK_COUNT && to > 0 && to < BLOCK_COUNT && from !== to, label).toBe(true);
        expect([SOLID[to], FOLIAGE[to], INDESTRUCTIBLE[to], EMISSIVE[to] >= 1], label).toEqual([SOLID[from], FOLIAGE[from], INDESTRUCTIBLE[from], EMISSIVE[from] >= 1]);
        expect(to, label).not.toBe(BlockId.Barrier);
      }
      for (const id of fixed) expect(CITY_PALETTES[theme][id], `${theme} leaves ${BLOCKS[id].name} alone`).toBeUndefined();
    }
  });

  it('keeps roof, ridge, wall and post apart in every theme, and no two cities share a roof', () => {
    const look = (theme: (typeof CITY_THEMES)[number], id: BlockId): BlockId => CITY_PALETTES[theme][id] ?? id;
    for (const theme of CITY_THEMES) {
      const parts = [BlockId.RoofSlate, BlockId.RoofRidge, BlockId.Plaster, BlockId.Vermilion, BlockId.WoodDark].map((id) => look(theme, id));
      expect(new Set(parts).size, theme).toBe(parts.length);
    }
    const roofs = [BlockId.RoofSlate, ...CITY_THEMES.map((t) => look(t, BlockId.RoofSlate))];
    expect(new Set(roofs).size).toBe(6);
  });

  it('is pure and applies in one pass: swapped pairs swap, they do not chain', () => {
    const { grid } = getSpacious('noble_courtyard_residence');
    expect(applyCityPalette(grid, 'imperial_crimson').cells).toEqual(applyCityPalette(grid, 'imperial_crimson').cells);
    const n = (g: typeof grid, id: BlockId): number => g.cells.reduce((k, c) => k + (c === id ? 1 : 0), 0);
    const out = applyCityPalette(grid, 'imperial_crimson');
    expect(n(out, BlockId.Vermilion)).toBe(n(grid, BlockId.RoofSlate));
    expect(n(out, BlockId.RedRockDark)).toBe(n(grid, BlockId.Vermilion));
  });
});

describe('module purity', () => {
  it('never pulls in three.js, the DOM, a clock or an unseeded random', () => {
    const raw = import.meta.glob('../src/voxel/spacious/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(raw).length).toBe(16);
    for (const [file, src] of Object.entries(raw)) {
      expect(/from ['"]three|\bdocument\.|\bwindow\.|Math\.random|Date\.now|from ['"]\.\.\/props['"]/.test(src), file).toBe(false);
    }
  });
});
