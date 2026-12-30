/**
 * The house rules for what a hand is worth: Hong Kong Old Style, three faan to win, ten at most.
 *
 * Scoring goes in two steps. First the cap hands: any one of them pays the ten-faan cap and nothing
 * is added. Otherwise every item that applies is added up, and counting stops at ten.
 */
import { readings, type HandSet, type Reading } from './hand';
import { COPIES, EAST, FLOWER, KINDS, RED, SEASON, isDragon, isHonor, isTerminal, isWind, suitIndex, type Counts, type Kind, type Wind } from './tiles';

export type FaanId =
  | 'great_winds' | 'thirteen_orphans' | 'all_kongs' | 'heavenly' | 'earthly' | 'all_honors' | 'orphans' | 'nine_gates' | 'self_triplets'
  | 'great_dragons' | 'double_kong' | 'all_one_suit' | 'small_winds'
  | 'common' | 'all_triplets' | 'mixed_one_suit' | 'mixed_orphans' | 'small_dragons'
  | 'dragon_triplet' | 'seat_wind' | 'round_wind'
  | 'no_bonus' | 'own_flower' | 'own_season' | 'all_flowers' | 'all_seasons'
  | 'self_drawn' | 'concealed' | 'robbed_kong' | 'last_tile' | 'replacement';

export type FaanGroup = 'cap' | 'high' | 'pattern' | 'honor' | 'bonus' | 'how';

export interface FaanRule {
  id: FaanId;
  group: FaanGroup;
  name: string;
  hanzi: string;
  faan: number;
  /** One plain sentence for the scoring sheet and tooltips. */
  about: string;
}

/** Fewer than this and you may not declare a win. */
export const MIN_FAAN = 3;
/** Counting stops here. */
export const MAX_FAAN = 10;
/** From here up the whole table gasps. */
export const BIG_FAAN = 6;

export const FAAN_GROUPS: Readonly<Record<FaanGroup, string>> = {
  cap: 'Cap hands: pay the 10-faan cap at once, nothing is added',
  high: 'High patterns',
  pattern: 'Patterns',
  honor: 'Winds and dragons',
  bonus: 'Flowers and seasons',
  how: 'How you won',
};

