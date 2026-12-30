/**
 * The rules engine: one match at one table. Pure and headless, like src/sim. A Match is plain data
 * (JSON-safe), every change goes through applyMove(), and the same seed with the same moves always
 * gives the same match.
 *
 *   createMatch -> startHand -> { pendingSeats -> legalMoves -> applyMove } ... until phase 'over'
 *
 * House rules: all 144 tiles are played (no dead wall), bonus tiles are laid out and replaced from the
 * back of the wall, three faan to win, everybody pays the winner and the discarder pays double. An
 * empty wall costs nobody anything. The deal passes only when somebody other than the dealer wins;
 * four rounds of four deals make a game.
 *
 * Coin is a closed loop: a hand only ever moves coin between the four purses, nobody can be charged
 * more than they hold, and applyMove throws if the total ever changes.
 */
import { rngShuffle } from '../../social/rng';
import { MIN_FAAN, priceOf, scoreHand, scoreWaits, type OpenSet, type Score } from './faan';
import { shanten, waits } from './hand';
import { COPIES, TILES, canStartRun, countKinds, isBonus, kindOf, type Counts, type Kind, type Tile, type Wind } from './tiles';

export type Seat = 0 | 1 | 2 | 3;
export const SEATS: readonly Seat[] = [0, 1, 2, 3];
/** Play passes to the next seat number; that player sits on your right. */
export const nextSeat = (s: Seat, by = 1): Seat => ((s + by) % 4) as Seat;
/** Winds in a game, and deals in a round. */
export const ROUNDS = 4;
const GAME = ROUNDS * 4;
/** Turns from `a` round to `b`, 0..3. */
export const seatsAfter = (a: Seat, b: Seat): number => (b - a + 4) % 4;

export interface Meld {
  type: 'chow' | 'pong' | 'kong';
  /** Lowest kind of a chow, the kind of a pong or kong. */
  kind: Kind;
  tiles: Tile[];
  /** Who discarded the claimed tile; null for a Kong made entirely from hand. */
  from: Seat | null;
  /** The claimed tile. */
  claimed: Tile | null;
}

export interface SeatState {
  /** Concealed tiles, sorted. */
  hand: Tile[];
  melds: Meld[];
  /** Flowers and seasons laid out in front of the player. */
  bonus: Tile[];
  /** Discards still lying in front of the player (claimed ones have moved away). */
  discards: Tile[];
  /** Kinds this player has ever thrown, in order, including those someone claimed. */
  thrown: Kind[];
  coin: number;
}

export type Move =
  | { type: 'discard'; tile: Tile }
  | { type: 'chow'; low: Kind }
  | { type: 'pong' }
  | { type: 'kong'; kind: Kind }
  | { type: 'hu' }
  | { type: 'pass' };

export interface Transfer {
  from: Seat;
  to: Seat;
  /** What was actually paid. */
  amount: number;
  /** What the hand was worth. More than `amount` when the payer's purse ran dry. */
  owed: number;
}

export interface HandResult {
  type: 'win' | 'draw';
  winner: Seat | null;
  /** Who gave the tile away and pays double: the discarder, or the player whose Kong was robbed. Null on a self-draw. */
  loser: Seat | null;
  winTile: Tile | null;
  selfDraw: boolean;
  score: Score | null;
  /** Seats one tile away from a hand they could have declared, with what they waited for. */
  ready: { seat: Seat; waits: Kind[] }[];
  transfers: Transfer[];
  /** Net coin per seat. Always sums to zero. */
  delta: number[];
  /** Somebody other than the dealer won, so the deal moves on. */
  dealPasses: boolean;
}

export interface Offer {
  tile: Tile;
  from: Seat;
  /** A Kong that may be robbed. A concealed one gives way to Thirteen Orphans only. */
  robbing: 'added' | 'concealed' | null;
}

export type Phase = 'idle' | 'act' | 'claim' | 'over';

