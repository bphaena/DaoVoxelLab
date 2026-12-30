/**
 * The rules engine: one match at one table. Pure and headless, like src/sim. A Match is plain data
 * (JSON-safe), every change goes through applyMove(), and the same seed with the same moves always
 * gives the same match.
 *
 *   createMatch -> startHand -> { pendingSeats -> legalMoves -> applyMove } ... until phase 'over'
 *
 * Coin is a closed loop: a hand only ever moves coin between the four purses, nobody can be charged
 * more than they hold, and applyMove throws if the total ever changes.
 */
import { rngShuffle } from '../../social/rng';
import { scoreHand, type OpenSet, type Score } from './fan';
import { shanten, waits } from './hand';
import { COPIES, TILES, canStartRun, countKinds, isDragon, kindOf, type Counts, type Kind, type Tile } from './tiles';

export type Seat = 0 | 1 | 2 | 3;
export const SEATS: readonly Seat[] = [0, 1, 2, 3];
/** Play passes to the next seat number; that player sits on your right. */
export const nextSeat = (s: Seat, by = 1): Seat => ((s + by) % 4) as Seat;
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
  /** Who paid for it all: the discarder or the robbed Kong. Null on a self-draw. */
  loser: Seat | null;
  winTile: Tile | null;
  selfDraw: boolean;
  score: Score | null;
  /** Seats one tile away when the hand ended, with what they waited for. */
  ready: { seat: Seat; waits: Kind[] }[];
  transfers: Transfer[];
  /** Net coin per seat. Always sums to zero. */
  delta: number[];
}

export type Phase = 'idle' | 'act' | 'claim' | 'over';

