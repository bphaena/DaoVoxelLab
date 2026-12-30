/**
 * Step 3 (sim side): courts, the jail cell, fines / bribes / decreed tax inside the closed coin
 * loop, the three roads to the Chief's seat, the Chief's powers, and the construction order.
 * Headless: the sim alone, no social engine (the bridge has its own suite).
 */
import { describe, expect, it } from 'vitest';
import {
  DAY, GOODS, NOBODY, PLAYER, TREASURY, anyNegative, auditGoods, coinTotal, createVillageSim, minuteOfDay, restoreVillageSim,
} from '../src/sim';
import type { SimEvent, VillageSim } from '../src/sim';

const ELDER = 0, WEN = 1, CAPTAIN = 14;

function expectHonest(sim: VillageSim, label = ''): void {
  expect(coinTotal(sim.state), `coin total ${label}`).toBe(sim.coinExpected);
  const drift = auditGoods(sim.state);
  for (const g of GOODS) expect(drift[g], `goods audit: ${g} ${label}`).toBe(0);
  expect(anyNegative(sim.state), `negative ${label}`).toBe(false);
}

function runTo(sim: VillageSim, mod: number): void {
  let guard = 0;
  do {
    sim.tick(1);
    if (++guard > 2 * DAY) throw new Error('runTo overran');
  } while (minuteOfDay(sim.state.minute) !== mod);
}

function runUntil(sim: VillageSim, pred: (e: SimEvent) => boolean, limit: number, what: string): SimEvent[] {
  const seen: SimEvent[] = [];
  for (let i = 0; i < limit; i++) {
    sim.tick(1);
    const ev = sim.drainEvents();
    seen.push(...ev);
    if (ev.some(pred)) return seen;
    expect(coinTotal(sim.state)).toBe(sim.coinExpected);
  }
  throw new Error(`timed out waiting for: ${what}`);
}

/** A village at 09:00 on day 1 with a player who has some coin (earned from the treasury, not minted). */
function morning(seed = 1): VillageSim {
  const sim = createVillageSim({ seed });
  runTo(sim, 540);
  sim.transfer(TREASURY, PLAYER, 60, 'test purse');
  sim.drainEvents();
  return sim;
}

describe('justice: closed-loop coin', () => {
  it('transfer never creates or destroys coin, and never moves more than the purse holds', () => {
    const sim = morning();
    expect(sim.transfer(PLAYER, 3, 25, 'gift')).toBe(25);
    expect(sim.transfer(PLAYER, 3, 1000, 'gift')).toBe(35);
    expect(sim.state.player.coin).toBe(0);
    expect(sim.transfer(PLAYER, 3, 5, 'gift')).toBe(0);
    expect(sim.transfer(3, TREASURY, 7.9, 'fine')).toBe(7);
    expect(sim.transfer(3, 3, 5, 'self')).toBe(0);
    expect(sim.transfer(99, PLAYER, 5, 'ghost')).toBe(0);
    expect(sim.transfer(PLAYER, NOBODY, 5, 'void')).toBe(0);
    expect(sim.transfer(2, 4, -5, 'negative')).toBe(0);
    expectHonest(sim);
    const moved = sim.drainEvents().filter((e) => e.type === 'coinMoved');
    expect(moved.length).toBe(3);
  });
});

