/**
 * Justice (Step 3): crime reports become court cases, court cases become hearings at the Jade Cloud
 * Pavilion, and hearings end in fines (wallet -> village treasury, never out of the world) and/or a
 * spell behind the Iron Cell Bars of the Crane Watchtower.
 *
 * Everything here is headless and deterministic. The 3D world only *shows* it (people walk to the
 * hall, a guard marches the convict to the cell) and reports two physical facts back: whether the
 * cell bars still stand (`jailBars`) and whether the guards dragged the player in (`playerCaught`).
 */
import type { CourtCase, Inmate, JusticeState, Party, SimCore, Step, Villager } from './types';
import { NOBODY, PLAYER, TREASURY } from './types';
import { DAY, phaseOf, todayAt } from './clock';
import { placePos } from './places';
import { rngNext } from './rng';
import { clearPlan } from './villagers';
import { addHeat, clearHeat } from './crime';

export function emptyJustice(): JusticeState {
  return {
    cases: [],
    nextCaseId: 1,
    inmates: [],
    barsBroken: false,
    player: { status: 'free', until: 0, fineDue: 0, reason: '', escapes: 0, served: 0, finesPaid: 0, bribesPaid: 0 },
    convictions: 0,
    acquittals: 0,
    finesCollected: 0,
  };
}

const HISTORY = 12;

// ------------------------------------------------------------------ coin (closed loop)

function purse(sim: SimCore, who: Party): number {
  const S = sim.state;
  if (who === PLAYER) return S.player.coin;
  if (who === TREASURY) return S.treasury;
  const v = S.villagers[who];
  return v ? v.coin : 0;
}

function addCoin(sim: SimCore, who: Party, amount: number): void {
  const S = sim.state;
  if (who === PLAYER) S.player.coin += amount;
  else if (who === TREASURY) S.treasury += amount;
  else S.villagers[who].coin += amount;
}

/**
 * Move coin between two purses. Never creates or destroys any: at most what `from` holds moves,
 * and an unknown party moves nothing. Returns the amount that actually changed hands.
 */
export function transfer(sim: SimCore, from: Party, to: Party, amount: number, reason: string): number {
  const S = sim.state;
  const known = (p: Party) => p === PLAYER || p === TREASURY || (p >= 0 && p < S.villagers.length);
  if (!known(from) || !known(to) || from === to) return 0;
  const n = Math.max(0, Math.min(Math.floor(amount), purse(sim, from)));
  if (n <= 0) return 0;
  addCoin(sim, from, -n);
  addCoin(sim, to, n);
  sim.emit({ type: 'coinMoved', from, to, amount: n, reason });
  return n;
}

// ------------------------------------------------------------------ lookups

export function inmateOf(S: { justice: JusticeState }, vid: number): Inmate | null {
  const list = S.justice.inmates;
  for (let i = 0; i < list.length; i++) if (list[i].vid === vid) return list[i];
  return null;
}

export function isJailed(sim: SimCore, who: Party): boolean {
  if (who === PLAYER) return sim.state.justice.player.status === 'jailed';
  return !!inmateOf(sim.state, who);
}

export function findCase(sim: SimCore, id: number): CourtCase | null {
  const c = sim.state.justice.cases;
  for (let i = 0; i < c.length; i++) if (c[i].id === id) return c[i];
  return null;
}

/** The open (not yet closed) case against `vid`, if any. */
export function openCaseOf(sim: SimCore, vid: number): CourtCase | null {
  const c = sim.state.justice.cases;
  for (let i = 0; i < c.length; i++) if (c[i].suspect === vid && c[i].state !== 'closed') return c[i];
  return null;
}

function roleHolder(sim: SimCore, role: Villager['role'], except: number): number {
  const V = sim.state.villagers;
  for (let i = 0; i < V.length; i++) if (V[i].role === role && i !== except && !inmateOf(sim.state, i)) return i;
  return -1;
}

/** Who sits in judgment: the Elder, unless the Elder is in the dock (then the Captain of the guard). */
function pickMagistrate(sim: SimCore, suspect: number): number {
  const elder = roleHolder(sim, 'chief', suspect);
  if (elder >= 0) return elder;
  const guard = roleHolder(sim, 'guard', suspect);
  return guard >= 0 ? guard : roleHolder(sim, 'scribe', suspect);
}

