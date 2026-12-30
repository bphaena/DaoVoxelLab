/** Emerald Hollow's cast (Milestone 1 plan §3.2): 17 named villagers. */
import type { CastEntry } from '../villagers';

/** Plan §3.2: 17 named villagers. */
export const EMERALD_HOLLOW_CAST: readonly CastEntry[] = [
  { name: 'Elder Bai Songhe', role: 'chief', shift: 'day', home: 'hall', work: 'hall' },
  { name: 'Steward Wen Zhu', role: 'scribe', shift: 'day', home: 'scripture', work: 'hall' },
  { name: 'Auntie Mai Xiang', role: 'baker', shift: 'day', home: 'bakery', work: 'bakery' },
  { name: 'Tie Dachui', role: 'blacksmith', shift: 'day', home: 'forge', work: 'forge' },
  { name: 'Madam Hu', role: 'innkeeper', shift: 'late', home: 'inn', work: 'inn' },
  { name: 'Tian Da', role: 'farmer', shift: 'day', home: 'farmstead', work: 'farm' },
  { name: 'Tian Er', role: 'farmer', shift: 'day', home: 'farmstead', work: 'farm' },
  { name: 'He Miao', role: 'farmer', shift: 'day', home: 'farmstead', work: 'farm' },
  { name: 'Lin Fu', role: 'woodcutter', shift: 'day', home: 'lodge', work: 'woods' },
  { name: 'Lin Song', role: 'woodcutter', shift: 'day', home: 'lodge', work: 'woods' },
  { name: 'Shi Tou', role: 'miner', shift: 'day', home: 'bunkhouse', work: 'mine' },
  { name: 'Kuang Liang', role: 'miner', shift: 'day', home: 'bunkhouse', work: 'mine' },
  { name: 'Mu Jiang', role: 'builder', shift: 'day', home: 'teahouse', work: 'barn' },
  { name: 'Zhu Ping', role: 'builder', shift: 'day', home: 'teahouse', work: 'barn' },
  { name: 'Captain Yue Feng', role: 'guard', shift: 'day', home: 'barracks', work: 'guardpost' },
  { name: 'Luo Gang', role: 'guard', shift: 'late', home: 'barracks', work: 'guardpost' },
  { name: 'Han Shan', role: 'guard', shift: 'night', home: 'barracks', work: 'guardpost' },
];
