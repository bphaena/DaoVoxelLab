/**
 * The causal "Why?" follow-up.
 *  - a fact can carry the reason on record behind it (`Fact.cause`, `Fact.causeId`, and the charge a
 *    punishment was for); whoever mentions such a fact offers a "Why?" chip, and the answer is that
 *    reason and nothing else, in all six voices
 *  - strict epistemics: nobody explains a fact they do not know, or gives a reason they do not
 *    believe; a reason that is a secret is kept like any other secret
 *  - the realm's news carries its real cause (the decree a tariff answers, the camp behind a
 *    robbery), the bridge hands it to the town that hears the news, and a standing grievance
 *    against another town cites that town's newest offence
 *  - the town's drama (`WHY_KINDS`: an insult, a duel, a feud, a slander, a confidence, a fine) is
 *    held to more: whoever believes such a fact always has the chip, and when the reason is not
 *    theirs to give the answer is who to ask (`why_ask_actor`), never a shrug. Everything else is
 *    as it was: no reason on record, no chip. `tests/whyChains.test.ts` has the rest of that.
 */
import { describe, expect, it } from 'vitest';
import * as S from '../src/social/index';
import type { Block, FactId, PersonId, Reply, SocialState } from '../src/social/index';
import { DAY, PLAYER } from '../src/sim';
import { createWorldSim } from '../src/sim/world';
import type { NewsItem, WorldEvent } from '../src/sim/world';
import { WorldBridge } from '../src/bridge';

