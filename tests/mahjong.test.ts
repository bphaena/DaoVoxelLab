/**
 * Inn Mahjong: the house rules (Hong Kong Old Style, three faan to win, ten at most), coin, the
 * villagers' play and talk, the social adapter and the two props.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  BANTER, BIG_FAAN, CALL_GLYPH, DUETS, FAAN_TABLE, FACES, GOOD_NEWS_LEADS, KINDS, MAX_FAAN, MIN_FAAN, NEEDLED, NEEDLE_LEADS, RUMOR_LEADS, SEATS, SIGNATURE, TILES,
  applyMove, askNews, bonusNumber, canDeal, canPlayOn, chooseMove, claimAdvice, countKinds, createMatch, createSocialPort, createTable, deal, gameOver, hintFor, isBonus, isComplete, kindOf, legalMoves,
  lineFor, nudge, parseKinds, pendingSeats, personIds, personaOf, play, playOut, priceOf, rankDiscards, replay, roundWind, safetyOf, scoreHand, seatWind, seenCounts, shanten, startHand, step,
  styleName, styleOf, tileHanzi, tileIndex, tileName, tileSvg, tilesFor, totalCoinOf, usefulKinds, viewFor, waitingFor, waits, winScore,
  type Beat, type Cue, type FaanId, type HandResult, type Match, type MahjongTable, type Move, type OpenSet, type Persona, type Seat, type WinContext,
} from '../src/minigames/mahjong';
import { VILLAGE_CAST, advanceDays, createVillage, drainEffects, peekTie, person, serialize, tieOf, type SocialState, type VoiceId } from '../src/social';
import { hash32, rngShuffle } from '../src/social/rng';
import { getProp } from '../src/voxel/props/catalog';
import { MAHJONG_PROPS, MAHJONG_SEATS } from '../src/voxel/props/mahjong';
import { meshMicroGrid } from '../src/voxel/props/mesher';
import { MICRO, buildGrid, footprintOf } from '../src/voxel/props/schema';
import { shatterPropsInRadius } from '../src/voxel/props/shatter';

// The props are not in the game's catalog yet. Register them for this file only, the way the game would.
vi.mock('../src/voxel/props/catalog', async (original) => {
  const real = await original<typeof import('../src/voxel/props/catalog')>();
  const { MAHJONG_PROPS: extra } = await import('../src/voxel/props/mahjong');
  return { PROPS: [...real.PROPS, ...extra], getProp: (id: string) => extra.find((p) => p.id === id) ?? real.getProp(id) };
});

// Whole hands are played here: leave room for a busy machine.
vi.setConfig({ testTimeout: 30_000 });

const K = parseKinds;
const counts = (text: string) => countKinds(tilesFor(K(text)));
const kind = (text: string) => K(text)[0];
const open = (type: OpenSet['type'], text: string): OpenSet => ({ type, kind: kind(text), concealed: false });
const hidden = (text: string): OpenSet => ({ type: 'kong', kind: kind(text), concealed: true });

/** The rest of a hand that decides nothing: East in the East round, won off somebody's discard, with the Orchid lying uselessly in front. */
const PLAIN: Omit<WinContext, 'winKind'> = { selfDraw: false, seatWind: 0, roundWind: 0, bonus: K('2F') };
/** Score concealed tiles plus open sets; the last tile written is the winning one. */
const score = (text: string, ctx: Partial<WinContext> = {}, melds: OpenSet[] = []) => scoreHand(counts(text), melds, { ...PLAIN, winKind: K(text).at(-1)!, ...ctx });
const ids = (text: string, ctx: Partial<WinContext> = {}, melds: OpenSet[] = []) => score(text, ctx, melds)!.lines.map((l) => l.id).sort();

/** Dull tiles for a seat that should not matter: no pairs and no neighbours, as far as that goes. */
function filler(used: Set<number>): number[] {
  const c = new Array<number>(KINDS).fill(0), out: number[] = [];
  while (out.length < 13) {
    let best = -1, bestCost = Infinity;
    for (let t = 0; t < TILES; t++) {
      const k = kindOf(t);
      if (used.has(t) || isBonus(k)) continue;
      let cost = c[k] * 10 + (c[k] ? 0 : 1);
      if (k < 27) for (let d = -2; d <= 2; d++) if (d && k + d >= 0 && k + d < 27 && Math.trunc((k + d) / 9) === Math.trunc(k / 9)) cost += c[k + d] * 5;
      if (cost < bestCost) { bestCost = cost; best = t; }
    }
    used.add(best);
    c[kindOf(best)]++;
    out.push(best);
  }
  return out;
}

/**
 * A wall that deals these 13-tile hands to seats 0..3 (seat 0 deals; '' = dull tiles), then these
 * draws, the first being the dealer's 14th tile; `tail` is what comes off the back. Bonus tiles
 * nobody asked for lie in the middle, out of the way.
 */
function stacked(hands: readonly string[], draws = '', tail = ''): number[] {
  const used = new Set<number>();
  const take = (text: string) => (text ? tilesFor(K(text), used).map((t) => { used.add(t); return t; }) : []);
  const given = hands.map(take), drawn = take(draws), back = take(tail).reverse();
  const front = [...given.flatMap((h) => { const full = h.length ? h : filler(used); expect(full).toHaveLength(13); return full; }), ...drawn];
  const rest = Array.from({ length: TILES }, (_, i) => i).filter((t) => !used.has(t)), plain = rest.filter((t) => !isBonus(kindOf(t))), half = plain.length >> 1;
  return [...front, ...plain.slice(0, half), ...rest.filter((t) => isBonus(kindOf(t))), ...plain.slice(half), ...back];
}
const game = (hands: readonly string[], draws = '', tail = '', coin = [500, 500, 500, 500], stake = 1): Match => {
  const m = createMatch({ seed: 1, stake, coin });
  startHand(m, stacked(hands, draws, tail));
  return m;
};
/** Everyone but `keep` lets the tile go by. */
const othersPass = (m: Match, ...keep: Seat[]) => { for (const s of pendingSeats(m)) if (m.phase === 'claim' && !keep.includes(s)) applyMove(m, s, { type: 'pass' }); };
const throwKind = (m: Match, text: string) => applyMove(m, m.turn, { type: 'discard', tile: m.seats[m.turn].hand.find((t) => kindOf(t) === kind(text))! });
const types = (m: Match, s: Seat) => [...new Set(legalMoves(m, s).map((x) => x.type))].sort();
const won = (m: Match): FaanId[] => m.result!.score!.lines.map((l) => l.id).sort();

const REGULARS = ['Madam Hu', 'Steward Wen Zhu', 'Lin Fu', 'Tie Dachui'];
const PEOPLE: Persona[] = VILLAGE_CAST.map((c) => {
  const [greed, honor, boldness, warmth, cunning] = c.sliders;
  return { name: c.name, short: c.short ?? c.name, sliders: { greed, honor, boldness, warmth, cunning }, voice: c.voice, coin: 500 };
});
const persona = (name: string): Persona => PEOPLE.find((p) => p.name === name)!;
const seats = (names = REGULARS): Persona[] => names.map((n) => ({ ...persona(n) }));

/** Play one hand with four styles; returns how many decisions it took. */
function autoplay(m: Match, styles = REGULARS.map((n) => styleOf(persona(n).sliders))): number {
  let n = 0;
  while (m.phase !== 'over') {
    const s = pendingSeats(m)[0];
    applyMove(m, s, chooseMove(viewFor(m, s), styles[s], { rng: hash32(m.seed, m.log.length) | 0 }));
    if (++n > 1000) throw new Error('deadlock');
  }
  return n;
}

/** Ready for 2 or 5 Dots, worth exactly three faan off a discard: common, concealed, no flowers. */
const READY = '123B 456B 789C 34D 99C';
/** With a triplet among the runs it is no Common Hand, and worth only two. */
const POOR = '123B 456B 777C 34D RR';

/** Seat 0 throws something dull first, so that nothing is Earthly. Then seat 1, holding `ready`, draws and throws a North, and seat 2 draws `tile`. */
function later(ready: string, tile: string, tail = '', stake = 1): Match {
  const m = game(['9D 148C 28B GW 9C es 1D w', ready, '', ''], `n n ${tile}`, tail, undefined, stake);
  throwKind(m, '9D');
  othersPass(m);
  throwKind(m, 'n');
  othersPass(m);
  return m;
}

