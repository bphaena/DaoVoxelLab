/**
 * The 3D society layer's headless parts (Step 3): who witnesses what, where a commissioned building
 * can stand, the Chronicle & Web view, and the Chief's order turning into a real building raised by
 * real builders on a real meadow.
 */
import { describe, expect, it } from 'vitest';
import { SocialBridge } from '../src/bridge';
import { ChiefDesk, buildable, facing } from '../src/npc/society/Desk';
import { FILTERS, buildChronicle, chronicleMatches } from '../src/npc/society/chronicle';
import { findPlot, sideToward } from '../src/npc/society/plots';
import { EARSHOT, WITNESS, pickWitnesses, placeAt, type Onlooker } from '../src/npc/society/witness';
import { VillageRuntime } from '../src/npc/VillageRuntime';
import { DAY, PLAYER, coinTotal, createVillageSim, goodsBalanced, type SimEvent } from '../src/sim';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { StampLog } from '../src/voxel/VoxelSave';
import { generateRegion } from '../src/voxel/RegionGenerator';
import { MEADOWS } from '../src/voxel/Terrain';
import { VoxelWorld } from '../src/voxel/VoxelWorld';
import { BlockId } from '../src/voxel/blocks';
import { ALL_PREFABS, OUTWARD, rotateSide } from '../src/voxel/prefabs';

// ---------------------------------------------------------------------------- witnesses

const person = (vid: number, x: number, z: number, o: Partial<Onlooker> = {}): Onlooker => ({ vid, x, y: 10, z, awake: true, place: null, ...o });
const open = () => true;
const walled = () => false;

describe('who saw it', () => {
  const scene = { x: 100, y: 10, z: 100, place: null };

  it('anyone close notices, walls or not; far needs a clear line of sight', () => {
    const people = [person(1, 104, 100), person(2, 120, 100), person(3, 160, 100)];
    expect(pickWitnesses(scene, people, walled)).toEqual([1]);
    expect(pickWitnesses(scene, people, open)).toEqual([1, 2]);
  });

  it('the sleeping and the skipped never witness', () => {
    const people = [person(1, 101, 100, { awake: false }), person(2, 102, 100), person(3, 103, 100)];
    expect(pickWitnesses(scene, people, open, WITNESS, [3])).toEqual([2]);
  });

  it('sharing the building counts even across the room and behind a screen', () => {
    const inside = { x: 100, y: 10, z: 100, place: 'inn' };
    const people = [person(1, 112, 100, { place: 'inn' }), person(2, 112, 100, { place: 'bakery' }), person(3, 112, 100)];
    expect(pickWitnesses(inside, people, walled)).toEqual([1]);
  });

  it('noise does not carry through many floors', () => {
    const people = [person(1, 101, 100, { y: 10 + WITNESS.nearHeight + 3 })];
    expect(pickWitnesses(scene, people, walled)).toEqual([]);
  });

  it('nearest first, and sight is asked eye-to-scene', () => {
    const calls: number[][] = [];
    const sight = (...a: number[]) => (calls.push(a), true);
    const people = [person(7, 125, 100), person(4, 115, 100), person(9, 103, 100)];
    expect(pickWitnesses(scene, people, sight)).toEqual([9, 4, 7]);
    expect(calls.length).toBe(2); // the near one needed no ray
    expect(calls[0][1]).toBeCloseTo(11.5); // eye height
    expect(calls[0].slice(3)).toEqual([100, 11, 100]);
  });

  it('words carry less far than explosions', () => {
    const people = [person(1, 105, 100), person(2, 114, 100)];
    expect(pickWitnesses(scene, people, open, EARSHOT)).toEqual([1]);
    expect(pickWitnesses(scene, people, open, WITNESS)).toEqual([1, 2]);
  });

  it('a point is inside a building only within its footprint and storeys', () => {
    const rects = [{ id: 'inn', x0: 10, z0: 10, x1: 20, z1: 20, y0: 8, y1: 14 }];
    expect(placeAt(rects, 15, 10, 15)).toBe('inn');
    expect(placeAt(rects, 25, 10, 15)).toBeNull();
    expect(placeAt(rects, 15, 30, 15)).toBeNull();
  });
});

