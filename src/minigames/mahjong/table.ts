/**
 * The table: four people, one match, and the talk between them. Drives the villagers' moves and
 * turns what happens into beats a game can show: engine events, notable moments, spoken lines and
 * shifts in how people feel about each other.
 *
 *   const table = createTable({ seed, stake: 1, seats });   // seats[0] may be { human: true }
 *   deal(table);
 *   for (let beat = step(table); beat; beat = step(table)) show(beat);   // null = your move, or over
 *   play(table, { type: 'pong' });
 *
 * Leave every seat to the villagers and they will play on their own while the Inn goes about its
 * evening. The optional `social` port (see social.ts) lets them trade real rumors and hold real grudges.
 */
import { hash32, rngInt, type HasRng } from '../../social/rng';
import type { Sliders, TieDelta, VoiceId } from '../../social/types';
import { chooseMove, styleOf, type PlayStyle } from './ai';
import { BANTER, DUETS, GOOD_NEWS_LEADS, NEEDLED, NEEDLE_LEADS, RUMOR_LEADS, SIGNATURE, type Cue } from './banterLines';
import {
  SEATS, applyMove, canPlayOn, gameOver, createMatch, nextSeat, pendingSeats, readySeats, startHand, viewFor,
  type EngineEvent, type HandResult, type Match, type Move, type Seat, type Transfer,
} from './engine';
import { BIG_FAAN } from './faan';
import { kindOf, tileName, type Kind, type Tile } from './tiles';

export interface Persona {
  name: string;
  /** What people call them across the table. */
  short: string;
  sliders: Sliders;
  voice: VoiceId;
  /** What they bring to the table. */
  coin: number;
  /** Decisions come from play(), and nobody puts words in their mouth. */
  human?: boolean;
}

export type MomentType =
  | 'HandStart' | 'Pong' | 'Kong' | 'Chow' | 'DiscardIntoWin' | 'SelfDrawWin' | 'BigFanWin' | 'CloseCall'
  | 'WallLow' | 'ExhaustiveDraw' | 'QuietTurn' | 'Rumor' | 'Grudge' | 'Broke'
  | 'RobbedKong' | 'NewRound' | 'GameEnd';

/** Something worth a camera nod, a sound or a story. `seat` did it, `other` is who it was done to. */
export interface TableMoment {
  type: MomentType;
  seat: Seat | null;
  other: Seat | null;
  kind?: Kind;
  faan?: number;
}

export interface SpokenLine {
  seat: Seat;
  text: string;
  /** Who it is aimed at, if anyone. */
  to: Seat | null;
  cue: Cue | 'duet' | 'rumor' | 'reply';
  /** The social fact passed on, for rumors. */
  factId?: number;
}

export interface TieShift {
  from: Seat;
  to: Seat;
  delta: TieDelta;
  why: string;
}

export interface Beat {
  /** The seat that acted; null for beats that are only talk. */
  actor: Seat | null;
  move: Move | null;
  events: EngineEvent[];
  moments: TableMoment[];
  lines: SpokenLine[];
  ties: TieShift[];
}

/** A rumor that really changed hands. */
export interface SharedRumor {
  /** The rumor itself, as the speaker would say it, without a lead-in. */
  text: string;
  to: Seat;
  factId: number;
  /** What the listener says back, if they are a villager. */
  reply?: string;
  /** The person it is about is sitting right there, and everyone knows it is true. */
  about?: Seat;
  /** It speaks well of whoever it is about. */
  good?: boolean;
}

/** Everything the table wants from the world. All of it optional: a table plays fine without one. */
export interface MahjongSocialPort {
  /** Let this seat pass on something they know and would share in this company. Null = lips sealed. */
  shareRumor?(speaker: Seat): SharedRumor | null;
  /** Someone's feelings moved. Returns what actually changed. */
  shiftTie?(shift: TieShift): TieDelta;
  /** Coin changed hands. The amounts always balance. */
  settle?(transfers: readonly Transfer[]): void;
  /** The same person has cleaned them out once too often. */
  grudge?(from: Seat, to: Seat, why: string): void;
  /** A hand people will talk about tomorrow. */
  bigWin?(result: HandResult): void;
}

export interface TableConfig {
  seed: number;
  stake: number;
  seats: readonly Persona[];
  social?: MahjongSocialPort;
  /** 0 = silent, 1 = a normal evening, 2 = nobody shuts up. */
  chatter?: number;
  dealer?: Seat;
  /** See MatchConfig.passed: lets somebody new take a stool in the middle of a game. */
  passed?: number;
}

