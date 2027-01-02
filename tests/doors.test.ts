/**
 * Hinged doors: which doorways get one, how they swing, what they block, and the two promises
 * that keep them from ever halting a villager: a door changes no voxel, and nothing that walks
 * by the pathfinder can see one.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { BlockId } from '../src/voxel/blocks';
import { DOOR_PROP, doorStyle, findDoorway, placeDoors, type DoorSeed } from '../src/voxel/doors/doorways';
import { DOOR, DoorField } from '../src/voxel/doors/field';
import { BUILTIN_DOORS, DOOR_DIMS, doorCenter, doorFront, leafBoxes } from '../src/voxel/doors/model';
import { MAX_SWING, OPEN_SWING, SWING_TIME, collisionBoxes, getDoor, swingAngle } from '../src/voxel/gear';
import { findPath, isStandable } from '../src/npc/Pathfinder';
import { getProp } from '../src/voxel/props/catalog';
import { VoxelWorld } from '../src/voxel/VoxelWorld';
import { buildRealm, type Realm } from './helpers/realmWorld';
import { hashWorld } from './helpers/worldHash';

const SOURCES = import.meta.glob('../src/npc/{NpcBody,Pathfinder,VillageRuntime}.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

const seedAt = (x: number, y: number, z: number, rot: 0 | 1 | 2 | 3 = 0, size: '3x4' | '4x5' = '3x4'): DoorSeed => ({
  at: { x, y, z, rot }, style: 'village_timber_door', size, prefabId: -1, owner: 'Test Hut', place: null, settlement: 0,
});
const settle = (f: DoorField, seconds = 2): void => {
  for (let i = 0; i < seconds * 60; i++) f.step(1 / 60);
};

describe('the built-in door model', () => {
  it('swings exactly as the art pack does', () => {
    expect(BUILTIN_DOORS.max).toBe(MAX_SWING);
    expect(BUILTIN_DOORS.rest).toBe(OPEN_SWING);
    expect(BUILTIN_DOORS.time).toEqual(SWING_TIME);
    for (const style of ['open', 'shut', 'kick'] as const)
      for (const from of [0, 0.4, OPEN_SWING, MAX_SWING])
        for (let t = 0; t <= 1.3; t += 0.05) expect(BUILTIN_DOORS.swing(t, style, from)).toBeCloseTo(swingAngle(t, style, from), 10);
  });

  it('puts its leaves where the pack puts them, at every turn and angle', () => {
    for (const size of ['3x4', '4x5'] as const) {
      const def = getDoor('lacquer_pavilion_door', size);
      for (const rot of [0, 1, 2, 3] as const)
        for (const angle of [0, 0.5, OPEN_SWING, MAX_SWING]) {
          const at = { x: 10, y: 4, z: 20, rot };
          const mine = leafBoxes(size, at, angle, def.thickness), theirs = collisionBoxes(def, at, angle);
          expect(mine.length).toBe(theirs.length);
          for (let i = 0; i < mine.length; i++)
            for (const k of ['x', 'y', 'z'] as const) {
              expect(mine[i].min[k]).toBeCloseTo(theirs[i].min[k], 9);
              expect(mine[i].max[k]).toBeCloseTo(theirs[i].max[k], 9);
            }
        }
    }
  });

  it('a shut door fills its doorway and an open one clears the middle', () => {
    const at = { x: 0, y: 0, z: 0, rot: 0 as const };
    const shut = leafBoxes('3x4', at, 0, 0.2);
    expect(Math.min(...shut.map((b) => b.min.x))).toBeCloseTo(0, 6);
    expect(Math.max(...shut.map((b) => b.max.x))).toBeCloseTo(3, 6);
    const open = leafBoxes('3x4', at, OPEN_SWING, 0.2);
    for (const b of open) expect(b.max.x < 0.5 || b.min.x > 2.5).toBe(true);
    // Both leaves swing inwards: away from the front (+Z at rot 0).
    for (const b of open) expect(b.max.z).toBeLessThanOrEqual(0.25);
  });
});

describe('DoorField', () => {
  const field = (): DoorField => new DoorField(BUILTIN_DOORS, [seedAt(10, 4, 20), seedAt(40, 4, 20, 1), seedAt(300, 4, 300)]);

  it('E opens a shut door and shuts an open one, and the prompt says which', () => {
    const f = field();
    expect(f.verb(0)).toBe('open');
    expect(f.interact(0)).toBe('open');
    expect(f.verb(0)).toBe('shut');
    settle(f);
    expect(f.doors[0].angle).toBeCloseTo(OPEN_SWING, 6);
    expect(f.activeCount).toBe(0);
    expect(f.interact(0)).toBe('shut');
    settle(f);
    expect(f.doors[0].angle).toBe(0);
    expect(f.verb(0)).toBe('open');
  });

  it('a kick from the front bursts it right round; from inside it only rattles', () => {
    const f = field(), c = f.doors[0].center, out = doorFront(f.doors[0].seed.at);
    expect(f.inFront(0, c.x + out.x * 2, c.z + out.z * 2)).toBe(true);
    expect(f.inFront(0, c.x - out.x * 2, c.z - out.z * 2)).toBe(false);
    expect(f.kick(0, false)).toBe('rattle');
    expect(f.doors[0].rattle).toBe(DOOR.rattleTime);
    settle(f);
    expect(f.doors[0].angle).toBe(0);
    expect(f.kick(0, true)).toBe('burst');
    settle(f);
    expect(f.doors[0].angle).toBeCloseTo(MAX_SWING, 6);
  });

  it('opens for a villager and shuts behind the last one through', () => {
    const f = field(), c = f.doors[0].center;
    f.holdNear(c.x, c.y, c.z + 1.5);
    expect(f.doors[0].motion?.style).toBe('open');
    for (let i = 0; i < 180; i++) {
      f.holdNear(c.x, c.y, c.z - 1 + i * 0.01);
      f.step(1 / 60);
    }
    expect(f.doors[0].angle).toBeCloseTo(OPEN_SWING, 6);
    settle(f, 0.5);
    expect(f.doors[0].angle).toBeCloseTo(OPEN_SWING, 6); // still lingering
    settle(f, 3);
    expect(f.doors[0].angle).toBe(0);
    expect(f.activeCount).toBe(0);
    // A door the player opened by hand is not shut by a passer-by.
    f.interact(0);
    settle(f);
    f.holdNear(c.x, c.y, c.z);
    settle(f, 4);
    expect(f.doors[0].angle).toBeCloseTo(OPEN_SWING, 6);
    // A body on another floor does not work it.
    const g = field();
    g.holdNear(c.x, c.y + 6, c.z);
    expect(g.doors[0].motion).toBeNull();
  });

  it('pushes a body out of a shut leaf and lets it through an open door', () => {
    const f = field(), c = f.doors[0].center, out = { x: 0, z: 0 };
    expect(f.resolve(c.x, c.y, c.z - 0.45, 0.35, 1.8, out)).toBe(true);
    expect(Math.abs(out.z)).toBeGreaterThan(0);
    expect(f.resolve(c.x, c.y, c.z + 2, 0.35, 1.8, out)).toBe(false);
    f.interact(0);
    settle(f);
    for (let z = c.z + 2; z >= c.z - 3; z -= 0.1) expect(f.resolve(c.x, c.y, z, 0.35, 1.8, out)).toBe(false);
  });

  it('stops a bolt on a shut leaf, and passes it through an open doorway or over the lintel', () => {
    const f = field(), c = f.doors[0].center;
    const hit = f.segmentHit(c.x, c.y + 1.2, c.z + 4, c.x, c.y + 1.2, c.z - 4);
    expect(hit?.id).toBe(0);
    expect(hit!.z).toBeGreaterThan(c.z - 0.6);
    expect(hit!.z).toBeLessThan(c.z + 0.1);
    expect(f.segmentHit(c.x, c.y + 4.5, c.z + 4, c.x, c.y + 4.5, c.z - 4)).toBeNull();
    f.interact(0);
    settle(f);
    expect(f.segmentHit(c.x, c.y + 1.2, c.z + 4, c.x, c.y + 1.2, c.z - 4)).toBeNull();
  });

  it('a broken door blocks nothing and answers nothing until it is mended', () => {
    const f = field(), c = f.doors[0].center, out = { x: 0, z: 0 };
    f.interact(0);
    f.setBroken(0, true);
    expect(f.activeCount).toBe(0);
    expect(f.boxes(0)).toEqual([]);
    expect(f.interact(0)).toBeNull();
    expect(f.kick(0, true)).toBeNull();
    expect(f.nearest(c.x, c.y, c.z + 1)).toBeNull();
    expect(f.resolve(c.x, c.y, c.z - 0.45, 0.35, 1.8, out)).toBe(false);
    f.holdNear(c.x, c.y, c.z);
    expect(f.doors[0].motion).toBeNull();
    f.setBroken(0, false);
    expect(f.doors[0].angle).toBe(0);
    expect(f.nearest(c.x, c.y, c.z + 1)?.id).toBe(0);
  });

  it('finds doors by place without looking at the whole world, and steps only what moves', () => {
    const f = field();
    expect(f.near(11, 20, 5).map((d) => d.id)).toEqual([0]);
    expect(f.near(300, 300, 5).map((d) => d.id)).toEqual([2]);
    expect(f.near(150, 150, 5)).toEqual([]);
    expect(f.nearest(11.5, 4, 21)?.id).toBe(0);
    expect(f.nearest(11.5, 4, 26)).toBeNull();
    expect(f.activeCount).toBe(0);
    f.interact(2);
    expect(f.activeCount).toBe(1);
  });

  it('saves the doors that stand open and puts them back; a reset shuts everything', () => {
    const f = field();
    f.interact(0);
    settle(f);
    f.kick(1, true); // still swinging when saved: it is saved where it will come to rest
    const saved = f.serialize();
    expect(saved).toEqual([[0, Math.round(OPEN_SWING * 1e4) / 1e4], [1, Math.round(MAX_SWING * 1e4) / 1e4]]);
    const g = field();
    g.restore(JSON.parse(JSON.stringify(saved)));
    g.restore([[99, 1], [2, NaN], [2, 9]]);
    expect(g.doors[0].angle).toBeCloseTo(OPEN_SWING, 3);
    expect(g.doors[1].angle).toBeCloseTo(MAX_SWING, 3);
    expect(g.doors[2].angle).toBe(MAX_SWING); // clamped
    g.resetIn(0, 0, 30, 30);
    expect(g.doors[0].angle).toBe(0);
    expect(g.doors[1].angle).toBeGreaterThan(0);
    g.reset();
    expect(g.serialize()).toEqual([]);
  });
});

describe('which doorways get a door', () => {
  /** A hut: a 9 x 9 stone box with a `w` x `h` gap in its +Z wall (front), floor at y 3. */
  const hut = (w: number, h: number): VoxelWorld => {
    const world = new VoxelWorld(32, 16, 32);
    for (let x = 0; x < 32; x++) for (let z = 0; z < 32; z++) world.setBlock(x, 3, z, BlockId.Stone);
    for (let x = 10; x <= 18; x++)
      for (let z = 10; z <= 18; z++)
        for (let y = 4; y <= 10; y++) if (x === 10 || x === 18 || z === 10 || z === 18 || y === 10) world.setBlock(x, y, z, BlockId.Stone);
    const x0 = 14 - Math.floor(w / 2);
    for (let x = x0; x < x0 + w; x++) for (let y = 4; y < 4 + h; y++) world.setBlock(x, y, 18, BlockId.Air);
    return world;
  };

  it('takes a 3 x 4 and a 4 x 5 doorway, front facing out of the building', () => {
    const a = findDoorway(hut(3, 4), { x: 14, y: 4, z: 22 }, { x: 14, y: 4, z: 14 });
    expect(a).toMatchObject({ x: 13, y: 4, z: 18, rot: 0, width: 3, height: 4 });
    const b = findDoorway(hut(4, 5), { x: 14, y: 4, z: 22 }, { x: 14, y: 4, z: 14 });
    expect(b).toMatchObject({ x: 12, y: 4, z: 18, rot: 0, width: 4, height: 5 });
  });

  it('leaves every other opening alone', () => {
    for (const [w, h] of [[2, 4], [5, 4], [3, 3], [3, 6], [7, 5]]) expect(findDoorway(hut(w, h), { x: 14, y: 4, z: 22 }, { x: 14, y: 4, z: 14 })).toBeNull();
  });

  it('chooses the style by who owns the door', () => {
    expect(doorStyle('forge', 'Red Anvil Hall', '3x4')).toBe('fortress_iron_gate');
    expect(doorStyle('farmstead', 'Farmstead', '3x4')).toBe('village_timber_door');
    expect(doorStyle('teahouse', 'Plum Blossom Teahouse', '3x4')).toBe('lacquer_pavilion_door');
    expect(doorStyle(null, 'Gorge Watchtower', '3x4')).toBe('fortress_iron_gate');
    expect(doorStyle('forge', 'Anything', '4x5')).toBe('lacquer_pavilion_door');
  });
});