describe('the set of tiles', () => {
  it('is 144 tiles: 36 of each suit, 16 winds, 12 dragons and 8 bonus tiles, and all of them are played', () => {
    const all = Array.from({ length: TILES }, (_, t) => kindOf(t)), many = (from: number, to: number) => all.filter((k) => k >= from && k <= to).length;
    expect([TILES, many(0, 8), many(9, 17), many(18, 26), many(27, 30), many(31, 33), many(34, 41)]).toEqual([144, 36, 36, 36, 16, 12, 8]);
    for (let k = 0; k < FACES; k++) expect(all.filter((x) => x === k)).toHaveLength(isBonus(k) ? 1 : 4);
    const m = createMatch({ seed: 4, stake: 1, coin: [500, 500, 500, 500] });
    startHand(m);
    // No dead wall: everything that was not dealt or swapped can still be drawn.
    expect(m.wall.length + m.seats.reduce((a, s) => a + s.hand.length + s.bonus.length, 0)).toBe(TILES);
  });

  it('numbers flowers and seasons 1 to 4, in the order plum, orchid, chrysanthemum, bamboo', () => {
    expect(K('1234F').map((k) => [tileHanzi(k), bonusNumber(k)])).toEqual([['梅', 1], ['蘭', 2], ['菊', 3], ['竹', 4]]);
    expect(K('1234S').map((k) => [tileName(k), bonusNumber(k)])).toEqual([['Spring', 1], ['Summer', 2], ['Autumn', 3], ['Winter', 4]]);
  });

  it('gives every face a name, characters and crisp art with its number in the corner', () => {
    const all = Array.from({ length: FACES }, (_, k) => k), faces = all.map((k) => tileSvg(k));
    expect(new Set(faces).size).toBe(FACES);
    expect(new Set(all.map((k) => tileName(k))).size).toBe(FACES);
    expect(new Set(all.map((k) => tileIndex(k).text + tileIndex(k).color)).size).toBeGreaterThan(30);
    for (const f of [...faces, tileSvg(null)]) {
      expect(f).toMatch(/^<svg[\s\S]*<\/svg>$/);
      expect(f).not.toMatch(/NaN|undefined|<image|href=/);
    }
    for (const k of all.filter(isBonus)) expect(faces[k]).toContain(`>${bonusNumber(k)}</text>`);
    expect(K('eswn').map((k) => tileIndex(k).text)).toEqual(['E', 'S', 'W', 'N']);
    expect(Object.values(CALL_GLYPH)).toEqual(['吃', '碰', '槓', '胡']);
  });
});

describe('complete hands', () => {
  it.each([
    ['four runs and a pair', '123B 456B 789C 234D 55D'],
    ['four pongs and a pair', '111B 555C 999D RRR GG'],
    ['winds as triplet and pair', '123B 777C 456D eee ss'],
    ['the same run twice in one suit', '112233B 456C 789D RR'],
    ['a triplet that must be read as part of runs', '11123B 456C 789D 555D'],
    ['nine gates', '1112345678999B 5B'],
    ['thirteen orphans', '19B 19C 19D eswn RGW W'],
    ['thirteen orphans doubled on a 1', '19B 19C 19D eswn RGW 1C'],
  ])('accepts %s', (_name, text) => expect(isComplete(counts(text), 0)).toBe(true));

  it.each([
    ['seven pairs', '1199B 2288C 5577D RR'],
    ['seven pairs with a foursome', '1111B 2288C 5577D RR'],
    ['thirteen orphans with a gap', '19B 19C 19D eswn RGGG'],
    ['a run that crosses suits', '89B 1C 456B 789C 234D 55D'],
    ['a run of dragons', '123B 456B 789C RGW 55D'],
    ['a run of winds', '123B 456B 789C esw 55D'],
    ['four sets and no pair', '123B 456B 789C 234D 5D R'],
  ])('refuses %s', (_name, text) => {
    expect(isComplete(counts(text), 0)).toBe(false);
    expect(score(text)).toBeNull();
  });

  it('collecting seven or all eight bonus tiles wins nothing by itself', () => {
    const m = game(['147B 258C 369D eswn', '', '', ''], '1F', '2F 3F 4F 1S 2S 3S 4S R');
    expect(m.seats[0].bonus).toHaveLength(8);
    expect(types(m, 0)).toEqual(['discard']);
  });

  it('finds every waiting tile, and never a fifth copy', () => {
    const w = (text: string, melds = 0) => waits(counts(text), melds);
    expect(w('123B 456B 789C 55D 34D')).toEqual(K('25D'));
    expect(w('123B 456B 789C 55D RR')).toEqual(K('5D R'));
    expect(w('1112345678999B')).toEqual(K('123456789B'));
    expect(w('19B 19C 19D eswn RGW')).toEqual(K('19B 19C 19D eswn RGW'));
    expect(w('19B 19C 19D eswn GWW')).toEqual(K('R'));
    expect(w('1199B 2288C 5577D R')).toEqual([]);
    expect(w('1111B', 3)).toEqual([]);
    expect(waits(counts('R'), 4, counts('RRRR'))).toEqual([]);
  });

  it('measures distance consistently: a useful tile brings any hand exactly one step closer', () => {
    const box = { rng: 5 };
    for (let i = 0; i < 40; i++) {
      const c = countKinds(rngShuffle(box, Array.from({ length: KINDS * 4 }, (_, t) => t)).slice(0, 13)), away = shanten(c, 0);
      expect(away).toBeGreaterThanOrEqual(0);
      for (const k of usefulKinds(c, 0)) {
        c[k]++;
        // Fourteen tiles: judge the best thirteen that remain.
        let best = 99;
        for (let d = 0; d < KINDS; d++) if (c[d] > 0) { c[d]--; best = Math.min(best, shanten(c, 0)); c[d]++; }
        expect(Math.min(best, isComplete(c, 0) ? -1 : 99)).toBe(away - 1);
        c[k]--;
      }
    }
  });
});

