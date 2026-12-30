/**
 * The full Hong Kong set: 144 tiles. Three suits of 1-9, four winds and three dragons, four of
 * each, plus eight bonus tiles that exist only once.
 *
 * Kind 0..33 (what a hand is made of):  0-8 Bamboo 1-9 · 9-17 Characters 1-9 · 18-26 Dots 1-9 ·
 *   27-30 East South West North · 31 Red · 32 Green · 33 White.
 * Kind 34..41 (bonus, never held in hand): 34-37 the flowers 1-4 · 38-41 the seasons 1-4.
 * Tile 0..143: one physical tile, so a UI can follow it across the table. See kindOf().
 */

export type Kind = number;
export type Tile = number;
export type Suit = 'bamboo' | 'character' | 'dots' | 'wind' | 'dragon' | 'flower' | 'season';
/** 0 East, 1 South, 2 West, 3 North. */
export type Wind = 0 | 1 | 2 | 3;

/** Kinds a hand can be made of. */
export const KINDS = 34;
/** Those plus the eight bonus tiles: everything that needs a face. */
export const FACES = 42;
export const COPIES = 4;
const PLAIN = KINDS * COPIES;
export const TILES = PLAIN + 8;
export const EAST = 27;
export const RED = 31;
export const GREEN = 32;
export const WHITE = 33;
export const FLOWER = 34;
export const SEASON = 38;

export const SUITS: readonly Suit[] = ['bamboo', 'character', 'dots'];
const SUIT_LABEL = ['Bamboo', 'Characters', 'Dots'] as const;
const SUIT_HANZI = '條萬筒';
const NUMERALS = '一二三四五六七八九';
export const WINDS = ['East', 'South', 'West', 'North'] as const;
const HONORS = [['East Wind', '東'], ['South Wind', '南'], ['West Wind', '西'], ['North Wind', '北'], ['Red Dragon', '中'], ['Green Dragon', '發'], ['White Dragon', '白']] as const;
const BONUS = [['Plum', '梅'], ['Orchid', '蘭'], ['Chrysanthemum', '菊'], ['Bamboo Flower', '竹'], ['Spring', '春'], ['Summer', '夏'], ['Autumn', '秋'], ['Winter', '冬']] as const;

export const kindOf = (tile: Tile): Kind => (tile < PLAIN ? tile >> 2 : KINDS + tile - PLAIN);
export const isBonus = (kind: Kind): boolean => kind >= FLOWER;
export const isSeason = (kind: Kind): boolean => kind >= SEASON;
/** 1..4 on a flower or season: 1 belongs to East, 2 to South, 3 to West, 4 to North. */
export const bonusNumber = (kind: Kind): number => ((kind - FLOWER) % 4) + 1;
/** Winds and dragons. */
export const isHonor = (kind: Kind): boolean => kind >= EAST;
export const isWind = (kind: Kind): boolean => kind >= EAST && kind < RED;
export const isDragon = (kind: Kind): boolean => kind >= RED && kind <= WHITE;
/** 0 bamboo, 1 characters, 2 dots, 3 honors. */
export const suitIndex = (kind: Kind): number => Math.min(3, Math.trunc(kind / 9));
export const suitOf = (kind: Kind): Suit => (kind < EAST ? SUITS[suitIndex(kind)] : isWind(kind) ? 'wind' : isDragon(kind) ? 'dragon' : isSeason(kind) ? 'season' : 'flower');
/** 1..9 for suited tiles, 1..4 for bonus tiles, 0 for honors. */
export const rankOf = (kind: Kind): number => (isBonus(kind) ? bonusNumber(kind) : isHonor(kind) ? 0 : (kind % 9) + 1);
/** A 1 or a 9. */
export const isTerminal = (kind: Kind): boolean => kind < EAST && (kind % 9 === 0 || kind % 9 === 8);
/** 1s, 9s, winds and dragons: the thirteen kinds of Thirteen Orphans. */
export const isOrphan = (kind: Kind): boolean => kind < KINDS && (isHonor(kind) || isTerminal(kind));
/** 2 to 8 of a suit. */
export const isSimple = (kind: Kind): boolean => !isHonor(kind) && !isTerminal(kind);
/** Can a run start here (kind, kind + 1, kind + 2)? */
export const canStartRun = (kind: Kind): boolean => kind < EAST && kind % 9 <= 6;

/** "5 Dots", "East Wind", "Red Dragon", "Plum". */
export const tileName = (kind: Kind): string => (isBonus(kind) ? BONUS[kind - FLOWER][0] : isHonor(kind) ? HONORS[kind - EAST][0] : `${rankOf(kind)} ${SUIT_LABEL[suitIndex(kind)]}`);
/** "五筒", "東", "梅". */
export const tileHanzi = (kind: Kind): string => (isBonus(kind) ? BONUS[kind - FLOWER][1] : isHonor(kind) ? HONORS[kind - EAST][1] : NUMERALS[kind % 9] + SUIT_HANZI[suitIndex(kind)]);
export const suitName = (index: number): string => SUIT_LABEL[index];

/** "3, 6 Bamboo and Red Dragon": a list of kinds the way a person would read it out. */
export function kindsText(kinds: readonly Kind[]): string {
  const bits: string[] = [];
  for (let s = 0; s < 3; s++) {
    const ranks = kinds.filter((k) => !isHonor(k) && suitIndex(k) === s).sort((a, b) => a - b).map(rankOf);
    if (ranks.length > 0) bits.push(`${ranks.join(', ')} ${SUIT_LABEL[s]}`);
  }
  for (const k of kinds) if (isHonor(k)) bits.push(tileName(k));
  return bits.length < 2 ? bits.join('') : `${bits.slice(0, -1).join(', ')} and ${bits[bits.length - 1]}`;
}

/** How many of each kind (bonus tiles left out): the shape every hand calculation works on. */
export type Counts = number[];
export function countKinds(tiles: readonly Tile[]): Counts {
  const c: Counts = new Array<number>(KINDS).fill(0);
  for (const t of tiles) if (t < PLAIN) c[t >> 2]++;
  return c;
}

const SHORT: Record<string, number> = { B: 0, C: 9, D: 18, F: FLOWER, S: SEASON };
/**
 * Kinds from shorthand, for tests and puzzles: "123B 55C 789D eeRR 1F" where B = bamboo,
 * C = characters, D = dots, e s w n are the winds, R G W the dragons, F = flower and S = season.
 */
export function parseKinds(text: string): Kind[] {
  const out: Kind[] = [];
  for (const word of text.trim().split(/\s+/)) {
    if (/^[eswnRGW]+$/.test(word)) for (const ch of word) out.push(EAST + 'eswnRGW'.indexOf(ch));
    else {
      const m = /^(?:([1-9]+)([BCD])|([1-4]+)([FS]))$/.exec(word);
      if (!m) throw new Error(`mahjong: cannot read tiles '${word}'`);
      for (const ch of m[1] ?? m[3]) out.push(SHORT[m[2] ?? m[4]] + Number(ch) - 1);
    }
  }
  return out;
}

/** Physical tiles for a list of kinds, using the lowest free copy of each. */
export function tilesFor(kinds: readonly Kind[], used: ReadonlySet<Tile> = new Set()): Tile[] {
  const taken = new Set(used);
  return kinds.map((k) => {
    const first = isBonus(k) ? PLAIN + k - KINDS : k * COPIES, copies = isBonus(k) ? 1 : COPIES;
    for (let t = first; t < first + copies; t++) if (!taken.has(t)) {
      taken.add(t);
      return t;
    }
    throw new Error(`mahjong: no ${tileName(k)} left`);
  });
}
