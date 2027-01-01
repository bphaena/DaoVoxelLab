/**
 * Voxel durability: hardness tiers, the sparse store, and the blast / chip carve paths.
 *
 * Destruction is power against hardness. These tests pin the tier table, `effective`, the
 * crack stages, the store's bookkeeping, and the shot-count table of the M1 plan (§8.3) cell
 * for cell: how many launcher shots of each tier it takes to breach each kind of wall.
 */
import { describe, expect, it } from 'vitest';
import { BLOCK_POWER, CRATER } from '../src/combat/combatMath';
import { GUARDIAN } from '../src/npc/monsters/brains';
import { DEFAULT_TUNING } from '../src/tuning';
import { DEFAULT_BLAST_POWER, blast, chip, type BlastStats } from '../src/voxel/blast';
import { BLOCKS, BLOCK_COUNT, BlockId, INDESTRUCTIBLE } from '../src/voxel/blocks';
import { COLUMN_LOADED, COLUMN_SIZE, COLUMN_UNLOADED, ChunkStreamer } from '../src/voxel/ChunkStreamer';
import { DURABILITY_CAP, Durability } from '../src/voxel/Durability';
import { BLAST_CORE, BLAST_EDGE, BLOCK_HARDNESS, BLOCK_MAX_TENTHS, TIERS, blastProfile, crackStage, effective, type TierName } from '../src/voxel/hardness';
import { VoxelWorld } from '../src/voxel/VoxelWorld';

const B = BlockId;
const T1 = BLOCK_POWER.launcherT1, T2 = BLOCK_POWER.launcherT2, T3 = BLOCK_POWER.launcherT3;

/** A world with a wall of `id` in the plane x = 32 (one voxel thick, 31 wide, 27 tall) and nothing else. */
function wallWorld(id: BlockId, thick = 1): { world: VoxelWorld; durability: Durability; centre: { x: number; y: number; z: number } } {
  const world = new VoxelWorld(64, 32, 64);
  world.fillRaw(32, 2, 16, 32 + thick - 1, 28, 46, id);
  return { world, durability: new Durability(world), centre: { x: 32, y: 15, z: 31 } };
}

/** The blast centre a rocket gives a hit square on the wall's middle voxel. */
const AIM = { x: 32.5, y: 15.5, z: 31.5 };

/** Radius of the disc with as many cells as the hole in the wall's plane. */
function holeRadius(world: VoxelWorld): number {
  let n = 0;
  for (let y = 2; y <= 28; y++) for (let z = 16; z <= 46; z++) if (world.getBlock(32, y, z) === B.Air) n++;
  return Math.sqrt(n / Math.PI);
}

describe('hardness table', () => {
  it('covers every block id, and the indestructible tier is the INDESTRUCTIBLE table', () => {
    expect(BLOCK_COUNT).toBe(46);
    expect(BLOCKS).toHaveLength(BLOCK_COUNT);
    expect(BLOCK_HARDNESS).toHaveLength(BLOCK_COUNT);
    expect(BLOCK_MAX_TENTHS).toHaveLength(BLOCK_COUNT);
    for (let id = 0; id < BLOCK_COUNT; id++) {
      const tier = BLOCK_HARDNESS[id];
      expect(tier, BLOCKS[id].name).toBe(TIERS[tier.name]);
      expect(tier.indestructible, BLOCKS[id].name).toBe(id === B.Air || INDESTRUCTIBLE[id] === 1);
      expect(BLOCK_MAX_TENTHS[id]).toBe(tier.hp * 10);
    }
  });

  it('keeps the plan numbers for each tier', () => {
    expect(TIERS.earth).toMatchObject({ hp: 20, armor: 0, melee: false });
    expect(TIERS.light).toMatchObject({ hp: 30, armor: 0, melee: true });
    expect(TIERS.medium).toMatchObject({ hp: 120, armor: 8, melee: true });
    expect(TIERS.heavy).toMatchObject({ hp: 600, armor: 40, melee: false });
    expect(TIERS.warded).toMatchObject({ hp: 900, armor: 80, melee: false });
  });

  it('puts each block in the tier the plan gives it (rock is Medium)', () => {
    const members = (name: TierName): BlockId[] => BLOCK_HARDNESS.map((t, id) => (t.name === name ? id : -1)).filter((id) => id >= 0);
    expect(members('indestructible')).toEqual([B.Air, B.Bedrock, B.Barrier]);
    expect(members('earth')).toEqual([
      B.Grass, B.Dirt, B.BambooLeaves, B.PineLeaves, B.BlossomLeaves, B.Sand, B.Water, B.TilledSoil, B.WheatSprout, B.WheatGreen, B.WheatRipe, B.Sapling, B.RedSand,
    ]);
    expect(members('light')).toEqual([B.Plaster, B.PlasterWarm, B.WoodPlank, B.PaperScreen, B.Lantern, B.SpiritLantern, B.Bamboo, B.TrainingPost, B.Thatch, B.Crate]);
    expect(members('medium')).toEqual([
      B.Stone, B.Cobble, B.CobbleMossy, B.PlazaTile, B.WoodDark, B.Vermilion, B.RoofSlate, B.RoofRidge, B.GoldTrim, B.PineTrunk, B.IronOre, B.CaveStone,
      B.SpiritCrystal, B.Brick, B.OvenGlow, B.RedRock, B.RedRockDark,
    ]);
    expect(members('heavy')).toEqual([B.IronBlock, B.FortressStone]);
    expect(members('warded')).toEqual([B.WardedWall]);
  });

  it('the two siege blocks are solid, opaque-coloured and do not glow', () => {
    expect(B.FortressStone).toBe(44);
    expect(B.WardedWall).toBe(45);
    for (const id of [B.FortressStone, B.WardedWall]) {
      expect(BLOCKS[id]).toMatchObject({ id, solid: true, transparent: false, emissive: 0, indestructible: false, foliage: false });
      expect(BLOCKS[id].color).toBeGreaterThan(0);
    }
  });
});