describe('justice: a crime report becomes a hearing at the Pavilion', () => {
  it('summons the magistrate, a guard and the accused; convicts on strong evidence; fines into the treasury; jails', () => {
    const sim = morning();
    const S = sim.state;
    const before = S.treasury, wen = S.villagers[WEN].coin;
    const id = sim.fileCase({ suspect: WEN, charge: 'skimming', label: 'skimming the wage chest', severity: 70, evidence: 80, reporter: PLAYER, restitution: 6 });
    expect(id).toBe(1);
    expect(sim.snapshot().justice.cases[0].state).toBe('pending');

    const ev = runUntil(sim, (e) => e.type === 'courtOpened', 200, 'the hearing to open');
    const summons = ev.find((e) => e.type === 'courtSummons');
    expect(summons && summons.type === 'courtSummons' && summons.magistrate).toBe(ELDER);
    const c = S.justice.cases[0];
    expect(S.villagers[c.bailiff].role).toBe('guard');
    // Headless villagers walk at sim speed: by the gavel the three of them stand in the hall.
    for (const vid of [ELDER, WEN, c.bailiff]) {
      expect(S.villagers[vid].planKind, S.villagers[vid].name).toBe('court');
      const v = S.villagers[vid];
      expect(v.at === 'hall' || (v.travel && v.travel.place) === 'hall', `${v.name} at/bound for the hall`).toBe(true);
    }
    expect(S.villagers[WEN].at).toBe('hall');
    expect(sim.snapshot().villagers[WEN].action).toBe('At the hearing');

    const after = runUntil(sim, (e) => e.type === 'verdict', 60, 'the verdict');
    const verdict = after.find((e) => e.type === 'verdict');
    if (!verdict || verdict.type !== 'verdict') throw new Error('no verdict');
    expect(verdict.verdict).toBe('guilty');
    const fine = Math.min(wen, 28 + 6);
    expect(verdict.fine).toBe(fine);
    expect(S.treasury).toBe(before + fine);
    expect(S.villagers[WEN].coin).toBe(wen - fine);
    expect(verdict.jailMin).toBeGreaterThan(0);
    expect(S.justice.inmates.map((m) => m.vid)).toEqual([WEN]);
    expectHonest(sim, 'after the verdict');

    // He is marched to the Watchtower cell and stays there.
    sim.tick(40);
    expect(S.villagers[WEN].planKind).toBe('jailed');
    expect(S.villagers[WEN].at).toBe('barracks');
    expect(S.villagers[WEN].action).toBe('jailed');
    expect(sim.snapshot().justice.inmates[0].name).toBe('Steward Wen Zhu');
    // The magistrate and the guard went back to their day.
    expect(S.villagers[ELDER].planKind).not.toBe('court');

    // ...and walks free when the sentence is served.
    const out = runUntil(sim, (e) => e.type === 'released', 700, 'release');
    const rel = out.find((e) => e.type === 'released');
    expect(rel && rel.type === 'released' && rel.reason).toBe('served');
    expect(S.justice.inmates.length).toBe(0);
    sim.tick(30);
    expect(S.villagers[WEN].planKind).not.toBe('jailed');
    expectHonest(sim, 'after release');
  });

  it('acquits on thin evidence and takes no coin', () => {
    const sim = morning();
    const coin = sim.state.villagers[8].coin;
    sim.fileCase({ suspect: 8, charge: 'theft', label: 'pinching a loaf', severity: 30, evidence: 10 });
    const ev = runUntil(sim, (e) => e.type === 'verdict', 300, 'verdict');
    const v = ev.find((e) => e.type === 'verdict');
    expect(v && v.type === 'verdict' && v.verdict).toBe('acquitted');
    expect(sim.state.villagers[8].coin).toBe(coin);
    expect(sim.state.justice.inmates.length).toBe(0);
    expect(sim.state.justice.acquittals).toBe(1);
  });

  it('a minor charge is a fine only; an empty purse means the cell instead', () => {
    const sim = morning();
    const S = sim.state;
    sim.fileCase({ suspect: 9, charge: 'vandalism', label: 'smashing a lantern', severity: 12, evidence: 90 });
    runUntil(sim, (e) => e.type === 'verdict', 300, 'verdict');
    expect(S.justice.inmates.length).toBe(0);
    expect(S.justice.cases[0].finePaid).toBe(5);

    sim.transfer(10, TREASURY, S.villagers[10].coin, 'emptied');
    sim.fileCase({ suspect: 10, charge: 'vandalism', label: 'smashing a lantern', severity: 25, evidence: 90 });
    runUntil(sim, (e) => e.type === 'verdict', 300, 'second verdict');
    expect(S.justice.inmates.map((m) => m.vid)).toEqual([10]);
    expectHonest(sim);
  });

  it('a second report against the same suspect strengthens the open case instead of opening another', () => {
    const sim = morning();
    const a = sim.fileCase({ suspect: 5, charge: 'theft', label: 'pinching grain', severity: 30, evidence: 30 });
    const b = sim.fileCase({ suspect: 5, charge: 'assault', label: 'a brawl in the fields', severity: 60, evidence: 20 });
    expect(b).toBe(a);
    const c = sim.state.justice.cases[0];
    expect(sim.state.justice.cases.length).toBe(1);
    expect(c.evidence).toBe(40);
    expect(c.charge).toBe('assault');
  });

  it('a case filed after hours waits for the morning session; the Captain judges the Elder', () => {
    const sim = morning();
    runTo(sim, 1300);
    sim.fileCase({ suspect: ELDER, charge: 'bribery', label: 'selling verdicts', severity: 40, evidence: 90 });
    const c = sim.state.justice.cases[0];
    expect(minuteOfDay(c.summonsAt)).toBe(480);
    const ev = runUntil(sim, (e) => e.type === 'courtSummons', DAY, 'summons');
    const s = ev.find((e) => e.type === 'courtSummons');
    expect(s && s.type === 'courtSummons' && s.magistrate).toBe(CAPTAIN);
  });

  it('blowing out the cell bars frees every inmate; nobody can be held until they are rebuilt', () => {
    const sim = morning();
    const S = sim.state;
    sim.fileCase({ suspect: WEN, charge: 'skimming', label: 'skimming', severity: 80, evidence: 90 });
    runUntil(sim, (e) => e.type === 'jailed', 300, 'jailing');
    sim.report({ type: 'jailBars', intact: false });
    const ev = sim.drainEvents();
    expect(ev.some((e) => e.type === 'released' && e.who === WEN && e.reason === 'escape')).toBe(true);
    expect(S.justice.inmates.length).toBe(0);
    expect(sim.snapshot().justice.barsBroken).toBe(true);
    sim.report({ type: 'jailBars', intact: true });
    expect(S.justice.barsBroken).toBe(false);
  });

  it('survives a save / load in the middle of a hearing', () => {
    const sim = morning();
    sim.fileCase({ suspect: WEN, charge: 'skimming', label: 'skimming', severity: 70, evidence: 80 });
    runUntil(sim, (e) => e.type === 'courtOpened', 200, 'hearing');
    const twin = restoreVillageSim(sim.serialize());
    sim.tick(600);
    twin.tick(600);
    expect(twin.hash()).toBe(sim.hash());
    expect(twin.state.justice.convictions).toBe(1);
  });
});

