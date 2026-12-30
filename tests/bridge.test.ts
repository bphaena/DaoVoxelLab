/**
 * Step 3: the sim <-> social bridge, headless.
 *  - one cast, one purse, one clock
 *  - world -> social (witnessed deeds) and social -> world (reports, heat, duels, barks)
 *  - crime -> trial -> jail -> breakout, end to end through both engines
 *  - closed-loop coin across fines, bribes, gifts and decreed taxes
 *  - the Chief's seat decided by what villagers actually think
 *  - a 100-day soak with the society and the economy running together
 */
import { describe, expect, it } from 'vitest';
import {
  CAST, DAY, GOODS, PLAYER, TREASURY, anyNegative, auditGoods, coinTotal, createVillageSim, minuteOfDay, restoreVillageSim,
} from '../src/sim';
import type { SimEvent, VillageSim } from '../src/sim';
import { SocialBridge, partyOf, personOf } from '../src/bridge';
import type { BridgeEvent } from '../src/bridge';
import { adjustTie, factText, knows, learnFact, peekTie } from '../src/social';
import type { Fact } from '../src/social';

const ELDER = 0, WEN = 1, BAKER = 2, HU = 4, CAPTAIN = 14, LUO = 15;

function expectHonest(b: SocialBridge, label = ''): void {
  const sim = b.sim;
  expect(coinTotal(sim.state), `coin total ${label}`).toBe(sim.coinExpected);
  const drift = auditGoods(sim.state);
  for (const g of GOODS) expect(drift[g], `goods audit: ${g} ${label}`).toBe(0);
  expect(anyNegative(sim.state), `negative ${label}`).toBe(false);
}

/** Every social purse equals the sim purse it mirrors. */
function expectMirrored(b: SocialBridge): void {
  const S = b.sim.state;
  b.suggestions(0); // any social call mirrors first
  expect(b.social.people[0].coin).toBe(S.player.coin);
  for (let i = 0; i < S.villagers.length; i++) expect(b.social.people[i + 1].coin, S.villagers[i].name).toBe(S.villagers[i].coin);
}

function make(seed = 1): SocialBridge {
  return new SocialBridge(createVillageSim({ seed }));
}

/** Run to minute-of-day `mod`, collecting sim events on the way. */
function runTo(b: SocialBridge, mod: number): SimEvent[] {
  const seen: SimEvent[] = [];
  let guard = 0;
  do {
    b.sim.tick(1);
    const ev = b.sim.drainEvents();
    seen.push(...ev);
    b.ingest(ev);
    b.sync();
    if (++guard > 2 * DAY) throw new Error('runTo overran');
  } while (minuteOfDay(b.sim.state.minute) !== mod);
  return seen;
}

function runUntil(b: SocialBridge, pred: (e: SimEvent) => boolean, limit: number, what: string): SimEvent[] {
  const seen: SimEvent[] = [];
  for (let i = 0; i < limit; i++) {
    b.sim.tick(1);
    const ev = b.sim.drainEvents();
    seen.push(...ev);
    b.ingest(ev);
    b.sync();
    if (ev.some(pred)) return seen;
  }
  throw new Error(`timed out waiting for: ${what}`);
}

function skimFact(b: SocialBridge): Fact {
  const f = b.social.facts.find((x) => x.verb === 'skims' && x.subject === personOf(WEN));
  if (!f) throw new Error('no skimming secret in the cast');
  return f;
}

function of<T extends BridgeEvent['type']>(events: BridgeEvent[], type: T): Extract<BridgeEvent, { type: T }>[] {
  return events.filter((e) => e.type === type) as Extract<BridgeEvent, { type: T }>[];
}

