/**
 * The Village Chief's seat (Step 3): who holds it, how it changes hands, and what the holder may do.
 *
 * Ways the seat changes:
 *  - a succession vote (the player's petition, a scandal proven in court, or the steward's ambition)
 *  - the sitting Elder stepping down in someone's favour (`abdicate`)
 *  - the sitting Chief being convicted (vacancy -> emergency vote without him)
 *
 * Votes are one per villager. The bridge to the social engine supplies real ballots from each
 * villager's ties (`castBallots`); run bare, the sim falls back to a deterministic rule built from
 * the player's standing and record so a headless village still resolves its elections.
 *
 * Elder Bai keeps doing the Chief's paperwork whoever holds the seat: the office is authority
 * (tax, bounties, mercy, building orders), not a job on the roster.
 */
import type { Commission, Election, ElectionReason, Good, OfficeState, Party, SimCore } from './types';
import { NOBODY, PLAYER } from './types';
import { dayOf } from './clock';
import { extendSentence, inmateOf, pardon } from './justice';
import { martialLevel } from './player';
import { upsertJob } from './repair';
import { refreshWants } from './needs';

const BOUNTY_GOODS: readonly Good[] = ['grain', 'wood', 'ore'];
const HISTORY = 8;

export function emptyOffice(chiefVid: number, cfg: { rivalFirstDay: number }): OfficeState {
  return {
    holder: chiefVid,
    since: 0,
    taxOverride: -1,
    bounties: [],
    election: null,
    nextElectionId: 1,
    petitionDay: 0,
    rivalDay: cfg.rivalFirstDay,
    scandal: false,
    history: [{ day: 1, holder: chiefVid, how: 'founding elder' }],
    commissions: [],
    nextCommissionId: 1,
    lastResult: null,
  };
}

export function partyName(sim: SimCore, who: Party): string {
  if (who === PLAYER) return 'You';
  const v = sim.state.villagers[who];
  return v ? v.name : 'nobody';
}

function roleVid(sim: SimCore, role: 'chief' | 'scribe'): number {
  const V = sim.state.villagers;
  for (let i = 0; i < V.length; i++) if (V[i].role === role) return i;
  return -1;
}

export function playerIsChief(sim: SimCore): boolean {
  return sim.state.office.holder === PLAYER;
}

// ------------------------------------------------------------------ taking the seat

function seat(sim: SimCore, holder: Party, how: string): void {
  const S = sim.state, O = S.office;
  const previous = O.holder;
  if (previous === holder) return;
  O.holder = holder;
  O.since = S.minute;
  O.scandal = false;
  O.bounties = [];
  // A new hand on the ledger: the old decree lapses. The ambitious steward helps himself.
  O.taxOverride = holder >= 0 && S.villagers[holder].role === 'scribe' ? sim.config.rivalTax : -1;
  applyTax(sim);
  O.history.push({ day: dayOf(S.minute), holder, how });
  while (O.history.length > HISTORY) O.history.shift();
  refreshWants(sim);
  sim.emit({ type: 'chiefChanged', holder, previous, how });
}

/** The tax rate in force: the decree if there is one, else whatever the treasury rule last set. */
export function applyTax(sim: SimCore): void {
  const O = sim.state.office;
  if (O.taxOverride >= 0) sim.state.taxRate = Math.max(0, Math.min(sim.config.taxDecreeMax, O.taxOverride));
}

// ------------------------------------------------------------------ elections

function eligible(sim: SimCore, who: Party): boolean {
  if (who === PLAYER) return sim.state.justice.player.status !== 'jailed';
  return who >= 0 && who < sim.state.villagers.length && !inmateOf(sim.state, who);
}

export function callElection(sim: SimCore, reason: ElectionReason, calledBy: Party, candidates: Party[]): Election | null {
  const S = sim.state, O = S.office;
  if (O.election) return null;
  const list: Party[] = [];
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    if (eligible(sim, c) && list.indexOf(c) < 0) list.push(c);
  }
  if (list.length === 0) return null;
  const e: Election = {
    id: O.nextElectionId++, reason, calledBy, candidates: list,
    calledAt: S.minute, closesAt: S.minute + sim.config.electionMin, ballots: null,
  };
  O.election = e;
  sim.emit({ type: 'electionCalled', id: e.id, reason, calledBy, candidates: list.slice(), closesAt: e.closesAt });
  return e;
}