describe('justice: the player and the guards', () => {
  it('quotes nothing while calm; a WANTED player can pay the fine (coin -> treasury) and the heat is gone', () => {
    const sim = morning();
    const S = sim.state;
    expect(sim.fineQuote().wanted).toBe(false);
    expect(sim.playerPayFine()).toBe(false);
    expect(sim.playerSurrender()).toBe(false);
    sim.addHeat(80);
    const q = sim.fineQuote();
    expect(q).toMatchObject({ wanted: true, jailed: false, fine: 40, jailMin: 140, canPay: true });
    const treasury = S.treasury;
    expect(sim.playerPayFine()).toBe(true);
    expect(S.player.coin).toBe(20);
    expect(S.treasury).toBe(treasury + 40);
    expect(S.crime.heat).toBe(0);
    expect(S.crime.level).toBe('calm');
    expectHonest(sim);
  });

  it('surrendering without the coin means a short sentence that can be waited out', () => {
    const sim = morning();
    const S = sim.state;
    sim.transfer(PLAYER, TREASURY, 60, 'broke');
    sim.addHeat(70);
    expect(sim.fineQuote().canPay).toBe(false);
    expect(sim.playerPayFine()).toBe(false);
    expect(sim.playerSurrender()).toBe(true);
    expect(S.crime.heat).toBe(0);
    const snap = sim.snapshot().justice.player;
    expect(snap).toMatchObject({ status: 'jailed', leftMin: 130, fineDue: 35 });
    const ev = runUntil(sim, (e) => e.type === 'released', 200, 'release');
    expect(ev.some((e) => e.type === 'released' && e.who === PLAYER && e.reason === 'served')).toBe(true);
    expect(S.justice.player.status).toBe('free');
    expect(S.justice.player.served).toBe(1);
  });

  it('a jailed player can buy the door open', () => {
    const sim = morning();
    sim.addHeat(100);
    sim.report({ type: 'playerCaught' });
    expect(sim.state.justice.player).toMatchObject({ status: 'jailed', reason: 'caught', fineDue: 50 });
    expect(sim.fineQuote()).toMatchObject({ jailed: true, fine: 50, canPay: true });
    expect(sim.playerPayFine()).toBe(true);
    expect(sim.state.justice.player.status).toBe('free');
    expect(sim.state.player.coin).toBe(10);
    expectHonest(sim);
  });

  it('being beaten down while not wanted is just a beating', () => {
    const sim = morning();
    sim.addHeat(10);
    sim.report({ type: 'playerCaught' });
    expect(sim.state.justice.player.status).toBe('free');
    expect(sim.state.crime.heat).toBe(0);
  });

  it('breaking out unseen ends the sentence; seen by a guard it is WANTED all over again', () => {
    const a = morning();
    a.addHeat(80);
    a.playerSurrender();
    expect(a.playerBreakout(false)).toBe(true);
    expect(a.state.crime.level).toBe('calm');
    expect(a.state.justice.player.escapes).toBe(1);
    expect(a.playerBreakout(false)).toBe(false);

    const b = morning();
    b.addHeat(80);
    b.playerSurrender();
    b.drainEvents();
    expect(b.playerBreakout(true)).toBe(true);
    expect(b.state.crime.level).toBe('hostile');
    expect(b.drainEvents().some((e) => e.type === 'released' && e.reason === 'escape')).toBe(true);
  });

  it('a bribe moves coin to the guard (not out of the world) and cools the heat', () => {
    const sim = morning();
    const S = sim.state;
    sim.addHeat(40);
    const guard = S.villagers[CAPTAIN].coin;
    expect(sim.playerBribe(3, 10)).toBe(0); // the blacksmith is not a guard
    expect(sim.playerBribe(CAPTAIN, 10)).toBe(10);
    expect(S.villagers[CAPTAIN].coin).toBe(guard + 10);
    expect(S.crime.heat).toBe(10);
    expect(S.crime.level).toBe('calm');
    expect(S.justice.player.bribesPaid).toBe(10);
    expectHonest(sim);
  });

  it('a world reset opens the cell', () => {
    const sim = morning();
    sim.addHeat(80);
    sim.playerSurrender();
    sim.report({ type: 'jailBars', intact: false });
    sim.report({ type: 'worldReset' });
    expect(sim.state.justice.player.status).toBe('free');
    expect(sim.state.justice.barsBroken).toBe(false);
  });
});