function pickBailiff(sim: SimCore, suspect: number, magistrate: number, at: number): number {
  const V = sim.state.villagers;
  let fallback = -1;
  for (let i = 0; i < V.length; i++) {
    const g = V[i];
    if (g.role !== 'guard' || i === suspect || i === magistrate || inmateOf(sim.state, i)) continue;
    if (phaseOf(sim.config, g.shift, at) === 'work') return i;
    if (fallback < 0) fallback = i;
  }
  return fallback;
}

/** First minute at/after `from` that leaves a whole hearing inside court hours. */
function courtSlot(sim: SimCore, from: number): number {
  const cfg = sim.config;
  const open = todayAt(from, cfg.courtFrom), close = todayAt(from, cfg.courtUntil);
  if (from < open) return open;
  if (from + cfg.courtLeadMin + cfg.courtMin > close) return open + DAY;
  return from;
}

// ------------------------------------------------------------------ filing

export interface CaseSpec {
  suspect: number;
  charge: string;
  label: string;
  severity: number;
  evidence: number;
  reporter?: Party;
  restitution?: number;
}

/**
 * Open a court case against a villager. A second report against someone already awaiting trial
 * strengthens that case instead (more evidence, the graver charge). Returns the case id, or -1.
 */
export function fileCase(sim: SimCore, spec: CaseSpec): number {
  const S = sim.state, J = S.justice, cfg = sim.config;
  const v = S.villagers[spec.suspect];
  if (!v) return -1;
  const severity = Math.max(1, Math.min(100, Math.round(spec.severity)));
  const evidence = Math.max(0, Math.min(100, Math.round(spec.evidence)));
  const existing = openCaseOf(sim, spec.suspect);
  if (existing) {
    if (existing.state === 'hearing') return existing.id;
    existing.evidence = Math.min(100, Math.max(existing.evidence, evidence) + 10);
    if (severity > existing.severity) {
      existing.severity = severity;
      existing.charge = spec.charge;
      existing.label = spec.label;
    }
    existing.restitution = Math.max(existing.restitution, Math.max(0, Math.floor(spec.restitution ?? 0)));
    return existing.id;
  }
  if (inmateOf(S, spec.suspect)) return -1; // already paying for it
  const summonsAt = courtSlot(sim, S.minute + cfg.courtDelayMin);
  const hearingAt = summonsAt + cfg.courtLeadMin;
  const c: CourtCase = {
    id: J.nextCaseId++,
    suspect: spec.suspect,
    charge: spec.charge,
    label: spec.label,
    severity,
    evidence,
    reporter: spec.reporter ?? NOBODY,
    restitution: Math.max(0, Math.floor(spec.restitution ?? 0)),
    filedMinute: S.minute,
    summonsAt,
    hearingAt,
    endsAt: hearingAt + cfg.courtMin,
    state: 'pending',
    verdict: 'none',
    magistrate: -1,
    bailiff: -1,
    finePaid: 0,
    jailMin: 0,
  };
  J.cases.push(c);
  sim.emit({ type: 'caseFiled', caseId: c.id, suspect: c.suspect, charge: c.charge, label: c.label, hearingAt });
  return c.id;
}

// ------------------------------------------------------------------ plans

function goStep(sim: SimCore, place: 'hall' | 'barracks', purpose: string): Step {
  const p = placePos(sim.layout, place);
  return { k: 'go', x: p.x, z: p.z, place, purpose };
}

function courtRole(sim: SimCore, vid: number): CourtCase | null {
  const c = sim.state.justice.cases;
  for (let i = 0; i < c.length; i++) {
    const k = c[i];
    if (k.state !== 'summoned' && k.state !== 'hearing') continue;
    if (k.suspect === vid || k.magistrate === vid || k.bailiff === vid || k.reporter === vid) return k;
  }
  return null;
}

/**
 * Called first by the planner: an inmate goes (back) to the cell, anyone summoned goes to court.
 * Returns true when it filled the plan.
 */