/** How warmly a bare (no social engine) village looks on the player: roughly 0..100. */
export function playerSupport(sim: SimCore, reason: ElectionReason): number {
  const S = sim.state, P = S.player;
  let s = 15 + P.standing * 4 + (martialLevel(sim.config, P.xp) - 1) * 4;
  s += Math.min(15, Math.floor(P.earnedTotal / 20));
  s -= S.crime.heat + S.justice.player.escapes * 10;
  if (reason === 'scandal') s += 40;
  return s;
}

/** The fallback ballot for villager `i` when nobody supplied real opinions. */
function fallbackBallot(sim: SimCore, e: Election, i: number): Party {
  const S = sim.state;
  if (e.candidates.indexOf(i) >= 0) return i; // a candidate votes for himself
  const incumbent = e.candidates.indexOf(S.office.holder) >= 0 ? S.office.holder : e.candidates[0];
  if (e.candidates.indexOf(PLAYER) >= 0 && playerSupport(sim, e.reason) > 35 + ((i * 37) % 50)) return PLAYER;
  const scribe = roleVid(sim, 'scribe');
  if (scribe >= 0 && scribe !== incumbent && e.candidates.indexOf(scribe) >= 0) {
    let owed = 0;
    for (let k = 0; k < S.villagers.length; k++) owed += S.villagers[k].owedWages;
    const appeal = 12 + (S.taxRate >= 3 ? 12 : 0) + (owed > 0 ? 20 : 0);
    if ((i * 53 + 7) % 100 < appeal) return scribe;
  }
  return incumbent;
}

/** Real opinions from the social bridge: one candidate per villager (anything else = abstain to fallback). */
export function castBallots(sim: SimCore, ballots: Party[]): boolean {
  const e = sim.state.office.election;
  if (!e) return false;
  e.ballots = ballots.slice(0, sim.state.villagers.length);
  return true;
}

function resolveElection(sim: SimCore): void {
  const S = sim.state, O = S.office, e = O.election;
  if (!e) return;
  // Anyone hauled off to the cell since the vote was called is struck from the slate.
  const slate: Party[] = [];
  for (let i = 0; i < e.candidates.length; i++) if (eligible(sim, e.candidates[i])) slate.push(e.candidates[i]);
  const previous = O.holder;
  O.election = null;
  if (slate.length === 0) return;
  e.candidates = slate;
  const votes: number[] = slate.map(() => 0);
  for (let i = 0; i < S.villagers.length; i++) {
    if (inmateOf(S, i)) continue; // no vote from the cell
    let pick = e.ballots ? e.ballots[i] : NOBODY;
    if (pick === undefined || slate.indexOf(pick) < 0) pick = fallbackBallot(sim, e, i);
    votes[slate.indexOf(pick)]++;
  }
  // Plurality; a tie keeps the sitting Chief (or, with the seat empty, the first name on the slate).
  let best = slate.indexOf(previous) >= 0 ? slate.indexOf(previous) : 0;
  for (let i = 0; i < slate.length; i++) if (votes[i] > votes[best]) best = i;
  const winner = slate[best];
  const tally = slate.map((who, i) => ({ who, votes: votes[i] }));
  O.lastResult = { day: dayOf(S.minute), reason: e.reason, winner, tally };
  sim.emit({ type: 'electionHeld', id: e.id, reason: e.reason, winner, previous, tally });
  seat(sim, winner, e.reason === 'scandal' ? 'emergency vote after a scandal' : e.reason === 'ambition' ? "the steward's challenge" : e.reason === 'vacancy' ? 'vote for the empty seat' : 'succession vote');
}

// ------------------------------------------------------------------ the player's paths

export function petitionCheck(sim: SimCore): { ok: boolean; reason: string } {
  const S = sim.state, O = S.office, cfg = sim.config;
  if (O.holder === PLAYER) return { ok: false, reason: 'You already hold the seat' };
  if (O.election) return { ok: false, reason: 'A vote is already under way' };
  if (S.justice.player.status === 'jailed') return { ok: false, reason: 'Not from inside a cell' };
  if (S.crime.heat >= cfg.crimeWarned) return { ok: false, reason: 'The guards are looking for you' };
  const day = dayOf(S.minute);
  if (O.petitionDay > 0 && day - O.petitionDay < cfg.petitionCooldownDays) {
    const wait = cfg.petitionCooldownDays - (day - O.petitionDay);
    return { ok: false, reason: `The village just voted - ask again in ${wait} ${wait === 1 ? 'day' : 'days'}` };
  }
  if (!O.scandal && S.player.standing < cfg.petitionStanding) {
    return { ok: false, reason: `Too little standing (${S.player.standing}/${cfg.petitionStanding}) - defend, donate, be seen doing good` };
  }
  return { ok: true, reason: O.scandal ? 'The scandal has shaken the seat' : 'The village will hear you' };
}

