/**
 * Palette themes: the swap tables, the rules every swap keeps, and `stampBlueprint(..., { remap })`
 * against the old way of repainting (stamp in catalog colours, then rewrite the stamp's voxels).
 */
import { describe, expect, it } from 'vitest';
import { findPath, isStandable } from '../src/npc/Pathfinder';
import { BLOCKS, BLOCK_COUNT, BlockId, EMISSIVE, FOLIAGE, INDESTRUCTIBLE, SOLID, WALKABLE } from '../src/voxel/blocks';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { VoxelWorld } from '../src/voxel/VoxelWorld';
import {
  ALL_PREFABS, PALETTE_LOCKED, PALETTE_THEMES, PALETTE_THEME_IDS, composeRemaps, getAnyPrefab, isPaletteThemeId, localToWorld,
  paletteProblem, paletteRemap, paletteTable, registerStamp, removeStamp, resolveRemap, stampBlueprint, swapBlueprint, swapProblem,
  worldSocket, type PaletteRemap, type PaletteTheme, type PaletteThemeId, type PrefabBlueprint, type PrefabStamp, type Rotation,
} from '../src/voxel/prefabs';

const B = BlockId;
const GROUND = 8;
const FLOOR = GROUND + 1;
const AT = { x: 16, y: FLOOR, z: 16 };
const ALL_BLOCKS = Array.from({ length: BLOCK_COUNT }, (_v, i) => i as BlockId);
const GLOW: ReadonlySet<number> = new Set([B.Lantern, B.SpiritLantern, B.SpiritCrystal, B.OvenGlow]);

/** Meadow with a pit under part of the plot, so a surface stamp has to grow a foundation skirt. */
function meadow(size = 64): VoxelWorld {
  const w = new VoxelWorld(size, 64, size);
  w.fill(0, 1, 0, size - 1, GROUND - 1, size - 1, B.Dirt);
  w.fill(0, GROUND, 0, size - 1, GROUND, size - 1, B.Grass);
  w.fill(14, GROUND - 3, 14, 24, GROUND, 22, B.Air);
  return w;
}

function mountain(size = 64): VoxelWorld {
  const w = new VoxelWorld(size, 64, size);
  w.fillRaw(0, 1, 0, size - 1, 40, size - 1, B.Stone);
  return w;
}

const ground = (bp: PrefabBlueprint): VoxelWorld => (bp.placement === 'underground' ? mountain() : meadow());

function place(bp: PrefabBlueprint, remap?: PaletteRemap | PaletteThemeId | PaletteTheme, rotation: Rotation = 0): { world: VoxelWorld; stamp: PrefabStamp } {
  const world = ground(bp);
  return { world, stamp: stampBlueprint(world, bp, AT, rotation, { remap }) };
}

/** What `stampSite` did before `stampBlueprint` took a remap: stamp, then rewrite the stamp's voxels. */
function stampThenRewrite(world: VoxelWorld, bp: PrefabBlueprint, rotation: Rotation, remap: PaletteRemap): PrefabStamp {
  const stamp = stampBlueprint(world, bp, AT, rotation);
  const layer = world.sizeX * world.sizeZ;
  for (const [i, id] of stamp.voxels) {
    const c = i % layer;
    const x = c % world.sizeX, y = Math.floor(i / layer), z = Math.floor(c / world.sizeX);
    const to = remap(id, x, y, z);
    if (to === id) continue;
    world.setBlock(x, y, z, to);
    stamp.voxels.set(i, to);
  }
  return stamp;
}

/** Redstone Gorge's repaint as it was written before the themes existed. */
function forgeTown(id: BlockId): BlockId {
  switch (id) {
    case B.Thatch: return B.RoofSlate;
    case B.GoldTrim: return B.IronBlock;
    case B.Grass: return B.RedSand;
    case B.CobbleMossy: return B.Cobble;
    case B.Plaster: return B.PlasterWarm;
    default: return id;
  }
}

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);
const swapsOf = (t: PaletteTheme): [BlockId, BlockId][] => Object.keys(t.swaps).map((k) => [Number(k) as BlockId, t.swaps[Number(k) as BlockId] as BlockId]);

