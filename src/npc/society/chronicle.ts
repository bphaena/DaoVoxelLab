/**
 * The Chronicle & Web tab of the Ledger: what happened, who is bound to whom, what you have heard,
 * how each villager sees you, and where the seat and the court stand. A read-only view over the
 * bridge (no scene), so it is unit-tested headless.
 */
import type { SocialBridge } from '../../bridge';
import { PLAYER, clockString, type VillageSim } from '../../sim';
import { factText, knownFactsOf, peekTie, relationshipWeb, stanceOf, type ChronicleEntry, type SocialState } from '../../social';
import type { ChronicleFilter, ChronicleView, Tone } from '../../societyTypes';

const DRAMA_TAGS = ['crime', 'justice', 'romance', 'wedding', 'rivalry', 'duel', 'betrayal', 'death', 'lie', 'friendship', 'peace', 'jail', 'election', 'scandal', 'raid'];
const BAD_TAGS = ['crime', 'rivalry', 'betrayal', 'death', 'lie', 'jail', 'scandal', 'loss'];
const GOOD_TAGS = ['romance', 'wedding', 'friendship', 'peace', 'deed'];

export const FILTERS: ChronicleFilter[] = ['drama', 'you', 'all'];
export const FILTER_LABEL: Record<ChronicleFilter, string> = { drama: 'Drama', you: 'Involving You', all: 'Everything' };

function has(e: ChronicleEntry, tags: string[]): boolean {
  for (let i = 0; i < e.tags.length; i++) if (tags.indexOf(e.tags[i]) >= 0) return true;
  return false;
}

export function chronicleMatches(e: ChronicleEntry, filter: ChronicleFilter, playerId: number): boolean {
  if (filter === 'all') return true;
  if (filter === 'you') return e.actorId === playerId || e.targetId === playerId || /\byou\b/i.test(e.text);
  return has(e, DRAMA_TAGS) || e.card === 'Court' || e.card === 'Justice' || e.card === 'Election' || e.card === 'Scandal' || e.card === 'Jail';
}

function toneOf(e: ChronicleEntry): Tone {
  if (has(e, BAD_TAGS)) return 'bad';
  if (has(e, GOOD_TAGS)) return 'good';
  return 'neutral';
}

const BOND_WORD: Record<string, string> = {
  spouse: 'married', lover: 'lovers', rival: 'sworn rivals', friend: 'close friends', sibling: 'siblings', parent: 'parent and child', child: 'parent and child',
};

function bondLines(soc: SocialState): ChronicleView['bonds'] {
  const out: { text: string; tone: Tone; rank: number }[] = [];
  const name = (id: number): string => (id === soc.playerId ? 'You' : soc.people[id].name);
  for (const e of relationshipWeb(soc, 45)) {
    let text = '', tone: Tone = 'neutral', rank = Math.abs(e.warmth);
    if (e.bond && BOND_WORD[e.bond]) {
      text = `${name(e.a)} and ${name(e.b)} - ${BOND_WORD[e.bond]}`;
      tone = e.bond === 'rival' ? 'bad' : e.bond === 'sibling' || e.bond === 'parent' || e.bond === 'child' ? 'neutral' : 'good';
      rank += e.bond === 'rival' || e.bond === 'lover' ? 60 : e.bond === 'spouse' || e.bond === 'friend' ? 30 : 0;
    } else if (e.romance >= 45) {
      text = `${name(e.a)} and ${name(e.b)} - something is blooming`;
      tone = 'good';
      rank = e.romance + 20;
    } else if (e.warmth <= -45) {
      text = `${name(e.a)} and ${name(e.b)} - bad blood`;
      tone = 'bad';
    } else if (e.warmth >= 45) {
      text = `${name(e.a)} and ${name(e.b)} - fond of each other`;
      tone = 'good';
    } else continue;
    if (e.a === soc.playerId || e.b === soc.playerId) rank += 100;
    out.push({ text, tone, rank });
  }
  out.sort((a, b) => b.rank - a.rank);
  return out.slice(0, 12).map((o) => ({ text: o.text, tone: o.tone }));
}

function dayPhase(e: ChronicleEntry): string {
  return `D${e.day} ${e.phase === 'day' ? 'day' : 'eve'}`;
}

