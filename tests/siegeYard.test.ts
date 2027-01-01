/**
 * The Siege Yard: four 5 x 4 target walls per town, one per hardness tier, registered so the
 * builders and the Repair Hammer mend them, named for their material by the building labels.
 * Headless: the generated realm, the durability store and the blast, no three.js scene.
 */
import { describe, expect, it } from 'vitest';
import { BLOCK_POWER } from '../src/combat/combatMath';
import { findPath, isStandable } from '../src/npc/Pathfinder';
import { findPlot } from '../src/npc/society/plots';
import { placeLabels } from '../src/ui/labelSources';
import { BlockId, EMISSIVE } from '../src/voxel/blocks';
import { blast, type BlastStats } from '../src/voxel/blast';
import { Durability } from '../src/voxel/Durability';
import { BLOCK_HARDNESS, TIERS, effective } from '../src/voxel/hardness';
import { REDSTONE_SIEGE_YARD } from '../src/voxel/RedstoneGorge';
import { EMERALD_SIEGE_YARD } from '../src/voxel/RegionGenerator';
import { SIEGE_WALL, SIEGE_YARD_LENGTH, isSiegeWall, siegeWalls, siegeYardRect, type SiegeWall, type SiegeYardSpec } from '../src/voxel/SiegeYard';
import { MEADOWS } from '../src/voxel/Terrain';
import { FEET, GROUND_Y } from '../src/voxel/TownGenerator';
import { buildRealm } from './helpers/realmWorld';

const YARDS: { town: number; spec: SiegeYardSpec; light: BlockId; medium: BlockId }[] = [
  { town: 0, spec: EMERALD_SIEGE_YARD, light: BlockId.Plaster, medium: BlockId.Cobble },
  { town: 1, spec: REDSTONE_SIEGE_YARD, light: BlockId.WoodPlank, medium: BlockId.Brick },
];

const cells = (w: SiegeWall): [number, number, number][] => {
  const out: [number, number, number][] = [];
  for (let y = w.min.y; y <= w.max.y; y++) for (let x = w.min.x; x <= w.max.x; x++) out.push([x, y, w.min.z]);
  return out;
};
/** Where a rocket bursts: the middle of the wall's north face. */
const face = (w: SiegeWall) => ({ x: (w.min.x + w.max.x + 1) / 2, y: w.min.y + SIEGE_WALL.height / 2, z: w.min.z });
const standing = (world: { getBlock(x: number, y: number, z: number): number }, w: SiegeWall): number => cells(w).filter(([x, y, z]) => world.getBlock(x, y, z) === w.block).length;