describe('faan, item by item', () => {
  const P = (...t: string[]) => t.map((x) => open('pong', x)), C = (...t: string[]) => t.map((x) => open('chow', x));
  it.each<[string, string, Partial<WinContext>, OpenSet[], FaanId[], number]>([
    ['a shapeless open hand scores nothing', '456B 99D', {}, [...C('1B'), ...P('2D')], [], 0],
    // Patterns
    ['Common Hand is 1', '456B 789C 55D', {}, C('1B', '1D'), ['common'], 1],
    ['Common Hand takes any pair, dragons included', '456B 789C RR', {}, C('1B', '1D'), ['common'], 1],
    ['All Triplets is 3', '555C 99D', {}, P('2B', '8B', '3D'), ['all_triplets'], 3],
    ['Kongs are triplets too', '555C 99D', {}, [open('kong', '2B'), ...P('8B', '3D')], ['all_triplets'], 3],
    ['Mixed One Suit is 3', '456B ss', {}, [...C('1B', '7B'), ...P('2B')], ['mixed_one_suit'], 3],
    ['Mixed Orphans always stacks with All Triplets for 4', '111C 99D', {}, P('1B', '9B', 's'), ['all_triplets', 'mixed_orphans'], 4],
    ['Small Dragons stacks with its two triplets for 5', '456C WW', {}, [...C('1B'), ...P('R', 'G')], ['small_dragons', 'dragon_triplet'], 5],
    // Winds and dragons
    ['a Dragon Triplet is 1', '456B 99D', {}, [...C('1B'), ...P('R')].concat(P('2D')), ['dragon_triplet'], 1],
    ['two Dragon Triplets are 2', '456C 99D', {}, [...C('1B'), ...P('R', 'G')], ['dragon_triplet'], 2],
    ['Seat Wind is 1', '456B 99D', { seatWind: 1, bonus: K('1F') }, [...C('1B'), ...P('s', '2D')], ['seat_wind'], 1],
    ['Round Wind is 1', '456B 99D', { seatWind: 1, bonus: K('1F') }, [...C('1B'), ...P('e', '2D')], ['round_wind'], 1],
    ['the same wind for both is 2', '456B 99D', {}, [...C('1B'), ...P('e', '2D')], ['seat_wind', 'round_wind'], 2],
    ["somebody else's wind is nothing", '456B 99D', {}, [...C('1B'), ...P('n', '2D')], [], 0],
    ['pairs of winds and dragons are nothing', '456B ee', {}, [...C('1B'), ...P('3D', '2D')], [], 0],
    // Flowers and seasons
    ['no bonus tile is 1', '456B 99D', { bonus: [] }, [...C('1B'), ...P('2D')], ['no_bonus'], 1],
    ['Own Flower is 1', '456B 99D', { bonus: K('1F 3S') }, [...C('1B'), ...P('2D')], ['own_flower'], 1],
    ['Own Season is 1', '456B 99D', { bonus: K('3S'), seatWind: 2 }, [...C('1B'), ...P('2D')], ['own_season'], 1],
    ['both are 2', '456B 99D', { bonus: K('4F 4S'), seatWind: 3 }, [...C('1B'), ...P('2D')], ['own_flower', 'own_season'], 2],
    ['All Four Flowers is 2 and replaces Own Flower', '456B 99D', { bonus: K('1234F') }, [...C('1B'), ...P('2D')], ['all_flowers'], 2],
    ['All Four Seasons is 2 and replaces Own Season', '456B 99D', { bonus: K('1234S 1F') }, [...C('1B'), ...P('2D')], ['all_seasons', 'own_flower'], 3],
    ['all eight are 4', '456B 99D', { bonus: K('1234S 1234F') }, [...C('1B'), ...P('2D')], ['all_seasons', 'all_flowers'], 4],
    ["other people's bonus tiles are nothing", '456B 99D', { bonus: K('234F 234S') }, [...C('1B'), ...P('2D')], [], 0],
    // How you won
    ['Self-Drawn is 1', '456B 99D', { selfDraw: true }, [...C('1B'), ...P('2D')], ['self_drawn'], 1],
    ['Fully Concealed is 1, even on a discard', '123B 222D 456B 777C 99D', {}, [], ['concealed'], 1],
    ['a concealed Kong keeps it', '123B 456B 777C 99D', {}, [hidden('2D')], ['concealed'], 1],
    ['a claimed Kong breaks it', '123B 456B 777C 99D', {}, [open('kong', '2D')], [], 0],
    ['Robbing a Kong is 1', '99D 456B', { robbedKong: true }, [...C('1B'), ...P('2D')], ['robbed_kong'], 1],
    ['Robbing a Kong never goes with Self-Drawn', '99D 456B', { robbedKong: true, selfDraw: true }, [...C('1B'), ...P('2D')], ['self_drawn'], 1],
    ['Last Tile is 1', '456B 99D', { lastTile: true }, [...C('1B'), ...P('2D')], ['last_tile'], 1],
    ['Last Tile stacks with Self-Drawn', '456B 99D', { lastTile: true, selfDraw: true }, [...C('1B'), ...P('2D')], ['last_tile', 'self_drawn'], 2],
    ['Win on a Replacement always comes with Self-Drawn, for 2', '456B 99D', { replacement: true, selfDraw: true }, [...C('1B'), ...P('2D')], ['replacement', 'self_drawn'], 2],
  ])('%s', (_name, text, ctx, melds, want, faan) => {
    // Three sets and a pair were enough to read; fill up to four where the case left one out.
    const need = 4 - melds.length - Math.trunc(K(text).length / 3), all = need > 0 ? [...melds, open('pong', '8C')] : melds;
    const s = score(text, ctx, all)!;
    expect(s.lines.map((l) => l.id).sort()).toEqual([...want].sort());
    expect([s.faan, s.cap, s.legal]).toEqual([faan, false, faan >= MIN_FAAN]);
  });

  it('adds up the high patterns, and stops at ten', () => {
    const cases: [string, Partial<WinContext>, OpenSet[], FaanId[], number][] = [
      // Small Winds, 6: seat and round wind are inside it.
      ['456B nn', {}, P('e', 's', 'w'), ['small_winds', 'mixed_one_suit'], 9],
      ['nn 555C', {}, P('e', 's', 'w'), ['small_winds', 'mixed_one_suit', 'all_triplets'], 12],
      // All One Suit, 7.
      ['456B 55B', {}, [...C('1B', '7B'), ...P('2B')], ['all_one_suit'], 7],
      ['456B 55B', {}, C('1B', '7B', '2B'), ['all_one_suit', 'common'], 8],
      ['456B 55B', { selfDraw: true, bonus: K('1F') }, C('1B', '7B', '2B'), ['all_one_suit', 'common', 'self_drawn', 'own_flower'], 10],
      ['555B 77B', {}, P('1B', '3B', '9B'), ['all_one_suit', 'all_triplets'], 10],
      // Great Dragons, 8: the single dragons are inside it.
      ['456B 99D', {}, P('R', 'G', 'W'), ['great_dragons'], 8],
      ['456B 99D', { bonus: [], selfDraw: true }, P('R', 'G', 'W'), ['great_dragons', 'no_bonus', 'self_drawn'], 10],
      ['456B 99B', {}, P('R', 'G', 'W'), ['great_dragons', 'mixed_one_suit'], 11],
      // A double Kong, 8.
      ['456B 99D', { doubleKong: true, replacement: true, selfDraw: true }, [open('kong', '2D'), open('kong', '8C'), ...C('1B')], ['double_kong', 'self_drawn', 'replacement'], 10],
      ['456B RR', { doubleKong: true, replacement: true, selfDraw: true }, [open('kong', 'e'), open('kong', 'G'), ...C('1B')], ['double_kong', 'self_drawn', 'replacement', 'mixed_one_suit', 'dragon_triplet', 'seat_wind', 'round_wind'], 16],
    ];
    for (const [text, ctx, melds, want, raw] of cases) {
      const s = score(text, ctx, melds)!;
      expect(s.lines.map((l) => l.id).sort(), text).toEqual([...want].sort());
      expect([s.rawFaan, s.faan, s.cap], text).toEqual([raw, Math.min(10, raw), false]);
    }
  });

  it.each<[FaanId, number, string, Partial<WinContext>, OpenSet[]]>([
    ['all_honors', 10, 'www RR', {}, P('e', 's', 'G')],
    ['orphans', 10, '111D 99D', {}, P('1B', '9B', '1C')],
    ['nine_gates', 10, '1112345678999B 5B', {}, []],
    ['nine_gates', 10, '1112345678999D 1D', { selfDraw: true }, []],
    ['self_triplets', 10, '222B 555C 777D 888D 33C', { selfDraw: true }, []],
    ['self_triplets', 10, '222B 555C 777D 33C', {}, [hidden('8D')]],
    ['all_kongs', 13, '33C', {}, ['2B', '5C', '7D', '8D'].map((x) => open('kong', x))],
    ['great_winds', 13, 'nnn 55C', {}, P('e', 's', 'w')],
    ['thirteen_orphans', 13, '19B 19C 19D eswn RGW W', {}, []],
    ['heavenly', 13, '123B 456B 789C 234D RR', { selfDraw: true, heavenly: true }, []],
    ['earthly', 13, '123B 456B 789C 234D RR', { earthly: true }, []],
  ])('cap hand %s (%i) pays the cap at once, with nothing on top', (id, faan, text, ctx, melds) => {
    // Everything that could be added is there, and is not.
    const s = score(text, { bonus: K('1234F'), lastTile: true, ...ctx }, melds)!;
    expect(s.lines.map((l) => [l.id, l.faan])).toEqual([[id, faan]]);
    expect([s.faan, s.cap, s.legal]).toEqual([MAX_FAAN, true, true]);
  });

  it('Self Triplets: a discard must complete the pair, not a triplet', () => {
    const text = '222B 555C 777D 888D 33C';
    expect(ids(text, { winKind: kind('3C') })).toEqual(['self_triplets']);
    // The 8 Dots came from somebody else: All Triplets 3 + Fully Concealed 1 + whatever else there is.
    const s = score(text, { winKind: kind('8D') })!;
    expect(s.lines.map((l) => [l.id, l.faan])).toEqual([['all_triplets', 3], ['concealed', 1]]);
    expect(ids(text, { winKind: kind('8D'), selfDraw: true })).toEqual(['self_triplets']);
    // One claimed triplet and it is off, self-drawn or not.
    expect(ids('555C 777D 888D 33C', { selfDraw: true }, P('2B'))).toEqual(['all_triplets', 'self_drawn']);
  });

  it('Nine Gates must be concealed, and needs the exact thirteen', () => {
    expect(ids('2345678B 99B 9B 5B', {}, P('1B'))).not.toContain('nine_gates');
    expect(ids('111234567888B 99B')).not.toContain('nine_gates');
  });

  it('reads an ambiguous hand the way that pays most', () => {
    // 222333444 is three triplets or three runs; the fourth triplet decides.
    expect(ids('222333444B 77D', {}, P('5C'))).toEqual(['all_triplets']);
    expect(ids('222333444B 77D', {}, C('5C'))).toEqual(['common']);
  });

  it('has a readable table with the owner’s numbers', () => {
    expect(Object.fromEntries(FAAN_TABLE.map((r) => [r.id, r.faan]))).toEqual({
      great_winds: 13, thirteen_orphans: 13, all_kongs: 13, heavenly: 13, earthly: 13, all_honors: 10, orphans: 10, nine_gates: 10, self_triplets: 10,
      great_dragons: 8, double_kong: 8, all_one_suit: 7, small_winds: 6,
      all_triplets: 3, mixed_one_suit: 3, small_dragons: 3, common: 1, mixed_orphans: 1, dragon_triplet: 1, seat_wind: 1, round_wind: 1,
      no_bonus: 1, own_flower: 1, own_season: 1, all_flowers: 2, all_seasons: 2, self_drawn: 1, concealed: 1, robbed_kong: 1, last_tile: 1, replacement: 1,
    });
    expect(new Set(FAAN_TABLE.map((r) => r.name)).size).toBe(FAAN_TABLE.length);
    for (const r of FAAN_TABLE) expect(r.about.endsWith('.')).toBe(true);
  });
});

describe('three faan to win', () => {
  it('two faan is not a win on a discard, but drawing it yourself makes three', () => {
    const m = later(POOR, '5D 1C 1C 5D');
    throwKind(m, '5D');
    // Complete with it, but only concealed and flowerless: nobody is even asked, and play goes on.
    expect(scoreHand(counts('123B 456B 777C 345D RR'), [], { ...PLAIN, bonus: [], winKind: kind('5D') })).toMatchObject({ faan: 2, legal: false });
    expect(legalMoves(m, 1)).toEqual([]);
    expect(() => applyMove(m, 1, { type: 'hu' })).toThrow(/may not hu/);
    expect(m.result).toBeNull();
    while (m.turn !== 1 || m.phase !== 'act') {
      if (m.phase === 'claim') othersPass(m);
      else applyMove(m, m.turn, { type: 'discard', tile: m.drawn! });
    }
    expect(types(m, 1)).toContain('hu');
    applyMove(m, 1, { type: 'hu' });
    expect(won(m)).toEqual(['concealed', 'no_bonus', 'self_drawn']);
  });

  it('flowers, seasons and how you won all count toward the three', () => {
    // Own flower and own season for South, plus concealed.
    const m = later('123B 456B 777C 34D 2F 2S', '5D', 'RR');
    expect(m.seats[1].bonus.map(kindOf)).toEqual(K('2F 2S'));
    throwKind(m, '5D');
    othersPass(m, 1);
    applyMove(m, 1, { type: 'hu' });
    expect(won(m)).toEqual(['concealed', 'own_flower', 'own_season']);
    expect(m.result!.score!.faan).toBe(3);
  });
});

