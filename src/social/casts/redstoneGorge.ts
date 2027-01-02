/**
 * Redstone Gorge: the mining town at the far end of the Trade Road, as a society spec.
 *
 * Sixteen people, the same names in the same order as the sim's cast
 * (`src/sim/casts/redstoneGorge.ts`), in the places the sim's layout names
 * (`src/sim/layouts/redstoneGorge.ts`). A harder, prouder town than Emerald Hollow: more pride
 * and temper, less warmth, a Forge-Matron who measures herself against the Elder down the road,
 * and a watch captain whose honour is not what the town thinks it is.
 *
 * Everything here is made of what the engine already has: sliders, traits, wants, voices, kin
 * and ties, and a handful of starting facts.
 */

import type { PersonSpec, SocietySpec } from '../cast';
import type { Place, PlaceId } from '../types';

/** Ids match the sim's PlaceId strings; names are the sim layout's. A fresh list each call. */
export function redstoneGorgePlaces(): Place[] {
  /** `open` = under the sky (the terraces, the pine stand, the square, the gate, the lanes). */
  const P = (id: PlaceId, name: string, kind: Place['kind'], blurb: string, open = false): Place => ({ id, name, kind, ownerId: null, blurb, open });
  return [
    P('inn', 'Ember Kettle Inn', 'public', 'Hot broth, cold looks, and every rumor the road brings in.'),
    P('hall', 'Red Anvil Hall', 'public', 'The town hall. The Forge-Matron judges there, under her own anvil.'),
    P('bakery', "Dou's Oven", 'work', 'Flatbread by the stack, baked for people who work underground.'),
    P('forge', 'Great Redstone Forge', 'work', 'Two halls, never cold. Tools for the whole road.'),
    P('barracks', 'Gorge Watchtower & Jail', 'work', 'Where the watch sleeps, and where it keeps those it catches.'),
    P('guardpost', 'West Gatehouse', 'work', 'The one way in. Somebody is always counting who uses it.'),
    P('scripture', 'Ancestor Shrine', 'home', 'Incense, name-tablets, and the Assayer and his scales.'),
    P('teahouse', 'Slag-Heap Teahouse', 'public', 'Bitter tea with a view of the tailings.'),
    P('barn', 'Rock Granary', 'work', "The town's grain, behind stone, and the mason's yard."),
    P('farm', 'Terrace Plots', 'work', 'A few stubborn fields cut into the gorge wall.', true),
    P('farmstead', 'Terrace Cottage', 'home', 'Home of the only farmer in town.'),
    P('woods', 'Scrub Pine Stand', 'work', 'Thin pines, and never enough of them for the forge.', true),
    P('lodge', 'Gorge Sawpit', 'home', 'Sawdust, pit-props, and the woodcutter.'),
    P('mine', 'Deep Vein Mine', 'work', 'The reason anyone lives here.'),
    P('bunkhouse', "Miners' Row", 'home', 'Home of the miners.'),
    P('plaza', 'Anvil Square', 'public', 'The square, the old anvil, and the Gorge Notice Board.', true),
    P('gate', 'West Gate', 'public', 'Where the Trade Road leaves the gorge.', true),
    { ...P('road', 'the gorge lanes', 'public', 'Between one door and the next.', true), way: true },
  ];
}

