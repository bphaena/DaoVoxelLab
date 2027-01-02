/**
 * Emerald Hollow: the valley village of Milestone 1, as a society spec.
 *
 * Seventeen named villagers (names and roles from docs/MILESTONE1_PLAN.md section 3.2), their
 * places (section 2.3), and a little starting history so day 1 already has hooks to pull on.
 * The engine's stock lines are written in this town's wording, so it carries no `words`.
 */

import type { PersonSpec, SocietySpec } from '../cast';
import type { Place, PlaceId } from '../types';

/** Places from MILESTONE1_PLAN.md section 2.3 (ids match the sim's PlaceId strings). A fresh list each call: states own their places. */
export function emeraldHollowPlaces(): Place[] {
  /** `open` = under the sky (the fields, the wood, the quarry face). */
  const P = (id: PlaceId, name: string, kind: Place['kind'], blurb: string, open = false): Place => ({ id, name, kind, ownerId: null, blurb, open });
  return [
    P('inn', 'Drunken Crane Inn', 'public', 'Supper, wages and every rumor in the valley.'),
    P('hall', 'Jade Cloud Pavilion', 'public', 'The town hall. The Elder holds court there.'),
    P('bakery', 'Golden Wheat Bakery', 'work', 'Bread for the whole village, hot from the brick oven.'),
    P('forge', 'Iron Crane Forge', 'work', 'Tools, nails and the odd blade.'),
    P('barracks', 'Crane Watchtower', 'work', 'Where the watch sleeps and sharpens spears.'),
    P('guardpost', 'South Gate Guard Post', 'work', 'Weapon rack, brazier, and a bored sentry.'),
    P('scripture', 'Moonlit Scripture Hall', 'home', 'Scrolls, dust and the Steward.'),
    P('teahouse', 'Plum Blossom Teahouse', 'public', 'Quiet tea and builders arguing about joinery.'),
    P('barn', 'Harvest Barn', 'work', "The village's grain and the builders' timber yard."),
    P('farm', 'Wheat Fields', 'work', 'Twelve plots either side of the south road.', true),
    P('farmstead', 'Farmstead Cottage', 'home', 'Home of the farmers.'),
    P('woods', 'Whispering Pine Wood', 'work', 'Pines, bamboo and the sound of axes.', true),
    P('lodge', "Woodcutters' Lodge", 'home', 'Home of the Lin brothers.'),
    P('mine', 'Hollow Quarry', 'work', 'Six iron veins in a red cliff.', true),
    P('bunkhouse', "Miners' Bunkhouse", 'home', 'Home of the miners.'),
    P('cave', 'Hollow of the Stone Guardian', 'public', 'Monsters. Nobody sensible goes in.'),
  ];
}

/** Section 3.2 of the plan: exact names and roles. Personalities are this engine's invention. */
export const EMERALD_HOLLOW_CAST: readonly PersonSpec[] = [
  { name: 'Elder Bai Songhe', short: 'Elder Bai', role: 'Chief', sex: 'm', status: 95, sliders: [10, 70, 20, 40, 45], voice: 'courtly', wants: ['status', 'peace'], traits: ['honorable', 'proud'], home: 'hall', work: 'hall', coin: 80 },
  { name: 'Steward Wen Zhu', short: 'Wen Zhu', role: 'Scribe', sex: 'm', status: 70, sliders: [65, -45, -30, -10, 80], voice: 'sly', wants: ['wealth', 'status'], traits: ['greedy', 'crooked', 'shrewd'], home: 'scripture', work: 'hall', coin: 90 },
  { name: 'Auntie Mai Xiang', short: 'Auntie Mai', role: 'Baker', sex: 'f', status: 55, sliders: [-45, 40, 0, 85, -10], voice: 'pious', wants: ['family', 'craft'], traits: ['generous', 'kind', 'gossip'], home: 'bakery', work: 'bakery', coin: 40 },
  { name: 'Tie Dachui', short: 'Dachui', role: 'Blacksmith', sex: 'm', status: 55, sliders: [0, 55, 60, 20, -30], voice: 'blunt', wants: ['craft', 'love'], traits: ['honorable', 'brave', 'proud'], home: 'forge', work: 'forge', coin: 45 },
  { name: 'Madam Hu', short: 'Madam Hu', role: 'Innkeeper', sex: 'f', status: 60, sliders: [45, 5, 40, 45, 65], voice: 'sly', wants: ['wealth', 'knowledge'], traits: ['shrewd', 'gossip'], home: 'inn', work: 'inn', coin: 70 },
  { name: 'Tian Da', role: 'Farmer', sex: 'm', status: 30, sliders: [20, 45, 10, 30, -20], voice: 'blunt', wants: ['family', 'peace'], traits: ['proud'], home: 'farmstead', work: 'farm' },
  { name: 'Tian Er', role: 'Farmer', sex: 'm', status: 25, sliders: [-10, 20, 45, 50, 0], voice: 'hothead', wants: ['love', 'glory'], traits: ['kind', 'romantic', 'hot_tempered'], home: 'farmstead', work: 'farm' },
  { name: 'He Miao', role: 'Farmer', sex: 'f', status: 25, sliders: [-20, 35, -45, 60, 10], voice: 'shy', wants: ['love', 'safety'], traits: ['timid', 'kind', 'romantic'], home: 'farmstead', work: 'farm' },
  { name: 'Lin Fu', role: 'Woodcutter', sex: 'm', status: 30, sliders: [35, -10, 55, -20, 15], voice: 'hothead', wants: ['glory', 'wealth'], traits: ['brave', 'hot_tempered', 'proud'], home: 'lodge', work: 'woods' },
  { name: 'Lin Song', role: 'Woodcutter', sex: 'm', status: 25, sliders: [-30, 50, -10, 40, -45], voice: 'pious', wants: ['peace', 'family'], traits: ['honorable', 'devout', 'guileless'], home: 'lodge', work: 'woods' },
  { name: 'Shi Tou', role: 'Miner', sex: 'm', status: 25, sliders: [15, 10, 35, -45, -20], voice: 'blunt', wants: ['revenge', 'freedom'], traits: ['cold', 'jealous'], home: 'bunkhouse', work: 'mine' },
  { name: 'Kuang Liang', role: 'Miner', sex: 'm', status: 25, sliders: [55, -25, -15, 10, 40], voice: 'sly', wants: ['wealth', 'safety'], traits: ['greedy', 'gossip'], home: 'bunkhouse', work: 'mine' },
  { name: 'Mu Jiang', role: 'Builder', sex: 'm', status: 35, sliders: [-15, 60, 25, 35, 5], voice: 'courtly', wants: ['craft', 'justice'], traits: ['honorable', 'devout'], home: 'teahouse', work: 'barn' },
  { name: 'Zhu Ping', role: 'Builder', sex: 'f', status: 30, sliders: [5, 15, 50, 55, 20], voice: 'hothead', wants: ['craft', 'freedom'], traits: ['brave', 'kind', 'romantic'], home: 'teahouse', work: 'barn' },
  { name: 'Captain Yue Feng', short: 'Captain Yue', role: 'Guard Captain', sex: 'f', status: 80, sliders: [-20, 85, 75, 5, 30], voice: 'blunt', wants: ['justice', 'glory'], traits: ['honorable', 'brave', 'proud'], home: 'barracks', work: 'barracks', isGuard: true, coin: 50 },
  { name: 'Luo Gang', role: 'Guard', sex: 'm', status: 45, sliders: [30, 25, 55, 15, -10], voice: 'hothead', wants: ['glory', 'wealth'], traits: ['brave', 'hot_tempered'], home: 'barracks', work: 'guardpost', isGuard: true },
  { name: 'Han Shan', role: 'Guard', sex: 'm', status: 40, sliders: [-25, 65, 5, 45, -15], voice: 'shy', wants: ['love', 'justice'], traits: ['honorable', 'romantic'], home: 'barracks', work: 'guardpost', isGuard: true },
];