// ---------------------------------------------------------------------------- plots

describe('where a building can stand', () => {
  const meadow = { x0: 0, z0: 0, x1: 60, z1: 40 };

  it('takes the free spot nearest town', () => {
    const p = findPlot(meadow, 10, 8, [], { x: 30, z: 200 });
    expect(p).not.toBeNull();
    expect(p!.z + 8 - 1).toBeLessThanOrEqual(meadow.z1 - 2); // inset from the edge
    expect(p!.z).toBeGreaterThanOrEqual(meadow.z1 - 2 - 8 - 1); // hard against the town side
    expect(Math.abs(p!.x + 5 - 30)).toBeLessThanOrEqual(2);
  });

  it('never touches what is already built, margin included', () => {
    const first = findPlot(meadow, 10, 8, [], { x: 30, z: 200 })!;
    const taken = [{ x0: first.x, z0: first.z, x1: first.x + 9, z1: first.z + 7 }];
    const second = findPlot(meadow, 10, 8, taken, { x: 30, z: 200 })!;
    expect(second).not.toBeNull();
    const gapX = Math.max(taken[0].x0 - (second.x + 9), second.x - taken[0].x1);
    const gapZ = Math.max(taken[0].z0 - (second.z + 7), second.z - taken[0].z1);
    expect(Math.max(gapX, gapZ)).toBeGreaterThan(3);
  });

  it('says no when the meadow is too small or full', () => {
    expect(findPlot({ x0: 0, z0: 0, x1: 10, z1: 10 }, 20, 20, [], { x: 0, z: 0 })).toBeNull();
    expect(findPlot(meadow, 10, 8, [{ x0: -5, z0: -5, x1: 70, z1: 50 }], { x: 0, z: 0 })).toBeNull();
  });

  it('doors face town', () => {
    expect(sideToward({ x: 0, z: 0 }, { x: 3, z: 50 })).toEqual({ x: 0, z: 1 });
    expect(sideToward({ x: 0, z: 0 }, { x: -40, z: 5 })).toEqual({ x: -1, z: 0 });
    for (const bp of ALL_PREFABS) {
      const door = bp.sockets.find((s) => s.kind === 'door');
      if (!door) continue;
      const r = facing(bp, { x: 120, z: 40 }, { x: 128, z: 120 });
      expect(OUTWARD[rotateSide(door.side, r)]).toEqual({ x: 0, z: 1 });
    }
  });

  it('the catalog offers only what a village crew can raise above ground', () => {
    const list = buildable(9000);
    expect(list.length).toBeGreaterThanOrEqual(25);
    for (const e of list) {
      expect(e.bp.placement).not.toBe('underground');
      expect(e.voxels).toBeGreaterThan(0);
      expect(e.voxels).toBeLessThanOrEqual(9000);
    }
    expect(buildable(400).every((e) => e.voxels <= 400)).toBe(true);
    expect(list[0].bp.category).toBe('home'); // homes first, bandit dens last
  });
});

// ---------------------------------------------------------------------------- chronicle & web

function village(seed = 7) {
  const sim = createVillageSim({ seed });
  const bridge = new SocialBridge(sim);
  return { sim, bridge };
}

function live(b: { sim: ReturnType<typeof createVillageSim>; bridge: SocialBridge }, minutes: number): SimEvent[] {
  const all: SimEvent[] = [];
  for (let m = 0; m < minutes; m++) {
    b.sim.tick(1);
    const ev = b.sim.drainEvents();
    b.bridge.ingest(ev);
    b.bridge.sync();
    b.bridge.drain();
    for (const e of ev) all.push(e);
  }
  return all;
}