describe('effective', () => {
  it('a blast loses the armor and nothing more; below the armor it does nothing', () => {
    expect(effective(60, TIERS.light, 'blast')).toBe(60);
    expect(effective(60, TIERS.medium, 'blast')).toBe(52);
    expect(effective(60, TIERS.heavy, 'blast')).toBe(20);
    expect(effective(60, TIERS.warded, 'blast')).toBe(0);
    expect(effective(90, TIERS.warded, 'blast')).toBe(10);
    expect(effective(1e9, TIERS.indestructible, 'blast')).toBe(0);
  });

  it('melee keeps a 10 % floor on blocks it can mark: "barely chips"', () => {
    expect(effective(6, TIERS.light, 'melee')).toBe(6);
    // A Bronze Jian on stone: 0.6 a swing, 200 swings to get through one block.
    expect(effective(6, TIERS.medium, 'melee')).toBeCloseTo(0.6, 10);
    expect(Math.ceil(TIERS.medium.hp / effective(6, TIERS.medium, 'melee'))).toBe(200);
    expect(effective(2, TIERS.medium, 'melee')).toBeCloseTo(0.2, 10);
    // Above the armor the plain difference wins.
    expect(effective(24, TIERS.medium, 'melee')).toBe(16);
  });

  it('melee never touches earth, Heavy, Warded or indestructible blocks', () => {
    for (const tier of [TIERS.earth, TIERS.heavy, TIERS.warded, TIERS.indestructible]) expect(effective(1e6, tier, 'melee'), tier.name).toBe(0);
  });

  it('never returns a negative number or NaN', () => {
    for (const tier of Object.values(TIERS))
      for (const kind of ['melee', 'blast'] as const)
        for (const power of [0, -5, NaN, Infinity, 0.0001, 79.9]) {
          const e = effective(power, tier, kind);
          expect(Number.isFinite(e) && e >= 0, `${tier.name} ${kind} ${power}`).toBe(true);
        }
  });

  it('a blast is full out to 70 % of its radius and 35 % at the edge', () => {
    expect(BLAST_CORE).toBe(0.7);
    expect(BLAST_EDGE).toBe(0.35);
    expect(blastProfile(0, 4)).toBe(1);
    expect(blastProfile(2.8, 4)).toBe(1);
    expect(blastProfile(3.4, 4)).toBeCloseTo(0.675, 10);
    expect(blastProfile(4, 4)).toBeCloseTo(0.35, 10);
    expect(blastProfile(9, 4)).toBe(0.35);
    expect(blastProfile(1, 0)).toBe(0);
  });
});

describe('block power table', () => {
  it('keeps the plan numbers', () => {
    expect(BLOCK_POWER.punch).toEqual({ kind: 'melee', power: 2, radius: 1 });
    expect(BLOCK_POWER.kick).toEqual({ kind: 'melee', power: 12, radius: 1 });
    expect(BLOCK_POWER.slam).toEqual({ kind: 'melee', power: 14, radius: 2 });
    expect(T1).toEqual({ kind: 'blast', power: 60, radius: 4.2 });
    expect(T2).toEqual({ kind: 'blast', power: 90, radius: 5.0 });
    expect(T3).toEqual({ kind: 'blast', power: 420, radius: 6.0 });
    expect(BLOCK_POWER.guardianSlam).toEqual({ kind: 'blast', power: 200, radius: 2.2 });
    expect(BLOCK_POWER.guardianCharge).toEqual({ kind: 'blast', power: 200, radius: 2.9 });
    expect(BLOCK_POWER.guardianBoulder).toEqual({ kind: 'blast', power: 200, radius: 3.0 });
    for (const k of ['swordWave', 'crescentWave', 'thunderPalm', 'guardBolt', 'masterFireball', 'masterSkyOrb', 'cultRune', 'stompRipple', 'leapLanding'] as const) {
      expect(BLOCK_POWER[k].power, k).toBe(0);
    }
  });

  it('CRATER is derived from it: a blast\'s radius, 0 for everything else', () => {
    expect(Object.keys(CRATER).sort()).toEqual(Object.keys(BLOCK_POWER).sort());
    for (const [k, v] of Object.entries(BLOCK_POWER)) expect(CRATER[k as keyof typeof CRATER], k).toBe(v.kind === 'blast' ? v.radius : 0);
    expect(Object.isFrozen(CRATER)).toBe(true);
  });

  it('agrees with the numbers the launcher and the Guardian are driven by', () => {
    expect(T1.radius).toBe(DEFAULT_TUNING.rocketBlastRadius);
    expect(BLOCK_POWER.guardianSlam.radius).toBe(GUARDIAN.slamCrater);
    expect(DEFAULT_BLAST_POWER).toBe(BLOCK_POWER.guardianCharge.power);
  });
});