export const EMERALD_HOLLOW_SOCIETY: SocietySpec = {
  town: 'Emerald Hollow',
  places: emeraldHollowPlaces,
  playerAt: 'inn',
  cast: EMERALD_HOLLOW_CAST,
  owners: [
    ['hall', 'Elder Bai Songhe'], ['bakery', 'Auntie Mai Xiang'], ['forge', 'Tie Dachui'], ['inn', 'Madam Hu'],
    ['barracks', 'Captain Yue Feng'], ['scripture', 'Steward Wen Zhu'], ['farmstead', 'Tian Da'], ['farm', 'Tian Da'],
    ['lodge', 'Lin Fu'], ['bunkhouse', 'Shi Tou'], ['teahouse', 'Mu Jiang'], ['guardpost', 'Luo Gang'],
  ],
  chief: 'Elder Bai Songhe',
  captain: 'Captain Yue Feng',
  ties: [
    { op: 'relate', a: 'Tian Da', b: 'Tian Er', kind: 'sibling' },
    { op: 'relate', a: 'Lin Fu', b: 'Lin Song', kind: 'sibling' },
    { op: 'relate', a: 'Mu Jiang', b: 'Zhu Ping', kind: 'friend' },
    { op: 'relate', a: 'Auntie Mai Xiang', b: 'Madam Hu', kind: 'friend' },
    { op: 'relate', a: 'Lin Fu', b: 'Shi Tou', kind: 'rival' },
    { op: 'bond', a: 'Luo Gang', b: 'Han Shan', ab: { affection: 35, trust: 40 } },
    { op: 'bond', a: 'Luo Gang', b: 'Captain Yue Feng', ab: { respect: 25, trust: 25 }, ba: { respect: 20, trust: 30 } },
    { op: 'bond', a: 'Tie Dachui', b: 'Madam Hu', ab: { affection: 35, romance: 32, trust: 25 }, ba: { affection: 30, romance: 28, trust: 20 } },
    { op: 'bond', a: 'Tian Er', b: 'He Miao', ab: { affection: 40, romance: 38, trust: 30 }, ba: { affection: 40, romance: 42, trust: 35 } },
    { op: 'bond', a: 'Han Shan', b: 'Captain Yue Feng', ab: { affection: 50, romance: 60, respect: 40, trust: 30 }, ba: { affection: 15, respect: 20, trust: 30 } },
    // The Elder trusts his Steward. The Steward does not return it.
    { op: 'tie', from: 'Elder Bai Songhe', to: 'Steward Wen Zhu', delta: { trust: 50, respect: 30 } },
    { op: 'tie', from: 'Steward Wen Zhu', to: 'Elder Bai Songhe', delta: { trust: -10, respect: -30 } },
  ],
  // Three buried secrets.
  facts: [
    { verb: 'skims', subject: 'Steward Wen Zhu', knowers: ['Steward Wen Zhu', 'Madam Hu'] },
    { verb: 'loves', subject: 'Han Shan', object: 'Captain Yue Feng', knowers: ['Han Shan', 'Luo Gang'] },
    {
      verb: 'memory', subject: 'Lin Fu', object: 'Shi Tou', kind: 'secret', valence: -35, weight: 50,
      tpl: "{S} [gambled away] {O}'s whole season of wages at dice and never repaid a coin",
      knowers: ['Lin Fu', 'Shi Tou', 'Kuang Liang'],
    },
  ],
};