export interface MahjongTable {
  match: Match;
  seats: Persona[];
  styles: PlayStyle[];
  social: MahjongSocialPort;
  chatter: number;
  /** Separate stream for play and talk, so banter can never change how the tiles fall. */
  mind: HasRng;
  tongue: HasRng;
  /** Lines used lately, newest last. */
  said: string[];
  lastSpeaker: Seat | null;
  /** Discards since anyone spoke, and how many are allowed before someone fills the silence. */
  hush: number;
  patience: number;
  /** Per seat, this hand: already gave a tell. */
  told: boolean[];
  wallLowSaid: boolean;
  /** losses[a][b]: hands b has won off a's discards since a last lost patience about it. */
  losses: number[][];
}

export function createTable(config: TableConfig): MahjongTable {
  if (config.seats.length !== 4) throw new Error('mahjong: four seats are needed');
  return {
    match: createMatch({ seed: config.seed, stake: config.stake, coin: config.seats.map((s) => s.coin), dealer: config.dealer, passed: config.passed }),
    seats: config.seats.map((s) => ({ ...s })),
    styles: config.seats.map((s) => styleOf(s.sliders)),
    social: config.social ?? {},
    chatter: config.chatter ?? 1,
    mind: { rng: hash32(config.seed, 0x6d1d) | 0 },
    tongue: { rng: hash32(config.seed, 0x70e9) | 0 },
    said: [],
    lastSpeaker: null,
    hush: 0,
    patience: 5,
    told: [false, false, false, false],
    wallLowSaid: false,
    losses: SEATS.map(() => [0, 0, 0, 0]),
  };
}

const isHuman = (t: MahjongTable, s: Seat): boolean => t.seats[s].human === true;
const villagers = (t: MahjongTable): Seat[] => SEATS.filter((s) => !isHuman(t, s));
const emptyBeat = (actor: Seat | null = null, move: Move | null = null): Beat => ({ actor, move, events: [], moments: [], lines: [], ties: [] });

// ---------------------------------------------------------------- talk

const chance = (t: MahjongTable, percent: number): boolean => rngInt(t.tongue, 100) < percent * t.chatter;

/** Fill the tokens and restore capitals after them. */
function fill(text: string, name: string, kind: Kind | null): string {
  return text.replace(/\{t\}/g, kind === null ? 'tile' : tileName(kind)).replace(/\{n\}/g, name).replace(/(^|[.!?]\s+)([a-z])/g, (_m, a: string, b: string) => a + b.toUpperCase());
}

/** A fresh line for this cue: their own first, their voice's otherwise, nothing heard recently. */
export function lineFor(t: MahjongTable, seat: Seat, cue: Cue): string {
  const p = t.seats[seat], own = SIGNATURE[p.name]?.[cue] ?? [];
  const pool = [...BANTER[cue][p.voice], ...own, ...own];
  const fresh = pool.filter((l) => !t.said.includes(l));
  const pick = fresh.length > 0 ? fresh[rngInt(t.tongue, fresh.length)] : pool[rngInt(t.tongue, pool.length)];
  t.said.push(pick);
  if (t.said.length > 90) t.said.shift();
  return pick;
}

function speak(t: MahjongTable, beat: Beat, seat: Seat, cue: Cue, to: Seat | null, kind: Kind | null = null): void {
  if (isHuman(t, seat) || beat.lines.some((l) => l.seat === seat)) return;
  const raw = lineFor(t, seat, cue);
  beat.lines.push({ seat, to, cue, text: fill(raw, to === null ? 'friend' : t.seats[to].short, kind) });
  heard(t, seat);
}

function heard(t: MahjongTable, seat: Seat): void {
  t.lastSpeaker = seat;
  t.hush = 0;
  t.patience = 5 + rngInt(t.tongue, 5);
}

/** Someone who is not in `not`, and not whoever spoke last if anyone else is there. Sociable people speak up more. */
function someone(t: MahjongTable, not: readonly Seat[] = []): Seat | null {
  const pool: Seat[] = [];
  for (const s of villagers(t)) {
    if (not.includes(s)) continue;
    const { warmth, boldness } = t.seats[s].sliders;
    for (let i = 0; i < Math.max(1, 3 + Math.round((warmth + boldness) / 60)); i++) pool.push(s);
  }
  const others = pool.filter((s) => s !== t.lastSpeaker);
  if (others.length > 0) return others[rngInt(t.tongue, others.length)];
  return pool.length > 0 ? pool[rngInt(t.tongue, pool.length)] : null;
}