const rule = (group: FaanGroup, id: FaanId, name: string, hanzi: string, faan: number, about: string): FaanRule => ({ id, group, name, hanzi, faan, about });
/** In the order they are read out. */
export const FAAN_TABLE: readonly FaanRule[] = [
  rule('cap', 'great_winds', 'Great Winds', '大四喜', 13, 'Triplets of all four winds, and any pair.'),
  rule('cap', 'thirteen_orphans', 'Thirteen Orphans', '十三么', 13, 'One of every 1, 9, wind and dragon, and one of them twice.'),
  rule('cap', 'all_kongs', 'All Kongs', '十八羅漢', 13, 'Four Kongs and a pair.'),
  rule('cap', 'heavenly', 'Heavenly Hand', '天胡', 13, 'The dealer wins with the opening fourteen tiles, before any Kong.'),
  rule('cap', 'earthly', 'Earthly Hand', '地胡', 13, "You win on the dealer's very first discard."),
  rule('cap', 'all_honors', 'All Honors', '字一色', 10, 'Nothing but winds and dragons.'),
  rule('cap', 'orphans', 'Orphans', '清么九', 10, 'Triplets and a pair of 1s and 9s only.'),
  rule('cap', 'nine_gates', 'Nine Gates', '九蓮寶燈', 10, 'Concealed 1112345678999 in one suit, plus any tile of that suit.'),
  rule('cap', 'self_triplets', 'Self Triplets', '坎坎胡', 10, 'Four concealed Pongs or Kongs. If you win on a discard, it must complete the pair.'),
  rule('high', 'great_dragons', 'Great Dragons', '大三元', 8, 'Triplets of all three dragons. The single dragon triplets are not added.'),
  rule('high', 'double_kong', 'Win on a Double Kong', '槓上槓', 8, 'A Kong, then a second Kong with the replacement, and its replacement wins. Replacement and Self-Drawn are added.'),
  rule('high', 'all_one_suit', 'All One Suit', '清一色', 7, 'Every tile from one suit, no winds or dragons.'),
  rule('high', 'small_winds', 'Small Winds', '小四喜', 6, 'Three wind triplets and a pair of the fourth. Seat and round wind are not added.'),
  rule('pattern', 'all_triplets', 'All Triplets', '對對胡', 3, 'Four Pongs or Kongs, and a pair.'),
  rule('pattern', 'mixed_one_suit', 'Mixed One Suit', '混一色', 3, 'One suit together with winds or dragons.'),
  rule('pattern', 'small_dragons', 'Small Dragons', '小三元', 3, 'Two dragon triplets and a pair of the third. The two triplets are added.'),
  rule('pattern', 'common', 'Common Hand', '平胡', 1, 'Four Chows, and any pair.'),
  rule('pattern', 'mixed_orphans', 'Mixed Orphans', '花么九', 1, 'Triplets and a pair of 1s and 9s together with winds or dragons. All Triplets is added.'),
  rule('honor', 'dragon_triplet', 'Dragon Triplet', '三元牌', 1, 'For each triplet of one dragon.'),
  rule('honor', 'seat_wind', 'Seat Wind', '門風', 1, 'A triplet of your own wind.'),
  rule('honor', 'round_wind', 'Round Wind', '圈風', 1, "A triplet of the round's wind. Added to Seat Wind when they are the same."),
  rule('bonus', 'no_bonus', 'No Flowers or Seasons', '無花', 1, 'You drew no bonus tile at all.'),
  rule('bonus', 'own_flower', 'Own Flower', '正花', 1, 'The flower with your seat number: East 1, South 2, West 3, North 4.'),
  rule('bonus', 'own_season', 'Own Season', '正季', 1, 'The season with your seat number.'),
  rule('bonus', 'all_flowers', 'All Four Flowers', '一臺花', 2, 'Counts instead of Own Flower.'),
  rule('bonus', 'all_seasons', 'All Four Seasons', '一臺季', 2, 'Counts instead of Own Season.'),
  rule('how', 'self_drawn', 'Self-Drawn', '自摸', 1, 'You drew the winning tile yourself.'),
  rule('how', 'concealed', 'Fully Concealed', '門前清', 1, 'You called nothing before winning. Concealed Kongs are fine, and so is winning on a discard.'),
  rule('how', 'robbed_kong', 'Robbing a Kong', '搶槓', 1, 'You took the tile someone was making a Kong with.'),
  rule('how', 'last_tile', 'Last Tile', '海底撈月', 1, 'You won with the last tile of the wall, or with the last discard.'),
  rule('how', 'replacement', 'Win on a Replacement', '槓上開花', 1, 'The tile you drew after a Kong or a bonus tile wins. Self-Drawn is added.'),
];
const BY_ID = new Map(FAAN_TABLE.map((r) => [r.id, r]));
export const faanRule = (id: FaanId): FaanRule => BY_ID.get(id)!;

export interface FaanLine {
  id: FaanId;
  name: string;
  hanzi: string;
  /** Total for this line: the rule's faan times how often it applied. */
  faan: number;
  times: number;
}

export interface WinContext {
  selfDraw: boolean;
  /** The tile that completed the hand. It decides which triplets were concealed. */
  winKind: Kind;
  seatWind: Wind;
  roundWind: Wind;
  /** Kinds of the bonus tiles lying in front of the winner. */
  bonus: readonly Kind[];
  /** No tiles are left in the wall. */
  lastTile?: boolean;
  /** The winning tile came from the back of the wall, after a Kong or a bonus tile. */
  replacement?: boolean;
  /** ...after two Kongs in a row. */
  doubleKong?: boolean;
  robbedKong?: boolean;
  heavenly?: boolean;
  earthly?: boolean;
}

