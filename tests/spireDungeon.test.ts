import { describe, expect, it } from 'vitest';
import { findPath, isStandable, type Cell } from '../src/npc/Pathfinder';
import { frameAt } from '../src/voxel/doors/doorways';
import { BLOCKS, BLOCK_COUNT, BlockId as B, EMISSIVE, INDESTRUCTIBLE, SOLID } from '../src/voxel/blocks';
import { BLOCK_HARDNESS } from '../src/voxel/hardness';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { VoxelWorld } from '../src/voxel/VoxelWorld';
import { CarveAir, PALETTE_THEME_IDS, ROTATIONS, Unchanged, removeStamp, socketCells, swapBlueprint, getPrefab, type Rotation } from '../src/voxel/prefabs';
import { getProp } from '../src/voxel/props/catalog';
import { barrierCells } from '../src/voxel/props/field';
import { propBounds } from '../src/voxel/props/placement';
import {
  CROWN_CLEAR, CROWN_Y, FLOOR_Y, GROUND, HEIGHT, PITCH, SEAL, SEAL_Y, SIZE, SPIRE_STAGES, VAULT_CLEAR,
  getSpire, registerSpire, sealCells, spireOrigin, stageAt, stampSpire, type SpireStage,
} from '../src/voxel/spireDungeon';