describe('the Siege Yard as generated', () => {
  const r = buildRealm();

  it.each(YARDS)('town $town has four 5 x 4 walls, warded to light from west to east, on fortress-stone footings', ({ spec, light, medium }) => {
    const walls = siegeWalls(spec);
    expect(walls.map((w) => w.tier)).toEqual(['warded', 'heavy', 'medium', 'light']);
    expect(walls.map((w) => w.block)).toEqual([BlockId.WardedWall, BlockId.FortressStone, medium, light]);
    expect(walls[3].max.x - walls[0].min.x + 1).toBe(SIEGE_YARD_LENGTH);
    for (const w of walls) {
      expect(w.max.x - w.min.x + 1).toBe(5);
      expect(w.max.y - w.min.y + 1).toBe(4);
      expect(w.min.y).toBe(FEET);
      expect(cells(w).length).toBe(20);
      for (const [x, y, z] of cells(w)) {
        expect(r.world.getBlock(x, y, z), `${w.name} ${x},${y},${z}`).toBe(w.block);
        expect(BLOCK_HARDNESS[r.world.getBlock(x, y, z)].name).toBe(w.tier);
      }
      // One voxel thick: open air in front of and above it, its footing under it and one behind.
      for (let x = w.min.x; x <= w.max.x; x++) {
        expect(r.world.getBlock(x, w.max.y + 1, w.min.z)).toBe(BlockId.Air);
        for (let y = w.min.y; y <= w.max.y; y++) expect(r.world.getBlock(x, y, w.min.z - 1)).toBe(BlockId.Air);
        for (const z of [w.min.z, w.min.z + 1]) expect(r.world.getBlock(x, GROUND_Y, z)).toBe(BlockId.FortressStone);
      }
      // The marker stele behind its middle: fortress stone from the feet row to its top, alone.
      expect(w.stele.x).toBe(w.min.x + 2);
      expect(w.stele.z).toBe(w.min.z + 1);
      for (let y = FEET; y <= w.stele.top + 1; y++)
        for (let x = w.min.x; x <= w.max.x; x++) {
          const id = r.world.getBlock(x, y, w.stele.z);
          if (x === w.stele.x && y <= w.stele.top) expect(id, `${w.name} stele ${y}`).toBe(BlockId.FortressStone);
          // Nothing else of the yard's behind the wall: air, or the foot of the hill it backs on to.
          else if (id !== BlockId.Air) expect(r.prefabs.prefabAt(x, y, w.stele.z)?.kind, `${w.name} behind ${x},${y}`).not.toBe('structure');
        }
    }
    // Neighbouring steles (and so neighbouring labels) stand at two heights, three voxels apart.
    expect(walls.map((w) => w.stele.top - w.max.y)).toEqual([4, 1, 4, 1]);
    // The walls do not touch: at least one clear column between neighbours.
    for (let i = 1; i < walls.length; i++) expect(walls[i].min.x - walls[i - 1].max.x).toBeGreaterThanOrEqual(2);
  });

  it.each(YARDS)('town $town: every wall is its own prefab, whole, and adds no glow', ({ spec }) => {
    for (const w of siegeWalls(spec)) {
      const p = r.prefabs.findByName(w.name)!;
      expect(p, w.name).toBeTruthy();
      expect(p.kind).toBe('structure');
      expect(p.missingVoxels).toBe(0);
      expect(p.min).toEqual({ x: w.min.x, y: GROUND_Y, z: w.min.z });
      expect(p.max).toEqual({ x: w.max.x, y: w.stele.top, z: w.min.z + 1 });
      for (let y = FEET; y <= w.stele.top; y++) expect(r.prefabs.prefabAt(w.stele.x, y, w.stele.z)?.id).toBe(p.id);
      for (const [x, y, z] of cells(w)) expect(r.prefabs.prefabAt(x, y, z)?.id).toBe(p.id);
      for (let x = w.min.x; x <= w.max.x; x++) for (const z of [w.min.z, w.min.z + 1]) expect(r.prefabs.prefabAt(x, GROUND_Y, z)?.id).toBe(p.id);
      for (let y = p.min.y; y <= p.max.y; y++)
        for (let z = p.min.z; z <= p.max.z; z++) for (let x = p.min.x; x <= p.max.x; x++) expect(EMISSIVE[r.world.getBlock(x, y, z)]).toBe(0);
    }
  });

  it.each(YARDS)('town $town: the labels name each material over its wall', ({ town, spec }) => {
    const sites = r.m.settlements[town].sites.filter((s) => s.name.startsWith(`${spec.name}: `));
    expect(sites.map((s) => s.name)).toEqual(siegeWalls(spec).map((w) => w.name));
    const labels = placeLabels(sites.map((s) => ({ id: s.name, name: s.name, rect: s.rect })), r.prefabs.prefabs);
    expect(labels.length).toBe(4);
    const walls = siegeWalls(spec);
    labels.forEach((l, i) => {
      expect(l.name).toBe(walls[i].name);
      expect(l.min.x).toBe(walls[i].min.x);
      expect(l.max.x).toBe(walls[i].max.x);
      expect(l.max.y).toBe(walls[i].stele.top);
    });
    for (let i = 1; i < labels.length; i++) expect(Math.abs(labels[i].max.y - labels[i - 1].max.y)).toBe(3);
    expect(labels.map((l) => l.name.split(': ')[1])).toEqual(['Warded Wall', 'Fortress Stone', town === 0 ? 'Cobble' : 'Brick', town === 0 ? 'Plaster' : 'Plank']);
  });

  it.each(YARDS)('town $town: the ground in front of every wall can be stood on and walked to from the plaza', ({ town, spec }) => {
    const m = r.m.settlements[town];
    for (const s of m.sites.filter((q) => q.name.startsWith(`${spec.name}: `))) {
      for (const c of [s.arrive, s.door]) {
        expect(isStandable(r.world, c.x, c.y, c.z), `${s.name} ${c.x},${c.z}`).toBe(true);
        expect(findPath(r.world, m.places.plaza.arrive, c, { maxExpansions: 200000 }), `${s.name} from the plaza`).toBeTruthy();
      }
      // A clear lane to shoot down: nothing stands in the eight cells north of the wall's middle.
      for (let d = 1; d <= 8; d++) for (let y = FEET; y < FEET + 4; y++) expect(r.world.getBlock(s.door.x, y, s.rect.z0 - d), `${s.name} lane ${d}`).toBe(BlockId.Air);
    }
    // No prop stands on the yard or in front of it.
    const rect = siegeYardRect(spec);
    for (const p of r.m.props.props) {
      const b = r.m.props.boundsOf(p.id);
      const hit = b.max.x > rect.x0 && b.min.x < rect.x1 + 1 && b.max.z > rect.z0 - 4 && b.min.z < rect.z1 + 1;
      expect(hit, `prop ${p.id} on the yard`).toBe(false);
    }
  });

  it('stands beside the Dojo, off the meadows, and costs the meadows no building plot', () => {
    const rect = siegeYardRect(EMERALD_SIEGE_YARD);
    const dojo = r.prefabs.findByName('Dojo East Wall')!;
    expect(rect.x0 - dojo.max.x).toBeLessThanOrEqual(2);
    expect(rect.z0 - dojo.max.z).toBeGreaterThan(0);
    expect(rect.z0 - dojo.max.z).toBeLessThanOrEqual(16);
    for (const m of MEADOWS) {
      const apart = Math.max(rect.x0 - m.x1, m.x0 - rect.x1, rect.z0 - m.z1, m.z0 - rect.z1);
      expect(apart, m.name).toBeGreaterThanOrEqual(2);
      for (const [w, d] of [[10, 8], [15, 11], [21, 21], [23, 35]]) {
        const walls = siegeWalls(EMERALD_SIEGE_YARD).map((q) => ({ x0: q.min.x, z0: q.min.z, x1: q.max.x, z1: q.min.z + 1 }));
        for (const toward of [{ x: 128, z: 120 }, { x: 196, z: 160 }]) expect(findPlot(m, w, d, walls, toward), `${m.name} ${w}x${d}`).toEqual(findPlot(m, w, d, [], toward));
      }
    }
  });

  it("Redstone Gorge's yard sits on its own open floor: flat at street level all round", () => {
    const rect = siegeYardRect(REDSTONE_SIEGE_YARD);
    for (let z = rect.z0 - 4; z <= rect.z1 + 1; z++) for (let x = rect.x0 - 1; x <= rect.x1 + 1; x++) expect(r.world.surfaceY(x, z) === FEET || (z >= rect.z0 && z <= rect.z1), `${x},${z}`).toBe(true);
  });
});

