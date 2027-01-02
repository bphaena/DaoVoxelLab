/**
 * The two art-pack seams (`src/packs/`): the school-dojo pack behind `schoolDojoPack()` (and what the
 * game sees when that answers null), and the held-weapon half of `weaponDoorPack` with the left hand
 * and the `offhand` socket the M2 animation layer mounts and reaches for.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { schoolDojoPack, stubSchoolDojoPack, type SchoolDojoPack } from '../src/packs/schoolDojoPack';
import { PACK } from '../src/packs/weaponDoorPack';
import { MATERIAL_TIERS, WEAPON_CLASSES } from '../src/voxel/gear/schema';
import { getGear } from '../src/voxel/gear';
import { BlockId } from '../src/voxel/blocks';
import { PROPS, getProp } from '../src/voxel/props/catalog';
import { PropField } from '../src/voxel/props/field';
import { PrefabRegistry } from '../src/voxel/PrefabRegistry';
import { registerStamp } from '../src/voxel/prefabs/place';
import { VoxelWorld } from '../src/voxel/VoxelWorld';
import { generateWorld, type WorldManifest } from '../src/voxel/WorldGenerator';
import { defaultWorldSpec } from '../src/sim/world';

const SOURCES = import.meta.glob('../src/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

afterEach(() => stubSchoolDojoPack(undefined));

/** What a consumer written against the seam does: the pack's props, or nothing. */
const dojoPropIds = (pack: SchoolDojoPack | null): string[] => (pack ? pack.props.map((p) => p.id) : []);

describe('schoolDojoPack: the real pack', () => {
  const pack = schoolDojoPack()!;

  it('answers the pack', () => {
    expect(pack).not.toBeNull();
    expect(schoolDojoPack()).toBe(pack);
  });

  it('answers the compound as a blueprint', () => {
    const bp = pack.blueprint();
    expect(bp.id).toBe('cloud_crane_mountain_dojo');
    expect(bp.dims).toEqual({ x: 45, y: 32, z: 39 });
    expect(bp.areas.map((a) => a.id).sort()).toEqual(['courtyard', 'gate', 'hall', 'terrace']);
    expect(bp.doorPlacements).toHaveLength(4);
    expect(pack.blueprint()).toBe(bp);
  });

  it('answers the two props, and the catalog knows them by id', () => {
    expect(dojoPropIds(pack).sort()).toEqual(['technique_stele', 'technique_workbench']);
    for (const def of pack.props) {
      expect(getProp(def.id)).toBe(def);
      expect(PROPS.filter((p) => p.id === def.id)).toHaveLength(1);
    }
  });

  it('answers five rune slots on the workbench top and the glow budget', () => {
    const bench = getProp('technique_workbench');
    expect(pack.runeSlots).toHaveLength(5);
    for (const [x, z] of pack.runeSlots) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(bench.dims.x);
      expect(z).toBeGreaterThanOrEqual(0);
      expect(z).toBeLessThan(bench.dims.z);
    }
    expect(pack.glowBudget).toBe(48);
  });

  it('places without writing, and stamps the same anchors, doors and tagged props', () => {
    const world = new VoxelWorld(96, 64, 96);
    const origin = { x: 20, y: 4, z: 20 };
    const placed = pack.place(origin, 0);
    expect(world.getBlock(origin.x + 22, origin.y, origin.z + 36)).toBe(BlockId.Air);
    const stamped = pack.stamp(world, origin, 0);
    expect(stamped.anchors).toEqual(placed.anchors);
    expect(stamped.doors).toEqual(placed.doors);
    expect(stamped.props).toEqual(placed.props);
    expect(stamped.stamp.origin).toEqual(origin);
    const tags = stamped.props.map((p) => p.tag);
    for (const t of ['technique_workbench', 'technique_stele', 'dojo_dummy_0', 'dojo_dummy_1', 'dojo_dummy_2']) expect(tags.filter((x) => x === t), t).toHaveLength(1);
    // It registers as one prefab, and its furniture goes into an ordinary PropField.
    const registry = new PrefabRegistry(world);
    const info = registerStamp(registry, world, stamped.stamp, 'Cloud-Crane Mountain Dojo');
    expect(info.name).toBe('Cloud-Crane Mountain Dojo');
    const field = new PropField(world, stamped.props.map((p) => ({ ...p, prefabId: info.id })));
    expect(field.props.every((p) => p.prefabId === info.id)).toBe(true);
    expect(field.byTag('technique_workbench')).toHaveLength(1);
    expect(field.byTag('technique_stele')).toHaveLength(1);
  });

  it('refuses a plot it does not fit', () => {
    const world = new VoxelWorld(32, 64, 32);
    expect(() => pack.stamp(world, { x: 0, y: 4, z: 0 }, 0)).toThrow(RangeError);
  });
});