describe('the Chief: three roads to the seat', () => {
  it('starts with Elder Bai in the seat and the steward waiting for his day', () => {
    const sim = createVillageSim({ seed: 1 });
    const o = sim.snapshot().office;
    expect(o.holderName).toBe('Elder Bai Songhe');
    expect(o.playerIsChief).toBe(false);
    expect(o.petition.ok).toBe(false);
    expect(o.petition.reason).toMatch(/standing/);
  });

  it('road 1 - earned trust: with standing, a petition calls a vote and the village elects the player', () => {
    const sim = morning();
    const S = sim.state;
    S.player.standing = 20;
    expect(sim.playerPetition().ok).toBe(true);
    expect(sim.playerPetition().ok).toBe(false); // one vote at a time
    const called = sim.drainEvents().find((e) => e.type === 'electionCalled');
    expect(called && called.type === 'electionCalled' && called.candidates).toEqual([ELDER, PLAYER]);
    const ev = runUntil(sim, (e) => e.type === 'electionHeld', 200, 'the vote');
    const held = ev.find((e) => e.type === 'electionHeld');
    if (!held || held.type !== 'electionHeld') throw new Error('no vote');
    expect(held.winner).toBe(PLAYER);
    expect(held.tally.reduce((n, t) => n + t.votes, 0)).toBe(17);
    expect(S.office.holder).toBe(PLAYER);
    expect(ev.some((e) => e.type === 'chiefChanged' && e.holder === PLAYER)).toBe(true);
    expect(sim.snapshot().office.playerIsChief).toBe(true);
  });

  it('a stranger with no standing cannot even call the vote; a disliked one loses it and must wait', () => {
    const sim = morning();
    expect(sim.playerPetition().ok).toBe(false);
    sim.state.player.standing = 6;
    expect(sim.playerPetition().ok).toBe(true);
    runUntil(sim, (e) => e.type === 'electionHeld', 200, 'the vote');
    expect(sim.state.office.holder).toBe(ELDER);
    expect(sim.petitionCheck().reason).toMatch(/just voted/);
  });

  it('real ballots from the social bridge decide the vote when supplied', () => {
    const sim = morning();
    sim.state.player.standing = 6;
    sim.playerPetition();
    const ballots = sim.state.villagers.map((_, i) => (i < 10 ? PLAYER : ELDER));
    expect(sim.castBallots(ballots)).toBe(true);
    const ev = runUntil(sim, (e) => e.type === 'electionHeld', 200, 'the vote');
    const held = ev.find((e) => e.type === 'electionHeld');
    expect(held && held.type === 'electionHeld' && held.tally).toEqual([{ who: ELDER, votes: 7 }, { who: PLAYER, votes: 10 }]);
    expect(sim.state.office.holder).toBe(PLAYER);
  });

  it('road 2 - the Elder steps down in your favour', () => {
    const sim = morning();
    expect(sim.abdicate(PLAYER)).toBe(true);
    expect(sim.state.office.holder).toBe(PLAYER);
    expect(sim.snapshot().office.history.map((h) => h.holder)).toEqual(['Elder Bai Songhe', 'You']);
    expect(sim.abdicate(PLAYER)).toBe(false);
  });

  it('road 3 - exposing the steward shakes the seat: an emergency vote needs no standing', () => {
    const sim = morning();
    const S = sim.state;
    sim.fileCase({ suspect: WEN, charge: 'skimming', label: 'skimming the wage chest', severity: 70, evidence: 90, reporter: PLAYER });
    runUntil(sim, (e) => e.type === 'verdict', 300, 'verdict');
    expect(S.office.scandal).toBe(true);
    expect(S.office.rivalDay).toBe(0);
    expect(sim.petitionCheck()).toMatchObject({ ok: true });
    sim.playerPetition();
    expect(S.office.election && S.office.election.reason).toBe('scandal');
    S.player.standing = 4;
    const ev = runUntil(sim, (e) => e.type === 'electionHeld', 200, 'the emergency vote');
    const held = ev.find((e) => e.type === 'electionHeld');
    expect(held && held.type === 'electionHeld' && held.winner).toBe(PLAYER);
    expect(S.office.scandal).toBe(false);
  });

  it('a convicted Chief loses the seat at once and the village votes without him', () => {
    const sim = morning();
    const S = sim.state;
    sim.fileCase({ suspect: ELDER, charge: 'bribery', label: 'selling verdicts', severity: 80, evidence: 95, reporter: PLAYER });
    const ev = runUntil(sim, (e) => e.type === 'electionCalled', 300, 'the emergency vote');
    expect(ev.some((e) => e.type === 'chiefChanged' && e.holder === NOBODY)).toBe(true);
    const called = ev.find((e) => e.type === 'electionCalled');
    expect(called && called.type === 'electionCalled' && called.candidates).toEqual([PLAYER, WEN]);
    runUntil(sim, (e) => e.type === 'electionHeld', 200, 'the vote');
    expect([PLAYER, WEN]).toContain(S.office.holder);
  });

  it('the steward angles for the seat by himself; a jailed steward cannot', () => {
    const sim = createVillageSim({ seed: 2 });
    const ev = runUntil(sim, (e) => e.type === 'electionCalled', 6 * DAY, "Wen Zhu's challenge");
    const called = ev.find((e) => e.type === 'electionCalled');
    expect(called && called.type === 'electionCalled' && called).toMatchObject({ reason: 'ambition', calledBy: WEN, candidates: [ELDER, WEN] });
    // The player may put their own name forward in a vote someone else called.
    expect(sim.playerStand()).toBe(true);
    expect(sim.state.office.election!.candidates).toEqual([ELDER, WEN, PLAYER]);
    runUntil(sim, (e) => e.type === 'electionHeld', 200, 'the vote');
    expect(sim.state.office.holder).toBe(ELDER); // a content village keeps its Elder
    expect(sim.state.office.rivalDay).toBeGreaterThan(5);
  });

  it('if the steward does win, he helps himself to a heavier tax - and a petition can unseat him', () => {
    const sim = morning();
    const S = sim.state;
    sim.callElection('ambition', WEN, [ELDER, WEN]);
    sim.castBallots(S.villagers.map(() => WEN));
    runUntil(sim, (e) => e.type === 'electionHeld', 200, 'the vote');
    expect(S.office.holder).toBe(WEN);
    expect(S.taxRate).toBe(4);
    runTo(sim, 361); // the 06:00 treasury rule does not undo a decree
    expect(S.taxRate).toBe(4);
    S.player.standing = 30;
    expect(sim.playerPetition().ok).toBe(true);
    runUntil(sim, (e) => e.type === 'electionHeld', 200, 'the vote');
    expect(S.office.holder).toBe(PLAYER);
    expect(S.office.taxOverride).toBe(-1);
  });
});