export interface Match {
  seed: number;
  rng: number;
  stake: number;
  /** Coin on the table for the whole match. */
  totalCoin: number;
  handNo: number;
  /** East for this hand. */
  dealer: Seat;
  /** How often the deal has moved on, 0..15. Every four, the round wind changes. */
  passed: number;
  phase: Phase;
  turn: Seat;
  seats: SeatState[];
  /** Tiles still face down. Draws come off the front, replacements off the back. */
  wall: Tile[];
  /** The tile the current player just drew; null right after a claim. */
  drawn: Tile | null;
  /** The drawn tile replaced a Kong or a bonus tile. */
  replacement: boolean;
  /** Kongs the current player has made in a row without discarding. */
  kongRun: number;
  /** The tile everyone may claim: a discard, or a tile being made into a Kong. */
  offer: Offer | null;
  /** Claims asked for, and the answers so far. */
  claims: { seat: Seat; options: Move[]; answer: Move | null }[];
  /** Discards made this hand. */
  turnNo: number;
  result: HandResult | null;
  /** Every accepted move of the match, for replays. */
  log: { hand: number; seat: Seat; move: Move }[];
}

/** What happened, in order. `private` draws must not be shown to other seats. */
export type EngineEvent =
  | { type: 'deal'; handNo: number; dealer: Seat; roundWind: Wind; newRound: boolean }
  /** A flower or season was laid out; its replacement follows. `opening` during the deal. */
  | { type: 'bonus'; seat: Seat; tile: Tile; opening: boolean }
  | { type: 'draw'; seat: Seat; tile: Tile; replacement: boolean; wallLeft: number }
  | { type: 'discard'; seat: Seat; tile: Tile; drawn: boolean }
  | { type: 'chow' | 'pong'; seat: Seat; from: Seat; tile: Tile; meld: Meld }
  | { type: 'kong'; seat: Seat; from: Seat | null; meld: Meld; style: 'open' | 'concealed' | 'added' }
  | { type: 'over'; result: HandResult };

export interface MatchConfig {
  seed: number;
  /** The base unit: what the two bystanders pay for a three-faan hand. */
  stake: number;
  /** What each seat puts on the table, seat 0 first. */
  coin: readonly number[];
  dealer?: Seat;
  /** Pick a game up part way: how often the deal has already moved on, 0..15. */
  passed?: number;
}

const isPurse = (n: number): boolean => Number.isInteger(n) && n >= 0;

export function createMatch(config: MatchConfig): Match {
  if (config.coin.length !== 4 || !config.coin.every(isPurse)) throw new Error('mahjong: four purses of whole coins are needed');
  if (!Number.isInteger(config.stake) || config.stake < 0) throw new Error('mahjong: the stake must be a whole number');
  if (config.passed !== undefined && !(Number.isInteger(config.passed) && config.passed >= 0 && config.passed < GAME)) throw new Error('mahjong: a game has 16 deals');
  return {
    seed: config.seed | 0,
    rng: (config.seed | 0) ^ 0x3a71e5,
    stake: config.stake,
    totalCoin: config.coin.reduce((a, b) => a + b, 0),
    handNo: 0,
    dealer: config.dealer ?? 0,
    passed: config.passed ?? 0,
    phase: 'idle',
    turn: config.dealer ?? 0,
    seats: config.coin.map((coin) => ({ hand: [], melds: [], bonus: [], discards: [], thrown: [], coin })),
    wall: [],
    drawn: null,
    replacement: false,
    kongRun: 0,
    offer: null,
    claims: [],
    turnNo: 0,
    result: null,
    log: [],
  };
}

/** 0 East, 1 South, 2 West, 3 North: the wind of the round being played. */
export const roundWind = (m: Match): Wind => Math.trunc(m.passed / 4) as Wind;
/** The dealer is East, the player on their right South, and so on. */
export const seatWind = (dealer: Seat, seat: Seat): Wind => seatsAfter(dealer, seat) as Wind;
/** All four rounds have been played. */
export const gameOver = (m: Match): boolean => m.phase === 'over' && m.result!.dealPasses && m.passed === GAME - 1;
/** Can another hand be played for coin? Everyone must cover at least the smallest loss. */
export const canPlayOn = (m: Match): boolean => !gameOver(m) && m.seats.every((s) => s.coin >= m.stake);