const RAW = import.meta.glob('../src/voxel/spireDungeon/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const MID = (SIZE - 1) / 2, W = 80, EARTH = 16, C = 40;
const spire = getSpire(), g = spire.blueprint.grid;

/** Solid ground with grass on top at y = EARTH, in an M3-height world. */
function land(): VoxelWorld {
  const w = new VoxelWorld(W, 128, W);
  w.fillRaw(0, 1, 0, W - 1, EARTH - 1, W - 1, B.Dirt);
  w.fillRaw(0, EARTH, 0, W - 1, EARTH, W - 1, B.Grass);
  return w;
}
const ORIGIN = spireOrigin(C, EARTH, C);
const standing = (r: Rotation = 0, palette?: Parameters<typeof stampSpire>[3]) => {
  const world = land();
  return { world, spire: stampSpire(world, ORIGIN, r, palette) };
};
const walk = (w: VoxelWorld, a: Cell, b: Cell) => findPath(w, a, b, { goalSnap: 0, allowDrop: 1, maxExpansions: 200000 });
const key = (c: Cell) => `${c.x},${c.y},${c.z}`;
const clear = (x: number, y: number, z: number) => !g.isBlock(x, y, z);

/** Shining blocks a stage may hold, eaves and dragon included. */
const GLOW_BUDGET: Record<SpireStage, number> = { vault: 40, gate_bastion: 36, armory_cloister: 28, jade_archive: 28, sky_guard_chamber: 28, crown: 20 };

describe('the blueprint', () => {
  it('is pure: no three.js, DOM, clock or unseeded randomness, and only voxel-tier imports', () => {
    expect(Object.keys(RAW).length).toBeGreaterThanOrEqual(8);
    for (const [file, src] of Object.entries(RAW)) {
      const code = src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
      expect(code, file).not.toMatch(/from\s+['"]three|\bdocument\b|\bwindow\b|Math\s*\.\s*random|\bDate\b|\bperformance\b|setTimeout|requestAnimationFrame/);
    }
  });

  it('is 49 x 80 x 49, made of real blocks, all of them breakable', () => {
    expect(spire.blueprint.dims).toEqual({ x: SIZE, y: HEIGHT, z: SIZE });
    let top = 0;
    const bad = new Set<number>();
    g.forEach((_x, y, _z, c) => {
      if (c === Unchanged || c === CarveAir) return;
      if (!(c > 0 && c < BLOCK_COUNT) || INDESTRUCTIBLE[c] || BLOCK_HARDNESS[c].indestructible) bad.add(c);
      top = Math.max(top, y);
    });
    expect([...bad]).toEqual([]);
    expect(top + 1).toBeGreaterThanOrEqual(74);
    expect(top + 1).toBeLessThanOrEqual(80);
  });

  it('has no floating voxels: every block hangs together, face to face, from the Vault floor up', () => {
    const seen = new Set<number>(), stack: number[][] = [];
    const push = (x: number, y: number, z: number) => {
      if (!g.isBlock(x, y, z) || seen.has(g.index(x, y, z))) return;
      seen.add(g.index(x, y, z));
      stack.push([x, y, z]);
    };
    for (let z = 0; z < SIZE; z++) for (let x = 0; x < SIZE; x++) push(x, 0, z);
    while (stack.length) {
      const [x, y, z] = stack.pop()!;
      push(x + 1, y, z); push(x - 1, y, z); push(x, y + 1, z); push(x, y - 1, z); push(x, y, z + 1); push(x, y, z - 1);
    }
    const floating: string[] = [];
    g.forEach((x, y, z, c) => {
      if (g.isBlock(x, y, z) && !seen.has(g.index(x, y, z))) floating.push(`${BLOCKS[c].name}@${x},${y},${z}`);
    });
    expect(floating).toEqual([]);
  });

  it('keeps every stage inside its glow budget, and no stage dark', () => {
    const count = Object.fromEntries(SPIRE_STAGES.map((s) => [s, 0])) as Record<SpireStage, number>;
    g.forEach((_x, y, _z, c) => {
      if (c < BLOCK_COUNT && EMISSIVE[c] >= 1) count[stageAt(y)]++;
    });
    expect(spire.glowCounts).toEqual(count);
    for (const s of SPIRE_STAGES) {
      expect(count[s], s).toBeGreaterThanOrEqual(8);
      expect(count[s], s).toBeLessThanOrEqual(GLOW_BUDGET[s]);
    }
    expect(Object.values(count).reduce((a, n) => a + n, 0)).toBeLessThanOrEqual(170);
  });
});

describe('the breach shaft', () => {
  it('has five aligned 11 x 11 seals of breakable stone, one per ceiling', () => {
    expect(spire.breachSeals.map((s) => [s.below, s.above])).toEqual(SPIRE_STAGES.slice(0, 5).map((s, i) => [s, SPIRE_STAGES[i + 1]]));
    spire.breachSeals.forEach((s, i) => {
      expect([s.min.y, s.max.y]).toEqual([SEAL_Y[i], SEAL_Y[i]]);
      for (const a of ['x', 'z'] as const) {
        expect(s.max[a] - s.min[a] + 1).toBeGreaterThanOrEqual(11);
        expect((s.min[a] + s.max[a]) / 2).toBe(spire.anchors.breachShaftCenter[a]);
      }
      for (const c of sealCells(s)) {
        const id = g.get(c.x, c.y, c.z);
        expect(SOLID[id], `${s.id} ${key(c)}`).toBe(1);
        expect(['light', 'medium']).toContain(BLOCK_HARDNESS[id].name);
      }
      // A heavy rim right round it survives the breach.
      for (let t = -SEAL - 1; t <= SEAL + 1; t++)
        for (const [x, z] of [[t, -SEAL - 1], [t, SEAL + 1], [-SEAL - 1, t], [SEAL + 1, t]]) expect(BLOCK_HARDNESS[g.get(MID + x, s.min.y, MID + z)].name).toBe('heavy');
    });
  });

  it('is blocked by the seals and nothing else, from the Vault floor to the open sky', () => {
    const levels = new Set<number>(SEAL_Y);
    for (let y = 1; y < HEIGHT; y++)
      for (let z = -SEAL; z <= SEAL; z++) for (let x = -SEAL; x <= SEAL; x++) expect(clear(MID + x, y, MID + z), `${x},${y},${z}`).toBe(!levels.has(y));
  });

  for (const r of ROTATIONS) {
    it(`rotation ${r}: breaking the world boxes opens the whole shaft, and the stairs still climb round it`, () => {
      const { world, spire: s } = standing(r);
      for (const seal of s.breachSeals) for (const c of sealCells(seal)) {
        expect(world.isSolid(c.x, c.y, c.z)).toBe(true);
        world.setBlock(c.x, c.y, c.z, B.Air);
      }
      const { x, y, z } = s.anchors.breachShaftCenter;
      for (let q = y; q < world.sizeY; q++) for (let dz = -SEAL; dz <= SEAL; dz++) for (let dx = -SEAL; dx <= SEAL; dx++) if (world.isSolid(x + dx, q, z + dz)) throw new Error(`shaft blocked at ${dx},${q},${dz}`);
      expect(walk(world, s.anchors.entrance, s.anchors.lootFountainSpot).reachable).toBe(true);
    });
  }
});

describe('room to fight', () => {
  it('the Vault is clear over 29 x 29, twelve high and more', () => {
    expect(VAULT_CLEAR * 2 + 1).toBeGreaterThanOrEqual(29);
    for (let z = -VAULT_CLEAR; z <= VAULT_CLEAR; z++)
      for (let x = -VAULT_CLEAR; x <= VAULT_CLEAR; x++) {
        expect(g.isBlock(MID + x, 0, MID + z)).toBe(true);
        for (let y = 1; y <= 12; y++) expect(clear(MID + x, y, MID + z), `${x},${y},${z}`).toBe(true);
      }
  });

  it('all eight treasure alcoves can be walked into from the arena', () => {
    const { world, spire: s } = standing();
    for (const [u, v] of [[1, -21], [21, -1], [-1, 21], [-21, 1], [16, -15], [16, 15], [-16, 15], [-16, -15]])
      expect(walk(world, s.anchors.vaultBossSpot, { x: C + u, y: ORIGIN.y + 1, z: C + v }).reachable, `${u},${v}`).toBe(true);
  });

  it('floors 1-4 are twelve clear from floor to ceiling beam over the whole middle', () => {
    for (const f of FLOOR_Y)
      for (let z = -6; z <= 6; z++) for (let x = -6; x <= 6; x++) for (let y = 1; y < PITCH - 1; y++) expect(clear(MID + x, f + y, MID + z), `${x},${f + y},${z}`).toBe(true);
  });

  it('the crown is open to the sky over its fighting circle', () => {
    for (let z = -CROWN_CLEAR; z <= CROWN_CLEAR; z++)
      for (let x = -CROWN_CLEAR; x <= CROWN_CLEAR; x++) {
        if (Math.hypot(x, z) > CROWN_CLEAR) continue;
        expect(g.isBlock(MID + x, CROWN_Y, MID + z)).toBe(true);
        for (let y = CROWN_Y + 1; y < HEIGHT; y++) expect(clear(MID + x, y, MID + z), `${x},${y},${z}`).toBe(true);
      }
  });
});

describe('the climb', () => {
  for (const r of ROTATIONS) {
    it(`rotation ${r}: every anchor is standable and walkable from the porch, both ways, with four clear overhead`, () => {
      const { world, spire: s } = standing(r), a = s.anchors;
      for (const c of socketCells(s.stamp, 'S24')) expect(world.getBlock(c.x, c.y, c.z)).toBe(B.Air);
      const stops = [a.entrance, ...a.floorSpawns, a.crownCenter, a.lootFountainSpot];
      for (const c of [...stops, a.vaultBossSpot]) expect(isStandable(world, c.x, c.y, c.z), key(c)).toBe(true);
      const legs: [Cell, Cell][] = [...stops.slice(1).map((c, i): [Cell, Cell] => [stops[i], c]), [a.entrance, a.vaultBossSpot]];
      for (const [p, q] of legs) {
        const path = walk(world, p, q);
        expect(path.reachable, `${key(p)} -> ${key(q)}`).toBe(true);
        expect(walk(world, q, p).reachable, `${key(q)} -> ${key(p)}`).toBe(true);
        for (const c of path.cells) for (let h = 0; h < 4; h++) expect(world.isSolid(c.x, c.y + h, c.z), `headroom over ${key(c)}`).toBe(false);
      }
    });

    it(`rotation ${r}: each door hangs in a framed 3 x 4 doorway`, () => {
      const { world, spire: s } = standing(r);
      expect(s.doorPlacements.length).toBe(4);
      for (const d of s.doorPlacements) {
        const across = d.at.rot % 2 === 1, front = [[0, 1], [-1, 0], [0, -1], [1, 0]][d.at.rot];
        const f = frameAt(world, d.at.x + (across ? 0 : 1), d.at.y, d.at.z + (across ? 1 : 0), -front[0], -front[1]);
        expect(f, d.id).toEqual({ ...d.at, width: 3, height: 4 });
      }
    });

    it(`rotation ${r}: props stand on the floor, in free air, out of each other and off the anchors`, () => {
      const { world, spire: s } = standing(r), a = s.anchors, taken = new Set<string>(), bad: string[] = [];
      const keep = new Set([a.entrance, ...a.floorSpawns, a.vaultBossSpot, a.lootFountainSpot].map(key));
      for (const p of s.propPlacements) {
        const def = getProp(p.propId), box = propBounds(def, p), name = `${p.propId} ${p.x},${p.y},${p.z}`;
        for (let x = Math.floor(box.min.x); x < box.max.x; x++)
          for (let z = Math.floor(box.min.z); z < box.max.z; z++) {
            if (!world.isSolid(x, p.y - 1, z)) bad.push(`${name}: no floor`);
            for (let y = p.y; y < box.max.y; y++) {
              if (world.isSolid(x, y, z)) bad.push(`${name}: in ${BLOCKS[world.getBlock(x, y, z)].name} at ${x},${y},${z}`);
              if (taken.has(`${x},${y},${z}`)) bad.push(`${name}: overlaps another prop at ${x},${y},${z}`);
              taken.add(`${x},${y},${z}`);
            }
          }
        for (const c of barrierCells(def, p)) if (keep.has(key(c))) bad.push(`${name}: on an anchor`);
      }
      expect(bad).toEqual([]);
    });
  }

  it('furniture never closes the way', () => {
    const { world, spire: s } = standing();
    for (const p of s.propPlacements) for (const c of barrierCells(getProp(p.propId), p)) world.setBlock(c.x, c.y, c.z, B.Barrier);
    for (const c of [...s.anchors.floorSpawns, s.anchors.vaultBossSpot, s.anchors.lootFountainSpot]) expect(walk(world, s.anchors.entrance, c).reachable, key(c)).toBe(true);
  });
});

describe('stamping', () => {
  it('sits flush with the ground, and comes away without a trace', () => {
    const world = land(), before = world.snapshot();
    const s = stampSpire(world, ORIGIN, 1);
    expect(s.anchors.entrance.y).toBe(EARTH + 1);
    expect(ORIGIN.y + GROUND).toBe(EARTH);
    removeStamp(world, s.stamp);
    expect(world.snapshot().every((v, i) => v === before[i])).toBe(true);
  });

  it('is one repairable prefab: the hammer rebuilds seals, floors and dragon after a breach', () => {
    const { world, spire: s } = standing(), registry = new PrefabRegistry(world);
    const info = registerSpire(registry, world, s);
    expect(info.totalVoxels).toBe(s.stamp.voxels.size);
    for (const seal of s.breachSeals) world.carveSphere(C, seal.min.y, C, 8);
    world.carveSphere(C + 20, CROWN_Y + ORIGIN.y + 6, C + 16, 6);
    expect(registry.integrity(info.id)).toBeLessThan(1);
    registry.repairAll();
    for (const [i, id] of s.stamp.voxels) if (world.getBlockByIndex(i) !== id) throw new Error(`voxel ${i} not repaired`);
    for (const i of s.stamp.carved) if (world.getBlockByIndex(i) !== B.Air) throw new Error('room filled in');
    registry.dispose();
  });

  it('takes every shared palette without adding a light, and its seals stay breakable in all of them', () => {
    const glow = Object.values(spire.glowCounts).reduce((a, n) => a + n, 0);
    for (const id of PALETTE_THEME_IDS) {
      const { world, spire: s } = standing(0, id);
      let lit = 0;
      for (const v of s.stamp.voxels.values()) if (EMISSIVE[v] >= 1) lit++;
      expect(lit, id).toBe(glow);
      for (const seal of s.breachSeals) {
        const tiers = new Set(sealCells(seal).map((c) => BLOCK_HARDNESS[world.getBlock(c.x, c.y, c.z)].name));
        tiers.delete('light');
        tiers.delete('medium');
        // Iron stands in for gilt in two themes: that is the only heavy block a seal may take on.
        if (tiers.size) expect([id === 'redstone_slate' || id === 'frost_stone', [...tiers]]).toEqual([true, ['heavy']]);
      }
    }
  });

  it('refuses ground too low for the Vault, and never trades plots with a catalog building', () => {
    expect(() => stampSpire(land(), spireOrigin(C, 9, C))).toThrow(/below bedrock/);
    const { world, spire: s } = standing();
    expect(() => swapBlueprint(world, s.stamp, getPrefab('palace_hall_wing'))).toThrow(/does not fit/);
  });
});