describe('bonus tiles', () => {
  it('go on the table after the deal and are replaced from the back, again if need be', () => {
    const m = createMatch({ seed: 1, stake: 1, coin: [500, 500, 500, 500] });
    const events = startHand(m, stacked(['147B 258C 369D eswn', '147B 258C 369D esw 1F', '', ''], '1S', 'R 3F G'));
    expect(m.seats[0].bonus.map(kindOf)).toEqual(K('1S'));
    expect(kindOf(m.drawn!)).toBe(kind('R')); // the dealer goes first
    expect(m.seats[1].bonus.map(kindOf)).toEqual(K('1F 3F'));
    expect(countKinds(m.seats[1].hand)[kind('G')]).toBe(1);
    expect(m.seats.map((s) => s.hand.length)).toEqual([14, 13, 13, 13]);
    expect(events.filter((e) => e.type === 'bonus')).toHaveLength(3);
    // Everybody can see them.
    expect(viewFor(m, 3).table[1].bonus).toEqual(m.seats[1].bonus);
  });

  it('drawn in play, they are replaced at once, and the replacement can win', () => {
    const m = game(['148C 28B GW 9C es 1D w 9D', READY, '', ''], 'n 3S', '4F 5D');
    throwKind(m, '9D');
    othersPass(m);
    expect(m.seats[1].bonus.map(kindOf)).toEqual(K('3S 4F'));
    expect(m.replacement).toBe(true);
    applyMove(m, 1, { type: 'hu' });
    expect(won(m)).toEqual(['common', 'concealed', 'replacement', 'self_drawn']);
  });

  it('with no tile left to replace one, the hand is a draw', () => {
    const m = game(['147B 258C 369D eswn', '', '', ''], 'R');
    m.wall = tilesFor(K('4F'));
    throwKind(m, 'R');
    othersPass(m);
    expect(m.result).toMatchObject({ type: 'draw', transfers: [], delta: [0, 0, 0, 0] });
    expect(m.seats[1].bonus.map(kindOf)).toEqual(K('4F'));
  });
});

describe('claims and priority', () => {
  const PRIORITY = ['3B 147C 258D RG 99B es', '1245B 258C 369D RGW', '33B 147C 258D 369D RG', ''];
  it('chow only by the next player, pong from anywhere', () => {
    const m = game(PRIORITY, '9D');
    throwKind(m, '3B');
    expect(legalMoves(m, 1)).toEqual([{ type: 'chow', low: kind('1B') }, { type: 'chow', low: kind('2B') }, { type: 'chow', low: kind('3B') }, { type: 'pass' }]);
    expect(types(m, 2)).toEqual(['pass', 'pong']);
    expect(types(m, 3)).not.toContain('chow');
  });

  it('but a tile that completes a run may be taken from anyone to win', () => {
    const m = game(['5D 148C 28B GW 9C es 1D w', '', '', READY], 'n');
    throwKind(m, '5D');
    expect(types(m, 3)).toEqual(['hu', 'pass']);
    othersPass(m, 3);
    applyMove(m, 3, { type: 'hu' });
    expect(m.result).toMatchObject({ winner: 3, loser: 0 });
  });

  it('Pong beats Chow, whoever answers first', () => {
    for (const order of [[1, 2], [2, 1]] as Seat[][]) {
      const m = game(PRIORITY, '9D');
      throwKind(m, '3B');
      for (const s of order) if (m.phase === 'claim') applyMove(m, s, s === 1 ? { type: 'chow', low: kind('1B') } : { type: 'pong' });
      expect(m.turn).toBe(2);
      expect(m.seats[2].melds).toMatchObject([{ type: 'pong', kind: kind('3B'), from: 0 }]);
      expect(m.seats[1].melds).toEqual([]);
      expect(m.seats[0].discards).toEqual([]);
      // After a Pong you may only throw a tile.
      expect(types(m, 2)).toEqual(['discard']);
    }
  });

  it('a passed Pong lets the Chow through', () => {
    const m = game(PRIORITY, '9D');
    throwKind(m, '3B');
    applyMove(m, 1, { type: 'chow', low: kind('2B') });
    expect(m.phase).toBe('claim');
    applyMove(m, 2, { type: 'pass' });
    expect(m.seats[1].melds).toMatchObject([{ type: 'chow', kind: kind('2B') }]);
  });

  it('Hu beats Pong, and the nearer of two winners takes it', () => {
    const m = game(['5D 148C 28B GW 7C es 1D w', '55D 147C 28B 36C RGW 9D', READY, '123B 456B 789C 67D 11C'], 'n');
    throwKind(m, '5D');
    applyMove(m, 3, { type: 'hu' });
    applyMove(m, 1, { type: 'pong' });
    expect(m.phase).toBe('claim'); // seat 2 sits closer and has not answered yet
    applyMove(m, 2, { type: 'hu' });
    expect(m.result).toMatchObject({ winner: 2, loser: 0, selfDraw: false });
  });

  it('passing on a win has no strings attached: the next one may be taken', () => {
    const m = game(['5D 148C 28B GW 9C es 1D w', READY, '', ''], 'n', '');
    throwKind(m, '5D');
    applyMove(m, 1, { type: 'pass' });
    othersPass(m);
    // Seat 1 draws and throws, seat 2 at once throws another 5 Dots.
    applyMove(m, 1, { type: 'discard', tile: m.drawn! });
    othersPass(m);
    const swap = tilesFor(K('55D'))[1], s2 = m.seats[2], at = m.wall.indexOf(swap);
    if (at >= 0) { m.wall[at] = m.drawn!; s2.hand[s2.hand.indexOf(m.drawn!)] = swap; m.drawn = swap; }
    applyMove(m, 2, { type: 'discard', tile: s2.hand.find((t) => kindOf(t) === kind('5D'))! });
    expect(types(m, 1)).toContain('hu');
  });

  it('the last discard can only be claimed to win, and there is no Kong on an empty wall', () => {
    const m = game(['3B 5D 147C 28D RG 99B es', '1245B 258C 369D RGW', '333B 147C 258D 369D R', '456C 456B 789B 34D 99C'], '9B');
    m.wall = [];
    m.turnNo = 60; // the end of a long hand
    expect(types(m, 0)).toEqual(['discard']);
    const three = structuredClone(m);
    throwKind(three, '3B');
    // Nobody may Chow, Pong or Kong it: the hand is over at once, and free.
    expect(three.result).toMatchObject({ type: 'draw', delta: [0, 0, 0, 0] });
    throwKind(m, '5D');
    applyMove(m, 3, { type: 'hu' });
    expect(won(m)).toEqual(['common', 'concealed', 'last_tile', 'no_bonus']);
  });

  it('winning with the last tile of the wall is Last Tile', () => {
    const m = game(['9D 148C 28B GW 9C es 1D w', READY, '', ''], 'n');
    m.wall = tilesFor(K('5D'));
    throwKind(m, '9D');
    othersPass(m);
    applyMove(m, 1, { type: 'hu' });
    expect(won(m)).toEqual(['common', 'concealed', 'last_tile', 'no_bonus', 'self_drawn']);
  });

  it('refuses illegal moves and leaves the table as it was', () => {
    const m = game(PRIORITY, '9D'), before = JSON.stringify(m);
    const bad: [Seat, Move][] = [[0, { type: 'hu' }], [0, { type: 'pong' }], [0, { type: 'pass' }], [0, { type: 'kong', kind: 0 }], [1, { type: 'discard', tile: m.seats[1].hand[0] }], [0, { type: 'discard', tile: m.seats[1].hand[0] }]];
    for (const [s, mv] of bad) expect(() => applyMove(m, s, mv)).toThrow(/may not/);
    expect(() => startHand(m)).toThrow(/finish this hand/);
    expect(JSON.stringify(m)).toBe(before);
  });
});