const VOICES = ['blunt', 'courtly', 'hothead', 'sly', 'pious', 'shy'] as const;
const EMERALD = 0, REDSTONE = 1;
/** The marks an empty name or an unfilled slot leaves. */
const HOLE = /undefined|NaN|\[object|Infinity|[{}[\]]| {2}| [,.;:!?]|^\s|\s$|""|''|\(\)/;

const said = (r: Reply): string => S.partsText(r.parts);
const why = (id: FactId): Block => ({ verb: 'ask_about', topic: { t: 'why', id } });
const about = (id: FactId): Block => ({ verb: 'ask_about', topic: { t: 'fact', id } });
const isWhy = (s: S.Suggestion, id?: FactId): boolean => s.block.verb === 'ask_about' && s.block.topic.t === 'why' && (id === undefined || s.block.topic.id === id);
const id = (st: SocialState, name: string): PersonId => {
  const found = S.findPerson(st, name);
  if (found < 0) throw new Error(`no villager ${name}`);
  return found;
};
const village = (seed = 1): SocialState => {
  const st = S.createVillage(seed);
  S.positionPeople(st);
  return st;
};

describe('why: a fact carries its reason', () => {
  const CAUSE = 'the last loan was never paid back';

  function oath(st: SocialState, knowers: PersonId[], cause?: string): S.Fact {
    return S.addFact(st, {
      verb: 'memory', subject: id(st, 'Madam Hu'), kind: 'deed', secret: false,
      tpl: '{S} [swore at the well] never to lend coin again', knowers, cause,
    });
  }

  it('offers "Why?" first, and the answer is the reason on record, in all six voices', () => {
    for (const voice of VOICES) {
      const st = village(3), me = st.playerId, mai = id(st, 'Auntie Mai Xiang');
      st.people[mai].voice = voice;
      const f = oath(st, [mai, id(st, 'Madam Hu')], CAUSE);
      const told = S.speak(st, me, mai, about(f.id));
      expect(told.outcome, voice).toBe('answered');
      expect(told.followUps[0].label, voice).toBe('Why?');
      expect(isWhy(told.followUps[0], f.id), voice).toBe(true);
      const r = S.speak(st, me, mai, told.followUps[0].block);
      expect(r.outcome, voice).toBe('answered');
      expect(S.partsText(r.said)).toBe('Why?');
      const line = said(r);
      expect(line, voice).toContain(CAUSE);
      expect(line, voice).not.toMatch(HOLE);
      expect(line, voice).toMatch(/^[A-Z].*[.!?]$/);
      expect(r.summary).toContain('asked Auntie Mai Xiang why');
      // The chronicle records the question.
      expect(st.chronicle[st.chronicle.length - 1].text).toContain('why');
    }
  });

  it('an everyday fact with no reason on record has no chip, and nobody invents one', () => {
    for (const voice of VOICES) {
      const st = village(3), me = st.playerId, mai = id(st, 'Auntie Mai Xiang');
      st.people[mai].voice = voice;
      const f = oath(st, [mai]);
      expect(S.isWhyKind(f)).toBe(false);
      expect(S.causeOf(st, f)).toBeNull();
      const told = S.speak(st, me, mai, about(f.id));
      expect(told.followUps.some((s) => isWhy(s))).toBe(false);
      const r = S.speak(st, me, mai, why(f.id));
      expect(r.outcome, voice).toBe('nothing');
      expect(said(r), voice).toBe(S.say(voice, 'why_unknown', 0).replace(/\{x\}/g, ''));
      expect(said(r), voice).not.toMatch(HOLE);
    }
  });

  it('the town\'s drama always has the chip: with no reason to give, the answer is who to ask', () => {
    for (const voice of VOICES) {
      const st = village(3), me = st.playerId, mai = id(st, 'Auntie Mai Xiang'), hu = id(st, 'Madam Hu'), fu = id(st, 'Lin Fu');
      st.people[mai].voice = voice;
      // Madam Hu shamed Lin Fu in front of the baker; what lay behind it is on nobody's record.
      const f = S.addFact(st, { verb: 'humiliated', subject: hu, object: fu, knowers: [mai, hu, fu], instigator: hu });
      expect(S.isWhyKind(f)).toBe(true);
      expect(S.causeOf(st, f)).toBeNull();
      const told = S.speak(st, me, mai, about(f.id));
      expect(told.followUps[0].label, voice).toBe('Why?');
      expect(isWhy(told.followUps[0], f.id), voice).toBe(true);
      const r = S.speak(st, me, mai, told.followUps[0].block);
      expect(r.outcome, voice).toBe('pointed');
      expect(said(r), voice).toBe(S.say(voice, 'why_ask_actor', 0, 'Madam Hu'));
      expect(said(r), voice).not.toMatch(HOLE);
      // Still nobody invents a reason: the line says where one might be had, and no more.
      for (let salt = 0; salt < 6; salt++) expect(said(r), voice).not.toBe(S.say(voice, 'why_because', salt, ''));
      expect(r.newFactIds).toEqual([]);
    }
  });

  it('nobody explains a fact they do not know', () => {
    const st = village(3), me = st.playerId, mai = id(st, 'Auntie Mai Xiang'), fu = id(st, 'Lin Fu');
    const f = oath(st, [mai], CAUSE);
    expect(S.knows(st, fu, f.id)).toBe(false);
    const r = S.speak(st, me, fu, why(f.id));
    expect(r.outcome).toBe('nothing');
    expect(said(r)).not.toContain(CAUSE);
    expect(said(r)).not.toContain('lend');
    expect(S.knows(st, me, f.id)).toBe(false);
    // Nor a fact that is not there at all.
    expect(S.speak(st, me, mai, why(999999)).outcome).toBe('nothing');
  });

  it('someone who thinks the story a lie gives no reason for it', () => {
    const st = village(3), me = st.playerId, mai = id(st, 'Auntie Mai Xiang');
    const f = oath(st, [mai], CAUSE);
    st.people[mai].disbelieved.add(f.id);
    const told = S.speak(st, me, mai, about(f.id));
    expect(told.followUps.some((s) => isWhy(s))).toBe(false);
    const r = S.speak(st, me, mai, why(f.id));
    expect(r.outcome).toBe('nothing');
    expect(said(r)).not.toContain(CAUSE);
    // The same holds for the town's drama: the chip is for those who believe it happened.
    const hu = id(st, 'Madam Hu'), fu = id(st, 'Lin Fu');
    const jibe = S.addFact(st, { verb: 'humiliated', subject: hu, object: fu, knowers: [mai, hu, fu], cause: CAUSE, instigator: hu });
    expect(S.hasWhy(st, mai, jibe, me)).toBe(true);
    st.people[mai].disbelieved.add(jibe.id);
    expect(S.hasWhy(st, mai, jibe, me)).toBe(false);
    expect(S.speak(st, me, mai, about(jibe.id)).followUps.some((s) => isWhy(s))).toBe(false);
    const shrug = S.speak(st, me, mai, why(jibe.id));
    expect(shrug.outcome).toBe('nothing');
    expect(said(shrug)).not.toContain(CAUSE);
  });

  it('a believer who does not believe the wrong behind a quarrel sends the asker to whoever started it', () => {
    const st = village(3), me = st.playerId, mai = id(st, 'Auntie Mai Xiang'), hu = id(st, 'Madam Hu'), fu = id(st, 'Lin Fu');
    const wrong = S.addFact(st, { verb: 'stole_from', subject: fu, object: hu, knowers: [mai, hu, fu] });
    const jibe = S.addFact(st, { verb: 'humiliated', subject: hu, object: fu, knowers: [mai, hu, fu], causeId: wrong.id, cause: 'Madam Hu has never been able to stand Lin Fu', instigator: hu });
    st.people[mai].disbelieved.add(wrong.id);
    const told = S.speak(st, me, mai, about(jibe.id));
    expect(told.followUps.some((s) => isWhy(s, jibe.id))).toBe(true);
    const r = S.speak(st, me, mai, why(jibe.id), { private: true });
    expect(r.outcome).toBe('pointed');
    expect(said(r)).toBe(S.say(st.people[mai].voice, 'why_ask_actor', 0, 'Madam Hu'));
    // Neither the wrong they think a lie nor a motive that is not theirs to give.
    expect(said(r)).not.toContain('stole');
    expect(said(r)).not.toContain('stand');
    expect(S.knows(st, me, wrong.id)).toBe(false);
  });

  it('the reason survives a save', () => {
    const st = village(3), mai = id(st, 'Auntie Mai Xiang');
    const f = oath(st, [mai], CAUSE);
    f.against = 'Redstone Gorge';
    f.since = 'the Red Anvil was late again';
    const back = S.deserialize(S.serialize(st));
    const g = S.findFact(back, f.id)!;
    expect([g.cause, g.against, g.since]).toEqual([CAUSE, 'Redstone Gorge', 'the Red Anvil was late again']);
    expect(S.serialize(back)).toBe(S.serialize(st));
    const r = S.speak(back, back.playerId, mai, why(f.id));
    expect(said(r)).toContain(CAUSE);
    expect(said(r)).toContain('the Red Anvil was late again');
  });
});

describe('why: a reason that is another fact', () => {
  it('a wreck needs mending because of who wrecked it, and only a witness can say so', () => {
    // Nobody saw it: the baker finds her bakery wrecked, and does not know who did it.
    {
      const st = village(1), me = st.playerId, mai = id(st, 'Auntie Mai Xiang'), fu = id(st, 'Lin Fu');
      const crime = S.applyWorldEvent(st, { type: 'place_damaged', actorId: fu, place: 'bakery', witnesses: [] })!;
      const need = st.facts.find((f) => f.verb === 'needs_repair' && f.place === 'bakery')!;
      expect(need.causeId).toBe(crime.id);
      expect(S.knows(st, mai, need.id)).toBe(true);
      expect(S.knows(st, mai, crime.id)).toBe(false);
      const blind = S.speak(st, me, mai, about(need.id));
      expect(blind.followUps.some((s) => isWhy(s))).toBe(false);
      const shrug = S.speak(st, me, mai, why(need.id));
      expect(shrug.outcome).toBe('nothing');
      expect(said(shrug)).not.toContain('Lin Fu');
      expect(S.knows(st, me, crime.id)).toBe(false);
    }
    const st = village(1), me = st.playerId, mai = id(st, 'Auntie Mai Xiang'), fu = id(st, 'Lin Fu');
    const crime = S.applyWorldEvent(st, { type: 'place_damaged', actorId: fu, place: 'bakery', witnesses: [mai] })!;
    const need = st.facts.find((f) => f.verb === 'needs_repair' && f.place === 'bakery')!;
    expect(S.causeOf(st, need)).toEqual({ factId: crime.id });
    // The witness can, and telling it teaches it.
    const seen = S.speak(st, me, mai, about(need.id), { private: true });
    expect(seen.followUps.some((s) => isWhy(s, need.id))).toBe(true);
    const r = S.speak(st, me, mai, why(need.id), { private: true });
    if (r.outcome === 'guarded') {
      expect(said(r)).not.toContain('Lin Fu');
      expect(S.knows(st, me, crime.id)).toBe(false);
    } else {
      expect(r.outcome).toBe('shared');
      expect(said(r)).toContain('Lin Fu');
      expect(r.parts.some((p) => p.t === 'fact' && p.id === crime.id)).toBe(true);
      expect(S.knows(st, me, crime.id)).toBe(true);
      expect(said(r)).not.toMatch(HOLE);
    }
  });

  it('the quarrel that comes of a wreck always has the chip, and a bystander still does not name the culprit', () => {
    const st = village(1), me = st.playerId, mai = id(st, 'Auntie Mai Xiang'), fu = id(st, 'Lin Fu'), tie = id(st, 'Tie Dachui');
    const crime = S.applyWorldEvent(st, { type: 'place_damaged', actorId: fu, place: 'bakery', witnesses: [mai] })!;
    // The baker saw who did it and rounded on them in the street; the smith saw that, and not the wreck.
    const row = S.addFact(st, {
      verb: 'humiliated', subject: mai, object: fu, knowers: [mai, fu, tie],
      causeId: crime.id, cause: 'Auntie Mai Xiang would not let a slight from Lin Fu stand', instigator: mai,
    });
    expect(S.knows(st, tie, crime.id)).toBe(false);
    const told = S.speak(st, me, tie, about(row.id));
    expect(told.followUps.some((s) => isWhy(s, row.id))).toBe(true);
    const r = S.speak(st, me, tie, why(row.id));
    expect(r.outcome).toBe('pointed');
    expect(said(r)).toBe(S.say(st.people[tie].voice, 'why_ask_actor', 0, 'Auntie Mai Xiang'));
    expect(said(r)).not.toMatch(/wreck|bakery|damage|slight/i);
    expect(S.knows(st, me, crime.id)).toBe(false);
    // The baker, who set it going, has the wrong itself to give (or keeps it, as she would any charge).
    const own = S.speak(st, me, mai, why(row.id), { private: true });
    expect(['shared', 'answered']).toContain(own.outcome);
    expect(said(own)).not.toBe(S.say(st.people[mai].voice, 'why_unknown', 0));
    expect(said(own)).not.toMatch(HOLE);
  });

  it('a secret reason is kept like any other secret', () => {
    const st = village(1), me = st.playerId, mai = id(st, 'Auntie Mai Xiang'), hu = id(st, 'Madam Hu');
    const secret = S.addFact(st, { verb: 'memory', subject: hu, kind: 'deed', secret: true, valence: -60, tpl: '{S} [pawned the family jade]', knowers: [mai, hu] });
    const f = S.addFact(st, { verb: 'memory', subject: hu, kind: 'deed', secret: false, tpl: '{S} [closed her stall early]', knowers: [mai, hu], causeId: secret.id });
    S.adjustTie(st, mai, me, { trust: -40 });
    const r = S.speak(st, me, mai, why(f.id), { private: true });
    expect(r.outcome).toBe('guarded');
    expect(said(r)).not.toContain('jade');
    expect(S.knows(st, me, secret.id)).toBe(false);
    // With her trust, she tells it.
    S.adjustTie(st, mai, me, { trust: 200, affection: 100 });
    const open = S.speak(st, me, mai, why(f.id), { private: true });
    expect(open.outcome).toBe('shared');
    expect(said(open)).toContain('pawned the family jade');
    expect(S.knows(st, me, secret.id)).toBe(true);
  });

  it('a punishment is explained by the charge', () => {
    const st = village(1), mai = id(st, 'Auntie Mai Xiang'), fu = id(st, 'Lin Fu');
    const crime = S.addFact(st, { verb: 'stole_from', subject: fu, object: mai, knowers: [mai, fu] });
    const fine = S.addFact(st, { verb: 'punished', subject: fu, knowers: [mai, fu], aboutId: crime.id });
    expect(S.causeOf(st, fine)).toEqual({ factId: crime.id });
    const r = S.speak(st, st.playerId, mai, why(fine.id), { private: true });
    expect(['shared', 'guarded']).toContain(r.outcome);
    if (r.outcome === 'shared') expect(r.parts.some((p) => p.t === 'fact' && p.id === crime.id)).toBe(true);
  });

  it('pruning never drops the reason behind a fact that is kept', () => {
    const st = village(1), mai = id(st, 'Auntie Mai Xiang');
    const cause = S.addFact(st, { verb: 'memory', subject: mai, kind: 'deed', tpl: '{S} [lost a wager]', knowers: [mai] });
    const f = S.addFact(st, { verb: 'memory', subject: mai, kind: 'deed', tpl: '{S} [sold her loom]', knowers: [mai], causeId: cause.id, weight: 100 });
    cause.day = -999;
    cause.weight = 0;
    for (let i = 0; i < S.MAX_FACTS + 40; i++) S.addFact(st, { verb: 'memory', subject: mai, kind: 'deed', tpl: `{S} [counted to ${i}]`, knowers: [mai], weight: 50 });
    S.pruneFacts(st);
    if (S.findFact(st, f.id)) expect(S.findFact(st, cause.id), 'the cause of a kept fact').not.toBeNull();
    for (const k of st.facts) if (k.causeId !== undefined && S.findFact(st, k.causeId) === null) expect(S.causeOf(st, k)).toBeNull();
  });
});

describe('why: the realm gives its reasons', () => {
  function run(seed: number, days: number): { w: ReturnType<typeof createWorldSim>; wb: WorldBridge; news: NewsItem[] } {
    const w = createWorldSim({ seed });
    const wb = new WorldBridge(w);
    const news: NewsItem[] = [], seen = new Set<number>();
    for (let i = 0; i < DAY * days; i++) {
      wb.advance(1);
      if (i === DAY * 3) {
        w.settlement(EMERALD).sim.state.office.holder = PLAYER;
        expect(w.setTariff(EMERALD, REDSTONE, 40).ok).toBe(true);
      }
      for (const n of w.state.news) if (!seen.has(n.id)) { seen.add(n.id); news.push({ ...n, known: [...n.known] }); }
    }
    return { w, wb, news };
  }

  it("Redstone's old vow has its backstory, and cites Emerald Hollow's newest offence", () => {
    const fresh = new WorldBridge(createWorldSim({ seed: 1 }));
    const R0 = fresh.society(REDSTONE);
    const vow0 = R0.facts.find((f) => f.against === 'Emerald Hollow')!;
    expect(S.factText(R0, vow0)).toContain('swore in Anvil Square');
    expect(vow0.since).toBeUndefined();
    const lei = S.findPerson(R0, 'Forge-Matron Lei Hongyu');
    const before = S.speak(R0, R0.playerId, lei, why(vow0.id));
    expect(said(before)).toContain("Emerald Hollow's buyers had beaten the price of Redstone iron down");
    expect(said(before)).not.toContain('tariff');

    const { wb } = run(1, 5);
    const R = wb.society(REDSTONE);
    const vow = R.facts.find((f) => f.against === 'Emerald Hollow')!;
    expect(vow.since).toBe("Emerald Hollow set its gate tariff on Redstone Gorge's carts to 40%");
    expect(wb.society(EMERALD).facts.some((f) => f.since !== undefined)).toBe(false);
    for (const voice of VOICES) {
      const st = S.deserialize(S.serialize(R));
      const who = S.findPerson(st, 'Forge-Matron Lei Hongyu');
      st.people[who].voice = voice;
      const told = S.speak(st, st.playerId, who, about(vow.id));
      expect(told.followUps[0].label, voice).toBe('Why?');
      const r = S.speak(st, st.playerId, who, told.followUps[0].block);
      expect(r.outcome).toBe('answered');
      const line = said(r);
      expect(line, voice).toContain("Emerald Hollow's buyers had beaten the price of Redstone iron down season after season");
      expect(line, voice).toContain("Emerald Hollow set its gate tariff on Redstone Gorge's carts to 40%");
      expect(line, voice).not.toMatch(HOLE);
    }
  });

  it('only the wronged town cites an incident: a robbery on its own stretch is no grudge of Redstone\'s', () => {
    const w = createWorldSim({ seed: 1 });
    const wb = new WorldBridge(w);
    wb.advance(30);
    const R = wb.society(REDSTONE);
    const vow = R.facts.find((f) => f.against === 'Emerald Hollow')!;
    // Emerald Hollow's cart robbed on Redstone's road: Emerald Hollow blames Redstone, not the other way.
    const robbed: WorldEvent & { type: 'relationChanged' } = { type: 'relationChanged', a: EMERALD, b: REDSTONE, regard: -4, stance: 'tense', tariff: 10, embargoUntil: 0, reason: "The Green Banner was robbed on Redstone Gorge's stretch of road", blame: REDSTONE };
    wb.ingestWorld([robbed]);
    expect(vow.since).toBeUndefined();
    // No blame at all (regard drifting, a gift, a Feast): nobody's grievance.
    wb.ingestWorld([{ ...robbed, reason: 'Redstone Gorge keeps a Feast and its neighbours are welcome', blame: undefined }]);
    expect(vow.since).toBeUndefined();
    // The realm itself says who is to blame for each incident that costs regard.
    w.settlement(EMERALD).sim.state.office.holder = PLAYER;
    expect(w.setTariff(EMERALD, REDSTONE, 40).ok).toBe(true);
    const ev = w.drainEvents().filter((e) => e.type === 'relationChanged');
    expect(ev.length).toBeGreaterThan(0);
    expect(ev[ev.length - 1].type === 'relationChanged' && ev[ev.length - 1].blame).toBe(EMERALD);
    wb.ingestWorld(ev);
    expect(vow.since).toBe("Emerald Hollow set its gate tariff on Redstone Gorge's carts to 40%");
    // Once the Ledger has forgotten the incident, the vow stops citing it.
    w.state.relations[0].incidents.length = 0;
    wb.ingestWorld([{ ...robbed, blame: undefined }]);
    expect(vow.since).toBeUndefined();
  });

  it('news carries its real cause, and the town that hears it can say why', () => {
    const { wb, news } = run(1, 8);
    // The tariff Redstone raised in answer is caused by the decree it answers, as the sim has it.
    const answer = news.find((n) => n.kind === 'tariff' && /answered with a 40% tariff/.test(n.detail))!;
    expect(answer.cause).toBe("Emerald Hollow's gate takes 40% from Redstone Gorge's carts");
    // A decree the player made has no cause the realm could know.
    expect(news.find((n) => n.kind === 'tariff' && /set its gate tariff/.test(n.detail))!.cause).toBeUndefined();
    // A cart robbed by a camp: the camp still holds its stretch of road.
    for (const n of news) {
      if (n.cause === undefined) continue;
      expect(n.cause, n.detail).not.toMatch(HOLE);
      expect(n.cause, n.detail).not.toMatch(/\.$/);
    }
    for (const t of [EMERALD, REDSTONE]) {
      const st = wb.society(t);
      const fact = st.facts.find((f) => f.verb === 'tidings' && f.cause !== undefined && /answered with a 40% tariff/.test(S.factText(st, f)));
      expect(fact, `town ${t} heard it with its reason`).toBeDefined();
      expect(fact!.cause).toBe("Emerald Hollow's gate takes 40% from Redstone Gorge's carts");
      const teller = st.people.find((p) => !p.isPlayer && p.alive && S.believes(st, p.id, fact!.id))!;
      const stranger = st.people.find((p) => !p.isPlayer && p.alive && !S.knows(st, p.id, fact!.id));
      const copy = S.deserialize(S.serialize(st));
      const told = S.speak(copy, copy.playerId, teller.id, about(fact!.id));
      expect(told.followUps.some((s) => isWhy(s, fact!.id))).toBe(true);
      const r = S.speak(copy, copy.playerId, teller.id, why(fact!.id));
      expect(r.outcome).toBe('answered');
      expect(said(r)).toContain("Emerald Hollow's gate takes 40% from Redstone Gorge's carts");
      expect(said(r)).not.toMatch(HOLE);
      if (stranger) expect(said(S.speak(copy, copy.playerId, stranger.id, why(fact!.id)))).not.toContain('40%');
    }
  });

  it('every cause is a clause the six voices can say, and the same seed gives the same causes', () => {
    const a = run(1, 60), b = run(1, 60);
    const causes = a.news.filter((n) => n.cause !== undefined);
    expect(causes.map((n) => `${n.id}:${n.cause}`)).toEqual(b.news.filter((n) => n.cause !== undefined).map((n) => `${n.id}:${n.cause}`));
    expect(a.w.hash()).toBe(b.w.hash());
    const kinds = new Set(causes.map((n) => n.kind));
    expect(kinds.has('tariff')).toBe(true);
    expect(kinds.has('ambush')).toBe(true);
    expect(kinds.has('sweep')).toBe(true);
    for (const n of causes) {
      for (const voice of VOICES) {
        const line = S.say(voice, 'why_because', n.id, n.cause);
        expect(line, n.detail).not.toMatch(HOLE);
        expect(line, n.detail).toContain(n.cause!);
      }
      // A robbery names the camp that did it; a sweep names the camp it broke.
      if (n.kind === 'sweep' || /was robbed/.test(n.detail)) expect(n.detail).toContain(n.cause!.split(' ha')[0]);
    }
    // The books still balance with the causes aboard.
    expect(a.w.audit().balanced).toBe(true);
  });
});