export function planJustice(sim: SimCore, v: Villager): boolean {
  const S = sim.state;
  const cell = inmateOf(S, v.id);
  if (cell && !S.justice.barsBroken) {
    v.planKind = 'jailed';
    v.plan = [goStep(sim, 'barracks', 'jail'), { k: 'wait', until: cell.until, action: 'jailed' }];
    return true;
  }
  const c = courtRole(sim, v.id);
  if (c && S.minute < c.endsAt) {
    v.planKind = 'court';
    v.plan = [goStep(sim, 'hall', 'court'), { k: 'wait', until: c.endsAt, action: 'court' }];
    return true;
  }
  return false;
}

function summon(sim: SimCore, vid: number): void {
  const v = sim.state.villagers[vid];
  if (!v || v.koMinutes > 0) return;
  clearPlan(sim, v);
}

// ------------------------------------------------------------------ verdicts

export function fineFor(sim: SimCore, severity: number): number {
  const cfg = sim.config;
  return Math.max(cfg.fineMin, Math.min(cfg.fineMax, Math.round(severity * 0.4)));
}

export function jailFor(sim: SimCore, severity: number): number {
  const cfg = sim.config;
  return Math.min(cfg.jailMaxMin, cfg.jailBaseMin + Math.max(0, severity - cfg.jailSeverity) * cfg.jailPerSeverity);
}

function jail(sim: SimCore, vid: number, minutes: number, caseId: number, charge: string): void {
  const S = sim.state, J = S.justice;
  const until = S.minute + Math.max(1, Math.floor(minutes));
  const cur = inmateOf(S, vid);
  if (cur) cur.until = Math.max(cur.until, until);
  else J.inmates.push({ vid, until, caseId, charge });
  const v = S.villagers[vid];
  if (v && v.koMinutes === 0) clearPlan(sim, v);
  sim.emit({ type: 'jailed', who: vid, until, reason: charge });
}

function release(sim: SimCore, vid: number, reason: 'served' | 'pardon' | 'paid' | 'escape'): boolean {
  const S = sim.state, J = S.justice;
  for (let i = 0; i < J.inmates.length; i++) {
    if (J.inmates[i].vid !== vid) continue;
    J.inmates.splice(i, 1);
    const v = S.villagers[vid];
    if (v && v.planKind === 'jailed') clearPlan(sim, v);
    sim.emit({ type: 'released', who: vid, reason });
    return true;
  }
  return false;
}

function closeCase(sim: SimCore, c: CourtCase): void {
  const S = sim.state, J = S.justice, cfg = sim.config;
  let guilty: boolean;
  if (c.evidence >= cfg.courtProof) guilty = true;
  else if (c.evidence < cfg.courtDoubt) guilty = false;
  else guilty = rngNext(S) * (cfg.courtProof - cfg.courtDoubt) < c.evidence - cfg.courtDoubt;
  c.state = 'closed';
  if (guilty) {
    c.verdict = 'guilty';
    const fine = fineFor(sim, c.severity) + c.restitution;
    c.finePaid = transfer(sim, c.suspect, TREASURY, fine, 'fine');
    J.finesCollected += c.finePaid;
    J.convictions++;
    // A cell for grave charges, and for anyone who cannot pay what the court asks.
    if (c.severity >= cfg.jailSeverity) c.jailMin = jailFor(sim, c.severity);
    else if (c.finePaid < fine) c.jailMin = cfg.jailBaseMin;
    if (c.jailMin > 0 && !J.barsBroken) jail(sim, c.suspect, c.jailMin, c.id, c.charge);
  } else {
    c.verdict = 'acquitted';
    J.acquittals++;
  }
  sim.emit({
    type: 'verdict', caseId: c.id, suspect: c.suspect, charge: c.charge, label: c.label, verdict: c.verdict,
    fine: c.finePaid, jailMin: c.jailMin, reporter: c.reporter,
  });
  // Everyone still standing in the hall goes back to their day.
  const party = [c.magistrate, c.bailiff, c.reporter, c.suspect];
  for (let i = 0; i < party.length; i++) {
    const v = party[i] >= 0 ? S.villagers[party[i]] : null;
    if (v && v.planKind === 'court') clearPlan(sim, v);
  }
  while (J.cases.length > HISTORY) {
    let drop = -1;
    for (let i = 0; i < J.cases.length && drop < 0; i++) if (J.cases[i].state === 'closed') drop = i;
    if (drop < 0) break;
    J.cases.splice(drop, 1);
  }
}