export interface Match {
  seed: number;
  rng: number;
  stake: number;
  /** Coin on the table for the whole match. */
  totalCoin: number;
  handNo: number;
  dealer: Seat;
  phase: Phase;
  turn: Seat;
  seats: SeatState[];
  /** Tiles still face down. Draws come off the front, Kong replacements off the back. */
  wall: Tile[];
  /** The tile the current player just drew; null right after a claim. */
  drawn: Tile | null;
  /** The drawn tile replaced a Kong. */
  bloom: boolean;
  /** The tile everyone may claim: a discard, or the tile being added to a Pong. */
  offer: { tile: Tile; from: Seat; robbing: boolean } | null;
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
  | { type: 'deal'; handNo: number; dealer: Seat }
  | { type: 'draw'; seat: Seat; tile: Tile; replacement: boolean; wallLeft: number }
  | { type: 'discard'; seat: Seat; tile: Tile; drawn: boolean }
  | { type: 'chow' | 'pong'; seat: Seat; from: Seat; tile: Tile; meld: Meld }
  | { type: 'kong'; seat: Seat; from: Seat | null; meld: Meld; style: 'open' | 'concealed' | 'added' }
  | { type: 'over'; result: HandResult };

export interface MatchConfig {
  seed: number;
  /** Coin per point. */
  stake: number;
  /** What each seat puts on the table, seat 0 first. */
  coin: readonly number[];
  dealer?: Seat;
}

const isPurse = (n: number): boolean => Number.isInteger(n) && n >= 0;

export function createMatch(config: MatchConfig): Match {
  if (config.coin.length !== 4 || !config.coin.every(isPurse)) throw new Error('mahjong: four purses of whole coins are needed');
  if (!Number.isInteger(config.stake) || config.stake < 0) throw new Error('mahjong: the stake must be a whole number');
  return {
    seed: config.seed | 0,
    rng: (config.seed | 0) ^ 0x3a71e5,
    stake: config.stake,
    totalCoin: config.coin.reduce((a, b) => a + b, 0),
    handNo: 0,
    dealer: config.dealer ?? 0,
    phase: 'idle',
    turn: config.dealer ?? 0,
    seats: config.coin.map((coin) => ({ hand: [], melds: [], discards: [], thrown: [], coin })),
    wall: [],
    drawn: null,
    bloom: false,
    offer: null,
    claims: [],
    turnNo: 0,
    result: null,
    log: [],
  };
}

/** Can another hand be played for coin? Everyone must cover at least the smallest loss. */
export const canPlayOn = (m: Match): boolean => m.seats.every((s) => s.coin >= m.stake);

const byTile = (a: Tile, b: Tile): number => a - b;

/** Shuffle, deal 13 each, and let the dealer draw. `wall` stacks the deck for tests and puzzles. */
export function startHand(m: Match, wall?: readonly Tile[]): EngineEvent[] {
  if (m.phase === 'act' || m.phase === 'claim') throw new Error('mahjong: finish this hand first');
  if (!canPlayOn(m)) throw new Error('mahjong: someone cannot cover the stake');
  if (wall && (wall.length !== TILES || new Set(wall).size !== TILES || wall.some((t) => !(t >= 0 && t < TILES)))) throw new Error('mahjong: a stacked wall needs all 120 tiles');
  m.wall = wall ? wall.slice() : rngShuffle(m, Array.from({ length: TILES }, (_, i) => i));
  m.handNo++;
  for (const s of SEATS) {
    const seat = m.seats[nextSeat(m.dealer, s)];
    seat.hand = m.wall.splice(0, 13).sort(byTile);
    seat.melds = [];
    seat.discards = [];
    seat.thrown = [];
  }
  m.turn = m.dealer;
  m.offer = null;
  m.claims = [];
  m.turnNo = 0;
  m.result = null;
  const events: EngineEvent[] = [{ type: 'deal', handNo: m.handNo, dealer: m.dealer }];
  drawTile(m, events, false);
  return events;
}

function drawTile(m: Match, events: EngineEvent[], replacement: boolean): void {
  const tile = replacement ? m.wall.pop() : m.wall.shift();
  if (tile === undefined) {
    finish(m, events, null);
    return;
  }
  const seat = m.seats[m.turn];
  seat.hand.push(tile);
  seat.hand.sort(byTile);
  m.drawn = tile;
  m.bloom = replacement;
  m.phase = 'act';
  events.push({ type: 'draw', seat: m.turn, tile, replacement, wallLeft: m.wall.length });
}

// ---------------------------------------------------------------- what may be done

const openSets = (melds: readonly Meld[]): OpenSet[] => melds.map((d) => ({ type: d.type, kind: d.kind, concealed: d.from === null }));

/** Everything a seat owns, on the rack and on the table. */
export function heldCounts(hand: readonly Tile[], melds: readonly Meld[]): Counts {
  const c = countKinds(hand);
  for (const d of melds) for (const t of d.tiles) c[kindOf(t)]++;
  return c;
}

/** What `seat` would score by calling Hu right now, or null when the hand is not complete. */
export function winScore(m: Match, seat: Seat): Score | null {
  const s = m.seats[seat], own = m.phase === 'act';
  const tiles = own ? s.hand : m.offer ? [...s.hand, m.offer.tile] : [];
  const counts = countKinds(tiles);
  if (shanten(counts, s.melds.length) !== -1) return null;
  return scoreHand(counts, openSets(s.melds), {
    selfDraw: own,
    lastTile: m.wall.length === 0,
    kongBloom: own && m.bloom,
    robbedKong: !own && m.offer!.robbing,
    heaven: own && seat === m.dealer && m.turnNo === 0 && s.melds.length === 0 && m.log[m.log.length - 1]?.hand !== m.handNo,
  });
}

function actOptions(m: Match): Move[] {
  const s = m.seats[m.turn], out: Move[] = [];
  if (m.drawn !== null) {
    if (winScore(m, m.turn)) out.push({ type: 'hu' });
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
  if (winScore(m, seat)) out.push({ type: 'hu' });
  // The last discard and a Kong being robbed can only be taken to win.
  if (!robbing && m.wall.length > 0) {
    const kind = kindOf(tile), c = countKinds(m.seats[seat].hand);
    if (c[kind] === 3) out.push({ type: 'kong', kind });
    if (c[kind] >= 2) out.push({ type: 'pong' });
    if (seat === nextSeat(from) && !isDragon(kind)) {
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
  m.bloom = false;
  m.turnNo++;
  events.push({ type: 'discard', seat: m.turn, tile, drawn });
  offerTile(m, events, tile, false);
}

/** Put a tile up for grabs, or carry on if nobody can use it. */
function offerTile(m: Match, events: EngineEvent[], tile: Tile, robbing: boolean): void {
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
  if (robbing) drawTile(m, events, true); // the Kong stands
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
      // The robbed Kong falls back to the Pong it was.
      const d = m.seats[from].melds.find((x) => x.type === 'kong' && x.tiles.includes(tile))!;
      d.type = 'pong';
      d.tiles = d.tiles.filter((t) => t !== tile);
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
  m.bloom = false;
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
  if (!pong) {
    const meld: Meld = { type: 'kong', kind, tiles: takeFromHand(s, kind, 4), from: null, claimed: null };
    s.melds.push(meld);
    events.push({ type: 'kong', seat: m.turn, from: null, meld, style: 'concealed' });
    drawTile(m, events, true);
    return;
  }
  const [tile] = takeFromHand(s, kind, 1);
  pong.type = 'kong';
  pong.tiles.push(tile);
  events.push({ type: 'kong', seat: m.turn, from: pong.from, meld: pong, style: 'added' });
  offerTile(m, events, tile, true);
}

// ---------------------------------------------------------------- the end of a hand

/** Move coin between two purses. The payer never goes below zero. */
function pay(m: Match, from: Seat, to: Seat, owed: number, out: Transfer[]): void {
  const amount = Math.min(owed, m.seats[from].coin);
  m.seats[from].coin -= amount;
  m.seats[to].coin += amount;
  if (owed > 0) out.push({ from, to, amount, owed });
}

export function readySeats(m: Match): { seat: Seat; waits: Kind[] }[] {
  const out: { seat: Seat; waits: Kind[] }[] = [];
  for (const seat of SEATS) {
    const s = m.seats[seat];
    if (s.hand.length % 3 !== 1) continue;
    const w = waits(countKinds(s.hand), s.melds.length, heldCounts(s.hand, s.melds));
    if (w.length > 0) out.push({ seat, waits: w });
  }
  return out;
}

function finish(m: Match, events: EngineEvent[], win: { winner: Seat; loser: Seat | null; tile: Tile; score: Score } | null): void {
  const before = m.seats.map((s) => s.coin), transfers: Transfer[] = [];
  const ready = readySeats(m).filter((r) => r.seat !== win?.winner);
  if (win) {
    const price = win.score.points * m.stake;
    // The one who threw it pays double and alone; a self-draw is paid by all three.
    if (win.loser !== null) pay(m, win.loser, win.winner, price * 2, transfers);
    else for (let i = 1; i < 4; i++) pay(m, nextSeat(win.winner, i), win.winner, price, transfers);
  } else {
    // An empty wall: whoever is not one tile away pays a stake to each player who is.
    const isReady = (s: Seat): boolean => ready.some((r) => r.seat === s);
    for (const from of SEATS) if (!isReady(from)) for (const r of ready) pay(m, from, r.seat, m.stake, transfers);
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
  };
  m.phase = 'over';
  m.offer = null;
  m.claims = [];
  m.result = result;
  // The dealer keeps the deal by winning; otherwise it moves on.
  if (win?.winner !== m.dealer) m.dealer = nextSeat(m.dealer);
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
  stake: number;
  hand: Tile[];
  drawn: Tile | null;
  offer: { tile: Tile; from: Seat; robbing: boolean } | null;
  legal: Move[];
  wallLeft: number;
  turnNo: number;
  /** The open side of all four seats. */
  table: { handSize: number; melds: Meld[]; discards: Tile[]; thrown: Kind[]; coin: number }[];
}

export function viewFor(m: Match, seat: Seat): SeatView {
  const s = m.seats[seat];
  return {
    seat, phase: m.phase, turn: m.turn, dealer: m.dealer, stake: m.stake,
    hand: s.hand.slice(),
    drawn: m.turn === seat ? m.drawn : null,
    offer: m.offer ? { ...m.offer } : null,
    legal: legalMoves(m, seat),
    wallLeft: m.wall.length,
    turnNo: m.turnNo,
    table: m.seats.map((x) => ({
      handSize: x.hand.length,
      melds: x.melds.map((d) => ({ ...d, tiles: d.tiles.slice() })),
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
