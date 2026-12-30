/**
 * The friend looking over your shoulder. Everything here is worked out from the player's own view,
 * so a hint never reveals a hidden tile. The main thing a newcomer trips over is the three-faan
 * minimum, so every hint says what the hand is worth, or what it could become.
 */
import { chooseMove, dangerOf, rankDiscards, styleOf, tasteOf } from './ai';
import { MIN_FAAN, faanRule, scoreWaits, type FaanId, type WaitScore } from './faan';
import { shanten, waits } from './hand';
import { heldCounts, openSets, seenCounts, type Meld, type Move, type SeatView } from './engine';
import { bestPlan, handContext, type Plan } from './plans';
import { countKinds, kindOf, kindsText, suitName, tileName, type Counts, type Kind } from './tiles';

export type WaitHint = WaitScore;

export interface Hint {
  /** Tiles away from a complete shape: 0 = ready, -1 = complete. */
  away: number;
  /** One friendly sentence. */
  text: string;
  /** What to aim for, and what it would be worth. Empty when the hand is ready or complete. */
  goal: string;
  /** What completes the hand right now (13 tiles), or after the suggested discard (14 tiles). */
  waits: WaitHint[];
  /** Best discard, when it is the player's turn to throw. */
  discard: Kind | null;
  /** Kinds in hand that leave it ready to win once thrown. */
  readyDiscards: Kind[];
}

/** A calm all-rounder: quick hands, a fair eye for danger. */
const COACH = styleOf({ greed: -40, honor: 0, boldness: 0, warmth: 0, cunning: 60 });

/** Waits of the hand, or of the hand without one tile. Waits worth under three faan are included, marked by their faan. */
function waitHints(v: SeatView, without: Kind | null): WaitHint[] {
  const c = countKinds(v.hand), melds = v.table[v.seat].melds, held = heldCounts(v.hand, melds);
  if (without !== null) { c[without]--; held[without]--; }
  return scoreWaits(c, openSets(melds), waits(c, melds.length, held), handContext(v), seenCounts(v));
}

const tilesText = (n: number): string => (n === 1 ? 'one tile from ready' : `${n} tiles from ready`);
const leftText = (w: readonly WaitHint[]): string => {
  const n = w.reduce((a, x) => a + x.left, 0);
  return n === 0 ? 'none left that you can see!' : `${n} left`;
};

/** "Mixed One Suit in Dots + Dragon Triplet, about 5 faan". */
export function goalText(p: Plan): string {
  if (p.ids.length === 0 || p.onDraw < MIN_FAAN) return '';
  const count = new Map<FaanId, number>();
  for (const id of p.ids) count.set(id, (count.get(id) ?? 0) + 1);
  const names = [...count].map(([id, n]) => `${faanRule(id).name}${(id === 'mixed_one_suit' || id === 'all_one_suit') && p.suit !== null ? ` in ${suitName(p.suit)}` : ''}${n > 1 ? ` ×${n}` : ''}`);
  const least = p.onDiscard < MIN_FAAN ? `${p.onDiscard} faan, so you must draw the last tile yourself` : `about ${Math.min(10, p.onDiscard)} faan`;
  return `${names.join(' + ')}: ${least}`;
}

function goalOf(v: SeatView, c: Counts, melds: readonly Meld[]): Plan {
  return bestPlan(c, melds, seenCounts(v), handContext(v), tasteOf(COACH)).plan;
}

/** What a ready hand is really waiting for, once the three-faan minimum is applied. */
function readyText(w: readonly WaitHint[]): string {
  const any = w.filter((x) => x.onDiscard >= MIN_FAAN), own = w.filter((x) => x.onDiscard < MIN_FAAN && x.onDraw >= MIN_FAAN);
  const list = (x: readonly WaitHint[]): string => kindsText(x.map((y) => y.kind));
  if (any.length > 0) return `ready for ${list(any)} (${leftText(any)})${own.length > 0 ? `, or ${list(own)} if you draw it yourself` : ''}`;
  if (own.length > 0) return `ready, but only for ${list(own)} drawn yourself (${leftText(own)}): on a discard it is under ${MIN_FAAN} faan`;
  return '';
}