// ------------------------------------------------------------------ tick

export function tickJustice(sim: SimCore): void {
  const S = sim.state, J = S.justice, now = S.minute;
  for (let i = 0; i < J.cases.length; i++) {
    const c = J.cases[i];
    if (c.state === 'pending' && now >= c.summonsAt) {
      c.state = 'summoned';
      c.magistrate = pickMagistrate(sim, c.suspect);
      c.bailiff = pickBailiff(sim, c.suspect, c.magistrate, now);
      summon(sim, c.magistrate);
      summon(sim, c.bailiff);
      summon(sim, c.suspect);
      if (c.reporter >= 0) summon(sim, c.reporter);
      sim.emit({ type: 'courtSummons', caseId: c.id, suspect: c.suspect, magistrate: c.magistrate, bailiff: c.bailiff, hearingAt: c.hearingAt });
    } else if (c.state === 'summoned' && now >= c.hearingAt) {
      c.state = 'hearing';
      sim.emit({ type: 'courtOpened', caseId: c.id, suspect: c.suspect, magistrate: c.magistrate });
    } else if (c.state === 'hearing' && now >= c.endsAt) {
      closeCase(sim, c);
    }
  }
  for (let i = J.inmates.length - 1; i >= 0; i--) {
    const m = J.inmates[i];
    if (now >= m.until) {
      release(sim, m.vid, 'served');
      continue;
    }
    // Knocked out, sheltering, pulled away by an alarm: back to the cell once free to move.
    const v = S.villagers[m.vid];
    if (v && !J.barsBroken && v.koMinutes === 0 && v.planKind !== 'jailed') clearPlan(sim, v);
  }
  const P = J.player;
  if (P.status === 'jailed' && now >= P.until) {
    P.status = 'free';
    P.fineDue = 0;
    P.served++;
    sim.emit({ type: 'released', who: PLAYER, reason: 'served' });
  }
}

// ------------------------------------------------------------------ the cell itself

/** The world reports the Iron Cell Bars: blown out = every inmate walks. */
export function setBars(sim: SimCore, intact: boolean): void {
  const J = sim.state.justice;
  if (J.barsBroken === !intact) return;
  J.barsBroken = !intact;
  if (!intact) while (J.inmates.length > 0) release(sim, J.inmates[0].vid, 'escape');
}

// ------------------------------------------------------------------ the player and the guards

export interface FineQuote {
  /** The guards want the player (heat above the warning line), or the player is in the cell. */
  wanted: boolean;
  jailed: boolean;
  fine: number;
  jailMin: number;
  canPay: boolean;
}

function wantedFine(sim: SimCore): number {
  const cfg = sim.config, heat = sim.state.crime.heat;
  if (heat < cfg.crimeWarned) return 0;
  return Math.max(cfg.fineMin, Math.ceil((heat * cfg.playerFineNum) / cfg.playerFineDen));
}

function wantedJail(sim: SimCore): number {
  const cfg = sim.config, heat = sim.state.crime.heat;
  return heat < cfg.crimeWarned ? 0 : cfg.playerJailBaseMin + heat * cfg.playerJailPerHeat;
}

export function fineQuote(sim: SimCore): FineQuote {
  const S = sim.state, P = S.justice.player;
  if (P.status === 'jailed') {
    return { wanted: false, jailed: true, fine: P.fineDue, jailMin: Math.max(0, P.until - S.minute), canPay: S.player.coin >= P.fineDue };
  }
  const fine = wantedFine(sim);
  return { wanted: fine > 0, jailed: false, fine, jailMin: wantedJail(sim), canPay: fine > 0 && S.player.coin >= fine };
}

/** Pay what is owed: clears the heat when wanted, opens the cell when jailed. Coin -> treasury. */
export function playerPayFine(sim: SimCore): boolean {
  const S = sim.state, P = S.justice.player;
  const q = fineQuote(sim);
  if ((!q.wanted && !q.jailed) || !q.canPay) return false;
  const paid = transfer(sim, PLAYER, TREASURY, q.fine, 'fine');
  P.finesPaid += paid;
  S.justice.finesCollected += paid;
  if (q.jailed) {
    P.status = 'free';
    P.fineDue = 0;
    sim.emit({ type: 'released', who: PLAYER, reason: 'paid' });
  }
  clearHeat(sim);
  return true;
}

