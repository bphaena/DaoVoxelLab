/**
 * The crack overlay's data side: which cracked voxels get an instance (`cracks/pick`), the
 * generated atlas (`cracks/atlas`), and the registry's wear probe that lets a cracked but whole
 * prefab read as damaged. All of it runs without three.js.
 */
import { describe, expect, it } from 'vitest';
import { BlockId } from '../src/voxel/blocks';
import {
  CRACK_ATLAS_HEIGHT, CRACK_ATLAS_WIDTH, CRACK_STAGES, CRACK_TILE, CRACK_VARIANTS, buildCrackAtlas, crackTexel,
} from '../src/voxel/cracks/atlas';
import { CRACK_RANGE, MAX_CRACK_INSTANCES, createCrackPicks, crackVariant, isExposed, pickCracks, type CrackPicks } from '../src/voxel/cracks/pick';
import { Durability } from '../src/voxel/Durability';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { VoxelWorld } from '../src/voxel/VoxelWorld';

const B = BlockId;
const everywhere = (): boolean => true;

/** Flat stone to y = 9 with a 1-thick cobble wall on top, in the plane x = 40. */
function yard(sizeX = 128, sizeZ = 128): { world: VoxelWorld; durability: Durability } {
  const world = new VoxelWorld(sizeX, 32, sizeZ);
  world.fillRaw(0, 0, 0, sizeX - 1, 9, sizeZ - 1, B.Stone);
  world.fillRaw(40, 10, 20, 40, 20, 60, B.Cobble);
  return { world, durability: new Durability(world) };
}

/** Damage amounts that leave a Medium (120 HP) block at stage 1, 2 and 3. */
const TO_STAGE = [0, 20, 60, 100];

/** Squared distance from a voxel's centre to the view, summed in the order the picker sums it. */
function dist2(x: number, y: number, z: number, view: { x: number; y: number; z: number }): number {
  const dx = x + 0.5 - view.x, dy = y + 0.5 - view.y, dz = z + 0.5 - view.z;
  return dx * dx + dy * dy + dz * dz;
}

function cells(p: CrackPicks): string[] {
  const out: string[] = [];
  for (let i = 0; i < p.count; i++) out.push(`${p.cells[i * 3]},${p.cells[i * 3 + 1]},${p.cells[i * 3 + 2]}`);
  return out;
}

