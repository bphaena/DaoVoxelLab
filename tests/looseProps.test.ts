/**
 * Loose props: the four in the catalog, and the life of one in the store: lifted off its home
 * spot, flying, at rest, broken, restored. All in Node: no three.js, no clock, no dice.
 */
import { describe, expect, it } from 'vitest';
import { BlockId } from '../src/voxel/blocks';
import { BLAST_CORE } from '../src/voxel/hardness';
import { getProp, PROPS } from '../src/voxel/props/catalog';
import { PropField, barrierCells, type PropSeed } from '../src/voxel/props/field';
import { LOOSE, LooseProps, type LooseRow } from '../src/voxel/props/loose';
import { propBounds } from '../src/voxel/props/placement';
import { MICRO } from '../src/voxel/props/schema';
import { VoxelWorld } from '../src/voxel/VoxelWorld';
import { buildRealm } from './helpers/realmWorld';
import { hashWorld } from './helpers/worldHash';

const SOURCES = import.meta.glob('../src/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

/** Floor surface of the test room. */
const FLOOR = 4;

/** A flat stone floor under open air, sealed. */
function room(build?: (w: VoxelWorld) => void): VoxelWorld {
  const world = new VoxelWorld(64, 32, 64);
  world.fill(0, 1, 0, 63, FLOOR - 1, 63, BlockId.Stone);
  build?.(world);
  world.seal();
  return world;
}

function setup(seeds: PropSeed[], build?: (w: VoxelWorld) => void) {
  const world = room(build), field = new PropField(world, seeds), loose = new LooseProps(world, field);
  return { world, field, loose };
}

/** Step at 60 Hz until nothing is awake; returns the seconds it took (Infinity past `limit`). */
function settle(loose: LooseProps, limit = 15): number {
  let t = 0;
  while (loose.awakeCount > 0) {
    if (t > limit) return Infinity;
    loose.step(1 / 60);
    t += 1 / 60;
  }
  return t;
}

const crateAt = (x: number, z: number): PropSeed => ({ propId: 'wooden_crate', x, y: FLOOR, z, prefabId: 3 });
const LOOSE_IDS = ['wooden_stool', 'small_table', 'wooden_crate', 'storage_barrel', 'wine_jar'];
/** Furniture that is movable too (M2): it keeps its own category and its own, larger footprint. */
const MOVABLE_FURNITURE = ['tea_table_set', 'bonsai_stand'];

describe('loose prop catalog', () => {
  it('holds the five loose props and the two movable pieces of furniture at the plan\'s sizes, masses and thresholds', () => {
    expect(PROPS.filter((p) => p.movable).map((p) => p.id).sort()).toEqual([...LOOSE_IDS, ...MOVABLE_FURNITURE].sort());
    const row = (id: string) => {
      const d = getProp(id);
      return [d.dims.x * MICRO, d.dims.y * MICRO, d.dims.z * MICRO, d.solid !== false, d.movable!.mass, d.movable!.breaks.blast, d.movable!.breaks.heavy, d.movable!.breaks.bladeHits];
    };
    //                                  size              solid  mass  blast       Heavy  cuts
    expect(row('wooden_stool')).toEqual([0.75, 0.75, 0.75, false, 1, BLAST_CORE, false, 0]);
    expect(row('small_table')).toEqual([1, 0.75, 1, true, 3, 1, true, 0]);
    expect(row('wooden_crate')).toEqual([1, 1, 1, true, 2, 1, false, 3]);
    expect(row('storage_barrel')).toEqual([1, 1.25, 1, true, 2.5, 1, true, 0]);
    expect(row('wine_jar')).toEqual([0.75, 1, 0.75, true, 1.5, 1, true, 2]);
    expect(row('tea_table_set')).toEqual([3, 1.5, 2, true, 4, 1, true, 0]);
    expect(row('bonsai_stand')).toEqual([2, 2, 1.25, true, 1.5, 1, true, 2]);
    expect(getProp('tea_table_set').category).toBe('tavern');
    expect(getProp('bonsai_stand').category).toBe('home');
    for (const id of LOOSE_IDS) expect(getProp(id).category).toBe('loose');
    // Each stands in one voxel of floor, and a solid one blocks exactly that voxel.
    for (const id of LOOSE_IDS) {
      const def = getProp(id);
      expect(def.footprintVoxels).toEqual({ w: 1, d: 1 });
      expect(barrierCells(def, { propId: id, x: 5, y: FLOOR, z: 7 })).toEqual(def.solid === false ? [] : [{ x: 5, y: FLOOR, z: 7 }]);
    }
  });

  it('fixed furniture is not movable', () => {
    for (const id of ['wine_jar_rack', 'tavern_banquet_table', 'crate_and_barrel_stack', 'notice_board_prop', 'swing_door']) expect(getProp(id).movable).toBeUndefined();
  });
});

describe('lifting and resting', () => {
  it('lift removes the Barrier cell; the body at rest writes none', () => {
    const { world, field, loose } = setup([crateAt(10, 10)]);
    const crate = field.props[0];
    expect(world.getBlock(10, FLOOR, 10)).toBe(BlockId.Barrier);
    expect(loose.launch(0, 6, 4, 0)).toBe(true);
    expect(world.getBlock(10, FLOOR, 10)).toBe(BlockId.Air);
    expect(crate.away).toBeDefined();
    expect(crate.shattered).toBe(false);
    expect(loose.awakeCount).toBe(1);
    expect(settle(loose)).toBeLessThan(6);
    const body = loose.bodies.get(0)!;
    expect(body.awake).toBe(false);
    expect(body.pos.x).toBeGreaterThan(11.5);
    expect(body.pos.y).toBe(FLOOR);
    // Not one Barrier voxel anywhere: the resting crate walls nobody in.
    for (let x = 8; x < 24; x++) for (let z = 8; z < 13; z++) for (let y = FLOOR; y < FLOOR + 3; y++) expect(world.getBlock(x, y, z)).toBe(BlockId.Air);
    // The field's pose is the body's.
    expect(crate.away!.pos).toBe(body.pos);
  });

  it('only loose props lift: fixed furniture, a shattered prop and one already away are refused', () => {
    const { world, field, loose } = setup([{ propId: 'tavern_banquet_table', x: 10, y: FLOOR, z: 10 }, crateAt(20, 10), crateAt(24, 10)]);
    expect(field.lift(0)).toBe(false);
    expect(loose.launch(0, 5, 5, 0)).toBe(false);
    expect(field.props[0].cells.every((c) => world.getBlock(c.x, c.y, c.z) === BlockId.Barrier)).toBe(true);
    field.shatter(1);
    expect(field.lift(1)).toBe(false);
    expect(loose.launch(1, 5, 5, 0)).toBe(false);
    expect(field.lift(2)).toBe(true);
    expect(field.lift(2)).toBe(false);
  });

  it('a stool is not solid: it has no cell to lift, and still flies', () => {
    const { world, field, loose } = setup([{ propId: 'wooden_stool', x: 10, y: FLOOR, z: 10 }]);
    const before = hashWorld(world);
    expect(field.props[0].cells).toEqual([]);
    expect(loose.launch(0, 0, 5, 7)).toBe(true);
    settle(loose);
    expect(loose.bodies.get(0)!.pos.z).toBeGreaterThan(11.5);
    expect(hashWorld(world)).toBe(before);
  });

  it('comes to rest within a bounded time, whatever the throw', { timeout: 20_000 }, () => {
    const walls = (w: VoxelWorld): void => {
      // A walled yard with a step and a pillar in it.
      w.fill(4, FLOOR, 4, 40, 30, 4, BlockId.Stone);
      w.fill(4, FLOOR, 40, 40, 30, 40, BlockId.Stone);
      w.fill(4, FLOOR, 4, 4, 30, 40, BlockId.Stone);
      w.fill(40, FLOOR, 4, 40, 30, 40, BlockId.Stone);
      w.fill(20, FLOOR, 20, 26, FLOOR, 26, BlockId.Stone);
      w.fill(30, FLOOR, 12, 30, FLOOR + 3, 12, BlockId.Stone);
    };
    for (const propId of LOOSE_IDS) {
      for (let k = 0; k < 24; k++) {
        const { world, loose } = setup([{ propId, x: 12, y: FLOOR, z: 12 }], walls);
        const a = (k / 24) * Math.PI * 2, speed = 4 + (k % 5) * 9;
        loose.launch(0, Math.cos(a) * speed, 3 + (k % 4) * 6, Math.sin(a) * speed);
        const t = settle(loose, 12);
        expect(t, `${propId} throw ${k}`).toBeLessThan(10);
        const b = loose.bodies.get(0)!;
        // Inside the yard, on something solid, in nothing solid.
        expect(b.pos.x > 5 && b.pos.x < 40 && b.pos.z > 5 && b.pos.z < 40, `${propId} throw ${k} left the yard`).toBe(true);
        expect(world.boxIntersectsSolid(b.pos.x - b.half, b.pos.y, b.pos.z - b.half, b.pos.x + b.half, b.pos.y + b.height, b.pos.z + b.half)).toBe(false);
        expect(world.boxIntersectsSolid(b.pos.x - b.half, b.pos.y - 0.05, b.pos.z - b.half, b.pos.x + b.half, b.pos.y, b.pos.z + b.half)).toBe(true);
      }
    }
  });

  it('never tunnels through a one-voxel wall, at any speed or frame time', { timeout: 20_000 }, () => {
    // A wall one voxel thick at x = 20, far taller than any throw.
    const wall = (w: VoxelWorld): void => w.fill(20, FLOOR, 0, 20, 30, 63, BlockId.Stone);
    for (const propId of LOOSE_IDS) {
      for (const speed of [8, 25, 59, 200]) {
        for (const dt of [1 / 240, 1 / 60, 1 / 20, 0.5]) {
          const { loose } = setup([{ propId, x: 17, y: FLOOR, z: 30 }], wall);
          loose.launch(0, speed, 2 + speed * 0.1, speed * 0.05);
          const b = loose.bodies.get(0)!;
          for (let i = 0; i < 6000 && loose.awakeCount > 0; i++) {
            loose.step(dt);
            expect(b.pos.x + b.half, `${propId} at ${speed} with dt ${dt}`).toBeLessThanOrEqual(20);
          }
          expect(loose.awakeCount).toBe(0);
        }
      }
    }
    // And the fastest throw is capped.
    const { loose } = setup([crateAt(10, 10)]);
    loose.launch(0, 500, 0, 0);
    const v = loose.bodies.get(0)!.vel;
    expect(Math.hypot(v.x, v.y, v.z)).toBeCloseTo(LOOSE.maxSpeed, 6);
  });

  it('keeps at most 48 bodies awake: the longest awake is put down first', () => {
    const seeds: PropSeed[] = [];
    for (let i = 0; i < 60; i++) seeds.push(crateAt(4 + (i % 10) * 3, 4 + Math.floor(i / 10) * 3));
    const { loose } = setup(seeds);
    expect(LOOSE.maxAwake).toBe(48);
    for (let i = 0; i < 60; i++) {
      loose.launch(i, 0, 9, 0);
      expect(loose.awakeCount).toBe(Math.min(i + 1, 48));
    }
    expect(loose.bodies.size).toBe(60);
    // The first twelve were put to sleep, on the ground; the rest are still in the air after a tick.
    loose.step(1 / 60);
    for (let i = 0; i < 60; i++) {
      const b = loose.bodies.get(i)!;
      expect(b.awake).toBe(i >= 12);
      if (i < 12) expect(b.pos.y).toBe(FLOOR);
      else expect(b.pos.y).toBeGreaterThan(FLOOR);
    }
  });

  it('a sleeping body costs nothing: step does not look at it', () => {
    const { loose } = setup([crateAt(10, 10), crateAt(14, 10)]);
    loose.launch(0, 3, 3, 0);
    settle(loose);
    loose.moved.clear();
    const pose = JSON.stringify(loose.serialize());
    for (let i = 0; i < 120; i++) loose.step(1 / 60);
    expect(loose.moved.size).toBe(0);
    expect(JSON.stringify(loose.serialize())).toBe(pose);
  });

  it('a body in a column that unloads lands and sleeps on the ground below it', () => {
    const { loose } = setup([crateAt(10, 10), crateAt(40, 10)]);
    loose.launch(0, 0, 14, 0);
    loose.launch(1, 0, 14, 0);
    for (let i = 0; i < 10; i++) loose.step(1 / 60);
    expect(loose.bodies.get(0)!.pos.y).toBeGreaterThan(FLOOR + 1);
    loose.settleColumn(0, 0);
    expect(loose.bodies.get(0)!.awake).toBe(false);
    expect(loose.bodies.get(0)!.pos.y).toBe(FLOOR);
    expect(loose.bodies.get(1)!.awake).toBe(true);
  });
});

describe('blows', () => {
  const from = { x: 8.5, y: FLOOR + 1.2, z: 10.5 }, east = { x: 1, y: 0, z: 0 };

  it('a kick throws what is on its line, the lighter the further, and nothing behind a wall', () => {
    const far: Record<string, number> = {};
    for (const propId of LOOSE_IDS) {
      const { field, loose } = setup([{ propId, x: 10, y: FLOOR, z: 10 }]);
      expect(loose.strike(from, east, 2.8, 'kick', { forward: 9, up: 5 })).toBe(1);
      expect(field.props[0].shattered).toBe(false);
      settle(loose);
      far[propId] = loose.bodies.get(0)!.pos.x - 10.5;
      expect(far[propId]).toBeGreaterThan(0.8);
    }
    expect(far.wooden_stool).toBeGreaterThan(far.wooden_crate);
    expect(far.wooden_crate).toBeGreaterThan(far.storage_barrel);
    expect(far.storage_barrel).toBeGreaterThan(far.small_table);

    // Out of reach, off the line, on another floor, behind a wall: untouched.
    const miss = setup([crateAt(13, 10), crateAt(10, 13), { ...crateAt(10, 10), y: FLOOR + 4 }], (w) => w.fill(10, FLOOR + 3, 10, 10, FLOOR + 3, 10, BlockId.Stone));
    expect(miss.loose.strike(from, east, 2.8, 'kick', { forward: 9, up: 5 })).toBe(0);
    const walled = setup([crateAt(11, 10)], (w) => w.fill(10, FLOOR, 8, 10, FLOOR + 4, 12, BlockId.Stone));
    expect(walled.loose.strike(from, east, 2.8, 'kick', { forward: 9, up: 5 })).toBe(0);
    expect(walled.loose.bodies.size).toBe(0);
  });

  it('a Heavy breaks a table, a barrel and a jar and throws a stool and a crate', () => {
    const broke: Record<string, boolean> = {};
    for (const propId of LOOSE_IDS) {
      const { world, field, loose } = setup([{ propId, x: 10, y: FLOOR, z: 10 }]);
      const pieces: number[] = [];
      loose.onDebris = (d, prop) => pieces.push(d.length, prop.id);
      expect(loose.strike(from, east, 4, 'heavy')).toBe(1);
      broke[propId] = field.props[0].shattered;
      if (broke[propId]) {
        expect(pieces[0]).toBeGreaterThan(8);
        expect(pieces[1]).toBe(0);
        expect(loose.bodies.size).toBe(0);
        expect(world.getBlock(10, FLOOR, 10)).toBe(BlockId.Air);
      } else expect(loose.awakeCount).toBe(1);
    }
    expect(broke).toEqual({ wooden_stool: false, small_table: true, wooden_crate: false, storage_barrel: true, wine_jar: true });
  });

  it('three sword hits break a crate; light cuts do nothing to the others', () => {
    const { field, loose } = setup([crateAt(10, 10)]);
    let debris = 0;
    loose.onDebris = (d) => (debris += d.length);
    expect(loose.strike(from, east, 4.8, 'blade')).toBe(1);
    expect(loose.strike(from, east, 4.8, 'blade')).toBe(1);
    expect(loose.cutsOn(0)).toBe(2);
    expect(field.props[0].shattered).toBe(false);
    expect(field.props[0].away).toBeUndefined();
    expect(loose.strike(from, east, 4.8, 'blade')).toBe(1);
    expect(field.props[0].shattered).toBe(true);
    expect(debris).toBeGreaterThan(8);
    // Mended, it takes three again.
    field.restore(0);
    expect(loose.cutsOn(0)).toBe(0);
    loose.strike(from, east, 4.8, 'blade');
    expect(field.props[0].shattered).toBe(false);

    for (const propId of ['wooden_stool', 'small_table', 'storage_barrel']) {
      const other = setup([{ propId, x: 10, y: FLOOR, z: 10 }]);
      for (let i = 0; i < 6; i++) expect(other.loose.strike(from, east, 4.8, 'blade')).toBe(0);
      expect(other.field.props[0].shattered).toBe(false);
      expect(other.field.props[0].away).toBeUndefined();
    }
  });

  it('a blast breaks a table, a crate and a barrel it reaches, a stool only in its core, and throws the rest', () => {
    // Blast of radius 4 at x = 10.5; props' near faces at the stated gap from it.
    const gapOf = (propId: string, gap: number) => {
      // Props are centred in their voxel, so the gap asked for is rounded to where one can stand.
      const w = getProp(propId).dims.x * MICRO;
      const made = setup([{ propId, x: Math.round(10.5 + gap + w / 2 - 0.5), y: FLOOR, z: 10 }]);
      return { ...made, gap: propBounds(getProp(propId), made.field.props[0]).min.x - 10.5 };
    };
    const center = { x: 10.5, y: FLOOR + 0.4, z: 10.5 }, radius = 4;
    for (const propId of ['small_table', 'wooden_crate', 'storage_barrel']) {
      const inside = gapOf(propId, 3.2);
      expect(inside.gap).toBeLessThan(radius);
      expect(inside.gap).toBeGreaterThan(radius * BLAST_CORE);
      expect(inside.field.shatterInSphere(center, radius).shattered.length).toBe(1);
      expect(inside.loose.blast(center, radius)).toBe(0);
      // Past the radius but within 1.6 of it: thrown, whole.
      const outside = gapOf(propId, 4.6);
      expect(outside.gap).toBeGreaterThan(radius);
      expect(outside.field.shatterInSphere(center, radius).shattered.length).toBe(0);
      expect(outside.loose.blast(center, radius)).toBe(1);
      expect(outside.field.props[0].away).toBeDefined();
      settle(outside.loose);
      expect(outside.loose.bodies.get(0)!.pos.x).toBeGreaterThan(outside.gap + 10.5 + 1);
      // Beyond that: left alone.
      const beyond = gapOf(propId, 7.5);
      expect(beyond.loose.blast(center, radius)).toBe(0);
      expect(beyond.field.props[0].away).toBeUndefined();
    }
    // The stool: inside the blast but outside its core it is thrown; inside the core it breaks.
    const rim = gapOf('wooden_stool', 3.2);
    expect(rim.field.shatterInSphere(center, radius).shattered.length).toBe(0);
    expect(rim.loose.blast(center, radius)).toBe(1);
    expect(rim.field.props[0].shattered).toBe(false);
    const core = gapOf('wooden_stool', 2.2);
    expect(core.gap).toBeLessThan(radius * BLAST_CORE);
    expect(core.field.shatterInSphere(center, radius).shattered.length).toBe(1);
  });

  it('a blast breaks a displaced prop where it lies, not where it used to stand', () => {
    const { field, loose } = setup([crateAt(10, 10)]);
    loose.launch(0, 14, 6, 0);
    settle(loose);
    const lies = loose.bodies.get(0)!.pos;
    expect(lies.x).toBeGreaterThan(16);
    // A blast on the empty home spot: the crate is far away and whole.
    expect(field.shatterInSphere({ x: 10.5, y: FLOOR + 0.5, z: 10.5 }, 2).shattered).toEqual([]);
    expect(field.props[0].shattered).toBe(false);
    // One where it lies: gone, with pieces that start there.
    const hit = field.shatterInSphere({ x: lies.x + 1, y: FLOOR + 0.5, z: lies.z }, 2);
    expect(hit.shattered.map((p) => p.id)).toEqual([0]);
    expect(hit.debris.length).toBeGreaterThan(8);
    for (const d of hit.debris) expect(Math.abs(d.position.x - lies.x)).toBeLessThan(1);
    expect(field.props[0].away).toBeUndefined();
    expect(loose.bodies.size).toBe(0);
    expect(field.shatteredCount()).toBe(1);
  });

  it('M2: two cuts break a jar or a bonsai; a tea table takes a Heavy to break and a kick only moves it', () => {
    for (const propId of ['wine_jar', 'bonsai_stand']) {
      const { field, loose } = setup([{ propId, x: 10, y: FLOOR, z: 10 }]);
      expect(loose.strike(from, east, 4, 'blade')).toBe(1);
      expect(field.props[0].shattered, propId).toBe(false);
      expect(loose.strike(from, east, 4, 'blade')).toBe(1);
      expect(field.props[0].shattered, propId).toBe(true);
    }
    const cut = setup([{ propId: 'tea_table_set', x: 10, y: FLOOR, z: 10 }]);
    for (let i = 0; i < 6; i++) cut.loose.strike(from, east, 4, 'blade');
    expect(cut.field.props[0].shattered).toBe(false);
    expect(cut.loose.strike(from, east, 4, 'heavy')).toBe(1);
    expect(cut.field.props[0].shattered).toBe(true);

    const kick = setup([{ propId: 'tea_table_set', x: 10, y: FLOOR, z: 10 }]);
    const table = kick.field.props[0];
    const cells = table.cells.map((c) => ({ ...c }));
    expect(cells.length).toBeGreaterThan(1);
    expect(kick.loose.launch(0, 6, 3, 0)).toBe(true);
    // Every cell it blocked at home is free the moment it leaves.
    for (const c of cells) expect(kick.world.getBlock(c.x, c.y, c.z)).toBe(BlockId.Air);
    expect(settle(kick.loose)).toBeLessThan(12);
    expect(table.shattered).toBe(false);
    expect(table.away!.pos.x).toBeGreaterThan(11.5);
    expect(kick.field.restore(0)).toBe(true);
    for (const c of cells) expect(kick.world.getBlock(c.x, c.y, c.z)).toBe(BlockId.Barrier);
  });

  it('the Slam throws what stands around it and breaks nothing', () => {
    const seeds = LOOSE_IDS.slice(0, 4).map((propId, i): PropSeed => ({ propId, x: 10 + i * 2, y: FLOOR, z: 14 }));
    const { field, loose } = setup([...seeds, crateAt(40, 40), { ...crateAt(12, 12), y: FLOOR + 6 }], (w) => w.fill(12, FLOOR + 5, 12, 12, FLOOR + 5, 12, BlockId.Stone));
    expect(loose.slam({ x: 13.5, y: FLOOR, z: 10.5 }, 7)).toBe(4);
    expect(field.shatteredCount()).toBe(4);
    for (let i = 0; i < 4; i++) {
      expect(field.props[i].shattered).toBe(false);
      expect(loose.bodies.get(i)!.vel.z).toBeGreaterThan(0);
      expect(loose.bodies.get(i)!.vel.y).toBeGreaterThan(0);
    }
    expect(field.props[4].away).toBeUndefined();
    expect(field.props[5].away).toBeUndefined();
  });

  it('a body walking through a displaced prop shoves it aside; a prop at home is never shoved', () => {
    const { world, field, loose } = setup([crateAt(10, 10), { propId: 'wooden_stool', x: 14, y: FLOOR, z: 10 }]);
    // At home: walking into either does nothing (the crate has its Barrier cell for that).
    expect(loose.nudge(10.5, FLOOR, 10.5, 0.4, 1.8)).toBe(0);
    expect(loose.nudge(14.5, FLOOR, 10.5, 0.4, 1.8)).toBe(0);
    loose.launch(0, 8, 4, 0);
    settle(loose);
    const b = loose.bodies.get(0)!, x = b.pos.x;
    // Feet a little to its west: it goes east. Overhead or far away: nothing.
    expect(loose.nudge(x, FLOOR + 3, b.pos.z, 0.4, 1.8)).toBe(0);
    expect(loose.nudge(x - 3, FLOOR, b.pos.z, 0.4, 1.8)).toBe(0);
    expect(loose.nudge(x - 0.5, FLOOR, b.pos.z, 0.4, 1.8)).toBe(1);
    expect(b.awake).toBe(true);
    settle(loose);
    expect(b.pos.x).toBeGreaterThan(x + 0.1);
    expect(field.props[0].shattered).toBe(false);
    expect(world.getBlock(10, FLOOR, 10)).toBe(BlockId.Air);
  });
});

describe('restoring', () => {
  it('away from home counts as needing repair, and every restore returns the home pose and the Barrier cell', () => {
    const { world, field, loose } = setup([crateAt(10, 10), { propId: 'storage_barrel', x: 12, y: FLOOR, z: 10, rot: 1, prefabId: 3 }, crateAt(30, 30)]);
    const home = JSON.stringify(field.props);
    expect(field.shatteredCount()).toBe(0);
    loose.launch(0, 12, 6, 2);
    loose.launch(1, 12, 6, -2);
    settle(loose);
    expect(field.shatteredCount()).toBe(2);
    expect(field.shatteredCount(3)).toBe(2);
    expect(field.nearestShattered(3, 0, FLOOR, 0)!.id).toBe(0);
    // The hammer finds it from its home spot and from where it lies.
    const lies = loose.bodies.get(0)!.pos;
    expect(field.shatteredNear(10.5, FLOOR, 10.5, 1).map((p) => p.id)).toEqual([0]);
    expect(field.shatteredNear(lies.x, lies.y, lies.z, 0.5).map((p) => p.id)).toContain(0);
    // A body standing on the home spot keeps it away; once it steps off, it comes home.
    const body = { minX: 10.2, minY: FLOOR, minZ: 10.2, maxX: 10.8, maxY: FLOOR + 1.8, maxZ: 10.8 };
    expect(field.restoreNear(lies.x, lies.y, lies.z, 0.5, 1, body)).toEqual([]);
    expect(field.restoreNear(lies.x, lies.y, lies.z, 0.5, 1).map((p) => p.id)).toEqual([0]);
    expect(world.getBlock(10, FLOOR, 10)).toBe(BlockId.Barrier);
    expect(field.props[0].away).toBeUndefined();
    expect(loose.bodies.has(0)).toBe(false);
    // The builders' path.
    expect(field.restoreForPrefab(3, 5).map((p) => p.id)).toEqual([1]);
    expect(world.getBlock(12, FLOOR, 10)).toBe(BlockId.Barrier);
    expect(loose.bodies.size).toBe(0);
    expect(field.shatteredCount()).toBe(0);
    expect(JSON.stringify(field.props)).toBe(home);
    // Restoring what is whole and home is refused.
    expect(field.restore(0)).toBe(false);
  });

  it('a reset brings everything home: the field\'s, a region\'s and the store\'s own', () => {
    const { world, field, loose } = setup([crateAt(10, 10), crateAt(40, 40), { propId: 'small_table', x: 12, y: FLOOR, z: 10 }]);
    const before = hashWorld(world), home = JSON.stringify(field.props);
    const scatter = (): void => {
      loose.launch(0, 9, 5, 0);
      loose.launch(1, -9, 5, 0);
      loose.strike({ x: 11.5, y: FLOOR + 1, z: 10.5 }, { x: 1, y: 0, z: 0 }, 3, 'heavy');
      settle(loose);
      expect(field.shatteredCount()).toBe(3);
    };
    scatter();
    field.resetIn(0, 0, 20, 20);
    expect(field.shatteredCount()).toBe(1);
    expect([...loose.bodies.keys()]).toEqual([1]);
    field.reset();
    expect(loose.bodies.size).toBe(0);
    expect(hashWorld(world)).toBe(before);
    scatter();
    loose.reset();
    // (The store's reset brings its bodies home; the table in pieces is the field's to mend.)
    expect(field.shatteredCount()).toBe(1);
    field.reset();
    expect(JSON.stringify(field.props)).toBe(home);
    expect(hashWorld(world)).toBe(before);
  });

  it('serialize / restore carries the displaced bodies, and nothing else', () => {
    const seeds = [crateAt(10, 10), { propId: 'wooden_stool', x: 14, y: FLOOR, z: 10 }, crateAt(18, 10), { propId: 'tavern_banquet_table', x: 24, y: FLOOR, z: 10 }];
    const a = setup(seeds);
    a.loose.launch(0, 7, 5, 3);
    a.loose.launch(1, -2, 6, 8);
    settle(a.loose);
    const rows = a.loose.serialize();
    expect(rows.map((r) => r[0])).toEqual([0, 1]);
    expect(rows.every((r) => r.length === 5 && r.every(Number.isFinite))).toBe(true);
    const saved = JSON.parse(JSON.stringify(rows)) as LooseRow[];

    const b = setup(seeds);
    // Something else is out of place in the new world: the save says it is home.
    b.loose.launch(2, 5, 5, 0);
    b.loose.restore([...saved, [3, 1, 1, 1, 0], [99, 1, 1, 1, 0], [2, NaN, 1, 1, 0]]);
    expect(b.loose.serialize()).toEqual(rows);
    expect(b.loose.awakeCount).toBe(0);
    expect(b.field.props[2].away).toBeUndefined();
    expect(b.world.getBlock(18, FLOOR, 10)).toBe(BlockId.Barrier);
    expect(b.world.getBlock(10, FLOOR, 10)).toBe(BlockId.Air);
    expect(b.field.props[3].away).toBeUndefined();
    expect(b.field.shatteredCount()).toBe(2);
    expect(hashWorld(b.world)).toBe(hashWorld(a.world));
    // A body saved in mid-air is put on the ground under it.
    b.loose.restore([[0, 30.5, FLOOR + 7.3, 30.5, 1]]);
    expect(b.loose.serialize()).toEqual([[0, 30.5, FLOOR, 30.5, 1]]);
    b.loose.restore([]);
    expect(b.loose.bodies.size).toBe(0);
    expect(b.field.shatteredCount()).toBe(0);
  });
});

describe('the world and the dice', () => {
  it('writes no voxel other than its own Barrier cell', () => {
    const seeds = [crateAt(10, 10), { propId: 'storage_barrel', x: 12, y: FLOOR, z: 10 }, { propId: 'small_table', x: 14, y: FLOOR, z: 10 }, { propId: 'wooden_stool', x: 16, y: FLOOR, z: 10 }];
    const { world, field, loose } = setup(seeds, (w) => w.fill(22, FLOOR, 6, 22, FLOOR + 5, 14, BlockId.WoodPlank));
    const pristine = hashWorld(world);
    const changes: string[] = [];
    world.onChange((x, y, z, old, now) => changes.push(`${x},${y},${z}:${old}>${now}`));
    for (let i = 0; i < 4; i++) loose.launch(i, 11 + i, 5, i - 1.5);
    settle(loose);
    loose.nudge(loose.bodies.get(0)!.pos.x - 0.3, FLOOR, loose.bodies.get(0)!.pos.z, 0.4, 1.8);
    loose.slam({ x: 18, y: FLOOR, z: 10 }, 7);
    loose.blast({ x: 18, y: FLOOR, z: 10 }, 4);
    settle(loose);
    // Launch and rest: the three Barrier cells went to Air and nothing else changed.
    expect(changes.sort()).toEqual([10, 12, 14].map((x) => `${x},${FLOOR},10:${BlockId.Barrier}>${BlockId.Air}`).sort());
    for (const p of field.props) expect(field.restore(p.id)).toBe(true);
    expect(hashWorld(world)).toBe(pristine);
    expect(changes.length).toBe(6);
    // Breaking one by a blow clears its cell and writes nothing else.
    loose.strike({ x: 8.5, y: FLOOR + 1, z: 10.5 }, { x: 1, y: 0, z: 0 }, 2, 'blade');
    loose.strike({ x: 8.5, y: FLOOR + 1, z: 10.5 }, { x: 1, y: 0, z: 0 }, 2, 'blade');
    loose.strike({ x: 8.5, y: FLOOR + 1, z: 10.5 }, { x: 1, y: 0, z: 0 }, 2, 'blade');
    expect(field.props[0].shattered).toBe(true);
    expect(changes.length).toBe(7);
    field.reset();
    expect(hashWorld(world)).toBe(pristine);
  });

  it('is deterministic: the same blows give the same rest poses', () => {
    const run = (): string => {
      const seeds: PropSeed[] = [];
      for (let i = 0; i < 12; i++) seeds.push({ propId: LOOSE_IDS[i % 4], x: 8 + (i % 4) * 2, y: FLOOR, z: 8 + Math.floor(i / 4) * 2 });
      const { field, loose } = setup(seeds, (w) => w.fill(20, FLOOR, 4, 20, FLOOR + 4, 20, BlockId.Stone));
      loose.strike({ x: 6.5, y: FLOOR + 1.2, z: 8.5 }, { x: 1, y: 0, z: 0.1 }, 2.8, 'kick', { forward: 9, up: 5 });
      for (let i = 0; i < 20; i++) loose.step(1 / 60);
      field.shatterInSphere({ x: 11, y: FLOOR + 0.5, z: 11 }, 2);
      loose.blast({ x: 11, y: FLOOR + 0.5, z: 11 }, 2);
      for (let i = 0; i < 33; i++) loose.step(1 / 47);
      loose.slam({ x: 14, y: FLOOR, z: 10 }, 7);
      settle(loose);
      return JSON.stringify([loose.serialize(), field.props.map((p) => p.shattered)]);
    };
    const first = run();
    expect(first).toBe(run());
    expect(JSON.parse(first)[0].length).toBeGreaterThan(5);
  });

  it('the store and the catalog use no clock, no dice and no three.js', () => {
    for (const file of ['../src/voxel/props/loose.ts', '../src/voxel/props/catalog/loose.ts']) {
      const src = SOURCES[file];
      expect(src, file).toBeDefined();
      expect(/Math\.random|Date\.now|performance\.|from 'three'|document\.|window\./.test(src), file).toBe(false);
    }
  });

  it('only the loose store breaks a prop by a blow, and only a loose one', () => {
    // The rule of tests/propsField.test.ts, extended on purpose: a blast (explode -> shatterInSphere)
    // is still the only thing that breaks FIXED furniture; `breakLoose` is the one other way in,
    // it refuses anything that is not movable, and the store is its only caller.
    const callers = Object.entries(SOURCES).filter(([file, src]) => !file.endsWith('/voxel/props/field.ts') && /breakLoose\(/.test(src)).map(([file]) => file);
    expect(callers).toEqual(['../src/voxel/props/loose.ts']);
    const { world, field } = setup([{ propId: 'tavern_banquet_table', x: 10, y: FLOOR, z: 10 }, crateAt(20, 10)]);
    expect(field.breakLoose(0)).toBeNull();
    expect(field.props[0].shattered).toBe(false);
    expect(field.props[0].cells.every((c) => world.getBlock(c.x, c.y, c.z) === BlockId.Barrier)).toBe(true);
    expect(field.breakLoose(1)!.length).toBeGreaterThan(8);
    expect(field.breakLoose(1)).toBeNull();
  });
});

describe('loose props in the generated realm', () => {
  const realm = buildRealm();
  const loose = realm.m.props.props.filter((p) => getProp(p.propId).movable);
  const ownerOf = (prefabId: number): string => realm.prefabs.prefabs.find((q) => q.id === prefabId)?.name ?? '';
  const count = (prop: string, owner: string): number => loose.filter((p) => p.propId === prop && ownerOf(p.prefabId) === owner).length;

  it('stools stand at the inn and teahouse tables, crates and barrels at the barns, forges, stalls and yards', () => {
    expect(count('wooden_stool', 'Drunken Crane Inn')).toBe(9);
    // M2: three floor jars and two more stools at every wine rack, two crates at every notice board.
    for (const owner of ['Drunken Crane Inn', 'Ember Kettle Inn', 'Gorge Market Stalls']) expect(count('wine_jar', owner), owner).toBe(3);
    for (const owner of ['Needs Board', 'Gorge Notice Board']) expect(count('wooden_crate', owner), owner).toBe(2);
    expect(count('wooden_stool', 'Gorge Market Stalls')).toBe(2);
    expect(count('tea_table_set', 'Drunken Crane Inn')).toBe(3);
    expect(count('small_table', 'Drunken Crane Inn')).toBe(1);
    expect(count('wooden_stool', 'Plum Blossom Teahouse')).toBe(4);
    for (const owner of ['Iron Crane Forge', 'Harvest Barn', 'Green Banner Caravan Yard', 'Great Redstone Forge', 'Rock Granary', 'Gorge Market Stalls']) {
      expect(count('wooden_crate', owner), owner).toBe(1);
      expect(count('storage_barrel', owner), owner).toBe(1);
    }
    expect(count('wooden_stool', 'Ember Kettle Inn')).toBeGreaterThanOrEqual(4);
    expect(count('wooden_stool', 'Slag-Heap Teahouse')).toBeGreaterThanOrEqual(1);
    // A modest number: some dozens in the whole realm (`LOOSE.maxAwake` bounds how many move at once, not how many there are).
    expect(loose.length).toBeGreaterThanOrEqual(60);
    expect(loose.length).toBeLessThanOrEqual(80);
  });

  it('each belongs to a prefab, stands on a floor in open air and blocks only its own voxel', () => {
    const { world } = realm;
    for (const p of loose) {
      const def = getProp(p.propId);
      expect(ownerOf(p.prefabId), `${p.propId} @ ${p.x},${p.z}`).not.toBe('');
      if (MOVABLE_FURNITURE.includes(p.propId)) {
        // Furniture wider than a voxel: on a floor, and every cell it blocks is its own Barrier.
        expect(p.cells.length).toBeGreaterThan(0);
        for (const c of p.cells) {
          expect(world.getBlock(c.x, c.y, c.z)).toBe(BlockId.Barrier);
          if (c.y === p.y) expect(world.isSolid(c.x, c.y - 1, c.z)).toBe(true);
        }
        continue;
      }
      expect(world.isSolid(p.x, p.y - 1, p.z)).toBe(true);
      expect(world.getBlock(p.x, p.y + 1, p.z)).toBe(BlockId.Air);
      expect(p.cells).toEqual(def.solid === false ? [] : [{ x: p.x, y: p.y, z: p.z }]);
      expect(world.getBlock(p.x, p.y, p.z)).toBe(def.solid === false ? BlockId.Air : BlockId.Barrier);
    }
  });

  it('one kicked out of the generated inn comes home when its prefab is restored', () => {
    const { world, m } = realm;
    const store = new LooseProps(world, m.props);
    const table = loose.find((p) => p.propId === 'small_table')!;
    const before = world.hash();
    expect(store.launch(table.id, 3, 5, 0)).toBe(true);
    expect(world.getBlock(table.x, table.y, table.z)).toBe(BlockId.Air);
    expect(settle(store)).toBeLessThan(12);
    expect(m.props.shatteredCount(table.prefabId)).toBe(1);
    expect(m.props.restoreForPrefab(table.prefabId, 4).map((p) => p.id)).toEqual([table.id]);
    expect(store.bodies.size).toBe(0);
    expect(world.hash()).toBe(before);
    store.dispose();
  });

  it('NPC bodies and the pathfinder know nothing of props', () => {
    for (const file of ['../src/npc/NpcBody.ts', '../src/npc/Pathfinder.ts']) {
      const src = SOURCES[file];
      expect(src, file).toBeDefined();
      expect(/props\/|PropField|LooseProps|\.loose\b/.test(src), file).toBe(false);
    }
  });
});