describe('Chronicle & Web', () => {
  it('filters nest: drama and involving-you are slices of everything', () => {
    const b = village();
    b.bridge.setPlayerPlace('plaza');
    live(b, 2 * DAY);
    b.bridge.jobDone('hauling timber', [5, 6, 12]);
    b.bridge.assault(3, [2, 4]);
    live(b, 120);
    const soc = b.bridge.social;
    const all = buildChronicle(b.bridge, 'all', 5000), drama = buildChronicle(b.bridge, 'drama', 5000), you = buildChronicle(b.bridge, 'you', 5000);
    expect(all.total).toBe(soc.chronicle.length);
    expect(all.lines.length).toBe(soc.chronicle.length);
    expect(drama.lines.length).toBeLessThan(all.lines.length);
    expect(you.lines.length).toBeGreaterThan(0);
    expect(you.lines.length).toBeLessThan(all.lines.length);
    expect(you.lines.length).toBe(soc.chronicle.filter((e) => chronicleMatches(e, 'you', soc.playerId)).length);
    // newest first
    expect(all.lines[0].text).toBe(soc.chronicle[soc.chronicle.length - 1].text);
    expect(FILTERS).toEqual(['drama', 'you', 'all']);
  });

  it('shows the web, every villager\'s regard, the seat and the docket', () => {
    const b = village();
    live(b, DAY);
    b.sim.fileCase({ suspect: 1, charge: 'embezzlement', label: 'skimming the treasury', severity: 80, evidence: 3, reporter: PLAYER });
    live(b, 10);
    const view = buildChronicle(b.bridge, 'drama');
    expect(view.regard.length).toBe(17);
    expect(view.regard.map((r) => r.name)).toContain('Steward Wen Zhu');
    expect(view.voters).toBe(17);
    expect(view.bonds.length).toBeGreaterThan(3); // the cast starts with siblings, friends and one feud
    expect(view.bonds.some((l) => /rival/.test(l.text))).toBe(true);
    expect(view.seat[0]).toMatch(/Elder Bai Songhe/);
    expect(view.court.join(' ')).toMatch(/Steward Wen Zhu/);
    expect(view.court.join(' ')).toMatch(/skimming the treasury/);
  });

  it('once you hold the seat, the tab says so', () => {
    const b = village();
    live(b, 60);
    b.sim.abdicate(PLAYER, 'stepdown');
    live(b, 10);
    expect(buildChronicle(b.bridge, 'all').seat[0]).toMatch(/You/);
  });
});

// ---------------------------------------------------------------------------- the Chief's order

