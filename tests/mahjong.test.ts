/**
 * Inn Mahjong: rules, scoring, coin, the villagers' play and talk, the social adapter and the two props.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  BANTER, BIG_FAN, CALL_GLYPH, DUETS, FAN_TABLE, GOOD_NEWS_LEADS, KINDS, MAX_FAN, NEEDLED, NEEDLE_LEADS, RUMOR_LEADS, SEATS, SIGNATURE, TILES,
  applyMove, askNews, canDeal, canPlayOn, chooseMove, claimAdvice, countKinds, createMatch, createSocialPort, createTable, deal, hintFor, isWin, kindOf, legalMoves, lineFor,
  nudge, parseKinds, pendingSeats, personIds, personaOf, play, playOut, pointsFor, rankDiscards, replay, safetyOf, scoreHand, seenCounts, shanten, startHand, step, styleName, styleOf,
  tileHanzi, tileName, tileSvg, tilesFor, totalCoinOf, usefulKinds, viewFor, waitingFor, waits, winScore,
  type Beat, type Cue, type Match, type MahjongTable, type Move, type OpenSet, type Persona, type Seat, type WinContext,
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
const score = (text: string, ctx: Partial<WinContext> = {}, melds: OpenSet[] = []) => scoreHand(counts(text), melds, { selfDraw: false, ...ctx });
const ids = (text: string, ctx: Partial<WinContext> = {}, melds: OpenSet[] = []) => score(text, ctx, melds)!.lines.map((l) => l.id);
const open = (type: OpenSet['type'], text: string): OpenSet => ({ type, kind: kind(text), concealed: false });

/** Dull tiles for a seat that should not matter: no pairs and no neighbours, as far as that goes. */
function filler(used: Set<number>): number[] {
  const c = new Array<number>(KINDS).fill(0), out: number[] = [];
  while (out.length < 13) {
    let best = -1, bestCost = Infinity;
    for (let t = 0; t < TILES; t++) {
      if (used.has(t)) continue;
      const k = kindOf(t);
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

/** A wall that deals these 13-tile hands to seats 0..3 (seat 0 deals; '' = dull tiles), then these draws; `tail` feeds Kongs. */
function stacked(hands: readonly string[], draws = '', tail = ''): number[] {
  const used = new Set<number>();
  const take = (text: string) => (text ? tilesFor(K(text), used).map((t) => { used.add(t); return t; }) : []);
  const given = hands.map(take), drawn = take(draws), back = take(tail).reverse();
  const front = [...given.flatMap((h) => { const full = h.length ? h : filler(used); expect(full).toHaveLength(13); return full; }), ...drawn];
  return [...front, ...Array.from({ length: TILES }, (_, i) => i).filter((t) => !used.has(t)), ...back];
}
const game = (hands: readonly string[], draws = '', tail = '', coin = [100, 100, 100, 100]): Match => {
  const m = createMatch({ seed: 1, stake: 1, coin });
  startHand(m, stacked(hands, draws, tail));
  return m;
};
/** Everyone but `keep` lets the tile go by. */
const othersPass = (m: Match, ...keep: Seat[]) => { for (const s of pendingSeats(m)) if (m.phase === 'claim' && !keep.includes(s)) applyMove(m, s, { type: 'pass' }); };
const throwKind = (m: Match, text: string) => applyMove(m, m.turn, { type: 'discard', tile: m.seats[m.turn].hand.find((t) => kindOf(t) === kind(text))! });
const types = (m: Match, s: Seat) => [...new Set(legalMoves(m, s).map((x) => x.type))].sort();

const REGULARS = ['Madam Hu', 'Steward Wen Zhu', 'Lin Fu', 'Tie Dachui'];
const PEOPLE: Persona[] = VILLAGE_CAST.map((c) => {
  const [greed, honor, boldness, warmth, cunning] = c.sliders;
  return { name: c.name, short: c.short ?? c.name, sliders: { greed, honor, boldness, warmth, cunning }, voice: c.voice, coin: 200 };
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

describe('winning hands', () => {
  it.each([
    ['four runs and a pair', '123B 456B 789C 234O 55O'],
    ['four pongs and a pair', '111B 555C 999O RRR GG'],
    ['a mix, with dragons as the pair', '123B 123B 777C 456O WW'],
    ['the same run twice in one suit', '112233B 456C 789O RR'],
    ['a triplet that must be read as part of runs', '11123B 456C 789O 555O'],
    ['nine gates', '1112345678999B 5B'],
    ['seven pairs', '1199B 2288C 5577O RR'],
    ['seven pairs with a foursome', '1111B 2288C 5577O RR'],
  ])('accepts %s', (_name, text) => expect(isWin(counts(text), 0)).toBe(true));

  it.each([
    ['one tile short of a run', '123B 456B 789C 235O 55O'],
    ['six pairs and two strays', '1199B 2288C 5577O RG'],
    ['a run that crosses suits', '89B 1C 456B 789C 234O 55O'],
    ['a run of dragons', '123B 456B 789C RGW 55O'],
    ['a run that wraps from 9 to 1', '891B 456B 789C 234O 55O'],
    ['four sets and no pair', '123B 456B 789C 234O 5O R'],
  ])('refuses %s', (_name, text) => expect(isWin(counts(text), 0)).toBe(false));

  it('counts open sets, and allows Seven Pairs only with none', () => {
    expect(isWin(counts('123B 55C'), 3)).toBe(true);
    expect(isWin(counts('RR'), 4)).toBe(true);
    expect(isWin(counts('1199B 22C 55O RR 7O'), 1)).toBe(false);
  });

  it('finds every waiting tile', () => {
    const w = (text: string, melds = 0) => waits(counts(text), melds);
    expect(w('123B 456B 789C 55O 34O')).toEqual(K('25O'));
    expect(w('123B 456B 789C 234O R')).toEqual(K('R'));
    expect(w('123B 456B 789C 55O RR')).toEqual(K('5O R'));
    expect(w('1112345678999B')).toEqual(K('123456789B'));
    expect(w('1199B 2288C 5577O R')).toEqual(K('R'));
    expect(w('2345B', 3)).toEqual(K('25B'));
  });

  it('never waits for a fifth copy', () => {
    expect(waits(counts('1111B'), 3)).toEqual([]);
    // Holding the other three in an open Pong makes the wait impossible too.
    expect(waits(counts('R'), 4, counts('RRRR'))).toEqual([]);
  });

  it('measures distance consistently: a useful tile brings any hand exactly one step closer', () => {
    const box = { rng: 5 };
    for (let i = 0; i < 40; i++) {
      const c = countKinds(rngShuffle(box, Array.from({ length: TILES }, (_, t) => t)).slice(0, 13)), away = shanten(c, 0);
      expect(away).toBeGreaterThanOrEqual(0);
      for (const k of usefulKinds(c, 0)) {
        c[k]++;
        // Fourteen tiles: judge the best thirteen that remain.
        let best = 99;
        for (let d = 0; d < KINDS; d++) if (c[d] > 0) { c[d]--; best = Math.min(best, shanten(c, 0)); c[d]++; }
        expect(Math.min(best, isWin(c, 0) ? -1 : 99)).toBe(away - 1);
        c[k]--;
      }
    }
  });
});

describe('fan', () => {
  it.each<[string, string, Partial<WinContext>, OpenSet[], string[], number]>([
    ['a plain open hand is a Common Hand', '456B 789C 55O', {}, [open('chow', '1B'), open('pong', '2O')], ['common'], 1],
    ['self-draw', '456B 789C 55O', { selfDraw: true }, [open('chow', '1B'), open('pong', '2O')], ['self_draw'], 1],
    ['all runs, concealed', '123B 456B 789C 234O 55O', {}, [], ['concealed', 'all_runs'], 2],
    ['a dragon pair spoils All Runs', '123B 456B 789C 234O RR', {}, [], ['concealed'], 1],
    ['all simples', '456B 678C 55O', {}, [open('chow', '2B'), open('pong', '2O')], ['all_simples'], 1],
    ['all pongs', '555C 99O', {}, [open('pong', '1B'), open('pong', '9B'), open('pong', '3O')], ['all_pongs'], 2],
    ['dragon pongs count one by one', '123B 456C 99O', {}, [open('pong', 'R'), open('pong', 'G')], ['dragon_pong'], 2],
    ['little three dragons', '123B 456C WW', {}, [open('pong', 'R'), open('pong', 'G')], ['little_dragons'], 4],
    ['great three dragons', '123B 99O', {}, [open('pong', 'R'), open('pong', 'G'), open('pong', 'W')], ['great_dragons'], 6],
    ['half flush', '456B 789B RR', {}, [open('chow', '1B'), open('pong', '2B')], ['half_flush'], 2],
    ['pure one suit', '456B 789B 55B', {}, [open('chow', '1B'), open('pong', '2B')], ['pure_suit'], 4],
    ['seven pairs', '1199B 2288C 5577O RR', {}, [], ['seven_pairs'], 3],
    ['seven pairs with a foursome', '1111B 2288C 5577O RR', {}, [], ['seven_pairs', 'twin_pairs'], 4],
    ['last tile and a replacement', '456B 789C 55O', { selfDraw: true, lastTile: true, kongBloom: true }, [open('chow', '1B'), open('kong', '2O')], ['self_draw', 'kong', 'last_tile', 'kong_bloom'], 4],
    ['a robbed Kong', '456B 789C 55O', { robbedKong: true }, [open('chow', '1B'), open('pong', '2O')], ['robbed_kong'], 1],
  ])('%s', (_name, text, ctx, melds, want, fan) => {
    expect(ids(text, ctx, melds)).toEqual(want);
    expect(score(text, ctx, melds)!.fan).toBe(fan);
  });

  it('reads an ambiguous hand the way that pays most', () => {
    // 111222333 is three Pongs or three runs; with a fourth Pong the Pongs are worth more.
    expect(ids('111222333B 777O RR')).toContain('all_pongs');
    // Both seven pairs and four sets.
    expect(score('112233B 778899B RR')!.reading.pairs).toHaveLength(7);
  });

  it('a concealed Kong keeps the hand concealed', () => {
    expect(ids('456B 789C 234C 55O', {}, [{ type: 'kong', kind: kind('2O'), concealed: true }])).toEqual(['concealed', 'kong']);
  });

  it('doubles per fan and stops at the cap', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 20].map(pointsFor)).toEqual([1, 2, 4, 8, 16, 32, 32, 32]);
    const s = score('RRRGGGWWW 111B 99B', { selfDraw: true })!;
    expect(s.rawFan).toBeGreaterThan(MAX_FAN);
    expect(s.fan).toBe(MAX_FAN);
  });

  it('has a readable table', () => {
    expect(new Set(FAN_TABLE.map((r) => r.name)).size).toBe(FAN_TABLE.length);
    for (const r of FAN_TABLE) expect(r.fan >= 1 && r.fan <= MAX_FAN && r.about.endsWith('.')).toBe(true);
  });
});

describe('calls and priority', () => {
  it('chow only from the left, pong from anywhere', () => {
    const m = game(['3B 147C 258O RGW 99B 1O', '1245B 258C 369O RGW', '33B 147C 258O 369O RG', ''], '9O');
    throwKind(m, '3B');
    expect(legalMoves(m, 1)).toEqual([{ type: 'chow', low: kind('1B') }, { type: 'chow', low: kind('2B') }, { type: 'chow', low: kind('3B') }, { type: 'pass' }]);
    expect(types(m, 2)).toEqual(['pass', 'pong']);
    expect(types(m, 3)).not.toContain('chow');
  });

  it('Pong beats Chow, whoever answers first', () => {
    const hands = ['3B 147C 258O RGW 99B 1O', '1245B 258C 369O RGW', '33B 147C 258O 369O RG', ''];
    for (const order of [[1, 2], [2, 1]] as Seat[][]) {
      const m = game(hands, '9O');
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
    const m = game(['3B 147C 258O RGW 99B 1O', '1245B 258C 369O RGW', '33B 147C 258O 369O RG', ''], '9O');
    throwKind(m, '3B');
    applyMove(m, 1, { type: 'chow', low: kind('2B') });
    expect(m.phase).toBe('claim');
    applyMove(m, 2, { type: 'pass' });
    expect(m.seats[1].melds).toMatchObject([{ type: 'chow', kind: kind('2B') }]);
  });

  it('Hu beats Pong, and the nearer of two winners takes it', () => {
    const m = game(['5O 148C 28B RGW 9C 129O', '55O 147C 28B 36C RGW 9O', '123B 456B 789C 34O RR', '123B 456B 789C 67O GG'], '9O');
    throwKind(m, '5O');
    expect(types(m, 1)).toEqual(['pass', 'pong']);
    applyMove(m, 3, { type: 'hu' });
    applyMove(m, 1, { type: 'pong' });
    expect(m.phase).toBe('claim'); // seat 2 sits closer and has not answered yet
    applyMove(m, 2, { type: 'hu' });
    expect(m.result).toMatchObject({ winner: 2, loser: 0, selfDraw: false });
    expect(kindOf(m.result!.winTile!)).toBe(kind('5O'));
  });

  it('an open Kong draws a replacement from the back of the wall', () => {
    const m = game(['7C 147B 258O RGW 99B 1O', '', '777C 147B 258O 369O G', ''], '9O', '3B');
    throwKind(m, '7C');
    expect(types(m, 2)).toEqual(['kong', 'pass', 'pong']);
    applyMove(m, 2, { type: 'kong', kind: kind('7C') });
    expect(m.seats[2].melds[0]).toMatchObject({ type: 'kong', from: 0 });
    expect(kindOf(m.drawn!)).toBe(kind('3B'));
    expect(m.seats[2].hand).toHaveLength(11);
    expect(m.bloom).toBe(true);
  });

  it('a concealed Kong can win on its own replacement', () => {
    const m = game(['777C 123B 456B 78O RR', '', '', ''], '7C', '9O');
    applyMove(m, 0, { type: 'kong', kind: kind('7C') });
    expect(types(m, 0)).toContain('hu');
    applyMove(m, 0, { type: 'hu' });
    const lines = m.result!.score!.lines.map((l) => l.id);
    expect(lines).toEqual(expect.arrayContaining(['self_draw', 'concealed', 'kong', 'kong_bloom']));
  });

  it('an added Kong can be robbed, and falls back to a Pong', () => {
    // Seat 1 Pongs 6C, later draws the fourth; seat 3 waits for exactly that tile.
    const m = game(['6C 147B 28O RGW 99B 1O 1C', '66C 17B 258O 369O RGW', '', '123B 456B 789O 57C 11O'], '9O');
    m.wall.splice(3, 0, ...m.wall.splice(m.wall.findIndex((t) => kindOf(t) === kind('6C')), 1));
    throwKind(m, '6C');
    applyMove(m, 3, { type: 'pass' });
    applyMove(m, 1, { type: 'pong' });
    let guard = 0;
    while (!(m.phase === 'act' && m.turn === 1 && m.drawn !== null && kindOf(m.drawn) === kind('6C')) && guard++ < 200) {
      if (m.phase === 'claim') applyMove(m, pendingSeats(m)[0], { type: 'pass' });
      else applyMove(m, m.turn, { type: 'discard', tile: m.turn === 3 ? m.drawn! : m.drawn ?? m.seats[m.turn].hand[0] });
    }
    applyMove(m, 1, { type: 'kong', kind: kind('6C') });
    expect(m.offer).toMatchObject({ from: 1, robbing: true });
    expect(types(m, 3)).toEqual(['hu', 'pass']);
    applyMove(m, 3, { type: 'hu' });
    expect(m.result).toMatchObject({ winner: 3, loser: 1 });
    expect(m.result!.score!.lines.map((l) => l.id)).toContain('robbed_kong');
    expect(m.seats[1].melds[0]).toMatchObject({ type: 'pong' });
    expect(m.seats[1].melds[0].tiles).toHaveLength(3);
  });

  it('the dealer can win with the first fourteen tiles', () => {
    const m = game(['123B 456B 789C 234O 5O', '', '', ''], '5O');
    applyMove(m, 0, { type: 'hu' });
    expect(m.result!.score!.lines[0].id).toBe('heaven');
    expect(m.dealer).toBe(0); // winning keeps the deal
  });

  it('refuses illegal moves and leaves the table as it was', () => {
    const m = game(['3B 147C 258O RGW 99B 1O', '', '', ''], '9O'), before = JSON.stringify(m);
    const bad: [Seat, Move][] = [[0, { type: 'hu' }], [0, { type: 'pong' }], [0, { type: 'pass' }], [0, { type: 'kong', kind: 0 }], [1, { type: 'discard', tile: m.seats[1].hand[0] }], [0, { type: 'discard', tile: m.seats[1].hand[0] }]];
    for (const [s, mv] of bad) expect(() => applyMove(m, s, mv)).toThrow(/may not/);
    expect(() => startHand(m)).toThrow(/finish this hand/);
    expect(JSON.stringify(m)).toBe(before);
  });
});

describe('coin', () => {
  const READY = '123B 456B 789C 34O RR';
  it('a discarder pays double and alone', () => {
    const m = game(['5O 148C 28B RGW 9C 11O 9B', READY, '', ''], '9O');
    throwKind(m, '5O');
    othersPass(m, 1);
    applyMove(m, 1, { type: 'hu' });
    const pts = m.result!.score!.points;
    expect(m.result!.delta).toEqual([-2 * pts, 2 * pts, 0, 0]);
    expect(m.dealer).toBe(1);
  });

  it('a self-draw is paid by all three', () => {
    const m = game(['148C 28B RGW 9C 11O 9B 7O', READY, '', ''], '9O 2O');
    throwKind(m, '9O');
    while (m.phase === 'claim') applyMove(m, pendingSeats(m)[0], { type: 'pass' });
    applyMove(m, 1, { type: 'hu' });
    const pts = m.result!.score!.points;
    expect(m.result!.delta).toEqual([-pts, 3 * pts, -pts, -pts]);
  });

  it('nobody pays more than they have', () => {
    const m = game(['5O 148C 28B RGW 9C 11O 9B', READY, '', ''], '9O', '', [1, 5, 5, 5]);
    throwKind(m, '5O');
    applyMove(m, 1, { type: 'hu' });
    expect(m.result!.transfers[0].amount).toBe(1);
    expect(m.result!.transfers[0].owed).toBeGreaterThan(1);
    expect(m.seats.map((s) => s.coin)).toEqual([0, 6, 5, 5]);
    expect(canPlayOn(m)).toBe(false);
    expect(() => startHand(m)).toThrow(/cannot cover/);
  });

  it('on an empty wall the unready pay the ready, and nothing is lost', () => {
    let draws = 0;
    for (let seed = 1; seed < 80 && draws < 4; seed++) {
      const m = createMatch({ seed, stake: 2, coin: [50, 60, 70, 80] });
      startHand(m);
      autoplay(m);
      const r = m.result!;
      if (r.type !== 'draw') continue;
      draws++;
      const ready = new Set(r.ready.map((x) => x.seat)), n = ready.size;
      expect(m.wall).toHaveLength(0);
      expect(r.delta).toEqual(SEATS.map((s) => (n === 0 || n === 4 ? 0 : ready.has(s) ? 2 * (4 - n) : -2 * n)));
    }
    expect(draws).toBeGreaterThan(0);
  });

  it('refuses purses and stakes that are not whole coin', () => {
    expect(() => createMatch({ seed: 1, stake: 0.5, coin: [1, 1, 1, 1] })).toThrow();
    expect(() => createMatch({ seed: 1, stake: 1, coin: [1, 1, 1] })).toThrow();
    expect(() => createMatch({ seed: 1, stake: 1, coin: [1, -1, 1, 1] })).toThrow();
  });
});

describe('determinism and fair play', () => {
  it('replays a match move for move from its seed and log', () => {
    const config = { seed: 77, stake: 1, coin: [90, 90, 90, 90] }, m = createMatch(config);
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

  it('build towards a win: they rarely step back, and only a few hands run out of wall', () => {
    const styles = REGULARS.map((n) => styleOf(persona(n).sliders));
    let back = 0, thrown = 0, empty = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const m = createMatch({ seed, stake: 1, coin: [500, 500, 500, 500], dealer: (seed % 4) as Seat });
      startHand(m);
      for (let i = 0; m.phase !== 'over'; i++) {
        const s = pendingSeats(m)[0], v = viewFor(m, s), mv = chooseMove(v, styles[s], { rng: i });
        if (mv.type === 'discard') {
          const all = rankDiscards(v, styles[s]);
          thrown++;
          if (all[0].away > Math.min(...all.map((r) => r.away))) back++;
        }
        applyMove(m, s, mv);
      }
      if (m.result!.type === 'draw') empty++;
    }
    expect(back / thrown).toBeLessThan(0.15);
    expect(empty).toBeLessThan(8);
  });
});

describe('hints', () => {
  it('name the discard, the waiting tiles and what each would pay', () => {
    const m = game(['123B 456B 789C 34O RR', '', '', ''], '9O'), h = hintFor(viewFor(m, 0));
    expect(h).toMatchObject({ away: 0, discard: kind('9O'), readyDiscards: expect.arrayContaining([kind('9O')]) });
    expect(h.waits.map((w) => w.kind)).toEqual(K('25O'));
    expect(h.waits.every((w) => w.left >= 0 && w.left <= 4 && w.fan >= 1)).toBe(true);
    expect(h.text).toMatch(/ready for 2, 5 Circle/);
  });

  it('stay calm on the first throw, when nobody has shown anything', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const m = createMatch({ seed, stake: 1, coin: [9, 9, 9, 9] });
      startHand(m);
      const v = viewFor(m, 0);
      expect(hintFor(v).text).not.toMatch(/safe|Risky/);
      expect(v.hand.every((t) => safetyOf(v, t) === 'safe')).toBe(true);
    }
  });

  it('advise on claims, and never turn down a win', () => {
    const m = game(['5O 148C 28B RGW 9C 11O 9B', '123B 456B 789C 34O RR', '', ''], '9O');
    throwKind(m, '5O');
    expect(claimAdvice(viewFor(m, 1)).move).toEqual({ type: 'hu' });
    expect(winScore(m, 1)!.fan).toBeGreaterThanOrEqual(1);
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
    const t = createTable({ seed: 12, stake: 1, seats: seats().map((p) => ({ ...p, coin: 2000 })) }), beats: Beat[] = [];
    for (let h = 0; h < 60; h++) beats.push(deal(t), ...playOut(t));
    const seen = new Set(beats.flatMap((b) => b.moments.map((m) => m.type)));
    for (const type of ['HandStart', 'Pong', 'Kong', 'Chow', 'DiscardIntoWin', 'SelfDrawWin', 'BigFanWin', 'CloseCall', 'WallLow', 'ExhaustiveDraw', 'QuietTurn'] as const) expect(seen, type).toContain(type);
    const spoken = beats.flatMap((b) => b.lines);
    // Lively, but not a wall of text.
    expect(spoken.length / 60).toBeGreaterThan(5);
    expect(spoken.length / 60).toBeLessThan(40);
    for (const l of spoken) expect(l.text).not.toMatch(/[{}]|undefined|^\s*$/);
    // No line back to back, and no single line wears itself out.
    for (let i = 1; i < spoken.length; i++) expect(spoken[i].text === spoken[i - 1].text && spoken[i].seat === spoken[i - 1].seat).toBe(false);
    expect(new Set(spoken.map((l) => l.text)).size).toBeGreaterThan(120);
    for (const b of beats) for (const m of b.moments) if (m.type === 'BigFanWin') expect(m.fan).toBeGreaterThanOrEqual(BIG_FAN);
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
  const tally = { hands: 0, wins: 0, tables: 0, moves: 0, longest: 0 };
  beforeAll(() => {
    for (let table = 0; tally.hands < 100; table++) {
      const cast = rngShuffle({ rng: table + 1 }, PEOPLE.slice()).slice(0, 4).map((p, i) => ({ ...p, coin: 30 + i * 45 }));
      const t = createTable({ seed: 1000 + table, stake: 1 + (table % 3), seats: cast, dealer: (table % 4) as Seat }), purse = cast.reduce((a, p) => a + p.coin, 0);
      tally.tables++;
      while (tally.hands < 100 && canDeal(t) && t.match.handNo < 12) {
        deal(t);
        const beats = playOut(t), m = t.match, r = m.result!;
        if (m.phase !== 'over' || totalCoinOf(m) !== purse || r.delta.reduce((a, b) => a + b, 0) !== 0 || m.seats.some((s) => s.coin < 0)) throw new Error(`table ${table} hand ${m.handNo} went wrong`);
        // All 120 tiles are still on the table, each exactly once.
        const all = [...m.wall, ...m.seats.flatMap((s) => [...s.hand, ...s.discards, ...s.melds.flatMap((d) => d.tiles)])];
        if (all.length !== TILES || new Set(all).size !== TILES) throw new Error(`table ${table} hand ${m.handNo} lost a tile`);
        if (r.type === 'win') {
          tally.wins++;
          const w = m.seats[r.winner!];
          if (!isWin(countKinds(w.hand), w.melds.length)) throw new Error('that was not a winning hand');
        } else if (m.wall.length > 0) throw new Error('a hand ended with tiles left and no winner');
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
    expect(tally.wins).toBeGreaterThan(75);
    expect(tally.moves / tally.hands).toBeLessThan(90);
    expect(tally.longest).toBeLessThan(200);
  });
});

describe('tiles', () => {
  it('have a name, characters and a crisp face each', () => {
    const faces = Array.from({ length: KINDS }, (_, k) => tileSvg(k));
    expect(new Set(faces).size).toBe(KINDS);
    expect(new Set(Array.from({ length: KINDS }, (_, k) => tileName(k) + tileHanzi(k))).size).toBe(KINDS);
    for (const f of [...faces, tileSvg(null)]) {
      expect(f).toMatch(/^<svg[\s\S]*<\/svg>$/);
      expect(f).not.toMatch(/NaN|undefined|<image|href=/);
    }
    expect(Object.values(CALL_GLYPH)).toEqual(['吃', '碰', '槓', '胡']);
  });

  it('are counted as seen wherever they lie face up', () => {
    const m = game(['3B 147C 258O RGW 99B 1O', '', '33B 147C 258O 369O RG', ''], '9O');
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
  it('covers the whole engine', () => expect(Object.keys(RAW).length).toBeGreaterThanOrEqual(11));
});
