/**
 * Save and load: the file is plain data, the voxel half is only what differs from the generated
 * world, a loaded session is the saved one (voxels, cracks, props, doors, commissions, sims,
 * societies) and carries on as it would have, and a file that cannot be loaded changes nothing.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { loadRealm, saveRealm, checkRealmSave } from '../src/bridge/realmSave';
import { WorldBridge } from '../src/bridge/WorldBridge';
import { Realm } from '../src/npc/realm/Realm';
import { ChiefDesk } from '../src/npc/society/Desk';
import { PLAYER_LIMITS, SAVE_FORMAT, SAVE_VERSION, checkPlayer, compose, migrate, notPlain, saveFileName, validate, type SaveFile } from '../src/save/SaveGame';
import { DAY, PLAYER } from '../src/sim';
import { createWorldSim } from '../src/sim/world';
import { blast } from '../src/voxel/blast';
import { BlockId } from '../src/voxel/blocks';
import { DoorField } from '../src/voxel/doors/field';
import { BUILTIN_DOORS } from '../src/voxel/doors/model';
import { Durability } from '../src/voxel/Durability';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { ALL_PREFABS, registerStamp, rotatedDims, stampBlueprint, surfaceOriginY } from '../src/voxel/prefabs';
import { MEADOWS } from '../src/voxel/Terrain';
import { LooseProps } from '../src/voxel/props/loose';
import {
  StampLog, checkVoxelSave, fingerprintMismatch, fromBase64, loadVoxels, saveVoxels, toBase64, worldFingerprint, type VoxelParts, type VoxelSaveData,
} from '../src/voxel/VoxelSave';
import { VoxelWorld } from '../src/voxel/VoxelWorld';
import { buildRealm } from './helpers/realmWorld';

const SOURCES = import.meta.glob('../src/{save,bridge,voxel}/{SaveGame,saveIO,realmSave,VoxelSave}.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

const EMERALD = 0;
const DT = 1 / 30;

// ------------------------------------------------------------------ the pieces

describe('base64', () => {
  it('round-trips every length and refuses what is not base64', () => {
    for (let n = 0; n < 70; n++) {
      const bytes = new Uint8Array(n);
      for (let i = 0; i < n; i++) bytes[i] = (i * 73 + n * 31) & 255;
      const text = toBase64(bytes);
      expect(text.length % 4).toBe(0);
      expect([...fromBase64(text)]).toEqual([...bytes]);
    }
    expect(toBase64(new Uint8Array([77, 97, 110]))).toBe('TWFu');
    expect(toBase64(new Uint8Array([77, 97]))).toBe('TWE=');
    expect(toBase64(new Uint8Array([77]))).toBe('TQ==');
    expect(() => fromBase64('TWF')).toThrow();
    expect(() => fromBase64('TW!u')).toThrow();
    expect(() => fromBase64('=WFu')).toThrow();
  });
});

function small(): VoxelWorld {
  const w = new VoxelWorld(48, 32, 48);
  w.fill(0, 0, 0, 47, 7, 47, BlockId.Stone);
  w.fill(0, 8, 0, 47, 8, 47, BlockId.Grass);
  w.fill(10, 9, 10, 14, 13, 10, BlockId.WoodPlank);
  w.seal();
  return w;
}

describe('the voxel diff', () => {
  it('an untouched world saves no chunk, and a chunk put back saves none either', () => {
    const w = small();
    expect(w.exportEdits()).toEqual([]);
    w.setBlock(12, 11, 10, BlockId.Air);
    expect(w.exportEdits().length).toBe(1);
    w.setBlock(12, 11, 10, BlockId.WoodPlank);
    expect(w.editedChunks().length).toBe(1); // written, but the same again
    expect(w.exportEdits()).toEqual([]);
  });

  it('lays saved chunks over a fresh world and gets the same world', () => {
    const a = small(), b = small();
    a.carveSphere(12, 10, 10, 3);
    a.fill(30, 9, 30, 33, 20, 33, BlockId.Cobble);
    a.fill(16, 16, 16, 31, 31, 31, BlockId.Brick); // one whole chunk, uniform
    const edits = a.exportEdits();
    expect(edits.length).toBeGreaterThan(2);
    for (let i = 1; i < edits.length; i++) expect(edits[i][0]).toBeGreaterThan(edits[i - 1][0]);
    expect(b.importEdits(edits)).toBeGreaterThan(0);
    expect(b.hash()).toBe(a.hash());
    expect(b.exportEdits().map(([k, d]) => [k, [...d]])).toEqual(edits.map(([k, d]) => [k, [...d]]));
    // The sealed world is still underneath.
    b.restoreBox({ x: 0, y: 0, z: 0 }, { x: 47, y: 31, z: 47 });
    expect(b.hash()).toBe(small().hash());
  });

  it('refuses a chunk that cannot belong to the world before it writes anything', () => {
    const a = small(), b = small();
    a.carveSphere(12, 10, 10, 3);
    const edits = a.exportEdits();
    const before = b.hash();
    expect(() => b.importEdits([...edits, [99999, edits[0][1]]])).toThrow();
    expect(() => b.importEdits([...edits, [1, new Uint8Array([0, 5, 1])]])).toThrow();
    expect(b.hash()).toBe(before);
  });

  it('the pristine hash names the generated world and ignores what happened since', () => {
    const a = small(), b = small();
    expect(a.pristineHash()).toBe(b.pristineHash());
    a.carveSphere(12, 10, 10, 3);
    expect(a.pristineHash()).toBe(b.pristineHash());
    const c = new VoxelWorld(48, 32, 48);
    c.fill(0, 0, 0, 47, 7, 47, BlockId.Stone);
    c.fill(0, 8, 0, 47, 8, 47, BlockId.Dirt);
    c.seal();
    expect(c.pristineHash()).not.toBe(a.pristineHash());
  });
});

describe('going back to what generation registered', () => {
  it('truncate forgets later prefabs and gives the generated ones their voxels back', () => {
    const w = small();
    const reg = new PrefabRegistry(w);
    const ground = reg.register('Ground', { x: 0, y: 8, z: 0 }, { x: 47, y: 8, z: 47 }, 'ground');
    const wall = reg.register('Wall', { x: 10, y: 9, z: 10 }, { x: 14, y: 13, z: 10 });
    const total = ground.totalVoxels;
    reg.mark();
    expect(reg.generated).toBe(2);
    // A later building takes a patch of the ground for its floor.
    for (let x = 20; x <= 24; x++) for (let z = 20; z <= 24; z++) reg.release(x, 8, z);
    w.fill(20, 8, 20, 24, 8, 24, BlockId.WoodPlank);
    w.fill(20, 9, 20, 24, 12, 20, BlockId.Plaster);
    const hut = reg.register('Hut', { x: 20, y: 8, z: 20 }, { x: 24, y: 12, z: 24 });
    expect(hut.id).toBe(2);
    expect(reg.prefabAt(22, 8, 22)?.name).toBe('Hut');
    expect(ground.totalVoxels).toBe(total - 25);
    w.setBlock(22, 10, 20, BlockId.Air);
    expect(hut.missingVoxels).toBe(1);

    reg.truncate();
    w.restoreBox({ x: 0, y: 0, z: 0 }, { x: 47, y: 31, z: 47 });
    reg.resync();
    expect(reg.prefabs.map((p) => p.name)).toEqual(['Ground', 'Wall']);
    expect(reg.prefabAt(22, 8, 22)?.name).toBe('Ground');
    expect(reg.prefabAt(22, 10, 20)).toBeNull();
    expect(ground.totalVoxels).toBe(total);
    expect(reg.totalMissing()).toBe(0);
    expect(wall.missingVoxels).toBe(0);
    // And the next building gets the id the first one had.
    expect(reg.register('Shed', { x: 30, y: 8, z: 30 }, { x: 31, y: 8, z: 31 }).id).toBe(2);
    reg.truncate();
    expect(reg.prefabs.length).toBe(2);
  });
});

// ------------------------------------------------------------------ one whole session

interface Session {
  loose: LooseProps;
  world: VoxelWorld;
  prefabs: PrefabRegistry;
  parts: VoxelParts;
  realm: Realm;
  manifest: ReturnType<typeof buildRealm>['m'];
}

function session(): Session {
  const r = buildRealm();
  for (const s of r.m.settlements) s.nodes.watch();
  r.prefabs.mark();
  const durability = new Durability(r.world);
  const doors = new DoorField(BUILTIN_DOORS, r.m.doors);
  r.m.props.onChange((prop, shattered) => {
    const d = prop.tag === 'door' ? doors.byProp(prop.id) : null;
    if (d) doors.setBroken(d.id, shattered);
  });
  const loose = new LooseProps(r.world, r.m.props);
  const parts: VoxelParts = { world: r.world, prefabs: r.prefabs, durability, props: r.m.props, doors, stamps: new StampLog(), loose };
  const realm = new Realm(r.world, r.prefabs, r.m.settlements, r.m.props, { seed: 1, expansionsPerUpdate: 4000, durability });
  return { loose, world: r.world, prefabs: r.prefabs, parts, realm, manifest: r.m };
}

function run(realm: Realm, minutes: number): void {
  realm.clock.speedIndex = 4;
  const target = realm.world.state.minute + minutes;
  let guard = 0;
  while (realm.world.state.minute < target && guard++ < 400000) realm.update(DT);
}

function composeOf(s: Session): SaveFile {
  return compose({
    app: 'test', generator: worldFingerprint(s.parts), realm: s.realm.save(),
    player: { pos: [128.5, 9, 150.5], yaw: 0.5, pitch: -0.1, hp: 80, qi: 40, strain: 10, activeSlot: 3 },
    voxel: saveVoxels(s.parts),
  });
}

function load(s: Session, file: SaveFile): void {
  s.realm.load(file.realm);
  loadVoxels(s.parts, file.voxel);
  s.realm.resyncNodes();
}

/** Everything a session holds besides the sims, as comparable data. */
function stateOf(s: Session) {
  return {
    world: s.world.hash(),
    durability: s.parts.durability.serialize(),
    shattered: s.parts.props.serialize(),
    loose: s.loose.serialize(),
    away: s.parts.props.props.filter((p) => p.away).map((p) => p.id),
    doors: s.parts.doors.serialize(),
    broken: s.parts.doors.doors.filter((d) => d.broken).map((d) => d.id),
    stamps: s.parts.stamps.serialize(),
    prefabs: s.prefabs.prefabs.map((p) => `${p.id}:${p.name}:${p.totalVoxels}:${p.missingVoxels}`),
    minute: s.realm.world.state.minute,
    realm: s.realm.wb.hash(),
  };
}