describe('Durability: the sparse store', () => {
  it('a pristine block has no entry; damage cracks it through three stages and breaks it at zero', () => {
    const { world, durability: d, centre: c } = wallWorld(B.Plaster);
    expect(d.size).toBe(0);
    expect(d.stage(c.x, c.y, c.z)).toBe(0);
    expect(d.hp(c.x, c.y, c.z)).toBe(30);
    expect(d.damage(c.x, c.y, c.z, 6)).toBe('cracked');
    expect([d.size, d.hp(c.x, c.y, c.z), d.stage(c.x, c.y, c.z)]).toEqual([1, 24, 1]); // 80 %
    expect(d.damage(c.x, c.y, c.z, 6)).toBe('cracked');
    expect([d.hp(c.x, c.y, c.z), d.stage(c.x, c.y, c.z)]).toEqual([18, 2]); // 60 %
    expect(d.damage(c.x, c.y, c.z, 6)).toBe('cracked');
    expect([d.hp(c.x, c.y, c.z), d.stage(c.x, c.y, c.z)]).toEqual([12, 2]); // 40 %
    expect(d.damage(c.x, c.y, c.z, 6)).toBe('cracked');
    expect([d.hp(c.x, c.y, c.z), d.stage(c.x, c.y, c.z)]).toEqual([6, 3]); // 20 %
    expect(d.damage(c.x, c.y, c.z, 6)).toBe('broken');
    // Broken: the entry is gone, and carving is the caller's job.
    expect(d.size).toBe(0);
    expect(world.getBlock(c.x, c.y, c.z)).toBe(B.Plaster);
  });

  it('stage thresholds: above two thirds, above one third, at or below', () => {
    expect(crackStage(1200, 1200)).toBe(0);
    expect(crackStage(1199, 1200)).toBe(1);
    expect(crackStage(801, 1200)).toBe(1);
    expect(crackStage(800, 1200)).toBe(2);
    expect(crackStage(401, 1200)).toBe(2);
    expect(crackStage(400, 1200)).toBe(3);
    expect(crackStage(1, 1200)).toBe(3);
    expect(crackStage(5, 0)).toBe(0);
  });

  it('takes nothing for air, indestructible blocks, the bedrock layer, out of bounds or a dud amount', () => {
    const { world, durability: d, centre: c } = wallWorld(B.Stone);
    world.setBlock(5, 5, 5, B.Barrier);
    expect(d.damage(1, 1, 1, 50)).toBe('none'); // air
    expect(d.damage(5, 5, 5, 1e6)).toBe('none'); // barrier
    expect(d.damage(5, 0, 5, 1e6)).toBe('none'); // bedrock layer
    expect(d.damage(-1, 5, 5, 50)).toBe('none');
    expect(d.damage(5, 99, 5, 50)).toBe('none');
    for (const amount of [0, -3, NaN, Infinity, 0.04]) expect(d.damage(c.x, c.y, c.z, amount)).toBe('none');
    expect(d.size).toBe(0);
  });

  it('an entry dies when its voxel changes for any reason: a placed block is always pristine', () => {
    const { world, durability: d, centre: c } = wallWorld(B.Stone);
    const seen: number[] = [];
    d.onChange((ck) => seen.push(ck));
    d.damage(c.x, c.y, c.z, 100);
    d.damage(c.x, c.y + 1, c.z, 100);
    d.damage(c.x, c.y + 2, c.z, 100);
    expect(d.size).toBe(3);
    world.setBlock(c.x, c.y, c.z, B.Air); // carved
    expect(d.size).toBe(2);
    world.setBlock(c.x, c.y, c.z, B.Stone); // rebuilt
    expect(d.stage(c.x, c.y, c.z)).toBe(0);
    expect(d.hp(c.x, c.y, c.z)).toBe(120);
    world.setBlock(c.x, c.y + 1, c.z, B.Brick); // overwritten
    expect(d.size).toBe(1);
    expect(d.hp(c.x, c.y + 1, c.z)).toBe(120);
    // A write that changes nothing is not a change.
    world.setBlock(c.x, c.y + 2, c.z, B.Stone);
    expect(d.stage(c.x, c.y + 2, c.z)).toBe(3);
    const ck = world.chunkKey(c.x >> 4, c.y >> 4, c.z >> 4);
    expect(seen.length).toBe(5);
    expect(seen.every((k) => k === ck || k === world.chunkKey(c.x >> 4, (c.y + 1) >> 4, c.z >> 4))).toBe(true);
    // After dispose the world is no longer watched.
    d.dispose();
    world.setBlock(c.x, c.y + 2, c.z, B.Air);
    expect(d.size).toBe(1);
  });

  it('heal, healNear (nearest first, within budget), healBox, clearBox and crackedInBox', () => {
    const { durability: d } = wallWorld(B.Stone);
    for (let z = 20; z <= 40; z++) d.damage(32, 10, z, 50);
    expect(d.size).toBe(21);
    expect(d.heal(32, 10, 20)).toBe(true);
    expect(d.heal(32, 10, 20)).toBe(false);
    expect(d.heal(32, 11, 20)).toBe(false);
    expect(d.size).toBe(20);

    // Nearest first: four blocks around z = 30.5.
    expect(d.healNear({ x: 32.5, y: 10.5, z: 30.5 }, 6, 4)).toBe(4);
    expect([28, 29, 30, 31, 32].map((z) => d.stage(32, 10, z))).toEqual([0, 0, 0, 0, 2]);
    expect(d.healNear({ x: 32.5, y: 10.5, z: 30.5 }, 3, 99)).toBe(3); // only what is in reach: z = 27, 32 and 33
    expect(d.healNear({ x: 32.5, y: 10.5, z: 30.5 }, 3, 99)).toBe(0);
    expect(d.healNear({ x: 32.5, y: 10.5, z: 30.5 }, 0, 99)).toBe(0);
    expect(d.healNear({ x: 32.5, y: 10.5, z: 30.5 }, 6, 0)).toBe(0);
    expect(d.size).toBe(13);

    expect(d.crackedInBox({ x: 0, y: 0, z: 0 }, { x: 63, y: 31, z: 63 })).toBe(13);
    expect(d.crackedInBox({ x: 32, y: 10, z: 33 }, { x: 32, y: 10, z: 36 })).toBe(3);
    expect(d.crackedInBox({ x: 33, y: 10, z: 33 }, { x: 40, y: 10, z: 36 })).toBe(0);
    expect(d.healBox({ x: 32, y: 10, z: 33 }, { x: 32, y: 10, z: 36 })).toBe(3);
    expect(d.size).toBe(10);
    d.clearBox({ x: 30, y: 0, z: 37 }, { x: 34, y: 31, z: 63 });
    expect(d.size).toBe(6); // z = 21..26 are left
    expect(d.crackedInBox({ x: 0, y: 0, z: 0 }, { x: 63, y: 31, z: 26 })).toBe(6);
    d.clear();
    expect(d.size).toBe(0);
    expect(d.serialize()).toEqual([]);
  });

  it('inChunk hands out one chunk\'s entries under the chunk-local index', () => {
    const { world, durability: d } = wallWorld(B.Stone);
    d.damage(32, 15, 31, 30);
    d.damage(32, 17, 31, 100);
    const ck = world.chunkKey(2, 0, 1);
    const bucket = d.inChunk(ck)!;
    expect(bucket.size).toBe(1);
    expect(bucket.get((32 & 15) | ((31 & 15) << 4) | ((15 & 15) << 8))).toBe(900);
    expect(d.inChunk(world.chunkKey(2, 1, 1))!.size).toBe(1);
    expect(d.inChunk(world.chunkKey(0, 0, 0))).toBeUndefined();
    expect([...d.chunkKeys()].sort((a, b) => a - b)).toEqual([ck, world.chunkKey(2, 1, 1)]);
  });

  it('serialize round-trips, is JSON-stable, and drops entries that no longer fit their voxel', () => {
    const { world, durability: d } = wallWorld(B.Stone);
    for (let i = 0; i < 300; i++) d.damage(32, 2 + (i % 27), 16 + ((i * 7) % 31), 1 + (i % 110));
    const rows = d.serialize();
    const json = JSON.stringify(rows);
    const back = Durability.deserialize(world, JSON.parse(json) as number[][]);
    expect(back.size).toBe(d.size);
    expect(JSON.stringify(back.serialize())).toBe(json);
    for (let y = 2; y <= 28; y++) for (let z = 16; z <= 46; z++) expect(back.hp(32, y, z)).toBe(d.hp(32, y, z));

    // The same rows on a world where some of those voxels are gone or are something softer.
    const other = new VoxelWorld(64, 32, 64);
    other.fillRaw(32, 2, 16, 32, 14, 46, B.Stone);
    other.fillRaw(32, 15, 16, 32, 28, 46, B.Plaster);
    const partial = Durability.deserialize(other, rows);
    expect(partial.size).toBeGreaterThan(0);
    expect(partial.size).toBeLessThan(d.size);
    for (const row of partial.serialize()) {
      const { cx, cy, cz } = other.chunkCoords(row[0]);
      for (let i = 1; i < row.length; i += 2) {
        const id = other.getBlock((cx << 4) | (row[i] & 15), (cy << 4) | (row[i] >> 8), (cz << 4) | ((row[i] >> 4) & 15));
        expect(row[i + 1]).toBeLessThan(BLOCK_MAX_TENTHS[id]);
      }
    }
    // Nonsense rows are ignored, not thrown on.
    expect(Durability.deserialize(world, [[-1, 0, 5], [1e9, 0, 5], [0, 99999, 5], [0, 1, -4], [0, 1.5, 4], []]).size).toBe(0);
  });

  it('the 200,000 cap evicts the least damaged stage-1 entries first', { timeout: 20_000 }, () => {
    expect(DURABILITY_CAP).toBe(200_000);
    const world = new VoxelWorld(128, 64, 128);
    world.fillRaw(0, 1, 0, 127, 40, 127, B.Stone);
    const d = new Durability(world);
    expect(d.cap).toBe(DURABILITY_CAP);
    // 400 badly damaged blocks (stages 2 and 3) ...
    for (let i = 0; i < 400; i++) d.damage(i % 100, 1, Math.floor(i / 100), i < 200 ? 60 : 100);
    // ... and stage-1 entries up to the cap: 1..39 hp off 120, so all above two thirds.
    const lightly = (i: number): number => 1 + (i % 39);
    let i = 0;
    const cellOf = (k: number): { x: number; y: number; z: number } => ({ x: k % 128, y: 2 + Math.floor(k / (128 * 128)), z: Math.floor(k / 128) % 128 });
    for (; d.size < DURABILITY_CAP; i++) {
      const c = cellOf(i);
      d.damage(c.x, c.y, c.z, lightly(i));
    }
    expect(d.size).toBe(DURABILITY_CAP);
    const before = i;
    // One more: over the cap, a batch of the least damaged goes.
    const extra = cellOf(i);
    expect(d.damage(extra.x, extra.y, extra.z, 39)).toBe('cracked');
    expect(d.size).toBeLessThanOrEqual(DURABILITY_CAP);
    expect(d.size).toBeGreaterThan(DURABILITY_CAP * 0.9);
    const evicted = DURABILITY_CAP + 1 - d.size;
    expect(evicted).toBeGreaterThan(1000);
    // Every stage-2 and stage-3 entry is still there.
    for (let k = 0; k < 400; k++) expect(d.stage(k % 100, 1, Math.floor(k / 100))).toBe(k < 200 ? 2 : 3);
    // What went was the least damaged: every survivor has lost at least as much as every evictee.
    let worstEvicted = 0, leastKept = Infinity, gone = 0;
    for (let k = 0; k < before; k++) {
      const c = cellOf(k);
      if (d.stage(c.x, c.y, c.z) === 0) {
        gone++;
        worstEvicted = Math.max(worstEvicted, lightly(k));
      } else leastKept = Math.min(leastKept, lightly(k));
    }
    expect(gone).toBe(evicted);
    expect(worstEvicted).toBeLessThanOrEqual(leastKept);
    expect(d.stage(extra.x, extra.y, extra.z)).toBe(1); // the heavier newcomer stayed
    // The store keeps working at the cap.
    expect(d.damage(extra.x, extra.y, extra.z, 50)).toBe('cracked');
    expect(d.stage(extra.x, extra.y, extra.z)).toBe(3);
  });

  it('entries survive world.sweep freezing and a full unload and reload of their column', { timeout: 20_000 }, () => {
    const world = new VoxelWorld(768, 64, 384);
    world.fillRaw(0, 1, 0, 767, 20, 383, B.Dirt);
    world.fillRaw(100, 21, 100, 100, 26, 112, B.Stone); // a wall
    world.fillRaw(104, 21, 100, 104, 26, 112, B.Plaster);
    world.seal();
    const d = new Durability(world);
    blast(world, d, { x: 100.5, y: 23.5, z: 106.5 }, T1.radius, T1.power);
    blast(world, d, { x: 100.5, y: 23.5, z: 106.5 }, T1.radius, T1.power);
    chip(world, d, 104, 22, 103, BLOCK_POWER.kick.power);
    expect(world.getBlock(100, 23, 106)).toBe(B.Stone);
    expect(d.stage(100, 23, 106)).toBe(3);
    expect(d.stage(104, 22, 103)).toBe(2);
    const before = JSON.stringify(d.serialize());
    const count = d.size;
    expect(count).toBeGreaterThan(20);

    const streamer = new ChunkStreamer(world.chunksX, world.chunksZ);
    const keepHot = (cx: number, cz: number): boolean => streamer.keepHot(cx, cz);
    const drain = (): void => {
      while (streamer.next() >= 0);
    };
    const col = Math.floor(100 / COLUMN_SIZE) + Math.floor(106 / COLUMN_SIZE) * world.chunksX;
    streamer.update(100, 106);
    drain();
    expect(streamer.stateOf(col)).toBe(COLUMN_LOADED);
    world.freezeAfterSweeps = 30;
    world.collapseAfterSweeps = 10;

    // Walk to the far end of the world: the wall's column is unloaded and its chunks frozen.
    streamer.update(720, 300);
    drain();
    expect(streamer.stateOf(col)).toBe(COLUMN_UNLOADED);
    expect(keepHot(Math.floor(100 / COLUMN_SIZE), Math.floor(106 / COLUMN_SIZE))).toBe(false);
    for (let n = 0; n < 800; n++) world.sweep(keepHot, 4);
    expect(world.stats().frozen).toBeGreaterThan(0);
    expect(d.size).toBe(count);
    expect(JSON.stringify(d.serialize())).toBe(before);

    // Come back: the same cracks, and the third shot breaches exactly as if nobody had left.
    streamer.update(100, 106);
    drain();
    expect(streamer.stateOf(col)).toBe(COLUMN_LOADED);
    expect(JSON.stringify(d.serialize())).toBe(before);
    expect(d.stage(100, 23, 106)).toBe(3);
    expect(d.hp(100, 23, 106)).toBe(16);
    const removed = blast(world, d, { x: 100.5, y: 23.5, z: 106.5 }, T1.radius, T1.power);
    expect(removed.some((v) => v.x === 100 && v.y === 23 && v.z === 106)).toBe(true);
    expect(world.getBlock(100, 23, 106)).toBe(B.Air);
  });
});