describe('shooting the Siege Yard', () => {
  const T1 = BLOCK_POWER.launcherT1, T3 = BLOCK_POWER.launcherT3;

  it.each(YARDS)('town $town: the tiers can be felt, one first-tier rocket at a time', ({ spec }) => {
    const r = buildRealm();
    const durability = new Durability(r.world);
    const [warded, heavy, medium, light] = siegeWalls(spec);
    const shoot = (w: SiegeWall, power: { power: number; radius: number } = T1): BlastStats => {
      const stats: BlastStats = { cracked: 0, resisted: 0, warded: 0 };
      blast(r.world, durability, face(w), power.radius, power.power, stats);
      return stats;
    };
    const mid = (w: SiegeWall): [number, number, number] => [w.min.x + 2, w.min.y + 2, w.min.z];

    // Light: one rocket opens it.
    shoot(light);
    expect(standing(r.world, light)).toBeLessThan(8);
    // ... and the blast did not reach the medium wall beside it.
    expect(standing(r.world, medium)).toBe(20);
    expect(durability.crackedInBox(medium.min, medium.max)).toBe(0);

    // Medium: two rockets crack it through its stages, the third breaches.
    shoot(medium);
    expect(standing(r.world, medium)).toBe(20);
    expect(durability.stage(...mid(medium))).toBe(2);
    shoot(medium);
    expect(standing(r.world, medium)).toBe(20);
    expect(durability.stage(...mid(medium))).toBe(3);
    shoot(medium);
    expect(r.world.getBlock(...mid(medium))).toBe(BlockId.Air);

    // Heavy: three first-tier rockets leave every block standing, hairline at most.
    for (let i = 0; i < 3; i++) shoot(heavy);
    expect(standing(r.world, heavy)).toBe(20);
    expect(durability.hp(...mid(heavy))).toBe(600 - 3 * (T1.power - 40));
    expect(durability.stage(...mid(heavy))).toBe(1);
    // Warded: the first tier does nothing at all (the ward turns it).
    expect(durability.crackedInBox(warded.min, warded.max)).toBe(0);
    const stats = shoot(warded);
    expect(stats.warded).toBeGreaterThan(0);
    expect(standing(r.world, warded)).toBe(20);
    expect(durability.crackedInBox(warded.min, warded.max)).toBe(0);

    // The third-tier launcher breaches the heavy wall on its second shot, and its blast is wide
    // enough to mark the warded wall one voxel away without bringing a block of it down.
    shoot(heavy, T3);
    expect(standing(r.world, heavy)).toBe(20);
    shoot(heavy, T3);
    expect(r.world.getBlock(...mid(heavy))).toBe(BlockId.Air);
    expect(standing(r.world, warded)).toBe(20);
    expect(durability.crackedInBox(warded.min, warded.max)).toBeGreaterThan(0);
  });

  it('everything shot away is hammered back: the registry puts the walls back and a heal clears the cracks', () => {
    const r = buildRealm();
    const durability = new Durability(r.world);
    const walls = siegeWalls(EMERALD_SIEGE_YARD);
    const [, heavy, , light] = walls;
    blast(r.world, durability, face(light), T1.radius, T1.power);
    blast(r.world, durability, face(heavy), T1.radius, T1.power);
    const lightPrefab = r.prefabs.findByName(light.name)!, heavyPrefab = r.prefabs.findByName(heavy.name)!;
    r.prefabs.resync();
    expect(lightPrefab.missingVoxels).toBeGreaterThan(12);
    expect(heavyPrefab.missingVoxels).toBe(0);
    expect(durability.crackedInBox(heavyPrefab.min, heavyPrefab.max)).toBeGreaterThan(0);
    // The builders' target: the nearest prefab with blocks missing is the light wall.
    const f = face(light);
    expect(r.prefabs.nearestDamaged(f.x, f.y, f.z, 6)?.id).toBe(lightPrefab.id);
    r.prefabs.repairAll();
    expect(lightPrefab.missingVoxels).toBe(0);
    expect(standing(r.world, light)).toBe(20);
    expect(durability.healBox(heavyPrefab.min, heavyPrefab.max)).toBeGreaterThan(0);
    expect(durability.crackedInBox(heavyPrefab.min, heavyPrefab.max)).toBe(0);
    for (const w of walls) expect(standing(r.world, w), w.name).toBe(20);
  });
});