describe('a session, saved and loaded', () => {
  let A: Session, B: Session;
  let file: SaveFile, text: string;
  let lotId = -1, doorId = -1, brokenDoor = -1, kicked = -1, smashed = -1;
  let saved: ReturnType<typeof stateOf>;

  beforeAll(() => {
    A = session();
    B = session();
    const { world, prefabs, manifest, realm, parts } = A;
    const town = manifest.settlements[EMERALD], rt = realm.town(EMERALD)!.runtime, sim = rt.sim;
    realm.hydrate(EMERALD);
    run(realm, 150); // 08:00: the day shift is at work

    // A rocket in the bakery wall: a hole, and cracked blocks round it.
    const bakery = prefabs.prefabs.find((p) => p.name === town.places.bakery.prefab)!;
    blast(world, parts.durability, { x: bakery.max.x + 0.5, y: 12, z: (bakery.min.z + bakery.max.z) / 2 }, 4.2, 60);
    rt.blame();
    // A door left open, another blown off its hinges, and a table in pieces.
    const quiet = parts.doors.doors.filter((d) => !d.broken);
    doorId = quiet[0].id;
    parts.doors.interact(doorId);
    for (let i = 0; i < 120; i++) parts.doors.step(1 / 60);
    brokenDoor = quiet[quiet.length - 1].id;
    parts.props.shatter(parts.doors.doors[brokenDoor].prop);
    const table = parts.props.props.find((p) => p.tag !== 'door' && !p.shattered && p.cells.length > 0 && p.x > town.layout.bounds!.x0 && p.x < town.layout.bounds!.x1)!;
    parts.props.shatter(table.id);
    // A crate kicked across the yard and left where it came to rest, and another kicked and then broken.
    // (A crate by the notice board: nobody keeps the board, so it lies there until the builders get
    // to it. One kicked over at the inn would be back on its spot before the session is saved.)
    const crates = parts.props.props.filter((p) => A.loose.isLoose(p.id) && !p.shattered && p.id !== table.id);
    kicked = crates.find((p) => p.propId === 'wooden_crate' && p.place === 'board')!.id;
    smashed = crates.find((p) => p.propId === 'wooden_stool')!.id;
    expect(A.loose.launch(kicked, 5, 4, 3)).toBe(true);
    expect(A.loose.launch(smashed, -4, 4, 2)).toBe(true);
    for (let i = 0; i < 1200 && A.loose.awakeCount > 0; i++) A.loose.step(1 / 60);
    expect(A.loose.awakeCount).toBe(0);
    expect(parts.props.breakLoose(smashed)).not.toBeNull();
    // The Chief (the player, here) orders a house on the North Meadow: a staked lot for the builders.
    sim.abdicate(PLAYER);
    const bp = ALL_PREFABS.filter((p) => p.placement !== 'underground' && p.category === 'home').sort((p, q) => p.dims.x * p.dims.z - q.dims.x * q.dims.z)[0];
    const meadow = MEADOWS[0], at = { x: meadow.x0 + 12, z: meadow.z0 + 8 };
    const y = surfaceOriginY(world, bp, at.x, at.z, 0);
    const stamp = stampBlueprint(world, bp, { x: at.x, y, z: at.z }, 0);
    const lot = registerStamp(prefabs, world, stamp, bp.name);
    parts.stamps.record({ blueprint: bp.id, origin: [at.x, y, at.z], rot: 0, name: bp.name });
    lotId = lot.id;
    const layer = world.sizeX * world.sizeZ;
    for (const i of stamp.voxels.keys()) {
      const vy = Math.floor(i / layer), rem = i - vy * layer, vz = Math.floor(rem / world.sizeX);
      world.setBlock(rem - vz * world.sizeX, vy, vz, BlockId.Air);
    }
    const dims = rotatedDims(bp.dims, 0);
    sim.chiefCommission({ prefabId: lot.id, name: bp.name, x: at.x + dims.x / 2, z: at.z + dims.z / 2, voxels: lot.missingVoxels });
    rt.pump();
    run(realm, 90); // the builders have started on both jobs
    // A disciple of the mountain school: a manual read, a recipe set, a skill taught, a trail pack cleared.
    const arts = realm.world;
    expect(arts.joinSchool('cloud_crane').ok).toBe(true);
    expect(arts.readManual('cloud_crane', 'crane_1').ok).toBe(true);
    expect(arts.schoolSpar('cloud_crane', { kind: 'master', id: 'shen' }, true, 1).standing).toBe(13);
    sim.state.player.skills[0] = true;
    expect(arts.learnSkillForms()).toEqual(['qi_shockwave_slam']);
    expect(arts.setTechniqueSlot(2, { runes: ['thrust', 'forward', 'force'] }).ok).toBe(true);
    expect(arts.packCleared(1).standing).toBe(2);

    file = composeOf(A);
    text = JSON.stringify(file);
    // Crops, trees and veins are drawn from the sim; a half-cut row is a view of a farmer's
    // progress, not state. Draw A's as a loaded session draws them before comparing voxels.
    realm.resyncNodes();
    saved = stateOf(A);
  }, 120_000);

  it('the session has something of everything in it', () => {
    expect(file.voxel.chunks.length).toBeGreaterThan(4);
    expect(file.voxel.durability.length).toBeGreaterThan(0);
    expect(file.voxel.stamps.length).toBe(1);
    expect(file.voxel.props.shattered.length).toBe(3);
    expect(file.voxel.props.loose.length).toBe(1);
    expect(file.voxel.doors.some(([id]) => id === doorId)).toBe(true);
    const sim = A.realm.town(EMERALD)!.runtime.sim;
    expect(sim.state.jobs.some((j) => j.prefabId === lotId && j.mode === 'construct')).toBe(true);
    expect(sim.state.jobs.some((j) => j.prefabId !== lotId && j.prefabId >= 0)).toBe(true);
  });

  it('is plain JSON data and much smaller than the world', () => {
    expect(notPlain(file)).toBeNull();
    expect(JSON.parse(text)).toEqual(file);
    expect(file.format).toBe(SAVE_FORMAT);
    expect(file.version).toBe(SAVE_VERSION);
    const voxelBytes = JSON.stringify(file.voxel).length;
    expect(voxelBytes).toBeLessThan(A.world.sizeX * A.world.sizeY * A.world.sizeZ / 50);
    expect(notPlain({ a: [1, NaN] })).toBe('save.a[1]');
    expect(notPlain({ a: { b: undefined } })).toBe('save.a.b');
    expect(notPlain({ s: new Set([1]) })).toBe('save.s');
  });

  it('passes its own checks against a fresh copy of the generated world', () => {
    const v = validate(text, worldFingerprint(B.parts), (d) => checkVoxelSave(d, B.world));
    expect(v.ok, v.ok ? '' : v.reason).toBe(true);
  });

  it('loads into a fresh world as the session that was saved', () => {
    const v = validate(text, worldFingerprint(B.parts), (d) => checkVoxelSave(d, B.world));
    if (!v.ok) throw new Error(v.reason);
    load(B, v.file);
    expect(stateOf(B)).toEqual(saved);
    expect(B.realm.live.length).toBe(0); // bodies come back with the next stream
    expect(B.prefabs.prefabs[lotId].missingVoxels).toBeGreaterThan(0);
    expect(B.parts.doors.doors[brokenDoor].broken).toBe(true);
    // The kicked crate lies where it came to rest, off its home spot; the broken one is in pieces.
    const crate = B.parts.props.props[kicked], home = A.parts.props.props[kicked];
    for (const k of ['x', 'y', 'z'] as const) expect(crate.away!.pos[k]).toBeCloseTo(home.away!.pos[k], 2);
    expect(Math.hypot(crate.away!.pos.x - crate.x, crate.away!.pos.z - crate.z)).toBeGreaterThan(0.5);
    expect(file.voxel.props.loose.map((r) => r[0])).toEqual([kicked]);
    expect(B.parts.props.props[smashed].shattered).toBe(true);
    expect(file.voxel.props.shattered).toContain(smashed);
    // Saving it again writes the same file.
    const again = composeOf(B);
    expect(again.realm).toEqual(file.realm);
    expect(again.voxel.durability).toEqual(file.voxel.durability);
    expect(again.voxel.stamps).toEqual(file.voxel.stamps);
    expect(again.voxel.props).toEqual(file.voxel.props);
    expect(again.voxel.doors).toEqual(file.voxel.doors);
    expect(again.voxel.chunks).toEqual(saveVoxels(A.parts).chunks);
  });

  it('technique slots, school standing and the trail packs come back as they were saved', () => {
    const a = A.realm.world.state, b = B.realm.world.state;
    expect(b.player.techniques).toEqual({
      runes: ['slash', 'thrust', 'forward', 'force', 'scale'],
      forms: ['qi_shockwave_slam'],
      slots: [{ form: 'qi_shockwave_slam' }, null, { runes: ['thrust', 'forward', 'force'] }],
    });
    expect(b.player.schools.cloud_crane).toMatchObject({ standing: 15, rank: 0, manuals: ['crane_1'] });
    expect(b.player.schools).toEqual(a.player.schools);
    expect(b.wilds).toEqual(a.wilds);
    expect(b.wilds.packs.map((p) => p.clearedDay >= 0)).toEqual([false, true, false]);
    // A second win against the master the same day pays nothing in the loaded realm either.
    expect(B.realm.world.schoolSpar('cloud_crane', { kind: 'master', id: 'shen' }, true, 0).standing).toBe(0);
  });

  it('carries on: the builders finish the jobs the file had open, and the books balance', () => {
    const lot = B.prefabs.prefabs[lotId], before = lot.missingVoxels;
    const bakeryId = B.prefabs.prefabs.find((p) => p.name === B.manifest.settlements[EMERALD].places.bakery.prefab)!.id;
    expect(B.realm.town(EMERALD)!.runtime.sim.state.jobs.some((j) => j.prefabId === bakeryId)).toBe(true);
    const bakeryBefore = B.prefabs.prefabs[bakeryId].missingVoxels;
    expect(bakeryBefore).toBeGreaterThan(0);
    B.realm.hydrate(EMERALD);
    run(B.realm, DAY);
    expect(lot.missingVoxels).toBeLessThan(before);
    expect(B.prefabs.prefabs[bakeryId].missingVoxels).toBeLessThan(bakeryBefore);
    const snap = B.realm.world.snapshot();
    expect(snap.audit.coinOk, snap.audit.coinLine).toBe(true);
    expect(snap.audit.goodsOk).toBe(true);
    for (const a of B.realm.town(EMERALD)!.runtime.actors) expect(Number.isFinite(a.body.position.x + a.body.position.y + a.body.position.z)).toBe(true);
  }, 60_000);

  it('loads over a session that has moved on, commissions and all, and is the saved one again', () => {
    // B is a day further, with a second building of its own and fresh damage.
    const { world, prefabs, parts } = B;
    const bp = ALL_PREFABS.filter((p) => p.placement !== 'underground' && p.category === 'home').sort((p, q) => p.dims.x * p.dims.z - q.dims.x * q.dims.z)[0];
    const meadow = MEADOWS[0], at = { x: meadow.x0 + 12 + bp.dims.x + 4, z: meadow.z0 + 8 };
    const y = surfaceOriginY(world, bp, at.x, at.z, 0);
    registerStamp(prefabs, world, stampBlueprint(world, bp, { x: at.x, y, z: at.z }, 0), `${bp.name} II`);
    parts.stamps.record({ blueprint: bp.id, origin: [at.x, y, at.z], rot: 0, name: `${bp.name} II` });
    blast(world, parts.durability, { x: 128, y: 10, z: 150 }, 5, 420);
    // The crate is kicked on, a third is kicked for the first time, and the broken one is mended.
    const third = parts.props.props.find((p) => B.loose.isLoose(p.id) && !p.shattered && !p.away)!;
    B.loose.launch(kicked, -3, 4, -3);
    B.loose.launch(third.id, 3, 4, 0);
    for (let i = 0; i < 1200 && B.loose.awakeCount > 0; i++) B.loose.step(1 / 60);
    parts.props.restore(smashed);
    expect(prefabs.prefabs.length).toBe(prefabs.generated + 2);
    load(B, file);
    expect(prefabs.prefabs.length).toBe(prefabs.generated + 1);
    expect(stateOf(B)).toEqual(saved);
  });

  it('restores the whole world once per load, and loading twice is loading once', () => {
    const { world, parts } = B;
    const whole = (min: { x: number; y: number; z: number }, max: { x: number; y: number; z: number }): boolean =>
      min.x === 0 && min.y === 0 && min.z === 0 && max.x === world.sizeX - 1 && max.y === world.sizeY - 1 && max.z === world.sizeZ - 1;
    const spy = vi.spyOn(world, 'restoreBox');
    try {
      load(B, file);
      const once = stateOf(B);
      expect(once).toEqual(saved);
      // One pass over the whole world, then one over each commission's own box and no more.
      expect(spy.mock.calls.filter(([min, max]) => whole(min, max))).toHaveLength(1);
      expect(spy.mock.calls).toHaveLength(1 + file.voxel.stamps.length);
      const lot = B.prefabs.prefabs[lotId];
      for (const [min, max] of spy.mock.calls.filter(([a, b]) => !whole(a, b))) {
        expect(max.x - min.x).toBeLessThan(40);
        expect(max.z - min.z).toBeLessThan(40);
        expect(min.x <= lot.max.x && max.x >= lot.min.x && min.z <= lot.max.z && max.z >= lot.min.z).toBe(true);
      }
      spy.mockClear();
      load(B, file);
      expect(stateOf(B)).toEqual(once);
      expect(spy.mock.calls.filter(([min, max]) => whole(min, max))).toHaveLength(1);
      expect(saveVoxels(parts).chunks).toEqual(saveVoxels(A.parts).chunks);
      // A save without commissions restores nothing besides that one pass.
      spy.mockClear();
      loadVoxels(parts, { ...file.voxel, stamps: [] });
      expect(spy.mock.calls).toHaveLength(1);
      expect(whole(spy.mock.calls[0][0], spy.mock.calls[0][1])).toBe(true);
    } finally {
      spy.mockRestore();
    }
    load(B, file);
    expect(stateOf(B)).toEqual(saved);
  });

  it('a file from another world, a damaged file or a newer one is refused with a reason', () => {
    const now = worldFingerprint(B.parts);
    const check = (d: unknown): string | null => checkVoxelSave(d, B.world);
    const reason = (t: string): string => {
      const v = validate(t, now, check);
      return v.ok ? 'ok' : v.reason;
    };
    const edit = (fn: (f: SaveFile) => void): string => {
      const f = JSON.parse(text) as SaveFile;
      fn(f);
      return JSON.stringify(f);
    };
    expect(reason('not json {')).toMatch(/not JSON/);
    expect(reason('[1,2]')).toMatch(/not a save/);
    expect(reason(JSON.stringify({ format: 'other' }))).toMatch(/not a DaoVoxelLab save/);
    expect(reason(edit((f) => { f.version = SAVE_VERSION + 1; }))).toMatch(/newer build/);
    expect(reason(edit((f) => { f.generator.pristine ^= 1; }))).toMatch(/differently generated world.*Nothing was changed/);
    expect(reason(edit((f) => { f.generator.size[0] = 512; }))).toMatch(/another size/);
    expect(reason(edit((f) => { f.generator.props += 1; }))).toMatch(/other buildings and furniture/);
    expect(reason(edit((f) => { f.voxel.chunks[0][1] = f.voxel.chunks[0][1].slice(4); }))).toMatch(/damaged/);
    expect(reason(edit((f) => { f.voxel.chunks[0][0] = 1e9; }))).toMatch(/does not belong/);
    expect(reason(edit((f) => { f.voxel.stamps[0].blueprint = 'no_such_plan'; }))).toMatch(/no plan called 'no_such_plan'/);
    expect(reason(edit((f) => { (f.voxel as Partial<VoxelSaveData>).doors = undefined; }))).toMatch(/incomplete/);
    expect(reason(edit((f) => { (f.player as { pos: unknown }).pos = [1, 2]; }))).toMatch(/position/);
    expect(reason(edit((f) => { (f.player as { hp: unknown }).hp = 'full'; }))).toMatch(/lost a vital/);
    expect(reason(edit((f) => { (f.realm as { world: unknown }).world = null; }))).toMatch(/no world/);
    expect(reason(text)).toBe('ok');
    expect(fingerprintMismatch(null, now)).toMatch(/does not say/);
    expect(checkRealmSave({ world: {}, bridge: { state: {}, towns: [] }, host: { seed: 1, acc: 1.5 } })).toMatch(/clock/);
  });

  it('a player outside the world, with a vital out of range or on no hotbar slot is refused with its own reason', () => {
    const now = worldFingerprint(B.parts), [sx, sy, sz] = now.size;
    const before = stateOf(B);
    const reason = (fn: (p: SaveFile['player']) => void): string => {
      const f = JSON.parse(text) as SaveFile;
      fn(f.player);
      const v = validate(JSON.stringify(f), now, (d) => checkVoxelSave(d, B.world));
      return v.ok ? 'ok' : v.reason;
    };
    // Position: 0 <= x < sizeX, 0 <= y < sizeY, 0 <= z < sizeZ.
    expect(reason((p) => { p.pos[0] = -0.5; })).toMatch(/outside the world \(x = -0\.5.*under 768\).*Nothing was changed/);
    expect(reason((p) => { p.pos[0] = sx; })).toMatch(/outside the world \(x = 768/);
    expect(reason((p) => { p.pos[1] = -1; })).toMatch(/outside the world \(y = -1/);
    expect(reason((p) => { p.pos[1] = sy; })).toMatch(/outside the world \(y = 64.*under 64\)/);
    expect(reason((p) => { p.pos[2] = sz + 100; })).toMatch(/outside the world \(z = 484/);
    expect(reason((p) => { p.pos[2] = -3; })).toMatch(/outside the world \(z = -3/);
    expect(reason((p) => { p.pos = [0, 0, 0]; })).toBe('ok');
    expect(reason((p) => { p.pos = [sx - 0.01, sy - 0.01, sz - 0.01]; })).toBe('ok');
    // Vitals: 0 .. max.
    expect(reason((p) => { p.hp = -1; })).toMatch(/HP is negative \(-1\)/);
    expect(reason((p) => { p.hp = 100.5; })).toMatch(/HP is above its maximum \(100\.5 of 100\)/);
    expect(reason((p) => { p.qi = -0.25; })).toMatch(/Qi is negative/);
    expect(reason((p) => { p.qi = 1e6; })).toMatch(/Qi is above its maximum \(1000000 of 100\)/);
    expect(reason((p) => { p.strain = -2; })).toMatch(/Strain is negative/);
    expect(reason((p) => { p.strain = 101; })).toMatch(/Strain is above its maximum \(101 of 100\)/);
    expect(reason((p) => { p.hp = 0; p.qi = 0; p.strain = 0; })).toBe('ok');
    expect(reason((p) => { p.hp = 100; p.qi = 100; p.strain = 100; })).toBe('ok');
    // The active slot: an integer slot of the hotbar.
    expect(reason((p) => { p.activeSlot = 2.5; })).toMatch(/active slot is not a slot of the hotbar \(2\.5; the slots are 0 to 4\)/);
    expect(reason((p) => { p.activeSlot = -1; })).toMatch(/active slot is not a slot/);
    expect(reason((p) => { p.activeSlot = 5; })).toMatch(/active slot is not a slot/);
    expect(reason((p) => { p.activeSlot = 0; })).toBe('ok');
    expect(reason((p) => { p.activeSlot = 4; })).toBe('ok');
    // The limits are the running build's: a longer hotbar or a larger pool is the caller's to say.
    const roomy = { ...PLAYER_LIMITS, maxHp: 250, slots: 8 };
    const f = JSON.parse(text) as SaveFile;
    f.player.hp = 240;
    f.player.activeSlot = 7;
    expect(validate(JSON.stringify(f), now, (d) => checkVoxelSave(d, B.world)).ok).toBe(false);
    expect(validate(JSON.stringify(f), now, (d) => checkVoxelSave(d, B.world), roomy).ok).toBe(true);
    expect(checkPlayer({ ...f.player, pos: [1, 2, 3] }, [4, 4, 4], roomy)).toBeNull();
    expect(checkPlayer({ ...f.player, pos: [1, 2, 4] }, [4, 4, 4], roomy)).toMatch(/z = 4/);
    // Refusing is all it did.
    expect(stateOf(B)).toEqual(before);
  });

  it('a realm that cannot be restored throws before the running one is let go', () => {
    const before = stateOf(B);
    const bad = JSON.parse(text) as SaveFile;
    (bad.realm.world as { sims: unknown[] }).sims = [];
    expect(() => B.realm.load(bad.realm)).toThrow();
    expect(stateOf(B)).toEqual(before);
  });
});

// ------------------------------------------------------------------ the realm alone, far ahead

// ------------------------------------------------------------------ a commission keeps its town's look

describe("a commission keeps its town's palette", () => {
  const REDSTONE = 1;

  /** An FNV-1a hash of every voxel in a box. */
  function boxHash(world: VoxelWorld, min: { x: number; y: number; z: number }, max: { x: number; y: number; z: number }): number {
    let h = 0x811c9dc5;
    for (let y = min.y; y <= max.y; y++)
      for (let z = min.z; z <= max.z; z++)
        for (let x = min.x; x <= max.x; x++) h = Math.imul(h ^ world.getBlock(x, y, z), 0x01000193) >>> 0;
    return h;
  }

  /** The first stretch of dead flat Gorge floor with nothing built on it. */
  function openGround(s: Session, side: number): { x0: number; z0: number; x1: number; z1: number } {
    const b = s.manifest.settlements[REDSTONE].layout.bounds!;
    for (let z = b.z0; z + side <= b.z1; z += 2)
      for (let x = b.x0; x + side <= b.x1; x += 2) {
        const y0 = s.world.surfaceY(x, z);
        let free = true;
        for (let dz = 0; dz < side && free; dz++)
          for (let dx = 0; dx < side && free; dx++) {
            const at = s.prefabs.prefabAt(x + dx, y0 - 1, z + dz);
            if (s.world.surfaceY(x + dx, z + dz) !== y0 || (at && at.kind !== 'ground')) free = false;
          }
        if (free) return { x0: x, z0: z, x1: x + side - 1, z1: z + side - 1 };
      }
    throw new Error('Redstone Gorge has no open ground left');
  }

  it('a house ordered in Redstone Gorge is raised in redstone, saved with its theme and loaded in it', () => {
    const A = session(), B = session();
    const town = A.manifest.settlements[REDSTONE], rt = A.realm.town(REDSTONE)!.runtime, sim = rt.sim;
    expect(town.name).toBe('Redstone Gorge');
    expect(town.palette).toBe('redstone_slate');
    expect(A.manifest.settlements[EMERALD].palette).toBeUndefined();
    A.realm.hydrate(REDSTONE);
    sim.abdicate(PLAYER);
    const view = { open: false, serial: 0, title: '', subtitle: '', sections: [], footer: '' };
    const soc = {
      ctx: { world: A.world, voxel: { prefabs: A.prefabs, manifest: town, stamps: A.parts.stamps }, audio: { play() {} }, input: { rawPressed: () => false, pressed: () => false }, player: { state: { position: { x: 0, y: 0, z: 0 } } } },
      runtime: rt, hud: { desk: view, talk: { open: false } }, vhud: { board: { open: false }, prompt: null },
      setMouse() {}, placeAt: () => null,
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const desk = new ChiefDesk(soc as any);
    // The Gorge has no meadow of its own yet (its Chief is told "no open ground"): give the desk a
    // stretch of the open floor to build on. That floor is registered as the town's ground tiles,
    // which a meadow never is, so the desk's keep-clear list is emptied for this one order.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (desk as any).sites.push({ name: 'North Terrace', ...openGround(A, 28) });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (desk as any).taken = () => [];

    const before = A.prefabs.prefabs.length;
    const order = desk.commission('peasant_cottage_rect', 0);
    expect(order.ok, order.reason).toBe(true);
    const lot = A.prefabs.prefabs[before];
    const record = A.parts.stamps.serialize()[0];
    expect(record.remap).toBe('redstone_slate');
    // The builders raise it (here: every block at once, as the registry remembers it).
    A.prefabs.repairPrefab(lot.id, Infinity);
    expect(lot.missingVoxels).toBe(0);
    const built = boxHash(A.world, lot.min, lot.max);

    // The same plan as the catalog draws it, on the same spot of an untouched world, is another building.
    const C = session();
    const bp = ALL_PREFABS.find((p) => p.id === record.blueprint)!;
    const origin = { x: record.origin[0], y: record.origin[1], z: record.origin[2] };
    registerStamp(C.prefabs, C.world, stampBlueprint(C.world, bp, origin, record.rot as 0 | 1 | 2 | 3), bp.name);
    C.parts.stamps.record({ blueprint: bp.id, origin: record.origin, rot: record.rot, name: bp.name });
    const drawn = boxHash(C.world, lot.min, lot.max);
    expect(drawn).not.toBe(built);

    // Saved and loaded into a fresh world, it is the redstone one, block for block.
    const file = composeOf(A);
    const v = validate(JSON.stringify(file), worldFingerprint(B.parts), (d) => checkVoxelSave(d, B.world));
    if (!v.ok) throw new Error(v.reason);
    expect(v.file.voxel.stamps[0].remap).toBe('redstone_slate');
    load(B, v.file);
    expect(boxHash(B.world, lot.min, lot.max)).toBe(built);
    expect(B.prefabs.prefabs[lot.id].missingVoxels).toBe(0);
    expect(composeOf(B).voxel.stamps).toEqual(file.voxel.stamps);

    // A record without a theme (every save written before this) loads as drawn, as it always did.
    const old = composeOf(C);
    expect(old.voxel.stamps).toEqual([{ blueprint: bp.id, origin: record.origin, rot: record.rot, name: bp.name }]);
    expect('remap' in old.voxel.stamps[0]).toBe(false);
    expect(checkVoxelSave(old.voxel, B.world)).toBeNull();
    const D = session();
    load(D, old);
    expect(boxHash(D.world, lot.min, lot.max)).toBe(drawn);
    C.realm.resyncNodes(); // crops and trees are drawn from the sim, as a loaded session draws them
    expect(D.world.hash()).toBe(C.world.hash());
    // And a theme this build has never heard of is refused before anything is written.
    const odd = structuredClone(file);
    odd.voxel.stamps[0].remap = 'lapis_court';
    expect(checkVoxelSave(odd.voxel, C.world)).toMatch(/no palette called 'lapis_court'/);
  }, 120_000);
});

describe('the realm half, headless', () => {
  it('a realm restored from day 12 is on the same hash at day 40 as the one that never stopped', () => {
    const w = createWorldSim({ seed: 3 });
    const wb = new WorldBridge(w);
    wb.advance(11 * DAY + 600);
    const data = JSON.parse(JSON.stringify(saveRealm(w, wb, { seed: 3, acc: 0.25 }))) as ReturnType<typeof saveRealm>;
    expect(checkRealmSave(data)).toBeNull();
    expect(notPlain(data)).toBeNull();
    const r = loadRealm(data);
    expect(r.wb.hash()).toBe(wb.hash());
    expect(saveRealm(r.world, r.wb, { seed: 3, acc: 0.25 })).toEqual(data);
    wb.advance(28 * DAY);
    r.wb.advance(28 * DAY);
    expect(r.world.state.minute).toBe(w.state.minute);
    expect(r.wb.hash()).toBe(wb.hash());
    expect(r.wb.chronicleText(1)).toBe(wb.chronicleText(1));
    const a = r.world.audit();
    expect(a.balanced).toBe(true);
    expect(a.coinDrift).toBe(0);
  }, 20_000);
});

// ------------------------------------------------------------------ versions, names, purity

describe('the file format', () => {
  it('names the file by the day and walks old versions forward', () => {
    expect(saveFileName(37)).toBe('daovoxellab-day-37.json');
    expect(saveFileName(0)).toBe('daovoxellab-day-1.json');
    const f: Record<string, unknown> = { version: SAVE_VERSION };
    migrate(f);
    expect(f.version).toBe(SAVE_VERSION);
    expect(() => migrate({ version: SAVE_VERSION + 3 })).toThrow(/newer build/);
    expect(() => migrate({ version: 0 })).toThrow();
    expect(() => migrate({})).toThrow();
  });

  it('only saveIO touches the browser, and nothing here reaches the network or localStorage', () => {
    const file = (name: string): string => {
      const key = Object.keys(SOURCES).find((k) => k.endsWith(`/${name}.ts`));
      if (!key) throw new Error(`no source for ${name}`);
      return SOURCES[key].replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    };
    for (const pure of ['SaveGame', 'realmSave', 'VoxelSave']) {
      const code = file(pure);
      expect(code, pure).not.toMatch(/\bdocument\b|\bwindow\b|\bBlob\b|from 'three'|Math\.random|Date\.now|performance\./);
    }
    for (const name of ['SaveGame', 'realmSave', 'VoxelSave', 'saveIO']) expect(file(name), name).not.toMatch(/\bfetch\(|XMLHttpRequest|localStorage|sessionStorage|indexedDB|WebSocket/);
    expect(file('saveIO')).toMatch(/createObjectURL/);
    expect(file('saveIO')).toMatch(/revokeObjectURL/);
  });
});