describe('Kongs', () => {
  it('an open Kong draws a replacement from the back of the wall, and costs nobody anything', () => {
    const m = game(['7C 147B 258D RG 99B es', '', '777C 147B 258D 369D G', ''], '9D', '3B');
    throwKind(m, '7C');
    expect(types(m, 2)).toEqual(['kong', 'pass', 'pong']);
    applyMove(m, 2, { type: 'kong', kind: kind('7C') });
    expect(m.seats[2].melds[0]).toMatchObject({ type: 'kong', from: 0 });
    expect(kindOf(m.drawn!)).toBe(kind('3B'));
    expect(m.seats[2].hand).toHaveLength(11);
    expect(m.seats.map((s) => s.coin)).toEqual([500, 500, 500, 500]);
  });

  it('a Kong, and a win on its replacement', () => {
    const m = game(['777C 123B 456B 78D RR', '', '', ''], '7C', '9D');
    applyMove(m, 0, { type: 'kong', kind: kind('7C') });
    applyMove(m, 0, { type: 'hu' });
    // A Kong came first, so this is no Heavenly Hand.
    expect(won(m)).toEqual(['concealed', 'no_bonus', 'replacement', 'self_drawn']);
  });

  it('two Kongs in a row and then the win is a double Kong', () => {
    const m = game(['777C 333D 123B 78D RR', '', '', ''], '7C', '3D 9D');
    applyMove(m, 0, { type: 'kong', kind: kind('7C') });
    applyMove(m, 0, { type: 'kong', kind: kind('3D') });
    applyMove(m, 0, { type: 'hu' });
    expect(won(m)).toEqual(['concealed', 'double_kong', 'no_bonus', 'replacement', 'self_drawn']);
    expect(m.result!.score).toMatchObject({ rawFaan: 12, faan: 10 });
    expect(m.result!.delta).toEqual([768, -256, -256, -256]);
  });

  it('a discard in between breaks the chain', () => {
    const m = game(['777C 333D 123B 78D RR', '', '', ''], '7C', 'e');
    applyMove(m, 0, { type: 'kong', kind: kind('7C') });
    expect(m.kongRun).toBe(1);
    throwKind(m, 'e');
    expect(m.kongRun).toBe(0);
  });

  it('an added Kong can be robbed: it falls back to a Pong and its owner pays double', () => {
    // Seat 1 Pongs 6C and later draws the fourth; seat 3 waits for exactly that tile.
    const m = game(['6C 147B 28D RG 99B es 1C', '66C 17B 258D 369D RGW', '', '123B 456B 789D 57C 11D'], '9D');
    throwKind(m, '6C');
    applyMove(m, 3, { type: 'pass' });
    applyMove(m, 1, { type: 'pong' });
    // Hand seat 1 the last 6C for its next draw.
    const last = m.wall.splice(m.wall.findIndex((t) => kindOf(t) === kind('6C')), 1);
    m.wall.splice(3, 0, ...last);
    let guard = 0;
    while (!(m.phase === 'act' && m.turn === 1 && m.drawn === last[0]) && guard++ < 200) {
      if (m.phase === 'claim') applyMove(m, pendingSeats(m)[0], { type: 'pass' });
      else applyMove(m, m.turn, { type: 'discard', tile: m.drawn ?? m.seats[m.turn].hand[0] });
    }
    applyMove(m, 1, { type: 'kong', kind: kind('6C') });
    expect(m.offer).toMatchObject({ from: 1, robbing: 'added' });
    expect(types(m, 3)).toEqual(['hu', 'pass']);
    applyMove(m, 3, { type: 'hu' });
    expect(m.result).toMatchObject({ winner: 3, loser: 1, selfDraw: false });
    expect(won(m)).toContain('robbed_kong');
    expect(won(m)).not.toContain('self_drawn');
    expect(m.seats[1].melds[0]).toMatchObject({ type: 'pong' });
    expect(m.seats[1].melds[0].tiles).toHaveLength(3);
    const u = priceOf(m.result!.score!.faan, false).others;
    expect(m.result!.delta).toEqual([-u, -2 * u, -u, 4 * u]);
  });

  it('a concealed Kong can be robbed by Thirteen Orphans, and by nothing else', () => {
    const m = game(['RRR 147B 258C 369D 5B', '', '19B 19C 19D eswn GWW', '123B 456B 789C 11D 33D'], 'R', '2B');
    const plain = structuredClone(m);
    applyMove(m, 0, { type: 'kong', kind: kind('R') });
    expect(m.offer).toMatchObject({ from: 0, robbing: 'concealed' });
    expect(pendingSeats(m)).toEqual([2]);
    applyMove(m, 2, { type: 'hu' });
    expect(won(m)).toEqual(['thirteen_orphans']);
    expect(m.result!.delta).toEqual([-256, -128, 512, -128]);
    expect(m.seats[0].melds).toEqual([]);
    expect(countKinds(m.seats[0].hand)[kind('R')]).toBe(3);
    // Declined, the Kong stands.
    applyMove(plain, 0, { type: 'kong', kind: kind('R') });
    applyMove(plain, 2, { type: 'pass' });
    expect(plain).toMatchObject({ phase: 'act', turn: 0 });
    expect(plain.seats[0].melds[0]).toMatchObject({ type: 'kong', from: null });
    // A hand of four sets waiting for the very same tile is not even asked.
    const other = game(['333D 147B 258C 69D es', '', '', '123B 456B 789C 11D 24D'], '3D');
    applyMove(other, 0, { type: 'kong', kind: kind('3D') });
    expect(other).toMatchObject({ phase: 'act', turn: 0 });
  });
});

describe('Heavenly and Earthly Hands', () => {
  it('the dealer wins with the opening fourteen, bonus tiles already replaced', () => {
    const m = game(['123B 456B 789C 34D R 2F', '', '', ''], '3S', '5D R');
    expect(m.seats[0].bonus).toHaveLength(2);
    applyMove(m, 0, { type: 'hu' });
    expect(won(m)).toEqual(['heavenly']);
    expect(m.result).toMatchObject({ dealPasses: false, delta: [768, -256, -256, -256] });
  });

  it("anyone else wins on the dealer's very first discard, whatever the hand is worth", () => {
    const m = game(['5D 148C 28B GW 9C es 1D w', '', '123B 456B 777C 34D RR', ''], 'n');
    // Without the first discard this would be two faan.
    expect(scoreHand(counts('123B 456B 777C 345D RR'), [], { ...PLAIN, bonus: [], winKind: kind('5D') })!.faan).toBe(2);
    throwKind(m, '5D');
    othersPass(m, 2);
    applyMove(m, 2, { type: 'hu' });
    expect(won(m)).toEqual(['earthly']);
    expect(m.result!.delta).toEqual([-256, -128, 512, -128]);
  });
});

describe('coin', () => {
  it('pays exactly what the house table says, from three faan to the cap', () => {
    const want: Record<number, [number, number, number, number, number]> = {
      3: [2, 1, 4, 2, 6], 4: [4, 2, 8, 4, 12], 5: [8, 4, 16, 8, 24], 6: [16, 8, 32, 16, 48], 7: [32, 16, 64, 32, 96],
      8: [64, 32, 128, 64, 192], 9: [128, 64, 256, 128, 384], 10: [256, 128, 512, 256, 768],
    };
    for (const [f, [thrower, other, gets, each, all]] of Object.entries(want)) {
      expect(priceOf(Number(f), false)).toEqual({ discarder: thrower, others: other, total: gets });
      expect(priceOf(Number(f), true)).toEqual({ discarder: 0, others: each, total: all });
    }
    expect(priceOf(13, false)).toEqual(priceOf(10, false));
    expect(priceOf(2, true).total).toBe(0);
  });

  it('on a discard everyone pays and the discarder pays double', () => {
    const m = later(READY, '5D', '', 3);
    expect(m.turn).toBe(2);
    throwKind(m, '5D');
    othersPass(m, 1);
    applyMove(m, 1, { type: 'hu' });
    expect(m.result!.score!.faan).toBe(3);
    expect(m.result!.delta).toEqual([-3, 12, -6, -3]);
    expect(m.result!.transfers[0]).toEqual({ from: 2, to: 1, amount: 6, owed: 6 });
  });

  it('a self-draw is paid double by all three', () => {
    const m = game(['9D 148C 28B GW 9C es 1D w', READY, '', ''], 'n 5D');
    throwKind(m, '9D');
    othersPass(m);
    applyMove(m, 1, { type: 'hu' });
    expect(m.result!.score!.faan).toBe(4);
    expect(m.result!.delta).toEqual([-4, 12, -4, -4]);
  });

  it('a cap hand is paid in full from purses of 500', () => {
    const m = game(['9D 148C 28B GW 9C es 1D w', '1112345678999B', '', ''], 'n 5B');
    throwKind(m, '9D');
    othersPass(m);
    applyMove(m, 1, { type: 'hu' });
    expect(won(m)).toEqual(['nine_gates']);
    expect(m.result!.delta).toEqual([-256, 768, -256, -256]);
    expect(m.result!.transfers.every((t) => t.amount === t.owed)).toBe(true);
  });

  it('nobody pays more than they have, and nothing is lost on the way', () => {
    const m = game(['9D 148C 28B GW 9C es 1D w', '1112345678999B', '', ''], 'n 5B', '', [100, 5, 1, 300]);
    throwKind(m, '9D');
    othersPass(m);
    applyMove(m, 1, { type: 'hu' });
    expect(m.seats.map((s) => s.coin)).toEqual([0, 5 + 100 + 1 + 256, 0, 44]);
    expect(m.result!.transfers.map((t) => t.owed)).toEqual([256, 256, 256]);
    expect(totalCoinOf(m)).toBe(m.totalCoin);
    expect(canPlayOn(m)).toBe(false);
    expect(() => startHand(m)).toThrow(/cannot cover/);
  });

  it('refuses purses and stakes that are not whole coin', () => {
    expect(() => createMatch({ seed: 1, stake: 0.5, coin: [1, 1, 1, 1] })).toThrow();
    expect(() => createMatch({ seed: 1, stake: 1, coin: [1, 1, 1] })).toThrow();
    expect(() => createMatch({ seed: 1, stake: 1, coin: [1, -1, 1, 1] })).toThrow();
    expect(() => createMatch({ seed: 1, stake: 1, coin: [1, 1, 1, 1], passed: 16 })).toThrow();
  });
});

