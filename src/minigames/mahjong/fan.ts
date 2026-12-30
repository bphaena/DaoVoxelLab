/**
 * The Inn's fan table and what a win is worth.
 *
 * Any complete hand wins; there is no minimum. Fan add up, each one doubles the price, and the
 * total stops at MAX_FAN so one bad discard stings without ending the evening.
 */
import { readings, type HandSet, type Reading } from './hand';
import { isDragon, isSimple, suitIndex, type Counts } from './tiles';

export type FanId =
  | 'common' | 'self_draw' | 'concealed' | 'all_runs' | 'all_simples' | 'dragon_pong' | 'kong' | 'last_tile' | 'kong_bloom' | 'robbed_kong'
  | 'half_flush' | 'all_pongs' | 'twin_pairs' | 'seven_pairs' | 'little_dragons' | 'pure_suit' | 'great_dragons' | 'heaven';

export interface FanRule {
  id: FanId;
  name: string;
  hanzi: string;
  fan: number;
  /** One plain sentence for the scoring sheet and tooltips. */
  about: string;
}

export const MAX_FAN = 6;
/** From here up the whole table gasps. */
export const BIG_FAN = 4;

const rule = (id: FanId, name: string, hanzi: string, fan: number, about: string): FanRule => ({ id, name, hanzi, fan, about });
/** In the order they are read out. */
export const FAN_TABLE: readonly FanRule[] = [
  rule('common', 'Common Hand', '雞胡', 1, 'A complete hand with nothing special about it. It still wins.'),
  rule('self_draw', 'Self-Draw', '自摸', 1, 'You drew the winning tile yourself.'),
  rule('concealed', 'Concealed Hand', '門前清', 1, 'You never called Pong, Chow or an open Kong.'),
  rule('all_runs', 'All Runs', '平胡', 1, 'Four Chows, and a pair that is not dragons.'),
  rule('all_simples', 'All Simples', '斷么', 1, 'No 1s, no 9s, no dragons.'),
  rule('dragon_pong', 'Dragon Pong', '箭刻', 1, 'Three or four of the same dragon. Counts once per dragon.'),
  rule('kong', 'Kong', '槓', 1, 'Four of a kind declared as a set. Counts once per Kong.'),
  rule('last_tile', 'Last Tile', '海底撈月', 1, 'Won with the very last tile of the wall, or the discard after it.'),
  rule('kong_bloom', 'Kong Bloom', '槓上開花', 1, 'Won with the replacement tile drawn after a Kong.'),
  rule('robbed_kong', 'Robbed Kong', '搶槓', 1, 'Won by taking the tile someone was adding to their Pong.'),
  rule('half_flush', 'Half Flush', '混一色', 2, 'One suit plus dragons.'),
  rule('all_pongs', 'All Pongs', '碰碰胡', 2, 'Four Pongs or Kongs and a pair.'),
  rule('seven_pairs', 'Seven Pairs', '七對', 3, 'Seven pairs, all concealed.'),
  rule('twin_pairs', 'Twin Pairs', '龍七對', 1, 'Seven Pairs in which two of the pairs are the same tile. Once per foursome.'),
  rule('little_dragons', 'Little Three Dragons', '小三元', 4, 'Two dragon Pongs and a pair of the third.'),
  rule('pure_suit', 'Pure One Suit', '清一色', 4, 'Every tile from a single suit.'),
  rule('great_dragons', 'Great Three Dragons', '大三元', 6, 'Pongs of all three dragons.'),
  rule('heaven', "Heaven's Blessing", '天胡', 6, 'The dealer is dealt a finished hand.'),
];
const BY_ID = new Map(FAN_TABLE.map((r) => [r.id, r]));
export const fanRule = (id: FanId): FanRule => BY_ID.get(id)!;

export interface FanLine {
  id: FanId;
  name: string;
  hanzi: string;
  /** Total for this line: the rule's fan times how often it applied. */
  fan: number;
  times: number;
}

export interface WinContext {
  selfDraw: boolean;
  /** No tiles are left in the wall. */
  lastTile?: boolean;
  /** Drawn as a Kong replacement. */
  kongBloom?: boolean;
  robbedKong?: boolean;
  heaven?: boolean;
}

export interface OpenSet extends HandSet {
  /** A Kong made without claiming keeps the hand concealed. */
  concealed?: boolean;
}

export interface Score {
  lines: FanLine[];
  /** Sum of the lines. */
  rawFan: number;
  /** rawFan, capped at MAX_FAN. */
  fan: number;
  /** Stakes per loser: 1, 2, 4, 8, 16, 32. */
  points: number;
  reading: Reading;
}

export const pointsFor = (fan: number): number => 2 ** (Math.min(MAX_FAN, Math.max(1, fan)) - 1);

function scoreReading(reading: Reading, counts: Counts, melds: readonly OpenSet[], ctx: WinContext): Score {
  const lines: FanLine[] = [];
  const add = (id: FanId, times = 1): void => {
    if (times <= 0) return;
    const r = fanRule(id);
    lines.push({ id, name: r.name, hanzi: r.hanzi, fan: r.fan * times, times });
  };
  const sets: HandSet[] = [...melds, ...reading.sets];
  const sevenPairs = reading.sets.length === 0 && reading.pairs.length === 7;

  const all = counts.slice();
  for (const m of melds) {
    if (m.type === 'chow') for (let i = 0; i < 3; i++) all[m.kind + i]++;
    else all[m.kind] += m.type === 'kong' ? 4 : 3;
  }
  const suits = new Set<number>();
  let dragons = 0, simples = true;
  all.forEach((n, k) => {
    if (n === 0) return;
    if (isDragon(k)) dragons += n;
    else suits.add(suitIndex(k));
    if (!isSimple(k)) simples = false;
  });

  if (ctx.heaven) add('heaven');
  if (ctx.selfDraw && !ctx.heaven) add('self_draw');
  if (sevenPairs) {
    add('seven_pairs');
    add('twin_pairs', counts.filter((n) => n === 4).length);
  } else if (melds.every((m) => m.concealed) && !ctx.heaven) add('concealed');
  if (!sevenPairs) {
    if (sets.every((s) => s.type === 'chow') && !isDragon(reading.pairs[0])) add('all_runs');
    if (sets.every((s) => s.type !== 'chow')) add('all_pongs');
    const dragonPongs = sets.filter((s) => s.type !== 'chow' && isDragon(s.kind)).length;
    if (dragonPongs === 3) add('great_dragons');
    else if (dragonPongs === 2 && isDragon(reading.pairs[0])) add('little_dragons');
    else add('dragon_pong', dragonPongs);
    add('kong', sets.filter((s) => s.type === 'kong').length);
  }
  if (simples) add('all_simples');
  if (suits.size === 1) add(dragons > 0 ? 'half_flush' : 'pure_suit');
  if (ctx.lastTile) add('last_tile');
  if (ctx.kongBloom) add('kong_bloom');
  if (ctx.robbedKong) add('robbed_kong');
  if (lines.length === 0) add('common');

  const rawFan = lines.reduce((a, l) => a + l.fan, 0), fan = Math.min(MAX_FAN, rawFan);
  return { lines, rawFan, fan, points: pointsFor(fan), reading };
}

/** Score a complete hand by its most valuable reading. Null when it is not a win. */
export function scoreHand(counts: Counts, melds: readonly OpenSet[], ctx: WinContext): Score | null {
  let best: Score | null = null;
  for (const r of readings(counts, melds.length)) {
    const s = scoreReading(r, counts, melds, ctx);
    if (!best || s.rawFan > best.rawFan) best = s;
  }
  return best;
}