describe('blast', () => {
  it('a blast that overwhelms everything leaves exactly carveSphere\'s crater, and cracks nothing', () => {
    const build = (): VoxelWorld => {
      const w = new VoxelWorld(64, 32, 64);
      w.fillRaw(0, 1, 0, 63, 12, 63, B.Dirt);
      w.fillRaw(20, 13, 20, 40, 18, 40, B.Plaster);
      w.fillRaw(28, 13, 28, 30, 13, 30, B.Water);
      w.setBlockRaw(31, 13, 31, B.Barrier);
      w.setBlockRaw(33, 13, 31, B.WheatRipe);
      return w;
    };
    for (const [x, y, z, r] of [[30.5, 13.2, 30.5, 4.2], [31.1, 0.7, 29.9, 3.3], [25.5, 16.4, 33.5, 6], [62.5, 12, 1.5, 5]]) {
      const a = build(), b = build();
      const d = new Durability(a);
      const stats: BlastStats = { cracked: -1, resisted: -1, warded: -1 };
      const removed = blast(a, d, { x, y, z }, r, 1e6, stats);
      const carved = b.carveSphere(x, y, z, r);
      expect(removed).toEqual(carved);
      expect(a.hash()).toBe(b.hash());
      expect(removed.length).toBeGreaterThan(20);
      expect(stats).toEqual({ cracked: 0, resisted: 0, warded: 0 });
      expect(d.size).toBe(0);
      expect(a.getBlock(31, 13, 31)).toBe(B.Barrier);
      for (let xx = 0; xx < 64; xx++) expect(a.getBlock(xx, 0, 5)).toBe(B.Bedrock);
    }
  });

  it('ignores a dud', () => {
    const { world, durability } = wallWorld(B.Plaster);
    const hash = world.hash();
    for (const [r, p] of [[0, 60], [-1, 60], [NaN, 60], [Infinity, 60], [4, 0], [4, -1], [4, NaN]]) expect(blast(world, durability, AIM, r, p)).toEqual([]);
    expect(blast(world, durability, { x: NaN, y: 1, z: 1 }, 4, 60)).toEqual([]);
    expect(world.hash()).toBe(hash);
    expect(durability.size).toBe(0);
  });

  it('earth craters as today under every launcher and the Guardian', () => {
    for (const id of [B.Dirt, B.Grass, B.Sand, B.RedSand]) {
      for (const src of [T1, T2, T3, BLOCK_POWER.guardianSlam, BLOCK_POWER.guardianCharge, BLOCK_POWER.guardianBoulder]) {
        const a = new VoxelWorld(32, 32, 32), b = new VoxelWorld(32, 32, 32);
        a.fillRaw(0, 1, 0, 31, 16, 31, id);
        b.fillRaw(0, 1, 0, 31, 16, 31, id);
        const d = new Durability(a);
        const at = { x: 15.5, y: 16.2, z: 16.5 };
        expect(blast(a, d, at, src.radius, src.power)).toEqual(b.carveSphere(at.x, at.y, at.z, src.radius));
        expect(d.size).toBe(0);
      }
    }
  });

  it('reports what it cracked and what turned it away', () => {
    const { world, durability } = wallWorld(B.WardedWall);
    world.fillRaw(32, 2, 16, 32, 14, 46, B.Cobble);
    const stats: BlastStats = { cracked: 0, resisted: 0, warded: 0 };
    expect(blast(world, durability, AIM, T1.radius, T1.power, stats)).toEqual([]);
    expect(stats.warded).toBeGreaterThan(20);
    expect(stats.resisted).toBe(stats.warded);
    expect(stats.cracked).toBeGreaterThan(5);
    expect(durability.size).toBe(stats.cracked);
  });
});