describe('palette themes', () => {
  it('has the six named themes, each under its own id', () => {
    expect(PALETTE_THEME_IDS).toEqual(['emerald_jade', 'redstone_slate', 'imperial_gold', 'crimson_sect', 'frost_stone', 'ancient_ruin']);
    expect(Object.keys(PALETTE_THEMES)).toEqual([...PALETTE_THEME_IDS]);
    for (const id of PALETTE_THEME_IDS) {
      expect(PALETTE_THEMES[id].id).toBe(id);
      expect(PALETTE_THEMES[id].name.length).toBeGreaterThan(3);
      expect(isPaletteThemeId(id)).toBe(true);
    }
    expect(new Set(PALETTE_THEME_IDS.map((id) => PALETTE_THEMES[id].name)).size).toBe(6);
    expect(isPaletteThemeId('jade')).toBe(false);
    expect(isPaletteThemeId('toString')).toBe(false);
  });

  it('pins redstone_slate to Redstone Gorge\'s table, block for block', () => {
    expect(PALETTE_THEMES.redstone_slate.swaps).toEqual({
      [B.Thatch]: B.RoofSlate,
      [B.GoldTrim]: B.IronBlock,
      [B.Grass]: B.RedSand,
      [B.CobbleMossy]: B.Cobble,
      [B.Plaster]: B.PlasterWarm,
    });
    const remap = paletteRemap('redstone_slate');
    for (const id of ALL_BLOCKS) expect(remap(id, 3, 5, 7), BLOCKS[id].name).toBe(forgeTown(id));
  });

  it('keeps the catalog as drawn under emerald_jade', () => {
    expect(PALETTE_THEMES.emerald_jade.swaps).toEqual({});
    const remap = paletteRemap('emerald_jade');
    for (const id of ALL_BLOCKS) expect(remap(id, 0, 0, 0)).toBe(id);
  });

  for (const id of PALETTE_THEME_IDS) {
    it(`${id}: every swap keeps collision, walkability and draw class, and adds no glow`, () => {
      const theme = PALETTE_THEMES[id];
      expect(paletteProblem(theme)).toBeNull();
      for (const [from, to] of swapsOf(theme)) {
        const what = `${BLOCKS[from]?.name} -> ${BLOCKS[to]?.name}`;
        expect(from >= 0 && from < BLOCK_COUNT && to >= 0 && to < BLOCK_COUNT, what).toBe(true);
        expect(from, what).not.toBe(to);
        expect(PALETTE_LOCKED.has(from) || PALETTE_LOCKED.has(to), what).toBe(false);
        expect(SOLID[to], what).toBe(SOLID[from]);
        expect(WALKABLE[to], what).toBe(WALKABLE[from]);
        expect(FOLIAGE[from] + FOLIAGE[to], what).toBe(0);
        expect(INDESTRUCTIBLE[from] + INDESTRUCTIBLE[to], what).toBe(0);
        expect(BLOCKS[to].transparent, what).toBe(BLOCKS[from].transparent);
        expect(EMISSIVE[to], what).toBeLessThanOrEqual(EMISSIVE[from]);
        expect(GLOW.has(to), what).toBe(GLOW.has(from));
      }
      // Blocks a theme does not name pass through, and so does every locked block.
      const table = paletteTable(id);
      for (const b of ALL_BLOCKS) expect(table[b]).toBe(theme.swaps[b] ?? b);
      for (const b of PALETTE_LOCKED) expect(table[b]).toBe(b);
    });
  }

  it('locks everything that is not a building material', () => {
    for (const b of ALL_BLOCKS) {
      if (SOLID[b] === 0 || FOLIAGE[b] === 1 || INDESTRUCTIBLE[b] === 1) expect(PALETTE_LOCKED.has(b), BLOCKS[b].name).toBe(true);
    }
    for (const b of [B.OvenGlow, B.SpiritCrystal, B.IronOre, B.TilledSoil, B.Crate, B.TrainingPost, B.BlossomLeaves]) expect(PALETTE_LOCKED.has(b)).toBe(true);
  });

  it('applies a swap once, never chained', () => {
    const ruin = paletteRemap('ancient_ruin');
    expect(ruin(B.PlazaTile, 0, 0, 0)).toBe(B.Cobble);
    expect(ruin(B.Cobble, 0, 0, 0)).toBe(B.CobbleMossy);
    expect(ruin(B.PaperScreen, 0, 0, 0)).toBe(B.Plaster);
    expect(ruin(B.Plaster, 0, 0, 0)).toBe(B.Stone);
  });

  it('builds one remap per theme and resolves ids, tables and functions alike', () => {
    expect(paletteRemap('frost_stone')).toBe(paletteRemap(PALETTE_THEMES.frost_stone));
    expect(resolveRemap('frost_stone')).toBe(paletteRemap('frost_stone'));
    expect(resolveRemap(PALETTE_THEMES.crimson_sect)).toBe(paletteRemap('crimson_sect'));
    expect(resolveRemap(forgeTown)).toBe(forgeTown);
    expect(resolveRemap(undefined)).toBeUndefined();
    expect(() => paletteRemap('jade_emerald' as PaletteThemeId)).toThrow(/unknown palette theme/);
    const custom: PaletteTheme = { id: 'river_clay', name: 'River Clay', swaps: { [B.Plaster]: B.Brick } };
    expect(paletteRemap(custom)(B.Plaster, 0, 0, 0)).toBe(B.Brick);
    expect(paletteRemap(custom)).toBe(paletteRemap(custom));
  });

  it('refuses a table that would change collision, add glow or repaint a locked block', () => {
    const bad = (swaps: PaletteTheme['swaps']): PaletteTheme => ({ id: 'bad', name: 'Bad', swaps });
    expect(swapProblem(B.Stone, B.Stone)).toBeNull();
    expect(swapProblem(B.Lantern, B.SpiritLantern)).toBeNull();
    expect(swapProblem(B.SpiritLantern, B.Lantern)).toMatch(/adds glow/);
    expect(swapProblem(B.Plaster, B.Lantern)).toMatch(/adds glow/);
    expect(swapProblem(B.IronBlock, B.GoldTrim)).toMatch(/adds glow/);
    expect(swapProblem(B.Plaster, B.PaperScreen)).toMatch(/adds glow/);
    expect(swapProblem(B.Stone, B.Air)).toMatch(/not a building material/);
    expect(swapProblem(B.Stone, B.Water)).toMatch(/not a building material/);
    expect(swapProblem(B.Grass, B.Sapling)).toMatch(/not a building material/);
    expect(swapProblem(B.Stone, B.Barrier)).toMatch(/not a building material/);
    expect(swapProblem(B.OvenGlow, B.Stone)).toMatch(/not a building material/);
    expect(swapProblem(B.Stone, BLOCK_COUNT)).toMatch(/unknown block/);
    expect(paletteProblem(bad({ [B.Stone]: B.Bedrock }))).toMatch(/^bad: .*bedrock is not a building material/);
    expect(() => paletteRemap(bad({ [B.Plaster]: B.Lantern }))).toThrow(/palette theme bad: .*adds glow/);
    expect(() => stampBlueprint(meadow(), getAnyPrefab('woodland_cabin'), AT, 0, { remap: bad({ [B.Stone]: B.Water }) })).toThrow(/not a building material/);
  });

  it('composes remaps left to right at the same voxel', () => {
    const seen: number[][] = [];
    const mossAtEvenX: PaletteRemap = (id, x, y, z) => {
      seen.push([x, y, z]);
      return id === B.Cobble && x % 2 === 0 ? B.CobbleMossy : id;
    };
    const both = composeRemaps('redstone_slate', undefined, mossAtEvenX);
    expect(both(B.CobbleMossy, 2, 5, 9)).toBe(B.CobbleMossy); // moss scrubbed to cobble, then grown back
    expect(both(B.CobbleMossy, 3, 5, 9)).toBe(B.Cobble);
    expect(both(B.Thatch, 2, 5, 9)).toBe(B.RoofSlate);
    expect(seen).toEqual([[2, 5, 9], [3, 5, 9], [2, 5, 9]]);
    expect(composeRemaps('frost_stone')).toBe(paletteRemap('frost_stone'));
    expect(composeRemaps()(B.Thatch, 0, 0, 0)).toBe(B.Thatch);
  });
});