describe('doors of the generated realm', () => {
  let realm: Realm;
  beforeAll(() => {
    realm = buildRealm();
  }, 120_000);

  it('hangs a door in both towns, each with a prop that keeps its books', () => {
    const { m } = realm;
    expect(m.doors.length).toBeGreaterThanOrEqual(12);
    for (const s of m.settlements) expect(m.doors.filter((d) => d.settlement === s.id).length).toBeGreaterThanOrEqual(5);
    const seen = new Set<number>();
    for (const d of m.doors) {
      const prop = m.props.props[d.prop];
      expect(prop.propId).toBe(DOOR_PROP[d.size]);
      expect(prop.tag).toBe('door');
      expect(prop.cells).toEqual([]);
      expect(getProp(prop.propId).category).toBe('door');
      expect(seen.has(d.prop)).toBe(false);
      seen.add(d.prop);
      // Owned by a registered building, so the Village Builders mend it with the wall.
      expect(d.prefabId).toBeGreaterThanOrEqual(0);
      expect(prop.prefabId).toBe(d.prefabId);
      // The prop's box is the doorway.
      const c = doorCenter(d.size, d.at), b = m.props.boundsOf(d.prop);
      expect((b.min.x + b.max.x) / 2).toBeCloseTo(c.x, 6);
      expect((b.min.z + b.max.z) / 2).toBeCloseTo(c.z, 6);
      expect(b.max.y - b.min.y).toBe(DOOR_DIMS[d.size].height);
    }
  });

  it('writes no voxel: the world with doors is the world without them', () => {
    const { world, prefabs, m } = realm, before = hashWorld(world);
    const again = placeDoors(world, prefabs, m.settlements);
    // (The Mountain Dojo lists its own doors: they are its blueprint's, not looked for in a settlement.)
    const dojo = m.mountainDojo?.prefabs ?? [];
    expect(m.doors.filter((d) => dojo.includes(d.owner))).toHaveLength(m.mountainDojo?.doors.length ?? 0);
    expect(again).toEqual(m.doors.filter((d) => !dojo.includes(d.owner)).map(({ prop: _prop, ...seed }) => seed));
    // Every door prop shattered and restored, every door worked: still not one voxel changed.
    const field = new DoorField(BUILTIN_DOORS, m.doors);
    for (const d of m.doors) {
      m.props.shatter(d.prop);
      field.kick(field.byProp(d.prop)!.id, true);
    }
    settle(field);
    m.props.reset();
    expect(hashWorld(world)).toBe(before);
  });

  it('every doorway is a clear walk for the pathfinder whatever the door is doing', () => {
    const { world, m } = realm;
    const field = new DoorField(BUILTIN_DOORS, m.doors);
    for (const d of field.doors) {
      const { at, size } = d.seed, w = DOOR_DIMS[size].width, f = doorFront(at), across = at.rot % 2 === 1;
      // The sill cells themselves...
      for (let i = 0; i < w; i++) expect(isStandable(world, at.x + (across ? 0 : i), at.y, at.z + (across ? i : 0))).toBe(true);
      // ...and a walk from two cells outside to two cells inside, with the door shut.
      const mid = Math.floor(w / 2), sx = at.x + (across ? 0 : mid), sz = at.z + (across ? mid : 0);
      const outside = { x: sx + Math.round(f.x * 2), y: at.y, z: sz + Math.round(f.z * 2) }, inside = { x: sx - Math.round(f.x * 2), y: at.y, z: sz - Math.round(f.z * 2) };
      if (!isStandable(world, outside.x, outside.y, outside.z) || !isStandable(world, inside.x, inside.y, inside.z)) continue;
      expect(d.angle).toBe(0);
      const path = findPath(world, outside, inside);
      expect(path.reachable, `${d.seed.owner} door`).toBe(true);
      expect(path.cells.length).toBeLessThanOrEqual(8);
    }
  });

  it('nothing that walks a villager knows doors exist', () => {
    for (const [file, text] of Object.entries(SOURCES)) expect(/doors?\//i.test(text) || /DoorField/.test(text), file).toBe(false);
    expect(Object.keys(SOURCES).length).toBe(3);
  });
});