describe('the shot-count table (plan §8.3), cell for cell', () => {
  /** Fire `power` at the wall's middle until it is breached there; returns the hp left at the middle after each shot. */
  function fire(id: BlockId, src: { power: number; radius: number }, shots: number): { world: VoxelWorld; durability: Durability; hp: number[]; stage: number[]; breachedOn: number } {
    const t = wallWorld(id);
    const c = t.centre;
    const hp: number[] = [], stage: number[] = [];
    let breachedOn = 0;
    for (let s = 1; s <= shots && !breachedOn; s++) {
      blast(t.world, t.durability, AIM, src.radius, src.power);
      if (t.world.getBlock(c.x, c.y, c.z) === B.Air) breachedOn = s;
      else {
        hp.push(t.durability.hp(c.x, c.y, c.z));
        stage.push(t.durability.stage(c.x, c.y, c.z));
      }
    }
    return { world: t.world, durability: t.durability, hp, stage, breachedOn };
  }

  /** Cracked cells left in the wall's plane. */
  const rim = (d: Durability): number => d.crackedInBox({ x: 32, y: 0, z: 0 }, { x: 32, y: 31, z: 63 });

  describe.each([B.Plaster, B.PlasterWarm, B.WoodPlank])('Light wall (block %i, 30 HP)', (id) => {
    it('T1: one shot, a hole of radius about 3.9 with a cracked rim', () => {
      const r = fire(id, T1, 5);
      expect(r.breachedOn).toBe(1);
      expect(holeRadius(r.world)).toBeGreaterThan(3.6);
      expect(holeRadius(r.world)).toBeLessThan(4.0);
      expect(rim(r.durability)).toBeGreaterThan(0);
    });

    it('T2: one shot, the full radius', () => {
      const r = fire(id, T2, 5);
      const control = wallWorld(id);
      control.world.carveSphere(AIM.x, AIM.y, AIM.z, T2.radius);
      expect(r.breachedOn).toBe(1);
      expect(r.world.hash()).toBe(control.world.hash());
      expect(rim(r.durability)).toBe(0);
    });

    it('T3: one shot, the full radius', () => {
      const r = fire(id, T3, 5);
      const control = wallWorld(id);
      control.world.carveSphere(AIM.x, AIM.y, AIM.z, T3.radius);
      expect(r.breachedOn).toBe(1);
      expect(r.world.hash()).toBe(control.world.hash());
    });
  });

  describe.each([B.Stone, B.Cobble, B.Brick, B.CaveStone, B.RedRock])('Medium wall (block %i, 120 HP, armor 8)', (id) => {
    it('T1: shot 1 leaves 68 HP (stage 2), shot 2 leaves 16 HP (stage 3), shot 3 breaches a hole of radius about 3.4', () => {
      const r = fire(id, T1, 9);
      expect(r.hp).toEqual([68, 16]);
      expect(r.stage).toEqual([2, 3]);
      expect(r.breachedOn).toBe(3);
      expect(holeRadius(r.world)).toBeGreaterThan(3.1);
      expect(holeRadius(r.world)).toBeLessThan(3.6);
      expect(rim(r.durability)).toBeGreaterThan(0);
    });

    it('T1 shots 1 and 2 remove nothing at all', () => {
      const t = wallWorld(id);
      expect(blast(t.world, t.durability, AIM, T1.radius, T1.power)).toEqual([]);
      expect(blast(t.world, t.durability, AIM, T1.radius, T1.power)).toEqual([]);
      expect(blast(t.world, t.durability, AIM, T1.radius, T1.power).length).toBeGreaterThan(25);
    });

    it('T2: shot 1 leaves 38 HP (stage 3), shot 2 breaches', () => {
      const r = fire(id, T2, 9);
      expect(r.hp).toEqual([38]);
      expect(r.stage).toEqual([3]);
      expect(r.breachedOn).toBe(2);
    });

    it('T3: one shot, the full radius', () => {
      const r = fire(id, T3, 9);
      const control = wallWorld(id);
      control.world.carveSphere(AIM.x, AIM.y, AIM.z, T3.radius);
      expect(r.breachedOn).toBe(1);
      expect(r.world.hash()).toBe(control.world.hash());
    });
  });

  describe.each([B.FortressStone, B.IronBlock])('Heavy wall (block %i, 600 HP, armor 40)', (id) => {
    it('T1: 20 a shot, 30 shots', () => {
      const r = fire(id, T1, 40);
      expect(r.hp.slice(0, 3)).toEqual([580, 560, 540]);
      expect(r.hp[28]).toBe(20);
      expect(r.breachedOn).toBe(30);
    });

    it('T2: 50 a shot, 12 shots', () => {
      const r = fire(id, T2, 40);
      expect(r.hp.slice(0, 3)).toEqual([550, 500, 450]);
      expect(r.breachedOn).toBe(12);
    });

    it('T3: shot 1 leaves 220 HP (stage 2), shot 2 tears it open', () => {
      const r = fire(id, T3, 9);
      expect(r.hp).toEqual([220]);
      expect(r.stage).toEqual([2]);
      expect(r.breachedOn).toBe(2);
      expect(holeRadius(r.world)).toBeGreaterThan(4.2);
    });
  });

  describe('Warded wall (900 HP, armor 80)', () => {
    it('T1: no effect at all', () => {
      const t = wallWorld(B.WardedWall);
      const hash = t.world.hash();
      const stats: BlastStats = { cracked: 0, resisted: 0, warded: 0 };
      for (let s = 0; s < 50; s++) expect(blast(t.world, t.durability, AIM, T1.radius, T1.power, stats)).toEqual([]);
      expect(t.world.hash()).toBe(hash);
      expect(t.durability.size).toBe(0);
      expect(stats.cracked).toBe(0);
      expect(stats.warded).toBeGreaterThan(40); // the caller shows the ward ripple
    });

    it('T2: 10 a shot', () => {
      const r = fire(B.WardedWall, T2, 95);
      expect(r.hp.slice(0, 3)).toEqual([890, 880, 870]);
      expect(r.breachedOn).toBe(90);
    });

    it('T3: three shots', () => {
      const r = fire(B.WardedWall, T3, 9);
      expect(r.hp).toEqual([560, 220]);
      expect(r.stage).toEqual([2, 3]);
      expect(r.breachedOn).toBe(3);
    });
  });

  it('a blast without a named power (200) breaches Medium in one hit and only cracks Heavy', () => {
    expect(fire(B.Cobble, { power: DEFAULT_BLAST_POWER, radius: 2.9 }, 3).breachedOn).toBe(1);
    const heavy = fire(B.FortressStone, { power: DEFAULT_BLAST_POWER, radius: 2.9 }, 3);
    expect(heavy.hp).toEqual([440, 280, 120]);
    expect(heavy.breachedOn).toBe(0);
  });
});