const byTile = (a: Tile, b: Tile): number => a - b;

/**
 * Shuffle, deal 13 each and a 14th to the dealer, then everyone from the dealer on swaps out their
 * bonus tiles. `wall` stacks the deck for tests and puzzles.
 */
export function startHand(m: Match, wall?: readonly Tile[]): EngineEvent[] {
  if (m.phase === 'act' || m.phase === 'claim') throw new Error('mahjong: finish this hand first');
  if (gameOver(m)) throw new Error('mahjong: the game is over');
  if (!canPlayOn(m)) throw new Error('mahjong: someone cannot cover the stake');
  if (wall && (wall.length !== TILES || new Set(wall).size !== TILES || wall.some((t) => !(t >= 0 && t < TILES)))) throw new Error('mahjong: a stacked wall needs all 144 tiles');
  m.wall = wall ? wall.slice() : rngShuffle(m, Array.from({ length: TILES }, (_, i) => i));
  const moved = m.result?.dealPasses === true;
  if (moved) {
    m.dealer = nextSeat(m.dealer);
    m.passed++;
  }
  m.handNo++;
  for (const s of SEATS) {
    const seat = m.seats[nextSeat(m.dealer, s)];
    seat.hand = m.wall.splice(0, 13);
    seat.melds = [];
    seat.bonus = [];
    seat.discards = [];
    seat.thrown = [];
  }
  m.turn = m.dealer;
  m.offer = null;
  m.claims = [];
  m.turnNo = 0;
  m.result = null;
  const events: EngineEvent[] = [{ type: 'deal', handNo: m.handNo, dealer: m.dealer, roundWind: roundWind(m), newRound: moved && m.passed % 4 === 0 }];
  m.drawn = m.wall.shift()!;
  m.replacement = false;
  m.kongRun = 0;
  m.seats[m.dealer].hand.push(m.drawn);
  for (const s of SEATS) {
    const at = nextSeat(m.dealer, s), seat = m.seats[at];
    for (let i = 0; i < seat.hand.length; i++) while (isBonus(kindOf(seat.hand[i]))) {
      seat.bonus.push(seat.hand[i]);
      events.push({ type: 'bonus', seat: at, tile: seat.hand[i], opening: true });
      const swap = m.wall.pop()!;
      if (seat.hand[i] === m.drawn) m.drawn = swap;
      seat.hand[i] = swap;
    }
    seat.hand.sort(byTile);
  }
  m.phase = 'act';
  events.push({ type: 'draw', seat: m.turn, tile: m.drawn, replacement: false, wallLeft: m.wall.length });
  return events;
}

/** Draw for the player whose turn it is, laying out bonus tiles on the way. An empty wall ends the hand. */
function drawTile(m: Match, events: EngineEvent[], fromBack: boolean): void {
  const seat = m.seats[m.turn];
  let replacement = fromBack, tile = fromBack ? m.wall.pop() : m.wall.shift();
  while (tile !== undefined && isBonus(kindOf(tile))) {
    seat.bonus.push(tile);
    events.push({ type: 'bonus', seat: m.turn, tile, opening: false });
    replacement = true;
    tile = m.wall.pop();
  }
  if (tile === undefined) {
    finish(m, events, null);
    return;
  }
  seat.hand.push(tile);
  seat.hand.sort(byTile);
  m.drawn = tile;
  m.replacement = replacement;
  m.phase = 'act';
  events.push({ type: 'draw', seat: m.turn, tile, replacement, wallLeft: m.wall.length });
}

// ---------------------------------------------------------------- what may be done

export const openSets = (melds: readonly Meld[]): OpenSet[] => melds.map((d) => ({ type: d.type, kind: d.kind, concealed: d.from === null }));