describe('empty walls, the deal and the rounds', () => {
  it('an empty wall costs nobody anything, and the same dealer deals again', () => {
    let draws = 0;
    for (let seed = 1; seed < 80 && draws < 4; seed++) {
      const m = createMatch({ seed, stake: 2, coin: [500, 600, 700, 800], dealer: 2 });
      startHand(m);
      autoplay(m);
      if (m.result!.type !== 'draw') continue;
      draws++;
      expect(m.wall).toHaveLength(0);
      expect(m.result).toMatchObject({ transfers: [], delta: [0, 0, 0, 0], dealPasses: false });
      expect(m.seats.map((s) => s.coin)).toEqual([500, 600, 700, 800]);
      startHand(m);
      expect([m.dealer, m.passed]).toEqual([2, 0]);
    }
    expect(draws).toBe(4);
  });

  it('the dealer keeps the deal by winning, and loses it when anyone else does', () => {
    const m = game([READY, '', '', ''], '5D');
    applyMove(m, 0, { type: 'hu' });
    startHand(m, stacked(['5D 148C 28B GW 9C es 1D w', '', READY, ''], 'n'));
    expect([m.dealer, m.passed]).toEqual([0, 0]);
    throwKind(m, '5D');
    othersPass(m, 2);
    applyMove(m, 2, { type: 'hu' });
    expect(m.dealer).toBe(0); // until the next hand is dealt
    startHand(m);
    // To the dealer's right, not to the winner.
    expect([m.dealer, m.passed]).toEqual([1, 1]);
    expect(SEATS.map((s) => seatWind(m.dealer, s))).toEqual([3, 0, 1, 2]);
    expect(viewFor(m, 0).table.map((p) => p.wind)).toEqual([3, 0, 1, 2]);
  });

  it('a full game is four rounds of four deals: East, South, West, North', () => {
    const m = createMatch({ seed: 31, stake: 1, coin: [90000, 90000, 90000, 90000], dealer: 1 }), winds: number[] = [];
    let expected = 0;
    while (!gameOver(m)) {
      startHand(m);
      expect(m.passed).toBe(expected);
      expect(m.dealer).toBe((1 + expected) % 4);
      expect(roundWind(m)).toBe(Math.trunc(expected / 4));
      winds.push(roundWind(m));
      autoplay(m);
      const r: HandResult = m.result!;
      expect(r.dealPasses).toBe(r.winner !== null && r.winner !== m.dealer);
      if (r.dealPasses) expected++;
    }
    expect(expected).toBe(16);
    expect([...new Set(winds)]).toEqual([0, 1, 2, 3]);
    expect(winds.length).toBeGreaterThan(16);
    expect(canPlayOn(m)).toBe(false);
    expect(() => startHand(m)).toThrow(/game is over/);
  });
});

describe('determinism and fair play', () => {
  it('replays a match move for move from its seed and log', () => {
    const config = { seed: 77, stake: 1, coin: [900, 900, 900, 900] }, m = createMatch(config);
    for (let h = 0; h < 4; h++) { startHand(m); autoplay(m); }
    expect(replay(config, m.log)).toEqual(m);
  });

  it('two tables with one seed tell the same evening, a third does not', () => {
    const evening = (seed: number) => { const t = createTable({ seed, stake: 1, seats: seats() }); return JSON.stringify([playOut2(t), playOut2(t)]); };
    const playOut2 = (t: MahjongTable) => [deal(t), ...playOut(t)];
    expect(evening(5)).toBe(evening(5));
    expect(evening(5)).not.toBe(evening(6));
  });

  it('the villagers never peek: shuffling everything they cannot see changes nothing', () => {
    const m = createMatch({ seed: 9, stake: 1, coin: [90, 90, 90, 90] }), style = styleOf(persona('Steward Wen Zhu').sliders), box = { rng: 3 };
    startHand(m);
    for (let i = 0; i < 90 && m.phase !== 'over'; i++) {
      const s = pendingSeats(m)[0], v = viewFor(m, s), mv = chooseMove(v, style, { rng: i });
      const twin = structuredClone(m), others = SEATS.filter((x) => x !== s);
      const pool = rngShuffle(box, [...twin.wall, ...others.flatMap((x) => twin.seats[x].hand)]);
      for (const x of others) twin.seats[x].hand = pool.splice(0, twin.seats[x].hand.length).sort((a, b) => a - b);
      twin.wall = pool;
      expect(viewFor(twin, s)).toEqual(v);
      expect(chooseMove(viewFor(twin, s), style, { rng: i })).toEqual(mv);
      applyMove(m, s, mv);
    }
  });

  it("a view keeps the others' drawn tile and rack to themselves", () => {
    const m = createMatch({ seed: 2, stake: 1, coin: [9, 9, 9, 9] });
    startHand(m);
    const v = viewFor(m, 1);
    expect(v.drawn).toBeNull();
    expect(v.legal).toEqual([]);
    expect(v.table[0]).toMatchObject({ handSize: 14 });
    expect(JSON.stringify(v.table[0])).not.toContain('hand"');
  });
});

describe('villagers at the table', () => {
  it('play like themselves', () => {
    const lin = styleOf(persona('Lin Fu').sliders), wen = styleOf(persona('Steward Wen Zhu').sliders);
    expect(lin.aggression).toBeGreaterThan(wen.aggression);
    expect(wen.caution).toBeGreaterThan(lin.caution);
    expect(wen.reading).toBeGreaterThan(lin.reading);
    expect(new Set(REGULARS.slice(0, 3).map((n) => styleName(persona(n).sliders))).size).toBe(3);
  });

  it('a hothead calls far more often than a miser', () => {
    const styles = ['Lin Fu', 'Steward Wen Zhu', 'Lin Fu', 'Steward Wen Zhu'].map((n) => styleOf(persona(n).sliders)), called = [0, 0];
    for (let seed = 1; seed <= 30; seed++) {
      const m = createMatch({ seed, stake: 1, coin: [500, 500, 500, 500], dealer: (seed % 4) as Seat });
      startHand(m);
      autoplay(m, styles);
      for (const s of SEATS) called[s % 2] += m.seats[s].melds.filter((d) => d.from !== null).length;
    }
    expect(called[0]).toBeGreaterThan(called[1] * 1.3);
  });

  it('build towards three faan: most hands are won, and nobody is stuck with a hand too poor to declare', () => {
    const styles = REGULARS.map((n) => styleOf(persona(n).sliders));
    let empty = 0, poor = 0, turns = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const m = createMatch({ seed, stake: 1, coin: [500, 500, 500, 500], dealer: (seed % 4) as Seat });
      startHand(m);
      for (let i = 0; m.phase !== 'over'; i++) {
        const s = pendingSeats(m)[0], v = viewFor(m, s);
        if (m.phase === 'act') { turns++; if (v.score && !v.score.legal) poor++; }
        applyMove(m, s, chooseMove(v, styles[s], { rng: i }));
      }
      if (m.result!.type === 'draw') empty++;
      else expect(m.result!.score!.faan).toBeGreaterThanOrEqual(MIN_FAAN);
    }
    expect(empty).toBeLessThan(12);
    expect(poor / turns).toBeLessThan(0.02);
  });

  it('the greedy and bold reach for bigger hands than the timid', () => {
    const average = (greed: number, boldness: number): number => {
      const style = styleOf({ greed, honor: 0, boldness, warmth: 0, cunning: 40 });
      let faan = 0, wins = 0;
      for (let seed = 1; seed <= 45; seed++) {
        const m = createMatch({ seed: 300 + seed, stake: 1, coin: [500, 500, 500, 500], dealer: (seed % 4) as Seat });
        startHand(m);
        autoplay(m, [style, style, style, style]);
        if (m.result!.score) { faan += m.result!.score.faan; wins++; }
      }
      return faan / wins;
    };
    expect(average(90, 70)).toBeGreaterThan(average(-80, -60) + 0.6);
  });

  it('keep a one-suit hand together, and call when it brings the hand home', () => {
    const bold = styleOf(persona('Madam Hu').sliders), m = game(['R 148C 28B GW 9C es 1B w', '1122335679D RR 8C', '', ''], 'n');
    throwKind(m, 'R');
    expect(chooseMove(viewFor(m, 1), bold, { rng: 1 })).toEqual({ type: 'pong' });
    applyMove(m, 1, { type: 'pong' });
    expect(rankDiscards(viewFor(m, 1), bold)[0]).toMatchObject({ kind: kind('8C'), away: 0 });
    expect(hintFor(viewFor(m, 1)).text).toMatch(/ready for 9 Dots/);
  });

  it('would rather stay two steps away than be ready for a hand they may not declare', () => {
    // Claiming the run makes a finished-looking hand: one flower too many, no dragon, no wind, nothing.
    const m = game(['3B 9C 148C 28B GW es 1D 9D', '12B 456B 77D 34D RR 1F 1S', '', ''], 'n', '2C 5C');
    throwKind(m, '3B');
    for (const n of REGULARS) expect(chooseMove(viewFor(m, 1), styleOf(persona(n).sliders), { rng: 1 }), n).toEqual({ type: 'pass' });
  });
});