describe('pickCracks', () => {
  it('draws nothing when nothing is damaged', () => {
    const { world, durability } = yard();
    const out = createCrackPicks();
    expect(pickCracks(world, durability, everywhere, { x: 38, y: 12, z: 40 }, out)).toBe(0);
    expect(out.count).toBe(0);
  });

  it('picks cracked voxels that show a face and leaves buried ones out', () => {
    const { world, durability } = yard();
    durability.damage(40, 15, 40, TO_STAGE[2]); // in the wall: both faces open
    durability.damage(50, 9, 50, TO_STAGE[1]); // ground surface: the top is open
    durability.damage(50, 5, 50, TO_STAGE[3]); // deep in the stone: no face shows
    expect(isExposed(world, 40, 15, 40)).toBe(true);
    expect(isExposed(world, 50, 9, 50)).toBe(true);
    expect(isExposed(world, 50, 5, 50)).toBe(false);
    const out = createCrackPicks();
    expect(pickCracks(world, durability, everywhere, { x: 38, y: 12, z: 40 }, out)).toBe(2);
    expect(cells(out)).toEqual(['40,15,40', '50,9,50']);
    expect(Array.from(out.info.subarray(0, 4))).toEqual([2, crackVariant(40, 15, 40), 1, crackVariant(50, 9, 50)]);
    // Dig the buried one out and it shows.
    world.setBlock(50, 6, 50, B.Air);
    expect(pickCracks(world, durability, everywhere, { x: 38, y: 12, z: 40 }, out)).toBe(3);
    expect(cells(out)).toContain('50,5,50');
  });

  it('orders the picks nearest first', () => {
    const { world, durability } = yard();
    for (let z = 22; z <= 58; z += 3) durability.damage(40, 12, z, TO_STAGE[1 + (z % 3)]);
    const out = createCrackPicks();
    const view = { x: 37.5, y: 12.5, z: 33.5 };
    const n = pickCracks(world, durability, everywhere, view, out);
    expect(n).toBe(13);
    let last = -1;
    for (let i = 0; i < n; i++) {
      const d = dist2(out.cells[i * 3], out.cells[i * 3 + 1], out.cells[i * 3 + 2], view);
      expect(d).toBeGreaterThanOrEqual(last);
      last = d;
    }
    expect(cells(out)[0]).toBe('40,12,34');
  });

  it('respects the cap, and under it stage 3 outranks stage 2 outranks stage 1', () => {
    const { world, durability } = yard();
    // 41 x 11 = 451 cracked wall cells: the far third at stage 3, the middle at 2, the near at 1.
    const stageAt = (z: number): number => (z >= 48 ? 3 : z >= 34 ? 2 : 1);
    let stage3 = 0, stage2 = 0;
    for (let z = 20; z <= 60; z++)
      for (let y = 10; y <= 20; y++) {
        durability.damage(40, y, z, TO_STAGE[stageAt(z)]);
        if (stageAt(z) === 3) stage3++;
        else if (stageAt(z) === 2) stage2++;
      }
    const view = { x: 38, y: 12, z: 20 }; // standing at the stage-1 end
    const all = createCrackPicks();
    expect(pickCracks(world, durability, everywhere, view, all)).toBe(451);

    const capped = createCrackPicks(200);
    expect(pickCracks(world, durability, everywhere, view, capped)).toBe(200);
    expect(stage3).toBe(143);
    const stages = [0, 0, 0, 0];
    for (let i = 0; i < capped.count; i++) stages[capped.info[i * 2]]++;
    // Every stage-3 block made it although they are the farthest; stage 2 fills the rest; no stage 1.
    expect(stages).toEqual([0, 0, 200 - stage3, stage3]);
    expect(stage2).toBeGreaterThan(200 - stage3);
    // Within the cut the output is still nearest first, and the stage-2 ones kept are the nearest of theirs.
    let last = -1, farthestKept2 = 0;
    for (let i = 0; i < capped.count; i++) {
      const d = dist2(capped.cells[i * 3], capped.cells[i * 3 + 1], capped.cells[i * 3 + 2], view);
      expect(d).toBeGreaterThanOrEqual(last);
      last = d;
      if (capped.info[i * 2] === 2) farthestKept2 = Math.max(farthestKept2, d);
    }
    const kept = new Set(cells(capped));
    for (let z = 34; z < 48; z++)
      for (let y = 10; y <= 20; y++) {
        if (kept.has(`40,${y},${z}`)) continue;
        expect(dist2(40, y, z, view)).toBeGreaterThanOrEqual(farthestKept2);
      }

    // The shipped cap: never more instances than the mesh holds.
    const big = yard(256, 256);
    for (let z = 60; z < 140; z++) for (let x = 60; x < 140; x++) big.durability.damage(x, 9, z, 30);
    expect(big.durability.size).toBe(6400);
    const out = createCrackPicks();
    expect(pickCracks(big.world, big.durability, everywhere, { x: 100, y: 12, z: 100 }, out)).toBe(MAX_CRACK_INSTANCES);
    expect(MAX_CRACK_INSTANCES).toBe(4096);
    expect(out.cells.length).toBe(MAX_CRACK_INSTANCES * 3);
  });

  it('gives a voxel the same variant for life, and uses all four', () => {
    const seen = new Set<number>();
    for (let x = 0; x < 12; x++)
      for (let y = 0; y < 6; y++)
        for (let z = 0; z < 12; z++) {
          const v = crackVariant(x, y, z);
          expect(v).toBe(crackVariant(x, y, z));
          expect(Number.isInteger(v) && v >= 0 && v < CRACK_VARIANTS).toBe(true);
          seen.add(v);
        }
    expect(seen.size).toBe(CRACK_VARIANTS);
    // A wall is not one pattern repeated: neighbours differ somewhere along a row.
    const row = Array.from({ length: 16 }, (_, z) => crackVariant(40, 12, z));
    expect(new Set(row).size).toBeGreaterThan(2);
    // The pick reports the same variant whatever else is cracked and wherever the view is.
    const { world, durability } = yard();
    durability.damage(40, 15, 40, 30);
    const a = createCrackPicks(), b = createCrackPicks();
    pickCracks(world, durability, everywhere, { x: 38, y: 12, z: 40 }, a);
    durability.damage(40, 15, 41, 90);
    durability.damage(40, 15, 39, 90);
    pickCracks(world, durability, everywhere, { x: 45, y: 18, z: 50 }, b);
    const at = cells(b).indexOf('40,15,40');
    expect(at).toBeGreaterThanOrEqual(0);
    expect(b.info[at * 2 + 1]).toBe(a.info[1]);
    expect(b.info[at * 2 + 1]).toBe(crackVariant(40, 15, 40));
  });

  it('picks only from loaded columns, and only within its range of the view', () => {
    const { world, durability } = yard(512, 64);
    world.fillRaw(0, 10, 30, 511, 10, 30, B.Cobble);
    for (let x = 8; x < 512; x += 16) durability.damage(x, 10, 30, 60); // one per chunk column along x
    const out = createCrackPicks();
    const view = { x: 264, y: 12, z: 30 }; // chunk column 16
    expect(pickCracks(world, durability, everywhere, view, out)).toBe(CRACK_RANGE * 2 + 1);
    for (const c of cells(out)) expect(Math.abs((Number(c.split(',')[0]) >> 4) - 16)).toBeLessThanOrEqual(CRACK_RANGE);
    // Only columns 15..17 have meshes: three cracks, whatever the store holds.
    const loaded = (cx: number, cz: number): boolean => cz === 1 && cx >= 15 && cx <= 17;
    expect(pickCracks(world, durability, loaded, view, out)).toBe(3);
    expect(cells(out).sort()).toEqual(['248,10,30', '264,10,30', '280,10,30']);
    expect(pickCracks(world, durability, () => false, view, out)).toBe(0);
    // A narrower range is a narrower walk.
    expect(pickCracks(world, durability, everywhere, view, out, 1)).toBe(3);
  });

  it('follows repair and breakage: a healed or broken block leaves the picks', () => {
    const { world, durability } = yard();
    durability.damage(40, 15, 40, 60);
    durability.damage(40, 15, 42, 60);
    const out = createCrackPicks();
    const view = { x: 38, y: 12, z: 40 };
    expect(pickCracks(world, durability, everywhere, view, out)).toBe(2);
    durability.heal(40, 15, 40);
    expect(pickCracks(world, durability, everywhere, view, out)).toBe(1);
    world.setBlock(40, 15, 42, B.Air);
    expect(pickCracks(world, durability, everywhere, view, out)).toBe(0);
  });
});