function embodied(seed = 1) {
  const world = new VoxelWorld(256, 64, 256);
  const prefabs = new PrefabRegistry(world);
  const manifest = generateRegion(world, prefabs);
  manifest.nodes.watch();
  const rt = new VillageRuntime(world, prefabs, manifest, { seed, expansionsPerUpdate: 4000 });
  const bridge = new SocialBridge(rt.sim);
  const stamps = new StampLog();
  const view = { open: false, serial: 0, title: '', subtitle: '', sections: [], footer: '' };
  const soc = {
    ctx: { world, voxel: { prefabs, manifest, stamps }, audio: { play() {} }, input: { rawPressed: () => false, pressed: () => false }, player: { state: { position: { x: 0, y: 0, z: 0 } } } },
    runtime: rt, bridge, hud: { desk: view, talk: { open: false } }, vhud: { board: { open: false }, prompt: null },
    setMouse() {}, placeAt: () => null,
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const desk = new ChiefDesk(soc as any);
  return { world, prefabs, rt, desk, view };
}

describe("the Chief's order becomes a building", () => {
  it('only the Chief may sit at the desk', () => {
    const { rt, desk } = embodied();
    expect(desk.canOpen()).toBe(false);
    expect(desk.commission('peasant_cottage_rect').ok).toBe(false); // the sim refuses the order
    expect(rt.sim.state.office.commissions.length).toBe(0);
    rt.sim.abdicate(PLAYER, 'stepdown');
    expect(desk.canOpen()).toBe(true);
    expect(desk.openDesk()).toBe(true);
  });

  it('stakes an empty lot on the meadow, and the builders raise every block of it', () => {
    const { world, prefabs, rt, desk, view } = embodied();
    const S = rt.sim.state;
    rt.speedIndex = 4;
    while (S.minute % DAY < 8 * 60) rt.update(1 / 30); // the day shift is up
    rt.sim.abdicate(PLAYER, 'stepdown');
    const before = prefabs.prefabs.length;

    const r = desk.commission('peasant_cottage_rect', 0);
    expect(r.ok).toBe(true);
    expect(prefabs.prefabs.length).toBe(before + 1);
    const info = prefabs.prefabs[before];
    const c = S.office.commissions[0];
    expect(c.prefabId).toBe(info.id);
    expect(c.state).toBe('building');
    // On the North Meadow, clear of the edge.
    const m = MEADOWS[0];
    expect(info.min.x).toBeGreaterThanOrEqual(m.x0);
    expect(info.max.x).toBeLessThanOrEqual(m.x1);
    expect(info.min.z).toBeGreaterThanOrEqual(m.z0);
    expect(info.max.z).toBeLessThanOrEqual(m.z1);
    // A staked lot: the registry knows the whole building, and none of it stands yet.
    expect(info.totalVoxels).toBeGreaterThan(200);
    expect(info.missingVoxels).toBe(info.totalVoxels);
    expect(c.voxels).toBe(info.totalVoxels);
    const job = S.jobs.find((j) => j.prefabId === info.id)!;
    expect(job.mode).toBe('construct');
    expect(job.missing).toBe(info.totalVoxels);
    // One order at a time.
    expect(desk.commission('woodland_cabin', 0).ok).toBe(false);

    desk.openDesk();
    expect(view.sections.map((s: { cap: string }) => s.cap)).toEqual(['THE PURSE', 'WANTS & BOUNTIES', 'THE CELL & THE COURT', 'COMMISSION A BUILDING']);

    let done = false, guard = 0;
    rt.speedIndex = 4;
    rt.onSimEvents = (events) => {
      for (const e of events) if (e.type === 'commissionDone' && e.prefabId === info.id) done = true;
    };
    while (!done && guard++ < 400000) rt.update(1 / 30);
    expect(done).toBe(true);
    expect(c.state).toBe('done');
    expect(info.missingVoxels).toBe(0);
    // It is really there: solid blocks inside the footprint.
    let solid = 0;
    for (let y = info.min.y; y <= info.max.y; y++)
      for (let z = info.min.z; z <= info.max.z; z++)
        for (let x = info.min.x; x <= info.max.x; x++) if (world.getBlock(x, y, z) !== BlockId.Air) solid++;
    expect(solid).toBeGreaterThanOrEqual(info.totalVoxels);
    // The wood came from the barn and the wages from the treasury: nothing was conjured.
    expect(coinTotal(S)).toBe(rt.sim.coinExpected);
    expect(goodsBalanced(S)).toBe(true);
    // A second building goes beside it, not on top of it.
    const r2 = desk.commission('woodland_cabin', 0);
    expect(r2.ok).toBe(true);
    const second = prefabs.prefabs[prefabs.prefabs.length - 1];
    const apartX = Math.max(info.min.x - second.max.x, second.min.x - info.max.x);
    const apartZ = Math.max(info.min.z - second.max.z, second.min.z - info.max.z);
    expect(Math.max(apartX, apartZ)).toBeGreaterThanOrEqual(3);
  }, 240000);

  it('the desk drives the sim: tax by decree, a bounty, a pardon', () => {
    const { rt, desk } = embodied();
    const sim = rt.sim, S = sim.state;
    sim.abdicate(PLAYER, 'stepdown');
    desk.openDesk();
    desk.command('tax:4');
    expect(S.office.taxOverride).toBe(4);
    desk.command('tax:-1');
    expect(S.office.taxOverride).toBe(-1);
    desk.command('bounty:ore');
    expect(S.office.bounties).toContain('ore');
    desk.command('bounty:ore');
    expect(S.office.bounties).not.toContain('ore');
    const id = sim.fileCase({ suspect: 9, charge: 'theft', label: 'stealing bread', severity: 40, evidence: 3, reporter: PLAYER });
    expect(id).toBeGreaterThan(0);
    desk.command('pardon:9');
    expect(S.justice.cases.find((c) => c.id === id)!.state).toBe('closed');
    expect(coinTotal(S)).toBe(sim.coinExpected);
  });
});