export function hintFor(v: SeatView): Hint {
  const c = countKinds(v.hand), melds = v.table[v.seat].melds, away = shanten(c, melds.length);
  if (v.hand.length % 3 === 1) {
    const w = waitHints(v, null), ready = readyText(w), plan = goalOf(v, c, melds), goal = goalText(plan);
    const short = w.length > 0 ? `Complete with ${kindsText(w.map((x) => x.kind))}, but that is under ${MIN_FAAN} faan. Keep building.` : '';
    return {
      away, waits: w, discard: null, readyDiscards: [], goal: ready ? '' : goal,
      text: ready ? `You are ${ready}.` : short || (away === 0 ? 'Ready in shape only: every tile you need is already in your hand.' : `You are ${tilesText(Math.max(1, plan.away))}.`),
    };
  }
  if (v.legal.some((m) => m.type === 'hu')) return { away, waits: [], discard: null, readyDiscards: [], goal: '', text: `That is a winning hand, ${v.score!.faan} faan. Call Hu!` };
  const ranked = rankDiscards(v, COACH), best = ranked[0];
  c[best.kind]--;
  const plan = goalOf(v, c, melds), goal = goalText(plan);
  c[best.kind]++;
  const w = best.away === 0 ? waitHints(v, best.kind) : [], ready = readyText(w);
  const readyDiscards = ranked.filter((r) => r.away === 0 && readyText(waitHints(v, r.kind)) !== '').map((r) => r.kind);
  const risk = best.danger > 0.45 ? ' Risky, but worth it.' : '';
  const under = v.score && !v.score.legal ? `Complete, but only ${v.score.faan} faan and you need ${MIN_FAAN}. ` : '';
  const text = ready ? `Throw ${tileName(best.kind)} and you are ${ready}.${risk}`
    : readyDiscards.length > 0 ? `Throw ${tileName(best.kind)} and build a richer hand.${risk}`
      : `Throw ${tileName(best.kind)}. You are ${tilesText(Math.max(1, plan.away))}.${risk}`;
  return { away: best.away, waits: w, discard: best.kind, readyDiscards, goal: ready ? '' : goal, text: under + text };
}

/** Should you take the tile on offer? The move the coach would make, and why. */
export function claimAdvice(v: SeatView): { move: Move; text: string } {
  const move = chooseMove(v, COACH, { rng: 1 }), melds = v.table[v.seat].melds;
  if (move.type === 'hu') return { move, text: `That completes your hand for ${v.score!.faan} faan. Take it!` };
  if (move.type === 'pass') {
    if (v.score && !v.score.legal) return { move, text: `It completes your hand, but for only ${v.score.faan} faan. You need ${MIN_FAAN}.` };
    return { move, text: melds.every((d) => d.from === null) ? 'Let it go: staying concealed is worth a faan.' : 'Let it go: it does not bring you closer to a hand worth declaring.' };
  }
  const c = countKinds(v.hand), kind = kindOf(v.offer!.tile), from = v.offer!.from;
  if (move.type === 'chow') for (let i = 0; i < 3; i++) { if (move.low + i !== kind) c[move.low + i]--; }
  else c[kind] -= move.type === 'kong' ? 3 : 2;
  const type = move.type === 'chow' || move.type === 'kong' ? move.type : 'pong';
  const plan = goalOf(v, c, [...melds, { type, kind: move.type === 'chow' ? move.low : kind, tiles: [], from, claimed: null }]), goal = goalText(plan);
  return { move, text: `${plan.away <= 0 ? 'Take it: you will be ready to win.' : 'Worth taking.'}${goal ? ` Aim for ${goal}.` : ''}` };
}

export type Safety = 'safe' | 'fair' | 'risky';
/** Traffic light for throwing a tile of this kind, from what lies open on the table. */
export function safetyOf(v: SeatView, kind: Kind): Safety {
  const d = dangerOf(v, kind);
  return d < 0.16 ? 'safe' : d < 0.42 ? 'fair' : 'risky';
}
