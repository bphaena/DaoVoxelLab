/**
 * The friend looking over your shoulder. Everything here is worked out from the player's own view,
 * so a hint never reveals a hidden tile.
 */
import { chooseMove, dangerOf, rankDiscards, styleOf } from './ai';
import { scoreHand } from './fan';
import { shanten, waits } from './hand';
import { heldCounts, seenCounts, type Move, type SeatView } from './engine';
import { COPIES, countKinds, kindOf, kindsText, tileName, type Kind } from './tiles';

export interface WaitHint {
  kind: Kind;
  /** Copies not yet seen by the player. */
  left: number;
  /** Fan if someone discards it. */
  fan: number;
}

export interface Hint {
  /** Tiles away from winning: 0 = ready, -1 = this is a win. */
  away: number;
  /** One friendly sentence. */
  text: string;
  /** What completes the hand right now (13 tiles), or after the suggested discard (14 tiles). */
  waits: WaitHint[];
  /** Best discard, when it is the player's turn to throw. */
  discard: Kind | null;
  /** Kinds in hand that leave it ready to win once thrown. */
  readyDiscards: Kind[];
}

function waitHints(v: SeatView, without: Kind | null): WaitHint[] {
  const c = countKinds(v.hand), melds = v.table[v.seat].melds, seen = seenCounts(v), held = heldCounts(v.hand, melds);
  if (without !== null) { c[without]--; held[without]--; }
  return waits(c, melds.length, held).map((kind) => {
    c[kind]++;
    const s = scoreHand(c, melds.map((d) => ({ type: d.type, kind: d.kind, concealed: d.from === null })), { selfDraw: false });
    c[kind]--;
    return { kind, left: COPIES - seen[kind], fan: s?.fan ?? 1 };
  });
}

const awayText = (n: number): string => (n === 1 ? 'one tile from ready' : `${n} tiles from ready`);
const leftText = (w: readonly WaitHint[]): string => {
  const n = w.reduce((a, x) => a + x.left, 0);
  return n === 0 ? 'none left that you can see!' : `${n} left`;
};

/** A calm all-rounder: quick hands, a fair eye for danger. */
const COACH = styleOf({ greed: 0, honor: 0, boldness: 0, warmth: 0, cunning: 60 });

export function hintFor(v: SeatView): Hint {
  const c = countKinds(v.hand), melds = v.table[v.seat].melds.length, away = shanten(c, melds);
  const resting = v.hand.length % 3 === 1;
  if (resting) {
    const w = waitHints(v, null);
    return {
      away, waits: w, discard: null, readyDiscards: [],
      text: w.length > 0 ? `Ready! Waiting for ${kindsText(w.map((x) => x.kind))} (${leftText(w)}).` : away === 0 ? 'Ready in shape only: every tile you need is already in your hand.' : `You are ${awayText(away)}.`,
    };
  }
  if (away === -1 && v.legal.some((m) => m.type === 'hu')) return { away, waits: [], discard: null, readyDiscards: [], text: 'That is a complete hand. Call Hu!' };
  const ranked = rankDiscards(v, COACH), best = ranked[0], min = Math.min(...ranked.map((r) => r.away));
  const w = best.away === 0 ? waitHints(v, best.kind) : [];
  const readyDiscards = min === 0 ? ranked.filter((r) => r.away === 0).map((r) => r.kind) : [];
  const risk = best.danger > 0.45 ? ' Risky, but worth it.' : '';
  const text = w.length > 0
    ? `Throw ${tileName(best.kind)} and you are ready for ${kindsText(w.map((x) => x.kind))} (${leftText(w)}).${risk}`
    : best.away > min ? (Math.min(...ranked.filter((r) => r.away === min).map((r) => r.danger)) > best.danger + 0.12
      ? `Play safe: throw ${tileName(best.kind)}. Someone looks close to winning.`
      : `Throw ${tileName(best.kind)} and build a richer hand.`)
      : `Throw ${tileName(best.kind)}. You are ${awayText(Math.max(1, best.away))}.${risk}`;
  return { away: best.away, waits: w, discard: best.kind, readyDiscards, text };
}

/** Should you take the tile on offer? The move the coach would make, and why. */
export function claimAdvice(v: SeatView): { move: Move; text: string } {
  const move = chooseMove(v, COACH, { rng: 1 }), melds = v.table[v.seat].melds.length;
  if (move.type === 'hu') return { move, text: 'That completes your hand. Take it!' };
  if (move.type === 'pass') return { move, text: 'Let it go: your hand is better off closed.' };
  const c = countKinds(v.hand), kind = kindOf(v.offer!.tile);
  if (move.type === 'chow') for (let i = 0; i < 3; i++) { if (move.low + i !== kind) c[move.low + i]--; }
  else c[kind] -= move.type === 'kong' ? 3 : 2;
  const away = Math.max(0, shanten(c, melds + 1));
  return { move, text: away === 0 ? 'Take it: you will be ready to win.' : `Worth taking: it leaves you ${awayText(away)}.` };
}

export type Safety = 'safe' | 'fair' | 'risky';
/** Traffic light for throwing a tile, from what lies open on the table. */
export function safetyOf(v: SeatView, tile: number): Safety {
  const d = dangerOf(v, kindOf(tile));
  return d < 0.16 ? 'safe' : d < 0.42 ? 'fair' : 'risky';
}