function tellRumor(t: MahjongTable, beat: Beat, speaker: Seat): boolean {
  const r = t.social.shareRumor?.(speaker);
  if (!r) return false;
  const pick = (lines: readonly string[]): string => lines[rngInt(t.tongue, lines.length)];
  const lead = pick((r.about !== undefined ? NEEDLE_LEADS : r.good ? GOOD_NEWS_LEADS : RUMOR_LEADS)[t.seats[speaker].voice]);
  beat.moments.push({ type: 'Rumor', seat: speaker, other: r.about ?? r.to });
  beat.lines.push({ seat: speaker, to: r.to, cue: 'rumor', factId: r.factId, text: `${fill(lead, t.seats[r.about ?? r.to].short, null)} ${r.text}` });
  if (r.about !== undefined) {
    if (!isHuman(t, r.about)) beat.lines.push({ seat: r.about, to: speaker, cue: 'reply', text: fill(pick(NEEDLED[t.seats[r.about].voice]), t.seats[speaker].short, null) });
    feel(t, beat, r.about, speaker, { affection: -3 }, 'You had to bring that up');
  } else if (r.reply && !isHuman(t, r.to)) beat.lines.push({ seat: r.to, to: speaker, cue: 'reply', text: r.reply });
  heard(t, speaker);
  return true;
}

/** Somebody fills a silence: a rumor, an exchange, or a remark to nobody in particular. */
function quietTalk(t: MahjongTable, beat: Beat): void {
  const speaker = someone(t);
  if (speaker === null) return;
  beat.moments.push({ type: 'QuietTurn', seat: speaker, other: null });
  const roll = rngInt(t.tongue, 100);
  if (roll < 40 && tellRumor(t, beat, speaker)) return;
  if (roll < 75) {
    const voice = t.seats[speaker].voice;
    const options = DUETS.flatMap((d) => (d.voice !== voice || t.said.includes(d.line) ? [] : villagers(t).filter((s) => s !== speaker && d.replies[t.seats[s].voice]).map((to) => ({ d, to }))));
    if (options.length > 0) {
      const { d, to } = options[rngInt(t.tongue, options.length)];
      t.said.push(d.line);
      beat.lines.push({ seat: speaker, to, cue: 'duet', text: fill(d.line, t.seats[to].short, null) });
      beat.lines.push({ seat: to, to: speaker, cue: 'reply', text: fill(d.replies[t.seats[to].voice]!, t.seats[speaker].short, null) });
      heard(t, to);
      return;
    }
  }
  speak(t, beat, speaker, 'quiet', null);
}

/** The player asks the table for news. Whoever trusts them enough answers with something true to them. */
export function askNews(t: MahjongTable): Beat {
  const beat = emptyBeat(), order = villagers(t), first = rngInt(t.tongue, Math.max(1, order.length));
  for (let i = 0; i < order.length; i++) if (tellRumor(t, beat, order[(first + i) % order.length])) return beat;
  const s = someone(t);
  if (s !== null) speak(t, beat, s, 'noNews', SEATS.find((x) => isHuman(t, x)) ?? null);
  return beat;
}

/** The player is taking an age. */
export function nudge(t: MahjongTable): Beat {
  const beat = emptyBeat(), s = someone(t);
  if (s !== null) speak(t, beat, s, 'waiting', SEATS.find((x) => isHuman(t, x)) ?? null);
  return beat;
}

// ---------------------------------------------------------------- feelings

function feel(t: MahjongTable, beat: Beat, from: Seat, to: Seat, delta: TieDelta, why: string): void {
  if (from === to || isHuman(t, from)) return;
  const shift: TieShift = { from, to, delta, why };
  const applied = t.social.shiftTie ? t.social.shiftTie(shift) : delta;
  if (Object.values(applied).some((d) => d)) beat.ties.push({ ...shift, delta: applied });
}