describe('the Siege Yard and the law', () => {
  it('its eight walls, and no other prefab of the realm, are named as targets', () => {
    const r = buildRealm();
    const targets = r.prefabs.prefabs.filter((p) => isSiegeWall(p.name)).map((p) => p.name).sort();
    expect(targets).toEqual(YARDS.flatMap((y) => siegeWalls(y.spec).map((w) => w.name)).sort());
  });

  it('damage there is never blamed on the player: the runtime asks before it calls a witness', () => {
    const src = Object.values(import.meta.glob('../src/npc/VillageRuntime.ts', { query: '?raw', import: 'default', eager: true }))[0] as string;
    expect(src).toMatch(/this\.blameTimer > 0 && !this\.onRange\(p, m\.x, m\.z\)/);
    expect(src).toMatch(/if \(isSiegeWall\(p\.name\)\) return true;/);
  });
});

describe('README: power against hardness', () => {
  const readme = Object.values(import.meta.glob('../README.md', { query: '?raw', import: 'default', eager: true }))[0] as string;
  const from = readme.indexOf('### Breaking things: power against hardness');
  const section = readme.slice(from, readme.indexOf('### Doors', from));
  const row = (tier: string): string[] => section.split('\n').find((l) => l.startsWith(`| **${tier}**`))!.split('|').map((c) => c.trim());
  const shots = (power: number, tier: keyof typeof TIERS): number => Math.ceil(TIERS[tier].hp / effective(power, TIERS[tier], 'blast'));
  const P = BLOCK_POWER;

  it('the table states each tier\'s durability and armor, and the launchers\' powers', () => {
    expect(from).toBeGreaterThan(0);
    for (const [label, tier] of [['Earth', 'earth'], ['Light', 'light'], ['Medium', 'medium'], ['Heavy', 'heavy'], ['Warded', 'warded']] as const) {
      const cells = row(label);
      expect(cells[3], label).toBe(String(TIERS[tier].hp));
      expect(cells[4], label).toBe(String(TIERS[tier].armor));
    }
    expect(section).toContain(`Bamboo Fire-Tube (${P.launcherT1.power})`);
    expect(section).toContain(`Bronze Qi Cannon (${P.launcherT2.power})`);
    expect(section).toContain(`Dragon-Maw Siege Launcher (${P.launcherT3.power})`);
    expect(section).toContain(`A kick (power ${P.kick.power})`);
    expect(section).toContain(`Qi Shockwave Slam (${P.slam.power})`);
    expect(section).toContain(`**Stone Guardian** (power ${P.guardianSlam.power})`);
  });

  it('the shot counts it quotes are the ones the numbers give', () => {
    expect([shots(P.launcherT1.power, 'light'), shots(P.launcherT1.power, 'medium'), shots(P.launcherT2.power, 'medium'), shots(P.launcherT3.power, 'medium')]).toEqual([1, 3, 2, 1]);
    expect([shots(P.launcherT1.power, 'heavy'), shots(P.launcherT2.power, 'heavy'), shots(P.launcherT3.power, 'heavy')]).toEqual([30, 12, 2]);
    expect(effective(P.launcherT1.power, TIERS.warded, 'blast')).toBe(0);
    expect([shots(P.launcherT2.power, 'warded'), shots(P.launcherT3.power, 'warded')]).toEqual([90, 3]);
    // A jian cut and a kick against plaster; a blade against stone takes a tenth.
    expect(Math.ceil(TIERS.light.hp / effective(P.swordCombo.power, TIERS.light, 'melee'))).toBe(5);
    expect(Math.ceil(TIERS.light.hp / effective(P.kick.power, TIERS.light, 'melee'))).toBe(3);
    expect(effective(P.swordCombo.power, TIERS.medium, 'melee')).toBeCloseTo(P.swordCombo.power / 10);
    expect(effective(P.guardianSlam.power, TIERS.medium, 'blast')).toBeGreaterThanOrEqual(TIERS.medium.hp);
  });
});
