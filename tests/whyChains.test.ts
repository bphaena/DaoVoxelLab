/**
 * "Why?" chains: no dead ends behind the town's drama.
 *  - every drama fact (an insult, a duel, a feud, a slander, a confidence, a fine) records what
 *    moved whoever set it in motion, and who that was
 *  - anyone who believes such a fact has an honest answer to "Why?": the reason, their own motive
 *    if they set it in motion, or who to ask
 *  - a slanderer's motive is never told along with the story, and is kept like any secret
 *  - the reason and the name cross to the next town as words
 */
import { describe, expect, it } from 'vitest';
import * as S from '../src/social/index';
import type { Block, Fact, FactId, PersonId, Reply, SocialState } from '../src/social/index';
import { DAY } from '../src/sim';
import { createWorldSim } from '../src/sim/world';
import { WorldBridge } from '../src/bridge';

const VOICES = ['blunt', 'courtly', 'hothead', 'sly', 'pious', 'shy'] as const;
const EMERALD = 0, REDSTONE = 1;
/** The marks an empty name or an unfilled slot leaves. */
const HOLE = /undefined|NaN|\[object|Infinity|[{}[\]]| {2}| [,.;:!?]|^\s|\s$|""|''|\(\)/;
/** Long enough for a two-core runner; each soak takes well under a second here. */
const SOAK_MS = 20_000;

const said = (r: Reply): string => S.partsText(r.parts);
const why = (id: FactId): Block => ({ verb: 'ask_about', topic: { t: 'why', id } });
const about = (id: FactId): Block => ({ verb: 'ask_about', topic: { t: 'fact', id } });
const isWhy = (s: S.Suggestion, id: FactId): boolean => s.block.verb === 'ask_about' && s.block.topic.t === 'why' && s.block.topic.id === id;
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
const copyOf = (st: SocialState): SocialState => S.deserialize(S.serialize(st));
const drama = (st: SocialState): Fact[] => st.facts.filter((f) => S.isWhyKind(f));
const believers = (st: SocialState, f: Fact): PersonId[] => st.people.filter((p) => !p.isPlayer && p.alive && S.believes(st, p.id, f.id)).map((p) => p.id);
/** The motive a fact keeps for whoever set it in motion (a fine keeps it in `since`: the charge is the cause). */
const kept = (f: Fact): string | undefined => (f.verb === 'punished' ? f.since : f.cause);
/** The asker is trusted with anything, and nobody else is listening. */
const trusted = (st: SocialState, who: PersonId): void => { S.adjustTie(st, who, st.playerId, { trust: 200, affection: 100 }); };

/** A hundred days of Emerald Hollow left to itself, once per seed. */
const SOAKED = new Map<number, string>();
function soak(seed: number): SocialState {
  let text = SOAKED.get(seed);
  if (text === undefined) {
    const st = village(seed);
    S.advanceDays(st, 100);
    text = S.serialize(st);
    SOAKED.set(seed, text);
  }
  return S.deserialize(text);
}

// ------------------------------------------------------------------ the words

describe('why chains: the words', () => {
  it('"ask {x}" exists in all six voices, with {x} and nothing else to fill', () => {
    expect(S.say('blunt', 'why_ask_actor', 0)).toBe('No idea what sparked it — ask {x} yourself.');
    const seen = new Set<string>();
    for (const voice of VOICES) {
      for (let salt = 0; salt < 12; salt++) {
        const raw = S.say(voice, 'why_ask_actor', salt);
        expect(raw.split('{x}').length, `${voice}: one {x}`).toBe(2);
        expect(raw.replace('{x}', ''), voice).not.toMatch(/[{}]/);
        const line = S.say(voice, 'why_ask_actor', salt, 'Old Ma');
        expect(line, voice).toContain('Old Ma');
        expect(line, voice).not.toMatch(HOLE);
        expect(line, voice).toMatch(/^[A-Z].*[.!?]$/);
        // Said anywhere, of anyone: it names no town and no building.
        expect(line, voice).not.toMatch(/Emerald|Hollow|Redstone|Gorge|inn|hall|gate|square/i);
        seen.add(raw);
      }
    }
    expect(seen.size).toBe(6);
  });

  it('every reason key is a clause that reads after "because", from anyone\'s mouth', () => {
    expect(S.REASON_KEYS.length).toBeGreaterThanOrEqual(20);
    for (const key of S.REASON_KEYS) {
      const clause = S.clauseOf(key, 'Old Ma', 'Lin Fu');
      expect(clause, key).not.toMatch(HOLE);
      expect(clause, key).not.toMatch(/\.$/);
      expect(clause, key).toMatch(/Old Ma|Lin Fu/);
      // Data only: the table names no town and no building.
      expect(JSON.stringify(S.REASONS[key]), key).not.toMatch(/Emerald|Hollow|Redstone|Gorge|\binn\b|\bhall\b|\bgate\b|\bsquare\b/i);
      for (const voice of VOICES) expect(S.say(voice, 'why_because', 3, clause), `${key} ${voice}`).not.toMatch(HOLE);
      // Whoever did it says "I", and never their own name.
      const mine = S.inMouth(clause, 'Old Ma', 'the wanderer');
      expect(mine, key).not.toContain('Old Ma');
      expect(mine, key).toMatch(/\b(I|my|me)\b/);
      expect(mine, key).not.toMatch(HOLE);
      // Whoever it was aimed at says "me" (or "I", where they lead the clause), and a listener it was aimed at is "you".
      const theirs = S.inMouth(clause, 'Lin Fu', 'the wanderer');
      if (clause.includes('Lin Fu')) {
        expect(theirs, key).not.toContain('Lin Fu');
        expect(theirs, key).toMatch(/\b(me|I)\b/);
        expect(S.inMouth(clause, 'Shi Tou', 'Lin Fu'), key).toMatch(/\byou\b/);
      } else {
        expect(theirs, key).toBe(clause);
      }
      // A bystander says it as it stands.
      expect(S.inMouth(clause, 'Shi Tou', 'the wanderer'), key).toBe(clause);
    }
    expect(S.inMouth('Old Ma has a temper that boils over', 'Old Ma', 'the wanderer')).toBe('I have a temper that boils over');
    expect(S.inMouth('Old Ma has never been able to stand Lin Fu', 'Lin Fu', 'the wanderer')).toBe('Old Ma has never been able to stand me');
    expect(S.inMouth('the wanderer asked Old Ma outright', 'Old Ma', 'the wanderer')).toBe('you asked me outright');
    expect(S.inMouth('Lin Fu asked Old Ma outright', 'Lin Fu', 'the wanderer')).toBe('I asked Old Ma outright');
    // A clause from anywhere else (the realm's reasons, a cast's backstory) is said as written.
    expect(S.inMouth("Emerald Hollow's gate takes 40% from Redstone Gorge's carts", 'Old Ma', 'the wanderer')).toBe("Emerald Hollow's gate takes 40% from Redstone Gorge's carts");
  });

  it('the top reason is the largest positive delta, the first of them on a tie', () => {
    expect(S.topReason([])).toBeNull();
    expect(S.topReason([{ label: 'a', delta: -5 }, { label: 'b', delta: 0 }])).toBeNull();
    expect(S.topReason([{ label: 'a', delta: 4 }, { label: 'b', delta: 9 }, { label: 'c', delta: 9 }, { label: 'd', delta: -30 }])!.label).toBe('b');
    // Only a reason with a key can be a motive: a cooldown or a seat at the same table is not one.
    expect(S.topKey([{ label: 'Same table', delta: 40 }, { label: 'Hot temper', delta: 12, key: 'hot_temper' }, { label: 'Boldness', delta: 12, key: 'bold' }])).toBe('hot_temper');
    expect(S.topKey([{ label: 'Same table', delta: 40 }, { label: 'x', delta: 3, key: 'not a key' }])).toBeNull();
    expect(S.motiveClause([{ label: 'Hot temper', delta: 12, key: 'hot_temper' }], 'Old Ma', 'Lin Fu')).toBe('Old Ma has a temper that boils over');
    expect(S.motiveClause([{ label: 'Dislikes them', delta: 12, key: 'dislikes' }], 'Old Ma', 'Lin Fu')).toBe('Old Ma has never been able to stand Lin Fu');
    expect(S.motiveClause([], 'Old Ma', 'Lin Fu')).toBe('there is bad blood between Old Ma and Lin Fu');
  });

  it('the scorer names its reasons with keys from the table, and reading a motive changes nothing', () => {
    const DRAMA = ['InsultRival', 'StartFeud', 'Challenge', 'ReportCrime', 'Arrest', 'ExposeSecret', 'SpreadSlander'];
    const st = village(3);
    const played = new Set<string>();
    for (let day = 0; day < 40; day++) {
      S.advanceDay(st);
      const before = S.stateHash(st);
      for (const p of st.people) {
        for (const opt of S.scoreCards(st, p.id)) {
          for (const r of opt.reasons) if (r.key !== undefined) expect(S.REASON_KEYS, `${opt.card}: ${r.label}`).toContain(r.key);
          const motive = S.motiveOf(st, p.id, opt);
          if (DRAMA.indexOf(opt.card) < 0) continue;
          played.add(opt.card);
          // A drama card always has a reason of its own to give: the fallback is never needed.
          expect(S.topKey(opt.reasons), `${p.name} ${opt.card}`).not.toBeNull();
          expect(motive, `${p.name} ${opt.card}`).toBeDefined();
          expect(motive!.cause).toContain(p.name);
          expect(motive!.cause).not.toMatch(HOLE);
          if (motive!.causeId !== undefined) expect(S.believes(st, p.id, motive!.causeId), 'a grudge they believe in').toBe(true);
        }
      }
      expect(S.stateHash(st), `day ${day}`).toBe(before);
    }
    expect(played.size).toBeGreaterThanOrEqual(3);
  }, SOAK_MS);
});

// ------------------------------------------------------------------ the soak

describe('why chains: a hundred days leave no dead end', () => {
  it('every drama fact says who set it in motion, and why', () => {
    for (const seed of [1, 7]) {
      const st = soak(seed);
      const facts = drama(st);
      expect(facts.length, `seed ${seed}`).toBeGreaterThan(20);
      const verbs = new Set<string>(facts.map((f) => (f.kind === 'rumor' ? 'rumor' : f.verb)));
      for (const kind of [...S.WHY_KINDS, 'rumor']) expect(verbs.has(kind), `seed ${seed}: a ${kind} in a hundred days`).toBe(true);
      for (const f of facts) {
        const text = `seed ${seed} #${f.id} ${S.factText(st, f)}`;
        expect(f.cause !== undefined || f.causeId !== undefined || f.since !== undefined, `${text}: a reason`).toBe(true);
        expect(f.instigator, `${text}: an instigator`).toBeDefined();
        expect(S.instigatorOf(st, f), text).toBe(f.instigator);
        expect(st.people[f.instigator!].isPlayer, text).toBe(false);
        // The clause is about whoever set it in motion, and reads after "because".
        const clause = kept(f);
        expect(clause, `${text}: the motive in words`).toBeDefined();
        expect(clause!).not.toMatch(HOLE);
        for (const voice of VOICES) expect(S.say(voice, 'why_because', f.id, clause), text).not.toMatch(HOLE);
        // A reason that is a fact is an older fact of this town: chains cannot loop.
        if (f.causeId !== undefined) {
          expect(f.causeId, text).toBeLessThan(f.id);
          expect(S.findFact(st, f.causeId), text).not.toBeNull();
        }
        // A fine is for its charge; who brought the charge is on record beside it.
        if (f.verb === 'punished') expect(S.causeOf(st, f), text).toEqual({ factId: f.aboutId });
        // Who set a duel going is one of the two who fought it.
        if (f.verb === 'bested') expect([f.subject, f.object], text).toContain(f.instigator);
        if (f.kind === 'rumor') expect(f.instigator, text).toBe(f.sourceId);
      }
    }
  }, SOAK_MS);

  it('every believer has an answer: the reason, their motive, or who to ask', () => {
    for (const seed of [1, 7]) {
      const st = soak(seed), me = st.playerId;
      const outcomes: Record<string, number> = {};
      let asked = 0;
      for (const f of drama(st)) {
        for (const who of believers(st, f)) {
          const text = `seed ${seed} #${f.id} ${S.factText(st, f)} <- ${st.people[who].name}`;
          expect(S.hasWhy(st, who, f, me), `${text}: the chip`).toBe(true);
          // Asked what they know of it, "Why?" is the first thing offered.
          const told = S.speak(st, me, who, about(f.id));
          if (told.outcome === 'answered') expect(told.followUps.some((s) => isWhy(s, f.id)), `${text}: offered`).toBe(true);
          const r = S.speak(st, me, who, why(f.id));
          asked++;
          outcomes[r.outcome] = (outcomes[r.outcome] ?? 0) + 1;
          expect(['answered', 'shared', 'guarded', 'pointed'], text).toContain(r.outcome);
          const line = said(r), voice = st.people[who].voice;
          expect(line, text).not.toMatch(HOLE);
          expect(line, text).toMatch(/^[A-Z].*[.!?]$/);
          for (let salt = 0; salt < 6; salt++) {
            expect(line, text).not.toBe(S.say(voice, 'dontKnow', salt));
            expect(line, text).not.toBe(S.say(voice, 'why_unknown', salt));
          }
          if (r.outcome === 'pointed') {
            // They send the asker to someone living who is neither of the two talking.
            const to = r.parts.find((p) => p.t === 'person');
            expect(to, text).toBeDefined();
            if (to && to.t === 'person') {
              expect(to.id !== me && to.id !== who && st.people[to.id].alive, text).toBe(true);
              expect(line, text).toBe(S.say(voice, 'why_ask_actor', 0, st.people[to.id].name));
            }
          }
          // A slanderer's reasons are never told by anyone else.
          if (f.kind === 'rumor' && who !== f.instigator) {
            expect(r.outcome, text).toBe('pointed');
            expect(line, text).not.toContain(st.people[f.instigator!].name);
          }
        }
      }
      expect(asked, `seed ${seed}`).toBeGreaterThan(200);
      expect(outcomes.answered, `seed ${seed}`).toBeGreaterThan(0);
      expect(outcomes.pointed, `seed ${seed}`).toBeGreaterThan(0);
    }
  }, SOAK_MS);

  it('walking "Why?" back from any drama fact ends, at a reason in words or at someone to ask', () => {
    for (const seed of [1, 7]) {
      const ends: Record<string, number> = {};
      let deepest = 0;
      const st0 = soak(seed);
      for (const f0 of drama(st0)) {
        const all = believers(st0, f0);
        // The one who set it in motion, and a couple of bystanders.
        const askers = all.filter((p, i) => p === f0.instigator || i < 2);
        for (const who of askers) {
          const st = copyOf(st0), me = st.playerId;
          trusted(st, who);
          let cur: Fact = S.findFact(st, f0.id)!;
          let steps = 0, end = '';
          while (end === '') {
            const text = `seed ${seed} #${f0.id} -> #${cur.id} ${S.factText(st, cur)} <- ${st.people[who].name}`;
            expect(++steps, `${text}: a chain that ends`).toBeLessThanOrEqual(8);
            const r = S.speak(st, me, who, why(cur.id), { private: true });
            expect(['answered', 'shared', 'pointed'], text).toContain(r.outcome);
            if (r.outcome === 'pointed') { end = 'ask'; break; }
            const next = r.parts.find((p) => p.t === 'fact');
            if (!next || next.t !== 'fact') { end = 'words'; break; }
            // The reason was itself a fact: the asker has it now, and it is the next thing to ask about.
            const behind = S.findFact(st, next.id)!;
            expect(S.knows(st, me, behind.id), text).toBe(true);
            expect(behind.id, `${text}: further back`).toBeLessThan(cur.id);
            if (!S.hasWhy(st, who, behind, me)) { end = 'root'; break; }
            cur = behind;
          }
          ends[end] = (ends[end] ?? 0) + 1;
          if (steps > deepest) deepest = steps;
        }
      }
      // Some chains end in words, some at a fact with nothing behind it (the crime a fine was for), some at a name.
      expect(ends.words, `seed ${seed}`).toBeGreaterThan(0);
      expect(ends.root, `seed ${seed}`).toBeGreaterThan(0);
      expect(ends.ask, `seed ${seed}`).toBeGreaterThan(0);
      expect(deepest, `seed ${seed}: a chain more than one link long`).toBeGreaterThanOrEqual(2);
    }
  }, SOAK_MS);

  it('whoever set it in motion always says what moved them', () => {
    for (const seed of [1, 7]) {
      const st0 = soak(seed);
      let mine = 0, slanders = 0;
      for (const f0 of drama(st0)) {
        const who = f0.instigator!;
        if (!st0.people[who].alive || !S.believes(st0, who, f0.id)) continue;
        const text = `seed ${seed} #${f0.id} ${S.factText(st0, f0)} <- ${st0.people[who].name}`;
        const motive = S.inMouth(kept(f0)!, st0.people[who].name, 'the wanderer');
        expect(motive, text).not.toContain(st0.people[who].name);
        const wrong = (() => { const c = S.causeOf(st0, f0); return c !== null && c.factId !== undefined ? c.factId : -1; })();
        const check = (r: Reply, where: string): void => {
          expect(['answered', 'shared'], `${text} (${where})`).toContain(r.outcome);
          const fact = r.parts.find((p) => p.t === 'fact');
          // Either the wrong on record that drove them, or the motive in their own words.
          if (fact && fact.t === 'fact') expect(fact.id, `${text} (${where})`).toBe(wrong);
          else expect(said(r), `${text} (${where})`).toContain(motive);
          expect(said(r), `${text} (${where})`).not.toMatch(HOLE);
        };
        mine++;
        if (f0.kind === 'rumor') {
          // Why they put a story about is kept as a secret is: not for a stranger, and not in company.
          slanders++;
          const cold = copyOf(st0);
          const shut = S.speak(cold, cold.playerId, who, why(f0.id), { private: true });
          expect(shut.outcome, text).toBe('guarded');
          expect(said(shut), text).not.toContain(motive);
          const warm = copyOf(st0);
          trusted(warm, who);
          check(S.speak(warm, warm.playerId, who, why(f0.id), { private: true }), 'trusted, alone');
          continue;
        }
        // To a stranger, in whatever company they happen to be in.
        const open = copyOf(st0);
        check(S.speak(open, open.playerId, who, why(f0.id)), 'a stranger');
        // And to a friend in private.
        const warm = copyOf(st0);
        trusted(warm, who);
        check(S.speak(warm, warm.playerId, who, why(f0.id), { private: true }), 'trusted, alone');
      }
      expect(mine, `seed ${seed}`).toBeGreaterThan(20);
      expect(slanders, `seed ${seed}`).toBeGreaterThan(0);
    }
  }, SOAK_MS);

  it('the reasons survive a save, and the other town says the same for itself', () => {
    const st = soak(1);
    expect(S.serialize(copyOf(st))).toBe(S.serialize(st));
    const R = S.createSociety(S.REDSTONE_GORGE_SOCIETY, 1);
    S.positionPeople(R);
    S.advanceDays(R, 100);
    const facts = drama(R);
    expect(facts.length).toBeGreaterThan(5);
    for (const f of facts) {
      const text = `#${f.id} ${S.factText(R, f)}`;
      expect(kept(f), text).toBeDefined();
      expect(f.instigator, text).toBeDefined();
      for (const who of believers(R, f)) {
        expect(S.hasWhy(R, who, f, R.playerId), `${text} <- ${R.people[who].name}`).toBe(true);
        const r = S.speak(R, R.playerId, who, why(f.id));
        expect(['answered', 'shared', 'guarded', 'pointed'], text).toContain(r.outcome);
        expect(said(r), text).not.toMatch(HOLE);
        // No line of the engine's names the other town.
        expect(said(r), text).not.toMatch(/Emerald Hollow/);
      }
    }
  }, SOAK_MS);
});

// ------------------------------------------------------------------ authored backstory

describe('why chains: what a town starts with', () => {
  it('no cast seeds a drama fact without its reason', () => {
    const towns: [string, SocialState][] = [];
    for (const spec of S.SOCIETIES) for (const seed of [1, 2, 3, 42]) towns.push([`${spec.town} ${seed}`, S.createSociety(spec, seed)]);
    towns.push(['random', S.createRandomVillage(9, 14)], ['ghost', S.createGhostScenario(4).state]);
    expect(towns.length).toBeGreaterThanOrEqual(10);
    for (const [name, st] of towns) {
      for (const f of st.facts) {
        if (!S.isWhyKind(f)) continue;
        expect(f.cause, `${name}: "${S.factText(st, f)}" is seeded without a cause`).toBeDefined();
        expect(f.cause, name).not.toBe('');
        expect(S.instigatorOf(st, f), name).not.toBeNull();
      }
    }
    // The check bites: a seeded feud with no reason is exactly what it is there to catch.
    const st = village(1);
    const bare = S.addFact(st, { verb: 'feud', subject: id(st, 'Madam Hu'), object: id(st, 'Lin Fu'), knowers: [id(st, 'Madam Hu')] });
    expect(S.isWhyKind(bare)).toBe(true);
    expect(bare.cause).toBeUndefined();
  });

  it('the drama kinds are the five verbs and the slanderer\'s two crimes, as rumours', () => {
    expect([...S.WHY_KINDS].sort()).toEqual(['bested', 'confided', 'feud', 'humiliated', 'punished']);
    const st = village(1), hu = id(st, 'Madam Hu'), fu = id(st, 'Lin Fu');
    expect(S.isWhyKind(S.addFact(st, { verb: 'stole_from', subject: fu, object: hu, knowers: [hu] }))).toBe(false);
    expect(S.isWhyKind(S.addFact(st, { verb: 'stole_from', subject: fu, object: hu, kind: 'rumor', truth: false, sourceId: hu, knowers: [hu] }))).toBe(true);
    expect(S.isWhyKind(S.addFact(st, { verb: 'skims', subject: fu, kind: 'rumor', truth: false, sourceId: hu, knowers: [hu] }))).toBe(true);
    expect(S.isWhyKind(S.addFact(st, { verb: 'saw_ghost', subject: fu, object: hu, knowers: [hu] }))).toBe(false);
    // Word from another town is nobody's doing here.
    expect(S.isWhyKind(S.addFact(st, { verb: 'bested', subject: fu, object: hu, afar: true, knowers: [hu] }))).toBe(false);
    // With nobody named, a drama fact falls to whoever did the deed; a duel to nobody (the winner need not have asked for it).
    expect(S.instigatorOf(st, S.addFact(st, { verb: 'feud', subject: hu, object: fu, knowers: [hu] }))).toBe(hu);
    expect(S.instigatorOf(st, S.addFact(st, { verb: 'bested', subject: hu, object: fu, knowers: [hu] }))).toBeNull();
    expect(S.instigatorOf(st, S.addFact(st, { verb: 'bested', subject: hu, object: fu, instigator: fu, knowers: [hu] }))).toBe(fu);
    expect(S.instigatorOf(st, S.addFact(st, { verb: 'skims', subject: fu, kind: 'rumor', truth: false, sourceId: hu, knowers: [hu] }))).toBe(hu);
  });
});

// ------------------------------------------------------------------ by hand

describe('why chains: the three honest answers', () => {
  const CLAUSE = 'Madam Hu has never been able to stand Lin Fu';

  /** Madam Hu shamed Lin Fu in front of the baker, over a wrong only the two of them know of. */
  function scene(voice: (typeof VOICES)[number] = 'blunt') {
    const st = village(1), me = st.playerId, hu = id(st, 'Madam Hu'), fu = id(st, 'Lin Fu'), mai = id(st, 'Auntie Mai Xiang');
    st.people[mai].voice = voice;
    st.people[hu].voice = voice;
    const wrong = S.addFact(st, { verb: 'memory', subject: fu, object: hu, kind: 'deed', secret: false, valence: -40, tpl: '{S} [sold] {O} a lame mule', knowers: [hu, fu] });
    const f = S.addFact(st, { verb: 'humiliated', subject: hu, object: fu, knowers: [hu, fu, mai], cause: CLAUSE, causeId: wrong.id, instigator: hu });
    return { st, me, hu, fu, mai, wrong, f };
  }

  it('a bystander who does not know the wrong behind it says who to ask, in all six voices', () => {
    for (const voice of VOICES) {
      const { st, me, mai, wrong, f } = scene(voice);
      expect(S.believes(st, mai, wrong.id)).toBe(false);
      expect(S.hasWhy(st, mai, f, me), voice).toBe(true);
      const told = S.speak(st, me, mai, about(f.id));
      expect(told.followUps[0].label, voice).toBe('Why?');
      const r = S.speak(st, me, mai, told.followUps[0].block);
      expect(r.outcome, voice).toBe('pointed');
      expect(said(r), voice).toBe(S.say(voice, 'why_ask_actor', 0, 'Madam Hu'));
      expect(said(r), voice).not.toMatch(HOLE);
      // They know what happened, not what lay behind it: neither the wrong nor the motive is theirs to give.
      expect(said(r), voice).not.toContain('mule');
      expect(said(r), voice).not.toContain('stand');
      expect(S.knows(st, me, wrong.id), voice).toBe(false);
      // The name is a link: the asker can go straight on to ask after them.
      expect(r.parts.some((p) => p.t === 'person' && p.id === id(st, 'Madam Hu')), voice).toBe(true);
      expect(r.followUps.some((s) => s.block.verb === 'ask_about' && s.block.topic.t === 'person'), voice).toBe(true);
    }
  });

  it('a bystander who does know it tells it, and it is the next thing to ask about', () => {
    const { st, me, mai, wrong, f } = scene();
    S.learnFact(st, mai, wrong.id, -1);
    const r = S.speak(st, me, mai, why(f.id), { private: true });
    expect(r.outcome).toBe('shared');
    expect(said(r)).toContain('Lin Fu sold Madam Hu a lame mule');
    expect(S.knows(st, me, wrong.id)).toBe(true);
    expect(r.parts.some((p) => p.t === 'fact' && p.id === wrong.id)).toBe(true);
    // The wrong itself has nothing on record behind it: the chain ends there, with no chip.
    expect(S.hasWhy(st, mai, wrong, me)).toBe(false);
    expect(r.followUps.some((s) => isWhy(s, wrong.id))).toBe(false);
  });

  it('whoever set it in motion tells the wrong, or failing that what moved them, in their own words', () => {
    for (const voice of VOICES) {
      // They tell the wrong itself...
      const a = scene(voice);
      const told = S.speak(a.st, a.me, a.hu, why(a.f.id), { private: true });
      expect(told.outcome, voice).toBe('shared');
      expect(said(told), voice).toContain('Lin Fu sold me a lame mule');
      // ...unless it is not for this company: then the motive, which is theirs to say.
      const b = scene(voice);
      b.wrong.secret = true;
      const kept = S.speak(b.st, b.me, b.hu, why(b.f.id), { private: true });
      expect(kept.outcome, voice).toBe('answered');
      expect(said(kept), voice).toContain('I have never been able to stand Lin Fu');
      expect(said(kept), voice).not.toContain('Madam Hu');
      expect(said(kept), voice).not.toContain('mule');
      expect(said(kept), voice).not.toMatch(HOLE);
      expect(S.knows(b.st, b.me, b.wrong.id), voice).toBe(false);
      // A wrong they have since learned was no such thing is not given as the reason either.
      const c = scene(voice);
      c.st.people[c.hu].disbelieved.add(c.wrong.id);
      const own = S.speak(c.st, c.me, c.hu, why(c.f.id), { private: true });
      expect(own.outcome, voice).toBe('answered');
      expect(said(own), voice).toContain('I have never been able to stand Lin Fu');
      // And the one it was aimed at, who knows the wrong, says "me".
      const d = scene(voice);
      d.st.people[d.fu].voice = voice;
      S.adjustTie(d.st, d.fu, d.me, { trust: 200, affection: 100 });
      const his = S.speak(d.st, d.me, d.fu, why(d.f.id), { private: true });
      expect(his.outcome, voice).toBe('shared');
      expect(said(his), voice).toContain('I sold Madam Hu a lame mule');
    }
  });

  it('a reason in words travels with the fact: any believer can give it', () => {
    const st = village(1), me = st.playerId, hu = id(st, 'Madam Hu'), fu = id(st, 'Lin Fu'), mai = id(st, 'Auntie Mai Xiang');
    const f = S.addFact(st, { verb: 'humiliated', subject: hu, object: fu, knowers: [hu, fu, mai], cause: 'Madam Hu has a temper that boils over', instigator: hu });
    expect(said(S.speak(st, me, mai, why(f.id)))).toContain('Madam Hu has a temper that boils over');
    expect(said(S.speak(st, me, hu, why(f.id)))).toContain('I have a temper that boils over');
    // A trait is the end of the chain: it is an answer, and there is no fact behind it to ask about.
    const r = S.speak(st, me, mai, why(f.id));
    expect(r.outcome).toBe('answered');
    expect(r.parts.some((p) => p.t === 'fact')).toBe(false);
    expect(r.followUps.some((s) => s.block.verb === 'ask_about' && s.block.topic.t === 'why')).toBe(false);
  });

  it('with nobody left to ask, the clause on record is said; with nothing on record, nobody invents a reason', () => {
    const a = scene();
    a.st.people[a.hu].alive = false;
    const r = S.speak(a.st, a.me, a.mai, why(a.f.id));
    expect(r.outcome).toBe('answered');
    expect(said(r)).toContain(CLAUSE);
    // A duel the game settled has nobody on record as having started it.
    const st = village(1), me = st.playerId, hu = id(st, 'Madam Hu'), fu = id(st, 'Lin Fu'), mai = id(st, 'Auntie Mai Xiang');
    const duel = S.finishDuel(st, hu, fu, [mai]);
    expect(S.isWhyKind(duel)).toBe(true);
    expect(duel.instigator).toBeUndefined();
    expect(S.hasWhy(st, mai, duel, me)).toBe(false);
    const shrug = S.speak(st, me, mai, why(duel.id));
    expect(shrug.outcome).toBe('nothing');
    expect(said(shrug)).toBe(S.say(st.people[mai].voice, 'why_unknown', 0));
    // What the wanderer did, the wanderer knows best: nobody is sent to ask themselves.
    const jibe = S.addFact(st, { verb: 'humiliated', subject: me, object: fu, knowers: [me, fu, mai], instigator: me });
    expect(S.hasWhy(st, mai, jibe, me)).toBe(false);
    expect(said(S.speak(st, me, mai, why(jibe.id)))).not.toMatch(/ask/i);
    // Someone who thinks the story a lie gives no reason for it.
    const b = scene();
    b.st.people[b.mai].disbelieved.add(b.f.id);
    expect(S.hasWhy(b.st, b.mai, b.f, b.me)).toBe(false);
    expect(S.speak(b.st, b.me, b.mai, why(b.f.id)).outcome).toBe('nothing');
  });

  it('a slander: bystanders point at the accused, and the slanderer keeps their reasons like a secret', () => {
    const st = village(1), me = st.playerId, hu = id(st, 'Madam Hu'), fu = id(st, 'Lin Fu'), mai = id(st, 'Auntie Mai Xiang'), bai = id(st, 'Elder Bai Songhe');
    // Told through the one pipe, as a villager's card would tell it.
    const motive = { cause: S.clauseOf('hates', 'Madam Hu', 'Lin Fu') };
    const r0 = S.speak(st, hu, mai, { verb: 'tell_about', claim: { verb: 'stole_from', subject: fu, object: bai } }, { private: true, motive });
    const lie = S.findFact(st, r0.newFactIds[0])!;
    expect(lie.kind).toBe('rumor');
    expect([lie.instigator, lie.cause, lie.sourceId]).toEqual([hu, 'Madam Hu hates Lin Fu', hu]);
    // Told again, it is the same story with the same reason behind it.
    S.speak(st, hu, id(st, 'Tie Dachui'), { verb: 'tell_about', factId: lie.id }, { private: true, motive: { cause: 'something else' } });
    expect(lie.cause).toBe('Madam Hu hates Lin Fu');
    S.learnFact(st, mai, lie.id, hu);
    st.people[mai].disbelieved.delete(lie.id);
    st.people[mai].unsure.delete(lie.id);
    expect(S.believes(st, mai, lie.id)).toBe(true);
    for (const voice of VOICES) {
      const c = copyOf(st);
      c.people[mai].voice = voice;
      expect(S.hasWhy(c, mai, lie, me), voice).toBe(true);
      const r = S.speak(c, me, mai, why(lie.id), { private: true });
      expect(r.outcome, voice).toBe('pointed');
      expect(said(r), voice).toBe(S.say(voice, 'why_ask_actor', 0, 'Lin Fu'));
      expect(said(r), voice).not.toContain('hates');
      expect(said(r), voice).not.toContain('Madam Hu');
    }
    // The slanderer: not to a stranger...
    const cold = copyOf(st);
    const shut = S.speak(cold, me, hu, why(lie.id), { private: true });
    expect(shut.outcome).toBe('guarded');
    expect(said(shut)).not.toContain('hate');
    // ...not with someone listening who has not heard the story...
    const crowd = copyOf(st);
    trusted(crowd, hu);
    const held = S.speak(crowd, me, hu, why(lie.id), { witnesses: [bai] });
    expect(held.outcome).toBe('guarded');
    expect(said(held)).not.toContain('hate');
    // ...but to someone they trust, alone.
    const warm = copyOf(st);
    trusted(warm, hu);
    const open = S.speak(warm, me, hu, why(lie.id), { private: true });
    expect(open.outcome).toBe('answered');
    expect(said(open)).toContain('I hate Lin Fu');
    // The lie itself is still a lie, and still theirs: nothing about that has changed.
    expect([lie.truth, lie.sourceId]).toEqual([false, hu]);
  });

  it('a fine: the charge is the reason, the watch is who to ask, and who brought it stays with the watch', () => {
    const st = village(1), me = st.playerId, mai = id(st, 'Auntie Mai Xiang'), fu = id(st, 'Lin Fu'), yue = id(st, 'Captain Yue Feng'), tie = id(st, 'Tie Dachui');
    const crime = S.addFact(st, { verb: 'stole_from', subject: fu, object: mai, knowers: [mai, fu, yue] });
    S.actOnCrime(st, yue, mai, crime);
    const fine = st.facts.find((f) => f.verb === 'punished' && f.aboutId === crime.id)!;
    expect([fine.instigator, fine.since, fine.cause]).toEqual([mai, 'Auntie Mai Xiang holds that a crime should be answered', undefined]);
    expect(S.causeOf(st, fine)).toEqual({ factId: crime.id });
    // Someone who saw the fine and never heard the charge.
    expect(S.believes(st, tie, fine.id)).toBe(true);
    st.people[tie].knownFacts.delete(crime.id);
    const r = S.speak(st, me, tie, why(fine.id), { private: true });
    expect(r.outcome).toBe('pointed');
    expect(said(r)).toContain('Captain Yue Feng');
    expect(said(r)).not.toContain('Mai Xiang');
    // The guard gives the charge.
    const g = copyOf(st);
    trusted(g, yue);
    const charge = S.speak(g, me, yue, why(fine.id), { private: true });
    expect(['shared', 'answered']).toContain(charge.outcome);
    expect(said(charge)).toContain('Lin Fu stole from Auntie Mai Xiang');
    // A guard who acts on what they saw does their duty; one who is told has the teller's reason on record.
    const st2 = village(2), yue2 = id(st2, 'Captain Yue Feng'), fu2 = id(st2, 'Lin Fu'), hu2 = id(st2, 'Madam Hu');
    const seen = S.addFact(st2, { verb: 'stole_from', subject: fu2, object: hu2, knowers: [yue2, fu2] });
    S.actOnCrime(st2, yue2, yue2, seen);
    const own = st2.facts.find((f) => f.verb === 'punished' && f.aboutId === seen.id)!;
    expect([own.instigator, own.since]).toEqual([yue2, "it is Captain Yue Feng's duty as one of the watch"]);
    // The wanderer's reasons are their own: a charge they brought records who, and presumes no why.
    const st3 = village(3), yue3 = id(st3, 'Captain Yue Feng'), fu3 = id(st3, 'Lin Fu');
    const told = S.addFact(st3, { verb: 'stole_from', subject: fu3, object: id(st3, 'Madam Hu'), knowers: [st3.playerId, fu3] });
    const rep = S.speak(st3, st3.playerId, yue3, { verb: 'report', factId: told.id }, { private: true });
    expect(rep.outcome).toBe('reported');
    const theirs = st3.facts.find((f) => f.verb === 'punished' && f.aboutId === told.id)!;
    expect([theirs.instigator, theirs.since]).toEqual([st3.playerId, undefined]);
  });

  it('a confidence given in answer is on record as that: they were asked', () => {
    const st = village(1), me = st.playerId, mai = id(st, 'Auntie Mai Xiang'), hu = id(st, 'Madam Hu');
    const secret = S.addFact(st, { verb: 'stole_from', subject: hu, object: id(st, 'Lin Fu'), secret: true, knowers: [mai, hu] });
    trusted(st, mai);
    const r = S.speak(st, me, mai, { verb: 'ask_about', topic: { t: 'person', id: hu } }, { private: true });
    expect(r.outcome).toBe('answered');
    expect(S.knows(st, me, secret.id)).toBe(true);
    const conf = st.facts.find((f) => f.verb === 'confided' && f.aboutId === secret.id)!;
    expect([conf.subject, conf.object, conf.instigator, conf.cause]).toEqual([mai, me, mai, 'the wanderer asked Auntie Mai Xiang outright']);
    const back = S.speak(st, me, mai, why(conf.id), { private: true });
    expect(back.outcome).toBe('answered');
    expect(said(back)).toContain('you asked me outright');
    expect(said(back)).not.toMatch(HOLE);
  });
});

// ------------------------------------------------------------------ across towns

describe('why chains: across towns', () => {
  /** Emerald Hollow sends a rider to Redstone Gorge with whatever `plant` put on its record. */
  function carry(plant: (E: SocialState, names: (n: string) => PersonId) => void): { wb: WorldBridge; R: SocialState; E: SocialState } {
    const w = createWorldSim({ seed: 4 });
    const wb = new WorldBridge(w);
    wb.advance(2 * DAY + 400);
    const E = wb.society(EMERALD);
    plant(E, (n) => id(E, n));
    expect(wb.sendCourier(EMERALD, REDSTONE)).toBeGreaterThanOrEqual(0);
    wb.advance(DAY);
    expect(w.audit().balanced).toBe(true);
    return { wb, R: wb.society(REDSTONE), E };
  }
  const everyone = (st: SocialState): PersonId[] => st.people.filter((p) => p.alive).map((p) => p.id);
  const heard = (R: SocialState, what: RegExp): Fact => {
    const f = R.facts.find((k) => k.afar === true && what.test(S.factText(R, k)));
    if (!f) throw new Error(`Redstone Gorge never heard ${what}`);
    return f;
  };

  it('tidings carry the clause and the name', () => {
    const { wb, R } = carry((E, n) => {
      S.addFact(E, {
        verb: 'bested', subject: n('Tie Dachui'), object: n('Mu Jiang'), knowers: everyone(E),
        cause: 'Mu Jiang has never been able to stand Tie Dachui', instigator: n('Mu Jiang'),
      });
    });
    const f = heard(R, /Tie Dachui bested Mu Jiang in a duel, over in Emerald Hollow/);
    expect(f.verb).toBe('tidings');
    expect(f.cause).toBe('Mu Jiang has never been able to stand Tie Dachui');
    expect(f.instigatorName).toBe('Mu Jiang of Emerald Hollow');
    // Nobody in Redstone Gorge set it in motion: there is no local instigator, and no local id crossed.
    expect([f.instigator, f.causeId]).toEqual([undefined, undefined]);
    expect(S.instigatorOf(R, f)).toBeNull();
    const teller = R.people.find((p) => !p.isPlayer && p.alive && S.believes(R, p.id, f.id))!;
    const r = S.speak(R, R.playerId, teller.id, why(f.id));
    expect(r.outcome).toBe('answered');
    expect(said(r)).toContain('Mu Jiang has never been able to stand Tie Dachui');
    // The realm's own news item is untouched, and the bridge still resumes from a save.
    expect(wb.world.state.news.every((n) => n.cause === undefined || !/stand Tie Dachui/.test(n.cause))).toBe(true);
    const again = new WorldBridge(wb.world, { saved: wb.serialize() });
    expect(again.hash()).toBe(wb.hash());
  });

  it('a reason that is a fact crosses as its own sentence, if the town would say it aloud', () => {
    const { R } = carry((E, n) => {
      const wrong = S.addFact(E, { verb: 'humiliated', subject: n('Lin Fu'), object: n('Kuang Liang'), knowers: everyone(E), cause: 'Lin Fu has a temper that boils over', instigator: n('Lin Fu') });
      S.addFact(E, {
        verb: 'feud', subject: n('Kuang Liang'), object: n('Lin Fu'), knowers: everyone(E),
        cause: "Kuang Liang's hatred of Lin Fu boiled over at last", causeId: wrong.id, instigator: n('Kuang Liang'),
      });
      // A wrong that is a secret stays one: the clause kept beside it goes instead.
      const hidden = S.addFact(E, { verb: 'memory', subject: n('Tian Da'), object: n('Tian Er'), kind: 'secret', secret: true, valence: -40, tpl: '{S} [sold] {O} a lame mule', knowers: [n('Tian Da'), n('Tian Er')] });
      S.addFact(E, {
        verb: 'bested', subject: n('Tian Er'), object: n('Tian Da'), knowers: everyone(E),
        cause: 'Tian Er would not let a slight from Tian Da stand', causeId: hidden.id, instigator: n('Tian Er'),
      });
    });
    const feud = heard(R, /Kuang Liang swore a feud against Lin Fu, over in Emerald Hollow/);
    expect(feud.cause).toBe('Lin Fu humiliated Kuang Liang in public');
    expect(feud.instigatorName).toBe('Kuang Liang of Emerald Hollow');
    const duel = heard(R, /Tian Er bested Tian Da in a duel, over in Emerald Hollow/);
    expect(duel.cause).toBe('Tian Er would not let a slight from Tian Da stand');
    expect(R.facts.some((f) => /mule/.test(S.factText(R, f)) || /mule/.test(f.cause ?? ''))).toBe(false);
  });

  it('with no reason on record, a bystander in the other town says who to ask, town and all', () => {
    const { R } = carry((E, n) => {
      S.addFact(E, { verb: 'bested', subject: n('Tie Dachui'), object: n('Mu Jiang'), knowers: everyone(E), instigator: n('Mu Jiang') });
    });
    const f = heard(R, /Tie Dachui bested Mu Jiang in a duel, over in Emerald Hollow/);
    expect([f.cause, f.instigatorName]).toEqual([undefined, 'Mu Jiang of Emerald Hollow']);
    const teller = R.people.find((p) => !p.isPlayer && p.alive && S.believes(R, p.id, f.id))!;
    for (const voice of VOICES) {
      const c = copyOf(R);
      c.people[teller.id].voice = voice;
      expect(S.hasWhy(c, teller.id, S.findFact(c, f.id)!, c.playerId), voice).toBe(true);
      const told = S.speak(c, c.playerId, teller.id, about(f.id));
      expect(told.followUps.some((s) => isWhy(s, f.id)), voice).toBe(true);
      const r = S.speak(c, c.playerId, teller.id, why(f.id));
      expect(r.outcome, voice).toBe('pointed');
      expect(said(r), voice).toBe(S.say(voice, 'why_ask_actor', 0, 'Mu Jiang of Emerald Hollow'));
      expect(said(r), voice).not.toMatch(HOLE);
    }
    // Someone who has not heard the news has nothing to say about it.
    const stranger = R.people.find((p) => !p.isPlayer && p.alive && !S.knows(R, p.id, f.id));
    if (stranger) expect(S.speak(R, R.playerId, stranger.id, why(f.id)).outcome).toBe('nothing');
  });

  it('a deed of the wanderer\'s keeps its reason on the road', () => {
    const { R } = carry((E, n) => {
      const theft = S.addFact(E, { verb: 'stole_from', subject: n('Lin Fu'), object: n('Madam Hu'), knowers: everyone(E) });
      S.addFact(E, { verb: 'exposed', subject: E.playerId, object: n('Lin Fu'), aboutId: theft.id, knowers: everyone(E) });
    });
    const f = R.facts.find((k) => k.verb === 'exposed' && k.subject === R.playerId);
    expect(f, 'Redstone Gorge heard of the wanderer in court').toBeDefined();
    expect(S.factText(R, f!)).toContain('Lin Fu before the court of Emerald Hollow');
    expect(f!.cause).toBe('Lin Fu stole from Madam Hu');
    const teller = R.people.find((p) => !p.isPlayer && p.alive && S.believes(R, p.id, f!.id))!;
    const r = S.speak(R, R.playerId, teller.id, why(f!.id));
    expect(r.outcome).toBe('answered');
    expect(said(r)).toContain('Lin Fu stole from Madam Hu');
  });
});