export interface OpenSet extends HandSet {
  /** A Kong made without claiming keeps the hand concealed. */
  concealed?: boolean;
}

export interface Score {
  lines: FaanLine[];
  /** Everything added up. */
  rawFaan: number;
  /** rawFaan, stopping at MAX_FAAN: what is paid for. */
  faan: number;
  /** One of the hands that pays the cap outright. */
  cap: boolean;
  /** Enough to declare. */
  legal: boolean;
  reading: Reading;
}

/** What a hand costs, in stakes. `discarder` is only owed on a discard; `others` by everyone else, or by all three on a self-draw. */
export interface Price {
  discarder: number;
  others: number;
  total: number;
}

/** Doubles with every faan from three to the cap. */
export function priceOf(faan: number, selfDraw: boolean): Price {
  const single = faan < MIN_FAAN ? 0 : 2 ** (Math.min(MAX_FAAN, faan) - MIN_FAAN);
  return selfDraw ? { discarder: 0, others: single * 2, total: single * 6 } : { discarder: single * 2, others: single, total: single * 4 };
}

/** What the bonus tiles in front of a player are worth. */
export function bonusLines(bonus: readonly Kind[], seatWind: Wind): FaanId[] {
  if (bonus.length === 0) return ['no_bonus'];
  const out: FaanId[] = [], flowers = bonus.filter((k) => k < SEASON).length;
  if (flowers === 4) out.push('all_flowers');
  else if (bonus.includes(FLOWER + seatWind)) out.push('own_flower');
  if (bonus.length - flowers === 4) out.push('all_seasons');
  else if (bonus.includes(SEASON + seatWind)) out.push('own_season');
  return out;
}

const isTriplet = (s: HandSet): boolean => s.type !== 'chow';

function capHand(r: Reading, sets: readonly OpenSet[], counts: Counts, melds: readonly OpenSet[], ctx: WinContext): FaanId | null {
  // Best first, so the sheet names the grandest thing that is true.
  if (r.orphans) return 'thirteen_orphans';
  const kinds = [...sets.map((s) => s.kind), r.pair], triplets = sets.every(isTriplet);
  if (sets.filter((s) => isTriplet(s) && isWind(s.kind)).length === 4) return 'great_winds';
  if (sets.every((s) => s.type === 'kong')) return 'all_kongs';
  if (ctx.heavenly) return 'heavenly';
  if (ctx.earthly) return 'earthly';
  if (kinds.every(isHonor)) return 'all_honors';
  if (triplets && kinds.every(isTerminal)) return 'orphans';
  if (melds.length === 0 && !isHonor(r.pair)) {
    const from = suitIndex(r.pair) * 9;
    let spare = 0;
    for (let i = 0; i < 9; i++) {
      const more = counts[from + i] - (i === 0 || i === 8 ? 3 : 1);
      spare = more < 0 ? 99 : spare + more;
    }
    if (spare === 1) return 'nine_gates';
  }
  // A triplet finished by someone's discard was not made by yourself.
  if (triplets && melds.every((m) => m.concealed) && (ctx.selfDraw || r.pair === ctx.winKind)) return 'self_triplets';
  return null;
}