/** Everything a seat owns, on the rack and on the table. */
export function heldCounts(hand: readonly Tile[], melds: readonly Meld[]): Counts {
  const c = countKinds(hand);
  for (const d of melds) for (const t of d.tiles) c[kindOf(t)]++;
  return c;
}

/**
 * What `seat` would score with the tile just drawn or just offered. Null when the hand is not
 * complete. It may only be declared when `legal`: three faan or more.
 */
export function winScore(m: Match, seat: Seat): Score | null {
  const s = m.seats[seat], own = m.phase === 'act', offer = m.offer;
  if (own ? seat !== m.turn || m.drawn === null : !offer || offer.from === seat) return null;
  const tile = own ? m.drawn! : offer!.tile, counts = countKinds(own ? s.hand : [...s.hand, tile]);
  if (shanten(counts, s.melds.length) !== -1) return null;
  return scoreHand(counts, openSets(s.melds), {
    selfDraw: own,
    winKind: kindOf(tile),
    seatWind: seatWind(m.dealer, seat),
    roundWind: roundWind(m),
    bonus: s.bonus.map(kindOf),
    lastTile: m.wall.length === 0,
    replacement: own && m.replacement,
    doubleKong: own && m.replacement && m.kongRun >= 2,
    robbedKong: !own && offer!.robbing !== null,
    heavenly: own && seat === m.dealer && m.turnNo === 0 && s.melds.length === 0,
    earthly: !own && offer!.robbing === null && offer!.from === m.dealer && m.turnNo === 1,
  });
}

function actOptions(m: Match): Move[] {
  const s = m.seats[m.turn], out: Move[] = [];
  if (m.drawn !== null) {
    if (winScore(m, m.turn)?.legal) out.push({ type: 'hu' });
    if (m.wall.length > 0) {
      countKinds(s.hand).forEach((n, kind) => {
        if (n === COPIES || (n > 0 && s.melds.some((d) => d.type === 'pong' && d.kind === kind))) out.push({ type: 'kong', kind });
      });
    }
  }
  for (const tile of s.hand) out.push({ type: 'discard', tile });
  return out;
}

function claimOptions(m: Match, seat: Seat): Move[] {
  const { tile, from, robbing } = m.offer!, out: Move[] = [];
  const score = winScore(m, seat);
  if (score?.legal && (robbing !== 'concealed' || score.reading.orphans)) out.push({ type: 'hu' });
  // The last discard and a Kong being robbed can only be taken to win.
  if (!robbing && m.wall.length > 0) {
    const kind = kindOf(tile), c = countKinds(m.seats[seat].hand);
    if (c[kind] === 3) out.push({ type: 'kong', kind });
    if (c[kind] >= 2) out.push({ type: 'pong' });
    if (seat === nextSeat(from)) {
      for (let low = kind - 2; low <= kind; low++) {
        if (low >= 0 && canStartRun(low) && [0, 1, 2].every((i) => low + i === kind || c[low + i] > 0)) out.push({ type: 'chow', low });
      }
    }
  }
  if (out.length > 0) out.push({ type: 'pass' });
  return out;
}

/** Seats that owe the table a decision right now. */
export function pendingSeats(m: Match): Seat[] {
  if (m.phase === 'act') return [m.turn];
  if (m.phase === 'claim') return m.claims.filter((c) => c.answer === null).map((c) => c.seat);
  return [];
}

export function legalMoves(m: Match, seat: Seat): Move[] {
  if (m.phase === 'act') return seat === m.turn ? actOptions(m) : [];
  if (m.phase === 'claim') return m.claims.find((c) => c.seat === seat && c.answer === null)?.options.slice() ?? [];
  return [];
}

export const sameMove = (a: Move, b: Move): boolean =>
  a.type === b.type
  && (a.type !== 'discard' || a.tile === (b as { tile: Tile }).tile)
  && (a.type !== 'chow' || a.low === (b as { low: Kind }).low)
  && (a.type !== 'kong' || a.kind === (b as { kind: Kind }).kind);

// ---------------------------------------------------------------- doing it

