/**
 * Redstone Gorge's cast (Phase 2 Step 1 plan §7): 16 named villagers, deliberately not 17.
 * A mining town: four miners and two smiths, but one farmer and one woodcutter, so it eats and
 * burns more than it grows.
 */
import type { CastEntry } from '../villagers';

export const REDSTONE_GORGE_CAST: readonly CastEntry[] = [
  { name: 'Forge-Matron Lei Hongyu', role: 'chief', shift: 'day', home: 'hall', work: 'hall' },
  { name: 'Assayer Qian Suan', role: 'scribe', shift: 'day', home: 'scripture', work: 'hall' },
  { name: 'Granny Dou', role: 'baker', shift: 'day', home: 'bakery', work: 'bakery' },
  { name: 'Lei Tiezhu', role: 'blacksmith', shift: 'day', home: 'forge', work: 'forge' },
  { name: 'Hammer-Sister Yan', role: 'blacksmith', shift: 'day', home: 'forge', work: 'forge' },
  { name: 'Old Ma', role: 'innkeeper', shift: 'late', home: 'inn', work: 'inn' },
  { name: 'Gu Tian', role: 'farmer', shift: 'day', home: 'farmstead', work: 'farm' },
  { name: 'Chai Laosan', role: 'woodcutter', shift: 'day', home: 'lodge', work: 'woods' },
  { name: 'Shi Dali', role: 'miner', shift: 'day', home: 'bunkhouse', work: 'mine' },
  { name: 'Shi Erniu', role: 'miner', shift: 'day', home: 'bunkhouse', work: 'mine' },
  { name: 'Kuang Hei', role: 'miner', shift: 'day', home: 'bunkhouse', work: 'mine' },
  { name: 'Pickhand Luo', role: 'miner', shift: 'day', home: 'bunkhouse', work: 'mine' },
  { name: 'Mason Tu', role: 'builder', shift: 'day', home: 'teahouse', work: 'barn' },
  { name: 'Captain Iron-Brow Shan', role: 'guard', shift: 'day', home: 'barracks', work: 'guardpost' },
  { name: 'Tong Zhu', role: 'guard', shift: 'late', home: 'barracks', work: 'guardpost' },
  { name: 'Xia Lian', role: 'guard', shift: 'night', home: 'barracks', work: 'guardpost' },
];