/** Names and roles are the sim's. Personalities are this engine's invention. */
export const REDSTONE_GORGE_CAST: readonly PersonSpec[] = [
  { name: 'Forge-Matron Lei Hongyu', short: 'Matron Lei', role: 'Chief', sex: 'f', status: 95, sliders: [30, 55, 70, -5, 50], voice: 'blunt', wants: ['status', 'craft'], traits: ['honorable', 'brave', 'proud'], home: 'hall', work: 'hall', coin: 80 },
  { name: 'Assayer Qian Suan', short: 'Assayer Qian', role: 'Scribe', sex: 'm', status: 70, sliders: [35, 60, -25, -45, 75], voice: 'courtly', wants: ['knowledge', 'justice'], traits: ['honorable', 'cold', 'shrewd'], home: 'scripture', work: 'hall', coin: 60 },
  { name: 'Granny Dou', short: 'Granny Dou', role: 'Baker', sex: 'f', status: 55, sliders: [15, 25, 40, 30, 45], voice: 'sly', wants: ['family', 'knowledge'], traits: ['gossip', 'proud'], home: 'bakery', work: 'bakery', coin: 40 },
  { name: 'Lei Tiezhu', short: 'Tiezhu', role: 'Blacksmith', sex: 'm', status: 50, sliders: [10, 40, 65, 15, -25], voice: 'hothead', wants: ['glory', 'love'], traits: ['brave', 'hot_tempered', 'proud'], home: 'forge', work: 'forge', coin: 45 },
  { name: 'Hammer-Sister Yan', short: 'Sister Yan', role: 'Blacksmith', sex: 'f', status: 50, sliders: [-10, 60, 55, 5, 10], voice: 'blunt', wants: ['craft', 'justice'], traits: ['honorable', 'brave', 'proud'], home: 'forge', work: 'forge', coin: 45 },
  { name: 'Old Ma', short: 'Old Ma', role: 'Innkeeper', sex: 'm', status: 60, sliders: [55, 10, 20, 35, 60], voice: 'sly', wants: ['wealth', 'knowledge'], traits: ['greedy', 'shrewd', 'gossip'], home: 'inn', work: 'inn', coin: 70 },
  { name: 'Gu Tian', role: 'Farmer', sex: 'm', status: 30, sliders: [10, 45, -20, 45, -45], voice: 'pious', wants: ['peace', 'family'], traits: ['devout', 'guileless'], home: 'farmstead', work: 'farm' },
  { name: 'Chai Laosan', role: 'Woodcutter', sex: 'm', status: 30, sliders: [30, 5, 45, -15, 20], voice: 'hothead', wants: ['freedom', 'wealth'], traits: ['hot_tempered', 'jealous'], home: 'lodge', work: 'woods' },
  { name: 'Shi Dali', role: 'Miner', sex: 'm', status: 35, sliders: [15, 35, 60, 10, -15], voice: 'blunt', wants: ['family', 'glory'], traits: ['brave', 'proud'], home: 'bunkhouse', work: 'mine' },
  { name: 'Shi Erniu', role: 'Miner', sex: 'f', status: 25, sliders: [-15, 30, -30, 55, 0], voice: 'shy', wants: ['love', 'family'], traits: ['kind', 'romantic'], home: 'bunkhouse', work: 'mine' },
  { name: 'Kuang Hei', role: 'Miner', sex: 'm', status: 25, sliders: [60, -45, 30, -30, 45], voice: 'sly', wants: ['wealth', 'revenge'], traits: ['greedy', 'crooked', 'jealous'], home: 'bunkhouse', work: 'mine' },
  { name: 'Pickhand Luo', role: 'Miner', sex: 'm', status: 30, sliders: [5, 50, 45, -10, -30], voice: 'blunt', wants: ['justice', 'freedom'], traits: ['honorable', 'hot_tempered'], home: 'bunkhouse', work: 'mine' },
  { name: 'Mason Tu', role: 'Builder', sex: 'm', status: 40, sliders: [0, 55, 15, 30, 25], voice: 'courtly', wants: ['craft', 'peace'], traits: ['honorable', 'proud'], home: 'teahouse', work: 'barn' },
  { name: 'Captain Iron-Brow Shan', short: 'Captain Shan', role: 'Guard Captain', sex: 'm', status: 80, sliders: [55, -45, 70, -20, 40], voice: 'blunt', wants: ['wealth', 'status'], traits: ['crooked', 'brave', 'proud'], home: 'barracks', work: 'guardpost', isGuard: true, coin: 50 },
  { name: 'Tong Zhu', role: 'Guard', sex: 'm', status: 45, sliders: [20, 30, 50, 20, -45], voice: 'hothead', wants: ['glory', 'love'], traits: ['brave', 'guileless'], home: 'barracks', work: 'guardpost', isGuard: true },
  { name: 'Xia Lian', role: 'Guard', sex: 'f', status: 40, sliders: [-20, 70, 30, 20, 35], voice: 'pious', wants: ['justice', 'knowledge'], traits: ['honorable', 'devout'], home: 'barracks', work: 'guardpost', isGuard: true },
];