export function applyMove(m: Match, seat: Seat, move: Move): EngineEvent[] {
  if (!legalMoves(m, seat).some((o) => sameMove(o, move))) throw new Error(`mahjong: seat ${seat} may not ${move.type} now`);
  const events: EngineEvent[] = [];
  if (m.phase === 'claim') {
    m.claims.find((c) => c.seat === seat)!.answer = { ...move };
    m.log.push({ hand: m.handNo, seat, move: { ...move } });
    settleClaims(m, events);
  } else {
    const won = move.type === 'hu' ? winScore(m, seat) : null;
    m.log.push({ hand: m.handNo, seat, move: { ...move } });
    if (won) finish(m, events, { winner: seat, loser: null, tile: m.drawn!, score: won });
    else if (move.type === 'kong') ownKong(m, events, move.kind);
    else if (move.type === 'discard') discard(m, events, move.tile);
  }
  if (totalCoinOf(m) !== m.totalCoin) throw new Error(`mahjong: coin leaked, ${m.totalCoin} became ${totalCoinOf(m)}`);
  return events;
}

export const totalCoinOf = (m: Match): number => m.seats.reduce((a, s) => a + s.coin, 0);

function takeFromHand(s: SeatState, kind: Kind, n: number): Tile[] {
  const got = s.hand.filter((t) => kindOf(t) === kind).slice(0, n);
  if (got.length !== n) throw new Error('mahjong: those tiles are not in the hand');
  s.hand = s.hand.filter((t) => !got.includes(t));
  return got;
}

function discard(m: Match, events: EngineEvent[], tile: Tile): void {
  const s = m.seats[m.turn], drawn = tile === m.drawn;
  s.hand = s.hand.filter((t) => t !== tile);
  s.discards.push(tile);
  s.thrown.push(kindOf(tile));
  m.drawn = null;
  m.kongRun = 0;
  m.turnNo++;
  events.push({ type: 'discard', seat: m.turn, tile, drawn });
  offerTile(m, events, tile, null);
}

/** Put a tile up for grabs, or carry on if nobody can use it. */
function offerTile(m: Match, events: EngineEvent[], tile: Tile, robbing: Offer['robbing']): void {
  m.offer = { tile, from: m.turn, robbing };
  m.phase = 'claim';
  m.claims = [];
  for (let i = 1; i < 4; i++) {
    const seat = nextSeat(m.turn, i), options = claimOptions(m, seat);
    if (options.length > 0) m.claims.push({ seat, options, answer: null });
  }
  if (m.claims.length === 0) nobodyClaims(m, events);
}

/** Hu beats Pong and Kong, which beat Chow. Between two Hu, the next player in turn order wins. */
function rank(m: Match, seat: Seat, move: Move): number {
  if (move.type === 'hu') return 10 - seatsAfter(m.offer!.from, seat);
  return move.type === 'pong' || move.type === 'kong' ? 2 : move.type === 'chow' ? 1 : 0;
}

/** Resolve as soon as no missing answer could change the outcome, so nobody waits for nothing. */
function settleClaims(m: Match, events: EngineEvent[]): void {
  let best: { seat: Seat; move: Move } | null = null, bestRank = 0, open = 0;
  for (const c of m.claims) {
    if (c.answer) {
      const r = rank(m, c.seat, c.answer);
      if (r > bestRank) { bestRank = r; best = { seat: c.seat, move: c.answer }; }
    } else open = Math.max(open, ...c.options.map((o) => rank(m, c.seat, o)));
  }
  if (open > bestRank) return;
  if (!best) nobodyClaims(m, events);
  else claim(m, events, best.seat, best.move);
}

function nobodyClaims(m: Match, events: EngineEvent[]): void {
  const robbing = m.offer!.robbing;
  m.offer = null;
  m.claims = [];
  if (robbing) drawTile(m, events, true); // the Kong stands, and its tile is replaced
  else {
    m.turn = nextSeat(m.turn);
    drawTile(m, events, false);
  }
}