/** A badge the sentence already spells out says nothing new: keep only the ones that add something. */
function freshBadges(text: string, badges: readonly string[]): string[] {
  const low = text.toLowerCase();
  return badges.filter((b) => !low.includes(b.toLowerCase())).slice(0, 3);
}

export function buildChronicle(bridge: SocialBridge, filter: ChronicleFilter, maxLines = 40): ChronicleView {
  const soc = bridge.social, sim: VillageSim = bridge.sim, S = sim.state;
  const lines: ChronicleView['lines'] = [];
  let total = 0;
  for (let i = soc.chronicle.length - 1; i >= 0; i--) {
    const e = soc.chronicle[i];
    if (!chronicleMatches(e, filter, soc.playerId)) continue;
    total++;
    if (lines.length < maxLines) lines.push({ when: dayPhase(e), card: e.card.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2'), text: e.text, badges: freshBadges(e.text, e.badges), tone: toneOf(e) });
  }

  const me = soc.people[soc.playerId];
  const known = knownFactsOf(soc, soc.playerId).slice().sort((a, b) => b.day - a.day || b.id - a.id);
  const rumors: ChronicleView['rumors'] = [];
  for (let i = 0; i < known.length && rumors.length < 10; i++) {
    const f = known[i];
    if (f.subject === soc.playerId && f.kind === 'deed' && !f.communal) continue;
    rumors.push({ text: factText(soc, f), doubted: me.disbelieved.has(f.id) || me.unsure.has(f.id) });
  }

  const sup = bridge.support();
  const regard: ChronicleView['regard'] = sup.rows.map((r) => {
    const t = peekTie(soc, r.vid + 1, soc.playerId);
    return { name: r.name, stance: stanceOf(soc, r.vid + 1, soc.playerId), trust: t.trust, respect: t.respect, backsYou: r.backsYou };
  });

  const O = S.office, J = S.justice;
  const nameOf = (who: number): string => (who === PLAYER ? 'You' : who >= 0 ? S.villagers[who].name : 'nobody');
  const seat: string[] = [`Village Chief: ${nameOf(O.holder)}${O.scandal ? ' · the seat is shaken by scandal' : ''}`];
  if (O.holder !== PLAYER) seat.push(`If the village voted today: ${sup.backers} of ${sup.voters} would back you`);
  if (O.election) {
    seat.push(`VOTE under way (${O.election.reason}): ${O.election.candidates.map(nameOf).join(' vs ')} · closes ${clockString(O.election.closesAt)}`);
  } else if (O.holder !== PLAYER) {
    const p = sim.petitionCheck();
    seat.push(p.ok ? `You may press a succession vote: ${p.reason}` : `No vote yet: ${p.reason}`);
  }
  if (O.lastResult) {
    seat.push(`Last vote (day ${O.lastResult.day}): ${O.lastResult.tally.map((t) => `${nameOf(t.who)} ${t.votes}`).join(' · ')}`);
  }
  for (const c of O.commissions) seat.push(`${c.state === 'building' ? 'Being raised' : 'Raised'} by decree: ${c.name}`);

  const court: string[] = [];
  for (const c of J.cases) {
    if (c.state === 'closed') continue;
    court.push(`${c.state === 'hearing' ? 'IN SESSION' : `Hearing ${clockString(c.hearingAt)}`}: ${nameOf(c.suspect)}, ${c.label}`);
  }
  for (const m of J.inmates) court.push(`In the cell: ${nameOf(m.vid)} (${m.charge}) until ${clockString(m.until)}`);
  if (J.player.status === 'jailed') court.push(`In the cell: you, until ${clockString(J.player.until)}`);
  if (J.barsBroken) court.push('The Iron Cell Bars are broken: nobody can be held');
  const closed = J.cases.filter((c) => c.state === 'closed').slice(-3);
  for (const c of closed) court.push(`${c.verdict === 'guilty' ? 'Guilty' : c.verdict === 'pardoned' ? 'Pardoned' : 'Acquitted'}: ${nameOf(c.suspect)}${c.finePaid ? ` · fined ${c.finePaid}` : ''}${c.jailMin ? ` · ${Math.round(c.jailMin / 60)} h in the cell` : ''}`);
  if (court.length === 0) court.push('No cases before the court');

  return { filter, lines, total, bonds: bondLines(soc), rumors, regard, backers: sup.backers, voters: sup.voters, seat, court };
}