/** Press a succession vote: you against whoever sits (and the steward, if he fancies his chances). */
export function playerPetition(sim: SimCore): { ok: boolean; reason: string } {
  const check = petitionCheck(sim);
  if (!check.ok) return check;
  const O = sim.state.office;
  O.petitionDay = dayOf(sim.state.minute);
  callElection(sim, O.scandal ? 'scandal' : 'petition', PLAYER, [O.holder, PLAYER]);
  return check;
}

/** Add the player's name to a vote someone else called. */
export function playerStand(sim: SimCore): boolean {
  const e = sim.state.office.election;
  if (!e || e.candidates.indexOf(PLAYER) >= 0 || !eligible(sim, PLAYER)) return false;
  if (sim.state.crime.heat >= sim.config.crimeWarned) return false;
  e.candidates.push(PLAYER);
  return true;
}

/** The sitting Chief hands the seat over of his own will (the Elder convinced, or bowing out). */
export function abdicate(sim: SimCore, to: Party, how = 'the Elder stepped down'): boolean {
  const O = sim.state.office;
  if (O.holder === to || !eligible(sim, to)) return false;
  if (O.election) O.election = null;
  seat(sim, to, how);
  return true;
}

// ------------------------------------------------------------------ what a verdict does to the seat

/** Called on every guilty verdict. */
export function onConviction(sim: SimCore, suspect: number, reporter: Party): void {
  const S = sim.state, O = S.office;
  const scribe = roleVid(sim, 'scribe'), elder = roleVid(sim, 'chief');
  if (suspect === O.holder) {
    // The Chief himself in the dock: the seat is empty. Emergency vote without him.
    const slate: Party[] = [];
    if (elder >= 0 && elder !== suspect) slate.push(elder);
    if (reporter === PLAYER || S.player.standing >= sim.config.petitionStanding) slate.push(PLAYER);
    if (scribe >= 0 && scribe !== suspect && slate.length < 2) slate.push(scribe);
    O.election = null;
    O.holder = NOBODY;
    sim.emit({ type: 'chiefChanged', holder: NOBODY, previous: suspect, how: 'convicted in court' });
    if (!callElection(sim, 'vacancy', reporter, slate) && elder >= 0) seat(sim, elder, 'the Elder returned');
    return;
  }
  if (suspect === scribe) {
    O.rivalDay = 0; // a convicted steward never angles for the seat again
    if (O.election && O.election.candidates.indexOf(scribe) >= 0 && O.election.candidates.length <= 1) O.election = null;
    // The Chief's own steward had his hand in the chest: the seat is shaken while this Chief sits.
    if (O.holder !== PLAYER) O.scandal = true;
  }
}

// ------------------------------------------------------------------ tick

export function tickOffice(sim: SimCore): void {
  const S = sim.state, O = S.office, cfg = sim.config;
  if (O.election && S.minute >= O.election.closesAt) resolveElection(sim);
  // The steward's ambition: every so often, at mid-morning, he calls a vote on the Elder.
  if (O.rivalDay > 0 && !O.election && dayOf(S.minute) >= O.rivalDay && S.minute % 1440 === 600) {
    const scribe = roleVid(sim, 'scribe');
    O.rivalDay = dayOf(S.minute) + cfg.rivalEveryDays;
    if (scribe >= 0 && O.holder !== scribe && O.holder !== NOBODY && eligible(sim, scribe)) {
      callElection(sim, 'ambition', scribe, [O.holder, scribe]);
    }
  }
}

// ------------------------------------------------------------------ powers of the seat (player as Chief)

/** Head tax by decree: 0..taxDecreeMax coin per wage, or -1 to hand it back to the treasury rule. */
export function chiefSetTax(sim: SimCore, rate: number): boolean {
  if (!playerIsChief(sim)) return false;
  const O = sim.state.office, max = sim.config.taxDecreeMax;
  const r = rate < 0 ? -1 : Math.max(0, Math.min(max, Math.floor(rate)));
  O.taxOverride = r;
  applyTax(sim);
  sim.emit({ type: 'decree', kind: 'tax', text: r < 0 ? 'Head tax returned to the treasury rule' : `Head tax set to ${r} coin` });
  return true;
}