describe('hints', () => {
  it('name the discard, the waiting tiles and what each would pay', () => {
    const m = game([READY, '', '', ''], '9D'), h = hintFor(viewFor(m, 0));
    expect(h).toMatchObject({ away: 0, discard: kind('9D'), readyDiscards: expect.arrayContaining([kind('9D')]) });
    expect(h.waits).toMatchObject([{ kind: kind('2D'), onDiscard: 3, onDraw: 4 }, { kind: kind('5D'), onDiscard: 3, onDraw: 4 }]);
    expect(h.text).toMatch(/ready for 2, 5 Dots/);
  });

  it('say so when a ready hand only wins if you draw the tile yourself', () => {
    const m = game([POOR, '', '', ''], '9D');
    const h = hintFor({ ...viewFor(m, 0), hand: m.seats[0].hand.filter((t) => t !== m.drawn), drawn: null, legal: [] });
    expect(h.waits.every((w) => w.onDiscard === 2 && w.onDraw === 3)).toBe(true);
    expect(h.text).toMatch(/drawn yourself.*under 3 faan/);
  });

  it('explain a complete hand that is worth too little, and what to aim for', () => {
    // Two claimed sets, a useless flower: complete, for one faan and self-drawn.
    const m = game(['3B 9C 148C 28B GW es 1D 9D', '12B 456B 777C 34D RR 1F', '', ''], 'n 5D', '2B');
    throwKind(m, '3B');
    othersPass(m, 1);
    applyMove(m, 1, { type: 'chow', low: kind('1B') });
    const h = hintFor(viewFor(m, 1));
    expect(h.goal).toMatch(/faan/);
    throwKind(m, '2B');
    while (m.turn !== 1 || m.phase !== 'act') {
      if (m.phase === 'claim') applyMove(m, pendingSeats(m)[0], { type: 'pass' });
      else applyMove(m, m.turn, { type: 'discard', tile: m.drawn! });
    }
    const five = tilesFor(K('5D'))[0], s = m.seats[1];
    if (!s.hand.includes(five)) { s.hand[s.hand.indexOf(m.drawn!)] = five; m.drawn = five; }
    const v = viewFor(m, 1);
    expect(v.score).toMatchObject({ legal: false });
    expect(v.legal.some((x) => x.type === 'hu')).toBe(false);
    expect(hintFor(v).text).toMatch(/Complete, but only \d faan and you need 3/);
  });

  it('stay calm on the first throw, when nobody has shown anything', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const m = createMatch({ seed, stake: 1, coin: [9, 9, 9, 9] });
      startHand(m);
      const v = viewFor(m, 0);
      expect(hintFor(v).text).not.toMatch(/safe|Risky/);
      expect(v.hand.every((t) => safetyOf(v, kindOf(t)) === 'safe')).toBe(true);
    }
  });

  it('advise on claims, and never turn down a win', () => {
    const m = game(['5D 148C 28B GW 9C es 1D w', READY, '', ''], 'n');
    throwKind(m, '5D');
    expect(claimAdvice(viewFor(m, 1)).move).toEqual({ type: 'hu' });
    expect(winScore(m, 2)).toBeNull();
  });
});

describe('table talk', () => {
  const VOICES = Object.keys(BANTER.pong) as VoiceId[], CUES = Object.keys(BANTER) as Cue[];
  const everyLine = (): string[] => [
    ...CUES.flatMap((c) => VOICES.flatMap((v) => BANTER[c][v])), ...Object.values(SIGNATURE).flatMap((s) => Object.values(s).flatMap((l) => l ?? [])),
    ...VOICES.flatMap((v) => [...RUMOR_LEADS[v], ...GOOD_NEWS_LEADS[v], ...NEEDLE_LEADS[v], ...NEEDLED[v]]),
  ];

  it('gives all six voices something of their own for every occasion', () => {
    expect(VOICES).toHaveLength(6);
    for (const cue of CUES) {
      for (const v of VOICES) expect(BANTER[cue][v].length, `${cue}/${v}`).toBeGreaterThanOrEqual(2);
      const all = VOICES.flatMap((v) => BANTER[cue][v]);
      expect(new Set(all).size, `${cue} repeats itself`).toBe(all.length);
    }
    expect(DUETS.length).toBeGreaterThan(5);
  });

  it('keeps every line short, finished and free of odd placeholders', () => {
    for (const l of everyLine()) {
      expect(l.length, l).toBeLessThanOrEqual(110);
      expect(l.replace(/\{[nt]\}/g, 'x')).not.toMatch(/[{}]|undefined|\s{2}/);
    }
  });

  it('works through every line before repeating one', () => {
    const t = createTable({ seed: 4, stake: 1, seats: seats() });
    for (const cue of CUES) {
      const n = new Set(BANTER[cue][t.seats[3].voice]).size, got = Array.from({ length: n }, () => lineFor(t, 3, cue));
      expect(new Set(got).size, cue).toBe(n);
    }
  });

  it('marks the notable moments and lets people react to them', () => {
    const beats: Beat[] = [];
    let t = createTable({ seed: 12, stake: 1, seats: seats().map((p) => ({ ...p, coin: 20000 })) });
    for (let h = 0; h < 60; h++) {
      if (!canDeal(t)) t = createTable({ seed: 13 + h, stake: 1, seats: seats().map((p) => ({ ...p, coin: 20000 })) });
      beats.push(deal(t), ...playOut(t));
    }
    const seen = new Set(beats.flatMap((b) => b.moments.map((m) => m.type)));
    for (const type of ['HandStart', 'Pong', 'Kong', 'Chow', 'DiscardIntoWin', 'SelfDrawWin', 'BigFanWin', 'CloseCall', 'WallLow', 'ExhaustiveDraw', 'QuietTurn', 'NewRound', 'GameEnd'] as const) expect(seen, type).toContain(type);
    const spoken = beats.flatMap((b) => b.lines);
    // Lively, but not a wall of text.
    expect(spoken.length / 60).toBeGreaterThan(5);
    expect(spoken.length / 60).toBeLessThan(40);
    for (const l of spoken) expect(l.text).not.toMatch(/[{}]|undefined|^\s*$/);
    // No line back to back, and no single line wears itself out.
    for (let i = 1; i < spoken.length; i++) expect(spoken[i].text === spoken[i - 1].text && spoken[i].seat === spoken[i - 1].seat).toBe(false);
    expect(new Set(spoken.map((l) => l.text)).size).toBeGreaterThan(120);
    for (const b of beats) for (const m of b.moments) if (m.type === 'BigFanWin') expect(m.faan).toBeGreaterThanOrEqual(BIG_FAAN);
  });

  it('waits for a human, never speaks for them, and can stay silent', () => {
    const t = createTable({ seed: 8, stake: 1, seats: seats().map((p, i) => (i === 0 ? { ...p, human: true } : p)) }), beats = [deal(t)];
    for (let n = 0; t.match.phase !== 'over' && n < 600; n++) {
      const b = step(t);
      if (b) { beats.push(b); continue; }
      expect(waitingFor(t)).toBe(0);
      beats.push(play(t, chooseMove(viewFor(t.match, 0), styleOf(persona('Lin Fu').sliders), { rng: n })));
    }
    beats.push(nudge(t), askNews(t));
    expect(t.match.phase).toBe('over');
    expect(beats.flatMap((b) => b.lines).filter((l) => l.seat === 0)).toEqual([]);
    const quiet = createTable({ seed: 8, stake: 1, seats: seats(), chatter: 0 });
    expect([deal(quiet), ...playOut(quiet)].flatMap((b) => b.lines)).toEqual([]);
  });
});