function claim(m: Match, events: EngineEvent[], seat: Seat, move: Move): void {
  const { tile, from, robbing } = m.offer!, s = m.seats[seat], kind = kindOf(tile);
  if (move.type === 'hu') {
    const score = winScore(m, seat)!;
    if (robbing) {
      const robbed = m.seats[from], d = robbed.melds.find((x) => x.type === 'kong' && x.tiles.includes(tile))!;
      d.tiles = d.tiles.filter((t) => t !== tile);
      if (robbing === 'added') d.type = 'pong'; // it falls back to the Pong it was
      else {
        robbed.melds = robbed.melds.filter((x) => x !== d);
        robbed.hand = [...robbed.hand, ...d.tiles].sort(byTile);
      }
    } else m.seats[from].discards.pop();
    s.hand.push(tile);
    s.hand.sort(byTile);
    finish(m, events, { winner: seat, loser: from, tile, score });
    return;
  }
  m.seats[from].discards.pop();
  m.offer = null;
  m.claims = [];
  m.turn = seat;
  m.drawn = null;
  m.kongRun = move.type === 'kong' ? 1 : 0;
  if (move.type === 'chow') {
    const own = [0, 1, 2].filter((i) => move.low + i !== kind).flatMap((i) => takeFromHand(s, move.low + i, 1));
    const meld: Meld = { type: 'chow', kind: move.low, tiles: [...own, tile].sort(byTile), from, claimed: tile };
    s.melds.push(meld);
    m.phase = 'act';
    events.push({ type: 'chow', seat, from, tile, meld });
  } else if (move.type === 'pong') {
    const meld: Meld = { type: 'pong', kind, tiles: [...takeFromHand(s, kind, 2), tile], from, claimed: tile };
    s.melds.push(meld);
    m.phase = 'act';
    events.push({ type: 'pong', seat, from, tile, meld });
  } else {
    const meld: Meld = { type: 'kong', kind, tiles: [...takeFromHand(s, kind, 3), tile], from, claimed: tile };
    s.melds.push(meld);
    events.push({ type: 'kong', seat, from, meld, style: 'open' });
    drawTile(m, events, true);
  }
}

function ownKong(m: Match, events: EngineEvent[], kind: Kind): void {
  const s = m.seats[m.turn], pong = s.melds.find((d) => d.type === 'pong' && d.kind === kind);
  m.drawn = null;
  m.kongRun++;
  if (!pong) {
    const meld: Meld = { type: 'kong', kind, tiles: takeFromHand(s, kind, 4), from: null, claimed: null };
    s.melds.push(meld);
    events.push({ type: 'kong', seat: m.turn, from: null, meld, style: 'concealed' });
    offerTile(m, events, meld.tiles[0], 'concealed');
    return;
  }
  const [tile] = takeFromHand(s, kind, 1);
  pong.type = 'kong';
  pong.tiles.push(tile);
  events.push({ type: 'kong', seat: m.turn, from: pong.from, meld: pong, style: 'added' });
  offerTile(m, events, tile, 'added');
}

// ---------------------------------------------------------------- the end of a hand

/** Move coin between two purses. The payer never goes below zero. */
function pay(m: Match, from: Seat, to: Seat, owed: number, out: Transfer[]): void {
  const amount = Math.min(owed, m.seats[from].coin);
  m.seats[from].coin -= amount;
  m.seats[to].coin += amount;
  if (owed > 0) out.push({ from, to, amount, owed });
}

/** Seats one tile away from a hand worth declaring, counting the faan for drawing it themselves. */
export function readySeats(m: Match): { seat: Seat; waits: Kind[] }[] {
  const out: { seat: Seat; waits: Kind[] }[] = [];
  for (const seat of SEATS) {
    const s = m.seats[seat];
    if (s.hand.length % 3 !== 1) continue;
    const c = countKinds(s.hand), w = waits(c, s.melds.length, heldCounts(s.hand, s.melds));
    if (w.length === 0) continue;
    const good = scoreWaits(c, openSets(s.melds), w, { seatWind: seatWind(m.dealer, seat), roundWind: roundWind(m), bonus: s.bonus.map(kindOf) }).filter((x) => x.onDraw >= MIN_FAAN);
    if (good.length > 0) out.push({ seat, waits: good.map((x) => x.kind) });
  }
  return out;
}