describe('stampBlueprint with a remap', () => {
  it('uses every swap of every theme somewhere in the catalog', () => {
    const used = new Set<number>();
    for (const bp of ALL_PREFABS) bp.grid.forEach((_x, _y, _z, c) => used.add(c));
    for (const b of [B.Stone, B.Cobble, B.CobbleMossy]) used.add(b); // the foundation skirt
    for (const id of PALETTE_THEME_IDS) for (const [from] of swapsOf(PALETTE_THEMES[id])) expect(used.has(from), `${id}: ${BLOCKS[from].name}`).toBe(true);
  });

  for (const id of PALETTE_THEME_IDS) {
    it(`${id}: every catalog prefab keeps its cells, rooms and collision; only block ids differ`, () => {
      const table = paletteTable(id);
      for (const bp of ALL_PREFABS) {
        const plain = place(bp), themed = place(bp, id);
        expect(themed.stamp.remap).toBe(id);
        expect([...themed.stamp.voxels.keys()], bp.id).toEqual([...plain.stamp.voxels.keys()]);
        expect(themed.stamp.carved, bp.id).toEqual(plain.stamp.carved);
        expect([themed.stamp.min, themed.stamp.max]).toEqual([plain.stamp.min, plain.stamp.max]);
        let glowPlain = 0, glowThemed = 0;
        for (const [i, was] of plain.stamp.voxels) {
          const now = themed.stamp.voxels.get(i)!;
          if (now !== table[was]) throw new Error(`${bp.id}: ${BLOCKS[was].name} became ${BLOCKS[now].name}, the table says ${BLOCKS[table[was]].name}`);
          if (themed.world.getBlockByIndex(i) !== now) throw new Error(`${bp.id}: world and stamp disagree at ${i}`);
          if (GLOW.has(was)) glowPlain++;
          if (GLOW.has(now)) glowThemed++;
        }
        expect(glowThemed, bp.id).toBeLessThanOrEqual(glowPlain);
        // Outside the stamp nothing differs, and inside it nothing changed class.
        const a = plain.world.snapshot(), b = themed.world.snapshot();
        for (let i = 0; i < a.length; i++) {
          if (a[i] === b[i]) continue;
          if (!plain.stamp.voxels.has(i) || SOLID[a[i]] !== SOLID[b[i]] || WALKABLE[a[i]] !== WALKABLE[b[i]]) throw new Error(`${bp.id}: cell ${i} differs outside the palette's rules`);
        }
      }
    });

    it(`${id}: doors still open onto every open spot, at every rotation`, () => {
      for (const bp of [getAnyPrefab('grand_two_story_inn'), getAnyPrefab('smithy_workshop'), getAnyPrefab('underground_cellblock')]) {
        for (const r of [0, 1, 2, 3] as Rotation[]) {
          const { world, stamp } = place(bp, id, r);
          for (const s of bp.sockets) {
            const from = worldSocket(stamp, s).center;
            expect(isStandable(world, from.x, from.y, from.z)).toBe(true);
            for (const spot of bp.spots) {
              const at = localToWorld(stamp, spot.x, spot.y, spot.z);
              expect(isStandable(world, at.x, at.y, at.z), `${bp.id} ${spot.name}`).toBe(true);
              const ok = findPath(world, from, at, { goalSnap: 0, allowDrop: 1, maxExpansions: 60000 }).reachable;
              expect(ok, `${bp.id} r${r} ${s.id} -> ${spot.name}`).toBe(spot.access === 'open');
            }
          }
        }
      }
    });
  }

  it('writes the same world as stamping and then rewriting the stamp (the old repaint), skirt included', () => {
    const lampsOut: PaletteRemap = (id, x, y, z) => {
      if (GLOW.has(id)) return (x * 7 + y * 13 + z * 5) % 6 === 0 ? id : B.CaveStone;
      if (id === B.Cobble && (x + y + z) % 2 === 0) return B.CobbleMossy;
      return id;
    };
    for (const remap of [forgeTown, paletteRemap('redstone_slate'), lampsOut]) {
      for (const bp of ALL_PREFABS) {
        for (const r of [0, 3] as Rotation[]) {
          const old = ground(bp), now = ground(bp);
          const a = stampThenRewrite(old, bp, r, remap);
          const b = stampBlueprint(now, bp, AT, r, { remap });
          if (!sameBytes(old.snapshot(), now.snapshot())) throw new Error(`${bp.id} r${r}: worlds differ`);
          expect([...b.voxels], bp.id).toEqual([...a.voxels]);
          expect(b.carved, bp.id).toEqual(a.carved);
          expect([b.min, b.max]).toEqual([a.min, a.max]);
        }
      }
    }
    // The pit under the plot was filled by a skirt, and the skirt took the town's materials.
    const { world, stamp } = place(getAnyPrefab('grand_two_story_inn'), 'redstone_slate');
    expect(stamp.min.y).toBeLessThan(AT.y);
    let skirt = 0;
    for (const [i, id] of stamp.voxels) {
      if (Math.floor(i / (world.sizeX * world.sizeZ)) >= AT.y) continue;
      skirt++;
      expect(id).not.toBe(B.CobbleMossy);
    }
    expect(skirt).toBeGreaterThan(50);
  });

  it('the registry snapshots the themed building and the hammer puts the themed blocks back', () => {
    for (const id of PALETTE_THEME_IDS) {
      for (const bp of [getAnyPrefab('peasant_cottage_rect'), getAnyPrefab('courtyard_teahouse'), getAnyPrefab('noble_banquet_hall')]) {
        const plain = place(bp, undefined, 1);
        const { world, stamp } = place(bp, id, 1);
        const registry = new PrefabRegistry(world);
        const info = registerStamp(registry, world, stamp);
        expect(info.totalVoxels).toBe(stamp.voxels.size);
        const standing = (): boolean => {
          for (const [i, now] of stamp.voxels) if (world.getBlockByIndex(i) !== now) return false;
          for (const i of stamp.carved) if (world.getBlockByIndex(i) !== B.Air) return false;
          return true;
        };
        const layer = world.sizeX * world.sizeZ;
        let repainted = 0;
        for (const [i, now] of stamp.voxels) {
          const c = i % layer;
          const x = c % world.sizeX, y = Math.floor(i / layer), z = Math.floor(c / world.sizeX);
          expect(registry.blueprintAt(x, y, z)).toBe(now);
          if (now !== plain.stamp.voxels.get(i)) repainted++;
        }
        if (id !== 'emerald_jade') expect(repainted, `${id} on ${bp.id}`).toBeGreaterThan(10);
        else expect(repainted).toBe(0);
        // Blow a hole through the middle, then knock every block of it down.
        const c = { x: (stamp.min.x + stamp.max.x) / 2, y: stamp.origin.y + 3, z: (stamp.min.z + stamp.max.z) / 2 };
        expect(world.carveSphere(c.x, c.y, c.z, 7).length).toBeGreaterThan(20);
        expect(registry.integrity(info.id)).toBeLessThan(1);
        registry.repairAll();
        expect(standing(), `${id} on ${bp.id}: repaired after a blast`).toBe(true);
        for (const i of stamp.voxels.keys()) {
          const cell = i % layer;
          world.setBlock(cell % world.sizeX, Math.floor(i / layer), Math.floor(cell / world.sizeX), B.Air);
        }
        expect(registry.integrity(info.id)).toBe(0);
        registry.repairAll();
        expect(registry.integrity(info.id)).toBe(1);
        expect(standing(), `${id} on ${bp.id}: rebuilt from nothing`).toBe(true);
        registry.dispose();
      }
    }
  });

  it('a swap on the plot stays in the plot\'s palette, and removing it restores the ground', () => {
    const world = meadow();
    const before = world.snapshot();
    const registry = new PrefabRegistry(world);
    const smithy = stampBlueprint(world, getAnyPrefab('smithy_workshop'), AT, 3, { remap: 'crimson_sect' });
    registerStamp(registry, world, smithy);
    const tea = swapBlueprint(world, smithy, getAnyPrefab('courtyard_teahouse'), registry);
    expect(tea.remap).toBe('crimson_sect');
    const direct = meadow();
    stampBlueprint(direct, getAnyPrefab('courtyard_teahouse'), AT, 3, { remap: 'crimson_sect' });
    expect(sameBytes(world.snapshot(), direct.snapshot())).toBe(true);
    const unthemed = meadow();
    stampBlueprint(unthemed, getAnyPrefab('courtyard_teahouse'), AT, 3);
    expect(sameBytes(world.snapshot(), unthemed.snapshot())).toBe(false);
    removeStamp(world, tea, registry);
    expect(sameBytes(world.snapshot(), before)).toBe(true);
    expect(stampBlueprint(meadow(), getAnyPrefab('woodland_cabin'), AT).remap).toBeUndefined();
  });

  it('refuses a remap that would open or close a cell, and leaves the world as it was', () => {
    const world = meadow();
    const before = world.snapshot();
    const cabin = getAnyPrefab('woodland_cabin');
    // The floor and the first courses go in before the remap misbehaves two layers up.
    const melt: PaletteRemap = (id, _x, y) => (y === FLOOR + 2 ? B.Air : id);
    expect(() => stampBlueprint(world, cabin, AT, 0, { remap: melt })).toThrow(/changes collision/);
    expect(sameBytes(world.snapshot(), before)).toBe(true);
    expect(() => stampBlueprint(world, cabin, AT, 0, { remap: (id) => (id === B.WoodDark ? B.Water : id) })).toThrow(/dark timber into water/);
    expect(sameBytes(world.snapshot(), before)).toBe(true);
  });
});