/** Post (or take down) a bounty on a raw good: it pays the wanted rate at the barn. */
export function chiefBounty(sim: SimCore, good: Good, on: boolean): boolean {
  if (!playerIsChief(sim) || BOUNTY_GOODS.indexOf(good) < 0) return false;
  const O = sim.state.office, at = O.bounties.indexOf(good);
  if (on && at < 0) O.bounties.push(good);
  else if (!on && at >= 0) O.bounties.splice(at, 1);
  else return false;
  refreshWants(sim);
  sim.emit({ type: 'decree', kind: 'bounty', text: on ? `Bounty posted: ${good}` : `Bounty withdrawn: ${good}` });
  return true;
}

export function chiefPardon(sim: SimCore, vid: number): boolean {
  if (!playerIsChief(sim) || !pardon(sim, vid)) return false;
  sim.emit({ type: 'decree', kind: 'pardon', text: `${partyName(sim, vid)} pardoned` });
  return true;
}

export function chiefSentence(sim: SimCore, vid: number, minutes: number): boolean {
  if (!playerIsChief(sim) || !extendSentence(sim, vid, minutes)) return false;
  sim.emit({ type: 'decree', kind: 'sentence', text: `${partyName(sim, vid)}'s sentence lengthened` });
  return true;
}

export interface CommissionSpec {
  prefabId: number;
  name: string;
  x: number;
  z: number;
  voxels: number;
}

export function activeCommission(sim: SimCore): Commission | null {
  const list = sim.state.office.commissions;
  for (let i = 0; i < list.length; i++) if (list[i].state === 'building') return list[i];
  return null;
}

export function commissionCheck(sim: SimCore, voxels: number): { ok: boolean; reason: string } {
  if (!playerIsChief(sim)) return { ok: false, reason: 'Only the Village Chief orders buildings raised' };
  if (activeCommission(sim)) return { ok: false, reason: 'The builders are still raising the last order' };
  if (voxels <= 0) return { ok: false, reason: 'Nothing to build' };
  if (voxels > sim.config.commissionMaxVoxels) return { ok: false, reason: 'Too grand for a village crew' };
  return { ok: true, reason: '' };
}

/**
 * Order a building raised. The world has already staked out the blueprint (`prefabId` is the world
 * instance); this opens the `construct` job the builders work exactly like a repair.
 */
export function chiefCommission(sim: SimCore, spec: CommissionSpec): { ok: boolean; reason: string; id: number } {
  const S = sim.state, O = S.office;
  const check = commissionCheck(sim, spec.voxels);
  if (!check.ok) return { ...check, id: -1 };
  const c: Commission = {
    id: O.nextCommissionId++, prefabId: spec.prefabId, name: spec.name, x: spec.x, z: spec.z,
    voxels: Math.floor(spec.voxels), orderedDay: dayOf(S.minute), state: 'building', doneDay: 0,
  };
  O.commissions.push(c);
  upsertJob(sim, {
    mode: 'construct', prefabId: spec.prefabId, name: spec.name, kind: 'structure', place: null,
    x: spec.x, z: spec.z, missing: c.voxels, priority: 1,
  });
  sim.emit({ type: 'commissionOrdered', id: c.id, prefabId: c.prefabId, name: c.name });
  sim.emit({ type: 'decree', kind: 'commission', text: `Ordered: ${c.name}` });
  return { ok: true, reason: '', id: c.id };
}

/** A build job closed: if it was the Chief's order, the building stands. */
export function onJobClosed(sim: SimCore, prefabId: number, mode: 'repair' | 'construct'): void {
  if (mode !== 'construct') return;
  const c = activeCommission(sim);
  if (!c || c.prefabId !== prefabId) return;
  c.state = 'done';
  c.doneDay = dayOf(sim.state.minute);
  sim.emit({ type: 'commissionDone', id: c.id, prefabId: c.prefabId, name: c.name });
}

/** Bounties count as wants (see needs.isWanted). */
export function hasBounty(sim: SimCore, good: Good): boolean {
  return sim.state.office.bounties.indexOf(good) >= 0;
}