export const REDSTONE_GORGE_SOCIETY: SocietySpec = {
  town: 'Redstone Gorge',
  places: redstoneGorgePlaces,
  playerAt: 'inn',
  cast: REDSTONE_GORGE_CAST,
  owners: [
    ['hall', 'Forge-Matron Lei Hongyu'], ['bakery', 'Granny Dou'], ['forge', 'Forge-Matron Lei Hongyu'], ['inn', 'Old Ma'],
    ['barracks', 'Captain Iron-Brow Shan'], ['guardpost', 'Captain Iron-Brow Shan'], ['scripture', 'Assayer Qian Suan'],
    ['farmstead', 'Gu Tian'], ['farm', 'Gu Tian'], ['lodge', 'Chai Laosan'], ['bunkhouse', 'Shi Dali'], ['teahouse', 'Mason Tu'],
  ],
  chief: 'Forge-Matron Lei Hongyu',
  captain: 'Captain Iron-Brow Shan',
  ties: [
    // The Forge-Matron's son works her forge beside the smith everyone says is better than he is.
    { op: 'relate', a: 'Lei Tiezhu', b: 'Forge-Matron Lei Hongyu', kind: 'parent' },
    { op: 'relate', a: 'Lei Tiezhu', b: 'Hammer-Sister Yan', kind: 'rival' },
    { op: 'relate', a: 'Shi Dali', b: 'Shi Erniu', kind: 'sibling' },
    { op: 'relate', a: 'Shi Dali', b: 'Pickhand Luo', kind: 'friend' },
    { op: 'relate', a: 'Granny Dou', b: 'Old Ma', kind: 'friend' },
    { op: 'relate', a: 'Mason Tu', b: 'Gu Tian', kind: 'friend' },
    { op: 'relate', a: 'Chai Laosan', b: 'Kuang Hei', kind: 'rival' },
    // The heir and the miner's sister; her brother does not care for it.
    { op: 'bond', a: 'Lei Tiezhu', b: 'Shi Erniu', ab: { affection: 40, romance: 40, trust: 25 }, ba: { affection: 40, romance: 42, trust: 30 } },
    { op: 'tie', from: 'Shi Dali', to: 'Lei Tiezhu', delta: { affection: -20, trust: -20 } },
    // The watch: one guard who would follow the Captain anywhere, one who has started counting.
    { op: 'bond', a: 'Tong Zhu', b: 'Captain Iron-Brow Shan', ab: { respect: 30, trust: 30 }, ba: { respect: 5, trust: 20 } },
    { op: 'tie', from: 'Xia Lian', to: 'Captain Iron-Brow Shan', delta: { respect: -15, trust: -30 } },
    { op: 'bond', a: 'Tong Zhu', b: 'Hammer-Sister Yan', ab: { affection: 50, romance: 55, respect: 40, trust: 30 }, ba: { affection: 15, respect: 15, trust: 25 } },
    // The Forge-Matron leans on her Captain and her Assayer. Only one of them deserves it.
    { op: 'tie', from: 'Forge-Matron Lei Hongyu', to: 'Captain Iron-Brow Shan', delta: { respect: 25, trust: 45 } },
    { op: 'tie', from: 'Captain Iron-Brow Shan', to: 'Forge-Matron Lei Hongyu', delta: { respect: -25, trust: -10 } },
    { op: 'bond', a: 'Forge-Matron Lei Hongyu', b: 'Assayer Qian Suan', ab: { respect: 20, trust: 25 }, ba: { respect: 20, trust: 15 } },
    // Nobody can report the Captain to the Captain. The innkeeper has one guard he would tell, and she would listen.
    { op: 'tie', from: 'Old Ma', to: 'Xia Lian', delta: { affection: 25, trust: 35 } },
    { op: 'tie', from: 'Xia Lian', to: 'Old Ma', delta: { affection: 15, trust: 30 } },
  ],
  facts: [
    // The law itself is bent here, and the innkeeper is sitting on it.
    { verb: 'skims', subject: 'Captain Iron-Brow Shan', knowers: ['Captain Iron-Brow Shan', 'Old Ma'] },
    { verb: 'loves', subject: 'Tong Zhu', object: 'Hammer-Sister Yan', knowers: ['Tong Zhu', 'Xia Lian'] },
    {
      verb: 'memory', subject: 'Kuang Hei', object: 'Pickhand Luo', kind: 'secret', valence: -35, weight: 50,
      tpl: "{S} [cracked the Forge-Matron's best crucible] and let {O} take the blame and a season of docked wages for it",
      knowers: ['Kuang Hei', 'Chai Laosan'],
    },
    // No secret at all: the whole town heard it, and is rather proud of it.
    {
      verb: 'memory', subject: 'Forge-Matron Lei Hongyu', kind: 'deed', secret: false, valence: 0, weight: 35,
      tpl: '{S} [swore in Anvil Square] that Elder Bai Songhe of Emerald Hollow would never again buy Redstone iron cheap',
      cause: "Emerald Hollow's buyers had beaten the price of Redstone iron down season after season",
      against: 'Emerald Hollow',
      knowers: 'everyone',
    },
  ],
  words: {
    court: 'Red Anvil Hall',
    cell: 'the Gorge Watchtower cell',
    steward: 'assayer',
    say: [
      ['the Elder', 'the Forge-Matron'],
      ['that cave sealed shut', 'that road swept clear of bandits'],
      ['That cave sealed', 'That road swept clear'],
      ['what is in that cave before it comes to us', 'who is camped along that road before they come to us'],
      ['what really comes out of that cave at night', 'what really moves on that road at night'],
      ["I'd walk into that cave for you", "I'd walk down the deepest shaft for you"],
      ['the raiders choose another valley', 'the bandits choose another road'],
      ['no raiders', 'no bandits'],
      ['The best table in the valley', 'The best table in the gorge'],
      ['in this whole valley', 'in this whole gorge'],
      ['the whole valley', 'the whole gorge'],
      ['in this valley', 'in this gorge'],
      ['in the valley', 'in the gorge'],
      ['in the river', 'down the slag heap'],
      ['the harvest count', 'the ore count'],
      ['watching the tree line', 'watching the gorge rim'],
    ],
  },
};
