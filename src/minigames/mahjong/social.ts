/**
 * Seats real villagers from src/social at the table. This is the only file here that touches the
 * social engine's state, and it goes through the engine's own rules:
 *
 *  - Rumors are facts the speaker truly knows, passed on with speak(), so everyone at the table
 *    hears and judges them exactly as they would in the street. A secret needs the speaker to trust
 *    everyone in earshot. Nobody's failings are discussed in front of them, unless the whole
 *    village knows already and the speaker is bold enough to needle them with it.
 *  - Feelings move through adjustTie(), so caps, stances and barks all still apply.
 *  - Coin moves purse to purse on Person.coin. The bridge already replays wallet changes as real
 *    sim transfers; a host that moves coin itself can pass `moveCoin` instead.
 */
import {
  addFact, adjustTie, believes, factText, findPerson, hash32, involves, knownFactsOf, log, makeRivals, partsText, peekTie, person, shareGate,
  speak, type Fact, type PersonId, type PlaceId, type SocialState,
} from '../../social';
import { SEATS, type HandResult, type Seat, type Transfer } from './engine';
import type { MahjongSocialPort, Persona, SharedRumor, TieShift } from './table';

export interface SocialSeating {
  /** Person ids in seat order. */
  people: readonly PersonId[];
  /** Where the table stands. Everyone is brought there. Default 'inn'. */
  place?: PlaceId;
  /** Take over coin movement (for example `sim.transfer`). By default Person.coin is updated. */
  moveCoin?: (from: PersonId, to: PersonId, amount: number) => void;
}

/** A table persona for someone in the village, with everything in their purse at stake. */
export function personaOf(state: SocialState, id: PersonId): Persona {
  const p = person(state, id);
  return { name: p.name, short: p.isPlayer ? 'friend' : p.short, sliders: { ...p.sliders }, voice: p.voice, coin: Math.max(0, Math.trunc(p.coin)), human: p.isPlayer };
}

export function personIds(state: SocialState, names: readonly string[]): PersonId[] {
  return names.map((n) => {
    const id = findPerson(state, n);
    if (id < 0) throw new Error(`mahjong: nobody here is called ${n}`);
    return id;
  });
}

export function createSocialPort(state: SocialState, seating: SocialSeating): Required<MahjongSocialPort> {
  const { people, place = 'inn' } = seating;
  if (people.length !== 4 || new Set(people).size !== 4) throw new Error('mahjong: four different people are needed');
  // One circle round one table: everybody hears everything.
  for (const id of people) {
    const p = person(state, id);
    p.at = place;
    p.group = 1000 + people[0];
  }

  /** Would `speaker` say this in front of these three? 'needle' = yes, and it is aimed at one of them. */
  const fitForTable = (speaker: PersonId, f: Fact): 'no' | 'yes' | 'needle' => {
    if ((f.kind === 'need' && f.resolved) || !believes(state, speaker, f.id) || (f.valence < 0 && involves(f, speaker))) return 'no';
    let fit: 'yes' | 'needle' = 'yes';
    for (const id of people) {
      if (id === speaker) continue;
      if (involves(f, id) && (f.secret || f.valence < 0)) {
        const isPublic = !f.secret && f.subject === id && person(state, id).knownFacts.has(f.id) && !person(state, id).isPlayer;
        if (!isPublic || person(state, speaker).sliders.boldness < 20 || peekTie(state, speaker, id).affection >= 40) return 'no';
        fit = 'needle';
      }
      if (!shareGate(state, speaker, id, f).ok) return 'no';
    }
    return fit;
  };

  return {
    shareRumor(seat: Seat): SharedRumor | null {
      const speaker = people[seat];
      let best: { f: Fact; to: Seat; needle: boolean } | null = null, bestScore = -Infinity;
      for (const f of knownFactsOf(state, speaker)) {
        const news = SEATS.filter((s) => s !== seat && !person(state, people[s]).knownFacts.has(f.id));
        const fit = news.length === 0 ? 'no' : fitForTable(speaker, f);
        if (fit === 'no') continue;
        // Tell the wanderer first: they are the one who has not heard anything yet.
        const to = news.find((s) => people[s] === state.playerId) ?? news.reduce((a, b) => (peekTie(state, speaker, people[b]).affection > peekTie(state, speaker, people[a]).affection ? b : a));
        const score = f.weight * 2 - (state.day - f.day) * 2 + (f.secret ? 30 : 0) + news.length * 8 + (hash32(f.id, speaker, state.talkCount) % 12);
        if (score > bestScore) { bestScore = score; best = { f, to, needle: fit === 'needle' }; }
      }
      if (!best) return null;
      const { f, to, needle } = best, listener = people[to];
      const text = factText(state, f, { speakerId: speaker, listenerId: listener });
      const reply = speak(state, speaker, listener, { verb: 'tell_about', factId: f.id }, { witnesses: people.filter((p) => p !== speaker && p !== listener), card: 'Mahjong' });
      if (reply.outcome === 'invalid') return null;
      return { text: `${text.charAt(0).toUpperCase()}${text.slice(1)}.`, to, factId: f.id, reply: partsText(reply.parts) || undefined, about: needle ? SEATS.find((x) => people[x] === f.subject) : undefined, good: f.valence > 0 && !f.secret };
    },

    shiftTie: ({ from, to, delta }: TieShift) => adjustTie(state, people[from], people[to], delta),

    settle(transfers: readonly Transfer[]): void {
      for (const t of transfers) {
        if (t.amount <= 0) continue;
        if (seating.moveCoin) seating.moveCoin(people[t.from], people[t.to], t.amount);
        else {
          person(state, people[t.from]).coin -= t.amount;
          person(state, people[t.to]).coin += t.amount;
        }
      }
    },

    grudge(from: Seat, to: Seat, why: string): void {
      if (peekTie(state, people[from], people[to]).affection <= -30) makeRivals(state, people[from], people[to], why);
      else log(state, people[from], people[to], 'Mahjong', `${why}, and it is starting to rankle.`, [], ['mahjong']);
    },

    /** The hand itself becomes village news: all four can carry it out of the door. */
    bigWin(r: HandResult): void {
      if (r.winner === null || !r.score) return;
      const winner = people[r.winner], best = r.score.lines.reduce((a, b) => (b.faan > a.faan ? b : a));
      const coin = r.transfers.reduce((a, t) => a + t.amount, 0);
      addFact(state, {
        verb: 'memory', kind: 'deed', subject: winner, object: r.loser === null ? null : people[r.loser], place, secret: false, valence: 10, weight: 35,
        tpl: r.loser === null ? `{S} [drew ${best.name}] at the Mahjong table and took ${coin} coin off everyone` : `{S} [won ${coin} coin off {O}'s tile] at Mahjong with ${best.name}`,
        knowers: [...people],
      });
      log(state, winner, r.loser === null ? null : people[r.loser], 'Mahjong', `${person(state, winner).name} won ${coin} coin at the Mahjong table with ${best.name}.`, [], ['mahjong']);
    },
  };
}