function finish(m: Match, events: EngineEvent[], win: { winner: Seat; loser: Seat | null; tile: Tile; score: Score } | null): void {
  const before = m.seats.map((s) => s.coin), transfers: Transfer[] = [];
  const ready = readySeats(m).filter((r) => r.seat !== win?.winner);
  if (win) {
    const price = priceOf(win.score.faan, win.loser === null);
    for (let i = 1; i < 4; i++) {
      const from = nextSeat(win.winner, i);
      pay(m, from, win.winner, (from === win.loser ? price.discarder : price.others) * m.stake, transfers);
    }
    // Whoever gave the tile away is named first.
    transfers.sort((a, b) => Number(b.from === win.loser) - Number(a.from === win.loser));
  }
  const result: HandResult = {
    type: win ? 'win' : 'draw',
    winner: win?.winner ?? null,
    loser: win?.loser ?? null,
    winTile: win?.tile ?? null,
    selfDraw: win !== null && win.loser === null,
    score: win?.score ?? null,
    ready,
    transfers,
    delta: m.seats.map((s, i) => s.coin - before[i]),
    dealPasses: win !== null && win.winner !== m.dealer,
  };
  m.phase = 'over';
  m.offer = null;
  m.claims = [];
  m.result = result;
  events.push({ type: 'over', result });
}

/** Play a recorded match again from its config. Gives an identical Match. */
export function replay(config: MatchConfig, log: Match['log']): Match {
  const m = createMatch(config);
  for (const { hand, seat, move } of log) {
    while (m.handNo < hand) startHand(m);
    applyMove(m, seat, move);
  }
  return m;
}

// ---------------------------------------------------------------- what one player can see

/** Everything seat `seat` may know, and nothing else. The villagers decide from this alone. */
export interface SeatView {
  seat: Seat;
  phase: Phase;
  turn: Seat;
  dealer: Seat;
  roundWind: Wind;
  stake: number;
  hand: Tile[];
  drawn: Tile | null;
  offer: Offer | null;
  legal: Move[];
  /** What the hand scores with the tile just drawn or offered, when that completes it. See winScore(). */
  score: Score | null;
  wallLeft: number;
  turnNo: number;
  /** The open side of all four seats. */
  table: { handSize: number; wind: Wind; melds: Meld[]; bonus: Tile[]; discards: Tile[]; thrown: Kind[]; coin: number }[];
}

export function viewFor(m: Match, seat: Seat): SeatView {
  const s = m.seats[seat];
  return {
    seat, phase: m.phase, turn: m.turn, dealer: m.dealer, roundWind: roundWind(m), stake: m.stake,
    hand: s.hand.slice(),
    drawn: m.turn === seat ? m.drawn : null,
    offer: m.offer ? { ...m.offer } : null,
    legal: legalMoves(m, seat),
    score: winScore(m, seat),
    wallLeft: m.wall.length,
    turnNo: m.turnNo,
    table: m.seats.map((x, i) => ({
      handSize: x.hand.length,
      wind: seatWind(m.dealer, i as Seat),
      melds: x.melds.map((d) => ({ ...d, tiles: d.tiles.slice() })),
      bonus: x.bonus.slice(),
      discards: x.discards.slice(),
      thrown: x.thrown.slice(),
      coin: x.coin,
    })),
  };
}

/** Copies of each kind this player can see: their own tiles, every meld, every discard. */
export function seenCounts(v: SeatView): Counts {
  const c = countKinds(v.hand);
  for (const p of v.table) {
    for (const d of p.melds) for (const t of d.tiles) c[kindOf(t)]++;
    for (const t of p.discards) c[kindOf(t)]++;
  }
  return c;
}