function feelings(t: MahjongTable, beat: Beat, r: HandResult): void {
  const { winner, loser } = r, big = (r.score?.faan ?? 0) >= BIG_FAAN;
  for (const s of villagers(t)) {
    const { warmth, honor } = t.seats[s].sliders;
    if (winner !== null && s === loser) {
      const sting = (big ? -4 : -2) + (warmth >= 40 ? 1 : 0);
      feel(t, beat, s, winner, honor >= 50 ? { respect: 2 } : { affection: sting, ...(big ? { respect: 2 } : {}) }, big ? 'You cleaned me out' : 'You won off my tile');
      const n = ++t.losses[s][winner];
      if (n >= 3 && warmth < 40) {
        t.losses[s][winner] = 0;
        beat.moments.push({ type: 'Grudge', seat: s, other: winner });
        const why = `${t.seats[winner].name} keeps winning off ${t.seats[s].name} at Mahjong`;
        feel(t, beat, s, winner, { affection: -6 }, 'Three hands you have taken off me');
        t.social.grudge?.(s, winner, why);
      }
    } else if (winner !== null && s === winner) {
      if (loser !== null && warmth > 0) feel(t, beat, s, loser, { affection: 1 }, 'Kind of you to throw it');
    } else if (winner !== null && big) feel(t, beat, s, winner, { respect: 3 }, 'A hand worth seeing');
    else if (warmth > -30) feel(t, beat, s, nextSeat(s, 1 + rngInt(t.tongue, 3)), { affection: 1, trust: 1 }, winner === null ? 'We all lost together' : 'A pleasant evening');
  }
}

// ---------------------------------------------------------------- reacting to what happened

function react(t: MahjongTable, beat: Beat): void {
  const m = t.match;
  for (const e of beat.events) {
    switch (e.type) {
      case 'deal': {
        t.told = [false, false, false, false];
        t.wallLowSaid = false;
        if (e.newRound) beat.moments.push({ type: 'NewRound', seat: e.dealer, other: null });
        beat.moments.push({ type: 'HandStart', seat: e.dealer, other: null });
        const s = someone(t);
        if (s !== null && chance(t, 80)) speak(t, beat, s, 'start', null);
        break;
      }
      case 'chow':
      case 'pong':
        beat.moments.push({ type: e.type === 'pong' ? 'Pong' : 'Chow', seat: e.seat, other: e.from, kind: kindOf(e.tile) });
        if (chance(t, e.type === 'pong' ? 70 : 40)) speak(t, beat, e.seat, e.type, e.from, kindOf(e.tile));
        if (chance(t, e.type === 'pong' ? 40 : 15)) speak(t, beat, e.from, 'taken', e.seat, kindOf(e.tile));
        if (e.type === 'pong' && t.styles[e.from].aggression > 0.65 && t.seats[e.from].sliders.warmth < 20 && rngInt(t.tongue, 3) === 0) feel(t, beat, e.from, e.seat, { affection: -1 }, 'That was going to be my tile');
        break;
      case 'kong':
        beat.moments.push({ type: 'Kong', seat: e.seat, other: e.style === 'open' ? e.from : null, kind: e.meld.kind });
        if (chance(t, 90)) speak(t, beat, e.seat, 'kong', e.style === 'open' ? e.from : null, e.meld.kind);
        break;
      case 'discard':
        t.hush++;
        break;
      case 'draw':
        if (e.wallLeft <= 8 && !t.wallLowSaid) {
          t.wallLowSaid = true;
          beat.moments.push({ type: 'WallLow', seat: null, other: null });
          const s = someone(t);
          if (s !== null && chance(t, 70)) speak(t, beat, s, 'wallLow', null);
        }
        break;
      case 'over':
        handOver(t, beat, e.result);
        break;
    }
  }
  if (m.phase === 'over' || beat.lines.length > 0) return;
  // A tell. Hotheads leak it when they are one tile away; sly players say it when they are not.
  if (beat.move?.type === 'discard' && beat.actor !== null && !t.told[beat.actor] && !isHuman(t, beat.actor)) {
    const s = beat.actor, { cunning, boldness } = t.seats[s].sliders, ready = readySeats(m).some((r) => r.seat === s);
    const leak = ready ? 34 - cunning * 0.35 + boldness * 0.2 : cunning >= 50 && m.turnNo > 16 ? 5 : 0;
    if (leak > 0 && chance(t, leak)) {
      t.told[s] = true;
      speak(t, beat, s, 'tell', null);
    }
  }
  if (beat.lines.length === 0 && t.hush >= t.patience && t.chatter > 0) quietTalk(t, beat);
}