describe('bridge: one cast, one purse, one place', () => {
  it('the 17 villagers are the same people on both sides: names, roles, homes, workplaces', () => {
    const b = make();
    const S = b.sim.state, soc = b.social;
    expect(soc.people.length).toBe(18);
    expect(soc.people[0].isPlayer).toBe(true);
    for (let i = 0; i < CAST.length; i++) {
      const v = S.villagers[i], p = soc.people[personOf(i)];
      expect(p.name).toBe(v.name);
      expect(p.home).toBe(v.home);
      expect(p.work).toBe(v.work);
      expect(p.isGuard).toBe(v.role === 'guard');
      expect(partyOf(p.id)).toBe(i);
    }
    expect(personOf(PLAYER)).toBe(0);
  });

  it('wallets are the sim wallets from the first minute, whatever the social cast was written with', () => {
    const b = make();
    expectMirrored(b);
    expectHonest(b);
  });

  it('everyone is where the sim says they are; people on the road are alone', () => {
    const b = make();
    runTo(b, 600);
    b.suggestions(0);
    const S = b.sim.state;
    let onRoad = 0;
    for (let i = 0; i < S.villagers.length; i++) {
      const v = S.villagers[i], p = b.social.people[i + 1];
      if (v.at === null) {
        onRoad++;
        expect(p.at).toBe('road');
        expect(p.group).toBe(-1 - p.id);
      } else {
        expect(p.at).toBe(v.at === 'board' ? 'plaza' : v.at);
      }
    }
    expect(onRoad).toBeLessThan(17);
    // Supper: the inn fills up and sits in tables of four.
    runTo(b, 1125);
    b.suggestions(0);
    const tables = new Set(b.social.people.filter((p) => !p.isPlayer && p.at === 'inn').map((p) => p.group));
    expect(b.social.phase).toBe('evening');
    expect(tables.size).toBeGreaterThanOrEqual(2);
  });

  it('villagers take their social turns on the sim clock: talk events come out, the chronicle fills', () => {
    const b = make();
    const talks: BridgeEvent[] = [];
    for (let d = 0; d < 2; d++) {
      runTo(b, 0);
      talks.push(...b.drain());
    }
    expect(b.stats.turnsTaken).toBeGreaterThan(30);
    const t = of(talks, 'talk');
    expect(t.length).toBeGreaterThan(10);
    expect(t[0].said.length).toBeGreaterThan(0);
    expect(b.social.chronicle.length).toBeGreaterThan(10);
    expect(b.social.day).toBe(3);
    expectHonest(b);
  });

  it('nobody takes a turn asleep, knocked out, in court, in the cell, or with nobody to talk to', () => {
    const b = make();
    runTo(b, 180); // 03:00
    const before = b.stats.turnsTaken;
    b.advance(120);
    expect(b.stats.turnsTaken).toBe(before);
  });
});