function scoreReading(reading: Reading, counts: Counts, melds: readonly OpenSet[], ctx: WinContext): Score {
  const lines: FaanLine[] = [];
  const add = (id: FaanId, times = 1): void => {
    if (times <= 0) return;
    const r = faanRule(id);
    lines.push({ id, name: r.name, hanzi: r.hanzi, faan: r.faan * times, times });
  };
  const sets: OpenSet[] = [...melds, ...reading.sets], pair = reading.pair, cap = capHand(reading, sets, counts, melds, ctx);
  if (cap) add(cap);
  else {
    const triplets = sets.filter(isTriplet), has = (k: Kind): boolean => triplets.some((s) => s.kind === k);
    const kinds = [...sets.map((s) => s.kind), pair], honors = kinds.some(isHonor), suits = new Set(kinds.filter((k) => !isHonor(k)).map(suitIndex));
    const dragons = triplets.filter((s) => isDragon(s.kind)).length, winds = triplets.filter((s) => isWind(s.kind)).length;
    const smallWinds = winds === 3 && isWind(pair);

    if (dragons === 3) add('great_dragons');
    if (ctx.doubleKong) add('double_kong');
    if (suits.size === 1) add(honors ? 'mixed_one_suit' : 'all_one_suit');
    if (smallWinds) add('small_winds');
    if (triplets.length === 4) add('all_triplets');
    if (triplets.length === 0) add('common');
    // Without honors, or without 1s and 9s, this would have been a cap hand.
    if (triplets.length === 4 && kinds.every((k) => isHonor(k) || isTerminal(k))) add('mixed_orphans');
    if (dragons === 2 && isDragon(pair)) add('small_dragons');
    if (dragons < 3) add('dragon_triplet', dragons);
    if (!smallWinds) {
      if (has(EAST + ctx.seatWind)) add('seat_wind');
      if (has(EAST + ctx.roundWind)) add('round_wind');
    }
    for (const id of bonusLines(ctx.bonus, ctx.seatWind)) add(id);
    if (ctx.selfDraw) add('self_drawn');
    if (melds.every((m) => m.concealed)) add('concealed');
    if (ctx.robbedKong && !ctx.selfDraw) add('robbed_kong');
    if (ctx.lastTile) add('last_tile');
    if (ctx.replacement && ctx.selfDraw) add('replacement');
  }
  const rawFaan = lines.reduce((a, l) => a + l.faan, 0), faan = Math.min(MAX_FAAN, rawFaan);
  return { lines, rawFaan, faan, cap: cap !== null, legal: faan >= MIN_FAAN, reading };
}

/**
 * Score a complete hand by its most valuable reading; `counts` includes the winning tile. Null when
 * the hand is not complete. A complete hand may still be worth too little to declare: see `legal`.
 */
export function scoreHand(counts: Counts, melds: readonly OpenSet[], ctx: WinContext): Score | null {
  let best: Score | null = null;
  for (const r of readings(counts, melds.length)) {
    const s = scoreReading(r, counts, melds, ctx);
    if (!best || s.rawFaan > best.rawFaan) best = s;
  }
  return best;
}

export interface WaitScore {
  kind: Kind;
  /** Copies the player has not seen yet. */
  left: number;
  /** Faan if somebody throws it, and if they draw it themselves. Below MIN_FAAN it does not win. */
  onDiscard: number;
  onDraw: number;
}

/** What each tile in `kinds` would score for a waiting hand, with no lucky extras counted. */
export function scoreWaits(counts: Counts, melds: readonly OpenSet[], kinds: readonly Kind[], ctx: Pick<WinContext, 'seatWind' | 'roundWind' | 'bonus'>, seen?: Counts): WaitScore[] {
  const c = counts.slice();
  return kinds.map((kind) => {
    c[kind]++;
    const onDiscard = scoreHand(c, melds, { ...ctx, winKind: kind, selfDraw: false })?.faan ?? 0, onDraw = scoreHand(c, melds, { ...ctx, winKind: kind, selfDraw: true })?.faan ?? 0;
    c[kind]--;
    return { kind, left: seen ? COPIES - seen[kind] : COPIES, onDiscard, onDraw };
  });
}

/** Honor kinds that score as a triplet for this seat, and how much. */
export function valuedHonors(seatWind: Wind, roundWind: Wind): Map<Kind, number> {
  const out = new Map<Kind, number>();
  for (let k = RED; k < KINDS; k++) out.set(k, 1);
  for (const w of [seatWind, roundWind]) out.set(EAST + w, (out.get(EAST + w) ?? 0) + 1);
  return out;
}