describe('schoolDojoPack: the null fallback', () => {
  it('a null stub makes the seam answer null, and the real pack comes back afterwards', () => {
    const real = schoolDojoPack();
    stubSchoolDojoPack(null);
    expect(schoolDojoPack()).toBeNull();
    expect(dojoPropIds(schoolDojoPack())).toEqual([]);
    stubSchoolDojoPack(undefined);
    expect(schoolDojoPack()).toBe(real);
  });

  it('a stub pack is answered as given', () => {
    const real = schoolDojoPack()!;
    const stub: SchoolDojoPack = { ...real, glowBudget: 12, props: [] };
    stubSchoolDojoPack(stub);
    expect(schoolDojoPack()).toBe(stub);
    expect(dojoPropIds(schoolDojoPack())).toEqual([]);
  });

  it('a null stub makes MountainDojo fall back: catalog buildings on the seat, the same landmark keys', () => {
    const build = (): WorldManifest => {
      const spec = defaultWorldSpec(), world = new VoxelWorld(spec.size.x, spec.size.y, spec.size.z);
      return generateWorld(world, new PrefabRegistry(world), spec);
    };
    const real = build().mountainDojo!;
    stubSchoolDojoPack(null);
    const fallback = build().mountainDojo!;
    expect(real.fromPack).toBe(true);
    expect(real.prefabs).toEqual(['Cloud-Crane Mountain Dojo']);
    expect(fallback.fromPack).toBe(false);
    expect(fallback.prefabs).toEqual(['Cloud-Crane Mountain Dojo', 'Cloud-Crane Mountain Dojo Arena', 'Cloud-Crane Mountain Dojo Gate']);
    expect(Object.keys(fallback.landmark).sort()).toEqual(Object.keys(real.landmark).sort());
    expect(Object.keys(fallback.landmark.anchors).sort()).toEqual(Object.keys(real.landmark.anchors).sort());
    expect(fallback.doors).toEqual([]);
    expect(fallback.props.map((p) => p.tag).sort()).toEqual(['dojo_dummy_0', 'dojo_dummy_1', 'dojo_dummy_2', 'technique_stele', 'technique_workbench']);
  }, 20_000);

  it('the seam is the only importer of the pack (the prop catalog takes DOJO_PROPS alone)', () => {
    const importers: string[] = [];
    for (const [file, text] of Object.entries(SOURCES)) {
      if (file.includes('/src/voxel/dojo/')) continue;
      // (The pack is `src/voxel/dojo`; `src/npc/dojo` is the school's people and is nobody's business here.)
      const lands = (spec: string): boolean => {
        const at = file.split('/').slice(0, -1);
        for (const part of spec.split('/')) part === '..' ? at.pop() : part !== '.' && at.push(part);
        return at.join('/').includes('/src/voxel/dojo');
      };
      if ([...text.matchAll(/from\s+['"]([^'"]*\/dojo(?:\/[A-Za-z]+)?)['"]/g)].some((m) => lands(m[1]))) importers.push(file.replace('../src/', ''));
    }
    expect(importers.sort()).toEqual(['packs/schoolDojoPack.ts', 'voxel/props/catalog/index.ts']);
    const catalog = SOURCES['../src/voxel/props/catalog/index.ts'];
    expect(catalog.match(/from\s+['"][^'"]*dojo[^'"]*['"]/g)).toEqual(["from '../../dojo/props'"]);
    expect(catalog).toContain("import { DOJO_PROPS } from '../../dojo/props';");
  });
});

describe('weaponDoorPack: what a hand holds', () => {
  const keys = WEAPON_CLASSES.flatMap((cls) => MATERIAL_TIERS.map((tier) => `${cls}:${tier}`));

  it.each(keys)('%s exposes its left item and sockets exactly where the rig authors them', (key) => {
    const model = PACK.held(key)!, def = getGear(key);
    expect(model).not.toBeNull();
    const paired = def.parts.length > 1;
    expect(model.leftGroup !== null).toBe(paired);
    expect(model.leftTip !== null).toBe(paired);
    expect(model.leftBase !== null).toBe(paired);
    expect(model.tip).not.toBeNull();
    expect(model.base).not.toBeNull();
    const authorsOffhand = def.parts[0].sockets.some((s) => s.id === 'offhand');
    expect(model.offhand !== null).toBe(authorsOffhand);
    if (model.offhand) expect(model.offhand.name).toBe('socket:offhand');
  });

  it('twin daggers are the pair; the greatsword, spear and staff author the off-hand socket', () => {
    const has = (cls: string, what: 'leftGroup' | 'offhand'): boolean => PACK.held(`${cls}:iron`)![what] !== null;
    expect(WEAPON_CLASSES.filter((c) => has(c, 'leftGroup'))).toEqual(['twin_daggers']);
    expect(WEAPON_CLASSES.filter((c) => has(c, 'offhand'))).toEqual(['greatsword', 'spear', 'staff']);
  });

  it('launchers have a muzzle and no left hand', () => {
    for (const id of ['qi_launcher_t1', 'qi_launcher_t2', 'qi_launcher_t3']) {
      const model = PACK.held(id)!;
      expect(model.muzzle).not.toBeNull();
      expect(model.leftGroup).toBeNull();
    }
  });

  it('an unknown key has no model', () => {
    expect(PACK.held('ikea_shelf')).toBeNull();
  });
});