function lockUp(sim: SimCore, reason: 'surrender' | 'caught'): boolean {
  const S = sim.state, P = S.justice.player;
  if (P.status === 'jailed') return false;
  const fine = wantedFine(sim), minutes = wantedJail(sim);
  if (fine <= 0) return false;
  // Dragged in fighting costs half as long again as walking in with open hands.
  const term = reason === 'caught' ? Math.floor((minutes * 3) / 2) : minutes;
  P.status = 'jailed';
  P.until = S.minute + term;
  P.fineDue = fine;
  P.reason = reason;
  clearHeat(sim);
  sim.emit({ type: 'jailed', who: PLAYER, until: P.until, reason });
  return true;
}

/** Hand yourself in to a guard (or at the Pavilion) without the coin for the fine: a short sentence. */
export function playerSurrender(sim: SimCore): boolean {
  return lockUp(sim, 'surrender');
}

/** The guards beat the player down while WANTED: wake up in the cell. False = nothing to answer for. */
export function playerCaught(sim: SimCore): boolean {
  return lockUp(sim, 'caught');
}

/**
 * The player is out of the cell with time left on the sentence. Seen by a guard = WANTED again;
 * unseen, the sentence simply lapses.
 */
export function playerBreakout(sim: SimCore, witnessed: boolean): boolean {
  const S = sim.state, P = S.justice.player;
  if (P.status !== 'jailed') return false;
  P.status = 'free';
  P.fineDue = 0;
  P.escapes++;
  sim.emit({ type: 'released', who: PLAYER, reason: 'escape' });
  if (witnessed) addHeat(sim, sim.config.breakoutHeat);
  return true;
}

/**
 * Coin into a guard's sleeve: the heat drops by `bribeHeatPerCoin` per coin. The coin stays in the
 * village (it is the guard's now). Returns the coin that changed hands.
 */
export function playerBribe(sim: SimCore, vid: number, amount: number): number {
  const S = sim.state;
  const g = S.villagers[vid];
  if (!g || g.role !== 'guard' || S.crime.heat <= 0 || S.justice.player.status === 'jailed') return 0;
  const paid = transfer(sim, PLAYER, vid, amount, 'bribe');
  if (paid <= 0) return 0;
  S.justice.player.bribesPaid += paid;
  addHeat(sim, -paid * sim.config.bribeHeatPerCoin);
  return paid;
}

// ------------------------------------------------------------------ the Chief's mercy / severity

/** Let a jailed villager go, or throw out a case that has not been heard yet. */
export function pardon(sim: SimCore, vid: number): boolean {
  let done = release(sim, vid, 'pardon');
  const c = openCaseOf(sim, vid);
  if (c && c.state !== 'hearing') {
    c.state = 'closed';
    c.verdict = 'pardoned';
    const party = [c.magistrate, c.bailiff, c.reporter, c.suspect];
    for (let i = 0; i < party.length; i++) {
      const v = party[i] >= 0 ? sim.state.villagers[party[i]] : null;
      if (v && v.planKind === 'court') clearPlan(sim, v);
    }
    sim.emit({ type: 'verdict', caseId: c.id, suspect: c.suspect, charge: c.charge, label: c.label, verdict: 'pardoned', fine: 0, jailMin: 0, reporter: c.reporter });
    done = true;
  }
  return done;
}

/** Add time to a sentence being served (never past `jailMaxMin` from now). */
export function extendSentence(sim: SimCore, vid: number, minutes: number): boolean {
  const S = sim.state, m = inmateOf(S, vid);
  if (!m) return false;
  m.until = Math.min(S.minute + sim.config.jailMaxMin, m.until + Math.max(0, Math.floor(minutes)));
  const v = S.villagers[vid];
  if (v && v.planKind === 'jailed') clearPlan(sim, v); // re-plan with the new release time
  return true;
}

/** World reset: the cell is whole again and nobody is in it. */
export function resetJustice(sim: SimCore): void {
  const J = sim.state.justice;
  J.barsBroken = false;
  if (J.player.status === 'jailed') {
    J.player.status = 'free';
    J.player.fineDue = 0;
    sim.emit({ type: 'released', who: PLAYER, reason: 'pardon' });
  }
}