describe('the Chief: powers of the seat', () => {
  function chief(): VillageSim {
    const sim = morning();
    sim.abdicate(PLAYER);
    sim.drainEvents();
    return sim;
  }

  it('none of the powers work without the seat', () => {
    const sim = morning();
    expect(sim.chiefSetTax(5)).toBe(false);
    expect(sim.chiefBounty('wood', true)).toBe(false);
    expect(sim.chiefPardon(WEN)).toBe(false);
    expect(sim.chiefSentence(WEN, 60)).toBe(false);
    expect(sim.chiefCommission({ prefabId: 900, name: 'Tea Stall', x: 150, z: 150, voxels: 300 }).ok).toBe(false);
  });

  it('decrees the head tax anywhere from 0 to 5, and the wage table really collects it', () => {
    const sim = chief();
    const S = sim.state;
    expect(sim.chiefSetTax(9)).toBe(true);
    expect(S.taxRate).toBe(5);
    const before = S.stats.taxCollected;
    runTo(sim, 1260); // through the evening wage table
    const paidHeads = S.villagers.filter((v) => v.taxDay === 1).length;
    expect(paidHeads).toBeGreaterThan(10);
    expect(S.stats.taxCollected - before).toBe(paidHeads * 5);
    expectHonest(sim, 'tax 5');

    expect(sim.chiefSetTax(0)).toBe(true);
    const mid = S.stats.taxCollected;
    runTo(sim, 1260);
    expect(S.stats.taxCollected).toBe(mid);
    expect(sim.chiefSetTax(-1)).toBe(true);
    runTo(sim, 361);
    expect([1, 2, 3]).toContain(S.taxRate);
    expectHonest(sim, 'tax 0');
  });

  it('a posted bounty pays the wanted rate at the barn and shows on the Needs Board', () => {
    const sim = chief();
    const plain = sim.jobOffers().find((o) => o.job === 'chop')!;
    expect(plain.bounty).toBe(false);
    expect(sim.chiefBounty('wood', true)).toBe(true);
    expect(sim.chiefBounty('wood', true)).toBe(false);
    expect(sim.chiefBounty('bread', true)).toBe(false);
    expect(sim.jobOffers().find((o) => o.job === 'chop')!.bounty).toBe(true);
    expect(sim.snapshot().wants.some((w) => /Chief's bounty/.test(w.text))).toBe(true);
    expect(sim.chiefBounty('wood', false)).toBe(true);
    expect(sim.jobOffers().find((o) => o.job === 'chop')!.bounty).toBe(false);
  });

  it('pardons a jailed villager, or lengthens the sentence', () => {
    const sim = chief();
    const S = sim.state;
    sim.fileCase({ suspect: WEN, charge: 'skimming', label: 'skimming', severity: 70, evidence: 90 });
    runUntil(sim, (e) => e.type === 'jailed', 300, 'jailing');
    const until = S.justice.inmates[0].until;
    expect(sim.chiefSentence(WEN, 120)).toBe(true);
    expect(S.justice.inmates[0].until).toBe(until + 120);
    expect(sim.chiefPardon(WEN)).toBe(true);
    expect(S.justice.inmates.length).toBe(0);
    expect(sim.chiefPardon(WEN)).toBe(false);
    sim.tick(30);
    expect(S.villagers[WEN].planKind).not.toBe('jailed');
  });

  it('a pardon also throws out a case that has not been heard', () => {
    const sim = chief();
    sim.fileCase({ suspect: 7, charge: 'theft', label: 'pinching grain', severity: 30, evidence: 90 });
    expect(sim.chiefPardon(7)).toBe(true);
    expect(sim.state.justice.cases[0]).toMatchObject({ state: 'closed', verdict: 'pardoned' });
    sim.tick(200);
    expect(sim.state.justice.convictions).toBe(0);
  });

  it('commissions a building: a construct job opens, builders haul wood and raise it, the order completes', () => {
    const sim = chief();
    const S = sim.state;
    const wood = S.audit.consumed.wood;
    expect(sim.commissionCheck(999999).ok).toBe(false);
    const r = sim.chiefCommission({ prefabId: 900, name: 'Roadside Tea Stall', x: 150, z: 150, voxels: 600 });
    expect(r.ok).toBe(true);
    expect(S.jobs.length).toBe(1);
    expect(S.jobs[0]).toMatchObject({ mode: 'construct', prefabId: 900, missing: 600 });
    expect(sim.chiefCommission({ prefabId: 901, name: 'Another', x: 160, z: 150, voxels: 100 }).ok).toBe(false);
    expect(sim.snapshot().office.commissions).toEqual([{ id: 1, name: 'Roadside Tea Stall', state: 'building', voxels: 600 }]);

    let sawBuilder = false;
    const ev: SimEvent[] = [];
    for (let i = 0; i < 2 * DAY && !ev.some((e) => e.type === 'commissionDone'); i++) {
      sim.tick(1);
      ev.push(...sim.drainEvents());
      if (S.villagers.some((v) => v.role === 'builder' && v.action === 'repair' && v.jobId === 1)) sawBuilder = true;
    }
    expect(ev.some((e) => e.type === 'commissionDone')).toBe(true);
    expect(sawBuilder).toBe(true);
    expect(ev.some((e) => e.type === 'jobClosed' && e.job.mode === 'construct' && !e.forced)).toBe(true);
    expect(S.audit.consumed.wood - wood).toBeGreaterThanOrEqual(8); // 600 voxels at 60 per log (minus scraps)
    expect(sim.snapshot().office.commissions[0].state).toBe('done');
    expect(sim.snapshot().jobs.length).toBe(0);
    expect(sim.commissionCheck(100).ok).toBe(true);
    expectHonest(sim, 'after construction');
  });
});

describe('justice + office: the books stay balanced through a month of trouble', () => {
  it('30 days of fines, bribes, jailings, decreed taxes, votes and building orders', () => {
    const sim = createVillageSim({ seed: 3 });
    const S = sim.state;
    let cases = 0;
    for (let day = 1; day <= 30; day++) {
      runTo(sim, 600);
      if (day % 2 === 0) {
        cases++;
        sim.fileCase({ suspect: (day * 5) % 17, charge: 'theft', label: 'light fingers', severity: 20 + ((day * 13) % 70), evidence: (day * 29) % 100 });
      }
      if (day % 3 === 0) {
        sim.addHeat(70);
        if (!sim.playerPayFine()) sim.playerSurrender();
      }
      if (day % 5 === 0) {
        sim.addHeat(30);
        sim.playerBribe(CAPTAIN, 3);
      }
      if (day === 6) sim.abdicate(PLAYER);
      if (day >= 6 && S.office.holder === PLAYER) {
        sim.chiefSetTax(day % 6);
        if (day % 7 === 0) sim.chiefCommission({ prefabId: 900 + day, name: `Order ${day}`, x: 150, z: 150, voxels: 400 });
      }
      if (day === 20) sim.callElection('ambition', WEN, [PLAYER, WEN, ELDER]);
      sim.transfer(TREASURY, PLAYER, 10, 'stipend');
      runTo(sim, 0);
      sim.drainEvents();
      expectHonest(sim, `day ${day}`);
    }
    expect(cases).toBe(15);
    expect(S.justice.convictions + S.justice.acquittals).toBe(15);
    expect(S.justice.finesCollected).toBeGreaterThan(0);
    expect(S.stats.meals).toBeGreaterThan(30 * 17);
  });
});
