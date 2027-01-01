/** Where things happen in the tree. Positions only, in local space; `tests/treeDungeon.test.ts` holds each to the voxels. */
import { polar } from './kit';
import {
  TREE_CENTER as C, zoneAt,
  type AirAnchor, type GrappleAnchor, type LootChest, type SpawnAnchor, type TreeBox, type TreeDungeon, type TreePropPlacement,
} from './schema';

type Anchors = Pick<TreeDungeon, 'entrySpawn' | 'spiderSpawns' | 'lootChests' | 'caterpillarSpawn' | 'cocoonAnchor' | 'waspSpawns' | 'butterflyAirCenter' | 'grappleAnchors' | 'propPlacements' | 'climb' | 'halls'>;

const at = (id: string, x: number, y: number, z: number): SpawnAnchor => ({ id, zone: zoneAt(y), x, y, z });
/** On a spiral stair or a round floor: angle about the trunk, distance from its axis. */
const round = (id: string, deg: number, r: number, y: number): SpawnAnchor => { const p = polar(deg, r); return at(id, Math.round(p.x), y, Math.round(p.z)); };

const chest = (id: string, tier: LootChest['tier'], x: number, y: number, z: number, rot: LootChest['rot'], front: readonly [number, number]): LootChest =>
  ({ ...at(id, x, y, z), rot, tier, front: { x: front[0], y, z: front[1] } });

const lootChests: readonly LootChest[] = [
  chest('root_alcove_east', 'budding', 31, 1, 31, 1, [30, 30]),
  chest('root_alcove_west', 'budding', 12, 1, 31, 3, [14, 30]),
  chest('root_landing', 'ripening', 21, 5, 8, 0, [21, 11]),
  chest('nursery_balcony', 'ripening', 19, 17, 6, 0, [19, 8]),
  chest('dome_balcony', 'ripe', 24, 33, 6, 0, [25, 8]),
  chest('bough_cache', 'ripe', 40, 49, 40, 1, [39, 40]),
  chest('crown_west', 'ancient', 40, 62, 19, 1, [38, 20]),
  chest('crown_heart', 'ancient', 41, 62, 21, 1, [39, 22]),
  chest('crown_east', 'ancient', 40, 62, 24, 1, [38, 24]),
];

const prop = (propId: string, x: number, y: number, z: number, rot: TreePropPlacement['rot'] = 0): TreePropPlacement => ({ propId, x, y, z, rot });

const propPlacements: readonly TreePropPlacement[] = [
  ...lootChests.map((c): TreePropPlacement => ({ propId: 'treasury_chest', x: c.x, y: c.y, z: c.z, rot: c.rot, tag: c.id })),
  // Root cavern: a camp by the south arch that nobody came back to.
  prop('crate_and_barrel_stack', 26, 1, 29, 2),
  prop('spirit_crystal_cluster', 15, 1, 20, 3),
  prop('spirit_crystal_cluster', 23, 1, 24, 0),
  // Lower chamber: what the spiders' catch was carrying.
  prop('weapon_rack', 14, 17, 17, 3),
  prop('crate_and_barrel_stack', 15, 17, 14, 0),
  // Upper chamber: an old hermit's floor.
  prop('meditation_mat', 20, 33, 25, 2),
  prop('bonsai_stand', 24, 33, 25, 2),
  prop('scroll_bookshelf', 20, 33, 18, 0),
  // Gauntlet and crown.
  prop('crate_and_barrel_stack', 1, 49, 39, 0),
  prop('stone_garden_lantern', 38, 52, 2, 0),
  prop('bonsai_stand', 5, 62, 25, 3),
  prop('stone_garden_lantern', 37, 62, 15, 1),
  prop('stone_garden_lantern', 37, 62, 28, 1),
  prop('meditation_mat', 5, 62, 17, 3),
];

const grapple = (id: string, x: number, y: number, z: number, from: readonly [number, number, number]): GrappleAnchor =>
  ({ ...at(id, x, y, z), from: { x: from[0], y: from[1], z: from[2] } });

const grappleAnchors: readonly GrappleAnchor[] = [
  grapple('cavern_rib', 23, 14, 19, [24, 1, 28]),
  grapple('lower_bridge', 22, 25, 22, [20, 17, 22]),
  grapple('upper_bridge', 22, 40, 22, [22, 33, 20]),
  grapple('dome', 24, 55, 18, [22, 41, 22]),
  grapple('portal_lintel', 8, 54, 22, [4, 48, 24]),
  grapple('south_bridge', 22, 47, 39, [22, 26, 37]),
  grapple('last_stair', 31, 53, 4, [38, 52, 6]),
  grapple('crown_gate', 12, 69, 8, [22, 61, 22]),
  grapple('treasury_lintel', 37, 67, 22, [22, 61, 22]),
  grapple('giant_south_west', 8, 66, 39, [22, 61, 22]),
  grapple('giant_south_east', 37, 64, 37, [22, 61, 22]),
];

const halls: readonly TreeBox[] = [
  { name: 'lower chamber, under the bridge', min: { x: C - 3, y: 17, z: C - 4 }, max: { x: C + 4, y: 23, z: C } },
  { name: 'boss floor', min: { x: C - 12, y: 61, z: C - 12 }, max: { x: C + 12, y: 81, z: C + 12 } },
];

export const ANCHORS: Anchors = {
  entrySpawn: at('entry', 22, 1, 37),
  spiderSpawns: {
    root_cavern: [at('cavern_spider_1', 18, 1, 26), at('cavern_spider_2', 28, 1, 18), at('cavern_spider_3', 17, 1, 17)],
    trunk_chambers: [
      at('nursery_spider_1', 18, 17, 20), at('nursery_spider_2', 25, 17, 18), at('nursery_spider_3', 26, 17, 25),
      at('dome_spider_1', 18, 33, 22), at('dome_spider_2', 26, 33, 21), at('dome_spider_3', 22, 33, 15), at('dome_spider_4', 17, 33, 29),
    ],
    branch_gauntlet: [at('bough_spider_1', 5, 49, 36), at('bough_spider_2', 22, 48, 40), at('bough_spider_3', 40, 49, 24), at('bough_spider_4', 38, 52, 5)],
  },
  lootChests,
  caterpillarSpawn: at('silk_wurm', 27, 61, 27),
  cocoonAnchor: at('spirit_cocoon', C, 61, C),
  waspSpawns: [0, 60, 120, 180, 240, 300].map((a, i): AirAnchor => round(`bomber_wasp_${i + 1}`, a + 15, 8, 65 + (i % 2) * 2)),
  butterflyAirCenter: at('monarch_butterfly', C, 72, C),
  grappleAnchors,
  propPlacements,
  climb: [
    at('south arch', 22, 1, 37), at('cavern floor', 22, 1, 27), round('root stair', 128, 9.2, 2), round('root landing', 180, 9.2, 5), round('over the west arch', 272, 9.2, 9),
    at('lower chamber', 22, 17, 22), round('lower landing', 180, 9.2, 26), at('lower bridge', 22, 26, 22), at('south balcony', 22, 26, 36),
    at('upper chamber', 22, 33, 24), round('upper landing', 90, 9.2, 41), at('upper bridge', 22, 41, 22), at('portal', 9, 48, 22),
    at('west bough', 4, 48, 27), at('south-west bough', 5, 49, 38), at('south bridge', 22, 48, 40), at('south-east bough', 39, 50, 37),
    at('east bridge', 40, 49, 22), at('north-east bough', 39, 52, 5), at('last stair', 24, 57, 4), at('crown gate', 12, 62, 8), at('crown', C, 61, C),
  ],
  halls,
};