function handOver(t: MahjongTable, beat: Beat, r: HandResult): void {
  const faan = r.score?.faan ?? 0, big = faan >= BIG_FAAN, kind = r.winTile === null ? null : kindOf(r.winTile);
  t.social.settle?.(r.transfers);
  if (r.winner !== null) {
    if (r.score!.lines.some((l) => l.id === 'robbed_kong')) beat.moments.push({ type: 'RobbedKong', seat: r.winner, other: r.loser, kind: kind!, faan });
    if (r.loser !== null) beat.moments.push({ type: 'DiscardIntoWin', seat: r.loser, other: r.winner, kind: kind!, faan });
    else beat.moments.push({ type: 'SelfDrawWin', seat: r.winner, other: null, kind: kind!, faan });
    if (big) {
      beat.moments.push({ type: 'BigFanWin', seat: r.winner, other: r.loser, kind: kind!, faan });
      t.social.bigWin?.(r);
    }
    if (chance(t, 100)) speak(t, beat, r.winner, big ? 'bigWin' : r.loser === null ? 'selfDraw' : 'win', r.loser, kind);
    if (r.loser !== null && chance(t, 90)) speak(t, beat, r.loser, big ? 'dealtInBig' : 'dealtIn', r.winner, kind);
  } else beat.moments.push({ type: 'ExhaustiveDraw', seat: null, other: null });
  for (const { seat } of r.ready) beat.moments.push({ type: 'CloseCall', seat, other: r.winner });
  feelings(t, beat, r);
  const near = r.ready.map((x) => x.seat).filter((s) => !isHuman(t, s) && s !== r.loser);
  if (near.length > 0 && beat.lines.length < 3 && chance(t, 65)) speak(t, beat, near[rngInt(t.tongue, near.length)], 'closeCall', r.winner);
  if (r.winner === null) {
    const s = someone(t, near);
    if (s !== null && chance(t, 100)) speak(t, beat, s, 'drawGame', null);
  } else if (big && beat.lines.length < 3) {
    const s = someone(t, r.loser === null ? [r.winner] : [r.winner, r.loser]);
    if (s !== null && chance(t, 85)) speak(t, beat, s, 'awe', r.winner);
  }
  if (gameOver(t.match)) beat.moments.push({ type: 'GameEnd', seat: null, other: null });
  for (const s of SEATS) if (t.match.seats[s].coin < t.match.stake) {
    beat.moments.push({ type: 'Broke', seat: s, other: null });
    // Being broke trumps whatever else they were going to say.
    if (!isHuman(t, s) && t.chatter > 0) {
      beat.lines = beat.lines.filter((l) => l.seat !== s);
      speak(t, beat, s, 'broke', null);
    }
  }
}

// ---------------------------------------------------------------- playing

export const canDeal = (t: MahjongTable): boolean => (t.match.phase === 'idle' || t.match.phase === 'over') && canPlayOn(t.match);

export function deal(t: MahjongTable, wall?: readonly Tile[]): Beat {
  const beat = emptyBeat();
  beat.events = startHand(t.match, wall);
  react(t, beat);
  return beat;
}

function act(t: MahjongTable, seat: Seat, move: Move): Beat {
  const beat = emptyBeat(seat, move);
  beat.events = applyMove(t.match, seat, move);
  react(t, beat);
  return beat;
}

/** Seat whose human must decide now, or null. Villagers always answer first. */
export function waitingFor(t: MahjongTable): Seat | null {
  const p = pendingSeats(t.match);
  return p.length > 0 && p.every((s) => isHuman(t, s)) ? p[0] : null;
}

/** Let one villager act. Null when it is a human's move or the hand is over. Silent passes are skipped. */
export function step(t: MahjongTable): Beat | null {
  for (;;) {
    const seat = pendingSeats(t.match).find((s) => !isHuman(t, s));
    if (seat === undefined) return null;
    const beat = act(t, seat, chooseMove(viewFor(t.match, seat), t.styles[seat], t.mind));
    if (beat.events.length > 0) return beat;
  }
}

/** A human's move. Throws if the rules forbid it. */
export function play(t: MahjongTable, move: Move): Beat {
  const seat = waitingFor(t);
  if (seat === null) throw new Error('mahjong: it is not your move');
  return act(t, seat, move);
}

/** Play the rest of the hand without a human: for villagers-only tables and tests. */
export function playOut(t: MahjongTable): Beat[] {
  const out: Beat[] = [];
  for (let b = step(t); b; b = step(t)) out.push(b);
  return out;
}