describe('bridge: world -> social (real witnesses)', () => {
  it('a blown-up bakery is known to exactly the witnesses named; nobody saw = nobody knows', () => {
    const b = make();
    runTo(b, 600);
    expect(b.placeDamaged('bakery', 80, [BAKER])).toBe(true);
    const f = b.social.facts.find((x) => x.verb === 'blew_up')!;
    expect(factText(b.social, f)).toMatch(/blew up/);
    expect(knows(b.social, personOf(BAKER), f.id)).toBe(true);
    expect(knows(b.social, personOf(ELDER), f.id)).toBe(false);
    expect(peekTie(b.social, personOf(BAKER), 0).trust).toBeLessThan(0);
    expect(b.sim.state.crime.heat).toBe(0); // no guard saw it: the sim has not been told
    // The same wound reported again is the same deed.
    expect(b.placeDamaged('bakery', 80, [BAKER])).toBe(false);

    const c = make();
    runTo(c, 600);
    c.placeDamaged('forge', 80, []);
    const g = c.social.facts.find((x) => x.verb === 'blew_up')!;
    expect(g.knowerIds.size).toBe(1);
  });

  it('a guard who sees it reports it on the spot: heat in the sim, a crime report out', () => {
    const b = make();
    runTo(b, 600);
    b.placeDamaged('bakery', 80, [BAKER, CAPTAIN]);
    const ev = b.drain();
    const rep = of(ev, 'crimeReport');
    expect(rep.length).toBe(1);
    expect(rep[0]).toMatchObject({ suspect: PLAYER, guard: CAPTAIN, caseId: -1 });
    expect(of(ev, 'heat').length).toBe(1);
    expect(b.sim.state.crime.heat).toBe(60);
    expect(b.sim.state.crime.level).toBe('hostile');
  });

  it('smashing the Magistrate desk is a crime of its own; a repair makes the damage good', () => {
    const b = make();
    runTo(b, 600);
    expect(b.propSmashed('hall', "the Magistrate's desk", [ELDER, WEN])).toBe(true);
    const f = b.social.facts.find((x) => x.detail === "the Magistrate's desk")!;
    expect(factText(b.social, f)).toMatch(/smashed the Magistrate's desk in the Jade Cloud Pavilion/);
    expect(knows(b.social, personOf(ELDER), f.id)).toBe(true);
    const trust = peekTie(b.social, personOf(ELDER), 0).trust;
    expect(trust).toBeLessThan(0);

    b.placeDamaged('hall', 40, [ELDER]);
    expect(b.placeRepaired('hall', [ELDER, WEN])).toBe(true);
    const fixed = b.social.facts.find((x) => x.verb === 'repaired')!;
    expect(knows(b.social, personOf(WEN), fixed.id)).toBe(true);
    expect(b.social.facts.filter((x) => x.verb === 'needs_repair' && !x.resolved).length).toBe(0);
  });

  it('deeds the village saw raise the player in their eyes: raid defence, the Stone Guardian, honest work', () => {
    const b = make();
    runTo(b, 600);
    const all = b.sim.state.villagers.map((v) => v.id);
    b.raidRepelled(all);
    b.monsterSlain('the Stone Guardian', [CAPTAIN, LUO]);
    expect(b.jobDone('hauled a full load into the barn', [12, 13])).toBe(true);
    expect(b.jobDone('hauled a full load into the barn', [12, 13])).toBe(false);
    expect(peekTie(b.social, personOf(CAPTAIN), 0).respect).toBeGreaterThan(20);
    expect(b.social.facts.some((x) => x.verb === 'slew' && x.detail === 'the Stone Guardian')).toBe(true);
    expect(b.social.chronicle.some((c) => /hauled a full load/.test(c.text))).toBe(true);
    expect(b.support().backers).toBeGreaterThanOrEqual(0);
  });

  it('striking a villager in front of others is remembered by the victim and the onlookers', () => {
    const b = make();
    runTo(b, 600);
    b.assault(BAKER, [3]);
    const f = b.social.facts.find((x) => x.verb === 'assaulted')!;
    expect(knows(b.social, personOf(BAKER), f.id)).toBe(true);
    expect(knows(b.social, personOf(3), f.id)).toBe(true);
    expect(b.stance(BAKER)).toBe('hostile');
  });
});

describe('bridge: conversation moves real coin', () => {
  it('a gift of coins to a villager is a sim transfer; the books stay balanced', () => {
    const b = make();
    runTo(b, 600);
    b.sim.transfer(TREASURY, PLAYER, 40, 'test purse');
    const before = b.sim.state.villagers[BAKER].coin;
    const sug = b.suggestions(BAKER);
    expect(sug.quick.length).toBeGreaterThanOrEqual(3);
    expect(sug.composer.offers).toContain('coins');
    const r = b.say(BAKER, { verb: 'offer', what: 'coins', amount: 10 }, { witnesses: [] });
    expect(r.parts.length).toBeGreaterThan(0);
    expect(b.sim.state.player.coin).toBe(30);
    expect(b.sim.state.villagers[BAKER].coin).toBe(before + 10);
    expectHonest(b);
    expectMirrored(b);
  });

  it('you cannot give coin you do not have', () => {
    const b = make();
    runTo(b, 600);
    const before = b.sim.state.villagers[BAKER].coin;
    b.say(BAKER, { verb: 'offer', what: 'coins', amount: 10 });
    expect(b.sim.state.villagers[BAKER].coin).toBe(before);
    expect(b.sim.state.player.coin).toBe(0);
    expectHonest(b);
  });

  it('what is said in earshot is overheard; pulled aside it is not', () => {
    const a = make();
    runTo(a, 600);
    const r1 = a.say(BAKER, { verb: 'mock', target: 'greed', publicly: true }, { witnesses: [3, 4] });
    expect(r1.witnesses.sort()).toEqual([personOf(3), personOf(4)]);
    const r2 = a.say(BAKER, { verb: 'mock', target: 'greed', publicly: true }, { private: true, witnesses: [3, 4] });
    expect(r2.witnesses).toEqual([]);
  });
});

describe('bridge: crime -> trial -> jail -> breakout', () => {
  it("exposing Steward Wen Zhu: report to a guard -> court case -> hearing -> fine to the treasury -> the cell -> bars blown -> he walks", () => {
    const b = make();
    const S = b.sim.state;
    runTo(b, 540);
    const f = skimFact(b);
    expect(knows(b.social, 0, f.id)).toBe(false);
    // The player has learned the secret (in play: Madam Hu lets it slip to someone she trusts).
    learnFact(b.social, 0, f.id, personOf(HU));
    const sug = b.suggestions(CAPTAIN);
    expect(sug.composer.reportFacts.some((o) => o.value === f.id)).toBe(true);

    const treasury = S.treasury, wen = S.villagers[WEN].coin;
    // The Captain trusts a proven friend of the village.
    adjustTie(b.social, personOf(CAPTAIN), 0, { trust: 60, respect: 40 });
    const reply = b.say(CAPTAIN, { verb: 'report', factId: f.id }, { witnesses: [] });
    const ev = b.drain();
    const rep = of(ev, 'crimeReport');
    expect(reply.outcome, JSON.stringify(reply.reasons)).toMatch(/report|believed|acted/);
    expect(rep.length).toBe(1);
    expect(rep[0]).toMatchObject({ suspect: WEN, reporter: PLAYER, guard: CAPTAIN });
    expect(rep[0].caseId).toBe(1);
    expect(S.justice.cases[0]).toMatchObject({ suspect: WEN, charge: 'skims', reporter: PLAYER, state: 'pending' });
    // The guard files the charge; nobody is fined on the spot - that is for the court.
    expect(S.villagers[WEN].coin).toBe(wen);
    expect(S.treasury).toBe(treasury);
    expect(b.social.chronicle.some((c) => c.card === 'Justice' && /wrote up a charge against Steward Wen Zhu/.test(c.text))).toBe(true);
    expectHonest(b, 'after the report');

    // The hearing really happens.
    const trial = runUntil(b, (e) => e.type === 'verdict', 400, 'the verdict');
    expect(trial.some((e) => e.type === 'courtOpened')).toBe(true);
    const verdict = trial.find((e) => e.type === 'verdict');
    if (!verdict || verdict.type !== 'verdict') throw new Error('no verdict');
    expect(verdict.verdict).toBe('guilty');
    expect(verdict.fine).toBeGreaterThan(0);
    expect(verdict.jailMin).toBeGreaterThan(0);
    expect(wen - S.villagers[WEN].coin).toBe(verdict.fine);
    expect(b.social.people[personOf(WEN)].coin).toBeLessThanOrEqual(wen);
    expect(S.justice.inmates.map((m) => m.vid)).toEqual([WEN]);
    expect(b.social.chronicle.some((c) => c.card === 'Court' && /guilty/.test(c.text))).toBe(true);
    expect(S.office.scandal).toBe(true);
    expect(of(b.drain(), 'notice').some((n) => /Guilty/.test(n.text))).toBe(true);
    // Everyone has heard, and the player is thanked for it.
    expect(peekTie(b.social, personOf(BAKER), 0).respect).toBeGreaterThanOrEqual(10);
    expectHonest(b, 'after the verdict');

    // In the cell...
    b.advance(45);
    expect(S.villagers[WEN].at).toBe('barracks');
    expect(S.villagers[WEN].action).toBe('jailed');
    b.suggestions(0);
    expect(b.social.people[personOf(WEN)].group).toBe(950);

    // ...until somebody blows the bars out.
    b.sim.report({ type: 'jailBars', intact: false });
    b.ingest(b.sim.drainEvents());
    expect(S.justice.inmates.length).toBe(0);
    expect(b.social.chronicle.some((c) => /slipped out through the broken cell bars/.test(c.text))).toBe(true);
    expectHonest(b, 'after the breakout');
  });

  it('the village sits on the steward\'s secret for the first days: exposing him is the player\'s move', () => {
    for (const seed of [1, 2, 3]) {
      const b = make(seed);
      b.advance(10 * DAY);
      expect(b.sim.state.justice.cases.filter((c) => c.suspect === WEN).length, `seed ${seed}`).toBe(0);
      expect(skimFact(b).secret).toBe(true);
    }
  });

  it('the player: seen by a guard -> WANTED -> surrender -> the cell -> breaks out in front of a guard -> WANTED again', () => {
    const b = make();
    const S = b.sim.state;
    runTo(b, 600);
    b.placeDamaged('bakery', 80, [BAKER, LUO]);
    expect(S.crime.level).toBe('hostile');
    expect(b.sim.fineQuote()).toMatchObject({ wanted: true, canPay: false });
    expect(b.sim.playerSurrender()).toBe(true);
    b.ingest(b.sim.drainEvents());
    expect(S.justice.player.status).toBe('jailed');
    expect(S.crime.heat).toBe(0);
    expect(b.social.chronicle.some((c) => c.card === 'Jail' && /locked in the Watchtower cell/.test(c.text))).toBe(true);

    expect(b.sim.playerBreakout(true)).toBe(true);
    b.jailbreak([LUO]);
    b.ingest(b.sim.drainEvents());
    expect(S.justice.player.status).toBe('free');
    expect(S.crime.level).toBe('hostile');
    const f = b.social.facts.find((x) => /broke out of the cell/.test(x.tpl))!;
    expect(knows(b.social, personOf(LUO), f.id)).toBe(true);
    expect(of(b.drain(), 'crimeReport').length).toBeGreaterThanOrEqual(2);
    expectHonest(b);
  });

  it('paying the fine closes the matter: the crime stops poisoning every tie', () => {
    const b = make();
    const S = b.sim.state;
    runTo(b, 600);
    b.sim.transfer(TREASURY, PLAYER, 80, 'test purse');
    b.placeDamaged('bakery', 80, [BAKER, LUO]);
    const open = b.social.facts.filter((x) => x.subject === 0 && !x.resolved && x.verb === 'blew_up').length;
    expect(open).toBe(1);
    expect(b.sim.playerPayFine()).toBe(true);
    b.ingest(b.sim.drainEvents());
    expect(S.crime.heat).toBe(0);
    expect(b.social.facts.filter((x) => x.subject === 0 && !x.resolved && x.verb === 'blew_up').length).toBe(0);
    expectHonest(b);
  });
});

describe('bridge: the Chief is chosen by what villagers think', () => {
  it('a stranger has no backers; a village that trusts and respects you votes you in', () => {
    const b = make();
    const S = b.sim.state;
    runTo(b, 600);
    expect(b.support().backers).toBe(0);
    S.player.standing = 8;
    for (let i = 0; i < 12; i++) adjustTie(b.social, personOf(i), 0, { trust: 70, respect: 70, affection: 40 });
    const sup = b.support();
    expect(sup.backers).toBeGreaterThanOrEqual(10);
    expect(b.sim.playerPetition().ok).toBe(true);
    const ev = runUntil(b, (e) => e.type === 'electionHeld', 200, 'the vote');
    const held = ev.find((e) => e.type === 'electionHeld');
    if (!held || held.type !== 'electionHeld') throw new Error('no vote');
    expect(held.tally.find((t) => t.who === PLAYER)!.votes).toBe(sup.backers);
    expect(S.office.holder).toBe(PLAYER);
    expect(b.social.chronicle.some((c) => c.card === 'Election')).toBe(true);
    expect(b.social.chronicle.some((c) => c.card === 'Chief' && /You are Village Chief/.test(c.text))).toBe(true);
  });

  it('standing alone does not win a vote the village does not want', () => {
    const b = make();
    runTo(b, 600);
    b.sim.state.player.standing = 8;
    expect(b.sim.playerPetition().ok).toBe(true);
    runUntil(b, (e) => e.type === 'electionHeld', 200, 'the vote');
    expect(b.sim.state.office.holder).toBe(ELDER);
  });

  it('the Elder steps down only for someone he trusts, respects, and the village backs', () => {
    const b = make();
    runTo(b, 600);
    const no = b.askStepDown();
    expect(no.ok).toBe(false);
    expect(no.text).toMatch(/Not yet/);
    adjustTie(b.social, personOf(ELDER), 0, { trust: 80, respect: 80 });
    expect(b.askStepDown().ok).toBe(false); // he likes you; the village does not know you
    for (let i = 2; i < 10; i++) adjustTie(b.social, personOf(i), 0, { trust: 80, respect: 80, affection: 50 });
    const yes = b.askStepDown();
    expect(yes.ok, yes.text).toBe(true);
    expect(b.sim.state.office.holder).toBe(PLAYER);
    expect(b.askStepDown().ok).toBe(false);
  });

  it('a WANTED player is told to settle with the watch first', () => {
    const b = make();
    runTo(b, 600);
    b.sim.addHeat(80);
    expect(b.askStepDown().text).toMatch(/watch/);
  });

  it("the scandal road: Wen Zhu's conviction costs the Elder the village's respect", () => {
    const b = make();
    runTo(b, 540);
    const before = peekTie(b.social, personOf(BAKER), personOf(ELDER)).respect;
    b.sim.fileCase({ suspect: WEN, charge: 'skims', label: 'skimming the wage chest', severity: 70, evidence: 90, reporter: PLAYER });
    runUntil(b, (e) => e.type === 'verdict', 300, 'the verdict');
    expect(peekTie(b.social, personOf(BAKER), personOf(ELDER)).respect).toBeLessThan(before);
    expect(b.sim.petitionCheck().ok).toBe(true); // no standing needed after a scandal
    expect(b.social.chronicle.some((c) => c.card === 'Scandal')).toBe(true);
  });

  it("the steward's own challenge is settled by real opinions: a respected Elder keeps the seat", () => {
    const b = make(2);
    const ev: SimEvent[] = [];
    for (let i = 0; i < 6 * DAY && !ev.some((e) => e.type === 'electionHeld'); i++) {
      b.sim.tick(1);
      const e = b.sim.drainEvents();
      ev.push(...e);
      b.ingest(e);
      b.sync();
    }
    const held = ev.find((e) => e.type === 'electionHeld');
    if (!held || held.type !== 'electionHeld') throw new Error('Wen Zhu never called his vote');
    expect(held.reason).toBe('ambition');
    expect(held.winner).toBe(ELDER);
    expectHonest(b);
  });

  it('a commissioned building, once raised, is a deed the whole village knows of', () => {
    const b = make();
    runTo(b, 540);
    b.sim.abdicate(PLAYER);
    b.sim.chiefCommission({ prefabId: 900, name: 'Roadside Tea Stall', x: 150, z: 150, voxels: 300 });
    runUntil(b, (e) => e.type === 'commissionDone', 2 * DAY, 'the building');
    const f = b.social.facts.find((x) => x.detail === 'Roadside Tea Stall')!;
    expect(factText(b.social, f)).toMatch(/raised the Roadside Tea Stall for the village/);
    expect(f.knowerIds.size).toBe(18);
    expectHonest(b);
  });
});

describe('bridge: determinism and save / load', () => {
  it('the same seed gives the same village, society and all', () => {
    const a = make(7), b = make(7), c = make(8);
    a.advance(3 * DAY);
    b.advance(3 * DAY);
    c.advance(3 * DAY);
    expect(a.hash()).toBe(b.hash());
    expect(a.hash()).not.toBe(c.hash());
    expect(a.social.chronicle.map((x) => x.text)).toEqual(b.social.chronicle.map((x) => x.text));
  });

  it('a save taken mid-day resumes to the identical future', () => {
    const a = make(5);
    a.advance(DAY + 700);
    const twin = new SocialBridge(restoreVillageSim(a.sim.serialize()), a.serialize());
    a.advance(2 * DAY);
    twin.advance(2 * DAY);
    expect(twin.hash()).toBe(a.hash());
    expectHonest(twin);
  });
});

describe('bridge: 100-day soak, society + economy together', () => {
  function soak(seed: number, meddle: boolean): SocialBridge {
    const b = make(seed);
    const S = b.sim.state;
    for (let day = 1; day <= 100; day++) {
      if (meddle) {
        // A busy player: wrecks things, gets caught, pays or sits, gives gifts, bribes, rules for a while.
        b.advance(600);
        if (day % 9 === 0) {
          b.placeDamaged(['bakery', 'forge', 'inn'][day % 3], 80, [BAKER, CAPTAIN, 3]);
          b.advance(30);
          if (day % 18 === 0 || !b.sim.playerPayFine()) b.sim.playerSurrender();
        }
        if (day % 4 === 0) b.sim.transfer(TREASURY, PLAYER, 12, 'wages');
        if (day % 6 === 0) b.say(day % 17, { verb: 'offer', what: 'coins', amount: 5 });
        if (day % 11 === 0) {
          b.sim.addHeat(20);
          b.sim.playerBribe(CAPTAIN, 4);
        }
        if (day % 7 === 0) b.raidRepelled(S.villagers.map((v) => v.id));
        if (day === 30) b.sim.abdicate(PLAYER);
        if (day > 30 && S.office.holder === PLAYER) b.sim.chiefSetTax(day % 6);
        if (day === 60) b.sim.callElection('petition', ELDER, [PLAYER, ELDER]);
        b.advance(DAY - (b.sim.state.minute - b.sim.config.startMinute) % DAY);
      } else {
        b.advance(DAY);
      }
      b.drain();
      expectHonest(b, `seed ${seed} day ${day}`);
    }
    return b;
  }

  it('left alone for 100 days: books balanced every midnight, everyone fed, the village still talking', () => {
    const b = soak(1, false);
    const S = b.sim.state;
    expectMirrored(b);
    expect(S.minute).toBe(b.sim.config.startMinute + 100 * DAY);
    expect(b.social.day).toBe(101);
    expect(b.stats.turnsTaken).toBeGreaterThan(100 * 17);
    expect(b.social.chronicle.length).toBeGreaterThan(500);
    expect(b.social.stats.conversations).toBeGreaterThan(1000);
    // The economy still works with the society on top of it.
    expect(S.stats.meals).toBeGreaterThan(100 * 17 * 1.8);
    expect(S.stats.starvingMinutes).toBeLessThan(2000);
    expect(S.jobs.length).toBeLessThan(4);
    // Nobody is stuck in court or the cell for ever.
    expect(S.justice.cases.filter((c) => c.state !== 'closed').length).toBeLessThanOrEqual(1);
    expect(S.justice.inmates.length).toBeLessThanOrEqual(2);
    // Coin that the social engine tried to mint was discarded, coin it fined went to the chest.
    expect(b.stats.coinDiscarded).toBeGreaterThan(0);
  });

  it('with a meddling player for 100 days: fines, bribes, gifts, taxes, votes - the books never break', () => {
    const b = soak(2, true);
    const S = b.sim.state;
    expectMirrored(b);
    expect(S.justice.player.finesPaid + S.justice.player.served).toBeGreaterThan(0);
    expect(S.justice.player.bribesPaid).toBeGreaterThan(0);
    expect(S.stats.taxCollected).toBeGreaterThan(0);
    expect(S.office.lastResult).not.toBeNull();
    expect(S.stats.meals).toBeGreaterThan(100 * 17 * 1.6);
  });
});