describe('crack atlas', () => {
  const atlas = buildCrackAtlas();
  const count = (v: number, s: number): number => {
    let n = 0;
    for (let y = 0; y < CRACK_TILE; y++) for (let x = 0; x < CRACK_TILE; x++) if (crackTexel(atlas, v, s, x, y)) n++;
    return n;
  };

  it('is a 64 x 48 RGBA sheet: 4 variants by 3 stages of 16 x 16 tiles, and deterministic', () => {
    expect([CRACK_ATLAS_WIDTH, CRACK_ATLAS_HEIGHT, CRACK_TILE, CRACK_VARIANTS, CRACK_STAGES]).toEqual([64, 48, 16, 4, 3]);
    expect(atlas.length).toBe(64 * 48 * 4);
    expect(Array.from(buildCrackAtlas())).toEqual(Array.from(atlas));
  });

  it('has three distinct stages per variant, each strictly adding texels to the one before', () => {
    for (let v = 0; v < CRACK_VARIANTS; v++) {
      const n1 = count(v, 1), n2 = count(v, 2), n3 = count(v, 3);
      expect(n1).toBeGreaterThanOrEqual(8); // a hairline you can see
      expect(n2).toBeGreaterThanOrEqual(n1 + 10);
      expect(n3).toBeGreaterThanOrEqual(n2 + 14);
      expect(n3).toBeLessThan(CRACK_TILE * CRACK_TILE * 0.5); // still a cracked face, not a black one
      for (let y = 0; y < CRACK_TILE; y++)
        for (let x = 0; x < CRACK_TILE; x++) {
          if (crackTexel(atlas, v, 1, x, y)) expect(crackTexel(atlas, v, 2, x, y)).toBe(true);
          if (crackTexel(atlas, v, 2, x, y)) expect(crackTexel(atlas, v, 3, x, y)).toBe(true);
        }
    }
  });

  it('gives the four variants different patterns', () => {
    const key = (v: number, s: number): string => {
      let k = '';
      for (let y = 0; y < CRACK_TILE; y++) for (let x = 0; x < CRACK_TILE; x++) k += crackTexel(atlas, v, s, x, y) ? '#' : '.';
      return k;
    };
    for (let s = 1; s <= CRACK_STAGES; s++) expect(new Set([0, 1, 2, 3].map((v) => key(v, s))).size).toBe(4);
  });

  it('only ever darkens: every texel is opaque dark grey or fully clear, and lines deepen by stage', () => {
    const darkest = [255, 255, 255];
    for (let i = 0; i < atlas.length; i += 4) {
      const a = atlas[i + 3];
      expect(a === 0 || a === 255).toBe(true);
      if (a === 0) continue;
      const stage = Math.floor(i / 4 / CRACK_ATLAS_WIDTH / CRACK_TILE);
      for (let c = 0; c < 3; c++) expect(atlas[i + c]).toBeLessThan(170);
      darkest[stage] = Math.min(darkest[stage], atlas[i]);
    }
    expect(darkest[0]).toBeGreaterThan(darkest[1]);
    expect(darkest[1]).toBeGreaterThan(darkest[2]);
  });
});