describe('the social adapter', () => {
  const evening = (seed = 3, days = 4) => {
    const st = createVillage(seed);
    advanceDays(st, days);
    drainEffects(st);
    const people = [st.playerId, ...personIds(st, ['Madam Hu', 'Steward Wen Zhu', 'Lin Fu'])];
    return { st, people, port: createSocialPort(st, { people }) };
  };
  const wealth = (st: SocialState) => st.people.reduce((a, p) => a + p.coin, 0);

  it('plays for the coin in real purses, and none appears or disappears', () => {
    const { st, people, port } = evening(), before = wealth(st);
    const t = createTable({ seed: 6, stake: 2, seats: people.map((id) => ({ ...personaOf(st, id), human: false })), social: port });
    let hands = 0;
    for (; hands < 8 && canDeal(t); hands++) {
      deal(t);
      playOut(t);
      expect(people.map((id) => person(st, id).coin)).toEqual(t.match.seats.map((s) => s.coin));
      expect(wealth(st)).toBe(before);
    }
    expect(hands).toBeGreaterThan(1);
  });

  it('can hand the coin to the simulation instead', () => {
    const st = createVillage(3), people = [st.playerId, ...personIds(st, ['Madam Hu', 'Steward Wen Zhu', 'Lin Fu'])], moved: number[][] = [], before = wealth(st);
    createSocialPort(st, { people, moveCoin: (...a) => { moved.push(a); } }).settle([{ from: 0, to: 2, amount: 4, owed: 4 }, { from: 1, to: 2, amount: 0, owed: 4 }]);
    expect(moved).toEqual([[people[0], people[2], 4]]);
    expect(wealth(st)).toBe(before);
  });

  it('passes on only what the speaker knows, and the others then know it too', () => {
    let shared = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const { st, people, port } = evening(seed);
      // Friends talk.
      for (const a of people) for (const b of people) if (a !== b) Object.assign(tieOf(st, a, b), { affection: 40, trust: 60 });
      for (const s of [1, 2, 3] as Seat[]) {
        const known = new Set(person(st, people[s]).knownFacts.keys()), r = port.shareRumor(s);
        if (!r) continue;
        shared++;
        expect(known.has(r.factId)).toBe(true);
        expect(person(st, people[r.to]).knownFacts.has(r.factId)).toBe(true);
        expect(r.text).not.toMatch(/[{}[\]]|undefined/);
      }
    }
    expect(shared).toBeGreaterThan(3);
  });

  it('keeps a secret from people the speaker does not trust', () => {
    const { st, people, port } = evening();
    for (const b of people) if (b !== people[2]) Object.assign(tieOf(st, people[2], b), { affection: -50, trust: -60 });
    for (let i = 0; i < 5; i++) {
      const r = port.shareRumor(2);
      if (r) expect(st.facts[r.factId].secret).toBe(false);
    }
  });

  it('winning and losing shifts how people feel, through the engine', () => {
    const { st, people, port } = evening(), t = createTable({ seed: 21, stake: 1, seats: people.map((id) => ({ ...personaOf(st, id), human: false })), social: port });
    const before = serialize(st), shifts = [];
    for (let h = 0; h < 6 && canDeal(t); h++) shifts.push(...[deal(t), ...playOut(t)].flatMap((b) => b.ties));
    expect(shifts.length).toBeGreaterThan(2);
    expect(shifts.every((x) => x.from !== x.to && x.why.length > 0)).toBe(true);
    expect(serialize(st)).not.toBe(before);
    const cooled = shifts.find((x) => (x.delta.affection ?? 0) < 0)!;
    expect(cooled).toBeDefined();
    expect(peekTie(st, people[cooled.from], people[cooled.to])).toBeDefined();
  });

  it('answers when asked for news, one way or the other', () => {
    const { st, people, port } = evening(), t = createTable({ seed: 2, stake: 1, seats: people.map((id) => personaOf(st, id)), social: port });
    deal(t);
    expect(askNews(t).lines.length).toBeGreaterThan(0);
  });

  it('needs four different people', () => {
    const st = createVillage(1);
    expect(() => createSocialPort(st, { people: [1, 1, 2, 3] })).toThrow(/four different/);
    expect(() => personIds(st, ['Nobody At All'])).toThrow(/Nobody At All/);
  });
});

describe('soak: 100 hands, four villagers, no help', () => {
  const tally = { hands: 0, wins: 0, tables: 0, moves: 0, longest: 0, faan: 0 };
  beforeAll(() => {
    for (let table = 0; tally.hands < 100; table++) {
      const cast = rngShuffle({ rng: table + 1 }, PEOPLE.slice()).slice(0, 4).map((p, i) => ({ ...p, coin: table % 2 ? 500 : 20 + i * 45 }));
      const t = createTable({ seed: 1000 + table, stake: 1 + (table % 3), seats: cast, dealer: (table % 4) as Seat }), purse = cast.reduce((a, p) => a + p.coin, 0);
      tally.tables++;
      while (tally.hands < 100 && canDeal(t) && t.match.handNo < 10) {
        deal(t);
        const beats = playOut(t), m = t.match, r = m.result!;
        if (m.phase !== 'over' || totalCoinOf(m) !== purse || r.delta.reduce((a, b) => a + b, 0) !== 0 || m.seats.some((s) => s.coin < 0)) throw new Error(`table ${table} hand ${m.handNo} went wrong`);
        // All 144 tiles are still on the table, each exactly once.
        const all = [...m.wall, ...m.seats.flatMap((s) => [...s.hand, ...s.discards, ...s.bonus, ...s.melds.flatMap((d) => d.tiles)])];
        if (all.length !== TILES || new Set(all).size !== TILES) throw new Error(`table ${table} hand ${m.handNo} lost a tile`);
        if (r.type === 'win') {
          tally.wins++;
          const w = m.seats[r.winner!];
          if (!isComplete(countKinds(w.hand), w.melds.length) || r.score!.faan < MIN_FAAN) throw new Error('that was not a winning hand');
          const price = priceOf(r.score!.faan, r.selfDraw).total * m.stake;
          if (r.transfers.length !== 3 || r.transfers.reduce((a, x) => a + x.owed, 0) !== price) throw new Error('the wrong price');
          if (r.transfers.some((x) => x.amount !== x.owed && m.seats[x.from].coin !== 0)) throw new Error('somebody held coin back');
          tally.faan += r.score!.faan;
        } else if (m.wall.length > 0 || r.transfers.length > 0) throw new Error('a draw must empty the wall and cost nothing');
        if (m.seats.some((s) => s.hand.some((x) => isBonus(kindOf(x))))) throw new Error('a bonus tile stayed in a hand');
        tally.hands++;
        tally.moves += beats.length;
        tally.longest = Math.max(tally.longest, beats.length);
      }
    }
  }, 60_000);

  it('finishes every hand with coin and tiles intact', () => {
    expect(tally.hands).toBe(100);
    expect(tally.tables).toBeGreaterThan(5);
  });

  it('keeps a good pace: most hands are won, none drag on', () => {
    expect(tally.wins).toBeGreaterThan(70);
    expect(tally.moves / tally.hands).toBeLessThan(100);
    expect(tally.longest).toBeLessThan(200);
    expect(tally.faan / tally.wins).toBeGreaterThan(3.2);
  });
});

describe('tiles', () => {
  it('are counted as seen wherever they lie face up', () => {
    const m = game(['3B 147C 258D RG 99B es', '', '33B 147C 258D 369D RG', ''], '9D');
    throwKind(m, '3B');
    applyMove(m, 2, { type: 'pong' });
    expect(seenCounts(viewFor(m, 0))[kind('3B')]).toBe(3);
  });
});

describe('the Mahjong props', () => {
  const STATES = MAHJONG_PROPS.flatMap((def) => [undefined, ...Object.keys(def.variants ?? {})].map((variant) => ({ label: variant ? `${def.id}:${variant}` : def.id, def, variant })));

  it('are the table and the tile case', () => expect(MAHJONG_PROPS.map((p) => p.id)).toEqual(['mahjong_table', 'mahjong_tile_case']));

  it.each(STATES)('$label is a proper quarter-scale prop', ({ def, variant }) => {
    const grid = buildGrid(def, variant), again = buildGrid(def, variant), mesh = meshMicroGrid(grid);
    expect(grid.cells).toEqual(again.cells);
    expect(def.footprintVoxels).toEqual(footprintOf(def.dims));
    expect(Math.max(def.dims.x, def.dims.y, def.dims.z) * MICRO).toBeLessThanOrEqual(4);
    // Fills its box on all six sides.
    for (const [axis, size] of [grid.dims.x, grid.dims.y, grid.dims.z].entries()) {
      const at = mesh.positions.filter((_, i) => i % 3 === axis);
      expect([at.reduce((a, b) => Math.min(a, b)), at.reduce((a, b) => Math.max(a, b))]).toEqual([0, size * MICRO]);
    }
    expect(new Set(grid.cells).size).toBeGreaterThanOrEqual(5);
    expect(grid.glow.some((v) => v > 0)).toBe(def.emissive === true);
    // Everything stands on the floor or on something that does.
    const seen = new Set<number>(), todo: number[][] = [];
    const visit = (x: number, y: number, z: number) => { if (grid.has(x, y, z) && !seen.has(grid.index(x, y, z))) { seen.add(grid.index(x, y, z)); todo.push([x, y, z]); } };
    for (let x = 0; x < grid.dims.x; x++) for (let z = 0; z < grid.dims.z; z++) visit(x, 0, z);
    for (let c = todo.pop(); c; c = todo.pop()) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) if (Math.abs(i) + Math.abs(j) + Math.abs(k) <= 2) visit(c[0] + i, c[1] + j, c[2] + k);
    expect(seen.size).toBe(grid.filled);
  });

  it('shatter through the ordinary prop code once they are in the catalog', () => {
    for (const { def, variant } of STATES) {
      expect(getProp(def.id)).toBe(def);
      const placed = { propId: def.id, x: 0, y: 0, z: 0, rot: 0 as const, variant }, far = { ...placed, x: 40 };
      const out = shatterPropsInRadius([placed, far], { x: 2, y: 0.5, z: 2 }, 3);
      expect(out.remaining).toEqual([far]);
      expect(out.debris.length).toBeGreaterThan(8);
      expect(new Set(out.debris.map((d) => JSON.stringify(d.color))).size).toBeGreaterThan(2);
    }
  });

  it('offers a seat on each side, facing the felt', () => {
    expect(MAHJONG_SEATS).toHaveLength(4);
    expect(new Set(MAHJONG_SEATS.map((s) => s.facing)).size).toBe(4);
  });
});

describe('headless purity', () => {
  const RAW = import.meta.glob('../src/minigames/mahjong/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
  it.each(Object.entries(RAW))('%s uses no three.js, DOM, clock or random source', (_path, source) => {
    const code = source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
    expect(code).not.toMatch(/from\s+['"]three|import\s*\(|require\s*\(/);
    expect(code).not.toMatch(/\b(document|window|navigator|performance|globalThis)\b\s*[.[]|Math\.random|Date\.now|new Date/);
  });
  it('covers the whole engine', () => expect(Object.keys(RAW).length).toBeGreaterThanOrEqual(12));
});