describe('chip: melee on one voxel', () => {
  it('a Bronze Jian (6) on a Light wall: cracked on swing 1, stage 2 on swing 2, stage 3 on swing 4, through on swing 5', () => {
    const { world, durability: d, centre: c } = wallWorld(B.WoodPlank);
    const power = BLOCK_POWER.swordCombo.power;
    expect(power).toBe(6);
    const seen = [1, 2, 3, 4, 5].map(() => chip(world, d, c.x, c.y, c.z, power));
    expect(seen.map((s) => s.result)).toEqual(['cracked', 'cracked', 'cracked', 'cracked', 'broken']);
    expect(seen.map((s) => s.stage)).toEqual([1, 2, 2, 3, 0]);
    expect(seen.every((s) => s.id === B.WoodPlank && s.tier === 'light')).toBe(true);
    expect(world.getBlock(c.x, c.y, c.z)).toBe(B.Air);
    expect(d.size).toBe(0);
    // Its neighbours are untouched: melee is one voxel.
    expect(world.getBlock(c.x, c.y + 1, c.z)).toBe(B.WoodPlank);
    expect(d.stage(c.x, c.y + 1, c.z)).toBe(0);
  });

  it('a kick (12) goes stage 2, stage 3, break; a punch (2) takes fifteen', () => {
    const { world, durability: d, centre: c } = wallWorld(B.Plaster);
    expect([1, 2, 3].map(() => chip(world, d, c.x, c.y, c.z, BLOCK_POWER.kick.power)).map((s) => [s.result, s.stage])).toEqual([['cracked', 2], ['cracked', 3], ['broken', 0]]);
    let punches = 0;
    while (chip(world, d, c.x, c.y + 1, c.z, BLOCK_POWER.punch.power).result !== 'broken') punches++;
    expect(punches + 1).toBe(15);
  });

  it('barely marks Medium: 200 jian swings for one stone block', () => {
    const { world, durability: d, centre: c } = wallWorld(B.Stone);
    const first = chip(world, d, c.x, c.y, c.z, 6);
    expect(first).toEqual({ result: 'cracked', id: B.Stone, tier: 'medium', stage: 1 });
    expect(d.hp(c.x, c.y, c.z)).toBeCloseTo(119.4, 10);
    let swings = 1;
    while (chip(world, d, c.x, c.y, c.z, 6).result !== 'broken') swings++;
    expect(swings + 1).toBe(200);
    expect(world.getBlock(c.x, c.y, c.z)).toBe(B.Air);
  });

  it('never touches earth, Heavy, Warded, indestructible blocks, air or non-solid blocks', () => {
    for (const id of [B.Dirt, B.Grass, B.Sand, B.PineLeaves, B.IronBlock, B.FortressStone, B.WardedWall, B.Barrier, B.Water, B.WheatRipe]) {
      const { world, durability: d, centre: c } = wallWorld(id);
      const hit = chip(world, d, c.x, c.y, c.z, 1e6);
      expect(hit, BLOCKS[id].name).toEqual({ result: 'none', id, tier: BLOCK_HARDNESS[id].name, stage: 0 });
      expect(world.getBlock(c.x, c.y, c.z)).toBe(id);
      expect(d.size).toBe(0);
    }
    const { world, durability: d } = wallWorld(B.Plaster);
    expect(chip(world, d, 1, 5, 1, 50)).toEqual({ result: 'none', id: B.Air, tier: 'indestructible', stage: 0 });
    expect(chip(world, d, 5, 0, 5, 50).result).toBe('none'); // bedrock layer
    expect(chip(world, d, 32.7, 15.2, 31.9, 50).result).toBe('broken'); // world-space coordinates are floored
  });
});