describe('wear: a cracked but whole prefab reads as damaged', () => {
  function site(): { world: VoxelWorld; durability: Durability; reg: PrefabRegistry; wall: number; shed: number } {
    const { world, durability } = yard();
    world.fillRaw(70, 10, 30, 70, 16, 40, B.WoodPlank);
    const reg = new PrefabRegistry(world);
    const wall = reg.register('Test Wall', { x: 40, y: 10, z: 20 }, { x: 40, y: 20, z: 60 }).id;
    const shed = reg.register('Test Shed', { x: 70, y: 10, z: 30 }, { x: 70, y: 16, z: 40 }).id;
    world.seal();
    const lo = { x: 0, y: 0, z: 0 }, hi = { x: 0, y: 0, z: 0 };
    reg.setWear((x, y, z, maxDist, visit) => {
      lo.x = x - maxDist, lo.y = y - maxDist, lo.z = z - maxDist;
      hi.x = x + maxDist, hi.y = y + maxDist, hi.z = z + maxDist;
      durability.eachInBox(lo, hi, visit);
    });
    return { world, durability, reg, wall, shed };
  }

  it('finds the nearest prefab with cracked blocks when nothing is missing', () => {
    const { durability, reg, wall, shed } = site();
    expect(reg.nearestDamaged(45, 12, 40, 20)).toBeNull();
    durability.damage(40, 12, 40, 60);
    expect(reg.nearestDamaged(45, 12, 40, 20)?.id).toBe(wall);
    expect(reg.nearestDamaged(45, 12, 40, 3)).toBeNull(); // out of reach
    expect(reg.prefabs[wall].missingVoxels).toBe(0);
    expect(reg.integrity(wall)).toBe(1); // cracks are not missing voxels
    durability.damage(70, 12, 35, 10);
    expect(reg.nearestDamaged(66, 12, 35, 20)?.id).toBe(shed);
    expect(reg.nearestDamaged(45, 12, 40, 20)?.id).toBe(wall);
    // Mended: nothing is damaged again.
    expect(durability.healBox(reg.prefabs[wall].min, reg.prefabs[wall].max)).toBe(1);
    expect(reg.nearestDamaged(45, 12, 40, 20)).toBeNull();
    expect(durability.crackedInBox(reg.prefabs[shed].min, reg.prefabs[shed].max)).toBe(1);
  });

  it('ignores cracked ground no prefab owns, and missing blocks outrank cracks', () => {
    const { world, durability, reg, wall, shed } = site();
    durability.damage(50, 9, 40, 60); // bare ground
    expect(reg.nearestDamaged(50, 11, 40, 20)).toBeNull();
    durability.damage(40, 12, 40, 60);
    world.setBlock(70, 12, 35, B.Air); // a hole in the shed, farther than the cracked wall
    expect(reg.nearestDamaged(45, 12, 40, 40)?.id).toBe(shed);
    expect(reg.nearestDamaged(45, 12, 40, 10)?.id).toBe(wall); // the hole is out of reach: the cracks count
    reg.repairAll();
    expect(reg.nearestDamaged(45, 12, 40, 40)?.id).toBe(wall);
    reg.setWear(null);
    expect(reg.nearestDamaged(45, 12, 40, 40)).toBeNull();
  });
});
