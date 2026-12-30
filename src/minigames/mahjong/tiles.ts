/**
 * The Inn's tile set: 120 tiles. Three suits of 1-9 and three dragons, four of each. No winds,
 * no flowers: every tile a newcomer sees is either a number in a suit or a dragon.
 *
 * Kind 0..29:  0-8 Bamboo 1-9 · 9-17 Character 1-9 · 18-26 Circle 1-9 · 27 Red · 28 Green · 29 White.
 * Tile 0..119: one physical tile. Its kind is `tile >> 2`, so a UI can follow it across the table.
 */

export type Kind = number;
export type Tile = number;
export type Suit = 'bamboo' | 'character' | 'circle' | 'dragon';

export const KINDS = 30;
export const COPIES = 4;
export const TILES = KINDS * COPIES;
export const RED = 27;
export const GREEN = 28;
export const WHITE = 29;

export const SUITS: readonly Suit[] = ['bamboo', 'character', 'circle'];
const SUIT_LABEL: Record<Suit, string> = { bamboo: 'Bamboo', character: 'Character', circle: 'Circle', dragon: 'Dragon' };
const SUIT_HANZI: Record<Suit, string> = { bamboo: '條', character: '萬', circle: '筒', dragon: '' };
const NUMERALS = '一二三四五六七八九';
const DRAGONS = [
  { name: 'Red Dragon', hanzi: '中' },
  { name: 'Green Dragon', hanzi: '發' },
  { name: 'White Dragon', hanzi: '白' },
] as const;

export const kindOf = (tile: Tile): Kind => tile >> 2;
export const isDragon = (kind: Kind): boolean => kind >= RED;
/** 0 bamboo, 1 character, 2 circle, 3 dragon. */
export const suitIndex = (kind: Kind): number => Math.trunc(kind / 9);
export const suitOf = (kind: Kind): Suit => (isDragon(kind) ? 'dragon' : SUITS[suitIndex(kind)]);
/** 1..9 for suited tiles, 0 for dragons. */
export const rankOf = (kind: Kind): number => (isDragon(kind) ? 0 : (kind % 9) + 1);
/** 2 to 8 of a suit. */
export const isSimple = (kind: Kind): boolean => !isDragon(kind) && kind % 9 !== 0 && kind % 9 !== 8;
/** Can a run start here (kind, kind + 1, kind + 2)? */
export const canStartRun = (kind: Kind): boolean => !isDragon(kind) && kind % 9 <= 6;

/** "5 Circle", "Red Dragon". */
export const tileName = (kind: Kind): string => (isDragon(kind) ? DRAGONS[kind - RED].name : `${rankOf(kind)} ${SUIT_LABEL[suitOf(kind)]}`);
/** "五筒", "中". */
export const tileHanzi = (kind: Kind): string => (isDragon(kind) ? DRAGONS[kind - RED].hanzi : NUMERALS[kind % 9] + SUIT_HANZI[suitOf(kind)]);

/** "3, 6 Bamboo and Red Dragon": a list of kinds the way a person would read it out. */
export function kindsText(kinds: readonly Kind[]): string {
  const bits: string[] = [];
  for (let s = 0; s < 3; s++) {
    const ranks = kinds.filter((k) => !isDragon(k) && suitIndex(k) === s).sort((a, b) => a - b).map(rankOf);
    if (ranks.length > 0) bits.push(`${ranks.join(', ')} ${SUIT_LABEL[SUITS[s]]}`);
  }
  for (const k of kinds) if (isDragon(k)) bits.push(tileName(k));
  return bits.length < 2 ? bits.join('') : `${bits.slice(0, -1).join(', ')} and ${bits[bits.length - 1]}`;
}

/** How many of each kind: the shape every hand calculation works on. */
export type Counts = number[];
export function countKinds(tiles: readonly Tile[]): Counts {
  const c: Counts = new Array<number>(KINDS).fill(0);
  for (const t of tiles) c[kindOf(t)]++;
  return c;
}

const SHORT: Record<string, number> = { B: 0, C: 9, O: 18 };
/**
 * Kinds from shorthand, for tests and puzzles: "123B 55C 789O RRR" where B = bamboo, C = character,
 * O = circle and R / G / W are the dragons.
 */
export function parseKinds(text: string): Kind[] {
  const out: Kind[] = [];
  for (const word of text.trim().split(/\s+/)) {
    if (/^[RGW]+$/.test(word)) for (const ch of word) out.push(RED + 'RGW'.indexOf(ch));
    else {
      const m = /^([1-9]+)([BCO])$/.exec(word);
      if (!m) throw new Error(`mahjong: cannot read tiles '${word}'`);
      for (const ch of m[1]) out.push(SHORT[m[2]] + Number(ch) - 1);
    }
  }
  return out;
}

/** Physical tiles for a list of kinds, using the lowest free copy of each. */
export function tilesFor(kinds: readonly Kind[], used: ReadonlySet<Tile> = new Set()): Tile[] {
  const taken = new Set(used);
  return kinds.map((k) => {
    for (let c = 0; c < COPIES; c++) {
      const t = k * COPIES + c;
      if (!taken.has(t)) {
        taken.add(t);
        return t;
      }
    }
    throw new Error(`mahjong: a fifth ${tileName(k)}`);
  });
}
